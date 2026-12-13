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
