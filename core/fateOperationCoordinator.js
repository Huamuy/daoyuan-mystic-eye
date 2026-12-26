/**
 * Cross-phase Fate Workbench operation identity anchoring, delayed metadata save
 * gating, and non-intrusive diagnostic save-trace recording (F07 & F08).
 *
 * Pure browser/Node native ES module — zero third-party dependencies.
 * NEVER overrides SillyTavern integrity protection or force-writes rejected chats.
 */

const MAX_SAVE_TRACE_ENTRIES = 64;
const saveTraceRing = [];
let fateOpSeq = 0;

function cleanStr(val, fallback = '') {
  if (val === undefined || val === null) return fallback;
  const s = String(val).trim();
  return s || fallback;
}

function readTargetChatFile(ctx) {
  if (!ctx || typeof ctx !== 'object') return '';
  if (Array.isArray(ctx.characters) && Number.isInteger(ctx.characterId)) {
    const ch = ctx.characters[ctx.characterId];
    if (ch?.chat) return cleanStr(ch.chat);
  }
  return cleanStr(ctx.chatId || ctx.groupId || '');
}

function readIntegrityToken(ctx) {
  if (!ctx || typeof ctx !== 'object') return '';
  return cleanStr(
    ctx.chatMetadata?.integrity ||
      ctx.chatMetadata?.chat_integrity ||
      ctx.chatIntegrity ||
      ''
  );
}

/**
 * Records a lightweight diagnostic entry for metadata save investigations (R35).
 * Purely observational — never modifies save flow or bypasses host integrity checks.
 */
export function recordSaveTrace(entry = {}) {
  const rec = {
    caller: cleanStr(entry.caller, 'unknown'),
    createChatId: cleanStr(entry.createChatId),
    execChatId: cleanStr(entry.execChatId),
    targetChatFile: cleanStr(entry.targetChatFile),
    integrityToken: cleanStr(entry.integrityToken),
    startedAt: Number.isFinite(Number(entry.startedAt)) ? Number(entry.startedAt) : Date.now(),
    finishedAt: Number.isFinite(Number(entry.finishedAt)) ? Number(entry.finishedAt) : null,
    chatSwitchedAt: Number.isFinite(Number(entry.chatSwitchedAt)) ? Number(entry.chatSwitchedAt) : null,
    status: cleanStr(entry.status, 'dispatched'),
    rejectReason: cleanStr(entry.rejectReason),
    diskResult: entry.diskResult !== undefined ? entry.diskResult : null,
  };
  saveTraceRing.push(rec);
  if (saveTraceRing.length > MAX_SAVE_TRACE_ENTRIES) {
    saveTraceRing.splice(0, saveTraceRing.length - MAX_SAVE_TRACE_ENTRIES);
  }
  return rec;
}

export function getSaveTraceEvents() {
  return saveTraceRing.map((item) => ({ ...item }));
}

export function clearSaveTraceEvents() {
  saveTraceRing.length = 0;
}

/**
 * Creates a per-host delayed/targeted metadata save gate (F08).
 * Re-verifies `chatId`, `chatMetadata` reference, host liveness, and `requestGeneration`
 * before dispatching any host metadata save call.
 */
export function createDelayedSaveGate({
  getStContext = () => null,
  getActiveChatId = (ctx) => cleanStr(ctx?.chatId || ctx?.characterId || 'default', 'default'),
  getHostId = () => '',
  isDestroyed = () => false,
} = {}) {
  let requestGeneration = 0;
  let lastChatSwitchAt = null;
  const pendingTimers = new Map();

  function cancelTimerKey(key, reason = 'cancelled_stale') {
    const entry = pendingTimers.get(key);
    if (!entry) return;
    pendingTimers.delete(key);
    if (entry.timerId !== null) {
      clearTimeout(entry.timerId);
    }
    recordSaveTrace({
      caller: entry.caller,
      createChatId: entry.createChatId,
      execChatId: cleanStr(getActiveChatId(getStContext?.())),
      targetChatFile: entry.targetChatFile,
      integrityToken: entry.integrityToken,
      startedAt: entry.createdAt,
      finishedAt: Date.now(),
      chatSwitchedAt: lastChatSwitchAt,
      status: reason,
      rejectReason: '聊天或宿主生命周期已变更，已取消过期延迟保存',
    });
  }

  function onChatChanged(prevChatId, nextChatId) {
    const prev = cleanStr(prevChatId);
    const next = cleanStr(nextChatId);
    if (!prev || prev === next) return;
    requestGeneration += 1;
    lastChatSwitchAt = Date.now();
    for (const [key, entry] of [...pendingTimers.entries()]) {
      if (entry.createChatId !== next) {
        cancelTimerKey(key, 'cancelled_stale');
      }
    }
  }

  function isTargetStillLive(snap) {
    if (isDestroyed()) {
      return { ok: false, reason: '宿主适配器已销毁' };
    }
    if (snap.requestGeneration !== requestGeneration) {
      return { ok: false, reason: '请求代数已变化（聊天已切换）' };
    }
    const liveCtx = getStContext?.();
    if (!liveCtx || typeof liveCtx !== 'object') {
      return { ok: false, reason: '宿主上下文已失效' };
    }
    const liveChatId = cleanStr(getActiveChatId(liveCtx));
    if (snap.createChatId && liveChatId && liveChatId !== snap.createChatId) {
      return { ok: false, reason: `目标聊天已切换（${snap.createChatId} -> ${liveChatId}）` };
    }
    if (snap.targetMetaRef && liveCtx.chatMetadata && liveCtx.chatMetadata !== snap.targetMetaRef) {
      return { ok: false, reason: 'chatMetadata 对象引用已变更' };
    }
    return { ok: true, liveCtx, liveChatId };
  }

  function dispatchNow(snap) {
    const check = isTargetStillLive(snap);
    if (!check.ok) {
      const trace = recordSaveTrace({
        caller: snap.caller,
        createChatId: snap.createChatId,
        execChatId: cleanStr(getActiveChatId(getStContext?.())),
        targetChatFile: snap.targetChatFile,
        integrityToken: snap.integrityToken,
        startedAt: snap.createdAt,
        finishedAt: Date.now(),
        chatSwitchedAt: lastChatSwitchAt,
        status: 'cancelled_stale',
        rejectReason: check.reason,
      });
      return { ok: false, status: 'stale', reason: check.reason, trace };
    }

    const { liveCtx, liveChatId } = check;
    const targetCtx = snap.ctxRef && snap.ctxRef.chatMetadata === snap.targetMetaRef ? snap.ctxRef : liveCtx;
    const trace = recordSaveTrace({
      caller: snap.caller,
      createChatId: snap.createChatId,
      execChatId: liveChatId,
      targetChatFile: snap.targetChatFile || readTargetChatFile(targetCtx),
      integrityToken: snap.integrityToken || readIntegrityToken(targetCtx),
      startedAt: Date.now(),
      chatSwitchedAt: lastChatSwitchAt,
      status: 'dispatched',
    });

    try {
      if (typeof targetCtx.saveMetadataDebounced === 'function') {
        targetCtx.saveMetadataDebounced();
        trace.finishedAt = Date.now();
        trace.status = 'dispatched_debounced';
        return { ok: true, status: 'dispatched_debounced', trace };
      }
      if (typeof targetCtx.saveMetadata === 'function') {
        const ret = targetCtx.saveMetadata();
        if (ret && typeof ret.then === 'function') {
          ret.then(
            (ack) => {
              trace.finishedAt = Date.now();
              trace.diskResult = ack === undefined ? 'indeterminate_ack' : ack;
              trace.status = ack === false ? 'rejected' : 'ok';
              if (ack === false) trace.rejectReason = 'saveMetadata returned false';
            },
            (err) => {
              trace.finishedAt = Date.now();
              trace.status = 'error';
              trace.rejectReason = cleanStr(err?.message, 'saveMetadata rejected');
            }
          );
          return { ok: true, status: 'dispatched_async', promise: ret, trace };
        }
        trace.finishedAt = Date.now();
        trace.diskResult = ret === undefined ? 'indeterminate_ack' : ret;
        trace.status = ret === false ? 'rejected' : 'ok';
        return { ok: ret !== false, status: ret === false ? 'failed' : 'ok', trace };
      }
      trace.finishedAt = Date.now();
      trace.status = 'memory_only';
      return { ok: true, status: 'memory_only', trace };
    } catch (err) {
      trace.finishedAt = Date.now();
      trace.status = 'error';
      trace.rejectReason = cleanStr(err?.message, 'metadata save threw');
      console.warn(`[fateOperationCoordinator] metadata save failed (${snap.caller}):`, err);
      return { ok: false, status: 'failed', reason: trace.rejectReason, trace };
    }
  }

  function scheduleMetadataSave(
    ctx,
    { caller = 'metadata', targetChatId = '', targetMetaRef = null, delayMs = 0 } = {}
  ) {
    const safeCtx = ctx && typeof ctx === 'object' ? ctx : getStContext?.();
    if (!safeCtx || typeof safeCtx !== 'object') {
      return { ok: false, status: 'blocked', reason: '宿主上下文不可用' };
    }
    const createChatId = cleanStr(targetChatId || getActiveChatId(safeCtx));
    const snap = {
      hostId: cleanStr(getHostId?.()),
      caller: cleanStr(caller, 'metadata'),
      createChatId,
      ctxRef: safeCtx,
      targetMetaRef: targetMetaRef || safeCtx.chatMetadata || null,
      targetChatFile: readTargetChatFile(safeCtx),
      integrityToken: readIntegrityToken(safeCtx),
      requestGeneration,
      createdAt: Date.now(),
      timerId: null,
    };

    const waitMs = Math.max(0, Number(delayMs) || 0);
    if (waitMs === 0) {
      return dispatchNow(snap);
    }

    const key = `${snap.caller}::${createChatId}`;
    if (pendingTimers.has(key)) {
      const prev = pendingTimers.get(key);
      if (prev.timerId !== null) clearTimeout(prev.timerId);
    }
    snap.timerId = setTimeout(() => {
      pendingTimers.delete(key);
      dispatchNow(snap);
    }, waitMs);
    pendingTimers.set(key, snap);
    return { ok: true, status: 'scheduled', key };
  }

  function getRequestGeneration() {
    return requestGeneration;
  }

  function destroy() {
    requestGeneration += 1;
    for (const key of [...pendingTimers.keys()]) {
      cancelTimerKey(key, 'cancelled_destroyed');
    }
  }

  return {
    onChatChanged,
    scheduleMetadataSave,
    getRequestGeneration,
    destroy,
  };
}

/**
 * Captures an immutable target identity for a Fate Workbench operation (F07):
 * breakthrough draw, regular strengthen, heart seal, or manual mirror retry.
 */
export function captureFateOperationTarget({
  hostId = '',
  ctx = null,
  chatId = '',
  pf = null,
  floorIdx = null,
  swipeId = null,
  requestGeneration = 0,
  opKind = 'fate-op',
  opId = '',
} = {}) {
  fateOpSeq += 1;
  const resolvedChatId = cleanStr(chatId || pf?.chatId || ctx?.chatId || ctx?.characterId || '');
  let resolvedFloor = Number.isInteger(floorIdx)
    ? floorIdx
    : Number.isInteger(pf?.floorIdx)
      ? pf.floorIdx
      : -1;
  if (resolvedFloor < 0 && Array.isArray(ctx?.chat) && ctx.chat.length > 0) {
    for (let i = ctx.chat.length - 1; i >= 0; i -= 1) {
      if (ctx.chat[i] && typeof ctx.chat[i] === 'object' && !ctx.chat[i].is_user && !ctx.chat[i].is_system) {
        resolvedFloor = i;
        break;
      }
    }
  }
  const msgRef =
    Array.isArray(ctx?.chat) && resolvedFloor >= 0 && resolvedFloor < ctx.chat.length
      ? ctx.chat[resolvedFloor]
      : null;
  const resolvedSwipe = Number.isInteger(swipeId)
    ? swipeId
    : Number.isInteger(msgRef?.swipe_id)
      ? msgRef.swipe_id
      : Number.isInteger(pf?.swipeId)
        ? pf.swipeId
        : 0;

  return Object.freeze({
    opId: cleanStr(opId) || `fate_${cleanStr(opKind, 'op')}_${Date.now()}_${fateOpSeq}`,
    opKind: cleanStr(opKind, 'fate-op'),
    hostId: cleanStr(hostId),
    chatId: resolvedChatId,
    floorIdx: resolvedFloor,
    swipeId: resolvedSwipe,
    msgRef,
    chatMetadataRef: ctx?.chatMetadata && typeof ctx.chatMetadata === 'object' ? ctx.chatMetadata : null,
    requestGeneration: Number.isFinite(Number(requestGeneration)) ? Number(requestGeneration) : 0,
    createdAt: Date.now(),
  });
}

/**
 * Verifies that the current live host/chat/floor/swipe still matches `target` (F07).
 */
export function verifyFateOperationTarget(
  target,
  {
    hostId = '',
    ctx = null,
    liveChatId = '',
    pf = null,
    requestGeneration = null,
    isDestroyed = false,
  } = {}
) {
  if (!target || typeof target !== 'object') {
    return { ok: false, status: 'stale', reason: '缺少原始操作目标身份凭据' };
  }
  if (isDestroyed) {
    return { ok: false, status: 'stale', reason: '宿主适配器已销毁，已中止旧造化操作' };
  }
  const cleanHost = cleanStr(hostId);
  if (target.hostId && cleanHost && target.hostId !== cleanHost) {
    return { ok: false, status: 'stale', reason: '宿主实例已变更，已阻止跨宿主写入' };
  }
  if (requestGeneration !== null && Number.isFinite(Number(requestGeneration))) {
    if (Number(target.requestGeneration) !== Number(requestGeneration)) {
      return { ok: false, status: 'stale', reason: '会话请求代数已变化，已阻止跨聊结算' };
    }
  }
  const resolvedLiveChat = cleanStr(liveChatId || pf?.chatId || ctx?.chatId || ctx?.characterId || '');
  if (target.chatId && resolvedLiveChat && resolvedLiveChat !== target.chatId) {
    return {
      ok: false,
      status: 'stale',
      reason: `目标聊天已切换（${target.chatId} -> ${resolvedLiveChat}），已阻止串账`,
    };
  }
  if (target.chatMetadataRef && ctx?.chatMetadata && ctx.chatMetadata !== target.chatMetadataRef) {
    return { ok: false, status: 'stale', reason: '当前聊天元数据对象已切换，已阻止串账' };
  }
  if (pf && typeof pf === 'object') {
    const pfChat = cleanStr(pf.chatId);
    if (target.chatId && pfChat && pfChat !== target.chatId) {
      return {
        ok: false,
        status: 'stale',
        reason: `平行楼层聊天不匹配（期望 ${target.chatId}，实际 ${pfChat}），已阻止串账`,
      };
    }
    if (target.floorIdx >= 0 && Number.isInteger(pf.floorIdx) && pf.floorIdx >= 0 && pf.floorIdx !== target.floorIdx) {
      return {
        ok: false,
        status: 'stale',
        reason: `平行楼层索引已变化（期望 #${target.floorIdx}，实际 #${pf.floorIdx}），已阻止串账`,
      };
    }
    if (target.floorIdx >= 0 && Number.isInteger(pf.swipeId) && pf.swipeId !== target.swipeId) {
      return {
        ok: false,
        status: 'stale',
        reason: `回复分支已切换（期望 swipe ${target.swipeId}，实际 ${pf.swipeId}），已阻止串账`,
      };
    }
  }
  if (Array.isArray(ctx?.chat) && target.floorIdx >= 0) {
    const liveMsg = ctx.chat[target.floorIdx];
    if (target.msgRef && liveMsg !== target.msgRef) {
      return { ok: false, status: 'stale', reason: `楼层 #${target.floorIdx} 已被删除或替换，已阻止旧操作写入` };
    }
    if (liveMsg && Number.isInteger(liveMsg.swipe_id) && liveMsg.swipe_id !== target.swipeId) {
      return {
        ok: false,
        status: 'stale',
        reason: `楼层 #${target.floorIdx} 回复分支已切换，已阻止旧操作写入`,
      };
    }
  }
  return { ok: true };
}

/**
 * Wraps a failed parallel-floor mirror sync payload with immutable target identity & completed steps.
 * Never stores naked ledger mirror data without its owning target.
 */
export function buildPendingMirrorSync({
  target,
  mirror,
  completedSteps = ['card_updated', 'ledger_saved'],
} = {}) {
  const safeMirror = {
    drawnRealms: Array.isArray(mirror?.drawnRealms) ? [...mirror.drawnRealms] : [],
    smallPity: Math.max(0, Number(mirror?.smallPity) || 0),
    bigPity: Math.max(0, Number(mirror?.bigPity) || 0),
  };
  return {
    opId: cleanStr(target?.opId),
    target: target
      ? Object.freeze({
          opId: cleanStr(target.opId),
          opKind: cleanStr(target.opKind),
          hostId: cleanStr(target.hostId),
          chatId: cleanStr(target.chatId),
          floorIdx: Number.isInteger(target.floorIdx) ? target.floorIdx : -1,
          swipeId: Number.isInteger(target.swipeId) ? target.swipeId : 0,
          msgRef: target.msgRef || null,
          chatMetadataRef: target.chatMetadataRef || null,
          requestGeneration: Number.isFinite(Number(target.requestGeneration)) ? Number(target.requestGeneration) : 0,
          createdAt: Number.isFinite(Number(target.createdAt)) ? Number(target.createdAt) : Date.now(),
        })
      : null,
    mirror: safeMirror,
    completedSteps: Array.isArray(completedSteps) ? [...completedSteps] : [],
    createdAt: Date.now(),
  };
}

/**
 * Verifies a pending mirror retry record carries valid target identity and matches the live target.
 */
export function canApplyPendingMirrorSync(pending, liveEnv = {}) {
  if (!pending || typeof pending !== 'object' || !pending.mirror) {
    return { ok: false, status: 'failed', reason: '缺少待同步造化账本数据' };
  }
  if (!pending.target || !cleanStr(pending.target.chatId)) {
    return { ok: false, status: 'stale', reason: '待同步造化账本缺少原始目标身份，已阻止写入以防串账' };
  }
  return verifyFateOperationTarget(pending.target, liveEnv);
}
