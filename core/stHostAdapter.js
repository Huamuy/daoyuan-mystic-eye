/**
 * Native SillyTavern Host Bridge Adapter (`stHostAdapter.js`) for 《道渊 5.5》 v1.0.0.
 *
 * Strict Host Isolation Guarantees:
 *  - Zero relative host script imports! Always resolves via `window.SillyTavern?.getContext()`,
 *    `window.Mvu`, and `window.TavernHelper` so both global `public/scripts/extensions/third-party/` and
 *    single-user `data/<user>/extensions/` + TauriTavern installations work identically.
 *  - Zero chat input box DOM writes!
 *  - Safe MVU read fallback: reads `Mvu.getMvuData({ type: 'message', message_id: selectedFloor })` first,
 *    then gracefully falls back to `{ type: 'chat' }` on opening floor 0.
 */

import {
  DEFAULT_EXTENSION_SETTINGS,
  EXT_SETTINGS_NAMESPACE,
  ensureAndMigrateExtensionSettings,
} from './legacyMigration.js';
import {
  isDaoyuanCardActive,
  parseMysticEyeSidecarFromText,
  purifyMysticEyeDomNodes,
  syncExtensionPromptWithHost,
} from './s012Protocol.js';

/**
 * Waits safely for `Mvu` global initialization with timeout protection so non-MVU setups never hang.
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
 * Safely reads `stat_data` from MVU or chat message variables without returning reactive Proxy references.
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

  // Secondary fallback via TavernHelper.getVariables if MVU wrapper is initializing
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

  // Tertiary fallback from SillyTavern chat message metadata (`chat[idx].variables`)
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

  try {
    return JSON.parse(JSON.stringify(rawStat));
  } catch {
    return rawStat;
  }
}

/**
 * Scans SillyTavern `chat` messages from selected floor backwards to aggregate `<MysticEyeData>` sidecars.
 */
export function readAggregatedSidecarFromChat(stContext, floorTarget = 'latest') {
  const chat = Array.isArray(stContext?.chat) ? stContext.chat : [];
  if (chat.length === 0) {
    return { 在场: {}, 气运补全: {}, ext_panels: {} };
  }

  const maxIdx =
    floorTarget === 'latest'
      ? chat.length - 1
      : Math.max(0, Math.min(chat.length - 1, Number(floorTarget) || 0));

  const mergedPresent = {};
  const mergedBackfill = {};
  const mergedExtPanels = {};
  let latestHitIdx = -1;

  const minScan = Math.max(0, maxIdx - 12);
  for (let i = minScan; i <= maxIdx; i += 1) {
    const msg = chat[i];
    if (!msg || msg.is_user) continue;
    const parsed = parseMysticEyeSidecarFromText(String(msg.mes || ''));
    if (!parsed) continue;
    latestHitIdx = i;

    for (const [cName, cVal] of Object.entries(parsed.在场 || {})) {
      mergedPresent[cName] = {
        ...(mergedPresent[cName] || {}),
        ...cVal,
      };
    }
    Object.assign(mergedBackfill, parsed.气运补全 || {});
    Object.assign(mergedExtPanels, parsed.ext_panels || {});
  }

  // Mark characters explicitly present on the newest scanned AI message
  if (latestHitIdx >= 0) {
    const newestParsed = parseMysticEyeSidecarFromText(String(chat[latestHitIdx]?.mes || ''));
    const newestNames = new Set(Object.keys(newestParsed?.在场 || {}));
    for (const k of Object.keys(mergedPresent)) {
      if (!newestNames.has(k) && latestHitIdx === maxIdx) {
        delete mergedPresent[k];
      }
    }
  }

  return {
    在场: mergedPresent,
    气运补全: mergedBackfill,
    ext_panels: mergedExtPanels,
  };
}

/**
 * Creates the live SillyTavern host adapter consumed by `createDaoyuanExtensionHud`.
 */
export function createStHostAdapter() {
  const win = typeof window !== 'undefined' ? window : globalThis;
  let selectedFloor = 'latest';
  let focusedSystemFortune = '';
  let mvuExtraAnalysisLock = false;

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

  function getFloorOptions(ctx) {
    const chat = Array.isArray(ctx?.chat) ? ctx.chat : [];
    if (chat.length === 0) return [];
    const options = [{ id: 'latest', label: `最新楼层 (#${chat.length - 1})` }];
    const minIdx = Math.max(0, chat.length - 8);
    for (let i = chat.length - 1; i >= minIdx; i -= 1) {
      if (!chat[i]?.is_user) {
        options.push({ id: String(i), label: `第 ${i} 层快照` });
      }
    }
    return options;
  }

  function getSnapshot() {
    const ctx = getStContext();
    const settings = getSettings();
    const statData = readSafeDaoyuanStatData(ctx, selectedFloor);
    const activeOnDaoyuan = isDaoyuanCardActive(ctx, statData);
    const sidecarData = activeOnDaoyuan
      ? readAggregatedSidecarFromChat(ctx, selectedFloor)
      : { 在场: {}, 气运补全: {}, ext_panels: {} };

    const floors = getFloorOptions(ctx);
    const floorLabel =
      selectedFloor === 'latest'
        ? floors[0]?.label || '最新楼层'
        : `第 ${selectedFloor} 层快照`;

    return {
      statData: statData || { 世界: {}, 主角: { 气运: {} } },
      sidecarData,
      settings,
      activeOnDaoyuan,
      portraits: settings.customPortraits || {},
      floorLabel,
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

  return {
    getStContext,
    getSettings,
    getSnapshot,
    onUpdateSettings: (partial) => {
      saveSettings(partial);
      syncPrompt(false);
    },
    onSelectFloor: (floorId) => {
      selectedFloor = floorId || 'latest';
    },
    resetFloorToLatest: () => {
      selectedFloor = 'latest';
    },
    setExtraAnalysisLock: (locked) => {
      mvuExtraAnalysisLock = Boolean(locked);
    },
    syncPrompt,
    runDomPurifierIfEnabled,
  };
}
