/**
 * Host-Scoped Floor Write Coordinator & Unified Lingxi Request Orchestrator (`core/floorWriteCoordinator.js`).
 *
 * Pure browser-native ES Module (zero third-party dependencies).
 * Implements PLAN v2:
 *  - P0-01: Single per-host serialized Promise write queue, immutable target capture (`0` valid),
 *           5-point real-time target verification (post-wait, on-lock, pre-write, sync callback, post-write),
 *           and post-lock-release event broadcasting (zero re-entrancy deadlock).
 *  - P0-02: Full floor variable bucket preservation across `TavernHelper`, projection `Mvu`, pure `Mvu`,
 *           opening `#0` floor, and isolated `{ type: 'chat' }` scope without cross-scope pollution.
 *  - P0-03: Split external host busy (13-step ~1000ms budget, throw-as-busy), internal write queue
 *           (unbounded queue wait, reprocess conflict block), and 900ms anti-echo window (zero write stall).
 *  - P0-04: Honest status contract (`applied | persisted | duplicate | stale | blocked | failed | needs_review`)
 *           with independent host/bucket value read-back verification and zero sync `saveChat()` spam.
 *  - P0-05: Unified `runImmediateLingxiWhisper` & `retrySaveImmediateLingxiWhisper` (mutex, abort, Gemini/Vertex
 *           anti-400 trailing-prefill guard, save-failure payload preservation without re-calling model).
 *  - P1-03: Paired main-turn -> auto `extra-api` whisper token lifecycle & safe interruption recovery.
 */

import {
  buildProviderEndpoints,
  extractTextFromProviderJson,
  invokeSilentStGeneration,
  mintVertexOAuthAccessTokenFromServiceAccount,
  normalizeExtraApiConfig,
  parseVertexServiceAccountJson,
} from './extraApiEngine.js';
import {
  buildImmediateLingxiWhisperMessages,
  claimMainTurnWhisper as pmClaimMainTurnWhisper,
  clearActivePairedExtraWhisperTurn,
  getInFlightLingxiWhisperRecord,
  normalizeMessagesForGeminiOrVertex,
  normalizePromptManagerConfig,
  restoreInFlightLingxiWhisper as pmRestoreInFlightLingxiWhisper,
  restoreMainTurnWhisper as pmRestoreMainTurnWhisper,
  setActivePairedExtraWhisperTurn,
} from './promptManager.js';
import {
  MVU_READBACK_BACKOFF_MS,
  extractStatDataDiff,
  isSchemaValidationError,
  validateCardStatDataForFallback,
  verifyPreservedExtensionKeys,
  verifyStatDataReadback,
} from './mvuWriteVerifier.js';
import {
  WHISPER_TURN_STATES,
  bindTurnWhisperTarget,
  executePairedOrManualExtraAnalysis,
  getWhisperTurnRecordByToken,
  isolateInFlightLingxiWhisper,
  markTurnWhisperNeedsReview,
} from './lingxiTurnCoordinator.js';

export const EXTERNAL_BUSY_BACKOFF_MS = Object.freeze([
  25, 25, 50, 50, 50, 100, 100, 100, 100, 100, 100, 100, 100,
]);

export const MVU_PERSISTED_FIELDS = Object.freeze([
  'initialized_lorebooks',
  'stat_data',
  'schema',
  'display_data',
  'delta_data',
]);

const MVU_PERSISTED_FIELD_SET = new Set(MVU_PERSISTED_FIELDS);
const DEFAULT_VERTEX_MODEL = 'gemini-2.5-pro';
const IMMEDIATE_WHISPER_LOCK_KEY = '__lingxi_immediate_whisper__';

const GEMINI_SAFETY_OFF = Object.freeze([
  { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_NONE' },
  { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_NONE' },
  { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_NONE' },
  { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_NONE' },
]);

const VERTEX_SAFETY_OFF = Object.freeze([
  { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'OFF' },
  { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'OFF' },
  { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'OFF' },
  { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'OFF' },
]);

function isPlainObject(val) {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return false;
  const proto = Object.getPrototypeOf(val);
  return proto === Object.prototype || proto === null;
}

export function clonePlainSafe(val) {
  if (val === null || val === undefined || typeof val !== 'object') return val;
  try {
    return structuredClone(val);
  } catch (cloneErr) {
    void cloneErr;
    try {
      return JSON.parse(JSON.stringify(val));
    } catch (err) {
      console.warn('[floorWriteCoordinator] clonePlainSafe fallback warning:', err);
      return Array.isArray(val) ? [...val] : { ...val };
    }
  }
}

export function stableValueEqual(a, b) {
  if (Object.is(a, b)) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') {
    return false;
  }
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (!stableValueEqual(a[i], b[i])) return false;
    }
    return true;
  }
  const keysA = Object.keys(a).filter((k) => a[k] !== undefined);
  const keysB = Object.keys(b).filter((k) => b[k] !== undefined);
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    if (!Object.hasOwn(b, k)) return false;
    if (!stableValueEqual(a[k], b[k])) return false;
  }
  return true;
}

export function getActiveSwipeIdSafe(msg) {
  return Number.isInteger(msg?.swipe_id) ? msg.swipe_id : 0;
}

/**
 * Strictly checks external MVU / TavernHelper extra-analysis busy flags for write coordination.
 * Any probe exception is treated as BUSY (never assumed idle, per PLAN v2 P0-03 & R05).
 */
export function checkExternalAnalysisBusyStrict(probe, localLock = false) {
  if (localLock) {
    return { busy: true, reason: 'MVU 正在进行额外模型解析，已安全拦截本次变量写入' };
  }
  for (const item of probe?.mvuList || []) {
    const mvu = item?.mvu;
    if (typeof mvu?.isDuringExtraAnalysis !== 'function') continue;
    try {
      if (mvu.isDuringExtraAnalysis() === true) {
        return { busy: true, reason: 'MVU 正在进行额外模型解析，已超过等待预算并暂停写入' };
      }
    } catch (err) {
      console.warn('[floorWriteCoordinator] Mvu.isDuringExtraAnalysis threw (treating as busy):', err);
      return { busy: true, reason: '读取 MVU 忙碌状态异常，为保护存档已拒绝写入' };
    }
  }
  for (const item of probe?.tavernHelperList || []) {
    const th = item?.tavernHelper;
    if (typeof th?.getVariables !== 'function') continue;
    try {
      const globalVars = th.getVariables({ type: 'global' });
      if (globalVars && typeof globalVars === 'object' && globalVars.extra_analysis === true) {
        return { busy: true, reason: '全局 extra_analysis 正在运行，已超过等待预算并暂停写入' };
      }
    } catch (err) {
      console.warn('[floorWriteCoordinator] global extra_analysis check threw (treating as busy):', err);
      return { busy: true, reason: '读取全局忙碌状态异常，为保护存档已拒绝写入' };
    }
  }
  return { busy: false, reason: '' };
}

function summarizeTargetForResult(target) {
  if (!target || typeof target !== 'object') return null;
  return {
    hostId: target.hostId || '',
    reqEpoch: target.reqEpoch ?? 0,
    scopeType: target.scopeType || 'message',
    chatId: target.chatId || 'default',
    floorIdx: Number.isInteger(target.floorIdx) ? target.floorIdx : null,
    swipeId: Number.isInteger(target.swipeId) ? target.swipeId : null,
  };
}

let fallbackHostSeq = 0;

export function createFloorWriteCoordinator(deps = {}) {
  const hostId = String(deps.hostId || `dy_host_${++fallbackHostSeq}`);
  let destroyed = false;
  let targetEpoch = 1;
  let lastObserved = {
    initialized: false,
    chatId: '',
    chatRef: null,
    chatLen: 0,
    floorIdx: null,
    swipeId: null,
    msgRef: null,
    swipeBucketRef: null,
  };

  let writeQueueTail = Promise.resolve();
  let lockHeld = false;
  let cachedVertexToken = { key: '', token: '', expiresAtMs: 0 };

  const getCtx = () => {
    try {
      return typeof deps.getStContext === 'function' ? deps.getStContext() : null;
    } catch (err) {
      console.warn('[floorWriteCoordinator] getStContext error:', err);
      return null;
    }
  };

  const resolveChatId = (ctx) => {
    if (typeof deps.getActiveChatId === 'function' && ctx) {
      try {
        const cid = String(deps.getActiveChatId(ctx) || '').trim();
        if (cid) return cid;
      } catch (err) {
        console.warn('[floorWriteCoordinator] getActiveChatId error:', err);
      }
    }
    return String(ctx?.chatId || ctx?.characterId || 'default').trim() || 'default';
  };

  const resolveProbe = () => {
    try {
      return typeof deps.resolveProbe === 'function'
        ? deps.resolveProbe()
        : { mvuList: [], tavernHelperList: [], windows: [] };
    } catch (err) {
      console.warn('[floorWriteCoordinator] resolveProbe error:', err);
      return { mvuList: [], tavernHelperList: [], windows: [] };
    }
  };

  const isLocalExtraLocked = () =>
    Boolean(typeof deps.isLocalExtraAnalysisLocked === 'function' && deps.isLocalExtraAnalysisLocked());

  const isReprocessing = () =>
    Boolean(typeof deps.isReprocessing === 'function' && deps.isReprocessing());

  function observeLiveTarget({ chatId, chatRef, floorIdx, swipeId, msgRef } = {}) {
    if (destroyed) return targetEpoch;
    const normChatId = String(chatId || 'default').trim() || 'default';
    const normFloor = Number.isInteger(floorIdx) ? floorIdx : null;
    const normSwipe = Number.isInteger(swipeId) ? swipeId : null;
    const normChatRef = Array.isArray(chatRef) ? chatRef : null;
    const normChatLen = normChatRef ? normChatRef.length : 0;
    const normMsgRef = msgRef && typeof msgRef === 'object' ? msgRef : null;
    const activeSw = Number.isInteger(normSwipe) ? normSwipe : getActiveSwipeIdSafe(normMsgRef);
    const normBucketRef =
      normMsgRef && Array.isArray(normMsgRef.variables) && normMsgRef.variables[activeSw] && typeof normMsgRef.variables[activeSw] === 'object'
        ? normMsgRef.variables[activeSw]
        : null;

    if (!lastObserved.initialized) {
      lastObserved = {
        initialized: true,
        chatId: normChatId,
        chatRef: normChatRef,
        chatLen: normChatLen,
        floorIdx: normFloor,
        swipeId: normSwipe,
        msgRef: normMsgRef,
        swipeBucketRef: normBucketRef,
      };
      return targetEpoch;
    }

    const isSameInlineFactoryBucket =
      normChatRef &&
      lastObserved.chatRef &&
      normChatRef !== lastObserved.chatRef &&
      normChatLen === lastObserved.chatLen &&
      normBucketRef !== null &&
      normBucketRef === lastObserved.swipeBucketRef;

    const changed =
      lastObserved.chatId !== normChatId ||
      lastObserved.floorIdx !== normFloor ||
      lastObserved.swipeId !== normSwipe ||
      (!isSameInlineFactoryBucket &&
        ((normChatRef && lastObserved.chatRef && lastObserved.chatRef !== normChatRef) ||
          (normMsgRef !== lastObserved.msgRef && (normMsgRef !== null || lastObserved.msgRef !== null))));

    if (changed) {
      targetEpoch += 1;
    }
    lastObserved = {
      initialized: true,
      chatId: normChatId,
      chatRef: normChatRef,
      chatLen: normChatLen,
      floorIdx: normFloor,
      swipeId: normSwipe,
      msgRef: normMsgRef,
      swipeBucketRef: normBucketRef,
    };
    return targetEpoch;
  }

  function invalidateTargetEpoch() {
    targetEpoch += 1;
    lastObserved.initialized = false;
    return targetEpoch;
  }

  function markDestroyed() {
    destroyed = true;
    targetEpoch += 1;
  }

  function captureTarget(spec = {}) {
    const liveCtx = spec.ctx ?? getCtx();
    const liveChat = Array.isArray(spec.chat)
      ? spec.chat
      : Array.isArray(liveCtx?.chat)
        ? liveCtx.chat
        : null;
    const scopeType = spec.scopeType === 'chat' ? 'chat' : 'message';
    const chatId =
      spec.chatId !== undefined && spec.chatId !== null && String(spec.chatId).trim() !== ''
        ? String(spec.chatId).trim()
        : resolveChatId(liveCtx);

    const floorIdx = Number.isInteger(spec.floorIdx) ? spec.floorIdx : null;
    const msgRef =
      scopeType === 'message' &&
      Array.isArray(liveChat) &&
      Number.isInteger(floorIdx) &&
      floorIdx >= 0 &&
      floorIdx < liveChat.length &&
      liveChat[floorIdx] &&
      typeof liveChat[floorIdx] === 'object'
        ? liveChat[floorIdx]
        : spec.msgRef && typeof spec.msgRef === 'object'
          ? spec.msgRef
          : null;

    const swipeId =
      scopeType === 'message'
        ? Number.isInteger(spec.swipeId)
          ? spec.swipeId
          : msgRef
            ? getActiveSwipeIdSafe(msgRef)
            : 0
        : null;

    const swipeBucketRef =
      scopeType === 'message' &&
      msgRef &&
      Array.isArray(msgRef.variables) &&
      Number.isInteger(swipeId) &&
      msgRef.variables[swipeId] &&
      typeof msgRef.variables[swipeId] === 'object'
        ? msgRef.variables[swipeId]
        : null;
    const chatMetadataRef =
      liveCtx?.chatMetadata && typeof liveCtx.chatMetadata === 'object' ? liveCtx.chatMetadata : null;
    const chatLen = Array.isArray(liveChat) ? liveChat.length : 0;

    // Anchor live target observation on fresh message capture so epoch tracks subsequent switches
    if (scopeType === 'message' && Number.isInteger(floorIdx) && spec.reqEpoch === undefined && !spec.preserveObserved) {
      observeLiveTarget({
        chatId,
        chatRef: liveChat,
        floorIdx,
        swipeId,
        msgRef,
      });
    } else if (!lastObserved.initialized && scopeType === 'message' && Number.isInteger(floorIdx)) {
      lastObserved = {
        initialized: true,
        chatId,
        chatRef: liveChat,
        chatLen,
        floorIdx,
        swipeId,
        msgRef,
        swipeBucketRef,
      };
    }

    return Object.freeze({
      hostId,
      reqEpoch: Number.isInteger(spec.reqEpoch) ? spec.reqEpoch : targetEpoch,
      scopeType,
      chatId,
      chatRef: liveChat,
      chatMetadataRef,
      chatLen,
      floorIdx,
      msgRef,
      swipeId,
      swipeBucketRef,
      allowLatestEmptyChat: Boolean(spec.allowLatestEmptyChat),
      hasLiveHostContext: Boolean(liveCtx || typeof deps.getStContext === 'function'),
    });
  }

  function deriveChatSyncTarget(originTarget) {
    if (!originTarget || typeof originTarget !== 'object') return null;
    return Object.freeze({
      ...originTarget,
      scopeType: 'chat',
    });
  }

  function verifyTarget(target, phase = 'check') {
    if (destroyed || (typeof deps.isHostDestroyed === 'function' && deps.isHostDestroyed())) {
      return {
        ok: false,
        status: 'stale',
        reason: `宿主实例已销毁 (${phase})`,
      };
    }
    if (!target || typeof target !== 'object') {
      return { ok: false, status: 'failed', reason: '缺少写入目标记录' };
    }
    if (Number.isInteger(target.reqEpoch) && target.reqEpoch !== targetEpoch) {
      return {
        ok: false,
        status: 'stale',
        reason: `会话、楼层或回复分支曾发生切换 (${phase}:epoch_changed)`,
      };
    }

    const liveCtx = getCtx();
    if (!liveCtx) {
      if (target.chatRef && Array.isArray(target.chatRef) && target.scopeType === 'message') {
        if (Number.isInteger(target.floorIdx) && target.floorIdx >= 0) {
          const curMsg = target.chatRef[target.floorIdx];
          if (target.msgRef && curMsg !== target.msgRef) {
            return { ok: false, status: 'stale', reason: `目标楼层消息对象已变更 (${phase}:msg_replaced)` };
          }
          if (curMsg && Number.isInteger(target.swipeId) && getActiveSwipeIdSafe(curMsg) !== target.swipeId) {
            return { ok: false, status: 'stale', reason: `目标回复分支已切换 (${phase}:swipe_changed)` };
          }
        }
      }
      return { ok: true };
    }

    const liveChatId = resolveChatId(liveCtx);
    if (liveChatId !== target.chatId) {
      return {
        ok: false,
        status: 'stale',
        reason: `当前聊天已从 ${target.chatId} 切换至 ${liveChatId} (${phase}:chat_changed)`,
      };
    }

    const liveChat = Array.isArray(liveCtx.chat) ? liveCtx.chat : null;
    const isSameInlineFactoryBucket = (() => {
      if (!target.chatRef || !liveChat || liveChat === target.chatRef) return false;
      if (target.scopeType !== 'message' || !Number.isInteger(target.floorIdx)) return false;
      if (liveChat.length !== target.chatLen || !target.swipeBucketRef) return false;
      const candMsg = liveChat[target.floorIdx];
      const candSw = Number.isInteger(target.swipeId) ? target.swipeId : getActiveSwipeIdSafe(candMsg);
      return Boolean(candMsg && Array.isArray(candMsg.variables) && candMsg.variables[candSw] === target.swipeBucketRef);
    })();

    if (target.chatRef && liveChat && liveChat !== target.chatRef && !isSameInlineFactoryBucket) {
      return {
        ok: false,
        status: 'stale',
        reason: `当前聊天消息数组实例已替换 (${phase}:chat_ref_changed)`,
      };
    }

    if (target.scopeType === 'chat') {
      if (
        target.chatMetadataRef &&
        liveCtx.chatMetadata &&
        typeof liveCtx.chatMetadata === 'object' &&
        liveCtx.chatMetadata !== target.chatMetadataRef &&
        !isSameInlineFactoryBucket
      ) {
        return {
          ok: false,
          status: 'stale',
          reason: `当前聊天元数据实例已替换 (${phase}:chat_metadata_ref_changed)`,
        };
      }
      return { ok: true };
    }

    if (target.allowLatestEmptyChat) {
      if (Array.isArray(liveChat) && liveChat.length > 0) {
        return {
          ok: false,
          status: 'stale',
          reason: `开局空楼层已产生新消息 (${phase}:opening_chat_advanced)`,
        };
      }
      return { ok: true };
    }

    if (!Number.isInteger(target.floorIdx) || target.floorIdx < 0) {
      return { ok: false, status: 'failed', reason: '无效的目标楼层索引' };
    }

    if (Array.isArray(liveChat)) {
      if (target.floorIdx >= liveChat.length) {
        return {
          ok: false,
          status: 'stale',
          reason: `目标楼层 #${target.floorIdx} 已被删除 (${phase}:floor_deleted)`,
        };
      }
      const liveMsg = liveChat[target.floorIdx];
      if (!liveMsg || typeof liveMsg !== 'object') {
        return {
          ok: false,
          status: 'stale',
          reason: `目标楼层 #${target.floorIdx} 消息不存在 (${phase}:floor_missing)`,
        };
      }
      if (target.msgRef && liveMsg !== target.msgRef && !isSameInlineFactoryBucket) {
        return {
          ok: false,
          status: 'stale',
          reason: `目标楼层 #${target.floorIdx} 消息对象已被替换 (${phase}:msg_ref_mismatch)`,
        };
      }
      const liveSwipeId = getActiveSwipeIdSafe(liveMsg);
      if (Number.isInteger(target.swipeId) && liveSwipeId !== target.swipeId) {
        return {
          ok: false,
          status: 'stale',
          reason: `目标楼层 #${target.floorIdx} 回复分支已从 #${target.swipeId} 切换至 #${liveSwipeId} (${phase}:swipe_mismatch)`,
        };
      }
    }

    return { ok: true };
  }

  function isExternalBusy() {
    return checkExternalAnalysisBusyStrict(resolveProbe(), isLocalExtraLocked()).busy;
  }

  async function waitForExternalIdle(budgetState = { step: 0 }) {
    while (budgetState.step < EXTERNAL_BUSY_BACKOFF_MS.length) {
      const check = checkExternalAnalysisBusyStrict(resolveProbe(), isLocalExtraLocked());
      if (!check.busy) return { ok: true };
      const delay = EXTERNAL_BUSY_BACKOFF_MS[budgetState.step];
      budgetState.step += 1;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
    const finalCheck = checkExternalAnalysisBusyStrict(resolveProbe(), isLocalExtraLocked());
    if (!finalCheck.busy) return { ok: true };
    return {
      ok: false,
      status: 'blocked',
      blocked: true,
      reason: finalCheck.reason || '外部额外变量分析持续忙碌，已取消本次写入以防覆盖存档',
    };
  }

  async function runInHostWriteQueue(fn) {
    const prev = writeQueueTail;
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    const tail = prev.then(() => gate, () => gate);
    writeQueueTail = tail;

    await prev.catch((err) => {
      console.warn('[floorWriteCoordinator] previous queued write error isolated:', err);
    });

    lockHeld = true;
    try {
      return await fn();
    } finally {
      lockHeld = false;
      release();
    }
  }

  async function executeCoordinatedWrite({
    target,
    allowDuringReprocess = false,
    customExternalWait = null,
    performLocked,
    afterLockReleased = null,
  }) {
    const targetSummary = summarizeTargetForResult(target);

    if (!allowDuringReprocess && isReprocessing()) {
      return {
        ok: false,
        status: 'blocked',
        blocked: true,
        abortedBeforeWrite: true,
        reason: '正在重新处理本层变量，已安全拦截冲突写入',
        target: targetSummary,
        evidenceLevel: 'none',
        recoverableSteps: [],
      };
    }

    const preCheck = verifyTarget(target, 'pre-wait');
    if (!preCheck.ok) {
      return {
        ok: false,
        status: preCheck.status || 'stale',
        stale: preCheck.status === 'stale',
        abortedBeforeWrite: true,
        reason: preCheck.reason,
        target: targetSummary,
        evidenceLevel: 'none',
        recoverableSteps: [],
      };
    }

    const budgetState = { step: 0 };

    while (true) {
      if (typeof customExternalWait === 'function') {
        const customRes = await customExternalWait(budgetState);
        if (customRes && typeof customRes === 'object' && customRes.ok === false) {
          return {
            ok: false,
            status: customRes.status || 'blocked',
            blocked: true,
            abortedBeforeWrite: true,
            reason: customRes.reason || '外部忙碌超时，已暂停写入',
            target: targetSummary,
            evidenceLevel: 'none',
            recoverableSteps: [],
          };
        }
      } else {
        const idleRes = await waitForExternalIdle(budgetState);
        if (!idleRes.ok) {
          return {
            ok: false,
            status: 'blocked',
            blocked: true,
            abortedBeforeWrite: true,
            reason: idleRes.reason,
            target: targetSummary,
            evidenceLevel: 'none',
            recoverableSteps: [],
          };
        }
      }

      const postWaitCheck = verifyTarget(target, 'post-wait');
      if (!postWaitCheck.ok) {
        return {
          ok: false,
          status: postWaitCheck.status || 'stale',
          stale: postWaitCheck.status === 'stale',
          abortedBeforeWrite: true,
          reason: postWaitCheck.reason,
          target: targetSummary,
          evidenceLevel: 'none',
          recoverableSteps: [],
        };
      }

      const outcome = await runInHostWriteQueue(async () => {
        const onAcquireCheck = verifyTarget(target, 'on-lock');
        if (!onAcquireCheck.ok) {
          return {
            action: 'done',
            result: {
              ok: false,
              status: onAcquireCheck.status || 'stale',
              stale: onAcquireCheck.status === 'stale',
              abortedBeforeWrite: true,
              reason: onAcquireCheck.reason,
              target: targetSummary,
              evidenceLevel: 'none',
              recoverableSteps: [],
            },
          };
        }

        if (!allowDuringReprocess && isReprocessing()) {
          return {
            action: 'done',
            result: {
              ok: false,
              status: 'blocked',
              blocked: true,
              abortedBeforeWrite: true,
              reason: '正在重新处理本层变量，已安全拦截冲突写入',
              target: targetSummary,
              evidenceLevel: 'none',
              recoverableSteps: [],
            },
          };
        }

        if (!customExternalWait) {
          const reBusy = checkExternalAnalysisBusyStrict(resolveProbe(), isLocalExtraLocked());
          if (reBusy.busy) {
            if (budgetState.step >= EXTERNAL_BUSY_BACKOFF_MS.length) {
              return {
                action: 'done',
                result: {
                  ok: false,
                  status: 'blocked',
                  blocked: true,
                  abortedBeforeWrite: true,
                  reason: reBusy.reason || '外部分析重新进入忙碌且等待预算已耗尽，已取消写入',
                  target: targetSummary,
                  evidenceLevel: 'none',
                  recoverableSteps: [],
                },
              };
            }
            return { action: 'retry_external_wait' };
          }
        }

        let res = await performLocked({
          verifyTarget: (phase) => verifyTarget(target, phase),
          target,
          targetSummary,
        });
        // Checkpoint 6: verify target before committing business ledger / declaring success
        if (res?.ok) {
          const preLedgerCheck = verifyTarget(target, 'pre-ledger-commit');
          if (!preLedgerCheck.ok) {
            res = {
              ...res,
              ok: false,
              status: 'needs_review',
              needsReview: true,
              stale: true,
              reason: `写入后目标已变更，已中止账本提交：${preLedgerCheck.reason}`,
              target: targetSummary,
              evidenceLevel: 'unconfirmed',
              recoverableSteps: [
                {
                  step: 'recheck_origin_target',
                  target: targetSummary,
                  reason: preLedgerCheck.reason,
                },
              ],
            };
          }
        }
        return { action: 'done', result: res };
      });

      if (outcome.action === 'retry_external_wait') {
        continue;
      }

      // Checkpoint 7: Lock is now 100% released; re-verify target before post-unlock broadcast / callbacks!
      let finalResult = outcome.result;
      if (finalResult?.ok) {
        const preBroadcastCheck = verifyTarget(target, 'pre-broadcast');
        if (!preBroadcastCheck.ok) {
          finalResult = {
            ...finalResult,
            ok: false,
            status: 'needs_review',
            needsReview: true,
            stale: true,
            reason: `写锁释放后目标已变更，已拦截向新目标广播：${preBroadcastCheck.reason}`,
            target: targetSummary,
            evidenceLevel: 'unconfirmed',
            recoverableSteps: [
              {
                step: 'recheck_origin_target',
                target: targetSummary,
                reason: preBroadcastCheck.reason,
              },
            ],
          };
        }
      }

      if (typeof afterLockReleased === 'function') {
        await afterLockReleased(finalResult);
      }
      return finalResult;
    }
  }

  /**
   * Reads and merges ALL existing variables on `scope` without cross-scope pollution (PLAN v2 P0-02):
   *  - `type: 'message'` combines `Mvu.getMvuData(scope)` (MVU fallback only) + `ctx.chat[idx].variables[swipeId]`
   *    + `TavernHelper.getVariables(scope)` (winning on same-name extension keys), preserving `dy_lingxi`, `dy_qiyun`,
   *    and every unknown third-party key.
   *  - `type: 'chat'` reads strictly from `{ type: 'chat' }` (`Mvu`, `ctx.chatMetadata.variables`, `TavernHelper`)
   *    and NEVER copies message-level fields into chat-level variables or vice versa.
   */
  function readCompleteScopeBucketForMerge(probe, ctx, scope, target = null) {
    const merged = {};

    if (scope?.type === 'chat') {
      for (const { mvu } of probe?.mvuList || []) {
        if (typeof mvu?.getMvuData !== 'function') continue;
        try {
          const data = mvu.getMvuData(scope);
          if (isPlainObject(data)) Object.assign(merged, clonePlainSafe(data));
          break;
        } catch (err) {
          console.warn('[floorWriteCoordinator] read chat Mvu bucket warning:', err);
        }
      }
      const metaChatVars = ctx?.chatMetadata?.variables;
      if (isPlainObject(metaChatVars)) {
        Object.assign(merged, clonePlainSafe(metaChatVars));
      }
      for (const { tavernHelper: th } of probe?.tavernHelperList || []) {
        if (typeof th?.getVariables !== 'function') continue;
        try {
          const vars = th.getVariables(scope);
          if (isPlainObject(vars)) Object.assign(merged, clonePlainSafe(vars));
          break;
        } catch (err) {
          console.warn('[floorWriteCoordinator] read chat TavernHelper bucket warning:', err);
        }
      }
      delete merged.$internal;
      return merged;
    }

    // Message scope
    for (const { mvu } of probe?.mvuList || []) {
      if (typeof mvu?.getMvuData !== 'function') continue;
      try {
        const data = mvu.getMvuData(scope);
        if (isPlainObject(data)) Object.assign(merged, clonePlainSafe(data));
        break;
      } catch (err) {
        console.warn('[floorWriteCoordinator] read message Mvu bucket warning:', err);
      }
    }

    if (Number.isInteger(scope?.message_id) && scope.message_id >= 0) {
      const msg = Array.isArray(ctx?.chat) ? ctx.chat[scope.message_id] : null;
      if (msg && typeof msg === 'object') {
        const sw =
          target && Number.isInteger(target.swipeId)
            ? target.swipeId
            : getActiveSwipeIdSafe(msg);
        const chatVars = msg.variables?.[sw];
        if (isPlainObject(chatVars)) {
          Object.assign(merged, clonePlainSafe(chatVars));
        }
      }
    }

    for (const { tavernHelper: th } of probe?.tavernHelperList || []) {
      if (typeof th?.getVariables !== 'function') continue;
      try {
        const vars = th.getVariables(scope);
        if (isPlainObject(vars)) {
          Object.assign(merged, clonePlainSafe(vars));
        }
        break;
      } catch (err) {
        console.warn('[floorWriteCoordinator] read message TavernHelper bucket warning:', err);
      }
    }

    delete merged.$internal;
    return merged;
  }

  /**
   * Unlocked atomic MVU scope write (must be called INSIDE `executeCoordinatedWrite` lock!).
   * Implements PLAN v2 Supplement F01 & F02:
   *  - Re-verifies immutable target before write, after async write, before ext-field restore, and during readback.
   *  - Forbids falling through to a second MVU or downgrading to TavernHelper after an MVU write executes/throws.
   *  - Validates card schema/whitelist before permitting non-MVU fallback when host genuinely lacks MVU write API.
   *  - Performs strict independent readback of modified/deleted fields (bounded read-only retry) and preserved
   *    non-MVU extension keys (`dy_lingxi`, `dy_qiyun`, unknown third-party keys).
   */
  async function writeMvuScopeUnlocked(probe, ctx, scope, nextMvuData, target = null) {
    const targetSummary = summarizeTargetForResult(target);
    if (target) {
      const preWrite = verifyTarget(target, 'pre-mvu-write');
      if (!preWrite.ok) {
        return {
          ok: false,
          status: preWrite.status || 'stale',
          stale: true,
          abortedBeforeWrite: true,
          via: 'none',
          reason: preWrite.reason,
          target: targetSummary,
          evidenceLevel: 'none',
          recoverableSteps: [],
        };
      }
    }

    // Sanitize nextMvuData to ONLY carry MVU_PERSISTED_FIELDS so message-level extension keys
    // can never accidentally leak into `{ type: 'chat' }` or overwrite fresher parallel floor keys!
    const cleanMvuPatch = {};
    if (nextMvuData && typeof nextMvuData === 'object') {
      for (const field of MVU_PERSISTED_FIELDS) {
        if (nextMvuData[field] !== undefined) {
          cleanMvuPatch[field] = nextMvuData[field];
        }
      }
    }

    const existingBucket = readCompleteScopeBucketForMerge(probe, ctx, scope, target);
    const beforeStatSnapshot = clonePlainSafe(existingBucket.stat_data);
    const mergeFn = deps.mergeMvuFieldsPreservingBucket;
    const mergedBucket =
      typeof mergeFn === 'function'
        ? mergeFn(existingBucket, cleanMvuPatch)
        : { ...existingBucket, ...clonePlainSafe(cleanMvuPatch) };
    const expectedStatSnapshot = clonePlainSafe(mergedBucket.stat_data);
    const { diffs: expectedDiffs } = extractStatDataDiff(beforeStatSnapshot, expectedStatSnapshot);

    const preservedNonMvuEntries = Object.entries(existingBucket)
      .filter(([k, v]) => k !== '$internal' && !MVU_PERSISTED_FIELD_SET.has(k) && v !== undefined)
      .map(([k, v]) => [k, clonePlainSafe(v)]);

    const isMessageFloorScope =
      scope?.type === 'message' && Number.isInteger(scope.message_id) && scope.message_id >= 0;
    const isChatScope = scope?.type === 'chat';

    const preMsg = isMessageFloorScope && Array.isArray(ctx?.chat) ? ctx.chat[scope.message_id] : null;
    const preSw = preMsg
      ? target && Number.isInteger(target.swipeId)
        ? target.swipeId
        : getActiveSwipeIdSafe(preMsg)
      : 0;
    const preChatBucketRef = preMsg?.variables?.[preSw];
    const hadChatVarStatBefore = Boolean(isMessageFloorScope && isPlainObject(preChatBucketRef?.stat_data));
    const preChatMetaBucketRef = isChatScope ? ctx?.chatMetadata?.variables : null;
    const hadChatMetaStatBefore = Boolean(isChatScope && isPlainObject(preChatMetaBucketRef?.stat_data));

    const getLiveScopeBucketLocation = () => {
      const liveCtx = getCtx() || ctx;
      if (isMessageFloorScope) {
        const liveMsg = Array.isArray(liveCtx?.chat) ? liveCtx.chat[scope.message_id] : null;
        const sw = liveMsg
          ? target && Number.isInteger(target.swipeId)
            ? target.swipeId
            : getActiveSwipeIdSafe(liveMsg)
          : preSw;
        const bucket = isPlainObject(liveMsg?.variables?.[sw]) ? liveMsg.variables[sw] : null;
        return { liveCtx, liveMsg, sw, bucket };
      }
      if (isChatScope) {
        const bucket = isPlainObject(liveCtx?.chatMetadata?.variables)
          ? liveCtx.chatMetadata.variables
          : null;
        return { liveCtx, liveMsg: null, sw: null, bucket };
      }
      return { liveCtx, liveMsg: null, sw: null, bucket: null };
    };

    const restorePreservedExtensionKeysIfStripped = (requireBucketRefChange) => {
      if (preservedNonMvuEntries.length === 0) return { ok: true, restored: false };
      // Checkpoint 4: verify target BEFORE restoring stripped third-party extension fields!
      if (target) {
        const check = verifyTarget(target, 'pre-restore-ext');
        if (!check.ok) {
          return { ok: false, stale: true, reason: check.reason };
        }
      }
      const loc = getLiveScopeBucketLocation();
      if (!loc.bucket) return { ok: true, restored: false };
      if (isMessageFloorScope) {
        if (requireBucketRefChange && loc.bucket === preChatBucketRef) {
          return { ok: true, restored: false };
        }
        let restoredAny = false;
        for (const [extKey, extVal] of preservedNonMvuEntries) {
          if (!Object.hasOwn(loc.bucket, extKey)) {
            loc.bucket[extKey] = clonePlainSafe(extVal);
            restoredAny = true;
          }
        }
        return { ok: true, restored: restoredAny };
      }
      if (isChatScope) {
        if (requireBucketRefChange && loc.bucket === preChatMetaBucketRef) {
          return { ok: true, restored: false };
        }
        let restoredAny = false;
        for (const [extKey, extVal] of preservedNonMvuEntries) {
          if (!Object.hasOwn(loc.bucket, extKey)) {
            loc.bucket[extKey] = clonePlainSafe(extVal);
            restoredAny = true;
          }
        }
        return { ok: true, restored: restoredAny };
      }
      return { ok: true, restored: false };
    };

    const readIndependentSources = (via, channelApi) => {
      const loc = getLiveScopeBucketLocation();
      const liveProbe = resolveProbe();
      const statSources = [];

      const tryReadMvu = () => {
        const api =
          typeof channelApi?.getMvuData === 'function'
            ? channelApi
            : liveProbe?.mvuList?.find((item) => typeof item?.mvu?.getMvuData === 'function')?.mvu ||
              probe?.mvuList?.find((item) => typeof item?.mvu?.getMvuData === 'function')?.mvu ||
              null;
        if (!api) return null;
        try {
          const data = api.getMvuData(scope);
          return isPlainObject(data) ? data : null;
        } catch (err) {
          console.warn('[floorWriteCoordinator] independent Mvu.getMvuData readback warning:', err);
          return null;
        }
      };

      const tryReadTh = () => {
        const api =
          typeof channelApi?.getVariables === 'function'
            ? channelApi
            : liveProbe?.tavernHelperList?.find((item) => typeof item?.tavernHelper?.getVariables === 'function')
                ?.tavernHelper ||
              probe?.tavernHelperList?.find((item) => typeof item?.tavernHelper?.getVariables === 'function')
                ?.tavernHelper ||
              null;
        if (!api) return null;
        try {
          const vars = api.getVariables(scope);
          return isPlainObject(vars) ? vars : null;
        } catch (err) {
          console.warn('[floorWriteCoordinator] independent TavernHelper.getVariables readback warning:', err);
          return null;
        }
      };

      let mvuData = null;
      let thVars = null;

      if (via === 'mvu') {
        mvuData = tryReadMvu();
        if (isPlainObject(mvuData?.stat_data)) {
          statSources.push({ source: 'mvu', statData: mvuData.stat_data });
        }
        if (isMessageFloorScope && (hadChatVarStatBefore || isPlainObject(loc.bucket?.stat_data))) {
          statSources.push({ source: 'chat-variables', statData: loc.bucket?.stat_data ?? null });
        } else if (isChatScope && (hadChatMetaStatBefore || isPlainObject(loc.bucket?.stat_data))) {
          statSources.push({ source: 'chat-metadata-variables', statData: loc.bucket?.stat_data ?? null });
        }
      } else if (via === 'tavern-helper') {
        thVars = tryReadTh();
        if (isPlainObject(thVars?.stat_data)) {
          statSources.push({ source: 'tavern-helper', statData: thVars.stat_data });
        }
        if (isMessageFloorScope && (hadChatVarStatBefore || isPlainObject(loc.bucket?.stat_data))) {
          statSources.push({ source: 'chat-variables', statData: loc.bucket?.stat_data ?? null });
        } else if (isChatScope && (hadChatMetaStatBefore || isPlainObject(loc.bucket?.stat_data))) {
          statSources.push({ source: 'chat-metadata-variables', statData: loc.bucket?.stat_data ?? null });
        }
      } else if (via === 'chat-variables') {
        statSources.push({ source: 'chat-variables', statData: loc.bucket?.stat_data ?? null });
      } else if (via === 'chat-metadata-variables') {
        statSources.push({ source: 'chat-metadata-variables', statData: loc.bucket?.stat_data ?? null });
      }

      let extBucket = loc.bucket;
      if (!extBucket) {
        if (!thVars) thVars = tryReadTh();
        if (isPlainObject(thVars)) {
          extBucket = thVars;
        } else {
          if (!mvuData) mvuData = tryReadMvu();
          if (isPlainObject(mvuData)) extBucket = mvuData;
        }
      }

      return { statSources, extBucket };
    };

    const verifyReadbackOnce = (via, channelApi, restoreIfNeeded = true) => {
      if (target) {
        const check = verifyTarget(target, 'readback-check');
        if (!check.ok) {
          return { ok: false, stale: true, reason: check.reason };
        }
      }
      const { statSources, extBucket } = readIndependentSources(via, channelApi);
      if (statSources.length === 0) {
        return {
          ok: false,
          statOk: false,
          extOk: false,
          reason: '独立读回未能获取到目标作用域的 stat_data',
        };
      }
      for (const src of statSources) {
        const statCheck = verifyStatDataReadback(src.statData, expectedDiffs);
        if (!statCheck.ok) {
          return {
            ok: false,
            statOk: false,
            extOk: true,
            source: src.source,
            mismatches: statCheck.mismatches,
            reason: `独立读回未确认字段更新 (${src.source})`,
          };
        }
      }

      let extCheck = verifyPreservedExtensionKeys(extBucket, preservedNonMvuEntries);
      if (!extCheck.ok && restoreIfNeeded && extCheck.missingKeys.length > 0) {
        const restoreRes = restorePreservedExtensionKeysIfStripped(false);
        if (!restoreRes.ok) {
          return { ok: false, stale: true, reason: restoreRes.reason };
        }
        const reRead = readIndependentSources(via, channelApi);
        extCheck = verifyPreservedExtensionKeys(reRead.extBucket, preservedNonMvuEntries);
      }

      if (!extCheck.ok) {
        return {
          ok: false,
          statOk: true,
          extOk: false,
          extCheck,
          reason: '独立读回检测到非 MVU 扩展字段缺失或被改写',
        };
      }

      return {
        ok: true,
        statOk: true,
        extOk: true,
        readbackStat: statSources[0].statData,
      };
    };

    const isConfirmedUnchangedFromBefore = (via, channelApi) => {
      if (expectedDiffs.length === 0) return true;
      const { statSources } = readIndependentSources(via, channelApi);
      if (statSources.length === 0) return false;
      const beforeDiffs = expectedDiffs.map((d) => ({
        path: d.path,
        pathStr: d.pathStr,
        kind: d.oldValue === undefined ? 'delete' : 'set',
        oldValue: undefined,
        expectedValue: d.oldValue,
        allowAdditionalKeys: false,
      }));
      return statSources.every((src) => verifyStatDataReadback(src.statData, beforeDiffs).ok);
    };

    const verifyReadbackBounded = async (via, channelApi) => {
      let lastCheck = null;
      for (let i = 0; i < MVU_READBACK_BACKOFF_MS.length; i += 1) {
        const delayMs = MVU_READBACK_BACKOFF_MS[i];
        if (delayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, delayMs));
        }
        lastCheck = verifyReadbackOnce(via, channelApi, true);
        if (lastCheck.stale) {
          return {
            ok: false,
            status: 'needs_review',
            needsReview: true,
            stale: true,
            via,
            reason: `独立读回期间目标已切换：${lastCheck.reason}`,
            target: targetSummary,
            evidenceLevel: 'unconfirmed',
            recoverableSteps: [
              {
                step: 'recheck_origin_target',
                target: targetSummary,
                reason: lastCheck.reason,
              },
            ],
          };
        }
        if (lastCheck.ok) {
          return {
            ok: true,
            status: 'applied',
            via,
            bucket: mergedBucket,
            readbackStat: lastCheck.readbackStat,
            target: targetSummary,
            evidenceLevel: 'host-readback',
            recoverableSteps: [],
          };
        }
      }

      if (lastCheck?.statOk && lastCheck?.extOk === false) {
        return {
          ok: false,
          status: 'needs_review',
          needsReview: true,
          via,
          reason: lastCheck.reason || '原卡字段已更新，但扩展字段保护读回未通过',
          target: targetSummary,
          evidenceLevel: 'unconfirmed',
          recoverableSteps: [
            {
              step: 'restore_extension_keys',
              target: targetSummary,
              missingKeys: lastCheck.extCheck?.missingKeys || [],
            },
          ],
        };
      }

      return {
        ok: false,
        status: 'needs_review',
        needsReview: true,
        readbackUnconfirmed: true,
        via,
        reason: '原卡写入接口已返回，但独立读回未确认目标字段已更新',
        target: targetSummary,
        evidenceLevel: 'unconfirmed',
        recoverableSteps: [
          {
            step: 'readback_recheck',
            target: targetSummary,
          },
        ],
      };
    };

    const handleExplicitRejection = (via, channelApi, rawRet, isSchemaErr = false) => {
      if (target) {
        const postRejectCheck = verifyTarget(target, `post-write-rejected:${via}`);
        if (!postRejectCheck.ok) {
          return {
            ok: false,
            status: 'needs_review',
            needsReview: true,
            stale: true,
            ...(isSchemaErr ? { schemaRejected: true } : {}),
            via,
            reason: `写入接口拒绝且目标已变更：${postRejectCheck.reason}`,
            target: targetSummary,
            evidenceLevel: 'unconfirmed',
            recoverableSteps: [{ step: 'recheck_origin_target', target: targetSummary }],
          };
        }
      }
      const unchanged = isConfirmedUnchangedFromBefore(via, channelApi);
      const detailReason =
        (rawRet && typeof rawRet === 'object' && (rawRet.reason || rawRet.message)) ||
        (isSchemaErr ? '原卡结构校验拒绝写入' : '原卡写入接口明确返回失败');
      if (unchanged) {
        return {
          ok: false,
          status: 'failed',
          ...(isSchemaErr ? { schemaRejected: true } : {}),
          via,
          reason: String(detailReason),
          target: targetSummary,
          evidenceLevel: 'host-readback',
          recoverableSteps: [],
        };
      }
      return {
        ok: false,
        status: 'needs_review',
        needsReview: true,
        ...(isSchemaErr ? { schemaRejected: true } : {}),
        via,
        reason: `${detailReason}，但独立读回检测到目标字段可能已发生变化，请人工核对`,
        target: targetSummary,
        evidenceLevel: 'host-readback',
        recoverableSteps: [{ step: 'manual_recheck', target: targetSummary }],
      };
    };

    // -----------------------------------------------------------------------
    // Channel 1: Primary MVU (`Mvu.replaceMvuData`)
    // F01 rule #3: Once MVU exists & executes, NEVER fall through to a 2nd MVU
    // or downgrade to TavernHelper / direct bucket mutation!
    // -----------------------------------------------------------------------
    const usableMvuList = (probe?.mvuList || []).filter(
      (item) => item?.mvu && typeof item.mvu.replaceMvuData === 'function'
    );
    if (usableMvuList.length > 0) {
      const primaryMvu = usableMvuList[0].mvu;
      if (target) {
        const preCall = verifyTarget(target, 'pre-write:mvu');
        if (!preCall.ok) {
          return {
            ok: false,
            status: preCall.status || 'stale',
            stale: true,
            abortedBeforeWrite: true,
            via: 'none',
            reason: preCall.reason,
            target: targetSummary,
            evidenceLevel: 'none',
            recoverableSteps: [],
          };
        }
      }

      let mvuRet;
      try {
        mvuRet = await primaryMvu.replaceMvuData(clonePlainSafe(mergedBucket), scope);
      } catch (err) {
        console.warn('[floorWriteCoordinator] Mvu.replaceMvuData failed:', err);
        const postErrCheck = target ? verifyTarget(target, 'post-write-error:mvu') : { ok: true };
        const schemaErr = isSchemaValidationError(err);
        if (schemaErr) {
          return handleExplicitRejection('mvu', primaryMvu, err, true);
        }
        return {
          ok: false,
          status: 'needs_review',
          needsReview: true,
          ...(postErrCheck.ok ? {} : { stale: true }),
          via: 'mvu',
          error: String(err?.message || err || 'MVU 写入异常'),
          reason: postErrCheck.ok
            ? `原卡 MVU 写入抛出异常且结果不明，已禁止换通道或降级重写：${err?.message || '未知异常'}`
            : `原卡 MVU 写入异常且目标已变更（${postErrCheck.reason}），已禁止换通道或降级重写`,
          target: targetSummary,
          evidenceLevel: 'unconfirmed',
          recoverableSteps: [{ step: 'manual_recheck', target: targetSummary }],
        };
      }

      // Checkpoint 3: immediately verify target AFTER async MVU write returns!
      if (target) {
        const postWrite = verifyTarget(target, 'post-write:mvu');
        if (!postWrite.ok) {
          return {
            ok: false,
            status: 'needs_review',
            needsReview: true,
            stale: true,
            via: 'mvu',
            reason: `原卡异步写入返回后目标已切换，结果待核对：${postWrite.reason}`,
            target: targetSummary,
            evidenceLevel: 'unconfirmed',
            recoverableSteps: [{ step: 'recheck_origin_target', target: targetSummary }],
          };
        }
      }

      if (mvuRet === false || (mvuRet && typeof mvuRet === 'object' && mvuRet.ok === false)) {
        return handleExplicitRejection('mvu', primaryMvu, mvuRet, isSchemaValidationError(mvuRet));
      }

      // Checkpoint 4: restore non-MVU extension fields if upstream Mvu synchronously wrote a stripped projection
      const restoreSync = restorePreservedExtensionKeysIfStripped(true);
      if (!restoreSync.ok) {
        return {
          ok: false,
          status: 'needs_review',
          needsReview: true,
          stale: true,
          via: 'mvu',
          reason: `补回扩展字段前目标已切换：${restoreSync.reason}`,
          target: targetSummary,
          evidenceLevel: 'unconfirmed',
          recoverableSteps: [{ step: 'recheck_origin_target', target: targetSummary }],
        };
      }

      return await verifyReadbackBounded('mvu', primaryMvu);
    }

    // -----------------------------------------------------------------------
    // Channel 2/3: Fallback ONLY when confirmed host has NO usable MVU write API,
    // original op has NOT executed, target is still valid, and stat_data satisfies
    // 《道渊》 card schema / whitelist constraints (F01 rule #4 & R19).
    // -----------------------------------------------------------------------
    const fallbackSchemaCheck = validateCardStatDataForFallback(mergedBucket.stat_data, beforeStatSnapshot);
    if (!fallbackSchemaCheck.ok) {
      return {
        ok: false,
        status: 'failed',
        schemaRejected: true,
        abortedBeforeWrite: true,
        via: 'none',
        reason: fallbackSchemaCheck.reason,
        target: targetSummary,
        evidenceLevel: 'none',
        recoverableSteps: [],
      };
    }

    const usableThList = (probe?.tavernHelperList || []).filter(
      (item) =>
        item?.tavernHelper &&
        (typeof item.tavernHelper.replaceVariables === 'function' ||
          typeof item.tavernHelper.updateVariablesWith === 'function')
    );
    if (usableThList.length > 0) {
      const primaryTh = usableThList[0].tavernHelper;
      if (target) {
        const preCall = verifyTarget(target, 'pre-write:tavern-helper');
        if (!preCall.ok) {
          return {
            ok: false,
            status: preCall.status || 'stale',
            stale: true,
            abortedBeforeWrite: true,
            via: 'none',
            reason: preCall.reason,
            target: targetSummary,
            evidenceLevel: 'none',
            recoverableSteps: [],
          };
        }
      }

      let thRet;
      let usedUpdater = false;
      let updaterInvoked = false;
      let abortedInsideUpdater = false;
      let abortedInsideReason = '';
      try {
        if (typeof primaryTh.replaceVariables === 'function') {
          thRet = await primaryTh.replaceVariables(clonePlainSafe(mergedBucket), scope);
        } else {
          usedUpdater = true;
          thRet = await primaryTh.updateVariablesWith((curVars) => {
            if (target) {
              const syncCheck = verifyTarget(target, 'sync-callback:tavern-helper');
              if (!syncCheck.ok) {
                abortedInsideUpdater = true;
                abortedInsideReason = syncCheck.reason;
                return curVars;
              }
            }
            updaterInvoked = true;
            const baseVars = isPlainObject(curVars) ? clonePlainSafe(curVars) : clonePlainSafe(existingBucket);
            return typeof mergeFn === 'function'
              ? mergeFn(baseVars, cleanMvuPatch)
              : { ...baseVars, ...clonePlainSafe(cleanMvuPatch) };
          }, scope);
        }
      } catch (err) {
        console.warn('[floorWriteCoordinator] TavernHelper write failed:', err);
        const postErrCheck = target ? verifyTarget(target, 'post-write-error:tavern-helper') : { ok: true };
        return {
          ok: false,
          status: 'needs_review',
          needsReview: true,
          ...(postErrCheck.ok ? {} : { stale: true }),
          via: 'tavern-helper',
          error: String(err?.message || err || 'TavernHelper 写入异常'),
          reason: postErrCheck.ok
            ? `酒馆助手变量写入抛出异常且结果不明，已禁止降级强写：${err?.message || '未知异常'}`
            : `酒馆助手写入异常且目标已变更（${postErrCheck.reason}）`,
          target: targetSummary,
          evidenceLevel: 'unconfirmed',
          recoverableSteps: [{ step: 'manual_recheck', target: targetSummary }],
        };
      }

      if (abortedInsideUpdater) {
        return {
          ok: false,
          status: 'stale',
          stale: true,
          abortedBeforeWrite: true,
          via: 'tavern-helper',
          reason: abortedInsideReason || '酒馆助手更新回调执行前目标已切换',
          target: targetSummary,
          evidenceLevel: 'none',
          recoverableSteps: [],
        };
      }

      if (usedUpdater && !updaterInvoked) {
        return handleExplicitRejection(
          'tavern-helper',
          primaryTh,
          { reason: '酒馆助手 updateVariablesWith 未执行更新回调' },
          false
        );
      }

      if (target) {
        const postWrite = verifyTarget(target, 'post-write:tavern-helper');
        if (!postWrite.ok) {
          return {
            ok: false,
            status: 'needs_review',
            needsReview: true,
            stale: true,
            via: 'tavern-helper',
            reason: `酒馆助手写入返回后目标已切换，结果待核对：${postWrite.reason}`,
            target: targetSummary,
            evidenceLevel: 'unconfirmed',
            recoverableSteps: [{ step: 'recheck_origin_target', target: targetSummary }],
          };
        }
      }

      if (thRet === false || (thRet && typeof thRet === 'object' && thRet.ok === false)) {
        return handleExplicitRejection('tavern-helper', primaryTh, thRet, isSchemaValidationError(thRet));
      }

      const restoreSync = restorePreservedExtensionKeysIfStripped(true);
      if (!restoreSync.ok) {
        return {
          ok: false,
          status: 'needs_review',
          needsReview: true,
          stale: true,
          via: 'tavern-helper',
          reason: `补回扩展字段前目标已切换：${restoreSync.reason}`,
          target: targetSummary,
          evidenceLevel: 'unconfirmed',
          recoverableSteps: [{ step: 'recheck_origin_target', target: targetSummary }],
        };
      }

      return await verifyReadbackBounded('tavern-helper', primaryTh);
    }

    if (isMessageFloorScope) {
      if (target) {
        const preCall = verifyTarget(target, 'pre-write:chat-variables');
        if (!preCall.ok) {
          return {
            ok: false,
            status: preCall.status || 'stale',
            stale: true,
            abortedBeforeWrite: true,
            via: 'none',
            reason: preCall.reason,
            target: targetSummary,
            evidenceLevel: 'none',
            recoverableSteps: [],
          };
        }
      }
      const liveCtx = getCtx() || ctx;
      const msg = Array.isArray(liveCtx?.chat) ? liveCtx.chat[scope.message_id] : null;
      if (msg && typeof msg === 'object') {
        const swipeId =
          target && Number.isInteger(target.swipeId)
            ? target.swipeId
            : getActiveSwipeIdSafe(msg);
        if (!Array.isArray(msg.variables)) msg.variables = [];
        msg.variables[swipeId] = clonePlainSafe(mergedBucket);
        return await verifyReadbackBounded('chat-variables', null);
      }
    }

    if (isChatScope) {
      if (target) {
        const preCall = verifyTarget(target, 'pre-write:chat-metadata-variables');
        if (!preCall.ok) {
          return {
            ok: false,
            status: preCall.status || 'stale',
            stale: true,
            abortedBeforeWrite: true,
            via: 'none',
            reason: preCall.reason,
            target: targetSummary,
            evidenceLevel: 'none',
            recoverableSteps: [],
          };
        }
      }
      const liveCtx = getCtx() || ctx;
      if (isPlainObject(liveCtx?.chatMetadata)) {
        liveCtx.chatMetadata.variables = clonePlainSafe(mergedBucket);
        return await verifyReadbackBounded('chat-metadata-variables', null);
      }
    }

    return {
      ok: false,
      status: 'failed',
      abortedBeforeWrite: true,
      via: 'none',
      bucket: mergedBucket,
      reason: '宿主未提供可用的原卡变量写入通道',
      target: targetSummary,
      evidenceLevel: 'none',
      recoverableSteps: [],
    };
  }

  // -------------------------------------------------------------------------
  // P0-05: Unified Lingxi Immediate Whisper & Retry-Save Without Re-Generation
  // -------------------------------------------------------------------------

  async function resolveVertexHeadersForWhisper(cfg, fetchImpl, timeoutMs, signal) {
    const headers = { 'Content-Type': 'application/json' };
    if (cfg.vertexAuthMode === 'express') {
      if (cfg.apiKey) headers['x-goog-api-key'] = cfg.apiKey;
      return headers;
    }
    if (cfg.vertexAuthType === 'access-token') {
      const tok = cfg.vertexAccessToken || cfg.apiKey;
      if (!tok) throw new Error('Vertex AI GCP 模式缺少 Access Token 或反代密钥');
      if (/^ya29\.|^Bearer\s+/i.test(tok) || cfg.vertexAccessToken) {
        headers.Authorization = /^Bearer\s+/i.test(tok) ? tok : `Bearer ${tok}`;
      } else {
        headers['x-goog-api-key'] = tok;
      }
      return headers;
    }
    if (!cfg.vertexServiceAccountJson) {
      throw new Error('请先配置 Vertex Service Account JSON 或切换为 Access Token / Express 模式');
    }
    const sa = parseVertexServiceAccountJson(cfg.vertexServiceAccountJson);
    const cacheKey = `${sa.clientEmail}::${sa.tokenUri}`;
    const now = Date.now();
    if (cachedVertexToken.key === cacheKey && cachedVertexToken.token && cachedVertexToken.expiresAtMs - now > 120_000) {
      headers.Authorization = `Bearer ${cachedVertexToken.token}`;
      return headers;
    }
    const minted = await mintVertexOAuthAccessTokenFromServiceAccount(sa, {
      fetchImpl,
      nowSec: Math.floor(now / 1000),
      timeoutMs: Math.min(25_000, timeoutMs),
    });
    const accessToken = String(minted?.accessToken || '').trim();
    if (!accessToken) throw new Error('Vertex OAuth2 未返回有效 access_token');
    cachedVertexToken = {
      key: cacheKey,
      token: accessToken,
      expiresAtMs: now + Math.max(300, Number(minted?.expiresIn) || 3600) * 1000,
    };
    headers.Authorization = `Bearer ${accessToken}`;
    return headers;
  }

  async function dispatchDirectImmediateWhisperRequest(extraCfg, messages, timeoutMs, signal) {
    const fetchImpl =
      typeof deps.fetchImpl === 'function'
        ? deps.fetchImpl
        : typeof globalThis.fetch === 'function'
          ? (...args) => globalThis.fetch(...args)
          : null;
    if (!fetchImpl) {
      throw new Error('当前运行环境不支持 fetch 请求');
    }

    // Strict Gemini/Vertex & OpenAI trailing prefill guard: NEVER end with assistant/model turn!
    const cleanMessages = (Array.isArray(messages) ? messages : []).filter((m) => m && String(m.content || '').trim());
    while (cleanMessages.length > 1) {
      const tailRole = String(cleanMessages[cleanMessages.length - 1]?.role || '').toLowerCase();
      if (tailRole === 'assistant' || tailRole === 'model') {
        cleanMessages.pop();
      } else {
        break;
      }
    }

    const runFetchWithAbort = async (url, init) => {
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      let timedOut = false;
      let manualAborted = false;
      const onExtAbort = () => {
        manualAborted = true;
        try {
          ctrl?.abort('manual-abort');
        } catch (abortErr) {
          console.warn('[floorWriteCoordinator] immediate controller abort warning:', abortErr);
        }
      };
      if (signal) {
        if (signal.aborted) {
          const err = new Error('已手动中止灵汐即刻回应');
          err.name = 'ManualAbortError';
          err.isManualAbort = true;
          throw err;
        }
        signal.addEventListener?.('abort', onExtAbort, { once: true });
      }
      const timer = setTimeout(() => {
        timedOut = true;
        try {
          ctrl?.abort('timeout');
        } catch (timeoutAbortErr) {
          console.warn('[floorWriteCoordinator] immediate timeout abort warning:', timeoutAbortErr);
        }
      }, timeoutMs);
      try {
        return await fetchImpl(url, { ...init, signal: ctrl ? ctrl.signal : undefined });
      } catch (err) {
        if (manualAborted || signal?.aborted) {
          const abortErr = new Error('已手动中止灵汐即刻回应');
          abortErr.name = 'ManualAbortError';
          abortErr.isManualAbort = true;
          throw abortErr;
        }
        if (timedOut) {
          throw new Error(`灵汐即刻回应请求超时 (${Math.round(timeoutMs / 1000)}s)`);
        }
        throw err;
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener?.('abort', onExtAbort);
      }
    };

    const provider = extraCfg.provider;
    if (provider === 'gemini' || provider === 'vertex') {
      const vertexOpts = {
        vertexAuthMode: extraCfg.vertexAuthMode,
        vertexProjectId: extraCfg.vertexProjectId,
        vertexLocation: extraCfg.vertexLocation,
      };
      if (provider === 'vertex' && vertexOpts.vertexAuthMode === 'gcp' && !vertexOpts.vertexProjectId && extraCfg.vertexServiceAccountJson) {
        try {
          const parsedSa = parseVertexServiceAccountJson(extraCfg.vertexServiceAccountJson);
          if (parsedSa?.projectId) vertexOpts.vertexProjectId = parsedSa.projectId;
        } catch (saErr) {
          void saErr; // Handled by endpoint validation below
        }
      }
      const endpoints = buildProviderEndpoints(
        provider,
        extraCfg.baseUrl,
        extraCfg.model || DEFAULT_VERTEX_MODEL,
        vertexOpts
      );
      if (!endpoints.chatUrl) {
        throw new Error('副模型接口地址 Base URL 或 Vertex Project ID 未配置');
      }
      const headers =
        provider === 'vertex'
          ? await resolveVertexHeadersForWhisper(extraCfg, fetchImpl, timeoutMs, signal)
          : {
              'Content-Type': 'application/json',
              ...(extraCfg.apiKey ? { 'x-goog-api-key': extraCfg.apiKey } : {}),
            };
      const normalized = normalizeMessagesForGeminiOrVertex(cleanMessages);
      const contents = normalized.endedWithModelTurn
        ? normalized.contents.slice(0, -1)
        : normalized.contents;
      const payload = {
        contents,
        generationConfig: { temperature: 0.65 },
        safetySettings: provider === 'vertex' ? VERTEX_SAFETY_OFF : GEMINI_SAFETY_OFF,
      };
      if (normalized.systemInstruction) {
        if (provider === 'vertex') payload.systemInstruction = normalized.systemInstruction;
        else payload.system_instruction = normalized.systemInstruction;
      }
      const res = await runFetchWithAbort(endpoints.chatUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const detail = (await res.text().catch(() => '')).slice(0, 180);
        throw new Error(`${provider === 'vertex' ? 'Vertex AI' : 'Gemini'} 接口返回 HTTP ${res.status}${detail ? `：${detail}` : ''}`);
      }
      const json = await res.json();
      return {
        text: extractTextFromProviderJson(provider, json),
        channel: `extra-api:${provider}`,
      };
    }

    // OpenAI-compatible provider
    const endpoints = buildProviderEndpoints('openai', extraCfg.baseUrl, extraCfg.model);
    if (!endpoints.chatUrl) throw new Error('OpenAI 兼容接口 Base URL 未配置');
    if (!extraCfg.model) throw new Error('请先填写副模型名称');
    const headers = { 'Content-Type': 'application/json' };
    if (extraCfg.apiKey) headers.Authorization = `Bearer ${extraCfg.apiKey}`;
    const res = await runFetchWithAbort(endpoints.chatUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: extraCfg.model,
        temperature: 0.65,
        messages: cleanMessages,
      }),
    });
    if (!res.ok) {
      const detail = (await res.text().catch(() => '')).slice(0, 180);
      throw new Error(`OpenAI 兼容接口返回 HTTP ${res.status}${detail ? `：${detail}` : ''}`);
    }
    const json = await res.json();
    return {
      text: extractTextFromProviderJson('openai', json),
      channel: 'extra-api:openai',
    };
  }

  async function runImmediateLingxiWhisper({ whisperText, chatId, floorIdx, swipeId } = {}) {
    if (destroyed) {
      return { ok: false, status: 'stale', modelReplied: false, reason: '宿主适配器已销毁' };
    }
    const extraEngine = deps.getExtraApiEngine?.();
    const inFlightSet = deps.inFlightImmediateWidgets;
    const isBusyRunning = Boolean(
      extraEngine?.isRunning?.() ||
        deps.getSilentController?.() ||
        (inFlightSet && inFlightSet.size > 0)
    );
    if (isBusyRunning) {
      const reason = '当前已有推演或灵汐回应正在进行中，请稍候或先中止当前请求';
      return { ok: false, status: 'blocked', blocked: true, busy: true, modelReplied: false, reason };
    }

    const cleanWhisperText = String(whisperText ?? '').trim();
    if (!cleanWhisperText) {
      return { ok: false, status: 'blocked', blocked: true, modelReplied: false, reason: '传音内容为空' };
    }

    const stContext = getCtx();
    const snap = deps.getSnapshot?.() || {};
    if (!snap.activeOnDaoyuan) {
      return { ok: false, status: 'blocked', blocked: true, modelReplied: false, reason: '当前非《道渊》角色卡会话' };
    }

    const pf = snap.fateState?.parallelFloorState || deps.getFortuneAccess?.()?.getParallelFloorState?.() || null;
    const resolvedChatId =
      chatId !== undefined && chatId !== null && String(chatId).trim() !== ''
        ? String(chatId).trim()
        : pf?.chatId || resolveChatId(stContext);
    const resolvedFloorIdx = Number.isInteger(floorIdx)
      ? floorIdx
      : Number.isInteger(pf?.floorIdx)
        ? pf.floorIdx
        : undefined;
    const resolvedSwipeId = Number.isInteger(swipeId)
      ? swipeId
      : Number.isInteger(pf?.swipeId)
        ? pf.swipeId
        : undefined;

    const probe = resolveProbe();
    const req = buildImmediateLingxiWhisperMessages({
      promptManager: deps.getPromptConfig?.() || snap.settings?.promptManager || null,
      statData: snap.statData || {},
      sidecarData: snap.sidecarData || {},
      parallelFloorState: pf,
      stContext,
      chat: stContext?.chat,
      chatId: resolvedChatId,
      floorIdx: resolvedFloorIdx,
      swipeId: resolvedSwipeId,
      whisperText: cleanWhisperText,
      activeOnDaoyuan: snap.activeOnDaoyuan !== false,
      mvuExtraAnalysisLock: isLocalExtraLocked(),
      mvuGlobal: probe.primaryMvu || null,
    });

    if (!req?.ok) {
      return {
        ok: false,
        status: 'blocked',
        blocked: true,
        modelReplied: false,
        reason: req?.reason || '当前楼层状态暂不可发起灵汐即刻回应',
      };
    }

    const capturedTarget = captureTarget({
      scopeType: 'message',
      ctx: stContext,
      chat: stContext?.chat,
      chatId: req.origin.chatId,
      floorIdx: req.origin.floorIdx,
      swipeId: req.origin.swipeId,
    });

    // Ensure no trailing assistant/model prefill in messages or orderedPrompts (Gemini/Vertex anti-400 redline)
    const safeMessages = (Array.isArray(req.messages) ? req.messages : []).filter(
      (m) => m && String(m.content || '').trim()
    );
    while (safeMessages.length > 1) {
      const r = String(safeMessages[safeMessages.length - 1]?.role || '').toLowerCase();
      if (r === 'assistant' || r === 'model') safeMessages.pop();
      else break;
    }

    const settings = deps.getSettings?.() || snap.settings || {};
    const extraCfg = normalizeExtraApiConfig(settings.extraApi);
    const timeoutMs = Math.min(180_000, Math.max(15_000, (Number(extraCfg.timeoutSec) || 120) * 1000));
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;

    inFlightSet?.add(IMMEDIATE_WHISPER_LOCK_KEY);
    deps.setSilentController?.(ctrl);
    emitExtraStatus({
      state: 'running',
      running: true,
      phase: 'lingxi-immediate',
      message: '灵汐正在识海中凝神回应…',
    });

    let rawReply = '';
    let usedChannel = 'st-native';
    try {
      if (extraCfg.enabled && extraCfg.provider !== 'st-native') {
        const directRes = await dispatchDirectImmediateWhisperRequest(
          extraCfg,
          safeMessages,
          timeoutMs,
          ctrl?.signal || null
        );
        rawReply = String(directRes?.text ?? '');
        usedChannel = directRes?.channel || `extra-api:${extraCfg.provider}`;
      } else {
        const th = probe.primaryTavernHelper || deps.win?.TavernHelper || null;
        const silentRes = await invokeSilentStGeneration({
          messages: safeMessages,
          tavernHelper: th,
          stContext: getCtx() || stContext,
          timeoutMs,
          signal: ctrl?.signal || null,
        });
        rawReply = String(silentRes?.text ?? '');
        usedChannel = silentRes?.channel || 'st-native';
      }
    } catch (err) {
      const isAbort = Boolean(err?.isManualAbort || err?.name === 'ManualAbortError' || ctrl?.signal?.aborted);
      const reason = isAbort
        ? '已手动中止灵汐即刻回应'
        : String(err?.message || '灵汐即刻回应请求失败');
      emitExtraStatus({
        state: isAbort ? 'aborted' : 'error',
        running: false,
        phase: '',
        message: reason,
      });
      return {
        ok: false,
        status: isAbort ? 'blocked' : 'failed',
        aborted: isAbort,
        modelReplied: false,
        reason,
        target: summarizeTargetForResult(capturedTarget),
        channel: usedChannel,
      };
    } finally {
      if (deps.getSilentController?.() === ctrl) {
        deps.setSilentController?.(null);
      }
      inFlightSet?.delete(IMMEDIATE_WHISPER_LOCK_KEY);
    }

    const postCtx = getCtx();
    const targetCheckBeforeAccept = verifyTarget(capturedTarget, 'immediate-reply');
    const accepted = req.acceptReply(rawReply, {
      stContext: postCtx,
      chat: postCtx?.chat,
      chatId: resolveChatId(postCtx),
    });

    if (!targetCheckBeforeAccept.ok || !accepted?.ok || accepted.stale || accepted.dropped) {
      const staleFlag = Boolean(!targetCheckBeforeAccept.ok || accepted?.stale || accepted?.dropped);
      const reason =
        (!targetCheckBeforeAccept.ok && targetCheckBeforeAccept.reason) ||
        accepted?.reason ||
        '会话、楼层或分支已切换，已安全丢弃迟到的灵汐即刻回应';
      emitExtraStatus({
        state: staleFlag ? 'aborted' : 'error',
        running: false,
        phase: '',
        message: reason,
      });
      return {
        ok: false,
        status: staleFlag ? 'stale' : 'failed',
        stale: staleFlag,
        dropped: Boolean(accepted?.dropped || !targetCheckBeforeAccept.ok),
        modelReplied: Boolean(String(rawReply || '').trim()),
        replyText: accepted?.lingxiReply?.line || '',
        reason,
        target: summarizeTargetForResult(capturedTarget),
        channel: usedChannel,
      };
    }

    const postSnap = deps.getSnapshot?.() || snap;
    const postPf = postSnap.fateState?.parallelFloorState || deps.getFortuneAccess?.()?.getParallelFloorState?.() || pf;
    const replyText = String(accepted.lingxiReply?.line || '').trim();

    if (typeof postPf?.ingestReplyXmlAndPatch !== 'function') {
      const reason = '未检测到平行楼层写入通道，灵汐回应已暂存可重试保存';
      emitExtraStatus({ state: 'error', running: false, phase: '', message: reason });
      return {
        ok: false,
        status: 'failed',
        modelReplied: true,
        replyText,
        lingxiReply: accepted.lingxiReply,
        savedReplyForRetry: {
          dyScene: accepted.dyScene,
          dyPatch: accepted.dyPatch,
          whisperText: cleanWhisperText,
          replyText,
          target: capturedTarget,
        },
        reason,
        target: summarizeTargetForResult(capturedTarget),
        channel: usedChannel,
      };
    }

    let writeRes = null;
    try {
      writeRes = await postPf.ingestReplyXmlAndPatch(
        { dyScene: accepted.dyScene, dyPatch: accepted.dyPatch },
        {
          ctx: postCtx,
          chat: postCtx?.chat,
          chatId: capturedTarget.chatId,
          floorIdx: capturedTarget.floorIdx,
          swipeId: capturedTarget.swipeId,
          channel: 'immediate',
          userWhisper: cleanWhisperText,
          capturedTarget,
        }
      );
    } catch (writeErr) {
      writeRes = {
        ok: false,
        status: 'failed',
        reason: String(writeErr?.message || '写入当层平行变量异常'),
      };
    }

    if (!writeRes?.ok) {
      const reason = writeRes?.reason || '灵汐已回应，但当层变量保存未确认，可免重生成直接重试保存';
      emitExtraStatus({ state: 'error', running: false, phase: '', message: reason });
      return {
        ok: false,
        status: writeRes?.status || 'failed',
        needsReview: Boolean(writeRes?.status === 'needs_review' || writeRes?.needsReview),
        stale: Boolean(writeRes?.status === 'stale' || writeRes?.stale),
        blocked: Boolean(writeRes?.status === 'blocked' || writeRes?.blocked),
        modelReplied: true,
        replyText,
        lingxiReply: accepted.lingxiReply,
        savedReplyForRetry: {
          dyScene: accepted.dyScene,
          dyPatch: accepted.dyPatch,
          whisperText: cleanWhisperText,
          replyText,
          target: capturedTarget,
        },
        reason,
        target: summarizeTargetForResult(capturedTarget),
        channel: usedChannel,
      };
    }

    emitExtraStatus({
      state: 'ok',
      running: false,
      phase: '',
      lastRunAt: Date.now(),
      message: '灵汐已回应，当层变量已更新',
    });

    return {
      ok: true,
      status: writeRes.status || 'applied',
      evidenceLevel: writeRes.evidenceLevel || 'host-readback',
      modelReplied: true,
      replyText,
      lingxiReply: accepted.lingxiReply,
      dyScene: accepted.dyScene,
      dyPatch: accepted.dyPatch,
      whisperText: cleanWhisperText,
      lingxi: writeRes.lingxi || null,
      qiyun: writeRes.qiyun || null,
      target: writeRes.target || summarizeTargetForResult(capturedTarget),
      channel: usedChannel,
    };
  }

  async function retrySaveImmediateLingxiWhisper(savedPayload) {
    if (destroyed) {
      return { ok: false, status: 'stale', modelReplied: true, reason: '宿主适配器已销毁' };
    }
    if (!savedPayload || typeof savedPayload !== 'object' || (!savedPayload.dyScene && !savedPayload.dyPatch)) {
      return { ok: false, status: 'failed', modelReplied: false, reason: '缺少可恢复保存的灵汐回应载荷' };
    }

    const rawTarget = savedPayload.target;
    const liveCtx = getCtx();
    const liveChatId = resolveChatId(liveCtx);
    const targetChatId = String(rawTarget?.chatId || liveChatId || 'default').trim() || 'default';
    const targetFloorIdx = Number.isInteger(rawTarget?.floorIdx) ? rawTarget.floorIdx : -1;
    const targetSwipeId = Number.isInteger(rawTarget?.swipeId) ? rawTarget.swipeId : 0;

    if (liveCtx) {
      if (liveChatId !== targetChatId) {
        return {
          ok: false,
          status: 'stale',
          stale: true,
          modelReplied: true,
          replyText: savedPayload.replyText || '',
          savedReplyForRetry: savedPayload,
          reason: `当前聊天（${liveChatId}）与原回应所属聊天（${targetChatId}）不一致，请切回原聊天后重试保存`,
        };
      }
      const liveChat = Array.isArray(liveCtx.chat) ? liveCtx.chat : null;
      if (liveChat && (targetFloorIdx < 0 || targetFloorIdx >= liveChat.length)) {
        return {
          ok: false,
          status: 'stale',
          stale: true,
          modelReplied: true,
          replyText: savedPayload.replyText || '',
          savedReplyForRetry: savedPayload,
          reason: '原回应目标楼层已不存在，无法写入当前楼层',
        };
      }
      const liveMsg = liveChat ? liveChat[targetFloorIdx] : null;
      if (rawTarget?.msgRef && liveMsg && liveMsg !== rawTarget.msgRef) {
        return {
          ok: false,
          status: 'stale',
          stale: true,
          modelReplied: true,
          replyText: savedPayload.replyText || '',
          savedReplyForRetry: savedPayload,
          reason: '原回应目标楼层消息已被替换，已拒绝跨消息覆盖',
        };
      }
      if (liveMsg && getActiveSwipeIdSafe(liveMsg) !== targetSwipeId) {
        return {
          ok: false,
          status: 'stale',
          stale: true,
          modelReplied: true,
          replyText: savedPayload.replyText || '',
          savedReplyForRetry: savedPayload,
          reason: '当前回复分支已切换，请切回原回复分支后再重试保存',
        };
      }
    }

    const freshTarget = captureTarget({
      scopeType: 'message',
      ctx: liveCtx,
      chat: liveCtx?.chat,
      chatId: targetChatId,
      floorIdx: targetFloorIdx,
      swipeId: targetSwipeId,
      msgRef: rawTarget?.msgRef || null,
    });

    const snap = deps.getSnapshot?.() || {};
    const pf = snap.fateState?.parallelFloorState || deps.getFortuneAccess?.()?.getParallelFloorState?.() || null;
    if (typeof pf?.ingestReplyXmlAndPatch !== 'function') {
      return {
        ok: false,
        status: 'failed',
        modelReplied: true,
        replyText: savedPayload.replyText || '',
        savedReplyForRetry: savedPayload,
        reason: '当前未激活有效的平行楼层写入通道',
      };
    }

    let writeRes = null;
    try {
      writeRes = await pf.ingestReplyXmlAndPatch(
        { dyScene: savedPayload.dyScene, dyPatch: savedPayload.dyPatch },
        {
          ctx: liveCtx,
          chat: liveCtx?.chat,
          chatId: targetChatId,
          floorIdx: targetFloorIdx,
          swipeId: targetSwipeId,
          channel: 'immediate',
          userWhisper: String(savedPayload.whisperText || ''),
          capturedTarget: freshTarget,
        }
      );
    } catch (err) {
      writeRes = {
        ok: false,
        status: 'failed',
        reason: String(err?.message || '重试保存异常'),
      };
    }

    if (!writeRes?.ok) {
      return {
        ok: false,
        status: writeRes?.status || 'failed',
        needsReview: Boolean(writeRes?.status === 'needs_review' || writeRes?.needsReview),
        stale: Boolean(writeRes?.status === 'stale' || writeRes?.stale),
        blocked: Boolean(writeRes?.status === 'blocked' || writeRes?.blocked),
        modelReplied: true,
        replyText: savedPayload.replyText || '',
        savedReplyForRetry: savedPayload,
        reason: writeRes?.reason || '重试保存仍未确认，原回应已保留',
      };
    }

    return {
      ok: true,
      status: writeRes.status || 'applied',
      evidenceLevel: writeRes.evidenceLevel || 'host-readback',
      modelReplied: true,
      replyText: savedPayload.replyText || '',
      whisperText: savedPayload.whisperText || '',
      lingxi: writeRes.lingxi || null,
      qiyun: writeRes.qiyun || null,
      target: writeRes.target || summarizeTargetForResult(freshTarget),
    };
  }

  // -------------------------------------------------------------------------
  // P1-03 + PLAN v2 Supplement F05/F09: Dual-Channel Main-Turn Whisper Claiming
  // & Strictly Token-Paired Auto Extra-API Orchestration (delegated to lingxiTurnCoordinator)
  // -------------------------------------------------------------------------

  function claimMainTurnWhisper(claimOpts = {}) {
    const ctx = getCtx();
    const cleanChatId =
      claimOpts?.chatId !== undefined && String(claimOpts.chatId).trim() !== ''
        ? String(claimOpts.chatId).trim()
        : resolveChatId(ctx);
    return pmClaimMainTurnWhisper({
      ...claimOpts,
      chatId: cleanChatId,
    });
  }

  function restoreMainTurnWhisper(restoreOpts = {}) {
    const ctx = getCtx();
    const cleanChatId =
      restoreOpts?.chatId !== undefined && String(restoreOpts.chatId).trim() !== ''
        ? String(restoreOpts.chatId).trim()
        : resolveChatId(ctx);
    return pmRestoreMainTurnWhisper({
      ...restoreOpts,
      chatId: cleanChatId,
    });
  }

  function restoreInFlightLingxiWhisper(chatId, restoreOpts = {}) {
    const cleanChatId =
      chatId !== undefined && chatId !== null && String(chatId).trim() !== ''
        ? String(chatId).trim()
        : resolveChatId(getCtx());
    return pmRestoreInFlightLingxiWhisper(cleanChatId, restoreOpts);
  }

  function recordPairedExtraClaimIfPresent(_chatId) {
    // F05: Tokenless fallback caching (`lastPairedExtraClaim`) is intentionally abolished.
    // Pairing MUST always carry an explicit `turnToken` from the originating main turn.
  }

  async function runPairedOrManualExtraAnalysis(runOpts = {}, runnerFn) {
    const ctx = getCtx();
    const activeChatId =
      runOpts?.chatId !== undefined && String(runOpts.chatId).trim() !== ''
        ? String(runOpts.chatId).trim()
        : resolveChatId(ctx);
    return executePairedOrManualExtraAnalysis({
      chatId: activeChatId,
      runOpts,
      runnerFn,
      notifyHost: deps.notifyHost,
    });
  }

  const turnCoordinator = {
    WHISPER_TURN_STATES,
    claimMainTurnWhisper,
    restoreMainTurnWhisper,
    restoreInFlightLingxiWhisper,
    isolateInFlightLingxiWhisper,
    bindTurnWhisperTarget,
    getWhisperTurnRecordByToken,
    markTurnWhisperNeedsReview,
    getInFlightLingxiWhisperRecord,
  };

  async function commitReprocessVariables({ probe, ctx, chatId, targetIdx, swipeId, targetMsg, nextMvuData } = {}) {
    const reprocessTarget = captureTarget({
      scopeType: 'message',
      ctx,
      chat: ctx?.chat,
      chatId,
      floorIdx: targetIdx,
      swipeId,
      msgRef: targetMsg,
    });
    const chatSyncTarget = deriveChatSyncTarget(reprocessTarget);
    let syncedChatScope = false;
    const coordRes = await executeCoordinatedWrite({
      target: reprocessTarget,
      allowDuringReprocess: true,
      performLocked: async ({ target, targetSummary }) => {
        deps.enterSelfMutate?.(false);
        let writeMsgRes = { ok: false, status: 'failed' };
        try {
          writeMsgRes = await writeMvuScopeUnlocked(
            probe,
            ctx,
            { type: 'message', message_id: targetIdx },
            nextMvuData,
            target
          );
          if (!writeMsgRes.ok) return writeMsgRes;
          if (deps.isMvuSyncToChatEnabled?.(ctx, deps.win, probe)) {
            // Checkpoint 5: verify original target & derived chat sync target BEFORE syncing chat-level variables!
            const preChatOriginCheck = verifyTarget(target, 'pre-chat-sync');
            const preChatScopeCheck = verifyTarget(chatSyncTarget, 'pre-chat-sync');
            if (!preChatOriginCheck.ok || !preChatScopeCheck.ok) {
              const staleReason = (!preChatOriginCheck.ok && preChatOriginCheck.reason) || preChatScopeCheck.reason;
              return {
                ok: false,
                status: 'needs_review',
                needsReview: true,
                stale: true,
                partialSuccess: true,
                messageWriteApplied: true,
                chatSyncApplied: false,
                syncedChatScope: false,
                via: writeMsgRes.via,
                reason: `主消息重算已写入，但同步聊天级变量前目标已切换：${staleReason}`,
                target: targetSummary,
                evidenceLevel: 'partial-host-readback',
                recoverableSteps: [
                  {
                    step: 'sync_chat_variables',
                    scope: { type: 'chat' },
                    target: targetSummary,
                    reason: staleReason,
                  },
                ],
              };
            }
            const writeChatRes = await writeMvuScopeUnlocked(
              probe,
              ctx,
              { type: 'chat' },
              nextMvuData,
              chatSyncTarget
            );
            syncedChatScope = Boolean(writeChatRes.ok);
            if (!writeChatRes.ok) {
              return {
                ok: false,
                status: 'needs_review',
                needsReview: true,
                ...(writeChatRes.stale ? { stale: true } : {}),
                partialSuccess: true,
                messageWriteApplied: true,
                chatSyncApplied: false,
                syncedChatScope: false,
                via: writeMsgRes.via,
                chatSyncResult: writeChatRes,
                reason: `主消息重算已写入，但聊天级变量同步未确认：${writeChatRes.reason || writeChatRes.status}`,
                target: targetSummary,
                evidenceLevel: 'partial-host-readback',
                recoverableSteps: [
                  {
                    step: 'sync_chat_variables',
                    scope: { type: 'chat' },
                    target: targetSummary,
                    reason: writeChatRes.reason || '聊天级变量同步未确认',
                  },
                ],
              };
            }
          }
          return {
            ...writeMsgRes,
            messageWriteApplied: true,
            chatSyncApplied: syncedChatScope,
            syncedChatScope,
          };
        } finally {
          deps.exitSelfMutate?.(false, Boolean(writeMsgRes?.ok));
        }
      },
      afterLockReleased: async (res) => {
        if (res?.ok && verifyTarget(reprocessTarget, 'pre-broadcast').ok) {
          deps.emitMvuVariableUpdateEnded?.(probe, getCtx() || ctx, {
            scope: { type: 'message', message_id: targetIdx },
            source: 'daoyuan-reprocess',
          });
        }
      },
    });
    return { ...coordRes, syncedChatScope };
  }

  async function mutateStatDataViaMvu(mutatorFn, mutateOpts = {}) {
    if (isReprocessing()) {
      const reason = '正在重新处理本层变量，已安全拦截本次并发写入';
      deps.notifyHost?.('warning', reason);
      return {
        ok: false,
        status: 'blocked',
        blocked: true,
        abortedBeforeWrite: true,
        reason,
        target: null,
        evidenceLevel: 'none',
        recoverableSteps: [],
      };
    }
    const initialProbe = resolveProbe();
    const initialCtx = getCtx();
    const initialChat = Array.isArray(initialCtx?.chat) ? initialCtx.chat : [];
    const initialResolved = deps.resolveLatestValidFloorSnapshot?.(initialCtx, deps.win, initialProbe) || {
      latestValidIdx: -1,
    };

    if (deps.getFortuneAccess?.()?.hasInitialPlaceholder?.(initialChat, initialResolved.latestValidIdx)) {
      return {
        ok: false,
        status: 'blocked',
        blocked: true,
        abortedBeforeWrite: true,
        reason: '当前楼层只有初始变量，已暂停写入旧楼层。请等待原卡变量更新。',
        target: null,
        evidenceLevel: 'none',
        recoverableSteps: [],
      };
    }
    if (
      mutateOpts?.allowDuringCreation !== true &&
      deps.isOpeningCreationHeartbeatActive?.(initialCtx, initialResolved, deps.win)
    ) {
      const reason =
        '检测到开局创角面板仍在配置中，请先点击「开启仙途」完成创角后再抽取或发放气运与物品，以免被创角界面覆盖';
      deps.notifyHost?.('warning', reason);
      return {
        ok: false,
        status: 'blocked',
        blocked: true,
        abortedBeforeWrite: true,
        creationActive: true,
        reason,
        target: null,
        evidenceLevel: 'none',
        recoverableSteps: [],
      };
    }

    let writeScope = null;
    let capturedTarget = null;
    if (initialResolved.latestValidIdx >= 0) {
      const targetFloorBucket = deps.readFullMvuBucketAtFloor?.(
        initialCtx,
        initialProbe,
        initialResolved.latestValidIdx
      );
      if (targetFloorBucket && deps.hasValidDaoyuanProtagonistStat?.(targetFloorBucket.stat_data)) {
        writeScope = { type: 'message', message_id: initialResolved.latestValidIdx };
        capturedTarget = captureTarget({
          scopeType: 'message',
          ctx: initialCtx,
          chat: initialChat,
          floorIdx: initialResolved.latestValidIdx,
        });
      }
    }
    if (!writeScope) {
      const chatBucket = deps.readRawVariableBucketAtScope?.(initialCtx, initialProbe, { type: 'chat' });
      if (chatBucket && chatBucket.stat_data) {
        writeScope = { type: 'chat' };
        capturedTarget = captureTarget({ scopeType: 'chat', ctx: initialCtx });
      } else if (initialChat.length === 0) {
        const latestBucket = deps.readRawVariableBucketAtScope?.(initialCtx, initialProbe, {
          type: 'message',
          message_id: 'latest',
        });
        if (latestBucket && latestBucket.stat_data) {
          writeScope = { type: 'message', message_id: 'latest' };
          capturedTarget = captureTarget({
            scopeType: 'message',
            ctx: initialCtx,
            chat: initialChat,
            allowLatestEmptyChat: true,
          });
        }
      }
    }

    if (writeScope && capturedTarget) {
      const silentHudRefresh = mutateOpts?.silentHudRefresh === true;
      const chatSyncTarget = deriveChatSyncTarget(capturedTarget);
      let broadcastRes = { emitted: false, bus: 'none', count: 0 };
      let committedStat = null;

      const coordRes = await executeCoordinatedWrite({
        target: capturedTarget,
        performLocked: async ({ target, targetSummary }) => {
          const liveCtx = getCtx() || initialCtx;
          const liveProbe = resolveProbe();
          const freshBucket =
            writeScope.type === 'message' && Number.isInteger(writeScope.message_id)
              ? deps.readFullMvuBucketAtFloor?.(liveCtx, liveProbe, writeScope.message_id)
              : deps.readRawVariableBucketAtScope?.(liveCtx, liveProbe, writeScope);
          if (!freshBucket || !freshBucket.stat_data) {
            return {
              ok: false,
              status: 'failed',
              abortedBeforeWrite: true,
              reason: '当前楼层尚无有效 MVU stat_data 快照',
              target: targetSummary,
              evidenceLevel: 'none',
              recoverableSteps: [],
            };
          }
          const nextMvuPatch = {
            stat_data: deps.mutateStatDataSafe(clonePlainSafe(freshBucket.stat_data) || {}, mutatorFn),
            schema:
              freshBucket.schema !== undefined && freshBucket.schema !== null && freshBucket.schema !== ''
                ? freshBucket.schema
                : deps.defaultSchemaSentinel || '没有用别管这个',
          };

          deps.enterSelfMutate?.(silentHudRefresh);
          let writeRes = { ok: false, status: 'failed', via: 'none' };
          let syncedChatScope = false;
          try {
            writeRes = await writeMvuScopeUnlocked(liveProbe, liveCtx, writeScope, nextMvuPatch, target);
            if (
              writeRes.ok &&
              writeScope.type === 'message' &&
              deps.isMvuSyncToChatEnabled?.(liveCtx, deps.win, liveProbe)
            ) {
              // Checkpoint 5: verify original captured target & derived chat sync target BEFORE syncing chat variables!
              const preChatOriginCheck = verifyTarget(target, 'pre-chat-sync');
              const preChatScopeCheck = verifyTarget(chatSyncTarget, 'pre-chat-sync');
              if (!preChatOriginCheck.ok || !preChatScopeCheck.ok) {
                const staleReason = (!preChatOriginCheck.ok && preChatOriginCheck.reason) || preChatScopeCheck.reason;
                writeRes = {
                  ok: false,
                  status: 'needs_review',
                  needsReview: true,
                  stale: true,
                  partialSuccess: true,
                  messageWriteApplied: true,
                  chatSyncApplied: false,
                  syncedChatScope: false,
                  via: writeRes.via,
                  reason: `主消息原卡变量已更新，但同步聊天级变量前目标已切换：${staleReason}`,
                  target: targetSummary,
                  evidenceLevel: 'partial-host-readback',
                  recoverableSteps: [
                    {
                      step: 'sync_chat_variables',
                      scope: { type: 'chat' },
                      target: targetSummary,
                      reason: staleReason,
                    },
                  ],
                };
              } else {
                const chatSyncCtx = getCtx() || liveCtx;
                const chatSyncProbe = resolveProbe();
                const writeChatRes = await writeMvuScopeUnlocked(
                  chatSyncProbe,
                  chatSyncCtx,
                  { type: 'chat' },
                  nextMvuPatch,
                  chatSyncTarget
                );
                syncedChatScope = Boolean(writeChatRes.ok);
                if (!writeChatRes.ok) {
                  writeRes = {
                    ok: false,
                    status: 'needs_review',
                    needsReview: true,
                    ...(writeChatRes.stale ? { stale: true } : {}),
                    partialSuccess: true,
                    messageWriteApplied: true,
                    chatSyncApplied: false,
                    syncedChatScope: false,
                    via: writeRes.via,
                    chatSyncResult: writeChatRes,
                    reason: `主消息原卡变量已更新，但聊天级变量同步未确认：${writeChatRes.reason || writeChatRes.status}`,
                    target: targetSummary,
                    evidenceLevel: 'partial-host-readback',
                    recoverableSteps: [
                      {
                        step: 'sync_chat_variables',
                        scope: { type: 'chat' },
                        target: targetSummary,
                        reason: writeChatRes.reason || '聊天级变量同步未确认',
                      },
                    ],
                  };
                }
              }
            }
          } finally {
            deps.exitSelfMutate?.(silentHudRefresh, Boolean(writeRes.ok));
          }
          if (writeRes.ok) {
            const preLedgerCheck = verifyTarget(target, 'pre-ledger-commit');
            if (!preLedgerCheck.ok) {
              return {
                ...writeRes,
                ok: false,
                status: 'needs_review',
                needsReview: true,
                stale: true,
                reason: `提交账本前目标已切换：${preLedgerCheck.reason}`,
                target: targetSummary,
                evidenceLevel: 'unconfirmed',
                recoverableSteps: [{ step: 'recheck_origin_target', target: targetSummary }],
              };
            }
            if (typeof mutateOpts?.onBeforeLedgerCommit === 'function') {
              await mutateOpts.onBeforeLedgerCommit({
                target: targetSummary,
                statData: writeRes.readbackStat || nextMvuPatch.stat_data,
                verifyTarget: (phase = 'pre-ledger-commit') => verifyTarget(target, phase),
              });
            }
            committedStat = writeRes.readbackStat || nextMvuPatch.stat_data;
            return {
              ...writeRes,
              messageWriteApplied: true,
              chatSyncApplied: syncedChatScope,
              syncedChatScope,
              target: targetSummary,
            };
          }
          return { ...writeRes, target: targetSummary };
        },
        afterLockReleased: async (res) => {
          // Checkpoint 7: re-verify captured target before broadcasting MVU update events!
          if (
            res?.ok &&
            mutateOpts?.skipMvuBroadcast !== true &&
            verifyTarget(capturedTarget, 'pre-broadcast').ok
          ) {
            const liveCtx = getCtx() || initialCtx;
            const liveProbe = resolveProbe();
            broadcastRes = deps.emitMvuVariableUpdateEnded?.(liveProbe, liveCtx, {
              scope: writeScope,
              source: String(mutateOpts?.source || 'daoyuan-mvu-mutate'),
            }) || { emitted: false, bus: 'none', count: 0 };
          }
        },
      });

      if (coordRes?.ok && committedStat) {
        const normalizedNext = deps.normalizeStatDataTree(committedStat);
        const lazyWakePromise = verifyTarget(capturedTarget, 'pre-broadcast').ok
          ? deps.ensureUnlockedLazyWidgetsLoaded?.({
              statData: normalizedNext,
              reason: 'mvu-mutate',
            })
          : undefined;
        return {
          ok: true,
          status: coordRes.status || 'applied',
          reason: '',
          floorIdx: writeScope.type === 'message' && Number.isInteger(writeScope.message_id) ? writeScope.message_id : -1,
          scopeType: writeScope.type,
          via: coordRes.via || 'mvu',
          syncedChatScope: Boolean(coordRes.syncedChatScope),
          statData: normalizedNext,
          target: coordRes.target,
          evidenceLevel: coordRes.evidenceLevel || 'host-readback',
          recoverableSteps: Array.isArray(coordRes.recoverableSteps) ? coordRes.recoverableSteps : [],
          broadcast: broadcastRes,
          lazyWakePromise,
        };
      }
      if (coordRes && !coordRes.ok) {
        if (coordRes.reason) {
          if (deps.win?.toastr && typeof deps.win.toastr.warning === 'function') {
            deps.notifyHost?.('warning', coordRes.reason);
          } else {
            console.warn(`[floorWriteCoordinator] mutateStatDataViaMvu warning: ${coordRes.reason}`);
          }
        }
        return {
          ok: false,
          status: coordRes.status || 'failed',
          ...(coordRes.blocked ? { blocked: true } : {}),
          ...(coordRes.stale ? { stale: true } : {}),
          ...(coordRes.needsReview ? { needsReview: true } : {}),
          ...(coordRes.abortedBeforeWrite ? { abortedBeforeWrite: true } : {}),
          ...(coordRes.schemaRejected ? { schemaRejected: true } : {}),
          ...(coordRes.readbackUnconfirmed ? { readbackUnconfirmed: true } : {}),
          ...(coordRes.partialSuccess ? { partialSuccess: true } : {}),
          ...(coordRes.messageWriteApplied !== undefined ? { messageWriteApplied: coordRes.messageWriteApplied } : {}),
          ...(coordRes.chatSyncApplied !== undefined ? { chatSyncApplied: coordRes.chatSyncApplied } : {}),
          ...(coordRes.via ? { via: coordRes.via } : {}),
          ...(coordRes.error ? { error: coordRes.error } : {}),
          reason: coordRes.reason || '写入 MVU 变量失败',
          target: coordRes.target || summarizeTargetForResult(capturedTarget),
          evidenceLevel: coordRes.evidenceLevel || 'none',
          recoverableSteps: Array.isArray(coordRes.recoverableSteps) ? coordRes.recoverableSteps : [],
        };
      }
    }

    const hasAnyBridge =
      initialProbe.mvuList.some(({ mvu }) => typeof mvu?.replaceMvuData === 'function') ||
      initialProbe.tavernHelperList.some(({ tavernHelper }) => typeof tavernHelper?.replaceVariables === 'function');
    const reason = hasAnyBridge
      ? '当前楼层尚无有效 MVU stat_data 快照'
      : '未检测到 Mvu 接口，无法写入 stat_data';
    deps.notifyHost?.('warning', reason);
    return {
      ok: false,
      status: 'failed',
      abortedBeforeWrite: true,
      reason,
      target: summarizeTargetForResult(capturedTarget),
      evidenceLevel: 'none',
      recoverableSteps: [],
    };
  }

  function emitExtraStatus(nextStatus) {
    if (typeof deps.emitExtraApiStatus === 'function') {
      deps.emitExtraApiStatus(nextStatus);
      return;
    }
    const listeners = deps.extraApiStatusListeners;
    if (!listeners) return;
    for (const cb of listeners) {
      try {
        cb(nextStatus);
      } catch (err) {
        console.warn('[floorWriteCoordinator] extraApiStatusListener warning:', err);
      }
    }
  }

  function buildMainTurnPromptClaimOpts(evData, turnOpts, rawExtraApi) {
    const extraCfg = normalizeExtraApiConfig(rawExtraApi);
    const isPreview = Boolean(evData?.dryRun || evData?.isPreview || turnOpts?.isPreview || turnOpts?.dryRun);
    const reqKind = String(turnOpts?.kind || evData?.type || 'normal').toLowerCase();
    const allowWhisperClaim =
      turnOpts?.allowWhisperClaim !== undefined
        ? Boolean(turnOpts.allowWhisperClaim)
        : !evData?.quiet_prompt && !evData?.isQuiet && (!reqKind || reqKind === 'normal');
    return {
      extraApiEnabled: Boolean(extraCfg.enabled),
      extraAutoParseEnabled: extraCfg.autoParseOnMissing !== false,
      isPreview,
      dryRun: isPreview,
      allowWhisperClaim,
      turnToken: String(turnOpts?.turnToken || evData?.__dyqTurnToken || ''),
      userMsgRef: turnOpts?.userMsgRef || null,
    };
  }

  function finalizeMainTurnPromptInjection(injectedCount, ctx, isPreview) {
    const activeChatId = resolveChatId(ctx);
    if (injectedCount?.then) {
      return injectedCount.then((c) => {
        if (!isPreview) recordPairedExtraClaimIfPresent(activeChatId);
        return { injectedCount: c, skipped: false };
      });
    }
    if (!isPreview) recordPairedExtraClaimIfPresent(activeChatId);
    return { injectedCount, skipped: false };
  }

  return {
    hostId,
    observeLiveTarget,
    invalidateTargetEpoch,
    markDestroyed,
    getTargetEpoch: () => targetEpoch,
    captureTarget,
    verifyTarget,
    isExternalBusy,
    waitForExternalIdle,
    executeCoordinatedWrite,
    readCompleteScopeBucketForMerge,
    writeMvuScopeUnlocked,
    commitReprocessVariables,
    mutateStatDataViaMvu,
    runImmediateLingxiWhisper,
    retrySaveImmediateLingxiWhisper,
    claimMainTurnWhisper,
    restoreMainTurnWhisper,
    restoreInFlightLingxiWhisper,
    recordPairedExtraClaimIfPresent,
    buildMainTurnPromptClaimOpts,
    finalizeMainTurnPromptInjection,
    runPairedOrManualExtraAnalysis,
    turnCoordinator,
  };
}
