import { safeVal } from './vwd.js';

// K0/K1/K2/K3 shared dual-version rules for 《道渊》 v5.6 and v5.7.1.
// Never infer a wallet migration or rule switch from a bare numeric DC.

export const DC571 = Object.freeze([0, 2, 45, 85, 125, 165, 205, 245, 285, 325, 350, 390, 430, 470, 9999, '∞']);

export const REALM_TIERS_V56 = Object.freeze([
  Object.freeze({ index: 0, name: '凡人', world: '玄天界', minDc: 0, maxDc: 0, step: 0, singlePoint: true, breakthroughLabel: '凡人（DC:0）' }),
  Object.freeze({ index: 1, name: '炼气', world: '玄天界', minDc: 1, maxDc: 10, step: 1, singlePoint: false, breakthroughLabel: '炼气一层（DC:1）' }),
  Object.freeze({ index: 2, name: '筑基', world: '玄天界', minDc: 25, maxDc: 34, step: 3, singlePoint: false, breakthroughLabel: '筑基初期（DC:25）' }),
  Object.freeze({ index: 3, name: '金丹', world: '玄天界', minDc: 49, maxDc: 58, step: 3, singlePoint: false, breakthroughLabel: '金丹初期（DC:49）' }),
  Object.freeze({ index: 4, name: '元婴', world: '玄天界', minDc: 73, maxDc: 82, step: 3, singlePoint: false, breakthroughLabel: '元婴初期（DC:73）' }),
  Object.freeze({ index: 5, name: '化神', world: '玄天界', minDc: 97, maxDc: 106, step: 3, singlePoint: false, breakthroughLabel: '化神初期（DC:97）' }),
  Object.freeze({ index: 6, name: '炼虚', world: '玄天界', minDc: 121, maxDc: 130, step: 3, singlePoint: false, breakthroughLabel: '炼虚初期（DC:121）' }),
  Object.freeze({ index: 7, name: '合体', world: '玄天界', minDc: 145, maxDc: 154, step: 3, singlePoint: false, breakthroughLabel: '合体初期（DC:145）' }),
  Object.freeze({ index: 8, name: '大乘', world: '玄天界', minDc: 169, maxDc: 178, step: 3, singlePoint: false, breakthroughLabel: '大乘初期（DC:169）' }),
  Object.freeze({ index: 9, name: '渡劫', world: '玄天界', minDc: 182, maxDc: 182, step: 0, singlePoint: true, breakthroughLabel: '渡劫期（DC:182）' }),
  Object.freeze({ index: 10, name: '真仙', world: '仙界', minDc: 217, maxDc: 226, step: 3, singlePoint: false, breakthroughLabel: '真仙境初期（DC:217）' }),
  Object.freeze({ index: 11, name: '金仙', world: '仙界', minDc: 241, maxDc: 250, step: 3, singlePoint: false, breakthroughLabel: '金仙境初期（DC:241）' }),
  Object.freeze({ index: 12, name: '玄仙', world: '仙界', minDc: 265, maxDc: 274, step: 3, singlePoint: false, breakthroughLabel: '玄仙境初期（DC:265）' }),
  Object.freeze({ index: 13, name: '仙帝', world: '仙界', minDc: 289, maxDc: 298, step: 3, singlePoint: false, breakthroughLabel: '仙帝境初期（DC:289）' }),
  Object.freeze({ index: 14, name: '半步超脱', world: '仙界', minDc: 666, maxDc: 666, step: 0, singlePoint: true, breakthroughLabel: '半步超脱境（DC:666）' }),
  Object.freeze({ index: 15, name: '超脱', world: '仙界', minDc: 999, maxDc: 999, step: 0, singlePoint: true, breakthroughLabel: '超脱境（DC:999）' }),
]);

export const REALM_TIERS_V571 = Object.freeze([
  Object.freeze({ index: 0, name: '凡人', world: '玄天界', minDc: 0, maxDc: 0, step: 0, singlePoint: true, breakthroughLabel: '凡人（DC:0）' }),
  Object.freeze({ index: 1, name: '炼气', world: '玄天界', minDc: 2, maxDc: 20, step: 2, singlePoint: false, breakthroughLabel: '炼气一层（DC:2）' }),
  Object.freeze({ index: 2, name: '筑基', world: '玄天界', minDc: 45, maxDc: 60, step: 5, singlePoint: false, breakthroughLabel: '筑基初期（DC:45）' }),
  Object.freeze({ index: 3, name: '金丹', world: '玄天界', minDc: 85, maxDc: 100, step: 5, singlePoint: false, breakthroughLabel: '金丹初期（DC:85）' }),
  Object.freeze({ index: 4, name: '元婴', world: '玄天界', minDc: 125, maxDc: 140, step: 5, singlePoint: false, breakthroughLabel: '元婴初期（DC:125）' }),
  Object.freeze({ index: 5, name: '化神', world: '玄天界', minDc: 165, maxDc: 180, step: 5, singlePoint: false, breakthroughLabel: '化神初期（DC:165）' }),
  Object.freeze({ index: 6, name: '炼虚', world: '玄天界', minDc: 205, maxDc: 220, step: 5, singlePoint: false, breakthroughLabel: '炼虚初期（DC:205）' }),
  Object.freeze({ index: 7, name: '合体', world: '玄天界', minDc: 245, maxDc: 260, step: 5, singlePoint: false, breakthroughLabel: '合体初期（DC:245）' }),
  Object.freeze({ index: 8, name: '大乘', world: '玄天界', minDc: 285, maxDc: 300, step: 5, singlePoint: false, breakthroughLabel: '大乘初期（DC:285）' }),
  Object.freeze({ index: 9, name: '渡劫', world: '玄天界', minDc: 325, maxDc: 325, step: 0, singlePoint: true, breakthroughLabel: '渡劫期（DC:325）' }),
  Object.freeze({ index: 10, name: '真仙', world: '仙界', minDc: 350, maxDc: 365, step: 5, singlePoint: false, breakthroughLabel: '真仙境初期（DC:350）' }),
  Object.freeze({ index: 11, name: '金仙', world: '仙界', minDc: 390, maxDc: 405, step: 5, singlePoint: false, breakthroughLabel: '金仙境初期（DC:390）' }),
  Object.freeze({ index: 12, name: '玄仙', world: '仙界', minDc: 430, maxDc: 445, step: 5, singlePoint: false, breakthroughLabel: '玄仙境初期（DC:430）' }),
  Object.freeze({ index: 13, name: '仙帝', world: '仙界', minDc: 470, maxDc: 485, step: 5, singlePoint: false, breakthroughLabel: '仙帝境初期（DC:470）' }),
  Object.freeze({ index: 14, name: '半步超脱', world: '仙界', minDc: 9999, maxDc: 9999, step: 0, singlePoint: true, breakthroughLabel: '半步超脱境（DC:9999）' }),
  Object.freeze({ index: 15, name: '超脱', world: '仙界', minDc: Infinity, maxDc: Infinity, step: 0, singlePoint: true, isInfinite: true, breakthroughLabel: '超脱境（DC:∞）' }),
]);

export const STONES = Object.freeze(['下品灵石', '中品灵石', '上品灵石', '极品灵石', '仙灵石']);
export const STONE_WEIGHTS = Object.freeze({
  下品灵石: 1,
  中品灵石: 100,
  上品灵石: 10000,
  极品灵石: 1000000,
  仙灵石: 100000000,
  仙石: 100000000,
});

export const COMPANION_FORTUNE_NAMES = Object.freeze([
  '天·杂鱼读档—重来一次吧', '天·因果倒打—反弹啦笨蛋', '天·天道偏心—强行改命',
  '天·本尊赏赐—破烂变宝', '天·混沌乱炖—替你擦屁股', '天·装死大法—骗过笨蛋',
  '天·空气杂鱼—存在抹除', '天·笨蛋开窍—强行灌顶', '天·出厂重置—焕然一新', '天·雷劫放水—私吞补品',
  '玖·彼岸花开—赖床护命', '玖·月瞳一瞥—看穿把戏', '玖·红尘一扇—顺手牵羊',
  '玖·万法归寂—懒得动手', '玖·太素清茶—顺手喂口', '玖·瑶池红绳—拎包带走',
  '玖·木簪一划—嫌弃剪断', '玖·人间甜糖—听你唠叨', '玖·赤足一脚—踹开枷锁', '玖·银铃轻晃—把魂喊回',
]);

const companions = new Set(COMPANION_FORTUNE_NAMES);

export const isCompanion = (name) => companions.has(String(name ?? '').trim());

export const stoneKey = (key) => {
  const clean = String(key ?? '').trim();
  if (clean === '仙石') return '仙灵石';
  return STONES.includes(clean) ? clean : '';
};

export const hasWallet = (hero) => {
  const unwrapped = safeVal(hero);
  return Boolean(unwrapped && typeof unwrapped === 'object' && !Array.isArray(unwrapped) && Object.hasOwn(unwrapped, '灵石'));
};

export function isV571CardContext(stContext) {
  if (!stContext || typeof stContext !== 'object') return false;
  const charId = stContext.characterId;
  const charObj =
    charId !== undefined && charId !== null && Array.isArray(stContext.characters)
      ? stContext.characters[charId]
      : null;
  const candidates = [
    charObj?.name,
    stContext.name2,
    charObj?.data?.extensions?.world,
    charObj?.data?.character_book?.name,
    stContext.character_book?.name,
  ];
  return candidates.some((raw) => {
    const s = String(raw || '').trim();
    return /道渊|daoyuan/i.test(s) && /v?5\.(?:[7-9]|\d{2,})(?:\.\d+)?/i.test(s);
  });
}

export function isV56CardContext(stContext) {
  if (!stContext || typeof stContext !== 'object') return false;
  const charId = stContext.characterId;
  const charObj =
    charId !== undefined && charId !== null && Array.isArray(stContext.characters)
      ? stContext.characters[charId]
      : null;
  const candidates = [
    charObj?.name,
    stContext.name2,
    charObj?.data?.extensions?.world,
    charObj?.data?.character_book?.name,
    stContext.character_book?.name,
  ];
  return candidates.some((raw) => {
    const s = String(raw || '').trim();
    return /道渊|daoyuan/i.test(s) && /v?5\.[0-6](?:\.\d+)?\b/i.test(s);
  });
}

export function hasLegacyV56SaveMarker(stat) {
  const hero = safeVal(stat?.主角);
  if (!hero || typeof hero !== 'object' || Array.isArray(hero)) return false;
  if (hasWallet(hero)) return false;
  if (Object.hasOwn(hero, '炼丹') || Object.hasOwn(hero, '炼器')) return true;
  const bag = safeVal(hero.储物袋);
  if (bag && typeof bag === 'object' && !Array.isArray(bag)) {
    for (const k of Object.keys(bag)) {
      if (stoneKey(k)) return true;
    }
  }
  const realm = String(safeVal(hero.境界) || '').trim();
  if (!realm) return false;
  const dcParsed = parseDcValue(realm);
  if (dcParsed.finiteDc !== null) {
    const dc = dcParsed.finiteDc;
    let tierIdx = -1;
    if (/半步超脱|混元/.test(realm)) {
      tierIdx = 14;
    } else if (/超脱|道祖|圣人/.test(realm)) {
      tierIdx = 15;
    } else {
      for (let i = REALM_TIERS_V56.length - 3; i >= 1; i -= 1) {
        if (realm.includes(REALM_TIERS_V56[i].name)) {
          tierIdx = i;
          break;
        }
      }
    }
    if (tierIdx >= 1) {
      const v56 = REALM_TIERS_V56[tierIdx];
      const v571 = REALM_TIERS_V571[tierIdx];
      if (tierIdx === 1) {
        // v5.6 炼气 is 1..10 (step 1); v5.7.1 炼气 is even 2..20 (step 2). Odd 1,3,5,7,9 are strictly v5.6.
        if (dc >= 1 && dc <= 10 && dc % 2 === 1) return true;
      } else {
        const inV56 = dc >= v56.minDc && dc <= v56.maxDc;
        const inV571 = Number.isFinite(v571.minDc) && Number.isFinite(v571.maxDc) && dc >= v571.minDc && dc <= v571.maxDc;
        if (inV56 && !inV571) return true;
      }
    }
  }
  return false;
}

export function uses571(stat, stContext = null) {
  const hero = safeVal(stat?.主角);
  if (hasWallet(hero)) return true;
  const realm = String(safeVal(hero?.境界) || '').trim();
  if (/DC\s*[:：]\s*(?:∞|Infinity|9999\b)/i.test(realm)) return true;
  const qiyun = safeVal(hero?.气运);
  if (qiyun && typeof qiyun === 'object' && !Array.isArray(qiyun)) {
    if (Object.keys(qiyun).some((n) => /^[伪淫]·/.test(n) || isCompanion(n))) return true;
  }
  if (stContext && isV571CardContext(stContext) && !hasLegacyV56SaveMarker(stat)) {
    return true;
  }
  return false;
}

export function parseDcValue(realmRaw) {
  const rawText = String(safeVal(realmRaw) ?? '').trim();
  if (!rawText) return { finiteDc: null, isInfinite: false, rawText: '' };
  if (/DC\s*[:：]?\s*(?:∞|Infinity\b)/i.test(rawText)) {
    return { finiteDc: null, isInfinite: true, rawText };
  }
  const m = rawText.match(/DC\s*[:：]?\s*([+-]?\d+)/i);
  if (m) {
    const n = Number(m[1]);
    return { finiteDc: Number.isFinite(n) ? n : null, isInfinite: false, rawText };
  }
  return { finiteDc: null, isInfinite: false, rawText };
}

export function isInfiniteDcRealm(realmRaw, isV571 = false) {
  const parsed = parseDcValue(realmRaw);
  if (parsed.isInfinite) return true;
  if (isV571 && parsed.finiteDc === null && !/半步超脱/.test(parsed.rawText) && /超脱/.test(parsed.rawText)) {
    return true;
  }
  return false;
}

export function getRealmTiers(isV571 = false) {
  return isV571 ? REALM_TIERS_V571 : REALM_TIERS_V56;
}

export function formatBreakthroughLabel(realmIndex, isV571 = false) {
  const tiers = getRealmTiers(isV571);
  const idx = Math.max(0, Math.min(tiers.length - 1, Math.floor(Number(realmIndex) || 0)));
  return tiers[idx]?.breakthroughLabel || '凡人（DC:0）';
}

function createCombatRuleSpec(isV571) {
  if (isV571) {
    return Object.freeze({
      version: 'v5.7.1',
      manual: Object.freeze({ tian: 6, di: 4, xuan: 2, huang: 0 }),
      spiritRoot: Object.freeze({ tian: 4, di: 2, xuan: 1, huang: 0 }),
      mainArtifact: Object.freeze({ low: 1, mid: 2, high: 3, peak: 5 }),
      auxExternal: Object.freeze({ normal: 1, rare: 2, cap: 5 }),
      fortuneBreakBonus: 25,
      coOp: Object.freeze({ perAlly: 3, formation: 2, cap: 10 }),
      burnEssence: Object.freeze({ cost: 40, minEssenceExclusive: 40, bonus: 4, allyAuxBonus: 2 }),
      desperateBurst: Object.freeze({ minHp: 80, minEssence: 60, hpLock: 1, bonus: 25, penalty: -15 }),
      homeArrayBonus: 10,
      brackets: Object.freeze({
        mutualMax: 5,
        sameRealmLightMax: 10,
        sameRealmMidMax: 16,
        sameRealmHeavyMax: 24,
        majorCrossMin: 25,
        majorCrossMax: 49,
        absoluteSuppressionMin: 50,
      }),
    });
  }
  return Object.freeze({
    version: 'v5.6',
    manual: Object.freeze({ tian: 6, di: 3, xuan: 1, huang: 0 }),
    spiritRoot: Object.freeze({ tian: 3, di: 2, xuan: 1, huang: 0 }),
    mainArtifact: Object.freeze({ low: 1, mid: 1, high: 1, peak: 1 }),
    auxExternal: Object.freeze({ normal: 1, rare: 1, cap: 3 }),
    fortuneBreakBonus: 15,
    coOp: Object.freeze({ perAlly: 2, formation: 1, cap: 6 }),
    burnEssence: Object.freeze({ cost: 40, minEssenceExclusive: 39, bonus: 3, allyAuxBonus: 1 }),
    desperateBurst: Object.freeze({ minHp: 80, minEssence: 60, hpLock: 0, bonus: 15, penalty: -15 }),
    homeArrayBonus: 0,
    brackets: Object.freeze({
      mutualMax: 3,
      sameRealmLightMax: 5,
      sameRealmMidMax: 8,
      sameRealmHeavyMax: 14,
      majorCrossMin: 15,
      majorCrossMax: 29,
      absoluteSuppressionMin: 30,
    }),
  });
}

const legacyCombat = createCombatRuleSpec(false);
const currentCombat = createCombatRuleSpec(true);
export function getCombatRuleSpec(isV571 = false) {
  return isV571 ? currentCombat : legacyCombat;
}

// Compare actual effective DC. Breaking the barrier removes only the cross-realm floor.
export function compareDc571(left, right, { crossRealm = false, broken = false } = {}) {
  if (left === Infinity || right === Infinity) return { delta: null, label: '超脱判定' };
  if (![left, right].every(Number.isFinite)) return { delta: null, label: '境界待核' };
  const delta = Math.abs(left - right);
  const tier = currentCombat.brackets;
  const gap = crossRealm && !broken ? Math.max(delta, tier.majorCrossMin) : delta;
  const label = gap <= tier.mutualMax ? '双向交锋'
    : gap <= tier.sameRealmLightMax ? '轻压制'
    : gap <= tier.sameRealmMidMax ? '中压制'
    : gap <= tier.sameRealmHeavyMax ? '重压制'
    : gap <= tier.majorCrossMax ? '大境界压制' : '绝对压制';
  return { delta, label };
}

function isVwdTuple(val) {
  return Array.isArray(val) && val.length === 2 && typeof val[1] === 'string';
}

export function isValidWalletObject(hero) {
  const unwrappedHero = safeVal(hero);
  if (!hasWallet(unwrappedHero)) return false;
  const wallet = safeVal(unwrappedHero.灵石);
  return Boolean(wallet && typeof wallet === 'object' && !Array.isArray(wallet));
}

export function stoneBalance(hero, key) {
  const canonicalKey = stoneKey(key);
  if (!canonicalKey) return null;
  const unwrappedHero = safeVal(hero);
  if (!isValidWalletObject(unwrappedHero)) return null;
  const wallet = safeVal(unwrappedHero.灵石);
  const raw = wallet[canonicalKey];
  if (raw === undefined) return 0;
  const value = safeVal(raw);
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

export function setStoneBalance(hero, key, value) {
  const canonicalKey = stoneKey(key);
  if (
    !canonicalKey ||
    stoneBalance(hero, canonicalKey) === null ||
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < 0
  ) {
    throw new Error('灵石账户异常，暂停写入');
  }
  const unwrappedHero = safeVal(hero);
  const wallet = safeVal(unwrappedHero.灵石);
  if (isVwdTuple(wallet[canonicalKey])) {
    wallet[canonicalKey] = [value, wallet[canonicalKey][1]];
  } else {
    wallet[canonicalKey] = value;
  }
  return value;
}

export function resolveLegacyBagStoneKey(bag, rawKey) {
  const clean = String(rawKey ?? '').trim();
  const canonical = stoneKey(clean);
  if (!canonical) return '';
  if (canonical !== '仙灵石') return canonical;
  if (bag && typeof bag === 'object' && !Array.isArray(bag)) {
    if (Object.hasOwn(bag, clean)) return clean;
    if (Object.hasOwn(bag, '仙灵石')) return '仙灵石';
    if (Object.hasOwn(bag, '仙石')) return '仙石';
  }
  return clean === '仙石' ? '仙石' : '仙灵石';
}

export function readDualStoneBalance(stat, key) {
  const canonicalKey = stoneKey(key);
  if (!canonicalKey) return null;
  const hero = safeVal(stat?.主角);
  if (!hero || typeof hero !== 'object' || Array.isArray(hero)) return 0;
  // New v5.7.1 wallet takes strict priority: zero never falls back to bag, never sums with bag.
  if (hasWallet(hero)) {
    return stoneBalance(hero, canonicalKey);
  }
  const bag = safeVal(hero.储物袋);
  if (!bag || typeof bag !== 'object' || Array.isArray(bag)) return 0;
  const readOne = (k) => {
    const item = safeVal(bag[k]);
    if (!item || typeof item !== 'object') return 0;
    const qty = Number(safeVal(item.数量));
    return Number.isFinite(qty) && qty > 0 ? Math.floor(qty) : 0;
  };
  if (canonicalKey === '仙灵石') {
    return readOne(resolveLegacyBagStoneKey(bag, key));
  }
  return readOne(canonicalKey);
}

export function computeDualStoneEquivalent(stat) {
  const hero = safeVal(stat?.主角);
  if (!hero || typeof hero !== 'object' || Array.isArray(hero)) return 0;
  // Strictly separate: wallet mode ONLY sums 主角.灵石 (zero never falls back, never sums with bag).
  if (hasWallet(hero)) {
    if (!isValidWalletObject(hero)) return 0;
    let total = 0;
    for (const key of STONES) {
      const bal = stoneBalance(hero, key);
      if (bal === null) return 0;
      total += bal * STONE_WEIGHTS[key];
    }
    return Math.floor(total);
  }
  const bag = safeVal(hero.储物袋);
  if (!bag || typeof bag !== 'object' || Array.isArray(bag)) return 0;
  let total = 0;
  for (const [k, mult] of Object.entries(STONE_WEIGHTS)) {
    const item = safeVal(bag[k]);
    if (!item || typeof item !== 'object') continue;
    const qty = Number(safeVal(item.数量));
    if (Number.isFinite(qty) && qty > 0) {
      total += Math.floor(qty) * mult;
    }
  }
  return Math.floor(total);
}

export function applyDualStoneDelta(stat, rawKey, delta, fallbackDesc = '') {
  const canonicalKey = stoneKey(rawKey);
  if (!canonicalKey) {
    return { ok: false, reason: '无效灵石品阶' };
  }
  const numDelta = Number(delta);
  if (!Number.isSafeInteger(numDelta) || numDelta === 0) {
    return { ok: false, reason: '灵石增量必须为非零安全整数' };
  }
  const hero = safeVal(stat?.主角);
  if (!hero || typeof hero !== 'object' || Array.isArray(hero)) {
    return { ok: false, reason: '缺少主角档案' };
  }
  if (hasWallet(hero)) {
    const cur = stoneBalance(hero, canonicalKey);
    if (cur === null) {
      return { ok: false, mode: 'wallet', key: canonicalKey, reason: '灵石账户异常，暂停写入' };
    }
    const next = cur + numDelta;
    if (!Number.isSafeInteger(next) || next < 0) {
      return { ok: false, mode: 'wallet', key: canonicalKey, current: cur, reason: `${canonicalKey}余额不足` };
    }
    setStoneBalance(hero, canonicalKey, next);
    return { ok: true, mode: 'wallet', key: canonicalKey, before: cur, after: next, delta: numDelta };
  }

  // Legacy bag mode: never create 主角.灵石 on v5.6 saves.
  let bag = safeVal(hero.储物袋);
  if (!bag || typeof bag !== 'object' || Array.isArray(bag)) {
    if (numDelta < 0) {
      return { ok: false, mode: 'bag', key: canonicalKey, current: 0, reason: `${canonicalKey}余额不足` };
    }
    bag = {};
    if (isVwdTuple(hero.储物袋)) hero.储物袋 = [bag, hero.储物袋[1]];
    else hero.储物袋 = bag;
  }
  const targetKey = resolveLegacyBagStoneKey(bag, rawKey);
  const prevItem = safeVal(bag[targetKey]);
  const prevQty = Number.isFinite(Number(safeVal(prevItem?.数量)))
    ? Math.max(0, Math.floor(Number(safeVal(prevItem?.数量))))
    : 0;
  const nextQty = prevQty + numDelta;
  if (!Number.isSafeInteger(nextQty) || nextQty < 0) {
    return { ok: false, mode: 'bag', key: targetKey, current: prevQty, reason: `${targetKey}余额不足` };
  }
  if (nextQty === 0) {
    delete bag[targetKey];
  } else if (prevItem && typeof prevItem === 'object' && !Array.isArray(prevItem)) {
    if (isVwdTuple(prevItem.数量)) prevItem.数量 = [nextQty, prevItem.数量[1]];
    else prevItem.数量 = nextQty;
    if (prevItem.描述 === undefined && fallbackDesc) prevItem.描述 = fallbackDesc;
  } else {
    bag[targetKey] = {
      描述: fallbackDesc || '修真界流通灵石。',
      数量: nextQty,
    };
  }
  return { ok: true, mode: 'bag', key: targetKey, before: prevQty, after: nextQty, delta: numDelta };
}
