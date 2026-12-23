/**
 * Pure state machine & host action ledger for Daoyuan Mystic Eye L2 widgets (Stage 1C).
 *
 * Separates business intent (`actionId`) from transport attempt (`requestId`), enforces
 * per-(chatId, widgetId) queue isolation with a strict 20-item cap, tracks drafts purely
 * in memory, prevents late/revoked/replayed attempts from settling, and isolates uncertain
 * writes in `needs_review` instead of auto-retrying or silently dropping them.
 */

import { restrictedWidget } from './l2WidgetAccess.js';

export const MAX_ACTIONS_PER_QUEUE = 20;
export const MAX_RECEIPTS_PER_QUEUE = 120;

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

export const ACTIVE_QUEUE_STATUSES = new Set([
  ACTION_STATUSES.QUEUED,
  ACTION_STATUSES.SENDING,
  ACTION_STATUSES.RETRYABLE,
  ACTION_STATUSES.SETTLING,
  ACTION_STATUSES.NEEDS_REVIEW,
]);

export const SENDABLE_STATUSES = new Set([
  ACTION_STATUSES.QUEUED,
  ACTION_STATUSES.RETRYABLE,
]);

export const TERMINAL_STATUSES = new Set([
  ACTION_STATUSES.SETTLED,
  ACTION_STATUSES.INVALIDATED,
]);

function cloneSafe(value) {
  if (value === null || value === undefined || typeof value !== 'object') return value;
  return JSON.parse(JSON.stringify(value));
}

function stableJson(value) {
  if (value === null || value === undefined) return 'null';
  if (typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableJson(value[k])}`).join(',')}}`;
}

function cleanStr(val, fallback = '') {
  if (val === undefined || val === null) return fallback;
  return String(val).trim();
}

export function queueKey(chatId, widgetId) {
  return JSON.stringify([cleanStr(chatId, 'default'), cleanStr(widgetId)]);
}

export function draftKey(chatId, widgetId, side = 'user', targetRef = '', scopeKey = '') {
  const cleanScope = cleanStr(scopeKey);
  return cleanScope
    ? JSON.stringify([cleanStr(chatId, 'default'), cleanStr(widgetId), cleanStr(side, 'user'), cleanStr(targetRef), cleanScope])
    : JSON.stringify([cleanStr(chatId, 'default'), cleanStr(widgetId), cleanStr(side, 'user'), cleanStr(targetRef)]);
}

export function canonicalIntentKey(spec = {}) {
  const sourceIds = Array.isArray(spec.sourceIds)
    ? [...new Set(spec.sourceIds.map((s) => cleanStr(s)).filter(Boolean))].sort()
    : [];
  const input = spec.input !== undefined ? spec.input : spec.payload ?? null;
  return stableJson({
    chatId: cleanStr(spec.chatId, 'default'),
    widgetId: cleanStr(spec.widgetId),
    targetRef: cleanStr(spec.targetRef),
    feature: cleanStr(spec.feature),
    kind: cleanStr(spec.kind),
    sourceIds,
    input,
  });
}

export function createLedgerState() {
  return {
    queues: {},
    drafts: {},
    actionsById: {},
    attemptsById: {},
    receiptsByActionId: {},
    receiptOrder: {},
    seq: {
      action: 0,
      request: 0,
      revision: 0,
    },
  };
}

function cloneQueueEntry(action) {
  return cloneSafe(action);
}

function withActionUpdated(state, action, patch) {
  const nextRev = state.seq.revision + 1;
  const updated = {
    ...action,
    ...patch,
    revision: nextRev,
    updatedAt: Date.now(),
  };
  const qk = queueKey(updated.chatId, updated.widgetId);
  const prevIds = Array.isArray(state.queues[qk]) ? state.queues[qk] : [];
  const keepInQueue = ACTIVE_QUEUE_STATUSES.has(updated.status);
  let nextIds;
  if (keepInQueue) {
    nextIds = prevIds.includes(updated.actionId) ? prevIds : [...prevIds, updated.actionId];
  } else {
    nextIds = prevIds.filter((id) => id !== updated.actionId);
  }
  const nextQueues = { ...state.queues };
  if (nextIds.length > 0) nextQueues[qk] = nextIds;
  else delete nextQueues[qk];

  return {
    state: {
      ...state,
      queues: nextQueues,
      actionsById: {
        ...state.actionsById,
        [updated.actionId]: updated,
      },
      seq: {
        ...state.seq,
        revision: nextRev,
      },
    },
    action: updated,
  };
}

// ---------------------------------------------------------------------------
// Drafts (strictly transient in-memory; never persisted or dispatched)
// ---------------------------------------------------------------------------

export function setDraft(state, spec = {}) {
  const chatId = cleanStr(spec.chatId, 'default');
  const widgetId = cleanStr(spec.widgetId);
  if (!widgetId) return { ok: false, state, reason: '缺少组件标识' };
  const side = cleanStr(spec.side, 'user');
  const targetRef = cleanStr(spec.targetRef);
  const scopeKey = cleanStr(spec.scopeKey);
  const dk = draftKey(chatId, widgetId, side, targetRef, scopeKey);
  const now = Date.now();
  const draft = {
    draftId: dk,
    status: ACTION_STATUSES.DRAFT,
    chatId,
    widgetId,
    side,
    targetRef,
    scopeKey,
    targetName: cleanStr(spec.targetName),
    feature: cleanStr(spec.feature),
    sourceIds: Array.isArray(spec.sourceIds) ? spec.sourceIds.map((s) => cleanStr(s)).filter(Boolean) : [],
    kind: cleanStr(spec.kind),
    input: spec.input !== undefined ? cloneSafe(spec.input) : null,
    preview: {
      conditions: Array.isArray(spec.preview?.conditions) ? spec.preview.conditions.map(String) : [],
      cost: spec.preview?.cost !== undefined ? String(spec.preview.cost) : '',
      scope: spec.preview?.scope !== undefined ? String(spec.preview.scope) : '',
      effects: Array.isArray(spec.preview?.effects) ? spec.preview.effects.map(String) : [],
    },
    updatedAt: now,
  };
  return {
    ok: true,
    draft: cloneSafe(draft),
    state: {
      ...state,
      drafts: {
        ...state.drafts,
        [dk]: draft,
      },
    },
  };
}

export function getDraft(state, { chatId = 'default', widgetId = '', side = 'user', targetRef = '', scopeKey = '' } = {}) {
  const dk = draftKey(chatId, widgetId, side, targetRef, scopeKey);
  const hit = state?.drafts?.[dk];
  return hit ? cloneSafe(hit) : null;
}

export function discardDraft(state, { chatId = 'default', widgetId = '', side = 'user', targetRef = '', scopeKey = '' } = {}) {
  const dk = draftKey(chatId, widgetId, side, targetRef, scopeKey);
  if (!state?.drafts || !Object.hasOwn(state.drafts, dk)) {
    return { ok: true, existed: false, state };
  }
  const nextDrafts = { ...state.drafts };
  delete nextDrafts[dk];
  return {
    ok: true,
    existed: true,
    state: {
      ...state,
      drafts: nextDrafts,
    },
  };
}

export function discardDraftsMatching(state, predicate) {
  if (!state?.drafts || typeof predicate !== 'function') return { state, discardedCount: 0 };
  let discardedCount = 0;
  const nextDrafts = {};
  for (const [k, draft] of Object.entries(state.drafts)) {
    if (predicate(draft)) {
      discardedCount += 1;
    } else {
      nextDrafts[k] = draft;
    }
  }
  if (!discardedCount) return { state, discardedCount: 0 };
  return {
    state: {
      ...state,
      drafts: nextDrafts,
    },
    discardedCount,
  };
}

// ---------------------------------------------------------------------------
// Queue & Action Lifecycle
// ---------------------------------------------------------------------------

export function getActiveQueue(state, chatId, widgetId) {
  const qk = queueKey(chatId, widgetId);
  const ids = state?.queues?.[qk] || [];
  return ids
    .map((id) => state.actionsById[id])
    .filter((a) => a && ACTIVE_QUEUE_STATUSES.has(a.status))
    .map(cloneQueueEntry);
}

export function getAllActiveActionsForWidget(state, widgetId, chatId = null) {
  const cleanWid = cleanStr(widgetId);
  if (!cleanWid || !state?.queues) return [];
  if (chatId !== null && chatId !== undefined) {
    return getActiveQueue(state, chatId, cleanWid);
  }
  const out = [];
  for (const [qk, ids] of Object.entries(state.queues)) {
    const parsed = JSON.parse(qk);
    if (parsed[1] !== cleanWid) continue;
    for (const id of ids) {
      const action = state.actionsById[id];
      if (action && ACTIVE_QUEUE_STATUSES.has(action.status)) {
        out.push(cloneQueueEntry(action));
      }
    }
  }
  return out;
}

export function getActionById(state, actionId) {
  const hit = state?.actionsById?.[cleanStr(actionId)];
  return hit ? cloneSafe(hit) : null;
}

export function getAttemptById(state, requestId) {
  const hit = state?.attemptsById?.[cleanStr(requestId)];
  return hit ? cloneSafe(hit) : null;
}

export function getReceiptByActionId(state, actionId) {
  const hit = state?.receiptsByActionId?.[cleanStr(actionId)];
  return hit ? cloneSafe(hit) : null;
}

export function listReceipts(state, chatId, widgetId) {
  const qk = queueKey(chatId, widgetId);
  const ids = state?.receiptOrder?.[qk] || [];
  return ids
    .map((id) => state.receiptsByActionId[id])
    .filter(Boolean)
    .map(cloneSafe);
}

export function enqueueLedgerAction(state, spec = {}) {
  const chatId = cleanStr(spec.chatId, 'default');
  const widgetId = cleanStr(spec.widgetId);
  if (!widgetId) return { ok: false, state, reason: '缺少组件标识' };

  const qk = queueKey(chatId, widgetId);
  const scopeKey = cleanStr(spec.scopeKey);
  const existingIds = Array.isArray(state.queues[qk]) ? state.queues[qk] : [];
  const activeCount = existingIds.filter((id) => {
    const a = state.actionsById[id];
    if (!a || !ACTIVE_QUEUE_STATUSES.has(a.status)) return false;
    if (scopeKey && a.scopeKey && a.scopeKey !== scopeKey) return false;
    return true;
  }).length;

  if (activeCount >= MAX_ACTIONS_PER_QUEUE) {
    return {
      ok: false,
      overflow: true,
      limit: MAX_ACTIONS_PER_QUEUE,
      count: activeCount,
      reason: '待办已满，请先处理已有操作',
      state,
    };
  }

  const nextActionSeq = state.seq.action + 1;
  const nextRevision = state.seq.revision + 1;
  const now = Date.now();
  const actionId = cleanStr(spec.actionId) || `act_${now}_${nextActionSeq.toString(36)}`;
  if (state.actionsById[actionId]) {
    return { ok: false, duplicateId: true, reason: '动作编号冲突', state };
  }

  const side = cleanStr(spec.side, 'user');
  const targetRef = cleanStr(spec.targetRef);
  const sourceIds = Array.isArray(spec.sourceIds)
    ? [...new Set(spec.sourceIds.map((s) => cleanStr(s)).filter(Boolean))]
    : [];
  const rawRecord = spec.record && typeof spec.record === 'object' ? cloneSafe(spec.record) : {};

  const action = {
    actionId,
    id: actionId,
    widgetId,
    chatId,
    scopeKey,
    messageId: cleanStr(spec.messageId, 'latest'),
    swipeId: cleanStr(spec.swipeId, '0'),
    side,
    targetRef,
    targetName: cleanStr(spec.targetName),
    feature: cleanStr(spec.feature || rawRecord.feature),
    sourceIds,
    kind: cleanStr(spec.kind || rawRecord.kind),
    input: spec.input !== undefined ? cloneSafe(spec.input) : rawRecord.input !== undefined ? cloneSafe(rawRecord.input) : null,
    status: ACTION_STATUSES.QUEUED,
    revision: nextRevision,
    createdAt: now,
    updatedAt: now,
    attemptIds: [],
    attemptCount: Number.isFinite(Number(spec.attemptCount)) ? Number(spec.attemptCount) : 0,
    hasExternalAttempt: Boolean(spec.hasExternalAttempt),
    allowedChannel: cleanStr(spec.allowedChannel),
    messageRefs: Array.isArray(spec.messageRefs) ? spec.messageRefs.map((m) => cleanStr(m)).filter(Boolean) : [],
    activeRequestId: '',
    lastError: '',
    externalWriteRisk: false,
    intentKey: cleanStr(spec.intentKey) || canonicalIntentKey({ ...spec, chatId, widgetId, targetRef, sourceIds }),
    record: {
      ...rawRecord,
      id: actionId,
      actionId,
      widgetId,
      timestamp: now,
    },
  };

  // Clear matching draft once confirmed into the queue
  const dk = draftKey(chatId, widgetId, side, targetRef, scopeKey);
  const nextDrafts = Object.hasOwn(state.drafts, dk) ? { ...state.drafts } : state.drafts;
  if (Object.hasOwn(nextDrafts, dk)) delete nextDrafts[dk];

  const nextState = {
    ...state,
    drafts: nextDrafts,
    queues: {
      ...state.queues,
      [qk]: [...existingIds, actionId],
    },
    actionsById: {
      ...state.actionsById,
      [actionId]: action,
    },
    seq: {
      ...state.seq,
      action: nextActionSeq,
      revision: nextRevision,
    },
  };

  return {
    ok: true,
    state: nextState,
    action: cloneSafe(action),
  };
}

export function cancelAction(state, { chatId = 'default', widgetId = '', actionId = '', reason = 'user-cancelled' } = {}) {
  const cleanId = cleanStr(actionId);
  const action = state?.actionsById?.[cleanId];
  if (!action) return { ok: false, state, reason: '未找到对应待办动作' };
  if (widgetId && action.widgetId !== cleanStr(widgetId)) {
    return { ok: false, state, reason: '动作不属于当前组件' };
  }
  if (chatId && action.chatId !== cleanStr(chatId, 'default')) {
    return { ok: false, state, reason: '动作不属于当前聊天' };
  }
  if (action.status === ACTION_STATUSES.SENDING || action.status === ACTION_STATUSES.SETTLING) {
    return { ok: false, inFlight: true, state, reason: '动作正在处理中，无法直接撤销' };
  }
  if (action.status === ACTION_STATUSES.NEEDS_REVIEW) {
    return { ok: false, needsReview: true, state, reason: '动作处于待核对状态，请先核对结果' };
  }
  if (TERMINAL_STATUSES.has(action.status)) {
    return { ok: false, terminal: true, state, reason: '动作已结束' };
  }
  const res = withActionUpdated(state, action, {
    status: ACTION_STATUSES.INVALIDATED,
    activeRequestId: '',
    lastError: cleanStr(reason, 'user-cancelled'),
  });
  return { ok: true, state: res.state, action: cloneSafe(res.action) };
}

export function beginAttempt(state, params = {}) {
  const chatId = cleanStr(params.chatId, 'default');
  const widgetId = cleanStr(params.widgetId);
  const rawIds = Array.isArray(params.actionIds) ? params.actionIds.map((id) => cleanStr(id)).filter(Boolean) : [];
  const uniqueIds = [...new Set(rawIds)];
  if (!widgetId || uniqueIds.length === 0) {
    return { ok: false, state, reason: '缺少待发送动作' };
  }

  const allowRetry = params.allowRetry === true;
  const actions = [];
  for (const id of uniqueIds) {
    const action = state.actionsById[id];
    if (!action || action.widgetId !== widgetId || action.chatId !== chatId) {
      return { ok: false, state, reason: `动作不可用：${id}` };
    }
    if (action.status === ACTION_STATUSES.SENDING || action.status === ACTION_STATUSES.SETTLING) {
      return { ok: false, alreadySending: true, actionId: id, state, reason: '该动作已在发送或结算中' };
    }
    if (action.status === ACTION_STATUSES.NEEDS_REVIEW) {
      return { ok: false, needsReview: true, actionId: id, state, reason: '该动作需先核对，禁止自动重发' };
    }
    if (TERMINAL_STATUSES.has(action.status)) {
      return { ok: false, terminal: true, actionId: id, state, reason: '该动作已结束或已失效' };
    }
    if (action.status === ACTION_STATUSES.RETRYABLE && !allowRetry) {
      return { ok: false, needsExplicitRetry: true, actionId: id, state, reason: '请通过明确重试发起下一次尝试' };
    }
    if (!SENDABLE_STATUSES.has(action.status)) {
      return { ok: false, state, reason: `动作状态不允许发送：${action.status}` };
    }
    actions.push(action);
  }

  const nextReqSeq = state.seq.request + 1;
  const now = Date.now();
  let requestId = cleanStr(params.requestId) || `req_${now}_${nextReqSeq.toString(36)}`;
  const networkRequestId = cleanStr(params.networkRequestId) || requestId;
  const existingAtt = state.attemptsById[requestId];
  if (existingAtt && (existingAtt.widgetId !== widgetId || existingAtt.chatId !== chatId)) {
    requestId = `${requestId}::${widgetId}`;
  }
  const channel = cleanStr(params.channel, 'main-chat');
  const attempt = {
    requestId,
    networkRequestId,
    actionIds: uniqueIds,
    widgetId,
    chatId,
    channel,
    injected: params.injected !== undefined ? Boolean(params.injected) : true,
    generation: Number.isFinite(Number(params.generation)) ? Number(params.generation) : 0,
    originFloor: cleanStr(params.originFloor, 'latest'),
    originSwipe: params.originSwipe !== undefined ? cleanStr(params.originSwipe, '0') : '',
    expectedReplyFloor: cleanStr(params.expectedReplyFloor),
    contextSnapshot: params.contextSnapshot ? cloneSafe(params.contextSnapshot) : null,
    status: 'sending',
    createdAt: now,
    endedAt: 0,
    reason: '',
  };

  let nextState = {
    ...state,
    attemptsById: {
      ...state.attemptsById,
      [requestId]: attempt,
    },
    seq: {
      ...state.seq,
      request: nextReqSeq,
    },
  };

  // Invalidate any earlier still-open attempts attached to these actions
  for (const action of actions) {
    if (action.activeRequestId && nextState.attemptsById[action.activeRequestId]) {
      const oldAtt = nextState.attemptsById[action.activeRequestId];
      if (oldAtt.status === 'sending') {
        nextState = {
          ...nextState,
          attemptsById: {
            ...nextState.attemptsById,
            [oldAtt.requestId]: { ...oldAtt, status: 'invalidated', endedAt: now, reason: 'superseded-by-retry' },
          },
        };
      }
    }
    const upd = withActionUpdated(nextState, action, {
      status: ACTION_STATUSES.SENDING,
      activeRequestId: requestId,
      attemptIds: [...(action.attemptIds || []), requestId],
      attemptCount: (Number(action.attemptCount) || 0) + 1,
      hasExternalAttempt: Boolean(action.hasExternalAttempt || channel !== 'local-settlement'),
      allowedChannel: channel || action.allowedChannel,
      lastError: '',
    });
    nextState = upd.state;
  }

  return {
    ok: true,
    state: nextState,
    attempt: cloneSafe(attempt),
  };
}

export function failAttempt(state, requestId, { reason = 'request-failed', aborted = false, externalWriteRisk = false } = {}) {
  const cleanReqId = cleanStr(requestId);
  const attempt = state?.attemptsById?.[cleanReqId];
  if (!attempt) return { ok: false, state, reason: '未找到对应请求尝试' };

  const now = Date.now();
  const nextAttempt = {
    ...attempt,
    status: aborted ? 'aborted' : 'failed',
    endedAt: now,
    reason: cleanStr(reason, aborted ? 'aborted' : 'request-failed'),
  };

  let nextState = {
    ...state,
    attemptsById: {
      ...state.attemptsById,
      [cleanReqId]: nextAttempt,
    },
  };

  const transitionedIds = [];
  for (const actionId of attempt.actionIds) {
    const action = nextState.actionsById[actionId];
    if (!action || action.activeRequestId !== cleanReqId) continue;
    if (TERMINAL_STATUSES.has(action.status)) continue;
    const risk = Boolean(externalWriteRisk || action.externalWriteRisk || action.status === ACTION_STATUSES.SETTLING);
    const upd = withActionUpdated(nextState, action, {
      status: risk ? ACTION_STATUSES.NEEDS_REVIEW : ACTION_STATUSES.RETRYABLE,
      activeRequestId: '',
      externalWriteRisk: risk,
      lastError: nextAttempt.reason,
    });
    nextState = upd.state;
    transitionedIds.push(actionId);
  }

  return {
    ok: true,
    state: nextState,
    attempt: cloneSafe(nextAttempt),
    transitionedIds,
  };
}

// An assistant turn arrived without this action ever entering its prompt.
// Do not fabricate a network attempt for a queued action. A retry staged
// for the next send already has an attempt, which must be retired first.
export function markMainChatSkipped(state, actionId, reason) {
  const action = state.actionsById[actionId];
  if (!action || action.allowedChannel !== 'main-chat' || action.externalWriteRisk) return state;
  if (action.status === ACTION_STATUSES.QUEUED && !action.hasExternalAttempt) {
    return withActionUpdated(state, action, {
      status: ACTION_STATUSES.RETRYABLE, lastError: reason,
    }).state;
  }
  const attempt = state.attemptsById[action.activeRequestId];
  if (action.status === ACTION_STATUSES.SENDING && attempt?.channel === 'main-chat' &&
      attempt.status === 'sending' && attempt.injected === false && attempt.actionIds.length === 1) {
    return failAttempt(state, attempt.requestId, { reason }).state;
  }
  return state;
}

export function retryLedgerAction(state, params = {}) {
  const cleanId = cleanStr(params.actionId);
  const action = state?.actionsById?.[cleanId];
  if (!action) return { ok: false, state, reason: '未找到对应动作' };
  if (action.status !== ACTION_STATUSES.RETRYABLE) {
    return {
      ok: false,
      state,
      status: action.status,
      reason:
        action.status === ACTION_STATUSES.NEEDS_REVIEW
          ? '动作处于待核对状态，禁止自动重试'
          : action.status === ACTION_STATUSES.INVALIDATED
            ? '动作已失效，不能复活重试'
            : action.status === ACTION_STATUSES.SETTLED
              ? '动作已结算，不可重复执行'
              : '动作当前状态不可重试',
    };
  }
  return beginAttempt(state, {
    ...params,
    chatId: params.chatId ?? action.chatId,
    widgetId: params.widgetId ?? action.widgetId,
    actionIds: [cleanId],
    allowRetry: true,
  });
}

export function markSettling(state, { chatId, widgetId, actionId, requestId, externalWriteRisk = false, payloadSummary = '' } = {}) {
  const cleanId = cleanStr(actionId);
  const cleanReqId = cleanStr(requestId);
  const action = state?.actionsById?.[cleanId];
  if (!action) return { ok: false, state, reason: '未知动作编号' };
  if (chatId && action.chatId !== cleanStr(chatId, 'default')) {
    return { ok: false, state, reason: '聊天上下文不匹配' };
  }
  if (widgetId && action.widgetId !== cleanStr(widgetId)) {
    return { ok: false, state, reason: '组件不匹配' };
  }
  if (state.receiptsByActionId[cleanId] || action.status === ACTION_STATUSES.SETTLED) {
    return { ok: false, duplicateReceipt: true, state, reason: '该动作已有结算回执' };
  }
  if (action.status === ACTION_STATUSES.INVALIDATED) {
    return { ok: false, invalidated: true, state, reason: '动作已失效，拒收迟到回包' };
  }
  if (action.status !== ACTION_STATUSES.SENDING) {
    return { ok: false, state, reason: `动作不在发送中（当前：${action.status}）` };
  }
  if (!cleanReqId || action.activeRequestId !== cleanReqId) {
    return { ok: false, staleAttempt: true, state, reason: '回包尝试号已过期或与当前尝试不符' };
  }
  const attempt = state.attemptsById[cleanReqId];
  if (!attempt || attempt.status !== 'sending' || !attempt.actionIds.includes(cleanId)) {
    return { ok: false, staleAttempt: true, state, reason: '尝试记录已失效' };
  }

  const upd = withActionUpdated(state, action, {
    status: ACTION_STATUSES.SETTLING,
    externalWriteRisk: Boolean(externalWriteRisk || action.externalWriteRisk),
    payloadSummary: cleanStr(payloadSummary),
  });
  return { ok: true, state: upd.state, action: cloneSafe(upd.action) };
}

export function revertPreDebitSettling(state, { actionId, restoreStatus = ACTION_STATUSES.SENDING } = {}) {
  const cleanId = cleanStr(actionId);
  const action = state?.actionsById?.[cleanId];
  if (!action || action.status !== ACTION_STATUSES.SETTLING) {
    return { ok: false, state };
  }
  const upd = withActionUpdated(state, action, {
    status: restoreStatus,
    externalWriteRisk: false,
  });
  return { ok: true, state: upd.state, action: cloneSafe(upd.action) };
}

export function confirmSettled(state, params = {}) {
  const cleanId = cleanStr(params.actionId);
  const cleanReqId = cleanStr(params.requestId);
  const action = state?.actionsById?.[cleanId];
  if (!action) return { ok: false, state, reason: '未知动作编号' };
  if (state.receiptsByActionId[cleanId] || action.status === ACTION_STATUSES.SETTLED) {
    return { ok: false, duplicateReceipt: true, receipt: cloneSafe(state.receiptsByActionId[cleanId]), state, reason: '该动作已结算' };
  }
  if (action.status !== ACTION_STATUSES.SETTLING) {
    return { ok: false, state, reason: `动作未进入待结算态（当前：${action.status}）` };
  }
  if (cleanReqId && action.activeRequestId && action.activeRequestId !== cleanReqId) {
    return { ok: false, staleAttempt: true, state, reason: '结算尝试号不匹配' };
  }
  const evidence = params.readbackEvidence;
  if (!evidence || evidence.verified !== true) {
    return { ok: false, missingReadback: true, state, reason: '缺少读回一致证据，不能确认结算' };
  }

  const now = Date.now();
  const receipt = {
    actionId: cleanId,
    requestId: cleanReqId || action.activeRequestId,
    widgetId: action.widgetId,
    chatId: action.chatId,
    floor: cleanStr(params.floor, action.messageId),
    swipeId: cleanStr(params.swipeId, action.swipeId),
    side: action.side,
    targetRef: action.targetRef,
    summary: cleanStr(params.summary),
    readbackEvidence: cloneSafe(evidence),
    stateRevision: params.stateRevision ?? action.revision + 1,
    settledAt: now,
  };

  const upd = withActionUpdated(state, action, {
    status: ACTION_STATUSES.SETTLED,
    activeRequestId: '',
    externalWriteRisk: false,
    lastError: '',
  });
  let nextState = upd.state;

  const qk = queueKey(action.chatId, action.widgetId);
  const prevReceiptIds = Array.isArray(nextState.receiptOrder[qk]) ? nextState.receiptOrder[qk] : [];
  const nextReceiptIds = [...prevReceiptIds, cleanId].slice(-MAX_RECEIPTS_PER_QUEUE);
  const nextReceiptsByActionId = {
    ...nextState.receiptsByActionId,
    [cleanId]: receipt,
  };

  // Mark attempt succeeded once all its actions have left sending/settling
  const attId = receipt.requestId;
  let nextAttempts = nextState.attemptsById;
  if (attId && nextAttempts[attId]) {
    const att = nextAttempts[attId];
    const stillOpen = att.actionIds.some((aid) => {
      const a = nextState.actionsById[aid];
      return a && a.activeRequestId === attId && (a.status === ACTION_STATUSES.SENDING || a.status === ACTION_STATUSES.SETTLING);
    });
    if (!stillOpen && att.status === 'sending') {
      nextAttempts = {
        ...nextAttempts,
        [attId]: { ...att, status: 'succeeded', endedAt: now },
      };
    }
  }

  nextState = {
    ...nextState,
    attemptsById: nextAttempts,
    receiptsByActionId: nextReceiptsByActionId,
    receiptOrder: {
      ...nextState.receiptOrder,
      [qk]: nextReceiptIds,
    },
  };

  return {
    ok: true,
    state: nextState,
    action: cloneSafe(upd.action),
    receipt: cloneSafe(receipt),
  };
}

export function markNeedsReview(state, { actionId, requestId = '', reason = 'uncertain-write', externalWriteRisk = true, evidence = null } = {}) {
  const cleanId = cleanStr(actionId);
  const action = state?.actionsById?.[cleanId];
  if (!action) return { ok: false, state, reason: '未知动作编号' };
  if (action.status === ACTION_STATUSES.SETTLED) {
    return { ok: false, state, reason: '动作已结算' };
  }
  const upd = withActionUpdated(state, action, {
    status: ACTION_STATUSES.NEEDS_REVIEW,
    activeRequestId: '',
    externalWriteRisk: Boolean(externalWriteRisk),
    lastError: cleanStr(reason, 'uncertain-write'),
    reviewEvidence: evidence ? cloneSafe(evidence) : null,
  });
  let nextState = upd.state;
  const attId = cleanStr(requestId || action.activeRequestId);
  if (attId && nextState.attemptsById[attId]?.status === 'sending') {
    nextState = {
      ...nextState,
      attemptsById: {
        ...nextState.attemptsById,
        [attId]: {
          ...nextState.attemptsById[attId],
          status: 'failed',
          endedAt: Date.now(),
          reason: cleanStr(reason, 'uncertain-write'),
        },
      },
    };
  }
  return { ok: true, state: nextState, action: cloneSafe(upd.action) };
}

export function resolveNeedsReview(state, { actionId, resolution = 'discard', summary = '', floor = '', swipeId = '', readbackEvidence = null, stateRevision = null } = {}) {
  const cleanId = cleanStr(actionId);
  const action = state?.actionsById?.[cleanId];
  if (!action || action.status !== ACTION_STATUSES.NEEDS_REVIEW) {
    return { ok: false, state, reason: '动作不在待核对状态' };
  }
  if (resolution === 'confirm_settled') {
    if (!readbackEvidence || readbackEvidence.verified !== true) {
      return { ok: false, missingReadback: true, state, reason: '核对确认需要读回证据' };
    }
    const settlingStep = withActionUpdated(state, action, {
      status: ACTION_STATUSES.SETTLING,
      activeRequestId: action.attemptIds?.at(-1) || '',
    });
    return confirmSettled(settlingStep.state, {
      actionId: cleanId,
      requestId: settlingStep.action.activeRequestId,
      floor: floor || action.messageId,
      swipeId: swipeId || action.swipeId,
      summary: summary || '已人工核对确认到账',
      readbackEvidence,
      stateRevision,
    });
  }
  const upd = withActionUpdated(state, action, {
    status: ACTION_STATUSES.INVALIDATED,
    activeRequestId: '',
    externalWriteRisk: false,
    lastError: cleanStr(summary, 'reviewed-discarded'),
  });
  return { ok: true, state: upd.state, action: cloneSafe(upd.action) };
}

export function invalidateLedgerActions(state, predicate, reason = 'context-invalidated') {
  if (typeof predicate !== 'function') {
    return { state, invalidatedIds: [], needsReviewIds: [], discardedDrafts: 0 };
  }
  let nextState = state;
  const invalidatedIds = [];
  const needsReviewIds = [];
  const now = Date.now();
  const cleanReason = cleanStr(reason, 'context-invalidated');

  for (const [qk, ids] of Object.entries(state.queues)) {
    void qk;
    for (const id of ids) {
      const action = nextState.actionsById[id];
      if (!action || !ACTIVE_QUEUE_STATUSES.has(action.status)) continue;
      if (!predicate(action)) continue;

      const attId = action.activeRequestId;
      if (attId && nextState.attemptsById[attId]?.status === 'sending') {
        const attObj = nextState.attemptsById[attId];
        const hasOtherSending = (attObj.actionIds || []).some((otherId) => {
          if (otherId === id) return false;
          const otherAct = nextState.actionsById[otherId];
          return otherAct && otherAct.status === ACTION_STATUSES.SENDING && !predicate(otherAct);
        });
        if (!hasOtherSending) {
          nextState = {
            ...nextState,
            attemptsById: {
              ...nextState.attemptsById,
              [attId]: {
                ...attObj,
                status: 'invalidated',
                endedAt: now,
                reason: cleanReason,
              },
            },
          };
        }
      }

      if (action.status === ACTION_STATUSES.SETTLING || action.status === ACTION_STATUSES.NEEDS_REVIEW || action.externalWriteRisk) {
        const upd = withActionUpdated(nextState, action, {
          status: ACTION_STATUSES.NEEDS_REVIEW,
          activeRequestId: '',
          externalWriteRisk: true,
          lastError: cleanReason,
        });
        nextState = upd.state;
        needsReviewIds.push(id);
      } else {
        const upd = withActionUpdated(nextState, action, {
          status: ACTION_STATUSES.INVALIDATED,
          activeRequestId: '',
          lastError: cleanReason,
        });
        nextState = upd.state;
        invalidatedIds.push(id);
      }
    }
  }

  const draftRes = discardDraftsMatching(nextState, predicate);
  nextState = draftRes.state;

  return {
    state: nextState,
    invalidatedIds,
    needsReviewIds,
    discardedDrafts: draftRes.discardedCount,
  };
}

// ---------------------------------------------------------------------------
// Minimal Persistence Projection (C2 boundary: zero drafts, prompts, replies, or consent)
// ---------------------------------------------------------------------------

export function serializePersistedLedger(state, chatId, widgetId) {
  const isRestricted = restrictedWidget(widgetId);
  const active = getActiveQueue(state, chatId, widgetId).map((a) => ({
    actionId: a.actionId,
    widgetId: a.widgetId,
    chatId: a.chatId,
    messageId: a.messageId,
    swipeId: a.swipeId,
    side: a.side,
    targetRef: isRestricted ? '' : a.targetRef,
    feature: a.feature,
    sourceIds: [...(a.sourceIds || [])],
    kind: a.kind,
    status: a.status,
    revision: a.revision,
    attemptCount: Number.isFinite(Number(a.attemptCount)) ? Number(a.attemptCount) : (Array.isArray(a.attemptIds) ? a.attemptIds.length : 0),
    hasExternalAttempt: Boolean(a.hasExternalAttempt || (Array.isArray(a.attemptIds) && a.attemptIds.length > 0)),
    allowedChannel: cleanStr(a.allowedChannel),
    ...(Array.isArray(a.messageRefs) && a.messageRefs.length > 0 ? { messageRefs: [...a.messageRefs] } : {}),
    externalWriteRisk: Boolean(
      a.externalWriteRisk || a.status === ACTION_STATUSES.SETTLING || a.status === ACTION_STATUSES.NEEDS_REVIEW
    ),
    lastError: a.lastError || '',
  }));

  const receipts = listReceipts(state, chatId, widgetId).map((r) => ({
    actionId: r.actionId,
    requestId: r.requestId,
    floor: r.floor,
    swipeId: r.swipeId,
    side: r.side,
    targetRef: isRestricted ? '' : r.targetRef,
    summary: isRestricted ? '' : r.summary,
    stateRevision: r.stateRevision,
    settledAt: r.settledAt,
  }));

  return {
    version: 2,
    chatId: cleanStr(chatId, 'default'),
    widgetId: cleanStr(widgetId),
    active,
    receipts,
  };
}

export function hydratePersistedLedger(state, persisted, { chatId, widgetId } = {}) {
  if (!persisted || typeof persisted !== 'object') return state;
  const cleanChat = cleanStr(chatId ?? persisted.chatId, 'default');
  const cleanWid = cleanStr(widgetId ?? persisted.widgetId);
  if (!cleanWid) return state;

  let nextState = state;
  const qk = queueKey(cleanChat, cleanWid);
  const restoredReceiptIds = [];
  const nextReceipts = { ...nextState.receiptsByActionId };
  for (const r of Array.isArray(persisted.receipts) ? persisted.receipts : []) {
    const aid = cleanStr(r?.actionId);
    if (!aid) continue;
    nextReceipts[aid] = {
      actionId: aid,
      requestId: cleanStr(r.requestId),
      widgetId: cleanWid,
      chatId: cleanChat,
      floor: cleanStr(r.floor),
      swipeId: cleanStr(r.swipeId, '0'),
      side: cleanStr(r.side, 'user'),
      targetRef: cleanStr(r.targetRef),
      summary: cleanStr(r.summary),
      readbackEvidence: { verified: true, restoredFromPersist: true },
      stateRevision: Number.isFinite(Number(r.stateRevision)) ? Number(r.stateRevision) : 0,
      settledAt: Number.isFinite(Number(r.settledAt)) ? Number(r.settledAt) : 0,
    };
    restoredReceiptIds.push(aid);
  }
  if (restoredReceiptIds.length > 0) {
    nextState = {
      ...nextState,
      receiptsByActionId: nextReceipts,
      receiptOrder: {
        ...nextState.receiptOrder,
        [qk]: restoredReceiptIds.slice(-MAX_RECEIPTS_PER_QUEUE),
      },
    };
  }

  for (const item of Array.isArray(persisted.active) ? persisted.active : []) {
    const aid = cleanStr(item?.actionId);
    if (!aid || nextState.actionsById[aid] || nextState.receiptsByActionId[aid]) continue;
    // Unconfirmed sending/settling items after restart MUST enter needs_review, never auto-resend.
    const needsReview =
      item.status === ACTION_STATUSES.SENDING ||
      item.status === ACTION_STATUSES.SETTLING ||
      item.status === ACTION_STATUSES.NEEDS_REVIEW ||
      item.externalWriteRisk === true;
    const restoredStatus = needsReview
      ? ACTION_STATUSES.NEEDS_REVIEW
      : item.status === ACTION_STATUSES.RETRYABLE
        ? ACTION_STATUSES.RETRYABLE
        : ACTION_STATUSES.QUEUED;
    const res = enqueueLedgerAction(nextState, {
      actionId: aid,
      chatId: cleanChat,
      widgetId: cleanWid,
      messageId: cleanStr(item.messageId, 'latest'),
      swipeId: cleanStr(item.swipeId, '0'),
      side: cleanStr(item.side, 'user'),
      targetRef: cleanStr(item.targetRef),
      feature: cleanStr(item.feature),
      sourceIds: Array.isArray(item.sourceIds) ? item.sourceIds : [],
      kind: cleanStr(item.kind),
      attemptCount: Number.isFinite(Number(item.attemptCount)) ? Number(item.attemptCount) : (needsReview || restoredStatus === ACTION_STATUSES.RETRYABLE ? 1 : 0),
      hasExternalAttempt: Boolean(item.hasExternalAttempt || needsReview || restoredStatus === ACTION_STATUSES.RETRYABLE),
      allowedChannel: cleanStr(item.allowedChannel),
      messageRefs: Array.isArray(item.messageRefs) ? item.messageRefs : [],
    });
    if (res.ok) {
      nextState = res.state;
      if (restoredStatus !== ACTION_STATUSES.QUEUED) {
        const upd = withActionUpdated(nextState, nextState.actionsById[aid], {
          status: restoredStatus,
          externalWriteRisk: needsReview,
          lastError: cleanStr(item.lastError || (needsReview ? '重启后需核对上次写入结果' : '')),
        });
        nextState = upd.state;
      }
    }
  }
  return nextState;
}

/**
 * Prunes in-memory receipts belonging to reverted floors (`floor >= targetFloor`)
 * for a given chat (and optional widgetId) so floor deletion keeps receipts in sync with MVU.
 */
export function pruneReceiptsFromFloor(state, { chatId = 'default', targetFloor, widgetId = '' } = {}) {
  const floorNum = Number(targetFloor);
  if (!Number.isInteger(floorNum) || floorNum < 0) return { state, removedIds: [] };
  const cleanChat = cleanStr(chatId, 'default');
  const cleanWid = cleanStr(widgetId);
  const removedIds = [];
  const nextReceipts = { ...state.receiptsByActionId };
  for (const [aid, r] of Object.entries(state.receiptsByActionId || {})) {
    if (!r) continue;
    if (cleanStr(r.chatId, 'default') !== cleanChat) continue;
    if (cleanWid && cleanStr(r.widgetId) !== cleanWid) continue;
    const rf = Number(r.floor);
    if (Number.isInteger(rf) && rf >= floorNum) {
      delete nextReceipts[aid];
      removedIds.push(aid);
    }
  }
  if (!removedIds.length) return { state, removedIds: [] };
  const removedSet = new Set(removedIds);
  const nextOrder = {};
  for (const [qk, list] of Object.entries(state.receiptOrder || {})) {
    const filtered = (Array.isArray(list) ? list : []).filter((id) => !removedSet.has(id));
    if (filtered.length > 0) nextOrder[qk] = filtered;
  }
  return {
    state: {
      ...state,
      receiptsByActionId: nextReceipts,
      receiptOrder: nextOrder,
    },
    removedIds,
  };
}
