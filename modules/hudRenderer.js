/**
 * Isomorphic Verbatim v0.28 `.nyp-*` ShadowDOM Dual-Pane HUD Renderer for 《道渊 5.5》 v1.0.0.
 *
 * Runs identically inside:
 *  1) SillyTavern Main Window (`#nyp-mvu-floating-orb` + `#nyp-mvu-floating-drawer` ShadowRoot + `#nyp-global-lightbox`)
 *  2) AIS Workshop Live Preview (`NyPigmentPreview.tsx` via `mockHostAdapter` mounted inside ShadowRoot)
 *
 * Enforces all 7 locked redlines:
 *  - 100% verbatim v0.28 `.nyp-*` CSS & DOM inside open ShadowRoot (`<style>${buildNypShadowCss(...)}</style>`)
 *  - Keep-Alive L1/L2 `<template class="nyp-l2-tpl">` lazy hydration + 56x56 `.nyp-flip-circle` FLIP + mobile cross-slide drawer
 *  - 147 dedicated sub-instruments embedded inside Char L2 micro-tabs & User L2 `<details class="nyp-sys-cabin">`
 *  - Zero chat-input box interactions, zero fake hash percentages, >=11.5px font floor
 */

import { importExtensionChunk } from '../core/chunkLoader.js';
import {
  computeRealHeroBonuses,
  extractRealFortuneClauses,
  parseRealBoundedPct,
  parseRealDcNumber,
} from '../core/s012Protocol.js';
import {
  isGenderBenderFemaleTarget,
  isQiyunItemSuppressed,
  resolveFortuneVisionDomains,
  resolveQuadrantCopy,
  resolveUserSystemSpec,
} from './fortuneUiRegistry.js';
import {
  bindDualPaneInteractions,
  buildHostFloatingShellCss,
  buildNypShadowCss,
  buildXianxiaCrestSvgDataUri,
  compactRailName,
  escapeNypHtml,
  extractSealChar,
  renderCharStarOrbitInstrument,
  renderMarkPlaqueHtml,
  renderSymmetricDaoBodyCabin,
  renderUserAstrolabeInstrument,
  renderUserDualRingSvg,
  resolveFavDisplay,
  resolveRailGlowDot,
  resolveUserDualRings,
} from './nypDualPaneCore.js';

export const escapeHtml = escapeNypHtml;

function highlightMetricsHtml(rawText) {
  const safe = escapeHtml(rawText || '');
  return safe.replace(
    /(DC\s*[:：]?\s*[+-]?\d+|[×x]\d+(?:\.\d+)?|[+−-]\d+(?:\.\d+)?%|\b\d{1,3}%)/gi,
    '<span class="nyp-num-hl">$1</span>'
  );
}

/**
 * Collects & normalizes characters from `道侣`, `人物`, `灵宠`, and `绝色榜`,
 * strictly honoring the 4 bond field names (`亲密` / `好感` / `亲密度` / `好感度`) and 3 appearance field sets.
 */
export function collectCharactersFromStatData(statData, sidecarData, genderFilterMode, heroGender) {
  const presentSidecar =
    sidecarData?.在场 && typeof sidecarData.在场 === 'object' ? sidecarData.在场 : {};
  const beautyMap =
    statData?.绝色榜 && typeof statData.绝色榜 === 'object' ? statData.绝色榜 : {};
  const list = [];
  const seen = new Set();

  const pushChar = (name, category, rawObj) => {
    const cleanName = String(name || '').trim();
    if (!cleanName || cleanName.startsWith('$') || seen.has(cleanName)) return;
    if (!rawObj || typeof rawObj !== 'object') return;
    seen.add(cleanName);

    const explicitSc =
      presentSidecar[cleanName] && typeof presentSidecar[cleanName] === 'object'
        ? presentSidecar[cleanName]
        : null;
    const hasEmbeddedSidecar = Boolean(
      rawObj.弱点识破 ||
        rawObj.弱点看破 ||
        rawObj.隐藏执念 ||
        rawObj.剧本剧透 ||
        rawObj.灵根鉴识 ||
        rawObj.法则支配 ||
        rawObj.天机洞察 ||
        rawObj.唤醒 !== undefined
    );
    const sc = explicitSc ? { ...rawObj, ...explicitSc } : hasEmbeddedSidecar ? rawObj : null;

    const isSpiritPet = category === '灵宠';
    const isDaolv = category === '道侣';
    const gender = String(rawObj.性别 || sc?.性别 || (category === '绝色榜' ? '女' : '未知')).trim();
    const race = String(rawObj.种族 || (isSpiritPet ? '灵兽' : '人族')).trim();
    const realm = String(rawObj.境界 || '未知').trim();

    const parseSignedBond = (v) => {
      if (typeof v === 'number' && Number.isFinite(v)) {
        return Math.max(-100, Math.min(100, Math.round(v)));
      }
      return parseRealBoundedPct(v);
    };

    const bondVal = isDaolv
      ? parseSignedBond(rawObj.亲密)
      : isSpiritPet
        ? parseSignedBond(rawObj.亲密度)
        : category === '人物'
          ? parseSignedBond(rawObj.好感)
          : null;

    const bondLabel = isDaolv ? '亲密' : isSpiritPet ? '亲密度' : '好感';
    const appearance = isDaolv
      ? [rawObj.外观, rawObj.身高 ? `身高 ${rawObj.身高}` : ''].filter(Boolean).join(' · ')
      : isSpiritPet
        ? String(rawObj.容貌外观 || '')
        : category === '绝色榜'
          ? String(rawObj.仙姿 || rawObj.群芳谱 || '')
          : String(rawObj.描述 || '');

    const rolePlain = isDaolv
      ? '结契道侣'
      : isSpiritPet
        ? `${race} · 契约灵宠`
        : category === '绝色榜'
          ? `${rawObj.头衔 || '绝色仙子'} · 榜${rawObj.排名 || '?'}`
          : String(rawObj.头衔 || rawObj.关系阶段 || '修士');

    const relationStage = isDaolv
      ? String(rawObj.状态 && rawObj.状态 !== '正常' ? rawObj.状态 : '道侣心印')
      : isSpiritPet
        ? '灵兽契约'
        : String(rawObj.关系阶段 || '初识');

    const beautyInfo = beautyMap[cleanName];
    const beautyLore = beautyInfo
      ? [beautyInfo.头衔, beautyInfo.仙姿, beautyInfo.群芳谱].filter(Boolean).join(' · ')
      : '';

    list.push({
      key: `${category}:${cleanName}`,
      name: cleanName,
      category,
      isDaolv,
      isSpiritPet,
      gender,
      race,
      realm,
      rolePlain,
      relation: relationStage,
      bondLabel,
      bondVal,
      appearance: appearance.trim(),
      beautyRank: beautyInfo?.排名 ? `绝色榜·${beautyInfo.排名}` : '',
      beautyLore,
      status: String(sc?.状态简评 || rawObj.状态 || '神色如常').trim(),
      personality: String(rawObj.性格 || '').trim(),
      heartVoice: isDaolv || isSpiritPet ? String(rawObj.心声 || '').trim() : '',
      inSidecar: Boolean(explicitSc || hasEmbeddedSidecar),
      sidecar: sc,
      rawObj,
    });
  };

  for (const [k, v] of Object.entries(statData?.道侣 || {})) pushChar(k, '道侣', v);
  for (const [k, v] of Object.entries(statData?.人物 || {})) pushChar(k, '人物', v);
  for (const [k, v] of Object.entries(statData?.灵宠 || {})) pushChar(k, '灵宠', v);
  for (const [k, v] of Object.entries(beautyMap)) {
    if (presentSidecar[k]) pushChar(k, '绝色榜', v);
  }
  for (const [scName, scObj] of Object.entries(presentSidecar)) {
    if (!seen.has(scName) && scObj && typeof scObj === 'object') {
      pushChar(scName, '人物', {
        性别: scObj.性别 || '未知',
        境界: scObj.境界 || '未知',
        关系阶段: scObj.模式 === '情缘' ? '红尘邂逅' : '在场交涉',
        好感: null,
        状态: scObj.状态简评 || '在场',
        描述: '',
      });
    }
  }

  list.sort((a, b) => {
    if (a.inSidecar !== b.inSidecar) return a.inSidecar ? -1 : 1;
    if (a.isDaolv !== b.isDaolv) return a.isDaolv ? -1 : 1;
    return (b.bondVal ?? -101) - (a.bondVal ?? -101);
  });

  const hg = String(heroGender || '未知').trim();
  const heroIsFemale = /女|坤|雌|female/i.test(hg) && !/男/.test(hg);
  const mode = String(genderFilterMode || 'all');

  return list.filter((c) => {
    if (mode === 'all') return true;
    if (c.isSpiritPet) return mode === 'opposite-only' || mode === 'all';
    const cg = c.gender;
    const isFemale = /女|坤|雌|female/i.test(cg) || isGenderBenderFemaleTarget(c.rawObj);
    const isMale = /男|乾|雄|male/i.test(cg) && !isFemale;
    if (mode === 'female-only') return isFemale;
    if (mode === 'male-only') return isMale;
    if (mode === 'male-strict-female-bi') {
      return heroIsFemale ? true : isFemale || (!isMale && !isFemale);
    }
    if (mode === 'opposite-only') {
      return heroIsFemale ? isMale : isFemale || (!isMale && !isFemale);
    }
    return true;
  });
}

function classifyQiyunChipTone(chipText) {
  const s = String(chipText || '');
  if (/DC|无视|越阶|倍率|[×x]\d/i.test(s)) return 'is-gold';
  if (/神魂|法则|支配|天命|因果/.test(s)) return 'is-violet';
  return '';
}

function resolvePortraitInfo(name, realm, rawObj, portraitsMap) {
  const map = portraitsMap && typeof portraitsMap === 'object' ? portraitsMap : {};
  const fallbackUrl = buildXianxiaCrestSvgDataUri(name, realm);
  const custom = map[name] || (name === '主角' ? map.__user__ : '') || '';
  const cardArt = String(rawObj?.立绘 || rawObj?.头像 || '').trim();
  const url = String(custom || cardArt || fallbackUrl);
  const sourceType = custom ? 'custom' : cardArt ? 'card' : 'fallback';
  return { url, defaultUrl: cardArt || fallbackUrl, fallbackUrl, sourceType };
}

export function createDaoyuanExtensionHud(hostAdapter) {
  const doc = typeof document !== 'undefined' ? document : null;
  if (!doc) {
    return {
      refresh: async () => {},
      setMinimized: () => {},
      toggleMinimized: () => {},
      resetPositions: () => {},
      openCharDetail: () => {},
      openUserSystemPivot: () => {},
      destroy: () => {},
    };
  }

  const embedded = Boolean(hostAdapter.embeddedPreview);
  const mountTarget = hostAdapter.mountTarget || doc.body;

  // Host DOM nodes
  let hostStyleEl = null;
  let floatingOrbEl = null;
  let floatingBackdropEl = null;
  let floatingDrawerEl = null;
  let embeddedHostEl = null;
  let shadowRoot = null;
  let lightboxEl = null;

  if (embedded) {
    embeddedHostEl = doc.createElement('div');
    embeddedHostEl.className = 'nyp-embedded-shadow-host';
    embeddedHostEl.style.cssText = 'width:100%;height:100%;min-height:0;display:flex;flex-direction:column;position:relative;';
    mountTarget.appendChild(embeddedHostEl);
    shadowRoot = embeddedHostEl.attachShadow({ mode: 'open' });
  } else {
    hostStyleEl = doc.getElementById('nyp-mvu-floating-host-style') || doc.createElement('style');
    hostStyleEl.id = 'nyp-mvu-floating-host-style';
    hostStyleEl.setAttribute('data-nyp-native-ext', '1');
    if (!hostStyleEl.parentNode) doc.head.appendChild(hostStyleEl);

    floatingBackdropEl = doc.createElement('div');
    floatingBackdropEl.id = 'nyp-mvu-floating-backdrop';
    floatingBackdropEl.setAttribute('data-nyp-native-ext', '1');
    doc.body.appendChild(floatingBackdropEl);

    floatingOrbEl = doc.createElement('button');
    floatingOrbEl.type = 'button';
    floatingOrbEl.id = 'nyp-mvu-floating-orb';
    floatingOrbEl.setAttribute('data-nyp-native-ext', '1');
    floatingOrbEl.setAttribute('aria-label', '展开道渊魔眼气运视界');
    doc.body.appendChild(floatingOrbEl);

    floatingDrawerEl = doc.createElement('div');
    floatingDrawerEl.id = 'nyp-mvu-floating-drawer';
    floatingDrawerEl.setAttribute('data-nyp-native-ext', '1');
    doc.body.appendChild(floatingDrawerEl);
    shadowRoot = floatingDrawerEl.attachShadow({ mode: 'open' });
  }

  const uiMem = {
    leftOpen: false,
    rightOpen: false,
    activeCharKey: '',
    activeVisionByChar: {},
    activeSysFortune: '',
    sysCabinOpen: true,
    daoBodyOpen: true,
    qyFilter: 'all',
    openQyKeys: new Set(),
  };

  let loadedUserWidgetsMod = null;
  let loadedCharWidgetsMod = null;
  let destroyed = false;

  const detectMobile = () => {
    if (hostAdapter.forcedViewport === 'mobile') return true;
    if (hostAdapter.forcedViewport === 'desktop') return false;
    if (embedded && mountTarget.clientWidth > 0) return mountTarget.clientWidth <= 640;
    return typeof window !== 'undefined' ? window.innerWidth <= 640 : false;
  };

  async function ensureLazyWidgetChunks(statData) {
    const qiyunMap = statData?.主角?.气运;
    if (!qiyunMap || typeof qiyunMap !== 'object') return;
    let needUser = false;
    let needChar = false;
    for (const [qName, qVal] of Object.entries(qiyunMap)) {
      if (!qName || qName.startsWith('$')) continue;
      if (resolveUserSystemSpec(qName, qVal?.效果)) needUser = true;
      if (resolveFortuneVisionDomains(qName, qVal?.效果).length > 0) needChar = true;
    }
    const jobs = [];
    if (needUser && !loadedUserWidgetsMod) {
      jobs.push(importExtensionChunk('modules/userSystemWidgets.js').then((m) => { loadedUserWidgetsMod = m; }));
    }
    if (needChar && !loadedCharWidgetsMod) {
      jobs.push(importExtensionChunk('modules/charVisionWidgets.js').then((m) => { loadedCharWidgetsMod = m; }));
    }
    if (jobs.length > 0) await Promise.all(jobs);
  }

  function openLightbox(meta) {
    if (!doc) return;
    if (lightboxEl?.parentNode) lightboxEl.parentNode.removeChild(lightboxEl);
    lightboxEl = doc.createElement('div');
    lightboxEl.id = 'nyp-global-lightbox';
    lightboxEl.setAttribute('role', 'dialog');
    lightboxEl.setAttribute('aria-modal', 'true');
    lightboxEl.innerHTML = `<div class="nyp-lb-card">
      <div class="nyp-lb-head">
        <div>
          <div class="nyp-lb-title">${escapeHtml(meta.title || meta.charName || '道体立绘')}</div>
          <div class="nyp-lb-sub">${escapeHtml(meta.sub || '')}</div>
        </div>
        <button type="button" class="nyp-lb-btn" data-lb-close="1">关闭 ✕</button>
      </div>
      <div class="nyp-lb-img-wrap">
        <img class="nyp-lb-img" src="${escapeHtml(meta.url || meta.fallbackUrl || '')}" alt="${escapeHtml(meta.charName || '')}" referrerpolicy="no-referrer" />
      </div>
      ${meta.lore ? `<div class="nyp-lb-lore">${escapeHtml(meta.lore)}</div>` : ''}
      <div class="nyp-lb-actions">
        <button type="button" class="nyp-lb-btn" data-lb-close="1">返回画卷</button>
      </div>
    </div>`;
    lightboxEl.addEventListener('click', (ev) => {
      if (ev.target === lightboxEl || ev.target.closest?.('[data-lb-close]')) {
        lightboxEl?.remove();
        lightboxEl = null;
      }
    });
    doc.body.appendChild(lightboxEl);
  }

  function applyFloatingPositions(isMobile, settings, activeCount, isCrisis) {
    if (embedded || !floatingOrbEl || !floatingDrawerEl || !floatingBackdropEl) return;
    const isMin = Boolean(settings?.minimized);
    floatingOrbEl.className = `${isMobile ? 'is-mobile-mode' : 'is-desktop-mode'}${isCrisis ? ' is-crisis' : ''}${!isMin ? ' is-hidden-for-drawer' : ''}`;
    floatingOrbEl.innerHTML = isMobile
      ? `<span class="nyp-orb-glyph">瞳</span><span class="nyp-orb-badge">${activeCount}</span>`
      : `<span>◈ 道渊魔眼 · ${activeCount} 气运</span>`;

    if (isMobile) {
      const dock = settings?.mobileOrbDock || { edge: 'right', y: 240 };
      const vw = window.innerWidth || 390;
      const x = dock.edge === 'left' ? 8 : Math.max(8, vw - 50);
      floatingOrbEl.style.transform = `translate3d(${x}px, ${dock.y || 240}px, 0)`;
      floatingDrawerEl.style.cssText = 'left: 3vw; right: 3vw; top: 7dvh; height: min(82dvh, 660px); width: auto;';
    } else {
      const orbPos = settings?.desktopOrbPos || { x: Math.max(20, (window.innerWidth || 1280) - 210), y: Math.max(40, (window.innerHeight || 800) - 96) };
      floatingOrbEl.style.transform = `translate3d(${orbPos.x}px, ${orbPos.y}px, 0)`;
      const maxW = Math.min(Number(settings?.hudMaxWidthPx) || 940, Math.round((window.innerWidth || 1280) * 0.94));
      const dPos = settings?.desktopDrawerPos;
      const left = dPos && Number.isFinite(dPos.x) ? dPos.x : Math.max(16, Math.round(((window.innerWidth || 1280) - maxW) / 2));
      const top = dPos && Number.isFinite(dPos.y) ? dPos.y : 64;
      floatingDrawerEl.style.cssText = `left:${left}px;top:${top}px;width:${maxW}px;height:min(76dvh, 620px);`;
    }
    floatingDrawerEl.className = `${isMobile ? 'is-mobile-mode' : 'is-desktop-mode'}${!isMin ? ' is-open' : ''}`;
    floatingBackdropEl.className = !isMin && isMobile ? 'is-open is-clickable' : '';
  }

  function bindHostFloatingEvents(isMobile) {
    if (embedded || !floatingOrbEl || !floatingBackdropEl) return;
    floatingBackdropEl.onclick = () => hostAdapter.onUpdateSettings?.({ minimized: true });
    floatingOrbEl.onpointerdown = (ev) => {
      if (ev.button !== 0 && ev.pointerType === 'mouse') return;
      const startX = ev.clientX;
      const startY = ev.clientY;
      const rect = floatingOrbEl.getBoundingClientRect();
      let dragged = false;
      floatingOrbEl.classList.add('is-dragging');
      const onMove = (me) => {
        const dx = me.clientX - startX;
        const dy = me.clientY - startY;
        if (Math.abs(dx) > 4 || Math.abs(dy) > 4) dragged = true;
        if (!dragged) return;
        const nx = Math.max(6, Math.min(window.innerWidth - rect.width - 6, Math.round(rect.left + dx)));
        const ny = Math.max(48, Math.min(window.innerHeight - rect.height - 12, Math.round(rect.top + dy)));
        floatingOrbEl.style.transform = `translate3d(${nx}px, ${ny}px, 0)`;
      };
      const onUp = (ue) => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        floatingOrbEl.classList.remove('is-dragging');
        if (dragged) {
          const ny = Math.max(48, Math.min(window.innerHeight - 60, Math.round(rect.top + (ue.clientY - startY))));
          if (isMobile) {
            hostAdapter.onUpdateSettings?.({ mobileOrbDock: { edge: ue.clientX < window.innerWidth / 2 ? 'left' : 'right', y: ny } });
          } else {
            const nx = Math.max(10, Math.min(window.innerWidth - 180, Math.round(rect.left + (ue.clientX - startX))));
            hostAdapter.onUpdateSettings?.({ desktopOrbPos: { x: nx, y: ny } });
          }
        } else {
          hostAdapter.onUpdateSettings?.({ minimized: false });
        }
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    };
  }

  function renderDualPaneHtml(snap, isMobile) {
    const { statData, sidecarData, settings, portraits, floorLabel, floors } = snap;
    const theme = String(settings?.theme || 'pine-gold');
    const hero = statData?.主角 || {};
    const world = statData?.世界 || {};
    const heroName = String(hero.姓名 || '无名修士').trim() || '无名修士';
    const heroGender = String(hero.性别 || '未知').trim();
    const heroRealm = String(hero.境界 || '凡人（DC:0）').trim();
    const qiyunMap = hero.气运 && typeof hero.气运 === 'object' ? hero.气运 : {};
    const bonuses = computeRealHeroBonuses(heroRealm, qiyunMap);

    const allQiyun = Object.entries(qiyunMap)
      .filter(([k, v]) => k && !k.startsWith('$') && v && typeof v === 'object')
      .map(([name, q]) => {
        const effect = String(q.效果 || sidecarData?.气运补全?.[name] || '').trim();
        const type = String(q.类型 || '被动').trim();
        const useSt = String(q.使用状态 || '常驻').trim();
        const supSt = String(q.压制状态 || '正常').trim();
        const restricted = isQiyunItemSuppressed(q);
        return { name, type, effect, useSt, supSt, restricted };
      });
    const activeQiyun = allQiyun.filter((q) => !q.restricted);
    const restrictedQiyun = allQiyun.filter((q) => q.restricted);

    const hasEmotionHud = activeQiyun.some((q) => q.name === '好感度显示' || q.name === '真·好感度显示');
    const hasTrueFortune = activeQiyun.some((q) => q.name.startsWith('真·') || bonuses.ignoreSuppression);
    const hasAnyOcular = hasEmotionHud || activeQiyun.some((q) => resolveFortuneVisionDomains(q.name, q.effect).length > 0);
    const hasDualAllure = activeQiyun.some((q) => resolveFortuneVisionDomains(q.name, q.effect).includes('resonance'));

    const chars = collectCharactersFromStatData(statData, sidecarData, settings?.genderFilterMode || 'all', heroGender);
    if (chars.length > 0 && !chars.some((c) => c.key === uiMem.activeCharKey)) {
      uiMem.activeCharKey = chars[0].key;
    }

    const l1CharRowsHtml = [];
    const railItemsHtml = [];
    const l2CharHeadsHtml = [];
    const l2CharViewsHtml = [];

    chars.forEach((c, idx) => {
      const isActChar = uiMem.activeCharKey ? c.key === uiMem.activeCharKey : idx === 0;
      const favInfo = resolveFavDisplay(c.bondVal, { isDaolv: c.isDaolv, relationText: c.relation });
      const sealChar = extractSealChar(c.name, '灵');
      const explicitMark = String(c.sidecar?.印记 || c.rawObj?.印记 || '').trim();
      const glowDot = resolveRailGlowDot(c.inSidecar, explicitMark);
      const pInfo = resolvePortraitInfo(c.name, c.realm, c.rawObj, portraits);
      const hasRealArt = pInfo.sourceType !== 'fallback';

      const curTargetDc = parseRealDcNumber(c.realm) || 0;
      const supThreshold = bonuses.crossRealmDelta > 0 ? Math.max(29, bonuses.crossRealmDelta) : 29;
      const suppressed = hasAnyOcular && curTargetDc > 0 && curTargetDc - bonuses.effectiveDc > supThreshold && !hasTrueFortune;

      const quadCopy = resolveQuadrantCopy(heroGender, c.gender, c.isSpiritPet, c.rawObj);
      const mode = c.isSpiritPet
        ? '情缘'
        : c.sidecar?.模式 === '交涉' || quadCopy.quadrant === 'male_to_male'
          ? '交涉'
          : '情缘';
      const isTactic = mode === '交涉';

      const quotePlain = (c.heartVoice && c.heartVoice !== '无' && c.heartVoice !== '未知')
        ? c.heartVoice
        : explicitMark && !explicitMark.includes('未镌刻')
          ? explicitMark
          : c.status || c.appearance || `性格：${c.personality || '清冷矜持'}`;

      const favLabelHtml = `<span class="nyp-mob-hide">当前</span>${escapeHtml(c.bondLabel)}`;
      const favChipText = hasEmotionHud
        ? `<span>${favLabelHtml}</span><strong>${escapeHtml(favInfo.displayText)}</strong>`
        : `<span>${c.inSidecar ? '在场状态' : '名录状态'}</span><strong>${escapeHtml(c.relation)}</strong>`;

      l1CharRowsHtml.push(`<button type="button" class="nyp-char-row${hasRealArt ? '' : ' is-no-art'}" data-char-key="${escapeHtml(c.key)}" data-char-name="${escapeHtml(c.name)}">
        <div class="nyp-char-art-box">${
          hasRealArt
            ? `<img class="nyp-char-art-img" src="${escapeHtml(pInfo.url)}" data-fallback-src="${escapeHtml(pInfo.fallbackUrl)}" data-char-name="${escapeHtml(c.name)}" alt="${escapeHtml(c.name)}" decoding="async" referrerpolicy="no-referrer"><div class="nyp-char-art-mask"></div>`
            : `<div class="nyp-no-art-emblem" aria-hidden="true">${escapeHtml(sealChar)}</div>`
        }</div>
        <div class="nyp-char-row-top">
          <div class="nyp-char-id-line">
            <span class="nyp-seal" aria-hidden="true">${escapeHtml(sealChar)}</span>
            <div class="nyp-char-name-group">
              <span class="nyp-name" data-char-name="${escapeHtml(c.name)}">${escapeHtml(c.name)}</span>
              <span class="nyp-char-role">${escapeHtml(c.rolePlain)}</span>
            </div>
          </div>
          <div class="nyp-c-quote">${escapeHtml(quotePlain)}</div>
          <div class="nyp-fav-box${favInfo.isNegative ? ' is-neg' : ''}">${favChipText}</div>
        </div>
        <div class="nyp-char-row-foot">
          <span class="nyp-char-foot-meta">${c.inSidecar ? '✦ 在场' : '◇ 远游'} · ${escapeHtml(c.realm)}</span>
          <span class="nyp-char-foot-cta">窥视详单 →</span>
        </div>
      </button>`);

      const railGlowHtml = glowDot
        ? `<span class="nyp-rail-glow is-${glowDot}" title="${glowDot === 'mark' ? '已镌印记' : '当前在场'}"></span>`
        : '';
      const railArtHtml = hasRealArt
        ? `<img class="nyp-rail-card-img" src="${escapeHtml(pInfo.url)}" data-fallback-src="${escapeHtml(pInfo.fallbackUrl)}" alt="${escapeHtml(c.name)}" decoding="async" referrerpolicy="no-referrer">`
        : `<span class="nyp-rail-card-seal" aria-hidden="true">${escapeHtml(sealChar)}</span>`;
      const railFavHtml = hasEmotionHud
        ? `<span class="nyp-rail-fav${favInfo.isNegative ? ' is-neg' : ''}">${escapeHtml(favInfo.displayText)}</span>`
        : '';

      railItemsHtml.push(`<button type="button" class="nyp-rail-item${isActChar ? ' is-active' : ''}" data-char-key="${escapeHtml(c.key)}" title="${escapeHtml(c.name)} · ${escapeHtml(c.relation)}">
        ${railGlowHtml}
        ${railArtHtml}
        <span class="nyp-rail-card-foot"><span class="nyp-rail-name">${escapeHtml(compactRailName(c.name))}</span>${railFavHtml}</span>
        <span class="nyp-rail-tone-bar" style="background:${favInfo.toneColor};"></span>
      </button>`);

      const allowEroticMark = !c.isSpiritPet && quadCopy.quadrant !== 'male_to_male';
      const markPlaqueHtml = !suppressed && allowEroticMark && explicitMark
        ? renderMarkPlaqueHtml(explicitMark, escapeHtml)
        : '';

      const lustVal = allowEroticMark ? (parseRealBoundedPct(c.sidecar?.唤醒) ?? 0) : 0;
      const showArousal = hasEmotionHud && !isTactic && allowEroticMark && (hasDualAllure || lustVal > 0);
      const orbitNote = c.appearance || c.heartVoice || c.status;
      const starOrbitHtml = renderCharStarOrbitInstrument(
        {
          favInfo,
          favDisplay: c.bondVal ?? 0,
          hasEmotionHud,
          showArousal,
          lustVal,
          isDaolv: c.isDaolv,
          isPet: c.isSpiritPet,
          isTactic,
          suppressed,
          supThreshold,
          stagePlain: c.relation,
          noteText: orbitNote,
        },
        escapeHtml
      );

      let visionHtml = '';
      let visionCount = 0;
      if (!suppressed && loadedCharWidgetsMod?.renderCharDynamicVisionSection) {
        const visRes = loadedCharWidgetsMod.renderCharDynamicVisionSection(
          {
            qiyunMap,
            heroGender,
            heroBonuses: bonuses,
            charItem: c,
            sidecar: c.sidecar,
            activeDomainId: uiMem.activeVisionByChar[c.name] || '',
          },
          escapeHtml
        );
        visionHtml = visRes.html;
        visionCount = visRes.activeDomains?.length || 0;
        if (visRes.selectedDomainId) uiMem.activeVisionByChar[c.name] = visRes.selectedDomainId;
      }

      const daoxinNum = parseRealBoundedPct(c.rawObj?.道心) ?? 60;
      const lingliNum = parseRealBoundedPct(c.rawObj?.灵力) ?? 100;
      const pureBasicBlock = visionCount === 0
        ? `<div class="nyp-pure-status-row">
            <span>阶段：${escapeHtml(c.relation)}</span><span>·</span><span>状态：${escapeHtml(c.status)}</span><span>·</span><span>性格：${escapeHtml(c.personality || '沉静')}</span><span>·</span><span>道心：${daoxinNum}</span><span>·</span><span>灵力：${lingliNum}%</span>
          </div>`
        : '';

      const realmShort = c.realm.replace(/[（(][^）)]*[）)]/g, '').trim() || c.realm;
      const dcInline = curTargetDc > 0 ? ` (DC:${curTargetDc})` : '';
      const headFavPill = hasEmotionHud && !suppressed
        ? `<span class="nyp-head-fav-pill${favInfo.isNegative ? ' is-neg' : ''}">${escapeHtml(c.bondLabel)} ${escapeHtml(favInfo.displayText)}</span>`
        : '';
      const charHeadRow2 = suppressed
        ? `<span class="nyp-lbl-hostile">${supThreshold > 29 ? `ΔDC&gt;${supThreshold}` : 'ΔDC≥30'} 压制</span><span class="nyp-l2-head-sep">·</span><span>${escapeHtml(realmShort)}${dcInline}</span>`
        : `<span class="nyp-char-l2-role">${escapeHtml(c.beautyRank || c.rolePlain)}</span><span class="nyp-l2-head-sep">·</span><span class="nyp-char-l2-realm" title="${escapeHtml(c.realm)}">${escapeHtml(realmShort)}${dcInline}</span>`;
      const charHeadArt = hasRealArt
        ? `<div class="nyp-head-art-layer is-left" aria-hidden="true"><img class="nyp-head-art-img" src="${escapeHtml(pInfo.url)}" alt="" decoding="async" referrerpolicy="no-referrer"><div class="nyp-head-art-scrim"></div></div>`
        : '';

      l2CharHeadsHtml.push(`<div class="nyp-char-l2-head${isActChar ? ' is-active' : ''}" data-char-key="${escapeHtml(c.key)}">
        ${charHeadArt}
        <button type="button" class="nyp-l2-back-btn" data-nyp-left-back title="返回角色总览">← 返回</button>
        <div class="nyp-char-l2-meta">
          <div class="nyp-char-l2-row1">
            <span class="nyp-name" data-char-name="${escapeHtml(c.name)}">${escapeHtml(c.name)}</span>
            ${headFavPill}
          </div>
          <div class="nyp-char-l2-row2">${charHeadRow2}</div>
        </div>
        <button type="button" class="nyp-circle-avatar-btn nyp-avatar-btn" data-char-name="${escapeHtml(c.name)}" data-portrait-url="${escapeHtml(pInfo.url)}" data-fallback-url="${escapeHtml(pInfo.fallbackUrl)}" data-char-title="${escapeHtml(c.name)}" data-char-sub="${escapeHtml(c.rolePlain)} · ${escapeHtml(c.realm)}" data-char-lore="${escapeHtml((c.beautyLore || c.appearance || '').slice(0, 80))}" title="点击放大查看「${escapeHtml(c.name)}」立绘">
          <img class="nyp-circle-avatar-img" src="${escapeHtml(pInfo.url)}" data-fallback-src="${escapeHtml(pInfo.fallbackUrl)}" alt="${escapeHtml(c.name)}" decoding="async" referrerpolicy="no-referrer">
          <span class="nyp-avatar-zoom">⤢</span>
        </button>
      </div>`);

      l2CharViewsHtml.push(`<div class="nyp-char-detail-view${isActChar ? ' is-active' : ''}" data-char-key="${escapeHtml(c.key)}" data-char-name="${escapeHtml(c.name)}" data-char-mode="${mode}" data-vision-count="${visionCount}">
        <div class="nyp-char-l2-body">
          ${markPlaqueHtml}${starOrbitHtml}${visionHtml}${pureBasicBlock}
        </div>
      </div>`);
    });

    // Right Pane (User L1 + User L2)
    const userPortrait = resolvePortraitInfo(heroName, heroRealm, hero, {
      ...(portraits || {}),
      [heroName]: portraits?.[heroName] || portraits?.主角 || portraits?.__user__ || '',
    });
    const userHasRealArt = userPortrait.sourceType !== 'fallback';
    const userRings = resolveUserDualRings(hero);
    const userRingsSvg = renderUserDualRingSvg(userRings);

    const astrolabeHtml = renderUserAstrolabeInstrument(
      {
        baseDc: bonuses.baseDc,
        fortuneDcBonus: bonuses.bonusDc,
        effectiveDc: bonuses.effectiveDc,
        maxMultiplier: bonuses.maxMultiplier || 1,
        cultivationPct: bonuses.cultivationPct || 0,
        ignoreSuppression: bonuses.ignoreSuppression,
        crossRealmDelta: bonuses.crossRealmDelta || 0,
        activeCount: activeQiyun.length,
      },
      escapeHtml
    );

    const daoBodyHtml = renderSymmetricDaoBodyCabin(heroGender, qiyunMap, uiMem.daoBodyOpen, escapeHtml);

    let sysCabinHtml = '';
    if (loadedUserWidgetsMod?.renderUserSystemPivotCabin) {
      const sysRes = loadedUserWidgetsMod.renderUserSystemPivotCabin(
        statData,
        sidecarData?.ext_panels || {},
        uiMem.activeSysFortune,
        escapeHtml,
        { cabinOpen: uiMem.sysCabinOpen }
      );
      sysCabinHtml = sysRes.html;
      if (sysRes.activeName) uiMem.activeSysFortune = sysRes.activeName;
    }

    let trueTierCount = 0;
    let activatableCount = 0;
    const qCardsHtml = activeQiyun.length > 0
      ? activeQiyun.map((q) => {
          const isTrueTier = Boolean(
            /^真[·・]/.test(q.name) ||
            /真·|逆天|仙品|道源|无视(?:一切|任何|所有)?(?:Δ?DC|境界|位格)?压制/.test(`${q.name} ${q.effect}`)
          );
          const isActivatable = Boolean(
            /主动|催动|发动|施展|开启|切换|可激活/.test(`${q.type} ${q.useSt} ${q.effect}`) ||
            (q.type && !/^(?:常驻|被动)$/.test(q.type))
          );
          if (isTrueTier) trueTierCount += 1;
          if (isActivatable) activatableCount += 1;

          const { clauses, explicitTags } = extractRealFortuneClauses(q.effect);
          const chips = (explicitTags.length > 0 ? explicitTags : [q.useSt || '常驻']).slice(0, 3);
          const chipsHtml = chips
            .map((ch, cIdx) => {
              const tone = classifyQiyunChipTone(ch);
              return `<span class="nyp-qy-chip${tone ? ` ${tone}` : ''}${cIdx === 2 ? ' is-wide-only' : ''}">${escapeHtml(ch)}</span>`;
            })
            .join('');

          const clausesHtml = clauses.slice(0, 3).map((cl, idx) => {
            const lbl = idx === 0 ? '[机制]' : idx === 1 ? '[法则]' : '[细则]';
            const cls = idx === 0 ? 'is-mech' : idx === 1 ? 'is-val' : 'is-rule';
            return `<div class="nyp-qy-clause"><span class="nyp-qy-clause-lbl ${cls}">${lbl}</span><span>${highlightMetricsHtml(cl)}</span></div>`;
          }).join('');

          const mode = uiMem.qyFilter;
          const show = mode === 'all' || (mode === 'true' && isTrueTier) || (mode === 'active' && isActivatable);
          const isOpen = uiMem.openQyKeys.has(q.name);

          return `<details class="nyp-qy-acc${isTrueTier ? ' is-true-tier' : ''}${!show ? ' is-filtered-out' : ''}" data-qy-key="${escapeHtml(q.name)}" data-qy-true="${isTrueTier ? '1' : '0'}" data-qy-active="${isActivatable ? '1' : '0'}"${isOpen ? ' open' : ''}>
            <summary class="nyp-qy-sum">
              <span class="nyp-qy-sum-left">
                <span class="nyp-qy-name">${escapeHtml(q.name)}</span>
                <span class="nyp-qy-chips">${chipsHtml}</span>
              </span>
              <span class="nyp-qy-sum-right"><span class="nyp-qy-chev">▾</span></span>
            </summary>
            <div class="nyp-qy-drawer">${clausesHtml}</div>
          </details>`;
        }).join('')
      : `<div class="nyp-qy-card-off"><div class="nyp-qy-eff-off"><span class="nyp-empty-hint">当前暂无生效中气运${restrictedQiyun.length > 0 ? `（下方有 ${restrictedQiyun.length} 项受限气运）` : '，待开局或奇遇获取后显化'}。</span></div></div>`;

    const qySupBadgeHtml = bonuses.ignoreSuppression
      ? '<span class="nyp-qy-sup-badge">真·无视压制</span>'
      : bonuses.crossRealmDelta > 0
        ? `<span class="nyp-qy-sup-badge">越阶 Δ${bonuses.crossRealmDelta}</span>`
        : '<span class="nyp-qy-sup-badge is-muted">常规 Δ&lt;30</span>';

    const qyFilterBarHtml = `<div class="nyp-qy-filter-bar" role="group" aria-label="气运快速筛选">
      <div class="nyp-qy-filter-group">
        <button type="button" class="nyp-qy-filter-btn${uiMem.qyFilter === 'all' ? ' is-active' : ''}" data-qy-filter="all">全部 ${activeQiyun.length}</button>
        <button type="button" class="nyp-qy-filter-btn${uiMem.qyFilter === 'true' ? ' is-active' : ''}" data-qy-filter="true">真·逆天 ${trueTierCount}</button>
        <button type="button" class="nyp-qy-filter-btn${uiMem.qyFilter === 'active' ? ' is-active' : ''}" data-qy-filter="active">可催动 ${activatableCount}</button>
      </div>
      ${qySupBadgeHtml}
    </div>`;

    const restrictedHtml = restrictedQiyun.length > 0
      ? `<details class="nyp-l2-subfold">
          <summary><span>▸ 受限 / 压制中气运（${restrictedQiyun.length} 项）</span><span class="nyp-qy-chev">▾</span></summary>
          <div class="nyp-qy-list">
            ${restrictedQiyun.map((rq) => `<div class="nyp-qy-card-off">
              <div class="nyp-qy-top"><span class="nyp-qy-name-off">◇ ${escapeHtml(rq.name)}</span><span class="nyp-qy-st-off">${escapeHtml(rq.supSt !== '正常' ? rq.supSt : rq.useSt)}</span></div>
              <div class="nyp-qy-eff-off">${rq.effect ? highlightMetricsHtml(rq.effect) : '（暂无气运效果说明）'}</div>
            </div>`).join('')}
          </div>
        </details>`
      : '';

    const jadeEntries = Object.entries(statData?.玉简 || {}).filter(([k]) => !k.startsWith('$'));
    const spiritLines = Array.isArray(statData?.$器灵台词) ? statData.$器灵台词 : [];
    const jadeSlipHtml = jadeEntries.length > 0 || spiritLines.length > 0
      ? `<details class="nyp-l2-subfold">
          <summary><span>▸ 传讯玉简 &amp; 器灵（×${jadeEntries.length}）</span><span class="nyp-qy-chev">▾</span></summary>
          <div class="nyp-mod-box nyp-mod-cyan">
            ${spiritLines.length > 0 ? `<div style="margin-bottom:4px;">♡ 器灵：${escapeHtml(spiritLines[spiritLines.length - 1])}</div>` : ''}
            ${jadeEntries.length > 0
              ? jadeEntries.slice(0, 4).map(([fName, info]) => {
                  const favSeg = hasEmotionHud ? `（好感 ${escapeHtml(info?.好感度 ?? '—')}）` : '';
                  return `<div><strong>✦ ${escapeHtml(fName)}</strong>${favSeg}</div>`;
                }).join('')
              : '<div>暂无传讯记录</div>'}
          </div>
        </details>`
      : '';

    const summaryMetrics = [
      bonuses.ignoreSuppression
        ? '真·无视ΔDC压制'
        : bonuses.crossRealmDelta > 0
          ? `越阶上限 Δ${bonuses.crossRealmDelta}`
          : '常规 ΔDC<30',
    ];
    if ((bonuses.maxMultiplier || 1) > 1) summaryMetrics.push(`倍率 ×${bonuses.maxMultiplier}`);
    if ((bonuses.cultivationPct || 0) > 0) summaryMetrics.push(`修炼 +${bonuses.cultivationPct}%`);

    const dcChunksHtml = bonuses.bonusDc !== 0
      ? `<span class="nyp-dc-chunk">基准 DC ${bonuses.baseDc}</span><span class="nyp-dc-chunk">${bonuses.bonusDc > 0 ? '+' : '−'} 气运 ${Math.abs(bonuses.bonusDc)}</span><span class="nyp-dc-chunk">= 有效 DC ${bonuses.effectiveDc}</span>`
      : `<span class="nyp-dc-chunk">基准 DC ${bonuses.baseDc}</span><span class="nyp-dc-chunk">= 有效 DC ${bonuses.effectiveDc}</span>`;

    const heroRealmShort = heroRealm.replace(/[（(][^）)]*[）)]/g, '').trim() || heroRealm;
    const heroHeadRow2Parts = [`<span class="nyp-char-l2-realm">${escapeHtml(heroRealmShort)}</span>`];
    if (userRings.outer) heroHeadRow2Parts.push(`<span><i class="nyp-ring-dot is-gold"></i>${escapeHtml(userRings.outer.label)}${userRings.outer.pct}%</span>`);
    if (userRings.inner) heroHeadRow2Parts.push(`<span><i class="nyp-ring-dot is-jade"></i>${escapeHtml(userRings.inner.label)}${userRings.inner.pct}%</span>`);

    const userHeadArt = userHasRealArt
      ? `<div class="nyp-head-art-layer is-right" aria-hidden="true"><img class="nyp-head-art-img" src="${escapeHtml(userPortrait.url)}" alt="" decoding="async" referrerpolicy="no-referrer"><div class="nyp-head-art-scrim"></div></div>`
      : '';
    const hudBleedHtml = userHasRealArt
      ? `<div class="nyp-hud-bleed-layer" aria-hidden="true"><img class="nyp-hud-bleed-img" src="${escapeHtml(userPortrait.url)}" alt="" decoding="async" referrerpolicy="no-referrer"><div class="nyp-hud-bleed-scrim"></div></div>`
      : '';
    const leftEmptyHtml = l1CharRowsHtml.length === 0
      ? '<div class="nyp-empty-pane">当前暂无在场或名录人物，待剧情推进后自动收纳入卷</div>'
      : l1CharRowsHtml.join('\n');

    const worldLoc = String(world.当前地点 || '玄天界').trim();
    const worldTime = String(world.当前时间 || '').trim();
    const crisis = String(world.危机程度 || '无').trim();
    const metaLine = `${worldLoc}${worldTime && worldTime !== '未知' ? ` · ${worldTime}` : ''} · 危机：${crisis}`;
    const floorTag = String(floorLabel || '最新楼层');
    const hasFloorNav = Array.isArray(floors) && floors.length > 1;

    const topBarHtml = isMobile
      ? `<div class="nyp-hud-bar is-mobile-bar" data-role="hud-drag-bar">
          <div class="nyp-hud-row1">
            <div class="nyp-hud-title">◈ 道渊·魔眼视界</div>
            <div class="nyp-hud-ops">
              <span class="nyp-hud-floor-tag">${escapeHtml(floorTag)}</span>
              <button type="button" class="nyp-hud-btn" data-hud-act="minimize" title="收起为灵瞳悬浮球">收起 ✕</button>
            </div>
          </div>
          <div class="nyp-hud-row2">${escapeHtml(metaLine)}</div>
        </div>`
      : `<div class="nyp-hud-bar is-desktop-bar" data-role="hud-drag-bar">
          <div class="nyp-hud-title">
            <span>◈ 道渊·魔眼万象气运视界</span>
            <span class="nyp-hud-meta">${escapeHtml(metaLine)}</span>
          </div>
          <div class="nyp-hud-ops">
            <span class="nyp-hud-floor-tag">${escapeHtml(floorTag)}</span>
            ${hasFloorNav ? `<button type="button" class="nyp-hud-btn" data-hud-act="latest-floor" title="回到最新楼层">最新层</button>` : ''}
            <button type="button" class="nyp-hud-btn" data-hud-act="minimize" title="收起为灵瞳悬浮窗">收起 —</button>
          </div>
        </div>`;

    const deviceCls = isMobile ? 'is-mobile-mode' : 'is-desktop-mode';
    const isLatestFloor = !floorTag.includes('快照');

    const bodyShellHtml = settings?.minimized && embedded
      ? `<div class="nyp-preview-orb-stage">
          <button type="button" class="nyp-preview-orb-btn ${isMobile ? 'is-mobile-orb' : 'is-desktop-orb'}" data-hud-act="expand" aria-label="展开道渊魔眼气运视界">
            ${isMobile
              ? `<span>瞳</span><span class="nyp-orb-badge">${activeQiyun.length}</span>`
              : `<span>◈ 道渊魔眼 · ${activeQiyun.length} 气运（DC ${bonuses.effectiveDc}）</span>`}
          </button>
        </div>`
      : `<div class="nyp-hud-shell${embedded ? ' is-embedded-preview' : ''}">
          ${topBarHtml}
          <div class="nyp-hud-scroll">
            <div class="nyp-wrap is-hud-mode ${deviceCls}" data-device-mode="${isMobile ? 'mobile' : 'desktop'}">
              <div class="nyp-body">
                <div class="nyp-stage">
                  ${hudBleedHtml}
                  <div class="nyp-drawer-backdrop" aria-hidden="true"></div>
                  <div class="nyp-pane nyp-pane-left"${uiMem.activeCharKey ? ` data-active-char="${escapeHtml(uiMem.activeCharKey)}"` : ''}>
                    <div class="nyp-layer-l1 is-left-l1 is-active">
                      <div class="nyp-vrail nyp-vrail-left" aria-label="角色列表翻页条">
                        <button type="button" class="nyp-vrail-btn" data-rail-dir="up" title="向上翻页">▲</button>
                        <div class="nyp-vrail-track"><div class="nyp-vrail-thumb"></div></div>
                        <button type="button" class="nyp-vrail-btn" data-rail-dir="down" title="向下翻页">▼</button>
                      </div>
                      <div class="nyp-left-l1-wrap">${leftEmptyHtml}</div>
                    </div>
                    <div class="nyp-layer-l2 is-left-l2 nyp-left-l2-wrap">
                      <template class="nyp-l2-tpl">
                        <div class="nyp-left-l2-head-stack">${l2CharHeadsHtml.join('\n')}</div>
                        <div class="nyp-left-l2-lower">
                          <div class="nyp-char-rail-wrap">
                            <div class="nyp-char-rail">${railItemsHtml.join('\n')}</div>
                            <div class="nyp-scroll-fade-bot" aria-hidden="true"></div>
                          </div>
                          <div class="nyp-left-l2-main">
                            ${l2CharViewsHtml.join('\n')}
                            <div class="nyp-scroll-fade-bot" aria-hidden="true"></div>
                          </div>
                        </div>
                      </template>
                    </div>
                  </div>
                  <div class="nyp-split-divider" aria-hidden="true"></div>
                  <div class="nyp-pane nyp-pane-right">
                    <div class="nyp-layer-l1 is-right-l1 is-active">
                      <div class="nyp-user-l1" role="button" tabindex="0" title="点击展开主角气运二级详单">
                        <div class="nyp-user-l1-art-wrap">
                          <img class="nyp-user-l1-img" src="${escapeHtml(userPortrait.url)}" data-fallback-src="${escapeHtml(userPortrait.fallbackUrl)}" data-char-name="${escapeHtml(heroName)}" alt="${escapeHtml(heroName)}" decoding="async" referrerpolicy="no-referrer">
                          <div class="nyp-user-l1-fade"></div>
                        </div>
                        <div class="nyp-user-l1-badge-top">◈ ${escapeHtml(heroName)} · ${escapeHtml(heroRealm)}</div>
                        <div class="nyp-user-l1-summary">
                          <div class="nyp-user-sum-head">
                            <span class="nyp-user-sum-title">◈ 气运总加成 · ${activeQiyun.length} 项</span>
                            <span class="nyp-user-sum-dc">${dcChunksHtml}</span>
                          </div>
                          <div class="nyp-user-sum-metrics">${summaryMetrics.map((m) => `<span class="nyp-metric-item">${escapeHtml(m)}</span>`).join('')}</div>
                        </div>
                      </div>
                    </div>
                    <div class="nyp-layer-l2 is-right-l2 nyp-user-l2">
                      <template class="nyp-l2-tpl">
                        <div class="nyp-user-l2-head">
                          ${userHeadArt}
                          <div class="nyp-user-ring-box">
                            ${userRingsSvg}
                            <button type="button" class="nyp-circle-avatar-btn nyp-avatar-btn" data-char-name="${escapeHtml(heroName)}" data-portrait-url="${escapeHtml(userPortrait.url)}" data-fallback-url="${escapeHtml(userPortrait.fallbackUrl)}" data-char-title="${escapeHtml(heroName)}" data-char-sub="${escapeHtml(heroRealm)}" data-char-lore="主角道体与气运总览" title="点击放大查看主角立绘">
                              <img class="nyp-circle-avatar-img" src="${escapeHtml(userPortrait.url)}" data-fallback-src="${escapeHtml(userPortrait.fallbackUrl)}" alt="${escapeHtml(heroName)}" decoding="async" referrerpolicy="no-referrer">
                              <span class="nyp-avatar-zoom">⤢</span>
                            </button>
                          </div>
                          <div class="nyp-user-l2-meta">
                            <div class="nyp-user-l2-row1"><span class="nyp-name" data-char-name="${escapeHtml(heroName)}">${escapeHtml(heroName)}</span></div>
                            <div class="nyp-user-l2-row2" title="${escapeHtml(heroRealm)}">${heroHeadRow2Parts.join('<span class="nyp-l2-head-sep">·</span>')}</div>
                          </div>
                          <button type="button" class="nyp-l2-back-btn" data-nyp-right-back title="收起主角气运返回立绘总览">← 返回</button>
                        </div>
                        <div class="nyp-user-l2-body-wrap">
                          <div class="nyp-user-l2-scroll">
                            ${astrolabeHtml}
                            ${daoBodyHtml}
                            ${sysCabinHtml}
                            ${qyFilterBarHtml}
                            <div class="nyp-qy-list">${qCardsHtml}</div>
                            ${restrictedHtml}
                            ${jadeSlipHtml}
                          </div>
                          <div class="nyp-scroll-fade-bot" aria-hidden="true"></div>
                          <div class="nyp-vrail nyp-vrail-right" aria-label="气运列表翻页条">
                            <button type="button" class="nyp-vrail-btn" data-rail-dir="up" title="向上翻页">▲</button>
                            <div class="nyp-vrail-track"><div class="nyp-vrail-thumb"></div></div>
                            <button type="button" class="nyp-vrail-btn" data-rail-dir="down" title="向下翻页">▼</button>
                          </div>
                        </div>
                      </template>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>`;

    return {
      html: `<style>${buildNypShadowCss(theme, { isLatestFloor })}</style>${bodyShellHtml}`,
      activeCount: activeQiyun.length,
      isCrisis: Boolean(crisis && !/^(?:无|低|平稳|安全)$/.test(crisis)),
      chars,
    };
  }

  function bindShadowEvents(isMobile) {
    if (!shadowRoot) return;
    shadowRoot.querySelector('[data-hud-act="minimize"]')?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      hostAdapter.onUpdateSettings?.({ minimized: true });
      if (embedded) void refresh();
    });
    shadowRoot.querySelector('[data-hud-act="expand"]')?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      hostAdapter.onUpdateSettings?.({ minimized: false });
      if (embedded) void refresh();
    });
    shadowRoot.querySelector('[data-hud-act="latest-floor"]')?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      hostAdapter.onSelectFloor?.('latest');
      void refresh();
    });

    if (!embedded && !isMobile && floatingDrawerEl) {
      const dragBar = shadowRoot.querySelector('[data-role="hud-drag-bar"]');
      if (dragBar) {
        dragBar.addEventListener('pointerdown', (ev) => {
          if (ev.button !== 0 || ev.target.closest?.('button')) return;
          const startX = ev.clientX;
          const startY = ev.clientY;
          const rect = floatingDrawerEl.getBoundingClientRect();
          floatingDrawerEl.classList.add('is-dragging');
          const onMove = (me) => {
            const nx = Math.max(8, Math.min(window.innerWidth - 260, Math.round(rect.left + (me.clientX - startX))));
            const ny = Math.max(8, Math.min(window.innerHeight - 120, Math.round(rect.top + (me.clientY - startY))));
            floatingDrawerEl.style.left = `${nx}px`;
            floatingDrawerEl.style.top = `${ny}px`;
          };
          const onUp = (ue) => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            floatingDrawerEl.classList.remove('is-dragging');
            const nx = Math.max(8, Math.min(window.innerWidth - 260, Math.round(rect.left + (ue.clientX - startX))));
            const ny = Math.max(8, Math.min(window.innerHeight - 120, Math.round(rect.top + (ue.clientY - startY))));
            hostAdapter.onUpdateSettings?.({ desktopDrawerPos: { x: nx, y: ny } });
          };
          window.addEventListener('pointermove', onMove);
          window.addEventListener('pointerup', onUp);
        });
      }
    }

    bindDualPaneInteractions(shadowRoot, {
      onAvatarZoom: (meta) => openLightbox(meta),
      onPaneOpenChange: (side, isOpen) => {
        if (side === 'left') uiMem.leftOpen = isOpen;
        else uiMem.rightOpen = isOpen;
      },
      onCharActiveChange: (_charName, charKey) => {
        if (charKey) uiMem.activeCharKey = charKey;
      },
      onVisionTabChange: (charName, domainId) => {
        if (charName && domainId) uiMem.activeVisionByChar[charName] = domainId;
      },
      onQyFilterChange: (mode) => {
        uiMem.qyFilter = mode || 'all';
      },
      onSysCabinToggle: (isOpen) => {
        uiMem.sysCabinOpen = Boolean(isOpen);
      },
      onSysFortuneSelect: (fName) => {
        if (fName) {
          uiMem.activeSysFortune = fName;
          hostAdapter.onUpdateSettings?.({ focusedSystemFortune: fName });
        }
      },
      onL2Hydrated: (side) => {
        if (side === 'right') {
          shadowRoot.querySelectorAll('.nyp-qianyuan-cabin, .nyp-kunze-cabin').forEach((cab) => {
            cab.addEventListener('toggle', () => { uiMem.daoBodyOpen = Boolean(cab.open); });
          });
          shadowRoot.querySelectorAll('.nyp-qy-acc[data-qy-key]').forEach((acc) => {
            acc.addEventListener('toggle', () => {
              const k = acc.getAttribute('data-qy-key') || '';
              if (!k) return;
              if (acc.open) uiMem.openQyKeys.add(k);
              else uiMem.openQyKeys.delete(k);
            });
          });
        }
      },
    });

    const wrap = shadowRoot.querySelector('.nyp-wrap');
    if (wrap) {
      if (uiMem.leftOpen && (!isMobile || !uiMem.rightOpen)) {
        wrap.__nypOpenLeftChar?.(uiMem.activeCharKey, null, { immediate: true });
      }
      if (uiMem.rightOpen) {
        wrap.__nypOpenRightUser?.({ immediate: true });
      }
    }
  }

  async function refresh() {
    if (destroyed || !shadowRoot) return;
    const snap = hostAdapter.getSnapshot();
    const { statData, settings, activeOnDaoyuan } = snap;

    if (!activeOnDaoyuan || settings?.enabled === false) {
      shadowRoot.innerHTML = '';
      if (!embedded) {
        if (floatingOrbEl) floatingOrbEl.style.display = 'none';
        if (floatingDrawerEl) floatingDrawerEl.style.display = 'none';
        if (floatingBackdropEl) floatingBackdropEl.className = '';
      }
      return;
    }

    if (!embedded) {
      if (floatingOrbEl) floatingOrbEl.style.display = '';
      if (floatingDrawerEl) floatingDrawerEl.style.display = '';
      if (hostStyleEl) hostStyleEl.textContent = buildHostFloatingShellCss(settings?.theme || 'pine-gold');
    }

    await ensureLazyWidgetChunks(statData);
    if (destroyed || !shadowRoot) return;

    const isMobile = detectMobile();
    const rendered = renderDualPaneHtml(snap, isMobile);
    shadowRoot.innerHTML = rendered.html;
    bindShadowEvents(isMobile);

    if (!embedded) {
      applyFloatingPositions(isMobile, settings, rendered.activeCount, rendered.isCrisis);
      bindHostFloatingEvents(isMobile);
    }
  }

  const onResize = () => {
    if (!destroyed) void refresh();
  };
  if (typeof window !== 'undefined') window.addEventListener('resize', onResize);

  return {
    refresh,
    setMinimized(minimized) {
      hostAdapter.onUpdateSettings?.({ minimized: Boolean(minimized) });
      void refresh();
    },
    toggleMinimized() {
      const cur = Boolean(hostAdapter.getSnapshot()?.settings?.minimized);
      hostAdapter.onUpdateSettings?.({ minimized: !cur });
      void refresh();
    },
    resetPositions() {
      hostAdapter.onUpdateSettings?.({
        desktopOrbPos: null,
        desktopDrawerPos: null,
        mobileOrbDock: { edge: 'right', y: 240 },
      });
      void refresh();
    },
    openCharDetail(charName) {
      if (!shadowRoot) return;
      const wrap = shadowRoot.querySelector('.nyp-wrap');
      const rows = shadowRoot.querySelectorAll('.nyp-char-row[data-char-key]');
      let targetKey = '';
      rows.forEach((r) => {
        if (r.getAttribute('data-char-name') === charName) targetKey = r.getAttribute('data-char-key') || '';
      });
      if (targetKey) {
        uiMem.activeCharKey = targetKey;
        uiMem.leftOpen = true;
        wrap?.__nypOpenLeftChar?.(targetKey, null, { immediate: false });
      }
    },
    openUserSystemPivot(fortuneName) {
      if (fortuneName) {
        uiMem.activeSysFortune = fortuneName;
        uiMem.sysCabinOpen = true;
      }
      uiMem.rightOpen = true;
      void refresh();
    },
    destroy() {
      destroyed = true;
      if (typeof window !== 'undefined') window.removeEventListener('resize', onResize);
      floatingOrbEl?.remove();
      floatingBackdropEl?.remove();
      floatingDrawerEl?.remove();
      hostStyleEl?.remove();
      embeddedHostEl?.remove();
      lightboxEl?.remove();
    },
  };
}
