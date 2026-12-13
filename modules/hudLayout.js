import { bindHudTabs } from './hudTabs.js';

// The protocol owns combat arithmetic. Only older callers of the standalone
// instrument omit fields. Don't default a genuine zero to a higher track.
export function readDcTracks(opts) {
  const hd = opts.heavenlyDao ?? opts;
  function firstNumber(...values) {
    for (const value of values) {
      if (typeof value !== 'number' && !(typeof value === 'string' && value.trim())) continue;
      if (Number.isFinite(Number(value))) return Number(value);
    }
    return 0;
  }
  const normalEffectiveDc = firstNumber(hd.normalEffectiveDc, opts.normalEffectiveDc, opts.effectiveDc, hd.baseDc, opts.baseDc);
  const activeFortuneDc = firstNumber(hd.activeFortuneDc, opts.activeFortuneDc,
    normalEffectiveDc + firstNumber(hd.fortuneSlotBonus, opts.fortuneSlotBonus));
  const maxCapEffectiveDc = firstNumber(hd.maxCapEffectiveDc, opts.maxCapEffectiveDc, activeFortuneDc);
  return { normalEffectiveDc, activeFortuneDc, maxCapEffectiveDc };
}

export function renderDcSummary(hd) {
  const { normalEffectiveDc, activeFortuneDc, maxCapEffectiveDc } = readDcTracks(hd);
  return `<span class="nyp-dc-chunk is-normal">常态 DC ${normalEffectiveDc}</span>
    <span class="nyp-dc-chunk is-active">催动 ${activeFortuneDc}</span>
    <span class="nyp-dc-chunk is-max">满配 ${maxCapEffectiveDc}</span>`;
}

export function renderActiveDcTrack(dc) {
  return `<div class="nyp-astro-track-cell is-active" title="常态有效 DC 加上当前气运槽加成，保留已装备的外物">
    <span class="nyp-astro-track-lbl">按现配置催动</span>
    <strong class="nyp-astro-track-num">${dc}</strong>
  </div>`;
}

export function renderDcRules(normal, active, max, escapedBurstNotes) {
  const remaining = max - active;
  return `<details class="nyp-dc-rules">
    <summary>
      <span>常态 ${normal} ＋ 气运 ${active - normal} ＝ ${active}</span>
      <span>${remaining > 0 ? `外物尚余 ${remaining} 格` : '已达满配'}</span>
      <span class="nyp-dc-toggle">判定细则</span>
    </summary>
    <div>常态已计入同阶外物。催动时气运槽最多加 15，满配仅将同阶外物补至 3 格。</div>
    <div class="nyp-astro-rule-ladder">同阶或破壁时，Δ0–3 可双向交锋。Δ4–14 同阶压制 · Δ15–29 大境界压制 · Δ≥30 绝对湮灭</div>
    <div class="nyp-astro-rule-burst">${escapedBurstNotes}</div>
  </details>`;
}

function fitHeader(row, floor) {
  const loc = row.querySelector('.nyp-meta-loc');
  const time = row.querySelector('.nyp-meta-time');
  const crisis = row.querySelector('.nyp-meta-crisis');
  const fullFloor = floor.textContent;
  const compactFloor = fullFloor.match(/#\d+/)?.[0] || fullFloor;
  const initial = loc.textContent;
  const last = loc.title.split(/\s*[·•・/／>→]\s*/).filter(Boolean).pop() || initial;
  // A clipped glyph can trigger a whole ellipsis even if both integer
  // widths round to the same pixel, notably in the host's mobile font.
  const range = row.ownerDocument.createRange();
  function clipped(el) {
    if (!el) return false;
    if (el.scrollWidth > el.clientWidth) return true;
    range.selectNodeContents(el);
    return range.getBoundingClientRect().width > el.getBoundingClientRect().width + 0.05;
  }
  const tight = () => row.scrollWidth > row.clientWidth || [loc, time, crisis].some(clipped);
  return () => {
    // Start with the unabridged layout so enlarging the drawer is reversible.
    row.classList.remove('has-crisis-line');
    floor.textContent = fullFloor;
    loc.textContent = initial;
    if (tight()) floor.textContent = compactFloor;
    if (tight()) loc.textContent = last;
    if (tight()) row.classList.add('has-crisis-line');
  };
}

// One local, dismissible explanation. Text comes from the current HUD only.
// It sits inside the shell so tabs and long portraits cannot clip it.
function bindHints(shell, row, signal) {
  const hint = shell.ownerDocument.createElement('div');
  hint.className = 'nyp-hud-hint';
  hint.setAttribute('role', 'tooltip');
  hint.hidden = true;
  shell.append(hint);
  let anchor;
  function hide() {
    hint.hidden = true;
    hint.textContent = '';
    anchor = null;
  }
  function show(el, text) {
    if (!text) return;
    anchor = el;
    hint.textContent = text;
    hint.hidden = false;
    const host = shell.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    const y = box.bottom - host.top + 5;
    hint.style.left = Math.max(6, Math.min(box.left - host.left, host.width - hint.offsetWidth - 6)) + 'px';
    hint.style.top = Math.max(6, y + hint.offsetHeight < host.height ? y : box.top - host.top - hint.offsetHeight - 5) + 'px';
  }

  row.tabIndex = 0;
  row.dataset.noDrag = '1';
  row.setAttribute('role', 'button');
  row.setAttribute('aria-label', row.title);
  row.addEventListener('focus', () => show(row, row.title), { signal });
  row.addEventListener('click', () => show(row, row.title), { signal });
  row.addEventListener('keydown', ev => {
    if (!ev.isComposing && (ev.key === 'Enter' || ev.key === ' ')) {
      ev.preventDefault();
      show(row, row.title);
    }
  }, { signal });
  shell.addEventListener('focusout', hide, { signal });
  shell.addEventListener('pointerdown', ev => {
    if (ev.target === hint) {
      ev.preventDefault();
      return;
    }
    if (!anchor?.contains(ev.target)) hide();
  }, { capture: true, signal });
  shell.addEventListener('keydown', ev => {
    if (anchor && !ev.isComposing && ev.key === 'Escape') {
      ev.stopPropagation();
      ev.preventDefault();
      hide();
    }
  }, { signal });
  shell.addEventListener('scroll', ev => {
    if (!anchor || ev.target === hint) return;
    // Keyboard focus may have just scrolled a badge into view. Follow it
    // within its strip instead of immediately closing the explanation.
    if (ev.target.contains(anchor) && anchor.matches(':focus')) {
      const box = anchor.getBoundingClientRect();
      const frame = ev.target.getBoundingClientRect();
      if (box.right > frame.left && box.left < frame.right && box.bottom > frame.top && box.top < frame.bottom) {
        show(anchor, hint.textContent);
        return;
      }
    }
    hide();
  }, { capture: true, signal });
  function refresh(bar, getText) {
    if (!anchor || !bar.contains(anchor)) return;
    const text = getText(anchor);
    if (text) show(anchor, text);
    else hide();
  }
  return { show, hide, refresh };
}

export function bindHudLayout(wrap, fullTitle) {
  const shell = wrap.closest('.nyp-hud-shell');
  const bar = shell.querySelector('.nyp-hud-bar');
  const row = bar.querySelector('.nyp-hud-meta, .nyp-hud-row2');
  const floor = bar.querySelector('.nyp-hud-floor-tag');
  row.title = fullTitle;
  const name = wrap.querySelector('.nyp-user-sum-title');
  if (name) name.title = name.textContent;
  const controller = new AbortController();
  const { signal } = controller;
  const hints = bindHints(shell, row, signal);
  const fit = fitHeader(row, floor);
  let lastWidth;
  const resize = () => {
    if (!bar.clientWidth || lastWidth === bar.clientWidth) return;
    lastWidth = bar.clientWidth;
    fit();
  };
  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
  if (observer) observer.observe(bar);
  else window.addEventListener('resize', resize, { signal });
  bar.ownerDocument.fonts?.addEventListener('loadingdone', fit, { signal });
  resize();

  // SillyTavern maps left/right to swiping the latest chat reply, even if
  // another handler called preventDefault. Keep HUD navigation local.
  shell.addEventListener('keydown', ev => {
    if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') return;
    if (row.contains(ev.target) || ev.target.closest(
      '.nyp-vision-tabs-shell, .nyp-user-tabs-shell, .nyp-tab-picker, .nyp-orbit-quote, .nyp-orbit-quote-only, .nyp-dc-rules'
    )) ev.stopPropagation();
  }, { signal });

  const tabs = bindHudTabs(wrap, hints, signal);
  return {
    hydrate(side) {
      const pane = wrap.querySelector(side === 'left' ? '.is-left-l2' : '.is-right-l2');
      tabs.register(pane);
      // Reuse the original click handler for both pointer and keyboard.
      pane.querySelectorAll('.nyp-orbit-quote, .nyp-orbit-quote-only').forEach(quote => {
        quote.tabIndex = 0;
        quote.setAttribute('role', 'button');
        quote.setAttribute('aria-expanded', 'false');
        quote.addEventListener('click', () => {
          quote.setAttribute('aria-expanded', String(quote.classList.contains('is-expanded')));
          quote.scrollIntoView({ block: 'nearest' });
        }, { signal });
        quote.addEventListener('keydown', ev => {
          if (ev.isComposing || (ev.key !== 'Enter' && ev.key !== ' ')) return;
          ev.preventDefault();
          quote.click();
        }, { signal });
      });
    },
    destroy() {
      controller.abort();
      observer?.disconnect();
      tabs.destroy();
    },
  };
}
