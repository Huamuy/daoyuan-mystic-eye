/**
 * The catalogue is authoritative for identity only. Never write inferred IDs,
 * scope, status or an alternate description back into a player's MVU record.
 */
import { safeVal } from '../core/vwd.js';
import { isCompanion } from '../core/cardRules.js';
import { CANONICAL_749_FORTUNES, cardFortuneName } from './canonicalFortuneCatalog.js';
import { GROUPS, ROWS, RULE_NOTES } from './fortuneRouteData.js';
import { isQiyunItemSuppressed } from './fortuneUiRegistry.js';

const ruleNotes = new Map(RULE_NOTES);
const groups = new Map(GROUPS.map(([group, label, widgetId, side]) =>
  [group, Object.freeze({ group, label, widgetId, side })]));
const byWidget = new Map([...groups.values()].filter(g => g.widgetId).map(g => [g.widgetId, g]));
const entries = new Map(CANONICAL_749_FORTUNES.map(c => [c.id, c]));
const byId = new Map();
const byName = new Map();
const perGroup = new Map();
const empty = Object.freeze([]);
export const fortuneGroup = group => groups.get(group) || null;
export const widgetGroup = widgetId => byWidget.get(widgetId) || null;
export const fortuneRoute = id => byId.get(id) || null;
export const groupRoutes = group => perGroup.get(group) || empty;
export const namedRoutes = name => byName.get(String(name ?? '')) || empty;

export const FORTUNE_ROUTES = Object.freeze(ROWS.map((row, index) => {
  const [id, group, role, pairedId, blueprintScope, activationScope, proposedLane, feature,
    duelTag, sourceLine, poolIndex, alternate] = row;
  const entry = entries.get(id);
  if (!entry || !groups.has(group) || byId.has(id)) throw new Error('气运路由与目录不匹配');
  const route = Object.freeze({
    ...entry, ...groups.get(group), role, pairedId, blueprintScope, activationScope, proposedLane,
    lane: proposedLane === 'review' ? 'restricted' : proposedLane, duelTag: Boolean(duelTag),
    feature, sourceLine, poolIndex, index, caseId: 'R-' + String(index).padStart(3, '0'),
    ruleKey: group + '/' + id, guard: ruleNotes.get(id) || '', scopeDiff: entry.genderScope !== blueprintScope,
    descriptionDiff: Boolean(alternate), cardText: alternate || entry.desc,
  });
  byId.set(id, route);
  if (!byName.has(entry.name)) byName.set(entry.name, []);
  if (!perGroup.has(group)) perGroup.set(group, []);
  byName.get(entry.name).push(route);
  if (!entry.isTrue) byName.set(cardFortuneName(entry), [route]);
  perGroup.get(group).push(route);
  return route;
}));
for (const list of [...byName.values(), ...perGroup.values()]) Object.freeze(list);

const text = value => String(safeVal(value) ?? '').trim();
const matchesEffect = (r, effect) => effect === r.desc || effect === r.cardText;

// Compare the UTF-8 source texts directly. This also works offline without
// WebCrypto and never normalizes punctuation or internal whitespace.
export function identifyFortune({ name, id, poolId, effect } = {}) {
  const named = namedRoutes(text(name));
  const source = text(id);
  const pool = text(poolId);
  const desc = text(effect);
  let hits = named.filter(r => (!source || source === r.id) && (!pool || pool === r.poolId));
  if (named.length > 1 && desc && named.some(r => matchesEffect(r, desc))) {
    hits = hits.filter(r => matchesEffect(r, desc));
  }
  return hits.length === 1 ? hits[0] : null;
}

function sourceField(item, keys) {
  const values = new Set(keys.map(key => text(item[key])).filter(Boolean));
  return values.size > 1 ? null : [...values][0] || '';
}

const heldFortunesCache = new WeakMap();

function buildFortunesSignature(fortunes) {
  const parts = [];
  for (const [key, raw] of Object.entries(fortunes)) {
    const val = safeVal(raw);
    if (val === null || val === undefined) {
      parts.push(`${key}:null`);
    } else if (typeof val === 'string') {
      parts.push(`${key}:s:${val}`);
    } else if (typeof val === 'object' && !Array.isArray(val)) {
      parts.push(
        `${key}:o:${text(val.类型)}|${text(val.使用状态)}|${text(val.状态)}|${text(val.压制状态)}|${text(val.id)}|${text(val.fortuneId)}|${text(val.catalogId)}|${text(val.目录ID)}|${text(val.来源ID)}|${text(val.poolId)}|${text(val.来源池)}|${text(val.来源池ID)}|${text(val.效果 ?? val.描述)}`
      );
    } else {
      parts.push(`${key}:other`);
    }
  }
  return parts.join('\u001e');
}

export function readHeldFortunes(statData) {
  const hero = safeVal(statData?.主角);
  const fortunes = safeVal(hero?.气运);
  if (!fortunes || typeof fortunes !== 'object' || Array.isArray(fortunes)) return [];
  const sig = buildFortunesSignature(fortunes);
  const cached = heldFortunesCache.get(fortunes);
  if (cached && cached.sig === sig) {
    return cached.records.slice();
  }
  const records = [];
  for (const [key, raw] of Object.entries(fortunes)) {
    const name = key.trim();
    const value = safeVal(raw);
    if (isCompanion(name) || !name || name.startsWith('$') || value == null || Array.isArray(value)) continue;
    if (typeof value !== 'string' && typeof value !== 'object') continue;
    const item = typeof value === 'string' ? { 效果: value } : value;
    const effect = text(item.效果 ?? item.描述);
    const id = sourceField(item, ['id', 'fortuneId', 'catalogId', '目录ID', '来源ID']);
    const poolId = sourceField(item, ['poolId', '来源池', '来源池ID']);
    const route = id === null || poolId === null ? null : identifyFortune({ name, id, poolId, effect });
    const candidates = namedRoutes(name);
    const suppressed = isQiyunItemSuppressed(item);
    const use = text(item.使用状态) || text(item.状态) || '常驻';
    const pressure = text(item.压制状态) || '正常';
    const reason = suppressed ? [pressure, use, text(item.状态)].find(v =>
      isQiyunItemSuppressed({ 压制状态: v })) : '';
    records.push({
      key, name, route, effect, item, use, pressure, reason, suppressed,
      custom: !route || (!!effect && !matchesEffect(route, effect)),
      ambiguous: !route && candidates.length > 0,
      type: text(item.类型) || '被动',
    });
  }
  heldFortunesCache.set(fortunes, { sig, records });
  return records.slice();
}

export function displayItem(record) {
  return { ...record.item, 类型: record.type, 效果: record.effect,
    使用状态: record.use, 压制状态: record.reason || record.pressure };
}

export function* displayedFortunes(qiyunMap) {
  for (const record of readHeldFortunes({ 主角: { 气运: qiyunMap } })) {
    yield [record.name, displayItem(record), record.suppressed];
  }
}

// Source text is always from the save. Operations without a complete rule
// remain read-only, even when that feature is visible in the current group.
export function explainFortuneRule(record) {
  const r = record.route;
  if (!r) return record.ambiguous ? '来源待确认，保留存档原文' : '自定义气运';
  if (record.suppressed) return record.reason;
  if (record.custom) return '效果以存档为准，未套用目录数值';
  if (r.role === 'regular') return r.label;
  return { main: '主气运', limit: '限制条件', modify: '修正效果', add: '附加能力' }[r.role];
}
