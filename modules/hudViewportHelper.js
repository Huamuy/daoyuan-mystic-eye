/**
 * Pure browser-native ES Module helper for HUD viewport bounds, ultra-narrow drawer width
 * (`< 316px` safe-margin shrink), and `chatId + floorIdx + swipeId` zero-safe signature identity
 * (`modules/hudViewportHelper.js`).
 */

import { getParallelFloorStateForStat } from '../core/parallelFloorStore.js';

function hasExplicitValue(v) {
  return v !== undefined && v !== null && v !== '';
}

/**
 * Measures real viewport / container bounds without any hardcoded `320px` minimum width clamp.
 * Returns `ready: false` when the container/window has not completed layout yet (`width <= 0`)
 * so callers can defer measurement via `requestAnimationFrame` instead of assuming a 960px desktop.
 */
export function measureHudViewportBounds({
  embedded = false,
  mountTarget = null,
  win = null,
  doc = null,
  lastBounds = null,
  forcedDeviceMode = null,
} = {}) {
  if (embedded && mountTarget) {
    const cw = Number(mountTarget.clientWidth) || 0;
    const ch = Number(mountTarget.clientHeight) || 0;
    const rect =
      (cw <= 0 || ch <= 0) && typeof mountTarget.getBoundingClientRect === 'function'
        ? mountTarget.getBoundingClientRect()
        : null;
    const rawW = cw > 0 ? cw : rect && rect.width > 0 ? Math.floor(rect.width) : 0;
    const rawH = ch > 0 ? ch : rect && rect.height > 0 ? Math.floor(rect.height) : 0;
    if (rawW > 0) {
      return {
        vw: Math.round(rawW),
        vh: rawH > 0 ? Math.round(rawH) : lastBounds?.vh || 680,
        vvLeft: 0,
        vvTop: 0,
        ready: true,
      };
    }
    const vv = win?.visualViewport;
    const winW =
      (vv && Number.isFinite(vv.width) && vv.width > 0 ? vv.width : 0) ||
      (Number.isFinite(win?.innerWidth) && win.innerWidth > 0 ? win.innerWidth : 0);
    const winH =
      (vv && Number.isFinite(vv.height) && vv.height > 0 ? vv.height : 0) ||
      (Number.isFinite(win?.innerHeight) && win.innerHeight > 0 ? win.innerHeight : 0);
    return {
      vw:
        (lastBounds?.ready ? lastBounds.vw : 0) ||
        (winW > 0 ? Math.floor(winW) : forcedDeviceMode === 'desktop' ? 960 : 320),
      vh: (lastBounds?.ready ? lastBounds.vh : 0) || (winH > 0 ? Math.floor(winH) : 680),
      vvLeft: 0,
      vvTop: 0,
      ready: false,
    };
  }

  const vv = win?.visualViewport;
  const vvW = vv && Number.isFinite(vv.width) && vv.width > 0 ? vv.width : 0;
  const winW = Number.isFinite(win?.innerWidth) && win.innerWidth > 0 ? win.innerWidth : 0;
  const docW =
    Number.isFinite(doc?.documentElement?.clientWidth) && doc.documentElement.clientWidth > 0
      ? doc.documentElement.clientWidth
      : 0;
  const rawVw = vvW > 0 ? vvW : winW > 0 && docW > 0 ? Math.min(winW, docW) : winW || docW;

  const vvH = vv && Number.isFinite(vv.height) && vv.height > 0 ? vv.height : 0;
  const winH = Number.isFinite(win?.innerHeight) && win.innerHeight > 0 ? win.innerHeight : 0;
  const docH =
    Number.isFinite(doc?.documentElement?.clientHeight) && doc.documentElement.clientHeight > 0
      ? doc.documentElement.clientHeight
      : 0;
  const rawVh = vvH > 0 ? vvH : winH || docH;

  const vvLeft = vv && Number.isFinite(vv.offsetLeft) ? Math.round(vv.offsetLeft) : 0;
  const vvTop = vv && Number.isFinite(vv.offsetTop) ? Math.round(vv.offsetTop) : 0;

  if (rawVw > 0) {
    return {
      vw: Math.floor(rawVw),
      vh: rawVh > 0 ? Math.floor(rawVh) : lastBounds?.vh || 800,
      vvLeft,
      vvTop,
      ready: true,
    };
  }

  return {
    vw: (lastBounds?.ready ? lastBounds.vw : 0) || (forcedDeviceMode === 'desktop' ? 960 : 320),
    vh: (lastBounds?.ready ? lastBounds.vh : 0) || (rawVh > 0 ? Math.floor(rawVh) : 680),
    vvLeft,
    vvTop,
    ready: false,
  };
}

/**
 * Computes mobile drawer outer width (`border-box`) with `>= 8px` horizontal safe margin on each side:
 *  - `239 / 255 / 293 / 320 px` viewports -> `223 / 239 / 277 / 301 px`
 *  - Zero regression at `>= 320px`.
 */
export function computeMobileHudDrawerWidth(vw) {
  const numVw = Number(vw) || 0;
  const available = Math.max(0, Math.floor(numVw) - 16);
  return Math.min(available, Math.max(Math.min(300, available), Math.round(numVw * 0.94)));
}

/**
 * Extracts `chatId + floorIdx + swipeId` from `snap.fateState?.parallelFloorState` and `snap`,
 * strictly preserving integer `0` as `'0'` (never swallowing `0` with `||`).
 */
export function extractHudTargetIdentity(snap, hostAdapter = null) {
  const pf =
    snap?.fateState?.parallelFloorState ||
    getParallelFloorStateForStat(snap?.statData) ||
    null;
  const stCtx = typeof hostAdapter?.getStContext === 'function' ? hostAdapter.getStContext() : null;

  let chatId = 'default';
  for (const candidate of [
    pf?.chatId,
    snap?.fateState?.chatId,
    snap?.chatId,
    snap?.bindingMeta?.chatId,
    stCtx?.chatId,
    stCtx?.characterId,
  ]) {
    if (hasExplicitValue(candidate)) {
      const clean = String(candidate).trim();
      if (clean) {
        chatId = clean;
        break;
      }
    }
  }

  let floorKey = 'latest';
  if (Number.isInteger(pf?.floorIdx)) {
    floorKey = String(pf.floorIdx);
  } else if (hasExplicitValue(snap?.floorId)) {
    floorKey = String(snap.floorId);
  } else if (hasExplicitValue(snap?.sidecarFloorId)) {
    floorKey = String(snap.sidecarFloorId);
  } else if (hasExplicitValue(snap?.bindingMeta?.floor)) {
    floorKey = String(snap.bindingMeta.floor);
  } else if (Array.isArray(stCtx?.chat)) {
    floorKey = String(stCtx.chat.length - 1);
  }

  let swipeKey = '0';
  if (Number.isInteger(pf?.swipeId)) {
    swipeKey = String(pf.swipeId);
  } else if (hasExplicitValue(snap?.swipeId)) {
    swipeKey = String(snap.swipeId);
  } else if (hasExplicitValue(snap?.bindingMeta?.swipe)) {
    swipeKey = String(snap.bindingMeta.swipe);
  } else if (Array.isArray(stCtx?.chat) && stCtx.chat.length > 0) {
    const parsedFloor = /^\d+$/.test(floorKey) ? Number(floorKey) : stCtx.chat.length - 1;
    const msg = parsedFloor >= 0 && parsedFloor < stCtx.chat.length ? stCtx.chat[parsedFloor] : stCtx.chat.at(-1);
    swipeKey = Number.isInteger(msg?.swipe_id) ? String(msg.swipe_id) : '0';
  }

  return {
    chatId,
    floorKey,
    swipeKey,
    signaturePart: `${chatId}@@${floorKey}@@${swipeKey}`,
  };
}
