/**
 * Char & User Universal L2 Dynamic Widget Registry & Isomorphic Bridge (`l2WidgetRegistry.js`)
 * for 《道渊 5.5》 SillyTavern Native Extension & AIS Workshop Isomorphic Sandbox.
 *
 * Standard Single-File ES Module L2Widget Contract (`export default { ... }`):
 *   - id: string (required, unique kebab-case e.g. 'alchemy-furnace')
 *   - version?: string (default '1.0.0')
 *   - title: string (required, display label on L2 micro-tab)
 *   - icon?: string (default '◈')
 *   - side: 'user' | 'char' | 'both' (required)
 *   - matchFortunes?: string[] (active & non-suppressed fortune names; supports bidirectional '真·' equivalence; empty = always unlocked)
 *   - matchMode?: 'any' | 'all' (default 'any'; 'all' requires every fortune in matchFortunes to be active & non-suppressed)
 *   - canShow?: (ctx: { side: 'char' | 'user' | 'prompt', charName: string, charData: any, charItem: any, isSpiritPet: boolean, statData: any, activeFortunes: string[], isFortuneActive: (name: string) => boolean }) => boolean
 *   - enabled?: boolean (default true; disabled widgets never unlock or supersede built-in panels)
 *   - supersedeBuiltin?: boolean (default true; set false to keep built-in panels alongside this widget)
 *   - foldUserHeaderBlocks?: boolean (when true on User L2, folds astrolabe/dao-body/filter/qy-list via Keep-Alive)
 *   - css?: string (deduplicated injection inside Shadow DOM <style>)
 *   - getBadge?: (bridge) => string | number | boolean | null
 *   - mount: (rootEl, bridge, ctx) => void | (() => void)
 *   - update?: (rootEl, bridge, ctx) => void
 *   - unmount?: (rootEl, ctx) => void
 *   - sidecarSpec?: {
 *       buildPromptHint?: (bridge) => string,
 *       onIngestSidecar?: (payload, meta, bridge) => void,
 *       onRollbackFloor?: (meta, bridge) => void,
 *       promptSpec?: WidgetPromptSpec,
 *     }
 *   - promptSpec?: {
 *       template?: string, // alias: content
 *       content?: string,
 *       role?: 'system' | 'user',
 *       triggerMode?: 'on_demand' | 'when_unlocked', // alias: trigger
 *       injectMode?: 'protocol_merge' | 'standalone_depth',
 *       scope?: 'chat' | 'extra' | 'both',
 *       depth?: number,
 *       schemaHint?: string | object, // alias: schema
 *       buildContext?: (bridge) => string,
 *       enabled?: boolean,
 *     }
 *
 * Zero npm/Node dependencies — 100% browser ES Module & Node `tsx --test` isomorphic.
 */

import {
  getCanonicalTrueCounterpart,
  lookupCanonical749Fortune,
  stripTrueFortunePrefix as stripCanonicalTruePrefix,
} from './canonicalFortuneCatalog.js';
import {
  lookupFortuneUiEntry as lookupRawFortuneUiEntry,
} from './fortuneUiRegistry.js';
import {
  prepareGrantRewardsExecution,
  readFortuneEnhanceLevel,
} from '../core/fateProgressionEngine.js';
import { NON_VWD_ARRAY_KEYS, safeVal } from '../core/vwd.js';
import { activeSubFortunes, checkFortuneAction } from './l2Access.js';
import { lingxiLocalBridge, lingxiOutbox, restoreLingxiMessage, recordLingxiEcho } from './lingxiLocal.js';
import { namedRoutes, readHeldFortunes, widgetGroup } from './fortuneRoutes.js';
import { eligibleTargets, fortuneContext, snapshotAccess } from './fortuneSession.js';
import { sourceStat } from './fortuneView.js';
import { hudBadgeSource, hudReadDeps } from './hudReadView.js';
import {
  accessToken, liveWidgetAccess, matchesChat, restrictedWidget, sameAccess, targetOptions,
} from './l2WidgetAccess.js';
import { listOnly, matchesActionTargets, rollbackStatePatch, scopedStatePatch, scopeWidgetState } from './l2ScopedState.js';
import {
  affectedScanTargets, authorizedRoster, isDaoqu, isEmptyAssistantReply, matchedReports, mergeReports, prepareScanPlan, reportsMatch,
  scanCandidate, scanMembers, scanPromptView, scanSubject, stageReports,
} from './daoquScan.js';
import { bindBridgeAccess, compatibleTakeover, coveredBy, releaseCoverage, trackWidgetCoverage } from './l2Coverage.js';
import {
  awaitCapturedHostSave,
  getHostByStatData,
  getHostContextForStore,
  getHostPartitionId,
  isHostDestroyedForStore,
  readRealStWidgetBucketFromDisk,
  resolveHostRecord,
  runWithHostSaveCapture,
  runWithoutDebouncedSave,
  adoptVerifiedWidgetBucket,
  sessionKeyOf,
} from './l2HostStoreCoordinator.js';
import {
  executeLegacyArchiveChoice,
  getBranchWriteTarget,
  inspectRawMetadataHealth,
  isBranchManagedWidget,
  recordLightCoreGovernanceOnWrite,
  resolveBranchWidgetState,
  shouldBlockUnconfirmedLegacyHydration,
  syncWidgetSnapshotToParallelFloor,
} from './l2BranchStateCoordinator.js';
import { warnOnce } from '../core/runtimeGuards.js';

// ---------------------------------------------------------------------------
// Lightweight Self-Contained Runtime Primitives (Stage 4 — zero obsolete 1C imports)
// ---------------------------------------------------------------------------

export const ACTION_STATUSES = Object.freeze({
  DRAFT: 'draft',
  QUEUED: 'queued',
  SENDING: 'sending',
  RETRYABLE: 'retryable',
  SETTLING: 'settling',
  NEEDS_REVIEW: 'needs_review',
  SETTLED: 'settled',
  INVALIDATED: 'invalidated',
});

const ACTIVE_QUEUE_STATUSES = new Set([
  ACTION_STATUSES.QUEUED,
  ACTION_STATUSES.SENDING,
  ACTION_STATUSES.RETRYABLE,
  ACTION_STATUSES.SETTLING,
  ACTION_STATUSES.NEEDS_REVIEW,
]);
const SENDABLE_STATUSES = new Set([ACTION_STATUSES.QUEUED, ACTION_STATUSES.RETRYABLE]);
const TERMINAL_STATUSES = new Set([ACTION_STATUSES.SETTLED, ACTION_STATUSES.INVALIDATED]);
const MAX_ACTIONS_PER_QUEUE = 20;
const MAX_RECEIPTS_PER_QUEUE = 120;
const SUPPORTED_V2_VERSION = 2;
const ROLLBACK_WINDOW_FLOORS = 16;
const REPLY_BAG_PRIORITY = ['l2Widgets', 'userSystems', 'ext_panels'];
const FORBIDDEN_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const FORBIDDEN_FORTUNE_PRIVATE_KEYS = new Set([
  'widgetId', 'panelId', 'requestId', 'actionId', 'catalogId', 'codex', '图鉴', 'ledger', 'actionLedger',
]);
const REGULAR_BOUNDED_VITALS = new Set(['生命', '灵力', '精血', '修为', '神识', '道心']);

function _cleanStr(val, fallback = '') {
  if (val === undefined || val === null) return fallback;
  const s = String(val).trim();
  return s || fallback;
}

function _cloneSafe(value) {
  if (value === null || value === undefined || typeof value !== 'object') return value;
  return JSON.parse(JSON.stringify(value));
}

function _stableJson(value) {
  if (value === null || value === undefined) return 'null';
  if (typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(_stableJson).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${_stableJson(value[k])}`).join(',')}}`;
}

// Zero global rollback freeze lockout
function isWidgetRollbackFrozen() {
  return false;
}
function clearWidgetRollbackFrozen() {}

// Transient in-memory request/draft queue engine
function ledgerQueueKey(chatId, widgetId) {
  return JSON.stringify([_cleanStr(chatId, 'default'), _cleanStr(widgetId)]);
}

function ledgerDraftKey(chatId, widgetId, side = 'user', targetRef = '', scopeKey = '') {
  const cleanScope = _cleanStr(scopeKey);
  return cleanScope
    ? JSON.stringify([_cleanStr(chatId, 'default'), _cleanStr(widgetId), _cleanStr(side, 'user'), _cleanStr(targetRef), cleanScope])
    : JSON.stringify([_cleanStr(chatId, 'default'), _cleanStr(widgetId), _cleanStr(side, 'user'), _cleanStr(targetRef)]);
}

function canonicalIntentKey(spec = {}) {
  const sourceIds = Array.isArray(spec.sourceIds)
    ? [...new Set(spec.sourceIds.map((s) => _cleanStr(s)).filter(Boolean))].sort()
    : [];
  const input = spec.input !== undefined ? spec.input : spec.payload ?? null;
  return _stableJson({
    chatId: _cleanStr(spec.chatId, 'default'),
    widgetId: _cleanStr(spec.widgetId),
    targetRef: _cleanStr(spec.targetRef),
    feature: _cleanStr(spec.feature),
    kind: _cleanStr(spec.kind),
    sourceIds,
    input,
  });
}

function createLedgerState() {
  return {
    queues: {},
    drafts: {},
    actionsById: {},
    attemptsById: {},
    receiptsByActionId: {},
    receiptOrder: {},
    seq: { action: 0, request: 0, revision: 0 },
  };
}

function _withActionUpdated(state, action, patch) {
  const nextRev = state.seq.revision + 1;
  const updated = { ...action, ...patch, revision: nextRev, updatedAt: Date.now() };
  const qk = ledgerQueueKey(updated.chatId, updated.widgetId);
  const prevIds = Array.isArray(state.queues[qk]) ? state.queues[qk] : [];
  const nextIds = ACTIVE_QUEUE_STATUSES.has(updated.status)
    ? (prevIds.includes(updated.actionId) ? prevIds : [...prevIds, updated.actionId])
    : prevIds.filter((id) => id !== updated.actionId);
  const nextQueues = { ...state.queues };
  if (nextIds.length > 0) nextQueues[qk] = nextIds;
  else delete nextQueues[qk];
  return {
    state: {
      ...state,
      queues: nextQueues,
      actionsById: { ...state.actionsById, [updated.actionId]: updated },
      seq: { ...state.seq, revision: nextRev },
    },
    action: updated,
  };
}

function setLedgerDraft(state, spec = {}) {
  const chatId = _cleanStr(spec.chatId, 'default');
  const widgetId = _cleanStr(spec.widgetId);
  if (!widgetId) return { ok: false, state, reason: '缺少组件标识' };
  const side = _cleanStr(spec.side, 'user');
  const targetRef = _cleanStr(spec.targetRef);
  const scopeKey = _cleanStr(spec.scopeKey);
  const dk = ledgerDraftKey(chatId, widgetId, side, targetRef, scopeKey);
  const draft = {
    draftId: dk,
    status: ACTION_STATUSES.DRAFT,
    chatId,
    widgetId,
    side,
    targetRef,
    scopeKey,
    targetName: _cleanStr(spec.targetName),
    feature: _cleanStr(spec.feature),
    sourceIds: Array.isArray(spec.sourceIds) ? spec.sourceIds.map((s) => _cleanStr(s)).filter(Boolean) : [],
    kind: _cleanStr(spec.kind),
    input: spec.input !== undefined ? _cloneSafe(spec.input) : null,
    preview: {
      conditions: Array.isArray(spec.preview?.conditions) ? spec.preview.conditions.map(String) : [],
      cost: spec.preview?.cost !== undefined ? String(spec.preview.cost) : '',
      scope: spec.preview?.scope !== undefined ? String(spec.preview.scope) : '',
      effects: Array.isArray(spec.preview?.effects) ? spec.preview.effects.map(String) : [],
    },
    updatedAt: Date.now(),
  };
  return { ok: true, draft: _cloneSafe(draft), state: { ...state, drafts: { ...state.drafts, [dk]: draft } } };
}

function getLedgerDraft(state, { chatId = 'default', widgetId = '', side = 'user', targetRef = '', scopeKey = '' } = {}) {
  const hit = state?.drafts?.[ledgerDraftKey(chatId, widgetId, side, targetRef, scopeKey)];
  return hit ? _cloneSafe(hit) : null;
}

function discardLedgerDraft(state, { chatId = 'default', widgetId = '', side = 'user', targetRef = '', scopeKey = '' } = {}) {
  const dk = ledgerDraftKey(chatId, widgetId, side, targetRef, scopeKey);
  if (!state?.drafts || !Object.hasOwn(state.drafts, dk)) return { ok: true, existed: false, state };
  const nextDrafts = { ...state.drafts };
  delete nextDrafts[dk];
  return { ok: true, existed: true, state: { ...state, drafts: nextDrafts } };
}

function discardDraftsMatching(state, predicate) {
  if (!state?.drafts || typeof predicate !== 'function') return { state, discardedCount: 0 };
  let discardedCount = 0;
  const nextDrafts = {};
  for (const [k, draft] of Object.entries(state.drafts)) {
    if (predicate(draft)) discardedCount += 1;
    else nextDrafts[k] = draft;
  }
  return discardedCount ? { state: { ...state, drafts: nextDrafts }, discardedCount } : { state, discardedCount: 0 };
}

function getActiveQueue(state, chatId, widgetId) {
  const ids = state?.queues?.[ledgerQueueKey(chatId, widgetId)] || [];
  return ids.map((id) => state.actionsById[id]).filter((a) => a && ACTIVE_QUEUE_STATUSES.has(a.status)).map(_cloneSafe);
}

function getAllActiveActionsForWidget(state, widgetId, chatId = null) {
  const cleanWid = _cleanStr(widgetId);
  if (!cleanWid || !state?.queues) return [];
  if (chatId !== null && chatId !== undefined) return getActiveQueue(state, chatId, cleanWid);
  const out = [];
  for (const [qk, ids] of Object.entries(state.queues)) {
    if (JSON.parse(qk)[1] !== cleanWid) continue;
    for (const id of ids) {
      const action = state.actionsById[id];
      if (action && ACTIVE_QUEUE_STATUSES.has(action.status)) out.push(_cloneSafe(action));
    }
  }
  return out;
}

function getActionById(state, actionId) {
  const hit = state?.actionsById?.[_cleanStr(actionId)];
  return hit ? _cloneSafe(hit) : null;
}

function getAttemptById(state, requestId) {
  const hit = state?.attemptsById?.[_cleanStr(requestId)];
  return hit ? _cloneSafe(hit) : null;
}

function getReceiptByActionId(state, actionId) {
  const hit = state?.receiptsByActionId?.[_cleanStr(actionId)];
  return hit ? _cloneSafe(hit) : null;
}

function listReceipts(state, chatId, widgetId) {
  const ids = state?.receiptOrder?.[ledgerQueueKey(chatId, widgetId)] || [];
  return ids.map((id) => state.receiptsByActionId[id]).filter(Boolean).map(_cloneSafe);
}

function enqueueLedgerAction(state, spec = {}) {
  const chatId = _cleanStr(spec.chatId, 'default');
  const widgetId = _cleanStr(spec.widgetId);
  if (!widgetId) return { ok: false, state, reason: '缺少组件标识' };
  const qk = ledgerQueueKey(chatId, widgetId);
  const scopeKey = _cleanStr(spec.scopeKey);
  const existingIds = Array.isArray(state.queues[qk]) ? state.queues[qk] : [];
  const activeCount = existingIds.filter((id) => {
    const a = state.actionsById[id];
    return a && ACTIVE_QUEUE_STATUSES.has(a.status) && (!scopeKey || !a.scopeKey || a.scopeKey === scopeKey);
  }).length;
  if (activeCount >= MAX_ACTIONS_PER_QUEUE) {
    return { ok: false, overflow: true, limit: MAX_ACTIONS_PER_QUEUE, count: activeCount, reason: '待办已满，请先处理已有操作', state };
  }
  const nextActionSeq = state.seq.action + 1;
  const nextRevision = state.seq.revision + 1;
  const now = Date.now();
  const actionId = _cleanStr(spec.actionId) || `act_${now}_${nextActionSeq.toString(36)}`;
  if (state.actionsById[actionId]) return { ok: false, duplicateId: true, reason: '动作编号冲突', state };
  const side = _cleanStr(spec.side, 'user');
  const targetRef = _cleanStr(spec.targetRef);
  const sourceIds = Array.isArray(spec.sourceIds) ? [...new Set(spec.sourceIds.map((s) => _cleanStr(s)).filter(Boolean))] : [];
  const rawRecord = spec.record && typeof spec.record === 'object' ? _cloneSafe(spec.record) : {};
  const action = {
    actionId, id: actionId, widgetId, chatId, scopeKey,
    messageId: _cleanStr(spec.messageId, 'latest'),
    swipeId: _cleanStr(spec.swipeId, '0'),
    side, targetRef,
    targetName: _cleanStr(spec.targetName),
    feature: _cleanStr(spec.feature || rawRecord.feature),
    sourceIds,
    kind: _cleanStr(spec.kind || rawRecord.kind),
    input: spec.input !== undefined ? _cloneSafe(spec.input) : rawRecord.input !== undefined ? _cloneSafe(rawRecord.input) : null,
    status: ACTION_STATUSES.QUEUED,
    revision: nextRevision, createdAt: now, updatedAt: now,
    attemptIds: [],
    attemptCount: Number.isFinite(Number(spec.attemptCount)) ? Number(spec.attemptCount) : 0,
    hasExternalAttempt: Boolean(spec.hasExternalAttempt),
    allowedChannel: _cleanStr(spec.allowedChannel),
    messageRefs: Array.isArray(spec.messageRefs) ? spec.messageRefs.map((m) => _cleanStr(m)).filter(Boolean) : [],
    activeRequestId: '', lastError: '', externalWriteRisk: false,
    intentKey: _cleanStr(spec.intentKey) || canonicalIntentKey({ ...spec, chatId, widgetId, targetRef, sourceIds }),
    record: { ...rawRecord, id: actionId, actionId, widgetId, timestamp: now },
  };
  const dk = ledgerDraftKey(chatId, widgetId, side, targetRef, scopeKey);
  const nextDrafts = Object.hasOwn(state.drafts, dk) ? { ...state.drafts } : state.drafts;
  if (Object.hasOwn(nextDrafts, dk)) delete nextDrafts[dk];
  return {
    ok: true,
    action: _cloneSafe(action),
    state: {
      ...state,
      drafts: nextDrafts,
      queues: { ...state.queues, [qk]: [...existingIds, actionId] },
      actionsById: { ...state.actionsById, [actionId]: action },
      seq: { ...state.seq, action: nextActionSeq, revision: nextRevision },
    },
  };
}

function cancelLedgerAction(state, { chatId = 'default', widgetId = '', actionId = '', reason = 'user-cancelled' } = {}) {
  const action = state?.actionsById?.[_cleanStr(actionId)];
  if (!action) return { ok: false, state, reason: '未找到对应待办动作' };
  if (widgetId && action.widgetId !== _cleanStr(widgetId)) return { ok: false, state, reason: '动作不属于当前组件' };
  if (chatId && action.chatId !== _cleanStr(chatId, 'default')) return { ok: false, state, reason: '动作不属于当前聊天' };
  if (action.status === ACTION_STATUSES.SENDING || action.status === ACTION_STATUSES.SETTLING) {
    return { ok: false, inFlight: true, state, reason: '动作正在处理中，无法直接撤销' };
  }
  if (action.status === ACTION_STATUSES.NEEDS_REVIEW) {
    return { ok: false, needsReview: true, state, reason: '动作处于待核对状态，请先核对结果' };
  }
  if (TERMINAL_STATUSES.has(action.status)) return { ok: false, terminal: true, state, reason: '动作已结束' };
  const res = _withActionUpdated(state, action, { status: ACTION_STATUSES.INVALIDATED, activeRequestId: '', lastError: _cleanStr(reason, 'user-cancelled') });
  return { ok: true, state: res.state, action: _cloneSafe(res.action) };
}

function beginAttempt(state, params = {}) {
  const chatId = _cleanStr(params.chatId, 'default');
  const widgetId = _cleanStr(params.widgetId);
  const uniqueIds = [...new Set((Array.isArray(params.actionIds) ? params.actionIds : []).map((id) => _cleanStr(id)).filter(Boolean))];
  if (!widgetId || !uniqueIds.length) return { ok: false, state, reason: '缺少待发送动作' };
  const allowRetry = params.allowRetry === true;
  const actions = [];
  for (const id of uniqueIds) {
    const action = state.actionsById[id];
    if (!action || action.widgetId !== widgetId || action.chatId !== chatId) return { ok: false, state, reason: `动作不可用：${id}` };
    if (action.status === ACTION_STATUSES.SENDING || action.status === ACTION_STATUSES.SETTLING) return { ok: false, alreadySending: true, actionId: id, state, reason: '该动作已在发送或结算中' };
    if (action.status === ACTION_STATUSES.NEEDS_REVIEW) return { ok: false, needsReview: true, actionId: id, state, reason: '该动作需先核对，禁止自动重发' };
    if (TERMINAL_STATUSES.has(action.status)) return { ok: false, terminal: true, actionId: id, state, reason: '该动作已结束或已失效' };
    if (action.status === ACTION_STATUSES.RETRYABLE && !allowRetry) return { ok: false, needsExplicitRetry: true, actionId: id, state, reason: '请通过明确重试发起下一次尝试' };
    if (!SENDABLE_STATUSES.has(action.status)) return { ok: false, state, reason: `动作状态不允许发送：${action.status}` };
    actions.push(action);
  }
  const nextReqSeq = state.seq.request + 1;
  const now = Date.now();
  let requestId = _cleanStr(params.requestId) || `req_${now}_${nextReqSeq.toString(36)}`;
  const networkRequestId = _cleanStr(params.networkRequestId) || requestId;
  const existingAtt = state.attemptsById[requestId];
  if (existingAtt && (existingAtt.widgetId !== widgetId || existingAtt.chatId !== chatId)) requestId = `${requestId}::${widgetId}`;
  const channel = _cleanStr(params.channel, 'main-chat');
  const attempt = {
    requestId, networkRequestId, actionIds: uniqueIds, widgetId, chatId, channel,
    injected: params.injected !== undefined ? Boolean(params.injected) : true,
    generation: Number.isFinite(Number(params.generation)) ? Number(params.generation) : 0,
    originFloor: _cleanStr(params.originFloor, 'latest'),
    originSwipe: params.originSwipe !== undefined ? _cleanStr(params.originSwipe, '0') : '',
    expectedReplyFloor: _cleanStr(params.expectedReplyFloor),
    contextSnapshot: params.contextSnapshot ? _cloneSafe(params.contextSnapshot) : null,
    status: 'sending', createdAt: now, endedAt: 0, reason: '',
  };
  let nextState = { ...state, attemptsById: { ...state.attemptsById, [requestId]: attempt }, seq: { ...state.seq, request: nextReqSeq } };
  for (const action of actions) {
    if (action.activeRequestId && nextState.attemptsById[action.activeRequestId]?.status === 'sending') {
      const oldAtt = nextState.attemptsById[action.activeRequestId];
      nextState = { ...nextState, attemptsById: { ...nextState.attemptsById, [oldAtt.requestId]: { ...oldAtt, status: 'invalidated', endedAt: now, reason: 'superseded-by-retry' } } };
    }
    nextState = _withActionUpdated(nextState, action, {
      status: ACTION_STATUSES.SENDING, activeRequestId: requestId,
      attemptIds: [...(action.attemptIds || []), requestId],
      attemptCount: (Number(action.attemptCount) || 0) + 1,
      hasExternalAttempt: Boolean(action.hasExternalAttempt || channel !== 'local-settlement'),
      allowedChannel: channel || action.allowedChannel, lastError: '',
    }).state;
  }
  return { ok: true, state: nextState, attempt: _cloneSafe(attempt) };
}

function failAttempt(state, requestId, { reason = 'request-failed', aborted = false, externalWriteRisk = false } = {}) {
  const cleanReqId = _cleanStr(requestId);
  const attempt = state?.attemptsById?.[cleanReqId];
  if (!attempt) return { ok: false, state, reason: '未找到对应请求尝试' };
  const nextAttempt = { ...attempt, status: aborted ? 'aborted' : 'failed', endedAt: Date.now(), reason: _cleanStr(reason, aborted ? 'aborted' : 'request-failed') };
  let nextState = { ...state, attemptsById: { ...state.attemptsById, [cleanReqId]: nextAttempt } };
  const transitionedIds = [];
  for (const actionId of attempt.actionIds) {
    const action = nextState.actionsById[actionId];
    if (!action || action.activeRequestId !== cleanReqId || TERMINAL_STATUSES.has(action.status)) continue;
    const risk = Boolean(externalWriteRisk || action.externalWriteRisk || action.status === ACTION_STATUSES.SETTLING);
    nextState = _withActionUpdated(nextState, action, { status: risk ? ACTION_STATUSES.NEEDS_REVIEW : ACTION_STATUSES.RETRYABLE, activeRequestId: '', externalWriteRisk: risk, lastError: nextAttempt.reason }).state;
    transitionedIds.push(actionId);
  }
  return { ok: true, state: nextState, attempt: _cloneSafe(nextAttempt), transitionedIds };
}

function markMainChatSkipped(state, actionId, reason) {
  const action = state.actionsById[actionId];
  if (!action || action.allowedChannel !== 'main-chat' || action.externalWriteRisk) return state;
  if (action.status === ACTION_STATUSES.QUEUED && !action.hasExternalAttempt) {
    return _withActionUpdated(state, action, { status: ACTION_STATUSES.RETRYABLE, lastError: reason }).state;
  }
  const attempt = state.attemptsById[action.activeRequestId];
  if (action.status === ACTION_STATUSES.SENDING && attempt?.channel === 'main-chat' && attempt.status === 'sending' && attempt.injected === false && attempt.actionIds.length === 1) {
    return failAttempt(state, attempt.requestId, { reason }).state;
  }
  return state;
}

function retryLedgerAction(state, params = {}) {
  const cleanId = _cleanStr(params.actionId);
  const action = state?.actionsById?.[cleanId];
  if (!action) return { ok: false, state, reason: '未找到对应动作' };
  if (action.status !== ACTION_STATUSES.RETRYABLE) {
    return { ok: false, state, status: action.status, reason: action.status === ACTION_STATUSES.NEEDS_REVIEW ? '动作处于待核对状态，禁止自动重试' : '动作当前状态不可重试' };
  }
  return beginAttempt(state, { ...params, chatId: params.chatId ?? action.chatId, widgetId: params.widgetId ?? action.widgetId, actionIds: [cleanId], allowRetry: true });
}

function markSettling(state, { chatId, widgetId, actionId, requestId, externalWriteRisk = false, payloadSummary = '' } = {}) {
  const cleanId = _cleanStr(actionId);
  const cleanReqId = _cleanStr(requestId);
  const action = state?.actionsById?.[cleanId];
  if (!action) return { ok: false, state, reason: '未知动作编号' };
  if (chatId && action.chatId !== _cleanStr(chatId, 'default')) return { ok: false, state, reason: '聊天上下文不匹配' };
  if (widgetId && action.widgetId !== _cleanStr(widgetId)) return { ok: false, state, reason: '组件不匹配' };
  if (state.receiptsByActionId[cleanId] || action.status === ACTION_STATUSES.SETTLED) return { ok: false, duplicateReceipt: true, state, reason: '该动作已有结算回执' };
  if (action.status === ACTION_STATUSES.INVALIDATED) return { ok: false, invalidated: true, state, reason: '动作已失效，拒收迟到回包' };
  if (action.status !== ACTION_STATUSES.SENDING) return { ok: false, state, reason: `动作不在发送中（当前：${action.status}）` };
  if (!cleanReqId || action.activeRequestId !== cleanReqId) return { ok: false, staleAttempt: true, state, reason: '回包尝试号已过期或与当前尝试不符' };
  const attempt = state.attemptsById[cleanReqId];
  if (!attempt || attempt.status !== 'sending' || !attempt.actionIds.includes(cleanId)) return { ok: false, staleAttempt: true, state, reason: '尝试记录已失效' };
  const upd = _withActionUpdated(state, action, { status: ACTION_STATUSES.SETTLING, externalWriteRisk: Boolean(externalWriteRisk || action.externalWriteRisk), payloadSummary: _cleanStr(payloadSummary) });
  return { ok: true, state: upd.state, action: _cloneSafe(upd.action) };
}

function revertPreDebitSettling(state, { actionId, restoreStatus = ACTION_STATUSES.SENDING } = {}) {
  const action = state?.actionsById?.[_cleanStr(actionId)];
  if (!action || action.status !== ACTION_STATUSES.SETTLING) return { ok: false, state };
  const upd = _withActionUpdated(state, action, { status: restoreStatus, externalWriteRisk: false });
  return { ok: true, state: upd.state, action: _cloneSafe(upd.action) };
}

function confirmSettled(state, params = {}) {
  const cleanId = _cleanStr(params.actionId);
  const cleanReqId = _cleanStr(params.requestId);
  const action = state?.actionsById?.[cleanId];
  if (!action) return { ok: false, state, reason: '未知动作编号' };
  if (state.receiptsByActionId[cleanId] || action.status === ACTION_STATUSES.SETTLED) {
    return { ok: false, duplicateReceipt: true, receipt: _cloneSafe(state.receiptsByActionId[cleanId]), state, reason: '该动作已结算' };
  }
  if (action.status !== ACTION_STATUSES.SETTLING) return { ok: false, state, reason: `动作未进入待结算态（当前：${action.status}）` };
  if (cleanReqId && action.activeRequestId && action.activeRequestId !== cleanReqId) return { ok: false, staleAttempt: true, state, reason: '结算尝试号不匹配' };
  const evidence = params.readbackEvidence;
  if (!evidence || evidence.verified !== true) return { ok: false, missingReadback: true, state, reason: '缺少读回一致证据，不能确认结算' };
  const now = Date.now();
  const receipt = {
    actionId: cleanId, requestId: cleanReqId || action.activeRequestId, widgetId: action.widgetId, chatId: action.chatId,
    floor: _cleanStr(params.floor, action.messageId), swipeId: _cleanStr(params.swipeId, action.swipeId),
    side: action.side, targetRef: action.targetRef, summary: _cleanStr(params.summary),
    readbackEvidence: _cloneSafe(evidence), stateRevision: params.stateRevision ?? action.revision + 1, settledAt: now,
  };
  const upd = _withActionUpdated(state, action, { status: ACTION_STATUSES.SETTLED, activeRequestId: '', externalWriteRisk: false, lastError: '' });
  let nextState = upd.state;
  const qk = ledgerQueueKey(action.chatId, action.widgetId);
  const nextReceiptIds = [...(Array.isArray(nextState.receiptOrder[qk]) ? nextState.receiptOrder[qk] : []), cleanId].slice(-MAX_RECEIPTS_PER_QUEUE);
  let nextAttempts = nextState.attemptsById;
  const attId = receipt.requestId;
  if (attId && nextAttempts[attId]?.status === 'sending') {
    const att = nextAttempts[attId];
    const stillOpen = att.actionIds.some((aid) => {
      const a = nextState.actionsById[aid];
      return a && a.activeRequestId === attId && (a.status === ACTION_STATUSES.SENDING || a.status === ACTION_STATUSES.SETTLING);
    });
    if (!stillOpen) nextAttempts = { ...nextAttempts, [attId]: { ...att, status: 'succeeded', endedAt: now } };
  }
  nextState = {
    ...nextState,
    attemptsById: nextAttempts,
    receiptsByActionId: { ...nextState.receiptsByActionId, [cleanId]: receipt },
    receiptOrder: { ...nextState.receiptOrder, [qk]: nextReceiptIds },
  };
  return { ok: true, state: nextState, action: _cloneSafe(upd.action), receipt: _cloneSafe(receipt) };
}

function markNeedsReview(state, { actionId, requestId = '', reason = 'uncertain-write', externalWriteRisk = true, evidence = null } = {}) {
  const cleanId = _cleanStr(actionId);
  const action = state?.actionsById?.[cleanId];
  if (!action) return { ok: false, state, reason: '未知动作编号' };
  if (action.status === ACTION_STATUSES.SETTLED) return { ok: false, state, reason: '动作已结算' };
  const upd = _withActionUpdated(state, action, {
    status: ACTION_STATUSES.NEEDS_REVIEW, activeRequestId: '',
    externalWriteRisk: Boolean(externalWriteRisk), lastError: _cleanStr(reason, 'uncertain-write'),
    reviewEvidence: evidence ? _cloneSafe(evidence) : null,
  });
  let nextState = upd.state;
  const attId = _cleanStr(requestId || action.activeRequestId);
  if (attId && nextState.attemptsById[attId]?.status === 'sending') {
    nextState = { ...nextState, attemptsById: { ...nextState.attemptsById, [attId]: { ...nextState.attemptsById[attId], status: 'failed', endedAt: Date.now(), reason: _cleanStr(reason, 'uncertain-write') } } };
  }
  return { ok: true, state: nextState, action: _cloneSafe(upd.action) };
}

function resolveNeedsReview(state, { actionId, resolution = 'discard', summary = '', floor = '', swipeId = '', readbackEvidence = null, stateRevision = null } = {}) {
  const cleanId = _cleanStr(actionId);
  const action = state?.actionsById?.[cleanId];
  if (!action || action.status !== ACTION_STATUSES.NEEDS_REVIEW) return { ok: false, state, reason: '动作不在待核对状态' };
  if (resolution === 'confirm_settled') {
    if (!readbackEvidence || readbackEvidence.verified !== true) return { ok: false, missingReadback: true, state, reason: '核对确认需要读回证据' };
    const settlingStep = _withActionUpdated(state, action, { status: ACTION_STATUSES.SETTLING, activeRequestId: action.attemptIds?.at(-1) || '' });
    return confirmSettled(settlingStep.state, { actionId: cleanId, requestId: settlingStep.action.activeRequestId, floor: floor || action.messageId, swipeId: swipeId || action.swipeId, summary: summary || '已人工核对确认到账', readbackEvidence, stateRevision });
  }
  const upd = _withActionUpdated(state, action, { status: ACTION_STATUSES.INVALIDATED, activeRequestId: '', externalWriteRisk: false, lastError: _cleanStr(summary, 'reviewed-discarded') });
  return { ok: true, state: upd.state, action: _cloneSafe(upd.action) };
}

function invalidateLedgerActions(state, predicate, reason = 'context-invalidated') {
  if (typeof predicate !== 'function') return { state, invalidatedIds: [], needsReviewIds: [], discardedDrafts: 0 };
  let nextState = state;
  const invalidatedIds = [];
  const needsReviewIds = [];
  const now = Date.now();
  const cleanReason = _cleanStr(reason, 'context-invalidated');
  for (const ids of Object.values(state.queues)) {
    for (const id of ids) {
      const action = nextState.actionsById[id];
      if (!action || !ACTIVE_QUEUE_STATUSES.has(action.status) || !predicate(action)) continue;
      const attId = action.activeRequestId;
      if (attId && nextState.attemptsById[attId]?.status === 'sending') {
        const attObj = nextState.attemptsById[attId];
        const hasOtherSending = (attObj.actionIds || []).some((otherId) => otherId !== id && nextState.actionsById[otherId]?.status === ACTION_STATUSES.SENDING && !predicate(nextState.actionsById[otherId]));
        if (!hasOtherSending) {
          nextState = { ...nextState, attemptsById: { ...nextState.attemptsById, [attId]: { ...attObj, status: 'invalidated', endedAt: now, reason: cleanReason } } };
        }
      }
      if (action.status === ACTION_STATUSES.SETTLING || action.status === ACTION_STATUSES.NEEDS_REVIEW || action.externalWriteRisk) {
        nextState = _withActionUpdated(nextState, action, { status: ACTION_STATUSES.NEEDS_REVIEW, activeRequestId: '', externalWriteRisk: true, lastError: cleanReason }).state;
        needsReviewIds.push(id);
      } else {
        nextState = _withActionUpdated(nextState, action, { status: ACTION_STATUSES.INVALIDATED, activeRequestId: '', lastError: cleanReason }).state;
        invalidatedIds.push(id);
      }
    }
  }
  const draftRes = discardDraftsMatching(nextState, predicate);
  return { state: draftRes.state, invalidatedIds, needsReviewIds, discardedDrafts: draftRes.discardedCount };
}

function serializePersistedLedger(state, chatId, widgetId) {
  const isRestricted = restrictedWidget(widgetId);
  const active = getActiveQueue(state, chatId, widgetId).map((a) => ({
    actionId: a.actionId, widgetId: a.widgetId, chatId: a.chatId, messageId: a.messageId, swipeId: a.swipeId, side: a.side,
    targetRef: isRestricted ? '' : a.targetRef, feature: a.feature, sourceIds: [...(a.sourceIds || [])], kind: a.kind, status: a.status, revision: a.revision,
    attemptCount: Number.isFinite(Number(a.attemptCount)) ? Number(a.attemptCount) : (Array.isArray(a.attemptIds) ? a.attemptIds.length : 0),
    hasExternalAttempt: Boolean(a.hasExternalAttempt || (Array.isArray(a.attemptIds) && a.attemptIds.length > 0)),
    allowedChannel: _cleanStr(a.allowedChannel),
    ...(Array.isArray(a.messageRefs) && a.messageRefs.length > 0 ? { messageRefs: [...a.messageRefs] } : {}),
    externalWriteRisk: Boolean(a.externalWriteRisk || a.status === ACTION_STATUSES.SETTLING || a.status === ACTION_STATUSES.NEEDS_REVIEW),
    lastError: a.lastError || '',
  }));
  const receipts = listReceipts(state, chatId, widgetId).map((r) => ({
    actionId: r.actionId, requestId: r.requestId, floor: r.floor, swipeId: r.swipeId, side: r.side,
    targetRef: isRestricted ? '' : r.targetRef, summary: isRestricted ? '' : r.summary, stateRevision: r.stateRevision, settledAt: r.settledAt,
  }));
  return { version: 2, chatId: _cleanStr(chatId, 'default'), widgetId: _cleanStr(widgetId), active, receipts };
}

function hydratePersistedLedger(state, persisted, { chatId, widgetId } = {}) {
  if (!persisted || typeof persisted !== 'object') return state;
  const cleanChat = _cleanStr(chatId ?? persisted.chatId, 'default');
  const cleanWid = _cleanStr(widgetId ?? persisted.widgetId);
  if (!cleanWid) return state;
  let nextState = state;
  const qk = ledgerQueueKey(cleanChat, cleanWid);
  const restoredReceiptIds = [];
  const nextReceipts = { ...nextState.receiptsByActionId };
  for (const r of Array.isArray(persisted.receipts) ? persisted.receipts : []) {
    const aid = _cleanStr(r?.actionId);
    if (!aid) continue;
    nextReceipts[aid] = {
      actionId: aid, requestId: _cleanStr(r.requestId), widgetId: cleanWid, chatId: cleanChat,
      floor: _cleanStr(r.floor), swipeId: _cleanStr(r.swipeId, '0'), side: _cleanStr(r.side, 'user'),
      targetRef: _cleanStr(r.targetRef), summary: _cleanStr(r.summary),
      readbackEvidence: { verified: true, restoredFromPersist: true },
      stateRevision: Number.isFinite(Number(r.stateRevision)) ? Number(r.stateRevision) : 0,
      settledAt: Number.isFinite(Number(r.settledAt)) ? Number(r.settledAt) : 0,
    };
    restoredReceiptIds.push(aid);
  }
  if (restoredReceiptIds.length > 0) {
    nextState = { ...nextState, receiptsByActionId: nextReceipts, receiptOrder: { ...nextState.receiptOrder, [qk]: restoredReceiptIds.slice(-MAX_RECEIPTS_PER_QUEUE) } };
  }
  for (const item of Array.isArray(persisted.active) ? persisted.active : []) {
    const aid = _cleanStr(item?.actionId);
    if (!aid || nextState.actionsById[aid] || nextState.receiptsByActionId[aid]) continue;
    const needsReview = item.status === ACTION_STATUSES.SENDING || item.status === ACTION_STATUSES.SETTLING || item.status === ACTION_STATUSES.NEEDS_REVIEW || item.externalWriteRisk === true;
    const restoredStatus = needsReview ? ACTION_STATUSES.NEEDS_REVIEW : item.status === ACTION_STATUSES.RETRYABLE ? ACTION_STATUSES.RETRYABLE : ACTION_STATUSES.QUEUED;
    const res = enqueueLedgerAction(nextState, {
      actionId: aid, chatId: cleanChat, widgetId: cleanWid, messageId: _cleanStr(item.messageId, 'latest'), swipeId: _cleanStr(item.swipeId, '0'),
      side: _cleanStr(item.side, 'user'), targetRef: _cleanStr(item.targetRef), feature: _cleanStr(item.feature),
      sourceIds: Array.isArray(item.sourceIds) ? item.sourceIds : [], kind: _cleanStr(item.kind),
      attemptCount: Number.isFinite(Number(item.attemptCount)) ? Number(item.attemptCount) : (needsReview || restoredStatus === ACTION_STATUSES.RETRYABLE ? 1 : 0),
      hasExternalAttempt: Boolean(item.hasExternalAttempt || needsReview || restoredStatus === ACTION_STATUSES.RETRYABLE),
      allowedChannel: _cleanStr(item.allowedChannel), messageRefs: Array.isArray(item.messageRefs) ? item.messageRefs : [],
    });
    if (res.ok) {
      nextState = res.state;
      if (restoredStatus !== ACTION_STATUSES.QUEUED) {
        nextState = _withActionUpdated(nextState, nextState.actionsById[aid], { status: restoredStatus, externalWriteRisk: needsReview, lastError: _cleanStr(item.lastError || (needsReview ? '重启后需核对上次写入结果' : '')) }).state;
      }
    }
  }
  return nextState;
}

function pruneReceiptsFromFloor(state, { chatId = 'default', targetFloor, widgetId = '' } = {}) {
  const floorNum = Number(targetFloor);
  if (!Number.isInteger(floorNum) || floorNum < 0) return { state, removedIds: [] };
  const cleanChat = _cleanStr(chatId, 'default');
  const cleanWid = _cleanStr(widgetId);
  const removedIds = [];
  const nextReceipts = { ...state.receiptsByActionId };
  for (const [aid, r] of Object.entries(state.receiptsByActionId || {})) {
    if (!r || _cleanStr(r.chatId, 'default') !== cleanChat) continue;
    if (cleanWid && _cleanStr(r.widgetId) !== cleanWid) continue;
    const rf = Number(r.floor);
    if (Number.isInteger(rf) && rf >= floorNum) { delete nextReceipts[aid]; removedIds.push(aid); }
  }
  if (!removedIds.length) return { state, removedIds: [] };
  const removedSet = new Set(removedIds);
  const nextOrder = {};
  for (const [qk, list] of Object.entries(state.receiptOrder || {})) {
    const filtered = (Array.isArray(list) ? list : []).filter((id) => !removedSet.has(id));
    if (filtered.length > 0) nextOrder[qk] = filtered;
  }
  return { state: { ...state, receiptsByActionId: nextReceipts, receiptOrder: nextOrder }, removedIds };
}

// In-memory reply commit coordination & optimistic msg helpers
const _sharedOptimisticByScope = new Map();
const _sharedSuppressionByScope = new Map();
const _sharedSuppressionByWidget = new Map();
const _replyCommitSlotsByReqId = new Map();
const _unconfirmedResultsByActionId = new Map();
let _coordSeq = 0;

function _pruneByExpiry(map, now = Date.now()) {
  for (const [k, v] of map.entries()) {
    if (!v || (Number.isFinite(v.expiresAt) && v.expiresAt <= now)) map.delete(k);
  }
}

function buildBridgeScopeKey({ hostPartition = '', chatId = 'default', swipeId = '0', widgetId = '' } = {}) {
  return JSON.stringify([_cleanStr(hostPartition), _cleanStr(chatId, 'default'), _cleanStr(swipeId, '0'), _cleanStr(widgetId)]);
}

function buildWidgetPartitionKey({ hostPartition = '', widgetId = '' } = {}) {
  return JSON.stringify([_cleanStr(hostPartition), _cleanStr(widgetId)]);
}

function recordSharedOptimisticMsg(scopeKey, { msgId = '', text = '' } = {}) {
  const cleanScope = _cleanStr(scopeKey);
  const cleanMsgId = _cleanStr(msgId);
  if (!cleanScope || !cleanMsgId) return null;
  const now = Date.now();
  _pruneByExpiry(_sharedOptimisticByScope, now);
  _coordSeq += 1;
  const entry = { opToken: `opt_${now}_${_coordSeq}`, msgId: cleanMsgId, text: String(text || ''), ts: now, expiresAt: now + 20_000 };
  _sharedOptimisticByScope.set(cleanScope, entry);
  return entry;
}

function peekSharedOptimisticMsg(scopeKey) {
  const cleanScope = _cleanStr(scopeKey);
  if (!cleanScope) return null;
  const entry = _sharedOptimisticByScope.get(cleanScope);
  if (!entry || entry.expiresAt <= Date.now()) { _sharedOptimisticByScope.delete(cleanScope); return null; }
  return entry;
}

function consumeSharedOptimisticMsg(scopeKey) {
  const entry = peekSharedOptimisticMsg(scopeKey);
  if (entry) _sharedOptimisticByScope.delete(_cleanStr(scopeKey));
  return entry;
}

function clearSharedOptimisticMsg(scopeKey) {
  const cleanScope = _cleanStr(scopeKey);
  if (cleanScope) _sharedOptimisticByScope.delete(cleanScope);
}

function armCrossBridgeSuccessSuppression(scopeKey, { reason = '', messagePattern = null, count = 1, ttlMs = 6_000, fallbackPartitionKey = '' } = {}) {
  const cleanScope = _cleanStr(scopeKey);
  const cleanFallback = _cleanStr(fallbackPartitionKey);
  if (!cleanScope && !cleanFallback) return null;
  const now = Date.now();
  _pruneByExpiry(_sharedSuppressionByScope, now);
  _pruneByExpiry(_sharedSuppressionByWidget, now);
  _coordSeq += 1;
  const entry = {
    token: `sup_${now}_${_coordSeq}`, scopeKey: cleanScope, fallbackKey: cleanFallback,
    reason: _cleanStr(reason), messagePattern: messagePattern instanceof RegExp ? messagePattern : null,
    remaining: Math.max(1, Math.floor(Number(count) || 1)), createdAt: now, expiresAt: now + Math.max(500, Number(ttlMs) || 6_000),
  };
  if (cleanScope) _sharedSuppressionByScope.set(cleanScope, entry);
  if (cleanFallback) _sharedSuppressionByWidget.set(cleanFallback, entry);
  return entry;
}

function consumeCrossBridgeSuccessSuppression(scopeKey, message = '', fallbackPartitionKey = '') {
  const cleanScope = _cleanStr(scopeKey);
  const cleanFallback = _cleanStr(fallbackPartitionKey);
  const entry = (cleanScope ? _sharedSuppressionByScope.get(cleanScope) : null) || (cleanFallback ? _sharedSuppressionByWidget.get(cleanFallback) : null);
  if (!entry) return false;
  const delBoth = () => {
    if (entry.scopeKey && _sharedSuppressionByScope.get(entry.scopeKey) === entry) _sharedSuppressionByScope.delete(entry.scopeKey);
    if (entry.fallbackKey && _sharedSuppressionByWidget.get(entry.fallbackKey) === entry) _sharedSuppressionByWidget.delete(entry.fallbackKey);
  };
  if (entry.expiresAt <= Date.now() || entry.remaining <= 0) { delBoth(); return false; }
  if (entry.messagePattern && !entry.messagePattern.test(String(message || ''))) return false;
  entry.remaining -= 1;
  if (entry.remaining <= 0) delBoth();
  return true;
}

function clearCrossBridgeSuccessSuppression(scopeKey, fallbackPartitionKey = '') {
  const cleanScope = _cleanStr(scopeKey);
  const cleanFallback = _cleanStr(fallbackPartitionKey);
  if (cleanScope) {
    const entry = _sharedSuppressionByScope.get(cleanScope);
    _sharedSuppressionByScope.delete(cleanScope);
    if (entry?.fallbackKey && _sharedSuppressionByWidget.get(entry.fallbackKey) === entry) _sharedSuppressionByWidget.delete(entry.fallbackKey);
  }
  if (cleanFallback) {
    const entry = _sharedSuppressionByWidget.get(cleanFallback);
    _sharedSuppressionByWidget.delete(cleanFallback);
    if (entry?.scopeKey && _sharedSuppressionByScope.get(entry.scopeKey) === entry) _sharedSuppressionByScope.delete(entry.scopeKey);
  }
}

function bindReplyCommitSlot({ requestId = '', actionId = '', widgetId = '', chatId = 'default', sessionId = '', hostPartition = '', originFloor = 'latest', originSwipe = '0', store = null, statData = null } = {}) {
  const cleanReq = _cleanStr(requestId);
  const cleanWid = _cleanStr(widgetId);
  if (!cleanReq || !cleanWid) return null;
  const now = Date.now();
  for (const [k, v] of _replyCommitSlotsByReqId.entries()) {
    if (!v || now - (v.createdAt || 0) > 90_000) _replyCommitSlotsByReqId.delete(k);
  }
  const slot = { requestId: cleanReq, actionId: _cleanStr(actionId), widgetId: cleanWid, chatId: _cleanStr(chatId, 'default'), sessionId: _cleanStr(sessionId), hostPartition: _cleanStr(hostPartition), originFloor: _cleanStr(originFloor, 'latest'), originSwipe: _cleanStr(originSwipe, '0'), store, statData, captured: false, commitPromise: null, createdAt: now };
  _replyCommitSlotsByReqId.set(cleanReq, slot);
  return slot;
}

export function getReplyCommitSlot(requestId, widgetId = '') {
  const cleanReq = _cleanStr(requestId);
  if (!cleanReq) return null;
  const slot = _replyCommitSlotsByReqId.get(cleanReq) || null;
  if (!slot) return null;
  if (widgetId && slot.widgetId !== _cleanStr(widgetId)) return null;
  return slot;
}

function attachReplyCommitPromise(requestId, widgetId, commitPromise) {
  const slot = getReplyCommitSlot(requestId, widgetId);
  if (!slot) return false;
  slot.captured = true;
  slot.commitPromise = Promise.resolve(commitPromise);
  return true;
}

function releaseReplyCommitSlot(requestId) {
  const cleanReq = _cleanStr(requestId);
  if (cleanReq) _replyCommitSlotsByReqId.delete(cleanReq);
}

async function waitForReplyCommitSlot(requestId, widgetId, { timeoutMs = 15_000 } = {}) {
  const cleanReq = _cleanStr(requestId);
  const slot = getReplyCommitSlot(cleanReq, widgetId);
  if (!slot) return { ok: false, unconfirmed: true, missingSlot: true, reason: '缺少结果提交承诺槽，请核对' };
  try {
    if (!slot.captured || !slot.commitPromise) return { ok: false, unconfirmed: true, unmatched: true, reason: '模型已返回但未捕获可确认的匹配结果提交，请核对' };
    let timer = null;
    try {
      const outcome = await Promise.race([
        slot.commitPromise,
        new Promise((resolve) => {
          timer = setTimeout(() => resolve({ ok: false, unconfirmed: true, timedOut: true, reason: '等待回包落盘确认超时，请核对' }), Math.max(500, Number(timeoutMs) || 15_000));
          if (typeof timer?.unref === 'function') timer.unref();
        }),
      ]);
      return outcome && typeof outcome === 'object' ? outcome : { ok: false, unconfirmed: true, reason: '回包提交返回无效结果，请核对' };
    } finally {
      if (timer) clearTimeout(timer);
    }
  } finally {
    _replyCommitSlotsByReqId.delete(cleanReq);
  }
}

function storeUnconfirmedReplySnapshot(actionId, snapshot) {
  const cleanAid = _cleanStr(actionId);
  if (!cleanAid || !snapshot || typeof snapshot !== 'object') return false;
  _unconfirmedResultsByActionId.delete(cleanAid);
  _unconfirmedResultsByActionId.set(cleanAid, { ...snapshot, actionId: cleanAid, cachedAt: Date.now() });
  while (_unconfirmedResultsByActionId.size > 32) {
    const oldest = _unconfirmedResultsByActionId.keys().next().value;
    if (oldest) _unconfirmedResultsByActionId.delete(oldest);
    else break;
  }
  return true;
}

function getUnconfirmedReplySnapshot(actionId, expectedScope = null) {
  const entry = _unconfirmedResultsByActionId.get(_cleanStr(actionId)) || null;
  if (!entry) return null;
  if (expectedScope && typeof expectedScope === 'object') {
    if (expectedScope.widgetId && entry.widgetId !== _cleanStr(expectedScope.widgetId)) return null;
    if (expectedScope.chatId && entry.chatId !== _cleanStr(expectedScope.chatId, 'default')) return null;
    if (expectedScope.hostPartition && entry.hostPartition && entry.hostPartition !== _cleanStr(expectedScope.hostPartition)) return null;
    if (expectedScope.sessionId && entry.sessionId && entry.sessionId !== _cleanStr(expectedScope.sessionId)) return null;
    if (expectedScope.swipeId !== undefined && expectedScope.swipeId !== '' && entry.originSwipe !== '' && String(entry.originSwipe) !== String(expectedScope.swipeId)) return null;
  }
  return entry;
}

function clearUnconfirmedReplySnapshot(actionId) {
  const cleanAid = _cleanStr(actionId);
  if (cleanAid) _unconfirmedResultsByActionId.delete(cleanAid);
}

function clearAllReplyCommitCoordinatorState() {
  _sharedOptimisticByScope.clear();
  _sharedSuppressionByScope.clear();
  _sharedSuppressionByWidget.clear();
  _replyCommitSlotsByReqId.clear();
  _unconfirmedResultsByActionId.clear();
}

// Reply bag selection (l2Widgets > userSystems > ext_panels) & v2 envelope validator
function bindLedgerCoordinator() {}

function selectWidgetReplyPayload(parsedSidecar, widgetId) {
  const cleanWid = _cleanStr(widgetId);
  if (!parsedSidecar || typeof parsedSidecar !== 'object' || !cleanWid) {
    return { found: false, valid: false, isV2: false, sourceBag: '', payload: undefined, reason: '' };
  }
  for (const bagName of REPLY_BAG_PRIORITY) {
    const bag = parsedSidecar[bagName];
    if (!bag || typeof bag !== 'object' || Array.isArray(bag) || !Object.hasOwn(bag, cleanWid)) continue;
    const payload = bag[cleanWid];
    if (payload === null || payload === undefined || typeof payload !== 'object' || Array.isArray(payload)) {
      return { found: true, valid: false, isV2: false, sourceBag: bagName, payload, reason: `${bagName}.${cleanWid} 载荷非合法对象` };
    }
    if (Object.hasOwn(payload, 'v')) {
      if (payload.v !== 2 || !Array.isArray(payload.items)) {
        return { found: true, valid: false, isV2: true, sourceBag: bagName, payload, reason: `${bagName}.${cleanWid} v2 协议版本或 items 字段非法` };
      }
      return { found: true, valid: true, isV2: true, sourceBag: bagName, payload, reason: '' };
    }
    return { found: true, valid: true, isV2: false, sourceBag: bagName, payload, reason: '' };
  }
  return { found: false, valid: false, isV2: false, sourceBag: '', payload: undefined, reason: '' };
}

function validateV2ReplyEnvelope(payload, opts = {}) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return { ok: false, accepted: [], rejected: [], reason: '回包不是有效对象' };
  if (payload.v !== 2 || !Array.isArray(payload.items)) return { ok: false, accepted: [], rejected: [], reason: 'v2 回包格式无效' };
  const maxSummaryLen = Number.isFinite(Number(opts.maxSummaryLen)) ? Math.max(16, Math.floor(Number(opts.maxSummaryLen))) : 280;
  const expectedMap = opts.expectedActions instanceof Map ? opts.expectedActions : opts.expectedActions && typeof opts.expectedActions === 'object' ? new Map(Object.entries(opts.expectedActions)) : null;
  const hasTargetFilter = opts.currentTargetRef !== undefined && opts.currentTargetRef !== null;
  const currentTargetRef = hasTargetFilter ? _cleanStr(opts.currentTargetRef) : '';
  const incomingReqId = _cleanStr(opts.requestId);
  const accepted = [];
  const rejected = [];
  const seenActionIds = new Set();
  for (let idx = 0; idx < payload.items.length; idx += 1) {
    const raw = payload.items[idx];
    if (!Array.isArray(raw) || raw.length !== 4 || raw.some((x) => typeof x !== 'string')) {
      rejected.push({ index: idx, raw, reason: '元组格式非法' });
      continue;
    }
    const [rawActionId, rawKind, rawChoiceId, rawSummary] = raw;
    const actionId = rawActionId.trim();
    const kind = rawKind.trim();
    const choiceId = rawChoiceId.trim();
    if (!actionId || !kind || rawSummary.length > maxSummaryLen || seenActionIds.has(actionId)) {
      rejected.push({ index: idx, actionId, reason: '元组内容校验未通过' });
      continue;
    }
    seenActionIds.add(actionId);
    if (expectedMap) {
      const expected = expectedMap.get(actionId);
      if (!expected || (expected.kind && expected.kind !== kind) ||
          (Array.isArray(expected.allowedChoices) && expected.allowedChoices.length > 0 && !expected.allowedChoices.includes(choiceId)) ||
          (hasTargetFilter && expected.targetRef !== undefined && _cleanStr(expected.targetRef) !== currentTargetRef) ||
          (incomingReqId && expected.activeRequestId && _cleanStr(expected.activeRequestId) !== incomingReqId)) {
        rejected.push({ index: idx, actionId, reason: '动作上下文不匹配' });
        continue;
      }
    }
    accepted.push({ actionId, kind, choiceId, summary: rawSummary, plainTextOnly: true });
  }
  return { ok: true, accepted, rejected };
}

// Lightweight state validation, MVU boundary check & serialized persistence
const _stateLockChains = new Map();
const _resourceLockChains = new Map();

async function _withSerialLock(lockMap, key, fn) {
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
        if (FORBIDDEN_OBJECT_KEYS.has(k)) { ancestors.delete(node); return `包含非法键名 ${k}（${path}）`; }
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
        const aid = _cleanStr(item?.actionId);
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

function _isVwdTuple(val) {
  return Array.isArray(val) && val.length === 2 && typeof val[1] === 'string';
}

function validateHostStatBoundary(beforeStat, afterStat, opts = {}) {
  if (!afterStat || typeof afterStat !== 'object') return { ok: false, reason: '目标 stat_data 非法' };
  const beforeWorld = safeVal(beforeStat?.世界);
  const afterWorld = safeVal(afterStat?.世界);
  if (beforeWorld && afterWorld) {
    if (beforeWorld.当前时间 !== undefined && JSON.stringify(safeVal(beforeWorld.当前时间)) !== JSON.stringify(safeVal(afterWorld.当前时间))) {
      return { ok: false, reason: '插件禁止推进世界时钟' };
    }
    if (_isVwdTuple(beforeWorld.当前时间) && !_isVwdTuple(afterWorld.当前时间)) {
      return { ok: false, reason: '破坏了世界时间的 VWD 元组包装' };
    }
  }
  if (beforeStat?.战斗 !== undefined && JSON.stringify(beforeStat.战斗) !== JSON.stringify(afterStat.战斗)) {
    return { ok: false, reason: '插件禁止反转或篡改战斗结果' };
  }
  const beforeHero = safeVal(beforeStat?.主角);
  const afterHero = safeVal(afterStat?.主角);
  if (beforeHero && afterHero) {
    if (!opts.allowRealmChange && beforeHero.境界 !== undefined && JSON.stringify(safeVal(beforeHero.境界)) !== JSON.stringify(safeVal(afterHero.境界))) {
      return { ok: false, reason: '插件禁止自行判定破境' };
    }
    const vitalExceptions = new Set(Array.isArray(opts.allowVitalExceptions) ? opts.allowVitalExceptions : []);
    for (const vital of REGULAR_BOUNDED_VITALS) {
      if (_isVwdTuple(beforeHero[vital]) && afterHero[vital] !== undefined && !_isVwdTuple(afterHero[vital])) {
        return { ok: false, reason: `破坏了主角.${vital} 的 VWD 元组包装` };
      }
      if (afterHero[vital] !== undefined && !vitalExceptions.has(vital)) {
        const num = Number(safeVal(afterHero[vital]));
        if (Number.isFinite(num) && (num > 100 || num < 0)) {
          return { ok: false, reason: `主角.${vital} 超出常规 0–100 上限（实得 ${num}）` };
        }
      }
    }
    const afterFortunes = safeVal(afterHero.气运);
    if (afterFortunes && typeof afterFortunes === 'object' && !Array.isArray(afterFortunes)) {
      for (const [fName, fVal] of Object.entries(afterFortunes)) {
        if (fName.startsWith('$')) continue;
        const unwrapped = safeVal(fVal);
        if (!unwrapped || typeof unwrapped !== 'object' || Array.isArray(unwrapped)) continue;
        for (const key of Object.keys(unwrapped)) {
          if (FORBIDDEN_FORTUNE_PRIVATE_KEYS.has(key)) {
            return { ok: false, reason: `禁止将私有字段 ${key} 写入角色卡气运「${fName}」` };
          }
        }
      }
    }
  }
  if (beforeStat?.$meta !== undefined && afterStat?.$meta === undefined) {
    return { ok: false, reason: '丢失了根级 $meta 元数据' };
  }
  return { ok: true };
}

function _recordFloorMutation(state, { chatId = 'default', widgetId = '', floor, swipeId = 0, actionId = '', sourceIds = [], beforeState = {}, summary = '' } = {}) {
  const floorNum = Number(floor);
  if (!Number.isInteger(floorNum) || floorNum < 0) return state;
  const base = state && typeof state === 'object' ? _cloneSafe(state) : {};
  const v2 = base.v2 && typeof base.v2 === 'object' ? { ...base.v2 } : { version: 2, rev: 0 };
  const prevJournal = v2.floorJournal && typeof v2.floorJournal === 'object'
    ? _cloneSafe(v2.floorJournal)
    : { version: 2, chatId: _cleanStr(chatId, 'default'), widgetId: _cleanStr(widgetId), latestFloor: floorNum, earliestRecordedFloor: floorNum, entries: {} };
  const key = String(floorNum);
  const swipeStr = _cleanStr(swipeId, '0');
  const op = { actionId: _cleanStr(actionId), swipeId: swipeStr, sourceIds: Array.isArray(sourceIds) ? sourceIds.map((s) => _cleanStr(s)).filter(Boolean) : [], summary: _cleanStr(summary), recordedAt: Date.now() };
  const existing = prevJournal.entries[key];
  if (existing && _cleanStr(existing.swipeId, '0') === swipeStr) {
    existing.operations = [...(Array.isArray(existing.operations) ? existing.operations : []), op];
  } else {
    const stripped = beforeState && typeof beforeState === 'object' ? _cloneSafe(beforeState) : {};
    if (stripped.v2 && typeof stripped.v2 === 'object') {
      const { floorJournal: _fj, actionLedger: _al, ...restV2 } = stripped.v2;
      if (Object.keys(restV2).length > 0) stripped.v2 = restV2;
      else delete stripped.v2;
    }
    prevJournal.entries[key] = { floor: floorNum, swipeId: swipeStr, preState: stripped, operations: [op], backupRef: `backup://${_cleanStr(chatId, 'default')}/${_cleanStr(widgetId)}/floor-${floorNum}` };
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

async function commitVersionedWidgetState(hostStore, {
  chatId = 'default', widgetId = '', branch = '0', floor = undefined, actionId = '', sourceIds = [],
  recordFloorJournal = true, expectedRev = undefined, opId = '', update,
  scopePrior = null, scopeV2 = null, mergeV2 = null, projectResult = null,
  statData = null, sessionId = '', requireStrongConfirmation = false,
} = {}) {
  const cleanWid = _cleanStr(widgetId);
  if (!cleanWid || typeof hostStore?.getWidgetState !== 'function' || typeof hostStore?.setWidgetState !== 'function') {
    return { ok: false, reason: '缺少有效的状态读写接口' };
  }
  if (typeof update !== 'function') return { ok: false, reason: '缺少状态更新函数' };
  const cleanOpId = _cleanStr(opId) || `op_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  return _withSerialLock(_stateLockChains, JSON.stringify([_cleanStr(chatId, 'default'), cleanWid]), async () => {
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
    if (!beforeValidation.ok) return { ok: false, readonly: true, validationFailed: true, reason: beforeValidation.reason };
    const beforeRev = Number.isFinite(Number(before.v2?.rev)) ? Number(before.v2.rev) : 0;
    const beforeLastOpId = _cleanStr(before.v2?.lastOpId);
    const beforeStable = _stableJson(before);
    if (expectedRev !== undefined && expectedRev !== null && beforeRev !== Number(expectedRev)) {
      return { ok: false, conflict: true, currentRev: beforeRev, expectedRev: Number(expectedRev), reason: '状态版本冲突，请重读后再试' };
    }
    const clonedBefore = beforeValidation.safe;
    const hasMigratedV2 = Boolean(clonedBefore.v2 && typeof clonedBefore.v2 === 'object' && (Number(clonedBefore.v2.version) >= SUPPORTED_V2_VERSION || clonedBefore.v2.preMigrationBackup));
    const baseV2 = hasMigratedV2
      ? { ...clonedBefore.v2 }
      : {
          ...(clonedBefore.v2 && typeof clonedBefore.v2 === 'object' ? clonedBefore.v2 : {}),
          version: SUPPORTED_V2_VERSION, rev: beforeRev,
          preMigrationBackup: { chatId: _cleanStr(chatId, 'default'), widgetId: cleanWid, legacyVersion: clonedBefore.version ?? 1, branch: _cleanStr(branch, '0'), backedUpAt: Date.now(), raw: _cloneSafe(clonedBefore) },
        };
    const v2Input = typeof scopeV2 === 'function' ? scopeV2(_cloneSafe(baseV2)) : _cloneSafe(baseV2);
    const priorInput = typeof scopePrior === 'function' ? scopePrior(_cloneSafe(clonedBefore)) : _cloneSafe(clonedBefore);
    let updatedV2;
    try { updatedV2 = update(v2Input, priorInput); } catch (err) {
      return { ok: false, reason: `状态构造异常：${err?.message || '未知异常'}` };
    }
    if (!updatedV2 || typeof updatedV2 !== 'object' || Array.isArray(updatedV2)) {
      return { ok: false, validationFailed: true, reason: '更新函数必须返回普通 v2 状态对象' };
    }
    const nextRev = beforeRev + 1;
    const rawMergedV2 = typeof mergeV2 === 'function' ? mergeV2(baseV2, updatedV2) : { ...baseV2, ...updatedV2 };
    const mergedV2 = { ...rawMergedV2, version: SUPPORTED_V2_VERSION, rev: nextRev, lastOpId: cleanOpId };
    if (baseV2.preMigrationBackup && !mergedV2.preMigrationBackup) mergedV2.preMigrationBackup = baseV2.preMigrationBackup;
    let candidate = { ...clonedBefore, v2: mergedV2 };
    if (recordFloorJournal !== false && floor !== undefined && floor !== null && String(floor).trim() !== '') {
      const floorNum = Number(floor);
      if (Number.isInteger(floorNum) && floorNum >= 0) {
        candidate = _recordFloorMutation(candidate, { chatId, widgetId: cleanWid, floor: floorNum, swipeId: _cleanStr(branch, '0'), actionId: _cleanStr(actionId), sourceIds: Array.isArray(sourceIds) ? sourceIds : [], beforeState: clonedBefore, summary: cleanOpId });
      }
    }
    const checked = assertValidWidgetState(candidate);
    if (!checked.ok) return { ok: false, validationFailed: true, reason: checked.reason };
    let boundaryConflict = false;
    const captureInfo = runWithHostSaveCapture(hostStore, {
      widgetId: cleanWid, statData: statData || null, sessionId: _cleanStr(sessionId), opId: cleanOpId,
      writeFn: () => hostStore.setWidgetState(cleanWid, (liveCurrent) => {
        const liveObj = liveCurrent && typeof liveCurrent === 'object' && !Array.isArray(liveCurrent) ? liveCurrent : {};
        const liveRev = Number.isFinite(Number(liveObj.v2?.rev)) ? Number(liveObj.v2.rev) : 0;
        if (liveRev !== beforeRev || _cleanStr(liveObj.v2?.lastOpId) !== beforeLastOpId || _stableJson(liveObj) !== beforeStable) {
          boundaryConflict = true;
          return liveCurrent;
        }
        return checked.safe;
      }),
    });
    if (boundaryConflict) return { ok: false, conflict: true, reason: '写入边界发生并发变更，已放弃覆盖' };
    const saveAck = await awaitCapturedHostSave(captureInfo, { expectedChatId: _cleanStr(chatId, 'default'), requireStrongConfirmation: Boolean(requireStrongConfirmation) });
    if (!saveAck.ok) {
      return { ok: false, saveFailed: true, deferred: Boolean(saveAck.deferred), chatChanged: Boolean(saveAck.chatChanged), needsReview: !saveAck.deferred && !saveAck.chatChanged, persistenceStatus: saveAck.persistenceStatus, reason: saveAck.reason };
    }
    let readback;
    try { readback = hostStore.getWidgetState(cleanWid); } catch (err) {
      return { ok: false, readbackMismatch: true, needsReview: true, reason: `状态读回异常：${err?.message || '未知异常'}` };
    }
    if (Number(readback?.v2?.rev) !== nextRev || _cleanStr(readback?.v2?.lastOpId) !== cleanOpId || _stableJson(readback?.v2) !== _stableJson(checked.safe.v2)) {
      return { ok: false, readbackMismatch: true, needsReview: true, reason: '状态读回校验不一致，已转入待核对' };
    }
    const resultState = typeof projectResult === 'function' ? projectResult(readback) : readback;
    return {
      ok: true, backedUp: !hasMigratedV2, rev: nextRev, opId: cleanOpId, state: resultState,
      persistenceStatus: saveAck.persistenceStatus === 'confirmed' || hostStore.hasConfirmedPersistence === true ? 'confirmed' : saveAck.persistenceStatus || 'deferred',
    };
  });
}

async function executeCrashSafeSettlement({
  chatId = 'default', widgetId = '', actionId = '', requestId = '', floor = 'latest', swipeId = '0',
  side = 'user', targetRef = '', resourceScope = 'stat_data', ruleDefined = false, sourceIds = [], summary = '',
  getStatData, hostStore, checkBalance, applyResourceWrite, verifyResourceReadback,
  verifyBeforeIntent, verifyBeforeDebit, onSettledInLock, onNeedsReviewInLock, sessionId = '', requireStrongConfirmation,
} = {}) {
  const cleanWid = _cleanStr(widgetId);
  const cleanAid = _cleanStr(actionId);
  const cleanReqId = _cleanStr(requestId);
  const cleanSources = Array.isArray(sourceIds) ? [...new Set(sourceIds.map((s) => _cleanStr(s)).filter(Boolean))] : [];
  const effectiveStrong = requireStrongConfirmation !== undefined ? Boolean(requireStrongConfirmation) : Boolean(resolveHostRecord(hostStore, null, sessionId));
  if (!ruleDefined) return { ok: false, quoteOnly: true, reason: '缺少完整确定性收支规则，停在报价状态' };
  if (!cleanWid || !cleanAid || !cleanSources.length) return { ok: false, reason: '缺少必要动作标识或有效来源' };
  return _withSerialLock(_resourceLockChains, JSON.stringify([_cleanStr(chatId, 'default'), _cleanStr(resourceScope, 'stat_data')]), async () => {
    const curState = hostStore.getWidgetState(cleanWid) || {};
    const curLedger = curState.v2?.actionLedger || { version: 2, active: [], receipts: [] };
    const existingReceipt = Array.isArray(curLedger.receipts) ? curLedger.receipts.find((r) => _cleanStr(r?.actionId) === cleanAid) : null;
    if (existingReceipt) return { ok: true, alreadySettled: true, receipt: existingReceipt };
    const existingActive = Array.isArray(curLedger.active) ? curLedger.active.find((a) => _cleanStr(a?.actionId) === cleanAid) : null;
    if (existingActive && (existingActive.externalWriteRisk || existingActive.status === ACTION_STATUSES.NEEDS_REVIEW || existingActive.status === ACTION_STATUSES.SETTLING)) {
      return { ok: false, needsReview: true, reason: '检测到上次未确认的写入意图，已冻结为待核对' };
    }
    if (typeof verifyBeforeIntent === 'function') {
      const preCheck = verifyBeforeIntent();
      if (!preCheck || preCheck.ok !== true) return { ok: false, blocked: true, staleAttempt: Boolean(preCheck?.staleAttempt), reason: preCheck?.reason || '结算前置归属校验未通过' };
    }
    const liveStat = typeof getStatData === 'function' ? getStatData() : {};
    if (typeof checkBalance === 'function' && checkBalance(liveStat) !== true) return { ok: false, insufficientBalance: true, reason: '资源余额或前置条件不足' };
    const curRev = Number.isFinite(Number(curState.v2?.rev)) ? Number(curState.v2.rev) : 0;
    const phase1 = await commitVersionedWidgetState(hostStore, {
      chatId, widgetId: cleanWid, branch: swipeId, floor, actionId: cleanAid, sourceIds: cleanSources,
      expectedRev: curRev, opId: `intent::${cleanAid}::${cleanReqId || '0'}`, statData: liveStat, sessionId, requireStrongConfirmation: effectiveStrong,
      update: (v2) => {
        const ledger = v2.actionLedger && typeof v2.actionLedger === 'object'
          ? { version: 2, chatId: _cleanStr(chatId, 'default'), widgetId: cleanWid, active: Array.isArray(v2.actionLedger.active) ? [...v2.actionLedger.active] : [], receipts: Array.isArray(v2.actionLedger.receipts) ? [...v2.actionLedger.receipts] : [] }
          : { version: 2, chatId: _cleanStr(chatId, 'default'), widgetId: cleanWid, active: [], receipts: [] };
        ledger.active = ledger.active.filter((a) => _cleanStr(a?.actionId) !== cleanAid);
        ledger.active.push({ actionId: cleanAid, widgetId: cleanWid, chatId: _cleanStr(chatId, 'default'), messageId: _cleanStr(floor, 'latest'), swipeId: _cleanStr(swipeId, '0'), side: _cleanStr(side, 'user'), targetRef: _cleanStr(targetRef), sourceIds: cleanSources, status: ACTION_STATUSES.SETTLING, externalWriteRisk: true });
        return { ...v2, actionLedger: ledger };
      },
    });
    if (!phase1.ok) return { ok: false, needsReview: Boolean(phase1.needsReview), reason: phase1.reason };
    if (typeof verifyBeforeDebit === 'function') {
      const debitCheck = verifyBeforeDebit({ phase1Rev: phase1.rev });
      if (!debitCheck || debitCheck.ok !== true) {
        return { ok: false, abortedBeforeDebit: true, reason: debitCheck?.reason || '扣费前上下文已失效，已安全中止' };
      }
    }
    const freshStat = typeof getStatData === 'function' ? getStatData() : liveStat;
    let writeRes;
    try { writeRes = await applyResourceWrite(freshStat); } catch (err) {
      onNeedsReviewInLock?.(err?.message || '资源写入中断');
      return { ok: false, needsReview: true, reason: `资源写入中断，已转待核对：${err?.message || '未知异常'}` };
    }
    if (!writeRes || writeRes.ok !== true) {
      if (writeRes?.abortedBeforeDebit === true) return { ok: false, settled: false, abortedBeforeDebit: true, reason: writeRes?.reason || '已中止扣减' };
      onNeedsReviewInLock?.(writeRes?.reason || '资源写入未确认');
      return { ok: false, needsReview: true, reason: writeRes?.reason || '资源写入未确认，已转待核对' };
    }
    const postStat = typeof getStatData === 'function' ? getStatData() : null;
    if (typeof verifyResourceReadback !== 'function' || !postStat || verifyResourceReadback(postStat) !== true) {
      onNeedsReviewInLock?.('MVU 权威读回校验不一致');
      return { ok: false, needsReview: true, reason: 'MVU 权威读回校验不一致，已转待核对' };
    }
    const receipt = { actionId: cleanAid, requestId: cleanReqId, floor: _cleanStr(floor, 'latest'), swipeId: _cleanStr(swipeId, '0'), side: _cleanStr(side, 'user'), targetRef: _cleanStr(targetRef), summary: _cleanStr(summary), stateRevision: phase1.rev + 1, settledAt: Date.now() };
    const phase3 = await commitVersionedWidgetState(hostStore, {
      chatId, widgetId: cleanWid, branch: swipeId, floor, actionId: cleanAid, sourceIds: cleanSources,
      expectedRev: phase1.rev, opId: `receipt::${cleanAid}::${cleanReqId || '0'}`, statData: postStat, sessionId, requireStrongConfirmation: effectiveStrong,
      update: (v2) => {
        const ledger = v2.actionLedger && typeof v2.actionLedger === 'object'
          ? { ...v2.actionLedger, active: (Array.isArray(v2.actionLedger.active) ? v2.actionLedger.active : []).filter((a) => _cleanStr(a?.actionId) !== cleanAid), receipts: [...(Array.isArray(v2.actionLedger.receipts) ? v2.actionLedger.receipts : []), receipt].slice(-MAX_RECEIPTS_PER_QUEUE) }
          : { version: 2, chatId: _cleanStr(chatId, 'default'), widgetId: cleanWid, active: [], receipts: [receipt] };
        return { ...v2, actionLedger: ledger };
      },
    });
    if (!phase3.ok) {
      onNeedsReviewInLock?.(phase3.reason || '回执持久化未确认');
      return { ok: false, settled: false, needsReview: true, resourceWritten: true, reason: `回执持久化未确认：${phase3.reason || '保存失败'}` };
    }
    onSettledInLock?.(receipt, phase3.rev);
    return { ok: true, settled: true, receipt, rev: phase3.rev, persistenceStatus: phase3.persistenceStatus, statData: postStat };
  });
}

export const L2_WIDGET_METADATA_KEY = 'daoyuan_l2_widgets_v1';
export const VALID_L2_WIDGET_SIDES = ['user', 'char', 'both'];
export const VALID_L2_MATCH_MODES = ['any', 'all'];
export const VALID_WIDGET_PROMPT_TRIGGERS = ['on_demand', 'when_unlocked'];
export const VALID_WIDGET_PROMPT_INJECT_MODES = ['protocol_merge', 'standalone_depth'];
export const VALID_WIDGET_PROMPT_SCOPES = ['chat', 'extra', 'both'];
export const VALID_WIDGET_PROMPT_ROLES = ['system', 'user'];
const KEBAB_ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Strips leading `真·` / `真・` prefix from a fortune name for bidirectional equivalence matching.
 * @param {string} name
 * @returns {string}
 */
export function stripTrueFortunePrefix(name) {
  return String(name || '').trim().replace(/^真[·・]/, '').trim();
}

/**
 * Checks bidirectional equivalence between a base fortune name and its `真·` variant
 * (e.g. `'弱点识破'` <-> `'真·弱点识破'`).
 * @param {string} nameA
 * @param {string} nameB
 * @returns {boolean}
 */
export function areFortuneNamesEquivalent(nameA, nameB) {
  const a = String(nameA || '').trim();
  const b = String(nameB || '').trim();
  if (!a || !b) return false;
  if (a === b) return true;
  const baseA = stripTrueFortunePrefix(a);
  const baseB = stripTrueFortunePrefix(b);
  return Boolean(baseA && baseB && baseA === baseB);
}

function stripFortuneEnhanceSuffix(rawName) {
  return String(rawName || '')
    .trim()
    .replace(/^\[淬炼\+\d+\]\s*/, '')
    .replace(/\s*\+\d+\s*$/, '')
    .trim();
}

/**
 * Resolves a fortune name against the authentic 749 7-pool canonical catalog (`canonicalFortuneCatalog.js`).
 * Strips trailing `+\d+` enhance suffixes before lookup and maps all 5 `ero_*`/`heavy_*` pools to `category: 'ero'`.
 * @param {string} rawName
 */
export function resolveCanonicalFortuneForBridge(rawName) {
  const cleanRaw = String(rawName || '').trim();
  const stripped = stripFortuneEnhanceSuffix(cleanRaw);
  const entry = stripped && namedRoutes(stripped).length === 1 ? lookupCanonical749Fortune(stripped) : null;
  if (entry) {
    const poolId = String(entry.poolId || 'normal');
    const category = poolId === 'true' ? 'true' : poolId === 'normal' ? 'normal' : 'ero';
    const isTrue = Boolean(entry.isTrue);
    const baseName = isTrue ? stripCanonicalTruePrefix(entry.name) : entry.name;
    const trueCounterpart = isTrue ? entry : getCanonicalTrueCounterpart(baseName);
    const hasTrueEvolution = Boolean(!isTrue && trueCounterpart);
    const trueName = isTrue ? entry.name : String(trueCounterpart?.name || `真·${baseName}`);
    return {
      ok: true,
      rawName: cleanRaw,
      canonicalName: entry.name,
      poolId,
      poolLabel: String(entry.poolLabel || ''),
      category,
      isTrue,
      baseName,
      trueName,
      hasTrueEvolution,
    };
  }
  const isTrue = /^真[·・]/.test(stripped);
  const baseName = isTrue ? stripCanonicalTruePrefix(stripped) : stripped;
  return {
    ok: false,
    rawName: cleanRaw,
    canonicalName: stripped,
    poolId: '',
    poolLabel: '',
    category: isTrue ? 'true' : 'normal',
    isTrue,
    baseName,
    trueName: isTrue ? stripped : baseName ? `真·${baseName}` : '',
    hasTrueEvolution: false,
  };
}

/**
 * Looks up a fortune UI registry entry normalized with explicit `category` & `slotId` fields.
 * Supports `+1..+5` suffix stripping and `真·` base fallback.
 * @param {string} fortuneName
 */
export function lookupFortuneUiEntryForBridge(fortuneName) {
  const stripped = stripFortuneEnhanceSuffix(fortuneName);
  if (!stripped) return null;
  const entry = lookupRawFortuneUiEntry(stripped);
  if (!entry || typeof entry !== 'object') return null;
  return {
    ...entry,
    category: String(entry.category || entry.side || ''),
    slotId: String(entry.slotId || entry.templateId || ''),
  };
}

/**
 * Extracts a fortune's enhancement level (`0..5`) from its effect text, name suffix, or statData entry.
 * @param {string} fortuneName
 * @param {any} [qItem]
 * @param {any} [statData]
 * @returns {number}
 */
export function extractFortuneEnhanceLevelForBridge(fortuneName, qItem = null, statData = null) {
  const cleanName = String(fortuneName || '').trim();
  if (!cleanName) return 0;
  let resolvedItem = safeVal(qItem);
  if ((!resolvedItem || typeof resolvedItem !== 'object') && statData && typeof statData === 'object') {
    const heroQiyun = safeVal(statData?.主角?.气运);
    if (heroQiyun && typeof heroQiyun === 'object') {
      resolvedItem = safeVal(heroQiyun[cleanName]);
    }
  }
  const effText =
    resolvedItem && typeof resolvedItem === 'object'
      ? String(safeVal(resolvedItem.效果) || safeVal(resolvedItem.描述) || '')
      : typeof resolvedItem === 'string'
        ? resolvedItem
        : '';
  const engineLv = readFortuneEnhanceLevel(stripFortuneEnhanceSuffix(cleanName), effText, null);
  const magicEyeM = effText.match(/【(?:魔眼气运)?淬炼\+(\d+)】/);
  const magicEyeLv = magicEyeM ? Number(magicEyeM[1]) || 0 : 0;
  const suffixM = cleanName.match(/\+(\d+)\s*$/);
  const suffixLv = suffixM ? Number(suffixM[1]) || 0 : 0;
  return Math.max(0, Math.min(5, Math.floor(Math.max(engineLv, magicEyeLv, suffixLv))));
}

/**
 * Extracts an external L2 widget ID from either `widget:<id>` or `l2w:<id>` vision tab tokens.
 * @param {string} tabId
 * @returns {string}
 */
export function extractExternalWidgetIdFromVisionTab(tabId) {
  const clean = String(tabId || '').trim();
  if (clean.startsWith('widget:')) return clean.slice('widget:'.length).trim();
  if (clean.startsWith('l2w:')) return clean.slice('l2w:'.length).trim();
  return '';
}

/**
 * Normalizes any external vision tab token (`l2w:<id>` or `widget:<id>`) to canonical `widget:<id>`.
 * Non-widget built-in domain IDs are returned unchanged.
 * @param {string} tabId
 * @returns {string}
 */
export function normalizeExternalVisionTabId(tabId) {
  const wid = extractExternalWidgetIdFromVisionTab(tabId);
  return wid ? `widget:${wid}` : String(tabId || '').trim();
}

/**
 * Collects all active (non-suppressed) fortune names from `stat_data.主角.气运` (unwrapping VWD tuples)
 * and returns an exact-name matcher for lazy loading only.
 * @param {any} statData
 * @returns {{ activeFortunes: string[], isFortuneActive: (name: string) => boolean }}
 */
export function extractActiveHeroFortunes(statData) {
  const held = readHeldFortunes(statData).filter(r => !r.suppressed && !r.ambiguous);
  const activeFortunes = held.map(r => r.name);
  const active = new Set(held.flatMap(r => [r.name, r.route?.name || r.name]));
  return { activeFortunes, isFortuneActive: name => active.has(String(name || '').trim()) };
}

// Re-use canonical `NON_VWD_ARRAY_KEYS` imported from `../core/s012Protocol.js`

const PROTAGONIST_BOUNDED_VITALS = new Set([
  '生命',
  '精血',
  '灵力',
  '修为',
  '神识',
  '道心',
]);

/** @type {Map<string, any>} */
const widgetRegistry = new Map();
/** @type {Set<(event: { type: string, id?: string }) => void>} */
const registryListeners = new Set();
/** @type {Set<(event: { type: string, widgetId?: string, chatId?: string }) => void>} */
const actionLedgerListeners = new Set();
let actionLedger = createLedgerState();
/** @type {Map<string, any>} */
const actionScopesById = new Map();
/** @type {Map<string, any>} */
const receiptScopesByActionId = new Map();
/** @type {Map<string, any>} */
const actionStoreById = new Map();
/** @type {Map<string, { getWidgetState?: Function, setWidgetState?: Function, getStatData?: Function }>} */
const hostStoreBySessionWidget = new Map();
/** @type {WeakMap<Function, Set<string>>} */
let hydratedByStoreFn = new WeakMap();
/** @type {Map<string, { token: symbol, promise: Promise<any>, result: any }>} */
const inFlightIntentLocks = new Map();
/** @type {Map<string, Promise<any>>} */
const inFlightResaveByActionId = new Map();
/** @type {Set<string>} */
const ingestedSidecarKeys = new Set();
/** @type {Map<string, string>} */
const ingestedSidecarPayloads = new Map();
const APPEND_ONLY_SIDECAR_WIDGET_IDS = new Set(['xiuzhen-chat-group']);
const MAX_PERSISTED_CONSUMED_SIDECARS = 64;
let opSeq = 0;
let localActionIdSeq = 0;
let localRequestIdSeq = 0;

function nextUniqueActionId() {
  localActionIdSeq += 1;
  return `act_${Date.now()}_${localActionIdSeq.toString(36)}`;
}

function nextUniqueRequestId() {
  localRequestIdSeq += 1;
  return `req_${Date.now()}_${localRequestIdSeq.toString(36)}`;
}

/**
 * Merges ONLY the transitioned action/attempt/receipt changes from `candidateLedger` into the
 * current live `actionLedger`, preserving concurrent operations from other hosts/sessions/chats/widgets
 * (and other actions in the same `[chatId, widgetId]` queue). Prevents stale async full-overwrites.
 */
function mergeLedgerChanges(liveLedger, candidateLedger, { chatId = 'default', widgetId = '', actionIds = [] } = {}) {
  if (!candidateLedger || typeof candidateLedger !== 'object') return liveLedger;
  if (!liveLedger || typeof liveLedger !== 'object') return candidateLedger;
  const ids = Array.from(new Set((Array.isArray(actionIds) ? actionIds : []).map((x) => String(x || '').trim()).filter(Boolean)));
  if (ids.length === 0) return liveLedger;

  const cleanChat = String(chatId || 'default').trim() || 'default';
  const cleanWid = String(widgetId || '').trim();
  const qk = cleanWid ? ledgerQueueKey(cleanChat, cleanWid) : '';

  const nextActionsById = { ...(liveLedger.actionsById || {}) };
  const nextAttemptsById = { ...(liveLedger.attemptsById || {}) };
  const nextReceiptsByActionId = { ...(liveLedger.receiptsByActionId || {}) };
  const nextQueues = { ...(liveLedger.queues || {}) };
  const nextReceiptOrder = { ...(liveLedger.receiptOrder || {}) };
  const nextDrafts = { ...(liveLedger.drafts || {}) };
  const candDrafts = candidateLedger.drafts && typeof candidateLedger.drafts === 'object' ? candidateLedger.drafts : {};

  let queueList = qk && Array.isArray(nextQueues[qk]) ? [...nextQueues[qk]] : [];
  let receiptList = qk && Array.isArray(nextReceiptOrder[qk]) ? [...nextReceiptOrder[qk]] : [];

  for (const aid of ids) {
    const candAct = candidateLedger.actionsById?.[aid];
    if (candAct) {
      nextActionsById[aid] = clonePlain(candAct);
      const attIds = Array.from(
        new Set([
          ...(Array.isArray(candAct.attemptIds) ? candAct.attemptIds : []),
          candAct.activeRequestId || '',
        ].filter(Boolean))
      );
      for (const reqId of attIds) {
        const candAtt = candidateLedger.attemptsById?.[reqId];
        if (candAtt) {
          nextAttemptsById[reqId] = clonePlain(candAtt);
        }
      }
      if (qk) {
        if (ACTIVE_QUEUE_STATUSES.has(candAct.status)) {
          if (!queueList.includes(aid)) queueList.push(aid);
          // Sync-remove any matching draft slot that candidateLedger cleared upon successful enqueue
          const dk = ledgerDraftKey(
            candAct.chatId || cleanChat,
            candAct.widgetId || cleanWid,
            candAct.side || 'user',
            candAct.targetRef || '',
            candAct.scopeKey || ''
          );
          if (Object.hasOwn(nextDrafts, dk) && !Object.hasOwn(candDrafts, dk)) {
            delete nextDrafts[dk];
          }
        } else {
          queueList = queueList.filter((x) => x !== aid);
        }
      }
    }
    const candReceipt = candidateLedger.receiptsByActionId?.[aid];
    if (candReceipt) {
      nextReceiptsByActionId[aid] = clonePlain(candReceipt);
      if (qk && !receiptList.includes(aid)) {
        receiptList.push(aid);
      }
    }
  }

  if (qk) {
    if (queueList.length > 0) nextQueues[qk] = queueList;
    else delete nextQueues[qk];
    if (receiptList.length > 0) nextReceiptOrder[qk] = receiptList.slice(-MAX_RECEIPTS_PER_QUEUE);
    else delete nextReceiptOrder[qk];
  }

  const liveSeq = liveLedger.seq || { action: 0, request: 0, revision: 0 };
  const candSeq = candidateLedger.seq || { action: 0, request: 0, revision: 0 };
  return {
    ...liveLedger,
    queues: nextQueues,
    drafts: nextDrafts,
    actionsById: nextActionsById,
    attemptsById: nextAttemptsById,
    receiptsByActionId: nextReceiptsByActionId,
    receiptOrder: nextReceiptOrder,
    seq: {
      action: Math.max(Number(liveSeq.action) || 0, Number(candSeq.action) || 0),
      request: Math.max(Number(liveSeq.request) || 0, Number(candSeq.request) || 0),
      revision: Math.max(Number(liveSeq.revision) || 0, Number(candSeq.revision) || 0) + 1,
    },
  };
}

function normalizeConsumedSidecarRecord(rec) {
  if (!rec || typeof rec !== 'object') return null;
  const fp = String(rec.payloadFingerprint || '').trim();
  if (!fp) return null;
  return {
    chatId: String(rec.chatId || 'default').trim() || 'default',
    messageId: String(rec.messageId ?? 'latest').trim(),
    swipeId: String(rec.swipeId ?? '0').trim(),
    side: String(rec.side || '').trim(),
    targetRef: String(rec.targetRef || '').trim(),
    requestId: String(rec.requestId || '').trim(),
    payloadFingerprint: fp,
    consumedAt: Number.isFinite(Number(rec.consumedAt)) ? Number(rec.consumedAt) : Date.now(),
  };
}

function appendConsumedSidecarRecord(prevV2, rec) {
  const existing = Array.isArray(prevV2?.consumedSidecars)
    ? prevV2.consumedSidecars.filter((x) => x && typeof x === 'object' && x.payloadFingerprint)
    : [];
  const norm = normalizeConsumedSidecarRecord(rec);
  if (!norm) return existing.slice(-MAX_PERSISTED_CONSUMED_SIDECARS);
  const dup = existing.some(
    (e) =>
      String(e.chatId || '') === norm.chatId &&
      String(e.messageId ?? '') === norm.messageId &&
      String(e.swipeId ?? '') === norm.swipeId &&
      String(e.side || '') === norm.side &&
      String(e.targetRef || '') === norm.targetRef &&
      String(e.requestId || '') === norm.requestId &&
      String(e.payloadFingerprint || '') === norm.payloadFingerprint
  );
  if (dup) return existing.slice(-MAX_PERSISTED_CONSUMED_SIDECARS);
  return [...existing, norm].slice(-MAX_PERSISTED_CONSUMED_SIDECARS);
}

function hasPersistedConsumedSidecar(bucket, query) {
  const list = Array.isArray(bucket?.v2?.consumedSidecars) ? bucket.v2.consumedSidecars : [];
  if (list.length === 0 || !query || typeof query !== 'object') return false;
  const qChat = String(query.chatId || 'default').trim() || 'default';
  const qMsg = String(query.messageId ?? 'latest').trim();
  const qSwipe = String(query.swipeId ?? '0').trim();
  const qSide = String(query.side || '').trim();
  const qTarget = String(query.targetRef || '').trim();
  const qReq = String(query.requestId || '').trim();
  const qFp = String(query.payloadFingerprint || '').trim();
  if (!qFp && !qReq) return false;

  return list.some((e) => {
    if (!e || typeof e !== 'object') return false;
    if (String(e.chatId || 'default').trim() !== qChat) return false;
    if (String(e.messageId ?? '').trim() !== qMsg) return false;
    if (String(e.swipeId ?? '0').trim() !== qSwipe) return false;
    if (qSide && e.side && String(e.side).trim() !== qSide) return false;
    if (qTarget && e.targetRef && String(e.targetRef).trim() !== qTarget) return false;
    // Active request with explicit requestId: only block if THIS exact (requestId, payloadFingerprint)
    // pair was already consumed — preserving both:
    //  (a) two distinct legitimate requests on the same floor returning identical text, AND
    //  (b) a second partial reply carrying remaining actions under the same v2 attemptId.
    if (qReq) {
      return (
        String(e.requestId || '').trim() === qReq &&
        Boolean(qFp) &&
        String(e.payloadFingerprint || '').trim() === qFp
      );
    }
    // Passive replay (reload / lazy-widget-hydrated / reprocess without requestId):
    // match exact floor+swipe+payloadFingerprint regardless of how it was originally consumed.
    return Boolean(qFp) && String(e.payloadFingerprint || '').trim() === qFp;
  });
}

/**
 * Fallback duplicate-replay guard for pre-update legacy saves that already persisted W02 items on
 * `displayFloor === messageId` before `v2.consumedSidecars` existed.
 *
 * W02's real ID format is `ai_(rep|pkt|trs|bty)_<displayFloor>_<batchIdx>_<nowToken>` (and
 * `ai_app_<displayFloor>_<nowToken>` for appraisalNote), where `<batchIdx>` is the per-batch item
 * index (0, 1, 2, ... — NOT swipeId!) and `<nowToken>` is shared across all items created in the
 * exact same `onIngestSidecar` batch. Grouping by shared `<nowToken>` on `<displayFloor>` accurately
 * detects multi-reply, same-text multi-reply, non-zero swipe, claimed/unclaimed packet, and mixed
 * new+legacy saves on passive replays (`!reqId && !v2AttemptId`), without ever blocking distinct
 * active requests (`reqId` present) or clearing cached sidecars.
 */
function isLegacyAlreadyIngestedOnFloor(bucket, messageId, rawPayload) {
  if (!bucket || typeof bucket !== 'object' || !rawPayload || typeof rawPayload !== 'object') return false;
  const floorStr = Number.isFinite(Number(messageId))
    ? String(Number(messageId))
    : String(messageId ?? '0').trim() || '0';
  const escapedFloor = floorStr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const itemIdRe = new RegExp(`^ai_(rep|pkt|trs)_${escapedFloor}_(\\d+)_([a-z0-9]+)$`, 'i');
  const appIdRe = new RegExp(`^ai_app_${escapedFloor}_([a-z0-9]+)$`, 'i');

  // Mirror W02's RFC 6902 JSON Patch array unpacking 1:1
  let payload = rawPayload;
  if (Array.isArray(rawPayload)) {
    const unpacked = {};
    const pushInto = (key, val) => {
      if (!Array.isArray(unpacked[key])) unpacked[key] = [];
      if (Array.isArray(val)) unpacked[key].push(...val);
      else if (val !== undefined && val !== null) unpacked[key].push(val);
    };
    for (const opItem of rawPayload) {
      if (!opItem || typeof opItem !== 'object') continue;
      const op = String(opItem.op || 'add').toLowerCase();
      if (op !== 'add' && op !== 'replace') continue;
      const cleanPath = String(opItem.path || '')
        .replace(/^\/+/, '')
        .replace(/\/-$/, '');
      const seg = cleanPath.split('/')[0];
      const val = opItem.value;
      if (!seg) {
        if (val && typeof val === 'object' && !Array.isArray(val)) Object.assign(unpacked, val);
      } else if (
        seg === 'replies' ||
        seg === 'packetClaims' ||
        seg === 'incomingPackets' ||
        seg === 'incomingTreasures' ||
        seg === 'newBounties' ||
        seg === 'bounties'
      ) {
        pushInto(seg, val);
      } else if (seg === 'incomingPacket' || seg === 'incomingTreasure') {
        if (Array.isArray(val)) pushInto(`${seg}s`, val);
        else unpacked[seg] = val;
      } else {
        unpacked[seg] = val;
      }
    }
    payload = unpacked;
  }

  // Mirror W02's parseReplyItem 1:1 (colon speaker split, default sender '荒天帝', text/content/message & sender/name/author)
  const rawReplies = Array.isArray(payload.replies)
    ? payload.replies
    : payload.replies
      ? [payload.replies]
      : [];
  const expectedReplies = [];
  for (const r of rawReplies.slice(0, 6)) {
    if (typeof r === 'string') {
      const trimmed = r.trim();
      if (!trimmed) continue;
      const m = trimmed.match(/^([^：:]{1,16})[：:]\s*(.+)$/);
      if (m) {
        expectedReplies.push({ sender: m[1].trim(), text: m[2].trim() });
      } else {
        expectedReplies.push({ sender: '荒天帝', text: trimmed });
      }
      continue;
    }
    if (!r || typeof r !== 'object') continue;
    const txt = String(r.text ?? r.content ?? r.message ?? '').trim();
    if (!txt) continue;
    const sender = String(r.sender || r.name || r.author || '荒天帝').trim();
    expectedReplies.push({ sender, text: txt });
  }

  const rawPackets = [];
  if (payload.incomingPacket && typeof payload.incomingPacket === 'object') {
    if (Array.isArray(payload.incomingPacket)) rawPackets.push(...payload.incomingPacket);
    else rawPackets.push(payload.incomingPacket);
  }
  if (Array.isArray(payload.incomingPackets)) {
    rawPackets.push(...payload.incomingPackets);
  }
  const expectedPackets = rawPackets
    .slice(0, 4)
    .filter((p) => p && typeof p === 'object')
    .map((p) => ({
      title: String(p.title || p.packetTitle || '诸天造化红包').trim(),
      qty: Math.max(1, Math.floor(Number(p.qty ?? p.rewardQty ?? p.amount ?? 80) || 80)),
    }));

  const rawTreasures = [];
  if (payload.incomingTreasure && typeof payload.incomingTreasure === 'object') {
    if (Array.isArray(payload.incomingTreasure)) rawTreasures.push(...payload.incomingTreasure);
    else rawTreasures.push(payload.incomingTreasure);
  }
  if (Array.isArray(payload.incomingTreasures)) {
    rawTreasures.push(...payload.incomingTreasures);
  }
  const expectedTreasures = rawTreasures
    .slice(0, 3)
    .filter((t) => t && typeof t === 'object')
    .map((t) => String(t.itemName || t.name || t.treasureName || '').trim())
    .filter(Boolean);

  // Mirror W02's normalizeBountyItem validity filter so incomplete bounties W02 dropped never break matching
  const rawBounties = [
    ...(Array.isArray(payload.newBounties) ? payload.newBounties : []),
    ...(Array.isArray(payload.bounties) ? payload.bounties : []),
  ];
  const expectedBounties = [];
  for (const b of rawBounties.slice(0, 6)) {
    if (!b || typeof b !== 'object') continue;
    const title = String(b.title || b.name || '').trim();
    const costItem = String(b.costItem || b.needItem || b.cost || '').trim();
    if (!title || !costItem) continue;
    const rewardName = String(b.rewardName || b.reward || b.rewardStone || '').trim();
    const rewardStone = String(b.rewardStone || '').trim();
    const rewardStoneQty = Math.max(0, Math.floor(Number(b.rewardStoneQty || 0)));
    if (!rewardName && !(rewardStone && rewardStoneQty > 0)) continue;
    expectedBounties.push(title);
  }

  const expectedAppraisal =
    typeof payload.appraisalNote === 'string' && payload.appraisalNote.trim()
      ? `【诸天鉴宝】${payload.appraisalNote.trim()}`
      : '';

  const hasMessageItems =
    expectedReplies.length > 0 ||
    expectedPackets.length > 0 ||
    expectedTreasures.length > 0 ||
    Boolean(expectedAppraisal);
  if (!hasMessageItems && expectedBounties.length === 0) return false;

  const bounties = Array.isArray(bucket.bounties) ? bucket.bounties : [];
  for (const title of expectedBounties) {
    if (!bounties.some((eb) => eb && String(eb.title || '').trim() === title)) {
      return false;
    }
  }
  if (!hasMessageItems) {
    return expectedBounties.length > 0;
  }

  const msgs = Array.isArray(bucket.messages) ? bucket.messages : [];
  const batchesByToken = new Map();
  const ensureBatch = (tok) => {
    let b = batchesByToken.get(tok);
    if (!b) {
      b = { reps: [], pkts: [], trs: [], apps: [] };
      batchesByToken.set(tok, b);
    }
    return b;
  };
  for (const m of msgs) {
    if (!m || typeof m !== 'object') continue;
    const mid = String(m.id || '').trim();
    if (!mid) continue;
    const im = mid.match(itemIdRe);
    if (im) {
      const kind = im[1].toLowerCase();
      const tok = im[3];
      const batch = ensureBatch(tok);
      if (kind === 'rep') batch.reps.push(m);
      else if (kind === 'pkt') batch.pkts.push(m);
      else if (kind === 'trs') batch.trs.push(m);
      continue;
    }
    const am = mid.match(appIdRe);
    if (am) {
      ensureBatch(am[1]).apps.push(m);
    }
  }

  const matchDistinct = (expectedList, candidateList, predicate) => {
    if (expectedList.length === 0) return true;
    if (candidateList.length < expectedList.length) return false;
    const used = new Set();
    for (const exp of expectedList) {
      let foundIdx = -1;
      for (let i = 0; i < candidateList.length; i += 1) {
        if (used.has(i)) continue;
        if (predicate(candidateList[i], exp)) {
          foundIdx = i;
          break;
        }
      }
      if (foundIdx < 0) return false;
      used.add(foundIdx);
    }
    return true;
  };

  for (const batch of batchesByToken.values()) {
    const repsOk = matchDistinct(
      expectedReplies,
      batch.reps,
      (m, exp) =>
        String(m.text || '').trim() === exp.text &&
        String(m.sender ?? '荒天帝').trim() === exp.sender
    );
    if (!repsOk) continue;

    // Ignore `opened` / `claims` so both claimed and unclaimed legacy packets match!
    const pktsOk = matchDistinct(
      expectedPackets,
      batch.pkts,
      (m, exp) =>
        String(m.packetTitle || '').trim() === exp.title &&
        Number(m.rewardQty || 0) === exp.qty
    );
    if (!pktsOk) continue;

    // Ignore `exchanged` so both exchanged and unexchanged legacy treasure cards match!
    const trsOk = matchDistinct(
      expectedTreasures,
      batch.trs,
      (m, expName) => String(m.itemName || '').trim() === expName
    );
    if (!trsOk) continue;

    if (expectedAppraisal && !batch.apps.some((m) => String(m.text || '').trim() === expectedAppraisal)) {
      continue;
    }
    return true;
  }
  return false;
}

export function subscribeActionLedger(listener) {
  if (typeof listener !== 'function') return () => {};
  actionLedgerListeners.add(listener);
  return () => actionLedgerListeners.delete(listener);
}

function notifyActionLedgerChanged(type, widgetId = '', chatId = '') {
  for (const fn of [...actionLedgerListeners]) {
    try {
      fn({ type, widgetId, chatId });
    } catch (err) {
      console.warn('[MysticEye]', err);
    }
  }
}

function stableJsonStr(value) {
  if (value === null || value === undefined) return 'null';
  if (typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableJsonStr).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableJsonStr(value[k])}`).join(',')}}`;
}

function sessionStoreKey(sessionId, chatId, widgetId) {
  return JSON.stringify([sessionKeyOf(sessionId), String(chatId || 'default'), String(widgetId || '')]);
}

function registerSessionHostStore(sessionId, chatId, widgetId, hostDeps) {
  const cleanWid = String(widgetId || '').trim();
  const cleanChat = String(chatId || 'default').trim() || 'default';
  const sid = sessionKeyOf(sessionId);
  if (!cleanWid || !hostDeps || typeof hostDeps.getWidgetState !== 'function' || typeof hostDeps.setWidgetState !== 'function') {
    return;
  }
  const entry = {
    getWidgetState: hostDeps.getWidgetState,
    setWidgetState: hostDeps.setWidgetState,
    getStatData: typeof hostDeps.getStatData === 'function' ? hostDeps.getStatData : null,
    sessionId: sid,
    chatId: cleanChat,
  };
  hostStoreBySessionWidget.set(sessionStoreKey(sid, cleanChat, cleanWid), entry);
  if (sid) {
    hostStoreBySessionWidget.set(sessionStoreKey('', cleanChat, cleanWid), entry);
  }
}

function resolveBoundHostStore(hostStore, sessionId, chatId, widgetId, actionIds = []) {
  if (hostStore && typeof hostStore.getWidgetState === 'function' && typeof hostStore.setWidgetState === 'function') {
    return hostStore;
  }
  for (const aid of Array.isArray(actionIds) ? actionIds : []) {
    const s = actionStoreById.get(aid);
    if (s) return s;
  }
  const cleanWid = String(widgetId || '').trim();
  const cleanChat = String(chatId || 'default').trim() || 'default';
  const sid = sessionKeyOf(sessionId);
  if (sid) {
    const bySession = hostStoreBySessionWidget.get(sessionStoreKey(sid, cleanChat, cleanWid));
    if (bySession) return bySession;
  }
  return hostStoreBySessionWidget.get(sessionStoreKey('', cleanChat, cleanWid)) || null;
}

export function getActionScopeSession(actionId) {
  return sessionKeyOf(actionScopesById.get(String(actionId || '').trim())?.sessionId);
}

function verifyStoreChatOwnership(store, chatId, sessionId = '') {
  if (!store) return { ok: false, reason: '缺少组件状态存储接口' };
  const cleanChat = String(chatId || 'default').trim() || 'default';
  const stat = typeof store.getStatData === 'function' ? (() => { try { return store.getStatData(); } catch { return null; } })() : null;
  const { ctx, liveChatId } = getHostContextForStore(store, stat, sessionId);
  if (ctx && liveChatId && liveChatId !== cleanChat) {
    return { ok: false, chatMismatch: true, reason: '宿主已切换聊天，拒绝跨聊天写入' };
  }
  if (stat) {
    const tok = snapshotAccess(sourceStat(stat));
    if (tok && tok.chatId && String(tok.chatId) !== cleanChat) {
      return { ok: false, chatMismatch: true, reason: '快照聊天归属不匹配，拒绝跨聊天写入' };
    }
    if (sessionId && tok && tok.sessionId && sessionKeyOf(tok.sessionId) !== sessionKeyOf(sessionId)) {
      return { ok: false, sessionMismatch: true, reason: '宿主会话归属不匹配，拒绝跨会话写入' };
    }
  }
  return { ok: true, stat };
}

function checkWidgetStateWritable(hostStore, chatId, widgetId, sessionId = '', statData = null) {
  const cleanWid = String(widgetId || '').trim();
  const cleanChat = String(chatId || 'default').trim() || 'default';
  if (!cleanWid) return { ok: false, readonly: true, reason: '缺少组件标识' };
  if (isHostDestroyedForStore(hostStore, statData, sessionId)) {
    return { ok: false, destroyed: true, readonly: true, reason: '宿主适配器已销毁，禁止继续写入' };
  }
  const freezeScope = getHostPartitionId(hostStore, statData, sessionId);
  if (isWidgetRollbackFrozen(cleanChat, cleanWid, freezeScope)) {
    return { ok: false, readonly: true, rollbackFrozen: true, reason: '当前组件因超窗回档已冻结为只读保护状态' };
  }
  if (!restrictedWidget(cleanWid)) {
    const hasGet = typeof hostStore?.getWidgetState === 'function';
    const hasSet = typeof hostStore?.setWidgetState === 'function';
    if (!hasGet && !hasSet && !resolveHostRecord(hostStore, statData, sessionId)) {
      return { ok: true, memoryOnly: true, beforeObj: {}, existingCheck: { ok: true, safe: {} } };
    }
    if (!hasGet || !hasSet) {
      return { ok: false, saveFailed: true, reason: '当前宿主未提供状态读写接口' };
    }
  }
  if (typeof hostStore?.getWidgetState === 'function') {
    let rawBefore;
    try {
      rawBefore = hostStore.getWidgetState(cleanWid);
    } catch (err) {
      return { ok: false, saveFailed: true, readonly: true, reason: `读取组件状态失败：${err?.message || '未知异常'}` };
    }
    const beforeObj = rawBefore && typeof rawBefore === 'object' && !Array.isArray(rawBefore) ? rawBefore : {};
    if (isBranchManagedWidget(cleanWid)) {
      const health = inspectRawMetadataHealth(cleanWid, beforeObj);
      if (!health.ok) {
        return {
          ok: false,
          readonly: true,
          futureVersion: Boolean(health.highVersion),
          validationFailed: Boolean(health.corrupted),
          reason: health.reason || '原档状态处于只读保护中',
        };
      }
      const branchRes = resolveBranchWidgetState({
        widgetId: cleanWid,
        hostDeps: hostStore,
        statData,
      });
      if (branchRes.classNum === 4) {
        return {
          ok: false,
          blocked: true,
          unconfirmedLegacy: true,
          reason: '检测到待确认的升级前旧档，请先在组件界面选择「接入当前分支」或「从当前分支重新开始」',
        };
      }
    }
    if (
      beforeObj.v2?.version !== undefined &&
      beforeObj.v2?.version !== null &&
      Number(beforeObj.v2.version) > SUPPORTED_V2_VERSION
    ) {
      return { ok: false, readonly: true, futureVersion: true, reason: `检测到高版本组件状态 v${beforeObj.v2.version}，已启用只读保护` };
    }
    if (beforeObj.v2?.rollbackReadonly === true) {
      return { ok: false, readonly: true, rollbackFrozen: true, reason: '当前组件处于回档只读保护状态' };
    }
    const existingCheck = assertValidWidgetState(beforeObj);
    if (!existingCheck.ok) {
      return { ok: false, readonly: true, validationFailed: true, reason: existingCheck.reason || '原档状态结构非法或超限' };
    }
    return { ok: true, beforeObj, existingCheck };
  }
  return { ok: true, beforeObj: {}, existingCheck: { ok: true, safe: {} } };
}

function projectSessionPersistedLedger(candidateLedger, chatId, widgetId, sessionId = '') {
  const projected = serializePersistedLedger(candidateLedger, chatId, widgetId);
  const cleanSid = sessionKeyOf(sessionId);
  if (!cleanSid) return projected;
  return {
    ...projected,
    active: projected.active.filter((a) => {
      const sc = actionScopesById.get(a.actionId);
      return !sc?.sessionId || sessionKeyOf(sc.sessionId) === cleanSid;
    }),
    receipts: projected.receipts.filter((r) => {
      const rsc = receiptScopesByActionId.get(r.actionId);
      if (rsc?.sessionId) return sessionKeyOf(rsc.sessionId) === cleanSid;
      const asc = actionScopesById.get(r.actionId);
      return !asc?.sessionId || sessionKeyOf(asc.sessionId) === cleanSid;
    }),
  };
}

function buildNextLedgerStateCandidate(
  beforeObj,
  existingCheck,
  cleanChat,
  cleanWid,
  projected,
  opId,
  consumedSidecarRecord = null
) {
  const prevReceipts = Array.isArray(beforeObj.v2?.actionLedger?.receipts)
    ? beforeObj.v2.actionLedger.receipts
    : [];
  const mergedReceipts = [...projected.receipts];
  const seenReceipts = new Set(mergedReceipts.map((r) => String(r?.actionId || '')));
  for (const r of prevReceipts) {
    const aid = String(r?.actionId || '').trim();
    if (aid && !seenReceipts.has(aid)) {
      mergedReceipts.push(clonePlain(r));
      seenReceipts.add(aid);
    }
  }
  const finalProjected = {
    ...projected,
    receipts: mergedReceipts.slice(-MAX_RECEIPTS_PER_QUEUE),
  };
  const prevV2 = beforeObj.v2 && typeof beforeObj.v2 === 'object' ? beforeObj.v2 : {};
  const prevRev = Number.isFinite(Number(prevV2.rev)) ? Number(prevV2.rev) : 0;
  const prevLastOpId = String(prevV2.lastOpId || '').trim();
  const nextRev = prevRev + 1;
  const hasMigratedV2 = Boolean(
    beforeObj.v2 &&
      typeof beforeObj.v2 === 'object' &&
      (Number(beforeObj.v2.version) >= SUPPORTED_V2_VERSION || beforeObj.v2.preMigrationBackup)
  );
  const nextV2 = {
    ...prevV2,
    version: prevV2.version ?? SUPPORTED_V2_VERSION,
    rev: nextRev,
    lastOpId: opId,
    ...(hasMigratedV2
      ? {}
      : {
          preMigrationBackup: {
            chatId: cleanChat,
            widgetId: cleanWid,
            legacyVersion: existingCheck.safe.version ?? 1,
            branch: '0',
            backedUpAt: Date.now(),
            raw: JSON.parse(JSON.stringify(existingCheck.safe)),
          },
        }),
    actionLedger: finalProjected,
    ...(consumedSidecarRecord
      ? { consumedSidecars: appendConsumedSidecarRecord(prevV2, consumedSidecarRecord) }
      : {}),
  };
  const nextState = {
    ...existingCheck.safe,
    v2: nextV2,
  };
  return { nextState, finalProjected, prevRev, prevLastOpId, nextRev };
}

const W02_GENERIC_SEND_SUCCESS_RE =
  /^(已即时发往诸天聊天群|已将 \d+ 条待结算传讯立即发往诸天群友|已即时向诸天群友征集最新悬赏|已向【.*】位面发出跨界摇人|传讯已记入|征集悬赏请求已记入|已将【.*】摇人邀约记入)/;

function extractReplyContentSpec(beforeObj, stagedObj) {
  const prevMsgs = Array.isArray(beforeObj?.messages) ? beforeObj.messages : [];
  const nextMsgs = Array.isArray(stagedObj?.messages) ? stagedObj.messages : [];
  const prevIds = new Set(prevMsgs.map((m) => String(m?.id || '')).filter(Boolean));
  const addedMessages = [];
  for (const m of nextMsgs) {
    if (!m || typeof m !== 'object') continue;
    const mid = String(m.id || '').trim();
    const txt = String(m.text || '').trim();
    if (!mid && !txt) continue;
    if (mid && prevIds.has(mid)) continue;
    if (!mid && prevMsgs.some((pm) => String(pm?.text || '').trim() === txt)) continue;
    addedMessages.push({ id: mid, text: txt });
  }
  const prevRefunds = Array.isArray(beforeObj?.pendingRefunds) ? beforeObj.pendingRefunds.length : 0;
  const nextRefunds = Array.isArray(stagedObj?.pendingRefunds) ? stagedObj.pendingRefunds.length : 0;
  const prevBounties = Array.isArray(beforeObj?.bounties) ? beforeObj.bounties : [];
  const nextBounties = Array.isArray(stagedObj?.bounties) ? stagedObj.bounties : [];
  const prevBountyIds = new Set(prevBounties.map((b) => String(b?.id || '')).filter(Boolean));
  const addedBounties = [];
  for (const b of nextBounties) {
    if (!b || typeof b !== 'object') continue;
    const bid = String(b.id || '').trim();
    const title = String(b.title || '').trim();
    if (!bid && !title) continue;
    if (bid && prevBountyIds.has(bid)) continue;
    if (!bid && prevBounties.some((pb) => String(pb?.title || '').trim() === title)) continue;
    addedBounties.push({ id: bid, title });
  }
  return {
    addedMessages,
    clearedAwaitingReply: stagedObj?.awaitingReply === false,
    clearedPendingRefunds: prevRefunds > 0 && nextRefunds === 0,
    addedBounties,
    addedBountiesCount: Math.max(0, nextBounties.length - prevBounties.length),
    minBountiesCount: nextBounties.length > prevBounties.length ? nextBounties.length : 0,
  };
}

const sameReport = (left, right) => stableJsonStr(left) === stableJsonStr(right);

function matchesReplyContentOnBucket(bucket, contentSpec, consumedIds = []) {
  if (!bucket || typeof bucket !== 'object') return false;
  if (contentSpec?.scan) {
    const { scan } = contentSpec;
    return bucket.v2?.lastOpId === scan.opId && bucket.v2?.rev === scan.rev &&
      reportsMatch(bucket, scan, sameReport);
  }
  if (contentSpec?.lingxiEcho && !bucket.echoLogs?.some(e =>
    e?.actionId === contentSpec.lingxiEcho.actionId && e.reply === contentSpec.lingxiEcho.reply)) return false;
  if (contentSpec?.clearedAwaitingReply && bucket.awaitingReply !== false) {
    return false;
  }
  if (Array.isArray(contentSpec?.addedMessages) && contentSpec.addedMessages.length > 0) {
    const msgs = Array.isArray(bucket.messages) ? bucket.messages : [];
    for (const expected of contentSpec.addedMessages) {
      const matched = msgs.some((m) => {
        if (!m || typeof m !== 'object') return false;
        const idOk = !expected.id || String(m.id || '') === expected.id;
        const textOk = !expected.text || String(m.text || '').trim() === expected.text;
        return idOk && textOk;
      });
      if (!matched) return false;
    }
  }
  if (Array.isArray(contentSpec?.addedBounties) && contentSpec.addedBounties.length > 0) {
    const bounties = Array.isArray(bucket.bounties) ? bucket.bounties : [];
    for (const expected of contentSpec.addedBounties) {
      const matched = bounties.some((b) => {
        if (!b || typeof b !== 'object') return false;
        const idOk = !expected.id || String(b.id || '') === expected.id;
        const titleOk = !expected.title || String(b.title || '').trim() === expected.title;
        return idOk && titleOk;
      });
      if (!matched) return false;
    }
  } else if (Number(contentSpec?.addedBountiesCount) > 0 && Number(contentSpec?.minBountiesCount) > 0) {
    const bounties = Array.isArray(bucket.bounties) ? bucket.bounties : [];
    if (bounties.length < Number(contentSpec.minBountiesCount)) {
      return false;
    }
  }
  if (contentSpec?.clearedPendingRefunds) {
    if (Array.isArray(bucket.pendingRefunds) && bucket.pendingRefunds.length > 0) {
      return false;
    }
  }
  const active = Array.isArray(bucket.v2?.actionLedger?.active) ? bucket.v2.actionLedger.active : [];
  for (const cid of Array.isArray(consumedIds) ? consumedIds : []) {
    if (active.some((a) => String(a?.actionId || '') === String(cid))) {
      return false;
    }
  }
  return true;
}

function emitDirectHostNotify(store, level, msg) {
  const cleanLevel = ['info', 'success', 'warning', 'error'].includes(level) ? level : 'info';
  const text = String(msg || '').trim();
  if (!text) return;
  if (typeof store?.notify === 'function') {
    try {
      store.notify(cleanLevel, text);
      return;
    } catch (err) {
      console.warn('[MysticEye] reply commit notify failed:', err);
    }
  }
  try {
    const t = typeof window !== 'undefined' ? window.toastr : null;
    if (t && typeof t[cleanLevel] === 'function') {
      t[cleanLevel](text, '浮生命晷');
    }
  } catch (err) {
    console.warn('[MysticEye] reply commit toastr failed:', err);
  }
}

async function executeAtomicReplyCommit({
  slot,
  widget,
  access,
  stagedState,
  contentSpec,
  consumedIds = [],
  deferredNotifications = [],
  idemKey = '',
  floorKey = '',
  payloadFingerprint = '',
  consumedSidecarRecord = null,
  maxAttempts = 2,
  isManualResave = false,
} = {}) {
  const cleanWid = String(slot?.widgetId || widget?.id || '').trim();
  const cleanChat = String(slot?.chatId || access?.context?.chatId || 'default').trim() || 'default';
  const sessionId = String(slot?.sessionId || sessionKeyOf(access?.context?.sessionId) || '').trim();
  const actionId = String(slot?.actionId || consumedIds[0] || '').trim();
  const requestId = String(slot?.requestId || '').trim();
  const hostPartition = String(slot?.hostPartition || '').trim();
  const originFloor = String(slot?.originFloor || 'latest');
  const originSwipe = String(slot?.originSwipe || '0');
  const store = resolveBoundHostStore(slot?.store, sessionId, cleanChat, cleanWid, consumedIds);
  const resolvedHostPartition = hostPartition || getHostPartitionId(store, slot?.statData || access?.stat, sessionId);
  const scopeKey = buildBridgeScopeKey({
    hostPartition: resolvedHostPartition,
    chatId: cleanChat,
    swipeId: originSwipe,
    widgetId: cleanWid,
  });
  const fallbackPartitionKey = buildWidgetPartitionKey({
    hostPartition: resolvedHostPartition,
    widgetId: cleanWid,
  });
  const scan = isDaoqu(widget) && contentSpec?.scan;
  const effConsumedRec = scan ? null : normalizeConsumedSidecarRecord(
    consumedSidecarRecord ||
      (payloadFingerprint
        ? {
            chatId: cleanChat,
            messageId: originFloor,
            swipeId: originSwipe,
            side: access?.context?.side || '',
            targetRef: access?.context?.targetRef || '',
            requestId,
            payloadFingerprint,
          }
        : null)
  );
  const targetIdsForMerge = Array.from(new Set([actionId, ...(Array.isArray(consumedIds) ? consumedIds : [])].filter(Boolean)));

  const finalizeConfirmed = (nextLedger, opId, rev, syncedFromDisk = false) => {
    actionLedger = mergeLedgerChanges(actionLedger, nextLedger, {
      chatId: cleanChat,
      widgetId: cleanWid,
      actionIds: targetIdsForMerge,
    });
    if (idemKey) {
      ingestedSidecarKeys.add(idemKey);
      if (ingestedSidecarKeys.size > 400) {
        const first = ingestedSidecarKeys.values().next().value;
        if (first) ingestedSidecarKeys.delete(first);
      }
    }
    if (floorKey && payloadFingerprint) {
      ingestedSidecarPayloads.set(floorKey, payloadFingerprint);
      if (ingestedSidecarPayloads.size > 400) {
        const firstFloor = ingestedSidecarPayloads.keys().next().value;
        if (firstFloor) ingestedSidecarPayloads.delete(firstFloor);
      }
    }
    if (actionId) clearUnconfirmedReplySnapshot(actionId);
    if (scan) {
      try {
        continueDaoquQueue(widget,access,store,actionId,scan);
      } catch (err) {
        console.warn('[MysticEye] scan continuation failed:', err);
        emitDirectHostNotify(store,'warning','本批已保存，下批未能入队，请重新确认目标。');
      }
    }
    notifyActionLedgerChanged('cleared', cleanWid, cleanChat);
    try {
      store?.onWidgetStateChanged?.(cleanWid);
    } catch (err) {
      console.warn('[MysticEye] reply commit refresh failed:', err);
    }
    for (const note of Array.isArray(deferredNotifications) ? deferredNotifications : []) {
      emitDirectHostNotify(store, note?.level || 'success', note?.msg || '');
    }
    return { ok: true, confirmed: true, opId, rev, syncedFromDisk,
      ...(scan ? {updatedCount:scan.changes.length} : {}) };
  };

  const failToNeedsReview = ({ reason = '已发出，回复未保存，请核对', cacheSnapshot = false, staleContext = false } = {}) => {
    const targetIds = Array.from(new Set([actionId, ...(Array.isArray(consumedIds) ? consumedIds : [])].filter(Boolean)));
    for (const tid of targetIds) {
      const liveAct = getActionById(actionLedger, tid);
      if (!liveAct) continue;
      if (liveAct.status === ACTION_STATUSES.SENDING || liveAct.status === ACTION_STATUSES.SETTLING) {
        const nr = markNeedsReview(actionLedger, {
          actionId: tid,
          requestId: requestId || liveAct.activeRequestId || '',
          reason,
        });
        if (nr.ok) actionLedger = nr.state;
      }
    }
    if (cacheSnapshot && actionId) {
      storeUnconfirmedReplySnapshot(actionId, {
        actionId,
        requestId,
        widgetId: cleanWid,
        chatId: cleanChat,
        sessionId,
        hostPartition: hostPartition || getHostPartitionId(store, slot?.statData || access?.stat, sessionId),
        originFloor,
        originSwipe,
        stagedState: clonePlain(stagedState),
        contentSpec: clonePlain(contentSpec),
        consumedIds: [...targetIds],
        deferredNotifications: clonePlain(deferredNotifications),
        idemKey,
        floorKey,
        payloadFingerprint,
        consumedSidecarRecord: effConsumedRec,
      });
    }
    if (!isManualResave) {
      armCrossBridgeSuccessSuppression(scopeKey, {
        reason: staleContext ? 'post-transport-stale' : 'post-transport-unconfirmed',
        messagePattern: W02_GENERIC_SEND_SUCCESS_RE,
        fallbackPartitionKey,
      });
    }
    if (!scan || !staleContext) emitDirectHostNotify(store, 'warning', reason);
    notifyActionLedgerChanged('needs_review', cleanWid, cleanChat);
    try {
      store?.onWidgetStateChanged?.(cleanWid);
    } catch (err) {
      console.warn('[MysticEye] reply unconfirmed refresh failed:', err);
    }
    return {
      ok: false,
      sentUnconfirmed: true,
      needsReview: true,
      staleContext,
      handledNeedsReview: true,
      reason,
    };
  };

  const validateOwnership = () => {
    const liveStat = typeof store?.getStatData === 'function' ? store.getStatData() : slot?.statData || access?.stat;
    if (isHostDestroyedForStore(store, liveStat, sessionId)) {
      return { ok: false, staleContext: true, reason: '宿主适配器已销毁，回复未保存，请核对' };
    }
    const ownerCheck = verifyStoreChatOwnership(store, cleanChat, sessionId);
    if (!ownerCheck.ok) {
      return { ok: false, staleContext: true, reason: '聊天上下文已切换，回复未保存，请核对' };
    }
    const liveHostRec = resolveHostRecord(store, liveStat, sessionId);
    const liveCtx = liveHostRec?.getStContext?.() || null;
    if (liveCtx) {
      const liveChat = String(
        liveHostRec?.getActiveChatId ? liveHostRec.getActiveChatId(liveCtx) : liveCtx.chatId || ''
      ).trim();
      if (liveChat && liveChat !== cleanChat) {
        return { ok: false, staleContext: true, reason: '已切换聊天，拒绝跨聊天写入回复，请核对' };
      }
      const latestMsg = Array.isArray(liveCtx.chat) && liveCtx.chat.length ? liveCtx.chat[liveCtx.chat.length - 1] : null;
      const liveSwipe = latestMsg && latestMsg.swipe_id !== undefined && latestMsg.swipe_id !== null ? String(latestMsg.swipe_id) : '';
      if (liveSwipe && originSwipe && liveSwipe !== originSwipe) {
        return { ok: false, staleContext: true, reason: '当前分支已变化，拒绝写入旧分支回复，请核对' };
      }
    }
    if (actionId) {
      const liveAct = getActionById(actionLedger, actionId);
      if (!liveAct) {
        return { ok: false, staleContext: true, reason: '原动作记录已不存在，拒绝写入回复，请核对' };
      }
      if (!isManualResave) {
        if (liveAct.status !== ACTION_STATUSES.SENDING) {
          return { ok: false, staleContext: true, reason: '原动作已非发送中状态，拒收迟到回包' };
        }
        if (requestId && liveAct.activeRequestId && liveAct.activeRequestId !== requestId) {
          return { ok: false, staleContext: true, reason: '回包尝试号已过期，拒收迟到回包' };
        }
      } else if (liveAct.status !== ACTION_STATUSES.NEEDS_REVIEW) {
        return { ok: false, staleContext: true, reason: '动作当前不处于待核对状态' };
      }
      if (scan) {
        const scope = actionScopesById.get(actionId);
        const current = resolveWidgetAccess(widget, liveStat, {side:scope?.side, targetCharName:scope?.target});
        if (!sameAccess(scope,current.context) || !current.panel || !current.context.inScene ||
            current.context.floor !== originFloor || current.context.swipe !== originSwipe ||
            !scan.changes.every(change => scanMembers(widget,current,scope.scanHead).some(member =>
              member.context.targetRef === change.access.context.targetRef && member.context.side === change.side))) {
          return { ok:false, staleContext:true, reason:'扫描对象或楼层已变化，已停止保存。' };
        }
      }
    }
    return { ok: true, liveStat, liveHostRec };
  };

  const preCheck = validateOwnership();
  if (!preCheck.ok) {
    return failToNeedsReview({ reason: preCheck.reason, cacheSnapshot: false, staleContext: true });
  }

  const targetIds = Array.from(new Set([actionId, ...(Array.isArray(consumedIds) ? consumedIds : [])].filter(Boolean)));
  const idSet = new Set(targetIds);
  let candidateLedger = actionLedger;
  if (isManualResave) {
    for (const tid of targetIds) {
      const liveAct = getActionById(candidateLedger, tid);
      if (liveAct && liveAct.status === ACTION_STATUSES.NEEDS_REVIEW) {
        const resolved = resolveNeedsReview(candidateLedger, {
          actionId: tid,
          resolution: 'confirm_settled',
          summary: '原回包已幂等重存确认',
          readbackEvidence: { verified: true, mode: 'idempotent-resave' },
        });
        if (resolved.ok) candidateLedger = resolved.state;
      }
    }
  }
  const nextLedgerRes = invalidateLedgerActions(
    candidateLedger,
    (item) => item.widgetId === cleanWid && item.chatId === cleanChat && idSet.has(item.actionId),
    'reply-persisted'
  );
  candidateLedger = nextLedgerRes.state;
  const projectedLedger = scan ? undefined : projectSessionPersistedLedger(candidateLedger, cleanChat, cleanWid, sessionId);

  const isRealHttpBrowser =
    typeof globalThis.location?.origin === 'string' && /^https?:\/\//i.test(globalThis.location.origin);
  const isDirectHostStore = Boolean(
    preCheck.liveHostRec &&
      (store?.setWidgetState === preCheck.liveHostRec.setL2WidgetState || isRealHttpBrowser)
  );

  let lastReason = '已发出，回复未保存，请核对';
  const attemptsLimit = Math.max(1, Math.min(2, Number(maxAttempts) || 1));

  for (let attemptIdx = 0; attemptIdx < attemptsLimit; attemptIdx += 1) {
    const own = validateOwnership();
    if (!own.ok) {
      return failToNeedsReview({ reason: own.reason, cacheSnapshot: false, staleContext: true });
    }

    // Before a bounded retry after a transient first failure, check disk once so a lost ack never double-writes
    if (attemptIdx > 0 || isManualResave) {
      const diskProbe = await readRealStWidgetBucketFromDisk(store, {
        widgetId: cleanWid,
        statData: own.liveStat,
        sessionId,
      });
      if (scan && !validateOwnership().ok) return failToNeedsReview({ staleContext:true });
      if (scan && diskProbe.supported) {
        if (!diskProbe.ok) return failToNeedsReview({cacheSnapshot:true, reason:'无法回读聊天存档，请稍后重存原结果。'});
        const current = store.getWidgetState(cleanWid) || {};
        const disk = diskProbe.bucket || {};
        if (!sameReport(current,disk)) {
          const candidate = scanCandidate(current,scan,sameReport);
          if (!candidate || !sameReport(clonePlain(candidate),disk)) {
            return failToNeedsReview({reason:'本地档案与存档已有其他差异，未覆盖新内容，请核对。'});
          }
        }
      }
      if (diskProbe.supported && diskProbe.ok && diskProbe.bucket && matchesReplyContentOnBucket(diskProbe.bucket, contentSpec, targetIds)) {
        try {
          if (scan) {
            if (!adoptVerifiedWidgetBucket(own.liveHostRec,cleanChat,cleanWid,diskProbe.bucket)) {
              return failToNeedsReview({staleContext:true});
            }
          } else {
            runWithoutDebouncedSave(() => store.setWidgetState(cleanWid, () => clonePlain(diskProbe.bucket)));
          }
        } catch (err) {
          console.warn('[MysticEye] sync disk bucket after lost ack warning:', err);
          if (scan) return failToNeedsReview({cacheSnapshot:true, reason:'已读到存档，但页面未能同步，请核对。'});
        }
        if (scan && !sameReport(store.getWidgetState(cleanWid),diskProbe.bucket)) {
          return failToNeedsReview({cacheSnapshot:true, reason:'已读到存档，但页面与存档不一致，请核对。'});
        }
        return finalizeConfirmed(
          candidateLedger,
          String(diskProbe.bucket.v2?.lastOpId || ''),
          Number(diskProbe.bucket.v2?.rev || 0),
          true
        );
      }
    }

    const writable = checkWidgetStateWritable(store, cleanChat, cleanWid, sessionId, own.liveStat);
    if (!writable.ok) {
      return failToNeedsReview({
        reason: writable.reason || '组件处于只读保护态，回复未保存，请核对',
        cacheSnapshot: false,
        staleContext: true,
      });
    }
    if (writable.memoryOnly) {
      try {
        store.setWidgetState(cleanWid, () => clonePlain(stagedState));
      } catch (err) {
        console.warn('[MysticEye] memory-only reply write warning:', err);
      }
      return finalizeConfirmed(candidateLedger, 'memory-only', 0, false);
    }

    const { beforeObj } = writable;
    const branchResForCommit = isBranchManagedWidget(cleanWid)
      ? resolveBranchWidgetState({ widgetId: cleanWid, hostDeps: store, statData: own.liveStat })
      : null;
    const effectiveBeforeForScan =
      scan && branchResForCommit?.isolated
        ? {
            ...clonePlain(branchResForCommit.state || {}),
            ...(beforeObj.v2 ? { v2: clonePlain(beforeObj.v2) } : {}),
            ...(beforeObj.floorSnapshots ? { floorSnapshots: clonePlain(beforeObj.floorSnapshots) } : {}),
          }
        : beforeObj;
    opSeq += 1;
    const opId = `reply-commit::${cleanWid}::${Date.now()}::${opSeq}`;
    const prevRev = Number.isFinite(Number(beforeObj.v2?.rev)) ? Number(beforeObj.v2.rev) : 0;
    const prevLastOpId = String(beforeObj.v2?.lastOpId || '').trim();
    const beforeStable = stableJsonStr(beforeObj);
    const nextRev = prevRev + 1;
    if (scan) Object.assign(scan,{rev:nextRev, opId, chatId:cleanChat, swipe:originSwipe});
    const baseState = scan ? scanCandidate(effectiveBeforeForScan,scan,sameReport) : clonePlain(stagedState);
    if (!baseState) return failToNeedsReview({ reason:'档案已有其他更新，未覆盖新内容，请核对。' });
    const prevV2 = beforeObj.v2 && typeof beforeObj.v2 === 'object' ? beforeObj.v2 : {};
    const mergedCandidate = scan ? baseState : {
      ...baseState,
      awaitingReply: false,
      awaitingSince: 0,
      v2: {
        ...prevV2,
        version: SUPPORTED_V2_VERSION,
        rev: nextRev,
        lastOpId: opId,
        updatedAt: Date.now(),
        actionLedger: projectedLedger,
        ...(effConsumedRec
          ? { consumedSidecars: appendConsumedSidecarRecord(prevV2, effConsumedRec) }
          : {}),
        ...(prevV2.preMigrationBackup || Number(prevV2.version) >= SUPPORTED_V2_VERSION
          ? {}
          : {
              preMigrationBackup: {
                widgetId: cleanWid,
                legacyVersion: beforeObj.version ?? 1,
                branch: originSwipe || '0',
                backedUpAt: Date.now(),
                keys: Object.keys(beforeObj).filter((k) => k !== 'v2').slice(0, 24),
              },
            }),
      },
    };
    if (cleanWid === 'tianming-zaohua-tai' && contentSpec?.lingxiEcho &&
        (beforeObj.v2?.lingxiIntent || beforeObj.v2?.lingxiReceipt?.actionId !== baseState.v2?.lingxiReceipt?.actionId ||
         !/^\d+$/.test(originFloor))) {
      return failToNeedsReview({ reason:'原楼层或灵阙记录已变化，请核对', cacheSnapshot:false, staleContext:true });
    }
    const checked = assertValidWidgetState(cleanWid === 'tianming-zaohua-tai' && contentSpec?.lingxiEcho
      ? recordLingxiEcho(beforeObj, mergedCandidate, cleanChat, originFloor, originSwipe, actionId)
      : mergedCandidate);
    if (!checked.ok) {
      return failToNeedsReview({
        reason: `回包状态校验失败（${checked.reason || '非法状态'}），请核对`,
        cacheSnapshot: false,
      });
    }

    const verifyDiskBucket = (bucket) =>
      (!scan || sameReport(bucket,checked.safe)) && matchesReplyContentOnBucket(bucket, contentSpec, targetIds) &&
      (!effConsumedRec || hasPersistedConsumedSidecar(bucket, effConsumedRec));
    let boundaryConflict = false;
    const captureInfo = runWithHostSaveCapture(store, {
      widgetId: cleanWid,
      statData: own.liveStat,
      sessionId,
      opId,
      originChatId: cleanChat,
      originSwipe,
      writeFn: () =>
        store.setWidgetState(cleanWid, (liveCurrent) => {
          const liveObj = liveCurrent && typeof liveCurrent === 'object' && !Array.isArray(liveCurrent) ? liveCurrent : {};
          const liveRev = Number.isFinite(Number(liveObj.v2?.rev)) ? Number(liveObj.v2.rev) : 0;
          const liveOp = String(liveObj.v2?.lastOpId || '').trim();
          if (liveRev !== prevRev || liveOp !== prevLastOpId || stableJsonStr(liveObj) !== beforeStable) {
            boundaryConflict = true;
            return liveCurrent;
          }
          return checked.safe;
        }),
    });

    if (boundaryConflict) {
      lastReason = '写入边界发生并发变更，请核对';
      continue;
    }

    const saveAck = await awaitCapturedHostSave(captureInfo, {
      expectedChatId: cleanChat,
      requireStrongConfirmation: true,
      requireSaveCapability: isDirectHostStore || Boolean(scan && own.liveHostRec),
      forceDiskReadback: true,
      expectedRev: nextRev,
      verifyDiskBucket,
    });

    if (!saveAck.ok) {
      if (saveAck.destroyed || saveAck.chatChanged) {
        return failToNeedsReview({
          reason: saveAck.reason || '上下文已变更，回复未保存，请核对',
          cacheSnapshot: false,
          staleContext: true,
        });
      }
      lastReason = '已发出，回复未保存，请核对';
      continue;
    }

    // Memory readback check (guards offline harnesses and race mutations)
    const rb = verifyLedgerReadback(store, cleanWid, nextRev, opId, scan ? prevV2.actionLedger : projectedLedger, null);
    if (
      !rb.ok ||
      !verifyDiskBucket(rb.readback)
    ) {
      captureInfo.rollbackIfOwned();
      lastReason = '已发出，回复未保存，请核对';
      continue;
    }

    // Final post-save ownership check before announcing completion
    const postOwn = validateOwnership();
    if (!postOwn.ok) {
      captureInfo.rollbackIfOwned();
      return failToNeedsReview({ reason: postOwn.reason, cacheSnapshot: false, staleContext: true });
    }

    if (branchResForCommit?.isolated) {
      recordLightCoreGovernanceOnWrite({
        widgetId: cleanWid,
        hostDeps: store,
        statData: own.liveStat,
        source: 'reply-commit',
      });
      const floorSnapshot =
        cleanWid === 'daoqu-yudie'
          ? {
              reports: clonePlain(checked.safe?.reports || {}),
              clearedKeys: clonePlain(checked.safe?.clearedKeys || {}),
              syncStamp: Date.now(),
            }
          : clonePlain(checked.safe);
      if (floorSnapshot && typeof floorSnapshot === 'object') {
        delete floorSnapshot.v2;
        delete floorSnapshot.floorSnapshots;
      }
      const pfSync = await syncWidgetSnapshotToParallelFloor({
        widgetId: cleanWid,
        snapshot: floorSnapshot,
        hostDeps: store,
        statData: own.liveStat,
        silentSelfRefresh: true,
      });
      if (!pfSync.ok && !pfSync.passthrough) {
        captureInfo.rollbackIfOwned();
        return failToNeedsReview({
          reason: pfSync.reason || '回复已返回，但楼层分支变量同步未确认，请核对',
          cacheSnapshot: true,
          staleContext: pfSync.status === 'stale',
        });
      }
    }

    return finalizeConfirmed(candidateLedger, opId, nextRev, false);
  }

  return failToNeedsReview({ reason: lastReason, cacheSnapshot: true, staleContext: false });
}

function verifyLedgerReadback(store, cleanWid, nextRev, opId, finalProjected, verifyLedger) {
  let readback;
  try {
    readback = store.getWidgetState(cleanWid);
  } catch (err) {
    return { ok: false, saveFailed: true, readbackMismatch: true, reason: `状态回读失败：${err?.message || '未知异常'}` };
  }
  const revOk = Number(readback?.v2?.rev) === nextRev;
  const opOk = String(readback?.v2?.lastOpId || '').trim() === opId;
  const ledgerOk = stableJsonStr(readback?.v2?.actionLedger) === stableJsonStr(finalProjected);
  const customOk = typeof verifyLedger === 'function' ? verifyLedger(readback?.v2?.actionLedger) !== false : true;
  if (!revOk || !opOk || !ledgerOk || !customOk) {
    return { ok: false, saveFailed: true, readbackMismatch: true, reason: '状态落盘回读校验不一致' };
  }
  return { ok: true, readback };
}

async function commitDurableActionLedgerAsync(hostStore, {
  chatId,
  widgetId,
  sessionId = '',
  candidateLedger = actionLedger,
  opTag = 'ledger',
  statData = null,
  actionIds = [],
  requireStrongConfirmation = false,
  requireSaveCapability = false,
  verifyLedger = null,
  abortFromSnapshot = null,
} = {}) {
  const cleanWid = String(widgetId || '').trim();
  const cleanChat = String(chatId || 'default').trim() || 'default';
  const store = resolveBoundHostStore(hostStore, sessionId, cleanChat, cleanWid, actionIds);

  const writable = checkWidgetStateWritable(store, cleanChat, cleanWid, sessionId, statData);
  if (!writable.ok) return writable;

  // Restricted widgets (03/04/08/09/16) or memory-only bridges keep unsettled actions in memory only
  if (restrictedWidget(cleanWid)) {
    return { ok: true, restrictedMemoryOnly: true, persistenceStatus: 'memory_only' };
  }
  if (writable.memoryOnly) {
    return { ok: true, memoryOnly: true, persistenceStatus: 'memory_only' };
  }

  const ownerCheck = verifyStoreChatOwnership(store, cleanChat, sessionId);
  if (!ownerCheck.ok) return ownerCheck;

  const { beforeObj, existingCheck } = writable;
  if (beforeObj.v2?.actionLedger?.chatId && String(beforeObj.v2.actionLedger.chatId) !== cleanChat) {
    return { ok: false, chatMismatch: true, reason: '存档账本聊天归属不匹配' };
  }

  const beforeStable = stableJsonStr(beforeObj);
  if (abortFromSnapshot !== null && beforeStable !== abortFromSnapshot) {
    return { ok: false, conflict: true, reason: '中止前组件存档已变化' };
  }
  // The live queue may already have invalidated another batch on swipe. Aborting
  // this one is a deletion from the checked host snapshot, never a full re-projection.
  const projected = abortFromSnapshot === null
    ? projectSessionPersistedLedger(candidateLedger, cleanChat, cleanWid, sessionId)
    : {
        ...beforeObj.v2.actionLedger,
        active: beforeObj.v2.actionLedger.active.filter((a) => !actionIds.includes(a.actionId)),
        receipts: beforeObj.v2.actionLedger.receipts ?? [],
      };
  if (projected.active.length === 0 && projected.receipts.length === 0 && !beforeObj.v2?.actionLedger) {
    return { ok: true, noop: true, persistenceStatus: 'confirmed' };
  }

  opSeq += 1;
  const opId = `${opTag}::${cleanWid}::${Date.now()}::${opSeq}`;
  const { nextState, finalProjected, prevRev, prevLastOpId, nextRev } = buildNextLedgerStateCandidate(
    beforeObj,
    existingCheck,
    cleanChat,
    cleanWid,
    projected,
    opId
  );
  if (cleanWid === 'tianming-zaohua-tai') nextState.v2.lingxiOutbox = lingxiOutbox(finalProjected.active, candidateLedger);
  const checked = assertValidWidgetState(nextState);
  if (!checked.ok) {
    return { ok: false, saveFailed: true, validationFailed: true, reason: checked.reason || '候选状态超限或非法' };
  }

  let boundaryConflict = false;
  const captureInfo = runWithHostSaveCapture(store, {
    widgetId: cleanWid,
    statData: statData || ownerCheck.stat || null,
    sessionId,
    opId,
    originChatId: cleanChat,
    writeFn: () =>
      store.setWidgetState(cleanWid, (liveCurrent) => {
        const liveObj = liveCurrent && typeof liveCurrent === 'object' && !Array.isArray(liveCurrent) ? liveCurrent : {};
        const liveRev = Number.isFinite(Number(liveObj.v2?.rev)) ? Number(liveObj.v2.rev) : 0;
        const liveOp = String(liveObj.v2?.lastOpId || '').trim();
        if (liveRev !== prevRev || liveOp !== prevLastOpId || stableJsonStr(liveObj) !== beforeStable) {
          boundaryConflict = true;
          return liveCurrent;
        }
        return checked.safe;
      }),
  });

  if (boundaryConflict) {
    return { ok: false, conflict: true, saveFailed: true, reason: '写入边界发生并发变更' };
  }

  const saveAck = await awaitCapturedHostSave(captureInfo, {
    expectedChatId: cleanChat,
    requireStrongConfirmation,
    requireSaveCapability,
  });
  if (!saveAck.ok) {
    return saveAck;
  }

  const rb = verifyLedgerReadback(store, cleanWid, nextRev, opId, finalProjected, verifyLedger);
  if (!rb.ok) {
    captureInfo.rollbackIfOwned();
    return rb;
  }
  return { ok: true, rev: nextRev, opId, persistenceStatus: saveAck.persistenceStatus, readback: rb.readback };
}

function commitDurableActionLedgerSync(hostStore, {
  chatId,
  widgetId,
  sessionId = '',
  candidateLedger = actionLedger,
  opTag = 'ledger-sync',
  statData = null,
  actionIds = [],
  verifyLedger = null,
  consumedSidecarRecord = null,
} = {}) {
  const cleanWid = String(widgetId || '').trim();
  const cleanChat = String(chatId || 'default').trim() || 'default';
  const store = resolveBoundHostStore(hostStore, sessionId, cleanChat, cleanWid, actionIds);

  const writable = checkWidgetStateWritable(store, cleanChat, cleanWid, sessionId, statData);
  if (!writable.ok) return writable;

  if (restrictedWidget(cleanWid)) {
    return { ok: true, restrictedMemoryOnly: true, persistenceStatus: 'memory_only' };
  }
  if (writable.memoryOnly) {
    return { ok: true, memoryOnly: true, persistenceStatus: 'memory_only' };
  }

  const ownerCheck = verifyStoreChatOwnership(store, cleanChat, sessionId);
  if (!ownerCheck.ok) return ownerCheck;

  const { beforeObj, existingCheck } = writable;
  if (beforeObj.v2?.actionLedger?.chatId && String(beforeObj.v2.actionLedger.chatId) !== cleanChat) {
    return { ok: false, chatMismatch: true, reason: '存档账本聊天归属不匹配' };
  }

  const projected = projectSessionPersistedLedger(candidateLedger, cleanChat, cleanWid, sessionId);
  if (
    projected.active.length === 0 &&
    projected.receipts.length === 0 &&
    !beforeObj.v2?.actionLedger &&
    !consumedSidecarRecord
  ) {
    return { ok: true, noop: true, persistenceStatus: 'confirmed' };
  }

  opSeq += 1;
  const opId = `${opTag}::${cleanWid}::${Date.now()}::${opSeq}`;
  const beforeStable = stableJsonStr(beforeObj);
  const { nextState, finalProjected, prevRev, prevLastOpId, nextRev } = buildNextLedgerStateCandidate(
    beforeObj,
    existingCheck,
    cleanChat,
    cleanWid,
    projected,
    opId,
    consumedSidecarRecord
  );
  if (cleanWid === 'tianming-zaohua-tai') nextState.v2.lingxiOutbox = lingxiOutbox(finalProjected.active, candidateLedger);
  const checked = assertValidWidgetState(nextState);
  if (!checked.ok) {
    return { ok: false, saveFailed: true, validationFailed: true, reason: checked.reason || '候选状态超限或非法' };
  }

  let boundaryConflict = false;
  const captureInfo = runWithHostSaveCapture(store, {
    widgetId: cleanWid,
    statData: statData || ownerCheck.stat || null,
    sessionId,
    opId,
    originChatId: cleanChat,
    writeFn: () =>
      store.setWidgetState(cleanWid, (liveCurrent) => {
        const liveObj = liveCurrent && typeof liveCurrent === 'object' && !Array.isArray(liveCurrent) ? liveCurrent : {};
        const liveRev = Number.isFinite(Number(liveObj.v2?.rev)) ? Number(liveObj.v2.rev) : 0;
        const liveOp = String(liveObj.v2?.lastOpId || '').trim();
        if (liveRev !== prevRev || liveOp !== prevLastOpId || stableJsonStr(liveObj) !== beforeStable) {
          boundaryConflict = true;
          return liveCurrent;
        }
        return checked.safe;
      }),
  });

  if (boundaryConflict) {
    return { ok: false, conflict: true, saveFailed: true, reason: '写入边界发生并发变更' };
  }
  if (captureInfo.writeError || captureInfo.captured.syncError) {
    captureInfo.rollbackIfOwned();
    return {
      ok: false,
      saveFailed: true,
      reason: `保存组件状态失败：${(captureInfo.writeError || captureInfo.captured.syncError)?.message || '未知异常'}`,
    };
  }
  const rb = verifyLedgerReadback(store, cleanWid, nextRev, opId, finalProjected, verifyLedger);
  if (!rb.ok) {
    captureInfo.rollbackIfOwned();
    return rb;
  }
  return { ok: true, rev: nextRev, opId, readback: rb.readback };
}

function syncDurableActionLedger(hostStore, chatId, widgetId, sessionId = '', actionIds = [], consumedSidecarRecord = null) {
  return commitDurableActionLedgerSync(hostStore, {
    chatId,
    widgetId,
    sessionId,
    candidateLedger: actionLedger,
    opTag: 'sync',
    actionIds,
    consumedSidecarRecord,
  });
}

function validateAndRebuildW02MessageRefs(rawState, messageRefs) {
  if (!Array.isArray(messageRefs) || !messageRefs.length) {
    return { ok: false, reason: '缺少合并传讯来源引用' };
  }
  if (!rawState || !Array.isArray(rawState.messages) || !rawState.messages.length) {
    return { ok: false, reason: '合并传讯的原始消息来源缺失，已拦截重发，请核对' };
  }
  const byId = new Map();
  for (const m of rawState.messages) {
    if (m && typeof m === 'object' && m.id) byId.set(String(m.id), m);
  }
  const parts = [];
  for (const ref of messageRefs) {
    const msg = byId.get(String(ref));
    if (!msg) {
      return { ok: false, missingRef: String(ref), reason: '合并传讯的原始消息来源缺失，已拦截重发，请核对' };
    }
    if (msg.isSelf !== true) {
      return { ok: false, foreignRef: String(ref), reason: '合并传讯的来源归属已变更（非本人消息），已拦截重发，请核对' };
    }
    const txt = String(msg.text || '').trim();
    if (!txt) {
      return { ok: false, emptyRef: String(ref), reason: '合并传讯的原始消息正文为空，已拦截重发，请核对' };
    }
    parts.push(txt);
  }
  const text =
    parts.length === 1
      ? parts[0]
      : `【诸天聊天群积压传讯汇总（共${parts.length}条）】${parts.map((t, i) => `${i + 1}. ${t}`).join('；')}`;
  return { ok: true, text };
}

// An overflow action belongs to the swipe of its source message, not the
// swipe of the most recent reply. Missing history must not authorize a send.
function matchesActionOrigin(item, context, chat) {
  const origin = String(item.messageId ?? '').trim();
  const current = String(context.floor ?? '').trim();
  const swipe = String(item.swipeId ?? '').trim();
  if (!chat) {
    // Standalone bridges have only the current snapshot, without ST history.
    return (!origin || origin === 'latest' || !current || origin === current) &&
      (!swipe || context.swipe == null || swipe === String(context.swipe));
  }
  if (!/^\d+$/.test(origin) || !/^\d+$/.test(current) || Number(origin) > Number(current)) return false;
  const source = chat[Number(origin)];
  if (!source || typeof source !== 'object' || Array.isArray(source) || source.is_user) return false;
  if (source.swipes?.length > 1 && (source.swipe_id == null || !swipe)) return false;
  return String(source.swipe_id ?? 0) === (swipe || '0');
}

function actionOriginChat(access, store = null) {
  const { hostRecord, ctx, liveChatId, destroyed } = getHostContextForStore(
    store, access.stat, access.context.sessionId
  );
  if (!hostRecord && !destroyed) return null;
  return liveChatId === access.context.chatId && Array.isArray(ctx?.chat) ? ctx.chat : [];
}

function hydrateWidgetLedgerFromHost(hostStore, access, widgetId) {
  const cleanWid = String(widgetId || '').trim();
  const chatId = String(access?.context?.chatId || 'default').trim() || 'default';
  const sessionId = sessionKeyOf(access?.context?.sessionId);
  if (!cleanWid || typeof hostStore?.getWidgetState !== 'function') return;
  if (restrictedWidget(cleanWid)) return;
  if (shouldBlockUnconfirmedLegacyHydration({ widgetId: cleanWid, hostDeps: hostStore, statData: access?.stat })) {
    return;
  }

  let hydratedSet = hydratedByStoreFn.get(hostStore.getWidgetState);
  if (!hydratedSet) {
    hydratedSet = new Set();
    hydratedByStoreFn.set(hostStore.getWidgetState, hydratedSet);
  }
  const hKey = JSON.stringify([sessionId, chatId, cleanWid]);
  if (hydratedSet.has(hKey)) return;
  try {
    const raw = hostStore.getWidgetState(cleanWid);
    const persisted = raw?.v2?.actionLedger;
    if (!persisted || typeof persisted !== 'object') return;
    if (persisted.chatId && String(persisted.chatId) !== chatId) return;
    hydratedSet.add(hKey);
    const chat = actionOriginChat(access, hostStore);
    const rawActive = Array.isArray(persisted.active) ? persisted.active : [];
    const filteredActive = rawActive.filter((item) => {
      if (!item || typeof item !== 'object') return false;
      // Unconfirmed writes still need manual review, even on another swipe.
      return item.status === ACTION_STATUSES.SENDING ||
        item.status === ACTION_STATUSES.SETTLING ||
        item.status === ACTION_STATUSES.NEEDS_REVIEW ||
        item.externalWriteRisk === true ||
        matchesActionOrigin(item, access.context, chat);
    });
    actionLedger = hydratePersistedLedger(
      actionLedger,
      { ...persisted, active: filteredActive },
      { chatId, widgetId: cleanWid }
    );
    if (access?.context) {
      for (const item of filteredActive) {
        const aid = String(item?.actionId || '').trim();
        if (!aid) continue;
        const itemSwipe =
          item.swipeId !== undefined && item.swipeId !== null ? String(item.swipeId).trim() : '';
        if (!actionScopesById.has(aid)) {
          actionScopesById.set(aid, {
            ...accessToken(access.context),
            floor: item.messageId || access.context.floor,
            swipe: itemSwipe !== '' ? itemSwipe : (access.context.swipe ?? '0'),
            presence: false,
            permission: access.context.permission,
            ids: Array.isArray(item.sourceIds) && item.sourceIds.length ? [...item.sourceIds] : [...access.main],
          });
        }
        if (!actionStoreById.has(aid) && typeof hostStore.setWidgetState === 'function') {
          actionStoreById.set(aid, hostStore);
        }
        if (cleanWid === 'tianming-zaohua-tai' && item.kind === 'zaohua-resonance') {
          const act = actionLedger.actionsById[aid];
          if (act && !act.record?.text) {
            const message = restoreLingxiMessage(raw, item);
            if (message) act.record = { ...act.record, ...message };
            else if (act.status === ACTION_STATUSES.QUEUED) {
              act.status = ACTION_STATUSES.NEEDS_REVIEW;
              act.lastError = '传念原文缺失，请核对旧档，未自动发送';
            }
          }
        }
        if (cleanWid === 'xiuzhen-chat-group' && Array.isArray(item.messageRefs) && item.messageRefs.length > 0) {
          const act = actionLedger.actionsById[aid];
          if (act && (!act.record?.text || !String(act.record.text).trim())) {
            const rebuilt = validateAndRebuildW02MessageRefs(raw, item.messageRefs);
            if (rebuilt.ok && rebuilt.text) {
              act.record = { ...(act.record || {}), text: rebuilt.text, kind: act.kind || 'flush-pending' };
            }
          }
        }
      }
      for (const rec of Array.isArray(persisted.receipts) ? persisted.receipts : []) {
        const aid = String(rec?.actionId || '').trim();
        if (aid && !receiptScopesByActionId.has(aid)) {
          receiptScopesByActionId.set(aid, {
            sessionId,
            chatId,
            widgetId: cleanWid,
            side: String(rec.side || access.context.side || 'user'),
            targetRef: String(rec.targetRef || ''),
          });
        }
      }
    }
  } catch (err) {
    console.warn('[MysticEye]', err);
  }
}

export function hydrateHostWidgetsForStatData(statData, { side = 'user', targetCharName = '', widgetId = '', hostAdapter = null } = {}) {
  const info = snapshotAccess(sourceStat(statData));
  const sessionId = sessionKeyOf(info?.sessionId);
  const hostRec = getHostByStatData(statData);
  const getWidgetState = hostAdapter?.getL2WidgetState || hostRec?.getL2WidgetState || null;
  const setWidgetState = hostAdapter?.setL2WidgetState || hostRec?.setL2WidgetState || null;
  if (typeof getWidgetState === 'function') {
    const store = { getWidgetState, setWidgetState, getStatData: () => statData };
    for (const w of listL2Widgets({ side: 'all' })) {
      if (!w || w.enabled === false) continue;
      if (widgetId && w.id !== widgetId) continue;
      if (restrictedWidget(w.id)) continue;
      const access = resolveWidgetAccess(w, statData, {
        side,
        actualSide: side,
        targetCharName: side === 'char' ? targetCharName : '',
        charName: side === 'char' ? targetCharName : '',
      });
      if (access?.panel) {
        hydrateWidgetLedgerFromHost(store, access, w.id);
      }
    }
  }
  return { sessionId, chatId: String(info?.chatId || 'default') };
}

export function isWidgetAttemptLive(widgetId, requestId, chatId = '', sessionId = '') {
  const cleanWid = String(widgetId || '').trim();
  const cleanReq = String(requestId || '').trim();
  if (!cleanWid || !cleanReq) return false;
  let att = getAttemptById(actionLedger, cleanReq);
  if (!att || att.widgetId !== cleanWid) {
    att = Object.values(actionLedger.attemptsById || {}).find(
      (a) => a && a.widgetId === cleanWid && (a.requestId === cleanReq || a.networkRequestId === cleanReq) && a.status === 'sending'
    ) || null;
  }
  if (!att) {
    // Allow 1B legacy direct call ONLY when requestId is a queued actionId with zero formal attempts
    if (cleanReq.startsWith('act_')) {
      const act = getActionById(actionLedger, cleanReq);
      if (
        act &&
        act.widgetId === cleanWid &&
        (!chatId || act.chatId === String(chatId)) &&
        act.status === ACTION_STATUSES.QUEUED &&
        !act.hasExternalAttempt &&
        (!act.attemptIds || act.attemptIds.length === 0)
      ) {
        const sc = actionScopesById.get(act.actionId);
        if (!sessionId || !sc?.sessionId || sessionKeyOf(sc.sessionId) === sessionKeyOf(sessionId)) {
          return true;
        }
      }
    }
    return false;
  }
  if (att.status !== 'sending') return false;
  if (chatId && att.chatId !== String(chatId)) return false;
  return (att.actionIds || []).some((aid) => {
    const act = actionLedger.actionsById[aid];
    if (!act || act.status !== ACTION_STATUSES.SENDING || act.activeRequestId !== att.requestId) return false;
    const sc = actionScopesById.get(aid);
    if (sessionId && sc?.sessionId && sessionKeyOf(sc.sessionId) !== sessionKeyOf(sessionId)) return false;
    return true;
  });
}

function projectPendingRecord(action) {
  if (!action || typeof action !== 'object') return null;
  const base = action.record && typeof action.record === 'object' ? clonePlain(action.record) : {};
  const attempt = actionLedger.attemptsById[action.activeRequestId];
  return {
    ...base,
    ...(action.widgetId === 'daoqu-yudie' && action.status === ACTION_STATUSES.SENDING &&
        attempt?.channel === 'main-chat' && attempt.injected === false ? { awaitingMainSend:true } : {}),
    ...(action.widgetId === 'daoqu-yudie' && action.status === ACTION_STATUSES.RETRYABLE &&
        action.allowedChannel === 'main-chat' ? { lastError:action.lastError } : {}),
    id: action.actionId,
    actionId: action.actionId,
    widgetId: action.widgetId,
    chatId: action.chatId,
    status: action.status,
    revision: action.revision,
    activeRequestId: action.activeRequestId || '',
    timestamp: action.createdAt,
  };
}

function listRawWidgetActions(widgetId, chatId = null) {
  return getAllActiveActionsForWidget(actionLedger, widgetId, chatId);
}

function invalidateWidgetLifecycleActions(widgetId, reason = 'widget-lifecycle') {
  const cleanId = String(widgetId || '').trim();
  if (!cleanId) return;
  const res = invalidateLedgerActions(actionLedger, (item) => item.widgetId === cleanId, reason);
  actionLedger = res.state;
}

let globalDebugForceUnlock = false;
let registryVersion = 0;

/**
 * Monotonically increasing counter bumped on every widget registry mutation
 * (register / unregister / clear / enable-toggle) so HUD signature builders can
 * detect registry changes in O(1) without rebuilding descriptor digests.
 */
export function getL2RegistryVersion() {
  return registryVersion;
}

function clonePlain(val) {
  if (val === null || val === undefined || typeof val !== 'object') return val;
  try {
    return JSON.parse(JSON.stringify(val));
  } catch (err) {
    console.warn('[L2WidgetRegistry] clonePlain fallback:', err);
    return val;
  }
}

function readRawWidgetState(hostDeps, widgetId) {
  if (typeof hostDeps?.getWidgetStateRaw === 'function') {
    return hostDeps.getWidgetStateRaw(widgetId);
  }
  if (typeof hostDeps?.getWidgetState === 'function') {
    return hostDeps.getWidgetState(widgetId);
  }
  return {};
}

function readEffectiveWidgetState(hostDeps, widgetId, statData = null) {
  if (!isBranchManagedWidget(widgetId)) {
    return readRawWidgetState(hostDeps, widgetId);
  }
  return resolveBranchWidgetState({ widgetId, hostDeps, statData }).state;
}

function stableSerializeSidecarPayload(val) {
  if (val === null || val === undefined) return String(val);
  if (typeof val !== 'object') return JSON.stringify(val);
  if (Array.isArray(val)) {
    return `[${val.map((item) => stableSerializeSidecarPayload(item)).join(',')}]`;
  }
  const keys = Object.keys(val).sort();
  return `{${keys
    .map((k) => `${JSON.stringify(k)}:${stableSerializeSidecarPayload(val[k])}`)
    .join(',')}}`;
}

function notifyRegistryChanged(type, id) {
  for (const fn of registryListeners) {
    try {
      fn({ type, id });
    } catch (err) {
      console.warn('[L2WidgetRegistry] registry listener error:', err);
    }
  }
}

/**
 * Normalizes `schemaHint` (or cross-repo alias `schema`):
 * strings are trimmed; objects/arrays are safely serialized to compact JSON.
 * @param {any} rawSchema
 * @returns {string}
 */
export function normalizeSchemaHintValue(rawSchema) {
  if (typeof rawSchema === 'string') return rawSchema.trim();
  if (rawSchema && typeof rawSchema === 'object') {
    try {
      return JSON.stringify(rawSchema);
    } catch {
      return '';
    }
  }
  return '';
}

/**
 * Normalizes cross-repo `promptSpec` declarations (accepting both canonical keys and aliases:
 * `trigger -> triggerMode`, `schema -> schemaHint`, `template -> content`).
 * @param {any} rawSpec
 * @param {{ defaultTriggerMode?: 'on_demand' | 'when_unlocked' }} [opts]
 */
export function normalizeWidgetPromptSpec(rawSpec, opts = {}) {
  if (!rawSpec || typeof rawSpec !== 'object' || Array.isArray(rawSpec)) return null;
  const rawTrigger = String(
    rawSpec.triggerMode !== undefined ? rawSpec.triggerMode : rawSpec.trigger ?? ''
  )
    .trim()
    .toLowerCase();
  let triggerMode = opts.defaultTriggerMode === 'when_unlocked' ? 'when_unlocked' : 'on_demand';
  if (rawTrigger === 'when_unlocked' || rawTrigger === 'unlocked' || rawTrigger === 'always') {
    triggerMode = 'when_unlocked';
  } else if (rawTrigger === 'on_demand' || rawTrigger === 'demand' || rawTrigger === 'pending') {
    triggerMode = 'on_demand';
  }

  const rawInject = String(
    rawSpec.injectMode !== undefined ? rawSpec.injectMode : rawSpec.inject ?? ''
  )
    .trim()
    .toLowerCase();
  const injectMode =
    rawInject === 'standalone_depth' || rawInject === 'standalone' || rawInject === 'at_depth'
      ? 'standalone_depth'
      : 'protocol_merge';

  const rawScope = String(rawSpec.scope || '').trim().toLowerCase();
  const scope =
    rawScope === 'chat' || rawScope === 'main-chat'
      ? 'chat'
      : rawScope === 'extra' || rawScope === 'extra-api' || rawScope === 'extra-model'
        ? 'extra'
        : 'both';

  const rawRole = String(rawSpec.role || '').trim().toLowerCase();
  const role = rawRole === 'user' ? 'user' : 'system';

  const rawDepth = Number(rawSpec.depth);
  const depth = Number.isFinite(rawDepth) ? Math.max(0, Math.min(20, Math.round(rawDepth))) : 1;

  const content =
    typeof rawSpec.content === 'string'
      ? rawSpec.content
      : typeof rawSpec.template === 'string'
        ? rawSpec.template
        : '';

  const schemaHint = normalizeSchemaHintValue(
    rawSpec.schemaHint !== undefined ? rawSpec.schemaHint : rawSpec.schema
  );

  const rawTier = String(rawSpec.tier || '').trim().toUpperCase();
  const tier = ['S0', 'S1', 'S2'].includes(rawTier) ? rawTier : '';
  return {
    enabled: rawSpec.enabled !== false,
    tier,
    triggerMode,
    injectMode,
    scope,
    role,
    depth,
    content,
    template: content,
    schemaHint,
    buildContext: typeof rawSpec.buildContext === 'function' ? rawSpec.buildContext : null,
    hasRelevantChange: typeof rawSpec.hasRelevantChange === 'function' ? rawSpec.hasRelevantChange : null,
  };
}

/**
 * Synthesizes the default managed prompt config for any registered L2Widget:
 *  - `promptSpec` present (`promptOrigin === 'promptSpec'`): STRICTLY uses `promptSpec`
 *    (never duplicates legacy `buildPromptHint` unless user's template explicitly references `{{widget_legacy_hint}}`).
 *  - Legacy-only (`sidecarSpec.buildPromptHint` without `promptSpec`): defaults to `when_unlocked`
 *    and `content: '{{widget_legacy_hint}}'` for 100% backward compatibility.
 *  - Pure UI widget (`promptOrigin === 'none'`): listed with empty template (`on_demand`) so users
 *    can author a custom prompt gated by its fortune at any time.
 * @param {any} widget
 */
export function buildDefaultWidgetPromptConfig(widget) {
  const widgetId = String(widget?.id || '').trim();
  if (widget?.promptSpec && typeof widget.promptSpec === 'object') {
    const spec = widget.promptSpec;
    let defaultContent = typeof spec.content === 'string' ? spec.content : '';
    if (!defaultContent.trim()) {
      const parts = [];
      if (typeof spec.buildContext === 'function') {
        parts.push('{{widget_context}}');
      }
      parts.push('待结算动作：{{widget_pending}}');
      if (spec.schemaHint) {
        parts.push('返回 JSON 结构：{{widget_schema}}');
      }
      defaultContent = parts.join('\n');
    }
    return {
      widgetId,
      enabled: spec.enabled !== false,
      triggerMode: VALID_WIDGET_PROMPT_TRIGGERS.includes(spec.triggerMode)
        ? spec.triggerMode
        : 'on_demand',
      injectMode: VALID_WIDGET_PROMPT_INJECT_MODES.includes(spec.injectMode)
        ? spec.injectMode
        : 'protocol_merge',
      scope: VALID_WIDGET_PROMPT_SCOPES.includes(spec.scope) ? spec.scope : 'both',
      role: VALID_WIDGET_PROMPT_ROLES.includes(spec.role) ? spec.role : 'system',
      depth: Number.isFinite(Number(spec.depth))
        ? Math.max(0, Math.min(20, Math.round(Number(spec.depth))))
        : 1,
      content: defaultContent,
      schemaHint: String(spec.schemaHint || ''),
      isUserModified: false,
      promptOrigin: 'promptSpec',
    };
  }

  if (typeof widget?.sidecarSpec?.buildPromptHint === 'function') {
    return {
      widgetId,
      enabled: true,
      triggerMode: 'when_unlocked',
      injectMode: 'protocol_merge',
      scope: 'both',
      role: 'system',
      depth: 1,
      content: '{{widget_legacy_hint}}',
      schemaHint: '',
      isUserModified: false,
      promptOrigin: 'legacy',
    };
  }

  return {
    widgetId,
    enabled: false,
    triggerMode: 'on_demand',
    injectMode: 'protocol_merge',
    scope: 'both',
    role: 'system',
    depth: 1,
    content: '',
    schemaHint: '',
    isUserModified: false,
    promptOrigin: 'none',
  };
}

/**
 * Validates a candidate L2Widget descriptor against the standard contract.
 * @param {any} raw
 * @returns {{ ok: boolean, error?: string, widget?: any }}
 */
export function validateL2Widget(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: '组件默认导出必须是一个标准对象（export default { ... }）' };
  }
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  if (!id || !KEBAB_ID_RE.test(id)) {
    return {
      ok: false,
      error: `组件 id 必须为非空短横线标识（kebab-case，如 "spirit-shop"），当前为 "${id || '(空)'}"`,
    };
  }
  const title = typeof raw.title === 'string' ? raw.title.trim() : '';
  if (!title) {
    return { ok: false, error: `组件 "${id}" 缺少必填字段 title（页签显示标题）` };
  }
  const side = typeof raw.side === 'string' ? raw.side.trim() : '';
  if (!VALID_L2_WIDGET_SIDES.includes(side)) {
    return {
      ok: false,
      error: `组件 "${id}" 的 side 必须为 'user' | 'char' | 'both' 之一，当前为 "${side || '(空)'}"`,
    };
  }
  if (typeof raw.mount !== 'function') {
    return { ok: false, error: `组件 "${id}" 缺少必填渲染函数 mount(rootEl, bridge, ctx)` };
  }
  if (raw.update != null && typeof raw.update !== 'function') {
    return { ok: false, error: `组件 "${id}" 的 update 必须为函数` };
  }
  if (raw.unmount != null && typeof raw.unmount !== 'function') {
    return { ok: false, error: `组件 "${id}" 的 unmount 必须为函数` };
  }
  if (raw.getBadge != null && typeof raw.getBadge !== 'function') {
    return { ok: false, error: `组件 "${id}" 的 getBadge 必须为函数` };
  }
  if (raw.matchFortunes != null && !Array.isArray(raw.matchFortunes)) {
    return { ok: false, error: `组件 "${id}" 的 matchFortunes 必须为字符串数组` };
  }
  let matchMode = 'any';
  if (raw.matchMode != null && String(raw.matchMode).trim() !== '') {
    const cleanMatchMode = String(raw.matchMode).trim();
    if (!VALID_L2_MATCH_MODES.includes(cleanMatchMode)) {
      return {
        ok: false,
        error: `组件 "${id}" 的 matchMode 必须为 'any' | 'all' 之一，当前为 "${cleanMatchMode}"`,
      };
    }
    matchMode = cleanMatchMode;
  }
  if (raw.canShow != null && typeof raw.canShow !== 'function') {
    return { ok: false, error: `组件 "${id}" 的 canShow 必须为函数` };
  }
  if (raw.sidecarSpec != null && typeof raw.sidecarSpec !== 'object') {
    return { ok: false, error: `组件 "${id}" 的 sidecarSpec 必须为对象` };
  }
  const rawPromptSpec =
    raw.promptSpec !== undefined
      ? raw.promptSpec
      : raw.sidecarSpec && typeof raw.sidecarSpec === 'object'
        ? raw.sidecarSpec.promptSpec
        : undefined;
  if (rawPromptSpec != null && (typeof rawPromptSpec !== 'object' || Array.isArray(rawPromptSpec))) {
    return { ok: false, error: `组件 "${id}" 的 promptSpec 必须为对象` };
  }

  const normalizedPromptSpec = rawPromptSpec ? normalizeWidgetPromptSpec(rawPromptSpec) : null;
  const normalizedSidecarSpec =
    raw.sidecarSpec && typeof raw.sidecarSpec === 'object'
      ? {
          scopedReports: id === 'daoqu-yudie' && raw.sidecarSpec.scopedReports === true,
          buildPromptHint:
            typeof raw.sidecarSpec.buildPromptHint === 'function'
              ? raw.sidecarSpec.buildPromptHint
              : null,
          onIngestSidecar:
            typeof raw.sidecarSpec.onIngestSidecar === 'function'
              ? raw.sidecarSpec.onIngestSidecar
              : null,
          onRollbackFloor:
            typeof raw.sidecarSpec.onRollbackFloor === 'function'
              ? raw.sidecarSpec.onRollbackFloor
              : null,
          onReconcileStatData:
            typeof raw.sidecarSpec.onReconcileStatData === 'function'
              ? raw.sidecarSpec.onReconcileStatData
              : null,
          promptSpec: normalizedPromptSpec,
        }
      : null;

  const promptOrigin = normalizedPromptSpec
    ? 'promptSpec'
    : typeof normalizedSidecarSpec?.buildPromptHint === 'function'
      ? 'legacy'
      : 'none';

  const normalized = {
    id,
    version: typeof raw.version === 'string' && raw.version.trim() ? raw.version.trim() : '1.0.0',
    title,
    icon: typeof raw.icon === 'string' && raw.icon.trim() ? raw.icon.trim() : '◈',
    side,
    matchFortunes: Array.isArray(raw.matchFortunes)
      ? Array.from(new Set(raw.matchFortunes.map((s) => String(s || '').trim()).filter(Boolean)))
      : [],
    matchMode,
    canShow: typeof raw.canShow === 'function' ? raw.canShow : null,
    enabled: raw.enabled !== false,
    supersedeBuiltin: raw.supersedeBuiltin !== false,
    foldUserHeaderBlocks: Boolean(raw.foldUserHeaderBlocks),
    css: typeof raw.css === 'string' ? raw.css : '',
    getBadge: typeof raw.getBadge === 'function' ? raw.getBadge : null,
    getLingxiMeta: typeof raw.getLingxiMeta === 'function' ? raw.getLingxiMeta : null,
    getVirtualCharacters:
      typeof raw.getVirtualCharacters === 'function' ? raw.getVirtualCharacters : null,
    buildMainChatContext:
      typeof raw.buildMainChatContext === 'function' ? raw.buildMainChatContext : null,
    mainChatContextMaxChars:
      Number.isFinite(Number(raw.mainChatContextMaxChars)) && Number(raw.mainChatContextMaxChars) > 0
        ? Math.max(60, Math.min(320, Math.floor(Number(raw.mainChatContextMaxChars))))
        : null,
    mount: raw.mount,
    update: typeof raw.update === 'function' ? raw.update : null,
    unmount: typeof raw.unmount === 'function' ? raw.unmount : null,
    promptSpec: normalizedPromptSpec,
    promptOrigin,
    sidecarSpec: normalizedSidecarSpec,
  };

  return { ok: true, widget: normalized };
}

/**
 * Registers or updates an L2Widget in the global registry.
 */
export function registerL2Widget(rawWidget) {
  const checked = validateL2Widget(rawWidget);
  if (!checked.ok || !checked.widget) {
    throw new Error(checked.error || '无效的 L2Widget 组件定义');
  }
  releaseCoverage(widgetRegistry.get(checked.widget.id));
  invalidateWidgetLifecycleActions(checked.widget.id, 'widget-reregistered');
  widgetRegistry.set(checked.widget.id, trackWidgetCoverage(checked.widget));
  registryVersion += 1;
  notifyRegistryChanged('register', checked.widget.id);
  return checked.widget;
}

/**
 * Unregisters an L2Widget by id and cleans its transient pending buffer.
 */
export function unregisterL2Widget(id) {
  const cleanId = String(id || '').trim();
  if (!cleanId || !widgetRegistry.has(cleanId)) return false;
  releaseCoverage(widgetRegistry.get(cleanId));
  widgetRegistry.delete(cleanId);
  invalidateWidgetLifecycleActions(cleanId, 'widget-unregistered');
  registryVersion += 1;
  notifyRegistryChanged('unregister', cleanId);
  return true;
}

/**
 * Clears all registered L2Widgets (primarily for test isolation or clean reloads).
 */
export function clearL2Widgets() {
  for (const widget of widgetRegistry.values()) releaseCoverage(widget);
  widgetRegistry.clear();
  actionLedger = createLedgerState();
  actionScopesById.clear();
  receiptScopesByActionId.clear();
  actionStoreById.clear();
  hostStoreBySessionWidget.clear();
  hydratedByStoreFn = new WeakMap();
  clearWidgetRollbackFrozen();
  clearAllReplyCommitCoordinatorState();
  inFlightIntentLocks.clear();
  inFlightResaveByActionId.clear();
  ingestedSidecarKeys.clear();
  ingestedSidecarPayloads.clear();
  registryVersion += 1;
  notifyActionLedgerChanged('clear', '', '');
  notifyRegistryChanged('clear', '');
}

/**
 * Returns a single registered L2Widget descriptor by id.
 */
export function getL2Widget(id) {
  return widgetRegistry.get(String(id || '').trim()) || null;
}

/**
 * Enables or disables a registered L2Widget in place, immediately releasing or activating
 * dynamic supersede without needing to unregister its descriptor.
 */
export function setL2WidgetEnabled(id, enabled) {
  const cleanId = String(id || '').trim();
  const widget = widgetRegistry.get(cleanId);
  if (!widget) return false;
  const next = Boolean(enabled);
  if (widget.enabled === next) return true;
  if (!next) {
    releaseCoverage(widget);
    widgetLifetimes.set(widget, Symbol('disabled'));
    invalidateWidgetLifecycleActions(cleanId, 'widget-disabled');
  }
  widget.enabled = next;
  registryVersion += 1;
  notifyRegistryChanged('toggle', cleanId);
  return true;
}

/**
 * Lists registered L2Widgets (optionally filtered by side: 'user' | 'char').
 * @param {{ side?: 'user' | 'char' | 'all', summaryOnly?: boolean }} [opts]
 */
export function listL2Widgets(opts = {}) {
  const side = opts?.side || 'all';
  const summaryOnly = Boolean(opts?.summaryOnly);
  const all = Array.from(widgetRegistry.values()).filter((w) => {
    if (side === 'user') return w.side === 'user' || w.side === 'both';
    if (side === 'char') return w.side === 'char' || w.side === 'both';
    return true;
  });
  if (!summaryOnly) return all;
  return all.map((w) => ({
    id: w.id,
    version: w.version,
    title: w.title,
    icon: w.icon,
    side: w.side,
    enabled: w.enabled !== false,
    supersedeBuiltin: w.supersedeBuiltin !== false,
    matchFortunes: [...w.matchFortunes],
    matchMode: w.matchMode || 'any',
    hasCanShow: typeof w.canShow === 'function',
    foldUserHeaderBlocks: w.foldUserHeaderBlocks,
    hasSidecarSpec: Boolean(w.sidecarSpec),
    hasPromptSpec: Boolean(w.promptSpec),
    promptOrigin: w.promptOrigin || 'none',
  }));
}

/**
 * Subscribes to registry mutations (register / unregister / clear / debugForceUnlock).
 */
export function subscribeL2Widgets(listener) {
  if (typeof listener !== 'function') return () => {};
  registryListeners.add(listener);
  return () => registryListeners.delete(listener);
}

export function setL2WidgetDebugForceUnlock(enabled) {
  const next = Boolean(enabled);
  if (next === globalDebugForceUnlock) return next;
  globalDebugForceUnlock = next;
  notifyRegistryChanged('debug-unlock', next ? '1' : '0');
  return next;
}

export function getL2WidgetDebugForceUnlock() {
  return globalDebugForceUnlock;
}

/**
 * Safely invokes a widget's optional `canShow(ctx)` dynamic gate hook.
 * Catches any runtime exception and degrades safely to `false` so the host HUD never crashes.
 *
 * @param {any} widget
 * @param {any} statData
 * @param {{ side?: 'char' | 'user' | 'prompt', charName?: string, charData?: any, charItem?: any, isSpiritPet?: boolean }} [opts]
 * @param {{ activeFortunes: string[], isFortuneActive: (name: string) => boolean } | null} [fortuneInfo]
 * @returns {boolean}
 */
export function evaluateL2WidgetCanShow(widget, statData, opts = {}) {
  return isL2WidgetUnlocked(widget, statData, opts);
}

/** One host-controlled decision for UI, prompts, sidecars and bridges. */
export function resolveWidgetAccess(widget, statData, opts = {}) {
  const stored = widgetRegistry.get(widget?.id);
  if (widget?.id === 'tianming-zaohua-tai' && opts.side === 'char' && opts.hostDeps) {
    try {
      opts = widgetOptions(widget, statData, opts.hostDeps, targetOptions(opts.hostDeps, opts));
    } catch {
      opts = { ...opts, condensed: false };
    }
  }
  return liveWidgetAccess(widget, statData, opts, !!stored && stored === widget);
}

export function isL2WidgetUnlocked(widget, statData, opts = {}) {
  return resolveWidgetAccess(widget, statData, opts).panel;
}

export function getUnlockedL2Widgets(side, statData, opts = {}) {
  return listL2Widgets({ side }).filter(w => isL2WidgetUnlocked(w, statData, { ...opts, side }));
}

/**
 * Only a successful, current render can take over an owned key. For a host
 * that renders outside this registry, an explicit per-widget set of verified
 * IDs may be supplied in coverage. No expansion by the 真· prefix is allowed.
 */
export function resolveSupersededFortuneSets(statData, opts = {}) {
  const supersededUserFortunes = new Set();
  const supersededCharFortunes = new Set();
  const userFortuneToWidget = new Map();
  for (const widget of widgetRegistry.values()) {
    const group = widgetGroup(widget.id);
    if (!group || !compatibleTakeover(widget) || !widget.supersedeBuiltin || ['L2-01','L2-03','L2-04'].includes(group.group)) continue;
    const sides = widget.side === 'both' ? ['user','char'] : [widget.side];
    for (const side of sides) {
      if (side === 'char' && !opts.charName && !opts.charItem && !opts.targetCharName) continue;
      const access = resolveWidgetAccess(widget, statData, { ...opts, side });
      if (!access.panel) continue;
      const verified = opts.coverage?.get?.(widget.id)?.[side] ?? coveredBy(widget, access);
      const covered = new Set(verified);
      for (const row of access.records) {
        const id = row.route?.id;
        if (!id || row.custom || row.suppressed || !covered.has(id)) continue;
        if (!access.main.includes(id) && !access.chips.includes(id)) continue;
        if (side === 'char') supersededCharFortunes.add(row.key);
        else {
          supersededUserFortunes.add(row.key);
          userFortuneToWidget.set(row.key, { id: widget.id, title: widget.title, icon: widget.icon || '◈' });
        }
      }
    }
  }
  return { supersededUserFortunes, supersededCharFortunes, userFortuneToWidget };
}

/**
 * Deduplicated injection of a widget's scoped CSS string into the Mystic Eye ShadowRoot.
 */
export function ensureWidgetCssInShadowRoot(shadowRoot, widget) {
  if (!shadowRoot || !widget || !widget.css || !widget.css.trim()) return false;
  const doc = shadowRoot.ownerDocument || (typeof document !== 'undefined' ? document : null);
  if (!doc) return false;
  const selector = `style[data-l2-widget-css="${widget.id}"]`;
  const existing = shadowRoot.querySelector(selector);
  if (existing) {
    if (existing.textContent !== widget.css) {
      existing.textContent = widget.css;
    }
    return false;
  }
  const styleEl = doc.createElement('style');
  styleEl.setAttribute('data-l2-widget-css', widget.id);
  styleEl.textContent = widget.css;
  shadowRoot.appendChild(styleEl);
  return true;
}

function isLikelyVwdTuple(val, keyName = '') {
  if (!Array.isArray(val) || val.length !== 2) return false;
  if (NON_VWD_ARRAY_KEYS.has(keyName)) return false;
  if (typeof val[1] !== 'string') return false;
  const v0 = val[0];
  return (
    typeof v0 === 'number' ||
    typeof v0 === 'string' ||
    typeof v0 === 'boolean' ||
    (v0 !== null && typeof v0 === 'object' && !Array.isArray(v0))
  );
}

function unwrapTreeCollectingVwdMeta(node, pathKey, vwdMetaMap, keyName = '') {
  if (isLikelyVwdTuple(node, keyName)) {
    vwdMetaMap.set(pathKey, node[1]);
    return unwrapTreeCollectingVwdMeta(node[0], pathKey, vwdMetaMap, keyName);
  }
  if (Array.isArray(node)) {
    return node.map((item, idx) =>
      unwrapTreeCollectingVwdMeta(item, `${pathKey}[${idx}]`, vwdMetaMap, '')
    );
  }
  if (node && typeof node === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(node)) {
      if (k === '$meta' || k.startsWith('$meta')) {
        // Keep $meta untouched in original form
        out[k] = clonePlain(v);
        continue;
      }
      out[k] = unwrapTreeCollectingVwdMeta(v, pathKey ? `${pathKey}.${k}` : k, vwdMetaMap, k);
    }
    return out;
  }
  return node;
}

function rewrapTreeWithVwdMeta(node, pathKey, vwdMetaMap, keyName = '') {
  const savedDesc = vwdMetaMap.get(pathKey);
  if (node && typeof node === 'object' && !Array.isArray(node)) {
    const out = {};
    for (const [k, v] of Object.entries(node)) {
      if (k === '$meta' || k.startsWith('$meta')) {
        out[k] = clonePlain(v);
        continue;
      }
      out[k] = rewrapTreeWithVwdMeta(v, pathKey ? `${pathKey}.${k}` : k, vwdMetaMap, k);
    }
    return savedDesc !== undefined ? [out, savedDesc] : out;
  }
  if (Array.isArray(node)) {
    // If mutator explicitly wrote a valid VWD tuple itself, keep it intact
    if (isLikelyVwdTuple(node, keyName)) {
      return [node[0], node[1]];
    }
    return node.map((item, idx) =>
      rewrapTreeWithVwdMeta(item, `${pathKey}[${idx}]`, vwdMetaMap, '')
    );
  }
  return savedDesc !== undefined ? [node, savedDesc] : node;
}

/**
 * Pure, Zod-v4-safe `stat_data` mutator used by `bridge.mutateStatData(fn)`:
 *  1. Deep-clones raw stat_data to strip Vue Reactive / Proxy wrappers.
 *  2. Unwraps VWD `[value, desc]` tuples into clean JS values for ergonomic mutation,
 *     then losslessly re-wraps mutated paths back into `[nextValue, originalDesc]`.
 *  3. Preserves original `$meta` reserved keys on every object level.
 *  4. Auto-prunes `stat_data.主角.储物袋` items whose `数量 <= 0` (preventing Zod v4 zeroing/errors).
 *  5. Clamps protagonist 0~100 bounded vitals (`生命`/`精血`/`灵力`/`修为`/`神识`/`道心`).
 *
 * @param {any} rawStatData
 * @param {(draft: any) => any} mutatorFn
 */
export function mutateStatDataSafe(rawStatData, mutatorFn) {
  if (typeof mutatorFn !== 'function') {
    throw new Error('mutateStatData 需要传入一个修改函数 fn(statData)');
  }
  const clonedRaw = clonePlain(rawStatData && typeof rawStatData === 'object' ? rawStatData : {});
  const vwdMetaMap = new Map();
  const draft = unwrapTreeCollectingVwdMeta(clonedRaw, '', vwdMetaMap, '');

  // Preserve root & hero $meta snapshots in case mutator accidentally deletes them
  const origRootMeta = clonedRaw.$meta !== undefined ? clonePlain(clonedRaw.$meta) : undefined;
  const origHeroMeta =
    clonedRaw.主角 && typeof clonedRaw.主角 === 'object' && clonedRaw.主角.$meta !== undefined
      ? clonePlain(clonedRaw.主角.$meta)
      : undefined;
  const origBagRaw = safeVal(clonedRaw.主角?.储物袋);
  const origBagMeta =
    origBagRaw && typeof origBagRaw === 'object' && origBagRaw.$meta !== undefined
      ? clonePlain(origBagRaw.$meta)
      : undefined;
  const origWalletRaw = safeVal(clonedRaw.主角?.灵石);
  const origWalletMeta =
    origWalletRaw && typeof origWalletRaw === 'object' && !Array.isArray(origWalletRaw) && origWalletRaw.$meta !== undefined
      ? clonePlain(origWalletRaw.$meta)
      : undefined;

  const returned = mutatorFn(draft);
  const mutatedDraft =
    returned && typeof returned === 'object' && !Array.isArray(returned) ? returned : draft;

  // Clamp protagonist 0~100 vitals & prune 储物袋 items with 数量 <= 0
  if (mutatedDraft.主角 && typeof mutatedDraft.主角 === 'object') {
    for (const vitalKey of PROTAGONIST_BOUNDED_VITALS) {
      if (mutatedDraft.主角[vitalKey] !== undefined) {
        const rawV = safeVal(mutatedDraft.主角[vitalKey]);
        if (typeof rawV === 'number' && Number.isFinite(rawV)) {
          const clamped = Math.max(0, Math.min(100, rawV));
          if (Array.isArray(mutatedDraft.主角[vitalKey]) && mutatedDraft.主角[vitalKey].length === 2) {
            mutatedDraft.主角[vitalKey] = [clamped, mutatedDraft.主角[vitalKey][1]];
          } else {
            mutatedDraft.主角[vitalKey] = clamped;
          }
        }
      }
    }

    const bag = mutatedDraft.主角.储物袋;
    if (bag && typeof bag === 'object' && !Array.isArray(bag)) {
      for (const [itemName, itemVal] of Object.entries(bag)) {
        if (itemName.startsWith('$')) continue;
        if (!itemVal || typeof itemVal !== 'object') {
          delete bag[itemName];
          continue;
        }
        const qty = Number(safeVal(itemVal.数量));
        if (!Number.isFinite(qty) || qty <= 0) {
          delete bag[itemName];
        }
      }
      if (origBagMeta !== undefined && bag.$meta === undefined) {
        bag.$meta = origBagMeta;
      }
    }

    const wallet = mutatedDraft.主角.灵石;
    if (wallet && typeof wallet === 'object' && !Array.isArray(wallet)) {
      for (const stoneTier of ['下品灵石', '中品灵石', '上品灵石', '极品灵石', '仙灵石']) {
        if (wallet[stoneTier] === undefined) continue;
        const rawBal = safeVal(wallet[stoneTier]);
        if (typeof rawBal !== 'number' || !Number.isSafeInteger(rawBal) || rawBal < 0) {
          throw new Error(`灵石余额异常（${stoneTier}），禁止写入负值或非法数值`);
        }
      }
      if (origWalletMeta !== undefined && wallet.$meta === undefined) {
        wallet.$meta = origWalletMeta;
      }
    }

    if (origHeroMeta !== undefined && mutatedDraft.主角.$meta === undefined) {
      mutatedDraft.主角.$meta = origHeroMeta;
    }
  }

  if (origRootMeta !== undefined && mutatedDraft.$meta === undefined) {
    mutatedDraft.$meta = origRootMeta;
  }

  return rewrapTreeWithVwdMeta(mutatedDraft, '', vwdMetaMap, '');
}

// Bind requests to their original context outside serializable payloads.
// Neither a saved card nor a response can provide this object.
const widgetLifetimes = new WeakMap();
const rollbackKey = Symbol('rollback');

function currentScanScope(scope, stat) {
  if (!scope || scope.permission === false) return false;
  const live = fortuneContext(sourceStat(stat), {group:scope.group,side:scope.side,targetCharName:scope.target});
  return sameAccess(scope,live) && (scope.floor === live.floor || scope.mainFloor === live.floor);
}

// Used only to route this turn. All access and target checks run again when
// compiling the prompt. Never expose the contents of other sessions' queues.
export function hasUnsentMainScan(stat) {
  const info = snapshotAccess(sourceStat(stat));
  if (!info?.valid() || !info.permission) return false;
  const ids = actionLedger.queues[ledgerQueueKey(info.chatId, 'daoqu-yudie')] || [];
  return ids.some(id => {
    const item = actionLedger.actionsById[id];
    const scope = actionScopesById.get(id);
    if (item?.allowedChannel !== 'main-chat' || scope?.delta || !currentScanScope(scope, stat)) return false;
    return item.status === ACTION_STATUSES.QUEUED || (item.status === ACTION_STATUSES.SENDING &&
      actionLedger.attemptsById[item.activeRequestId]?.injected === false);
  });
}

// Stopping can leave no reply, or a single empty streaming placeholder.
// Retire only the published attempt paired with this exact user message.
export function interruptMainScan(stat, userMessage) {
  const info = snapshotAccess(sourceStat(stat));
  if (!info?.valid() || !userMessage?.is_user || userMessage.is_system) return;
  const ids = actionLedger.queues[ledgerQueueKey(info.chatId,'daoqu-yudie')] || [];
  for (const id of ids) {
    const item = actionLedger.actionsById[id];
    const scope = actionScopesById.get(id);
    const att = actionLedger.attemptsById[item?.activeRequestId];
    if (item?.status !== ACTION_STATUSES.SENDING || scope?.sessionId !== info.sessionId ||
        att?.channel !== 'main-chat' || !att.injected || att.status !== 'sending' ||
        att.requestId !== scope.requestId ||
        savingScans.has(id) || !currentScanScope(scope,stat)) continue;
    const store = actionStoreById.get(id);
    const { ctx, liveChatId } = getHostContextForStore(store,stat,info.sessionId);
    const chat = ctx?.chat;
    const expected = Number(att.expectedReplyFloor);
    if (info.chatId !== liveChatId || !Array.isArray(chat) || chat.length !== info.nextFloor ||
        chat[expected - 1] !== userMessage || !matchesActionOrigin(item,info,chat)) continue;
    if (expected !== chat.length && !(expected === chat.length - 1 && String(expected) === info.floor &&
        isEmptyAssistantReply(chat[expected]))) continue;
    const reason = '本次生成中断或未产生回复，原档案已保留。请在待办栏重试。';
    const failed = failWidgetAttempt(att.requestId,{aborted:true,reason});
    if (!failed.ok || scope.delta) continue;
    scope.floor = info.floor;
    delete scope.mainFloor;
    delete scope.requestId;
    emitDirectHostNotify(store,'warning',reason);
  }
}

export function widgetRequestVersion(widget, chatId = null, sessionId = '', stat = null) {
  const cleanSid = sessionKeyOf(sessionId);
  return {
    lifetime: widgetLifetimes.get(widget),
    actions: listRawWidgetActions(widget?.id, chatId)
      .filter((item) => {
        if (!cleanSid) return true;
        const sc = actionScopesById.get(item.actionId);
        if (stat && isDaoqu(widget) && !currentScanScope(sc,stat)) return false;
        return !sc?.sessionId || sessionKeyOf(sc.sessionId) === cleanSid;
      })
      .map((item) => `${item.actionId}:${item.status}:${item.activeRequestId || ''}:${item.revision || 0}`)
      .join('|'),
  };
}

// Keep delivery bindings outside the model payload and saved metadata. A
// preview is not a send, and a saved or reparsed object is not a live reply.
const preparedPrompts = new WeakMap();
const extraReplies = new WeakMap();
const observedChanges = new WeakMap();
const preparedChanges = new WeakMap();
const recentNarratives = new WeakMap();

// During streaming the generic HUD roster can change after MESSAGE_RECEIVED.
// Capture W03's own identities and presence epochs while the reply is live.
// Changing the selected tab alone does not change the story's participants.
function rememberDaoquNarrative(chat, reply, info) {
  const targets = new Map();
  for (const t of eligibleTargets(info.stat)) {
    if (t.gender !== 'female' || !info.targets.has(t.ref)) continue;
    const c = fortuneContext(info.stat,{group:'L2-03',side:'char',targetCharName:t.name});
    if (c.inScene) targets.set(t.ref,c.presenceEpoch);
  }
  recentNarratives.set(chat,{
    message:reply, text:reply.mes, targets, sessionId:info.sessionId, revision:info.revision,
    floor:info.floor, swipe:info.swipe, groupEpoch:info.epochs.get('L2-03'),
  });
}

function sameDaoquNarrative(recent, message) {
  if (!message || recent?.message !== message || typeof message.mes !== 'string') return false;
  if (message.mes === recent.text) return true;
  // MVU can append its result after the host fired MESSAGE_RECEIVED. Never
  // treat edited prose, extra payloads, or incomplete tags as equivalent.
  if (!recent.text || !message.mes.startsWith(recent.text)) return false;
  const suffix = message.mes.slice(recent.text.length).trim();
  return /^<UpdateVariable>(?:(?!<\/?UpdateVariable\b)[\s\S])*<\/UpdateVariable>$/i.test(suffix);
}

export function receivedDaoquDelta(stat, host) {
  const info = snapshotAccess(sourceStat(stat));
  if (!info?.valid()) return false;
  const msg = resolveHostRecord(host,stat,info.sessionId)?.getStContext?.()?.chat?.at(-1);
  return observedChanges.get(msg) === ['extra-api',info.floor,info.swipe].join('/');
}

// A preview, a historic payload, and the model's list of names are never
// authority to update a report. Only a current outgoing turn gets a binding.
export function findDaoquDelta(stat, host, channel, cleanNarrative) {
  const widget = getL2Widget('daoqu-yudie');
  const info = snapshotAccess(sourceStat(stat));
  if (!isDaoqu(widget) || !widget.enabled || !info?.valid() || !info.permission) return null;
  const ctx = resolveHostRecord(host,stat,info.sessionId)?.getStContext?.();
  const message = ctx?.chat?.at(-1);
  if (!message || message.is_system || Boolean(message.is_user) !== (channel === 'main-chat')) return null;
  if (channel === 'extra-api' && String(ctx.chat.length-1) !== info.floor) return null;
  const mark = [channel,info.floor,info.swipe].join('/');
  if (observedChanges.get(message) === mark || widgetRequestVersion(widget,info.chatId,info.sessionId,stat).actions) return null;
  if (shouldBlockUnconfirmedLegacyHydration({ widgetId: widget.id, hostDeps: host, statData: stat })) return null;
  const state = readEffectiveWidgetState(host, widget.id, stat) || {};
  if (channel === 'extra-api' && state.floorSnapshots?.[info.chatId + '::' + info.floor]) return null;
  let members = affectedScanTargets(widget,stat,cleanNarrative(message.mes));
  let prior;
  if (!members.length && channel === 'main-chat' && Number(info.floor) === ctx.chat.length - 2) {
    // A new development written by the assistant can only be requested on
    // the next send. Never infer pending work from a cold-opened chat.
    const last = ctx.chat.at(-2);
    const recent = recentNarratives.get(ctx.chat);
    if (sameDaoquNarrative(recent,last) && !observedChanges.has(last) &&
        recent.sessionId === info.sessionId && recent.revision === info.revision &&
        recent.floor === info.floor && recent.swipe === info.swipe && recent.groupEpoch === info.epochs.get('L2-03') &&
        !state.floorSnapshots?.[info.chatId + '::' + info.floor]) {
      prior = last;
      members = affectedScanTargets(widget,stat,cleanNarrative(recent.text)).filter(({context:c}) =>
        !c.target || (recent.targets.has(c.targetRef) && recent.targets.get(c.targetRef) === c.presenceEpoch));
    }
  }
  if (!members.length) return null;
  const limit = Number(host?.getUiSettings?.(widget.id)?.mainChatBatchSize);
  const size = channel === 'extra-api' ? 2 : [1,3,6].includes(limit) ? limit : 3;
  const head = members.slice(0,size).map(a => Object.freeze({
    ...scanSubject(a), token:Object.freeze(accessToken(a.context)),
  }));
  const first = members[0].context;
  const options = {actualSide:first.side,side:first.side,targetCharName:first.target};
  const delta = Object.freeze({widget, options:Object.freeze(options), head:Object.freeze(head)});
  preparedChanges.set(delta, {message, mark, text:message.mes, floor:info.floor, swipe:info.swipe, prior});
  return delta;
}

export function claimDaoquDelta(delta, stat, host) {
  const prepared = preparedChanges.get(delta);
  if (!prepared) return null;
  preparedChanges.delete(delta);
  const {message, mark, text, floor, swipe} = prepared;
  const {widget, options, head} = delta;
  const access = resolveWidgetAccess(widget,stat,options);
  const c = access.context;
  const chat = resolveHostRecord(host,stat,c.sessionId)?.getStContext?.()?.chat;
  if (!access.panel || !sameAccess(head[0].token,c) || !c.inScene ||
      c.floor !== floor || c.swipe !== swipe || message.mes !== text ||
      chat?.at(-1) !== message || (prepared.prior && (chat.at(-2) !== prepared.prior ||
        !sameDaoquNarrative(recentNarratives.get(chat),prepared.prior))) ||
      observedChanges.get(message) === mark || widgetRequestVersion(widget,c.chatId,c.sessionId,stat).actions ||
      scanMembers(widget,access,head).length !== head.length ||
      !checkWidgetStateWritable(host,c.chatId,widget.id,c.sessionId,stat).ok) return null;
  const record = {kind:'scan_delta', text:'仅回传本轮实际变化的字段，不重建全卷',
    targets:head.map(({key,name,side}) => ({key,name,side}))};
  const scope = {...accessToken(c), floor:c.floor, presence:!!c.target, permission:c.permission,
    ids:[...access.main], scanHead:head, scanTail:[], delta:true};
  const enqueued = enqueueLedgerAction(actionLedger, {
    actionId:nextUniqueActionId(), chatId:c.chatId, widgetId:widget.id,
    scopeKey:getHostPartitionId(host,stat,c.sessionId), messageId:c.floor, swipeId:c.swipe,
    side:c.side, targetRef:c.targetRef, targetName:c.target, sourceIds:scope.ids, kind:record.kind, record,
  });
  if (!enqueued.ok) return null;
  const actionId = enqueued.action.actionId;
  actionLedger = enqueued.state;
  actionScopesById.set(actionId,scope);
  actionStoreById.set(actionId,host);
  observedChanges.set(message,mark);
  if (prepared.prior) recentNarratives.delete(chat);
  return {actionId,scope};
}

export function prepareMainChatActions(stat, entries, compiled, opts = {}) {
  if (opts?.isPreview || opts?.dryRun) return;
  const info = snapshotAccess(sourceStat(stat));
  if (!info?.valid() || !Number.isInteger(info.nextFloor)) return;
  const matches = [];
  for (const item of Array.isArray(compiled) ? compiled : []) {
    const { widgetId, active, pendingCount, compiledText, includedActionIds } = item || {};
    const delta = widgetId === 'daoqu-yudie' && !pendingCount && opts.daoquDelta;
    if (!active || (!pendingCount && !delta) || !compiledText) continue;
    const entry = entries.find((e) => e.content.includes(compiledText));
    if (!entry) continue;
    if (delta) {
      matches.push({entry, compiledText, widgetId, delta});
      continue;
    }
    const idList = Array.isArray(includedActionIds) && includedActionIds.length > 0
      ? includedActionIds
      : resolveDispatchAccess(getL2Widget(widgetId), stat, { channel: 'main-chat', hostDeps: opts?.hostDeps })
          .sendablePending.slice(0, 5)
          .map((r) => r.actionId || r.id);
    const idSet = new Set(idList);
    for (const raw of listRawWidgetActions(widgetId, info.chatId || 'default')) {
      if (!idSet.has(raw.actionId)) continue;
      const scope = actionScopesById.get(raw.actionId);
      if (scope && (!info.sessionId || !scope.sessionId || scope.sessionId === info.sessionId)) {
        matches.push({ entry, compiledText, scope, actionId: raw.actionId, widgetId });
      }
    }
  }
  if (matches.length) {
    const hostRec = resolveHostRecord(opts?.hostDeps || null, stat, info.sessionId || '');
    const initCtx = hostRec?.getStContext?.() || null;
    const initChatArr = Array.isArray(initCtx?.chat) ? initCtx.chat : null;
    const initLastMsg = initChatArr && initChatArr.length > 0 ? initChatArr[initChatArr.length - 1] : null;
    preparedPrompts.set(entries, {
      info,
      matches,
      withoutDaoqu: matches.some(m => m.widgetId === 'daoqu-yudie') ? opts.withoutDaoqu : null,
      hostDeps: opts?.hostDeps || null,
      statData: stat,
      originChatId: String(info.chatId || 'default'),
      originFloor: String(info.floor || 'latest'),
      originSwipe: String(info.swipe ?? '0'),
      originChatLength: initChatArr ? initChatArr.length : -1,
      originLastSwipeId:
        initLastMsg && initLastMsg.swipe_id !== undefined && initLastMsg.swipe_id !== null
          ? String(initLastMsg.swipe_id)
          : '',
    });
  }
}

function collectAllPreparedFailurePayload(matches = []) {
  const failedWidgetIds = Array.from(
    new Set(matches.map((m) => String(m?.widgetId || '').trim()).filter(Boolean))
  );
  const rejectedSnippets = Array.from(
    new Set(matches.map((m) => String(m?.compiledText || '').trim()).filter(Boolean))
  );
  return { ok: false, confirmedWidgetIds: [], failedWidgetIds, rejectedSnippets };
}

function isMainChatSendContextStillValid(send, items = []) {
  if (!send?.info?.valid()) return false;
  const sessionId = send.info.sessionId || '';
  const hostRec = resolveHostRecord(send.hostDeps, send.statData, sessionId);
  if (hostRec?.destroyed || isHostDestroyedForStore(send.hostDeps, send.statData, sessionId)) {
    return false;
  }
  const liveCtx = hostRec?.getStContext?.() || null;
  if (hostRec && !Array.isArray(liveCtx?.chat)) return false;
  if (liveCtx) {
    const liveChat = String(
      hostRec?.getActiveChatId ? hostRec.getActiveChatId(liveCtx) : liveCtx.chatId || ''
    ).trim();
    if (send.originChatId && liveChat !== send.originChatId) return false;
    // A previous floor can change while the current floor and chat length stay fixed.
    for (const item of items) {
      if (item.delta && !item.actionId) continue;
      const action = actionLedger.actionsById[item.actionId];
      if (!action || !matchesActionOrigin(action, send.info, liveCtx.chat)) return false;
    }
    if (send.originChatLength >= 0 && liveCtx.chat.length !== send.originChatLength) return false;
    const liveLastSwipe = String(liveCtx.chat.at(-1)?.swipe_id ?? '');
    if (send.originLastSwipeId !== '' && liveLastSwipe !== send.originLastSwipeId) return false;
  }
  if (typeof send.hostDeps?.getStatData === 'function') {
    let liveStat = null;
    try {
      liveStat = send.hostDeps.getStatData();
    } catch (err) {
      console.warn('[MysticEye] main-chat re-read getStatData failed:', err);
      return false;
    }
    const liveInfo = snapshotAccess(sourceStat(liveStat));
    if (liveInfo) {
      if (!liveInfo.valid()) return false;
      if (send.info.sessionId && liveInfo.sessionId !== send.info.sessionId) return false;
      if (send.info.revision !== undefined && liveInfo.revision !== send.info.revision) return false;
      if (send.originChatId && String(liveInfo.chatId || 'default') !== send.originChatId) return false;
      if (String(liveInfo.floor || 'latest') !== send.originFloor) return false;
      if (String(liveInfo.swipe ?? '0') !== send.originSwipe) return false;
      for (const item of items) {
        if (item?.scope) {
          if (item.scope.sessionId && liveInfo.sessionId && item.scope.sessionId !== liveInfo.sessionId) return false;
          if (item.scope.chatId && liveInfo.chatId && String(item.scope.chatId) !== String(liveInfo.chatId)) return false;
        }
      }
    }
  }
  return true;
}

// Continue, swipe and regenerate still need the user's custom prompts. Rebuild
// without W03 so neither a standalone prompt nor an empty protocol wrapper leaks.
export function withoutDaoquScan(entries) {
  const rebuild = preparedPrompts.get(entries)?.withoutDaoqu;
  return rebuild ? rebuild() : entries;
}

export function confirmMainChatActions(entries) {
  const send = preparedPrompts.get(entries);
  preparedPrompts.delete(entries);
  if (!send) return { ok: true, confirmedWidgetIds: [], failedWidgetIds: [], rejectedSnippets: [] };
  if (!isMainChatSendContextStillValid(send, send.matches)) {
    return collectAllPreparedFailurePayload(send.matches);
  }
  const byWidget = new Map();
  for (const item of send.matches) {
    if (item.delta && entries.includes(item.entry) && item.entry.content?.includes(item.compiledText)) {
      const claimed = claimDaoquDelta(item.delta,send.hostDeps?.getStatData?.() || send.statData,send.hostDeps);
      if (!claimed) return collectAllPreparedFailurePayload(send.matches);
      Object.assign(item,claimed);
    }
    const { entry, compiledText, scope, actionId, widgetId } = item;
    if (entries.includes(entry) && entry.content?.includes(compiledText)) {
      if (widgetId && actionId) {
        if (!byWidget.has(widgetId)) byWidget.set(widgetId, []);
        byWidget.get(widgetId).push({ actionId, scope, entry, compiledText });
      }
    }
  }
  const confirmedWidgetIds = [];
  const failedWidgetIds = [];
  const rejectedSnippets = [];
  const recordRejectedItems = (widgetId, items) => {
    if (!failedWidgetIds.includes(widgetId)) failedWidgetIds.push(widgetId);
    for (const it of items) {
      const txt = String(it?.compiledText || '').trim();
      if (txt && !rejectedSnippets.includes(txt)) rejectedSnippets.push(txt);
    }
  };
  const chatId = send.info.chatId || 'default';
  const sessionId = send.info.sessionId || '';
  const needsAsyncCommit = [...byWidget.keys()].some(
    (wid) => !restrictedWidget(wid) && Boolean(resolveHostRecord(send.hostDeps, send.statData, sessionId))
  );

  const buildWidgetCandidate = (widgetId, items) => {
    const actionIds = items.map((x) => x.actionId);
    const freshIds = [];
    const stagedRetryIds = [];
    for (const aid of actionIds) {
      const act = actionLedger.actionsById[aid];
      const existingAtt = act?.activeRequestId ? actionLedger.attemptsById[act.activeRequestId] : null;
      if (act?.status === ACTION_STATUSES.SENDING && existingAtt?.channel === 'main-chat' && existingAtt.injected === false) {
        stagedRetryIds.push(aid);
      } else {
        freshIds.push(aid);
      }
    }
    let nextLedger = actionLedger;
    let mintedReqId = '';
    if (freshIds.length > 0) {
      const att = beginAttempt(nextLedger, {
        chatId,
        widgetId,
        actionIds: freshIds,
        requestId: nextUniqueRequestId(),
        channel: 'main-chat',
        injected: true,
        originFloor: String(send.info.floor || 'latest'),
        originSwipe: String(send.info.swipe ?? '0'),
        expectedReplyFloor: String(send.info.nextFloor),
      });
      if (!att.ok) return { ok: false };
      nextLedger = att.state;
      mintedReqId = att.attempt.requestId;
    }
    if (stagedRetryIds.length > 0) {
      const nextAttempts = { ...nextLedger.attemptsById };
      for (const aid of stagedRetryIds) {
        const reqId = nextLedger.actionsById[aid]?.activeRequestId;
        if (reqId && nextAttempts[reqId]) {
          nextAttempts[reqId] = {
            ...nextAttempts[reqId],
            injected: true,
            originFloor: String(send.info.floor || 'latest'),
            originSwipe: String(send.info.swipe ?? '0'),
            expectedReplyFloor: String(send.info.nextFloor),
          };
        }
      }
      nextLedger = { ...nextLedger, attemptsById: nextAttempts };
    }
    return { ok: true, actionIds, nextLedger, mintedReqId };
  };

  if (needsAsyncCommit) {
    return (async () => {
      const allItems = send.matches;
      const savedWidgets = [];
      const abortCandidates = [];
      let contextInvalidated = false;

      // Exact disk ownership check: true iff disk still holds THIS operation's exact `main-chat-send`
      // commit (not overwritten by a user cancel or newer write).
      const doesDiskStillOwnSavedCommit = (saved) => {
        if (!saved.opId) return false;
        const store = resolveBoundHostStore(
          send.hostDeps,
          sessionId,
          chatId,
          saved.widgetId,
          saved.built.actionIds
        );
        if (typeof store?.getWidgetState !== 'function') return false;
        const liveBucket = store.getWidgetState(saved.widgetId);
        const liveV2 = liveBucket && typeof liveBucket === 'object' ? liveBucket.v2 : null;
        if (!liveV2 || String(liveV2.lastOpId || '').trim() !== saved.opId) {
          return false;
        }
        const liveActive = Array.isArray(liveV2?.actionLedger?.active) ? liveV2.actionLedger.active : null;
        if (!liveActive) return false;
        return saved.built.actionIds.every((aid) =>
          liveActive.some((a) => String(a?.actionId || '') === aid && a.status === ACTION_STATUSES.SENDING)
        );
      };

      // Per-action disk abort selector: finds ONLY the exact action IDs from this batch that still
      // reside on disk as either our own `SENDING` commit OR an unsent `QUEUED`/`RETRYABLE` sibling
      // from the exact same invalidated origin floor/swipe (e.g., sibling B left behind when A was
      // cancelled before swiping). Never touches cancelled actions, newer branch writes, or external
      // `SENDING`/`NEEDS_REVIEW` records from other operations.
      const resolveAbortableActionIds = (saved, liveV2) => {
        const liveActive = Array.isArray(liveV2?.actionLedger?.active) ? liveV2.actionLedger.active : null;
        if (!liveV2 || !liveActive || liveActive.length === 0) return [];
        const exactOwnCommit = Boolean(saved.opId && String(liveV2.lastOpId || '').trim() === saved.opId);
        const staleFloor = String(send.info.floor ?? '').trim();
        const staleSwipe = String(send.info.swipe ?? '0').trim();
        const abortIds = [];
        for (const aid of saved.built.actionIds) {
          const diskItem = liveActive.find((a) => String(a?.actionId || '') === aid);
          if (!diskItem) continue;
          if (exactOwnCommit && diskItem.status === ACTION_STATUSES.SENDING) {
            abortIds.push(aid);
            continue;
          }
          const isUnsentOnDisk =
            (diskItem.status === ACTION_STATUSES.QUEUED || diskItem.status === ACTION_STATUSES.RETRYABLE) &&
            !diskItem.hasExternalAttempt &&
            diskItem.externalWriteRisk !== true;
          if (!isUnsentOnDisk) continue;
          const itemFloor = String(diskItem.messageId ?? '').trim();
          const itemSwipe =
            diskItem.swipeId !== undefined && diskItem.swipeId !== null ? String(diskItem.swipeId).trim() : '';
          const floorMatches =
            !staleFloor || staleFloor === 'latest' || !itemFloor || itemFloor === 'latest' || itemFloor === staleFloor;
          const swipeMatches = itemSwipe === '' || itemSwipe === staleSwipe;
          if (floorMatches && swipeMatches) {
            abortIds.push(aid);
          }
        }
        return abortIds;
      };

      // Publish/sendability check: requires BOTH disk ownership (when durable) AND live memory sendability.
      const isSavedWidgetStillSendable = (saved) => {
        if (saved.opId && !doesDiskStillOwnSavedCommit(saved)) {
          return false;
        }
        for (const aid of saved.built.actionIds) {
          const liveAct = actionLedger.actionsById[aid];
          if (!liveAct) return false;
          const stillSendableInMem =
            liveAct.status === ACTION_STATUSES.QUEUED ||
            liveAct.status === ACTION_STATUSES.RETRYABLE ||
            (liveAct.status === ACTION_STATUSES.SENDING &&
              actionLedger.attemptsById[liveAct.activeRequestId]?.channel === 'main-chat' &&
              actionLedger.attemptsById[liveAct.activeRequestId]?.injected === false);
          if (!stillSendableInMem) return false;
        }
        return true;
      };

      const abortSavedWidgetIfSameChat = async (saved) => {
        const { widgetId, built } = saved;
        const hostRec = resolveHostRecord(send.hostDeps, send.statData, sessionId);
        if (!hostRec || hostRec.destroyed || isHostDestroyedForStore(send.hostDeps, send.statData, sessionId)) {
          return;
        }
        const liveCtx = hostRec.getStContext?.() || null;
        const liveChat = liveCtx
          ? String(hostRec.getActiveChatId ? hostRec.getActiveChatId(liveCtx) : liveCtx.chatId || '').trim()
          : '';
        // Never write cleanup into a switched or blank chat!
        if (!liveChat || liveChat !== chatId) return;
        const store = resolveBoundHostStore(send.hostDeps, sessionId, chatId, widgetId, built.actionIds);
        const stored = store?.getWidgetState?.(widgetId);
        const abortIds = resolveAbortableActionIds(saved, stored?.v2);
        if (!abortIds.length) return;
        const abortFromSnapshot = stableJsonStr(stored);
        // Change only this batch in memory as well.
        let cleanupLedger = actionLedger;
        const reqToFail =
          built.mintedReqId ||
          built.nextLedger.actionsById[abortIds[0]]?.activeRequestId ||
          '';
        if (reqToFail && cleanupLedger.attemptsById?.[reqToFail]) {
          const failed = failAttempt(cleanupLedger, reqToFail, {
            reason: '主聊发送前楼层或分支已变化，已中止注入',
          });
          if (failed.ok) cleanupLedger = failed.state;
        }
        const cleanRes = invalidateLedgerActions(
          cleanupLedger,
          (item) => item.widgetId === widgetId && item.chatId === chatId && abortIds.includes(item.actionId),
          'main-chat-context-changed'
        );
        cleanupLedger = cleanRes.state;
        actionLedger = mergeLedgerChanges(actionLedger, cleanupLedger, {
          chatId,
          widgetId,
          actionIds: abortIds,
        });
        try {
          await commitDurableActionLedgerAsync(send.hostDeps, {
            chatId,
            widgetId,
            sessionId,
            abortFromSnapshot,
            opTag: 'main-chat-abort',
            statData: send.statData,
            actionIds: abortIds,
            requireStrongConfirmation: false,
          });
        } catch (err) {
          console.warn('[MysticEye] main-chat-abort cleanup warning:', err);
        }
        notifyActionLedgerChanged('invalidated', widgetId, chatId);
      };

      for (const [widgetId, items] of byWidget.entries()) {
        if (!isMainChatSendContextStillValid(send, allItems)) {
          contextInvalidated = true;
          recordRejectedItems(widgetId, items);
          break;
        }
        const built = buildWidgetCandidate(widgetId, items);
        if (!built.ok) {
          recordRejectedItems(widgetId, items);
          continue;
        }
        const commitRes = await commitDurableActionLedgerAsync(send.hostDeps, {
          chatId,
          widgetId,
          sessionId,
          candidateLedger: built.nextLedger,
          opTag: 'main-chat-send',
          statData: send.statData,
          actionIds: built.actionIds,
          requireStrongConfirmation: Boolean(resolveHostRecord(send.hostDeps, send.statData, sessionId)),
          verifyLedger: (ledger) =>
            Array.isArray(ledger?.active) &&
            built.actionIds.every((id) => ledger.active.some((a) => a.actionId === id && a.status === ACTION_STATUSES.SENDING)),
        });
        if (!commitRes.ok) {
          if (commitRes.destroyed || commitRes.chatChanged) {
            contextInvalidated = true;
            recordRejectedItems(widgetId, items);
            break;
          }
          abortCandidates.push({ widgetId, items, built, opId: '' });
          recordRejectedItems(widgetId, items);
          if (!isMainChatSendContextStillValid(send, allItems)) {
            contextInvalidated = true;
            break;
          }
          continue;
        }
        const savedEntry = { widgetId, items, built, opId: String(commitRes.opId || '').trim() };
        savedWidgets.push(savedEntry);
        abortCandidates.push(savedEntry);
        // Re-verify ENTIRE batch context after EVERY async save!
        if (!isMainChatSendContextStillValid(send, allItems)) {
          contextInvalidated = true;
          break;
        }
      }

      // Final batch-wide re-verification right before publishing & injecting ANY widget!
      if (!contextInvalidated && !isMainChatSendContextStillValid(send, allItems)) {
        contextInvalidated = true;
      }

      if (contextInvalidated) {
        for (const [wid, items] of byWidget.entries()) {
          recordRejectedItems(wid, items);
        }
        for (const saved of abortCandidates) {
          await abortSavedWidgetIfSameChat(saved);
        }
        return { ok: false, confirmedWidgetIds: [], failedWidgetIds, rejectedSnippets };
      }

      for (const saved of savedWidgets) {
        const { widgetId, items, built } = saved;
        // Per-widget liveness check: reject any action cancelled or superseded while awaiting sibling saves
        if (!isSavedWidgetStillSendable(saved)) {
          recordRejectedItems(widgetId, items);
          continue;
        }
        actionLedger = mergeLedgerChanges(actionLedger, built.nextLedger, {
          chatId,
          widgetId,
          actionIds: built.actionIds,
        });
        for (const { scope, actionId } of items) {
          scope.mainFloor = String(send.info.nextFloor);
          scope.requestId = actionLedger.actionsById[actionId]?.activeRequestId || built.mintedReqId;
        }
        confirmedWidgetIds.push(widgetId);
        notifyActionLedgerChanged('sending', widgetId, chatId);
      }
      return { ok: failedWidgetIds.length === 0, confirmedWidgetIds, failedWidgetIds, rejectedSnippets };
    })();
  }

  for (const [widgetId, items] of byWidget.entries()) {
    if (!isMainChatSendContextStillValid(send, items)) {
      recordRejectedItems(widgetId, items);
      continue;
    }
    const built = buildWidgetCandidate(widgetId, items);
    if (!built.ok) {
      recordRejectedItems(widgetId, items);
      continue;
    }
    const commitRes = commitDurableActionLedgerSync(send.hostDeps, {
      chatId,
      widgetId,
      sessionId,
      candidateLedger: built.nextLedger,
      opTag: 'main-chat-send',
      statData: send.statData,
      actionIds: built.actionIds,
    });
    if (!commitRes.ok) {
      recordRejectedItems(widgetId, items);
      continue;
    }
    actionLedger = mergeLedgerChanges(actionLedger, built.nextLedger, {
      chatId,
      widgetId,
      actionIds: built.actionIds,
    });
    for (const { scope, actionId } of items) {
      scope.mainFloor = String(send.info.nextFloor);
      scope.requestId = actionLedger.actionsById[actionId]?.activeRequestId || built.mintedReqId;
    }
    confirmedWidgetIds.push(widgetId);
    notifyActionLedgerChanged('sending', widgetId, chatId);
  }
  return { ok: failedWidgetIds.length === 0, confirmedWidgetIds, failedWidgetIds, rejectedSnippets };
}

export function bindExtraReply(parsed, pending) {
  const ids = extraReplies.get(parsed) || new Set();
  for (const action of pending) ids.add(action.actionId || action.id);
  extraReplies.set(parsed, ids);
}

// Use the same target filter before publishing a transport reply and before
// ingesting one. The request's live action scope, never a reply, owns the list.
export function filterDaoquReply(widget, access, pending, payload) {
  if (!isDaoqu(widget)) return null;
  for (const item of pending) {
    const scope = actionScopesById.get(item.actionId || item.id);
    if (!scope || !sameAccess(scope,access.context)) continue;
    const members = scanMembers(widget,access,scope.scanHead);
    const filtered = matchedReports(payload, members, !scope.scanHead || scope.scanHead.length === 1);
    if (filtered) return {item, members, payload:filtered};
  }
  return null;
}

const savingScans = new Set();
const scanCommits = new WeakMap();
export const getDaoquCommit = parsed => scanCommits.get(parsed);
const scanPlanKey = Symbol('host scan plan');
const scanViewKey = Symbol('host scan prompt');

function continueDaoquQueue(widget, access, store, actionId, scan) {
  const scope = actionScopesById.get(actionId);
  if (!scope?.scanHead || scope.delta) return;
  const done = new Set(scan.changes.map(change => change.key));
  const missed = scope.scanHead.filter(row => !done.has(row.key));
  if (missed.length) {
    emitDirectHostNotify(store,'warning', '本批有 ' + missed.length + ' 人未收到有效报告，原档案已保留。');
  }
  // Never repeat an external call. Only a confirmed main-chat batch can
  // schedule a previously unsent tail for the user's next turn.
  if (!scope.mainFloor || !scope.scanTail?.length) return;
  const live = resolveWidgetAccess(widget,store.getStatData(),{side:scope.side,targetCharName:scope.target});
  if (!live.panel || !sameAccess(scope,live.context) || !live.context.inScene) return;
  const rows = scope.scanTail.filter(row => scanMembers(widget,live,[row]).length);
  if (!rows.length) return;
  const bridge = createL2WidgetBridge(widget,{...store,side:scope.side,targetCharName:scope.target});
  void bridge.enqueueAction({focusNote:scope.scanFocus},{
    [scanPlanKey]:rows, batchSize:scope.scanSize, immediate:false,
  }).then(result => {
    if (!result?.ok) emitDirectHostNotify(store,'warning','下批未能入队，请重新确认目标。');
  }).catch(err => emitDirectHostNotify(store,'error','下批入队失败：' + err.message));
}

function findMatchingAttemptForWidget(widgetId, requestId, chatId = '') {
  const cleanReq = String(requestId || '').trim();
  if (!cleanReq) return null;
  const direct = getAttemptById(actionLedger, cleanReq);
  if (direct && direct.widgetId === widgetId && (!chatId || direct.chatId === chatId)) {
    return direct;
  }
  const byNet = Object.values(actionLedger.attemptsById || {}).find(
    (a) => a && a.widgetId === widgetId && a.networkRequestId === cleanReq && (!chatId || a.chatId === chatId)
  );
  return byNet || null;
}

function matchingReplyIds(widget, pending, parsed, requestId, messageId, reprocess, chatId = '') {
  if (reprocess) return [];
  const cleanReq = String(requestId || '').trim();
  const cleanMsg = String(messageId ?? '');
  const ids = new Set(pending.map((item) => item.actionId || item.id));
  const received = extraReplies.get(parsed);
  const attForReq = cleanReq ? findMatchingAttemptForWidget(widget.id, cleanReq, chatId) : null;

  return listRawWidgetActions(widget.id, chatId || null)
    .filter((item) => {
      if (!ids.has(item.actionId)) return false;
      const scope = actionScopesById.get(item.actionId);
      if (!scope) return false;
      if (cleanReq) {
        if (attForReq) {
          return (
            attForReq.status === 'sending' &&
            item.status === ACTION_STATUSES.SENDING &&
            item.activeRequestId === attForReq.requestId &&
            attForReq.actionIds.includes(item.actionId)
          );
        }
        if (cleanReq.startsWith('act_')) {
          return (
            item.actionId === cleanReq &&
            item.status === ACTION_STATUSES.QUEUED &&
            !item.hasExternalAttempt &&
            (!item.attemptIds || item.attemptIds.length === 0) &&
            String(scope.floor) === cleanMsg
          );
        }
        if (received?.has(item.actionId)) return true;
        return false;
      }
      if (received?.has(item.actionId)) return true;
      if (item.status === ACTION_STATUSES.QUEUED && String(scope.floor) === cleanMsg) return false;
      if (item.status === ACTION_STATUSES.SENDING && item.activeRequestId) {
        const mainAtt = getAttemptById(actionLedger, item.activeRequestId);
        if (mainAtt && mainAtt.channel === 'main-chat' && mainAtt.status === 'sending' && mainAtt.injected !== false) {
          return String(mainAtt.expectedReplyFloor) === cleanMsg;
        }
      }
      // W03 only accepts an injected, still-sending main attempt. A later
      // edit of the same message must not reanimate a failed or staged retry.
      return !isDaoqu(widget) && String(scope.mainFloor) === cleanMsg && String(scope.floor) !== cleanMsg;
    })
    .map((item) => item.actionId);
}

// Only a previously published batch can have a reply outstanding. A retry
// staged for the next prompt and an unconfirmed save have not been published.
function retainMainChatReviewsOnSwipe(sessionId, revision) {
  for (const id of Object.values(actionLedger.queues).flat()) {
    const scope = actionScopesById.get(id);
    if (!scope || scope.sessionId !== sessionId || scope.revision !== revision - 1 || scope.target) continue;
    const action = actionLedger.actionsById[id];
    if (!action || action.allowedChannel !== 'main-chat' || restrictedWidget(action.widgetId)) continue;
    if (action.status === ACTION_STATUSES.SENDING) {
      const attempt = actionLedger.attemptsById[action.activeRequestId];
      if (!attempt?.injected || scope.requestId !== action.activeRequestId) continue;
      actionLedger = markNeedsReview(actionLedger, {
        actionId: id, reason: '上轮主聊已注入，切换分支后请核对结果',
      }).state;
    } else if (action.status !== ACTION_STATUSES.NEEDS_REVIEW) {
      continue;
    }
    // Carry only the review into this revision. Old replies cannot settle it.
    scope.revision = revision;
    delete scope.mainFloor;
    delete scope.requestId;
  }
}

// A user turn can finish without a prompt-ready callback (or while another
// model has the prompt lock). Only retain an unsent, manually queued scan on
// this host's immediately following user/assistant pair. Never accept the
// unrequested reply or carry an authorization across branches.
function retainSkippedScans(sessionId, chatId, activeFloor, present) {
  const ids = actionLedger.queues[ledgerQueueKey(chatId, 'daoqu-yudie')];
  if (!ids?.length) return;
  const reason = '玉牒点名未随正文发送。请在待办栏点重试，再发一条消息。';
  for (const id of ids) {
    const item = actionLedger.actionsById[id];
    const scope = actionScopesById.get(id);
    if (scope?.sessionId !== sessionId || scope.delta || item.allowedChannel !== 'main-chat' ||
        !['scan_single', 'scan_batch'].includes(item.kind) || Number(activeFloor) !== scope.queuedChatLength + 1 ||
        scope.mainFloor === activeFloor || (scope.presence && !present(scope.target, scope.group))) continue;
    const store = actionStoreById.get(item.actionId);
    const { ctx, liveChatId } = getHostContextForStore(store, null, sessionId);
    const chat = ctx?.chat;
    const reply = chat?.[activeFloor];
    const user = chat?.[Number(activeFloor) - 1];
    if (!Array.isArray(chat) || liveChatId !== item.chatId || !reply || reply !== chat.at(-1) ||
        reply.is_user || reply.is_system || !user?.is_user || user.is_system ||
        !matchesActionOrigin(item, { floor:activeFloor }, chat)) continue;
    const next = markMainChatSkipped(actionLedger, item.actionId, reason);
    if (next === actionLedger) continue;
    actionLedger = next;
    scope.floor = activeFloor;
    delete scope.mainFloor;
    delete scope.requestId;
    emitDirectHostNotify(store, 'warning', reason);
    notifyActionLedgerChanged('retryable', item.widgetId, item.chatId);
  }
}

export function invalidateFortuneActions(sessionId, { onlyTargets = false, group, chatId, activeFloor, present, swipeRevision } = {}) {
  if (swipeRevision !== undefined) retainMainChatReviewsOnSwipe(sessionId, swipeRevision);
  if (activeFloor !== undefined) retainSkippedScans(sessionId, chatId, activeFloor, present);
  const res = invalidateLedgerActions(
    actionLedger,
    (item) => {
      if (item.status === ACTION_STATUSES.DRAFT) {
        const scope = actionScopesById.get(item.draftId);
        if (!scope || scope.sessionId !== sessionId) return false;
        if (activeFloor !== undefined) {
          if (scope.presence && !present(scope.target, scope.group)) return true;
          return restrictedWidget(item.widgetId) && scope.floor !== activeFloor;
        }
        if (onlyTargets && !scope.target) return false;
        if (group && group !== scope.group) return false;
        return true;
      }
      const scope = actionScopesById.get(item.actionId);
      if (scope?.sessionId !== sessionId) return false;
      if (swipeRevision !== undefined && scope.revision === swipeRevision &&
          item.status === ACTION_STATUSES.NEEDS_REVIEW) return false;
      if (activeFloor !== undefined) {
        if (scope.presence && !present(scope.target, scope.group)) return true;
        return restrictedWidget(item.widgetId) && scope.floor !== activeFloor && scope.mainFloor !== activeFloor;
      }
      if (onlyTargets && !scope.target) return false;
      if (group && group !== scope.group) return false;
      return true;
    },
    activeFloor !== undefined ? 'floor-or-presence-changed' : onlyTargets ? 'target-switched' : 'access-invalidated'
  );
  actionLedger = res.state;
  if (activeFloor === undefined && !onlyTargets && Array.isArray(res.needsReviewIds)) {
    for (const id of res.needsReviewIds) {
      const scope = actionScopesById.get(id);
      if (scope) scope.permission = false;
    }
  }
}

function pendingFor(widget, access) {
  const chatId = access?.context?.chatId ? String(access.context.chatId) : 'default';
  const all = getActiveQueue(actionLedger, chatId, widget.id);
  if (!all.length || !access) return [];
  const activeIds = new Set([...access.main, ...access.chips]);
  const chat = actionOriginChat(access);
  const valid = [];
  const toInvalidate = new Set();
  for (const item of all) {
    const scope = actionScopesById.get(item.actionId);
    if (!scope || !sameAccess(scope, access.context)) continue;
    if (scope.presence && access.context.awaitingScene && !access.context.inScene) continue;
    if ((item.status === ACTION_STATUSES.QUEUED || item.status === ACTION_STATUSES.RETRYABLE) &&
        !matchesActionOrigin(item, access.context, chat)) {
      toInvalidate.add(item.actionId);
      continue;
    }
    if (!access.panel || !scope.ids.every((id) => activeIds.has(id)) || !canQueue(widget, access, item.record || item, scope, item.status)) {
      toInvalidate.add(item.actionId);
      continue;
    }
    valid.push(projectPendingRecord(item));
  }
  if (toInvalidate.size > 0) {
    const res = invalidateLedgerActions(actionLedger, (a) => toInvalidate.has(a.actionId), 'scope-mismatch');
    actionLedger = res.state;
  }
  return valid;
}

function removeScopedPending(widget, access, ids = null) {
  const targetSet = new Set(
    pendingFor(widget, access)
      .filter((r) => !ids || ids.includes(r.id) || ids.includes(r.actionId))
      .map((r) => r.actionId || r.id)
  );
  if (!targetSet.size) return;
  const res = invalidateLedgerActions(actionLedger, (a) => targetSet.has(a.actionId), 'cleared-by-dispatch');
  actionLedger = res.state;
}

function widgetOptions(widget, snapshot, host, opts) {
  if (widget.id !== 'tianming-zaohua-tai' || opts.side !== 'char') return opts;
  let condensed = false;
  if (opts.targetCharName === '灵汐' && typeof widget.getLingxiMeta === 'function') {
    const bridge = createHeadlessL2WidgetBridge(widget, {
      ...host, side: 'user', actualSide: 'user', targetCharName: '', charName: '',
      hasExternalTarget: false, getStatData: () => snapshot,
    });
    condensed = widget.getLingxiMeta(bridge)?.isCondensed === true;
  }
  return { ...opts, condensed };
}

export function resolveDispatchAccess(widget, statData, params = {}) {
  const host = params.hostDeps || {};
  const denied = { allowed: false, pending: [], deps: {}, access: null };
  if (!widget || !matchesChat(statData, params.meta)) return denied;
  const previous = snapshotAccess(sourceStat(statData));
  let snapshot = statData;
  try {
    if (host.getStatData) snapshot = host.getStatData();
  } catch {
    return denied;
  }
  const token = snapshotAccess(sourceStat(snapshot));
  if (!matchesChat(snapshot, params.meta) || (previous && (!previous.valid() || !token
    || previous.sessionId !== token.sessionId || previous.revision !== token.revision
    || previous.floor !== token.floor || previous.swipe !== token.swipe))) return denied;
  const request = String(params.meta?.requestId || '').trim();
  const activeChatKey = String(token?.chatId || host.chatId || params.chatId || 'default');
  const attemptForReq = request ? findMatchingAttemptForWidget(widget.id, request, activeChatKey) : null;
  const strictHostImmediate =
    params.channel === 'immediate' &&
    (params.strictAttempt === true || Boolean(resolveHostRecord(host, snapshot, token?.sessionId || '')));
  const isUnattemptedLegacyAct = (() => {
    if (!request || attemptForReq || !request.startsWith('act_')) return false;
    const rawAct = actionLedger.actionsById[request];
    if (
      !rawAct ||
      rawAct.widgetId !== widget.id ||
      rawAct.chatId !== activeChatKey ||
      rawAct.status !== ACTION_STATUSES.QUEUED ||
      rawAct.hasExternalAttempt ||
      rawAct.activeRequestId ||
      (Array.isArray(rawAct.attemptIds) && rawAct.attemptIds.length > 0)
    ) {
      return false;
    }
    const hasAnySendingAttempt = Object.values(actionLedger.attemptsById || {}).some(
      (a) => a && a.widgetId === widget.id && a.chatId === activeChatKey && a.status === 'sending'
    );
    return !hasAnySendingAttempt;
  })();
  if (strictHostImmediate) {
    if (!request) return denied;
    if (attemptForReq) {
      if (
        attemptForReq.status !== 'sending' ||
        attemptForReq.chatId !== activeChatKey ||
        attemptForReq.channel === 'main-chat'
      ) {
        return denied;
      }
    } else if (!isUnattemptedLegacyAct) {
      return denied;
    }
  }
  const currentAction = (!strictHostImmediate || isUnattemptedLegacyAct) && !attemptForReq && request.startsWith('act_');
  const buffer = listRawWidgetActions(widget.id, activeChatKey);
  const bound = buffer
    .filter((r) => {
      if (token && isDaoqu(widget) && !currentScanScope(actionScopesById.get(r.actionId),snapshot)) return false;
      if (attemptForReq) return attemptForReq.actionIds.includes(r.actionId);
      return !currentAction || r.actionId === request;
    })
    .map((r) => actionScopesById.get(r.actionId))
    .find(
      (s) =>
        s && (token ? s.sessionId === token.sessionId : s.chatId === String(host.chatId ?? params.chatId ?? ''))
    );
  const explicit = params.targetCharName || params.charName || host.targetCharName;
  const selfName = String(safeVal(safeVal(snapshot?.主角)?.姓名) || '').trim();
  const selfAlias = bound?.side === 'user' && !bound.target && (explicit === selfName ||
    (widget.id === 'tianming-zaohua-tai' && explicit === '灵汐'));
  if ((currentAction && !bound) || (bound && explicit && bound.target !== explicit && !selfAlias)
    || (bound && params.actualSide && params.actualSide !== bound.side)) return denied;
  const proposed = targetOptions(host, bound
    ? { ...params, actualSide: bound.side, targetCharName: bound.target, charName: bound.target } : params);
  let opts;
  try {
    opts = widgetOptions(widget, snapshot, host, proposed);
  } catch {
    return denied;
  }
  const access = resolveWidgetAccess(widget, snapshot, opts);
  hydrateWidgetLedgerFromHost(host, access, widget.id);
  const pending = pendingFor(widget, access);
  if (!access.panel || (bound && (!sameAccess(bound, access.context) || !pending.length))
    || (currentAction && !pending.some(r => r.id === request))) return denied;
  if (attemptForReq && (attemptForReq.status !== 'sending' || attemptForReq.chatId !== activeChatKey)) {
    return denied;
  }
  const deps = {
    ...host, side: opts.side, actualSide: opts.side, targetCharName: opts.targetCharName,
    hasExternalTarget: opts.hasExternalTarget, access: host.access || params.access,
    isDaoyuan: host.isDaoyuan ?? params.isDaoyuan, getStatData: host.getStatData || (() => snapshot),
  };
  let requested = pending;
  if (attemptForReq) {
    const attSet = new Set(attemptForReq.actionIds || []);
    requested = pending.filter((item) => {
      const aid = item.actionId || item.id;
      const raw = actionLedger.actionsById[aid];
      return attSet.has(aid) && raw?.status === ACTION_STATUSES.SENDING && raw?.activeRequestId === attemptForReq.requestId;
    });
  } else if (currentAction) {
    requested = pending.filter((item) => item.id === request);
  }
  const sendablePending = requested.filter((item) => {
    const st = item.status || ACTION_STATUSES.QUEUED;
    if (isDaoqu(widget) && params.channel === 'extra-api' &&
        actionLedger.actionsById[item.actionId]?.allowedChannel === 'main-chat') return false;
    if (attemptForReq) {
      return st === ACTION_STATUSES.SENDING;
    }
    if (st === ACTION_STATUSES.QUEUED) return true;
    if (params.channel === 'immediate' && currentAction && st === ACTION_STATUSES.SENDING) return true;
    if (params.channel === 'main-chat' && st === ACTION_STATUSES.SENDING) {
      const raw = actionLedger.actionsById[item.actionId || item.id];
      const att = raw?.activeRequestId ? actionLedger.attemptsById[raw.activeRequestId] : null;
      if (att && att.channel === 'main-chat' && att.injected === false) return true;
    }
    if (params.allowRetry === true && st === ACTION_STATUSES.RETRYABLE) return true;
    return false;
  });
  if (isDaoqu(widget) && sendablePending.length) {
    if (shouldBlockUnconfirmedLegacyHydration({ widgetId: widget.id, hostDeps: host, statData: snapshot })) {
      return denied;
    }
    const active = sendablePending[0];
    const scope = actionScopesById.get(active.actionId);
    if (scope?.scanHead) {
      const view = scanPromptView(widget,access,scope.scanHead,readEffectiveWidgetState(host, widget.id, snapshot));
      if (!view) return denied;
      deps[scanViewKey] = {...view,pending:[active]};
    }
  } else if (isDaoqu(widget) && params.daoquDelta?.widget === widget && !pending.length) {
    if (shouldBlockUnconfirmedLegacyHydration({ widgetId: widget.id, hostDeps: host, statData: snapshot })) {
      return denied;
    }
    const view = scanPromptView(widget,access,params.daoquDelta.head,readEffectiveWidgetState(host, widget.id, snapshot));
    if (!view) return denied;
    deps[scanViewKey] = {...view,pending:[]};
  }
  return {
    allowed: true,
    access,
    pending: clonePlain(requested),
    sendablePending: clonePlain(sendablePending),
    deps,
  };
}

function bridgeReader(widget, host) {
  const opts = { ...targetOptions(host), group: widgetGroup(widget?.id)?.group };
  const lifetime = widgetLifetimes.get(widget);
  const stat = () => host.getStatData?.() || {};
  let initial;
  try {
    initial = accessToken(fortuneContext(sourceStat(stat()), opts));
  } catch {
    return () => null;
  }
  return (inventoryOnly = false, forMount = false) => {
    try {
      if (widgetLifetimes.get(widget) !== lifetime) return null;
      const snapshot = stat();
      if (isHostDestroyedForStore(host, snapshot)) return null;
      const result = resolveWidgetAccess(widget, snapshot, widgetOptions(widget, snapshot, host, opts));
      // Read the refreshed chip list, but never reuse the old writer after
      // its effective keys changed. A re-render supplies a fresh bridge.
      const token = inventoryOnly ? { ...initial, groupEpoch: result.context.groupEpoch } : initial;
      if (!sameAccess(token, result.context)) return null;
      if (!result.panel && forMount && globalDebugForceUnlock && widgetRegistry.get(widget.id) === widget) {
        const preview = liveWidgetAccess(widget, snapshot, opts, true, true);
        return preview.panel ? preview : null;
      }
      pendingFor(widget, result);
      return result.panel ? result : null;
    } catch {
      return null;
    }
  };
}

function requiresScene(access, record) {
  return record?.requiresPresence === true ||
    (access.context.target && ['L2-03','L2-04'].includes(access.context.group));
}

function canQueue(widget, access, record, scope, status) {
  if (!access?.panel || listOnly(access)) return false;
  if ((record?.feature || record?.sourceIds || record?.settle) && !checkFortuneAction(access, record)) return false;
  if (requiresScene(access, record) && access.context.inScene !== true) return false;
  if (!restrictedWidget(widget.id)) return true;
  if (!scope?.delta && access.context.target && access.context.selected && access.context.target !== access.context.selected) return false;
  if (isDaoqu(widget) && scope?.scanHead) {
    const members = scanMembers(widget,access,scope.scanHead);
    return status === ACTION_STATUSES.SENDING || status === ACTION_STATUSES.NEEDS_REVIEW
      ? members.length > 0 : members.length === scope.scanHead.length;
  }
  if (isDaoqu(widget) && ['scan_batch','scan_delta'].includes(record?.kind)) return false;
  return matchesActionTargets(access, record);
}

/**
 * Returns a copy of pending actions queued for a specific widget id (optionally scoped to chatId).
 */
export function getWidgetPendingBuffer(widgetId, opts = {}) {
  const cleanId = String(widgetId || '').trim();
  const chatId = opts?.chatId !== undefined && opts?.chatId !== null ? String(opts.chatId) : null;
  return listRawWidgetActions(cleanId, chatId).map(projectPendingRecord);
}

/**
 * Clears pending actions queued for a specific widget id / chatId (or resets all queues if omitted).
 */
export function clearWidgetPendingBuffer(widgetId, opts = {}) {
  const cleanId = String(widgetId || '').trim();
  const chatId = opts?.chatId !== undefined && opts?.chatId !== null ? String(opts.chatId) : null;
  if (!cleanId && chatId === null) {
    actionLedger = createLedgerState();
    actionScopesById.clear();
    receiptScopesByActionId.clear();
    actionStoreById.clear();
    hostStoreBySessionWidget.clear();
    hydratedByStoreFn = new WeakMap();
    clearWidgetRollbackFrozen();
    clearAllReplyCommitCoordinatorState();
    inFlightIntentLocks.clear();
    inFlightResaveByActionId.clear();
    notifyActionLedgerChanged('clear', '', '');
    return;
  }
  const res = invalidateLedgerActions(
    actionLedger,
    (item) => (!cleanId || item.widgetId === cleanId) && (chatId === null || item.chatId === chatId),
    chatId !== null ? 'chat-switched' : 'buffer-cleared'
  );
  actionLedger = res.state;
  notifyActionLedgerChanged('clear', cleanId, chatId || '');
}

/**
 * Returns a compact deterministic signature of all non-empty active queues
 * (e.g. `"dao-body-jade:1,storage-bag:2"`) without leaking unauthorized hidden records.
 */
export function getPendingActionBuffersSignature(opts = {}) {
  const chatFilter = opts?.chatId !== undefined && opts?.chatId !== null ? String(opts.chatId) : null;
  const counts = new Map();
  for (const [qk, ids] of Object.entries(actionLedger.queues || {})) {
    const [qChat, qWid] = JSON.parse(qk);
    if (chatFilter !== null && qChat !== chatFilter) continue;
    let visibleCount = 0;
    for (const id of ids) {
      const a = actionLedger.actionsById[id];
      if (!a || a.status === ACTION_STATUSES.INVALIDATED || a.status === ACTION_STATUSES.SETTLED) continue;
      if (restrictedWidget(qWid)) {
        const scope = actionScopesById.get(id);
        if (!scope?.permission) continue;
      }
      visibleCount += 1;
    }
    if (visibleCount > 0) {
      counts.set(qWid, (counts.get(qWid) || 0) + visibleCount);
    }
  }
  if (counts.size === 0) return '';
  return [...counts.entries()]
    .map(([wid, len]) => `${wid}:${len}`)
    .sort()
    .join(',');
}

/**
 * Exposes read-only ledger inspection & host transition helpers for Stage 1C orchestration.
 */
export function getActionLedgerSnapshot() {
  return clonePlain(actionLedger);
}

export function validateImmediateAttemptForHost({ snap, widgetId = '', requestId = '', hostId = '' } = {}) {
  const cleanWid = String(widgetId || '').trim();
  const cleanReq = String(requestId || '').trim();
  if (!cleanWid || !cleanReq) {
    return { ok: false, reason: '缺少有效的即时尝试请求号' };
  }
  const now = snapshotAccess(sourceStat(snap?.statData));
  if (!now || !now.valid() || !now.isDaoyuan) {
    return { ok: false, reason: '当前宿主快照无效或非道渊角色卡' };
  }
  if (isHostDestroyedForStore(null, snap?.statData, now.sessionId)) {
    return { ok: false, reason: '宿主适配器已销毁' };
  }
  const att = getAttemptById(actionLedger, cleanReq);
  const liveSid = sessionKeyOf(now.sessionId);
  const activeChat = String(now.chatId || 'default');
  if (!att) {
    // 1B compat ONLY for unattempted pure QUEUED actionId (`act_*`) when NO sending attempt exists for this widget
    if (cleanReq.startsWith('act_')) {
      const rawAct = actionLedger.actionsById[cleanReq];
      const hasAnySending = Object.values(actionLedger.attemptsById || {}).some(
        (a) => a && a.widgetId === cleanWid && a.chatId === activeChat && a.status === 'sending'
      );
      if (
        !hasAnySending &&
        rawAct &&
        rawAct.widgetId === cleanWid &&
        rawAct.chatId === activeChat &&
        rawAct.status === ACTION_STATUSES.QUEUED &&
        !rawAct.hasExternalAttempt &&
        !rawAct.activeRequestId &&
        (!Array.isArray(rawAct.attemptIds) || rawAct.attemptIds.length === 0)
      ) {
        const sc = actionScopesById.get(cleanReq);
        if (!sc || !liveSid || sessionKeyOf(sc.sessionId) === liveSid) {
          return { ok: true, requestId: cleanReq, legacyQueuedAction: true };
        }
      }
    }
    return { ok: false, reason: '即时请求号无效、未签发、已结束或通道不匹配' };
  }
  if (
    att.status !== 'sending' ||
    att.widgetId !== cleanWid ||
    att.chatId !== activeChat ||
    att.channel === 'main-chat' ||
    !Array.isArray(att.actionIds) ||
    att.actionIds.length === 0
  ) {
    return { ok: false, reason: '即时请求号无效、未签发、已结束或通道不匹配' };
  }
  const liveFloor = String(now.floor ?? 'latest');
  if (att.originFloor && att.originFloor !== 'latest' && liveFloor !== 'latest' && String(att.originFloor) !== liveFloor) {
    return { ok: false, reason: '即时请求所属楼层已变化' };
  }
  const liveSwipe = String(now.swipe ?? '0');
  if (att.originSwipe !== undefined && att.originSwipe !== '' && String(att.originSwipe) !== liveSwipe) {
    return { ok: false, reason: '即时请求所属分支已变化' };
  }
  for (const aid of att.actionIds) {
    const act = actionLedger.actionsById[aid];
    if (!act || act.status !== ACTION_STATUSES.SENDING || act.activeRequestId !== att.requestId) {
      return { ok: false, reason: '即时请求关联的动作状态不匹配' };
    }
    const sc = actionScopesById.get(aid);
    if (sc && liveSid && sessionKeyOf(sc.sessionId) !== liveSid) {
      return { ok: false, reason: '即时请求不属于当前宿主会话' };
    }
    if (hostId) {
      const store = actionStoreById.get(aid);
      const actHost = getHostPartitionId(store, snap?.statData, sc?.sessionId || liveSid);
      if (actHost && actHost !== hostId) {
        return { ok: false, reason: '即时请求不属于当前宿主适配器' };
      }
    }
  }
  return { ok: true, requestId: att.requestId, attempt: clonePlain(att) };
}

export function invalidateHostAdapterActions(hostId = '') {
  const cleanHost = String(hostId || '').trim();
  if (!cleanHost) return;
  for (const att of Object.values(actionLedger.attemptsById || {})) {
    if (!att || att.status !== 'sending') continue;
    const belongs = (att.actionIds || []).some((aid) => {
      const act = actionLedger.actionsById[aid];
      return act?.scopeKey === cleanHost;
    });
    if (belongs) {
      const failed = failAttempt(actionLedger, att.requestId, { reason: '宿主适配器已销毁', aborted: true });
      if (failed.ok) actionLedger = failed.state;
    }
  }
}

export async function beginWidgetAttemptAsync(params) {
  const res = beginAttempt(actionLedger, params);
  if (!res.ok) return res;
  const ids = Array.isArray(params?.actionIds) ? params.actionIds : [];
  const sid = ids.length ? getActionScopeSession(ids[0]) : sessionKeyOf(params?.sessionId || '');
  const store = params?.hostStore || null;
  const requireStrong = Boolean(resolveHostRecord(store, params?.statData || null, sid));
  const commitRes = await commitDurableActionLedgerAsync(store, {
    chatId: params?.chatId || 'default',
    widgetId: params?.widgetId || '',
    sessionId: sid,
    candidateLedger: res.state,
    opTag: 'begin-attempt',
    statData: params?.statData || null,
    actionIds: ids,
    requireStrongConfirmation: requireStrong,
    verifyLedger: (ledger) =>
      Array.isArray(ledger?.active) &&
      ids.every((id) => ledger.active.some((a) => a.actionId === id && a.status === ACTION_STATUSES.SENDING)),
  });
  if (commitRes.ok || commitRes.restrictedMemoryOnly) {
    actionLedger = res.state;
    notifyActionLedgerChanged('sending', params?.widgetId || '', params?.chatId || '');
    return res;
  }
  if (!resolveBoundHostStore(store, sid, params?.chatId || 'default', params?.widgetId || '', ids)) {
    actionLedger = res.state;
    notifyActionLedgerChanged('sending', params?.widgetId || '', params?.chatId || '');
    return res;
  }
  return { ok: false, saveFailed: true, deferred: Boolean(commitRes.deferred), reason: commitRes.reason || '保存尝试检查点失败' };
}

export function beginWidgetAttempt(params) {
  const res = beginAttempt(actionLedger, params);
  if (res.ok) {
    const ids = Array.isArray(params?.actionIds) ? params.actionIds : [];
    const sid = ids.length ? getActionScopeSession(ids[0]) : '';
    const commitRes = commitDurableActionLedgerSync(params?.hostStore || null, {
      chatId: params?.chatId || 'default',
      widgetId: params?.widgetId || '',
      sessionId: sid,
      candidateLedger: res.state,
      opTag: 'begin-attempt',
      actionIds: ids,
    });
    if (commitRes.ok || commitRes.restrictedMemoryOnly) {
      actionLedger = res.state;
      notifyActionLedgerChanged('sending', params?.widgetId || '', params?.chatId || '');
    } else if (!resolveBoundHostStore(params?.hostStore || null, sid, params?.chatId || 'default', params?.widgetId || '', ids)) {
      // Pure ledger unit tests with no hostStore attached still advance in-memory ledger
      actionLedger = res.state;
      notifyActionLedgerChanged('sending', params?.widgetId || '', params?.chatId || '');
    } else {
      return { ok: false, saveFailed: true, reason: commitRes.reason || '保存尝试检查点失败' };
    }
  }
  return res;
}

export function failWidgetAttempt(requestId, opts) {
  const att = getAttemptById(actionLedger, requestId);
  const res = failAttempt(actionLedger, requestId, opts);
  if (res.ok) {
    actionLedger = res.state;
    if (att) {
      // An automatic delta is optional. Absence of a change is not a
      // failed manual scan and must not leave a retry button or idle prompt.
      if (att.actionIds?.every(id => actionScopesById.get(id)?.delta)) {
        actionLedger = invalidateLedgerActions(actionLedger,
          item => att.actionIds.includes(item.actionId),'no-scan-change').state;
        notifyActionLedgerChanged('cleared',att.widgetId,att.chatId);
        return {...res,state:actionLedger};
      }
      const sid = att.actionIds?.length ? getActionScopeSession(att.actionIds[0]) : '';
      syncDurableActionLedger(null, att.chatId, att.widgetId, sid, att.actionIds);
      notifyActionLedgerChanged('retryable', att.widgetId, att.chatId);
    }
  }
  return res;
}

export function markWidgetActionSettling(params) {
  const res = markSettling(actionLedger, params);
  if (res.ok) {
    actionLedger = res.state;
    notifyActionLedgerChanged('settling', params?.widgetId || '', params?.chatId || '');
  }
  return res;
}

export function confirmWidgetActionSettled(params) {
  const res = confirmSettled(actionLedger, params);
  if (res.ok) {
    actionLedger = res.state;
    const wid = params?.widgetId || res.receipt?.widgetId || '';
    const cid = params?.chatId || res.receipt?.chatId || 'default';
    syncDurableActionLedger(null, cid, wid);
    notifyActionLedgerChanged('settled', wid, cid);
  }
  return res;
}

export function markWidgetActionNeedsReview(params) {
  const res = markNeedsReview(actionLedger, params);
  if (res.ok) {
    actionLedger = res.state;
    const wid = res.action?.widgetId || params?.widgetId || '';
    const cid = res.action?.chatId || params?.chatId || 'default';
    syncDurableActionLedger(null, cid, wid);
    notifyActionLedgerChanged('needs_review', wid, cid);
  }
  return res;
}

export function getWidgetActionReceipt(actionId) {
  return getReceiptByActionId(actionLedger, actionId);
}

bindLedgerCoordinator({
  getReceipt: (actionId) => getReceiptByActionId(actionLedger, actionId),
  markSettling: (params) => markWidgetActionSettling(params),
  confirmSettled: (params) => confirmWidgetActionSettled(params),
  markNeedsReview: (params) => markWidgetActionNeedsReview(params),
});

/**
 * Formats a widget's pendingActionBuffers into a compact structured summary string.
 * @param {Array<any>} pendingList
 * @returns {string}
 */
export function formatWidgetPendingActions(pendingList) {
  if (!Array.isArray(pendingList) || pendingList.length === 0) return '';
  return pendingList
    .slice(0, 5)
    .map((item) => {
      if (!item || typeof item !== 'object') return String(item || '');
      const { id: _id, widgetId: _wid, timestamp: _ts, ...rest } = item;
      return JSON.stringify(rest);
    })
    .filter(Boolean)
    .join('；');
}

function resolveBridgeIsMobile(hostDeps) {
  if (typeof hostDeps?.getIsMobile === 'function') {
    try {
      return Boolean(hostDeps.getIsMobile());
    } catch {
      return false;
    }
  }
  if (typeof hostDeps?.isMobile === 'boolean') return hostDeps.isMobile;
  if (typeof window !== 'undefined' && typeof window.innerWidth === 'number') {
    return window.innerWidth <= 640;
  }
  return false;
}

function resolveBridgeOutputMode(hostDeps) {
  if (typeof hostDeps?.getOutputMode === 'function') {
    try {
      return hostDeps.getOutputMode() === 'extra-api' ? 'extra-api' : 'main-chat';
    } catch {
      return 'main-chat';
    }
  }
  if (hostDeps?.outputMode === 'extra-api') return 'extra-api';
  return 'main-chat';
}

/**
 * Builds the standardized isomorphic `bridge` instance injected into a widget's
 * `mount / update / getBadge / sidecarSpec / promptSpec.buildContext` hooks.
 *
 * @param {any} widget
 * @param {{
 *   getStatData?: () => any,
 *   mutateStatData?: (fn: (draft: any) => any) => Promise<{ ok: boolean, statData?: any, blocked?: boolean, reason?: string }>,
 *   getWidgetState?: (widgetId: string) => any,
 *   setWidgetState?: (widgetId: string, patchOrFn: any) => any,
 *   getUiSettings?: (widgetId: string) => any,
 *   setUiSettings?: (widgetId: string, patch: any) => any,
 *   triggerImmediateAction?: (widgetId: string, record: any) => Promise<any>,
 *   abortExtraApiRequest?: (reason?: string) => any,
 *   openSubModal?: (opts: any) => void,
 *   closeSubModal?: (closeOpts?: any) => void,
 *   navigateToPeer?: (opts: { side?: 'user' | 'char', charName?: string, widgetId?: string }) => void,
 *   resolvePortrait?: (name: string, opts?: any) => any,
 *   notify?: (level: 'info' | 'success' | 'warning' | 'error', msg: string) => void,
 *   onWidgetStateChanged?: (widgetId: string) => void,
 *   getOutputMode?: () => 'main-chat' | 'extra-api',
 *   outputMode?: 'main-chat' | 'extra-api',
 *   isMobile?: boolean,
 *   getIsMobile?: () => boolean,
 * }} [hostDeps]
 */
export function createL2WidgetBridge(widget, hostDeps = {}) {
  const badge = hudBadgeSource(widget);
  if (badge) {
    return createHeadlessL2WidgetBridge(badge.widget, hudReadDeps(badge.stat, hostDeps));
  }
  const widgetId = widget?.id || 'unknown-widget';
  const getAccess = bridgeReader(widget, hostDeps);
  const issuedScanRows = isDaoqu(widget) ? new WeakMap() : null;
  const rollback = hostDeps[rollbackKey];
  const cleaning = () => rollback?.active === true;
  const denied = () => ({ ok: false, blocked: true, reason: '当前条件不允许此操作' });
  const allowsWrite = () => {
    const access = getAccess();
    return !rollback && !!access && !listOnly(access) &&
      (!requiresScene(access) || access.context.inScene === true);
  };

  // Only the existing 01/02 components have settlement code. A report,
  // directory or a future routing descriptor has no authority over MVU.
  const allowsSettlement = () => {
    const group = widgetGroup(widgetId)?.group;
    return (!group || group === 'L2-01' || group === 'L2-02') && allowsWrite();
  };

  let lastPreOverflowState = null;
  let suppressNextSuccessCount = 0;
  let unclaimedOptimisticW02 = null;
  let preClearSnapshot = null;
  let pendingFlushGuard = null;
  let blockedMixedFlush = false;
  let lastAddedW02MsgId = '';
  let readonlyNoticeTs = 0;
  let activeSettlementGuard = null;
  let staleCrossChatCancelOrigin = '';

  const initAccess = getAccess();
  if (typeof hostDeps?.getWidgetState === 'function' && typeof hostDeps?.setWidgetState === 'function') {
    registerSessionHostStore(
      initAccess?.context?.sessionId || '',
      initAccess?.context?.chatId || hostDeps.chatId || 'default',
      widgetId,
      hostDeps
    );
  }
  hydrateWidgetLedgerFromHost(hostDeps, initAccess, widgetId);

  const extractW02DraftText = (rawText) => {
    const s = String(rawText || '').trim();
    const m = s.match(/发言：「([\s\S]+)」$/);
    return m ? m[1] : s;
  };

  const rollbackW02OptimisticMsg = (opt) => {
    if (!opt || typeof hostDeps.setWidgetState !== 'function') return;
    try {
      runWithoutDebouncedSave(() =>
        hostDeps.setWidgetState(widgetId, (live) => {
          const base = live && typeof live === 'object' ? clonePlain(live) : {};
          if (opt.msgId && Array.isArray(base.messages)) {
            base.messages = base.messages.filter((m) => String(m?.id || '') !== opt.msgId);
          }
          if (opt.msgId && Array.isArray(base.pendingRefunds)) {
            base.pendingRefunds = base.pendingRefunds.filter(
              (r) => !(Array.isArray(r?.messageIdsAdded) && r.messageIdsAdded.includes(opt.msgId))
            );
          }
          if (opt.msgId && base.floorSnapshots && typeof base.floorSnapshots === 'object') {
            for (const [fk, list] of Object.entries(base.floorSnapshots)) {
              if (!Array.isArray(list)) continue;
              const filtered = list.filter((snap) => !(Array.isArray(snap?.messageIdsAdded) && snap.messageIdsAdded.includes(opt.msgId)));
              if (filtered.length === 0) delete base.floorSnapshots[fk];
              else base.floorSnapshots[fk] = filtered;
            }
          }
          if (opt.text && Array.isArray(base.inboxLogs)) {
            const snippet = String(opt.text).slice(0, 24);
            const idxLog = base.inboxLogs.findIndex(
              (lg) => lg && typeof lg.text === 'string' && (lg.text.includes(snippet) || lg.text.includes(opt.text))
            );
            if (idxLog >= 0) {
              base.inboxLogs = base.inboxLogs.filter((_, idx) => idx !== idxLog);
            }
          }
          base.awaitingReply = false;
          base.awaitingSince = 0;
          return base;
        })
      );
      hostDeps.onWidgetStateChanged?.(widgetId);
    } catch (err) {
      console.warn('[MysticEye] rollbackW02OptimisticMsg failed:', err);
    }
  };

  const saveRejectedW02Draft = (text) => {
    const cleanText = extractW02DraftText(text);
    if (!cleanText) return;
    const access = getAccess();
    if (!access) return;
    const res = setLedgerDraft(actionLedger, {
      chatId: access.context.chatId || 'default',
      widgetId,
      side: access.context.side || 'user',
      targetRef: access.context.targetRef || '',
      scopeKey: getHostPartitionId(hostDeps, access.stat, access.context.sessionId),
      targetName: access.context.target || '',
      kind: 'chat',
      input: { text: cleanText },
    });
    if (res.ok) {
      actionLedger = res.state;
      actionScopesById.set(res.draft.draftId, {
        ...accessToken(access.context),
        floor: access.context.floor,
        presence: false,
        permission: access.context.permission,
      });
    }
  };

  const restorePendingFlushGuard = (reasonMsg = '汇总传讯未能入队保存，已恢复原待办队列') => {
    const guard = pendingFlushGuard;
    pendingFlushGuard = null;
    if (!guard) return false;
    actionLedger = guard.ledger;
    for (const [aid, sc] of guard.scopes.entries()) {
      actionScopesById.set(aid, sc);
    }
    for (const [aid, st] of guard.stores.entries()) {
      actionStoreById.set(aid, st);
    }
    commitDurableActionLedgerSync(hostDeps, {
      chatId: guard.chatId,
      widgetId,
      sessionId: guard.sessionId,
      candidateLedger: actionLedger,
      opTag: 'restore-flush',
      actionIds: guard.actionIds,
    });
    notifyActionLedgerChanged('restore', widgetId, guard.chatId);
    try {
      hostDeps.onWidgetStateChanged?.(widgetId);
    } catch (err) {
      console.warn('[MysticEye]', err);
    }
    suppressNextSuccessCount += 1;
    safeNotify('error', reasonMsg);
    return true;
  };

  const bridgeScopeOf = (acc = null) => {
    const cur = acc || getAccess();
    return buildBridgeScopeKey({
      hostPartition: getHostPartitionId(hostDeps, cur?.stat, cur?.context?.sessionId),
      chatId: cur?.context?.chatId || hostDeps.chatId || 'default',
      swipeId: cur?.context?.swipe ?? '0',
      widgetId,
    });
  };

  const widgetPartitionKeyOf = (acc = null) => {
    const cur = acc || getAccess();
    return buildWidgetPartitionKey({
      hostPartition: getHostPartitionId(hostDeps, cur?.stat, cur?.context?.sessionId),
      widgetId,
    });
  };

  const isStillOnOriginChat = (originChatId, originSessionId) => {
    const cur = getAccess();
    if (!cur) return false;
    if (isHostDestroyedForStore(hostDeps, cur.stat, originSessionId)) return false;
    const hostRec = resolveHostRecord(hostDeps, cur.stat, originSessionId);
    const liveCtx = hostRec?.getStContext?.() || null;
    if (liveCtx) {
      const liveChat = String(
        hostRec?.getActiveChatId ? hostRec.getActiveChatId(liveCtx) : liveCtx.chatId || ''
      ).trim();
      if (originChatId && liveChat && liveChat !== String(originChatId)) return false;
    }
    const accChat = String(cur.context?.chatId || 'default').trim() || 'default';
    if (originChatId && accChat !== String(originChatId)) return false;
    if (originSessionId && sessionKeyOf(cur.context?.sessionId) !== String(originSessionId)) return false;
    return true;
  };

  const liveUi = () => !rollback && (!restrictedWidget(widgetId) || !!getAccess());
  const safeNotify = (level, msg) => {
    if (!liveUi()) return;
    const cleanLevel = ['info', 'success', 'warning', 'error'].includes(level) ? level : 'info';
    if (cleanLevel === 'success') {
      const scopeKey = bridgeScopeOf();
      const partitionKey = widgetPartitionKeyOf();
      if (consumeCrossBridgeSuccessSuppression(scopeKey, msg, partitionKey)) {
        return;
      }
      if (widgetId === 'xiuzhen-chat-group') {
        const opt = unclaimedOptimisticW02 || consumeSharedOptimisticMsg(scopeKey);
        if (opt) {
          unclaimedOptimisticW02 = null;
          clearSharedOptimisticMsg(scopeKey);
          rollbackW02OptimisticMsg(opt);
          saveRejectedW02Draft(opt.text);
          safeNotify('error', '传讯未能入队保存，已撤回未发送气泡并保留草稿');
          return;
        }
      }
      if (suppressNextSuccessCount > 0) {
        suppressNextSuccessCount -= 1;
        return;
      }
    }
    const text = String(msg || '').trim();
    if (!text) return;
    if (typeof hostDeps.notify === 'function') {
      try {
        hostDeps.notify(cleanLevel, text);
        return;
      } catch (err) {
        console.warn(`[L2Widget:${widgetId}] notify callback failed:`, err);
      }
    }
    try {
      const t = typeof window !== 'undefined' ? window.toastr : null;
      if (t && typeof t[cleanLevel] === 'function') {
        t[cleanLevel](text);
        return;
      }
    } catch (err) {
      console.warn('[MysticEye]', err);
    }
    console.info(`[L2Widget:${widgetId}][${cleanLevel}] ${text}`);
  };

  const bridge = {
    widgetId,
    getActiveSubFortunes: () => activeSubFortunes(getAccess(true)),
    side: String(hostDeps?.side || ''),
    targetCharName: String(hostDeps?.targetCharName || ''),
    get isMobile() {
      return resolveBridgeIsMobile(hostDeps);
    },
    getOutputMode: () => resolveBridgeOutputMode(hostDeps),
    getStatData: () => {
      try {
        return clonePlain(getAccess()?.stat || {});
      } catch (err) {
        safeNotify('error', `读取 stat_data 失败：${err?.message || '未知异常'}`);
        return {};
      }
    },
    mutateStatData: async (fn, mutateOpts = {}) => {
      if (!allowsSettlement()) return denied();
      if (typeof activeSettlementGuard === 'function') {
        const preWriteCheck = activeSettlementGuard();
        if (!preWriteCheck || preWriteCheck.ok !== true) {
          return {
            ok: false,
            blocked: true,
            abortedBeforeDebit: true,
            reason: preWriteCheck?.reason || '结算写入前楼层、分支或尝试状态已失效',
          };
        }
      }
      if (typeof hostDeps.mutateStatData !== 'function') {
        safeNotify('warning', '当前宿主环境不支持直接修改 stat_data');
        return { ok: false, reason: '当前宿主不支持修改 stat_data' };
      }
      try {
        // F06: Validate host stat_data boundary in a single draft pass without pre-running
        // an extra full-tree `clonePlain + mutateStatDataSafe` trial before `hostDeps.mutateStatData`.
        let boundaryFailure = null;
        const safeMutator = (draft) => {
          const beforeWorld = safeVal(draft?.世界);
          const beforeHero = safeVal(draft?.主角);
          const beforeProbe = {
            世界: beforeWorld && beforeWorld.当前时间 !== undefined
              ? { 当前时间: clonePlain(beforeWorld.当前时间) }
              : undefined,
            战斗: draft?.战斗 !== undefined ? clonePlain(draft.战斗) : undefined,
            主角: beforeHero
              ? (() => {
                  const h = {};
                  if (beforeHero.境界 !== undefined) h.境界 = clonePlain(beforeHero.境界);
                  for (const vital of REGULAR_BOUNDED_VITALS) {
                    if (beforeHero[vital] !== undefined) h[vital] = clonePlain(beforeHero[vital]);
                  }
                  return h;
                })()
              : undefined,
            $meta: draft?.$meta,
          };
          const returned = fn(draft);
          const nextDraft =
            returned && typeof returned === 'object' && !Array.isArray(returned) ? returned : draft;
          if (nextDraft.主角 && typeof nextDraft.主角 === 'object') {
            for (const vitalKey of PROTAGONIST_BOUNDED_VITALS) {
              if (nextDraft.主角[vitalKey] !== undefined) {
                const rawV = safeVal(nextDraft.主角[vitalKey]);
                if (typeof rawV === 'number' && Number.isFinite(rawV)) {
                  const clamped = Math.max(0, Math.min(100, rawV));
                  if (Array.isArray(nextDraft.主角[vitalKey]) && nextDraft.主角[vitalKey].length === 2) {
                    nextDraft.主角[vitalKey] = [clamped, nextDraft.主角[vitalKey][1]];
                  } else {
                    nextDraft.主角[vitalKey] = clamped;
                  }
                }
              }
            }
          }
          const boundaryCheck = validateHostStatBoundary(beforeProbe, nextDraft);
          if (!boundaryCheck.ok) {
            boundaryFailure = {
              ok: false,
              blocked: true,
              reason: boundaryCheck.reason,
              statData: beforeProbe,
            };
            throw boundaryFailure;
          }
          return nextDraft;
        };
        try {
          return await hostDeps.mutateStatData(safeMutator, mutateOpts);
        } catch (innerErr) {
          if (boundaryFailure && innerErr === boundaryFailure) {
            safeNotify('warning', boundaryFailure.reason);
            return boundaryFailure;
          }
          throw innerErr;
        }
      } catch (err) {
        safeNotify('error', `修改 stat_data 失败：${err?.message || '未知异常'}`);
        return { ok: false, error: err?.message || '修改失败' };
      }
    },
    grantRewards: async (batchSpec = {}, opts = {}) => {
      if (!allowsSettlement()) return denied();
      if (typeof hostDeps.grantRewards === 'function') {
        try {
          return await hostDeps.grantRewards(batchSpec, {
            ...(opts && typeof opts === 'object' ? opts : {}),
            source: String(opts?.source || `l2-widget:${widgetId}`),
          });
        } catch (err) {
          safeNotify('error', `发放奖励失败：${err?.message || '未知异常'}`);
          return { ok: false, error: err?.message || '发放奖励失败' };
        }
      }
      if (typeof hostDeps.mutateStatData !== 'function') {
        safeNotify('warning', '当前宿主环境不支持发放气运或物品至 stat_data');
        return { ok: false, reason: '当前宿主不支持发放奖励至 stat_data' };
      }
      try {
        const curStat = typeof hostDeps.getStatData === 'function' ? hostDeps.getStatData() : {};
        const prep = prepareGrantRewardsExecution(null, curStat || {}, batchSpec, opts || {});
        if (!prep.ok) {
          if (!opts?.silent) safeNotify('warning', prep.reason);
          return prep;
        }
        if (prep.noop) {
          return {
            ok: true,
            noop: true,
            grantedFortunes: prep.grantedFortunes,
            grantedItems: prep.grantedItems,
            skipped: prep.skipped,
            summary: prep.summary,
            statData: curStat,
          };
        }
        const writeRes = await hostDeps.mutateStatData(prep.statMutator);
        if (!writeRes?.ok) {
          return {
            ok: false,
            blocked: Boolean(writeRes?.blocked),
            reason: writeRes?.reason || '写入 stat_data 失败',
          };
        }
        if (!opts?.silent && prep.summary) {
          safeNotify('success', prep.summary);
        }
        return {
          ok: true,
          noop: false,
          grantedFortunes: prep.grantedFortunes,
          grantedItems: prep.grantedItems,
          skipped: prep.skipped,
          summary: prep.summary,
          statData: writeRes.statData,
        };
      } catch (err) {
        safeNotify('error', `发放奖励失败：${err?.message || '未知异常'}`);
        return { ok: false, error: err?.message || '发放奖励失败' };
      }
    },
    grantFortune: async (fortuneInput, opts = {}) => {
      if (!allowsSettlement()) return denied();
      if (typeof hostDeps.grantFortune === 'function') {
        try {
          return await hostDeps.grantFortune(fortuneInput, {
            ...(opts && typeof opts === 'object' ? opts : {}),
            source: String(opts?.source || `l2-widget:${widgetId}`),
          });
        } catch (err) {
          safeNotify('error', `发放气运失败：${err?.message || '未知异常'}`);
          return { ok: false, error: err?.message || '发放气运失败' };
        }
      }
      if (!fortuneInput || (typeof fortuneInput !== 'string' && typeof fortuneInput !== 'object')) {
        return { ok: false, reason: '无效的气运发放参数' };
      }
      const fallbackBridge = createL2WidgetBridge(widget, hostDeps);
      const res = await fallbackBridge.grantRewards({ fortunes: [fortuneInput] }, opts);
      return {
        ...res,
        fortune: res?.grantedFortunes?.[0] || null,
      };
    },
    grantItem: async (itemInput, opts = {}) => {
      if (!allowsSettlement()) return denied();
      if (typeof hostDeps.grantItem === 'function') {
        try {
          return await hostDeps.grantItem(itemInput, {
            ...(opts && typeof opts === 'object' ? opts : {}),
            source: String(opts?.source || `l2-widget:${widgetId}`),
          });
        } catch (err) {
          safeNotify('error', `发放物品失败：${err?.message || '未知异常'}`);
          return { ok: false, error: err?.message || '发放物品失败' };
        }
      }
      if (!itemInput || (typeof itemInput !== 'string' && typeof itemInput !== 'object')) {
        return { ok: false, reason: '无效的物品发放参数' };
      }
      const fallbackBridge = createL2WidgetBridge(widget, hostDeps);
      const res = await fallbackBridge.grantRewards({ items: [itemInput] }, opts);
      return {
        ...res,
        item: res?.grantedItems?.[0] || null,
      };
    },
    getWidgetState: () => {
      try {
        const access = getAccess();
        if (rollback ? !cleaning() : !access) return {};
        const st = cleaning()
          ? readRawWidgetState(hostDeps, widgetId)
          : readEffectiveWidgetState(hostDeps, widgetId, access?.stat);
        const state = st && typeof st === 'object' ? st : {};
        const projected = clonePlain(
          cleaning() ? state : scopeWidgetState(state, access, pendingFor(widget, access))
        );
        if (issuedScanRows && !cleaning()) {
          const active = pendingFor(widget, access).at(-1);
          const scope = actionScopesById.get(active?.actionId);
          if (scope?.scanHead) {
            projected.queuedMainTargets = [...scope.scanHead,...scope.scanTail]
              .filter(row => scanMembers(widget,access,[row]).length)
              .map(({key,side,name}) => ({key,side,name,focusNote:scope.scanFocus}));
            projected.lastRequestedTarget = projected.queuedMainTargets[0] || null;
          }
        }
        if (!cleaning() && widgetId === 'xiuzhen-chat-group' && projected?.awaitingReply === true) {
          const cid = access?.context?.chatId || hostDeps.chatId || 'default';
          const sid = sessionKeyOf(access?.context?.sessionId);
          const qActive = getActiveQueue(actionLedger, cid, widgetId);
          const hasSending = qActive.some((a) => a.status === ACTION_STATUSES.SENDING);
          const hasNeedsReview = qActive.some((a) => a.status === ACTION_STATUSES.NEEDS_REVIEW);
          let hasInFlight = false;
          const prefix = `${sid}::${cid}::${widgetId}::`;
          for (const k of inFlightIntentLocks.keys()) {
            if (k.startsWith(prefix)) {
              hasInFlight = true;
              break;
            }
          }
          if (!hasSending && !hasInFlight && hasNeedsReview) {
            projected.awaitingReply = false;
            projected.awaitingSince = 0;
          }
        }
        return projected;
      } catch (err) {
        safeNotify('error', `读取组件状态失败：${err?.message || '未知异常'}`);
        return {};
      }
    },
    setWidgetState: (patchOrFn) => {
      try {
        if (rollback ? !cleaning() : !allowsWrite()) return {};
        if (typeof hostDeps.setWidgetState === 'function') {
          const access = getAccess();
          if (!cleaning() && !access) return {};
          if (!cleaning() && staleCrossChatCancelOrigin) {
            const curChat = String(access?.context?.chatId || hostDeps.chatId || 'default').trim() || 'default';
            if (curChat !== staleCrossChatCancelOrigin) {
              staleCrossChatCancelOrigin = '';
              const rawLive = readEffectiveWidgetState(hostDeps, widgetId, access?.stat);
              return clonePlain(
                scopeWidgetState(
                  rawLive && typeof rawLive === 'object' ? rawLive : {},
                  access,
                  pendingFor(widget, access)
                )
              );
            }
          }
          const branchRes =
            !cleaning() && isBranchManagedWidget(widgetId)
              ? resolveBranchWidgetState({ widgetId, hostDeps, statData: access?.stat })
              : null;
          if (!cleaning() && branchRes?.classNum === 5) {
            if (Date.now() - readonlyNoticeTs > 200) {
              readonlyNoticeTs = Date.now();
              safeNotify('warning', branchRes.reason || '当前组件处于只读保护状态，禁止写入');
            }
            return {};
          }
          if (!cleaning() && branchRes?.classNum === 4) {
            return clonePlain(scopeWidgetState({}, access, pendingFor(widget, access)));
          }
          const rawBefore = readRawWidgetState(hostDeps, widgetId);
          const rawMetaObj =
            rawBefore && typeof rawBefore === 'object' && !Array.isArray(rawBefore) ? rawBefore : {};
          const beforeObj =
            !cleaning() && branchRes?.isolated
              ? {
                  ...clonePlain(branchRes.state || {}),
                  ...(rawMetaObj.v2 ? { v2: clonePlain(rawMetaObj.v2) } : {}),
                }
              : rawMetaObj;
          const freezeScope = !cleaning()
            ? getHostPartitionId(hostDeps, access?.stat, access?.context?.sessionId)
            : '';
          if (
            !cleaning() &&
            ((beforeObj.v2?.version !== undefined &&
              beforeObj.v2?.version !== null &&
              Number(beforeObj.v2.version) > SUPPORTED_V2_VERSION) ||
              beforeObj.v2?.rollbackReadonly === true ||
              isWidgetRollbackFrozen(access?.context?.chatId || 'default', widgetId, freezeScope))
          ) {
            if (Date.now() - readonlyNoticeTs > 200) {
              readonlyNoticeTs = Date.now();
              safeNotify('warning', '当前组件处于只读保护状态，禁止写入');
            }
            return clonePlain(scopeWidgetState(beforeObj, access, pendingFor(widget, access)));
          }
          const pending = pendingFor(widget, access);
          // F09: Snapshot pre-overflow state for W02 when THIS host partition's queue is already full
          const scopedActiveCount = !cleaning()
            ? getActiveQueue(actionLedger, access?.context?.chatId || 'default', widgetId).filter(
                (a) => !freezeScope || !a.scopeKey || a.scopeKey === freezeScope
              ).length
            : 0;
          if (
            !cleaning() &&
            widgetId === 'xiuzhen-chat-group' &&
            scopedActiveCount >= MAX_ACTIONS_PER_QUEUE &&
            (!lastPreOverflowState || Date.now() - lastPreOverflowState.ts > 1000)
          ) {
            lastPreOverflowState = { ts: Date.now(), state: clonePlain(beforeObj) };
          }
          const groupCode = widgetGroup(widgetId)?.group;
          const patch = cleaning()
            ? rollbackStatePatch(groupCode, patchOrFn)
            : scopedStatePatch(patchOrFn, access, pending);
          const isScopedWrapper =
            !cleaning() && ['L2-03', 'L2-04', 'L2-16'].includes(groupCode);
          const candidate =
            typeof patch === 'function'
              ? patch(isScopedWrapper ? beforeObj : clonePlain(beforeObj))
              : { ...beforeObj, ...(patch && typeof patch === 'object' ? patch : {}) };
          let shouldRestoreFlushAfterWrite = false;
          let isW02PreEnqueueOptimisticWrite = false;
          if (!cleaning() && widgetId === 'xiuzhen-chat-group') {
            const prevMsgs = Array.isArray(beforeObj.messages) ? beforeObj.messages : [];
            const nextMsgs = Array.isArray(candidate?.messages) ? candidate.messages : [];
            const curScope = bridgeScopeOf(access);
            if (nextMsgs.length > prevMsgs.length) {
              const added = nextMsgs[nextMsgs.length - 1];
              if (added && added.isSelf && added.id) {
                isW02PreEnqueueOptimisticWrite = true;
                lastAddedW02MsgId = String(added.id);
                unclaimedOptimisticW02 = {
                  msgId: String(added.id),
                  text: String(added.text || ''),
                  ts: Date.now(),
                };
                recordSharedOptimisticMsg(curScope, {
                  msgId: String(added.id),
                  text: String(added.text || ''),
                });
              }
            }
            const prevRefLen = Array.isArray(beforeObj.pendingRefunds) ? beforeObj.pendingRefunds.length : 0;
            const nextRefLen = Array.isArray(candidate?.pendingRefunds) ? candidate.pendingRefunds.length : 0;
            const prevLogLen = Array.isArray(beforeObj.inboxLogs) ? beforeObj.inboxLogs.length : 0;
            const nextLogLen = Array.isArray(candidate?.inboxLogs) ? candidate.inboxLogs.length : 0;
            const snapChanged =
              stableJsonStr(beforeObj.floorSnapshots || null) !== stableJsonStr(candidate?.floorSnapshots || null);
            if ((nextRefLen > prevRefLen || nextLogLen > prevLogLen || snapChanged) && peekSharedOptimisticMsg(curScope)) {
              isW02PreEnqueueOptimisticWrite = true;
            }
            // Detect W02 handleFlushPendingNow: clearPendingActions() -> setWidgetState({ awaitingReply: true }) -> enqueueAction -> finally awaitingReply: false
            if (!beforeObj.awaitingReply && candidate?.awaitingReply === true) {
              isW02PreEnqueueOptimisticWrite = true;
              if (preClearSnapshot) {
                pendingFlushGuard = preClearSnapshot;
                preClearSnapshot = null;
              }
            } else if (beforeObj.awaitingReply === true && candidate?.awaitingReply === false && pendingFlushGuard) {
              shouldRestoreFlushAfterWrite = true;
            }
          }
          const checked = assertValidWidgetState(candidate);
          if (!checked.ok) {
            safeNotify('warning', `拒绝非法组件状态写入：${checked.reason}`);
            return clonePlain(cleaning() ? beforeObj : scopeWidgetState(beforeObj, access, pending));
          }
          // Guard against delayed stale-memory disk overwrite: after an unconfirmed post-transport
          // save transitions to NEEDS_REVIEW, W02's dispatchAction finally clears awaitingReply.
          // Projecting awaitingReply=false in memory without invoking hostDeps.setWidgetState avoids
          // scheduling a saveMetadataDebounced() that could overwrite a reply already committed on disk!
          if (
            !cleaning() &&
            widgetId === 'xiuzhen-chat-group' &&
            !shouldRestoreFlushAfterWrite &&
            beforeObj.awaitingReply === true &&
            checked.safe?.awaitingReply === false
          ) {
            const qNow = getActiveQueue(actionLedger, access?.context?.chatId || 'default', widgetId);
            const hasNR = qNow.some((a) => a.status === ACTION_STATUSES.NEEDS_REVIEW);
            const hasSend = qNow.some((a) => a.status === ACTION_STATUSES.SENDING);
            if (hasNR && !hasSend) {
              const stripWait = (obj) => {
                const cp = clonePlain(obj || {});
                delete cp.awaitingReply;
                delete cp.awaitingSince;
                return cp;
              };
              if (stableJsonStr(stripWait(beforeObj)) === stableJsonStr(stripWait(checked.safe))) {
                hostDeps.onWidgetStateChanged?.(widgetId);
                return clonePlain(scopeWidgetState(checked.safe, access, pending));
              }
            }
          }
          if (!cleaning() && branchRes?.isolated) {
            recordLightCoreGovernanceOnWrite({
              widgetId,
              hostDeps,
              statData: access?.stat,
              source: 'bridge-set-state',
            });
            if (checked.safe && typeof checked.safe === 'object') {
              checked.safe.v2 = {
                ...(checked.safe.v2 && typeof checked.safe.v2 === 'object' ? checked.safe.v2 : { version: SUPPORTED_V2_VERSION, rev: 0 }),
                version: SUPPORTED_V2_VERSION,
                lightCoreManaged: true,
              };
            }
          }
          const next =
            (isW02PreEnqueueOptimisticWrite
              ? runWithoutDebouncedSave(() => hostDeps.setWidgetState(widgetId, () => checked.safe))
              : hostDeps.setWidgetState(widgetId, () => checked.safe)) || {};
          if (shouldRestoreFlushAfterWrite) {
            restorePendingFlushGuard('汇总传讯被拒绝，已恢复原待办队列');
          }
          hostDeps.onWidgetStateChanged?.(widgetId);
          return clonePlain(cleaning() ? next : scopeWidgetState(next, access, pending));
        }
        return {};
      } catch (err) {
        safeNotify('error', `保存组件状态失败：${err?.message || '未知异常'}`);
        return {};
      }
    },
    commitWidgetState: async (opts = {}) => {
      if (rollback || !allowsWrite()) return denied();
      const access = getAccess();
      if (!access) return denied();
      if (typeof hostDeps.getWidgetState !== 'function' || typeof hostDeps.setWidgetState !== 'function') {
        return { ok: false, reason: '当前宿主未提供状态读写接口' };
      }
      const isScopedGroup = ['L2-03', 'L2-04', 'L2-16'].includes(access.context.group);
      const pending = pendingFor(widget, access);
      const stripHostV2 = (v2Obj) => {
        if (!v2Obj || typeof v2Obj !== 'object') return {};
        const { preMigrationBackup: _b, subjectOwners: _o, subjectSlices: _s, floorJournal: _f, ...safeV2 } = v2Obj;
        return safeV2;
      };
      const res = await commitVersionedWidgetState(
        {
          getWidgetState: hostDeps.getWidgetState,
          setWidgetState: hostDeps.setWidgetState,
          hasConfirmedPersistence: hostDeps.hasConfirmedPersistence === true,
        },
        {
          ...opts,
          chatId: access.context.chatId || 'default',
          widgetId,
          branch: access.context.swipe || '0',
          floor: access.context.floor,
          statData: access.stat,
          sessionId: sessionKeyOf(access.context.sessionId),
          ...(isScopedGroup
            ? {
                scopePrior: (fullBefore) => scopeWidgetState(fullBefore, access, pending),
                scopeV2: (baseV2) => stripHostV2(baseV2),
                mergeV2: (baseV2, updatedV2) => ({
                  ...baseV2,
                  ...stripHostV2(updatedV2),
                  ...(baseV2.preMigrationBackup ? { preMigrationBackup: baseV2.preMigrationBackup } : {}),
                  ...(baseV2.subjectOwners ? { subjectOwners: baseV2.subjectOwners } : {}),
                  ...(baseV2.subjectSlices ? { subjectSlices: baseV2.subjectSlices } : {}),
                  ...(baseV2.floorJournal ? { floorJournal: baseV2.floorJournal } : {}),
                }),
                projectResult: (readback) => ({
                  ...scopeWidgetState(readback, access, pending),
                  v2: stripHostV2(readback?.v2),
                }),
              }
            : {}),
        }
      );
      if (res.ok) hostDeps.onWidgetStateChanged?.(widgetId);
      return res;
    },
    settleAction: async (opts = {}) => {
      if (rollback || !allowsSettlement()) return denied();
      const access = getAccess();
      if (!access) return denied();
      const chatId = access.context.chatId || 'default';
      const sessionId = sessionKeyOf(access.context.sessionId);
      const freezeScope = getHostPartitionId(hostDeps, access.stat, sessionId);
      const liveFloorNow = String(access.context.floor || 'latest');
      const liveSwipeNow = String(access.context.swipe || '0');
      const cleanAid = String(opts?.actionId || '').trim();
      const existingAct = getActionById(actionLedger, cleanAid);
      const existingScope = actionScopesById.get(cleanAid);
      const existingReceipt = getReceiptByActionId(actionLedger, cleanAid);

      // Check receipt ownership BEFORE returning alreadySettled (I03, I04)
      if (existingReceipt) {
        const rScope = receiptScopesByActionId.get(cleanAid);
        const ownedReceipt =
          existingReceipt.chatId === chatId &&
          existingReceipt.widgetId === widgetId &&
          (!rScope?.sessionId || !sessionId || String(rScope.sessionId) === sessionId) &&
          (!restrictedWidget(widgetId) ||
            (existingReceipt.side === access.context.side &&
              existingReceipt.targetRef === (access.context.targetRef || '')));
        if (ownedReceipt) {
          return { ok: true, alreadySettled: true, receipt: existingReceipt };
        }
        return { ok: false, blocked: true, reason: '回执不属于当前宿主会话或聊天，禁止越权读取' };
      }

      if (
        !existingAct ||
        existingAct.widgetId !== widgetId ||
        existingAct.chatId !== chatId ||
        existingAct.status === ACTION_STATUSES.INVALIDATED ||
        !existingScope ||
        !sameAccess(existingScope, access.context)
      ) {
        return { ok: false, blocked: true, reason: '动作未入队或与当前授权上下文不符，禁止签发回执' };
      }

      const reqSources = Array.isArray(opts?.sourceIds) ? opts.sourceIds.map((s) => String(s).trim()).filter(Boolean) : [];
      const ownedIds = new Set([...access.main, ...access.chips].map((s) => String(s).trim()));
      if (!reqSources.length || !reqSources.every((sid) => ownedIds.has(sid))) {
        return { ok: false, blocked: true, reason: '缺少有效且已持有的来源气运，禁止结算' };
      }

      // Strict online vs pure-local settlement separation (S01-S03, R07, R08, R10)
      const hasExplicitReqOpt = Object.hasOwn(opts || {}, 'requestId') && opts.requestId !== undefined;
      const cleanReqId = String(opts?.requestId || '').trim();
      const hasEnteredExternal = Boolean(
        existingAct.status !== ACTION_STATUSES.QUEUED ||
          existingAct.hasExternalAttempt ||
          (Number(existingAct.attemptCount) || 0) > 0 ||
          (Array.isArray(existingAct.attemptIds) && existingAct.attemptIds.length > 0) ||
          existingAct.activeRequestId
      );
      const isOnlineSettlement = hasExplicitReqOpt || hasEnteredExternal;

      const verifyAttemptOwnership = () => {
        const liveAct = getActionById(actionLedger, cleanAid);
        if (!liveAct || liveAct.widgetId !== widgetId || liveAct.chatId !== chatId) {
          return { ok: false, staleAttempt: true, reason: '动作已不存在或归属变更' };
        }
        if (isOnlineSettlement) {
          if (!cleanReqId) {
            return { ok: false, staleAttempt: true, reason: '在线动作禁止省略请求号降级为本地结算' };
          }
          const att = findMatchingAttemptForWidget(widgetId, cleanReqId, chatId);
          if (
            !att ||
            att.status !== 'sending' ||
            att.chatId !== chatId ||
            att.widgetId !== widgetId ||
            !att.actionIds.includes(cleanAid)
          ) {
            return { ok: false, staleAttempt: true, reason: '结算请求号无效、已过期或不属于当前动作' };
          }
          if (
            (liveAct.status !== ACTION_STATUSES.SENDING && liveAct.status !== ACTION_STATUSES.SETTLING) ||
            liveAct.activeRequestId !== att.requestId
          ) {
            return { ok: false, staleAttempt: true, reason: '动作当前尝试号已变更，拒绝过期结算' };
          }
          return { ok: true, effReqId: att.requestId };
        }
        // Pure local deterministic settlement (S06 / R08)
        if (
          liveAct.status !== ACTION_STATUSES.QUEUED &&
          liveAct.status !== ACTION_STATUSES.SETTLING
        ) {
          return { ok: false, staleAttempt: true, reason: '纯本地动作当前状态不允许结算' };
        }
        return { ok: true, effReqId: '' };
      };

      const preOwn = verifyAttemptOwnership();
      if (!preOwn.ok) {
        return { ok: false, blocked: true, staleAttempt: true, reason: preOwn.reason };
      }

      // Bind channel-authoritative expected floor & swipe (05a-05h: NEVER silently settle on wrong floor!)
      const boundAtt = isOnlineSettlement ? findMatchingAttemptForWidget(widgetId, cleanReqId, chatId) : null;
      const lockedFloor = isOnlineSettlement
        ? String(
            boundAtt?.expectedReplyFloor !== undefined && boundAtt.expectedReplyFloor !== ''
              ? boundAtt.expectedReplyFloor
              : boundAtt?.originFloor || liveFloorNow
          )
        : liveFloorNow;
      const lockedSwipe = isOnlineSettlement
        ? boundAtt?.channel === 'main-chat'
          ? '0'
          : boundAtt?.originSwipe !== undefined && boundAtt.originSwipe !== ''
            ? String(boundAtt.originSwipe)
            : String(existingScope?.swipe ?? liveSwipeNow)
        : liveSwipeNow;

      if (liveFloorNow !== lockedFloor || liveSwipeNow !== lockedSwipe) {
        return {
          ok: false,
          blocked: true,
          floorMismatch: true,
          reason: `结算楼层或分支与尝试绑定目标不符（期望 ${lockedFloor}/${lockedSwipe}，当前 ${liveFloorNow}/${liveSwipeNow}）`,
        };
      }

      const verifyLiveFloorAndAttempt = () => {
        if (isHostDestroyedForStore(hostDeps, null, sessionId)) {
          return { ok: false, allowCleanup: false, reason: '宿主适配器已销毁' };
        }
        const liveAcc = getAccess();
        if (!liveAcc || isWidgetRollbackFrozen(chatId, widgetId, freezeScope)) {
          return { ok: false, allowCleanup: false, reason: '结算前授权已失效、组件冻结或切换聊天' };
        }
        const curFloor = String(liveAcc.context.floor || 'latest');
        const curSwipe = String(liveAcc.context.swipe || '0');
        if (
          liveAcc.context.chatId !== chatId ||
          sessionKeyOf(liveAcc.context.sessionId) !== sessionId ||
          curFloor !== lockedFloor ||
          curSwipe !== lockedSwipe
        ) {
          return {
            ok: false,
            allowCleanup: liveAcc.context.chatId === chatId,
            reason: `写入前楼层、分支或聊天已变更（期望 ${lockedFloor}/${lockedSwipe}，当前 ${curFloor}/${curSwipe}）`,
          };
        }
        const liveOwned = new Set([...liveAcc.main, ...liveAcc.chips].map((s) => String(s).trim()));
        if (!reqSources.every((sid) => liveOwned.has(sid))) {
          return { ok: false, allowCleanup: true, reason: '写入前来源气运已失效' };
        }
        const ownNow = verifyAttemptOwnership();
        if (!ownNow.ok) {
          return { ok: false, allowCleanup: true, restoreStatus: ACTION_STATUSES.RETRYABLE, reason: ownNow.reason };
        }
        return { ok: true };
      };

      const readPinnedFloorStatData = () => {
        const { ctx: liveCtx } = getHostContextForStore(hostDeps, access.stat, sessionId);
        const floorNum = Number(lockedFloor);
        if (liveCtx && Array.isArray(liveCtx.chat) && Number.isInteger(floorNum) && floorNum >= 0) {
          const msg = liveCtx.chat[floorNum];
          const bucket = msg?.variables?.[Number(lockedSwipe) || 0] || msg?.variables?.[0];
          if (bucket?.stat_data) return clonePlain(bucket.stat_data);
        }
        return bridge.getStatData();
      };

      const wrappedApplyResourceWrite =
        typeof opts?.applyResourceWrite === 'function'
          ? async (freshStat) => {
              const prevGuard = activeSettlementGuard;
              activeSettlementGuard = verifyLiveFloorAndAttempt;
              try {
                return await opts.applyResourceWrite(freshStat);
              } finally {
                activeSettlementGuard = prevGuard;
              }
            }
          : opts?.applyResourceWrite;

      const wrappedVerifyReadback =
        typeof opts?.verifyResourceReadback === 'function'
          ? (postStat) => {
              const pinnedStat = readPinnedFloorStatData();
              return opts.verifyResourceReadback(pinnedStat || postStat) === true;
            }
          : opts?.verifyResourceReadback;

      const res = await executeCrashSafeSettlement({
        ...opts,
        applyResourceWrite: wrappedApplyResourceWrite,
        verifyResourceReadback: wrappedVerifyReadback,
        chatId,
        widgetId,
        requestId: preOwn.effReqId || cleanReqId,
        floor: lockedFloor,
        swipeId: lockedSwipe,
        side: access.context.side || 'user',
        targetRef: access.context.targetRef || '',
        sessionId,
        getStatData: () => readPinnedFloorStatData(),
        hostStore: {
          getWidgetState: hostDeps.getWidgetState,
          setWidgetState: hostDeps.setWidgetState,
          hasConfirmedPersistence: hostDeps.hasConfirmedPersistence === true,
        },
        verifyBeforeIntent: () => verifyLiveFloorAndAttempt(),
        verifyBeforeDebit: () => verifyLiveFloorAndAttempt(),
        onNeedsReviewInLock: (reason) => {
          const nr = markNeedsReview(actionLedger, {
            actionId: cleanAid,
            reason: reason || '回执持久化未确认，已转待核对',
          });
          if (nr.ok) {
            actionLedger = nr.state;
            notifyActionLedgerChanged('needs_review', widgetId, chatId);
          }
        },
        onSettledInLock: (receipt, rev) => {
          let effReqId = String(preOwn.effReqId || cleanReqId || existingAct.activeRequestId || '').trim();
          if (getActionById(actionLedger, cleanAid)?.status === ACTION_STATUSES.QUEUED) {
            const att = beginAttempt(actionLedger, {
              chatId,
              widgetId,
              actionIds: [cleanAid],
              channel: 'local-settlement',
              originFloor: lockedFloor,
              expectedReplyFloor: lockedFloor,
            });
            if (att.ok) {
              actionLedger = att.state;
              effReqId = att.attempt.requestId;
            }
          }
          const settling = markSettling(actionLedger, {
            chatId,
            widgetId,
            actionId: cleanAid,
            requestId: effReqId,
            externalWriteRisk: true,
            payloadSummary: opts?.summary || '',
          });
          if (settling.ok) actionLedger = settling.state;
          const done = confirmSettled(actionLedger, {
            chatId,
            widgetId,
            actionId: cleanAid,
            requestId: effReqId,
            floor: lockedFloor,
            swipeId: lockedSwipe,
            summary: opts?.summary || '',
            readbackEvidence: { verified: true, mode: 'crash-safe-settlement' },
            stateRevision: rev,
          });
          if (done.ok) {
            actionLedger = done.state;
            receiptScopesByActionId.set(cleanAid, {
              sessionId,
              chatId,
              widgetId,
              side: access.context.side || 'user',
              targetRef: access.context.targetRef || '',
            });
          }
          notifyActionLedgerChanged('settled', widgetId, chatId);
        },
      });
      if (res?.needsReview) {
        const rev = markNeedsReview(actionLedger, {
          actionId: cleanAid,
          reason: res.reason || '结算待核对',
        });
        if (rev.ok) actionLedger = rev.state;
        notifyActionLedgerChanged('needs_review', widgetId, chatId);
      }
      return res;
    },
    getUiSettings: () => {
      if (!getAccess()) return {};
      try {
        const st =
          typeof hostDeps.getUiSettings === 'function' ? hostDeps.getUiSettings(widgetId) : {};
        return clonePlain(st && typeof st === 'object' ? st : {});
      } catch (err) {
        safeNotify('error', `读取组件界面偏好失败：${err?.message || '未知异常'}`);
        return {};
      }
    },
    setUiSettings: (patch) => {
      if (!allowsWrite()) return {};
      try {
        if (typeof hostDeps.setUiSettings === 'function') {
          return clonePlain(hostDeps.setUiSettings(widgetId, patch) || {});
        }
        return {};
      } catch (err) {
        safeNotify('error', `保存组件界面偏好失败：${err?.message || '未知异常'}`);
        return {};
      }
    },
    getDraft: () => {
      const access = getAccess();
      if (!access) return null;
      return getLedgerDraft(actionLedger, {
        chatId: access.context.chatId || 'default',
        widgetId,
        side: access.context.side || 'user',
        targetRef: access.context.targetRef || '',
        scopeKey: getHostPartitionId(hostDeps, access.stat, access.context.sessionId),
      });
    },
    setDraft: (draftSpec = {}) => {
      const access = getAccess();
      if (rollback || !canQueue(widget, access, draftSpec)) return denied();
      const chatId = access.context.chatId || 'default';
      const side = access.context.side || 'user';
      const targetRef = access.context.targetRef || '';
      const scopeKey = getHostPartitionId(hostDeps, access.stat, access.context.sessionId);
      const res = setLedgerDraft(actionLedger, {
        ...(draftSpec && typeof draftSpec === 'object' ? draftSpec : {}),
        chatId,
        widgetId,
        side,
        targetRef,
        scopeKey,
        targetName: access.context.target || '',
      });
      if (res.ok) {
        actionLedger = res.state;
        actionScopesById.set(res.draft.draftId, {
          ...accessToken(access.context),
          floor: access.context.floor,
          presence: !!access.context.target && requiresScene(access, draftSpec),
          permission: access.context.permission,
        });
      }
      return { ok: res.ok, draft: res.draft || null, reason: res.reason };
    },
    discardDraft: () => {
      const access = getAccess();
      if (!access) return { ok: true, existed: false };
      const res = discardLedgerDraft(actionLedger, {
        chatId: access.context.chatId || 'default',
        widgetId,
        side: access.context.side || 'user',
        targetRef: access.context.targetRef || '',
        scopeKey: getHostPartitionId(hostDeps, access.stat, access.context.sessionId),
      });
      actionLedger = res.state;
      return { ok: true, existed: res.existed };
    },
    getActionLedger: () => {
      const access = getAccess();
      if (!access) return { active: [], draft: null, receipts: [] };
      hydrateWidgetLedgerFromHost(hostDeps, access, widgetId);
      const chatId = access.context.chatId || 'default';
      const sessionId = sessionKeyOf(access.context.sessionId);
      const scopeKey = getHostPartitionId(hostDeps, access.stat, sessionId);
      const active = pendingFor(widget, access);
      const draft = getLedgerDraft(actionLedger, {
        chatId,
        widgetId,
        side: access.context.side || 'user',
        targetRef: access.context.targetRef || '',
        scopeKey,
      });
      const receipts = listReceipts(actionLedger, chatId, widgetId).filter((r) => {
        const rScope = receiptScopesByActionId.get(r.actionId);
        if (rScope?.sessionId && sessionId && String(rScope.sessionId) !== sessionId) return false;
        if (!restrictedWidget(widgetId)) return true;
        return r.side === access.context.side && r.targetRef === (access.context.targetRef || '');
      });
      return { active, draft, receipts };
    },
    getPendingActions: () => {
      const access = getAccess();
      hydrateWidgetLedgerFromHost(hostDeps, access, widgetId);
      return clonePlain(pendingFor(widget, access));
    },
    cancelAction: (actionId, reason = 'user-cancelled') => {
      const access = getAccess();
      if (rollback || !access || listOnly(access)) return denied();
      const chatId = access.context.chatId || 'default';
      const sessionId = sessionKeyOf(access.context.sessionId);
      const cleanId = String(actionId || '').trim();
      const visible = pendingFor(widget, access);
      if (!visible.some((a) => (a.actionId || a.id) === cleanId)) {
        return { ok: false, reason: '未找到当前上下文对应的待办动作' };
      }
      const staged = visible.find(a => a.actionId === cleanId)?.awaitingMainSend;
      const beforeCancel = isDaoqu(widget) && staged
        ? markMainChatSkipped(actionLedger,cleanId,reason) : actionLedger;
      const res = cancelLedgerAction(beforeCancel, {
        chatId,
        widgetId,
        actionId: cleanId,
        reason,
      });
      if (!res.ok) {
        return { ok: false, action: res.action || null, reason: res.reason };
      }
      const needAsyncSave = !restrictedWidget(widgetId) && Boolean(resolveHostRecord(hostDeps, access.stat, sessionId));
      if (needAsyncSave) {
        return (async () => {
          const commitRes = await commitDurableActionLedgerAsync(hostDeps, {
            chatId,
            widgetId,
            sessionId,
            candidateLedger: res.state,
            opTag: 'cancel',
            statData: access.stat,
            actionIds: [cleanId],
            requireStrongConfirmation: true,
            verifyLedger: (ledger) => !Array.isArray(ledger?.active) || !ledger.active.some((a) => a.actionId === cleanId),
          });
          if (!commitRes.ok) {
            return { ok: false, saveFailed: true, deferred: Boolean(commitRes.deferred), reason: commitRes.reason || '撤销落盘校验失败' };
          }
          actionLedger = mergeLedgerChanges(actionLedger, res.state, {
            chatId,
            widgetId,
            actionIds: [cleanId],
          });
          notifyActionLedgerChanged('cancel', widgetId, chatId);
          try {
            hostDeps.onWidgetStateChanged?.(widgetId);
          } catch (err) {
            console.warn('[MysticEye]', err);
          }
          return { ok: true, action: res.action || null, reason: res.reason };
        })();
      }
      const commitRes = commitDurableActionLedgerSync(hostDeps, {
        chatId,
        widgetId,
        sessionId,
        candidateLedger: res.state,
        opTag: 'cancel',
        statData: access.stat,
        actionIds: [cleanId],
        verifyLedger: (ledger) => !Array.isArray(ledger?.active) || !ledger.active.some((a) => a.actionId === cleanId),
      });
      if (!commitRes.ok) {
        return { ok: false, saveFailed: true, reason: commitRes.reason || '撤销落盘校验失败' };
      }
      actionLedger = mergeLedgerChanges(actionLedger, res.state, {
        chatId,
        widgetId,
        actionIds: [cleanId],
      });
      notifyActionLedgerChanged('cancel', widgetId, chatId);
      try {
        hostDeps.onWidgetStateChanged?.(widgetId);
      } catch (err) {
        console.warn('[MysticEye]', err);
      }
      return { ok: true, action: res.action || null, reason: res.reason };
    },
    retryAction: async (actionId, opts = {}) => {
      const access = getAccess();
      if (rollback || !access || listOnly(access)) return denied();
      const chatId = access.context.chatId || 'default';
      const sessionId = sessionKeyOf(access.context.sessionId);
      const writable = checkWidgetStateWritable(hostDeps, chatId, widgetId, sessionId, access.stat);
      if (!writable.ok) return { ...writable, ok: false };

      const cleanId = String(actionId || '').trim();
      const existing = getActionById(actionLedger, cleanId);
      const scope = actionScopesById.get(cleanId);
      if (!existing || !scope || !sameAccess(scope, access.context)) {
        return denied();
      }
      // Strict W02 provenance verification BEFORE claiming retry or calling transport (09a-09d)
      let baseRecord = clonePlain(existing.record || {});
      const mustVerifyW02Refs =
        widgetId === 'xiuzhen-chat-group' &&
        ((Array.isArray(existing.messageRefs) && existing.messageRefs.length > 0) ||
          existing.kind === 'flush-pending');
      if (mustVerifyW02Refs) {
        const rawSt = typeof hostDeps.getWidgetState === 'function' ? hostDeps.getWidgetState(widgetId) : null;
        const prov = validateAndRebuildW02MessageRefs(rawSt, existing.messageRefs);
        if (!prov.ok) {
          safeNotify('warning', prov.reason);
          return { ok: false, blocked: true, provenanceInvalid: true, reason: prov.reason };
        }
        baseRecord.text = prov.text;
      }

      const originFloor = String(access.context.floor || 'latest');
      const originSwipe = String(access.context.swipe || '0');
      const targetChannel = opts?.channel || existing.allowedChannel || resolveBridgeOutputMode(hostDeps);
      const isMainChatRetry = targetChannel === 'main-chat' && opts?.invokeTransport !== true;
      const res = retryLedgerAction(actionLedger, {
        chatId,
        widgetId,
        actionId: cleanId,
        channel: targetChannel,
        injected: !isMainChatRetry,
        originFloor,
        originSwipe,
        expectedReplyFloor:
          targetChannel === 'immediate' || targetChannel === 'extra-api'
            ? originFloor
            : String(Number(access.context.floor) + 1),
      });
      if (!res.ok) return { ok: false, reason: res.reason, status: res.status };

      const requireStrong = Boolean(resolveHostRecord(hostDeps, access.stat, sessionId));
      const commitRes = await commitDurableActionLedgerAsync(hostDeps, {
        chatId,
        widgetId,
        sessionId,
        candidateLedger: res.state,
        opTag: 'retry',
        statData: access.stat,
        actionIds: [cleanId],
        requireStrongConfirmation: requireStrong,
        verifyLedger: (ledger) =>
          Array.isArray(ledger?.active) &&
          ledger.active.some((a) => a.actionId === cleanId && a.status === ACTION_STATUSES.SENDING),
      });
      if (!commitRes.ok) {
        return { ok: false, saveFailed: true, reason: commitRes.reason || '重试检查点落盘失败' };
      }

      // Re-verify host liveness, chat, floor, and swipe AFTER async save BEFORE transport!
      const postAccess = getAccess();
      if (
        !postAccess ||
        isHostDestroyedForStore(hostDeps, postAccess.stat, sessionId) ||
        postAccess.context.chatId !== chatId ||
        String(postAccess.context.floor || 'latest') !== originFloor ||
        String(postAccess.context.swipe || '0') !== originSwipe
      ) {
        return { ok: false, staleContext: true, reason: '等待保存确认期间宿主已销毁或楼层/分支已变化，已中止重发' };
      }

      actionLedger = mergeLedgerChanges(actionLedger, res.state, {
        chatId,
        widgetId,
        actionIds: [cleanId],
      });
      // A HUD refresh between injection and reply still sees the floor where
      // this retry was staged. Keep the original action's messageId/swipeId
      // for source validation, but track the live floor of the new attempt.
      if (isMainChatRetry && isDaoqu(widget)) {
        scope.floor = originFloor;
        scope.queuedChatLength = snapshotAccess(sourceStat(postAccess.stat))?.nextFloor;
      }
      notifyActionLedgerChanged('retry', widgetId, chatId);
      try {
        hostDeps.onWidgetStateChanged?.(widgetId);
      } catch (err) {
        console.warn('[MysticEye]', err);
      }
      const shouldInvokeImmediate =
        !isMainChatRetry &&
        (targetChannel === 'immediate' ||
          targetChannel === 'extra-api' ||
          opts?.invokeTransport === true ||
          existing.record?.immediate === true) &&
        typeof hostDeps.triggerImmediateAction === 'function';
      if (shouldInvokeImmediate) {
        const retryPayload = clonePlain({
          ...baseRecord,
          id: cleanId,
          actionId: cleanId,
          requestId: res.attempt.requestId,
        });
        const retryHostPartition = getHostPartitionId(hostDeps, postAccess.stat, sessionId);
        const retryScopeKey = buildBridgeScopeKey({
          hostPartition: retryHostPartition,
          chatId,
          swipeId: originSwipe,
          widgetId,
        });
        const retryPartitionKey = buildWidgetPartitionKey({
          hostPartition: retryHostPartition,
          widgetId,
        });
        clearCrossBridgeSuccessSuppression(retryScopeKey, retryPartitionKey);
        bindReplyCommitSlot({
          requestId: res.attempt.requestId,
          actionId: cleanId,
          widgetId,
          chatId,
          sessionId,
          hostPartition: retryHostPartition,
          originFloor,
          originSwipe,
          store: hostDeps,
          statData: postAccess.stat,
        });
        try {
          const triggerRes = await hostDeps.triggerImmediateAction(widgetId, retryPayload);
          if (triggerRes && triggerRes.ok === false) {
            releaseReplyCommitSlot(res.attempt.requestId);
            const errMsg = String(triggerRes.error || triggerRes.reason || '重试推演失败');
            const failed = failAttempt(actionLedger, res.attempt.requestId, { reason: errMsg });
            if (failed.ok) {
              actionLedger = failed.state;
              await commitDurableActionLedgerAsync(hostDeps, {
                chatId,
                widgetId,
                sessionId,
                candidateLedger: actionLedger,
                opTag: 'retry-fail',
                actionIds: [cleanId],
              });
              notifyActionLedgerChanged('retryable', widgetId, chatId);
            }
            return { ok: false, attempt: res.attempt, actionId: cleanId, error: errMsg, triggerRes };
          }
          const retrySlot = getReplyCommitSlot(res.attempt.requestId, widgetId);
          if (retrySlot && (retrySlot.captured || triggerRes?.parsed)) {
            const commitOutcome = await waitForReplyCommitSlot(res.attempt.requestId, widgetId);
            if (!commitOutcome.ok) {
              if (!commitOutcome.handledNeedsReview) {
                const nr = markNeedsReview(actionLedger, {
                  actionId: cleanId,
                  requestId: res.attempt.requestId,
                  reason: commitOutcome.reason || '已发出，回复未保存，请核对',
                });
                if (nr.ok) actionLedger = nr.state;
                armCrossBridgeSuccessSuppression(retryScopeKey, {
                  reason: 'retry-post-transport-unconfirmed',
                  messagePattern: W02_GENERIC_SEND_SUCCESS_RE,
                  fallbackPartitionKey: retryPartitionKey,
                });
                safeNotify('warning', '已发出，回复未保存，请核对');
                notifyActionLedgerChanged('needs_review', widgetId, chatId);
                try {
                  hostDeps.onWidgetStateChanged?.(widgetId);
                } catch (err) {
                  console.warn('[MysticEye]', err);
                }
              }
              return {
                ok: false,
                sentUnconfirmed: true,
                needsReview: true,
                attempt: res.attempt,
                actionId: cleanId,
                error: commitOutcome.reason || '已发出，回复未保存，请核对',
                triggerRes,
                commitOutcome,
              };
            }
            return { ok: true, attempt: res.attempt, actionId: cleanId, triggerRes, commitOutcome };
          }
          releaseReplyCommitSlot(res.attempt.requestId);
          return { ok: true, attempt: res.attempt, actionId: cleanId, triggerRes };
        } catch (err) {
          releaseReplyCommitSlot(res.attempt.requestId);
          const errMsg = err?.message || '未知异常';
          const failed = failAttempt(actionLedger, res.attempt.requestId, { reason: errMsg });
          if (failed.ok) {
            actionLedger = failed.state;
            await commitDurableActionLedgerAsync(hostDeps, {
              chatId,
              widgetId,
              sessionId,
              candidateLedger: actionLedger,
              opTag: 'retry-err',
              actionIds: [cleanId],
            });
            notifyActionLedgerChanged('retryable', widgetId, chatId);
          }
          return { ok: false, attempt: res.attempt, actionId: cleanId, error: errMsg };
        }
      }
      return { ok: true, attempt: res.attempt, actionId: cleanId };
    },
    resaveUnconfirmedResult: async (actionId) => {
      const access = getAccess();
      if (rollback || !access || listOnly(access)) return denied();
      const chatId = access.context.chatId || 'default';
      const sessionId = sessionKeyOf(access.context.sessionId);
      const hostPartition = getHostPartitionId(hostDeps, access.stat, sessionId);
      hydrateWidgetLedgerFromHost(hostDeps, access, widgetId);
      const cleanId = String(actionId || '').trim();
      const act = getActionById(actionLedger, cleanId);
      const scope = actionScopesById.get(cleanId);
      const owned =
        act &&
        act.chatId === chatId &&
        act.widgetId === widgetId &&
        (!scope || sameAccess(scope, access.context)) &&
        (!restrictedWidget(widgetId) ||
          (act.side === access.context.side && act.targetRef === (access.context.targetRef || '')));
      if (!owned) return denied();
      const existingResave = inFlightResaveByActionId.get(cleanId);
      if (existingResave) {
        return existingResave;
      }
      if (act.status !== ACTION_STATUSES.NEEDS_REVIEW) {
        return { ok: false, reason: '仅待核对动作可执行原结果幂等重存' };
      }
      const cached = getUnconfirmedReplySnapshot(cleanId, {
        widgetId,
        chatId,
        hostPartition,
        sessionId,
        swipeId: access.context.swipe ?? '0',
      });
      if (!cached) {
        return {
          ok: false,
          noCachedResult: true,
          reviewOnly: true,
          reason: '当前会话无可信同源原回包，请仅人工核对，禁止重新生成',
        };
      }
      const resavePromise = executeAtomicReplyCommit({
        slot: {
          requestId: cached.requestId,
          actionId: cleanId,
          widgetId,
          chatId,
          sessionId,
          hostPartition,
          originFloor: cached.originFloor,
          originSwipe: cached.originSwipe,
          store: hostDeps,
          statData: access.stat,
        },
        widget,
        access,
        stagedState: cached.stagedState,
        contentSpec: cached.contentSpec,
        consumedIds: cached.consumedIds || [cleanId],
        deferredNotifications: cached.deferredNotifications || [],
        idemKey: cached.idemKey || '',
        floorKey: cached.floorKey || '',
        payloadFingerprint: cached.payloadFingerprint || '',
        consumedSidecarRecord: cached.consumedSidecarRecord || null,
        maxAttempts: 1,
        isManualResave: true,
      });
      inFlightResaveByActionId.set(cleanId, resavePromise);
      try {
        return await resavePromise;
      } finally {
        if (inFlightResaveByActionId.get(cleanId) === resavePromise) {
          inFlightResaveByActionId.delete(cleanId);
        }
      }
    },
    resolveActionReview: (actionId, resolutionSpec = {}) => {
      const access = getAccess();
      if (rollback || !access || listOnly(access)) return denied();
      if (
        resolutionSpec &&
        (resolutionSpec.resolution === 'resave_result' || resolutionSpec.resolution === 'resave-result')
      ) {
        return createL2WidgetBridge(widget, hostDeps).resaveUnconfirmedResult(actionId);
      }
      const chatId = access.context.chatId || 'default';
      const sessionId = sessionKeyOf(access.context.sessionId);
      hydrateWidgetLedgerFromHost(hostDeps, access, widgetId);
      const cleanId = String(actionId || '').trim();
      const act = getActionById(actionLedger, cleanId);
      const scope = actionScopesById.get(cleanId);
      const owned =
        act &&
        act.chatId === chatId &&
        act.widgetId === widgetId &&
        (!scope || sameAccess(scope, access.context)) &&
        (!restrictedWidget(widgetId) ||
          (act.side === access.context.side && act.targetRef === (access.context.targetRef || '')));
      if (!owned) return denied();
      const res = resolveNeedsReview(actionLedger, { ...resolutionSpec, actionId: cleanId });
      if (!res.ok) {
        return { ok: false, action: res.action || null, receipt: res.receipt || null, reason: res.reason };
      }
      const finishReview = () => {
        actionLedger = mergeLedgerChanges(actionLedger, res.state, {
          chatId,
          widgetId,
          actionIds: [cleanId],
        });
        if (res.receipt) {
          receiptScopesByActionId.set(cleanId, {
            sessionId,
            chatId,
            widgetId,
            side: access.context.side || 'user',
            targetRef: access.context.targetRef || '',
          });
        }
        notifyActionLedgerChanged('review', widgetId, chatId);
        try {
          hostDeps.onWidgetStateChanged?.(widgetId);
        } catch (err) {
          console.warn('[MysticEye]', err);
        }
        return { ok: true, action: res.action || null, receipt: res.receipt || null, reason: res.reason };
      };
      const needAsyncSave = !restrictedWidget(widgetId) && Boolean(resolveHostRecord(hostDeps, access.stat, sessionId));
      if (needAsyncSave) {
        return (async () => {
          const commitRes = await commitDurableActionLedgerAsync(hostDeps, {
            chatId,
            widgetId,
            sessionId,
            candidateLedger: res.state,
            opTag: 'review',
            statData: access.stat,
            actionIds: [cleanId],
            requireStrongConfirmation: true,
            verifyLedger: (ledger) => !Array.isArray(ledger?.active) || !ledger.active.some((a) => a.actionId === cleanId),
          });
          if (!commitRes.ok) {
            return { ok: false, saveFailed: true, deferred: Boolean(commitRes.deferred), reason: commitRes.reason || '人工核对落盘失败' };
          }
          return finishReview();
        })();
      }
      const commitRes = commitDurableActionLedgerSync(hostDeps, {
        chatId,
        widgetId,
        sessionId,
        candidateLedger: res.state,
        opTag: 'review',
        statData: access.stat,
        actionIds: [cleanId],
        verifyLedger: (ledger) => !Array.isArray(ledger?.active) || !ledger.active.some((a) => a.actionId === cleanId),
      });
      if (!commitRes.ok) {
        return { ok: false, saveFailed: true, reason: commitRes.reason || '人工核对落盘失败' };
      }
      return finishReview();
    },
    clearPendingActions: (actionIds = null) => {
      const access = getAccess();
      if (!access) return;
      const chatId = access.context.chatId || 'default';
      const sessionId = sessionKeyOf(access.context.sessionId);
      const filterIds =
        typeof actionIds === 'string'
          ? [actionIds]
          : Array.isArray(actionIds)
            ? actionIds
            : null;
      // For W02 no-arg UI flush: block mixed queues containing sending/settling/needs_review/retryable (U08-U11)
      if (!cleaning() && !filterIds && widgetId === 'xiuzhen-chat-group') {
        const currentPending = pendingFor(widget, access);
        const hasNonQueued = currentPending.some((a) => (a.status || ACTION_STATUSES.QUEUED) !== ACTION_STATUSES.QUEUED);
        if (hasNonQueued) {
          blockedMixedFlush = true;
          return;
        }
        blockedMixedFlush = false;
        const idsToSave = currentPending.map((a) => a.actionId || a.id);
        const scopesSnap = new Map();
        const storesSnap = new Map();
        const refs = [];
        for (const aid of idsToSave) {
          const sc = actionScopesById.get(aid);
          if (sc) scopesSnap.set(aid, { ...sc });
          const st = actionStoreById.get(aid);
          if (st) storesSnap.set(aid, st);
          const rawAct = actionLedger.actionsById[aid];
          if (Array.isArray(rawAct?.messageRefs)) refs.push(...rawAct.messageRefs);
        }
        preClearSnapshot = {
          ledger: clonePlain(actionLedger),
          scopes: scopesSnap,
          stores: storesSnap,
          chatId,
          sessionId,
          actionIds: idsToSave,
          messageRefs: refs,
        };
        // Atomic merge staging (08a): remove queued items in memory ONLY; do NOT persist an intermediate
        // empty queue `[]` to disk! The immediately following `enqueueAction({ kind: 'flush-pending' })`
        // atomically replaces the original 2 queued items with the single merged item in ONE save.
        if (idsToSave.length > 0) {
          removeScopedPending(widget, access, filterIds);
          return;
        }
      }
      const prevLedger = actionLedger;
      removeScopedPending(widget, access, filterIds);
      const commitRes = commitDurableActionLedgerSync(hostDeps, {
        chatId,
        widgetId,
        sessionId,
        candidateLedger: actionLedger,
        opTag: 'clear-pending',
      });
      if (!commitRes.ok && !commitRes.restrictedMemoryOnly && !commitRes.noop) {
        actionLedger = prevLedger;
        return;
      }
      // The top ledger subscribes separately from the widget's own banner.
      // Publish only a committed change, never a staging or failed clear.
      if (prevLedger !== actionLedger) notifyActionLedgerChanged('cleared', widgetId, chatId);
      try {
        hostDeps.onWidgetStateChanged?.(widgetId);
      } catch (err) {
        console.warn('[MysticEye]', err);
      }
    },
    enqueueAction: async (record, opts = {}) => {
      const access = getAccess();
      let batch = null;
      if (issuedScanRows && (opts.scanTargets || opts[scanPlanKey])) {
        if (!opts[scanPlanKey] && !Array.isArray(opts.scanTargets)) return denied();
        const rows = opts[scanPlanKey] || opts.scanTargets.map(item => issuedScanRows.get(item));
        const size = opts.immediate ? 2 : [1,3,6].includes(opts.batchSize) ? opts.batchSize : 3;
        if (opts.immediate && rows.length > size) return denied();
        batch = prepareScanPlan(widget,access,rows,size,record?.focusNote);
        if (!batch) return denied();
        record = batch.record;
      }
      if (rollback || !canQueue(widget, access, record, batch?.scope)) return denied();
      const chatId = access.context.chatId || 'default';
      const sessionId = sessionKeyOf(access.context.sessionId);
      const rawRecord = record && typeof record === 'object' ? clonePlain(record) : { text: String(record || '') };
      const isFlushPending = widgetId === 'xiuzhen-chat-group' && rawRecord.kind === 'flush-pending';

      // Block mixed-queue flush in W02 (U08-U11)
      if (isFlushPending && blockedMixedFlush) {
        blockedMixedFlush = false;
        suppressNextSuccessCount += 1;
        safeNotify('warning', '存在在途、结算中、待核对或待重试动作，已阻止合并发送，请单独处理');
        return { ok: false, blocked: true, reason: '存在不可合并的混合状态动作' };
      }

      const bridgeScope = bridgeScopeOf(access);
      const partitionKey = widgetPartitionKeyOf(access);
      staleCrossChatCancelOrigin = '';
      clearCrossBridgeSuccessSuppression(bridgeScope, partitionKey);

      const failAndRollbackW02 = (resultObj, errMsg) => {
        if (widgetId === 'xiuzhen-chat-group') {
          const sameOriginChat = isStillOnOriginChat(chatId, sessionId);
          if (!sameOriginChat) {
            staleCrossChatCancelOrigin = chatId;
          }
          if (isFlushPending && pendingFlushGuard) {
            if (sameOriginChat) {
              restorePendingFlushGuard(errMsg || '汇总传讯入队失败，已恢复原待办队列');
            } else {
              pendingFlushGuard = null;
              suppressNextSuccessCount += 1;
              armCrossBridgeSuccessSuppression(bridgeScope, {
                reason: 'flush-cross-chat-cancel',
                messagePattern: W02_GENERIC_SEND_SUCCESS_RE,
                fallbackPartitionKey: partitionKey,
              });
              if (errMsg) safeNotify('warning', errMsg);
            }
          } else {
            const opt = unclaimedOptimisticW02 || consumeSharedOptimisticMsg(bridgeScope);
            unclaimedOptimisticW02 = null;
            clearSharedOptimisticMsg(bridgeScope);
            // Only mutate live widget state or save draft when STILL on the originating chat!
            // If user switched to Chat B mid-await, NEVER touch Chat B's metadata or ActionBar.
            if (sameOriginChat) {
              if (opt) {
                rollbackW02OptimisticMsg(opt);
                saveRejectedW02Draft(opt.text || rawRecord.text);
              } else if (rawRecord.text) {
                saveRejectedW02Draft(rawRecord.text);
              }
            }
            suppressNextSuccessCount += 1;
            armCrossBridgeSuccessSuppression(bridgeScope, {
              reason: sameOriginChat ? 'pre-transport-reject' : 'cross-chat-cancel',
              messagePattern: W02_GENERIC_SEND_SUCCESS_RE,
              fallbackPartitionKey: partitionKey,
            });
            if (errMsg) safeNotify('warning', errMsg);
          }
        }
        return resultObj;
      };

      const writable = checkWidgetStateWritable(hostDeps, chatId, widgetId, sessionId, access.stat);
      if (!writable.ok) {
        return failAndRollbackW02({ ...writable, ok: false }, writable.reason);
      }

      const explicitTarget = String(
        rawRecord.targetRef || rawRecord.targetKey || rawRecord.targetName || rawRecord.targetCharName || ''
      ).trim();
      const burstKey =
        typeof opts?.intentKey === 'string' && opts.intentKey.trim()
          ? `${sessionId}::${chatId}::${widgetId}::${opts.intentKey.trim()}`
          : canonicalIntentKey({
              chatId: `${sessionId}::${chatId}`,
              widgetId,
              targetRef: explicitTarget,
              feature: rawRecord.feature || '',
              kind: rawRecord.kind || '',
              sourceIds: rawRecord.sourceIds || [],
              input: rawRecord,
            });

      const activeBurst = inFlightIntentLocks.get(burstKey);
      if (activeBurst && opts?.allowDuplicateIntent !== true) {
        if (activeBurst.promise) {
          const settled = await activeBurst.promise;
          return { ...clonePlain(settled), deduped: true };
        }
        return { ...clonePlain(activeBurst.result), deduped: true };
      }

      // Collect non-sensitive messageRefs for W02 cold-restart text rebuild (U06)
      const messageRefs = [];
      if (widgetId === 'xiuzhen-chat-group') {
        const sharedOpt = peekSharedOptimisticMsg(bridgeScope);
        if (isFlushPending && pendingFlushGuard?.messageRefs?.length) {
          messageRefs.push(...pendingFlushGuard.messageRefs);
        } else if (sharedOpt?.msgId) {
          messageRefs.push(sharedOpt.msgId);
        } else if (lastAddedW02MsgId) {
          messageRefs.push(lastAddedW02MsgId);
        }
      }

      const scopeKey = getHostPartitionId(hostDeps, access.stat, sessionId);
      const enq = enqueueLedgerAction(actionLedger, {
        actionId: nextUniqueActionId(),
        chatId,
        widgetId,
        scopeKey,
        // Legacy callers omitting immediate can still claim their action
        // through a separate transport. Only explicit main-chat intents carry.
        allowedChannel: isDaoqu(widget) && opts?.immediate === false && resolveBridgeOutputMode(hostDeps) === 'main-chat'
          ? 'main-chat' : '',
        messageId: access.context.floor || 'latest',
        swipeId: access.context.swipe || '0',
        side: access.context.side || 'user',
        targetRef: access.context.targetRef || '',
        targetName: access.context.target || '',
        feature: rawRecord.feature || '',
        sourceIds: [...access.main, ...(Array.isArray(rawRecord.sourceIds) ? rawRecord.sourceIds : [])],
        kind: rawRecord.kind || '',
        input: rawRecord.input !== undefined ? rawRecord.input : rawRecord,
        intentKey: burstKey,
        messageRefs,
        record: rawRecord,
      });
      if (!enq.ok) {
        if (
          enq.overflow &&
          widgetId === 'xiuzhen-chat-group' &&
          lastPreOverflowState &&
          Date.now() - lastPreOverflowState.ts <= 1500 &&
          typeof hostDeps.setWidgetState === 'function'
        ) {
          const rollbackSnap = lastPreOverflowState.state;
          lastPreOverflowState = null;
          const sharedOpt = consumeSharedOptimisticMsg(bridgeScope);
          const draftTxt = unclaimedOptimisticW02?.text || sharedOpt?.text || rawRecord.text;
          unclaimedOptimisticW02 = null;
          clearSharedOptimisticMsg(bridgeScope);
          try {
            hostDeps.setWidgetState(widgetId, () => clonePlain(rollbackSnap));
            hostDeps.onWidgetStateChanged?.(widgetId);
          } catch (err) {
            console.warn('[MysticEye]', err);
          }
          if (draftTxt) saveRejectedW02Draft(draftTxt);
          armCrossBridgeSuccessSuppression(bridgeScope, {
            reason: 'queue-overflow',
            messagePattern: W02_GENERIC_SEND_SUCCESS_RE,
            fallbackPartitionKey: partitionKey,
          });
          safeNotify('warning', enq.reason || '待办已满，请先处理已有操作');
          return {
            ok: false,
            overflow: true,
            limit: enq.limit,
            count: enq.count,
            reason: enq.reason || '待办已满，请先处理已有操作',
          };
        }
        return failAndRollbackW02(
          {
            ok: false,
            overflow: Boolean(enq.overflow),
            limit: enq.limit,
            count: enq.count,
            reason: enq.reason || '待办已满，请先处理已有操作',
          },
          enq.reason || '待办已满，请先处理已有操作'
        );
      }

      const actionId = enq.action.actionId;
      const newScope = {
        ...accessToken(access.context),
        ...batch?.scope,
        ...(enq.action.allowedChannel === 'main-chat'
          ? { queuedChatLength:snapshotAccess(sourceStat(access.stat))?.nextFloor } : {}),
        floor: access.context.floor,
        presence: !!access.context.target && requiresScene(access, rawRecord),
        permission: access.context.permission,
        ids: [...access.main, ...(Array.isArray(rawRecord.sourceIds) ? rawRecord.sourceIds : [])],
      };
      const resolvedHostForEnqueue = resolveHostRecord(hostDeps, access.stat, sessionId);
      const requireStrong = Boolean(resolvedHostForEnqueue);

      if (!opts?.immediate) {
        if (!requireStrong || restrictedWidget(widgetId) || writable.memoryOnly) {
          actionScopesById.set(actionId, newScope);
          actionStoreById.set(actionId, hostDeps);
          const commitRes = commitDurableActionLedgerSync(hostDeps, {
            chatId,
            widgetId,
            sessionId,
            candidateLedger: enq.state,
            opTag: 'enqueue',
            statData: access.stat,
            actionIds: [actionId],
            verifyLedger: (ledger) =>
              Array.isArray(ledger?.active) &&
              ledger.active.some((a) => a.actionId === actionId && a.status === ACTION_STATUSES.QUEUED),
          });
          if (!commitRes.ok) {
            actionScopesById.delete(actionId);
            actionStoreById.delete(actionId);
            return failAndRollbackW02(
              { ok: false, saveFailed: true, deferred: Boolean(commitRes.deferred), reason: commitRes.reason || '入队保存失败' },
              commitRes.reason || '入队保存失败'
            );
          }
          lastPreOverflowState = null;
          unclaimedOptimisticW02 = null;
          clearSharedOptimisticMsg(bridgeScope);
          lastAddedW02MsgId = '';
          actionLedger = mergeLedgerChanges(actionLedger, enq.state, {
            chatId,
            widgetId,
            actionIds: [actionId],
          });
          const queued = projectPendingRecord(enq.action);
          const baseResult = { ok: true, queued, immediate: false, persistenceStatus: commitRes.persistenceStatus };
          const burstToken = Symbol('intent-burst-sync');
          inFlightIntentLocks.set(burstKey, { token: burstToken, promise: null, result: baseResult });
          Promise.resolve().then(() => {
            if (inFlightIntentLocks.get(burstKey)?.token === burstToken) {
              inFlightIntentLocks.delete(burstKey);
            }
          });
          notifyActionLedgerChanged('enqueue', widgetId, chatId);
          try {
            hostDeps.onWidgetStateChanged?.(widgetId);
          } catch (err) {
            console.warn('[MysticEye]', err);
          }
          return baseResult;
        }

        // Persist & verify normal queued action BEFORE committing to memory (A08, Q01, Q02, P09, U14)
        const burstToken = Symbol('intent-burst');
        const burstEntry = { token: burstToken, promise: null, result: null };
        inFlightIntentLocks.set(burstKey, burstEntry);

        const runNormal = async () => {
          actionScopesById.set(actionId, newScope);
          actionStoreById.set(actionId, hostDeps);
          const commitRes = await commitDurableActionLedgerAsync(hostDeps, {
            chatId,
            widgetId,
            sessionId,
            candidateLedger: enq.state,
            opTag: 'enqueue',
            statData: access.stat,
            actionIds: [actionId],
            requireStrongConfirmation: requireStrong,
            verifyLedger: (ledger) =>
              Array.isArray(ledger?.active) &&
              ledger.active.some((a) => a.actionId === actionId && a.status === ACTION_STATUSES.QUEUED),
          });
          if (!commitRes.ok) {
            actionScopesById.delete(actionId);
            actionStoreById.delete(actionId);
            return failAndRollbackW02(
              { ok: false, saveFailed: true, deferred: Boolean(commitRes.deferred), reason: commitRes.reason || '入队保存失败' },
              commitRes.reason || '入队保存失败'
            );
          }
          lastPreOverflowState = null;
          unclaimedOptimisticW02 = null;
          clearSharedOptimisticMsg(bridgeScope);
          lastAddedW02MsgId = '';
          actionLedger = mergeLedgerChanges(actionLedger, enq.state, {
            chatId,
            widgetId,
            actionIds: [actionId],
          });
          const queued = projectPendingRecord(enq.action);
          const baseResult = { ok: true, queued, immediate: false, persistenceStatus: commitRes.persistenceStatus };
          notifyActionLedgerChanged('enqueue', widgetId, chatId);
          try {
            hostDeps.onWidgetStateChanged?.(widgetId);
          } catch (err) {
            console.warn('[MysticEye]', err);
          }
          return baseResult;
        };

        burstEntry.promise = runNormal();
        try {
          const out = await burstEntry.promise;
          burstEntry.result = out;
          return out;
        } finally {
          if (inFlightIntentLocks.get(burstKey)?.token === burstToken) {
            inFlightIntentLocks.delete(burstKey);
          }
        }
      }

      // Immediate dispatch: atomically enqueue + beginAttempt + persist + confirm BEFORE transport!
      const burstToken = Symbol('intent-burst');
      const burstEntry = { token: burstToken, promise: null, result: null };
      inFlightIntentLocks.set(burstKey, burstEntry);

      const runImmediate = async () => {
        const hasTransport = typeof hostDeps.triggerImmediateAction === 'function';
        const originFloor = String(access.context.floor || 'latest');
        const originSwipe = String(access.context.swipe || '0');
        let candidateLedger = enq.state;
        let reqIdForImm = '';
        if (hasTransport) {
          const immAtt = beginAttempt(enq.state, {
            chatId,
            widgetId,
            actionIds: [actionId],
            requestId: nextUniqueRequestId(),
            channel: 'immediate',
            originFloor,
            originSwipe,
            expectedReplyFloor: originFloor,
          });
          if (!immAtt.ok) {
            return failAndRollbackW02({ ok: false, reason: immAtt.reason || '创建即时尝试失败' }, immAtt.reason);
          }
          candidateLedger = immAtt.state;
          reqIdForImm = immAtt.attempt.requestId;
        }
        actionScopesById.set(actionId, newScope);
        actionStoreById.set(actionId, hostDeps);
        const expectedStatus = hasTransport ? ACTION_STATUSES.SENDING : ACTION_STATUSES.QUEUED;
        const isRealHttpBrowser =
          typeof globalThis.location?.origin === 'string' && /^https?:\/\//i.test(globalThis.location.origin);
        const isDirectHostStore = Boolean(
          resolvedHostForEnqueue &&
            (hostDeps.setWidgetState === resolvedHostForEnqueue.setL2WidgetState || isRealHttpBrowser)
        );
        const commitRes = await commitDurableActionLedgerAsync(hostDeps, {
          chatId,
          widgetId,
          sessionId,
          candidateLedger,
          opTag: 'enqueue-imm',
          statData: access.stat,
          actionIds: [actionId],
          requireStrongConfirmation: requireStrong,
          requireSaveCapability: hasTransport && isDirectHostStore,
          verifyLedger: (ledger) =>
            Array.isArray(ledger?.active) &&
            ledger.active.some((a) => a.actionId === actionId && a.status === expectedStatus),
        });
        if (!commitRes.ok) {
          actionScopesById.delete(actionId);
          actionStoreById.delete(actionId);
          return failAndRollbackW02(
            { ok: false, saveFailed: true, deferred: Boolean(commitRes.deferred), reason: commitRes.reason || '即时检查点落盘失败' },
            commitRes.reason || '即时检查点落盘失败'
          );
        }

        // Re-verify host liveness, session, chat, floor, and swipe AFTER save confirmation BEFORE transport (07c, 07d, 07e)!
        const postAccess = getAccess();
        if (
          !postAccess ||
          isHostDestroyedForStore(hostDeps, postAccess.stat, sessionId) ||
          postAccess.context.chatId !== chatId ||
          sessionKeyOf(postAccess.context.sessionId) !== sessionId ||
          String(postAccess.context.floor || 'latest') !== originFloor ||
          String(postAccess.context.swipe || '0') !== originSwipe
        ) {
          actionScopesById.delete(actionId);
          actionStoreById.delete(actionId);
          return failAndRollbackW02(
            { ok: false, staleContext: true, reason: '保存确认期间宿主已销毁或楼层/分支已变化，已中止外发' },
            '保存确认期间宿主已销毁或楼层/分支已变化，已中止外发'
          );
        }

        // Checkpoint durably confirmed! Commit memory, claim optimistic state & flush guard.
        lastPreOverflowState = null;
        unclaimedOptimisticW02 = null;
        clearSharedOptimisticMsg(bridgeScope);
        pendingFlushGuard = null;
        lastAddedW02MsgId = '';
        actionLedger = mergeLedgerChanges(actionLedger, candidateLedger, {
          chatId,
          widgetId,
          actionIds: [actionId],
        });
        const queued = projectPendingRecord(actionLedger.actionsById[actionId]);
        notifyActionLedgerChanged(hasTransport ? 'sending' : 'enqueue', widgetId, chatId);
        try {
          hostDeps.onWidgetStateChanged?.(widgetId);
        } catch (err) {
          console.warn('[MysticEye]', err);
        }

        if (!hasTransport) {
          safeNotify('info', `已入队「${widget?.title || widgetId}」即时操作（当前宿主未挂载自动发送）`);
          return { ok: true, queued, immediate: true };
        }

        const wireRecord = {
          ...clonePlain(queued),
          ...(reqIdForImm ? { requestId: reqIdForImm } : {}),
        };
        const immHostPartition = getHostPartitionId(hostDeps, postAccess.stat, sessionId);
        if (reqIdForImm) {
          bindReplyCommitSlot({
            requestId: reqIdForImm,
            actionId,
            widgetId,
            chatId,
            sessionId,
            hostPartition: immHostPartition,
            originFloor,
            originSwipe,
            store: hostDeps,
            statData: postAccess.stat,
          });
        }
        try {
          const triggerRes = await hostDeps.triggerImmediateAction(widgetId, wireRecord);
          if (triggerRes && triggerRes.ok === false) {
            if (reqIdForImm) releaseReplyCommitSlot(reqIdForImm);
            const errMsg = String(triggerRes.error || triggerRes.reason || '即时推演请求失败');
            if (reqIdForImm) {
              const failed = failAttempt(actionLedger, reqIdForImm, { reason: errMsg });
              if (failed.ok) {
                actionLedger = failed.state;
                await commitDurableActionLedgerAsync(hostDeps, {
                  chatId,
                  widgetId,
                  sessionId,
                  candidateLedger: actionLedger,
                  opTag: 'imm-fail',
                  actionIds: [actionId],
                });
                notifyActionLedgerChanged('retryable', widgetId, chatId);
              }
            }
            armCrossBridgeSuccessSuppression(bridgeScope, {
              reason: 'transport-failed',
              messagePattern: W02_GENERIC_SEND_SUCCESS_RE,
            });
            if (!triggerRes.notified) {
              safeNotify('error', `即时推演失败：${errMsg}`);
            }
            return {
              ok: false,
              queued,
              immediate: true,
              triggerRes,
              error: errMsg,
            };
          }
          const activeSlot = reqIdForImm ? getReplyCommitSlot(reqIdForImm, widgetId) : null;
          if (activeSlot && (activeSlot.captured || triggerRes?.parsed)) {
            const commitOutcome = await waitForReplyCommitSlot(reqIdForImm, widgetId);
            if (!commitOutcome.ok) {
              if (!commitOutcome.handledNeedsReview) {
                const nr = markNeedsReview(actionLedger, {
                  actionId,
                  requestId: reqIdForImm,
                  reason: commitOutcome.reason || '已发出，回复未保存，请核对',
                });
                if (nr.ok) actionLedger = nr.state;
                armCrossBridgeSuccessSuppression(bridgeScope, {
                  reason: 'post-transport-unconfirmed',
                  messagePattern: W02_GENERIC_SEND_SUCCESS_RE,
                });
                safeNotify('warning', '已发出，回复未保存，请核对');
                notifyActionLedgerChanged('needs_review', widgetId, chatId);
                try {
                  hostDeps.onWidgetStateChanged?.(widgetId);
                } catch (err) {
                  console.warn('[MysticEye]', err);
                }
              }
              return {
                ok: false,
                sentUnconfirmed: true,
                needsReview: true,
                queued,
                immediate: true,
                triggerRes,
                commitOutcome,
                error: commitOutcome.reason || '已发出，回复未保存，请核对',
              };
            }
            return { ok: true, queued, immediate: true, triggerRes, commitOutcome };
          }
          if (reqIdForImm) releaseReplyCommitSlot(reqIdForImm);
          return { ok: true, queued, immediate: true, triggerRes };
        } catch (err) {
          if (reqIdForImm) releaseReplyCommitSlot(reqIdForImm);
          const errMsg = err?.message || '未知异常';
          if (reqIdForImm) {
            const failed = failAttempt(actionLedger, reqIdForImm, { reason: errMsg });
            if (failed.ok) {
              actionLedger = failed.state;
              await commitDurableActionLedgerAsync(hostDeps, {
                chatId,
                widgetId,
                sessionId,
                candidateLedger: actionLedger,
                opTag: 'imm-err',
                actionIds: [actionId],
              });
              notifyActionLedgerChanged('retryable', widgetId, chatId);
            }
          }
          armCrossBridgeSuccessSuppression(bridgeScope, {
            reason: 'transport-exception',
            messagePattern: W02_GENERIC_SEND_SUCCESS_RE,
          });
          safeNotify('error', `即时触发推演失败：${errMsg}`);
          return { ok: false, queued, immediate: true, error: errMsg };
        }
      };

      burstEntry.promise = runImmediate();
      try {
        const out = await burstEntry.promise;
        burstEntry.result = out;
        return out;
      } finally {
        if (inFlightIntentLocks.get(burstKey)?.token === burstToken) {
          inFlightIntentLocks.delete(burstKey);
        }
      }
    },
    openSubModal: (opts) => {
      if (!liveUi()) return;
      if (typeof hostDeps.openSubModal === 'function') {
        hostDeps.openSubModal({ ...(opts || {}), widgetId });
      } else {
        safeNotify('warning', '当前宿主未挂载 Shadow DOM 子弹窗容器');
      }
    },
    closeSubModal: (closeOpts) => {
      if (!liveUi()) return;
      hostDeps.closeSubModal?.(closeOpts);
    },
    navigateToPeer: (opts) => {
      if (!liveUi()) return;
      if (typeof hostDeps.navigateToPeer === 'function') {
        hostDeps.navigateToPeer(opts || {});
      } else {
        safeNotify('warning', '当前宿主未挂载跨栏跳转控制器');
      }
    },
    resolvePortrait: (name, opts = {}) => {
      if (liveUi() && typeof hostDeps.resolvePortrait === 'function') {
        return hostDeps.resolvePortrait(name, opts);
      }
      return {
        url: '',
        fallbackUrl: '',
        sourceType: 'fallback',
        sourceLabel: '国风灵印兜底',
      };
    },
    evictDeadPortrait: (failedUrl, name, lingxiForm = '') => {
      if (liveUi() && typeof hostDeps.evictDeadPortrait === 'function') {
        try {
          return hostDeps.evictDeadPortrait(failedUrl, name, lingxiForm);
        } catch (err) {
          console.warn(`[L2Widget:${widgetId}] evictDeadPortrait failed:`, err);
        }
      }
      return null;
    },
    openPortraitLightbox: (payload = {}) => {
      if (!liveUi()) return;
      if (typeof hostDeps.openPortraitLightbox === 'function') {
        hostDeps.openPortraitLightbox(payload || {});
      } else {
        safeNotify('warning', '当前宿主未挂载立绘灯箱');
      }
    },
    getFateState: () => {
      if (!getAccess()) return null;
      if (typeof hostDeps.getFateState === 'function') {
        try {
          const st = hostDeps.getFateState();
          return st && typeof st === 'object' ? clonePlain(st) : null;
        } catch (err) {
          console.warn(`[L2Widget:${widgetId}] getFateState failed:`, err);
          return null;
        }
      }
      return null;
    },
    openFateWorkbench: (tabKey = 'draw') => {
      if (!liveUi()) return;
      if (typeof hostDeps.openFateWorkbench === 'function') {
        hostDeps.openFateWorkbench(tabKey);
      } else {
        safeNotify('warning', '当前宿主未挂载天命造化台弹窗');
      }
    },
    resolveCanonicalFortune: (rawName) => resolveCanonicalFortuneForBridge(rawName),
    lookupFortuneUiEntry: (fortuneName) => lookupFortuneUiEntryForBridge(fortuneName),
    extractFortuneEnhanceLevel: (fortuneName, qItem, statData) =>
      extractFortuneEnhanceLevelForBridge(
        fortuneName,
        qItem,
        statData ?? (typeof hostDeps.getStatData === 'function' ? hostDeps.getStatData() : null)
      ),
    abortExtraApiRequest: (reason) => liveUi() && hostDeps.abortExtraApiRequest?.(reason),
    isBranchIsolatedMode: () => {
      if (!isBranchManagedWidget(widgetId)) return false;
      const access = getAccess();
      return resolveBranchWidgetState({ widgetId, hostDeps, statData: access?.stat }).isolated === true;
    },
    getBranchWriteTarget: () => {
      const access = getAccess();
      return !rollback && access && isBranchManagedWidget(widgetId)
        ? getBranchWriteTarget(hostDeps, access.stat)
        : null;
    },
    getLegacyArchiveStatus: () => {
      if (rollback || !isBranchManagedWidget(widgetId)) return { status: 'none' };
      const access = getAccess();
      if (!access) return { status: 'none' };
      const res = resolveBranchWidgetState({ widgetId, hostDeps, statData: access.stat });
      if (res.classNum === 5) {
        return {
          status: 'readonly',
          reason: res.reason || '当前组件存档版本过高或结构异常，已启用只读保护',
        };
      }
      if (res.classNum === 4) {
        return {
          status: 'unconfirmed_legacy',
          summary: res.legacySummary || '检测到升级前旧档，无法自动判定所属回复分支。',
        };
      }
      return { status: res.isolated ? 'managed' : 'none' };
    },
    resolveLegacyArchiveChoice: async (choice) => {
      if (rollback || !isBranchManagedWidget(widgetId)) return denied();
      const access = getAccess();
      if (!access) return denied();
      const res = await executeLegacyArchiveChoice({
        widgetId,
        choice,
        hostDeps,
        statData: access.stat,
      });
      if (!res.ok) {
        safeNotify('warning', res.reason || '旧档处理未完成，原件已保留');
      } else if (choice === 'adopt') {
        safeNotify('success', '已将旧档接入当前回复分支并保存至当层');
      } else if (choice === 'restart') {
        safeNotify('info', '已从当前分支全新开始（原旧档备份已保留）');
      }
      return res;
    },
    syncBranchWidgetSnapshot: async (snapshot, syncOpts = {}) => {
      if (rollback || !allowsWrite()) return denied();
      const access = getAccess();
      if (!access) return denied();
      return syncWidgetSnapshotToParallelFloor({
        widgetId,
        snapshot,
        hostDeps,
        statData: access.stat,
        pfOverride: syncOpts?.pf || null,
        silentSelfRefresh: syncOpts?.silentSelfRefresh !== false,
      });
    },
    notify: safeNotify,
  };
  if (widgetId === 'tianming-zaohua-tai' && !rollback) {
    Object.assign(bridge, lingxiLocalBridge({
      host: hostDeps, access: () => allowsWrite() ? getAccess() : null,
      mutate: bridge.mutateStatData, notify: hostDeps.onWidgetStateChanged,
    }));
  }
  if (issuedScanRows && !rollback) {
    bridge.getScanTargets = () => {
      const access = getAccess();
      if (!access?.panel) return [];
      if (shouldBlockUnconfirmedLegacyHydration({ widgetId, hostDeps, statData: access.stat })) return [];
      return authorizedRoster(widget,access,readEffectiveWidgetState(hostDeps, widgetId, access.stat)).map(row => {
        const item = {key:row.key,side:row.side,name:row.name};
        issuedScanRows.set(item,row);
        return item;
      });
    };
  }
  return bindBridgeAccess(bridge, getAccess);
}

const HEADLESS_READONLY_ERR = Object.freeze({
  ok: false,
  readonly: true,
  reason: '无头提示词编译态仅支持只读访问',
});
const headlessReadonlyAsync = async () => HEADLESS_READONLY_ERR;
const headlessNoop = () => {};

/**
 * Builds a lightweight read-only headless `bridge` safe to invoke BEFORE a widget has ever mounted
 * (e.g. badge evaluation, `getLingxiMeta`, virtual characters, minimized HUD floor prompt injection,
 * Extra API background parsing, or live payload preview).
 *
 * Skips write closures, `registerSessionHostStore`, eager ledger hydration, and redundant whole-tree
 * `JSON.parse(JSON.stringify(stat_data))` clones while preserving 100% identical `resolveWidgetAccess`
 * privacy/gender/spirit-pet filtering.
 * @param {any} widget
 * @param {any} [hostDeps]
 */
export function createHeadlessL2WidgetBridge(widget, hostDeps = {}) {
  const safeDeps = hostDeps && typeof hostDeps === 'object' ? hostDeps : {};
  const scanView = safeDeps[scanViewKey];
  const widgetId = widget?.id || 'unknown-widget';
  const getAccess = bridgeReader(widget, safeDeps);
  let cachedLingxiScopeBridge = null;

  const readScopedState = () => {
    if (scanView) return scanView.state;
    const access = getAccess();
    if (!access) return {};
    const st = readEffectiveWidgetState(safeDeps, widgetId, access.stat);
    const state = st && typeof st === 'object' ? st : {};
    const scoped = scopeWidgetState(state, access, pendingFor(widget, access));
    if (isDaoqu(widget)) {
      const active = pendingFor(widget, access).at(-1);
      const scope = actionScopesById.get(active?.actionId);
      if (scope?.scanHead) {
        const queuedMainTargets = [...scope.scanHead, ...scope.scanTail]
          .filter((row) => scanMembers(widget, access, [row]).length)
          .map(({ key, side, name }) => ({ key, side, name, focusNote: scope.scanFocus }));
        return {
          ...scoped,
          queuedMainTargets,
          lastRequestedTarget: queuedMainTargets[0] || null,
        };
      }
    }
    return scoped;
  };

  const bridge = {
    widgetId,
    side: String(safeDeps.side || ''),
    targetCharName: String(safeDeps.targetCharName || ''),
    get isMobile() {
      return resolveBridgeIsMobile(safeDeps);
    },
    isHeadless: true,
    getActiveSubFortunes: () => activeSubFortunes(getAccess(true)),
    getOutputMode: () => resolveBridgeOutputMode(safeDeps),
    getStatData: () => {
      if (scanView) return scanView.stat || {};
      try {
        return getAccess()?.stat || {};
      } catch (err) {
        console.warn(`[L2Widget:${widgetId}] headless getStatData failed:`, err);
        return {};
      }
    },
    getWidgetState: readScopedState,
    getUiSettings: () => {
      if (!getAccess()) return {};
      try {
        const st = typeof safeDeps.getUiSettings === 'function' ? safeDeps.getUiSettings(widgetId) : {};
        return st && typeof st === 'object' ? st : {};
      } catch (err) {
        console.warn(`[L2Widget:${widgetId}] headless getUiSettings failed:`, err);
        return {};
      }
    },
    getDraft: () => {
      const access = getAccess();
      if (!access) return null;
      return getLedgerDraft(actionLedger, {
        chatId: access.context.chatId || 'default',
        widgetId,
        side: access.context.side || 'user',
        targetRef: access.context.targetRef || '',
        scopeKey: getHostPartitionId(safeDeps, access.stat, access.context.sessionId),
      });
    },
    getActionLedger: () => {
      const access = getAccess();
      if (!access) return { active: [], draft: null, receipts: [] };
      hydrateWidgetLedgerFromHost(safeDeps, access, widgetId);
      const chatId = access.context.chatId || 'default';
      const sessionId = sessionKeyOf(access.context.sessionId);
      const scopeKey = getHostPartitionId(safeDeps, access.stat, sessionId);
      const active = pendingFor(widget, access);
      const draft = getLedgerDraft(actionLedger, {
        chatId,
        widgetId,
        side: access.context.side || 'user',
        targetRef: access.context.targetRef || '',
        scopeKey,
      });
      const receipts = listReceipts(actionLedger, chatId, widgetId).filter((r) => {
        const rScope = receiptScopesByActionId.get(r.actionId);
        if (rScope?.sessionId && sessionId && String(rScope.sessionId) !== sessionId) return false;
        if (!restrictedWidget(widgetId)) return true;
        return r.side === access.context.side && r.targetRef === (access.context.targetRef || '');
      });
      return { active, draft, receipts };
    },
    getPendingActions: () => {
      if (scanView) return Array.isArray(scanView.pending) ? scanView.pending : [];
      const access = getAccess();
      if (!access) return [];
      hydrateWidgetLedgerFromHost(safeDeps, access, widgetId);
      return pendingFor(widget, access);
    },
    resolvePortrait: (name, opts = {}) => {
      if ((!restrictedWidget(widgetId) || Boolean(getAccess())) && typeof safeDeps.resolvePortrait === 'function') {
        return safeDeps.resolvePortrait(name, opts);
      }
      return {
        url: '',
        fallbackUrl: '',
        sourceType: 'fallback',
        sourceLabel: '国风灵印兜底',
      };
    },
    evictDeadPortrait: () => null,
    openPortraitLightbox: headlessNoop,
    getFateState: () => {
      if (!getAccess()) return null;
      if (typeof safeDeps.getFateState === 'function') {
        try {
          const st = safeDeps.getFateState();
          return st && typeof st === 'object' ? st : null;
        } catch (err) {
          console.warn(`[L2Widget:${widgetId}] headless getFateState failed:`, err);
          return null;
        }
      }
      return null;
    },
    openFateWorkbench: headlessNoop,
    resolveCanonicalFortune: (rawName) => resolveCanonicalFortuneForBridge(rawName),
    lookupFortuneUiEntry: (fortuneName) => lookupFortuneUiEntryForBridge(fortuneName),
    extractFortuneEnhanceLevel: (fortuneName, qItem, statData) =>
      extractFortuneEnhanceLevelForBridge(
        fortuneName,
        qItem,
        statData ?? (typeof safeDeps.getStatData === 'function' ? safeDeps.getStatData() : null)
      ),
    mutateStatData: headlessReadonlyAsync,
    grantRewards: headlessReadonlyAsync,
    grantFortune: headlessReadonlyAsync,
    grantItem: headlessReadonlyAsync,
    setWidgetState: readScopedState,
    commitWidgetState: headlessReadonlyAsync,
    settleAction: headlessReadonlyAsync,
    setUiSettings: () => bridge.getUiSettings(),
    setDraft: () => HEADLESS_READONLY_ERR,
    discardDraft: () => HEADLESS_READONLY_ERR,
    cancelAction: () => HEADLESS_READONLY_ERR,
    retryAction: headlessReadonlyAsync,
    resaveUnconfirmedResult: headlessReadonlyAsync,
    resolveActionReview: () => HEADLESS_READONLY_ERR,
    clearPendingActions: headlessNoop,
    enqueueAction: async () => ({ ok: false, readonly: true }),
    openSubModal: headlessNoop,
    closeSubModal: headlessNoop,
    navigateToPeer: headlessNoop,
    abortExtraApiRequest: () => ({ ok: false, aborted: false, readonly: true }),
    isBranchIsolatedMode: () => {
      if (!isBranchManagedWidget(widgetId)) return false;
      const access = getAccess();
      return resolveBranchWidgetState({ widgetId, hostDeps: safeDeps, statData: access?.stat }).isolated === true;
    },
    getLegacyArchiveStatus: () => ({ status: 'none' }),
    resolveLegacyArchiveChoice: headlessReadonlyAsync,
    syncBranchWidgetSnapshot: headlessReadonlyAsync,
    notify: headlessNoop,
  };

  if (widgetId === 'tianming-zaohua-tai') {
    bridge.getLingxiScope = () => {
      if (!cachedLingxiScopeBridge) {
        cachedLingxiScopeBridge = lingxiLocalBridge({
          host: safeDeps,
          access: () => getAccess(),
          mutate: headlessReadonlyAsync,
          notify: headlessNoop,
        });
      }
      return cachedLingxiScopeBridge.getLingxiScope?.() ?? null;
    };
  }

  return bindBridgeAccess(bridge, getAccess);
}

/**
 * Checks whether a DOM node is an interactive form/editable control whose keyboard
 * input and live focus must be protected from SillyTavern global hotkeys & passive redraws.
 * @param {any} el
 * @returns {boolean}
 */
export function isWidgetFormControlElement(el) {
  if (!el || typeof el !== 'object') return false;
  const tag = String(el.tagName || '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (el.isContentEditable === true) return true;
  if (typeof el.getAttribute === 'function') {
    const ce = el.getAttribute('contenteditable');
    if (ce !== null && ce !== undefined) {
      const low = String(ce).trim().toLowerCase();
      if (low === '' || low === 'true' || low === 'plaintext-only') return true;
    }
  }
  return false;
}

/**
 * Detects whether `shadowRoot.activeElement` (descending nested shadow roots if any)
 * currently resides on an interactive form control inside `containerEl` (or anywhere in `shadowRoot` when `containerEl` is omitted).
 * @param {ShadowRoot | Document | any} shadowRoot
 * @param {HTMLElement | null} [containerEl]
 * @returns {boolean}
 */
export function detectWidgetActiveInput(shadowRoot, containerEl = null) {
  if (!shadowRoot || typeof shadowRoot !== 'object') return false;
  let active = shadowRoot.activeElement || null;
  let guard = 0;
  while (active && active.shadowRoot && active.shadowRoot.activeElement && guard < 4) {
    active = active.shadowRoot.activeElement;
    guard += 1;
  }
  if (!active || !isWidgetFormControlElement(active)) return false;
  if (!containerEl) return true;
  if (containerEl === active) return true;
  try {
    return typeof containerEl.contains === 'function' ? containerEl.contains(active) : false;
  } catch {
    return false;
  }
}

/**
 * Builds the optional `<MysticEyeData>` single-channel prompt addon for active unlocked L2Widgets
 * and any queued `pendingActionBuffers` (used directly by lightweight callers & backward-compatible tests).
 *
 * ZERO-INJECTION GUARANTEE:
 *   Returns `""` when no unlocked widget emits a prompt hint AND no widget has pending actions!
 *
 * @param {{ statData?: any, hostDeps?: any, debugForceUnlock?: boolean, onlyPending?: boolean, targetWidgetId?: string }} [params]
 */
export function buildActiveL2WidgetsPromptAddon(params = {}) {
  const {
    statData,
    hostDeps = {},
    debugForceUnlock = false,
    onlyPending = false,
    targetWidgetId = '',
  } = params || {};
  const allWidgets = listL2Widgets({ side: 'all' });
  if (allWidgets.length === 0) return '';

  const cleanTargetId = String(targetWidgetId || '').trim();
  const hintBlocks = [];
  for (const w of allWidgets) {
    if (w.enabled === false) continue;
    const { allowed, pending: rawPending, sendablePending, deps, access } = resolveDispatchAccess(w, statData, params);
    const pending = Array.isArray(sendablePending) ? sendablePending : rawPending;
    if (!allowed || listOnly(access)) continue;
    if (w.promptSpec?.tier === 'S0' || w.protocolTier === 'S0') continue;
    if (onlyPending && pending.length === 0 && (!cleanTargetId || w.id !== cleanTargetId)) {
      continue;
    }
    if (cleanTargetId && onlyPending && w.id !== cleanTargetId && pending.length === 0) {
      continue;
    }
    const bridge = createHeadlessL2WidgetBridge(w, deps);
    let hintText = '';

    // Strict priority: if promptSpec is declared, NEVER duplicate legacy buildPromptHint
    if (w.promptSpec && typeof w.promptSpec === 'object') {
      const defCfg = buildDefaultWidgetPromptConfig(w);
      const isDefaultIdleFiltered = w.id === 'daoqu-yudie' || w.id === 'feiyin-lingqi';
      const hasChange =
        pending.length > 0 ||
        (typeof w.promptSpec.hasRelevantChange === 'function' && Boolean(w.promptSpec.hasRelevantChange(bridge)));
      if ((defCfg.triggerMode === 'on_demand' || isDefaultIdleFiltered) && !hasChange && (!cleanTargetId || w.id !== cleanTargetId)) {
        continue;
      }
      let ctxStr = '';
      if (typeof w.promptSpec.buildContext === 'function') {
        try {
          ctxStr = String(w.promptSpec.buildContext(bridge) || '').trim();
        } catch {
          ctxStr = '';
        }
      }
      const pendingStr = formatWidgetPendingActions(pending);
      let legacyStr = '';
      if (defCfg.content.includes('{{widget_legacy_hint}}') && typeof w.sidecarSpec?.buildPromptHint === 'function') {
        try {
          legacyStr = String(w.sidecarSpec.buildPromptHint(bridge) || '').trim();
        } catch {
          legacyStr = '';
        }
      }
      hintText = defCfg.content
        .replace(/\{\{widget_id\}\}/g, w.id)
        .replace(/\{\{widget_title\}\}/g, w.title)
        .replace(/\{\{widget_pending\}\}/g, pendingStr || '（当前无待结算动作）')
        .replace(/\{\{widget_context\}\}/g, ctxStr)
        .replace(/\{\{widget_schema\}\}/g, defCfg.schemaHint || '')
        .replace(/\{\{widget_legacy_hint\}\}/g, legacyStr)
        .trim();
    } else if (typeof w.sidecarSpec?.buildPromptHint === 'function') {
      try {
        hintText = String(w.sidecarSpec.buildPromptHint(bridge) || '').trim();
      } catch (err) {
        if (typeof hostDeps?.notify === 'function') {
          hostDeps.notify('warning', `组件「${w.title}」生成天机律令失败：${err?.message || '异常'}`);
        }
      }
    }

    if (!hintText && pending.length === 0) continue;

    const lines = [`- [${w.id}] ${w.title}（回传键 l2Widgets["${w.id}"]）：`];
    if (hintText) lines.push(`  规则：${hintText}`);
    if (pending.length > 0) {
      const compactPending = formatWidgetPendingActions(pending);
      if (!hintText.includes(compactPending)) {
        lines.push(`  待结算动作缓冲：${compactPending}`);
      }
    }
    hintBlocks.push(lines.join('\n'));
  }

  if (hintBlocks.length === 0) return '';

  return [
    '【魔眼二级扩展组件单通道协议（l2Widgets）】',
    '若本轮剧情涉及以下已激活子系统或待结算动作，请在 `</UpdateVariable>` 闭合之后的同一个 `<MysticEyeData>{...}</MysticEyeData>` JSON 根对象下追加 `"l2Widgets": { "<组件id>": { ... } }` 字段回传结算数据（严禁将 `l2Widgets`、`daoqu-yudie`（道躯玉牒）或 `在场` 写入 `<UpdateVariable>` / `<json_patch>` 的 JSON Patch 数组中，也严禁将组件 ID 写入 `"在场"` 人物表或用顶层数组 `[...]` 包裹）：',
    ...hintBlocks,
  ].join('\n');
}

/**
 * Idempotently dispatches `sidecarSpec.onIngestSidecar(payload, meta, bridge)` keyed by
 * `(chatId, messageId, swipeId, widgetId)` (or `...::requestId` for immediate/manual runs)
 * so repeated passive refreshes never double-ingest while multiple immediate actions on the
 * same floor each settle cleanly.
 *
 * When `isReprocess` is `true` (triggered by "重新处理本层变量"):
 *  - Overwrite-style widgets are allowed to re-ingest with `meta.isReprocess = true` so their
 *    state stays aligned with the reprocessed floor.
 *  - Append-only widgets (such as `xiuzhen-chat-group` or `sidecarSpec.appendOnly === true`)
 *    whose `(chatId, messageId, swipeId)` was already ingested with the same payload fingerprint
 *    are blocked at the registry layer so re-processing NEVER duplicates chat bubbles or red packets.
 *
 * @param {{ parsedSidecar?: any, meta?: any, statData?: any, hostDeps?: any, debugForceUnlock?: boolean, isReprocess?: boolean }} [params]
 */
export function dispatchL2WidgetsSidecarIngest(params = {}) {
  const {
    parsedSidecar,
    meta = {},
    statData,
    hostDeps = {},
    debugForceUnlock = false,
  } = params || {};
  if (!parsedSidecar || typeof parsedSidecar !== 'object') {
    return { dispatchedIds: [], skippedDuplicateIds: [], pendingAsyncIds: [], rejectedIds: [] };
  }
  const isReprocess = Boolean(params?.isReprocess || meta?.isReprocess);
  const chatId = String(meta.chatId ?? 'default');
  const messageId = meta.messageId !== undefined && meta.messageId !== null ? String(meta.messageId) : 'latest';
  const swipeId = meta.swipeId !== undefined && meta.swipeId !== null ? String(meta.swipeId) : '0';
  const reqId =
    meta.requestId !== undefined && meta.requestId !== null && String(meta.requestId).trim()
      ? String(meta.requestId).trim()
      : '';

  const dispatchedIds = [];
  const skippedDuplicateIds = [];
  const pendingAsyncIds = [];
  const rejectedIds = [];

  // F04 (C5-04-history): Browsing an existing historic swipe MUST NOT mutate widget business state or consume queues.
  if (meta.source === 'message-swiped') {
    return { dispatchedIds, skippedDuplicateIds, pendingAsyncIds, rejectedIds };
  }

  if (!isReprocess && meta.source === 'message-received' && !reqId && hostDeps.getOutputMode?.() === 'main-chat') {
    const info = snapshotAccess(sourceStat(statData));
    const widget = getL2Widget('daoqu-yudie');
    if (isDaoqu(widget) && widget.enabled && info?.valid() && info.permission &&
        info.chatId === chatId && info.floor === messageId && info.swipe === swipeId &&
        !widgetRequestVersion(widget,chatId,info.sessionId,statData).actions) {
      const chat = resolveHostRecord(hostDeps,statData,info.sessionId)?.getStContext?.()?.chat;
      const reply = chat?.[messageId];
      if (reply && reply === chat.at(-1) && !reply.is_user && !reply.is_system) {
        rememberDaoquNarrative(chat,reply,info);
      }
    }
  }

  for (const w of listL2Widgets({ side: 'all' })) {
    if (w.enabled === false) continue;
    if (typeof w.sidecarSpec?.onIngestSidecar !== 'function') continue;
    if (meta.widgetId && meta.widgetId !== w.id) continue;

    // Strict bag priority (l2Widgets > userSystems > ext_panels); invalid higher bag NEVER falls back
    const picked = selectWidgetReplyPayload(parsedSidecar, w.id);
    if (!picked.found) continue;
    if (!picked.valid) {
      rejectedIds.push(w.id);
      warnOnce(`组件回包格式非法已拦截（${w.id}）`);
      continue;
    }

    const { allowed, pending, deps, access } = resolveDispatchAccess(w, statData, params);
    if (!allowed || listOnly(access)) continue;

    // Reject stale attempt if reqId belongs to a non-active attempt of this widget
    const attemptForReq = reqId ? getAttemptById(actionLedger, reqId) : null;
    const reqTargetsThisWidget = Boolean(attemptForReq && attemptForReq.widgetId === w.id);
    if (reqTargetsThisWidget && attemptForReq.status !== 'sending') {
      rejectedIds.push(w.id);
      continue;
    }

    let effectivePayload = picked.payload;
    let replyIds = null;
    let v2Accepted = null;
    let v2AttemptId = '';
    let scanReply;

    if (isDaoqu(w)) {
      if (picked.isV2) { rejectedIds.push(w.id); continue; }
      const sent = matchingReplyIds(w, pending, parsedSidecar, reqId, messageId, isReprocess, chatId);
      if (reqId && resolveHostRecord(deps,access.stat,access.context.sessionId) &&
          !sent.some(id => extraReplies.get(parsedSidecar)?.has(id))) continue;
      scanReply = filterDaoquReply(w,access,pending.filter(item => sent.includes(item.actionId)),effectivePayload);
      if (!scanReply) {
        if (sent.length) rejectedIds.push(w.id);
        continue;
      }
      effectivePayload = scanReply.payload;
      replyIds = [scanReply.item.actionId];
      if (savingScans.has(replyIds[0])) {
        skippedDuplicateIds.push(w.id);
        continue;
      }
    } else if (picked.isV2) {
      // F02: Require a live in-flight sending attempt matching reqId before invoking callback or settling!
      // NEVER accept unsent queued actions, missing requestId, unknown requestId, or act_ business ID!
      const activeRaw = listRawWidgetActions(w.id, chatId);
      const matchedByReq = reqId ? findMatchingAttemptForWidget(w.id, reqId, chatId) : null;
      let matchedAttempt = null;
      if (matchedByReq && matchedByReq.status === 'sending') {
        matchedAttempt = matchedByReq;
      } else if (!reqId && meta?.source === 'message-received') {
        matchedAttempt =
          Object.values(actionLedger.attemptsById || {}).find(
            (a) =>
              a &&
              a.widgetId === w.id &&
              a.chatId === chatId &&
              a.channel === 'main-chat' &&
              a.status === 'sending' &&
              a.injected !== false &&
              String(a.expectedReplyFloor) === String(messageId)
          ) || null;
      }
      if (!matchedAttempt) {
        rejectedIds.push(w.id);
        continue;
      }
      v2AttemptId = matchedAttempt.requestId;
      const attemptActionSet = new Set(matchedAttempt.actionIds || []);
      const expectedMap = new Map();
      for (const act of activeRaw) {
        if (act.status !== ACTION_STATUSES.SENDING) continue;
        if (act.activeRequestId !== v2AttemptId || !attemptActionSet.has(act.actionId)) continue;
        expectedMap.set(act.actionId, {
          actionId: act.actionId,
          kind: act.kind,
          targetRef: act.targetRef,
          activeRequestId: act.activeRequestId,
          allowedChoices: Array.isArray(act.record?.allowedChoices) ? act.record.allowedChoices : null,
        });
      }
      const v2Res = validateV2ReplyEnvelope(picked.payload, {
        expectedActions: expectedMap,
        currentTargetRef: access.context.targetRef || '',
        requestId: v2AttemptId,
      });
      if (!v2Res.ok) {
        rejectedIds.push(w.id);
        continue;
      }
      // Business-level receipt dedupe: drop any actionId already settled
      const freshAccepted = v2Res.accepted.filter((item) => !getReceiptByActionId(actionLedger, item.actionId));
      if (!freshAccepted.length) {
        if (v2Res.accepted.length > 0) skippedDuplicateIds.push(w.id);
        else rejectedIds.push(w.id);
        continue;
      }
      v2Accepted = freshAccepted;
      replyIds = freshAccepted.map((item) => item.actionId);
      effectivePayload = {
        v: 2,
        items: freshAccepted.map((item) => [item.actionId, item.kind, item.choiceId, item.summary]),
      };
    } else if (restrictedWidget(w.id)) {
      const applicable = pending.filter((item) => matchesActionTargets(access, effectivePayload, item));
      replyIds = matchingReplyIds(w, applicable, parsedSidecar, reqId, messageId, isReprocess, chatId);
      if (!replyIds.length) continue;
    } else {
      // F09: Match ONLY actions actually sent for this reply — NEVER sweep unsent queued items!
      replyIds = matchingReplyIds(w, pending, parsedSidecar, reqId, messageId, isReprocess, chatId);
      // Pre-callback ownership gate for non-restricted legacy widgets (L01, L02, R10, R11, M09, C01-C04)
      if (reqId && replyIds.length === 0) {
        // Explicit requestId did not match any live sending attempt -> reject BEFORE invoking onIngestSidecar!
        const hasPending = pending.length > 0;
        const isUnissuedOrStale = true;
        if (hasPending || isUnissuedOrStale) {
          // Only allow host-origin idle extra analysis if explicitly tagged on parsedSidecar via extraReplies
          const hasIdleAllow = extraReplies.get(parsedSidecar)?.has(`__idle__:${w.id}`);
          if (!hasIdleAllow) {
            rejectedIds.push(w.id);
            continue;
          }
        }
      } else if (!reqId && replyIds.length === 0) {
        // Passive / main-chat reply with no requestId: if widget has active sending/retryable/queued actions
        // that did not match this floor (e.g. M09 unexpected floor 3, or C01-C03 lazy-widget-hydrated replay), reject!
        const hasUnmatchedActive = pending.some(
          (a) =>
            a.status === ACTION_STATUSES.SENDING ||
            a.status === ACTION_STATUSES.RETRYABLE ||
            a.status === ACTION_STATUSES.SETTLING ||
            a.status === ACTION_STATUSES.NEEDS_REVIEW
        );
        if (hasUnmatchedActive || meta?.source === 'lazy-widget-hydrated') {
          if (hasUnmatchedActive) {
            rejectedIds.push(w.id);
            continue;
          }
        }
      }
    }

    const { side, targetRef } = access.context;
    const payloadFingerprint = stableSerializeSidecarPayload(effectivePayload);
    const consumedSidecarRecord = normalizeConsumedSidecarRecord({
      chatId,
      messageId,
      swipeId,
      side,
      targetRef,
      requestId: v2AttemptId || reqId || '',
      payloadFingerprint,
    });
    const idemKey = picked.isV2
      ? JSON.stringify([chatId, messageId, swipeId, w.id, side, targetRef, v2AttemptId || reqId || '', payloadFingerprint])
      : JSON.stringify([chatId, messageId, swipeId, w.id, side, targetRef, reqId || '']);
    const floorKey = JSON.stringify([chatId, messageId, swipeId, w.id, side, targetRef]);
    const prevFingerprint = ingestedSidecarPayloads.get(floorKey);
    const isAppendOnly = Boolean(
      APPEND_ONLY_SIDECAR_WIDGET_IDS.has(w.id) ||
        w.sidecarSpec?.appendOnly === true ||
        w.sidecarSpec?.dedupeOnReprocess === true
    );
    const livePersistedBucket = typeof deps?.getWidgetState === 'function' ? deps.getWidgetState(w.id) : null;
    const alreadyConsumedPersisted = hasPersistedConsumedSidecar(livePersistedBucket, consumedSidecarRecord);
    const legacyPassiveDuplicate =
      !reqId &&
      !v2AttemptId &&
      isAppendOnly &&
      isLegacyAlreadyIngestedOnFloor(livePersistedBucket, messageId, effectivePayload);

    if (alreadyConsumedPersisted || legacyPassiveDuplicate) {
      skippedDuplicateIds.push(w.id);
      continue;
    }

    if (!isReprocess) {
      if (
        ingestedSidecarKeys.has(idemKey) ||
        (isAppendOnly &&
          !reqId &&
          meta?.source === 'lazy-widget-hydrated' &&
          prevFingerprint !== undefined &&
          prevFingerprint === payloadFingerprint)
      ) {
        skippedDuplicateIds.push(w.id);
        continue;
      }
    } else if (
      isAppendOnly &&
      (ingestedSidecarKeys.has(idemKey) ||
        (prevFingerprint !== undefined && prevFingerprint === payloadFingerprint))
    ) {
      skippedDuplicateIds.push(w.id);
      continue;
    }

    if (scanReply) {
      const actionId = replyIds[0];
      const currentSlot = reqId && getReplyCommitSlot(reqId,w.id);
      const sessionId = sessionKeyOf(access.context.sessionId);
      const host = resolveHostRecord(deps,access.stat,sessionId);
      const ctx = host?.getStContext?.();
      const liveAct = getActionById(actionLedger,actionId);
      const scanBranchRes = resolveBranchWidgetState({ widgetId: w.id, hostDeps: deps, statData: access.stat });
      const scanBaseline = scanBranchRes.isolated
        ? {
            ...clonePlain(scanBranchRes.state || {}),
            ...(livePersistedBucket?.v2 ? { v2: clonePlain(livePersistedBucket.v2) } : {}),
            ...(livePersistedBucket?.floorSnapshots ? { floorSnapshots: clonePlain(livePersistedBucket.floorSnapshots) } : {}),
          }
        : livePersistedBucket || {};
      try {
        const scan = stageReports(w,scanReply.members,effectivePayload,scanBaseline,
          { ...meta,chatId,messageId,swipeId });
        if (!scan.changes.length) { rejectedIds.push(w.id); continue; }
        const msg = '道躯玉牒已拓印更新：' + scan.changes.map(row => row.name).join('、');
        // Only legacy, session-only stores can finish synchronously. A
        // registered persistence capability always requires confirmation.
        const sessionOnly = !host || (!ctx?.saveMetadata && !ctx?.saveMetadataDebounced &&
          !ctx?.getRequestHeaders && !host.getNativeChat?.() && !globalThis.location?.origin);
        if (!currentSlot && sessionOnly) {
          const merged = mergeReports(livePersistedBucket || {},scan,sameReport);
          const checked = merged && assertValidWidgetState(merged);
          if (!checked?.ok || !reportsMatch(deps.setWidgetState(w.id,() => checked.safe),scan,sameReport)) {
            rejectedIds.push(w.id);
            continue;
          }
          removeScopedPending(w,access,replyIds);
          continueDaoquQueue(w,access,deps,actionId,scan);
          notifyActionLedgerChanged('cleared',w.id,chatId);
          emitDirectHostNotify(deps,'info','玉牒仅在当前会话中更新，宿主未提供持久化保存。');
        } else {
          let requestId = liveAct?.activeRequestId;
          if (!requestId && liveAct?.status === ACTION_STATUSES.QUEUED &&
              reqId === actionId && extraReplies.get(parsedSidecar)?.has(actionId)) {
            // Older hosts call the immediate transport using the action ID.
            // Bind its verified return once, without issuing a second call.
            const legacy = beginWidgetAttempt({
              chatId, widgetId:w.id, actionIds:[actionId], channel:'immediate', hostStore:deps,
              originFloor:messageId, originSwipe:swipeId, expectedReplyFloor:messageId,
            });
            if (legacy.ok) requestId = legacy.attempt.requestId;
          }
          if (!requestId) { rejectedIds.push(w.id); continue; }
          const slot = currentSlot || {
            requestId, actionId, widgetId:w.id, chatId, sessionId,
            originFloor:messageId, originSwipe:swipeId, store:deps, statData:access.stat,
          };
          savingScans.add(actionId);
          const promise = executeAtomicReplyCommit({
            slot, widget:w, access, stagedState:{}, contentSpec:{scan}, consumedIds:replyIds,
            deferredNotifications:[{level:'success',msg}], idemKey, floorKey,
          }).finally(() => savingScans.delete(actionId));
          scanCommits.set(parsedSidecar,promise);
          if (currentSlot) attachReplyCommitPromise(reqId,w.id,promise);
          else promise.catch(err => emitDirectHostNotify(deps,'error','玉牒保存异常：' + err.message));
        }
        dispatchedIds.push(w.id);
      } catch (err) {
        rejectedIds.push(w.id);
        emitDirectHostNotify(deps,'error','玉牒报告处理失败：' + err.message);
      }
      continue;
    }

    const commitSlot = reqId && !picked.isV2 && !restrictedWidget(w.id) ? getReplyCommitSlot(reqId, w.id) : null;
    if (commitSlot) {
      const beforeRaw = typeof deps?.getWidgetState === 'function' ? deps.getWidgetState(w.id) : {};
      const rawMetaBefore = beforeRaw && typeof beforeRaw === 'object' && !Array.isArray(beforeRaw) ? beforeRaw : {};
      const commitBranchRes = isBranchManagedWidget(w.id)
        ? resolveBranchWidgetState({ widgetId: w.id, hostDeps: deps, statData: access.stat })
        : null;
      const beforeObj = commitBranchRes?.isolated
        ? {
            ...clonePlain(commitBranchRes.state || {}),
            ...(rawMetaBefore.v2 ? { v2: clonePlain(rawMetaBefore.v2) } : {}),
            ...(rawMetaBefore.floorSnapshots ? { floorSnapshots: clonePlain(rawMetaBefore.floorSnapshots) } : {}),
          }
        : rawMetaBefore;
      let stagedState = clonePlain(beforeObj);
      let stagedMutated = false;
      const deferredNotifications = [];
      let requestedClearIds = null;
      const rawBridge = createL2WidgetBridge(w, deps);
      const stagedBridge = {
        ...rawBridge,
        getWidgetState: () => clonePlain(stagedState),
        setWidgetState: (patchOrFn) => {
          const nextObj =
            typeof patchOrFn === 'function'
              ? patchOrFn(clonePlain(stagedState))
              : { ...clonePlain(stagedState), ...(patchOrFn && typeof patchOrFn === 'object' ? patchOrFn : {}) };
          if (nextObj && typeof nextObj === 'object' && !Array.isArray(nextObj)) {
            stagedState = clonePlain(nextObj);
            stagedMutated = true;
          }
          return clonePlain(stagedState);
        },
        clearPendingActions: (explicitIds = null) => {
          requestedClearIds = Array.isArray(explicitIds) && explicitIds.length > 0 ? explicitIds : replyIds;
        },
        notify: (level, msg) => {
          deferredNotifications.push({ level: String(level || 'info'), msg: String(msg || '') });
        },
      };
      try {
        const ingestMeta = isReprocess
          ? { chatId, messageId, swipeId, ...meta, sourceBag: picked.sourceBag, isReprocess: true }
          : { chatId, messageId, swipeId, ...meta, sourceBag: picked.sourceBag };
        const ingestResult = w.sidecarSpec.onIngestSidecar(
          clonePlain(effectivePayload),
          ingestMeta,
          stagedBridge
        );
        if (typeof ingestResult?.then === 'function') {
          Promise.resolve(ingestResult).catch(() => {
            warnOnce(`组件异步回填异常已隔离（${w.id}）`);
          });
          pendingAsyncIds.push(w.id);
          continue;
        }
        if (ingestResult && typeof ingestResult === 'object' && ingestResult.ok === false) {
          rejectedIds.push(w.id);
          continue;
        }
        const shouldKeepPending = Boolean(
          ingestResult && typeof ingestResult === 'object' && ingestResult.keepPending === true
        );
        const consumedIds = shouldKeepPending
          ? []
          : Array.isArray(ingestResult?.consumedActionIds) && ingestResult.consumedActionIds.length > 0
            ? ingestResult.consumedActionIds
            : Array.isArray(requestedClearIds) && requestedClearIds.length > 0
              ? requestedClearIds
              : replyIds;
        if (stagedMutated || consumedIds.length > 0) {
          const contentSpec = extractReplyContentSpec(beforeObj, stagedState);
          if (w.id === 'tianming-zaohua-tai') {
            const echo = stagedState.echoLogs?.find(e => e?.actionId === commitSlot.actionId);
            if (!echo?.reply) {
              rejectedIds.push(w.id);
              continue;
            }
            contentSpec.lingxiEcho = { actionId:echo.actionId, reply:echo.reply };
          }
          const commitPromise = executeAtomicReplyCommit({
            slot: commitSlot,
            widget: w,
            access,
            stagedState,
            contentSpec,
            consumedIds,
            deferredNotifications,
            idemKey,
            floorKey,
            payloadFingerprint,
            consumedSidecarRecord,
            maxAttempts: 2,
            isManualResave: false,
          });
          attachReplyCommitPromise(reqId, w.id, commitPromise);
          dispatchedIds.push(w.id);
        }
      } catch (err) {
        emitDirectHostNotify(deps, 'error', `组件「${w.title}」回填天机洞察异常：${err?.message || '未知错误'}`);
      }
      continue;
    }

    const rawBridge = createL2WidgetBridge(w, deps);
    // F09: Scoped clearPendingActions guard — legacy no-arg calls during ingest clear ONLY matched sent replyIds
    // and NEVER wipe unsent queued items!
    const bridge = {
      ...rawBridge,
      clearPendingActions: (explicitIds = null) => {
        if (explicitIds) {
          rawBridge.clearPendingActions(explicitIds);
          return;
        }
        if (Array.isArray(replyIds) && replyIds.length > 0) {
          rawBridge.clearPendingActions(replyIds);
        }
      },
    };

    try {
      const ingestMeta = isReprocess
        ? { chatId, messageId, swipeId, ...meta, sourceBag: picked.sourceBag, isReprocess: true }
        : { chatId, messageId, swipeId, ...meta, sourceBag: picked.sourceBag };
      if (w.id === 'tianming-zaohua-tai') {
        bridge.saveLingxiEcho = (state, actionId) => {
          const scope = rawBridge.getLingxiScope?.();
          if (!scope || scope.readonly || scope.review || String(scope.floor) !== String(messageId) ||
              String(access.context.swipe) !== String(swipeId)) return {};
          return rawBridge.setWidgetState(before => recordLingxiEcho(
            before, { ...before, ...state }, chatId, messageId, swipeId, actionId
          ));
        };
      }
      const ingestResult = w.sidecarSpec.onIngestSidecar(
        clonePlain(effectivePayload),
        ingestMeta,
        bridge
      );

      // Never treat a returned Promise as synchronous business success; isolate rejection!
      if (typeof ingestResult?.then === 'function') {
        Promise.resolve(ingestResult).catch(() => {
          warnOnce(`组件异步回填异常已隔离（${w.id}）`);
        });
        pendingAsyncIds.push(w.id);
        continue;
      }

      // F02: If synchronous callback explicitly rejects (`ok === false`), keep action recoverable and NEVER mint a receipt!
      if (ingestResult && typeof ingestResult === 'object' && ingestResult.ok === false) {
        if (v2AttemptId) {
          const failed = failAttempt(actionLedger, v2AttemptId, {
            reason: String(ingestResult.reason || '回填回调拒绝写入'),
          });
          if (failed.ok) {
            actionLedger = failed.state;
            syncDurableActionLedger(deps, chatId, w.id);
            notifyActionLedgerChanged('retryable', w.id, chatId);
          }
        }
        rejectedIds.push(w.id);
        continue;
      }

      // V07b: For v2 replies, require verified readback evidence BEFORE consuming or marking idemKey!
      if (v2Accepted) {
        const verifiedEvidence =
          ingestResult &&
          typeof ingestResult === 'object' &&
          ingestResult.readbackEvidence &&
          ingestResult.readbackEvidence.verified === true
            ? ingestResult.readbackEvidence
            : null;
        if (!verifiedEvidence) {
          rejectedIds.push(w.id);
          continue;
        }
      }

      ingestedSidecarKeys.add(idemKey);
      if (ingestedSidecarKeys.size > 400) {
        const first = ingestedSidecarKeys.values().next().value;
        if (first) ingestedSidecarKeys.delete(first);
      }
      ingestedSidecarPayloads.set(floorKey, payloadFingerprint);
      if (ingestedSidecarPayloads.size > 400) {
        const firstFloor = ingestedSidecarPayloads.keys().next().value;
        if (firstFloor) ingestedSidecarPayloads.delete(firstFloor);
      }

      const shouldKeepPending = Boolean(
        ingestResult && typeof ingestResult === 'object' && ingestResult.keepPending === true
      );
      const consumedIds =
        Array.isArray(ingestResult?.consumedActionIds) && ingestResult.consumedActionIds.length > 0
          ? ingestResult.consumedActionIds
          : v2Accepted
            ? v2Accepted.map((a) => a.actionId)
            : replyIds;

      if (!shouldKeepPending && Array.isArray(consumedIds) && consumedIds.length > 0) {
        if (v2Accepted) {
          const verifiedEvidence = ingestResult.readbackEvidence;
          for (const item of v2Accepted) {
            if (!consumedIds.includes(item.actionId)) continue;
            const liveAct = getActionById(actionLedger, item.actionId);
            if (!liveAct || liveAct.status !== ACTION_STATUSES.SENDING) continue;
            const effReqId = liveAct.activeRequestId;
            if (!effReqId || effReqId !== v2AttemptId) continue;

            const settling = markSettling(actionLedger, {
              chatId,
              widgetId: w.id,
              actionId: item.actionId,
              requestId: effReqId,
              payloadSummary: item.summary,
            });
            if (settling.ok) {
              actionLedger = settling.state;
              const done = confirmSettled(actionLedger, {
                chatId,
                widgetId: w.id,
                actionId: item.actionId,
                requestId: effReqId,
                floor: messageId,
                swipeId,
                summary: item.summary,
                readbackEvidence: verifiedEvidence,
              });
              if (done.ok) {
                actionLedger = done.state;
                receiptScopesByActionId.set(item.actionId, {
                  sessionId: sessionKeyOf(access.context.sessionId),
                  chatId,
                  widgetId: w.id,
                  side: access.context.side || 'user',
                  targetRef: access.context.targetRef || '',
                });
                syncDurableActionLedger(
                  deps,
                  chatId,
                  w.id,
                  sessionKeyOf(access.context.sessionId),
                  [item.actionId],
                  consumedSidecarRecord
                );
                notifyActionLedgerChanged('settled', w.id, chatId);
              }
            }
          }
        } else {
          removeScopedPending(w, access, consumedIds);
          syncDurableActionLedger(
            deps,
            chatId,
            w.id,
            sessionKeyOf(access.context.sessionId),
            consumedIds,
            consumedSidecarRecord
          );
          notifyActionLedgerChanged('cleared', w.id, chatId);
        }
      } else if (consumedSidecarRecord && !restrictedWidget(w.id) && !shouldKeepPending) {
        syncDurableActionLedger(
          deps,
          chatId,
          w.id,
          sessionKeyOf(access.context.sessionId),
          [],
          consumedSidecarRecord
        );
      }
      dispatchedIds.push(w.id);
    } catch (err) {
      bridge.notify('error', `组件「${w.title}」回填天机洞察异常：${err?.message || '未知错误'}`);
    }
  }

  // F08 (C3-02-missing): If a real assistant reply arrived on or past an expected main-chat reply floor
  // with NO matching payload for a sending widget, mark that attempt retryable instead of staying stuck in sending.
  const arrivedFloorNum = Number(messageId);
  if (
    !isReprocess &&
    Number.isInteger(arrivedFloorNum) &&
    (meta.source === 'message-received' || meta.source === 'extra-api-reply')
  ) {
    const dispatchedSet = new Set(dispatchedIds);
    const live = snapshotAccess(sourceStat(statData));
    for (const att of Object.values(actionLedger.attemptsById || {})) {
      if (!att || att.status !== 'sending') continue;
      if (att.chatId !== chatId || att.channel !== 'main-chat') continue;
      const scan = att.widgetId === 'daoqu-yudie';
      if (scan && (att.injected === false || meta.source !== 'message-received' || reqId ||
          !live?.valid() || live.chatId !== chatId || live.floor !== messageId || live.swipe !== swipeId ||
          !isWidgetAttemptLive(att.widgetId,att.requestId,chatId,live.sessionId))) continue;
      if (scan && live.awaitingScene) {
        const chat = resolveHostRecord(hostDeps,statData,live.sessionId)?.getStContext?.()?.chat;
        if (isEmptyAssistantReply(chat?.[messageId])) continue;
      }
      if (dispatchedSet.has(att.widgetId) || att.actionIds?.some(id => savingScans.has(id))) continue;
      const expFloor = Number(att.expectedReplyFloor);
      if (Number.isInteger(expFloor) && arrivedFloorNum >= expFloor) {
        if (att.actionIds?.every(id => actionScopesById.get(id)?.delta)) {
          failWidgetAttempt(att.requestId,{ reason:'本轮无玉牒增量' });
          continue;
        }
        const reason = !scan ? '预期楼层未收到对应组件回包，已转为可重试'
          : rejectedIds.includes(att.widgetId)
            ? '玉牒报告的对象或格式不符，原档案已保留。请在待办栏重试。'
            : '已把点名加入正文请求，但回复中没有可用的玉牒报告。请在待办栏重试。';
        const failed = failAttempt(actionLedger, att.requestId, { reason });
        if (failed.ok) {
          actionLedger = failed.state;
          syncDurableActionLedger(null, chatId, att.widgetId);
          notifyActionLedgerChanged('retryable', att.widgetId, chatId);
          if (scan) emitDirectHostNotify(hostDeps, 'warning', reason);
        }
      }
    }
  }

  return { dispatchedIds, skippedDuplicateIds, pendingAsyncIds, rejectedIds };
}

/**
 * Triggers `sidecarSpec.onRollbackFloor(meta, bridge)` on MESSAGE_SWIPED / MESSAGE_DELETED
 * and invalidates matching idempotency keys & payload fingerprints so re-rolled floors can be cleanly re-ingested.
 * @param {{ meta?: any, statData?: any, hostDeps?: any, debugForceUnlock?: boolean }} [params]
 */
export function dispatchL2WidgetsRollbackFloor(params = {}) {
  const {
    meta = {},
    statData,
    hostDeps = {},
    debugForceUnlock = false,
  } = params || {};
  if (['browse-history','view-history'].includes(meta.reason)) return { notifiedIds: [] };
  const chatId = String(meta.chatId ?? 'default');
  const liveStat = hostDeps.getStatData?.() ?? statData;
  if (!matchesChat(statData, { chatId: meta.chatId }) || !matchesChat(liveStat, { chatId: meta.chatId })) {
    return { notifiedIds: [] };
  }
  const targetMsgNum = Number(meta.messageId);
  const hasNum = Number.isFinite(targetMsgNum);

  const matchesRollbackFloor = (rawKey) => {
    let keyChatId = '';
    let keyMsgRaw = '';
    try {
      const parsedKey = JSON.parse(rawKey);
      if (Array.isArray(parsedKey)) {
        keyChatId = String(parsedKey[0] ?? '');
        keyMsgRaw = String(parsedKey[1] ?? '');
      }
    } catch (err) {
      console.warn('[L2WidgetRegistry] Legacy rollback key fallback:', err);
      const parts = String(rawKey).split('::');
      keyChatId = parts[0] || '';
      keyMsgRaw = parts[1] || '';
    }
    if (keyChatId !== chatId) return false;
    const keyMsgNum = Number(keyMsgRaw);
    return !hasNum || !Number.isFinite(keyMsgNum) || keyMsgNum >= targetMsgNum;
  };

  for (const key of Array.from(ingestedSidecarKeys)) {
    if (matchesRollbackFloor(key)) {
      ingestedSidecarKeys.delete(key);
    }
  }
  for (const key of Array.from(ingestedSidecarPayloads.keys())) {
    if (matchesRollbackFloor(key)) {
      ingestedSidecarPayloads.delete(key);
    }
  }

  // Invalidate in-flight attempts & pending actions on rolled-back floors/branches before callbacks
  const invRes = invalidateLedgerActions(
    actionLedger,
    (item) => {
      if (item.chatId !== chatId) return false;
      const itemFloor = Number(item.messageId);
      if (!hasNum) return true;
      if (item.widgetId === 'daoqu-yudie' && Number(actionScopesById.get(item.actionId)?.mainFloor) >= targetMsgNum) return true;
      return !Number.isFinite(itemFloor) || itemFloor >= targetMsgNum;
    },
    String(meta.reason || 'floor-rollback')
  );
  actionLedger = invRes.state;
  if (hasNum) {
    const prunedReceipts = pruneReceiptsFromFloor(actionLedger, {
      chatId,
      targetFloor: targetMsgNum,
    });
    actionLedger = prunedReceipts.state;
  }
  notifyActionLedgerChanged('rollback', '', chatId);

  const notifiedIds = [];
  for (const w of listL2Widgets({ side: 'all' })) {
    if (!matchesChat(statData, { chatId: meta.chatId })) continue;
    if (typeof w.sidecarSpec?.onRollbackFloor !== 'function') continue;
    const rollback = { active: true };
    const bridge = createL2WidgetBridge(w, { ...hostDeps, [rollbackKey]: rollback });
    try {
      w.sidecarSpec.onRollbackFloor({ chatId, ...meta }, bridge);
      notifiedIds.push(w.id);
    } catch (err) {
      bridge.notify('warning', '组件楼层回滚未完成');
    } finally {
      rollback.active = false;
    }
  }
  snapshotAccess(sourceStat(liveStat))?.invalidate?.();
  return { notifiedIds };
}

/**
 * Collects sandbox-fallback virtual characters from unlocked L2 widgets implementing `getVirtualCharacters(bridge)`.
 * Strictly deduplicates against all names already present in `statData.人物`, `statData.道侣`, and `statData.灵宠`
 * so real MVU roster entries NEVER produce duplicate cards.
 *
 * @param {{ statData?: any, hostDeps?: any, debugForceUnlock?: boolean }} [params]
 * @returns {Array<Record<string, any>>}
 */
export function collectL2VirtualCharacters(params = {}) {
  const { statData, hostDeps = {}, debugForceUnlock = false } = params || {};
  const existingNames = new Set();
  for (const branchKey of ['道侣', '灵宠', '人物']) {
    const rec = safeVal(statData?.[branchKey]);
    if (!rec || typeof rec !== 'object') continue;
    for (const key of Object.keys(rec)) {
      const clean = String(key || '').trim();
      if (clean && !clean.startsWith('$') && rec[key]) {
        existingNames.add(clean);
      }
    }
  }

  const out = [];
  for (const w of listL2Widgets({ side: 'all' })) {
    if (w.enabled === false) continue;
    if (typeof w.getVirtualCharacters !== 'function') continue;
    const { allowed, deps } = resolveDispatchAccess(w, statData, {
      ...params, side: 'user', hostDeps: hudReadDeps(statData, hostDeps),
    });
    if (!allowed) continue;
    const bridge = createHeadlessL2WidgetBridge(w, deps);
    try {
      const list = w.getVirtualCharacters(bridge);
      if (!Array.isArray(list)) continue;
      for (const rawChar of list) {
        if (!rawChar || typeof rawChar !== 'object') continue;
        const name = String(rawChar.name || '').trim();
        if (!name || existingNames.has(name)) continue;
        existingNames.add(name);
        out.push({ ...clonePlain(rawChar), _virtualWidgetId: w.id });
      }
    } catch (err) {
      console.warn(`[DaoyuanMysticEye][L2WidgetRegistry] getVirtualCharacters(${w.id}) failed:`, err);
    }
  }
  return out;
}

/**
 * Collects compact main-chat transient context snippets from unlocked L2 widgets implementing `buildMainChatContext(bridge)`.
 * Skips empty strings `""` and clamps each non-empty string strictly to its per-widget or global budget (`<= 320` chars).
 *
 * @param {{ statData?: any, hostDeps?: any, debugForceUnlock?: boolean, maxChars?: number }} [params]
 * @returns {Array<{ widgetId: string, title: string, content: string }>}
 */
export function collectL2MainChatContexts(params = {}) {
  const { statData, hostDeps = {}, debugForceUnlock = false, maxChars = 260 } = params || {};
  const defaultLimit = Math.max(1, Math.min(320, Math.floor(Number(maxChars) || 260)));
  const out = [];
  for (const w of listL2Widgets({ side: 'all' })) {
    if (w.enabled === false) continue;
    if (typeof w.buildMainChatContext !== 'function') continue;
    const { allowed, access, deps } = resolveDispatchAccess(w, statData, params);
    if (!allowed || listOnly(access)) continue;
    const bridge = createHeadlessL2WidgetBridge(w, deps);
    try {
      const rawText = String(w.buildMainChatContext(bridge) || '').trim();
      if (!rawText) continue;
      const widgetLimit =
        Number.isFinite(Number(w.mainChatContextMaxChars)) && Number(w.mainChatContextMaxChars) > 0
          ? Math.min(320, Math.floor(Number(w.mainChatContextMaxChars)))
          : defaultLimit;
      const clamped = rawText.length > widgetLimit ? rawText.slice(0, widgetLimit) : rawText;
      out.push({
        widgetId: w.id,
        title: w.title,
        content: clamped,
      });
    } catch (err) {
      console.warn(`[DaoyuanMysticEye][L2WidgetRegistry] buildMainChatContext(${w.id}) failed:`, err);
    }
  }
  return out;
}

/**
 * Invokes `sidecarSpec.onReconcileStatData(meta, bridge)` across all unlocked L2 widgets
 * after MVU variable reprocess or external `VARIABLE_UPDATE_ENDED`.
 *
 * @param {{ meta?: any, statData?: any, hostDeps?: any, debugForceUnlock?: boolean }} [params]
 * @returns {Promise<{ reconciledIds: string[] }>}
 */
export async function dispatchL2WidgetsReconcileStatData(params = {}) {
  const { meta = {}, statData, hostDeps = {}, debugForceUnlock = false } = params || {};
  const reconciledIds = [];
  for (const w of listL2Widgets({ side: 'all' })) {
    if (w.enabled === false) continue;
    if (typeof w.sidecarSpec?.onReconcileStatData !== 'function') continue;
    const { allowed, access, deps } = resolveDispatchAccess(w, statData, params);
    if (!allowed || listOnly(access)) continue;
    const bridge = createL2WidgetBridge(w, deps);
    try {
      await w.sidecarSpec.onReconcileStatData(meta || {}, bridge);
      reconciledIds.push(w.id);
    } catch (err) {
      console.warn(`[DaoyuanMysticEye][L2WidgetRegistry] onReconcileStatData(${w.id}) failed:`, err);
    }
  }
  return { reconciledIds };
}
