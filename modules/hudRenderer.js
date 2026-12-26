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
  validateExtraApiCredentials,
} from '../core/extraApiEngine.js';
import { bindHudLayout, capturePointer, clearInactiveHud, disposeWidget, getUnlockedL2Widgets, hudRevision, modernDcMetric, prepareHudSnapshot, releasePointer, renderDcSummary, runCleanup, spiritLinesForHud, warnOnce } from './hudLayout.js';
import { computeMobileHudDrawerWidth, extractHudTargetIdentity, measureHudViewportBounds } from './hudViewportHelper.js';
import { SANDBOX_HUD_STORAGE_KEY } from '../core/legacyMigration.js';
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
import { openFateWorkbenchModal } from './fateWorkbenchModal.js';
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
import * as nypStylesMod from './nypStyles.js';
import { createPortraitManager } from './portraitManager.js';
import { renderUserSystemPivotCabin } from './userSystemWidgets.js';
import {
  collectL2VirtualCharacters,
  createHeadlessL2WidgetBridge,
  createL2WidgetBridge,
  detectWidgetActiveInput,
  ensureWidgetCssInShadowRoot,
  extractExternalWidgetIdFromVisionTab,
  getL2RegistryVersion,
  getL2Widget,
  getL2WidgetDebugForceUnlock,
  getPendingActionBuffersSignature,
  getWidgetPendingBuffer,
  isL2WidgetUnlocked,
  isWidgetFormControlElement,
  listL2Widgets,
  normalizeExternalVisionTabId,
  resolveSupersededFortuneSets,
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
  } catch (err) {
    warnOnce(`沙箱布局偏好写入跳过：${err?.message || 'storage unavailable'}`);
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
  let lastHostThemeKey = '';
  let lastOrbHtmlKey = '';
  let lastSyncedOutputMode = '';
  let lastDrawerOpenedAt = 0;
  let justDraggedUntil = 0;
  let resizeRafId = null;
  let lastValidBounds = null;
  let deferredBoundsRafId = null;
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

  function getPortraitManagerSafe(snapshotPortraits, userDefaultPortraits = null) {
    const adapterPm = hostAdapter.getPortraitManager?.();
    if (adapterPm) return adapterPm;
    const customDefaults = userDefaultPortraits || hostAdapter.getUserDefaultPortraits?.() || null;
    if (!fallbackPortraitMgr) {
      fallbackPortraitMgr = createPortraitManager({
        win,
        doc,
        autoSniff: !embedded,
        disableRemoteFetch: embedded,
        seedPortraits: snapshotPortraits || {},
        userDefaultPortraits: customDefaults || undefined,
      });
      void fallbackPortraitMgr.init();
    } else if (customDefaults) {
      fallbackPortraitMgr.setUserDefaultPortraits?.(customDefaults);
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
    const bounds = measureHudViewportBounds({
      embedded,
      mountTarget,
      win,
      doc,
      lastBounds: lastValidBounds,
      forcedDeviceMode,
    });
    if (bounds.ready) {
      lastValidBounds = bounds;
    } else if (!destroyed && !deferredBoundsRafId && typeof win?.requestAnimationFrame === 'function') {
      deferredBoundsRafId = win.requestAnimationFrame(() => {
        deferredBoundsRafId = null;
        if (!destroyed) handleHudViewportResize();
      });
    }
    return bounds;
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
      ? computeMobileHudDrawerWidth(vw)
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
    const { vh, vvLeft = 0, vvTop = 0 } = getBoundsMetrics();

    if (forceCleanOpposite || lastDeviceMode !== mode) {
      clearOppositeModeInlineStyles(floatingDrawerEl, floatingOrbEl, mode);
    }

    const isMob = mode === 'mobile';
    floatingOrbEl.style.boxSizing = 'border-box';
    floatingDrawerEl.style.boxSizing = 'border-box';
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

    const offsetX = !embedded ? vvLeft : 0;
    const offsetY = isMob && !embedded ? vvTop : 0;
    const orbPos = getSafeOrbCoords(mode, settings);
    floatingOrbEl.style.transform = `translate3d(${orbPos.left + offsetX}px, ${orbPos.top + offsetY}px, 0)`;

    const { hudW, maxH } = getDrawerTargetMetrics(mode, settings);
    const dPos = getSafeDrawerCoords(mode, hudW, maxH, settings);
    floatingDrawerEl.style.left = `${dPos.left + offsetX}px`;
    floatingDrawerEl.style.top = `${dPos.top + offsetY}px`;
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

  function applyDrawerOpenVisuals(open, settings, animateOpen = true, skipGeometry = false) {
    if (!floatingDrawerEl || !floatingOrbEl || !floatingBackdropEl) return;
    cancelDrawerOpenPrep();
    const mode = getDeviceMode();
    const wasAlreadyOpen = floatingDrawerEl.classList.contains('is-open');
    if (!skipGeometry) applyLayoutGeometry(mode, settings, false);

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
    syncWrapHibernation();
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
    if (hostStyleEl?.isConnected && lastHostThemeKey === themeKey) return;
    if (!hostStyleEl || !hostStyleEl.isConnected) {
      hostStyleEl = doc.getElementById(HOST_STYLE_ID);
      if (!hostStyleEl) {
        hostStyleEl = doc.createElement('style');
        hostStyleEl.id = HOST_STYLE_ID;
        hostStyleEl.setAttribute('data-nyp-native-ext', '1');
        doc.head?.appendChild(hostStyleEl);
      }
    }
    const nextCss = nypStylesMod.buildHostFloatingShellCss(themeKey);
    if (hostStyleEl.textContent !== nextCss) hostStyleEl.textContent = nextCss;
    lastHostThemeKey = themeKey;
  }

  function ensureStaticAssetsStyleMounted(sr) {
    if (!sr || !doc || sr.querySelector('style[data-nyp-static-assets="1"]')) return;
    const staticCss = nypStylesMod.buildNypStaticAssetsCss?.() || '';
    if (!staticCss) return;
    const st = doc.createElement('style');
    st.setAttribute('data-nyp-static-assets', '1');
    st.textContent = staticCss;
    sr.prepend(st);
  }

  function ensureShadowBaseStyle(sr, themeKey, isLatestFloor) {
    if (!sr || !doc) return;
    const fallbackCss = nypStylesMod.buildNypShadowCss(themeKey, { isLatestFloor, shadowRoot: sr });
    let baseEl = sr.querySelector('style[data-nyp-shadow-base="1"]');
    if (fallbackCss) {
      if (!baseEl) {
        baseEl = doc.createElement('style');
        baseEl.setAttribute('data-nyp-shadow-base', '1');
        const staticEl = sr.querySelector('style[data-nyp-static-assets="1"]');
        if (staticEl) staticEl.after(baseEl);
        else sr.prepend(baseEl);
      }
      if (baseEl.textContent !== fallbackCss) baseEl.textContent = fallbackCss;
    } else if (baseEl) {
      baseEl.remove();
    }
  }

  function ensurePersistentShell(isMobile) {
    if (!shadowRoot || !doc) return null;
    let shellEl = Array.from(shadowRoot.children || []).find((el) => el.classList?.contains('nyp-hud-shell')) || null;
    if (!shellEl) {
      shellEl = doc.createElement('div');
      shellEl.className = 'nyp-hud-shell';
      shadowRoot.appendChild(shellEl);
    }
    shellEl.classList.toggle('is-mobile-shell', isMobile);
    shellEl.classList.toggle('is-desktop-shell', !isMobile);
    return shellEl;
  }

  function isSettingsHubOpenNow() {
    const scope = shadowRoot?.querySelector?.('.nyp-hud-shell') || shadowRoot;
    return Boolean(scope?.querySelector?.('.nyp-shub-mask[data-nyp-settings-hub-root="1"]'));
  }

  function syncWrapHibernation() {
    const wrap = shadowRoot?.querySelector?.('.nyp-wrap');
    if (!wrap) return;
    const shell = shadowRoot?.querySelector?.('.nyp-hud-shell') || shadowRoot;
    const hasModal = Boolean(
      subModalStack.length > 0 ||
      activeLightboxEl ||
      shell?.querySelector?.('.nyp-shub-mask[data-nyp-settings-hub-root="1"], [data-fate-workbench-modal="1"]')
    );
    const activeRightWidget =
      uiMem.rightL2Open && uiMem.activeUserL2Tab && uiMem.activeUserL2Tab !== 'qiyun'
        ? getL2Widget(uiMem.activeUserL2Tab)
        : null;
    wrap.classList.toggle('is-hibernating', Boolean(!isDrawerOpen || hasModal || activeRightWidget?.foldUserHeaderBlocks));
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
      if (isApiPopoverOpen || isSettingsHubOpenNow()) {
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
    syncWrapHibernation();
  }

  function closeApiPopover() {
    isApiPopoverOpen = false;
    shadowRoot?.querySelectorAll?.('.nyp-shub-mask[data-nyp-settings-hub-root="1"], .nyp-api-popover-mask').forEach((mask) => {
      runCleanup('设置浮层清理失败', () => {
        mask.__nypShubCleanup?.();
        mask.remove();
      });
    });
    syncApiHeaderBtnVisual();
    syncWrapHibernation();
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
    syncWrapHibernation();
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
    syncWrapHibernation();
  }

  function openFateProgressionModal(initialTab = 'draw') {
    if (!isDrawerOpen) openFloatingDrawer(true);
    const shell = shadowRoot?.querySelector?.('.nyp-hud-shell') || shadowRoot;
    const wrap = shadowRoot?.querySelector?.('.nyp-wrap') || null;
    if (!shell) return;
    openFateWorkbenchModal({
      shell,
      wrap,
      snap: hostAdapter.getSnapshot(),
      hostAdapter,
      refresh,
      initialTab: initialTab || 'draw',
      subModalStack,
      closeSubModal,
    });
    syncWrapHibernation();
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
      } catch (err) {
        warnOnce(`读取输出模式异常，已回退快照配置：${err?.message || err}`);
      }
    }
    const snap = snapOverride || hostAdapter.getSnapshot() || {};
    return normalizeExtraApiConfig(snap.settings?.extraApi).enabled ? 'extra-api' : 'main-chat';
  }

  function syncSilentHudSignature() {
    if (destroyed || !shadowRoot) return;
    try {
      const latestSnap = prepareHudSnapshot(hostAdapter, uiMem, null, false);
      const pm = getPortraitManagerSafe(latestSnap.portraits);
      const rev = pm ? pm.getPortraitRevision() : (latestSnap.portraitRev || 0);
      lastRenderSig = hudRevision(latestSnap, computeHudSignature(latestSnap, getDeviceMode(), rev));
      const wrap = shadowRoot.querySelector('.nyp-wrap');
      if (wrap) wrap.setAttribute('data-nyp-hud-sig', lastRenderSig);
    } catch (err) {
      console.warn('[DaoyuanMysticEye][hudRenderer] syncSilentHudSignature warning:', err);
    }
  }

  function buildWidgetHostDeps(fixedSnap = null) {
    const getLiveSnap = () => fixedSnap || hostAdapter.getSnapshot() || {};
    const wrapGrant = (methodName, label) => async (input, opts = {}) => {
      if (typeof hostAdapter[methodName] !== 'function') return { ok: false, reason: `当前宿主未挂载${label}接口` };
      const res = await hostAdapter[methodName](input, opts);
      if (res?.ok && !res?.noop) void refresh(false);
      return res;
    };
    const resolveTargetPortrait = (name, opts = {}, evictUrl = null) => {
      const snap = getLiveSnap();
      const pm = getPortraitManagerSafe(snap.portraits);
      const heroName = String(safeVal(snap.statData?.主角?.姓名) || '道友').trim();
      const heroGender = String(safeVal(snap.statData?.主角?.性别) || '').trim();
      return evictUrl !== null
        ? pm.evictDeadLocalBlobAndHeal(evictUrl, { name: name || heroName, ...opts }, { heroName, heroGender })
        : pm.resolvePortraitForTarget({ name: name || heroName, ...opts }, { heroName, heroGender });
    };
    return {
      getOutputMode: () => getCurrentOutputMode(fixedSnap),
      getStatData: () => getLiveSnap().statData || {},
      mutateStatData: async (fn, opts = {}) => {
        if (typeof hostAdapter.mutateStatDataSafeViaMvu !== 'function') {
          return { ok: false, reason: '当前宿主未挂载 stat_data 写回接口' };
        }
        const res = await hostAdapter.mutateStatDataSafeViaMvu(fn, opts);
        if (res?.ok) {
          if (opts?.silentHudRefresh === true) syncSilentHudSignature();
          else void refresh(false);
        }
        return res;
      },
      grantRewards: wrapGrant('grantRewards', '批量奖励发放'),
      grantFortune: wrapGrant('grantFortune', '气运发放'),
      grantItem: wrapGrant('grantItem', '物品发放'),
      getWidgetState: (wid) => hostAdapter.getL2WidgetState?.(wid) ?? {},
      getWidgetStateRaw: (wid) =>
        typeof hostAdapter.getL2WidgetStateRaw === 'function'
          ? hostAdapter.getL2WidgetStateRaw(wid)
          : hostAdapter.getL2WidgetState?.(wid) ?? {},
      setWidgetState: (wid, patchOrFn) => hostAdapter.setL2WidgetState?.(wid, patchOrFn) ?? {},
      getUiSettings: (wid) => hostAdapter.getL2WidgetUiSettings?.(wid) ?? {},
      setUiSettings: (wid, patch) => hostAdapter.setL2WidgetUiSettings?.(wid, patch) ?? {},
      triggerImmediateAction: async (wid, record) =>
        typeof hostAdapter.triggerImmediateL2Action === 'function'
          ? await hostAdapter.triggerImmediateL2Action(wid, record)
          : { ok: false, reason: '当前宿主未挂载即时触发通道' },
      abortExtraApiRequest: (reason) => hostAdapter.abortExtraApiRequest?.(reason),
      openSubModal,
      closeSubModal,
      navigateToPeer,
      isMobile: getDeviceMode() === 'mobile',
      resolvePortrait: (name, opts = {}) => resolveTargetPortrait(name, opts),
      evictDeadPortrait: (failedUrl, name, lingxiForm = '') =>
        resolveTargetPortrait(name, { isUser: false, lingxiForm: lingxiForm || undefined }, failedUrl),
      openPortraitLightbox: (req = {}) => {
        const targetName = String(req?.charName || '灵汐').trim() || '灵汐';
        const lingxiForm = String(req?.lingxiForm || '').trim();
        const resolved = resolveTargetPortrait(targetName, {
          isUser: Boolean(req?.isUser),
          lingxiForm: lingxiForm || undefined,
        });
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
      getFateState: () => getLiveSnap().fateState || hostAdapter.getFateState?.() || null,
      openFateWorkbench: (tabKey = 'draw') => openFateProgressionModal(tabKey || 'draw'),
      notify: (level, msg) =>
        typeof hostAdapter.notifyHost === 'function'
          ? hostAdapter.notifyHost(level, msg)
          : console.info(`[DaoyuanL2Widget][${level}] ${msg}`),
      onWidgetStateChanged: (changedWidgetId) => refreshMountedL2WidgetsOnStateChange(changedWidgetId),
    };
  }

  function resolveLiveLingxiHudMeta(statDataOverride = null, snapOverride = null) {
    const widget = getL2Widget('tianming-zaohua-tai');
    if (!widget || widget.enabled === false || typeof widget.getLingxiMeta !== 'function') {
      return null;
    }
    try {
      const deps = buildWidgetHostDeps(snapOverride);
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

  function buildWidgetCtx(side, targetCharName = '', containerEl = null, extraCtx = {}, snapOverride = null) {
    const snap = snapOverride || hostAdapter.getSnapshot() || {};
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
    const deps = updateOpts?.hostDeps || buildWidgetHostDeps(updateOpts?.snap || null);
    const bridge = createL2WidgetBridge(widget, { ...deps, side: 'user', targetCharName: '' });
    const ctx = buildWidgetCtx('user', '', slotEl, {}, updateOpts?.snap || null);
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
    const deps = updateOpts?.hostDeps || buildWidgetHostDeps(updateOpts?.snap || null);
    const bridge = createL2WidgetBridge(widget, { ...deps, side: 'char', targetCharName: charName });
    const ctx = buildWidgetCtx('char', charName, mountEl, {
      charActivated: Boolean(updateOpts?.charActivated),
    }, updateOpts?.snap || null);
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

  function applyTabBadgeHtml(btn, nextHtml) {
    const curHtml = Array.from(btn.querySelectorAll('.nyp-l2-badge-dot, .nyp-l2-badge-count'))
      .map((n) => n.outerHTML)
      .join('');
    if (curHtml === nextHtml) return;
    btn.querySelectorAll('.nyp-l2-badge-dot, .nyp-l2-badge-count').forEach((n) => n.remove());
    if (nextHtml) btn.insertAdjacentHTML('beforeend', nextHtml);
  }

  function patchWidgetTabBadges(widget, hostDeps) {
    if (!widget || typeof widget.getBadge !== 'function') return;
    const escWid = cssAttrEscape(widget.id);
    const userBtns = shadowRoot.querySelectorAll(`.nyp-user-l2-tab[data-user-l2-tab="${escWid}"]`);
    if (userBtns.length > 0) {
      let userBadgeVal = null;
      try {
        userBadgeVal = widget.getBadge(
          createL2WidgetBridge(widget, { ...hostDeps, side: 'user', targetCharName: '' }),
          { side: 'user', charName: '', targetCharName: '' }
        );
      } catch { warnOnce('组件角标读取失败，本次隐藏角标'); }
      const userBadgeHtml = renderWidgetBadgeHtml(userBadgeVal);
      userBtns.forEach((btn) => applyTabBadgeHtml(btn, userBadgeHtml));
    }
    shadowRoot.querySelectorAll(`.nyp-vision-tab[data-l2-widget-id="${escWid}"]`).forEach((btn) => {
      const cName = String(btn.closest?.('.nyp-char-detail-view')?.getAttribute?.('data-char-name') || '').trim();
      let charBadgeVal = null;
      try {
        charBadgeVal = widget.getBadge(
          createL2WidgetBridge(widget, { ...hostDeps, side: 'char', targetCharName: cName }),
          { side: 'char', charName: cName, targetCharName: cName }
        );
      } catch { warnOnce('组件角标读取失败，本次隐藏角标'); }
      applyTabBadgeHtml(btn, renderWidgetBadgeHtml(charBadgeVal));
    });
  }

  function refreshMountedL2WidgetsOnStateChange(changedWidgetId) {
    if (!shadowRoot || destroyed) return;
    const fixedSnap = hostAdapter.getSnapshot() || {};
    const hostDeps = buildWidgetHostDeps(fixedSnap);
    patchWidgetTabBadges(getL2Widget(changedWidgetId), hostDeps);
    if (mountedUserWidgets.has(changedWidgetId)) {
      mountOrUpdateUserWidget(changedWidgetId, { reason: 'active', snap: fixedSnap, hostDeps });
    }
    for (const [k] of mountedCharWidgets.entries()) {
      if (k.endsWith(`::${changedWidgetId}`)) {
        mountOrUpdateActiveCharWidget('', '', { reason: 'active', snap: fixedSnap, hostDeps });
        break;
      }
    }
  }

  function refreshAllMountedL2WidgetsPassive(opts = {}) {
    if (!shadowRoot || destroyed) return;
    const fixedSnap = opts?.snap || hostAdapter.getSnapshot() || {};
    const hostDeps = buildWidgetHostDeps(fixedSnap);
    if (opts?.includeBadges !== false) {
      const seenBadgeIds = new Set(mountedUserWidgets.keys());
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
      for (const wid of seenBadgeIds) patchWidgetTabBadges(getL2Widget(wid), hostDeps);
    }
    for (const widgetId of Array.from(mountedUserWidgets.keys())) {
      mountOrUpdateUserWidget(widgetId, { reason: 'passive', snap: fixedSnap, hostDeps });
    }
    for (const [mapKey, entry] of Array.from(mountedCharWidgets.entries())) {
      const sepIdx = mapKey.lastIndexOf('::');
      const charName = sepIdx > 0 ? mapKey.slice(0, sepIdx) : '';
      const widgetId = sepIdx > 0 ? mapKey.slice(sepIdx + 2) : entry?.widget?.id || '';
      if (!widgetId || !entry?.rootEl || entry.rootEl.isConnected === false) continue;
      const widget = getL2Widget(widgetId);
      if (!widget) continue;
      const ctx = buildWidgetCtx('char', charName, entry.rootEl, {}, fixedSnap);
      entry.ctx = ctx;
      if (ctx.hasActiveInput) {
        deferredPassiveCharWidgetKeys.add(mapKey);
        continue;
      }
      if (typeof widget.update === 'function') {
        try {
          widget.update(entry.rootEl, createL2WidgetBridge(widget, { ...hostDeps, side: 'char', targetCharName: charName }), ctx);
        } catch (err) {
          entry.rootEl.innerHTML = `<div class="nyp-widget-err-card">组件「${escapeHtml(widget.title)}」更新失败：${escapeHtml(err?.message || '未知异常')}</div>`;
        }
      }
    }
    shadowRoot.querySelector('.nyp-wrap')?.__nypSyncLingxiWhisper?.(fixedSnap);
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
        label: isMobileMode ? '随主AI' : '跟随主 AI',
        title: '当前：跟随主 AI 顺带生成（0 额外请求）；点击切换为独立副模型后台生成',
      };
    }
    if (running) {
      return {
        mode: 'extra-api',
        active: true,
        running: true,
        label: isMobileMode ? '生成中…' : '副模型生成中…',
        title: `当前：独立副模型正在后台生成（通道：${chanLabel}）`,
      };
    }
    return {
      mode: 'extra-api',
      active: true,
      running: false,
      label: isMobileMode ? '副模型' : '独立副模型',
      title: `当前：独立副模型后台生成（通道：${chanLabel}）；点击切回跟随主 AI`,
    };
  }

  function syncApiHeaderBtnVisual(snapOverride = null) {
    if (!shadowRoot) return;
    const snap = snapOverride || hostAdapter.getSnapshot();
    const apiCfg = normalizeExtraApiConfig(snap.settings?.extraApi);
    const liveStatus = hostAdapter.getExtraApiStatus?.() || apiPopoverStatus;
    const isMobileMode = getDeviceMode() === 'mobile';
    const modeState = buildOutputModeBtnState(snap.settings, liveStatus, isMobileMode);
    const bar = shadowRoot.querySelector('.nyp-hud-bar');
    const isUltra = Boolean(isMobileMode && bar?.classList?.contains('is-ultra-narrow'));

    const modeBtn = shadowRoot.querySelector('[data-hud-act="toggle-output-mode"]');
    if (modeBtn) {
      modeBtn.textContent = isUltra
        ? modeState.running
          ? '生成中'
          : modeState.mode === 'extra-api'
            ? '副模'
            : '随AI'
        : modeState.label;
      modeBtn.setAttribute('title', modeState.title);
      modeBtn.setAttribute('aria-pressed', modeState.active ? 'true' : 'false');
      modeBtn.setAttribute('data-output-mode', modeState.mode);
      modeBtn.classList.toggle('is-api-active', modeState.active);
      modeBtn.classList.toggle('is-api-running', modeState.running);
    }

    const openNow = isSettingsHubOpenNow();
    isApiPopoverOpen = openNow;

    const apiBtn = shadowRoot.querySelector('[data-hud-act="toggle-api"]');
    if (apiBtn) {
      apiBtn.setAttribute('aria-label', '插件设置');
      apiBtn.setAttribute('title', '打开插件设置与剧本气运工坊');
      apiBtn.textContent = isUltra ? '设置' : '插件设置';
      apiBtn.classList.toggle('is-open', openNow);
      apiBtn.classList.toggle('is-api-active', Boolean(apiCfg.enabled));
      apiBtn.classList.toggle('is-api-running', liveStatus?.state === 'running');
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

  function resetFloatingGeometry() {
    persistHudCoordPatch({
      desktopOrbPos: null,
      desktopDrawerPos: null,
      mobileOrbDock: { side: 'right', yRatio: 0.72 },
    });
    const mode = getDeviceMode();
    applyLayoutGeometry(mode, hostAdapter.getSnapshot()?.settings || {}, true);
  }

  function openApiPopover(initialTab = 'api', openOpts = {}) {
    if (!isDrawerOpen) openFloatingDrawer(true);
    if (!shadowRoot) return;
    shadowRoot.querySelector('.nyp-wrap')?.__nypCancelFlip?.();
    const shell = shadowRoot.querySelector('.nyp-hud-shell') || shadowRoot;
    const wrap = shadowRoot.querySelector('.nyp-wrap') || null;
    const statusMessage =
      typeof openOpts === 'string'
        ? openOpts
        : typeof openOpts?.statusMessage === 'string'
          ? openOpts.statusMessage
          : '';
    const isError = Boolean(openOpts && typeof openOpts === 'object' && openOpts.isError);
    void import('./settingsHubPopover.js')
      .then((mod) => {
        if (destroyed || !shadowRoot) return;
        const liveShell = shadowRoot.querySelector('.nyp-hud-shell') || shell;
        const liveWrap = shadowRoot.querySelector('.nyp-wrap') || wrap;
        mod.openSettingsHubPopover?.({
          shell: liveShell,
          wrap: liveWrap,
          snap: hostAdapter.getSnapshot(),
          hostAdapter,
          refresh,
          initialTab: initialTab || 'api',
          statusMessage,
          isError,
          onResetGeometry: resetFloatingGeometry,
        });
        isApiPopoverOpen = isSettingsHubOpenNow();
        syncApiHeaderBtnVisual();
        syncWrapHibernation();
      })
      .catch((err) => {
        console.warn('[DaoyuanMysticEye][hudRenderer] openApiPopover load failed:', err);
      });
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
    const liveLingxiMeta = isLingxiLightbox ? resolveLiveLingxiHudMeta(snap.statData, snap) : null;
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
    syncWrapHibernation();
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
  function handlePortraitUpdate(reasonOrRev = '', maybeReason = '') {
    if (destroyed) return;
    if (!shadowRoot) {
      void refresh(true);
      return;
    }
    const reason = typeof maybeReason === 'string' && maybeReason
      ? maybeReason
      : (typeof reasonOrRev === 'string' ? reasonOrRev : '');
    const snap = hostAdapter.getSnapshot();
    const pm = getPortraitManagerSafe(snap.portraits);
    const heroName = String(safeVal(snap.statData?.主角?.姓名) || '道友').trim();
    const heroGender = String(safeVal(snap.statData?.主角?.性别) || '').trim();
    const liveLingxiForm = resolveLiveLingxiHudMeta(snap.statData, snap)?.displayForm || '';
    let needsStructuralRedraw = false;
    let lingxiOrHeroPortraitChanged = false;

    const patchScopeImages = (scope) => {
      if (!scope) return;
      scope.querySelectorAll('img[data-char-name]').forEach((imgEl) => {
        const cName = imgEl.getAttribute('data-char-name') || '';
        const isUser = imgEl.getAttribute('data-is-user') === '1';
        const lingxiForm = !isUser && cName === '灵汐'
          ? (liveLingxiForm || imgEl.getAttribute('data-lingxi-form') || '')
          : (imgEl.getAttribute('data-lingxi-form') || '');
        if (!cName && !isUser) return;
        if (lingxiForm && imgEl.getAttribute('data-lingxi-form') !== lingxiForm) {
          imgEl.setAttribute('data-lingxi-form', lingxiForm);
        }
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
            if (isUser || cName === '灵汐') lingxiOrHeroPortraitChanged = true;
          }
          const btn = imgEl.closest?.('.nyp-circle-avatar-btn');
          if (btn) {
            btn.setAttribute('data-portrait-url', resolved.url);
            btn.setAttribute('data-portrait-source', resolved.sourceLabel || '');
            if (lingxiForm) btn.setAttribute('data-lingxi-form', lingxiForm);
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
        if (cName === '灵汐') lingxiOrHeroPortraitChanged = true;
      } else if (!wasNoArt && !nowHasArt) {
        row.classList.add('is-no-art');
      }
    });

    if (reason !== 'lingxi-form-change' && lingxiOrHeroPortraitChanged && mountedUserWidgets.has('tianming-zaohua-tai')) {
      refreshMountedL2WidgetsOnStateChange('tianming-zaohua-tai');
    }

    if (needsStructuralRedraw) {
      if (hasAnyActiveWidgetInput()) {
        deferredPassivePortraitUpdate = true;
        deferredPassiveHudRefresh = true;
      } else {
        void refresh(true);
      }
    }
  }

  function quickSigHash(val) {
    const str = String(val ?? '');
    let h = str.length;
    for (let i = 0; i < str.length; i += 1) h = (h * 31 + str.charCodeAt(i)) | 0;
    return `${str.length}:${h >>> 0}`;
  }

  function mapDigest(obj, fmt) {
    if (!obj || typeof obj !== 'object') return '';
    return Object.entries(obj)
      .filter(([k]) => k && !k.startsWith('$'))
      .map(([k, v]) => fmt(k, safeVal(v)))
      .join(',');
  }

  function computeHudSignature(snap, mode, portraitRev) {
    const s = snap.settings || {};
    const hero = snap.statData?.主角 || {};
    const world = snap.statData?.世界 || {};
    const lingxiMeta = resolveLiveLingxiHudMeta(snap.statData, snap);
    const qKeys = mapDigest(hero.气运, (k, uv) =>
      uv && typeof uv === 'object'
        ? `${k}:${safeVal(uv.品阶) || ''}:${safeVal(uv.使用状态) || ''}:${safeVal(uv.压制状态) || ''}:${quickSigHash(safeVal(uv.效果))}`
        : `${k}:${quickSigHash(uv)}`
    );
    const fmtChar = (bondKey) => (k, uv) =>
      `${k}:${safeVal(uv?.[bondKey])}:${safeVal(uv?.性别) || ''}:${safeVal(uv?.种族) || ''}:${safeVal(uv?.境界) || ''}:${safeVal(uv?.关系阶段 ?? uv?.关系) || ''}:${quickSigHash(safeVal(uv?.状态))}`;
    const charDigest = [
      mapDigest(snap.statData?.道侣, fmtChar('亲密')),
      mapDigest(snap.statData?.灵宠, fmtChar('亲密度')),
      mapDigest(snap.statData?.人物, fmtChar('好感')),
    ].join('|');
    const sideDigest = [
      mapDigest(snap.sidecarData?.在场, (k, uv) =>
        `${k}:${quickSigHash(uv?.心声)}:${uv?.唤醒 ?? ''}:${quickSigHash(uv?.印记)}:${uv?.模式 || ''}`
      ),
      Object.keys(snap.sidecarData?.ext_panels || {}).join(','),
      Object.keys(snap.sidecarData?.l2Widgets || {}).join(','),
    ].join('|');
    const gongfaDigest = mapDigest(hero.功法, (k, uv) =>
      uv && typeof uv === 'object' ? `${k}:${safeVal(uv.境界) || ''}:${safeVal(uv.熟练度) ?? ''}` : k
    );
    const gearDigest = mapDigest(hero.器物, (k, uv) =>
      uv && typeof uv === 'object' ? `${k}:${safeVal(uv.等级) || ''}:${safeVal(uv.状态) || ''}:${safeVal(uv.损耗度) ?? ''}` : k
    );
    const bagDigest = mapDigest(hero.储物袋, (k, uv) =>
      uv && typeof uv === 'object' ? `${k}:${safeVal(uv.数量) ?? ''}:${quickSigHash(safeVal(uv.描述 ?? uv.状态))}` : `${k}:${uv ?? ''}`
    );
    const jadeDigest = mapDigest(snap.statData?.玉简, (k, uv) => `${k}:${quickSigHash(typeof uv === 'object' ? JSON.stringify(uv) : uv)}`);
    const spiritTail = Array.isArray(snap.statData?.$器灵台词) ? snap.statData.$器灵台词.slice(-1)[0] || '' : '';
    const widgetDigest =
      `${getL2WidgetDebugForceUnlock() ? 'U1' : 'U0'}:R${getL2RegistryVersion()}:` +
      listL2Widgets({ side: 'all' })
        .map((w) => `${w.id}@${w.version}:${w.side}:${w.enabled !== false ? 1 : 0}:${w.supersedeBuiltin !== false ? 1 : 0}:${w.foldUserHeaderBlocks ? 1 : 0}:${w.matchMode || 'any'}:${typeof w.canShow === 'function' ? 1 : 0}:${(w.matchFortunes || []).join('|')}`)
        .join(',');
    return [
      mode,
      s.genderFilterMode || 'male-strict-female-bi',
      snap.isLatestFloor !== false ? 'L1' : 'L0',
      extractHudTargetIdentity(snap, hostAdapter).signaturePart,
      snap.floorLabel || '',
      portraitRev,
      s.userDefaultPortraits?.male || '',
      s.userDefaultPortraits?.female || '',
      s.userDefaultPortraits?.lingxiQingling || '',
      s.userDefaultPortraits?.lingxiFeiyan || '',
      s.userDefaultPortraits?.lingxiTaichu || '',
      lingxiMeta ? `${lingxiMeta.isCondensed ? 1 : 0}:${lingxiMeta.displayForm || ''}:${quickSigHash(lingxiMeta.moodLine)}:${quickSigHash(lingxiMeta.latestSpiritLine)}` : '',
      quickSigHash(spiritTail),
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
      bagDigest,
      jadeDigest,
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
    if (!doc || destroyed) return { redrawn: false, snap: null };
    const snap = prepareHudSnapshot(hostAdapter, uiMem, closeApiPopover, forceRedraw);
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
      clearInactiveHud(shadowRoot, closeFloatingDrawer, unmountAllL2Widgets);
      if (floatingOrbEl) floatingOrbEl.style.display = 'none';
      if (floatingDrawerEl) floatingDrawerEl.classList.remove('is-open');
      if (floatingBackdropEl) floatingBackdropEl.classList.remove('is-open', 'is-clickable');
      return { redrawn: false, snap };
    }

    ensureFloatingDom(themeKey);
    ensureStaticAssetsStyleMounted(shadowRoot);
    ensureShadowBaseStyle(shadowRoot, themeKey, isLatestFloor);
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
    const nextSig = hudRevision(snap, computeHudSignature(snap, mode, portraitRev));

    const hero = statData?.主角 || {};
    const world = statData?.世界 || {};
    const crisis = String(safeVal(world.危机程度) || '无').trim();
    const heroName = String(safeVal(hero.姓名) || '道友').trim();
    const heroGender = String(safeVal(hero.性别) || '男').trim();
    const heroRealm = String(safeVal(hero.境界) || '凡人（DC:0）').trim();

    const virtualChars = collectL2VirtualCharacters({
      statData,
      hostDeps: buildWidgetHostDeps(snap),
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
      const orbKey = `${isMobile ? 'm' : 'd'}:${inSceneCount}:${activeQiyun.length}`;
      if (orbKey !== lastOrbHtmlKey) {
        lastOrbHtmlKey = orbKey;
        floatingOrbEl.innerHTML = isMobile
          ? `<span class="nyp-orb-glyph">晷</span><span class="nyp-orb-badge">${inSceneCount}</span>`
          : `<span>◈ 浮生命晷 · 在场 ${inSceneCount} · 气运 ${activeQiyun.length}</span>`;
      }
    }

    applyLayoutGeometry(mode, settings || {}, modeChanged);
    lastDeviceMode = mode;
    ensurePersistentShell(isMobile);

    // Always synchronize topbar output-mode / API buttons in-place BEFORE signature early-return
    syncApiHeaderBtnVisual(snap);

    // Incremental diff check: skip rebuilding ShadowRoot if signature is identical
    if (!forceRedraw && !modeChanged && nextSig === lastRenderSig && shadowRoot?.querySelector('.nyp-wrap')) {
      applyDrawerOpenVisuals(isDrawerOpen, settings || {}, true, true);
      const silentSelf = Boolean(hostAdapter.isSilentSelfMutatingMvu?.());
      if (!silentSelf) {
        refreshAllMountedL2WidgetsPassive({ includeBadges: true, snap });
      } else {
        shadowRoot.querySelector('.nyp-wrap')?.__nypSyncLingxiWhisper?.(snap);
      }
      shadowRoot.querySelector('.nyp-wrap')?.__nypSyncRails?.();
      syncWrapHibernation();
      return { redrawn: false, passiveRefreshed: !silentSelf, snap };
    }

    // Focus-protection guard: defer passive full-DOM host refreshes while user is actively typing
    // inside any mounted L2 widget or submodal form control; auto-flushed on `focusout`.
    if (
      !refreshOpts?.bypassFocusGuard && !snap.accessChanged &&
      !modeChanged &&
      shadowRoot?.querySelector('.nyp-wrap') &&
      hasAnyActiveWidgetInput()
    ) {
      deferredPassiveHudRefresh = true;
      applyDrawerOpenVisuals(isDrawerOpen, settings || {}, true, true);
      syncWrapHibernation();
      return { redrawn: false, snap };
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
    const widgetHostDeps = buildWidgetHostDeps(snap);
    const lingxiHudMeta = resolveLiveLingxiHudMeta(statData, snap);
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
    const unlockedUserWidgets = getUnlockedL2Widgets('user', statData).sort((a, b) => {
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
        const perCharUnlockedWidgets = getUnlockedL2Widgets('char', statData, {
          condensed: hasCondensedLingxi,
          charName: c.name,
          charData: c.rawObj,
          charItem: c,
          isSpiritPet: c.isSpiritPet,
        }).map((w) => ({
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
    const spiritLines = spiritLinesForHud(statData, lingxiHudMeta);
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

    if (hd.isV571) summaryMetrics[2] = modernDcMetric(hd); const dcChunksHtml = renderDcSummary(hd);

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
    const apiHubBtnHtml = `<button type="button" class="nyp-hud-btn nyp-api-hub-btn${extraApiEnabled ? ' is-api-active' : ''}${extraApiRunning ? ' is-api-running' : ''}${isApiPopoverOpen ? ' is-open' : ''}" data-hud-act="toggle-api" data-no-drag="1" aria-label="插件设置" title="打开插件设置与剧本气运工坊">插件设置</button>`;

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

    const shellEl = ensurePersistentShell(isMobile);
    const liveSettingsHubMask = shellEl?.querySelector?.('.nyp-shub-mask[data-nyp-settings-hub-root="1"]') || null;
    if (!liveSettingsHubMask && isApiPopoverOpen) closeApiPopover();
    shellEl.querySelectorAll(':scope > .nyp-hud-bar, :scope > .nyp-hud-scroll, :scope > .nyp-hud-hint').forEach((n) => n.remove());
    const contentTpl = doc.createElement('template');
    contentTpl.innerHTML = `${topBarHtml}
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
        </div>`;
    shellEl.insertBefore(contentTpl.content, liveSettingsHubMask || null);

    const wrapEl = shadowRoot.querySelector('.nyp-wrap');
    bindDualPaneInteractions(shadowRoot, {
      ...bindHudLayout(wrapEl, `${floorTag} · ${metaTitlePlain}`, { snap, hostAdapter, refresh, mountedCharWidgets, subModalStack, closeSubModal, onResetGeometry: resetFloatingGeometry }),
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
        syncWrapHibernation();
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
        syncWrapHibernation();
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
          if (isSettingsHubOpenNow()) closeApiPopover();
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
        openFateProgressionModal(fateBtn.getAttribute('data-fate-open') || 'draw');
      });
    }

    if (liveSettingsHubMask) {
      isApiPopoverOpen = true;
      syncApiHeaderBtnVisual(snap);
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
    applyDrawerOpenVisuals(isDrawerOpen, settings || {}, false, true);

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
    syncWrapHibernation();
    return { redrawn: true, snap };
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
    if (!destroyed) void refresh(false);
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
    syncLingxiWhisper: (snapArg) => shadowRoot?.querySelector?.('.nyp-wrap')?.__nypSyncLingxiWhisper?.(snapArg || null),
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
    resetPositions: resetFloatingGeometry,
    getShadowRoot: () => shadowRoot,
    getStateForDebug: () => ({
      isDrawerOpen,
      isApiPopoverOpen: Boolean(isApiPopoverOpen || isSettingsHubOpenNow()),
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
      if (deferredBoundsRafId) {
        win.cancelAnimationFrame?.(deferredBoundsRafId);
        deferredBoundsRafId = null;
      }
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
