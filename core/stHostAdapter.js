/**
 * Native SillyTavern Host Bridge Adapter (`stHostAdapter.js`) for 《道渊 5.5》 v1.0.0.
 *
 * Strict Host Isolation Guarantees:
 *  - Zero relative host script imports! Resolves via `window.SillyTavern?.getContext()`,
 *    `window.Mvu`, and `window.TavernHelper`.
 *  - Zero chat input box DOM writes!
 *  - Safe MVU read fallback: reads `Mvu.getMvuData({ type: 'message', message_id: selectedFloor })` first,
 *    then gracefully falls back to `{ type: 'chat' }` on opening floor 0, with VWD tuple `safeVal` & `$meta` stripping.
 *  - Five-Layer Portrait Manager integration (`modules/portraitManager.js`) + 45s safety timeout on extra-model lock.
 */

import { loadPortraitManager } from './chunkLoader.js';
import {
  DEFAULT_EXTENSION_SETTINGS,
  EXT_SETTINGS_NAMESPACE,
  ensureAndMigrateExtensionSettings,
} from './legacyMigration.js';
import {
  collectRecentCharacterSidecars,
  isDaoyuanCardActive,
  normalizeStatDataTree,
  purifyMysticEyeDomNodes,
  syncExtensionPromptWithHost,
} from './s012Protocol.js';

const EXTRA_ANALYSIS_LOCK_TIMEOUT_MS = 45_000;

/**
 * Waits safely for `Mvu` global initialization with timeout protection.
 * @param {number} [timeoutMs]
 */
export async function waitMvuReadySafe(timeoutMs = 3500) {
  const win = typeof window !== 'undefined' ? window : globalThis;
  if (win?.Mvu && typeof win.Mvu.getMvuData === 'function') {
    return win.Mvu;
  }
  const th = win?.TavernHelper;
  if (th && typeof th.waitGlobalInitialized === 'function') {
    try {
      await Promise.race([
        th.waitGlobalInitialized('Mvu'),
        new Promise((resolve) => setTimeout(resolve, timeoutMs)),
      ]);
    } catch {
      // ignore timeout
    }
  }
  return win?.Mvu || null;
}

/**
 * Safely reads `stat_data` from MVU or chat message variables, stripped of Proxies, VWD tuples, and `$meta` keys.
 * @param {any} stContext
 * @param {string | number} [floorTarget]
 */
export function readSafeDaoyuanStatData(stContext, floorTarget = 'latest') {
  const win = typeof window !== 'undefined' ? window : globalThis;
  const mvu = win?.Mvu;

  let rawStat = null;

  if (mvu && typeof mvu.getMvuData === 'function') {
    try {
      const msgData = mvu.getMvuData({
        type: 'message',
        message_id: floorTarget === 'latest' ? 'latest' : Number(floorTarget),
      });
      if (msgData?.stat_data && typeof msgData.stat_data === 'object') {
        rawStat = msgData.stat_data;
      }
    } catch {
      // fallback to chat-level MVU data
    }

    if (!rawStat) {
      try {
        const chatData = mvu.getMvuData({ type: 'chat' });
        if (chatData?.stat_data && typeof chatData.stat_data === 'object') {
          rawStat = chatData.stat_data;
        }
      } catch {
        // ignore
      }
    }
  }

  if (!rawStat && typeof win?.TavernHelper?.getVariables === 'function') {
    try {
      const vars = win.TavernHelper.getVariables({ type: 'chat' });
      if (vars?.stat_data && typeof vars.stat_data === 'object') {
        rawStat = vars.stat_data;
      }
    } catch {
      // ignore
    }
  }

  if (!rawStat && Array.isArray(stContext?.chat) && stContext.chat.length > 0) {
    const idx =
      floorTarget === 'latest'
        ? stContext.chat.length - 1
        : Math.max(0, Math.min(stContext.chat.length - 1, Number(floorTarget) || 0));
    for (let i = idx; i >= 0; i -= 1) {
      const cand = stContext.chat[i]?.variables?.[0]?.stat_data || stContext.chat[i]?.stat_data;
      if (cand && typeof cand === 'object') {
        rawStat = cand;
        break;
      }
    }
  }

  if (!rawStat) return null;
  return normalizeStatDataTree(rawStat);
}

/**
 * Scans SillyTavern `chat` messages up to 60 floors back with Swipe-level caching.
 */
export function readAggregatedSidecarFromChat(stContext, floorTarget = 'latest') {
  const chat = Array.isArray(stContext?.chat) ? stContext.chat : [];
  if (chat.length === 0) {
    return { 在场: {}, 气运补全: {}, ext_panels: {}, latestFloorNames: [] };
  }
  const maxIdx =
    floorTarget === 'latest'
      ? chat.length - 1
      : Math.max(0, Math.min(chat.length - 1, Number(floorTarget) || 0));
  return collectRecentCharacterSidecars(chat, maxIdx, 60);
}

/**
 * Creates the live SillyTavern host adapter consumed by `createDaoyuanExtensionHud`.
 */
export function createStHostAdapter() {
  const win = typeof window !== 'undefined' ? window : globalThis;
  let selectedFloor = 'latest';
  let focusedSystemFortune = '';
  let mvuExtraAnalysisLock = false;
  let extraLockTimer = null;
  let portraitManager = null;
  let portraitInitPromise = null;
  /** @type {Set<(partial: Record<string, any>) => void>} */
  const settingsListeners = new Set();
  /** @type {Set<(rev: number, reason: string) => void>} */
  const portraitListeners = new Set();

  function getStContext() {
    return win?.SillyTavern?.getContext?.() || null;
  }

  function getSettings() {
    const ctx = getStContext();
    if (!ctx) return { ...DEFAULT_EXTENSION_SETTINGS };
    if (!ctx.extensionSettings) ctx.extensionSettings = {};
    return ensureAndMigrateExtensionSettings(ctx.extensionSettings);
  }

  function saveSettings(partial) {
    const ctx = getStContext();
    const current = getSettings();
    if (partial && typeof partial === 'object') {
      if (typeof partial.focusedSystemFortune === 'string') {
        focusedSystemFortune = partial.focusedSystemFortune;
      }
      const { focusedSystemFortune: _omit, ...persisted } = partial;
      Object.assign(current, persisted);
      if (ctx?.extensionSettings) {
        ctx.extensionSettings[EXT_SETTINGS_NAMESPACE] = current;
      }
      if (typeof ctx?.saveSettingsDebounced === 'function') {
        ctx.saveSettingsDebounced();
      }
    }
    return current;
  }

  async function ensurePortraitManager() {
    if (portraitManager) return portraitManager;
    if (!portraitInitPromise) {
      portraitInitPromise = loadPortraitManager()
        .then(async (mod) => {
          const settings = getSettings();
          const mgr = mod.createPortraitManager({
            win,
            doc: win?.document || null,
            autoSniff: settings.portraitAutoSniff !== false,
            getStContext,
          });
          mgr.onPortraitChange((rev, reason) => {
            for (const cb of portraitListeners) {
              try {
                cb(rev, reason);
              } catch {
                // ignore
              }
            }
          });
          await mgr.init();
          portraitManager = mgr;
          return mgr;
        })
        .catch(() => null);
    }
    return portraitInitPromise;
  }

  function getAssistantFloorIndices(ctx) {
    const chat = Array.isArray(ctx?.chat) ? ctx.chat : [];
    const indices = [];
    for (let i = 0; i < chat.length; i += 1) {
      if (chat[i] && !chat[i].is_user) indices.push(i);
    }
    return indices;
  }

  function getFloorOptions(ctx) {
    const aiIndices = getAssistantFloorIndices(ctx);
    if (aiIndices.length === 0) return [];
    const options = [{ id: 'latest', label: `最新层 (#${aiIndices[aiIndices.length - 1]})` }];
    const recent = aiIndices.slice(-16).reverse();
    for (const idx of recent) {
      options.push({ id: String(idx), label: `#${idx}` });
    }
    return options;
  }

  function resolveEffectiveFloorIndex(ctx) {
    const aiIndices = getAssistantFloorIndices(ctx);
    if (aiIndices.length === 0) return { currentIdx: -1, prevIdx: -1, canPrev: false, canNext: false, isLatest: true };
    const latestIdx = aiIndices[aiIndices.length - 1];
    const currentIdx =
      selectedFloor === 'latest'
        ? latestIdx
        : aiIndices.includes(Number(selectedFloor))
          ? Number(selectedFloor)
          : latestIdx;
    const pos = aiIndices.indexOf(currentIdx);
    const prevIdx = pos > 0 ? aiIndices[pos - 1] : -1;
    return {
      currentIdx,
      prevIdx,
      canPrev: pos > 0,
      canNext: pos >= 0 && pos < aiIndices.length - 1,
      isLatest: selectedFloor === 'latest' || currentIdx === latestIdx,
      aiIndices,
    };
  }

  function stepFloor(delta) {
    const ctx = getStContext();
    const { currentIdx, aiIndices } = resolveEffectiveFloorIndex(ctx);
    if (!aiIndices || aiIndices.length <= 1 || currentIdx < 0) return false;
    const pos = aiIndices.indexOf(currentIdx);
    const nextPos = Math.max(0, Math.min(aiIndices.length - 1, pos + delta));
    if (nextPos === pos) return false;
    selectedFloor = nextPos === aiIndices.length - 1 ? 'latest' : String(aiIndices[nextPos]);
    return true;
  }

  function getSnapshot() {
    const ctx = getStContext();
    const settings = getSettings();
    const floorNav = resolveEffectiveFloorIndex(ctx);
    const statData = readSafeDaoyuanStatData(ctx, selectedFloor);
    const prevStatData = floorNav.prevIdx >= 0 ? readSafeDaoyuanStatData(ctx, floorNav.prevIdx) : null;
    const activeOnDaoyuan = isDaoyuanCardActive(ctx, statData);
    const sidecarData = activeOnDaoyuan
      ? readAggregatedSidecarFromChat(ctx, selectedFloor)
      : { 在场: {}, 气运补全: {}, ext_panels: {}, latestFloorNames: [] };

    const floors = getFloorOptions(ctx);
    const floorLabel =
      floorNav.currentIdx >= 0
        ? floorNav.isLatest
          ? `最新 #${floorNav.currentIdx}`
          : `快照 #${floorNav.currentIdx}`
        : '开局初层';

    return {
      statData: statData || { 世界: {}, 主角: { 气运: {} } },
      prevStatData,
      sidecarData,
      settings,
      activeOnDaoyuan,
      portraits: settings.customPortraits || {},
      portraitRev: portraitManager ? portraitManager.getPortraitRevision() : 0,
      floorId: selectedFloor,
      floorLabel,
      isLatestFloor: floorNav.isLatest,
      canPrevFloor: floorNav.canPrev,
      canNextFloor: floorNav.canNext,
      floors,
    };
  }

  function syncPrompt(isExtraAnalysis = false) {
    const ctx = getStContext();
    const settings = getSettings();
    const statData = readSafeDaoyuanStatData(ctx, 'latest');
    return syncExtensionPromptWithHost({
      stContext: ctx,
      tavernHelper: win?.TavernHelper,
      statData,
      settings,
      focusedSystemFortune,
      isExtraAnalysis: isExtraAnalysis || mvuExtraAnalysisLock,
    });
  }

  function runDomPurifierIfEnabled() {
    const settings = getSettings();
    if (settings.enableDomPurifier !== false && win?.document) {
      purifyMysticEyeDomNodes(win.document);
    }
  }

  function setExtraAnalysisLock(locked) {
    mvuExtraAnalysisLock = Boolean(locked);
    if (extraLockTimer) {
      clearTimeout(extraLockTimer);
      extraLockTimer = null;
    }
    if (mvuExtraAnalysisLock) {
      // 45s safety timeout so an aborted MVU extra-model parse can never lock prompt injection forever
      extraLockTimer = setTimeout(() => {
        mvuExtraAnalysisLock = false;
        extraLockTimer = null;
        syncPrompt(false);
      }, EXTRA_ANALYSIS_LOCK_TIMEOUT_MS);
    }
  }

  async function triggerPortraitRescan(allowRemote = false) {
    const pm = await ensurePortraitManager();
    if (!pm) return null;
    const snap = getSnapshot();
    if (!snap.activeOnDaoyuan) return null;
    const sd = snap.statData || {};
    const known = [
      ...Object.keys(sd.道侣 || {}),
      ...Object.keys(sd.灵宠 || {}),
      ...Object.keys(sd.人物 || {}),
      ...Object.keys(sd.绝色榜 || {}),
      ...Object.keys(snap.sidecarData?.在场 || {}),
    ].filter((n) => n && !n.startsWith('$'));
    pm.setKnownCharacterNames?.(known);
    return pm.rescanAllPortraitSources(allowRemote);
  }

  function destroy() {
    if (extraLockTimer) {
      clearTimeout(extraLockTimer);
      extraLockTimer = null;
    }
    settingsListeners.clear();
    portraitListeners.clear();
    portraitManager?.destroy?.();
    portraitManager = null;
    portraitInitPromise = null;
  }

  return {
    getStContext,
    getSettings,
    getSnapshot,
    ensurePortraitManager,
    getPortraitManager: () => portraitManager,
    triggerPortraitRescan,
    onPortraitChange: (cb) => {
      if (typeof cb === 'function') portraitListeners.add(cb);
      return () => portraitListeners.delete(cb);
    },
    onSettingsChanged: (cb) => {
      if (typeof cb === 'function') settingsListeners.add(cb);
      return () => settingsListeners.delete(cb);
    },
    onUpdateSettings: (partial) => {
      saveSettings(partial);
      syncPrompt(false);
      for (const cb of settingsListeners) {
        try {
          cb(partial || {});
        } catch {
          // ignore
        }
      }
    },
    onSelectFloor: (floorId) => {
      selectedFloor = floorId || 'latest';
    },
    stepFloor,
    resetFloorToLatest: () => {
      selectedFloor = 'latest';
    },
    setExtraAnalysisLock,
    getExtraAnalysisLock: () => mvuExtraAnalysisLock,
    syncPrompt,
    runDomPurifierIfEnabled,
    destroy,
  };
}
