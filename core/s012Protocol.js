/**
 * S0 / S1 / S2 Three-Tier On-Demand Micro-Protocol Engine for 《道渊 v5.6》 v1.3.0.
 *
 * - S0: Pure `stat_data` real numeric & prose mapping with VWD tuple `safeVal` & `$meta` stripping.
 * - S1: 100% backward-compatible `<MysticEyeData>` sidecar keys (`在场`, `气运补全`),
 *       plus loose JSON repair, Swipe-level caching, and 60-floor history lookback.
 * - S2: Optional top-level `"ext_panels": {}` inside `<MysticEyeData>` strictly for dynamic-list
 *       fortunes (simulator/chat/stream/auction/pawn), capped at MAX 3 focused slots per turn.
 * - Scope Isolation: Switching to any non-《道渊》character card immediately clears `setExtensionPrompt` to `""`,
 *   and transient `evData.chat` stripping runs ONLY when `isDaoyuanCardActive()` is strictly true
 *   without ever mutating `context.chat[i].mes`.
 */

import { EXT_PROMPT_ID } from './legacyMigration.js';
import { recentInputs, readWindow, readAggregatedWindow } from './sidecarReadCache.js';
import {
  FORTUNE_UI_REGISTRY,
  isQiyunItemSuppressed,
  isStarOrbitFortune,
  isTrueTierFortune,
  resolveFortuneVisionDomains,
  resolveUserSystemSpec,
} from '../modules/fortuneUiRegistry.js';
import { cacheableSidecar, readFortuneView } from '../modules/fortuneView.js';
import * as l2RegMod from '../modules/l2WidgetRegistry.js';
import { confirmMainChatActions, listL2Widgets, resolveSupersededFortuneSets, subscribeActionLedger, withoutDaoquScan } from '../modules/l2WidgetRegistry.js';
import { legacyFortuneName } from '../modules/canonicalFortuneCatalog.js';
import {
  getCombatRuleSpec,
  isCompanion,
  isInfiniteDcRealm,
  parseDcValue,
  uses571,
} from './cardRules.js';

import { NON_VWD_ARRAY_KEYS, safeVal } from './vwd.js';
import {
  hasPlaybookTags,
  parseDyPatchFromText,
  parseDySceneFromText,
  stripPlaybookTagsFromText,
} from './xmlPlaybookProtocol.js';
export { NON_VWD_ARRAY_KEYS, safeVal, isQiyunItemSuppressed };

export const MAX_S2_EXT_PANEL_SLOTS = 3;

export const LOCKED_S1_INSIGHT_KEYS = [
  '性别',
  '模式',
  '唤醒',
  '状态简评',
  '印记',
  '隐藏执念',
  '弱点识破',
  '弱点看破',
  '破防建议',
  '剧本剧透',
  '灵根鉴识',
  '系统任务',
  '法则支配',
  '天机洞察',
];

const SIDE_TAG_BLOCK_RE = /<(?:MysticEyeData|mystic_eye_data|daoyuan_qiyun)\b[^>]*>[\s\S]*?<\/(?:MysticEyeData|mystic_eye_data|daoyuan_qiyun)>/gi;
const SIDE_TAG_UNCLOSED_RE = /<(?:MysticEyeData|mystic_eye_data|daoyuan_qiyun)\b[^>]*>[\s\S]*$/gi;
const SIDE_TAG_OPEN_RE = /<(?:MysticEyeData|mystic_eye_data|daoyuan_qiyun)\b/i;

/**
 * Strips MVU internal meta keys (`$meta`, `$internal`, `$__META_EXTENSIBLE__$`, etc.) recursively
 * in a single pass with cycle protection (`WeakSet`) and `safeVal` unwrapping,
 * while preserving `stat_data.$器灵台词` at the root and respecting `NON_VWD_ARRAY_KEYS`.
 * @param {any} input
 * @param {boolean} [isRoot]
 * @param {string} [keyName]
 * @param {WeakSet<object>} [seen]
 */
export function omitMetaKeys(input, isRoot = false, keyName = '', seen = new WeakSet()) {
  const unwrapped = safeVal(input, keyName);
  if (unwrapped === null || unwrapped === undefined) {
    return unwrapped;
  }
  const t = typeof unwrapped;
  if (t === 'function' || t === 'symbol') {
    return undefined;
  }
  if (t !== 'object') {
    return unwrapped;
  }
  if (unwrapped instanceof Date) {
    return unwrapped.toISOString();
  }
  if (seen.has(unwrapped)) {
    return undefined;
  }
  seen.add(unwrapped);
  try {
    if (Array.isArray(unwrapped)) {
      const arrOut = new Array(unwrapped.length);
      for (let i = 0; i < unwrapped.length; i += 1) {
        const item = omitMetaKeys(unwrapped[i], false, '', seen);
        arrOut[i] = item === undefined ? null : item;
      }
      return arrOut;
    }
    const out = {};
    const keys = Object.keys(unwrapped);
    for (let i = 0; i < keys.length; i += 1) {
      const k = keys[i];
      if (!k) continue;
      if (k === '$meta' || k === '$internal' || k === '$__META_EXTENSIBLE__$' || k === '$schema') {
        continue;
      }
      if (k.startsWith('$') && !(isRoot && k === '$器灵台词')) {
        continue;
      }
      const nextVal = omitMetaKeys(unwrapped[k], false, k, seen);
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
 * Normalizes a `stat_data` object in a single pass by stripping reactive Proxies,
 * MVU meta keys, and VWD tuples without redundant `JSON.parse(JSON.stringify(...))`.
 * @param {any} rawStat
 */
export function normalizeStatDataTree(rawStat) {
  if (!rawStat || typeof rawStat !== 'object') return null;
  try {
    return omitMetaKeys(rawStat, true, '', new WeakSet());
  } catch (err) {
    console.warn('[s012Protocol] normalizeStatDataTree single-pass fallback:', err);
    try {
      return omitMetaKeys(JSON.parse(JSON.stringify(rawStat)), true, '', new WeakSet());
    } catch (err2) {
      console.warn('[s012Protocol] normalizeStatDataTree JSON fallback failed:', err2);
      return null;
    }
  }
}

/** @type {WeakMap<object, { name: string, world: string, active: boolean }>} */
const charCardActiveCache = new WeakMap();

/**
 * Strict scope check: activates ONLY when the current session belongs to 《道渊》
 * (by card name, worldbook name, TavernHelper scripts tuple/object, or valid `stat_data.主角` schema).
 * @param {any} stContext
 * @param {any} statData
 * @returns {boolean}
 */
export function isDaoyuanCardActive(stContext, statData) {
  const charId = stContext?.characterId;
  const charObj =
    charId !== undefined && charId !== null && Array.isArray(stContext?.characters)
      ? stContext.characters[charId]
      : null;

  const cardName = String(charObj?.name || stContext?.name2 || '').trim();
  if (/道渊|daoyuan/i.test(cardName)) {
    return true;
  }

  const worldName = String(
    charObj?.data?.extensions?.world ||
      charObj?.data?.character_book?.name ||
      ''
  ).trim();
  if (/道渊|daoyuan/i.test(worldName)) {
    return true;
  }

  if (charObj && typeof charObj === 'object') {
    const cached = charCardActiveCache.get(charObj);
    if (cached && cached.name === String(charObj.name || '') && cached.world === worldName) {
      if (cached.active) return true;
    } else {
      // Check TavernHelper scripts in BOTH object `{ scripts: [...] }` and tuple `[['scripts', [...]]]` formats
      const thExt = charObj?.data?.extensions?.tavern_helper;
      let scriptsArr = [];
      if (Array.isArray(thExt)) {
        const scriptsTuple = thExt.find((item) => Array.isArray(item) && item[0] === 'scripts' && Array.isArray(item[1]));
        scriptsArr = scriptsTuple ? scriptsTuple[1] : thExt;
      } else if (Array.isArray(thExt?.scripts)) {
        scriptsArr = thExt.scripts;
      }
      const scriptMatch = scriptsArr.some((s) =>
        /道渊|MagVarUpdate@daoyuan/i.test(`${s?.name || ''} ${s?.content || ''}`)
      );
      charCardActiveCache.set(charObj, {
        name: String(charObj.name || ''),
        world: worldName,
        active: scriptMatch,
      });
      if (scriptMatch) return true;
    }
  }

  // Fallback check on valid `stat_data.主角` cultivation structure
  const hero = statData?.主角;
  if (
    hero &&
    typeof hero === 'object' &&
    ('境界' in hero || '灵根' in hero) &&
    hero.气运 &&
    typeof hero.气运 === 'object'
  ) {
    return true;
  }

  return false;
}

/**
 * Detects whether a generation request is a secondary MVU extra-model / quiet / phone analysis call
 * during which our Stage-1 prompt must stay silent.
 * @param {any} evData
 * @param {any} mvuGlobal
 * @param {boolean} mvuUpdateLock
 * @returns {boolean}
 */
export function isExtraModelAnalysisCall(evData, mvuGlobal, mvuUpdateLock = false) {
  if (mvuUpdateLock) return true;
  try {
    if (typeof mvuGlobal?.isDuringExtraAnalysis === 'function' && mvuGlobal.isDuringExtraAnalysis()) {
      return true;
    }
  } catch (err) {
    console.warn('[MysticEye] isExtraModelAnalysisCall probe failed (assuming active):', err);
    return true;
  }
  if (!evData || typeof evData !== 'object') return false;
  if (evData.type === 'quiet' || evData.quiet_prompt || evData.isQuiet) return true;

  const reqType = String(evData.type || evData.requestType || '').toLowerCase();
  if (reqType && !['normal', 'continue', 'regenerate', 'swipe', 'impersonate'].includes(reqType)) {
    return true;
  }

  const chatArr = Array.isArray(evData.chat) ? evData.chat : [];
  if (chatArr.length === 0) return false;

  const extractMsgText = (m) => {
    if (!m) return '';
    if (typeof m.content === 'string') return m.content;
    if (Array.isArray(m.content)) {
      return m.content.map((p) => (p && typeof p.text === 'string' ? p.text : '')).join('\n');
    }
    return '';
  };

  const allText = chatArr.map(extractMsgText).join('\n');
  const sysBlob = chatArr
    .filter((m) => m && m.role === 'system')
    .map(extractMsgText)
    .join('\n');
  const nonSysCount = chatArr.filter((m) => m && m.role !== 'system').length;

  if (/增量校正|道渊小手机|Mandatory per-category checklist/.test(sysBlob) && nonSysCount <= 2) {
    return true;
  }
  if (
    allText.includes('<status_current_variables>') &&
    allText.includes('<UpdateVariable>') &&
    chatArr.length <= 4
  ) {
    return true;
  }
  return false;
}

/**
 * Pure S0 helper: parses integer DC from strings like `化神后期（DC:103）`.
 * Returns `null` for `DC:∞` so finite arithmetic never silently yields `NaN`.
 * Use `parseRealDcMeta()` when handling v5.7.1 transcendent `∞` realms.
 */
export function parseRealDcNumber(realmStr) {
  const parsed = parseDcValue(realmStr);
  return parsed.finiteDc;
}

export function parseRealDcMeta(realmStr, isV571 = false) {
  const parsed = parseDcValue(realmStr);
  const infinite = parsed.isInfinite || isInfiniteDcRealm(realmStr, isV571);
  if (infinite) {
    return { dc: Infinity, finiteDc: null, isInfinite: true, display: '∞' };
  }
  return {
    dc: parsed.finiteDc,
    finiteDc: parsed.finiteDc,
    isInfinite: false,
    display: parsed.finiteDc !== null ? String(parsed.finiteDc) : '',
  };
}

/**
 * Pure S0 helper: parses bounded 0~100 real numeric values from `stat_data`.
 */
export function parseRealBoundedPct(raw) {
  const unwrapped = safeVal(raw);
  if (unwrapped === null || unwrapped === undefined) return null;
  if (typeof unwrapped === 'number') {
    if (!Number.isFinite(unwrapped)) return null;
    return Math.max(0, Math.min(100, Math.round(unwrapped)));
  }
  if (typeof unwrapped === 'string') {
    const s = unwrapped.trim();
    if (!s) return null;
    const frac = s.match(/^([+-]?\d+(?:\.\d+)?)\s*\/\s*([+-]?\d+(?:\.\d+)?)$/);
    if (frac) {
      const num = Number(frac[1]);
      const den = Number(frac[2]);
      if (!Number.isFinite(num) || !Number.isFinite(den) || den <= 0) return null;
      return Math.max(0, Math.min(100, Math.round((num / den) * 100)));
    }
    const plain = s.match(/^([+-]?\d+(?:\.\d+)?)\s*%?$/);
    if (plain) {
      const val = Number(plain[1]);
      if (!Number.isFinite(val)) return null;
      return Math.max(0, Math.min(100, Math.round(val)));
    }
  }
  return null;
}

const CROSS_REALM_DELTA_RE = /(?:无视|越|跨)?\s*Δ?DC\s*[≤<=]+\s*(\d+)/i;

/**
 * Canonical non-combat preset dictionary for《道渊 5.5》(750 pure catalog).
 * Strictly ZERO individual `±DC` fields; combat effective DC is computed exclusively by
 * `computeHeavenlyDaoEffectiveDc()` per《修仙战斗系统·天道判定规则》.
 * `ignoreSuppression` / `crossDelta` govern HUD ocular viewing visibility ONLY.
 */
export const CANONICAL_FORTUNE_BONUS_PRESETS = {
  '真·天命反派': { mult: 3, cultPct: 40, ignoreSuppression: true },
  '真·天命大反派': { mult: 10, cultPct: 60, ignoreSuppression: true },
  '真·深蓝加点': { mult: 5, cultPct: 120, ignoreSuppression: true },
  '真·功法简化系统': { mult: 4, cultPct: 150, ignoreSuppression: true },
  '真·挂机修仙': { mult: 100, cultPct: 200, ignoreSuppression: true },
  '真·人生模拟器': { mult: 3, cultPct: 80, ignoreSuppression: true },
  '真·每日签到系统': { mult: 3, cultPct: 70, ignoreSuppression: true },
  '真·授徒十倍返还': { mult: 10, cultPct: 100, ignoreSuppression: true },
  '真·神级选择系统': { mult: 4, cultPct: 80, ignoreSuppression: true },
  '真·诸天聊天群': { mult: 4, cultPct: 90, ignoreSuppression: true },
  '真·好感度显示': { mult: 1.6, cultPct: 25, ignoreSuppression: true },
  '真·重瞳者': { mult: 2.5, cultPct: 40, ignoreSuppression: true },
  '真·人生剧本': { mult: 2, cultPct: 30, ignoreSuppression: true },
  '真·吞噬进化': { mult: 5, cultPct: 110, ignoreSuppression: true },
  '真·荒古圣体': { mult: 3.5, cultPct: 80, ignoreSuppression: true },
  '真·苍天霸体': { mult: 3, cultPct: 75, ignoreSuppression: true },
  '真·混沌体': { mult: 3.5, cultPct: 90, ignoreSuppression: true },
  '真·先天道胎': { mult: 3, cultPct: 100, ignoreSuppression: true },
  '真·至尊骨': { mult: 3, cultPct: 65, ignoreSuppression: true },
  '真·伴生帝兵': { mult: 3, cultPct: 45, ignoreSuppression: true },
  '真·佛怒火莲': { mult: 3, cultPct: 50, ignoreSuppression: true },
  '真·读心术': { mult: 2, cultPct: 25, ignoreSuppression: true },
  '阴阳眼': { mult: 1.5, cultPct: 15, crossDelta: 20 },
  '重瞳者': { mult: 1.8, cultPct: 25, crossDelta: 20 },
  '鉴女无数': { mult: 1.6, cultPct: 20, crossDelta: 15 },
  '深蓝加点': { mult: 2, cultPct: 60, crossDelta: 15 },
  '功法简化系统': { mult: 2, cultPct: 80, crossDelta: 10 },
  '挂机修仙': { mult: 3, cultPct: 100, crossDelta: 10 },
  '人生模拟器': { mult: 2, cultPct: 45, crossDelta: 15 },
  '每日签到系统': { mult: 2, cultPct: 40, crossDelta: 10 },
  '授徒十倍返还': { mult: 10, cultPct: 50, crossDelta: 15 },
  '神级选择系统': { mult: 2, cultPct: 40, crossDelta: 15 },
  '好感度显示': { mult: 1.25, cultPct: 10, crossDelta: 10 },
  '弱点识破': { mult: 2.5, cultPct: 10, crossDelta: 15 },
  '弱点看破': { mult: 1.5, cultPct: 15, crossDelta: 20 },
  '读心术': { mult: 1.5, cultPct: 10, crossDelta: 20 },
  '媚骨天成': { mult: 1.8, cultPct: 40, crossDelta: 15 },
  '阳精灌顶': { mult: 1.75, cultPct: 50, crossDelta: 15 },
  '采阴补阳': { mult: 2, cultPct: 60, crossDelta: 15 },
  '极品炉鼎': { mult: 2.5, cultPct: 60, crossDelta: 10 },
  '肉体遥控器': { mult: 1.6, cultPct: 10, crossDelta: 15 },
  '身体权限': { mult: 1.6, cultPct: 10, crossDelta: 15 },
  '催眠手机': { mult: 1.6, cultPct: 10, crossDelta: 15 },
  '荒古圣体': { mult: 2.5, cultPct: 50, crossDelta: 20 },
  '苍天霸体': { mult: 2.2, cultPct: 45, crossDelta: 20 },
  '混沌体': { mult: 2.5, cultPct: 65, crossDelta: 20 },
};

/**
 * Normalizes `stat_data.主角.气运` entries (handling VWD tuples, plain strings, legacy `状态` aliases,
 * sidecar `气运补全`, and registry/preset fallback text) and computes single-source `isTrueTier` & `isActivatable`.
 */
export function normalizeHeroQiyunList(qiyunMap, sidecarData = null) {
  if (!qiyunMap || typeof qiyunMap !== 'object') return [];
  const sideComp =
    sidecarData?.气运补全 && typeof sidecarData.气运补全 === 'object' ? sidecarData.气运补全 : {};
  const out = [];

  for (const [rawName, rawVal] of Object.entries(qiyunMap)) {
    const name = String(rawName || '').trim();
    if (!name || name.startsWith('$') || rawVal === null || rawVal === undefined) continue;
    const unwrapped = safeVal(rawVal);
    let objVal = null;
    let rawEff = '';
    if (typeof unwrapped === 'string') {
      rawEff = unwrapped.trim();
      objVal = { 类型: '被动', 效果: rawEff, 使用状态: '常驻', 压制状态: '正常' };
    } else if (unwrapped && typeof unwrapped === 'object') {
      objVal = unwrapped;
      rawEff = String(safeVal(unwrapped.效果) ?? safeVal(unwrapped.描述) ?? '').trim();
    } else {
      continue;
    }

    const type = String(safeVal(objVal.类型) || '被动').trim();
    const useSt = String(safeVal(objVal.使用状态) || safeVal(objVal.状态) || '常驻').trim();
    const supSt = String(safeVal(objVal.压制状态) || '正常').trim();
    const sideEff = String(safeVal(sideComp[name]) || '').trim();
    const reg = FORTUNE_UI_REGISTRY[name] || FORTUNE_UI_REGISTRY[name.replace(/^真[·・]/, '')] || null;
    const effect = rawEff || sideEff || String(reg?.subtitle || '').trim();
    const restricted = isQiyunItemSuppressed({ 使用状态: useSt, 压制状态: supSt });
    const isTrueTier = isTrueTierFortune(name, type, effect);
    const isActivatable = Boolean(
      /主动|催动|发动|施展|开启|切换|可激活/.test(`${type} ${useSt} ${effect}`) ||
        (type && !/^(?:常驻|被动)$/.test(type))
    );

    out.push({
      name,
      type,
      useSt,
      supSt,
      effect,
      restricted,
      isTrueTier,
      isActivatable,
      rawObj: objVal,
    });
  }
  return out;
}

function hasUnboundedIgnoreSuppression(effectText, isTrue = false) {
  if (isTrue) return true;
  const text = String(effectText || '');
  if (!text) return false;
  const withoutBounded = text.replace(
    /(?:无视|越|跨|免疫)?\s*Δ?DC\s*[≤<=]+\s*\d+[^。；;，,]{0,12}?(?:压制|差|差距|屏蔽|壁垒|门槛|限制|桎梏)?/gi,
    ''
  );
  return /无视(?:一切|任何|所有|全部)?\s*(?:Δ?DC|境界|等级|位格|阶位)\s*(?:差|差距|压制|屏蔽|壁垒|门槛|限制|桎梏)|(?:真·)?无视(?:一切|任何|所有)\s*(?:压制|壁垒|限制)|免疫(?:一切|任何|所有|境界|位格)\s*压制/.test(
    withoutBounded
  );
}

const EXCLUDE_COMBAT_BODY_RE =
  /炉鼎|媚骨|名器|阳精|采阴|合欢|双修|坤泽|孕育|产乳|母乳|淫纹|敏感体质|活体|受孕|发情|春药|媚体|魅体|献祭|污染|血脉污染|榨精|肉便器|非酋|招黑|禁地|寒毒|火毒|丹毒|走火入魔|残魂|夺舍|雷亟|绝脉|受损严重|累赘|被挖去|体质虚弱|诅咒|病弱|残缺|厄运/;

const POSITIVE_COMBAT_BODY_NAME_RE =
  /^(?:真[·・])?(?:荒古圣体|苍天霸体|混沌体|混沌道体|先天道胎|三足金乌|祖龙血脉|不化骨|神象镇狱|反伤刺甲|天命剑骨|天生剑骨|剑骨|真龙血脉|凤凰血脉|朱雀血脉|玄武血脉|白虎血脉|麒麟血脉|饕餮血脉|鲲鹏血脉|太阳真火|南明离火|太阴真火|混沌青莲火|异火|霸体|圣体|战体|金刚不坏|龙象般若)/;

const CROSS_REALM_ARTIFACT_NAME_RE = /^(?:真[·・](?:伴生帝兵|至尊骨|佛怒火莲))$/;

const NEGATIVE_TYPE_RE = /负面|诅咒|减益|瑕疵|厄运|惩罚/;

const NEGATIVE_FORTUNE_RE =
  /非酋|招黑|禁地体质|无惨女修|生命共享[（(]负面[）)]|寒毒入体|火毒攻心|丹毒缠身|走火入魔|残魂转世|夺舍重生|雷亟之体|经脉寸断|气海破碎|灵根残缺|天生绝脉|九阳绝脉|九阴绝脉|血脉诅咒|贞洁诅咒|淫纹诅咒|空间错乱|天妒英才|恶灵附体|闭口禅|倒霉透顶|灾星|天煞孤星|厄运|废柴|受损严重.*累赘|曾被挖去.*虚弱/;

/**
 * Classifies a single fortune into its Heavenly Dao combat slot category.
 * Strictly excludes erotic/Kunze/Qianyuan-sensual/damaged/negative physiques from `same_realm_external_body`.
 * NOTE: Beneficial `（M）` Kunze fortunes with counter-attack or cultivation gains (e.g. 快感反噬/被缚之舞/破碎新生)
 * are NEVER blanket-classified as `negative_flaw`.
 */
export function classifyFortuneHeavenlyDaoSlot(qName, effText = '', qType = '', opts = {}) {
  const name = String(qName || '').trim();
  const eff = String(effText || '').trim();
  const typeStr = String(qType || '').trim();
  const blob = `${name} ${eff}`;
  const isV571 = Boolean(opts?.isV571);
  const isTrue = /^真[·・]/.test(name);
  const isPseudo = name.includes('伪');
  const isEroPrefixed = /^淫[·・]/.test(name);

  if (isCompanion(name)) {
    return {
      slot: 'companion_isolated',
      label: '灵根伴生底牌（独立留存，插件不计加成）',
      countsAsSameRealmExternal: false,
      countsAsCrossRealmArtifact: false,
      eligibleForActiveFortune15: false,
      eligibleForActiveFortune25: false,
      isCompanion: true,
    };
  }

  if (!isTrue && (NEGATIVE_TYPE_RE.test(typeStr) || NEGATIVE_FORTUNE_RE.test(blob))) {
    return {
      slot: 'negative_flaw',
      label: '负面瑕疵（气运+0）',
      countsAsSameRealmExternal: false,
      countsAsCrossRealmArtifact: false,
      eligibleForActiveFortune15: false,
      eligibleForActiveFortune25: false,
    };
  }

  if (isV571) {
    if (isPseudo) {
      return {
        slot: 'pseudo_fortune',
        label: '伪气运（DC+0，不破壁）',
        countsAsSameRealmExternal: false,
        countsAsCrossRealmArtifact: false,
        eligibleForActiveFortune15: false,
        eligibleForActiveFortune25: false,
      };
    }

    if (isEroPrefixed || /因果律|绝对免伤|免除本轮常规伤害|时间回溯|常识修改|催眠|强制交互|情欲因果|控场|反伤|反弹伤害|强制(?:尬舞|拔网线|下线|和解|休假)|时间停止/.test(blob)) {
      return {
        slot: 'causal_or_ero',
        label: '因果律/淫系气运（DC+0，有效DC差<50生效）',
        countsAsSameRealmExternal: false,
        countsAsCrossRealmArtifact: false,
        eligibleForActiveFortune15: false,
        eligibleForActiveFortune25: false,
        causalLimitDelta: 50,
      };
    }

    if (/一次性保命|替死|复活甲|免死一次|濒死触发.*失效/.test(blob)) {
      return {
        slot: 'one_shot_lifesaver',
        label: '一次性保命底牌（DC+0，绝境触发）',
        countsAsSameRealmExternal: false,
        countsAsCrossRealmArtifact: false,
        eligibleForActiveFortune15: false,
        eligibleForActiveFortune25: false,
      };
    }

    if (CROSS_REALM_ARTIFACT_NAME_RE.test(name) || /越阶外物双模式|蓄能攻伐/.test(eff)) {
      return {
        slot: 'cross_realm_artifact',
        label: '越阶外物（自保+20 / 蓄能或拼命+25破壁）',
        countsAsSameRealmExternal: false,
        countsAsCrossRealmArtifact: true,
        eligibleForActiveFortune15: true,
        eligibleForActiveFortune25: true,
      };
    }

    const excludedAsCombatBody = EXCLUDE_COMBAT_BODY_RE.test(blob);
    const isCombatBody =
      !excludedAsCombatBody &&
      (POSITIVE_COMBAT_BODY_NAME_RE.test(name) || /\[天道槽位\]\s*常驻计入同阶外物/.test(eff));
    const isRareBody = isCombatBody && /真·|极品|先天|太古|混沌|异火|神体|帝体|圣体/.test(blob);

    if (isCombatBody) {
      return {
        slot: 'same_realm_external_body',
        label: isTrue
          ? `辅助外物 +${isRareBody ? 2 : 1} · 真气运破壁 +25`
          : `辅助外物 +${isRareBody ? 2 : 1}（阵营上限+5）`,
        countsAsSameRealmExternal: true,
        externalWeight: isRareBody ? 2 : 1,
        countsAsCrossRealmArtifact: false,
        eligibleForActiveFortune15: isTrue,
        eligibleForActiveFortune25: isTrue,
      };
    }

    if (isTrue || /战力增幅|\[天道槽位\]\s*斗法(?:催动|搏杀|危局|攻心)|主动气运\s*\+(?:15|25)/.test(eff)) {
      return {
        slot: 'active_fortune_25',
        label: '战力/真气运（+25 破壁，上限+25不叠）',
        countsAsSameRealmExternal: false,
        countsAsCrossRealmArtifact: false,
        eligibleForActiveFortune15: true,
        eligibleForActiveFortune25: true,
      };
    }

    return {
      slot: 'non_combat',
      label: '非战气运（DC+0，不破壁）',
      countsAsSameRealmExternal: false,
      countsAsCrossRealmArtifact: false,
      eligibleForActiveFortune15: false,
      eligibleForActiveFortune25: false,
    };
  }

  if (CROSS_REALM_ARTIFACT_NAME_RE.test(name) || /越阶外物双模式/.test(eff)) {
    return {
      slot: 'cross_realm_artifact',
      label: '越阶外物（自保+20 / 燃血攻+15）',
      countsAsSameRealmExternal: false,
      countsAsCrossRealmArtifact: true,
      eligibleForActiveFortune15: true,
    };
  }

  const excludedAsCombatBody = EXCLUDE_COMBAT_BODY_RE.test(blob);
  const isCombatBody =
    !excludedAsCombatBody &&
    (POSITIVE_COMBAT_BODY_NAME_RE.test(name) || /\[天道槽位\]\s*常驻计入同阶外物/.test(eff));

  if (isCombatBody) {
    return {
      slot: 'same_realm_external_body',
      label: '同阶外物 +1 · 催动+15',
      countsAsSameRealmExternal: true,
      countsAsCrossRealmArtifact: false,
      eligibleForActiveFortune15: true,
    };
  }

  if (/\[天道槽位\]\s*斗法(?:催动|搏杀|危局|攻心)|主动气运\s*\+15/.test(eff) || isTrue) {
    return {
      slot: 'active_fortune_15',
      label: '主动气运槽（催动 +15 封顶）',
      countsAsSameRealmExternal: false,
      countsAsCrossRealmArtifact: false,
      eligibleForActiveFortune15: true,
    };
  }

  return {
    slot: 'non_combat',
    label: '非斗法 / 催动气运槽（+15 封顶）',
    countsAsSameRealmExternal: false,
    countsAsCrossRealmArtifact: false,
    eligibleForActiveFortune15: true,
  };
}

/**
 * Two-stage priority parser for `stat_data.主角.灵根`:
 *  v5.6:   天品 +3 / 地品 +2 / 玄品 +1 / 黄品·凡品 +0
 *  v5.7.1: 天品 +4 / 地品 +2 / 玄品 +1 / 黄品·凡品 +0
 */
export function parseSpiritRootBonus(spiritRootStr, isMortal = false, opts = {}) {
  if (isMortal) return { bonus: 0, tierLabel: '凡人无灵根加成', source: 'mortal_guard' };
  const s = String(safeVal(spiritRootStr) || '').trim();
  if (!s || /^(?:未知|无|—|-)$/.test(s)) {
    return { bonus: 0, tierLabel: '未明（+0）', source: 'empty' };
  }
  const spec = getCombatRuleSpec(Boolean(opts?.isV571)).spiritRoot;

  // Stage 1: Explicit grade prefix takes absolute precedence
  if (/天品|仙品|神品|圣品|极品灵根/.test(s)) {
    return { bonus: spec.tian, tierLabel: `天品（+${spec.tian}）`, source: 'explicit_tier' };
  }
  if (/地品/.test(s)) {
    return { bonus: spec.di, tierLabel: `地品（+${spec.di}）`, source: 'explicit_tier' };
  }
  if (/玄品/.test(s)) {
    return { bonus: spec.xuan, tierLabel: `玄品（+${spec.xuan}）`, source: 'explicit_tier' };
  }
  if (/黄品|凡品|废灵根|伪灵根|无灵根|杂灵根/.test(s)) {
    return { bonus: 0, tierLabel: '黄品/凡品（+0）', source: 'explicit_tier' };
  }

  // Stage 2: Root form fallback (only when no explicit grade keyword was found)
  if (/天灵根|极品单灵根|混沌灵根|仙灵根|神灵根|鸿蒙灵根|源初|先天道胎|先天纯阳圣骨|先天剑骨|单灵根/.test(s)) {
    return { bonus: spec.tian, tierLabel: `天品推算（+${spec.tian}）`, source: 'form_fallback' };
  }
  if (/地灵根|变异灵根|异灵根|雷灵根|冰灵根|风灵根|暗灵根|光灵根|剑灵根|太阴.*灵根|纯阳.*灵根|双灵根|真灵根/.test(s)) {
    return { bonus: spec.di, tierLabel: `地品推算（+${spec.di}）`, source: 'form_fallback' };
  }
  if (/玄灵根|三灵根|上品灵根/.test(s)) {
    return { bonus: spec.xuan, tierLabel: `玄品推算（+${spec.xuan}）`, source: 'form_fallback' };
  }
  return { bonus: 0, tierLabel: '黄品及以下（+0）', source: 'default' };
}

/**
 * Parses highest learned manual grade from `stat_data.主角.功法`:
 *  v5.6:   天+6 / 地+3 / 玄+1 / 黄+0
 *  v5.7.1: 天+6 / 地+4 / 玄+2 / 黄+0
 */
export function parseHighestManualBonus(manualsMap, isMortal = false, opts = {}) {
  if (isMortal) return { bonus: 0, tierLabel: '凡人无功法加成', bestManualName: '' };
  if (!manualsMap || typeof manualsMap !== 'object') {
    return { bonus: 0, tierLabel: '无功法（+0）', bestManualName: '' };
  }
  const spec = getCombatRuleSpec(Boolean(opts?.isV571)).manual;
  let bestBonus = 0;
  let bestTier = '黄阶及以下（+0）';
  let bestName = '';

  for (const [mName, rawManual] of Object.entries(safeVal(manualsMap) || {})) {
    const mVal = safeVal(rawManual);
    if (!mName || mName.startsWith('$') || !mVal || typeof mVal !== 'object') continue;
    const stage = String(safeVal(mVal.境界) || '').trim();
    if (/未入门|未修|未习|无/.test(stage)) continue;
    const type = String(safeVal(mVal.类型) || '');
    const blob = opts.isV571
      ? [mVal.品阶, mVal.等级, type, mName].map(v => String(safeVal(v) || '')).find(v => /[天地玄黄仙神圣][阶品]|仙经|仙诀|帝经|帝诀|神诀/.test(v)) || ''
      : `${mName} ${type} ${stage} ${String(safeVal(mVal.描述) || '')}`;
    let b = 0;
    let tier = '黄阶及以下（+0）';
    if (/天阶|天品|仙品|仙经|仙诀|帝经|帝诀|神品|神诀|镇派|太古|圣阶|圣品/.test(blob)) {
      b = spec.tian;
      tier = `天阶（+${spec.tian}）`;
    } else if (/地阶|地品|镇宗|上乘|灵诀|秘典/.test(blob)) {
      b = spec.di;
      tier = `地阶（+${spec.di}）`;
    } else if (/玄阶|玄品|中乘/.test(blob)) {
      b = spec.xuan;
      tier = `玄阶（+${spec.xuan}）`;
    }
    if (b > bestBonus || (b === bestBonus && !bestName)) {
      bestBonus = b;
      bestTier = tier;
      bestName = mName;
    }
  }
  if (!bestName) return { bonus: 0, tierLabel: '未习功法（+0）', bestManualName: '' };
  return { bonus: bestBonus, tierLabel: bestTier, bestManualName: bestName };
}

function mainArtifactBonus571(grade, type, name) {
  const tier = [grade, type, name].map(s => s.match(/[下中上极]品/)?.[0]).find(Boolean);
  return ({ 下品: 1, 中品: 2, 上品: 3, 极品: 5 })[tier] ?? 0;
}

/**
 * Pure read-only Heavenly Dao Effective DC Calculator supporting BOTH v5.6 and v5.7.1 rules.
 * - v5.6:   功法(6/3/1) + 灵根(3/2/1) + 同阶外物(上限+3) + 主动气运(+15)
 * - v5.7.1: 功法(6/4/2) + 灵根(4/2/1) + 主战器物最高1件(1/2/3/5) + 辅助外物(1/2, 上限+5) + 战力/真气运破壁(+25) + 主场大阵参考(+10) + 合击(+3/+2, 上限+10)
 * - 超脱境(DC:∞): handled independently without numeric subtraction.
 * - 20 天·/玖· companion fortunes are strictly isolated and excluded from combat bonuses.
 */
export function computeHeavenlyDaoEffectiveDc(statData, sidecarData = null, opts = {}) {
  const hero = safeVal(statData?.主角) || {};
  const isV571 = opts?.isV571 !== undefined ? Boolean(opts.isV571) : uses571(statData, opts?.stContext || null);
  const spec = getCombatRuleSpec(isV571);
  const realmStr = String(safeVal(hero.境界) || '凡人（DC:0）').trim();
  const dcMeta = parseRealDcMeta(realmStr, isV571);
  const isInfinite = dcMeta.isInfinite;
  const baseDc = isInfinite ? Infinity : Math.max(0, dcMeta.finiteDc ?? 0);
  const isMortal =
    !isInfinite &&
    baseDc <= 0 &&
    !/炼气|筑基|金丹|元婴|化神|炼虚|合体|大乘|渡劫|真仙|散仙|人仙|地仙|天仙|金仙|玄仙|仙帝|半步超脱|超脱|混元|太乙|大罗|道祖/.test(realmStr);

  const manualInfo = parseHighestManualBonus(hero.功法, isMortal, { isV571 });
  const rootInfo = parseSpiritRootBonus(hero.灵根, isMortal, { isV571 });

  const externalSources = [];
  let hasCrossRealmArtifact = false;
  const crossRealmArtifacts = [];
  let mainArtifactBonus = 0;
  let mainArtifactName = '';

  // 1. Active undamaged `主角.器物` (NEVER counts `储物袋`)
  const artifactsMap = safeVal(hero.器物) || {};
  const declared = Array.isArray(opts.declaredArtifacts) ? new Set(opts.declaredArtifacts) : null;
  for (const [aName, rawArtifact] of Object.entries(artifactsMap)) {
    const aVal = safeVal(rawArtifact);
    if (!aName || aName.startsWith('$') || !aVal || typeof aVal !== 'object') continue;
    const wear = Number(safeVal(aVal.损耗度) ?? 0);
    const st = String(safeVal(aVal.状态) || '正常').trim();
    const grade = String(safeVal(aVal.等级) || safeVal(aVal.品阶) || '').trim();
    const typeText = String(safeVal(aVal.类型) || '').trim();
    const desc = String(safeVal(aVal.描述) || '').trim();
    if (Number.isFinite(wear) && wear >= 100) continue;
    if (/损毁|破碎|封印|死寂|失效|未启用|未开启|休眠|遗失|损坏|报废/.test(st)) continue;
    const cross = isV571 ? /越阶|蓄能攻伐/.test(`${typeText} ${grade} ${st}`) : /帝兵|仙器|至宝|越阶外物|极道/.test(`${aName} ${grade} ${desc}`);
    if (cross) {
      hasCrossRealmArtifact = true;
      crossRealmArtifacts.push(aName);
    }
    if (isV571) {
      if (isMortal || cross || /储备|未祭出|未装备|收起|未使用/.test(st)) continue;
      // An explicit round declaration overrides the equipment preview, including an empty list.
      const configured = /已祭出|催动中|使用中/.test(st);
      if (declared ? !declared.has(aName) : !configured) continue;
      if (/辅助|防御|辅物|异火|大阵/.test(typeText + grade)) {
        const rare = /极品|稀有|稀缺/.test(grade + typeText);
        externalSources.push({ name: aName, category: '辅助器物', bonus: rare ? 2 : 1 });
      } else {
        const bonus = mainArtifactBonus571(grade, typeText, aName);
        if (bonus > mainArtifactBonus) {
          mainArtifactBonus = bonus;
          mainArtifactName = aName;
        }
      }
    } else {
      externalSources.push({ name: aName, category: '器物', bonus: 1 });
    }
  }

  // 2. Active non-suppressed fortunes (20 天·/玖· companions strictly excluded)
  const qiyunMap = safeVal(hero.气运) || {};
  const sidecarComp =
    sidecarData?.气运补全 && typeof sidecarData.气运补全 === 'object' ? sidecarData.气运补全 : {};
  const eligibleFortuneNames = [];
  const negativeFortuneNames = [];
  for (const [qName, rawFortune] of Object.entries(qiyunMap)) {
    const qVal = safeVal(rawFortune);
    if (!qName || qName.startsWith('$') || isCompanion(qName) || isQiyunItemSuppressed(qVal)) continue;
    const rawEff = String(safeVal(qVal?.效果) ?? safeVal(qVal?.描述) ?? '').trim();
    const rawType = String(safeVal(qVal?.类型) || '').trim();
    const sideEff = String(safeVal(sidecarComp[qName]) || '').trim();
    const eff = rawEff || sideEff;
    const cls = classifyFortuneHeavenlyDaoSlot(qName, eff, rawType, { isV571 });
    if (cls.isCompanion) continue;
    if (cls.slot === 'negative_flaw') {
      negativeFortuneNames.push(qName);
      continue;
    }
    if (cls.countsAsCrossRealmArtifact) {
      hasCrossRealmArtifact = true;
      crossRealmArtifacts.push(qName);
    }
    if (cls.countsAsSameRealmExternal && (!isV571 || opts.declaredFortunes?.includes(qName) || /催动中|使用中|已激发/.test(String(safeVal(qVal?.使用状态))))) {
      externalSources.push({
        name: qName,
        category: '体质/血脉',
        bonus: isV571 ? (cls.externalWeight || 1) : 1,
      });
    }
    const eligibleForSlot = isV571 ? Boolean(cls.eligibleForActiveFortune25) : Boolean(cls.eligibleForActiveFortune15);
    if (eligibleForSlot) {
      eligibleFortuneNames.push(qName);
    }
  }

  // 3. Active combat-ready `stat_data.灵宠`
  const petsMap = !isV571 && statData?.灵宠 && typeof statData.灵宠 === 'object' ? statData.灵宠 : {};
  for (const [pName, pVal] of Object.entries(petsMap)) {
    if (!pName || pName.startsWith('$') || !pVal || typeof pVal !== 'object') continue;
    const st = String(safeVal(pVal.状态) || '正常').trim();
    const hp = parseRealBoundedPct(pVal.生命);
    if (hp !== null && hp <= 0) continue;
    if (/重伤|濒死|休眠|封印|死亡|阵亡|幼生未战|未孵化|昏迷|沉睡/.test(st)) continue;
    externalSources.push({ name: pName, category: '灵宠', bonus: 1 });
  }

  const rawExternalCount = externalSources.length;
  const rawExternalSum = externalSources.reduce((sum, src) => sum + (Number(src.bonus) || 1), 0);
  const auxCap = spec.auxExternal.cap;
  const auxExternalBonus = isV571 && isMortal ? 0 : Math.min(auxCap, rawExternalSum);
  const normalExternalBonus = isV571 ? mainArtifactBonus + auxExternalBonus : auxExternalBonus;
  const fortuneSlotBonus = eligibleFortuneNames.length > 0 && !(isV571 && isMortal) ? spec.fortuneBreakBonus : 0;

  const normalBonusTotal = manualInfo.bonus + rootInfo.bonus + normalExternalBonus;
  const normalEffectiveDc = isInfinite ? Infinity : baseDc + normalBonusTotal;
  const activeFortuneDc = isInfinite ? Infinity : normalEffectiveDc + fortuneSlotBonus;
  const maxCapExternal = isV571 ? (isMortal ? 0 : mainArtifactBonus + auxCap) : auxCap;
  const maxCapEffectiveDc = isInfinite ? Infinity : baseDc + manualInfo.bonus + rootInfo.bonus + maxCapExternal + fortuneSlotBonus;

  const heroHp = parseRealBoundedPct(hero.生命) ?? 100;
  const heroEssence = parseRealBoundedPct(hero.精血) ?? 100;

  return {
    ruleVersion: spec.version,
    isV571,
    isInfinite,
    effectiveDcDisplay: isInfinite ? '∞' : String(normalEffectiveDc),
    baseDc,
    isMortal,
    manualBonus: manualInfo.bonus,
    manualTierLabel: manualInfo.tierLabel,
    bestManualName: manualInfo.bestManualName,
    spiritRootBonus: rootInfo.bonus,
    spiritRootTierLabel: rootInfo.tierLabel,
    mainArtifactBonus,
    mainArtifactName,
    auxExternalBonus,
    auxExternalCap: auxCap,
    normalExternalBonus,
    rawExternalCount,
    externalSources,
    fortuneSlotBonus,
    fortuneSlotCap: spec.fortuneBreakBonus,
    eligibleFortuneCount: eligibleFortuneNames.length,
    eligibleFortuneNames,
    negativeFortuneNames,
    hasCrossRealmArtifact,
    crossRealmArtifacts,
    homeArrayBonusRef: spec.homeArrayBonus,
    coOpRef: spec.coOp,
    suppressionBrackets: spec.brackets,
    normalBonusTotal,
    normalEffectiveDc,
    activeFortuneDc,
    maxCapEffectiveDc,
    burstRef: {
      heroHp,
      heroEssence,
      burnEssenceBonus: spec.burnEssence.bonus,
      canBurnEssence40: isV571 ? !isMortal && !isInfinite && heroHp > 0 && heroEssence > 40 : heroEssence >= 40,
      desperateBonus: spec.desperateBurst.bonus,
      desperateHpLock: spec.desperateBurst.hpLock,
      canDesperateCrossRealm: hasCrossRealmArtifact && heroHp >= 80 && heroEssence >= 60 && (!isV571 || (!isMortal && !isInfinite)),
    },
  };
}

// Read-only round preview. The card owns declarations, dice, injury and MVU settlement.
export function previewBattle571(hd, round = {}) {
  if (!hd?.isV571 || hd.isInfinite || hd.isMortal) return null;
  const rules = getCombatRuleSpec(true);
  const { heroHp, canDesperateCrossRealm, canBurnEssence40 } = hd.burstRef;
  if (heroHp <= 0) return null;
  const friendly = round.mode === '友好切磋';
  const contest = round.mode === '宗门大比';
  const desperate = round.burn === 'desperate' && canDesperateCrossRealm && !friendly && !contest;
  const regular = round.burn === 'regular' && canBurnEssence40;
  const formationAllowed = !contest || round.team === true;
  // Only present, living, same-major-realm allies eligible against this opponent count.
  const allies = formationAllowed && Number.isSafeInteger(round.eligibleAllies) ? Math.max(0, round.eligibleAllies) : 0;
  const coOp = allies ? Math.min(rules.coOp.cap, allies * rules.coOp.perAlly + (round.formation ? rules.coOp.formation : 0)) : 0;
  const home = round.homeArray && !friendly && !contest ? rules.homeArrayBonus : 0;
  const active = hd.eligibleFortuneNames.includes(round.fortune);
  const charged = hd.crossRealmArtifacts.includes(round.chargedArtifact);
  const substitute = charged && round.realmGap >= 2 && Number.isFinite(round.artifactBaseDc) && round.artifactBaseDc > hd.baseDc;
  const base = substitute ? round.artifactBaseDc : hd.baseDc;
  const breakBonus = !substitute && (active || desperate || charged) ? rules.fortuneBreakBonus : 0;
  const burnBonus = regular ? rules.burnEssence.bonus : 0;
  const hpModifier = desperate ? rules.desperateBurst.penalty : heroHp >= 70 ? 0 : heroHp >= 40 ? -5 : heroHp >= 10 ? -15 : -30;
  const allyAux = round.allyBurn && allies ? Math.min(rules.burnEssence.allyAuxBonus, hd.auxExternalCap - hd.auxExternalBonus) : 0;
  return {
    effectiveDc: base + hd.normalBonusTotal + breakBonus + burnBonus + coOp + home + allyAux,
    broken: Boolean(substitute || breakBonus), breakBonus, coOp, home, hpModifier,
    hpLock: desperate ? rules.desperateBurst.hpLock : null,
    essenceCost: desperate ? rules.desperateBurst.minEssence : regular ? rules.burnEssence.cost : 0,
  };
}

export function lookupCanonicalFortunePreset(qName, effText = '') {
  const cleanName = String(qName || '').trim();
  if (!cleanName || isCompanion(cleanName)) return null;
  const mappedName = legacyFortuneName(cleanName);
  if (CANONICAL_FORTUNE_BONUS_PRESETS[cleanName]) {
    return CANONICAL_FORTUNE_BONUS_PRESETS[cleanName];
  }
  if (CANONICAL_FORTUNE_BONUS_PRESETS[mappedName]) {
    return CANONICAL_FORTUNE_BONUS_PRESETS[mappedName];
  }
  const strippedTrue = cleanName.replace(/^真[·・]/, '');
  if (cleanName.startsWith('真·') || cleanName.startsWith('真・')) {
    const base = CANONICAL_FORTUNE_BONUS_PRESETS[strippedTrue];
    if (base) {
      return {
        mult: Math.max(2, Number(((base.mult || 1.5) * 1.5).toFixed(1))),
        cultPct: Math.round((base.cultPct || 30) * 1.5),
        ignoreSuppression: true,
      };
    }
    return { mult: 2.5, cultPct: 45, ignoreSuppression: true };
  }
  const blob = `${mappedName} ${effText}`;
  if (/圣体|道体|仙体|神体|帝体|剑骨|重瞳|天命/.test(blob)) {
    return { mult: 1.8, cultPct: 35, crossDelta: 15 };
  }
  if (/系统|模拟器|加点|签到|聊天群|返还/.test(blob)) {
    return { mult: 2, cultPct: 40, crossDelta: 10 };
  }
  if (/双修|炉鼎|媚骨|合欢|采补/.test(blob)) {
    return { mult: 1.8, cultPct: 40, crossDelta: 10 };
  }
  if (/看破|读心|阴阳眼|洞察|透视|破妄|天机/.test(blob)) {
    return { mult: 1.4, cultPct: 15, crossDelta: 15 };
  }
  return null;
}

/**
 * Pure S0 helper: computes Heavenly Dao Effective DC dual tracks alongside non-combat cultivation,
 * multiplier, and HUD ocular visibility-gating flags (`ignoreSuppression` / `crossRealmDelta`).
 * Accepts optional 4th argument `fullStatData` to include `主角.功法`, `主角.灵根`, `主角.器物`, and `灵宠`.
 */
export function computeRealHeroBonuses(heroRealm, qiyunMap, sidecarData = null, fullStatData = null) {
  const synthStat =
    fullStatData && typeof fullStatData === 'object'
      ? fullStatData
      : { 主角: { 境界: heroRealm, 气运: qiyunMap || {} } };
  const hd = computeHeavenlyDaoEffectiveDc(synthStat, sidecarData);

  let maxMultiplier = 1;
  let cultivationPct = 0;
  let ignoreSuppression = false;
  let crossRealmDelta = 0;
  let activeCount = 0;

  const sidecarComp =
    sidecarData?.气运补全 && typeof sidecarData.气运补全 === 'object' ? sidecarData.气运补全 : {};

  const entries = qiyunMap && typeof qiyunMap === 'object' ? Object.entries(qiyunMap) : [];
  for (const [qName, qVal] of entries) {
    if (!qName || qName.startsWith('$') || isCompanion(qName)) continue;
    if (isQiyunItemSuppressed(qVal)) continue;
    activeCount += 1;

    const rawEff = String(safeVal(qVal?.效果) || '').trim();
    const sideEff = String(safeVal(sidecarComp[qName]) || '').trim();
    const eff = rawEff && sideEff && !rawEff.includes(sideEff) ? `${rawEff}；${sideEff}` : (rawEff || sideEff);
    const isTrue = /^真[·・]/.test(qName);
    const preset = lookupCanonicalFortunePreset(qName, eff);

    if (hasUnboundedIgnoreSuppression(eff, isTrue) || preset?.ignoreSuppression) {
      ignoreSuppression = true;
    }

    const enhanceMatch = eff.match(/(?:\[|【)淬炼\+(\d+)(?:\]|】)/);
    const enhanceLevel = enhanceMatch ? Math.max(0, Math.min(5, Number(enhanceMatch[1]) || 0)) : 0;
    const enhanceScale = enhanceLevel > 0 ? 1 + ([0, 30, 65, 100, 135, 175][enhanceLevel] || 30) / 100 : 1;

    let bestDeltaFromEff = 0;
    for (const dm of eff.matchAll(/(?:无视|越|跨)?\s*Δ?DC\s*[≤<=]+\s*(\d+)/gi)) {
      const val = Number(dm[1]) || 0;
      if (val > bestDeltaFromEff) bestDeltaFromEff = val;
    }
    const additiveDeltaHit = eff.match(/越阶洞察\s*Δ?DC\s*[+＋]\s*(\d+)/i);
    const additiveDelta = additiveDeltaHit ? Number(additiveDeltaHit[1]) || 0 : 0;
    const presetDelta = preset?.crossDelta ? preset.crossDelta + additiveDelta : additiveDelta;
    const effectiveFortuneDelta = Math.max(bestDeltaFromEff, presetDelta);
    if (effectiveFortuneDelta > 0) {
      crossRealmDelta = Math.max(crossRealmDelta, effectiveFortuneDelta);
    }

    let foundExplicitMult = false;
    const multMatches = eff.matchAll(
      /[×x]\s*(\d+(?:\.\d+)?)(\s*[%％])?(?:~[×x]?(\d+(?:\.\d+)?)(\s*[%％])?)?/gi
    );
    for (const m of multMatches) {
      const hasHi = Boolean(m[3]);
      const rawN = Number(hasHi ? m[3] : m[1]);
      const isPct = Boolean(hasHi ? m[4] : m[2]);
      const mv = isPct ? Number((rawN / 100).toFixed(2)) : rawN;
      if (Number.isFinite(mv) && mv > 1 && mv <= 10000) {
        foundExplicitMult = true;
        if (mv > maxMultiplier) maxMultiplier = mv;
      }
    }
    if (/万倍/.test(eff)) {
      foundExplicitMult = true;
      maxMultiplier = Math.max(maxMultiplier, 10000);
    } else if (/千倍/.test(eff)) {
      foundExplicitMult = true;
      maxMultiplier = Math.max(maxMultiplier, 1000);
    } else if (/百倍/.test(eff)) {
      foundExplicitMult = true;
      maxMultiplier = Math.max(maxMultiplier, 100);
    } else if (/十倍/.test(eff)) {
      foundExplicitMult = true;
      maxMultiplier = Math.max(maxMultiplier, 10);
    } else if (!foundExplicitMult && preset?.mult) {
      const scaledMult = Number((preset.mult * enhanceScale).toFixed(2));
      if (scaledMult > maxMultiplier) maxMultiplier = scaledMult;
    }

    const cultHit = eff.match(/(?:双修|修炼|参悟|反哺|效率|增速|修为)[^。；;，,%×]{0,10}?[+＋]\s*(\d+)(?:~(\d+))?%/);
    if (cultHit) {
      cultivationPct += Number(cultHit[2] || cultHit[1]) || 0;
    } else {
      const cultMult = eff.match(/(?:双修|修炼|修为)[^。；;，,%]{0,8}?[×x]\s*(\d+(?:\.\d+)?)(\s*[%％])?/i);
      if (cultMult) {
        const cn = cultMult[2] ? Number(cultMult[1]) / 100 : Number(cultMult[1]);
        if (Number.isFinite(cn) && cn > 1) cultivationPct += Math.round((cn - 1) * 100);
      } else if (preset?.cultPct) {
        cultivationPct += Math.round(preset.cultPct * enhanceScale);
      } else if (enhanceLevel > 0) {
        cultivationPct += Math.round(([0, 30, 65, 100, 135, 175][enhanceLevel] || 30) * 0.4);
      }
    }
  }

  return {
    baseDc: hd.baseDc,
    bonusDc: hd.normalBonusTotal,
    effectiveDc: hd.normalEffectiveDc,
    normalEffectiveDc: hd.normalEffectiveDc,
    activeFortuneDc: hd.activeFortuneDc,
    maxCapEffectiveDc: hd.maxCapEffectiveDc,
    fortuneSlotBonus: hd.fortuneSlotBonus,
    heavenlyDao: hd,
    maxMultiplier,
    cultivationPct,
    ignoreSuppression,
    crossRealmDelta,
    activeCount,
  };
}

/**
 * Pure S0 helper: formats a bounded 0~100 numeric percentage safely.
 * Returns `fallback` (without a stray `%` sign) whenever the input is missing, `—`, `未知`, or non-finite.
 */
export function formatBoundedPct(raw, fallback = '未知') {
  const num = parseRealBoundedPct(raw);
  if (num === null) return String(fallback ?? '未知');
  return `${Math.round(num)}%`;
}

/**
 * Checks whether a status string is a generic placeholder (`正常`, `无异常`, `无`, `未知`, etc.)
 * that should NOT eclipse richer appearance/personality/lore quotes on L1 character cards.
 */
export function isGenericStatusPlaceholder(raw) {
  const text = String(safeVal(raw) || '').trim();
  if (!text) return true;
  return /^(?:正常|无异常|無異常|无|無|未知|待命|平稳|平穩|无恙|無恙|良好|健康|空闲|空閒|如常|—|-)+$/.test(text);
}

/**
 * Strips leading redundant bracketed prefixes like `【渡劫极境·法则机制】` or `[机制]` from a clause,
 * returning a concise single label plus cleaned body text so UI never renders `[机制] 【法则机制】...`.
 */
export function normalizeFortuneClauseItem(rawClause, idx = 0) {
  const defaultLabel = idx === 0 ? '机制' : idx === 1 ? '法则' : '细则';
  const defaultCls = idx === 0 ? 'is-mech' : idx === 1 ? 'is-val' : 'is-rule';
  let text = String(rawClause || '').trim();
  let label = defaultLabel;

  // Extract up to 2 stacked leading bracket headers (`[机制] 【渡劫极境·法则机制】...`)
  for (let pass = 0; pass < 2; pass += 1) {
    const m = text.match(/^(?:【([^】]{1,20})】|\[([^\]]{1,16})\]|〖([^〗]{1,20})〗)\s*[:：\-—·|｜]?\s*/);
    if (!m) break;
    const rawTag = String(m[1] || m[2] || m[3] || '').trim();
    const rest = text.slice(m[0].length).trim();
    if (!rest) break;
    // Condense compound tags like `渡劫极境·法则机制` -> `法则机制` (keep concise 2~6 char label)
    const parts = rawTag.split(/[·•・/|｜\s]+/).map((p) => p.trim()).filter(Boolean);
    const picked = parts.length > 1 ? parts[parts.length - 1] : rawTag;
    if (picked && picked.length <= 8) {
      label = picked;
    } else if (picked) {
      label = picked.slice(0, 6);
    }
    text = rest;
  }

  return {
    label,
    cls: defaultCls,
    text: text || String(rawClause || '').trim(),
  };
}

/**
 * Pure S0 helper: splits real fortune effect description into clean clauses,
 * enriching brief chips via canonical preset lookup when the save lacks explicit numeric tags
 * and deduplicating stacked `[机制] 【法则机制】` prefixes.
 */
export function extractRealFortuneClauses(rawEffect, fortuneName = '', opts = {}) {
  if (fortuneName && isCompanion(fortuneName)) {
    return { clauses: [], clauseItems: [], explicitTags: [] };
  }
  const cleaned = String(safeVal(rawEffect) || '').trim();
  const explicitTags = [];
  const pushTag = (t) => {
    const clean = String(t || '').trim();
    if (clean && !explicitTags.includes(clean) && explicitTags.length < 4) {
      explicitTags.push(clean);
    }
  };

  if (fortuneName) {
    const modern = opts.isV571 ?? /^[伪淫]·/.test(fortuneName);
    const slotInfo = classifyFortuneHeavenlyDaoSlot(fortuneName, cleaned, '', { isV571: modern });
    if (slotInfo.slot === 'cross_realm_artifact') {
      pushTag('越阶外物');
    } else if (slotInfo.slot === 'same_realm_external_body') {
      pushTag(opts?.isV571 ? `辅助外物+${slotInfo.externalWeight || 1}` : '同阶外物+1');
    } else if (slotInfo.slot === 'negative_flaw') {
      pushTag('负面+0');
    } else if (slotInfo.slot === 'pseudo_fortune') {
      pushTag('伪气运+0');
    } else if (slotInfo.slot === 'causal_or_ero') {
      pushTag('因果律Δ<50');
    } else if (slotInfo.slot === 'active_fortune_25') {
      pushTag('破壁气运+25');
    } else if (slotInfo.slot === 'active_fortune_15') {
      pushTag(opts.isV571 === false ? '主动气运+15' : '主动气运');
    }
  }

  if (cleaned) {
    const tagPatterns = [
      /ΔDC\s*[≤>=<]+\s*\d+/gi,
      /[×x]\s*\d+(?:\.\d+)?\s*[%％倍]?/gi,
      /(?:十倍|百倍|千倍|万倍)/g,
      /[+＋−-]\s*\d+%/g,
    ];
    for (const re of tagPatterns) {
      for (const hit of cleaned.matchAll(re)) {
        pushTag(hit[0].replace(/\s+/g, ''));
      }
    }
  }

  if (explicitTags.length < 2 && fortuneName) {
    const preset = lookupCanonicalFortunePreset(fortuneName, cleaned);
    if (preset) {
      if (preset.mult && preset.mult > 1) pushTag(`×${preset.mult}`);
      if (preset.ignoreSuppression) pushTag('真·视界无视压制');
      else if (preset.crossDelta) pushTag(`视界越阶Δ${preset.crossDelta}`);
    }
  }

  if (!cleaned) {
    const fallbackText = '道韵内敛，随宿主本源运转生效';
    return {
      clauses: [fallbackText],
      clauseItems: [{ label: '机制', cls: 'is-mech', text: fallbackText }],
      explicitTags,
    };
  }
  const rawClauses = cleaned
    .split(/[；;\n。]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const finalRaw = rawClauses.length > 0 ? rawClauses : [cleaned];
  const clauseItems = finalRaw.map((cl, idx) => normalizeFortuneClauseItem(cl, idx));

  return {
    clauses: clauseItems.map((it) => it.text),
    clauseItems,
    explicitTags,
  };
}

/**
 * String-aware single-pass scanner that repairs structural Chinese smart quotes (`“` / `”`),
 * fullwidth colons (`：`), and `//` single-line comments ONLY outside valid JSON string literals.
 * Never corrupts valid JSON strings containing Chinese dialogue quotes (e.g. `"她低语道：“不可。”"`)
 * or URLs (`"https://..."`).
 * @param {string} src
 * @returns {string}
 */
function repairJsonStructureOutsideStrings(src) {
  let out = '';
  /** @type {'' | '"' | 'smart'} */
  let strDelim = '';
  let escaped = false;

  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];

    if (strDelim) {
      if (escaped) {
        out += ch;
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        out += ch;
        escaped = true;
        continue;
      }
      if (strDelim === '"') {
        // Inside a standard ASCII double-quoted string: preserve `“`, `”`, `：`, `//` verbatim!
        if (ch === '"') {
          strDelim = '';
        }
        out += ch;
        continue;
      }
      // Inside a malformed smart-quoted structural string (`“...”）
      if (ch === '”') {
        strDelim = '';
        out += '"';
        continue;
      }
      if (ch === '“') {
        // Handle AI accidentally using `“` as a closing delimiter before `:`, `,`, `}`, `]`
        let j = i + 1;
        while (j < src.length && /\s/.test(src[j])) j += 1;
        const nextCh = src[j] || '';
        if (!nextCh || nextCh === ':' || nextCh === '：' || nextCh === ',' || nextCh === '}' || nextCh === ']') {
          strDelim = '';
          out += '"';
          continue;
        }
      }
      if (ch === '"') {
        out += '\\"';
        continue;
      }
      out += ch;
      continue;
    }

    // Outside string literals
    if (ch === '"') {
      strDelim = '"';
      out += '"';
      continue;
    }
    if (ch === '“' || ch === '”') {
      strDelim = 'smart';
      out += '"';
      continue;
    }
    if (ch === '：') {
      out += ':';
      continue;
    }
    if (ch === '，') {
      out += ',';
      continue;
    }
    if (ch === '/' && src[i + 1] === '/') {
      // Strip single-line `//` comment outside strings
      let j = i + 2;
      while (j < src.length && src[j] !== '\n' && src[j] !== '\r') j += 1;
      i = j - 1;
      continue;
    }
    out += ch;
  }

  return out;
}

/**
 * Extracts a balanced JSON `{ ... }` sub-object starting at `openBraceIdx`,
 * strictly respecting ASCII double-quoted string literals and backslash escapes.
 * Returns `null` if the object is not closed before end of input.
 * @param {string} text
 * @param {number} openBraceIdx
 */
function extractBalancedJsonObjectAt(text, openBraceIdx) {
  if (!text || openBraceIdx < 0 || text[openBraceIdx] !== '{') return null;
  let inStr = false;
  let escaped = false;
  let depth = 0;

  for (let i = openBraceIdx; i < text.length; i += 1) {
    const ch = text[i];
    if (inStr) {
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        escaped = true;
        continue;
      }
      if (ch === '"') {
        inStr = false;
      }
      continue;
    }
    if (ch === '"') {
      inStr = true;
      continue;
    }
    if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        return { text: text.slice(openBraceIdx, i + 1), endIndex: i };
      }
    }
  }
  return null;
}

const COMPLETE_JSON_LITERAL_RE =
  /^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)$/;

/**
 * Finds the end index (inclusive) of a JSON string starting at `startIdx` (`"`), respecting `\` escapes.
 */
function findJsonStringEndIndex(str, startIdx) {
  if (!str || str[startIdx] !== '"') return -1;
  let esc = false;
  for (let i = startIdx + 1; i < str.length; i += 1) {
    const ch = str[i];
    if (esc) {
      esc = false;
      continue;
    }
    if (ch === '\\') {
      esc = true;
      continue;
    }
    if (ch === '"') return i;
  }
  return -1;
}

/**
 * Scans open `{` / `[` containers in `str` (outside double-quoted strings), tracking each open container's
 * `openIdx` and its latest top-level comma separator `lastSepIdx`.
 */
function scanOpenJsonContainers(str) {
  const containers = [];
  let inStr = false;
  let esc = false;
  for (let i = 0; i < str.length; i += 1) {
    const ch = str[i];
    if (inStr) {
      if (esc) {
        esc = false;
      } else if (ch === '\\') {
        esc = true;
      } else if (ch === '"') {
        inStr = false;
      }
      continue;
    }
    if (ch === '"') {
      inStr = true;
      continue;
    }
    if (ch === '{' || ch === '[') {
      containers.push({ type: ch, openIdx: i, lastSepIdx: i });
    } else if (ch === ',' && containers.length > 0) {
      containers[containers.length - 1].lastSepIdx = i;
    } else if (
      (ch === '}' && containers.length > 0 && containers[containers.length - 1].type === '{') ||
      (ch === ']' && containers.length > 0 && containers[containers.length - 1].type === '[')
    ) {
      containers.pop();
    }
  }
  return containers;
}

/**
 * Iteratively prunes incomplete trailing object/array entries left behind by `max_tokens` truncation
 * (e.g. `, "partialKey"` without colon, `, "key":` or `{"key":` without value, or partial literals like `tr` / `12.`),
 * so preceding completed entries (e.g. person #1 in a 2-person micro-batch) parse cleanly via `JSON.parse`.
 */
function pruneTruncatedJsonTrailingFragments(input) {
  let s = String(input || '').trimEnd();
  for (let pass = 0; pass < 32; pass += 1) {
    s = s.replace(/,\s*$/, '').trimEnd();
    const containers = scanOpenJsonContainers(s);
    if (containers.length === 0) break;
    const top = containers[containers.length - 1];
    const segStart = top.lastSepIdx;
    const isAfterComma = s[segStart] === ',';
    const cutIdx = isAfterComma ? segStart : segStart + 1;
    const tail = s.slice(segStart + 1).trim();

    if (!tail) {
      if (isAfterComma) {
        s = s.slice(0, segStart).trimEnd();
        continue;
      }
      break;
    }

    if (top.type === '{') {
      if (tail[0] !== '"') {
        s = s.slice(0, cutIdx).trimEnd();
        continue;
      }
      const keyEnd = findJsonStringEndIndex(tail, 0);
      if (keyEnd < 0) break;
      const afterKey = tail.slice(keyEnd + 1).trim();
      // Case 1: Dangling key with no colon (e.g. `, "partialKey"` or `{"partialKey"`)
      if (!afterKey) {
        s = s.slice(0, cutIdx).trimEnd();
        continue;
      }
      if (afterKey[0] !== ':') {
        s = s.slice(0, cutIdx).trimEnd();
        continue;
      }
      const afterColon = afterKey.slice(1).trim();
      // Case 2: Dangling colon with no value (e.g. `, "key":` or `{"key":`)
      if (!afterColon) {
        s = s.slice(0, cutIdx).trimEnd();
        continue;
      }
      // Case 3: Partial unquoted literal after colon (e.g. `, "ok": tr` or `, "n": 12.` or `, "n": -`)
      if (
        afterColon[0] !== '"' &&
        afterColon[0] !== '{' &&
        afterColon[0] !== '[' &&
        !COMPLETE_JSON_LITERAL_RE.test(afterColon)
      ) {
        s = s.slice(0, cutIdx).trimEnd();
        continue;
      }
      break;
    }

    // top.type === '['
    if (
      tail[0] !== '"' &&
      tail[0] !== '{' &&
      tail[0] !== '[' &&
      !COMPLETE_JSON_LITERAL_RE.test(tail)
    ) {
      s = s.slice(0, cutIdx).trimEnd();
      continue;
    }
    break;
  }
  return s.replace(/,\s*$/, '').trimEnd();
}

/**
 * Loose JSON repairer matching v0.28 + string-aware state machine + truncated tail pruner:
 * fixes structural Chinese quotes & fullwidth colons ONLY outside string literals,
 * strips `//` comments outside strings, fixes unquoted `35%`, trailing commas,
 * prunes truncated dangling keys/colons/partial literals, and auto-closes braces/brackets.
 * @param {string} raw
 * @returns {string}
 */
export function repairLooseJsonString(raw) {
  let s = String(raw || '')
    .replace(/^\uFEFF/, '')
    .replace(/^\s*```(?:json)?\s*/i, '')
    .replace(/\s*```\s*$/i, '')
    .trim();
  if (!s) return '';

  // Extract outermost JSON object `{...}` OR array `[...]` (whichever starts first) if surrounded by stray prose
  const firstBrace = s.indexOf('{');
  const firstBracket = s.indexOf('[');
  let firstJsonStart = -1;
  if (firstBrace >= 0 && firstBracket >= 0) {
    firstJsonStart = Math.min(firstBrace, firstBracket);
  } else if (firstBrace >= 0) {
    firstJsonStart = firstBrace;
  } else if (firstBracket >= 0) {
    firstJsonStart = firstBracket;
  }
  if (firstJsonStart > 0) s = s.slice(firstJsonStart);

  // State-machine pass: fix structural smart quotes, fullwidth colons, and `//` comments ONLY outside strings
  s = repairJsonStructureOutsideStrings(s);

  // Fix unquoted percentage numbers like `"唤醒": 35%` -> `"唤醒": 35`
  s = s.replace(/(:\s*)([+-]?\d+(?:\.\d+)?)\s*%/g, '$1$2');
  // Remove trailing commas before `}` or `]`
  s = s.replace(/,\s*([}\]])/g, '$1');

  // Step 1: Close any unclosed double-quoted string literal (stripping dangling trailing backslash)
  let inStr = false;
  let escaped = false;
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (inStr) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inStr = false;
      }
    } else if (ch === '"') {
      inStr = true;
    }
  }
  if (inStr) {
    if (escaped && s.endsWith('\\')) {
      s = s.slice(0, -1);
    }
    s += '"';
  }

  // Step 2: Iteratively prune truncated trailing dangling keys / colons / partial literals BEFORE closing brackets
  s = pruneTruncatedJsonTrailingFragments(s);

  // Step 3: Recompute open container stack cleanly and close remaining `{` / `[`
  const openContainers = scanOpenJsonContainers(s);
  while (openContainers.length > 0) {
    const open = openContainers.pop();
    s += open.type === '{' ? '}' : ']';
  }
  s = s.replace(/,\s*([}\]])/g, '$1');
  return s;
}

/**
 * Rescues malformed `<MysticEyeData>` inner text via repaired JSON or scoped balanced-object extraction.
 * Independently rescues:
 *  1. Character blocks strictly scoped inside `"在场": { ... }` (excluding reserved keys, kebab-case IDs,
 *     and registered L2 widget IDs so widget payloads NEVER leak into `"在场"`).
 *  2. Properly closed `"l2Widgets": { ... }` sub-objects (or individually closed `"<widgetId>": { ... }`
 *     entries inside a truncated `"l2Widgets"` block), even when `"在场"` is absent or truncated.
 * @param {string} innerText
 */
export function rescueMalformedMysticEyeBlock(innerText) {
  const repaired = repairLooseJsonString(innerText);
  if (repaired) {
    try {
      const parsed = JSON.parse(repaired);
      if (parsed && typeof parsed === 'object') {
        if (!Array.isArray(parsed) || parsed.length > 0) {
          return parsed;
        }
      }
    } catch (err) {
      void err; // Fall through to partial scoped sub-object rescue
    }
  }

  const raw = repairJsonStructureOutsideStrings(String(innerText || ''));
  // If raw payload is a malformed/truncated top-level JSON array `[...]`, rescue all balanced object elements
  const trimmedRaw = raw.replace(/^\s*```(?:json)?\s*/i, '').trim();
  if (trimmedRaw.startsWith('[')) {
    const rescuedItems = [];
    let scanIdx = 1;
    while (scanIdx < trimmedRaw.length) {
      const objStart = trimmedRaw.indexOf('{', scanIdx);
      if (objStart < 0) break;
      const balancedItem = extractBalancedJsonObjectAt(trimmedRaw, objStart);
      if (!balancedItem) break;
      scanIdx = balancedItem.endIndex + 1;
      try {
        const obj = JSON.parse(repairLooseJsonString(balancedItem.text));
        if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
          rescuedItems.push(obj);
        }
      } catch (err) {
        void err; // Skip unrecoverable truncated array element
      }
    }
    if (rescuedItems.length > 0) {
      return rescuedItems;
    }
  }
  const registeredWidgetIds = new Set(
    (typeof listL2Widgets === 'function' ? listL2Widgets({ side: 'all' }) : []).map((w) =>
      String(w?.id || '').trim()
    )
  );
  const kebabIdRe = /^[a-z0-9]+(?:-[a-z0-9]+)+$/;

  // 1. Rescue character entries strictly scoped inside `"在场": { ... }`
  const rescuedPresent = {};
  const presentAnchor = raw.match(/"在场"\s*:\s*\{/);
  if (presentAnchor && typeof presentAnchor.index === 'number') {
    const presentOpenIdx = presentAnchor.index + presentAnchor[0].length - 1;
    const balancedPresent = extractBalancedJsonObjectAt(raw, presentOpenIdx);
    let presentSlice = '';
    if (balancedPresent) {
      presentSlice = balancedPresent.text.slice(1, -1);
    } else {
      const afterPresent = raw.slice(presentAnchor.index + presentAnchor[0].length);
      const nextSection = afterPresent.match(/"(?:气运补全|ext_panels|l2Widgets|userSystems)"\s*:/);
      presentSlice =
        nextSection && typeof nextSection.index === 'number'
          ? afterPresent.slice(0, nextSection.index)
          : afterPresent;
    }

    const entryKeyRe = /"([^"\n]{1,20})"\s*:\s*\{/g;
    let cursor = 0;
    let m;
    while ((m = entryKeyRe.exec(presentSlice)) !== null) {
      if (m.index < cursor) continue;
      const name = m[1].trim();
      const braceIdx = m.index + m[0].length - 1;
      const balancedChar = extractBalancedJsonObjectAt(presentSlice, braceIdx);
      if (!balancedChar) continue;
      cursor = balancedChar.endIndex + 1;
      if (
        !name ||
        name === '在场' ||
        isReservedNonCharSidecarKey(name) ||
        kebabIdRe.test(name) ||
        registeredWidgetIds.has(name)
      ) {
        continue;
      }
      const body = repairLooseJsonString(balancedChar.text);
      try {
        const obj = JSON.parse(body);
        if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
          rescuedPresent[name] = obj;
        }
      } catch (err) {
        void err; // Skip unrecoverable single character sub-block
      }
    }
  }

  // 2. Independently rescue closed `"l2Widgets": { ... }` (or closed individual widget sub-objects)
  const rescuedWidgets = {};
  const l2Anchor = raw.match(/"l2Widgets"\s*:\s*\{/);
  if (l2Anchor && typeof l2Anchor.index === 'number') {
    const l2OpenIdx = l2Anchor.index + l2Anchor[0].length - 1;
    const balancedL2 = extractBalancedJsonObjectAt(raw, l2OpenIdx);
    let wholeParsed = false;
    if (balancedL2) {
      try {
        const obj = JSON.parse(repairLooseJsonString(balancedL2.text));
        if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
          for (const [wid, val] of Object.entries(obj)) {
            const cleanWid = String(wid || '').trim();
            if (!cleanWid || cleanWid.startsWith('$') || isReservedNonCharSidecarKey(cleanWid)) continue;
            if (val !== undefined) {
              rescuedWidgets[cleanWid] = val;
            }
          }
          wholeParsed = Object.keys(rescuedWidgets).length > 0;
        }
      } catch (err) {
        void err; // Fall back to per-widget balanced scan below
      }
    }

    if (!wholeParsed) {
      const afterL2 = raw.slice(l2Anchor.index + l2Anchor[0].length);
      const nextRootSection = afterL2.match(/"(?:在场|气运补全|ext_panels|userSystems)"\s*:/);
      const l2Slice =
        nextRootSection && typeof nextRootSection.index === 'number'
          ? afterL2.slice(0, nextRootSection.index)
          : afterL2;

      const widKeyRe = /"([^"\n]{1,64})"\s*:\s*\{/g;
      let cursor = 0;
      let wm;
      while ((wm = widKeyRe.exec(l2Slice)) !== null) {
        if (wm.index < cursor) continue;
        const wid = wm[1].trim();
        const braceIdx = wm.index + wm[0].length - 1;
        const balancedEntry = extractBalancedJsonObjectAt(l2Slice, braceIdx);
        if (!balancedEntry) continue;
        cursor = balancedEntry.endIndex + 1;
        if (!wid || wid.startsWith('$') || wid === '在场' || isReservedNonCharSidecarKey(wid)) {
          continue;
        }
        try {
          const obj = JSON.parse(repairLooseJsonString(balancedEntry.text));
          if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
            rescuedWidgets[wid] = obj;
          }
        } catch (err) {
          void err; // Skip unrecoverable single widget entry
        }
      }
    }
  }

  // 3. Rescue top-level registered L2 widget IDs directly at root (e.g. `{"daoqu-yudie":{...}}`)
  for (const wid of registeredWidgetIds) {
    if (!wid || rescuedWidgets[wid]) continue;
    const topWidRe = new RegExp(`"${escapeRegExpLiteral(wid)}"\\s*:\\s*\\{`);
    const hit = raw.match(topWidRe);
    if (!hit || typeof hit.index !== 'number') continue;
    const openIdx = hit.index + hit[0].length - 1;
    const balanced = extractBalancedJsonObjectAt(raw, openIdx);
    const candidate = balanced ? balanced.text : raw.slice(openIdx);
    try {
      const obj = JSON.parse(repairLooseJsonString(candidate));
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
        rescuedWidgets[wid] = obj;
      }
    } catch (err) {
      void err; // Skip unrecoverable root widget entry
    }
  }

  if (Object.keys(rescuedPresent).length > 0 || Object.keys(rescuedWidgets).length > 0) {
    const out = { 在场: rescuedPresent, 气运补全: {}, ext_panels: {} };
    if (Object.keys(rescuedWidgets).length > 0) {
      out.l2Widgets = rescuedWidgets;
    }
    return out;
  }
  return null;
}

export const DAOQU_YUDIE_WHITELIST_KEYS = [
  'parts',
  'highlights',
  'toys',
  'tierLevel',
  'tierTitle',
  'sensitivityScore',
  'arousalCurrent',
  'arousalMax',
  'erosionScore',
  'chastityMark',
  'bodyFigure',
  'equippedSummary',
  'cravings',
  'servicePrefs',
  'pregnancyCount',
  'pregnancyStatus',
  'experienceCounters',
  'trainingLogs',
  'unlockedPlays',
  'targetKey',
  'targetName',
  'side',
  'updatedAt',
];

const DAOQU_YUDIE_WHITELIST_SET = new Set(DAOQU_YUDIE_WHITELIST_KEYS);
const DAOQU_YUDIE_CORE_TRIGGER_KEYS = new Set([
  'trainingLogs',
  'unlockedPlays',
  'sensitivityScore',
  'experienceCounters',
  'tierLevel',
  'arousalCurrent',
  'erosionScore',
  'toys',
]);

const BUILTIN_WIDGET_ALIAS_TO_ID = new Map([
  ['daoqu-yudie', 'daoqu-yudie'],
  ['道躯玉牒', 'daoqu-yudie'],
  ['玄牝灵枢', 'daoqu-yudie'],
  ['玄牝灵枢鉴', 'daoqu-yudie'],
  ['玉牒', 'daoqu-yudie'],
  ['xiuzhen-chat-group', 'xiuzhen-chat-group'],
  ['诸天聊天群', 'xiuzhen-chat-group'],
  ['真·诸天聊天群', 'xiuzhen-chat-group'],
  ['修真聊天群', 'xiuzhen-chat-group'],
  ['玉简群聊', 'xiuzhen-chat-group'],
]);

const UNSAFE_PATH_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isPlainObject(val) {
  return Boolean(val && typeof val === 'object' && !Array.isArray(val));
}

function isDaoquReportObject(val) {
  if (!isPlainObject(val)) return false;
  if (val.parts && typeof val.parts === 'object') {
    return true;
  }
  for (const k of Object.keys(val)) {
    if (DAOQU_YUDIE_CORE_TRIGGER_KEYS.has(k)) return true;
  }
  return false;
}

function pickDaoquWhitelistFields(val) {
  if (!isPlainObject(val)) return {};
  const out = {};
  for (const [k, v] of Object.entries(val)) {
    if (DAOQU_YUDIE_WHITELIST_SET.has(k) && v !== undefined) {
      out[k] = v;
    }
  }
  return out;
}

let cachedAliasMapVer = null;
let cachedAliasMap = null;
let cachedBareRegexVer = null;
let cachedBareRegexKey = '';
let cachedBareRegexes = null;
let cachedVocabVer = null;
let cachedVocab = null;

function readL2RegistryVersionSafe() {
  return typeof l2RegMod.getL2RegistryVersion === 'function' ? l2RegMod.getL2RegistryVersion() : null;
}

function buildWidgetAliasLookupMap() {
  const regVer = readL2RegistryVersionSafe();
  if (regVer !== null && cachedAliasMapVer === regVer && cachedAliasMap) {
    return cachedAliasMap;
  }
  const map = new Map(BUILTIN_WIDGET_ALIAS_TO_ID);
  try {
    const list = typeof listL2Widgets === 'function' ? listL2Widgets({ side: 'all' }) : [];
    for (const w of Array.isArray(list) ? list : []) {
      const id = String(w?.id || '').trim();
      if (!id) continue;
      map.set(id, id);
      map.set(id.toLowerCase(), id);
      const title = String(w?.title || '').trim();
      if (title) map.set(title, id);
    }
  } catch (err) {
    console.warn('[s012Protocol] buildWidgetAliasLookupMap warning:', err);
  }
  if (regVer !== null) {
    cachedAliasMapVer = regVer;
    cachedAliasMap = map;
  }
  return map;
}

/**
 * Resolves a raw widget ID or Chinese title/alias to its canonical registered L2 widget ID.
 * @param {string} rawKey
 * @param {Map<string, string> | null} [aliasMap]
 * @returns {string}
 */
export function resolveCanonicalL2WidgetId(rawKey, aliasMap = null) {
  const clean = String(rawKey || '').trim();
  if (!clean) return '';
  const map = aliasMap || buildWidgetAliasLookupMap();
  if (map.has(clean)) return map.get(clean);
  const lower = clean.toLowerCase();
  if (map.has(lower)) return map.get(lower);
  if (/^(?:道躯玉牒|玄牝灵枢鉴?|玉牒)$/.test(clean)) return 'daoqu-yudie';
  if (/^(?:真·)?(?:诸天聊天群|修真聊天群|玉简群聊)$/.test(clean)) return 'xiuzhen-chat-group';
  return '';
}

function deepMergeSidecarObjects(base, incoming) {
  if (!isPlainObject(incoming)) return incoming;
  if (!isPlainObject(base)) return { ...incoming };
  const out = { ...base };
  for (const [k, v] of Object.entries(incoming)) {
    if (UNSAFE_PATH_KEYS.has(k)) continue;
    if (isPlainObject(v) && isPlainObject(out[k])) {
      out[k] = deepMergeSidecarObjects(out[k], v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

function setNestedPathMerge(rootObj, segments, value) {
  if (!isPlainObject(rootObj)) return;
  const cleanSegs = (Array.isArray(segments) ? segments : [])
    .map((s) => String(s ?? '').trim())
    .filter((s) => s.length > 0 && !UNSAFE_PATH_KEYS.has(s));

  if (cleanSegs.length === 0) {
    if (isPlainObject(value)) {
      const merged = deepMergeSidecarObjects(rootObj, value);
      Object.assign(rootObj, merged);
    }
    return;
  }

  let cur = rootObj;
  for (let i = 0; i < cleanSegs.length - 1; i += 1) {
    const seg = cleanSegs[i];
    const nextSeg = cleanSegs[i + 1];
    if (nextSeg === '-') {
      if (!Array.isArray(cur[seg])) {
        cur[seg] = [];
      }
      cur[seg].push(value);
      return;
    }
    if (!isPlainObject(cur[seg])) {
      cur[seg] = {};
    }
    cur = cur[seg];
  }

  const last = cleanSegs[cleanSegs.length - 1];
  if (last === '-') return;
  if (isPlainObject(cur[last]) && isPlainObject(value)) {
    cur[last] = deepMergeSidecarObjects(cur[last], value);
  } else {
    cur[last] = value;
  }
}

function createEmptySidecarAccumulator() {
  return {
    在场: {},
    气运补全: {},
    ext_panels: {},
    l2Widgets: {},
    userSystems: {},
  };
}

function hasAnySidecarContent(obj) {
  if (!isPlainObject(obj)) return false;
  return (
    Object.keys(obj.在场 || {}).length > 0 ||
    Object.keys(obj.气运补全 || {}).length > 0 ||
    Object.keys(obj.ext_panels || {}).length > 0 ||
    Object.keys(obj.l2Widgets || {}).length > 0 ||
    Object.keys(obj.userSystems || {}).length > 0
  );
}

function mergeSidecarPayloads(base, incoming) {
  if (!isPlainObject(base)) return incoming || null;
  if (!isPlainObject(incoming)) return base;
  return {
    在场: deepMergeSidecarObjects(base.在场 || {}, incoming.在场 || {}),
    气运补全: deepMergeSidecarObjects(base.气运补全 || {}, incoming.气运补全 || {}),
    ext_panels: deepMergeSidecarObjects(base.ext_panels || {}, incoming.ext_panels || {}),
    l2Widgets: deepMergeSidecarObjects(base.l2Widgets || {}, incoming.l2Widgets || {}),
    userSystems: deepMergeSidecarObjects(base.userSystems || {}, incoming.userSystems || {}),
  };
}

function decodeJsonPointerPath(rawPath) {
  const str = String(rawPath || '').trim();
  if (!str) return [];
  const rawSegs = str.startsWith('/')
    ? str.slice(1).split('/')
    : str
        .replace(/\[['"]?([^\]]+)['"]?\]/g, '.$1')
        .split(/[./]+/);
  const decoded = rawSegs
    .map((s) => s.replace(/~1/g, '/').replace(/~0/g, '~').trim())
    .filter(Boolean);
  if (decoded[0] === 'stat_data' || decoded[0] === '$stat_data') {
    decoded.shift();
  }
  return decoded;
}

function resolveHeroDaoquTargetKey(value, batchHeroName = '', contextHeroName = '') {
  if (isPlainObject(value)) {
    const explicitKey = String(value.targetKey || '').trim();
    if (explicitKey) return explicitKey;
  }
  const fromVal = isPlainObject(value)
    ? String(value.targetName || value.姓名 || '').trim()
    : '';
  const candidate = [fromVal, String(batchHeroName || '').trim(), String(contextHeroName || '').trim()].find(
    (name) => name && name !== '未知' && name !== '无'
  );
  if (!candidate) return '主角';
  return candidate.startsWith('user::') ? candidate : `user::${candidate}`;
}

function applyOutOfBoundsPathEntry(acc, segments, value, ctx = {}) {
  if (!Array.isArray(segments) || segments.length === 0) return false;
  const aliasMap = ctx.aliasMap || buildWidgetAliasLookupMap();
  const root = segments[0];

  // 1. Explicit `/l2Widgets/<widOrAlias>[/...]`
  if (root === 'l2Widgets') {
    if (segments.length === 1 && isPlainObject(value)) {
      for (const [rawWid, wVal] of Object.entries(value)) {
        const cid = resolveCanonicalL2WidgetId(rawWid, aliasMap) || String(rawWid || '').trim();
        if (!cid || UNSAFE_PATH_KEYS.has(cid)) continue;
        setNestedPathMerge(acc.l2Widgets, [cid], wVal);
      }
      return true;
    }
    if (segments.length >= 2) {
      const cid = resolveCanonicalL2WidgetId(segments[1], aliasMap) || segments[1];
      const rest = segments.slice(2);
      if (rest.length >= 1 && resolveCanonicalL2WidgetId(rest[0], aliasMap) === cid) {
        rest.shift();
      }
      let nextVal = value;
      if (rest.length === 0 && isPlainObject(nextVal) && isPlainObject(nextVal[cid])) {
        nextVal = nextVal[cid];
      }
      setNestedPathMerge(acc.l2Widgets, [cid, ...rest], nextVal);
      return true;
    }
    return false;
  }

  // 2. Explicit `/userSystems/...` & `/ext_panels/...`
  if (root === 'userSystems' && segments.length >= 2) {
    setNestedPathMerge(acc.userSystems, segments.slice(1), value);
    return true;
  }
  if (root === 'ext_panels' && segments.length >= 2) {
    setNestedPathMerge(acc.ext_panels, segments.slice(1), value);
    return true;
  }

  // 3. Explicit `/在场/<charName>[/...]`
  if (root === '在场') {
    if (segments.length === 1 && isPlainObject(value)) {
      ctx.onRoster?.();
      for (const [k, v] of Object.entries(value)) {
        const wid = resolveCanonicalL2WidgetId(k, aliasMap);
        if (wid && isPlainObject(v)) {
          setNestedPathMerge(acc.l2Widgets, [wid], v);
        } else if (!isReservedNonCharSidecarKey(k)) {
          setNestedPathMerge(acc.在场, [k], v);
        }
      }
      return true;
    }
    if (segments.length >= 2) {
      const wid = resolveCanonicalL2WidgetId(segments[1], aliasMap);
      if (wid) {
        setNestedPathMerge(acc.l2Widgets, [wid, ...segments.slice(2)], value);
        return true;
      }
      if (!isReservedNonCharSidecarKey(segments[1])) {
        ctx.onRoster?.();
        setNestedPathMerge(acc.在场, segments.slice(1), value);
        return true;
      }
    }
    return false;
  }

  // 4. Direct top-level widget ID or Chinese alias (e.g. `/daoqu-yudie/夏婠婠`, `/道躯玉牒/夏婠婠`, `/诸天聊天群/...`)
  const topWid = resolveCanonicalL2WidgetId(root, aliasMap);
  if (topWid) {
    const rest = segments.slice(1);
    if (rest.length >= 1 && resolveCanonicalL2WidgetId(rest[0], aliasMap) === topWid) {
      rest.shift();
    }
    let nextVal = value;
    if (rest.length === 0 && isPlainObject(nextVal) && isPlainObject(nextVal[topWid])) {
      nextVal = nextVal[topWid];
    }
    setNestedPathMerge(acc.l2Widgets, [topWid, ...rest], nextVal);
    return true;
  }

  // 5. Character buckets: `/道侣/<名>/...`, `/人物/<名>/...`, `/灵宠/<名>/...`
  if ((root === '道侣' || root === '人物' || root === '灵宠') && segments.length >= 2) {
    const charName = segments[1];
    if (!charName || UNSAFE_PATH_KEYS.has(charName)) return false;

    // 5a. `/道侣/夏婠婠/道躯玉牒[/...]` or `/人物/玉皇/daoqu-yudie[/...]` (consume widget segment -> ZERO `.道躯玉牒` nesting!)
    if (segments.length >= 3) {
      const subWid = resolveCanonicalL2WidgetId(segments[2], aliasMap);
      if (subWid) {
        const rest = segments.slice(3);
        let nextVal = value;
        if (rest.length === 0 && isPlainObject(nextVal) && isPlainObject(nextVal[subWid])) {
          nextVal = nextVal[subWid];
        }
        setNestedPathMerge(acc.l2Widgets, [subWid, charName, ...rest], nextVal);
        return true;
      }
      // 5b. `/道侣/夏婠婠/<daoquWhitelistKey>[/...]` (e.g. `/道侣/夏婠婠/parts`, `/道侣/夏婠婠/unlockedPlays/-`)
      if (DAOQU_YUDIE_WHITELIST_SET.has(segments[2])) {
        setNestedPathMerge(acc.l2Widgets, ['daoqu-yudie', charName, ...segments.slice(2)], value);
        return true;
      }
      return false;
    }

    // 5c. `/道侣/夏婠婠` mixed character object containing out-of-bounds dao-body report fields -> strip ONLY 23-key whitelist!
    if (segments.length === 2 && isDaoquReportObject(value)) {
      const stripped = pickDaoquWhitelistFields(value);
      if (Object.keys(stripped).length > 0) {
        setNestedPathMerge(acc.l2Widgets, ['daoqu-yudie', charName], stripped);
        return true;
      }
    }
    return false;
  }

  // 6. Protagonist bucket: `/主角/<道躯玉牒|daoqu-yudie>[/...]`, `/主角/<whitelistKey>[/...]`, or `/主角` mixed object
  if (root === '主角') {
    const heroKey = resolveHeroDaoquTargetKey(value, ctx.batchHeroName, ctx.heroName);
    if (segments.length >= 2) {
      const subWid = resolveCanonicalL2WidgetId(segments[1], aliasMap);
      if (subWid) {
        if (subWid === 'daoqu-yudie') {
          setNestedPathMerge(acc.l2Widgets, ['daoqu-yudie', heroKey, ...segments.slice(2)], value);
        } else {
          setNestedPathMerge(acc.l2Widgets, [subWid, ...segments.slice(2)], value);
        }
        return true;
      }
      if (DAOQU_YUDIE_WHITELIST_SET.has(segments[1])) {
        setNestedPathMerge(acc.l2Widgets, ['daoqu-yudie', heroKey, ...segments.slice(1)], value);
        return true;
      }
      return false;
    }
    if (segments.length === 1 && isDaoquReportObject(value)) {
      const stripped = pickDaoquWhitelistFields(value);
      if (Object.keys(stripped).length > 0) {
        setNestedPathMerge(acc.l2Widgets, ['daoqu-yudie', heroKey], stripped);
        return true;
      }
    }
    return false;
  }

  // 7. Direct `char::<name>` / `user::<name>` path with dao-body payload
  if ((root.startsWith('char::') || root.startsWith('user::')) && (segments.length >= 2 || isDaoquReportObject(value))) {
    const wid = ctx.targetWidgetId || 'daoqu-yudie';
    setNestedPathMerge(acc.l2Widgets, [wid, ...segments], value);
    return true;
  }

  return false;
}

function foldJsonPatchArray(arr, acc, ctx = {}) {
  if (!Array.isArray(arr) || arr.length === 0) return false;
  let batchHeroName = String(ctx.batchHeroName || '').trim();
  if (!batchHeroName) {
    for (const item of arr) {
      if (!isPlainObject(item) || typeof item.path !== 'string') continue;
      const segs = decodeJsonPointerPath(item.path);
      if (segs.length === 2 && segs[0] === '主角' && segs[1] === '姓名' && typeof item.value === 'string') {
        const n = item.value.trim();
        if (n && n !== '未知') {
          batchHeroName = n;
          break;
        }
      }
      if (segs.length === 1 && segs[0] === '主角' && isPlainObject(item.value) && typeof item.value.姓名 === 'string') {
        const n = item.value.姓名.trim();
        if (n && n !== '未知') {
          batchHeroName = n;
          break;
        }
      }
    }
  }

  let matchedAny = false;
  const runCtx = { ...ctx, batchHeroName };
  for (const item of arr) {
    if (!isPlainObject(item)) continue;
    const op = String(item.op || '').trim().toLowerCase();
    if (op !== 'add' && op !== 'replace') continue;
    if (typeof item.path !== 'string' || !item.path.trim()) continue;
    if (!Object.prototype.hasOwnProperty.call(item, 'value')) continue;
    const segs = decodeJsonPointerPath(item.path);
    if (applyOutOfBoundsPathEntry(acc, segs, item.value, runCtx)) {
      matchedAny = true;
    }
  }
  return matchedAny;
}

function extractBalancedJsonValueAt(text, startIdx) {
  let i = startIdx;
  while (i < text.length && /\s/.test(text[i])) i += 1;
  if (i >= text.length) return null;
  const ch = text[i];

  if (ch === '{' || ch === '[') {
    const endIdx = findBalancedJsonEnd(text, i);
    const slice = endIdx > i ? text.slice(i, endIdx) : text.slice(i);
    try {
      return { value: JSON.parse(slice), endIndex: endIdx > i ? endIdx : text.length };
    } catch {
      try {
        const repaired = repairLooseJsonString(slice);
        if (repaired) {
          return { value: JSON.parse(repaired), endIndex: endIdx > i ? endIdx : text.length };
        }
      } catch {
        return null;
      }
    }
    return null;
  }

  if (ch === '"' || ch === "'") {
    const quote = ch;
    let esc = false;
    for (let j = i + 1; j < text.length; j += 1) {
      const c = text[j];
      if (esc) {
        esc = false;
        continue;
      }
      if (c === '\\') {
        esc = true;
        continue;
      }
      if (c === quote) {
        const rawLit = text.slice(i + 1, j);
        return { value: rawLit, endIndex: j + 1 };
      }
    }
    return null;
  }

  // Primitive literal (number / boolean / null)
  const primMatch = text.slice(i).match(/^(true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/);
  if (primMatch) {
    try {
      return { value: JSON.parse(primMatch[1]), endIndex: i + primMatch[1].length };
    } catch {
      return null;
    }
  }
  return null;
}

function tryParseJsonArrayCandidatesFromBlock(blockText, acc, ctx) {
  const cleaned = String(blockText || '')
    .replace(/```(?:json|js|javascript)?\s*/gi, '')
    .replace(/```/g, '');
  let cursor = 0;
  let matched = false;
  while (cursor < cleaned.length) {
    const openIdx = cleaned.indexOf('[', cursor);
    if (openIdx < 0) break;
    const endIdx = findBalancedJsonEnd(cleaned, openIdx);
    const candidate = endIdx > openIdx ? cleaned.slice(openIdx, endIdx) : cleaned.slice(openIdx);
    cursor = endIdx > openIdx ? endIdx : cleaned.length;
    let parsedArr = null;
    try {
      parsedArr = JSON.parse(candidate);
    } catch {
      try {
        const repaired = repairLooseJsonString(candidate);
        if (repaired && repaired.startsWith('[')) {
          parsedArr = JSON.parse(repaired);
        }
      } catch {
        parsedArr = rescueMalformedMysticEyeBlock(candidate);
      }
    }
    if (Array.isArray(parsedArr) && parsedArr.length > 0) {
      if (foldJsonPatchArray(parsedArr, acc, ctx)) {
        matched = true;
      } else {
        const normalizedArr = normalizeParsedSidecarPayload(parsedArr, ctx);
        if (normalizedArr && hasAnySidecarContent(normalizedArr)) {
          const merged = mergeSidecarPayloads(acc, normalizedArr);
          Object.assign(acc, merged);
          matched = true;
        }
      }
    }
  }
  return matched;
}

function salvageLodashScriptCallsFromBlock(blockText, acc, ctx) {
  const src = String(blockText || '');
  const callRe = /_\.(?:set|assign)\(\s*(['"])([^'"]+)\1\s*,/g;
  let matched = false;
  let hit;
  while ((hit = callRe.exec(src)) !== null) {
    const rawPath = hit[2].trim();
    if (!rawPath) continue;
    const argStart = hit.index + hit[0].length;
    const extracted = extractBalancedJsonValueAt(src, argStart);
    if (!extracted) continue;
    const segs = decodeJsonPointerPath(rawPath);
    if (applyOutOfBoundsPathEntry(acc, segs, extracted.value, ctx)) {
      matched = true;
    }
  }
  return matched;
}

/**
 * Read-only salvage scanner for out-of-bounds sidecar / L2 widget data accidentally written into
 * `<UpdateVariable>...</UpdateVariable>` (including nested `<json_patch>`, raw JSON Patch `[...]`,
 * and `_.set` / `_.assign` script calls) OR standalone `<json_patch>...</json_patch>` blocks.
 * NEVER mutates original text or interferes with original-card MVU execution.
 * @param {string} rawText
 * @param {{ heroName?: string, targetWidgetId?: string }} [opts]
 * @returns {{ 在场: Record<string, any>, 气运补全: Record<string, any>, ext_panels: Record<string, any>, l2Widgets: Record<string, any>, userSystems: Record<string, any> } | null}
 */
export function salvageSidecarFromUpdateVarAndJsonPatch(rawText, opts = {}) {
  const src = String(rawText || '').replace(/<think\b[^>]*>[\s\S]*?<\/think>/gi, '');
  if (!src) return null;

  const blocks = [];
  // 1. Collect all `<UpdateVariable>` blocks (closed + optional unclosed streaming tail)
  const closedUvRe = /<UpdateVariable\b[^>]*>([\s\S]*?)<\/UpdateVariable>/gi;
  let lastClosedEnd = 0;
  let m;
  while ((m = closedUvRe.exec(src)) !== null) {
    blocks.push(m[1]);
    lastClosedEnd = m.index + m[0].length;
  }
  const tailAfterUv = src.slice(lastClosedEnd);
  const unclosedUvMatch = tailAfterUv.match(/<UpdateVariable\b[^>]*>([\s\S]*)$/i);
  if (unclosedUvMatch && unclosedUvMatch[1]) {
    blocks.push(unclosedUvMatch[1]);
  }

  // 2. Collect standalone `<json_patch>` blocks outside `<UpdateVariable>`
  const outsideUv = src
    .replace(/<UpdateVariable\b[^>]*>[\s\S]*?<\/UpdateVariable>/gi, '')
    .replace(/<UpdateVariable\b[^>]*>[\s\S]*$/i, '');
  const closedJpRe = /<json_patch\b[^>]*>([\s\S]*?)<\/json_patch>/gi;
  let lastJpEnd = 0;
  let jm;
  while ((jm = closedJpRe.exec(outsideUv)) !== null) {
    blocks.push(jm[1]);
    lastJpEnd = jm.index + jm[0].length;
  }
  const tailAfterJp = outsideUv.slice(lastJpEnd);
  const unclosedJpMatch = tailAfterJp.match(/<json_patch\b[^>]*>([\s\S]*)$/i);
  if (unclosedJpMatch && unclosedJpMatch[1]) {
    blocks.push(unclosedJpMatch[1]);
  }

  if (blocks.length === 0) return null;

  const acc = createEmptySidecarAccumulator();
  const aliasMap = opts?.aliasMap || buildWidgetAliasLookupMap();
  const ctx = {
    aliasMap,
    onRoster: opts.onRoster,
    heroName: String(opts?.heroName || '').trim(),
    targetWidgetId: String(opts?.targetWidgetId || '').trim(),
  };

  for (const block of blocks) {
    // Also inspect inner `<json_patch>` blocks cleanly first (if present inside `<UpdateVariable>`)
    const innerJpMatches = Array.from(block.matchAll(/<json_patch\b[^>]*>([\s\S]*?)(?:<\/json_patch>|$)/gi));
    if (innerJpMatches.length > 0) {
      for (const hit of innerJpMatches) {
        tryParseJsonArrayCandidatesFromBlock(hit[1], acc, ctx);
      }
      const outsideInnerJp = block.replace(/<json_patch\b[^>]*>[\s\S]*?(?:<\/json_patch>|$)/gi, '');
      tryParseJsonArrayCandidatesFromBlock(outsideInnerJp, acc, ctx);
      salvageLodashScriptCallsFromBlock(outsideInnerJp, acc, ctx);
    } else {
      tryParseJsonArrayCandidatesFromBlock(block, acc, ctx);
      salvageLodashScriptCallsFromBlock(block, acc, ctx);
    }
  }

  return hasAnySidecarContent(acc) ? acc : null;
}

/**
 * Fallback extractor when legacy replies embedded character notes inside `<UpdateVariable>` comments.
 * @param {string} rawText
 */
export function extractLegacyInsightFromUpdateVar(rawText) {
  const src = String(rawText || '');
  const m = src.match(/<UpdateVariable[^>]*>([\s\S]*?)<\/UpdateVariable>/i);
  if (!m) return null;
  const present = {};
  const setRe = /_\.set\(\s*['"](?:道侣|人物|灵宠)\.([^.'"]+)\.心声['"]\s*,\s*['"]([^'"]+)['"]\s*\)/g;
  for (const hit of m[1].matchAll(setRe)) {
    const cName = hit[1].trim();
    const voice = hit[2].trim();
    if (cName && voice) {
      present[cName] = { 状态简评: voice };
    }
  }
  return Object.keys(present).length > 0
    ? { 在场: present, 气运补全: {}, ext_panels: {}, l2Widgets: {}, userSystems: {} }
    : null;
}

export const NON_CHAR_SIDECAR_META_KEYS = new Set([
  'userSystems',
  'l2Widgets',
  'ext_panels',
  '气运补全',
  '$meta',
]);

function isReservedNonCharSidecarKey(key) {
  const clean = String(key || '').trim();
  if (!clean || clean.startsWith('$')) return true;
  return NON_CHAR_SIDECAR_META_KEYS.has(clean);
}

function escapeRegExpLiteral(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function getRegisteredL2WidgetIds() {
  try {
    const list = typeof listL2Widgets === 'function' ? listL2Widgets({ side: 'all' }) : [];
    return Array.from(
      new Set(
        (Array.isArray(list) ? list : [])
          .map((w) => String(w?.id || '').trim())
          .filter(Boolean)
      )
    );
  } catch {
    return [];
  }
}

function getBareSidecarRegexes(widgetIds = null) {
  const useDefault = widgetIds === null || widgetIds === undefined;
  const regVer = useDefault ? readL2RegistryVersionSafe() : null;
  if (useDefault && regVer !== null && cachedBareRegexVer === regVer && cachedBareRegexes) {
    cachedBareRegexes.globalRe.lastIndex = 0;
    return cachedBareRegexes;
  }
  const ids = useDefault ? getRegisteredL2WidgetIds() : widgetIds;
  const idsKey = Array.isArray(ids) ? ids.join('\u001f') : '';
  if (cachedBareRegexKey === idsKey && cachedBareRegexes) {
    cachedBareRegexes.globalRe.lastIndex = 0;
    return cachedBareRegexes;
  }
  const baseKeys = [
    '在场',
    '气运补全',
    'ext_panels',
    'l2Widgets',
    'userSystems',
    'daoqu-yudie',
    '道躯玉牒',
    '玄牝灵枢',
    '玄牝灵枢鉴',
    'xiuzhen-chat-group',
    '诸天聊天群',
  ];
  const alt = Array.from(new Set([...baseKeys, ...(Array.isArray(ids) ? ids : [])]))
    .map(escapeRegExpLiteral)
    .join('|');
  const compiled = {
    startRe: new RegExp(`^\\{\\s*"(?:${alt})"\\s*:`),
    inlineRe: new RegExp(`\\{\\s*"(?:${alt})"\\s*:`),
    globalRe: new RegExp(`\\{\\s*"(?:${alt})"\\s*:`, 'g'),
    htmlTailRe: new RegExp(
      `(?:<br\\s*\\/?>|\\r?\\n|\\s)*(?:<code\\b[^>]*>\\s*)?(\\{\\s*(?:&quot;|")?(?:${alt})(?:&quot;|")?\\s*:[\\s\\S]*)$`,
      'i'
    ),
  };
  cachedBareRegexKey = idsKey;
  cachedBareRegexes = compiled;
  if (useDefault && regVer !== null) {
    cachedBareRegexVer = regVer;
  }
  return compiled;
}

/**
 * Normalizes a parsed sidecar object or top-level JSON array into the unified sidecar envelope.
 * @param {any} parsed
 * @param {{ aliasMap?: Map<string, string> | null, heroName?: string, targetWidgetId?: string }} [opts]
 */
export function normalizeParsedSidecarPayload(parsed, opts = {}) {
  if (!parsed || typeof parsed !== 'object') return null;
  const aliasMap = opts?.aliasMap || buildWidgetAliasLookupMap();

  // Support top-level & inner JSON arrays:
  //  - JSON Patch array `[{ "op": "replace", "path": "...", "value": ... }]`
  //  - Object array `[{ "daoqu-yudie": {...} }]` / `[{ "道躯玉牒": {...} }]` / `[{ "在场": {...} }]`
  //  - Prefixed target array `[{ "char::名": {...} }]` or bare dao-body report elements
  if (Array.isArray(parsed)) {
    if (parsed.length === 0) return null;
    const acc = createEmptySidecarAccumulator();
    const foldCtx = {
      aliasMap,
      onRoster: opts.onRoster,
      heroName: String(opts?.heroName || '').trim(),
      targetWidgetId: String(opts?.targetWidgetId || '').trim(),
    };
    foldJsonPatchArray(parsed, acc, foldCtx);

    for (const el of parsed) {
      if (!isPlainObject(el)) continue;
      if (typeof el.op === 'string' && typeof el.path === 'string') continue;

      const keys = Object.keys(el);
      if (keys.length === 0) continue;

      const hasStandardOrWidgetRoot = keys.some(
        (k) =>
          k === '在场' ||
          k === '气运补全' ||
          k === 'ext_panels' ||
          k === 'l2Widgets' ||
          k === 'userSystems' ||
          Boolean(resolveCanonicalL2WidgetId(k, aliasMap))
      );
      if (hasStandardOrWidgetRoot) {
        const sub = normalizeParsedSidecarPayload(el, foldCtx);
        if (sub) {
          const merged = mergeSidecarPayloads(acc, sub);
          Object.assign(acc, merged);
        }
        continue;
      }

      const allPrefixedTargets = keys.every(
        (k) => (k.startsWith('char::') || k.startsWith('user::')) && isPlainObject(el[k])
      );
      if (allPrefixedTargets) {
        const wid = foldCtx.targetWidgetId || 'daoqu-yudie';
        for (const [tk, tv] of Object.entries(el)) {
          setNestedPathMerge(acc.l2Widgets, [wid, tk], tv);
        }
        continue;
      }

      if (isDaoquReportObject(el)) {
        const wid = foldCtx.targetWidgetId || 'daoqu-yudie';
        const targetKey =
          String(el.targetKey || el.targetName || el.姓名 || '').trim() ||
          (el.side === 'user' ? resolveHeroDaoquTargetKey(el, '', foldCtx.heroName) : '');
        if (targetKey) {
          setNestedPathMerge(acc.l2Widgets, [wid, targetKey], el);
        } else if (foldCtx.targetWidgetId) {
          setNestedPathMerge(acc.l2Widgets, [wid], el);
        }
      }
    }

    return hasAnySidecarContent(acc) ? acc : null;
  }

  // Normalization fills in an empty roster. Keep omission distinct from an
  // explicit empty list in the private per-floor parser result.
  const rawPresent = isPlainObject(parsed.在场) ? parsed.在场 : {};
  const cleanPresent = {};
  const hoistedL2Widgets = {};
  if (isPlainObject(parsed.l2Widgets)) {
    for (const [rawWid, wVal] of Object.entries(parsed.l2Widgets)) {
      const cid = resolveCanonicalL2WidgetId(rawWid, aliasMap) || String(rawWid || '').trim();
      if (!cid || UNSAFE_PATH_KEYS.has(cid)) continue;
      let nextVal = wVal;
      if (isPlainObject(nextVal) && isPlainObject(nextVal[cid])) {
        nextVal = nextVal[cid];
      }
      hoistedL2Widgets[cid] = isPlainObject(hoistedL2Widgets[cid])
        ? deepMergeSidecarObjects(hoistedL2Widgets[cid], nextVal)
        : nextVal;
    }
  }
  const hoistedUserSystems = isPlainObject(parsed.userSystems) ? { ...parsed.userSystems } : {};

  // Auto-hoist top-level registered L2 widget IDs & Chinese aliases (e.g. `{"daoqu-yudie": {...}}` / `{"道躯玉牒": {...}}`) into `l2Widgets[id]`
  for (const [rootKey, rootVal] of Object.entries(parsed)) {
    const cleanRootKey = String(rootKey || '').trim();
    const cid = resolveCanonicalL2WidgetId(cleanRootKey, aliasMap);
    if (cid && isPlainObject(rootVal)) {
      const unwrapped = isPlainObject(rootVal[cid]) ? rootVal[cid] : rootVal;
      const existing = hoistedL2Widgets[cid];
      hoistedL2Widgets[cid] = isPlainObject(existing)
        ? deepMergeSidecarObjects(unwrapped, existing)
        : unwrapped;
    }
  }

  for (const [k, v] of Object.entries(rawPresent)) {
    if (k === 'l2Widgets' && isPlainObject(v)) {
      for (const [rawWid, wVal] of Object.entries(v)) {
        const cid = resolveCanonicalL2WidgetId(rawWid, aliasMap) || String(rawWid || '').trim();
        if (!cid || UNSAFE_PATH_KEYS.has(cid)) continue;
        hoistedL2Widgets[cid] = isPlainObject(hoistedL2Widgets[cid])
          ? deepMergeSidecarObjects(hoistedL2Widgets[cid], wVal)
          : wVal;
      }
      continue;
    }
    if (k === 'userSystems' && isPlainObject(v)) {
      Object.assign(hoistedUserSystems, v);
      continue;
    }
    const cid = resolveCanonicalL2WidgetId(k, aliasMap);
    if (cid && isPlainObject(v)) {
      const existing = hoistedL2Widgets[cid];
      hoistedL2Widgets[cid] = isPlainObject(existing)
        ? deepMergeSidecarObjects(v, existing)
        : v;
      continue;
    }
    if (isReservedNonCharSidecarKey(k)) continue;
    cleanPresent[k] = v;
  }
  // A misplaced widget alone is an omitted roster. An actual empty
  // declaration still means that nobody remains on scene.
  if (Object.hasOwn(parsed,'在场') && (!Object.keys(rawPresent).length || Object.keys(cleanPresent).length)) {
    opts.onRoster?.();
  }

  return {
    在场: cleanPresent,
    气运补全: isPlainObject(parsed.气运补全) ? parsed.气运补全 : {},
    ext_panels: isPlainObject(parsed.ext_panels) ? parsed.ext_panels : {},
    l2Widgets: hoistedL2Widgets,
    userSystems: hoistedUserSystems,
  };
}

function extractTrailingBareSidecarJson(strippedThink, opts = {}) {
  const rawSrc = String(strippedThink || '');
  const src = hasPlaybookTags(rawSrc) ? stripPlaybookTagsFromText(rawSrc) : rawSrc;
  const { globalRe } = opts?.bareRegexes || getBareSidecarRegexes();
  globalRe.lastIndex = 0;
  const matches = Array.from(src.matchAll(globalRe));

  for (let idx = matches.length - 1; idx >= 0; idx -= 1) {
    const startIdx = matches[idx].index;
    if (typeof startIdx !== 'number') continue;
    const endIdx = findBalancedJsonEnd(src, startIdx);
    const candidate = endIdx > startIdx ? src.slice(startIdx, endIdx) : src.slice(startIdx);
    const trailingAfter = endIdx > startIdx ? src.slice(endIdx).replace(/```/g, '').trim() : '';
    if (endIdx > startIdx && trailingAfter.length > 0) continue;

    let parsed = null;
    try {
      parsed = JSON.parse(candidate);
    } catch {
      parsed = rescueMalformedMysticEyeBlock(candidate);
    }
    const normalized = normalizeParsedSidecarPayload(parsed, opts);
    if (normalized && hasAnySidecarContent(normalized)) return normalized;
  }

  // Also support trailing bare top-level JSON array (e.g. `[{"daoqu-yudie":{...}}]` or `[{"char::名":{...}}]`)
  const cleanedTail = src
    .replace(/<UpdateVariable\b[^>]*>[\s\S]*?(?:<\/UpdateVariable>|$)/gi, '')
    .replace(/<json_patch\b[^>]*>[\s\S]*?(?:<\/json_patch>|$)/gi, '');
  const bareArrRe = /\[\s*\{/g;
  const arrMatches = Array.from(cleanedTail.matchAll(bareArrRe));
  for (let idx = arrMatches.length - 1; idx >= 0; idx -= 1) {
    const startIdx = arrMatches[idx].index;
    if (typeof startIdx !== 'number') continue;
    const endIdx = findBalancedJsonEnd(cleanedTail, startIdx);
    const candidate = endIdx > startIdx ? cleanedTail.slice(startIdx, endIdx) : cleanedTail.slice(startIdx);
    const trailingAfter = endIdx > startIdx ? cleanedTail.slice(endIdx).replace(/```/g, '').trim() : '';
    if (endIdx > startIdx && trailingAfter.length > 0) continue;

    let parsed = null;
    try {
      parsed = JSON.parse(candidate);
    } catch {
      parsed = rescueMalformedMysticEyeBlock(candidate);
    }
    const normalized = normalizeParsedSidecarPayload(parsed, opts);
    if (normalized && hasAnySidecarContent(normalized)) return normalized;
  }

  return null;
}

/**
 * Companion parser for Stage 2 lightweight XML scene (`<dy_scene>`) & incremental patch (`<dy_patch>`) tags.
 * Safe for both main-chat and extra-API replies; strips `<think>`/`<thought>` wrappers first.
 * @param {string} rawText
 * @returns {{ found: boolean, dyScene: ReturnType<typeof parseDySceneFromText>, dyPatch: ReturnType<typeof parseDyPatchFromText> }}
 */
export function parsePlaybookSidecarFromText(rawText) {
  const stripped = String(rawText || '')
    .replace(/<think\b[^>]*>[\s\S]*?<\/think>/gi, '')
    .replace(/<thought\b[^>]*>[\s\S]*?<\/thought>/gi, '');
  const dyScene = parseDySceneFromText(stripped);
  const dyPatch = parseDyPatchFromText(stripped);
  return {
    found: Boolean(dyScene.found || dyPatch.found),
    dyScene,
    dyPatch,
  };
}

function attachPlaybookToSidecar(payload, playbook) {
  if (!playbook || !playbook.found) return payload;
  const base = payload || {
    在场: {},
    气运补全: {},
    ext_panels: {},
    l2Widgets: {},
    userSystems: {},
  };
  if (playbook.dyScene?.found) {
    base.dyScene = playbook.dyScene;
    for (const cs of playbook.dyScene.charStates || []) {
      if (cs?.name && cs.present !== false && !Object.hasOwn(base.在场, cs.name)) {
        const brief = cs.note || cs.mood || '';
        base.在场[cs.name] = brief ? { 状态简评: brief } : {};
      }
    }
  }
  if (playbook.dyPatch?.found) {
    base.dyPatch = playbook.dyPatch;
  }
  return base;
}

function parseMysticEyeSidecarDetailed(rawText, opts = {}) {
  const src = String(rawText || '');
  const strippedThink = src
    .replace(/<think\b[^>]*>[\s\S]*?<\/think>/gi, '')
    .replace(/<thought\b[^>]*>[\s\S]*?<\/thought>/gi, '');
  const playbook = parsePlaybookSidecarFromText(strippedThink);

  // Always run read-only `<UpdateVariable>` / `<json_patch>` out-of-bounds salvage in parallel
  const salvaged = salvageSidecarFromUpdateVarAndJsonPatch(strippedThink, opts);

  let primary = null;
  let primarySource = 'none';

  if (SIDE_TAG_OPEN_RE.test(strippedThink)) {
    const closedMatches = Array.from(
      strippedThink.matchAll(
        /<(?:MysticEyeData|mystic_eye_data|daoyuan_qiyun)\b[^>]*>([\s\S]*?)<\/(?:MysticEyeData|mystic_eye_data|daoyuan_qiyun)>/gi
      )
    );

    let rawInner = '';
    if (closedMatches.length > 0) {
      rawInner = closedMatches[closedMatches.length - 1][1];
    } else {
      const openMatch = strippedThink.match(/<(?:MysticEyeData|mystic_eye_data|daoyuan_qiyun)\b[^>]*>([\s\S]*)$/i);
      if (openMatch) rawInner = openMatch[1];
    }

    const withoutPlaybookInner = hasPlaybookTags(rawInner)
      ? stripPlaybookTagsFromText(rawInner)
      : String(rawInner || '');
    const trimmed = withoutPlaybookInner
      .replace(/^\s*```(?:json)?\s*/i, '')
      .replace(/\s*```\s*$/i, '')
      .trim();

    if (trimmed) {
      let parsed = null;
      try {
        parsed = JSON.parse(trimmed);
      } catch (parseErr) {
        parsed = rescueMalformedMysticEyeBlock(trimmed);
        if (!parsed && parseErr) {
          parsed = null;
        }
      }
      const normalized = normalizeParsedSidecarPayload(parsed, opts);
      if (normalized) {
        primary = normalized;
        primarySource = 'tag';
      }
    }
  } else {
    const bareParsed = extractTrailingBareSidecarJson(strippedThink, opts);
    if (bareParsed) {
      primary = bareParsed;
      primarySource = 'bare-json';
    }
  }

  if (primary && salvaged) {
    // Explicit `<MysticEyeData>` / bare sidecar takes precedence over salvaged `<UpdateVariable>` fields
    return {
      parsed: attachPlaybookToSidecar(mergeSidecarPayloads(salvaged, primary), playbook),
      source: primarySource,
    };
  }
  if (primary) {
    return { parsed: attachPlaybookToSidecar(primary, playbook), source: primarySource };
  }
  if (salvaged) {
    const legacy = extractLegacyInsightFromUpdateVar(strippedThink);
    const merged = legacy ? mergeSidecarPayloads(legacy, salvaged) : salvaged;
    return {
      parsed: attachPlaybookToSidecar(merged, playbook),
      source: 'update-var-salvage',
    };
  }

  const legacy = extractLegacyInsightFromUpdateVar(strippedThink);
  if (legacy) {
    return { parsed: attachPlaybookToSidecar(legacy, playbook), source: 'legacy-update-var' };
  }
  if (playbook.found) {
    return { parsed: attachPlaybookToSidecar(null, playbook), source: 'playbook-xml' };
  }
  return { parsed: null, source: 'none' };
}

/**
 * Parses `<MysticEyeData>{...}|[...]</MysticEyeData>` (alias tags `<mystic_eye_data>` / `<daoyuan_qiyun>`,
 * unclosed streaming tails, trailing bare sidecar JSON/array, AND read-only `<UpdateVariable>` / `<json_patch>`
 * out-of-bounds salvage) with loose JSON repair & rescue.
 * @param {string} rawText
 * @param {{ heroName?: string, targetWidgetId?: string }} [opts]
 * @returns {{ 在场: Record<string, any>, 气运补全: Record<string, string>, ext_panels: Record<string, any>, l2Widgets: Record<string, any>, userSystems: Record<string, any> } | null}
 */
export function parseMysticEyeSidecarFromText(rawText, opts = {}) {
  return parseMysticEyeSidecarDetailed(rawText, opts).parsed;
}

// Workers have no UI registry. Share the registered IDs and aliases only.
export function sidecarVocabulary() {
  const regVer = readL2RegistryVersionSafe();
  if (regVer !== null && cachedVocabVer === regVer && cachedVocab) {
    return cachedVocab;
  }
  const vocab = { aliases: [...buildWidgetAliasLookupMap()], ids: getRegisteredL2WidgetIds() };
  Object.defineProperty(vocab, '__vocabKey', {
    value: JSON.stringify(vocab),
    enumerable: false,
  });
  if (regVer !== null) {
    cachedVocabVer = regVer;
    cachedVocab = vocab;
  }
  return vocab;
}

export function createFloorParser(vocabulary) {
  const aliasMap = new Map(vocabulary.aliases);
  const bareRegexes = getBareSidecarRegexes(vocabulary.ids);
  return ({ text, heroName }) => {
    let rosterDeclared = false;
    const result = parseMysticEyeSidecarDetailed(text, {
      heroName, aliasMap, bareRegexes, onRoster: () => { rosterDeclared = true; },
    });
    return { ...result, rosterDeclared };
  };
}

/**
 * Collects sidecar insights up to 60 floors back with Swipe-level caching (`chatItem.extra.nyp_mystic_eye`).
 * Strictly filters out non-character reserved meta-keys (`userSystems`, `l2Widgets`, `$*`) from `在场`
 * so L2 widget payloads are NEVER misrendered as fake NPCs in the Left Pane.
 * Also reports `latestFloorHasSidecar` strictly for the latest non-user floor's own genuine sidecar
 * (`<MysticEyeData>` tag or trailing bare sidecar JSON — NEVER historical 60-floor merges or `<UpdateVariable>` fallback).
 * @param {any[]} chatArr
 * @param {number} maxIdx
 * @param {number} [lookbackDepth]
 * @returns {{ 在场: Record<string, any>, 气运补全: Record<string, any>, ext_panels: Record<string, any>, l2Widgets: Record<string, any>, userSystems: Record<string, any>, latestFloorL2Widgets: Record<string, any>, latestFloorUserSystems: Record<string, any>, latestFloorNames: string[], latestFloorHasSidecar: boolean }}
 */
export function collectRecentCharacterSidecars(chatArr, maxIdx, lookbackDepth = 60) {
  if (!Array.isArray(chatArr) || chatArr.length === 0) {
    return {
      在场: {},
      气运补全: {},
      ext_panels: {},
      l2Widgets: {},
      userSystems: {},
      latestFloorL2Widgets: {},
      latestFloorUserSystems: {},
      latestFloorNames: [],
      latestFloorHasSidecar: false,
    };
  }
  const safeMax = Math.max(0, Math.min(chatArr.length - 1, Number(maxIdx)));
  const minScan = Math.max(0, safeMax - Math.max(1, lookbackDepth));

  const inputs = recentInputs(chatArr, minScan, safeMax);
  const latestNonUserIdx = inputs.at(-1)?.index ?? -1;
  const vocabulary = sidecarVocabulary();
  const extraRefs = inputs.map(({ msg, swipeId }) => msg?.extra?.nyp_mystic_eye?.[String(swipeId)] ?? null);

  return readAggregatedWindow(chatArr, vocabulary, inputs, extraRefs, () => {
    const details = readWindow(chatArr, vocabulary, inputs, createFloorParser(vocabulary));

    const mergedPresent = {};
    const mergedBackfill = {};
    const mergedExtPanels = {};
    const mergedL2Widgets = {};
    const mergedUserSystems = {};
    let latestFloorL2Widgets = {};
    let latestFloorUserSystems = {};
    let latestFloorDyScene = null;
    let latestFloorDyPatch = null;
    let latestFloorNames = [];
    let currentFloorNames = [];
    let scanFloorNames;
    let scanRosterFloor = -1;
    let latestFloorHasSidecar = false;
    for (const [position, { index: i, msg, swipeId }] of inputs.entries()) {
      const detailed = details[position];
      let parsed = detailed.parsed;
      if (parsed) {
        if (i === latestNonUserIdx) {
          if (detailed.source === 'tag' || detailed.source === 'bare-json' || detailed.source === 'playbook-xml') {
            latestFloorHasSidecar = true;
          } else if (
            detailed.source === 'update-var-salvage' &&
            Object.keys(parsed.在场 || {}).filter((k) => !isReservedNonCharSidecarKey(k)).length > 0
          ) {
            latestFloorHasSidecar = true;
          }
          if (parsed.dyScene?.found) latestFloorDyScene = parsed.dyScene;
          if (parsed.dyPatch?.found) latestFloorDyPatch = parsed.dyPatch;
        }
        // Cache per-swipe inside `msg.extra.nyp_mystic_eye` only on fresh parse or missing slot
        if (detailed._freshParse || !msg?.extra?.nyp_mystic_eye?.[String(swipeId)]) {
          try {
            if (!msg.extra || typeof msg.extra !== 'object') msg.extra = {};
            if (!msg.extra.nyp_mystic_eye || typeof msg.extra.nyp_mystic_eye !== 'object') {
              msg.extra.nyp_mystic_eye = {};
            }
            msg.extra.nyp_mystic_eye[String(swipeId)] = cacheableSidecar(parsed);
          } catch (err) {
            console.warn('[s012Protocol] msg.extra.nyp_mystic_eye write skipped:', err?.message || err);
          }
        }
      } else if (msg?.extra?.nyp_mystic_eye?.[String(swipeId)]) {
        parsed = cacheableSidecar(msg.extra.nyp_mystic_eye[String(swipeId)]);
      }

      // A report-only response does not declare a departure. Use only the
      // last explicit roster in the HUD's bounded, active-swipe window.
      // A cached copy from an earlier edit must never resurrect a name.
      if (detailed.rosterDeclared && !msg.is_system) {
        scanFloorNames = Object.keys(detailed.parsed?.在场 || {}).filter(k =>
          !isReservedNonCharSidecarKey(k) && isPlainObject(detailed.parsed.在场[k]));
        scanRosterFloor = i;
      }
      if (!parsed) continue;
      const namesHere = Object.keys(parsed.在场 || {}).filter((k) => !isReservedNonCharSidecarKey(k));
      if (i === latestNonUserIdx) currentFloorNames = namesHere;
      if (namesHere.length > 0) latestFloorNames = namesHere;

      for (const [cName, cVal] of Object.entries(parsed.在场 || {})) {
        if (isReservedNonCharSidecarKey(cName)) continue;
        if (!cVal || typeof cVal !== 'object') continue;
        mergedPresent[cName] = {
          ...(mergedPresent[cName] || {}),
          ...cVal,
        };
      }
      Object.assign(mergedBackfill, parsed.气运补全 || {});
      Object.assign(mergedExtPanels, parsed.ext_panels || {});
      if (parsed.l2Widgets && typeof parsed.l2Widgets === 'object') {
        Object.assign(mergedL2Widgets, parsed.l2Widgets);
        if (i === latestNonUserIdx) {
          latestFloorL2Widgets = { ...parsed.l2Widgets };
        }
      }
      if (parsed.userSystems && typeof parsed.userSystems === 'object') {
        Object.assign(mergedUserSystems, parsed.userSystems);
        if (i === latestNonUserIdx) {
          latestFloorUserSystems = { ...parsed.userSystems };
        }
      }
    }

    return {
      在场: mergedPresent,
      气运补全: mergedBackfill,
      ext_panels: mergedExtPanels,
      l2Widgets: mergedL2Widgets,
      userSystems: mergedUserSystems,
      latestFloorL2Widgets,
      latestFloorUserSystems,
      ...(latestFloorDyScene ? { latestFloorDyScene } : {}),
      ...(latestFloorDyPatch ? { latestFloorDyPatch } : {}),
      latestFloorNames, currentFloorNames, scanFloorNames, scanRosterFloor,
      latestFloorHasSidecar,
    };
  });
}

/**
 * Strips `<dy_scene>`, `<dy_patch>`, `<MysticEyeData>` / `<mystic_eye_data>` / `<daoyuan_qiyun>` blocks
 * AND trailing bare sidecar JSON (`{"在场":...}`, `{"气运补全":...}`, `{"ext_panels":...}`, `{"l2Widgets":...}`,
 * `{"userSystems":...}`, plus any registered top-level L2 widget ID) from transient prompt strings
 * without ever touching story prose or `<UpdateVariable>...</UpdateVariable>`.
 * @param {string} text
 */
export function stripMysticEyeBlocksFromText(text) {
  let out = String(text ?? '');
  if (hasPlaybookTags(out)) {
    out = stripPlaybookTagsFromText(out);
  }
  if (SIDE_TAG_OPEN_RE.test(out)) {
    out = out.replace(SIDE_TAG_BLOCK_RE, '').replace(SIDE_TAG_UNCLOSED_RE, '').trim();
  }
  const { globalRe } = getBareSidecarRegexes();
  globalRe.lastIndex = 0;
  const bareMatches = Array.from(out.matchAll(globalRe));
  if (bareMatches.length > 0) {
    for (let idx = bareMatches.length - 1; idx >= 0; idx -= 1) {
      const startIdx = bareMatches[idx].index;
      if (typeof startIdx !== 'number') continue;
      const endIdx = findBalancedJsonEnd(out, startIdx);
      const trailingAfter = endIdx > startIdx ? out.slice(endIdx).replace(/```/g, '').trim() : '';
      if (endIdx > startIdx && trailingAfter.length > 0) continue;
      const prefix = out
        .slice(0, startIdx)
        .replace(/```(?:json)?\s*$/i, '')
        .trimEnd();
      out = prefix;
      break;
    }
  }
  return out;
}

/**
 * Safely sanitizes transient `evData.chat` inside `CHAT_COMPLETION_PROMPT_READY`:
 *  1. Runs ONLY when `isDaoyuanActive === true` for stripping `<dy_scene>`, `<dy_patch>`, `<MysticEyeData>` blocks & trailing bare sidecar JSON.
 *  2. Handles BOTH `typeof msg.content === 'string'` AND multimodal `Array.isArray(msg.content)`
 *     (leaving image/non-text parts untouched).
 *  3. Removes `<Daoyuan_MysticEye_Rule>` messages if non-Daoyuan or during extra-model analysis.
 *  4. NEVER touches `context.chat[i].mes` persistent history or `<UpdateVariable>...</UpdateVariable>`!
 * @param {any} evData
 * @param {boolean} isDaoyuanActive
 * @param {boolean} isExtraAnalysis
 * @param {boolean} [enablePromptInjection]
 */
export function sanitizeTransientPromptChat(
  evData,
  isDaoyuanActive,
  isExtraAnalysis = false,
  enablePromptInjection = true,
  opts = {}
) {
  if (!evData || !Array.isArray(evData.chat)) return false;
  let changed = false;
  const { inlineRe } = getBareSidecarRegexes();
  const isInternalExtraRequest = Boolean(opts && opts.isInternalExtraRequest);

  for (let i = evData.chat.length - 1; i >= 0; i -= 1) {
    const msg = evData.chat[i];
    if (!msg) continue;
    const roleLower = String(msg.role || '').toLowerCase();
    const isAssistantRole = roleLower === 'assistant' || roleLower === 'model';

    if (typeof msg.content === 'string') {
      if (msg.content.includes('<Daoyuan_MysticEye_Rule>')) {
        if (
          !evData.dryRun &&
          (!isDaoyuanActive || (isExtraAnalysis && !isInternalExtraRequest) || !enablePromptInjection)
        ) {
          evData.chat.splice(i, 1);
          changed = true;
        }
        continue;
      }
      if (
        isDaoyuanActive &&
        isAssistantRole &&
        (hasPlaybookTags(msg.content) || SIDE_TAG_OPEN_RE.test(msg.content) || inlineRe.test(msg.content))
      ) {
        const nextText = stripMysticEyeBlocksFromText(msg.content);
        if (nextText !== msg.content) {
          msg.content = nextText;
          changed = true;
        }
      }
    } else if (Array.isArray(msg.content)) {
      const isRuleMsg = msg.content.some(
        (part) => part && typeof part.text === 'string' && part.text.includes('<Daoyuan_MysticEye_Rule>')
      );
      if (isRuleMsg) {
        if (
          !evData.dryRun &&
          (!isDaoyuanActive || (isExtraAnalysis && !isInternalExtraRequest) || !enablePromptInjection)
        ) {
          evData.chat.splice(i, 1);
          changed = true;
        }
        continue;
      }
      if (isDaoyuanActive && isAssistantRole) {
        for (const part of msg.content) {
          if (
            part &&
            typeof part.text === 'string' &&
            (hasPlaybookTags(part.text) || SIDE_TAG_OPEN_RE.test(part.text) || inlineRe.test(part.text))
          ) {
            const nextPart = stripMysticEyeBlocksFromText(part.text);
            if (nextPart !== part.text) {
              part.text = nextPart;
              changed = true;
            }
          }
        }
      }
    }
  }
  return changed;
}

function toProtocolFortuneSet(val) {
  if (!val) return new Set();
  if (val instanceof Set) return val;
  if (Array.isArray(val)) return new Set(val.map((s) => String(s || '').trim()).filter(Boolean));
  return new Set();
}

/**
 * Selects at most `MAX_S2_EXT_PANEL_SLOTS` (3) active S2 dynamic-list system fortunes,
 * skipping any fortune superseded by an unlocked external User L2 widget so prompt generation
 * delegates cleanly to the widget's own single-channel `sidecarSpec`.
 */
/**
 * Fairly allocates at most `MAX_S2_EXT_PANEL_SLOTS` (3) active S2 dynamic-list system fortunes:
 *  1. Previously deferred (starved) S2 fortunes from `opts.deferredNames` go FIRST (FIFO).
 *  2. Current `focusedFortuneName` goes next if not already scheduled.
 *  3. Remaining active S2 dynamic-list fortunes fill remaining slots in stable order.
 * Ordinary non-S2 fortunes never consume dynamic slots.
 */
export function selectS2DynamicSlots(qiyunMap, focusedFortuneName = '', opts = {}) {
  const { fortunes } = readFortuneView({ 主角: { 气运: qiyunMap } }, { publicOnly: true, activeOnly: true });
  const entries = Object.entries(fortunes);
  const supersededUserSet =
    opts && opts.supersededUserFortunes !== undefined
      ? toProtocolFortuneSet(opts.supersededUserFortunes)
      : resolveSupersededFortuneSets({ 主角: { 气运: qiyunMap } }, opts).supersededUserFortunes;
  const candidates = [];

  for (const [qName, qVal] of entries) {
    if (!qName || qName.startsWith('$') || isQiyunItemSuppressed(qVal)) continue;
    if (supersededUserSet.has(qName)) continue;
    const spec = resolveUserSystemSpec(qName, safeVal(qVal?.效果));
    if (spec && spec.protocolTier === 'S2' && spec.s2Hint) {
      candidates.push(spec);
    }
  }

  const byName = new Map(candidates.map((c) => [c.name, c]));
  const deferredInput = Array.isArray(opts?.deferredNames)
    ? opts.deferredNames.map((n) => String(n || '').trim()).filter(Boolean)
    : [];
  const ordered = [];
  const picked = new Set();

  // 1) Oldest deferred items from prior turn get first priority so focus never starves them
  for (const name of deferredInput) {
    if (byName.has(name) && !picked.has(name)) {
      ordered.push(byName.get(name));
      picked.add(name);
    }
  }
  // 2) Focused item next (if not already prioritized)
  const cleanFocus = String(focusedFortuneName || '').trim();
  if (cleanFocus && byName.has(cleanFocus) && !picked.has(cleanFocus)) {
    ordered.push(byName.get(cleanFocus));
    picked.add(cleanFocus);
  }
  // 3) Remaining candidates in stable order
  for (const c of candidates) {
    if (!picked.has(c.name)) {
      ordered.push(c);
      picked.add(c.name);
    }
  }

  const selected = ordered.slice(0, MAX_S2_EXT_PANEL_SLOTS);
  const deferred = ordered.slice(MAX_S2_EXT_PANEL_SLOTS);
  const nextDeferred = deferred.map((d) => d.name);
  const notice =
    deferred.length > 0
      ? `动态列表槽位已满（${selected.length}/${MAX_S2_EXT_PANEL_SLOTS}），留队至下轮优先处理：${nextDeferred.join('、')}`
      : '';
  return { selected, deferred, nextDeferred, notice };
}

const s2DeferredByScope = new Map();
const pendingS2DeferralByEntries = new WeakMap();
const pendingPostInjectHooksByEntries = new WeakMap();
let s2ResetSubscribed = false;

export function registerTransientPostInjectHook(entries, fn) {
  if (!entries || typeof entries !== 'object' || typeof fn !== 'function') return;
  const list = pendingPostInjectHooksByEntries.get(entries) || [];
  list.push(fn);
  pendingPostInjectHooksByEntries.set(entries, list);
}

function ensureS2ResetSubscription() {
  if (s2ResetSubscribed) return;
  s2ResetSubscribed = true;
  subscribeActionLedger((evt) => {
    if (evt?.type === 'rollback' || evt?.type === 'clear') {
      clearDeferredS2Names(evt.chatId || null);
    }
  });
}

function normalizeS2ScopeKey(chatId = 'default', swipeId = '0') {
  return JSON.stringify([String(chatId || 'default').trim() || 'default', String(swipeId ?? '0').trim() || '0']);
}

export function getDeferredS2Names(chatId = 'default', swipeId = '0') {
  ensureS2ResetSubscription();
  const list = s2DeferredByScope.get(normalizeS2ScopeKey(chatId, swipeId));
  return Array.isArray(list) ? [...list] : [];
}

export function preparePendingS2Deferral(entries, { chatId = 'default', swipeId = '0', nextDeferred = [] } = {}) {
  ensureS2ResetSubscription();
  if (!entries || typeof entries !== 'object') return;
  pendingS2DeferralByEntries.set(entries, {
    scopeKey: normalizeS2ScopeKey(chatId, swipeId),
    nextDeferred: Array.isArray(nextDeferred) ? [...nextDeferred] : [],
  });
}

export function clearDeferredS2Names(chatId = null) {
  if (chatId === null || chatId === undefined) {
    s2DeferredByScope.clear();
    return;
  }
  const cleanChat = String(chatId || 'default').trim() || 'default';
  for (const key of [...s2DeferredByScope.keys()]) {
    try {
      const [kChat] = JSON.parse(key);
      if (kChat === cleanChat) s2DeferredByScope.delete(key);
    } catch (err) {
      console.warn('[MysticEye]', err);
    }
  }
}

export function selectFocusedS2Fortunes(qiyunMap, focusedFortuneName = '', opts = {}) {
  return selectS2DynamicSlots(qiyunMap, focusedFortuneName, opts).selected;
}

/**
 * Builds the compact S0/S1/S2 `<MysticEyeData>` instruction prompt for the current turn.
 */
export function buildS012MysticEyePrompt(statData, opts = {}) {
  // The general protocol has no verified per-person target. Only a scoped
  // widget bridge can add private context for a selected subject.
  const { fortunes: qiyunMap } = readFortuneView(statData, { publicOnly: true, activeOnly: true });
  if (!qiyunMap || typeof qiyunMap !== 'object') return '';

  const channel = opts?.channel === 'extra-api' || opts?.channel === 'immediate' ? 'extra-api' : 'main-chat';
  const heroGender = String(safeVal(statData?.主角?.性别) || '未知').trim();
  const heroIsFemale = /女|坤|雌|female/i.test(heroGender) && !/男/.test(heroGender);

  const liveSupersede = resolveSupersededFortuneSets(statData, opts);
  const supersededUserSet =
    opts && opts.supersededUserFortunes !== undefined
      ? toProtocolFortuneSet(opts.supersededUserFortunes)
      : liveSupersede.supersededUserFortunes;
  const supersededCharSet =
    opts && opts.supersededCharFortunes !== undefined
      ? toProtocolFortuneSet(opts.supersededCharFortunes)
      : liveSupersede.supersededCharFortunes;

  let hasStarOrbit = false;
  const activeDomains = new Set();
  const domainDrivers = new Map();
  const missingEffectNames = [];

  for (const [qName, qVal] of Object.entries(qiyunMap)) {
    if (!qName || qName.startsWith('$') || isQiyunItemSuppressed(qVal)) continue;
    if (isStarOrbitFortune(qName)) {
      hasStarOrbit = true;
    }
    if (!supersededCharSet.has(qName)) {
      for (const dom of resolveFortuneVisionDomains(qName, safeVal(qVal?.效果))) {
        activeDomains.add(dom);
        if (!domainDrivers.has(dom)) domainDrivers.set(dom, []);
        const list = domainDrivers.get(dom);
        if (list.length < 2 && !list.includes(qName)) list.push(qName);
      }
    }
    if (!String(safeVal(qVal?.效果) || '').trim()) {
      missingEffectNames.push(qName);
    }
  }

  const s2Plan = selectS2DynamicSlots(qiyunMap, opts.focusedSystemFortune || '', {
    supersededUserFortunes: supersededUserSet,
    deferredNames: opts.deferredS2Names,
  });
  if (typeof opts.onS2Plan === 'function') {
    opts.onS2Plan(s2Plan);
  }
  const s2Focused = s2Plan.selected;

  if (!hasStarOrbit && activeDomains.size === 0 && s2Focused.length === 0 && missingEffectNames.length === 0) {
    return '';
  }

  const drvTag = (dom) => {
    const names = domainDrivers.get(dom);
    return names && names.length > 0 ? `(${names.join('/')})` : '';
  };

  const s1FieldHints = [];
  if (hasStarOrbit) {
    s1FieldHints.push('"性别","模式"("情缘"|"交涉"),"唤醒"(0~100),"状态简评"(具体神态/呼吸/微动作反差),"印记"');
  } else if (activeDomains.size > 0) {
    const baseFields = ['"性别"', '"模式"("情缘"|"交涉")'];
    if (activeDomains.has('domination') || activeDomains.has('resonance')) {
      baseFields.push('"唤醒"(0~100)', '"印记"');
    }
    if (activeDomains.has('obsession') || activeDomains.has('seethrough')) {
      baseFields.push('"状态简评"(具体神态/微动作反差)');
    }
    s1FieldHints.push(baseFields.join(','));
  }
  if (activeDomains.has('obsession')) {
    s1FieldHints.push(`"隐藏执念"${drvTag('obsession')}`);
  }
  if (activeDomains.has('acupoint')) {
    s1FieldHints.push(`"弱点识破"${drvTag('acupoint')}(["部位｜具体反应与灵力破绽"])`);
  }
  if (activeDomains.has('seethrough')) {
    s1FieldHints.push(`"弱点看破"${drvTag('seethrough')},"破防建议"(绑定当下场合与主角真实持有气运/器物)`);
  }
  if (activeDomains.has('spoiler')) {
    s1FieldHints.push(`"剧本剧透"${drvTag('spoiler')}(["事件｜时机与机缘"])`);
  }
  if (activeDomains.has('appraisal')) {
    s1FieldHints.push(
      heroIsFemale
        ? `"灵根鉴识"${drvTag('appraisal')}(["乾阳本源/仙姿灵骨品鉴条目"])`
        : `"灵根鉴识"${drvTag('appraisal')}(["灵根骨相/炉鼎秘宝品鉴条目"])`
    );
  }
  if (activeDomains.has('domination')) {
    s1FieldHints.push(`"法则支配"${drvTag('domination')}`);
  }
  if (activeDomains.has('resonance')) {
    s1FieldHints.push(`"天机洞察"${drvTag('resonance')}(["共鸣状态与气机变化"])`);
  }

  const s2Clause =
    s2Focused.length > 0
      ? `\n- 可选动态槽 "ext_panels"（仅限当前焦点前 ${s2Focused.length} 项）：{ ${s2Focused
          .map((item) => `"${item.name}": { "summary": "一行简评", "items": ["${item.s2Hint}"] }`)
          .join(', ')} }${s2Plan.notice ? `\n  （${s2Plan.notice}）` : ''}`
      : '';

  const backfillClause =
    missingEffectNames.length > 0
      ? `\n- "气运补全": 为空效果气运 [${missingEffectNames.slice(0, 4).join('、')}] 补齐简明法则描述（严禁编造个体 ±DC 数值，须遵守天道槽位）`
      : '';

  const proseAndUid22Rule =
    '- 【冷冽白描与天道审查守则（对齐 uid=22）】洞察须落到「表面神态 vs 细微破绽」的具体动作、眼神或灵力微滞，严禁空泛心理总结与客服腔；"破防建议"与 "ext_panels" 必须立足当前地点与主角真实持有的气运/功法/随身器物，严禁虚构不存在的丹药法宝或强行替 NPC 决定顺从结果；单条文案凝练（<=36字）。';

  const lockedKeysLine = `- 底层 JSON 键名必须严格锁定为：${s1FieldHints.length > 0 ? `"在场": { "<角色名>": { ${s1FieldHints.join(', ')} } }` : '"在场": {}'}（灵宠目标严禁输出任何情欲/印记词汇；男主视直男走道心攻心博弈文案；女主视男修走阳元破绽/乾阳品鉴文案；严禁为单项气运编造个体 ±DC 或免死锁血规则）。\n${proseAndUid22Rule}${s2Clause}${backfillClause}`;

  if (channel === 'extra-api') {
    return [
      '【侧车锁定键名协议（S1/S2 · 仅输出 `<MysticEyeData>`）】',
      lockedKeysLine,
      '- 严禁输出 `<UpdateVariable>`、`<json_patch>`、解释性散文或 Markdown 代码块围栏。',
    ].join('\n');
  }

  return `<Daoyuan_MysticEye_Rule>
【严格输出顺序与边界红线】你必须先完整输出并闭合原卡的 \`<UpdateVariable>...</UpdateVariable>\` 变量更新块（严禁省略、截断或替代原卡变量更新），再在整条回复的最末尾紧随追加单块紧凑 JSON 块 \`<MysticEyeData>...</MysticEyeData>\`（内部必须是单个 JSON 对象 \`{...}\`，切勿加代码块围栏，也勿以顶层数组 \`[...]\` 包裹）。
- 【严禁越界混写】严禁将 \`l2Widgets\`、\`xiuzhen-chat-group\` 或 \`在场\` 等任何魔眼侧车字段写入 \`<UpdateVariable>\` 或 \`<json_patch>\` 的 JSON Patch 数组内，所有魔眼与二级扩展数据必须统一写在 \`</UpdateVariable>\` 闭合之后的 \`<MysticEyeData>{...}</MysticEyeData>\` 根对象中。
${lockedKeysLine}
</Daoyuan_MysticEye_Rule>`;
}

/**
 * Injects transient main-chat prompt entries (from `promptManager.js`) directly into `evData.chat`
 * by `@D` depth inside `CHAT_COMPLETION_PROMPT_READY`, WITHOUT ever mutating persistent `context.chat[i].mes`
 * and WITHOUT calling `TavernHelper.injectPrompts` (which binds to script lifecycle rather than native ST extensions).
 *
 * @param {any} evData
 * @param {Array<{ id: string, role: string, position: string, depth: number, content: string }>} entries
 * @param {{ isDaoyuanActive?: boolean, activeOnDaoyuan?: boolean, isExtraAnalysis?: boolean, enabled?: boolean }} opts
 */
export function injectTransientMainChatPrompts(evData, entries, opts = {}) {
  if (!evData || !Array.isArray(evData.chat) || !Array.isArray(entries)) return 0;
  const isDaoyuan = Boolean(opts?.isDaoyuanActive ?? opts?.activeOnDaoyuan);
  if (!isDaoyuan || opts?.isExtraAnalysis || opts?.enabled === false) return 0;
  // ST and TauriTavern also fire PROMPT_READY to count tokens. Show the
  // preview, but do not claim actions, bind a reply floor or advance S2.
  const preview = evData.dryRun === true || evData.isPreview === true;
  if (evData.omitDaoqu === true) entries = withoutDaoquScan(entries);

  // Remove any previously injected transient entries from this extension to keep idempotency
  for (let i = evData.chat.length - 1; i >= 0; i -= 1) {
    if (evData.chat[i]?.__dyqTransientInject === true) {
      evData.chat.splice(i, 1);
    }
  }

  const finalizeInjection = (confirmRes) => {
    const failedWidgetSet = new Set(Array.isArray(confirmRes?.failedWidgetIds) ? confirmRes.failedWidgetIds : []);
    const rejectedSnippets = Array.isArray(confirmRes?.rejectedSnippets)
      ? confirmRes.rejectedSnippets.map((s) => String(s || '').trim()).filter(Boolean)
      : [];

    let injectedCount = 0;
    const sysPrefixEntries = [];
    const inChatEntries = [];

    for (const item of entries) {
      if (!item || !String(item.content || '').trim()) continue;
      if (item.widgetId && failedWidgetSet.has(item.widgetId)) continue;
      let content = String(item.content).trim();
      if (failedWidgetSet.size > 0 || rejectedSnippets.length > 0) {
        for (const failedWid of failedWidgetSet) {
          if (content.includes(`[${failedWid}]`)) {
            const escaped = failedWid.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            content = content.replace(new RegExp(`- \\[${escaped}\\][\\s\\S]*?(?=\\n- \\[|$)`, 'g'), '').trim();
          }
        }
        for (const snippet of rejectedSnippets) {
          if (snippet && content.includes(snippet)) {
            content = content.split(snippet).join('').trim();
          }
        }
        if (!content || content === '【魔眼二级扩展组件单通道协议（l2Widgets）】') continue;
      }
      const role = item.role === 'user' || item.role === 'assistant' ? item.role : 'system';
      const msgObj = {
        role,
        content,
        __dyqTransientInject: true,
        __dyqEntryId: item.id || '',
      };
      if (item.position === 'system') {
        sysPrefixEntries.push(msgObj);
      } else {
        inChatEntries.push({
          depth: Math.max(0, Math.min(20, Number.isFinite(Number(item.depth)) ? Number(item.depth) : 1)),
          msgObj,
        });
      }
    }

    if (sysPrefixEntries.length > 0) {
      // Insert right after leading system messages (or at index 0)
      let insertAt = 0;
      while (insertAt < evData.chat.length && evData.chat[insertAt]?.role === 'system') {
        insertAt += 1;
      }
      evData.chat.splice(insertAt, 0, ...sysPrefixEntries);
      injectedCount += sysPrefixEntries.length;
    }

    // Insert in_chat entries sorted by descending depth so higher depth sits earlier in history
    inChatEntries.sort((a, b) => b.depth - a.depth);
    for (const { depth, msgObj } of inChatEntries) {
      const insertIdx = Math.max(0, evData.chat.length - depth);
      evData.chat.splice(insertIdx, 0, msgObj);
      injectedCount += 1;
    }

    if (injectedCount && !preview) {
      const pendingDeferral = pendingS2DeferralByEntries.get(entries);
      if (pendingDeferral) {
        pendingS2DeferralByEntries.delete(entries);
        if (pendingDeferral.nextDeferred.length > 0) {
          s2DeferredByScope.set(pendingDeferral.scopeKey, pendingDeferral.nextDeferred);
        } else {
          s2DeferredByScope.delete(pendingDeferral.scopeKey);
        }
      }
      const postHooks = pendingPostInjectHooksByEntries.get(entries);
      if (Array.isArray(postHooks) && postHooks.length > 0) {
        pendingPostInjectHooksByEntries.delete(entries);
        for (const hook of postHooks) {
          try {
            hook();
          } catch (hookErr) {
            console.warn('[MysticEye] transient post-inject hook warning:', hookErr);
          }
        }
      }
    }
    return injectedCount;
  };

  const confirmRes = preview ? null : confirmMainChatActions(entries);
  if (confirmRes && typeof confirmRes.then === 'function') {
    return confirmRes.then(finalizeInjection);
  }
  return finalizeInjection(confirmRes);
}

/**
 * Synchronizes or clears the SillyTavern extension prompt according to card scope & settings.
 * Native extension strictly uses `stContext.setExtensionPrompt` (NEVER `TavernHelper.injectPrompts`),
 * and clears `EXT_PROMPT_ID` to `""` whenever transient Prompt Manager injection or Extra API handles the protocol.
 */
export function syncExtensionPromptWithHost(params) {
  const {
    stContext,
    statData,
    settings,
    focusedSystemFortune,
    isExtraAnalysis,
    useTransientPromptManager = false,
  } = params || {};

  const activeOnDaoyuan =
    Boolean(settings?.enabled !== false) &&
    !isExtraAnalysis &&
    isDaoyuanCardActive(stContext, statData);

  const extraApiSuppressesMain =
    Boolean(settings?.extraApi?.enabled) &&
    settings?.promptManager?.autoSuppressMainProtocolWhenExtraEnabled !== false;

  const promptText =
    activeOnDaoyuan && !useTransientPromptManager && !extraApiSuppressesMain
      ? buildS012MysticEyePrompt(statData, { focusedSystemFortune })
      : '';

  if (stContext && typeof stContext.setExtensionPrompt === 'function') {
    stContext.setExtensionPrompt(EXT_PROMPT_ID, promptText, 1, 1);
  }

  return { activeOnDaoyuan, promptText };
}

/**
 * Counts net `{` / `}` brace balance of a text fragment while respecting JSON string literals and escapes.
 */
function countJsonBraceDelta(text) {
  let delta = 0;
  let inStr = false;
  let escaped = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inStr) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inStr = false;
      }
      continue;
    }
    if (ch === '"') {
      inStr = true;
    } else if (ch === '{') {
      delta += 1;
    } else if (ch === '}') {
      delta -= 1;
    }
  }
  return delta;
}

/**
 * Finds the end index (exclusive) of a balanced JSON object starting at `startIdx`, or -1 if unclosed.
 */
function findBalancedJsonEnd(text, startIdx) {
  const opener = text[startIdx];
  const closer = opener === '[' ? ']' : '}';
  if (opener !== '{' && opener !== '[') return -1;
  let depth = 0;
  let inStr = false;
  let escaped = false;
  for (let i = startIdx; i < text.length; i += 1) {
    const ch = text[i];
    if (inStr) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inStr = false;
      }
      continue;
    }
    if (ch === '"') {
      inStr = true;
    } else if (ch === opener) {
      depth += 1;
    } else if (ch === closer) {
      depth -= 1;
      if (depth === 0) return i + 1;
    }
  }
  return -1;
}

const PROTECTED_STATUS_ELEMENT_RE =
  /变量更新|mvu|UpdateVariable|StatusPlaceHolder|status-bar|daoyuan-status|nyp-/i;

/**
 * Hardened exemption guard for original-card MVU / status-bar / collapsible `<details><summary>` nodes.
 * Any node whose tag, attributes, text, or descendants match protected MVU/status patterns is 100% exempt
 * from hiding or truncation.
 */
export function isProtectedStatusElement(el, txt = '') {
  if (!el) return true;
  const tagUpper = String(el.tagName || '').toUpperCase();
  if (
    tagUpper === 'DETAILS' ||
    tagUpper === 'SUMMARY' ||
    tagUpper === 'IMG' ||
    tagUpper === 'IFRAME' ||
    tagUpper === 'STATUSPLACEHOLDERIMPL' ||
    tagUpper === 'UPDATEVARIABLE'
  ) {
    return true;
  }
  const plainTxt = String(txt || el.textContent || '');
  if (
    plainTxt.includes('<UpdateVariable') ||
    plainTxt.includes('<StatusPlaceHolderImpl') ||
    PROTECTED_STATUS_ELEMENT_RE.test(plainTxt)
  ) {
    return true;
  }
  const metaBlob = [
    tagUpper,
    String(el.id || ''),
    typeof el.className === 'string' ? el.className : '',
    typeof el.getAttribute === 'function' ? String(el.getAttribute('class') || '') : '',
    typeof el.getAttribute === 'function' ? String(el.getAttribute('data-name') || '') : '',
    typeof el.getAttribute === 'function' ? String(el.getAttribute('data-type') || '') : '',
    typeof el.getAttribute === 'function' ? String(el.getAttribute('role') || '') : '',
  ].join(' ');
  if (PROTECTED_STATUS_ELEMENT_RE.test(metaBlob)) return true;

  if (el.attributes && typeof el.attributes.length === 'number') {
    for (let i = 0; i < el.attributes.length; i += 1) {
      const attr = el.attributes[i];
      if (!attr) continue;
      if (
        PROTECTED_STATUS_ELEMENT_RE.test(String(attr.name || '')) ||
        PROTECTED_STATUS_ELEMENT_RE.test(String(attr.value || ''))
      ) {
        return true;
      }
    }
  }
  const protectedSelector = 'details, summary, [class*="nyp-"], [class*="mvu"], [class*="status-bar"], [class*="daoyuan-status"], StatusPlaceHolderImpl, UpdateVariable';
  try {
    return Boolean(el.querySelector?.(`img, iframe, ${protectedSelector}`) || el.closest?.(protectedSelector));
  } catch {
    // 宿主 DOM 无法查询时保留原节点，避免误删状态栏或正文。
    return true;
  }
}

/**
 * Non-destructively strips an inline trailing bare-JSON sidecar block from a mixed paragraph
 * like `<p>她轻叹一声，拂袖转身。<br>{"在场":{"林若悠":{"唤醒":12}}}</p>` while preserving 100% of preceding prose.
 * Returns `{ stripped: boolean, stillOpenDepth: number }`.
 */
function truncateInlineTailBareJson(el, bareRegexes = getBareSidecarRegexes()) {
  if (!el) return { stripped: false, stillOpenDepth: 0 };
  const rawHtml = typeof el.innerHTML === 'string' ? el.innerHTML : '';
  if (rawHtml) {
    const match = rawHtml.match(bareRegexes.htmlTailRe);
    if (match && typeof match.index === 'number') {
      const prefix = rawHtml.slice(0, match.index).replace(/(?:<br\s*\/?>|\s)+$/i, '');
      const tailPlain = match[1]
        .replace(/<[^>]+>/g, '')
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .trim();
      const endPos = findBalancedJsonEnd(tailPlain, 0);
      const isCleanTail = endPos > 0 ? tailPlain.slice(endPos).trim().length === 0 : true;
      if (prefix.trim().length > 0 && isCleanTail) {
        el.innerHTML = prefix;
        const delta = endPos > 0 ? 0 : Math.max(1, countJsonBraceDelta(tailPlain));
        return { stripped: true, stillOpenDepth: delta };
      }
    }
  }

  // Fallback for lightweight text-only DOM mocks without `innerHTML`
  const txt = String(el.textContent || '');
  const m = bareRegexes.inlineRe.exec(txt);
  if (m && typeof m.index === 'number' && m.index > 0) {
    const prefix = txt.slice(0, m.index).trimEnd();
    const tail = txt.slice(m.index).trim();
    const endPos = findBalancedJsonEnd(tail, 0);
    const isCleanTail = endPos > 0 ? tail.slice(endPos).trim().length === 0 : true;
    if (prefix.length > 0 && isCleanTail) {
      el.textContent = prefix;
      const delta = endPos > 0 ? 0 : Math.max(1, countJsonBraceDelta(tail));
      return { stripped: true, stillOpenDepth: delta };
    }
  }

  return { stripped: false, stillOpenDepth: 0 };
}

function computeMesPurifyFingerprint(mesEl) {
  if (!mesEl) return '';
  if (typeof mesEl.innerHTML === 'string' && mesEl.innerHTML.length > 0) {
    const html = mesEl.innerHTML;
    return `h:${html.length}:${html.slice(0, 48)}:${html.slice(-48)}`;
  }
  const kids = Array.from(mesEl.children || []);
  const summary = kids
    .map((c) => `${String(c?.tagName || '')}:${String(c?.textContent || '').length}:${String(c?.style?.display || '')}`)
    .join('|');
  const txt = String(mesEl.textContent || '');
  return `t:${txt.length}:${kids.length}:${summary.slice(0, 96)}:${txt.slice(-48)}`;
}

/**
 * Non-destructive idle-state DOM purifier scoped strictly to the tail-2 `.mes_text` nodes with
 * `data-dyq-purified` fingerprint idempotency (NEVER traverses full history or rewrites unchanged nodes):
 *  1. Standalone tags (`<MysticEyeData>`, `<mystic_eye_data>`, `<daoyuan_qiyun>`, `<Daoyuan_MysticEye_Rule>`, `<htmlcontent>`)
 *     and standalone stripped-tag bare JSON (including top-level registered L2 widget IDs)
 *  2. Inline mixed-paragraph tail truncation (`<p>剧情正文<br>{"在场":{...}}</p>` -> preserves story prose 100%)
 *  3. Multi-paragraph brace-balanced bare JSON spans split by blank lines across consecutive sibling `<p>` blocks
 * NEVER touches `<StatusPlaceHolderImpl/>`, `<UpdateVariable>`, `<details><summary>`, or any MVU/status element.
 * @param {ParentNode | null | undefined} rootDoc
 * @param {{ maxRecentMessages?: number }} [opts]
 */
export function purifyMysticEyeDomNodes(rootDoc, opts = {}) {
  if (!rootDoc || typeof rootDoc.querySelectorAll !== 'function') return 0;
  const SAFE_HIDE_TAGS = new Set([
    'MYSTICEYEDATA',
    'MYSTIC_EYE_DATA',
    'DAOYUAN_QIYUN',
    'DAOYUAN_MYSTICEYE_RULE',
    'DY_SCENE',
    'DY_PATCH',
    'HTMLCONTENT',
  ]);

  const bareRegexes = getBareSidecarRegexes();
  const allMesEls = Array.from(rootDoc.querySelectorAll('.mes_text') || []);
  const maxRecent =
    Number.isInteger(opts?.maxRecentMessages) && opts.maxRecentMessages > 0
      ? opts.maxRecentMessages
      : 2;
  const targetMesEls = allMesEls.slice(-maxRecent);

  let purifiedCount = 0;

  targetMesEls.forEach((mesEl) => {
    if (!mesEl) return;
    const preSig = computeMesPurifyFingerprint(mesEl);
    const prevSig =
      typeof mesEl.getAttribute === 'function' ? mesEl.getAttribute('data-dyq-purified') : null;
    if (prevSig && prevSig === preSig) {
      return;
    }

    let insideOpenSidecar = false;
    let openBareJsonDepth = 0;

    Array.from(mesEl.children || []).forEach((child) => {
      const tagUpper = String(child.tagName || '').toUpperCase();
      if (SAFE_HIDE_TAGS.has(tagUpper)) {
        if (child.style?.display !== 'none') {
          child.style.display = 'none';
        }
        purifiedCount += 1;
        return;
      }

      const txt = String(child.textContent || '').trim();
      if (isProtectedStatusElement(child, txt)) {
        insideOpenSidecar = false;
        openBareJsonDepth = 0;
        return;
      }

      // Continuation of unclosed <MysticEyeData> / <dy_scene> / <dy_patch> tag
      if (insideOpenSidecar) {
        if (child.style?.display !== 'none') {
          child.style.display = 'none';
        }
        purifiedCount += 1;
        if (/<\/(?:MysticEyeData|mystic_eye_data|daoyuan_qiyun|dy_scene|dy_patch)>/i.test(txt)) {
          insideOpenSidecar = false;
        }
        return;
      }

      // State 3: Continuation of multi-paragraph bare JSON split by Markdown blank lines
      if (openBareJsonDepth > 0) {
        const looksLikeJsonFragment =
          /^[}\],"]/.test(txt) ||
          /^"[^"]+"\s*:/.test(txt) ||
          /^[{\s]*"[^"]+"\s*:/.test(txt) ||
          /^[}\]\s,;]+$/.test(txt);
        if (looksLikeJsonFragment) {
          if (child.style?.display !== 'none') {
            child.style.display = 'none';
          }
          purifiedCount += 1;
          openBareJsonDepth += countJsonBraceDelta(txt);
          if (openBareJsonDepth <= 0) openBareJsonDepth = 0;
          return;
        }
        // Story prose resumed unexpectedly -> bail out safely without hiding story text
        openBareJsonDepth = 0;
      }

      if (tagUpper === 'P' || tagUpper === 'PRE' || tagUpper === 'CODE' || tagUpper === 'DIV') {
        // State 1A: Explicit <MysticEyeData> / <dy_scene> / <dy_patch> tag inside text block
        if (/^<(?:MysticEyeData|mystic_eye_data|daoyuan_qiyun|dy_scene|dy_patch)(?:[\s>]|$)/i.test(txt)) {
          if (child.style?.display !== 'none') {
            child.style.display = 'none';
          }
          purifiedCount += 1;
          if (!/<\/(?:MysticEyeData|mystic_eye_data|daoyuan_qiyun|dy_scene|dy_patch)>/i.test(txt)) {
            insideOpenSidecar = true;
          }
          return;
        }

        // State 1B: Stripped-tag standalone bare JSON block (standard sidecar keys OR top-level registered L2 widget ID)
        if (bareRegexes.startRe.test(txt)) {
          if (child.style?.display !== 'none') {
            child.style.display = 'none';
          }
          purifiedCount += 1;
          const endPos = findBalancedJsonEnd(txt, 0);
          if (endPos < 0) {
            openBareJsonDepth = Math.max(1, countJsonBraceDelta(txt));
          }
          return;
        }

        // State 2: Mixed paragraph (`<p>剧情正文<br>{"在场":{...}}</p>`) -> truncate ONLY trailing sidecar JSON
        if (bareRegexes.inlineRe.test(txt)) {
          const res = truncateInlineTailBareJson(child, bareRegexes);
          if (res.stripped) {
            purifiedCount += 1;
            if (res.stillOpenDepth > 0) {
              openBareJsonDepth = res.stillOpenDepth;
            }
          }
        }
      }
    });

    if (typeof mesEl.setAttribute === 'function') {
      mesEl.setAttribute('data-dyq-purified', computeMesPurifyFingerprint(mesEl));
    }
  });

  return purifiedCount;
}
