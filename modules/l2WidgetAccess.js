import { displayItem, widgetGroup } from './fortuneRoutes.js';
import { allowsRestricted, projectFortuneAccess } from './l2Access.js';
import { readFortuneView, sourceStat } from './fortuneView.js';
import { eligibleTargets, fortuneContext, snapshotAccess } from './fortuneSession.js';
import { safeVal } from '../core/vwd.js';

export const restrictedWidget = id =>
  ['L2-03','L2-04','L2-08','L2-09','L2-16'].includes(widgetGroup(id)?.group);

function explicitlyUnderage(person) {
  const age = String(safeVal(person?.年龄) ?? '').trim();
  return safeVal(person?.未成年) === true || safeVal(person?.是否成年) === false ||
    /未成年/.test(age) || /^(?:[零一二三四五六七八九]|十[一二三四五六七]?)周?岁?$/.test(age) ||
    (/^\d+(?:\.\d+)?\s*(?:周?岁)?$/.test(age) && parseFloat(age) < 18);
}

// Only the HUD tab list and mount guard request a preview. Never pass it through
// opts: third-party callers can supply opts on prompts and write bridges.
export function liveWidgetAccess(widget, stat, opts, registered, preview = false) {
  const group = widgetGroup(widget?.id);
  const options = { ...opts, group: group?.group };
  const source = sourceStat(stat);
  const context = fortuneContext(source, options);
  const deny = { panel: false, chips: [], main: [], superseded: [], context, records: [] };
  if (!widget || widget.enabled === false || !registered || typeof widget.mount !== 'function'
    || !context.isDaoyuan || ![context.side, 'both'].includes(widget.side)
    || ((context.side === 'char' || context.hasExternalTarget) && !context.targetPresent)) return deny;

  const view = readFortuneView(source, options);
  const active = view.records.filter(e => !e.suppressed && !e.ambiguous);
  const names = new Set(active.flatMap(e => [e.name, e.route?.name || e.name]));
  const keys = widget.matchFortunes || [];
  const matched = name => names.has(name);
  if (preview) {
    if (!['L2-02', 'L2-03', 'L2-04'].includes(group?.group) ||
        ![context.side, 'both'].includes(group.side)) return deny;
    if (restrictedWidget(widget.id) && (!allowsRestricted(context) ||
        explicitlyUnderage(safeVal(source?.主角)) || explicitlyUnderage(context.targetRecord))) return deny;
  } else if (keys.length && !(widget.matchMode === 'all' ? keys.every(matched) : keys.some(matched))) return deny;

  let projection = { ...deny, panel: true };
  if (group) {
    const held = view.all.filter(e => e.route?.group === group.group);
    const ids = rows => rows.map(e => e.route.id);
    projection = projectFortuneAccess({
      ...context, enabled: true, registered: true, renderable: true, canShow: true,
      held: ids(held), suppressed: ids(held.filter(e => e.suppressed)),
      coveredIds: opts.coveredIds, supersedeBuiltin: widget.supersedeBuiltin,
    });
    if (!projection.panel && !preview) return deny;
  }
  // A widget sees its own authorized abilities, never all keys in its
  // group or a sibling's private inventory. 01 needs the full visible list
  // (including seconded entries) to display the existing inventory.
  const roster = new Map();
  const allIds = new Set([...projection.main, ...projection.chips]);
  if (!group || group.group !== 'L2-01') {
    const visible = active.filter(e => group ? allIds.has(e.route?.id) : e.route?.lane === 'public');
    view.stat.主角.气运 = Object.fromEntries(visible.map(e => [e.name, displayItem(e)]));
    names.clear();
    for (const e of visible) { names.add(e.name); if (e.route) names.add(e.route.name); }
  }
  if (group?.group === 'L2-04' && context.side === 'user' && context.hero === 'male') {
    for (const t of eligibleTargets(source)) {
      const candidate = fortuneContext(source, { ...options, side: 'char', targetCharName: t.name });
      if (!allowsRestricted(candidate)) continue;
      roster.set(t.name, { targetRef: candidate.targetRef, legacyRef: candidate.legacyRef });
      view.stat[t.branch][t.name] = t.record;
    }
  }
  if (typeof widget.canShow === 'function') {
    const isChar = context.side === 'char';
    try {
      const allowed = widget.canShow({
        side: context.side, charName: isChar ? context.target : '',
        charData: isChar ? context.targetRecord : null,
        charItem: isChar ? opts.charItem || null : null,
        isSpiritPet: isChar && context.isPet,
        statData: view.stat, activeFortunes: [...names], isFortuneActive: matched,
        debugForceUnlock: preview,
      });
      if (allowed === false || typeof allowed?.then === 'function') return deny;
    } catch {
      return deny;
    }
  }
  if (preview) return { ...deny, panel: true, preview: true };
  return { ...projection, context, records: view.records, stat: view.stat, roster };
}

// Pending and mounted state belongs to a particular chat and target. Do not
// accept a target supplied by a response or by a foreign component's payload.
export function accessToken(c) {
  return { sessionId: c.sessionId, revision: c.revision, chatId: c.chatId, side: c.side,
    group: c.group, groupEpoch: c.groupEpoch, presenceEpoch: c.presenceEpoch,
    targetRef: c.targetRef, target: c.target, targetRevision: c.targetRevision, hasExternalTarget: c.hasExternalTarget };
}

export function sameAccess(a, b) {
  return a && b && a.sessionId === b.sessionId && a.revision === b.revision &&
    a.group === b.group && a.groupEpoch === b.groupEpoch && a.presenceEpoch === b.presenceEpoch &&
    a.targetRevision === b.targetRevision &&
    a.chatId === b.chatId && a.side === b.side && a.targetRef === b.targetRef && a.target === b.target;
}

export function targetOptions(host = {}, opts = {}) {
  const base = opts.hostDeps || host;
  const targetCharName = String(opts.targetCharName || opts.charName || base.targetCharName || base.charName || '').trim();
  const declared = opts.actualSide || base.actualSide || opts.side || base.side;
  const side = ['char','user'].includes(declared) ? declared : targetCharName ? 'char' : 'user';
  return { ...base, ...opts, side, targetCharName,
    hasExternalTarget: side === 'user' && (!!targetCharName || opts.hasExternalTarget === true) };
}

export function matchesChat(stat, meta = {}) {
  const info = snapshotAccess(sourceStat(stat));
  if (!info) return true;
  if (!info.valid() || !info.isDaoyuan || (meta.chatId != null && String(meta.chatId) !== info.chatId)) return false;
  if (info.floor && meta.messageId != null && info.floor !== String(meta.messageId)) return false;
  return !(info.swipe && meta.swipeId != null && String(meta.swipeId) !== info.swipe);
}
