import { L2_WIDGET_LAZY_MANIFEST } from './l2Widgets/index.js';
import { previewBattle571 } from '../core/s012Protocol.js';
import { createFortuneSession, snapshotAccess } from './fortuneSession.js';
import { readFortuneView, visibleSidecar } from './fortuneView.js';
import { bindFortunePanel } from './fortunePanel.js';
import { invalidateFortuneActions, getL2Widget, getL2WidgetDebugForceUnlock,
  listL2Widgets, resolveWidgetAccess } from './l2WidgetRegistry.js';
import { makeHudBadgeDescriptor, bindHudReadView } from './hudReadView.js';
import { liveWidgetAccess, restrictedWidget } from './l2WidgetAccess.js';
import { orderLazyWidgetTabs } from '../core/l2WidgetLazyLoader.js';
import { getParallelFloorStateForStat } from '../core/parallelFloorStore.js';
import { capturePointer, disposeWidget, releasePointer, runCleanup, warnOnce } from '../core/runtimeGuards.js';
import { bindHudTabs } from './hudTabs.js';
import { releaseHudSheet } from './hudSheet.js';
import { bindOrbitPortraits } from './hudPortraits.js';
import { warmDetails } from './hudWarmup.js';
import { bindLingxiWhisperDrawer } from './nypRefinedKit.js';
import { mountEmbeddedFateWorkbenchPane, openFateWorkbenchModal } from './fateWorkbenchModal.js';

export { capturePointer, disposeWidget, releasePointer, runCleanup, warnOnce };

let settingsHubModulePromise = null;
function loadSettingsHubModule() {
  if (!settingsHubModulePromise) {
    settingsHubModulePromise = import('./settingsHubPopover.js').catch((err) => {
      settingsHubModulePromise = null;
      throw err;
    });
  }
  return settingsHubModulePromise;
}

const hudState = new WeakMap();
const tabOrder = new WeakMap();

export function getUnlockedL2Widgets(side, stat, opts = {}) {
  const tabs = [];
  const options = { ...opts, side };
  const debug = getL2WidgetDebugForceUnlock();
  for (const widget of listL2Widgets({ side })) {
    if (resolveWidgetAccess(widget, stat, options).panel) {
      tabs.push(makeHudBadgeDescriptor(widget, stat));
    } else if (debug && liveWidgetAccess(widget, stat, options, true, true).panel) {
      // No private badges, actions or fabricated inventory for a preview.
      tabs.push({ ...widget, title: widget.title + '（预览）', getBadge: undefined });
    }
  }
  return orderLazyWidgetTabs(tabs, tabOrder.get(stat) || L2_WIDGET_LAZY_MANIFEST);
}

// Filter the editor view, not the stored overrides. A disabled descriptor
// remains configurable once its own keys and subject qualify again.
export function visibleWidgetOptions(host, options) {
  const stat = host.getSnapshot?.()?.statData;
  const selected = snapshotAccess(stat)?.selected;
  return (options || []).filter(option => {
    const id = typeof option === 'string' ? option : option?.id;
    if (!restrictedWidget(id)) return true;
    const widget = getL2Widget(id);
    if (!widget) return false;
    const eligible = (side, charName) => liveWidgetAccess({ ...widget, enabled:true }, stat, {side, charName}, true).panel;
    return eligible('user') || (selected && eligible('char', selected));
  });
}

// Hiding the drawer alone leaves editors, listeners and private rows in its
// shadow tree. Dispose them on a card switch without persisting a preference.
export function clearInactiveHud(root, closeDrawer, unmountWidgets) {
  if (!root?.firstChild) return;
  closeDrawer(false);
  unmountWidgets();
  root.querySelector('.nyp-wrap')?.__nypDestroy?.();
  root.replaceChildren();
  releaseHudSheet(root);
}

export function prepareHudSnapshot(host, memory, closeSettings, force = false) {
  const snap = host.readHudSnapshot?.(force) ?? host.getSnapshot();
  let state = hudState.get(host);
  if (!state) {
    state = { revision: 0 };
    hudState.set(host, state);
  }
  const stat = snap.statData || {};
  let binding = snapshotAccess(stat);
  // Embedded hosts do not all implement a consent store. Keep one per
  // adapter instance, never a module-wide "current character".
  if (!binding || state.local) {
    state.local ??= createFortuneSession(invalidateFortuneActions);
    binding = state.local.attach(stat, {
      chatId: snap.fateState?.chatId || snap.chatId, floor: snap.floorId, swipe: snap.swipeId,
      isDaoyuan: snap.activeOnDaoyuan === true && snap.settings?.enabled !== false, inScene: snap.sidecarData?.在场,
    });
  }
  const view = readFortuneView(stat, { side: 'user' });
  bindHudReadView(view.stat, snap);
  tabOrder.set(view.stat, host.getEffectiveL2LazyManifest?.() ?? L2_WIDGET_LAZY_MANIFEST);
  const selection = JSON.stringify([binding.revision, binding.swipe,
    [...view.records, ...view.shadowed].map(e => [e.name, e.route?.id, e.use, e.pressure, e.effect, e.suppressed])]);
  const accessChanged = state.sessionId !== binding.sessionId || state.selection !== selection;
  const debug = getL2WidgetDebugForceUnlock();
  const debugChanged = state.debug !== debug;
  state.debug = debug;
  if (memory && state.sessionId && accessChanged) {
    closeSettings?.();
    const changedChat = state.sessionId !== binding.sessionId;
    const visible = new Set(view.records.filter(e => !e.suppressed).map(e => e.name));
    if (changedChat) {
      memory.activeCharKey = memory.activeCharName = '';
      memory.qyFilter = memory.leftL1PresenceFilter = 'all';
      memory.restrictedFoldOpen = memory.jadeSpiritFoldOpen = false;
    }
    if (changedChat || !visible.has(memory.activeSysFortune)) memory.activeSysFortune = '';
    for (const name of memory.openQyKeys) if (changedChat || !visible.has(name)) memory.openQyKeys.delete(name);
    memory.activeVisionByChar = {};
    if (changedChat || !binding.permission) memory.activeUserL2Tab = 'qiyun';
  }
  state.selection = selection;
  state.sessionId = binding.sessionId;
  return {
    ...snap, statData: view.stat, sidecarData: visibleSidecar(stat, snap.sidecarData),
    fortuneView: view, accessChanged: accessChanged || debugChanged, hudState: state,
  };
}

// Only an opaque revision belongs in the DOM, never a serialized inventory.
export function hudRevision(snap, signature) {
  const state = snap.hudState;
  if (snap.accessChanged || state.signature !== signature) {
    state.signature = signature;
    state.revision++;
  }
  return String(state.revision);
}

// The protocol owns combat arithmetic. Only older callers of the standalone
// instrument omit fields. Don't default a genuine zero to a higher track.
export function readDcTracks(opts) {
  const hd = opts.heavenlyDao ?? opts;
  if (hd.isInfinite) return { normalEffectiveDc: '∞', activeFortuneDc: '∞', maxCapEffectiveDc: '∞' };
  function firstNumber(...values) {
    for (const value of values) {
      if (typeof value !== 'number' && !(typeof value === 'string' && value.trim())) continue;
      if (Number.isFinite(Number(value))) return Number(value);
    }
    return 0;
  }
  const normalEffectiveDc = firstNumber(hd.normalEffectiveDc, opts.normalEffectiveDc, opts.effectiveDc, hd.baseDc, opts.baseDc);
  const activeFortuneDc = firstNumber(hd.activeFortuneDc, opts.activeFortuneDc,
    normalEffectiveDc + firstNumber(hd.fortuneSlotBonus, opts.fortuneSlotBonus));
  const maxCapEffectiveDc = firstNumber(hd.maxCapEffectiveDc, opts.maxCapEffectiveDc, activeFortuneDc);
  return { normalEffectiveDc, activeFortuneDc, maxCapEffectiveDc };
}

export function instrumentData(opts) {
  const hd = opts.heavenlyDao;
  if (hd?.isInfinite || [hd?.normalEffectiveDc, hd?.activeFortuneDc, hd?.maxCapEffectiveDc].every(Number.isFinite)) return hd;
  return { ...hd, ...readDcTracks(opts) };
}

export function spiritLinesForHud(stat, meta) {
  const pfLine = String(getParallelFloorStateForStat(stat)?.lingxi?.floorScene?.line || '').trim();
  const lines = Array.isArray(stat?.$器灵台词) ? stat.$器灵台词.filter(Boolean) : [];
  if (pfLine) {
    return lines[lines.length - 1] === pfLine ? lines : [...lines, pfLine];
  }
  return lines.length || !meta?.moodLine ? lines : [meta.moodLine];
}

export function modernDcMetric(hd) {
  return hd.isInfinite ? '超脱独立判定' : `主器+${hd.mainArtifactBonus} 辅物${hd.auxExternalBonus}/5`;
}

export function renderDcSummary(hd) {
  const { normalEffectiveDc, activeFortuneDc, maxCapEffectiveDc } = readDcTracks(hd);
  return `<span class="nyp-dc-chunk is-normal">常态 DC ${normalEffectiveDc}</span>
    <span class="nyp-dc-chunk is-active">催动 ${activeFortuneDc}</span>
    <span class="nyp-dc-chunk is-max">满配 ${maxCapEffectiveDc}</span>`;
}

export function renderActiveDcTrack(dc) {
  return `<div class="nyp-astro-track-cell is-active" title="常态有效 DC 加上当前气运槽加成，保留已装备的外物">
    <span class="nyp-astro-track-lbl">按现配置催动</span>
    <strong class="nyp-astro-track-num">${dc}</strong>
  </div>`;
}

export function renderDcRules(normal, active, max, escapedBurstNotes, hd) {
  if (hd?.isInfinite) {
    return '<div class="nyp-astrolabe-cabin nyp-hd-calculator"><strong>超脱境 · DC ∞</strong><div>直接进入超脱判定，不计算境界差。</div></div>';
  }
  const remaining = max - active;
  if (hd?.isV571) {
    const burn = previewBattle571(hd, { burn: 'regular' });
    const desperate = previewBattle571(hd, { burn: 'desperate' });
    return `<details class="nyp-dc-rules">
      <summary><span>常态 ${normal} ＋ 气运 ${active - normal} ＝ ${active}</span>
      <span>${modernDcMetric(hd)}</span><span class="nyp-dc-toggle">判定细则</span></summary>
      <div>器物须声明祭出，主战只取最高一件，满配将辅物补到上限。战力增幅、战斗类真气运、蓄能攻伐和强催合计最多破壁 +25。</div>
      ${burn ? `<div>单独发动预估 · 常规燃血 ${burn.essenceCost ? burn.effectiveDc : '不可用'} · 强催 ${desperate.hpLock ? desperate.effectiveDc : '不可用'} · 当前生命修正 ${burn.hpModifier}</div>` : ''}
      <div class="nyp-astro-rule-ladder">Δ0–5 双向交锋，Δ6–10 轻压制，Δ11–16 中压制，Δ17–24 重压制，Δ25–49 大境界压制，Δ≥50 绝对压制。未破壁跨大境界至少按 25–49 档判定。</div>
      <div>同境助阵每人 +3，结阵另加 2，合计上限 10。主场大阵独立加 10，切磋和大比无效。</div>
      <div class="nyp-astro-rule-burst">精血大于 40 可燃40精血+4（${hd.burstRef?.canBurnEssence40 ? '可用' : '不足'}）。强催须生命≥80、精血≥60，耗60精血，锁1血、修正−15、破壁+25。两者互斥。越阶自保只修正攻守，不加 DC。</div>
    </details>`;
  }
  return `<details class="nyp-dc-rules">
    <summary>
      <span>常态 ${normal} ＋ 气运 ${active - normal} ＝ ${active}</span>
      <span>${remaining > 0 ? `外物尚余 ${remaining} 格` : '已达满配'}</span>
      <span class="nyp-dc-toggle">判定细则</span>
    </summary>
    <div>常态已计入同阶外物。催动时气运槽最多加 15，满配仅将同阶外物补至 3 格。</div>
    <div class="nyp-astro-rule-ladder">同阶或破壁时，Δ0–3 可双向交锋。Δ4–14 同阶压制 · Δ15–29 大境界压制 · Δ≥30 绝对湮灭</div>
    <div class="nyp-astro-rule-burst">${escapedBurstNotes}</div>
  </details>`;
}

function fitHeader(row, floor) {
  const loc = row.querySelector('.nyp-meta-loc');
  const time = row.querySelector('.nyp-meta-time');
  const crisis = row.querySelector('.nyp-meta-crisis');
  const fullFloor = floor.textContent;
  const compactFloor = fullFloor.match(/#\d+/)?.[0] || fullFloor;
  const initial = loc.textContent;
  const last = loc.title.split(/\s*[·•・/／>→]\s*/).filter(Boolean).pop() || initial;
  const win = row.ownerDocument.defaultView || (typeof window !== 'undefined' ? window : null);
  let range = null;
  let rafId = null;
  let lastFitSig = '';
  // A clipped glyph can trigger a whole ellipsis even if both integer
  // widths round to the same pixel, notably in the host's mobile font.
  function clipped(el) {
    if (!el) return false;
    if (el.scrollWidth > el.clientWidth) return true;
    if (el.clientWidth <= 0) return false;
    if (!range) range = row.ownerDocument.createRange();
    range.selectNodeContents(el);
    return range.getBoundingClientRect().width > el.getBoundingClientRect().width + 0.05;
  }
  const tight = () => row.scrollWidth > row.clientWidth || [loc, time, crisis].some(clipped);
  const runFit = (force = false) => {
    rafId = null;
    if (!row.isConnected) return;
    const width = Math.round(row.clientWidth || 0);
    if (!width) return;
    const fitSig = `${width}|${fullFloor}|${initial}`;
    if (!force && fitSig === lastFitSig) return;
    lastFitSig = fitSig;
    // Start with the unabridged layout so enlarging the drawer is reversible.
    row.classList.remove('has-crisis-line');
    if (floor.textContent !== fullFloor) floor.textContent = fullFloor;
    if (loc.textContent !== initial) loc.textContent = initial;
    if (!tight()) return;
    if (compactFloor !== fullFloor) {
      floor.textContent = compactFloor;
      if (!tight()) return;
    }
    if (initial !== last) loc.textContent = last;
    if (tight()) row.classList.add('has-crisis-line');
  };
  const scheduleFit = (force = false) => {
    if (force) lastFitSig = '';
    if (rafId !== null) return;
    if (typeof win?.requestAnimationFrame === 'function') {
      rafId = win.requestAnimationFrame(() => runFit(force));
    } else {
      runFit(force);
    }
  };
  scheduleFit.cancel = () => {
    if (rafId !== null) {
      win?.cancelAnimationFrame?.(rafId);
      rafId = null;
    }
  };
  return scheduleFit;
}

// One local, dismissible explanation. Text comes from the current HUD only.
// It sits inside the shell so tabs and long portraits cannot clip it.
function bindHints(shell, row, signal) {
  const hint = shell.ownerDocument.createElement('div');
  hint.className = 'nyp-hud-hint';
  hint.setAttribute('role', 'tooltip');
  hint.hidden = true;
  shell.append(hint);
  let anchor;
  function hide() {
    hint.hidden = true;
    hint.textContent = '';
    anchor = null;
  }
  function show(el, text) {
    if (!text) return;
    anchor = el;
    hint.textContent = text;
    hint.hidden = false;
    const host = shell.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    const y = box.bottom - host.top + 5;
    hint.style.left = Math.max(6, Math.min(box.left - host.left, host.width - hint.offsetWidth - 6)) + 'px';
    hint.style.top = Math.max(6, y + hint.offsetHeight < host.height ? y : box.top - host.top - hint.offsetHeight - 5) + 'px';
  }

  row.tabIndex = 0;
  row.dataset.noDrag = '1';
  row.setAttribute('role', 'button');
  row.setAttribute('aria-label', row.title);
  row.addEventListener('focus', () => show(row, row.title), { signal });
  row.addEventListener('click', () => show(row, row.title), { signal });
  row.addEventListener('keydown', ev => {
    if (!ev.isComposing && (ev.key === 'Enter' || ev.key === ' ')) {
      ev.preventDefault();
      show(row, row.title);
    }
  }, { signal });
  shell.addEventListener('focusout', hide, { signal });
  shell.addEventListener('pointerdown', ev => {
    if (ev.target === hint) {
      ev.preventDefault();
      return;
    }
    if (!anchor?.contains(ev.target)) hide();
  }, { capture: true, signal });
  shell.addEventListener('keydown', ev => {
    if (anchor && !ev.isComposing && ev.key === 'Escape') {
      ev.stopPropagation();
      ev.preventDefault();
      hide();
    }
  }, { signal });
  shell.addEventListener('scroll', ev => {
    if (!anchor || ev.target === hint) return;
    // Keyboard focus may have just scrolled a badge into view. Follow it
    // within its strip instead of immediately closing the explanation.
    if (ev.target.contains(anchor) && anchor.matches(':focus')) {
      const box = anchor.getBoundingClientRect();
      const frame = ev.target.getBoundingClientRect();
      if (box.right > frame.left && box.left < frame.right && box.bottom > frame.top && box.top < frame.bottom) {
        show(anchor, hint.textContent);
        return;
      }
    }
    hide();
  }, { capture: true, signal });
  function refresh(bar, getText) {
    if (!anchor || !bar.contains(anchor)) return;
    const text = getText(anchor);
    if (text) show(anchor, text);
    else hide();
  }
  return { show, hide, refresh, destroy: () => { hide(); hint.remove(); } };
}

export function bindHudLayout(wrap, fullTitle, options) {
  const shell = wrap.closest('.nyp-hud-shell');
  const bar = shell.querySelector('.nyp-hud-bar');
  const row = bar.querySelector('.nyp-hud-meta, .nyp-hud-row2');
  const floor = bar.querySelector('.nyp-hud-floor-tag');
  row.title = fullTitle;
  const name = wrap.querySelector('.nyp-user-sum-title');
  if (name) name.title = name.textContent;
  const controller = new AbortController();
  const { signal } = controller;
  const hints = bindHints(shell, row, signal);
  const fit = fitHeader(row, floor);

  const isMobileBar = bar.classList.contains('is-mobile-bar');
  const apiBtn = bar.querySelector('.nyp-api-hub-btn, .nyp-api-btn, [data-hud-act="toggle-api"]');
  const closeBtn = bar.querySelector('[data-hud-act="minimize"]');
  const modeBtn = bar.querySelector('.nyp-output-mode-btn');
  const syncTopbarLabels = (width) => {
    const ultra = Boolean(isMobileBar && width > 0 && width <= 340);
    bar.classList.toggle('is-ultra-narrow', ultra);
    wrap.classList.toggle('is-ultra-narrow', ultra);
    if (apiBtn) {
      apiBtn.setAttribute('aria-label', '插件设置');
      apiBtn.title = '打开插件设置与剧本气运工坊';
      apiBtn.textContent = ultra ? '设置' : '插件设置';
    }
    if (closeBtn && isMobileBar) {
      closeBtn.textContent = ultra ? '收起' : '收起 ✕';
    }
    if (modeBtn && isMobileBar) {
      const modeVal = modeBtn.getAttribute('data-output-mode') || '';
      const isRunning = modeBtn.classList.contains('is-api-running');
      if (isRunning) {
        modeBtn.textContent = ultra ? '生成中' : '生成中…';
      } else if (ultra) {
        modeBtn.textContent = modeVal === 'extra-api' ? '副模' : '随AI';
      } else {
        modeBtn.textContent = modeVal === 'extra-api' ? '副模型' : '随主AI';
      }
    }
  };
  syncTopbarLabels(bar.clientWidth || 0);

  let lastWidth;
  const resize = () => {
    if (!bar.clientWidth || lastWidth === bar.clientWidth) return;
    lastWidth = bar.clientWidth;
    syncTopbarLabels(bar.clientWidth);
    fit();
  };
  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
  if (observer) observer.observe(bar);
  else window.addEventListener('resize', resize, { signal });
  bar.ownerDocument.fonts?.addEventListener('loadingdone', () => fit(true), { signal });
  if (!observer) resize();

  const openFate = (tabKey = 'draw') =>
    openFateWorkbenchModal({
      shell,
      wrap,
      snap: options.snap,
      hostAdapter: options.hostAdapter,
      refresh: options.refresh,
      initialTab: tabKey || 'draw',
      subModalStack: options.subModalStack,
      closeSubModal: options.closeSubModal,
    });
  wrap.__nypOpenFateWorkbench = openFate;
  wrap.__nypMountEmbeddedFatePane = (containerEl, paneOpts = {}) =>
    mountEmbeddedFateWorkbenchPane(containerEl, {
      shell,
      wrap,
      snap: options.hostAdapter?.getSnapshot?.() || options.snap,
      hostAdapter: options.hostAdapter,
      refresh: options.refresh,
      ...paneOpts,
    });
  wrap.__nypGetParallelFloorState = () =>
    options.hostAdapter?.getFateState?.()?.parallelFloorState ||
    getParallelFloorStateForStat(options.hostAdapter?.getSnapshot?.()?.statData) ||
    options.snap?.fateState?.parallelFloorState ||
    getParallelFloorStateForStat(options.snap?.statData) ||
    null;

  // Capture-phase intercepts route Fate Workbench & Settings Hub cleanly without modifying hudRenderer.js
  shell.addEventListener(
    'click',
    (ev) => {
      const fateTrigger = ev.target?.closest?.('[data-action="open-fate-workbench"], [data-fate-open]');
      if (fateTrigger) {
        ev.preventDefault();
        ev.stopPropagation();
        ev.stopImmediatePropagation?.();
        const tabKey =
          fateTrigger.getAttribute('data-fate-open') ||
          fateTrigger.getAttribute('data-tab') ||
          'draw';
        openFate(tabKey);
        return;
      }
      const settingsTrigger = ev.target?.closest?.(
        '.nyp-api-hub-btn, .nyp-api-btn, [data-hud-act="toggle-api"]'
      );
      if (settingsTrigger) {
        ev.preventDefault();
        ev.stopPropagation();
        ev.stopImmediatePropagation?.();
        void loadSettingsHubModule()
          .then((mod) => {
            if (signal.aborted) return;
            if (typeof mod.isSettingsHubPopoverOpen === 'function' && mod.isSettingsHubPopoverOpen(shell)) {
              mod.closeSettingsHubPopover?.(shell);
              apiBtn?.classList.remove('is-open');
            } else {
              mod.openSettingsHubPopover?.({
                shell,
                wrap,
                snap: options.hostAdapter?.getSnapshot?.() || options.snap,
                hostAdapter: options.hostAdapter,
                refresh: options.refresh,
                onResetGeometry: options.onResetGeometry,
              });
              apiBtn?.classList.add('is-open');
            }
          })
          .catch((err) => {
            console.warn('[hudLayout] failed to open settingsHubPopover:', err);
          });
      }
    },
    { capture: true, signal }
  );

  const whisperDrawer = bindLingxiWhisperDrawer({
    shell,
    wrap,
    snap: options.snap,
    hostAdapter: options.hostAdapter,
    refresh: options.refresh,
    signal,
  });

  // SillyTavern maps left/right to swiping the latest chat reply, even if
  // another handler called preventDefault. Keep HUD navigation local.
  shell.addEventListener('keydown', ev => {
    if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') return;
    if (row.contains(ev.target) || ev.target.closest(
      '.nyp-vision-tabs-shell, .nyp-user-tabs-shell, .nyp-tab-picker, .nyp-orbit-quote, .nyp-orbit-quote-only, .nyp-dc-rules'
    )) ev.stopPropagation();
  }, { signal });

  const tabs = bindHudTabs(wrap, hints, signal);
  const info = snapshotAccess(options.snap.statData);
  warmDetails(wrap, options, info, signal);
  wrap.__nypSelectFortuneTarget = name => {
    if (!info?.valid() || info.selected === name) return;
    info.selectTarget(name);
    // Legacy editors capture their first bridge and draft inside mount().
    // Discard those closures before the new selection receives its callbacks.
    for (const [key, entry] of options.mountedCharWidgets || []) {
      if (entry.ctx?.charName === name) continue;
      options.mountedCharWidgets.delete(key);
      disposeWidget(entry);
      entry.rootEl?.replaceChildren();
    }
    for (const modal of [...(options.subModalStack || [])]) {
      if (restrictedWidget(modal.widgetId)) options.closeSubModal?.({id:modal.id});
    }
  };
  return {
    onPaneReady(side) {
      const pane = wrap.querySelector(side === 'left' ? '.is-left-l2' : '.is-right-l2');
      if (side === 'left') bindOrbitPortraits(pane, signal);
      if (side === 'right') bindFortunePanel(pane, options, signal);
      tabs.register(pane);
      // Reuse the original click handler for both pointer and keyboard.
      pane.querySelectorAll('.nyp-orbit-quote, .nyp-orbit-quote-only').forEach(quote => {
        quote.tabIndex = 0;
        quote.setAttribute('role', 'button');
        quote.setAttribute('aria-expanded', 'false');
        quote.addEventListener('click', () => {
          quote.setAttribute('aria-expanded', String(quote.classList.contains('is-expanded')));
          quote.scrollIntoView({ block: 'nearest' });
        }, { signal });
        quote.addEventListener('keydown', ev => {
          if (ev.isComposing || (ev.key !== 'Enter' && ev.key !== ' ')) return;
          ev.preventDefault();
          quote.click();
        }, { signal });
      });
    },
    onDestroy() {
      delete wrap.__nypSelectFortuneTarget;
      delete wrap.__nypOpenFateWorkbench;
      delete wrap.__nypMountEmbeddedFatePane;
      delete wrap.__nypGetParallelFloorState;
      whisperDrawer.destroy();
      fit.cancel?.();
      hints.destroy?.();
      controller.abort();
      observer?.disconnect();
      tabs.destroy();
    },
  };
}
