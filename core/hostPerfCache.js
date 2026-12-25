/**
 * Host Adapter Performance & Safe Invalidation Cache Layer (`core/hostPerfCache.js`).
 *
 * Pure browser-native ES Module (zero npm/TS/JSX).
 * Strict safety invariants:
 *  - Cross-frame probe cache uses 80ms TTL + iframe count + live `isConnected && contentWindow`
 *    verification + live root/child `Mvu`/`TavernHelper` identity check, invalidated immediately
 *    on chat change, floor render, rollback, or adapter destroy.
 *  - Settings cache combines `WeakMap<extSettingsRoot>`, `settingsRev`, `getL2RegistryVersion()`,
 *    and top-level scalar fingerprint so in-place test/external mutations never read stale data.
 *  - Zero cross-chat or cross-floor dirty cache pollution.
 */

import * as l2RegMod from '../modules/l2WidgetRegistry.js';

const CROSS_FRAME_PROBE_TTL_MS = 80;

const PURE_UI_SETTINGS_KEYS = new Set([
  'theme',
  'hudMaxWidthPx',
  'minimized',
  'desktopOrbPos',
  'desktopDrawerPos',
  'mobileOrbDock',
  'enableDomPurifier',
  'portraitAutoSniff',
]);

const PROMPT_AFFECTING_SETTINGS_KEYS = new Set([
  'enabled',
  'extraApi',
  'promptManager',
  'focusedSystemFortune',
  'enableProtocolInjection',
]);

/** @type {WeakMap<object, boolean>} */
const sameOriginWindowAccessCache = new WeakMap();
/** @type {WeakMap<object, any>} */
const safeParentWindowCache = new WeakMap();
/** @type {WeakMap<object, { epoch: number, ts: number, iframeCount: number, framesLen: number, frameChecks: Array<{ el: any, win: any }>, winBindings: Array<{ win: any, mvu: any, th: any }>, probe: any }>} */
const crossFrameProbeCache = new WeakMap();
/** @type {WeakMap<object, any>} */
const normalizedStatMemo = new WeakMap();

let globalProbeEpoch = 0;

/**
 * Classifies browser cross-origin SecurityError exceptions so cross-origin frame probes
 * stay silent while genuine runtime bugs still surface via `console.warn`.
 * @param {any} err
 * @returns {boolean}
 */
export function isCrossOriginSecurityError(err) {
  if (!err) return false;
  const name = String(err?.name || '');
  const msg = String(err?.message || '');
  return (
    name === 'SecurityError' ||
    /blocked a frame with origin|cross-origin|permission denied to access property/i.test(msg)
  );
}

export function logUnexpectedFrameError(contextLabel, err) {
  if (isCrossOriginSecurityError(err)) return;
  console.warn(`[stHostAdapter] ${contextLabel}:`, err);
}

export function isWindowSameOriginAccessible(w) {
  if (!w || typeof w !== 'object') return false;
  if (sameOriginWindowAccessCache.has(w)) {
    return sameOriginWindowAccessCache.get(w) === true;
  }
  try {
    void w.Mvu;
    void w.TavernHelper;
    void w.document;
    sameOriginWindowAccessCache.set(w, true);
    return true;
  } catch (err) {
    sameOriginWindowAccessCache.set(w, false);
    logUnexpectedFrameError('same-origin frame probe failed', err);
    return false;
  }
}

/**
 * Safely probes `win.parent` with per-window WeakMap caching:
 * silently returns `null` on cross-origin `SecurityError`, warns on unexpected errors.
 * @param {any} rootWin
 * @returns {any | null}
 */
export function probeSafeParentWindow(rootWin) {
  if (!rootWin || typeof rootWin !== 'object') return null;
  if (safeParentWindowCache.has(rootWin)) {
    return safeParentWindowCache.get(rootWin);
  }
  let resolvedParent = null;
  try {
    const p = rootWin.parent;
    if (p && p !== rootWin && isWindowSameOriginAccessible(p)) {
      resolvedParent = p;
    }
  } catch (err) {
    logUnexpectedFrameError('parent window probe failed', err);
    resolvedParent = null;
  }
  safeParentWindowCache.set(rootWin, resolvedParent);
  return resolvedParent;
}

function readWindowIframeCount(baseWin) {
  try {
    const doc = baseWin?.document;
    if (!doc) return -1;
    if (typeof doc.getElementsByTagName === 'function') {
      const list = doc.getElementsByTagName('iframe');
      if (list && typeof list.length === 'number') return list.length;
    }
    if (typeof doc.querySelectorAll === 'function') {
      const list = doc.querySelectorAll('iframe');
      if (list && typeof list.length === 'number') return list.length;
    }
  } catch (err) {
    logUnexpectedFrameError('iframe count probe failed', err);
  }
  return -1;
}

function readWindowFramesLen(baseWin) {
  try {
    const len = Number(baseWin?.frames?.length);
    return Number.isFinite(len) ? len : 0;
  } catch (err) {
    logUnexpectedFrameError('window.frames length probe failed', err);
    return -1;
  }
}

function scanSameOriginWindowsWithChecks(baseWin) {
  const out = [];
  const frameChecks = [];
  const visited = new Set();
  const queue = [baseWin];

  const parentWin = probeSafeParentWindow(baseWin);
  if (parentWin && parentWin !== baseWin) {
    queue.push(parentWin);
  }

  while (queue.length > 0 && out.length < 32) {
    const w = queue.shift();
    if (!w || visited.has(w)) continue;
    visited.add(w);
    out.push(w);

    // 1. Probe same-origin DOM <iframe> elements
    try {
      const iframes = w.document?.querySelectorAll?.('iframe');
      if (iframes && typeof iframes.length === 'number') {
        for (let i = 0; i < iframes.length; i += 1) {
          try {
            const el = iframes[i];
            const cw = el?.contentWindow;
            if (cw && !visited.has(cw) && isWindowSameOriginAccessible(cw)) {
              frameChecks.push({ el, win: cw });
              queue.push(cw);
            }
          } catch (err) {
            logUnexpectedFrameError('iframe contentWindow probe failed', err);
          }
        }
      }
    } catch (err) {
      logUnexpectedFrameError('document iframe scan failed', err);
    }

    // 2. Probe window.frames array-like fallback (covers TauriTavern / lightweight frame hosts)
    try {
      const frames = w.frames;
      const len = Number(frames?.length) || 0;
      for (let i = 0; i < len && i < 24; i += 1) {
        try {
          const fw = frames[i];
          if (fw && !visited.has(fw) && isWindowSameOriginAccessible(fw)) {
            queue.push(fw);
          }
        } catch (err) {
          logUnexpectedFrameError('window.frames entry probe failed', err);
        }
      }
    } catch (err) {
      logUnexpectedFrameError('window.frames list access failed', err);
    }
  }
  return { windows: out, frameChecks };
}

/**
 * Safely enumerates the host window, accessible same-origin parent, plus all accessible
 * same-origin child iframe windows.
 * @param {any} [rootWin]
 * @returns {any[]}
 */
export function collectSameOriginWindows(rootWin) {
  const baseWin = rootWin || (typeof window !== 'undefined' ? window : globalThis);
  if (!baseWin) return [];
  return resolveCrossFrameMvuAndTavernHelper(baseWin).windows;
}

/**
 * Invalidates cached cross-frame MVU/TavernHelper probes.
 * Pass `rootWin` to drop only that window, or omit to bump global epoch.
 * @param {any} [rootWin]
 */
export function invalidateCrossFrameProbeCache(rootWin = null) {
  if (rootWin && typeof rootWin === 'object') {
    crossFrameProbeCache.delete(rootWin);
    return;
  }
  globalProbeEpoch += 1;
}

function isCachedProbeStillLive(baseWin, cached, now) {
  if (!cached || cached.epoch !== globalProbeEpoch) return false;
  if (now - cached.ts >= CROSS_FRAME_PROBE_TTL_MS) return false;
  if (readWindowIframeCount(baseWin) !== cached.iframeCount) return false;
  if (readWindowFramesLen(baseWin) !== cached.framesLen) return false;

  for (let i = 0; i < cached.frameChecks.length; i += 1) {
    const check = cached.frameChecks[i];
    try {
      if (!check.el || check.el.isConnected !== true || check.el.contentWindow !== check.win) {
        return false;
      }
    } catch (err) {
      logUnexpectedFrameError('cached iframe liveness check failed', err);
      return false;
    }
  }

  for (let i = 0; i < cached.winBindings.length; i += 1) {
    const b = cached.winBindings[i];
    try {
      if (b.win?.closed) return false;
      if (b.win?.Mvu !== b.mvu || b.win?.TavernHelper !== b.th) return false;
    } catch (err) {
      logUnexpectedFrameError('cached window binding check failed', err);
      return false;
    }
  }

  return true;
}

/**
 * Discovers all accessible `Mvu` and `TavernHelper` runtime instances across the host window
 * and all same-origin frames with an 80ms live-verified cache.
 * @param {any} [rootWin]
 */
export function resolveCrossFrameMvuAndTavernHelper(rootWin) {
  const baseWin = rootWin || (typeof window !== 'undefined' ? window : globalThis);
  if (!baseWin || typeof baseWin !== 'object') {
    return {
      windows: [],
      mvuList: [],
      tavernHelperList: [],
      primaryMvu: null,
      primaryTavernHelper: null,
    };
  }

  const now = Date.now();
  const cached = crossFrameProbeCache.get(baseWin);
  if (cached && isCachedProbeStillLive(baseWin, cached, now)) {
    return cached.probe;
  }

  const iframeCount = readWindowIframeCount(baseWin);
  const framesLen = readWindowFramesLen(baseWin);
  const { windows: wins, frameChecks } = scanSameOriginWindowsWithChecks(baseWin);
  const mvuList = [];
  const tavernHelperList = [];
  const winBindings = [];
  const seenMvu = new Set();
  const seenTh = new Set();

  for (const w of wins) {
    let curMvu;
    let curTh;
    try {
      curMvu = w?.Mvu;
      if (curMvu && typeof curMvu === 'object' && !seenMvu.has(curMvu)) {
        seenMvu.add(curMvu);
        mvuList.push({ win: w, mvu: curMvu });
      }
    } catch (err) {
      logUnexpectedFrameError('Mvu property probe failed', err);
    }
    try {
      curTh = w?.TavernHelper;
      if (curTh && typeof curTh === 'object' && !seenTh.has(curTh)) {
        seenTh.add(curTh);
        tavernHelperList.push({ win: w, tavernHelper: curTh });
      }
    } catch (err) {
      logUnexpectedFrameError('TavernHelper property probe failed', err);
    }
    winBindings.push({ win: w, mvu: curMvu, th: curTh });
  }

  const probe = {
    windows: wins,
    mvuList,
    tavernHelperList,
    primaryMvu: mvuList[0]?.mvu || null,
    primaryTavernHelper: tavernHelperList[0]?.tavernHelper || null,
  };

  crossFrameProbeCache.set(baseWin, {
    epoch: globalProbeEpoch,
    ts: now,
    iframeCount,
    framesLen,
    frameChecks,
    winBindings,
    probe,
  });

  return probe;
}

/**
 * Memoizes `normalizeStatDataTree(rawStat)` for read-only historical stat references
 * such as `prevRawStat` without cross-chat or cross-floor sharing.
 * @param {any} rawStat
 * @param {(raw: any) => any} normalizeFn
 */
export function getMemoizedNormalizedStat(rawStat, normalizeFn) {
  if (!rawStat || typeof rawStat !== 'object') return null;
  if (normalizedStatMemo.has(rawStat)) {
    return normalizedStatMemo.get(rawStat);
  }
  const normalized = normalizeFn(rawStat);
  if (normalized && typeof normalized === 'object') {
    normalizedStatMemo.set(rawStat, normalized);
  }
  return normalized;
}

/**
 * Lightweight top-level scalar fingerprint for `extensionSettings[EXT_SETTINGS_NAMESPACE]`.
 * Detects external or test in-place mutations even when object identity stays unchanged.
 * @param {any} raw
 * @returns {string}
 */
export function buildSettingsScalarFingerprint(raw) {
  if (!raw || typeof raw !== 'object') return '';
  const ea = raw.extraApi && typeof raw.extraApi === 'object' ? raw.extraApi : null;
  const pm = raw.promptManager && typeof raw.promptManager === 'object' ? raw.promptManager : null;
  const pbLen = Array.isArray(pm?.playbooks)
    ? pm.playbooks.length
    : Array.isArray(pm?.playbooks?.entries)
      ? pm.playbooks.entries.length
      : -1;
  const entriesLen = Array.isArray(pm?.entries) ? pm.entries.length : -1;
  const wpCount =
    pm?.widgetPrompts && typeof pm.widgetPrompts === 'object'
      ? Object.keys(pm.widgetPrompts).length
      : -1;
  const cloud = raw.l2WidgetCloud && typeof raw.l2WidgetCloud === 'object' ? raw.l2WidgetCloud : null;
  const remoteLen = Array.isArray(raw.l2WidgetRemoteManifest) ? raw.l2WidgetRemoteManifest.length : -1;

  return [
    raw.enabled,
    raw.theme,
    raw.genderFilterMode,
    raw.hudMaxWidthPx,
    raw.debugForceUnlock,
    raw.enableDomPurifier,
    raw.portraitAutoSniff,
    raw.enableProtocolInjection,
    raw.minimized,
    ea?.enabled,
    ea?.provider,
    ea?.model,
    ea?.baseUrl,
    ea?.apiKey,
    ea?.timeoutSec,
    pm?.mode ?? pm?.presetMode,
    pm?.playbookEnabled,
    pbLen,
    entriesLen,
    wpCount,
    pm?.uploadedPresetName,
    cloud?.enabled,
    cloud?.branch,
    remoteLen,
  ].join('|');
}

/**
 * Creates a safe `getSettings()` normalizer cache backed by `WeakMap<extSettingsRoot>` +
 * `settingsRev` + `getL2RegistryVersion()` + scalar fingerprint.
 */
export function createSettingsCache({
  namespace,
  computeNormalized,
}) {
  /** @type {WeakMap<object, { rawRef: any, settingsRev: number, regVer: number, scalarSig: string, normalized: any }>} */
  const cache = new WeakMap();
  let settingsRev = 0;

  return {
    get(extSettingsRoot) {
      if (!extSettingsRoot || typeof extSettingsRoot !== 'object') {
        return computeNormalized(extSettingsRoot);
      }
      const raw = extSettingsRoot[namespace];
      const regVer = l2RegMod.getL2RegistryVersion?.() ?? 0;
      const scalarSig = buildSettingsScalarFingerprint(raw);
      const hit = cache.get(extSettingsRoot);
      if (
        hit &&
        raw &&
        hit.rawRef === raw &&
        hit.settingsRev === settingsRev &&
        hit.regVer === regVer &&
        hit.scalarSig === scalarSig
      ) {
        return hit.normalized;
      }
      const normalized = computeNormalized(extSettingsRoot);
      cache.set(extSettingsRoot, {
        rawRef: extSettingsRoot[namespace],
        settingsRev,
        regVer,
        scalarSig: buildSettingsScalarFingerprint(extSettingsRoot[namespace]),
        normalized,
      });
      return normalized;
    },
    bump(extSettingsRoot = null) {
      settingsRev += 1;
      if (extSettingsRoot && typeof extSettingsRoot === 'object') {
        cache.delete(extSettingsRoot);
      }
    },
  };
}

/**
 * Returns true when `partial` only touches pure UI/geometry/display keys and never
 * touches prompt-affecting keys (`enabled`, `extraApi`, `promptManager`, `focusedSystemFortune`).
 * @param {any} partial
 * @returns {boolean}
 */
export function isPureUiSettingsPatch(partial) {
  if (!partial || typeof partial !== 'object') return false;
  const keys = Object.keys(partial);
  if (keys.length === 0) return false;
  for (const key of keys) {
    if (PROMPT_AFFECTING_SETTINGS_KEYS.has(key)) return false;
    if (!PURE_UI_SETTINGS_KEYS.has(key)) return false;
  }
  return true;
}

/**
 * O(1) idempotent syncer for `useTransientPromptManager: true` mode, where `EXT_PROMPT_ID`
 * is always cleared to `""` on the host without scanning chat floors or cross-frame iframes.
 */
export function createTransientPromptSyncer({
  extPromptId,
  isDaoyuanCardActive,
}) {
  let lastCtx = null;
  let lastChatId = '';
  let lastSetFn = null;
  let lastCleared = false;

  return {
    sync({ stContext, activeChatId, settings, isExtraAnalysis }) {
      const setFn = typeof stContext?.setExtensionPrompt === 'function' ? stContext.setExtensionPrompt : null;
      const activeOnDaoyuan =
        Boolean(settings?.enabled !== false) &&
        !isExtraAnalysis &&
        Boolean(stContext && isDaoyuanCardActive(stContext, null));

      if (
        lastCleared &&
        lastCtx === stContext &&
        lastChatId === activeChatId &&
        lastSetFn === setFn
      ) {
        return { activeOnDaoyuan, promptText: '' };
      }

      if (setFn) {
        stContext.setExtensionPrompt(extPromptId, '', 1, 1);
      }
      lastCtx = stContext;
      lastChatId = activeChatId;
      lastSetFn = setFn;
      lastCleared = true;
      return { activeOnDaoyuan, promptText: '' };
    },
    invalidate() {
      lastCtx = null;
      lastChatId = '';
      lastSetFn = null;
      lastCleared = false;
    },
  };
}

/**
 * Tracks which floor indices in `chatMetadata[extraKey]` have persisted extra sidecar entries
 * so 60-floor W03 roster scans skip empty floors in O(1).
 */
export function createExtraSidecarFloorIndex(metaKey) {
  /** @type {WeakMap<object, Map<string, Set<number>>>} */
  const storeIndex = new WeakMap();

  function getOrBuildChatSet(rawStore, chatKey) {
    let byChat = storeIndex.get(rawStore);
    if (!byChat) {
      byChat = new Map();
      for (const fullKey of Object.keys(rawStore)) {
        const sep = fullKey.indexOf('::');
        if (sep <= 0) continue;
        const cKey = fullKey.slice(0, sep);
        const rest = fullKey.slice(sep + 2);
        const sep2 = rest.indexOf('::');
        const floorSeg = sep2 >= 0 ? rest.slice(0, sep2) : rest;
        const fNum = Number(floorSeg);
        if (!Number.isInteger(fNum) || fNum < 0) continue;
        let set = byChat.get(cKey);
        if (!set) {
          set = new Set();
          byChat.set(cKey, set);
        }
        set.add(fNum);
      }
      storeIndex.set(rawStore, byChat);
    }
    return byChat.get(chatKey) || null;
  }

  return {
    mayHaveFloor(ctx, floorIdx, inMemHasKey) {
      if (inMemHasKey) return true;
      const rawStore = ctx?.chatMetadata?.[metaKey];
      if (!rawStore || typeof rawStore !== 'object' || Array.isArray(rawStore)) return false;
      if (!Number.isInteger(floorIdx) || floorIdx < 0) return true;
      const chatKey = String(ctx?.chatId || ctx?.characterId || 'default');
      const set = getOrBuildChatSet(rawStore, chatKey);
      return Boolean(set && set.has(floorIdx));
    },
    invalidate(ctx) {
      const rawStore = ctx?.chatMetadata?.[metaKey];
      if (rawStore && typeof rawStore === 'object') {
        storeIndex.delete(rawStore);
      }
    },
  };
}

/**
 * Dispatches `onParallelStatePersisted` notifications according to Contracts 3 & 4:
 *  - Respects `silentSelfRefresh` to suppress self-initiated widget re-renders.
 *  - Routes `changedDomains` (`lingxi`, `widgetIds`) with minimal granularity.
 *  - For `channel === 'ui-action'`, never triggers full `extraSidecarParsedListeners` redraws;
 *    when `lingxiFormChanged === true`, notifies `portraitListeners` for <1ms in-place portrait refresh.
 */
export function dispatchParallelStatePersisted(
  meta,
  {
    emitWidgetStateChanged,
    extraSidecarParsedListeners,
    portraitListeners,
    getPortraitRevision,
  }
) {
  const domains = meta?.changedDomains && typeof meta.changedDomains === 'object'
    ? meta.changedDomains
    : null;

  if (!meta?.silentSelfRefresh) {
    if (!domains || domains.lingxi) {
      emitWidgetStateChanged('tianming-zaohua-tai');
    }
    if (Array.isArray(domains?.widgetIds)) {
      for (const wid of domains.widgetIds) {
        if (wid && wid !== 'tianming-zaohua-tai') {
          emitWidgetStateChanged(wid);
        }
      }
    }
  }

  if (meta?.channel !== 'ui-action') {
    for (const cb of extraSidecarParsedListeners) {
      try {
        cb({ parsed: null, meta: { source: 'parallel-floor', ...(meta || {}) } });
      } catch (err) {
        console.warn('[MysticEye] parallelStatePersisted listener error:', err);
      }
    }
  } else if (domains?.lingxiFormChanged) {
    const rev = typeof getPortraitRevision === 'function' ? Number(getPortraitRevision()) || 0 : 0;
    for (const cb of portraitListeners) {
      try {
        cb(rev, 'lingxi-form-change');
      } catch (err) {
        console.warn('[MysticEye] portraitListener on lingxiFormChanged error:', err);
      }
    }
  }
}

/**
 * Coalesces concurrent `ensureUnlockedLazyWidgetsLoaded` batches so hydration emits at most once
 * after all concurrent wakes settle.
 */
export function createBatchHydrationGate(onFlush) {
  let activeDepth = 0;
  /** @type {Set<string>} */
  const pendingIds = new Set();
  let lastReason = 'lazy-widget-hydrated';

  return {
    enter() {
      activeDepth += 1;
    },
    record(ids, reason) {
      if (Array.isArray(ids)) {
        for (const id of ids) {
          if (id) pendingIds.add(id);
        }
      }
      if (reason) lastReason = reason;
    },
    exit() {
      activeDepth = Math.max(0, activeDepth - 1);
      if (activeDepth === 0 && pendingIds.size > 0) {
        const flushed = Array.from(pendingIds);
        pendingIds.clear();
        onFlush(flushed, lastReason);
      }
    },
  };
}
