import { safeVal } from './vwd.js';

// Only the pure text parser is cached. Live extra data, access decisions and
// the merged per-floor view never enter this cache.
const windows = new WeakMap();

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
  const key = JSON.stringify(vocabulary);
  const previous = windows.get(chat);
  const rows = new Map();
  const results = inputs.map(input => {
    const hit = previous?.key === key && previous.rows.get(input.index);
    const value = hit && sameInput(hit.input, input) ? hit.value : parse(input);
    rows.set(input.index, { input, value });
    // Neither the merged result nor msg.extra may alias the cached tree.
    return value.parsed ? structuredClone(value) : value;
  });
  windows.set(chat, { key, rows });
  return results;
}

export const hasWindow = chat => windows.has(chat);

// A synchronous reader always wins a race with startup precomputation.
export function seedWindow(chat, vocabulary, inputs, results) {
  if (windows.has(chat) || inputs.length !== results.length) return false;
  const rows = new Map(inputs.map((input, i) => [input.index, { input, value: results[i] }]));
  windows.set(chat, { key: JSON.stringify(vocabulary), rows });
  return true;
}
