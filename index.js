/**
 * SillyTavern Native Third-Party Extension Entry (`daoyuan-mystic-eye/index.js`, v1.3.0).
 *
 * Host Compatibility Guarantees:
 *  - Zero fragile relative host script imports (works in both `public/scripts/extensions/third-party/`
 *    and `data/<user>/extensions/`, plus TauriTavern & AIS environments).
 *  - ZERO `DOMContentLoaded` reliance; boots cleanly via jQuery `$(...)` or immediate async microtask.
 *  - Fetches `settings.html` strictly via `new URL('./settings.html', import.meta.url)` and mounts into `#extensions_settings2`.
 *  - Subscribes to cross-frame `Mvu.events.*` constants (incl. zod & typo fallback) and SillyTavern `event_types.*`;
 *    replaces `#chat` MutationObserver with pure CSS 0ms sidecar hiding + streaming-gated single idle purification.
 */

import { getLoadedChunkNames } from './core/chunkLoader.js';
import { normalizeExtraApiConfig } from './core/extraApiEngine.js';
import { isLazyWidgetLoaded } from './core/l2WidgetLazyLoader.js';
import { activateNativeTakeoverAndSweepLegacy } from './core/legacyMigration.js';
import { createPluginApiBridge } from './core/pluginApiBridge.js';
import { prepareDaoquDelta } from './core/promptManager.js';
import { isEmptyAssistantReply } from './modules/daoquScan.js';
import {
  isDaoyuanCardActive,
  isExtraModelAnalysisCall,
  sanitizeTransientPromptChat,
} from './core/s012Protocol.js';
import {
  createStHostAdapter,
  resolveCrossFrameMvuAndTavernHelper,
  waitMvuReadySafe,
} from './core/stHostAdapter.js';
import { createDaoyuanExtensionHud } from './modules/hudRenderer.js';
import { createHudHost, isGeometryPatch } from './core/hudHost.js';
import { warmSidecars } from './core/sidecarWarmup.js';
import { clearWidgetPendingBuffer, hasUnsentMainScan, interruptMainScan, subscribeL2Widgets } from './modules/l2WidgetRegistry.js';

let activeBootCleanup = null;

function debounce(fn, waitMs = 90) {
  let timer = null;
  const wrapped = (...args) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      fn(...args);
    }, waitMs);
  };
  wrapped.cancel = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  };
  return wrapped;
}

/**
 * Mounts `settings.html` into `#extensions_settings2` (or `#extensions_settings` fallback)
 * and wires interactive controls (including independent Extra API config) to `stHostAdapter` + `hudInstance`.
 */
async function mountExtensionSettingsPanel(adapter, hudInstance) {
  const doc = typeof document !== 'undefined' ? document : null;
  if (!doc) return null;

  const container =
    doc.querySelector('#extensions_settings2') ||
    doc.querySelector('#extensions_settings');
  if (!container) return null;

  doc.querySelectorAll('#dyq-ext-settings-root').forEach((el) => el.remove());

  let htmlText = '';
  try {
    const settingsUrl = new URL('./settings.html', import.meta.url).href;
    const res = await fetch(settingsUrl);
    if (res.ok) {
      htmlText = await res.text();
    }
  } catch {
    // ignore fetch error in non-HTTP sandbox
  }
  if (!htmlText) return null;

  const tempWrap = doc.createElement('div');
  tempWrap.innerHTML = htmlText.trim();
  const panelEl = tempWrap.firstElementChild;
  if (!panelEl) return null;
  container.appendChild(panelEl);

  const setApiStatusLine = (msg, tone = 'info') => {
    const el = panelEl.querySelector('#dyq-api-status-line');
    if (!el) return;
    el.textContent = String(msg || '');
    el.dataset.tone = tone;
  };

  const syncFormFromSettings = (snapshot) => {
    const snap = snapshot?.settings ? snapshot : adapter.getSnapshot();
    const s = snap.settings || {};
    const api = normalizeExtraApiConfig(s.extraApi);

    const chkEnabled = panelEl.querySelector('#dyq-ext-enabled');
    const chkPurifier = panelEl.querySelector('#dyq-ext-purifier');
    const chkSniff = panelEl.querySelector('#dyq-ext-portrait-sniff');
    const chkDebugForceUnlock = panelEl.querySelector('#dyq-ext-debug-force-unlock');
    const selTheme = panelEl.querySelector('#dyq-ext-theme');
    const selGender = panelEl.querySelector('#dyq-ext-gender-filter');
    const selMaxW = panelEl.querySelector('#dyq-ext-max-width');
    const statusEl = panelEl.querySelector('#dyq-ext-live-status');

    if (chkEnabled) chkEnabled.checked = s.enabled !== false;
    if (chkPurifier) chkPurifier.checked = s.enableDomPurifier !== false;
    if (chkSniff) chkSniff.checked = s.portraitAutoSniff !== false;
    if (chkDebugForceUnlock) {
      chkDebugForceUnlock.checked = Boolean(adapter.getDebugForceUnlock?.() ?? s.debugForceUnlock);
    }
    if (selTheme) selTheme.value = String(s.theme || 'pine-gold');
    if (selGender) selGender.value = String(s.genderFilterMode || 'male-strict-female-bi');
    if (selMaxW) selMaxW.value = String(s.hudMaxWidthPx || 940);

    const userPortraits = adapter.getUserDefaultPortraits?.() || s.userDefaultPortraits || {};
    const inpUserMale = panelEl.querySelector('#dyq-user-portrait-male');
    const inpUserFemale = panelEl.querySelector('#dyq-user-portrait-female');
    const inpLingxiQingling = panelEl.querySelector('#dyq-lingxi-portrait-qingling');
    const inpLingxiFeiyan = panelEl.querySelector('#dyq-lingxi-portrait-feiyan');
    const inpLingxiTaichu = panelEl.querySelector('#dyq-lingxi-portrait-taichu');
    if (inpUserMale && doc.activeElement !== inpUserMale) {
      inpUserMale.value = String(userPortraits.male || '');
    }
    if (inpUserFemale && doc.activeElement !== inpUserFemale) {
      inpUserFemale.value = String(userPortraits.female || '');
    }
    if (inpLingxiQingling && doc.activeElement !== inpLingxiQingling) {
      inpLingxiQingling.value = String(userPortraits.lingxiQingling || '');
    }
    if (inpLingxiFeiyan && doc.activeElement !== inpLingxiFeiyan) {
      inpLingxiFeiyan.value = String(userPortraits.lingxiFeiyan || '');
    }
    if (inpLingxiTaichu && doc.activeElement !== inpLingxiTaichu) {
      inpLingxiTaichu.value = String(userPortraits.lingxiTaichu || '');
    }

    const btnModeMain = panelEl.querySelector('#dyq-output-mode-main');
    const btnModeExtra = panelEl.querySelector('#dyq-output-mode-extra');
    if (btnModeMain) {
      btnModeMain.classList.toggle('is-active', !api.enabled);
      btnModeMain.setAttribute('aria-pressed', !api.enabled ? 'true' : 'false');
    }
    if (btnModeExtra) {
      btnModeExtra.classList.toggle('is-active', Boolean(api.enabled));
      btnModeExtra.classList.toggle('is-extra', Boolean(api.enabled));
      btnModeExtra.setAttribute('aria-pressed', api.enabled ? 'true' : 'false');
    }

    const apiState = adapter.getExtraApiStatus?.();
    const isApiRunning = Boolean(apiState?.state === 'running' || apiState?.running);
    const btnAbort = panelEl.querySelector('#dyq-api-abort');
    if (btnAbort) {
      btnAbort.classList.toggle('is-hidden', !isApiRunning);
    }
    if (isApiRunning) {
      setApiStatusLine(apiState?.message || '天机推演中… 可点击「⏹ 中止请求」随时取消', 'running');
    } else if (apiState?.state === 'aborted') {
      setApiStatusLine(apiState?.message || '已手动中止当前请求', 'idle');
    } else if (apiState?.state === 'error' || apiState?.lastError) {
      setApiStatusLine(`上次异常：${apiState.message || apiState.lastError}`, 'error');
    } else if (apiState?.lastRunAt) {
      setApiStatusLine(
        `就绪 · 上次推演 ${new Date(apiState.lastRunAt).toLocaleTimeString()} · ${api.provider}${api.model ? ` / ${api.model}` : ''}`,
        'ok'
      );
    } else if (api.enabled) {
      setApiStatusLine(
        `当前「⚡ 分神推演」（${api.provider}${api.provider === 'vertex' ? `·${api.vertexMode}/${api.vertexLocation}` : ''}${api.model ? ` / ${api.model}` : ''}）`,
        'ok'
      );
    } else {
      setApiStatusLine('当前「✦ 随卷直出」· 完整法阵、律令与扩展请在悬浮窗「⚙ 道渊枢机」配置', 'idle');
    }

    if (statusEl) {
      const chunks = getLoadedChunkNames();
      const lazyList = adapter.getLazyWidgetStatuses?.() || [];
      const loadedLazyCount = lazyList.filter(isLazyWidgetLoaded).length;
      statusEl.textContent = snap.activeOnDaoyuan
        ? `当前状态：《道渊》作用域已激活 · ${snap.floorLabel || '最新楼层'} · 已挂载 ${chunks.length} 个分片 · 二级组件 ${loadedLazyCount}/${lazyList.length} 已载`
        : '当前状态：非《道渊》角色卡 · 已自动休眠并清空提示词注入';
    }
  };

  const onChange = (ev) => {
    const t = ev.target;
    if (!t) return;
    if (t.id === 'dyq-ext-enabled') {
      adapter.onUpdateSettings({ enabled: Boolean(t.checked) });
    } else if (t.id === 'dyq-ext-purifier') {
      adapter.onUpdateSettings({ enableDomPurifier: Boolean(t.checked) });
      adapter.runDomPurifierIfEnabled();
    } else if (t.id === 'dyq-ext-portrait-sniff') {
      adapter.onUpdateSettings({ portraitAutoSniff: Boolean(t.checked) });
    } else if (t.id === 'dyq-ext-debug-force-unlock') {
      if (typeof adapter.setDebugForceUnlock === 'function') {
        adapter.setDebugForceUnlock(Boolean(t.checked));
      } else {
        adapter.onUpdateSettings({ debugForceUnlock: Boolean(t.checked) });
      }
    } else if (t.id === 'dyq-ext-theme') {
      adapter.onUpdateSettings({ theme: String(t.value) });
    } else if (t.id === 'dyq-ext-gender-filter') {
      adapter.onUpdateSettings({ genderFilterMode: String(t.value) });
    } else if (t.id === 'dyq-ext-max-width') {
      adapter.onUpdateSettings({ hudMaxWidthPx: Number(t.value) || 940 });
    } else if (t.id === 'dyq-user-portrait-male') {
      adapter.setUserDefaultPortraits?.({ male: String(t.value || '').trim() });
      hudInstance.handlePortraitUpdate?.();
    } else if (t.id === 'dyq-user-portrait-female') {
      adapter.setUserDefaultPortraits?.({ female: String(t.value || '').trim() });
      hudInstance.handlePortraitUpdate?.();
    } else if (t.id === 'dyq-lingxi-portrait-qingling') {
      adapter.setUserDefaultPortraits?.({ lingxiQingling: String(t.value || '').trim() });
      hudInstance.handlePortraitUpdate?.();
    } else if (t.id === 'dyq-lingxi-portrait-feiyan') {
      adapter.setUserDefaultPortraits?.({ lingxiFeiyan: String(t.value || '').trim() });
      hudInstance.handlePortraitUpdate?.();
    } else if (t.id === 'dyq-lingxi-portrait-taichu') {
      adapter.setUserDefaultPortraits?.({ lingxiTaichu: String(t.value || '').trim() });
      hudInstance.handlePortraitUpdate?.();
    }
    hudInstance.refresh().then((r) => syncFormFromSettings(r?.snap));
  };

  const onClick = async (ev) => {
    const btn = ev.target.closest('button');
    if (!btn) return;
    if (btn.hasAttribute('data-dyq-open-hub')) {
      const targetTab = String(btn.getAttribute('data-dyq-open-hub') || 'api');
      hudInstance.openDrawer?.();
      hudInstance.openApiPopover?.(targetTab);
      return;
    }
    if (btn.hasAttribute('data-dyq-output-mode')) {
      const targetMode = btn.getAttribute('data-dyq-output-mode') === 'extra-api' ? 'extra-api' : 'main-chat';
      const res =
        typeof adapter.setOutputMode === 'function' ? adapter.setOutputMode(targetMode) : null;
      syncFormFromSettings();
      hudInstance.syncTopbarControls?.();
      if (res?.switched) {
        setApiStatusLine(res.message || (targetMode === 'extra-api' ? '已切换为「⚡ 分神推演」' : '已切换为「✦ 随卷直出」'), 'ok');
        void hudInstance.refresh();
      } else if (res?.openConfigHub) {
        setApiStatusLine(res.reason || res.message || '请先在「⚙ 道渊枢机」完成法阵配置', 'error');
        hudInstance.openDrawer?.();
        hudInstance.openApiPopover?.('api', {
          statusMessage: res.reason || res.message || '请先完成分神推演通道配置',
          isError: true,
        });
      } else if (res?.reason || res?.message) {
        setApiStatusLine(res.reason || res.message, 'error');
      }
      return;
    }
    if (btn.id === 'dyq-ext-toggle-hud') {
      hudInstance.toggleMinimized();
    } else if (btn.id === 'dyq-ext-reprocess-vars') {
      if (typeof adapter.reprocessLatestFloorVariables !== 'function') {
        window.toastr?.warning?.('当前宿主未挂载本层变量重算接口');
        return;
      }
      const origLabel = btn.textContent || '⟳ 重新处理最新楼层变量';
      btn.disabled = true;
      btn.textContent = '⟳ 正在重算本层变量…';
      setApiStatusLine('正在以基线楼层重新解析本层 MVU 变量与天机洞察…', 'running');
      try {
        const res = await adapter.reprocessLatestFloorVariables();
        if (res?.ok) {
          hudInstance.refreshAllMountedL2Widgets?.();
          await hudInstance.refresh?.(true);
          setApiStatusLine(res.message || `✓ 已重算 #${res.targetIdx} 楼 MVU 变量与天机洞察`, 'ok');
        } else {
          setApiStatusLine(res?.reason || res?.error || '未能重新处理本层变量', 'error');
        }
      } catch (err) {
        const errMsg = err?.message || '重新处理本层变量异常';
        setApiStatusLine(errMsg, 'error');
        console.warn('[daoyuan-mystic-eye] dyq-ext-reprocess-vars error:', err);
      } finally {
        btn.disabled = false;
        btn.textContent = origLabel;
      }
    } else if (btn.id === 'dyq-ext-reset-coords') {
      hudInstance.resetPositions();
    } else if (btn.id === 'dyq-ext-rescan-portraits') {
      const pm = await adapter.ensurePortraitManager();
      if (pm) {
        const res = await adapter.triggerPortraitRescan(true);
        hudInstance.handlePortraitUpdate?.();
        try {
          window.toastr?.success?.(
            `立绘库同步完成：状态栏库 ${res?.statusBarDbCount || 0} · 官图库 ${res?.officialCatalogCount || 0} · 共索引 ${res?.totalIndexed || 0} 项`
          );
        } catch (err) {
          console.warn('[daoyuan-mystic-eye] toastr notify failed:', err);
        }
      }
    } else if (btn.id === 'dyq-user-portrait-reset') {
      adapter.resetUserDefaultPortraits?.();
      hudInstance.handlePortraitUpdate?.();
      syncFormFromSettings();
      window.toastr?.success?.('已恢复内置主角与灵汐三态默认图床立绘');
    } else if (btn.id === 'dyq-api-abort') {
      const abortRes = adapter.abortExtraApiRequest?.('用户从扩展设置中止了当前请求');
      syncFormFromSettings();
      setApiStatusLine(abortRes?.message || '已中止当前请求', 'idle');
      window.toastr?.info?.(abortRes?.message || '已中止当前请求');
    } else if (btn.id === 'dyq-api-run-now') {
      btn.disabled = true;
      const btnAbort = panelEl.querySelector('#dyq-api-abort');
      if (btnAbort) btnAbort.classList.remove('is-hidden');
      setApiStatusLine('正在后台推演当前楼层天机洞察… 可随时中止', 'running');
      try {
        const res = await adapter.runExtraSidecarAnalysis?.({ force: true });
        if (res?.ok) {
          await hudInstance.refresh();
          setApiStatusLine(res.message || '推演完成并已写入当前楼层', 'ok');
          window.toastr?.success?.(res.message || '天机洞察推演完成');
        } else if (res?.aborted) {
          setApiStatusLine(res.message || '已手动中止当前请求', 'idle');
          window.toastr?.info?.(res.message || '已手动中止当前请求');
        } else {
          setApiStatusLine(res?.message || res?.error || '推演未成功', 'error');
          window.toastr?.warning?.(res?.message || res?.error || '推演未成功');
        }
      } catch (err) {
        setApiStatusLine(err?.message || '推演失败', 'error');
      } finally {
        btn.disabled = false;
        syncFormFromSettings();
      }
    }
  };

  panelEl.addEventListener('change', onChange);
  panelEl.addEventListener('click', onClick);
  const offApiStatus = adapter.onExtraApiStatusChange?.(() => syncFormFromSettings());
  const offLazyStatus = adapter.onLazyWidgetStatusChange?.(() => syncFormFromSettings());
  syncFormFromSettings();

  return {
    updateStatus: syncFormFromSettings,
    cleanup: () => {
      try {
        offApiStatus?.();
        offLazyStatus?.();
      } catch (err) {
        console.warn('[daoyuan-mystic-eye] settings cleanup listener warning:', err);
      }
      panelEl.removeEventListener('change', onChange);
      panelEl.removeEventListener('click', onClick);
      panelEl.remove();
    },
  };
}

/**
 * Boots the SillyTavern native extension lifecycle.
 */
export async function bootDaoyuanMysticEyeExtension() {
  if (activeBootCleanup) {
    activeBootCleanup();
    activeBootCleanup = null;
  }

  const win = typeof window !== 'undefined' ? window : globalThis;
  const stContext = win?.SillyTavern?.getContext?.();
  if (!stContext) {
    return null;
  }

  activateNativeTakeoverAndSweepLegacy({
    win,
    stContext,
    tavernHelper: win.TavernHelper,
  });

  const stopWarmup = warmSidecars(() => win.SillyTavern?.getContext?.(), win.Worker);
  await waitMvuReadySafe(3000);

  const adapter = createStHostAdapter();
  await adapter.ensurePortraitManager();
  stopWarmup?.();

  const hudHost = createHudHost(adapter, win);
  const hud = createDaoyuanExtensionHud(hudHost);
  const settingsBinding = await mountExtensionSettingsPanel(adapter, hud);

  // Mount standardized global frontend JS API (`window.DaoyuanMysticEye`)
  const apiBridge = createPluginApiBridge({ win, adapter, hud });

  let isHostStreaming = false;
  const setStreamingState = (flag) => {
    isHostStreaming = Boolean(flag);
    adapter.setHostStreaming?.(isHostStreaming);
  };

  let pendingPassiveL2Refresh = false;

  const refreshAll = debounce(async () => {
    activateNativeTakeoverAndSweepLegacy({
      win,
      stContext: adapter.getStContext(),
      tavernHelper: resolveCrossFrameMvuAndTavernHelper(win).primaryTavernHelper || win.TavernHelper,
    });
    adapter.syncPrompt(false);
    if (!isHostStreaming) {
      adapter.runDomPurifierIfEnabled();
    }
    const { redrawn = false, snap: refreshedSnap = null } = (await hud.refresh()) || {};
    if (!redrawn && pendingPassiveL2Refresh) {
      pendingPassiveL2Refresh = false;
      hud.refreshAllMountedL2Widgets?.();
    } else if (redrawn) {
      pendingPassiveL2Refresh = false;
    }
    settingsBinding?.updateStatus?.(refreshedSnap);
    apiBridge.emit('snapshot', refreshedSnap || apiBridge.api.getSnapshot());
  }, 80);

  const maybeTriggerAutoExtraAnalysis = debounce(() => {
    if (isEmptyAssistantReply(adapter.getStContext()?.chat?.at(-1))) return;
    const snap = adapter.getSnapshot();
    const extraCfg = normalizeExtraApiConfig(snap.settings?.extraApi);
    if (!snap.activeOnDaoyuan || !extraCfg.enabled || !extraCfg.autoParseOnMissing) return;
    void adapter.runExtraSidecarAnalysis?.({ force: false }).then((res) => {
      if (res?.ok && !res.skipped) {
        void hud.refresh().then((r) => {
          settingsBinding?.updateStatus?.(r?.snap);
        });
      }
    });
  }, 420);

  const unbinders = [];

  // Bidirectional sync when portraits or Extra API status change asynchronously
  unbinders.push(
    adapter.onPortraitChange((_rev, reason) => {
      hud.handlePortraitUpdate?.(reason);
      apiBridge.emit('portraits', adapter.getPortraitManager?.()?.getLastScanReport?.() || {});
    })
  );
  if (typeof adapter.onExtraApiStatusChange === 'function') {
    unbinders.push(
      adapter.onExtraApiStatusChange((status) => {
        hud.handleExtraApiStatusChange?.(status);
        apiBridge.emit('extra-api-status', status);
      })
    );
  }
  if (typeof adapter.onExtraSidecarParsed === 'function') {
    unbinders.push(
      adapter.onExtraSidecarParsed(() => {
        void hud.refresh().then((r) => {
          settingsBinding?.updateStatus?.(r?.snap);
        });
      })
    );
  }
  if (typeof adapter.onSettingsChanged === 'function') {
    unbinders.push(
      adapter.onSettingsChanged((patch) => {
        if (isGeometryPatch(patch)) return;
        hud.syncTopbarControls?.();
        settingsBinding?.updateStatus?.();
      })
    );
  }
  if (typeof adapter.onL2WidgetStateChange === 'function') {
    unbinders.push(
      adapter.onL2WidgetStateChange((widgetId) => {
        hud.refreshMountedL2Widget?.(widgetId);
      })
    );
  }
  if (typeof adapter.onLazyWidgetHydrated === 'function') {
    unbinders.push(
      adapter.onLazyWidgetHydrated((evt) => {
        hudHost.scheduleWidgetRefresh(settingsBinding?.updateStatus);
        apiBridge.emit('l2-widgets', { action: 'lazy-hydrated', ...(evt || {}) });
      })
    );
  }
  unbinders.push(
    subscribeL2Widgets((evt) => {
      hudHost.scheduleWidgetRefresh();
      apiBridge.emit('l2-widgets', evt);
    })
  );

  const evSource = stContext.eventSource;
  const evTypes = { ...stContext.event_types, ...stContext.eventTypes };
  const boundStEventPairs = new Set();

  const onStEvent = (evName, handler) => {
    if (!evSource || !evName || typeof evSource.on !== 'function') return;
    evSource.on(evName, handler);
    unbinders.push(() => {
      if (typeof evSource.removeListener === 'function') {
        evSource.removeListener(evName, handler);
      } else if (typeof evSource.off === 'function') {
        evSource.off(evName, handler);
      }
    });
  };

  const onStEventUnique = (names, handler) => {
    for (const rawName of Array.isArray(names) ? names : [names]) {
      const evName = String(rawName || '').trim();
      if (!evName) continue;
      const dedupKey = `${evName}::${handler.name || 'fn'}`;
      if (boundStEventPairs.has(dedupKey)) continue;
      boundStEventPairs.add(dedupKey);
      onStEvent(evName, handler);
    }
  };

  // Cross-iframe idempotent MVU event binder (supports host window + same-origin TauriTavern child iframes)
  const boundFrameMvuEvents = new WeakMap();
  const boundFallbackMvuEventKeys = new Set();

  const bindMvuOnTarget = (targetWin, thEventOn, evKey, fn) => {
    if (!evKey) return;
    if (typeof thEventOn === 'function' && targetWin && typeof targetWin === 'object') {
      let keySet = boundFrameMvuEvents.get(targetWin);
      if (!keySet) {
        keySet = new Set();
        boundFrameMvuEvents.set(targetWin, keySet);
      }
      if (keySet.has(evKey)) return;
      keySet.add(evKey);
      try {
        const stopHandle = thEventOn(evKey, fn);
        if (typeof stopHandle?.stop === 'function') {
          unbinders.push(() => stopHandle.stop());
        } else if (typeof stopHandle === 'function') {
          unbinders.push(stopHandle);
        }
      } catch {
        keySet.delete(evKey);
      }
      return;
    }
    if (evSource && !boundFallbackMvuEventKeys.has(evKey)) {
      boundFallbackMvuEventKeys.add(evKey);
      onStEvent(evKey, fn);
    }
  };

  const onMvuUpdateStarted = () => {
    if (adapter.isReprocessingVariables?.()) return;
    adapter.setExtraAnalysisLock(true);
  };

  const onMvuInitialized = () => {
    void adapter.ensureUnlockedLazyWidgetsLoaded?.({ reason: 'mvu-initialized' });
    refreshAll();
  };

  const onMvuEnded = () => {
    if (adapter.isReprocessingVariables?.()) return;
    if (adapter.isSelfMutatingMvu?.()) {
      if (adapter.isSilentSelfMutatingMvu?.()) {
        void adapter.ensureUnlockedLazyWidgetsLoaded?.({ reason: 'mvu-self-mutate-silent' });
        return;
      }
      const selfSnap = adapter.getSnapshot();
      void adapter.ensureUnlockedLazyWidgetsLoaded?.({
        statData: selfSnap?.statData,
        reason: 'mvu-self-mutate',
      });
      pendingPassiveL2Refresh = true;
      refreshAll();
      return;
    }
    adapter.setExtraAnalysisLock(false);
    // Refresh latest cross-frame stat_data snapshot, wake newly unlocked lazy widgets,
    // ingest latest floor sidecars, and notify all mounted User/Char L2 widgets.
    const latestSnap = adapter.getSnapshot();
    void adapter.ensureUnlockedLazyWidgetsLoaded?.({
      statData: latestSnap?.statData,
      reason: 'mvu-ended',
    });
    adapter.ingestLatestL2WidgetSidecars?.(null, { source: 'mvu-ended' });
    if (
      !isHostStreaming &&
      !adapter.isHostStreaming?.() &&
      !adapter.isSelfMutatingMvu?.() &&
      !adapter.isOpeningCreationActive?.()
    ) {
      void adapter.reconcileActiveL2WidgetsStatData?.({ source: 'mvu-ended' }).then((recRes) => {
        if (recRes?.ok && Array.isArray(recRes.reconciledIds) && recRes.reconciledIds.length > 0) {
          pendingPassiveL2Refresh = true;
          refreshAll();
        }
      });
    }
    pendingPassiveL2Refresh = true;
    refreshAll();
    maybeTriggerAutoExtraAnalysis();
  };

  const ensureMvuEventsBound = () => {
    const probe = resolveCrossFrameMvuAndTavernHelper(win);
    if (probe.mvuList.length === 0 && probe.tavernHelperList.length === 0) return false;

    const initKeys = new Set(['mag_variable_initialized', 'mag_variable_initiailized']);
    const startKeys = new Set(['mag_variable_update_started']);
    const endKeys = new Set(['mag_variable_update_ended', 'mag_variable_update_ended_for_zod']);

    for (const { mvu } of probe.mvuList) {
      const evs = mvu?.events;
      if (!evs || typeof evs !== 'object') continue;
      if (evs.VARIABLE_INITIALIZED) initKeys.add(evs.VARIABLE_INITIALIZED);
      if (evs.VARIABLE_UPDATE_STARTED) startKeys.add(evs.VARIABLE_UPDATE_STARTED);
      if (evs.VARIABLE_UPDATE_ENDED) endKeys.add(evs.VARIABLE_UPDATE_ENDED);
      if (evs.VARIABLE_UPDATE_ENDED_FOR_ZOD) endKeys.add(evs.VARIABLE_UPDATE_ENDED_FOR_ZOD);
    }

    const thTargets = probe.tavernHelperList.filter(
      (item) => typeof item?.tavernHelper?.eventOn === 'function'
    );
    if (thTargets.length > 0) {
      for (const { win: frameWin, tavernHelper: th } of thTargets) {
        const thEventOn = th.eventOn.bind(th);
        for (const k of initKeys) bindMvuOnTarget(frameWin, thEventOn, k, onMvuInitialized);
        for (const k of startKeys) bindMvuOnTarget(frameWin, thEventOn, k, onMvuUpdateStarted);
        for (const k of endKeys) bindMvuOnTarget(frameWin, thEventOn, k, onMvuEnded);
      }
      return true;
    }

    if (probe.mvuList.length > 0 && evSource) {
      for (const k of initKeys) bindMvuOnTarget(null, null, k, onMvuInitialized);
      for (const k of startKeys) bindMvuOnTarget(null, null, k, onMvuUpdateStarted);
      for (const k of endKeys) bindMvuOnTarget(null, null, k, onMvuEnded);
      return true;
    }
    return false;
  };
  ensureMvuEventsBound();

  const debouncedPortraitRescan = debounce(() => {
    const pm = adapter.getPortraitManager?.();
    const allowRemote = (pm?.getLastScanReport?.()?.officialCatalogCount || 0) === 0;
    void adapter.triggerPortraitRescan?.(allowRemote);
  }, 320);

  // PROMPT_READY is also emitted by raw requests and token counters. Only
  // the next normal user turn can claim a scan at GENERATE_AFTER_DATA.
  let mainTurn = null;
  onStEvent(evTypes.GENERATION_STARTED || 'generation_started', (type, options, dryRun) => {
    if (dryRun === true || options?.dryRun === true) return;
    const ctx = adapter.getStContext();
    const kind = type || 'normal';
    mainTurn = ['normal','continue','regenerate','swipe','impersonate'].includes(kind) && !options?.quiet_prompt
      ? { chatId:ctx?.chatId, chat:ctx?.chat, start:ctx?.chat?.length, kind,
          acceptsScan:kind === 'normal' && !options?.automatic_trigger, handled:false } : null;
  });
  onStEvent(evTypes.MESSAGE_SENT || 'message_sent', id => {
    const ctx = adapter.getStContext();
    const msg = ctx?.chat?.[id];
    if (mainTurn?.acceptsScan && mainTurn.chatId === ctx?.chatId && Number(id) === mainTurn.start &&
        msg?.is_user && !msg.is_system && msg === ctx.chat.at(-1) && !mainTurn.message) {
      // Before MESSAGE_SENT, a helper's raw prompt can already have fired.
      mainTurn.message = msg;
      mainTurn.handled = false;
      mainTurn.deferred = false;
    }
  });
  const isCurrentTurn = (turn, allowEmptyReply = false) => {
    const ctx = adapter.getStContext();
    if (!turn || turn !== mainTurn || ctx?.chatId !== turn.chatId || ctx?.chat !== turn.chat) return false;
    if (!turn.message) return true;
    if (ctx.chat[turn.start] !== turn.message) return false;
    return ctx.chat.length === turn.start + 1 ||
      (allowEmptyReply && ctx.chat.length === turn.start + 2 && isEmptyAssistantReply(ctx.chat.at(-1)));
  };

  // Streaming gate: zero JS DOM purification while tokens are streaming (pure CSS hides custom sidecar tags at 0ms)
  const onHostStreamingStart = (_type, options, dryRun) => {
    // Prompt previews have no matching GENERATION_ENDED event.
    if (dryRun === true || options?.dryRun === true) return;
    setStreamingState(true);
  };
  const onHostStreamingEnd = () => {
    const interrupted = mainTurn?.message && isCurrentTurn(mainTurn, true) ? mainTurn.message : null;
    mainTurn = null;
    setStreamingState(false);
    if (interrupted) {
      interruptMainScan(adapter.getSnapshot().statData, interrupted);
      refreshAll();
    }
    adapter.runDomPurifierIfEnabled();
  };
  onStEventUnique([evTypes.GENERATION_STARTED, 'generation_started'], onHostStreamingStart);
  onStEventUnique([evTypes.STREAM_TOKEN_RECEIVED, 'stream_token_received'], onHostStreamingStart);
  onStEventUnique([evTypes.GENERATION_ENDED, 'generation_ended'], onHostStreamingEnd);
  onStEventUnique([evTypes.GENERATION_STOPPED, 'generation_stopped'], onHostStreamingEnd);

  let lastActiveChatId = String(adapter.getStContext?.()?.chatId || '');
  onStEvent(evTypes.CHAT_CHANGED || 'chatLoaded', () => {
    mainTurn = null;
    setStreamingState(false);
    ensureMvuEventsBound();
    const nextChatId = String(adapter.getStContext?.()?.chatId || '');
    if (lastActiveChatId && lastActiveChatId !== nextChatId) {
      clearWidgetPendingBuffer(null, { chatId: lastActiveChatId });
    }
    lastActiveChatId = nextChatId;
    adapter.resetFloorToLatest();
    void adapter.ensureUnlockedLazyWidgetsLoaded?.({ reason: 'chat-changed' });
    refreshAll();
    debouncedPortraitRescan();
  });
  onStEvent(evTypes.MESSAGE_RECEIVED || 'message_received', () => {
    ensureMvuEventsBound();
    void adapter.ensureUnlockedLazyWidgetsLoaded?.({ reason: 'message-received' });
    adapter.ingestLatestL2WidgetSidecars?.(null, { source: 'message-received' });
    refreshAll();
    maybeTriggerAutoExtraAnalysis();
  });
  onStEvent(evTypes.MESSAGE_SWIPED || 'message_swiped', (messageId) => {
    // Only trigger destructive floor rollback when swiping to a brand-new empty swipe;
    // browsing existing non-empty historic swipes preserves cached sidecar & idempotency state.
    const liveCtx = adapter.getStContext?.();
    const chatArr = Array.isArray(liveCtx?.chat) ? liveCtx.chat : [];
    const resolvedIdx =
      typeof messageId === 'number' && Number.isFinite(messageId) && messageId >= 0
        ? messageId
        : chatArr.length - 1;
    const swipedMsg = resolvedIdx >= 0 && resolvedIdx < chatArr.length ? chatArr[resolvedIdx] : null;
    const activeSwipeIdx = typeof swipedMsg?.swipe_id === 'number' ? swipedMsg.swipe_id : null;
    const activeSwipeText =
      activeSwipeIdx !== null && Array.isArray(swipedMsg?.swipes)
        ? swipedMsg.swipes[activeSwipeIdx]
        : swipedMsg?.mes;
    const isNewEmptySwipe = !swipedMsg || !String(activeSwipeText ?? '').trim();
    if (isNewEmptySwipe) {
      const rollbackMeta = { reason: 'swipe' };
      if (messageId !== undefined && messageId !== null) {
        rollbackMeta.messageId = messageId;
      }
      adapter.handleFloorRollback?.(rollbackMeta);
    }
    void adapter.ensureUnlockedLazyWidgetsLoaded?.({ reason: 'message-swiped' });
    adapter.ingestLatestL2WidgetSidecars?.(null, { source: 'message-swiped' });
    refreshAll();
  });
  onStEvent(evTypes.MESSAGE_EDITED || 'message_edited', () => {
    void adapter.ensureUnlockedLazyWidgetsLoaded?.({ reason: 'message-edited' });
    adapter.ingestLatestL2WidgetSidecars?.(null, { source: 'message-edited' });
    refreshAll();
  });
  onStEvent(evTypes.MESSAGE_DELETED || 'message_deleted', (messageId) => {
    const rollbackMeta = { reason: 'delete' };
    if (messageId !== undefined && messageId !== null) {
      rollbackMeta.messageId = messageId;
    }
    adapter.handleFloorRollback?.(rollbackMeta);
    refreshAll();
  });
  onStEvent(evTypes.CHARACTER_MESSAGE_RENDERED || 'character_message_rendered', () => {
    setStreamingState(false);
    ensureMvuEventsBound();
    adapter.runDomPurifierIfEnabled();
    void adapter.ensureUnlockedLazyWidgetsLoaded?.({ reason: 'character-rendered' });
    adapter.ingestLatestL2WidgetSidecars?.(null, { source: 'character-rendered' });
    refreshAll();
    debouncedPortraitRescan();
  });

  // Guard secondary MVU extra-model calls & safely strip transient `<MysticEyeData>` from `evData.chat`
  const beforeGenEvent =
    evTypes.CHAT_COMPLETION_PROMPT_READY || 'chat_completion_prompt_ready';
  const scanPending = snap => snap.activeOnDaoyuan && snap.settings?.enabled !== false &&
    snap.settings?.enableProtocolInjection !== false && !snap.settings?.extraApi?.enabled &&
    (hasUnsentMainScan(snap.statData) || Boolean(prepareDaoquDelta(adapter.getPromptConfig(), snap.statData, {
      getWidgetState: adapter.getL2WidgetState, getUiSettings: adapter.getL2WidgetUiSettings,
    }, 'main-chat')));
  const injectPrompt = async (evData, finalTurn = null) => {
    const primaryMvu = resolveCrossFrameMvuAndTavernHelper(win).primaryMvu || win.Mvu;
    const extraStatus = adapter.getExtraApiStatus?.();
    const isInternalExtra = Boolean(extraStatus && (extraStatus.running || extraStatus.state === 'running'));
    // The fully assembled normal turn has unambiguous host provenance.
    // Short normal chats may contain the same MVU keywords as background
    // jobs. Keep the explicit extra-model and update locks in either case.
    const isExtra = isInternalExtra || isExtraModelAnalysisCall(
      finalTurn ? { type: 'normal' } : evData, primaryMvu, adapter.getExtraAnalysisLock()
    );
    if (!isExtra && (adapter.getInFlightLazyWidgetIds?.().length || 0) > 0) {
      await adapter.waitForInFlightLazyWidgets?.(1800);
    }
    const snap = adapter.getSnapshot();
    const preview = evData?.dryRun || evData?.isPreview;
    if (finalTurn && (!isCurrentTurn(finalTurn) || (!finalTurn.deferred && !scanPending(snap)))) return;
    // A raw request can arrive even *between* MESSAGE_SENT and the real
    // prompt. Sanitize it, but leave the action untouched until final assembly.
    const defer = !finalTurn && !preview && evTypes.GENERATE_AFTER_DATA && scanPending(snap);
    const activeDaoyuan = isDaoyuanCardActive(adapter.getStContext(), snap.statData);
    sanitizeTransientPromptChat(
      evData,
      activeDaoyuan,
      isExtra || defer,
      snap.settings?.enabled !== false,
      { isInternalExtraRequest: isInternalExtra }
    );
    if (defer) {
      if (isCurrentTurn(mainTurn)) mainTurn.deferred = true;
      return;
    }
    if (!preview && !isExtra && isCurrentTurn(mainTurn)) mainTurn.handled = true;
    adapter.syncPrompt(isExtra);
    await adapter.injectMainChatPromptsOnReady?.(evData, isExtra);
  };
  onStEvent(beforeGenEvent, evData => injectPrompt(evData));
  onStEvent(evTypes.GENERATE_AFTER_DATA, async (data, dryRun) => {
    const turn = mainTurn;
    if (dryRun || data?.dryRun || data?.isPreview || turn?.handled || !isCurrentTurn(turn)) return;
    if (data?.isQuiet || data?.quiet_prompt || (data?.type && data.type !== turn.kind)) return;
    const omitDaoqu = !turn.message;
    if (Array.isArray(data?.prompt) && data.prompt.length) {
      await injectPrompt({ chat:data.prompt, omitDaoqu }, turn);
    } else if (typeof data?.prompt === 'string' && data.prompt.trim()) {
      // Text completions have a single prompt and no chat-ready event.
      // Keep the original ending (including any assistant prefix) intact.
      const chat = [{ role:'user', content:data.prompt }];
      await injectPrompt({ chat, omitDaoqu }, turn);
      const prefix = chat.filter(m => m.__dyqTransientInject).map(m => m.content).join('\n\n');
      if (prefix) data.prompt = prefix + '\n\n' + data.prompt;
    }
  });

  const onUnload = () => {
    activeBootCleanup?.();
    activeBootCleanup = null;
  };
  try {
    win.addEventListener?.('pagehide', onUnload);
    win.addEventListener?.('unload', onUnload);
    unbinders.push(() => {
      win.removeEventListener?.('pagehide', onUnload);
      win.removeEventListener?.('unload', onUnload);
    });
  } catch {
    // ignore
  }

  // Non-blocking fortune-gated lazy wakeup on boot (0-network for unmatched widgets)
  void adapter.ensureUnlockedLazyWidgetsLoaded?.({ reason: 'boot' });

  adapter.syncPrompt(false);
  adapter.runDomPurifierIfEnabled();
  const { snap: bootSnap = null } = (await hud.refresh()) || {};
  settingsBinding?.updateStatus?.(bootSnap);

  activeBootCleanup = () => {
    setStreamingState(false);
    refreshAll.cancel();
    debouncedPortraitRescan.cancel();
    maybeTriggerAutoExtraAnalysis.cancel();
    apiBridge.destroy();
    for (const off of unbinders) {
      try {
        off();
      } catch {
        // ignore
      }
    }
    settingsBinding?.cleanup?.();
    hud.destroy();
    adapter.destroy();
  };

  return {
    adapter,
    hud,
    api: apiBridge.api,
    cleanup: activeBootCleanup,
  };
}

if (typeof window !== 'undefined' && window.SillyTavern?.getContext) {
  if (typeof window.jQuery === 'function') {
    window.jQuery(() => {
      bootDaoyuanMysticEyeExtension();
    });
  } else {
    Promise.resolve().then(() => bootDaoyuanMysticEyeExtension());
  }
}
