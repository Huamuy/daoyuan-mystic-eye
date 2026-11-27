/**
 * Verbatim v0.28 Dual-Pane Instruments, Qianyuan/Kunze Cabins & FLIP Interactive Controller (`nypDualPaneCore.js`).
 *
 * Extracted 1:1 from `src/utils/dualPaneUiEngine.ts` & `道渊·魔眼气运洞察面板_v0.28.json`
 * with zero chat-input writes and full `.nyp-sys-cabin` / `.nyp-sys-tabs` L2 integration.
 */

import {
  KUNZE_SELF_BODY_NAMES,
  QIANYUAN_SELF_BODY_NAMES,
} from './fortuneUiRegistry.js';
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
      <span class="nyp-mark-text"><strong class="nyp-mark-title">灵印未镌</strong></span>
      <span class="nyp-mark-pills"><span class="nyp-mark-pill is-muted">未镌刻</span></span>
    </div>`;
  }
  const pills = [];
  let coreText = cleaned.replace(/[（(]([^（）()]+)[）)]/g, (_full, inner) => {
    const segs = String(inner || '').split(/[、，,;；·｜|]/).map((x) => x.trim()).filter(Boolean);
    const keep = [];
    for (const seg of segs) {
      if (/(?:抗性|DC|定力|削减|压制|[-−]\d+)/i.test(seg)) pills.push({ text: seg, tone: 'coral' });
      else if (/(?:生效|激活|常驻|稳固|共鸣|加深)/.test(seg)) pills.push({ text: seg, tone: 'gold' });
      else if (/(?:[×x]\d|\+\d+%?)/.test(seg)) pills.push({ text: seg, tone: 'jade' });
      else keep.push(seg);
    }
    return keep.length > 0 ? `（${keep.join('·')}）` : '';
  });
  if (!pills.some((p) => /DC/i.test(p.text))) {
    const dcMatch = coreText.match(/((?:抗性|定力|心防)?\s*DC\s*[+−-]\s*\d+)/i);
    if (dcMatch) {
      pills.unshift({ text: dcMatch[1].replace(/\s+/g, ' ').trim(), tone: 'coral' });
      coreText = coreText.replace(dcMatch[0], '').replace(/[·｜|：:]\s*$/, '').trim();
    }
  }
  if (!pills.some((p) => p.tone === 'gold')) pills.push({ text: '生效中', tone: 'gold' });
  const segs = coreText.replace(/\s*[·｜|]\s*$/, '').split(/[：:｜|]/).map((x) => x.trim()).filter(Boolean);
  const titlePart = segs.length > 0 ? segs[0] : cleaned;
  const bodyPart = segs.length > 1 ? segs.slice(1).join(' · ') : '';
  const pillsHtml = pills.slice(0, 3).map((p) => `<span class="nyp-mark-pill is-${p.tone}">${esc(p.text)}</span>`).join('');
  return `<div class="nyp-mark-plaque is-engraved" title="${esc(cleaned)}">
    <span class="nyp-mark-stamp" aria-hidden="true">印</span>
    <span class="nyp-mark-text"><strong class="nyp-mark-title">${esc(titlePart)}</strong>${bodyPart ? `<span class="nyp-mark-desc"> · ${esc(bodyPart)}</span>` : ''}</span>
    <span class="nyp-mark-pills">${pillsHtml}</span>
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
  const gold = '#E2C285';
  const coral = '#E88378';
  const outerColor = opts.favInfo?.isNegative ? coral : gold;
  const outerPct = opts.favInfo?.hasValue ? Math.max(0, Math.min(100, Math.abs(opts.favDisplay || 0))) : 0;
  const innerAllowed = Boolean(opts.hasEmotionHud && opts.showArousal && !opts.isTactic);
  const innerPct = innerAllowed ? Math.max(0, Math.min(100, Math.round(opts.lustVal || 0))) : 0;
  const outerPath = 'M 21.01 78.99 A 41 41 0 1 1 78.99 78.99';
  const innerPath = 'M 28.08 71.92 A 31 31 0 1 1 71.92 71.92';
  const milestones = [[21.01, 78.99, 0], [12.12, 34.31, 25], [50.0, 9.0, 50], [87.88, 34.31, 75], [78.99, 78.99, 100]];
  const svgParts = [`<path d="${outerPath}" fill="none" stroke="rgba(226,194,133,0.16)" stroke-width="5.2" stroke-linecap="round" pathLength="100"/>`];
  if (opts.favInfo?.hasValue && outerPct > 0) {
    svgParts.push(
      `<path d="${outerPath}" fill="none" stroke="${outerColor}" stroke-opacity="0.22" stroke-width="9.0" stroke-linecap="round" pathLength="100" stroke-dasharray="${outerPct} 100"/>`,
      `<path d="${outerPath}" fill="none" stroke="${outerColor}" stroke-width="5.4" stroke-linecap="round" pathLength="100" stroke-dasharray="${outerPct} 100"/>`
    );
  }
  for (const [mx, my, threshold] of milestones) {
    const lit = opts.favInfo?.hasValue && outerPct >= threshold && (threshold > 0 || outerPct > 0);
    svgParts.push(`<circle cx="${mx}" cy="${my}" r="${lit ? 2.8 : 2.1}" fill="${lit ? outerColor : 'rgba(226,194,133,0.28)'}" stroke="#0b1614" stroke-width="0.9"/>`);
  }
  if (innerAllowed) {
    svgParts.push(
      `<path d="${innerPath}" fill="none" stroke="rgba(232,131,120,0.16)" stroke-width="4.2" stroke-linecap="round" pathLength="100"/>`,
      `<path d="${innerPath}" fill="none" stroke="${coral}" stroke-opacity="0.20" stroke-width="7.4" stroke-linecap="round" pathLength="100" stroke-dasharray="${innerPct} 100"/>`,
      `<path d="${innerPath}" fill="none" stroke="${coral}" stroke-width="4.4" stroke-linecap="round" pathLength="100" stroke-dasharray="${innerPct} 100"/>`
    );
  }
  const centerNum = opts.favInfo?.displayText || '—';
  const openCaption = opts.favInfo?.isNegative ? '敌视' : opts.isPet ? '亲密度' : opts.isDaolv ? '亲密' : '好感';
  const stageTitle = String(opts.stagePlain || '').trim() || (opts.isDaolv ? '同心共鸣' : '初识');
  const tiers = ['陌路', '熟稔', '倾心', '痴恋', '同心'];
  let activeTierIdx = 0;
  if (opts.favInfo?.isNegative) activeTierIdx = -1;
  else if (opts.favInfo?.hasValue) {
    const v = opts.favInfo.numeric;
    if (v >= 90 || /同心|挚爱|道侣|生死/.test(stageTitle)) activeTierIdx = 4;
    else if (v >= 70 || /痴恋|深爱|情定/.test(stageTitle)) activeTierIdx = 3;
    else if (v >= 45 || /倾心|爱慕|信赖/.test(stageTitle)) activeTierIdx = 2;
    else if (v >= 20 || /熟稔|友善|相熟/.test(stageTitle)) activeTierIdx = 1;
  }
  const tiersHtml = tiers.map((lbl, i) => `<span class="nyp-orbit-tier${i === activeTierIdx ? ' is-current' : i < activeTierIdx ? ' is-passed' : ''}">${lbl}</span>`).join('');
  const lustRightHtml = innerAllowed ? `<span class="nyp-orbit-lust-read">情潮 <strong>${innerPct}%</strong></span>` : '';

  return `<div class="nyp-star-orbit${opts.favInfo?.isNegative ? ' is-hostile' : ''}">
    <div class="nyp-orbit-dial" title="${esc(openCaption)} ${esc(centerNum)}${innerAllowed ? ` · 情潮 ${innerPct}%` : ''}">
      <svg class="nyp-orbit-svg" viewBox="0 0 100 100" aria-hidden="true">${svgParts.join('')}</svg>
      <div class="nyp-orbit-center"><span class="nyp-orbit-num${opts.favInfo?.isNegative ? ' is-neg' : ''}">${esc(centerNum)}</span></div>
      <span class="nyp-orbit-cap${opts.favInfo?.isNegative ? ' is-neg' : ''}">${esc(openCaption)}</span>
    </div>
    <div class="nyp-orbit-side">
      <div class="nyp-orbit-top-row"><strong class="nyp-orbit-stage-title">${esc(stageTitle)}</strong>${lustRightHtml}</div>
      ${opts.isPet ? '' : `<div class="nyp-orbit-tiers" aria-label="关系五阶里程碑">${tiersHtml}</div>`}
      ${noteClean ? `<div class="nyp-orbit-quote" title="点击展开或收起完整描述">${esc(noteClean)}</div>` : ''}
    </div>
  </div>`;
}

export function renderUserAstrolabeInstrument(opts, esc = escapeNypHtml) {
  const gold = '#E2C285';
  const jade = '#5AD2BA';
  const checkNorm = Math.min(1, Math.max(0.24, (Math.max(0, opts.fortuneDcBonus) + Math.max(0, opts.effectiveDc) * 0.25) / 140));
  const multNorm = Math.min(1, Math.max(0.24, Math.max(1, opts.maxMultiplier) / 4));
  const cultNorm = Math.min(1, Math.max(0.22, (Math.max(0, opts.cultivationPct) + Math.max(0, opts.activeCount) * 8) / 160));
  const antiNorm = opts.ignoreSuppression ? 0.96 : opts.crossRealmDelta > 0 ? Math.min(0.88, Math.max(0.32, opts.crossRealmDelta / 60)) : 0.28;
  const cx = 108;
  const cy = 63;
  const rMax = 34;
  const topY = +(cy - checkNorm * rMax).toFixed(1);
  const rightX = +(cx + multNorm * rMax).toFixed(1);
  const bottomY = +(cy + cultNorm * rMax).toFixed(1);
  const leftX = +(cx - antiNorm * rMax).toFixed(1);
  const checkStr = opts.fortuneDcBonus < 0 ? `${opts.fortuneDcBonus}` : `+${opts.fortuneDcBonus}`;
  const multVal = Number.isFinite(opts.maxMultiplier) && opts.maxMultiplier > 0 ? opts.maxMultiplier : 1;
  const multStr = `×${multVal} 倍率`;
  const cultStr = `修炼+${Math.max(0, Math.round(opts.cultivationPct || 0))}%`;
  const antiLabel = opts.ignoreSuppression ? '无视压制' : opts.crossRealmDelta > 0 ? `越阶Δ${opts.crossRealmDelta}` : (opts.activeCount || 0) <= 0 ? '待启共鸣' : `共鸣×${opts.activeCount}`;
  const dcOpSign = opts.fortuneDcBonus < 0 ? '−' : '+';
  const dcOpAbs = Math.abs(opts.fortuneDcBonus || 0);

  return `<div class="nyp-astrolabe-cabin">
    <div class="nyp-astro-dc-stack">
      <div class="nyp-astro-dc-eq">
        <span class="nyp-astro-dc-part"><em>基准 DC</em><b>${opts.baseDc}</b></span>
        <span class="nyp-astro-dc-op">${dcOpSign}</span>
        <span class="nyp-astro-dc-part"><em>气运</em><b>${dcOpAbs}</b></span>
      </div>
      <div class="nyp-astro-dc-eff">
        <span class="nyp-astro-dc-eff-lbl">有效 DC</span>
        <strong class="nyp-astro-dc-eff-num">${opts.effectiveDc}</strong>
      </div>
    </div>
    <div class="nyp-astrolabe-svg-wrap" title="四维法则星盘：检定${esc(checkStr)} · ${esc(multStr)} · ${esc(cultStr)} · ${esc(antiLabel)}">
      <svg class="nyp-astrolabe-svg" viewBox="0 0 216 126" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
        <circle cx="${cx}" cy="${cy}" r="36" fill="rgba(10,20,18,0.52)" stroke="rgba(226,194,133,0.46)" stroke-width="0.9"/>
        <circle cx="${cx}" cy="${cy}" r="26" fill="none" stroke="rgba(226,194,133,0.22)" stroke-width="0.7" stroke-dasharray="2.5 2.5"/>
        <circle cx="${cx}" cy="${cy}" r="14" fill="none" stroke="rgba(226,194,133,0.22)" stroke-width="0.7"/>
        <polygon points="108,27 133.5,37.5 144,63 133.5,88.5 108,99 82.5,88.5 72,63 82.5,37.5" fill="none" stroke="rgba(226,194,133,0.16)" stroke-width="0.65"/>
        <line x1="108" y1="25" x2="108" y2="101" stroke="rgba(226,194,133,0.26)" stroke-width="0.75"/>
        <line x1="70" y1="63" x2="146" y2="63" stroke="rgba(226,194,133,0.26)" stroke-width="0.75"/>
        <polygon points="${cx},${topY} ${rightX},${cy} ${cx},${bottomY} ${leftX},${cy}" fill="${jade}" fill-opacity="0.20" stroke="${gold}" stroke-width="1.35" stroke-linejoin="round"/>
        <circle cx="${cx}" cy="${topY}" r="2.2" fill="${gold}"/><circle cx="${rightX}" cy="${cy}" r="2.2" fill="${gold}"/>
        <circle cx="${cx}" cy="${bottomY}" r="2.2" fill="${gold}"/><circle cx="${leftX}" cy="${cy}" r="2.2" fill="${jade}"/>
        <circle cx="${cx}" cy="${cy}" r="2.2" fill="${gold}"/>
        <text x="${cx}" y="16" text-anchor="middle" fill="#EEF2EC" font-size="11.5" font-weight="600">检定${esc(checkStr)}</text>
        <text x="152" y="67" text-anchor="start" fill="#E2C285" font-size="11.5" font-weight="600">${esc(multStr)}</text>
        <text x="${cx}" y="117" text-anchor="middle" fill="#9EB5B0" font-size="11.5" font-weight="600">${esc(cultStr)}</text>
        <text x="64" y="67" text-anchor="end" fill="#5AD2BA" font-size="11.5" font-weight="600">${esc(antiLabel)}</text>
      </svg>
    </div>
  </div>`;
}

export function renderSymmetricDaoBodyCabin(heroGender, qiyunMap, openState = true, esc = escapeNypHtml) {
  if (!qiyunMap || typeof qiyunMap !== 'object') return '';
  const hg = String(heroGender || '').trim();
  const isFemale = /女|坤|雌|female/i.test(hg) && !/男/.test(hg);
  const targetSet = isFemale ? KUNZE_SELF_BODY_NAMES : QIANYUAN_SELF_BODY_NAMES;
  const entries = [];

  for (const [name, q] of Object.entries(qiyunMap)) {
    if (!name || name.startsWith('$') || !q || typeof q !== 'object') continue;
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

export function buildXianxiaCrestSvgDataUri(name, realm = '') {
  const seal = extractSealChar(name, '道');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" data-nyp-crest="nyp-crest-svg" viewBox="0 0 240 320">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#172c28"/><stop offset="100%" stop-color="#0d1917"/>
      </linearGradient>
    </defs>
    <rect width="240" height="320" fill="url(#g)"/>
    <circle cx="120" cy="136" r="64" fill="none" stroke="rgba(226,194,133,0.32)" stroke-width="1.5"/>
    <circle cx="120" cy="136" r="52" fill="rgba(226,194,133,0.06)" stroke="rgba(90,210,186,0.24)" stroke-width="1" stroke-dasharray="4 3"/>
    <text x="120" y="152" text-anchor="middle" fill="#E2C285" font-family="serif" font-size="48" font-weight="700">${escapeNypHtml(seal)}</text>
    <text x="120" y="232" text-anchor="middle" fill="#9EB5B0" font-family="sans-serif" font-size="14">${escapeNypHtml(String(realm || '').slice(0, 12))}</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/**
 * Verbatim v0.28 Keep-Alive L1/L2 + 56px FLIP + Vision/System Micro-Tabs + Instant Filter Controller.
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
  try {
    reduceMotion = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  } catch {}

  const animSeq = { left: 0, right: 0 };
  const flipState = {
    left: { token: 0, proxy: null, timer: null, targetEl: null },
    right: { token: 0, proxy: null, timer: null, targetEl: null },
  };
  let syncRightRailFn = () => {};

  const isNarrowMobile = () => Boolean(wrap && wrap.classList.contains('is-mobile-mode'));

  const clearFlip = (side) => {
    const st = flipState[side];
    if (!st) return;
    st.token++;
    if (st.timer) { clearTimeout(st.timer); st.timer = null; }
    if (st.fadeTimer) { clearTimeout(st.fadeTimer); st.fadeTimer = null; }
    if (st.proxy?.parentNode) st.proxy.parentNode.removeChild(st.proxy);
    st.proxy = null;
    if (st.targetEl) { st.targetEl.classList.remove('nyp-flip-hidden'); st.targetEl = null; }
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
    } catch {}
    return 0;
  };

  const getPaneRelRect = (paneEl, el, compensateLayerEl = null) => {
    if (!paneEl || !el) return null;
    const r = el.getBoundingClientRect();
    const pr = paneEl.getBoundingClientRect();
    if (!r || !pr || r.width < 4 || r.height < 4) return null;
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
    };
  };

  /**
   * Computes the visual portrait focus crop-box on L1 so FLIP smoothly interpolates between
   * the actual visible portrait area on L1 and the 56x56 circular avatar on L2 (never exceeding pane bounds).
   */
  const getL1PortraitFocusRect = (paneEl, artEl, side) => {
    const raw = getPaneRelRect(paneEl, artEl);
    if (!raw) return null;
    const pr = paneEl.getBoundingClientRect();
    const paneW = Math.max(80, pr.width || 300);
    const paneH = Math.max(80, pr.height || 400);
    if (side === 'left') {
      // Left L1 `.nyp-char-art-box` fades out on its left edge; focus on the crisp right portrait region
      const focusW = Math.max(56, Math.min(raw.width * 0.72, raw.height * 1.15, paneW * 0.52));
      const focusH = Math.max(56, Math.min(raw.height, paneH * 0.45));
      const left = Math.max(0, Math.min(paneW - focusW, raw.left + raw.width - focusW));
      const top = Math.max(0, Math.min(paneH - focusH, raw.top));
      return {
        left,
        top,
        width: focusW,
        height: focusH,
        cx: left + focusW / 2,
        cy: top + focusH / 2,
      };
    }
    // Right L1 `.nyp-user-l1-art-wrap`: use real visual portrait box clamped inside right pane
    const insetX = Math.min(8, raw.width * 0.04);
    const focusW = Math.max(72, Math.min(raw.width - insetX * 2, paneW - 12));
    const focusH = Math.max(72, Math.min(raw.height, paneH * 0.68));
    const left = Math.max(0, Math.min(paneW - focusW, raw.left + insetX));
    const top = Math.max(0, Math.min(paneH - focusH, raw.top));
    return {
      left,
      top,
      width: focusW,
      height: focusH,
      cx: left + focusW / 2,
      cy: top + focusH / 2,
    };
  };

  const isRealPortraitSrc = (src) => {
    const s = String(src || '').trim();
    if (!s) return false;
    if (/^data:image\/svg\+xml/i.test(s) && (s.includes('nyp-crest-svg') || s.includes('data-nyp-crest'))) {
      return false;
    }
    return true;
  };

  /**
   * Pane-clipped full-size L1 focus-box <-> L2 56px circle portrait FLIP proxy:
   * - Mounted strictly inside `leftPane` / `rightPane` (`overflow: hidden`) so it NEVER crosses the center divider.
   * - Interpolates true L1 portrait focus crop-box <-> L2 56px circular avatar (`left/top/width/height/border-radius`).
   * - Compensates for `.nyp-layer-l2`'s entry `translateY(6px)` offset so landing is dead-center.
   * - On close, keeps `opacity: 1` for the first 65% (~210ms) and fades out over the final 35% (~110ms).
   * - Skips `.is-no-art` and ink-seal crest SVG fallbacks cleanly.
   */
  const runCircularFocusProxy = (side, fromRect, toEl, imgSrc, isOpening, targetL2Layer = null) => {
    const paneEl = side === 'left' ? leftPane : rightPane;
    if (reduceMotion || isNarrowMobile() || !paneEl || !fromRect || !toEl || !isRealPortraitSrc(imgSrc)) {
      return;
    }
    const toRect = isOpening
      ? getPaneRelRect(paneEl, toEl, targetL2Layer)
      : getL1PortraitFocusRect(paneEl, toEl, side);
    if (!toRect) return;
    clearFlip(side);
    const st = flipState[side];
    const myToken = st.token;

    const proxy = document.createElement('div');
    proxy.className = 'nyp-flip-circle';
    proxy.style.left = `${Math.round(fromRect.left)}px`;
    proxy.style.top = `${Math.round(fromRect.top)}px`;
    proxy.style.width = `${Math.round(fromRect.width)}px`;
    proxy.style.height = `${Math.round(fromRect.height)}px`;
    proxy.style.borderRadius = isOpening ? '10px' : '50%';
    proxy.style.opacity = '1';
    proxy.style.transform = 'translate3d(0,0,0)';
    proxy.style.boxShadow = isOpening
      ? '0 10px 26px rgba(0,0,0,0.48)'
      : '0 0 0 3px #0b1614, 0 8px 22px rgba(0,0,0,0.56)';

    const img = document.createElement('img');
    img.src = imgSrc;
    img.alt = '';
    img.decoding = 'async';
    proxy.appendChild(img);

    if (isOpening) {
      toEl.classList.add('nyp-flip-hidden');
      st.targetEl = toEl;
    }
    st.proxy = proxy;
    paneEl.appendChild(proxy);

    void proxy.offsetWidth;
    const ease = 'cubic-bezier(0.22, 1, 0.36, 1)';
    proxy.style.transition = `left 0.32s ${ease}, top 0.32s ${ease}, width 0.32s ${ease}, height 0.32s ${ease}, border-radius 0.32s ${ease}, box-shadow 0.32s ${ease}, opacity 0.11s ease-out`;
    proxy.style.left = `${Math.round(toRect.left)}px`;
    proxy.style.top = `${Math.round(toRect.top)}px`;
    proxy.style.width = `${Math.round(toRect.width)}px`;
    proxy.style.height = `${Math.round(toRect.height)}px`;
    proxy.style.borderRadius = isOpening ? '50%' : '10px';
    proxy.style.boxShadow = isOpening
      ? '0 0 0 3px #0b1614, 0 8px 22px rgba(0,0,0,0.56)'
      : '0 10px 26px rgba(0,0,0,0.36)';

    if (!isOpening) {
      // Keep opacity 1 for the first 65% (~210ms) so the full expansion into the L1 box reads clearly, then fade over the final 35% (~110ms)
      st.fadeTimer = setTimeout(() => {
        if (st.token !== myToken || !st.proxy) return;
        st.proxy.style.opacity = '0';
      }, 210);
    }

    const finish = () => {
      if (st.token !== myToken) return;
      if (st.timer) {
        clearTimeout(st.timer);
        st.timer = null;
      }
      if (st.fadeTimer) {
        clearTimeout(st.fadeTimer);
        st.fadeTimer = null;
      }
      if (st.targetEl) {
        st.targetEl.classList.remove('nyp-flip-hidden');
        st.targetEl = null;
      }
      if (st.proxy?.parentNode) st.proxy.parentNode.removeChild(st.proxy);
      st.proxy = null;
    };
    proxy.addEventListener('transitionend', (ev) => {
      if (ev.target === proxy && (ev.propertyName === 'width' || ev.propertyName === 'left')) finish();
    });
    st.timer = setTimeout(finish, 360);
  };

  const applyLayerState = (layerEl, active, side, seq, immediate) => {
    if (!layerEl) return;
    if (layerEl._nypHideTimer) { clearTimeout(layerEl._nypHideTimer); layerEl._nypHideTimer = null; }
    if (layerEl._nypOnEnd) { layerEl.removeEventListener('transitionend', layerEl._nypOnEnd); layerEl._nypOnEnd = null; }

    if (active) {
      layerEl.style.visibility = 'visible';
      layerEl.style.pointerEvents = 'auto';
      layerEl.classList.add('is-active');
      return;
    }
    layerEl.classList.remove('is-active');
    if (immediate || reduceMotion) {
      layerEl.style.visibility = 'hidden';
      layerEl.style.pointerEvents = 'none';
      return;
    }
    layerEl.style.pointerEvents = 'none';
    const finalizeHide = () => {
      if (animSeq[side] !== seq || layerEl.classList.contains('is-active')) return;
      layerEl.style.visibility = 'hidden';
      layerEl.style.pointerEvents = 'none';
    };
    layerEl._nypOnEnd = (ev) => { if (ev.target === layerEl) finalizeHide(); };
    layerEl.addEventListener('transitionend', layerEl._nypOnEnd);
    layerEl._nypHideTimer = setTimeout(finalizeHide, 310);
  };

  const syncStageClasses = () => {
    const leftOpen = Boolean(leftPane?.classList.contains('is-left-open'));
    const rightOpen = Boolean(rightPane?.classList.contains('is-right-open'));
    stage.classList.toggle('has-left-open', leftOpen);
    stage.classList.toggle('has-right-open', rightOpen);
    if (backdrop) {
      const show = isNarrowMobile() && (leftOpen || rightOpen);
      backdrop.classList.toggle('is-active', show);
      backdrop.style.visibility = show ? 'visible' : '';
    }
  };

  const railObservers = [];

  const bindVerticalRail = (railEl, scrollEl) => {
    if (!railEl || !scrollEl) return () => {};
    const track = railEl.querySelector('.nyp-vrail-track');
    const thumb = railEl.querySelector('.nyp-vrail-thumb');
    const syncThumb = () => {
      if (!track || !thumb) return;
      const maxScroll = Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight);
      const trackH = track.clientHeight || 120;
      const isIdle = maxScroll <= 2;
      railEl.classList.toggle('is-idle', isIdle);
      if (isIdle) {
        thumb.style.height = `${Math.max(28, Math.round(trackH * 0.45))}px`;
        thumb.style.transform = 'translate3d(0,0,0)';
        return;
      }
      const thumbH = Math.max(26, Math.min(trackH - 8, Math.round(trackH * (scrollEl.clientHeight / Math.max(1, scrollEl.scrollHeight)))));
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
        try { track.setPointerCapture(ev.pointerId); } catch {}
        seekFromClientY(ev.clientY);
        const onMove = (me) => seekFromClientY(me.clientY);
        const onEnd = () => {
          railEl.classList.remove('is-dragging');
          track.removeEventListener('pointermove', onMove);
          track.removeEventListener('pointerup', onEnd);
          track.removeEventListener('pointercancel', onEnd);
          try { track.releasePointerCapture(ev.pointerId); } catch {}
        };
        track.addEventListener('pointermove', onMove);
        track.addEventListener('pointerup', onEnd);
        track.addEventListener('pointercancel', onEnd);
      });
    }

    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => syncThumb());
      ro.observe(scrollEl);
      railObservers.push(ro);
    }

    syncThumb();
    return syncThumb;
  };

  const syncLeftRail = bindVerticalRail(stage.querySelector('.nyp-vrail-left'), stage.querySelector('.nyp-left-l1-wrap'));
  const syncAllRails = () => { syncLeftRail(); syncRightRailFn(); };

  if (typeof ResizeObserver !== 'undefined') {
    const stageRo = new ResizeObserver(() => syncAllRails());
    stageRo.observe(stage);
    railObservers.push(stageRo);
  }

  const bindAvatarAndImgEvents = (scope) => {
    scope.querySelectorAll('img[data-fallback-src], .nyp-head-art-img, .nyp-hud-bleed-img').forEach((imgEl) => {
      if (imgEl.dataset.nypImgBound === '1') return;
      imgEl.dataset.nypImgBound = '1';
      imgEl.addEventListener('error', () => {
        const curSrc = imgEl.getAttribute('src') || '';
        const charName = imgEl.getAttribute('data-char-name') || '';
        const isUser = imgEl.getAttribute('data-is-user') === '1';
        const healed = callbacks.onPortraitError?.({ failedUrl: curSrc, charName, isUser, imgEl });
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

      const activateVisionTab = (targetId) => {
        if (!targetId) return;
        view.setAttribute('data-active-vision', targetId);
        let activeTabEl = null;
        view.querySelectorAll('.nyp-vision-tab[data-vision-module]').forEach((b) => {
          const match = b.getAttribute('data-vision-module') === targetId;
          b.classList.toggle('is-active', match);
          b.setAttribute('aria-selected', match ? 'true' : 'false');
          if (match) activeTabEl = b;
        });
        view.querySelectorAll('.nyp-vision-panel[data-vision-panel]').forEach((p) => {
          p.classList.toggle('is-active', p.getAttribute('data-vision-panel') === targetId);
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
        callbacks.onVisionTabChange?.(charName, targetId);
      };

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
        if (typeof ResizeObserver !== 'undefined') {
          const ro = new ResizeObserver(() => syncVisionTabShell(tabShell));
          ro.observe(tabBar);
          railObservers.push(ro);
        }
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
    const emitDetailsOpenState = (det, openState) => {
      if (det.classList.contains('nyp-qy-acc')) {
        callbacks.onQyToggle?.(det.getAttribute('data-qy-key') || '', openState);
      } else if (det.classList.contains('nyp-qianyuan-cabin') || det.classList.contains('nyp-kunze-cabin')) {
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

  const activateCharNodes = (charKey, animateSwitch) => {
    if (!leftPane || !leftL2 || !charKey) return;
    leftPane.setAttribute('data-active-char', charKey);
    leftL2.querySelectorAll('.nyp-char-l2-head').forEach((head) => {
      const match = head.getAttribute('data-char-key') === charKey;
      head.classList.toggle('is-active', match);
      head.classList.remove('is-switching');
      if (match && animateSwitch && !reduceMotion) { void head.offsetWidth; head.classList.add('is-switching'); }
    });
    leftL2.querySelectorAll('.nyp-char-detail-view').forEach((view) => {
      const match = view.getAttribute('data-char-key') === charKey;
      view.classList.toggle('is-active', match);
      view.classList.remove('is-switching');
      if (match) {
        const bodyEl = view.querySelector('.nyp-char-l2-body');
        if (bodyEl) bodyEl.scrollTop = 0;
        // Guarantee at least one vision tab/panel is active if tabs exist
        const tabs = view.querySelectorAll('.nyp-vision-tab[data-vision-module]');
        if (tabs.length > 0 && !view.querySelector('.nyp-vision-tab.is-active')) {
          const firstId = tabs[0].getAttribute('data-vision-module') || '';
          tabs[0].classList.add('is-active');
          tabs[0].setAttribute('aria-selected', 'true');
          view.querySelectorAll('.nyp-vision-panel[data-vision-panel]').forEach((p) => {
            p.classList.toggle('is-active', p.getAttribute('data-vision-panel') === firstId);
          });
        }
        if (animateSwitch && !reduceMotion) { void view.offsetWidth; view.classList.add('is-switching'); }
        callbacks.onCharActiveChange?.(view.getAttribute('data-char-name') || '', charKey);
      }
    });
    leftL2.querySelectorAll('.nyp-rail-item').forEach((item) => {
      item.classList.toggle('is-active', item.getAttribute('data-char-key') === charKey);
    });
    syncAllRails();
    setTimeout(syncAllVisionTabShells, 30);
  };

  const openLeftChar = (charKey, sourceRowEl, opts = {}) => {
    if (!leftPane || !leftL2) return;
    const key = charKey || getDefaultCharKey();
    if (!key) return;
    const immediate = Boolean(opts.immediate);
    hydrateSide('left');
    if (leftPane.classList.contains('is-left-open')) {
      if (leftPane.getAttribute('data-active-char') !== key) activateCharNodes(key, !immediate);
      return;
    }
    const mobile = isNarrowMobile();
    const isNoArtRow = Boolean(sourceRowEl?.classList?.contains('is-no-art'));
    const srcImg = !isNoArtRow ? sourceRowEl?.querySelector('.nyp-char-art-img') : null;
    const srcArtBox = !isNoArtRow ? sourceRowEl?.querySelector('.nyp-char-art-box') : null;
    const imgSrc = srcImg?.getAttribute('src') || '';
    const fromRect =
      !mobile && !immediate && !reduceMotion && !isNoArtRow && srcImg && srcArtBox && isRealPortraitSrc(imgSrc)
        ? getL1PortraitFocusRect(leftPane, srcArtBox, 'left')
        : null;

    if (mobile && rightPane?.classList.contains('is-right-open')) closeRightUser({ immediate });
    const seq = ++animSeq.left;
    clearFlip('left');
    activateCharNodes(key, false);
    leftPane.classList.add('is-left-open');
    if (!mobile && leftL1) applyLayerState(leftL1, false, 'left', seq, immediate);
    applyLayerState(leftL2, true, 'left', seq, immediate);
    syncStageClasses();
    callbacks.onPaneOpenChange?.('left', true);

    if (fromRect && isRealPortraitSrc(imgSrc)) {
      void stage.offsetWidth;
      const targetAvatar = leftL2.querySelector('.nyp-char-l2-head.is-active .nyp-circle-avatar-btn');
      if (targetAvatar) runCircularFocusProxy('left', fromRect, targetAvatar, imgSrc, true, leftL2);
    }
  };

  const closeLeftChar = (opts = {}) => {
    if (!leftPane || !leftL2 || !leftPane.classList.contains('is-left-open')) return;
    const immediate = Boolean(opts.immediate);
    const mobile = isNarrowMobile();
    const seq = ++animSeq.left;
    clearFlip('left');
    const activeKey = leftPane.getAttribute('data-active-char') || '';
    const srcAvatar = leftL2.querySelector('.nyp-char-l2-head.is-active .nyp-circle-avatar-btn');
    const srcImg = srcAvatar?.querySelector('img');
    const imgSrc = srcImg?.getAttribute('src') || '';
    const fromRect =
      !mobile && !immediate && !reduceMotion && srcAvatar && srcImg && isRealPortraitSrc(imgSrc)
        ? getPaneRelRect(leftPane, srcAvatar)
        : null;

    leftPane.classList.remove('is-left-open');
    applyLayerState(leftL2, false, 'left', seq, immediate);
    if (!mobile && leftL1) applyLayerState(leftL1, true, 'left', seq, immediate);
    syncStageClasses();
    callbacks.onPaneOpenChange?.('left', false);

    if (fromRect && activeKey && isRealPortraitSrc(imgSrc)) {
      void stage.offsetWidth;
      let targetRow = null;
      leftPane.querySelectorAll('.nyp-char-row[data-char-key]').forEach((r) => {
        if (r.getAttribute('data-char-key') === activeKey) targetRow = r;
      });
      if (targetRow && !targetRow.classList.contains('is-no-art')) {
        const targetBox = targetRow.querySelector('.nyp-char-art-box');
        if (targetBox) runCircularFocusProxy('left', fromRect, targetBox, imgSrc, false);
      }
    }
    setTimeout(syncAllRails, 40);
  };

  const openRightUser = (opts = {}) => {
    if (!rightPane || !rightL2) return;
    const immediate = Boolean(opts.immediate);
    hydrateSide('right');
    if (rightPane.classList.contains('is-right-open')) return;
    const mobile = isNarrowMobile();
    const srcImg = rightPane.querySelector('.nyp-user-l1-img');
    const srcWrap = rightPane.querySelector('.nyp-user-l1-art-wrap');
    const imgSrc = srcImg?.getAttribute('src') || '';
    const fromRect =
      !mobile && !immediate && !reduceMotion && srcImg && srcWrap && isRealPortraitSrc(imgSrc)
        ? getL1PortraitFocusRect(rightPane, srcWrap, 'right')
        : null;

    if (mobile && leftPane?.classList.contains('is-left-open')) closeLeftChar({ immediate });
    const seq = ++animSeq.right;
    clearFlip('right');
    rightPane.classList.add('is-right-open');
    if (!mobile && rightL1) applyLayerState(rightL1, false, 'right', seq, immediate);
    applyLayerState(rightL2, true, 'right', seq, immediate);
    syncStageClasses();
    callbacks.onPaneOpenChange?.('right', true);

    if (fromRect && isRealPortraitSrc(imgSrc)) {
      void stage.offsetWidth;
      const targetAvatar = rightL2.querySelector('.nyp-user-l2-head .nyp-circle-avatar-btn');
      if (targetAvatar) runCircularFocusProxy('right', fromRect, targetAvatar, imgSrc, true, rightL2);
    }
    setTimeout(syncAllRails, 50);
  };

  const closeRightUser = (opts = {}) => {
    if (!rightPane || !rightL2 || !rightPane.classList.contains('is-right-open')) return;
    const immediate = Boolean(opts.immediate);
    const mobile = isNarrowMobile();
    const seq = ++animSeq.right;
    clearFlip('right');
    const srcAvatar = rightL2.querySelector('.nyp-user-l2-head .nyp-circle-avatar-btn');
    const srcImg = srcAvatar?.querySelector('img');
    const imgSrc = srcImg?.getAttribute('src') || '';
    const fromRect =
      !mobile && !immediate && !reduceMotion && srcAvatar && srcImg && isRealPortraitSrc(imgSrc)
        ? getPaneRelRect(rightPane, srcAvatar)
        : null;

    rightPane.classList.remove('is-right-open');
    applyLayerState(rightL2, false, 'right', seq, immediate);
    if (!mobile && rightL1) applyLayerState(rightL1, true, 'right', seq, immediate);
    syncStageClasses();
    callbacks.onPaneOpenChange?.('right', false);

    if (fromRect && isRealPortraitSrc(imgSrc)) {
      void stage.offsetWidth;
      const targetWrap = rightPane.querySelector('.nyp-user-l1-art-wrap');
      if (targetWrap) runCircularFocusProxy('right', fromRect, targetWrap, imgSrc, false);
    }
  };

  bindAvatarAndImgEvents(stage);
  leftPane?.querySelectorAll('.nyp-char-row[data-char-key]').forEach((row) => {
    row.addEventListener('click', () => openLeftChar(row.getAttribute('data-char-key') || '', row));
  });
  const userL1 = rightPane?.querySelector('.nyp-user-l1');
  if (userL1) {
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
    wrap.__nypSyncRails = syncAllRails;
    wrap.__nypDestroy = () => {
      clearFlip('left');
      clearFlip('right');
      for (const ro of railObservers) {
        try { ro.disconnect(); } catch {}
      }
      railObservers.length = 0;
    };
  }
  setTimeout(syncAllRails, 60);
}
