/**
 * Old widgets store several subjects in a single chat entry. Supply only the
 * selected slice to callbacks. Merge writes at the host boundary so saving a
 * visible record cannot erase an unselected person's history or rollback data.
 */
import { safeVal } from '../core/vwd.js';
import { fortuneRoute } from './fortuneRoutes.js';

const clone = (value) => (value == null || typeof value !== 'object' ? value : JSON.parse(JSON.stringify(value)));
const object = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
const entries = value => Array.isArray(value) ? value : [];
const own = (map, key) => Object.hasOwn(object(map), key);

export function listOnly(access) {
  const c = access?.context;
  return c?.group === 'L2-04' && c.side === 'user' && c.hero === 'male';
}

function subject(access) {
  const c = access.context;
  const name = c.target || String(safeVal(access.stat?.主角?.姓名) || '主角').trim();
  const side = c.target ? 'char' : 'user';
  return { name, side, key: side + '::' + name, ref: c.targetRef };
}

function matchesSubject(row, who) {
  if (typeof row === 'string') return row === who.name || row === who.key;
  if (!row || typeof row !== 'object') return false;
  if (row.targetRef && row.targetRef !== who.ref) return false;
  const names = [row.targetCharName, row.targetName, row.charName, row.targetKey];
  if (typeof row.key === 'string' && /^(?:char|user)::/.test(row.key)) names.push(row.key);
  if (names.some(value => value && !matchesSubject(String(value), who))) return false;
  return [row.targetSide, row.targetScope, row.side].every(side =>
    !['char','user'].includes(side) || side === who.side);
}

// Validate *all* declared targets. A valid outer target cannot authorize a
// different subject in a nested patch or batch. Never inspect narrative text.
export function matchesActionTargets(access, action, request = null) {
  const who = subject(access);
  const seen = new Set();
  let ledger;
  const lanes = access.context.group === 'L2-16'
    ? new Set(access.main.map(key => fortuneRoute(key)?.lane)) : null;
  function selectLedger(lane) {
    if (!lanes.has(lane) || (ledger && ledger !== lane)) return false;
    ledger = lane;
    return true;
  }
  function visit(value) {
    if (!value || typeof value !== 'object') return true;
    if (seen.has(value)) return false;
    seen.add(value);
    if (Array.isArray(value)) return value.every(visit);
    if (!matchesSubject(value, who)) return false;
    if (value.heroState && who.side !== 'user') return false;
    if (lanes && value.sourceIds) {
      if (!Array.isArray(value.sourceIds) || !value.sourceIds.every(id => selectLedger(fortuneRoute(id)?.lane))) return false;
    }
    for (const [key, item] of Object.entries(value)) {
      if (lanes && ['publicLedger','vaultLedger'].includes(key) && !selectLedger(key.slice(0,-6))) return false;
      if (/^(?:char|user)::/.test(key) && key !== who.key) return false;
      if (['reports','contracts'].includes(key)) {
        if (!Array.isArray(item) && Object.keys(object(item)).some(id => !matchesSubject(id, who))) return false;
        if (Object.values(item || {}).some(row => row?.name && !matchesSubject(row.name, who))) return false;
      }
      if (['target','targets','bloodlineTargets','targetNames','targetKeys'].includes(key) && item) {
        const list = Array.isArray(item) ? item : [item];
        for (const t of list) {
          const names = typeof t === 'object'
            ? [t?.name, t?.targetName, t?.targetKey, t?.key].filter(Boolean) : [t];
          if (!names.length || !names.every(name => matchesSubject(name, who))) return false;
        }
      }
      if (!visit(item)) return false;
    }
    return true;
  }
  return (!lanes || !request || visit(request)) && visit(action);
}

function splitLedgers(state, access) {
  const lanes = new Set(access.main.map(key => fortuneRoute(key)?.lane));
  // No counters, summaries or pending entries shared across ledgers.
  const select = value => Object.fromEntries([...lanes].map(lane => lane + 'Ledger')
    .filter(field => own(value, field)).map(field => [field, value[field]]));
  const scoped = select(state);
  if (state.v2) scoped.v2 = select(state.v2);
  return scoped;
}

// A legacy key has one owner. If a new roster branch or stable ID uses
// the same name, its data goes in a separate slice only on a real write.
// These identifiers describe saved records. They confer no permissions.
function subjectStorage(state, identity, key) {
  const ref = identity.targetRef;
  if (!ref) return { data: state };
  const primary = state.v2?.subjectOwners?.[key] || identity.legacyRef || ref;
  const who = { name:key.slice('char::'.length), side:'char', key, ref:primary };
  // Preserve inconsistent legacy records for manual reconciliation. An empty
  // filtered view does not authorize deleting somebody else's hidden data.
  const conflict = [state.reports,state.contracts].some(map => own(map,key) && !matchesSubject(map[key],who));
  const owner = conflict ? 'ambiguous' : primary;
  const alternate = owner !== ref;
  const data = alternate ? object(state.v2?.subjectSlices?.[ref]) : state;
  return { data, ref, owner, alternate };
}

export function scopeWidgetState(state, access, pending = []) {
  if (!access?.panel) return {};
  const group = access.context.group;
  if (group === 'L2-16') return splitLedgers(state, access);
  if (!['L2-03','L2-04'].includes(group)) return state;
  const who = subject(access);
  const single = map => own(map, who.key) && matchesSubject(map[who.key], who)
    ? { [who.key]: map[who.key] } : {};
  // The success of an old scan does not grant permission for another scan.
  // Historical baselines are only needed in the dedicated rollback path.
  if (group === 'L2-03') {
    const { data } = subjectStorage(state, access.context, who.key);
    // Queue and focus text come exclusively from this live in-memory request.
    const request = entries(pending).at(-1);
    const target = request ? { name:who.name, key:who.key, side:who.side, focusNote:String(request.focusNote || '') } : null;
    return {
      reports: single(data.reports),
      clearedKeys: own(data.clearedKeys, who.key) ? { [who.key]: data.clearedKeys[who.key] } : {},
      queuedMainTargets: target ? [target] : [],
      lastRequestedTarget: target,
      scanning: !!request && state.scanning === true,
    };
  }
  const visible = listOnly(access) ? access.roster : (who.side === 'char' ? [[who.name, access.context]] : []);
  const contracts = {};
  const bloodlineTargets = [];
  for (const [name, identity] of visible) {
    const key = 'char::' + name;
    const { data } = subjectStorage(state, identity, key);
    const rec = data.contracts?.[key];
    if (rec && matchesSubject(rec, { name, side:'char', key, ref:identity.targetRef })) contracts[key] = rec;
    bloodlineTargets.push(...entries(data.bloodlineTargets).filter(t => t?.targetName === name));
  }
  return {
    contracts, heroState: who.side === 'user' && !listOnly(access) ? state.heroState : undefined,
    bloodlineTargets,
    lastKnownChatId: state.lastKnownChatId, lastKnownFloor: state.lastKnownFloor,
  };
}

function mergeSnapshots(before, next, group) {
  const saved = { ...object(before.floorSnapshots) };
  for (const [key, entry] of Object.entries(object(next.floorSnapshots))) {
    if (own(saved, key)) continue;
    // Preserve the full pre-write baseline, not the filtered copy supplied to
    // the legacy component. Never accept a caller-provided historical record.
    saved[key] = group === 'L2-03'
      ? { savedAt: entry?.savedAt, reports: clone(before.reports || {}) }
      : { chatId: entry?.chatId, floorNum: entry?.floorNum, prevState: {
        contracts: clone(before.contracts || {}), heroState: clone(before.heroState || {}),
        bloodlineTargets: clone(before.bloodlineTargets || []),
      } };
    saved[key].subjectBackup = {
      hadV2: own(before,'v2'),
      owners: clone(before.v2?.subjectOwners),
      slices: clone(before.v2?.subjectSlices),
      clearedKeys: clone(before.clearedKeys),
    };
    if (Object.keys(saved).length > 16) delete saved[Object.keys(saved)[0]];
  }
  return saved;
}

export function scopedStatePatch(patch, access, pending) {
  const group = access.context.group;
  if (!['L2-03','L2-04','L2-16'].includes(group)) return patch;
  return raw => {
    const before = object(raw);
    if (before.v2?.version != null && before.v2.version !== 2) return before;
    const scopedView = scopeWidgetState(before, access, pending);
    const next = typeof patch === 'function'
      ? patch(clone(scopedView))
      : { ...scopedView, ...object(patch) };
    if (!next || typeof next !== 'object' || listOnly(access)) return before;
    if (group === 'L2-16') {
      const visible = splitLedgers(next, access);
      const out = { ...before, ...visible };
      if (visible.v2) out.v2 = { ...before.v2, ...visible.v2 };
      return out;
    }

    const who = subject(access);
    const out = { ...before };
    const bucket = subjectStorage(before, access.context, who.key);
    const data = bucket.alternate ? { ...bucket.data } : out;
    let changed = false;
    function updateOne(field) {
      if (!own(next, field)) return;
      const map = { ...object(bucket.data[field]) };
      if (!own(next[field], who.key)) delete map[who.key];
      else if (field === 'clearedKeys' || matchesSubject(next[field][who.key], who)) {
        map[who.key] = next[field][who.key];
      }
      if (JSON.stringify(map) === JSON.stringify(object(bucket.data[field]))) return;
      changed = true;
      data[field] = map;
    }
    if (group === 'L2-03') {
      updateOne('reports');
      updateOne('clearedKeys');
      // Pending identities and draft text remain transient.
      out.scanning = entries(pending).length > 0 && next.scanning === true;
    } else {
      if (who.side === 'user' && next.heroState) out.heroState = next.heroState;
      if (who.side === 'char') {
        updateOne('contracts');
        if (Array.isArray(next.bloodlineTargets)) {
          const old = entries(bucket.data.bloodlineTargets);
          const selected = next.bloodlineTargets.filter(t => t?.targetName === who.name);
          if (JSON.stringify(selected) !== JSON.stringify(old.filter(t => t?.targetName === who.name))) {
            data.bloodlineTargets = old.filter(t => t?.targetName !== who.name).concat(selected);
            changed = true;
          }
        }
      }
      for (const key of ['lastKnownChatId','lastKnownFloor','seededVersion']) {
        if (next[key] != null) out[key] = next[key];
      }
    }
    if (changed && bucket.ref) {
      const v2 = { version: 2, ...before.v2 };
      v2.subjectOwners = { ...v2.subjectOwners, [who.key]: bucket.owner };
      if (bucket.alternate) v2.subjectSlices = { ...v2.subjectSlices, [bucket.ref]: data };
      out.v2 = v2;
    }
    if (next.floorSnapshots) out.floorSnapshots = mergeSnapshots(before, next, group);
    return out;
  };
}

// 04's legacy rollback adds missing defaults to the hero even for a
// character-only operation. Preserve the exact saved fields from the removed
// snapshot. The unfiltered baseline is never passed to a normal bridge.
export function rollbackStatePatch(group, patch) {
  if (!['L2-03','L2-04'].includes(group) || typeof patch !== 'function') return patch;
  return raw => {
    const before = object(raw);
    const next = patch(clone(before));
    if (!next?.floorSnapshots) return next;
    const removed = Object.entries(object(before.floorSnapshots))
      .filter(([key]) => !own(next.floorSnapshots, key))
      .map(([key, entry]) => ({ ...entry, floorNum: entry.floorNum ?? Number(key.split('::').at(-1)) }))
      .sort((a,b) => a.floorNum - b.floorNum);
    const backup = removed[0]?.subjectBackup;
    if (backup) {
      const v2 = { ...before.v2 };
      for (const [key, value] of [['subjectOwners',backup.owners],['subjectSlices',backup.slices]]) {
        if (value === undefined) delete v2[key];
        else v2[key] = clone(value);
      }
      if (!backup.hadV2 && Object.keys(v2).every(key => key === 'version')) delete next.v2;
      else next.v2 = v2;
      if (group === 'L2-03') {
        if (backup.clearedKeys === undefined) delete next.clearedKeys;
        else next.clearedKeys = clone(backup.clearedKeys);
      }
    }
    const baseline = removed[0]?.prevState;
    if (own(baseline, 'heroState')) next.heroState = clone(baseline.heroState);
    return next;
  };
}
