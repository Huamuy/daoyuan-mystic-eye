// One synchronous render. Only badges and virtual characters get these
// read-only inputs. Never cache a mount, action, prompt or persistence check.
const views = new WeakMap();
const badges = new WeakMap();

export function bindHudReadView(stat, snapshot) {
  views.set(stat, snapshot);
  queueMicrotask(() => views.delete(stat));
}

export function hudReadDeps(stat, host) {
  if (!views.has(stat)) return host;
  return {
    ...host,
    getStatData: () => views.get(stat)?.statData || {},
    getFateState: () => views.get(stat)?.fateState ?? null,
  };
}

// Mounts look up registered widgets by ID. A tab is just a descriptor,
// so a badge can use a read-only bridge without affecting the mounted one.
export function makeHudBadgeDescriptor(widget, stat) {
  if (!views.has(stat) || typeof widget.getBadge !== 'function') return widget;
  const tab = { ...widget };
  badges.set(tab, { widget, stat });
  return tab;
}

export const hudBadgeSource = tab => badges.get(tab);
