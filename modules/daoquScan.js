// A scan is authorized by the live host. Names from a model response never
// expand its scope. Keep the list, ownership tokens and focus text in memory.
import { safeVal } from '../core/vwd.js';
import { eligibleTargets } from './fortuneSession.js';
import { sourceStat } from './fortuneView.js';
import { accessToken, liveWidgetAccess, sameAccess } from './l2WidgetAccess.js';
import { matchesActionTargets, scopeWidgetState, scopedStatePatch } from './l2ScopedState.js';

const clone = v => v == null ? v : JSON.parse(JSON.stringify(v));
const object = v => !!v && typeof v === 'object' && !Array.isArray(v);
export const isDaoqu = widget => widget?.id === 'daoqu-yudie' && widget.sidecarSpec?.scopedReports === true;

export function isEmptyAssistantReply(msg) {
  if (!msg || msg.is_user || msg.is_system) return false;
  const empty = text => /^(?:\.{3}|…+)?$/.test(String(text ?? '').trim());
  return empty(msg.mes) && empty(msg.swipes?.[msg.swipe_id ?? 0]);
}

export function scanSubject(access) {
  const c = access.context;
  const name = c.target || String(safeVal(access.stat?.主角?.姓名) || '主角').trim();
  const side = c.target ? 'char' : 'user';
  return { name, side, key: side + '::' + name };
}

const subject = scanSubject;

function resolveMember(widget, stat, side, targetCharName) {
  const access = liveWidgetAccess(widget, sourceStat(stat), { side, targetCharName }, true);
  return access.panel && access.context.inScene ? access : null;
}

export function authorizedRoster(widget, access, state) {
  if (!isDaoqu(widget) || !access?.panel || !access.context.inScene) return [];
  const stat = sourceStat(access.stat);
  const people = eligibleTargets(stat).filter(t => t.gender === 'female');
  const candidates = people.map(t => resolveMember(widget, stat, 'char', t.name));
  if (access.context.hero === 'female') candidates.push(resolveMember(widget, stat, 'user', ''));
  return candidates.filter(Boolean).map(member => {
    const target = subject(member);
    return {
      ...target, token: accessToken(member.context),
      scanned: !!scopeWidgetState(state || {}, member).reports?.[target.key],
    };
  }).sort((a,b) => Number(a.scanned) - Number(b.scanned));
}

export function scanRecord(rows, focusNote, size) {
  const targets = rows.map(({key,side,name}) => ({key,side,name}));
  const names = targets.map(t => t.name).join('、');
  const first = targets[0];
  const text = '仅扫描本批「' + names + '」并按完整目标键回传档案' + (focusNote ? '，侧重：' + focusNote : '');
  return targets.length > 1
    ? { kind:'scan_batch', text, targets, targetName:names, focusNote, maxTargets:size }
    : { kind:'scan_single', text, targetName:first.name, targetKey:first.key, targetSide:first.side, focusNote };
}

// Narrative is a relevance signal only. It can narrow the host's list but
// cannot create a person, supply permission, or recover a historical report.
export function affectedScanTargets(widget, stat, narrative) {
  const sentences = String(narrative || '').split(/(?<=[。！？!?；;\n])/)
    .filter(line => /双修|亲吻|接吻|亲密接触|缠绵|同房|怀孕|妊娠|孕育|临产|分娩|诞下|秘戏法器|调教/.test(line)
      && !/从未|并未|没有|没能|未曾|不曾|尚未|拒绝|打算|询问|谈论|计划|提到|传闻|回忆|假如|如果|将要|是否|能否|功法|典籍|秘籍|宗门|拍卖|提示词|指令|JSON|\{|::|<|>|[？?]/.test(line));
  if (!sentences.length) return [];
  const source = sourceStat(stat);
  const hero = safeVal(source?.主角);
  const names = eligibleTargets(source).filter(t => t.gender === 'female').map(t => t.name);
  const heroName = String(safeVal(hero?.姓名) || '').trim();
  // A short name inside a longer name is not a second participant, even
  // when the longer name belongs to someone outside the allowed roster.
  const known = new Set([heroName,...['人物','道侣','灵宠'].flatMap(k => Object.keys(safeVal(source[k]) || {}))]);
  const mentioned = (line, name) => {
    if (!line.includes(name)) return false;
    for (const other of known) {
      if (other !== name && other.includes(name)) line = line.replaceAll(other, ' ');
    }
    return line.includes(name);
  };
  const members = [];
  for (const name of names) {
    if (name === heroName || !sentences.some(line => mentioned(line,name))) continue;
    const candidate = resolveMember(widget,source,'char',name);
    // Browsing a HUD tab is not evidence about this sentence's participants.
    if (candidate) members.push(candidate);
  }
  if (heroName && !names.includes(heroName) && sentences.some(line => mentioned(line,heroName) || /我|本尊/.test(line))) {
    const candidate = resolveMember(widget,source,'user','');
    if (candidate) members.push(candidate);
  }
  return members;
}

// Do not send the caller's record verbatim for multi-person requests. Only
// the host-issued rows and the user's focus note enter this batch.
export function prepareScanPlan(widget, access, rows, size, focusNote) {
  if (!rows?.length || rows.some(row => !row) || new Set(rows.map(r => r.key)).size !== rows.length ||
      scanMembers(widget, access, rows).length !== rows.length) return null;
  const scanHead = rows.slice(0,size);
  const scanTail = rows.slice(size);
  const record = scanRecord(scanHead,String(focusNote || '').trim(),size);
  return { record, scope:{scanHead,scanTail,scanSize:size,scanFocus:record.focusNote} };
}

// During prompt compilation only, join the per-person snapshots of the
// confirmed batch. Never publish the tail or a whole private state bucket.
export function scanPromptView(widget,access,head,state) {
  const members = scanMembers(widget,access,head);
  if (members.length !== head.length) return null;
  const stat = { 主角:access.stat.主角, 道侣:{}, 人物:{} };
  const reports = {};
  for (const member of members) {
    Object.assign(stat.道侣,member.stat.道侣);
    Object.assign(stat.人物,member.stat.人物);
    Object.assign(reports,scopeWidgetState(state || {},member).reports);
  }
  return clone({stat,state:{reports,queuedMainTargets:head.map(({key,name,side})=>({key,name,side}))}});
}

export function scanMembers(widget, access, plan) {
  if (!access?.panel || !isDaoqu(widget)) return [];
  if (!plan) return access.context.inScene ? [access] : [];
  const result = [];
  for (const row of plan) {
    const member = resolveMember(widget, access.stat, row.side, row.side === 'char' ? row.name : '');
    if (member && sameAccess(row.token, member.context) && subject(member).key === row.key) result.push(member);
  }
  return result;
}

// Permit legacy single-report and array shapes, but never guess a name in a
// batch or copy an explicitly different side into the selected person's row.
function selectRecord(payload, who, single, ambiguous) {
  const rows = payload?.reports ?? payload?.report ?? payload;
  if (!object(rows) && !Array.isArray(rows)) return null;
  const list = Array.isArray(rows) ? rows.map(row => ['',row])
    : payload?.reports != null || Object.keys(rows).some(k => /^(char|user)::/.test(k)) || Object.hasOwn(rows,who.name)
      ? Object.entries(rows) : [['',rows]];
  const hits = [];
  for (const [key, row] of list) {
    if (!object(row)) continue;
    const identity = [key, row.key, row.targetKey, row.targetName, row.name].filter(Boolean);
    if (!identity.length && (!single || list.length !== 1)) continue;
    if (identity.some(k => k !== who.key && k !== who.name)) continue;
    if (row.side && row.side !== who.side) continue;
    if (ambiguous && !identity.includes(who.key) && row.side !== who.side && row.targetSide !== who.side) continue;
    hits.push(row);
  }
  return hits.length === 1 ? hits[0] : null;
}

const numeric = v => (typeof v === 'number' || (typeof v === 'string' && v.trim())) && Number.isFinite(Number(v));
const partKeys = new Set(['throat','chest','armpit','navel','clitoris','vagina','womb','limbs','anus']);
const partValue = v => numeric(Array.isArray(v) ? v[0] : object(v) ? v.devPercent ?? v.percent : v);

function validReport(row) {
  if (!object(row)) return false;
  let present = false;
  for (const key of ['sensitivityScore','tierLevel','arousalCurrent','arousalMax','erosionScore','pregnancyCount']) {
    if (!Object.hasOwn(row, key)) continue;
    if (!numeric(row[key])) return false;
    present = true;
  }
  if (row.parts !== undefined) {
    const parts = Array.isArray(row.parts) ? row.parts.map(p => [p?.key,p]) : Object.entries(row.parts || {});
    if (parts.some(([key,v]) => partKeys.has(key) && !partValue(v))) return false;
    if (parts.some(([key,v]) => partKeys.has(key) && partValue(v))) present = true;
  }
  for (const group of ['equipped','history']) {
    const list = row.toys?.[group];
    if (list !== undefined && (!Array.isArray(list) || !list.every(object))) return false;
    if (list) present = true;
  }
  for (const key of ['cravings','servicePrefs','trainingLogs','unlockedPlays','highlights']) {
    const list = row[key];
    if (list === undefined) continue;
    if (!Array.isArray(list) || list.some(item => !object(item) && typeof item !== 'string')) return false;
    if (key !== 'highlights' || list.length) present = true;
  }
  for (const field of ['experienceCounters','experienceCounts']) {
    const counters = row[field];
    if (counters === undefined) continue;
    if (!object(counters)) return false;
    for (const key of ['pregnancy','intimacy','union','discipline']) {
      const group = counters[key];
      if (group === undefined) continue;
      if (!Array.isArray(group) && !object(group)) return false;
      const entries = Array.isArray(group) ? group.map(item => [item?.label,item?.count ?? item?.value]) : Object.entries(group);
      for (const [name,value] of entries) {
        if (!name || (name === '孕育历时' ? !String(value ?? '').trim() : !numeric(value))) return false;
        present = true;
      }
    }
  }
  return present || ['tierTitle','chastityMark','bodyFigure','equippedSummary','pregnancyStatus']
    .some(k => typeof row[k] === 'string' && row[k].trim());
}

export function matchedReports(payload, members, single) {
  if (!object(payload) || Object.hasOwn(payload,'v')) return null;
  const reports = {};
  for (const member of members) {
    const who = subject(member);
    const stat = sourceStat(member.stat);
    const sameName = String(safeVal(safeVal(stat?.主角)?.姓名) || '').trim() === who.name &&
      ['道侣','人物','灵宠'].some(k => Object.hasOwn(safeVal(stat?.[k]) || {},who.name));
    const row = selectRecord(payload,who,single,sameName);
    if (!validReport(row)) continue;
    const packet = { reports: { [who.key]:row } };
    const outer = payload?.reports || payload?.report ? { ...payload, reports: packet.reports, report:undefined } : packet;
    if (matchesActionTargets(member, outer)) reports[who.key] = row;
  }
  return Object.keys(reports).length ? { reports } : null;
}

// Give the legacy decoder exactly one person's data at a time. It can neither
// publish state nor retire actions. Commit and UI acknowledgement belong to
// the host after validated readback of the full set of accepted rows.
export function stageReports(widget, members, payload, before, meta) {
  const changes = [];
  for (const member of members) {
    const who = subject(member);
    if (!Object.hasOwn(payload.reports, who.key)) continue;
    const current = clone(scopeWidgetState(before, member));
    const record = { kind:'scan_single', targetKey:who.key, targetName:who.name, targetSide:who.side };
    let next;
    const outcome = widget.sidecarSpec.onIngestSidecar(
      { reports: { [who.key]:clone(payload.reports[who.key]) } }, meta, {
        getStatData: () => clone(member.stat),
        getWidgetState: () => clone(current),
        getPendingActions: () => [record],
        setWidgetState: patch => { next = patch(clone(current)); },
        notify: () => {},
      });
    const report = next?.reports?.[who.key];
    if (!report || !outcome?.ok || !outcome.updatedKeys?.includes(who.key) || !matchesActionTargets(member, report)) continue;
    const { target, targetRef, legacyRef, side, group } = member.context;
    changes.push({ ...who, report, previous:current.reports?.[who.key],
      access:{ panel:true, context:{ target, targetRef, legacyRef, side, group },
        stat:{ 主角:{ 姓名:who.side === 'user' ? who.name : '' } } } });
  }
  return { changes, floorKey:meta.chatId + '::' + meta.messageId, savedAt:Date.now() };
}

export function mergeReports(before, scan, equal) {
  let merged = before;
  for (const {key, report, previous, access} of scan.changes) {
    const current = scopeWidgetState(merged, access);
    if (!equal(current.reports?.[key], previous)) return null;
    const clearedKeys = { ...current.clearedKeys };
    delete clearedKeys[key];
    merged = scopedStatePatch({ reports:{[key]:report}, clearedKeys,
      floorSnapshots:{ [scan.floorKey]:{ savedAt:scan.savedAt } } }, access, [])(merged);
  }
  return merged;
}

export function reportsMatch(bucket, scan, equal) {
  return !!bucket?.floorSnapshots?.[scan.floorKey] && scan.changes.every(({access,key,report}) =>
    equal(scopeWidgetState(bucket, access).reports?.[key], report));
}

// Rebuild the exact same candidate when a save acknowledgement is lost.
// This lets the host compare the entire bucket without caching a second
// copy of everybody's reports in the action or restoring stale local data.
export function scanCandidate(before, scan, equal) {
  const prev = before.v2 || {};
  if ((prev.version != null && prev.version !== 2) || prev.rollbackReadonly ||
      (Number(prev.rev) || 0) + 1 !== scan.rev) return null;
  const next = mergeReports(before,scan,equal);
  if (!next) return null;
  next.v2 = {...next.v2, version:2, rev:scan.rev, lastOpId:scan.opId, updatedAt:scan.savedAt};
  if (!prev.preMigrationBackup && prev.version !== 2) {
    next.v2.preMigrationBackup = {
      widgetId:'daoqu-yudie', chatId:scan.chatId, legacyVersion:before.version ?? 1,
      branch:scan.swipe, backedUpAt:scan.savedAt, raw:clone(before),
      keys:Object.keys(before).filter(k => k !== 'v2').slice(0,24),
    };
  }
  return next;
}
