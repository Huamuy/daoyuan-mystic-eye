/**
 * Unified Plain-Chinese Settings & Playbook/749-Fortune Workshop Popover (`settingsHubPopover.js`).
 *
 * Pure browser-native ES6+ module (zero npm/TS/JSX, zero external CSS frameworks).
 * Visual & Engineering Guarantees:
 *  - Works standalone inside Shadow DOM (auto-mounts `<style data-nyp-settings-hub="1">` when absent).
 *  - ZERO native dropdown box tags anywhere in this module (100% custom accessible jade listbox).
 *  - ZERO bare media queries (strictly `.is-desktop-mode` / `.is-mobile-mode` / `.is-ultra-narrow`).
 *  - Mobile `backdrop-filter: none !important` across all layers.
 *  - Font-size floor strictly `>= 12px` across every single rule and inline snippet.
 *  - 100% `escapeHtml()` on all dynamic text interpolated into HTML (including `<lingxi>`, `<qiyun_fx>`, `<char_state>`).
 *  - Full input hotkey guard (`keydown`/`keyup`/`keypress` `stopPropagation()`, `Escape` close, IME `229` guard).
 *  - 749 Fortune Playbook binding always persists `(caseId, routeId, poolId)` disambiguation (never blind name-only match).
 */

import {
  CURATED_VERTEX_MODELS,
  DEFAULT_EXTRA_API_TIMEOUT_SEC,
  DEFAULT_GEMINI_BASE_URL,
  normalizeExtraApiConfig,
  switchExtraApiProviderProfile,
} from '../core/extraApiEngine.js';
import {
  DEFAULT_USER_PORTRAITS,
  normalizeUserDefaultPortraitsSettings,
} from '../core/legacyMigration.js';
import {
  exportPromptManagerConfigJson,
  importPromptManagerConfigJson,
  normalizePromptManagerConfig,
} from '../core/promptManager.js';
import { DEFAULT_PLAYBOOK_CAPS } from '../core/xmlPlaybookProtocol.js';
import {
  DEFAULT_PLAYBOOKS,
  PLAYBOOK_BUNDLE_SCHEMA,
  exportPlaybookBundleJson,
  importPlaybookBundleJson,
  normalizePlaybookBundle,
} from './defaultPlaybooks.js';
import { FORTUNE_ROUTES } from './fortuneRoutes.js';

const STYLE_TAG_SELECTOR = 'style[data-nyp-settings-hub="1"]';
const POPOVER_MASK_SELECTOR = '.nyp-shub-mask[data-nyp-settings-hub-root="1"]';
const ACTIVE_POPOVERS = new WeakMap();
let cachedSettingsHubCss = null;
let cachedFortuneSearchIndex = null;

function getFortuneSearchIndex() {
  if (!cachedFortuneSearchIndex) {
    cachedFortuneSearchIndex = FORTUNE_ROUTES.map((r) => ({
      route: r,
      haystack: [
        r.name,
        r.caseId,
        r.id,
        r.poolLabel || '',
        r.label || '',
        r.cardText || r.desc || '',
      ]
        .join('\n')
        .toLowerCase(),
    }));
  }
  return cachedFortuneSearchIndex;
}

const THEME_OPTIONS = Object.freeze([
  { value: 'pine-gold', label: '青黛鎏金（道渊松烟）', desc: '松烟青底与鎏金描边，经典国风默认配色' },
  { value: 'obsidian-gold', label: '玄墨暗金（曜石古卷）', desc: '深邃曜石黑底与古卷暗金，低眩光护眼' },
  { value: 'jade-celestial', label: '瑶池青玉（清冷仙道）', desc: '寒玉青碧色阶，清冷通透质感' },
  { value: 'crimson-lotus', label: '合欢绛紫（魅影春思）', desc: '绛紫霞韵与绯粉点缀，明艳柔光氛围' },
]);

const THEME_TEX_FILTERS = Object.freeze({
  'pine-gold': 'none',
  'obsidian-gold': 'hue-rotate(38deg) saturate(0.36) brightness(0.92)',
  'jade-celestial': 'hue-rotate(16deg) saturate(0.95) brightness(1.04)',
  'crimson-lotus': 'hue-rotate(152deg) saturate(0.76) brightness(0.94)',
});

const GENDER_FILTER_OPTIONS = Object.freeze([
  { value: 'male-strict-female-bi', label: '自动联动（男主仅看女修 · 女主双性同屏）', desc: '默认推荐，灵宠恒保留，性转女体自动豁免' },
  { value: 'opposite-only', label: '仅看异性与道侣', desc: '男主仅看女修，女主优先看男修与已结契道侣' },
  { value: 'female-only', label: '仅看女修（含性转女体）', desc: '无论主角性别，只展示女性角色与灵宠' },
  { value: 'male-only', label: '仅看男修（含道侣与灵宠）', desc: '优先展示男性角色、道侣与灵宠' },
  { value: 'all', label: '全性别同屏展示', desc: '不做性别过滤，所有在场角色全部显示' },
  { value: 'auto', label: '自动跟随当前主角性别', desc: '兼容自动档策略，按主角性别智能筛选' },
]);

const MAX_WIDTH_OPTIONS = Object.freeze([
  { value: '760', label: '760 像素（紧凑双栏）' },
  { value: '860', label: '860 像素（平衡宽幅）' },
  { value: '940', label: '940 像素（宽屏推荐）' },
  { value: '1020', label: '1020 像素（超宽画卷）' },
  { value: '1200', label: '1200 像素（大屏展开）' },
  { value: '1400', label: '1400 像素（带鱼屏）' },
  { value: '1600', label: '1600 像素（全幅极限）' },
]);

const PROVIDER_OPTIONS = Object.freeze([
  { value: 'st-native', label: '复用酒馆当前主模型连接', desc: '免填接口与密钥，直接借用酒馆当前已连好的模型' },
  { value: 'openai', label: 'OpenAI 兼容接口', desc: '支持中转站、DeepSeek、OpenRouter 及各类反代地址' },
  { value: 'gemini', label: 'Google Gemini 原生接口', desc: '直连官方 AI Studio 密钥，响应快且支持长思考模型' },
  { value: 'vertex', label: 'Google Vertex AI 原生接口', desc: '支持快捷密钥模式与谷歌云项目凭证，独立配置不串味' },
]);

const VERTEX_MODE_OPTIONS = Object.freeze([
  { value: 'express', label: '快捷密钥模式（Express API Key）', desc: '只需填写 Vertex API Key 与模型名即可直连' },
  { value: 'gcp', label: '谷歌云项目模式（GCP Project）', desc: '使用项目 ID、区域与服务账号 JSON 或访问令牌' },
]);

const VERTEX_AUTH_OPTIONS = Object.freeze([
  { value: 'service-account', label: '服务账号 JSON 密钥文件（自动换令牌）', desc: '本地浏览器签发令牌，密钥不上传任何第三方' },
  { value: 'access-token', label: '临时访问令牌（Access Token）', desc: '手动粘贴短期 Bearer 令牌，适合临时调试' },
]);

const PLAYBOOK_KIND_OPTIONS = Object.freeze([
  { value: 'lingxi-core', label: '灵汐核心常驻', desc: '每轮对话始终生效，定义灵汐身份声线与防串戏规则' },
  { value: 'lingxi-act', label: '灵汐 0~5 幕支线', desc: '仅在灵汐处于对应幕数时生效，未到幕数零剧透' },
  { value: 'lingxi-form', label: '灵汐三态幻化', desc: '第 1 幕起按灵汐当前显化形态自动切换口吻与演出' },
  { value: 'fortune', label: '749 气运专属演出', desc: '按唯一 R-ID 与来源池精确匹配主角已持有气运' },
]);

const ACT_STAGE_OPTIONS = Object.freeze([
  { value: '0', label: '第 0 幕·未凝躯识海态', desc: '仅在识海传音，旁人不可见，不提前剧透后续凝躯' },
  { value: '1', label: '第 1 幕·识海初醒', desc: '初凝微光虚影，清灵雀跃，初次贴近红尘' },
  { value: '2', label: '第 2 幕·红鸾初凝', desc: '红鸾灵息相牵，初尝贴身相伴的微妙分寸' },
  { value: '3', label: '第 3 幕·古镜溯源', desc: '偶现古镜残影，追索身世与旧日因果' },
  { value: '4', label: '第 4 幕·劫火同心', desc: '历经风波与劫火淬炼，生死相护同频共振' },
  { value: '5', label: '第 5 幕·太初证道', desc: '六阵圆满镜心澄明，与宿主道心相印同参太初' },
]);

const LINGXI_FORM_OPTIONS = Object.freeze([
  { value: 'qingling', label: '清灵态（素曜清灵）', desc: '清透轻快、机敏狡黠，擅长拆解细节破绽' },
  { value: 'feiyan', label: '绯焰态（红鸾绯烟）', desc: '炽烈直率、极度护短，见人刁难嘴锋凌厉' },
  { value: 'taichu', label: '太初态（紫微太初）', desc: '清冷澄澈却独对宿主温缓，善从气运因果切入' },
]);

const PRESET_MODE_OPTIONS = Object.freeze([
  { value: 'builtin-stack', label: '模式 1 · 插件内置提示词栈（默认推荐）', desc: '使用插件自带的精简提示词，稳定不易与主卡冲突' },
  { value: 'st-preset-inherit', label: '模式 2 · 继承酒馆预设破限与前置规则', desc: '从当前酒馆预设提取破限与前置条目后叠加插件协议' },
  { value: 'st-preset-native-pipeline', label: '模式 3 · 完整沿用酒馆原生预设管线', desc: '适合酒馆原生连接，直接沿用当前酒馆预设拼装顺序' },
]);

const POOL_LABELS = Object.freeze({
  true: '真·逆天气运',
  normal: '凡道气运',
  ero_male: '合欢·乾元',
  ero_female: '合欢·坤泽',
  ero_neutral: '合欢·通用',
  heavy_general: '禁忌·支配',
  heavy_female: '禁忌·坤泽',
});

const POOL_FILTERS = Object.freeze([
  { id: 'all', label: '全部' },
  { id: 'true', label: '真·气运' },
  { id: 'normal', label: '凡道' },
  { id: 'ero_male', label: '合欢·乾元' },
  { id: 'ero_female', label: '合欢·坤泽' },
  { id: 'ero_neutral', label: '合欢·通用' },
  { id: 'heavy_general', label: '禁忌·支配' },
  { id: 'heavy_female', label: '禁忌·坤泽' },
]);

const ROUTE_BY_CASE_ID = new Map(FORTUNE_ROUTES.map((r) => [r.caseId, r]));
const ROUTE_BY_ID = new Map(FORTUNE_ROUTES.map((r) => [r.id, r]));

let dropdownIdCounter = 0;

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getPoolChineseName(poolId, fallbackLabel = '') {
  if (fallbackLabel) return String(fallbackLabel);
  return POOL_LABELS[String(poolId || '')] || String(poolId || '未知池');
}

function getActLabel(actStage) {
  const key = String(actStage ?? 0);
  const hit = ACT_STAGE_OPTIONS.find((o) => o.value === key);
  return hit ? hit.label : `第 ${key} 幕`;
}

function getFormLabel(form) {
  const key = String(form || 'qingling').toLowerCase();
  const hit = LINGXI_FORM_OPTIONS.find((o) => o.value === key);
  return hit ? hit.label : key;
}

function getKindLabel(kind) {
  const hit = PLAYBOOK_KIND_OPTIONS.find((o) => o.value === kind);
  return hit ? hit.label : String(kind || '剧本');
}

function resolveMountTarget(shell, wrap) {
  if (shell && typeof shell.appendChild === 'function') return shell;
  if (wrap && typeof wrap.appendChild === 'function') return wrap;
  if (typeof document !== 'undefined' && document.body) return document.body;
  return null;
}

function resolveStyleParent(shell, wrap) {
  const root = shell?.getRootNode?.();
  if (root && typeof root.querySelector === 'function' && typeof root.appendChild === 'function') {
    if (root !== shell?.ownerDocument) return root;
  }
  const target = resolveMountTarget(shell, wrap);
  if (target && target.ownerDocument && target.ownerDocument.head && target === target.ownerDocument.body) {
    return target.ownerDocument.head;
  }
  return target;
}

function isImeEvent(ev) {
  return Boolean(ev && (ev.isComposing || ev.keyCode === 229));
}

function clampNumber(raw, fallback, min, max) {
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function getHostSettings(hostAdapter, snap) {
  try {
    const live = hostAdapter?.getSettings?.();
    if (live && typeof live === 'object') return live;
  } catch (err) {
    console.warn('[settingsHubPopover] getSettings fallback:', err);
  }
  try {
    const snapSettings = hostAdapter?.getSnapshot?.()?.settings;
    if (snapSettings && typeof snapSettings === 'object') return snapSettings;
  } catch (err) {
    console.warn('[settingsHubPopover] getSnapshot fallback:', err);
  }
  return (snap && typeof snap === 'object' && snap.settings) || {};
}

function persistSettingsPartial(hostAdapter, partial) {
  if (!hostAdapter || !partial || typeof partial !== 'object') return false;
  if (typeof hostAdapter.onUpdateSettings === 'function') {
    hostAdapter.onUpdateSettings(partial);
    return true;
  }
  if (typeof hostAdapter.saveSettings === 'function') {
    hostAdapter.saveSettings(partial);
    return true;
  }
  return false;
}

function readHostPromptConfig(hostAdapter, snap) {
  try {
    const cfg = hostAdapter?.getPromptConfig?.();
    if (cfg && typeof cfg === 'object') return normalizePromptManagerConfig(cfg);
  } catch (err) {
    console.warn('[settingsHubPopover] getPromptConfig fallback:', err);
  }
  const settings = getHostSettings(hostAdapter, snap);
  return normalizePromptManagerConfig(settings.promptManager);
}

function persistHostPromptConfig(hostAdapter, nextPm) {
  const normalized = normalizePromptManagerConfig(nextPm);
  if (typeof hostAdapter?.savePromptConfig === 'function') {
    hostAdapter.savePromptConfig(normalized);
    return normalized;
  }
  persistSettingsPartial(hostAdapter, { promptManager: normalized });
  return normalized;
}

function readHostDebugForceUnlock(hostAdapter, snap) {
  if (typeof hostAdapter?.getDebugForceUnlock === 'function') {
    return Boolean(hostAdapter.getDebugForceUnlock());
  }
  if (typeof hostAdapter?.getL2WidgetDebugForceUnlock === 'function') {
    return Boolean(hostAdapter.getL2WidgetDebugForceUnlock());
  }
  return Boolean(getHostSettings(hostAdapter, snap).debugForceUnlock);
}

function writeHostDebugForceUnlock(hostAdapter, flag) {
  const enabled = Boolean(flag);
  if (typeof hostAdapter?.setDebugForceUnlock === 'function') {
    hostAdapter.setDebugForceUnlock(enabled);
    return;
  }
  if (typeof hostAdapter?.setL2WidgetDebugForceUnlock === 'function') {
    hostAdapter.setL2WidgetDebugForceUnlock(enabled);
    return;
  }
  persistSettingsPartial(hostAdapter, { debugForceUnlock: enabled });
}

function triggerJsonDownload(doc, filename, jsonText) {
  const win = doc?.defaultView || (typeof window !== 'undefined' ? window : null);
  const UrlApi = win?.URL || (typeof URL !== 'undefined' ? URL : null);
  if (!doc || !UrlApi || typeof Blob === 'undefined') return false;
  try {
    const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
    const href = UrlApi.createObjectURL(blob);
    const a = doc.createElement('a');
    a.href = href;
    a.download = filename;
    a.style.display = 'none';
    doc.body?.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => {
      try {
        UrlApi.revokeObjectURL(href);
      } catch (err) {
        console.warn('[settingsHubPopover] revokeObjectURL warning:', err);
      }
    }, 600);
    return true;
  } catch (err) {
    console.warn('[settingsHubPopover] JSON download failed:', err);
    return false;
  }
}

/**
 * Builds standalone Shadow DOM stylesheet for the Settings & Playbook Workshop popover.
 * Strictly zero bare media queries, minimum font-size 12px, mobile backdrop-filter none.
 */
export function buildSettingsHubCss() {
  if (cachedSettingsHubCss) return cachedSettingsHubCss;

  const scrollArrowUpSvg =
    'data:image/svg+xml;utf8,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="14" viewBox="0 0 12 14"><path d="M6 3L10.5 10.5H1.5Z" fill="#d8b97c"/></svg>'
    );
  const scrollArrowDownSvg =
    'data:image/svg+xml;utf8,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="14" viewBox="0 0 12 14"><path d="M6 11L1.5 3.5H10.5Z" fill="#d8b97c"/></svg>'
    );

  cachedSettingsHubCss = `
/* === DaoYuan Settings & 749 Fortune Workshop Popover === */
.nyp-shub-mask {
  --shub-bg1: var(--nyp-bg1, #12211e);
  --shub-bg2: var(--nyp-bg2, #192c28);
  --shub-deep: var(--nyp-bg-deep, #091311);
  --shub-border: var(--nyp-border, rgba(198, 174, 126, 0.4));
  --shub-gold: var(--nyp-gold, #e6cb94);
  --shub-jade: var(--nyp-jade, #7fd1c7);
  --shub-rose: var(--nyp-rose, #f28da8);
  --shub-ink: var(--nyp-ink, #ece7dc);
  --shub-ink-sub: var(--nyp-ink-sub, #c9c1b0);
  --shub-muted: var(--nyp-muted, #9ea8a4);
  --shub-tex-filter: var(--nyp-shub-tex-filter, none);
  position: fixed;
  inset: 0;
  z-index: 2147483000;
  background: rgba(5, 11, 10, 0.84);
  backdrop-filter: none;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  box-sizing: border-box;
  font-family: "Noto Serif SC", "Songti SC", "PingFang SC", "Microsoft YaHei", sans-serif;
  font-size: 13px;
  line-height: 1.5;
  color: var(--shub-ink);
}
.nyp-shub-mask *,
.nyp-shub-mask *::before,
.nyp-shub-mask *::after {
  box-sizing: border-box;
  min-width: 0;
}
.nyp-shub-mask.is-mobile-mode {
  padding: 6px;
  backdrop-filter: none !important;
}
.nyp-shub-mask.is-mobile-mode * {
  backdrop-filter: none !important;
}
.nyp-shub-dialog {
  width: min(920px, 100%);
  max-width: 100%;
  max-height: min(100%, 840px);
  min-height: 0;
  display: flex;
  flex-direction: column;
  border-radius: 14px;
  border: 1px solid var(--shub-border);
  background: linear-gradient(180deg, var(--shub-bg1) 0%, var(--shub-deep) 100%);
  box-shadow: 0 22px 60px rgba(0, 0, 0, 0.72), inset 0 0 0 1px rgba(230, 203, 148, 0.14);
  overflow: hidden;
  position: relative;
}
.nyp-shub-mask.is-mobile-mode .nyp-shub-dialog {
  width: 100%;
  max-height: 100%;
  min-height: 0;
  border-radius: 10px;
}
.nyp-shub-header {
  flex: 0 0 auto;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  padding: 12px 14px;
  border-bottom: 1px solid var(--shub-border);
  background: linear-gradient(180deg, rgba(25, 44, 40, 0.92) 0%, rgba(12, 24, 22, 0.94) 100%);
  position: relative;
}
.nyp-shub-mask.is-mobile-mode .nyp-shub-header {
  flex-direction: column;
  align-items: stretch;
  padding: 9px 10px 8px;
  gap: 7px;
  min-width: 0;
}
.nyp-shub-mask.is-ultra-narrow .nyp-shub-header {
  padding: 8px 8px 7px;
  gap: 6px;
}
.nyp-shub-brand {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  max-width: 100%;
}
.nyp-shub-mask.is-mobile-mode .nyp-shub-brand {
  padding-right: 38px;
  gap: 1px;
  min-width: 0;
  max-width: 100%;
  overflow: hidden;
}
.nyp-shub-title {
  margin: 0;
  font-size: 16px;
  font-weight: 700;
  color: var(--shub-gold);
  letter-spacing: 0.04em;
}
.nyp-shub-mask.is-mobile-mode .nyp-shub-title {
  font-size: 15px;
  line-height: 1.3;
}
.nyp-shub-sub {
  font-size: 12px;
  color: var(--shub-ink-sub);
  min-width: 0;
}
.nyp-shub-mask.is-mobile-mode .nyp-shub-sub {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 100%;
}
.nyp-shub-top-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.nyp-shub-mask.is-mobile-mode .nyp-shub-top-actions {
  width: 100%;
}
.nyp-shub-tabs {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 6px;
}
.nyp-shub-mask.is-mobile-mode .nyp-shub-tabs,
.nyp-shub-mask.is-ultra-narrow .nyp-shub-tabs {
  width: 100%;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.nyp-shub-btn {
  position: relative;
  isolation: isolate;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-height: 32px;
  padding: 5px 10px;
  border-radius: 8px;
  border: 1px solid var(--shub-border);
  background: linear-gradient(180deg, rgba(20, 42, 38, 0.94) 0%, rgba(9, 20, 18, 0.96) 100%);
  color: #efe8d8 !important;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.88);
  font-family: inherit;
  font-size: 12px;
  font-weight: 600;
  line-height: 1.3;
  cursor: pointer;
  overflow: hidden;
  transition: border-color 140ms ease, box-shadow 140ms ease, color 140ms ease;
  text-align: center;
  white-space: normal;
  overflow-wrap: anywhere;
}
.nyp-shub-btn::before {
  content: "";
  position: absolute;
  inset: 0;
  z-index: -1;
  border-radius: inherit;
  pointer-events: none;
  opacity: 0.92;
  filter: var(--shub-tex-filter);
  border: 1px solid transparent;
  border-image-source: var(--nyp-l1-topbar-dark, none);
  border-image-slice: 0 46 0 46 fill;
  border-image-width: 0 18px 0 18px;
}
.nyp-shub-mask.is-mobile-mode .nyp-shub-btn,
.nyp-shub-mask.is-ultra-narrow .nyp-shub-btn {
  white-space: normal;
  padding: 5px 8px;
}
.nyp-shub-btn:hover:not(:disabled) {
  border-color: var(--shub-gold);
  color: #fff6df !important;
  box-shadow: 0 0 8px rgba(230, 203, 148, 0.22);
}
.nyp-shub-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
.nyp-shub-btn.is-jade,
.nyp-shub-btn[aria-selected="true"],
.nyp-shub-btn.is-active {
  border-color: var(--shub-gold);
  background: linear-gradient(180deg, rgba(24, 68, 60, 0.96) 0%, rgba(12, 36, 32, 0.98) 100%);
  color: #fff6df !important;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.92);
  box-shadow: inset 0 0 0 1px rgba(255, 246, 223, 0.26), 0 0 10px rgba(230, 203, 148, 0.22);
}
.nyp-shub-btn.is-jade::before,
.nyp-shub-btn[aria-selected="true"]::before,
.nyp-shub-btn.is-active::before {
  opacity: 0.98;
  border-image-source: var(--nyp-l1-topbar-jade, none);
  border-image-slice: 0 46 0 46 fill;
  border-image-width: 0 18px 0 18px;
}
.nyp-shub-btn.is-gold {
  border-color: rgba(240, 214, 158, 0.82);
  background: linear-gradient(180deg, rgba(72, 54, 24, 0.96) 0%, rgba(42, 30, 12, 0.98) 100%);
  color: #fff6df !important;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.92);
  box-shadow: inset 0 0 0 1px rgba(255, 246, 223, 0.24);
}
.nyp-shub-btn.is-gold::before {
  opacity: 0.96;
  border-image-source: var(--nyp-l1-topbar-gold, none);
  border-image-slice: 0 46 0 46 fill;
  border-image-width: 0 18px 0 18px;
}
.nyp-shub-btn.is-dark {
  border-color: rgba(212, 184, 132, 0.44);
  background: linear-gradient(180deg, rgba(19, 36, 33, 0.94) 0%, rgba(10, 21, 19, 0.96) 100%);
  color: #eae2d2 !important;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.88);
}
.nyp-shub-btn.is-dark::before {
  opacity: 0.94;
  border-image-source: var(--nyp-l1-topbar-dark, none);
  border-image-slice: 0 46 0 46 fill;
  border-image-width: 0 16px 0 16px;
}
.nyp-shub-btn.is-danger {
  border-color: rgba(242, 141, 168, 0.68);
  background: linear-gradient(180deg, rgba(128, 30, 50, 0.9) 0%, rgba(84, 18, 34, 0.94) 100%);
  color: #fff0f4 !important;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.9);
}
.nyp-shub-btn.is-danger::before {
  opacity: 0.32;
}
.nyp-shub-close {
  min-width: 32px;
  padding: 5px 10px;
}
.nyp-shub-mask.is-mobile-mode .nyp-shub-close {
  position: absolute;
  top: 8px;
  right: 10px;
  min-width: 30px;
  min-height: 28px;
  padding: 2px 8px;
}
.nyp-shub-mask.is-ultra-narrow .nyp-shub-close {
  top: 7px;
  right: 8px;
}
.nyp-shub-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 12px 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.nyp-shub-mask.is-mobile-mode .nyp-shub-body {
  padding: 10px 10px 12px;
  gap: 10px;
}
.nyp-shub-mask.is-ultra-narrow .nyp-shub-body {
  padding: 8px 8px 10px;
  gap: 8px;
}
.nyp-shub-subnav {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}
.nyp-shub-mask.is-mobile-mode .nyp-shub-subnav {
  gap: 5px;
}
.nyp-shub-mask.is-mobile-mode .nyp-shub-subnav .nyp-shub-btn {
  min-height: 30px;
  padding: 4px 4px;
}
.nyp-shub-mask.is-micro-narrow .nyp-shub-subnav {
  grid-template-columns: minmax(0, 1fr);
  gap: 5px;
}
.nyp-shub-card {
  position: relative;
  border-radius: 11px;
  border: 1px solid var(--shub-border);
  background: rgba(9, 19, 17, 0.88);
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  overflow: visible;
}
.nyp-shub-card::before {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: 11px;
  pointer-events: none;
  opacity: 0.22;
  filter: var(--shub-tex-filter);
  border: 14px solid transparent;
  border-image-source: var(--nyp-img-astro-9slice, none);
  border-image-slice: 36 fill;
  border-image-repeat: stretch;
}
.nyp-shub-card > * {
  position: relative;
  z-index: 1;
}
.nyp-shub-mask.is-ultra-narrow .nyp-shub-card {
  padding: 9px;
  gap: 8px;
}
.nyp-shub-sec-title {
  margin: 0;
  font-size: 14px;
  font-weight: 700;
  color: var(--shub-gold);
}
.nyp-shub-divider {
  height: 12px;
  width: 100%;
  opacity: 0.72;
  filter: var(--shub-tex-filter);
  border-top: 1px solid rgba(230, 203, 148, 0.24);
  background: var(--nyp-l1-star-flare, none) center / contain no-repeat;
}
.nyp-shub-grid-2 {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.nyp-shub-mask.is-mobile-mode .nyp-shub-grid-2 {
  grid-template-columns: minmax(0, 1fr);
}
.nyp-shub-mode-card {
  padding: 10px 12px;
  border-radius: 9px;
  border: 1px solid var(--shub-border);
  background: rgba(8, 17, 15, 0.86);
  color: var(--shub-ink);
  text-align: left;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-family: inherit;
  font-size: 12px;
}
.nyp-shub-mode-card strong {
  font-size: 13px;
  color: var(--shub-gold);
}
.nyp-shub-mode-card span {
  font-size: 12px;
  color: var(--shub-ink-sub);
  line-height: 1.45;
}
.nyp-shub-mode-card.is-active {
  border-color: var(--shub-jade);
  background: linear-gradient(135deg, rgba(18, 48, 42, 0.92) 0%, rgba(9, 22, 20, 0.92) 100%);
  box-shadow: inset 0 0 0 1px rgba(127, 209, 199, 0.26);
}
.nyp-shub-mode-card.is-active strong {
  color: var(--shub-jade);
}
.nyp-shub-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.nyp-shub-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--shub-ink-sub);
}
.nyp-shub-input,
.nyp-shub-textarea {
  width: 100%;
  min-height: 36px;
  padding: 7px 10px;
  border-radius: 8px;
  border: 1px solid rgba(230, 203, 148, 0.3);
  background: rgba(5, 12, 11, 0.92);
  color: var(--shub-ink);
  font-family: inherit;
  font-size: 13px;
  line-height: 1.45;
}
.nyp-shub-input:focus,
.nyp-shub-textarea:focus {
  outline: none;
  border-color: var(--shub-jade);
}
.nyp-shub-textarea {
  min-height: 136px;
  resize: vertical;
}
.nyp-shub-inline {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.nyp-shub-inline-nowrap {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.nyp-shub-inline-nowrap > .nyp-shub-input {
  flex: 1 1 80px;
  width: auto;
  min-width: 0;
}
.nyp-shub-inline-nowrap > .nyp-shub-btn,
.nyp-shub-inline-nowrap > .nyp-shub-check {
  flex: 0 0 auto;
}
.nyp-shub-check {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid rgba(230, 203, 148, 0.2);
  background: rgba(7, 16, 15, 0.78);
  font-size: 12px;
  line-height: 1.45;
  cursor: pointer;
}
.nyp-shub-check.is-compact {
  align-items: center;
  padding: 6px 10px;
  white-space: nowrap;
}
.nyp-shub-check.is-compact input {
  margin-top: 0;
}
.nyp-shub-check input {
  margin-top: 3px;
  accent-color: #7fd1c7;
  flex-shrink: 0;
}
.nyp-shub-status {
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid rgba(127, 209, 199, 0.34);
  background: rgba(9, 25, 23, 0.85);
  color: var(--shub-jade);
  font-size: 12px;
  line-height: 1.45;
  overflow-wrap: anywhere;
}
.nyp-shub-status.is-error {
  border-color: rgba(242, 141, 168, 0.56);
  background: rgba(54, 15, 25, 0.78);
  color: #ffc5d4;
}
.nyp-shub-status.is-gold {
  border-color: rgba(230, 203, 148, 0.45);
  background: rgba(42, 31, 14, 0.78);
  color: var(--shub-gold);
}
.nyp-shub-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 6px;
  border: 1px solid rgba(230, 203, 148, 0.42);
  background: rgba(230, 203, 148, 0.14);
  color: var(--shub-gold);
  font-size: 12px;
  font-weight: 600;
  max-width: 100%;
  overflow-wrap: anywhere;
}
.nyp-shub-badge.is-jade {
  border-color: rgba(127, 209, 199, 0.46);
  background: rgba(127, 209, 199, 0.14);
  color: var(--shub-jade);
}
.nyp-shub-badge.is-true {
  border-color: rgba(242, 141, 168, 0.52);
  background: rgba(242, 141, 168, 0.16);
  color: #ffd3e0;
}

/* Custom Accessible Jade Dropdown (zero native select box) */
.nyp-jselect {
  position: relative;
  width: 100%;
}
.nyp-jselect-trigger {
  width: 100%;
  min-height: 36px;
  padding: 6px 10px;
  border-radius: 8px;
  border: 1px solid var(--shub-border);
  background: rgba(8, 19, 17, 0.94);
  color: var(--shub-ink);
  font-family: inherit;
  font-size: 13px;
  font-weight: 600;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  text-align: left;
  cursor: pointer;
}
.nyp-jselect-trigger:hover,
.nyp-jselect-trigger[aria-expanded="true"] {
  border-color: var(--shub-gold);
}
.nyp-jselect-label {
  white-space: normal;
  overflow-wrap: anywhere;
  line-height: 1.35;
}
.nyp-jselect-caret {
  color: var(--shub-gold);
  flex-shrink: 0;
  font-size: 12px;
}
.nyp-jselect-list {
  margin-top: 4px;
  border-radius: 9px;
  border: 1px solid var(--shub-gold);
  background: linear-gradient(180deg, var(--shub-bg2) 0%, var(--shub-deep) 100%);
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.72);
  padding: 4px;
  display: flex;
  flex-direction: column;
  gap: 3px;
  max-height: 240px;
  overflow-y: auto;
  z-index: 30;
}
.nyp-jselect-list[hidden] {
  display: none;
}
.nyp-jselect-opt {
  width: 100%;
  padding: 7px 9px;
  border-radius: 6px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--shub-ink);
  font-family: inherit;
  font-size: 12px;
  text-align: left;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.nyp-jselect-opt:hover,
.nyp-jselect-opt:focus {
  outline: none;
  background: rgba(255, 255, 255, 0.06);
  border-color: rgba(230, 203, 148, 0.34);
}
.nyp-jselect-opt[aria-selected="true"] {
  background: rgba(127, 209, 199, 0.16);
  border-color: rgba(127, 209, 199, 0.52);
  color: #c5fff5;
}
.nyp-jselect-opt-main {
  display: flex;
  flex-direction: column;
  gap: 2px;
  overflow-wrap: anywhere;
}
.nyp-jselect-opt-title {
  font-size: 13px;
  font-weight: 600;
}
.nyp-jselect-opt-desc {
  font-size: 12px;
  color: var(--shub-muted);
}

/* Workshop Two-Column Layout */
.nyp-shub-workshop {
  display: grid;
  grid-template-columns: 310px minmax(0, 1fr);
  gap: 12px;
  align-items: start;
}
.nyp-shub-mask.is-mobile-mode .nyp-shub-workshop {
  grid-template-columns: minmax(0, 1fr);
}
.nyp-shub-cap-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--shub-border);
  background: rgba(8, 19, 17, 0.9);
  font-size: 12px;
}
.nyp-shub-cap-group {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.nyp-shub-cap-num {
  width: 82px;
  min-height: 32px;
  padding: 4px 8px;
}
.nyp-shub-list-scroll {
  max-height: 360px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.nyp-shub-item-btn {
  width: 100%;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid rgba(230, 203, 148, 0.22);
  background: rgba(8, 18, 16, 0.88);
  color: var(--shub-ink);
  font-family: inherit;
  font-size: 12px;
  text-align: left;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.nyp-shub-item-btn:hover {
  border-color: rgba(230, 203, 148, 0.56);
}
.nyp-shub-item-btn.is-active {
  border-color: var(--shub-gold);
  background: rgba(230, 203, 148, 0.14);
}
.nyp-shub-item-top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 4px 8px;
  width: 100%;
}
.nyp-shub-item-desc {
  font-size: 12px;
  color: var(--shub-ink-sub);
  line-height: 1.4;
  overflow-wrap: anywhere;
}
.nyp-shub-brick-box {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  border-radius: 9px;
  border: 1px solid rgba(127, 209, 199, 0.34);
  background: rgba(7, 16, 15, 0.85);
}
.nyp-shub-chip-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.nyp-shub-chip {
  padding: 4px 9px;
  border-radius: 999px;
  border: 1px solid rgba(230, 203, 148, 0.36);
  background: linear-gradient(180deg, rgba(18, 36, 33, 0.92) 0%, rgba(9, 20, 18, 0.94) 100%);
  color: #eae2d2 !important;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.85);
  font-family: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.nyp-shub-chip.is-active,
.nyp-shub-chip:hover {
  border-color: var(--shub-gold);
  color: #fff6df !important;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.92);
  background: linear-gradient(180deg, rgba(26, 68, 60, 0.94) 0%, rgba(12, 34, 30, 0.96) 100%);
  box-shadow: inset 0 0 0 1px rgba(255, 246, 223, 0.22);
}
.nyp-shub-details {
  border-radius: 8px;
  border: 1px solid rgba(230, 203, 148, 0.24);
  background: rgba(6, 14, 13, 0.82);
  padding: 8px 10px;
  font-size: 12px;
}
.nyp-shub-details summary {
  cursor: pointer;
  font-size: 12px;
  font-weight: 600;
  color: var(--shub-gold);
}
.nyp-shub-details-body {
  margin-top: 8px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-size: 12px;
  color: var(--shub-ink-sub);
  overflow-wrap: anywhere;
}
.nyp-shub-persist-note {
  padding: 9px 11px;
  border-radius: 8px;
  border: 1px solid rgba(230, 203, 148, 0.32);
  background: rgba(18, 30, 27, 0.86);
  font-size: 12px;
  line-height: 1.5;
  color: var(--shub-ink-sub);
}
.nyp-shub-persist-note strong {
  color: var(--shub-gold);
}
.nyp-shub-widget-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid rgba(230, 203, 148, 0.2);
  background: rgba(7, 15, 14, 0.82);
  font-size: 12px;
}
.nyp-shub-footer-cloud {
  flex: 0 0 auto;
  height: 18px;
  width: 100%;
  opacity: 0.72;
  filter: var(--shub-tex-filter);
  border-top: 1px solid rgba(230, 203, 148, 0.2);
  background: var(--nyp-l1-bottom-cloud, none) center bottom / auto 18px repeat-x;
}
.nyp-shub-hidden {
  display: none !important;
}

/* Ornate Gilded Custom WebKit Scrollbars (zero native white Windows bars) */
.nyp-shub-mask,
.nyp-shub-mask * {
  scrollbar-width: auto !important;
}
.nyp-shub-mask ::-webkit-scrollbar {
  width: 12px;
  height: 12px;
  background: transparent;
}
.nyp-shub-mask ::-webkit-scrollbar-track,
.nyp-shub-mask ::-webkit-scrollbar-track-piece {
  background: rgba(8, 18, 16, 0.76);
  border-radius: 999px;
  border: 1px solid rgba(212, 184, 132, 0.28);
  margin: 2px 0;
}
.nyp-shub-mask ::-webkit-scrollbar-thumb {
  background: linear-gradient(180deg, #e8cb8e 0%, #c69f59 100%);
  border-radius: 999px;
  border: 2px solid transparent;
  background-clip: content-box;
  min-height: 36px;
}
.nyp-shub-mask ::-webkit-scrollbar-thumb:hover {
  background: linear-gradient(180deg, #f4deb0 0%, #d5b06a 100%);
  border: 2px solid transparent;
  background-clip: content-box;
}
.nyp-shub-mask ::-webkit-scrollbar-corner {
  background: transparent;
}
.nyp-shub-mask ::-webkit-scrollbar-button {
  display: none;
  width: 0;
  height: 0;
  background: transparent;
}
.nyp-shub-mask ::-webkit-scrollbar-button:single-button:vertical:decrement {
  display: block;
  width: 12px;
  height: 14px;
  background: transparent url("${scrollArrowUpSvg}") center / 10px 12px no-repeat;
}
.nyp-shub-mask ::-webkit-scrollbar-button:single-button:vertical:increment {
  display: block;
  width: 12px;
  height: 14px;
  background: transparent url("${scrollArrowDownSvg}") center / 10px 12px no-repeat;
}
.nyp-shub-mask.is-mobile-mode ::-webkit-scrollbar {
  width: 5px;
  height: 5px;
}
.nyp-shub-mask.is-mobile-mode ::-webkit-scrollbar-track,
.nyp-shub-mask.is-mobile-mode ::-webkit-scrollbar-track-piece {
  background: rgba(8, 18, 16, 0.36);
  border: none;
  margin: 2px 0;
}
.nyp-shub-mask.is-mobile-mode ::-webkit-scrollbar-thumb {
  border: 0;
  min-height: 28px;
  background: linear-gradient(180deg, rgba(232, 203, 142, 0.82) 0%, rgba(198, 159, 89, 0.82) 100%);
}
.nyp-shub-mask.is-mobile-mode ::-webkit-scrollbar-button,
.nyp-shub-mask.is-mobile-mode ::-webkit-scrollbar-button:single-button:vertical:decrement,
.nyp-shub-mask.is-mobile-mode ::-webkit-scrollbar-button:single-button:vertical:increment {
  display: none;
  width: 0;
  height: 0;
}
`;
  return cachedSettingsHubCss;
}

function ensureSettingsHubStylesMounted(shell, wrap) {
  const styleParent = resolveStyleParent(shell, wrap);
  if (!styleParent || typeof styleParent.querySelector !== 'function') return;
  if (styleParent.querySelector(STYLE_TAG_SELECTOR)) return;
  const doc = styleParent.ownerDocument || shell?.ownerDocument || (typeof document !== 'undefined' ? document : null);
  if (!doc) return;
  const styleEl = doc.createElement('style');
  styleEl.setAttribute('data-nyp-settings-hub', '1');
  styleEl.textContent = buildSettingsHubCss();
  styleParent.appendChild(styleEl);
}

/**
 * Creates a reusable accessible custom jade dropdown (`role="combobox"` + `role="listbox"`).
 * Zero native form dropdown tags anywhere.
 */
function createJadeSelect(doc, {
  id = '',
  ariaLabel = '下拉选择',
  options = [],
  value = '',
  placeholder = '请选择',
  onChange = null,
} = {}) {
  dropdownIdCounter += 1;
  const uid = `nyp-jselect-list-${dropdownIdCounter}`;
  let currentOptions = Array.isArray(options) ? options.map((o) => ({ ...o })) : [];
  let currentValue = String(value ?? '');
  let open = false;

  const root = doc.createElement('div');
  root.className = 'nyp-jselect';
  if (id) root.dataset.jselectId = id;

  const trigger = doc.createElement('button');
  trigger.type = 'button';
  trigger.className = 'nyp-jselect-trigger';
  trigger.setAttribute('role', 'combobox');
  trigger.setAttribute('aria-haspopup', 'listbox');
  trigger.setAttribute('aria-expanded', 'false');
  trigger.setAttribute('aria-controls', uid);
  trigger.setAttribute('aria-label', ariaLabel);

  const labelSpan = doc.createElement('span');
  labelSpan.className = 'nyp-jselect-label';
  const caretSpan = doc.createElement('span');
  caretSpan.className = 'nyp-jselect-caret';
  caretSpan.setAttribute('aria-hidden', 'true');
  caretSpan.textContent = '▾';
  trigger.appendChild(labelSpan);
  trigger.appendChild(caretSpan);

  const listEl = doc.createElement('div');
  listEl.className = 'nyp-jselect-list';
  listEl.setAttribute('role', 'listbox');
  listEl.id = uid;
  listEl.hidden = true;

  root.appendChild(trigger);
  root.appendChild(listEl);

  function renderLabel() {
    const found = currentOptions.find((o) => String(o.value) === currentValue);
    labelSpan.textContent = found ? String(found.label) : (currentValue || placeholder);
  }

  function renderList() {
    listEl.innerHTML = currentOptions.map((o) => {
      const optVal = String(o.value);
      const selected = optVal === currentValue;
      return `
        <button type="button" class="nyp-jselect-opt" role="option" aria-selected="${selected ? 'true' : 'false'}" data-opt-value="${escapeHtml(optVal)}">
          <span class="nyp-jselect-opt-main">
            <span class="nyp-jselect-opt-title">${escapeHtml(o.label)}</span>
            ${o.desc ? `<span class="nyp-jselect-opt-desc">${escapeHtml(o.desc)}</span>` : ''}
          </span>
          ${selected ? '<span class="nyp-shub-badge is-jade" aria-hidden="true">已选</span>' : ''}
        </button>
      `;
    }).join('');
  }

  function setOpen(nextOpen, { focusSelected = false, restoreTriggerFocus = false } = {}) {
    open = Boolean(nextOpen);
    trigger.setAttribute('aria-expanded', open ? 'true' : 'false');
    caretSpan.textContent = open ? '▴' : '▾';
    listEl.hidden = !open;
    if (open && focusSelected) {
      const sel = listEl.querySelector('[aria-selected="true"]') || listEl.querySelector('[role="option"]');
      sel?.focus?.();
    } else if (!open && restoreTriggerFocus) {
      trigger.focus?.();
    }
  }

  function selectValue(nextVal, emit = true) {
    currentValue = String(nextVal ?? '');
    renderLabel();
    renderList();
    if (emit && typeof onChange === 'function') {
      onChange(currentValue);
    }
  }

  trigger.addEventListener('click', (ev) => {
    ev.stopPropagation();
    setOpen(!open, { focusSelected: !open });
  });

  trigger.addEventListener('keydown', (ev) => {
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp' || ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      ev.stopPropagation();
      setOpen(true, { focusSelected: true });
    } else if (ev.key === 'Escape' && open) {
      ev.preventDefault();
      ev.stopPropagation();
      setOpen(false, { restoreTriggerFocus: true });
    }
  });

  listEl.addEventListener('click', (ev) => {
    const optBtn = ev.target?.closest?.('[role="option"]');
    if (!optBtn) return;
    ev.stopPropagation();
    const val = optBtn.getAttribute('data-opt-value') ?? '';
    setOpen(false, { restoreTriggerFocus: true });
    selectValue(val, true);
  });

  listEl.addEventListener('keydown', (ev) => {
    const opts = [...listEl.querySelectorAll('[role="option"]')];
    if (!opts.length) return;
    const idx = opts.indexOf(doc.activeElement);
    if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      ev.stopPropagation();
      opts[(idx + 1 + opts.length) % opts.length]?.focus?.();
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      ev.stopPropagation();
      opts[(idx - 1 + opts.length) % opts.length]?.focus?.();
    } else if (ev.key === 'Home') {
      ev.preventDefault();
      ev.stopPropagation();
      opts[0]?.focus?.();
    } else if (ev.key === 'End') {
      ev.preventDefault();
      ev.stopPropagation();
      opts[opts.length - 1]?.focus?.();
    } else if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      ev.stopPropagation();
      const target = opts[idx >= 0 ? idx : 0];
      if (target) {
        const val = target.getAttribute('data-opt-value') ?? '';
        setOpen(false, { restoreTriggerFocus: true });
        selectValue(val, true);
      }
    } else if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      setOpen(false, { restoreTriggerFocus: true });
    }
  });

  renderLabel();
  renderList();

  return {
    el: root,
    getValue: () => currentValue,
    setValue: (val) => selectValue(val, false),
    setOptions: (nextOpts, nextVal) => {
      currentOptions = Array.isArray(nextOpts) ? nextOpts.map((o) => ({ ...o })) : [];
      if (nextVal !== undefined) currentValue = String(nextVal ?? '');
      renderLabel();
      renderList();
    },
    isOpen: () => open,
    close: (restoreFocus = false) => setOpen(false, { restoreTriggerFocus: restoreFocus }),
  };
}

function normalizeInitialRoute(initialTab) {
  const raw = String(initialTab || 'settings').trim().toLowerCase();
  if (raw === 'workshop' || raw === 'prompts' || raw === 'playbooks' || raw === 'fortune') {
    return { mainTab: 'workshop', settingsSubTab: 'api' };
  }
  if (raw === 'ui' || raw === 'appearance' || raw === 'portraits') {
    return { mainTab: 'settings', settingsSubTab: 'ui' };
  }
  if (raw === 'maint' || raw === 'maintenance' || raw === 'debug') {
    return { mainTab: 'settings', settingsSubTab: 'maint' };
  }
  return { mainTab: 'settings', settingsSubTab: 'api' };
}

/**
 * Returns whether the settings hub popover is currently mounted and open inside `shell`.
 * @param {Element|ShadowRoot|null} shell
 */
export function isSettingsHubPopoverOpen(shell) {
  const target = resolveMountTarget(shell, null);
  if (!target || typeof target.querySelector !== 'function') return false;
  return Boolean(target.querySelector(POPOVER_MASK_SELECTOR));
}

/**
 * Closes and cleans up any active settings hub popover inside `shell`.
 * @param {Element|ShadowRoot|null} shell
 */
export function closeSettingsHubPopover(shell) {
  const target = resolveMountTarget(shell, null);
  if (!target) return false;
  const active = ACTIVE_POPOVERS.get(target);
  if (active) {
    active.cleanup();
    ACTIVE_POPOVERS.delete(target);
    return true;
  }
  const stray = target.querySelector?.(POPOVER_MASK_SELECTOR);
  if (stray) {
    if (typeof stray.__nypShubCleanup === 'function') {
      stray.__nypShubCleanup();
    } else {
      stray.remove();
    }
    return true;
  }
  return false;
}

/**
 * Opens the unified plain-Chinese Settings & Playbook/749-Fortune Workshop popover.
 */
export function openSettingsHubPopover({
  shell,
  wrap,
  snap,
  hostAdapter,
  refresh,
  initialTab = 'settings',
  statusMessage = '',
  isError = false,
  onResetGeometry,
} = {}) {
  const mountTarget = resolveMountTarget(shell, wrap);
  if (!mountTarget) return null;
  const doc = mountTarget.ownerDocument || (typeof document !== 'undefined' ? document : null);
  if (!doc) return null;

  ensureSettingsHubStylesMounted(shell, wrap);
  closeSettingsHubPopover(mountTarget);

  const prevActiveEl = doc.activeElement;
  const controller = new AbortController();
  const { signal } = controller;
  const openDropdowns = new Set();

  const registerDropdown = (dd) => {
    openDropdowns.add(dd);
    return dd;
  };
  const closeAllDropdowns = (except = null) => {
    let closedAny = false;
    for (const dd of openDropdowns) {
      if (dd !== except && dd.isOpen()) {
        dd.close(false);
        closedAny = true;
      }
    }
    return closedAny;
  };

  const route = normalizeInitialRoute(initialTab);
  let activeMainTab = route.mainTab;
  let activeSettingsSubTab = route.settingsSubTab;
  let activeWorkshopLeftMode = 'list'; // 'list' | 'fortune'
  let listKindFilter = 'all'; // 'all' | 'lingxi' | 'fortune'
  let fortunePoolFilter = 'all';
  let fortuneSearchQuery = '';
  let keyVisible = false;
  let resetConfirmArmed = false;

  const currentSettings = getHostSettings(hostAdapter, snap);
  let workingApi = normalizeExtraApiConfig(currentSettings.extraApi);
  let workingProfiles = {
    openai: { ...(workingApi.providerProfiles?.openai || { baseUrl: '', apiKey: '', model: '' }) },
    gemini: { ...(workingApi.providerProfiles?.gemini || { baseUrl: '', apiKey: '', model: '' }) },
    vertex: { ...(workingApi.providerProfiles?.vertex || { baseUrl: '', apiKey: '', model: '' }) },
  };
  let fetchedModels = [];
  let workingPm = readHostPromptConfig(hostAdapter, snap);
  let selectedPlaybookId = workingPm.playbooks[0]?.id || '';
  let draftPlaybook = null;
  let boundRouteForDraft = null;

  const mask = doc.createElement('div');
  mask.className = 'nyp-shub-mask';
  mask.setAttribute('data-nyp-settings-hub-root', '1');
  mask.setAttribute('role', 'dialog');
  mask.setAttribute('aria-modal', 'true');
  mask.setAttribute('aria-label', '浮生命晷 · 插件设置与剧本工坊');

  const win = doc.defaultView || (typeof window !== 'undefined' ? window : null);
  const initialThemeKey = String(
    currentSettings.theme ||
    wrap?.dataset?.nypTheme ||
    shell?.dataset?.nypTheme ||
    'pine-gold'
  );
  mask.style.setProperty('--nyp-shub-tex-filter', THEME_TEX_FILTERS[initialThemeKey] || 'none');

  const resolveLiveWrap = () => {
    const liveParent = mask.parentElement || mountTarget;
    return liveParent?.querySelector?.('.nyp-wrap') || wrap || null;
  };
  const setHostHibernating = (flag) => {
    const liveWrap = resolveLiveWrap();
    if (!liveWrap) return;
    if (flag) {
      liveWrap.classList.add('is-hibernating');
    } else {
      const liveParent = mask.parentElement || mountTarget;
      const hasOtherModal = Boolean(
        liveParent?.querySelector?.('.nyp-widget-submodal-mask, [data-fate-workbench-modal="1"]')
      );
      if (!hasOtherModal) liveWrap.classList.remove('is-hibernating');
    }
  };

  let lastLayoutWidth = -1;
  let lastLayoutModeKey = '';
  let layoutRafId = null;
  let searchDebounceTimer = null;
  let advPipelineRendered = false;

  const applyLayoutClassesNow = (force = false) => {
    layoutRafId = null;
    if (signal.aborted) return;
    const liveParent = mask.parentElement || mountTarget;
    const liveWrap = resolveLiveWrap();
    const winW = Math.round(win?.innerWidth || 0);
    const maskW = Math.round(mask.clientWidth || 0);
    const hostW = Math.round(liveParent?.clientWidth || liveWrap?.clientWidth || 0);
    const effectiveW = maskW || winW || hostW || 960;
    const isMobile =
      Boolean(liveWrap?.classList?.contains('is-mobile-mode')) ||
      Boolean(liveParent?.classList?.contains('is-mobile-shell')) ||
      Boolean(shell?.classList?.contains('is-mobile-mode')) ||
      effectiveW < 680;
    const isUltraNarrow =
      Boolean(liveWrap?.classList?.contains('is-ultra-narrow')) ||
      effectiveW <= 340;
    const isMicroNarrow = effectiveW > 0 && effectiveW <= 285;
    const modeKey = `${isMobile ? 1 : 0}:${isUltraNarrow ? 1 : 0}:${isMicroNarrow ? 1 : 0}`;
    if (!force && effectiveW === lastLayoutWidth && modeKey === lastLayoutModeKey) return;
    lastLayoutWidth = effectiveW;
    lastLayoutModeKey = modeKey;
    mask.classList.toggle('is-mobile-mode', isMobile);
    mask.classList.toggle('is-desktop-mode', !isMobile);
    mask.classList.toggle('is-ultra-narrow', isUltraNarrow);
    mask.classList.toggle('is-micro-narrow', isMicroNarrow);
  };

  const syncLayoutClasses = (force = false) => {
    if (force) {
      if (layoutRafId !== null) {
        win?.cancelAnimationFrame?.(layoutRafId);
        layoutRafId = null;
      }
      applyLayoutClassesNow(true);
      return;
    }
    if (layoutRafId !== null) return;
    if (typeof win?.requestAnimationFrame === 'function') {
      layoutRafId = win.requestAnimationFrame(() => applyLayoutClassesNow(false));
    } else {
      applyLayoutClassesNow(false);
    }
  };
  applyLayoutClassesNow(true);

  let resizeObserver = null;
  const ResizeObs = win?.ResizeObserver || (typeof ResizeObserver !== 'undefined' ? ResizeObserver : null);
  if (ResizeObs) {
    try {
      resizeObserver = new ResizeObs(() => syncLayoutClasses(false));
      resizeObserver.observe(mask);
      if (mountTarget !== mask && mountTarget instanceof (win?.Element || Object)) {
        resizeObserver.observe(mountTarget);
      }
    } catch (err) {
      console.warn('[settingsHubPopover] ResizeObserver init warning:', err);
    }
  }
  win?.addEventListener?.('resize', () => syncLayoutClasses(false), { signal });

  mask.innerHTML = `
    <div class="nyp-shub-dialog">
      <div class="nyp-shub-header">
        <div class="nyp-shub-brand">
          <h2 class="nyp-shub-title">浮生命晷 · 设置与工坊</h2>
          <div class="nyp-shub-sub">全大白话配置 · 749 气运编号消歧 · 本地与导出清晰分离</div>
        </div>
        <div class="nyp-shub-top-actions">
          <div class="nyp-shub-tabs" role="tablist" aria-label="设置与工坊主分页">
            <button type="button" class="nyp-shub-btn is-jade" role="tab" data-main-tab="settings" aria-selected="true">插件设置</button>
            <button type="button" class="nyp-shub-btn is-dark" role="tab" data-main-tab="workshop" aria-selected="false">剧本与气运工坊</button>
          </div>
          <button type="button" class="nyp-shub-btn is-dark nyp-shub-close" data-shub-close="1" aria-label="关闭设置窗口">✕</button>
        </div>
      </div>

      <div class="nyp-shub-body">
        <div class="nyp-shub-status nyp-shub-hidden" data-feedback="top" role="status" aria-live="polite"></div>
        <!-- ================= TAB 1: 插件设置 ================= -->
        <section data-main-panel="settings" style="display:flex;flex-direction:column;gap:12px;">
          <div class="nyp-shub-subnav" role="tablist" aria-label="插件设置子分页">
            <button type="button" class="nyp-shub-btn is-jade" role="tab" data-settings-sub="api">AI 连接与副模型</button>
            <button type="button" class="nyp-shub-btn is-dark" role="tab" data-settings-sub="ui">外观与立绘图床</button>
            <button type="button" class="nyp-shub-btn is-dark" role="tab" data-settings-sub="maint">维护与扩展组件</button>
          </div>

          <!-- Sub-panel 1A: AI 连接与副模型 -->
          <div class="nyp-shub-card" data-settings-panel="api">
            <h3 class="nyp-shub-sec-title">灵汐与气运数据怎么生成？</h3>
            <div class="nyp-shub-grid-2">
              <button type="button" class="nyp-shub-mode-card" data-gen-mode="main-chat">
                <strong>跟随主 AI 顺带生成</strong>
                <span>主 AI 写正文时顺手附带轻量标签，省心免配置，不额外消耗一次请求。</span>
              </button>
              <button type="button" class="nyp-shub-mode-card" data-gen-mode="extra-api">
                <strong>独立副模型后台生成</strong>
                <span>开启后主 AI 专心写剧情，由独立副模型在后台补算灵汐与气运数据。</span>
              </button>
            </div>

            <label class="nyp-shub-check">
              <input type="checkbox" data-api-field="autoParseOnMissing" />
              <span>漏出时后台自动补全（当本楼正文未附带灵汐或气运数据时，自动派副模型补算一次）</span>
            </label>

            <div class="nyp-shub-divider"></div>

            <div class="nyp-shub-field">
              <span class="nyp-shub-label">副模型接口通道（每个通道独立记忆地址、密钥与模型，切换不串味）</span>
              <div data-mount="provider-select"></div>
            </div>

            <!-- OpenAI / Gemini Standard Fields -->
            <div data-provider-section="standard" class="nyp-shub-grid-2">
              <div class="nyp-shub-field">
                <label class="nyp-shub-label" for="nyp-shub-api-url">接口地址（Base URL）</label>
                <input id="nyp-shub-api-url" class="nyp-shub-input" type="url" autocomplete="off" data-api-field="baseUrl" placeholder="https://api.openai.com/v1" />
              </div>
              <div class="nyp-shub-field">
                <label class="nyp-shub-label" for="nyp-shub-api-key">接口密钥（API Key · 本地加密掩码）</label>
                <div class="nyp-shub-inline-nowrap">
                  <input id="nyp-shub-api-key" class="nyp-shub-input" type="password" autocomplete="off" data-api-field="apiKey" placeholder="留空则保持已保存密钥" />
                  <button type="button" class="nyp-shub-btn is-dark" data-action="toggle-key-mask">显示</button>
                </div>
              </div>
            </div>

            <!-- Vertex AI Native Fields -->
            <div data-provider-section="vertex" style="display:flex;flex-direction:column;gap:10px;">
              <div class="nyp-shub-grid-2">
                <div class="nyp-shub-field">
                  <span class="nyp-shub-label">Vertex 鉴权模式</span>
                  <div data-mount="vertex-mode-select"></div>
                </div>
                <div class="nyp-shub-field">
                  <label class="nyp-shub-label" for="nyp-shub-vertex-url">自定义反代地址（直连谷歌官方可留空）</label>
                  <input id="nyp-shub-vertex-url" class="nyp-shub-input" type="url" autocomplete="off" data-api-field="vertexBaseUrl" placeholder="https://aiplatform.googleapis.com" />
                </div>
              </div>

              <div data-vertex-part="express" class="nyp-shub-field">
                <label class="nyp-shub-label" for="nyp-shub-vertex-key">Vertex 快捷密钥（Express API Key）</label>
                <div class="nyp-shub-inline-nowrap">
                  <input id="nyp-shub-vertex-key" class="nyp-shub-input" type="password" autocomplete="off" data-api-field="vertexExpressKey" placeholder="AQ.Ab8RN6...（留空保持已存密钥）" />
                  <button type="button" class="nyp-shub-btn is-dark" data-action="toggle-key-mask">显示</button>
                </div>
              </div>

              <div data-vertex-part="gcp" style="display:flex;flex-direction:column;gap:10px;">
                <div class="nyp-shub-grid-2">
                  <div class="nyp-shub-field">
                    <label class="nyp-shub-label" for="nyp-shub-vertex-project">谷歌云项目 ID（Project ID）</label>
                    <input id="nyp-shub-vertex-project" class="nyp-shub-input" type="text" autocomplete="off" data-api-field="vertexProjectId" placeholder="my-gcp-project-id" />
                  </div>
                  <div class="nyp-shub-field">
                    <label class="nyp-shub-label" for="nyp-shub-vertex-loc">区域节点（Location）</label>
                    <input id="nyp-shub-vertex-loc" class="nyp-shub-input" type="text" autocomplete="off" data-api-field="vertexLocation" placeholder="global" />
                    <div class="nyp-shub-chip-row">
                      <button type="button" class="nyp-shub-chip" data-vertex-loc="global">global（推荐）</button>
                      <button type="button" class="nyp-shub-chip" data-vertex-loc="us-central1">us-central1</button>
                      <button type="button" class="nyp-shub-chip" data-vertex-loc="asia-northeast1">asia-northeast1</button>
                    </div>
                  </div>
                </div>
                <div class="nyp-shub-field">
                  <span class="nyp-shub-label">谷歌云凭证类型</span>
                  <div data-mount="vertex-auth-select"></div>
                </div>
                <div data-vertex-auth="service-account" class="nyp-shub-field">
                  <div class="nyp-shub-inline" style="justify-content:space-between;">
                    <label class="nyp-shub-label" for="nyp-shub-vertex-sa">服务账号 JSON 密钥内容（留空保留已存凭证）</label>
                    <button type="button" class="nyp-shub-btn is-dark" data-action="upload-vertex-sa">读取本地 JSON 文件</button>
                    <input type="file" accept=".json,application/json" class="nyp-shub-hidden" data-file-input="vertex-sa" />
                  </div>
                  <textarea id="nyp-shub-vertex-sa" class="nyp-shub-textarea" style="min-height:84px;" data-api-field="vertexServiceAccountJson" placeholder="粘贴包含 client_email 与 private_key 的服务账号 JSON，或点上方按钮读取文件"></textarea>
                </div>
                <div data-vertex-auth="access-token" class="nyp-shub-field">
                  <label class="nyp-shub-label" for="nyp-shub-vertex-token">临时访问令牌（Access Token · 留空保留已存令牌）</label>
                  <input id="nyp-shub-vertex-token" class="nyp-shub-input" type="password" autocomplete="off" data-api-field="vertexAccessToken" placeholder="ya29...." />
                </div>
              </div>
            </div>

            <!-- Model Picker + Timeout (hidden for st-native) -->
            <div data-provider-section="model-row" class="nyp-shub-grid-2">
              <div class="nyp-shub-field">
                <label class="nyp-shub-label" for="nyp-shub-api-model">模型名称（可手填或一键拉取列表点选）</label>
                <div class="nyp-shub-inline-nowrap">
                  <input id="nyp-shub-api-model" class="nyp-shub-input" type="text" autocomplete="off" data-api-field="model" placeholder="如 gemini-2.5-flash / deepseek-chat" />
                  <button type="button" class="nyp-shub-btn is-jade" data-action="fetch-models">拉取模型列表</button>
                </div>
                <div data-mount="model-select" style="margin-top:4px;"></div>
              </div>
              <div class="nyp-shub-field">
                <label class="nyp-shub-label" for="nyp-shub-api-timeout">等待超时（秒 · 15~600 秒，长思考模型建议 180 秒以上）</label>
                <input id="nyp-shub-api-timeout" class="nyp-shub-input" type="number" min="15" max="600" step="5" data-api-field="timeoutSec" />
              </div>
            </div>

            <div class="nyp-shub-inline">
              <button type="button" class="nyp-shub-btn is-jade" data-action="save-api">保存配置</button>
              <button type="button" class="nyp-shub-btn is-dark" data-action="test-api">连通性测试</button>
              <button type="button" class="nyp-shub-btn is-gold" data-action="run-now">立即补全当层</button>
              <button type="button" class="nyp-shub-btn is-danger nyp-shub-hidden" data-action="abort-api">中止请求</button>
              <button type="button" class="nyp-shub-btn is-dark" data-action="goto-workshop">前往剧本与气运工坊 ▸</button>
            </div>
            <div class="nyp-shub-status" data-feedback="api">就绪 · 可按需保存或测试副模型连接</div>
          </div>

          <!-- Sub-panel 1B: 外观与立绘图床 -->
          <div class="nyp-shub-card nyp-shub-hidden" data-settings-panel="ui">
            <h3 class="nyp-shub-sec-title">主题风格、在场人物过滤与宽度设置</h3>
            <div class="nyp-shub-grid-2">
              <div class="nyp-shub-field">
                <span class="nyp-shub-label">界面主题风格（切换实时同步贴图色阶）</span>
                <div data-mount="theme-select"></div>
              </div>
              <div class="nyp-shub-field">
                <span class="nyp-shub-label">在场人物性别过滤（灵宠恒保留 · 性转女体自动豁免）</span>
                <div data-mount="gender-select"></div>
              </div>
            </div>

            <div class="nyp-shub-grid-2">
              <div class="nyp-shub-field">
                <span class="nyp-shub-label">桌面端窗口最大宽度快捷档位（手机端自动全屏适配）</span>
                <div data-mount="maxw-select"></div>
              </div>
              <div class="nyp-shub-field">
                <label class="nyp-shub-label" for="nyp-shub-maxw-num">桌面端最大宽度微调（760~1600 像素）</label>
                <div class="nyp-shub-inline-nowrap">
                  <input id="nyp-shub-maxw-num" class="nyp-shub-input" type="number" min="760" max="1600" step="10" data-ui-field="hudMaxWidthPx" />
                  <button type="button" class="nyp-shub-btn is-jade" data-action="apply-maxw">应用宽度</button>
                </div>
              </div>
            </div>

            <div class="nyp-shub-divider"></div>
            <div class="nyp-shub-inline" style="justify-content:space-between;">
              <h3 class="nyp-shub-sec-title">主角与灵汐三态自定义立绘图床（留空自动回退内置三源图床）</h3>
              <button type="button" class="nyp-shub-btn is-dark" data-action="reset-portraits">恢复默认立绘</button>
            </div>

            <div class="nyp-shub-grid-2">
              <div class="nyp-shub-field">
                <label class="nyp-shub-label" for="nyp-shub-p-male">男性主角默认立绘链接</label>
                <input id="nyp-shub-p-male" class="nyp-shub-input" type="url" autocomplete="off" data-portrait-key="male" placeholder="${escapeHtml(DEFAULT_USER_PORTRAITS.male)}" />
              </div>
              <div class="nyp-shub-field">
                <label class="nyp-shub-label" for="nyp-shub-p-female">女性主角默认立绘链接</label>
                <input id="nyp-shub-p-female" class="nyp-shub-input" type="url" autocomplete="off" data-portrait-key="female" placeholder="${escapeHtml(DEFAULT_USER_PORTRAITS.female)}" />
              </div>
              <div class="nyp-shub-field">
                <label class="nyp-shub-label" for="nyp-shub-p-ql">灵汐 · 清灵态立绘链接</label>
                <input id="nyp-shub-p-ql" class="nyp-shub-input" type="url" autocomplete="off" data-portrait-key="lingxiQingling" placeholder="${escapeHtml(DEFAULT_USER_PORTRAITS.lingxiQingling)}" />
              </div>
              <div class="nyp-shub-field">
                <label class="nyp-shub-label" for="nyp-shub-p-fy">灵汐 · 绯焰态立绘链接</label>
                <input id="nyp-shub-p-fy" class="nyp-shub-input" type="url" autocomplete="off" data-portrait-key="lingxiFeiyan" placeholder="${escapeHtml(DEFAULT_USER_PORTRAITS.lingxiFeiyan)}" />
              </div>
            </div>
            <div class="nyp-shub-field">
              <label class="nyp-shub-label" for="nyp-shub-p-tc">灵汐 · 太初态立绘链接</label>
              <input id="nyp-shub-p-tc" class="nyp-shub-input" type="url" autocomplete="off" data-portrait-key="lingxiTaichu" placeholder="${escapeHtml(DEFAULT_USER_PORTRAITS.lingxiTaichu)}" />
            </div>

            <div class="nyp-shub-inline">
              <button type="button" class="nyp-shub-btn is-jade" data-action="save-portraits">保存立绘图床设置</button>
            </div>
            <div class="nyp-shub-status" data-feedback="ui">外观与图床修改将立即同步至主悬浮窗</div>
          </div>

          <!-- Sub-panel 1C: 维护与扩展组件 -->
          <div class="nyp-shub-card nyp-shub-hidden" data-settings-panel="maint">
            <h3 class="nyp-shub-sec-title">核心运行开关</h3>
            <label class="nyp-shub-check">
              <input type="checkbox" data-maint-field="enabled" />
              <span>启用浮生命晷悬浮窗与自动联动（仅在《道渊》角色卡内激活，切卡自动休眠）</span>
            </label>
            <label class="nyp-shub-check">
              <input type="checkbox" data-maint-field="enableDomPurifier" />
              <span>自动隐藏聊天正文中的插件数据标签（完整保留原卡状态栏与道渊小手机）</span>
            </label>
            <label class="nyp-shub-check">
              <input type="checkbox" data-maint-field="portraitAutoSniff" />
              <span>自动识别原卡与本地立绘库并优先使用高清原图</span>
            </label>
            <label class="nyp-shub-check">
              <input type="checkbox" data-maint-field="debugForceUnlock" />
              <span><strong>调试强开未解锁页签</strong>（仅跳过气运解锁门槛做界面预览，仍严格保留性别与灵宠隐私过滤）</span>
            </label>

            <div class="nyp-shub-divider"></div>
            <h3 class="nyp-shub-sec-title">常用维护工具</h3>
            <div class="nyp-shub-inline">
              <button type="button" class="nyp-shub-btn is-jade" data-action="reprocess-vars">重算本楼变量</button>
              <button type="button" class="nyp-shub-btn is-dark" data-action="reset-geometry">重置悬浮球与窗口位置</button>
              <button type="button" class="nyp-shub-btn is-dark" data-action="rescan-portraits">重扫立绘库</button>
              <button type="button" class="nyp-shub-btn is-gold" data-action="sync-cloud-l2">同步云端扩展组件</button>
              <button type="button" class="nyp-shub-btn is-danger" data-action="clear-cloud-l2">清空云端组件缓存</button>
            </div>

            <div class="nyp-shub-divider"></div>
            <h3 class="nyp-shub-sec-title">按需扩展组件状态</h3>
            <div data-mount="lazy-widgets-list" style="display:flex;flex-direction:column;gap:6px;"></div>
            <div class="nyp-shub-status" data-feedback="maint">所有楼层数据均随聊天删楼与重抽自动同步，无需手工清档</div>
          </div>
        </section>

        <!-- ================= TAB 2: 剧本与气运工坊 ================= -->
        <section data-main-panel="workshop" class="nyp-shub-hidden" style="display:flex;flex-direction:column;gap:12px;">
          <!-- Single-turn Budget Cap Bar -->
          <div class="nyp-shub-cap-bar">
            <div class="nyp-shub-cap-group">
              <button type="button" class="nyp-shub-btn is-jade" data-wleft="list">我的剧本清单</button>
              <button type="button" class="nyp-shub-btn is-dark" data-wleft="fortune">749 气运库搜索（编号消歧）</button>
              <button type="button" class="nyp-shub-btn is-gold" data-action="new-playbook">＋ 新建剧本</button>
            </div>
            <div class="nyp-shub-cap-group">
              <label class="nyp-shub-inline" style="gap:5px;">
                <input type="checkbox" data-pb-cap="playbookEnabled" />
                <span>启用演剧剧本</span>
              </label>
              <label class="nyp-shub-inline" style="gap:5px;">
                <span>单轮最多气运条数</span>
                <input type="number" min="0" max="50" class="nyp-shub-input nyp-shub-cap-num" data-pb-cap="maxFortuneEntries" />
              </label>
              <label class="nyp-shub-inline" style="gap:5px;">
                <span>单轮总字数上限</span>
                <input type="number" min="100" max="20000" step="100" class="nyp-shub-input nyp-shub-cap-num" data-pb-cap="maxFortuneChars" />
              </label>
            </div>
          </div>

          <div class="nyp-shub-workshop">
            <!-- Left Pane: Playbook List OR 749 Fortune Search -->
            <div class="nyp-shub-card">
              <div data-wleft-panel="list" style="display:flex;flex-direction:column;gap:8px;">
                <div class="nyp-shub-inline" style="justify-content:space-between;">
                  <h3 class="nyp-shub-sec-title">已配置剧本（<span data-pb-count="total">0</span>）</h3>
                </div>
                <div class="nyp-shub-chip-row" data-list-filters="1">
                  <button type="button" class="nyp-shub-chip is-active" data-list-filter="all">全部</button>
                  <button type="button" class="nyp-shub-chip" data-list-filter="lingxi">灵汐剧本</button>
                  <button type="button" class="nyp-shub-chip" data-list-filter="fortune">749 气运</button>
                </div>
                <div class="nyp-shub-list-scroll" data-mount="playbook-list"></div>
              </div>

              <div data-wleft-panel="fortune" class="nyp-shub-hidden" style="display:flex;flex-direction:column;gap:8px;">
                <h3 class="nyp-shub-sec-title">搜索 749 气运（按 R-ID 与来源池精确消歧）</h3>
                <input type="search" class="nyp-shub-input" data-fortune-search="1" placeholder="搜气运名、编号（如 重瞳 / 吞噬 / R-014）…" />
                <div class="nyp-shub-chip-row" data-pool-filter-bar="1"></div>
                <div class="nyp-shub-sub" data-fortune-hit-count="1">共收录 749 条官方气运</div>
                <div class="nyp-shub-list-scroll" data-mount="fortune-results"></div>
              </div>
            </div>

            <!-- Right Pane: Visual Chinese Condition & Script Builder -->
            <div class="nyp-shub-card">
              <div class="nyp-shub-inline" style="justify-content:space-between;">
                <h3 class="nyp-shub-sec-title" data-editor-heading="1">编辑剧本条目</h3>
                <span class="nyp-shub-badge is-jade" data-editor-badge="1">常驻生效</span>
              </div>

              <div class="nyp-shub-grid-2">
                <div class="nyp-shub-field">
                  <label class="nyp-shub-label" for="nyp-shub-pb-title">剧本名称（中文好记即可）</label>
                  <input id="nyp-shub-pb-title" class="nyp-shub-input" type="text" data-pb-field="title" placeholder="例如：第二幕·红鸾初凝" />
                </div>
                <div class="nyp-shub-field">
                  <label class="nyp-shub-label" for="nyp-shub-pb-prio">生效优先级（数字越大越优先）</label>
                  <div class="nyp-shub-inline-nowrap">
                    <input id="nyp-shub-pb-prio" class="nyp-shub-input" type="number" min="-100" max="999" data-pb-field="priority" />
                    <label class="nyp-shub-check is-compact">
                      <input type="checkbox" data-pb-field="enabled" />
                      <span>启用</span>
                    </label>
                  </div>
                </div>
              </div>

              <!-- Visual Chinese Condition Bricks -->
              <div class="nyp-shub-brick-box">
                <div class="nyp-shub-label">纯中文生效条件积木（自动装配，无需手写代码路径）</div>
                <div class="nyp-shub-grid-2">
                  <div class="nyp-shub-field">
                    <span class="nyp-shub-label">剧本归类</span>
                    <div data-mount="pb-kind-select"></div>
                  </div>
                  <div class="nyp-shub-field" data-cond-slot="act">
                    <span class="nyp-shub-label">绑定灵汐幕数（未到幕数自动隐藏）</span>
                    <div data-mount="pb-act-select"></div>
                  </div>
                  <div class="nyp-shub-field nyp-shub-hidden" data-cond-slot="form">
                    <span class="nyp-shub-label">绑定灵汐幻化形态</span>
                    <div data-mount="pb-form-select"></div>
                  </div>
                  <div class="nyp-shub-field nyp-shub-hidden" data-cond-slot="core">
                    <span class="nyp-shub-label">生效范围</span>
                    <div class="nyp-shub-badge is-jade">每轮对话始终挂载 · 无剧透限制</div>
                  </div>
                </div>

                <div class="nyp-shub-hidden" data-cond-slot="fortune" style="display:flex;flex-direction:column;gap:6px;">
                  <div class="nyp-shub-inline" style="justify-content:space-between;">
                    <span class="nyp-shub-label">已绑定 749 气运（同时保存 R-ID 与来源池，绝不误匹配同名跨池条目）</span>
                    <button type="button" class="nyp-shub-btn is-dark" data-action="pick-fortune-from-left">去左侧 749 气运库重选</button>
                  </div>
                  <div class="nyp-shub-badge is-true" data-bound-fortune-badge="1">尚未绑定气运，请点左侧 749 气运库选择</div>
                </div>
              </div>

              <div class="nyp-shub-field">
                <div class="nyp-shub-inline" style="justify-content:space-between;">
                  <label class="nyp-shub-label" for="nyp-shub-pb-content">给 AI 的中文演出与性格指引（直接改字即生效）</label>
                  <div class="nyp-shub-chip-row">
                    <button type="button" class="nyp-shub-chip" data-insert-tag="&lt;lingxi&gt;">插入 &lt;lingxi&gt;</button>
                    <button type="button" class="nyp-shub-chip" data-insert-tag="&lt;qiyun_fx&gt;">插入 &lt;qiyun_fx&gt;</button>
                    <button type="button" class="nyp-shub-chip" data-insert-tag="&lt;char_state&gt;">插入 &lt;char_state&gt;</button>
                  </div>
                </div>
                <textarea id="nyp-shub-pb-content" class="nyp-shub-textarea" data-pb-field="content" placeholder="写下希望 AI 在本幕或触发该气运时的具体演出风格与注意事项…"></textarea>
              </div>

              <details class="nyp-shub-details">
                <summary>高级底层映射（免填）</summary>
                <div class="nyp-shub-details-body" data-raw-mapping="1"></div>
              </details>

              <div class="nyp-shub-inline" style="justify-content:space-between;">
                <div class="nyp-shub-inline">
                  <button type="button" class="nyp-shub-btn is-jade" data-action="save-playbook">保存本条 / 保存工坊设置</button>
                  <button type="button" class="nyp-shub-btn is-danger" data-action="delete-playbook">删除本条</button>
                </div>
                <div class="nyp-shub-inline">
                  <button type="button" class="nyp-shub-btn is-gold" data-action="export-playbooks">导出剧本包 (.json)</button>
                  <button type="button" class="nyp-shub-btn is-dark" data-action="import-playbooks">导入剧本包</button>
                  <input type="file" accept=".json,application/json" class="nyp-shub-hidden" data-file-input="import-playbooks" />
                  <button type="button" class="nyp-shub-btn is-dark" data-action="reset-playbooks">恢复默认剧本</button>
                </div>
              </div>

              <div class="nyp-shub-persist-note">
                <strong>保存方式说明：</strong>
                点击<strong>「保存本条 / 保存工坊设置」</strong>会直接写入当前浏览器的酒馆插件设置并在本局立即生效；
                点击<strong>「导出剧本包 (.json)」</strong>会将整套剧本与预算上限下载为本地 <code>.json</code> 文件（便于备份或分享给好友）；
                点击<strong>「导入剧本包」</strong>则会读取本地 <code>.json</code> 文件加载到当前工坊。
              </div>

              <div class="nyp-shub-status" data-feedback="workshop">工坊就绪 · 修改后请点击「保存本条 / 保存工坊设置」</div>
            </div>
          </div>

          <!-- Collapsed Advanced Prompt Pipeline Section (Preset Modes 1/2/3 & Custom Entries) -->
          <details class="nyp-shub-details" data-adv-details="1">
            <summary>高级提示词管线（预设继承模式 1/2/3 与自定义条目）</summary>
            <div class="nyp-shub-details-body">
              <div class="nyp-shub-grid-2">
                <div class="nyp-shub-field">
                  <span class="nyp-shub-label">提示词拼装模式（模式 1 / 模式 2 / 模式 3）</span>
                  <div data-mount="preset-mode-select"></div>
                </div>
                <div class="nyp-shub-field">
                  <span class="nyp-shub-label">附加选项</span>
                  <label class="nyp-shub-check">
                    <input type="checkbox" data-adv-pm="autoSuppressMainProtocolWhenExtraEnabled" />
                    <span>开启独立副模型时，自动隐藏主对话中的重复插件协议</span>
                  </label>
                </div>
              </div>

              <div class="nyp-shub-inline">
                <button type="button" class="nyp-shub-btn is-jade" data-action="save-adv-pm">保存高级管线设置</button>
                <button type="button" class="nyp-shub-btn is-dark" data-action="add-adv-entry">＋ 新增自定义提示词条目</button>
                <button type="button" class="nyp-shub-btn is-dark" data-action="reset-core-prompts">还原默认核心条目</button>
                <button type="button" class="nyp-shub-btn is-dark" data-action="export-full-pm">导出完整高级配置 (.json)</button>
                <button type="button" class="nyp-shub-btn is-dark" data-action="preview-assembled">预览本轮组装结果</button>
              </div>

              <div data-mount="adv-entries-list" style="display:flex;flex-direction:column;gap:8px;"></div>
              <pre data-adv-preview="1" class="nyp-shub-hidden" style="margin:0;padding:8px;border-radius:8px;background:rgba(4,10,9,0.92);border:1px solid rgba(127,209,199,0.28);font-size:12px;white-space:pre-wrap;word-break:break-word;max-height:220px;overflow:auto;"></pre>
            </div>
          </details>
        </section>
      </div>

      <div class="nyp-shub-footer-cloud" aria-hidden="true"></div>
    </div>
  `;

  mountTarget.appendChild(mask);
  setHostHibernating(true);
  applyLayoutClassesNow(true);

  const $ = (sel) => mask.querySelector(sel);
  const $$ = (sel) => [...mask.querySelectorAll(sel)];

  const setFeedback = (slot, text, tone = 'ok') => {
    const el = $(`[data-feedback="${slot}"]`);
    if (!el) return;
    el.textContent = String(text || '');
    el.classList.toggle('is-error', tone === 'error');
    el.classList.toggle('is-gold', tone === 'gold');
  };

  // ==================== Mount Custom Jade Dropdowns ====================
  const providerSelect = registerDropdown(createJadeSelect(doc, {
    id: 'provider',
    ariaLabel: '选择副模型接口通道',
    options: PROVIDER_OPTIONS,
    value: workingApi.provider,
    onChange: (nextProvider) => {
      captureApiInputsIntoProfiles();
      workingApi = switchExtraApiProviderProfile(workingApi, nextProvider);
      workingProfiles = {
        openai: { ...workingApi.providerProfiles.openai },
        gemini: { ...workingApi.providerProfiles.gemini },
        vertex: { ...workingApi.providerProfiles.vertex },
      };
      hydrateApiFormFromWorking();
      setFeedback('api', `已切换通道至「${PROVIDER_OPTIONS.find((p) => p.value === nextProvider)?.label || nextProvider}」，点击「保存配置」后生效`, 'gold');
    },
  }));
  $('[data-mount="provider-select"]')?.appendChild(providerSelect.el);

  const vertexModeSelect = registerDropdown(createJadeSelect(doc, {
    id: 'vertex-mode',
    ariaLabel: '选择 Vertex 鉴权模式',
    options: VERTEX_MODE_OPTIONS,
    value: workingApi.vertexMode || 'express',
    onChange: (nextMode) => {
      workingApi.vertexMode = nextMode;
      workingApi.vertexAuthMode = nextMode;
      syncApiVisibility();
    },
  }));
  $('[data-mount="vertex-mode-select"]')?.appendChild(vertexModeSelect.el);

  const vertexAuthSelect = registerDropdown(createJadeSelect(doc, {
    id: 'vertex-auth',
    ariaLabel: '选择谷歌云凭证类型',
    options: VERTEX_AUTH_OPTIONS,
    value: workingApi.vertexAuthType || 'service-account',
    onChange: (nextAuth) => {
      workingApi.vertexAuthType = nextAuth;
      syncApiVisibility();
    },
  }));
  $('[data-mount="vertex-auth-select"]')?.appendChild(vertexAuthSelect.el);

  const buildModelOptions = (modelsList, currentModel, provider) => {
    const base = Array.isArray(modelsList) && modelsList.length > 0
      ? modelsList
      : (provider === 'vertex' || provider === 'gemini' ? CURATED_VERTEX_MODELS : []);
    const merged = [...new Set([currentModel, ...base].map((s) => String(s || '').trim()).filter(Boolean))];
    if (merged.length === 0) {
      return [{ value: '', label: '暂无已拉取模型（可点右侧拉取或直接在上方手填）' }];
    }
    return merged.map((m) => ({ value: m, label: m }));
  };

  const modelSelect = registerDropdown(createJadeSelect(doc, {
    id: 'model-list',
    ariaLabel: '从模型列表快速点选',
    options: buildModelOptions(fetchedModels, workingApi.model, workingApi.provider),
    value: workingApi.model,
    placeholder: '点击拉取或上方手填模型名',
    onChange: (nextModel) => {
      if (!nextModel) return;
      const inp = $('[data-api-field="model"]');
      if (inp) inp.value = nextModel;
      workingApi.model = nextModel;
    },
  }));
  $('[data-mount="model-select"]')?.appendChild(modelSelect.el);

  const themeSelect = registerDropdown(createJadeSelect(doc, {
    id: 'theme',
    ariaLabel: '选择界面主题风格',
    options: THEME_OPTIONS,
    value: String(currentSettings.theme || 'pine-gold'),
    onChange: (nextTheme) => {
      persistSettingsPartial(hostAdapter, { theme: nextTheme });
      mask.style.setProperty('--nyp-shub-tex-filter', THEME_TEX_FILTERS[nextTheme] || 'none');
      void refresh?.();
      setFeedback('ui', `已切换主题为「${THEME_OPTIONS.find((t) => t.value === nextTheme)?.label || nextTheme}」`);
    },
  }));
  $('[data-mount="theme-select"]')?.appendChild(themeSelect.el);

  const curGenderMode = String(currentSettings.genderFilterMode || 'male-strict-female-bi');
  const genderSelect = registerDropdown(createJadeSelect(doc, {
    id: 'gender-filter',
    ariaLabel: '选择在场人物性别过滤策略',
    options: GENDER_FILTER_OPTIONS,
    value: GENDER_FILTER_OPTIONS.some((o) => o.value === curGenderMode) ? curGenderMode : 'male-strict-female-bi',
    onChange: (nextGender) => {
      persistSettingsPartial(hostAdapter, { genderFilterMode: nextGender });
      void refresh?.();
      setFeedback('ui', `已更新人物过滤策略为「${GENDER_FILTER_OPTIONS.find((g) => g.value === nextGender)?.label || nextGender}」`);
    },
  }));
  $('[data-mount="gender-select"]')?.appendChild(genderSelect.el);

  const curMaxW = clampNumber(currentSettings.hudMaxWidthPx, 940, 760, 1600);
  const maxWidthSelect = registerDropdown(createJadeSelect(doc, {
    id: 'max-width',
    ariaLabel: '选择桌面端窗口最大宽度',
    options: MAX_WIDTH_OPTIONS,
    value: MAX_WIDTH_OPTIONS.some((o) => o.value === String(curMaxW)) ? String(curMaxW) : '940',
    onChange: (nextW) => {
      const px = clampNumber(nextW, 940, 760, 1600);
      const numInp = $('[data-ui-field="hudMaxWidthPx"]');
      if (numInp) numInp.value = String(px);
      persistSettingsPartial(hostAdapter, { hudMaxWidthPx: px });
      void refresh?.();
      setFeedback('ui', `桌面端悬浮窗最大宽度已设为 ${px} 像素`);
    },
  }));
  $('[data-mount="maxw-select"]')?.appendChild(maxWidthSelect.el);

  const pbKindSelect = registerDropdown(createJadeSelect(doc, {
    id: 'pb-kind',
    ariaLabel: '选择剧本归类',
    options: PLAYBOOK_KIND_OPTIONS,
    value: 'lingxi-core',
    onChange: (nextKind) => {
      if (!draftPlaybook) return;
      draftPlaybook.kind = nextKind;
      if (nextKind === 'lingxi-act' && (draftPlaybook.actStage == null || !Number.isInteger(Number(draftPlaybook.actStage)))) {
        draftPlaybook.actStage = 0;
      }
      if (nextKind === 'lingxi-form' && !draftPlaybook.form) {
        draftPlaybook.form = 'qingling';
      }
      syncPlaybookEditorConditionUI();
    },
  }));
  $('[data-mount="pb-kind-select"]')?.appendChild(pbKindSelect.el);

  const pbActSelect = registerDropdown(createJadeSelect(doc, {
    id: 'pb-act',
    ariaLabel: '选择灵汐幕数',
    options: ACT_STAGE_OPTIONS,
    value: '0',
    onChange: (nextAct) => {
      if (!draftPlaybook) return;
      draftPlaybook.actStage = clampNumber(nextAct, 0, 0, 5);
      syncPlaybookEditorConditionUI();
    },
  }));
  $('[data-mount="pb-act-select"]')?.appendChild(pbActSelect.el);

  const pbFormSelect = registerDropdown(createJadeSelect(doc, {
    id: 'pb-form',
    ariaLabel: '选择灵汐形态',
    options: LINGXI_FORM_OPTIONS,
    value: 'qingling',
    onChange: (nextForm) => {
      if (!draftPlaybook) return;
      draftPlaybook.form = nextForm;
      syncPlaybookEditorConditionUI();
    },
  }));
  $('[data-mount="pb-form-select"]')?.appendChild(pbFormSelect.el);

  const presetModeSelect = registerDropdown(createJadeSelect(doc, {
    id: 'preset-mode',
    ariaLabel: '选择高级提示词管线模式',
    options: PRESET_MODE_OPTIONS,
    value: workingPm.mode || 'builtin-stack',
    onChange: (nextMode) => {
      workingPm = normalizePromptManagerConfig({ ...workingPm, mode: nextMode, presetMode: nextMode });
    },
  }));
  $('[data-mount="preset-mode-select"]')?.appendChild(presetModeSelect.el);

  // ==================== Tab 1A: API Form Logic ====================
  function syncModeCardsUI() {
    const isExtra = Boolean(workingApi.enabled);
    $$('[data-gen-mode]').forEach((btn) => {
      const active = (btn.getAttribute('data-gen-mode') === 'extra-api') === isExtra;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  function syncApiVisibility() {
    const prov = workingApi.provider;
    const isNative = prov === 'st-native';
    const isVertex = prov === 'vertex';
    $('[data-provider-section="standard"]')?.classList.toggle('nyp-shub-hidden', isNative || isVertex);
    $('[data-provider-section="vertex"]')?.classList.toggle('nyp-shub-hidden', !isVertex);
    $('[data-provider-section="model-row"]')?.classList.toggle('nyp-shub-hidden', isNative);
    if (isVertex) {
      const vMode = workingApi.vertexMode === 'gcp' ? 'gcp' : 'express';
      const vAuth = workingApi.vertexAuthType === 'access-token' ? 'access-token' : 'service-account';
      $('[data-vertex-part="express"]')?.classList.toggle('nyp-shub-hidden', vMode !== 'express');
      $('[data-vertex-part="gcp"]')?.classList.toggle('nyp-shub-hidden', vMode !== 'gcp');
      $('[data-vertex-auth="service-account"]')?.classList.toggle('nyp-shub-hidden', vMode !== 'gcp' || vAuth !== 'service-account');
      $('[data-vertex-auth="access-token"]')?.classList.toggle('nyp-shub-hidden', vMode !== 'gcp' || vAuth !== 'access-token');
    }
    const locVal = String($('[data-api-field="vertexLocation"]')?.value || workingApi.vertexLocation || 'global');
    $$('[data-vertex-loc]').forEach((chip) => {
      chip.classList.toggle('is-active', chip.getAttribute('data-vertex-loc') === locVal);
    });
  }

  function captureApiInputsIntoProfiles() {
    const prov = workingApi.provider;
    if (prov === 'openai' || prov === 'gemini') {
      const prev = workingProfiles[prov] || { baseUrl: '', apiKey: '', model: '' };
      const enteredUrl = String($('[data-api-field="baseUrl"]')?.value || '').trim();
      const enteredKey = String($('[data-api-field="apiKey"]')?.value || '').trim();
      const enteredModel = String($('[data-api-field="model"]')?.value || '').trim();
      workingProfiles[prov] = {
        baseUrl: enteredUrl,
        apiKey: enteredKey || prev.apiKey || '',
        model: enteredModel,
      };
    } else if (prov === 'vertex') {
      const prev = workingProfiles.vertex || { baseUrl: '', apiKey: '', model: '' };
      const enteredUrl = String($('[data-api-field="vertexBaseUrl"]')?.value || '').trim();
      const enteredKey = String($('[data-api-field="vertexExpressKey"]')?.value || '').trim();
      const enteredModel = String($('[data-api-field="model"]')?.value || '').trim();
      workingProfiles.vertex = {
        baseUrl: enteredUrl,
        apiKey: enteredKey || prev.apiKey || '',
        model: enteredModel,
      };
    }
    workingApi.providerProfiles = {
      openai: { ...workingProfiles.openai },
      gemini: { ...workingProfiles.gemini },
      vertex: { ...workingProfiles.vertex },
    };
  }

  function hydrateApiFormFromWorking() {
    syncModeCardsUI();
    const chkAuto = $('[data-api-field="autoParseOnMissing"]');
    if (chkAuto) chkAuto.checked = Boolean(workingApi.autoParseOnMissing);

    providerSelect.setValue(workingApi.provider);
    vertexModeSelect.setValue(workingApi.vertexMode || 'express');
    vertexAuthSelect.setValue(workingApi.vertexAuthType || 'service-account');

    const prov = workingApi.provider;
    const slot = workingProfiles[prov] || { baseUrl: '', apiKey: '', model: '' };
    const urlInp = $('[data-api-field="baseUrl"]');
    const keyInp = $('[data-api-field="apiKey"]');
    const vxUrlInp = $('[data-api-field="vertexBaseUrl"]');
    const vxKeyInp = $('[data-api-field="vertexExpressKey"]');
    const modelInp = $('[data-api-field="model"]');
    const timeoutInp = $('[data-api-field="timeoutSec"]');
    const projInp = $('[data-api-field="vertexProjectId"]');
    const locInp = $('[data-api-field="vertexLocation"]');
    const saInp = $('[data-api-field="vertexServiceAccountJson"]');
    const tokInp = $('[data-api-field="vertexAccessToken"]');

    if (prov === 'openai' || prov === 'gemini') {
      if (urlInp) {
        urlInp.value = slot.baseUrl || (prov === 'gemini' ? DEFAULT_GEMINI_BASE_URL : '');
        urlInp.placeholder = prov === 'gemini' ? DEFAULT_GEMINI_BASE_URL : 'https://api.openai.com/v1';
      }
      if (keyInp) {
        keyInp.value = '';
        keyInp.placeholder = slot.apiKey
          ? '已保存本地密钥（留空保持不变，输入则更新）'
          : (prov === 'gemini' ? 'AIza...（Gemini API Key）' : 'sk-...（OpenAI 兼容密钥）');
      }
    } else if (prov === 'vertex') {
      if (vxUrlInp) vxUrlInp.value = slot.baseUrl || '';
      if (vxKeyInp) {
        vxKeyInp.value = '';
        vxKeyInp.placeholder = slot.apiKey
          ? '已保存 Vertex 快捷密钥（留空保持不变）'
          : 'AQ.Ab8RN6... 或 Vertex API Key';
      }
    }

    if (modelInp) modelInp.value = slot.model || '';
    if (timeoutInp) timeoutInp.value = String(clampNumber(workingApi.timeoutSec, DEFAULT_EXTRA_API_TIMEOUT_SEC, 15, 600));
    if (projInp) projInp.value = workingApi.vertexProjectId || '';
    if (locInp) locInp.value = workingApi.vertexLocation || 'global';
    if (saInp) {
      saInp.value = '';
      saInp.placeholder = workingApi.vertexServiceAccountJson
        ? '已保存服务账号 JSON 密钥（留空保持不变，粘贴或上传可更新）'
        : '粘贴包含 client_email 与 private_key 的服务账号 JSON，或点上方按钮读取文件';
    }
    if (tokInp) {
      tokInp.value = '';
      tokInp.placeholder = workingApi.vertexAccessToken
        ? '已保存临时访问令牌（留空保持不变）'
        : 'ya29....';
    }

    modelSelect.setOptions(buildModelOptions(fetchedModels, slot.model || '', prov), slot.model || '');
    syncApiVisibility();
  }

  function readDraftApiConfig() {
    captureApiInputsIntoProfiles();
    const latest = normalizeExtraApiConfig(getHostSettings(hostAdapter, snap).extraApi || workingApi);
    const prov = providerSelect.getValue() || 'st-native';
    const slot = prov === 'openai' || prov === 'gemini' || prov === 'vertex'
      ? (workingProfiles[prov] || { baseUrl: '', apiKey: '', model: '' })
      : { baseUrl: '', apiKey: '', model: '' };
    const enteredSa = String($('[data-api-field="vertexServiceAccountJson"]')?.value || '').trim();
    const enteredTok = String($('[data-api-field="vertexAccessToken"]')?.value || '').trim();
    return normalizeExtraApiConfig({
      enabled: Boolean(workingApi.enabled),
      stNativeConfirmed: Boolean(workingApi.stNativeConfirmed || latest.stNativeConfirmed),
      autoParseOnMissing: Boolean($('[data-api-field="autoParseOnMissing"]')?.checked),
      provider: prov,
      baseUrl: slot.baseUrl,
      apiKey: slot.apiKey,
      model: slot.model,
      providerProfiles: {
        openai: { ...workingProfiles.openai },
        gemini: { ...workingProfiles.gemini },
        vertex: { ...workingProfiles.vertex },
      },
      timeoutSec: clampNumber($('[data-api-field="timeoutSec"]')?.value, DEFAULT_EXTRA_API_TIMEOUT_SEC, 15, 600),
      vertexMode: vertexModeSelect.getValue() || 'express',
      vertexAuthMode: vertexModeSelect.getValue() || 'express',
      vertexAuthType: vertexAuthSelect.getValue() || 'service-account',
      vertexProjectId: String($('[data-api-field="vertexProjectId"]')?.value || '').trim(),
      vertexLocation: String($('[data-api-field="vertexLocation"]')?.value || 'global').trim() || 'global',
      vertexServiceAccountJson: enteredSa || latest.vertexServiceAccountJson || '',
      vertexAccessToken: enteredTok || latest.vertexAccessToken || '',
    });
  }

  function syncRunningStatusUI() {
    const status = hostAdapter?.getExtraApiStatus?.();
    const running = Boolean(status?.running || status?.state === 'running');
    $('[data-action="abort-api"]')?.classList.toggle('nyp-shub-hidden', !running);
    const runBtn = $('[data-action="run-now"]');
    if (runBtn) runBtn.disabled = running;
    if (running && status?.message) {
      setFeedback('api', status.message, 'gold');
    }
  }

  // ==================== Tab 1B: Appearance & Portraits ====================
  function hydrateUiTab() {
    const s = getHostSettings(hostAdapter, snap);
    const numInp = $('[data-ui-field="hudMaxWidthPx"]');
    if (numInp) numInp.value = String(clampNumber(s.hudMaxWidthPx, 940, 760, 1600));
    const portraits = normalizeUserDefaultPortraitsSettings(
      hostAdapter?.getUserDefaultPortraits?.() || s.userDefaultPortraits
    );
    $$('[data-portrait-key]').forEach((inp) => {
      const key = inp.getAttribute('data-portrait-key');
      if (key && key in portraits) {
        inp.value = String(portraits[key] || '');
      }
    });
  }

  // ==================== Tab 1C: Maintenance & Lazy Widgets ====================
  function hydrateMaintTab() {
    const s = getHostSettings(hostAdapter, snap);
    const setChk = (field, val) => {
      const el = $(`[data-maint-field="${field}"]`);
      if (el) el.checked = Boolean(val);
    };
    setChk('enabled', s.enabled !== false);
    setChk('enableDomPurifier', s.enableDomPurifier !== false);
    setChk('portraitAutoSniff', s.portraitAutoSniff !== false);
    setChk('debugForceUnlock', readHostDebugForceUnlock(hostAdapter, snap));
    renderLazyWidgetsList();
  }

  function renderLazyWidgetsList() {
    const host = $('[data-mount="lazy-widgets-list"]');
    if (!host) return;
    const list = hostAdapter?.getLazyWidgetStatuses?.() || [];
    if (!Array.isArray(list) || list.length === 0) {
      host.innerHTML = `<div class="nyp-shub-sub">当前暂无待按需唤醒的云端扩展组件</div>`;
      return;
    }
    host.innerHTML = list.map((item) => {
      const id = String(item.id || '');
      const title = String(item.title || item.name || id);
      const state = String(item.status || item.state || (item.loaded ? '已加载' : '待命'));
      const isLoaded = Boolean(item.loaded || state === 'loaded' || state === 'registered');
      return `
        <div class="nyp-shub-widget-row">
          <div>
            <strong>${escapeHtml(title)}</strong>
            <span class="nyp-shub-badge ${isLoaded ? 'is-jade' : ''}" style="margin-left:6px;">${escapeHtml(isLoaded ? '已加载' : state)}</span>
          </div>
          <button type="button" class="nyp-shub-btn is-dark" data-wake-widget="${escapeHtml(id)}" ${isLoaded ? 'disabled' : ''}>${isLoaded ? '已唤醒' : '立即唤醒'}</button>
        </div>
      `;
    }).join('');
  }

  // ==================== Tab 2: Playbook & 749 Fortune Workshop ====================
  function hydrateCapsBar() {
    const chk = $('[data-pb-cap="playbookEnabled"]');
    const inpEntries = $('[data-pb-cap="maxFortuneEntries"]');
    const inpChars = $('[data-pb-cap="maxFortuneChars"]');
    if (chk) chk.checked = workingPm.playbookEnabled !== false;
    if (inpEntries) {
      inpEntries.value = String(workingPm.playbookCaps?.maxFortuneEntries ?? DEFAULT_PLAYBOOK_CAPS.maxFortuneEntries);
    }
    if (inpChars) {
      inpChars.value = String(workingPm.playbookCaps?.maxFortuneChars ?? DEFAULT_PLAYBOOK_CAPS.maxFortuneChars);
    }
  }

  function readCapsFromBar() {
    const chk = $('[data-pb-cap="playbookEnabled"]');
    const inpEntries = $('[data-pb-cap="maxFortuneEntries"]');
    const inpChars = $('[data-pb-cap="maxFortuneChars"]');
    return {
      playbookEnabled: chk ? Boolean(chk.checked) : true,
      playbookCaps: {
        maxFortuneEntries: clampNumber(inpEntries?.value, DEFAULT_PLAYBOOK_CAPS.maxFortuneEntries, 0, 50),
        maxFortuneChars: clampNumber(inpChars?.value, DEFAULT_PLAYBOOK_CAPS.maxFortuneChars, 100, 20000),
      },
    };
  }

  function renderPlaybookList() {
    const listBox = $('[data-mount="playbook-list"]');
    const countEl = $('[data-pb-count="total"]');
    if (!listBox) return;
    const all = Array.isArray(workingPm.playbooks) ? workingPm.playbooks : [];
    if (countEl) countEl.textContent = String(all.length);

    const filtered = all.filter((entry) => {
      if (listKindFilter === 'lingxi') return entry.kind !== 'fortune';
      if (listKindFilter === 'fortune') return entry.kind === 'fortune';
      return true;
    });

    if (filtered.length === 0) {
      listBox.innerHTML = `<div class="nyp-shub-sub">当前分类下暂无剧本，可点上方「＋ 新建剧本」或从「749 气运库」点选添加。</div>`;
      return;
    }

    listBox.innerHTML = filtered.map((entry) => {
      const active = entry.id === selectedPlaybookId;
      let tagText = getKindLabel(entry.kind);
      let badgeCls = 'is-jade';
      if (entry.kind === 'lingxi-act') {
        tagText = getActLabel(entry.actStage);
      } else if (entry.kind === 'lingxi-form') {
        tagText = getFormLabel(entry.form);
      } else if (entry.kind === 'fortune') {
        tagText = `${entry.caseId || entry.routeId || '未编号'} · ${getPoolChineseName(entry.poolId)}`;
        badgeCls = entry.poolId === 'true' ? 'is-true' : '';
      }
      const snippet = String(entry.content || '').slice(0, 48);
      return `
        <button type="button" class="nyp-shub-item-btn${active ? ' is-active' : ''}" data-select-pb="${escapeHtml(entry.id)}">
          <div class="nyp-shub-item-top">
            <strong>${escapeHtml(entry.title || entry.id)}${entry.enabled === false ? '（已停用）' : ''}</strong>
            <span class="nyp-shub-badge ${badgeCls}">${escapeHtml(tagText)}</span>
          </div>
          <div class="nyp-shub-item-desc">${escapeHtml(snippet)}${String(entry.content || '').length > 48 ? '…' : ''}</div>
        </button>
      `;
    }).join('');
  }

  function renderPoolFilterButtons() {
    const bar = $('[data-pool-filter-bar="1"]');
    if (!bar) return;
    bar.innerHTML = POOL_FILTERS.map((pf) => {
      const active = pf.id === fortunePoolFilter;
      return `<button type="button" class="nyp-shub-chip${active ? ' is-active' : ''}" data-pool-filter="${escapeHtml(pf.id)}">${escapeHtml(pf.label)}</button>`;
    }).join('');
  }

  function renderFortuneSearchResults() {
    const box = $('[data-mount="fortune-results"]');
    const hitCountEl = $('[data-fortune-hit-count="1"]');
    if (!box) return;
    const q = fortuneSearchQuery.trim().toLowerCase();
    const index = getFortuneSearchIndex();
    const matched = [];
    for (let i = 0; i < index.length; i += 1) {
      const item = index[i];
      if (fortunePoolFilter !== 'all' && item.route.poolId !== fortunePoolFilter) continue;
      if (q && !item.haystack.includes(q)) continue;
      matched.push(item.route);
    }

    if (hitCountEl) {
      hitCountEl.textContent = matched.length > 40
        ? `共匹配 ${matched.length} 条（展示前 40 条，输入关键字或 R-编号可精确缩小范围）`
        : `共匹配 ${matched.length} 条官方气运`;
    }

    const slice = matched.slice(0, 40);
    if (slice.length === 0) {
      box.innerHTML = `<div class="nyp-shub-sub">未找到匹配气运，请换个关键字或清空来源池筛选。</div>`;
      return;
    }

    const existingCaseSet = new Set(
      (workingPm.playbooks || [])
        .filter((p) => p.kind === 'fortune' && p.caseId && p.poolId)
        .map((p) => `${p.caseId}::${p.poolId}`)
    );

    box.innerHTML = slice.map((r) => {
      const poolCn = getPoolChineseName(r.poolId, r.poolLabel);
      const hasPb = existingCaseSet.has(`${r.caseId}::${r.poolId}`);
      const isSelected = Boolean(draftPlaybook?.kind === 'fortune' && draftPlaybook?.caseId === r.caseId && draftPlaybook?.poolId === r.poolId);
      const descPreview = String(r.cardText || r.desc || '').slice(0, 56);
      return `
        <button type="button" class="nyp-shub-item-btn${isSelected ? ' is-active' : ''}" data-pick-route="${escapeHtml(r.caseId)}">
          <div class="nyp-shub-item-top">
            <strong>${escapeHtml(r.name)}${hasPb ? ' ★' : ''}</strong>
            <span class="nyp-shub-badge ${r.isTrue ? 'is-true' : 'is-jade'}">[${escapeHtml(r.caseId)} · ${escapeHtml(poolCn)}]</span>
          </div>
          <div class="nyp-shub-item-desc">${escapeHtml(descPreview)}${String(r.cardText || r.desc || '').length > 56 ? '…' : ''}</div>
        </button>
      `;
    }).join('');
  }

  function loadPlaybookIntoEditor(entry) {
    if (!entry) {
      draftPlaybook = {
        id: `custom-pb-${Date.now()}`,
        kind: 'lingxi-core',
        title: '新建中文剧本',
        enabled: true,
        priority: 50,
        actStage: null,
        form: null,
        caseId: null,
        routeId: null,
        poolId: null,
        fortuneName: null,
        tags: [],
        content: '',
      };
      boundRouteForDraft = null;
    } else {
      draftPlaybook = {
        ...entry,
        tags: Array.isArray(entry.tags) ? [...entry.tags] : [],
      };
      boundRouteForDraft =
        (entry.caseId && ROUTE_BY_CASE_ID.get(entry.caseId)) ||
        (entry.routeId && ROUTE_BY_ID.get(entry.routeId)) ||
        null;
    }
    selectedPlaybookId = draftPlaybook.id;

    const titleInp = $('[data-pb-field="title"]');
    const prioInp = $('[data-pb-field="priority"]');
    const enChk = $('[data-pb-field="enabled"]');
    const contentTa = $('[data-pb-field="content"]');
    if (titleInp) titleInp.value = String(draftPlaybook.title || '');
    if (prioInp) prioInp.value = String(Number.isFinite(Number(draftPlaybook.priority)) ? Number(draftPlaybook.priority) : 50);
    if (enChk) enChk.checked = draftPlaybook.enabled !== false;
    if (contentTa) contentTa.value = String(draftPlaybook.content || '');

    pbKindSelect.setValue(draftPlaybook.kind || 'lingxi-core');
    pbActSelect.setValue(String(draftPlaybook.actStage ?? 0));
    pbFormSelect.setValue(String(draftPlaybook.form || 'qingling'));
    syncPlaybookEditorConditionUI();
  }

  function syncPlaybookEditorConditionUI() {
    if (!draftPlaybook) return;
    const kind = draftPlaybook.kind || 'lingxi-core';
    $('[data-cond-slot="act"]')?.classList.toggle('nyp-shub-hidden', kind !== 'lingxi-act');
    $('[data-cond-slot="form"]')?.classList.toggle('nyp-shub-hidden', kind !== 'lingxi-form');
    $('[data-cond-slot="core"]')?.classList.toggle('nyp-shub-hidden', kind !== 'lingxi-core');
    $('[data-cond-slot="fortune"]')?.classList.toggle('nyp-shub-hidden', kind !== 'fortune');

    const heading = $('[data-editor-heading="1"]');
    const badge = $('[data-editor-badge="1"]');
    if (heading) heading.textContent = `正在编辑：${draftPlaybook.title || '未命名剧本'}`;

    let badgeText = '常驻生效';
    if (kind === 'lingxi-act') {
      badgeText = `${getActLabel(draftPlaybook.actStage)} · 未到自动隐藏`;
    } else if (kind === 'lingxi-form') {
      badgeText = `幻化条件：${getFormLabel(draftPlaybook.form)}`;
    } else if (kind === 'fortune') {
      const poolCn = getPoolChineseName(draftPlaybook.poolId, boundRouteForDraft?.poolLabel);
      badgeText = draftPlaybook.caseId
        ? `[${draftPlaybook.caseId} · ${poolCn}]`
        : '请先绑定 749 气运';
      const fBadge = $('[data-bound-fortune-badge="1"]');
      if (fBadge) {
        fBadge.textContent = draftPlaybook.caseId && draftPlaybook.poolId
          ? `[${draftPlaybook.caseId} · ${poolCn}] ${draftPlaybook.fortuneName || boundRouteForDraft?.name || draftPlaybook.title || ''}`
          : '尚未绑定气运，请点击左侧「749 气运库搜索」选择一条气运';
      }
    }
    if (badge) badge.textContent = badgeText;

    const rawBox = $('[data-raw-mapping="1"]');
    if (rawBox) {
      const lines = [
        `条目标识 id：${draftPlaybook.id}`,
        `归类 kind：${kind}`,
      ];
      if (kind === 'lingxi-act') lines.push(`生效幕数 actStage：${draftPlaybook.actStage ?? 0}`);
      if (kind === 'lingxi-form') lines.push(`生效形态 form：${draftPlaybook.form || 'qingling'}`);
      if (kind === 'fortune') {
        lines.push(`唯一编号 caseId：${draftPlaybook.caseId || '(未绑定)'} ｜ 目录键 routeId：${draftPlaybook.routeId || '(未绑定)'} ｜ 来源池 poolId：${draftPlaybook.poolId || '(未绑定)'}`);
      }
      lines.push('输出标签协议：<dy_scene>（含 <lingxi> / <qiyun_fx> / <char_state>）与独立 <dy_patch>（不改写原卡 <UpdateVariable>）。');
      rawBox.textContent = lines.join('\n');
    }
  }

  function renderAdvancedPipelineSection() {
    advPipelineRendered = true;
    presetModeSelect.setValue(workingPm.mode || 'builtin-stack');
    const supChk = $('[data-adv-pm="autoSuppressMainProtocolWhenExtraEnabled"]');
    if (supChk) supChk.checked = workingPm.autoSuppressMainProtocolWhenExtraEnabled !== false;

    const listBox = $('[data-mount="adv-entries-list"]');
    if (!listBox) return;
    const entries = Array.isArray(workingPm.entries) ? workingPm.entries : [];
    listBox.innerHTML = entries.map((e) => `
      <div class="nyp-shub-card" style="padding:9px;gap:6px;" data-adv-entry-id="${escapeHtml(e.id)}">
        <div class="nyp-shub-inline" style="justify-content:space-between;">
          <label class="nyp-shub-inline" style="gap:6px;cursor:pointer;">
            <input type="checkbox" data-adv-entry-enabled="${escapeHtml(e.id)}" ${e.enabled !== false ? 'checked' : ''} />
            <strong>${escapeHtml(e.name || e.id)}</strong>
          </label>
          <span class="nyp-shub-badge">${escapeHtml(e.role || 'system')} / ${escapeHtml(e.scope || 'both')}</span>
        </div>
        <textarea class="nyp-shub-textarea" style="min-height:76px;" data-adv-entry-content="${escapeHtml(e.id)}">${escapeHtml(e.content || '')}</textarea>
      </div>
    `).join('');
  }

  function switchMainTab(tabName) {
    syncLayoutClasses(false);
    activeMainTab = tabName === 'workshop' ? 'workshop' : 'settings';
    $$('[data-main-tab]').forEach((btn) => {
      const active = btn.getAttribute('data-main-tab') === activeMainTab;
      btn.classList.toggle('is-jade', active);
      btn.classList.toggle('is-active', active);
      btn.classList.toggle('is-dark', !active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    $$('[data-main-panel]').forEach((panel) => {
      panel.classList.toggle('nyp-shub-hidden', panel.getAttribute('data-main-panel') !== activeMainTab);
    });
    if (activeMainTab === 'workshop') {
      hydrateCapsBar();
      if (activeWorkshopLeftMode === 'fortune') {
        renderPoolFilterButtons();
        renderFortuneSearchResults();
      } else {
        renderPlaybookList();
      }
      const advDetails = $('[data-adv-details="1"]');
      if (advDetails?.open && !advPipelineRendered) {
        renderAdvancedPipelineSection();
      }
      if (!draftPlaybook) {
        loadPlaybookIntoEditor(workingPm.playbooks[0] || null);
      }
    }
  }

  function switchSettingsSubTab(sub, { scrollIntoView = false } = {}) {
    activeSettingsSubTab = sub === 'ui' || sub === 'maint' ? sub : 'api';
    $$('[data-settings-sub]').forEach((btn) => {
      const active = btn.getAttribute('data-settings-sub') === activeSettingsSubTab;
      btn.classList.toggle('is-jade', active);
      btn.classList.toggle('is-active', active);
      btn.classList.toggle('is-dark', !active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    $$('[data-settings-panel]').forEach((panel) => {
      panel.classList.toggle('nyp-shub-hidden', panel.getAttribute('data-settings-panel') !== activeSettingsSubTab);
    });
    if (activeSettingsSubTab === 'ui') hydrateUiTab();
    if (activeSettingsSubTab === 'maint') hydrateMaintTab();
    if (scrollIntoView) {
      const targetPanel = $(`[data-settings-panel="${activeSettingsSubTab}"]`);
      targetPanel?.scrollIntoView?.({ block: 'nearest' });
    }
  }

  function switchWorkshopLeftMode(mode) {
    activeWorkshopLeftMode = mode === 'fortune' ? 'fortune' : 'list';
    $$('[data-wleft]').forEach((btn) => {
      const active = btn.getAttribute('data-wleft') === activeWorkshopLeftMode;
      btn.classList.toggle('is-jade', active);
      btn.classList.toggle('is-active', active);
      btn.classList.toggle('is-dark', !active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    $$('[data-wleft-panel]').forEach((p) => {
      p.classList.toggle('nyp-shub-hidden', p.getAttribute('data-wleft-panel') !== activeWorkshopLeftMode);
    });
    if (activeWorkshopLeftMode === 'fortune') {
      renderPoolFilterButtons();
      renderFortuneSearchResults();
    } else {
      renderPlaybookList();
    }
  }

  // ==================== Input Hotkey & IME 229 Guards ====================
  const guardInputEvent = (ev) => {
    const tag = ev.target?.tagName?.toLowerCase?.();
    if (tag !== 'input' && tag !== 'textarea') return;
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      if (!closeAllDropdowns()) {
        closeSettingsHubPopover(mountTarget);
      }
      return;
    }
    ev.stopPropagation();
    if (isImeEvent(ev)) return;
  };
  mask.addEventListener('keydown', guardInputEvent, { signal });
  mask.addEventListener('keyup', guardInputEvent, { signal });
  mask.addEventListener('keypress', guardInputEvent, { signal });

  doc.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape') return;
    if (!isSettingsHubPopoverOpen(mountTarget)) return;
    if (isImeEvent(ev)) return;
    ev.preventDefault();
    ev.stopPropagation();
    if (!closeAllDropdowns()) {
      closeSettingsHubPopover(mountTarget);
    }
  }, { signal });

  // ==================== Delegated Click & Change Events ====================
  mask.addEventListener('click', async (ev) => {
    // Close open custom dropdowns on outside click
    const insideSelect = ev.target?.closest?.('.nyp-jselect');
    if (!insideSelect) {
      closeAllDropdowns();
    } else {
      for (const dd of openDropdowns) {
        if (dd.el !== insideSelect && dd.isOpen()) dd.close(false);
      }
    }

    if (ev.target === mask || ev.target?.closest?.('[data-shub-close="1"]')) {
      closeSettingsHubPopover(mountTarget);
      return;
    }

    const mainTabBtn = ev.target?.closest?.('[data-main-tab]');
    if (mainTabBtn) {
      switchMainTab(mainTabBtn.getAttribute('data-main-tab'));
      return;
    }

    const subTabBtn = ev.target?.closest?.('[data-settings-sub]');
    if (subTabBtn) {
      switchSettingsSubTab(subTabBtn.getAttribute('data-settings-sub'));
      return;
    }

    const genModeBtn = ev.target?.closest?.('[data-gen-mode]');
    if (genModeBtn) {
      const targetMode = genModeBtn.getAttribute('data-gen-mode') === 'extra-api' ? 'extra-api' : 'main-chat';
      const draftCfg = readDraftApiConfig();
      if (typeof hostAdapter?.setOutputMode === 'function') {
        const res = hostAdapter.setOutputMode(targetMode, {
          draftExtraApi: draftCfg,
          confirmStNative: draftCfg.provider === 'st-native',
          silent: true,
        });
        workingApi = normalizeExtraApiConfig(getHostSettings(hostAdapter, snap).extraApi || draftCfg);
        if (!res?.switched && targetMode === 'extra-api') {
          setFeedback('api', res?.reason || res?.message || '请先填妥副模型接口地址、密钥或模型名后再开启独立副模型', 'error');
        } else {
          setFeedback('api', res?.message || (targetMode === 'extra-api' ? '已切换为「独立副模型后台生成」' : '已切换为「跟随主 AI 顺带生成」'));
        }
      } else {
        workingApi = normalizeExtraApiConfig({ ...draftCfg, enabled: targetMode === 'extra-api' });
        persistSettingsPartial(hostAdapter, { extraApi: workingApi });
        setFeedback('api', targetMode === 'extra-api' ? '已切换为「独立副模型后台生成」' : '已切换为「跟随主 AI 顺带生成」');
      }
      syncModeCardsUI();
      void refresh?.();
      return;
    }

    const locChip = ev.target?.closest?.('[data-vertex-loc]');
    if (locChip) {
      const loc = locChip.getAttribute('data-vertex-loc') || 'global';
      const locInp = $('[data-api-field="vertexLocation"]');
      if (locInp) locInp.value = loc;
      workingApi.vertexLocation = loc;
      syncApiVisibility();
      return;
    }

    const wLeftBtn = ev.target?.closest?.('[data-wleft]');
    if (wLeftBtn) {
      switchWorkshopLeftMode(wLeftBtn.getAttribute('data-wleft'));
      return;
    }

    const listFilterBtn = ev.target?.closest?.('[data-list-filter]');
    if (listFilterBtn) {
      listKindFilter = listFilterBtn.getAttribute('data-list-filter') || 'all';
      $$('[data-list-filter]').forEach((b) => b.classList.toggle('is-active', b === listFilterBtn));
      renderPlaybookList();
      return;
    }

    const poolBtn = ev.target?.closest?.('[data-pool-filter]');
    if (poolBtn) {
      fortunePoolFilter = poolBtn.getAttribute('data-pool-filter') || 'all';
      renderPoolFilterButtons();
      renderFortuneSearchResults();
      return;
    }

    const selectPbBtn = ev.target?.closest?.('[data-select-pb]');
    if (selectPbBtn) {
      const pbId = selectPbBtn.getAttribute('data-select-pb');
      const hit = (workingPm.playbooks || []).find((p) => p.id === pbId);
      if (hit) {
        loadPlaybookIntoEditor(hit);
        renderPlaybookList();
      }
      return;
    }

    const pickRouteBtn = ev.target?.closest?.('[data-pick-route]');
    if (pickRouteBtn) {
      const caseId = pickRouteBtn.getAttribute('data-pick-route');
      const routeObj = ROUTE_BY_CASE_ID.get(caseId);
      if (!routeObj) return;
      const existing = (workingPm.playbooks || []).find(
        (p) => p.kind === 'fortune' && p.caseId === routeObj.caseId && p.poolId === routeObj.poolId
      );
      if (existing) {
        loadPlaybookIntoEditor(existing);
        setFeedback('workshop', `已载入既有气运剧本 [${routeObj.caseId} · ${getPoolChineseName(routeObj.poolId, routeObj.poolLabel)}] ${routeObj.name}`);
      } else {
        const poolCn = getPoolChineseName(routeObj.poolId, routeObj.poolLabel);
        const newEntry = {
          id: `fortune-${routeObj.caseId.toLowerCase()}-${routeObj.poolId}`,
          kind: 'fortune',
          title: `${routeObj.name}（${poolCn}）`,
          enabled: true,
          priority: routeObj.isTrue ? 55 : 40,
          actStage: null,
          form: null,
          caseId: routeObj.caseId,
          routeId: routeObj.id,
          poolId: routeObj.poolId,
          fortuneName: routeObj.name,
          tags: [routeObj.poolId, routeObj.group].filter(Boolean),
          content: `【原卡气运基准】${routeObj.cardText || routeObj.desc}\n【演出指引】当主角动用「${routeObj.name}」时，结合当下局面描写具体异象，并在 <qiyun_fx> 标签中记录核心反馈。`,
        };
        loadPlaybookIntoEditor(newEntry);
        setFeedback('workshop', `已按 [${routeObj.caseId} · ${poolCn}] 创建气运草稿，修改后请点「保存本条 / 保存工坊设置」`, 'gold');
      }
      $$('[data-mount="fortune-results"] [data-pick-route]').forEach((btn) => {
        btn.classList.toggle('is-active', btn.getAttribute('data-pick-route') === routeObj.caseId);
      });
      return;
    }

    const insertTagBtn = ev.target?.closest?.('[data-insert-tag]');
    if (insertTagBtn) {
      const tagText = insertTagBtn.getAttribute('data-insert-tag') || '';
      const ta = $('[data-pb-field="content"]');
      if (ta && tagText) {
        const start = typeof ta.selectionStart === 'number' ? ta.selectionStart : ta.value.length;
        const end = typeof ta.selectionEnd === 'number' ? ta.selectionEnd : ta.value.length;
        ta.value = `${ta.value.slice(0, start)}${tagText}${ta.value.slice(end)}`;
        ta.focus();
        const cursor = start + tagText.length;
        ta.setSelectionRange?.(cursor, cursor);
      }
      return;
    }

    const wakeBtn = ev.target?.closest?.('[data-wake-widget]');
    if (wakeBtn) {
      const wid = wakeBtn.getAttribute('data-wake-widget');
      if (!wid || typeof hostAdapter?.wakeLazyWidgetById !== 'function') return;
      wakeBtn.disabled = true;
      setFeedback('maint', `正在按需唤醒扩展组件「${wid}」…`, 'gold');
      try {
        const res = await hostAdapter.wakeLazyWidgetById(wid);
        renderLazyWidgetsList();
        void refresh?.();
        setFeedback('maint', res?.ok ? `已唤醒组件「${wid}」` : (res?.error || `唤醒「${wid}」未成功`), res?.ok ? 'ok' : 'error');
      } catch (err) {
        setFeedback('maint', `唤醒组件失败：${err?.message || String(err)}`, 'error');
      }
      return;
    }

    const actionBtn = ev.target?.closest?.('[data-action]');
    if (!actionBtn) return;
    const action = actionBtn.getAttribute('data-action');

    if (action === 'toggle-key-mask') {
      keyVisible = !keyVisible;
      $$('[data-api-field="apiKey"], [data-api-field="vertexExpressKey"], [data-api-field="vertexAccessToken"]').forEach((inp) => {
        inp.type = keyVisible ? 'text' : 'password';
      });
      $$('[data-action="toggle-key-mask"]').forEach((b) => {
        b.textContent = keyVisible ? '隐藏' : '显示';
      });
      return;
    }

    if (action === 'upload-vertex-sa') {
      $('[data-file-input="vertex-sa"]')?.click();
      return;
    }

    if (action === 'goto-workshop') {
      switchMainTab('workshop');
      return;
    }

    if (action === 'pick-fortune-from-left') {
      switchWorkshopLeftMode('fortune');
      $('[data-fortune-search="1"]')?.focus();
      return;
    }

    if (action === 'save-api') {
      const cfg = readDraftApiConfig();
      workingApi = cfg;
      persistSettingsPartial(hostAdapter, { extraApi: cfg });
      hydrateApiFormFromWorking();
      void refresh?.();
      setFeedback('api', `已保存副模型配置（当前通道：${PROVIDER_OPTIONS.find((p) => p.value === cfg.provider)?.label || cfg.provider}${cfg.model ? ` · ${cfg.model}` : ''}）`);
      return;
    }

    if (action === 'fetch-models') {
      if (typeof hostAdapter?.fetchExtraApiModels !== 'function') {
        setFeedback('api', '当前宿主未挂载拉取模型列表接口，请直接在左侧输入框填写模型名', 'error');
        return;
      }
      const cfg = readDraftApiConfig();
      actionBtn.disabled = true;
      setFeedback('api', '正在从接口拉取可用模型列表…', 'gold');
      try {
        const res = await hostAdapter.fetchExtraApiModels(cfg);
        const list = Array.isArray(res?.models) ? res.models : (Array.isArray(res) ? res : []);
        if (list.length > 0) {
          fetchedModels = list.map((m) => (typeof m === 'string' ? m : String(m?.id || m?.name || ''))).filter(Boolean);
          const pick = cfg.model && fetchedModels.includes(cfg.model) ? cfg.model : fetchedModels[0];
          const modelInp = $('[data-api-field="model"]');
          if (modelInp && !modelInp.value.trim()) modelInp.value = pick;
          modelSelect.setOptions(buildModelOptions(fetchedModels, modelInp?.value || pick, cfg.provider), modelInp?.value || pick);
          setFeedback('api', `已拉取 ${fetchedModels.length} 个可用模型，可在下方国风下拉单中点选`);
        } else {
          setFeedback('api', res?.message || res?.error || '未拉取到可用模型，请检查接口地址与密钥或手动输入模型名', 'error');
        }
      } catch (err) {
        setFeedback('api', `拉取模型失败：${err?.message || String(err)}`, 'error');
      } finally {
        actionBtn.disabled = false;
      }
      return;
    }

    if (action === 'test-api') {
      if (typeof hostAdapter?.testExtraApiConnection !== 'function') {
        setFeedback('api', '当前宿主未挂载连通性测试接口', 'error');
        return;
      }
      const cfg = readDraftApiConfig();
      actionBtn.disabled = true;
      setFeedback('api', '正在发送轻量探针测试接口连通性…', 'gold');
      try {
        const res = await hostAdapter.testExtraApiConnection(cfg);
        if (res?.ok) {
          setFeedback('api', res.message || `连通性测试通过${res.latencyMs ? `（耗时 ${res.latencyMs}ms）` : ''}`);
        } else {
          setFeedback('api', res?.message || res?.error || '连通性测试未通过，请检查地址、密钥与模型名', 'error');
        }
      } catch (err) {
        setFeedback('api', `连通性测试异常：${err?.message || String(err)}`, 'error');
      } finally {
        actionBtn.disabled = false;
      }
      return;
    }

    if (action === 'run-now') {
      const runner = hostAdapter?.runManualExtraDeduction || hostAdapter?.runExtraSidecarAnalysis;
      if (typeof runner !== 'function') {
        setFeedback('api', '当前宿主未挂载立即补全接口', 'error');
        return;
      }
      const cfg = readDraftApiConfig();
      persistSettingsPartial(hostAdapter, { extraApi: cfg });
      actionBtn.disabled = true;
      $('[data-action="abort-api"]')?.classList.remove('nyp-shub-hidden');
      setFeedback('api', '正在后台补全当层灵汐与气运数据，可随时点「中止请求」取消…', 'gold');
      try {
        const res = await runner.call(hostAdapter, { force: true });
        if (res?.ok) {
          await refresh?.();
          setFeedback('api', res.message || '当层补全已完成并刷新界面');
        } else if (res?.aborted) {
          setFeedback('api', res.message || '已手动中止本次请求', 'gold');
        } else {
          setFeedback('api', res?.message || res?.error || '当层补全未成功', 'error');
        }
      } catch (err) {
        setFeedback('api', `补全当层异常：${err?.message || String(err)}`, 'error');
      } finally {
        actionBtn.disabled = false;
        syncRunningStatusUI();
      }
      return;
    }

    if (action === 'abort-api') {
      const res = hostAdapter?.abortExtraApiRequest?.('用户在设置窗口中中止了请求');
      syncRunningStatusUI();
      setFeedback('api', res?.message || '已中止当前副模型请求', 'gold');
      return;
    }

    if (action === 'apply-maxw') {
      const numInp = $('[data-ui-field="hudMaxWidthPx"]');
      const px = clampNumber(numInp?.value, 940, 760, 1600);
      if (numInp) numInp.value = String(px);
      if (MAX_WIDTH_OPTIONS.some((o) => o.value === String(px))) {
        maxWidthSelect.setValue(String(px));
      }
      persistSettingsPartial(hostAdapter, { hudMaxWidthPx: px });
      void refresh?.();
      setFeedback('ui', `桌面端最大宽度已保存为 ${px} 像素`);
      return;
    }

    if (action === 'save-portraits') {
      const nextPortraits = {};
      $$('[data-portrait-key]').forEach((inp) => {
        const key = inp.getAttribute('data-portrait-key');
        if (key) nextPortraits[key] = String(inp.value || '').trim();
      });
      if (typeof hostAdapter?.setUserDefaultPortraits === 'function') {
        hostAdapter.setUserDefaultPortraits(nextPortraits);
      } else {
        persistSettingsPartial(hostAdapter, { userDefaultPortraits: normalizeUserDefaultPortraitsSettings(nextPortraits) });
      }
      hydrateUiTab();
      void refresh?.();
      setFeedback('ui', '已保存主角与灵汐三态立绘图床设置（留空项已自动回退官方默认图床）');
      return;
    }

    if (action === 'reset-portraits') {
      if (typeof hostAdapter?.resetUserDefaultPortraits === 'function') {
        hostAdapter.resetUserDefaultPortraits();
      } else if (typeof hostAdapter?.setUserDefaultPortraits === 'function') {
        hostAdapter.setUserDefaultPortraits({ ...DEFAULT_USER_PORTRAITS });
      } else {
        persistSettingsPartial(hostAdapter, { userDefaultPortraits: { ...DEFAULT_USER_PORTRAITS } });
      }
      hydrateUiTab();
      void refresh?.();
      setFeedback('ui', '已恢复主角男女与灵汐三态默认官方图床链接');
      return;
    }

    if (action === 'reprocess-vars') {
      const fn = hostAdapter?.reprocessCurrentFloorVariables || hostAdapter?.reprocessLatestFloorVariables;
      if (typeof fn !== 'function') {
        setFeedback('maint', '当前宿主未挂载本楼变量重算接口', 'error');
        return;
      }
      actionBtn.disabled = true;
      setFeedback('maint', '正在从基线楼层重新计算本楼变量与状态…', 'gold');
      try {
        const res = await fn.call(hostAdapter);
        await refresh?.(true);
        setFeedback('maint', res?.ok ? (res.message || '已完成本楼变量重算') : (res?.reason || res?.error || '本楼变量重算未完成'), res?.ok ? 'ok' : 'error');
      } catch (err) {
        setFeedback('maint', `重算本楼变量异常：${err?.message || String(err)}`, 'error');
      } finally {
        actionBtn.disabled = false;
      }
      return;
    }

    if (action === 'reset-geometry') {
      if (typeof onResetGeometry === 'function') {
        onResetGeometry();
      } else {
        persistSettingsPartial(hostAdapter, {
          desktopOrbPos: null,
          desktopDrawerPos: null,
          mobileOrbDock: { side: 'right', yRatio: 0.72 },
        });
      }
      void refresh?.();
      setFeedback('maint', '已将桌面悬浮窗与手机悬浮球恢复至默认安全位置');
      return;
    }

    if (action === 'rescan-portraits') {
      const fn = hostAdapter?.rescanPortraits || hostAdapter?.triggerPortraitRescan;
      if (typeof fn !== 'function') {
        setFeedback('maint', '当前宿主未挂载立绘库重扫接口', 'error');
        return;
      }
      actionBtn.disabled = true;
      setFeedback('maint', '正在重新扫描本地与原卡立绘库…', 'gold');
      try {
        const res = await fn.call(hostAdapter, true);
        await refresh?.();
        setFeedback('maint', `立绘库同步完成：共索引 ${res?.totalIndexed ?? 0} 项`);
      } catch (err) {
        setFeedback('maint', `重扫立绘库异常：${err?.message || String(err)}`, 'error');
      } finally {
        actionBtn.disabled = false;
      }
      return;
    }

    if (action === 'sync-cloud-l2') {
      if (typeof hostAdapter?.syncCloudL2Widgets !== 'function') {
        setFeedback('maint', '当前宿主未挂载云端组件同步接口', 'error');
        return;
      }
      actionBtn.disabled = true;
      setFeedback('maint', '正在同步云端按需扩展组件清单…', 'gold');
      try {
        const res = await hostAdapter.syncCloudL2Widgets();
        renderLazyWidgetsList();
        await refresh?.();
        setFeedback('maint', res?.ok ? `云端组件同步完成（本次新载入 ${res?.newlyRegisteredIds?.length || 0} 项）` : (res?.remoteManifestError || '云端同步未成功'), res?.ok ? 'ok' : 'error');
      } catch (err) {
        setFeedback('maint', `同步云端组件异常：${err?.message || String(err)}`, 'error');
      } finally {
        actionBtn.disabled = false;
      }
      return;
    }

    if (action === 'clear-cloud-l2') {
      if (typeof hostAdapter?.clearCloudL2WidgetCache !== 'function') {
        setFeedback('maint', '当前宿主未挂载云端缓存清理接口', 'error');
        return;
      }
      actionBtn.disabled = true;
      try {
        const res = await hostAdapter.clearCloudL2WidgetCache({ silent: true });
        renderLazyWidgetsList();
        setFeedback('maint', res?.ok ? `已清空云端组件缓存（移除 ${res?.clearedCount ?? 0} 条）` : (res?.error || '清理缓存失败'), res?.ok ? 'ok' : 'error');
      } catch (err) {
        setFeedback('maint', `清理缓存异常：${err?.message || String(err)}`, 'error');
      } finally {
        actionBtn.disabled = false;
      }
      return;
    }

    if (action === 'new-playbook') {
      loadPlaybookIntoEditor(null);
      switchWorkshopLeftMode('list');
      renderPlaybookList();
      setFeedback('workshop', '已创建空白中文剧本草稿，填写后请点击「保存本条 / 保存工坊设置」', 'gold');
      return;
    }

    if (action === 'save-playbook') {
      if (!draftPlaybook) return;
      const titleVal = String($('[data-pb-field="title"]')?.value || '').trim();
      const contentVal = String($('[data-pb-field="content"]')?.value || '').trim();
      const prioVal = clampNumber($('[data-pb-field="priority"]')?.value, 50, -100, 999);
      const enabledVal = Boolean($('[data-pb-field="enabled"]')?.checked);
      const kind = pbKindSelect.getValue() || 'lingxi-core';

      if (!contentVal) {
        setFeedback('workshop', '剧本内容不能为空，请先填写给 AI 的中文演出指引', 'error');
        return;
      }
      if (kind === 'fortune' && (!draftPlaybook.caseId || !draftPlaybook.poolId)) {
        setFeedback('workshop', '749 气运剧本必须先从左侧「749 气运库搜索」绑定唯一 R-ID 与来源池，禁止仅按名字保存', 'error');
        return;
      }

      const nextEntry = {
        ...draftPlaybook,
        id: draftPlaybook.id || `custom-pb-${Date.now()}`,
        kind,
        title: titleVal || draftPlaybook.fortuneName || '未命名剧本',
        enabled: enabledVal,
        priority: prioVal,
        actStage: kind === 'lingxi-act' ? clampNumber(pbActSelect.getValue(), 0, 0, 5) : null,
        form: kind === 'lingxi-form' ? (pbFormSelect.getValue() || 'qingling') : null,
        caseId: kind === 'fortune' ? draftPlaybook.caseId : null,
        routeId: kind === 'fortune' ? draftPlaybook.routeId : null,
        poolId: kind === 'fortune' ? draftPlaybook.poolId : null,
        fortuneName: kind === 'fortune' ? (draftPlaybook.fortuneName || boundRouteForDraft?.name || titleVal) : null,
        content: contentVal,
      };

      const existingList = Array.isArray(workingPm.playbooks) ? [...workingPm.playbooks] : [];
      const idx = existingList.findIndex((p) => p.id === nextEntry.id);
      if (idx >= 0) existingList[idx] = nextEntry;
      else existingList.push(nextEntry);

      const capsPatch = readCapsFromBar();
      workingPm = persistHostPromptConfig(hostAdapter, {
        ...workingPm,
        ...capsPatch,
        playbooks: existingList,
      });
      const savedHit = workingPm.playbooks.find((p) => p.id === nextEntry.id) || workingPm.playbooks[0];
      loadPlaybookIntoEditor(savedHit);
      renderPlaybookList();
      renderFortuneSearchResults();
      void refresh?.();
      setFeedback('workshop', `已保存「${nextEntry.title}」与预算上限（最多 ${workingPm.playbookCaps.maxFortuneEntries} 条 / ${workingPm.playbookCaps.maxFortuneChars} 字）至浏览器插件设置`);
      return;
    }

    if (action === 'delete-playbook') {
      if (!draftPlaybook) return;
      const nextList = (workingPm.playbooks || []).filter((p) => p.id !== draftPlaybook.id);
      const capsPatch = readCapsFromBar();
      workingPm = persistHostPromptConfig(hostAdapter, {
        ...workingPm,
        ...capsPatch,
        playbooks: nextList,
      });
      loadPlaybookIntoEditor(workingPm.playbooks[0] || null);
      renderPlaybookList();
      renderFortuneSearchResults();
      void refresh?.();
      setFeedback('workshop', '已从浏览器插件设置中删除该条剧本', 'gold');
      return;
    }

    if (action === 'export-playbooks') {
      const capsPatch = readCapsFromBar();
      const bundle = normalizePlaybookBundle({
        schema: PLAYBOOK_BUNDLE_SCHEMA,
        version: 1,
        caps: capsPatch.playbookCaps,
        entries: workingPm.playbooks || [],
      });
      const jsonText = exportPlaybookBundleJson(bundle, { pretty: true });
      const ok = triggerJsonDownload(doc, 'daoyuan-playbooks.json', jsonText);
      setFeedback(
        'workshop',
        ok
          ? `已触发下载 daoyuan-playbooks.json（共 ${bundle.entries.length} 条剧本 · 协议 ${PLAYBOOK_BUNDLE_SCHEMA}）`
          : '当前环境不支持自动文件下载，但剧本包已按 daoyuan-playbooks/v1 校验就绪',
        ok ? 'ok' : 'gold'
      );
      return;
    }

    if (action === 'import-playbooks') {
      $('[data-file-input="import-playbooks"]')?.click();
      return;
    }

    if (action === 'reset-playbooks') {
      if (!resetConfirmArmed) {
        resetConfirmArmed = true;
        actionBtn.textContent = '再点一次确认恢复默认';
        setFeedback('workshop', '再次点击「恢复默认剧本」将把剧本列表与预算上限还原为内置默认版', 'gold');
        return;
      }
      resetConfirmArmed = false;
      actionBtn.textContent = '恢复默认剧本';
      workingPm = persistHostPromptConfig(hostAdapter, {
        ...workingPm,
        playbookEnabled: true,
        playbookCaps: { ...DEFAULT_PLAYBOOK_CAPS },
        playbooks: DEFAULT_PLAYBOOKS.map((e) => ({ ...e, tags: [...(e.tags || [])] })),
      });
      hydrateCapsBar();
      loadPlaybookIntoEditor(workingPm.playbooks[0] || null);
      renderPlaybookList();
      renderFortuneSearchResults();
      void refresh?.();
      setFeedback('workshop', `已恢复默认剧本库（${workingPm.playbooks.length} 条）与默认预算上限（5 条 / 1200 字）`);
      return;
    }

    if (action === 'save-adv-pm') {
      const modeVal = presetModeSelect.getValue() || 'builtin-stack';
      const supVal = Boolean($('[data-adv-pm="autoSuppressMainProtocolWhenExtraEnabled"]')?.checked);
      const nextEntries = (workingPm.entries || []).map((e) => {
        const chk = $(`[data-adv-entry-enabled="${CSS?.escape ? CSS.escape(e.id) : e.id}"]`);
        const ta = $(`[data-adv-entry-content="${CSS?.escape ? CSS.escape(e.id) : e.id}"]`);
        return {
          ...e,
          enabled: chk ? Boolean(chk.checked) : e.enabled !== false,
          content: ta ? String(ta.value || '') : e.content,
        };
      });
      workingPm = persistHostPromptConfig(hostAdapter, {
        ...workingPm,
        mode: modeVal,
        presetMode: modeVal,
        autoSuppressMainProtocolWhenExtraEnabled: supVal,
        entries: nextEntries,
      });
      renderAdvancedPipelineSection();
      setFeedback('workshop', `已保存高级提示词管线设置（当前：${PRESET_MODE_OPTIONS.find((m) => m.value === workingPm.mode)?.label || workingPm.mode}）`);
      return;
    }

    if (action === 'add-adv-entry') {
      const nextEntries = [
        ...(workingPm.entries || []),
        {
          id: `dyq-custom-${Date.now()}`,
          name: '自定义提示词条目',
          enabled: true,
          role: 'system',
          scope: 'both',
          position: 'system',
          content: '',
        },
      ];
      workingPm = persistHostPromptConfig(hostAdapter, { ...workingPm, entries: nextEntries });
      renderAdvancedPipelineSection();
      setFeedback('workshop', '已新增一条自定义提示词条目，编辑后请点「保存高级管线设置」', 'gold');
      return;
    }

    if (action === 'reset-core-prompts') {
      if (typeof hostAdapter?.resetCorePrompts === 'function') {
        workingPm = normalizePromptManagerConfig(hostAdapter.resetCorePrompts());
        renderAdvancedPipelineSection();
        setFeedback('workshop', '已还原核心内置提示词条目');
      } else {
        setFeedback('workshop', '当前宿主未挂载核心条目重置接口', 'error');
      }
      return;
    }

    if (action === 'export-full-pm') {
      const jsonText = typeof hostAdapter?.exportPromptConfigJson === 'function'
        ? hostAdapter.exportPromptConfigJson()
        : exportPromptManagerConfigJson(workingPm);
      const ok = triggerJsonDownload(doc, 'daoyuan-prompt-config.json', jsonText);
      setFeedback('workshop', ok ? '已导出完整高级提示词配置 daoyuan-prompt-config.json' : '高级配置 JSON 已生成', ok ? 'ok' : 'gold');
      return;
    }

    if (action === 'preview-assembled') {
      const preEl = $('[data-adv-preview="1"]');
      if (!preEl) return;
      if (typeof hostAdapter?.previewAssembledPrompts !== 'function') {
        preEl.textContent = '当前宿主未提供组装预览接口';
        preEl.classList.remove('nyp-shub-hidden');
        return;
      }
      try {
        const preview = hostAdapter.previewAssembledPrompts({ promptManager: workingPm });
        preEl.textContent = typeof preview === 'string' ? preview : JSON.stringify(preview, null, 2);
        preEl.classList.remove('nyp-shub-hidden');
      } catch (err) {
        preEl.textContent = `预览异常：${err?.message || String(err)}`;
        preEl.classList.remove('nyp-shub-hidden');
      }
    }
  }, { signal });

  // ==================== Change & Input Handlers ====================
  mask.addEventListener('change', async (ev) => {
    const t = ev.target;
    if (!t) return;

    const maintField = t.getAttribute?.('data-maint-field');
    if (maintField) {
      const checked = Boolean(t.checked);
      if (maintField === 'debugForceUnlock') {
        writeHostDebugForceUnlock(hostAdapter, checked);
        setFeedback('maint', checked ? '已开启「调试强开未解锁页签」（性别与灵宠过滤仍生效）' : '已关闭调试强开，恢复按持有气运解锁');
      } else {
        persistSettingsPartial(hostAdapter, { [maintField]: checked });
        if (maintField === 'enableDomPurifier') hostAdapter?.runDomPurifierIfEnabled?.();
        setFeedback('maint', '核心运行开关已更新并生效');
      }
      void refresh?.();
      return;
    }

    if (t.hasAttribute?.('data-pb-cap')) {
      const capsPatch = readCapsFromBar();
      workingPm = persistHostPromptConfig(hostAdapter, { ...workingPm, ...capsPatch });
      setFeedback('workshop', `单轮预算上限已更新：最多 ${workingPm.playbookCaps.maxFortuneEntries} 条 · ${workingPm.playbookCaps.maxFortuneChars} 字`);
      return;
    }

    if (t.getAttribute?.('data-file-input') === 'vertex-sa') {
      const file = t.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        const saTa = $('[data-api-field="vertexServiceAccountJson"]');
        const projInp = $('[data-api-field="vertexProjectId"]');
        if (saTa) saTa.value = text.trim();
        if (projInp && !projInp.value.trim() && parsed?.project_id) {
          projInp.value = String(parsed.project_id);
        }
        setFeedback('api', `已读取服务账号文件 ${file.name}，点击「保存配置」生效`);
      } catch (err) {
        setFeedback('api', `读取服务账号 JSON 失败：${err?.message || String(err)}`, 'error');
      } finally {
        t.value = '';
      }
      return;
    }

    if (t.getAttribute?.('data-file-input') === 'import-playbooks') {
      const file = t.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const pbResult = importPlaybookBundleJson(text);
        if (pbResult.ok && pbResult.bundle) {
          workingPm = persistHostPromptConfig(hostAdapter, {
            ...workingPm,
            playbookCaps: { ...pbResult.bundle.caps },
            playbooks: pbResult.bundle.entries,
          });
          hydrateCapsBar();
          loadPlaybookIntoEditor(workingPm.playbooks[0] || null);
          renderPlaybookList();
          renderFortuneSearchResults();
          void refresh?.();
          const warnNote = pbResult.warnings.length > 0 ? `（跳过 ${pbResult.warnings.length} 条无效项）` : '';
          setFeedback('workshop', `已导入剧本包「${file.name}」：共 ${workingPm.playbooks.length} 条生效剧本${warnNote}`);
        } else if (typeof hostAdapter?.importPromptConfigJson === 'function') {
          const imported = hostAdapter.importPromptConfigJson(text);
          if (imported?.ok && imported.config) {
            workingPm = normalizePromptManagerConfig(imported.config);
            hydrateCapsBar();
            loadPlaybookIntoEditor(workingPm.playbooks[0] || null);
            renderPlaybookList();
            renderAdvancedPipelineSection();
            setFeedback('workshop', `已导入完整提示词配置「${file.name}」`);
          } else {
            setFeedback('workshop', pbResult.error || imported?.error || '导入剧本包失败', 'error');
          }
        } else {
          const fullRes = importPromptManagerConfigJson(text, workingPm, file.name);
          if (fullRes.ok && fullRes.config) {
            workingPm = persistHostPromptConfig(hostAdapter, fullRes.config);
            hydrateCapsBar();
            loadPlaybookIntoEditor(workingPm.playbooks[0] || null);
            renderPlaybookList();
            renderAdvancedPipelineSection();
            setFeedback('workshop', `已导入完整提示词配置「${file.name}」`);
          } else {
            setFeedback('workshop', pbResult.error || fullRes.error || '导入剧本包失败', 'error');
          }
        }
      } catch (err) {
        setFeedback('workshop', `读取剧本包文件失败：${err?.message || String(err)}`, 'error');
      } finally {
        t.value = '';
      }
    }
  }, { signal });

  const advDetailsEl = $('[data-adv-details="1"]');
  advDetailsEl?.addEventListener('toggle', () => {
    if (advDetailsEl.open && !advPipelineRendered) {
      renderAdvancedPipelineSection();
    }
  }, { signal });

  const scheduleFortuneSearch = () => {
    if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(() => {
      searchDebounceTimer = null;
      if (!signal.aborted) renderFortuneSearchResults();
    }, 120);
  };

  mask.addEventListener('compositionend', (ev) => {
    const t = ev.target;
    if (t?.hasAttribute?.('data-fortune-search')) {
      fortuneSearchQuery = String(t.value || '');
      if (searchDebounceTimer) {
        clearTimeout(searchDebounceTimer);
        searchDebounceTimer = null;
      }
      renderFortuneSearchResults();
    }
  }, { signal });

  mask.addEventListener('input', (ev) => {
    const t = ev.target;
    if (!t) return;
    if (t.hasAttribute?.('data-fortune-search')) {
      if (isImeEvent(ev)) return;
      fortuneSearchQuery = String(t.value || '');
      scheduleFortuneSearch();
    } else if (t.getAttribute?.('data-api-field') === 'vertexLocation') {
      workingApi.vertexLocation = String(t.value || 'global').trim() || 'global';
      syncApiVisibility();
    } else if (t.getAttribute?.('data-pb-field') === 'title' && draftPlaybook) {
      draftPlaybook.title = String(t.value || '');
      const heading = $('[data-editor-heading="1"]');
      if (heading) heading.textContent = `正在编辑：${draftPlaybook.title || '未命名剧本'}`;
    }
  }, { signal });

  const offApiStatus = hostAdapter?.onExtraApiStatusChange?.(() => syncRunningStatusUI());

  // ==================== Initial Hydration ====================
  hydrateApiFormFromWorking();
  hydrateUiTab();
  hydrateMaintTab();
  syncRunningStatusUI();
  switchMainTab(activeMainTab);
  switchSettingsSubTab(activeSettingsSubTab, { scrollIntoView: activeMainTab === 'settings' && activeSettingsSubTab === 'maint' });

  const initialMsg = String(statusMessage || '').trim();
  if (initialMsg) {
    const topBanner = $('[data-feedback="top"]');
    if (topBanner) {
      topBanner.textContent = initialMsg;
      topBanner.classList.remove('nyp-shub-hidden');
      topBanner.classList.toggle('is-error', Boolean(isError));
      topBanner.classList.toggle('is-gold', !isError);
    }
    const targetSlot = activeMainTab === 'workshop' ? 'workshop' : activeSettingsSubTab;
    setFeedback(targetSlot, initialMsg, isError ? 'error' : 'gold');
  }

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    if (layoutRafId !== null) {
      win?.cancelAnimationFrame?.(layoutRafId);
      layoutRafId = null;
    }
    if (searchDebounceTimer) {
      clearTimeout(searchDebounceTimer);
      searchDebounceTimer = null;
    }
    controller.abort();
    try {
      offApiStatus?.();
    } catch (err) {
      console.warn('[settingsHubPopover] offApiStatus cleanup warning:', err);
    }
    try {
      resizeObserver?.disconnect?.();
    } catch (err) {
      console.warn('[settingsHubPopover] resizeObserver disconnect warning:', err);
    }
    const liveParent = mask.parentElement;
    mask.remove();
    if (liveParent && ACTIVE_POPOVERS.get(liveParent)?.maskEl === mask) {
      ACTIVE_POPOVERS.delete(liveParent);
    }
    if (ACTIVE_POPOVERS.get(mountTarget)?.maskEl === mask) {
      ACTIVE_POPOVERS.delete(mountTarget);
    }
    setHostHibernating(false);
    if (prevActiveEl && typeof prevActiveEl.focus === 'function' && prevActiveEl.isConnected) {
      try {
        prevActiveEl.focus();
      } catch (err) {
        console.warn('[settingsHubPopover] focus restore warning:', err);
      }
    }
  };

  mask.__nypShubCleanup = cleanup;
  ACTIVE_POPOVERS.set(mountTarget, { maskEl: mask, cleanup, prevActiveEl });
  return {
    el: mask,
    close: () => closeSettingsHubPopover(mountTarget),
    switchTab: switchMainTab,
  };
}
