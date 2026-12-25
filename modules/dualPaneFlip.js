/**
 * Shared-Element Portrait FLIP geometry & batched-read transition controller.
 * Extracted from `modules/nypDualPaneCore.js` to keep FLIP reads batched in a
 * single pre-flight pass without degrading geometry interpolation or sync decode.
 */

import { warnOnce } from '../core/runtimeGuards.js';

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

function getTranslateYOffset(el) {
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
  } catch (err) {
    void err;
    warnOnce('无法读取面板位移，按无偏移处理');
  }
  return 0;
}

function buildRelRectFromPane(paneRect, rect, compensateLayerEl = null) {
  if (!paneRect || !rect || rect.width < 12 || rect.height < 12 || paneRect.width < 100 || paneRect.height < 100) {
    return null;
  }
  const ty = compensateLayerEl ? getTranslateYOffset(compensateLayerEl) : 0;
  const left = rect.left - paneRect.left;
  const top = rect.top - paneRect.top - ty;
  return {
    left,
    top,
    width: rect.width,
    height: rect.height,
    cx: left + rect.width / 2,
    cy: top + rect.height / 2,
    paneWidth: paneRect.width,
    paneHeight: paneRect.height,
  };
}

function readComputedObjectPosition(imgEl) {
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
  } catch (err) {
    void err;
    warnOnce('无法读取立绘焦点，沿用默认位置');
  }
  return 'center top';
}

export function isLeftRowFullPoster(rowEl) {
  return Boolean(rowEl?.closest?.('.nyp-left-l1-wrap[data-visible-chars="1"]'));
}

function resolveLeftRowRightRadiusFromRect(rowEl, boxRect) {
  const fullPoster = isLeftRowFullPoster(rowEl);
  const bw = boxRect && Number(boxRect.width) > 16 ? Number(boxRect.width) : 0;
  const bh = boxRect && Number(boxRect.height) > 16 ? Number(boxRect.height) : 0;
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
    console.warn('[DaoyuanMysticEye][DualPaneFlip] resolveLeftRowRightRadius fallback:', err);
    return buildDualAxis(9, 9, 9, 9);
  }
}

export function createDualPaneFlipController({ isNarrowMobile, isReducedMotion, isCrestPlaceholderSrc }) {
  const flipState = {
    left: { token: 0, proxy: null, ringEl: null, timer: null, fadeTimer: null, fadeRaf: 0, raf1: 0, raf2: 0, onEnd: null, fromEl: null, toEl: null, landingRow: null, landingTimer: null },
    right: { token: 0, proxy: null, ringEl: null, timer: null, fadeTimer: null, fadeRaf: 0, raf1: 0, raf2: 0, onEnd: null, fromEl: null, toEl: null, landingRow: null, landingTimer: null },
  };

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
        console.warn('[DaoyuanMysticEye][DualPaneFlip] clearFlip transitionend cleanup failed:', err);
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
      rowEl,
      anchorEl: artBox,
      imgEl: artImg,
      mediaSource: { kind: 'image', src },
      l1FullPoster: isLeftRowFullPoster(rowEl),
    };
  };

  const resolveLeftL2Anchor = (leftL2, charKey) => {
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
    };
  };

  const resolveRightAnchors = (rightL1, rightL2) => {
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
    };
  };

  const runPortraitFlipMorph = ({
    pane,
    side,
    direction,
    fromEl,
    toEl,
    l1RowEl = null,
    l1ImgEl = null,
    l2ImgEl = null,
    mediaSource,
    l1Radius = 0,
    l1BorderRadius = '',
    l1FullPoster = false,
    l1ObjectPosition = '',
    l2ObjectPosition = '',
    clipViewportEl = null,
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

    // Single batched pre-flight READ phase: gather all rects & computed styles before any DOM writes.
    const paneRect = pane.getBoundingClientRect();
    const rawFromRect = fromEl.getBoundingClientRect();
    const rawToRect = toEl.getBoundingClientRect();
    const rawL2ImgRect = l2ImgEl ? l2ImgEl.getBoundingClientRect() : null;
    const rawClipRect = !clipViewportRect && clipViewportEl ? clipViewportEl.getBoundingClientRect() : null;

    const fromRect = buildRelRectFromPane(paneRect, rawFromRect);
    const toRect = buildRelRectFromPane(paneRect, rawToRect);
    if (!fromRect || !toRect) return false;

    const l1Rect = direction === 'l1-to-l2' ? fromRect : toRect;
    const l2OuterEl = direction === 'l1-to-l2' ? toEl : fromEl;
    const l2Rect = direction === 'l1-to-l2' ? toRect : fromRect;
    const l2ImgRect = rawL2ImgRect ? buildRelRectFromPane(paneRect, rawL2ImgRect) : null;
    const resolvedClipRect = clipViewportRect || (rawClipRect ? buildRelRectFromPane(paneRect, rawClipRect) : null);

    const resolvedL1BorderRadius =
      l1BorderRadius || (l1RowEl ? resolveLeftRowRightRadiusFromRect(l1RowEl, direction === 'l1-to-l2' ? rawFromRect : rawToRect) : '');
    const resolvedL1ObjPos = l1ObjectPosition || readComputedObjectPosition(l1ImgEl);
    const resolvedL2ObjPos = l2ObjectPosition || readComputedObjectPosition(l2ImgEl);

    let l2BorderInset = 0;
    if (!l2ImgRect && l2OuterEl && typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
      try {
        l2BorderInset = parseFloat(window.getComputedStyle(l2OuterEl).borderLeftWidth) || 0;
      } catch (err) {
        console.warn('[DaoyuanMysticEye][DualPaneFlip] l2BorderInset read failed:', err);
      }
    }

    const geom = computePortraitFlipGeometry(l1Rect, l2Rect, {
      direction,
      side,
      paneWidth: fromRect.paneWidth,
      paneHeight: fromRect.paneHeight,
      l1Radius,
      l1BorderRadius: resolvedL1BorderRadius,
      l2ImgRect,
      l2BorderInset,
      l1ObjectPosition: resolvedL1ObjPos,
      l2ObjectPosition: resolvedL2ObjPos,
      clipViewportRect: resolvedClipRect,
    });
    if (!geom.valid) return false;

    const doc = pane.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (!doc) return false;

    // WRITE phase: construct & mount proxy after all layout reads are complete.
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
          console.warn('[DaoyuanMysticEye][DualPaneFlip] transitionend cleanup failed:', err);
        }
      }
      st.onEnd = null;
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

  return {
    clearFlip,
    resolveLeftL1Anchor,
    resolveLeftL2Anchor,
    resolveRightAnchors,
    runPortraitFlipMorph,
  };
}
