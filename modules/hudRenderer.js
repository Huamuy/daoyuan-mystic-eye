/**
 * Isomorphic Verbatim v0.28 Dual-Pane Mystic Eye HUD Renderer (`hudRenderer.js`, v1.3.0).
 *
 * Unifies Real SillyTavern Native Extension AND AI Studio Sandbox Preview on ONE exact runtime:
 *  - Identical expand/collapse state machine (`openFloatingDrawer` / `closeFloatingDrawer` + `--nyp-origin-x/y` radial zoom)
 *  - Identical dual-device physically isolated Pointer drag engine (Desktop free drag + Mobile 42px snap-to-edge `side/yRatio`)
 *  - Strict opposite-side inline geometry & `visualViewport` (`--nyp-vvh` / `--nyp-vv-top`) cleanup on mode flip
 *  - Incremental `data-nyp-hud-sig` (incl. `portraitRev`) + in-place portrait hot-patch + full L2 state/scroll preservation
 *  - Full Five-Layer Portrait Engine & 6-action Interactive Lightbox (lossless `.webp`, 12-tile picker, URL bind, batch pack)
 *  - 80 Char L2 + 67 User L2 sub-instruments, Spirit-Pet universal keep + zero erotic leak, ZERO chat-input writes!
 */

import {
  getExtraApiProviderLabel,
  normalizeExtraApiConfig,
  switchExtraApiProviderProfile,
  validateExtraApiCredentials,
} from '../core/extraApiEngine.js';
import {
  CANONICAL_DIFFICULTIES,
  CANONICAL_MAJOR_REALMS,
  FURNACE_BIG_PITY,
  FURNACE_SMALL_PITY,
  FURNACE_SMALL_PITY_BONUS,
  canUpgradeDifficulty,
  computeFodderPullPreview,
  computeTripleTrueRate,
  getDifficultyProfile,
  isTrueFortuneName,
  parseMajorRealmInfo,
} from '../core/fateProgressionEngine.js';
import { capturePointer, releasePointer, runCleanup, warnOnce } from '../core/runtimeGuards.js';
import { SANDBOX_HUD_STORAGE_KEY } from '../core/legacyMigration.js';
import { isLazyWidgetLoaded, orderLazyWidgetTabs, parseL2WidgetRepoSpec } from '../core/l2WidgetLazyLoader.js';
import { L2_WIDGET_LAZY_MANIFEST } from './l2Widgets/index.js';
import {
  PROMPT_MANAGER_MACROS,
  WIDGET_PROMPT_LIVE_MACROS,
  clonePresetEntriesToBuiltinStack,
  exportPromptManagerConfigJson,
  extractPresetEntries,
  normalizePromptManagerConfig,
  parseTavernPresetObject,
  resetCorePromptEntries,
  resetWidgetPromptToDefault,
  resolveEffectiveWidgetPromptConfig,
} from '../core/promptManager.js';
import {
  computeRealHeroBonuses,
  extractRealFortuneClauses,
  formatBoundedPct,
  isGenericStatusPlaceholder,
  normalizeHeroQiyunList,
  parseRealBoundedPct,
  parseRealDcNumber,
  safeVal,
} from '../core/s012Protocol.js';
import { renderCharDynamicVisionSection } from './charVisionWidgets.js';
import {
  isGenderBenderFemaleTarget,
  resolveFortuneVisionDomains,
  resolveQuadrantCopy,
} from './fortuneUiRegistry.js';
import {
  bindDualPaneInteractions,
  compactRailName,
  extractSealChar,
  renderCharStarOrbitInstrument,
  renderMarkPlaqueHtml,
  renderSymmetricDaoBodyCabin,
  renderUserAstrolabeInstrument,
  renderUserDualRingSvg,
  resolveFavDisplay,
  resolveRailGlowDot,
  resolveUserDualRings,
} from './nypDualPaneCore.js';
import { buildHostFloatingShellCss, buildNypShadowCss } from './nypStyles.js';
import { createPortraitManager } from './portraitManager.js';
import { renderUserSystemPivotCabin } from './userSystemWidgets.js';
import {
  collectL2VirtualCharacters,
  createHeadlessL2WidgetBridge,
  createL2WidgetBridge,
  detectWidgetActiveInput,
  ensureWidgetCssInShadowRoot,
  extractExternalWidgetIdFromVisionTab,
  getL2Widget,
  getL2WidgetDebugForceUnlock,
  getPendingActionBuffersSignature,
  getUnlockedL2Widgets,
  getWidgetPendingBuffer,
  isL2WidgetUnlocked,
  isWidgetFormControlElement,
  listL2Widgets,
  normalizeExternalVisionTabId,
  resolveSupersededFortuneSets,
  setL2WidgetDebugForceUnlock,
} from './l2WidgetRegistry.js';

const HOST_STYLE_ID = 'nyp-mvu-floating-host-style';

function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function cssAttrEscape(val) {
  const s = String(val ?? '');
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(s);
  }
  return s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\A ');
}

/**
 * Smart compact display formatter for dual-endpoint HUD topbar meta (location / time / crisis).
 * Always preserves full raw values for `title` tooltips while preventing triple-ellipsis truncation.
 */
export function formatCompactHudMeta(rawLoc, rawTime, rawCrisis, isMobile = false) {
  const fullLoc = String(rawLoc || '玄天界').trim() || '玄天界';
  const fullTime = String(rawTime || '').trim();
  const hasRealTime = Boolean(fullTime && fullTime !== '未知');
  const fullCrisis = String(rawCrisis || '无').trim() || '无';

  const locParts = fullLoc
    .split(/\s*[·•・/／>→]\s*/)
    .map((p) => p.trim())
    .filter(Boolean);
  let displayLoc = fullLoc;
  if (locParts.length >= 2) {
    const tail2 = locParts.slice(-2).join('·');
    if (isMobile) {
      displayLoc = tail2.length <= 9 ? tail2 : locParts[locParts.length - 1];
    } else if (locParts.length > 2) {
      displayLoc = tail2;
    }
  }

  let displayTime = hasRealTime ? fullTime : '';
  if (hasRealTime) {
    const stripEra = (t) =>
      t
        .replace(/^[^·•・\d]{2,12}[历纪元代朝]\s*[·•・\s]+/, '')
        .replace(/(\d+)\s*年\s*[·•・]\s*(\d+)\s*月/g, '$1年$2月')
        .replace(/(\d+)\s*日\s*[·•・]\s*(\d{1,2})\s*[点时:]\s*(\d{1,2})\s*分?/g, (_, d, h, m) => `${d}日 ${h.padStart(2, '0')}:${m.padStart(2, '0')}`)
        .replace(/(\d{1,2})\s*[点时]\s*(\d{1,2})\s*分?/g, (_, h, m) => `${h.padStart(2, '0')}:${m.padStart(2, '0')}`)
        .replace(/\s*[·•・]\s*/g, ' ')
        .trim();
    if (isMobile) {
      displayTime = stripEra(fullTime) || fullTime;
    } else if (fullTime.length > 20) {
      displayTime = stripEra(fullTime) || fullTime;
    }
  }

  const metaTitlePlain = `${fullLoc}${hasRealTime ? ` · ${fullTime}` : ''} · 危机：${fullCrisis}`;
  return {
    fullLoc,
    fullTime,
    fullCrisis,
    hasRealTime,
    displayLoc,
    displayTime,
    displayCrisis: fullCrisis,
    metaTitlePlain,
  };
}

function highlightMetricsHtml(rawText) {
  const safe = escapeHtml(rawText || '');
  return safe.replace(
    /(Δ?DC(?:\s*[:：≥≤]\s*|\s+)[+-]?\s*\d+(?:~\d+)?|Δ?DC\s*[+-]\s*\d+(?:~\d+)?|[+−-]\d+(?:\.\d+)?(?:~\d+(?:\.\d+)?)?%?|[×x]\d+(?:\.\d+)?(?:~[×x]?\d+(?:\.\d+)?)?|\d+(?:~\d+)?%)/gi,
    '<span class="nyp-num-hl">$1</span>'
  );
}

function classifyQiyunChipTone(chipText) {
  if (/ΔDC|无视|真·/.test(chipText)) return 'is-gold';
  if (/DC|[×x]\d|倍/.test(chipText)) return 'is-violet';
  return '';
}

function computeEffectiveDeltaBadge(curVal, prevVal) {
  if (curVal === null || curVal === undefined || prevVal === null || prevVal === undefined) return '';
  const diff = Math.round(Number(curVal) - Number(prevVal));
  if (!Number.isFinite(diff) || diff === 0) return '';
  return diff > 0
    ? `<span class="nyp-delta-badge is-up">▲+${diff}</span>`
    : `<span class="nyp-delta-badge is-down">▼${diff}</span>`;
}

function lookupPrevBondVal(prevStatData, category, name) {
  if (!prevStatData || typeof prevStatData !== 'object') return null;
  if (category === '道侣') return parseRealBoundedPct(prevStatData?.道侣?.[name]?.亲密);
  if (category === '灵宠') return parseRealBoundedPct(prevStatData?.灵宠?.[name]?.亲密度);
  if (category === '人物') return parseRealBoundedPct(prevStatData?.人物?.[name]?.好感);
  return null;
}

/**
 * Collects & partitions characters from verified `stat_data` branches (`道侣`, `灵宠`, `人物`).
 * Fixes v1.0.0 regression: Spirit Pets are ALWAYS kept regardless of gender filter mode (1:1 v0.28),
 * while strictly stripped of all erotic/taming/desire slots downstream.
 */
export function collectCharactersFromStatData(
  statData,
  prevStatData,
  sidecarData,
  genderFilterMode,
  heroGender,
  virtualChars = []
) {
  const rawList = [];
  const seenStatNames = new Set();
  const presentMap = sidecarData?.在场 && typeof sidecarData.在场 === 'object' ? sidecarData.在场 : {};
  const latestNames = new Set(
    Array.isArray(sidecarData?.latestFloorNames) && sidecarData.latestFloorNames.length > 0
      ? sidecarData.latestFloorNames
      : Object.keys(presentMap)
  );
  const beautyMap = statData?.绝色榜 && typeof statData.绝色榜 === 'object' ? statData.绝色榜 : {};
  const heroIsFemale = /女|坤|雌|female/i.test(String(heroGender || '')) && !/男/.test(String(heroGender || ''));

  const pushGroup = (record, category, bondKey, bondLabel, appearanceKeys, isDaolv, isSpiritPet) => {
    if (!record || typeof record !== 'object') return;
    for (const [name, obj] of Object.entries(record)) {
      if (!name || name.startsWith('$') || !obj || typeof obj !== 'object') continue;
      seenStatNames.add(name);
      const side = presentMap[name] || null;
      const gender = String(safeVal(obj.性别) || side?.性别 || '未知').trim();
      const appearance = appearanceKeys
        .map((k) => String(safeVal(obj[k]) || '').trim())
        .filter((v) => v && v !== '未知' && v !== '无')
        .join(' · ');
      const beauty = beautyMap[name] || null;
      const bondVal = parseRealBoundedPct(obj[bondKey]);
      const prevBondVal = lookupPrevBondVal(prevStatData, category, name);

      rawList.push({
        key: `${category}:${name}`,
        name,
        sealChar: name === '灵汐' ? '灵' : '',
        category,
        isDaolv,
        isSpiritPet,
        gender,
        race: String(safeVal(obj.种族) || (isSpiritPet ? '灵兽' : '人族')).trim(),
        realm: String(safeVal(obj.境界) || '未知').trim(),
        status: String(safeVal(obj.状态) || '正常').trim(),
        relation: isDaolv
          ? '道侣'
          : isSpiritPet
            ? '灵宠'
            : String(safeVal(obj.关系阶段) || '陌生').trim(),
        rolePlain: isDaolv
          ? '道侣'
          : isSpiritPet
            ? String(safeVal(obj.种族) || '灵宠')
            : String(safeVal(obj.头衔) || safeVal(obj.关系阶段) || '修士').trim(),
        bondLabel,
        bondVal,
        bondDeltaHtml: computeEffectiveDeltaBadge(bondVal, prevBondVal),
        personality: String(safeVal(obj.性格) || '').trim(),
        heartVoice: String(safeVal(obj.心声) || side?.状态简评 || '').trim(),
        appearance,
        beautyRank: beauty?.排名 ? `绝色榜·${beauty.排名}` : '',
        beautyLore: beauty ? `${beauty.头衔 || ''} ${beauty.仙姿 || ''}`.trim() : '',
        rawObj: obj,
        sidecar: side,
        inSidecar: Boolean(side && latestNames.has(name)),
        hasSidecarHistory: Boolean(side),
      });
    }
  };

  pushGroup(statData?.道侣, '道侣', '亲密', '亲密', ['外观', '身高'], true, false);
  pushGroup(statData?.灵宠, '灵宠', '亲密度', '亲密度', ['容貌外观'], false, true);
  pushGroup(statData?.人物, '人物', '好感', '好感', ['描述'], false, false);

  if (Array.isArray(virtualChars) && virtualChars.length > 0) {
    for (const vc of virtualChars) {
      if (!vc || typeof vc !== 'object') continue;
      const vName = String(vc.name || '').trim();
      if (!vName || seenStatNames.has(vName)) continue;
      seenStatNames.add(vName);
      const isDaolv = Boolean(vc.isDaolv || vc.category === '道侣');
      const isSpiritPet = Boolean(vc.isSpiritPet || vc.category === '灵宠');
      const category = isDaolv ? '道侣' : isSpiritPet ? '灵宠' : String(vc.category || '人物');
      const bondLabel = isDaolv ? '亲密' : isSpiritPet ? '亲密度' : '好感';
      const bondVal = parseRealBoundedPct(vc.bondVal);
      rawList.push({
        key: `${category}:${vName}`,
        name: vName,
        sealChar: String(vc.sealChar || '').trim() || (vName === '灵汐' ? '灵' : ''),
        category,
        isDaolv,
        isSpiritPet,
        gender: String(vc.gender || '女').trim(),
        race: String(vc.race || '人族').trim(),
        realm: String(vc.realm || '未知').trim(),
        status: String(vc.status || '随行').trim(),
        relation: String(vc.relation || (isDaolv ? '道侣' : '本命器灵')).trim(),
        rolePlain: String(vc.rolePlain || vc.relation || '器灵').trim(),
        bondLabel,
        bondVal,
        bondDeltaHtml: '',
        personality: String(vc.personality || '').trim(),
        heartVoice: String(vc.heartVoice || '').trim(),
        appearance: String(vc.appearance || '').trim(),
        beautyRank: '',
        beautyLore: '',
        rawObj: vc,
        sidecar: null,
        inSidecar: vc.inSidecar !== false,
        hasSidecarHistory: true,
        isVirtual: true,
      });
    }
  }

  const mode = genderFilterMode || 'male-strict-female-bi';
  const filtered = rawList.filter((c) => {
    // 1:1 v0.28 rule: Spirit Pets are ALWAYS kept (never hidden by gender filter)
    if (c.isSpiritPet) return true;
    if (mode === 'all') return true;
    const isFemale = /女|坤|雌|female/i.test(c.gender) || isGenderBenderFemaleTarget(c.rawObj);
    const isMale = /男|乾|雄|male/i.test(c.gender) && !isFemale;
    if (mode === 'female-only') return !isMale;
    if (mode === 'male-strict-female-bi') {
      return heroIsFemale ? true : !isMale;
    }
    if (mode === 'opposite-only') {
      if (heroIsFemale) return !isFemale || c.isDaolv;
      return !isMale;
    }
    return true;
  });

  // `partitionInSceneCharacters`: in-scene characters first, then Daolv, then Spirit Pets, then NPCs
  return filtered.sort((a, b) => {
    if (a.inSidecar !== b.inSidecar) return a.inSidecar ? -1 : 1;
    if (a.hasSidecarHistory !== b.hasSidecarHistory) return a.hasSidecarHistory ? -1 : 1;
    if (a.isDaolv !== b.isDaolv) return a.isDaolv ? -1 : 1;
    if (a.isSpiritPet !== b.isSpiritPet) return a.isSpiritPet ? -1 : 1;
    return (b.bondVal ?? -1) - (a.bondVal ?? -1);
  });
}

function readSandboxHudPrefs() {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(SANDBOX_HUD_STORAGE_KEY) : null;
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeSandboxHudPrefs(partial) {
  try {
    if (typeof localStorage === 'undefined') return;
    const next = { ...readSandboxHudPrefs(), ...(partial || {}) };
    localStorage.setItem(SANDBOX_HUD_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
}

function isValidCoordPos(pos) {
  return Boolean(
    pos &&
    typeof pos === 'object' &&
    Number.isFinite(Number(pos.left)) &&
    Number.isFinite(Number(pos.top))
  );
}

function isValidMobileDock(dock) {
  return Boolean(
    dock &&
    typeof dock === 'object' &&
    (dock.side === 'left' || dock.side === 'right') &&
    Number.isFinite(Number(dock.yRatio))
  );
}

/**
 * Clears opposite-side inline geometry & `visualViewport` custom properties on mode transitions
 * (Constraint #2: strict desktop/mobile physical isolation).
 */
export function clearOppositeModeInlineStyles(drawerEl, orbEl, nextMode) {
  const geomProps = ['left', 'top', 'right', 'bottom', 'width', 'height', 'max-height', 'transform'];
  if (drawerEl) {
    for (const prop of geomProps) {
      drawerEl.style.removeProperty(prop);
    }
    if (nextMode === 'desktop') {
      drawerEl.style.removeProperty('--nyp-vvh');
      drawerEl.style.removeProperty('--nyp-vv-top');
    }
  }
  if (orbEl) {
    for (const prop of geomProps) {
      orbEl.style.removeProperty(prop);
    }
    if (nextMode === 'desktop') {
      orbEl.style.removeProperty('--nyp-vvh');
      orbEl.style.removeProperty('--nyp-vv-top');
    }
  }
}

/**
 * Creates the isomorphic v0.28 Dual-Pane Mystic Eye HUD controller.
 * @param {any} hostAdapter
 * @param {{ mountTarget?: HTMLElement | null, embedded?: boolean, forcedDeviceMode?: 'desktop' | 'mobile' | null }} [options]
 */
export function createDaoyuanExtensionHud(hostAdapter, options = {}) {
  const win = typeof window !== 'undefined' ? window : globalThis;
  const doc = win?.document || null;
  const embedded = Boolean(options.embedded && options.mountTarget);
  const mountTarget = options.mountTarget || null;
  let forcedDeviceMode = options.forcedDeviceMode || null;

  let fallbackPortraitMgr = null;
  let lastMissingPortraitRescanAt = 0;

  let hostStyleEl = null;
  let floatingBackdropEl = null;
  let floatingOrbEl = null;
  let floatingDrawerEl = null;
  let shadowRoot = null;
  let activeLightboxEl = null;
  let activeLightboxCleanup = null;
  /** @type {Array<{ id: string, maskEl: HTMLElement, onClose: (() => void) | null, stacked: boolean }>} */
  const subModalStack = [];
  let subModalSeq = 0;
  let subModalEscCleanup = null;
  let shadowRootGuardCleanup = null;
  let deferredPassiveHudRefresh = false;
  let deferredPassivePortraitUpdate = false;
  const deferredPassiveUserWidgetIds = new Set();
  const deferredPassiveCharWidgetKeys = new Set();
  let focusOutFlushTimer = null;
  let isApiPopoverOpen = false;
  let apiPopoverMaskEl = null;
  let apiPopoverActiveTab = 'api';
  let apiPopoverCleanup = null;
  let apiPopoverModels = [];
  let apiPopoverStatus = { state: 'idle', message: '' };

  /** @type {Map<string, { widget: any, rootEl: HTMLElement, cleanup: (() => void) | null, ctx: any }>} */
  const mountedUserWidgets = new Map();
  /** @type {Map<string, { widget: any, rootEl: HTMLElement, cleanup: (() => void) | null, ctx: any }>} */
  const mountedCharWidgets = new Map();
  /** @type {Map<string, any>} */
  let lastCollectedCharsByName = new Map();

  let hostListenersBound = false;
  let lastDeviceMode = null;
  let lastRenderSig = '';
  let lastSyncedOutputMode = '';
  let lastDrawerOpenedAt = 0;
  let justDraggedUntil = 0;
  let resizeRafId = null;
  let openPrepRaf1 = null;
  let openPrepRaf2 = null;
  let isDrawerOpen = !embedded ? false : true;
  let destroyed = false;

  // Persistent L2 & scroll memory across redraws / portrait updates (Constraint #3 + Clue #2)
  const uiMem = {
    leftL2Open: false,
    rightL2Open: false,
    activeCharKey: '',
    activeCharName: '',
    activeVisionByChar: {},
    activeUserL2Tab: 'qiyun',
    leftL1PresenceFilter: 'all',
    qyFilter: 'all',
    openQyKeys: new Set(),
    daoBodyOpen: false,
    sysCabinOpen: false,
    restrictedFoldOpen: false,
    jadeSpiritFoldOpen: false,
    activeSysFortune: '',
    leftL1ScrollTop: 0,
    leftL2ScrollTop: 0,
    rightL2ScrollTop: 0,
  };

  // Sandbox keeps its own isolated coordinate storage key (`nyp_daoyuan_sandbox_hud_v1`)
  const sandboxState = embedded
    ? {
        drawerOpen: true,
        mobileOrbDock: { side: 'right', yRatio: 0.72 },
        desktopOrbPos: null,
        desktopDrawerPos: null,
        ...readSandboxHudPrefs(),
      }
    : null;

  if (embedded && sandboxState && typeof sandboxState.drawerOpen === 'boolean') {
    isDrawerOpen = sandboxState.drawerOpen;
  }

  function getPortraitManagerSafe(snapshotPortraits) {
    const adapterPm = hostAdapter.getPortraitManager?.();
    if (adapterPm) return adapterPm;
    if (!fallbackPortraitMgr) {
      fallbackPortraitMgr = createPortraitManager({
        win,
        doc,
        autoSniff: !embedded,
        disableRemoteFetch: embedded,
        seedPortraits: snapshotPortraits || {},
      });
      void fallbackPortraitMgr.init();
    } else if (snapshotPortraits && Object.keys(snapshotPortraits).length > 0 && fallbackPortraitMgr.getCustomCount() === 0) {
      // keep seed synced if adapter provides fresh portraits
    }
    return fallbackPortraitMgr;
  }

  function getActiveHudState(settings) {
    if (embedded && sandboxState) {
      return sandboxState;
    }
    return {
      drawerOpen: settings?.minimized === false,
      mobileOrbDock: isValidMobileDock(settings?.mobileOrbDock)
        ? settings.mobileOrbDock
        : { side: 'right', yRatio: 0.72 },
      desktopOrbPos: isValidCoordPos(settings?.desktopOrbPos) ? settings.desktopOrbPos : null,
      desktopDrawerPos: isValidCoordPos(settings?.desktopDrawerPos) ? settings.desktopDrawerPos : null,
    };
  }

  function persistHudCoordPatch(patch) {
    if (embedded && sandboxState) {
      Object.assign(sandboxState, patch);
      writeSandboxHudPrefs(patch);
      if (typeof patch.drawerOpen === 'boolean') {
        hostAdapter.onUpdateSettings?.({ minimized: !patch.drawerOpen });
      }
      return;
    }
    const settingsPatch = {};
    if (typeof patch.drawerOpen === 'boolean') settingsPatch.minimized = !patch.drawerOpen;
    if ('mobileOrbDock' in patch) settingsPatch.mobileOrbDock = patch.mobileOrbDock;
    if ('desktopOrbPos' in patch) settingsPatch.desktopOrbPos = patch.desktopOrbPos;
    if ('desktopDrawerPos' in patch) settingsPatch.desktopDrawerPos = patch.desktopDrawerPos;
    hostAdapter.onUpdateSettings?.(settingsPatch);
  }

  function getBoundsMetrics() {
    if (embedded && mountTarget) {
      const w = Math.max(320, Math.round(mountTarget.clientWidth || 960));
      const h = Math.max(460, Math.round(mountTarget.clientHeight || 680));
      return { vw: w, vh: h, vvTop: 0 };
    }
    const vv = win?.visualViewport;
    const vw = Math.max(320, Math.round((vv && vv.width) || win?.innerWidth || 1200));
    const vh = Math.max(400, Math.round((vv && vv.height) || win?.innerHeight || 800));
    const vvTop = vv && Number.isFinite(vv.offsetTop) ? Math.round(vv.offsetTop) : 0;
    return { vw, vh, vvTop };
  }

  function getDeviceMode() {
    // Constraint #2: Sandbox uses its explicit desktop/mobile toggle strictly!
    if (forcedDeviceMode === 'mobile' || forcedDeviceMode === 'desktop') {
      return forcedDeviceMode;
    }
    const { vw, vh } = getBoundsMetrics();
    const coarseOrNoHover = Boolean(
      win?.matchMedia?.('(pointer: coarse)')?.matches ||
      win?.matchMedia?.('(hover: none)')?.matches
    );
    return vw <= 640 || (coarseOrNoHover && Math.min(vw, vh) <= 480 && vw <= 920)
      ? 'mobile'
      : 'desktop';
  }

  function clampCoords(left, top, elW, elH, pad = 8) {
    const { vw, vh } = getBoundsMetrics();
    const safeLeft = Math.max(pad, Math.min(Math.max(pad, vw - elW - pad), left));
    const safeTop = Math.max(pad, Math.min(Math.max(pad, vh - elH - pad), top));
    return { left: Math.round(safeLeft), top: Math.round(safeTop) };
  }

  function getOrbDimensions(mode) {
    if (mode === 'mobile') return { w: 42, h: 42 };
    const measuredW = floatingOrbEl && floatingOrbEl.offsetWidth > 60 ? floatingOrbEl.offsetWidth : 186;
    const measuredH = floatingOrbEl && floatingOrbEl.offsetHeight > 20 ? floatingOrbEl.offsetHeight : 36;
    return { w: measuredW, h: measuredH };
  }

  function getSafeOrbCoords(mode, settings) {
    const { vw, vh } = getBoundsMetrics();
    const { w: orbW, h: orbH } = getOrbDimensions(mode);
    const st = getActiveHudState(settings);
    if (mode === 'mobile') {
      const dock = isValidMobileDock(st.mobileOrbDock) ? st.mobileOrbDock : { side: 'right', yRatio: 0.72 };
      const targetLeft = dock.side === 'left' ? 10 : vw - orbW - 10;
      const targetTop = Math.round(vh * Math.max(0.08, Math.min(0.88, dock.yRatio)) - orbH / 2);
      return clampCoords(targetLeft, targetTop, orbW, orbH, 10);
    }
    if (!isValidCoordPos(st.desktopOrbPos)) {
      return clampCoords(vw - orbW - 18, Math.round(vh * 0.62 - orbH / 2), orbW, orbH, 10);
    }
    return clampCoords(Number(st.desktopOrbPos.left), Number(st.desktopOrbPos.top), orbW, orbH, 10);
  }

  function getDrawerTargetMetrics(mode, settings) {
    const { vw, vh } = getBoundsMetrics();
    const isMob = mode === 'mobile';
    const rawMaxDeskW = Number(settings?.hudMaxWidthPx);
    const maxDeskW = !Number.isFinite(rawMaxDeskW) || rawMaxDeskW <= 0 || rawMaxDeskW === 940
      ? 1160
      : Math.max(760, rawMaxDeskW);
    const hudW = isMob
      ? Math.max(300, Math.round(vw * 0.94))
      : Math.min(Math.round(vw * 0.95), maxDeskW);
    const maxH = isMob
      ? Math.min(Math.round(vh * (embedded ? 0.92 : 0.80)), 620)
      : Math.min(Math.round(vh * (embedded ? 0.92 : 0.88)), Math.round(hudW / 1.48), 774);
    return { hudW, maxH, isMob };
  }

  function getSafeDrawerCoords(mode, hudW, maxH, settings) {
    const { vw, vh } = getBoundsMetrics();
    if (mode === 'mobile') {
      return clampCoords(Math.round((vw - hudW) / 2), Math.round((vh - maxH) / 2), hudW, maxH, 8);
    }
    const st = getActiveHudState(settings);
    if (!isValidCoordPos(st.desktopDrawerPos)) {
      return clampCoords(Math.round((vw - hudW) / 2), Math.round((vh - maxH) / 2), hudW, maxH, 10);
    }
    return clampCoords(Number(st.desktopDrawerPos.left), Number(st.desktopDrawerPos.top), hudW, maxH, 10);
  }

  function syncDrawerOriginToOrb(mode, dPos, _hudW, _maxH, settings) {
    if (!floatingDrawerEl || !dPos) return;
    const orbPos = getSafeOrbCoords(mode, settings);
    const { w: orbW, h: orbH } = getOrbDimensions(mode);
    // Exact live orb center relative to drawer top-left (never clamped so radial zoom aims directly at the orb)
    const ox = Math.round(orbPos.left + orbW / 2 - dPos.left);
    const oy = Math.round(orbPos.top + orbH / 2 - dPos.top);
    floatingDrawerEl.style.setProperty('--nyp-origin-x', `${ox}px`);
    floatingDrawerEl.style.setProperty('--nyp-origin-y', `${oy}px`);
  }

  function applyLayoutGeometry(mode, settings, forceCleanOpposite = false) {
    if (!floatingDrawerEl || !floatingOrbEl) return;
    const { vh, vvTop } = getBoundsMetrics();

    if (forceCleanOpposite || lastDeviceMode !== mode) {
      clearOppositeModeInlineStyles(floatingDrawerEl, floatingOrbEl, mode);
    }

    const isMob = mode === 'mobile';
    floatingOrbEl.classList.toggle('is-mobile-mode', isMob);
    floatingOrbEl.classList.toggle('is-desktop-mode', !isMob);
    floatingDrawerEl.classList.toggle('is-mobile-mode', isMob);
    floatingDrawerEl.classList.toggle('is-desktop-mode', !isMob);

    if (isMob) {
      // Mobile-only visualViewport CSS custom properties (strictly isolated from desktop)
      floatingDrawerEl.style.setProperty('--nyp-vvh', `${vh}px`);
      floatingDrawerEl.style.setProperty('--nyp-vv-top', `${vvTop}px`);
      floatingOrbEl.style.setProperty('--nyp-vvh', `${vh}px`);
      floatingOrbEl.style.setProperty('--nyp-vv-top', `${vvTop}px`);
    }

    const orbPos = getSafeOrbCoords(mode, settings);
    floatingOrbEl.style.transform = `translate3d(${orbPos.left}px, ${orbPos.top}px, 0)`;

    const { hudW, maxH } = getDrawerTargetMetrics(mode, settings);
    const dPos = getSafeDrawerCoords(mode, hudW, maxH, settings);
    floatingDrawerEl.style.left = `${dPos.left}px`;
    floatingDrawerEl.style.top = `${dPos.top + (isMob && !embedded ? vvTop : 0)}px`;
    floatingDrawerEl.style.width = `${hudW}px`;
    floatingDrawerEl.style.height = `${maxH}px`;
    floatingDrawerEl.style.maxHeight = `${maxH}px`;

    syncDrawerOriginToOrb(mode, dPos, hudW, maxH, settings);
  }

  function cancelDrawerOpenPrep() {
    if (openPrepRaf1) {
      win.cancelAnimationFrame?.(openPrepRaf1);
      openPrepRaf1 = null;
    }
    if (openPrepRaf2) {
      win.cancelAnimationFrame?.(openPrepRaf2);
      openPrepRaf2 = null;
    }
    floatingDrawerEl?.classList?.remove('is-opening-prep');
  }

  function applyDrawerOpenVisuals(open, settings, animateOpen = true) {
    if (!floatingDrawerEl || !floatingOrbEl || !floatingBackdropEl) return;
    cancelDrawerOpenPrep();
    const mode = getDeviceMode();
    const wasAlreadyOpen = floatingDrawerEl.classList.contains('is-open');
    applyLayoutGeometry(mode, settings, false);

    if (open && !wasAlreadyOpen && animateOpen && typeof win.requestAnimationFrame === 'function') {
      // Pre-commit `--nyp-origin-x/y` and collapsed scale(0.08)/opacity:0 BEFORE triggering `.is-open`
      // so the topbar never flashes at full scale on the first frame.
      floatingDrawerEl.classList.add('is-opening-prep');
      floatingDrawerEl.classList.remove('is-open');
      floatingDrawerEl.inert = false;
      floatingDrawerEl.setAttribute('aria-hidden', 'false');
      floatingOrbEl.classList.add('is-hidden-for-drawer');
      floatingBackdropEl.classList.add('is-open');
      floatingBackdropEl.classList.remove('is-clickable');
      lastDrawerOpenedAt = Date.now();
      void floatingDrawerEl.offsetWidth;
      openPrepRaf1 = win.requestAnimationFrame(() => {
        openPrepRaf1 = null;
        if (destroyed || !isDrawerOpen || !floatingDrawerEl) return;
        floatingDrawerEl.classList.remove('is-opening-prep');
        void floatingDrawerEl.offsetWidth;
        floatingDrawerEl.classList.add('is-open');
        openPrepRaf2 = win.requestAnimationFrame(() => {
          openPrepRaf2 = null;
          if (!destroyed && isDrawerOpen && floatingBackdropEl) {
            floatingBackdropEl.classList.add('is-clickable');
          }
        });
      });
      return;
    }

    floatingDrawerEl.classList.toggle('is-open', open);
    floatingDrawerEl.inert = !open;
    floatingDrawerEl.setAttribute('aria-hidden', open ? 'false' : 'true');
    floatingOrbEl.classList.toggle('is-hidden-for-drawer', open);
    floatingBackdropEl.classList.toggle('is-open', open);

    if (open) {
      if (!wasAlreadyOpen) lastDrawerOpenedAt = Date.now();
      floatingBackdropEl.classList.add('is-clickable');
    } else {
      floatingBackdropEl.classList.remove('is-clickable');
    }
  }

  function openFloatingDrawer(persist = true) {
    isDrawerOpen = true;
    const snap = hostAdapter.getSnapshot();
    // Clue #2 guard: ensure remembered L2 character is hydrated & active BEFORE first visible frame
    const wrapEl = shadowRoot?.querySelector?.('.nyp-wrap');
    if (wrapEl && uiMem.leftL2Open && uiMem.activeCharKey) {
      wrapEl.__nypOpenLeftChar?.(uiMem.activeCharKey, null, { immediate: true });
    }
    applyDrawerOpenVisuals(true, snap.settings || {}, true);
    if (persist) persistHudCoordPatch({ drawerOpen: true });
    wrapEl?.__nypSyncRails?.();
  }

  function closeFloatingDrawer(persist = true) {
    shadowRoot?.querySelector?.('.nyp-wrap')?.__nypCancelFlip?.();
    closeSubModal({ all: true });
    closeApiPopover();
    isDrawerOpen = false;
    const snap = hostAdapter.getSnapshot();
    applyDrawerOpenVisuals(false, snap.settings || {}, false);
    if (persist) persistHudCoordPatch({ drawerOpen: false });
  }

  function ensureHostStyles(themeKey) {
    if (!doc) return;
    if (!hostStyleEl || !hostStyleEl.isConnected) {
      hostStyleEl = doc.getElementById(HOST_STYLE_ID);
      if (!hostStyleEl) {
        hostStyleEl = doc.createElement('style');
        hostStyleEl.id = HOST_STYLE_ID;
        hostStyleEl.setAttribute('data-nyp-native-ext', '1');
        doc.head?.appendChild(hostStyleEl);
      }
    }
    const nextCss = buildHostFloatingShellCss(themeKey);
    if (hostStyleEl.textContent !== nextCss) {
      hostStyleEl.textContent = nextCss;
    }
  }

  function ensureFloatingDom(themeKey) {
    if (!doc) return;
    ensureHostStyles(themeKey);

    const parentContainer = embedded && mountTarget ? mountTarget : doc.body;
    if (!parentContainer) return;

    if (embedded && mountTarget) {
      const compPos = win.getComputedStyle?.(mountTarget)?.position;
      if (!compPos || compPos === 'static') {
        mountTarget.style.position = 'relative';
      }
    }

    if (!floatingBackdropEl || !floatingBackdropEl.isConnected) {
      floatingBackdropEl = doc.createElement('div');
      floatingBackdropEl.id = 'nyp-mvu-floating-backdrop';
      floatingBackdropEl.setAttribute('data-nyp-native-ext', '1');
      if (embedded) floatingBackdropEl.classList.add('is-sandbox-scoped');
      parentContainer.appendChild(floatingBackdropEl);
    }

    if (!floatingOrbEl || !floatingOrbEl.isConnected) {
      floatingOrbEl = doc.createElement('button');
      floatingOrbEl.type = 'button';
      floatingOrbEl.id = 'nyp-mvu-floating-orb';
      floatingOrbEl.setAttribute('data-nyp-native-ext', '1');
      floatingOrbEl.setAttribute('aria-label', '展开浮生命晷');
      if (embedded) floatingOrbEl.classList.add('is-sandbox-scoped');
      parentContainer.appendChild(floatingOrbEl);
    }

    if (!floatingDrawerEl || !floatingDrawerEl.isConnected) {
      floatingDrawerEl = doc.createElement('div');
      floatingDrawerEl.id = 'nyp-mvu-floating-drawer';
      floatingDrawerEl.setAttribute('data-nyp-native-ext', '1');
      floatingDrawerEl.setAttribute('role', 'dialog');
      floatingDrawerEl.setAttribute('aria-label', '浮生命晷');
      if (embedded) floatingDrawerEl.classList.add('is-sandbox-scoped');
      parentContainer.appendChild(floatingDrawerEl);
      shadowRoot = floatingDrawerEl.shadowRoot || floatingDrawerEl.attachShadow({ mode: 'open' });
      bindShadowRootInputGuards(shadowRoot);
    } else if (shadowRoot && !shadowRootGuardCleanup) {
      bindShadowRootInputGuards(shadowRoot);
    }

    bindPersistentHostListenersOnce();
  }

  function isEventFromFormControl(ev) {
    if (!ev) return false;
    const path = typeof ev.composedPath === 'function' ? ev.composedPath() : [ev.target];
    for (const node of path) {
      if (node === shadowRoot || node === floatingDrawerEl || node === doc || node === win) break;
      if (isWidgetFormControlElement(node)) return true;
    }
    return isWidgetFormControlElement(ev.target);
  }

  function hasAnyActiveWidgetInput() {
    if (!shadowRoot) return false;
    for (const entry of mountedUserWidgets.values()) {
      if (detectWidgetActiveInput(shadowRoot, entry.rootEl)) return true;
    }
    for (const entry of mountedCharWidgets.values()) {
      if (detectWidgetActiveInput(shadowRoot, entry.rootEl)) return true;
    }
    for (const item of subModalStack) {
      if (detectWidgetActiveInput(shadowRoot, item.maskEl)) return true;
    }
    return false;
  }

  function flushDeferredPassiveUpdates() {
    if (destroyed || !shadowRoot) return;
    if (hasAnyActiveWidgetInput()) return;

    if (deferredPassiveHudRefresh) {
      const needPortrait = deferredPassivePortraitUpdate;
      deferredPassiveHudRefresh = false;
      deferredPassivePortraitUpdate = false;
      deferredPassiveUserWidgetIds.clear();
      deferredPassiveCharWidgetKeys.clear();
      void refresh(needPortrait, { bypassFocusGuard: true });
      return;
    }

    if (deferredPassivePortraitUpdate) {
      deferredPassivePortraitUpdate = false;
      handlePortraitUpdate();
    }

    if (deferredPassiveUserWidgetIds.size > 0) {
      const ids = Array.from(deferredPassiveUserWidgetIds);
      deferredPassiveUserWidgetIds.clear();
      for (const wid of ids) {
        if (mountedUserWidgets.has(wid)) {
          mountOrUpdateUserWidget(wid, { reason: 'active' });
        }
      }
    }

    if (deferredPassiveCharWidgetKeys.size > 0) {
      deferredPassiveCharWidgetKeys.clear();
      mountOrUpdateActiveCharWidget('', '', { reason: 'active' });
    }
  }

  function bindShadowRootInputGuards(sr) {
    if (!sr || typeof sr.addEventListener !== 'function') return;
    if (shadowRootGuardCleanup) {
      runCleanup('浮层事件解绑失败', shadowRootGuardCleanup);
      shadowRootGuardCleanup = null;
    }
    // Host-level bubble guard: stops non-Escape key events from form controls inside ShadowRoot
    // from leaking to SillyTavern global keyboard shortcuts while preserving internal widget handlers.
    const onKeyBubble = (ev) => {
      if (!ev || ev.key === 'Escape') return;
      if (isEventFromFormControl(ev)) {
        ev.stopPropagation();
      }
    };
    const onFocusOut = () => {
      if (focusOutFlushTimer) clearTimeout(focusOutFlushTimer);
      focusOutFlushTimer = setTimeout(() => {
        focusOutFlushTimer = null;
        flushDeferredPassiveUpdates();
      }, 24);
    };
    sr.addEventListener('keydown', onKeyBubble, false);
    sr.addEventListener('keyup', onKeyBubble, false);
    sr.addEventListener('keypress', onKeyBubble, false);
    sr.addEventListener('focusout', onFocusOut, false);
    shadowRootGuardCleanup = () => {
      sr.removeEventListener('keydown', onKeyBubble, false);
      sr.removeEventListener('keyup', onKeyBubble, false);
      sr.removeEventListener('keypress', onKeyBubble, false);
      sr.removeEventListener('focusout', onFocusOut, false);
    };
  }

  function bindPersistentHostListenersOnce() {
    if (hostListenersBound || !floatingOrbEl || !floatingBackdropEl) return;
    hostListenersBound = true;

    // Backdrop click follows 4-tier priority: Lightbox (L4) -> Widget SubModal Stack (L3.5) -> Pivot Hub (L2) -> Floating Drawer (L1)
    floatingBackdropEl.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (Date.now() - lastDrawerOpenedAt < 350) return;
      if (activeLightboxEl) return;
      if (subModalStack.length > 0) {
        closeSubModal();
        return;
      }
      if (isApiPopoverOpen) {
        closeApiPopover();
        return;
      }
      if (isDrawerOpen) closeFloatingDrawer(true);
    });

    // Floating Orb Pointer Drag + Snap-to-Edge (Mobile) / Free Float (Desktop) + Clean Tap Expand
    floatingOrbEl.addEventListener('pointerdown', (ev) => {
      if (ev.button && ev.button !== 0) return;
      ev.preventDefault();
      const mode = getDeviceMode();
      const snap = hostAdapter.getSnapshot();
      const settings = snap.settings || {};
      const startPos = getSafeOrbCoords(mode, settings);
      const startX = ev.clientX;
      const startY = ev.clientY;
      const dragSlop = mode === 'mobile' ? 12 : 5;
      let dragging = false;
      let curLeft = startPos.left;
      let curTop = startPos.top;
      let dragRaf = null;

      capturePointer(floatingOrbEl, ev.pointerId);

      const flushPos = () => {
        dragRaf = null;
        if (floatingOrbEl) {
          floatingOrbEl.style.transform = `translate3d(${curLeft}px, ${curTop}px, 0)`;
        }
      };

      const onMove = (me) => {
        const dx = me.clientX - startX;
        const dy = me.clientY - startY;
        if (!dragging && Math.hypot(dx, dy) > dragSlop) {
          dragging = true;
          floatingOrbEl.classList.add('is-dragging');
        }
        if (!dragging) return;
        const { w, h } = getOrbDimensions(mode);
        const clamped = clampCoords(startPos.left + dx, startPos.top + dy, w, h, mode === 'mobile' ? 10 : 8);
        curLeft = clamped.left;
        curTop = clamped.top;
        if (!dragRaf) dragRaf = win.requestAnimationFrame?.(flushPos) || (flushPos(), null);
      };

      const onEnd = () => {
        if (dragRaf) {
          win.cancelAnimationFrame?.(dragRaf);
          dragRaf = null;
        }
        floatingOrbEl.classList.remove('is-dragging');
        win.removeEventListener('pointermove', onMove);
        win.removeEventListener('pointerup', onEnd);
        win.removeEventListener('pointercancel', onEnd);
        releasePointer(floatingOrbEl, ev.pointerId);

        if (dragging) {
          justDraggedUntil = Date.now() + 260;
          if (mode === 'mobile') {
            const { vw, vh } = getBoundsMetrics();
            const { w, h } = getOrbDimensions('mobile');
            const side = curLeft + w / 2 < vw / 2 ? 'left' : 'right';
            const yRatio = Number(Math.max(0.08, Math.min(0.88, (curTop + h / 2) / Math.max(1, vh))).toFixed(4));
            const snapped = clampCoords(side === 'left' ? 10 : vw - w - 10, curTop, w, h, 10);
            floatingOrbEl.style.transform = `translate3d(${snapped.left}px, ${snapped.top}px, 0)`;
            persistHudCoordPatch({ mobileOrbDock: { side, yRatio } });
          } else {
            persistHudCoordPatch({ desktopOrbPos: { left: curLeft, top: curTop } });
          }
          const latestSettings = hostAdapter.getSnapshot()?.settings || {};
          const { hudW, maxH } = getDrawerTargetMetrics(mode, latestSettings);
          const dPos = getSafeDrawerCoords(mode, hudW, maxH, latestSettings);
          syncDrawerOriginToOrb(mode, dPos, hudW, maxH, latestSettings);
        } else {
          // Fresh non-drag tap: open immediately and suppress only the trailing synthetic click
          justDraggedUntil = Date.now() + 200;
          openFloatingDrawer(true);
        }
      };

      win.addEventListener('pointermove', onMove);
      win.addEventListener('pointerup', onEnd);
      win.addEventListener('pointercancel', onEnd);
    });

    // Fallback click & keyboard activation (accessibility + touch/synthetic click resilience)
    floatingOrbEl.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (isDrawerOpen || Date.now() <= justDraggedUntil) return;
      openFloatingDrawer(true);
    });
    floatingOrbEl.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        if (!isDrawerOpen) openFloatingDrawer(true);
      }
    });
  }

  function closeLightbox() {
    if (activeLightboxCleanup) {
      activeLightboxCleanup();
      activeLightboxCleanup = null;
    }
    if (activeLightboxEl) {
      runCleanup('大图浮层移除失败', () => activeLightboxEl.remove());
      activeLightboxEl = null;
    }
  }

  function closeApiPopover() {
    isApiPopoverOpen = false;
    if (apiPopoverCleanup) {
      apiPopoverCleanup();
      apiPopoverCleanup = null;
    }
    if (apiPopoverMaskEl) {
      try {
        apiPopoverMaskEl.remove();
      } catch (err) {
        console.warn('[MysticEye] remove apiPopoverMaskEl warning:', err);
      }
      apiPopoverMaskEl = null;
    }
    const mask = shadowRoot?.querySelector?.('.nyp-api-popover-mask');
    if (mask) {
      try {
        mask.remove();
      } catch (err) {
        console.warn('[MysticEye] remove fallback popover mask warning:', err);
      }
    }
  }

  function ensureSubModalEscListener() {
    if (subModalEscCleanup || !win?.addEventListener) return;
    // Centralized L3.5 Escape handler: pops ONLY the topmost submodal layer first
    const onEsc = (ev) => {
      if (ev.key !== 'Escape' || activeLightboxEl || subModalStack.length === 0) return;
      ev.preventDefault();
      ev.stopPropagation();
      ev.stopImmediatePropagation?.();
      closeSubModal();
    };
    win.addEventListener('keydown', onEsc, true);
    subModalEscCleanup = () => {
      win.removeEventListener?.('keydown', onEsc, true);
    };
  }

  function teardownSubModalEscListener() {
    if (subModalEscCleanup) {
      runCleanup('弹窗快捷键解绑失败', subModalEscCleanup);
      subModalEscCleanup = null;
    }
  }

  function closeSubModal(closeOpts) {
    if (subModalStack.length === 0) {
      teardownSubModalEscListener();
      return;
    }
    const closeAll =
      closeOpts === true || Boolean(closeOpts && typeof closeOpts === 'object' && closeOpts.all === true);
    const targetId =
      closeOpts && typeof closeOpts === 'object' && closeOpts.id ? String(closeOpts.id) : '';

    const removed = [];
    if (closeAll) {
      while (subModalStack.length > 0) {
        removed.push(subModalStack.pop());
      }
    } else if (targetId) {
      const idx = subModalStack.findIndex((item) => item.id === targetId);
      if (idx >= 0) {
        removed.push(subModalStack.splice(idx, 1)[0]);
      }
    } else {
      removed.push(subModalStack.pop());
    }

    for (const item of removed) {
      if (!item) continue;
      runCleanup('弹窗遮罩移除失败', () => item.maskEl?.remove?.());
      if (typeof item.onClose === 'function') {
        runCleanup('弹窗关闭回调失败', () => item.onClose());
      }
    }

    if (subModalStack.length === 0) {
      teardownSubModalEscListener();
    }
  }

  function openSubModal(opts = {}) {
    if (!shadowRoot || !doc) return;
    shadowRoot.querySelector('.nyp-wrap')?.__nypCancelFlip?.();
    const scrollHost = shadowRoot.querySelector('.nyp-hud-scroll');
    if (!scrollHost) return;

    const wantsStack = Boolean(opts?.stack);
    if (!wantsStack) {
      closeSubModal({ all: true });
    } else if (subModalStack.length >= 2) {
      // Strictly cap at 2 layers: replace the topmost stacked modal if already at depth 2
      closeSubModal();
    }

    const isStacked = wantsStack && subModalStack.length >= 1;
    const isMobileNow = getDeviceMode() === 'mobile';
    subModalSeq += 1;
    const modalId = `sm_${subModalSeq}`;

    const titleText = String(opts.title || '组件详情').trim() || '组件详情';
    const mask = doc.createElement('div');
    mask.className = `nyp-widget-submodal-mask${isStacked ? ' is-stacked' : ''}${isMobileNow ? ' is-mobile-mode' : ' is-desktop-mode'}`;
    mask.setAttribute('data-widget-submodal', String(opts.widgetId || ''));
    mask.setAttribute('data-submodal-depth', isStacked ? '2' : '1');
    mask.setAttribute('data-submodal-id', modalId);
    mask.innerHTML = `<div class="nyp-widget-submodal-card" role="dialog" aria-modal="true" aria-label="${escapeHtml(titleText)}">
      <div class="nyp-widget-submodal-head">
        <span class="nyp-widget-submodal-title">${escapeHtml(titleText)}</span>
        <button type="button" class="nyp-widget-submodal-close" data-submodal-close="1" aria-label="关闭子弹窗">关闭 ✕</button>
      </div>
      <div class="nyp-widget-submodal-body"></div>
    </div>`;

    const closeThisLayer = (cOpts) => {
      if (cOpts === undefined) {
        closeSubModal({ id: modalId });
      } else {
        closeSubModal(cOpts);
      }
    };

    const bodyEl = mask.querySelector('.nyp-widget-submodal-body');
    if (bodyEl) {
      if (typeof opts.render === 'function') {
        try {
          opts.render(bodyEl, { close: closeThisLayer });
        } catch (err) {
          bodyEl.innerHTML = `<div class="nyp-widget-err-card">子弹窗渲染异常：${escapeHtml(err?.message || '未知错误')}</div>`;
        }
      } else if (opts.node && typeof opts.node === 'object' && opts.node.nodeType) {
        bodyEl.appendChild(opts.node);
      } else if (typeof opts.html === 'string') {
        bodyEl.innerHTML = opts.html;
      } else if (typeof opts.content === 'string') {
        bodyEl.textContent = opts.content;
      }
    }

    mask.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (ev.target === mask || ev.target?.closest?.('[data-submodal-close="1"]')) {
        closeThisLayer();
      }
    });

    scrollHost.appendChild(mask);
    subModalStack.push({
      id: modalId,
      widgetId: String(opts.widgetId || ''),
      chatId: String(opts.chatId || ''),
      maskEl: mask,
      onClose: typeof opts.onClose === 'function' ? opts.onClose : null,
      stacked: isStacked,
    });
    ensureSubModalEscListener();
  }

  /**
   * Native Fate Progression Workbench (`✦ 天命造化台`):
   *  - Original-card monotonic difficulty ratchet (`简单 → 普通 → 困难`)
   *  - Major realm breakthrough draws (single draw or 3-choice offer)
   *  - Dual-track strengthening furnace (62 authentic `真·` pairs + pure numeric `+1..+5`, Heart-Seal locked, plugin-driving lock confirmation)
   *  - Dao Companion Heart-Seal special pool (`红鸾心印`: 1st seal draw-only, 2nd+ seal mutex draw vs zero-fodder strengthen, legacy manual claim)
   */
  function openFateProgressionModal(initialTab = 'draw') {
    const validTabs = ['draw', 'strengthen', 'heart-seal'];
    let activeTab = validTabs.includes(initialTab) ? initialTab : 'draw';
    let pendingDiffUpgrade = '';
    let selectedTargetName = '';
    const selectedFodders = new Set();
    let pendingFodderKey = '';
    let selectedSealId = '';
    let selectedSealAction = 'draw';
    let selectedSealTarget = '';
    let mobileFurnacePane = 'target'; // 'target' | 'fodder'
    let resultBanner = null; // { tone: 'ok'|'warn'|'error', text: string }
    let busyAction = false;

    const DIFF_STELE_META = {
      简单: {
        deskTitle: '简单 · 顺遂问道',
        sealActive: '易',
        sealLocked: '锁',
        sealCls: 'is-gold',
        lore: '奇遇丰厚 · 天劫宽容',
        shortRule: '奇遇丰厚 · 天劫宽容',
      },
      普通: {
        deskTitle: '普通 · 原卡常道',
        sealActive: '常',
        sealLocked: '锁',
        sealCls: 'is-gold',
        lore: '遵循玄天/仙界常律，机缘与凶险并存',
        shortRule: '遵循玄天/仙界常律 · 机缘与凶险并存',
      },
      困难: {
        deskTitle: '困难 · 天劫严苛',
        sealActive: '劫',
        sealLocked: '劫',
        sealCls: 'is-crimson',
        lore: '敌修深沉不降智，杀机反噬严苛',
        shortRule: '敌修深沉不降智 · 杀机反噬严苛',
      },
    };

    const SEAL_SCALE_STEPS = [
      { label: '炼气25%', minIdx: 0, maxIdx: 1 },
      { label: '筑基38%', minIdx: 2, maxIdx: 2 },
      { label: '金丹52%', minIdx: 3, maxIdx: 3 },
      { label: '元婴66%', minIdx: 4, maxIdx: 4 },
      { label: '化神78%', minIdx: 5, maxIdx: 8 },
      { label: '渡劫/仙界100%', minIdx: 9, maxIdx: 14 },
    ];

    const readLatestFateState = () => {
      const snap = hostAdapter.getSnapshot?.() || {};
      const fromMethod =
        typeof hostAdapter.getFateState === 'function' ? hostAdapter.getFateState() : null;
      return fromMethod || snap.fateState || null;
    };

    if (!isDrawerOpen) {
      openFloatingDrawer(true);
    }

    openSubModal({
      title: '✦ 天命造化台 · 天道命格枢机',
      widgetId: 'fate-progression',
      chatId: String(readLatestFateState()?.chatId || ''),
      render: (bodyEl) => {
        // Guard form controls inside Fate Modal from leaking keystrokes to host ST shortcuts/chat
        const guardInputKeyEvent = (ev) => {
          if (!ev) return;
          const t = ev.target;
          const tag = String(t?.tagName || '').toUpperCase();
          const isControl =
            tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || Boolean(t?.isContentEditable);
          if (!isControl) return;
          if (ev.isComposing || ev.key !== 'Escape') {
            ev.stopPropagation();
          }
        };
        bodyEl.addEventListener('keydown', guardInputKeyEvent);
        bodyEl.addEventListener('keyup', guardInputKeyEvent);
        bodyEl.addEventListener('keypress', guardInputKeyEvent);

        const renderContent = (renderOpts = {}) => {
          const resetScroll = Boolean(renderOpts?.resetScroll);
          const prevBodyScrollTop = resetScroll ? 0 : Number(bodyEl.scrollTop) || 0;
          const prevTargetListScrollTop = resetScroll
            ? 0
            : Number(bodyEl.querySelector('.nyp-fate-col-target .nyp-fate-list')?.scrollTop) || 0;
          const prevFodderListScrollTop = resetScroll
            ? 0
            : Number(bodyEl.querySelector('.nyp-fate-col-fodder .nyp-fate-list')?.scrollTop) || 0;
          const prevListScrollTops = resetScroll
            ? []
            : Array.from(bodyEl.querySelectorAll('.nyp-fate-list')).map((el) => Number(el.scrollTop) || 0);

          const fate = readLatestFateState();
          if (!fate) {
            bodyEl.innerHTML =
              '<div class="nyp-fate-empty">当前会话尚未接入天命造化状态（请确认处于《道渊》角色卡并已载入主角数据）。</div>';
            return;
          }

          const diffProfile = fate.difficultyProfile || getDifficultyProfile(fate.difficulty);
          const pluginDrivingSet = new Set(
            Array.isArray(fate.pluginDrivingFortunes) ? fate.pluginDrivingFortunes : []
          );
          const secondedSet = new Set(
            Array.isArray(fate.secondedFortunes) ? fate.secondedFortunes : []
          );
          const regularTargets = Array.isArray(fate.regularTargets) ? fate.regularTargets : [];
          const heartSealTargets = Array.isArray(fate.heartSealTargets) ? fate.heartSealTargets : [];
          const pendingSeals = Array.isArray(fate.pendingSeals) ? fate.pendingSeals : [];
          const manualCandidates = Array.isArray(fate.manualClaimCandidates)
            ? fate.manualClaimCandidates
            : [];

          // Keep selections valid after state mutations
          if (selectedTargetName) {
            const found = regularTargets.find((t) => t.name === selectedTargetName && t.eligible);
            if (!found) {
              selectedTargetName = '';
              pendingFodderKey = '';
            }
          }
          if (!selectedTargetName) {
            const firstEligible = regularTargets.find((t) => t.eligible);
            if (firstEligible) selectedTargetName = firstEligible.name;
          }
          const ownedNamesSet = new Set(regularTargets.map((t) => t.name));
          for (const fn of Array.from(selectedFodders)) {
            if (!ownedNamesSet.has(fn) || fn === selectedTargetName) {
              selectedFodders.delete(fn);
              pendingFodderKey = '';
            }
          }

          if (selectedSealId && !pendingSeals.some((s) => s.id === selectedSealId)) {
            selectedSealId = '';
          }
          if (!selectedSealId && pendingSeals.length > 0) {
            selectedSealId = pendingSeals[0].id;
          }
          const activeSeal = pendingSeals.find((s) => s.id === selectedSealId) || null;
          if (activeSeal && activeSeal.orderIndex <= 1) {
            selectedSealAction = 'draw';
          }
          const eligibleSealTargets = heartSealTargets.filter((t) => t.eligible);
          if (selectedSealTarget && !eligibleSealTargets.some((t) => t.name === selectedSealTarget)) {
            selectedSealTarget = '';
          }
          if (!selectedSealTarget && eligibleSealTargets.length > 0) {
            selectedSealTarget = eligibleSealTargets[0].name;
          }

          // Top Heavenly Dao Three-Tier Difficulty Steles (Desktop 3-col horizontal / Mobile 3-row centered stack)
          const curDiffKey = fate.difficulty || '普通';
          const curDiffMeta = DIFF_STELE_META[curDiffKey] || DIFF_STELE_META.普通;
          const stelesHtml = CANONICAL_DIFFICULTIES.map((tier) => {
            const isCur = curDiffKey === tier;
            const canUp = canUpgradeDifficulty(curDiffKey, tier);
            const isPassed = !isCur && !canUp;
            const tierProf = getDifficultyProfile(tier);
            const tierRate = Number.isFinite(tierProf.trueRate) ? tierProf.trueRate : 0.04;
            const ratePct = Math.round(tierRate * 100);
            const isZeroTrue = tierRate <= 0;
            const meta = DIFF_STELE_META[tier] || DIFF_STELE_META.普通;
            const sealTxt = isPassed ? meta.sealLocked : meta.sealActive;
            const steleSealCls = isPassed ? 'is-muted' : meta.sealCls;
            const titleTxt = isCur
              ? `当前天道难度：${tier}（${isZeroTrue ? '禁抽先天真命 0%' : `直抽真命 ${ratePct}%`}）`
              : canUp
                ? `点击立誓单向升阶至「${tier}」（不可回退）`
                : '天道难度仅可单向调高，不可回退';
            const mobStateText = isCur ? '[当前]' : canUp ? '可升阶' : '已越过';
            const mobStateCls = isCur ? 'is-current' : canUp ? 'is-up' : 'is-passed';
            return `<div class="nyp-fate-stele${isCur ? ' is-current' : ''}${canUp ? ' is-upgradable' : ''}${isPassed ? ' is-passed' : ''}${tier === '困难' ? ' is-hard' : ''}" role="button" tabindex="${canUp ? '0' : '-1'}" aria-disabled="${isPassed ? 'true' : 'false'}" data-fate-diff="${escapeHtml(tier)}" title="${escapeHtml(titleTxt)}">
              <div class="nyp-fate-stele-desk">
                <span class="nyp-fate-seal-sq ${steleSealCls}" aria-hidden="true">${escapeHtml(sealTxt)}</span>
                <div class="nyp-fate-stele-body">
                  <div class="nyp-fate-stele-top">
                    <span class="nyp-fate-stele-name">${escapeHtml(meta.deskTitle)}</span>
                    <span class="nyp-fate-jewel-pill${tier === '困难' ? ' is-crimson' : isCur ? ' is-gold' : ' is-jade'}">${isZeroTrue ? '禁真 0%' : `真命 ${ratePct}%`}${isCur ? ' · 当前' : ''}</span>
                  </div>
                  <div class="nyp-fate-stele-foot">
                    <span class="nyp-fate-stele-lore">${escapeHtml(meta.lore)}${isPassed ? ' · 已越过不可逆' : ''}</span>
                    ${canUp ? `<button type="button" class="nyp-fate-stele-upbtn" data-fate-diff="${escapeHtml(tier)}"${busyAction ? ' disabled' : ''}>立誓升阶</button>` : ''}
                  </div>
                </div>
              </div>
              <div class="nyp-fate-stele-mob">
                <span class="nyp-fate-stele-m-name">${escapeHtml(tier)}</span>
                <span class="nyp-fate-stele-m-rate">${isZeroTrue ? '禁真0%' : `真命${ratePct}%`}</span>
                <span class="nyp-fate-stele-m-state ${mobStateCls}">${escapeHtml(mobStateText)}</span>
              </div>
            </div>`;
          }).join('');

          const diffConfirmHtml = pendingDiffUpgrade
            ? (() => {
                const nextProf = getDifficultyProfile(pendingDiffUpgrade);
                const nextRate = Number.isFinite(nextProf.trueRate) ? nextProf.trueRate : 0.04;
                const nextRateDesc =
                  nextRate <= 0
                    ? '0%（破境禁绝先天真命，唯凭乾坤炉淬炼化真）'
                    : `直抽 ${Math.round(nextRate * 100)}% / 三选一 ${(computeTripleTrueRate(nextRate) * 100).toFixed(1)}%`;
                return `<div class="nyp-fate-confirm-box">
                  <div class="nyp-fate-confirm-title">✦ 确认立誓将此世天道拔高至「${escapeHtml(pendingDiffUpgrade)}」？</div>
                  <div class="nyp-fate-item-sub">天律一经升阶<strong>永不可逆</strong>：主对话将自动按原卡世界书注入「${escapeHtml(pendingDiffUpgrade)}」法则，破境真命出率调整为 <strong>${escapeHtml(nextRateDesc)}</strong>。</div>
                  <div class="nyp-fate-confirm-ops">
                    <button type="button" class="nyp-fate-btn is-oct-compact" data-fate-act="confirm-diff" data-diff-target="${escapeHtml(pendingDiffUpgrade)}"${busyAction ? ' disabled' : ''}>立誓升阶</button>
                    <button type="button" class="nyp-fate-btn" data-fate-act="cancel-diff">暂缓立誓</button>
                  </div>
                </div>`;
              })()
            : '';

          const bannerHtml = resultBanner
            ? `<div class="nyp-fate-result-banner${resultBanner.tone === 'error' ? ' is-error' : resultBanner.tone === 'warn' ? ' is-warn' : ''}">${escapeHtml(resultBanner.text)}</div>`
            : '';

          // Tab Content
          let tabPanelHtml = '';
          if (activeTab === 'draw') {
            const curRealmIdx = Math.max(
              0,
              Math.min(
                CANONICAL_MAJOR_REALMS.length - 1,
                Number.isFinite(Number(fate.realmInfo?.index)) ? Number(fate.realmInfo.index) : 0
              )
            );
            const realmNodesHtml = CANONICAL_MAJOR_REALMS.map((r, idx) => {
              const isPassed = idx < curRealmIdx;
              const isCur = idx === curRealmIdx;
              const isNext = idx === curRealmIdx + 1;
              const nodeCls = [
                'nyp-fate-realm-node',
                isPassed ? 'is-passed' : '',
                isCur ? 'is-current' : '',
                isNext ? 'is-next' : '',
                r.world === '仙界' ? 'is-immortal' : '',
              ]
                .filter(Boolean)
                .join(' ');
              const labelTxt = isCur
                ? `◈ ${r.name}·当前`
                : isNext
                  ? `${r.name}(+${fate.nextRealmDraws || 0})`
                  : r.name;
              const sep =
                idx === 9
                  ? '<span class="nyp-fate-immortal-gate" aria-hidden="true">══(仙门)══▷</span>'
                  : idx < CANONICAL_MAJOR_REALMS.length - 1
                    ? '<span class="nyp-fate-realm-arrow" aria-hidden="true">›</span>'
                    : '';
              return `<span class="${nodeCls}" data-realm-idx="${idx}">${isPassed ? '<i class="nyp-fate-realm-dot" aria-hidden="true"></i>' : ''}${escapeHtml(labelTxt)}</span>${sep}`;
            }).join('');

            const choices = Array.isArray(fate.pendingTripleOffer) ? fate.pendingTripleOffer : [];
            const rerollsLeft = Math.max(0, Number(fate.availableRerolls) || 0);
            const directRate = Number.isFinite(diffProfile.trueRate) ? diffProfile.trueRate : 0.04;
            const triplePctTxt = (computeTripleTrueRate(directRate) * 100).toFixed(1);
            const genderLabel =
              fate.heroGenderKind === 'male'
                ? '男主净池'
                : fate.heroGenderKind === 'female'
                  ? '女主净池'
                  : '待辨性别';
            const tripleHtml =
              choices.length > 0
                ? `<div class="nyp-fate-card nyp-fate-triple-panel">
                    <div class="nyp-fate-card-head">
                      <span class="nyp-fate-card-title">✦ 三生命牒 · 请择一纳命（确认耗 1 次）</span>
                      <button type="button" class="nyp-fate-reroll-btn" data-fate-act="reroll-triple"${busyAction || rerollsLeft <= 0 ? ' disabled' : ''} title="消耗 1 次逆天改命重新卜筮三选一（每破一大境额外 +1 次）">↻ 逆天改命（余 ${rerollsLeft}）</button>
                    </div>
                    <div class="nyp-fate-choice-grid">
                      ${choices
                        .map(
                          (c) => `<div class="nyp-fate-choice-card${c.isTrue ? ' is-true' : ''}">
                            <div class="nyp-fate-choice-head">
                              <span class="nyp-fate-seal-sq is-md ${c.isTrue ? 'is-gold' : 'is-violet'}" aria-hidden="true">${c.isTrue ? '真' : '命'}</span>
                              <div class="nyp-fate-choice-title-wrap">
                                <span class="nyp-fate-choice-name">${escapeHtml(c.name)}</span>
                                <span class="nyp-fate-jewel-pill${c.isTrue ? ' is-gold' : ' is-jade'}">${escapeHtml(c.isTrue ? '先天真命' : c.poolLabel || '凡品命格')}</span>
                              </div>
                            </div>
                            <div class="nyp-fate-choice-eff">${escapeHtml(c.desc || '原卡气运词条')}</div>
                            <button type="button" class="nyp-fate-btn is-oct-compact" data-fate-act="pick-triple" data-choice-name="${escapeHtml(c.name)}"${busyAction ? ' disabled' : ''}>✦ 纳为本命</button>
                          </div>`
                        )
                        .join('')}
                    </div>
                  </div>`
                : '';

            const silentZeroDrawHintHtml =
              (fate.availableBreakthroughDraws || 0) <= 0 && choices.length === 0
                ? '<div class="nyp-fate-silent-hint">◈ 此境天命已尽数纳取，待道友破入下一大境自当再启天机</div>'
                : '';

            tabPanelHtml = `<div class="nyp-fate-card nyp-fate-draw-card">
              <div class="nyp-fate-card-head">
                <span class="nyp-fate-card-title">玄天 · 仙界十六大境破境星轨</span>
                <span class="nyp-fate-jewel-pill is-gold">余 ${fate.availableBreakthroughDraws || 0} 次赐命</span>
              </div>
              <div class="nyp-fate-realm-scroll" role="region" aria-label="十六大境星轨">
                <div class="nyp-fate-realm-rail">${realmNodesHtml}</div>
              </div>
              <div class="nyp-fate-draw-action-bar">
                <div class="nyp-fate-stat-row">
                  <span>当前：<strong>${escapeHtml(fate.realmInfo?.name || '凡人')}</strong>（${escapeHtml(fate.realmInfo?.world || '玄天界')}）</span>
                  <span class="nyp-fate-stat-dot">·</span>
                  <span>下境「${escapeHtml(fate.nextRealmName || '超脱')}」：<strong>+${fate.nextRealmDraws || 0} 次</strong></span>
                  <span class="nyp-fate-stat-dot">·</span>
                  <span>${directRate <= 0 ? '真命：<strong>禁真 0%</strong>' : `真命：<strong>${Math.round(directRate * 100)}%</strong>（三选一 ${triplePctTxt}%）`}</span>
                  <span class="nyp-fate-stat-dot">·</span>
                  <span>${escapeHtml(genderLabel)}余：<strong>${fate.eligibleBreakthroughCount || 0}</strong></span>
                </div>
                <div class="nyp-fate-pool-opts-row">
                  <button type="button" class="nyp-fate-heavy-toggle${fate.includeHeavyEro ? ' is-on' : ''}" data-fate-act="toggle-heavy-ero" aria-pressed="${fate.includeHeavyEro ? 'true' : 'false'}"${busyAction ? ' disabled' : ''} title="默认关闭，开启后按主角性别纳入重口合欢气运池（不影响当前已锁定命牒）">
                    <span class="nyp-fate-toggle-dot" aria-hidden="true"></span>
                    <span>重口合欢池：${fate.includeHeavyEro ? '开' : '关（默认）'}</span>
                  </button>
                  <span class="nyp-fate-reroll-meta">改命符余 <strong>${rerollsLeft}</strong> 次</span>
                </div>
                <div class="nyp-fate-draw-btns">
                  <button type="button" class="nyp-fate-btn is-oct-compact" data-fate-act="draw-single"${busyAction || choices.length > 0 || fate.availableBreakthroughDraws <= 0 ? ' disabled' : ''}>✦ 叩问天命 · 直抽壹次</button>
                  <button type="button" class="nyp-fate-btn is-oct-compact is-alt" data-fate-act="draw-triple"${busyAction || fate.availableBreakthroughDraws <= 0 || choices.length > 0 ? ' disabled' : ''}>${choices.length > 0 ? '◈ 三生命牒待择（见下方）' : '◈ 三生卜筮 · 择一纳命'}</button>
                </div>
              </div>
              ${silentZeroDrawHintHtml}
            </div>${tripleHtml}`;
          } else if (activeTab === 'strengthen') {
            const furnace = fate.furnaceState || {
              pity: 0,
              smallPity: FURNACE_SMALL_PITY,
              bigPity: FURNACE_BIG_PITY,
              smallPityBonus: FURNACE_SMALL_PITY_BONUS,
              guaranteed: false,
              remainToSmallPity: FURNACE_SMALL_PITY,
              remainToBigPity: FURNACE_BIG_PITY,
            };
            const pullPreview = computeFodderPullPreview(Array.from(selectedFodders), furnace);
            const activeTargetObj = regularTargets.find((t) => t.name === selectedTargetName) || null;
            const selectedProtectedFodders = Array.from(selectedFodders).filter(
              (n) => pluginDrivingSet.has(n) || secondedSet.has(n)
            );
            if (!selectedProtectedFodders.length) pendingFodderKey = '';
            const fodderCandidates = regularTargets.filter((t) => t.name !== selectedTargetName);

            const targetListHtml =
              regularTargets.length === 0
                ? '<div class="nyp-fate-empty">主角当前尚无气运词条</div>'
                : regularTargets
                    .map((t) => {
                      const isSel = t.name === selectedTargetName;
                      const sealChar = t.isTrue
                        ? '锁'
                        : t.isHeartSeal
                          ? '鸾'
                          : t.hasCanonicalTruePair
                            ? '命'
                            : '淬';
                      const sealTone = t.isTrue
                        ? 'is-muted'
                        : t.isHeartSeal
                          ? 'is-crimson'
                          : t.hasCanonicalTruePair
                            ? 'is-gold'
                            : 'is-violet';
                      const badgeTxt = t.isTrue
                        ? '真·满境'
                        : t.isHeartSeal
                          ? '心印隔离'
                          : t.hasCanonicalTruePair
                            ? `化真 ${t.level}/3`
                            : `精炼 +${t.level}/${t.maxLevel}`;
                      const pillTone = t.isHeartSeal
                        ? 'is-crimson'
                        : t.hasCanonicalTruePair
                          ? 'is-gold'
                          : t.isTrue
                            ? 'is-muted'
                            : 'is-violet';
                      const subTxt = t.eligible ? t.nextPreviewLabel : t.lockedReason;
                      return `<button type="button" class="nyp-fate-target-item${isSel ? ' is-selected' : ''}${t.eligible ? '' : ' is-locked'}" data-fate-target="${escapeHtml(t.name)}"${t.eligible ? '' : ' disabled'}>
                        <div class="nyp-fate-target-row">
                          <span class="nyp-fate-seal-sq is-sm ${sealTone}" aria-hidden="true">${sealChar}</span>
                          <div class="nyp-fate-target-main">
                            <div class="nyp-fate-item-top">
                              <span class="nyp-fate-item-name">${escapeHtml(t.name)}</span>
                              <span class="nyp-fate-jewel-pill ${pillTone}">${escapeHtml(badgeTxt)}</span>
                            </div>
                            <div class="nyp-fate-item-sub">${escapeHtml(subTxt)}</div>
                          </div>
                        </div>
                      </button>`;
                    })
                    .join('');

            const fodderListHtml =
              fodderCandidates.length === 0
                ? '<div class="nyp-fate-empty">暂无可作为祭品献祭的其他气运</div>'
                : fodderCandidates
                    .map((f) => {
                      const checked = selectedFodders.has(f.name);
                      const isTrue = isTrueFortuneName(f.name);
                      const isPluginCore = pluginDrivingSet.has(f.name);
                      const isSeconded = Boolean(f.isSeconded) || secondedSet.has(f.name);
                      return `<button type="button" class="nyp-fate-fodder-item${checked ? ' is-selected' : ''}${isPluginCore || isSeconded ? ' is-plugin-locked' : ''}" data-fate-fodder="${escapeHtml(f.name)}">
                        <div class="nyp-fate-fodder-row">
                          <span class="nyp-fate-fodder-left">
                            <span class="nyp-fate-chk${checked ? ' is-checked' : ''}" aria-hidden="true"></span>
                            <span class="nyp-fate-fodder-name">${escapeHtml(f.name)}</span>
                          </span>
                          <span class="nyp-fate-fodder-right">
                            ${isSeconded ? '<span class="nyp-fate-core-lock" title="此气运正在《寸阴灵阙》阵眼借调供能，献祭前将二次确认">🔒借调</span>' : ''}
                            ${isPluginCore ? '<span class="nyp-fate-core-lock" title="此词条驱动魔眼核心视界仪或独立面板，献祭前将二次确认">🔒核心</span>' : ''}
                            <span class="nyp-fate-jewel-pill ${isTrue ? 'is-violet' : 'is-jade'}" title="${isTrue ? '基础成算 +15%，推进 3 抽保底水位' : '基础成算 +5%，推进 1 抽保底水位'}">${isTrue ? '真命 +15%' : '凡命 +5%'}</span>
                          </span>
                        </div>
                      </button>`;
                    })
                    .join('');

            const pathTrackHtml = (() => {
              if (!activeTargetObj) {
                return '<div class="nyp-fate-path-empty">请先择一凡品本命开启淬炼道途</div>';
              }
              const curLv = Math.max(0, Number(activeTargetObj.level || 0));
              if (activeTargetObj.hasCanonicalTruePair) {
                const trueTargetLabel = activeTargetObj.canonicalTrueName
                  ? activeTargetObj.canonicalTrueName
                  : `真·${String(activeTargetObj.baseName || activeTargetObj.name || '').replace(/\+\d+$/, '')}`;
                const steps = ['凡品', '+1', '+2', trueTargetLabel];
                return `<div class="nyp-fate-path-track">${steps
                  .map((lbl, idx) => {
                    const cls =
                      idx === curLv
                        ? 'is-current'
                        : idx < curLv
                          ? 'is-passed'
                          : idx === 3
                            ? 'is-true-goal'
                            : '';
                    return `<span class="nyp-fate-path-node ${cls}" title="${escapeHtml(lbl)}">${escapeHtml(lbl)}</span>${idx < steps.length - 1 ? '<span class="nyp-fate-path-sep" aria-hidden="true">➔</span>' : ''}`;
                  })
                  .join('')}</div>`;
              }
              const maxLv = Math.max(1, Math.min(5, Number(activeTargetObj.maxLevel || 5)));
              const steps = ['凡品'];
              for (let i = 1; i <= maxLv; i += 1) steps.push(`+${i}`);
              return `<div class="nyp-fate-path-track">${steps
                .map((lbl, idx) => {
                  const cls = idx === curLv ? 'is-current' : idx < curLv ? 'is-passed' : '';
                  return `<span class="nyp-fate-path-node ${cls}" title="${escapeHtml(lbl)}">${escapeHtml(lbl)}</span>${idx < steps.length - 1 ? '<span class="nyp-fate-path-sep" aria-hidden="true">➔</span>' : ''}`;
                })
                .join('')}</div>`;
            })();

            const smallPity = furnace.smallPity || FURNACE_SMALL_PITY;
            const bigPity = furnace.bigPity || FURNACE_BIG_PITY;
            const curPity = Math.max(0, Math.min(bigPity - 1, Number(furnace.pity) || 0));
            const inBigPhase = curPity >= smallPity || Boolean(furnace.guaranteed);
            const phaseCap = inBigPhase ? bigPity : smallPity;
            const hasSelection = pullPreview.totalCount > 0;
            const dialPct = hasSelection
              ? Math.max(0, Math.min(100, pullPreview.finalRate))
              : Math.max(0, Math.min(100, Math.round((curPity / phaseCap) * 100)));
            const isSmallTriggered = pullPreview.pityTrigger === 'small';
            const isBigTriggered = pullPreview.pityTrigger === 'big';
            const dialMainTxt = hasSelection ? `${pullPreview.finalRate}%` : `${curPity}/${phaseCap}`;
            const dialSubTxt = isBigTriggered
              ? '大保底·必成'
              : isSmallTriggered
                ? '小保底+50%'
                : hasSelection
                  ? `水位 ${curPity}→${pullPreview.cappedProjectedPity}/${phaseCap}`
                  : inBigPhase
                    ? '太一定命·大保底'
                    : '小保底蓄势';
            const headerPillTxt = inBigPhase
              ? `大保底 ${curPity}/${bigPity}`
              : `小保底 ${curPity}/${smallPity}`;
            const pityDetailTxt = isBigTriggered
              ? `触发 ${bigPity} 抽大保底 · 100% 必成`
              : isSmallTriggered
                ? `基础 ${pullPreview.baseRate}% + 小保底 ${FURNACE_SMALL_PITY_BONUS}% = ${pullPreview.finalRate}%`
                : hasSelection
                  ? `基础 ${pullPreview.baseRate}% · 水位 ${curPity}→${pullPreview.projectedPity}/${phaseCap}`
                  : inBigPhase
                    ? `已入大保底蓄势，距 ${bigPity} 抽必成还差 ${Math.max(0, bigPity - curPity)} 抽`
                    : `距 ${smallPity} 抽小保底（额外 +50%）还差 ${Math.max(0, smallPity - curPity)} 抽`;
            const overflowWarnTxt =
              pullPreview.overflowRate > 0
                ? `⚠ 成算已溢出 +${pullPreview.overflowRate}%（可取消多余祭品免致浪费）`
                : '凡命 +5%(1抽) · 真命 +15%(3抽) · 14抽小保底+50% · 28抽大保底必成';
            const ctaSuffix = isBigTriggered
              ? '（大保底）'
              : isSmallTriggered
                ? '（小保底）'
                : '';

            const pluginConfirmHtml =
              pendingFodderKey && selectedProtectedFodders.length > 0
                ? `<div class="nyp-fate-confirm-box is-danger">
                    <div class="nyp-fate-confirm-title">⚠ 即将献祭核心视界或阵眼借调气运</div>
                    <div class="nyp-fate-item-sub">已选祭品包含受保护词条：<strong>${escapeHtml(selectedProtectedFodders.join('、'))}</strong>。无论本次淬炼成败，上述祭品均会永久焚毁，可能影响视界仪或《寸阴灵阙》阵眼供能。</div>
                    <div class="nyp-fate-confirm-ops">
                      <button type="button" class="nyp-fate-btn is-danger" data-fate-act="confirm-strengthen"${busyAction ? ' disabled' : ''}>确认献祭并启炉</button>
                      <button type="button" class="nyp-fate-btn" data-fate-act="cancel-strengthen">取消献祭</button>
                    </div>
                  </div>`
                : '';

            tabPanelHtml = `<div class="nyp-fate-furnace-layout" data-mobile-pane="${mobileFurnacePane}">
              <div class="nyp-fate-mob-furnace-switch" role="tablist" aria-label="手机端淬命清单切换">
                <button type="button" class="nyp-fate-seg-btn${mobileFurnacePane === 'target' ? ' is-active' : ''}" data-fate-furnace-seg="target" role="tab" aria-selected="${mobileFurnacePane === 'target' ? 'true' : 'false'}">
                  <span class="nyp-fate-seg-title">1. 择本命</span>
                  <span class="nyp-fate-seg-sub">${escapeHtml(activeTargetObj ? activeTargetObj.name : '未择定')}</span>
                </button>
                <button type="button" class="nyp-fate-seg-btn${mobileFurnacePane === 'fodder' ? ' is-active' : ''}" data-fate-furnace-seg="fodder" role="tab" aria-selected="${mobileFurnacePane === 'fodder' ? 'true' : 'false'}">
                  <span class="nyp-fate-seg-title">2. 投祭品</span>
                  <span class="nyp-fate-seg-sub">已选${pullPreview.totalCount}枚 · ${pullPreview.finalRate}%</span>
                </button>
              </div>

              <div class="nyp-fate-card nyp-fate-col-target">
                <div class="nyp-fate-card-head">
                  <span class="nyp-fate-card-title">壹 · 择本命 · 仅凡品池</span>
                  <span class="nyp-fate-jewel-pill is-gold">共 ${regularTargets.length} 项</span>
                </div>
                <div class="nyp-fate-list">${targetListHtml}</div>
              </div>

              <div class="nyp-fate-card nyp-fate-col-core">
                <div class="nyp-fate-card-head is-core-head">
                  <span class="nyp-fate-card-title">乾坤祭炼枢 · 14/28保底</span>
                  <span class="nyp-fate-jewel-pill ${inBigPhase || isBigTriggered ? 'is-gold' : isSmallTriggered ? 'is-gold' : 'is-jade'}">${escapeHtml(headerPillTxt)}</span>
                </div>
                <div class="nyp-fate-core-top">
                  <div class="nyp-fate-bagua-dial${inBigPhase || isBigTriggered ? ' is-guaranteed' : isSmallTriggered ? ' is-boiling' : ''}" role="img" aria-label="祭炼成算 ${dialMainTxt} ${dialSubTxt}">
                    <svg class="nyp-fate-bagua-svg" viewBox="0 0 120 120" aria-hidden="true">
                      <circle class="nyp-fate-bagua-track" cx="60" cy="60" r="35" pathLength="100" />
                      <circle class="nyp-fate-bagua-arc" cx="60" cy="60" r="35" pathLength="100" stroke-dasharray="${dialPct} 100" />
                    </svg>
                    <div class="nyp-fate-bagua-readout">
                      <span class="nyp-fate-bagua-pct">${escapeHtml(dialMainTxt)}</span>
                      <span class="nyp-fate-bagua-lbl">${escapeHtml(dialSubTxt)}</span>
                    </div>
                  </div>
                  <div class="nyp-fate-core-meta">
                    ${pathTrackHtml}
                    <div class="nyp-fate-preview-box">
                      <div class="nyp-fate-preview-line">蜕变：<strong>${escapeHtml(activeTargetObj?.nextPreviewLabel || '择取凡品本命查看')}</strong></div>
                      <div class="nyp-fate-preview-sub">已选 <strong>${pullPreview.totalCount}</strong> 枚（凡×${pullPreview.normalCount} · 真×${pullPreview.trueCount}，+${pullPreview.totalPulls}抽） · <strong>${escapeHtml(pityDetailTxt)}</strong></div>
                      <div class="nyp-fate-preview-hint">${escapeHtml(overflowWarnTxt)}</div>
                    </div>
                  </div>
                </div>
                <div class="nyp-fate-core-cta-wrap">
                  <button type="button" class="nyp-fate-btn is-oct-wide" data-fate-act="run-strengthen"${busyAction || pendingFodderKey || !selectedTargetName || pullPreview.totalCount === 0 ? ' disabled' : ''}>✦ 启炉淬命 · ${pullPreview.finalRate}%${escapeHtml(ctaSuffix)}</button>
                </div>
              </div>

              <div class="nyp-fate-card nyp-fate-col-fodder">
                <div class="nyp-fate-card-head">
                  <span class="nyp-fate-card-title">贰 · 投祭品 · 成败皆焚</span>
                  <span class="nyp-fate-jewel-pill is-jade">凡+5%(1抽) · 真+15%(3抽)</span>
                </div>
                <div class="nyp-fate-list">${fodderListHtml}</div>
              </div>
            </div>${pluginConfirmHtml}`;
          } else {
            // Heart-Seal Tab (红鸾心印)
            const activeSealRealmIdx = activeSeal ? parseMajorRealmInfo(activeSeal.realm).index : -1;
            const sealScaleHtml = `<div class="nyp-fate-seal-scale" role="region" aria-label="道侣境界心印成算尺">
              <span class="nyp-fate-seal-scale-hd">道侣境界成算尺</span>
              <div class="nyp-fate-seal-scale-steps">${SEAL_SCALE_STEPS.map((st) => {
                const isHit =
                  activeSealRealmIdx >= 0 &&
                  activeSealRealmIdx >= st.minIdx &&
                  activeSealRealmIdx <= st.maxIdx;
                return `<span class="nyp-fate-scale-step${isHit ? ' is-active' : ''}">${escapeHtml(st.label)}</span>`;
              }).join('<span class="nyp-fate-scale-dot" aria-hidden="true">·</span>')}</div>
            </div>`;

            const sealListHtml =
              pendingSeals.length === 0
                ? '<div class="nyp-fate-empty">当前暂无待启封的道侣红鸾心印（新结道侣契约后自动识别，或可在下方立契补录旧档道侣）。</div>'
                : pendingSeals
                    .map((s) => {
                      const isSel = s.id === selectedSealId;
                      return `<button type="button" class="nyp-fate-seal-plaque${isSel ? ' is-selected' : ''}" data-fate-seal-id="${escapeHtml(s.id)}">
                        <span class="nyp-fate-seal-sq is-md is-crimson" aria-hidden="true">鸾</span>
                        <div class="nyp-fate-seal-plaque-main">
                          <div class="nyp-fate-item-top">
                            <span class="nyp-fate-item-name">${escapeHtml(s.charName)} · 第 ${s.orderIndex} 枚红鸾心印</span>
                            <span class="nyp-fate-jewel-pill is-crimson">${escapeHtml(s.realm || '凡人')} · 成算 ${s.successRate}%</span>
                          </div>
                          <div class="nyp-fate-item-sub">${s.orderIndex === 1 ? '首次同心印：仅开放道侣专属隔离池抽取' : '第 2+ 枚同心印：专池抽新命 / 免祭强化旧命互斥二选一'}</div>
                        </div>
                      </button>`;
                    })
                    .join('');

            const activeSealOpHtml = activeSeal
              ? (() => {
                  const allowStrengthen = activeSeal.orderIndex >= 2 && eligibleSealTargets.length > 0;
                  const strengthenPickHtml =
                    selectedSealAction === 'strengthen' && allowStrengthen
                      ? `<div class="nyp-fate-list is-compact-list">
                          ${eligibleSealTargets
                            .map((t) => {
                              const isSel = t.name === selectedSealTarget;
                              return `<button type="button" class="nyp-fate-target-item${isSel ? ' is-selected' : ''}" data-fate-seal-target="${escapeHtml(t.name)}">
                                <div class="nyp-fate-target-row">
                                  <span class="nyp-fate-seal-sq is-sm is-crimson" aria-hidden="true">鸾</span>
                                  <div class="nyp-fate-target-main">
                                    <div class="nyp-fate-item-top">
                                      <span class="nyp-fate-item-name">${escapeHtml(t.name)}</span>
                                      <span class="nyp-fate-jewel-pill is-crimson">精炼 +${t.level}/${t.maxLevel}</span>
                                    </div>
                                    <div class="nyp-fate-item-sub">${escapeHtml(t.nextPreviewLabel)}</div>
                                  </div>
                                </div>
                              </button>`;
                            })
                            .join('')}
                        </div>`
                      : '';
                  return `<div class="nyp-fate-card nyp-fate-seal-op-card">
                    <div class="nyp-fate-card-head">
                      <span class="nyp-fate-card-title">启封「${escapeHtml(activeSeal.charName)}」第 ${activeSeal.orderIndex} 枚红鸾心印</span>
                      <span class="nyp-fate-jewel-pill is-crimson">成算 ${activeSeal.successRate}%</span>
                    </div>
                    <div class="nyp-fate-mutex-grid">
                      <button type="button" class="nyp-fate-mutex-opt${selectedSealAction === 'draw' ? ' is-selected' : ''}" data-fate-seal-action="draw">
                        <div class="nyp-fate-item-top">
                          <span>✦ 专池抽取新命</span>
                          <span class="nyp-fate-jewel-pill is-crimson">池余 ${fate.eligibleHeartSealCount || 0}</span>
                        </div>
                        <div class="nyp-fate-item-sub">仅从道侣心印物理隔离池抽取（含好感度显示、弱点识破、透视神眼等）。</div>
                      </button>
                      <button type="button" class="nyp-fate-mutex-opt${selectedSealAction === 'strengthen' ? ' is-selected' : ''}" data-fate-seal-action="strengthen"${allowStrengthen ? '' : ' disabled'}>
                        <div class="nyp-fate-item-top">
                          <span>◈ 免祭强化旧命</span>
                          <span class="nyp-fate-jewel-pill is-violet">互斥</span>
                        </div>
                        <div class="nyp-fate-item-sub">${activeSeal.orderIndex <= 1 ? '首次心印仅限专池抽取，第 2 枚起解锁免祭强化。' : eligibleSealTargets.length === 0 ? '当前尚未拥有可强化的特殊道侣池气运。' : '与抽取互斥，成算同此心印境界概率，无需献祭其他气运。'}</div>
                      </button>
                    </div>
                    ${strengthenPickHtml}
                    <div class="nyp-fate-seal-cta-wrap">
                      <button type="button" class="nyp-fate-btn is-rose-main" data-fate-act="run-heart-seal"${busyAction || (selectedSealAction === 'strengthen' && !selectedSealTarget) ? ' disabled' : ''}>♡ 启封同心印 · ${selectedSealAction === 'strengthen' ? `免祭强化「${escapeHtml(selectedSealTarget)}」` : '专池抽取新命'} (${activeSeal.successRate}%)</button>
                    </div>
                  </div>`;
                })()
              : '';

            const manualRowsHtml =
              manualCandidates.length > 0
                ? `<div class="nyp-fate-claim-chips">${manualCandidates
                    .map(
                      (c) =>
                        `<button type="button" class="nyp-fate-claim-chip" data-fate-act="claim-candidate" data-claim-name="${escapeHtml(c.charName)}" data-claim-realm="${escapeHtml(c.realm || '凡人')}">+ 补录「${escapeHtml(c.charName)}」(${escapeHtml(c.realm || '凡人')})</button>`
                    )
                    .join('')}</div>`
                : '';

            const realmOptionsHtml = CANONICAL_MAJOR_REALMS.map(
              (r) => `<option value="${escapeHtml(r.name)}">${escapeHtml(r.name)}（${escapeHtml(r.world)}）</option>`
            ).join('');

            tabPanelHtml = `${sealScaleHtml}
            <div class="nyp-fate-card">
              <div class="nyp-fate-card-head">
                <span class="nyp-fate-card-title">待启封红鸾合卺牒（已结 ${fate.totalSealsCount || 0} · 已启 ${fate.usedSealsCount || 0}）</span>
                <span class="nyp-fate-jewel-pill is-crimson">物理隔离池</span>
              </div>
              <div class="nyp-fate-list is-compact-list">${sealListHtml}</div>
            </div>
            ${activeSealOpHtml}
            <div class="nyp-fate-card nyp-fate-claim-card">
              <div class="nyp-fate-card-head">
                <span class="nyp-fate-card-title">旧档道侣补录 · 终身唯一</span>
              </div>
              ${manualRowsHtml}
              <div class="nyp-fate-input-row">
                <input type="text" class="nyp-fate-inp" data-fate-claim-inp placeholder="道侣道号/姓名…" aria-label="道侣道号或姓名" />
                <select class="nyp-fate-sel" data-fate-claim-realm aria-label="道侣当前大境界">${realmOptionsHtml}</select>
                <button type="button" class="nyp-fate-btn is-oct-compact is-claim-btn" data-fate-act="claim-manual">立契补录</button>
              </div>
            </div>`;
          }

          bodyEl.innerHTML = `<div class="nyp-fate-modal-wrap">
            <div class="nyp-fate-stele-panel" role="group" aria-label="天道三阶法碑 · 难度择定">
              <div class="nyp-fate-stele-grid">${stelesHtml}</div>
              <div class="nyp-fate-stele-mob-rule">${escapeHtml(curDiffMeta.shortRule)} · 单向升阶不可逆</div>
            </div>
            ${diffConfirmHtml}
            ${bannerHtml}
            <div class="nyp-fate-tabs" role="tablist" aria-label="天命造化台功能页签">
              <button type="button" class="nyp-fate-tab${activeTab === 'draw' ? ' is-active' : ''}" data-fate-tab="draw" role="tab" aria-selected="${activeTab === 'draw' ? 'true' : 'false'}">
                <span class="nyp-fate-tab-top"><span class="nyp-fate-tab-num">壹 · </span><span class="nyp-fate-tab-main">破境问道</span></span>
                <span class="nyp-fate-tab-count"><span class="nyp-fate-tab-paren">(</span>余 ${fate.availableBreakthroughDraws || 0} 次<span class="nyp-fate-tab-paren">)</span></span>
              </button>
              <button type="button" class="nyp-fate-tab${activeTab === 'strengthen' ? ' is-active' : ''}" data-fate-tab="strengthen" role="tab" aria-selected="${activeTab === 'strengthen' ? 'true' : 'false'}">
                <span class="nyp-fate-tab-top"><span class="nyp-fate-tab-num">贰 · </span><span class="nyp-fate-tab-main">乾坤淬命</span></span>
                <span class="nyp-fate-tab-count is-mob-only">双轨祭炼</span>
              </button>
              <button type="button" class="nyp-fate-tab${activeTab === 'heart-seal' ? ' is-active' : ''}" data-fate-tab="heart-seal" role="tab" aria-selected="${activeTab === 'heart-seal' ? 'true' : 'false'}">
                <span class="nyp-fate-tab-top"><span class="nyp-fate-tab-num">叁 · </span><span class="nyp-fate-tab-main">红鸾心印</span></span>
                <span class="nyp-fate-tab-count"><span class="nyp-fate-tab-paren">(</span>待启 ${pendingSeals.length}<span class="nyp-fate-tab-paren">)</span></span>
              </button>
            </div>
            ${tabPanelHtml}
          </div>`;

          const restoreScrollPositions = () => {
            if (resetScroll) {
              bodyEl.scrollTop = 0;
              return;
            }
            const nextTargetList = bodyEl.querySelector('.nyp-fate-col-target .nyp-fate-list');
            const nextFodderList = bodyEl.querySelector('.nyp-fate-col-fodder .nyp-fate-list');
            if (nextTargetList && prevTargetListScrollTop > 0) {
              nextTargetList.scrollTop = prevTargetListScrollTop;
            }
            if (nextFodderList && prevFodderListScrollTop > 0) {
              nextFodderList.scrollTop = prevFodderListScrollTop;
            }
            if (!nextTargetList && !nextFodderList && prevListScrollTops.length > 0) {
              const lists = bodyEl.querySelectorAll('.nyp-fate-list');
              lists.forEach((el, idx) => {
                if (prevListScrollTops[idx] > 0) el.scrollTop = prevListScrollTops[idx];
              });
            }
            if (prevBodyScrollTop > 0) {
              bodyEl.scrollTop = prevBodyScrollTop;
            }
          };
          restoreScrollPositions();
          if (!resetScroll && typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(restoreScrollPositions);
          }

          // Auto-center current major realm inside internal scroll container smoothly (never scrollIntoView!)
          if (activeTab === 'draw') {
            const centerRealmRail = () => {
              const scrollEl = bodyEl.querySelector('.nyp-fate-realm-scroll');
              const curNode = scrollEl?.querySelector?.('.nyp-fate-realm-node.is-current');
              if (!scrollEl || !curNode) return;
              const targetLeft = Math.max(
                0,
                curNode.offsetLeft - Math.max(0, (scrollEl.clientWidth - curNode.offsetWidth) / 2)
              );
              if (typeof scrollEl.scrollTo === 'function') {
                scrollEl.scrollTo({ left: targetLeft, behavior: 'smooth' });
              } else {
                scrollEl.scrollLeft = targetLeft;
              }
            };
            if (typeof requestAnimationFrame === 'function') {
              requestAnimationFrame(centerRealmRail);
            } else {
              centerRealmRail();
            }
          }
        };

        renderContent();

        // Keyboard accessibility for non-button role="button" difficulty steles
        bodyEl.addEventListener('keydown', (ev) => {
          if (ev.key !== 'Enter' && ev.key !== ' ') return;
          const steleEl = ev.target?.closest?.('[role="button"][data-fate-diff]');
          if (!steleEl || steleEl.getAttribute('aria-disabled') === 'true') return;
          ev.preventDefault();
          steleEl.click();
        });

        bodyEl.addEventListener('click', async (ev) => {
          const targetEl = ev.target?.closest?.('button, [data-fate-diff]');
          if (!targetEl || targetEl.disabled || targetEl.getAttribute('aria-disabled') === 'true') return;
          ev.stopPropagation();

          const tabAttr = targetEl.getAttribute('data-fate-tab');
          if (tabAttr) {
            activeTab = tabAttr;
            pendingFodderKey = '';
            renderContent({ resetScroll: true });
            return;
          }

          const furnaceSegAttr = targetEl.getAttribute('data-fate-furnace-seg');
          if (furnaceSegAttr === 'target' || furnaceSegAttr === 'fodder') {
            mobileFurnacePane = furnaceSegAttr;
            renderContent();
            return;
          }

          const diffAttr = targetEl.getAttribute('data-fate-diff');
          if (diffAttr) {
            const curFate = readLatestFateState();
            if (curFate && canUpgradeDifficulty(curFate.difficulty, diffAttr)) {
              pendingDiffUpgrade = diffAttr;
              renderContent();
            }
            return;
          }

          const targetFortuneAttr = targetEl.getAttribute('data-fate-target');
          if (targetFortuneAttr) {
            selectedTargetName = targetFortuneAttr;
            selectedFodders.delete(targetFortuneAttr);
            pendingFodderKey = '';
            renderContent();
            return;
          }

          const fodderAttr = targetEl.getAttribute('data-fate-fodder');
          if (fodderAttr) {
            if (selectedFodders.has(fodderAttr)) selectedFodders.delete(fodderAttr);
            else selectedFodders.add(fodderAttr);
            pendingFodderKey = '';
            renderContent();
            return;
          }

          const sealIdAttr = targetEl.getAttribute('data-fate-seal-id');
          if (sealIdAttr) {
            selectedSealId = sealIdAttr;
            renderContent();
            return;
          }

          const sealActionAttr = targetEl.getAttribute('data-fate-seal-action');
          if (sealActionAttr === 'draw' || sealActionAttr === 'strengthen') {
            selectedSealAction = sealActionAttr;
            renderContent();
            return;
          }

          const sealTargetAttr = targetEl.getAttribute('data-fate-seal-target');
          if (sealTargetAttr) {
            selectedSealTarget = sealTargetAttr;
            renderContent();
            return;
          }

          const act = targetEl.getAttribute('data-fate-act');
          if (!act || busyAction) return;

          if (act === 'cancel-diff') {
            pendingDiffUpgrade = '';
            renderContent();
            return;
          }
          if (act === 'confirm-diff') {
            const nextTier = targetEl.getAttribute('data-diff-target') || pendingDiffUpgrade;
            pendingDiffUpgrade = '';
            const res = hostAdapter.upgradeDifficulty?.(nextTier);
            resultBanner = res?.ok
              ? { tone: 'ok', text: `天道难度已单向升阶至「${res.difficulty}」，主对话规则与真气运出率已同步生效。` }
              : { tone: 'error', text: res?.reason || '调整难度失败' };
            await refresh(true, { bypassFocusGuard: true, preserveFateModal: true });
            renderContent();
            return;
          }
          if (act === 'toggle-heavy-ero') {
            const curFate = readLatestFateState();
            const nextVal = !Boolean(curFate?.includeHeavyEro);
            const res = hostAdapter.setHeavyEroEnabled?.(nextVal);
            resultBanner = res?.ok
              ? {
                  tone: 'ok',
                  text: nextVal
                    ? '已开启重口合欢池（已按主角性别净化，后续卜筮与直抽生效）。'
                    : '已关闭重口合欢池（后续卜筮与直抽不再出现重口合欢词条）。',
                }
              : { tone: 'error', text: res?.reason || '切换重口合欢池失败' };
            renderContent();
            return;
          }
          if (act === 'draw-triple' || act === 'reroll-triple') {
            const forceReroll = act === 'reroll-triple';
            const res = hostAdapter.generateBreakthroughTriple?.({ forceReroll });
            resultBanner = res?.ok
              ? {
                  tone: 'ok',
                  text: res.rerolled
                    ? `↻ 逆天改命已成，三生命牒已重演（余 ${res.fateState?.availableRerolls ?? 0} 次改命）。`
                    : res.reusedPending
                      ? '当前三生命牒已锁定，请择一纳命或点击「逆天改命」重演。'
                      : '天机已化三象，请任选其一纳为本命（确认后消耗 1 次破境抽取）。',
                }
              : { tone: 'error', text: res?.reason || '生成三生卜筮失败' };
            renderContent();
            return;
          }
          if (act === 'draw-single' || act === 'pick-triple') {
            busyAction = true;
            renderContent();
            try {
              const chosenName = act === 'pick-triple' ? targetEl.getAttribute('data-choice-name') || '' : '';
              const res = await hostAdapter.executeBreakthroughDraw?.({ chosenName });
              resultBanner = res?.ok
                ? { tone: 'ok', text: `✦ 破境造化已成：获得「${res.drawnFortune?.name || ''}」！` }
                : { tone: 'error', text: res?.reason || '破境抽取失败' };
              await refresh(true, { bypassFocusGuard: true, preserveFateModal: true });
            } catch (err) {
              console.warn('[hudRenderer] breakthrough draw failed:', err);
              resultBanner = { tone: 'error', text: err?.message || '破境抽取异常' };
            } finally {
              busyAction = false;
              renderContent();
            }
            return;
          }
          if (act === 'cancel-strengthen') {
            pendingFodderKey = '';
            renderContent();
            return;
          }
          if (act === 'run-strengthen' || act === 'confirm-strengthen') {
            const curFate = readLatestFateState();
            const protectedSet = new Set([
              ...(curFate?.pluginDrivingFortunes || []),
              ...(curFate?.secondedFortunes || []),
            ]);
            const fodderArr = Array.from(selectedFodders);
            const protectedNames = fodderArr.filter((name) => protectedSet.has(name));
            const confirmationKey = JSON.stringify([curFate?.chatId, selectedTargetName, fodderArr, protectedNames]);
            if (act === 'confirm-strengthen' && pendingFodderKey !== confirmationKey) {
              pendingFodderKey = '';
              renderContent();
              return;
            }
            if (act === 'run-strengthen' && protectedNames.length) {
              pendingFodderKey = confirmationKey;
              renderContent();
              return;
            }
            pendingFodderKey = '';
            busyAction = true;
            renderContent();
            try {
              const res = await hostAdapter.executeRegularStrengthen?.({
                targetName: selectedTargetName,
                fodderNames: fodderArr,
                confirmedProtectedFodders: act === 'confirm-strengthen' ? protectedNames : [],
              });
              selectedFodders.clear();
              resultBanner = res?.ok
                ? { tone: res.succeeded ? 'ok' : 'warn', text: res.summary || '祭炼结算完成' }
                : { tone: 'error', text: res?.reason || '气运祭炼失败' };
              await refresh(true, { bypassFocusGuard: true, preserveFateModal: true });
            } catch (err) {
              console.warn('[hudRenderer] regular strengthen failed:', err);
              resultBanner = { tone: 'error', text: err?.message || '气运祭炼异常' };
            } finally {
              busyAction = false;
              renderContent();
            }
            return;
          }
          if (act === 'run-heart-seal') {
            busyAction = true;
            renderContent();
            try {
              const res = await hostAdapter.executeHeartSealAction?.({
                sealId: selectedSealId,
                action: selectedSealAction,
                targetName: selectedSealAction === 'strengthen' ? selectedSealTarget : '',
              });
              resultBanner = res?.ok
                ? { tone: res.succeeded ? 'ok' : 'warn', text: res.summary || '红鸾心印启封完成' }
                : { tone: 'error', text: res?.reason || '红鸾心印启封失败' };
              await refresh(true, { bypassFocusGuard: true, preserveFateModal: true });
            } catch (err) {
              console.warn('[hudRenderer] heart seal execution failed:', err);
              resultBanner = { tone: 'error', text: err?.message || '红鸾心印启封异常' };
            } finally {
              busyAction = false;
              renderContent();
            }
            return;
          }
          if (act === 'claim-candidate' || act === 'claim-manual') {
            const cName =
              act === 'claim-candidate'
                ? targetEl.getAttribute('data-claim-name') || ''
                : String(bodyEl.querySelector('[data-fate-claim-inp]')?.value || '').trim();
            const cRealm =
              act === 'claim-candidate'
                ? targetEl.getAttribute('data-claim-realm') || '凡人'
                : String(bodyEl.querySelector('[data-fate-claim-realm]')?.value || '凡人');
            const res = hostAdapter.manualClaimCompanionSeal?.(cName, cRealm);
            resultBanner = res?.ok
              ? {
                  tone: 'ok',
                  text: `已补录「${res.seal?.charName || cName}」第 ${res.seal?.orderIndex || 1} 枚红鸾心印（成算 ${res.seal?.successRate || 15}%）。`,
                }
              : { tone: 'error', text: res?.reason || '补录心印失败' };
            await refresh(true, { bypassFocusGuard: true, preserveFateModal: true });
            renderContent();
          }
        });
      },
    });
  }

  function disposeWidget(entry) {
    runCleanup('组件清理回调失败', () => entry.cleanup?.());
    runCleanup('组件卸载失败', () => entry.widget?.unmount?.(entry.rootEl, entry.ctx));
  }

  function unmountAllL2Widgets() {
    for (const entry of mountedUserWidgets.values()) {
      disposeWidget(entry);
    }
    mountedUserWidgets.clear();
    for (const entry of mountedCharWidgets.values()) {
      disposeWidget(entry);
    }
    mountedCharWidgets.clear();
  }

  function renderWidgetBadgeHtml(badgeVal) {
    if (badgeVal === null || badgeVal === undefined || badgeVal === false || badgeVal === '') return '';
    if (badgeVal === true) {
      return '<span class="nyp-l2-badge-dot" aria-hidden="true"></span>';
    }
    const str = String(badgeVal).trim();
    if (!str || str === '0') return '';
    return `<span class="nyp-l2-badge-count">${escapeHtml(str.slice(0, 6))}</span>`;
  }

  function navigateToPeer(opts = {}) {
    closeSubModal({ all: true });
    if (!isDrawerOpen) openFloatingDrawer(true);
    const wrap = shadowRoot?.querySelector?.('.nyp-wrap');
    if (!wrap) return;
    const targetSide = opts?.side === 'user' ? 'user' : 'char';
    const rawWidgetId = String(opts?.widgetId || '').trim();
    const targetWidgetId = extractExternalWidgetIdFromVisionTab(rawWidgetId) || rawWidgetId;
    if (targetSide === 'user') {
      wrap.__nypOpenRightUser?.({ preserveScroll: false });
      wrap.__nypActivateUserL2Tab?.(targetWidgetId || 'qiyun');
      return;
    }
    const targetCharName = String(opts?.charName || '').trim();
    const visionModule = targetWidgetId ? `widget:${targetWidgetId}` : '';
    wrap.__nypActivateCharByName?.(targetCharName, visionModule, { preserveScroll: false });
  }

  function getCurrentOutputMode(snapOverride = null) {
    if (typeof hostAdapter.getOutputMode === 'function') {
      try {
        return hostAdapter.getOutputMode() === 'extra-api' ? 'extra-api' : 'main-chat';
      } catch {
        // fallback below
      }
    }
    const snap = snapOverride || hostAdapter.getSnapshot() || {};
    return normalizeExtraApiConfig(snap.settings?.extraApi).enabled ? 'extra-api' : 'main-chat';
  }

  function buildWidgetHostDeps() {
    const getLiveSnap = () => hostAdapter.getSnapshot() || {};
    return {
      getOutputMode: () => getCurrentOutputMode(),
      getStatData: () => getLiveSnap().statData || {},
      mutateStatData: async (fn) => {
        if (typeof hostAdapter.mutateStatDataSafeViaMvu === 'function') {
          const res = await hostAdapter.mutateStatDataSafeViaMvu(fn);
          if (res?.ok) {
            void refresh(true);
          }
          return res;
        }
        return { ok: false, reason: '当前宿主未挂载 stat_data 写回接口' };
      },
      grantRewards: async (batchSpec, opts = {}) => {
        if (typeof hostAdapter.grantRewards === 'function') {
          const res = await hostAdapter.grantRewards(batchSpec, opts);
          if (res?.ok && !res?.noop) {
            void refresh(true);
          }
          return res;
        }
        return { ok: false, reason: '当前宿主未挂载批量奖励发放接口' };
      },
      grantFortune: async (fortuneInput, opts = {}) => {
        if (typeof hostAdapter.grantFortune === 'function') {
          const res = await hostAdapter.grantFortune(fortuneInput, opts);
          if (res?.ok && !res?.noop) {
            void refresh(true);
          }
          return res;
        }
        return { ok: false, reason: '当前宿主未挂载气运发放接口' };
      },
      grantItem: async (itemInput, opts = {}) => {
        if (typeof hostAdapter.grantItem === 'function') {
          const res = await hostAdapter.grantItem(itemInput, opts);
          if (res?.ok && !res?.noop) {
            void refresh(true);
          }
          return res;
        }
        return { ok: false, reason: '当前宿主未挂载物品发放接口' };
      },
      getWidgetState: (widgetId) =>
        typeof hostAdapter.getL2WidgetState === 'function' ? hostAdapter.getL2WidgetState(widgetId) : {},
      setWidgetState: (widgetId, patchOrFn) =>
        typeof hostAdapter.setL2WidgetState === 'function'
          ? hostAdapter.setL2WidgetState(widgetId, patchOrFn)
          : {},
      getUiSettings: (widgetId) =>
        typeof hostAdapter.getL2WidgetUiSettings === 'function'
          ? hostAdapter.getL2WidgetUiSettings(widgetId)
          : {},
      setUiSettings: (widgetId, patch) =>
        typeof hostAdapter.setL2WidgetUiSettings === 'function'
          ? hostAdapter.setL2WidgetUiSettings(widgetId, patch)
          : {},
      triggerImmediateAction: async (widgetId, record) => {
        if (typeof hostAdapter.triggerImmediateL2Action === 'function') {
          return await hostAdapter.triggerImmediateL2Action(widgetId, record);
        }
        return { ok: false, reason: '当前宿主未挂载即时触发通道' };
      },
      abortExtraApiRequest: (reason) => hostAdapter.abortExtraApiRequest?.(reason),
      openSubModal,
      closeSubModal,
      navigateToPeer,
      isMobile: getDeviceMode() === 'mobile',
      resolvePortrait: (name, opts = {}) => {
        const snap = getLiveSnap();
        const pm = getPortraitManagerSafe(snap.portraits);
        const heroName = String(safeVal(snap.statData?.主角?.姓名) || '道友').trim();
        const heroGender = String(safeVal(snap.statData?.主角?.性别) || '').trim();
        return pm.resolvePortraitForTarget(
          { name: name || heroName, ...(opts || {}) },
          { heroName, heroGender }
        );
      },
      evictDeadPortrait: (failedUrl, name, lingxiForm = '') => {
        const snap = getLiveSnap();
        const pm = getPortraitManagerSafe(snap.portraits);
        const heroName = String(safeVal(snap.statData?.主角?.姓名) || '道友').trim();
        const heroGender = String(safeVal(snap.statData?.主角?.性别) || '').trim();
        return pm.evictDeadLocalBlobAndHeal(
          failedUrl,
          { name: name || heroName, isUser: false, lingxiForm: lingxiForm || undefined },
          { heroName, heroGender }
        );
      },
      openPortraitLightbox: (req = {}) => {
        const snap = getLiveSnap();
        const pm = getPortraitManagerSafe(snap.portraits);
        const heroName = String(safeVal(snap.statData?.主角?.姓名) || '道友').trim();
        const heroGender = String(safeVal(snap.statData?.主角?.性别) || '').trim();
        const targetName = String(req?.charName || '灵汐').trim() || '灵汐';
        const lingxiForm = String(req?.lingxiForm || '').trim();
        const resolved = pm.resolvePortraitForTarget(
          { name: targetName, isUser: Boolean(req?.isUser), lingxiForm: lingxiForm || undefined },
          { heroName, heroGender }
        );
        openLightbox({
          charName: targetName,
          isUser: Boolean(req?.isUser),
          lingxiForm,
          url: resolved.url,
          fallbackUrl: resolved.fallbackUrl,
          sourceLabel: resolved.sourceLabel || '立绘预览',
          title: req?.title || targetName,
          sub: req?.sub || (targetName === '灵汐' ? '浮生命晷 · 本命器灵三态立绘' : ''),
          lore: req?.lore || '',
        });
      },
      getFateState: () => {
        const snap = getLiveSnap();
        return snap.fateState || hostAdapter.getFateState?.() || null;
      },
      openFateWorkbench: (tabKey = 'draw') => {
        openFateProgressionModal(tabKey || 'draw');
      },
      notify: (level, msg) => {
        if (typeof hostAdapter.notifyHost === 'function') {
          hostAdapter.notifyHost(level, msg);
        } else {
          console.info(`[DaoyuanL2Widget][${level}] ${msg}`);
        }
      },
      onWidgetStateChanged: (changedWidgetId) => {
        refreshMountedL2WidgetsOnStateChange(changedWidgetId);
      },
    };
  }

  function resolveLiveLingxiHudMeta(statDataOverride = null) {
    const widget = getL2Widget('tianming-zaohua-tai');
    if (!widget || widget.enabled === false || typeof widget.getLingxiMeta !== 'function') {
      return null;
    }
    try {
      const deps = buildWidgetHostDeps();
      const baseDeps = statDataOverride
        ? { ...deps, getStatData: () => statDataOverride }
        : deps;
      return widget.getLingxiMeta(createHeadlessL2WidgetBridge(widget, baseDeps));
    } catch (err) {
      console.warn('[DaoyuanMysticEye][hudRenderer] resolveLiveLingxiHudMeta failed:', err);
      return null;
    }
  }

  function resolveCharRecordForWidgetCtx(statData, charName) {
    const clean = String(charName || '').trim();
    if (!clean) return { charData: null, charItem: null, isSpiritPet: false };
    const cached = lastCollectedCharsByName.get(clean) || null;
    if (cached) {
      return {
        charData: cached.rawObj ?? null,
        charItem: cached,
        isSpiritPet: Boolean(cached.isSpiritPet),
      };
    }
    const sd = statData || {};
    if (sd.道侣 && Object.prototype.hasOwnProperty.call(sd.道侣, clean)) {
      return { charData: safeVal(sd.道侣[clean]) || sd.道侣[clean], charItem: null, isSpiritPet: false };
    }
    if (sd.灵宠 && Object.prototype.hasOwnProperty.call(sd.灵宠, clean)) {
      return { charData: safeVal(sd.灵宠[clean]) || sd.灵宠[clean], charItem: null, isSpiritPet: true };
    }
    if (sd.人物 && Object.prototype.hasOwnProperty.call(sd.人物, clean)) {
      return { charData: safeVal(sd.人物[clean]) || sd.人物[clean], charItem: null, isSpiritPet: false };
    }
    return { charData: null, charItem: null, isSpiritPet: false };
  }

  function buildWidgetCtx(side, targetCharName = '', containerEl = null, extraCtx = {}) {
    const snap = hostAdapter.getSnapshot() || {};
    const cleanCharName = side === 'char' ? String(targetCharName || '').trim() : '';
    const resolvedChar =
      side === 'char'
        ? resolveCharRecordForWidgetCtx(snap.statData || {}, cleanCharName)
        : { charData: null, charItem: null, isSpiritPet: false };
    return {
      side,
      charName: cleanCharName,
      targetCharName: cleanCharName,
      charData: resolvedChar.charData,
      charItem: resolvedChar.charItem,
      isSpiritPet: resolvedChar.isSpiritPet,
      charActivated: Boolean(extraCtx?.charActivated),
      isMobileMode: getDeviceMode() === 'mobile',
      theme: snap.settings?.theme || 'pine-gold',
      outputMode: getCurrentOutputMode(snap),
      hasActiveInput: detectWidgetActiveInput(shadowRoot, containerEl),
    };
  }

  function mountOrUpdateUserWidget(widgetId, updateOpts = {}) {
    if (!shadowRoot || !widgetId || widgetId === 'qiyun') return;
    const widget = getL2Widget(widgetId);
    if (!widget) return;
    const slotEl = shadowRoot.querySelector(
      `.nyp-user-l2-widget-slot[data-user-widget-slot="${cssAttrEscape(widgetId)}"]`
    );
    if (!slotEl) return;

    ensureWidgetCssInShadowRoot(shadowRoot, widget);
    const bridge = createL2WidgetBridge(widget, {
      ...buildWidgetHostDeps(),
      side: 'user',
      targetCharName: '',
    });
    const ctx = buildWidgetCtx('user', '', slotEl);
    const existing = mountedUserWidgets.get(widgetId);
    const reason = updateOpts?.reason === 'passive' ? 'passive' : 'active';

    if (existing && existing.rootEl === slotEl) {
      existing.ctx = ctx;
      if (reason === 'passive' && ctx.hasActiveInput) {
        deferredPassiveUserWidgetIds.add(widgetId);
        return;
      }
      if (typeof widget.update === 'function') {
        try {
          widget.update(slotEl, bridge, ctx);
        } catch (err) {
          slotEl.innerHTML = `<div class="nyp-widget-err-card">组件「${escapeHtml(widget.title)}」更新失败：${escapeHtml(err?.message || '未知异常')}</div>`;
        }
      }
      return;
    }

    if (existing) {
      disposeWidget(existing);
      mountedUserWidgets.delete(widgetId);
    }

    slotEl.innerHTML = '';
    try {
      const cleanup = widget.mount(slotEl, bridge, ctx);
      mountedUserWidgets.set(widgetId, {
        widget,
        rootEl: slotEl,
        cleanup: typeof cleanup === 'function' ? cleanup : null,
        ctx,
      });
    } catch (err) {
      slotEl.innerHTML = `<div class="nyp-widget-err-card">组件「${escapeHtml(widget.title)}」挂载失败：${escapeHtml(err?.message || '未知异常')}</div>`;
    }
  }

  function mountOrUpdateActiveCharWidget(charNameOverride = '', visionIdOverride = '', updateOpts = {}) {
    if (!shadowRoot) return;
    const activeView = shadowRoot.querySelector('.nyp-char-detail-view.is-active');
    if (!activeView) return;
    const charName = charNameOverride || activeView.getAttribute('data-char-name') || '';
    const normalizedVisionId = normalizeExternalVisionTabId(visionIdOverride);
    const overrideWidgetId = extractExternalWidgetIdFromVisionTab(visionIdOverride);
    const activePanel =
      (normalizedVisionId
        ? activeView.querySelector(`.nyp-vision-panel[data-vision-panel="${cssAttrEscape(normalizedVisionId)}"]`)
        : null) ||
      (overrideWidgetId
        ? activeView.querySelector(`.nyp-vision-panel[data-l2-widget-panel="${cssAttrEscape(overrideWidgetId)}"]`)
        : null) ||
      activeView.querySelector('.nyp-vision-panel.is-active');
    const widgetId = activePanel?.getAttribute('data-l2-widget-panel') || '';
    if (!widgetId) return;

    const widget = getL2Widget(widgetId);
    if (!widget) return;
    const mountEl = activePanel.querySelector(
      `.nyp-char-widget-mount[data-l2-widget-mount="${cssAttrEscape(widgetId)}"]`
    );
    if (!mountEl) return;

    ensureWidgetCssInShadowRoot(shadowRoot, widget);
    const bridge = createL2WidgetBridge(widget, {
      ...buildWidgetHostDeps(),
      side: 'char',
      targetCharName: charName,
    });
    const ctx = buildWidgetCtx('char', charName, mountEl, {
      charActivated: Boolean(updateOpts?.charActivated),
    });
    const mapKey = `${charName}::${widgetId}`;
    const existing = mountedCharWidgets.get(mapKey);
    const reason = updateOpts?.reason === 'passive' ? 'passive' : 'active';

    if (existing && existing.rootEl === mountEl) {
      existing.ctx = ctx;
      if (reason === 'passive' && ctx.hasActiveInput) {
        deferredPassiveCharWidgetKeys.add(mapKey);
        return;
      }
      if (typeof widget.update === 'function') {
        try {
          widget.update(mountEl, bridge, ctx);
        } catch (err) {
          mountEl.innerHTML = `<div class="nyp-widget-err-card">组件「${escapeHtml(widget.title)}」更新失败：${escapeHtml(err?.message || '未知异常')}</div>`;
        }
      }
      return;
    }

    if (existing) {
      disposeWidget(existing);
      mountedCharWidgets.delete(mapKey);
    }

    mountEl.innerHTML = '';
    try {
      const cleanup = widget.mount(mountEl, bridge, ctx);
      mountedCharWidgets.set(mapKey, {
        widget,
        rootEl: mountEl,
        cleanup: typeof cleanup === 'function' ? cleanup : null,
        ctx,
      });
    } catch (err) {
      mountEl.innerHTML = `<div class="nyp-widget-err-card">组件「${escapeHtml(widget.title)}」挂载失败：${escapeHtml(err?.message || '未知异常')}</div>`;
    }
  }

  function refreshMountedL2WidgetsOnStateChange(changedWidgetId) {
    if (!shadowRoot || destroyed) return;
    const hostDeps = buildWidgetHostDeps();
    const widget = getL2Widget(changedWidgetId);
    if (widget && typeof widget.getBadge === 'function') {
      const escWid = cssAttrEscape(changedWidgetId);
      // Update Right-Pane User tab badge with `side: 'user'`
      let userBadgeVal = null;
      try {
        userBadgeVal = widget.getBadge(
          createL2WidgetBridge(widget, { ...hostDeps, side: 'user', targetCharName: '' }),
          { side: 'user', charName: '', targetCharName: '' }
        );
      } catch { warnOnce('组件角标读取失败，本次隐藏角标'); }
      const userBadgeHtml = renderWidgetBadgeHtml(userBadgeVal);
      shadowRoot
        .querySelectorAll(`.nyp-user-l2-tab[data-user-l2-tab="${escWid}"]`)
        .forEach((btn) => {
          btn.querySelectorAll('.nyp-l2-badge-dot, .nyp-l2-badge-count').forEach((n) => n.remove());
          if (userBadgeHtml) btn.insertAdjacentHTML('beforeend', userBadgeHtml);
        });
      // Update Left-Pane Char micro-tab badges independently per character view
      shadowRoot
        .querySelectorAll(`.nyp-vision-tab[data-l2-widget-id="${escWid}"]`)
        .forEach((btn) => {
          const charView = btn.closest?.('.nyp-char-detail-view');
          const cName = String(charView?.getAttribute?.('data-char-name') || '').trim();
          let charBadgeVal = null;
          try {
            charBadgeVal = widget.getBadge(
              createL2WidgetBridge(widget, { ...hostDeps, side: 'char', targetCharName: cName }),
              { side: 'char', charName: cName, targetCharName: cName }
            );
          } catch { warnOnce('组件角标读取失败，本次隐藏角标'); }
          const charBadgeHtml = renderWidgetBadgeHtml(charBadgeVal);
          btn.querySelectorAll('.nyp-l2-badge-dot, .nyp-l2-badge-count').forEach((n) => n.remove());
          if (charBadgeHtml) btn.insertAdjacentHTML('beforeend', charBadgeHtml);
        });
    }
    // Active state updates execute immediately with live `ctx.hasActiveInput`
    if (mountedUserWidgets.has(changedWidgetId)) {
      mountOrUpdateUserWidget(changedWidgetId, { reason: 'active' });
    }
    for (const [k] of mountedCharWidgets.entries()) {
      if (k.endsWith(`::${changedWidgetId}`)) {
        mountOrUpdateActiveCharWidget('', '', { reason: 'active' });
        break;
      }
    }
  }

  function refreshAllMountedL2WidgetsPassive(opts = {}) {
    if (!shadowRoot || destroyed) return;
    const includeBadges = opts?.includeBadges !== false;
    const hostDeps = buildWidgetHostDeps();
    if (includeBadges) {
      const seenBadgeIds = new Set();
      for (const widgetId of mountedUserWidgets.keys()) seenBadgeIds.add(widgetId);
      for (const [mapKey, entry] of mountedCharWidgets.entries()) {
        const sepIdx = mapKey.lastIndexOf('::');
        const wid = sepIdx > 0 ? mapKey.slice(sepIdx + 2) : entry?.widget?.id || '';
        if (wid) seenBadgeIds.add(wid);
      }
      shadowRoot.querySelectorAll('.nyp-user-l2-tab[data-user-l2-tab]').forEach((btn) => {
        const wid = String(btn.getAttribute('data-user-l2-tab') || '').trim();
        if (wid) seenBadgeIds.add(wid);
      });
      shadowRoot.querySelectorAll('.nyp-vision-tab[data-l2-widget-id]').forEach((btn) => {
        const wid = String(btn.getAttribute('data-l2-widget-id') || '').trim();
        if (wid) seenBadgeIds.add(wid);
      });
      for (const wid of seenBadgeIds) {
        const widget = getL2Widget(wid);
        if (!widget || typeof widget.getBadge !== 'function') continue;
        const escWid = cssAttrEscape(wid);
        let userBadgeVal = null;
        try {
          userBadgeVal = widget.getBadge(
            createL2WidgetBridge(widget, { ...hostDeps, side: 'user', targetCharName: '' }),
            { side: 'user', charName: '', targetCharName: '' }
          );
        } catch { warnOnce('组件角标读取失败，本次隐藏角标'); }
        const userBadgeHtml = renderWidgetBadgeHtml(userBadgeVal);
        shadowRoot
          .querySelectorAll(`.nyp-user-l2-tab[data-user-l2-tab="${escWid}"]`)
          .forEach((btn) => {
            btn.querySelectorAll('.nyp-l2-badge-dot, .nyp-l2-badge-count').forEach((n) => n.remove());
            if (userBadgeHtml) btn.insertAdjacentHTML('beforeend', userBadgeHtml);
          });
        shadowRoot
          .querySelectorAll(`.nyp-vision-tab[data-l2-widget-id="${escWid}"]`)
          .forEach((btn) => {
            const charView = btn.closest?.('.nyp-char-detail-view');
            const cName = String(charView?.getAttribute?.('data-char-name') || '').trim();
            let charBadgeVal = null;
            try {
              charBadgeVal = widget.getBadge(
                createL2WidgetBridge(widget, { ...hostDeps, side: 'char', targetCharName: cName }),
                { side: 'char', charName: cName, targetCharName: cName }
              );
            } catch { warnOnce('组件角标读取失败，本次隐藏角标'); }
            const charBadgeHtml = renderWidgetBadgeHtml(charBadgeVal);
            btn.querySelectorAll('.nyp-l2-badge-dot, .nyp-l2-badge-count').forEach((n) => n.remove());
            if (charBadgeHtml) btn.insertAdjacentHTML('beforeend', charBadgeHtml);
          });
      }
    }
    // Notify all mounted User-side L2 widgets with focus-protection (`reason: 'passive'`)
    for (const widgetId of Array.from(mountedUserWidgets.keys())) {
      mountOrUpdateUserWidget(widgetId, { reason: 'passive' });
    }
    // Notify all mounted Char-side L2 widgets with focus-protection (`reason: 'passive'`)
    for (const [mapKey, entry] of Array.from(mountedCharWidgets.entries())) {
      const sepIdx = mapKey.lastIndexOf('::');
      const charName = sepIdx > 0 ? mapKey.slice(0, sepIdx) : '';
      const widgetId = sepIdx > 0 ? mapKey.slice(sepIdx + 2) : entry?.widget?.id || '';
      if (!widgetId || !entry?.rootEl || entry.rootEl.isConnected === false) continue;
      const widget = getL2Widget(widgetId);
      if (!widget) continue;
      const ctx = buildWidgetCtx('char', charName, entry.rootEl);
      entry.ctx = ctx;
      if (ctx.hasActiveInput) {
        deferredPassiveCharWidgetKeys.add(mapKey);
        continue;
      }
      if (typeof widget.update === 'function') {
        try {
          const bridge = createL2WidgetBridge(widget, {
            ...hostDeps,
            side: 'char',
            targetCharName: charName,
          });
          widget.update(entry.rootEl, bridge, ctx);
        } catch (err) {
          entry.rootEl.innerHTML = `<div class="nyp-widget-err-card">组件「${escapeHtml(widget.title)}」更新失败：${escapeHtml(err?.message || '未知异常')}</div>`;
        }
      }
    }
  }

  function refreshMountedL2WidgetsOnOutputModeChange() {
    refreshAllMountedL2WidgetsPassive({ includeBadges: true });
  }

  function buildOutputModeBtnState(settings, liveStatus, isMobileMode) {
    const apiCfg = normalizeExtraApiConfig(settings?.extraApi);
    const enabled = Boolean(apiCfg.enabled);
    const running = Boolean(liveStatus?.state === 'running' || liveStatus?.running);
    const chanLabel = getExtraApiProviderLabel(apiCfg.provider);
    if (!enabled) {
      return {
        mode: 'main-chat',
        active: false,
        running: false,
        label: isMobileMode ? '✦ 随AI' : '随AI直出',
        title: '当前「✦ 随卷直出」：随主对话 AI 一并附带天机洞察（0 额外请求）；点击切换为「⚡ 分神推演」独立模型',
      };
    }
    if (running) {
      return {
        mode: 'extra-api',
        active: true,
        running: true,
        label: isMobileMode ? '⚡ 推演中' : '⚡ 推演中',
        title: `当前「⚡ 分神推演」正在后台静默推演天机洞察（通道：${chanLabel}）`,
      };
    }
    return {
      mode: 'extra-api',
      active: true,
      running: false,
      label: isMobileMode ? '⚡ 独立' : '独立模型',
      title: `当前「⚡ 分神推演」：独立模型后台静默推演天机洞察（通道：${chanLabel}）；点击切回「✦ 随卷直出」`,
    };
  }

  function syncApiHeaderBtnVisual() {
    if (!shadowRoot) return;
    const snap = hostAdapter.getSnapshot();
    const apiCfg = normalizeExtraApiConfig(snap.settings?.extraApi);
    const liveStatus = hostAdapter.getExtraApiStatus?.() || apiPopoverStatus;
    const isMobileMode = getDeviceMode() === 'mobile';
    const modeState = buildOutputModeBtnState(snap.settings, liveStatus, isMobileMode);

    const modeBtn = shadowRoot.querySelector('[data-hud-act="toggle-output-mode"]');
    if (modeBtn) {
      modeBtn.textContent = modeState.label;
      modeBtn.setAttribute('title', modeState.title);
      modeBtn.setAttribute('aria-pressed', modeState.active ? 'true' : 'false');
      modeBtn.setAttribute('data-output-mode', modeState.mode);
      modeBtn.classList.toggle('is-api-active', modeState.active);
      modeBtn.classList.toggle('is-api-running', modeState.running);
    }

    const apiBtn = shadowRoot.querySelector('[data-hud-act="toggle-api"]');
    if (apiBtn) {
      apiBtn.classList.toggle('is-api-active', Boolean(apiCfg.enabled));
      apiBtn.classList.toggle('is-api-running', liveStatus?.state === 'running');
    }

    if (isApiPopoverOpen && apiPopoverMaskEl) {
      apiPopoverMaskEl.querySelectorAll('[data-api-output-mode]').forEach((segBtn) => {
        const isExtraBtn = segBtn.getAttribute('data-api-output-mode') === 'extra-api';
        const isAct = isExtraBtn ? Boolean(apiCfg.enabled) : !apiCfg.enabled;
        segBtn.classList.toggle('is-active', isAct);
        segBtn.classList.toggle('is-extra', isExtraBtn && isAct);
        segBtn.setAttribute('aria-pressed', isAct ? 'true' : 'false');
      });
      const popAutoChk = apiPopoverMaskEl.querySelector('[data-api-field="autoParseOnMissing"]');
      if (popAutoChk && popAutoChk !== shadowRoot.activeElement) {
        popAutoChk.checked = Boolean(apiCfg.autoParseOnMissing);
      }
    }

    const curOutputMode = modeState.mode;
    if (lastSyncedOutputMode && lastSyncedOutputMode !== curOutputMode) {
      lastSyncedOutputMode = curOutputMode;
      refreshMountedL2WidgetsOnOutputModeChange();
    } else if (!lastSyncedOutputMode) {
      lastSyncedOutputMode = curOutputMode;
    }
  }

  function handleExtraApiStatusChange(status) {
    if (destroyed) return;
    apiPopoverStatus = status && typeof status === 'object' ? { ...status } : { state: 'idle', message: '' };
    syncApiHeaderBtnVisual();
    const statusBox = shadowRoot?.querySelector?.('.nyp-api-pop-status');
    if (statusBox && apiPopoverStatus.message) {
      statusBox.textContent = apiPopoverStatus.message;
      statusBox.setAttribute('data-tone', apiPopoverStatus.state === 'error' ? 'error' : 'info');
    }
  }

  function openApiPopover(initialTab = apiPopoverActiveTab, openOpts = {}) {
    if (!shadowRoot) return;
    shadowRoot.querySelector('.nyp-wrap')?.__nypCancelFlip?.();
    const scrollHost = shadowRoot.querySelector('.nyp-hud-scroll');
    if (!scrollHost) return;
    closeApiPopover();
    apiPopoverActiveTab =
      initialTab === 'prompts' || initialTab === 'maint' ? initialTab : 'api';

    const snap = hostAdapter.getSnapshot();
    const curApi = normalizeExtraApiConfig(snap.settings?.extraApi);
    let curPm = normalizePromptManagerConfig(
      hostAdapter.getPromptConfig?.() || snap.settings?.promptManager
    );
    let pmSubView = 'core'; // 'core' | 'widgets'
    let editingEntryId = null;
    let isCreatingEntry = false;
    let editingWidgetId = null;
    let previewWidgetId = null;
    let widgetPreviewChannel = 'immediate'; // 'immediate' | 'extra-api' | 'main-chat'
    let importPickerOpen = false;
    let previewOpen = false;
    let previewTarget = 'extra-api';

    const hasSavedKey = Boolean(curApi.apiKey && String(curApi.apiKey).trim().length > 0);
    const hasSavedVertexToken = Boolean(curApi.vertexAccessToken && String(curApi.vertexAccessToken).trim().length > 0);
    const hasSavedVertexSa = Boolean(curApi.vertexServiceAccountJson && String(curApi.vertexServiceAccountJson).trim().length > 0);
    const liveStatus = hostAdapter.getExtraApiStatus?.() || apiPopoverStatus;
    const customOpenNotice =
      typeof openOpts === 'string'
        ? openOpts
        : typeof openOpts?.statusMessage === 'string'
          ? openOpts.statusMessage
          : '';
    const customOpenNoticeIsErr = Boolean(openOpts && typeof openOpts === 'object' && openOpts.isError);
    const statusInitMsg =
      customOpenNotice ||
      liveStatus?.message ||
      (curApi.enabled
        ? `当前法阵：${curApi.provider === 'st-native' ? '复用酒馆主模型连接' : `${curApi.provider} · ${curApi.model || '未指定模型'}`}（超时 ${curApi.timeoutSec || 180}s）`
        : '当前为「✦ 随卷直出」：主 AI 写剧情时顺带附带天机洞察；配置并切换「⚡ 分神推演」后将由独立模型后台静默补算。');

    const readReprocessStatus = () => {
      if (typeof hostAdapter.getReprocessFloorStatus === 'function') {
        return hostAdapter.getReprocessFloorStatus();
      }
      const floorNum = Number(snap?.sidecarFloorId ?? snap?.floorId);
      if (Number.isInteger(floorNum) && floorNum >= 1) {
        return {
          canReprocess: typeof hostAdapter.reprocessLatestFloorVariables === 'function',
          running: false,
          targetIdx: floorNum,
          prevFloorIdx: floorNum - 1,
          swipeId: 0,
          reason:
            typeof hostAdapter.reprocessLatestFloorVariables === 'function'
              ? `将以 #${floorNum - 1} 楼为基线重算 #${floorNum} 楼 MVU 变量与天机洞察`
              : '当前宿主未挂载本层变量重算接口',
        };
      }
      return {
        canReprocess: false,
        running: false,
        targetIdx: Number.isInteger(floorNum) ? floorNum : -1,
        prevFloorIdx: -1,
        swipeId: 0,
        reason: '开局第 #0 层为初始变量层，请从第 #1 层起使用重新处理变量',
      };
    };
    const initReprocess = readReprocessStatus();
    const formatReprocessBtnLabel = (st) =>
      st?.running
        ? `⟳ 正在重算${Number.isInteger(st?.targetIdx) && st.targetIdx >= 1 ? ` #${st.targetIdx}` : ''}…`
        : Number.isInteger(st?.targetIdx) && st.targetIdx >= 1
          ? `⟳ 重新处理本层变量 (#${st.targetIdx})`
          : '⟳ 重新处理本层变量';
    const formatReprocessMetaTitle = (st) =>
      Number.isInteger(st?.targetIdx) && st.targetIdx >= 1
        ? `楼层维护 · 目标 #${st.targetIdx}${Number.isInteger(st?.prevFloorIdx) && st.prevFloorIdx >= 0 ? `（基线 #${st.prevFloorIdx}）` : ''}`
        : '楼层维护 · MVU 变量重算';

    const mask = doc.createElement('div');
    mask.className = 'nyp-api-popover-mask';
    mask.innerHTML = `<div class="nyp-api-popover" role="dialog" aria-label="道渊枢机：推演法阵与律令管理">
      <div class="nyp-api-pop-top">
        <div class="nyp-api-pop-head">
          <span class="nyp-api-pop-title">⚙ 道渊枢机 · 推演法阵与律令</span>
          <div class="nyp-api-pop-head-ops">
            <button type="button" class="nyp-hud-btn" data-api-act="open-fate" title="打开天命造化台（原卡难度 / 破境抽取 / 气运强化 / 红鸾心印）">✦ 造化台</button>
            <button type="button" class="nyp-hud-btn" data-api-act="close">关闭 ✕</button>
          </div>
        </div>
        <div class="nyp-api-tabs" role="tablist">
          <button type="button" class="nyp-api-tab${apiPopoverActiveTab === 'api' ? ' is-active' : ''}" data-pop-tab="api" role="tab" aria-selected="${apiPopoverActiveTab === 'api' ? 'true' : 'false'}">⚙ 推演法阵</button>
          <button type="button" class="nyp-api-tab${apiPopoverActiveTab === 'prompts' ? ' is-active' : ''}" data-pop-tab="prompts" role="tab" aria-selected="${apiPopoverActiveTab === 'prompts' ? 'true' : 'false'}">📜 律令预设</button>
          <button type="button" class="nyp-api-tab${apiPopoverActiveTab === 'maint' ? ' is-active' : ''}" data-pop-tab="maint" role="tab" aria-selected="${apiPopoverActiveTab === 'maint' ? 'true' : 'false'}">🔧 维护扩展</button>
        </div>
      </div>

      <div class="nyp-api-pop-body">
        <!-- Tab 1: 推演法阵（含 Google Vertex AI 原生直连） -->
        <div class="nyp-api-tab-panel${apiPopoverActiveTab === 'api' ? ' is-active' : ''}" data-pop-panel="api">
          <div class="nyp-output-mode-row">
            <span class="nyp-api-pop-lbl">天机洞察推演方式</span>
            <div class="nyp-output-mode-seg" role="group" aria-label="天机洞察推演方式切换">
              <button type="button" class="nyp-output-mode-seg-btn${!curApi.enabled ? ' is-active' : ''}" data-api-output-mode="main-chat" aria-pressed="${!curApi.enabled ? 'true' : 'false'}">✦ 随卷直出</button>
              <button type="button" class="nyp-output-mode-seg-btn${curApi.enabled ? ' is-active is-extra' : ''}" data-api-output-mode="extra-api" aria-pressed="${curApi.enabled ? 'true' : 'false'}">⚡ 分神推演</button>
            </div>
            <div class="nyp-api-pop-note" data-output-mode-hint>${
              curApi.enabled
                ? '分神推演：主 AI 专心写剧情，后台由下方独立模型静默补算天机洞察，不占主对话正文。'
                : '随卷直出：由当前主 AI 写完剧情顺手附带天机洞察（省心 · 0 额外请求）。'
            }</div>
          </div>
          <div class="nyp-api-pop-row is-inline">
            <label class="nyp-api-pop-lbl"><input type="checkbox" data-api-field="autoParseOnMissing"${curApi.autoParseOnMissing ? ' checked' : ''} /> 本楼层漏出天机洞察时自动后台补全（分神推演生效）</label>
          </div>
          <div class="nyp-api-pop-row">
            <span class="nyp-api-pop-lbl">分神推演通道（OpenAI / Gemini / Vertex 各自独立保存配置，切换不串味）</span>
            <select class="nyp-api-pop-sel" data-api-field="provider">
              <option value="st-native"${curApi.provider === 'st-native' ? ' selected' : ''}>复用酒馆当前主模型连接（免填 Key · 会多消耗一次主模型额度）</option>
              <option value="openai"${curApi.provider === 'openai' ? ' selected' : ''}>OpenAI 兼容副模型接口（/v1/chat/completions）</option>
              <option value="gemini"${curApi.provider === 'gemini' ? ' selected' : ''}>Gemini 原生副模型接口（v1beta generateContent）</option>
              <option value="vertex"${curApi.provider === 'vertex' ? ' selected' : ''}>Google Vertex AI 原生接口（generateContent）</option>
            </select>
          </div>

          <div class="nyp-api-pop-row" data-api-custom-std>
            <span class="nyp-api-pop-lbl">接口地址 (Base URL · 自动防重复 /v1/v1)</span>
            <input type="url" class="nyp-api-pop-inp" data-api-field="baseUrl" value="${escapeHtml(curApi.baseUrl || '')}" placeholder="https://api.openai.com/v1 或自定义反代地址" />
          </div>
          <div class="nyp-api-pop-row" data-api-custom-std>
            <span class="nyp-api-pop-lbl">API Key（仅存本地浏览器，绝不导出或打印）</span>
            <input type="password" class="nyp-api-pop-inp" data-api-field="apiKey" value="" autocomplete="off" placeholder="${hasSavedKey ? '已保存本地密钥（留空保留原密钥，输入则更新）' : 'sk-... 或 Gemini API Key'}" />
          </div>

          <!-- Vertex AI 原生专用区 -->
          <div class="nyp-vertex-box" data-api-vertex-only style="display:none;">
            <div class="nyp-vertex-box-head">
              <span>☁ Google Vertex AI 原生直连（不走 OpenAI 转换）</span>
            </div>
            <div class="nyp-api-pop-grid2">
              <div class="nyp-api-pop-row">
                <span class="nyp-api-pop-lbl">接入模式</span>
                <select class="nyp-api-pop-sel" data-api-field="vertexMode">
                  <option value="express"${curApi.vertexMode === 'express' ? ' selected' : ''}>Express 模式 (API Key)</option>
                  <option value="gcp"${curApi.vertexMode === 'gcp' ? ' selected' : ''}>标准 GCP 项目模式 (Project+Region)</option>
                </select>
              </div>
              <div class="nyp-api-pop-row" data-vertex-gcp-only>
                <span class="nyp-api-pop-lbl">鉴权方式</span>
                <select class="nyp-api-pop-sel" data-api-field="vertexAuthType">
                  <option value="service-account"${curApi.vertexAuthType === 'service-account' ? ' selected' : ''}>Service Account JSON（自动换 Token）</option>
                  <option value="access-token"${curApi.vertexAuthType === 'access-token' ? ' selected' : ''}>OAuth2 Access Token</option>
                </select>
              </div>
            </div>
            <div class="nyp-api-pop-row" data-vertex-express-only>
              <span class="nyp-api-pop-lbl">Vertex Express API Key（本地加密留存）</span>
              <input type="password" class="nyp-api-pop-inp" data-api-field="vertexExpressApiKey" value="" autocomplete="off" placeholder="${hasSavedKey ? '已保存本地 Express Key（留空保留）' : 'AQ.Ab8RN6... 或 Vertex API Key'}" />
            </div>
            <div class="nyp-api-pop-grid2" data-vertex-gcp-only>
              <div class="nyp-api-pop-row">
                <span class="nyp-api-pop-lbl">GCP Project ID</span>
                <input type="text" class="nyp-api-pop-inp" data-api-field="vertexProjectId" value="${escapeHtml(curApi.vertexProjectId || '')}" placeholder="my-gcp-project-id" />
              </div>
              <div class="nyp-api-pop-row">
                <span class="nyp-api-pop-lbl">Location（新模型推荐 global）</span>
                <input type="text" class="nyp-api-pop-inp" data-api-field="vertexLocation" value="${escapeHtml(curApi.vertexLocation || 'global')}" placeholder="global / us-central1" />
              </div>
            </div>
            <div class="nyp-api-pop-chips" data-vertex-gcp-only>
              ${['global', 'us-central1', 'asia-northeast1', 'europe-west4']
                .map(
                  (loc) =>
                    `<button type="button" class="nyp-api-chip${(curApi.vertexLocation || 'global') === loc ? ' is-active' : ''}" data-vertex-loc="${loc}">${loc}</button>`
                )
                .join('')}
            </div>
            <div class="nyp-api-pop-row" data-vertex-sa-only>
              <div class="nyp-api-pop-row is-inline">
                <span class="nyp-api-pop-lbl">Service Account JSON（纯本地 WebCrypto RS256 签发）</span>
                <button type="button" class="nyp-pm-mini-btn" data-api-act="upload-sa">📁 导入 JSON</button>
                <input type="file" accept=".json,application/json" style="display:none" data-api-file="sa" />
              </div>
              <textarea class="nyp-api-pop-ta" data-api-field="vertexServiceAccountJson" placeholder="${hasSavedVertexSa ? '已保存 Service Account JSON（留空保留原密钥，粘贴或导入则更新）' : '{"type":"service_account","project_id":"...","private_key":"-----BEGIN PRIVATE KEY-----...","client_email":"..."}'}"></textarea>
            </div>
            <div class="nyp-api-pop-row" data-vertex-token-only>
              <span class="nyp-api-pop-lbl">OAuth2 Access Token（ya29...）</span>
              <input type="password" class="nyp-api-pop-inp" data-api-field="vertexAccessToken" value="" autocomplete="off" placeholder="${hasSavedVertexToken ? '已保存本地 Access Token（留空保留）' : 'ya29.a0...'}" />
            </div>
            <div class="nyp-api-pop-row">
              <span class="nyp-api-pop-lbl">自定义原生 Vertex 反代根域名（留空直连 Google 官方）</span>
              <input type="url" class="nyp-api-pop-inp" data-api-field="vertexBaseUrl" value="${escapeHtml(curApi.baseUrl || '')}" placeholder="https://aiplatform.googleapis.com 或自建原生反代" />
            </div>
          </div>

          <div class="nyp-api-pop-row" data-api-model-row>
            <span class="nyp-api-pop-lbl">模型名称（可一键拉取或手填）</span>
            <div class="nyp-api-pop-combo">
              <input type="text" class="nyp-api-pop-inp" data-api-field="model" list="nyp-api-model-datalist" value="${escapeHtml(curApi.model || '')}" placeholder="如 gemini-2.5-flash / gemini-2.5-pro / gpt-4o-mini" />
              <datalist id="nyp-api-model-datalist">${apiPopoverModels.map((m) => `<option value="${escapeHtml(m)}"></option>`).join('')}</datalist>
              <button type="button" class="nyp-hud-btn" data-api-act="fetch-models">拉取模型</button>
            </div>
          </div>
          <details class="nyp-api-adv-fold">
            <summary class="nyp-api-adv-summary">高级参数（超时上限 ${escapeHtml(curApi.timeoutSec || 180)}s · 兼容长思考模型）</summary>
            <div class="nyp-api-adv-body">
              <div class="nyp-api-pop-row is-inline">
                <span class="nyp-api-pop-lbl">请求超时上限（秒，推荐 ≥180 兼容长思考模型）</span>
                <input type="number" min="15" max="600" class="nyp-api-pop-inp" style="width:92px;" data-api-field="timeoutSec" value="${escapeHtml(curApi.timeoutSec || 180)}" />
              </div>
              <div class="nyp-api-pop-note">提示：分神推演结果会自动持久化保存在当前聊天中，刷新页面不丢失；删楼或重 roll 会自动回滚清理。</div>
            </div>
          </details>
        </div>

        <!-- Tab 2: 律令与酒馆预设联动 -->
        <div class="nyp-api-tab-panel${apiPopoverActiveTab === 'prompts' ? ' is-active' : ''}" data-pop-panel="prompts"></div>

        <!-- Tab 3: 维护与扩展组件 -->
        <div class="nyp-api-tab-panel${apiPopoverActiveTab === 'maint' ? ' is-active' : ''}" data-pop-panel="maint">
          <div class="nyp-maint-card">
            <div class="nyp-api-maint-bar" data-reprocess-bar>
              <div class="nyp-api-maint-meta">
                <span class="nyp-api-maint-title" data-reprocess-title>${escapeHtml(formatReprocessMetaTitle(initReprocess))}</span>
                <span class="nyp-api-maint-sub" data-reprocess-sub title="${escapeHtml(initReprocess.reason || '')}">${escapeHtml(initReprocess.reason || '')}</span>
              </div>
              <button type="button" class="nyp-hud-btn nyp-reprocess-btn${initReprocess.running ? ' is-running' : ''}" data-api-act="reprocess-vars"${initReprocess.canReprocess ? '' : ' disabled'} title="${escapeHtml(initReprocess.reason || '')}">${escapeHtml(formatReprocessBtnLabel(initReprocess))}</button>
            </div>
            <div class="nyp-api-pop-note">当本回合修为/好感漏算，或手动修改了最新楼层文本后，点此按钮可基于上一层重新演算本层 MVU 变量与天机洞察。</div>
          </div>

          <div class="nyp-cloud-l2-box" data-cloud-l2-box>
            <div class="nyp-cloud-l2-head">
              <span class="nyp-cloud-l2-title">☁ 二级扩展组件 · 按需加载与云端源</span>
              <span class="nyp-cloud-l2-sub" data-cloud-l2-summary>按需门控加载</span>
            </div>
            <div class="nyp-api-pop-grid2">
              <div class="nyp-api-pop-row">
                <span class="nyp-api-pop-lbl">GitHub 仓库（owner/repo）</span>
                <input type="text" class="nyp-api-pop-inp" data-cloud-l2-field="repo" value="" placeholder="Huamuy/daoyuan-mystic-eye" />
              </div>
              <div class="nyp-api-pop-row">
                <span class="nyp-api-pop-lbl">分支 / Tag</span>
                <input type="text" class="nyp-api-pop-inp" data-cloud-l2-field="branch" value="" placeholder="l2-widgets" />
              </div>
            </div>
            <div class="nyp-api-pop-row">
              <span class="nyp-api-pop-lbl">自定义镜像 / CDN 前缀（可选，留空走多源自动故障转移）</span>
              <input type="url" class="nyp-api-pop-inp" data-cloud-l2-field="customCdnBaseUrl" value="" placeholder="https://cdn.example.com/daoyuan-l2/" />
            </div>
            <div class="nyp-api-pop-ops">
              <button type="button" class="nyp-pm-mini-btn" data-cloud-l2-act="save-src">保存云端源</button>
              <button type="button" class="nyp-pm-mini-btn is-accent" data-cloud-l2-act="sync">↻ 预检/同步已解锁插件</button>
              <button type="button" class="nyp-pm-mini-btn" data-cloud-l2-act="clear-cache">清空云端插件缓存</button>
            </div>
            <div class="nyp-cloud-l2-list" data-cloud-l2-list></div>
          </div>

          <div class="nyp-maint-card">
            <label class="nyp-api-pop-lbl"><input type="checkbox" data-api-field="debugForceUnlock"${(hostAdapter.getDebugForceUnlock?.() ?? Boolean(snap.settings?.debugForceUnlock) ?? getL2WidgetDebugForceUnlock()) ? ' checked' : ''} /> 调试强开全部二级扩展组件（跳过气运门控，保留性别/灵宠裁剪）</label>
            <div class="nyp-api-pop-note">开发者全局脚本桥接：<code>window.DaoyuanMysticEye</code>（支持外部脚本读取状态、切人、重扫立绘、中止请求与独立推演）。</div>
          </div>
        </div>
      </div>

      <div class="nyp-api-pop-foot">
        <div class="nyp-api-pop-ops" data-foot-ops="api" style="${apiPopoverActiveTab === 'api' ? '' : 'display:none;'}">
          <button type="button" class="nyp-hud-btn" data-api-act="save">保存配置</button>
          <button type="button" class="nyp-hud-btn" data-api-act="test">连通性测试</button>
          <button type="button" class="nyp-hud-btn is-api-active" data-api-act="run-now">✦ 立即推演当层</button>
          <button type="button" class="nyp-hud-btn is-abort" data-api-act="abort" style="${liveStatus?.state === 'running' ? '' : 'display:none;'}">⏹ 中止请求</button>
        </div>
        <div class="nyp-api-pop-ops" data-foot-ops="prompts" style="${apiPopoverActiveTab === 'prompts' ? '' : 'display:none;'}">
          <button type="button" class="nyp-hud-btn is-api-active" data-pm-foot-act="toggle-preview">👁 预览实发内容</button>
          <button type="button" class="nyp-hud-btn" data-pm-foot-act="export-pm">📤 导出 JSON</button>
          <button type="button" class="nyp-hud-btn" data-pm-foot-act="import-pm">📥 导入 JSON</button>
        </div>
        <div class="nyp-api-pop-status" data-tone="${customOpenNoticeIsErr || (!customOpenNotice && liveStatus?.state === 'error') ? 'error' : 'info'}">${escapeHtml(statusInitMsg)}</div>
      </div>
    </div>`;

    const statusBox = mask.querySelector('.nyp-api-pop-status');
    const providerSel = mask.querySelector('[data-api-field="provider"]');
    const stdRows = mask.querySelectorAll('[data-api-custom-std]');
    const vertexBox = mask.querySelector('[data-api-vertex-only]');
    const vertexModeSel = mask.querySelector('[data-api-field="vertexMode"]');
    const vertexAuthSel = mask.querySelector('[data-api-field="vertexAuthType"]');
    const vertexLocInput = mask.querySelector('[data-api-field="vertexLocation"]');
    const vertexSaFile = mask.querySelector('[data-api-file="sa"]');
    const modelRow = mask.querySelector('[data-api-model-row]');
    const modelInput = mask.querySelector('[data-api-field="model"]');
    const modelListEl = mask.querySelector('#nyp-api-model-datalist');
    const promptsPanelEl = mask.querySelector('[data-pop-panel="prompts"]');
    const apiFootOps = mask.querySelector('[data-foot-ops="api"]');
    const pmFootOps = mask.querySelector('[data-foot-ops="prompts"]');
    const abortBtn = mask.querySelector('[data-api-act="abort"]');
    const footPreviewBtn = mask.querySelector('[data-pm-foot-act="toggle-preview"]');
    const reprocessBtn = mask.querySelector('[data-api-act="reprocess-vars"]');
    const reprocessTitleEl = mask.querySelector('[data-reprocess-title]');
    const reprocessSubEl = mask.querySelector('[data-reprocess-sub]');

    const setPopStatus = (msg, isErr = false) => {
      if (!statusBox) return;
      statusBox.textContent = msg;
      statusBox.setAttribute('data-tone', isErr ? 'error' : 'info');
    };

    const syncReprocessBtnState = (overrideBusy = false) => {
      const st = readReprocessStatus();
      const effectiveSt = overrideBusy ? { ...st, running: true, canReprocess: false } : st;
      if (reprocessTitleEl) {
        reprocessTitleEl.textContent = formatReprocessMetaTitle(effectiveSt);
      }
      if (reprocessSubEl) {
        reprocessSubEl.textContent = effectiveSt.reason || '';
        reprocessSubEl.setAttribute('title', effectiveSt.reason || '');
      }
      if (reprocessBtn) {
        reprocessBtn.disabled = Boolean(overrideBusy || !effectiveSt.canReprocess);
        reprocessBtn.classList.toggle('is-running', Boolean(effectiveSt.running));
        reprocessBtn.textContent = formatReprocessBtnLabel(effectiveSt);
        reprocessBtn.setAttribute('title', effectiveSt.reason || '');
      }
    };

    const setBusyUi = (busy) => {
      if (abortBtn) abortBtn.style.display = busy ? '' : 'none';
      ['test', 'run-now', 'fetch-models'].forEach((actName) => {
        const b = mask.querySelector(`[data-api-act="${actName}"]`);
        if (b) b.disabled = Boolean(busy);
      });
      if (busy) {
        if (reprocessBtn) reprocessBtn.disabled = true;
      } else {
        syncReprocessBtnState(false);
      }
    };

    const stdBaseUrlInp = mask.querySelector('[data-api-field="baseUrl"]');
    const stdApiKeyInp = mask.querySelector('[data-api-field="apiKey"]');
    const vertexBaseUrlInp = mask.querySelector('[data-api-field="vertexBaseUrl"]');
    const vertexExpressKeyInp = mask.querySelector('[data-api-field="vertexExpressApiKey"]');
    const outputModeHintEl = mask.querySelector('[data-output-mode-hint]');
    const workingProfiles = {
      openai: { ...(curApi.providerProfiles?.openai || { baseUrl: '', apiKey: '', model: '' }) },
      gemini: { ...(curApi.providerProfiles?.gemini || { baseUrl: '', apiKey: '', model: '' }) },
      vertex: { ...(curApi.providerProfiles?.vertex || { baseUrl: '', apiKey: '', model: '' }) },
    };
    let activeFormProvider = curApi.provider;

    const captureActiveProviderDraftToProfiles = () => {
      if (activeFormProvider !== 'openai' && activeFormProvider !== 'gemini' && activeFormProvider !== 'vertex') {
        return;
      }
      const prevSlot = workingProfiles[activeFormProvider] || { baseUrl: '', apiKey: '', model: '' };
      const nextUrl =
        activeFormProvider === 'vertex'
          ? String(vertexBaseUrlInp?.value || '').trim()
          : String(stdBaseUrlInp?.value || '').trim();
      const enteredKey =
        activeFormProvider === 'vertex'
          ? String(vertexExpressKeyInp?.value || '').trim()
          : String(stdApiKeyInp?.value || '').trim();
      const nextModel = String(modelInput?.value || '').trim();
      workingProfiles[activeFormProvider] = {
        baseUrl: nextUrl,
        apiKey: enteredKey || prevSlot.apiKey || '',
        model: nextModel,
      };
    };

    const hydrateInputsFromProviderProfile = (prov) => {
      if (prov !== 'openai' && prov !== 'gemini' && prov !== 'vertex') return;
      const slot = workingProfiles[prov] || { baseUrl: '', apiKey: '', model: '' };
      const slotHasKey = Boolean(slot.apiKey && slot.apiKey.trim().length > 0);
      if (prov === 'vertex') {
        if (vertexBaseUrlInp) vertexBaseUrlInp.value = slot.baseUrl || '';
        if (vertexExpressKeyInp) {
          vertexExpressKeyInp.value = '';
          vertexExpressKeyInp.placeholder = slotHasKey
            ? '已保存 Vertex Express 本地密钥（留空保留）'
            : 'AQ.Ab8RN6... 或 Vertex API Key';
        }
      } else {
        if (stdBaseUrlInp) stdBaseUrlInp.value = slot.baseUrl || '';
        if (stdApiKeyInp) {
          stdApiKeyInp.value = '';
          stdApiKeyInp.placeholder = slotHasKey
            ? `已保存 ${prov === 'gemini' ? 'Gemini' : 'OpenAI'} 本地密钥（留空保留，输入则更新）`
            : prov === 'gemini'
              ? 'AIza...（Gemini API Key）'
              : 'sk-...（OpenAI 兼容 API Key）';
        }
      }
      if (modelInput) modelInput.value = slot.model || '';
    };

    const syncProviderVisibility = () => {
      const prov = String(providerSel?.value || 'st-native');
      if (prov !== activeFormProvider) {
        captureActiveProviderDraftToProfiles();
        activeFormProvider = prov;
        hydrateInputsFromProviderProfile(prov);
      }
      const isNative = prov === 'st-native';
      const isVertex = prov === 'vertex';
      stdRows.forEach((row) => {
        row.style.display = !isNative && !isVertex ? '' : 'none';
      });
      if (vertexBox) vertexBox.style.display = isVertex ? '' : 'none';
      if (modelRow) modelRow.style.display = isNative ? 'none' : '';
      if (isVertex && vertexBox) {
        const vMode = String(vertexModeSel?.value || 'express');
        const vAuth = String(vertexAuthSel?.value || 'service-account');
        vertexBox.querySelectorAll('[data-vertex-express-only]').forEach((el) => {
          el.style.display = vMode === 'express' ? '' : 'none';
        });
        vertexBox.querySelectorAll('[data-vertex-gcp-only]').forEach((el) => {
          el.style.display = vMode === 'gcp' ? '' : 'none';
        });
        vertexBox.querySelectorAll('[data-vertex-sa-only]').forEach((el) => {
          el.style.display = vMode === 'gcp' && vAuth === 'service-account' ? '' : 'none';
        });
        vertexBox.querySelectorAll('[data-vertex-token-only]').forEach((el) => {
          el.style.display = vMode === 'gcp' && vAuth === 'access-token' ? '' : 'none';
        });
      }
    };
    hydrateInputsFromProviderProfile(activeFormProvider);
    syncProviderVisibility();
    providerSel?.addEventListener('change', () => {
      syncProviderVisibility();
      if (apiPopoverActiveTab === 'prompts') renderPromptsTab();
    });
    vertexModeSel?.addEventListener('change', syncProviderVisibility);
    vertexAuthSel?.addEventListener('change', syncProviderVisibility);

    const autoParseChk = mask.querySelector('[data-api-field="autoParseOnMissing"]');
    const syncPopoverOutputModeSeg = (isExtra) => {
      mask.querySelectorAll('[data-api-output-mode]').forEach((b) => {
        const isExtraBtn = b.getAttribute('data-api-output-mode') === 'extra-api';
        const active = isExtraBtn ? Boolean(isExtra) : !isExtra;
        b.classList.toggle('is-active', active);
        b.classList.toggle('is-extra', isExtraBtn && active);
        b.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
      if (outputModeHintEl) {
        outputModeHintEl.textContent = isExtra
          ? '分神推演：主 AI 专心写剧情，后台由下方独立模型静默补算天机洞察，不占主对话正文。'
          : '随卷直出：由当前主 AI 写完剧情顺手附带天机洞察（省心 · 0 额外请求）。';
      }
    };

    const cloudRepoInp = mask.querySelector('[data-cloud-l2-field="repo"]');
    const cloudBranchInp = mask.querySelector('[data-cloud-l2-field="branch"]');
    const cloudCdnInp = mask.querySelector('[data-cloud-l2-field="customCdnBaseUrl"]');
    const cloudListEl = mask.querySelector('[data-cloud-l2-list]');
    const cloudSummaryEl = mask.querySelector('[data-cloud-l2-summary]');

    const renderCloudL2Box = (syncInputs = false) => {
      const cfg = hostAdapter.getL2WidgetCloudConfig?.() || {
        repoOwner: 'Huamuy',
        repoName: 'daoyuan-mystic-eye',
        branch: 'l2-widgets',
        customCdnBaseUrl: '',
      };
      if (syncInputs) {
        if (cloudRepoInp && shadowRoot.activeElement !== cloudRepoInp) {
          cloudRepoInp.value = `${cfg.repoOwner}/${cfg.repoName}`;
        }
        if (cloudBranchInp && shadowRoot.activeElement !== cloudBranchInp) {
          cloudBranchInp.value = cfg.branch || 'l2-widgets';
        }
        if (cloudCdnInp && shadowRoot.activeElement !== cloudCdnInp) {
          cloudCdnInp.value = cfg.customCdnBaseUrl || '';
        }
      }
      const statuses = hostAdapter.getLazyWidgetStatuses?.() || [];
      const loadedCnt = statuses.filter(isLazyWidgetLoaded).length;
      if (cloudSummaryEl) {
        cloudSummaryEl.textContent =
          statuses.length > 0 ? `已载 ${loadedCnt} / 清单 ${statuses.length}` : '无门控清单';
      }
      if (!cloudListEl) return;
      if (statuses.length === 0) {
        cloudListEl.innerHTML =
          '<div class="nyp-cloud-l2-empty">当前门控清单为空（未内置外部组件，可点击「预检/同步已解锁插件」拉取云端清单）。</div>';
        return;
      }
      cloudListEl.innerHTML = statuses
        .map((item) => {
          let badgeTxt = '休眠省流';
          let badgeCls = 'is-dormant';
          if (item.state === 'loading') {
            badgeTxt = '下载中…';
            badgeCls = 'is-loading';
          } else if (isLazyWidgetLoaded(item)) {
            if (item.state === 'loaded-local' || item.source === 'local-chunk') {
              badgeTxt = `本地已载 v${item.version}`;
              badgeCls = 'is-local';
            } else if (item.state === 'loaded-cloud' || item.source === 'idb-cache' || item.source === 'remote-cdn') {
              badgeTxt = `云端已缓存 v${item.version}`;
              badgeCls = 'is-cached';
            } else {
              badgeTxt = `已就绪 v${item.version}`;
              badgeCls = 'is-local';
            }
          } else if (item.state === 'error') {
            badgeTxt = '拉取失败';
            badgeCls = 'is-error';
          }
          const gateTxt =
            Array.isArray(item.matchFortunes) && item.matchFortunes.length > 0
              ? item.matchFortunes.slice(0, 3).join(' / ')
              : '常驻组件';
          const retryHtml =
            item.state === 'error'
              ? `<button type="button" class="nyp-pm-mini-btn" data-cloud-l2-retry="${escapeHtml(item.id)}">重试</button>`
              : '';
          return `<div class="nyp-cloud-l2-row" data-cloud-wid="${escapeHtml(item.id)}">
            <div class="nyp-cloud-l2-row-main">
              <span class="nyp-cloud-l2-row-title">${escapeHtml(item.icon || '◈')} ${escapeHtml(item.title || item.id)}</span>
              <span class="nyp-cloud-l2-row-sub" title="${escapeHtml(item.error || gateTxt)}">${escapeHtml(item.state === 'error' && item.error ? item.error : `门控：${gateTxt}`)}</span>
            </div>
            <div class="nyp-cloud-l2-row-ops">
              <span class="nyp-cloud-l2-badge ${badgeCls}">${escapeHtml(badgeTxt)}</span>
              ${retryHtml}
            </div>
          </div>`;
        })
        .join('');
    };
    renderCloudL2Box(true);

    const debugUnlockChk = mask.querySelector('[data-api-field="debugForceUnlock"]');
    debugUnlockChk?.addEventListener('change', () => {
      const nextVal = Boolean(debugUnlockChk.checked);
      if (typeof hostAdapter.setDebugForceUnlock === 'function') {
        hostAdapter.setDebugForceUnlock(nextVal);
      } else {
        setL2WidgetDebugForceUnlock(nextVal);
        hostAdapter.onUpdateSettings?.({ debugForceUnlock: nextVal });
      }
      setPopStatus(
        nextVal
          ? '已开启「调试强开全部二级扩展组件」（仅跳过气运门控，仍遵循性别与灵宠过滤）'
          : '已关闭调试强开模式，恢复正常气运解锁门控'
      );
      renderCloudL2Box(false);
      void refresh(true);
    });

    vertexSaFile?.addEventListener('change', async () => {
      const file = vertexSaFile.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        if (!parsed.client_email || !parsed.private_key) {
          setPopStatus('导入失败：JSON 缺少 client_email 或 private_key 字段', true);
          return;
        }
        const saTa = mask.querySelector('[data-api-field="vertexServiceAccountJson"]');
        if (saTa) saTa.value = text;
        const projInp = mask.querySelector('[data-api-field="vertexProjectId"]');
        if (projInp && !projInp.value && parsed.project_id) {
          projInp.value = String(parsed.project_id);
        }
        setPopStatus(`已载入 Service Account：${parsed.client_email}（点击「保存配置」写入本地）`);
      } catch (err) {
        setPopStatus(`无法解析 Service Account JSON：${err?.message || '格式错误'}`, true);
      } finally {
        vertexSaFile.value = '';
      }
    });

    const readFormConfig = () => {
      const latestSaved = normalizeExtraApiConfig(hostAdapter.getSnapshot()?.settings?.extraApi || curApi);
      captureActiveProviderDraftToProfiles();
      const prov = String(providerSel?.value || 'st-native');
      const enteredVertexToken = String(mask.querySelector('[data-api-field="vertexAccessToken"]')?.value || '').trim();
      const enteredVertexSa = String(mask.querySelector('[data-api-field="vertexServiceAccountJson"]')?.value || '').trim();
      const timeoutVal = Number(mask.querySelector('[data-api-field="timeoutSec"]')?.value);
      const slot =
        prov === 'openai' || prov === 'gemini' || prov === 'vertex'
          ? workingProfiles[prov] || { baseUrl: '', apiKey: '', model: '' }
          : { baseUrl: '', apiKey: '', model: '' };
      return normalizeExtraApiConfig({
        enabled: Boolean(latestSaved.enabled),
        stNativeConfirmed: Boolean(latestSaved.stNativeConfirmed),
        autoParseOnMissing: Boolean(mask.querySelector('[data-api-field="autoParseOnMissing"]')?.checked),
        provider: prov,
        baseUrl: slot.baseUrl,
        apiKey: slot.apiKey,
        model: slot.model,
        providerProfiles: {
          openai: { ...workingProfiles.openai },
          gemini: { ...workingProfiles.gemini },
          vertex: { ...workingProfiles.vertex },
        },
        timeoutSec: Number.isFinite(timeoutVal) ? Math.max(15, Math.min(600, Math.round(timeoutVal))) : 180,
        vertexMode: String(vertexModeSel?.value || latestSaved.vertexMode || 'express'),
        vertexAuthType: String(vertexAuthSel?.value || latestSaved.vertexAuthType || 'service-account'),
        vertexProjectId: String(mask.querySelector('[data-api-field="vertexProjectId"]')?.value || '').trim(),
        vertexLocation: String(vertexLocInput?.value || 'global').trim() || 'global',
        vertexAccessToken: enteredVertexToken || latestSaved.vertexAccessToken,
        vertexServiceAccountJson: enteredVertexSa || latestSaved.vertexServiceAccountJson,
      });
    };

    // ==================== Tab 2: Prompt Manager & ST Preset Linkage Renderer ====================
    let pmStatusMsg = '';
    let pmStatusIsErr = false;

    const persistPm = (nextPm, statusNote = '') => {
      curPm = normalizePromptManagerConfig(nextPm);
      hostAdapter.onUpdateSettings?.({ promptManager: curPm });
      if (statusNote) {
        pmStatusMsg = statusNote;
        pmStatusIsErr = false;
      }
      renderPromptsTab();
    };

    const resolveActivePresetObj = (targetName) => {
      if (targetName === '__uploaded__') return curPm.uploadedPresetJson || null;
      return hostAdapter.readTavernPreset?.(targetName || 'in_use') || null;
    };

    const readNormalizedPresetInfo = () => {
      const raw = hostAdapter.listTavernPresets?.();
      if (Array.isArray(raw)) {
        return { names: raw, activeName: '', available: raw.length > 0 };
      }
      const names = Array.isArray(raw?.names) ? raw.names : [];
      const activeName = String(raw?.activeName || raw?.currentName || '').trim();
      return { names, activeName, available: Boolean(raw?.available || names.length > 0 || activeName) };
    };

    const renderPromptsTab = () => {
      if (!promptsPanelEl) return;
      const presetInfo = readNormalizedPresetInfo();
      const presetNames = presetInfo.names;
      const activeTarget = curPm.presetTarget || 'in_use';
      const activePresetObj = resolveActivePresetObj(activeTarget);
      const extracted = activePresetObj ? extractPresetEntries(activePresetObj) : [];

      const editingEntry = editingEntryId
        ? curPm.entries.find((e) => e.id === editingEntryId) || null
        : isCreatingEntry
          ? {
              id: `custom_${Date.now()}`,
              name: '',
              enabled: true,
              role: 'system',
              scope: 'extra-api',
              position: 'relative',
              depth: 1,
              content: '',
              isCore: false,
            }
          : null;

      const currentProviderForPm = String(providerSel?.value || curApi.provider || 'st-native');
      const isMode3Available = currentProviderForPm === 'st-native';
      const modeCardsHtml = [
        { id: 'builtin-stack', title: '模式 1 · 内置律令栈', sub: '自定义多条目顺序与 @D 深度', disabled: false },
        { id: 'st-preset-inherit', title: '模式 2 · 破限继承', sub: '自动挑酒馆破限/NSFW 跨通道生效', disabled: false },
        {
          id: 'st-preset-native-pipeline',
          title: '模式 3 · 原生管线',
          sub: isMode3Available ? '复用酒馆当前预设管线（零覆盖）' : '仅「复用酒馆主模型」通道可用',
          disabled: !isMode3Available,
        },
      ]
        .map(
          (m) =>
            `<button type="button" class="nyp-pm-mode-btn${curPm.mode === m.id ? ' is-active' : ''}${m.disabled ? ' is-disabled' : ''}" data-pm-mode="${m.id}"${m.disabled ? ' disabled title="模式 3 仅在「复用酒馆当前主模型连接」时可用；使用 OpenAI/Gemini/Vertex 副模型请选模式 1 或模式 2"' : ''}>
              <span class="nyp-pm-mode-title">${m.title}</span>
              <span class="nyp-pm-mode-sub">${m.sub}</span>
            </button>`
        )
        .join('');

      const normalizedActiveTarget =
        curPm.uploadedPresetJson && String(activeTarget).startsWith('uploaded:')
          ? '__uploaded__'
          : activeTarget;
      const dedupPresetNames = presetNames.filter((n) => {
        const sName = String(n || '').trim();
        if (!sName) return false;
        if (curPm.uploadedPresetJson && sName.startsWith('uploaded:')) return false;
        return true;
      });
      const inUseLabel = presetInfo.activeName
        ? `当前酒馆启用预设 (in_use · ${escapeHtml(presetInfo.activeName)})`
        : '当前酒馆启用预设 (in_use)';
      const presetOptsHtml = [
        `<option value="in_use"${normalizedActiveTarget === 'in_use' ? ' selected' : ''}>${inUseLabel}</option>`,
        ...dedupPresetNames.map(
          (n) => `<option value="${escapeHtml(n)}"${normalizedActiveTarget === n ? ' selected' : ''}>${escapeHtml(n)}</option>`
        ),
        curPm.uploadedPresetJson
          ? `<option value="__uploaded__"${normalizedActiveTarget === '__uploaded__' ? ' selected' : ''}>本地上传：${escapeHtml(curPm.uploadedPresetName || '自定义预设')}</option>`
          : '',
      ].join('');

      const selectedSet = new Set(curPm.selectedPresetPromptIds || []);
      const useAutoSelect = curPm.presetSelectionMode !== 'manual' && selectedSet.size === 0;
      const presetChecklistHtml =
        curPm.mode === 'st-preset-inherit'
          ? `<div class="nyp-pm-section">
              <div class="nyp-pm-sec-head">
                <span class="nyp-pm-sec-title">破限/NSFW 继承清单（${extracted.length} 条 · 已跳过状态栏/字数/文风/末尾预填）</span>
                <button type="button" class="nyp-pm-mini-btn" data-pm-act="reset-preset-pick">↺ 重置智能筛选</button>
              </div>
              ${
                extracted.length === 0
                  ? '<div class="nyp-api-pop-note">尚未读取到酒馆预设条目；可点击上方「📁 上传预设 JSON」导入任意 ST 预设文件。</div>'
                  : `<div class="nyp-pm-checklist">${extracted
                      .map((item) => {
                        const checked = useAutoSelect ? item.recommended : selectedSet.has(item.identifier);
                        const badgeCls = item.recommended
                          ? 'is-jade'
                          : item.skipReason
                            ? 'is-muted'
                            : '';
                        const badgeTxt = item.recommended
                          ? '破限·默认继承'
                          : item.skipReason || item.role;
                        return `<div class="nyp-pm-check-row">
                          <label>
                            <input type="checkbox" data-pm-preset-id="${escapeHtml(item.identifier)}"${checked ? ' checked' : ''} />
                            <span class="nyp-pm-check-name" title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</span>
                          </label>
                          <span class="nyp-pm-badge ${badgeCls}">${escapeHtml(badgeTxt)}</span>
                        </div>`;
                      })
                      .join('')}</div>`
              }
            </div>`
          : '';

      const mode3Html =
        curPm.mode === 'st-preset-native-pipeline'
          ? `<div class="nyp-pm-section">
              ${
                !isMode3Available
                  ? '<div class="nyp-api-pop-note" style="color:#f2a299;">⚠ 当前分神推演通道为外部独立接口，原生管线（模式 3）不会生效，实发时会自动按「模式 2 · 破限继承」组装。</div>'
                  : ''
              }
              <div class="nyp-api-pop-row is-inline">
                <span class="nyp-api-pop-lbl">携带最近历史消息条数</span>
                <input type="number" min="0" max="24" class="nyp-api-pop-inp" style="width:78px;" data-pm-field="nativeMaxChatHistory" value="${escapeHtml(curPm.nativeMaxChatHistory)}"${!isMode3Available ? ' disabled' : ''} />
              </div>
              <div class="nyp-api-pop-note">当前选择「当前启用预设」时走酒馆原生管线；选择其他命名预设时走只读隔离复现，绝不覆盖切换你的酒馆主预设。</div>
            </div>`
          : '';

      const presetSectionHtml =
        curPm.mode !== 'builtin-stack'
          ? `<div class="nyp-pm-section">
              <div class="nyp-pm-sec-head">
                <span class="nyp-pm-sec-title">酒馆预设源</span>
                <div class="nyp-pm-entry-ops">
                  <button type="button" class="nyp-pm-mini-btn" data-pm-act="refresh-presets">⟳ 刷新</button>
                  <button type="button" class="nyp-pm-mini-btn" data-pm-act="upload-preset">📁 上传预设 JSON</button>
                </div>
              </div>
              <select class="nyp-api-pop-sel" data-pm-field="presetTarget">${presetOptsHtml}</select>
              ${presetChecklistHtml}
              ${mode3Html}
            </div>`
          : '';

      const importPickerHtml = importPickerOpen
        ? `<div class="nyp-pm-editor">
            <div class="nyp-pm-sec-head">
              <span class="nyp-pm-sec-title">📥 从酒馆预设挑条目克隆导入</span>
              <button type="button" class="nyp-pm-mini-btn" data-pm-act="close-import-picker">关闭</button>
            </div>
            <div class="nyp-api-pop-combo">
              <select class="nyp-api-pop-sel" data-pm-field="importSourceTarget">${presetOptsHtml}</select>
              <button type="button" class="nyp-pm-mini-btn" data-pm-act="upload-preset">📁 上传预设</button>
            </div>
            ${
              extracted.length === 0
                ? '<div class="nyp-api-pop-note">当前所选预设暂无可导入条目，请切换预设或上传预设 JSON。</div>'
                : `<div class="nyp-pm-checklist">${extracted
                    .map(
                      (item) => `<div class="nyp-pm-check-row">
                        <label>
                          <input type="checkbox" data-pm-clone-id="${escapeHtml(item.identifier)}"${item.recommended ? ' checked' : ''} />
                          <span class="nyp-pm-check-name">${escapeHtml(item.name)}</span>
                        </label>
                        <span class="nyp-pm-badge ${item.recommended ? 'is-jade' : 'is-muted'}">${escapeHtml(item.recommended ? '破限推荐' : item.role)}</span>
                      </div>`
                    )
                    .join('')}</div>
                  <div class="nyp-api-pop-ops">
                    <button type="button" class="nyp-hud-btn is-api-active" data-pm-act="confirm-clone-import">确认克隆导入到条目栈</button>
                  </div>`
            }
          </div>`
        : '';

      const editorHtml = editingEntry
        ? `<div class="nyp-pm-editor" data-pm-editor-id="${escapeHtml(editingEntry.id)}">
            <div class="nyp-pm-sec-head">
              <span class="nyp-pm-sec-title">${isCreatingEntry ? '✦ 新增提示词条目' : `编辑条目：${escapeHtml(editingEntry.name)}`}</span>
              <button type="button" class="nyp-pm-mini-btn" data-pm-act="cancel-edit">取消</button>
            </div>
            <div class="nyp-api-pop-row">
              <span class="nyp-api-pop-lbl">条目名称</span>
              <input type="text" class="nyp-api-pop-inp" data-pm-ed="name" value="${escapeHtml(editingEntry.name)}" placeholder="如：专属破限指令 / 剧情文风补充" />
            </div>
            <div class="nyp-api-pop-grid2">
              <div class="nyp-api-pop-row">
                <span class="nyp-api-pop-lbl">角色 Role</span>
                <select class="nyp-api-pop-sel" data-pm-ed="role">
                  <option value="system"${editingEntry.role === 'system' ? ' selected' : ''}>system</option>
                  <option value="user"${editingEntry.role === 'user' ? ' selected' : ''}>user</option>
                  <option value="assistant"${editingEntry.role === 'assistant' ? ' selected' : ''}>assistant (慎用末尾预填)</option>
                </select>
              </div>
              <div class="nyp-api-pop-row">
                <span class="nyp-api-pop-lbl">作用域 Scope</span>
                <select class="nyp-api-pop-sel" data-pm-ed="scope">
                  <option value="extra"${editingEntry.scope === 'extra' || editingEntry.scope === 'extra-api' ? ' selected' : ''}>仅独立解析 API</option>
                  <option value="chat"${editingEntry.scope === 'chat' || editingEntry.scope === 'main-chat' ? ' selected' : ''}>仅主对话注入</option>
                  <option value="both"${editingEntry.scope === 'both' ? ' selected' : ''}>主对话 + 独立解析</option>
                </select>
              </div>
            </div>
            <div class="nyp-api-pop-grid2" data-pm-ed-pos-row style="${editingEntry.scope === 'extra' || editingEntry.scope === 'extra-api' ? 'display:none;' : ''}">
              <div class="nyp-api-pop-row">
                <span class="nyp-api-pop-lbl">插入位置</span>
                <select class="nyp-api-pop-sel" data-pm-ed="position">
                  <option value="system"${editingEntry.position === 'system' || editingEntry.position === 'relative' ? ' selected' : ''}>按序排列 (system/relative)</option>
                  <option value="in_chat"${editingEntry.position === 'in_chat' || editingEntry.position === 'at_depth' ? ' selected' : ''}>按深度插入 (@D)</option>
                </select>
              </div>
              <div class="nyp-api-pop-row">
                <span class="nyp-api-pop-lbl">@D 深度（0=最末）</span>
                <input type="number" min="0" max="20" class="nyp-api-pop-inp" data-pm-ed="depth" value="${escapeHtml(editingEntry.depth ?? 1)}" />
              </div>
            </div>
            <div class="nyp-api-pop-note" data-pm-ed-extra-order-note style="${editingEntry.scope === 'extra' || editingEntry.scope === 'extra-api' ? '' : 'display:none;'}">分神推演条目按列表从上到下顺序发送，无需设置 @D 深度（仅「随卷直出」主对话注入时生效）。</div>
            <div class="nyp-api-pop-row">
              <span class="nyp-api-pop-lbl">一键插入实时宏</span>
              <div class="nyp-api-pop-chips">
                ${PROMPT_MANAGER_MACROS.map(
                  (m) =>
                    `<button type="button" class="nyp-api-chip" data-pm-macro="${escapeHtml(m.key)}" title="${escapeHtml(m.desc)}">${escapeHtml(m.key)}</button>`
                ).join('')}
              </div>
            </div>
            <div class="nyp-api-pop-row">
              <span class="nyp-api-pop-lbl">提示词正文</span>
              <textarea class="nyp-api-pop-ta" data-pm-ed="content" placeholder="支持 {{s012_auto_protocol}}、{{latest_mes}} 等实时宏...">${escapeHtml(editingEntry.content || '')}</textarea>
            </div>
            <div class="nyp-api-pop-ops">
              <button type="button" class="nyp-hud-btn is-api-active" data-pm-act="save-entry">保存条目</button>
              <button type="button" class="nyp-hud-btn" data-pm-act="cancel-edit">取消</button>
            </div>
          </div>`
        : '';

      const entriesHtml = curPm.entries
        .map((entry, idx) => {
          const scopeLbl =
            entry.scope === 'both'
              ? '双向'
              : entry.scope === 'chat' || entry.scope === 'main-chat'
                ? '主对话'
                : '独立解析';
          const posLbl =
            entry.position === 'in_chat' || entry.position === 'at_depth'
              ? `@D${entry.depth}`
              : '顺序';
          return `<div class="nyp-pm-entry${entry.enabled ? '' : ' is-disabled'}">
            <div class="nyp-pm-entry-row1">
              <div class="nyp-pm-entry-left">
                <input type="checkbox" data-pm-toggle-id="${escapeHtml(entry.id)}"${entry.enabled ? ' checked' : ''} />
                <span class="nyp-pm-entry-name" title="${escapeHtml(entry.name)}">${escapeHtml(entry.name)}</span>
              </div>
              <div class="nyp-pm-entry-ops">
                <button type="button" class="nyp-pm-mini-btn" data-pm-move="${escapeHtml(entry.id)}:-1"${idx === 0 ? ' disabled' : ''} title="上移">↑</button>
                <button type="button" class="nyp-pm-mini-btn" data-pm-move="${escapeHtml(entry.id)}:1"${idx === curPm.entries.length - 1 ? ' disabled' : ''} title="下移">↓</button>
                <button type="button" class="nyp-pm-mini-btn" data-pm-edit="${escapeHtml(entry.id)}">编辑</button>
                <button type="button" class="nyp-pm-mini-btn" data-pm-del="${escapeHtml(entry.id)}"${entry.isCore ? ' disabled title="核心协议条目不可删除，可关闭或恢复默认"' : ' title="删除条目"'}>删</button>
              </div>
            </div>
            <div class="nyp-pm-entry-row2">
              <span class="nyp-pm-meta-tag is-jade">${escapeHtml(entry.role)}</span>
              <span class="nyp-pm-meta-dot">·</span>
              <span class="nyp-pm-meta-tag is-gold">${scopeLbl}</span>
              <span class="nyp-pm-meta-dot">·</span>
              <span class="nyp-pm-meta-tag">${posLbl}</span>
              ${entry.isCore ? '<span class="nyp-pm-meta-dot">·</span><span class="nyp-pm-meta-tag is-warn">核心协议</span>' : ''}
            </div>
          </div>`;
        })
        .join('');

      let previewHtml = '';
      if (previewOpen && typeof hostAdapter.previewAssembledPrompts === 'function') {
        const liveFormApi = readFormConfig();
        const pv = hostAdapter.previewAssembledPrompts({
          promptManager: curPm,
          provider: liveFormApi.provider,
          target: previewTarget,
        });
        previewHtml = `<div class="nyp-pm-section">
          <div class="nyp-pm-sec-head">
            <span class="nyp-pm-sec-title">👁 实发报文预览 · ${escapeHtml(pv.summary || '')}</span>
            <div class="nyp-pm-entry-ops">
              <button type="button" class="nyp-pm-mini-btn" data-pm-preview-target="extra-api">${previewTarget === 'extra-api' ? '● ' : ''}独立解析</button>
              <button type="button" class="nyp-pm-mini-btn" data-pm-preview-target="main-chat">${previewTarget === 'main-chat' ? '● ' : ''}主对话注入</button>
              <button type="button" class="nyp-pm-mini-btn" data-pm-act="toggle-preview">收起</button>
            </div>
          </div>
          <div class="nyp-api-pop-note">总字符：${pv.charCount || 0} · 估算 Token：~${pv.estimatedTokens || 0}${pv.endedWithModelTurn ? ' · ⚠ 当前以 model/assistant 结尾（新版 Gemini/Vertex 思考模型将自动降级防 400）' : ' · ✓ 以 user 收尾（兼容 Gemini 3.6+/4 与 Vertex AI）'}</div>
          <pre class="nyp-pm-preview-box">${escapeHtml(pv.formattedText || '(空)')}</pre>
        </div>`;
      }

      const allRegisteredWidgets = listL2Widgets({ side: 'all' });
      const liveSnapForPm = hostAdapter.getSnapshot?.() || snap || {};
      const debugUnlockNow = getL2WidgetDebugForceUnlock();
      const registeredIdSet = new Set(allRegisteredWidgets.map((w) => w.id));
      const allLazyStatuses = hostAdapter.getLazyWidgetStatuses?.() || [];
      const dormantLazyWidgets = allLazyStatuses.filter(
        (item) => item && item.id && !registeredIdSet.has(item.id)
      );
      const dormantIdSet = new Set(dormantLazyWidgets.map((item) => item.id));
      const orphanedWidgetIds = Object.keys(curPm.widgetPrompts || {}).filter(
        (wid) => wid && !registeredIdSet.has(wid) && !dormantIdSet.has(wid)
      );
      const totalWidgetsCount = allRegisteredWidgets.length + dormantLazyWidgets.length;

      const subTabsHtml = `<div class="nyp-pm-subtabs" role="tablist" aria-label="提示词视图切换">
        <button type="button" class="nyp-pm-subtab${pmSubView === 'core' ? ' is-active' : ''}" data-pm-subview="core" role="tab" aria-selected="${pmSubView === 'core' ? 'true' : 'false'}">📜 核心底座管线 (${curPm.entries.length})</button>
        <button type="button" class="nyp-pm-subtab${pmSubView === 'widgets' ? ' is-active' : ''}" data-pm-subview="widgets" role="tab" aria-selected="${pmSubView === 'widgets' ? 'true' : 'false'}">🧩 插件独立提示词 (${totalWidgetsCount})</button>
      </div>`;

      const renderWidgetsSubView = () => {
        if (
          allRegisteredWidgets.length === 0 &&
          dormantLazyWidgets.length === 0 &&
          orphanedWidgetIds.length === 0
        ) {
          return `<div class="nyp-pm-wempty">
            当前尚未挂载任何外部 L2 二级菜单插件。<br/>
            在酒馆扩展目录或工坊「🧩 二级菜单组件挂载仓」载入任意 <code>.js</code> 插件后，即可在此统一编辑其专属提示词、触发时机、注入方式与动态宏。
          </div>`;
        }

        const widgetCardsHtml = allRegisteredWidgets
          .map((w) => {
            const eff = resolveEffectiveWidgetPromptConfig(w, curPm);
            const unlocked = isL2WidgetUnlocked(w, liveSnapForPm.statData || {}, {
              debugForceUnlock: debugUnlockNow,
              side: 'prompt',
            });
            const pendingCount = getWidgetPendingBuffer(w.id).length;
            const isEditingThis = editingWidgetId === w.id;
            const isPreviewingThis = previewWidgetId === w.id;
            const originLabel =
              eff.isUserModified
                ? '已自定义'
                : eff.origin === 'promptSpec'
                  ? '契约默认'
                  : eff.origin === 'legacy'
                    ? '旧版兼容'
                    : '纯前端可自建';
            const originCls = eff.isUserModified
              ? 'is-gold'
              : eff.origin === 'promptSpec'
                ? 'is-jade'
                : 'is-muted';
            const isAllMode = w.matchMode === 'all';
            const gateJoiner = isAllMode ? ' + ' : ' / ';
            const gatePrefix = isAllMode ? '全满足：' : '';
            const dynamicTag = typeof w.canShow === 'function' ? ' · 动态裁剪' : '';
            const gateText =
              w.matchFortunes.length === 0
                ? `常驻解锁${dynamicTag}`
                : unlocked
                  ? `已解锁（${gatePrefix}${w.matchFortunes.join(gateJoiner)}）${dynamicTag}`
                  : `未解锁（需${gatePrefix}${w.matchFortunes.join(gateJoiner)}）${dynamicTag}`;
            const gateCls = unlocked ? 'is-jade' : 'is-warn';
            const triggerLabel = eff.triggerMode === 'on_demand' ? '有动作触发(闲置0Tok)' : '门控解锁每轮生效';
            const injectLabel =
              eff.injectMode === 'standalone_depth'
                ? `独立@D${eff.depth}·${eff.scope === 'chat' ? '随卷直出' : eff.scope === 'extra' ? '分神推演' : '双端'}`
                : '随天机合卷输出';

            const editorBlock = isEditingThis
              ? `<div class="nyp-pm-weditor" data-pm-weditor="${escapeHtml(w.id)}">
                  <div class="nyp-api-pop-grid2">
                    <div class="nyp-api-pop-row">
                      <span class="nyp-pm-weditor-lbl">触发时机</span>
                      <select class="nyp-api-pop-sel" data-pm-wed="triggerMode">
                        <option value="on_demand"${eff.triggerMode === 'on_demand' ? ' selected' : ''}>有待结算动作 / 即时请求时注入（平时 0 额外消耗）</option>
                        <option value="when_unlocked"${eff.triggerMode === 'when_unlocked' ? ' selected' : ''}>门控解锁即每轮自动注入</option>
                      </select>
                    </div>
                    <div class="nyp-api-pop-row">
                      <span class="nyp-pm-weditor-lbl">注入方式</span>
                      <select class="nyp-api-pop-sel" data-pm-wed="injectMode">
                        <option value="protocol_merge"${eff.injectMode === 'protocol_merge' ? ' selected' : ''}>随天机合卷输出（合并进统一洞察 · 推荐）</option>
                        <option value="standalone_depth"${eff.injectMode === 'standalone_depth' ? ' selected' : ''}>独立按 @D 深度插入</option>
                      </select>
                    </div>
                  </div>
                  <div class="nyp-api-pop-grid2" data-pm-wed-standalone-row style="${eff.injectMode === 'standalone_depth' ? '' : 'display:none;'}">
                    <div class="nyp-api-pop-row">
                      <span class="nyp-pm-weditor-lbl">通道作用域 (Scope)</span>
                      <select class="nyp-api-pop-sel" data-pm-wed="scope">
                        <option value="both"${eff.scope === 'both' ? ' selected' : ''}>主对话 + 独立解析双端</option>
                        <option value="chat"${eff.scope === 'chat' ? ' selected' : ''}>仅主对话注入</option>
                        <option value="extra"${eff.scope === 'extra' ? ' selected' : ''}>仅独立解析 API</option>
                      </select>
                    </div>
                    <div class="nyp-api-pop-row">
                      <span class="nyp-pm-weditor-lbl">角色 Role · @D 深度</span>
                      <div style="display:grid;grid-template-columns:1fr 78px;gap:6px;">
                        <select class="nyp-api-pop-sel" data-pm-wed="role">
                          <option value="system"${eff.role === 'system' ? ' selected' : ''}>system</option>
                          <option value="user"${eff.role === 'user' ? ' selected' : ''}>user</option>
                        </select>
                        <input type="number" min="0" max="20" class="nyp-api-pop-inp" data-pm-wed="depth" value="${escapeHtml(eff.depth)}" />
                      </div>
                    </div>
                  </div>
                  <div class="nyp-api-pop-row">
                    <span class="nyp-pm-weditor-lbl">回传 JSON Schema 提示（可通过 <code>{{widget_schema}}</code> 引用）</span>
                    <input type="text" class="nyp-api-pop-inp" data-pm-wed="schemaHint" value="${escapeHtml(eff.schemaHint || '')}" placeholder='如：{"replies":[{"from":"...","text":"..."}]}' />
                  </div>
                  <div class="nyp-api-pop-row">
                    <span class="nyp-pm-weditor-lbl">一键插入插件专属宏 &amp; 全局状态宏</span>
                    <div class="nyp-pm-wmacro-bar">
                      ${WIDGET_PROMPT_LIVE_MACROS.map(
                        (m) =>
                          `<button type="button" class="nyp-pm-wmacro-btn" data-pm-wmacro="${escapeHtml(m.key)}" title="${escapeHtml(m.desc)}">${escapeHtml(m.key)}</button>`
                      ).join('')}
                      ${PROMPT_MANAGER_MACROS.map(
                        (m) =>
                          `<button type="button" class="nyp-pm-wmacro-btn is-global" data-pm-wmacro="${escapeHtml(m.key)}" title="${escapeHtml(m.desc)}">${escapeHtml(m.key)}</button>`
                      ).join('')}
                    </div>
                  </div>
                  <div class="nyp-api-pop-row">
                    <span class="nyp-pm-weditor-lbl">插件独立提示词正文</span>
                    <textarea class="nyp-pm-weditor-ta" data-pm-wed="content" placeholder="编写该插件的专属指令，可使用 {{widget_context}}、{{widget_pending}}、{{widget_schema}} 等动态宏...">${escapeHtml(eff.content || '')}</textarea>
                  </div>
                  <div class="nyp-pm-weditor-note">
                    宿主路由保底：在「随天机合卷输出」与「免推楼层即时推演」通道下，宿主会自动在外层附加 <code>l2Widgets["${escapeHtml(w.id)}"]</code> 路由归属头，你可放心改写律令正文而不会破坏回包落盘。
                  </div>
                  <div class="nyp-api-pop-ops">
                    <button type="button" class="nyp-pm-wbtn is-primary" data-pm-wact="save:${escapeHtml(w.id)}">保存该插件提示词</button>
                    <button type="button" class="nyp-pm-wbtn" data-pm-wact="cancel">取消</button>
                  </div>
                </div>`
              : '';

            let widgetPreviewBlock = '';
            if (isPreviewingThis && typeof hostAdapter.previewAssembledPrompts === 'function') {
              const liveFormApi = readFormConfig();
              const wpv = hostAdapter.previewAssembledPrompts({
                promptManager: curPm,
                provider: liveFormApi.provider,
                target: widgetPreviewChannel,
                widgetId: w.id,
              });
              widgetPreviewBlock = `<div class="nyp-pm-wpreview">
                <div class="nyp-pm-wpreview-head">
                  <span>👁 实发预览 · ${escapeHtml(w.title)}</span>
                  <div class="nyp-pm-wops">
                    <button type="button" class="nyp-pm-wbtn${widgetPreviewChannel === 'immediate' ? ' is-active' : ''}" data-pm-wpv-ch="immediate">即时请求</button>
                    <button type="button" class="nyp-pm-wbtn${widgetPreviewChannel === 'extra-api' ? ' is-active' : ''}" data-pm-wpv-ch="extra-api">独立解析</button>
                    <button type="button" class="nyp-pm-wbtn${widgetPreviewChannel === 'main-chat' ? ' is-active' : ''}" data-pm-wpv-ch="main-chat">主对话</button>
                    <button type="button" class="nyp-pm-wbtn" data-pm-wact="close-preview">收起</button>
                  </div>
                </div>
                <div class="nyp-pm-wpreview-meta">
                  ${escapeHtml(wpv.summary || '')} · 实发 Token：~${wpv.estimatedTokens || 0}${wpv.isIdleZeroToken ? `（模拟激活约 ~${wpv.simulatedTokens || 0} Token）` : ''}
                </div>
                <pre class="nyp-pm-wpreview-pre">${escapeHtml(wpv.formattedText || '(空)')}</pre>
              </div>`;
            }

            return `<div class="nyp-pm-wcard${eff.enabled ? '' : ' is-disabled'}${isEditingThis ? ' is-editing' : ''}" data-pm-wcard="${escapeHtml(w.id)}">
              <div class="nyp-pm-whead">
                <div class="nyp-pm-whead-left">
                  <input type="checkbox" data-pm-wtoggle="${escapeHtml(w.id)}"${eff.enabled ? ' checked' : ''} title="启用/停用该插件的提示词注入" />
                  <span class="nyp-pm-wtitle">${escapeHtml(w.icon || '◈')} ${escapeHtml(w.title)}</span>
                  <span class="nyp-pm-wid">${escapeHtml(w.id)}</span>
                </div>
                <div class="nyp-pm-wops">
                  <button type="button" class="nyp-pm-wbtn" data-pm-wact="toggle-trigger:${escapeHtml(w.id)}" title="快速切换触发策略">${eff.triggerMode === 'on_demand' ? '按需触发' : '常驻门控'}</button>
                  <button type="button" class="nyp-pm-wbtn${isEditingThis ? ' is-active' : ''}" data-pm-wact="edit:${escapeHtml(w.id)}">${isEditingThis ? '收起编辑' : '编辑'}</button>
                  <button type="button" class="nyp-pm-wbtn${isPreviewingThis ? ' is-active' : ''}" data-pm-wact="preview:${escapeHtml(w.id)}">👁 预览</button>
                  <button type="button" class="nyp-pm-wbtn" data-pm-wact="reset:${escapeHtml(w.id)}"${eff.isUserModified ? '' : ' disabled title="当前已是插件默认配置"'}>↺ 恢复默认</button>
                </div>
              </div>
              <div class="nyp-pm-wmeta">
                <span class="nyp-pm-wmeta-txt ${gateCls}">${escapeHtml(gateText)}</span>
                <span class="nyp-pm-wmeta-sep">·</span>
                <span class="nyp-pm-wmeta-txt ${originCls}">${escapeHtml(originLabel)}</span>
                <span class="nyp-pm-wmeta-sep">·</span>
                <span class="nyp-pm-wmeta-txt">${escapeHtml(triggerLabel)}</span>
                <span class="nyp-pm-wmeta-sep">·</span>
                <span class="nyp-pm-wmeta-txt">${escapeHtml(injectLabel)}</span>
                ${pendingCount > 0 ? `<span class="nyp-pm-wmeta-sep">·</span><span class="nyp-pm-wmeta-txt is-gold">待结算 ${pendingCount} 项</span>` : ''}
              </div>
              ${editorBlock}
              ${widgetPreviewBlock}
            </div>`;
          })
          .join('');

        const dormantCardsHtml =
          dormantLazyWidgets.length > 0
            ? dormantLazyWidgets
                .map((item) => {
                  const isLoading = item.state === 'loading';
                  const isErr = item.state === 'error';
                  const badgeTxt = isLoading
                    ? '下载中…'
                    : isErr
                      ? '拉取失败'
                      : '休眠省流（未加载脚本）';
                  const badgeCls = isLoading ? 'is-gold' : isErr ? 'is-warn' : 'is-muted';
                  const gateJoiner = item.matchMode === 'all' ? ' + ' : ' / ';
                  const gateTxt =
                    Array.isArray(item.matchFortunes) && item.matchFortunes.length > 0
                      ? `门控：${item.matchFortunes.join(gateJoiner)}`
                      : '常驻组件';
                  return `<div class="nyp-pm-wcard is-dormant" data-pm-wdormant="${escapeHtml(item.id)}">
                    <div class="nyp-pm-whead">
                      <div class="nyp-pm-whead-left">
                        <span class="nyp-pm-wtitle">${escapeHtml(item.icon || '◈')} ${escapeHtml(item.title || item.id)}</span>
                        <span class="nyp-pm-wid">${escapeHtml(item.id)} · v${escapeHtml(item.version || '1.0.0')}</span>
                      </div>
                      <div class="nyp-pm-wops">
                        <button type="button" class="nyp-pm-wbtn is-primary" data-pm-wact="wake-lazy:${escapeHtml(item.id)}"${isLoading ? ' disabled' : ''}>${isLoading ? '加载中…' : '⚡ 唤醒并检视提示词'}</button>
                      </div>
                    </div>
                    <div class="nyp-pm-wmeta">
                      <span class="nyp-pm-wmeta-txt ${badgeCls}">${escapeHtml(badgeTxt)}</span>
                      <span class="nyp-pm-wmeta-sep">·</span>
                      <span class="nyp-pm-wmeta-txt">${escapeHtml(gateTxt)}</span>
                      ${isErr && item.error ? `<span class="nyp-pm-wmeta-sep">·</span><span class="nyp-pm-wmeta-txt is-warn">${escapeHtml(item.error)}</span>` : ''}
                    </div>
                  </div>`;
                })
                .join('')
            : '';

        const orphanedHtml =
          orphanedWidgetIds.length > 0
            ? `<div class="nyp-pm-worp">
                <div>已导入但当前未安装的插件预设（装入对应 <code>.js</code> 插件后自动匹配生效）：</div>
                ${orphanedWidgetIds
                  .map(
                    (wid) => `<div class="nyp-pm-worp-row">
                      <span><code>${escapeHtml(wid)}</code> · ${curPm.widgetPrompts[wid]?.triggerMode === 'when_unlocked' ? '门控即生效' : '按需触发'}</span>
                      <button type="button" class="nyp-pm-wbtn" data-pm-wact="remove-orphan:${escapeHtml(wid)}">移除记录</button>
                    </div>`
                  )
                  .join('')}
              </div>`
            : '';

        return `<div class="nyp-pm-wlist">${widgetCardsHtml}${dormantCardsHtml}</div>${orphanedHtml}`;
      };

      const coreSubViewHtml = `
        <div class="nyp-pm-modes">${modeCardsHtml}</div>
        <label class="nyp-api-pop-lbl">
          <input type="checkbox" data-pm-field="suppressMainCoreWhenExtraEnabled"${curPm.suppressMainCoreWhenExtraEnabled !== false ? ' checked' : ''} />
          启用独立 API 时自动抑制主对话核心协议（保留你自建的主对话自定义条目与插件独立深度条目）
        </label>
        ${presetSectionHtml}
        <div class="nyp-pm-section">
          <div class="nyp-pm-sec-head">
            <span class="nyp-pm-sec-title">提示词条目栈（${curPm.entries.length} 条）</span>
            <div class="nyp-pm-entry-ops">
              <button type="button" class="nyp-pm-mini-btn" data-pm-act="add-entry">+ 新增</button>
              <button type="button" class="nyp-pm-mini-btn" data-pm-act="open-import-picker">📥 从预设挑条目</button>
              <button type="button" class="nyp-pm-mini-btn" data-pm-act="reset-core">↺ 恢复默认核心</button>
            </div>
          </div>
          ${importPickerHtml}
          ${editorHtml}
          <div class="nyp-pm-entry-list">${entriesHtml}</div>
        </div>
      `;

      promptsPanelEl.innerHTML = `
        ${subTabsHtml}
        ${pmSubView === 'widgets' ? renderWidgetsSubView() : coreSubViewHtml}
        <input type="file" accept=".json,application/json" style="display:none" data-pm-file="upload" />
        ${previewHtml}
      `;
      if (footPreviewBtn) {
        footPreviewBtn.textContent = previewOpen ? '👁 收起预览内容' : '👁 预览实发内容';
      }
      if (apiPopoverActiveTab === 'prompts' && pmStatusMsg) {
        setPopStatus(pmStatusMsg, pmStatusIsErr);
      }
    };

    renderPromptsTab();

    // Prompt tab change & click delegation
    promptsPanelEl?.addEventListener('change', async (ev) => {
      ev.stopPropagation();
      const t = ev.target;
      if (!t) return;
      if (t.matches('[data-pm-file="upload"]')) {
        const file = t.files?.[0];
        if (!file) return;
        try {
          const text = await file.text();
          const parsedObj = JSON.parse(text);
          const res = hostAdapter.importTavernPresetObject?.(parsedObj, file.name.replace(/\.json$/i, ''));
          if (res?.ok && res.config) {
            curPm = normalizePromptManagerConfig(res.config);
            pmStatusMsg =
              res.kind === 'st-preset'
                ? `已导入酒馆预设「${res.presetName}」（${res.entryCount || 0} 条，零密钥）`
                : `已导入提示词配置（共 ${curPm.entries.length} 条）`;
            pmStatusIsErr = false;
          } else {
            pmStatusMsg = res?.error || '未能识别该 JSON 文件格式';
            pmStatusIsErr = true;
          }
          renderPromptsTab();
        } catch (err) {
          pmStatusMsg = `JSON 解析失败：${err?.message || '格式错误'}`;
          pmStatusIsErr = true;
          renderPromptsTab();
        } finally {
          t.value = '';
        }
        return;
      }
      if (t.matches('[data-pm-field="suppressMainCoreWhenExtraEnabled"]')) {
        persistPm({ ...curPm, suppressMainCoreWhenExtraEnabled: Boolean(t.checked) }, '已更新主对话核心协议自动抑制策略');
      } else if (t.matches('[data-pm-field="presetTarget"]') || t.matches('[data-pm-field="importSourceTarget"]')) {
        persistPm({ ...curPm, presetTarget: String(t.value || 'in_use'), selectedPresetPromptIds: [] }, `已切换预设源：${t.value}`);
      } else if (t.matches('[data-pm-field="nativeMaxChatHistory"]')) {
        const v = Math.max(0, Math.min(24, Math.round(Number(t.value) || 0)));
        persistPm({ ...curPm, nativeMaxChatHistory: v }, `原生管线历史消息数已设为 ${v}`);
      } else if (t.matches('[data-pm-toggle-id]')) {
        const id = t.getAttribute('data-pm-toggle-id');
        const nextEntries = curPm.entries.map((e) => (e.id === id ? { ...e, enabled: Boolean(t.checked) } : e));
        persistPm({ ...curPm, entries: nextEntries });
      } else if (t.matches('[data-pm-preset-id]')) {
        const checkedIds = Array.from(promptsPanelEl.querySelectorAll('[data-pm-preset-id]:checked'))
          .map((inp) => inp.getAttribute('data-pm-preset-id'))
          .filter(Boolean);
        persistPm(
          { ...curPm, presetSelectionMode: 'manual', selectedPresetPromptIds: checkedIds },
          checkedIds.length > 0
            ? `已自定义勾选 ${checkedIds.length} 条破限/预设条目`
            : '已手动取消全部预设继承条目（0 条）'
        );
      } else if (t.matches('[data-pm-ed="scope"]')) {
        const editorEl = t.closest?.('[data-pm-editor-id]');
        const isExtraOnly = t.value === 'extra' || t.value === 'extra-api';
        const posRow = editorEl?.querySelector?.('[data-pm-ed-pos-row]');
        const noteEl = editorEl?.querySelector?.('[data-pm-ed-extra-order-note]');
        if (posRow) posRow.style.display = isExtraOnly ? 'none' : '';
        if (noteEl) noteEl.style.display = isExtraOnly ? '' : 'none';
      } else if (t.matches('[data-pm-wtoggle]')) {
        const wid = String(t.getAttribute('data-pm-wtoggle') || '').trim();
        const w = getL2Widget(wid);
        if (w) {
          const eff = resolveEffectiveWidgetPromptConfig(w, curPm);
          const nextMap = {
            ...(curPm.widgetPrompts || {}),
            [wid]: { ...eff, enabled: Boolean(t.checked), isUserModified: true },
          };
          persistPm(
            { ...curPm, widgetPrompts: nextMap },
            `已${t.checked ? '启用' : '停用'}插件「${w.title}」的独立提示词`
          );
        }
      } else if (t.matches('[data-pm-wed="injectMode"]')) {
        const editorEl = t.closest?.('[data-pm-weditor]');
        const standaloneRow = editorEl?.querySelector?.('[data-pm-wed-standalone-row]');
        if (standaloneRow) {
          standaloneRow.style.display = t.value === 'standalone_depth' ? '' : 'none';
        }
      }
    });

    promptsPanelEl?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const subBtn = ev.target.closest?.('[data-pm-subview]');
      if (subBtn) {
        pmSubView = subBtn.getAttribute('data-pm-subview') === 'widgets' ? 'widgets' : 'core';
        renderPromptsTab();
        return;
      }
      const wMacroBtn = ev.target.closest?.('[data-pm-wmacro]');
      if (wMacroBtn) {
        const macro = wMacroBtn.getAttribute('data-pm-wmacro') || '';
        const editorEl = wMacroBtn.closest?.('[data-pm-weditor]');
        const ta = editorEl?.querySelector?.('[data-pm-wed="content"]');
        if (ta && macro) {
          const start = ta.selectionStart ?? ta.value.length;
          const end = ta.selectionEnd ?? ta.value.length;
          ta.value = `${ta.value.slice(0, start)}${macro}${ta.value.slice(end)}`;
          ta.focus();
          ta.setSelectionRange(start + macro.length, start + macro.length);
        }
        return;
      }
      const wPvChBtn = ev.target.closest?.('[data-pm-wpv-ch]');
      if (wPvChBtn) {
        const ch = wPvChBtn.getAttribute('data-pm-wpv-ch') || 'immediate';
        widgetPreviewChannel = ch === 'main-chat' || ch === 'extra-api' ? ch : 'immediate';
        renderPromptsTab();
        return;
      }
      const wActBtn = ev.target.closest?.('[data-pm-wact]');
      if (wActBtn && !wActBtn.disabled) {
        const rawAct = String(wActBtn.getAttribute('data-pm-wact') || '');
        const sepIdx = rawAct.indexOf(':');
        const wAct = sepIdx >= 0 ? rawAct.slice(0, sepIdx) : rawAct;
        const wid = sepIdx >= 0 ? rawAct.slice(sepIdx + 1) : '';
        if (wAct === 'edit') {
          editingWidgetId = editingWidgetId === wid ? null : wid;
          renderPromptsTab();
          return;
        }
        if (wAct === 'cancel') {
          editingWidgetId = null;
          renderPromptsTab();
          return;
        }
        if (wAct === 'preview') {
          previewWidgetId = previewWidgetId === wid ? null : wid;
          renderPromptsTab();
          return;
        }
        if (wAct === 'close-preview') {
          previewWidgetId = null;
          renderPromptsTab();
          return;
        }
        if (wAct === 'toggle-trigger' && wid) {
          const w = getL2Widget(wid);
          if (w) {
            const eff = resolveEffectiveWidgetPromptConfig(w, curPm);
            const nextTrigger = eff.triggerMode === 'on_demand' ? 'when_unlocked' : 'on_demand';
            const nextMap = {
              ...(curPm.widgetPrompts || {}),
              [wid]: { ...eff, triggerMode: nextTrigger, isUserModified: true },
            };
            persistPm(
              { ...curPm, widgetPrompts: nextMap },
              `插件「${w.title}」已切换为${nextTrigger === 'on_demand' ? '按需触发（闲置 0 Token）' : '门控解锁每轮生效'}`
            );
          }
          return;
        }
        if (wAct === 'save' && wid) {
          const editorEl = promptsPanelEl.querySelector(`[data-pm-weditor="${cssAttrEscape(wid)}"]`);
          const w = getL2Widget(wid);
          if (editorEl && w) {
            const eff = resolveEffectiveWidgetPromptConfig(w, curPm);
            const triggerMode = String(editorEl.querySelector('[data-pm-wed="triggerMode"]')?.value || eff.triggerMode);
            const injectMode = String(editorEl.querySelector('[data-pm-wed="injectMode"]')?.value || eff.injectMode);
            const scope = String(editorEl.querySelector('[data-pm-wed="scope"]')?.value || eff.scope);
            const role = String(editorEl.querySelector('[data-pm-wed="role"]')?.value || eff.role);
            const depth = Math.max(0, Math.min(20, Math.round(Number(editorEl.querySelector('[data-pm-wed="depth"]')?.value) || 0)));
            const schemaHint = String(editorEl.querySelector('[data-pm-wed="schemaHint"]')?.value || '');
            const content = String(editorEl.querySelector('[data-pm-wed="content"]')?.value || '');
            const nextEnabled =
              !eff.isUserModified && eff.origin === 'none' && content.trim().length > 0
                ? true
                : eff.enabled !== false;
            const nextMap = {
              ...(curPm.widgetPrompts || {}),
              [wid]: {
                enabled: nextEnabled,
                triggerMode,
                injectMode,
                scope,
                role,
                depth,
                schemaHint,
                content,
                isUserModified: true,
              },
            };
            editingWidgetId = null;
            persistPm({ ...curPm, widgetPrompts: nextMap }, `已保存插件「${w.title}」的独立提示词配置`);
          }
          return;
        }
        if (wAct === 'reset' && wid) {
          const next =
            typeof hostAdapter.resetWidgetPrompt === 'function'
              ? hostAdapter.resetWidgetPrompt(wid)
              : resetWidgetPromptToDefault(curPm, wid);
          editingWidgetId = null;
          persistPm(next, `已将插件「${getL2Widget(wid)?.title || wid}」恢复为默认提示词契约`);
          return;
        }
        if (wAct === 'wake-lazy' && wid) {
          wActBtn.disabled = true;
          wActBtn.textContent = '加载中…';
          setPopStatus(`正在按需唤醒插件「${wid}」并载入提示词契约…`, false);
          void Promise.resolve(hostAdapter.wakeLazyWidgetById?.(wid, { forceReload: false }))
            .then((res) => {
              if (res?.ok) {
                editingWidgetId = wid;
                pmStatusMsg = `已唤醒插件「${getL2Widget(wid)?.title || wid}」，可直接编辑其独立提示词`;
                pmStatusIsErr = false;
                void refresh(true);
              } else {
                pmStatusMsg = `唤醒插件「${wid}」失败：${res?.error || '模块未找到或网络受限'}`;
                pmStatusIsErr = true;
              }
              renderCloudL2Box(false);
              renderPromptsTab();
            })
            .catch((err) => {
              pmStatusMsg = `唤醒插件「${wid}」异常：${err?.message || '未知错误'}`;
              pmStatusIsErr = true;
              renderPromptsTab();
            });
          return;
        }
        if (wAct === 'remove-orphan' && wid) {
          const nextMap = { ...(curPm.widgetPrompts || {}) };
          delete nextMap[wid];
          persistPm({ ...curPm, widgetPrompts: nextMap }, `已移除未安装插件预设「${wid}」`);
          return;
        }
      }
      const modeBtn = ev.target.closest?.('[data-pm-mode]');
      if (modeBtn) {
        const mode = modeBtn.getAttribute('data-pm-mode');
        persistPm({ ...curPm, mode }, `已切换提示词模式：${mode}`);
        return;
      }
      const macroBtn = ev.target.closest?.('[data-pm-macro]');
      if (macroBtn) {
        const macro = macroBtn.getAttribute('data-pm-macro') || '';
        const ta = promptsPanelEl.querySelector('[data-pm-ed="content"]');
        if (ta && macro) {
          const start = ta.selectionStart ?? ta.value.length;
          const end = ta.selectionEnd ?? ta.value.length;
          ta.value = `${ta.value.slice(0, start)}${macro}${ta.value.slice(end)}`;
          ta.focus();
          ta.setSelectionRange(start + macro.length, start + macro.length);
        }
        return;
      }
      const moveBtn = ev.target.closest?.('[data-pm-move]');
      if (moveBtn) {
        const [id, dirStr] = String(moveBtn.getAttribute('data-pm-move') || '').split(':');
        const dir = Number(dirStr) || 0;
        const idx = curPm.entries.findIndex((e) => e.id === id);
        const swapIdx = idx + dir;
        if (idx >= 0 && swapIdx >= 0 && swapIdx < curPm.entries.length) {
          const next = [...curPm.entries];
          const [moved] = next.splice(idx, 1);
          next.splice(swapIdx, 0, moved);
          persistPm({ ...curPm, entries: next });
        }
        return;
      }
      const editBtn = ev.target.closest?.('[data-pm-edit]');
      if (editBtn) {
        isCreatingEntry = false;
        editingEntryId = editBtn.getAttribute('data-pm-edit') || null;
        renderPromptsTab();
        return;
      }
      const delBtn = ev.target.closest?.('[data-pm-del]');
      if (delBtn && !delBtn.disabled) {
        const id = delBtn.getAttribute('data-pm-del');
        const target = curPm.entries.find((e) => e.id === id);
        if (target && !target.isCore) {
          persistPm({ ...curPm, entries: curPm.entries.filter((e) => e.id !== id) }, `已删除条目「${target.name}」`);
        }
        return;
      }
      const pvBtn = ev.target.closest?.('[data-pm-preview-target]');
      if (pvBtn) {
        previewTarget = pvBtn.getAttribute('data-pm-preview-target') || 'extra-api';
        previewOpen = true;
        renderPromptsTab();
        return;
      }
      const actBtn = ev.target.closest?.('[data-pm-act]');
      if (!actBtn) return;
      const act = actBtn.getAttribute('data-pm-act');
      if (act === 'add-entry') {
        editingEntryId = null;
        isCreatingEntry = true;
        renderPromptsTab();
      } else if (act === 'cancel-edit') {
        editingEntryId = null;
        isCreatingEntry = false;
        renderPromptsTab();
      } else if (act === 'save-entry') {
        const editorEl = promptsPanelEl.querySelector('[data-pm-editor-id]');
        if (!editorEl) return;
        const id = editorEl.getAttribute('data-pm-editor-id');
        const name = String(editorEl.querySelector('[data-pm-ed="name"]')?.value || '').trim() || '自定义条目';
        const role = String(editorEl.querySelector('[data-pm-ed="role"]')?.value || 'system');
        const scope = String(editorEl.querySelector('[data-pm-ed="scope"]')?.value || 'extra-api');
        const position = String(editorEl.querySelector('[data-pm-ed="position"]')?.value || 'relative');
        const depth = Math.max(0, Math.min(20, Math.round(Number(editorEl.querySelector('[data-pm-ed="depth"]')?.value) || 0)));
        const content = String(editorEl.querySelector('[data-pm-ed="content"]')?.value || '');
        const existingIdx = curPm.entries.findIndex((e) => e.id === id);
        const nextEntries = [...curPm.entries];
        if (existingIdx >= 0) {
          nextEntries[existingIdx] = {
            ...nextEntries[existingIdx],
            name,
            role,
            scope,
            position,
            depth,
            content,
          };
        } else {
          nextEntries.push({
            id: id || `custom_${Date.now()}`,
            name,
            enabled: true,
            role,
            scope,
            position,
            depth,
            content,
            isCore: false,
          });
        }
        editingEntryId = null;
        isCreatingEntry = false;
        persistPm({ ...curPm, entries: nextEntries }, `已保存条目「${name}」`);
      } else if (act === 'reset-core') {
        const next = hostAdapter.resetCorePrompts?.() || resetCorePromptEntries(curPm);
        curPm = normalizePromptManagerConfig(next);
        pmStatusMsg = '已恢复核心协议默认条目（你的自定义条目均已完整保留）';
        pmStatusIsErr = false;
        renderPromptsTab();
      } else if (act === 'reset-preset-pick') {
        persistPm(
          { ...curPm, presetSelectionMode: 'auto', selectedPresetPromptIds: null },
          '已重置为智能破限/NSFW 筛选'
        );
      } else if (act === 'refresh-presets') {
        const refreshed = readNormalizedPresetInfo();
        const activeLabel = refreshed.activeName ? ` · 当前启用：${refreshed.activeName}` : '';
        pmStatusMsg =
          refreshed.names.length > 0
            ? `已同步 ${refreshed.names.length} 个酒馆预设${activeLabel}`
            : refreshed.activeName
              ? `已检测当前启用预设：${refreshed.activeName}`
              : '暂未检测到酒馆命名预设（可使用「📁 上传预设 JSON」离线导入）';
        pmStatusIsErr = false;
        renderPromptsTab();
        const freshBtn = promptsPanelEl.querySelector('[data-pm-act="refresh-presets"]');
        if (freshBtn) {
          freshBtn.classList.add('nyp-spin-once');
          setTimeout(() => freshBtn.classList.remove('nyp-spin-once'), 460);
        }
      } else if (act === 'upload-preset' || act === 'import-pm') {
        promptsPanelEl.querySelector('[data-pm-file="upload"]')?.click();
      } else if (act === 'open-import-picker') {
        importPickerOpen = !importPickerOpen;
        renderPromptsTab();
      } else if (act === 'close-import-picker') {
        importPickerOpen = false;
        renderPromptsTab();
      } else if (act === 'confirm-clone-import') {
        const checkedIds = Array.from(
          promptsPanelEl.querySelectorAll('[data-pm-clone-id]:checked')
        )
          .map((i) => i.getAttribute('data-pm-clone-id'))
          .filter(Boolean);
        const srcObj = resolveActivePresetObj(curPm.presetTarget || 'in_use');
        const parsedSrc = srcObj ? parseTavernPresetObject(srcObj, curPm.uploadedPresetName || curPm.presetTarget || '当前预设') : null;
        if (checkedIds.length === 0 || !parsedSrc) {
          pmStatusMsg = '请至少勾选 1 条预设条目后再导入';
          pmStatusIsErr = true;
          renderPromptsTab();
          return;
        }
        const mergedEntries = clonePresetEntriesToBuiltinStack(parsedSrc, checkedIds, curPm.entries);
        const addedCount = Math.max(0, mergedEntries.length - curPm.entries.length);
        if (addedCount === 0) {
          pmStatusMsg = '所选条目均为空内容或标记占位，未导入新条目';
          pmStatusIsErr = true;
          renderPromptsTab();
          return;
        }
        importPickerOpen = false;
        persistPm(
          { ...curPm, mode: 'builtin-stack', entries: mergedEntries },
          `已从预设克隆导入 ${addedCount} 条至内置条目栈`
        );
      } else if (act === 'toggle-preview') {
        previewOpen = !previewOpen;
        renderPromptsTab();
      } else if (act === 'export-pm') {
        try {
          const jsonText = exportPromptManagerConfigJson(curPm);
          const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
          const url = URL.createObjectURL(blob);
          const a = doc.createElement('a');
          a.href = url;
          a.download = `daoyuan-prompts-${new Date().toISOString().slice(0, 10)}.json`;
          doc.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
          pmStatusMsg = '已导出提示词配置 JSON（严格零密钥，可安全分享）';
          pmStatusIsErr = false;
        } catch (err) {
          pmStatusMsg = `导出失败：${err?.message || '浏览器限制'}`;
          pmStatusIsErr = true;
        }
        renderPromptsTab();
      }
    });

    mask.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      if (ev.target === mask) {
        closeApiPopover();
        return;
      }
      const tabBtn = ev.target.closest?.('[data-pop-tab]');
      if (tabBtn) {
        const nextTabRaw = tabBtn.getAttribute('data-pop-tab');
        apiPopoverActiveTab =
          nextTabRaw === 'prompts' || nextTabRaw === 'maint' ? nextTabRaw : 'api';
        mask.querySelectorAll('[data-pop-tab]').forEach((b) => {
          const active = b.getAttribute('data-pop-tab') === apiPopoverActiveTab;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-selected', active ? 'true' : 'false');
        });
        mask.querySelectorAll('[data-pop-panel]').forEach((p) => {
          p.classList.toggle('is-active', p.getAttribute('data-pop-panel') === apiPopoverActiveTab);
        });
        if (apiFootOps) apiFootOps.style.display = apiPopoverActiveTab === 'api' ? '' : 'none';
        if (pmFootOps) pmFootOps.style.display = apiPopoverActiveTab === 'prompts' ? '' : 'none';
        if (apiPopoverActiveTab === 'prompts') renderPromptsTab();
        if (apiPopoverActiveTab === 'maint') {
          syncReprocessBtnState(false);
          renderCloudL2Box(false);
        }
        return;
      }
      const pmFootBtn = ev.target.closest?.('[data-pm-foot-act]');
      if (pmFootBtn) {
        const footAct = pmFootBtn.getAttribute('data-pm-foot-act');
        if (footAct === 'toggle-preview') {
          previewOpen = !previewOpen;
          renderPromptsTab();
          if (previewOpen) {
            const bodyEl = mask.querySelector('.nyp-api-pop-body');
            if (bodyEl) bodyEl.scrollTop = bodyEl.scrollHeight;
          }
        } else if (footAct === 'import-pm') {
          promptsPanelEl?.querySelector('[data-pm-file="upload"]')?.click();
        } else if (footAct === 'export-pm') {
          try {
            const jsonText = exportPromptManagerConfigJson(curPm);
            const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const a = doc.createElement('a');
            a.href = url;
            a.download = `daoyuan-prompts-${new Date().toISOString().slice(0, 10)}.json`;
            doc.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            pmStatusMsg = '已导出提示词配置 JSON（严格零密钥，可安全分享）';
            pmStatusIsErr = false;
            setPopStatus(pmStatusMsg, false);
          } catch (err) {
            pmStatusMsg = `导出失败：${err?.message || '浏览器限制'}`;
            pmStatusIsErr = true;
            setPopStatus(pmStatusMsg, true);
          }
        }
        return;
      }
      const locChip = ev.target.closest?.('[data-vertex-loc]');
      if (locChip && vertexLocInput) {
        const loc = locChip.getAttribute('data-vertex-loc') || 'global';
        vertexLocInput.value = loc;
        mask.querySelectorAll('[data-vertex-loc]').forEach((c) => {
          c.classList.toggle('is-active', c.getAttribute('data-vertex-loc') === loc);
        });
        return;
      }
      const outModeBtn = ev.target.closest?.('[data-api-output-mode]');
      if (outModeBtn) {
        const targetMode = outModeBtn.getAttribute('data-api-output-mode') === 'extra-api' ? 'extra-api' : 'main-chat';
        // CRITICAL: Read unsaved form draft fields FIRST to prevent deadlocking newly entered keys/URLs
        const draftCfg = readFormConfig();
        let res = null;
        if (typeof hostAdapter.setOutputMode === 'function') {
          res = hostAdapter.setOutputMode(targetMode, {
            draftExtraApi: draftCfg,
            confirmStNative: true,
          });
        } else if (targetMode === 'extra-api') {
          const check = validateExtraApiCredentials(draftCfg);
          if (!check.ready) {
            hostAdapter.notifyHost?.('warning', check.reason);
            res = { ok: false, switched: false, reason: check.reason, message: check.reason };
          } else {
            hostAdapter.onUpdateSettings?.({
              extraApi: normalizeExtraApiConfig({
                ...draftCfg,
                enabled: true,
                autoParseOnMissing: true,
                stNativeConfirmed: draftCfg.provider === 'st-native' ? true : draftCfg.stNativeConfirmed,
              }),
            });
            res = { ok: true, switched: true, mode: 'extra-api', message: '已切换为「⚡ 分神推演」' };
          }
        } else {
          hostAdapter.onUpdateSettings?.({
            extraApi: normalizeExtraApiConfig({ ...draftCfg, enabled: false }),
          });
          res = { ok: true, switched: true, mode: 'main-chat', message: '已切换为「✦ 随卷直出」' };
        }
        if (res?.switched) {
          const isExtraNow = targetMode === 'extra-api';
          if (autoParseChk && isExtraNow) autoParseChk.checked = true;
          syncPopoverOutputModeSeg(isExtraNow);
          syncApiHeaderBtnVisual();
          setPopStatus(res.message || (isExtraNow ? '已切换为「⚡ 分神推演」' : '已切换为「✦ 随卷直出」'), false);
        } else {
          syncPopoverOutputModeSeg(false);
          syncApiHeaderBtnVisual();
          setPopStatus(res?.reason || res?.message || '当前通道缺少必填配置，已保持「✦ 随卷直出」', true);
        }
        return;
      }
      const cloudRetryBtn = ev.target.closest?.('[data-cloud-l2-retry]');
      if (cloudRetryBtn) {
        const wid = String(cloudRetryBtn.getAttribute('data-cloud-l2-retry') || '').trim();
        if (!wid) return;
        cloudRetryBtn.disabled = true;
        setPopStatus(`正在重新拉取云端组件「${wid}」…`, false);
        try {
          const res = await hostAdapter.wakeLazyWidgetById?.(wid, { forceReload: true });
          if (res?.ok) {
            setPopStatus(`组件「${wid}」已成功拉取并激活`, false);
            void refresh(true);
          } else {
            setPopStatus(`组件「${wid}」拉取失败：${res?.error || '网络受限'}`, true);
          }
        } catch (err) {
          setPopStatus(`重试异常：${err?.message || '未知错误'}`, true);
        } finally {
          renderCloudL2Box(false);
        }
        return;
      }
      const cloudActBtn = ev.target.closest?.('[data-cloud-l2-act]');
      if (cloudActBtn) {
        const cloudAct = cloudActBtn.getAttribute('data-cloud-l2-act');
        if (cloudAct === 'save-src') {
          const repoSpec = parseL2WidgetRepoSpec(String(cloudRepoInp?.value || '').trim());
          const branch = String(cloudBranchInp?.value || '').trim() || repoSpec.branch || 'l2-widgets';
          const customCdnBaseUrl = String(cloudCdnInp?.value || '').trim();
          const saved = hostAdapter.setL2WidgetCloudConfig?.({
            repoOwner: repoSpec.repoOwner,
            repoName: repoSpec.repoName,
            branch,
            customCdnBaseUrl,
          });
          renderCloudL2Box(true);
          setPopStatus(
            `已保存云端组件源：${saved?.repoOwner || repoSpec.repoOwner}/${saved?.repoName || repoSpec.repoName}@${saved?.branch || branch}`,
            false
          );
          return;
        }
        if (cloudAct === 'sync') {
          const repoSpec = parseL2WidgetRepoSpec(String(cloudRepoInp?.value || '').trim());
          const branch = String(cloudBranchInp?.value || '').trim() || repoSpec.branch || 'l2-widgets';
          const customCdnBaseUrl = String(cloudCdnInp?.value || '').trim();
          hostAdapter.setL2WidgetCloudConfig?.({
            repoOwner: repoSpec.repoOwner,
            repoName: repoSpec.repoName,
            branch,
            customCdnBaseUrl,
          });
          cloudActBtn.disabled = true;
          setPopStatus('正在同步云端清单并预检已解锁二级组件…', false);
          try {
            const res = await hostAdapter.syncCloudL2Widgets?.({
              fetchRemoteManifest: true,
              forceReload: false,
            });
            setPopStatus(res?.message || (res?.ok ? '云端组件同步完成' : '同步未完全成功'), !res?.ok);
            renderCloudL2Box(false);
            if (apiPopoverActiveTab === 'prompts') renderPromptsTab();
            void refresh(true);
          } catch (err) {
            setPopStatus(`同步失败：${err?.message || '网络不可用'}`, true);
          } finally {
            cloudActBtn.disabled = false;
          }
          return;
        }
        if (cloudAct === 'clear-cache') {
          cloudActBtn.disabled = true;
          try {
            const res = await hostAdapter.clearCloudL2WidgetCache?.();
            setPopStatus(res?.message || '已清空云端插件缓存与热更清单', false);
            renderCloudL2Box(false);
            if (apiPopoverActiveTab === 'prompts') renderPromptsTab();
          } catch (err) {
            setPopStatus(`清空缓存失败：${err?.message || '未知错误'}`, true);
          } finally {
            cloudActBtn.disabled = false;
          }
          return;
        }
      }
      const actBtn = ev.target.closest?.('[data-api-act]');
      if (!actBtn) return;
      const act = actBtn.getAttribute('data-api-act');
      if (act === 'close') {
        closeApiPopover();
        return;
      }
      if (act === 'upload-sa') {
        vertexSaFile?.click();
        return;
      }
      if (act === 'abort') {
        const res = hostAdapter.abortExtraApiRequest?.('已手动中止当前请求');
        setBusyUi(false);
        syncApiHeaderBtnVisual();
        setPopStatus(res?.message || '已手动中止当前请求', false);
        return;
      }
      if (act === 'open-fate') {
        closeApiPopover();
        openFateProgressionModal('draw');
        return;
      }
      if (act === 'reprocess-vars') {
        if (typeof hostAdapter.reprocessLatestFloorVariables !== 'function') {
          setPopStatus('当前宿主未挂载本层变量重算接口', true);
          return;
        }
        setBusyUi(true);
        syncReprocessBtnState(true);
        setPopStatus('正在以基线楼层重新解析本层 MVU 变量与天机洞察…');
        try {
          const res = await hostAdapter.reprocessLatestFloorVariables();
          if (res?.ok) {
            refreshAllMountedL2WidgetsPassive({ includeBadges: true });
            await refresh(true);
            setPopStatus(
              res.message || `✓ 已重算 #${res.targetIdx} 楼 MVU 变量与天机洞察`,
              false
            );
          } else {
            setPopStatus(res?.reason || res?.error || '未能重新处理本层变量', true);
          }
        } catch (err) {
          console.warn('[hudRenderer] reprocess-vars action failed:', err);
          setPopStatus(err?.message || '重新处理本层变量异常', true);
        } finally {
          setBusyUi(false);
          syncReprocessBtnState(false);
          syncApiHeaderBtnVisual();
        }
        return;
      }
      const nextCfg = readFormConfig();
      if (act === 'save') {
        const debugVal = Boolean(mask.querySelector('[data-api-field="debugForceUnlock"]')?.checked);
        if (typeof hostAdapter.setDebugForceUnlock === 'function') {
          hostAdapter.setDebugForceUnlock(debugVal);
        } else {
          setL2WidgetDebugForceUnlock(debugVal);
        }
        const cfgToSave = normalizeExtraApiConfig({
          ...nextCfg,
          stNativeConfirmed:
            nextCfg.provider === 'st-native' ? true : nextCfg.stNativeConfirmed,
        });
        const credCheck = validateExtraApiCredentials(cfgToSave);
        let fallbackNotice = '';
        if (cfgToSave.enabled && !credCheck.ready) {
          cfgToSave.enabled = false;
          fallbackNotice = `（${credCheck.reason}）`;
        }
        hostAdapter.onUpdateSettings?.({ extraApi: cfgToSave, debugForceUnlock: debugVal });
        syncPopoverOutputModeSeg(Boolean(cfgToSave.enabled));
        syncApiHeaderBtnVisual();
        setPopStatus(
          `已保存法阵配置（通道：${cfgToSave.provider}${cfgToSave.provider === 'vertex' ? `·${cfgToSave.vertexMode}/${cfgToSave.vertexLocation}` : ''} · 超时 ${cfgToSave.timeoutSec}s）${fallbackNotice}`,
          Boolean(fallbackNotice)
        );
      } else if (act === 'fetch-models') {
        if (typeof hostAdapter.fetchExtraApiModels !== 'function') {
          setPopStatus('当前环境未挂载模型拉取接口', true);
          return;
        }
        setBusyUi(true);
        setPopStatus('正在拉取远端模型列表…（可随时点击「⏹ 中止请求」）');
        try {
          const res = await hostAdapter.fetchExtraApiModels(nextCfg);
          if (res?.aborted) {
            setPopStatus(res.error || '已手动中止拉取模型列表', false);
          } else if (res?.ok && Array.isArray(res.models)) {
            apiPopoverModels = res.models;
            if (modelListEl) {
              modelListEl.innerHTML = res.models.map((m) => `<option value="${escapeHtml(m)}"></option>`).join('');
            }
            if (!nextCfg.model && res.models[0] && modelInput) {
              modelInput.value = res.models[0];
            }
            setPopStatus(res.message || `已拉取 ${res.models.length} 个可用模型，可在输入框下拉或手填选用`);
          } else {
            setPopStatus(res?.error || res?.message || '未能拉取到模型列表，请检查地址与密钥', true);
          }
        } finally {
          setBusyUi(false);
        }
      } else if (act === 'test') {
        if (typeof hostAdapter.testExtraApiConnection !== 'function') {
          setPopStatus('当前环境未挂载连通性测试接口', true);
          return;
        }
        setBusyUi(true);
        setPopStatus('正在发送极简探针测试连通性…（可随时点击「⏹ 中止请求」）');
        try {
          const res = await hostAdapter.testExtraApiConnection(nextCfg);
          if (res?.aborted) {
            setPopStatus(res.message || '已手动中止连通性测试', false);
          } else {
            setPopStatus(res?.message || (res?.ok ? '连通正常' : '连通失败'), !res?.ok);
          }
        } finally {
          setBusyUi(false);
          syncApiHeaderBtnVisual();
        }
      } else if (act === 'run-now') {
        if (typeof hostAdapter.runExtraSidecarAnalysis !== 'function') {
          setPopStatus('当前环境未挂载独立推演引擎', true);
          return;
        }
        hostAdapter.onUpdateSettings?.({ extraApi: nextCfg });
        syncApiHeaderBtnVisual();
        setBusyUi(true);
        setPopStatus('正在后台推演当前楼层天机洞察…（不干扰主对话，可随时点击「⏹ 中止请求」）');
        try {
          const res = await hostAdapter.runExtraSidecarAnalysis({ force: true, overrideConfig: nextCfg });
          if (res?.aborted) {
            setPopStatus(res.message || '已手动中止当前请求', false);
          } else if (res?.ok) {
            setPopStatus(res.message || `推演成功：已热回填 ${res.inSceneCount || 0} 名角色洞察，画卷已同步刷新`);
            void refresh(true);
          } else {
            setPopStatus(res?.error || res?.message || res?.reason || '推演未完成', true);
          }
        } finally {
          setBusyUi(false);
          syncApiHeaderBtnVisual();
        }
      }
    });

    // 4-Tier Escape stack: L4 Lightbox -> L3.5 Widget SubModal Stack -> L3 Entry Editor / Import Picker / Preview -> L2 Pivot Hub
    const onEsc = (ev) => {
      if (ev.key !== 'Escape' || activeLightboxEl || subModalStack.length > 0 || !isApiPopoverOpen) return;
      ev.preventDefault();
      ev.stopPropagation();
      ev.stopImmediatePropagation?.();
      if (importPickerOpen) {
        importPickerOpen = false;
        renderPromptsTab();
        return;
      }
      if (editingEntryId || isCreatingEntry || editingWidgetId) {
        editingEntryId = null;
        isCreatingEntry = false;
        editingWidgetId = null;
        renderPromptsTab();
        return;
      }
      if (previewOpen || previewWidgetId) {
        previewOpen = false;
        previewWidgetId = null;
        renderPromptsTab();
        return;
      }
      closeApiPopover();
    };
    win.addEventListener?.('keydown', onEsc, true);
    const offCloudStatus = hostAdapter.onLazyWidgetStatusChange?.(() => {
      renderCloudL2Box(false);
      if (apiPopoverActiveTab === 'prompts' && pmSubView === 'widgets') {
        renderPromptsTab();
      }
    });
    apiPopoverCleanup = () => {
      win.removeEventListener?.('keydown', onEsc, true);
      try {
        offCloudStatus?.();
      } catch (err) {
        console.warn('[hudRenderer] cloud status cleanup warning:', err);
      }
    };

    scrollHost.appendChild(mask);
    apiPopoverMaskEl = mask;
    isApiPopoverOpen = true;
  }

  /**
   * Full v0.28 6-action Interactive Portrait Lightbox & Local Library Picker.
   */
  function openLightbox(payload) {
    if (!doc || !doc.body) return;
    shadowRoot?.querySelector?.('.nyp-wrap')?.__nypCancelFlip?.();
    closeLightbox();
    // Dedupe any stale/orphan lightbox nodes in the host document before mounting at end of <body>
    doc.querySelectorAll('#nyp-global-lightbox').forEach((stale) => {
      runCleanup('旧浮层移除失败', () => stale.remove());
    });

    const snap = hostAdapter.getSnapshot();
    const themeKey = snap.settings?.theme || 'pine-gold';
    ensureHostStyles(themeKey);
    const pm = getPortraitManagerSafe(snap.portraits);
    const isUserTarget = Boolean(payload.isUser);
    const charKey = isUserTarget ? (payload.charName || '主角') : (payload.charName || payload.title || '');
    const isLingxiLightbox = !isUserTarget && charKey === '灵汐';
    const LINGXI_LB_FORMS = [
      { id: 'qingling', label: '素曜·清灵' },
      { id: 'feiyan', label: '红鸾·绯烟' },
      { id: 'taichu', label: '紫微·太初' },
    ];
    const normalizeLbForm = (f) => {
      const clean = String(f || '').trim().toLowerCase();
      return clean === 'qingling' || clean === 'feiyan' || clean === 'taichu' ? clean : '';
    };
    const liveLingxiMeta = isLingxiLightbox ? resolveLiveLingxiHudMeta(snap.statData) : null;
    let activeLingxiForm = isLingxiLightbox
      ? (normalizeLbForm(payload.lingxiForm) || normalizeLbForm(liveLingxiMeta?.displayForm) || 'qingling')
      : '';
    const getActiveFormLabel = () =>
      LINGXI_LB_FORMS.find((x) => x.id === activeLingxiForm)?.label || '素曜·清灵';
    const getActivePersistKey = () =>
      isUserTarget ? '__user__' : isLingxiLightbox ? `灵汐::${activeLingxiForm}` : charKey;
    const getActiveDisplayName = () =>
      isLingxiLightbox ? `灵汐 · ${getActiveFormLabel()}` : charKey;
    const getActiveResolveMeta = () => ({
      name: charKey,
      isUser: isUserTarget,
      gender: isUserTarget ? heroGender : undefined,
      lingxiForm: isLingxiLightbox ? activeLingxiForm : undefined,
    });
    const heroGender = String(safeVal(snap.statData?.主角?.性别) || '').trim();
    const initialResolved = isLingxiLightbox
      ? pm.resolvePortraitForTarget(getActiveResolveMeta(), { heroName: charKey, heroGender })
      : null;
    const initialPreviewUrl = initialResolved?.url || payload.url || payload.fallbackUrl || '';
    const initialSourceLabel = initialResolved?.sourceLabel || payload.sourceLabel || '立绘预览';
    const inSceneNames = [
      ...Object.keys(snap.sidecarData?.在场 || {}),
      ...Object.keys(snap.statData?.道侣 || {}),
      ...Object.keys(snap.statData?.灵宠 || {}),
      ...Object.keys(snap.statData?.人物 || {}),
    ].filter((n) => n && !n.startsWith('$'));
    let currentScope = charKey ? 'current' : 'all';
    let currentThemeTag = '';
    let currentPage = 1;
    let currentQuery = '';

    const lingxiFormBarHtml = isLingxiLightbox
      ? `<div class="nyp-lb-lingxi-tabs" role="tablist" aria-label="灵汐三态立绘槽位">
          ${LINGXI_LB_FORMS.map(
            (f) =>
              `<button type="button" class="nyp-lb-lingxi-tab${activeLingxiForm === f.id ? ' is-active' : ''}" data-lb-lingxi-form="${f.id}" role="tab" aria-selected="${activeLingxiForm === f.id ? 'true' : 'false'}">${escapeHtml(f.label)}</button>`
          ).join('')}
        </div>`
      : '';

    const el = doc.createElement('div');
    el.id = 'nyp-global-lightbox';
    el.setAttribute('data-nyp-native-ext', '1');
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.innerHTML = `<div class="nyp-lb-card" data-picker-open="0">
      <div class="nyp-lb-head">
        <div class="nyp-lb-title-wrap">
          <div class="nyp-lb-title-row">
            <span class="nyp-lb-title">${escapeHtml(payload.title || charKey)}</span>
            <span class="nyp-lb-src-tag">${escapeHtml(initialSourceLabel)}</span>
          </div>
          ${payload.sub ? `<div class="nyp-lb-sub">${escapeHtml(payload.sub)}</div>` : ''}
        </div>
        <button type="button" class="nyp-lb-btn" data-lb-act="close">关闭 ✕</button>
      </div>
      ${lingxiFormBarHtml}
      <div class="nyp-lb-img-wrap">
        <img class="nyp-lb-img" src="${escapeHtml(initialPreviewUrl)}" alt="${escapeHtml(payload.title || '')}" referrerpolicy="no-referrer">
      </div>
      ${payload.lore ? `<div class="nyp-lb-lore">${escapeHtml(payload.lore)}</div>` : ''}
      <div class="nyp-lb-actions">
        <button type="button" class="nyp-lb-btn" data-lb-act="pick-file">📁 本地换图</button>
        <button type="button" class="nyp-lb-btn" data-lb-act="toggle-picker">🖼️ 本地库选配</button>
        <button type="button" class="nyp-lb-btn" data-lb-act="toggle-url">🔗 URL 绑定</button>
        <button type="button" class="nyp-lb-btn" data-lb-act="toggle-pack">📦 立绘包</button>
        <button type="button" class="nyp-lb-btn" data-lb-act="rescan">⟳ 同步重扫</button>
        <button type="button" class="nyp-lb-btn" data-lb-act="clean-dirty" title="扫描并清理错绑其他角色或世界卡封面的立绘缓存">🧹 清理错绑</button>
        <button type="button" class="nyp-lb-btn" data-lb-act="reset">↺ 重置</button>
        <input type="file" class="nyp-lb-file" accept="image/*" style="display:none" />
        <input type="file" class="nyp-lb-pack-files" accept="image/*,.json,application/json" multiple style="display:none" />
      </div>
      <div class="nyp-lb-status"></div>
      <div class="nyp-lb-url-bar" data-open="0">
        <input type="url" class="nyp-lb-inp nyp-lb-url-inp" placeholder="输入 https:// 或 /characters/... 图片链接（支持 .webp 原图）" />
        <button type="button" class="nyp-lb-btn" data-lb-act="apply-url">确认绑定</button>
      </div>
      <div class="nyp-lb-pack-bar" data-open="0">
        <button type="button" class="nyp-lb-btn" data-lb-act="import-pack">📥 批量导入图片 / JSON包</button>
        <button type="button" class="nyp-lb-btn" data-lb-act="export-pack">📤 导出本地立绘包 (.json)</button>
      </div>
      <div class="nyp-glb-picker" data-open="0">
        <div class="nyp-glb-scope-tabs" role="tablist" aria-label="立绘库作用域筛选">
          <button type="button" class="nyp-glb-scope-btn${currentScope === 'current' ? ' is-active' : ''}" data-lb-scope="current">当前角色 (0)</button>
          <button type="button" class="nyp-glb-scope-btn${currentScope === 'inScene' ? ' is-active' : ''}" data-lb-scope="inScene">在场角色 (0)</button>
          <button type="button" class="nyp-glb-scope-btn${currentScope === 'all' ? ' is-active' : ''}" data-lb-scope="all">全部图库 (0)</button>
        </div>
        <div class="nyp-glb-theme-pills" style="display:none;"></div>
        <div class="nyp-glb-pk-bar">
          <input type="text" class="nyp-lb-inp nyp-glb-pk-inp" placeholder="按姓名 / 主题 / 编号筛选当前范围" />
          <button type="button" class="nyp-lb-btn" data-lb-act="pk-prev">◀</button>
          <span class="nyp-glb-pk-page">1/1</span>
          <button type="button" class="nyp-lb-btn" data-lb-act="pk-next">▶</button>
        </div>
        <div class="nyp-glb-pk-grid"></div>
      </div>
    </div>`;

    const cardEl = el.querySelector('.nyp-lb-card');
    const imgEl = el.querySelector('.nyp-lb-img');
    const srcTagEl = el.querySelector('.nyp-lb-src-tag');
    const statusEl = el.querySelector('.nyp-lb-status');
    const fileInput = el.querySelector('.nyp-lb-file');
    const packInput = el.querySelector('.nyp-lb-pack-files');
    const urlBar = el.querySelector('.nyp-lb-url-bar');
    const urlInp = el.querySelector('.nyp-lb-url-inp');
    const packBar = el.querySelector('.nyp-lb-pack-bar');
    const pickerBox = el.querySelector('.nyp-glb-picker');
    const scopeTabBtns = el.querySelectorAll('.nyp-glb-scope-btn[data-lb-scope]');
    const themePillsEl = el.querySelector('.nyp-glb-theme-pills');
    const pkInp = el.querySelector('.nyp-glb-pk-inp');
    const pkGrid = el.querySelector('.nyp-glb-pk-grid');
    const pkPageEl = el.querySelector('.nyp-glb-pk-page');

    const setStatus = (msg) => {
      if (statusEl) statusEl.textContent = msg;
    };

    const refreshPreviewImg = (info) => {
      if (!info) return;
      if (imgEl && info.url) imgEl.setAttribute('src', info.url);
      if (srcTagEl && info.sourceLabel) srcTagEl.textContent = info.sourceLabel;
    };

    imgEl?.addEventListener('error', () => {
      const healed = pm.evictDeadLocalBlobAndHeal(
        imgEl.getAttribute('src') || '',
        getActiveResolveMeta(),
        { heroName: charKey, heroGender }
      );
      if (healed?.url && imgEl.getAttribute('src') !== healed.url) {
        refreshPreviewImg(healed);
      } else if (payload.fallbackUrl && imgEl.getAttribute('src') !== payload.fallbackUrl) {
        imgEl.setAttribute('src', payload.fallbackUrl);
      }
    });

    const renderPickerPage = async () => {
      if (!pkGrid) return;
      const res = pm.queryLocalLibrary(currentQuery, currentPage, 12, {
        scope: currentScope,
        targetName: charKey,
        inSceneNames,
        themeTag: currentThemeTag,
      });
      currentPage = res.page;
      const counts = res.scopeCounts || { current: 0, inScene: 0, all: res.total || 0 };
      scopeTabBtns.forEach((btn) => {
        const sc = btn.getAttribute('data-lb-scope');
        btn.classList.toggle('is-active', sc === currentScope);
        if (sc === 'current') btn.textContent = `当前角色 (${counts.current})`;
        else if (sc === 'inScene') btn.textContent = `在场角色 (${counts.inScene})`;
        else if (sc === 'all') btn.textContent = `全部图库 (${counts.all})`;
      });

      if (themePillsEl) {
        const themes = Array.isArray(res.availableThemes) ? res.availableThemes : [];
        if (themes.length > 0) {
          themePillsEl.style.display = '';
          themePillsEl.innerHTML = [
            `<button type="button" class="nyp-glb-theme-pill${!currentThemeTag ? ' is-active' : ''}" data-lb-theme="">全部主题</button>`,
            ...themes.slice(0, 12).map(
              (t) =>
                `<button type="button" class="nyp-glb-theme-pill${currentThemeTag === t ? ' is-active' : ''}" data-lb-theme="${escapeHtml(t)}">${escapeHtml(t)}</button>`
            ),
          ].join('');
        } else {
          themePillsEl.style.display = 'none';
          themePillsEl.innerHTML = '';
        }
      }

      if (pkPageEl) pkPageEl.textContent = `${res.page}/${res.totalPages} (${res.total})`;
      if (res.items.length === 0) {
        const canSwitchAll = currentScope !== 'all' && counts.all > 0;
        const canClearTheme = Boolean(currentThemeTag);
        pkGrid.innerHTML = `<div class="nyp-glb-empty">
          <div>${
            currentScope === 'current'
              ? `「${escapeHtml(charKey)}」在本地/官图库中暂无专属匹配立绘${currentThemeTag ? `（主题：${escapeHtml(currentThemeTag)}）` : ''}。`
              : '当前筛选条件下暂无匹配立绘，可先点击「📁 本地换图」或「⟳ 同步重扫」。'
          }</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center;">
            ${canClearTheme ? '<button type="button" class="nyp-lb-btn" data-lb-act="clear-theme">重置主题筛选</button>' : ''}
            ${canSwitchAll ? `<button type="button" class="nyp-lb-btn" data-lb-act="scope-all">切换至全部图库 (${counts.all})</button>` : ''}
          </div>
        </div>`;
        return;
      }
      pkGrid.innerHTML = res.items
        .map(
          (item, idx) => `<button type="button" class="nyp-glb-pk-cell" data-pk-idx="${idx}" title="${escapeHtml(item.labelHint || item.key)}">
            <img class="nyp-glb-pk-thumb" src="${escapeHtml(item.url || payload.fallbackUrl || '')}" alt="${escapeHtml(item.labelHint || item.key)}" referrerpolicy="no-referrer" />
            <span class="nyp-glb-pk-lbl">${escapeHtml(item.labelHint || item.normKey || item.key)}</span>
          </button>`
        )
        .join('');

      res.items.forEach((item, idx) => {
        const cell = pkGrid.querySelector(`[data-pk-idx="${idx}"]`);
        const thumb = cell?.querySelector('.nyp-glb-pk-thumb');
        const labelText = item.labelHint || item.normKey || item.key || '灵';
        const replaceWithSeal = () => {
          if (!cell || !cell.isConnected) return;
          const curThumb = cell.querySelector('.nyp-glb-pk-thumb');
          if (!curThumb) return;
          const sealDiv = doc.createElement('div');
          sealDiv.className = 'nyp-glb-pk-seal';
          sealDiv.textContent = extractSealChar(labelText, '灵');
          curThumb.replaceWith(sealDiv);
        };
        if (thumb) {
          thumb.addEventListener('error', () => {
            const failedSrc = thumb.getAttribute('src') || '';
            if (failedSrc && failedSrc !== payload.fallbackUrl) {
              pm.evictDeadLocalBlobAndHeal(failedSrc, { name: labelText, isUser: false }, { heroName: charKey });
            }
            replaceWithSeal();
          });
        }
        if (!item.url && thumb) {
          void pm.hydrateLibraryEntry(item).then((hydrated) => {
            if (!cell || !cell.isConnected) return;
            if (hydrated && thumb.isConnected) {
              thumb.setAttribute('src', hydrated);
            } else if (!hydrated) {
              replaceWithSeal();
            }
          });
        }
        cell?.addEventListener('click', async () => {
          const url = item.url || (await pm.hydrateLibraryEntry(item));
          if (!url) {
            setStatus('该立绘条目标记已失效，请换选其他立绘');
            return;
          }
          await pm.bindCustomPortraitUrl(getActivePersistKey(), url);
          refreshPreviewImg({ url, sourceLabel: isLingxiLightbox ? `本地库选配 · ${getActiveFormLabel()}` : '本地库选配' });
          setStatus(`已为「${getActiveDisplayName()}」绑定立绘：${item.labelHint || item.key}`);
          handlePortraitUpdate();
        });
      });
    };

    el.addEventListener('click', async (ev) => {
      if (ev.target === el) {
        closeLightbox();
        return;
      }
      const lingxiTabBtn = ev.target.closest?.('[data-lb-lingxi-form]');
      if (lingxiTabBtn && isLingxiLightbox) {
        const nextForm = normalizeLbForm(lingxiTabBtn.getAttribute('data-lb-lingxi-form'));
        if (nextForm && nextForm !== activeLingxiForm) {
          activeLingxiForm = nextForm;
          el.querySelectorAll('[data-lb-lingxi-form]').forEach((b) => {
            const isAct = b.getAttribute('data-lb-lingxi-form') === activeLingxiForm;
            b.classList.toggle('is-active', isAct);
            b.setAttribute('aria-selected', isAct ? 'true' : 'false');
          });
          const resolved = pm.resolvePortraitForTarget(getActiveResolveMeta(), { heroName: charKey, heroGender });
          refreshPreviewImg(resolved);
          setStatus(`已切换至「${getActiveDisplayName()}」独立立绘槽位`);
        }
        return;
      }
      const scopeBtn = ev.target.closest?.('[data-lb-scope]');
      if (scopeBtn) {
        const nextScope = scopeBtn.getAttribute('data-lb-scope') || 'all';
        if (nextScope !== currentScope) {
          currentScope = nextScope;
          currentThemeTag = '';
          currentPage = 1;
          void renderPickerPage();
        }
        return;
      }
      const themeBtn = ev.target.closest?.('[data-lb-theme]');
      if (themeBtn) {
        currentThemeTag = themeBtn.getAttribute('data-lb-theme') || '';
        currentPage = 1;
        void renderPickerPage();
        return;
      }
      const btn = ev.target.closest?.('[data-lb-act]');
      if (!btn) return;
      const act = btn.getAttribute('data-lb-act');

      if (act === 'close') {
        closeLightbox();
      } else if (act === 'pick-file') {
        fileInput?.click();
      } else if (act === 'toggle-picker') {
        const next = pickerBox?.getAttribute('data-open') === '1' ? '0' : '1';
        pickerBox?.setAttribute('data-open', next);
        cardEl?.setAttribute('data-picker-open', next);
        btn.classList.toggle('is-active', next === '1');
        if (next === '1') void renderPickerPage();
      } else if (act === 'scope-all') {
        currentScope = 'all';
        currentThemeTag = '';
        currentPage = 1;
        void renderPickerPage();
      } else if (act === 'clear-theme') {
        currentThemeTag = '';
        currentPage = 1;
        void renderPickerPage();
      } else if (act === 'toggle-url') {
        const next = urlBar?.getAttribute('data-open') === '1' ? '0' : '1';
        urlBar?.setAttribute('data-open', next);
        btn.classList.toggle('is-active', next === '1');
        if (next === '1') urlInp?.focus();
      } else if (act === 'toggle-pack') {
        const next = packBar?.getAttribute('data-open') === '1' ? '0' : '1';
        packBar?.setAttribute('data-open', next);
        btn.classList.toggle('is-active', next === '1');
      } else if (act === 'apply-url') {
        const rawUrl = String(urlInp?.value || '').trim();
        try {
          const bound = await pm.bindCustomPortraitUrl(getActivePersistKey(), rawUrl);
          refreshPreviewImg({ url: bound, sourceLabel: isLingxiLightbox ? `自定义 URL · ${getActiveFormLabel()}` : '自定义 URL' });
          setStatus(`已为「${getActiveDisplayName()}」绑定自定义立绘链接`);
          handlePortraitUpdate();
        } catch (err) {
          setStatus(err?.message || 'URL 绑定失败');
        }
      } else if (act === 'import-pack') {
        packInput?.click();
      } else if (act === 'export-pack') {
        const jsonStr = pm.exportPortraitPackJson();
        const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
        const dlUrl = URL.createObjectURL(blob);
        const a = doc.createElement('a');
        a.href = dlUrl;
        a.download = `daoyuan-portraits-pack_${Date.now()}.json`;
        doc.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(dlUrl), 2500);
        setStatus(`已导出本地自定义立绘包（共 ${pm.getCustomCount()} 项）`);
      } else if (act === 'rescan') {
        setStatus('正在同步原卡状态栏库、道渊官图库与楼层立绘…');
        const info = await pm.rescanAllPortraitSources(true);
        const resolved = pm.resolvePortraitForTarget(
          getActiveResolveMeta(),
          { heroName: charKey, heroGender }
        );
        refreshPreviewImg(resolved);
        const evictedSeg = info.evictedDirtyCount > 0 ? ` · 清退错绑 ${info.evictedDirtyCount}` : '';
        setStatus(
          `同步完成：状态栏库 ${info.statusBarDbCount || 0} · 官图库 ${info.officialCatalogCount || 0} · 嗅探 ${info.domSniffCount || 0} · 自定义 ${info.customCount || 0}${evictedSeg}（共索引 ${info.totalIndexed}）`
        );
        if (pickerBox?.getAttribute('data-open') === '1') void renderPickerPage();
        handlePortraitUpdate();
      } else if (act === 'clean-dirty') {
        setStatus('正在排查跨角色错绑与世界卡封面污染…');
        const cleanRes = await pm.cleanDirtyPortraitCaches?.({ evictSharedDuplicates: true });
        const resolved = pm.resolvePortraitForTarget(
          getActiveResolveMeta(),
          { heroName: charKey, heroGender }
        );
        refreshPreviewImg(resolved);
        setStatus(
          cleanRes && cleanRes.evictedCount > 0
            ? `已清退 ${cleanRes.evictedCount} 项错绑/封面污染缓存，当前索引 ${cleanRes.totalIndexed} 项`
            : `自检通过：未发现跨角色错绑或世界卡封面污染（共 ${pm.queryLocalLibrary('', 1, 1, { scope: 'all' }).total} 项）`
        );
        if (pickerBox?.getAttribute('data-open') === '1') void renderPickerPage();
        handlePortraitUpdate();
      } else if (act === 'reset') {
        const targetKey = getActivePersistKey();
        await pm.deleteCustomPortrait(targetKey);
        if (isUserTarget && charKey && charKey !== targetKey) {
          await pm.deleteCustomPortrait(charKey);
        }
        const resolved = pm.resolvePortraitForTarget(
          getActiveResolveMeta(),
          { heroName: charKey, heroGender }
        );
        refreshPreviewImg(resolved);
        setStatus(`已重置「${getActiveDisplayName()}」立绘并恢复自动匹配`);
        handlePortraitUpdate();
      } else if (act === 'pk-prev') {
        if (currentPage > 1) {
          currentPage -= 1;
          void renderPickerPage();
        }
      } else if (act === 'pk-next') {
        currentPage += 1;
        void renderPickerPage();
      }
    });

    fileInput?.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      fileInput.value = '';
      if (!file) return;
      try {
        const encoded = await pm.saveCustomPortraitFile(getActivePersistKey(), file);
        refreshPreviewImg({
          url: encoded.dataUrl,
          sourceLabel: encoded.preservedLosslessWebp ? '本地 WebP 无损直存' : '本地自定义',
        });
        setStatus(
          encoded.preservedLosslessWebp
            ? `已无损直存「${getActiveDisplayName()}」WebP 立绘（完整保留透明与动效）`
            : `已保存「${getActiveDisplayName()}」本地立绘并持久化至 IndexedDB`
        );
        handlePortraitUpdate();
      } catch (err) {
        setStatus(err?.message || '读取本地图片失败');
      }
    });

    packInput?.addEventListener('change', async () => {
      const files = packInput.files;
      if (!files || files.length === 0) return;
      try {
        const res = await pm.importPortraitPack(files);
        packInput.value = '';
        const resolved = pm.resolvePortraitForTarget(
          getActiveResolveMeta(),
          { heroName: charKey, heroGender }
        );
        refreshPreviewImg(resolved);
        setStatus(
          `批量导入完成：成功挂载 ${res.importedCount} 项（其中 WebP 无损直存 ${res.losslessWebpCount} 项）`
        );
        if (pickerBox?.getAttribute('data-open') === '1') void renderPickerPage();
        handlePortraitUpdate();
      } catch (err) {
        packInput.value = '';
        setStatus(err?.message || '批量导入失败');
      }
    });

    pkInp?.addEventListener('input', () => {
      currentQuery = pkInp.value || '';
      currentPage = 1;
      void renderPickerPage();
    });

    // Escape closes ONLY the lightbox (never the underlying floating drawer)
    const onKeyDown = (ev) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        ev.stopImmediatePropagation?.();
        closeLightbox();
      }
    };
    win.addEventListener?.('keydown', onKeyDown, true);
    activeLightboxCleanup = () => {
      win.removeEventListener?.('keydown', onKeyDown, true);
    };

    doc.body.appendChild(el);
    activeLightboxEl = el;
  }

  function snapshotScrollAndOpenState() {
    if (!shadowRoot) return;
    const leftL1 = shadowRoot.querySelector('.nyp-left-l1-wrap');
    const activeLeftBody = shadowRoot.querySelector('.nyp-char-detail-view.is-active .nyp-char-l2-body');
    const rightScroll = shadowRoot.querySelector('.nyp-user-l2-scroll');
    if (leftL1) uiMem.leftL1ScrollTop = leftL1.scrollTop;
    if (activeLeftBody) uiMem.leftL2ScrollTop = activeLeftBody.scrollTop;
    if (rightScroll) uiMem.rightL2ScrollTop = rightScroll.scrollTop;
  }

  function restoreL2AndScrollState(wrapEl, mode) {
    if (!wrapEl) return;
    const isMob = mode === 'mobile';
    // Restore already-open L2 panes immediately with scroll preservation (only fresh user clicks reset scrollTop = 0)
    if (isMob) {
      if (uiMem.leftL2Open && uiMem.activeCharKey) {
        wrapEl.__nypOpenLeftChar?.(uiMem.activeCharKey, null, { immediate: true, preserveScroll: true });
      } else if (uiMem.rightL2Open) {
        wrapEl.__nypOpenRightUser?.({ immediate: true, preserveScroll: true });
      }
    } else {
      if (uiMem.leftL2Open && uiMem.activeCharKey) {
        wrapEl.__nypOpenLeftChar?.(uiMem.activeCharKey, null, { immediate: true, preserveScroll: true });
      }
      if (uiMem.rightL2Open) {
        wrapEl.__nypOpenRightUser?.({ immediate: true, preserveScroll: true });
      }
    }

    const leftL1 = shadowRoot?.querySelector('.nyp-left-l1-wrap');
    const activeLeftBody = shadowRoot?.querySelector('.nyp-char-detail-view.is-active .nyp-char-l2-body');
    const rightScroll = shadowRoot?.querySelector('.nyp-user-l2-scroll');
    if (leftL1 && uiMem.leftL1ScrollTop > 0) leftL1.scrollTop = uiMem.leftL1ScrollTop;
    if (uiMem.leftL2Open && activeLeftBody && uiMem.leftL2ScrollTop > 0) activeLeftBody.scrollTop = uiMem.leftL2ScrollTop;
    if (uiMem.rightL2Open && rightScroll && uiMem.rightL2ScrollTop > 0) rightScroll.scrollTop = uiMem.rightL2ScrollTop;
    wrapEl.__nypSyncRails?.();
  }

  /**
   * In-place hot-patch for asynchronous portrait updates: avoids tearing down ShadowRoot when structure didn't change.
   */
  function handlePortraitUpdate() {
    if (destroyed) return;
    if (!shadowRoot) {
      void refresh(true);
      return;
    }
    const snap = hostAdapter.getSnapshot();
    const pm = getPortraitManagerSafe(snap.portraits);
    const heroName = String(safeVal(snap.statData?.主角?.姓名) || '道友').trim();
    const heroGender = String(safeVal(snap.statData?.主角?.性别) || '').trim();
    const liveLingxiForm = resolveLiveLingxiHudMeta(snap.statData)?.displayForm || '';
    let needsStructuralRedraw = false;

    const patchScopeImages = (scope) => {
      if (!scope) return;
      scope.querySelectorAll('img[data-char-name]').forEach((imgEl) => {
        const cName = imgEl.getAttribute('data-char-name') || '';
        const isUser = imgEl.getAttribute('data-is-user') === '1';
        const lingxiForm =
          imgEl.getAttribute('data-lingxi-form') ||
          (!isUser && cName === '灵汐' ? liveLingxiForm : '');
        if (!cName && !isUser) return;
        const resolved = pm.resolvePortraitForTarget(
          {
            name: cName || heroName,
            isUser,
            gender: isUser ? heroGender : undefined,
            lingxiForm: lingxiForm || undefined,
          },
          { heroName, heroGender }
        );
        if (resolved.sourceType !== 'fallback') {
          if (imgEl.getAttribute('src') !== resolved.url) {
            imgEl.setAttribute('src', resolved.url);
            imgEl.style.display = '';
          }
          const btn = imgEl.closest?.('.nyp-circle-avatar-btn');
          if (btn) {
            btn.setAttribute('data-portrait-url', resolved.url);
            btn.setAttribute('data-portrait-source', resolved.sourceLabel || '');
          }
        }
      });
    };

    patchScopeImages(shadowRoot);
    // Also hot-patch unhydrated L2 <template> fragments so subsequent L2 open uses latest portraits immediately
    shadowRoot.querySelectorAll('template.nyp-l2-tpl').forEach((tpl) => {
      if (tpl.content) patchScopeImages(tpl.content);
    });

    // Only upgrade `.is-no-art` -> art via structural redraw; avoid tearing down active L2 tabs on dead-image fallback (Clue #1)
    shadowRoot.querySelectorAll('.nyp-char-row[data-char-name]').forEach((row) => {
      const cName = row.getAttribute('data-char-name') || '';
      const resolved = pm.resolvePortraitForTarget(
        { name: cName, lingxiForm: cName === '灵汐' ? (liveLingxiForm || 'qingling') : undefined },
        { heroName }
      );
      const wasNoArt = row.classList.contains('is-no-art');
      const nowHasArt = resolved.sourceType !== 'fallback' && Boolean(resolved.url);
      if (wasNoArt && nowHasArt) {
        needsStructuralRedraw = true;
      } else if (!wasNoArt && !nowHasArt) {
        row.classList.add('is-no-art');
      }
    });

    refreshMountedL2WidgetsOnStateChange('tianming-zaohua-tai');

    if (needsStructuralRedraw) {
      if (hasAnyActiveWidgetInput()) {
        deferredPassivePortraitUpdate = true;
        deferredPassiveHudRefresh = true;
      } else {
        void refresh(true);
      }
    }
  }

  function computeHudSignature(snap, mode, portraitRev) {
    const s = snap.settings || {};
    const hero = snap.statData?.主角 || {};
    const world = snap.statData?.世界 || {};
    const lingxiMeta = resolveLiveLingxiHudMeta(snap.statData);
    const qKeys = Object.entries(hero.气运 || {})
      .filter(([k]) => k && !k.startsWith('$'))
      .map(([k, v]) => {
        const uv = safeVal(v);
        if (!uv || typeof uv !== 'object') return k;
        return `${k}:${safeVal(uv.使用状态) || ''}:${safeVal(uv.压制状态) || ''}`;
      })
      .join(',');
    const charDigest = [
      Object.entries(snap.statData?.道侣 || {})
        .map(([k, v]) => `${k}:${safeVal(v?.亲密)}:${safeVal(v?.性别) || ''}:${safeVal(v?.种族) || ''}`)
        .join(','),
      Object.entries(snap.statData?.灵宠 || {})
        .map(([k, v]) => `${k}:${safeVal(v?.亲密度)}:${safeVal(v?.性别) || ''}:${safeVal(v?.种族) || ''}`)
        .join(','),
      Object.entries(snap.statData?.人物 || {})
        .map(([k, v]) => `${k}:${safeVal(v?.好感)}:${safeVal(v?.性别) || ''}:${safeVal(v?.种族) || ''}`)
        .join(','),
    ].join('|');
    const sideDigest = [
      Object.keys(snap.sidecarData?.在场 || {}).join(','),
      Object.keys(snap.sidecarData?.ext_panels || {}).join(','),
      Object.keys(snap.sidecarData?.l2Widgets || {}).join(','),
    ].join('|');
    const gongfaDigest = Object.entries(hero.功法 || {})
      .filter(([k]) => k && !k.startsWith('$'))
      .map(([k, v]) => {
        const uv = safeVal(v);
        if (!uv || typeof uv !== 'object') return k;
        return `${k}:${safeVal(uv.境界) || ''}:${safeVal(uv.熟练度) ?? ''}`;
      })
      .join(',');
    const gearDigest = Object.entries(hero.器物 || {})
      .filter(([k]) => k && !k.startsWith('$'))
      .map(([k, v]) => {
        const uv = safeVal(v);
        if (!uv || typeof uv !== 'object') return k;
        return `${k}:${safeVal(uv.等级) || ''}:${safeVal(uv.状态) || ''}:${safeVal(uv.损耗度) ?? ''}`;
      })
      .join(',');
    const widgetDigest =
      (getL2WidgetDebugForceUnlock() ? 'U1:' : 'U0:') +
      listL2Widgets({ side: 'all' })
        .map(
          (w) =>
            `${w.id}@${w.version}:${w.side}:${w.enabled !== false ? 1 : 0}:${w.supersedeBuiltin !== false ? 1 : 0}:${w.foldUserHeaderBlocks ? 1 : 0}:${w.matchMode || 'any'}:${typeof w.canShow === 'function' ? 1 : 0}:${(w.matchFortunes || []).join('|')}`
        )
        .join(',');
    return [
      mode,
      s.theme || 'pine-gold',
      s.genderFilterMode || 'male-strict-female-bi',
      s.hudMaxWidthPx || 1160,
      Boolean(s.extraApi?.enabled) ? '1' : '0',
      String(s.extraApi?.provider || 'st-native'),
      snap.floorId || 'latest',
      snap.floorLabel || '',
      portraitRev,
      s.userDefaultPortraits?.male || '',
      s.userDefaultPortraits?.female || '',
      s.userDefaultPortraits?.lingxiQingling || '',
      s.userDefaultPortraits?.lingxiFeiyan || '',
      s.userDefaultPortraits?.lingxiTaichu || '',
      lingxiMeta ? `${lingxiMeta.isCondensed ? 1 : 0}:${lingxiMeta.displayForm || ''}` : '',
      safeVal(hero.姓名),
      safeVal(hero.境界),
      safeVal(hero.性别),
      safeVal(hero.灵根),
      safeVal(hero.生命),
      safeVal(hero.精血),
      safeVal(hero.修为),
      safeVal(hero.灵力),
      safeVal(world.当前地点),
      safeVal(world.危机程度),
      qKeys,
      gongfaDigest,
      gearDigest,
      charDigest,
      sideDigest,
      widgetDigest,
      snap.fateState
        ? `${snap.fateState.difficulty}:${snap.fateState.availableBreakthroughDraws}:${snap.fateState.pendingSeals?.length || 0}:${snap.fateState.totalSealsCount || 0}`
        : '',
      getPendingActionBuffersSignature(),
    ].join('::');
  }

  async function refresh(forceRedraw = false, refreshOpts = {}) {
    if (!doc || destroyed) return;
    const snap = hostAdapter.getSnapshot();
    const {
      statData,
      prevStatData,
      sidecarData,
      settings,
      activeOnDaoyuan,
      portraits,
      floorLabel,
      isLatestFloor = true,
    } = snap;

    const themeKey = settings?.theme || 'pine-gold';
    const enabled = settings?.enabled !== false;

    if (!embedded && (!activeOnDaoyuan || !enabled)) {
      if (floatingOrbEl) floatingOrbEl.style.display = 'none';
      if (floatingDrawerEl) floatingDrawerEl.classList.remove('is-open');
      if (floatingBackdropEl) floatingBackdropEl.classList.remove('is-open', 'is-clickable');
      return;
    }

    ensureFloatingDom(themeKey);
    if (floatingOrbEl) floatingOrbEl.style.display = '';

    const pm = getPortraitManagerSafe(portraits);
    if (pm && typeof pm.setKnownCharacterNames === 'function' && statData) {
      const liveNames = [
        ...Object.keys(statData.道侣 || {}),
        ...Object.keys(statData.灵宠 || {}),
        ...Object.keys(statData.人物 || {}),
        ...Object.keys(statData.绝色榜 || {}),
        ...Object.keys(sidecarData?.在场 || {}),
      ].filter((n) => n && !n.startsWith('$'));
      pm.setKnownCharacterNames(liveNames);
    }

    const portraitRev = pm ? pm.getPortraitRevision() : (snap.portraitRev || 0);
    const mode = getDeviceMode();
    const isMobile = mode === 'mobile';

    // Sync initial open/minimized state from host settings on first real ST mount
    if (!embedded && lastDeviceMode === null) {
      isDrawerOpen = settings?.minimized === false;
    }

    const modeChanged = lastDeviceMode !== null && lastDeviceMode !== mode;
    const nextSig = computeHudSignature(snap, mode, portraitRev);

    const hero = statData?.主角 || {};
    const world = statData?.世界 || {};
    const crisis = String(safeVal(world.危机程度) || '无').trim();
    const heroName = String(safeVal(hero.姓名) || '道友').trim();
    const heroGender = String(safeVal(hero.性别) || '男').trim();
    const heroRealm = String(safeVal(hero.境界) || '凡人（DC:0）').trim();

    const virtualChars = collectL2VirtualCharacters({
      statData,
      hostDeps: buildWidgetHostDeps(),
      debugForceUnlock: Boolean(settings?.debugForceUnlock || getL2WidgetDebugForceUnlock()),
    });
    const chars = collectCharactersFromStatData(
      statData,
      prevStatData,
      sidecarData,
      settings?.genderFilterMode || 'male-strict-female-bi',
      heroGender,
      virtualChars
    );

    const qiyunMap = hero.气运 && typeof hero.气运 === 'object' ? hero.气运 : {};
    const allQiyun = normalizeHeroQiyunList(qiyunMap, sidecarData);

    const activeQiyun = allQiyun.filter((q) => !q.restricted);
    const restrictedQiyun = allQiyun.filter((q) => q.restricted);
    const inSceneCount = chars.filter((c) => c.inSidecar).length || chars.length;

    // Update Floating Orb label & crisis state (浮生命晷 unified brand)
    if (floatingOrbEl) {
      const hasCrisis = Boolean(crisis && crisis !== '无' && crisis !== '低' && crisis !== '正常');
      floatingOrbEl.classList.toggle('is-crisis', hasCrisis);
      if (isMobile) {
        floatingOrbEl.innerHTML = `<span class="nyp-orb-glyph">晷</span><span class="nyp-orb-badge">${inSceneCount}</span>`;
      } else {
        floatingOrbEl.innerHTML = `<span>◈ 浮生命晷 · 在场 ${inSceneCount} · 气运 ${activeQiyun.length}</span>`;
      }
    }

    applyLayoutGeometry(mode, settings || {}, modeChanged);
    lastDeviceMode = mode;

    // Always synchronize topbar output-mode / API buttons in-place BEFORE signature early-return
    syncApiHeaderBtnVisual();

    // Incremental diff check: skip rebuilding ShadowRoot if signature is identical
    if (!forceRedraw && !modeChanged && nextSig === lastRenderSig && shadowRoot?.querySelector('.nyp-wrap')) {
      applyDrawerOpenVisuals(isDrawerOpen, settings || {});
      return;
    }

    // Focus-protection guard: defer passive full-DOM host refreshes while user is actively typing
    // inside any mounted L2 widget or submodal form control; auto-flushed on `focusout`.
    if (
      !refreshOpts?.bypassFocusGuard &&
      !modeChanged &&
      shadowRoot?.querySelector('.nyp-wrap') &&
      hasAnyActiveWidgetInput()
    ) {
      deferredPassiveHudRefresh = true;
      applyDrawerOpenVisuals(isDrawerOpen, settings || {});
      return;
    }

    // Snapshot L2 & scroll state before rebuilding ShadowRoot (Constraint #3)
    snapshotScrollAndOpenState();
    const preservedFateModals = [];
    if (refreshOpts?.closeFateModal !== true && activeOnDaoyuan && subModalStack.length > 0) {
      const currentFateChatId = String(
        snap?.fateState?.chatId || hostAdapter.getFateState?.()?.chatId || ''
      );
      for (let i = subModalStack.length - 1; i >= 0; i -= 1) {
        const entry = subModalStack[i];
        const sameChat =
          !entry?.chatId || !currentFateChatId || entry.chatId === currentFateChatId;
        if (entry?.widgetId === 'fate-progression' && sameChat) {
          const [detached] = subModalStack.splice(i, 1);
          const mBody = detached?.maskEl?.querySelector?.('.nyp-widget-submodal-body');
          detached._savedScroll = mBody
            ? {
                bodyTop: Number(mBody.scrollTop) || 0,
                targetTop: Number(mBody.querySelector('.nyp-fate-col-target .nyp-fate-list')?.scrollTop) || 0,
                fodderTop: Number(mBody.querySelector('.nyp-fate-col-fodder .nyp-fate-list')?.scrollTop) || 0,
              }
            : null;
          runCleanup('弹窗遮罩移除失败', () => detached.maskEl?.remove?.());
          preservedFateModals.unshift(detached);
        }
      }
    }
    closeSubModal({ all: true });
    unmountAllL2Widgets();
    shadowRoot?.querySelector?.('.nyp-wrap')?.__nypDestroy?.();
    lastRenderSig = nextSig;

    const bonuses = computeRealHeroBonuses(heroRealm, qiyunMap, sidecarData, statData);
    const widgetHostDeps = buildWidgetHostDeps();
    const lingxiHudMeta = resolveLiveLingxiHudMeta(statData);
    if (lingxiHudMeta) {
      const lingxiChar = chars.find((c) => c.name === '灵汐');
      if (lingxiChar) {
        if (lingxiHudMeta.isCondensed) {
          lingxiChar.inSidecar = true;
        }
        if (!lingxiChar.heartVoice) {
          const liveVoice = String(lingxiHudMeta.moodLine || lingxiHudMeta.latestSpiritLine || '').trim();
          if (liveVoice) lingxiChar.heartVoice = liveVoice;
        }
      }
    }
    const hasCondensedLingxi = Boolean(
      lingxiHudMeta?.isCondensed && chars.some((c) => c.name === '灵汐')
    );
    if (uiMem.leftL1PresenceFilter === 'lingxi' && !hasCondensedLingxi) {
      uiMem.leftL1PresenceFilter = 'all';
    }
    lastCollectedCharsByName = new Map(chars.map((c) => [c.name, c]));
    const tabOrder = hostAdapter.getEffectiveL2LazyManifest?.() ?? L2_WIDGET_LAZY_MANIFEST;
    const userWidgets = getUnlockedL2Widgets('user', statData);
    const unlockedUserWidgets = orderLazyWidgetTabs(userWidgets, tabOrder).sort((a, b) => {
      if (a.id === 'tianming-zaohua-tai' && b.id !== 'tianming-zaohua-tai') return 1;
      if (b.id === 'tianming-zaohua-tai' && a.id !== 'tianming-zaohua-tai') return -1;
      return 0;
    });
    const charWidgetBadgeCache = new Map();
    const resolveCharWidgetBadge = (w, charName = '') => {
      const cleanName = String(charName || '').trim();
      const cacheKey = `${w.id}::${cleanName}`;
      if (charWidgetBadgeCache.has(cacheKey)) return charWidgetBadgeCache.get(cacheKey);
      let badge = null;
      if (typeof w.getBadge === 'function') {
        try {
          badge = w.getBadge(
            createL2WidgetBridge(w, { ...widgetHostDeps, side: 'char', targetCharName: cleanName }),
            { side: 'char', charName: cleanName, targetCharName: cleanName }
          );
        } catch { warnOnce('组件角标读取失败，本次隐藏角标'); }
      }
      charWidgetBadgeCache.set(cacheKey, badge);
      return badge;
    };
    const supersedeInfo = resolveSupersededFortuneSets(statData);
    if (
      uiMem.activeUserL2Tab !== 'qiyun' &&
      !unlockedUserWidgets.some((w) => w.id === uiMem.activeUserL2Tab)
    ) {
      uiMem.activeUserL2Tab = 'qiyun';
    }

    const hasEmotionHud = activeQiyun.some((q) => q.name === '好感度显示' || q.name === '真·好感度显示');
    const hasTrueFortune = activeQiyun.some((q) => q.name.startsWith('真·') || bonuses.ignoreSuppression);
    const hasAnyOcular = hasEmotionHud || activeQiyun.some((q) => resolveFortuneVisionDomains(q.name, q.effect).length > 0);
    const hasDualAllure = activeQiyun.some((q) => resolveFortuneVisionDomains(q.name, q.effect).includes('resonance'));

    if (chars.length > 0) {
      const isVisibleUnderFilter = (c) => {
        if (uiMem.leftL1PresenceFilter === 'lingxi') return c.name === '灵汐';
        const pk = c.inSidecar ? 'present' : 'away';
        if (uiMem.leftL1PresenceFilter === 'present') return pk === 'present';
        if (uiMem.leftL1PresenceFilter === 'away') return pk === 'away';
        return true;
      };
      const visibleChars = chars.filter(isVisibleUnderFilter);
      const activePool = visibleChars.length > 0 ? visibleChars : chars;
      const matchedByKey = activePool.find((c) => c.key === uiMem.activeCharKey);
      const matchedByName = !matchedByKey && uiMem.activeCharName
        ? activePool.find((c) => c.name === uiMem.activeCharName)
        : null;
      const resolvedActive = matchedByKey || matchedByName || activePool[0];
      uiMem.activeCharKey = resolvedActive.key;
      uiMem.activeCharName = resolvedActive.name;
    } else {
      uiMem.activeCharKey = '';
      uiMem.activeCharName = '';
      uiMem.leftL2Open = false;
    }

    const l1CharRowsHtml = [];
    const railItemsHtml = [];
    const l2CharHeadsHtml = [];
    const l2CharViewsHtml = [];

    chars.forEach((c) => {
      const isActChar = c.key === uiMem.activeCharKey;
      const favInfo = resolveFavDisplay(c.bondVal, { isDaolv: c.isDaolv, relationText: c.relation });
      const sealChar = String(c.sealChar || '').trim() || extractSealChar(c.name, '灵');
      const explicitMark = String(c.sidecar?.印记 || safeVal(c.rawObj?.印记) || '').trim();
      const glowDot = resolveRailGlowDot(c.inSidecar, explicitMark);
      const charLingxiForm =
        c.name === '灵汐' ? (c.lingxiForm || lingxiHudMeta?.displayForm || 'qingling') : '';
      const lingxiFormAttr = charLingxiForm ? ` data-lingxi-form="${escapeHtml(charLingxiForm)}"` : '';
      const pInfo = pm.resolvePortraitForTarget(
        {
          name: c.name,
          isDaolv: c.isDaolv,
          status: c.status,
          relation: c.relation,
          lingxiForm: charLingxiForm || undefined,
        },
        { heroName }
      );
      const hasRealArt = pInfo.sourceType !== 'fallback';

      const curTargetDc = parseRealDcNumber(c.realm) || 0;
      const supThreshold = bonuses.crossRealmDelta > 0 ? Math.max(29, bonuses.crossRealmDelta) : 29;
      const suppressed = hasAnyOcular && curTargetDc > 0 && curTargetDc - bonuses.effectiveDc > supThreshold && !hasTrueFortune;

      const quadCopy = resolveQuadrantCopy(heroGender, c.gender, {
        isSpiritPet: c.isSpiritPet,
        targetRace: c.race,
        targetRawObj: c.rawObj,
      });
      const charMode = c.isSpiritPet
        ? '情缘'
        : c.sidecar?.模式 === '交涉' || quadCopy.quadrant === 'male_to_male'
          ? '交涉'
          : '情缘';
      const isTactic = charMode === '交涉';

      const meaningfulStatus = !isGenericStatusPlaceholder(c.status) ? c.status : '';
      const quotePlain = (c.heartVoice && c.heartVoice !== '无' && c.heartVoice !== '未知')
        ? c.heartVoice
        : explicitMark && !explicitMark.includes('未镌刻')
          ? explicitMark
          : meaningfulStatus || c.beautyLore || c.appearance || (c.personality ? `性格：${c.personality}` : `${c.rolePlain} · ${c.relation}`);

      const favLabelHtml = `<span class="nyp-mob-hide">当前</span>${escapeHtml(c.bondLabel)}`;
      const favChipText = hasEmotionHud
        ? `<span>${favLabelHtml}</span><strong>${escapeHtml(favInfo.displayText)}</strong>${c.bondDeltaHtml}`
        : `<span>${c.inSidecar ? '在场状态' : '名录状态'}</span><strong>${escapeHtml(c.relation)}</strong>`;
      const realmShortL1 = c.realm.replace(/[（(][^）)]*[）)]/g, '').trim() || c.realm;
      const presenceKind = c.inSidecar ? 'present' : 'away';
      const hideByPresence =
        (uiMem.leftL1PresenceFilter === 'lingxi' && c.name !== '灵汐') ||
        (uiMem.leftL1PresenceFilter === 'present' && presenceKind !== 'present') ||
        (uiMem.leftL1PresenceFilter === 'away' && presenceKind !== 'away');

      l1CharRowsHtml.push(`<button type="button" class="nyp-char-row${hasRealArt ? '' : ' is-no-art'}${hideByPresence ? ' is-presence-hidden' : ''}" data-char-key="${escapeHtml(c.key)}" data-char-name="${escapeHtml(c.name)}" data-presence="${presenceKind}" aria-label="${escapeHtml(c.name)} · ${escapeHtml(c.rolePlain)}">
        <div class="nyp-char-art-box">${
          hasRealArt
            ? `<img class="nyp-char-art-img" src="${escapeHtml(pInfo.url)}" data-fallback-src="${escapeHtml(pInfo.fallbackUrl)}" data-char-name="${escapeHtml(c.name)}"${lingxiFormAttr} alt="${escapeHtml(c.name)}" decoding="async" referrerpolicy="no-referrer"><div class="nyp-char-art-mask"></div>`
            : `<div class="nyp-no-art-ornament" aria-hidden="true"></div>`
        }</div>
        <div class="nyp-char-row-top">
          <div class="nyp-char-id-line">
            <span class="nyp-seal" title="${escapeHtml(c.name)} · ${escapeHtml(c.rolePlain)}">${escapeHtml(sealChar)}</span>
            <span class="nyp-char-row-name" title="${escapeHtml(c.name)}">${escapeHtml(c.name)}</span>
            <span class="nyp-char-role" title="${escapeHtml(c.name)} · ${escapeHtml(c.rolePlain)}">${escapeHtml(c.rolePlain)}</span>
          </div>
          <div class="nyp-c-quote">${escapeHtml(quotePlain)}</div>
        </div>
        <div class="nyp-char-row-foot">
          <div class="nyp-char-foot-left">
            <div class="nyp-fav-box${favInfo.isNegative ? ' is-neg' : ''}">${favChipText}</div>
            <span class="nyp-char-foot-meta">${c.inSidecar ? '◇ 在场' : '◇ 远游'} · ${escapeHtml(realmShortL1)}</span>
          </div>
          <span class="nyp-char-foot-cta">详情</span>
        </div>
      </button>`);

      const railGlowHtml = glowDot
        ? `<span class="nyp-rail-glow is-${glowDot}" title="${glowDot === 'mark' ? '已镌印记' : '当前在场'}"></span>`
        : '';
      const railArtHtml = hasRealArt
        ? `<img class="nyp-rail-card-img" src="${escapeHtml(pInfo.url)}" data-fallback-src="${escapeHtml(pInfo.fallbackUrl)}" data-char-name="${escapeHtml(c.name)}"${lingxiFormAttr} alt="${escapeHtml(c.name)}" decoding="async" referrerpolicy="no-referrer">`
        : `<span class="nyp-rail-card-seal" aria-hidden="true">${escapeHtml(sealChar)}</span>`;
      const railFavHtml = hasEmotionHud
        ? `<span class="nyp-rail-fav${favInfo.isNegative ? ' is-neg' : ''}">${escapeHtml(favInfo.displayText)}</span>`
        : '';

      railItemsHtml.push(`<button type="button" class="nyp-rail-item${isActChar ? ' is-active' : ''}" data-char-key="${escapeHtml(c.key)}" title="${escapeHtml(c.name)} · ${escapeHtml(c.relation)}">
        ${railGlowHtml}
        ${railArtHtml}
        <span class="nyp-rail-card-foot"><span class="nyp-rail-name">${escapeHtml(compactRailName(c.name))}</span>${railFavHtml}</span>
        <span class="nyp-rail-tone-bar" style="background:${favInfo.toneColor};"></span>
      </button>`);

      const allowEroticMark = !c.isSpiritPet && quadCopy.quadrant !== 'male_to_male';
      const markPlaqueHtml = !suppressed && allowEroticMark && explicitMark
        ? renderMarkPlaqueHtml(explicitMark, escapeHtml)
        : '';
      const hasEngravedMark = Boolean(markPlaqueHtml && !markPlaqueHtml.includes('is-unmarked'));
      const useOrbitHeadlineHeader = Boolean(hasEmotionHud && !suppressed);
      const realmShort = c.realm.replace(/[（(][^）)]*[）)]/g, '').trim() || c.realm;
      const dcInline = curTargetDc > 0 ? ` (DC:${curTargetDc})` : '';
      const dcTight = curTargetDc > 0 ? `(DC:${curTargetDc})` : '';
      const orbitHeadline = useOrbitHeadlineHeader
        ? [c.name, c.relation || c.rolePlain, `${realmShort}${dcTight}`].filter(Boolean).join(' · ')
        : '';

      const realLustVal = allowEroticMark ? parseRealBoundedPct(c.sidecar?.唤醒) : null;
      const showArousal =
        hasEmotionHud &&
        !isTactic &&
        allowEroticMark &&
        realLustVal !== null &&
        (hasDualAllure || realLustVal > 0);
      const orbitNote = c.appearance || c.heartVoice || (!isGenericStatusPlaceholder(c.status) ? c.status : c.beautyLore || '');
      const starOrbitHtml = renderCharStarOrbitInstrument(
        {
          charKey: c.key,
          charName: c.name,
          favInfo,
          favDisplay: c.bondVal ?? 0,
          hasEmotionHud,
          showArousal,
          lustVal: realLustVal,
          isDaolv: c.isDaolv,
          isPet: c.isSpiritPet,
          isTactic,
          suppressed,
          supThreshold,
          stagePlain: c.relation,
          headlineText: orbitHeadline,
          noteText: orbitNote,
          portraitUrl: hasRealArt ? pInfo.url : '',
          markPlaqueHtml: '',
        },
        escapeHtml
      );

      let visionHtml = '';
      let visionCount = 0;
      if (!suppressed) {
        const charWidgets = getUnlockedL2Widgets('char', statData, {
          charName: c.name,
          charData: c.rawObj,
          charItem: c,
          isSpiritPet: c.isSpiritPet,
        });
        const perCharUnlockedWidgets = orderLazyWidgetTabs(charWidgets, tabOrder).map((w) => ({
          id: w.id,
          title: w.title,
          icon: w.icon,
          badge: resolveCharWidgetBadge(w, c.name),
        }));
        const perCharSupersede = resolveSupersededFortuneSets(statData, {
          charName: c.name,
          charData: c.rawObj,
          charItem: c,
          isSpiritPet: c.isSpiritPet,
        });
        const visRes = renderCharDynamicVisionSection(
          {
            qiyunMap,
            heroGender,
            heroBonuses: bonuses,
            charItem: c,
            sidecar: c.sidecar,
            activeDomainId: uiMem.activeVisionByChar[c.name] || '',
            extraCharWidgets: perCharUnlockedWidgets,
            supersededCharFortunes: perCharSupersede.supersededCharFortunes,
          },
          escapeHtml
        );
        visionHtml = visRes.html;
        visionCount = visRes.activeDomains?.length || 0;
        if (visRes.selectedDomainId) uiMem.activeVisionByChar[c.name] = visRes.selectedDomainId;
      }

      const daoxinNum = parseRealBoundedPct(c.rawObj?.道心);
      const lingliText = formatBoundedPct(c.rawObj?.灵力, '未知');
      const pureBasicBlock = visionCount === 0
        ? `<div class="nyp-pure-status-row">
            <span>阶段：${escapeHtml(c.relation)}</span><span>·</span><span>状态：${escapeHtml(c.status)}</span><span>·</span><span>性格：${escapeHtml(c.personality || '沉静')}</span><span>·</span><span>道心：${daoxinNum !== null ? daoxinNum : '—'}</span><span>·</span><span>灵力：${escapeHtml(lingliText)}</span>
          </div>`
        : '';

      const headFavPill = hasEmotionHud && !suppressed
        ? `<span class="nyp-head-fav-pill${favInfo.isNegative ? ' is-neg' : ''}">${escapeHtml(c.bondLabel)} ${escapeHtml(favInfo.displayText)}${c.bondDeltaHtml}</span>`
        : '';
      const charHeadRow2 = suppressed
        ? `<span class="nyp-lbl-hostile">${supThreshold > 29 ? `ΔDC&gt;${supThreshold}` : 'ΔDC≥30'} 压制</span><span class="nyp-l2-head-sep">·</span><span>${escapeHtml(realmShort)}${dcInline}</span>`
        : `<span class="nyp-char-l2-role">${escapeHtml(c.beautyRank || c.rolePlain)}</span><span class="nyp-l2-head-sep">·</span><span class="nyp-char-l2-realm" title="${escapeHtml(c.realm)}">${escapeHtml(realmShort)}${dcInline}</span>`;
      const charHeadArt = hasRealArt
        ? `<div class="nyp-head-art-layer is-left" aria-hidden="true"><img class="nyp-head-art-img" src="${escapeHtml(pInfo.url)}" data-char-name="${escapeHtml(c.name)}"${lingxiFormAttr} alt="" decoding="async" referrerpolicy="no-referrer"><div class="nyp-head-art-scrim"></div></div>`
        : '';
      const charHeadMidHtml = useOrbitHeadlineHeader
        ? `<div class="nyp-char-l2-head-mark">${hasEngravedMark ? markPlaqueHtml : ''}</div>`
        : `<div class="nyp-char-l2-meta">
          <div class="nyp-char-l2-row1">
            <span class="nyp-name" data-char-name="${escapeHtml(c.name)}">${escapeHtml(c.name)}</span>
            ${headFavPill}
          </div>
          <div class="nyp-char-l2-row2">${charHeadRow2}</div>
        </div>`;

      l2CharHeadsHtml.push(`<div class="nyp-char-l2-head${isActChar ? ' is-active' : ''}${useOrbitHeadlineHeader ? ' is-orbit-header' : ''}" data-char-key="${escapeHtml(c.key)}">
        ${charHeadArt}
        <button type="button" class="nyp-l2-back-btn" data-nyp-left-back title="返回角色总览">← 返回</button>
        ${charHeadMidHtml}
        <button type="button" class="nyp-circle-avatar-btn nyp-avatar-btn" data-char-name="${escapeHtml(c.name)}"${lingxiFormAttr} data-portrait-url="${escapeHtml(pInfo.url)}" data-fallback-url="${escapeHtml(pInfo.fallbackUrl)}" data-portrait-source="${escapeHtml(pInfo.sourceLabel || '')}" data-char-title="${escapeHtml(c.name)}" data-char-sub="${escapeHtml(c.rolePlain)} · ${escapeHtml(c.realm)}" data-char-lore="${escapeHtml((c.beautyLore || c.appearance || '').slice(0, 120))}" title="点击放大查看与管理「${escapeHtml(c.name)}」立绘">
          <img class="nyp-circle-avatar-img" src="${escapeHtml(pInfo.url)}" data-fallback-src="${escapeHtml(pInfo.fallbackUrl)}" data-char-name="${escapeHtml(c.name)}"${lingxiFormAttr} alt="${escapeHtml(c.name)}" decoding="async" referrerpolicy="no-referrer">
          <span class="nyp-avatar-zoom">⤢</span>
        </button>
      </div>`);

      l2CharViewsHtml.push(`<div class="nyp-char-detail-view${isActChar ? ' is-active' : ''}" data-char-key="${escapeHtml(c.key)}" data-char-name="${escapeHtml(c.name)}" data-char-mode="${charMode}" data-vision-count="${visionCount}">
        <div class="nyp-char-l2-body">
          ${useOrbitHeadlineHeader ? '' : markPlaqueHtml}${starOrbitHtml}${visionHtml}${pureBasicBlock}
        </div>
      </div>`);
    });

    // Right Pane (User L1 + User L2)
    const userPortrait = pm.resolvePortraitForTarget(
      { name: heroName, isUser: true, gender: heroGender },
      { heroName, heroGender }
    );
    const userHasRealArt = userPortrait.sourceType !== 'fallback';
    const userRings = resolveUserDualRings(hero);
    const userRingsSvg = renderUserDualRingSvg(userRings);

    const astrolabeHtml = renderUserAstrolabeInstrument(
      {
        baseDc: bonuses.baseDc,
        fortuneDcBonus: bonuses.bonusDc,
        effectiveDc: bonuses.normalEffectiveDc ?? bonuses.effectiveDc,
        normalEffectiveDc: bonuses.normalEffectiveDc ?? bonuses.effectiveDc,
        maxCapEffectiveDc: bonuses.maxCapEffectiveDc ?? bonuses.effectiveDc,
        fortuneSlotBonus: bonuses.fortuneSlotBonus ?? 0,
        heavenlyDao: bonuses.heavenlyDao || null,
        maxMultiplier: bonuses.maxMultiplier || 1,
        cultivationPct: bonuses.cultivationPct || 0,
        ignoreSuppression: bonuses.ignoreSuppression,
        crossRealmDelta: bonuses.crossRealmDelta || 0,
        activeCount: activeQiyun.length,
      },
      escapeHtml
    );

    const daoBodyHtml = renderSymmetricDaoBodyCabin(heroGender, qiyunMap, uiMem.daoBodyOpen, escapeHtml, {
      supersededUserFortunes: supersedeInfo.supersededUserFortunes,
    });

    let sysCabinHtml = '';
    {
      const sysRes = renderUserSystemPivotCabin(
        statData,
        sidecarData?.ext_panels || {},
        uiMem.activeSysFortune,
        escapeHtml,
        {
          cabinOpen: uiMem.sysCabinOpen,
          supersededUserFortunes: supersedeInfo.supersededUserFortunes,
        }
      );
      sysCabinHtml = sysRes.html;
      if (sysRes.activeName) uiMem.activeSysFortune = sysRes.activeName;
    }

    const trueTierCount = activeQiyun.filter((q) => q.isTrueTier).length;
    const activatableCount = activeQiyun.filter((q) => q.isActivatable).length;
    const qCardsHtml = activeQiyun.length > 0
      ? activeQiyun.map((q) => {
          const isTrueTier = Boolean(q.isTrueTier);
          const isActivatable = Boolean(q.isActivatable);

          const jumpWidget = supersedeInfo.userFortuneToWidget.get(q.name) || null;
          const { clauseItems, explicitTags } = extractRealFortuneClauses(q.effect, q.name);
          const maxChips = jumpWidget ? 1 : 3;
          const chips = (explicitTags.length > 0 ? explicitTags : [q.useSt || '常驻']).slice(0, maxChips);
          const chipsHtml = chips
            .map((ch, cIdx) => {
              const tone = classifyQiyunChipTone(ch);
              return `<span class="nyp-qy-chip${tone ? ` ${tone}` : ''}${cIdx === 2 ? ' is-wide-only' : ''}">${escapeHtml(ch)}</span>`;
            })
            .join('');

          const clausesHtml = (clauseItems || []).slice(0, 3).map((item) => {
            return `<div class="nyp-qy-clause"><span class="nyp-qy-clause-lbl ${item.cls}">[${escapeHtml(item.label)}]</span><span>${highlightMetricsHtml(item.text)}</span></div>`;
          }).join('');

          const fMode = uiMem.qyFilter;
          const show = fMode === 'all' || (fMode === 'true' && isTrueTier) || (fMode === 'active' && isActivatable);
          const isOpen = uiMem.openQyKeys.has(q.name);
          const jumpBtnHtml = jumpWidget
            ? `<button type="button" class="nyp-qy-jump-btn" data-qy-jump-widget="${escapeHtml(jumpWidget.id)}" title="直达「${escapeHtml(jumpWidget.title)}」独立面板">↗ 独立面板</button>`
            : '';

          return `<details class="nyp-qy-acc${isTrueTier ? ' is-true-tier' : ''}${jumpWidget ? ' has-jump' : ''}${!show ? ' is-filtered-out' : ''}" data-qy-key="${escapeHtml(q.name)}" data-qy-true="${isTrueTier ? '1' : '0'}" data-qy-active="${isActivatable ? '1' : '0'}"${isOpen ? ' open' : ''}>
            <summary class="nyp-qy-sum">
              <span class="nyp-qy-sum-left">
                <span class="nyp-qy-name">${escapeHtml(q.name)}</span>
                <span class="nyp-qy-chips">${chipsHtml}</span>
              </span>
              <span class="nyp-qy-sum-right">${jumpBtnHtml}<span class="nyp-qy-chev">▾</span></span>
            </summary>
            <div class="nyp-qy-drawer">${clausesHtml}</div>
          </details>`;
        }).join('')
      : `<div class="nyp-qy-card-off"><div class="nyp-qy-eff-off"><span class="nyp-empty-hint">当前暂无生效中气运${restrictedQiyun.length > 0 ? `（下方有 ${restrictedQiyun.length} 项受限气运）` : '，待开局或奇遇获取后显化'}。</span></div></div>`;

    const qySupBadgeHtml = bonuses.ignoreSuppression
      ? '<span class="nyp-qy-sup-badge">真·无视压制</span>'
      : bonuses.crossRealmDelta > 0
        ? `<span class="nyp-qy-sup-badge">越阶 Δ${bonuses.crossRealmDelta}</span>`
        : '<span class="nyp-qy-sup-badge is-muted">常规 Δ&lt;30</span>';

    const qyFilterBarHtml = `<div class="nyp-qy-filter-bar" role="group" aria-label="气运快速筛选">
      <div class="nyp-qy-filter-group">
        <button type="button" class="nyp-qy-filter-btn${uiMem.qyFilter === 'all' ? ' is-active' : ''}" data-qy-filter="all">全部 ${activeQiyun.length}</button>
        <button type="button" class="nyp-qy-filter-btn${uiMem.qyFilter === 'true' ? ' is-active' : ''}" data-qy-filter="true">真·逆天 ${trueTierCount}</button>
        <button type="button" class="nyp-qy-filter-btn${uiMem.qyFilter === 'active' ? ' is-active' : ''}" data-qy-filter="active">可催动 ${activatableCount}</button>
      </div>
      <div class="nyp-qy-filter-right">
        ${qySupBadgeHtml}
        <button type="button" class="nyp-qy-collapse-btn" data-qy-act="collapse-all" title="收起右侧全部已展开的气运、道体舱、系统枢机与传讯折叠区">一键收起</button>
      </div>
    </div>`;

    const restrictedHtml = restrictedQiyun.length > 0
      ? `<details class="nyp-l2-subfold" data-subfold="restricted"${uiMem.restrictedFoldOpen ? ' open' : ''}>
          <summary><span>▸ 受限 / 压制中气运（${restrictedQiyun.length} 项）</span><span class="nyp-qy-chev">▾</span></summary>
          <div class="nyp-qy-list">
            ${restrictedQiyun.map((rq) => `<div class="nyp-qy-card-off">
              <div class="nyp-qy-top"><span class="nyp-qy-name-off">◇ ${escapeHtml(rq.name)}</span><span class="nyp-qy-st-off">${escapeHtml(rq.supSt !== '正常' ? rq.supSt : rq.useSt)}</span></div>
              <div class="nyp-qy-eff-off">${rq.effect ? highlightMetricsHtml(rq.effect) : '（暂无气运效果说明）'}</div>
            </div>`).join('')}
          </div>
        </details>`
      : '';

    const jadeEntries = Object.entries(statData?.玉简 || {}).filter(([k]) => !k.startsWith('$'));
    const spiritLines = Array.isArray(statData?.$器灵台词) ? statData.$器灵台词 : [];
    const jadeSlipHtml = jadeEntries.length > 0 || spiritLines.length > 0
      ? `<details class="nyp-l2-subfold" data-subfold="jade-spirit"${uiMem.jadeSpiritFoldOpen ? ' open' : ''}>
          <summary><span>▸ 传讯玉简 &amp; 器灵（×${jadeEntries.length}）</span><span class="nyp-qy-chev">▾</span></summary>
          <div class="nyp-mod-box nyp-mod-cyan">
            ${spiritLines.length > 0 ? `<div style="margin-bottom:4px;">♡ 器灵：${escapeHtml(spiritLines[spiritLines.length - 1])}</div>` : ''}
            ${jadeEntries.length > 0
              ? jadeEntries.slice(0, 4).map(([fName, info]) => {
                  const favSeg = hasEmotionHud ? `（好感 ${escapeHtml(safeVal(info?.好感度) ?? '—')}）` : '';
                  return `<div><strong>✦ ${escapeHtml(fName)}</strong>${favSeg}</div>`;
                }).join('')
              : '<div>暂无传讯记录</div>'}
          </div>
        </details>`
      : '';

    const hd = bonuses.heavenlyDao || {
      baseDc: bonuses.baseDc,
      manualBonus: 0,
      spiritRootBonus: 0,
      normalExternalBonus: 0,
      fortuneSlotBonus: bonuses.fortuneSlotBonus ?? 0,
      normalEffectiveDc: bonuses.normalEffectiveDc ?? bonuses.effectiveDc,
      maxCapEffectiveDc: bonuses.maxCapEffectiveDc ?? bonuses.effectiveDc,
    };
    const summaryMetrics = isMobile
      ? [
          `功法+${hd.manualBonus}`,
          `灵根+${hd.spiritRootBonus}`,
          `外物${hd.normalExternalBonus}/3`,
          `气运+${hd.fortuneSlotBonus > 0 ? hd.fortuneSlotBonus : 0}`,
          `倍率×${bonuses.maxMultiplier || 1}`,
          `修炼+${bonuses.cultivationPct || 0}%`,
        ]
      : [
          `功法 +${hd.manualBonus}`,
          `灵根 +${hd.spiritRootBonus}`,
          `同阶外物 ${hd.normalExternalBonus}/3`,
          `气运催动 +${hd.fortuneSlotBonus > 0 ? hd.fortuneSlotBonus : 0}`,
          `倍率 ×${bonuses.maxMultiplier || 1}`,
          `修炼 +${bonuses.cultivationPct || 0}%`,
        ];

    const dcChunksHtml = isMobile
      ? `<span class="nyp-dc-chunk is-normal">常态DC ${hd.normalEffectiveDc}</span><span class="nyp-dc-chunk is-sep">·</span><span class="nyp-dc-chunk is-max">催动上限${hd.maxCapEffectiveDc}</span>`
      : `<span class="nyp-dc-chunk is-normal">常态 DC ${hd.normalEffectiveDc}</span><span class="nyp-dc-chunk is-sep">·</span><span class="nyp-dc-chunk is-max">催动上限 ${hd.maxCapEffectiveDc}</span>`;

    const heroRealmShort = heroRealm.replace(/[（(][^）)]*[）)]/g, '').trim() || heroRealm;
    const heroHeadRow2Parts = [`<span class="nyp-char-l2-realm">${escapeHtml(heroRealmShort)}</span>`];
    if (userRings.outer) {
      heroHeadRow2Parts.push(`<span class="nyp-user-l2-ring-item"><i class="nyp-ring-dot is-gold"></i>${escapeHtml(userRings.outer.label)}${userRings.outer.pct}%</span>`);
    }
    if (userRings.inner) {
      heroHeadRow2Parts.push(`<span class="nyp-user-l2-ring-item"><i class="nyp-ring-dot is-jade"></i>${escapeHtml(userRings.inner.label)}${userRings.inner.pct}%</span>`);
    }

    const userHeadArt = userHasRealArt
      ? `<div class="nyp-head-art-layer is-right" aria-hidden="true"><img class="nyp-head-art-img" src="${escapeHtml(userPortrait.url)}" data-char-name="${escapeHtml(heroName)}" data-is-user="1" alt="" decoding="async" referrerpolicy="no-referrer"><div class="nyp-head-art-scrim"></div></div>`
      : '';
    const hudBleedHtml = userHasRealArt
      ? `<div class="nyp-hud-bleed-layer" aria-hidden="true"><img class="nyp-hud-bleed-img" src="${escapeHtml(userPortrait.url)}" data-char-name="${escapeHtml(heroName)}" data-is-user="1" alt="" decoding="async" referrerpolicy="no-referrer"><div class="nyp-hud-bleed-scrim"></div></div>`
      : '';
    const presentCharCount = chars.filter((c) => c.inSidecar).length;
    const awayCharCount = chars.length - presentCharCount;
    const initialVisibleCharCount = chars.filter((c) => {
      if (uiMem.leftL1PresenceFilter === 'lingxi') return c.name === '灵汐';
      const pk = c.inSidecar ? 'present' : 'away';
      if (uiMem.leftL1PresenceFilter === 'present') return pk === 'present';
      if (uiMem.leftL1PresenceFilter === 'away') return pk === 'away';
      return true;
    }).length;
    const initialVisibleCharsAttr =
      initialVisibleCharCount <= 0
        ? '0'
        : initialVisibleCharCount === 1
          ? '1'
          : initialVisibleCharCount === 2
            ? '2'
            : initialVisibleCharCount === 3
              ? '3'
              : 'many';
    const showPresenceBar =
      hasCondensedLingxi || chars.length >= 4 || (presentCharCount > 0 && awayCharCount > 0);
    const lingxiFilterBtnHtml = hasCondensedLingxi
      ? `<button type="button" class="nyp-l1-filter-btn is-lingxi-special${uiMem.leftL1PresenceFilter === 'lingxi' ? ' is-active' : ''}" data-l1-presence="lingxi">✦ 灵汐</button>`
      : '';
    const presenceFilterBarHtml = showPresenceBar
      ? `<div class="nyp-l1-filter-bar${hasCondensedLingxi ? ' has-lingxi-btn' : ''}" role="group" aria-label="人物在场筛选">
          <button type="button" class="nyp-l1-filter-btn${uiMem.leftL1PresenceFilter === 'all' ? ' is-active' : ''}" data-l1-presence="all">全部 ${chars.length}</button>
          <button type="button" class="nyp-l1-filter-btn${uiMem.leftL1PresenceFilter === 'present' ? ' is-active' : ''}" data-l1-presence="present">在场 ${presentCharCount}</button>
          <button type="button" class="nyp-l1-filter-btn${uiMem.leftL1PresenceFilter === 'away' ? ' is-active' : ''}" data-l1-presence="away">远游 ${awayCharCount}</button>
          ${lingxiFilterBtnHtml}
        </div>`
      : '';
    const leftEmptyHtml = l1CharRowsHtml.length === 0
      ? '<div class="nyp-empty-pane">当前暂无在场或名录人物，待剧情推进后自动收纳入卷</div>'
      : `${presenceFilterBarHtml}${l1CharRowsHtml.join('\n')}<div class="nyp-empty-pane nyp-l1-filter-empty" style="display:none;">当前筛选条件下暂无匹配人物</div>`;

    const compactMeta = formatCompactHudMeta(
      safeVal(world.当前地点) || '玄天界',
      safeVal(world.当前时间) || '',
      crisis,
      isMobile
    );
    const isCrisisAlert = Boolean(crisis && crisis !== '无' && crisis !== '平稳' && crisis !== '安全');
    const metaTitlePlain = compactMeta.metaTitlePlain;
    const metaSegmentsHtml = `<span class="nyp-meta-loc" title="${escapeHtml(compactMeta.fullLoc)}">${escapeHtml(compactMeta.displayLoc)}</span>${
      compactMeta.hasRealTime
        ? `<span class="nyp-meta-sep">·</span><span class="nyp-meta-time" title="${escapeHtml(compactMeta.fullTime)}">${escapeHtml(compactMeta.displayTime)}</span>`
        : ''
    }<span class="nyp-meta-sep">·</span><span class="nyp-meta-crisis${isCrisisAlert ? ' is-alert' : ''}" title="危机：${escapeHtml(compactMeta.fullCrisis)}">危机：${escapeHtml(compactMeta.displayCrisis)}</span>`;
    const floorTag = String(floorLabel || '最新楼层');
    const compactMobileFloor = (floorTag.match(/#\d+/)?.[0] || floorTag).trim();
    const liveExtraStatus = hostAdapter.getExtraApiStatus?.() || apiPopoverStatus;
    const extraApiEnabled = Boolean(settings?.extraApi?.enabled);
    const extraApiRunning = liveExtraStatus?.state === 'running';
    const outModeState = buildOutputModeBtnState(settings, liveExtraStatus, isMobile);
    const outputModeBtnHtml = `<button type="button" class="nyp-hud-btn nyp-output-mode-btn${outModeState.active ? ' is-api-active' : ''}${outModeState.running ? ' is-api-running' : ''}" data-hud-act="toggle-output-mode" data-output-mode="${outModeState.mode}" data-no-drag="1" aria-pressed="${outModeState.active ? 'true' : 'false'}" title="${escapeHtml(outModeState.title)}">${escapeHtml(outModeState.label)}</button>`;
    const apiHubBtnHtml = `<button type="button" class="nyp-hud-btn nyp-api-hub-btn${extraApiEnabled ? ' is-api-active' : ''}${extraApiRunning ? ' is-api-running' : ''}" data-hud-act="toggle-api" data-no-drag="1" aria-label="枢机" title="独立模型解析 API 枢机配置"><span class="nyp-mob-only-ico">⚙ </span>枢机</button>`;

    const topBarHtml = isMobile
      ? `<div class="nyp-hud-bar is-mobile-bar" data-role="hud-drag-bar">
          <div class="nyp-hud-row1">
            <div class="nyp-hud-title" title="浮生命晷"><span class="nyp-hud-title-brand" aria-label="浮生命晷">◈ 浮生命晷</span></div>
            <div class="nyp-hud-ops">
              ${outputModeBtnHtml}
              ${apiHubBtnHtml}
              <button type="button" class="nyp-hud-btn" data-hud-act="minimize" data-no-drag="1" title="收起为浮生命晷悬浮球">收起 ✕</button>
            </div>
          </div>
          <div class="nyp-hud-row2" title="${escapeHtml(`${compactMobileFloor} · ${metaTitlePlain}`)}"><span class="nyp-hud-floor-tag is-row2-floor" data-no-drag="1" title="已自动锁定最新有效楼层状态">${escapeHtml(compactMobileFloor)}</span><span class="nyp-meta-sep">·</span>${metaSegmentsHtml}</div>
        </div>`
      : `<div class="nyp-hud-bar is-desktop-bar" data-role="hud-drag-bar">
          <div class="nyp-hud-title"><span class="nyp-hud-title-brand" aria-label="浮生命晷">◈ 浮生命晷</span><span class="nyp-hud-meta" title="${escapeHtml(metaTitlePlain)}">${metaSegmentsHtml}</span></div>
          <div class="nyp-hud-ops">
            <span class="nyp-hud-floor-tag" data-no-drag="1" title="已自动锁定最新有效楼层状态">${escapeHtml(floorTag)}</span>
            ${outputModeBtnHtml}
            ${apiHubBtnHtml}
            <button type="button" class="nyp-hud-btn" data-hud-act="minimize" data-no-drag="1" title="收起为悬浮球">收起</button>
          </div>
        </div>`;

    const activeUserWidget = unlockedUserWidgets.find((w) => w.id === uiMem.activeUserL2Tab) || null;
    const shouldFoldUserQiyunInit = Boolean(activeUserWidget && activeUserWidget.foldUserHeaderBlocks);
    const userL2TabsHtml =
      unlockedUserWidgets.length > 0
        ? `<div class="nyp-user-l2-tabs" role="tablist" aria-label="主角二级扩展页签">
            <button type="button" class="nyp-user-l2-tab${!activeUserWidget ? ' is-active' : ''}" data-user-l2-tab="qiyun" data-fold-header="0" role="tab" aria-selected="${!activeUserWidget ? 'true' : 'false'}"><span class="nyp-l2-tab-ico">✦</span><span>气运录</span></button>
            ${unlockedUserWidgets
              .map((w) => {
                const isAct = activeUserWidget?.id === w.id;
                const isPinnedRight = w.id === 'tianming-zaohua-tai';
                let badgeVal = null;
                if (typeof w.getBadge === 'function') {
                  try {
                    badgeVal = w.getBadge(
                      createL2WidgetBridge(w, { ...widgetHostDeps, side: 'user', targetCharName: '' }),
                      { side: 'user', charName: '', targetCharName: '' }
                    );
                  } catch { warnOnce('组件角标读取失败，本次隐藏角标'); }
                }
                const badgeHtml = renderWidgetBadgeHtml(badgeVal);
                const usePrismIco = w.id === 'xiuzhen-chat-group' || String(w.icon || '').trim() === '💬';
                const tabIcoHtml = usePrismIco
                  ? `<span class="nyp-l2-tab-ico is-prism-ico" aria-hidden="true"></span>`
                  : `<span class="nyp-l2-tab-ico" aria-hidden="true">${escapeHtml(w.icon || '◈')}</span>`;
                return `<button type="button" class="nyp-user-l2-tab${isAct ? ' is-active' : ''}${isPinnedRight ? ' is-pinned-right' : ''}" data-user-l2-tab="${escapeHtml(w.id)}" data-fold-header="${w.foldUserHeaderBlocks ? '1' : '0'}" role="tab" aria-selected="${isAct ? 'true' : 'false'}">${tabIcoHtml}<span>${escapeHtml(w.title)}</span>${badgeHtml}</button>`;
              })
              .join('')}
          </div>`
        : '';
    const userWidgetSlotsHtml =
      unlockedUserWidgets.length > 0
        ? `<div class="nyp-user-l2-widget-stage${activeUserWidget ? ' has-active-widget' : ''}">
            ${unlockedUserWidgets
              .map(
                (w) =>
                  `<div class="nyp-user-l2-widget-slot${activeUserWidget?.id === w.id ? ' is-active' : ''}" data-user-widget-slot="${escapeHtml(w.id)}"></div>`
              )
              .join('')}
          </div>`
        : '';

    const shadowCss = buildNypShadowCss(themeKey, { isLatestFloor });
    // Preserve live API/Prompt popover DOM & unsaved form drafts across HUD refreshes
    const preservedApiPopoverMask =
      isApiPopoverOpen && apiPopoverMaskEl ? apiPopoverMaskEl : null;
    if (preservedApiPopoverMask) {
      preservedApiPopoverMask.remove();
    } else if (isApiPopoverOpen) {
      closeApiPopover();
    }

    shadowRoot.innerHTML = `<style>${shadowCss}</style>
      <div class="nyp-hud-shell">
        ${topBarHtml}
        <div class="nyp-hud-scroll${isMobile ? ' is-mobile-mode' : ' is-desktop-mode'}">
          <div class="nyp-wrap is-hud-mode ${isMobile ? 'is-mobile-mode' : 'is-desktop-mode'}" data-nyp-hud-sig="${escapeHtml(nextSig)}">
            <div class="nyp-body">
              <div class="nyp-stage" data-device-mode="${mode}">
                ${hudBleedHtml}
                <div class="nyp-pane nyp-pane-left" data-active-char="${escapeHtml(uiMem.activeCharKey)}">
                  <div class="nyp-layer-l1 is-left-l1 is-active">
                    <div class="nyp-vrail nyp-vrail-left" aria-label="角色列表滚动控制">
                      <button type="button" class="nyp-vrail-btn" data-rail-dir="up" title="向上滚动">▲</button>
                      <div class="nyp-vrail-track"><div class="nyp-vrail-thumb"></div></div>
                      <button type="button" class="nyp-vrail-btn" data-rail-dir="down" title="向下滚动">▼</button>
                    </div>
                    <div class="nyp-left-l1-wrap" data-visible-chars="${initialVisibleCharsAttr}">${leftEmptyHtml}</div>
                  </div>
                  <div class="nyp-layer-l2 is-left-l2" data-nyp-hydrated="0">
                    <template class="nyp-l2-tpl" data-nyp-tpl="left">
                      <div class="nyp-left-l2-head-stack">${l2CharHeadsHtml.join('\n')}</div>
                      <div class="nyp-left-l2-lower">
                        <div class="nyp-char-rail-wrap">
                          <div class="nyp-char-rail">${railItemsHtml.join('\n')}</div>
                          <div class="nyp-scroll-fade-bot" aria-hidden="true"></div>
                        </div>
                        <div class="nyp-left-l2-main">${l2CharViewsHtml.join('\n')}</div>
                      </div>
                    </template>
                  </div>
                </div>

                <div class="nyp-split-divider" aria-hidden="true"></div>
                <div class="nyp-drawer-backdrop" aria-hidden="true"></div>

                <div class="nyp-pane nyp-pane-right">
                  <div class="nyp-layer-l1 is-right-l1 is-active">
                    <div class="nyp-user-l1" role="button" tabindex="0" title="点击展开自身气运法则详单">
                      <div class="nyp-user-l1-art-wrap">
                        <img class="nyp-user-l1-img" src="${escapeHtml(userPortrait.url)}" data-fallback-src="${escapeHtml(userPortrait.fallbackUrl)}" data-char-name="${escapeHtml(heroName)}" data-is-user="1" alt="${escapeHtml(heroName)}" decoding="async" referrerpolicy="no-referrer">
                      </div>
                      <div class="nyp-user-l1-fade" aria-hidden="true"></div>
                      <div class="nyp-user-l1-badge-top"><span><span class="nyp-mob-only-ico">✦ </span>生效气运 ${activeQiyun.length} 项</span><span class="nyp-fortune-chev" aria-hidden="true">✦</span></div>
                      <div class="nyp-user-l1-summary">
                        <div class="nyp-user-sum-head">
                          <div class="nyp-user-sum-id">
                            <span class="nyp-user-sum-seal" aria-hidden="true">${escapeHtml(extractSealChar(heroName, '道'))}</span>
                            <div class="nyp-user-sum-titles">
                              <span class="nyp-user-sum-title">${escapeHtml(heroName)}</span>
                              <span class="nyp-user-sum-sub">${escapeHtml(heroRealmShort)}${!isMobile && safeVal(hero.身份) ? ` · ${escapeHtml(safeVal(hero.身份))}` : ''}</span>
                            </div>
                          </div>
                          <span class="nyp-user-sum-dc">${dcChunksHtml}</span>
                        </div>
                        ${(() => {
                          const rawSpiritLine =
                            spiritLines.length > 0
                              ? String(spiritLines[spiritLines.length - 1] || '').trim()
                              : String(lingxiHudMeta?.moodLine || '').trim();
                          if (rawSpiritLine) {
                            const strippedSpiritLine =
                              rawSpiritLine.replace(/^(?:[【\[（(]?\s*灵汐\s*[】\]）)]?\s*[:：—\-]\s*)+/, '').trim() ||
                              rawSpiritLine;
                            return `<div class="nyp-user-sum-quote is-spirit-line"><span class="nyp-user-quote-speaker">灵汐</span><span class="nyp-user-quote-text">${escapeHtml(strippedSpiritLine)}</span></div>`;
                          }
                          const fallbackHeroStatus = !isGenericStatusPlaceholder(safeVal(hero.状态))
                            ? String(safeVal(hero.状态) || '').trim()
                            : '';
                          return fallbackHeroStatus
                            ? `<div class="nyp-user-sum-quote">${escapeHtml(fallbackHeroStatus)}</div>`
                            : '';
                        })()}
                        <div class="nyp-user-sum-lower">
                          <div class="nyp-user-sum-metrics">
                            ${summaryMetrics.map((m) => `<span class="nyp-metric-item">${escapeHtml(m)}</span>`).join('')}
                          </div>
                          <span class="nyp-user-l1-cta" aria-hidden="true">详情</span>
                        </div>
                      </div>
                    </div>
                  </div>
                  <div class="nyp-layer-l2 is-right-l2" data-nyp-hydrated="0">
                    <template class="nyp-l2-tpl" data-nyp-tpl="right">
                      <div class="nyp-user-l2-head">
                        ${userHeadArt}
                        <div class="nyp-user-ring-box">
                          ${userRingsSvg}
                          <button type="button" class="nyp-circle-avatar-btn nyp-avatar-btn" data-char-name="${escapeHtml(heroName)}" data-is-user="1" data-portrait-url="${escapeHtml(userPortrait.url)}" data-fallback-url="${escapeHtml(userPortrait.fallbackUrl)}" data-portrait-source="${escapeHtml(userPortrait.sourceLabel || '')}" data-char-title="${escapeHtml(heroName)}" data-char-sub="${escapeHtml(heroRealm)} · 生效气运 ${activeQiyun.length} 项" data-char-lore="灵根：${escapeHtml(safeVal(hero.灵根) || '未知')} · 宗门：${escapeHtml(safeVal(hero.宗门) || '散修')}" title="点击放大查看与管理主角立绘">
                            <img class="nyp-circle-avatar-img" src="${escapeHtml(userPortrait.url)}" data-fallback-src="${escapeHtml(userPortrait.fallbackUrl)}" data-char-name="${escapeHtml(heroName)}" data-is-user="1" alt="${escapeHtml(heroName)}" decoding="async" referrerpolicy="no-referrer">
                            <span class="nyp-avatar-zoom">⤢</span>
                          </button>
                        </div>
                        <div class="nyp-user-l2-meta">
                          <div class="nyp-user-l2-row1"><span class="nyp-name">${escapeHtml(heroName)}</span></div>
                          <div class="nyp-user-l2-row2">${heroHeadRow2Parts.join('')}</div>
                        </div>
                        <button type="button" class="nyp-l2-back-btn" data-nyp-right-back title="返回道躯全像">返回 →</button>
                      </div>
                      ${userL2TabsHtml}
                      <div class="nyp-user-l2-body-wrap">
                        <div class="nyp-user-l2-scroll">
                          <div class="nyp-user-l2-qiyun-wrap${shouldFoldUserQiyunInit ? ' is-folded' : ''}">
                            ${astrolabeHtml}
                            ${daoBodyHtml
                              ? `<div class="nyp-daobody-fate-grid has-daobody${uiMem.daoBodyOpen ? ' is-expanded' : ''}">${daoBodyHtml}</div>`
                              : ''}
                            ${sysCabinHtml}
                            ${qyFilterBarHtml}
                            <div class="nyp-qy-list">${qCardsHtml}</div>
                            ${restrictedHtml}
                            ${jadeSlipHtml}
                          </div>
                          ${userWidgetSlotsHtml}
                        </div>
                        <div class="nyp-vrail nyp-vrail-right" aria-label="气运法则滚动控制">
                          <button type="button" class="nyp-vrail-btn" data-rail-dir="up" title="向上滚动">▲</button>
                          <div class="nyp-vrail-track"><div class="nyp-vrail-thumb"></div></div>
                          <button type="button" class="nyp-vrail-btn" data-rail-dir="down" title="向下滚动">▼</button>
                        </div>
                      </div>
                    </template>
                  </div>
                </div>
                <div class="nyp-stage-bottom-cloud" aria-hidden="true"></div>
              </div>
            </div>
          </div>
        </div>
      </div>`;

    const wrapEl = shadowRoot.querySelector('.nyp-wrap');
    bindDualPaneInteractions(shadowRoot, {
      onL2Hydrated: (side) => {
        if (side === 'right' && uiMem.activeUserL2Tab && uiMem.activeUserL2Tab !== 'qiyun') {
          mountOrUpdateUserWidget(uiMem.activeUserL2Tab);
        } else if (side === 'left') {
          mountOrUpdateActiveCharWidget();
        }
      },
      onUserL2TabChange: (tabId) => {
        uiMem.activeUserL2Tab = tabId || 'qiyun';
        if (uiMem.activeUserL2Tab !== 'qiyun') {
          mountOrUpdateUserWidget(uiMem.activeUserL2Tab);
        }
      },
      onCharActiveChange: (charName, charKey, meta = {}) => {
        uiMem.activeCharKey = charKey;
        if (charName) uiMem.activeCharName = charName;
        if (charName && meta?.visionId) {
          uiMem.activeVisionByChar[charName] = meta.visionId;
        }
        mountOrUpdateActiveCharWidget(charName, meta?.visionId || '', {
          reason: 'active',
          charActivated: meta?.charActivated !== false,
        });
      },
      onVisionTabChange: (charName, domainId) => {
        uiMem.activeVisionByChar[charName] = domainId;
        mountOrUpdateActiveCharWidget(charName, domainId, { reason: 'active' });
      },
      onQyFilterChange: (filterMode) => {
        uiMem.qyFilter = filterMode;
      },
      onQyToggle: (qyKey, isOpen) => {
        if (isOpen) uiMem.openQyKeys.add(qyKey);
        else uiMem.openQyKeys.delete(qyKey);
      },
      onDaoBodyToggle: (isOpen) => {
        uiMem.daoBodyOpen = isOpen;
      },
      onSysCabinToggle: (isOpen) => {
        uiMem.sysCabinOpen = isOpen;
      },
      onSubfoldToggle: (kind, isOpen) => {
        if (kind === 'restricted') uiMem.restrictedFoldOpen = isOpen;
        else if (kind === 'jade-spirit') uiMem.jadeSpiritFoldOpen = isOpen;
      },
      onCollapseAllRight: () => {
        uiMem.openQyKeys.clear();
        uiMem.daoBodyOpen = false;
        uiMem.sysCabinOpen = false;
        uiMem.restrictedFoldOpen = false;
        uiMem.jadeSpiritFoldOpen = false;
      },
      onExpandAllRight: (payload) => {
        uiMem.openQyKeys.clear();
        for (const k of payload?.qyKeys || []) {
          if (k) uiMem.openQyKeys.add(k);
        }
        if (payload?.daoBodyOpen) uiMem.daoBodyOpen = true;
        if (payload?.sysCabinOpen) uiMem.sysCabinOpen = true;
      },
      onSysFortuneSelect: (fortuneName) => {
        uiMem.activeSysFortune = fortuneName;
        hostAdapter.onUpdateSettings?.({ focusedSystemFortune: fortuneName });
      },
      onPresenceFilterChange: (nextMode) => {
        uiMem.leftL1PresenceFilter = nextMode || 'all';
      },
      onPaneOpenChange: (side, isOpen) => {
        if (side === 'left') {
          uiMem.leftL2Open = isOpen;
          if (!isOpen) uiMem.leftL2ScrollTop = 0;
        }
        if (side === 'right') {
          uiMem.rightL2Open = isOpen;
          if (!isOpen) uiMem.rightL2ScrollTop = 0;
        }
      },
      onAvatarZoom: (payload) => openLightbox(payload),
      onPortraitError: ({ failedUrl, charName, isUser, lingxiForm }) =>
        pm.evictDeadLocalBlobAndHeal(
          failedUrl,
          {
            name: charName || heroName,
            isUser,
            gender: isUser ? heroGender : undefined,
            lingxiForm: lingxiForm || undefined,
          },
          { heroName, heroGender }
        ),
    });

    // Gently trigger a background local rescan (throttled 15s) if any live character still has fallback portrait
    if (!embedded && pm && chars.length > 0) {
      const now = Date.now();
      const hasMissingArt = chars.some(
        (c) => pm.resolvePortraitForTarget({ name: c.name }, { heroName }).sourceType === 'fallback'
      );
      if (hasMissingArt && now - lastMissingPortraitRescanAt > 15_000) {
        lastMissingPortraitRescanAt = now;
        const allowRemote = (pm.getLastScanReport?.()?.officialCatalogCount || 0) === 0;
        void pm.rescanAllPortraitSources(allowRemote);
      }
    }

    // Topbar actions (Minimize / One-Click Output Mode Toggle / In-HUD Extra API Config Popover)
    shadowRoot.querySelectorAll('[data-hud-act]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const act = btn.getAttribute('data-hud-act');
        if (act === 'minimize') {
          closeFloatingDrawer(true);
        } else if (act === 'toggle-output-mode') {
          const curMode =
            typeof hostAdapter.getOutputMode === 'function'
              ? hostAdapter.getOutputMode()
              : Boolean(hostAdapter.getSnapshot()?.settings?.extraApi?.enabled)
                ? 'extra-api'
                : 'main-chat';
          const nextMode = curMode === 'extra-api' ? 'main-chat' : 'extra-api';
          let res = null;
          if (typeof hostAdapter.setOutputMode === 'function') {
            res = hostAdapter.setOutputMode(nextMode);
          } else {
            const curApiCfg = normalizeExtraApiConfig(hostAdapter.getSnapshot()?.settings?.extraApi);
            if (nextMode === 'extra-api') {
              const check = validateExtraApiCredentials(curApiCfg);
              if (!check.ready) {
                hostAdapter.notifyHost?.('warning', check.reason);
                res = { ok: false, switched: false, openConfigHub: true, reason: check.reason };
              } else {
                hostAdapter.onUpdateSettings?.({
                  extraApi: normalizeExtraApiConfig({ ...curApiCfg, enabled: true, autoParseOnMissing: true }),
                });
                res = { ok: true, switched: true, mode: 'extra-api', openConfigHub: false };
              }
            } else {
              hostAdapter.onUpdateSettings?.({
                extraApi: normalizeExtraApiConfig({ ...curApiCfg, enabled: false }),
              });
              res = { ok: true, switched: true, mode: 'main-chat', openConfigHub: false };
            }
          }
          syncApiHeaderBtnVisual();
          if (res?.openConfigHub) {
            openApiPopover('api', {
              statusMessage: res.reason || res.message || '请先补全外部 API 通道必填配置',
              isError: true,
            });
          }
        } else if (act === 'toggle-api') {
          if (isApiPopoverOpen) closeApiPopover();
          else openApiPopover();
        }
      });
    });

    // Fate Progression Workbench triggers inside Right-Pane User L2 Qiyun strip (delegated for lazy-hydrated template)
    if (wrapEl) {
      wrapEl.addEventListener('click', (ev) => {
        const fateBtn = ev.target?.closest?.('[data-fate-open]');
        if (!fateBtn) return;
        ev.stopPropagation();
        const targetTab = fateBtn.getAttribute('data-fate-open') || 'draw';
        openFateProgressionModal(targetTab);
      });
    }

    if (preservedApiPopoverMask) {
      const nextScrollHost = shadowRoot.querySelector('.nyp-hud-scroll');
      if (nextScrollHost) {
        nextScrollHost.appendChild(preservedApiPopoverMask);
        apiPopoverMaskEl = preservedApiPopoverMask;
        isApiPopoverOpen = true;
        syncApiHeaderBtnVisual();
      } else {
        closeApiPopover();
      }
    }

    // Desktop Floating Drawer Topbar Pointer Drag (works identically in ST & AIS Sandbox!)
    const dragBar = shadowRoot.querySelector('[data-role="hud-drag-bar"]');
    if (dragBar && floatingDrawerEl && !isMobile) {
      dragBar.addEventListener('pointerdown', (ev) => {
        if (ev.button && ev.button !== 0) return;
        if (ev.target.closest?.('[data-no-drag="1"], button, a, input, select')) return;
        if (getDeviceMode() === 'mobile') return;
        ev.preventDefault();
        const latestSettings = hostAdapter.getSnapshot()?.settings || {};
        const { hudW, maxH } = getDrawerTargetMetrics('desktop', latestSettings);
        // Sample live rendered coordinates relative to container to eliminate any first-frame drag jump
        const drawerRect = floatingDrawerEl.getBoundingClientRect();
        const containerRect = embedded && mountTarget ? mountTarget.getBoundingClientRect() : { left: 0, top: 0 };
        const hasLiveRect = drawerRect && drawerRect.width > 40 && drawerRect.height > 40;
        const startPos = hasLiveRect
          ? {
              left: Math.round(drawerRect.left - containerRect.left),
              top: Math.round(drawerRect.top - containerRect.top),
            }
          : getSafeDrawerCoords('desktop', hudW, maxH, latestSettings);
        const startX = ev.clientX;
        const startY = ev.clientY;
        let curLeft = startPos.left;
        let curTop = startPos.top;
        let dragRaf = null;
        let moved = false;

        floatingDrawerEl.classList.add('is-dragging');
        dragBar.classList.add('is-dragging');
        capturePointer(dragBar, ev.pointerId);

        const flushDrawer = () => {
          dragRaf = null;
          if (floatingDrawerEl) {
            floatingDrawerEl.style.left = `${curLeft}px`;
            floatingDrawerEl.style.top = `${curTop}px`;
          }
        };

        const onMove = (me) => {
          const dx = me.clientX - startX;
          const dy = me.clientY - startY;
          if (!moved && Math.hypot(dx, dy) > 4) moved = true;
          if (!moved) return;
          const clamped = clampCoords(startPos.left + dx, startPos.top + dy, hudW, maxH, 10);
          curLeft = clamped.left;
          curTop = clamped.top;
          if (!dragRaf) dragRaf = win.requestAnimationFrame?.(flushDrawer) || (flushDrawer(), null);
        };

        const onEnd = () => {
          if (dragRaf) {
            win.cancelAnimationFrame?.(dragRaf);
            dragRaf = null;
          }
          floatingDrawerEl.classList.remove('is-dragging');
          dragBar.classList.remove('is-dragging');
          win.removeEventListener('pointermove', onMove);
          win.removeEventListener('pointerup', onEnd);
          win.removeEventListener('pointercancel', onEnd);
          releasePointer(dragBar, ev.pointerId);
          if (moved) {
            persistHudCoordPatch({ desktopDrawerPos: { left: curLeft, top: curTop } });
            syncDrawerOriginToOrb('desktop', { left: curLeft, top: curTop }, hudW, maxH, hostAdapter.getSnapshot()?.settings || {});
          }
        };

        win.addEventListener('pointermove', onMove);
        win.addEventListener('pointerup', onEnd);
        win.addEventListener('pointercancel', onEnd);
      });
    }

    // Restore L2 panes & scroll positions cleanly (Constraint #3) without re-triggering open zoom flash
    restoreL2AndScrollState(wrapEl, mode);
    applyDrawerOpenVisuals(isDrawerOpen, settings || {}, false);

    // Re-attach preserved Fate Progression modal cleanly & sync desktop/mobile mode class
    if (preservedFateModals.length > 0) {
      const nextScrollHost = shadowRoot?.querySelector?.('.nyp-hud-scroll');
      if (nextScrollHost) {
        for (const item of preservedFateModals) {
          if (!item?.maskEl) continue;
          item.maskEl.classList.toggle('is-mobile-mode', isMobile);
          item.maskEl.classList.toggle('is-desktop-mode', !isMobile);
          nextScrollHost.appendChild(item.maskEl);
          if (item._savedScroll) {
            const mBody = item.maskEl.querySelector?.('.nyp-widget-submodal-body');
            if (mBody) {
              const tList = mBody.querySelector('.nyp-fate-col-target .nyp-fate-list');
              const fList = mBody.querySelector('.nyp-fate-col-fodder .nyp-fate-list');
              if (tList && item._savedScroll.targetTop > 0) tList.scrollTop = item._savedScroll.targetTop;
              if (fList && item._savedScroll.fodderTop > 0) fList.scrollTop = item._savedScroll.fodderTop;
              if (item._savedScroll.bodyTop > 0) mBody.scrollTop = item._savedScroll.bodyTop;
            }
            delete item._savedScroll;
          }
          subModalStack.push(item);
        }
        ensureSubModalEscListener();
      }
    }
  }

  // rAF-throttled viewport / visualViewport resize handler (never rebuilds ShadowRoot unless deviceMode flips!)
  const handleHudViewportResize = () => {
    if (destroyed || resizeRafId) return;
    resizeRafId = win.requestAnimationFrame?.(() => {
      resizeRafId = null;
      if (destroyed) return;
      const nextMode = getDeviceMode();
      const snap = hostAdapter.getSnapshot();
      if (lastDeviceMode !== null && nextMode !== lastDeviceMode) {
        void refresh(true);
      } else {
        applyLayoutGeometry(nextMode, snap.settings || {}, false);
        shadowRoot?.querySelector?.('.nyp-wrap')?.__nypSyncRails?.();
      }
    });
  };

  let mountResizeObserver = null;
  if (embedded && mountTarget && typeof ResizeObserver !== 'undefined') {
    mountResizeObserver = new ResizeObserver(handleHudViewportResize);
    mountResizeObserver.observe(mountTarget);
  } else if (typeof win?.addEventListener === 'function') {
    win.addEventListener('resize', handleHudViewportResize, { passive: true });
    win.visualViewport?.addEventListener?.('resize', handleHudViewportResize, { passive: true });
    win.visualViewport?.addEventListener?.('scroll', handleHudViewportResize, { passive: true });
  }

  const offLazyHydrated = hostAdapter.onLazyWidgetHydrated?.(() => {
    if (!destroyed) void refresh(true);
  });

  return {
    refresh,
    handlePortraitUpdate,
    handleExtraApiStatusChange,
    refreshMountedL2Widget: (widgetId) => refreshMountedL2WidgetsOnStateChange(widgetId),
    refreshMountedL2WidgetPassive: (widgetId) => {
      if (mountedUserWidgets.has(widgetId)) {
        mountOrUpdateUserWidget(widgetId, { reason: 'passive' });
      }
      for (const [k] of mountedCharWidgets.entries()) {
        if (k.endsWith(`::${widgetId}`)) {
          mountOrUpdateActiveCharWidget('', '', { reason: 'passive' });
          break;
        }
      }
    },
    refreshAllMountedL2Widgets: (opts) => refreshAllMountedL2WidgetsPassive(opts),
    syncTopbarControls: syncApiHeaderBtnVisual,
    openApiPopover,
    closeApiPopover,
    openFateModal: (tab = 'draw') => openFateProgressionModal(tab),
    openSubModal,
    closeSubModal,
    getSubModalCount: () => subModalStack.length,
    setForcedDeviceMode: (nextMode) => {
      forcedDeviceMode = nextMode || null;
      const isMob = getDeviceMode() === 'mobile';
      for (const item of subModalStack) {
        item?.maskEl?.classList?.toggle('is-mobile-mode', isMob);
        item?.maskEl?.classList?.toggle('is-desktop-mode', !isMob);
      }
      void refresh(true, { bypassFocusGuard: true, preserveFateModal: true });
    },
    openDrawer: () => openFloatingDrawer(true),
    closeDrawer: () => closeFloatingDrawer(true),
    setMinimized: (minimized) => {
      if (minimized) closeFloatingDrawer(true);
      else openFloatingDrawer(true);
    },
    toggleMinimized: () => {
      if (isDrawerOpen) closeFloatingDrawer(true);
      else openFloatingDrawer(true);
    },
    openCharDetail: (charName) => {
      if (!isDrawerOpen) openFloatingDrawer(true);
      const wrap = shadowRoot?.querySelector?.('.nyp-wrap');
      const rows = wrap?.querySelectorAll?.('.nyp-char-row[data-char-name]');
      if (!rows || rows.length === 0) return;
      for (const r of rows) {
        if (!charName || r.getAttribute('data-char-name') === charName) {
          r.click();
          break;
        }
      }
    },
    openUserSystemPivot: (fortuneName) => {
      if (!isDrawerOpen) openFloatingDrawer(true);
      const wrap = shadowRoot?.querySelector?.('.nyp-wrap');
      const userCard = wrap?.querySelector?.('.nyp-user-l1');
      if (userCard && !wrap?.querySelector?.('.nyp-pane-right')?.classList.contains('is-right-open')) {
        userCard.click();
      }
      if (fortuneName && wrap) {
        const tabs = wrap.querySelectorAll('.nyp-sys-tab[data-sys-fortune]');
        for (const tab of tabs) {
          if (tab.getAttribute('data-sys-fortune') === fortuneName) {
            tab.click();
            break;
          }
        }
      }
    },
    resetPositions: () => {
      persistHudCoordPatch({
        desktopOrbPos: null,
        desktopDrawerPos: null,
        mobileOrbDock: { side: 'right', yRatio: 0.72 },
      });
      const mode = getDeviceMode();
      applyLayoutGeometry(mode, hostAdapter.getSnapshot()?.settings || {}, true);
    },
    getShadowRoot: () => shadowRoot,
    getStateForDebug: () => ({
      isDrawerOpen,
      isApiPopoverOpen,
      subModalDepth: subModalStack.length,
      deferredPassiveHudRefresh,
      deviceMode: getDeviceMode(),
      uiMem: { ...uiMem, openQyKeys: Array.from(uiMem.openQyKeys) },
    }),
    destroy: () => {
      destroyed = true;
      cancelDrawerOpenPrep();
      if (focusOutFlushTimer) {
        clearTimeout(focusOutFlushTimer);
        focusOutFlushTimer = null;
      }
      if (resizeRafId) win.cancelAnimationFrame?.(resizeRafId);
      closeSubModal({ all: true });
      closeApiPopover();
      closeLightbox();
      unmountAllL2Widgets();
      if (shadowRootGuardCleanup) {
        runCleanup('浮层事件解绑失败', shadowRootGuardCleanup);
        shadowRootGuardCleanup = null;
      }
      shadowRoot?.querySelector?.('.nyp-wrap')?.__nypDestroy?.();
      if (mountResizeObserver) {
        runCleanup('尺寸监听解绑失败', () => mountResizeObserver.disconnect());
        mountResizeObserver = null;
      } else if (typeof win?.removeEventListener === 'function') {
        win.removeEventListener('resize', handleHudViewportResize);
        win.visualViewport?.removeEventListener?.('resize', handleHudViewportResize);
        win.visualViewport?.removeEventListener?.('scroll', handleHudViewportResize);
      }
      if (offLazyHydrated) {
        try {
          offLazyHydrated();
        } catch (err) {
          console.warn('[hudRenderer] offLazyHydrated cleanup warning:', err);
        }
      }
      fallbackPortraitMgr?.destroy?.();
      fallbackPortraitMgr = null;
      if (floatingOrbEl) floatingOrbEl.remove();
      if (floatingDrawerEl) floatingDrawerEl.remove();
      if (floatingBackdropEl) floatingBackdropEl.remove();
      if (!embedded && hostStyleEl) hostStyleEl.remove();
    },
  };
}
