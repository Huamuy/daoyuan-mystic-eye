// Use the ordinary lazy hydration path, one side per idle period. Never
// activate a tab, select a character or mount a remembered widget in advance.
export function warmMobileDetails(wrap, options, binding, signal) {
  const drawer = wrap.getRootNode().host;
  const win = wrap.ownerDocument.defaultView;
  if (!drawer || !win?.requestIdleCallback || !wrap.classList.contains('is-mobile-mode')) return;
  const listeners = new AbortController();
  let timer, idle;
  const cancel = () => {
    win.clearTimeout(timer);
    if (idle != null) win.cancelIdleCallback(idle);
    idle = null;
  };
  const canWarm = () => !signal.aborted && wrap.isConnected && binding?.valid() &&
    drawer.classList.contains('is-open') && !drawer.inert &&
    !wrap.ownerDocument.hidden && !options.hostAdapter?.isHostStreaming?.() &&
    !wrap.querySelector('.nyp-layer-l2:is(.is-active,.is-animating)');
  const nextSide = () => {
    for (const tpl of wrap.querySelectorAll('template.nyp-l2-tpl[data-nyp-tpl]')) {
      const side = tpl.dataset.nypTpl;
      if (side !== 'left' && side !== 'right') continue;
      const active = side === 'left'
        ? '.nyp-char-detail-view.is-active .nyp-vision-panel.is-active[data-l2-widget-panel]'
        : '.nyp-user-l2-widget-slot.is-active';
      if (!tpl.content.querySelector(active)) return side;
    }
    return null;
  };
  function schedule() {
    cancel();
    if (signal.aborted || drawer.inert || listeners.signal.aborted) return;
    if (!wrap.querySelector('template.nyp-l2-tpl')) {
      dispose();
      return;
    }
    timer = win.setTimeout(() => {
      if (!canWarm()) return;
      // High-refresh devices may never offer an 8ms idle budget.
      idle = win.requestIdleCallback(() => {
        idle = null;
        if (!canWarm()) return;
        const side = nextSide();
        if (side && wrap.__nypHydrateSide?.(side)) schedule();
        else dispose();
      });
    }, 380);
  }
  // A rapid tap wins over warmup. Closing, refreshing or switching chats
  // must not let an old idle callback touch a detached drawer.
  const observer = new MutationObserver(schedule);
  observer.observe(drawer, { attributes: true, attributeFilter: ['inert'] });
  function dispose() {
    cancel();
    observer.disconnect();
    listeners.abort();
    signal.removeEventListener('abort', dispose);
  }
  wrap.addEventListener('pointerdown', cancel, { signal: listeners.signal, passive: true });
  for (const type of ['pointerup', 'pointercancel', 'scroll']) {
    wrap.addEventListener(type, schedule, { signal: listeners.signal, capture: true, passive: true });
  }
  signal.addEventListener('abort', dispose, { once: true });
  schedule();
}
