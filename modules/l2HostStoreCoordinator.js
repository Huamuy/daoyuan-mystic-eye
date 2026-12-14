/**
 * Per-adapter host identity, session partitioning, and awaitable save-confirmation
 * coordinator for Stage 1C L2 widgets. Pure browser ES module with zero circular imports.
 */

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
  getActiveChatId = null,
  getL2WidgetState = null,
  setL2WidgetState = null,
} = {}) {
  hostSeq += 1;
  const hostRecord = {
    hostId: `host_${hostSeq}`,
    getStContext: typeof getStContext === 'function' ? getStContext : null,
    getActiveChatId: typeof getActiveChatId === 'function' ? getActiveChatId : null,
    getL2WidgetState: typeof getL2WidgetState === 'function' ? getL2WidgetState : null,
    setL2WidgetState: typeof setL2WidgetState === 'function' ? setL2WidgetState : null,
    destroyed: false,
    sessions: new Set(),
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

function capturePreWriteSnapshot(ctx, widgetId) {
  if (!ctx || typeof ctx !== 'object') return null;
  const metaObj = ctx.chatMetadata && typeof ctx.chatMetadata === 'object' ? ctx.chatMetadata : null;
  const hadMetaKey = Boolean(metaObj && Object.hasOwn(metaObj, L2_WIDGET_META_KEY));
  const store =
    hadMetaKey && metaObj[L2_WIDGET_META_KEY] && typeof metaObj[L2_WIDGET_META_KEY] === 'object'
      ? metaObj[L2_WIDGET_META_KEY]
      : null;
  const hadWidgetKey = Boolean(store && Object.hasOwn(store, widgetId));
  const prevRaw = hadWidgetKey ? cloneSafe(store[widgetId]) : undefined;
  return { ctx, metaObj, widgetId, hadMetaKey, hadWidgetKey, prevRaw };
}

function restorePreWriteSnapshotIfOwned(snap, opId, hostRecord = null) {
  if (!snap) return false;
  const liveCtx = hostRecord?.getStContext?.() || snap.ctx;
  const metaObj = liveCtx?.chatMetadata && typeof liveCtx.chatMetadata === 'object' ? liveCtx.chatMetadata : snap.metaObj;
  if (!metaObj) return false;
  const { widgetId, hadMetaKey, hadWidgetKey, prevRaw } = snap;
  const store = metaObj[L2_WIDGET_META_KEY];
  if (!store || typeof store !== 'object') return false;
  const live = store[widgetId];
  // Never clobber a newer successful write B that already replaced our opId
  if (opId && live?.v2?.lastOpId && String(live.v2.lastOpId) !== String(opId)) {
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

/**
 * Independent server-side readback for real SillyTavern HTTP sessions where
 * `saveMetadata()` resolves `undefined` on both HTTP 200 and HTTP 503.
 * Never executes in offline Node harnesses (where `location.origin` / `getRequestHeaders` / `characters` are absent).
 */
async function verifyRealStDiskPersistence(hostRecord, fallbackCtx, widgetId, opId) {
  const cleanWid = cleanStr(widgetId);
  const cleanOp = cleanStr(opId);
  if (!cleanWid || !cleanOp) return false;
  const liveCtx = hostRecord?.getStContext?.() || fallbackCtx;
  if (!liveCtx || typeof liveCtx.getRequestHeaders !== 'function') return false;
  if (typeof globalThis.fetch !== 'function') return false;
  const locOrigin = typeof globalThis.location?.origin === 'string' ? globalThis.location.origin : '';
  if (!/^https?:\/\//i.test(locOrigin)) return false;

  const groupId = cleanStr(liveCtx.groupId);
  const char = Array.isArray(liveCtx.characters) ? liveCtx.characters[liveCtx.characterId] : null;
  let endpoint = '';
  let bodyPayload = null;
  if (groupId && cleanStr(liveCtx.chatId)) {
    endpoint = '/api/chats/group/get';
    bodyPayload = { id: groupId, chat_id: cleanStr(liveCtx.chatId) };
  } else if (char?.name && char?.chat) {
    endpoint = '/api/chats/get';
    bodyPayload = {
      ch_name: char.name,
      file_name: char.chat,
      avatar_url: char.avatar,
    };
  } else {
    return false;
  }

  try {
    const resp = await globalThis.fetch(endpoint, {
      method: 'POST',
      cache: 'no-store',
      headers: liveCtx.getRequestHeaders(),
      body: JSON.stringify(bodyPayload),
    });
    if (!resp || !resp.ok) return false;
    const disk = await resp.json();
    const meta = Array.isArray(disk) ? disk[0]?.chat_metadata : disk?.chat_metadata || null;
    const bucket = meta?.[L2_WIDGET_META_KEY]?.[cleanWid];
    return Boolean(bucket && cleanStr(bucket.v2?.lastOpId) === cleanOp);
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
  writeFn,
} = {}) {
  if (isHostDestroyedForStore(hostStore, statData, sessionId)) {
    return {
      hostRecord: null,
      ctx: null,
      widgetId: cleanStr(widgetId),
      opId: cleanStr(opId),
      destroyed: true,
      writeResult: undefined,
      writeError: new Error('宿主适配器已销毁'),
      captured: { invoked: false, saveKind: 'none', saveResult: undefined, syncError: null },
      rollbackIfOwned: () => false,
    };
  }

  const { hostRecord, ctx } = getHostContextForStore(hostStore, statData, sessionId);
  const preSnap = capturePreWriteSnapshot(ctx, widgetId);
  const hooks = installTempSaveHooks(ctx);
  let writeResult;
  let writeError = null;
  try {
    writeResult = writeFn();
  } catch (err) {
    writeError = err;
  } finally {
    hooks?.restore();
  }

  const captured = hooks?.captured || { invoked: false, saveKind: 'none', saveResult: undefined, syncError: null };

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
    let explicitlyConfirmed = ack === true || (ack && typeof ack === 'object' && ack.ok === true);
    if (!explicitlyConfirmed && ack === undefined) {
      explicitlyConfirmed = await verifyRealStDiskPersistence(hostRecord, ctx, widgetId, opId);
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
    if (hostRecord?.destroyed) {
      rollbackIfOwned();
      return {
        ok: false,
        destroyed: true,
        saveFailed: true,
        persistenceStatus: 'failed',
        reason: '保存校验期间宿主适配器已销毁，已取消本次提交',
      };
    }
    if (expectedChatId) {
      const liveCtx = hostRecord?.getStContext?.() || ctx;
      if (liveCtx) {
        const liveChat = cleanStr(
          hostRecord?.getActiveChatId ? hostRecord.getActiveChatId(liveCtx) : liveCtx.chatId || ''
        );
        if (liveChat && liveChat !== cleanStr(expectedChatId)) {
          rollbackIfOwned();
          return {
            ok: false,
            chatChanged: true,
            saveFailed: true,
            persistenceStatus: 'failed',
            reason: '保存等待期间已切换聊天，已取消本次提交',
          };
        }
      }
    }
    return { ok: true, persistenceStatus: 'confirmed' };
  }
  return { ok: true, persistenceStatus: 'memory_only' };
}
