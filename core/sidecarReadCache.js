import { safeVal } from './vwd.js';

// Only the pure text parser is cached. Live extra data, access decisions and
// the merged per-floor view never enter the per-floor text cache.
const windows = new WeakMap();
const aggregatedWindows = new WeakMap();

function vocabularyKeyOf(vocabulary) {
  if (vocabulary && typeof vocabulary === 'object' && typeof vocabulary.__vocabKey === 'string') {
    return vocabulary.__vocabKey;
  }
  return JSON.stringify(vocabulary);
}

export function recentInputs(chat, min, max) {
  const inputs = [];
  let lastHero = '';
  for (let index = min; index <= max; index++) {
    const msg = chat[index];
    if (!msg || msg.is_user) continue;
    const swipeId = Number.isFinite(Number(msg.swipe_id)) ? Number(msg.swipe_id) : 0;
    const hero = String(safeVal(msg.variables?.[swipeId]?.stat_data?.主角?.姓名) ||
      safeVal(msg.variables?.[0]?.stat_data?.主角?.姓名) || '').trim();
    if (hero && hero !== '未知' && hero !== '无') lastHero = hero;
    inputs.push({ msg, index, swipeId, text: String(msg.mes || ''), heroName: hero || lastHero });
  }
  return inputs;
}

export function sameInput(a, b) {
  return !!a && a.msg === b.msg && a.index === b.index && a.swipeId === b.swipeId &&
    a.text === b.text && a.heroName === b.heroName;
}

export function readWindow(chat, vocabulary, inputs, parse) {
  if (typeof structuredClone !== 'function') return inputs.map(parse);
  const key = vocabularyKeyOf(vocabulary);
  const previous = windows.get(chat);
  const rows = new Map();
  const results = inputs.map(input => {
    const hit = previous?.key === key && previous.rows.get(input.index);
    const isHit = Boolean(hit && sameInput(hit.input, input));
    const value = isHit ? hit.value : parse(input);
    rows.set(input.index, { input, value });
    // Neither the merged result nor msg.extra may alias the cached tree.
    const out = value.parsed ? structuredClone(value) : value;
    if (!isHit && out && typeof out === 'object') {
      Object.defineProperty(out, '_freshParse', { value: true, enumerable: false });
    }
    return out;
  });
  windows.set(chat, { key, rows });
  return results;
}

export function readAggregatedWindow(chat, vocabulary, inputs, extraRefs, compute) {
  if (typeof structuredClone !== 'function') return compute();
  const key = vocabularyKeyOf(vocabulary);
  const previous = aggregatedWindows.get(chat);
  if (
    previous &&
    previous.key === key &&
    previous.inputs.length === inputs.length &&
    inputs.every((row, i) => sameInput(row, previous.inputs[i]) && previous.extraRefs[i] === extraRefs[i])
  ) {
    return structuredClone(previous.value);
  }
  const value = compute();
  aggregatedWindows.set(chat, {
    key,
    inputs,
    extraRefs,
    value: structuredClone(value),
  });
  return value;
}

export const hasWindow = chat => windows.has(chat);

// A synchronous reader always wins a race with startup precomputation.
export function seedWindow(chat, vocabulary, inputs, results) {
  if (windows.has(chat) || inputs.length !== results.length) return false;
  const rows = new Map(inputs.map((input, i) => [input.index, { input, value: results[i] }]));
  windows.set(chat, { key: vocabularyKeyOf(vocabulary), rows });
  return true;
}
