import { getHostBySession } from './l2HostStoreCoordinator.js';
import { currentNativeChat } from './tauriChat.js';

const slot = { namespace: 'daoyuan-mystic-eye', key: 'hud-side-v1' };
const preferences = new WeakMap();

// Keep at most one active preference per adapter. getJson must never delay
// warmup or override a selection made while the read was in flight.
export function mobileSidePreference(binding) {
  if (!binding?.isDaoyuan || !binding.valid()) return null;
  const host = getHostBySession(binding.sessionId);
  if (!host?.getNativeChat) return null;
  const chatId = binding.chatId;
  const handle = currentNativeChat(host, undefined, chatId);
  const store = handle?.store;
  if (typeof store?.getJson !== 'function' || typeof store.setJson !== 'function') return null;
  const previous = preferences.get(host);
  const scope = JSON.stringify(handle.ref);
  if (previous?.sessionId === binding.sessionId && previous.scope === scope) return previous;
  const pref = { sessionId: binding.sessionId, scope, side: null };
  preferences.set(host, pref);
  const active = () => !host.destroyed && preferences.get(host) === pref;
  let timer;
  let saving = false;
  let saved;
  const flush = async () => {
    if (saving || !active() || saved === pref.side) return;
    const current = currentNativeChat(host, undefined, chatId);
    if (JSON.stringify(current?.ref) !== scope) return;
    const value = pref.side;
    saving = true;
    try {
      await store.setJson({ ...slot, value });
      saved = value;
    } catch {
      // Failure affects only the next cold start. Keep the in-memory hint.
      saved = undefined;
    } finally {
      saving = false;
      if (pref.side !== value) queueSave();
    }
  };
  function queueSave() {
    clearTimeout(timer);
    timer = setTimeout(flush, 650);
  }
  pref.remember = side => {
    if (!active() || (side !== 'left' && side !== 'right') || pref.side === side) return;
    pref.side = side;
    queueSave();
  };
  Promise.resolve().then(() => store.getJson(slot)).catch(() => null).then(value => {
    if (active() && !pref.side && (value === 'left' || value === 'right')) {
      pref.side = saved = value;
    }
  });
  return pref;
}

export function observeMobilePreference(wrap, drawer, binding, signal) {
  let pref;
  const left = wrap.querySelector('.nyp-pane-left');
  const right = wrap.querySelector('.nyp-pane-right');
  const open = () => !drawer.inert && drawer.classList.contains('is-open') && binding?.valid();
  const start = () => {
    if (pref !== undefined || !open()) return;
    pref = mobileSidePreference(binding);
    if (!pref) return;
    const observer = new MutationObserver(() => {
      if (!open()) return;
      if (left?.classList.contains('is-left-open')) pref.remember('left');
      else if (right?.classList.contains('is-right-open')) pref.remember('right');
    });
    for (const pane of [left, right]) {
      if (pane) observer.observe(pane, { attributes: true, attributeFilter: ['class'] });
    }
    signal.addEventListener('abort', () => observer.disconnect(), { once: true });
  };
  return { start, side: () => pref?.side };
}
