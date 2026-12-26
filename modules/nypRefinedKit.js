/**
 * Stage 3 Refined UI Kit & L1 Sea-of-Consciousness Lingxi Whisper Drawer
 * (`modules/nypRefinedKit.js`).
 *
 * Strict Engineering Guardrails:
 *  - Pure browser native ES6+ with `.js` extensions, zero npm/TS/JSX.
 *  - 100% XSS escaping via `escapeHtml()` on every dynamic string.
 *  - Zero native select controls (uses accessible `createNypCustomSelect`).
 *  - Zero bare media queries (explicit `.is-desktop-mode` / `.is-mobile-mode` / `.is-ultra-narrow`).
 *  - All refined font sizes strictly `>= 12px`.
 *  - Mobile layers strictly `backdrop-filter: none !important`.
 *  - Never writes to SillyTavern's `#send_textarea`.
 */

import { normalizeExtraApiConfig } from '../core/extraApiEngine.js';
import { getParallelFloorStateForStat } from '../core/parallelFloorStore.js';
import {
  clearLingxiWhisper,
  getLingxiWhisperQueueState,
  queueLingxiWhisper,
} from '../core/promptManager.js';
import {
  DEFAULT_LINGXI_FEIYAN_PORTRAIT_MIRRORS,
  DEFAULT_LINGXI_QINGLING_PORTRAIT_MIRRORS,
  DEFAULT_LINGXI_TAICHU_PORTRAIT_MIRRORS,
  LINGXI_FORM_LABEL_MAP,
  normalizeLingxiFormId,
} from './portraitManager.js';

/**
 * Escapes HTML special characters safely for innerHTML interpolation.
 */
export function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * 4-theme texture harmonization filters for the 46 WebP assets in
 * `nypL1UiAssets.js` & `nypL2UiAssets.js`.
 */
export const NYP_THEME_TEX_FILTERS = Object.freeze({
  'pine-gold': 'none',
  'obsidian-gold': 'hue-rotate(38deg) saturate(0.36) brightness(0.92)',
  'jade-celestial': 'hue-rotate(16deg) saturate(0.95) brightness(1.04)',
  'crimson-lotus': 'hue-rotate(152deg) saturate(0.76) brightness(0.94)',
});

export function resolveThemeTexFilter(themeKeyOrPalette) {
  if (typeof themeKeyOrPalette === 'string') {
    return NYP_THEME_TEX_FILTERS[themeKeyOrPalette] || NYP_THEME_TEX_FILTERS['pine-gold'];
  }
  if (themeKeyOrPalette && typeof themeKeyOrPalette === 'object') {
    const bg = String(themeKeyOrPalette.bgStart || '').toLowerCase();
    if (bg === '#13141d') return NYP_THEME_TEX_FILTERS['obsidian-gold'];
    if (bg === '#10181d') return NYP_THEME_TEX_FILTERS['jade-celestial'];
    if (bg === '#1a121c') return NYP_THEME_TEX_FILTERS['crimson-lotus'];
    const label = String(themeKeyOrPalette.label || '');
    if (label.includes('玄墨')) return NYP_THEME_TEX_FILTERS['obsidian-gold'];
    if (label.includes('瑶池')) return NYP_THEME_TEX_FILTERS['jade-celestial'];
    if (label.includes('合欢')) return NYP_THEME_TEX_FILTERS['crimson-lotus'];
  }
  return NYP_THEME_TEX_FILTERS['pine-gold'];
}

/**
 * Monochrome currentColor SVG icon paths (`16x16` viewBox).
 */
export const NYP_SVG_ICONS = Object.freeze({
  sparkles:
    '<path d="M8 1.5L9.8 6.2L14.5 8L9.8 9.8L8 14.5L6.2 9.8L1.5 8L6.2 6.2L8 1.5Z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/>',
  orbit:
    '<circle cx="8" cy="8" r="5.5" stroke="currentColor" stroke-width="1.3"/><circle cx="8" cy="8" r="2" fill="currentColor"/>',
  whisper:
    '<rect x="2" y="3" width="12" height="8.5" rx="2" stroke="currentColor" stroke-width="1.25"/><path d="M5 11.5L3.5 14L7.4 11.5" stroke="currentColor" stroke-width="1.25" stroke-linejoin="round"/>',
  settings:
    '<circle cx="8" cy="8" r="2.3" stroke="currentColor" stroke-width="1.3"/><path d="M8 1.8V3.4M8 12.6V14.2M1.8 8H3.4M12.6 8H14.2M3.6 3.6L4.8 4.8M11.2 11.2L12.4 12.4M12.4 3.6L11.2 4.8M4.8 11.2L3.6 12.4" stroke="currentColor" stroke-width="1.25" stroke-linecap="round"/>',
  workshop:
    '<path d="M3 3.2H13M3 8H13M3 12.8H9.5" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/><circle cx="11.8" cy="12.8" r="1.5" fill="currentColor"/>',
  close:
    '<path d="M4 4L12 12M12 4L4 12" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>',
  chevronDown:
    '<path d="M3.5 6L8 10.5L12.5 6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>',
  chevronUp:
    '<path d="M3.5 10L8 5.5L12.5 10" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>',
  lock:
    '<rect x="3.5" y="7.2" width="9" height="6.3" rx="1.4" stroke="currentColor" stroke-width="1.25"/><path d="M5.5 7.2V5.3C5.5 3.9 6.6 2.8 8 2.8C9.4 2.8 10.5 3.9 10.5 5.3V7.2" stroke="currentColor" stroke-width="1.25"/>',
  check:
    '<path d="M3.2 8.4L6.6 11.8L12.8 4.6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>',
  heart:
    '<path d="M8 13.5C8 13.5 2.5 9.8 2.5 6.1C2.5 4.2 3.9 2.8 5.6 2.8C6.7 2.8 7.5 3.4 8 4.2C8.5 3.4 9.3 2.8 10.4 2.8C12.1 2.8 13.5 4.2 13.5 6.1C13.5 9.8 8 13.5 8 13.5Z" stroke="currentColor" stroke-width="1.25" stroke-linejoin="round"/>',
  flame:
    '<path d="M8 2C10.8 4.6 12.5 7 12.5 9.6C12.5 12.1 10.5 14 8 14C5.5 14 3.5 12.1 3.5 9.6C3.5 7 5.2 4.6 8 2Z" stroke="currentColor" stroke-width="1.25" stroke-linejoin="round"/>',
  refresh:
    '<path d="M12.8 8A4.8 4.8 0 1 1 11.4 4.6M12.8 2.8V5.4H10.2" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>',
  send:
    '<path d="M2.2 7.8L13.5 2.8L10.3 13.4L7.7 9.1L2.2 7.8Z" stroke="currentColor" stroke-width="1.25" stroke-linejoin="round"/>',
  queue:
    '<path d="M3 4.2H13M3 8H10.5M3 11.8H8.5M11 10.2L13.4 11.8L11 13.4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>',
});

export function renderNypSvgIcon(name, { size = 14, className = '' } = {}) {
  const inner = NYP_SVG_ICONS[name] || NYP_SVG_ICONS.sparkles;
  const px = Math.max(12, Math.min(28, Number(size) || 14));
  const cls = ['nyp-ico-svg', className].filter(Boolean).join(' ');
  return `<svg class="${escapeHtml(cls)}" width="${px}" height="${px}" viewBox="0 0 16 16" fill="none" aria-hidden="true">${inner}</svg>`;
}

/**
 * Generates an inline SVG silhouette data URI fallback so portraits never break offline.
 */
export function makeLingxiFallbackSvgDataUri(formId = 'qingling') {
  const norm = normalizeLingxiFormId(formId) || 'qingling';
  const meta =
    norm === 'feiyan'
      ? { title: '绯烟', accent: '#f28da8', bg: '#261320' }
      : norm === 'taichu'
        ? { title: '太初', accent: '#e6cb94', bg: '#1d192b' }
        : { title: '清灵', accent: '#7fd1c7', bg: '#102624' };
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0%" stop-color="${meta.bg}"/><stop offset="100%" stop-color="#07100e"/>` +
    `</linearGradient></defs>` +
    `<rect width="200" height="200" fill="url(#g)"/>` +
    `<circle cx="100" cy="100" r="76" fill="none" stroke="${meta.accent}" stroke-opacity="0.38" stroke-width="2"/>` +
    `<circle cx="100" cy="100" r="56" fill="${meta.accent}" fill-opacity="0.14"/>` +
    `<text x="100" y="112" text-anchor="middle" fill="${meta.accent}" font-size="38" font-family="serif">${meta.title}</text>` +
    `</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

/**
 * Resolves ordered portrait candidate URLs for Lingxi (`qingling | feiyan | taichu`)
 * with user-configured custom URL first, CDN mirrors next, and offline SVG last.
 */
export function resolveLingxiPortraitCandidates(formId = 'qingling', settings = null) {
  const norm = normalizeLingxiFormId(formId) || 'qingling';
  const customMap = settings?.lingxiPortraits || settings?.customLingxiPortraits || {};
  const customUrl = String(customMap?.[norm] || '').trim();
  const mirrors =
    norm === 'feiyan'
      ? DEFAULT_LINGXI_FEIYAN_PORTRAIT_MIRRORS
      : norm === 'taichu'
        ? DEFAULT_LINGXI_TAICHU_PORTRAIT_MIRRORS
        : DEFAULT_LINGXI_QINGLING_PORTRAIT_MIRRORS;
  const fallback = makeLingxiFallbackSvgDataUri(norm);
  const out = [];
  if (customUrl) out.push(customUrl);
  for (const url of mirrors) {
    if (url && !out.includes(url)) out.push(url);
  }
  out.push(fallback);
  return out;
}

/**
 * Wires an `<img>` element to advance through fallback candidates on decode/load error.
 */
export function bindImgFallbackChain(imgEl, candidates = []) {
  if (!imgEl || !Array.isArray(candidates) || candidates.length === 0) return;
  let idx = 0;
  const advance = () => {
    idx += 1;
    if (idx < candidates.length) {
      imgEl.src = candidates[idx];
    } else {
      imgEl.onerror = null;
    }
  };
  imgEl.onerror = advance;
  imgEl.src = candidates[0];
}

/**
 * Accessible custom jade dropdown (100% replacing native select controls inside Shadow DOM).
 */
export function createNypCustomSelect(doc, opts = {}) {
  const documentRef = doc || (typeof document !== 'undefined' ? document : null);
  if (!documentRef) {
    throw new Error('createNypCustomSelect requires a valid Document');
  }
  const normalizeOptions = (raw) =>
    (Array.isArray(raw) ? raw : []).map((item) => {
      if (item && typeof item === 'object') {
        return {
          value: String(item.value ?? ''),
          label: String(item.label ?? item.value ?? ''),
          sub: item.sub ? String(item.sub) : '',
          badge: item.badge ? String(item.badge) : '',
        };
      }
      const s = String(item ?? '');
      return { value: s, label: s, sub: '', badge: '' };
    });

  let options = normalizeOptions(opts.options);
  let currentValue =
    opts.value !== undefined && opts.value !== null
      ? String(opts.value)
      : options[0]?.value ?? '';
  let isOpen = false;
  let isDisabled = Boolean(opts.disabled);
  const ariaLabel = String(opts.ariaLabel || '下拉选择');
  const placeholder = String(opts.placeholder || '请选择');
  const onChange = typeof opts.onChange === 'function' ? opts.onChange : null;

  const localCtrl = new AbortController();
  const { signal } = localCtrl;
  if (opts.signal) {
    if (opts.signal.aborted) localCtrl.abort();
    else opts.signal.addEventListener('abort', () => localCtrl.abort(), { once: true });
  }

  const wrap = documentRef.createElement('div');
  wrap.className = ['nyp-select-wrap', opts.className || ''].filter(Boolean).join(' ');
  wrap.dataset.nypCustomSelect = '1';

  const triggerBtn = documentRef.createElement('button');
  triggerBtn.type = 'button';
  triggerBtn.className = 'nyp-select-btn';
  triggerBtn.setAttribute('aria-haspopup', 'listbox');
  triggerBtn.setAttribute('aria-expanded', 'false');
  triggerBtn.setAttribute('aria-label', ariaLabel);

  const listEl = documentRef.createElement('div');
  listEl.className = 'nyp-select-list';
  listEl.setAttribute('role', 'listbox');
  listEl.setAttribute('aria-label', ariaLabel);

  wrap.append(triggerBtn, listEl);

  const render = () => {
    const active = options.find((o) => o.value === currentValue) || null;
    triggerBtn.disabled = isDisabled;
    triggerBtn.classList.toggle('is-open', isOpen);
    triggerBtn.setAttribute('aria-expanded', String(isOpen));
    triggerBtn.innerHTML =
      `<span class="nyp-select-btn-lbl">${escapeHtml(active ? active.label : placeholder)}</span>` +
      `<span class="nyp-select-btn-caret" aria-hidden="true">${renderNypSvgIcon(isOpen ? 'chevronUp' : 'chevronDown', { size: 13 })}</span>`;

    listEl.classList.toggle('is-open', isOpen);
    listEl.innerHTML = options
      .map((opt) => {
        const selected = opt.value === currentValue;
        return `<button type="button" class="nyp-select-opt${selected ? ' is-selected' : ''}" role="option" aria-selected="${selected ? 'true' : 'false'}" data-select-val="${escapeHtml(opt.value)}">` +
          `<span class="nyp-select-opt-main">` +
          `<span class="nyp-select-opt-lbl">${escapeHtml(opt.label)}</span>` +
          (opt.sub ? `<span class="nyp-select-opt-sub">${escapeHtml(opt.sub)}</span>` : '') +
          `</span>` +
          (opt.badge ? `<span class="nyp-select-opt-badge">${escapeHtml(opt.badge)}</span>` : '') +
          `</button>`;
      })
      .join('');
  };

  const setOpen = (nextOpen, restoreFocus = false) => {
    if (isDisabled && nextOpen) return;
    isOpen = Boolean(nextOpen);
    render();
    if (!isOpen && restoreFocus) {
      triggerBtn.focus?.();
    }
  };

  const selectValue = (nextVal, { silent = false } = {}) => {
    const strVal = String(nextVal ?? '');
    const changed = strVal !== currentValue;
    currentValue = strVal;
    wrap.dataset.value = currentValue;
    isOpen = false;
    render();
    if (changed && !silent && onChange) {
      onChange(currentValue);
    }
  };

  triggerBtn.addEventListener(
    'click',
    (ev) => {
      ev.stopPropagation();
      setOpen(!isOpen);
    },
    { signal }
  );

  listEl.addEventListener(
    'click',
    (ev) => {
      const optBtn = ev.target?.closest?.('[data-select-val]');
      if (!optBtn) return;
      ev.stopPropagation();
      selectValue(optBtn.getAttribute('data-select-val') ?? '');
      triggerBtn.focus?.();
    },
    { signal }
  );

  wrap.addEventListener(
    'keydown',
    (ev) => {
      if (ev.isComposing || ev.keyCode === 229) return;
      if (ev.key === 'Escape') {
        if (isOpen) {
          ev.preventDefault();
          ev.stopPropagation();
          setOpen(false, true);
        }
        return;
      }
      ev.stopPropagation();
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
        ev.preventDefault();
        if (!options.length) return;
        const idx = Math.max(
          0,
          options.findIndex((o) => o.value === currentValue)
        );
        const delta = ev.key === 'ArrowDown' ? 1 : -1;
        const nextIdx = (idx + delta + options.length) % options.length;
        if (!isOpen) {
          setOpen(true);
        } else {
          selectValue(options[nextIdx].value);
        }
      }
    },
    { signal }
  );

  const onOutsidePointer = (ev) => {
    if (!isOpen) return;
    const path = typeof ev.composedPath === 'function' ? ev.composedPath() : null;
    if (path ? path.includes(wrap) : wrap.contains(ev.target)) return;
    setOpen(false, false);
  };
  const rootTarget = opts.eventRoot || documentRef;
  rootTarget.addEventListener('pointerdown', onOutsidePointer, { capture: true, signal });

  wrap.dataset.value = currentValue;
  render();

  return {
    el: wrap,
    getValue: () => currentValue,
    setValue: (val, setOpts = {}) => selectValue(val, setOpts),
    setOptions: (nextOpts, nextVal) => {
      options = normalizeOptions(nextOpts);
      if (nextVal !== undefined) currentValue = String(nextVal);
      else if (!options.some((o) => o.value === currentValue)) {
        currentValue = options[0]?.value ?? '';
      }
      wrap.dataset.value = currentValue;
      render();
    },
    setDisabled: (flag) => {
      isDisabled = Boolean(flag);
      if (isDisabled) isOpen = false;
      render();
    },
    destroy: () => localCtrl.abort(),
  };
}

/**
 * Builds Stage 3 refined Shadow DOM CSS:
 *  - 4-theme texture harmonization (`--nyp-tex-filter`)
 *  - Mobile compact 2-row topbar with equal-height 9-slice `0 46 0 46 fill` buttons (down to 239px)
 *  - Non-squashing `bottomCloudBar` (`auto 18px repeat-x`)
 *  - L1 Gu Huaci nameplate Lingxi whisper trigger & 9-slice jade floating whisper drawer
 *  - Upgraded `✦ 天命造化台` + Lingxi司命 companion strip + custom dropdown styles
 *  - Strictly zero bare media queries, all font sizes `>= 12px`, mobile `backdrop-filter: none !important`.
 */
export function buildNypRefinedCss(themeKey = 'pine-gold', _opts = {}) {
  const texFilter = resolveThemeTexFilter(themeKey);
  return `
  /* === Stage 3 Refined Kit & Responsive Harmonization === */
  :host {
    --nyp-tex-filter: ${texFilter};
  }

  .nyp-ico-svg {
    display: inline-block;
    flex-shrink: 0;
    vertical-align: -2px;
  }

  /* 4-theme WebP texture harmonization on decorative layers (never blurs foreground text) */
  .nyp-hud-bar.is-desktop-bar::before,
  .nyp-hud-bar.is-desktop-bar .nyp-hud-title-brand,
  .nyp-hud-bar.is-mobile-bar .nyp-hud-title-brand,
  .nyp-stage-bottom-cloud,
  .nyp-wrap.is-mobile-mode .nyp-user-l1::after,
  .nyp-astrolabe-cabin::before,
  .nyp-fate-bagua-dial::before,
  .nyp-whisper-drawer::before {
    filter: var(--nyp-tex-filter);
  }

  /* Mobile Redline: strictly zero backdrop-filter across all mobile layers */
  .nyp-hud-shell.is-mobile-shell,
  .nyp-hud-shell.is-mobile-shell *,
  .nyp-hud-scroll.is-mobile-mode,
  .nyp-hud-scroll.is-mobile-mode *,
  .nyp-wrap.is-mobile-mode,
  .nyp-wrap.is-mobile-mode *,
  .nyp-widget-submodal-mask.is-mobile-mode,
  .nyp-widget-submodal-mask.is-mobile-mode * {
    backdrop-filter: none !important;
    -webkit-backdrop-filter: none !important;
  }

  /* Desktop topbar equal-height 9-slice buttons & >=12px floor (always show resting ornate texture & bright active contrast) */
  .nyp-hud-bar.is-desktop-bar .nyp-hud-btn,
  .nyp-hud-bar.is-desktop-bar .nyp-output-mode-btn,
  .nyp-hud-bar.is-desktop-bar .nyp-api-hub-btn,
  .nyp-hud-bar.is-desktop-bar .nyp-hud-btn[data-hud-act="minimize"] {
    position: relative;
    z-index: 0;
    isolation: isolate;
    width: auto !important;
    min-width: 0 !important;
    max-width: none !important;
    height: 28px !important;
    min-height: 28px !important;
    max-height: 28px !important;
    padding: 0 13px !important;
    font-size: 12px !important;
    line-height: 1 !important;
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    border: none !important;
    border-image: none !important;
    border-radius: 0 !important;
    background: transparent !important;
    background-image: none !important;
    color: #fff3d8 !important;
    text-shadow: 0 1px 3px rgba(0, 0, 0, 0.92) !important;
    white-space: nowrap;
    flex-shrink: 0;
  }
  .nyp-hud-bar.is-desktop-bar .nyp-hud-btn::before,
  .nyp-hud-bar.is-desktop-bar .nyp-output-mode-btn::before,
  .nyp-hud-bar.is-desktop-bar .nyp-api-hub-btn::before,
  .nyp-hud-bar.is-desktop-bar .nyp-hud-btn[data-hud-act="minimize"]::before {
    display: block !important;
    content: "" !important;
    position: absolute;
    inset: 0;
    z-index: -1;
    border-style: solid;
    border-color: transparent;
    border-width: 0 11px;
    border-image-source: var(--nyp-l1-topbar-dark);
    border-image-slice: 0 46 0 46 fill;
    border-image-repeat: stretch;
    filter: var(--nyp-tex-filter);
    pointer-events: none;
  }
  .nyp-hud-bar.is-desktop-bar .nyp-output-mode-btn::before,
  .nyp-hud-bar.is-desktop-bar .nyp-hud-btn.is-api-active::before,
  .nyp-hud-bar.is-desktop-bar .nyp-api-hub-btn.is-open::before,
  .nyp-hud-bar.is-desktop-bar .nyp-api-hub-btn.is-active::before {
    border-image-source: var(--nyp-l1-topbar-jade) !important;
  }
  .nyp-hud-bar.is-desktop-bar .nyp-hud-floor-tag {
    position: relative;
    z-index: 0;
    isolation: isolate;
    font-size: 12px !important;
    height: 26px;
    min-height: 26px;
    padding: 0 8px;
    border-style: solid;
    border-color: transparent;
    border-width: 0 10px;
    border-image-source: var(--nyp-l1-topbar-jade);
    border-image-slice: 0 46 0 46 fill;
    border-image-repeat: stretch;
    background: transparent !important;
    opacity: 0.94;
    filter: var(--nyp-tex-filter);
    display: inline-flex;
    align-items: center;
  }
  /* High-contrast bright ivory-gold active/open/hover topbar buttons across all 4 themes (NEVER dark text on dark pill) */
  .nyp-hud-bar .nyp-hud-btn:hover:not([disabled]),
  .nyp-hud-bar .nyp-output-mode-btn:hover:not([disabled]),
  .nyp-hud-bar .nyp-api-hub-btn:hover:not([disabled]),
  .nyp-hud-bar .nyp-api-hub-btn.is-open,
  .nyp-hud-bar .nyp-api-hub-btn.is-active,
  .nyp-hud-bar .nyp-api-hub-btn.is-api-active,
  .nyp-hud-bar .nyp-output-mode-btn.is-active,
  .nyp-hud-bar .nyp-output-mode-btn.is-api-active,
  .nyp-hud-bar .nyp-hud-btn.is-open,
  .nyp-hud-bar .nyp-hud-btn.is-active,
  .nyp-hud-bar .nyp-hud-btn.is-api-active {
    color: #fff7e2 !important;
    text-shadow: 0 1px 3px rgba(0, 0, 0, 0.95) !important;
    filter: brightness(1.1) drop-shadow(0 0 5px rgba(230, 203, 148, 0.48));
  }

  /* Mobile compact 2-row topbar (zero vertical stretching of 1600x100 desktop titleBarBg) */
  .nyp-hud-bar.is-mobile-bar {
    background: linear-gradient(180deg, var(--nyp-bg2) 0%, var(--nyp-bg1) 100%) !important;
    background-image: linear-gradient(180deg, var(--nyp-bg2) 0%, var(--nyp-bg1) 100%) !important;
    box-shadow: inset 0 1px 0 rgba(230, 203, 148, 0.22), 0 2px 8px rgba(0, 0, 0, 0.35);
    padding: 5px 8px 5px;
    gap: 3px;
    min-height: 54px;
    box-sizing: border-box;
  }
  .nyp-hud-bar.is-mobile-bar::before {
    display: none !important;
  }
  .nyp-hud-bar.is-mobile-bar .nyp-hud-row1 {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 4px;
    min-width: 0;
    width: 100%;
  }
  .nyp-hud-bar.is-mobile-bar .nyp-hud-title {
    min-width: 0;
    flex: 0 1 auto;
    display: flex;
    align-items: center;
  }
  .nyp-hud-bar.is-mobile-bar .nyp-hud-title-brand {
    width: 66px;
    min-width: 54px;
    height: 24px;
    flex-shrink: 1;
  }
  .nyp-hud-bar.is-mobile-bar .nyp-hud-ops {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex-wrap: nowrap;
    flex-shrink: 0;
    min-width: 0;
  }
  .nyp-hud-bar.is-mobile-bar .nyp-hud-btn {
    position: relative;
    z-index: 0;
    isolation: isolate;
    height: 27px;
    min-height: 27px;
    padding: 0 8px;
    font-size: 12px !important;
    line-height: 1;
    border: none !important;
    background: transparent !important;
    color: #fff3d8 !important;
    text-shadow: 0 1px 2px rgba(0, 0, 0, 0.92) !important;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 3px;
    white-space: nowrap;
    flex-shrink: 0;
    box-sizing: border-box;
  }
  .nyp-hud-bar.is-mobile-bar .nyp-hud-btn::before {
    display: block !important;
    content: "" !important;
    position: absolute;
    inset: 0;
    z-index: -1;
    border-style: solid;
    border-color: transparent;
    border-width: 0 9px;
    border-image-source: var(--nyp-l1-topbar-dark);
    border-image-slice: 0 46 0 46 fill;
    border-image-repeat: stretch;
    filter: var(--nyp-tex-filter);
    pointer-events: none;
  }
  .nyp-hud-bar.is-mobile-bar .nyp-hud-btn.nyp-output-mode-btn::before,
  .nyp-hud-bar.is-mobile-bar .nyp-hud-btn.is-api-active::before,
  .nyp-hud-bar.is-mobile-bar .nyp-api-hub-btn.is-open::before,
  .nyp-hud-bar.is-mobile-bar .nyp-api-hub-btn.is-active::before {
    border-image-source: var(--nyp-l1-topbar-jade) !important;
  }
  .nyp-hud-bar.is-mobile-bar .nyp-hud-row2 {
    font-size: 12px;
    line-height: 1.3;
    min-width: 0;
    width: 100%;
  }
  .nyp-hud-bar.is-mobile-bar .nyp-hud-floor-tag {
    position: relative;
    z-index: 0;
    isolation: isolate;
    font-size: 12px !important;
    padding: 1px 7px;
    border-style: solid;
    border-color: transparent;
    border-width: 0 8px;
    border-image-source: var(--nyp-l1-topbar-jade);
    border-image-slice: 0 46 0 46 fill;
    border-image-repeat: stretch;
    background: transparent !important;
  }

  /* <=340px ultra-narrow mobile (239px / 255px / 293px / 320px): zero overflow, >=12px */
  .nyp-hud-bar.is-mobile-bar.is-ultra-narrow {
    padding: 5px 5px 4px;
    gap: 3px;
  }
  .nyp-hud-bar.is-mobile-bar.is-ultra-narrow .nyp-hud-row1 {
    flex-wrap: wrap;
    row-gap: 3px;
  }
  .nyp-hud-bar.is-mobile-bar.is-ultra-narrow .nyp-hud-title-brand {
    width: 52px;
    min-width: 46px;
    height: 22px;
  }
  .nyp-hud-bar.is-mobile-bar.is-ultra-narrow .nyp-hud-ops {
    gap: 2px;
    flex-wrap: wrap;
  }
  .nyp-hud-bar.is-mobile-bar.is-ultra-narrow .nyp-hud-btn {
    height: 27px;
    min-height: 27px;
    padding: 0 5px;
    font-size: 12px !important;
    letter-spacing: -0.02em;
  }
  .nyp-hud-bar.is-mobile-bar.is-ultra-narrow .nyp-hud-btn::before {
    border-width: 0 6px;
  }
  .nyp-hud-bar.is-mobile-bar.is-ultra-narrow .nyp-mob-only-ico {
    display: none;
  }
  .nyp-wrap.is-mobile-mode.is-ultra-narrow .nyp-user-l1-summary {
    padding-inline: 5px;
  }
  .nyp-wrap.is-mobile-mode .nyp-user-l1-summary::before {
    max-width: calc(100% - 14px);
  }
  .nyp-wrap.is-mobile-mode .nyp-layer-l2:not(.is-active):not(.is-animating):not(.is-entering):not(.is-leaving) {
    content-visibility: hidden;
  }
  .nyp-wrap.is-mobile-mode .nyp-astrolabe-svg-wrap {
    overflow: hidden;
  }
  .nyp-wrap.is-mobile-mode .nyp-astrolabe-svg-wrap::before {
    width: min(186px, 100%);
    height: min(186px, 100%);
  }
  @container nyp-orbit (max-width: 155px) {
    .nyp-star-orbit .nyp-orbit-main-row,
    .nyp-star-orbit.has-art-bleed .nyp-orbit-main-row:has(.nyp-orbit-quote.is-expanded) {
      grid-template-columns: minmax(0, 1fr);
    }
    .nyp-star-orbit .nyp-orbit-dial {
      grid-column: 1;
      grid-row: 1;
      justify-self: center;
    }
    .nyp-star-orbit .nyp-orbit-top-row {
      grid-column: 1;
      grid-row: 2;
    }
    .nyp-star-orbit .nyp-orbit-lust-track {
      grid-column: 1;
      grid-row: 3;
    }
    .nyp-star-orbit .nyp-orbit-quote {
      grid-column: 1;
      grid-row: 4;
    }
    .nyp-star-orbit .nyp-orbit-tiers {
      grid-column: 1;
      grid-row: 5;
    }
    .nyp-star-orbit .nyp-orbit-quote.is-expanded {
      grid-column: 1;
      grid-row: 6;
    }
  }
  @container nyp-summary (max-width: 115px) {
    .nyp-wrap.is-mobile-mode .nyp-dc-chunk,
    .nyp-wrap.is-mobile-mode .nyp-metric-item {
      white-space: normal;
      overflow-wrap: anywhere;
    }
    .nyp-wrap.is-mobile-mode .nyp-dc-chunk + .nyp-dc-chunk::before {
      display: none;
    }
  }

  /* Bottom cloud bar: fixed aspect ratio auto 18px repeat-x (never squashes horizontally) */
  .nyp-wrap.is-mobile-mode .nyp-stage-bottom-cloud,
  .nyp-wrap.is-mobile-mode .nyp-user-l1::after {
    height: 18px !important;
    background-image: var(--nyp-l1-bottom-cloud) !important;
    background-size: auto 18px !important;
    background-repeat: repeat-x !important;
    background-position: center bottom !important;
  }

  /* L1 Gu Huaci nameplate interactive Lingxi whisper trigger (visible on BOTH desktop & mobile) */
  .nyp-wrap.is-mobile-mode .nyp-user-sum-quote.is-spirit-line {
    display: flex !important;
    flex-wrap: wrap;
    padding: 4px 6px;
    gap: 3px 5px;
  }
  .nyp-user-sum-quote.is-spirit-line {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 6px;
    padding: 5px 8px;
    margin: 5px 0;
    border-radius: 8px;
    background: linear-gradient(90deg, rgba(18, 44, 39, 0.92) 0%, rgba(10, 22, 20, 0.88) 100%);
    border: 1px solid rgba(127, 209, 199, 0.46);
    color: var(--nyp-ink, #eef2ec);
    font-size: 12px;
    line-height: 1.38;
    cursor: pointer;
    min-width: 0;
    max-width: 100%;
    box-sizing: border-box;
    transition: border-color 0.16s ease, background 0.16s ease;
  }
  .nyp-user-sum-quote.is-spirit-line:hover,
  .nyp-user-sum-quote.is-spirit-line:focus-visible {
    border-color: var(--nyp-gold, #e6cb94);
    outline: none;
  }
  .nyp-user-sum-quote.is-spirit-line .nyp-user-quote-speaker {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 1px 6px;
    border-radius: 999px;
    background: rgba(127, 209, 199, 0.18);
    border: 1px solid rgba(127, 209, 199, 0.44);
    color: var(--nyp-jade, #7fd1c7);
    font-size: 12px;
    font-weight: 700;
    flex-shrink: 0;
  }
  .nyp-user-sum-quote.is-spirit-line .nyp-user-quote-text {
    flex: 1 1 0%;
    min-width: 0;
    max-width: 100%;
    white-space: normal !important;
    overflow-wrap: anywhere;
    word-break: break-word;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    overflow: hidden;
    font-size: 12px;
    color: var(--nyp-ink, #eef2ec);
  }
  .nyp-wrap.is-mobile-mode .nyp-user-sum-quote.is-spirit-line .nyp-user-quote-text {
    flex: 1 1 100%;
  }
  .nyp-whisper-trigger-tag {
    flex-shrink: 0;
    font-size: 12px;
    color: var(--nyp-gold, #e6cb94);
    font-weight: 600;
    white-space: nowrap;
  }
  .nyp-wrap.is-mobile-mode .nyp-whisper-trigger-tag {
    display: none;
  }

  /* L1 9-slice jade 「灵汐识海传音小抽屉」 */
  .nyp-whisper-backdrop {
    position: absolute;
    inset: 0;
    z-index: 62;
    background: rgba(4, 10, 9, 0.48);
    display: none;
  }
  .nyp-whisper-backdrop.is-open {
    display: block;
  }
  .nyp-whisper-drawer {
    position: absolute;
    right: 14px;
    bottom: 14px;
    width: min(410px, calc(100% - 28px));
    max-width: calc(100% - 12px);
    max-height: calc(100% - 24px);
    z-index: 64;
    display: none;
    flex-direction: column;
    gap: 8px;
    padding: 12px 13px;
    border-radius: 12px;
    background: linear-gradient(170deg, var(--nyp-bg2, #192c28) 0%, var(--nyp-bg1, #12211e) 100%);
    border: 1px solid var(--nyp-border, rgba(198, 174, 126, 0.42));
    box-shadow: 0 14px 36px rgba(0, 0, 0, 0.72);
    color: var(--nyp-ink, #eef2ec);
    font-size: 12px;
    box-sizing: border-box;
    min-width: 0;
    overflow: hidden;
  }
  .nyp-whisper-drawer::before {
    content: "";
    position: absolute;
    inset: 0;
    z-index: 0;
    pointer-events: none;
    border-radius: inherit;
    border-style: solid;
    border-color: transparent;
    border-width: 18px 22px;
    border-image-source: var(--nyp-img-astro-9slice);
    border-image-slice: 46.97% 47.67%;
    border-image-repeat: stretch;
    opacity: 0.72;
  }
  .nyp-whisper-drawer > * {
    position: relative;
    z-index: 1;
    min-width: 0;
  }
  .nyp-whisper-drawer.is-open {
    display: flex;
  }
  .nyp-hud-scroll.is-mobile-mode .nyp-whisper-drawer {
    left: 6px;
    right: 6px;
    bottom: 8px;
    width: calc(100% - 12px);
    padding: 10px;
  }
  .nyp-whisper-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    flex-wrap: wrap;
  }
  .nyp-whisper-title {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 13px;
    font-weight: 700;
    color: var(--nyp-gold, #e6cb94);
    min-width: 0;
  }
  .nyp-whisper-head-ops {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    flex-wrap: wrap;
  }
  .nyp-whisper-mini-btn {
    min-height: 26px;
    padding: 2px 8px;
    border-radius: 6px;
    border: 1px solid var(--nyp-border, rgba(198, 174, 126, 0.38));
    background: rgba(9, 19, 17, 0.88);
    color: var(--nyp-gold, #e6cb94);
    font-size: 12px;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    white-space: nowrap;
  }
  .nyp-whisper-mini-btn:hover {
    border-color: var(--nyp-gold, #e6cb94);
    color: #fff6de;
  }
  .nyp-whisper-msgs {
    flex: 1 1 auto;
    min-height: 64px;
    max-height: 170px;
    overflow-y: auto;
    overflow-x: hidden;
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 4px 2px;
  }
  .nyp-whisper-msg {
    padding: 7px 9px;
    border-radius: 8px;
    font-size: 12px;
    line-height: 1.48;
    word-break: break-word;
    overflow-wrap: anywhere;
  }
  .nyp-whisper-msg.is-lx {
    background: rgba(13, 31, 27, 0.92);
    border-left: 3px solid var(--nyp-jade, #7fd1c7);
    color: var(--nyp-ink, #eef2ec);
  }
  .nyp-whisper-msg.is-user {
    background: rgba(36, 29, 19, 0.9);
    border-right: 3px solid var(--nyp-gold, #e6cb94);
    color: #faf0d8;
    align-self: flex-end;
    max-width: 92%;
  }
  .nyp-whisper-empty {
    padding: 10px 8px;
    text-align: center;
    color: var(--nyp-ink-2, #b7c8c4);
    font-size: 12px;
  }
  .nyp-whisper-queued-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    flex-wrap: wrap;
    padding: 6px 8px;
    border-radius: 7px;
    background: rgba(127, 209, 199, 0.12);
    border: 1px solid rgba(127, 209, 199, 0.36);
    font-size: 12px;
    color: var(--nyp-jade, #7fd1c7);
  }
  .nyp-whisper-queued-txt {
    flex: 1 1 120px;
    min-width: 0;
    word-break: break-word;
    overflow-wrap: anywhere;
  }
  .nyp-whisper-retry-bar {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 7px 8px;
    border-radius: 7px;
    background: rgba(64, 38, 22, 0.42);
    border: 1px solid rgba(230, 203, 148, 0.48);
    font-size: 12px;
    color: #faeed2;
    min-width: 0;
  }
  .nyp-whisper-retry-txt {
    min-width: 0;
    line-height: 1.44;
    word-break: break-word;
    overflow-wrap: anywhere;
  }
  .nyp-whisper-retry-btn {
    white-space: normal;
    text-align: center;
    justify-content: center;
    max-width: 100%;
    line-height: 1.35;
  }
  .nyp-whisper-form {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }
  .nyp-whisper-inp {
    width: 100%;
    min-width: 0;
    min-height: 34px;
    padding: 6px 9px;
    border-radius: 8px;
    border: 1px solid var(--nyp-border, rgba(198, 174, 126, 0.38));
    background: rgba(7, 15, 14, 0.92);
    color: var(--nyp-ink, #eef2ec);
    font-size: 12px;
    line-height: 1.4;
    box-sizing: border-box;
  }
  .nyp-whisper-inp:focus {
    outline: none;
    border-color: var(--nyp-gold, #e6cb94);
  }
  .nyp-whisper-actions {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }
  .nyp-whisper-act-btn {
    flex: 1 1 92px;
    min-width: 0;
    min-height: 30px;
    padding: 4px 10px;
    border-radius: 7px;
    border: 1px solid rgba(127, 209, 199, 0.44);
    background: rgba(15, 36, 32, 0.92);
    color: #e6faf5;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    white-space: nowrap;
  }
  .nyp-whisper-act-btn.is-primary {
    border-color: rgba(230, 203, 148, 0.62);
    background: linear-gradient(135deg, rgba(64, 48, 24, 0.94) 0%, rgba(30, 24, 15, 0.96) 100%);
    color: #fff3d2;
  }
  .nyp-whisper-act-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .nyp-whisper-status {
    font-size: 12px;
    line-height: 1.4;
    color: var(--nyp-ink-2, #b7c8c4);
    word-break: break-word;
  }
  .nyp-whisper-status.is-error {
    color: #ffb8b0;
  }
  .nyp-whisper-status.is-ok {
    color: var(--nyp-jade, #7fd1c7);
  }

  /* Custom Jade Dropdown (Zero native select elements) */
  .nyp-select-wrap {
    position: relative;
    min-width: 0;
    width: 100%;
    box-sizing: border-box;
  }
  .nyp-select-btn {
    width: 100%;
    min-width: 0;
    min-height: 34px;
    padding: 6px 10px;
    border-radius: 8px;
    background: rgba(9, 20, 18, 0.92);
    border: 1px solid var(--nyp-border, rgba(198, 174, 126, 0.38));
    color: var(--nyp-ink, #eef2ec);
    font-size: 12px;
    font-weight: 600;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    cursor: pointer;
    text-align: left;
    box-sizing: border-box;
  }
  .nyp-select-btn-lbl {
    min-width: 0;
    flex: 1 1 auto;
    white-space: normal;
    overflow-wrap: anywhere;
    word-break: break-word;
    line-height: 1.3;
  }
  .nyp-select-btn-caret {
    flex-shrink: 0;
    color: var(--nyp-gold, #e6cb94);
    display: inline-flex;
    align-items: center;
  }
  .nyp-select-btn.is-open {
    border-color: var(--nyp-gold, #e6cb94);
  }
  .nyp-select-list {
    display: none;
    margin-top: 4px;
    max-height: 200px;
    overflow-y: auto;
    border-radius: 9px;
    background: linear-gradient(180deg, var(--nyp-bg1, #12211e) 0%, #091311 100%);
    border: 1px solid var(--nyp-gold, #e6cb94);
    box-shadow: 0 10px 26px rgba(0, 0, 0, 0.72);
    padding: 4px;
    flex-direction: column;
    gap: 3px;
    box-sizing: border-box;
  }
  .nyp-select-list.is-open {
    display: flex;
  }
  .nyp-select-opt {
    width: 100%;
    padding: 7px 9px;
    border-radius: 6px;
    border: 1px solid transparent;
    background: transparent;
    color: var(--nyp-ink, #eef2ec);
    text-align: left;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    font-size: 12px;
    min-width: 0;
    box-sizing: border-box;
  }
  .nyp-select-opt:hover {
    background: rgba(255, 255, 255, 0.06);
  }
  .nyp-select-opt.is-selected {
    background: rgba(127, 209, 199, 0.16);
    border-color: rgba(127, 209, 199, 0.48);
    color: #b4faec;
  }
  .nyp-select-opt-main {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    flex: 1 1 auto;
  }
  .nyp-select-opt-lbl {
    font-size: 12px;
    word-break: break-word;
  }
  .nyp-select-opt-sub {
    font-size: 12px;
    color: var(--nyp-ink-2, #b7c8c4);
    word-break: break-word;
  }
  .nyp-select-opt-badge {
    font-size: 12px;
    color: var(--nyp-gold, #e6cb94);
    flex-shrink: 0;
  }

  /* Upgraded ✦ 天命造化台 + 「灵汐 · 造化司命相伴」 Companion Strip + >=12px & 239px Safe */
  .nyp-fate-lingxi-strip {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 9px 11px;
    border-radius: 10px;
    background: linear-gradient(90deg, rgba(18, 42, 37, 0.94) 0%, rgba(11, 23, 21, 0.92) 100%);
    border: 1px solid rgba(127, 209, 199, 0.46);
    min-width: 0;
    max-width: 100%;
    box-sizing: border-box;
  }
  .nyp-fate-lingxi-avatar {
    width: 44px;
    height: 44px;
    border-radius: 50%;
    border: 1.5px solid var(--nyp-gold, #e6cb94);
    object-fit: cover;
    object-position: center 15%;
    flex-shrink: 0;
    background: #0d1d1a;
  }
  .nyp-fate-lingxi-body {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .nyp-fate-lingxi-top {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
    font-size: 12.5px;
    min-width: 0;
  }
  .nyp-fate-lingxi-name {
    font-weight: 700;
    color: var(--nyp-gold, #e6cb94);
  }
  .nyp-fate-lingxi-badge {
    padding: 1px 7px;
    border-radius: 999px;
    border: 1px solid rgba(127, 209, 199, 0.42);
    background: rgba(127, 209, 199, 0.14);
    color: var(--nyp-jade, #7fd1c7);
    font-size: 12px;
    white-space: nowrap;
  }
  .nyp-fate-lingxi-comment {
    font-size: 12px;
    line-height: 1.48;
    color: var(--nyp-ink, #eef2ec);
    word-break: break-word;
    overflow-wrap: anywhere;
  }
  .nyp-fate-wallet-strip {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    flex-wrap: wrap;
    padding: 6px 10px;
    border-radius: 8px;
    background: rgba(9, 19, 17, 0.86);
    border: 1px solid rgba(198, 174, 126, 0.24);
    font-size: 12px;
    color: var(--nyp-ink-2, #b7c8c4);
    min-width: 0;
    box-sizing: border-box;
  }

  /* Enforce >=12px floor & 239px zero-overflow across Fate Workbench Modal */
  .nyp-fate-modal-wrap,
  .nyp-fate-modal-wrap * {
    box-sizing: border-box;
  }
  .nyp-fate-modal-wrap {
    min-width: 0;
    max-width: 100%;
    font-size: 12px;
  }
  .nyp-fate-modal-wrap .nyp-fate-stele-lore,
  .nyp-fate-modal-wrap .nyp-fate-stele-m-name,
  .nyp-fate-modal-wrap .nyp-fate-stele-m-rate,
  .nyp-fate-modal-wrap .nyp-fate-stele-m-state,
  .nyp-fate-modal-wrap .nyp-fate-stele-mob-rule,
  .nyp-fate-modal-wrap .nyp-fate-jewel-pill,
  .nyp-fate-modal-wrap .nyp-fate-item-sub,
  .nyp-fate-modal-wrap .nyp-fate-tab,
  .nyp-fate-modal-wrap .nyp-fate-tab-count,
  .nyp-fate-modal-wrap .nyp-fate-stat-row,
  .nyp-fate-modal-wrap .nyp-fate-realm-node,
  .nyp-fate-modal-wrap .nyp-fate-choice-eff,
  .nyp-fate-modal-wrap .nyp-fate-preview-sub,
  .nyp-fate-modal-wrap .nyp-fate-preview-hint,
  .nyp-fate-modal-wrap .nyp-fate-scale-step,
  .nyp-fate-modal-wrap .nyp-fate-core-lock,
  .nyp-fate-modal-wrap .nyp-fate-claim-chip,
  .nyp-fate-modal-wrap .nyp-fate-seg-sub,
  .nyp-fate-modal-wrap .nyp-fate-bagua-lbl,
  .nyp-fate-modal-wrap .nyp-fate-reroll-meta,
  .nyp-fate-modal-wrap .nyp-fate-heavy-toggle,
  .nyp-fate-modal-wrap .nyp-fate-reroll-btn,
  .nyp-fate-modal-wrap .nyp-fate-btn {
    font-size: 12px !important;
  }
  .nyp-widget-submodal-mask.is-mobile-mode .nyp-fate-lingxi-strip {
    align-items: flex-start;
    padding: 8px;
    gap: 8px;
  }
  .nyp-widget-submodal-mask.is-mobile-mode .nyp-fate-lingxi-avatar {
    width: 36px;
    height: 36px;
  }
  .nyp-widget-submodal-mask.is-mobile-mode .nyp-fate-stele-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 4px;
  }
  .nyp-widget-submodal-mask.is-mobile-mode .nyp-fate-stele {
    min-width: 0;
    padding: 6px 4px;
  }
  .nyp-widget-submodal-mask.is-mobile-mode .nyp-fate-tabs {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 4px;
  }
  .nyp-widget-submodal-mask.is-mobile-mode .nyp-fate-tab {
    min-width: 0;
    padding: 5px 3px;
  }
  .nyp-widget-submodal-mask.is-mobile-mode .nyp-fate-draw-btns,
  .nyp-widget-submodal-mask.is-mobile-mode .nyp-fate-mutex-grid,
  .nyp-widget-submodal-mask.is-mobile-mode .nyp-fate-choice-grid,
  .nyp-widget-submodal-mask.is-mobile-mode .nyp-fate-input-row {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }
  .nyp-widget-submodal-mask.is-mobile-mode .nyp-fate-input-row > * {
    width: 100%;
    min-width: 0;
  }
  .nyp-widget-submodal-mask.is-mobile-mode .nyp-fate-core-top {
    flex-direction: column;
    align-items: center;
    gap: 8px;
  }
  .nyp-widget-submodal-mask.is-mobile-mode .nyp-fate-core-meta,
  .nyp-widget-submodal-mask.is-mobile-mode .nyp-fate-card,
  .nyp-widget-submodal-mask.is-mobile-mode .nyp-fate-list {
    width: 100%;
    min-width: 0;
    max-width: 100%;
  }
  .nyp-widget-submodal-mask.is-mobile-mode .nyp-fate-path-track {
    flex-wrap: wrap;
  }
  .nyp-widget-submodal-mask.is-mobile-mode .nyp-fate-fodder-row,
  .nyp-widget-submodal-mask.is-mobile-mode .nyp-fate-item-top {
    flex-wrap: wrap;
    gap: 4px;
  }
  .nyp-widget-submodal-mask.is-mobile-mode .nyp-widget-submodal-card {
    max-width: calc(100% - 8px);
    min-width: 0;
  }
  .nyp-widget-submodal-mask[data-fate-workbench-modal="1"] .nyp-widget-submodal-head,
  .nyp-widget-submodal-mask.is-mobile-mode .nyp-widget-submodal-head {
    flex-wrap: wrap;
    gap: 6px;
    min-width: 0;
  }
  .nyp-widget-submodal-mask[data-fate-workbench-modal="1"] .nyp-widget-submodal-title,
  .nyp-widget-submodal-mask.is-mobile-mode .nyp-widget-submodal-title {
    white-space: normal !important;
    overflow-wrap: anywhere;
    word-break: break-word;
    min-width: 0;
    flex: 1 1 110px;
    line-height: 1.3;
  }
  .nyp-fate-modal-wrap .nyp-fate-stele-mob-rule {
    white-space: normal !important;
    overflow-wrap: anywhere;
    word-break: break-word;
    min-width: 0;
    max-width: 100%;
    line-height: 1.4;
  }
  .nyp-widget-submodal-mask.is-mobile-mode .nyp-fate-stele-mob,
  .nyp-widget-submodal-mask.is-mobile-mode .nyp-fate-stele-m-name,
  .nyp-widget-submodal-mask.is-mobile-mode .nyp-fate-stele-m-rate,
  .nyp-widget-submodal-mask.is-mobile-mode .nyp-fate-stele-m-state,
  .nyp-widget-submodal-mask.is-mobile-mode .nyp-fate-tab,
  .nyp-widget-submodal-mask.is-mobile-mode .nyp-fate-tab-top,
  .nyp-widget-submodal-mask.is-mobile-mode .nyp-fate-tab-count,
  .nyp-widget-submodal-mask.is-mobile-mode .nyp-fate-card-head,
  .nyp-widget-submodal-mask.is-mobile-mode .nyp-fate-card-title,
  .nyp-widget-submodal-mask.is-mobile-mode .nyp-fate-item-name,
  .nyp-widget-submodal-mask.is-mobile-mode .nyp-fate-fodder-name,
  .nyp-widget-submodal-mask.is-mobile-mode .nyp-fate-choice-name,
  .nyp-widget-submodal-mask.is-mobile-mode .nyp-fate-seal-scale-hd,
  .nyp-widget-submodal-mask.is-mobile-mode .nyp-fate-scale-step,
  .nyp-widget-submodal-mask.is-mobile-mode .nyp-fate-claim-chip,
  .nyp-widget-submodal-mask.is-mobile-mode .nyp-fate-seg-title,
  .nyp-widget-submodal-mask.is-mobile-mode .nyp-fate-seg-sub,
  .nyp-widget-submodal-mask.is-mobile-mode .nyp-fate-preview-line,
  .nyp-widget-submodal-mask.is-mobile-mode .nyp-fate-btn,
  .nyp-widget-submodal-mask.is-mobile-mode .nyp-fate-jewel-pill {
    white-space: normal !important;
    overflow-wrap: anywhere;
    word-break: break-word;
    min-width: 0;
    max-width: 100%;
  }
  .nyp-widget-submodal-mask.is-mobile-mode .nyp-fate-card-head {
    flex-wrap: wrap;
    gap: 4px;
  }
  .nyp-widget-submodal-mask.is-mobile-mode .nyp-widget-submodal-body {
    padding: 8px;
    overflow-x: hidden;
    min-width: 0;
  }

  /* L2 Tab Bar Framed Boundary (opaque jade-slate header + gilded bottom divider so scrolled body never collides) */
  .nyp-user-tabs-shell,
  .nyp-vision-tabs-shell {
    position: relative;
    z-index: 8;
    flex: 0 0 auto !important;
    min-height: 40px;
    padding: 5px 10px !important;
    margin: 0 !important;
    background: linear-gradient(180deg, var(--nyp-bg1, #11211f) 0%, var(--nyp-bg2, #0b1715) 100%) !important;
    border-bottom: 1px solid rgba(226, 194, 133, 0.36) !important;
    box-shadow: 0 3px 10px rgba(0, 0, 0, 0.34);
    box-sizing: border-box;
  }
  .nyp-wrap.is-mobile-mode .nyp-user-tabs-shell,
  .nyp-wrap.is-mobile-mode .nyp-vision-tabs-shell {
    padding: 4px 7px !important;
    min-height: 36px;
  }
  .nyp-user-tabs-shell .nyp-tabs-all,
  .nyp-vision-tabs-shell .nyp-tabs-all {
    margin-top: 0 !important;
  }
  .nyp-user-l2-body-wrap,
  .nyp-user-l2-scroll {
    padding-top: 10px;
    box-sizing: border-box;
  }
  .nyp-user-l2-scroll {
    padding-top: 2px;
  }

  /* === Global Shadow DOM Ornate Gilded Scrollbar (100% bans native white/grey OS scrollbars on Windows Chromium 121+) === */
  .nyp-char-l2-body,
  .nyp-widget-submodal-body,
  .nyp-widget-submodal-mask[data-widget-submodal="fate-progression"] .nyp-widget-submodal-body,
  .nyp-fate-list,
  .nyp-fate-realm-scroll,
  .nyp-whisper-msgs,
  .nyp-select-list,
  .nyp-l2-actionbar,
  .nyp-l2-tpl-body,
  .nyp-tab-picker,
  .nyp-api-pop-body {
    scrollbar-width: auto !important;
  }
  *::-webkit-scrollbar {
    width: 12px;
    height: 10px;
    background: transparent;
  }
  *::-webkit-scrollbar-track {
    background: rgba(8, 18, 16, 0.72);
    border: 1px solid rgba(226, 194, 133, 0.22);
    border-radius: 999px;
    margin: 2px 0;
  }
  *::-webkit-scrollbar-thumb {
    background: linear-gradient(180deg, #e8cb8e 0%, #c69f59 100%);
    border-radius: 999px;
    border: 3px solid transparent;
    background-clip: content-box;
    min-height: 28px;
  }
  *::-webkit-scrollbar-thumb:hover {
    background: linear-gradient(180deg, #f6e0ac 0%, #d8b46f 100%);
    border: 3px solid transparent;
    background-clip: content-box;
  }
  *::-webkit-scrollbar-button {
    display: none;
    width: 0;
    height: 0;
    background: transparent;
  }
  *::-webkit-scrollbar-button:single-button:vertical:decrement {
    display: block;
    width: 12px;
    height: 14px;
    background: transparent var(--nyp-scroll-arrow-up) center / 10px 12px no-repeat;
  }
  *::-webkit-scrollbar-button:single-button:vertical:increment {
    display: block;
    width: 12px;
    height: 14px;
    background: transparent var(--nyp-scroll-arrow-down) center / 10px 12px no-repeat;
  }
  *::-webkit-scrollbar-corner {
    background: transparent;
  }
  /* Preserve hidden native bars ONLY where dedicated .nyp-vrail DOM rails or horizontal pill strips handle scroll */
  .nyp-left-l1-wrap::-webkit-scrollbar,
  .nyp-user-l2-scroll::-webkit-scrollbar,
  .nyp-char-rail::-webkit-scrollbar,
  .nyp-l1-filter-bar::-webkit-scrollbar,
  .nyp-vision-tabs::-webkit-scrollbar,
  .nyp-sys-tabs::-webkit-scrollbar,
  .nyp-qy-filter-bar::-webkit-scrollbar,
  .nyp-user-l2-tabs::-webkit-scrollbar {
    display: none;
    width: 0;
    height: 0;
  }

  /* Left-Pane (char) L1 <-> L2 Portrait FLIP Transition Fix (Video-verified root cause):
     1. Keep all L1 card chrome (borders, text, footer, mask, filter bar) cohesive with the portraits so L1 crossfades as ONE whole layer (zero disembodied portraits floating on blank void!).
     2. Align left FLIP feathered mask with the real desktop card mask (14%..28%) and time unmasked crossfade so the circular avatar stays crisp when small and feathers cleanly only when expanded. */
  .nyp-wrap.is-desktop-mode .nyp-layer-l1.is-left-l1 {
    transition: opacity 0.16s cubic-bezier(0.22, 1, 0.36, 1) !important;
  }
  .nyp-wrap.is-desktop-mode .nyp-layer-l1.is-left-l1.is-leaving {
    transition: opacity 0.13s ease-out 0s !important;
  }
  .nyp-wrap.is-desktop-mode .nyp-layer-l1.is-left-l1 .nyp-char-row-top,
  .nyp-wrap.is-desktop-mode .nyp-layer-l1.is-left-l1 .nyp-char-row-foot,
  .nyp-wrap.is-desktop-mode .nyp-layer-l1.is-left-l1 .nyp-l1-filter-bar,
  .nyp-wrap.is-desktop-mode .nyp-layer-l1.is-left-l1 .nyp-char-row::after,
  .nyp-wrap.is-desktop-mode .nyp-layer-l1.is-left-l1 .nyp-char-art-mask,
  .nyp-wrap.is-desktop-mode .nyp-layer-l1.is-left-l1.is-entering .nyp-char-row-top,
  .nyp-wrap.is-desktop-mode .nyp-layer-l1.is-left-l1.is-entering .nyp-char-row-foot,
  .nyp-wrap.is-desktop-mode .nyp-layer-l1.is-left-l1.is-entering .nyp-l1-filter-bar,
  .nyp-wrap.is-desktop-mode .nyp-layer-l1.is-left-l1.is-entering .nyp-char-row::after,
  .nyp-wrap.is-desktop-mode .nyp-layer-l1.is-left-l1.is-entering .nyp-char-art-mask,
  .nyp-wrap.is-desktop-mode .nyp-layer-l1.is-left-l1.is-leaving .nyp-char-row-top,
  .nyp-wrap.is-desktop-mode .nyp-layer-l1.is-left-l1.is-leaving .nyp-char-row-foot,
  .nyp-wrap.is-desktop-mode .nyp-layer-l1.is-left-l1.is-leaving .nyp-l1-filter-bar,
  .nyp-wrap.is-desktop-mode .nyp-layer-l1.is-left-l1.is-leaving .nyp-char-row::after,
  .nyp-wrap.is-desktop-mode .nyp-layer-l1.is-left-l1.is-leaving .nyp-char-art-mask,
  .nyp-wrap.is-desktop-mode .nyp-layer-l1.is-left-l1 .nyp-char-row.is-flip-landing .nyp-char-row-top,
  .nyp-wrap.is-desktop-mode .nyp-layer-l1.is-left-l1 .nyp-char-row.is-flip-landing .nyp-char-row-foot,
  .nyp-wrap.is-desktop-mode .nyp-layer-l1.is-left-l1 .nyp-char-row.is-flip-landing::after,
  .nyp-wrap.is-desktop-mode .nyp-layer-l1.is-left-l1 .nyp-char-row.is-flip-landing .nyp-char-art-mask {
    opacity: 1 !important;
    transform: none !important;
    transition-delay: 0s !important;
  }
  .nyp-wrap.is-desktop-mode .nyp-flip-morph[data-flip-side="left"][data-flip-dir="l1-to-l2"] .nyp-flip-morph-unmasked {
    transition: opacity 0.11s ease-in 0.14s, object-position 0.3s cubic-bezier(0.33, 1, 0.68, 1) !important;
  }
  .nyp-wrap.is-desktop-mode .nyp-flip-morph[data-flip-side="left"][data-flip-dir="l2-to-l1"] .nyp-flip-morph-unmasked {
    transition: opacity 0.085s ease-out 0.01s, object-position 0.3s cubic-bezier(0.33, 1, 0.68, 1) !important;
  }
  .nyp-wrap.is-desktop-mode .nyp-flip-morph[data-flip-side="left"]:not([data-flip-full="1"]) .nyp-flip-morph-feathered {
    -webkit-mask-image: linear-gradient(90deg, transparent 0%, rgba(0, 0, 0, 0.42) 14%, #000 28%, #000 100%) !important;
    mask-image: linear-gradient(90deg, transparent 0%, rgba(0, 0, 0, 0.42) 14%, #000 28%, #000 100%) !important;
  }
  .nyp-wrap.is-desktop-mode .nyp-layer-l2 .nyp-head-art-layer,
  .nyp-wrap.is-desktop-mode .nyp-layer-l2 .nyp-orbit-art-bleed {
    transition: opacity 0.16s ease-out 0.22s !important;
  }

  /* Embedded Fate Workbench inside 灵汐·天命造化台 (responsive 239..960px + resting 9-slice textures + high-contrast active text) */
  .nyp-fate-tab-compact {
    display: none;
  }
  .nyp-fate-embedded-host {
    container-type: inline-size;
    container-name: nyp-fate-embed;
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: 100%;
    min-width: 0;
    max-width: 100%;
    box-sizing: border-box;
  }
  .nyp-fate-modal-wrap .nyp-fate-tab,
  .nyp-fate-modal-wrap .nyp-fate-btn {
    color: #fff3d8 !important;
    text-shadow: 0 1px 3px rgba(0, 0, 0, 0.9);
  }
  .nyp-fate-modal-wrap .nyp-fate-tab.is-active,
  .nyp-fate-modal-wrap .nyp-fate-tab[aria-selected="true"] {
    color: #fff7e2 !important;
    text-shadow: 0 1px 3px rgba(0, 0, 0, 0.94);
  }
  /* Compact embedded half-pane (<460px): horizontal full-width stele rows + sleek 1-line horizontal sub-mode pills (ZERO 1-char vertical wrapping!) */
  .nyp-fate-embedded-host.is-compact-embed .nyp-fate-stele-desk {
    display: none !important;
  }
  .nyp-fate-embedded-host.is-compact-embed .nyp-fate-stele-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr) !important;
    gap: 5px;
  }
  .nyp-fate-embedded-host.is-compact-embed .nyp-fate-stele {
    width: 100%;
    min-width: 0;
    padding: 6px 10px !important;
  }
  .nyp-fate-embedded-host.is-compact-embed .nyp-fate-stele-mob {
    display: flex !important;
    flex-direction: row !important;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    width: 100%;
    min-width: 0;
  }
  .nyp-fate-embedded-host.is-compact-embed .nyp-fate-stele-m-name,
  .nyp-fate-embedded-host.is-compact-embed .nyp-fate-stele-m-rate,
  .nyp-fate-embedded-host.is-compact-embed .nyp-fate-stele-m-state {
    white-space: nowrap !important;
    flex-shrink: 0;
  }
  .nyp-fate-embedded-host.is-compact-embed .nyp-fate-stele-m-rate {
    flex: 1 1 auto;
    text-align: center;
  }
  .nyp-fate-embedded-host.is-compact-embed .nyp-fate-stele-mob-rule {
    display: block;
    margin-top: 4px;
    line-height: 1.4;
  }
  .nyp-fate-embedded-host.is-compact-embed .nyp-fate-tabs {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 4px;
  }
  .nyp-fate-embedded-host.is-compact-embed .nyp-fate-tab {
    min-width: 0;
    min-height: 32px;
    padding: 4px 4px !important;
    flex-direction: row !important;
    align-items: center;
    justify-content: center;
  }
  .nyp-fate-embedded-host.is-compact-embed .nyp-fate-tab-top,
  .nyp-fate-embedded-host.is-compact-embed .nyp-fate-tab-count {
    display: none !important;
  }
  .nyp-fate-embedded-host.is-compact-embed .nyp-fate-tab-compact {
    display: inline-flex !important;
    align-items: center;
    justify-content: center;
    white-space: nowrap !important;
    font-size: 12px !important;
    font-weight: 700;
    line-height: 1.2;
  }
  .nyp-fate-embedded-host.is-mobile-mode .nyp-fate-stele-desk {
    display: none;
  }
  .nyp-fate-embedded-host.is-mobile-mode .nyp-fate-stele-mob {
    display: flex;
  }
  .nyp-fate-embedded-host.is-mobile-mode .nyp-fate-stele-mob-rule {
    display: block;
  }
  .nyp-fate-embedded-host.is-mobile-mode:not(.is-compact-embed) .nyp-fate-stele-grid,
  .nyp-fate-embedded-host.is-mobile-mode:not(.is-compact-embed) .nyp-fate-tabs {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 4px;
  }
  .nyp-fate-embedded-host.is-mobile-mode:not(.is-compact-embed) .nyp-fate-stele,
  .nyp-fate-embedded-host.is-mobile-mode:not(.is-compact-embed) .nyp-fate-tab {
    min-width: 0;
    padding: 5px 3px;
  }
  .nyp-fate-embedded-host.is-mobile-mode .nyp-fate-tab-num,
  .nyp-fate-embedded-host.is-mobile-mode .nyp-fate-tab-paren {
    display: none;
  }
  .nyp-fate-embedded-host.is-mobile-mode .nyp-fate-tab-top {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    width: 100%;
    min-width: 0;
  }
  .nyp-fate-embedded-host.is-mobile-mode .nyp-fate-tab-main {
    white-space: normal !important;
    overflow-wrap: anywhere;
    word-break: break-word;
    min-width: 0;
    max-width: 100%;
  }
  .nyp-fate-embedded-host.is-mobile-mode .nyp-fate-furnace-layout {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }
  .nyp-fate-embedded-host.is-mobile-mode .nyp-fate-mob-furnace-switch {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px;
  }
  .nyp-fate-embedded-host.is-mobile-mode .nyp-fate-furnace-layout[data-mobile-pane="target"] .nyp-fate-col-fodder,
  .nyp-fate-embedded-host.is-mobile-mode .nyp-fate-furnace-layout[data-mobile-pane="fodder"] .nyp-fate-col-target {
    display: none;
  }
  .nyp-fate-embedded-host.is-mobile-mode .nyp-fate-draw-btns,
  .nyp-fate-embedded-host.is-mobile-mode .nyp-fate-mutex-grid,
  .nyp-fate-embedded-host.is-mobile-mode .nyp-fate-choice-grid,
  .nyp-fate-embedded-host.is-mobile-mode .nyp-fate-input-row {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }
  .nyp-fate-embedded-host.is-mobile-mode .nyp-fate-input-row > * {
    width: 100%;
    min-width: 0;
  }
  .nyp-fate-embedded-host.is-mobile-mode .nyp-fate-core-top {
    flex-direction: column;
    align-items: center;
    gap: 8px;
  }
  .nyp-fate-embedded-host.is-mobile-mode .nyp-fate-core-meta,
  .nyp-fate-embedded-host.is-mobile-mode .nyp-fate-card,
  .nyp-fate-embedded-host.is-mobile-mode .nyp-fate-list {
    width: 100%;
    min-width: 0;
    max-width: 100%;
  }
  .nyp-fate-embedded-host.is-mobile-mode .nyp-fate-path-track,
  .nyp-fate-embedded-host.is-mobile-mode .nyp-fate-card-head,
  .nyp-fate-embedded-host.is-mobile-mode .nyp-fate-fodder-row,
  .nyp-fate-embedded-host.is-mobile-mode .nyp-fate-item-top {
    flex-wrap: wrap;
    gap: 4px;
  }
  .nyp-fate-embedded-host.is-mobile-mode:not(.is-compact-embed) .nyp-fate-stele-mob,
  .nyp-fate-embedded-host.is-mobile-mode:not(.is-compact-embed) .nyp-fate-stele-m-name,
  .nyp-fate-embedded-host.is-mobile-mode:not(.is-compact-embed) .nyp-fate-stele-m-rate,
  .nyp-fate-embedded-host.is-mobile-mode:not(.is-compact-embed) .nyp-fate-stele-m-state,
  .nyp-fate-embedded-host.is-mobile-mode:not(.is-compact-embed) .nyp-fate-tab,
  .nyp-fate-embedded-host.is-mobile-mode:not(.is-compact-embed) .nyp-fate-tab-top,
  .nyp-fate-embedded-host.is-mobile-mode:not(.is-compact-embed) .nyp-fate-tab-count,
  .nyp-fate-embedded-host.is-mobile-mode .nyp-fate-card-title,
  .nyp-fate-embedded-host.is-mobile-mode .nyp-fate-item-name,
  .nyp-fate-embedded-host.is-mobile-mode .nyp-fate-fodder-name,
  .nyp-fate-embedded-host.is-mobile-mode .nyp-fate-choice-name,
  .nyp-fate-embedded-host.is-mobile-mode .nyp-fate-seal-scale-hd,
  .nyp-fate-embedded-host.is-mobile-mode .nyp-fate-scale-step,
  .nyp-fate-embedded-host.is-mobile-mode .nyp-fate-claim-chip,
  .nyp-fate-embedded-host.is-mobile-mode .nyp-fate-seg-title,
  .nyp-fate-embedded-host.is-mobile-mode .nyp-fate-seg-sub,
  .nyp-fate-embedded-host.is-mobile-mode .nyp-fate-preview-line,
  .nyp-fate-embedded-host.is-mobile-mode .nyp-fate-btn,
  .nyp-fate-embedded-host.is-mobile-mode .nyp-fate-jewel-pill {
    white-space: normal !important;
    overflow-wrap: anywhere;
    word-break: break-word;
    min-width: 0;
    max-width: 100%;
  }
  `;
}

function resolveParallelState(snap, hostAdapter) {
  return (
    snap?.fateState?.parallelFloorState ||
    getParallelFloorStateForStat(snap?.statData) ||
    hostAdapter?.getFateState?.()?.parallelFloorState ||
    null
  );
}

function resolveActiveChatId(snap, hostAdapter, pf) {
  for (const candidate of [
    pf?.chatId,
    snap?.fateState?.chatId,
    snap?.chatId,
    snap?.bindingMeta?.chatId,
    hostAdapter?.getStContext?.()?.chatId,
    hostAdapter?.getStContext?.()?.characterId,
  ]) {
    if (candidate !== undefined && candidate !== null && candidate !== '') {
      const clean = String(candidate).trim();
      if (clean) return clean;
    }
  }
  return 'default';
}

function resolveWhisperTargetInfo(snap, hostAdapter, fallbackPf = null) {
  const latestSnap = snap || hostAdapter?.getSnapshot?.() || {};
  const pf = resolveParallelState(latestSnap, hostAdapter) || fallbackPf;
  const stCtx = hostAdapter?.getStContext?.() || null;
  const chatId = resolveActiveChatId(latestSnap, hostAdapter, pf);

  let floorIdx = null;
  if (Number.isInteger(pf?.floorIdx)) {
    floorIdx = pf.floorIdx;
  } else if (Number.isInteger(latestSnap?.floorId)) {
    floorIdx = latestSnap.floorId;
  } else if (typeof latestSnap?.floorId === 'string' && /^-?\d+$/.test(latestSnap.floorId.trim())) {
    floorIdx = Number(latestSnap.floorId.trim());
  } else if (Number.isInteger(latestSnap?.bindingMeta?.floor)) {
    floorIdx = latestSnap.bindingMeta.floor;
  } else if (Array.isArray(stCtx?.chat) && stCtx.chat.length > 0) {
    floorIdx = stCtx.chat.length - 1;
  }

  let swipeId = 0;
  if (Number.isInteger(pf?.swipeId)) {
    swipeId = pf.swipeId;
  } else if (Number.isInteger(latestSnap?.swipeId)) {
    swipeId = latestSnap.swipeId;
  } else if (typeof latestSnap?.swipeId === 'string' && /^\d+$/.test(latestSnap.swipeId.trim())) {
    swipeId = Number(latestSnap.swipeId.trim());
  } else if (Number.isInteger(latestSnap?.bindingMeta?.swipe)) {
    swipeId = latestSnap.bindingMeta.swipe;
  } else if (Array.isArray(stCtx?.chat) && stCtx.chat.length > 0) {
    const msgIdx = Number.isInteger(floorIdx) && floorIdx >= 0 && floorIdx < stCtx.chat.length
      ? floorIdx
      : stCtx.chat.length - 1;
    const msg = stCtx.chat[msgIdx];
    swipeId = Number.isInteger(msg?.swipe_id) ? msg.swipe_id : 0;
  }

  const floorKey = floorIdx !== null ? String(floorIdx) : 'latest';
  const swipeKey = String(swipeId);
  return {
    latestSnap,
    pf,
    stCtx,
    chatId,
    floorIdx,
    swipeId,
    targetKey: `${chatId}::${floorKey}::${swipeKey}`,
  };
}

/** @type {Map<string, string>} */
const whisperDraftByTarget = new Map();
/** @type {Map<string, { savedReplyForRetry: any, previewLine: string, whisperText: string, rawInputAtSubmit: string, status: string, reason: string }>} */
const whisperRetryByTarget = new Map();

function rememberBoundedMap(map, key, val, limit = 64) {
  if (!key) return;
  if (val === undefined || val === null || val === '') {
    map.delete(key);
    return;
  }
  if (map.has(key)) map.delete(key);
  map.set(key, val);
  while (map.size > limit) {
    const firstKey = map.keys().next().value;
    if (firstKey === undefined) break;
    map.delete(firstKey);
  }
}

const DEFAULT_ACT0_WHISPER_LINE = '我在你识海里醒着呢，点我即可随时识海传音。';
const DEFAULT_CONDENSED_WHISPER_LINE = '主人若有任何心念，随时点我识海传音便是。';
const DEFAULT_READY_WHISPER_STATUS = '就绪 · 「随轮带出」仅存内存不改输入框，「即刻回应」自动防连点。';

/**
 * Binds the interactive Lingxi whisper strip on L1 Gu Huaci's nameplate and the
 * 9-slice jade 「灵汐识海传音小抽屉」 inside the HUD shell.
 *
 * Strictly NEVER writes to `#send_textarea`.
 */
export function bindLingxiWhisperDrawer({ shell, wrap, snap, hostAdapter, refresh, signal } = {}) {
  if (!shell || !wrap) return { open: () => {}, close: () => {}, destroy: () => {} };

  const doc = shell.ownerDocument || (typeof document !== 'undefined' ? document : null);
  if (!doc) return { open: () => {}, close: () => {}, destroy: () => {} };

  const localCtrl = new AbortController();
  const bindSignal = localCtrl.signal;
  if (signal) {
    if (signal.aborted) localCtrl.abort();
    else signal.addEventListener('abort', () => localCtrl.abort(), { once: true });
  }

  const initialTarget = resolveWhisperTargetInfo(snap, hostAdapter);
  const pfInitial = initialTarget.pf;
  const initialAct = Number(pfInitial?.lingxi?.actStage ?? 0);
  const liveSceneLine = String(pfInitial?.lingxi?.floorScene?.line || '').trim();
  const fallbackGreeting =
    liveSceneLine ||
    (initialAct <= 0 ? DEFAULT_ACT0_WHISPER_LINE : DEFAULT_CONDENSED_WHISPER_LINE);

  const summaryEl = wrap.querySelector('.nyp-user-l1-summary');
  let triggerEl = summaryEl?.querySelector('.nyp-user-sum-quote.is-spirit-line') || null;

  // Inject interactive Lingxi whisper bar on Gu Huaci's L1 nameplate when missing (e.g., Act 0)
  if (!triggerEl && summaryEl && snap?.activeOnDaoyuan !== false) {
    triggerEl = doc.createElement('div');
    triggerEl.className = 'nyp-user-sum-quote is-spirit-line';
    triggerEl.innerHTML =
      `<span class="nyp-user-quote-speaker">灵汐</span>` +
      `<span class="nyp-user-quote-text">${escapeHtml(fallbackGreeting)}</span>` +
      `<span class="nyp-whisper-trigger-tag">回话 ▾</span>`;
    const lowerEl = summaryEl.querySelector('.nyp-user-sum-lower');
    if (lowerEl) summaryEl.insertBefore(triggerEl, lowerEl);
    else summaryEl.appendChild(triggerEl);
  } else if (triggerEl) {
    const textSpan = triggerEl.querySelector('.nyp-user-quote-text');
    if (textSpan) {
      textSpan.textContent = fallbackGreeting;
    }
    if (!triggerEl.querySelector('.nyp-whisper-trigger-tag')) {
      const tag = doc.createElement('span');
      tag.className = 'nyp-whisper-trigger-tag';
      tag.textContent = '回话 ▾';
      triggerEl.appendChild(tag);
    }
  }

  if (!triggerEl) {
    return { open: () => {}, close: () => {}, destroy: () => localCtrl.abort() };
  }

  triggerEl.setAttribute('role', 'button');
  triggerEl.setAttribute('tabindex', '0');
  triggerEl.setAttribute('aria-expanded', 'false');
  triggerEl.setAttribute('aria-label', '打开灵汐识海传音小抽屉');
  triggerEl.dataset.lingxiWhisperTrigger = '1';

  const mountHost = shell.querySelector('.nyp-hud-scroll') || shell;

  // Clean up any stale drawer left inside this mountHost
  mountHost.querySelectorAll('[data-lingxi-whisper-backdrop="1"], [data-lingxi-whisper-drawer="1"]').forEach((el) => {
    el.remove();
  });

  const backdropEl = doc.createElement('div');
  backdropEl.className = 'nyp-whisper-backdrop';
  backdropEl.dataset.lingxiWhisperBackdrop = '1';
  backdropEl.title = '点击空白处或按 Esc 收起传音抽屉';

  const drawerEl = doc.createElement('div');
  drawerEl.className = 'nyp-whisper-drawer';
  drawerEl.dataset.lingxiWhisperDrawer = '1';
  drawerEl.setAttribute('role', 'dialog');
  drawerEl.setAttribute('aria-label', '灵汐识海传音小抽屉');

  drawerEl.innerHTML =
    `<div class="nyp-whisper-head">` +
    `<span class="nyp-whisper-title">${renderNypSvgIcon('whisper', { size: 14 })}<span>灵汐识海传音</span></span>` +
    `<div class="nyp-whisper-head-ops">` +
    `<button type="button" class="nyp-whisper-mini-btn" data-whisper-act="open-fate">造化台 ▸</button>` +
    `<button type="button" class="nyp-whisper-mini-btn" data-whisper-act="close" aria-label="收起识海传音">${renderNypSvgIcon('close', { size: 12 })}<span>收起</span></button>` +
    `</div>` +
    `</div>` +
    `<div class="nyp-whisper-msgs" data-whisper-msgs="1"></div>` +
    `<div class="nyp-whisper-retry-bar" data-whisper-retry-bar="1" hidden></div>` +
    `<div class="nyp-whisper-queued-bar" data-whisper-queued-bar="1" hidden></div>` +
    `<div class="nyp-whisper-form">` +
    `<input type="text" class="nyp-whisper-inp" data-whisper-inp="1" placeholder="在识海向灵汐传音（不会改动酒馆输入框）…" autocomplete="off" aria-label="识海传音输入框" />` +
    `<div class="nyp-whisper-actions">` +
    `<button type="button" class="nyp-whisper-act-btn" data-whisper-act="queue" title="暂存于内存并在下轮主对话瞬态注入，绝不写入酒馆聊天框">${renderNypSvgIcon('queue', { size: 13 })}<span>随轮带出</span></button>` +
    `<button type="button" class="nyp-whisper-act-btn is-primary" data-whisper-act="immediate" title="静默调用副模型或酒馆原生通道立即回应">${renderNypSvgIcon('send', { size: 13 })}<span>即刻回应</span></button>` +
    `<button type="button" class="nyp-whisper-act-btn" data-whisper-act="abort-immediate" hidden>⏹ 中止回应</button>` +
    `</div>` +
    `<div class="nyp-whisper-status" data-whisper-status="1">就绪 · 「随轮带出」仅存内存不改输入框，「即刻回应」自动防连点。</div>` +
    `</div>`;

  mountHost.append(backdropEl, drawerEl);

  const msgsEl = drawerEl.querySelector('[data-whisper-msgs="1"]');
  const retryBarEl = drawerEl.querySelector('[data-whisper-retry-bar="1"]');
  const queuedBarEl = drawerEl.querySelector('[data-whisper-queued-bar="1"]');
  const inpEl = drawerEl.querySelector('[data-whisper-inp="1"]');
  const queueBtnEl = drawerEl.querySelector('[data-whisper-act="queue"]');
  const immBtnEl = drawerEl.querySelector('[data-whisper-act="immediate"]');
  const abortBtnEl = drawerEl.querySelector('[data-whisper-act="abort-immediate"]');
  const statusEl = drawerEl.querySelector('[data-whisper-status="1"]');

  let isOpen = false;
  let inFlight = false;
  let isImeComposing = false;
  let activeTargetKey = initialTarget.targetKey;

  if (inpEl) {
    const savedInitialDraft = whisperDraftByTarget.get(activeTargetKey);
    if (savedInitialDraft) {
      inpEl.value = savedInitialDraft;
    }
  }

  const setStatus = (text, tone = '') => {
    if (!statusEl) return;
    statusEl.textContent = String(text || '');
    statusEl.classList.toggle('is-error', tone === 'error');
    statusEl.classList.toggle('is-ok', tone === 'ok');
  };

  const stripSubmittedDraftValue = (currentVal, submittedRaw, submittedTrimmed) => {
    const cur = String(currentVal ?? '');
    if (!cur || cur === submittedRaw || cur.trim() === submittedTrimmed) return '';
    if (submittedRaw && cur.startsWith(submittedRaw)) {
      return cur.slice(submittedRaw.length).trimStart();
    }
    if (submittedTrimmed && cur.startsWith(submittedTrimmed)) {
      return cur.slice(submittedTrimmed.length).trimStart();
    }
    return cur;
  };

  const consumeConfirmedTargetDraft = (targetKey, submittedRaw, submittedTrimmed) => {
    const liveTarget = resolveWhisperTargetInfo(null, hostAdapter, pfInitial);
    if (liveTarget.targetKey === targetKey && inpEl) {
      const nextVal = stripSubmittedDraftValue(inpEl.value, submittedRaw, submittedTrimmed);
      inpEl.value = nextVal;
      rememberBoundedMap(whisperDraftByTarget, targetKey, nextVal);
      return;
    }
    const storedVal = whisperDraftByTarget.get(targetKey) || '';
    const nextVal = stripSubmittedDraftValue(storedVal, submittedRaw, submittedTrimmed);
    rememberBoundedMap(whisperDraftByTarget, targetKey, nextVal);
  };

  const formatWriteConfirmationStatus = (status) => {
    if (status === 'persisted') {
      return '灵汐已回应，已保存至当层变量。';
    }
    if (status === 'duplicate') {
      return '灵汐已回应，已更新当层变量（防重已确认）。';
    }
    return '灵汐已回应，已更新当层变量（等待宿主保存）。';
  };

  const renderDrawerContent = (snapOverride = null) => {
    const target = resolveWhisperTargetInfo(snapOverride, hostAdapter, pfInitial);
    const { pf, chatId, targetKey } = target;
    const targetChanged = targetKey !== activeTargetKey;

    if (targetChanged) {
      if (inpEl) {
        rememberBoundedMap(whisperDraftByTarget, activeTargetKey, inpEl.value);
        activeTargetKey = targetKey;
        inpEl.value = whisperDraftByTarget.get(targetKey) || '';
      } else {
        activeTargetKey = targetKey;
      }
      isImeComposing = false;
      if (!inFlight) {
        setStatus(DEFAULT_READY_WHISPER_STATUS);
      }
    } else if (inpEl && !isImeComposing) {
      const rootNode = typeof inpEl.getRootNode === 'function' ? inpEl.getRootNode() : doc;
      const isFocused = rootNode?.activeElement === inpEl || doc.activeElement === inpEl;
      if (!isFocused) {
        const storedDraft = whisperDraftByTarget.get(targetKey);
        if (storedDraft !== undefined && inpEl.value !== storedDraft) {
          inpEl.value = storedDraft;
        }
      }
    }

    const whispers = Array.isArray(pf?.lingxi?.floorScene?.whispers)
      ? pf.lingxi.floorScene.whispers.slice(-20)
      : [];
    const curLine = String(pf?.lingxi?.floorScene?.line || '').trim();
    const liveAct = Number(pf?.lingxi?.actStage ?? initialAct);
    const effectiveLine =
      curLine || (liveAct <= 0 ? DEFAULT_ACT0_WHISPER_LINE : DEFAULT_CONDENSED_WHISPER_LINE);

    const txtSpan = triggerEl.querySelector('.nyp-user-quote-text');
    if (txtSpan && txtSpan.textContent !== effectiveLine) {
      txtSpan.textContent = effectiveLine;
    }

    if (msgsEl && isOpen) {
      if (whispers.length === 0) {
        const greeting = effectiveLine;
        msgsEl.innerHTML =
          `<div class="nyp-whisper-msg is-lx">灵汐：“${escapeHtml(greeting)}”</div>` +
          `<div class="nyp-whisper-empty">可在下方传音：选「随轮带出」随主剧情带入，或选「即刻回应」立即私语。</div>`;
      } else {
        const blocks = [];
        for (const item of whispers) {
          if (typeof item === 'string') {
            blocks.push(`<div class="nyp-whisper-msg is-lx">灵汐：“${escapeHtml(item)}”</div>`);
            continue;
          }
          const uText = String(item?.userText || '').trim();
          const rText = String(item?.reply || item?.line || '').trim();
          if (uText) {
            blocks.push(`<div class="nyp-whisper-msg is-user">我：“${escapeHtml(uText)}”</div>`);
          }
          if (rText) {
            blocks.push(`<div class="nyp-whisper-msg is-lx">灵汐：“${escapeHtml(rText)}”</div>`);
          }
        }
        msgsEl.innerHTML = blocks.join('');
      }
      msgsEl.scrollTop = msgsEl.scrollHeight;
    }

    const pendingRetry = whisperRetryByTarget.get(targetKey) || null;
    if (retryBarEl) {
      if (pendingRetry) {
        retryBarEl.hidden = false;
        const replyPreview = pendingRetry.previewLine
          ? `灵汐回应：${escapeHtml(pendingRetry.previewLine)}`
          : '灵汐回应已接收（含演剧补丁）';
        retryBarEl.innerHTML =
          `<div class="nyp-whisper-retry-txt"><strong>待保存回应（未落盘）：</strong>${replyPreview}</div>` +
          `<button type="button" class="nyp-whisper-mini-btn nyp-whisper-retry-btn" data-whisper-act="retry-save"${inFlight ? ' disabled' : ''}>重试保存（免重生成）</button>`;
      } else {
        retryBarEl.hidden = true;
        retryBarEl.innerHTML = '';
      }
    }

    const qState = getLingxiWhisperQueueState(chatId);
    if (queuedBarEl) {
      if (qState.count > 0) {
        queuedBarEl.hidden = false;
        queuedBarEl.innerHTML =
          `<span class="nyp-whisper-queued-txt">待随轮带出（${qState.count}条）：${escapeHtml(qState.text)}</span>` +
          `<button type="button" class="nyp-whisper-mini-btn" data-whisper-act="clear-queue">清空</button>`;
      } else {
        queuedBarEl.hidden = true;
        queuedBarEl.innerHTML = '';
      }
    }

    if (immBtnEl) immBtnEl.disabled = inFlight;
    if (queueBtnEl) queueBtnEl.disabled = inFlight;
    if (abortBtnEl) abortBtnEl.hidden = !inFlight;
  };

  const setOpen = (nextOpen, restoreFocus = false, skipAutoFocus = false) => {
    isOpen = Boolean(nextOpen);
    shell.__nypWhisperDrawerOpen = isOpen;
    backdropEl.classList.toggle('is-open', isOpen);
    drawerEl.classList.toggle('is-open', isOpen);
    triggerEl.setAttribute('aria-expanded', String(isOpen));
    const tag = triggerEl.querySelector('.nyp-whisper-trigger-tag');
    if (tag) tag.textContent = isOpen ? '收起 ▴' : '回话 ▾';
    if (isOpen) {
      renderDrawerContent();
      if (!skipAutoFocus) inpEl?.focus?.();
    } else if (restoreFocus) {
      triggerEl.focus?.();
    }
  };

  const handleQueueSubmit = () => {
    const rawVal = String(inpEl?.value ?? '');
    const text = rawVal.trim();
    if (!text) {
      setStatus('请先输入想对灵汐说的话。', 'error');
      return;
    }
    const target = resolveWhisperTargetInfo(null, hostAdapter, pfInitial);
    const { latestSnap, chatId, targetKey } = target;
    const rawExtraCfg = latestSnap?.settings?.extraApi ?? hostAdapter?.getSettings?.()?.extraApi;
    const extraCfg = normalizeExtraApiConfig(rawExtraCfg);
    const pmCfg = hostAdapter?.getPromptConfig?.() || latestSnap?.settings?.promptManager || {};
    const suppressCore =
      Boolean(extraCfg.enabled) && pmCfg?.autoSuppressMainProtocolWhenExtraEnabled !== false;

    if (suppressCore && extraCfg.autoParseOnMissing === false) {
      setStatus(
        '当前已开启分神推演但关闭了自动解析，随轮心念无法自动触发配对推演，请开启自动解析或改用「即刻回应」',
        'error'
      );
      return;
    }

    const res = queueLingxiWhisper(chatId, text, { source: 'l1-whisper-drawer' });
    if (res?.ok) {
      consumeConfirmedTargetDraft(targetKey, rawVal, text);
      setStatus(`已暂存第 ${res.count} 条待发心念：下轮主对话将瞬态带出，绝不写入酒馆输入框。`, 'ok');
      renderDrawerContent();
    } else {
      setStatus('暂存传音失败，请重试。', 'error');
    }
  };

  const handleImmediateSubmit = async () => {
    if (inFlight) return;
    const rawInputAtSubmit = String(inpEl?.value ?? '');
    const text = rawInputAtSubmit.trim();
    if (!text) {
      setStatus('请先输入想让灵汐即刻回应的话。', 'error');
      return;
    }
    if (typeof hostAdapter?.runImmediateLingxiWhisper !== 'function') {
      setStatus('当前宿主未挂载统一的灵汐即刻回应与楼层保存通道，草稿已保留。', 'error');
      return;
    }

    const submitTarget = resolveWhisperTargetInfo(null, hostAdapter, pfInitial);
    rememberBoundedMap(whisperDraftByTarget, submitTarget.targetKey, rawInputAtSubmit);

    inFlight = true;
    renderDrawerContent();
    setStatus('灵汐正在识海中凝神回应，请稍候…');

    try {
      const res = await hostAdapter.runImmediateLingxiWhisper({
        whisperText: text,
        chatId: submitTarget.chatId,
        floorIdx: submitTarget.floorIdx,
        swipeId: submitTarget.swipeId,
      });

      const isConfirmedWrite = Boolean(
        res?.ok &&
          (res.status === 'applied' || res.status === 'persisted' || res.status === 'duplicate')
      );

      if (isConfirmedWrite) {
        whisperRetryByTarget.delete(submitTarget.targetKey);
        consumeConfirmedTargetDraft(submitTarget.targetKey, rawInputAtSubmit, text);
        setStatus(formatWriteConfirmationStatus(res.status), 'ok');
        renderDrawerContent();
        if (typeof refresh === 'function') {
          await refresh(false);
        }
        return;
      }

      if (res?.modelReplied && res?.savedReplyForRetry) {
        const previewLine = String(
          res.savedReplyForRetry?.dyScene?.lingxi?.line ||
            res.lingxiReply?.line ||
            res.savedReplyForRetry?.replyText ||
            res.replyLine ||
            res.replyText ||
            ''
        ).trim();
        rememberBoundedMap(whisperRetryByTarget, submitTarget.targetKey, {
          savedReplyForRetry: res.savedReplyForRetry,
          previewLine,
          whisperText: text,
          rawInputAtSubmit,
          status: String(res.status || 'failed'),
          reason: String(res.reason || res.message || ''),
        });
        const reasonDetail = res.reason || res.message || res.status || '楼层读回未确认';
        if (res.status === 'needs_review') {
          setStatus(
            `灵汐已回应，但当层写入结果待核对（${reasonDetail}）。回复已保留，可核对或点击「重试保存（免重生成）」，绝不重调模型。`,
            'error'
          );
        } else {
          setStatus(
            `灵汐已回应，但写入当层变量未成功（${reasonDetail}）。回复与草稿已保留，可点击「重试保存（免重生成）」。`,
            'error'
          );
        }
        return;
      }

      if (res?.aborted) {
        setStatus(res?.reason || res?.message || '已手动中止本次即刻回应请求，草稿已保留。', 'error');
        return;
      }

      setStatus(
        res?.reason || res?.message || '即刻回应未完成写入确认，草稿已保留。',
        'error'
      );
    } catch (err) {
      console.warn('[nypRefinedKit] immediate Lingxi whisper failed:', err);
      setStatus(err?.message || '即刻回应请求失败，草稿已保留，请检查模型连接或改用「随轮带出」。', 'error');
    } finally {
      inFlight = false;
      renderDrawerContent();
    }
  };

  const handleRetrySaveImmediate = async () => {
    if (inFlight) return;
    const curTarget = resolveWhisperTargetInfo(null, hostAdapter, pfInitial);
    const pendingRetry = whisperRetryByTarget.get(curTarget.targetKey);
    if (!pendingRetry?.savedReplyForRetry) {
      setStatus('当前没有待重试保存的灵汐回应。', 'error');
      return;
    }
    if (typeof hostAdapter?.retrySaveImmediateLingxiWhisper !== 'function') {
      setStatus('当前宿主未挂载免重生成重试保存通道，回复仍已保留。', 'error');
      return;
    }

    inFlight = true;
    renderDrawerContent();
    setStatus('正在将已收到的灵汐回应重新写入当层变量（不重新请求模型）…');

    try {
      const res = await hostAdapter.retrySaveImmediateLingxiWhisper(pendingRetry.savedReplyForRetry);
      const isConfirmedWrite = Boolean(
        res?.ok &&
          (res.status === 'applied' || res.status === 'persisted' || res.status === 'duplicate')
      );
      if (isConfirmedWrite) {
        whisperRetryByTarget.delete(curTarget.targetKey);
        consumeConfirmedTargetDraft(
          curTarget.targetKey,
          pendingRetry.rawInputAtSubmit,
          pendingRetry.whisperText
        );
        setStatus(formatWriteConfirmationStatus(res.status), 'ok');
        renderDrawerContent();
        if (typeof refresh === 'function') {
          await refresh(false);
        }
        return;
      }
      if (res?.savedReplyForRetry) {
        rememberBoundedMap(whisperRetryByTarget, curTarget.targetKey, {
          ...pendingRetry,
          savedReplyForRetry: res.savedReplyForRetry,
          status: String(res.status || pendingRetry.status || 'failed'),
          reason: String(res.reason || res.message || pendingRetry.reason || ''),
        });
      }
      setStatus(
        res?.reason || res?.message || '重试保存仍未确认成功，回复与草稿继续保留（未重调模型）。',
        'error'
      );
    } catch (err) {
      console.warn('[nypRefinedKit] retrySaveImmediateLingxiWhisper failed:', err);
      setStatus(err?.message || '重试保存异常，回复与草稿继续保留（未重调模型）。', 'error');
    } finally {
      inFlight = false;
      renderDrawerContent();
    }
  };

  // Trigger interactions (stop propagation so clicking whisper strip doesn't open L2 pane)
  triggerEl.addEventListener(
    'click',
    (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      ev.stopImmediatePropagation?.();
      setOpen(!isOpen, false);
    },
    { signal: bindSignal }
  );
  triggerEl.addEventListener(
    'keydown',
    (ev) => {
      if (ev.isComposing || ev.keyCode === 229) return;
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        ev.stopPropagation();
        setOpen(!isOpen, false);
      }
    },
    { signal: bindSignal }
  );

  backdropEl.addEventListener(
    'click',
    (ev) => {
      ev.stopPropagation();
      setOpen(false, true);
    },
    { signal: bindSignal }
  );

  // Escape closes drawer & restores focus to trigger
  shell.addEventListener(
    'keydown',
    (ev) => {
      if (!isOpen || ev.isComposing || ev.keyCode === 229) return;
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        ev.stopImmediatePropagation?.();
        setOpen(false, true);
      }
    },
    { capture: true, signal: bindSignal }
  );

  // Input guards: stop key propagation to ST shortcuts, allow Escape to close, guard IME 229
  if (inpEl) {
    inpEl.addEventListener(
      'compositionstart',
      () => {
        isImeComposing = true;
      },
      { signal: bindSignal }
    );
    inpEl.addEventListener(
      'compositionend',
      () => {
        isImeComposing = false;
        rememberBoundedMap(whisperDraftByTarget, activeTargetKey, inpEl.value);
      },
      { signal: bindSignal }
    );
    inpEl.addEventListener(
      'input',
      () => {
        rememberBoundedMap(whisperDraftByTarget, activeTargetKey, inpEl.value);
      },
      { signal: bindSignal }
    );
    inpEl.addEventListener(
      'keydown',
      (ev) => {
        if (ev.key === 'Escape' && !ev.isComposing && ev.keyCode !== 229) {
          ev.preventDefault();
          ev.stopPropagation();
          setOpen(false, true);
          return;
        }
        ev.stopPropagation();
        if (ev.isComposing || ev.keyCode === 229) return;
        if (ev.key === 'Enter') {
          ev.preventDefault();
          handleQueueSubmit();
        }
      },
      { signal: bindSignal }
    );
    inpEl.addEventListener('keyup', (ev) => ev.stopPropagation(), { signal: bindSignal });
    inpEl.addEventListener('keypress', (ev) => ev.stopPropagation(), { signal: bindSignal });
  }

  drawerEl.addEventListener(
    'click',
    (ev) => {
      ev.stopPropagation();
      const btn = ev.target?.closest?.('[data-whisper-act]');
      if (!btn || btn.disabled) return;
      const act = btn.getAttribute('data-whisper-act');
      if (act === 'close') {
        setOpen(false, true);
      } else if (act === 'queue') {
        handleQueueSubmit();
      } else if (act === 'immediate') {
        void handleImmediateSubmit();
      } else if (act === 'retry-save') {
        void handleRetrySaveImmediate();
      } else if (act === 'abort-immediate') {
        const abortRes = hostAdapter?.abortExtraApiRequest?.('用户从识海传音抽屉中止了即刻回应');
        setStatus(abortRes?.message || '正在中止当前即刻回应请求…', 'error');
      } else if (act === 'clear-queue') {
        const curTarget = resolveWhisperTargetInfo(null, hostAdapter, pfInitial);
        clearLingxiWhisper(curTarget.chatId);
        setStatus('已清空待随轮带出的暂存传音。');
        renderDrawerContent();
      } else if (act === 'open-fate') {
        setOpen(false, false);
        wrap.__nypOpenFateWorkbench?.('draw');
      }
    },
    { signal: bindSignal }
  );

  const syncWhisperView = (snapArg = null) => {
    renderDrawerContent(snapArg);
  };
  wrap.__nypSyncLingxiWhisper = syncWhisperView;

  if (shell.__nypWhisperDrawerOpen) {
    setOpen(true, false, true);
  }

  return {
    open: () => setOpen(true, false),
    close: (restoreFocus = true) => setOpen(false, restoreFocus),
    refresh: syncWhisperView,
    destroy: () => {
      if (inpEl) {
        rememberBoundedMap(whisperDraftByTarget, activeTargetKey, inpEl.value);
      }
      if (wrap.__nypSyncLingxiWhisper === syncWhisperView) {
        delete wrap.__nypSyncLingxiWhisper;
      }
      localCtrl.abort();
      backdropEl.remove();
      drawerEl.remove();
    },
  };
}
