/**
 * Native SillyTavern Host Bridge Adapter (`stHostAdapter.js`) for 《道渊 5.5》 v1.3.0.
 *
 * Strict Host Isolation & Anti-Blank Guarantees:
 *  - Zero relative host script imports! Resolves via `window.SillyTavern?.getContext()`,
 *    `window.Mvu`, and `window.TavernHelper`.
 *  - Zero chat input box DOM writes!
 *  - Latest-Valid-Floor Anti-Blank Anchoring: Removes manual historical floor stepping; when the user just sent
 *    a message or AI is currently streaming and the trailing floor lacks a valid `stat_data.主角` snapshot,
 *    automatically reverse-scans backward to anchor on the most recent floor with valid MVU state (falling back to
 *    chat-level MVU variables on opening turn 0), preventing any mid-generation blank flash.
 *  - Built-in Independent Extra-Model Sidecar Engine integration (`extraApiEngine.js`) with non-destructive cache
 *    merging and 180s reasoning-model timeout tolerance.
 */

import { loadPortraitManager } from './chunkLoader.js';
import {
  createExtraApiEngine,
  getExtraApiProviderLabel,
  invokeSilentStGeneration,
  normalizeExtraApiConfig,
  parseExtraModelSidecarOutput,
  sanitizeExtraApiForPublic,
  validateExtraApiCredentials,
} from './extraApiEngine.js';
import {
  DEFAULT_EXTENSION_SETTINGS,
  DEFAULT_USER_PORTRAITS,
  EXT_SETTINGS_NAMESPACE,
  ensureAndMigrateExtensionSettings,
  normalizeUserDefaultPortraitsSettings,
} from './legacyMigration.js';
import {
  buildImmediateL2ActionMessages,
  buildLivePayloadPreview,
  buildMainChatTransientInjections,
  compileWidgetPromptsForChannel,
  importPromptManagerConfigJson,
  inspectAvailableTavernPresets,
  normalizePromptManagerConfig,
  readTavernPresetByName,
  resetCorePromptEntries,
  resetWidgetPromptToDefault,
} from './promptManager.js';
import {
  collectRecentCharacterSidecars,
  injectTransientMainChatPrompts,
  isDaoyuanCardActive,
  normalizeStatDataTree,
  purifyMysticEyeDomNodes,
  syncExtensionPromptWithHost,
} from './s012Protocol.js';
import {
  L2_WIDGET_METADATA_KEY,
  dispatchL2WidgetsRollbackFloor,
  dispatchL2WidgetsSidecarIngest,
  getL2WidgetDebugForceUnlock,
  mutateStatDataSafe,
  setL2WidgetDebugForceUnlock,
} from '../modules/l2WidgetRegistry.js';

const EXTRA_ANALYSIS_LOCK_TIMEOUT_MS = 180_000;

function hasValidDaoyuanProtagonistStat(rawStat) {
  if (!rawStat || typeof rawStat !== 'object') return false;
  const hero = rawStat.主角;
  if (!hero || typeof hero !== 'object') return false;
  return (
    Object.keys(hero).some((k) => !k.startsWith('$')) &&
    (hero.姓名 !== undefined ||
      hero.境界 !== undefined ||
      hero.气运 !== undefined ||
      hero.生命 !== undefined)
  );
}

function readFloorStatRawAt(stContext, mvu, floorIdx) {
  if (mvu && typeof mvu.getMvuData === 'function') {
    try {
      const msgData = mvu.getMvuData({ type: 'message', message_id: floorIdx });
      if (hasValidDaoyuanProtagonistStat(msgData?.stat_data)) {
        return msgData.stat_data;
      }
    } catch {
      // fallback to message object variables
    }
  }
  const msg = Array.isArray(stContext?.chat) ? stContext.chat[floorIdx] : null;
  if (!msg || typeof msg !== 'object') return null;
  const swipeId = Number.isInteger(msg.swipe_id) ? msg.swipe_id : 0;
  const cand =
    msg.variables?.[swipeId]?.stat_data ||
    msg.variables?.[0]?.stat_data ||
    msg.stat_data ||
    null;
  return hasValidDaoyuanProtagonistStat(cand) ? cand : null;
}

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
 * Reverse-scans chat messages from the end to find the latest floor containing valid `stat_data.主角`
 * (preventing mid-send / streaming blank flashes), plus the previous valid floor for delta badges.
 * @param {any} stContext
 */
export function resolveLatestValidFloorSnapshot(stContext) {
  const win = typeof window !== 'undefined' ? window : globalThis;
  const mvu = win?.Mvu;
  const chat = Array.isArray(stContext?.chat) ? stContext.chat : [];

  let latestValidIdx = -1;
  let latestRawStat = null;
  let prevValidIdx = -1;
  let prevRawStat = null;

  for (let i = chat.length - 1; i >= 0; i -= 1) {
    const raw = readFloorStatRawAt(stContext, mvu, i);
    if (!raw) continue;
    if (latestValidIdx < 0) {
      latestValidIdx = i;
      latestRawStat = raw;
    } else {
      prevValidIdx = i;
      prevRawStat = raw;
      break;
    }
  }

  // Fallback to MVU latest / chat-level state when opening floor 0 hasn't stamped message variables yet
  if (!latestRawStat && mvu && typeof mvu.getMvuData === 'function') {
    try {
      const msgLatest = mvu.getMvuData({ type: 'message', message_id: 'latest' });
      if (hasValidDaoyuanProtagonistStat(msgLatest?.stat_data)) {
        latestRawStat = msgLatest.stat_data;
      }
    } catch {
      // ignore
    }
    if (!latestRawStat) {
      try {
        const chatData = mvu.getMvuData({ type: 'chat' });
        if (hasValidDaoyuanProtagonistStat(chatData?.stat_data)) {
          latestRawStat = chatData.stat_data;
        }
      } catch {
        // ignore
      }
    }
  }

  if (!latestRawStat && typeof win?.TavernHelper?.getVariables === 'function') {
    try {
      const vars = win.TavernHelper.getVariables({ type: 'chat' });
      if (hasValidDaoyuanProtagonistStat(vars?.stat_data)) {
        latestRawStat = vars.stat_data;
      }
    } catch {
      // ignore
    }
  }

  // Fallback display floor number: prefer latestValidIdx, else last assistant message index
  let displayFloorIdx = latestValidIdx;
  if (displayFloorIdx < 0 && chat.length > 0) {
    for (let i = chat.length - 1; i >= 0; i -= 1) {
      if (chat[i] && !chat[i].is_user) {
        displayFloorIdx = i;
        break;
      }
    }
  }

  return {
    latestValidIdx,
    prevValidIdx,
    displayFloorIdx,
    statData: latestRawStat ? normalizeStatDataTree(latestRawStat) : null,
    prevStatData: prevRawStat ? normalizeStatDataTree(prevRawStat) : null,
  };
}

/**
 * Safely reads `stat_data` from MVU or chat message variables, stripped of Proxies, VWD tuples, and `$meta` keys.
 * When `floorTarget === 'latest'`, automatically reverse-anchors on the most recent floor with valid `stat_data.主角`
 * so newly sent User messages or in-flight AI streams never flash the HUD empty.
 * @param {any} stContext
 * @param {string | number} [floorTarget]
 */
export function readSafeDaoyuanStatData(stContext, floorTarget = 'latest') {
  if (floorTarget === 'latest' || floorTarget === undefined || floorTarget === null) {
    return resolveLatestValidFloorSnapshot(stContext).statData;
  }
  const win = typeof window !== 'undefined' ? window : globalThis;
  const mvu = win?.Mvu;
  const idx = Number(floorTarget);
  if (Number.isInteger(idx) && idx >= 0) {
    const exact = readFloorStatRawAt(stContext, mvu, idx);
    if (exact) return normalizeStatDataTree(exact);
  }
  return resolveLatestValidFloorSnapshot(stContext).statData;
}

/**
 * Scans SillyTavern `chat` messages up to 60 floors back with Swipe-level caching.
 */
export function readAggregatedSidecarFromChat(stContext, maxFloorIdx = -1) {
  const chat = Array.isArray(stContext?.chat) ? stContext.chat : [];
  if (chat.length === 0) {
    return {
      在场: {},
      气运补全: {},
      ext_panels: {},
      l2Widgets: {},
      userSystems: {},
      latestFloorNames: [],
      latestFloorHasSidecar: false,
    };
  }
  const safeMaxIdx =
    Number.isInteger(maxFloorIdx) && maxFloorIdx >= 0
      ? Math.min(chat.length - 1, maxFloorIdx)
      : chat.length - 1;
  return collectRecentCharacterSidecars(chat, safeMaxIdx, 60);
}

function mergeSidecarWithExtraOverride(baseSidecar, extraOverride) {
  if (!extraOverride || typeof extraOverride !== 'object') return baseSidecar;
  const baseInScene = baseSidecar?.在场 || {};
  const extraInScene = extraOverride.在场 || {};
  const mergedInScene = { ...baseInScene };
  for (const [k, v] of Object.entries(extraInScene)) {
    if (!k || !v || typeof v !== 'object') continue;
    mergedInScene[k] = mergedInScene[k]
      ? { ...mergedInScene[k], ...v }
      : { ...v };
  }
  const mergedLatestNames = Array.from(
    new Set([
      ...(Array.isArray(baseSidecar?.latestFloorNames) ? baseSidecar.latestFloorNames : []),
      ...Object.keys(extraInScene),
    ])
  );
  const extraHasAny =
    Object.keys(extraInScene).length > 0 ||
    Object.keys(extraOverride.l2Widgets || {}).length > 0 ||
    Object.keys(extraOverride.ext_panels || {}).length > 0 ||
    Object.keys(extraOverride.气运补全 || {}).length > 0;
  return {
    在场: mergedInScene,
    气运补全: { ...(baseSidecar?.气运补全 || {}), ...(extraOverride.气运补全 || {}) },
    ext_panels: { ...(baseSidecar?.ext_panels || {}), ...(extraOverride.ext_panels || {}) },
    l2Widgets: { ...(baseSidecar?.l2Widgets || {}), ...(extraOverride.l2Widgets || {}) },
    userSystems: { ...(baseSidecar?.userSystems || {}), ...(extraOverride.userSystems || {}) },
    latestFloorNames: mergedLatestNames,
    latestFloorHasSidecar: Boolean(baseSidecar?.latestFloorHasSidecar || extraHasAny),
  };
}

/**
 * Creates the live SillyTavern host adapter consumed by `createDaoyuanExtensionHud`.
 */
export function createStHostAdapter(opts = {}) {
  const win = opts?.win || (typeof window !== 'undefined' ? window : globalThis);
  let focusedSystemFortune = '';
  let mvuExtraAnalysisLock = false;
  let extraLockTimer = null;
  let portraitManager = null;
  let portraitInitPromise = null;
  /** @type {Map<string, any>} */
  const extraSidecarCache = new Map();
  /** @type {Set<(partial: Record<string, any>) => void>} */
  const settingsListeners = new Set();
  /** @type {Set<(rev: number, reason: string) => void>} */
  const portraitListeners = new Set();
  /** @type {Set<(status: any) => void>} */
  const extraApiStatusListeners = new Set();
  /** @type {Set<(widgetId: string) => void>} */
  const widgetStateListeners = new Set();
  /** @type {Set<string>} */
  const inFlightImmediateWidgets = new Set();
  /** @type {AbortController | null} */
  let silentImmediateController = null;

  function emitWidgetStateChanged(widgetId) {
    const cleanId = String(widgetId || '').trim();
    if (!cleanId) return;
    for (const cb of widgetStateListeners) {
      try {
        cb(cleanId);
      } catch {
        // ignore
      }
    }
  }

  function getStContext() {
    return win?.SillyTavern?.getContext?.() || null;
  }

  function getSettings() {
    const ctx = getStContext();
    if (!ctx) {
      return {
        ...DEFAULT_EXTENSION_SETTINGS,
        extraApi: normalizeExtraApiConfig(null),
        promptManager: normalizePromptManagerConfig(null),
      };
    }
    if (!ctx.extensionSettings) ctx.extensionSettings = {};
    const ensured = ensureAndMigrateExtensionSettings(ctx.extensionSettings);
    ensured.extraApi = normalizeExtraApiConfig(ensured.extraApi);
    ensured.promptManager = normalizePromptManagerConfig(ensured.promptManager);
    return ensured;
  }

  function saveSettings(partial) {
    const ctx = getStContext();
    const current = getSettings();
    if (partial && typeof partial === 'object') {
      if (typeof partial.focusedSystemFortune === 'string') {
        focusedSystemFortune = partial.focusedSystemFortune;
      }
      const {
        focusedSystemFortune: _omit,
        extraApi: rawExtraApi,
        promptManager: rawPromptManager,
        userDefaultPortraits: rawUserDefaultPortraits,
        ...persisted
      } = partial;
      Object.assign(current, persisted);
      if ('debugForceUnlock' in persisted) {
        current.debugForceUnlock = Boolean(current.debugForceUnlock);
        setL2WidgetDebugForceUnlock(current.debugForceUnlock);
      }
      if (rawUserDefaultPortraits && typeof rawUserDefaultPortraits === 'object') {
        current.userDefaultPortraits = normalizeUserDefaultPortraitsSettings({
          ...(current.userDefaultPortraits || DEFAULT_USER_PORTRAITS),
          ...rawUserDefaultPortraits,
        });
        portraitManager?.setUserDefaultPortraits?.(current.userDefaultPortraits);
      }
      if (rawExtraApi && typeof rawExtraApi === 'object') {
        current.extraApi = normalizeExtraApiConfig({
          ...(current.extraApi || {}),
          ...rawExtraApi,
        });
      }
      if (rawPromptManager && typeof rawPromptManager === 'object') {
        current.promptManager = normalizePromptManagerConfig({
          ...(current.promptManager || {}),
          ...rawPromptManager,
        });
      }
      if (ctx?.extensionSettings) {
        ctx.extensionSettings[EXT_SETTINGS_NAMESPACE] = current;
      }
      if (typeof ctx?.saveSettingsDebounced === 'function') {
        ctx.saveSettingsDebounced();
      }
    }
    return current;
  }

  // Sync persisted debugForceUnlock flag once on adapter startup if explicitly configured
  try {
    const bootCtx = getStContext();
    const bootSaved = bootCtx?.extensionSettings?.[EXT_SETTINGS_NAMESPACE];
    if (bootSaved && typeof bootSaved === 'object' && 'debugForceUnlock' in bootSaved) {
      setL2WidgetDebugForceUnlock(Boolean(bootSaved.debugForceUnlock));
    }
  } catch {
    // ignore boot sync error
  }

  function getLatestNarrativeText() {
    const ctx = getStContext();
    const chat = Array.isArray(ctx?.chat) ? ctx.chat : [];
    for (let i = chat.length - 1; i >= 0; i -= 1) {
      const m = chat[i];
      if (!m || m.is_user) continue;
      const text =
        (Array.isArray(m.swipes) && Number.isInteger(m.swipe_id) && m.swipes[m.swipe_id]) ||
        m.mes ||
        '';
      if (String(text).trim()) return String(text);
    }
    return '';
  }

  function getChatFloorCacheKey(ctx, floorIdx) {
    const chatKey = String(ctx?.chatId || ctx?.characterId || 'default');
    return `${chatKey}::${floorIdx >= 0 ? floorIdx : 'latest'}`;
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
            userDefaultPortraits: settings.userDefaultPortraits,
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

  function getSnapshot() {
    const ctx = getStContext();
    const settings = getSettings();
    const resolved = resolveLatestValidFloorSnapshot(ctx);
    const statData = resolved.statData;
    const prevStatData = resolved.prevStatData;
    const activeOnDaoyuan = isDaoyuanCardActive(ctx, statData);

    let sidecarData = activeOnDaoyuan
      ? readAggregatedSidecarFromChat(ctx, resolved.displayFloorIdx)
      : {
          在场: {},
          气运补全: {},
          ext_panels: {},
          l2Widgets: {},
          userSystems: {},
          latestFloorNames: [],
          latestFloorHasSidecar: false,
        };

    let hasExtraCacheForFloor = false;
    if (activeOnDaoyuan) {
      const cacheKey = getChatFloorCacheKey(ctx, resolved.displayFloorIdx);
      const cachedExtra = extraSidecarCache.get(cacheKey);
      if (cachedExtra) {
        hasExtraCacheForFloor = true;
        sidecarData = mergeSidecarWithExtraOverride(sidecarData, cachedExtra);
      }
    }

    const hasCurrentFloorSidecar = activeOnDaoyuan
      ? Boolean(sidecarData?.latestFloorHasSidecar || hasExtraCacheForFloor)
      : false;

    const floorLabel =
      resolved.displayFloorIdx >= 0
        ? `#${resolved.displayFloorIdx} · 最新楼层`
        : '开局初层 · 最新楼层';

    return {
      statData: statData || { 世界: {}, 主角: { 气运: {} } },
      prevStatData,
      sidecarData,
      hasCurrentFloorSidecar,
      settings,
      activeOnDaoyuan,
      portraits: settings.customPortraits || {},
      portraitRev: portraitManager ? portraitManager.getPortraitRevision() : 0,
      floorId: resolved.displayFloorIdx >= 0 ? resolved.displayFloorIdx : 'latest',
      floorLabel,
      isLatestFloor: true,
      canPrevFloor: false,
      canNextFloor: false,
      extraApiStatus: extraApiEngine.getStatus(),
    };
  }

  function notifyHost(level, msg) {
    const cleanLevel = ['info', 'success', 'warning', 'error'].includes(level) ? level : 'info';
    const text = String(msg || '').trim();
    if (!text) return;
    try {
      if (win?.toastr && typeof win.toastr[cleanLevel] === 'function') {
        win.toastr[cleanLevel](text);
        return;
      }
    } catch {
      // fallback below
    }
    console.info(`[道渊魔眼][${cleanLevel}] ${text}`);
  }

  function getL2WidgetState(widgetId) {
    const ctx = getStContext();
    const id = String(widgetId || '').trim();
    if (!id) return {};
    const store = ctx?.chatMetadata?.[L2_WIDGET_METADATA_KEY];
    if (store && typeof store === 'object' && store[id] && typeof store[id] === 'object') {
      try {
        return JSON.parse(JSON.stringify(store[id]));
      } catch {
        return { ...store[id] };
      }
    }
    return {};
  }

  function setL2WidgetState(widgetId, patchOrFn) {
    const ctx = getStContext();
    const id = String(widgetId || '').trim();
    if (!id) return {};
    const cur = getL2WidgetState(id);
    const nextRaw =
      typeof patchOrFn === 'function'
        ? patchOrFn(cur)
        : { ...cur, ...(patchOrFn && typeof patchOrFn === 'object' ? patchOrFn : {}) };
    let safeNext = {};
    try {
      safeNext = JSON.parse(JSON.stringify(nextRaw && typeof nextRaw === 'object' ? nextRaw : {}));
    } catch {
      safeNext = {};
    }
    if (ctx) {
      if (!ctx.chatMetadata || typeof ctx.chatMetadata !== 'object') {
        ctx.chatMetadata = {};
      }
      if (
        !ctx.chatMetadata[L2_WIDGET_METADATA_KEY] ||
        typeof ctx.chatMetadata[L2_WIDGET_METADATA_KEY] !== 'object'
      ) {
        ctx.chatMetadata[L2_WIDGET_METADATA_KEY] = {};
      }
      ctx.chatMetadata[L2_WIDGET_METADATA_KEY][id] = safeNext;
      try {
        if (typeof ctx.saveMetadataDebounced === 'function') {
          ctx.saveMetadataDebounced();
        } else if (typeof ctx.saveMetadata === 'function') {
          void ctx.saveMetadata();
        }
      } catch (err) {
        notifyHost('warning', `保存组件元数据失败：${err?.message || '未知异常'}`);
      }
    }
    return safeNext;
  }

  function getL2WidgetUiSettings(widgetId) {
    const id = String(widgetId || '').trim();
    if (!id) return {};
    const s = getSettings();
    const map = s.l2WidgetUiSettings && typeof s.l2WidgetUiSettings === 'object' ? s.l2WidgetUiSettings : {};
    return map[id] && typeof map[id] === 'object' ? { ...map[id] } : {};
  }

  function setL2WidgetUiSettings(widgetId, patch) {
    const id = String(widgetId || '').trim();
    if (!id) return {};
    const s = getSettings();
    const map =
      s.l2WidgetUiSettings && typeof s.l2WidgetUiSettings === 'object'
        ? { ...s.l2WidgetUiSettings }
        : {};
    const next = {
      ...(map[id] && typeof map[id] === 'object' ? map[id] : {}),
      ...(patch && typeof patch === 'object' ? patch : {}),
    };
    map[id] = next;
    saveSettings({ l2WidgetUiSettings: map });
    return next;
  }

  async function mutateStatDataSafeViaMvu(mutatorFn) {
    const mvu = win?.Mvu;
    const isDuringExtra =
      Boolean(mvuExtraAnalysisLock) ||
      Boolean(typeof mvu?.isDuringExtraAnalysis === 'function' && mvu.isDuringExtraAnalysis());
    if (isDuringExtra) {
      const reason = 'MVU 正在进行额外模型解析，已安全拦截本次变量写入以防状态覆盖';
      notifyHost('warning', reason);
      return { ok: false, blocked: true, reason };
    }
    if (!mvu || typeof mvu.getMvuData !== 'function' || typeof mvu.replaceMvuData !== 'function') {
      const reason = '未检测到 Mvu 接口，无法写入 stat_data';
      notifyHost('warning', reason);
      return { ok: false, reason };
    }
    const resolved = resolveLatestValidFloorSnapshot(getStContext());
    const candidateScopes = [];
    if (resolved.latestValidIdx >= 0) {
      candidateScopes.push({ type: 'message', message_id: resolved.latestValidIdx });
    }
    candidateScopes.push({ type: 'message', message_id: 'latest' });
    candidateScopes.push({ type: 'chat' });

    let scope = candidateScopes[0];
    let currentMvu = null;
    for (const cand of candidateScopes) {
      try {
        const fetched = mvu.getMvuData(cand);
        if (fetched && typeof fetched === 'object' && fetched.stat_data) {
          scope = cand;
          currentMvu = fetched;
          break;
        }
      } catch {
        // try next fallback scope
      }
    }
    if (!currentMvu || typeof currentMvu !== 'object') {
      const reason = '当前楼层尚无有效 MVU stat_data 快照';
      notifyHost('warning', reason);
      return { ok: false, reason };
    }
    const nextMvu = JSON.parse(JSON.stringify(currentMvu));
    nextMvu.stat_data = mutateStatDataSafe(nextMvu.stat_data || {}, mutatorFn);
    await mvu.replaceMvuData(nextMvu, scope);
    return { ok: true, statData: normalizeStatDataTree(nextMvu.stat_data) };
  }

  async function triggerImmediateL2Action(widgetId, record) {
    const cleanWidgetId = String(widgetId || '').trim();
    if (!cleanWidgetId) {
      return { ok: false, error: '无效的组件 ID' };
    }
    if (inFlightImmediateWidgets.has(cleanWidgetId)) {
      const msg = '当前组件正在等待上一条即时推演回包，请稍候再试';
      notifyHost('warning', msg);
      return { ok: false, busy: true, error: msg, notified: true };
    }

    const snap = getSnapshot();
    if (!snap.activeOnDaoyuan) {
      const msg = '当前非《道渊》角色卡作用域，无法触发即时推演';
      notifyHost('warning', msg);
      return { ok: false, error: msg, notified: true };
    }

    const settings = getSettings();
    const extraCfg = normalizeExtraApiConfig(settings.extraApi);
    const pmCfg = getPromptConfig();
    const requestId = String(record?.id || `imm_${Date.now()}`).trim();

    inFlightImmediateWidgets.add(cleanWidgetId);
    try {
      // Channel 1: Independent Extra API enabled -> lightweight `<MysticEyeData>` request via extraApiEngine
      if (extraCfg.enabled) {
        const res = await extraApiEngine.runImmediateWidgetAnalysis({
          widgetId: cleanWidgetId,
          requestId,
        });
        if (!res?.ok) {
          const msg = String(res?.error || '独立接口即时推演失败');
          notifyHost('error', `即时推演失败：${msg}（待办动作已保留在队列中）`);
          return { ok: false, error: msg, channel: res?.channel || 'extra-api', notified: true };
        }
        return {
          ok: true,
          channel: res.channel || `extra-api:${extraCfg.provider}`,
          parsed: res.parsed,
          requestId,
        };
      }

      // Channel 2: SillyTavern silent native generation (`TavernHelper.generateRaw` -> `stContext.generateQuietPrompt`)
      // STRICT REDLINE: Never touch the main chat composer DOM, never invoke `/trigger` or `generate('normal')`!
      const messages = buildImmediateL2ActionMessages({
        promptManager: pmCfg,
        statData: snap.statData || {},
        sidecarData: snap.sidecarData || {},
        latestNarrativeText: getLatestNarrativeText(),
        hostDeps: buildWidgetHostDeps(),
        widgetId: cleanWidgetId,
        win,
        tavernHelper: win?.TavernHelper || null,
        stContext: getStContext(),
      });
      const timeoutMs = Math.min(180_000, Math.max(15_000, (Number(extraCfg.timeoutSec) || 120) * 1000));
      const ch2Ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      silentImmediateController = ch2Ctrl;
      let silentRes = null;
      try {
        silentRes = await invokeSilentStGeneration({
          messages,
          tavernHelper: win?.TavernHelper || null,
          stContext: getStContext(),
          timeoutMs,
          signal: ch2Ctrl?.signal || null,
        });
      } finally {
        if (silentImmediateController === ch2Ctrl) {
          silentImmediateController = null;
        }
      }

      const parsed = parseExtraModelSidecarOutput(String(silentRes.text || ''), {
        targetWidgetId: cleanWidgetId,
      });
      if (!parsed) {
        const msg = '静默推演返回未能解析出有效侧车 JSON（待办动作已保留在队列中，可重试）';
        notifyHost('error', msg);
        return { ok: false, error: msg, channel: silentRes.channel, notified: true };
      }

      const ctx = getStContext();
      const resolved = resolveLatestValidFloorSnapshot(ctx);
      const cacheKey = getChatFloorCacheKey(ctx, resolved.displayFloorIdx);
      const prevCached = extraSidecarCache.get(cacheKey);
      extraSidecarCache.set(
        cacheKey,
        prevCached ? mergeSidecarWithExtraOverride(prevCached, parsed) : parsed
      );
      if (extraSidecarCache.size > 16) {
        const firstKey = extraSidecarCache.keys().next().value;
        if (firstKey) extraSidecarCache.delete(firstKey);
      }

      const ingestRes = ingestLatestL2WidgetSidecars(parsed, {
        source: 'immediate-st-quiet',
        requestId,
        widgetId: cleanWidgetId,
      });
      for (const wid of new Set([cleanWidgetId, ...(ingestRes?.dispatchedIds || [])])) {
        emitWidgetStateChanged(wid);
      }
      return {
        ok: true,
        channel: silentRes.channel,
        parsed,
        dispatchedIds: ingestRes?.dispatchedIds || [],
        requestId,
      };
    } catch (err) {
      if (err?.isManualAbort || err?.name === 'ManualAbortError') {
        return { ok: false, aborted: true, error: '已手动中止即时推演', notified: true };
      }
      const msg = err?.message || '免推楼层静默推演异常';
      notifyHost('error', `即时推演失败：${msg}（待办动作已保留在队列中）`);
      return { ok: false, error: msg, notified: true };
    } finally {
      inFlightImmediateWidgets.delete(cleanWidgetId);
    }
  }

  function getLatestFloorMeta() {
    const ctx = getStContext();
    const chat = Array.isArray(ctx?.chat) ? ctx.chat : [];
    const resolved = resolveLatestValidFloorSnapshot(ctx);
    const idx = resolved.displayFloorIdx >= 0 ? resolved.displayFloorIdx : chat.length - 1;
    const msg = idx >= 0 && chat[idx] ? chat[idx] : null;
    const swipeId = Number.isInteger(msg?.swipe_id) ? msg.swipe_id : 0;
    return {
      chatId: String(ctx?.chatId || ctx?.characterId || 'default'),
      messageId: idx >= 0 ? idx : 'latest',
      swipeId,
    };
  }

  function buildWidgetHostDeps() {
    return {
      getOutputMode: () => (normalizeExtraApiConfig(getSettings().extraApi).enabled ? 'extra-api' : 'main-chat'),
      getStatData: () => getSnapshot().statData,
      mutateStatData: mutateStatDataSafeViaMvu,
      getWidgetState: getL2WidgetState,
      setWidgetState: setL2WidgetState,
      getUiSettings: getL2WidgetUiSettings,
      setUiSettings: setL2WidgetUiSettings,
      triggerImmediateAction: triggerImmediateL2Action,
      onWidgetStateChanged: emitWidgetStateChanged,
      isMobile: typeof win?.innerWidth === 'number' ? win.innerWidth <= 640 : false,
      resolvePortrait: (name, opts = {}) => {
        const snap = getSnapshot();
        const heroName = String(snap.statData?.主角?.姓名 || '主角');
        const heroGender = String(snap.statData?.主角?.性别 || '');
        if (portraitManager) {
          return portraitManager.resolvePortraitForTarget(
            { name: String(name || '').trim(), ...(opts || {}) },
            { heroName, heroGender }
          );
        }
        return { url: '', fallbackUrl: '', sourceType: 'fallback', sourceLabel: '国风灵印兜底' };
      },
      notify: notifyHost,
    };
  }

  function getL2WidgetsPromptAddon(addonOpts = {}) {
    const snap = getSnapshot();
    const ignoreExtraLock = Boolean(addonOpts && typeof addonOpts === 'object' && addonOpts.ignoreExtraLock);
    const mvu = win?.Mvu;
    const isDuringExtra =
      Boolean(mvuExtraAnalysisLock) ||
      Boolean(typeof mvu?.isDuringExtraAnalysis === 'function' && mvu.isDuringExtraAnalysis());
    if (!snap.activeOnDaoyuan || (!ignoreExtraLock && isDuringExtra)) return '';
    const onlyPending = Boolean(addonOpts && typeof addonOpts === 'object' && addonOpts.onlyPending);
    const targetWidgetId = String(addonOpts && typeof addonOpts === 'object' ? addonOpts.targetWidgetId || '' : '');
    const channel =
      addonOpts && typeof addonOpts === 'object' && addonOpts.channel
        ? addonOpts.channel
        : onlyPending
          ? 'immediate'
          : 'extra-api';
    const compiled = compileWidgetPromptsForChannel(getPromptConfig(), {
      channel,
      statData: snap.statData,
      sidecarData: snap.sidecarData,
      latestNarrativeText: getLatestNarrativeText(),
      focusedSystemFortune,
      hostDeps: buildWidgetHostDeps(),
      targetWidgetId,
      forceActivateTarget: onlyPending && Boolean(targetWidgetId),
    });
    if (channel === 'immediate') {
      return (
        (compiled.immediateBlocks || []).map((b) => String(b?.content || '')).filter(Boolean).join('\n') ||
        compiled.protocolMergeAddon ||
        ''
      );
    }
    return compiled.protocolMergeAddon || '';
  }

  function ingestLatestL2WidgetSidecars(overrideParsed = null, overrideMeta = null) {
    const snap = getSnapshot();
    if (!snap.activeOnDaoyuan) return { dispatchedIds: [] };
    const meta = { ...getLatestFloorMeta(), ...(overrideMeta || {}) };
    const res = dispatchL2WidgetsSidecarIngest({
      parsedSidecar: overrideParsed || snap.sidecarData,
      meta,
      statData: snap.statData,
      hostDeps: buildWidgetHostDeps(),
    });
    for (const wid of res?.dispatchedIds || []) {
      emitWidgetStateChanged(wid);
    }
    return res;
  }

  function handleFloorRollback(rollbackMeta = {}) {
    const ctx = getStContext();
    const cleanMeta = {};
    if (rollbackMeta && typeof rollbackMeta === 'object') {
      for (const [k, v] of Object.entries(rollbackMeta)) {
        if (v !== undefined && v !== null) cleanMeta[k] = v;
      }
    }
    const chatKey = String(cleanMeta.chatId || ctx?.chatId || ctx?.characterId || 'default');
    const prefix = `${chatKey}::`;
    const hasExplicitNum =
      cleanMeta.messageId !== undefined &&
      cleanMeta.messageId !== '' &&
      Number.isFinite(Number(cleanMeta.messageId));
    const targetFloor = hasExplicitNum ? Number(cleanMeta.messageId) : NaN;

    for (const key of Array.from(extraSidecarCache.keys())) {
      if (!key.startsWith(prefix)) continue;
      const floorPart = key.slice(prefix.length);
      if (!hasExplicitNum || floorPart === 'latest') {
        extraSidecarCache.delete(key);
        continue;
      }
      const floorNum = Number(floorPart);
      if (!Number.isFinite(floorNum) || floorNum >= targetFloor) {
        extraSidecarCache.delete(key);
      }
    }

    const snap = getSnapshot();
    if (!snap.activeOnDaoyuan) return { notifiedIds: [] };
    const meta = { ...getLatestFloorMeta(), ...cleanMeta };
    return dispatchL2WidgetsRollbackFloor({
      meta,
      statData: snap.statData,
      hostDeps: buildWidgetHostDeps(),
    });
  }

  const extraApiEngine = createExtraApiEngine({
    getSettings,
    getSnapshot,
    getLatestNarrativeText,
    getL2WidgetsPromptAddon,
    getWidgetHostDeps: buildWidgetHostDeps,
    getStContext,
    getTavernHelper: () => win?.TavernHelper || null,
    getWindow: () => win,
    onSidecarParsed: (parsed, meta = {}) => {
      const ctx = getStContext();
      const resolved = resolveLatestValidFloorSnapshot(ctx);
      const cacheKey = getChatFloorCacheKey(ctx, resolved.displayFloorIdx);
      const prevCached = extraSidecarCache.get(cacheKey);
      extraSidecarCache.set(
        cacheKey,
        prevCached ? mergeSidecarWithExtraOverride(prevCached, parsed) : parsed
      );
      // Keep cache bounded to 16 recent floors
      if (extraSidecarCache.size > 16) {
        const firstKey = extraSidecarCache.keys().next().value;
        if (firstKey) extraSidecarCache.delete(firstKey);
      }
      const ingestRes = ingestLatestL2WidgetSidecars(parsed, {
        source: meta?.source || 'extra-api',
        requestId: meta?.requestId || '',
        widgetId: meta?.widgetId || '',
      });
      if (meta?.widgetId) {
        emitWidgetStateChanged(meta.widgetId);
      }
      for (const wid of ingestRes?.dispatchedIds || []) {
        emitWidgetStateChanged(wid);
      }
    },
    onStatusChange: (nextStatus) => {
      for (const cb of extraApiStatusListeners) {
        try {
          cb(nextStatus);
        } catch {
          // ignore
        }
      }
    },
    isSandbox: false,
  });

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
      isExtraAnalysis: isExtraAnalysis || mvuExtraAnalysisLock || extraApiEngine.isRunning(),
      useTransientPromptManager: true,
    });
  }

  /**
   * Returns the unified sidecar output mode derived directly from `extraApi.enabled`.
   * @returns {'main-chat' | 'extra-api'}
   */
  function getOutputMode() {
    const api = normalizeExtraApiConfig(getSettings().extraApi);
    return api.enabled ? 'extra-api' : 'main-chat';
  }

  /**
   * Atomically switches between `'main-chat'` (随 AI 直出) and `'extra-api'` (额外 API 输出),
   * merging optional unsaved form drafts, validating provider readiness before switching,
   * syncing prompt suppression/restoration immediately, and silently completing the current
   * floor if it lacks sidecar data.
   *
   * @param {'main-chat' | 'extra-api'} targetMode
   * @param {{
   *   draftExtraApi?: Record<string, any> | null,
   *   silent?: boolean,
   *   triggerMissingAnalysis?: boolean,
   * }} [opts]
   */
  function setOutputMode(targetMode, opts = {}) {
    const nextMode = targetMode === 'extra-api' ? 'extra-api' : 'main-chat';
    const curSaved = normalizeExtraApiConfig(getSettings().extraApi);
    const mergedCfg =
      opts?.draftExtraApi && typeof opts.draftExtraApi === 'object'
        ? normalizeExtraApiConfig({ ...curSaved, ...opts.draftExtraApi })
        : curSaved;

    if (nextMode === 'main-chat') {
      const nextApi = normalizeExtraApiConfig({ ...mergedCfg, enabled: false });
      saveSettings({ extraApi: nextApi });
      syncPrompt(false);
      for (const cb of settingsListeners) {
        try {
          cb({ extraApi: nextApi, outputMode: 'main-chat' });
        } catch {
          // ignore
        }
      }
      return {
        ok: true,
        switched: true,
        mode: 'main-chat',
        openConfigHub: false,
        triggeredAnalysis: false,
        missingFields: [],
        extraApi: sanitizeExtraApiForPublic(nextApi),
        message: '已切换为「随 AI 直出」：主对话将一并输出侧车洞察',
      };
    }

    // Switching to 'extra-api': validate channel readiness BEFORE mutating `enabled`
    const check = validateExtraApiCredentials(mergedCfg);
    if (!check.ready) {
      if (!opts?.silent) {
        notifyHost('warning', check.reason);
      }
      return {
        ok: false,
        switched: false,
        mode: getOutputMode(),
        openConfigHub: true,
        triggeredAnalysis: false,
        missingFields: check.missingFields,
        reason: check.reason,
        message: check.reason,
      };
    }

    const nextApi = normalizeExtraApiConfig({
      ...mergedCfg,
      enabled: true,
      autoParseOnMissing: true,
    });
    saveSettings({ extraApi: nextApi });
    syncPrompt(false);
    for (const cb of settingsListeners) {
      try {
        cb({ extraApi: nextApi, outputMode: 'extra-api' });
      } catch {
        // ignore
      }
    }

    let triggeredAnalysis = false;
    const snap = getSnapshot();
    if (
      opts?.triggerMissingAnalysis !== false &&
      snap.activeOnDaoyuan &&
      !snap.hasCurrentFloorSidecar
    ) {
      triggeredAnalysis = true;
      void extraApiEngine.runSidecarAnalysis({ force: false }).catch(() => {
        // errors are already reported via extraApiEngine status listeners
      });
    }

    const chanLabel = getExtraApiProviderLabel(nextApi.provider);
    return {
      ok: true,
      switched: true,
      mode: 'extra-api',
      openConfigHub: false,
      triggeredAnalysis,
      missingFields: [],
      extraApi: sanitizeExtraApiForPublic(nextApi),
      message: triggeredAnalysis
        ? `已切换为「额外 API 输出」（${chanLabel}），并已静默补全当前楼层洞察`
        : `已切换为「额外 API 输出」（${chanLabel}），主对话核心协议已自动抑制`,
    };
  }

  /**
   * Transiently injects main-chat prompt entries directly into `evData.chat` during
   * `CHAT_COMPLETION_PROMPT_READY`. Zero `TavernHelper.injectPrompts` writes; respects
   * `extraApi.enabled` auto-suppression of core `<MysticEyeData>` protocol while preserving
   * user-authored custom main-chat entries.
   * @param {any} evData
   * @param {boolean} [isExtraAnalysis]
   */
  function injectMainChatPromptsOnReady(evData, isExtraAnalysis = false) {
    const ctx = getStContext();
    const settings = getSettings();
    const snap = getSnapshot();
    if (
      !snap.activeOnDaoyuan ||
      settings.enabled === false ||
      settings.enableProtocolInjection === false ||
      isExtraAnalysis ||
      mvuExtraAnalysisLock ||
      extraApiEngine.isRunning()
    ) {
      return { injectedCount: 0, skipped: true };
    }
    const pmCfg = normalizePromptManagerConfig(settings.promptManager);
    const entries = buildMainChatTransientInjections({
      promptManager: pmCfg,
      statData: snap.statData,
      sidecarData: snap.sidecarData,
      latestNarrative: getLatestNarrativeText(),
      focusedSystemFortune,
      hostDeps: buildWidgetHostDeps(),
      extraApiEnabled: Boolean(settings.extraApi?.enabled),
    });
    const injectedCount = injectTransientMainChatPrompts(evData, entries, {
      isDaoyuanActive: snap.activeOnDaoyuan,
      activeOnDaoyuan: snap.activeOnDaoyuan,
      enabled: settings.enabled !== false && settings.enableProtocolInjection !== false,
      isExtraAnalysis: false,
    });
    return { injectedCount, skipped: false };
  }

  function getPromptConfig() {
    return normalizePromptManagerConfig(getSettings().promptManager);
  }

  function resetCorePrompts() {
    const nextPm = resetCorePromptEntries(getPromptConfig());
    saveSettings({ promptManager: nextPm });
    syncPrompt(false);
    for (const cb of settingsListeners) {
      try {
        cb({ promptManager: nextPm });
      } catch {
        // ignore
      }
    }
    return nextPm;
  }

  function resetWidgetPrompt(widgetId) {
    const nextPm = resetWidgetPromptToDefault(getPromptConfig(), widgetId);
    saveSettings({ promptManager: nextPm });
    syncPrompt(false);
    for (const cb of settingsListeners) {
      try {
        cb({ promptManager: nextPm });
      } catch {
        // ignore
      }
    }
    return nextPm;
  }

  function listTavernPresets() {
    const pmCfg = getPromptConfig();
    const uploadedPreset = pmCfg.uploadedPresetJson
      ? { name: pmCfg.uploadedPresetName || '已上传预设', raw: pmCfg.uploadedPresetJson }
      : null;
    return inspectAvailableTavernPresets({
      win,
      tavernHelper: win?.TavernHelper,
      stContext: getStContext(),
      uploadedPreset,
    });
  }

  function readTavernPreset(presetName) {
    const pmCfg = getPromptConfig();
    const uploadedPreset = pmCfg.uploadedPresetJson
      ? { name: pmCfg.uploadedPresetName || '已上传预设', raw: pmCfg.uploadedPresetJson }
      : null;
    return readTavernPresetByName(presetName, {
      win,
      tavernHelper: win?.TavernHelper,
      stContext: getStContext(),
      uploadedPreset,
    });
  }

  function importTavernPresetObject(rawObj, fallbackName = '自定义上传预设') {
    const parsed = importPromptManagerConfigJson(rawObj, getPromptConfig(), fallbackName);
    if (!parsed.ok) return parsed;
    if (parsed.kind === 'prompt-manager' && parsed.config) {
      saveSettings({ promptManager: parsed.config });
      syncPrompt(false);
      for (const cb of settingsListeners) {
        try {
          cb({ promptManager: parsed.config });
        } catch {
          // ignore
        }
      }
    } else if (parsed.kind === 'st-preset' && parsed.presetObject) {
      const cur = getPromptConfig();
      const nextPm = normalizePromptManagerConfig({
        ...cur,
        uploadedPresetName: parsed.presetName || fallbackName,
        uploadedPresetJson: parsed.presetObject,
        presetTarget: '__uploaded__',
        selectedPresetPromptIds: [],
      });
      saveSettings({ promptManager: nextPm });
      syncPrompt(false);
      for (const cb of settingsListeners) {
        try {
          cb({ promptManager: nextPm });
        } catch {
          // ignore
        }
      }
      return { ...parsed, config: nextPm };
    }
    return parsed;
  }

  function previewAssembledPrompts(opts = {}) {
    const settings = getSettings();
    const snap = getSnapshot();
    const pmCfg = normalizePromptManagerConfig(opts.promptManager || settings.promptManager);
    const provider = opts.provider || settings.extraApi?.provider || 'st-native';
    const target = opts.target || 'extra-api';
    return buildLivePayloadPreview({
      promptManager: pmCfg,
      provider,
      target,
      widgetId: opts?.widgetId || '',
      statData: snap.statData,
      sidecarData: snap.sidecarData,
      latestNarrative: getLatestNarrativeText(),
      focusedSystemFortune,
      hostDeps: buildWidgetHostDeps(),
      extraApiEnabled: Boolean(settings.extraApi?.enabled),
      tavernHelper: win?.TavernHelper,
      stContext: getStContext(),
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
    if (silentImmediateController) {
      try {
        silentImmediateController.abort('宿主适配器销毁');
      } catch {
        // ignore
      }
      silentImmediateController = null;
    }
    extraSidecarCache.clear();
    settingsListeners.clear();
    portraitListeners.clear();
    extraApiStatusListeners.clear();
    widgetStateListeners.clear();
    inFlightImmediateWidgets.clear();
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
    getUserDefaultPortraits: () =>
      normalizeUserDefaultPortraitsSettings(getSettings().userDefaultPortraits),
    setUserDefaultPortraits: (partial) => {
      const cur = normalizeUserDefaultPortraitsSettings(getSettings().userDefaultPortraits);
      const next = normalizeUserDefaultPortraitsSettings({
        ...cur,
        ...(partial && typeof partial === 'object' ? partial : {}),
      });
      saveSettings({ userDefaultPortraits: next });
      for (const cb of settingsListeners) {
        try {
          cb({ userDefaultPortraits: next });
        } catch {
          // ignore
        }
      }
      return next;
    },
    resetUserDefaultPortraits: () => {
      const next = { ...DEFAULT_USER_PORTRAITS };
      saveSettings({ userDefaultPortraits: next });
      portraitManager?.resetUserDefaultPortraits?.();
      for (const cb of settingsListeners) {
        try {
          cb({ userDefaultPortraits: next });
        } catch {
          // ignore
        }
      }
      return next;
    },
    triggerPortraitRescan,
    onPortraitChange: (cb) => {
      if (typeof cb === 'function') portraitListeners.add(cb);
      return () => portraitListeners.delete(cb);
    },
    onSettingsChanged: (cb) => {
      if (typeof cb === 'function') settingsListeners.add(cb);
      return () => settingsListeners.delete(cb);
    },
    onExtraApiStatusChange: (cb) => {
      if (typeof cb === 'function') extraApiStatusListeners.add(cb);
      return () => extraApiStatusListeners.delete(cb);
    },
    onL2WidgetStateChange: (cb) => {
      if (typeof cb === 'function') widgetStateListeners.add(cb);
      return () => widgetStateListeners.delete(cb);
    },
    getExtraApiStatus: () => extraApiEngine.getStatus(),
    abortExtraApiRequest: (reason) => {
      const res = extraApiEngine.abortCurrentRequest(reason);
      let abortedSilent = false;
      if (silentImmediateController) {
        abortedSilent = true;
        const ctrl = silentImmediateController;
        silentImmediateController = null;
        try {
          ctrl.abort(reason || '已手动中止当前请求');
        } catch {
          // ignore
        }
      }
      inFlightImmediateWidgets.clear();
      return {
        ok: Boolean(res?.ok || abortedSilent),
        aborted: Boolean(res?.aborted || abortedSilent),
        message:
          res?.aborted || abortedSilent
            ? reason || '已手动中止当前请求'
            : res?.message || '当前无进行中的请求',
      };
    },
    getDebugForceUnlock: () => Boolean(getSettings().debugForceUnlock || getL2WidgetDebugForceUnlock()),
    setDebugForceUnlock: (enabled) => {
      const flag = Boolean(enabled);
      saveSettings({ debugForceUnlock: flag });
      setL2WidgetDebugForceUnlock(flag);
      syncPrompt(false);
      for (const cb of settingsListeners) {
        try {
          cb({ debugForceUnlock: flag });
        } catch {
          // ignore
        }
      }
      return flag;
    },
    getOutputMode,
    setOutputMode,
    fetchExtraApiModels: (overrideCfg) => extraApiEngine.fetchAvailableModels(overrideCfg),
    testExtraApiConnection: (overrideCfg) => extraApiEngine.testConnection(overrideCfg),
    runExtraSidecarAnalysis: (runOpts) => extraApiEngine.runSidecarAnalysis(runOpts),
    runImmediateL2WidgetAnalysis: (runOpts) => extraApiEngine.runImmediateWidgetAnalysis(runOpts),
    getPromptConfig,
    resetCorePrompts,
    resetWidgetPrompt,
    listTavernPresets,
    readTavernPreset,
    importTavernPresetObject,
    previewAssembledPrompts,
    injectMainChatPromptsOnReady,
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
    resetFloorToLatest: () => {
      // Latest-floor-only mode: kept as no-op for caller compatibility
    },
    setExtraAnalysisLock,
    getExtraAnalysisLock: () => mvuExtraAnalysisLock,
    getL2WidgetState,
    setL2WidgetState,
    getL2WidgetUiSettings,
    setL2WidgetUiSettings,
    mutateStatDataSafeViaMvu,
    triggerImmediateL2Action,
    getL2WidgetsPromptAddon,
    ingestLatestL2WidgetSidecars,
    handleFloorRollback,
    notifyHost,
    syncPrompt,
    runDomPurifierIfEnabled,
    destroy,
  };
}
