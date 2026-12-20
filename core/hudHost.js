// Only the HUD gets this view. Actions, prompt compilation and the public API
// keep using the host adapter directly.
const geometryKeys = new Set(['minimized', 'desktopDrawerPos', 'desktopOrbPos', 'mobileOrbDock']);

export function isGeometryPatch(patch) {
  const keys = Object.keys(patch || {});
  return keys.length > 0 && keys.every(key => geometryKeys.has(key));
}

// The shell reads snapshot.settings on every pointer-down, resize and toggle.
// Defer floor parsing until the first actual data read. Never share a snapshot
// between calls, even within a frame (a write or chat switch might intervene).
function shellSnapshot(adapter) {
  let full, settings;
  const read = () => full ??= adapter.getSnapshot();
  return new Proxy({}, {
    get(_, key) {
      if (key === 'settings' && !full) return settings ??= adapter.getSettings();
      return read()[key];
    },
    has: (_, key) => key in read(),
    ownKeys: () => Reflect.ownKeys(read()),
    getOwnPropertyDescriptor: (_, key) => Object.getOwnPropertyDescriptor(read(), key),
  });
}

export function createHudHost(adapter, win) {
  let redraw, afterHydration, frame = null;
  function cancel() {
    if (frame !== null) win.cancelAnimationFrame(frame);
    frame = null;
  }
  return {
    ...adapter,
    getSnapshot: () => shellSnapshot(adapter),
    readHudSnapshot(force) {
      // A manual forced redraw already covers preceding registry changes.
      if (force) cancel();
      const snap = adapter.getSnapshot();
      const notify = afterHydration;
      afterHydration = null;
      notify?.(snap);
      return snap;
    },
    // The entry point forwards both registry and hydration events here.
    // The renderer owns this subscription and disposes it on destruction.
    onLazyWidgetHydrated(cb) {
      redraw = cb;
      return () => { cancel(); redraw = afterHydration = null; };
    },
    scheduleWidgetRefresh(notify) {
      if (notify) afterHydration = notify;
      if (!redraw || frame !== null) return;
      frame = win.requestAnimationFrame(() => {
        frame = null;
        redraw?.();
      });
    },
  };
}
