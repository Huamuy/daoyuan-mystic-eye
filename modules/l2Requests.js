/**
 * Keep request identity outside the generated prompt, cached payload and save.
 * This is a transient validity check. It does not commit or replay actions.
 */
import { createFortuneSession, snapshotAccess } from './fortuneSession.js';
import { cacheableSidecar, sourceStat, visibleFateSummary, visibleSidecar } from './fortuneView.js';
import {
  bindExtraReply,
  filterDaoquReply,
  getL2Widget,
  getReplyCommitSlot,
  invalidateFortuneActions,
  invalidateHostAdapterActions,
  isWidgetAttemptLive,
  listL2Widgets,
  resolveDispatchAccess,
  validateImmediateAttemptForHost,
  widgetRequestVersion,
} from './l2WidgetRegistry.js';
import { restrictedWidget } from './l2WidgetAccess.js';
import { isDaoqu } from './daoquScan.js';
import { listOnly, matchesActionTargets, rollbackStatePatch } from './l2ScopedState.js';
import {
  bindStatDataToHost,
  destroyHostAdapterCapabilities,
  registerHostAdapterCapabilities,
  sessionKeyOf,
  setPendingImmediateRequest,
  suppressDebouncedMetadataSaveForCurrentTick,
} from './l2HostStoreCoordinator.js';
import { safeVal } from '../core/vwd.js';
import {
  MAX_WHISPER_HISTORY,
  applyGentlePatch,
  bindParallelFloorStateToStat,
  conformLingxiState,
  conformQiyunState,
  readParallelFloorState,
  writeParallelFloorStateSerialized,
} from '../core/parallelFloorStore.js';
import {
  EXTERNAL_BUSY_BACKOFF_MS,
  createFloorWriteCoordinator,
  getActiveSwipeIdSafe,
} from '../core/floorWriteCoordinator.js';
import { isDaoyuanCardActive, parsePlaybookSidecarFromText } from '../core/s012Protocol.js';
import {
  clearInFlightLingxiWhisper,
  clearLingxiWhisper,
  consumeInFlightLingxiWhisper,
  consumeLingxiWhisper,
  invalidateImmediateLingxiTokens,
  isolateInFlightLingxiWhisper,
  peekInFlightLingxiWhisper,
  peekLingxiWhisper,
  queueLingxiWhisper,
  restoreInFlightLingxiWhisper,
} from '../core/promptManager.js';
import { markTurnWhisperResultReceived } from '../core/lingxiTurnCoordinator.js';

const LINGXI_PARALLEL_WIDGET_IDS = new Set(['tianming-zaohua-tai', 'lingxi', 'dy_lingxi']);
const L2_WIDGET_META_KEY = 'daoyuan_l2_widgets_v1';
const FLOOR_ROLLBACK_WINDOW = 16;

function cleanRollbackStr(val, fallback = '') {
  if (val === undefined || val === null) return fallback;
  return String(val).trim();
}

function cloneRollbackPlain(val) {
  if (val === null || val === undefined || typeof val !== 'object') return val;
  return JSON.parse(JSON.stringify(val));
}

function resolveHostFloorPositionLocal(ctx, meta = {}, activeChatId = '') {
  const expectedChat = cleanRollbackStr(activeChatId || ctx?.chatId || ctx?.characterId, 'default');
  const incomingChat = cleanRollbackStr(meta?.chatId, expectedChat);
  if (incomingChat !== expectedChat) {
    return { ok: false, crossChat: true, readonly: true, reason: '回滚事件不属于当前活跃聊天' };
  }
  const rawMsgId = meta?.messageId;
  const chatArr = Array.isArray(ctx?.chat) ? ctx.chat : [];
  const latestHostFloor = chatArr.length > 0 ? chatArr.length - 1 : -1;
  if (typeof rawMsgId === 'string' && rawMsgId.trim().toLowerCase() === 'latest') {
    return { ok: false, unresolvable: true, readonly: true, reason: '禁止将 latest 作为破坏性回滚楼层' };
  }
  if (rawMsgId !== undefined && rawMsgId !== null && String(rawMsgId).trim() !== '') {
    const num = Number(rawMsgId);
    if (Number.isInteger(num) && num >= 0 && String(rawMsgId).trim() === String(num)) {
      return { ok: true, floorIndex: num, latestHostFloor: Math.max(latestHostFloor, num), resolvedFrom: 'numeric' };
    }
    const needle = String(rawMsgId).trim();
    const matches = [];
    for (let i = 0; i < chatArr.length; i += 1) {
      const msg = chatArr[i];
      if (!msg || typeof msg !== 'object') continue;
      if (
        String(msg.id ?? '') === needle ||
        String(msg.mesId ?? '') === needle ||
        String(msg.uid ?? '') === needle ||
        String(msg.extra?.id ?? '') === needle ||
        String(msg.send_date ?? '') === needle
      ) {
        matches.push(i);
      }
    }
    if (matches.length === 1) {
      return { ok: true, floorIndex: matches[0], latestHostFloor: Math.max(latestHostFloor, matches[0]), resolvedFrom: 'host-order' };
    }
    return { ok: false, unresolvable: true, readonly: true, reason: '无法唯一定位回滚楼层序号' };
  }
  return { ok: false, unresolvable: true, readonly: true, reason: '缺少可验证的楼层序号' };
}

function rollbackSingleWidgetPersistedState(wid, raw, { chatId, targetFloor, swipeId, latestHostFloor, reason }) {
  const cleanReason = cleanRollbackStr(reason, 'delete');
  if (cleanReason === 'browse-history' || cleanReason === 'view-history') {
    return { ok: true, rolledBack: false };
  }
  const target = Number(targetFloor);
  if (!Number.isInteger(target) || target < 0) return { ok: false, readonly: true };

  // W03 floorSnapshots rollback (including disabled/unloaded widgets)
  if (wid === 'daoqu-yudie' && raw.floorSnapshots && !raw.v2?.floorJournal) {
    const prefix = `${chatId}::`;
    const floors = Object.keys(raw.floorSnapshots || {})
      .filter((k) => k.startsWith(prefix) && /^(0|[1-9]\d*)$/.test(k.slice(prefix.length)) && !raw.floorSnapshots[k]?.rolledBack)
      .map((k) => Number(k.slice(prefix.length)))
      .sort((a, b) => a - b);
    const affected = floors.filter((n) => n >= target);
    if (!affected.length) return { ok: true, rolledBack: false };
    const effectiveLatest = Math.max(Number(latestHostFloor), floors.at(-1) ?? -1);
    if (effectiveLatest - target + 1 > FLOOR_ROLLBACK_WINDOW) {
      return { ok: false, outOfWindow: true, readonly: true };
    }
    const first = raw.floorSnapshots[prefix + affected[0]];
    if (
      (raw.v2?.version != null && Number(raw.v2.version) !== 2) ||
      raw.v2?.rollbackReadonly ||
      !first?.reports ||
      typeof first.reports !== 'object' ||
      Array.isArray(first.reports)
    ) {
      return { ok: false, readonly: true };
    }
    const state = rollbackStatePatch('L2-03', (next) => {
      for (const f of affected) delete next.floorSnapshots[prefix + f];
      next.reports = cloneRollbackPlain(first.reports);
      next.scanning = false;
      next.lastScanStatus = `已随楼层 #${target} 回滚 ${affected.length} 层道躯玉牒快照`;
      return next;
    })(raw);
    if (state.v2) {
      state.v2.rev = (Number(raw.v2.rev) || 0) + 1;
      state.v2.lastOpId = `rollback::floor-${target}`;
    }
    return { ok: true, rolledBack: true, state };
  }

  // Legacy floorJournal rollback (e.g. W01 echo / local mutations on disabled widgets)
  const journal = raw.v2?.floorJournal;
  if (journal && typeof journal === 'object') {
    const journalLatest = Number.isFinite(Number(journal.latestFloor)) ? Number(journal.latestFloor) : -1;
    const effectiveLatest = Math.max(Number(latestHostFloor), journalLatest);
    if (effectiveLatest >= target && effectiveLatest - target + 1 > FLOOR_ROLLBACK_WINDOW) {
      return { ok: false, outOfWindow: true, readonly: true };
    }
    const entries = journal.entries && typeof journal.entries === 'object' ? journal.entries : {};
    const affected = Object.keys(entries)
      .map(Number)
      .filter((f) => Number.isInteger(f) && f >= target)
      .sort((a, b) => b - a);
    if (!affected.length) return { ok: true, rolledBack: false };
    const earliest = affected[affected.length - 1];
    const anchor = entries[String(earliest)];
    if (!anchor?.preState || typeof anchor.preState !== 'object') {
      return { ok: false, readonly: true };
    }
    const next = {};
    for (const [k, v] of Object.entries(anchor.preState)) {
      if (k === 'v2') continue;
      next[k] = cloneRollbackPlain(v);
    }
    const nextJournal = cloneRollbackPlain(journal);
    const removedActionIds = new Set();
    for (const f of affected) {
      for (const op of Array.isArray(nextJournal.entries[String(f)]?.operations) ? nextJournal.entries[String(f)].operations : []) {
        if (op?.actionId) removedActionIds.add(op.actionId);
      }
      delete nextJournal.entries[String(f)];
    }
    const remFloors = Object.keys(nextJournal.entries).map(Number).filter(Number.isInteger);
    nextJournal.latestFloor = remFloors.length > 0 ? Math.max(...remFloors) : Math.max(0, target - 1);
    const restoredV2 = anchor.preState.v2 && typeof anchor.preState.v2 === 'object' ? cloneRollbackPlain(anchor.preState.v2) : {};
    restoredV2.version = raw.v2?.version ?? restoredV2.version ?? 2;
    restoredV2.rev = (Number.isFinite(Number(raw.v2?.rev)) ? Number(raw.v2.rev) : 0) + 1;
    restoredV2.lastOpId = `rollback::floor-${target}`;
    if (raw.v2?.preMigrationBackup) restoredV2.preMigrationBackup = cloneRollbackPlain(raw.v2.preMigrationBackup);
    restoredV2.floorJournal = nextJournal;
    if (raw.v2?.actionLedger && typeof raw.v2.actionLedger === 'object') {
      const prunedLedger = cloneRollbackPlain(raw.v2.actionLedger);
      if (Array.isArray(prunedLedger.receipts)) {
        prunedLedger.receipts = prunedLedger.receipts.filter((r) => {
          if (removedActionIds.has(r?.actionId)) return false;
          const rf = Number(r?.floor);
          return !Number.isInteger(rf) || rf < target;
        });
      }
      if (Array.isArray(prunedLedger.active)) {
        prunedLedger.active = prunedLedger.active.filter((a) => {
          if (removedActionIds.has(a?.actionId)) return false;
          const af = Number(a?.messageId);
          return !Number.isInteger(af) || af < target;
        });
      }
      restoredV2.actionLedger = prunedLedger;
    }
    next.v2 = restoredV2;
    return { ok: true, rolledBack: true, swipeId: cleanRollbackStr(swipeId, '0'), state: next };
  }

  // Prune actionLedger records from rolled-back floors if present
  if (raw.v2?.actionLedger && typeof raw.v2.actionLedger === 'object') {
    const nextCopy = cloneRollbackPlain(raw);
    let changed = false;
    if (Array.isArray(nextCopy.v2.actionLedger.receipts)) {
      const prevLen = nextCopy.v2.actionLedger.receipts.length;
      nextCopy.v2.actionLedger.receipts = nextCopy.v2.actionLedger.receipts.filter((r) => {
        const rf = Number(r?.floor);
        return !Number.isInteger(rf) || rf < target;
      });
      if (nextCopy.v2.actionLedger.receipts.length !== prevLen) changed = true;
    }
    if (Array.isArray(nextCopy.v2.actionLedger.active)) {
      const prevLen = nextCopy.v2.actionLedger.active.length;
      nextCopy.v2.actionLedger.active = nextCopy.v2.actionLedger.active.filter((a) => {
        const af = Number(a?.messageId);
        return !Number.isInteger(af) || af < target;
      });
      if (nextCopy.v2.actionLedger.active.length !== prevLen) changed = true;
    }
    if (changed) return { ok: true, rolledBack: true, state: nextCopy };
  }

  return { ok: true, rolledBack: false };
}

function rollbackPersistedWidgetsInChatLocal(ctx, { chatId = 'default', targetFloor, swipeId = 0, latestHostFloor = -1, reason = 'delete' } = {}) {
  const bucket = ctx?.chatMetadata?.[L2_WIDGET_META_KEY];
  if (!bucket || typeof bucket !== 'object') {
    return { ok: true, outOfWindow: false, readonly: false, rolledBackIds: [] };
  }
  const staged = [];
  let hasReadonly = false;
  let hasOutOfWindow = false;
  for (const wid of Object.keys(bucket)) {
    const raw = bucket[wid];
    if (!raw || typeof raw !== 'object') continue;
    const res = rollbackSingleWidgetPersistedState(wid, raw, { chatId, targetFloor, swipeId, latestHostFloor, reason });
    if (!res.ok) {
      hasReadonly = true;
      if (res.outOfWindow) hasOutOfWindow = true;
      continue;
    }
    if (res.rolledBack) staged.push({ wid, state: res.state });
  }
  if (hasReadonly) {
    return { ok: false, outOfWindow: hasOutOfWindow, readonly: true, rolledBackIds: [] };
  }
  const rolledBackIds = [];
  for (const { wid, state } of staged) {
    bucket[wid] = state;
    rolledBackIds.push(wid);
  }
  if (rolledBackIds.length > 0) {
    try {
      if (typeof ctx?.saveMetadataDebounced === 'function') ctx.saveMetadataDebounced();
      else if (typeof ctx?.saveMetadata === 'function') ctx.saveMetadata();
    } catch (err) {
      console.warn('[l2Requests] rollback metadata save warning:', err);
    }
  }
  return { ok: true, outOfWindow: false, readonly: false, rolledBackIds };
}

/**
 * Clean bypass predicate for blocking `needs_review` modal on Lingxi parallel-floor operations,
 * leaving all non-Lingxi widgets and existing Stage 1C review/recovery flows untouched.
 */
export function isLingxiNeedsReviewBypassed(widgetId, opts = {}) {
  if (opts?.parallelFloor === false) return false;
  const cleanId = String(widgetId || '').trim().toLowerCase();
  return LINGXI_PARALLEL_WIDGET_IDS.has(cleanId);
}

const replyBags = ['l2Widgets', 'userSystems', 'ext_panels', 'latestFloorL2Widgets', 'latestFloorUserSystems'];

function emptyMap(value) {
  const map = safeVal(value);
  return !!map && typeof map === 'object' && !Array.isArray(map) &&
    Object.keys(map).every(key => key.startsWith('$'));
}

function initialStamp(msg) {
  if (!msg || msg.is_system) return null;
  const swipe = msg.swipe_id ?? 0;
  const initialized = msg.variables_initialized;
  if ((Array.isArray(initialized) ? initialized[swipe] : initialized) !== true) return null;
  const vars = msg.variables?.[swipe];
  return vars?.schema && vars.stat_data && emptyMap(vars.delta_data) &&
    Object.keys(vars.initialized_lorebooks || {}).some(name => name.includes('道渊')) ? vars : null;
}

// MVU can stamp [initvar] on the user turn, then copy it verbatim to the
// reply. A real roster clear, reset, alternate swipe or update is authoritative.
export function isMvuInitialPlaceholder(chat, index, raw) {
  const hero = safeVal(raw?.主角);
  if (safeVal(hero?.姓名) !== '未知' || safeVal(hero.性别) !== '未知') return false;
  const world = safeVal(raw?.世界);
  if (safeVal(world?.当前时间) !== '未知' || safeVal(world?.当前地点) !== '未知' ||
      safeVal(hero.灵根) !== '未知' || safeVal(hero.境界) !== '凡人（DC:0）' ||
      safeVal(hero.生命) !== 100 || safeVal(hero.修为) !== 0 ||
      ![hero.气运, raw.人物, raw.道侣, raw.灵宠].every(emptyMap)) return false;
  const msg = chat[index];
  const stamp = initialStamp(msg);
  if (!stamp) return false;
  if (msg.is_user === true) return true;
  const previous = chat[index - 1];
  if (index < 2 || !previous?.is_user || (msg.swipe_id ?? 0) !== 0 || msg.swipes?.length > 1 ||
      /<(?:UpdateVariable|json_?patch|initvar)\b/i.test(String(msg.mes || ''))) return false;
  const source = initialStamp(previous);
  if (!source) return false;
  try {
    const seed = JSON.stringify(source.stat_data);
    return JSON.stringify(stamp.stat_data) === seed && JSON.stringify(raw) === seed &&
      JSON.stringify(source.initialized_lorebooks) === JSON.stringify(stamp.initialized_lorebooks);
  } catch {
    return false;
  }
}

/** @type {WeakMap<object, { sessionId: string, chatId: string, floor: string, swipe: string, idleWidgets: Set<string> }>} */
const verifiedHostIdlePayloads = new WeakMap();

export function isVerifiedHostIdlePayload(parsed, widgetId, context = {}) {
  if (!parsed || typeof parsed !== 'object') return false;
  const token = verifiedHostIdlePayloads.get(parsed);
  if (!token) return false;
  if (context.sessionId && token.sessionId && token.sessionId !== String(context.sessionId)) return false;
  if (context.chatId && token.chatId && token.chatId !== String(context.chatId)) return false;
  if (context.floor !== undefined && token.floor && token.floor !== String(context.floor)) return false;
  if (context.swipe !== undefined && token.swipe && token.swipe !== String(context.swipe)) return false;
  return token.idleWidgets.has(String(widgetId || '').trim());
}

export function captureL2Request(start, widgetId = '', requestId = '', opts = {}) {
  const binding = snapshotAccess(sourceStat(start?.statData));
  const targetRevision = binding?.targetRevision;
  const chatId = String(binding?.chatId || 'default');
  const sessionId = sessionKeyOf(binding?.sessionId);
  const cleanWid = String(widgetId || '').trim();
  const cleanReqId = String(requestId || '').trim();
  const widgetAttemptMap = opts?.widgetAttemptMap instanceof Map ? new Map(opts.widgetAttemptMap) : null;

  const issued = new Map(
    listL2Widgets()
      .filter((w) => w.enabled !== false)
      .map((w) => [w.id, { widget: w, ...widgetRequestVersion(w, chatId, sessionId) }])
  );
  const liveWidget = (id) => {
    const original = issued.get(id);
    const widget = getL2Widget(id);
    if (!original || widget !== original.widget || widget.enabled === false) return false;
    const now = widgetRequestVersion(widget, chatId, sessionId);
    return original.lifetime === now.lifetime && original.actions === now.actions;
  };

  // This function handles the freshly parsed, private response object, never
  // a stat_data object or an earlier chat message.
  return (snap, parsed) => {
    const statData = snap?.statData;
    const now = snapshotAccess(sourceStat(statData));
    if (
      binding &&
      (!binding.valid() ||
        !now?.valid() ||
        !now.isDaoyuan ||
        binding.sessionId !== now.sessionId ||
        binding.revision !== now.revision ||
        targetRevision !== now.targetRevision ||
        binding.floor !== now.floor ||
        binding.swipe !== now.swipe)
    ) {
      return false;
    }
    if (Boolean(binding) !== Boolean(now) || start?.floorId !== snap?.floorId) return false;

    if (cleanWid) {
      if (!liveWidget(cleanWid)) return false;
      if (cleanReqId && !isWidgetAttemptLive(cleanWid, cleanReqId, chatId, sessionId)) {
        return false;
      }
    } else {
      for (const [id, original] of issued.entries()) {
        if (!original.actions) continue;
        const wNow = getL2Widget(id);
        if (wNow !== original.widget || wNow.enabled === false) return false;
        const nowVer = widgetRequestVersion(wNow, chatId, sessionId);
        if (nowVer.lifetime !== original.lifetime) return false;
      }
    }

    if (!parsed || !binding) return true;

    const idleWidgets = new Set();
    const scanBag = replyBags.find(bag => Object.hasOwn(parsed[bag] || {},'daoqu-yudie'));
    let keptAnyWidgetPayload = false;

    // Do not fan out a targeted response into a different widget or expose
    // unauthorized/expired fields to subscribers via an alternate legacy bag.
    for (const key of replyBags) {
      const bag = parsed[key];
      if (!bag || typeof bag !== 'object') continue;
      const authorized = [];
      for (const [id, value] of Object.entries(bag)) {
        if (cleanWid && id !== cleanWid) continue;
        const perWidgetReq = cleanWid ? cleanReqId : widgetAttemptMap?.get(id) || '';
        if (perWidgetReq) {
          if (!isWidgetAttemptLive(id, perWidgetReq, chatId, sessionId)) {
            continue;
          }
        } else {
          if (issued.has(id) && !liveWidget(id)) continue;
          const orig = issued.get(id);
          if (!orig?.actions) {
            idleWidgets.add(id);
          } else if (!cleanWid && !widgetAttemptMap) {
            // Untargeted call without explicit per-widget attempt: keep 1B compat only if liveWidget matches
          }
        }
        if (restrictedWidget(id)) {
          const { allowed, access, pending } = resolveDispatchAccess(getL2Widget(id), statData, {
            meta: { requestId: perWidgetReq || cleanReqId },
          });
          if (!liveWidget(id) || !allowed || listOnly(access)) continue;
          const widget = getL2Widget(id);
          if (isDaoqu(widget)) {
            if (key !== scanBag || !perWidgetReq) continue;
            const matched = filterDaoquReply(widget,access,pending,value);
            if (!matched) continue;
            if (perWidgetReq) suppressDebouncedMetadataSaveForCurrentTick();
            bindExtraReply(parsed,[matched.item]);
            authorized.push([id,matched.payload]);
            keptAnyWidgetPayload = true;
            continue;
          }
          const applicable = pending.filter((item) => matchesActionTargets(access, value, item));
          if (!applicable.length) continue;
          bindExtraReply(parsed, applicable);
        }
        authorized.push([id, value]);
        keptAnyWidgetPayload = true;
      }
      parsed[key] = Object.fromEntries(authorized);
    }

    if (idleWidgets.size > 0) {
      verifiedHostIdlePayloads.set(parsed, {
        sessionId: sessionKeyOf(now?.sessionId),
        chatId: String(now?.chatId || chatId),
        floor: String(now?.floor ?? ''),
        swipe: String(now?.swipe ?? '0'),
        idleWidgets,
      });
    }

    if (parsed.在场) parsed.在场 = visibleSidecar(statData, parsed).在场;
    if (cleanWid && restrictedWidget(cleanWid)) {
      return replyBags.some((key) => Object.hasOwn(parsed[key] || {}, cleanWid));
    }
    if (cleanWid && !keptAnyWidgetPayload && cleanReqId) {
      return false;
    }
    if (cleanReqId && cleanWid && getReplyCommitSlot(cleanReqId, cleanWid)) {
      suppressDebouncedMetadataSaveForCurrentTick();
    }
    return true;
  };
}

export function createHostFortuneAccess(hostCaps = {}) {
  if (Array.isArray(hostCaps.displayHeroBranches) && !hostCaps.displayHeroBranches.includes('灵石')) {
    hostCaps.displayHeroBranches.splice(1, 0, '灵石');
  }
  const session = createFortuneSession(invalidateFortuneActions);
  const hostRecord = registerHostAdapterCapabilities(hostCaps);
  /** @type {Map<string, { fn: (snap: any, parsed: any) => boolean, widgetId: string, ts: number }>} */
  const pendingAcceptors = new Map();
  /** @type {Map<string, Promise<any>>} */
  const ingestedReplyPromises = new Map();
  /** @type {WeakMap<object, number>} */
  const msgObjectUidMap = new WeakMap();
  let msgObjectUidSeq = 0;
  /** @type {WeakMap<object, { swipeId: number, textLen: number, hasTags: boolean, payload: any, autoIngestId: string }>} */
  const autoScanFloorCache = new WeakMap();

  const getMsgObjectUid = (msgObj) => {
    if (!msgObj || typeof msgObj !== 'object') return 0;
    let id = msgObjectUidMap.get(msgObj);
    if (!id) {
      msgObjectUidSeq += 1;
      id = msgObjectUidSeq;
      msgObjectUidMap.set(msgObj, id);
    }
    return id;
  };

  const extractChangedDomainsFromPlaybook = (dyScene, dyPatch) => {
    let lingxi = Boolean(dyScene?.lingxi);
    let lingxiFormChanged = Boolean(dyScene?.lingxi?.form);
    const widgetIdSet = new Set();
    const ops = Array.isArray(dyPatch?.ops) ? dyPatch.ops : [];
    for (const opObj of ops) {
      const rawPath = String(opObj?.path || '').trim();
      if (!rawPath) continue;
      const parts = rawPath.split('/').slice(1).map((p) => p.replace(/~1/g, '/').replace(/~0/g, '~'));
      if (parts.length === 0) continue;
      if (parts[0] === 'lingxi') {
        lingxi = true;
        if (
          parts[1] === 'activeForm' ||
          (parts[1] === 'floorScene' && parts[2] === 'form')
        ) {
          lingxiFormChanged = true;
        }
      } else if (parts[0] === 'qiyun') {
        if (parts[1] === 'widgets' && parts[2]) {
          widgetIdSet.add(parts[2]);
        }
      } else if (parts[0] === 'widgets' && parts[1]) {
        widgetIdSet.add(parts[1]);
      } else if (
        parts[0] === 'activeForm' ||
        parts[0] === 'bond' ||
        parts[0] === 'slots' ||
        parts[0] === 'actStage' ||
        parts[0] === 'storyFlags' ||
        parts[0] === 'unlockedForms' ||
        parts[0] === 'zaohuaEssence' ||
        parts[0] === 'firstCondenseBonusClaimed' ||
        parts[0] === 'fateLedger' ||
        parts[0] === 'floorScene'
      ) {
        lingxi = true;
        if (
          parts[0] === 'activeForm' ||
          (parts[0] === 'floorScene' && parts[1] === 'form')
        ) {
          lingxiFormChanged = true;
        }
      }
    }
    return {
      lingxi,
      lingxiFormChanged,
      widgetIds: Array.from(widgetIdSet),
    };
  };
  /** @type {{ ctx: any, chat: any, chatId: string, floorIdx: number, swipeId: number, msgRef: any, epoch: number, statData: any, activeOnDaoyuan: boolean, lastParallelFloorState: any }} */
  const parallelCtx = {
    ctx: null,
    chat: null,
    chatId: 'default',
    floorIdx: -1,
    swipeId: 0,
    msgRef: null,
    epoch: 1,
    statData: null,
    activeOnDaoyuan: false,
    lastParallelFloorState: null,
  };

  const writeCoordinator =
    hostCaps.writeCoordinator ||
    createFloorWriteCoordinator({
      hostId: hostRecord.hostId,
      getStContext: () => hostCaps.getStContext?.() ?? parallelCtx.ctx,
      getActiveChatId: (c) =>
        typeof hostCaps.getActiveChatId === 'function' && c
          ? hostCaps.getActiveChatId(c)
          : String(c?.chatId || c?.characterId || parallelCtx.chatId || 'default').trim() || 'default',
      isHostDestroyed: () => hostRecord.destroyed,
      resolveProbe: () => {
        let th = null;
        try {
          th = typeof hostCaps.getTavernHelper === 'function' ? hostCaps.getTavernHelper() : null;
        } catch (err) {
          console.warn('[l2Requests] resolveProbe getTavernHelper warning:', err);
        }
        return {
          mvuList: [],
          tavernHelperList: th ? [{ tavernHelper: th }] : [],
          windows: [],
        };
      },
    });
  const usesExternalCoordinator = Boolean(hostCaps.writeCoordinator);

  const hashStringFnv1a = (input) => {
    const str = String(input || '');
    let hash = 0x811c9dc5;
    for (let i = 0; i < str.length; i += 1) {
      hash ^= str.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0).toString(16).padStart(8, '0');
  };

  const isValidAssistantFloor = (chatArr, idx) =>
    Boolean(
      Array.isArray(chatArr) &&
        Number.isInteger(idx) &&
        idx >= 0 &&
        idx < chatArr.length &&
        chatArr[idx] &&
        typeof chatArr[idx] === 'object' &&
        !chatArr[idx].is_user &&
        !chatArr[idx].is_system
    );

  const findLatestAssistantFloorIdx = (chatArr) => {
    if (!Array.isArray(chatArr) || chatArr.length === 0) return -1;
    for (let i = chatArr.length - 1; i >= 0; i -= 1) {
      if (isValidAssistantFloor(chatArr, i)) return i;
    }
    return -1;
  };

  const isOpeningStatFloorZero = (chatArr, idx, sw = 0) => {
    if (idx !== 0 || !Array.isArray(chatArr) || chatArr.length === 0) return false;
    if (findLatestAssistantFloorIdx(chatArr) !== -1) return false;
    const msg0 = chatArr[0];
    if (!msg0 || typeof msg0 !== 'object' || msg0.is_system) return false;
    const activeSw = Number.isInteger(sw) ? sw : getActiveSwipeIdSafe(msg0);
    return Boolean(msg0?.variables?.[activeSw]?.stat_data || msg0?.stat_data);
  };

  const isLocalMutationChannel = (ch) =>
    ch === 'ui-action' || ch === 'fate-workbench' || ch === 'widget-snapshot';

  const hasMainChatSettledForFloorSwipe = (appliedIds, fIdx, swId) => {
    if (!Array.isArray(appliedIds) || appliedIds.length === 0) return false;
    const prefix = `main-chat:${fIdx}:${swId}:`;
    return appliedIds.some((id) => typeof id === 'string' && id.startsWith(prefix));
  };

  const filterForbiddenModelPatchOps = (ops) => {
    if (!Array.isArray(ops) || ops.length === 0) return { safeOps: [], blockedOps: [], blockedWarnings: [] };
    const safeOps = [];
    const blockedOps = [];
    const blockedWarnings = [];
    for (let i = 0; i < ops.length; i += 1) {
      const opObj = ops[i];
      const p = String(opObj?.path || '').trim();
      const fromP = String(opObj?.from || '').trim();
      if (
        /^\/(?:lingxi\/)?floorScene\/appliedIngestIds(?:\/|$)/.test(p) ||
        /^\/(?:lingxi\/)?floorScene\/appliedIngestIds(?:\/|$)/.test(fromP)
      ) {
        blockedOps.push({ index: i, op: opObj, reason: 'appliedIngestIds_reserved_for_host' });
        blockedWarnings.push(`Skipped reserved appliedIngestIds patch at index ${i}`);
        continue;
      }
      safeOps.push(opObj);
    }
    return { safeOps, blockedOps, blockedWarnings };
  };

  const buildIngestId = ({ channel, floorIdx, swipeId, dyScene, dyPatch, userWhisper }) => {
    try {
      const payloadJson = JSON.stringify({
        s: dyScene || null,
        p: dyPatch?.ops || null,
        ...(channel === 'immediate' ? { u: userWhisper || '' } : {}),
      });
      return `${channel}:${floorIdx}:${swipeId}:${hashStringFnv1a(payloadJson)}`;
    } catch (err) {
      console.warn('[l2Requests] playbook ingestId warning:', err);
      return '';
    }
  };

  const buildIngestFingerprint = ({ channel, chatId, floorIdx, swipeId, msgRef, dyScene, dyPatch, userWhisper }) => {
    try {
      const whisperPart = channel === 'immediate' ? userWhisper || '' : '';
      const msgUid = getMsgObjectUid(msgRef);
      return `${channel}::${chatId}::${floorIdx}::${swipeId}::m${msgUid}::${whisperPart}::${JSON.stringify({
        s: dyScene || null,
        p: dyPatch?.ops || null,
      })}`;
    } catch (err) {
      console.warn('[l2Requests] playbook fingerprint warning:', err);
      return '';
    }
  };

  const rememberIngestPromise = (fp, promise) => {
    if (!fp) return;
    ingestedReplyPromises.set(fp, promise);
    if (ingestedReplyPromises.size > 128) {
      const oldest = ingestedReplyPromises.keys().next().value;
      if (oldest !== undefined) ingestedReplyPromises.delete(oldest);
    }
  };

  const resolveFloorText = (chat, floorIdx, swipeId) => {
    const msg = Array.isArray(chat) && floorIdx >= 0 ? chat[floorIdx] : null;
    if (!msg || typeof msg !== 'object' || msg.is_user || msg.is_system) return '';
    if (Array.isArray(msg.swipes) && Number.isInteger(swipeId) && typeof msg.swipes[swipeId] === 'string') {
      return msg.swipes[swipeId];
    }
    return typeof msg.mes === 'string' ? msg.mes : '';
  };

  const buildParallelIo = (ctx, chat, targetFloorIdx, targetSwipeId) => {
    let cachedThLoaded = false;
    let cachedTh = null;
    const getTh = () => {
      if (!cachedThLoaded) {
        cachedThLoaded = true;
        try {
          cachedTh = typeof hostCaps.getTavernHelper === 'function' ? hostCaps.getTavernHelper() : null;
        } catch (err) {
          console.warn('[l2Requests] getTavernHelper warning:', err);
          cachedTh = null;
        }
      }
      return cachedTh;
    };

    const getFloorVars = (i, sw) => {
      if (typeof hostCaps.getFloorVars === 'function') {
        try {
          const direct = hostCaps.getFloorVars(i, sw);
          if (direct && typeof direct === 'object') return direct;
        } catch (err) {
          console.warn('[l2Requests] hostCaps.getFloorVars warning:', err);
        }
      }
      const msg = Array.isArray(chat) ? chat[i] : null;
      const resolvedSw = sw !== undefined && sw !== null ? sw : (msg?.swipe_id ?? 0);
      if (i === targetFloorIdx) {
        const th = getTh();
        if (th && typeof th.getVariables === 'function') {
          try {
            const v = th.getVariables({ type: 'message', message_id: i });
            if (v && typeof v === 'object' && !Array.isArray(v)) return v;
          } catch (err) {
            console.warn('[l2Requests] TavernHelper.getVariables warning:', err);
          }
        }
      }
      const fromChat = msg?.variables?.[resolvedSw];
      return fromChat && typeof fromChat === 'object' && !Array.isArray(fromChat) ? fromChat : null;
    };

    const updateVariablesWith = async (updaterFn, targetOpt) => {
      if (typeof hostCaps.updateVariablesWith === 'function') {
        return hostCaps.updateVariablesWith(updaterFn, targetOpt);
      }
      const th = getTh();
      if (th && typeof th.updateVariablesWith === 'function') {
        return th.updateVariablesWith(updaterFn, targetOpt);
      }
      const msgIdx = Number.isInteger(targetOpt?.message_id) ? targetOpt.message_id : targetFloorIdx;
      const msg = Array.isArray(chat) && msgIdx >= 0 ? chat[msgIdx] : null;
      if (!msg || typeof msg !== 'object') return null;
      const sw = Number.isInteger(targetSwipeId) ? targetSwipeId : (msg.swipe_id ?? 0);
      if (!Array.isArray(msg.variables)) msg.variables = [];
      if (!msg.variables[sw] || typeof msg.variables[sw] !== 'object' || Array.isArray(msg.variables[sw])) {
        msg.variables[sw] = {};
      }
      updaterFn(msg.variables[sw]);
      return msg.variables[sw];
    };

    const getVariables = async (targetOpt) => {
      if (typeof hostCaps.getVariables === 'function') {
        return hostCaps.getVariables(targetOpt);
      }
      const th = getTh();
      if (th && typeof th.getVariables === 'function') {
        return th.getVariables(targetOpt);
      }
      const liveCtx = hostCaps.getStContext?.() ?? ctx;
      const liveChat = Array.isArray(liveCtx?.chat) ? liveCtx.chat : chat;
      const msgIdx = Number.isInteger(targetOpt?.message_id) ? targetOpt.message_id : targetFloorIdx;
      const msg = Array.isArray(liveChat) && msgIdx >= 0 ? liveChat[msgIdx] : null;
      const sw = Number.isInteger(targetSwipeId) ? targetSwipeId : getActiveSwipeIdSafe(msg);
      return msg?.variables?.[sw] || {};
    };

    const readIndependentVariables = async (targetOpt) => {
      if (typeof hostCaps.getVariables === 'function') {
        const v = await hostCaps.getVariables(targetOpt);
        return cloneRollbackPlain(v || {});
      }
      const th = getTh();
      if (th && typeof th.getVariables === 'function') {
        const v = await th.getVariables(targetOpt);
        return cloneRollbackPlain(v || {});
      }
      const liveCtx = hostCaps.getStContext?.() ?? ctx;
      const liveChat = Array.isArray(liveCtx?.chat) ? liveCtx.chat : chat;
      const msgIdx = Number.isInteger(targetOpt?.message_id) ? targetOpt.message_id : targetFloorIdx;
      const msg = Array.isArray(liveChat) && msgIdx >= 0 ? liveChat[msgIdx] : null;
      const sw = msg ? getActiveSwipeIdSafe(msg) : (Number.isInteger(targetSwipeId) ? targetSwipeId : 0);
      return cloneRollbackPlain(msg?.variables?.[sw] || {});
    };

    const waitForMvuIdle = async (budgetState = { step: 0 }) => {
      if (typeof hostCaps.waitForMvuIdle === 'function') {
        return await hostCaps.waitForMvuIdle(budgetState);
      }
      if (typeof hostCaps.isMvuBusy === 'function') {
        while (budgetState.step < EXTERNAL_BUSY_BACKOFF_MS.length) {
          let busy = false;
          try {
            busy = Boolean(hostCaps.isMvuBusy());
          } catch (err) {
            console.warn('[l2Requests] isMvuBusy check threw (treating as busy):', err);
            busy = true;
          }
          if (!busy) return { ok: true };
          const delay = EXTERNAL_BUSY_BACKOFF_MS[budgetState.step];
          budgetState.step += 1;
          await new Promise((resolve) => setTimeout(resolve, delay));
        }
        let finalBusy = false;
        try {
          finalBusy = Boolean(hostCaps.isMvuBusy());
        } catch (err) {
          console.warn('[l2Requests] final isMvuBusy check threw (treating as busy):', err);
          finalBusy = true;
        }
        if (finalBusy) {
          return {
            ok: false,
            status: 'blocked',
            reason: '外部额外变量分析持续忙碌，已取消本次写入以防覆盖存档',
          };
        }
      }
      return { ok: true };
    };

    return { getFloorVars, updateVariablesWith, getVariables, readIndependentVariables, waitForMvuIdle };
  };

  const ingestReplyXmlAndPatchForFloor = async (rawOrParsed, ingestOpts = {}) => {
    if (hostRecord.destroyed) {
      return {
        ok: false,
        status: 'stale',
        skipped: true,
        reason: 'host-destroyed',
        bypassedNeedsReview: true,
        evidenceLevel: 'none',
      };
    }
    const ctx = ingestOpts.ctx ?? parallelCtx.ctx ?? hostCaps.getStContext?.() ?? null;
    const chat = ingestOpts.chat ?? parallelCtx.chat ?? ctx?.chat ?? null;
    const chatId = String(ingestOpts.chatId ?? parallelCtx.chatId ?? 'default').trim() || 'default';
    const channel = String(ingestOpts.channel || 'main-chat').trim() || 'main-chat';
    const floorIdx = Number.isInteger(ingestOpts.floorIdx)
      ? ingestOpts.floorIdx
      : Array.isArray(chat) && chat.length > 0
        ? (() => {
            const latestAi = findLatestAssistantFloorIdx(chat);
            if (latestAi >= 0) return latestAi;
            if (isLocalMutationChannel(channel) && isOpeningStatFloorZero(chat, 0)) return 0;
            return -1;
          })()
        : parallelCtx.floorIdx;
    const swipeId = Number.isInteger(ingestOpts.swipeId)
      ? ingestOpts.swipeId
      : Number.isInteger(chat?.[floorIdx]?.swipe_id)
        ? chat[floorIdx].swipe_id
        : Number.isInteger(parallelCtx.swipeId)
          ? parallelCtx.swipeId
          : 0;
    const statData = ingestOpts.statData ?? parallelCtx.statData ?? null;

    if (!Number.isInteger(floorIdx) || floorIdx < 0) {
      return {
        ok: false,
        status: 'failed',
        skipped: true,
        reason: 'invalid-floor-idx',
        bypassedNeedsReview: true,
        evidenceLevel: 'none',
      };
    }
    if (Array.isArray(chat) && chat.length > 0) {
      const validTarget =
        isValidAssistantFloor(chat, floorIdx) ||
        (isLocalMutationChannel(channel) && isOpeningStatFloorZero(chat, floorIdx, swipeId));
      if (!validTarget) {
        return {
          ok: false,
          status: 'blocked',
          skipped: true,
          reason: 'non-assistant-target-floor',
          bypassedNeedsReview: true,
          evidenceLevel: 'none',
        };
      }
      if (channel === 'main-chat' && ingestOpts.autoScan === true && floorIdx !== chat.length - 1) {
        return {
          ok: false,
          status: 'stale',
          skipped: true,
          reason: 'not-latest-assistant-tail',
          bypassedNeedsReview: true,
          evidenceLevel: 'none',
        };
      }
    }

    const capturedTarget =
      ingestOpts.capturedTarget ||
      writeCoordinator.captureTarget({
        scopeType: 'message',
        ctx,
        chat,
        chatId,
        floorIdx,
        swipeId,
      });
    const capturedMsgRef = capturedTarget.msgRef;
    const capturedEpoch = capturedTarget.reqEpoch;

    let dyScene = null;
    let dyPatch = null;
    if (typeof rawOrParsed === 'string') {
      const parsed = parsePlaybookSidecarFromText(rawOrParsed);
      dyScene = parsed.dyScene;
      dyPatch = parsed.dyPatch;
    } else if (rawOrParsed && typeof rawOrParsed === 'object') {
      dyScene = rawOrParsed.dyScene || rawOrParsed.latestFloorDyScene || null;
      dyPatch = rawOrParsed.dyPatch || rawOrParsed.latestFloorDyPatch || null;
      if (!dyScene?.found && !dyPatch?.found && typeof rawOrParsed.rawText === 'string') {
        const parsed = parsePlaybookSidecarFromText(rawOrParsed.rawText);
        dyScene = parsed.dyScene;
        dyPatch = parsed.dyPatch;
      }
    }

    if (!dyScene?.found && !dyPatch?.found) {
      // F05 (R29): When a direct main-chat reply completes without `<dy_scene><lingxi>`,
      // isolate any unfinished main-chat whisper so the next turn NEVER cross-associates its `userText`.
      if (channel === 'main-chat') {
        const turnTok = String(ingestOpts.pairedTurnToken || ingestOpts.turnToken || '').trim();
        isolateInFlightLingxiWhisper(chatId, {
          channel: 'main-chat',
          turnToken: turnTok,
          reason: 'missing-lingxi-tag',
        });
      }
      return {
        ok: false,
        status: 'failed',
        skipped: true,
        reason: 'no-playbook-payload',
        bypassedNeedsReview: true,
        evidenceLevel: 'none',
      };
    }

    const explicitWhisper = String(ingestOpts.userWhisper ?? '').trim();
    const forceIngest = ingestOpts.force === true;
    const ingestId = buildIngestId({
      channel,
      floorIdx,
      swipeId,
      dyScene,
      dyPatch,
      userWhisper: explicitWhisper,
    });
    const fp = forceIngest
      ? ''
      : buildIngestFingerprint({
          channel,
          chatId,
          floorIdx,
          swipeId,
          msgRef: capturedMsgRef,
          dyScene,
          dyPatch,
          userWhisper: explicitWhisper,
        });
    if (fp && ingestedReplyPromises.has(fp)) {
      return ingestedReplyPromises.get(fp);
    }

    const runPromise = (async () => {
      const io = buildParallelIo(ctx, chat, floorIdx, swipeId);
      const baseline = readParallelFloorState({
        chat,
        floorIdx,
        swipeId,
        getFloorVars: io.getFloorVars,
        chatMetadata: ctx?.chatMetadata,
        statData,
      });

      const baselineAppliedIds = baseline.lingxi?.floorScene?.appliedIngestIds;
      const alreadyAppliedPreCheck =
        !forceIngest &&
        baseline.lingxiSourceFloorIdx === floorIdx &&
        Array.isArray(baselineAppliedIds) &&
        ((ingestId && baselineAppliedIds.includes(ingestId)) ||
          (channel === 'main-chat' && hasMainChatSettledForFloorSwipe(baselineAppliedIds, floorIdx, swipeId)));

      if (alreadyAppliedPreCheck) {
        return {
          ok: true,
          status: 'duplicate',
          evidenceLevel: 'host-readback',
          alreadyApplied: true,
          skipped: true,
          channel,
          chatId,
          floorIdx,
          swipeId,
          target: {
            hostId: capturedTarget.hostId,
            reqEpoch: capturedEpoch,
            scopeType: 'message',
            chatId,
            floorIdx,
            swipeId,
          },
          lingxi: baseline.lingxi,
          qiyun: baseline.qiyun,
          sceneApplied: false,
          patchAppliedCount: 0,
          skippedOps: [],
          warnings: [],
          bypassedNeedsReview: true,
        };
      }

      // PLAN v2 P1-03 + F05: strictly read ONLY claimed `inFlight` matching the channel & explicit turnToken
      const reqTurnToken = String(ingestOpts.pairedTurnToken || ingestOpts.turnToken || '').trim();
      let pendingWhisperSource = '';
      let pendingWhisperText = '';
      if (!explicitWhisper && dyScene?.lingxi?.line) {
        if (channel === 'main-chat') {
          const inFlight = peekInFlightLingxiWhisper(chatId, {
            channel: 'main-chat',
            turnToken: reqTurnToken,
          });
          if (inFlight) {
            pendingWhisperText = inFlight;
            pendingWhisperSource = 'in-flight-main';
          }
        } else if (channel === 'extra-api') {
          const inFlight = peekInFlightLingxiWhisper(chatId, {
            channel: 'extra-api',
            turnToken: reqTurnToken,
            requirePaired: true,
          });
          if (inFlight) {
            pendingWhisperText = inFlight;
            pendingWhisperSource = 'in-flight-extra';
          }
        }
      } else if (channel === 'main-chat' && !dyScene?.lingxi?.line) {
        // Main-chat floor had `<dy_patch>` or `<dy_scene>` without `<lingxi>` line -> isolate unfinished whisper
        isolateInFlightLingxiWhisper(chatId, {
          channel: 'main-chat',
          turnToken: reqTurnToken,
          reason: 'missing-lingxi-line',
        });
      }
      const cleanUserWhisper = explicitWhisper || pendingWhisperText;

      let patchAppliedCount = 0;
      let skippedOps = [];
      let warnings = [];
      let sceneApplied = false;
      let skippedInUpdater = false;

      const runWithFallbackWait =
        !usesExternalCoordinator &&
        (typeof hostCaps.waitForMvuIdle === 'function' || typeof hostCaps.isMvuBusy === 'function');

      let writeRes;
      if (runWithFallbackWait) {
        writeRes = await writeCoordinator.executeCoordinatedWrite({
          target: capturedTarget,
          customExternalWait: (budgetState) => io.waitForMvuIdle(budgetState),
          performLocked: ({ verifyTarget, targetSummary }) =>
            writeParallelFloorStateSerialized({
              chatId,
              floorIdx,
              swipeId,
              updateVariablesWith: io.updateVariablesWith,
              getVariables: io.getVariables,
              readIndependentVariables: io.readIndependentVariables,
              verifyTarget,
              target: targetSummary,
              updater: buildUpdaterFn(),
            }),
        });
      } else {
        writeRes = await writeParallelFloorStateSerialized({
          chatId,
          floorIdx,
          swipeId,
          updateVariablesWith: io.updateVariablesWith,
          getVariables: io.getVariables,
          readIndependentVariables: io.readIndependentVariables,
          coordinator: writeCoordinator,
          target: capturedTarget,
          updater: buildUpdaterFn(),
        });
      }

      function buildUpdaterFn() {
        return ({ lingxi: curL, qiyun: curQ, hasExistingLingxi, hasExistingQiyun }) => {
          let nextLingxi = conformLingxiState(hasExistingLingxi ? curL : baseline.lingxi);
          let nextQiyun = conformQiyunState(hasExistingQiyun ? curQ : baseline.qiyun);

          const curAppliedIds = nextLingxi.floorScene?.appliedIngestIds;
          if (
            !forceIngest &&
            hasExistingLingxi &&
            Array.isArray(curAppliedIds) &&
            ((ingestId && curAppliedIds.includes(ingestId)) ||
              (channel === 'main-chat' && hasMainChatSettledForFloorSwipe(curAppliedIds, floorIdx, swipeId)))
          ) {
            skippedInUpdater = true;
            return { lingxi: nextLingxi, qiyun: nextQiyun };
          }

          if (dyScene?.found) {
            sceneApplied = true;
            if (dyScene.lingxi && typeof dyScene.lingxi === 'object') {
              const lx = dyScene.lingxi;
              const mood = String(lx.mood || '').trim();
              const form = String(lx.form || '').trim();
              const line = String(lx.line || '').trim();
              nextLingxi.floorScene = {
                ...nextLingxi.floorScene,
                mood: mood || nextLingxi.floorScene.mood,
                form: form || nextLingxi.floorScene.form || nextLingxi.activeForm,
                line: line || nextLingxi.floorScene.line,
                whispers: Array.isArray(nextLingxi.floorScene.whispers)
                  ? [...nextLingxi.floorScene.whispers]
                  : [],
              };
              if (line) {
                const prevLast = nextLingxi.floorScene.whispers[nextLingxi.floorScene.whispers.length - 1];
                const isDup =
                  prevLast &&
                  typeof prevLast === 'object' &&
                  prevLast.floorIdx === floorIdx &&
                  prevLast.swipeId === swipeId &&
                  prevLast.reply === line &&
                  String(prevLast.userText || '') === cleanUserWhisper;
                if (!isDup) {
                  nextLingxi.floorScene.whispers.push({
                    at: Date.now(),
                    floorIdx,
                    swipeId,
                    channel,
                    ...(cleanUserWhisper ? { userText: cleanUserWhisper } : {}),
                    speaker: '灵汐',
                    reply: line,
                    mood: mood || nextLingxi.floorScene.mood || '',
                    form: form || nextLingxi.activeForm || 'qingling',
                  });
                  if (nextLingxi.floorScene.whispers.length > MAX_WHISPER_HISTORY) {
                    nextLingxi.floorScene.whispers = nextLingxi.floorScene.whispers.slice(-MAX_WHISPER_HISTORY);
                  }
                }
              }
            }
            if (Array.isArray(dyScene.qiyunFx) && dyScene.qiyunFx.length > 0) {
              nextQiyun.floorScene = {
                ...nextQiyun.floorScene,
                qiyunFx: dyScene.qiyunFx.map((fx) => ({ ...fx })),
              };
            }
            if (Array.isArray(dyScene.charStates) && dyScene.charStates.length > 0) {
              nextQiyun.floorScene = {
                ...nextQiyun.floorScene,
                charStates: dyScene.charStates.map((cs) => ({ ...cs })),
              };
            }
          }

          if (dyPatch?.found && Array.isArray(dyPatch.ops) && dyPatch.ops.length > 0) {
            const { safeOps, blockedOps, blockedWarnings } = filterForbiddenModelPatchOps(dyPatch.ops);
            const patched = applyGentlePatch(
              { lingxi: nextLingxi, qiyun: nextQiyun },
              safeOps,
              { root: 'both' }
            );
            nextLingxi = patched.lingxi;
            nextQiyun = patched.qiyun;
            patchAppliedCount = patched.appliedCount;
            skippedOps = [...blockedOps, ...patched.skippedOps];
            warnings = [...blockedWarnings, ...patched.warnings];
          }

          if (ingestId) {
            const existingIds = Array.isArray(nextLingxi.floorScene?.appliedIngestIds)
              ? nextLingxi.floorScene.appliedIngestIds
              : [];
            if (!existingIds.includes(ingestId)) {
              nextLingxi.floorScene = {
                ...nextLingxi.floorScene,
                appliedIngestIds: [...existingIds, ingestId],
              };
            }
          }

          return { lingxi: nextLingxi, qiyun: nextQiyun };
        };
      }

      // Lock is already released by writeCoordinator / writeParallelFloorStateSerialized at this point!
      if (writeRes?.ok && !skippedInUpdater) {
        if (pendingWhisperSource === 'in-flight-main') {
          consumeInFlightLingxiWhisper(chatId, { channel: 'main-chat', turnToken: reqTurnToken });
        } else if (pendingWhisperSource === 'in-flight-extra') {
          consumeInFlightLingxiWhisper(chatId, {
            channel: 'extra-api',
            turnToken: reqTurnToken,
            requirePaired: false,
          });
        }

        const cacheStillMatches =
          !hostRecord.destroyed &&
          parallelCtx.lastParallelFloorState &&
          parallelCtx.chatId === chatId &&
          parallelCtx.floorIdx === floorIdx &&
          parallelCtx.swipeId === swipeId &&
          parallelCtx.msgRef === capturedMsgRef &&
          parallelCtx.epoch === capturedEpoch &&
          writeCoordinator.verifyTarget(capturedTarget, 'cache-backfill').ok;

        if (cacheStillMatches) {
          parallelCtx.lastParallelFloorState.lingxi = writeRes.lingxi;
          parallelCtx.lastParallelFloorState.qiyun = writeRes.qiyun;
        }
        if (!hostRecord.destroyed && typeof hostCaps.onParallelStatePersisted === 'function') {
          const changedDomains = extractChangedDomainsFromPlaybook(dyScene, dyPatch);
          try {
            hostCaps.onParallelStatePersisted({
              channel,
              chatId,
              floorIdx,
              swipeId,
              sceneApplied,
              patchAppliedCount,
              silentSelfRefresh: Boolean(ingestOpts?.silentSelfRefresh),
              changedDomains,
            });
          } catch (err) {
            console.warn('[l2Requests] onParallelStatePersisted callback failed:', err);
          }
        }
      }

      const finalStatus = skippedInUpdater
        ? 'duplicate'
        : writeRes?.status || (writeRes?.ok ? 'applied' : 'failed');

      return {
        ok: Boolean(writeRes?.ok),
        status: finalStatus,
        reason: writeRes?.reason || '',
        evidenceLevel: writeRes?.evidenceLevel || (writeRes?.ok ? 'host-readback' : 'none'),
        target: writeRes?.target || {
          hostId: capturedTarget.hostId,
          reqEpoch: capturedEpoch,
          scopeType: 'message',
          chatId,
          floorIdx,
          swipeId,
        },
        ...(writeRes?.stale ? { stale: true } : {}),
        ...(writeRes?.blocked ? { blocked: true } : {}),
        ...(writeRes?.needsReview ? { needsReview: true } : {}),
        ...(skippedInUpdater ? { alreadyApplied: true, skipped: true } : {}),
        channel,
        chatId,
        floorIdx,
        swipeId,
        lingxi: writeRes?.lingxi || null,
        qiyun: writeRes?.qiyun || null,
        sceneApplied: writeRes?.ok && !skippedInUpdater ? sceneApplied : false,
        patchAppliedCount: writeRes?.ok && !skippedInUpdater ? patchAppliedCount : 0,
        skippedOps,
        warnings,
        bypassedNeedsReview: true,
      };
    })();

    if (fp) {
      rememberIngestPromise(fp, runPromise);
      const cleanupIngest = () => {
        if (ingestedReplyPromises.get(fp) === runPromise) {
          ingestedReplyPromises.delete(fp);
        }
      };
      runPromise.then(cleanupIngest, cleanupIngest);
    }
    return runPromise;
  };

  const prunePendingAcceptors = (replaceWidgetId = '') => {
    const now = Date.now();
    for (const [k, v] of pendingAcceptors.entries()) {
      if ((replaceWidgetId && v.widgetId === replaceWidgetId) || now - v.ts > 60_000) {
        pendingAcceptors.delete(k);
      }
    }
    while (pendingAcceptors.size > 64) {
      const oldest = pendingAcceptors.keys().next().value;
      if (oldest === undefined) break;
      pendingAcceptors.delete(oldest);
    }
  };

  const persistSidecarPlaybook = async (parsed, persistOpts = {}) => {
    const hasPlaybook = Boolean(
      parsed && typeof parsed === 'object' && (parsed.dyScene?.found || parsed.dyPatch?.found)
    );
    if (!hasPlaybook) {
      return {
        ok: true,
        hasPlaybook: false,
        modelOk: true,
        floorOk: true,
        diskOk: false,
        status: 'applied',
        reason: '',
        evidenceLevel: 'metadata-cache',
      };
    }
    if (hostRecord.destroyed) {
      return {
        ok: false,
        hasPlaybook: true,
        modelOk: true,
        floorOk: false,
        diskOk: false,
        status: 'stale',
        stale: true,
        reason: '宿主实例已销毁，无法写入平行楼层',
        evidenceLevel: 'none',
      };
    }

    const targetCtx = persistOpts?.ctx ?? parallelCtx.ctx ?? hostCaps.getStContext?.() ?? null;
    const targetChat = persistOpts?.chat ?? targetCtx?.chat ?? parallelCtx.chat ?? null;
    const targetChatId =
      persistOpts?.chatId !== undefined && String(persistOpts.chatId).trim() !== ''
        ? String(persistOpts.chatId).trim()
        : hostCaps.getActiveChatId && targetCtx
          ? hostCaps.getActiveChatId(targetCtx)
          : parallelCtx.chatId;
    const targetFloorIdx =
      Number.isInteger(persistOpts?.floorIdx) && persistOpts.floorIdx >= 0
        ? persistOpts.floorIdx
        : parallelCtx.floorIdx;
    const targetSwipeId = Number.isInteger(persistOpts?.swipeId)
      ? persistOpts.swipeId
      : targetChat?.[targetFloorIdx]?.swipe_id ?? parallelCtx.swipeId ?? 0;
    const channel = String(persistOpts?.channel || 'extra-api').trim() || 'extra-api';
    const turnToken = String(persistOpts?.pairedTurnToken || persistOpts?.turnToken || '').trim();

    const capturedTarget =
      persistOpts?.capturedTarget ||
      writeCoordinator.captureTarget({
        scopeType: 'message',
        ctx: targetCtx,
        chat: targetChat,
        chatId: targetChatId,
        floorIdx: targetFloorIdx,
        swipeId: targetSwipeId,
      });

    if (turnToken) {
      markTurnWhisperResultReceived(targetChatId, turnToken, {
        rawOutput: String(persistOpts?.rawOutput || ''),
        parsed,
        target: capturedTarget,
        chatId: targetChatId,
        floorIdx: targetFloorIdx,
        swipeId: targetSwipeId,
        channel,
      });
    }

    const isDaoyuan = Boolean(
      parallelCtx.activeOnDaoyuan || (targetCtx && isDaoyuanCardActive(targetCtx, parallelCtx.statData))
    );
    const floorOk =
      targetFloorIdx >= 0 &&
      (!Array.isArray(targetChat) || targetChat.length === 0 || isValidAssistantFloor(targetChat, targetFloorIdx));

    if (!isDaoyuan || !floorOk) {
      const reason = !isDaoyuan ? '当前非《道渊》角色卡作用域' : '未定位到可写入的助手楼层';
      return {
        ok: false,
        hasPlaybook: true,
        modelOk: true,
        floorOk: false,
        diskOk: false,
        status: !isDaoyuan ? 'blocked' : 'failed',
        reason,
        target: {
          hostId: capturedTarget.hostId,
          reqEpoch: capturedTarget.reqEpoch,
          scopeType: 'message',
          chatId: targetChatId,
          floorIdx: targetFloorIdx,
          swipeId: targetSwipeId,
        },
        evidenceLevel: 'none',
        recoveryReceipt: {
          rawOutput: String(persistOpts?.rawOutput || ''),
          parsed,
          chatId: targetChatId,
          floorIdx: targetFloorIdx,
          swipeId: targetSwipeId,
          channel,
          turnToken,
          capturedTarget,
        },
      };
    }

    let writeRes = null;
    try {
      writeRes = await ingestReplyXmlAndPatchForFloor(parsed, {
        ctx: targetCtx,
        chat: targetChat,
        chatId: targetChatId,
        floorIdx: targetFloorIdx,
        swipeId: targetSwipeId,
        channel,
        turnToken,
        pairedTurnToken: turnToken,
        capturedTarget,
      });
    } catch (err) {
      console.warn('[l2Requests] persistSidecarPlaybook failed:', err);
      writeRes = {
        ok: false,
        status: 'needs_review',
        needsReview: true,
        reason: String(err?.message || '写入平行楼层演剧/补丁异常'),
      };
    }

    const persistedOk = Boolean(writeRes?.ok);
    const diskOk = Boolean(writeRes?.status === 'persisted');
    const recoveryReceipt = persistedOk
      ? null
      : {
          rawOutput: String(persistOpts?.rawOutput || ''),
          parsed,
          chatId: targetChatId,
          floorIdx: targetFloorIdx,
          swipeId: targetSwipeId,
          channel,
          turnToken,
          capturedTarget,
          reason: writeRes?.reason || '平行楼层回填保存未确认',
        };

    return {
      ok: persistedOk,
      hasPlaybook: true,
      modelOk: true,
      floorOk: persistedOk,
      diskOk,
      status: writeRes?.status || (persistedOk ? 'applied' : 'failed'),
      reason: writeRes?.reason || (persistedOk ? '' : '平行楼层回填保存未确认'),
      needsReview: Boolean(writeRes?.needsReview || writeRes?.status === 'needs_review' || !persistedOk),
      stale: Boolean(writeRes?.stale || writeRes?.status === 'stale'),
      blocked: Boolean(writeRes?.blocked || writeRes?.status === 'blocked'),
      target: writeRes?.target || {
        hostId: capturedTarget.hostId,
        reqEpoch: capturedTarget.reqEpoch,
        scopeType: 'message',
        chatId: targetChatId,
        floorIdx: targetFloorIdx,
        swipeId: targetSwipeId,
      },
      evidenceLevel: writeRes?.evidenceLevel || (persistedOk ? 'host-readback' : 'none'),
      floorWriteResult: writeRes,
      recoveryReceipt,
    };
  };

  const retrySaveExtraSidecarPlaybook = async (receipt) => {
    if (hostRecord.destroyed) {
      return { ok: false, status: 'stale', modelOk: true, floorOk: false, diskOk: false, reason: '宿主适配器已销毁' };
    }
    if (!receipt || typeof receipt !== 'object' || !receipt.parsed) {
      return { ok: false, status: 'failed', modelOk: false, floorOk: false, diskOk: false, reason: '缺少可重试保存的副模型恢复凭据' };
    }
    const liveCtx = hostCaps.getStContext?.() ?? parallelCtx.ctx ?? null;
    const liveChatId =
      hostCaps.getActiveChatId && liveCtx
        ? hostCaps.getActiveChatId(liveCtx)
        : String(liveCtx?.chatId || liveCtx?.characterId || 'default').trim() || 'default';
    const origChatId = String(receipt.chatId || receipt.capturedTarget?.chatId || '').trim();
    const origFloorIdx = Number.isInteger(receipt.floorIdx)
      ? receipt.floorIdx
      : receipt.capturedTarget?.floorIdx;
    const origSwipeId = Number.isInteger(receipt.swipeId)
      ? receipt.swipeId
      : receipt.capturedTarget?.swipeId ?? 0;

    if (origChatId && liveChatId !== origChatId) {
      return {
        ok: false,
        status: 'stale',
        stale: true,
        modelOk: true,
        floorOk: false,
        diskOk: false,
        recoveryReceipt: receipt,
        reason: `当前聊天（${liveChatId}）与原恢复凭据所属聊天（${origChatId}）不一致，请切回原聊天后重试保存`,
      };
    }
    const liveChat = Array.isArray(liveCtx?.chat) ? liveCtx.chat : null;
    if (liveChat && (!Number.isInteger(origFloorIdx) || origFloorIdx < 0 || origFloorIdx >= liveChat.length)) {
      return {
        ok: false,
        status: 'stale',
        stale: true,
        modelOk: true,
        floorOk: false,
        diskOk: false,
        recoveryReceipt: receipt,
        reason: '原目标楼层已不存在，无法重试保存',
      };
    }
    const liveMsg = liveChat ? liveChat[origFloorIdx] : null;
    if (receipt.capturedTarget?.msgRef && liveMsg && liveMsg !== receipt.capturedTarget.msgRef) {
      return {
        ok: false,
        status: 'stale',
        stale: true,
        modelOk: true,
        floorOk: false,
        diskOk: false,
        recoveryReceipt: receipt,
        reason: '原目标楼层消息对象已变更，已拒绝跨消息写入',
      };
    }
    if (liveMsg && getActiveSwipeIdSafe(liveMsg) !== origSwipeId) {
      return {
        ok: false,
        status: 'stale',
        stale: true,
        modelOk: true,
        floorOk: false,
        diskOk: false,
        recoveryReceipt: receipt,
        reason: '原回复分支已切换，请切回原分支后再重试保存',
      };
    }
    const freshTarget = writeCoordinator.captureTarget({
      scopeType: 'message',
      ctx: liveCtx,
      chat: liveChat,
      chatId: origChatId || liveChatId,
      floorIdx: origFloorIdx,
      swipeId: origSwipeId,
      msgRef: receipt.capturedTarget?.msgRef || liveMsg || null,
    });
    return persistSidecarPlaybook(receipt.parsed, {
      ctx: liveCtx,
      chat: liveChat,
      chatId: origChatId || liveChatId,
      floorIdx: origFloorIdx,
      swipeId: origSwipeId,
      channel: receipt.channel || 'extra-api',
      turnToken: receipt.turnToken || '',
      rawOutput: receipt.rawOutput || '',
      capturedTarget: freshTarget,
    });
  };

  return {
    hostId: hostRecord.hostId,
    capture: captureL2Request,
    persistSidecarPlaybook,
    retrySaveExtraSidecarPlaybook,
    cache(parsed, cacheOpts = {}) {
      if (
        !cacheOpts?.deferPlaybook &&
        !hostRecord.destroyed &&
        parsed &&
        typeof parsed === 'object' &&
        (parsed.dyScene?.found || parsed.dyPatch?.found)
      ) {
        const targetCtx = cacheOpts?.ctx ?? parallelCtx.ctx ?? hostCaps.getStContext?.() ?? null;
        const targetChat = cacheOpts?.chat ?? targetCtx?.chat ?? parallelCtx.chat ?? null;
        const targetChatId =
          cacheOpts?.chatId !== undefined
            ? String(cacheOpts.chatId || 'default').trim() || 'default'
            : hostCaps.getActiveChatId && targetCtx
              ? hostCaps.getActiveChatId(targetCtx)
              : parallelCtx.chatId;
        const targetFloorIdx =
          Number.isInteger(cacheOpts?.floorIdx) && cacheOpts.floorIdx >= 0
            ? cacheOpts.floorIdx
            : parallelCtx.floorIdx;
        const targetSwipeId = Number.isInteger(cacheOpts?.swipeId)
          ? cacheOpts.swipeId
          : targetChat?.[targetFloorIdx]?.swipe_id ?? parallelCtx.swipeId ?? 0;
        const isDaoyuan = Boolean(
          parallelCtx.activeOnDaoyuan || (targetCtx && isDaoyuanCardActive(targetCtx, parallelCtx.statData))
        );
        const floorOk =
          targetFloorIdx >= 0 &&
          (!Array.isArray(targetChat) || targetChat.length === 0 || isValidAssistantFloor(targetChat, targetFloorIdx));
        if (isDaoyuan && floorOk) {
          void ingestReplyXmlAndPatchForFloor(parsed, {
            ctx: targetCtx,
            chat: targetChat,
            chatId: targetChatId,
            floorIdx: targetFloorIdx,
            swipeId: targetSwipeId,
            channel: 'extra-api',
          }).catch((err) => {
            console.warn('[l2Requests] extra-api parallel floor persist failed:', err);
          });
        }
      }
      return cacheableSidecar(parsed);
    },
    getParallelFloorState() {
      return parallelCtx.lastParallelFloorState;
    },
    isNeedsReviewBypassed(widgetId, opts = {}) {
      return isLingxiNeedsReviewBypassed(widgetId, opts);
    },
    restoreCache(copy, source) {
      // The host's JSON clone returns the original on failure. Never edit it
      // or let a private report re-enter the generic cache through that path.
      if (copy === source) return false;
      const safe = cacheableSidecar(copy);
      for (const key of ['在场', ...replyBags]) {
        if (Object.hasOwn(safe, key)) copy[key] = safe[key];
      }
      return true;
    },
    hasInitialPlaceholder(chat, floor) {
      // A read-only display fallback must not redirect an MVU write.
      for (let i = chat.length - 1; i > Math.max(0, floor); i--) {
        const msg = chat[i];
        const raw = msg?.variables?.[msg.swipe_id ?? 0]?.stat_data;
        if (raw && isMvuInitialPlaceholder(chat, i, raw)) return true;
      }
      return false;
    },
    requireAttempt(snap, cleanWidgetId, record) {
      setPendingImmediateRequest(hostRecord.hostId, cleanWidgetId, '');
      prunePendingAcceptors(cleanWidgetId);
      if (hostRecord.destroyed) return '';
      const explicitReq = String(record?.requestId || record?.id || '').trim();
      const check = validateImmediateAttemptForHost({
        snap,
        widgetId: cleanWidgetId,
        requestId: explicitReq,
        hostId: hostRecord.hostId,
      });
      if (!check.ok || !check.requestId) return '';
      const acceptor = captureL2Request(snap, cleanWidgetId, check.requestId);
      pendingAcceptors.set(check.requestId, { fn: acceptor, widgetId: cleanWidgetId, ts: Date.now() });
      setPendingImmediateRequest(hostRecord.hostId, cleanWidgetId, check.requestId);
      return check.requestId;
    },
    accept(requestId, snap, parsed) {
      const cleanReq = String(requestId || '').trim();
      if (hostRecord.destroyed || !cleanReq) return false;
      const entry = pendingAcceptors.get(cleanReq);
      pendingAcceptors.delete(cleanReq);
      if (typeof entry?.fn !== 'function') return false;
      return entry.fn(snap, parsed);
    },
    destroy() {
      pendingAcceptors.clear();
      ingestedReplyPromises.clear();
      writeCoordinator.markDestroyed();
      if (parallelCtx.chatId) clearInFlightLingxiWhisper(parallelCtx.chatId);
      parallelCtx.lastParallelFloorState = null;
      destroyHostAdapterCapabilities(hostRecord);
      invalidateHostAdapterActions(hostRecord.hostId);
    },
    prepareRollback(ctx, cleanMeta, activeChatId) {
      if (hostRecord.destroyed || ['browse-history','view-history'].includes(cleanMeta.reason)) return false;
      ingestedReplyPromises.clear();
      writeCoordinator.invalidateTargetEpoch();
      invalidateImmediateLingxiTokens(activeChatId);
      clearInFlightLingxiWhisper(activeChatId);
      const pos = resolveHostFloorPositionLocal(ctx, cleanMeta, activeChatId);
      if (!pos.ok) return false;
      cleanMeta.messageId = pos.floorIndex;
      const persistedRes = rollbackPersistedWidgetsInChatLocal(ctx, {
        chatId: activeChatId,
        targetFloor: pos.floorIndex,
        swipeId: cleanMeta.swipeId ?? 0,
        latestHostFloor: pos.latestHostFloor,
        reason: cleanMeta.reason || 'delete',
      });
      if (persistedRes.outOfWindow || persistedRes.readonly) return false;
      return true;
    },
    attach(stat, fate, opts = {}) {
      if (hostRecord.destroyed) return visibleFateSummary(stat, fate);
      const ctx = opts.ctx ?? hostCaps.getStContext?.() ?? null;
      const chatId =
        opts.chatId !== undefined
          ? String(opts.chatId || 'default').trim() || 'default'
          : hostCaps.getActiveChatId && ctx
            ? hostCaps.getActiveChatId(ctx)
            : String(ctx?.chatId || ctx?.characterId || 'default');
      const chat = opts.chat ?? ctx?.chat;
      const { activeOnDaoyuan, settings, hostStreaming, sidecarFloorIdx, sidecarData } = opts;
      const floor = sidecarFloorIdx >= 0 ? sidecarFloorIdx : 'latest';
      const latestChatIdx = Array.isArray(chat) && chat.length > 0 ? chat.length - 1 : -1;
      const latestAssistantFloorIdx = findLatestAssistantFloorIdx(chat);
      const tailIsAssistantReply = latestChatIdx >= 0 && isValidAssistantFloor(chat, latestChatIdx);
      const resolvedFloorIdx =
        Number.isInteger(sidecarFloorIdx) &&
        sidecarFloorIdx >= 0 &&
        (!Array.isArray(chat) ||
          chat.length === 0 ||
          isValidAssistantFloor(chat, sidecarFloorIdx) ||
          isOpeningStatFloorZero(chat, sidecarFloorIdx, opts.swipeId))
          ? sidecarFloorIdx
          : latestAssistantFloorIdx >= 0
            ? latestAssistantFloorIdx
            : isOpeningStatFloorZero(chat, 0, opts.swipeId)
              ? 0
              : -1;
      const targetMsgIdx = resolvedFloorIdx >= 0 ? resolvedFloorIdx : floor;
      const swipe =
        Number.isInteger(opts.swipeId)
          ? opts.swipeId
          : Number.isInteger(chat?.[targetMsgIdx]?.swipe_id)
            ? chat[targetMsgIdx].swipe_id
            : 0;
      const attachedMsgRef =
        Array.isArray(chat) && resolvedFloorIdx >= 0 && resolvedFloorIdx < chat.length
          ? chat[resolvedFloorIdx]
          : null;
      const observedEpoch = writeCoordinator.observeLiveTarget({
        chatId,
        chatRef: Array.isArray(chat) ? chat : null,
        floorIdx: resolvedFloorIdx >= 0 ? resolvedFloorIdx : null,
        swipeId: swipe,
        msgRef: attachedMsgRef,
      });

      // The generic extra-API merge unions historical names and omits
      // per-floor provenance. Never interpret that union as a scan grant.
      const needsRoster = activeOnDaoyuan && sidecarFloorIdx >= 0 && getL2Widget('daoqu-yudie')?.enabled;
      const base = needsRoster && !sidecarData?.currentFloorNames
        ? hostCaps.readAggregatedSidecarFromChat?.(ctx, sidecarFloorIdx) : sidecarData;
      let roster = base?.scanFloorNames;
      if (needsRoster && hostCaps.readCachedExtraSidecar) {
        const oldest = Math.max(0, sidecarFloorIdx - 60, (base?.scanRosterFloor ?? -1) + 1);
        for (let i = sidecarFloorIdx; i >= oldest; i--) {
          if (!chat?.[i] || chat[i].is_user || chat[i].is_system) continue;
          const cached = hostCaps.readCachedExtraSidecar(ctx,i)?.在场;
          const extra = Object.keys(cached || {}).filter(name => cached[name] && typeof cached[name] === 'object');
          if (extra.length) { roster = extra; break; }
        }
      }
      session.attach(stat, {
        isDaoyuan: activeOnDaoyuan && settings?.enabled !== false,
        chatId,
        floor,
        nextFloor: chat?.length,
        swipe,
        awaitingScene: hostStreaming === true && !sidecarData?.latestFloorHasSidecar,
        scanInScene: roster ? new Set(roster) : undefined,
        // A parser cache from an edited message can still feed the HUD,
        // but does not grant W03 access without live presence evidence.
        scanRosterChecked: !!hostCaps.readAggregatedSidecarFromChat,
        inScene: Object.fromEntries(
          (sidecarData?.currentFloorNames ?? sidecarData?.latestFloorNames ?? []).map((name) => [name, true])
        ),
      });
      const info = snapshotAccess(sourceStat(stat));
      bindStatDataToHost(stat, hostRecord, {
        ctx,
        chatId,
        floor,
        swipe,
        sessionId: info?.sessionId || '',
      });

      const isDaoyuanEnabled = Boolean(activeOnDaoyuan && settings?.enabled !== false);
      parallelCtx.ctx = ctx;
      parallelCtx.chat = chat;
      parallelCtx.chatId = chatId;
      parallelCtx.floorIdx = resolvedFloorIdx;
      parallelCtx.swipeId = swipe;
      parallelCtx.msgRef = attachedMsgRef;
      parallelCtx.epoch = observedEpoch;
      parallelCtx.statData = stat;
      parallelCtx.activeOnDaoyuan = isDaoyuanEnabled;

      const visibleFate = visibleFateSummary(stat, fate);
      if (!isDaoyuanEnabled) {
        parallelCtx.lastParallelFloorState = null;
        bindParallelFloorStateToStat(stat, null);
        const origStat = sourceStat(stat);
        if (origStat && origStat !== stat) bindParallelFloorStateToStat(origStat, null);
        return visibleFate;
      }

      const io = buildParallelIo(ctx, chat, resolvedFloorIdx, swipe);
      const parallelRead = readParallelFloorState({
        chat,
        floorIdx: resolvedFloorIdx,
        swipeId: swipe,
        getFloorVars: io.getFloorVars,
        chatMetadata: ctx?.chatMetadata,
        statData: stat,
      });

      const alignSwipeBag = async () => {
        if (resolvedFloorIdx < 0) {
          return { ok: false, status: 'failed', reason: 'invalid-floor-idx', lingxi: parallelRead.lingxi };
        }
        const alignTarget = writeCoordinator.captureTarget({
          scopeType: 'message',
          ctx,
          chat,
          chatId,
          floorIdx: resolvedFloorIdx,
          swipeId: swipe,
          msgRef: attachedMsgRef,
          reqEpoch: observedEpoch,
        });
        const runWithFallbackWait =
          !usesExternalCoordinator &&
          (typeof hostCaps.waitForMvuIdle === 'function' || typeof hostCaps.isMvuBusy === 'function');

        let res;
        if (runWithFallbackWait) {
          res = await writeCoordinator.executeCoordinatedWrite({
            target: alignTarget,
            customExternalWait: (budgetState) => io.waitForMvuIdle(budgetState),
            performLocked: ({ verifyTarget, targetSummary }) =>
              writeParallelFloorStateSerialized({
                chatId,
                floorIdx: resolvedFloorIdx,
                swipeId: swipe,
                updateVariablesWith: io.updateVariablesWith,
                getVariables: io.getVariables,
                readIndependentVariables: io.readIndependentVariables,
                verifyTarget,
                target: targetSummary,
                updater: ({ lingxi: curL, hasExistingLingxi }) => {
                  const baseL = hasExistingLingxi ? curL : parallelRead.lingxi;
                  return { lingxi: parallelRead.swipeDivergence.alignState(baseL) };
                },
              }),
          });
        } else {
          res = await writeParallelFloorStateSerialized({
            chatId,
            floorIdx: resolvedFloorIdx,
            swipeId: swipe,
            updateVariablesWith: io.updateVariablesWith,
            getVariables: io.getVariables,
            readIndependentVariables: io.readIndependentVariables,
            coordinator: writeCoordinator,
            target: alignTarget,
            updater: ({ lingxi: curL, hasExistingLingxi }) => {
              const baseL = hasExistingLingxi ? curL : parallelRead.lingxi;
              return { lingxi: parallelRead.swipeDivergence.alignState(baseL) };
            },
          });
        }
        const stillMatches =
          !hostRecord.destroyed &&
          res?.ok &&
          parallelCtx.lastParallelFloorState &&
          parallelCtx.chatId === chatId &&
          parallelCtx.floorIdx === resolvedFloorIdx &&
          parallelCtx.swipeId === swipe &&
          parallelCtx.msgRef === attachedMsgRef &&
          parallelCtx.epoch === observedEpoch &&
          writeCoordinator.verifyTarget(alignTarget, 'align-backfill').ok;

        if (stillMatches) {
          parallelCtx.lastParallelFloorState.lingxi = res.lingxi;
          parallelCtx.lastParallelFloorState.swipeDivergence = {
            diverged: false,
            mismatchedSlots: [],
            alignState: (lx) => conformLingxiState(lx),
          };
        }
        return { ...res, bypassedNeedsReview: true };
      };

      const parallelFloorState = {
        chatId,
        floorIdx: resolvedFloorIdx,
        swipeId: swipe,
        lingxi: parallelRead.lingxi,
        qiyun: parallelRead.qiyun,
        sourceFloorIdx: parallelRead.sourceFloorIdx,
        lingxiSourceFloorIdx: parallelRead.lingxiSourceFloorIdx,
        qiyunSourceFloorIdx: parallelRead.qiyunSourceFloorIdx,
        inheritedFromLegacy: parallelRead.inheritedFromLegacy,
        swipeDivergence: parallelRead.swipeDivergence,
        bypassNeedsReview: true,
        hasFloorVariableCapability: () => {
          if (typeof hostCaps.updateVariablesWith === 'function') return true;
          try {
            const th = typeof hostCaps.getTavernHelper === 'function' ? hostCaps.getTavernHelper() : null;
            return typeof th?.updateVariablesWith === 'function';
          } catch (err) {
            console.warn('[l2Requests] hasFloorVariableCapability probe warning:', err);
            return false;
          }
        },
        isNeedsReviewBypassed: (widgetId = 'tianming-zaohua-tai', checkOpts = {}) =>
          isLingxiNeedsReviewBypassed(widgetId, checkOpts),
        alignSwipeBag,
        queueLingxiWhisper: (text, meta = {}) => queueLingxiWhisper(chatId, text, meta),
        peekLingxiWhisper: () => peekLingxiWhisper(chatId),
        peekInFlightLingxiWhisper: () => peekInFlightLingxiWhisper(chatId),
        restoreInFlightLingxiWhisper: () => restoreInFlightLingxiWhisper(chatId),
        consumeLingxiWhisper: () => consumeLingxiWhisper(chatId),
        clearLingxiWhisper: () => clearLingxiWhisper(chatId),
        ingestReplyXmlAndPatch: (rawOrParsed, ingestOpts = {}) =>
          ingestReplyXmlAndPatchForFloor(rawOrParsed, {
            ctx,
            chat,
            chatId,
            floorIdx: resolvedFloorIdx,
            swipeId: swipe,
            statData: stat,
            ...ingestOpts,
          }),
      };

      parallelCtx.lastParallelFloorState = parallelFloorState;
      bindParallelFloorStateToStat(stat, parallelFloorState);
      const origStat = sourceStat(stat);
      if (origStat && origStat !== stat) {
        bindParallelFloorStateToStat(origStat, parallelFloorState);
      }

      // Auto-persist current floor's main-chat `<dy_scene>` / `<dy_patch>` strictly on the latest AI reply tail
      const canAutoScanMainChatFloor =
        hostStreaming !== true &&
        resolvedFloorIdx >= 0 &&
        (!Array.isArray(chat) || chat.length === 0 || (tailIsAssistantReply && resolvedFloorIdx === latestChatIdx));
      if (canAutoScanMainChatFloor) {
        const targetFloorMsg = Array.isArray(chat) && resolvedFloorIdx >= 0 ? chat[resolvedFloorIdx] : null;
        const swipeTextDiffersFromMes = Boolean(
          targetFloorMsg &&
            Array.isArray(targetFloorMsg.swipes) &&
            Number.isInteger(swipe) &&
            typeof targetFloorMsg.swipes[swipe] === 'string' &&
            targetFloorMsg.swipes[swipe] !== targetFloorMsg.mes
        );
        const floorScene = swipeTextDiffersFromMes ? null : (sidecarData?.latestFloorDyScene || null);
        const floorPatch = swipeTextDiffersFromMes ? null : (sidecarData?.latestFloorDyPatch || null);
        let payloadToIngest = null;
        let autoIngestId = '';
        if (floorScene?.found || floorPatch?.found) {
          payloadToIngest = { dyScene: floorScene, dyPatch: floorPatch };
          autoIngestId = buildIngestId({
            channel: 'main-chat',
            floorIdx: resolvedFloorIdx,
            swipeId: swipe,
            dyScene: payloadToIngest.dyScene,
            dyPatch: payloadToIngest.dyPatch,
            userWhisper: '',
          });
        } else {
          const rawFloorText = resolveFloorText(chat, resolvedFloorIdx, swipe);
          const textLen = rawFloorText.length;
          const cachedScan = targetFloorMsg && typeof targetFloorMsg === 'object'
            ? autoScanFloorCache.get(targetFloorMsg)
            : null;
          if (cachedScan && cachedScan.swipeId === swipe && cachedScan.textLen === textLen) {
            payloadToIngest = cachedScan.hasTags ? cachedScan.payload : null;
            autoIngestId = cachedScan.autoIngestId;
          } else {
            let hasTags = false;
            if (rawFloorText && /<dy_(?:scene|patch)\b/i.test(rawFloorText)) {
              const parsedFloor = parsePlaybookSidecarFromText(rawFloorText);
              if (parsedFloor.found) {
                hasTags = true;
                payloadToIngest = { dyScene: parsedFloor.dyScene, dyPatch: parsedFloor.dyPatch };
                autoIngestId = buildIngestId({
                  channel: 'main-chat',
                  floorIdx: resolvedFloorIdx,
                  swipeId: swipe,
                  dyScene: payloadToIngest.dyScene,
                  dyPatch: payloadToIngest.dyPatch,
                  userWhisper: '',
                });
              }
            }
            if (targetFloorMsg && typeof targetFloorMsg === 'object') {
              autoScanFloorCache.set(targetFloorMsg, {
                swipeId: swipe,
                textLen,
                hasTags,
                payload: payloadToIngest,
                autoIngestId,
              });
            }
          }
        }
        if (payloadToIngest) {
          const floorAppliedIds = parallelRead.lingxi?.floorScene?.appliedIngestIds;
          const alreadyPersistedOnFloor = Boolean(
            parallelRead.lingxiSourceFloorIdx === resolvedFloorIdx &&
              Array.isArray(floorAppliedIds) &&
              ((autoIngestId && floorAppliedIds.includes(autoIngestId)) ||
                hasMainChatSettledForFloorSwipe(floorAppliedIds, resolvedFloorIdx, swipe))
          );
          if (!alreadyPersistedOnFloor) {
            void ingestReplyXmlAndPatchForFloor(payloadToIngest, {
              ctx,
              chat,
              chatId,
              floorIdx: resolvedFloorIdx,
              swipeId: swipe,
              statData: stat,
              channel: 'main-chat',
              autoScan: true,
            }).catch((err) => {
              console.warn('[l2Requests] main-chat parallel floor persist failed:', err);
            });
          }
        }
      }

      if (visibleFate && typeof visibleFate === 'object') {
        return { ...visibleFate, parallelFloorState };
      }
      return { parallelFloorState };
    },
  };
}
