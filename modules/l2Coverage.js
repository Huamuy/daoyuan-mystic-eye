import { L2_WIDGET_LAZY_MANIFEST } from './l2Widgets/index.js';
import { fortuneRoute, widgetGroup } from './fortuneRoutes.js';
import { accessToken, sameAccess } from './l2WidgetAccess.js';
import { createPreviewBridge } from './l2Preview.js';

const readers = new WeakMap();
const coverage = new WeakMap();
const mounted = new WeakMap();

export function bindBridgeAccess(bridge, getAccess) {
  readers.set(bridge, getAccess);
  return bridge;
}

export function compatibleTakeover(widget) {
  const known = L2_WIDGET_LAZY_MANIFEST.find(entry => entry.id === widget.id);
  return !known || (widget.version === known.version && widget.side === known.side);
}

export function coveredBy(widget, access) {
  const live = coverage.get(widget);
  if (!live) return [];
  return [...live].flatMap(entry => entry.root.isConnected !== false && sameAccess(entry.scope, access.context)
    ? entry.ids : []);
}

function clearRoot(root) {
  const previous = mounted.get(root);
  if (!previous) return;
  mounted.delete(root);
  coverage.get(previous.widget)?.delete(previous);
  for (const el of previous.hidden) el.removeAttribute('data-l2-covered');
}

// A verified L2-02 render displays the channel, never all six related chips.
// A future renderer has to declare actual covered IDs in its own DOM.
function markRoot(widget, root, bridge) {
  const access = readers.get(bridge)?.();
  if (!compatibleTakeover(widget) || !access?.panel || !root?.childElementCount || root.querySelector?.('.nyp-widget-err-card')) return;
  const ids = new Set([...root.querySelectorAll('[data-l2-covered-id]')].map(el => el.dataset.l2CoveredId));
  if (widget.id === 'xiuzhen-chat-group' && root.querySelector('.dyw-xzcg-channel-badge')) {
    for (const id of access.main) if (fortuneRoute(id).feature === 'chat.channel') ids.add(id);
  }
  const names = access.records.filter(e => e.route && !e.custom && !e.suppressed && ids.has(e.route.id)
    && [...access.main, ...access.chips].includes(e.route.id));
  if (!names.length) return;
  const hidden = [];
  const pane = root.closest?.('.is-right-l2');
  if (pane && access.context.side === 'user') {
    // The first mount happens after the fallback was painted. Preserve the
    // original nodes and their selected tab so a failed update can restore it.
    const covered = new Set(names.map(e => e.name));
    for (const cabin of pane.querySelectorAll('.nyp-sys-cabin')) {
      const panels = [...cabin.querySelectorAll('[data-sys-panel]')];
      const matched = panels.filter(p => covered.has(p.dataset.sysPanel));
      if (!matched.length) continue;
      if (matched.length === panels.length) hidden.push(cabin);
      else {
        const tabs = [...cabin.querySelectorAll('[data-sys-fortune]')];
        hidden.push(...matched, ...tabs.filter(t => covered.has(t.dataset.sysFortune)));
        if (matched.some(p => p.classList.contains('is-active'))) {
          const next = panels.find(p => !matched.includes(p));
          for (const p of panels) p.classList.toggle('is-active', p === next);
          for (const t of tabs) {
            const active = t.dataset.sysFortune === next.dataset.sysPanel;
            t.classList.toggle('is-active', active);
            t.setAttribute('aria-selected', String(active));
          }
        }
      }
    }
  }
  for (const el of hidden) el.setAttribute('data-l2-covered', '');
  const entry = { root, widget, scope: accessToken(access.context), ids: names.map(e => e.route.id), hidden };
  if (!coverage.has(widget)) coverage.set(widget, new Set());
  coverage.get(widget).add(entry);
  mounted.set(root, entry);
}

export function releaseCoverage(widget) {
  for (const entry of coverage.get(widget) || []) clearRoot(entry.root);
  coverage.delete(widget);
}

const attempts = new WeakMap();

function failRender(root, attempt) {
  if (attempts.get(root) !== attempt) return;
  clearRoot(root);
  if (!root.ownerDocument || !root.replaceChildren) return;
  const error = root.ownerDocument.createElement('div');
  error.className = 'nyp-widget-err-card';
  error.textContent = '组件暂不可用，请返回气运录查看原卡。';
  root.replaceChildren(error);
}

export function trackWidgetCoverage(widget) {
  const group = widgetGroup(widget.id)?.group;
  const mayCover = group && !['L2-01','L2-03','L2-04'].includes(group) && widget.supersedeBuiltin;
  for (const method of ['mount','update','unmount']) {
    const callback = widget[method];
    if (!callback && method !== 'unmount') continue;
    widget[method] = function(root, bridge, ...rest) {
      clearRoot(root);
      const attempt = Symbol(method);
      attempts.set(root, attempt);
      if (method === 'unmount') return callback?.call(this, root, bridge, ...rest);
      try {
        const read = readers.get(bridge);
        const access = read?.(false, true);
        if (read && !access?.panel) {
          root.replaceChildren?.();
          return false;
        }
        if (access?.preview) {
          bridge = createPreviewBridge(bridge, access.context);
          rest[0] = { ...rest[0], debugForceUnlock: true };
        }
        const result = callback?.call(this, root, bridge, ...rest);
        if (result?.then) {
          // Asynchronous renderers are outside the synchronous mount contract.
          // Retain the built-in view and absorb a late failure only on this root.
          Promise.resolve(result).catch(() => failRender(root, attempt));
          return;
        }
        if (result === false) failRender(root, attempt);
        else if (mayCover && !access?.preview) markRoot(widget, root, bridge);
        if (method === 'mount' && typeof result === 'function') return () => {
          attempts.delete(root);
          clearRoot(root);
          return result();
        };
        return result;
      } catch {
        failRender(root, attempt);
        return false;
      }
    };
  }
  return widget;
}
