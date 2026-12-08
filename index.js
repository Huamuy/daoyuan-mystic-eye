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
import { activateNativeTakeoverAndSweepLegacy } from './core/legacyMigration.js';
import { createPluginApiBridge } from './core/pluginApiBridge.js';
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
import { clearWidgetPendingBuffer, subscribeL2Widgets } from './modules/l2WidgetRegistry.js';
import { parseL2WidgetRepoSpec } from './core/l2WidgetLazyLoader.js';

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

  const setCloudL2StatusLine = (msg, tone = 'idle') => {
    const el = panelEl.querySelector('#dyq-cloud-l2-status');
    if (!el) return;
    el.textContent = String(msg || '');
    el.dataset.tone = tone;
  };

  const escHtml = (v) =>
    String(v ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const renderCloudL2Section = () => {
    const cloudCfg = adapter.getL2WidgetCloudConfig?.() || {
      repoOwner: 'Huamuy',
      repoName: 'daoyuan-mystic-eye',
      branch: 'l2-widgets',
      customCdnBaseUrl: '',
    };
    const inpRepo = panelEl.querySelector('#dyq-cloud-l2-repo');
    const inpBranch = panelEl.querySelector('#dyq-cloud-l2-branch');
    const inpCdn = panelEl.querySelector('#dyq-cloud-l2-cdn');
    const listEl = panelEl.querySelector('#dyq-cloud-l2-list');
    const repoText = `${cloudCfg.repoOwner}/${cloudCfg.repoName}`;
    if (inpRepo && doc.activeElement !== inpRepo) inpRepo.value = repoText;
    if (inpBranch && doc.activeElement !== inpBranch) inpBranch.value = cloudCfg.branch || 'l2-widgets';
    if (inpCdn && doc.activeElement !== inpCdn) inpCdn.value = cloudCfg.customCdnBaseUrl || '';

    const statuses = adapter.getLazyWidgetStatuses?.() || [];
    if (listEl) {
      if (statuses.length === 0) {
        listEl.innerHTML =
          '<div class="dyq-cloud-l2-empty">当前门控清单为空（未内置外部二级组件，也可点击上方同步拉取云端清单）。</div>';
      } else {
        listEl.innerHTML = statuses
          .map((item) => {
            let badgeText = '休眠省流';
            let badgeCls = 'is-dormant';
            if (item.state === 'loading') {
              badgeText = '下载中…';
              badgeCls = 'is-loading';
            } else if (item.state === 'loaded') {
              if (item.source === 'local-chunk') {
                badgeText = `本地已载 v${item.version}`;
                badgeCls = 'is-local';
              } else if (item.source === 'idb-cache' || item.source === 'remote-cdn') {
                badgeText = `云端已缓存 v${item.version}`;
                badgeCls = 'is-cached';
              } else {
                badgeText = `已就绪 v${item.version}`;
                badgeCls = 'is-local';
              }
            } else if (item.state === 'error') {
              badgeText = '拉取失败';
              badgeCls = 'is-error';
            }
            const gateSummary =
              Array.isArray(item.matchFortunes) && item.matchFortunes.length > 0
                ? item.matchFortunes.slice(0, 3).join(' / ')
                : '常驻组件';
            const retryBtn =
              item.state === 'error'
                ? `<button type="button" class="menu_button dyq-cloud-l2-retry" data-dyq-cloud-retry="${escHtml(item.id)}">重试</button>`
                : '';
            return `<div class="dyq-cloud-l2-item" data-dyq-cloud-wid="${escHtml(item.id)}">
              <div class="dyq-cloud-l2-item-main">
                <span class="dyq-cloud-l2-item-title">${escHtml(item.icon || '◈')} ${escHtml(item.title || item.id)}</span>
                <span class="dyq-cloud-l2-item-sub" title="${escHtml(item.error || gateSummary)}">${escHtml(item.state === 'error' && item.error ? item.error : `门控：${gateSummary}`)}</span>
              </div>
              <div class="dyq-cloud-l2-item-ops">
                <span class="dyq-cloud-l2-badge ${badgeCls}">${escHtml(badgeText)}</span>
                ${retryBtn}
              </div>
            </div>`;
          })
          .join('');
      }
    }
  };

  const syncFormFromSettings = () => {
    const snap = adapter.getSnapshot();
    const s = snap.settings || {};
    const api = normalizeExtraApiConfig(s.extraApi);
    const pm = adapter.getPromptConfig?.() || s.promptManager || { mode: 'builtin-stack', presetTarget: 'in_use', entries: [] };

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

    // Extra API & Vertex AI controls (100% aligned with settings.html IDs)
    const chkApiEnabled = panelEl.querySelector('#dyq-api-enabled');
    const chkApiAuto = panelEl.querySelector('#dyq-api-auto-parse');
    const selProvider = panelEl.querySelector('#dyq-api-provider');
    const inpBaseUrl = panelEl.querySelector('#dyq-api-base-url');
    const inpApiKey = panelEl.querySelector('#dyq-api-key');
    const inpModel = panelEl.querySelector('#dyq-api-model');
    const inpTimeout = panelEl.querySelector('#dyq-api-timeout');

    const selVertexMode = panelEl.querySelector('#dyq-vertex-mode');
    const inpVertexExpressKey = panelEl.querySelector('#dyq-vertex-express-key');
    const inpVertexProjectId = panelEl.querySelector('#dyq-vertex-project-id');
    const inpVertexLocation = panelEl.querySelector('#dyq-vertex-location');
    const selVertexAuth = panelEl.querySelector('#dyq-vertex-auth-type');
    const inpVertexSaJson = panelEl.querySelector('#dyq-vertex-sa-json');
    const inpVertexToken = panelEl.querySelector('#dyq-vertex-access-token');
    const inpVertexBaseUrl = panelEl.querySelector('#dyq-vertex-base-url');

    if (chkApiEnabled) chkApiEnabled.checked = Boolean(api.enabled);
    if (chkApiAuto) chkApiAuto.checked = Boolean(api.autoParseOnMissing);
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
    if (selProvider) selProvider.value = api.provider;
    if (inpBaseUrl && doc.activeElement !== inpBaseUrl) inpBaseUrl.value = api.baseUrl;
    if (inpApiKey && doc.activeElement !== inpApiKey) inpApiKey.value = api.apiKey;
    if (inpModel && doc.activeElement !== inpModel) inpModel.value = api.model;
    if (inpTimeout && doc.activeElement !== inpTimeout) inpTimeout.value = String(api.timeoutSec);

    if (selVertexMode) selVertexMode.value = api.vertexMode || 'express';
    if (inpVertexExpressKey && doc.activeElement !== inpVertexExpressKey) inpVertexExpressKey.value = api.apiKey;
    if (inpVertexProjectId && doc.activeElement !== inpVertexProjectId) inpVertexProjectId.value = api.vertexProjectId || '';
    if (inpVertexLocation && doc.activeElement !== inpVertexLocation) inpVertexLocation.value = api.vertexLocation || 'global';
    if (selVertexAuth) selVertexAuth.value = api.vertexAuthType || 'service-account';
    if (inpVertexSaJson && doc.activeElement !== inpVertexSaJson) inpVertexSaJson.value = api.vertexServiceAccountJson || '';
    if (inpVertexToken && doc.activeElement !== inpVertexToken) inpVertexToken.value = api.vertexAccessToken || '';
    if (inpVertexBaseUrl && doc.activeElement !== inpVertexBaseUrl) inpVertexBaseUrl.value = api.baseUrl || '';

    const isNative = api.provider === 'st-native';
    const isVertex = api.provider === 'vertex';
    panelEl.querySelectorAll('.dyq-api-std-only').forEach((el) => {
      el.classList.toggle('is-hidden', isNative || isVertex);
    });
    panelEl.querySelectorAll('.dyq-api-vertex-only').forEach((el) => {
      el.classList.toggle('is-hidden', !isVertex);
    });
    panelEl.querySelectorAll('.dyq-api-model-only').forEach((el) => {
      el.classList.toggle('is-hidden', isNative);
    });
    if (isVertex) {
      const isExpress = (api.vertexMode || 'express') === 'express';
      const isSa = (api.vertexAuthType || 'service-account') === 'service-account';
      panelEl.querySelectorAll('.dyq-vertex-express-only').forEach((el) => el.classList.toggle('is-hidden', !isExpress));
      panelEl.querySelectorAll('.dyq-vertex-gcp-only').forEach((el) => el.classList.toggle('is-hidden', isExpress));
      panelEl.querySelectorAll('.dyq-vertex-sa-only').forEach((el) => el.classList.toggle('is-hidden', isExpress || !isSa));
      panelEl.querySelectorAll('.dyq-vertex-token-only').forEach((el) => el.classList.toggle('is-hidden', isExpress || isSa));
    }

    // Prompt Manager summary controls
    const selPmMode = panelEl.querySelector('#dyq-pm-mode');
    const selPmPreset = panelEl.querySelector('#dyq-pm-preset-target');
    const pmPresetWrap = panelEl.querySelector('#dyq-pm-preset-target-wrap');
    const chkPmSuppress = panelEl.querySelector('#dyq-pm-suppress-main');
    const pmStatusEl = panelEl.querySelector('#dyq-pm-status-line');
    const pmMode = pm.mode || 'builtin-stack';
    const isPresetMode = pmMode !== 'builtin-stack';
    if (selPmMode) selPmMode.value = pmMode;
    if (pmPresetWrap) pmPresetWrap.classList.toggle('is-hidden', !isPresetMode);
    if (chkPmSuppress) chkPmSuppress.checked = pm.suppressMainCoreWhenExtraEnabled !== false;
    const presetInfo = adapter.listTavernPresets?.() || { names: [], activeName: '', currentName: '' };
    const activePresetName = String(presetInfo.activeName || presetInfo.currentName || '').trim();
    if (selPmPreset) {
      const rawTargetVal = String(pm.presetTarget || 'in_use');
      const targetVal =
        pm.uploadedPresetJson && rawTargetVal.startsWith('uploaded:') ? '__uploaded__' : rawTargetVal;
      const dedupPresetNames = (presetInfo.names || []).filter((n) => {
        const sName = String(n || '').trim();
        if (!sName) return false;
        if (pm.uploadedPresetJson && sName.startsWith('uploaded:')) return false;
        return true;
      });
      const opts = [
        `<option value="in_use">当前酒馆启用预设${activePresetName ? `（in_use · ${activePresetName}）` : '（in_use · 未检测到）'}</option>`,
        ...dedupPresetNames.map(
          (n) => `<option value="${String(n).replace(/"/g, '&quot;')}">${String(n)}</option>`
        ),
        pm.uploadedPresetJson
          ? `<option value="__uploaded__">本地上传：${String(pm.uploadedPresetName || '自定义预设')}</option>`
          : '',
      ].join('');
      selPmPreset.innerHTML = opts;
      selPmPreset.value = targetVal;
    }
    if (pmStatusEl) {
      const enabledCount = Array.isArray(pm.entries) ? pm.entries.filter((e) => e.enabled).length : 0;
      const targetSummary = isPresetMode
        ? ` · 预设目标：${pm.presetTarget === 'in_use' ? (activePresetName ? `in_use（${activePresetName}）` : 'in_use') : pm.presetTarget}`
        : ' · 仅按内置条目栈顺序编排';
      pmStatusEl.textContent = `当前模式：${pmMode} · 启用条目 ${enabledCount}/${pm.entries?.length || 0}${targetSummary}`;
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
        `就绪 · 上次解析 ${new Date(apiState.lastRunAt).toLocaleTimeString()} · ${api.provider}${api.model ? ` / ${api.model}` : ''}`,
        'ok'
      );
    } else if (api.enabled) {
      setApiStatusLine(
        `已启用独立解析（${api.provider}${api.provider === 'vertex' ? `·${api.vertexMode}/${api.vertexLocation}` : ''} · 超时 ${api.timeoutSec}s）`,
        'ok'
      );
    } else {
      setApiStatusLine('未启用 · 默认跟随主模型与原卡 MVU 解析', 'idle');
    }

    if (statusEl) {
      const chunks = getLoadedChunkNames();
      const lazyList = adapter.getLazyWidgetStatuses?.() || [];
      const loadedLazyCount = lazyList.filter((w) => w.state === 'loaded').length;
      statusEl.textContent = snap.activeOnDaoyuan
        ? `当前状态：《道渊》作用域已激活 · ${snap.floorLabel || '最新楼层'} · 已挂载 ${chunks.length} 个分片 · 二级组件 ${loadedLazyCount}/${lazyList.length} 已载`
        : '当前状态：非《道渊》角色卡 · 已自动休眠并清空提示词注入';
    }
    renderCloudL2Section();
  };

  const patchExtraApi = (partial) => {
    const snap = adapter.getSnapshot();
    const cur = normalizeExtraApiConfig(snap.settings?.extraApi);
    adapter.onUpdateSettings({
      extraApi: normalizeExtraApiConfig({ ...cur, ...partial }),
    });
  };

  const patchPromptManager = (partial) => {
    const cur = adapter.getPromptConfig?.() || {};
    adapter.onUpdateSettings({
      promptManager: { ...cur, ...partial },
    });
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
    } else if (t.id === 'dyq-api-enabled') {
      patchExtraApi({ enabled: Boolean(t.checked) });
    } else if (t.id === 'dyq-api-auto-parse') {
      patchExtraApi({ autoParseOnMissing: Boolean(t.checked) });
    } else if (t.id === 'dyq-api-provider') {
      patchExtraApi({ provider: String(t.value) });
    } else if (t.id === 'dyq-api-base-url' || t.id === 'dyq-vertex-base-url') {
      patchExtraApi({ baseUrl: String(t.value || '').trim() });
    } else if (t.id === 'dyq-api-key' || t.id === 'dyq-vertex-express-key') {
      patchExtraApi({ apiKey: String(t.value || '').trim() });
    } else if (t.id === 'dyq-api-model') {
      patchExtraApi({ model: String(t.value || '').trim() });
    } else if (t.id === 'dyq-api-timeout') {
      patchExtraApi({ timeoutSec: Number(t.value) || 180 });
    } else if (t.id === 'dyq-vertex-mode') {
      patchExtraApi({ vertexMode: String(t.value) });
    } else if (t.id === 'dyq-vertex-project-id') {
      patchExtraApi({ vertexProjectId: String(t.value || '').trim() });
    } else if (t.id === 'dyq-vertex-location') {
      patchExtraApi({ vertexLocation: String(t.value || 'global').trim() || 'global' });
    } else if (t.id === 'dyq-vertex-auth-type') {
      patchExtraApi({ vertexAuthType: String(t.value) });
    } else if (t.id === 'dyq-vertex-sa-json') {
      patchExtraApi({ vertexServiceAccountJson: String(t.value || '').trim() });
    } else if (t.id === 'dyq-vertex-access-token') {
      patchExtraApi({ vertexAccessToken: String(t.value || '').trim() });
    } else if (t.id === 'dyq-pm-mode') {
      patchPromptManager({ mode: String(t.value) });
    } else if (t.id === 'dyq-pm-preset-target') {
      patchPromptManager({ presetTarget: String(t.value), selectedPresetPromptIds: [] });
    } else if (t.id === 'dyq-pm-suppress-main') {
      patchPromptManager({ suppressMainCoreWhenExtraEnabled: Boolean(t.checked) });
    } else if (t.id === 'dyq-cloud-l2-repo' || t.id === 'dyq-cloud-l2-branch' || t.id === 'dyq-cloud-l2-cdn') {
      const repoRaw = String(panelEl.querySelector('#dyq-cloud-l2-repo')?.value || '').trim();
      const branchRaw = String(panelEl.querySelector('#dyq-cloud-l2-branch')?.value || '').trim();
      const cdnRaw = String(panelEl.querySelector('#dyq-cloud-l2-cdn')?.value || '').trim();
      const parsedRepo = parseL2WidgetRepoSpec(repoRaw);
      adapter.setL2WidgetCloudConfig?.({
        repoOwner: parsedRepo.repoOwner,
        repoName: parsedRepo.repoName,
        branch: branchRaw || parsedRepo.branch || 'l2-widgets',
        customCdnBaseUrl: cdnRaw,
      });
      setCloudL2StatusLine(
        `已保存云端源：${parsedRepo.repoOwner}/${parsedRepo.repoName}@${branchRaw || parsedRepo.branch || 'l2-widgets'}`,
        'ok'
      );
      renderCloudL2Section();
      return;
    }
    hudInstance.refresh().then(syncFormFromSettings);
  };

  const readDrawerDraftExtraApi = () => {
    const cur = normalizeExtraApiConfig(adapter.getSnapshot()?.settings?.extraApi);
    const prov = String(panelEl.querySelector('#dyq-api-provider')?.value || cur.provider || 'st-native');
    const isVertex = prov === 'vertex';
    const baseUrl = String(
      (isVertex
        ? panelEl.querySelector('#dyq-vertex-base-url')?.value
        : panelEl.querySelector('#dyq-api-base-url')?.value) ?? cur.baseUrl
    ).trim();
    const apiKey = String(
      (isVertex
        ? panelEl.querySelector('#dyq-vertex-express-key')?.value
        : panelEl.querySelector('#dyq-api-key')?.value) ?? ''
    ).trim();
    const model = String(panelEl.querySelector('#dyq-api-model')?.value ?? cur.model).trim();
    const timeoutVal = Number(panelEl.querySelector('#dyq-api-timeout')?.value);
    const vertexMode = String(panelEl.querySelector('#dyq-vertex-mode')?.value || cur.vertexMode || 'express');
    const vertexAuthType = String(panelEl.querySelector('#dyq-vertex-auth-type')?.value || cur.vertexAuthType || 'service-account');
    const vertexProjectId = String(panelEl.querySelector('#dyq-vertex-project-id')?.value ?? cur.vertexProjectId).trim();
    const vertexLocation = String(panelEl.querySelector('#dyq-vertex-location')?.value || cur.vertexLocation || 'global').trim() || 'global';
    const vertexServiceAccountJson = String(panelEl.querySelector('#dyq-vertex-sa-json')?.value ?? '').trim();
    const vertexAccessToken = String(panelEl.querySelector('#dyq-vertex-access-token')?.value ?? '').trim();
    return normalizeExtraApiConfig({
      ...cur,
      provider: prov,
      baseUrl,
      apiKey: apiKey || cur.apiKey,
      model,
      timeoutSec: Number.isFinite(timeoutVal) ? timeoutVal : cur.timeoutSec,
      vertexMode,
      vertexAuthType,
      vertexProjectId,
      vertexLocation,
      vertexServiceAccountJson: vertexServiceAccountJson || cur.vertexServiceAccountJson,
      vertexAccessToken: vertexAccessToken || cur.vertexAccessToken,
    });
  };

  const onClick = async (ev) => {
    const btn = ev.target.closest('button');
    if (!btn) return;
    if (btn.hasAttribute('data-dyq-output-mode')) {
      const targetMode = btn.getAttribute('data-dyq-output-mode') === 'extra-api' ? 'extra-api' : 'main-chat';
      const draftExtraApi = readDrawerDraftExtraApi();
      const res =
        typeof adapter.setOutputMode === 'function'
          ? adapter.setOutputMode(targetMode, { draftExtraApi })
          : null;
      syncFormFromSettings();
      hudInstance.syncTopbarControls?.();
      if (res?.switched) {
        setApiStatusLine(res.message || (targetMode === 'extra-api' ? '已切换为额外 API 输出' : '已切换为随 AI 直出'), 'ok');
        void hudInstance.refresh();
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
      setApiStatusLine('正在以基线楼层重新解析本层 MVU 变量与魔眼侧车…', 'running');
      try {
        const res = await adapter.reprocessLatestFloorVariables();
        if (res?.ok) {
          hudInstance.refreshAllMountedL2Widgets?.();
          await hudInstance.refresh?.(true);
          setApiStatusLine(res.message || `✓ 已重算 #${res.targetIdx} 楼 MVU 变量与魔眼侧车`, 'ok');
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
    } else if (btn.id === 'dyq-pm-open-hub') {
      hudInstance.openDrawer?.();
      hudInstance.openApiPopover?.('prompts');
    } else if (btn.id === 'dyq-pm-reset-core') {
      adapter.resetCorePrompts?.();
      syncFormFromSettings();
      window.toastr?.success?.('已恢复核心协议默认条目（自定义条目已保留）');
    } else if (btn.id === 'dyq-api-fetch-models') {
      btn.disabled = true;
      setApiStatusLine('正在拉取模型列表…', 'running');
      try {
        const res = await adapter.fetchExtraApiModels?.();
        const dl = panelEl.querySelector('#dyq-api-model-list');
        if (dl && Array.isArray(res?.models)) {
          dl.innerHTML = res.models
            .slice(0, 80)
            .map((m) => `<option value="${String(m).replace(/"/g, '&quot;')}"></option>`)
            .join('');
        }
        if (res?.ok) {
          const inpModel = panelEl.querySelector('#dyq-api-model');
          if (inpModel && !inpModel.value && res.models?.[0]) {
            inpModel.value = res.models[0];
            patchExtraApi({ model: res.models[0] });
          }
          setApiStatusLine(res.message || `已获取 ${res.models?.length || 0} 个模型`, 'ok');
          window.toastr?.success?.(res.message || '模型列表拉取成功');
        } else {
          setApiStatusLine(res?.message || res?.error || '拉取模型列表失败', 'error');
          window.toastr?.warning?.(res?.message || res?.error || '拉取模型列表失败');
        }
      } catch (err) {
        setApiStatusLine(err?.message || '拉取模型列表失败', 'error');
      } finally {
        btn.disabled = false;
      }
    } else if (btn.id === 'dyq-api-test') {
      btn.disabled = true;
      setApiStatusLine('正在发送极简探针测试连通性…', 'running');
      try {
        const res = await adapter.testExtraApiConnection?.();
        setApiStatusLine(res?.message || (res?.ok ? '连通正常' : '连接失败'), res?.ok ? 'ok' : 'error');
        if (res?.ok) window.toastr?.success?.(res.message);
        else window.toastr?.warning?.(res?.message || '连通性测试失败');
      } catch (err) {
        setApiStatusLine(err?.message || '连通性测试失败', 'error');
      } finally {
        btn.disabled = false;
      }
    } else if (btn.id === 'dyq-api-abort') {
      const abortRes = adapter.abortExtraApiRequest?.('用户从扩展设置中止了当前请求');
      syncFormFromSettings();
      setApiStatusLine(abortRes?.message || '已中止当前请求', 'idle');
      window.toastr?.info?.(abortRes?.message || '已中止当前请求');
    } else if (btn.id === 'dyq-api-run-now') {
      btn.disabled = true;
      const btnAbort = panelEl.querySelector('#dyq-api-abort');
      if (btnAbort) btnAbort.classList.remove('is-hidden');
      setApiStatusLine('正在通过独立 API 补全当前楼层天机… 可随时中止', 'running');
      try {
        const res = await adapter.runExtraSidecarAnalysis?.({ force: true });
        if (res?.ok) {
          await hudInstance.refresh();
          setApiStatusLine(res.message || '解析完成并已写入当前楼层', 'ok');
          window.toastr?.success?.(res.message || '独立模型天机解析完成');
        } else if (res?.aborted) {
          setApiStatusLine(res.message || '已手动中止当前请求', 'idle');
          window.toastr?.info?.(res.message || '已手动中止当前请求');
        } else {
          setApiStatusLine(res?.message || res?.error || '解析未成功', 'error');
          window.toastr?.warning?.(res?.message || res?.error || '解析未成功');
        }
      } catch (err) {
        setApiStatusLine(err?.message || '独立解析失败', 'error');
      } finally {
        btn.disabled = false;
        syncFormFromSettings();
      }
    } else if (btn.id === 'dyq-cloud-l2-sync') {
      btn.disabled = true;
      setCloudL2StatusLine('正在同步云端清单并预检已解锁二级组件…', 'running');
      try {
        const res = await adapter.syncCloudL2Widgets?.({ fetchRemoteManifest: true, forceReload: false });
        if (res?.ok) {
          setCloudL2StatusLine(res.message || '云端组件同步完成', 'ok');
          window.toastr?.success?.(res.message || '云端组件同步完成');
        } else {
          setCloudL2StatusLine(res?.message || res?.manifestError || '部分或全部云端组件拉取失败', 'error');
          window.toastr?.warning?.(res?.message || res?.manifestError || '云端组件同步未完全成功');
        }
        await hudInstance.refresh(true);
      } catch (err) {
        setCloudL2StatusLine(`同步异常：${err?.message || '网络不可用'}`, 'error');
      } finally {
        btn.disabled = false;
        renderCloudL2Section();
      }
    } else if (btn.id === 'dyq-cloud-l2-clear') {
      btn.disabled = true;
      setCloudL2StatusLine('正在清空云端组件缓存…', 'running');
      try {
        const res = await adapter.clearCloudL2WidgetCache?.();
        setCloudL2StatusLine(res?.message || '已清空 IndexedDB 云端插件缓存', 'ok');
        window.toastr?.info?.(res?.message || '已清空云端插件缓存');
      } catch (err) {
        setCloudL2StatusLine(`清空缓存异常：${err?.message || '未知错误'}`, 'error');
      } finally {
        btn.disabled = false;
        renderCloudL2Section();
      }
    } else if (btn.hasAttribute('data-dyq-cloud-retry')) {
      const wid = String(btn.getAttribute('data-dyq-cloud-retry') || '').trim();
      if (!wid) return;
      btn.disabled = true;
      setCloudL2StatusLine(`正在重新拉取组件「${wid}」…`, 'running');
      try {
        const res = await adapter.wakeLazyWidgetById?.(wid, { forceReload: true });
        if (res?.ok) {
          setCloudL2StatusLine(`组件「${wid}」重试加载成功`, 'ok');
          await hudInstance.refresh(true);
        } else {
          setCloudL2StatusLine(`组件「${wid}」仍加载失败：${res?.error || '网络受限'}`, 'error');
        }
      } catch (err) {
        setCloudL2StatusLine(`重试异常：${err?.message || '未知错误'}`, 'error');
      } finally {
        btn.disabled = false;
        renderCloudL2Section();
      }
    }
  };

  panelEl.addEventListener('change', onChange);
  panelEl.addEventListener('click', onClick);
  const offApiStatus = adapter.onExtraApiStatusChange?.(() => syncFormFromSettings());
  const offSettings = adapter.onSettingsChanged?.(() => syncFormFromSettings());
  const offLazyStatus = adapter.onLazyWidgetStatusChange?.(() => renderCloudL2Section());
  syncFormFromSettings();

  return {
    updateStatus: syncFormFromSettings,
    cleanup: () => {
      try {
        offApiStatus?.();
        offSettings?.();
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

  await waitMvuReadySafe(3000);

  const adapter = createStHostAdapter();
  await adapter.ensurePortraitManager();

  const hud = createDaoyuanExtensionHud(adapter);
  const settingsBinding = await mountExtensionSettingsPanel(adapter, hud);

  // Mount standardized global frontend JS API (`window.DaoyuanMysticEye`)
  const apiBridge = createPluginApiBridge({ win, adapter, hud });

  let isHostStreaming = false;
  const setStreamingState = (flag) => {
    isHostStreaming = Boolean(flag);
    adapter.setHostStreaming?.(isHostStreaming);
  };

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
    await hud.refresh();
    settingsBinding?.updateStatus?.();
    apiBridge.emit('snapshot', apiBridge.api.getSnapshot());
  }, 80);

  const maybeTriggerAutoExtraAnalysis = debounce(() => {
    const snap = adapter.getSnapshot();
    const extraCfg = normalizeExtraApiConfig(snap.settings?.extraApi);
    if (!snap.activeOnDaoyuan || !extraCfg.enabled || !extraCfg.autoParseOnMissing) return;
    void adapter.runExtraSidecarAnalysis?.({ force: false }).then((res) => {
      if (res?.ok && !res.skipped) {
        void hud.refresh();
        settingsBinding?.updateStatus?.();
      }
    });
  }, 420);

  const unbinders = [];

  // Bidirectional sync when portraits or Extra API status change asynchronously
  unbinders.push(
    adapter.onPortraitChange(() => {
      hud.handlePortraitUpdate?.();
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
  if (typeof adapter.onSettingsChanged === 'function') {
    unbinders.push(
      adapter.onSettingsChanged(() => {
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
        void hud.refresh(true);
        settingsBinding?.updateStatus?.();
        apiBridge.emit('l2-widgets', { action: 'lazy-hydrated', ...(evt || {}) });
      })
    );
  }
  unbinders.push(
    subscribeL2Widgets((evt) => {
      void hud.refresh(true);
      apiBridge.emit('l2-widgets', evt);
    })
  );

  const evSource = stContext.eventSource;
  const evTypes = stContext.event_types || {};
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
      const selfSnap = adapter.getSnapshot();
      void adapter.ensureUnlockedLazyWidgetsLoaded?.({
        statData: selfSnap?.statData,
        reason: 'mvu-self-mutate',
      });
      hud.refreshAllMountedL2Widgets?.();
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
          hud.refreshAllMountedL2Widgets?.();
          refreshAll();
        }
      });
    }
    hud.refreshAllMountedL2Widgets?.();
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

  // Streaming gate: zero JS DOM purification while tokens are streaming (pure CSS hides custom sidecar tags at 0ms)
  const onHostStreamingStart = () => {
    setStreamingState(true);
  };
  const onHostStreamingEnd = () => {
    setStreamingState(false);
    adapter.runDomPurifierIfEnabled();
  };
  onStEventUnique([evTypes.GENERATION_STARTED, 'generation_started'], onHostStreamingStart);
  onStEventUnique([evTypes.STREAM_TOKEN_RECEIVED, 'stream_token_received'], onHostStreamingStart);
  onStEventUnique([evTypes.GENERATION_ENDED, 'generation_ended'], onHostStreamingEnd);
  onStEventUnique([evTypes.GENERATION_STOPPED, 'generation_stopped'], onHostStreamingEnd);

  onStEvent(evTypes.CHAT_CHANGED || 'chatLoaded', () => {
    setStreamingState(false);
    ensureMvuEventsBound();
    clearWidgetPendingBuffer();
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
  onStEvent(beforeGenEvent, async (evData) => {
    const primaryMvu = resolveCrossFrameMvuAndTavernHelper(win).primaryMvu || win.Mvu;
    const isExtra = isExtraModelAnalysisCall(evData, primaryMvu, adapter.getExtraAnalysisLock());
    if (!isExtra && (adapter.getInFlightLazyWidgetIds?.().length || 0) > 0) {
      await adapter.waitForInFlightLazyWidgets?.(1800);
    }
    const snap = adapter.getSnapshot();
    const activeDaoyuan = isDaoyuanCardActive(adapter.getStContext(), snap.statData);
    sanitizeTransientPromptChat(
      evData,
      activeDaoyuan,
      isExtra,
      snap.settings?.enabled !== false
    );
    adapter.syncPrompt(isExtra);
    adapter.injectMainChatPromptsOnReady?.(evData, isExtra);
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
  await hud.refresh();
  settingsBinding?.updateStatus?.();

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
