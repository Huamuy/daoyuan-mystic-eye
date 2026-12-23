/**
 * Host-owned, in-memory consent. Data from the model (including a field named
 * "permission") is never an authority. No flags are persisted into the card,
 * chat, global settings, a local storage key or the component's private state.
 */
import { safeVal } from '../core/vwd.js';
import { readHeldFortunes } from './fortuneRoutes.js';
import { isSpiritPetTarget } from './fortuneUiRegistry.js';

const snapshots = new WeakMap();
const rosterKeys = ['人物', '道侣', '灵宠'];
const value = field => String(safeVal(field) ?? '').trim();
const explicitGender = raw => raw.replace(/\s*[（(](?:人族|人类|修士)[）)]$/, '');
function keyOf(branch, name, record) {
  const id = value(record?.id || record?.编号);
  const raw = value(record?.性别);
  // Only the newly supported spellings are mapped to pre-existing keys.
  // Without a stable ID, keep the strict original identity and ownership.
  const gender = id && branch !== '主角'
    ? explicitGender(raw).replace(/^([男女])(?:修士?|子)$/, '$1') : raw;
  return JSON.stringify([branch, name, id, gender]);
}

export function genderOf(record) {
  // Only the explicit field is evidence. A name, relationship or appearance
  // cannot fill in missing information or resolve contradictory descriptions.
  const raw = explicitGender(value(record?.性别));
  if (/^(?:女(?:性|修士?|子)?|坤泽?|雌性?|female)$/i.test(raw)) return 'female';
  if (/^(?:男(?:性|修士?|子)?|乾元?|雄性?|male)$/i.test(raw)) return 'male';
  return '';
}

export function resolveTarget(stat, rawName) {
  const name = value(rawName);
  if (!name || name.startsWith('$')) return null;
  const matches = [];
  for (const branch of rosterKeys) {
    const bucket = safeVal(stat?.[branch]);
    if (!bucket || !Object.hasOwn(bucket, name)) continue;
    const record = safeVal(bucket[name]);
    if (!record || typeof record !== 'object' || Array.isArray(record)) continue;
    matches.push({ branch, record });
  }
  if (matches.length !== 1) return null;
  const { branch, record } = matches[0];
  const isPet = isSpiritPetTarget({
    isSpiritPet: branch === '灵宠', isDaolv: branch === '道侣', targetRawObj: record,
  });
  return { name, branch, record, isPet, gender: genderOf(record), ref: keyOf(branch, name, record) };
}

export function eligibleTargets(stat) {
  const names = new Set(rosterKeys.flatMap(branch => Object.keys(safeVal(stat?.[branch]) || {})));
  return [...names].map(name => resolveTarget(stat, name)).filter(t =>
    t && !t.isPet && t.gender);
}

function inScene(stat, meta, name, group) {
  const target = resolveTarget(stat, name);
  if (target && group === 'L2-03') {
    const flag = safeVal(target.record.在场);
    if (flag === false) return false;
    if (meta.scanInScene) return meta.scanInScene.has(name);
    if (meta.scanRosterChecked) return flag === true;
  }
  return !!target && (Object.hasOwn(meta.inScene || {}, name) || safeVal(target.record.在场) === true);
}

export function snapshotAccess(stat) {
  return snapshots.get(stat);
}

export function linkAccessSnapshot(stat, info) {
  if (stat && typeof stat === 'object' && info) snapshots.set(stat, info);
  return stat;
}

export function createFortuneSession(onInvalidate = () => {}) {
  let identity = '';
  let sessionId = Symbol('chat');
  let revision = 0;
  let grants = undefined;
  let current = null;
  let selected = '';
  let targetRevision = 0;
  let presentNames = new Set();
  let scanNames = new Set();
  let scanEpochs = new Map();
  let presenceEpochs = new Map();
  let legacyRefs = new Map();
  let sequence = 0;
  let held = new Map();
  let epochs = new Map();
  // Observe the transition here, even if the HUD never painted the intermediate
  // snapshot. Loss and re-acquisition must not authorize an earlier action.
  function observeAbilities(stat) {
    const grouped = new Map();
    for (const entry of readHeldFortunes(stat)) {
      const group = entry.route?.group;
      if (!group?.startsWith('L2-') || entry.suppressed) continue;
      if (!grouped.has(group)) grouped.set(group, []);
      grouped.get(group).push(JSON.stringify([entry.route.id, entry.effect, entry.use]));
    }
    const nextHeld = new Map([...grouped].map(([g, values]) => [g, JSON.stringify(values.sort())]));
    const nextEpochs = new Map(epochs);
    for (const group of new Set([...held.keys(), ...nextHeld.keys()])) {
      if (held.get(group) === nextHeld.get(group)) continue;
      nextEpochs.set(group, ++sequence);
      onInvalidate(sessionId, { group });
    }
    held = nextHeld;
    epochs = nextEpochs;
  }
  function selectTarget(info, name) {
    if (!info.valid() || selected === name) return;
    selected = name;
    targetRevision++;
    onInvalidate(sessionId, { onlyTargets: true });
  }
  const invalidate = ({ swipeChanged = false } = {}) => {
    revision++;
    onInvalidate(sessionId, swipeChanged ? { swipeRevision: revision } : undefined);
  };
  function apply(expected, input) {
    if (!current?.isDaoyuan || !expected.valid()) return false;
    const hero = safeVal(current.stat.主角);
    grants = null;
    if (input?.permission === true && genderOf(hero)) {
      const selected = new Set(input.targets);
      const targets = new Map();
      for (const t of eligibleTargets(current.stat)) {
        if (selected.has(t.ref)) {
          targets.set(t.ref, { orientationOK: input.orientations?.includes(t.ref) === true });
        }
      }
      grants = { targets, vaultAllowed: input.vaultAllowed === true };
    }
    invalidate();
    return true;
  }
  function attach(stat, meta = {}) {
    const hero = safeVal(stat?.主角);
    const isDaoyuan = meta.isDaoyuan === true;
    const chatId = String(meta.chatId ?? '');
    const next = JSON.stringify([isDaoyuan, chatId, keyOf('主角', value(hero?.姓名), hero)]);
    if (identity !== next) {
      if (identity) invalidate();
      identity = next;
      sessionId = Symbol('chat');
      grants = undefined;
      selected = '';
      targetRevision = 0;
      presentNames = new Set();
      scanNames = new Set();
      scanEpochs = new Map();
      presenceEpochs = new Map();
      legacyRefs = new Map();
      held = new Map();
      epochs = new Map();
    } else if (current && current.floor === String(meta.floor ?? '')
      && current.swipe !== String(meta.swipe ?? '')) {
      invalidate({ swipeChanged: true });
    }
    // Old reports used only char::name. Associate a legacy name with the
    // first uniquely observed roster entry, never with a replacement.
    for (const branch of rosterKeys) {
      for (const name of Object.keys(safeVal(stat?.[branch]) || {})) {
        if (!legacyRefs.has(name)) legacyRefs.set(name, resolveTarget(stat, name)?.ref || 'ambiguous');
      }
    }
    if (grants?.targets.size) {
      const available = new Set(eligibleTargets(stat).map(t => t.ref));
      for (const ref of grants.targets.keys()) {
        if (!available.has(ref)) {
          grants.targets.delete(ref);
          invalidate();
        }
      }
    }
    observeAbilities(stat);
    // Absence invalidates old writers, including if the panel stays closed
    // until the character returns. An unfinished stream has no roster yet.
    if (!meta.awaitingScene) {
      const names = new Set(Object.keys(meta.inScene || {}));
      for (const branch of rosterKeys) {
        for (const [name, row] of Object.entries(safeVal(stat?.[branch]) || {})) {
          if (safeVal(safeVal(row)?.在场) === true) names.add(name);
        }
      }
      for (const name of presentNames) {
        if (names.has(name)) continue;
        presenceEpochs = new Map(presenceEpochs).set(name, ++sequence);
      }
      presentNames = names;
      // Only W03 can use the last declared roster when this reply omitted it.
      // Other restricted actions retain their original current-floor gate.
      const nextScan = new Set([...(meta.scanInScene || names), ...names].filter(name =>
        inScene(stat, meta, name, 'L2-03')));
      for (const name of scanNames) {
        if (!nextScan.has(name)) scanEpochs = new Map(scanEpochs).set(name, ++sequence);
      }
      scanNames = nextScan;
    }
    onInvalidate(sessionId, {
      chatId,
      activeFloor: String(meta.floor ?? ''),
      present: (name, group) => meta.awaitingScene || inScene(stat, meta, name, group),
    });
    const epoch = revision;
    const observed = sequence;
    const info = {
      stat, chatId, sessionId, revision, isDaoyuan, epochs, legacyRefs,
      invalidate: () => {
        if (!info.valid()) return;
        invalidate();
        attach(current.stat, { ...current });
      },
      nextFloor: meta.nextFloor, awaitingScene: meta.awaitingScene === true, presenceEpochs,
      scanInScene: meta.scanInScene, scanRosterChecked: meta.scanRosterChecked, scanEpochs,
      floor: String(meta.floor ?? ''), swipe: String(meta.swipe ?? ''),
      inScene: meta.inScene || {}, permission: grants === undefined ? (isDaoyuan && !!genderOf(hero)) : Boolean(grants),
      vaultAllowed: grants === undefined ? (isDaoyuan && !!genderOf(hero)) : grants?.vaultAllowed === true,
      targets: grants === undefined
        ? new Map(eligibleTargets(stat).map(t => [t.ref, { orientationOK: false }]))
        : (grants?.targets || new Map()),
      apply: input => apply(info, input),
      selectTarget: name => selectTarget(info, name),
      get selected() { return selected; },
      get targetRevision() { return targetRevision; },
      valid: () => epoch === revision && observed === sequence && current?.sessionId === info.sessionId
        && current.floor === info.floor && current.swipe === info.swipe,
    };
    current = info;
    linkAccessSnapshot(stat, info);
    return info;
  }
  return { attach };
}

// Host options may supply an explicit, verified access object for a standalone
// adapter. A bound SillyTavern snapshot always takes precedence.
export function fortuneContext(stat, opts = {}) {
  const binding = snapshotAccess(stat);
  const a = binding || opts.access || opts;
  const hero = safeVal(stat?.主角);
  const name = value(opts.targetCharName || opts.charName || opts.charItem?.name || opts.target);
  const side = opts.side === 'prompt' || !opts.side
    ? (opts.actualSide || (name ? 'char' : 'user')) : opts.side;
  const external = side === 'char' || opts.hasExternalTarget === true;
  const target = external ? resolveTarget(stat, name) : null;
  const targetGrant = target && a.targets?.get?.(target.ref);
  const virtual = side === 'char' && name === '灵汐' && opts.condensed === true;
  const active = a.isDaoyuan === true && (!binding || binding.valid()) && opts.isDaoyuan !== false;
  return {
    group: opts.group, groupEpoch: a.epochs?.get(opts.group), side, isDaoyuan: active, hero: genderOf(hero),
    chatId: String(a.chatId ?? ''), sessionId: a.sessionId, revision: a.revision,
    floor: a.floor, swipe: a.swipe, condensed: opts.condensed === true,
    targetRevision: external ? a.targetRevision : undefined, selected: a.selected,
    presenceEpoch: external ? (opts.group === 'L2-03' ? a.scanEpochs : a.presenceEpochs)?.get(name) : undefined,
    awaitingScene: a.awaitingScene,
    permission: a.permission === true,
    vaultAllowed: a.vaultAllowed === true, hasExternalTarget: side === 'user' && external,
    target: external ? name : '', targetRef: target?.ref || '', targetGender: target?.gender || '',
    legacyRef: target ? a.legacyRefs?.get(target.name) : undefined,
    targetRecord: target?.record, targetPresent: !!target || virtual,
    inScene: !external || inScene(stat, a, name, opts.group) || (!!target && !binding && opts.inScene === true),
    isPet: !target || target.isPet || opts.isSpiritPet === true || opts.charItem?.isSpiritPet === true,
    targetEligible: binding ? !!targetGrant : a.targetEligible === true,
    orientationOK: binding ? targetGrant?.orientationOK === true : a.orientationOK === true,
  };
}
