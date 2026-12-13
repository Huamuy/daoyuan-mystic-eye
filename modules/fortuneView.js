import { safeVal } from '../core/vwd.js';
import { displayItem, fortuneRoute, readHeldFortunes, widgetGroup } from './fortuneRoutes.js';
import { allowsRestricted, allowsRoute, canDisplayUnknown } from './l2Access.js';
import { fortuneContext, linkAccessSnapshot, snapshotAccess } from './fortuneSession.js';

const mapOwners = new WeakMap();
const byView = new WeakMap();
export const sourceStat = stat => byView.get(stat)?.source || stat;

export function readFortuneView(stat, opts = {}) {
  const source = sourceStat(stat);
  const c = fortuneContext(source, opts);
  const all = readHeldFortunes(source);
  const records = [];
  const shadowed = [];
  const eligible = new Set();
  for (const e of all) {
    if (e.route && !e.suppressed && allowsRoute(e.route, c)) eligible.add(e.route.id);
  }
  const vaultKey = [...eligible].some(id => {
    const r = fortuneRoute(id);
    return r.lane === 'vault' && r.role === 'main';
  });
  const seen = new Set();
  for (const e of all) {
    const r = e.route;
    // Without the plugin's card binding, legacy callers can still use the
    // public read-only formatter, but no private item can appear.
    if (r && !(r.lane === 'public' || allowsRoute(r, c))) continue;
    if (!r && !canDisplayUnknown(e, c)) continue;
    if (r?.lane === 'vault' && (!vaultKey || opts.group !== 'L2-16')) continue;
    if (opts.publicOnly && r && r.lane !== 'public') continue;
    if (opts.activeOnly && (e.suppressed || e.ambiguous)) continue;
    if (!e.suppressed && r && !r.isTrue && r.pairedId && eligible.has(r.pairedId)) {
      shadowed.push(e);
      continue;
    }
    if (seen.has(e.name)) continue;
    seen.add(e.name);
    records.push(e);
  }
  const fortunes = Object.fromEntries(records.map(e => [e.name, displayItem(e)]));
  const hero = { ...safeVal(source?.主角), 气运: fortunes };
  const view = { ...source, 主角: hero };
  if (opts.group && ['L2-03','L2-04','L2-08','L2-09','L2-16'].includes(opts.group)) {
    // Legacy scan callbacks enumerate the roster. Supply only the verified
    // branch and target. A self-view never implies a batch scan.
    for (const key of ['人物','道侣','灵宠']) {
      const bucket = safeVal(source?.[key]);
      view[key] = c.targetRecord && allowsRestricted(c) && bucket && Object.hasOwn(bucket, c.target)
        ? { [c.target]: bucket[c.target] } : {};
    }
  }
  linkAccessSnapshot(view, snapshotAccess(source));
  const result = { source, stat: view, records, fortunes, context: c, all, shadowed };
  mapOwners.set(fortunes, source);
  byView.set(view, result);
  return result;
}

export function targetFortunes(qiyun, charItem, heroGender, opts = {}) {
  const source = mapOwners.get(qiyun) || opts.statData || {
    主角: { 性别: heroGender, 气运: qiyun },
    人物: charItem?.rawObj ? { [charItem.name]: charItem.rawObj } : {},
  };
  return readFortuneView(source, { ...opts, side: 'char', charItem, charName: charItem?.name, activeOnly: true }).fortunes;
}

export function visibleSidecar(stat, sidecar = {}) {
  const people = Object.entries(sidecar?.在场 || {}).map(([name, row]) => {
    if (allowsRestricted(fortuneContext(stat, { side: 'char', charName: name }))) return [name, row];
    const clean = { ...row };
    for (const key of ['印记','唤醒','弱点识破','弱点看破','破防建议','隐藏执念']) delete clean[key];
    return [name, clean];
  });
  return { ...sidecar, 在场: Object.fromEntries(people) };
}

// The workbench is a view over the ledger. Keep the drawing pools, balances
// and progression math untouched, and filter only owned-card pickers.
export function visibleFateSummary(stat, fate) {
  if (!fate) return fate;
  const { records } = readFortuneView(stat, { side: 'user' });
  const names = new Set(records.filter(e => !e.ambiguous).map(e => e.name));
  const visible = entry => names.has(typeof entry === 'string' ? entry : entry?.name);
  const out = { ...fate };
  for (const key of ['regularTargets','heartSealTargets','pluginDrivingFortunes','secondedFortunes']) {
    if (Array.isArray(fate[key])) out[key] = fate[key].filter(visible);
  }
  return out;
}

// Private reports have their own per-widget store and rollback. Do not replay
// a saved copy from the generic extra-API cache after a later authorization.
export function cacheableSidecar(sidecar, stat = null) {
  const out = sidecar?.在场 ? visibleSidecar(stat, sidecar) : { ...sidecar };
  for (const key of ['l2Widgets','userSystems','ext_panels','latestFloorL2Widgets','latestFloorUserSystems']) {
    if (!sidecar?.[key] || typeof sidecar[key] !== 'object') continue;
    out[key] = Object.fromEntries(Object.entries(sidecar[key]).filter(([id]) =>
      !['L2-03','L2-04','L2-08','L2-09','L2-16'].includes(widgetGroup(id)?.group)));
  }
  return out;
}

// Companion panels consume the public HUD snapshot. Preserve the exact VWD
// tuples, metadata and original keys. Only the copy crosses this boundary.
export function publicHudData(snapshot) {
  const statData = snapshot.statData || {};
  const sidecarData = snapshot.sidecarData || {};
  if (!snapshot.activeOnDaoyuan) return { statData, sidecarData };
  const result = { statData, sidecarData: cacheableSidecar(sidecarData, statData) };
  const hero = safeVal(statData.主角);
  const held = safeVal(hero?.气运);
  if (!held || typeof held !== 'object' || Array.isArray(held)) return result;
  const view = readFortuneView(statData, {side:'user'});
  const visible = new Set([...view.records,...view.shadowed].map(entry => entry.key));
  const filtered = Object.fromEntries(Object.entries(held).filter(([key]) => key.startsWith('$') || visible.has(key)));
  const replace = (original, value) => Array.isArray(original) ? [value, ...original.slice(1)] : value;
  const copy = { ...hero, 气运:replace(hero.气运, filtered) };
  result.statData = { ...statData, 主角:replace(statData.主角, copy) };
  return result;
}
