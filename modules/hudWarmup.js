import { observeMobilePreference } from './hudWarmPreference.js';

// Use the ordinary lazy hydration path, one side per idle period. Never
// activate a tab, select a character or mount a remembered widget in advance.
export function warmDetails(wrap, options, binding, signal) {
  const drawer = wrap.getRootNode().host;
  const win = wrap.ownerDocument.defaultView;
  if (!drawer || !win?.requestIdleCallback) return;
  const mobile = wrap.classList.contains('is-mobile-mode');
  const preference = mobile ? observeMobilePreference(wrap, drawer, binding, signal) : null;
  const listeners = new AbortController();
  let timer = null, idle = null;
  let retries = 0;
  let scrollQueued = false;
  const cancel = () => {
    if (timer != null) win.clearTimeout(timer);
    timer = null;
    if (idle != null) win.cancelIdleCallback(idle);
    idle = null;
    scrollQueued = false;
  };
  const canWarm = () => !signal.aborted && wrap.isConnected && binding?.valid() &&
    drawer.classList.contains('is-open') && !drawer.inert &&
    !wrap.ownerDocument.hidden && !options.hostAdapter?.isHostStreaming?.() &&
    !wrap.querySelector('.nyp-layer-l2:is(.is-active,.is-animating)');
  const nextSide = () => {
    let first = null;
    for (const tpl of wrap.querySelectorAll('template.nyp-l2-tpl[data-nyp-tpl]')) {
      const side = tpl.dataset.nypTpl;
      if (side !== 'left' && side !== 'right') continue;
      const active = side === 'left'
        ? '.nyp-char-detail-view.is-active .nyp-vision-panel.is-active[data-l2-widget-panel]'
        : '.nyp-user-l2-widget-slot.is-active';
      if (tpl.content.querySelector(active)) continue;
      if (side === preference?.side()) return side;
      first ??= side;
    }
    return first;
  };
  function schedule() {
    cancel();
    if (signal.aborted || listeners.signal.aborted || drawer.inert ||
        !drawer.classList.contains('is-open') || wrap.ownerDocument.hidden) return;
    preference?.start();
    if (!wrap.querySelector('template.nyp-l2-tpl')) {
      dispose();
      return;
    }
    timer = win.setTimeout(() => {
      timer = null;
      scrollQueued = false;
      if (!canWarm()) return;
      // High-refresh devices may never offer an 8ms idle budget.
      idle = win.requestIdleCallback(deadline => {
        idle = null;
        if (!canWarm()) return;
        // On desktop hover already primes the pointed pane. Leave a busy
        // frame to interactions; a later hover or click still works normally.
        if (!mobile && deadline.timeRemaining() < 6) {
          if (retries++ < 2) schedule();
          return;
        }
        retries = 0;
        const side = nextSide();
        if (side && wrap.__nypHydrateSide?.(side)) schedule();
        else dispose();
      });
    }, 380);
  }
  const onScroll = () => {
    if (scrollQueued && timer != null) return;
    scrollQueued = true;
    schedule();
  };
  // A rapid tap wins over warmup. Closing, refreshing or switching chats
  // must not let an old idle callback touch a detached drawer.
  // Animated opening clears inert one frame before is-open. Watch both
  // transitions and resume interrupted idle work when the app returns.
  const observer = new MutationObserver(schedule);
  observer.observe(drawer, { attributes: true, attributeFilter: ['inert', 'class'] });
  wrap.ownerDocument.addEventListener('visibilitychange', schedule, { signal: listeners.signal });
  function dispose() {
    cancel();
    observer.disconnect();
    listeners.abort();
    signal.removeEventListener('abort', dispose);
  }
  wrap.addEventListener('pointerdown', cancel, { signal: listeners.signal, passive: true });
  for (const type of ['pointerup', 'pointercancel']) {
    wrap.addEventListener(type, schedule, { signal: listeners.signal, capture: true, passive: true });
  }
  wrap.addEventListener('scroll', onScroll, { signal: listeners.signal, capture: true, passive: true });
  signal.addEventListener('abort', dispose, { once: true });
  schedule();
}
