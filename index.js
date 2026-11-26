/**
 * SillyTavern Native Third-Party Extension Entry (`daoyuan-mystic-eye/index.js`, v1.0.0).
 *
 * Host Compatibility Guarantees:
 *  - Zero fragile relative host script imports (works in both `public/scripts/extensions/third-party/`
 *    and `data/<user>/extensions/`, plus TauriTavern & AIS environments).
 *  - ZERO `DOMContentLoaded` reliance; boots cleanly via jQuery `$(...)` or immediate async microtask.
 *  - Fetches `settings.html` strictly via `new URL('./settings.html', import.meta.url)` and mounts into `#extensions_settings2`.
 *  - Subscribes to `Mvu.events.*` constants (incl. zod & typo fallback), SillyTavern `event_types.*`,
 *    and a debounced `#chat` MutationObserver for streaming `<MysticEyeData>` purification with clean teardown.
 */

import { getLoadedChunkNames } from './core/chunkLoader.js';
import { activateNativeTakeoverAndSweepLegacy } from './core/legacyMigration.js';
import {
  isDaoyuanCardActive,
  isExtraModelAnalysisCall,
  sanitizeTransientPromptChat,
} from './core/s012Protocol.js';
import { createStHostAdapter, waitMvuReadySafe } from './core/stHostAdapter.js';
import { createDaoyuanExtensionHud } from './modules/hudRenderer.js';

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
 * and wires interactive controls to `stHostAdapter` + `hudInstance`.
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

  const syncFormFromSettings = () => {
    const snap = adapter.getSnapshot();
    const s = snap.settings || {};

    const chkEnabled = panelEl.querySelector('#dyq-ext-enabled');
    const chkPurifier = panelEl.querySelector('#dyq-ext-purifier');
    const chkSniff = panelEl.querySelector('#dyq-ext-portrait-sniff');
    const selTheme = panelEl.querySelector('#dyq-ext-theme');
    const selGender = panelEl.querySelector('#dyq-ext-gender-filter');
    const selMaxW = panelEl.querySelector('#dyq-ext-max-width');
    const statusEl = panelEl.querySelector('#dyq-ext-live-status');

    if (chkEnabled) chkEnabled.checked = s.enabled !== false;
    if (chkPurifier) chkPurifier.checked = s.enableDomPurifier !== false;
    if (chkSniff) chkSniff.checked = s.portraitAutoSniff !== false;
    if (selTheme) selTheme.value = String(s.theme || 'pine-gold');
    if (selGender) selGender.value = String(s.genderFilterMode || 'male-strict-female-bi');
    if (selMaxW) selMaxW.value = String(s.hudMaxWidthPx || 940);

    if (statusEl) {
      const chunks = getLoadedChunkNames();
      statusEl.textContent = snap.activeOnDaoyuan
        ? `当前状态：《道渊》作用域已激活 · 已按需挂载 ${chunks.length} 个分片`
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
    } else if (t.id === 'dyq-ext-theme') {
      adapter.onUpdateSettings({ theme: String(t.value) });
    } else if (t.id === 'dyq-ext-gender-filter') {
      adapter.onUpdateSettings({ genderFilterMode: String(t.value) });
    } else if (t.id === 'dyq-ext-max-width') {
      adapter.onUpdateSettings({ hudMaxWidthPx: Number(t.value) || 940 });
    }
    hudInstance.refresh().then(syncFormFromSettings);
  };

  const onClick = async (ev) => {
    const btn = ev.target.closest('button');
    if (!btn) return;
    if (btn.id === 'dyq-ext-toggle-hud') {
      hudInstance.toggleMinimized();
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
        } catch {
          // ignore
        }
      }
    }
  };

  panelEl.addEventListener('change', onChange);
  panelEl.addEventListener('click', onClick);
  syncFormFromSettings();

  return {
    updateStatus: syncFormFromSettings,
    cleanup: () => {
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

  await waitMvuReadySafe(3000);

  const adapter = createStHostAdapter();
  await adapter.ensurePortraitManager();

  const hud = createDaoyuanExtensionHud(adapter);
  const settingsBinding = await mountExtensionSettingsPanel(adapter, hud);

  const refreshAll = debounce(async () => {
    activateNativeTakeoverAndSweepLegacy({
      win,
      stContext: adapter.getStContext(),
      tavernHelper: win.TavernHelper,
    });
    adapter.syncPrompt(false);
    adapter.runDomPurifierIfEnabled();
    await hud.refresh();
    settingsBinding?.updateStatus?.();
  }, 80);

  const debouncedPurify = debounce(() => {
    const snap = adapter.getSnapshot();
    if (snap.activeOnDaoyuan && snap.settings?.enableDomPurifier !== false) {
      adapter.runDomPurifierIfEnabled();
    }
  }, 60);

  const unbinders = [];

  // Bidirectional sync when settings or portraits change asynchronously
  unbinders.push(
    adapter.onPortraitChange(() => {
      hud.handlePortraitUpdate?.();
    })
  );

  // Streaming MutationObserver on `#chat` for zero-flicker `<MysticEyeData>` hiding
  const chatEl = win?.document?.querySelector?.('#chat');
  if (chatEl && typeof MutationObserver !== 'undefined') {
    const chatObserver = new MutationObserver(() => {
      debouncedPurify();
    });
    chatObserver.observe(chatEl, { childList: true, subtree: true, characterData: true });
    unbinders.push(() => {
      debouncedPurify.cancel();
      chatObserver.disconnect();
    });
  }

  const evSource = stContext.eventSource;
  const evTypes = stContext.event_types || {};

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

  const debouncedPortraitRescan = debounce(() => {
    const pm = adapter.getPortraitManager?.();
    const allowRemote = (pm?.getLastScanReport?.()?.officialCatalogCount || 0) === 0;
    void adapter.triggerPortraitRescan?.(allowRemote);
  }, 320);

  onStEvent(evTypes.CHAT_CHANGED || 'chatLoaded', () => {
    adapter.resetFloorToLatest();
    refreshAll();
    debouncedPortraitRescan();
  });
  onStEvent(evTypes.MESSAGE_RECEIVED || 'message_received', refreshAll);
  onStEvent(evTypes.MESSAGE_SWIPED || 'message_swiped', refreshAll);
  onStEvent(evTypes.MESSAGE_EDITED || 'message_edited', refreshAll);
  onStEvent(evTypes.MESSAGE_DELETED || 'message_deleted', refreshAll);
  onStEvent(evTypes.CHARACTER_MESSAGE_RENDERED || 'character_message_rendered', () => {
    adapter.runDomPurifierIfEnabled();
    refreshAll();
    debouncedPortraitRescan();
  });

  // Guard secondary MVU extra-model calls & safely strip transient `<MysticEyeData>` from `evData.chat`
  const beforeGenEvent =
    evTypes.CHAT_COMPLETION_PROMPT_READY || 'chat_completion_prompt_ready';
  onStEvent(beforeGenEvent, (evData) => {
    const isExtra = isExtraModelAnalysisCall(evData, win.Mvu, adapter.getExtraAnalysisLock());
    const snap = adapter.getSnapshot();
    const activeDaoyuan = isDaoyuanCardActive(adapter.getStContext(), snap.statData);
    sanitizeTransientPromptChat(
      evData,
      activeDaoyuan,
      isExtra,
      snap.settings?.enabled !== false
    );
    adapter.syncPrompt(isExtra);
  });

  // MVU variable events using `Mvu.events.*` constants + zod + historical typo fallback
  const mvuEvents = win?.Mvu?.events;
  const thEventOn = win?.TavernHelper?.eventOn;
  const bindMvu = (evKey, fn) => {
    if (!evKey) return;
    if (typeof thEventOn === 'function') {
      const stopHandle = thEventOn(evKey, fn);
      if (typeof stopHandle?.stop === 'function') {
        unbinders.push(() => stopHandle.stop());
      } else if (typeof stopHandle === 'function') {
        unbinders.push(stopHandle);
      }
    } else if (evSource) {
      onStEvent(evKey, fn);
    }
  };

  if (mvuEvents) {
    bindMvu(mvuEvents.VARIABLE_INITIALIZED, refreshAll);
    if (mvuEvents.VARIABLE_INITIALIZED !== 'mag_variable_initiailized') {
      bindMvu('mag_variable_initiailized', refreshAll);
    }
    bindMvu(mvuEvents.VARIABLE_UPDATE_STARTED, () => {
      adapter.setExtraAnalysisLock(true);
    });
    const onMvuEnded = () => {
      adapter.setExtraAnalysisLock(false);
      refreshAll();
    };
    bindMvu(mvuEvents.VARIABLE_UPDATE_ENDED, onMvuEnded);
    bindMvu('mag_variable_update_ended_for_zod', onMvuEnded);
  }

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

  adapter.syncPrompt(false);
  adapter.runDomPurifierIfEnabled();
  await hud.refresh();
  settingsBinding?.updateStatus?.();

  activeBootCleanup = () => {
    refreshAll.cancel();
    debouncedPurify.cancel();
    debouncedPortraitRescan.cancel();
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
