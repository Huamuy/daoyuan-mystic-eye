/**
 * Standalone & Embeddable Upgraded `✦ 天命造化台` Workbench (`modules/fateWorkbenchModal.js`).
 *
 * Preserves 100% of original `openFateProgressionModal` capabilities via `core/fateProgressionEngine.js`:
 *  - 3-tier monotonic difficulty steles (`简单 → 普通 → 困难`)
 *  - 16-realm breakthrough track, single draw & 3-choice offer, rerolls, heavy-ero filter
 *  - 3-column Bagua strengthening furnace (14/28 small/big pity, plugin-driving & `造化台借调` lock confirmation)
 *  - `红鸾心印` independent tab & legacy manual claim (using custom jade dropdown, zero native select controls)
 *  - `v5.7.1` 20 companion-fortune (`天·`/`玖·`) isolation, 113 pseudo-fortune rules, 5-tier 100:1 spirit stone wallet
 *
 * Stage 3 Upgrades:
 *  - Embeds 「灵汐 · 造化司命相伴」 companion strip reacting to active tab, 0..5 act & 3 forms, seconded lock warning, and Heart-Seal teasing.
 *  - Exports `mountEmbeddedFateWorkbenchPane(containerEl, opts)` for inline embedding inside `灵汐·天命造化台`.
 *  - Mirrors breakthrough `drawnRealms` and furnace `smallPity / bigPity` into `parallelFloorState.lingxi.fateLedger`
 *    and reconciles on open when a breakthrough floor was deleted/rolled back.
 *  - Responsive down to `239px` under `.is-mobile-mode`, font-size `>= 12px`, 100% `escapeHtml`, zero native select controls, zero bare media queries.
 */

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
import {
  getParallelFloorStateForStat,
} from '../core/parallelFloorStore.js';
import {
  buildPendingMirrorSync,
  canApplyPendingMirrorSync,
  captureFateOperationTarget,
  verifyFateOperationTarget,
} from '../core/fateOperationCoordinator.js';
import { safeVal } from '../core/vwd.js';
import {
  bindImgFallbackChain,
  createNypCustomSelect,
  escapeHtml,
  resolveLingxiPortraitCandidates,
} from './nypRefinedKit.js';
import { LINGXI_FORM_LABEL_MAP, normalizeLingxiFormId } from './portraitManager.js';

const DIFF_STELE_META = Object.freeze({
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
});

const SEAL_SCALE_STEPS = Object.freeze([
  { label: '炼气25%', minIdx: 0, maxIdx: 1 },
  { label: '筑基38%', minIdx: 2, maxIdx: 2 },
  { label: '金丹52%', minIdx: 3, maxIdx: 3 },
  { label: '元婴66%', minIdx: 4, maxIdx: 4 },
  { label: '化神78%', minIdx: 5, maxIdx: 8 },
  { label: '渡劫/仙界100%', minIdx: 9, maxIdx: 14 },
]);

const ACT_LABELS = Object.freeze([
  '第0幕·未凝躯',
  '第1幕·识海初醒',
  '第2幕·红鸾初凝',
  '第3幕·古镜溯源',
  '第4幕·劫火同心',
  '第5幕·太初证道',
]);

const SPIRIT_STONE_TIERS = Object.freeze([
  { key: '极品仙晶', alt: '仙晶', factor: 1e8 },
  { key: '极品灵石', alt: '', factor: 1e6 },
  { key: '上品灵石', alt: '', factor: 1e4 },
  { key: '中品灵石', alt: '', factor: 1e2 },
  { key: '下品灵石', alt: '灵石', factor: 1 },
]);

let modalSeq = 0;

/**
 * Formats hero's 5-tier 100:1 spirit stone wallet summary from `statData.主角`.
 */
export function summarizeSpiritStoneWallet(statData) {
  const hero = statData?.主角 || {};
  const bag = hero.财物 || hero.灵石 || hero.资源 || {};
  if (!bag || typeof bag !== 'object') {
    const rawNum = Number(safeVal(hero.灵石));
    if (Number.isFinite(rawNum) && rawNum > 0) {
      return `下品灵石当量 ${rawNum.toLocaleString('zh-CN')}`;
    }
    return '';
  }
  let totalLow = 0;
  const parts = [];
  for (const tier of SPIRIT_STONE_TIERS) {
    const raw =
      bag[tier.key] !== undefined
        ? safeVal(bag[tier.key])
        : tier.alt && bag[tier.alt] !== undefined
          ? safeVal(bag[tier.alt])
          : 0;
    const count = Math.max(0, Math.floor(Number(raw) || 0));
    if (count > 0) {
      totalLow += count * tier.factor;
      parts.push(`${tier.key}×${count}`);
    }
  }
  if (totalLow <= 0) return '';
  return `${parts.slice(0, 3).join(' · ')}（折下品 ${totalLow.toLocaleString('zh-CN')}）`;
}

/**
 * Computes the parallel-floor `fateLedger` mirror object `{ drawnRealms, smallPity, bigPity }`
 * from the live fate summary state.
 */
export function buildParallelFateLedgerMirror(fate) {
  const realmIdx = Math.max(
    0,
    Math.min(
      CANONICAL_MAJOR_REALMS.length - 1,
      Number.isFinite(Number(fate?.realmInfo?.index)) ? Number(fate.realmInfo.index) : 0
    )
  );
  const explicitDrawn = Array.isArray(fate?.drawnRealms)
    ? fate.drawnRealms.map((x) => String(x || '').trim()).filter(Boolean)
    : [];
  let drawnRealms = explicitDrawn;
  if (drawnRealms.length === 0) {
    const usedDraws = Math.max(0, Number(fate?.usedBreakthroughDraws ?? fate?.breakthroughUsedCount ?? 0));
    if (usedDraws > 0 && realmIdx > 0) {
      drawnRealms = CANONICAL_MAJOR_REALMS.slice(1, realmIdx + 1).map((r) => r.name);
    }
  }
  const curPity = Math.max(0, Number(fate?.furnaceState?.pity) || 0);
  return {
    drawnRealms,
    smallPity: Math.min(FURNACE_SMALL_PITY, curPity),
    bigPity: Math.min(FURNACE_BIG_PITY, curPity),
  };
}

/**
 * Mirrors breakthrough `drawnRealms` and furnace `smallPity / bigPity` into
 * `parallelFloorState.lingxi.fateLedger` strictly via the protected `ingestReplyXmlAndPatch` channel (P0-05).
 * Never accesses `globalThis.TavernHelper` or bypasses floor target verification.
 */
export async function syncFateLedgerToParallelFloor({
  fateState,
  parallelFloorState,
  hostAdapter,
  mirrorOverride = null,
  target = null,
  completedSteps = ['card_updated', 'ledger_saved'],
} = {}) {
  const pf =
    parallelFloorState ||
    hostAdapter?.getSnapshot?.()?.fateState?.parallelFloorState ||
    null;
  if (!pf || (!fateState && !mirrorOverride)) {
    return { ok: false, status: 'failed', reason: 'missing-state' };
  }
  const wrappedOverride =
    mirrorOverride && typeof mirrorOverride === 'object' && mirrorOverride.mirror && typeof mirrorOverride.mirror === 'object'
      ? mirrorOverride
      : null;
  const rawMirror = wrappedOverride ? wrappedOverride.mirror : mirrorOverride;
  const mirror =
    rawMirror && typeof rawMirror === 'object'
      ? {
          drawnRealms: Array.isArray(rawMirror.drawnRealms) ? [...rawMirror.drawnRealms] : [],
          smallPity: Math.max(0, Number(rawMirror.smallPity) || 0),
          bigPity: Math.max(0, Number(rawMirror.bigPity) || 0),
        }
      : buildParallelFateLedgerMirror(fateState);

  const rawTarget = target || wrappedOverride?.target || null;
  const effectiveTarget =
    rawTarget && typeof rawTarget === 'object'
      ? rawTarget
      : captureFateOperationTarget({
          chatId: fateState?.chatId || pf?.chatId || '',
          pf,
          opKind: 'fate-mirror-sync',
        });
  const effectiveSteps = Array.isArray(wrappedOverride?.completedSteps)
    ? wrappedOverride.completedSteps
    : completedSteps;
  const makePending = () =>
    buildPendingMirrorSync({
      target: effectiveTarget,
      mirror,
      completedSteps: effectiveSteps,
    });

  // Pre-write target identity check: block writing an old chat/branch mirror into a switched target!
  const preCheck = verifyFateOperationTarget(effectiveTarget, {
    pf,
    liveChatId: pf?.chatId || '',
  });
  if (!preCheck.ok) {
    return {
      ok: false,
      status: 'stale',
      reason: preCheck.reason,
      pendingSyncMirror: makePending(),
    };
  }
  if (typeof hostAdapter?.getSnapshot === 'function') {
    const livePfBefore = hostAdapter.getSnapshot()?.fateState?.parallelFloorState || null;
    if (livePfBefore) {
      const livePreCheck = verifyFateOperationTarget(effectiveTarget, {
        pf: livePfBefore,
        liveChatId: livePfBefore.chatId || '',
      });
      if (!livePreCheck.ok) {
        return {
          ok: false,
          status: 'stale',
          reason: livePreCheck.reason,
          pendingSyncMirror: makePending(),
        };
      }
    }
  }

  if (typeof pf.ingestReplyXmlAndPatch !== 'function') {
    return {
      ok: false,
      status: 'failed',
      reason: 'missing-ingest-channel',
      pendingSyncMirror: makePending(),
    };
  }

  try {
    const res = await pf.ingestReplyXmlAndPatch(
      {
        dyScene: { found: false, lingxi: null, qiyunFx: [], charStates: [] },
        dyPatch: {
          found: true,
          ops: [{ op: 'replace', path: '/lingxi/fateLedger', value: mirror }],
        },
      },
      {
        channel: 'fate-workbench',
        force: true,
        chatId: effectiveTarget.chatId || pf.chatId,
        floorIdx: effectiveTarget.floorIdx >= 0 ? effectiveTarget.floorIdx : pf.floorIdx,
        swipeId: effectiveTarget.swipeId ?? pf.swipeId,
        opId: effectiveTarget.opId,
      }
    );
    if (!res?.ok) {
      return {
        ok: false,
        status: res?.status || 'failed',
        reason: res?.reason || '平行楼层账本镜像同步未确认',
        pendingSyncMirror: makePending(),
      };
    }

    // Post-await target verification before updating in-memory `pf.lingxi.fateLedger`
    if (typeof hostAdapter?.getSnapshot === 'function') {
      const livePfAfter = hostAdapter.getSnapshot()?.fateState?.parallelFloorState || null;
      if (livePfAfter) {
        const livePostCheck = verifyFateOperationTarget(effectiveTarget, {
          pf: livePfAfter,
          liveChatId: livePfAfter.chatId || '',
        });
        if (!livePostCheck.ok) {
          return {
            ok: false,
            status: 'needs_review',
            reason: livePostCheck.reason,
            pendingSyncMirror: makePending(),
          };
        }
      }
    }
    if (pf.lingxi && typeof pf.lingxi === 'object') {
      pf.lingxi.fateLedger = {
        drawnRealms: [...mirror.drawnRealms],
        smallPity: mirror.smallPity,
        bigPity: mirror.bigPity,
      };
    }
    return {
      ...res,
      ok: true,
      status: res.status || 'applied',
      opId: effectiveTarget.opId,
      target: effectiveTarget,
      mirror,
    };
  } catch (err) {
    console.warn('[fateWorkbenchModal] patch fateLedger mirror failed:', err);
    return {
      ok: false,
      status: 'failed',
      reason: String(err?.message || '平行楼层账本镜像同步异常'),
      pendingSyncMirror: makePending(),
    };
  }
}

/**
 * Reconciles `fateState` with floor-scoped `parallelFloorState.lingxi.fateLedger` on mount/open:
 * if a breakthrough floor was deleted or rolled back, `parallelFloorState.lingxi.fateLedger.drawnRealms`
 * reflects the earlier floor, allowing rolled-back realms to regain draw eligibility.
 */
export function reconcileFateLedgerWithParallelFloor({ fateState, parallelFloorState, hostAdapter } = {}) {
  if (!fateState || !parallelFloorState?.lingxi?.fateLedger) {
    return { reconciled: false, restoredDraws: 0, note: '' };
  }
  const pfLedger = parallelFloorState.lingxi.fateLedger;
  const pfDrawn = Array.isArray(pfLedger.drawnRealms)
    ? pfLedger.drawnRealms.map((x) => String(x || '').trim()).filter(Boolean)
    : [];
  const curRealmIdx = Math.max(0, Number(fateState?.realmInfo?.index) || 0);
  const curAvailable = Math.max(0, Number(fateState?.availableBreakthroughDraws) || 0);
  const curUsed = Math.max(0, Number(fateState?.usedBreakthroughDraws ?? fateState?.breakthroughUsedCount ?? 0));

  if (
    Number.isInteger(parallelFloorState.floorIdx) &&
    parallelFloorState.floorIdx >= 0 &&
    curUsed > pfDrawn.length
  ) {
    const restoredDraws = curUsed - pfDrawn.length;
    if (typeof hostAdapter?.handleFloorRollback === 'function') {
      try {
        hostAdapter.handleFloorRollback({
          reason: 'fate-parallel-reconcile',
          messageId: parallelFloorState.floorIdx,
          swipeId: parallelFloorState.swipeId ?? 0,
        });
      } catch (err) {
        console.warn('[fateWorkbenchModal] handleFloorRollback reconcile failed:', err);
      }
    }
    return {
      reconciled: true,
      restoredDraws,
      effectiveAvailableDraws: curAvailable + restoredDraws,
      effectiveDrawnRealms: pfDrawn,
      note: `检测到破境楼层曾回退/重抽，已按当前楼层平行账本恢复 ${restoredDraws} 次破境赐命资格。`,
    };
  }

  const pfPity = Math.max(0, Number(pfLedger.bigPity ?? pfLedger.smallPity ?? 0));
  const curPity = Math.max(0, Number(fateState?.furnaceState?.pity) || 0);
  if (pfDrawn.length > 0 && curRealmIdx > 0 && curPity !== pfPity && pfPity < curPity) {
    return {
      reconciled: true,
      restoredDraws: 0,
      effectivePity: pfPity,
      note: `乾坤炉保底水位已按当前楼层平行账本对齐至 ${pfPity}/${FURNACE_BIG_PITY}。`,
    };
  }

  return { reconciled: false, restoredDraws: 0, note: '' };
}

/**
 * Generates contextual Lingxi companion remarks for the 「灵汐 · 造化司命相伴」 strip
 * and the embedded `灵汐·天命造化台` left-pane companion bubble.
 */
export function buildLingxiFateComment({
  activeTab = 'draw',
  fate = null,
  lingxiState = null,
  selectedProtectedFodders = [],
  activeSeal = null,
} = {}) {
  const actStage = Math.max(0, Math.min(5, Number(lingxiState?.actStage ?? 0)));
  const form = normalizeLingxiFormId(lingxiState?.activeForm) || 'qingling';
  const formTag = LINGXI_FORM_LABEL_MAP[form] || '素曜·清灵';
  const actTag = ACT_LABELS[actStage] || ACT_LABELS[0];
  const draws = Math.max(0, Number(fate?.availableBreakthroughDraws) || 0);
  const rerolls = Math.max(0, Number(fate?.availableRerolls) || 0);
  const diff = fate?.difficulty || '普通';
  const pity = Math.max(0, Number(fate?.furnaceState?.pity) || 0);
  const secondedList = Array.isArray(fate?.secondedFortunes) ? fate.secondedFortunes : [];

  if (activeTab === 'strengthen') {
    if (selectedProtectedFodders.length > 0) {
      const hasSeconded = selectedProtectedFodders.some((n) => secondedList.includes(n));
      return {
        actTag,
        formTag,
        form,
        text: hasSeconded
          ? `等等主人！你挑中的「${selectedProtectedFodders.join('、')}」还借在我阵眼里供能呢，投入乾坤炉可就永久焚毁了，千万三思呀！`
          : `小心些主人，「${selectedProtectedFodders.join('、')}」驱动着魔眼核心视界仪，真要献祭记得先想清楚后果。`,
      };
    }
    const phaseNote =
      pity >= FURNACE_SMALL_PITY
        ? `大保底已蓄势至 ${pity}/${FURNACE_BIG_PITY} 抽，离必成不远啦！`
        : `小保底当前 ${pity}/${FURNACE_SMALL_PITY} 抽（满 14 抽额外 +50% 成算）。`;
    const guardNote =
      secondedList.length > 0
        ? `你借给我的「${secondedList.slice(0, 2).join('、')}」我已替你标锁防误焚。`
        : '挑几道闲置凡品命格投炉最稳妥。';
    return {
      actTag,
      formTag,
      form,
      text: `乾坤炉火候正好，${phaseNote}${guardNote}`,
    };
  }

  if (activeTab === 'heart-seal') {
    if (activeSeal) {
      return {
        actTag,
        formTag,
        form,
        text:
          actStage >= 2
            ? `哼…「${activeSeal.charName}」这第 ${activeSeal.orderIndex} 枚红鸾心印有 ${activeSeal.successRate}% 成算呢。主人要抽专池新命还是免祭强化旧命，灵汐都替你看着炉火便是，不许偏心太狠哦。`
            : `「${activeSeal.charName}」的第 ${activeSeal.orderIndex} 枚红鸾心印成算 ${activeSeal.successRate}%，专池已与常池物理隔离，请主人择定启封。`,
      };
    }
    return {
      actTag,
      formTag,
      form,
      text:
        actStage >= 2
          ? '红鸾心印专池与常池物理隔离，新结道侣契约后会自动感应；旧档道侣也能在下方立契补录——不过主人别忘了识海里还有我呢。'
          : '红鸾心印为道侣专属隔离池，新结道侣后将自动点亮合卺牒，亦可于下方补录旧档道侣。',
    };
  }

  // Tab: draw
  if (actStage === 0) {
    return {
      actTag,
      formTag,
      form,
      text:
        draws > 0
          ? `我还在你识海里温养未凝躯呢。当前「${diff}」天道尚有 ${draws} 次破境赐命（改命符余 ${rerolls}），先纳一道好命格，回头借我入阵眼便能凝躯相伴啦！`
          : `我还在你识海里醒着呢。当前「${diff}」天道此境赐命已纳毕，待你破入下一大境便能再启天机。`,
    };
  }
  return {
    actTag,
    formTag,
    form,
    text:
      draws > 0
        ? `主人当前是「${diff}」天道，还攒着 ${draws} 次破境问道没抽呢（改命符余 ${rerolls} 次）！三生卜筮择一纳命最稳妥，我陪你一起挑。`
        : `此境天命已尽数收归囊中，待主人突破「${fate?.nextRealmName || '下一大境'}」后可再获 +${fate?.nextRealmDraws || 0} 次赐命，灵汐随时候命。`,
  };
}

/**
 * Shared Fate Workbench body controller mounted either inside the modal card body
 * or inline inside `灵汐·天命造化台` (`mountEmbeddedFateWorkbenchPane`).
 */
function mountFateWorkbenchBody(
  bodyEl,
  {
    eventRoot = null,
    snap = null,
    hostAdapter = null,
    refresh = null,
    initialTab = 'draw',
    showLingxiStrip = true,
    embedded = false,
    onTabChange = null,
    signal = null,
  } = {}
) {
  const doc = bodyEl.ownerDocument || (typeof document !== 'undefined' ? document : null);
  const validTabs = ['draw', 'strengthen', 'heart-seal'];
  let activeTab = validTabs.includes(initialTab) ? initialTab : 'draw';
  let pendingDiffUpgrade = '';
  let selectedTargetName = '';
  const selectedFodders = new Set();
  let pendingFodderKey = '';
  let selectedSealId = '';
  let selectedSealAction = 'draw';
  let selectedSealTarget = '';
  let selectedClaimRealm = CANONICAL_MAJOR_REALMS[0]?.name || '凡人';
  let claimNameDraft = '';
  let mobileFurnacePane = 'target';
  let resultBanner = null;
  let pendingMirrorSync = null;
  let busyAction = false;
  let realmSelectCtrl = null;

  const localCtrl = new AbortController();
  const bindSignal = localCtrl.signal;
  if (signal) {
    if (signal.aborted) localCtrl.abort();
    else signal.addEventListener('abort', () => localCtrl.abort(), { once: true });
  }

  const readLatestSnap = () => hostAdapter?.getSnapshot?.() || snap || {};
  const readLatestParallel = (curSnap) =>
    curSnap?.fateState?.parallelFloorState ||
    getParallelFloorStateForStat(curSnap?.statData) ||
    hostAdapter?.getFateState?.()?.parallelFloorState ||
    null;
  const readLatestFateState = (curSnap = null) => {
    const fromMethod =
      typeof hostAdapter?.getFateState === 'function' ? hostAdapter.getFateState() : null;
    if (fromMethod) return fromMethod;
    const latestSnap = curSnap || readLatestSnap();
    return latestSnap.fateState || null;
  };

  let lastRenderedSnap = null;
  let lastRenderedFate = null;
  let lastRenderedPf = null;

  // Reconcile on mount/open against parallel floor ledger (recovers rolled-back breakthrough realms)
  const openSnap = readLatestSnap();
  const openFate = readLatestFateState(openSnap);
  const openPf = readLatestParallel(openSnap);
  const reconcileRes = reconcileFateLedgerWithParallelFloor({
    fateState: openFate,
    parallelFloorState: openPf,
    hostAdapter,
  });
  if (reconcileRes.reconciled && reconcileRes.note) {
    resultBanner = { tone: 'ok', text: reconcileRes.note };
  }

  // Guard form controls inside Fate Workbench from leaking keystrokes to ST shortcuts
  const guardInputKeyEvent = (ev) => {
    if (!ev) return;
    const t = ev.target;
    const tag = String(t?.tagName || '').toUpperCase();
    const isControl = tag === 'INPUT' || tag === 'TEXTAREA' || Boolean(t?.isContentEditable);
    if (!isControl) return;
    if (ev.isComposing || ev.keyCode === 229 || ev.key !== 'Escape') {
      ev.stopPropagation();
    }
  };
  bodyEl.addEventListener('keydown', guardInputKeyEvent, { signal: bindSignal });
  bodyEl.addEventListener('keyup', guardInputKeyEvent, { signal: bindSignal });
  bodyEl.addEventListener('keypress', guardInputKeyEvent, { signal: bindSignal });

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

    const existingClaimInp = bodyEl.querySelector('[data-fate-claim-inp]');
    if (existingClaimInp) claimNameDraft = String(existingClaimInp.value || '');

    realmSelectCtrl?.destroy?.();
    realmSelectCtrl = null;

    const latestSnap = renderOpts?.reuseCache && lastRenderedSnap ? lastRenderedSnap : readLatestSnap();
    const fate = renderOpts?.reuseCache && lastRenderedFate ? lastRenderedFate : readLatestFateState(latestSnap);
    const pf = renderOpts?.reuseCache && lastRenderedPf !== undefined ? lastRenderedPf : readLatestParallel(latestSnap);
    lastRenderedSnap = latestSnap;
    lastRenderedFate = fate;
    lastRenderedPf = pf;
    if (!fate) {
      bodyEl.innerHTML =
        '<div class="nyp-fate-empty">当前会话尚未接入天命造化状态（请确认处于《道渊》角色卡并已载入主角数据）。</div>';
      return;
    }

    const diffProfile = fate.difficultyProfile || getDifficultyProfile(fate.difficulty);
    const pluginDrivingSet = new Set(
      Array.isArray(fate.pluginDrivingFortunes) ? fate.pluginDrivingFortunes : []
    );
    const secondedSet = new Set(Array.isArray(fate.secondedFortunes) ? fate.secondedFortunes : []);
    const regularTargets = Array.isArray(fate.regularTargets) ? fate.regularTargets : [];
    const heartSealTargets = Array.isArray(fate.heartSealTargets) ? fate.heartSealTargets : [];
    const pendingSeals = Array.isArray(fate.pendingSeals) ? fate.pendingSeals : [];
    const manualCandidates = Array.isArray(fate.manualClaimCandidates)
      ? fate.manualClaimCandidates
      : [];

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

    const selectedProtectedFodders = Array.from(selectedFodders).filter(
      (n) => pluginDrivingSet.has(n) || secondedSet.has(n)
    );
    if (!selectedProtectedFodders.length) pendingFodderKey = '';

    const lxComment = buildLingxiFateComment({
      activeTab,
      fate,
      lingxiState: pf?.lingxi || null,
      selectedProtectedFodders,
      activeSeal,
    });
    if (typeof onTabChange === 'function') {
      try {
        onTabChange(activeTab, {
          comment: lxComment,
          fate,
          lingxiState: pf?.lingxi || null,
          selectedProtectedFodders,
          activeSeal,
        });
      } catch (err) {
        console.warn('[fateWorkbenchModal] onTabChange callback warning:', err);
      }
    }

    const lingxiStripHtml = showLingxiStrip
      ? `<div class="nyp-fate-lingxi-strip" data-fate-lingxi-strip="1">
          <img class="nyp-fate-lingxi-avatar" data-fate-lingxi-avatar="1" alt="灵汐司命" />
          <div class="nyp-fate-lingxi-body">
            <div class="nyp-fate-lingxi-top">
              <span class="nyp-fate-lingxi-name">灵汐 · 造化司命相伴</span>
              <span class="nyp-fate-lingxi-badge">${escapeHtml(lxComment.actTag)}</span>
              <span class="nyp-fate-lingxi-badge">${escapeHtml(lxComment.formTag)}</span>
            </div>
            <div class="nyp-fate-lingxi-comment" data-fate-lingxi-comment="1">${escapeHtml(lxComment.text)}</div>
          </div>
        </div>`
      : '';

    const walletSummary = summarizeSpiritStoneWallet(latestSnap?.statData);
    const walletStripHtml = `<div class="nyp-fate-wallet-strip">
      <span>✦ v5.7.1 道侣20项专属池（天·/玖·）与113伪气运规则已隔离保护</span>
      ${walletSummary ? `<span>灵石库：${escapeHtml(walletSummary)}</span>` : ''}
    </div>`;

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
      ? `<div class="nyp-fate-result-banner${resultBanner.tone === 'error' ? ' is-error' : resultBanner.tone === 'warn' ? ' is-warn' : ''}">${escapeHtml(resultBanner.text)}${resultBanner.canRetryMirrorSync ? ' <button type="button" class="nyp-fate-btn is-oct-compact" data-fate-act="retry-sync-mirror">重试同步平行账本</button>' : ''}</div>`
      : '';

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
                      ${isSeconded ? '<span class="nyp-fate-core-lock" title="此气运正在阵眼借调供能，献祭前将二次确认">🔒借调</span>' : ''}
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
              <div class="nyp-fate-item-sub">已选祭品包含受保护词条：<strong>${escapeHtml(selectedProtectedFodders.join('、'))}</strong>。无论本次淬炼成败，上述祭品均会永久焚毁，可能影响视界仪或阵眼供能。</div>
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
            <span class="nyp-fate-jewel-pill ${inBigPhase || isBigTriggered || isSmallTriggered ? 'is-gold' : 'is-jade'}">${escapeHtml(headerPillTxt)}</span>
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
          <input type="text" class="nyp-fate-inp" data-fate-claim-inp value="${escapeHtml(claimNameDraft)}" placeholder="道侣道号/姓名…" aria-label="道侣道号或姓名" />
          <div data-fate-claim-realm-mount="1"></div>
          <button type="button" class="nyp-fate-btn is-oct-compact is-claim-btn" data-fate-act="claim-manual">立契补录</button>
        </div>
      </div>`;
    }

    bodyEl.innerHTML = `<div class="nyp-fate-modal-wrap${embedded ? ' is-embedded' : ''}">
      ${lingxiStripHtml}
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
          <span class="nyp-fate-tab-compact" aria-hidden="true">破境(${fate.availableBreakthroughDraws || 0})</span>
        </button>
        <button type="button" class="nyp-fate-tab${activeTab === 'strengthen' ? ' is-active' : ''}" data-fate-tab="strengthen" role="tab" aria-selected="${activeTab === 'strengthen' ? 'true' : 'false'}">
          <span class="nyp-fate-tab-top"><span class="nyp-fate-tab-num">贰 · </span><span class="nyp-fate-tab-main">乾坤淬命</span></span>
          <span class="nyp-fate-tab-count is-mob-only">双轨祭炼</span>
          <span class="nyp-fate-tab-compact" aria-hidden="true">淬命</span>
        </button>
        <button type="button" class="nyp-fate-tab${activeTab === 'heart-seal' ? ' is-active' : ''}" data-fate-tab="heart-seal" role="tab" aria-selected="${activeTab === 'heart-seal' ? 'true' : 'false'}">
          <span class="nyp-fate-tab-top"><span class="nyp-fate-tab-num">叁 · </span><span class="nyp-fate-tab-main">红鸾心印</span></span>
          <span class="nyp-fate-tab-count"><span class="nyp-fate-tab-paren">(</span>待启 ${pendingSeals.length}<span class="nyp-fate-tab-paren">)</span></span>
          <span class="nyp-fate-tab-compact" aria-hidden="true">心印(${pendingSeals.length})</span>
        </button>
      </div>
      ${tabPanelHtml}
      ${walletStripHtml}
    </div>`;

    const lxAvatarEl = bodyEl.querySelector('[data-fate-lingxi-avatar="1"]');
    if (lxAvatarEl) {
      bindImgFallbackChain(
        lxAvatarEl,
        resolveLingxiPortraitCandidates(lxComment.form, latestSnap?.settings || null)
      );
    }

    // Mount custom jade dropdown for legacy companion realm selection (zero native select elements)
    const realmMount = bodyEl.querySelector('[data-fate-claim-realm-mount="1"]');
    if (realmMount && doc) {
      realmSelectCtrl = createNypCustomSelect(doc, {
        options: CANONICAL_MAJOR_REALMS.map((r) => ({
          value: r.name,
          label: `${r.name}（${r.world}）`,
        })),
        value: selectedClaimRealm,
        ariaLabel: '道侣当前大境界',
        eventRoot: eventRoot || bodyEl,
        signal: bindSignal,
        onChange: (val) => {
          selectedClaimRealm = val || '凡人';
        },
      });
      realmMount.appendChild(realmSelectCtrl.el);
    }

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

  const patchFurnaceCoreInPlace = () => {
    const fate = lastRenderedFate;
    if (!fate || activeTab !== 'strengthen') return false;
    const coreCard = bodyEl.querySelector('.nyp-fate-col-core');
    if (!coreCard) return false;
    const regularTargets = Array.isArray(fate.regularTargets) ? fate.regularTargets : [];
    const pluginDrivingSet = new Set(Array.isArray(fate.pluginDrivingFortunes) ? fate.pluginDrivingFortunes : []);
    const secondedSet = new Set(Array.isArray(fate.secondedFortunes) ? fate.secondedFortunes : []);
    const furnace = fate.furnaceState || {
      pity: 0,
      smallPity: FURNACE_SMALL_PITY,
      bigPity: FURNACE_BIG_PITY,
      smallPityBonus: FURNACE_SMALL_PITY_BONUS,
      guaranteed: false,
    };
    const pullPreview = computeFodderPullPreview(Array.from(selectedFodders), furnace);
    const activeTargetObj = regularTargets.find((t) => t.name === selectedTargetName) || null;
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
    const ctaSuffix = isBigTriggered ? '（大保底）' : isSmallTriggered ? '（小保底）' : '';

    const headPill = coreCard.querySelector('.is-core-head .nyp-fate-jewel-pill');
    if (headPill) {
      const goldTone = inBigPhase || isBigTriggered || isSmallTriggered;
      headPill.classList.toggle('is-gold', goldTone);
      headPill.classList.toggle('is-jade', !goldTone);
    }
    const dial = coreCard.querySelector('.nyp-fate-bagua-dial');
    if (dial) {
      dial.classList.toggle('is-guaranteed', inBigPhase || isBigTriggered);
      dial.classList.toggle('is-boiling', !(inBigPhase || isBigTriggered) && isSmallTriggered);
      dial.setAttribute('aria-label', `祭炼成算 ${dialMainTxt} ${dialSubTxt}`);
    }
    const arc = coreCard.querySelector('.nyp-fate-bagua-arc');
    if (arc) arc.setAttribute('stroke-dasharray', `${dialPct} 100`);
    const pctEl = coreCard.querySelector('.nyp-fate-bagua-pct');
    if (pctEl) pctEl.textContent = dialMainTxt;
    const lblEl = coreCard.querySelector('.nyp-fate-bagua-lbl');
    if (lblEl) lblEl.textContent = dialSubTxt;
    const prevLine = coreCard.querySelector('.nyp-fate-preview-line strong');
    if (prevLine) prevLine.textContent = activeTargetObj?.nextPreviewLabel || '择取凡品本命查看';
    const prevSub = coreCard.querySelector('.nyp-fate-preview-sub');
    if (prevSub) {
      prevSub.innerHTML = `已选 <strong>${pullPreview.totalCount}</strong> 枚（凡×${pullPreview.normalCount} · 真×${pullPreview.trueCount}，+${pullPreview.totalPulls}抽） · <strong>${escapeHtml(pityDetailTxt)}</strong>`;
    }
    const prevHint = coreCard.querySelector('.nyp-fate-preview-hint');
    if (prevHint) prevHint.textContent = overflowWarnTxt;
    const runBtn = coreCard.querySelector('[data-fate-act="run-strengthen"]');
    if (runBtn) {
      runBtn.textContent = `✦ 启炉淬命 · ${pullPreview.finalRate}%${ctaSuffix}`;
      runBtn.disabled = Boolean(busyAction || pendingFodderKey || !selectedTargetName || pullPreview.totalCount === 0);
    }
    const segTargetSub = bodyEl.querySelector('[data-fate-furnace-seg="target"] .nyp-fate-seg-sub');
    if (segTargetSub) segTargetSub.textContent = activeTargetObj ? activeTargetObj.name : '未择定';
    const segFodderSub = bodyEl.querySelector('[data-fate-furnace-seg="fodder"] .nyp-fate-seg-sub');
    if (segFodderSub) segFodderSub.textContent = `已选${pullPreview.totalCount}枚 · ${pullPreview.finalRate}%`;
    if (!pendingFodderKey) {
      bodyEl.querySelector('.nyp-fate-confirm-box.is-danger')?.remove();
    }
    const selectedProtectedFodders = Array.from(selectedFodders).filter(
      (n) => pluginDrivingSet.has(n) || secondedSet.has(n)
    );
    const lxComment = buildLingxiFateComment({
      activeTab,
      fate,
      lingxiState: lastRenderedPf?.lingxi || null,
      selectedProtectedFodders,
      activeSeal: null,
    });
    const lxEl = bodyEl.querySelector('[data-fate-lingxi-comment="1"]');
    if (lxEl) lxEl.textContent = lxComment.text;
    if (typeof onTabChange === 'function') {
      try {
        onTabChange(activeTab, {
          comment: lxComment,
          fate,
          lingxiState: lastRenderedPf?.lingxi || null,
          selectedProtectedFodders,
          activeSeal: null,
        });
      } catch (err) {
        console.warn('[fateWorkbenchModal] onTabChange callback warning:', err);
      }
    }
    return true;
  };

  renderContent();

  bodyEl.addEventListener(
    'keydown',
    (ev) => {
      if (ev.isComposing || ev.keyCode === 229) return;
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      const steleEl = ev.target?.closest?.('[role="button"][data-fate-diff]');
      if (!steleEl || steleEl.getAttribute('aria-disabled') === 'true') return;
      ev.preventDefault();
      steleEl.click();
    },
    { signal: bindSignal }
  );

  bodyEl.addEventListener(
    'click',
    async (ev) => {
      const targetEl = ev.target?.closest?.('button, [data-fate-diff]');
      if (!targetEl || targetEl.disabled || targetEl.getAttribute('aria-disabled') === 'true') return;
      if (targetEl.closest?.('[data-nyp-custom-select="1"]')) return;
      ev.stopPropagation();

      const tabAttr = targetEl.getAttribute('data-fate-tab');
      if (tabAttr && validTabs.includes(tabAttr)) {
        activeTab = tabAttr;
        pendingFodderKey = '';
        renderContent({ resetScroll: !embedded, reuseCache: true });
        return;
      }

      const furnaceSegAttr = targetEl.getAttribute('data-fate-furnace-seg');
      if (furnaceSegAttr === 'target' || furnaceSegAttr === 'fodder') {
        mobileFurnacePane = furnaceSegAttr;
        const layout = bodyEl.querySelector('.nyp-fate-furnace-layout');
        if (layout) {
          layout.setAttribute('data-mobile-pane', mobileFurnacePane);
          bodyEl.querySelectorAll('[data-fate-furnace-seg]').forEach((btn) => {
            const active = btn.getAttribute('data-fate-furnace-seg') === mobileFurnacePane;
            btn.classList.toggle('is-active', active);
            btn.setAttribute('aria-selected', active ? 'true' : 'false');
          });
        } else {
          renderContent({ reuseCache: true });
        }
        return;
      }

      const diffAttr = targetEl.getAttribute('data-fate-diff');
      if (diffAttr) {
        const curFate = lastRenderedFate || readLatestFateState();
        if (curFate && canUpgradeDifficulty(curFate.difficulty, diffAttr)) {
          pendingDiffUpgrade = diffAttr;
          renderContent({ reuseCache: true });
        }
        return;
      }

      const targetFortuneAttr = targetEl.getAttribute('data-fate-target');
      if (targetFortuneAttr) {
        selectedTargetName = targetFortuneAttr;
        selectedFodders.delete(targetFortuneAttr);
        pendingFodderKey = '';
        const fate = lastRenderedFate;
        const fodderListEl = bodyEl.querySelector('.nyp-fate-col-fodder .nyp-fate-list');
        if (fate && fodderListEl) {
          bodyEl.querySelectorAll('[data-fate-target]').forEach((btn) => {
            btn.classList.toggle('is-selected', btn.getAttribute('data-fate-target') === selectedTargetName);
          });
          const regularTargets = Array.isArray(fate.regularTargets) ? fate.regularTargets : [];
          const activeTargetObj = regularTargets.find((t) => t.name === selectedTargetName) || null;
          const pluginDrivingSet = new Set(Array.isArray(fate.pluginDrivingFortunes) ? fate.pluginDrivingFortunes : []);
          const secondedSet = new Set(Array.isArray(fate.secondedFortunes) ? fate.secondedFortunes : []);
          const fodderCandidates = regularTargets.filter((t) => t.name !== selectedTargetName);
          fodderListEl.innerHTML =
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
                          ${isSeconded ? '<span class="nyp-fate-core-lock" title="此气运正在阵眼借调供能，献祭前将二次确认">🔒借调</span>' : ''}
                          ${isPluginCore ? '<span class="nyp-fate-core-lock" title="此词条驱动魔眼核心视界仪或独立面板，献祭前将二次确认">🔒核心</span>' : ''}
                          <span class="nyp-fate-jewel-pill ${isTrue ? 'is-violet' : 'is-jade'}" title="${isTrue ? '基础成算 +15%，推进 3 抽保底水位' : '基础成算 +5%，推进 1 抽保底水位'}">${isTrue ? '真命 +15%' : '凡命 +5%'}</span>
                        </span>
                      </div>
                    </button>`;
                  })
                  .join('');
          const pathHost = bodyEl.querySelector('.nyp-fate-core-meta .nyp-fate-path-track, .nyp-fate-core-meta .nyp-fate-path-empty');
          if (pathHost && activeTargetObj) {
            const curLv = Math.max(0, Number(activeTargetObj.level || 0));
            const steps = activeTargetObj.hasCanonicalTruePair
              ? ['凡品', '+1', '+2', activeTargetObj.canonicalTrueName || `真·${String(activeTargetObj.baseName || activeTargetObj.name || '').replace(/\+\d+$/, '')}`]
              : ['凡品', ...Array.from({ length: Math.max(1, Math.min(5, Number(activeTargetObj.maxLevel || 5))) }, (_, i) => `+${i + 1}`)];
            pathHost.outerHTML = `<div class="nyp-fate-path-track">${steps
              .map((lbl, idx) => {
                const cls = idx === curLv ? 'is-current' : idx < curLv ? 'is-passed' : (activeTargetObj.hasCanonicalTruePair && idx === 3 ? 'is-true-goal' : '');
                return `<span class="nyp-fate-path-node ${cls}" title="${escapeHtml(lbl)}">${escapeHtml(lbl)}</span>${idx < steps.length - 1 ? '<span class="nyp-fate-path-sep" aria-hidden="true">➔</span>' : ''}`;
              })
              .join('')}</div>`;
          }
          if (!patchFurnaceCoreInPlace()) renderContent({ reuseCache: true });
        } else {
          renderContent({ reuseCache: true });
        }
        return;
      }

      const fodderAttr = targetEl.getAttribute('data-fate-fodder');
      if (fodderAttr) {
        const willSelect = !selectedFodders.has(fodderAttr);
        if (willSelect) selectedFodders.add(fodderAttr);
        else selectedFodders.delete(fodderAttr);
        pendingFodderKey = '';
        targetEl.classList.toggle('is-selected', willSelect);
        targetEl.querySelector('.nyp-fate-chk')?.classList.toggle('is-checked', willSelect);
        if (!patchFurnaceCoreInPlace()) renderContent({ reuseCache: true });
        return;
      }

      const sealIdAttr = targetEl.getAttribute('data-fate-seal-id');
      if (sealIdAttr) {
        selectedSealId = sealIdAttr;
        renderContent({ reuseCache: true });
        return;
      }

      const sealActionAttr = targetEl.getAttribute('data-fate-seal-action');
      if (sealActionAttr === 'draw' || sealActionAttr === 'strengthen') {
        selectedSealAction = sealActionAttr;
        renderContent({ reuseCache: true });
        return;
      }

      const sealTargetAttr = targetEl.getAttribute('data-fate-seal-target');
      if (sealTargetAttr) {
        selectedSealTarget = sealTargetAttr;
        const runSealBtn = bodyEl.querySelector('[data-fate-act="run-heart-seal"]');
        const activeSeal = (lastRenderedFate?.pendingSeals || []).find((s) => s.id === selectedSealId);
        if (runSealBtn && activeSeal) {
          bodyEl.querySelectorAll('[data-fate-seal-target]').forEach((btn) => {
            btn.classList.toggle('is-selected', btn.getAttribute('data-fate-seal-target') === selectedSealTarget);
          });
          runSealBtn.textContent = `♡ 启封同心印 · 免祭强化「${selectedSealTarget}」 (${activeSeal.successRate}%)`;
          runSealBtn.disabled = Boolean(busyAction || !selectedSealTarget);
        } else {
          renderContent({ reuseCache: true });
        }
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
        const res = hostAdapter?.upgradeDifficulty?.(nextTier);
        resultBanner = res?.ok
          ? {
              tone: 'ok',
              text: `天道难度已单向升阶至「${res.difficulty}」，主对话规则与真气运出率已同步生效。`,
            }
          : { tone: 'error', text: res?.reason || '调整难度失败' };
        if (typeof refresh === 'function') {
          await refresh(false, { bypassFocusGuard: true, preserveFateModal: true });
        }
        renderContent();
        return;
      }
      if (act === 'toggle-heavy-ero') {
        const curFate = readLatestFateState();
        const nextVal = !Boolean(curFate?.includeHeavyEro);
        const res = hostAdapter?.setHeavyEroEnabled?.(nextVal);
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
        const res = hostAdapter?.generateBreakthroughTriple?.({ forceReroll });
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
        const opSnap = readLatestSnap();
        const opFate = readLatestFateState(opSnap);
        const opPf = readLatestParallel(opSnap);
        const opTarget = captureFateOperationTarget({
          chatId: opFate?.chatId || opPf?.chatId || '',
          pf: opPf,
          opKind: 'breakthrough-draw',
        });
        busyAction = true;
        renderContent();
        try {
          const chosenName =
            act === 'pick-triple' ? targetEl.getAttribute('data-choice-name') || '' : '';
          const res = await hostAdapter?.executeBreakthroughDraw?.({ chosenName, opId: opTarget.opId });
          if (res?.ok) {
            // F07: Use the exact committed operation result & original target — NEVER re-read live chat after await!
            const targetToUse = res.target && typeof res.target === 'object' ? { ...opTarget, ...res.target } : opTarget;
            const mirrorToSync = buildParallelFateLedgerMirror(res.fateState || opFate);
            const livePfAfter = readLatestParallel(readLatestSnap());
            const liveMatch = verifyFateOperationTarget(targetToUse, {
              pf: livePfAfter,
              liveChatId: livePfAfter?.chatId || '',
            });
            if (bindSignal.aborted || !liveMatch.ok) {
              pendingMirrorSync = buildPendingMirrorSync({
                target: targetToUse,
                mirror: mirrorToSync,
                completedSteps: ['card_updated', 'ledger_saved'],
              });
              if (!bindSignal.aborted) {
                resultBanner = {
                  tone: 'warn',
                  text: `✦ 破境获得「${res.drawnFortune?.name || ''}」已结算，但等待期间聊天或分支已切换，未向新目标同步账本（切回原目标后可重试同步）。`,
                  canRetryMirrorSync: true,
                };
              }
            } else {
              const syncRes = await syncFateLedgerToParallelFloor({
                fateState: res.fateState || opFate,
                parallelFloorState: opPf,
                hostAdapter,
                mirrorOverride: mirrorToSync,
                target: targetToUse,
              });
              if (!syncRes?.ok) {
                pendingMirrorSync =
                  syncRes?.pendingSyncMirror ||
                  buildPendingMirrorSync({
                    target: targetToUse,
                    mirror: mirrorToSync,
                    completedSteps: ['card_updated', 'ledger_saved'],
                  });
                resultBanner = {
                  tone: 'warn',
                  text: `✦ 破境获得「${res.drawnFortune?.name || ''}」已结算，但当层平行账本同步未确认（${syncRes?.reason || '可单独重试同步'}）。`,
                  canRetryMirrorSync: true,
                };
              } else {
                pendingMirrorSync = null;
                resultBanner = { tone: 'ok', text: `✦ 破境造化已成：获得「${res.drawnFortune?.name || ''}」！` };
              }
            }
          } else {
            resultBanner = { tone: 'error', text: res?.reason || '破境抽取失败' };
          }
          if (!bindSignal.aborted && typeof refresh === 'function') {
            await refresh(true, { bypassFocusGuard: true, preserveFateModal: true });
          }
        } catch (err) {
          console.warn('[fateWorkbenchModal] breakthrough draw failed:', err);
          if (!bindSignal.aborted) {
            resultBanner = { tone: 'error', text: err?.message || '破境抽取异常' };
          }
        } finally {
          busyAction = false;
          if (!bindSignal.aborted) renderContent();
        }
        return;
      }
      if (act === 'retry-sync-mirror') {
        if (!pendingMirrorSync) return;
        const curSnap = readLatestSnap();
        const curFate = readLatestFateState(curSnap);
        const curPf = readLatestParallel(curSnap);
        const retryCheck = canApplyPendingMirrorSync(pendingMirrorSync, {
          pf: curPf,
          liveChatId: curPf?.chatId || curFate?.chatId || '',
        });
        if (!retryCheck.ok) {
          resultBanner = {
            tone: 'warn',
            text: `无法重试同步：${retryCheck.reason}（请切回原聊天/分支后再重试，未重复抽取或扣费）`,
            canRetryMirrorSync: true,
          };
          renderContent();
          return;
        }
        busyAction = true;
        renderContent();
        try {
          const syncRes = await syncFateLedgerToParallelFloor({
            fateState: curFate,
            parallelFloorState: curPf,
            hostAdapter,
            mirrorOverride: pendingMirrorSync,
            target: pendingMirrorSync.target,
          });
          if (syncRes?.ok) {
            pendingMirrorSync = null;
            resultBanner = { tone: 'ok', text: '✦ 当层平行楼层造化账本已恢复同步（未重复抽取或消耗祭材）。' };
          } else {
            pendingMirrorSync = syncRes?.pendingSyncMirror || pendingMirrorSync;
            resultBanner = {
              tone: 'warn',
              text: `平行楼层账本同步仍未确认：${syncRes?.reason || '请稍后再试'}`,
              canRetryMirrorSync: true,
            };
          }
        } finally {
          busyAction = false;
          if (!bindSignal.aborted) renderContent();
        }
        return;
      }
      if (act === 'cancel-strengthen') {
        pendingFodderKey = '';
        renderContent();
        return;
      }
      if (act === 'run-strengthen' || act === 'confirm-strengthen') {
        const opSnap = readLatestSnap();
        const curFate = readLatestFateState(opSnap);
        const opPf = readLatestParallel(opSnap);
        const protectedSet = new Set([
          ...(curFate?.pluginDrivingFortunes || []),
          ...(curFate?.secondedFortunes || []),
        ]);
        const fodderArr = Array.from(selectedFodders);
        const protectedNames = fodderArr.filter((name) => protectedSet.has(name));
        const confirmationKey = JSON.stringify([
          curFate?.chatId,
          selectedTargetName,
          fodderArr,
          protectedNames,
        ]);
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
        const opTarget = captureFateOperationTarget({
          chatId: curFate?.chatId || opPf?.chatId || '',
          pf: opPf,
          opKind: 'regular-strengthen',
        });
        busyAction = true;
        renderContent();
        try {
          const res = await hostAdapter?.executeRegularStrengthen?.({
            targetName: selectedTargetName,
            fodderNames: fodderArr,
            confirmedProtectedFodders: act === 'confirm-strengthen' ? protectedNames : [],
            opId: opTarget.opId,
          });
          selectedFodders.clear();
          if (res?.ok) {
            const targetToUse = res.target && typeof res.target === 'object' ? { ...opTarget, ...res.target } : opTarget;
            const mirrorToSync = buildParallelFateLedgerMirror(res.fateState || curFate);
            const livePfAfter = readLatestParallel(readLatestSnap());
            const liveMatch = verifyFateOperationTarget(targetToUse, {
              pf: livePfAfter,
              liveChatId: livePfAfter?.chatId || '',
            });
            if (bindSignal.aborted || !liveMatch.ok) {
              pendingMirrorSync = buildPendingMirrorSync({
                target: targetToUse,
                mirror: mirrorToSync,
                completedSteps: ['card_updated', 'ledger_saved'],
              });
              if (!bindSignal.aborted) {
                resultBanner = {
                  tone: 'warn',
                  text: `${res.summary || '祭炼结算完成'}（等待期间聊天或分支已切换，未向新目标同步账本；切回原目标后可重试同步）`,
                  canRetryMirrorSync: true,
                };
              }
            } else {
              const syncRes = await syncFateLedgerToParallelFloor({
                fateState: res.fateState || curFate,
                parallelFloorState: opPf,
                hostAdapter,
                mirrorOverride: mirrorToSync,
                target: targetToUse,
              });
              if (!syncRes?.ok) {
                pendingMirrorSync =
                  syncRes?.pendingSyncMirror ||
                  buildPendingMirrorSync({
                    target: targetToUse,
                    mirror: mirrorToSync,
                    completedSteps: ['card_updated', 'ledger_saved'],
                  });
                resultBanner = {
                  tone: 'warn',
                  text: `${res.summary || '祭炼结算完成'}（当层平行账本同步未确认：${syncRes?.reason || '可单独重试同步'}）`,
                  canRetryMirrorSync: true,
                };
              } else {
                pendingMirrorSync = null;
                resultBanner = { tone: res.succeeded ? 'ok' : 'warn', text: res.summary || '祭炼结算完成' };
              }
            }
          } else {
            resultBanner = { tone: 'error', text: res?.reason || '气运祭炼失败' };
          }
          if (!bindSignal.aborted && typeof refresh === 'function') {
            await refresh(true, { bypassFocusGuard: true, preserveFateModal: true });
          }
        } catch (err) {
          console.warn('[fateWorkbenchModal] regular strengthen failed:', err);
          if (!bindSignal.aborted) {
            resultBanner = { tone: 'error', text: err?.message || '气运祭炼异常' };
          }
        } finally {
          busyAction = false;
          if (!bindSignal.aborted) renderContent();
        }
        return;
      }
      if (act === 'run-heart-seal') {
        const opSnap = readLatestSnap();
        const opFate = readLatestFateState(opSnap);
        const opPf = readLatestParallel(opSnap);
        const opTarget = captureFateOperationTarget({
          chatId: opFate?.chatId || opPf?.chatId || '',
          pf: opPf,
          opKind: 'heart-seal',
        });
        busyAction = true;
        renderContent();
        try {
          const res = await hostAdapter?.executeHeartSealAction?.({
            sealId: selectedSealId,
            action: selectedSealAction,
            targetName: selectedSealAction === 'strengthen' ? selectedSealTarget : '',
            opId: opTarget.opId,
          });
          if (!bindSignal.aborted) {
            resultBanner = res?.ok
              ? { tone: res.succeeded ? 'ok' : 'warn', text: res.summary || '红鸾心印启封完成' }
              : { tone: 'error', text: res?.reason || '红鸾心印启封失败' };
            if (typeof refresh === 'function') {
              await refresh(true, { bypassFocusGuard: true, preserveFateModal: true });
            }
          }
        } catch (err) {
          console.warn('[fateWorkbenchModal] heart seal execution failed:', err);
          if (!bindSignal.aborted) {
            resultBanner = { tone: 'error', text: err?.message || '红鸾心印启封异常' };
          }
        } finally {
          busyAction = false;
          if (!bindSignal.aborted) renderContent();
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
            : String(realmSelectCtrl?.getValue?.() || selectedClaimRealm || '凡人');
        const res = hostAdapter?.manualClaimCompanionSeal?.(cName, cRealm);
        if (res?.ok) claimNameDraft = '';
        resultBanner = res?.ok
          ? {
              tone: 'ok',
              text: `已补录「${res.seal?.charName || cName}」第 ${res.seal?.orderIndex || 1} 枚红鸾心印（成算 ${res.seal?.successRate || 15}%）。`,
            }
          : { tone: 'error', text: res?.reason || '补录心印失败' };
        if (typeof refresh === 'function') {
          await refresh(false, { bypassFocusGuard: true, preserveFateModal: true });
        }
        renderContent();
      }
    },
    { signal: bindSignal }
  );

  return {
    refresh: () => renderContent(),
    setTab: (tabKey) => {
      if (validTabs.includes(tabKey) && tabKey !== activeTab) {
        activeTab = tabKey;
        pendingFodderKey = '';
        renderContent({ resetScroll: !embedded });
      }
    },
    getActiveTab: () => activeTab,
    destroy: () => {
      localCtrl.abort();
      realmSelectCtrl?.destroy?.();
      realmSelectCtrl = null;
    },
  };
}

/**
 * Mounts the full Fate Workbench inline inside `containerEl` (used by `灵汐·天命造化台` Tab 1 `壹·天命问道`)
 * without an outer modal mask, responsive down to `239px` via container width observation.
 */
export function mountEmbeddedFateWorkbenchPane(
  containerEl,
  {
    shell = null,
    wrap = null,
    snap = null,
    hostAdapter = null,
    refresh = null,
    initialTab = 'draw',
    onTabChange = null,
    showLingxiStrip = false,
    signal = null,
  } = {}
) {
  if (!containerEl) return null;
  if (typeof containerEl.__nypEmbeddedFateDestroy === 'function') {
    try {
      containerEl.__nypEmbeddedFateDestroy();
    } catch (err) {
      console.warn('[fateWorkbenchModal] prior embedded cleanup warning:', err);
    }
  }

  containerEl.classList.add('nyp-fate-embedded-host');
  containerEl.setAttribute('data-fate-embedded-pane', '1');

  let lastNarrow = null;
  let lastCompactEmbed = null;
  const syncCompactMode = () => {
    const hostMobile = Boolean(
      wrap?.classList?.contains('is-mobile-mode') ||
        shell?.querySelector?.('.nyp-hud-scroll')?.classList?.contains('is-mobile-mode')
    );
    const width = Number(containerEl.clientWidth) || 0;
    const isNarrow = hostMobile || width === 0 || width < 480;
    const isCompactEmbed = hostMobile || width === 0 || width < 460;
    if (isNarrow === lastNarrow && isCompactEmbed === lastCompactEmbed) return;
    lastNarrow = isNarrow;
    lastCompactEmbed = isCompactEmbed;
    containerEl.classList.toggle('is-mobile-mode', isNarrow);
    containerEl.classList.toggle('is-desktop-mode', !isNarrow);
    containerEl.classList.toggle('is-compact-embed', isCompactEmbed);
  };
  syncCompactMode();

  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(syncCompactMode) : null;
  if (ro) ro.observe(containerEl);

  const ctrl = mountFateWorkbenchBody(containerEl, {
    eventRoot: shell || containerEl,
    snap,
    hostAdapter,
    refresh,
    initialTab,
    showLingxiStrip,
    embedded: true,
    onTabChange,
    signal,
  });

  const destroy = () => {
    ro?.disconnect?.();
    ctrl.destroy();
    if (containerEl.__nypEmbeddedFateDestroy === destroy) {
      delete containerEl.__nypEmbeddedFateDestroy;
    }
  };
  containerEl.__nypEmbeddedFateDestroy = destroy;

  return {
    refresh: () => {
      syncCompactMode();
      ctrl.refresh();
    },
    setTab: ctrl.setTab,
    getActiveTab: ctrl.getActiveTab,
    destroy,
  };
}

/**
 * Closes any open `✦ 天命造化台` workbench modal inside `shell`.
 */
export function closeFateWorkbenchModal(shell, { closeSubModal } = {}) {
  if (!shell) return;
  const masks = Array.from(shell.querySelectorAll('[data-fate-workbench-modal="1"]'));
  for (const mask of masks) {
    const id = mask.getAttribute('data-submodal-id');
    if (id && typeof closeSubModal === 'function') {
      closeSubModal({ id });
    }
    if (typeof mask.__nypFateCleanup === 'function') {
      try {
        mask.__nypFateCleanup();
      } catch (err) {
        console.warn('[fateWorkbenchModal] cleanup failed:', err);
      }
    }
    mask.remove();
  }
}

/**
 * Opens the full upgraded `✦ 天命造化台` workbench modal inside Shadow DOM `shell`.
 */
export function openFateWorkbenchModal({
  shell,
  wrap,
  snap,
  hostAdapter,
  refresh,
  initialTab = 'draw',
  subModalStack = null,
  closeSubModal = null,
} = {}) {
  if (!shell) return null;
  const doc = shell.ownerDocument || (typeof document !== 'undefined' ? document : null);
  if (!doc) return null;

  const prevFocus = doc.activeElement || shell.getRootNode?.()?.activeElement || null;
  const openFate =
    (typeof hostAdapter?.getFateState === 'function' ? hostAdapter.getFateState() : null) ||
    hostAdapter?.getSnapshot?.()?.fateState ||
    snap?.fateState ||
    null;

  // Close any pre-existing workbench modal first
  closeFateWorkbenchModal(shell, { closeSubModal });
  wrap?.__nypCancelFlip?.();

  const scrollHost = shell.querySelector('.nyp-hud-scroll') || shell;
  const isMobileNow = Boolean(
    scrollHost.classList.contains('is-mobile-mode') || wrap?.classList?.contains('is-mobile-mode')
  );

  modalSeq += 1;
  const modalId = `fate_wb_${modalSeq}`;
  const titleText = '✦ 天命造化台 · 天道命格枢机';

  const mask = doc.createElement('div');
  mask.className = `nyp-widget-submodal-mask${isMobileNow ? ' is-mobile-mode' : ' is-desktop-mode'}`;
  mask.setAttribute('data-widget-submodal', 'fate-progression');
  mask.setAttribute('data-fate-workbench-modal', '1');
  mask.setAttribute('data-submodal-depth', '1');
  mask.setAttribute('data-submodal-id', modalId);
  mask.innerHTML = `<div class="nyp-widget-submodal-card" role="dialog" aria-modal="true" aria-label="${escapeHtml(titleText)}">
    <div class="nyp-widget-submodal-head">
      <span class="nyp-widget-submodal-title">${escapeHtml(titleText)}</span>
      <button type="button" class="nyp-widget-submodal-close" data-submodal-close="1" aria-label="关闭天命造化台">关闭 ✕</button>
    </div>
    <div class="nyp-widget-submodal-body"></div>
  </div>`;

  const bodyEl = mask.querySelector('.nyp-widget-submodal-body');
  const modalCtrl = new AbortController();
  const { signal } = modalCtrl;

  const bodyHandle = mountFateWorkbenchBody(bodyEl, {
    eventRoot: mask,
    snap,
    hostAdapter,
    refresh,
    initialTab,
    showLingxiStrip: true,
    embedded: false,
    signal,
  });

  const syncFateHibernating = (opening) => {
    const liveWrap = shell.querySelector('.nyp-wrap') || wrap;
    if (!liveWrap) return;
    if (opening) {
      liveWrap.classList.add('is-hibernating');
    } else {
      const hasOtherModal = Boolean(
        shell.querySelector('.nyp-shub-mask[data-nyp-settings-hub-root="1"], .nyp-widget-submodal-mask')
      );
      if (!hasOtherModal) liveWrap.classList.remove('is-hibernating');
    }
  };

  const closeSelf = () => {
    modalCtrl.abort();
    bodyHandle.destroy();
    if (Array.isArray(subModalStack)) {
      const idx = subModalStack.findIndex((item) => item?.id === modalId);
      if (idx >= 0) subModalStack.splice(idx, 1);
    }
    mask.remove();
    syncFateHibernating(false);
    if (prevFocus && typeof prevFocus.focus === 'function') {
      try {
        prevFocus.focus();
      } catch (err) {
        console.warn('[fateWorkbenchModal] focus restore failed:', err);
      }
    }
  };
  mask.__nypFateCleanup = () => {
    modalCtrl.abort();
    bodyHandle.destroy();
    syncFateHibernating(false);
  };

  const onShellKeydown = (ev) => {
    if (ev.isComposing || ev.keyCode === 229) return;
    if (ev.key === 'Escape' && mask.isConnected) {
      ev.preventDefault();
      ev.stopPropagation();
      ev.stopImmediatePropagation?.();
      closeSelf();
    }
  };
  shell.addEventListener('keydown', onShellKeydown, { capture: true, signal });

  mask.addEventListener(
    'click',
    (ev) => {
      ev.stopPropagation();
      if (ev.target === mask || ev.target?.closest?.('[data-submodal-close="1"]')) {
        closeSelf();
      }
    },
    { signal }
  );

  scrollHost.appendChild(mask);
  syncFateHibernating(true);
  if (Array.isArray(subModalStack)) {
    subModalStack.push({
      id: modalId,
      widgetId: 'fate-progression',
      chatId: String(openFate?.chatId || ''),
      maskEl: mask,
      onClose: () => {
        modalCtrl.abort();
        bodyHandle.destroy();
      },
      stacked: false,
    });
  }

  return {
    id: modalId,
    maskEl: mask,
    close: closeSelf,
    refresh: bodyHandle.refresh,
  };
}
