/**
 * Verbatim v0.28 Dual-Pane Instruments, Qianyuan/Kunze Cabins & FLIP Interactive Controller (`nypDualPaneCore.js`).
 *
 * Extracted 1:1 from `src/utils/dualPaneUiEngine.ts` & `道渊·魔眼气运洞察面板_v0.28.json`
 * with zero chat-input writes and full `.nyp-sys-cabin` / `.nyp-sys-tabs` L2 integration.
 */

import { capturePointer, releasePointer, warnOnce } from '../core/runtimeGuards.js';
import {
  KUNZE_SELF_BODY_NAMES,
  QIANYUAN_SELF_BODY_NAMES,
} from './fortuneUiRegistry.js';
import {
  extractExternalWidgetIdFromVisionTab,
  normalizeExternalVisionTabId,
  resolveSupersededFortuneSets,
} from './l2WidgetRegistry.js';
export {
  NYP_THEME_PALETTES,
  buildHostFloatingShellCss,
  buildNypShadowCss,
  hexToRgbTriplet,
  resolveNypThemePalette,
} from './nypStyles.js';

export function escapeNypHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function parseBoundedPct(raw) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return null;
    return Math.max(0, Math.min(100, Math.round(raw)));
  }
  if (typeof raw === 'string') {
    const s = raw.trim();
    if (!s) return null;
    const frac = s.match(/^([+-]?\d+(?:\.\d+)?)\s*\/\s*([+-]?\d+(?:\.\d+)?)$/);
    if (frac) {
      const num = Number(frac[1]);
      const den = Number(frac[2]);
      if (!Number.isFinite(num) || !Number.isFinite(den) || den <= 0) return null;
      return Math.max(0, Math.min(100, Math.round((num / den) * 100)));
    }
    const plain = s.match(/^([+-]?\d+(?:\.\d+)?)\s*%?$/);
    if (plain) {
      const val = Number(plain[1]);
      if (!Number.isFinite(val)) return null;
      return Math.max(0, Math.min(100, Math.round(val)));
    }
  }
  return null;
}

export function resolveUserDualRings(heroObj) {
  const h = heroObj && typeof heroObj === 'object' ? heroObj : {};
  const pickFirst = (candidates, excludeKey = '') => {
    for (const c of candidates) {
      if (c.key === excludeKey) continue;
      const pct = parseBoundedPct(h[c.key]);
      if (pct !== null) return { key: c.key, label: c.label, pct, color: c.color };
    }
    return null;
  };
  const outer = pickFirst([
    { key: '修为', label: '修为', color: '#E2C285' },
    { key: '生命', label: '生命', color: '#5AD2BA' },
    { key: '精血', label: '精血', color: '#E88378' },
  ]);
  const inner = pickFirst(
    [
      { key: '灵力', label: '灵力', color: '#5AD2BA' },
      { key: '道心', label: '道心', color: '#B29DF2' },
      { key: '神识', label: '神识', color: '#8ED7F2' },
    ],
    outer?.key || ''
  );
  return { outer, inner };
}

export function extractSealChar(rawName, fallbackChar = '主') {
  let s = String(rawName ?? '').trim();
  if (!s) return fallbackChar;
  let prev = '';
  while (prev !== s) {
    prev = s;
    s = s.replace(/[（(\[【「][^）)\]】」]*[）)\]】」]/g, '').trim();
  }
  s = s.split(/[·•・\-—_/|\s]/)[0].trim();
  s = s.replace(/[^\u4e00-\u9fffA-Za-z0-9]/g, '');
  if (!s) return fallbackChar;
  if (s === '灵汐') return '灵';
  const hanzi = s.match(/[\u4e00-\u9fff]/g);
  if (hanzi && hanzi.length > 0) return hanzi[hanzi.length - 1];
  return s.charAt(0).toUpperCase() || fallbackChar;
}

export function compactRailName(rawName) {
  let s = String(rawName ?? '').trim();
  if (!s) return '无名';
  s = s.replace(/[（(\[【「][^）)\]】」]*[）)\]】」]/g, '').trim();
  s = s.split(/[·•・\-—_/|\s]/)[0].trim() || s;
  return s.length > 4 ? s.slice(0, 4) : s;
}

export function resolveFavDisplay(rawFav, opts = {}) {
  let numeric = null;
  if (typeof rawFav === 'number' && Number.isFinite(rawFav)) {
    numeric = Math.round(rawFav);
  } else if (typeof rawFav === 'string') {
    const trimmed = rawFav.trim();
    if (trimmed !== '' && /^[+-]?\d+(?:\.\d+)?$/.test(trimmed)) {
      const n = Number(trimmed);
      if (Number.isFinite(n)) numeric = Math.round(n);
    }
  }
  const rel = String(opts.relationText ?? '').trim();
  const hasValue = numeric !== null;
  const isNegative = hasValue && numeric < 0;
  let tierTone = 'neutral';
  if (isNegative || /敌视|死敌|敌对|厌恶|杀意|仇恨|反目/.test(rel)) tierTone = 'hostile';
  else if (opts.isDaolv || /道侣|挚爱|倾心|生死相依|双修|情定|同心|痴恋/.test(rel)) tierTone = 'gold';
  else if (hasValue) {
    if (numeric >= 85) tierTone = 'gold';
    else if (numeric >= 60) tierTone = 'emerald';
    else if (numeric >= 30) tierTone = 'jade';
    else tierTone = 'muted';
  } else if (/友善|信赖|同门|故交|熟稔/.test(rel)) tierTone = 'jade';
  else if (/陌生|疏离|路人|陌路/.test(rel)) tierTone = 'muted';

  const toneColorMap = {
    hostile: '#E88378',
    muted: '#9EB5B0',
    jade: '#5AD2BA',
    emerald: '#5AD2BA',
    gold: '#E2C285',
    neutral: '#9EB5B0',
  };
  return {
    hasValue,
    numeric,
    displayText: hasValue ? String(numeric) : '—',
    isNegative,
    tierTone,
    toneColor: toneColorMap[tierTone],
  };
}

export function resolveRailGlowDot(isInScene, rawMark) {
  const m = String(rawMark ?? '').trim();
  const hasValidMark =
    Boolean(m) &&
    !/^(?:无|暂无|未镌刻|未落印|空|none|null|n\/a)$/i.test(m) &&
    !m.includes('未镌刻');
  if (hasValidMark) return 'mark';
  if (isInScene) return 'in-scene';
  return null;
}

export function renderUserDualRingSvg(rings) {
  const size = 74;
  const cx = 37;
  const cy = 37;
  const outerR = 34.5;
  const innerR = 30.2;
  const parts = [];
  if (!rings?.outer && !rings?.inner) {
    parts.push(`<circle cx="${cx}" cy="${cy}" r="${outerR}" fill="none" stroke="rgba(226,194,133,0.42)" stroke-width="1.4" stroke-dasharray="3 2.5"/>`);
  } else {
    if (rings.outer) {
      const pct = Math.max(0, Math.min(100, Math.round(rings.outer.pct)));
      parts.push(
        `<circle cx="${cx}" cy="${cy}" r="${outerR}" fill="none" stroke="rgba(255,255,255,0.10)" stroke-width="2.3"/>`,
        `<circle cx="${cx}" cy="${cy}" r="${outerR}" fill="none" stroke="${rings.outer.color}" stroke-opacity="0.22" stroke-width="5.0" stroke-linecap="round" pathLength="100" stroke-dasharray="${pct} 100" transform="rotate(-90 ${cx} ${cy})"/>`,
        `<circle cx="${cx}" cy="${cy}" r="${outerR}" fill="none" stroke="${rings.outer.color}" stroke-width="2.4" stroke-linecap="round" pathLength="100" stroke-dasharray="${pct} 100" transform="rotate(-90 ${cx} ${cy})"/>`
      );
    }
    if (rings.inner) {
      const pct = Math.max(0, Math.min(100, Math.round(rings.inner.pct)));
      parts.push(
        `<circle cx="${cx}" cy="${cy}" r="${innerR}" fill="none" stroke="rgba(255,255,255,0.09)" stroke-width="2.0"/>`,
        `<circle cx="${cx}" cy="${cy}" r="${innerR}" fill="none" stroke="${rings.inner.color}" stroke-opacity="0.20" stroke-width="4.2" stroke-linecap="round" pathLength="100" stroke-dasharray="${pct} 100" transform="rotate(-90 ${cx} ${cy})"/>`,
        `<circle cx="${cx}" cy="${cy}" r="${innerR}" fill="none" stroke="${rings.inner.color}" stroke-width="2.1" stroke-linecap="round" pathLength="100" stroke-dasharray="${pct} 100" transform="rotate(-90 ${cx} ${cy})"/>`
      );
    }
  }
  return `<svg class="nyp-user-rings-svg" viewBox="0 0 ${size} ${size}" aria-hidden="true">${parts.join('')}</svg>`;
}

export function renderMarkPlaqueHtml(rawMark, esc = escapeNypHtml) {
  const cleaned = String(rawMark || '').trim();
  if (!cleaned) return '';
  const isUnmarked = /^(?:无|暂无|未镌刻|未落印)$/i.test(cleaned) || cleaned.includes('未镌刻');
  if (isUnmarked) {
    return `<div class="nyp-mark-plaque is-unmarked" title="${esc(cleaned)}">
      <span class="nyp-mark-stamp is-empty" aria-hidden="true">空</span>
      <span class="nyp-mark-text"><strong class="nyp-mark-title">灵印未镌</strong><span class="nyp-mark-sep" aria-hidden="true">·</span><span class="nyp-mark-status is-muted">未镌刻</span></span>
    </div>`;
  }
  let statusText = '';
  let coreText = cleaned.replace(/[（(]([^（）()]+)[）)]/g, (_full, inner) => {
    const segs = String(inner || '').split(/[、，,;；·｜|]/).map((x) => x.trim()).filter(Boolean);
    for (const seg of segs) {
      if (!statusText && /(?:生效|激活|常驻|稳固|共鸣|加深)/.test(seg)) {
        statusText = seg;
      }
    }
    return '';
  });
  coreText = coreText
    .replace(/((?:抗性|定力|心防)?\s*DC\s*[+−-]\s*\d+)/gi, '')
    .replace(/\s*[·｜|：:]\s*$/, '')
    .trim();
  if (!statusText) statusText = '生效中';
  const segs = coreText.split(/[：:｜|]/).map((x) => x.trim()).filter(Boolean);
  const titlePart = (segs.length > 0 ? segs[0] : cleaned).replace(/[·•・]+$/, '').trim() || cleaned;
  return `<div class="nyp-mark-plaque is-engraved" title="${esc(cleaned)}">
    <span class="nyp-mark-stamp" aria-hidden="true">印</span>
    <span class="nyp-mark-text"><strong class="nyp-mark-title">${esc(titlePart)}</strong><span class="nyp-mark-sep" aria-hidden="true">·</span><span class="nyp-mark-status">${esc(statusText)}</span></span>
  </div>`;
}

export function renderCharStarOrbitInstrument(opts, esc = escapeNypHtml) {
  const noteClean = String(opts.noteText || '').trim();
  if (opts.suppressed) {
    const supTxt = opts.supThreshold > 29 ? `ΔDC>${opts.supThreshold}` : 'ΔDC≥30';
    return `<div class="nyp-star-orbit is-suppressed">
      <div class="nyp-orbit-sup-row"><span class="nyp-orbit-dot" style="background:#E88378;"></span><span>位格威压（${esc(supTxt)}）· 灵犀星轨暂受遮蔽</span></div>
      ${noteClean ? `<div class="nyp-orbit-quote" title="点击展开完整引文">${esc(noteClean)}</div>` : ''}
    </div>`;
  }
  if (!opts.hasEmotionHud) {
    if (!noteClean) return '';
    return `<div class="nyp-orbit-quote-only" title="点击展开完整描述">${esc(noteClean)}</div>`;
  }
  const gold = '#E8CA88';
  const coral = '#E88378';
  const rose = '#EA7B8B';
  const isNeg = Boolean(opts.favInfo?.isNegative);
  const hasVal = Boolean(opts.favInfo?.hasValue);
  const outerColor = isNeg ? coral : gold;
  const outerPct = hasVal ? Math.max(0, Math.min(100, Math.abs(opts.favDisplay || 0))) : 0;
  const hasRealLust =
    opts.lustVal !== null &&
    opts.lustVal !== undefined &&
    opts.lustVal !== '' &&
    Number.isFinite(Number(opts.lustVal));
  const innerAllowed = Boolean(opts.hasEmotionHud && opts.showArousal && !opts.isTactic && hasRealLust);
  const innerPct = innerAllowed ? Math.max(0, Math.min(100, Math.round(Number(opts.lustVal)))) : 0;
  const isHighLust = innerAllowed && innerPct >= 70;
  const centerNum = opts.favInfo?.displayText || '—';
  const isLongNum = String(centerNum).length >= 4;
  const openCaption = isNeg ? '敌视' : opts.isPet ? '亲密度' : opts.isDaolv ? '亲密' : '好感';
  const stageTitle = String(opts.stagePlain || '').trim() || (opts.isDaolv ? '同心共鸣' : '初识');
  const crownLit = !isNeg && (Boolean(opts.isDaolv) || (hasVal && Number(opts.favInfo?.numeric) >= 90));

  const rawIdSeed = String(opts.instanceId || opts.charKey || opts.charName || opts.portraitUrl || '').trim();
  const sigSeed = `${rawIdSeed}|${centerNum}|${outerPct}|${innerPct}|${isNeg ? 1 : 0}|${stageTitle}`;
  let h = 2166136261;
  for (let i = 0; i < sigSeed.length; i++) {
    h ^= sigSeed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const uid = `nyp-orb-${(h >>> 0).toString(36)}`;

  const outerPath = 'M 22.42 77.58 A 39 39 0 1 1 77.58 77.58';
  const innerPath = 'M 28.43 71.57 A 30.5 30.5 0 1 1 71.57 71.57';
  const outerHaloStopA = isNeg ? '#B64942' : '#CFA254';
  const outerHaloStopB = isNeg ? '#E88378' : '#F4DEA9';
  const outerHaloStopC = isNeg ? '#F7B7AF' : '#FFF4D4';
  const outerHaloStopD = isNeg ? '#D66960' : '#DCB46C';
  const crownStopA = isNeg ? '#C88A82' : '#FFFBEF';
  const crownStopB = isNeg ? '#9E5A54' : '#F4D896';
  const crownStopC = isNeg ? '#743D38' : '#C89849';
  const ringTone = isNeg ? 'rgba(232,131,120,0.34)' : 'rgba(232,202,136,0.40)';
  const celestialTone = isNeg ? 'rgba(232,131,120,0.16)' : 'rgba(226,194,133,0.16)';
  const gossamerTone = isNeg ? 'rgba(232,131,120,0.15)' : 'rgba(226,194,133,0.15)';
  const needleRayTone = isNeg ? 'rgba(232,131,120,0.17)' : 'rgba(230,202,144,0.17)';
  const guideRingTone = isNeg ? 'rgba(232,131,120,0.22)' : 'rgba(226,194,133,0.24)';
  const runeTickStroke = isNeg ? 'rgba(232,131,120,0.26)' : 'rgba(230,200,142,0.30)';
  const runeStroke = isNeg ? 'rgba(232,131,120,0.34)' : 'rgba(236,208,150,0.40)';
  const runeSubStroke = isNeg ? 'rgba(232,131,120,0.20)' : 'rgba(226,194,133,0.24)';
  const starFill = isNeg ? '#F2988F' : '#FCE8B6';
  const starCore = isNeg ? '#FFE8E4' : '#FFFDF2';

  // 5 mirror-symmetric double-line notches with 270° dead-center under 12 o'clock lotus-flame crown
  const notchAngles = [174, 218, 270, 322, 6];
  const notchesHtml = notchAngles
    .map((deg) => {
      const sweepDeg = (deg - 135 + 360) % 360;
      const threshold = sweepDeg / 2.7;
      const rad = (deg * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const tx = -sin;
      const ty = cos;
      const cx1 = (50 + 36.0 * cos).toFixed(2);
      const cy1 = (50 + 36.0 * sin).toFixed(2);
      const cx2 = (50 + 42.0 * cos).toFixed(2);
      const cy2 = (50 + 42.0 * sin).toFixed(2);
      const reached = hasVal && outerPct >= threshold;
      const bevelStroke = reached
        ? (isNeg ? 'rgba(247,178,170,0.72)' : 'rgba(255,244,212,0.78)')
        : (isNeg ? 'rgba(232,131,120,0.20)' : 'rgba(226,194,133,0.20)');
      const off = 1.35;
      const bx1a = (50 + 36.6 * cos - tx * off).toFixed(2);
      const by1a = (50 + 36.6 * sin - ty * off).toFixed(2);
      const bx2a = (50 + 41.4 * cos - tx * off).toFixed(2);
      const by2a = (50 + 41.4 * sin - ty * off).toFixed(2);
      const bx1b = (50 + 36.6 * cos + tx * off).toFixed(2);
      const by1b = (50 + 36.6 * sin + ty * off).toFixed(2);
      const bx2b = (50 + 41.4 * cos + tx * off).toFixed(2);
      const by2b = (50 + 41.4 * sin + ty * off).toFixed(2);
      return `<g class="nyp-orbit-notch${reached ? ' is-lit' : ''}" data-deg="${deg}">` +
        `<line x1="${cx1}" y1="${cy1}" x2="${cx2}" y2="${cy2}" stroke="#091413" stroke-width="2.6" stroke-linecap="butt"/>` +
        `<line x1="${bx1a}" y1="${by1a}" x2="${bx2a}" y2="${by2a}" stroke="${bevelStroke}" stroke-width="0.62" stroke-linecap="round"/>` +
        `<line x1="${bx1b}" y1="${by1b}" x2="${bx2b}" y2="${by2b}" stroke="${bevelStroke}" stroke-width="0.62" stroke-linecap="round"/>` +
      `</g>`;
    })
    .join('');

  const outerProgressHtml =
    hasVal && outerPct > 0
      ? `<path class="nyp-orbit-outer-breath" d="${outerPath}" fill="none" stroke="${outerColor}" stroke-opacity="0.26" stroke-width="9.6" stroke-linecap="round" pathLength="100" stroke-dasharray="${outerPct} 100"/>` +
        `<path class="nyp-orbit-outer-fill" d="${outerPath}" fill="none" stroke="url(#${uid}-outer)" stroke-width="5.2" stroke-linecap="round" pathLength="100" stroke-dasharray="${outerPct} 100"/>` +
        `<path class="nyp-orbit-outer-core" d="${outerPath}" fill="none" stroke="${isNeg ? '#F9C8C2' : '#FFF8E2'}" stroke-opacity="0.72" stroke-width="2.2" stroke-linecap="round" pathLength="100" stroke-dasharray="${outerPct} 100"/>`
      : '';

  let innerLayerHtml = '';
  if (innerAllowed) {
    let innerProgressHtml = '';
    if (innerPct > 0) {
      const lustCls = isHighLust ? ' is-high-lust' : '';
      innerProgressHtml =
        `<path class="nyp-orbit-inner-breath${lustCls}" d="${innerPath}" fill="none" stroke="${rose}" stroke-opacity="0.26" stroke-width="6.2" stroke-linecap="round" pathLength="100" stroke-dasharray="${innerPct} 100"/>` +
        `<path class="nyp-orbit-inner-fill" d="${innerPath}" fill="none" stroke="url(#${uid}-inner)" stroke-width="3.4" stroke-linecap="round" pathLength="100" stroke-dasharray="${innerPct} 100"/>` +
        `<path d="${innerPath}" fill="none" stroke="#FAC2CA" stroke-opacity="0.46" stroke-width="1.6" stroke-linecap="round" pathLength="100" stroke-dasharray="${innerPct} 100"/>`;
    }
    innerLayerHtml = `<g class="nyp-orbit-l4-inner-track">` +
      `<path d="${innerPath}" fill="none" stroke="rgba(6,14,14,0.88)" stroke-width="5.0" stroke-linecap="round" pathLength="100"/>` +
      `<path class="nyp-orbit-inner-frosted" d="${innerPath}" fill="none" stroke="#2C3E40" stroke-width="3.6" stroke-linecap="round" pathLength="100"/>` +
      `<path d="${innerPath}" fill="none" stroke="rgba(176,210,208,0.18)" stroke-width="2.0" stroke-linecap="round" pathLength="100"/>` +
      innerProgressHtml +
    `</g>`;
  }

  const svgContent =
    `<defs>` +
      `<radialGradient id="${uid}-core" cx="50%" cy="48%" r="54%">` +
        `<stop offset="0%" stop-color="#112724"/>` +
        `<stop offset="68%" stop-color="#0B1817"/>` +
        `<stop offset="100%" stop-color="#091413"/>` +
      `</radialGradient>` +
      `<linearGradient id="${uid}-outer" x1="14%" y1="86%" x2="86%" y2="14%">` +
        `<stop offset="0%" stop-color="${outerHaloStopA}"/>` +
        `<stop offset="46%" stop-color="${outerHaloStopB}"/>` +
        `<stop offset="74%" stop-color="${outerHaloStopC}"/>` +
        `<stop offset="100%" stop-color="${outerHaloStopD}"/>` +
      `</linearGradient>` +
      `<linearGradient id="${uid}-inner" x1="18%" y1="82%" x2="82%" y2="18%">` +
        `<stop offset="0%" stop-color="#DC6A7A"/>` +
        `<stop offset="54%" stop-color="#EE8593"/>` +
        `<stop offset="100%" stop-color="#FAB8C0"/>` +
      `</linearGradient>` +
      `<linearGradient id="${uid}-crown" x1="50%" y1="0%" x2="50%" y2="100%">` +
        `<stop offset="0%" stop-color="${crownStopA}"/>` +
        `<stop offset="56%" stop-color="${crownStopB}"/>` +
        `<stop offset="100%" stop-color="${crownStopC}"/>` +
      `</linearGradient>` +
      `<radialGradient id="${uid}-star" cx="50%" cy="50%" r="50%">` +
        `<stop offset="0%" stop-color="${starCore}" stop-opacity="1"/>` +
        `<stop offset="32%" stop-color="${starFill}" stop-opacity="0.78"/>` +
        `<stop offset="66%" stop-color="${starFill}" stop-opacity="0.22"/>` +
        `<stop offset="100%" stop-color="${starFill}" stop-opacity="0"/>` +
      `</radialGradient>` +
      `<radialGradient id="${uid}-scrim" cx="50%" cy="50%" r="50%">` +
        `<stop offset="0%" stop-color="#091413" stop-opacity="0.98"/>` +
        `<stop offset="62%" stop-color="#091413" stop-opacity="0.88"/>` +
        `<stop offset="100%" stop-color="#091413" stop-opacity="0"/>` +
      `</radialGradient>` +
    `</defs>` +
    `<g class="nyp-orbit-l1-outer">` +
      `<path class="nyp-orbit-celestial-gossamer" d="M -18 50 A 68 68 0 0 1 78 -12" fill="none" stroke="${celestialTone}" stroke-opacity="0.78" stroke-width="0.52" stroke-linecap="round"/>` +
      `<path class="nyp-orbit-celestial-gossamer" d="M -22 61 A 73 73 0 0 1 86 -14" fill="none" stroke="${celestialTone}" stroke-opacity="0.48" stroke-width="0.45" stroke-linecap="round"/>` +
      `<circle class="nyp-orbit-celestial-arc" cx="50" cy="50" r="60" fill="none" stroke="${celestialTone}" stroke-width="0.55"/>` +
      `<line x1="13.23" y1="13.23" x2="5.10" y2="5.10" stroke="${gossamerTone}" stroke-width="0.5" stroke-linecap="round"/>` +
      `<line x1="86.77" y1="13.23" x2="94.90" y2="5.10" stroke="${gossamerTone}" stroke-width="0.5" stroke-linecap="round"/>` +
      `<line x1="13.23" y1="86.77" x2="5.10" y2="94.90" stroke="${gossamerTone}" stroke-width="0.5" stroke-linecap="round"/>` +
      `<line x1="86.77" y1="86.77" x2="94.90" y2="94.90" stroke="${gossamerTone}" stroke-width="0.5" stroke-linecap="round"/>` +
      `<line x1="-12.5" y1="50" x2="-2.0" y2="50" stroke="${needleRayTone}" stroke-width="0.55" stroke-linecap="round"/>` +
      `<line x1="102.0" y1="50" x2="112.5" y2="50" stroke="${needleRayTone}" stroke-width="0.55" stroke-linecap="round"/>` +
      `<circle class="nyp-orbit-core-disc" cx="50" cy="50" r="43.2" fill="url(#${uid}-core)" stroke="rgba(226,194,133,0.12)" stroke-width="0.55"/>` +
      `<circle class="nyp-orbit-closed-ring" cx="50" cy="50" r="51.5" fill="none" stroke="${ringTone}" stroke-width="0.82"/>` +
      `<g class="nyp-orbit-star is-s1"><circle cx="11.8" cy="11.8" r="4.4" fill="url(#${uid}-star)"/><circle cx="11.8" cy="11.8" r="1.25" fill="${starCore}"/></g>` +
      `<g class="nyp-orbit-star is-s2"><circle cx="88.2" cy="11.8" r="4.4" fill="url(#${uid}-star)"/><circle cx="88.2" cy="11.8" r="1.25" fill="${starCore}"/></g>` +
      `<g class="nyp-orbit-star is-s3"><circle cx="-5.2" cy="50" r="3.4" fill="url(#${uid}-star)"/><circle cx="-5.2" cy="50" r="0.95" fill="${starCore}"/></g>` +
      `<g class="nyp-orbit-star is-s4"><circle cx="105.2" cy="50" r="3.4" fill="url(#${uid}-star)"/><circle cx="105.2" cy="50" r="0.95" fill="${starCore}"/></g>` +
      `<g class="nyp-orbit-star is-s5"><circle cx="11.4" cy="88.6" r="3.8" fill="url(#${uid}-star)"/><circle cx="11.4" cy="88.6" r="1.1" fill="${starCore}"/></g>` +
      `<g class="nyp-orbit-star is-s6"><circle cx="88.6" cy="88.6" r="3.8" fill="url(#${uid}-star)"/><circle cx="88.6" cy="88.6" r="1.1" fill="${starCore}"/></g>` +
      `<g class="nyp-orbit-crown-needle${crownLit ? ' is-crown-lit' : isNeg ? ' is-crown-neg' : ''}">` +
        `<circle cx="50" cy="-1.8" r="6.4" fill="url(#${uid}-star)" fill-opacity="${crownLit ? '0.68' : isNeg ? '0.20' : '0.38'}"/>` +
        `<path d="M 43.8 -0.6 Q 47.0 -2.1 49.3 -0.2 M 56.2 -0.6 Q 53.0 -2.1 50.7 -0.2" fill="none" stroke="${crownStopB}" stroke-width="0.9" stroke-linecap="round" stroke-opacity="${isNeg ? '0.45' : '0.88'}"/>` +
        `<path d="M 50 -10.2 C 51.6 -6.5 54.0 -4.1 54.0 -1.5 C 54.0 0.8 52.2 2.4 50 2.4 C 47.8 2.4 46.0 0.8 46.0 -1.5 C 46.0 -4.1 48.4 -6.5 50 -10.2 Z" fill="url(#${uid}-crown)" stroke="#091413" stroke-width="0.55"/>` +
        `<circle cx="50" cy="-1.7" r="1.25" fill="${isNeg ? '#D49A94' : '#FFFDF2'}" fill-opacity="${isNeg ? '0.55' : '0.96'}"/>` +
      `</g>` +
    `</g>` +
    `<g class="nyp-orbit-l2-runes">` +
      `<circle cx="50" cy="50" r="43.8" fill="none" stroke="${guideRingTone}" stroke-width="0.48"/>` +
      `<circle cx="50" cy="50" r="49.6" fill="none" stroke="${guideRingTone}" stroke-width="0.48"/>` +
      `<circle class="nyp-orbit-rune-spin" cx="50" cy="50" r="45.5" fill="none" stroke="${runeTickStroke}" stroke-width="2.1" stroke-dasharray="0.55 1.35"/>` +
      `<circle class="nyp-orbit-rune-spin" cx="50" cy="50" r="47.8" fill="none" stroke="${runeStroke}" stroke-width="1.85" stroke-dasharray="1.1 1.4 2.8 1.2 0.7 1.6 2.1 1.3 1.5 1.8"/>` +
      `<circle class="nyp-orbit-rune-spin" cx="50" cy="50" r="46.7" fill="none" stroke="${runeSubStroke}" stroke-width="0.7" stroke-dasharray="2.2 2.8 0.9 2.4"/>` +
      `<ellipse class="nyp-orbit-cap-veil" cx="50" cy="95" rx="25" ry="11.5" fill="url(#${uid}-scrim)"/>` +
    `</g>` +
    `<g class="nyp-orbit-l3-outer-track">` +
      `<path d="${outerPath}" fill="none" stroke="rgba(5,12,11,0.9)" stroke-width="6.8" stroke-linecap="round" pathLength="100"/>` +
      `<path d="${outerPath}" fill="none" stroke="${isNeg ? 'rgba(232,131,120,0.18)' : 'rgba(226,194,133,0.18)'}" stroke-width="4.8" stroke-linecap="round" pathLength="100"/>` +
      outerProgressHtml +
      notchesHtml +
    `</g>` +
    innerLayerHtml;

  const tiers = ['陌路', '熟稔', '倾心', '痴恋', '同心'];
  let activeTierIdx = 0;
  if (isNeg) activeTierIdx = -1;
  else if (hasVal) {
    const v = opts.favInfo.numeric;
    if (v >= 90 || /同心|挚爱|道侣|生死/.test(stageTitle)) activeTierIdx = 4;
    else if (v >= 70 || /痴恋|深爱|情定/.test(stageTitle)) activeTierIdx = 3;
    else if (v >= 45 || /倾心|爱慕|信赖/.test(stageTitle)) activeTierIdx = 2;
    else if (v >= 20 || /熟稔|友善|相熟/.test(stageTitle)) activeTierIdx = 1;
  }
  const tiersHtml = tiers.map((lbl, i) => `<span class="nyp-orbit-tier${i === activeTierIdx ? ' is-current' : i < activeTierIdx ? ' is-passed' : ''}">${lbl}</span>`).join('');
  const lustReadHtml = innerAllowed
    ? `<span class="nyp-orbit-lust-read">情潮 <strong>${innerPct}%</strong>${opts.lustDeltaBadge || ''}</span>`
    : (opts.favDeltaBadge ? `<span class="nyp-orbit-lust-read">${opts.favDeltaBadge}</span>` : '');
  const lustBarHtml = innerAllowed
    ? `<div class="nyp-orbit-lust-track" aria-hidden="true"><i style="width:${innerPct}%"></i></div>`
    : '';
  const markSlotHtml = opts.isPet ? '' : String(opts.markPlaqueHtml || '').trim();
  const headlineClean = String(opts.headlineText || '').trim();
  const headlineHtml = headlineClean
    ? `<div class="nyp-orbit-headline" title="${esc(headlineClean)}">${esc(headlineClean)}</div>`
    : '';
  const topRowHtml = headlineClean
    ? (lustReadHtml ? `<div class="nyp-orbit-top-row is-compact-lust">${lustReadHtml}</div>` : '')
    : `<div class="nyp-orbit-top-row"><strong class="nyp-orbit-stage-title">${esc(stageTitle)}</strong>${lustReadHtml}</div>`;
  const rawPortrait = String(opts.portraitUrl || '').trim();
  const hasRealPortraitBleed = Boolean(rawPortrait && !rawPortrait.includes('nyp-crest-svg'));
  const bleedHtml = hasRealPortraitBleed
    ? `<div class="nyp-orbit-art-bleed" aria-hidden="true"><img src="${esc(rawPortrait)}" alt="" decoding="async" referrerpolicy="no-referrer"></div><div class="nyp-orbit-art-scrim" aria-hidden="true"></div>`
    : '';

  return `<div class="nyp-star-orbit${isNeg ? ' is-hostile' : ''}${hasRealPortraitBleed ? ' has-art-bleed' : ''}${markSlotHtml ? ' has-mark-plaque' : ''}${headlineClean ? ' has-headline' : ''}">
    ${bleedHtml}
    ${headlineHtml}
    ${markSlotHtml}
    <div class="nyp-orbit-main-row">
      <div class="nyp-orbit-dial" title="${esc(openCaption)} ${esc(centerNum)}${innerAllowed ? ` · 情潮 ${innerPct}%` : ''}">
        <svg class="nyp-orbit-svg" viewBox="-15 -15 130 130" aria-hidden="true">${svgContent}</svg>
        <div class="nyp-orbit-center"><span class="nyp-orbit-num${isNeg ? ' is-neg' : ''}${isLongNum ? ' is-long' : ''}">${esc(centerNum)}</span></div>
        <span class="nyp-orbit-cap${isNeg ? ' is-neg' : ''}">${esc(openCaption)}</span>
      </div>
      <div class="nyp-orbit-side">
        <div class="nyp-orbit-head-group">
          ${topRowHtml}
          ${lustBarHtml}
          ${opts.isPet ? '' : `<div class="nyp-orbit-tiers" aria-label="关系五阶里程碑">${tiersHtml}</div>`}
        </div>
        ${noteClean ? `<div class="nyp-orbit-quote" title="点击展开或收起完整描述">${esc(noteClean)}</div>` : ''}
      </div>
    </div>
  </div>`;
}

export function renderUserAstrolabeInstrument(opts, esc = escapeNypHtml) {
  const gold = '#F4D795';
  const jade = '#6FE8CD';
  const hd = opts.heavenlyDao || null;
  const baseDc = Number.isFinite(hd?.baseDc) ? hd.baseDc : (Number(opts.baseDc) || 0);
  const manualBonus = Number.isFinite(hd?.manualBonus) ? hd.manualBonus : 0;
  const spiritRootBonus = Number.isFinite(hd?.spiritRootBonus) ? hd.spiritRootBonus : 0;
  const normalExternalBonus = Number.isFinite(hd?.normalExternalBonus) ? hd.normalExternalBonus : 0;
  const fortuneSlotBonus = Number.isFinite(hd?.fortuneSlotBonus)
    ? hd.fortuneSlotBonus
    : (Number(opts.fortuneSlotBonus) || 0);
  const normalEffectiveDc = Number.isFinite(hd?.normalEffectiveDc)
    ? hd.normalEffectiveDc
    : (Number(opts.normalEffectiveDc) ?? Number(opts.effectiveDc) ?? baseDc);
  const maxCapEffectiveDc = Number.isFinite(hd?.maxCapEffectiveDc)
    ? hd.maxCapEffectiveDc
    : (Number(opts.maxCapEffectiveDc) ?? (normalEffectiveDc + fortuneSlotBonus));
  const isMortal = Boolean(hd?.isMortal ?? (baseDc <= 0));
  const hasCrossRealmArtifact = Boolean(hd?.hasCrossRealmArtifact);
  const canBloodBurn = Boolean(hd?.canBloodBurn ?? hd?.burstRef?.canBurnEssence40);
  const canCrossRealmDesperate = Boolean(hd?.canCrossRealmDesperate ?? hd?.burstRef?.canDesperateCrossRealm);
  const maxMultVal = Number.isFinite(Number(opts.maxMultiplier)) && Number(opts.maxMultiplier) > 0
    ? Number(opts.maxMultiplier)
    : 1;
  const maxMultDisplay = Number.isInteger(maxMultVal) ? String(maxMultVal) : String(Number(maxMultVal.toFixed(1)));
  const activeCountNum = Math.max(0, Math.round(Number(opts.activeCount) || 0));

  const isIgnoreSup = Boolean(opts.ignoreSuppression ?? opts.visionIgnoreSuppression);
  const rawCrossDelta = Math.max(0, Math.round(Number(opts.crossRealmDelta) || 0));
  const powerNorm = Math.min(1, Math.max(0.22, Math.sqrt(Math.max(0.02, (maxCapEffectiveDc + 2) / 140))));
  const slotRatio = ((normalExternalBonus / 3) * 0.5 + (fortuneSlotBonus > 0 ? 0.5 : 0));
  const slotNorm = Math.min(1, Math.max(0.20, 0.20 + slotRatio * 0.78));
  const cultPctNum = Math.max(0, Math.round(opts.cultivationPct || 0));
  const cultNorm = Math.min(1, Math.max(0.18, Math.sqrt(Math.max(0.02, (cultPctNum + activeCountNum * 6) / 220))));
  const antiNorm = isIgnoreSup
    ? 0.96
    : rawCrossDelta > 0
      ? Math.min(0.90, Math.max(0.22, Math.sqrt(rawCrossDelta / 55)))
      : 0.18;

  const cx = 114;
  const cy = 104;
  const rMax = 20;
  const refR = 13.5;
  const topY = +(cy - powerNorm * rMax).toFixed(1);
  const rightX = +(cx + slotNorm * rMax).toFixed(1);
  const bottomY = +(cy + cultNorm * rMax).toFixed(1);
  const leftX = +(cx - antiNorm * rMax).toFixed(1);

  const rawInst = typeof opts.instanceId === 'string'
    ? opts.instanceId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24)
    : '';
  const idPfx = rawInst
    ? `nyp-ast-${rawInst}`
    : `nyp-ast-${Math.max(0, Math.round(normalEffectiveDc))}-${Math.max(0, Math.round(maxCapEffectiveDc))}-${Math.max(0, Math.round(normalExternalBonus))}-${Math.max(0, Math.round(fortuneSlotBonus))}-${cultPctNum}-${isIgnoreSup ? 'i' : rawCrossDelta}-${activeCountNum}`;

  const powerStr = `战力 DC:${normalEffectiveDc}`;
  const slotVal =
    activeCountNum === 0 && normalExternalBonus === 0 && fortuneSlotBonus === 0
      ? '待启共鸣'
      : `${normalExternalBonus}/3${fortuneSlotBonus > 0 ? `·+${fortuneSlotBonus}` : ''}`;
  const slotStr = `槽位 ${slotVal}`;
  const cultVal = `+${cultPctNum}%`;
  const cultStr = `修炼${cultVal}`;
  const visionText = isIgnoreSup
    ? '视界无视'
    : rawCrossDelta > 0
      ? `视界Δ+${rawCrossDelta}`
      : '视界受制';
  const antiLabel = visionText;

  const formulaParts = [
    `<span class="nyp-hd-fpart"><em>境界</em><b>${baseDc}</b></span>`,
    `<span class="nyp-hd-fgroup"><span class="nyp-hd-fop">+</span><span class="nyp-hd-fpart"><em>功法</em><b>${manualBonus}</b></span></span>`,
    `<span class="nyp-hd-fgroup"><span class="nyp-hd-fop">+</span><span class="nyp-hd-fpart"><em>灵根</em><b>${spiritRootBonus}</b></span></span>`,
    `<span class="nyp-hd-fgroup"><span class="nyp-hd-fop">+</span><span class="nyp-hd-fpart"><em>外物</em><b>${normalExternalBonus}/3</b></span></span>`,
    `<span class="nyp-hd-fgroup"><span class="nyp-hd-fop">+</span><span class="nyp-hd-fpart is-slot"><em>气运槽</em><b>+${fortuneSlotBonus}</b></span></span>`,
  ].join('');

  const burstNotes = [
    `燃40精血+3（与燃血拼命互斥${canBloodBurn ? ' · 可燃' : ''}）`,
    hasCrossRealmArtifact
      ? `越阶外物：守D100+20 / 燃80血60精血攻+15免反震${canCrossRealmDesperate ? '（达标）' : '（血/精血未达）'}`
      : '越阶外物：未持',
  ];
  if (isMortal) {
    burstNotes.unshift('凡人锁：境界DC:0 时功法与灵根加成为 0');
  }

  return `<div class="nyp-astrolabe-cabin nyp-hd-calculator" role="region" aria-label="天道有效DC核算器">
    <div class="nyp-astro-top-row">
      <div class="nyp-astro-dc-stack">
        <div class="nyp-astro-dual-track">
          <div class="nyp-astro-track-cell is-normal" title="非战斗常态有效 DC（境界 + 功法 + 灵根 + 同阶外物）">
            <span class="nyp-astro-track-lbl">常态有效 DC</span>
            <strong class="nyp-astro-track-num">${normalEffectiveDc}</strong>
          </div>
          <div class="nyp-astro-track-cell is-max" title="实战催动主动气运（+15封顶不叠加）与满配外物上限 DC">
            <span class="nyp-astro-track-lbl">催动满配上限</span>
            <strong class="nyp-astro-track-num">${maxCapEffectiveDc}</strong>
          </div>
        </div>
        <div class="nyp-astro-bonus-pill" title="当前生效气运最高修炼/资源倍率与生效气运总数">
          <span>最高倍率 <b>×${esc(maxMultDisplay)}</b></span>
          <span class="nyp-astro-bonus-sep" aria-hidden="true">·</span>
          <span>生效气运 <b>${activeCountNum} 项</b></span>
        </div>
      </div>
      <div class="nyp-astrolabe-svg-wrap" title="四维天道星盘：${esc(powerStr)} · ${esc(slotStr)} · ${esc(cultStr)} · ${esc(antiLabel)}">
        <svg class="nyp-astrolabe-svg" viewBox="0 0 228 208" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
          <defs>
            <radialGradient id="${idPfx}-sky" cx="50%" cy="50%" r="52%">
              <stop offset="0%" stop-color="#091126" stop-opacity="0.90"/>
              <stop offset="60%" stop-color="#081022" stop-opacity="0.54"/>
              <stop offset="100%" stop-color="#070C18" stop-opacity="0"/>
            </radialGradient>
            <linearGradient id="${idPfx}-c-halo" x1="10%" y1="8%" x2="88%" y2="92%">
              <stop offset="0%" stop-color="#FFF6D6" stop-opacity="0.94"/>
              <stop offset="38%" stop-color="#F0C46E" stop-opacity="0.78"/>
              <stop offset="72%" stop-color="#D6A04B" stop-opacity="0.58"/>
              <stop offset="100%" stop-color="#C99642" stop-opacity="0.48"/>
            </linearGradient>
            <linearGradient id="${idPfx}-c-core" x1="12%" y1="10%" x2="86%" y2="90%">
              <stop offset="0%" stop-color="#FFF6D6" stop-opacity="1"/>
              <stop offset="30%" stop-color="#F5D68E" stop-opacity="0.98"/>
              <stop offset="66%" stop-color="#F0C46E" stop-opacity="0.92"/>
              <stop offset="100%" stop-color="#C99642" stop-opacity="0.82"/>
            </linearGradient>
            <linearGradient id="${idPfx}-c-arc" x1="10%" y1="14%" x2="72%" y2="48%">
              <stop offset="0%" stop-color="#FFF6D6" stop-opacity="0.96"/>
              <stop offset="48%" stop-color="#F0C46E" stop-opacity="0.78"/>
              <stop offset="100%" stop-color="#C99642" stop-opacity="0"/>
            </linearGradient>
            <radialGradient id="${idPfx}-ziwei" cx="50%" cy="50%" r="54%">
              <stop offset="0%" stop-color="#0D1229" stop-opacity="0.97"/>
              <stop offset="46%" stop-color="#141D44" stop-opacity="0.96"/>
              <stop offset="76%" stop-color="#29358A" stop-opacity="0.93"/>
              <stop offset="93%" stop-color="#5260D8" stop-opacity="0.92"/>
              <stop offset="100%" stop-color="#8C9AFF" stop-opacity="0.95"/>
            </radialGradient>
            <linearGradient id="${idPfx}-radar" x1="18%" y1="10%" x2="82%" y2="90%">
              <stop offset="0%" stop-color="#FCE9B6" stop-opacity="0.36"/>
              <stop offset="54%" stop-color="#E2C285" stop-opacity="0.22"/>
              <stop offset="100%" stop-color="#6FE8CD" stop-opacity="0.20"/>
            </linearGradient>
          </defs>
          <g class="nyp-astro-l1-outer">
            <circle cx="${cx}" cy="${cy}" r="92" fill="url(#${idPfx}-sky)"/>
            <circle cx="${cx}" cy="${cy}" r="94" fill="none" stroke="rgba(226,194,133,0.32)" stroke-width="0.65"/>
            <circle cx="${cx}" cy="${cy}" r="86" fill="none" stroke="rgba(226,194,133,0.13)" stroke-width="0.5"/>
            <line x1="${cx}" y1="2" x2="${cx}" y2="34" stroke="rgba(244,215,149,0.54)" stroke-width="0.75"/>
            <line x1="${cx}" y1="174" x2="${cx}" y2="206" stroke="rgba(244,215,149,0.54)" stroke-width="0.75"/>
            <line x1="6" y1="${cy}" x2="44" y2="${cy}" stroke="rgba(244,215,149,0.50)" stroke-width="0.75"/>
            <line x1="184" y1="${cy}" x2="222" y2="${cy}" stroke="rgba(244,215,149,0.50)" stroke-width="0.75"/>
            <path class="nyp-astro-star is-s1" d="M114 5.8 L115.2 9.0 L118.4 10 L115.2 11.0 L114 14.2 L112.8 11.0 L109.6 10 L112.8 9.0 Z" fill="#FFF3C8"/>
            <path class="nyp-astro-star is-s2" d="M208 100.0 L209.1 103.0 L212.2 104 L209.1 105.0 L208 108.0 L206.9 105.0 L203.8 104 L206.9 103.0 Z" fill="#F6E3B4"/>
            <path class="nyp-astro-star is-s3" d="M114 193.8 L115.2 197.0 L118.4 198 L115.2 199.0 L114 202.2 L112.8 199.0 L109.6 198 L112.8 197.0 Z" fill="#F6E3B4"/>
            <path class="nyp-astro-star is-s4" d="M20 100.0 L21.1 103.0 L24.2 104 L21.1 105.0 L20 108.0 L18.9 105.0 L15.8 104 L18.9 103.0 Z" fill="#7CECD6"/>
            <circle cx="48" cy="38" r="1.25" fill="#F6E3B4" opacity="0.76"/>
            <circle cx="180" cy="38" r="1.15" fill="#E8C988" opacity="0.68"/>
            <circle cx="180" cy="170" r="1.15" fill="#F6E3B4" opacity="0.64"/>
            <circle cx="48" cy="170" r="1.15" fill="#6FE8CD" opacity="0.68"/>
          </g>
          <g class="nyp-astro-l2-orbits">
            <g transform="translate(${cx} ${cy}) rotate(-24) scale(1 0.56)">
              <g class="nyp-astro-orbit-spin is-orbit-a">
                <circle cx="0" cy="0" r="88" fill="none" stroke="rgba(236,204,142,0.34)" stroke-width="0.6" vector-effect="non-scaling-stroke"/>
                <circle cx="88" cy="0" r="2.1" fill="#FFF3C8" opacity="0.92"/>
                <circle cx="-88" cy="0" r="1.4" fill="#E2C285" opacity="0.68"/>
              </g>
            </g>
            <g transform="translate(${cx} ${cy}) rotate(28) scale(1 0.56)">
              <g class="nyp-astro-orbit-spin is-orbit-b">
                <circle cx="0" cy="0" r="91" fill="none" stroke="rgba(226,194,133,0.26)" stroke-width="0.6" vector-effect="non-scaling-stroke"/>
                <circle cx="-91" cy="0" r="1.9" fill="#F6E3B4" opacity="0.88"/>
                <circle cx="45.5" cy="78.8" r="1.4" fill="#6FE8CD" opacity="0.72"/>
              </g>
            </g>
          </g>
          <g class="nyp-astro-l3-corona nyp-astro-corona-group">
            <circle cx="${cx}" cy="${cy}" r="68" fill="none" stroke="url(#${idPfx}-c-halo)" stroke-width="24" opacity="0.22"/>
            <circle cx="${cx}" cy="${cy}" r="68" fill="none" stroke="url(#${idPfx}-c-halo)" stroke-width="14" opacity="0.38"/>
            <circle cx="${cx}" cy="${cy}" r="68" fill="none" stroke="url(#${idPfx}-c-core)" stroke-width="7.2" opacity="0.58"/>
            <circle cx="${cx}" cy="${cy}" r="68" fill="none" stroke="url(#${idPfx}-c-core)" stroke-width="3.2"/>
            <path d="M 49.3 125.0 A 68 68 0 0 1 148.0 45.1" fill="none" stroke="url(#${idPfx}-c-arc)" stroke-width="1.8" stroke-linecap="round"/>
            <circle cx="65.9" cy="55.9" r="2.2" fill="#FFF6D6" opacity="0.94"/>
          </g>
          <g class="nyp-astro-l3b-compass">
            <circle cx="${cx}" cy="${cy}" r="66" fill="rgba(7,12,28,0.50)"/>
            <circle class="nyp-astro-inner-ring" cx="${cx}" cy="${cy}" r="60" fill="none" stroke="rgba(232,202,140,0.40)" stroke-width="0.7"/>
            <circle cx="${cx}" cy="${cy}" r="55.5" fill="none" stroke="rgba(232,202,140,0.22)" stroke-width="3.2" stroke-dasharray="0.6 3.76"/>
            <circle class="nyp-astro-inner-ring" cx="${cx}" cy="${cy}" r="51" fill="none" stroke="rgba(226,194,133,0.32)" stroke-width="0.6"/>
            <circle cx="74.8" cy="64.8" r="1.15" fill="#F6E3B4" opacity="0.72"/>
            <circle cx="153.2" cy="64.8" r="1.15" fill="#F6E3B4" opacity="0.72"/>
            <circle cx="153.2" cy="143.2" r="1.15" fill="#F6E3B4" opacity="0.68"/>
            <circle cx="74.8" cy="143.2" r="1.15" fill="#6FE8CD" opacity="0.68"/>
            <line x1="${cx}" y1="38" x2="${cx}" y2="170" stroke="rgba(226,194,133,0.20)" stroke-width="0.6"/>
            <line x1="48" y1="${cy}" x2="180" y2="${cy}" stroke="rgba(226,194,133,0.20)" stroke-width="0.6"/>
          </g>
          <g class="nyp-astro-l4-ziwei">
            <polygon class="nyp-astro-ziwei-bg" points="${cx},56 162,${cy} ${cx},152 66,${cy}" fill="url(#${idPfx}-ziwei)" stroke="#7684F4" stroke-width="1.35" stroke-linejoin="round"/>
            <polygon points="${cx},56 120.2,67.4 ${cx},64.6 107.8,67.4" fill="#8C9AFF" opacity="0.48"/>
            <polygon points="162,${cy} 150.6,110.2 153.4,${cy} 150.6,97.8" fill="#8C9AFF" opacity="0.44"/>
            <polygon points="${cx},152 120.2,140.6 ${cx},143.4 107.8,140.6" fill="#8C9AFF" opacity="0.46"/>
            <polygon points="66,${cy} 77.4,110.2 74.6,${cy} 77.4,97.8" fill="#8C9AFF" opacity="0.44"/>
            <polygon points="${cx},59 159,${cy} ${cx},149 69,${cy}" fill="none" stroke="rgba(140,154,255,0.28)" stroke-width="0.65" stroke-linejoin="round"/>
          </g>
          <g class="nyp-astro-l5-data">
            <line x1="${cx}" y1="59" x2="${cx}" y2="149" stroke="rgba(226,194,133,0.24)" stroke-width="0.65"/>
            <line x1="69" y1="${cy}" x2="159" y2="${cy}" stroke="rgba(226,194,133,0.24)" stroke-width="0.65"/>
            <circle cx="${cx}" cy="${cy}" r="${rMax}" fill="none" stroke="rgba(226,194,133,0.28)" stroke-width="0.6"/>
            <polygon class="nyp-astro-ref-diamond" points="${cx},${+(cy - refR).toFixed(1)} ${+(cx + refR).toFixed(1)},${cy} ${cx},${+(cy + refR).toFixed(1)} ${+(cx - refR).toFixed(1)},${cy}" fill="rgba(92,103,214,0.16)" stroke="rgba(246,227,180,0.40)" stroke-width="0.7" stroke-linejoin="round"/>
            <polygon class="nyp-astro-data-poly" points="${cx},${topY} ${rightX},${cy} ${cx},${bottomY} ${leftX},${cy}" fill="url(#${idPfx}-radar)" stroke="${gold}" stroke-width="1.45" stroke-linejoin="round"/>
            <circle cx="${cx}" cy="${topY}" r="3.2" fill="${gold}" opacity="0.26"/>
            <circle cx="${rightX}" cy="${cy}" r="3.2" fill="${gold}" opacity="0.26"/>
            <circle cx="${cx}" cy="${bottomY}" r="3.2" fill="${jade}" opacity="0.26"/>
            <circle cx="${leftX}" cy="${cy}" r="3.2" fill="${jade}" opacity="0.26"/>
            <circle cx="${cx}" cy="${topY}" r="2.0" fill="#FFF3C8" stroke="#141B38" stroke-width="0.65"/>
            <circle cx="${rightX}" cy="${cy}" r="2.0" fill="#FFF3C8" stroke="#141B38" stroke-width="0.65"/>
            <circle cx="${cx}" cy="${bottomY}" r="2.0" fill="${jade}" stroke="#141B38" stroke-width="0.65"/>
            <circle cx="${leftX}" cy="${cy}" r="2.0" fill="${jade}" stroke="#141B38" stroke-width="0.65"/>
            <circle cx="${cx}" cy="${cy}" r="1.9" fill="#FFF5D4"/>
          </g>
        </svg>
        <span class="nyp-astro-plaque is-top">${esc(powerStr)}</span>
        <span class="nyp-astro-plaque is-left${isIgnoreSup || rawCrossDelta > 0 ? ' is-vision-on' : ' is-vision-off'}">${esc(visionText)}</span>
        <span class="nyp-astro-plaque is-right">${esc(slotStr)}</span>
        <span class="nyp-astro-plaque is-bottom">${esc(cultStr)}</span>
      </div>
    </div>
    <div class="nyp-astro-formula-line" title="天道有效 DC 五段拆解：境界 + 功法(最高非未入门) + 灵根(品阶优先) + 同阶外物(上限+3) + 主动气运槽(+15封顶)">
      ${formulaParts}
    </div>
    <div class="nyp-astro-rule-bar">
      <div class="nyp-astro-rule-ladder">Δ0~3 双向交锋 · Δ4~14 同阶压制 · Δ15~29 大境界压制 · Δ≥30 绝对湮灭</div>
      <div class="nyp-astro-rule-burst">${esc(burstNotes.join(' · '))}</div>
    </div>
  </div>`;
}

export function renderSymmetricDaoBodyCabin(heroGender, qiyunMap, openState = true, esc = escapeNypHtml, opts = {}) {
  if (!qiyunMap || typeof qiyunMap !== 'object') return '';
  const hg = String(heroGender || '').trim();
  const isFemale = /女|坤|雌|female/i.test(hg) && !/男/.test(hg);
  const targetSet = isFemale ? KUNZE_SELF_BODY_NAMES : QIANYUAN_SELF_BODY_NAMES;
  const rawSuperseded =
    opts && opts.supersededUserFortunes !== undefined
      ? opts.supersededUserFortunes
      : resolveSupersededFortuneSets({ 主角: { 气运: qiyunMap, 性别: heroGender } }, opts).supersededUserFortunes;
  const supersededSet =
    rawSuperseded instanceof Set
      ? rawSuperseded
      : Array.isArray(rawSuperseded)
        ? new Set(rawSuperseded.map((s) => String(s || '').trim()).filter(Boolean))
        : new Set();
  const entries = [];

  for (const [name, q] of Object.entries(qiyunMap)) {
    if (!name || name.startsWith('$') || !q || typeof q !== 'object') continue;
    if (supersededSet.has(name)) continue;
    const desc = String(q.效果 || '').trim();
    const isHit = targetSet.has(name) || (isFemale && /[（(]M[)）]/i.test(`${name} ${desc}`));
    if (!isHit) continue;
    const useState = String(q.使用状态 || '常驻').trim() || '常驻';
    const supState = String(q.压制状态 || '正常').trim() || '正常';
    const isSup = /压制|封印|受损|失效|禁锢/.test(supState) || /耗尽|失效|封印/.test(useState);
    let subdomain = isFemale ? '受动共鸣' : '纯阳圣体';
    if (isFemale) {
      if (/淫纹|烙印|刻印|图腾|奴隶印记|低贱之证/.test(name)) subdomain = '灵纹烙印';
      else if (/名器|炉鼎|媚骨|魅魔|后庭|口技|万花筒|榨精|化鼎/.test(name)) subdomain = '名器炉鼎';
      else if (/子宫|受孕|魔胎|乳香|喷水|潮吹|发情|敏感|精液成瘾|扩孔|扶她|触手/.test(name + desc.slice(0, 20))) subdomain = '躯体异变';
    } else {
      if (/采补|掠夺|化阳|双修|炉鼎/.test(name + desc.slice(0, 20))) subdomain = '采补权柄';
      else if (/龙阳|巨物|金枪|阳元|精血/.test(name + desc.slice(0, 20))) subdomain = '龙阳本源';
      else if (/霸|威压|臣服|征服/.test(name + desc.slice(0, 20))) subdomain = '霸道异象';
    }
    const sents = desc.replace(/^[（(]M[)）]\s*/, '').split(/[。！？；\n]+/).map((s) => s.trim()).filter(Boolean);
    const trig = sents[0] || (isFemale ? '随坤泽躯体本源常驻共鸣' : '随乾元纯阳本源常驻运转');
    const rest = sents.slice(1).join('；');
    entries.push({ name, subdomain, useState, supState, isSup, trig, rest });
  }
  if (entries.length === 0) return '';

  const pfx = isFemale ? 'nyp-kunze' : 'nyp-qianyuan';
  const title = isFemale ? '坤泽道体 · 灵纹与躯体状态' : '乾元道体 · 纯阳本源与双修权柄';
  const secLbl = isFemale ? '体征法则' : '权柄法则';
  const activeCount = entries.filter((e) => !e.isSup).length;
  const counts = {};
  for (const e of entries) counts[e.subdomain] = (counts[e.subdomain] || 0) + 1;
  const subMeta = Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(' · ');

  const rows = entries.map((e) => `<div class="${pfx}-item${e.isSup ? ' is-suppressed' : ''}">
    <div class="${pfx}-item-top">
      <strong class="${pfx}-item-name">${esc(e.name)}</strong>
      <div class="${pfx}-item-meta"><span>${esc(e.subdomain)}</span><span>·</span><span>${esc(e.useState)}</span>${e.isSup ? `<span class="${pfx}-sup-tag">[${esc(e.supState !== '正常' ? e.supState : e.useState)}]</span>` : ''}</div>
    </div>
    <div class="${pfx}-clause"><span class="${pfx}-lbl">触发灵机</span><span>${esc(e.trig)}</span></div>
    ${e.rest ? `<div class="${pfx}-clause"><span class="${pfx}-lbl">${secLbl}</span><span>${esc(e.rest)}</span></div>` : ''}
  </div>`).join('');

  return `<details class="${pfx}-cabin"${openState !== false ? ' open' : ''}>
    <summary class="${pfx}-sum">
      <div class="${pfx}-sum-left"><span class="${pfx}-title">${title}</span><span class="${pfx}-submeta">${esc(subMeta)}</span></div>
      <div class="${pfx}-sum-right"><span class="${pfx}-count">活跃 ${activeCount} / 共 ${entries.length} 项</span><span class="nyp-qy-chev">▾</span></div>
    </summary>
    <div class="${pfx}-body">${rows}</div>
  </details>`;
}

export function isCrestPlaceholderSrc(src) {
  const s = String(src || '').trim();
  if (!s) return true;
  if (/^(?:none|null|undefined|about:blank)$/i.test(s)) return true;
  if (/^data:image\/svg\+xml/i.test(s) && s.includes('nyp-crest-svg')) return true;
  return false;
}

export function buildXianxiaCrestSvgDataUri(name, _realm = '') {
  const seal = extractSealChar(name, '道');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" data-nyp-crest="nyp-crest-svg" viewBox="0 0 240 240">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#172c28"/><stop offset="100%" stop-color="#0d1917"/>
      </linearGradient>
    </defs>
    <rect width="240" height="240" fill="url(#g)"/>
    <circle cx="120" cy="120" r="84" fill="none" stroke="rgba(226,194,133,0.38)" stroke-width="2"/>
    <circle cx="120" cy="120" r="70" fill="rgba(226,194,133,0.06)" stroke="rgba(90,210,186,0.26)" stroke-width="1.2" stroke-dasharray="5 4"/>
    <text x="120" y="122" text-anchor="middle" dominant-baseline="central" fill="#E2C285" font-family="Noto Serif SC, Songti SC, STKaiti, serif" font-size="94" font-weight="700">${escapeNypHtml(seal)}</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/**
 * Pure geometry calculator for desktop bidirectional L1 <-> L2 shared-element portrait FLIP morphing.
 *
 * Uses continuous true outer-container geometry interpolation (translate3d + width/height + 4-corner border-radius)
 * inside a `contain: strict` proxy with dual-layer pure-Alpha feathering (`fillOpacity: 0 <-> 1`):
 *  - Zero frame-1 square guillotine chop or mid-flight horizontal chest cut
 *  - Aligns L2 endpoint precisely to the inner avatar image box (accounting for 1.5px button border inset)
 *    while preserving `outerRingRect` for the golden ring overlay
 *  - Inherits 4-corner L1 border-radius (e.g. Left card right-side corners `0px 9px 9px 0px`)
 *  - Inherits and interpolates real computed `object-position` (`--nyp-art-focus`)
 *  - Gracefully degrades when source card is clipped < 75% by the L1 scroll viewport
 */
export function computePortraitFlipGeometry(l1Rect, l2Rect, opts = {}) {
  const invalid = { valid: false, reason: 'invalid-rect' };
  if (!l1Rect || !l2Rect) return invalid;

  const w1 = Number(l1Rect.width);
  const h1 = Number(l1Rect.height);
  const x1 = Number(l1Rect.left);
  const y1 = Number(l1Rect.top);
  const w2Outer = Number(l2Rect.width);
  const h2Outer = Number(l2Rect.height);
  const x2Outer = Number(l2Rect.left);
  const y2Outer = Number(l2Rect.top);

  if (
    !Number.isFinite(w1) || !Number.isFinite(h1) || !Number.isFinite(x1) || !Number.isFinite(y1) ||
    !Number.isFinite(w2Outer) || !Number.isFinite(h2Outer) || !Number.isFinite(x2Outer) || !Number.isFinite(y2Outer)
  ) {
    return invalid;
  }
  if (w1 < 16 || h1 < 16 || w2Outer < 16 || h2Outer < 16) {
    return { valid: false, reason: 'rect-too-small' };
  }

  const paneW = Number(opts.paneWidth);
  const paneH = Number(opts.paneHeight);
  if (Number.isFinite(paneW) && Number.isFinite(paneH)) {
    if (paneW < 120 || paneH < 120) {
      return { valid: false, reason: 'pane-collapsed' };
    }
    const intersectsPane = (x, y, w, h) =>
      x + w > 4 && x < paneW - 4 && y + h > 4 && y < paneH - 4;
    if (!intersectsPane(x1, y1, w1, h1) || !intersectsPane(x2Outer, y2Outer, w2Outer, h2Outer)) {
      return { valid: false, reason: 'out-of-bounds' };
    }
  }

  const fmt = (n) => Number(n.toFixed(3));

  // Half-scroll clipping guard: relax floor to 35% so partially visible L1 cards (e.g. 3rd card ~67%) morph smoothly in-place with viewport clip-path interpolation
  let clipTop = 0;
  let clipBot = 0;
  if (opts.clipViewportRect) {
    const vpTop = Number(opts.clipViewportRect.top);
    const vpBot = Number.isFinite(Number(opts.clipViewportRect.bottom))
      ? Number(opts.clipViewportRect.bottom)
      : vpTop + Number(opts.clipViewportRect.height);
    if (Number.isFinite(vpTop) && Number.isFinite(vpBot) && vpBot > vpTop) {
      const visTop = Math.max(y1, vpTop);
      const visBot = Math.min(y1 + h1, vpBot);
      const visH = Math.max(0, visBot - visTop);
      const visibleRatio = visH / h1;
      const minRatio = Number.isFinite(Number(opts.minVisibleRatio))
        ? Math.max(0, Math.min(1, Number(opts.minVisibleRatio)))
        : 0.35;
      if (visibleRatio < minRatio) {
        return { valid: false, reason: 'clipped-by-scroll', visibleRatio: fmt(visibleRatio) };
      }
      clipTop = Math.max(0, vpTop - y1);
      clipBot = Math.max(0, y1 + h1 - vpBot);
    }
  }
  const hasViewportClip = clipTop > 0.5 || clipBot > 0.5;
  const l1ClipPath = hasViewportClip
    ? `inset(${fmt(clipTop)}px 0px ${fmt(clipBot)}px 0px)`
    : 'inset(0px 0px 0px 0px)';
  const l2ClipPath = 'inset(0px 0px 0px 0px)';

  // Resolve exact L2 inner image content box (deducting .nyp-circle-avatar-btn 1.5px border) to prevent 56px -> 53px handoff snap
  let x2 = x2Outer;
  let y2 = y2Outer;
  let w2 = w2Outer;
  let h2 = h2Outer;
  const imgRect = opts.l2ImgRect;
  if (
    imgRect &&
    Number.isFinite(Number(imgRect.left)) &&
    Number.isFinite(Number(imgRect.top)) &&
    Number.isFinite(Number(imgRect.width)) &&
    Number.isFinite(Number(imgRect.height)) &&
    Number(imgRect.width) >= 16 &&
    Number(imgRect.height) >= 16
  ) {
    x2 = Number(imgRect.left);
    y2 = Number(imgRect.top);
    w2 = Number(imgRect.width);
    h2 = Number(imgRect.height);
  } else if (Number.isFinite(Number(opts.l2BorderInset)) && Number(opts.l2BorderInset) > 0) {
    const inset = Math.min(Number(opts.l2BorderInset), Math.min(w2Outer, h2Outer) / 4);
    x2 = x2Outer + inset;
    y2 = y2Outer + inset;
    w2 = Math.max(16, w2Outer - inset * 2);
    h2 = Math.max(16, h2Outer - inset * 2);
  }

  const direction = opts.direction === 'l2-to-l1' ? 'l2-to-l1' : 'l1-to-l2';
  const side = opts.side === 'left' ? 'left' : 'right';

  // Dynamic percentage pebble border-radius (prevents mid-flight sharp square box collapse)
  let l1BorderRadius = '0% 0% 0% 0%';
  if (typeof opts.l1BorderRadius === 'string' && opts.l1BorderRadius.trim()) {
    l1BorderRadius = opts.l1BorderRadius.trim();
  } else {
    const r = Number.isFinite(Number(opts.l1Radius)) ? Math.max(0, Number(opts.l1Radius)) : 0;
    if (r > 0) {
      const rx = fmt(Math.min(50, (r / w1) * 100));
      const ry = fmt(Math.min(50, (r / h1) * 100));
      l1BorderRadius =
        side === 'left'
          ? `0% ${rx}% ${rx}% 0% / 0% ${ry}% ${ry}% 0%`
          : `${rx}% ${rx}% ${rx}% ${rx}% / ${ry}% ${ry}% ${ry}% ${ry}%`;
    }
  }

  const l2BorderRadius = l1BorderRadius.includes('/')
    ? '50% 50% 50% 50% / 50% 50% 50% 50%'
    : '50% 50% 50% 50%';
  const l1ObjectPosition = String(opts.l1ObjectPosition || '').trim() || 'center top';
  const l2ObjectPosition = String(opts.l2ObjectPosition || '').trim() || l1ObjectPosition;

  const l1State = {
    x: fmt(x1),
    y: fmt(y1),
    width: fmt(w1),
    height: fmt(h1),
    borderRadius: l1BorderRadius,
    transform: `translate3d(${fmt(x1)}px, ${fmt(y1)}px, 0)`,
    fillOpacity: 0,
    objectPosition: l1ObjectPosition,
    clipPath: l1ClipPath,
  };

  const l2State = {
    x: fmt(x2),
    y: fmt(y2),
    width: fmt(w2),
    height: fmt(h2),
    borderRadius: l2BorderRadius,
    transform: `translate3d(${fmt(x2)}px, ${fmt(y2)}px, 0)`,
    fillOpacity: 1,
    objectPosition: l2ObjectPosition,
    clipPath: l2ClipPath,
  };

  const outerRingRect = {
    left: fmt(x2Outer),
    top: fmt(y2Outer),
    width: fmt(w2Outer),
    height: fmt(h2Outer),
  };

  const fromState = direction === 'l1-to-l2' ? l1State : l2State;
  const toState = direction === 'l1-to-l2' ? l2State : l1State;

  return {
    valid: true,
    direction,
    side,
    l1State,
    l2State,
    outerRingRect,
    fromState,
    toState,
    fromTransform: fromState.transform,
    toTransform: toState.transform,
    fromWidth: fromState.width,
    toWidth: toState.width,
    fromHeight: fromState.height,
    toHeight: toState.height,
    fromBorderRadius: fromState.borderRadius,
    toBorderRadius: toState.borderRadius,
    fromFillOpacity: fromState.fillOpacity,
    toFillOpacity: toState.fillOpacity,
    fromObjectPosition: fromState.objectPosition,
    toObjectPosition: toState.objectPosition,
    hasViewportClip,
    fromClipPath: fromState.clipPath,
    toClipPath: toState.clipPath,
  };
}

/**
 * Verbatim v0.28 Keep-Alive L1/L2 + Shared-Element FLIP + Vision/System Micro-Tabs + Instant Filter Controller.
 * Zero chat-input box interactions.
 */
export function bindDualPaneInteractions(root, callbacks = {}) {
  if (!root) return;
  const wrap = root.querySelector('.nyp-wrap');
  const stage = root.querySelector('.nyp-stage');
  if (!stage || stage.dataset.nypDualBound === '1') return;
  stage.dataset.nypDualBound = '1';

  const leftPane = stage.querySelector('.nyp-pane-left');
  const rightPane = stage.querySelector('.nyp-pane-right');
  const leftL1 = leftPane?.querySelector('.nyp-layer-l1');
  const leftL2 = leftPane?.querySelector('.nyp-layer-l2');
  const rightL1 = rightPane?.querySelector('.nyp-layer-l1');
  const rightL2 = rightPane?.querySelector('.nyp-layer-l2');
  const backdrop = stage.querySelector('.nyp-drawer-backdrop');

  let reduceMotion = false;
  const isReducedMotion = () => {
    try {
      return Boolean(globalThis.window?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
    } catch {
      warnOnce('无法读取减少动态效果偏好，沿用初始值');
      return reduceMotion;
    }
  };
  reduceMotion = isReducedMotion();

  const animSeq = { left: 0, right: 0 };
  const flipState = {
    left: { token: 0, proxy: null, ringEl: null, timer: null, fadeTimer: null, fadeRaf: 0, raf1: 0, raf2: 0, onEnd: null, fromEl: null, toEl: null, landingRow: null, landingTimer: null },
    right: { token: 0, proxy: null, ringEl: null, timer: null, fadeTimer: null, fadeRaf: 0, raf1: 0, raf2: 0, onEnd: null, fromEl: null, toEl: null, landingRow: null, landingTimer: null },
  };
  let syncRightRailFn = () => {};

  const isNarrowMobile = () => Boolean(wrap && wrap.classList.contains('is-mobile-mode'));

  const clearFlip = (side) => {
    const st = flipState[side];
    if (!st) return;
    st.token++;
    if (st.raf1 && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(st.raf1);
      st.raf1 = 0;
    }
    if (st.raf2 && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(st.raf2);
      st.raf2 = 0;
    }
    if (st.fadeRaf && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(st.fadeRaf);
      st.fadeRaf = 0;
    }
    if (st.timer) { clearTimeout(st.timer); st.timer = null; }
    if (st.fadeTimer) { clearTimeout(st.fadeTimer); st.fadeTimer = null; }
    if (st.landingTimer) { clearTimeout(st.landingTimer); st.landingTimer = null; }
    if (st.landingRow) { st.landingRow.classList.remove('is-flip-landing'); st.landingRow = null; }
    if (st.proxy && st.onEnd) {
      try {
        st.proxy.removeEventListener('transitionend', st.onEnd);
      } catch (err) {
        console.warn('[DaoyuanMysticEye][DualPaneCore] clearFlip transitionend cleanup failed:', err);
      }
    }
    st.onEnd = null;
    if (st.proxy?.parentNode) st.proxy.parentNode.removeChild(st.proxy);
    st.proxy = null;
    if (st.ringEl?.parentNode) st.ringEl.parentNode.removeChild(st.ringEl);
    st.ringEl = null;
    if (st.fromEl) { st.fromEl.classList.remove('nyp-flip-hidden'); st.fromEl = null; }
    if (st.toEl) { st.toEl.classList.remove('nyp-flip-hidden'); st.toEl = null; }
  };

  const getTranslateYOffset = (el) => {
    if (!el || typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') return 0;
    try {
      const tr = window.getComputedStyle(el).transform;
      if (!tr || tr === 'none') return 0;
      const m3d = tr.match(/^matrix3d\(([^)]+)\)$/);
      if (m3d) {
        const parts = m3d[1].split(',').map(Number);
        return Number.isFinite(parts[13]) ? parts[13] : 0;
      }
      const m2d = tr.match(/^matrix\(([^)]+)\)$/);
      if (m2d) {
        const parts = m2d[1].split(',').map(Number);
        return Number.isFinite(parts[5]) ? parts[5] : 0;
      }
    } catch { warnOnce('无法读取面板位移，按无偏移处理'); }
    return 0;
  };

  const getPaneRelRect = (paneEl, el, compensateLayerEl = null) => {
    if (!paneEl || !el) return null;
    const r = el.getBoundingClientRect();
    const pr = paneEl.getBoundingClientRect();
    if (!r || !pr || r.width < 12 || r.height < 12 || pr.width < 100 || pr.height < 100) return null;
    const ty = compensateLayerEl ? getTranslateYOffset(compensateLayerEl) : 0;
    const left = r.left - pr.left;
    const top = r.top - pr.top - ty;
    return {
      left,
      top,
      width: r.width,
      height: r.height,
      cx: left + r.width / 2,
      cy: top + r.height / 2,
      paneWidth: pr.width,
      paneHeight: pr.height,
    };
  };

  const warmDecodeHeadPortraits = (containerEl) => {
    if (!containerEl) return;
    containerEl.querySelectorAll('img.nyp-head-art-img, img.nyp-circle-avatar-img').forEach((img) => {
      if (typeof img.decode === 'function') {
        img.decode().catch(() => {});
      }
    });
  };

  const readComputedObjectPosition = (imgEl) => {
    if (!imgEl) return 'center top';
    try {
      const inlinePos = String(imgEl.style?.objectPosition || '').trim();
      if (inlinePos) return inlinePos;
      if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
        const cs = window.getComputedStyle(imgEl);
        const computedPos = String(cs?.objectPosition || '').trim();
        if (computedPos) return computedPos;
        const customFocus = String(cs?.getPropertyValue('--nyp-art-focus') || '').trim();
        if (customFocus) return customFocus;
      }
    } catch { warnOnce('无法读取立绘焦点，沿用默认位置'); }
    return 'center top';
  };

  const isLeftRowFullPoster = (rowEl) => Boolean(rowEl?.closest?.('.nyp-left-l1-wrap[data-visible-chars="1"]'));

  const resolveLeftRowRightRadius = (rowEl, artBoxEl = null) => {
    const fullPoster = isLeftRowFullPoster(rowEl);
    const boxEl = artBoxEl || rowEl?.querySelector?.('.nyp-char-art-box') || rowEl;
    const rect = boxEl?.getBoundingClientRect?.();
    const bw = rect && Number(rect.width) > 16 ? Number(rect.width) : 0;
    const bh = rect && Number(rect.height) > 16 ? Number(rect.height) : 0;
    const toPct = (px, dim) => {
      if (!(dim > 0) || !(px > 0)) return 0;
      return Number(Math.min(50, (px / dim) * 100).toFixed(3));
    };
    const buildDualAxis = (tl, tr, br, bl) => {
      if (!(bw > 0) || !(bh > 0)) {
        return fullPoster ? '3% 3% 3% 3% / 3% 3% 3% 3%' : '0% 3% 3% 0% / 0% 8% 8% 0%';
      }
      if (fullPoster) {
        return `${toPct(tl, bw)}% ${toPct(tr, bw)}% ${toPct(br, bw)}% ${toPct(bl, bw)}% / ${toPct(tl, bh)}% ${toPct(tr, bh)}% ${toPct(br, bh)}% ${toPct(bl, bh)}%`;
      }
      return `0% ${toPct(tr, bw)}% ${toPct(br, bw)}% 0% / 0% ${toPct(tr, bh)}% ${toPct(br, bh)}% 0%`;
    };
    if (!rowEl || typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') {
      return buildDualAxis(9, 9, 9, 9);
    }
    try {
      const cs = window.getComputedStyle(rowEl);
      const bTop = parseFloat(cs.borderTopWidth) || 1;
      const bBot = parseFloat(cs.borderBottomWidth) || 1;
      const tl = Math.max(0, (parseFloat(cs.borderTopLeftRadius) || 10) - bTop);
      const tr = Math.max(0, (parseFloat(cs.borderTopRightRadius) || 10) - bTop);
      const br = Math.max(0, (parseFloat(cs.borderBottomRightRadius) || 10) - bBot);
      const bl = Math.max(0, (parseFloat(cs.borderBottomLeftRadius) || 10) - bBot);
      return buildDualAxis(tl, tr, br, bl);
    } catch (err) {
      console.warn('[DaoyuanMysticEye][DualPaneCore] resolveLeftRowRightRadius fallback:', err);
      return buildDualAxis(9, 9, 9, 9);
    }
  };

  const runPortraitFlipMorph = ({
    pane,
    side,
    direction,
    fromEl,
    toEl,
    l2ImgEl = null,
    mediaSource,
    l1Radius = 0,
    l1BorderRadius = '',
    l1FullPoster = false,
    l1ObjectPosition = '',
    l2ObjectPosition = '',
    clipViewportRect = null,
    landingRowEl = null,
  }) => {
    if (!pane || !fromEl || !toEl) return false;
    if (isNarrowMobile() || isReducedMotion()) return false;
    if (typeof requestAnimationFrame !== 'function') return false;
    if (!mediaSource || mediaSource.kind !== 'image' || !mediaSource.src || isCrestPlaceholderSrc(mediaSource.src)) {
      return false;
    }

    const st = flipState[side];
    if (!st) return false;
    clearFlip(side);

    const fromRect = getPaneRelRect(pane, fromEl);
    const toRect = getPaneRelRect(pane, toEl);
    if (!fromRect || !toRect) return false;

    const l1Rect = direction === 'l1-to-l2' ? fromRect : toRect;
    const l2OuterEl = direction === 'l1-to-l2' ? toEl : fromEl;
    const l2Rect = direction === 'l1-to-l2' ? toRect : fromRect;
    const l2ImgRect = l2ImgEl ? getPaneRelRect(pane, l2ImgEl) : null;
    let l2BorderInset = 0;
    if (!l2ImgRect && l2OuterEl && typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
      try {
        l2BorderInset = parseFloat(window.getComputedStyle(l2OuterEl).borderLeftWidth) || 0;
      } catch (err) {
        console.warn('[DaoyuanMysticEye][DualPaneCore] l2BorderInset read failed:', err);
      }
    }

    const geom = computePortraitFlipGeometry(l1Rect, l2Rect, {
      direction,
      side,
      paneWidth: fromRect.paneWidth,
      paneHeight: fromRect.paneHeight,
      l1Radius,
      l1BorderRadius,
      l2ImgRect,
      l2BorderInset,
      l1ObjectPosition,
      l2ObjectPosition,
      clipViewportRect,
    });
    if (!geom.valid) return false;

    const doc = pane.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (!doc) return false;

    const token = ++st.token;
    const proxy = doc.createElement('div');
    proxy.className = 'nyp-flip-morph is-no-transition';
    proxy.setAttribute('aria-hidden', 'true');
    proxy.setAttribute('data-flip-side', side);
    proxy.setAttribute('data-flip-dir', direction);
    if (l1FullPoster) {
      proxy.setAttribute('data-flip-full', '1');
    }
    proxy.style.width = `${geom.fromWidth}px`;
    proxy.style.height = `${geom.fromHeight}px`;
    proxy.style.borderRadius = geom.fromBorderRadius;
    proxy.style.transform = geom.fromTransform;
    if (geom.hasViewportClip) {
      proxy.setAttribute('data-has-clip', '1');
      proxy.style.clipPath = geom.fromClipPath;
      proxy.style.webkitClipPath = geom.fromClipPath;
    }

    const stageEl = doc.createElement('div');
    stageEl.className = 'nyp-flip-morph-stage';

    const featheredWrap = doc.createElement('div');
    featheredWrap.className = 'nyp-flip-morph-feathered';

    const featheredImg = doc.createElement('img');
    featheredImg.className = 'nyp-flip-morph-img nyp-flip-morph-img-feathered';
    featheredImg.src = mediaSource.src;
    featheredImg.alt = '';
    featheredImg.decoding = 'sync';
    featheredImg.referrerPolicy = 'no-referrer';
    featheredImg.style.objectPosition = geom.fromObjectPosition;
    featheredWrap.appendChild(featheredImg);

    const unmaskedImg = doc.createElement('img');
    unmaskedImg.className = 'nyp-flip-morph-img nyp-flip-morph-unmasked';
    unmaskedImg.src = mediaSource.src;
    unmaskedImg.alt = '';
    unmaskedImg.decoding = 'sync';
    unmaskedImg.referrerPolicy = 'no-referrer';
    unmaskedImg.style.objectPosition = geom.fromObjectPosition;
    unmaskedImg.style.opacity = String(geom.fromFillOpacity);

    stageEl.appendChild(featheredWrap);
    stageEl.appendChild(unmaskedImg);
    proxy.appendChild(stageEl);

    let ringEl = null;
    if (direction === 'l1-to-l2') {
      ringEl = doc.createElement('div');
      ringEl.className = 'nyp-flip-morph-ring';
      ringEl.setAttribute('aria-hidden', 'true');
      ringEl.setAttribute('data-flip-side', side);
      ringEl.style.width = `${geom.outerRingRect.width}px`;
      ringEl.style.height = `${geom.outerRingRect.height}px`;
      ringEl.style.left = `${geom.outerRingRect.left}px`;
      ringEl.style.top = `${geom.outerRingRect.top}px`;
    }

    fromEl.classList.add('nyp-flip-hidden');
    toEl.classList.add('nyp-flip-hidden');
    if (landingRowEl && direction === 'l2-to-l1') {
      landingRowEl.classList.add('is-flip-landing');
      st.landingRow = landingRowEl;
    }
    st.fromEl = fromEl;
    st.toEl = toEl;
    st.proxy = proxy;
    st.ringEl = ringEl;

    pane.appendChild(proxy);
    if (ringEl) pane.appendChild(ringEl);

    const finalizeMorph = () => {
      if (st.token !== token) return;
      if (st.timer) { clearTimeout(st.timer); st.timer = null; }
      if (st.proxy && st.onEnd) {
        try {
          st.proxy.removeEventListener('transitionend', st.onEnd);
        } catch (err) {
          console.warn('[DaoyuanMysticEye][DualPaneCore] transitionend cleanup failed:', err);
        }
      }
      st.onEnd = null;
      // Same-stack atomic handoff: reveal real anchors and detach proxy synchronously (0-frame overlap, zero double-alpha edge flash)
      if (st.fromEl) { st.fromEl.classList.remove('nyp-flip-hidden'); st.fromEl = null; }
      if (st.toEl) { st.toEl.classList.remove('nyp-flip-hidden'); st.toEl = null; }
      if (st.ringEl?.parentNode) st.ringEl.parentNode.removeChild(st.ringEl);
      st.ringEl = null;
      if (st.proxy) {
        st.proxy.classList.remove('is-gliding');
        if (st.proxy.parentNode) st.proxy.parentNode.removeChild(st.proxy);
        st.proxy = null;
      }
      const landedRow = st.landingRow;
      if (landedRow) {
        if (st.landingTimer) { clearTimeout(st.landingTimer); st.landingTimer = null; }
        st.landingTimer = setTimeout(() => {
          st.landingTimer = null;
          if (st.landingRow === landedRow) {
            landedRow.classList.remove('is-flip-landing');
            st.landingRow = null;
          }
        }, 160);
      }
    };

    st.raf1 = requestAnimationFrame(() => {
      st.raf1 = 0;
      if (st.token !== token || !st.proxy) return;
      // Flush initial FLIP start box before enabling transition
      void st.proxy.offsetWidth;
      st.proxy.classList.remove('is-no-transition');
      st.raf2 = requestAnimationFrame(() => {
        st.raf2 = 0;
        if (st.token !== token || !st.proxy) return;
        st.proxy.classList.add('is-gliding');
        st.proxy.style.transform = geom.toTransform;
        st.proxy.style.width = `${geom.toWidth}px`;
        st.proxy.style.height = `${geom.toHeight}px`;
        st.proxy.style.borderRadius = geom.toBorderRadius;
        if (geom.hasViewportClip) {
          st.proxy.style.clipPath = geom.toClipPath;
          st.proxy.style.webkitClipPath = geom.toClipPath;
        }
        if (geom.toObjectPosition !== geom.fromObjectPosition) {
          featheredImg.style.objectPosition = geom.toObjectPosition;
          unmaskedImg.style.objectPosition = geom.toObjectPosition;
        }
        unmaskedImg.style.opacity = String(geom.toFillOpacity);
        if (st.ringEl && direction === 'l1-to-l2') {
          st.ringEl.classList.add('is-visible');
        }
        st.onEnd = (ev) => {
          if (
            ev.target === st.proxy &&
            (ev.propertyName === 'transform' || ev.propertyName === 'width')
          ) {
            finalizeMorph();
          }
        };
        st.proxy.addEventListener('transitionend', st.onEnd);
        st.timer = setTimeout(finalizeMorph, 335);
      });
    });

    return true;
  };

  const cancelLayerTransition = (layerEl) => {
    if (!layerEl) return;
    if (layerEl._nypRaf1 && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(layerEl._nypRaf1);
      layerEl._nypRaf1 = 0;
    }
    if (layerEl._nypRaf2 && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(layerEl._nypRaf2);
      layerEl._nypRaf2 = 0;
    }
    if (layerEl._nypHideTimer) { clearTimeout(layerEl._nypHideTimer); layerEl._nypHideTimer = null; }
    if (layerEl._nypOnEnd) { layerEl.removeEventListener('transitionend', layerEl._nypOnEnd); layerEl._nypOnEnd = null; }
  };

  const applyLayerState = (layerEl, active, side, seq, immediate) => {
    if (!layerEl) return;
    cancelLayerTransition(layerEl);

    const useRaf = !immediate && !reduceMotion && typeof requestAnimationFrame === 'function';

    if (active) {
      layerEl.classList.remove('is-leaving');
      layerEl.style.visibility = 'visible';
      layerEl.style.pointerEvents = 'auto';
      if (!useRaf) {
        layerEl.classList.remove('is-entering', 'is-animating');
        layerEl.classList.add('is-active');
        return;
      }
      if (layerEl.classList.contains('is-active')) {
        layerEl.classList.remove('is-entering', 'is-animating');
        return;
      }
      layerEl.classList.add('is-entering', 'is-animating');
      layerEl._nypRaf1 = requestAnimationFrame(() => {
        layerEl._nypRaf1 = 0;
        if (animSeq[side] !== seq) return;
        layerEl._nypRaf2 = requestAnimationFrame(() => {
          layerEl._nypRaf2 = 0;
          if (animSeq[side] !== seq) return;
          layerEl.classList.remove('is-entering');
          layerEl.classList.add('is-active');
          layerEl._nypHideTimer = setTimeout(() => {
            layerEl.classList.remove('is-animating');
            layerEl._nypHideTimer = null;
          }, 310);
        });
      });
      return;
    }

    layerEl.classList.remove('is-entering');
    if (!useRaf) {
      layerEl.classList.remove('is-active', 'is-leaving', 'is-animating');
      layerEl.style.visibility = 'hidden';
      layerEl.style.pointerEvents = 'none';
      return;
    }

    layerEl.style.pointerEvents = 'none';
    if (!layerEl.classList.contains('is-active')) {
      layerEl.classList.remove('is-leaving', 'is-animating');
      layerEl.style.visibility = 'hidden';
      return;
    }

    layerEl.classList.add('is-animating', 'is-leaving');
    const finalizeHide = () => {
      if (animSeq[side] !== seq || layerEl.classList.contains('is-active')) return;
      cancelLayerTransition(layerEl);
      layerEl.style.visibility = 'hidden';
      layerEl.style.pointerEvents = 'none';
      layerEl.classList.remove('is-animating', 'is-leaving');
    };

    layerEl._nypRaf1 = requestAnimationFrame(() => {
      layerEl._nypRaf1 = 0;
      if (animSeq[side] !== seq) return;
      layerEl._nypRaf2 = requestAnimationFrame(() => {
        layerEl._nypRaf2 = 0;
        if (animSeq[side] !== seq) return;
        layerEl.classList.remove('is-active');
        layerEl._nypOnEnd = (ev) => { if (ev.target === layerEl) finalizeHide(); };
        layerEl.addEventListener('transitionend', layerEl._nypOnEnd);
        layerEl._nypHideTimer = setTimeout(finalizeHide, 310);
      });
    });
  };

  const syncStageClasses = () => {
    const leftOpen = Boolean(leftPane?.classList.contains('is-left-open'));
    const rightOpen = Boolean(rightPane?.classList.contains('is-right-open'));
    stage.classList.toggle('has-left-open', leftOpen);
    stage.classList.toggle('has-right-open', rightOpen);
    const rightUserL1Btn = rightPane?.querySelector('.nyp-user-l1');
    if (rightUserL1Btn) {
      const isolateRightL1 = !isNarrowMobile() && rightOpen;
      rightUserL1Btn.tabIndex = isolateRightL1 ? -1 : 0;
      if (isolateRightL1) {
        rightUserL1Btn.setAttribute('aria-hidden', 'true');
      } else {
        rightUserL1Btn.removeAttribute('aria-hidden');
      }
    }
    if (backdrop) {
      const show = isNarrowMobile() && (leftOpen || rightOpen);
      backdrop.classList.toggle('is-active', show);
      backdrop.style.visibility = show ? 'visible' : '';
    }
  };

  const railObservers = [];
  const pendingObserverRafs = new Set();

  const observeWithRafCoalescing = (targetEl, cb) => {
    if (!targetEl || typeof ResizeObserver === 'undefined') return;
    let rafId = 0;
    const ro = new ResizeObserver(() => {
      if (rafId) return;
      if (typeof requestAnimationFrame === 'function') {
        rafId = requestAnimationFrame(() => {
          pendingObserverRafs.delete(rafId);
          rafId = 0;
          cb();
        });
        pendingObserverRafs.add(rafId);
      } else {
        cb();
      }
    });
    ro.observe(targetEl);
    railObservers.push(ro);
  };

  const bindVerticalRail = (railEl, scrollEl) => {
    if (!railEl || !scrollEl) return () => {};
    const track = railEl.querySelector('.nyp-vrail-track');
    const thumb = railEl.querySelector('.nyp-vrail-thumb');
    const isLeftRail = railEl.classList.contains('nyp-vrail-left');
    const syncThumb = () => {
      if (!track || !thumb) return;
      const maxScroll = Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight);
      const trackH = track.clientHeight || 120;
      const isIdle = maxScroll <= 2;
      railEl.classList.toggle('is-idle', isIdle);
      if (isLeftRail) {
        const hideLeftRail = isNarrowMobile();
        railEl.classList.toggle('is-rail-hidden', hideLeftRail);
        scrollEl.classList.toggle('is-rail-hidden', hideLeftRail);
        leftL1?.classList.toggle('is-rail-hidden', hideLeftRail);
      }
      if (isIdle) {
        thumb.style.height = `${Math.max(40, Math.round(trackH * 0.36))}px`;
        thumb.style.transform = 'translate3d(0,0,0)';
        return;
      }
      const thumbH = Math.max(40, Math.min(trackH - 8, Math.round(trackH * (scrollEl.clientHeight / Math.max(1, scrollEl.scrollHeight)))));
      const travel = Math.max(1, trackH - thumbH);
      thumb.style.height = `${thumbH}px`;
      thumb.style.transform = `translate3d(0,${Math.round((scrollEl.scrollTop / maxScroll) * travel)}px,0)`;
    };
    scrollEl.addEventListener('scroll', syncThumb, { passive: true });
    railEl.querySelector('[data-rail-dir="up"]')?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      scrollEl.scrollBy({ top: -Math.max(110, Math.round(scrollEl.clientHeight * 0.65)), behavior: 'smooth' });
    });
    railEl.querySelector('[data-rail-dir="down"]')?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      scrollEl.scrollBy({ top: Math.max(110, Math.round(scrollEl.clientHeight * 0.65)), behavior: 'smooth' });
    });

    if (track) {
      const seekFromClientY = (clientY) => {
        const rect = track.getBoundingClientRect();
        if (!rect.height) return;
        const maxScroll = Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight);
        if (maxScroll <= 0) return;
        const ratio = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
        scrollEl.scrollTop = Math.round(ratio * maxScroll);
        syncThumb();
      };
      track.addEventListener('pointerdown', (ev) => {
        if (ev.button && ev.button !== 0) return;
        ev.stopPropagation();
        ev.preventDefault();
        railEl.classList.add('is-dragging');
        const captured = capturePointer(track, ev.pointerId);
        const target = captured ? track : track.ownerDocument?.defaultView || track;
        seekFromClientY(ev.clientY);
        const onMove = (me) => {
          if (me.pointerId === ev.pointerId) seekFromClientY(me.clientY);
        };
        const onEnd = (end) => {
          if (end.pointerId !== ev.pointerId) return;
          railEl.classList.remove('is-dragging');
          target.removeEventListener('pointermove', onMove);
          target.removeEventListener('pointerup', onEnd);
          target.removeEventListener('pointercancel', onEnd);
          track.removeEventListener('lostpointercapture', onEnd);
          if (captured) releasePointer(track, ev.pointerId);
        };
        target.addEventListener('pointermove', onMove);
        target.addEventListener('pointerup', onEnd);
        target.addEventListener('pointercancel', onEnd);
        if (captured) track.addEventListener('lostpointercapture', onEnd);
      });
    }

    observeWithRafCoalescing(scrollEl, syncThumb);

    syncThumb();
    return syncThumb;
  };

  const syncLeftVisibleCharsMode = () => {
    const leftScroll = leftPane?.querySelector('.nyp-left-l1-wrap');
    if (!leftScroll) return 0;
    let visibleCount = 0;
    leftScroll.querySelectorAll('.nyp-char-row').forEach((row) => {
      if (!row.classList.contains('is-presence-hidden')) visibleCount += 1;
    });
    const modeTag =
      visibleCount <= 0
        ? '0'
        : visibleCount === 1
          ? '1'
          : visibleCount === 2
            ? '2'
            : visibleCount === 3
              ? '3'
              : 'many';
    leftScroll.setAttribute('data-visible-chars', modeTag);
    return visibleCount;
  };

  syncLeftVisibleCharsMode();
  const syncLeftRail = bindVerticalRail(stage.querySelector('.nyp-vrail-left'), stage.querySelector('.nyp-left-l1-wrap'));
  const syncAllRails = () => { syncLeftVisibleCharsMode(); syncLeftRail(); syncRightRailFn(); };

  observeWithRafCoalescing(stage, syncAllRails);

  const bindAvatarAndImgEvents = (scope) => {
    scope.querySelectorAll('img[data-fallback-src], .nyp-head-art-img, .nyp-hud-bleed-img').forEach((imgEl) => {
      if (imgEl.dataset.nypImgBound === '1') return;
      imgEl.dataset.nypImgBound = '1';
      imgEl.addEventListener('error', () => {
        const curSrc = imgEl.getAttribute('src') || '';
        const charName = imgEl.getAttribute('data-char-name') || '';
        const isUser = imgEl.getAttribute('data-is-user') === '1';
        const lingxiForm = imgEl.getAttribute('data-lingxi-form') || '';
        const healed = callbacks.onPortraitError?.({ failedUrl: curSrc, charName, isUser, lingxiForm, imgEl });
        const fb = healed?.url || imgEl.getAttribute('data-fallback-src') || '';
        if (imgEl.classList.contains('nyp-head-art-img') || imgEl.classList.contains('nyp-hud-bleed-img')) {
          if (healed?.url && healed.sourceType !== 'fallback' && healed.url !== curSrc) {
            imgEl.setAttribute('src', healed.url);
          } else {
            imgEl.style.display = 'none';
          }
          return;
        }
        if (fb && curSrc !== fb) {
          imgEl.setAttribute('src', fb);
        }
        if (imgEl.classList.contains('nyp-char-art-img') && (!healed || healed.sourceType === 'fallback')) {
          imgEl.closest?.('.nyp-char-row')?.classList.add('is-no-art');
        }
      });
    });
    scope.querySelectorAll('.nyp-circle-avatar-btn').forEach((btn) => {
      if (btn.dataset.nypZoomBound === '1') return;
      btn.dataset.nypZoomBound = '1';
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const img = btn.querySelector('img');
        callbacks.onAvatarZoom?.({
          charName: btn.getAttribute('data-char-name') || '',
          isUser: btn.getAttribute('data-is-user') === '1',
          lingxiForm: btn.getAttribute('data-lingxi-form') || '',
          url: img?.getAttribute('src') || btn.getAttribute('data-portrait-url') || '',
          fallbackUrl: btn.getAttribute('data-fallback-url') || '',
          sourceLabel: btn.getAttribute('data-portrait-source') || '',
          title: btn.getAttribute('data-char-title') || '',
          sub: btn.getAttribute('data-char-sub') || '',
          lore: btn.getAttribute('data-char-lore') || '',
        });
      });
    });
  };

  const syncVisionTabShell = (shell) => {
    if (!shell) return;
    const tabBar = shell.querySelector('.nyp-vision-tabs');
    if (!tabBar) return;
    const maxScroll = Math.max(0, tabBar.scrollWidth - tabBar.clientWidth);
    const isOverflowing = maxScroll > 3;
    shell.classList.toggle('is-overflowing', isOverflowing);
    const prevBtn = shell.querySelector('[data-vtab-step="-1"]');
    const nextBtn = shell.querySelector('[data-vtab-step="1"]');
    if (prevBtn) prevBtn.disabled = !isOverflowing || tabBar.scrollLeft <= 2;
    if (nextBtn) nextBtn.disabled = !isOverflowing || tabBar.scrollLeft >= maxScroll - 2;
  };

  const syncAllVisionTabShells = () => {
    if (!leftL2) return;
    leftL2.querySelectorAll('.nyp-vision-tabs-shell').forEach((shell) => syncVisionTabShell(shell));
  };

  const bindLeftL2Events = () => {
    if (!leftL2 || leftL2.dataset.nypL2EventsBound === '1') return;
    leftL2.dataset.nypL2EventsBound = '1';
    bindAvatarAndImgEvents(leftL2);
    leftL2.querySelectorAll('.nyp-rail-item[data-char-key]').forEach((item) => {
      item.addEventListener('click', () => openLeftChar(item.getAttribute('data-char-key') || '', null));
    });
    leftL2.querySelectorAll('[data-nyp-left-back]').forEach((btn) => {
      btn.addEventListener('click', (ev) => { ev.stopPropagation(); closeLeftChar(); });
    });
    leftL2.querySelectorAll('.nyp-char-detail-view').forEach((view) => {
      const charName = view.getAttribute('data-char-name') || '';
      const tabShell = view.querySelector('.nyp-vision-tabs-shell');
      const tabBar = view.querySelector('.nyp-vision-tabs');

      const activateVisionTab = (rawTargetId, activateOpts = {}) => {
        if (!rawTargetId) return false;
        const normalizedTargetId = normalizeExternalVisionTabId(rawTargetId);
        const targetWidgetId = extractExternalWidgetIdFromVisionTab(rawTargetId);
        const tabBtns = Array.from(view.querySelectorAll('.nyp-vision-tab[data-vision-module]'));
        let matchedId = '';
        let activeTabEl = null;
        for (const b of tabBtns) {
          const modId = b.getAttribute('data-vision-module') || '';
          const wid = b.getAttribute('data-l2-widget-id') || '';
          if (
            modId === rawTargetId ||
            modId === normalizedTargetId ||
            (targetWidgetId && wid === targetWidgetId)
          ) {
            matchedId = modId;
            activeTabEl = b;
            break;
          }
        }
        // Handle solo-panel views (data-vision-count="1" without tab bar buttons)
        if (!matchedId && tabBtns.length === 0) {
          const soloPanel = view.querySelector('.nyp-vision-panel[data-vision-panel]');
          if (soloPanel) {
            const pId = soloPanel.getAttribute('data-vision-panel') || '';
            const pWid = soloPanel.getAttribute('data-l2-widget-panel') || '';
            if (
              pId === rawTargetId ||
              pId === normalizedTargetId ||
              (targetWidgetId && pWid === targetWidgetId)
            ) {
              matchedId = pId;
            }
          }
        }
        if (!matchedId) return false;

        view.setAttribute('data-active-vision', matchedId);
        tabBtns.forEach((b) => {
          const match = b === activeTabEl;
          b.classList.toggle('is-active', match);
          b.setAttribute('aria-selected', match ? 'true' : 'false');
        });
        view.querySelectorAll('.nyp-vision-panel[data-vision-panel]').forEach((p) => {
          const pId = p.getAttribute('data-vision-panel') || '';
          const pWid = p.getAttribute('data-l2-widget-panel') || '';
          const match = pId === matchedId || (targetWidgetId && pWid === targetWidgetId);
          p.classList.toggle('is-active', match);
        });
        if (activeTabEl && tabBar && tabBar.scrollWidth > tabBar.clientWidth) {
          const tLeft = activeTabEl.offsetLeft;
          const tRight = tLeft + activeTabEl.offsetWidth;
          if (tLeft < tabBar.scrollLeft) {
            tabBar.scrollLeft = Math.max(0, tLeft - 8);
          } else if (tRight > tabBar.scrollLeft + tabBar.clientWidth) {
            tabBar.scrollLeft = tRight - tabBar.clientWidth + 8;
          }
        }
        syncVisionTabShell(tabShell);
        if (!activateOpts?.silent) {
          callbacks.onVisionTabChange?.(charName, matchedId);
        }
        return true;
      };
      view.__nypActivateVisionTab = activateVisionTab;

      view.querySelectorAll('.nyp-vision-tab[data-vision-module]').forEach((tabBtn) => {
        tabBtn.addEventListener('click', (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          activateVisionTab(tabBtn.getAttribute('data-vision-module') || '');
        });
      });

      if (tabShell && tabBar) {
        tabShell.querySelectorAll('[data-vtab-step]').forEach((stepBtn) => {
          stepBtn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            const dir = Number(stepBtn.getAttribute('data-vtab-step')) || 1;
            const stepPx = Math.max(96, Math.round((tabBar.clientWidth || 180) * 0.65));
            tabBar.scrollBy({ left: dir * stepPx, behavior: reduceMotion ? 'auto' : 'smooth' });
            setTimeout(() => syncVisionTabShell(tabShell), 140);
          });
        });
        tabBar.addEventListener('scroll', () => syncVisionTabShell(tabShell), { passive: true });
        observeWithRafCoalescing(tabBar, () => syncVisionTabShell(tabShell));
      }

      if (tabBar && tabBar.dataset.nypWheelBound !== '1') {
        tabBar.dataset.nypWheelBound = '1';
        tabBar.addEventListener('wheel', (ev) => {
          if (tabBar.scrollWidth <= tabBar.clientWidth) return;
          if (Math.abs(ev.deltaY) > Math.abs(ev.deltaX)) {
            ev.preventDefault();
            tabBar.scrollLeft += ev.deltaY;
            syncVisionTabShell(tabShell);
          }
        }, { passive: false });
      }
    });
    leftL2.querySelectorAll('.nyp-orbit-quote, .nyp-orbit-quote-only, .nyp-desc').forEach((qEl) => {
      qEl.addEventListener('click', (ev) => { ev.stopPropagation(); qEl.classList.toggle('is-expanded'); });
    });
    leftL2.querySelectorAll('.nyp-sub-seg.is-slim-strip').forEach((stripEl) => {
      const toggleStripExpanded = (ev) => {
        if (ev.target && typeof ev.target.closest === 'function') {
          if (ev.target.closest('button, a, input, select, textarea')) return;
        }
        ev.stopPropagation();
        const nextExpanded = stripEl.classList.toggle('is-text-expanded');
        stripEl.setAttribute('aria-expanded', nextExpanded ? 'true' : 'false');
      };
      stripEl.addEventListener('click', toggleStripExpanded);
      stripEl.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          toggleStripExpanded(ev);
        }
      });
    });
    setTimeout(syncAllVisionTabShells, 40);
  };

  const bindRightL2Events = () => {
    if (!rightL2 || rightL2.dataset.nypL2EventsBound === '1') return;
    rightL2.dataset.nypL2EventsBound = '1';
    bindAvatarAndImgEvents(rightL2);
    rightL2.querySelectorAll('[data-nyp-right-back]').forEach((btn) => {
      btn.addEventListener('click', (ev) => { ev.stopPropagation(); closeRightUser(); });
    });
    const scrollEl = rightL2.querySelector('.nyp-user-l2-scroll');
    const filterBtns = rightL2.querySelectorAll('.nyp-qy-filter-btn[data-qy-filter]');
    const ALL_DETAILS_SEL =
      '.nyp-qy-acc, .nyp-qianyuan-cabin, .nyp-kunze-cabin, details.nyp-sys-cabin, .nyp-l2-subfold';

    const getPrimaryDetails = () =>
      Array.from(
        rightL2.querySelectorAll(
          '.nyp-qy-acc:not(.is-filtered-out), .nyp-qianyuan-cabin, .nyp-kunze-cabin, details.nyp-sys-cabin'
        )
      );

    const syncCollapseAllBtnState = () => {
      const openCount = getPrimaryDetails().filter((det) => det.open).length;
      const mode = openCount > 0 ? 'collapse' : 'expand';
      rightL2.querySelectorAll('[data-qy-act="collapse-all"]').forEach((btn) => {
        btn.setAttribute('data-collapse-mode', mode);
        btn.textContent = mode === 'collapse' ? '一键收起' : '一键展开';
        btn.setAttribute('title', mode === 'collapse' ? '一键收起当前所有展开栏' : '一键展开当前可见气运与核心法舱');
      });
    };

    filterBtns.forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const mode = btn.getAttribute('data-qy-filter') || 'all';
        filterBtns.forEach((b) => b.classList.toggle('is-active', b === btn));
        rightL2.querySelectorAll('.nyp-qy-acc[data-qy-key]').forEach((card) => {
          const isTrue = card.getAttribute('data-qy-true') === '1';
          const isAct = card.getAttribute('data-qy-active') === '1';
          const show = mode === 'all' || (mode === 'true' && isTrue) || (mode === 'active' && isAct);
          card.classList.toggle('is-filtered-out', !show);
        });
        if (scrollEl) {
          const maxTop = Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight);
          if (scrollEl.scrollTop > maxTop) scrollEl.scrollTop = maxTop;
        }
        syncCollapseAllBtnState();
        callbacks.onQyFilterChange?.(mode);
        setTimeout(syncAllRails, 20);
      });
    });

    // Explicit <summary> click takeover for ALL Right L2 <details> so collapsing/expanding
    // never gets blocked by ShadowDOM/ST host event quirks, while ignoring inner action buttons
    // and never conflicting with native keyboard activation.
    const syncDaoBodyFateGridExpanded = () => {
      const gridEl = rightL2.querySelector('.nyp-daobody-fate-grid');
      if (!gridEl) return;
      const daoDet = gridEl.querySelector(':scope > details.nyp-qianyuan-cabin, :scope > details.nyp-kunze-cabin');
      const isExpanded = Boolean(daoDet && daoDet.open);
      gridEl.classList.toggle('is-expanded', isExpanded);
    };

    const emitDetailsOpenState = (det, openState) => {
      if (det.classList.contains('nyp-qy-acc')) {
        callbacks.onQyToggle?.(det.getAttribute('data-qy-key') || '', openState);
      } else if (det.classList.contains('nyp-qianyuan-cabin') || det.classList.contains('nyp-kunze-cabin')) {
        syncDaoBodyFateGridExpanded();
        callbacks.onDaoBodyToggle?.(openState);
      } else if (det.matches('details.nyp-sys-cabin')) {
        callbacks.onSysCabinToggle?.(openState);
      } else if (det.classList.contains('nyp-l2-subfold')) {
        const kind = det.getAttribute('data-subfold') || '';
        if (kind) callbacks.onSubfoldToggle?.(kind, openState);
      }
    };

    rightL2.querySelectorAll(ALL_DETAILS_SEL).forEach((det) => {
      det._nypLastOpen = Boolean(det.open);
      const notifyIfChanged = () => {
        const curOpen = Boolean(det.open);
        if (det._nypLastOpen === curOpen) return;
        det._nypLastOpen = curOpen;
        emitDetailsOpenState(det, curOpen);
        syncCollapseAllBtnState();
        setTimeout(syncAllRails, 30);
      };
      const summaryEl = det.querySelector(':scope > summary') || det.querySelector('summary');
      if (summaryEl) {
        summaryEl.addEventListener('click', (ev) => {
          if (ev.target && typeof ev.target.closest === 'function') {
            if (ev.target.closest('button, a, input, select, textarea')) return;
          }
          ev.preventDefault();
          ev.stopPropagation();
          det.open = !det.open;
          notifyIfChanged();
        });
      }
      det.addEventListener('toggle', () => {
        notifyIfChanged();
      });
    });

    syncDaoBodyFateGridExpanded();

    // Right L2 Smart Bidirectional "一键收起 <-> 一键展开" button
    rightL2.querySelectorAll('[data-qy-act="collapse-all"]').forEach((collapseBtn) => {
      collapseBtn.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const primaryDetails = getPrimaryDetails();
        const anyOpen = primaryDetails.some((det) => det.open);
        if (anyOpen) {
          rightL2.querySelectorAll(ALL_DETAILS_SEL).forEach((det) => {
            if (det.open) det.open = false;
            det._nypLastOpen = false;
          });
          callbacks.onCollapseAllRight?.();
        } else {
          const expandedKeys = [];
          let daoBodyOpen = false;
          let sysCabinOpen = false;
          primaryDetails.forEach((det) => {
            if (!det.open) det.open = true;
            det._nypLastOpen = true;
            if (det.classList.contains('nyp-qy-acc')) {
              const key = det.getAttribute('data-qy-key') || '';
              if (key) expandedKeys.push(key);
            } else if (det.classList.contains('nyp-qianyuan-cabin') || det.classList.contains('nyp-kunze-cabin')) {
              daoBodyOpen = true;
            } else if (det.matches('details.nyp-sys-cabin')) {
              sysCabinOpen = true;
            }
          });
          callbacks.onExpandAllRight?.({ qyKeys: expandedKeys, daoBodyOpen, sysCabinOpen });
        }
        syncDaoBodyFateGridExpanded();
        syncCollapseAllBtnState();
        setTimeout(syncAllRails, 30);
      });
    });

    // System Pivot Cabin tabs
    const sysCabin = rightL2.querySelector('details.nyp-sys-cabin');
    if (sysCabin) {
      sysCabin.querySelectorAll('.nyp-sys-tab[data-sys-fortune]').forEach((tabBtn) => {
        tabBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          const fName = tabBtn.getAttribute('data-sys-fortune') || '';
          sysCabin.querySelectorAll('.nyp-sys-tab[data-sys-fortune]').forEach((b) => {
            const match = b.getAttribute('data-sys-fortune') === fName;
            b.classList.toggle('is-active', match);
            b.setAttribute('aria-selected', match ? 'true' : 'false');
          });
          sysCabin.querySelectorAll('.nyp-sys-panel[data-sys-panel]').forEach((p) => {
            p.classList.toggle('is-active', p.getAttribute('data-sys-panel') === fName);
          });
          callbacks.onSysFortuneSelect?.(fName);
          setTimeout(syncAllRails, 20);
        });
      });
    }

    // Right L2 Dynamic Micro-Tab Bar (34px single-line Keep-Alive switching)
    const userTabBar = rightL2.querySelector('.nyp-user-l2-tabs');
    const qiyunWrap = rightL2.querySelector('.nyp-user-l2-qiyun-wrap');
    const widgetStage = rightL2.querySelector('.nyp-user-l2-widget-stage');
    const activateUserL2Tab = (rawTabId, opts = {}) => {
      clearFlip('right');
      const targetId = String(rawTabId || 'qiyun').trim() || 'qiyun';
      const tabBtns = rightL2.querySelectorAll('.nyp-user-l2-tab[data-user-l2-tab]');
      let matchedBtn = null;
      tabBtns.forEach((b) => {
        const isMatch = b.getAttribute('data-user-l2-tab') === targetId;
        if (isMatch) matchedBtn = b;
      });
      const resolvedId = matchedBtn ? targetId : 'qiyun';
      tabBtns.forEach((b) => {
        const isMatch = b.getAttribute('data-user-l2-tab') === resolvedId;
        b.classList.toggle('is-active', isMatch);
        b.setAttribute('aria-selected', isMatch ? 'true' : 'false');
        if (isMatch && userTabBar && userTabBar.scrollWidth > userTabBar.clientWidth) {
          const tLeft = b.offsetLeft;
          const tRight = tLeft + b.offsetWidth;
          if (tLeft < userTabBar.scrollLeft) userTabBar.scrollLeft = Math.max(0, tLeft - 8);
          else if (tRight > userTabBar.scrollLeft + userTabBar.clientWidth) {
            userTabBar.scrollLeft = tRight - userTabBar.clientWidth + 8;
          }
        }
      });

      const isWidgetTab = resolvedId !== 'qiyun';
      const shouldFold = isWidgetTab && matchedBtn?.getAttribute('data-fold-header') === '1';
      if (qiyunWrap) {
        qiyunWrap.classList.toggle('is-folded', shouldFold);
      }
      if (widgetStage) {
        widgetStage.classList.toggle('has-active-widget', isWidgetTab);
        widgetStage.querySelectorAll('.nyp-user-l2-widget-slot[data-user-widget-slot]').forEach((slot) => {
          slot.classList.toggle('is-active', isWidgetTab && slot.getAttribute('data-user-widget-slot') === resolvedId);
        });
      }
      if (scrollEl && !opts.preserveScroll) {
        scrollEl.scrollTop = 0;
      }
      if (!opts.silent) {
        callbacks.onUserL2TabChange?.(resolvedId);
      }
      setTimeout(syncAllRails, 20);
      return resolvedId;
    };
    if (userTabBar) {
      userTabBar.querySelectorAll('.nyp-user-l2-tab[data-user-l2-tab]').forEach((tabBtn) => {
        tabBtn.addEventListener('click', (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          activateUserL2Tab(tabBtn.getAttribute('data-user-l2-tab') || 'qiyun');
        });
      });
      userTabBar.addEventListener(
        'wheel',
        (ev) => {
          if (userTabBar.scrollWidth <= userTabBar.clientWidth) return;
          if (Math.abs(ev.deltaY) > Math.abs(ev.deltaX)) {
            ev.preventDefault();
            userTabBar.scrollLeft += ev.deltaY;
          }
        },
        { passive: false }
      );
    }
    rightL2.querySelectorAll('[data-qy-jump-widget]').forEach((jumpBtn) => {
      jumpBtn.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const targetWidgetId = jumpBtn.getAttribute('data-qy-jump-widget') || '';
        if (targetWidgetId) {
          activateUserL2Tab(targetWidgetId);
        }
      });
    });

    if (wrap) {
      wrap.__nypActivateUserL2Tab = activateUserL2Tab;
    }

    syncCollapseAllBtnState();
    syncRightRailFn = bindVerticalRail(rightL2.querySelector('.nyp-vrail-right'), scrollEl);
  };

  const hydrateSide = (side) => {
    const l2El = side === 'left' ? leftL2 : rightL2;
    if (!l2El || l2El.dataset.nypHydrated === '1') return false;
    const tpl =
      l2El.querySelector('template.nyp-l2-tpl') ||
      l2El.parentElement?.querySelector(`template.nyp-l2-tpl[data-nyp-tpl="${side}"]`) ||
      l2El.parentElement?.querySelector('template.nyp-l2-tpl');
    if (tpl?.content) {
      l2El.appendChild(tpl.content.cloneNode(true));
      tpl.remove();
    }
    l2El.dataset.nypHydrated = '1';
    if (side === 'left') bindLeftL2Events();
    else bindRightL2Events();
    callbacks.onL2Hydrated?.(side);
    return true;
  };

  const getDefaultCharKey = () => {
    const saved = leftPane?.getAttribute('data-active-char');
    if (saved) return saved;
    return leftPane?.querySelector('.nyp-char-row[data-char-key]')?.getAttribute('data-char-key') || '';
  };

  let switchSeq = 0;

  const cancelSwitchClass = (el) => {
    if (!el) return;
    if (el._nypSwitchRaf && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(el._nypSwitchRaf);
      el._nypSwitchRaf = 0;
    }
    if (el._nypSwitchTimer) {
      clearTimeout(el._nypSwitchTimer);
      el._nypSwitchTimer = null;
    }
    el.classList.remove('is-switching');
  };

  const clearAllLeftSwitchClasses = () => {
    switchSeq += 1;
    if (!leftL2) return;
    leftL2.querySelectorAll('.nyp-char-l2-head, .nyp-char-detail-view').forEach((el) => cancelSwitchClass(el));
  };

  const scheduleSwitchClass = (el, seq) => {
    if (!el) return;
    cancelSwitchClass(el);
    // Force synchronous reflow so rapid side-rail clicks cleanly restart keyframes without truncation
    void el.offsetWidth;
    const arm = () => {
      if (seq !== switchSeq) return;
      el.classList.add('is-switching');
      el._nypSwitchTimer = setTimeout(() => {
        el._nypSwitchTimer = null;
        if (seq !== switchSeq) return;
        el.classList.remove('is-switching');
      }, 240);
    };
    if (typeof requestAnimationFrame === 'function') {
      el._nypSwitchRaf = requestAnimationFrame(() => {
        el._nypSwitchRaf = 0;
        arm();
      });
    } else {
      arm();
    }
  };

  const activateCharNodes = (charKey, animateSwitch) => {
    if (!leftPane || !leftL2 || !charKey) return;
    const seq = ++switchSeq;
    const shouldAnimate = Boolean(animateSwitch) && !isReducedMotion();
    const prevActiveView = leftL2.querySelector('.nyp-char-detail-view.is-active');
    const prevCharKey = prevActiveView?.getAttribute('data-char-key') || '';
    const isSwitchingChar = Boolean(prevCharKey && prevCharKey !== charKey);
    let stickyWidgetId = '';
    if (isSwitchingChar && prevActiveView) {
      const prevActiveTab = prevActiveView.querySelector('.nyp-vision-tab.is-active');
      const prevActivePanel = prevActiveView.querySelector('.nyp-vision-panel.is-active');
      const rawWid =
        prevActiveTab?.getAttribute('data-l2-widget-id') ||
        prevActivePanel?.getAttribute('data-l2-widget-panel') ||
        extractExternalWidgetIdFromVisionTab(
          prevActiveTab?.getAttribute('data-vision-module') ||
            prevActivePanel?.getAttribute('data-vision-panel') ||
            prevActiveView.getAttribute('data-active-vision') ||
            ''
        );
      stickyWidgetId = String(rawWid || '').trim();
    }

    const syncLeftL1ActiveMeta = (nextCharKey) => {
      if (!leftPane || !nextCharKey) return;
      leftPane.setAttribute('data-active-char', nextCharKey);
    };

    syncLeftL1ActiveMeta(charKey);
    leftL2.querySelectorAll('.nyp-char-l2-head').forEach((head) => {
      const match = head.getAttribute('data-char-key') === charKey;
      head.classList.toggle('is-active', match);
      cancelSwitchClass(head);
      if (match && shouldAnimate) scheduleSwitchClass(head, seq);
    });
    leftL2.querySelectorAll('.nyp-char-detail-view').forEach((view) => {
      const match = view.getAttribute('data-char-key') === charKey;
      view.classList.toggle('is-active', match);
      cancelSwitchClass(view);
      if (match) {
        const bodyEl = view.querySelector('.nyp-char-l2-body');
        if (bodyEl) bodyEl.scrollTop = 0;

        let resolvedVisionId = '';
        if (stickyWidgetId) {
          const keptSticky = Boolean(
            view.__nypActivateVisionTab?.(`widget:${stickyWidgetId}`, { silent: true })
          );
          if (keptSticky) {
            resolvedVisionId =
              view.getAttribute('data-active-vision') || `widget:${stickyWidgetId}`;
          } else {
            // New character does not pass this plugin's canShow gate -> fall back cleanly
            const tabs = view.querySelectorAll('.nyp-vision-tab[data-vision-module]');
            if (tabs.length > 0) {
              const firstId = tabs[0].getAttribute('data-vision-module') || '';
              if (firstId) {
                view.__nypActivateVisionTab?.(firstId, { silent: true });
                resolvedVisionId = firstId;
              }
            }
          }
        }

        // Guarantee at least one vision tab/panel is active if tabs exist
        const tabs = view.querySelectorAll('.nyp-vision-tab[data-vision-module]');
        if (tabs.length > 0 && !view.querySelector('.nyp-vision-tab.is-active')) {
          const firstId = tabs[0].getAttribute('data-vision-module') || '';
          tabs[0].classList.add('is-active');
          tabs[0].setAttribute('aria-selected', 'true');
          view.setAttribute('data-active-vision', firstId);
          view.querySelectorAll('.nyp-vision-panel[data-vision-panel]').forEach((p) => {
            p.classList.toggle('is-active', p.getAttribute('data-vision-panel') === firstId);
          });
          resolvedVisionId = firstId;
        }
        if (!resolvedVisionId) {
          resolvedVisionId =
            view.querySelector('.nyp-vision-tab.is-active')?.getAttribute('data-vision-module') ||
            view.querySelector('.nyp-vision-panel.is-active')?.getAttribute('data-vision-panel') ||
            view.getAttribute('data-active-vision') ||
            '';
        }
        if (shouldAnimate) scheduleSwitchClass(view, seq);
        callbacks.onCharActiveChange?.(view.getAttribute('data-char-name') || '', charKey, {
          charActivated: true,
          visionId: resolvedVisionId,
        });
      }
    });
    leftL2.querySelectorAll('.nyp-rail-item').forEach((item) => {
      item.classList.toggle('is-active', item.getAttribute('data-char-key') === charKey);
    });
    syncAllRails();
    setTimeout(syncAllVisionTabShells, 30);
  };

  const findLeftL1RowByKey = (charKey) => {
    if (!leftL1 || !charKey) return null;
    const rows = leftL1.querySelectorAll('.nyp-char-row[data-char-key]');
    for (const r of rows) {
      if (r.getAttribute('data-char-key') === charKey) return r;
    }
    return null;
  };

  const resolveLeftL1Anchor = (rowEl) => {
    if (!rowEl || rowEl.classList.contains('is-presence-hidden') || rowEl.classList.contains('is-no-art')) {
      return null;
    }
    const artBox = rowEl.querySelector('.nyp-char-art-box');
    const artImg = artBox?.querySelector('.nyp-char-art-img');
    const src = artImg?.currentSrc || artImg?.getAttribute('src') || '';
    if (!artBox || !artImg || !src || artImg.style?.display === 'none' || isCrestPlaceholderSrc(src)) {
      return null;
    }
    return {
      anchorEl: artBox,
      imgEl: artImg,
      mediaSource: { kind: 'image', src },
      l1BorderRadius: resolveLeftRowRightRadius(rowEl, artBox),
      l1FullPoster: isLeftRowFullPoster(rowEl),
      objectPosition: readComputedObjectPosition(artImg),
    };
  };

  const resolveLeftL2Anchor = (charKey) => {
    if (!leftL2) return null;
    let activeHead = leftL2.querySelector('.nyp-char-l2-head.is-active');
    if (!activeHead && charKey) {
      const heads = leftL2.querySelectorAll('.nyp-char-l2-head[data-char-key]');
      for (const h of heads) {
        if (h.getAttribute('data-char-key') === charKey) { activeHead = h; break; }
      }
    }
    const btn = activeHead?.querySelector('.nyp-circle-avatar-btn');
    const img = btn?.querySelector('.nyp-circle-avatar-img');
    if (!btn || !img) return null;
    const src = img.currentSrc || img.getAttribute('src') || btn.getAttribute('data-portrait-url') || '';
    if (!src || img.style?.display === 'none' || isCrestPlaceholderSrc(src)) return null;
    return {
      anchorEl: btn,
      imgEl: img,
      mediaSource: { kind: 'image', src },
      objectPosition: readComputedObjectPosition(img),
    };
  };

  const resolveRightAnchors = () => {
    const artWrap = rightL1?.querySelector('.nyp-user-l1-art-wrap') || null;
    const artImg = artWrap?.querySelector('.nyp-user-l1-img') || null;
    const avatarBtn = rightL2?.querySelector('.nyp-user-l2-head .nyp-circle-avatar-btn') || null;
    const avatarImg = avatarBtn?.querySelector('.nyp-circle-avatar-img') || null;
    const src =
      artImg?.currentSrc ||
      artImg?.getAttribute('src') ||
      avatarImg?.currentSrc ||
      avatarImg?.getAttribute('src') ||
      avatarBtn?.getAttribute('data-portrait-url') ||
      '';
    if (
      !artWrap ||
      !artImg ||
      !avatarBtn ||
      !avatarImg ||
      !src ||
      artImg.style?.display === 'none' ||
      isCrestPlaceholderSrc(src)
    ) {
      return null;
    }
    return {
      l1El: artWrap,
      l1ImgEl: artImg,
      l2El: avatarBtn,
      l2ImgEl: avatarImg,
      mediaSource: { kind: 'image', src },
      l1ObjectPosition: readComputedObjectPosition(artImg),
      l2ObjectPosition: readComputedObjectPosition(avatarImg),
    };
  };

  const alignLeftL1RowIntoView = (rowEl) => {
    const scrollEl = leftPane?.querySelector('.nyp-left-l1-wrap');
    if (!scrollEl || !rowEl || rowEl.classList.contains('is-presence-hidden')) return;
    const viewH = scrollEl.clientHeight;
    if (viewH < 40) return;
    const rowTop = rowEl.offsetTop;
    const rowH = rowEl.offsetHeight || 0;
    const rowBot = rowTop + rowH;
    const viewTop = scrollEl.scrollTop;
    const viewBot = viewTop + viewH;
    const visH = Math.max(0, Math.min(rowBot, viewBot) - Math.max(rowTop, viewTop));
    const visRatio = rowH > 0 ? visH / rowH : 0;
    if (visRatio < 0.35) {
      const desired = Math.max(0, rowTop - Math.round((viewH - rowH) / 2));
      // Enforce instant synchronous scrollTop write & layout flush before getBoundingClientRect()
      const prevBehavior = scrollEl.style.scrollBehavior;
      if (prevBehavior && prevBehavior !== 'auto') scrollEl.style.scrollBehavior = 'auto';
      scrollEl.scrollTop = desired;
      void scrollEl.offsetHeight;
      if (prevBehavior && prevBehavior !== 'auto') scrollEl.style.scrollBehavior = prevBehavior;
      syncLeftRail();
    }
  };

  let charPressTimer = null;
  let charPressRow = null;
  let charPressStartX = 0;
  let charPressStartY = 0;
  const clearAllCharPressStates = () => {
    if (charPressTimer !== null) {
      clearTimeout(charPressTimer);
      charPressTimer = null;
    }
    charPressRow = null;
    leftPane?.querySelectorAll('.nyp-char-row.is-pressing').forEach((r) => {
      r.classList.remove('is-pressing');
    });
  };

  const openLeftChar = (charKey, sourceRowEl, opts = {}) => {
    clearAllCharPressStates();
    if (!leftPane || !leftL2) return;
    const key = charKey || getDefaultCharKey();
    if (!key) return;
    const immediate = Boolean(opts.immediate);
    const hydrated = hydrateSide('left');
    warmDecodeHeadPortraits(leftL2);
    if (leftPane.classList.contains('is-left-open')) {
      clearFlip('left');
      if (leftPane.getAttribute('data-active-char') !== key) activateCharNodes(key, !immediate);
      return;
    }
    const mobile = isNarrowMobile();
    if (mobile && rightPane?.classList.contains('is-right-open')) closeRightUser({ immediate });
    const seq = ++animSeq.left;
    clearFlip('left');
    activateCharNodes(key, false);
    if (!opts.preserveScroll) {
      const activeBody = leftL2.querySelector('.nyp-char-detail-view.is-active .nyp-char-l2-body');
      if (activeBody) activeBody.scrollTop = 0;
    }
    if (hydrated && !immediate) {
      void leftL2.offsetWidth;
    }
    if (!mobile && !immediate) {
      const rowEl = sourceRowEl || findLeftL1RowByKey(key);
      const l1Anchor = resolveLeftL1Anchor(rowEl);
      const l2Anchor = resolveLeftL2Anchor(key);
      if (l1Anchor && l2Anchor) {
        const leftScrollEl = leftPane.querySelector('.nyp-left-l1-wrap');
        const clipViewportRect = leftScrollEl ? getPaneRelRect(leftPane, leftScrollEl) : null;
        runPortraitFlipMorph({
          pane: leftPane,
          side: 'left',
          direction: 'l1-to-l2',
          fromEl: l1Anchor.anchorEl,
          toEl: l2Anchor.anchorEl,
          l2ImgEl: l2Anchor.imgEl,
          mediaSource: l1Anchor.mediaSource,
          l1BorderRadius: l1Anchor.l1BorderRadius,
          l1FullPoster: Boolean(l1Anchor.l1FullPoster),
          l1ObjectPosition: l1Anchor.objectPosition,
          l2ObjectPosition: l2Anchor.objectPosition,
          clipViewportRect,
        });
      }
    }
    leftPane.classList.add('is-left-open');
    if (!mobile && leftL1) applyLayerState(leftL1, false, 'left', seq, immediate);
    applyLayerState(leftL2, true, 'left', seq, immediate);
    syncStageClasses();
    callbacks.onPaneOpenChange?.('left', true);
  };

  const closeLeftChar = (opts = {}) => {
    if (!leftPane || !leftL2 || !leftPane.classList.contains('is-left-open')) return;
    const immediate = Boolean(opts.immediate);
    const mobile = isNarrowMobile();
    const seq = ++animSeq.left;
    clearFlip('left');
    clearAllLeftSwitchClasses();
    if (!mobile && !immediate) {
      const activeKey = leftPane.getAttribute('data-active-char') || getDefaultCharKey();
      const targetRow = findLeftL1RowByKey(activeKey);
      if (targetRow && !targetRow.classList.contains('is-presence-hidden')) {
        alignLeftL1RowIntoView(targetRow);
        const l1Anchor = resolveLeftL1Anchor(targetRow);
        const l2Anchor = resolveLeftL2Anchor(activeKey);
        if (l1Anchor && l2Anchor) {
          const leftScrollEl = leftPane.querySelector('.nyp-left-l1-wrap');
          const clipViewportRect = leftScrollEl ? getPaneRelRect(leftPane, leftScrollEl) : null;
          runPortraitFlipMorph({
            pane: leftPane,
            side: 'left',
            direction: 'l2-to-l1',
            fromEl: l2Anchor.anchorEl,
            toEl: l1Anchor.anchorEl,
            l2ImgEl: l2Anchor.imgEl,
            mediaSource: l1Anchor.mediaSource,
            l1BorderRadius: l1Anchor.l1BorderRadius,
            l1FullPoster: Boolean(l1Anchor.l1FullPoster),
            l1ObjectPosition: l1Anchor.objectPosition,
            l2ObjectPosition: l2Anchor.objectPosition,
            clipViewportRect,
            landingRowEl: targetRow,
          });
        }
      }
    }
    leftPane.classList.remove('is-left-open');
    applyLayerState(leftL2, false, 'left', seq, immediate);
    if (!mobile && leftL1) applyLayerState(leftL1, true, 'left', seq, immediate);
    syncStageClasses();
    callbacks.onPaneOpenChange?.('left', false);
    setTimeout(syncAllRails, 40);
  };

  const openRightUser = (opts = {}) => {
    if (!rightPane || !rightL2) return;
    const immediate = Boolean(opts.immediate);
    const preserveScroll = Boolean(opts.preserveScroll);
    const hydrated = hydrateSide('right');
    warmDecodeHeadPortraits(rightL2);
    if (rightPane.classList.contains('is-right-open')) {
      clearFlip('right');
      if (!preserveScroll) {
        const rightScroll = rightL2.querySelector('.nyp-user-l2-scroll');
        if (rightScroll) rightScroll.scrollTop = 0;
      }
      return;
    }
    const mobile = isNarrowMobile();
    if (mobile && leftPane?.classList.contains('is-left-open')) closeLeftChar({ immediate });
    const seq = ++animSeq.right;
    clearFlip('right');
    if (!preserveScroll) {
      const rightScroll = rightL2.querySelector('.nyp-user-l2-scroll');
      if (rightScroll) rightScroll.scrollTop = 0;
    }
    if (hydrated && !immediate) {
      void rightL2.offsetWidth;
    }
    if (!mobile && !immediate) {
      const rightAnchors = resolveRightAnchors();
      if (rightAnchors) {
        runPortraitFlipMorph({
          pane: rightPane,
          side: 'right',
          direction: 'l1-to-l2',
          fromEl: rightAnchors.l1El,
          toEl: rightAnchors.l2El,
          l2ImgEl: rightAnchors.l2ImgEl,
          mediaSource: rightAnchors.mediaSource,
          l1BorderRadius: '0% 0% 0% 0%',
          l1ObjectPosition: rightAnchors.l1ObjectPosition,
          l2ObjectPosition: rightAnchors.l2ObjectPosition,
        });
      }
    }
    rightPane.classList.add('is-right-open');
    if (!mobile && rightL1) applyLayerState(rightL1, false, 'right', seq, immediate);
    applyLayerState(rightL2, true, 'right', seq, immediate);
    syncStageClasses();
    callbacks.onPaneOpenChange?.('right', true);
    if (!preserveScroll) {
      const rightScroll = rightL2.querySelector('.nyp-user-l2-scroll');
      if (rightScroll) {
        rightScroll.scrollTop = 0;
        if (typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(() => {
            if (rightScroll) rightScroll.scrollTop = 0;
            syncAllRails();
          });
        }
      }
    }
    setTimeout(syncAllRails, 50);
  };

  const closeRightUser = (opts = {}) => {
    if (!rightPane || !rightL2 || !rightPane.classList.contains('is-right-open')) return;
    const immediate = Boolean(opts.immediate);
    const mobile = isNarrowMobile();
    const seq = ++animSeq.right;
    clearFlip('right');
    if (!mobile && !immediate) {
      const rightAnchors = resolveRightAnchors();
      if (rightAnchors) {
        runPortraitFlipMorph({
          pane: rightPane,
          side: 'right',
          direction: 'l2-to-l1',
          fromEl: rightAnchors.l2El,
          toEl: rightAnchors.l1El,
          l2ImgEl: rightAnchors.l2ImgEl,
          mediaSource: rightAnchors.mediaSource,
          l1BorderRadius: '0% 0% 0% 0%',
          l1ObjectPosition: rightAnchors.l1ObjectPosition,
          l2ObjectPosition: rightAnchors.l2ObjectPosition,
        });
      }
    }
    rightPane.classList.remove('is-right-open');
    applyLayerState(rightL2, false, 'right', seq, immediate);
    if (!mobile && rightL1) applyLayerState(rightL1, true, 'right', seq, immediate);
    syncStageClasses();
    callbacks.onPaneOpenChange?.('right', false);
  };

  bindAvatarAndImgEvents(stage);
  const leftL1ScrollContainer = leftPane?.querySelector('.nyp-left-l1-wrap');
  if (leftL1ScrollContainer) {
    leftL1ScrollContainer.addEventListener('scroll', clearAllCharPressStates, { passive: true });
  }
  const prewarmDesktopSide = (side) => {
    if (isNarrowMobile()) return;
    const l2Target = side === 'left' ? leftL2 : rightL2;
    if (!l2Target || l2Target.dataset.nypPrewarmed === '1') return;
    l2Target.dataset.nypPrewarmed = '1';
    hydrateSide(side);
    warmDecodeHeadPortraits(l2Target);
  };
  leftPane?.querySelectorAll('.nyp-char-row[data-char-key]').forEach((row) => {
    row.addEventListener('pointerenter', (ev) => {
      if (ev.pointerType === 'mouse') prewarmDesktopSide('left');
    });
    row.addEventListener('pointerdown', (ev) => {
      if (ev.pointerType === 'mouse' && ev.button && ev.button !== 0) return;
      clearAllCharPressStates();
      charPressRow = row;
      charPressStartX = Number(ev.clientX) || 0;
      charPressStartY = Number(ev.clientY) || 0;
      if (ev.pointerType === 'mouse' && !isNarrowMobile()) {
        row.classList.add('is-pressing');
        return;
      }
      charPressTimer = setTimeout(() => {
        charPressTimer = null;
        if (charPressRow === row) {
          row.classList.add('is-pressing');
        }
      }, 60);
    });
    row.addEventListener('pointermove', (ev) => {
      if (charPressRow !== row) return;
      const dx = (Number(ev.clientX) || 0) - charPressStartX;
      const dy = (Number(ev.clientY) || 0) - charPressStartY;
      if (Math.hypot(dx, dy) > 6) {
        clearAllCharPressStates();
      }
    });
    row.addEventListener('pointerup', clearAllCharPressStates);
    row.addEventListener('pointercancel', clearAllCharPressStates);
    row.addEventListener('pointerleave', clearAllCharPressStates);
    row.addEventListener('touchend', clearAllCharPressStates, { passive: true });
    row.addEventListener('touchcancel', clearAllCharPressStates, { passive: true });
    row.addEventListener('click', () => {
      clearAllCharPressStates();
      openLeftChar(row.getAttribute('data-char-key') || '', row);
    });
  });
  const applyLeftL1PresenceFilter = (mode) => {
    clearAllCharPressStates();
    const nextMode = mode === 'present' || mode === 'away' || mode === 'lingxi' ? mode : 'all';
    leftPane?.querySelectorAll('.nyp-l1-filter-btn[data-l1-presence]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.getAttribute('data-l1-presence') === nextMode);
    });
    let visibleCount = 0;
    let firstVisibleRow = null;
    const allRows = Array.from(leftPane?.querySelectorAll('.nyp-char-row[data-presence]') || []);
    allRows.forEach((row) => {
      const p = row.getAttribute('data-presence') || 'away';
      const show =
        nextMode === 'lingxi'
          ? row.getAttribute('data-char-name') === '灵汐'
          : nextMode === 'all' || p === nextMode;
      row.classList.toggle('is-presence-hidden', !show);
      if (show) {
        if (!firstVisibleRow) firstVisibleRow = row;
        visibleCount += 1;
      }
    });
    const currentActiveKey = leftPane?.getAttribute('data-active-char') || '';
    const currentActiveRow =
      allRows.find((r) => r.getAttribute('data-char-key') === currentActiveKey) || null;
    if (firstVisibleRow && (!currentActiveRow || currentActiveRow.classList.contains('is-presence-hidden'))) {
      const nextKey = firstVisibleRow.getAttribute('data-char-key') || '';
      const nextName = firstVisibleRow.getAttribute('data-char-name') || '';
      if (nextKey) {
        leftPane?.setAttribute('data-active-char', nextKey);
        if (leftL2 && leftL2.getAttribute('data-nyp-hydrated') === '1') {
          activateCharNodes(nextKey, false);
        } else {
          callbacks.onCharActiveChange?.(nextName, nextKey, { charActivated: false, fromFilter: true });
        }
      }
    }
    const emptyEl = leftPane?.querySelector('.nyp-l1-filter-empty');
    if (emptyEl) emptyEl.style.display = visibleCount === 0 ? '' : 'none';
    const leftScroll = leftPane?.querySelector('.nyp-left-l1-wrap');
    if (leftScroll) leftScroll.scrollTop = 0;
    syncLeftVisibleCharsMode();
    syncLeftRail();
    callbacks.onPresenceFilterChange?.(nextMode);
    setTimeout(syncAllRails, 20);
  };
  leftPane?.querySelectorAll('.nyp-l1-filter-btn[data-l1-presence]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      applyLeftL1PresenceFilter(btn.getAttribute('data-l1-presence') || 'all');
    });
  });
  const userL1 = rightPane?.querySelector('.nyp-user-l1');
  if (userL1) {
    userL1.addEventListener('pointerenter', (ev) => {
      if (ev.pointerType === 'mouse') prewarmDesktopSide('right');
    });
    userL1.addEventListener('click', () => openRightUser());
    userL1.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); openRightUser(); }
    });
  }
  backdrop?.addEventListener('click', (ev) => {
    ev.stopPropagation();
    if (!isNarrowMobile()) return;
    if (leftPane?.classList.contains('is-left-open')) openRightUser();
    else if (rightPane?.classList.contains('is-right-open')) openLeftChar(getDefaultCharKey(), null);
  });

  if (wrap) {
    wrap.__nypHydrateSide = hydrateSide;
    wrap.__nypOpenLeftChar = openLeftChar;
    wrap.__nypCloseLeftChar = closeLeftChar;
    wrap.__nypOpenRightUser = openRightUser;
    wrap.__nypCloseRightUser = closeRightUser;
    wrap.__nypActivateCharByName = (charName, visionModuleId = '', opts = {}) => {
      hydrateSide('left');
      let targetKey = '';
      if (charName) {
        const views = leftL2?.querySelectorAll('.nyp-char-detail-view[data-char-name]') || [];
        for (const v of views) {
          if (v.getAttribute('data-char-name') === charName) {
            targetKey = v.getAttribute('data-char-key') || '';
            break;
          }
        }
      }
      if (!targetKey) targetKey = getDefaultCharKey();
      if (!targetKey) return false;
      openLeftChar(targetKey, null, opts);
      if (visionModuleId) {
        const activeView = leftL2?.querySelector(`.nyp-char-detail-view[data-char-key="${CSS?.escape ? CSS.escape(targetKey) : targetKey.replace(/"/g, '\\"')}"]`) ||
          leftL2?.querySelector('.nyp-char-detail-view.is-active');
        activeView?.__nypActivateVisionTab?.(visionModuleId);
      }
      return true;
    };
    wrap.__nypSyncRails = syncAllRails;
    wrap.__nypSyncLeftVisibleMode = syncLeftVisibleCharsMode;
    wrap.__nypCancelFlip = (side) => {
      if (side === 'left' || side === 'right') clearFlip(side);
      else { clearFlip('left'); clearFlip('right'); }
    };
    wrap.__nypDestroy = () => {
      clearAllCharPressStates();
      clearFlip('left');
      clearFlip('right');
      clearAllLeftSwitchClasses();
      cancelLayerTransition(leftL1);
      cancelLayerTransition(leftL2);
      cancelLayerTransition(rightL1);
      cancelLayerTransition(rightL2);
      for (const rafId of pendingObserverRafs) {
        if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId);
      }
      pendingObserverRafs.clear();
      for (const ro of railObservers) {
        try {
          ro.disconnect();
        } catch (disconnectErr) {
          void disconnectErr;
        }
      }
      railObservers.length = 0;
    };
  }
  setTimeout(syncAllRails, 60);
}
