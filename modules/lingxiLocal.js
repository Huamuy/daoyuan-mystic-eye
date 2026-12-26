// W01 alone is always present. Its inventory is the authorized view, never a synthetic settlement source.
import {
  adoptVerifiedWidgetBucket,
  awaitCapturedHostSave,
  readRealStWidgetBucketFromDisk,
  resolveHostRecord,
  runWithHostSaveCapture,
  sessionKeyOf,
} from './l2HostStoreCoordinator.js';
import { isQiyunItemSuppressed } from './fortuneUiRegistry.js';
import { sourceStat } from './fortuneView.js';
import { safeVal } from '../core/vwd.js';
import { warnOnce } from '../core/runtimeGuards.js';

const SUPPORTED_V2_VERSION = 2;
const ROLLBACK_WINDOW_FLOORS = 16;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const lingxiResourceLocks = new Map();
const lingxiStateLocks = new Map();

function cleanStr(val, fallback = '') {
  if (val === undefined || val === null) return fallback;
  return String(val).trim();
}

async function withSerialLock(lockMap, key, fn) {
  const prev = lockMap.get(key) || Promise.resolve();
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const tail = prev.then(() => gate, () => gate);
  lockMap.set(key, tail);
  await prev.catch(() => { warnOnce('前置串行锁异常已隔离'); });
  try {
    return await fn();
  } finally {
    release();
    if (lockMap.get(key) === tail) lockMap.delete(key);
  }
}

function serializeResourceScope(chatId, resourceScope, fn) {
  return withSerialLock(lingxiResourceLocks, JSON.stringify([cleanStr(chatId, 'default'), cleanStr(resourceScope, 'stat_data')]), fn);
}

function assertValidWidgetState(candidate) {
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
    return { ok: false, reason: '组件状态必须为普通对象' };
  }
  const ancestors = new Set();
  function walk(node, depth, path) {
    if (depth > 24) return `对象层级超过上限（${path}）`;
    if (node === null || node === undefined) return '';
    const t = typeof node;
    if (t === 'boolean') return '';
    if (t === 'number') return Number.isFinite(node) ? '' : `包含非有限数值（${path}）`;
    if (t === 'string') return node.length <= 200_000 ? '' : `字符串超出长度上限（${path}）`;
    if (t !== 'object') return `包含不可序列化的类型 ${t}（${path}）`;
    if (ancestors.has(node)) return `检测到循环引用（${path}）`;
    if (!Array.isArray(node)) {
      const proto = Object.getPrototypeOf(node);
      if (proto !== Object.prototype && proto !== null) return `包含非普通对象实例（${path}）`;
    }
    ancestors.add(node);
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i += 1) {
        const err = walk(node[i], depth + 1, `${path}[${i}]`);
        if (err) { ancestors.delete(node); return err; }
      }
    } else {
      for (const k of Object.keys(node)) {
        if (FORBIDDEN_KEYS.has(k)) { ancestors.delete(node); return `包含非法键名 ${k}（${path}）`; }
        const err = walk(node[k], depth + 1, `${path}.${k}`);
        if (err) { ancestors.delete(node); return err; }
      }
    }
    ancestors.delete(node);
    return '';
  }
  const walkErr = walk(candidate, 0, 'root');
  if (walkErr) return { ok: false, reason: walkErr };
  const ledger = candidate.v2?.actionLedger;
  if (ledger && typeof ledger === 'object') {
    for (const field of ['active', 'receipts']) {
      if (!Array.isArray(ledger[field])) continue;
      const seen = new Set();
      for (const item of ledger[field]) {
        const aid = cleanStr(item?.actionId);
        if (!aid) return { ok: false, reason: `账本 ${field} 含空动作编号` };
        if (seen.has(aid)) return { ok: false, reason: `账本 ${field} 含重复动作编号：${aid}` };
        seen.add(aid);
      }
    }
  }
  try {
    const json = JSON.stringify(candidate);
    if (typeof json !== 'string' || json.length > 2_000_000) return { ok: false, reason: '状态体积超过安全上限' };
    return { ok: true, safe: JSON.parse(json) };
  } catch (err) {
    return { ok: false, reason: `JSON 往返校验失败：${err?.message || '未知异常'}` };
  }
}

function cloneFast(value) {
  if (value == null || typeof value !== 'object') return value;
  return JSON.parse(JSON.stringify(value));
}

function recordFloorMutationLocal(state, { chatId = 'default', widgetId = '', floor, swipeId = 0, actionId = '', sourceIds = [], beforeState = {}, summary = '' } = {}) {
  const floorNum = Number(floor);
  if (!Number.isInteger(floorNum) || floorNum < 0) throw new Error(`无效的楼层序号：${String(floor)}`);
  const base = state && typeof state === 'object' ? cloneFast(state) : {};
  const v2 = base.v2 && typeof base.v2 === 'object' ? { ...base.v2 } : { version: 2, rev: 0 };
  const prevJournal = v2.floorJournal && typeof v2.floorJournal === 'object'
    ? cloneFast(v2.floorJournal)
    : { version: 2, chatId: cleanStr(chatId, 'default'), widgetId: cleanStr(widgetId), latestFloor: floorNum, earliestRecordedFloor: floorNum, entries: {} };
  const key = String(floorNum);
  const swipeStr = cleanStr(swipeId, '0');
  const op = { actionId: cleanStr(actionId), swipeId: swipeStr, sourceIds: Array.isArray(sourceIds) ? sourceIds.map((s) => cleanStr(s)).filter(Boolean) : [], summary: cleanStr(summary), recordedAt: Date.now() };
  const existing = prevJournal.entries[key];
  if (existing && cleanStr(existing.swipeId, '0') === swipeStr) {
    existing.operations = [...(Array.isArray(existing.operations) ? existing.operations : []), op];
  } else {
    const stripped = beforeState && typeof beforeState === 'object' ? cloneFast(beforeState) : {};
    if (stripped.v2 && typeof stripped.v2 === 'object') {
      const { floorJournal: _fj, actionLedger: _al, ...restV2 } = stripped.v2;
      if (Object.keys(restV2).length > 0) stripped.v2 = restV2;
      else delete stripped.v2;
    }
    prevJournal.entries[key] = { floor: floorNum, swipeId: swipeStr, preState: stripped, operations: [op], backupRef: `backup://${cleanStr(chatId, 'default')}/${cleanStr(widgetId)}/floor-${floorNum}` };
  }
  prevJournal.latestFloor = Math.max(Number(prevJournal.latestFloor ?? floorNum), floorNum);
  prevJournal.earliestRecordedFloor = Math.min(Number(prevJournal.earliestRecordedFloor ?? floorNum), floorNum);
  const minKeep = prevJournal.latestFloor - (ROLLBACK_WINDOW_FLOORS - 1);
  for (const k of Object.keys(prevJournal.entries)) {
    if (Number(k) < minKeep) delete prevJournal.entries[k];
  }
  v2.floorJournal = prevJournal;
  base.v2 = v2;
  return base;
}

async function commitVersionedWidgetStateLocal(hostStore, {
  chatId = 'default', widgetId = '', branch = '0', floor = undefined, actionId = '', sourceIds = [],
  expectedRev = undefined, opId = '', update, statData = null, sessionId = '', requireStrongConfirmation = false,
} = {}) {
  const cleanWid = cleanStr(widgetId);
  if (!cleanWid || typeof hostStore?.getWidgetState !== 'function' || typeof hostStore?.setWidgetState !== 'function') {
    return { ok: false, reason: '缺少有效的状态读写接口' };
  }
  const cleanOpId = cleanStr(opId) || `op_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  return withSerialLock(lingxiStateLocks, JSON.stringify([cleanStr(chatId, 'default'), cleanWid]), async () => {
    let rawBefore;
    try { rawBefore = hostStore.getWidgetState(cleanWid); } catch (err) {
      return { ok: false, readFailed: true, reason: `读取组件状态失败：${err?.message || '异常'}` };
    }
    const before = rawBefore && typeof rawBefore === 'object' && !Array.isArray(rawBefore) ? rawBefore : {};
    if (before.v2?.version !== undefined && before.v2?.version !== null && Number(before.v2.version) > SUPPORTED_V2_VERSION) {
      return { ok: false, readonly: true, version: Number(before.v2.version), reason: '存档版本高于当前支持版本，仅限只读' };
    }
    if (before.v2?.rollbackReadonly === true) {
      return { ok: false, readonly: true, rollbackFrozen: true, reason: '该组件已触发只读保护，禁止继续写入' };
    }
    const beforeValidation = assertValidWidgetState(before);
    if (!beforeValidation.ok) {
      return { ok: false, readonly: true, validationFailed: true, reason: beforeValidation.reason };
    }
    const beforeRev = Number.isFinite(Number(before.v2?.rev)) ? Number(before.v2.rev) : 0;
    const beforeLastOpId = cleanStr(before.v2?.lastOpId);
    const beforeStable = stableJson(before);
    if (expectedRev !== undefined && expectedRev !== null && beforeRev !== Number(expectedRev)) {
      return { ok: false, conflict: true, currentRev: beforeRev, expectedRev: Number(expectedRev), reason: '状态版本冲突，请重读后再试' };
    }
    const clonedBefore = beforeValidation.safe;
    const hasMigratedV2 = Boolean(clonedBefore.v2 && typeof clonedBefore.v2 === 'object' && (Number(clonedBefore.v2.version) >= SUPPORTED_V2_VERSION || clonedBefore.v2.preMigrationBackup));
    const baseV2 = hasMigratedV2
      ? { ...clonedBefore.v2 }
      : {
          ...(clonedBefore.v2 && typeof clonedBefore.v2 === 'object' ? clonedBefore.v2 : {}),
          version: SUPPORTED_V2_VERSION,
          rev: beforeRev,
          preMigrationBackup: { chatId: cleanStr(chatId, 'default'), widgetId: cleanWid, legacyVersion: clonedBefore.version ?? 1, branch: cleanStr(branch, '0'), backedUpAt: Date.now(), raw: cloneFast(clonedBefore) },
        };
    let updatedV2;
    try {
      updatedV2 = update(cloneFast(baseV2), cloneFast(clonedBefore));
    } catch (err) {
      return { ok: false, reason: `状态构造异常：${err?.message || '未知异常'}` };
    }
    if (!updatedV2 || typeof updatedV2 !== 'object' || Array.isArray(updatedV2)) {
      return { ok: false, validationFailed: true, reason: '更新函数必须返回普通 v2 状态对象' };
    }
    const nextRev = beforeRev + 1;
    const mergedV2 = { ...baseV2, ...updatedV2, version: SUPPORTED_V2_VERSION, rev: nextRev, lastOpId: cleanOpId };
    if (baseV2.preMigrationBackup && !mergedV2.preMigrationBackup) mergedV2.preMigrationBackup = baseV2.preMigrationBackup;
    let candidate = { ...clonedBefore, v2: mergedV2 };
    if (floor !== undefined && floor !== null && String(floor).trim() !== '') {
      const floorNum = Number(floor);
      if (Number.isInteger(floorNum) && floorNum >= 0) {
        candidate = recordFloorMutationLocal(candidate, { chatId, widgetId: cleanWid, floor: floorNum, swipeId: cleanStr(branch, '0'), actionId: cleanStr(actionId), sourceIds: Array.isArray(sourceIds) ? sourceIds : [], beforeState: clonedBefore, summary: cleanOpId });
      }
    }
    const checked = assertValidWidgetState(candidate);
    if (!checked.ok) return { ok: false, validationFailed: true, reason: checked.reason };
    let boundaryConflict = false;
    const captureInfo = runWithHostSaveCapture(hostStore, {
      widgetId: cleanWid, statData: statData || null, sessionId: cleanStr(sessionId), opId: cleanOpId,
      writeFn: () => hostStore.setWidgetState(cleanWid, (liveCurrent) => {
        const liveObj = liveCurrent && typeof liveCurrent === 'object' && !Array.isArray(liveCurrent) ? liveCurrent : {};
        const liveRev = Number.isFinite(Number(liveObj.v2?.rev)) ? Number(liveObj.v2.rev) : 0;
        if (liveRev !== beforeRev || cleanStr(liveObj.v2?.lastOpId) !== beforeLastOpId || stableJson(liveObj) !== beforeStable) {
          boundaryConflict = true;
          return liveCurrent;
        }
        return checked.safe;
      }),
    });
    if (boundaryConflict) return { ok: false, conflict: true, reason: '写入边界发生并发变更，已放弃覆盖' };
    const saveAck = await awaitCapturedHostSave(captureInfo, { expectedChatId: cleanStr(chatId, 'default'), requireStrongConfirmation: Boolean(requireStrongConfirmation) });
    if (!saveAck.ok) {
      return { ok: false, saveFailed: true, deferred: Boolean(saveAck.deferred), chatChanged: Boolean(saveAck.chatChanged), needsReview: !saveAck.deferred && !saveAck.chatChanged, persistenceStatus: saveAck.persistenceStatus, reason: saveAck.reason };
    }
    let readback;
    try { readback = hostStore.getWidgetState(cleanWid); } catch (err) {
      return { ok: false, readbackMismatch: true, needsReview: true, reason: `状态读回异常：${err?.message || '未知异常'}` };
    }
    if (Number(readback?.v2?.rev) !== nextRev || cleanStr(readback?.v2?.lastOpId) !== cleanOpId || (readback !== checked.safe && stableJson(readback?.v2) !== stableJson(checked.safe.v2))) {
      return { ok: false, readbackMismatch: true, needsReview: true, reason: '状态读回校验不一致，已转入待核对' };
    }
    return {
      ok: true, backedUp: !hasMigratedV2, rev: nextRev, opId: cleanOpId, state: readback,
      persistenceStatus: saveAck.persistenceStatus === 'confirmed' || hostStore.hasConfirmedPersistence === true ? 'confirmed' : saveAck.persistenceStatus || 'deferred',
    };
  });
}

const id = 'tianming-zaohua-tai';
const INTENT_VERSION = 2;
const READBACK_WAIT_MS = [0, 25, 60, 120];
const VALID_KINDS = new Set(['borrow', 'return', 'enhance', 'form', 'jade', 'sync']);
const VALID_WRITE_STATES = new Set(['dispatched', 'write_ok_unconfirmed', 'explicit_rejected']);
const SLOT_UNLOCK_ACT = Object.freeze({
  slot_1: 0, slot_2: 0, slot_3: 0, slot_4: 0, slot_5: 3, slot_6: 5,
});
const SLOT_IDS = Object.freeze(Object.keys(SLOT_UNLOCK_ACT));
const SLOT_LABELS = Object.freeze({
  slot_1: '天枢阵眼', slot_2: '青龙阵眼', slot_3: '朱雀阵眼',
  slot_4: '玄武阵眼', slot_5: '太阴衍眼', slot_6: '太阳衍眼',
});
const SLOT_ENHANCE_COSTS = Object.freeze([20, 45, 80, 130, 200]);
const SCHEMA4_KEYS = new Set([
  'schemaVersion', 'activeChatId', 'realmOrigin', 'actStage', 'zaohuaEssence',
  'firstCondenseBonusClaimed', 'resonanceCount', 'unlockedForms', 'transmogLockedForm',
  'bondLevel', 'isDaolvPromoted', 'syncYujianEnabled', 'moodLine', 'chatChannel',
  'pendingEchoSummary', 'slots', 'secondmentLedger', 'echoLogs', 'ingestedFloors', 'floorSnapshots',
]);
const text = value => String(safeVal(value) ?? '').trim();

// JSON objects can be re-ordered by MVU and disk serialization.
function equal(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(k => Object.hasOwn(b, k) && equal(a[k], b[k]));
}

function stableJson(value) {
  if (value === null || value === undefined) return 'null';
  if (typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map(k => `${JSON.stringify(k)}:${stableJson(value[k])}`).join(',')}}`;
}

function unwrapDeep(val) {
  const v = safeVal(val);
  if (v === null || v === undefined || typeof v !== 'object') return v ?? null;
  if (Array.isArray(v)) return v.map(unwrapDeep);
  const out = {};
  for (const [k, item] of Object.entries(v)) {
    if (k.startsWith('$')) continue;
    out[k] = unwrapDeep(item);
  }
  return out;
}

// Match readHeldFortunes/displayItem normalization so legacy cards missing
// 使用状态/类型/压制状态 or using 描述/状态 do not trigger false mismatches.
function fortuneSnapshot(raw) {
  const item = safeVal(raw);
  if (item == null || Array.isArray(item)) return null;
  if (typeof item === 'string') {
    return { 类型: '被动', 效果: text(item), 使用状态: '常驻', 压制状态: '正常' };
  }
  if (typeof item !== 'object') return null;
  return {
    类型: text(item.类型) || '被动',
    效果: text(item.效果 ?? item.描述),
    使用状态: text(item.使用状态) || text(item.状态) || '常驻',
    压制状态: text(item.压制状态) || '正常',
  };
}

// Compare only the card slice W01 reads/writes (involved fortunes + Lingxi
// companion/jade/partner entries). Never compare or store the whole 主角 object,
// because mutateStatDataSafe legitimately prunes 0-qty 储物袋 items and clamps vitals.
function cardSlice(stat, keys = []) {
  if (!stat || typeof stat !== 'object') return null;
  const hero = safeVal(stat.主角);
  if (!hero || typeof hero !== 'object') return null;
  const qiyun = safeVal(hero.气运);
  const fortunes = {};
  for (const key of keys) {
    fortunes[key] = fortuneSnapshot(qiyun?.[key]);
  }
  return {
    fortunes,
    npc: unwrapDeep(safeVal(stat.人物)?.灵汐),
    jade: unwrapDeep(safeVal(stat.玉简)?.灵汐),
    partner: unwrapDeep(safeVal(stat.道侣)?.灵汐),
  };
}

function isValidCardSlice(slice, keys) {
  if (!slice || typeof slice !== 'object' || Array.isArray(slice)) return false;
  if (!slice.fortunes || typeof slice.fortunes !== 'object' || Array.isArray(slice.fortunes)) return false;
  const sliceKeys = Object.keys(slice.fortunes);
  if (sliceKeys.length !== keys.length || !keys.every(k => Object.hasOwn(slice.fortunes, k))) return false;
  return Object.hasOwn(slice, 'npc') && Object.hasOwn(slice, 'jade') && Object.hasOwn(slice, 'partner');
}

function baseSubset(raw, keys) {
  const out = {};
  for (const k of keys) {
    if (k !== 'v2' && Object.hasOwn(raw || {}, k) && raw[k] !== undefined) {
      out[k] = structuredClone(raw[k]);
    }
  }
  return out;
}

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

// A rejected final save may have updated the in-memory bucket. Keep that
// particular receipt/op locked across remounts until disk confirms or chat reloads.
const unconfirmed = new Map();
// Track write outcomes in memory as an extra defense if marking writeState on disk fails.
const unconfirmedWriteOps = new Set();
const borrowed = '造化台借调';
const fail = reason => ({ ok: false, reason, blocked: true });
const uncertain = () => ({ ok: false, needsReview: true, reason: '写入未全部确认，请核对原卡或重开原聊天，勿重复操作。' });

function identity(access) {
  const c = access.context;
  return JSON.stringify([sessionKeyOf(c.sessionId), c.chatId, c.floor, c.swipe, c.revision, c.side, c.targetRef]);
}

function inventory(access) {
  return access.records.filter(e => e.route && !e.ambiguous && e.key === e.name).map(e => ({
    key: e.key, id: e.route.id, poolId: e.route.poolId, pairedId: e.route.pairedId,
    use: e.use, pressure: e.pressure, type: e.type, effect: e.effect,
  }));
}

function sameSourceIdentity(expected, actual) {
  return Boolean(expected && actual &&
    expected.key === actual.key &&
    expected.id === actual.id &&
    expected.poolId === actual.poolId &&
    expected.type === actual.type &&
    expected.effect === actual.effect &&
    expected.use === actual.use);
}

// Do not let a component supply arbitrary changes to the card. Only copy the two
// companion records and the suppression flag of precisely identified fortunes.
function project(stat, proposed, sources, nextState, priorState) {
  const copy = structuredClone(stat);
  for (const { key, pressure } of sources) {
    const rawItem = copy.主角?.气运?.[key];
    const snap = fortuneSnapshot(rawItem);
    const nextSnap = fortuneSnapshot(proposed.主角?.气运?.[key]);
    if (!snap || !nextSnap || snap.压制状态 !== pressure) throw Error('气运状态已变化');
    const flag = nextSnap.压制状态;
    const expected = nextState.secondmentLedger?.[key] ? borrowed : priorState.secondmentLedger?.[key]?.source?.pressure;
    if (!expected || flag !== expected) throw Error('借调状态不符');
    const targetItem = safeVal(rawItem);
    if (typeof targetItem === 'string') {
      copy.主角.气运[key] = { ...snap, 压制状态: flag };
    } else {
      targetItem.压制状态 = flag;
    }
  }
  for (const branch of ['人物', '玉简']) {
    const entry = proposed[branch]?.灵汐;
    if (!entry || equal(unwrapDeep(copy[branch]?.灵汐), unwrapDeep(entry))) continue;
    if (branch === '人物' && safeVal(copy.道侣)?.灵汐) throw Error('同名道侣由原卡维护');
    const fields = branch === '人物'
      ? ['性别','头衔','境界','好感','关系阶段','生命','灵力','修为','道心','性格','描述']
      : ['性别','境界','关系','好感度','历史记录'];
    if (Object.keys(entry).length !== fields.length || !fields.every(k => Object.hasOwn(entry, k))) {
      throw Error('灵汐记录格式不兼容');
    }
    (copy[branch] ??= {}).灵汐 = entry;
  }
  return copy;
}

function summarizeCardStatus(stat, keys = []) {
  const slice = cardSlice(stat, keys);
  if (!slice) return '';
  const parts = [];
  for (const key of keys) {
    const f = slice.fortunes[key];
    parts.push(f ? `「${key}」压制状态：${f.压制状态}` : `「${key}」不在原卡气运中`);
  }
  parts.push(`人物·灵汐：${slice.npc ? '已存在' : '无'}`);
  if (slice.jade) parts.push('玉简·灵汐：已存在');
  if (slice.partner) parts.push('道侣·灵汐：已存在');
  return parts.join('；');
}

function summarizeTargetAction(intent) {
  if (!intent || typeof intent !== 'object') return '';
  const target = intent.targetState;
  const base = intent.baseState || {};
  if (intent.kind === 'borrow' && target?.secondmentLedger) {
    const parts = [];
    for (const key of Array.isArray(intent.keys) ? intent.keys : []) {
      const prevSlot = base.secondmentLedger?.[key]?.slotId || '';
      const nextSlot = target.secondmentLedger?.[key]?.slotId || '';
      if (nextSlot && prevSlot && prevSlot !== nextSlot) {
        parts.push(`「${key}」由${SLOT_LABELS[prevSlot] || prevSlot}移入${SLOT_LABELS[nextSlot] || nextSlot}`);
      } else if (nextSlot) {
        parts.push(`${SLOT_LABELS[nextSlot] || nextSlot} · 借调「${key}」`);
      } else if (prevSlot) {
        parts.push(`${SLOT_LABELS[prevSlot] || prevSlot} · 归还「${key}」`);
      }
    }
    if (parts.length) return parts.join('，');
  }
  if (intent.kind === 'return' && Array.isArray(intent.keys) && intent.keys.length) {
    const key = intent.keys[0];
    const prevSlot = base.secondmentLedger?.[key]?.slotId || '';
    return `${prevSlot ? `${SLOT_LABELS[prevSlot] || prevSlot} · ` : ''}归还「${key}」`;
  }
  if (intent.kind === 'enhance' && target?.slots) {
    const upgraded = SLOT_IDS.find(sid =>
      Number(target.slots?.[sid]?.enhanceLevel || 0) > Number(base.slots?.[sid]?.enhanceLevel || 0)
    );
    if (upgraded) {
      return `${SLOT_LABELS[upgraded]}温养至 +${target.slots[upgraded].enhanceLevel}`;
    }
  }
  return { borrow: '借运', return: '归还', enhance: '阵眼温养', form: '形态幻化', jade: '玉简同步', sync: '状态同步' }[intent.kind] || '';
}

function isLegalTargetTransition(intent, liveSlice) {
  if (!VALID_KINDS.has(intent?.kind)) return false;
  const target = intent.targetState;
  const base = intent.baseState;
  if (!target || typeof target !== 'object' || Array.isArray(target) ||
      target.schemaVersion !== 4 || Object.hasOwn(target, 'v2') ||
      !assertValidWidgetState(target).ok) {
    return false;
  }
  if (!base || typeof base !== 'object' || Array.isArray(base)) return false;
  if (!Object.keys(target).every(k => SCHEMA4_KEYS.has(k))) return false;

  const baseAct = Number(base.actStage || 0);
  const targetAct = Number(target.actStage || 0);
  if (!Number.isInteger(baseAct) || baseAct < 0 || baseAct > 5 ||
      !Number.isInteger(targetAct) || targetAct < 0 || targetAct > 5) {
    return false;
  }

  const beforeEssence = Number(intent.beforeEssence);
  const afterEssence = Number(intent.afterEssence);
  if (!Number.isSafeInteger(beforeEssence) || beforeEssence < 0 ||
      !Number.isSafeInteger(afterEssence) || afterEssence < 0) {
    return false;
  }
  if (Number(base.zaohuaEssence || 0) !== beforeEssence ||
      Number(target.zaohuaEssence || 0) !== afterEssence) {
    return false;
  }

  // Block smuggling unrelated progress fields (resonanceCount, echoLogs, moodLine, etc.)
  if (Number(target.resonanceCount || 0) !== Number(base.resonanceCount || 0)) return false;
  if (!equal(Array.isArray(target.echoLogs) ? target.echoLogs : [], Array.isArray(base.echoLogs) ? base.echoLogs : [])) return false;
  if (!equal(target.ingestedFloors || {}, base.ingestedFloors || {})) return false;
  if (!equal(target.floorSnapshots || {}, base.floorSnapshots || {})) return false;
  if (String(target.pendingEchoSummary || '') !== String(base.pendingEchoSummary || '')) return false;
  if ((target.chatChannel === 'main-chat' ? 'main-chat' : 'immediate') !== (base.chatChannel === 'main-chat' ? 'main-chat' : 'immediate')) return false;
  if (String(target.moodLine || '') !== String(base.moodLine || '')) return false;
  if (String(target.activeChatId || '') !== String(base.activeChatId || '')) return false;
  if (Boolean(target.isDaolvPromoted) !== false) return false;
  if (intent.kind !== 'jade' && (target.syncYujianEnabled !== false) !== (base.syncYujianEnabled !== false)) return false;
  if (intent.kind !== 'form' && (target.transmogLockedForm ?? null) !== (base.transmogLockedForm ?? null)) return false;
  const baseBond = Math.max(0, Math.min(100, Math.round(Number(base.bondLevel ?? 65))));
  const npcBondRaw = Number(safeVal(liveSlice?.npc?.好感));
  const expectedBond = Math.max(baseBond, Number.isFinite(npcBondRaw) ? Math.max(0, Math.min(100, Math.round(npcBondRaw))) : 0);
  if (target.bondLevel !== undefined && Number(target.bondLevel) !== expectedBond) return false;

  // All 6 slots must be present and well-formed.
  const baseSlots = base.slots && typeof base.slots === 'object' ? base.slots : {};
  const targetSlots = target.slots && typeof target.slots === 'object' ? target.slots : null;
  if (!targetSlots || Object.keys(targetSlots).length !== SLOT_IDS.length ||
      !SLOT_IDS.every(sid => {
        const s = targetSlots[sid];
        return s && typeof s === 'object' && !Array.isArray(s) && s.slotId === sid &&
          typeof s.fortuneName === 'string' &&
          Number.isInteger(s.enhanceLevel) && s.enhanceLevel >= 0 && s.enhanceLevel <= 5 &&
          Number.isInteger(s.equippedAtFloor) && s.equippedAtFloor >= 0;
      })) {
    return false;
  }

  const delta = afterEssence - beforeEssence;
  const sources = Array.isArray(intent.sources) ? intent.sources : [];
  const isFirstCondense = intent.kind === 'borrow' && baseAct === 0 && !base.firstCondenseBonusClaimed;
  if (intent.kind === 'borrow') {
    if (sources.length < 1 || sources.length > 2) return false;
    const expectedAct = baseAct === 0 ? 1 : baseAct;
    if (targetAct !== expectedAct) return false;
    if (isFirstCondense) {
      if (delta !== 25 || target.firstCondenseBonusClaimed !== true) return false;
    } else {
      if (delta !== 0 || Boolean(target.firstCondenseBonusClaimed) !== Boolean(base.firstCondenseBonusClaimed)) return false;
    }
  } else if (intent.kind === 'return') {
    if (sources.length !== 1 || targetAct !== baseAct || delta !== 0 ||
        Boolean(target.firstCondenseBonusClaimed) !== Boolean(base.firstCondenseBonusClaimed)) return false;
  } else if (intent.kind === 'enhance') {
    if (sources.length !== 0 || targetAct !== baseAct || delta >= 0 ||
        Boolean(target.firstCondenseBonusClaimed) !== Boolean(base.firstCondenseBonusClaimed)) return false;
    const upgraded = SLOT_IDS.filter(sid => targetSlots[sid].enhanceLevel !== Number(baseSlots[sid]?.enhanceLevel || 0));
    if (upgraded.length !== 1) return false;
    const sid = upgraded[0];
    const prevLv = Number(baseSlots[sid]?.enhanceLevel || 0);
    if (baseAct < SLOT_UNLOCK_ACT[sid] || targetSlots[sid].enhanceLevel !== prevLv + 1 ||
        -delta !== SLOT_ENHANCE_COSTS[prevLv]) return false;
    if (SLOT_IDS.some(k => targetSlots[k].fortuneName !== String(baseSlots[k]?.fortuneName || ''))) return false;
    if (!equal(target.secondmentLedger || {}, base.secondmentLedger || {})) return false;
  } else {
    if (sources.length !== 0 || targetAct !== baseAct || delta !== 0 ||
        Boolean(target.firstCondenseBonusClaimed) !== Boolean(base.firstCondenseBonusClaimed)) return false;
    if (SLOT_IDS.some(k =>
      targetSlots[k].fortuneName !== String(baseSlots[k]?.fortuneName || '') ||
      targetSlots[k].enhanceLevel !== Number(baseSlots[k]?.enhanceLevel || 0))) return false;
    if (!equal(target.secondmentLedger || {}, base.secondmentLedger || {})) return false;
  }

  if (intent.kind === 'borrow' || intent.kind === 'return') {
    const baseLedger = base.secondmentLedger && typeof base.secondmentLedger === 'object' ? base.secondmentLedger : {};
    const targetLedger = target.secondmentLedger && typeof target.secondmentLedger === 'object' ? target.secondmentLedger : {};

    // Every occupied slot must be unlocked at pre-operation baseAct, with unique fortunes and unchanged enhanceLevel.
    const occupied = [];
    for (const slotId of SLOT_IDS) {
      const slotRec = targetSlots[slotId];
      const fName = slotRec.fortuneName.trim();
      if (fName) {
        if (baseAct < SLOT_UNLOCK_ACT[slotId]) return false;
        occupied.push(fName);
      }
      if (slotRec.enhanceLevel !== Number(baseSlots[slotId]?.enhanceLevel || 0)) {
        return false;
      }
    }
    if (occupied.length !== new Set(occupied).size) return false;

    // Only involved source keys may change in secondmentLedger or slots.
    const sourceKeySet = new Set(sources.map(s => s.key));
    for (const key of new Set([...Object.keys(baseLedger), ...Object.keys(targetLedger)])) {
      if (!sourceKeySet.has(key) && !equal(baseLedger[key], targetLedger[key])) return false;
    }
    for (const slotId of SLOT_IDS) {
      const bName = String(baseSlots[slotId]?.fortuneName || '').trim();
      const tName = targetSlots[slotId].fortuneName.trim();
      if (bName !== tName) {
        if (bName && !sourceKeySet.has(bName)) return false;
        if (tName && !sourceKeySet.has(tName)) return false;
      }
    }

    if (sources.filter(src => targetLedger[src.key]).length !== (intent.kind === 'return' ? 0 : 1)) {
      return false;
    }

    const intentFloorStr = String(intent.floor ?? '');
    for (const src of sources) {
      if (isQiyunItemSuppressed({ 使用状态: src.use, 压制状态: src.pressure === borrowed ? '正常' : src.pressure })) {
        return false;
      }
      const prior = baseLedger[src.key];
      const held = targetLedger[src.key];
      const cardStatus = liveSlice.fortunes[src.key]?.压制状态;
      if (held) {
        if (!Object.hasOwn(SLOT_UNLOCK_ACT, held.slotId) || baseAct < SLOT_UNLOCK_ACT[held.slotId] ||
            targetSlots[held.slotId]?.fortuneName !== src.key ||
            held.origSuppress !== held.source?.pressure || held.origUse !== src.use ||
            cardStatus !== borrowed) {
          return false;
        }
      }
      if (src.pressure === borrowed) {
        // Already borrowed before this op (move-slot or return or swap-out):
        // preserve original credential and original secondedAtFloor on move-slot.
        if (!prior || baseSlots[prior.slotId]?.fortuneName !== src.key ||
            prior.origSuppress !== prior.source?.pressure || prior.origUse !== src.use ||
            !prior.source || !sameSourceIdentity(prior.source, src) ||
            targetSlots[prior.slotId]?.fortuneName === src.key) {
          return false;
        }
        if (held) {
          if (!sameSourceIdentity(held.source, prior.source) ||
              held.source?.pressure !== prior.source?.pressure ||
              prior.slotId === held.slotId ||
              held.origSuppress !== prior.origSuppress ||
              String(held.secondedAtFloor ?? '') !== String(prior.secondedAtFloor ?? '')) {
            return false;
          }
        } else if (cardStatus !== prior.origSuppress) {
          return false;
        }
      } else {
        // Fresh borrow from hero: must not already be in baseLedger, and secondedAtFloor must match intent.floor!
        if (prior || !held || !sameSourceIdentity(held.source, src) ||
            held.source?.pressure !== src.pressure ||
            String(held.secondedAtFloor ?? '') !== intentFloorStr ||
            cardStatus !== borrowed) {
          return false;
        }
      }
    }
  }
  return true;
}

function makeEvidenceDigest(parts) {
  return stableJson(parts);
}

// Read-only classification of an existing pending review record into:
//   - applied_pending_finalize: v2 intent + journal/lastOpId/sources verified AND card positively matches expectedCard.
//   - not_written: v2 intent explicitly marked explicit_rejected (with matching lastOpId/journal/sources) AND card matches beforeCard.
//   - readback_unconfirmed: write returned ok but readback never caught up; locked with read-only recheck (NEVER unlock from cache!).
//   - unconfirmed_receipt: final receipt wrote to memory but disk confirmation failed; verify disk or reload.
//   - unknown: insufficient/mismatched/legacy/corrupt evidence (always locked with backup-first guidance, read-only recheck only).
function inspectReview(raw, access, readonly, diskSupported = false) {
  const intent = raw?.v2?.lingxiIntent || null;
  const memUnconfirmed = !intent
    ? (unconfirmed.get(raw?.v2?.lingxiReceipt?.actionId) || unconfirmed.get(raw?.v2?.lastOpId) || null)
    : null;
  const active = intent || memUnconfirmed;
  if (!active || !access) return null;
  const c = access.context;
  const rev = Number(raw?.v2?.rev || 0);
  const keys = Array.isArray(active.keys) ? active.keys.filter(k => typeof k === 'string' && k) : [];
  const summary = {
    kind: active.kind || '',
    floor: active.floor != null ? String(active.floor) : '',
    swipe: active.swipe != null ? String(active.swipe) : '',
    keys,
    beforeEssence: Number(active.beforeEssence || 0),
    afterEssence: Number(active.afterEssence ?? active.beforeEssence ?? 0),
    currentFloor: String(c.floor ?? ''),
    currentSwipe: String(c.swipe ?? ''),
    cardSummary: summarizeCardStatus(access.stat, keys),
    targetSummary: intent?.version === INTENT_VERSION ? summarizeTargetAction(intent) : '',
  };

  const floorLabel = summary.floor ? `第 ${summary.floor} 层（分支 ${summary.swipe || '0'}）` : '原操作楼层';
  const backupGuidance =
    `请先导出备份当前聊天，再打开原卡查看${floorLabel}的气运压制状态和人物/玉简里的灵汐记录；` +
    '单靠组件回滚无法保证原卡同步复原，切勿直接清锁、盲补灵韵或重复借调。';

  if (memUnconfirmed) {
    const actionId = String(memUnconfirmed.actionId || raw?.v2?.lingxiReceipt?.actionId || raw?.v2?.lastOpId || '');
    const action = !readonly && diskSupported ? 'confirm_disk' : 'none';
    return {
      classification: 'unconfirmed_receipt',
      canReconcile: action !== 'none',
      action,
      actionId,
      rev,
      evidenceDigest: makeEvidenceDigest({
        classification: 'unconfirmed_receipt', action, actionId, rev,
        lastOpId: raw?.v2?.lastOpId || '', chatId: c.chatId, floor: c.floor, swipe: c.swipe,
      }),
      legacy: false,
      reason: '组件最终落盘尚未确认，内存与磁盘可能存在差异。',
      guidance: diskSupported
        ? '点击“重新核对磁盘存档”校验真实落盘；若仍不一致请先备份并重开当前聊天核对，勿重复操作。'
        : '请先备份并重开当前聊天，以磁盘真实存档为准核对，勿重复操作。',
      summary,
    };
  }

  // Any intent carrying a version field belongs strictly to the versioned path and NEVER downgrades to legacy.
  const hasVersionField = Object.hasOwn(intent, 'version') && intent.version !== undefined && intent.version !== null;
  const isLegacy = !hasVersionField;
  const actionId = typeof intent.actionId === 'string' ? intent.actionId : '';

  const unknownResult = (reason, guidance = backupGuidance, classification = 'unknown') => ({
    classification,
    canReconcile: false,
    action: 'none',
    actionId,
    rev,
    evidenceDigest: makeEvidenceDigest({
      classification, action: 'none', actionId, rev,
      chatId: c.chatId, floor: c.floor, swipe: c.swipe, cardSummary: summary.cardSummary,
    }),
    legacy: isLegacy,
    reason,
    guidance,
    summary,
  });

  if (readonly) {
    return unknownResult('当前处于只读保护状态，禁止执行恢复写入。');
  }

  if (raw?.v2?.lingxiReceipt?.actionId && actionId && raw.v2.lingxiReceipt.actionId === actionId) {
    return unknownResult('回执与待核对意图冲突，已保留锁定保护。');
  }

  // Legacy intents lack slotId, origSuppress, beforeCard, expectedCard, targetState, and writeState.
  // Never guess slot_1, never clear from in-memory cache alone, never auto-grant rewards.
  if (isLegacy) {
    const fortuneHint = keys.length ? `「${keys.join('、')}」是否显示“造化台借调”` : '涉事气运是否显示“造化台借调”';
    return unknownResult(
      '旧版记录未保存当时所选阵眼与原卡前后快照，无法自动判断进度，已暂停灵阙操作。',
      `请先导出备份当前聊天，再打开原卡查看${floorLabel}中${fortuneHint}，以及人物/玉简里是否已有“灵汐”。` +
      '单靠组件回滚无法保证原卡同步复原，不要猜槽、不要手工清锁，也不要盲补灵韵或重复借调。'
    );
  }

  // Strict v2 integrity validation (never downgrades to legacy).
  if (intent.version !== INTENT_VERSION ||
      !actionId ||
      typeof intent.chatId !== 'string' || !intent.chatId ||
      !VALID_KINDS.has(intent.kind) ||
      !VALID_WRITE_STATES.has(intent.writeState) ||
      !Array.isArray(intent.sources) ||
      !intent.baseState || typeof intent.baseState !== 'object' || Array.isArray(intent.baseState) ||
      !intent.targetState || typeof intent.targetState !== 'object' || Array.isArray(intent.targetState)) {
    return unknownResult('新版待核对记录字段残缺或格式异常，已保留锁定保护，禁止降级恢复。');
  }

  const sliceKeys = intent.sources.map(s => s?.key);
  if (sliceKeys.some(k => typeof k !== 'string' || !k) ||
      new Set(sliceKeys).size !== sliceKeys.length ||
      !equal(sliceKeys, keys) ||
      !isValidCardSlice(intent.beforeCard, sliceKeys) ||
      !isValidCardSlice(intent.expectedCard, sliceKeys) ||
      equal(intent.beforeCard, intent.expectedCard)) {
    return unknownResult('新版待核对记录的来源或原卡快照不完整，已保留锁定保护。');
  }

  if (intent.chatId !== c.chatId || String(intent.floor) !== String(c.floor) ||
      String(intent.swipe) !== String(c.swipe) || intent.side !== c.side ||
      intent.targetRef !== c.targetRef) {
    return unknownResult(
      `当前上下文与待核对记录（${floorLabel}）不一致，已防止错档恢复。`,
      `请先备份当前存档，再切回原聊天的${floorLabel}核对；切勿在其他聊天、楼层或分支上强行操作。`
    );
  }

  // Strict v2 journal & lastOpId cross-verification: tampered actionId or mismatched writeState is rejected.
  const expectedLastOpByWriteState = {
    dispatched: `${actionId}-intent`,
    write_ok_unconfirmed: `${actionId}-mark_unconfirmed`,
    explicit_rejected: `${actionId}-mark_rejected`,
  };
  const liveLastOp = String(raw?.v2?.lastOpId || '');
  if (liveLastOp !== expectedLastOpByWriteState[intent.writeState]) {
    return unknownResult('待核对记录的 actionId / 写入阶段与最近持久化操作号（lastOpId）不符，已保留锁定保护。');
  }

  const journal = raw?.v2?.floorJournal;
  const floorStr = String(intent.floor);
  const swipeStr = String(intent.swipe);
  const entry = journal?.entries?.[floorStr];
  const ops = Array.isArray(entry?.operations) ? entry.operations : [];
  const intentOp = ops.find(o =>
    o?.actionId === actionId &&
    String(o?.swipeId ?? '') === swipeStr &&
    o?.summary === `${actionId}-intent`
  );
  const expectedSourceIds = intent.sources.map(s => String(s.id || '').trim()).filter(Boolean);
  if (!journal || journal.chatId !== c.chatId || journal.widgetId !== id ||
      !entry || String(entry.swipeId ?? '') !== swipeStr ||
      !intentOp || expectedSourceIds.length !== intent.sources.length ||
      !equal(intentOp.sourceIds || [], expectedSourceIds)) {
    return unknownResult('待核对记录与同层操作日志（chatId / 分支 / actionId / 来源编号）不符，已保留锁定保护。');
  }

  const nextKeys = Object.keys(intent.targetState);
  if (!equal(baseSubset(raw, nextKeys), intent.baseState)) {
    return unknownResult('待核对期间组件存档已发生并发变更，已禁止覆盖。');
  }

  const liveSources = inventory(access);
  const sourcesIntact = intent.sources.every(src =>
    sameSourceIdentity(src, liveSources.find(item => item.key === src.key))
  );
  if (!sourcesIntact) {
    return unknownResult('借运来源气运的目录身份、来源池、效果或使用状态已变化，无法自动核对。');
  }

  const liveSlice = cardSlice(access.stat, sliceKeys);
  const matchesBefore = Boolean(liveSlice && equal(liveSlice, intent.beforeCard));
  const matchesExpected = Boolean(liveSlice && equal(liveSlice, intent.expectedCard));

  if (matchesExpected && !matchesBefore) {
    if (!isLegalTargetTransition(intent, liveSlice)) {
      return unknownResult('目标阵眼或灵韵变动不符合当前幕数与合法规则，已保留锁定保护。');
    }
    if (!diskSupported) {
      return unknownResult(
        '原卡写入已生效，但当前环境缺少独立读盘校验能力，无法防覆盖确认，已保持只读锁定。',
        '请先备份当前聊天，在支持独立读盘的正式环境重开后再核对补全；切勿重复借调。'
      );
    }
    return {
      classification: 'applied_pending_finalize',
      canReconcile: true,
      action: 'finalize',
      actionId,
      rev,
      evidenceDigest: makeEvidenceDigest({
        classification: 'applied_pending_finalize', action: 'finalize', actionId, rev,
        lastOpId: liveLastOp, writeState: intent.writeState,
        chatId: c.chatId, floor: c.floor, swipe: c.swipe,
        liveSlice, sources: intent.sources,
        baseState: intent.baseState, targetState: intent.targetState,
      }),
      legacy: false,
      reason: '原卡已写入，仅组件保存未完成。',
      guidance: '点击“补全组件保存（不重写原卡）”前会先独立读盘核验；仅补齐组件落盘，绝不重复写原卡。',
      summary,
    };
  }

  if (matchesBefore && !matchesExpected) {
    const effectiveWriteState = unconfirmedWriteOps.has(actionId)
      ? 'write_ok_unconfirmed'
      : intent.writeState;
    if (effectiveWriteState === 'explicit_rejected') {
      if (!diskSupported) {
        return unknownResult(
          '已记录写前明确拦截，但当前环境缺少独立读盘校验能力，已保持只读锁定以防覆盖最新存档。',
          '请先备份当前聊天，在支持独立读盘的正式环境重开后再核对；切勿重复操作。'
        );
      }
      return {
        classification: 'not_written',
        canReconcile: true,
        action: 'clear_not_written',
        actionId,
        rev,
        evidenceDigest: makeEvidenceDigest({
          classification: 'not_written', action: 'clear_not_written', actionId, rev,
          lastOpId: liveLastOp, writeState: effectiveWriteState,
          chatId: c.chatId, floor: c.floor, swipe: c.swipe,
          liveSlice, sources: intent.sources,
          baseState: intent.baseState, targetState: intent.targetState,
        }),
        legacy: false,
        reason: '写前已拦截，原卡未变动。',
        guidance: '点击“原卡未变动 · 解除锁定”前会先独立读盘核验；仅解除本次锁定，不发奖励、不重放写入。',
        summary,
      };
    }
    if (effectiveWriteState === 'write_ok_unconfirmed') {
      return unknownResult(
        '原卡已返回成功，读回尚未同步，暂保持锁定。',
        '请先备份或重开当前聊天，待原卡数据刷新后再点“只读复查当前状态”；切勿清锁或重复借调。',
        'readback_unconfirmed'
      );
    }
    return unknownResult(
      '写入结果未知，不能仅凭界面缓存解锁，暂保持锁定。',
      '请先导出备份当前聊天并重开，核对原卡对应气运与灵汐条目后再点“只读复查当前状态”；切勿重复借调或盲补灵韵。'
    );
  }

  return unknownResult('原卡当前状态既不等于写入前，也不等于预期写入后（可能已被外部压制或剧情改写）。');
}

// Keep the player's confirmed message in W01 only. Drafts, generated prompts,
// and replies are never part of the persisted shared action ledger.
export function lingxiOutbox(active, ledger) {
  const messages = [];
  for (const item of active) {
    if (item.kind !== 'zaohua-resonance') continue;
    const record = ledger.actionsById[item.actionId]?.record;
    const legacy = !record?.echoId && record?.text?.startsWith('【识海传念·灵汐】');
    const textVal = legacy ? record.text.slice('【识海传念·灵汐】'.length) : record?.text;
    const channel = legacy ? 'main-chat' : record?.channel;
    if (!textVal || (!legacy && !record?.echoId) || !['main-chat','immediate'].includes(channel)) continue;
    messages.push({
      actionId:item.actionId, chatId:item.chatId, floor:item.messageId, swipe:item.swipeId,
      side:item.side, targetRef:item.targetRef, echoId:record.echoId || item.actionId, channel, text:textVal,
    });
  }
  return messages;
}

export function restoreLingxiMessage(raw, item) {
  const messages = raw?.v2?.lingxiOutbox;
  if (!Array.isArray(messages)) return null;
  const matches = messages.filter(m=>m && m.actionId===item.actionId && m.chatId===item.chatId &&
    m.floor===item.messageId && m.swipe===item.swipeId && m.side===item.side && m.targetRef===item.targetRef);
  const m = matches[0];
  if (matches.length !== 1 || !m.echoId || typeof m.text !== 'string' || !m.text.trim() || m.text.length>80 ||
      !['main-chat','immediate'].includes(m.channel)) return null;
  return { kind:'zaohua-resonance', targetCharName:'灵汐', echoId:m.echoId, channel:m.channel, text:m.text };
}

// Attach the same 1C floor journal to both immediate and next-turn W01 replies.
// No raw reply, free-form prompt or source is added to the shared ledger.
export function recordLingxiEcho(before, candidate, chatId, floor, swipeId, actionId) {
  if (!actionId || !/^\d+$/.test(String(floor)) || before?.v2?.lingxiIntent ||
      !candidate.echoLogs?.some(e=>e?.actionId===actionId && e.reply)) throw Error('传念回执与楼层不符');
  const strip = state => {
    if (!Array.isArray(state.v2?.lingxiOutbox)) return state;
    const lingxiOutboxVal = state.v2.lingxiOutbox.filter(m=>m.actionId!==actionId);
    return {...state,v2:{...state.v2,lingxiOutbox:lingxiOutboxVal}};
  };
  return recordFloorMutationLocal(strip(candidate), {
    chatId, widgetId:id, floor, swipeId, actionId, beforeState:strip(before), summary:'灵汐回响',
  });
}

export function lingxiLocalBridge({ host, access, notify, mutate }) {
  const read = () => host.getWidgetState?.(id) || {};
  function hasDiskReadback(a) {
    const rec = resolveHostRecord(host, sourceStat(a?.stat) || null, sessionKeyOf(a?.context?.sessionId));
    if (!rec) return false;
    const ctx = rec.getStContext?.();
    if (!ctx) return false;
    const locOrigin = typeof globalThis.location?.origin === 'string' ? globalThis.location.origin : '';
    const http = typeof ctx.getRequestHeaders === 'function' &&
      typeof globalThis.fetch === 'function' && /^https?:\/\//i.test(locOrigin);
    const native = typeof rec.getNativeChat?.()?.current?.handle === 'function';
    return Boolean(http || native);
  }
  function scope() {
    const a = access();
    if (!a || a.context.group !== 'L2-01') return null;
    const c = a.context;
    const raw = read();
    const malformed = (raw.slots != null && (typeof raw.slots !== 'object' || Array.isArray(raw.slots))) ||
      (raw.actStage != null && !/^[0-5]$/.test(String(raw.actStage))) ||
      (raw.zaohuaEssence != null && (!Number.isSafeInteger(Number(raw.zaohuaEssence)) || Number(raw.zaohuaEssence)<0));
    const readonly = malformed || raw.v2?.rollbackReadonly === true ||
      Number(raw.v2?.version) > 2 || Number(raw.schemaVersion) > 4;
    const review = raw.v2?.lingxiIntent ||
      unconfirmed.get(raw.v2?.lingxiReceipt?.actionId) ||
      unconfirmed.get(raw.v2?.lastOpId) || null;
    const reviewInfo = review ? inspectReview(raw, a, readonly, hasDiskReadback(a)) : null;
    return {
      key: identity(a), chatId: c.chatId, floor: c.floor, swipe: c.swipe,
      rev: Number(raw.v2?.rev || 0), sources: inventory(a),
      review, reviewInfo, readonly,
    };
  }

  async function commit({ token, next, kind, change, sources = [] }) {
    const start = access();
    const transfer = kind === 'borrow' || kind === 'return';
    if (!Array.isArray(sources) || (!transfer && sources.length) ||
        sources.length > (kind === 'return' ? 1 : 2) || new Set(sources.map(s=>s.key)).size !== sources.length) {
      return fail('借运凭据与操作不符');
    }
    const c = start?.context;
    if (['borrow','return'].includes(kind) && (!sources.length || !change)) return fail('缺少借运凭据');
    if (!c?.chatId || !/^\d+$/.test(c.floor) || !token || token.key !== identity(start) ||
        !VALID_KINDS.has(kind) ||
        c.side !== 'user' || !next || next.schemaVersion !== 4 || Object.hasOwn(next,'v2') ||
        !assertValidWidgetState(next).ok) return fail('当前聊天、楼层或档案不可写');
    const live = () => {
      const now = scope();
      return now && now.key === token.key && !now.readonly ? now : null;
    };
    const sameSources = now => sources.every(src => now.sources.some(item => equal(item, src)));
    const before = structuredClone(read());
    const op = 'w01-' + kind + '-' + token.rev + '-' + Date.now() + '-' + Math.random().toString(36).slice(2);
    return serializeResourceScope(c.chatId, 'stat_data', async () => {
      const now = live();
      if (!now || now.review || now.rev !== token.rev || !equal(before, read()) || !sameSources(now)) {
        return fail('已有待核对记录，或阵眼与存档已变化，请重新查看。');
      }
      if (before.v2?.actionLedger?.active?.some(a=>['sending','settling','needs_review'].includes(a.status))) {
        return fail('传念仍在处理或待核对，请稍后再操作。');
      }
      if (transfer) {
        const occupied = Object.values(next.slots || {}).map(s=>s.fortuneName).filter(Boolean);
        if (occupied.length !== new Set(occupied).size) return fail('同一气运不能重复入阵');
        if (sources.filter(src=>next.secondmentLedger?.[src.key]).length !== (kind==='return' ? 0 : 1)) {
          return fail('借还数量不符');
        }
        for (const src of sources) {
          if (isQiyunItemSuppressed({使用状态:src.use,压制状态:src.pressure === borrowed ? '正常' : src.pressure})) {
            return fail('已压制或失效的气运不能借还');
          }
          const prior = before.secondmentLedger?.[src.key];
          const held = next.secondmentLedger?.[src.key];
          if (held && (!/^slot_[1-6]$/.test(held.slotId) || next.slots?.[held.slotId]?.fortuneName !== src.key ||
              held.origSuppress !== held.source?.pressure || held.origUse !== src.use)) return fail('目标阵眼不符');
          if (src.pressure === borrowed) {
            if (before.slots?.[prior?.slotId]?.fortuneName !== src.key ||
                prior?.origSuppress !== prior?.source?.pressure || prior?.origUse !== src.use ||
                (held && !equal(held.source,prior?.source)) || next.slots?.[prior?.slotId]?.fortuneName === src.key) {
              return fail('原阵眼凭据已变化');
            }
            if (!prior?.source || !equal({ ...prior.source, pressure:src.pressure },src) ||
                (held && prior.slotId === held.slotId)) return fail('原运凭据已变化');
          } else if (!held || !equal(held.source,src) || prior) return fail('阵眼来源不符');
        }
      }
      const current = access().stat;
      const keys = sources.map(s => s.key);
      const beforeCard = cardSlice(current, keys);
      const candidate = change ? project(current, change(structuredClone(current)), sources, next, before) : current;
      const expected = cardSlice(candidate, keys);
      const external = !equal(beforeCard, expected);
      if (!external && kind === 'sync' && Object.keys(next).every(k => equal(next[k],before[k]))) {
        return {ok:true,unchanged:true};
      }
      const matches = (stat, snapshot) => Boolean(stat && snapshot && equal(cardSlice(stat, keys), snapshot));
      const minimalSources = sources.map(s => ({
        key: s.key, id: s.id, poolId: s.poolId, pairedId: s.pairedId ?? null,
        use: s.use, pressure: s.pressure, type: s.type, effect: s.effect,
      }));
      const baseState = baseSubset(before, Object.keys(next));
      const targetState = structuredClone(next);

      async function persist(phase, expectedRev) {
        const final = phase === 'done';
        const store = {
          getWidgetState: host.getWidgetState,
          setWidgetState: (wid, update) => host.setWidgetState(wid, prior => {
            if (!live()) throw Error('写入前聊天已切换');
            const value = update(prior);
            if (value === prior || !final) return value;
            // Keep the schema-4 projection readable by the legacy HUD. Version
            // metadata, backups and the journal always belong to 1C.
            const merged = assertValidWidgetState({ ...value, ...next, v2: value.v2 });
            if (!merged.ok) throw Error(merged.reason);
            return merged.safe;
          }),
        };
        const saved = await commitVersionedWidgetStateLocal(store, {
          chatId: c.chatId, sessionId: sessionKeyOf(c.sessionId), widgetId: id, floor: c.floor, branch: c.swipe,
          expectedRev, actionId: op, opId: op + '-' + phase, requireStrongConfirmation: true,
          statData: sourceStat(start.stat), sourceIds: sources.map(s => s.id),
          update: (v2, prior) => {
            if (!live() || (expectedRev === token.rev ? !equal(prior, before) : v2.lingxiIntent?.actionId !== op)) {
              throw Error('旧操作已失效');
            }
            if (final) {
              v2.lingxiIntent = null;
              v2.lingxiReceipt = { actionId: op, kind, floor: c.floor, swipe: c.swipe };
            } else if (phase === 'abort') {
              v2.lingxiIntent = null;
            } else if (phase === 'mark_unconfirmed') {
              v2.lingxiIntent = { ...v2.lingxiIntent, writeState: 'write_ok_unconfirmed', status: 'needs_review' };
            } else if (phase === 'mark_rejected') {
              v2.lingxiIntent = { ...v2.lingxiIntent, writeState: 'explicit_rejected', status: 'needs_review' };
            } else {
              v2.lingxiIntent = {
                version: INTENT_VERSION,
                actionId: op, kind, chatId: c.chatId, floor: c.floor, swipe: c.swipe,
                side: c.side, targetRef: c.targetRef, status: 'needs_review',
                writeState: 'dispatched',
                keys, sources: minimalSources,
                beforeEssence: before.zaohuaEssence || 0, afterEssence: next.zaohuaEssence,
                beforeCard, expectedCard: expected,
                baseState, targetState,
              };
            }
            return v2;
          },
        });
        if (!saved.ok || !live()) return saved.ok ? uncertain() : saved;
        const disk = await readRealStWidgetBucketFromDisk(host, { widgetId:id, statData:sourceStat(start.stat), sessionId:sessionKeyOf(c.sessionId) });
        if (!live()) return uncertain();
        if (disk.supported) {
          if (!disk.ok || !equal(disk.bucket, saved.state)) {
            if (final && disk.ok && disk.bucket?.v2?.lingxiIntent?.actionId === op) {
              const rec = resolveHostRecord(host, sourceStat(start.stat), sessionKeyOf(c.sessionId));
              adoptVerifiedWidgetBucket(rec, c.chatId, id, disk.bucket);
            }
            return uncertain();
          }
        } else if (saved.persistenceStatus !== 'confirmed' && !host.hasConfirmedPersistence) {
          return uncertain();
        }
        if (final && !Object.keys(next).every(k => equal(saved.state[k], next[k]))) return uncertain();
        return saved;
      }

      let rev = now.rev;
      if (external) {
        const intent = await persist('intent', rev);
        if (!intent.ok) return intent;
        rev = intent.rev;
        const check = live();
        if (!check || !sameSources(check) || !matches(access()?.stat, beforeCard)) return uncertain();
        const write = await mutate(draft => {
          if (!live() || !matches(access()?.stat, beforeCard)) throw Error('原卡已变化');
          // The adapter can supply a larger, unfiltered map. Never replace it with the visible subset.
          for (const src of sources) {
            const snap = fortuneSnapshot(draft.主角?.气运?.[src.key]);
            if (!snap || !equal(snap, beforeCard.fortunes[src.key])) throw Error('原运已变化');
          }
          return project(draft, candidate, sources, next, before);
        });
        if (!write?.ok) {
          if (write?.readbackUnconfirmed === true) {
            unconfirmedWriteOps.add(op);
            if (live()) await persist('mark_unconfirmed', rev);
            return uncertain();
          }
          // Only explicit, structured pre-write proofs (blocked / abortedBeforeWrite / abortedBeforeDebit,
          // with neither needsReview nor error) prove the external card write was never invoked.
          // Generic { ok:false, reason }, { ok:false, needsReview:true }, or thrown errors stay 'dispatched' (unknown).
          const provenPreWriteRefusal = Boolean(
            write && write.ok === false && !write.needsReview && !write.error &&
            (write.blocked === true || write.abortedBeforeWrite === true || write.abortedBeforeDebit === true)
          );
          if (provenPreWriteRefusal && live() && matches(access()?.stat, beforeCard)) {
            if (write.blocked === true) {
              const cleaned = await persist('abort', rev);
              if (cleaned.ok) return fail(write.reason || '原卡拒绝写入，未发生变更。');
            }
            await persist('mark_rejected', rev);
          }
          return uncertain();
        }
        if (!live()) {
          unconfirmedWriteOps.add(op);
          return uncertain();
        }
        let confirmed = matches(access()?.stat, expected);
        if (!confirmed && matches(access()?.stat, beforeCard)) {
          for (const delay of READBACK_WAIT_MS) {
            if (delay > 0) await wait(delay);
            if (!live()) {
              unconfirmedWriteOps.add(op);
              return uncertain();
            }
            if (matches(access()?.stat, expected)) {
              confirmed = true;
              break;
            }
            if (!matches(access()?.stat, beforeCard)) break;
          }
        }
        if (!confirmed) {
          unconfirmedWriteOps.add(op);
          if (live()) await persist('mark_unconfirmed', rev);
          return uncertain();
        }
      }
      let result;
      try {
        result = await persist('done', rev);
      } finally {
        if (!result?.ok && read().v2?.lingxiReceipt?.actionId === op) {
          unconfirmed.set(op, {
            actionId: op, kind, chatId: c.chatId, floor: c.floor, swipe: c.swipe, keys,
            beforeEssence: before.zaohuaEssence || 0, afterEssence: next.zaohuaEssence,
          });
        }
      }
      if (!result.ok && external) return uncertain();
      return result;
    });
  }

  async function reconcile({ token, expectedAction, expectedActionId, expectedRev, expectedEvidence } = {}) {
    const start = access();
    const c = start?.context;
    if (!c?.chatId || !/^\d+$/.test(c.floor) || !token || token.key !== identity(start) || c.side !== 'user') {
      return fail('当前聊天、楼层或档案不可核对');
    }
    if (!['finalize', 'clear_not_written', 'confirm_disk'].includes(expectedAction) ||
        !expectedEvidence || !Number.isSafeInteger(Number(expectedRev))) {
      return fail('缺少绑定核对凭据，已拒绝执行。');
    }
    const live = () => {
      const now = scope();
      return now && now.key === token.key && !now.readonly ? now : null;
    };
    const matchesPinned = (now, info) => Boolean(
      now && info && info.canReconcile &&
      now.rev === Number(expectedRev) &&
      info.action === expectedAction &&
      info.actionId === String(expectedActionId ?? '') &&
      info.evidenceDigest === expectedEvidence
    );

    const before = structuredClone(read());
    return serializeResourceScope(c.chatId, 'stat_data', async () => {
      const now = live();
      if (!now || !now.review || now.rev !== token.rev || !equal(before, read())) {
        return { ok: false, stale: true, needsReview: true, reason: '待核对状态或存档已变化，请刷新查看最新状态。' };
      }
      if (before.v2?.actionLedger?.active?.some(a => ['sending', 'settling', 'needs_review'].includes(a.status))) {
        return fail('传念仍在处理或待核对，请稍后再核对。');
      }
      const preAccess = access();
      const preInfo = inspectReview(before, preAccess, false, hasDiskReadback(preAccess));
      if (!preInfo || !preInfo.canReconcile || preInfo.action === 'none') {
        return { ok: false, blocked: true, needsReview: true, reason: preInfo?.reason || '证据不足，已保留锁定保护。' };
      }
      if (!matchesPinned(now, preInfo)) {
        return { ok: false, stale: true, needsReview: true, reason: '核对证据已变化，未执行写入，请刷新查看最新提示。' };
      }

      // Independent disk readback BEFORE every reconcile action (prevents overwriting newer disk rev/balance).
      const preDisk = await readRealStWidgetBucketFromDisk(host, { widgetId: id, statData: sourceStat(start.stat), sessionId: sessionKeyOf(c.sessionId) });
      const afterDiskNow = live();
      if (!afterDiskNow || !equal(before, read())) {
        return { ok: false, stale: true, needsReview: true, reason: '读盘核验期间聊天或内存状态已变化，已中止写入。' };
      }

      if (expectedAction === 'confirm_disk') {
        const receiptOp = before.v2?.lingxiReceipt?.actionId || '';
        const lastOp = before.v2?.lastOpId || '';
        const unconfirmedKey = unconfirmed.has(receiptOp) ? receiptOp : (unconfirmed.has(lastOp) ? lastOp : '');
        if (!preDisk.supported || !preDisk.ok) {
          return { ok: false, needsReview: true, reason: '暂时无法读取磁盘存档，请先备份并重开原聊天核对。' };
        }
        if (lastOp && preDisk.bucket?.v2?.lastOpId === lastOp && equal(preDisk.bucket, before)) {
          if (unconfirmedKey) unconfirmed.delete(unconfirmedKey);
          return { ok: true, outcome: 'confirmed_on_disk', state: before };
        }
        if (preDisk.bucket?.v2?.lingxiIntent &&
            (!receiptOp || preDisk.bucket.v2.lingxiIntent.actionId === receiptOp ||
              preDisk.bucket.v2.lingxiIntent.actionId === before.v2?.lingxiIntent?.actionId)) {
          const rec = resolveHostRecord(host, sourceStat(start.stat), sessionKeyOf(c.sessionId));
          if (adoptVerifiedWidgetBucket(rec, c.chatId, id, preDisk.bucket)) {
            if (unconfirmedKey) unconfirmed.delete(unconfirmedKey);
            return {
              ok: false, needsReview: true, syncedFromDisk: true,
              reason: '冷读磁盘仍为写入前状态，已按磁盘存档同步，请再核对原卡。',
            };
          }
        }
        return { ok: false, needsReview: true, reason: '磁盘存档与当前内存不一致，请先备份并重开原聊天核对。' };
      }

      // For finalize / clear_not_written: independent disk readback is MANDATORY.
      // Missing disk capability, read failure, or disk divergence MUST abort immediately!
      if (!preDisk.supported || !preDisk.ok) {
        return {
          ok: false, needsReview: true,
          reason: '当前缺少独立读盘能力或读盘失败，已中止核对写入以防覆盖更新，请保持锁定。',
        };
      }
      if (!equal(preDisk.bucket, before)) {
        return {
          ok: false, conflict: true, needsReview: true,
          reason: '磁盘存档已与当前内存分歧（可能已在其他位置更新），已中止写入以防覆盖，请重开原聊天核对。',
        };
      }

      // Re-verify context, memory, sources, and pinned evidence AFTER async disk read!
      const postAccess = access();
      const postInfo = inspectReview(before, postAccess, false, hasDiskReadback(postAccess));
      if (!matchesPinned(afterDiskNow, postInfo)) {
        return { ok: false, stale: true, needsReview: true, reason: '核对证据在保存前已变化，已中止写入并刷新提示。' };
      }

      const intent = before.v2?.lingxiIntent;
      if (!intent) return fail('未找到待核对记录，请重新查看。');
      const isFinalize = expectedAction === 'finalize';
      const targetState = isFinalize ? structuredClone(intent.targetState) : null;
      const opId = intent.actionId + '-reconcile-' + (isFinalize ? 'done' : 'clear') + '-' + Date.now();
      const sourceIds = Array.isArray(intent.sources) ? intent.sources.map(s => s.id).filter(Boolean) : [];

      const store = {
        getWidgetState: host.getWidgetState,
        setWidgetState: (wid, update) => host.setWidgetState(wid, prior => {
          const checkNow = live();
          const checkAccess = access();
          const checkInfo = checkNow && checkAccess
            ? inspectReview(prior, checkAccess, false, hasDiskReadback(checkAccess))
            : null;
          if (!matchesPinned(checkNow, checkInfo) || !equal(prior, before)) {
            throw Error('写入前上下文或核对证据已变化');
          }
          const value = update(prior);
          if (value === prior || !isFinalize) return value;
          const merged = assertValidWidgetState({ ...value, ...targetState, v2: value.v2 });
          if (!merged.ok) throw Error(merged.reason);
          return merged.safe;
        }),
      };

      let out;
      try {
        const saved = await commitVersionedWidgetStateLocal(store, {
          chatId: c.chatId, sessionId: sessionKeyOf(c.sessionId), widgetId: id, floor: c.floor, branch: c.swipe,
          expectedRev: afterDiskNow.rev, actionId: intent.actionId, opId,
          requireStrongConfirmation: true, statData: sourceStat(start.stat), sourceIds,
          update: (v2, prior) => {
            const checkNow = live();
            const checkAccess = access();
            const checkInfo = checkNow && checkAccess
              ? inspectReview(prior, checkAccess, false, hasDiskReadback(checkAccess))
              : null;
            if (!matchesPinned(checkNow, checkInfo) || !equal(prior, before) ||
                v2.lingxiIntent?.actionId !== intent.actionId) {
              throw Error('待核对状态或证据已变化');
            }
            v2.lingxiIntent = null;
            if (isFinalize) {
              v2.lingxiReceipt = {
                actionId: intent.actionId, kind: intent.kind, floor: c.floor, swipe: c.swipe,
              };
            }
            return v2;
          },
        });
        if (!saved.ok || !live()) {
          out = saved.ok ? uncertain() : saved;
          return out;
        }
        const postDisk = await readRealStWidgetBucketFromDisk(host, { widgetId: id, statData: sourceStat(start.stat), sessionId: sessionKeyOf(c.sessionId) });
        if (!live()) {
          out = uncertain();
          return out;
        }
        if (!postDisk.supported || !postDisk.ok || !equal(postDisk.bucket, saved.state)) {
          if (postDisk.supported && postDisk.ok && postDisk.bucket?.v2?.lingxiIntent?.actionId === intent.actionId) {
            const rec = resolveHostRecord(host, sourceStat(start.stat), sessionKeyOf(c.sessionId));
            adoptVerifiedWidgetBucket(rec, c.chatId, id, postDisk.bucket);
          }
          out = uncertain();
          return out;
        }
        if (isFinalize && !Object.keys(targetState).every(k => equal(saved.state[k], targetState[k]))) {
          out = uncertain();
          return out;
        }
        unconfirmedWriteOps.delete(intent.actionId);
        out = {
          ...saved,
          outcome: isFinalize ? 'finalized' : 'cleared_not_written',
        };
        return out;
      } finally {
        if (!out?.ok && read().v2?.lastOpId === opId) {
          unconfirmed.set(opId, {
            actionId: intent.actionId, kind: intent.kind, chatId: c.chatId, floor: c.floor, swipe: c.swipe,
            keys: intent.keys || [], beforeEssence: intent.beforeEssence || 0,
            afterEssence: intent.afterEssence ?? intent.beforeEssence ?? 0, opId,
          });
        }
      }
    });
  }

  return {
    getLingxiScope: scope,
    async commitLingxiLocal(options) {
      try {
        const result = await commit(options);
        if (!result.unchanged && (result.ok || result.needsReview)) notify?.(id);
        return result;
      } catch (err) {
        return scope()?.review ? uncertain() : fail(err?.message || '灵阙保存失败');
      }
    },
    async reconcileLingxiReview(options) {
      try {
        const result = await reconcile(options);
        if (result.ok || result.needsReview || result.syncedFromDisk || result.stale || result.conflict) notify?.(id);
        return result;
      } catch (err) {
        return scope()?.review ? uncertain() : fail(err?.message || '灵阙核对失败');
      }
    },
  };
}
