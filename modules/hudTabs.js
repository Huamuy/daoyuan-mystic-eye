// A view of the existing tab list. The original buttons remain the sole
// authority for availability, target, ordering and widget activation.
const TAB = '.nyp-vision-tab[data-vision-module], .nyp-user-l2-tab[data-user-l2-tab]';
const SCORE = '[data-l2-widget-id="daoqu-yudie"], [data-user-l2-tab="daoqu-yudie"]';

function visibleTabs(bar) {
  return Array.from(bar.children).filter(el => el.matches(TAB)
    && !el.matches(':disabled, [hidden], [inert], [aria-disabled="true"], [aria-hidden="true"]')
    && el.getClientRects().length && getComputedStyle(el).visibility === 'visible');
}

function reveal(bar, tab) {
  if (!tab || !bar.clientWidth) return;
  const bounds = bar.getBoundingClientRect();
  const rect = tab.getBoundingClientRect();
  if (rect.left < bounds.left) bar.scrollLeft -= bounds.left - rect.left + 3;
  else if (rect.right > bounds.right) bar.scrollLeft += rect.right - bounds.right + 3;
}

function scoreLabel(tab) {
  if (!tab?.matches(SCORE)) return '';
  const score = tab.querySelector('.nyp-l2-badge-count:not([hidden], [aria-hidden="true"])')?.textContent.trim();
  return score ? `敏感评分 ${score}` : '';
}

function annotateScores(bar) {
  for (const tab of bar.querySelectorAll(SCORE)) {
    const text = scoreLabel(tab);
    if (text) {
      tab.setAttribute('aria-description', text);
      tab.querySelector('.nyp-l2-badge-count').title = text;
    } else {
      tab.removeAttribute('aria-description');
    }
  }
}

function makeButton(doc, label, className) {
  const button = doc.createElement('button');
  button.type = 'button';
  button.className = className;
  button.textContent = label;
  return button;
}

function openPicker(wrap, bar, trigger, onClose) {
  const doc = bar.ownerDocument;
  const dialog = doc.createElement('dialog');
  dialog.className = 'nyp-tab-picker';
  const name = bar.closest('.nyp-char-detail-view')?.dataset.charName || '主角';
  const heading = doc.createElement('div');
  heading.className = 'nyp-tab-picker-head';
  heading.textContent = `${name} · 全部页签`;
  dialog.setAttribute('aria-label', heading.textContent);
  const close = makeButton(doc, '关闭', 'nyp-picker-close');
  heading.append(close);
  const grid = doc.createElement('div');
  grid.className = 'nyp-tab-grid';
  dialog.append(heading, grid);
  const dismiss = (restore = true) => {
    if (!dialog.open) return;
    dialog.close();
    dialog.remove();
    trigger.setAttribute('aria-expanded', 'false');
    onClose();
    const target = trigger.hidden ? bar.querySelector('.is-active') : trigger;
    if (restore) target?.focus({ preventScroll: true });
  };
  let current;
  const tabs = visibleTabs(bar);
  const labels = tabs.map(tab => tab.textContent);
  const scores = tabs.map(scoreLabel);
  for (const tab of tabs) {
    const item = makeButton(doc, '', 'nyp-picker-item');
    // The name, icon and optional badge are text only. Never clone any ids,
    // listeners or widget markup into the second control.
    const label = tab.querySelector('span:not([aria-hidden], .nyp-l2-tab-ico, .nyp-l2-badge-count, .nyp-l2-badge-dot)');
    item.textContent = label?.textContent.trim() || tab.textContent.trim();
    if (tab.classList.contains('is-active')) {
      item.setAttribute('aria-current', 'true');
      current = item;
    }
    const score = scoreLabel(tab);
    if (score) {
      const note = doc.createElement('small');
      note.textContent = score;
      item.append(note);
    }
    item.addEventListener('click', () => {
      dismiss(false);
      if (!visibleTabs(bar).includes(tab)) return;
      tab.click();
      reveal(bar, tab);
      tab.focus({ preventScroll: true });
    });
    grid.append(item);
  }
  close.addEventListener('click', () => dismiss());
  dialog.addEventListener('cancel', ev => {
    ev.preventDefault();
    dismiss();
  });
  dialog.addEventListener('click', ev => {
    if (ev.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    if (ev.clientX < box.left || ev.clientX > box.right || ev.clientY < box.top || ev.clientY > box.bottom) dismiss();
  });
  wrap.append(dialog);
  trigger.setAttribute('aria-expanded', 'true');
  dialog.showModal();
  (current || close).focus({ preventScroll: true });
  // The host may replace a badge with identical text during a passive refresh.
  // Only invalidate the dialog if its actual choices or their labels changed.
  function isStale() {
    const next = visibleTabs(bar);
    return next.length !== tabs.length || next.some((tab, i) =>
      tab !== tabs[i] || tab.textContent !== labels[i] || scoreLabel(tab) !== scores[i]);
  }
  return { bar, dismiss, isStale };
}

export function bindHudTabs(wrap, hints, signal) {
  const shells = new Map();
  const owner = new WeakMap();
  const pendingBars = new Set();
  const win = wrap.ownerDocument.defaultView || (typeof window !== 'undefined' ? window : null);
  let rafId = null;
  let picker = null;

  function measure(bar) {
    const state = shells.get(bar);
    if (!state) return;
    const { shell, trigger } = state;
    if (!shell.clientWidth) {
      if (picker?.bar === bar) picker.dismiss(false);
      return;
    }
    // Measure once at full width. The trigger and both arrows are siblings
    // of the scroller. Keeping them out of the probe prevents hysteresis.
    const left = bar.scrollLeft;
    const needsProbe = shell.classList.contains('is-overflowing') || !trigger.hidden;
    if (needsProbe) shell.classList.add('is-measuring-tabs');
    const overflow = bar.scrollWidth > bar.clientWidth + 1;
    shell.classList.toggle('is-overflowing', overflow);
    if (trigger.hidden === overflow) trigger.hidden = !overflow;
    if (needsProbe) shell.classList.remove('is-measuring-tabs');
    if (!overflow && picker?.bar === bar) picker.dismiss();
    if (left) bar.scrollLeft = left;
    if (state.width !== bar.clientWidth) {
      state.width = bar.clientWidth;
      reveal(bar, bar.querySelector(':focus') || bar.querySelector('.is-active'));
    }
  }

  function flushMeasures() {
    rafId = null;
    if (signal?.aborted) {
      pendingBars.clear();
      return;
    }
    const batch = Array.from(pendingBars);
    pendingBars.clear();
    for (const bar of batch) {
      if (shells.has(bar)) measure(bar);
    }
  }

  function scheduleMeasure(bar) {
    if (!bar || !shells.has(bar)) return;
    pendingBars.add(bar);
    if (rafId !== null) return;
    if (typeof win?.requestAnimationFrame === 'function') {
      rafId = win.requestAnimationFrame(flushMeasures);
    } else {
      flushMeasures();
    }
  }

  const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(entries => {
    // Observe stable parent and scroller sizes, never individual tab buttons.
    for (const bar of new Set(entries.map(entry => owner.get(entry.target)))) {
      if (bar && shells.has(bar)) scheduleMeasure(bar);
    }
  }) : null;
  if (!resize) window.addEventListener('resize', () => shells.forEach((_, bar) => scheduleMeasure(bar)), { signal });

  function observe(el, bar) {
    owner.set(el, bar);
    resize?.observe(el);
  }

  const changes = new MutationObserver(records => {
    const refresh = new Set();
    for (const { target, attributeName } of records) {
      const bar = target.closest('.nyp-vision-tabs, .nyp-user-l2-tabs');
      if (!shells.has(bar)) continue;
      if (attributeName === 'aria-selected') {
        if (target.getAttribute('aria-selected') === 'true') reveal(bar, target);
      } else {
        refresh.add(bar);
      }
    }
    for (const bar of refresh) {
      annotateScores(bar);
      if (picker?.bar === bar && picker.isStale()) picker.dismiss();
      hints.refresh(bar, scoreLabel);
      scheduleMeasure(bar);
    }
  });

  function register(pane) {
    for (const bar of pane.querySelectorAll('.nyp-vision-tabs, .nyp-user-l2-tabs')) {
      if (shells.has(bar)) continue;
      const doc = bar.ownerDocument;
      let shell = bar.closest('.nyp-vision-tabs-shell');
      if (!shell) {
        shell = doc.createElement('div');
        shell.className = 'nyp-user-tabs-shell';
        bar.before(shell);
        shell.append(bar);
      }
      const trigger = makeButton(doc, '全部', 'nyp-tabs-all');
      trigger.hidden = true;
      trigger.setAttribute('aria-label', '全部页签');
      trigger.setAttribute('aria-haspopup', 'dialog');
      trigger.setAttribute('aria-expanded', 'false');
      shell.append(trigger);
      shells.set(bar, { shell, trigger });
      observe(shell, bar);
      observe(bar, bar);
      annotateScores(bar);
      // ResizeObserver delivers the initial size before paint. Avoid forcing
      // layout between construction of each successive character's tabs.
      if (!resize) scheduleMeasure(bar);
      changes.observe(bar, {
        childList: true, subtree: true,
        attributeFilter: ['aria-selected', 'hidden', 'disabled', 'inert', 'aria-hidden', 'aria-disabled'],
      });

      trigger.addEventListener('click', () => {
        hints.hide();
        picker?.dismiss(false);
        picker = openPicker(wrap, bar, trigger, () => { picker = null; });
      }, { signal });
      const explain = ev => {
        const tab = ev.target.closest(SCORE);
        const text = scoreLabel(tab);
        if (text) hints.show(tab, text);
      };
      bar.addEventListener('focusin', explain, { signal });
      bar.addEventListener('pointerdown', explain, { signal });
      bar.addEventListener('keydown', ev => {
        if (ev.isComposing || ev.ctrlKey || ev.metaKey || ev.altKey) return;
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(ev.key)) return;
        const tabs = visibleTabs(bar);
        const i = tabs.indexOf(ev.target);
        if (i < 0) return;
        ev.preventDefault();
        const delta = ev.key === 'ArrowLeft' ? -1 : 1;
        const target = ev.key === 'Home' ? tabs[0] : ev.key === 'End' ? tabs.at(-1) : tabs[(i + delta + tabs.length) % tabs.length];
        reveal(bar, target);
        target.focus({ preventScroll: true });
      }, { signal });
    }
  }

  return {
    register,
    destroy() {
      if (rafId !== null) {
        win?.cancelAnimationFrame?.(rafId);
        rafId = null;
      }
      pendingBars.clear();
      resize?.disconnect();
      changes.disconnect();
      picker?.dismiss(false);
      shells.clear();
    },
  };
}
