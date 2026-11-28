/**
 * S0 / S1 / S2 Three-Tier On-Demand Micro-Protocol Engine for 《道渊 5.5》 v1.0.0.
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
import {
  FORTUNE_UI_REGISTRY,
  isQiyunItemSuppressed,
  isTrueTierFortune,
  resolveFortuneVisionDomains,
  resolveUserSystemSpec,
} from '../modules/fortuneUiRegistry.js';
import { resolveSupersededFortuneSets } from '../modules/l2WidgetRegistry.js';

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
 * Unwraps VWD `[value, description]` tuples cleanly while leaving regular arrays/objects intact.
 * @param {any} val
 */
export function safeVal(val) {
  if (
    Array.isArray(val) &&
    val.length === 2 &&
    typeof val[1] === 'string' &&
    (typeof val[0] === 'number' || typeof val[0] === 'string' || typeof val[0] === 'boolean')
  ) {
    return val[0];
  }
  return val;
}

/**
 * Strips MVU internal meta keys (`$meta`, `$internal`, `$__META_EXTENSIBLE__$`, etc.) recursively,
 * while preserving `stat_data.$器灵台词` at the root.
 * @param {any} input
 * @param {boolean} [isRoot]
 */
export function omitMetaKeys(input, isRoot = false) {
  const unwrapped = safeVal(input);
  if (unwrapped === null || unwrapped === undefined || typeof unwrapped !== 'object') {
    return unwrapped;
  }
  if (Array.isArray(unwrapped)) {
    return unwrapped.map((item) => omitMetaKeys(item, false));
  }
  const out = {};
  for (const [k, v] of Object.entries(unwrapped)) {
    if (!k) continue;
    if (k === '$meta' || k === '$internal' || k === '$__META_EXTENSIBLE__$' || k === '$schema') {
      continue;
    }
    if (k.startsWith('$') && !(isRoot && k === '$器灵台词')) {
      continue;
    }
    out[k] = omitMetaKeys(v, false);
  }
  return out;
}

/**
 * Normalizes a cloned `stat_data` object by stripping reactive Proxies, MVU meta keys, and VWD tuples.
 * @param {any} rawStat
 */
export function normalizeStatDataTree(rawStat) {
  if (!rawStat || typeof rawStat !== 'object') return null;
  let plain = rawStat;
  try {
    plain = JSON.parse(JSON.stringify(rawStat));
  } catch {
    plain = rawStat;
  }
  return omitMetaKeys(plain, true);
}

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

  // Check worldbook / character_book names
  const worldName = String(
    charObj?.data?.extensions?.world ||
      charObj?.data?.character_book?.name ||
      ''
  ).trim();
  if (/道渊|daoyuan/i.test(worldName)) {
    return true;
  }

  // Check TavernHelper scripts in BOTH object `{ scripts: [...] }` and tuple `[['scripts', [...]]]` formats
  const thExt = charObj?.data?.extensions?.tavern_helper;
  let scriptsArr = [];
  if (Array.isArray(thExt)) {
    const scriptsTuple = thExt.find((item) => Array.isArray(item) && item[0] === 'scripts' && Array.isArray(item[1]));
    scriptsArr = scriptsTuple ? scriptsTuple[1] : thExt;
  } else if (Array.isArray(thExt?.scripts)) {
    scriptsArr = thExt.scripts;
  }
  if (
    scriptsArr.some((s) =>
      /道渊|MagVarUpdate@daoyuan/i.test(`${s?.name || ''} ${s?.content || ''}`)
    )
  ) {
    return true;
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
  } catch {
    // ignore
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
 */
export function parseRealDcNumber(realmStr) {
  const m = String(safeVal(realmStr) ?? '').match(/DC\s*[:：]?\s*([+-]?\d+)/i);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : null;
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
 * Canonical preset bonus fallback dictionary for《道渊 5.5》fortunes whose `stat_data.主角.气运[name].效果`
 * in real saves may contain only literary prose or empty strings without parenthetical `DC+N` numbers.
 * Explicit numbers present in `qVal.效果` or `sidecarData.气运补全` ALWAYS take precedence (S0 ground truth).
 */
export const CANONICAL_FORTUNE_BONUS_PRESETS = {
  '真·天命反派': { dc: 28, mult: 3, cultPct: 40, ignoreSuppression: true },
  '真·天命大反派': { dc: 35, mult: 10, cultPct: 60, ignoreSuppression: true },
  '真·深蓝加点': { dc: 32, mult: 5, cultPct: 120, ignoreSuppression: true },
  '真·功法简化系统': { dc: 26, mult: 4, cultPct: 150, ignoreSuppression: true },
  '真·挂机修仙': { dc: 24, mult: 100, cultPct: 200, ignoreSuppression: true },
  '真·人生模拟器': { dc: 30, mult: 3, cultPct: 80, ignoreSuppression: true },
  '真·每日签到系统': { dc: 25, mult: 3, cultPct: 70, ignoreSuppression: true },
  '真·授徒十倍返还': { dc: 26, mult: 10, cultPct: 100, ignoreSuppression: true },
  '真·神级选择系统': { dc: 28, mult: 4, cultPct: 80, ignoreSuppression: true },
  '真·诸天聊天群': { dc: 30, mult: 4, cultPct: 90, ignoreSuppression: true },
  '真·好感度显示': { dc: 20, mult: 2, cultPct: 25, ignoreSuppression: true },
  '真·重瞳': { dc: 30, mult: 2.5, cultPct: 40, ignoreSuppression: true },
  '真·弱点看破': { dc: 26, mult: 2, cultPct: 20, ignoreSuppression: true },
  '真·纯阳道体': { dc: 24, mult: 3, cultPct: 80, ignoreSuppression: true },
  '真·天生媚骨': { dc: 22, mult: 2.5, cultPct: 60, ignoreSuppression: true },
  '真·吞噬进化': { dc: 32, mult: 5, cultPct: 110, ignoreSuppression: true },
  '真·言出法随': { dc: 40, mult: 4, cultPct: 50, ignoreSuppression: true },
  '真·时间停止': { dc: 35, mult: 3, cultPct: 40, ignoreSuppression: true },
  '真·气运掠夺': { dc: 30, mult: 3, cultPct: 60, ignoreSuppression: true },
  '真·混沌魔眼': { dc: 34, mult: 3, cultPct: 45, ignoreSuppression: true },
  '真·荒古圣体': { dc: 36, mult: 3.5, cultPct: 80, ignoreSuppression: true },
  '真·气运之子': { dc: 30, mult: 3, cultPct: 55, ignoreSuppression: true },
  '真·催眠怀表': { dc: 28, mult: 2.5, cultPct: 30, ignoreSuppression: true },
  '真·读心术': { dc: 24, mult: 2, cultPct: 25, ignoreSuppression: true },
  '言出法随': { dc: 22, mult: 2, cultPct: 20, crossDelta: 25 },
  '时间停止': { dc: 20, mult: 2, cultPct: 15, crossDelta: 25 },
  '催眠怀表': { dc: 14, mult: 1.6, cultPct: 10, crossDelta: 15 },
  '阴阳眼': { dc: 14, mult: 1.5, cultPct: 15, crossDelta: 20 },
  '混沌魔眼': { dc: 20, mult: 2, cultPct: 25, crossDelta: 25 },
  '天命之子': { dc: 18, mult: 2, cultPct: 40, crossDelta: 20 },
  '天命反派': { dc: 16, mult: 2, cultPct: 30, crossDelta: 15 },
  '深蓝加点': { dc: 15, mult: 2, cultPct: 60, crossDelta: 15 },
  '功法简化系统': { dc: 12, mult: 2, cultPct: 80, crossDelta: 10 },
  '挂机修仙': { dc: 12, mult: 3, cultPct: 100, crossDelta: 10 },
  '人生模拟器': { dc: 15, mult: 2, cultPct: 45, crossDelta: 15 },
  '每日签到系统': { dc: 12, mult: 2, cultPct: 40, crossDelta: 10 },
  '授徒十倍返还': { dc: 14, mult: 10, cultPct: 50, crossDelta: 15 },
  '神级选择系统': { dc: 14, mult: 2, cultPct: 40, crossDelta: 15 },
  '好感度显示': { dc: 8, mult: 1.2, cultPct: 10, crossDelta: 10 },
  '重瞳': { dc: 18, mult: 2, cultPct: 25, crossDelta: 25 },
  '弱点看破': { dc: 15, mult: 1.5, cultPct: 15, crossDelta: 20 },
  '读心术': { dc: 14, mult: 1.5, cultPct: 10, crossDelta: 20 },
  '望气术': { dc: 12, mult: 1.5, cultPct: 15, crossDelta: 15 },
  '纯阳道体': { dc: 15, mult: 2, cultPct: 50, crossDelta: 15 },
  '天生媚骨': { dc: 14, mult: 2, cultPct: 40, crossDelta: 15 },
  '极品炉鼎': { dc: 12, mult: 2.5, cultPct: 60, crossDelta: 10 },
  '合欢圣体': { dc: 16, mult: 2.5, cultPct: 70, crossDelta: 20 },
  '大道亲和': { dc: 15, mult: 2, cultPct: 60, crossDelta: 15 },
  '剑心通明': { dc: 16, mult: 2, cultPct: 40, crossDelta: 20 },
  '悟性逆天': { dc: 18, mult: 3, cultPct: 100, crossDelta: 20 },
  '气运之子': { dc: 18, mult: 2, cultPct: 35, crossDelta: 20 },
  '逢凶化吉': { dc: 12, mult: 1.5, cultPct: 15, crossDelta: 15 },
  '天生剑骨': { dc: 16, mult: 2, cultPct: 35, crossDelta: 20 },
  '荒古圣体': { dc: 22, mult: 2.5, cultPct: 50, crossDelta: 30 },
  '混沌道体': { dc: 24, mult: 3, cultPct: 80, crossDelta: 30 },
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

function extractSingleFortuneDcBonus(effectText) {
  const text = String(effectText || '');
  if (!text) return 0;
  const cleaned = text
    .replace(/Δ\s*DC\s*[:：≥≤><=+-]*\s*\d+/gi, '')
    .replace(/DC\s*[≥≤><=]+\s*\d+/gi, '');
  const candidates = [];

  const lowerDifficultyRe =
    /(?:检定|判定|抗性|抵抗|豁免|心防|破防|交涉|洞察|双修|魅力|修正)(?:等效|固定|难度|修正|加值|结果|值|目标|对方|敌方|抗性|检定|判定|[:：\s]){0,10}?DC\s*[:：]?\s*[-−－]\s*(\d+)(?!\s*%)/gi;
  for (const m of cleaned.matchAll(lowerDifficultyRe)) {
    const val = Number(m[1]);
    if (Number.isFinite(val) && val > 0 && val <= 500) candidates.push(val);
  }

  const enemyResistUpRe =
    /(?:目标|对方|敌方|周遭)[^。；;，,]{0,10}?(?:抵抗|抗性|豁免|防御|心防)[^。；;，,]{0,6}?DC\s*[:：]?\s*[+＋]\s*(\d+)/gi;
  for (const m of cleaned.matchAll(enemyResistUpRe)) {
    const val = Number(m[1]);
    if (Number.isFinite(val) && val > 0 && val <= 500) candidates.push(val);
  }

  const directBuffRe =
    /(?:(?:自身|主角|我方|全属性|全维度|魅力|神识|交涉|洞察|破防|双修)?(?:检定|判定)(?:加值|修正|结果|值)?\s*[:：]?\s*[+＋]\s*(\d+)(?!\s*%)|(?:自身|主角|等效|战力|境界)\s*DC\s*[:：]?\s*[+＋]\s*(\d+)|视为高出\s*(\d+)\s*点?\s*DC)/gi;
  for (const m of cleaned.matchAll(directBuffRe)) {
    const val = Number(m[1] || m[2] || m[3]);
    if (Number.isFinite(val) && val > 0 && val <= 500) candidates.push(val);
  }

  const generalDcPlusRe =
    /([^。；;，,]{0,10}?)DC\s*[:：]?\s*[+＋]\s*(\d+)\s*(?:修正|加成|加值|点)?(?!\s*%)/gi;
  for (const m of cleaned.matchAll(generalDcPlusRe)) {
    const prefix = m[1] || '';
    if (/(?:难度|门槛|需求)\s*$/.test(prefix) && !/抵抗|抗性|豁免/.test(prefix)) continue;
    const val = Number(m[2]);
    if (Number.isFinite(val) && val > 0 && val <= 500) candidates.push(val);
  }

  if (candidates.length > 0) return Math.max(...candidates);

  const penaltyRe =
    /(?:(?:检定|判定)(?:惩罚|减值|劣势|结果|受损|加成|加值|修正)?\s*[:：]?\s*[-−－]\s*(\d+)(?!\s*%)|(?:自身|主角|我方)(?:战力|境界)\s*DC\s*[:：]?\s*[-−－]\s*(\d+)(?!\s*%))/i;
  const pm = cleaned.match(penaltyRe);
  if (pm) {
    const pVal = Number(pm[1] || pm[2]);
    if (Number.isFinite(pVal) && pVal > 0 && pVal <= 500) return -pVal;
  }
  return 0;
}

export function lookupCanonicalFortunePreset(qName, effText = '') {
  const cleanName = String(qName || '').trim();
  if (!cleanName) return null;
  if (CANONICAL_FORTUNE_BONUS_PRESETS[cleanName]) {
    return CANONICAL_FORTUNE_BONUS_PRESETS[cleanName];
  }
  const strippedTrue = cleanName.replace(/^真[·・]/, '');
  if (cleanName.startsWith('真·') || cleanName.startsWith('真・')) {
    const base = CANONICAL_FORTUNE_BONUS_PRESETS[strippedTrue];
    if (base) {
      return {
        dc: Math.round((base.dc || 15) * 1.6),
        mult: Math.max(2, Number(((base.mult || 1.5) * 1.5).toFixed(1))),
        cultPct: Math.round((base.cultPct || 30) * 1.5),
        ignoreSuppression: true,
      };
    }
    return { dc: 22, mult: 2.5, cultPct: 45, ignoreSuppression: true };
  }
  // Literary-only fallback for unquantified known archetypes
  const blob = `${cleanName} ${effText}`;
  if (/圣体|道体|仙体|神体|帝体|剑骨|重瞳|天命/.test(blob)) {
    return { dc: 14, mult: 1.8, cultPct: 35, crossDelta: 15 };
  }
  if (/系统|模拟器|加点|签到|聊天群|返还/.test(blob)) {
    return { dc: 12, mult: 2, cultPct: 40, crossDelta: 10 };
  }
  if (/双修|炉鼎|媚骨|合欢|采补/.test(blob)) {
    return { dc: 10, mult: 1.8, cultPct: 40, crossDelta: 10 };
  }
  if (/看破|读心|望气|洞察|透视|破妄|天机/.test(blob)) {
    return { dc: 10, mult: 1.4, cultPct: 15, crossDelta: 15 };
  }
  return null;
}

/**
 * Pure S0 helper: computes real aggregate DC bonuses, multipliers, and cultivation speed.
 * Automatically backfills unquantified save fortunes from `sidecarData.气运补全` and canonical presets
 * whenever `qVal.效果` lacks explicit numeric DC/multiplier/cultivation clauses.
 */
export function computeRealHeroBonuses(heroRealm, qiyunMap, sidecarData = null) {
  const baseDc = parseRealDcNumber(heroRealm) ?? 0;
  let bonusDc = 0;
  let maxMultiplier = 1;
  let cultivationPct = 0;
  let ignoreSuppression = false;
  let crossRealmDelta = 0;
  let activeCount = 0;

  const sidecarComp =
    sidecarData?.气运补全 && typeof sidecarData.气运补全 === 'object' ? sidecarData.气运补全 : {};

  const entries = qiyunMap && typeof qiyunMap === 'object' ? Object.entries(qiyunMap) : [];
  for (const [qName, qVal] of entries) {
    if (!qName || qName.startsWith('$')) continue;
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

    const deltaHit = eff.match(CROSS_REALM_DELTA_RE);
    if (deltaHit) {
      crossRealmDelta = Math.max(crossRealmDelta, Number(deltaHit[1]) || 0);
    } else if (preset?.crossDelta) {
      crossRealmDelta = Math.max(crossRealmDelta, preset.crossDelta);
    }

    const explicitDc = extractSingleFortuneDcBonus(eff);
    if (explicitDc !== 0) {
      bonusDc += explicitDc;
    } else if (preset?.dc) {
      bonusDc += preset.dc;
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
    } else if (!foundExplicitMult && preset?.mult && preset.mult > maxMultiplier) {
      maxMultiplier = preset.mult;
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
        cultivationPct += preset.cultPct;
      }
    }
  }

  return {
    baseDc,
    bonusDc,
    effectiveDc: Math.max(0, baseDc + bonusDc),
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
export function extractRealFortuneClauses(rawEffect, fortuneName = '') {
  const cleaned = String(safeVal(rawEffect) || '').trim();
  const explicitTags = [];
  const pushTag = (t) => {
    const clean = String(t || '').trim();
    if (clean && !explicitTags.includes(clean) && explicitTags.length < 4) {
      explicitTags.push(clean);
    }
  };

  if (cleaned) {
    const tagPatterns = [
      /DC\s*[+＋−-]\s*\d+/gi,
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

  if (explicitTags.length === 0 && fortuneName) {
    const preset = lookupCanonicalFortunePreset(fortuneName, cleaned);
    if (preset) {
      if (preset.dc) pushTag(`检定+${preset.dc}`);
      if (preset.mult && preset.mult > 1) pushTag(`×${preset.mult}`);
      if (preset.ignoreSuppression) pushTag('真·无视压制');
      else if (preset.crossDelta) pushTag(`越阶Δ${preset.crossDelta}`);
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
 * Loose JSON repairer matching v0.28:
 * fixes Chinese quotes, single-line `//` comments, unquoted `35%`, trailing commas, and unclosed braces/brackets.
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

  // Extract outermost JSON object if surrounded by stray prose
  const firstBrace = s.indexOf('{');
  if (firstBrace > 0) s = s.slice(firstBrace);

  // Strip `//` comments outside quotes (simple line-level pass)
  s = s.replace(/(^|\s)\/\/[^\n]*/g, '$1');
  // Replace Chinese smart quotes & fullwidth punctuation around JSON structure
  s = s.replace(/[“”]/g, '"').replace(/：(?=\s*["{\[\d-])/g, ':');
  // Fix unquoted percentage numbers like `"唤醒": 35%` -> `"唤醒": 35`
  s = s.replace(/(:\s*)([+-]?\d+(?:\.\d+)?)\s*%/g, '$1$2');
  // Remove trailing commas before `}` or `]`
  s = s.replace(/,\s*([}\]])/g, '$1');

  // Auto-balance truncated JSON braces/brackets
  let inStr = false;
  let escaped = false;
  const stack = [];
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\') {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inStr = !inStr;
      continue;
    }
    if (inStr) continue;
    if (ch === '{') stack.push('}');
    else if (ch === '[') stack.push(']');
    else if ((ch === '}' || ch === ']') && stack.length > 0 && stack[stack.length - 1] === ch) {
      stack.pop();
    }
  }
  if (inStr) s += '"';
  s = s.replace(/,\s*$/, '');
  while (stack.length > 0) {
    s += stack.pop();
  }
  s = s.replace(/,\s*([}\]])/g, '$1');
  return s;
}

/**
 * Rescues malformed `<MysticEyeData>` inner text via repaired JSON or character-level regex extraction.
 * @param {string} innerText
 */
export function rescueMalformedMysticEyeBlock(innerText) {
  const repaired = repairLooseJsonString(innerText);
  if (repaired) {
    try {
      const parsed = JSON.parse(repaired);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed;
      }
    } catch {
      // fall through to partial character-block rescue
    }
  }

  // Last-resort regex rescue for individual character entries inside `"在场": { "角色名": { ... } }`
  const rescuedPresent = {};
  const charBlockRe = /"([^"\n]{1,20})"\s*:\s*\{([^{}]*)\}/g;
  for (const m of String(innerText || '').matchAll(charBlockRe)) {
    const name = m[1].trim();
    if (!name || name === '在场' || name === '气运补全' || name === 'ext_panels') continue;
    const body = repairLooseJsonString(`{${m[2]}}`);
    try {
      const obj = JSON.parse(body);
      if (obj && typeof obj === 'object') {
        rescuedPresent[name] = obj;
      }
    } catch {
      // ignore unrecoverable single block
    }
  }
  if (Object.keys(rescuedPresent).length > 0) {
    return { 在场: rescuedPresent, 气运补全: {}, ext_panels: {} };
  }
  return null;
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
  return Object.keys(present).length > 0 ? { 在场: present, 气运补全: {}, ext_panels: {} } : null;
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

/**
 * Parses `<MysticEyeData>{...}</MysticEyeData>` (and alias tags `<mystic_eye_data>` / `<daoyuan_qiyun>`,
 * including unclosed streaming tails) with loose JSON repair & rescue.
 * @param {string} rawText
 * @returns {{ 在场: Record<string, any>, 气运补全: Record<string, string>, ext_panels: Record<string, any>, l2Widgets: Record<string, any>, userSystems: Record<string, any> } | null}
 */
export function parseMysticEyeSidecarFromText(rawText) {
  const src = String(rawText || '');
  const strippedThink = src.replace(/<think>[\s\S]*?<\/think>/gi, '');

  if (!SIDE_TAG_OPEN_RE.test(strippedThink)) {
    return extractLegacyInsightFromUpdateVar(strippedThink);
  }

  const closedMatches = Array.from(
    strippedThink.matchAll(/<(?:MysticEyeData|mystic_eye_data|daoyuan_qiyun)\b[^>]*>([\s\S]*?)<\/(?:MysticEyeData|mystic_eye_data|daoyuan_qiyun)>/gi)
  );

  let rawInner = '';
  if (closedMatches.length > 0) {
    rawInner = closedMatches[closedMatches.length - 1][1];
  } else {
    const openMatch = strippedThink.match(/<(?:MysticEyeData|mystic_eye_data|daoyuan_qiyun)\b[^>]*>([\s\S]*)$/i);
    if (openMatch) rawInner = openMatch[1];
  }

  const trimmed = String(rawInner || '')
    .replace(/^\s*```(?:json)?\s*/i, '')
    .replace(/\s*```\s*$/i, '')
    .trim();
  if (!trimmed) return null;

  let parsed = null;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    parsed = rescueMalformedMysticEyeBlock(trimmed);
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;

  const rawPresent = parsed.在场 && typeof parsed.在场 === 'object' && !Array.isArray(parsed.在场)
    ? parsed.在场
    : {};
  const cleanPresent = {};
  const hoistedL2Widgets =
    parsed.l2Widgets && typeof parsed.l2Widgets === 'object' && !Array.isArray(parsed.l2Widgets)
      ? { ...parsed.l2Widgets }
      : {};
  const hoistedUserSystems =
    parsed.userSystems && typeof parsed.userSystems === 'object' && !Array.isArray(parsed.userSystems)
      ? { ...parsed.userSystems }
      : {};

  for (const [k, v] of Object.entries(rawPresent)) {
    if (k === 'l2Widgets' && v && typeof v === 'object' && !Array.isArray(v)) {
      Object.assign(hoistedL2Widgets, v);
      continue;
    }
    if (k === 'userSystems' && v && typeof v === 'object' && !Array.isArray(v)) {
      Object.assign(hoistedUserSystems, v);
      continue;
    }
    if (isReservedNonCharSidecarKey(k)) continue;
    cleanPresent[k] = v;
  }

  return {
    在场: cleanPresent,
    气运补全: parsed.气运补全 && typeof parsed.气运补全 === 'object' ? parsed.气运补全 : {},
    ext_panels:
      parsed.ext_panels && typeof parsed.ext_panels === 'object' && !Array.isArray(parsed.ext_panels)
        ? parsed.ext_panels
        : {},
    l2Widgets: hoistedL2Widgets,
    userSystems: hoistedUserSystems,
  };
}

/**
 * Collects sidecar insights up to 60 floors back with Swipe-level caching (`chatItem.extra.nyp_mystic_eye`).
 * Strictly filters out non-character reserved meta-keys (`userSystems`, `l2Widgets`, `$*`) from `在场`
 * so L2 widget payloads are NEVER misrendered as fake NPCs in the Left Pane.
 * @param {any[]} chatArr
 * @param {number} maxIdx
 * @param {number} [lookbackDepth]
 */
export function collectRecentCharacterSidecars(chatArr, maxIdx, lookbackDepth = 60) {
  if (!Array.isArray(chatArr) || chatArr.length === 0) {
    return { 在场: {}, 气运补全: {}, ext_panels: {}, l2Widgets: {}, userSystems: {}, latestFloorNames: [] };
  }
  const safeMax = Math.max(0, Math.min(chatArr.length - 1, Number(maxIdx)));
  const minScan = Math.max(0, safeMax - Math.max(1, lookbackDepth));

  const mergedPresent = {};
  const mergedBackfill = {};
  const mergedExtPanels = {};
  const mergedL2Widgets = {};
  const mergedUserSystems = {};
  let latestFloorNames = [];

  for (let i = minScan; i <= safeMax; i += 1) {
    const msg = chatArr[i];
    if (!msg || msg.is_user) continue;
    const swipeId = Number.isFinite(Number(msg.swipe_id)) ? Number(msg.swipe_id) : 0;
    const mesText = String(msg.mes || '');

    let parsed = parseMysticEyeSidecarFromText(mesText);
    if (parsed) {
      // Cache per-swipe inside `msg.extra.nyp_mystic_eye` (non-invasive metadata cache)
      try {
        if (!msg.extra || typeof msg.extra !== 'object') msg.extra = {};
        if (!msg.extra.nyp_mystic_eye || typeof msg.extra.nyp_mystic_eye !== 'object') {
          msg.extra.nyp_mystic_eye = {};
        }
        msg.extra.nyp_mystic_eye[String(swipeId)] = parsed;
      } catch {
        // ignore frozen chat item
      }
    } else if (msg?.extra?.nyp_mystic_eye?.[String(swipeId)]) {
      parsed = msg.extra.nyp_mystic_eye[String(swipeId)];
    }

    if (!parsed) continue;
    const namesHere = Object.keys(parsed.在场 || {}).filter((k) => !isReservedNonCharSidecarKey(k));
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
    }
    if (parsed.userSystems && typeof parsed.userSystems === 'object') {
      Object.assign(mergedUserSystems, parsed.userSystems);
    }
  }

  return {
    在场: mergedPresent,
    气运补全: mergedBackfill,
    ext_panels: mergedExtPanels,
    l2Widgets: mergedL2Widgets,
    userSystems: mergedUserSystems,
    latestFloorNames,
  };
}

/**
 * Strips `<MysticEyeData>` / `<mystic_eye_data>` / `<daoyuan_qiyun>` blocks from transient prompt strings.
 * @param {string} text
 */
export function stripMysticEyeBlocksFromText(text) {
  const s = String(text ?? '');
  if (!SIDE_TAG_OPEN_RE.test(s)) return s;
  return s.replace(SIDE_TAG_BLOCK_RE, '').replace(SIDE_TAG_UNCLOSED_RE, '').trim();
}

/**
 * Safely sanitizes transient `evData.chat` inside `CHAT_COMPLETION_PROMPT_READY`:
 *  1. Runs ONLY when `isDaoyuanActive === true` for stripping `<MysticEyeData>` blocks.
 *  2. Handles BOTH `typeof msg.content === 'string'` AND multimodal `Array.isArray(msg.content)`
 *     (leaving image/non-text parts untouched).
 *  3. Removes `<Daoyuan_MysticEye_Rule>` messages if non-Daoyuan or during extra-model analysis.
 *  4. NEVER touches `context.chat[i].mes` persistent history!
 * @param {any} evData
 * @param {boolean} isDaoyuanActive
 * @param {boolean} isExtraAnalysis
 * @param {boolean} [enablePromptInjection]
 */
export function sanitizeTransientPromptChat(
  evData,
  isDaoyuanActive,
  isExtraAnalysis = false,
  enablePromptInjection = true
) {
  if (!evData || !Array.isArray(evData.chat)) return false;
  let changed = false;

  for (let i = evData.chat.length - 1; i >= 0; i -= 1) {
    const msg = evData.chat[i];
    if (!msg) continue;

    if (typeof msg.content === 'string') {
      if (msg.content.includes('<Daoyuan_MysticEye_Rule>')) {
        if (!evData.dryRun && (!isDaoyuanActive || isExtraAnalysis || !enablePromptInjection)) {
          evData.chat.splice(i, 1);
          changed = true;
        }
        continue;
      }
      if (isDaoyuanActive && SIDE_TAG_OPEN_RE.test(msg.content)) {
        msg.content = stripMysticEyeBlocksFromText(msg.content);
        changed = true;
      }
    } else if (Array.isArray(msg.content)) {
      const isRuleMsg = msg.content.some(
        (part) => part && typeof part.text === 'string' && part.text.includes('<Daoyuan_MysticEye_Rule>')
      );
      if (isRuleMsg) {
        if (!evData.dryRun && (!isDaoyuanActive || isExtraAnalysis || !enablePromptInjection)) {
          evData.chat.splice(i, 1);
          changed = true;
        }
        continue;
      }
      if (isDaoyuanActive) {
        for (const part of msg.content) {
          if (part && typeof part.text === 'string' && SIDE_TAG_OPEN_RE.test(part.text)) {
            part.text = stripMysticEyeBlocksFromText(part.text);
            changed = true;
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
export function selectFocusedS2Fortunes(qiyunMap, focusedFortuneName = '', opts = {}) {
  const entries = qiyunMap && typeof qiyunMap === 'object' ? Object.entries(qiyunMap) : [];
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

  if (focusedFortuneName) {
    candidates.sort((a, b) => {
      if (a.name === focusedFortuneName) return -1;
      if (b.name === focusedFortuneName) return 1;
      return 0;
    });
  }

  return candidates.slice(0, MAX_S2_EXT_PANEL_SLOTS);
}

/**
 * Builds the compact S0/S1/S2 `<MysticEyeData>` instruction prompt for the current turn.
 */
export function buildS012MysticEyePrompt(statData, opts = {}) {
  const qiyunMap = statData?.主角?.气运;
  if (!qiyunMap || typeof qiyunMap !== 'object') return '';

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
  const missingEffectNames = [];

  for (const [qName, qVal] of Object.entries(qiyunMap)) {
    if (!qName || qName.startsWith('$') || isQiyunItemSuppressed(qVal)) continue;
    if (qName === '好感度显示' || qName === '真·好感度显示') {
      hasStarOrbit = true;
    }
    if (!supersededCharSet.has(qName)) {
      for (const dom of resolveFortuneVisionDomains(qName, safeVal(qVal?.效果))) {
        activeDomains.add(dom);
      }
    }
    if (!String(safeVal(qVal?.效果) || '').trim()) {
      missingEffectNames.push(qName);
    }
  }

  const s2Focused = selectFocusedS2Fortunes(qiyunMap, opts.focusedSystemFortune || '', {
    supersededUserFortunes: supersededUserSet,
  });

  if (!hasStarOrbit && activeDomains.size === 0 && s2Focused.length === 0 && missingEffectNames.length === 0) {
    return '';
  }

  const s1FieldHints = [];
  if (hasStarOrbit) {
    s1FieldHints.push('"性别","模式"("情缘"|"交涉"),"唤醒"(0~100),"状态简评","印记"');
  }
  if (activeDomains.has('obsession')) s1FieldHints.push('"隐藏执念"');
  if (activeDomains.has('acupoint')) s1FieldHints.push('"弱点识破"(["部位｜反应（倍率·检定DC）"])');
  if (activeDomains.has('seethrough')) s1FieldHints.push('"弱点看破","破防建议"');
  if (activeDomains.has('spoiler')) s1FieldHints.push('"剧本剧透"(["事件｜时机与机缘"])');
  if (activeDomains.has('appraisal')) {
    s1FieldHints.push(
      heroIsFemale
        ? '"灵根鉴识"(["乾阳本源/仙姿灵骨品鉴条目"])'
        : '"灵根鉴识"(["灵根骨相/炉鼎秘宝品鉴条目"])'
    );
  }
  if (activeDomains.has('domination')) s1FieldHints.push('"法则支配"');
  if (activeDomains.has('resonance')) s1FieldHints.push('"天机洞察"(["共鸣状态与倍率"])');

  const s2Clause =
    s2Focused.length > 0
      ? `\n- 可选动态槽 "ext_panels"（仅限当前焦点前 ${s2Focused.length} 项）：{ ${s2Focused
          .map((item) => `"${item.name}": { "summary": "一行简评", "items": ["${item.s2Hint}"] }`)
          .join(', ')} }`
      : '';

  const backfillClause =
    missingEffectNames.length > 0
      ? `\n- "气运补全": 为空效果气运 [${missingEffectNames.slice(0, 4).join('、')}] 补齐简明法则描述`
      : '';

  return `<Daoyuan_MysticEye_Rule>
回复末尾在照常完整输出原卡 \`<UpdateVariable>\` 之外（严禁省略或替代原卡变量更新），紧随追加单块紧凑 JSON \`<MysticEyeData>...</MysticEyeData>\`（切勿加代码块围栏）：
- 底层 JSON 键名必须严格锁定为：${s1FieldHints.length > 0 ? `"在场": { "<角色名>": { ${s1FieldHints.join(', ')} } }` : '"在场": {}'}（灵宠目标严禁输出任何情欲/印记词汇；男主视直男走道心攻心博弈文案；女主视男修走阳元破绽/乾阳品鉴文案）。${s2Clause}${backfillClause}
</Daoyuan_MysticEye_Rule>`;
}

/**
 * Injects transient main-chat prompt entries (from `promptManager.js`) directly into `evData.chat`
 * by `@D` depth inside `CHAT_COMPLETION_PROMPT_READY`, WITHOUT ever mutating persistent `context.chat[i].mes`
 * and WITHOUT calling `TavernHelper.injectPrompts` (which binds to script lifecycle rather than native ST extensions).
 *
 * @param {any} evData
 * @param {Array<{ id: string, role: string, position: string, depth: number, content: string }>} entries
 * @param {{ isDaoyuanActive: boolean, isExtraAnalysis?: boolean, enabled?: boolean }} opts
 */
export function injectTransientMainChatPrompts(evData, entries, opts = {}) {
  if (!evData || !Array.isArray(evData.chat) || !Array.isArray(entries)) return 0;
  if (!opts.isDaoyuanActive || opts.isExtraAnalysis || opts.enabled === false) return 0;

  // Remove any previously injected transient entries from this extension to keep idempotency
  for (let i = evData.chat.length - 1; i >= 0; i -= 1) {
    if (evData.chat[i]?.__dyqTransientInject === true) {
      evData.chat.splice(i, 1);
    }
  }

  let injectedCount = 0;
  const sysPrefixEntries = [];
  const inChatEntries = [];

  for (const item of entries) {
    if (!item || !String(item.content || '').trim()) continue;
    const role = item.role === 'user' || item.role === 'assistant' ? item.role : 'system';
    const msgObj = {
      role,
      content: String(item.content).trim(),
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

  return injectedCount;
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

const BARE_SIDECAR_START_RE = /^\{\s*"(?:在场|气运补全|ext_panels)"\s*:/;
const BARE_SIDECAR_INLINE_RE = /\{\s*"(?:在场|气运补全|ext_panels)"\s*:/;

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
    } else if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return i + 1;
    }
  }
  return -1;
}

function isProtectedStatusElement(el, txt) {
  if (!el) return true;
  if (txt.includes('<UpdateVariable') || txt.includes('<StatusPlaceHolderImpl')) return true;
  if (typeof el.querySelector === 'function') {
    if (el.querySelector('img, details, iframe, [class*="nyp-"], StatusPlaceHolderImpl, UpdateVariable')) {
      return true;
    }
  }
  return false;
}

/**
 * Non-destructively strips an inline trailing bare-JSON sidecar block from a mixed paragraph
 * like `<p>她轻叹一声，拂袖转身。<br>{"在场":{"林若悠":{"唤醒":12}}}</p>` while preserving 100% of preceding prose.
 * Returns `{ stripped: boolean, stillOpenDepth: number }`.
 */
function truncateInlineTailBareJson(el) {
  if (!el) return { stripped: false, stillOpenDepth: 0 };
  const rawHtml = typeof el.innerHTML === 'string' ? el.innerHTML : '';
  if (rawHtml) {
    // Match trailing bare JSON object (optionally preceded by `<br>`, whitespace, or `<code>` wrapper)
    const match = rawHtml.match(
      /(?:<br\s*\/?>|\r?\n|\s)*(?:<code\b[^>]*>\s*)?(\{\s*(?:&quot;|")?(?:在场|气运补全|ext_panels)(?:&quot;|")?\s*:[\s\S]*)$/i
    );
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
  const m = BARE_SIDECAR_INLINE_RE.exec(txt);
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

/**
 * Non-destructive three-state streaming-safe DOM purifier:
 *  1. Standalone tags (`<MysticEyeData>`, `<mystic_eye_data>`, `<daoyuan_qiyun>`, `<Daoyuan_MysticEye_Rule>`, `<htmlcontent>`)
 *     and standalone stripped-tag bare JSON (`{"在场":...}` / `{"气运补全":...}` / `{"ext_panels":...}`)
 *  2. Inline mixed-paragraph tail truncation (`<p>剧情正文<br>{"在场":{...}}</p>` -> preserves story prose 100%)
 *  3. Multi-paragraph brace-balanced bare JSON spans split by blank lines across consecutive sibling `<p>` blocks
 * NEVER touches `<StatusPlaceHolderImpl/>` or `<UpdateVariable>`.
 * @param {ParentNode | null | undefined} rootDoc
 */
export function purifyMysticEyeDomNodes(rootDoc) {
  if (!rootDoc || typeof rootDoc.querySelectorAll !== 'function') return 0;
  const SAFE_HIDE_TAGS = new Set([
    'MYSTICEYEDATA',
    'MYSTIC_EYE_DATA',
    'DAOYUAN_QIYUN',
    'DAOYUAN_MYSTICEYE_RULE',
    'HTMLCONTENT',
  ]);

  let purifiedCount = 0;

  rootDoc.querySelectorAll('.mes_text').forEach((mesEl) => {
    let insideOpenSidecar = false;
    let openBareJsonDepth = 0;

    Array.from(mesEl.children || []).forEach((child) => {
      const tagUpper = String(child.tagName || '').toUpperCase();
      if (SAFE_HIDE_TAGS.has(tagUpper)) {
        child.style.display = 'none';
        purifiedCount += 1;
        return;
      }

      const txt = String(child.textContent || '').trim();
      if (isProtectedStatusElement(child, txt)) {
        insideOpenSidecar = false;
        openBareJsonDepth = 0;
        return;
      }

      // Continuation of unclosed <MysticEyeData> tag
      if (insideOpenSidecar) {
        child.style.display = 'none';
        purifiedCount += 1;
        if (/<\/(?:MysticEyeData|mystic_eye_data|daoyuan_qiyun)>/i.test(txt)) {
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
          child.style.display = 'none';
          purifiedCount += 1;
          openBareJsonDepth += countJsonBraceDelta(txt);
          if (openBareJsonDepth <= 0) openBareJsonDepth = 0;
          return;
        }
        // Story prose resumed unexpectedly -> bail out safely without hiding story text
        openBareJsonDepth = 0;
      }

      if (tagUpper === 'P' || tagUpper === 'PRE' || tagUpper === 'CODE' || tagUpper === 'DIV') {
        // State 1A: Explicit <MysticEyeData> tag inside text block
        if (/^<(?:MysticEyeData|mystic_eye_data|daoyuan_qiyun)(?:[\s>]|$)/i.test(txt)) {
          child.style.display = 'none';
          purifiedCount += 1;
          if (!/<\/(?:MysticEyeData|mystic_eye_data|daoyuan_qiyun)>/i.test(txt)) {
            insideOpenSidecar = true;
          }
          return;
        }

        // State 1B: Stripped-tag standalone bare JSON block (`{"在场":...}`, `{"气运补全":...}`, `{"ext_panels":...}`)
        if (BARE_SIDECAR_START_RE.test(txt)) {
          child.style.display = 'none';
          purifiedCount += 1;
          const endPos = findBalancedJsonEnd(txt, 0);
          if (endPos < 0) {
            openBareJsonDepth = Math.max(1, countJsonBraceDelta(txt));
          }
          return;
        }

        // State 2: Mixed paragraph (`<p>剧情正文<br>{"在场":{...}}</p>`) -> truncate ONLY trailing sidecar JSON
        if (BARE_SIDECAR_INLINE_RE.test(txt)) {
          const res = truncateInlineTailBareJson(child);
          if (res.stripped) {
            purifiedCount += 1;
            if (res.stillOpenDepth > 0) {
              openBareJsonDepth = res.stillOpenDepth;
            }
          }
        }
      }
    });
  });

  return purifiedCount;
}
