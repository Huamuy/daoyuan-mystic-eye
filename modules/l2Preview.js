// Display-only capabilities. Don't pass the real bridge through, even to
// handlers retained after the tab closes or after a later unlock.
export function createPreviewBridge(bridge, context) {
  const empty = () => ({});
  const noop = () => undefined;
  const blocked = () => {
    const reason = '调试预览仅供查看，实际操作需要解锁对应气运。';
    bridge.notify?.('info', reason);
    return { ok: false, blocked: true, readonly: true, reason };
  };
  const gender = value => value === 'female' ? '女' : value === 'male' ? '男' : '';
  return Object.freeze({
    widgetId: bridge.widgetId, side: context.side, targetCharName: context.target,
    isMobile: bridge.isMobile, getOutputMode: bridge.getOutputMode, notify: bridge.notify,
    getStatData: () => ({
      主角: { 性别: gender(context.hero), 气运: {} },
      人物: context.target ? { [context.target]: { 性别: gender(context.targetGender) } } : {},
    }),
    getUiSettings: empty, getWidgetState: empty, getSidecarData: empty,
    getActiveSubFortunes: () => [], getPendingActions: () => [],
    getFateState: () => null, resolvePortrait: () => null, evictDeadPortrait: noop,
    setUiSettings: empty, setWidgetState: empty, clearPendingActions: noop,
    commitWidgetState: async () => blocked(), mutateStatData: async () => blocked(),
    enqueueAction: async () => blocked(), grantRewards: async () => blocked(),
    grantFortune: async () => blocked(), grantItem: async () => blocked(),
    openSubModal: blocked, closeSubModal: noop, openPortraitLightbox: noop,
    openFateWorkbench: blocked, navigateToPeer: blocked,
  });
}
