// 仅传固定的操作说明。异常文本可能包含聊天内容、文件名或存档片段。
const reported = new Set();

export function warnOnce(message) {
  if (reported.has(message)) return;
  reported.add(message);
  console.warn('[道渊]', message);
}

// 清理回调可由第三方组件提供。单个回调失败不能阻断后续卸载。
export function runCleanup(message, cleanup) {
  try {
    const result = cleanup?.();
    if (typeof result?.then === 'function') {
      Promise.resolve(result).catch(() => warnOnce(message));
    }
  } catch {
    warnOnce(message);
  }
}

export function capturePointer(element, pointerId) {
  if (!element?.setPointerCapture || element.isConnected === false) return false;
  try {
    element.setPointerCapture(pointerId);
    return element.hasPointerCapture?.(pointerId) ?? true;
  } catch (err) {
    // 拖动结束或节点离开文档后，指针可能已失效。
    if (err?.name !== 'NotFoundError') warnOnce('指针捕获失败，改用窗口监听');
    return false;
  }
}

export function releasePointer(element, pointerId) {
  if (!element?.releasePointerCapture || element.isConnected === false) return;
  try {
    if (element.hasPointerCapture?.(pointerId) === false) return;
    element.releasePointerCapture(pointerId);
  } catch (err) {
    if (err?.name !== 'NotFoundError') warnOnce('指针捕获释放失败');
  }
}

export function disposeWidget(entry) {
  runCleanup('组件清理回调失败', () => entry.cleanup?.());
  runCleanup('组件卸载失败', () => entry.widget?.unmount?.(entry.rootEl, entry.ctx));
}

export function dragScrollRail(track, railEl, ev, seekFromClientY) {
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
}
