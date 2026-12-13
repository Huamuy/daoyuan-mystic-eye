// Plain list keys that must NEVER be mistaken for MVU VWD `[value, description]` 2-element tuples
export const NON_VWD_ARRAY_KEYS = new Set([
  '$器灵台词',
  '弱点识破',
  '天机洞察',
  '破防建议',
  '剧本剧透',
  '灵根鉴识',
  '弱点',
  'tags',
  'entries',
]);

/**
 * Unwraps VWD `[value, description]` tuples cleanly (including plain-object VWD tuples `[obj, desc]`)
 * while leaving regular arrays and protected list keys (`NON_VWD_ARRAY_KEYS`) intact.
 * @param {any} val
 * @param {string} [keyName]
 */
export function safeVal(val, keyName = '') {
  if (keyName && NON_VWD_ARRAY_KEYS.has(keyName)) {
    return val;
  }
  if (Array.isArray(val) && val.length === 2 && typeof val[1] === 'string') {
    const v0 = val[0];
    if (
      typeof v0 === 'number' ||
      typeof v0 === 'string' ||
      typeof v0 === 'boolean' ||
      (v0 !== null && typeof v0 === 'object' && !Array.isArray(v0))
    ) {
      return v0;
    }
  }
  return val;
}
