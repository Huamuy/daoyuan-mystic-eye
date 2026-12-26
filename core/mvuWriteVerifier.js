/**
 * Independent MVU Write Verifier & Card Schema Guard (`core/mvuWriteVerifier.js`).
 *
 * Pure browser-native ES Module (zero third-party dependencies).
 * Implements PLAN v2 Supplement F01 & F02:
 *  - Pre-write leaf-level diff capture (modified values & deleted keys) with VWD tuple unwrapping.
 *  - Independent readback verification allowing legal card default completion, derived fields,
 *    and harmless normalization without requiring full-tree `stat_data` deep equality.
 *  - Preserved non-MVU extension key (`dy_lingxi`, `dy_qiyun`, unknown 3rd-party keys) verification.
 *  - Card schema / whitelist validation before any non-MVU fallback channel is permitted.
 *  - Schema rejection error classification to prevent blind downgrade after MVU rejects data.
 */

import { safeVal } from './vwd.js';

export const MVU_READBACK_BACKOFF_MS = Object.freeze([0, 15, 25, 40, 60, 80]);

export const CARD_STAT_DATA_TOP_LEVEL_WHITELIST = Object.freeze([
  '世界',
  '主角',
  '人物',
  '道侣',
  '玉简',
  '灵宠',
  '宗门',
  '势力',
  '任务',
  '事件',
  '小手机',
  '系统',
  '榜单',
  '道友',
  '消息',
  '记录',
  '$meta',
  '$schema',
  '$器灵台词',
]);

const CARD_TOP_LEVEL_WHITELIST_SET = new Set(CARD_STAT_DATA_TOP_LEVEL_WHITELIST);

const FORBIDDEN_STAT_DATA_ROOT_KEYS = new Set([
  'dy_lingxi',
  'dy_qiyun',
  'daoyuan_l2_widgets_v1',
  'daoyuan_fate_ledger_v1',
  'daoyuan_l2_branch_governance_v1',
  '$internal',
  '__proto__',
  'constructor',
  'prototype',
  'stat_data',
  'display_data',
  'delta_data',
  'initialized_lorebooks',
]);

const BOUNDED_HERO_VITALS = new Set(['生命', '精血', '灵力', '修为', '神识', '道心']);
const STONE_TIERS = Object.freeze(['下品灵石', '中品灵石', '上品灵石', '极品灵石', '仙灵石']);
const CONTAINER_SECTION_KEYS = Object.freeze(['世界', '主角', '人物', '道侣', '玉简', '灵宠']);

function isPlainObject(val) {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return false;
  const proto = Object.getPrototypeOf(val);
  return proto === Object.prototype || proto === null;
}

function isIgnoredMetaKey(key, isRoot) {
  if (!key) return true;
  if (key === '$meta' || key === '$internal' || key === '$__META_EXTENSIBLE__$' || key === '$schema') {
    return true;
  }
  return key.startsWith('$') && !(isRoot && key === '$器灵台词');
}

export function stableValueEqualStrict(a, b) {
  if (Object.is(a, b)) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') {
    return false;
  }
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (!stableValueEqualStrict(a[i], b[i])) return false;
    }
    return true;
  }
  const keysA = Object.keys(a).filter((k) => a[k] !== undefined);
  const keysB = Object.keys(b).filter((k) => b[k] !== undefined);
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    if (!Object.hasOwn(b, k)) return false;
    if (!stableValueEqualStrict(a[k], b[k])) return false;
  }
  return true;
}

/**
 * Unwraps VWD tuples and strips MVU internal `$meta` keys so diff extraction and readback
 * compare semantic business values rather than wrapper noise.
 */
export function unwrapStatDataForDiff(input, isRoot = true, keyName = '', seen = new WeakSet()) {
  const unwrapped = safeVal(input, keyName);
  if (unwrapped === null || unwrapped === undefined) return unwrapped;
  const t = typeof unwrapped;
  if (t === 'function' || t === 'symbol') return undefined;
  if (t !== 'object') return unwrapped;
  if (unwrapped instanceof Date) return unwrapped.toISOString();
  if (seen.has(unwrapped)) return undefined;
  seen.add(unwrapped);
  try {
    if (Array.isArray(unwrapped)) {
      return unwrapped.map((item) => unwrapStatDataForDiff(item, false, '', seen));
    }
    const out = {};
    for (const k of Object.keys(unwrapped)) {
      if (isIgnoredMetaKey(k, isRoot)) continue;
      const nextVal = unwrapStatDataForDiff(unwrapped[k], false, k, seen);
      if (nextVal !== undefined) {
        out[k] = nextVal;
      }
    }
    return out;
  } finally {
    seen.delete(unwrapped);
  }
}

/**
 * Detects whether an exception or structured result represents an upstream card schema / Zod rejection.
 */
export function isSchemaValidationError(errOrRes) {
  if (!errOrRes || typeof errOrRes !== 'object') return false;
  if (errOrRes.schemaRejected === true || errOrRes.validationFailed === true) return true;
  const name = String(errOrRes.name || '');
  const code = String(errOrRes.code || '');
  if (name === 'ZodError' || code === 'SCHEMA_REJECTED' || code === 'VALIDATION_ERROR') return true;
  if (Array.isArray(errOrRes.issues) && errOrRes.issues.length > 0) return true;
  const msg = String(errOrRes.message || errOrRes.reason || '');
  return /zod|schema|invalid_type|校验失败|结构校验|字段校验|白名单|validation\s*failed/i.test(msg);
}

/**
 * Validates `stat_data` against 《道渊》 v5.6 / v5.7.1 card constraints before permitting
 * any fallback write when the host has no usable MVU write API.
 */
export function validateCardStatDataForFallback(nextStatData, priorStatData = null) {
  if (!isPlainObject(nextStatData)) {
    return {
      ok: false,
      status: 'failed',
      schemaRejected: true,
      reason: '原卡结构校验失败：stat_data 必须为普通对象',
    };
  }

  const priorObj = isPlainObject(priorStatData) ? priorStatData : {};
  for (const key of Object.keys(nextStatData)) {
    if (FORBIDDEN_STAT_DATA_ROOT_KEYS.has(key)) {
      return {
        ok: false,
        status: 'failed',
        schemaRejected: true,
        reason: `原卡结构校验失败：禁止向 stat_data 写入非法顶层键「${key}」`,
      };
    }
    if (!CARD_TOP_LEVEL_WHITELIST_SET.has(key) && !Object.hasOwn(priorObj, key)) {
      return {
        ok: false,
        status: 'failed',
        schemaRejected: true,
        reason: `原卡结构校验失败：顶层键「${key}」不在原卡允许白名单内`,
      };
    }
  }

  for (const secKey of CONTAINER_SECTION_KEYS) {
    if (nextStatData[secKey] === undefined) continue;
    const secVal = safeVal(nextStatData[secKey], secKey);
    if (!isPlainObject(secVal)) {
      return {
        ok: false,
        status: 'failed',
        schemaRejected: true,
        reason: `原卡结构校验失败：顶层分区「${secKey}」必须为对象`,
      };
    }
  }

  const hero = safeVal(nextStatData.主角, '主角');
  if (!isPlainObject(hero)) {
    return {
      ok: false,
      status: 'failed',
      schemaRejected: true,
      reason: '原卡结构校验失败：缺少合法的主角对象',
    };
  }

  const hasHeroAnchor =
    hero.姓名 !== undefined ||
    hero.境界 !== undefined ||
    hero.气运 !== undefined ||
    hero.生命 !== undefined;
  if (!hasHeroAnchor) {
    return {
      ok: false,
      status: 'failed',
      schemaRejected: true,
      reason: '原卡结构校验失败：主角缺少核心锚点字段（姓名/境界/气运/生命）',
    };
  }

  if (hero.气运 !== undefined && !isPlainObject(safeVal(hero.气运, '气运'))) {
    return {
      ok: false,
      status: 'failed',
      schemaRejected: true,
      reason: '原卡结构校验失败：主角.气运 必须为对象',
    };
  }

  for (const vitalKey of BOUNDED_HERO_VITALS) {
    if (hero[vitalKey] === undefined) continue;
    const rawVal = safeVal(hero[vitalKey], vitalKey);
    if (typeof rawVal === 'number') {
      if (!Number.isFinite(rawVal) || rawVal < 0) {
        return {
          ok: false,
          status: 'failed',
          schemaRejected: true,
          reason: `原卡结构校验失败：主角.${vitalKey} 数值非法（${rawVal}）`,
        };
      }
    }
  }

  if (hero.灵石 !== undefined) {
    const wallet = safeVal(hero.灵石, '灵石');
    if (!isPlainObject(wallet)) {
      return {
        ok: false,
        status: 'failed',
        schemaRejected: true,
        reason: '原卡结构校验失败：主角.灵石 必须为对象',
      };
    }
    for (const tier of STONE_TIERS) {
      if (wallet[tier] === undefined) continue;
      const bal = safeVal(wallet[tier], tier);
      if (typeof bal !== 'number' || !Number.isSafeInteger(bal) || bal < 0) {
        return {
          ok: false,
          status: 'failed',
          schemaRejected: true,
          reason: `原卡结构校验失败：主角.灵石.${tier} 数值非法（${bal}）`,
        };
      }
    }
  }

  if (hero.储物袋 !== undefined) {
    const bag = safeVal(hero.储物袋, '储物袋');
    if (!isPlainObject(bag)) {
      return {
        ok: false,
        status: 'failed',
        schemaRejected: true,
        reason: '原卡结构校验失败：主角.储物袋 必须为对象',
      };
    }
    for (const [itemName, itemRaw] of Object.entries(bag)) {
      if (itemName.startsWith('$')) continue;
      const itemVal = safeVal(itemRaw, itemName);
      if (!isPlainObject(itemVal)) {
        return {
          ok: false,
          status: 'failed',
          schemaRejected: true,
          reason: `原卡结构校验失败：储物袋物品「${itemName}」必须为对象`,
        };
      }
      if (itemVal.数量 !== undefined) {
        const qty = Number(safeVal(itemVal.数量, '数量'));
        if (!Number.isFinite(qty) || qty <= 0) {
          return {
            ok: false,
            status: 'failed',
            schemaRejected: true,
            reason: `原卡结构校验失败：储物袋物品「${itemName}」数量必须大于 0`,
          };
        }
      }
    }
  }

  return { ok: true };
}

function collectAddedLeaves(obj, basePath, oldValueForBranch, out) {
  const keys = Object.keys(obj).filter((k) => obj[k] !== undefined);
  if (keys.length === 0) {
    out.push({
      path: [...basePath],
      pathStr: basePath.join('.'),
      kind: 'set',
      oldValue: oldValueForBranch,
      expectedValue: {},
      allowAdditionalKeys: true,
    });
    return;
  }
  for (const k of keys) {
    const childPath = [...basePath, k];
    const v = obj[k];
    if (isPlainObject(v)) {
      collectAddedLeaves(v, childPath, undefined, out);
    } else {
      out.push({
        path: childPath,
        pathStr: childPath.join('.'),
        kind: 'set',
        oldValue: undefined,
        expectedValue: v,
        allowAdditionalKeys: false,
      });
    }
  }
}

/**
 * Extracts leaf-level modified and deleted field paths between `beforeRawStat` and `afterRawStat`.
 */
export function extractStatDataDiff(beforeRawStat, afterRawStat) {
  const beforeNorm = unwrapStatDataForDiff(beforeRawStat, true);
  const afterNorm = unwrapStatDataForDiff(afterRawStat, true);
  const diffs = [];

  if (!isPlainObject(afterNorm)) {
    return { beforeNorm, afterNorm, diffs };
  }

  const walk = (b, a, path) => {
    if (stableValueEqualStrict(b, a)) return;
    if (isPlainObject(a)) {
      if (isPlainObject(b)) {
        for (const k of Object.keys(b)) {
          if (b[k] === undefined) continue;
          if (!Object.hasOwn(a, k) || a[k] === undefined) {
            const p = [...path, k];
            diffs.push({
              path: p,
              pathStr: p.join('.'),
              kind: 'delete',
              oldValue: b[k],
              expectedValue: undefined,
              allowAdditionalKeys: false,
            });
          }
        }
        for (const k of Object.keys(a)) {
          if (a[k] === undefined) continue;
          const p = [...path, k];
          if (!Object.hasOwn(b, k) || b[k] === undefined) {
            if (isPlainObject(a[k])) {
              collectAddedLeaves(a[k], p, undefined, diffs);
            } else {
              diffs.push({
                path: p,
                pathStr: p.join('.'),
                kind: 'set',
                oldValue: undefined,
                expectedValue: a[k],
                allowAdditionalKeys: false,
              });
            }
          } else {
            walk(b[k], a[k], p);
          }
        }
        return;
      }
      // Value changed from primitive/array/undefined to a plain object (e.g., string fortune -> object)
      collectAddedLeaves(a, path, b, diffs);
      return;
    }

    diffs.push({
      path: [...path],
      pathStr: path.join('.'),
      kind: 'set',
      oldValue: b,
      expectedValue: a,
      allowAdditionalKeys: false,
    });
  };

  walk(isPlainObject(beforeNorm) ? beforeNorm : {}, afterNorm, []);
  return { beforeNorm, afterNorm, diffs };
}

function readNormalizedPath(rootObj, path) {
  if (!isPlainObject(rootObj)) return { found: false, value: undefined };
  let cur = rootObj;
  for (let i = 0; i < path.length; i += 1) {
    const seg = path[i];
    if (!isPlainObject(cur) || !Object.hasOwn(cur, seg) || cur[seg] === undefined) {
      return { found: false, value: undefined };
    }
    cur = cur[seg];
  }
  return { found: true, value: cur };
}

function matchesWithCardNormalization(actualVal, expectedVal, diff) {
  if (stableValueEqualStrict(actualVal, expectedVal)) return true;

  // Empty object created by us may legally receive card default keys
  if (diff.allowAdditionalKeys && isPlainObject(expectedVal) && isPlainObject(actualVal)) {
    return true;
  }

  // Never treat an unchanged oldValue as a normalized match when expectedValue !== oldValue
  if (diff.oldValue !== undefined && stableValueEqualStrict(actualVal, diff.oldValue)) {
    return false;
  }

  // Harmless string whitespace normalization
  if (typeof actualVal === 'string' && typeof expectedVal === 'string') {
    if (actualVal.trim() === expectedVal.trim()) return true;
  }

  // Harmless numeric/string coercion or float rounding normalization
  if (typeof expectedVal === 'number' && Number.isFinite(expectedVal)) {
    if (typeof actualVal === 'number' && Number.isFinite(actualVal)) {
      if (Math.abs(actualVal - expectedVal) < 1e-9) return true;
      // Legal card vital clamping (e.g., 0..100 on 主角 bounded vitals)
      if (
        diff.path.length === 2 &&
        diff.path[0] === '主角' &&
        BOUNDED_HERO_VITALS.has(diff.path[1])
      ) {
        if ((expectedVal > 100 && actualVal === 100) || (expectedVal < 0 && actualVal === 0)) {
          return true;
        }
      }
    } else if (typeof actualVal === 'string' && actualVal.trim() !== '') {
      const parsed = Number(actualVal.trim());
      if (Number.isFinite(parsed) && Math.abs(parsed - expectedVal) < 1e-9) return true;
    }
  } else if (typeof actualVal === 'number' && Number.isFinite(actualVal) && typeof expectedVal === 'string' && expectedVal.trim() !== '') {
    const parsed = Number(expectedVal.trim());
    if (Number.isFinite(parsed) && Math.abs(parsed - actualVal) < 1e-9) return true;
  }

  // Arrays of objects where the card added legal default keys to elements
  if (Array.isArray(actualVal) && Array.isArray(expectedVal) && actualVal.length === expectedVal.length) {
    let allOk = true;
    for (let i = 0; i < expectedVal.length; i += 1) {
      const eItem = expectedVal[i];
      const aItem = actualVal[i];
      if (isPlainObject(eItem) && isPlainObject(aItem)) {
        for (const k of Object.keys(eItem)) {
          if (eItem[k] === undefined) continue;
          if (!Object.hasOwn(aItem, k) || !stableValueEqualStrict(aItem[k], eItem[k])) {
            allOk = false;
            break;
          }
        }
      } else if (!stableValueEqualStrict(aItem, eItem)) {
        allOk = false;
      }
      if (!allOk) break;
    }
    if (allOk) return true;
  }

  return false;
}

/**
 * Verifies independently read-back `stat_data` against captured field diffs.
 * Allows legal card default completion, derived fields, and harmless normalization.
 */
export function verifyStatDataReadback(actualRawStat, diffs) {
  const actualNorm = unwrapStatDataForDiff(actualRawStat, true);
  if (!isPlainObject(actualNorm)) {
    return {
      ok: false,
      mismatches: [{ path: 'stat_data', reason: 'missing_or_invalid_stat_data' }],
    };
  }
  const mismatches = [];
  for (const diff of Array.isArray(diffs) ? diffs : []) {
    const probe = readNormalizedPath(actualNorm, diff.path);
    if (diff.kind === 'delete') {
      if (probe.found && probe.value !== null && probe.value !== undefined) {
        mismatches.push({
          path: diff.pathStr,
          kind: 'delete',
          expected: undefined,
          actual: probe.value,
        });
      }
      continue;
    }
    if (!probe.found) {
      mismatches.push({
        path: diff.pathStr,
        kind: 'set',
        expected: diff.expectedValue,
        actual: undefined,
      });
      continue;
    }
    if (!matchesWithCardNormalization(probe.value, diff.expectedValue, diff)) {
      mismatches.push({
        path: diff.pathStr,
        kind: 'set',
        expected: diff.expectedValue,
        actual: probe.value,
      });
    }
  }
  return {
    ok: mismatches.length === 0,
    mismatches,
  };
}

/**
 * Verifies that all non-MVU extension keys (`dy_lingxi`, `dy_qiyun`, unknown 3rd-party keys)
 * remain intact in the read-back bucket.
 */
export function verifyPreservedExtensionKeys(actualBucket, preservedEntries) {
  if (!Array.isArray(preservedEntries) || preservedEntries.length === 0) {
    return { ok: true, missingKeys: [], alteredKeys: [] };
  }
  if (!isPlainObject(actualBucket)) {
    return {
      ok: false,
      missingKeys: preservedEntries.map(([k]) => k),
      alteredKeys: [],
    };
  }
  const missingKeys = [];
  const alteredKeys = [];
  for (const [extKey, expectedVal] of preservedEntries) {
    if (!Object.hasOwn(actualBucket, extKey)) {
      missingKeys.push(extKey);
    } else if (!stableValueEqualStrict(actualBucket[extKey], expectedVal)) {
      alteredKeys.push(extKey);
    }
  }
  return {
    ok: missingKeys.length === 0 && alteredKeys.length === 0,
    missingKeys,
    alteredKeys,
  };
}
