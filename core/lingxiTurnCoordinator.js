/**
 * Unified Lingxi Turn Whisper State Machine & Main-Turn Event Coordinator
 * (`core/lingxiTurnCoordinator.js`).
 *
 * Pure browser-native ES Module (zero third-party dependencies).
 * Implements PLAN v2 Supplement F05, F06 & F09:
 *  - Unified whisper lifecycle:
 *      `queued` -> `inFlight` -> `dispatched` -> `resultReceived` -> `consumed`
 *      with explicit exception states `restored`, `needs_review`, and `isolated`.
 *  - Per-chat non-overwriting active turn protection: claiming a new turn while an
 *    unfinished turn exists leaves the old record intact and keeps new whispers queued.
 *  - Strict token-bound pairing for `extra-api` (tokenless/manual/preview/immediate
 *    requests NEVER read, steal, restore, or clear a paired turn's whisper).
 *  - Concurrent & late dual-event deduplication (`MESSAGE_RECEIVED`, `GENERATION_ENDED`,
 *    `onMvuEnded` at 0/420/580ms+) keyed by `(chatId, turnToken)` and floor target.
 *  - `MESSAGE_EDITED` lifecycle handling: ignores unrelated historic edits, restores
 *    claimed-but-unsent turns once, and never auto-restores already-dispatched turns.
 */

export const WHISPER_TURN_STATES = Object.freeze({
  QUEUED: 'queued',
  IN_FLIGHT: 'inFlight',
  DISPATCHED: 'dispatched',
  RESULT_RECEIVED: 'resultReceived',
  CONSUMED: 'consumed',
  RESTORED: 'restored',
  NEEDS_REVIEW: 'needs_review',
  ISOLATED: 'isolated',
});

export const IN_FLIGHT_WHISPER_TTL_MS = 30 * 60 * 1000;
const MAX_TRACKED_TURN_RECORDS = 128;
const MAX_RESTORED_TURN_KEYS = 128;

/** @type {Map<string, Array<{ text: string, queuedAt: number, meta: Record<string, any> }>>} */
const queuedWhispersByChat = new Map();

/** @type {Map<string, any>} */
const activeTurnRecordByChat = new Map();

/** @type {Map<string, any>} */
const turnRecordsByKey = new Map();

/** @type {Map<string, { chatId: string, turnToken: string, dispatchId: string }>} */
const activePairedExtraByChat = new Map();

/** @type {Map<string, { dispatchId: string, startedAt: number }>} */
const activeDispatchByTurnKey = new Map();

/** @type {Set<string>} */
const restoredTurnKeys = new Set();

let dispatchIdSeq = 0;

export function normalizeWhisperChatId(chatId) {
  return String(chatId || 'default').trim() || 'default';
}

function makeTurnKey(chatId, turnToken) {
  const cid = normalizeWhisperChatId(chatId);
  const tok = String(turnToken || '').trim();
  return tok ? `${cid}::${tok}` : '';
}

function pruneBoundedMap(map, maxSize) {
  while (map.size > maxSize) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

function rememberRestoredKey(chatId, turnToken) {
  const key = makeTurnKey(chatId, turnToken);
  if (!key) return;
  restoredTurnKeys.add(key);
  while (restoredTurnKeys.size > MAX_RESTORED_TURN_KEYS) {
    const oldest = restoredTurnKeys.values().next().value;
    if (oldest === undefined) break;
    restoredTurnKeys.delete(oldest);
  }
}

function isUnfinishedActiveState(status) {
  return (
    status === WHISPER_TURN_STATES.IN_FLIGHT ||
    status === WHISPER_TURN_STATES.DISPATCHED ||
    status === WHISPER_TURN_STATES.RESULT_RECEIVED
  );
}

function isolateExpiredRecordIfNeeded(cleanChatId, rec) {
  if (!rec) return null;
  if (Date.now() - (rec.handedOffAt || 0) > IN_FLIGHT_WHISPER_TTL_MS) {
    // 30-min TTL only isolates/cleans stale associations; NEVER auto-restores for duplicate send.
    rec.status = WHISPER_TURN_STATES.ISOLATED;
    rec.isolatedAt = Date.now();
    rec.isolatedReason = 'ttl-expired';
    if (activeTurnRecordByChat.get(cleanChatId) === rec) {
      activeTurnRecordByChat.delete(cleanChatId);
    }
    const key = makeTurnKey(cleanChatId, rec.turnToken);
    if (key) activeDispatchByTurnKey.delete(key);
    const paired = activePairedExtraByChat.get(cleanChatId);
    if (paired && paired.turnToken === rec.turnToken) {
      activePairedExtraByChat.delete(cleanChatId);
    }
    return null;
  }
  return rec;
}

export function queueLingxiWhisper(chatId, text, meta = {}) {
  const cleanChatId = normalizeWhisperChatId(chatId);
  const cleanText = String(text ?? '').trim();
  if (!cleanText) {
    return { ok: false, chatId: cleanChatId, text: '', count: 0 };
  }
  const list = queuedWhispersByChat.get(cleanChatId) || [];
  list.push({
    text: cleanText,
    queuedAt: Date.now(),
    meta: meta && typeof meta === 'object' ? { ...meta } : {},
  });
  if (list.length > 3) {
    list.splice(0, list.length - 3);
  }
  queuedWhispersByChat.set(cleanChatId, list);
  return {
    ok: true,
    chatId: cleanChatId,
    text: list.map((item) => item.text).join('\n'),
    count: list.length,
  };
}

export function peekLingxiWhisper(chatId) {
  const cleanChatId = normalizeWhisperChatId(chatId);
  const list = queuedWhispersByChat.get(cleanChatId);
  if (!Array.isArray(list) || list.length === 0) return '';
  return list.map((item) => item.text).join('\n');
}

export function getLingxiWhisperQueueState(chatId) {
  const cleanChatId = normalizeWhisperChatId(chatId);
  const list = queuedWhispersByChat.get(cleanChatId) || [];
  return {
    chatId: cleanChatId,
    count: list.length,
    text: list.map((item) => item.text).join('\n'),
    items: list.map((item) => ({ ...item, meta: { ...item.meta } })),
  };
}

export function consumeLingxiWhisper(chatId) {
  const cleanChatId = normalizeWhisperChatId(chatId);
  const text = peekLingxiWhisper(cleanChatId);
  queuedWhispersByChat.delete(cleanChatId);
  return text;
}

export function getInFlightLingxiWhisperRecord(chatId, turnToken = '') {
  const cleanChatId = normalizeWhisperChatId(chatId);
  const cleanTok = String(turnToken || '').trim();
  if (cleanTok) {
    const key = makeTurnKey(cleanChatId, cleanTok);
    const byKey = turnRecordsByKey.get(key);
    if (!byKey) return null;
    const live = isolateExpiredRecordIfNeeded(cleanChatId, byKey);
    if (!live || !isUnfinishedActiveState(live.status) || !live.text) return null;
    return live;
  }
  const rec = activeTurnRecordByChat.get(cleanChatId);
  if (!rec || !rec.text) return null;
  const live = isolateExpiredRecordIfNeeded(cleanChatId, rec);
  if (!live || !isUnfinishedActiveState(live.status)) return null;
  return live;
}

export function getWhisperTurnRecordByToken(chatId, turnToken) {
  const key = makeTurnKey(chatId, turnToken);
  if (!key) return null;
  const rec = turnRecordsByKey.get(key) || null;
  if (rec && isUnfinishedActiveState(rec.status)) {
    isolateExpiredRecordIfNeeded(normalizeWhisperChatId(chatId), rec);
  }
  return rec;
}

export function setActivePairedExtraWhisperTurn({ chatId, turnToken = '', dispatchId = '' } = {}) {
  const cleanChatId = normalizeWhisperChatId(chatId);
  const cleanToken = String(turnToken || '').trim();
  if (!cleanToken) return false;
  activePairedExtraByChat.set(cleanChatId, {
    chatId: cleanChatId,
    turnToken: cleanToken,
    dispatchId: String(dispatchId || '').trim(),
  });
  return true;
}

export function clearActivePairedExtraWhisperTurn(chatId = null, dispatchId = '') {
  if (chatId === null || chatId === undefined) {
    activePairedExtraByChat.clear();
    return;
  }
  const cleanChatId = normalizeWhisperChatId(chatId);
  const cleanDispatchId = String(dispatchId || '').trim();
  if (cleanDispatchId) {
    const cur = activePairedExtraByChat.get(cleanChatId);
    if (cur && cur.dispatchId && cur.dispatchId !== cleanDispatchId) {
      return;
    }
  }
  activePairedExtraByChat.delete(cleanChatId);
}

export function getActivePairedExtraWhisperTurn(chatId) {
  return activePairedExtraByChat.get(normalizeWhisperChatId(chatId)) || null;
}

/**
 * Claims queued whispers (`queued -> inFlight`) for a confirmed normal main-chat turn.
 * F05 rule: When an unfinished turn record already exists in `chatId` (different token),
 * NEVER overwrite it — leave the old record intact and keep new whispers in `queued`.
 */
export function claimMainTurnWhisper({
  chatId,
  turnToken = '',
  userMsgRef = null,
  userFloorIdx = null,
  expectedReplyFloor = null,
  swipeId = null,
  assignToExtraApi = false,
  meta = {},
} = {}) {
  const cleanChatId = normalizeWhisperChatId(chatId);
  const cleanToken = String(turnToken || '').trim();
  const channel = assignToExtraApi ? 'extra-api' : 'main-chat';

  const existingActive = getInFlightLingxiWhisperRecord(cleanChatId);
  if (existingActive) {
    if (cleanToken && existingActive.turnToken === cleanToken) {
      return {
        ok: true,
        claimed: true,
        reused: true,
        status: existingActive.status,
        chatId: cleanChatId,
        turnToken: existingActive.turnToken,
        channel: existingActive.channel,
        text: existingActive.text,
      };
    }
    // F05: Active unfinished whisper exists in this chat -> NEVER overwrite it; keep new whispers queued!
    return {
      ok: false,
      claimed: false,
      blockedByActiveTurn: true,
      activeTurnToken: existingActive.turnToken || '',
      activeStatus: existingActive.status,
      chatId: cleanChatId,
      turnToken: cleanToken,
      channel,
      text: '',
      reason: '当前聊天尚有未完成的随轮传音，新传音已保留在待发队列中',
    };
  }

  const list = queuedWhispersByChat.get(cleanChatId);
  if (!Array.isArray(list) || list.length === 0) {
    return {
      ok: false,
      claimed: false,
      chatId: cleanChatId,
      turnToken: cleanToken,
      channel,
      text: '',
    };
  }

  const items = list.map((item) => ({
    text: item.text,
    queuedAt: item.queuedAt || Date.now(),
    meta: item.meta && typeof item.meta === 'object' ? { ...item.meta } : {},
  }));
  const text = items.map((item) => item.text).join('\n');
  queuedWhispersByChat.delete(cleanChatId);

  const rec = {
    chatId: cleanChatId,
    text,
    items,
    status: WHISPER_TURN_STATES.IN_FLIGHT,
    handedOffAt: Date.now(),
    turnToken: cleanToken,
    channel,
    userMsgRef: userMsgRef || null,
    userFloorIdx: Number.isInteger(userFloorIdx) ? userFloorIdx : null,
    expectedReplyFloor: Number.isInteger(expectedReplyFloor) ? expectedReplyFloor : null,
    assistantFloorIdx: null,
    assistantMsgRef: null,
    swipeId: Number.isInteger(swipeId) ? swipeId : null,
    targetEdited: false,
    recoveryReceipt: null,
    meta: meta && typeof meta === 'object' ? { ...meta } : {},
  };

  activeTurnRecordByChat.set(cleanChatId, rec);
  const key = makeTurnKey(cleanChatId, cleanToken);
  if (key) {
    turnRecordsByKey.set(key, rec);
    pruneBoundedMap(turnRecordsByKey, MAX_TRACKED_TURN_RECORDS);
  }

  return {
    ok: true,
    claimed: true,
    reused: false,
    status: rec.status,
    chatId: cleanChatId,
    turnToken: cleanToken,
    channel,
    text,
  };
}

export function bindTurnWhisperTarget({
  chatId,
  turnToken = '',
  assistantFloorIdx = null,
  assistantMsgRef = null,
  swipeId = null,
} = {}) {
  const rec = getInFlightLingxiWhisperRecord(chatId, turnToken);
  if (!rec) return null;
  if (Number.isInteger(assistantFloorIdx)) rec.assistantFloorIdx = assistantFloorIdx;
  if (assistantMsgRef && typeof assistantMsgRef === 'object') rec.assistantMsgRef = assistantMsgRef;
  if (Number.isInteger(swipeId)) rec.swipeId = swipeId;
  return rec;
}

export function markTurnWhisperDispatched(chatId, turnToken, dispatchId = '') {
  const cleanChatId = normalizeWhisperChatId(chatId);
  const cleanToken = String(turnToken || '').trim();
  const rec = getInFlightLingxiWhisperRecord(cleanChatId, cleanToken);
  if (!rec) return { ok: false, reason: 'no-active-record' };
  if (rec.status !== WHISPER_TURN_STATES.IN_FLIGHT) {
    return { ok: false, status: rec.status, reason: `cannot-dispatch-from-${rec.status}` };
  }
  rec.status = WHISPER_TURN_STATES.DISPATCHED;
  rec.dispatchedAt = Date.now();
  rec.dispatchId = String(dispatchId || `disp_${++dispatchIdSeq}`);
  const key = makeTurnKey(cleanChatId, rec.turnToken);
  if (key) {
    activeDispatchByTurnKey.set(key, { dispatchId: rec.dispatchId, startedAt: rec.dispatchedAt });
  }
  return { ok: true, record: rec, dispatchId: rec.dispatchId };
}

export function markTurnWhisperResultReceived(chatId, turnToken, payload = {}) {
  const cleanChatId = normalizeWhisperChatId(chatId);
  const rec = getWhisperTurnRecordByToken(cleanChatId, turnToken) || getInFlightLingxiWhisperRecord(cleanChatId);
  if (!rec) return null;
  if (turnToken && rec.turnToken && rec.turnToken !== String(turnToken).trim()) return null;
  rec.status = WHISPER_TURN_STATES.RESULT_RECEIVED;
  rec.resultReceivedAt = Date.now();
  rec.recoveryReceipt = payload && typeof payload === 'object' ? { ...payload } : rec.recoveryReceipt;
  return rec;
}

export function markTurnWhisperNeedsReview(chatId, turnToken, receipt = null) {
  const cleanChatId = normalizeWhisperChatId(chatId);
  const rec = getWhisperTurnRecordByToken(cleanChatId, turnToken) || getInFlightLingxiWhisperRecord(cleanChatId);
  if (!rec) return null;
  if (turnToken && rec.turnToken && rec.turnToken !== String(turnToken).trim()) return null;
  rec.status = WHISPER_TURN_STATES.NEEDS_REVIEW;
  rec.needsReviewAt = Date.now();
  if (receipt && typeof receipt === 'object') {
    rec.recoveryReceipt = { ...(rec.recoveryReceipt || {}), ...receipt };
  }
  if (activeTurnRecordByChat.get(cleanChatId) === rec) {
    activeTurnRecordByChat.delete(cleanChatId);
  }
  const key = makeTurnKey(cleanChatId, rec.turnToken);
  if (key) activeDispatchByTurnKey.delete(key);
  return rec;
}

/**
 * Isolates an unfinished turn record (e.g., main-model reply omitted `<dy_scene><lingxi>`)
 * so the next turn NEVER cross-associates its `userText` and it NEVER auto-resends into `queued`.
 */
export function isolateInFlightLingxiWhisper(chatId, { channel = '', turnToken = '', reason = 'isolated' } = {}) {
  const cleanChatId = normalizeWhisperChatId(chatId);
  const cleanToken = String(turnToken || '').trim();
  const cleanChannel = String(channel || '').trim();
  const rec = getInFlightLingxiWhisperRecord(cleanChatId, cleanToken);
  if (!rec) {
    return { ok: false, isolated: false, chatId: cleanChatId };
  }
  if (cleanChannel && rec.channel && rec.channel !== cleanChannel) {
    return { ok: false, isolated: false, mismatchedChannel: true, chatId: cleanChatId };
  }
  if (cleanToken && rec.turnToken && rec.turnToken !== cleanToken) {
    return { ok: false, isolated: false, mismatchedToken: true, chatId: cleanChatId };
  }
  rec.status = WHISPER_TURN_STATES.ISOLATED;
  rec.isolatedAt = Date.now();
  rec.isolatedReason = String(reason || 'isolated');
  if (activeTurnRecordByChat.get(cleanChatId) === rec) {
    activeTurnRecordByChat.delete(cleanChatId);
  }
  const key = makeTurnKey(cleanChatId, rec.turnToken);
  if (key) activeDispatchByTurnKey.delete(key);
  const paired = activePairedExtraByChat.get(cleanChatId);
  if (paired && (!rec.turnToken || paired.turnToken === rec.turnToken)) {
    activePairedExtraByChat.delete(cleanChatId);
  }
  return {
    ok: true,
    isolated: true,
    chatId: cleanChatId,
    turnToken: rec.turnToken || cleanToken,
    text: rec.text,
  };
}

/**
 * Restores an UNSENT `inFlight` main-turn whisper back to `queued` ONCE for the matching `turnToken`.
 * F05/F09 rule: NEVER auto-restores a turn that is already `dispatched`, `resultReceived`, `consumed`,
 * or `needs_review` (unless `allowPreSendRevert === true` for an immediate pre-network skip).
 */
export function restoreMainTurnWhisper({
  chatId,
  turnToken = '',
  allowPreSendRevert = false,
  dispatchId = '',
} = {}) {
  const cleanChatId = normalizeWhisperChatId(chatId);
  const cleanToken = String(turnToken || '').trim();
  const turnKey = makeTurnKey(cleanChatId, cleanToken);
  if (turnKey && restoredTurnKeys.has(turnKey)) {
    return {
      ok: false,
      restored: false,
      alreadyRestored: true,
      chatId: cleanChatId,
      text: peekLingxiWhisper(cleanChatId),
    };
  }

  const rec = cleanToken
    ? turnRecordsByKey.get(turnKey) || activeTurnRecordByChat.get(cleanChatId)
    : activeTurnRecordByChat.get(cleanChatId);

  if (!rec || !rec.text) {
    return { ok: false, restored: false, chatId: cleanChatId, text: peekLingxiWhisper(cleanChatId) };
  }

  if (cleanToken && rec.turnToken && rec.turnToken !== cleanToken) {
    return {
      ok: false,
      restored: false,
      mismatchedToken: true,
      chatId: cleanChatId,
      text: peekLingxiWhisper(cleanChatId),
    };
  }

  // Only `inFlight` (or explicit pre-send revert matching exact dispatchId) may restore to `queued`!
  const canRevertPreSend =
    allowPreSendRevert &&
    rec.status === WHISPER_TURN_STATES.DISPATCHED &&
    (!dispatchId || !rec.dispatchId || rec.dispatchId === dispatchId);

  if (rec.status !== WHISPER_TURN_STATES.IN_FLIGHT && !canRevertPreSend) {
    return {
      ok: false,
      restored: false,
      blockedByState: true,
      status: rec.status,
      chatId: cleanChatId,
      turnToken: rec.turnToken || cleanToken,
      text: peekLingxiWhisper(cleanChatId),
    };
  }

  rec.status = WHISPER_TURN_STATES.RESTORED;
  rec.restoredAt = Date.now();
  if (activeTurnRecordByChat.get(cleanChatId) === rec) {
    activeTurnRecordByChat.delete(cleanChatId);
  }
  const recKey = makeTurnKey(cleanChatId, rec.turnToken || cleanToken);
  if (recKey) {
    activeDispatchByTurnKey.delete(recKey);
    rememberRestoredKey(cleanChatId, rec.turnToken || cleanToken);
  }
  const paired = activePairedExtraByChat.get(cleanChatId);
  if (paired && (!rec.turnToken || paired.turnToken === rec.turnToken)) {
    activePairedExtraByChat.delete(cleanChatId);
  }

  const newlyQueued = queuedWhispersByChat.get(cleanChatId) || [];
  const restoredItems =
    Array.isArray(rec.items) && rec.items.length > 0
      ? rec.items.map((item) => ({
          text: item.text,
          queuedAt: item.queuedAt || rec.handedOffAt || Date.now(),
          meta: item.meta && typeof item.meta === 'object' ? { ...item.meta, restored: true } : { restored: true },
        }))
      : [
          {
            text: rec.text,
            queuedAt: rec.handedOffAt || Date.now(),
            meta: rec.meta && typeof rec.meta === 'object' ? { ...rec.meta, restored: true } : { restored: true },
          },
        ];

  const merged = [...restoredItems, ...newlyQueued];
  queuedWhispersByChat.set(cleanChatId, merged);
  return {
    ok: true,
    restored: true,
    status: WHISPER_TURN_STATES.RESTORED,
    chatId: cleanChatId,
    turnToken: rec.turnToken || cleanToken,
    text: merged.map((item) => item.text).join('\n'),
  };
}

function matchesInFlightFilter(rec, filterOpts = {}) {
  if (!rec || !rec.text || !isUnfinishedActiveState(rec.status)) return false;
  const reqChannel = String(filterOpts?.channel || '').trim();
  if (reqChannel && rec.channel && rec.channel !== reqChannel) {
    return false;
  }
  const reqToken = String(filterOpts?.turnToken || '').trim();
  if (reqToken && rec.turnToken && rec.turnToken !== reqToken) {
    return false;
  }
  if (reqChannel === 'extra-api' && filterOpts?.requirePaired !== false) {
    const activePaired = getActivePairedExtraWhisperTurn(rec.chatId);
    const checkTok = reqToken || activePaired?.turnToken || '';
    if (!checkTok) {
      return false;
    }
    if (rec.turnToken && rec.turnToken !== checkTok) {
      return false;
    }
    if (!reqToken && (!activePaired || (rec.turnToken && activePaired.turnToken !== rec.turnToken))) {
      return false;
    }
  }
  return true;
}

export function peekInFlightLingxiWhisper(chatId, filterOpts = {}) {
  const reqToken = String(filterOpts?.turnToken || '').trim();
  const rec = getInFlightLingxiWhisperRecord(chatId, reqToken);
  if (!rec) return '';
  if (filterOpts && Object.keys(filterOpts).length > 0 && !matchesInFlightFilter(rec, filterOpts)) {
    return '';
  }
  return rec.text;
}

export function consumeInFlightLingxiWhisper(chatId, filterOpts = {}) {
  const cleanChatId = normalizeWhisperChatId(chatId);
  const reqToken = String(filterOpts?.turnToken || '').trim();
  const rec = getInFlightLingxiWhisperRecord(cleanChatId, reqToken);
  if (!rec) return '';
  if (filterOpts && Object.keys(filterOpts).length > 0 && !matchesInFlightFilter(rec, filterOpts)) {
    return '';
  }
  rec.status = WHISPER_TURN_STATES.CONSUMED;
  rec.consumedAt = Date.now();
  if (activeTurnRecordByChat.get(cleanChatId) === rec) {
    activeTurnRecordByChat.delete(cleanChatId);
  }
  const key = makeTurnKey(cleanChatId, rec.turnToken);
  if (key) activeDispatchByTurnKey.delete(key);
  const paired = activePairedExtraByChat.get(cleanChatId);
  if (paired && (!rec.turnToken || paired.turnToken === rec.turnToken)) {
    activePairedExtraByChat.delete(cleanChatId);
  }
  return rec.text;
}

export function clearInFlightLingxiWhisper(chatId = null, opts = {}) {
  if (chatId === null || chatId === undefined) {
    activeTurnRecordByChat.clear();
    turnRecordsByKey.clear();
    activePairedExtraByChat.clear();
    activeDispatchByTurnKey.clear();
    return;
  }
  const cleanChatId = normalizeWhisperChatId(chatId);
  const cleanToken = String(opts?.turnToken || '').trim();
  if (cleanToken) {
    const key = makeTurnKey(cleanChatId, cleanToken);
    const rec = turnRecordsByKey.get(key);
    if (rec) {
      rec.status = WHISPER_TURN_STATES.CONSUMED;
      if (activeTurnRecordByChat.get(cleanChatId) === rec) {
        activeTurnRecordByChat.delete(cleanChatId);
      }
    }
    activeDispatchByTurnKey.delete(key);
    const paired = activePairedExtraByChat.get(cleanChatId);
    if (paired && paired.turnToken === cleanToken) {
      activePairedExtraByChat.delete(cleanChatId);
    }
    return;
  }
  activeTurnRecordByChat.delete(cleanChatId);
  activePairedExtraByChat.delete(cleanChatId);
  const prefix = `${cleanChatId}::`;
  for (const k of Array.from(turnRecordsByKey.keys())) {
    if (k.startsWith(prefix)) turnRecordsByKey.delete(k);
  }
  for (const k of Array.from(activeDispatchByTurnKey.keys())) {
    if (k.startsWith(prefix)) activeDispatchByTurnKey.delete(k);
  }
}

export function clearLingxiWhisper(chatId = null) {
  if (chatId === null || chatId === undefined) {
    queuedWhispersByChat.clear();
    activeTurnRecordByChat.clear();
    turnRecordsByKey.clear();
    activePairedExtraByChat.clear();
    activeDispatchByTurnKey.clear();
    restoredTurnKeys.clear();
    return;
  }
  const cleanChatId = normalizeWhisperChatId(chatId);
  queuedWhispersByChat.delete(cleanChatId);
  clearInFlightLingxiWhisper(cleanChatId);
  const prefix = `${cleanChatId}::`;
  for (const key of Array.from(restoredTurnKeys)) {
    if (key.startsWith(prefix)) restoredTurnKeys.delete(key);
  }
}

/**
 * Coordinates paired vs manual/unpaired `extra-api` sidecar analysis execution.
 * F05 rules enforced:
 *  - Tokenless (`{ force: false }`) and manual (`{ force: true }`) calls NEVER read,
 *    bind, clear, or restore a paired turn's whisper.
 *  - Concurrent 0ms and late 580ms+ duplicate calls for the same `turnToken` safely skip
 *    without double-dispatching, early-restoring, or clearing the first call's active pairing.
 *  - External model execution transitions `inFlight -> dispatched -> resultReceived -> consumed`
 *    (or `needs_review` on save failure / unknown outcome, never restoring dispatched requests).
 */
export async function executePairedOrManualExtraAnalysis({
  chatId,
  runOpts = {},
  runnerFn,
  notifyHost = null,
} = {}) {
  const activeChatId = normalizeWhisperChatId(chatId);
  const isManualForce = Boolean(runOpts?.force);
  const explicitToken = String(runOpts?.pairedTurnToken || runOpts?.turnToken || '').trim();

  // Manual or tokenless calls NEVER bind, steal, clear, or restore paired turn whispers!
  if (isManualForce || !explicitToken) {
    const cleanOpts = {
      ...(runOpts && typeof runOpts === 'object' ? runOpts : {}),
      pairedTurnToken: '',
      turnToken: '',
      isManual: isManualForce,
      isUnpaired: !isManualForce,
    };
    return await runnerFn(cleanOpts);
  }

  const turnKey = makeTurnKey(activeChatId, explicitToken);
  const existingRec = getWhisperTurnRecordByToken(activeChatId, explicitToken);

  // If this exact turnToken is already dispatched or finished, safely skip duplicate events (R27 & R28)!
  if (activeDispatchByTurnKey.has(turnKey)) {
    return {
      ok: false,
      skipped: true,
      duplicateEvent: true,
      inProgress: true,
      reason: '本轮配对推演正在进行中，已安全跳过重复触发',
    };
  }
  if (
    existingRec &&
    (existingRec.status === WHISPER_TURN_STATES.CONSUMED ||
      existingRec.status === WHISPER_TURN_STATES.ISOLATED ||
      existingRec.status === WHISPER_TURN_STATES.RESTORED ||
      existingRec.status === WHISPER_TURN_STATES.NEEDS_REVIEW ||
      existingRec.status === WHISPER_TURN_STATES.RESULT_RECEIVED)
  ) {
    return {
      ok: false,
      skipped: true,
      duplicateEvent: true,
      alreadySettled: existingRec.status === WHISPER_TURN_STATES.CONSUMED,
      status: existingRec.status,
      reason: `本轮配对传音状态为 ${existingRec.status}，已安全跳过重复调度`,
    };
  }

  let boundPairedScope = false;
  let dispatchId = '';
  const activeRec = getInFlightLingxiWhisperRecord(activeChatId, explicitToken);

  if (
    activeRec &&
    activeRec.channel === 'extra-api' &&
    activeRec.turnToken === explicitToken &&
    activeRec.status === WHISPER_TURN_STATES.IN_FLIGHT
  ) {
    dispatchId = `disp_${Date.now()}_${++dispatchIdSeq}`;
    const dispRes = markTurnWhisperDispatched(activeChatId, explicitToken, dispatchId);
    if (!dispRes.ok) {
      return {
        ok: false,
        skipped: true,
        duplicateEvent: true,
        reason: '本轮配对传音已由其他事件接管，安全跳过',
      };
    }
    boundPairedScope = true;
    setActivePairedExtraWhisperTurn({
      chatId: activeChatId,
      turnToken: explicitToken,
      dispatchId,
    });
  }

  try {
    const nextOpts = boundPairedScope
      ? {
          ...(runOpts && typeof runOpts === 'object' ? runOpts : {}),
          pairedTurnToken: explicitToken,
          turnToken: explicitToken,
          dispatchId,
        }
      : {
          ...(runOpts && typeof runOpts === 'object' ? runOpts : {}),
          pairedTurnToken: '',
          turnToken: '',
          isUnpaired: true,
        };

    const res = await runnerFn(nextOpts);

    if (boundPairedScope) {
      const skippedBeforeSend = Boolean(
        res?.skipped &&
          !res?.modelReplied &&
          !res?.modelOk &&
          res?.status !== 'needs_review' &&
          !res?.inProgress
      );
      if (skippedBeforeSend) {
        const restored = restoreMainTurnWhisper({
          chatId: activeChatId,
          turnToken: explicitToken,
          allowPreSendRevert: true,
          dispatchId,
        });
        if (restored?.restored) {
          notifyHost?.('info', '本轮自动分神推演未执行，已将随轮传音安全恢复至待发暂存队列');
        }
      } else if (res?.ok && res?.floorOk !== false) {
        // Ensure consumed if floor write succeeded (idempotent if already consumed by ingestReplyXmlAndPatch)
        consumeInFlightLingxiWhisper(activeChatId, {
          channel: 'extra-api',
          turnToken: explicitToken,
          requirePaired: false,
        });
      } else if (res?.modelReplied || res?.modelOk) {
        // Model already replied, floor save failed/unconfirmed -> keep in resultReceived/needs_review, NEVER restore!
        markTurnWhisperNeedsReview(activeChatId, explicitToken, res.recoveryReceipt || {
          rawOutput: res.rawOutput || '',
          parsed: res.parsed || null,
          reason: res.reason || res.error || '',
        });
      } else if (res?.abortedBeforeDispatch === true) {
        restoreMainTurnWhisper({
          chatId: activeChatId,
          turnToken: explicitToken,
          allowPreSendRevert: true,
          dispatchId,
        });
      } else if (!res?.ok) {
        // External request was dispatched and outcome is unknown/failed -> needs_review, NEVER auto-resend!
        markTurnWhisperNeedsReview(activeChatId, explicitToken, {
          reason: res?.reason || res?.error || '外部副模型推演异常，结果待核对',
        });
      }
    }

    return res;
  } catch (err) {
    if (boundPairedScope) {
      markTurnWhisperNeedsReview(activeChatId, explicitToken, {
        reason: String(err?.message || '外部副模型推演抛出异常，结果待核对'),
      });
    }
    throw err;
  } finally {
    if (boundPairedScope) {
      activeDispatchByTurnKey.delete(turnKey);
      clearActivePairedExtraWhisperTurn(activeChatId, dispatchId);
    }
  }
}

/**
 * Creates a host-scoped main-turn auto-extra scheduler for `index.js` so `MESSAGE_RECEIVED`,
 * `GENERATION_ENDED`, `GENERATION_STOPPED`, `onMvuEnded`, `MESSAGE_EDITED`, `MESSAGE_SWIPED`,
 * `MESSAGE_DELETED`, and `CHAT_CHANGED` all converge on one canonical turn identity.
 */
export function createMainTurnEventScheduler() {
  /** @type {any} */
  let pendingPairedTurn = null;
  /** @type {Set<string>} */
  const scheduledFloorKeys = new Set();

  const makeFloorDedupKey = (chatId, floorIdx, swipeId, turnToken) => {
    const cid = normalizeWhisperChatId(chatId);
    if (turnToken) return `tok::${cid}::${turnToken}`;
    return `floor::${cid}::${floorIdx}::${Number.isInteger(swipeId) ? swipeId : 0}`;
  };

  function rememberScheduledKey(key) {
    scheduledFloorKeys.add(key);
    while (scheduledFloorKeys.size > MAX_TRACKED_TURN_RECORDS) {
      const oldest = scheduledFloorKeys.values().next().value;
      if (oldest === undefined) break;
      scheduledFloorKeys.delete(oldest);
    }
  }

  function registerPendingPairedTurn(turnInfo) {
    if (!turnInfo || !turnInfo.turnToken) return null;
    const normalizedChatId = normalizeWhisperChatId(turnInfo.normalizedChatId || turnInfo.chatId);
    const next = {
      rawChatId: turnInfo.rawChatId ?? turnInfo.chatId,
      normalizedChatId,
      turnToken: String(turnInfo.turnToken).trim(),
      whisperClaimed: Boolean(turnInfo.whisperClaimed),
      whisperRestored: Boolean(turnInfo.whisperRestored),
      userFloorIdx: Number.isInteger(turnInfo.userFloorIdx) ? turnInfo.userFloorIdx : null,
      userMsgRef: turnInfo.userMsgRef || null,
      floorIdx: Number.isInteger(turnInfo.floorIdx) ? turnInfo.floorIdx : null,
      swipeId: Number.isInteger(turnInfo.swipeId) ? turnInfo.swipeId : 0,
      msgRef: turnInfo.msgRef || null,
    };
    pendingPairedTurn = next;
    bindTurnWhisperTarget({
      chatId: normalizedChatId,
      turnToken: next.turnToken,
      assistantFloorIdx: next.floorIdx,
      assistantMsgRef: next.msgRef,
      swipeId: next.swipeId,
    });
    return next;
  }

  function getPendingPairedTurn() {
    return pendingPairedTurn;
  }

  function clearPendingPairedTurn(expectedToken = '') {
    if (!pendingPairedTurn) return null;
    if (expectedToken && pendingPairedTurn.turnToken !== expectedToken) return null;
    const prev = pendingPairedTurn;
    pendingPairedTurn = null;
    return prev;
  }

  /**
   * Determines whether a `MESSAGE_EDITED` event targets the currently bound turn (pending or active),
   * or an unrelated historic message that MUST NOT cancel or disturb the active task (F09 & R31).
   */
  function handleMessageEdited({ chatId, editedIdx, editedMsgRef = null } = {}) {
    const cleanChatId = normalizeWhisperChatId(chatId);
    const pending = pendingPairedTurn;
    const activeRec = getInFlightLingxiWhisperRecord(cleanChatId);

    const matchesPending = Boolean(
      pending &&
        pending.normalizedChatId === cleanChatId &&
        ((editedMsgRef && (pending.msgRef === editedMsgRef || pending.userMsgRef === editedMsgRef)) ||
          (Number.isInteger(editedIdx) &&
            ((Number.isInteger(pending.floorIdx) && pending.floorIdx === editedIdx) ||
              (Number.isInteger(pending.userFloorIdx) && pending.userFloorIdx === editedIdx))))
    );

    const matchesActiveRec = Boolean(
      activeRec &&
        ((editedMsgRef && (activeRec.assistantMsgRef === editedMsgRef || activeRec.userMsgRef === editedMsgRef)) ||
          (Number.isInteger(editedIdx) &&
            ((Number.isInteger(activeRec.assistantFloorIdx) && activeRec.assistantFloorIdx === editedIdx) ||
              (Number.isInteger(activeRec.userFloorIdx) && activeRec.userFloorIdx === editedIdx) ||
              (Number.isInteger(activeRec.expectedReplyFloor) && activeRec.expectedReplyFloor === editedIdx))))
    );

    if (!matchesPending && !matchesActiveRec) {
      return { matched: false, cancelTimer: false, restored: false, action: 'ignore_historic' };
    }

    const token = (matchesPending ? pending.turnToken : activeRec?.turnToken) || '';
    const rec = token ? getWhisperTurnRecordByToken(cleanChatId, token) : activeRec;
    const state = rec?.status || WHISPER_TURN_STATES.IN_FLIGHT;

    // 1. Claimed, NOT YET dispatched -> cancel pending dispatch & restore whisper ONCE!
    if (state === WHISPER_TURN_STATES.IN_FLIGHT) {
      if (matchesPending && pendingPairedTurn === pending) {
        pendingPairedTurn = null;
      }
      const res = restoreMainTurnWhisper({ chatId: cleanChatId, turnToken: token });
      return {
        matched: true,
        cancelTimer: true,
        restored: Boolean(res?.restored),
        action: 'restored',
        turnToken: token,
      };
    }

    // 2. Already dispatched to external model -> NEVER auto-restore / auto-resend!
    if (state === WHISPER_TURN_STATES.DISPATCHED) {
      if (rec) rec.targetEdited = true;
      return {
        matched: true,
        cancelTimer: false,
        restored: false,
        action: 'keep_dispatched',
        turnToken: token,
      };
    }

    // 3. Result received, awaiting save -> keep result awaiting target verify!
    if (state === WHISPER_TURN_STATES.RESULT_RECEIVED) {
      if (rec) rec.targetEdited = true;
      return {
        matched: true,
        cancelTimer: false,
        restored: false,
        action: 'keep_result',
        turnToken: token,
      };
    }

    // 4. Consumed / isolated / restored / needs_review -> keep record, never re-consume or double-restore!
    if (matchesPending && pendingPairedTurn === pending) {
      pendingPairedTurn = null;
    }
    return {
      matched: true,
      cancelTimer: false,
      restored: false,
      action: `keep_${state}`,
      turnToken: token,
    };
  }

  function hasAlreadyDispatchedTurn({ chatId, floorIdx, swipeId, turnToken }) {
    const key = makeFloorDedupKey(chatId, floorIdx, swipeId, turnToken);
    if (scheduledFloorKeys.has(key)) return true;
    if (turnToken) {
      const rec = getWhisperTurnRecordByToken(chatId, turnToken);
      if (
        rec &&
        rec.status !== WHISPER_TURN_STATES.IN_FLIGHT
      ) {
        return true;
      }
    }
    return false;
  }

  function markTurnDispatched({ chatId, floorIdx, swipeId, turnToken }) {
    const key = makeFloorDedupKey(chatId, floorIdx, swipeId, turnToken);
    rememberScheduledKey(key);
    if (pendingPairedTurn && turnToken && pendingPairedTurn.turnToken === turnToken) {
      pendingPairedTurn = null;
    }
  }

  function reset() {
    pendingPairedTurn = null;
    scheduledFloorKeys.clear();
  }

  return {
    registerPendingPairedTurn,
    getPendingPairedTurn,
    clearPendingPairedTurn,
    handleMessageEdited,
    hasAlreadyDispatchedTurn,
    markTurnDispatched,
    reset,
  };
}
