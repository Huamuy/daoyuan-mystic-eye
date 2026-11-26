/**
 * SillyTavern Native Third-Party Extension Entry (`daoyuan-mystic-eye/index.js`, v1.0.0).
 *
 * Host Compatibility Guarantees:
 *  - Zero fragile relative host script imports (works in both `public/scripts/extensions/third-party/`
 *    and `data/<user>/extensions/`, plus TauriTavern & AIS environments).
 *  - ZERO `DOMContentLoaded` reliance; boots cleanly via jQuery `$(...)` or immediate async microtask.
 *  - Fetches `settings.html` strictly via `new URL('./settings.html', import.meta.url)` and mounts into `#extensions_settings2`.
 *  - Subscribes to `Mvu.events.*` constants and SillyTavern `event_types.*` with clean teardown and debounced refresh.
 */

import { getLoadedChunkNames } from './core/chunkLoader.js';
import { activateNativeTakeoverAndSweepLegacy } from './core/legacyMigration.js';
import { isExtraModelAnalysisCall } from './core/s012Protocol.js';
import { createStHostAdapter, waitMvuReadySafe } from './core/stHostAdapter.js';
import { createDaoyuanExtensionHud } from './modules/hudRenderer.js';

let activeBootCleanup = null;

function debounce(fn, waitMs = 90) {
  let timer = null;
  return (...args) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      fn(...args);
    }, waitMs);
  };
}

/**
 * Mounts `settings.html` into `#extensions_settings2` (or `#extensions_settings` fallback)
 * and wires interactive controls to `stHostAdapter` + `hudInstance`.
 */
async function mountExtensionSettingsPanel(adapter, hudInstance) {
  const doc = typeof document !== 'undefined' ? document : null;
  if (!doc) return () => {};

  const container =
    doc.querySelector('#extensions_settings2') ||
    doc.querySelector('#extensions_settings');
  if (!container) return () => {};

  // Avoid duplicate mount on hot reload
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
  if (!htmlText) return () => {};

  const tempWrap = doc.createElement('div');
  tempWrap.innerHTML = htmlText.trim();
  const panelEl = tempWrap.firstElementChild;
  if (!panelEl) return () => {};
  container.appendChild(panelEl);

  const syncFormFromSettings = () => {
    const snap = adapter.getSnapshot();
    const s = snap.settings || {};

    const chkEnabled = panelEl.querySelector('#dyq-ext-enabled');
    const chkPurifier = panelEl.querySelector('#dyq-ext-purifier');
    const selTheme = panelEl.querySelector('#dyq-ext-theme');
    const selGender = panelEl.querySelector('#dyq-ext-gender-filter');
    const selMaxW = panelEl.querySelector('#dyq-ext-max-width');
    const statusEl = panelEl.querySelector('#dyq-ext-live-status');

    if (chkEnabled) chkEnabled.checked = s.enabled !== false;
    if (chkPurifier) chkPurifier.checked = s.enableDomPurifier !== false;
    if (selTheme) selTheme.value = String(s.theme || 'pine-gold');
    if (selGender) selGender.value = String(s.genderFilterMode || 'opposite-only');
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
    } else if (t.id === 'dyq-ext-theme') {
      adapter.onUpdateSettings({ theme: String(t.value) });
    } else if (t.id === 'dyq-ext-gender-filter') {
      adapter.onUpdateSettings({ genderFilterMode: String(t.value) });
    } else if (t.id === 'dyq-ext-max-width') {
      adapter.onUpdateSettings({ hudMaxWidthPx: Number(t.value) || 940 });
    }
    hudInstance.refresh().then(syncFormFromSettings);
  };

  const onClick = (ev) => {
    const btn = ev.target.closest('button');
    if (!btn) return;
    if (btn.id === 'dyq-ext-toggle-hud') {
      hudInstance.toggleMinimized();
    } else if (btn.id === 'dyq-ext-reset-coords') {
      hudInstance.resetPositions();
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

  // 1. Activate native takeover flag & sweep legacy v0.20~v0.28 prompts/orbs
  activateNativeTakeoverAndSweepLegacy({
    win,
    stContext,
    tavernHelper: win.TavernHelper,
  });

  // 2. Wait safely for MVU if present (with timeout guard)
  await waitMvuReadySafe(3000);

  // 3. Create host adapter & isomorphic HUD
  const adapter = createStHostAdapter();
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

  // 4. Register SillyTavern & MVU lifecycle events with clean unbind handles
  const unbinders = [];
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

  onStEvent(evTypes.CHAT_CHANGED || 'chatLoaded', () => {
    adapter.resetFloorToLatest();
    refreshAll();
  });
  onStEvent(evTypes.MESSAGE_RECEIVED || 'message_received', refreshAll);
  onStEvent(evTypes.MESSAGE_SWIPED || 'message_swiped', refreshAll);
  onStEvent(evTypes.MESSAGE_EDITED || 'message_edited', refreshAll);
  onStEvent(evTypes.MESSAGE_DELETED || 'message_deleted', refreshAll);
  onStEvent(evTypes.CHARACTER_MESSAGE_RENDERED || 'character_message_rendered', () => {
    adapter.runDomPurifierIfEnabled();
    refreshAll();
  });

  // Guard secondary MVU extra-model analysis calls so Stage-1 prompt stays silent during extra parse
  const beforeGenEvent =
    evTypes.CHAT_COMPLETION_PROMPT_READY || 'chat_completion_prompt_ready';
  onStEvent(beforeGenEvent, (evData) => {
    const isExtra = isExtraModelAnalysisCall(evData, win.Mvu, false);
    adapter.syncPrompt(isExtra);
  });

  // MVU variable events MUST use `Mvu.events.*` enum constants
  const mvuEvents = win?.Mvu?.events;
  const thEventOn = win?.TavernHelper?.eventOn;
  if (mvuEvents && typeof thEventOn === 'function') {
    const bindMvu = (evKey, fn) => {
      if (!evKey) return;
      const stopHandle = thEventOn(evKey, fn);
      if (typeof stopHandle?.stop === 'function') {
        unbinders.push(() => stopHandle.stop());
      } else if (typeof stopHandle === 'function') {
        unbinders.push(stopHandle);
      }
    };

    bindMvu(mvuEvents.VARIABLE_INITIALIZED, refreshAll);
    bindMvu(mvuEvents.VARIABLE_UPDATE_STARTED, () => {
      adapter.setExtraAnalysisLock(true);
    });
    bindMvu(mvuEvents.VARIABLE_UPDATE_ENDED, () => {
      adapter.setExtraAnalysisLock(false);
      refreshAll();
    });
  } else if (mvuEvents && evSource) {
    onStEvent(mvuEvents.VARIABLE_INITIALIZED, refreshAll);
    onStEvent(mvuEvents.VARIABLE_UPDATE_ENDED, refreshAll);
  }

  // Initial sync & render
  adapter.syncPrompt(false);
  adapter.runDomPurifierIfEnabled();
  await hud.refresh();
  settingsBinding?.updateStatus?.();

  activeBootCleanup = () => {
    for (const off of unbinders) {
      try {
        off();
      } catch {
        // ignore
      }
    }
    settingsBinding?.cleanup?.();
    hud.destroy();
  };

  return {
    adapter,
    hud,
    cleanup: activeBootCleanup,
  };
}

// Auto-boot only when running inside an active SillyTavern host window
if (typeof window !== 'undefined' && window.SillyTavern?.getContext) {
  if (typeof window.jQuery === 'function') {
    window.jQuery(() => {
      bootDaoyuanMysticEyeExtension();
    });
  } else {
    Promise.resolve().then(() => bootDaoyuanMysticEyeExtension());
  }
}
