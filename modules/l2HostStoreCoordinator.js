/**
 * Per-adapter host identity, session partitioning, and awaitable save-confirmation
 * coordinator for Stage 1C L2 widgets. Pure browser ES module with zero circular imports.
 */

import { currentNativeChat, nativeDiskMetadata } from './tauriChat.js';

const L2_WIDGET_META_KEY = 'daoyuan_l2_widgets_v1';

let hostSeq = 0;
let sessionSymSeq = 0;
/** @type {Map<symbol, string>} */
const sessionSymbolIds = new Map();

export function sessionKeyOf(sessionId) {
  if (!sessionId) return '';
  if (typeof sessionId === 'symbol') {
    let id = sessionSymbolIds.get(sessionId);
    if (!id) {
      sessionSymSeq += 1;
      id = `sym_${sessionSymSeq}`;
      sessionSymbolIds.set(sessionId, id);
    }
    return id;
  }
  return String(sessionId).trim();
}

/** @type {WeakMap<Function, any>} */
const fnToHost = new WeakMap();
/** @type {WeakMap<object, { host: any, ctx: any, chatId: string, floor: string, swipe: string, sessionId: string }>} */
const statToHost = new WeakMap();
/** @type {Map<string, any>} */
const sessionToHost = new Map();
/** @type {Set<string>} */
const destroyedSessionIds = new Set();
/** @type {Map<string, { requestId: string, ts: number }>} */
const pendingImmediateReqByHostWidget = new Map();

function cleanStr(val, fallback = '') {
  if (val === undefined || val === null) return fallback;
  return String(val).trim();
}

function cloneSafe(val) {
  if (val === null || val === undefined || typeof val !== 'object') return val;
  return JSON.parse(JSON.stringify(val));
}

export function registerHostAdapterCapabilities({
  getStContext = null,
  getNativeChat = null,
  getActiveChatId = null,
  getL2WidgetState = null,
  setL2WidgetState = null,
} = {}) {
  hostSeq += 1;
  const hostRecord = {
    hostId: `host_${hostSeq}`,
    getNativeChat: typeof getNativeChat === 'function' ? getNativeChat : null,
    getStContext: typeof getStContext === 'function' ? getStContext : null,
    getActiveChatId: typeof getActiveChatId === 'function' ? getActiveChatId : null,
    getL2WidgetState: typeof getL2WidgetState === 'function' ? getL2WidgetState : null,
    setL2WidgetState: typeof setL2WidgetState === 'function' ? setL2WidgetState : null,
    destroyed: false,
    sessions: new Set(),
    activeDiskReads: new Set(),
  };
  if (hostRecord.getL2WidgetState) fnToHost.set(hostRecord.getL2WidgetState, hostRecord);
  if (hostRecord.setL2WidgetState) fnToHost.set(hostRecord.setL2WidgetState, hostRecord);
  return hostRecord;
}

export function destroyHostAdapterCapabilities(hostRecord) {
  if (!hostRecord || typeof hostRecord !== 'object') return false;
  hostRecord.destroyed = true;
  if (hostRecord.sessions instanceof Set) {
    for (const sid of hostRecord.sessions) {
      destroyedSessionIds.add(sid);
      if (sessionToHost.get(sid) === hostRecord) {
        sessionToHost.delete(sid);
      }
    }
    hostRecord.sessions.clear();
  }
  if (hostRecord.activeDiskReads instanceof Set) {
    for (const item of hostRecord.activeDiskReads) {
      try {
        item.ctrl?.abort?.('宿主适配器已销毁');
      } catch (err) {
        console.warn('[MysticEye] abort activeDiskRead on destroy warning:', err);
      }
    }
    hostRecord.activeDiskReads.clear();
  }
  const prefix = `${hostRecord.hostId}::`;
  for (const key of [...pendingImmediateReqByHostWidget.keys()]) {
    if (key.startsWith(prefix)) pendingImmediateReqByHostWidget.delete(key);
  }
  return true;
}

export function setPendingImmediateRequest(hostId, widgetId, requestId) {
  const h = cleanStr(hostId);
  const w = cleanStr(widgetId);
  if (!h || !w) return;
  const key = `${h}::${w}`;
  const req = cleanStr(requestId);
  if (!req) {
    pendingImmediateReqByHostWidget.delete(key);
    return;
  }
  pendingImmediateReqByHostWidget.set(key, { requestId: req, ts: Date.now() });
}

export function consumePendingImmediateRequest(hostId, widgetId) {
  const h = cleanStr(hostId);
  const w = cleanStr(widgetId);
  if (!h || !w) return '';
  const key = `${h}::${w}`;
  const entry = pendingImmediateReqByHostWidget.get(key);
  pendingImmediateReqByHostWidget.delete(key);
  if (!entry || Date.now() - entry.ts > 30_000) return '';
  return entry.requestId || '';
}

export function bindStatDataToHost(statData, hostRecord, extra = {}) {
  if (!statData || typeof statData !== 'object' || !hostRecord || hostRecord.destroyed) return;
  // Store a LIVE reference to `hostRecord` (NEVER shallow-copy `{ ...hostRecord }`),
  // so setting `hostRecord.destroyed = true` immediately invalidates every bound `statData`.
  statToHost.set(statData, {
    host: hostRecord,
    ctx: extra.ctx ?? hostRecord.getStContext?.() ?? null,
    chatId: cleanStr(extra.chatId),
    floor: extra.floor !== undefined ? String(extra.floor) : '',
    swipe: extra.swipe !== undefined ? String(extra.swipe) : '0',
    sessionId: sessionKeyOf(extra.sessionId),
  });
  if (extra.sessionId) {
    bindSessionToHost(sessionKeyOf(extra.sessionId), hostRecord);
  }
}

export function bindSessionToHost(sessionId, hostRecord) {
  const sid = sessionKeyOf(sessionId);
  if (!sid || !hostRecord || hostRecord.destroyed) return;
  sessionToHost.set(sid, hostRecord);
  hostRecord.sessions?.add?.(sid);
}

export function isHostDestroyedForStore(hostStore = null, statData = null, sessionId = '') {
  if (hostStore && typeof hostStore === 'object') {
    if (typeof hostStore.getWidgetState === 'function') {
      const rec = fnToHost.get(hostStore.getWidgetState);
      if (rec?.destroyed) return true;
    }
    if (typeof hostStore.setWidgetState === 'function') {
      const rec = fnToHost.get(hostStore.setWidgetState);
      if (rec?.destroyed) return true;
    }
  }
  if (statData && typeof statData === 'object') {
    const entry = statToHost.get(statData);
    if (entry?.host?.destroyed) return true;
  }
  const sid = sessionKeyOf(sessionId);
  if (sid) {
    if (destroyedSessionIds.has(sid)) return true;
    const rec = sessionToHost.get(sid);
    if (rec?.destroyed) return true;
  }
  return false;
}

export function getHostBySession(sessionId) {
  const sid = sessionKeyOf(sessionId);
  if (!sid) return null;
  const rec = sessionToHost.get(sid);
  return rec && !rec.destroyed ? rec : null;
}

export function getHostByStore(hostStore) {
  if (!hostStore || typeof hostStore !== 'object') return null;
  if (typeof hostStore.getWidgetState === 'function') {
    const rec = fnToHost.get(hostStore.getWidgetState);
    if (rec && !rec.destroyed) return rec;
  }
  if (typeof hostStore.setWidgetState === 'function') {
    const rec = fnToHost.get(hostStore.setWidgetState);
    if (rec && !rec.destroyed) return rec;
  }
  return null;
}

export function getHostByStatData(statData) {
  if (!statData || typeof statData !== 'object') return null;
  const entry = statToHost.get(statData);
  const host = entry?.host;
  return host && !host.destroyed ? host : null;
}

export function resolveHostRecord(hostStore = null, statData = null, sessionId = '') {
  if (isHostDestroyedForStore(hostStore, statData, sessionId)) return null;
  return (
    getHostByStore(hostStore) ||
    getHostByStatData(statData) ||
    getHostBySession(sessionId) ||
    null
  );
}

export function getHostPartitionId(hostStore = null, statData = null, sessionId = '') {
  const rec = resolveHostRecord(hostStore, statData, sessionId);
  if (rec?.hostId) return rec.hostId;
  return sessionKeyOf(sessionId);
}

export function getHostContextForStore(hostStore = null, statData = null, sessionId = '') {
  if (isHostDestroyedForStore(hostStore, statData, sessionId)) {
    return { hostRecord: null, ctx: null, liveChatId: '', destroyed: true };
  }
  const rec = resolveHostRecord(hostStore, statData, sessionId);
  if (!rec) return { hostRecord: null, ctx: null, liveChatId: '', destroyed: false };
  const statMeta = statData && typeof statData === 'object' ? statToHost.get(statData) : null;
  const ctx = rec.getStContext ? rec.getStContext() : statMeta?.ctx || null;
  const liveChatId = cleanStr(
    rec.getActiveChatId && ctx ? rec.getActiveChatId(ctx) : ctx?.chatId || statMeta?.chatId || ''
  );
  return { hostRecord: rec, ctx, liveChatId, destroyed: false };
}

function capturePreWriteSnapshot(ctx, widgetId, { hostId = '', sessionId = '', originChatId = '', originGroupId = '', originSwipe = '' } = {}) {
  if (!ctx || typeof ctx !== 'object') return null;
  const metaObj = ctx.chatMetadata && typeof ctx.chatMetadata === 'object' ? ctx.chatMetadata : null;
  const hadMetaKey = Boolean(metaObj && Object.hasOwn(metaObj, L2_WIDGET_META_KEY));
  const store =
    hadMetaKey && metaObj[L2_WIDGET_META_KEY] && typeof metaObj[L2_WIDGET_META_KEY] === 'object'
      ? metaObj[L2_WIDGET_META_KEY]
      : null;
  const hadWidgetKey = Boolean(store && Object.hasOwn(store, widgetId));
  const prevRaw = hadWidgetKey ? cloneSafe(store[widgetId]) : undefined;
  return {
    ctx,
    metaObj,
    widgetId,
    hadMetaKey,
    hadWidgetKey,
    prevRaw,
    hostId: cleanStr(hostId),
    sessionId: cleanStr(sessionId),
    originChatId: cleanStr(originChatId || ctx.chatId || ''),
    originGroupId: cleanStr(originGroupId || ctx.groupId || ''),
    originSwipe: cleanStr(originSwipe),
  };
}

function restorePreWriteSnapshotIfOwned(snap, opId, hostRecord = null) {
  if (!snap || !cleanStr(opId)) return false;
  if (hostRecord?.destroyed) return false;
  if (snap.hostId && hostRecord?.hostId && cleanStr(hostRecord.hostId) !== snap.hostId) {
    return false;
  }
  const liveCtx = hostRecord?.getStContext?.() || snap.ctx;
  if (!liveCtx || typeof liveCtx !== 'object') return false;
  const liveChat = cleanStr(
    hostRecord?.getActiveChatId ? hostRecord.getActiveChatId(liveCtx) : liveCtx.chatId || ''
  );
  if (snap.originChatId && liveChat && liveChat !== snap.originChatId) {
    return false;
  }
  const liveGroup = cleanStr(liveCtx.groupId || '');
  if (snap.originGroupId && liveGroup !== snap.originGroupId) {
    return false;
  }
  // Strict reference identity: NEVER roll back into a switched chat's chatMetadata object!
  const metaObj = liveCtx.chatMetadata && typeof liveCtx.chatMetadata === 'object' ? liveCtx.chatMetadata : null;
  if (!metaObj || !snap.metaObj || metaObj !== snap.metaObj) {
    return false;
  }
  const { widgetId, hadMetaKey, hadWidgetKey, prevRaw } = snap;
  const store = metaObj[L2_WIDGET_META_KEY];
  if (!store || typeof store !== 'object' || !Object.hasOwn(store, widgetId)) return false;
  const live = store[widgetId];
  // Positive ownership proof: ONLY restore if the current slot strictly carries OUR exact opId!
  // Legacy/empty/absent/newer slots CANNOT be proven to belong to this write.
  const liveOp = cleanStr(live?.v2?.lastOpId);
  if (!liveOp || liveOp !== cleanStr(opId)) {
    return false;
  }
  if (hadWidgetKey) {
    store[widgetId] = cloneSafe(prevRaw);
  } else {
    delete store[widgetId];
    if (!hadMetaKey && Object.keys(store).length === 0) {
      delete metaObj[L2_WIDGET_META_KEY];
    }
  }
  return true;
}

// Restore a bucket that the server already confirmed. A normal setter here
// would issue a second save on hosts exposing only saveMetadata().
export function adoptVerifiedWidgetBucket(hostRecord, chatId, widgetId, bucket) {
  const ctx = hostRecord?.getStContext?.();
  if (!ctx || hostRecord.destroyed || cleanStr(hostRecord.getActiveChatId?.(ctx) ?? ctx.chatId) !== chatId) return false;
  const meta = ctx.chatMetadata;
  if (!meta || typeof meta !== 'object') return false;
  const copy = cloneSafe(bucket);
  if (!copy || !copy.v2?.lastOpId) return false;
  if (!meta[L2_WIDGET_META_KEY]) meta[L2_WIDGET_META_KEY] = {};
  meta[L2_WIDGET_META_KEY][widgetId] = copy;
  return true;
}

function installTempSaveHooks(ctx) {
  if (!ctx || typeof ctx !== 'object') return null;
  const origSaveDesc = Object.getOwnPropertyDescriptor(ctx, 'saveMetadata');
  const origDebouncedDesc = Object.getOwnPropertyDescriptor(ctx, 'saveMetadataDebounced');
  const origSave = typeof ctx.saveMetadata === 'function' ? ctx.saveMetadata : null;
  const origDebounced = typeof ctx.saveMetadataDebounced === 'function' ? ctx.saveMetadataDebounced : null;
  if (!origSave && !origDebounced) return null;

  const captured = {
    invoked: false,
    saveKind: 'none',
    saveResult: undefined,
    syncError: null,
  };

  const runPreferredSave = () => {
    if (captured.invoked) return captured.saveResult;
    captured.invoked = true;
    if (origSave) {
      captured.saveKind = 'saveMetadata';
      try {
        const ret = origSave.call(ctx);
        if (ret && typeof ret.then === 'function') {
          ret.catch(() => {});
        }
        captured.saveResult = ret;
        return ret;
      } catch (err) {
        captured.syncError = err;
        throw err;
      }
    }
    captured.saveKind = 'debounced';
    try {
      const ret = origDebounced.call(ctx);
      captured.saveResult = ret;
      return ret;
    } catch (err) {
      captured.syncError = err;
      throw err;
    }
  };

  if (origDebounced) {
    Object.defineProperty(ctx, 'saveMetadataDebounced', {
      configurable: true,
      writable: true,
      enumerable: origDebouncedDesc ? origDebouncedDesc.enumerable : true,
      value: runPreferredSave,
    });
  }
  if (origSave) {
    Object.defineProperty(ctx, 'saveMetadata', {
      configurable: true,
      writable: true,
      enumerable: origSaveDesc ? origSaveDesc.enumerable : true,
      value: runPreferredSave,
    });
  }

  return {
    captured,
    restore() {
      if (origDebounced) {
        if (origDebouncedDesc) Object.defineProperty(ctx, 'saveMetadataDebounced', origDebouncedDesc);
        else delete ctx.saveMetadataDebounced;
      }
      if (origSave) {
        if (origSaveDesc) Object.defineProperty(ctx, 'saveMetadata', origSaveDesc);
        else delete ctx.saveMetadata;
      }
    },
  };
}

let activeTickDebounceSuppressor = null;

/**
 * Cancels any active current-tick debounced-save suppressor and restores `SillyTavern.getContext`.
 */
function restoreTickDebouncedSaveSuppressor() {
  if (!activeTickDebounceSuppressor) return;
  const fn = activeTickDebounceSuppressor;
  activeTickDebounceSuppressor = null;
  fn();
}

function restorePatchedDescriptors(patchedMap, propName) {
  for (const [obj, origDesc] of patchedMap.entries()) {
    try {
      if (origDesc) Object.defineProperty(obj, propName, origDesc);
      else delete obj[propName];
    } catch (err) {
      console.warn(`[MysticEye] restore ${propName} on wrapper failed:`, err);
    }
  }
  patchedMap.clear();
}

/**
 * Suppresses `ctx.saveMetadataDebounced()` on fresh `SillyTavern.getContext()` wrappers for the
 * current synchronous tick only (auto-restored on the next microtask or when `runWithHostSaveCapture`
 * begins). Prevents `writeCachedExtraSidecar` from planting a 1000ms delayed `saveMetadataDebounced`
 * timer right before an authoritative atomic reply commit (ST's `saveChat` does not cancel
 * `saveMetadataTimeout`, so a delayed timer can otherwise overwrite a committed reply after a lost ack).
 */
export function suppressDebouncedMetadataSaveForCurrentTick() {
  const stObj = typeof globalThis !== 'undefined' ? globalThis.SillyTavern : null;
  if (!stObj || typeof stObj !== 'object' || typeof stObj.getContext !== 'function') return;
  if (activeTickDebounceSuppressor) return;
  const desc = Object.getOwnPropertyDescriptor(stObj, 'getContext');
  if (desc && desc.writable === false && desc.configurable === false) return;
  const origGetContext = stObj.getContext;
  const patchedDebounced = new Map();
  let restored = false;

  const restore = () => {
    if (restored) return;
    restored = true;
    if (activeTickDebounceSuppressor === restore) activeTickDebounceSuppressor = null;
    try {
      if (desc) Object.defineProperty(stObj, 'getContext', desc);
      else stObj.getContext = origGetContext;
    } catch (err) {
      console.warn('[MysticEye] restore tick SillyTavern.getContext failed:', err);
    }
    restorePatchedDescriptors(patchedDebounced, 'saveMetadataDebounced');
  };

  const wrappedGetContext = function (...args) {
    const fresh = origGetContext.apply(this, args);
    if (fresh && typeof fresh === 'object' && typeof fresh.saveMetadataDebounced === 'function') {
      if (!patchedDebounced.has(fresh)) {
        patchedDebounced.set(fresh, Object.getOwnPropertyDescriptor(fresh, 'saveMetadataDebounced'));
      }
      try {
        fresh.saveMetadataDebounced = () => {};
      } catch (err) {
        patchedDebounced.delete(fresh);
        console.warn('[MysticEye] suppressDebouncedMetadataSaveForCurrentTick wrapper patch failed:', err);
      }
    }
    return fresh;
  };

  try {
    if (desc && !desc.writable && desc.configurable) {
      Object.defineProperty(stObj, 'getContext', { ...desc, value: wrappedGetContext });
    } else {
      stObj.getContext = wrappedGetContext;
    }
    activeTickDebounceSuppressor = restore;
    queueMicrotask(restore);
  } catch (err) {
    restorePatchedDescriptors(patchedDebounced, 'saveMetadataDebounced');
    console.warn('[MysticEye] suppressDebouncedMetadataSaveForCurrentTick hook install failed:', err);
  }
}

/**
 * Executes a synchronous memory-mirror write while suppressing any host `saveMetadataDebounced()`
 * timer (used when adopting an already-committed server disk bucket back into local memory).
 */
export function runWithoutDebouncedSave(writeFn) {
  restoreTickDebouncedSaveSuppressor();
  const stObj = typeof globalThis !== 'undefined' ? globalThis.SillyTavern : null;
  if (!stObj || typeof stObj !== 'object' || typeof stObj.getContext !== 'function') {
    return writeFn();
  }
  const desc = Object.getOwnPropertyDescriptor(stObj, 'getContext');
  if (desc && desc.writable === false && desc.configurable === false) {
    return writeFn();
  }
  const origGetContext = stObj.getContext;
  const patchedDebounced = new Map();
  const wrappedGetContext = function (...args) {
    const fresh = origGetContext.apply(this, args);
    if (fresh && typeof fresh === 'object' && typeof fresh.saveMetadataDebounced === 'function') {
      if (!patchedDebounced.has(fresh)) {
        patchedDebounced.set(fresh, Object.getOwnPropertyDescriptor(fresh, 'saveMetadataDebounced'));
      }
      try {
        fresh.saveMetadataDebounced = () => {};
      } catch (err) {
        patchedDebounced.delete(fresh);
        console.warn('[MysticEye] runWithoutDebouncedSave wrapper patch failed:', err);
      }
    }
    return fresh;
  };
  try {
    if (desc && !desc.writable && desc.configurable) {
      Object.defineProperty(stObj, 'getContext', { ...desc, value: wrappedGetContext });
    } else {
      stObj.getContext = wrappedGetContext;
    }
    return writeFn();
  } finally {
    try {
      if (desc) Object.defineProperty(stObj, 'getContext', desc);
      else stObj.getContext = origGetContext;
    } catch (err) {
      console.warn('[MysticEye] restore runWithoutDebouncedSave failed:', err);
    }
    restorePatchedDescriptors(patchedDebounced, 'saveMetadataDebounced');
  }
}

/**
 * In real SillyTavern 1.19+, `SillyTavern.getContext()` returns a fresh wrapper object per call.
 * Wrapping `SillyTavern.getContext` strictly for the synchronous duration of `writeFn()` ensures
 * `setL2WidgetState`'s call to `saveMetadataDebounced()` is redirected to a single immediate
 * `saveMetadata()` without ever planting a 500ms delayed timer that could later overwrite disk
 * with rolled-back memory after a lost-ack failure.
 */
function installTempGlobalStContextHook(captured, expectedCtx) {
  const stObj = typeof globalThis !== 'undefined' ? globalThis.SillyTavern : null;
  if (!stObj || typeof stObj !== 'object' || typeof stObj.getContext !== 'function') return null;
  const desc = Object.getOwnPropertyDescriptor(stObj, 'getContext');
  if (desc && desc.writable === false && desc.configurable === false) return null;
  const origGetContext = stObj.getContext;
  const expectedMeta = expectedCtx && typeof expectedCtx === 'object' ? expectedCtx.chatMetadata : null;
  const patchedDebounced = new Map();
  const patchedSave = new Map();

  const hookedGetContext = function (...args) {
    const fresh = origGetContext.apply(this, args);
    if (!fresh || typeof fresh !== 'object' || fresh === expectedCtx) return fresh;
    if (expectedMeta && fresh.chatMetadata && fresh.chatMetadata !== expectedMeta) return fresh;
    const origSave = typeof fresh.saveMetadata === 'function' ? fresh.saveMetadata : null;
    const origDebounced = typeof fresh.saveMetadataDebounced === 'function' ? fresh.saveMetadataDebounced : null;
    if (!origSave && !origDebounced) return fresh;

    const runFreshPreferred = () => {
      if (captured.invoked) return captured.saveResult;
      captured.invoked = true;
      if (origSave) {
        captured.saveKind = 'saveMetadata';
        try {
          const ret = origSave.call(fresh);
          if (ret && typeof ret.then === 'function') {
            ret.catch(() => {});
          }
          captured.saveResult = ret;
          return ret;
        } catch (err) {
          captured.syncError = err;
          throw err;
        }
      }
      captured.saveKind = 'debounced';
      try {
        const ret = origDebounced.call(fresh);
        captured.saveResult = ret;
        return ret;
      } catch (err) {
        captured.syncError = err;
        throw err;
      }
    };

    try {
      if (origDebounced) {
        if (!patchedDebounced.has(fresh)) {
          patchedDebounced.set(fresh, Object.getOwnPropertyDescriptor(fresh, 'saveMetadataDebounced'));
        }
        fresh.saveMetadataDebounced = runFreshPreferred;
      }
      if (origSave) {
        if (!patchedSave.has(fresh)) {
          patchedSave.set(fresh, Object.getOwnPropertyDescriptor(fresh, 'saveMetadata'));
        }
        fresh.saveMetadata = runFreshPreferred;
      }
    } catch (err) {
      console.warn('[MysticEye] installTempGlobalStContextHook wrapper patch failed:', err);
    }
    return fresh;
  };

  try {
    if (desc && !desc.writable && desc.configurable) {
      Object.defineProperty(stObj, 'getContext', { ...desc, value: hookedGetContext });
    } else {
      stObj.getContext = hookedGetContext;
    }
  } catch (err) {
    console.warn('[MysticEye] installTempGlobalStContextHook install failed:', err);
    return null;
  }

  return {
    restore() {
      try {
        if (desc) Object.defineProperty(stObj, 'getContext', desc);
        else stObj.getContext = origGetContext;
      } catch (err) {
        console.warn('[MysticEye] restore SillyTavern.getContext failed:', err);
      }
      restorePatchedDescriptors(patchedDebounced, 'saveMetadataDebounced');
      restorePatchedDescriptors(patchedSave, 'saveMetadata');
    },
  };
}

/**
 * Resolve a disk read for the active chat. Tauri's native backend can
 * operate without an HTTP origin. Offline harnesses without either stay inert.
 */
function resolveRealStDiskReadRequest(hostRecord, fallbackCtx) {
  if (hostRecord?.destroyed) return null;
  const liveCtx = hostRecord?.getStContext ? hostRecord.getStContext() : fallbackCtx;
  if (!liveCtx) return null;
  const locOrigin = typeof globalThis.location?.origin === 'string' ? globalThis.location.origin : '';
  const http = typeof liveCtx.getRequestHeaders === 'function' &&
    typeof globalThis.fetch === 'function' && /^https?:\/\//i.test(locOrigin);

  const groupId = cleanStr(liveCtx.groupId);
  const activeChatId = cleanStr(
    hostRecord?.getActiveChatId ? hostRecord.getActiveChatId(liveCtx) : liveCtx.chatId || ''
  );
  const char = Array.isArray(liveCtx.characters) ? liveCtx.characters[liveCtx.characterId] : null;
  const native = currentNativeChat(hostRecord, liveCtx, activeChatId);
  if (!http && typeof native?.metadata?.get !== 'function') return null;
  if (groupId && activeChatId) {
    // Verify group membership when ST exposes liveCtx.groups so cross-group chat IDs are never read
    if (Array.isArray(liveCtx.groups) && liveCtx.groups.length > 0) {
      const grp = liveCtx.groups.find((g) => g && cleanStr(g.id) === groupId);
      if (grp) {
        const knownChats = Array.isArray(grp.chats) ? grp.chats.map((c) => cleanStr(c)).filter(Boolean) : [];
        const currentGrpChat = cleanStr(grp.chat_id);
        if (knownChats.length > 0 && !knownChats.includes(activeChatId) && currentGrpChat !== activeChatId) {
          return null;
        }
      }
    }
    // SillyTavern `/api/chats/group/get` resolves the group chat JSONL strictly via `request.body.id`
    // (which equals the actual chatId, NOT groupId when a group has multiple sessions!).
    return {
      liveCtx, http, native,
      endpoint: '/api/chats/group/get',
      bodyPayload: { id: activeChatId },
      chatId: activeChatId,
      groupId,
    };
  }
  if (char?.name && char?.chat) {
    return {
      liveCtx, http, native,
      endpoint: '/api/chats/get',
      bodyPayload: {
        ch_name: char.name,
        file_name: char.chat,
        avatar_url: char.avatar,
      },
      chatId: cleanStr(activeChatId || char.chat),
      groupId: '',
    };
  }
  return null;
}

// Share the transport between post-save verification and resave checks.
// Both paths must discard results if the reader was detached or the active
// character (including another card with the same file name) changed.
async function readDiskMetadata(host, req) {
  const stillCurrent = () => {
    const live = resolveRealStDiskReadRequest(host, req.liveCtx);
    return live && live.chatId === req.chatId && live.groupId === req.groupId &&
      live.bodyPayload.avatar_url === req.bodyPayload.avatar_url &&
      live.bodyPayload.file_name === req.bodyPayload.file_name;
  };
  if (req.native) {
    const meta = await nativeDiskMetadata(req.native, req.liveCtx);
    if (!stillCurrent()) return null;
    if (meta) return { meta };
  }
  if (!req.http) return null;
  if (host?.activeDiskReads instanceof Set) {
    for (const item of [...host.activeDiskReads]) {
      if (
        item.chatId !== req.chatId ||
        item.groupId !== req.groupId ||
        item.avatarUrl !== req.bodyPayload.avatar_url ||
        item.fileName !== req.bodyPayload.file_name
      ) {
        try {
          item.ctrl?.abort?.('聊天上下文已切换');
        } catch (err) {
          console.warn('[MysticEye] abort stale chat disk read warning:', err);
        }
        host.activeDiskReads.delete(item);
      }
    }
  }
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  const tracked = ctrl && host?.activeDiskReads instanceof Set
    ? {
        ctrl,
        chatId: req.chatId,
        groupId: req.groupId,
        avatarUrl: req.bodyPayload.avatar_url,
        fileName: req.bodyPayload.file_name,
      }
    : null;
  if (tracked) host.activeDiskReads.add(tracked);
  try {
    const fetchOpts = {
      method: 'POST',
      cache: 'no-store',
      headers: req.liveCtx.getRequestHeaders(),
      body: JSON.stringify(req.bodyPayload),
    };
    if (ctrl) fetchOpts.signal = ctrl.signal;
    const resp = await globalThis.fetch(req.endpoint, fetchOpts);
    if (!resp?.ok) return null;
    const disk = await resp.json();
    if (!stillCurrent()) return null;
    return { meta: Array.isArray(disk) ? disk[0]?.chat_metadata : disk?.chat_metadata || null };
  } finally {
    if (tracked) host.activeDiskReads.delete(tracked);
  }
}

/**
 * Performs an independent read of the current chat's widget bucket from ST server disk.
 * Used both for post-save verification and pre-resave idempotency checks (so a lost HTTP ack
 * never causes duplicate application on manual resave).
 */
export async function readRealStWidgetBucketFromDisk(
  hostStore,
  { widgetId = '', statData = null, sessionId = '' } = {}
) {
  const cleanWid = cleanStr(widgetId);
  if (!cleanWid) return { supported: false, ok: false, bucket: null, meta: null };
  restoreTickDebouncedSaveSuppressor();
  const { hostRecord, ctx } = getHostContextForStore(hostStore, statData, sessionId);
  const req = resolveRealStDiskReadRequest(hostRecord, ctx);
  if (!req) return { supported: false, ok: false, bucket: null, meta: null };
  try {
    const result = await readDiskMetadata(hostRecord, req);
    if (!result) return { supported: true, ok: false, bucket: null, meta: null };
    const { meta } = result;
    const bucket = meta?.[L2_WIDGET_META_KEY]?.[cleanWid] || null;
    return { supported: true, ok: true, bucket, meta, chatId: req.chatId };
  } catch (err) {
    console.warn('[MysticEye] readRealStWidgetBucketFromDisk warning:', err);
    return { supported: true, ok: false, bucket: null, meta: null };
  }
}

/**
 * Independent backend readback for real SillyTavern and TauriTavern sessions where
 * `saveMetadata()` resolves `undefined` on both HTTP 200 and HTTP 503, or where
 * a fake 200 response did not actually persist business content on disk.
 * Never executes in offline Node harnesses.
 */
async function verifyRealStDiskPersistence(
  hostRecord,
  fallbackCtx,
  widgetId,
  opId,
  { expectedRev = null, expectedChatId = '', expectedGroupId = '', verifyDiskBucket = null } = {}
) {
  const cleanWid = cleanStr(widgetId);
  const cleanOp = cleanStr(opId);
  if (!cleanWid || !cleanOp) return false;
  if (hostRecord?.destroyed) return false;
  const req = resolveRealStDiskReadRequest(hostRecord, fallbackCtx);
  if (!req) return false;
  const cleanExpChat = cleanStr(expectedChatId);
  const cleanExpGroup = cleanStr(expectedGroupId);
  if (cleanExpChat && req.chatId && req.chatId !== cleanExpChat) return false;
  if (cleanExpGroup && req.groupId && req.groupId !== cleanExpGroup) return false;

  try {
    const result = await readDiskMetadata(hostRecord, req);
    if (!result || hostRecord?.destroyed) return false;
    const { meta } = result;
    const bucket = meta?.[L2_WIDGET_META_KEY]?.[cleanWid];
    if (!bucket || cleanStr(bucket.v2?.lastOpId) !== cleanOp) return false;
    if (expectedRev !== null && expectedRev !== undefined && Number(bucket.v2?.rev) !== Number(expectedRev)) {
      return false;
    }
    if (cleanExpChat && bucket.v2?.actionLedger?.chatId && cleanStr(bucket.v2.actionLedger.chatId) !== cleanExpChat) {
      return false;
    }
    if (typeof verifyDiskBucket === 'function') {
      return verifyDiskBucket(bucket, meta) === true;
    }
    return true;
  } catch (err) {
    console.warn('[MysticEye] verifyRealStDiskPersistence warning:', err);
    return false;
  }
}

/**
 * Executes a synchronous host widget-state write while capturing any SillyTavern
 * `saveMetadata` / `saveMetadataDebounced` hook invocation. Handles both fixed-context
 * harnesses and real SillyTavern (where `getContext()` returns a fresh wrapper object
 * each call while sharing `chatMetadata`).
 */
export function runWithHostSaveCapture(hostStore, {
  widgetId,
  statData = null,
  sessionId = '',
  opId = '',
  originChatId = '',
  originSwipe = '',
  writeFn,
} = {}) {
  if (isHostDestroyedForStore(hostStore, statData, sessionId)) {
    return {
      hostRecord: null,
      ctx: null,
      widgetId: cleanStr(widgetId),
      opId: cleanStr(opId),
      originGroupId: '',
      destroyed: true,
      writeResult: undefined,
      writeError: new Error('宿主适配器已销毁'),
      captured: { invoked: false, saveKind: 'none', saveResult: undefined, syncError: null },
      rollbackIfOwned: () => false,
    };
  }

  restoreTickDebouncedSaveSuppressor();
  const { hostRecord, ctx, liveChatId } = getHostContextForStore(hostStore, statData, sessionId);
  const effectiveOriginChat = cleanStr(originChatId || liveChatId || ctx?.chatId || '');
  const effectiveOriginGroup = cleanStr(ctx?.groupId || '');
  const preSnap = capturePreWriteSnapshot(ctx, widgetId, {
    hostId: hostRecord?.hostId || '',
    sessionId,
    originChatId: effectiveOriginChat,
    originGroupId: effectiveOriginGroup,
    originSwipe,
  });
  const hooks = installTempSaveHooks(ctx);
  const captured = hooks?.captured || { invoked: false, saveKind: 'none', saveResult: undefined, syncError: null };
  const globalHook = installTempGlobalStContextHook(captured, ctx);
  let writeResult;
  let writeError = null;
  try {
    writeResult = writeFn();
  } catch (err) {
    writeError = err;
  } finally {
    globalHook?.restore();
    hooks?.restore();
  }

  // When `getContext()` returns a fresh wrapper object every call (real SillyTavern 1.19+),
  // `setL2WidgetState` invoked save on its own wrapper instead of `ctx`. Explicitly obtain
  // an awaitable save credential from a fresh context so we NEVER bypass persistence!
  if (!writeError && hostRecord && !hostRecord.destroyed && !captured.invoked) {
    const postCtx = hostRecord.getStContext?.() || ctx;
    if (postCtx && typeof postCtx.saveMetadata === 'function') {
      captured.invoked = true;
      captured.saveKind = 'saveMetadata';
      try {
        const ret = postCtx.saveMetadata();
        if (ret && typeof ret.then === 'function') {
          ret.catch(() => {});
        }
        captured.saveResult = ret;
      } catch (err) {
        captured.syncError = err;
      }
    } else if (postCtx && typeof postCtx.saveMetadataDebounced === 'function') {
      captured.invoked = true;
      captured.saveKind = 'debounced';
    } else {
      captured.invoked = false;
      captured.saveKind = 'missing_capability';
    }
  }

  return {
    hostRecord,
    ctx,
    widgetId: cleanStr(widgetId),
    opId: cleanStr(opId),
    originGroupId: effectiveOriginGroup,
    destroyed: false,
    writeResult,
    writeError,
    captured,
    rollbackIfOwned: () => restorePreWriteSnapshotIfOwned(preSnap, opId, hostRecord),
  };
}

/**
 * Awaits and verifies the captured host save outcome according to the 3-state
 * confirmation protocol (`confirmed` / `deferred` / `failed`).
 */
export async function awaitCapturedHostSave(captureInfo, {
  expectedChatId = '',
  requireStrongConfirmation = true,
  requireSaveCapability = false,
  forceDiskReadback = false,
  expectedRev = null,
  verifyDiskBucket = null,
} = {}) {
  const { hostRecord, ctx, widgetId, opId, destroyed, writeError, captured, rollbackIfOwned } = captureInfo;
  if (destroyed || hostRecord?.destroyed) {
    rollbackIfOwned();
    return {
      ok: false,
      destroyed: true,
      saveFailed: true,
      persistenceStatus: 'failed',
      reason: '宿主适配器已销毁，已取消保存与外发',
    };
  }
  if (writeError) {
    rollbackIfOwned();
    return {
      ok: false,
      saveFailed: true,
      persistenceStatus: 'failed',
      reason: `保存组件状态失败：${writeError?.message || '未知异常'}`,
    };
  }
  if (captured.syncError) {
    rollbackIfOwned();
    return {
      ok: false,
      saveFailed: true,
      persistenceStatus: 'failed',
      reason: `宿主保存抛错：${captured.syncError?.message || '未知异常'}`,
    };
  }
  if (!captured.invoked || captured.saveKind === 'none' || captured.saveKind === 'missing_capability') {
    if (hostRecord && requireSaveCapability) {
      rollbackIfOwned();
      return {
        ok: false,
        saveFailed: true,
        persistenceStatus: 'failed',
        reason: '已注册宿主适配器缺少持久化保存能力，已阻止本次外发或状态确认',
      };
    }
    return { ok: true, persistenceStatus: 'memory_only' };
  }
  if (captured.saveKind === 'debounced') {
    if (requireStrongConfirmation) {
      rollbackIfOwned();
      return {
        ok: false,
        deferred: true,
        saveFailed: true,
        persistenceStatus: 'deferred',
        reason: '宿主仅提供防抖保存且无完成确认信号，暂缓强确认操作',
      };
    }
    return { ok: true, deferred: true, persistenceStatus: 'deferred' };
  }
  if (captured.saveKind === 'saveMetadata') {
    let ack;
    try {
      ack =
        captured.saveResult && typeof captured.saveResult.then === 'function'
          ? await captured.saveResult
          : captured.saveResult;
    } catch (err) {
      rollbackIfOwned();
      return {
        ok: false,
        saveFailed: true,
        persistenceStatus: 'failed',
        reason: `宿主异步保存被拒绝：${err?.message || '未知异常'}`,
      };
    }
    if (hostRecord?.destroyed) {
      rollbackIfOwned();
      return {
        ok: false,
        destroyed: true,
        saveFailed: true,
        persistenceStatus: 'failed',
        reason: '保存等待期间宿主适配器已销毁，已取消本次提交',
      };
    }
    const expectedGroupId = cleanStr(captureInfo.originGroupId || '');
    const checkChatAndGroupAlive = () => {
      if (hostRecord?.destroyed) {
        return {
          ok: false,
          destroyed: true,
          saveFailed: true,
          persistenceStatus: 'failed',
          reason: '保存校验期间宿主适配器已销毁，已取消本次提交',
        };
      }
      if (expectedChatId || expectedGroupId) {
        const liveCtx = hostRecord?.getStContext?.() || ctx;
        if (liveCtx) {
          const liveChat = cleanStr(
            hostRecord?.getActiveChatId ? hostRecord.getActiveChatId(liveCtx) : liveCtx.chatId || ''
          );
          if (expectedChatId && liveChat && liveChat !== cleanStr(expectedChatId)) {
            return {
              ok: false,
              chatChanged: true,
              saveFailed: true,
              persistenceStatus: 'failed',
              reason: '保存等待期间已切换聊天，已取消本次提交',
            };
          }
          const liveGroup = cleanStr(liveCtx.groupId || '');
          if (expectedGroupId && liveGroup !== expectedGroupId) {
            return {
              ok: false,
              chatChanged: true,
              saveFailed: true,
              persistenceStatus: 'failed',
              reason: '保存等待期间群组上下文已变更，已取消本次提交',
            };
          }
        }
      }
      return null;
    };

    const preReadFailure = checkChatAndGroupAlive();
    if (preReadFailure) {
      rollbackIfOwned();
      return preReadFailure;
    }

    let explicitlyConfirmed = ack === true || (ack && typeof ack === 'object' && ack.ok === true);
    const hasRealDiskReadback = Boolean(resolveRealStDiskReadRequest(hostRecord, ctx));
    const mustVerifyDisk =
      hasRealDiskReadback &&
      (forceDiskReadback || (!explicitlyConfirmed && ack === undefined));
    if (mustVerifyDisk) {
      explicitlyConfirmed = await verifyRealStDiskPersistence(hostRecord, ctx, widgetId, opId, {
        expectedRev,
        expectedChatId,
        expectedGroupId,
        verifyDiskBucket,
      });
    } else if (!explicitlyConfirmed && ack === undefined) {
      explicitlyConfirmed = await verifyRealStDiskPersistence(hostRecord, ctx, widgetId, opId, {
        expectedRev,
        expectedChatId,
        expectedGroupId,
        verifyDiskBucket,
      });
    }
    const postReadFailure = checkChatAndGroupAlive();
    if (postReadFailure) {
      rollbackIfOwned();
      return postReadFailure;
    }
    if (!explicitlyConfirmed) {
      if (requireStrongConfirmation || ack === false || (ack && typeof ack === 'object' && ack.ok === false)) {
        rollbackIfOwned();
        return {
          ok: false,
          deferred: ack === undefined,
          saveFailed: true,
          persistenceStatus: ack === false ? 'failed' : 'deferred',
          reason: '宿主保存未返回明确成功凭据或独立读盘校验未通过，已阻止本次外发或状态确认',
        };
      }
      return { ok: true, deferred: true, persistenceStatus: 'deferred' };
    }
    return { ok: true, persistenceStatus: 'confirmed' };
  }
  return { ok: true, persistenceStatus: 'memory_only' };
}
