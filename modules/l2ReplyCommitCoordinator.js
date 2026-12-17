/**
 * Stage 1C External Reply Commit & Cross-Bridge Coordination (`l2ReplyCommitCoordinator.js`).
 *
 * Pure browser-native ES Module (zero external deps, zero core-file budget impact).
 * Responsibilities:
 *  1. Cross-bridge shared optimistic W02 bubble tracking & single-operation false-success suppression
 *     so HUD bridge replacement (`widget.update(root, newBridge)`) can never leak a stale bubble
 *     or a false success toast after pre-transport rejection or post-transport unconfirmed save.
 *  2. Pre-transport reply-commit slot binding across BOTH channels (silent & Extra API) and BOTH
 *     entry points (initial immediate enqueue & immediate retry), guaranteeing that transport
 *     completion waits for atomic state+ledger commit & independent server disk readback.
 *  3. In-session-only trusted original reply cache for idempotent manual re-save (NEVER stored in
 *     persisted `v2.actionLedger` so after reload without trusted cached payload only manual review
 *     is allowed and regeneration is strictly forbidden).
 */

const OPTIMISTIC_TTL_MS = 20_000;
const SUPPRESSION_TTL_MS = 6_000;
const COMMIT_SLOT_TTL_MS = 90_000;
const MAX_UNCONFIRMED_CACHE = 32;

const sharedOptimisticByScope = new Map();
const sharedSuppressionByScope = new Map();
const sharedSuppressionByWidget = new Map();
const replyCommitSlotsByReqId = new Map();
const unconfirmedResultsByActionId = new Map();
let coordSeq = 0;

function cleanStr(v, fallback = '') {
  if (v === undefined || v === null) return fallback;
  const s = String(v).trim();
  return s || fallback;
}

export function buildBridgeScopeKey({
  hostPartition = '',
  chatId = 'default',
  swipeId = '0',
  widgetId = '',
} = {}) {
  return JSON.stringify([
    cleanStr(hostPartition),
    cleanStr(chatId, 'default'),
    cleanStr(swipeId, '0'),
    cleanStr(widgetId),
  ]);
}

function pruneMapByExpiry(map, now = Date.now()) {
  for (const [k, v] of map.entries()) {
    if (!v || (Number.isFinite(v.expiresAt) && v.expiresAt <= now)) {
      map.delete(k);
    }
  }
}

// ---------------------------------------------------------------------------
// 1. Cross-bridge shared W02 optimistic bubble tracking
// ---------------------------------------------------------------------------

export function recordSharedOptimisticMsg(scopeKey, { msgId = '', text = '' } = {}) {
  const cleanScope = cleanStr(scopeKey);
  const cleanMsgId = cleanStr(msgId);
  if (!cleanScope || !cleanMsgId) return null;
  const now = Date.now();
  pruneMapByExpiry(sharedOptimisticByScope, now);
  coordSeq += 1;
  const entry = {
    opToken: `opt_${now}_${coordSeq}`,
    msgId: cleanMsgId,
    text: String(text || ''),
    ts: now,
    expiresAt: now + OPTIMISTIC_TTL_MS,
  };
  sharedOptimisticByScope.set(cleanScope, entry);
  return entry;
}

export function peekSharedOptimisticMsg(scopeKey) {
  const cleanScope = cleanStr(scopeKey);
  if (!cleanScope) return null;
  const entry = sharedOptimisticByScope.get(cleanScope);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    sharedOptimisticByScope.delete(cleanScope);
    return null;
  }
  return entry;
}

export function consumeSharedOptimisticMsg(scopeKey) {
  const entry = peekSharedOptimisticMsg(scopeKey);
  if (entry) sharedOptimisticByScope.delete(cleanStr(scopeKey));
  return entry;
}

export function clearSharedOptimisticMsg(scopeKey) {
  const cleanScope = cleanStr(scopeKey);
  if (cleanScope) sharedOptimisticByScope.delete(cleanScope);
}

// ---------------------------------------------------------------------------
// 2. Cross-bridge shared false-success toast suppression (strictly 1-shot per op)
// ---------------------------------------------------------------------------

export function buildWidgetPartitionKey({ hostPartition = '', widgetId = '' } = {}) {
  return JSON.stringify([cleanStr(hostPartition), cleanStr(widgetId)]);
}

export function armCrossBridgeSuccessSuppression(
  scopeKey,
  { reason = '', messagePattern = null, count = 1, ttlMs = SUPPRESSION_TTL_MS, fallbackPartitionKey = '' } = {}
) {
  const cleanScope = cleanStr(scopeKey);
  const cleanFallback = cleanStr(fallbackPartitionKey);
  if (!cleanScope && !cleanFallback) return null;
  const now = Date.now();
  pruneMapByExpiry(sharedSuppressionByScope, now);
  pruneMapByExpiry(sharedSuppressionByWidget, now);
  coordSeq += 1;
  const entry = {
    token: `sup_${now}_${coordSeq}`,
    scopeKey: cleanScope,
    fallbackKey: cleanFallback,
    reason: cleanStr(reason),
    messagePattern: messagePattern instanceof RegExp ? messagePattern : null,
    remaining: Math.max(1, Math.floor(Number(count) || 1)),
    createdAt: now,
    expiresAt: now + Math.max(500, Number(ttlMs) || SUPPRESSION_TTL_MS),
  };
  if (cleanScope) sharedSuppressionByScope.set(cleanScope, entry);
  if (cleanFallback) sharedSuppressionByWidget.set(cleanFallback, entry);
  return entry;
}

export function consumeCrossBridgeSuccessSuppression(scopeKey, message = '', fallbackPartitionKey = '') {
  const cleanScope = cleanStr(scopeKey);
  const cleanFallback = cleanStr(fallbackPartitionKey);
  const entry =
    (cleanScope ? sharedSuppressionByScope.get(cleanScope) : null) ||
    (cleanFallback ? sharedSuppressionByWidget.get(cleanFallback) : null);
  if (!entry) return false;
  const deleteBoth = () => {
    if (entry.scopeKey && sharedSuppressionByScope.get(entry.scopeKey) === entry) {
      sharedSuppressionByScope.delete(entry.scopeKey);
    }
    if (entry.fallbackKey && sharedSuppressionByWidget.get(entry.fallbackKey) === entry) {
      sharedSuppressionByWidget.delete(entry.fallbackKey);
    }
  };
  if (entry.expiresAt <= Date.now() || entry.remaining <= 0) {
    deleteBoth();
    return false;
  }
  const text = String(message || '');
  if (entry.messagePattern && !entry.messagePattern.test(text)) {
    return false;
  }
  entry.remaining -= 1;
  if (entry.remaining <= 0) {
    deleteBoth();
  }
  return true;
}

export function clearCrossBridgeSuccessSuppression(scopeKey, fallbackPartitionKey = '') {
  const cleanScope = cleanStr(scopeKey);
  const cleanFallback = cleanStr(fallbackPartitionKey);
  if (cleanScope) {
    const entry = sharedSuppressionByScope.get(cleanScope);
    sharedSuppressionByScope.delete(cleanScope);
    if (entry?.fallbackKey && sharedSuppressionByWidget.get(entry.fallbackKey) === entry) {
      sharedSuppressionByWidget.delete(entry.fallbackKey);
    }
  }
  if (cleanFallback) {
    const entry = sharedSuppressionByWidget.get(cleanFallback);
    sharedSuppressionByWidget.delete(cleanFallback);
    if (entry?.scopeKey && sharedSuppressionByScope.get(entry.scopeKey) === entry) {
      sharedSuppressionByScope.delete(entry.scopeKey);
    }
  }
}

// ---------------------------------------------------------------------------
// 3. Pre-transport reply commit slot binding (Silent + Extra API, Initial + Retry)
// ---------------------------------------------------------------------------

function pruneCommitSlots(now = Date.now()) {
  for (const [reqId, slot] of replyCommitSlotsByReqId.entries()) {
    if (!slot || now - (slot.createdAt || 0) > COMMIT_SLOT_TTL_MS) {
      replyCommitSlotsByReqId.delete(reqId);
    }
  }
}

export function bindReplyCommitSlot({
  requestId = '',
  actionId = '',
  widgetId = '',
  chatId = 'default',
  sessionId = '',
  hostPartition = '',
  originFloor = 'latest',
  originSwipe = '0',
  store = null,
  statData = null,
} = {}) {
  const cleanReq = cleanStr(requestId);
  const cleanWid = cleanStr(widgetId);
  if (!cleanReq || !cleanWid) return null;
  pruneCommitSlots();
  const slot = {
    requestId: cleanReq,
    actionId: cleanStr(actionId),
    widgetId: cleanWid,
    chatId: cleanStr(chatId, 'default'),
    sessionId: cleanStr(sessionId),
    hostPartition: cleanStr(hostPartition),
    originFloor: cleanStr(originFloor, 'latest'),
    originSwipe: cleanStr(originSwipe, '0'),
    store,
    statData,
    captured: false,
    commitPromise: null,
    createdAt: Date.now(),
  };
  replyCommitSlotsByReqId.set(cleanReq, slot);
  return slot;
}

export function getReplyCommitSlot(requestId, widgetId = '') {
  const cleanReq = cleanStr(requestId);
  if (!cleanReq) return null;
  const slot = replyCommitSlotsByReqId.get(cleanReq) || null;
  if (!slot) return null;
  if (widgetId && slot.widgetId !== cleanStr(widgetId)) return null;
  return slot;
}

export function attachReplyCommitPromise(requestId, widgetId, commitPromise) {
  const slot = getReplyCommitSlot(requestId, widgetId);
  if (!slot) return false;
  slot.captured = true;
  slot.commitPromise = Promise.resolve(commitPromise);
  return true;
}

export function releaseReplyCommitSlot(requestId) {
  const cleanReq = cleanStr(requestId);
  if (cleanReq) replyCommitSlotsByReqId.delete(cleanReq);
}

export async function waitForReplyCommitSlot(requestId, widgetId, { timeoutMs = 15_000 } = {}) {
  const cleanReq = cleanStr(requestId);
  const slot = getReplyCommitSlot(cleanReq, widgetId);
  if (!slot) {
    return { ok: false, unconfirmed: true, missingSlot: true, reason: '缺少结果提交承诺槽，请核对' };
  }
  try {
    if (!slot.captured || !slot.commitPromise) {
      return {
        ok: false,
        unconfirmed: true,
        unmatched: true,
        reason: '模型已返回但未捕获可确认的匹配结果提交，请核对',
      };
    }
    let timer = null;
    try {
      const outcome = await Promise.race([
        slot.commitPromise,
        new Promise((resolve) => {
          timer = setTimeout(() => {
            resolve({
              ok: false,
              unconfirmed: true,
              timedOut: true,
              reason: '等待回包落盘确认超时，请核对',
            });
          }, Math.max(500, Number(timeoutMs) || 15_000));
          if (typeof timer?.unref === 'function') timer.unref();
        }),
      ]);
      return outcome && typeof outcome === 'object'
        ? outcome
        : { ok: false, unconfirmed: true, reason: '回包提交返回无效结果，请核对' };
    } finally {
      if (timer) clearTimeout(timer);
    }
  } finally {
    replyCommitSlotsByReqId.delete(cleanReq);
  }
}

// ---------------------------------------------------------------------------
// 4. In-session-only trusted original reply cache (for idempotent manual re-save)
// ---------------------------------------------------------------------------

export function storeUnconfirmedReplySnapshot(actionId, snapshot) {
  const cleanAid = cleanStr(actionId);
  if (!cleanAid || !snapshot || typeof snapshot !== 'object') return false;
  unconfirmedResultsByActionId.delete(cleanAid);
  unconfirmedResultsByActionId.set(cleanAid, {
    ...snapshot,
    actionId: cleanAid,
    cachedAt: Date.now(),
  });
  while (unconfirmedResultsByActionId.size > MAX_UNCONFIRMED_CACHE) {
    const oldest = unconfirmedResultsByActionId.keys().next().value;
    if (oldest) unconfirmedResultsByActionId.delete(oldest);
    else break;
  }
  return true;
}

export function getUnconfirmedReplySnapshot(actionId, expectedScope = null) {
  const cleanAid = cleanStr(actionId);
  if (!cleanAid) return null;
  const entry = unconfirmedResultsByActionId.get(cleanAid) || null;
  if (!entry) return null;
  if (expectedScope && typeof expectedScope === 'object') {
    if (expectedScope.widgetId && entry.widgetId !== cleanStr(expectedScope.widgetId)) return null;
    if (expectedScope.chatId && entry.chatId !== cleanStr(expectedScope.chatId, 'default')) return null;
    if (expectedScope.hostPartition && entry.hostPartition && entry.hostPartition !== cleanStr(expectedScope.hostPartition)) {
      return null;
    }
    if (expectedScope.sessionId && entry.sessionId && entry.sessionId !== cleanStr(expectedScope.sessionId)) {
      return null;
    }
    if (expectedScope.swipeId !== undefined && expectedScope.swipeId !== '' && entry.originSwipe !== '' &&
        String(entry.originSwipe) !== String(expectedScope.swipeId)) {
      return null;
    }
  }
  return entry;
}

export function hasResavableUnconfirmedResult(actionId, expectedScope = null) {
  const snap = getUnconfirmedReplySnapshot(actionId, expectedScope);
  return Boolean(snap && snap.stagedState && typeof snap.stagedState === 'object');
}

export function clearUnconfirmedReplySnapshot(actionId) {
  const cleanAid = cleanStr(actionId);
  if (cleanAid) unconfirmedResultsByActionId.delete(cleanAid);
}

export function clearAllReplyCommitCoordinatorState() {
  sharedOptimisticByScope.clear();
  sharedSuppressionByScope.clear();
  sharedSuppressionByWidget.clear();
  replyCommitSlotsByReqId.clear();
  unconfirmedResultsByActionId.clear();
}
