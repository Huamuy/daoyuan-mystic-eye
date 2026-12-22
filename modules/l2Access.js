/** A single, side-effect-free projection for visible rows, gates and takeovers. */
import { isCompanion } from '../core/cardRules.js';
import { matchedActionSources } from './fortuneRules.js';
import { fortuneGroup, fortuneRoute, namedRoutes } from './fortuneRoutes.js';

const chipOrder = { limit: 0, modify: 1, add: 2 };
const knownGender = gender => gender === 'male' || gender === 'female';

export function allowsRestricted(c) {
  if (c.isDaoyuan !== true || c.permission !== true || !knownGender(c.hero)) return false;
  if (c.side === 'user' && !c.hasExternalTarget) return true;
  return Boolean(c.target && c.targetPresent === true && c.isPet === false && knownGender(c.targetGender)
    && c.targetEligible === true
    && !(c.hero === 'male' && c.targetGender === 'male' && c.orientationOK !== true));
}

export function allowsRoute(r, c) {
  return Boolean(r && c.isDaoyuan === true && r.lane !== 'story-only'
    && ['all', 'legacy03', 'legacy04', c.hero].includes(r.activationScope)
    && (r.lane === 'public' || (allowsRestricted(c) && (r.lane !== 'vault' || c.vaultAllowed === true))));
}

function activeMains(group, entries, c) {
  const main = entries.filter(r => r.role === 'main');
  if (group === 'L2-03') {
    const keys = new Set(main.map(r => r.index));
    const female = c.side === 'user' ? c.hero === 'female' : c.targetGender === 'female';
    if (!female || ![325,353,381].every(n => keys.has(n)) || (c.hero === 'male' && !keys.has(332))) return [];
    return main.filter(r => r.index !== 332 || c.hero === 'male');
  }
  if (group === 'L2-04') {
    if (c.side === 'user') {
      const keys = c.hero === 'female' ? [450,494,734,346,604,546] : [734];
      return main.filter(r => keys.includes(r.index));
    }
    if (c.targetGender === 'male') return main.filter(r => c.hero === 'female' && r.index === 604);
    return main.filter(r => [346,604,356,546].includes(r.index) || (c.hero === 'male' && r.index === 647));
  }
  return main;
}

/**
 * Project only held IDs, never create a counterpart. Readiness is independent
 * of coverage: a loaded module can have a tab without owning a single row.
 */
export function projectFortuneAccess(c) {
  const out = { panel: false, main: [], chips: [], regular: [], story: [], hidden: [],
    suppressed: [], shadowed: [], fallback: [], superseded: [] };
  const group = fortuneGroup(c.group);
  if (c.isDaoyuan !== true || !group || !['user','char'].includes(c.side)
    || ![c.side,'both'].includes(group.side)) return out;
  if ((c.side === 'char' || c.hasExternalTarget) && (!c.target || c.targetPresent !== true)) return out;
  const ready = c.enabled === true && c.registered === true && c.renderable === true && c.canShow === true;
  if (group.group === 'L2-01') {
    out.panel = ready && (c.side === 'user' || (c.target === '灵汐' && c.condensed === true));
    return out;
  }

  const suppressed = new Set(c.suppressed);
  const eligible = new Map();
  for (const id of new Set(c.held)) {
    const r = fortuneRoute(id);
    if (r?.group !== group.group) continue;
    if (r.lane === 'story-only') out.story.push(id);
    else if (!allowsRoute(r, c)) out.hidden.push(id);
    else if (suppressed.has(id)) out.suppressed.push(id);
    else eligible.set(id, r);
  }
  const active = [];
  for (const r of eligible.values()) {
    if (!r.isTrue && r.pairedId && eligible.has(r.pairedId)) out.shadowed.push(r.id);
    else if (r.role === 'regular') out.regular.push(r.id);
    else active.push(r);
  }
  const main = activeMains(c.group, active, c);
  const covered = new Set(c.coveredIds);
  const canCover = c.supersedeBuiltin !== false && !['L2-03','L2-04'].includes(c.group);
  out.panel = ready && main.length > 0;
  for (const r of active) {
    const compatible = c.group !== 'L2-16' || main.some(key => key.lane === r.lane);
    if (!out.panel || !compatible || (r.role === 'main' && !main.includes(r))) {
      (r.lane === 'vault' ? out.hidden : out.fallback).push(r.id);
      continue;
    }
    (r.role === 'main' ? out.main : out.chips).push(r.id);
    if (canCover && covered.has(r.id)) out.superseded.push(r.id);
  }
  out.chips.sort((a,b) => chipOrder[fortuneRoute(a).role] - chipOrder[fortuneRoute(b).role]);
  return out;
}

export function activeSubFortunes(access) {
  const chips = access?.panel ? access.chips : [];
  return Object.freeze(chips.map(id => {
    const { name, role, feature } = fortuneRoute(id);
    return Object.freeze({ id, name, role, feature });
  }));
}

// Never enable an action solely because the group was opened. A passive or
// a custom description does not give the host a formula for a transaction.
export function checkFortuneAction(access, action = {}) {
  if (!access?.panel) return false;
  const { sourceIds, feature } = action;
  if (!Array.isArray(sourceIds) || !sourceIds.length || new Set(sourceIds).size !== sourceIds.length) return false;
  const enabled = [...access.main, ...access.chips];
  if (!sourceIds.every(id => enabled.includes(id))) return false;
  if (action.requiresPresence && access.context?.inScene !== true) return false;
  if (access.context?.side === 'user' && access.context.hero === 'male'
    && access.context.group === 'L2-04' && feature !== 'crest.list') return false;
  // A modifier or limit can only constrain a named underlying capability.
  const source = sourceIds.map(fortuneRoute);
  if (!matchedActionSources(source, feature)) return false;
  if (access.records?.some(e => e.custom && sourceIds.includes(e.route?.id))) return false;
  // No numeric executor is defined in 1B. The bridge must never infer a
  // reward from a role, including on a custom save or a forced retry.
  if (action.settle === true) return false;
  return true;
}

// Ambiguous records are display-only. A conflicting ID must not turn a
// restricted name into a public fallback, even when no resolver accepts it.
export function canDisplayUnknown(record, context) {
  // Companion fortunes and malformed/conflicting prefixed names cannot enter the public custom path.
  if (isCompanion(record?.name) || /^(?:\[淬炼\+\d+\]\s*)?[淫伪][·・]/.test(String(record?.name || ''))) return false;
  const known = namedRoutes(record.name);
  if (known.length) return known.some(r => r.lane === 'public') || known.some(r => r.lane === 'restricted' && allowsRoute(r, context));
  const base = record.name.replace(/^\[淬炼\+\d+\]\s*/, '').replace(/^真[·・]/,'').replace(/\s*\+\d+$/, '');
  const aliases = namedRoutes(base);
  if (aliases.length) return aliases.some(r => allowsRoute(r, context) && r.lane !== 'vault');
  return true;
}
