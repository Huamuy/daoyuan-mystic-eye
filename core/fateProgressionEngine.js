/**
 * Native Fate, Difficulty, Realm Breakthrough Gacha/Strengthening & Dao Companion Heart-Seal Engine
 * for 《道渊 5.5》 (`fateProgressionEngine.js`, Pure ES Module — Zero External Dependencies).
 *
 * Strict Original-Card Alignment Invariants:
 *  1. Difficulty strictly maps to original card `简单 / 普通 / 困难` (monotonically upward only).
 *  2. Worldbook difficulty rules are strictly READ-ONLY extracted & transiently injected into main chat
 *     (`scope: 'chat'`, `depth: 1`), never mutating shared worldbook entries across saves.
 *  3. Major realm table strictly follows 《道渊 5.5》 玄天界 & 仙界 realms; breakthrough draws scale
 *     smoothly by +1 every 2 major realms (`3 -> 3 -> 4 -> 4 -> 5 -> 5 -> 6 -> 6 -> 7`).
 *  4. 100% locked to authentic 749 original-card fortune names:
 *       - Fortunes WITH an authentic `真·` counterpart (62 pairs): `+1 -> +2 -> evolve to 真·<name>`.
 *       - Fortunes WITHOUT an authentic `真·` counterpart: pure numeric upgrade `+1 .. +5` keeping
 *         original key name intact (NEVER fabricates non-canonical `真·` names), writing `ΔDC≤42..110`
 *         anti-suppression scaling for ocular/insight fortunes.
 *       - All `真·` fortunes are non-strengthenable (`canStrengthen: false`), usable only as `+15%` fodder.
 *  5. Dao Companion Heart-Seal Special Pool is bidirectionally isolated (both base & paired `真·` excluded
 *     from regular breakthrough draws, and Heart-Seal entries locked in the regular strengthening furnace).
 *  6. Per-floor operation snapshots (`floorQiyunOps`) guarantee idempotent re-application during
 *     `reprocessLatestFloorVariables` and lossless rollback during `MESSAGE_SWIPED` / `MESSAGE_DELETED`.
 */

import {
  CANONICAL_749_BY_NAME,
  CANONICAL_749_FORTUNES,
  CANONICAL_TRUE_PAIR_MAP,
  HEART_SEAL_ISOLATED_ALL_NAMES,
  HEART_SEAL_SPECIAL_POOL_NAMES,
  HEART_SEAL_UNIVERSAL_INSIGHT_NAMES,
  cardFortuneName,
  getCanonicalTrueCounterpart,
  isFortuneCompatibleWithHeroGender,
  isHeartSealSpecialFortune,
  isHeavyEroFortune,
  isTrueFortuneName,
  legacyFortuneName,
  lookupCanonical749Fortune,
  stripTrueFortunePrefix,
} from '../modules/canonicalFortuneCatalog.js';
import {
  REALM_TIERS_V56,
  REALM_TIERS_V571,
  applyDualStoneDelta,
  formatBreakthroughLabel,
  hasWallet,
  isCompanion,
  isInfiniteDcRealm,
  parseDcValue,
  stoneBalance,
  stoneKey,
  uses571,
} from './cardRules.js';
import { fortuneRoute, identifyFortune, namedRoutes } from '../modules/fortuneRoutes.js';
import {
  classifyFortuneHeavenlyDaoSlot,
  safeVal,
} from './s012Protocol.js';

let staticNegativeFlawIds = null;
function getStaticNegativeFlawIds() {
  if (!staticNegativeFlawIds) {
    const next = new Set();
    for (const item of CANONICAL_749_FORTUNES) {
      if (classifyFortuneHeavenlyDaoSlot(item.name, item.desc, '被动').slot === 'negative_flaw') {
        next.add(item.id);
      }
    }
    staticNegativeFlawIds = next;
  }
  return staticNegativeFlawIds;
}

/** @type {WeakMap<object, { key: string, summary: any }>} */
const fateSummaryViewMemo = new WeakMap();

export const FATE_LEDGER_SCHEMA_VERSION = 1;
export const MAX_PERSISTED_FATE_LEDGERS = 24;
export const MAX_TRUE_EVOLVE_STEP = 3; // +1, +2, then 3rd success -> 真·
export const MAX_PURE_NUMERIC_LEVEL = 5; // +1 .. +5 for fortunes without authentic 真· pair
export const FODDER_RATE_NORMAL = 5;
export const FODDER_RATE_TRUE = 15;
export const FODDER_PULLS_NORMAL = 1;
export const FODDER_PULLS_TRUE = 3;
export const FURNACE_SMALL_PITY = 14; // 14 pulls small pity (+50% extra rate on top of fodder base rate)
export const FURNACE_BIG_PITY = 28; // 28 pulls big pity (100% guaranteed success)
export const FURNACE_SMALL_PITY_BONUS = 50; // +50% bonus rate when crossing small pity
export const FURNACE_HARD_PITY = FURNACE_SMALL_PITY; // backward-compatible alias
export const FURNACE_SOFT_PITY_START = 14; // backward-compatible alias
export const FURNACE_BASE_GOLD_RATE = 0.05;
export const FURNACE_SOFT_PITY_STEP = 0;
export const FURNACE_SMALL_PITY_WIN_RATE = 0.5;
export const FURNACE_MINGUANG_STREAK = 2;
export const DEFAULT_INITIAL_REROLLS = 1;
export const SECONDED_FORTUNE_STATUS = '造化台借调';

export const CANONICAL_DIFFICULTIES = Object.freeze(['简单', '普通', '困难']);

export const DIFFICULTY_ORDER = Object.freeze({
  简单: 0,
  普通: 1,
  困难: 2,
});

export const DIFFICULTY_PROFILES = Object.freeze({
  简单: Object.freeze({
    id: '简单',
    order: 0,
    label: '简单',
    trueRate: 0.08,
    summary: '顺遂问道 · 破境直抽真命 8%（三选一 22.1%）',
    fallbackRule:
      '【原卡难度：简单】当前存档执行《道渊 v5.6》「简单」难度基准：奇遇机缘更为丰厚，敌修攻势与天劫检定相对宽容，主角破境与化解危机阻力较低。',
  }),
  普通: Object.freeze({
    id: '普通',
    order: 1,
    label: '普通',
    trueRate: 0.04,
    summary: '原卡常道 · 破境直抽真命 4%（三选一 11.5%）',
    fallbackRule:
      '【原卡难度：普通】当前存档执行《道渊 v5.6》「普通」难度基准：世界危机、敌修博弈、资源消耗与突破天劫严格遵循玄天界/仙界常规天道法则，机缘与凶险并存。',
  }),
  困难: Object.freeze({
    id: '困难',
    order: 2,
    label: '困难',
    trueRate: 0,
    summary: '天劫严苛 · 破境禁绝先天真命（0%），唯凭乾坤炉淬炼化真',
    fallbackRule:
      '【原卡难度：困难】当前存档执行《道渊 v5.6》「困难」难度基准：敌修智计深沉且绝不降智放水，宗门与秘境危机演化加速、杀机频发，越阶斗法与破境天劫反噬严苛，主角必须步步为营方能存活。',
  }),
});

/**
 * Authentic 《道渊 5.5》 Major Realm Sequence (玄天界 0..9 + 仙界 10..15, 16 major realms).
 * NOTE: Zero regex negative-lookbehind assertions for 100% mobile WebView compatibility;
 * priority disambiguation (e.g. `半步超脱` vs `超脱`, `太乙/大罗` vs `金仙`) is handled in `parseMajorRealmInfo`.
 */
export const CANONICAL_MAJOR_REALMS = Object.freeze([
  Object.freeze({ index: 0, name: '凡人', world: '玄天界', sealBaseRate: 15, baseDc: 0, breakthroughLabel: '凡人（DC:0）', re: /凡人|凡胎|肉体凡胎|未入道/ }),
  Object.freeze({ index: 1, name: '炼气', world: '玄天界', sealBaseRate: 25, baseDc: 1, breakthroughLabel: '炼气一层（DC:1）', re: /炼气|练气|引气/ }),
  Object.freeze({ index: 2, name: '筑基', world: '玄天界', sealBaseRate: 38, baseDc: 25, breakthroughLabel: '筑基初期（DC:25）', re: /筑基/ }),
  Object.freeze({ index: 3, name: '金丹', world: '玄天界', sealBaseRate: 52, baseDc: 49, breakthroughLabel: '金丹初期（DC:49）', re: /金丹|结丹/ }),
  Object.freeze({ index: 4, name: '元婴', world: '玄天界', sealBaseRate: 66, baseDc: 73, breakthroughLabel: '元婴初期（DC:73）', re: /元婴/ }),
  Object.freeze({ index: 5, name: '化神', world: '玄天界', sealBaseRate: 78, baseDc: 97, breakthroughLabel: '化神初期（DC:97）', re: /化神/ }),
  Object.freeze({ index: 6, name: '炼虚', world: '玄天界', sealBaseRate: 86, baseDc: 121, breakthroughLabel: '炼虚初期（DC:121）', re: /炼虚|返虚/ }),
  Object.freeze({ index: 7, name: '合体', world: '玄天界', sealBaseRate: 92, baseDc: 145, breakthroughLabel: '合体初期（DC:145）', re: /合体/ }),
  Object.freeze({ index: 8, name: '大乘', world: '玄天界', sealBaseRate: 96, baseDc: 169, breakthroughLabel: '大乘初期（DC:169）', re: /大乘/ }),
  Object.freeze({ index: 9, name: '渡劫', world: '玄天界', sealBaseRate: 100, baseDc: 182, breakthroughLabel: '渡劫期（DC:182）', re: /渡劫|半仙/ }),
  Object.freeze({ index: 10, name: '真仙', world: '仙界', sealBaseRate: 100, baseDc: 217, breakthroughLabel: '真仙境初期（DC:217）', re: /真仙|散仙|人仙|地仙|天仙/ }),
  Object.freeze({ index: 11, name: '金仙', world: '仙界', sealBaseRate: 100, baseDc: 241, breakthroughLabel: '金仙境初期（DC:241）', re: /金仙|仙王/ }),
  Object.freeze({ index: 12, name: '玄仙', world: '仙界', sealBaseRate: 100, baseDc: 265, breakthroughLabel: '玄仙境初期（DC:265）', re: /玄仙|太乙/ }),
  Object.freeze({ index: 13, name: '仙帝', world: '仙界', sealBaseRate: 100, baseDc: 289, breakthroughLabel: '仙帝境初期（DC:289）', re: /仙帝|大罗|仙尊|准圣/ }),
  Object.freeze({ index: 14, name: '半步超脱', world: '仙界', sealBaseRate: 100, baseDc: 666, breakthroughLabel: '半步超脱境（DC:666）', re: /半步超脱|混元/ }),
  Object.freeze({ index: 15, name: '超脱', world: '仙界', sealBaseRate: 100, baseDc: 999, breakthroughLabel: '超脱境（DC:999）', re: /超脱|道祖|圣人/ }),
]);

export const ENHANCE_PCT_BOOST_BY_LEVEL = Object.freeze([0, 30, 65, 100, 135, 175]);
export const OCULAR_ANTI_SUPPRESSION_DC_BY_LEVEL = Object.freeze([0, 42, 55, 70, 88, 110]);

const OCULAR_INSIGHT_FORTUNE_RE =
  /好感度显示|弱点识破|弱点看破|弱点暴露|透视神眼|心音共鸣|阴阳眼|重瞳者|思想广播|鉴女无数|贞洁掠夺者|欲望数据库|读心|魔眼|神眼|洞察|识破|看破|天机|剧本|剧透|源天师|灵魂称重|未来直播/;

const ENHANCE_TAIL_MARKER_RE = /\s*【淬炼\+\d+】[^【]*/g;
const ENHANCE_PREFIX_MARKER_RE = /^\[淬炼\+\d+\]\s*/;

function clonePlainSafe(val) {
  if (val === null || val === undefined) return val;
  try {
    return JSON.parse(JSON.stringify(val));
  } catch (err) {
    console.warn('[fateProgressionEngine] clonePlainSafe fallback:', err);
    return val;
  }
}

export function normalizeDifficultyTier(raw) {
  const s = String(raw || '').trim();
  if (s === '简单' || s === '普通' || s === '困难') return s;
  if (/困难|难/.test(s)) return '困难';
  if (/简单|易/.test(s)) return '简单';
  return '普通';
}

export function canUpgradeDifficulty(currentDiff, targetDiff) {
  const cur = normalizeDifficultyTier(currentDiff);
  const next = normalizeDifficultyTier(targetDiff);
  return DIFFICULTY_ORDER[next] > DIFFICULTY_ORDER[cur];
}

export function getDifficultyProfile(diff) {
  return DIFFICULTY_PROFILES[normalizeDifficultyTier(diff)] || DIFFICULTY_PROFILES.普通;
}

export function computeTripleTrueRate(directRate) {
  const p = Number.isFinite(Number(directRate)) ? Math.max(0, Math.min(1, Number(directRate))) : 0;
  return 1 - Math.pow(1 - p, 3);
}

export function getFurnaceGoldRateAtPull(pullNum) {
  const p = Math.max(1, Math.floor(Number(pullNum) || 1));
  if (p >= FURNACE_BIG_PITY) return 1;
  if (p === FURNACE_SMALL_PITY) return Math.min(1, (FODDER_RATE_NORMAL + FURNACE_SMALL_PITY_BONUS) / 100);
  return FODDER_RATE_NORMAL / 100;
}

export function isFortuneSecondedByZaohua(fortuneObj) {
  if (!fortuneObj || typeof fortuneObj !== 'object') return false;
  return String(safeVal(fortuneObj?.压制状态) || '').includes(SECONDED_FORTUNE_STATUS);
}

/**
 * Formats canonical original-card breakthrough stage label for a given realm index (`0..15`).
 * E.g. 1 -> `炼气一层（DC:1）`, 9 -> `渡劫期（DC:182）`, 10 -> `真仙境初期（DC:217）`, 14 -> `半步超脱境（DC:666）`, 15 -> `超脱境（DC:999）`.
 */
export function formatCanonicalBreakthroughRealm(realmIndex, opts = {}) {
  const isV571 = Boolean(opts?.isV571 || (opts?.statData ? uses571(opts.statData, opts?.stContext || null) : false));
  return formatBreakthroughLabel(realmIndex, isV571);
}

/**
 * Parses major realm index (`0..15`), canonical name, and minor stage bonus from a realm string.
 * Supports both v5.6 and v5.7.1 DC benchmarks (`半步超脱 9999`, `超脱 ∞`) while preserving unnamed numeric estimates.
 */
export function parseMajorRealmInfo(rawRealmStr, opts = {}) {
  const s = String(safeVal(rawRealmStr) || '').trim();
  if (!s) {
    return { index: 0, name: '凡人', world: '玄天界', minorBonus: 0, raw: '', isInfinite: false, unnamed: false };
  }
  const isV571 = Boolean(opts?.isV571 || (opts?.statData ? uses571(opts.statData, opts?.stContext || null) : false));
  const dcParsed = parseDcValue(s);
  let matched = null;
  let unnamed = false;
  // Explicit priority order for Immortal realms & legacy saves (no negative lookbehind):
  // 1) `半步超脱|混元` MUST precede `超脱`
  // 2) `仙帝|大罗` & `玄仙|太乙` MUST precede plain `金仙`
  if (/半步超脱|混元/.test(s)) {
    matched = CANONICAL_MAJOR_REALMS[14];
  } else if (/超脱|道祖|圣人/.test(s) || dcParsed.isInfinite) {
    matched = CANONICAL_MAJOR_REALMS[15];
  } else if (/仙帝|大罗|仙尊|准圣/.test(s)) {
    matched = CANONICAL_MAJOR_REALMS[13];
  } else if (/玄仙|太乙/.test(s)) {
    matched = CANONICAL_MAJOR_REALMS[12];
  } else if (/金仙|仙王/.test(s)) {
    matched = CANONICAL_MAJOR_REALMS[11];
  } else if (/真仙|散仙|人仙|地仙|天仙/.test(s)) {
    matched = CANONICAL_MAJOR_REALMS[10];
  } else {
    for (let i = 9; i >= 0; i -= 1) {
      const r = CANONICAL_MAJOR_REALMS[i];
      if (r.re.test(s)) {
        matched = r;
        break;
      }
    }
  }
  if (!matched) {
    unnamed = true;
    if (dcParsed.isInfinite) {
      matched = CANONICAL_MAJOR_REALMS[15];
    } else if (dcParsed.finiteDc !== null) {
      const dc = dcParsed.finiteDc;
      if (dc >= 9999) {
        matched = CANONICAL_MAJOR_REALMS[14];
      } else {
        const tiers = isV571 ? REALM_TIERS_V571 : REALM_TIERS_V56;
        for (let i = tiers.length - 1; i >= 0; i -= 1) {
          if (Number.isFinite(tiers[i].minDc) && dc >= tiers[i].minDc) {
            matched = CANONICAL_MAJOR_REALMS[i];
            break;
          }
        }
      }
    }
  }
  const finalRealm = matched || CANONICAL_MAJOR_REALMS[0];
  const isInfinite = dcParsed.isInfinite || isInfiniteDcRealm(s, isV571);
  let minorBonus = 0;
  if (/大圆满|圆满|巅峰|九层|十层|十二层|十三层/.test(s)) minorBonus = 6;
  else if (/后期|七层|八层/.test(s)) minorBonus = 4;
  else if (/中期|四层|五层|六层/.test(s)) minorBonus = 2;

  return {
    index: finalRealm.index,
    name: finalRealm.name,
    world: finalRealm.world,
    minorBonus,
    raw: s,
    isInfinite,
    unnamed,
  };
}

/**
 * Breakthrough draws granted for entering `realmIndex` (`1..15`).
 * Starts at 3 draws and adds +1 every 2 major realms, capped at 10 (超脱境):
 *  - 炼气(1), 筑基(2) -> 3
 *  - 金丹(3), 元婴(4) -> 4
 *  - 化神(5), 炼虚(6) -> 5
 *  - 合体(7), 大乘(8) -> 6
 *  - 渡劫(9), 真仙(10) -> 7
 *  - 金仙(11), 玄仙(12) -> 8
 *  - 仙帝(13), 半步超脱(14) -> 9
 *  - 超脱(15) -> 10
 */
export function computeBreakthroughDrawsForRealm(realmIndex) {
  const idx = Number(realmIndex);
  if (!Number.isFinite(idx) || idx < 1) return 0;
  return Math.min(10, 3 + Math.floor((idx - 1) / 2));
}

/**
 * Computes Dao Companion Heart-Seal Pool draw/strengthen success rate (`15..100`)
 * strictly from the companion's original-card realm (higher realm -> higher probability).
 */
export function computeCompanionSealSuccessRate(realmStr) {
  const info = parseMajorRealmInfo(realmStr);
  const realmEntry = CANONICAL_MAJOR_REALMS[info.index] || CANONICAL_MAJOR_REALMS[0];
  return Math.max(15, Math.min(100, realmEntry.sealBaseRate + info.minorBonus));
}

/**
 * Normalizes a companion/character name for lifetime deduplication (strips disguise/suffix parens).
 */
export function normalizeCompanionCanonicalName(rawName) {
  return String(rawName || '')
    .trim()
    .replace(/[（(][^）)]*[）)]/g, '')
    .replace(/[·・].*$/, '')
    .trim();
}

/**
 * Detects initial difficulty from the `#0` opening floor (or early chat messages).
 */
export function detectOpeningDifficulty(stContext, statData = null) {
  const chat = Array.isArray(stContext?.chat) ? stContext.chat : [];
  const texts = [];
  for (let i = 0; i < Math.min(chat.length, 10); i += 1) {
    const m = chat[i];
    if (!m) continue;
    const t =
      (Array.isArray(m.swipes) && Number.isInteger(m.swipe_id) && m.swipes[m.swipe_id]) ||
      m.mes ||
      '';
    if (t) texts.push(String(t));
  }
  const worldCrisis = String(safeVal(statData?.世界?.危机程度) || '').trim();
  const joined = `${texts.join('\n')}\n${worldCrisis}`;

  // v5.6 emits this system message after character creation, sometimes several floors in.
  const creation = joined.match(/[【\[]\s*仙缘已定\s*[-—–:：]\s*(简单|普通|困难)模式\s*[】\]]/);
  if (creation) return { difficulty: creation[1], detected: true };

  const explicit = joined.match(
    /(?:开局|游戏|当前|选择|世界|剧本)?难度\s*[:：为是]?\s*[【\["「]?\s*(简单|普通|困难)/
  );
  if (explicit) return { difficulty: explicit[1], detected: true };

  const bracket = joined.match(/[【\[「](简单|普通|困难)(?:难度|模式)[】\]」]/);
  if (bracket) return { difficulty: bracket[1], detected: true };

  return { difficulty: '普通', detected: false };
}

/**
 * STRICTLY READ-ONLY worldbook difficulty rule extractor.
 * Never mutates `character_book` or calls any SillyTavern worldbook write API.
 */
export function extractWorldbookDifficultyRuleReadOnly(stContext, targetDifficulty) {
  const diff = normalizeDifficultyTier(targetDifficulty);
  const charId = stContext?.characterId;
  const charObj =
    charId !== undefined && charId !== null && Array.isArray(stContext?.characters)
      ? stContext.characters[charId]
      : null;

  const rawBook =
    charObj?.data?.character_book ||
    charObj?.character_book ||
    stContext?.character_book ||
    null;

  if (!rawBook || typeof rawBook !== 'object') {
    return { matched: false, entryName: '', content: '' };
  }

  const rawEntries = Array.isArray(rawBook.entries)
    ? rawBook.entries
    : rawBook.entries && typeof rawBook.entries === 'object'
      ? Object.values(rawBook.entries)
      : [];

  let bestMatch = null;
  let bestScore = -1;

  for (const entry of rawEntries) {
    if (!entry || typeof entry !== 'object') continue;
    const title = String(entry.comment || entry.name || '').trim();
    const keysStr = Array.isArray(entry.keys)
      ? entry.keys.join(' ')
      : Array.isArray(entry.key)
        ? entry.key.join(' ')
        : '';
    const rawContent = String(entry.content || '');
    const cleanedContent = rawContent.replace(/<%[\s\S]*?%>/g, '').trim();
    if (!cleanedContent) continue;

    const headerBlob = `${title} ${keysStr}`;
    let score = 0;
    if (headerBlob.includes(diff) && /难度|模式/.test(headerBlob)) score += 100;
    else if (headerBlob.includes(diff) && /难度|危机|判定|天劫/.test(cleanedContent)) score += 60;
    else if (/难度/.test(headerBlob) && cleanedContent.includes(diff)) score += 40;

    if (score > 0 && (title === `${diff}模式` || title === `${diff}难度`)) {
      score += 30;
    }

    if (score > bestScore) {
      bestScore = score;
      bestMatch = { entryName: title || `${diff}难度`, content: cleanedContent };
    }
  }

  if (!bestMatch || bestScore <= 0) {
    return { matched: false, entryName: '', content: '' };
  }

  // Prefer explicit `<*模式专属设定>...</*模式专属设定>` rule block when present after EJS stripping
  let excerpt = bestMatch.content;
  const tagBlockMatch = excerpt.match(
    /<([^>\s/]*(?:难度|模式)[^>\s/]*)>([\s\S]*?)<\/\1>/
  );
  if (tagBlockMatch && tagBlockMatch[2] && tagBlockMatch[2].trim().length >= 16) {
    excerpt = tagBlockMatch[2].trim();
  }

  // If the matched worldbook entry lists all 3 difficulties together, extract the matching paragraph
  const MAX_EXCERPT_LEN = 900;
  if (excerpt.length > MAX_EXCERPT_LEN && /简单/.test(excerpt) && /普通/.test(excerpt) && /困难/.test(excerpt)) {
    const segRe = new RegExp(`(?:^|\\n)[^\\n]{0,16}${diff}[^\\n]*(?:\\n(?!\\s*[【#\\-]*\\s*(?:简单|普通|困难))[^\\n]*){0,10}`);
    const segM = excerpt.match(segRe);
    if (segM && segM[0].trim().length >= 16) {
      excerpt = segM[0].trim();
    }
  }
  if (excerpt.length > MAX_EXCERPT_LEN) {
    const sliced = excerpt.slice(0, MAX_EXCERPT_LEN);
    const lastBreak = sliced.lastIndexOf('\n');
    const cleanCut = lastBreak >= Math.floor(MAX_EXCERPT_LEN * 0.55) ? sliced.slice(0, lastBreak) : sliced;
    excerpt = `${cleanCut.trim()}…`;
  }

  return {
    matched: true,
    entryName: bestMatch.entryName,
    content: excerpt,
  };
}

/**
 * Builds the transient `scope: 'chat'` (`depth: 1`) difficulty override prompt entry
 * for `CHAT_COMPLETION_PROMPT_READY`. Active under BOTH `main-chat` AND `extra-api` modes,
 * and strictly skipped during secondary MVU/Extra-API analysis calls.
 * @param {any} ledger
 * @param {any} [stContext]
 */
export function buildDifficultyTransientPromptEntry(ledger, stContext = null) {
  if (!ledger || typeof ledger !== 'object') return null;
  const diff = normalizeDifficultyTier(ledger.difficulty);
  const upgraded = Boolean(ledger.difficultyUpgraded);
  if (!upgraded && !ledger.openingDifficultyDetected) {
    return null;
  }
  if (!upgraded && diff === '简单') {
    return null;
  }

  const wbRule = extractWorldbookDifficultyRuleReadOnly(stContext, diff);
  const profile = getDifficultyProfile(diff);
  const lines = [
    `【天道难度法则 · 当前生效难度：${diff}${upgraded ? `（已由开局「${normalizeDifficultyTier(ledger.openingDifficulty)}」单向升阶，覆盖开局旧难度设定）` : ''}】`,
    wbRule.matched
      ? `（依据原卡世界书「${wbRule.entryName}」只读规则执行）\n${wbRule.content}`
      : profile.fallbackRule,
    '指令：本轮及后续主线剧情、敌修博弈、秘境危机与检定严格以当前生效难度为准，严禁退回开局较低难度。',
  ];

  return {
    id: 'dyq-fate-difficulty-override',
    name: `天道难度覆写 · ${diff}`,
    role: 'system',
    position: 'in_chat',
    depth: 1,
    content: lines.join('\n'),
  };
}

/**
 * Parses current enhancement level (`0..5`) from a fortune's effect text or ledger map.
 */
export function readFortuneEnhanceLevel(fortuneName, effectText = '', ledger = null) {
  const cleanName = String(fortuneName || '').trim();
  if (!cleanName || isTrueFortuneName(cleanName)) return 0;
  const eff = String(effectText || '');
  const tailM = eff.match(/【淬炼\+(\d+)】/);
  const preM = eff.match(/^\[淬炼\+(\d+)\]/);
  const textLv = Math.max(
    tailM ? Number(tailM[1]) || 0 : 0,
    preM ? Number(preM[1]) || 0 : 0
  );
  const ledgerLv = Number(ledger?.fortuneEnhanceLevels?.[cleanName] || 0);
  return Math.max(0, Math.min(MAX_PURE_NUMERIC_LEVEL, Math.max(textLv, ledgerLv)));
}

/**
 * Strips any previously appended `[淬炼+N]` / `【淬炼+N】...` markers to get clean base effect text.
 */
export function stripEnhanceMarkersFromEffect(rawEffect) {
  return String(rawEffect || '')
    .replace(ENHANCE_PREFIX_MARKER_RE, '')
    .replace(ENHANCE_TAIL_MARKER_RE, '')
    .trim();
}

export function isOcularInsightFortune(fortuneName, effectText = '') {
  const name = String(fortuneName || '').trim();
  if (HEART_SEAL_UNIVERSAL_INSIGHT_NAMES.has(name)) return true;
  if (OCULAR_INSIGHT_FORTUNE_RE.test(name)) return true;
  return /ΔDC|星轨|好感|弱点识破|弱点看破|视界压制|神识映射|透视/.test(String(effectText || ''));
}

/**
 * Scales numeric percentages, multipliers, and point ranges cleanly from the original base effect
 * for pure-numeric enhancement levels `1..5` (+30% / +65% / +100% / +135% / +175%).
 * Preserves `[天道槽位]` & `ΔDC` protocol clauses verbatim while appending the level's structured tail note.
 */
export function buildEnhancedEffectText(fortuneName, rawBaseEffect, targetLevel) {
  const lv = Math.max(1, Math.min(MAX_PURE_NUMERIC_LEVEL, Number(targetLevel) || 1));
  const boostPct = ENHANCE_PCT_BOOST_BY_LEVEL[lv] || 30;
  const factor = 1 + boostPct / 100;
  const baseClean = stripEnhanceMarkersFromEffect(rawBaseEffect);

  // Protect [天道槽位] / <battle_judge> / ΔDC clauses from unintended numeric alteration
  const protectedTokens = [];
  const masked = baseClean.replace(
    /\[天道槽位\][^。；;]*|<battle_judge>|Δ?DC\s*[≥≤<>=:：]*\s*\d+/gi,
    (seg) => {
      const idx = protectedTokens.length;
      protectedTokens.push(seg);
      return `__DYQ_PROT_${idx}__`;
    }
  );

  let scaledCount = 0;
  const scaledMasked = masked
    // Scale `×1.25` / `×2.5` multipliers (skipping extreme >=100x)
    .replace(/([×xX])\s*(\d+(?:\.\d+)?)/g, (full, sym, numStr) => {
      const n = Number(numStr);
      if (!Number.isFinite(n) || n <= 0 || n >= 100) return full;
      scaledCount += 1;
      const next = n < 10 ? Number((n * factor).toFixed(2)) : Math.round(n * factor);
      return `${sym}${next}`;
    })
    // Scale `+25%` / `40%` percentages
    .replace(/([+＋]?)(\d+(?:\.\d+)?)\s*([%％])/g, (full, sign, numStr, pctSym) => {
      const n = Number(numStr);
      if (!Number.isFinite(n) || n <= 0 || n > 5000) return full;
      scaledCount += 1;
      const next = Math.round(n * factor);
      return `${sign}${next}${pctSym}`;
    });

  const restored = scaledMasked.replace(/__DYQ_PROT_(\d+)__/g, (_, i) => protectedTokens[Number(i)] || '');
  const ocular = isOcularInsightFortune(fortuneName, baseClean);
  const antiSupDc = OCULAR_ANTI_SUPPRESSION_DC_BY_LEVEL[lv] || 42;
  const tailNote = ocular
    ? `【淬炼+${lv}】气运法则效能增幅+${boostPct}%，视界洞察无视 ΔDC≤${antiSupDc}。`
    : `【淬炼+${lv}】气运法则效能增幅+${boostPct}%，修炼增速+${Math.round(boostPct * 0.4)}%，视界越阶洞察ΔDC+${lv * 5}。`;

  const prefix = `[淬炼+${lv}] `;
  const body = restored || (scaledCount === 0 ? baseClean : restored);
  return `${prefix}${body ? `${body}${/[。！？.]$/.test(body) ? '' : '。'}` : ''}${tailNote}`;
}

/**
 * Inspects a single owned fortune's strengthening metadata for either `'regular'` or `'heart_seal'` furnace.
 */
export function inspectFortuneStrengthenTarget(fortuneName, fortuneObj, ledger, mode = 'regular') {
  const name = String(fortuneName || '').trim();
  const effect = String(safeVal(fortuneObj?.效果) || '').trim();
  const isSeconded = isFortuneSecondedByZaohua(fortuneObj);

  if (isCompanion(name)) {
    return {
      name,
      eligible: false,
      lockedReason: '灵根伴生底牌独立留存，不参与强化、进阶或献祭',
      level: 0,
      maxLevel: 0,
      hasCanonicalTruePair: false,
      trueCounterpartName: '',
      isHeartSeal: false,
      isTrue: false,
      isSeconded,
      nextPreviewLabel: '伴生底牌（独立留存）',
    };
  }

  const isTrue = isTrueFortuneName(name);
  const isHeartSeal = isHeartSealSpecialFortune(name);
  const trueCounterpart = getCanonicalTrueCounterpart(name, effect);
  const level = readFortuneEnhanceLevel(name, effect, ledger);

  if (isTrue) {
    return {
      name,
      eligible: false,
      lockedReason: '真·气运已达位格极境，无法再次强化',
      level: 0,
      maxLevel: 0,
      hasCanonicalTruePair: false,
      trueCounterpartName: '',
      isHeartSeal,
      isTrue: true,
      isSeconded,
      nextPreviewLabel: '已满阶（不可强化）',
    };
  }

  if (mode === 'regular' && isHeartSeal) {
    return {
      name,
      eligible: false,
      lockedReason: '道侣心印专属词条，请通过红鸾心印淬炼',
      level,
      maxLevel: trueCounterpart ? MAX_TRUE_EVOLVE_STEP : MAX_PURE_NUMERIC_LEVEL,
      hasCanonicalTruePair: Boolean(trueCounterpart),
      trueCounterpartName: trueCounterpart?.name || '',
      isHeartSeal: true,
      isTrue: false,
      isSeconded,
      nextPreviewLabel: '红鸾心印专属（常规炉锁定）',
    };
  }

  if (mode === 'heart_seal' && !isHeartSeal) {
    return {
      name,
      eligible: false,
      lockedReason: '非道侣心印专属词条，请于常规破境强化炉淬炼',
      level,
      maxLevel: trueCounterpart ? MAX_TRUE_EVOLVE_STEP : MAX_PURE_NUMERIC_LEVEL,
      hasCanonicalTruePair: Boolean(trueCounterpart),
      trueCounterpartName: trueCounterpart?.name || '',
      isHeartSeal: false,
      isTrue: false,
      isSeconded,
      nextPreviewLabel: '常规池词条',
    };
  }

  const maxLevel = trueCounterpart ? MAX_TRUE_EVOLVE_STEP : MAX_PURE_NUMERIC_LEVEL;
  if (level >= maxLevel) {
    return {
      name,
      eligible: false,
      lockedReason: `已达纯数值强化满阶（+${maxLevel}）`,
      level,
      maxLevel,
      hasCanonicalTruePair: Boolean(trueCounterpart),
      trueCounterpartName: trueCounterpart?.name || '',
      isHeartSeal,
      isTrue: false,
      isSeconded,
      nextPreviewLabel: `已满阶（+${maxLevel}）`,
    };
  }

  const nextLv = level + 1;
  const willEvolveTrue = Boolean(trueCounterpart && nextLv >= MAX_TRUE_EVOLVE_STEP);
  const ocular = isOcularInsightFortune(name, effect);
  const nextPreviewLabel = willEvolveTrue
    ? `本次成功将蜕凡晋升为原卡「${trueCounterpart.name}」`
    : trueCounterpart
      ? `本次成功升至 +${nextLv}（效能+${ENHANCE_PCT_BOOST_BY_LEVEL[nextLv]}%，距化真还差 ${MAX_TRUE_EVOLVE_STEP - nextLv} 次）`
      : ocular
        ? `原卡无真气运 · 纯数值升至 +${nextLv}（效能+${ENHANCE_PCT_BOOST_BY_LEVEL[nextLv]}% · 无视 ΔDC≤${OCULAR_ANTI_SUPPRESSION_DC_BY_LEVEL[nextLv]}）`
        : `原卡无真气运 · 纯数值升至 +${nextLv}（效能+${ENHANCE_PCT_BOOST_BY_LEVEL[nextLv]}%，不改变原名）`;

  return {
    name,
    eligible: true,
    lockedReason: '',
    level,
    maxLevel,
    hasCanonicalTruePair: Boolean(trueCounterpart),
    trueCounterpartName: trueCounterpart?.name || '',
    willEvolveTrue,
    isHeartSeal,
    isTrue: false,
    isSeconded,
    nextPreviewLabel,
  };
}

/**
 * Computes fodder success rate (`普通 5% / 真· 15%`, capped at 100%) — retained for backward compatibility.
 */
export function computeFodderSuccessRate(fodderNames = []) {
  let total = 0;
  let normalCount = 0;
  let trueCount = 0;
  const unique = new Set();
  for (const raw of Array.isArray(fodderNames) ? fodderNames : []) {
    const n = String(raw || '').trim();
    if (!n || unique.has(n)) continue;
    unique.add(n);
    if (isTrueFortuneName(n)) {
      trueCount += 1;
      total += FODDER_RATE_TRUE;
    } else {
      normalCount += 1;
      total += FODDER_RATE_NORMAL;
    }
  }
  return {
    rate: Math.min(100, total),
    rawTotal: total,
    normalCount,
    trueCount,
    totalCount: normalCount + trueCount,
  };
}

/**
 * Computes furnace rate & 14/28 pity preview:
 *  - Normal fodder: +5% base rate (1 pity pull)
 *  - `真·` fodder: +15% base rate (3 pity pulls)
 *  - Crossing 14 pulls (small pity, when startPity < 14): +50% extra rate on top of fodder base rate
 *  - Reaching 28 pulls (big pity): 100% guaranteed success
 */
export function computeFodderPullPreview(fodderNames = [], furnaceState = {}) {
  let totalPulls = 0;
  let rawBaseRate = 0;
  let normalCount = 0;
  let trueCount = 0;
  const unique = new Set();
  for (const raw of Array.isArray(fodderNames) ? fodderNames : []) {
    const n = String(raw || '').trim();
    if (!n || unique.has(n)) continue;
    unique.add(n);
    if (isTrueFortuneName(n)) {
      trueCount += 1;
      totalPulls += FODDER_PULLS_TRUE;
      rawBaseRate += FODDER_RATE_TRUE;
    } else {
      normalCount += 1;
      totalPulls += FODDER_PULLS_NORMAL;
      rawBaseRate += FODDER_RATE_NORMAL;
    }
  }
  const rawPity = Math.floor(Number(furnaceState?.pity) || 0);
  const startPity = Math.max(0, Math.min(FURNACE_BIG_PITY - 1, rawPity));
  const inBigPityPhase = startPity >= FURNACE_SMALL_PITY || Boolean(furnaceState?.guaranteed);
  const effectiveStartPity = inBigPityPhase && startPity < FURNACE_SMALL_PITY
    ? Math.min(FURNACE_BIG_PITY - 1, FURNACE_SMALL_PITY + startPity)
    : startPity;
  const projectedPity = effectiveStartPity + totalPulls;
  const baseRate = Math.min(100, rawBaseRate);

  let pityTrigger = 'none'; // 'none' | 'small' | 'big'
  let pityBonus = 0;
  let rawFinalRate = rawBaseRate;
  if (totalPulls > 0 && projectedPity >= FURNACE_BIG_PITY) {
    pityTrigger = 'big';
    pityBonus = 100;
    rawFinalRate = 100;
  } else if (totalPulls > 0 && effectiveStartPity < FURNACE_SMALL_PITY && projectedPity >= FURNACE_SMALL_PITY) {
    pityTrigger = 'small';
    pityBonus = FURNACE_SMALL_PITY_BONUS;
    rawFinalRate = rawBaseRate + FURNACE_SMALL_PITY_BONUS;
  }
  const finalRate = pityTrigger === 'big' ? 100 : Math.min(100, rawFinalRate);
  const overflowRate =
    pityTrigger === 'big'
      ? Math.max(0, projectedPity - FURNACE_BIG_PITY) * FODDER_RATE_NORMAL
      : Math.max(0, rawFinalRate - 100);

  return {
    totalPulls,
    normalCount,
    trueCount,
    totalCount: normalCount + trueCount,
    baseRate,
    rawBaseRate,
    pityTrigger,
    pityBonus,
    finalRate,
    overflowRate,
    startPity: effectiveStartPity,
    inBigPityPhase,
    projectedPity,
    cappedProjectedPity: Math.min(FURNACE_BIG_PITY, projectedPity),
    remainToSmallPity: Math.max(0, FURNACE_SMALL_PITY - effectiveStartPity),
    remainToBigPity: Math.max(0, FURNACE_BIG_PITY - effectiveStartPity),
    willHitSmallPity: pityTrigger === 'small',
    willHitBigPity: pityTrigger === 'big',
    willHitHardPity: pityTrigger === 'big',
  };
}

/**
 * Creates a fresh session fate ledger.
 */
export function createDefaultFateLedger(init = {}) {
  const openingDiff = normalizeDifficultyTier(init.openingDifficulty || init.difficulty || '普通');
  const curDiff = normalizeDifficultyTier(init.difficulty || openingDiff);
  const finalDiff =
    DIFFICULTY_ORDER[curDiff] >= DIFFICULTY_ORDER[openingDiff] ? curDiff : openingDiff;
  const rawFurnacePity = Math.max(0, Math.min(FURNACE_BIG_PITY - 1, Math.floor(Number(init.furnacePity) || 0)));
  const migratedFurnacePity =
    Boolean(init.furnaceGuaranteed) && rawFurnacePity < FURNACE_SMALL_PITY
      ? Math.min(FURNACE_BIG_PITY - 1, FURNACE_SMALL_PITY + rawFurnacePity)
      : rawFurnacePity;
  return {
    version: FATE_LEDGER_SCHEMA_VERSION,
    chatId: String(init.chatId || 'default'),
    initialized: Boolean(init.initialized),
    openingDifficulty: openingDiff,
    openingDifficultyDetected: Boolean(init.openingDifficultyDetected),
    difficulty: finalDiff,
    difficultyUpgraded:
      Boolean(init.difficultyUpgraded) || DIFFICULTY_ORDER[finalDiff] > DIFFICULTY_ORDER[openingDiff],
    highestClaimedRealmIndex: Number.isFinite(Number(init.highestClaimedRealmIndex))
      ? Number(init.highestClaimedRealmIndex)
      : 0,
    availableBreakthroughDraws: Math.max(0, Number(init.availableBreakthroughDraws) || 0),
    availableRerolls:
      init.availableRerolls === undefined
        ? DEFAULT_INITIAL_REROLLS
        : Math.max(0, Math.floor(Number(init.availableRerolls) || 0)),
    includeHeavyEro: Boolean(init.includeHeavyEro),
    furnacePity: migratedFurnacePity,
    furnaceGuaranteed: migratedFurnacePity >= FURNACE_SMALL_PITY,
    furnaceStreakLoss: Math.max(0, Math.floor(Number(init.furnaceStreakLoss) || 0)),
    pendingTripleOffer: Array.isArray(init.pendingTripleOffer)
      ? clonePlainSafe(init.pendingTripleOffer.slice(0, 3))
      : null,
    fortuneEnhanceLevels:
      init.fortuneEnhanceLevels && typeof init.fortuneEnhanceLevels === 'object'
        ? { ...init.fortuneEnhanceLevels }
        : {},
    fortuneBaseEffects:
      init.fortuneBaseEffects && typeof init.fortuneBaseEffects === 'object'
        ? { ...init.fortuneBaseEffects }
        : {},
    companionSeals: Array.isArray(init.companionSeals) ? clonePlainSafe(init.companionSeals) : [],
    claimedCompanionNames: Array.isArray(init.claimedCompanionNames)
      ? Array.from(new Set(init.claimedCompanionNames.map((n) => normalizeCompanionCanonicalName(n)).filter(Boolean)))
      : [],
    legacyBaselineCompanions: Array.isArray(init.legacyBaselineCompanions)
      ? clonePlainSafe(init.legacyBaselineCompanions)
      : [],
    historyLog: Array.isArray(init.historyLog) ? clonePlainSafe(init.historyLog).slice(-30) : [],
    floorQiyunOps:
      init.floorQiyunOps && typeof init.floorQiyunOps === 'object'
        ? clonePlainSafe(init.floorQiyunOps)
        : {},
    floorInstantOps:
      init.floorInstantOps && typeof init.floorInstantOps === 'object'
        ? clonePlainSafe(init.floorInstantOps)
        : {},
    updatedAt: Number(init.updatedAt) || Date.now(),
  };
}

export function normalizeFateLedger(raw, chatId = 'default') {
  if (!raw || typeof raw !== 'object') {
    return createDefaultFateLedger({ chatId });
  }
  return createDefaultFateLedger({ ...raw, chatId: raw.chatId || chatId });
}

function snapshotLedgerCoreWithoutOps(ledger) {
  const { floorQiyunOps: _omitOps, floorInstantOps: _omitInstantOps, ...core } = ledger;
  return clonePlainSafe(core);
}

/**
 * Extracts all current Dao Companions + Heart-Seal signals from `stat_data` and `sidecarData`.
 * Sources:
 *  1) `stat_data.道侣` entries
 *  2) `stat_data.人物` / `sidecarData.在场` with `印记` containing `心印`
 *  3) `stat_data.主角.储物袋` items containing `道侣心印` or `红鸾心印`
 */
export function detectHeartSealSignals(statData, sidecarData = null) {
  const found = new Map(); // canonicalName -> { charName, canonicalName, realm, source }

  const register = (rawName, realmStr, source) => {
    const clean = String(rawName || '').trim();
    const canon = normalizeCompanionCanonicalName(clean);
    if (!canon || canon.startsWith('$')) return;
    if (!found.has(canon)) {
      found.set(canon, {
        charName: clean,
        canonicalName: canon,
        realm: String(safeVal(realmStr) || '凡人').trim() || '凡人',
        source,
      });
    } else if (realmStr && String(safeVal(realmStr)).trim()) {
      const existing = found.get(canon);
      if (parseMajorRealmInfo(realmStr).index > parseMajorRealmInfo(existing.realm).index) {
        existing.realm = String(safeVal(realmStr)).trim();
      }
    }
  };

  // Source 1: stat_data.道侣
  const daolv = statData?.道侣 && typeof statData.道侣 === 'object' ? statData.道侣 : {};
  for (const [name, obj] of Object.entries(daolv)) {
    if (!name || name.startsWith('$') || !obj || typeof obj !== 'object') continue;
    register(name, obj.境界, 'daolv');
  }

  // Source 2: sidecarData.在场 / stat_data.人物 with explicit 道侣心印 / 红鸾心印 mark
  const inScene = sidecarData?.在场 && typeof sidecarData.在场 === 'object' ? sidecarData.在场 : {};
  const npcs = statData?.人物 && typeof statData.人物 === 'object' ? statData.人物 : {};
  for (const [name, sObj] of Object.entries(inScene)) {
    if (!name || name.startsWith('$') || !sObj || typeof sObj !== 'object') continue;
    const mark = String(safeVal(sObj.印记) || '').trim();
    if (/道侣心印|红鸾心印|双修心印|同心印/.test(mark)) {
      const npcRealm = npcs[name]?.境界 || daolv[name]?.境界 || '凡人';
      register(name, npcRealm, 'mark');
    }
  }

  // Source 3: stat_data.主角.储物袋 containing named Heart-Seal item (e.g. `云清音的道侣心印`)
  const bag = statData?.主角?.储物袋 && typeof statData.主角.储物袋 === 'object' ? statData.主角.储物袋 : {};
  for (const [itemName, itemObj] of Object.entries(bag)) {
    if (!itemName || itemName.startsWith('$') || !itemObj || typeof itemObj !== 'object') continue;
    const qty = Number(safeVal(itemObj.数量) ?? 1);
    if (!Number.isFinite(qty) || qty <= 0) continue;
    const desc = String(safeVal(itemObj.描述) || '').trim();
    const blob = `${itemName} ${desc}`;
    if (!/道侣心印|红鸾心印/.test(blob)) continue;
    // Match against known NPC / Daolv names
    for (const candidateName of [...Object.keys(daolv), ...Object.keys(npcs)]) {
      const canon = normalizeCompanionCanonicalName(candidateName);
      if (canon && canon.length >= 2 && blob.includes(canon)) {
        const realm = daolv[candidateName]?.境界 || npcs[candidateName]?.境界 || '凡人';
        register(candidateName, realm, 'bag');
      }
    }
  }

  return Array.from(found.values());
}

/**
 * Synchronizes a session ledger against live `stat_data`, `#0` opening floor, and companion signals.
 * - First boot on fresh chat (`chatLength <= 2`): detects opening difficulty, anchors initial realm
 *   (so opening preset realm doesn't falsely trigger breakthrough draws), and issues Heart-Seals for any newly formed companions.
 * - First boot on legacy save (`chatLength > 2`): anchors current realm as baseline (zero false draws)
 *   and stores pre-existing companions in `legacyBaselineCompanions` for optional manual claim.
 * - Subsequent turns: detects upward major realm breakthroughs (+3..+7 draws per step) and new companion Heart-Seals.
 */
export function syncFateLedgerWithState(rawLedger, params = {}) {
  const {
    chatId = 'default',
    stContext = null,
    statData = null,
    sidecarData = null,
    chatLength = 0,
  } = params;

  const ledger = normalizeFateLedger(rawLedger, chatId);
  if (!statData || typeof statData !== 'object' || !statData.主角) {
    return { ledger, changed: false, events: [] };
  }

  let changed = false;
  const events = [];
  const hero = statData.主角 || {};
  const realmInfo = parseMajorRealmInfo(hero.境界, { statData });
  const signals = detectHeartSealSignals(statData, sidecarData);
  const effectiveChatLen =
    Number.isFinite(Number(chatLength)) && Number(chatLength) > 0
      ? Number(chatLength)
      : Array.isArray(stContext?.chat)
        ? stContext.chat.length
        : 0;

  // An early MVU snapshot may precede the opening message. Retry unresolved saves
  // without resetting rewards, companion baselines or an explicit upgrade.
  if (!ledger.openingDifficultyDetected) {
    const opening = detectOpeningDifficulty(stContext, statData);
    if (opening.detected) {
      ledger.openingDifficulty = opening.difficulty;
      ledger.openingDifficultyDetected = true;
      if (!ledger.difficultyUpgraded || canUpgradeDifficulty(ledger.difficulty, opening.difficulty)) {
        ledger.difficulty = opening.difficulty;
      }
      discardIncompatibleOffer(ledger);
      changed = true;
    }
  }

  if (!ledger.initialized) {
    ledger.highestClaimedRealmIndex = realmInfo.index;
    ledger.initialized = true;

    const isLegacySave = effectiveChatLen > 2;
    if (isLegacySave && signals.length > 0) {
      // Legacy save protection: record pre-existing companions as baseline candidates (no mass auto-pop)
      ledger.legacyBaselineCompanions = signals.map((s) => ({
        charName: s.charName,
        canonicalName: s.canonicalName,
        realm: s.realm,
        claimed: false,
      }));
    } else if (!isLegacySave && signals.length > 0) {
      // Fresh chat already has a companion on opening -> record as baseline so only new seals trigger,
      // while also making them available for manual claim if desired
      ledger.legacyBaselineCompanions = signals.map((s) => ({
        charName: s.charName,
        canonicalName: s.canonicalName,
        realm: s.realm,
        claimed: false,
      }));
    }

    // Hydrate enhance levels from existing stat_data.主角.气运
    const qMap = hero.气运 && typeof hero.气运 === 'object' ? hero.气运 : {};
    for (const [qName, qVal] of Object.entries(qMap)) {
      if (!qName || qName.startsWith('$') || isTrueFortuneName(qName)) continue;
      const eff = String(safeVal(qVal?.效果) || '').trim();
      const lv = readFortuneEnhanceLevel(qName, eff, ledger);
      if (lv > 0) ledger.fortuneEnhanceLevels[qName] = lv;
      const baseEff = stripEnhanceMarkersFromEffect(eff);
      if (baseEff && !ledger.fortuneBaseEffects[qName]) {
        ledger.fortuneBaseEffects[qName] = baseEff;
      }
    }

    ledger.updatedAt = Date.now();
    changed = true;
    return { ledger, changed, events };
  }

  // 2) Major realm breakthrough detection (strictly monotonic upward)
  if (realmInfo.index > ledger.highestClaimedRealmIndex) {
    let addedDraws = 0;
    const crossedRealms = [];
    const crossedCount = realmInfo.index - ledger.highestClaimedRealmIndex;
    for (let r = ledger.highestClaimedRealmIndex + 1; r <= realmInfo.index; r += 1) {
      const grant = computeBreakthroughDrawsForRealm(r);
      addedDraws += grant;
      crossedRealms.push(`${CANONICAL_MAJOR_REALMS[r]?.name || `第${r}境`}(+${grant})`);
    }
    ledger.highestClaimedRealmIndex = realmInfo.index;
    ledger.availableBreakthroughDraws += addedDraws;
    ledger.availableRerolls += crossedCount;
    ledger.historyLog.push({
      ts: Date.now(),
      type: 'breakthrough',
      text: `突破至「${realmInfo.name}」，获得 ${addedDraws} 次突破抽取与 ${crossedCount} 次逆天改命（${crossedRealms.join(' · ')}）`,
    });
    if (ledger.historyLog.length > 30) ledger.historyLog = ledger.historyLog.slice(-30);
    events.push({
      type: 'breakthrough',
      addedDraws,
      addedRerolls: crossedCount,
      realmName: realmInfo.name,
      realmIndex: realmInfo.index,
    });
    changed = true;
  }

  // 3) Companion Heart-Seal detection (lifetime deduplicated by normalized character name)
  const claimedSet = new Set(ledger.claimedCompanionNames);
  const legacySet = new Set(
    (ledger.legacyBaselineCompanions || []).map((c) => normalizeCompanionCanonicalName(c.canonicalName || c.charName))
  );

  for (const sig of signals) {
    // Refresh live realm on existing pending seal tickets
    const existingPending = ledger.companionSeals.find(
      (s) => s.canonicalName === sig.canonicalName && s.status === 'pending'
    );
    if (existingPending) {
      const nextRate = computeCompanionSealSuccessRate(sig.realm);
      if (existingPending.snapshotRealm !== sig.realm || existingPending.successRate !== nextRate) {
        existingPending.snapshotRealm = sig.realm;
        existingPending.successRate = nextRate;
        changed = true;
      }
      continue;
    }

    if (claimedSet.has(sig.canonicalName) || legacySet.has(sig.canonicalName)) {
      // Update stored realm on legacy candidate if still unclaimed
      const legItem = (ledger.legacyBaselineCompanions || []).find(
        (c) => normalizeCompanionCanonicalName(c.canonicalName || c.charName) === sig.canonicalName
      );
      if (legItem && legItem.realm !== sig.realm) {
        legItem.realm = sig.realm;
        changed = true;
      }
      continue;
    }

    // Brand-new companion Heart-Seal discovered!
    const orderIndex = ledger.companionSeals.length + 1;
    const rate = computeCompanionSealSuccessRate(sig.realm);
    const sealTicket = {
      id: `seal_${orderIndex}_${sig.canonicalName}`,
      charName: sig.charName,
      canonicalName: sig.canonicalName,
      orderIndex,
      snapshotRealm: sig.realm,
      successRate: rate,
      status: 'pending',
      actionTaken: '',
      resultSummary: '',
      source: sig.source,
      createdAt: Date.now(),
    };
    ledger.companionSeals.push(sealTicket);
    ledger.claimedCompanionNames.push(sig.canonicalName);
    claimedSet.add(sig.canonicalName);
    ledger.historyLog.push({
      ts: Date.now(),
      type: 'heart-seal-unlock',
      text: `与「${sig.charName}」（${sig.realm}）结成第 ${orderIndex} 枚道侣心印，成功率 ${rate}%`,
    });
    if (ledger.historyLog.length > 30) ledger.historyLog = ledger.historyLog.slice(-30);
    events.push({ type: 'heart-seal-unlock', seal: sealTicket });
    changed = true;
  }

  // 4) Sync base effects cache for newly added ordinary fortunes
  const qMap = hero.气运 && typeof hero.气运 === 'object' ? hero.气运 : {};
  for (const [qName, qVal] of Object.entries(qMap)) {
    if (!qName || qName.startsWith('$') || isTrueFortuneName(qName)) continue;
    const eff = String(safeVal(qVal?.效果) || '').trim();
    const baseEff = stripEnhanceMarkersFromEffect(eff);
    if (baseEff && !ledger.fortuneBaseEffects[qName]) {
      ledger.fortuneBaseEffects[qName] = baseEff;
      changed = true;
    }
  }

  if (changed) {
    ledger.updatedAt = Date.now();
  }
  return { ledger, changed, events };
}

/**
 * Manually claims a legacy/existing companion's Heart-Seal (still strictly lifetime deduplicated!).
 */
export function claimLegacyCompanionSeal(rawLedger, charName, realmStr = '凡人') {
  const ledger = normalizeFateLedger(rawLedger, rawLedger?.chatId);
  const cleanName = String(charName || '').trim();
  const canon = normalizeCompanionCanonicalName(cleanName);
  if (!canon) {
    return { ok: false, ledger, reason: '请输入有效的道侣姓名' };
  }
  if (ledger.claimedCompanionNames.includes(canon)) {
    return { ok: false, ledger, reason: `「${cleanName}」的道侣心印已登记，不可重复领取` };
  }
  const orderIndex = ledger.companionSeals.length + 1;
  const cleanRealm = String(realmStr || '凡人').trim() || '凡人';
  const rate = computeCompanionSealSuccessRate(cleanRealm);
  const ticket = {
    id: `seal_${orderIndex}_${canon}`,
    charName: cleanName,
    canonicalName: canon,
    orderIndex,
    snapshotRealm: cleanRealm,
    successRate: rate,
    status: 'pending',
    actionTaken: '',
    resultSummary: '',
    source: 'manual',
    createdAt: Date.now(),
  };
  ledger.companionSeals.push(ticket);
  ledger.claimedCompanionNames.push(canon);
  for (const leg of ledger.legacyBaselineCompanions || []) {
    if (normalizeCompanionCanonicalName(leg.canonicalName || leg.charName) === canon) {
      leg.claimed = true;
    }
  }
  ledger.historyLog.push({
    ts: Date.now(),
    type: 'heart-seal-manual',
    text: `手动补录「${cleanName}」（${cleanRealm}）第 ${orderIndex} 枚道侣心印，成功率 ${rate}%`,
  });
  ledger.updatedAt = Date.now();
  return { ok: true, ledger, seal: ticket };
}

function discardIncompatibleOffer(ledger) {
  if (ledger.difficulty === '困难' && ledger.pendingTripleOffer?.some((c) => c?.isTrue || isTrueFortuneName(c?.name))) {
    ledger.pendingTripleOffer = null;
  }
}

/**
 * Upgrades difficulty strictly upward (`简单 -> 普通 -> 困难`).
 */
export function applyDifficultyUpgrade(rawLedger, targetDifficulty) {
  const ledger = normalizeFateLedger(rawLedger, rawLedger?.chatId);
  const next = normalizeDifficultyTier(targetDifficulty);
  if (!canUpgradeDifficulty(ledger.difficulty, next)) {
    return {
      ok: false,
      ledger,
      reason: `当前已为「${ledger.difficulty}」难度，仅允许向更高难度单向升阶`,
    };
  }
  const prev = ledger.difficulty;
  ledger.difficulty = next;
  ledger.difficultyUpgraded = true;
  discardIncompatibleOffer(ledger);
  ledger.historyLog.push({
    ts: Date.now(),
    type: 'difficulty-upgrade',
    text: `天道难度由「${prev}」单向升阶至「${next}」`,
  });
  ledger.updatedAt = Date.now();
  return { ok: true, ledger, prevDifficulty: prev, difficulty: next };
}

/**
 * Toggles whether heavy-ero fortunes (`heavy_general` / `heavy_female`, gender-purified) are eligible
 * in the regular breakthrough pool. Deliberately keeps any existing `pendingTripleOffer` intact to prevent free reroll abuse.
 */
export function setIncludeHeavyEroPreference(rawLedger, enabled) {
  const ledger = normalizeFateLedger(rawLedger, rawLedger?.chatId);
  const nextVal = Boolean(enabled);
  ledger.includeHeavyEro = nextVal;
  ledger.updatedAt = Date.now();
  return { ok: true, ledger, includeHeavyEro: nextVal };
}

export function resolveHeroGenderKind(statData) {
  const g = String(safeVal(statData?.主角?.性别) || '').trim();
  if (/女|坤泽|仙子|姑娘|圣女|魔女|师姐|师妹|公主|王妃/.test(g)) return 'female';
  if (/男|乾元|公子|少侠|道子|师兄|师弟|皇子/.test(g)) return 'male';
  return 'unknown';
}

function buildOwnedBaseNameSet(statData) {
  const ownedExact = new Set();
  const ownedBase = new Set();
  const ownedIds = new Set();
  const qMap = safeVal(statData?.主角?.气运);
  const entries = qMap && typeof qMap === 'object' && !Array.isArray(qMap) ? Object.entries(qMap) : [];
  for (const [k, rawVal] of entries) {
    const clean = String(k || '').trim();
    if (!clean || clean.startsWith('$') || isCompanion(clean)) continue;
    ownedExact.add(clean);
    const val = safeVal(rawVal);
    const effect = typeof val === 'string' ? val : String(safeVal(val?.效果 ?? val?.描述) || '').trim();
    const cleanEffect = stripEnhanceMarkersFromEffect(effect);
    const route = identifyFortune({
      name: clean,
      id: typeof val === 'object' ? val?.id || val?.fortuneId || val?.catalogId || val?.目录ID : '',
      poolId: typeof val === 'object' ? val?.poolId || val?.来源池 || val?.来源池ID : '',
      effect: cleanEffect || effect,
    });
    if (route) {
      ownedIds.add(route.id);
      if (route.pairedId) ownedIds.add(route.pairedId);
      if (route.id !== 'dy555_heavy_female_738' && route.id !== 'dy555_normal_213' && route.id !== 'dy555_true_14') {
        ownedBase.add(stripTrueFortunePrefix(route.name));
      }
      continue;
    }
    const legacy = legacyFortuneName(clean);
    if (clean === '淫·吞噬进化') {
      ownedIds.add('dy555_heavy_female_738');
      continue;
    }
    if (clean === '伪·吞噬进化') {
      ownedIds.add('dy555_normal_213');
      ownedIds.add('dy555_true_14');
      continue;
    }
    if (clean === '真·吞噬进化') {
      ownedIds.add('dy555_true_14');
      ownedIds.add('dy555_normal_213');
      continue;
    }
    if (clean === '吞噬进化') {
      if (/物理意义上|交合过的男性对象/.test(cleanEffect)) {
        ownedIds.add('dy555_heavy_female_738');
      } else if (/吞噬万物/.test(cleanEffect)) {
        ownedIds.add('dy555_normal_213');
        ownedIds.add('dy555_true_14');
      } else {
        ownedIds.add('dy555_normal_213');
        ownedIds.add('dy555_heavy_female_738');
      }
      continue;
    }
    ownedExact.add(legacy);
    ownedBase.add(stripTrueFortunePrefix(legacy));
  }
  return { ownedExact, ownedBase, ownedIds };
}

function resolveDrawOutputName(catalogEntry, statData, stContext = null) {
  if (!catalogEntry) return '';
  return uses571(statData, stContext) ? cardFortuneName(catalogEntry) : catalogEntry.name;
}

function cardEffect(entry, modern) {
  if (!entry) return '';
  return modern ? fortuneRoute(entry.id)?.cardText || entry.desc : entry.desc;
}

function strengthenBase(ledger, name, previous, statData) {
  const saved = stripEnhanceMarkersFromEffect(safeVal(previous?.效果));
  const route = identifyFortune({ name, effect: saved });
  const base = ledger.fortuneBaseEffects[name];
  if (uses571(statData) && route) {
    if (base === route.desc || (!base && saved === route.desc)) return route.cardText;
    return base || saved || route.cardText;
  }
  return base || saved || route?.desc || '';
}

/**
 * Builds the purified regular breakthrough draw pool:
 *  - 100% strictly authentic 749 catalog (never includes 20 天·/玖· companions)
 *  - Excludes ALL Heart-Seal special pool fortunes AND their authentic `真·` pairs (e.g. `真·重瞳者`)
 *  - Excludes negative flaws (`NEGATIVE_FORTUNE_RE`)
 *  - Excludes ALL `真·` fortunes at source when `difficulty === '困难'`
 *  - Excludes heavy-ero pools unless `includeHeavyEro === true`
 *  - Strict entry-level gender compatibility (`genderScope` across ero_male / ero_female / ero_neutral / heavy_general / heavy_female)
 *  - Excludes already-owned fortunes (catalog ID + pool-aware `base <-> 真·` + v5.7.1 `伪·/淫·` alias deduplication)
 */
export function getEligibleBreakthroughPool(statData, opts = {}) {
  const diffTier = normalizeDifficultyTier(
    typeof opts === 'string' ? opts : opts?.difficulty || '普通'
  );
  const includeHeavyEro = Boolean(typeof opts === 'object' && opts ? opts.includeHeavyEro : false);
  const gender = resolveHeroGenderKind(statData);
  const { ownedExact, ownedBase, ownedIds } = buildOwnedBaseNameSet(statData);
  const isV571Save = uses571(statData, opts?.stContext);
  const seenIds = new Set();
  const out = [];

  for (const item of CANONICAL_749_FORTUNES) {
    if (seenIds.has(item.id)) continue;
    seenIds.add(item.id);

    // 1) Bidirectional physical isolation of Heart-Seal special pool (incl. 真·重瞳者)
    if (HEART_SEAL_ISOLATED_ALL_NAMES.has(item.name)) continue;

    // 2) Physical ban on innate `真·` fortunes in Hard mode
    if (diffTier === '困难' && item.isTrue) continue;

    // 3) Exclude already owned (exact ID, card alias, legacy name, and non-homonym base<->真·)
    //    On legacy v5.6 saves (unprefixed keys), also prevent drawing a homonym that would overwrite an existing key!
    const v571Name = cardFortuneName(item);
    const outKey = isV571Save ? v571Name : item.name;
    if (ownedIds.has(item.id) || ownedExact.has(v571Name) || ownedExact.has(outKey)) continue;
    if (item.id === 'dy555_heavy_female_738') {
      if (ownedIds.has('dy555_heavy_female_738')) continue;
    } else if (item.id === 'dy555_normal_213' || item.id === 'dy555_true_14') {
      if (ownedIds.has('dy555_normal_213') || ownedIds.has('dy555_true_14') || ownedExact.has('真·吞噬进化')) continue;
    } else if (ownedExact.has(item.name) || ownedBase.has(stripTrueFortunePrefix(item.name))) {
      continue;
    }

    // 4) Heavy-ero toggle gate (default OFF)
    if (!includeHeavyEro && isHeavyEroFortune(item)) continue;

    // 5) Entry-level gender compatibility (prevents male/female cross-leak across ALL ero/heavy pools)
    if (!isFortuneCompatibleWithHeroGender(item, gender)) continue;

    // 6) Purify negative flaws from breakthrough rewards (lazily precomputed once)
    if (getStaticNegativeFlawIds().has(item.id)) continue;

    out.push(item);
  }
  return out;
}

/**
 * Builds the eligible Dao Companion Heart-Seal Special Pool (unowned base special fortunes only).
 */
export function getEligibleHeartSealDrawPool(statData) {
  const gender = resolveHeroGenderKind(statData);
  const { ownedExact, ownedBase, ownedIds } = buildOwnedBaseNameSet(statData);
  const out = [];

  for (const name of HEART_SEAL_SPECIAL_POOL_NAMES) {
    const entry = CANONICAL_749_BY_NAME.get(name);
    if (!entry) continue;
    const v571Name = cardFortuneName(entry);
    if (ownedIds.has(entry.id) || ownedExact.has(name) || ownedExact.has(v571Name) || ownedBase.has(name)) continue;

    if (!HEART_SEAL_UNIVERSAL_INSIGHT_NAMES.has(name)) {
      if (!isFortuneCompatibleWithHeroGender(entry, gender)) continue;
    }
    out.push(entry);
  }
  return out;
}

function pickWeightedFromPool(pool, trueRate, rng) {
  const rate = Number.isFinite(Number(trueRate)) ? Math.max(0, Math.min(1, Number(trueRate))) : 0;
  const trueItems = pool.filter((x) => x.isTrue);
  const normalItems = pool.filter((x) => !x.isTrue);
  let bucket = pool;
  if (rate <= 0) {
    bucket = normalItems;
  } else if (trueItems.length > 0 && normalItems.length > 0) {
    bucket = rng() < rate ? trueItems : normalItems;
  } else if (trueItems.length > 0) {
    bucket = trueItems;
  } else {
    bucket = normalItems;
  }
  if (bucket.length === 0) return null;
  const idx = Math.min(bucket.length - 1, Math.floor(rng() * bucket.length));
  return bucket[idx];
}

/**
 * Builds a standard 4-field MVU `stat_data.主角.气运[name]` entry aligned 1:1 with 《道渊 v5.6》 ZOD schema.
 */
export function buildCanonicalMvuQiyunEntry(catalogEntry) {
  const desc = String(catalogEntry?.desc || '').trim();
  const isActive = /主动|催动|发动|施展|开启|启动|召唤|模拟|签到|选择|商店|抽奖|遥控|停止|强制/.test(
    `${catalogEntry?.name || ''} ${desc}`
  );
  return {
    类型: isActive ? '主动' : '被动',
    效果: desc,
    使用状态: isActive ? '可用' : '常驻',
    压制状态: '正常',
  };
}

/**
 * Records a per-floor Qiyun operation into `ledger.floorQiyunOps[floorKey]`
 * for both `reprocessLatestFloorVariables` protection and `handleFloorRollback` reversal.
 */
export function recordFloorQiyunOperation(ledger, floorKey, prevLedgerCore, delta = {}) {
  if (!floorKey) return;
  if (!ledger.floorQiyunOps || typeof ledger.floorQiyunOps !== 'object') {
    ledger.floorQiyunOps = {};
  }
  let rec = ledger.floorQiyunOps[floorKey];
  if (!rec) {
    rec = {
      floorKey,
      createdAt: Date.now(),
      prevLedgerState: clonePlainSafe(prevLedgerCore),
      addedKeys: [],
      removedMap: {},
      mutatedBeforeMap: {},
      mutatedAfterMap: {},
    };
    ledger.floorQiyunOps[floorKey] = rec;
  }

  for (const [k, origVal] of Object.entries(delta.removedMap || {})) {
    if (!rec.removedMap[k] && !rec.addedKeys.includes(k)) {
      rec.removedMap[k] = clonePlainSafe(origVal);
    }
    delete rec.mutatedAfterMap[k];
    rec.addedKeys = rec.addedKeys.filter((x) => x !== k);
  }

  for (const [k, beforeVal] of Object.entries(delta.mutatedBeforeMap || {})) {
    if (!rec.mutatedBeforeMap[k] && !rec.addedKeys.includes(k)) {
      rec.mutatedBeforeMap[k] = clonePlainSafe(beforeVal);
    }
  }

  for (const [k, afterVal] of Object.entries(delta.mutatedAfterMap || {})) {
    rec.mutatedAfterMap[k] = clonePlainSafe(afterVal);
    delete rec.removedMap[k];
  }

  for (const k of delta.addedKeys || []) {
    if (!rec.addedKeys.includes(k)) {
      rec.addedKeys.push(k);
    }
    delete rec.removedMap[k];
  }

  // Keep floorQiyunOps bounded to 24 recent floor keys
  const keys = Object.keys(ledger.floorQiyunOps);
  if (keys.length > 24) {
    keys
      .sort((a, b) => (ledger.floorQiyunOps[a]?.createdAt || 0) - (ledger.floorQiyunOps[b]?.createdAt || 0))
      .slice(0, keys.length - 24)
      .forEach((oldKey) => {
        delete ledger.floorQiyunOps[oldKey];
      });
  }
}

/**
 * Replays recorded current-floor Qiyun operations idempotently onto `statData.主角.气运`
 * during `reprocessLatestFloorVariables` so freshly drawn/strengthened fortunes are NEVER wiped.
 */
export function applyFloorQiyunOpsToStatData(ledger, statData, floorKey) {
  if (!ledger?.floorQiyunOps || !floorKey || !statData?.主角) {
    return { applied: false, addedCount: 0, removedCount: 0, updatedCount: 0 };
  }
  const rec = ledger.floorQiyunOps[floorKey];
  if (!rec) {
    return { applied: false, addedCount: 0, removedCount: 0, updatedCount: 0 };
  }
  if (!statData.主角.气运 || typeof statData.主角.气运 !== 'object') {
    statData.主角.气运 = {};
  }
  const qMap = statData.主角.气运;
  let removedCount = 0;
  let updatedCount = 0;

  for (const remKey of Object.keys(rec.removedMap || {})) {
    if (remKey in qMap) {
      delete qMap[remKey];
      removedCount += 1;
    }
  }
  for (const [k, afterVal] of Object.entries(rec.mutatedAfterMap || {})) {
    qMap[k] = clonePlainSafe(afterVal);
    updatedCount += 1;
  }
  return {
    applied: true,
    addedCount: (rec.addedKeys || []).length,
    removedCount,
    updatedCount,
  };
}

/**
 * Rolls back `floorQiyunOps` when a floor is deleted (`>= targetFloor`) or swiped to another page.
 * Restores `availableBreakthroughDraws`, `highestClaimedRealmIndex`, `fortuneEnhanceLevels`,
 * `companionSeals`, etc. from the earliest affected snapshot's `prevLedgerState`.
 */
export function rollbackFloorQiyunOps(rawLedger, opts = {}) {
  const ledger = normalizeFateLedger(rawLedger, opts.chatId || rawLedger?.chatId);
  const chatId = String(opts.chatId || ledger.chatId || 'default');
  const targetFloor = Number(opts.targetFloor);
  const hasFloorNum = Number.isFinite(targetFloor);
  const targetSwipeId =
    opts.targetSwipeId !== undefined && opts.targetSwipeId !== null
      ? Number(opts.targetSwipeId)
      : NaN;
  const reason = String(opts.reason || 'delete');

  const opsMap = ledger.floorQiyunOps || {};
  const instantMap = ledger.floorInstantOps || {};
  const matchedEntries = [];
  const matchedInstantKeys = [];

  const matchesFloorFilter = (key) => {
    const parts = key.split('::');
    if (parts.length < 3) return null;
    const [kChat, kFloorStr, kSwipeStr] = parts;
    if (kChat !== chatId) return null;
    const kFloor = Number(kFloorStr);
    const kSwipe = Number(kSwipeStr);
    if (!Number.isFinite(kFloor)) return null;

    let hit = false;
    if (!hasFloorNum) {
      hit = true;
    } else if (reason === 'swipe') {
      if (kFloor > targetFloor) {
        hit = true;
      } else if (kFloor === targetFloor && Number.isFinite(targetSwipeId) && kSwipe !== targetSwipeId) {
        hit = true;
      }
    } else if (kFloor >= targetFloor) {
      hit = true;
    }
    return hit ? { floor: kFloor, swipe: kSwipe } : null;
  };

  for (const [key, rec] of Object.entries(opsMap)) {
    const parsed = matchesFloorFilter(key);
    if (parsed) {
      matchedEntries.push({ key, floor: parsed.floor, swipe: parsed.swipe, rec });
    }
  }

  for (const key of Object.keys(instantMap)) {
    if (matchesFloorFilter(key)) {
      matchedInstantKeys.push(key);
    }
  }

  if (matchedEntries.length === 0 && matchedInstantKeys.length === 0) {
    return {
      rolledBack: false,
      ledger,
      revertedKeys: [],
      revertedInstantKeys: [],
      qiyunRestorePatch: { restoreEntries: {}, removeKeys: [] },
    };
  }

  matchedEntries.sort((a, b) => (a.rec?.createdAt || 0) - (b.rec?.createdAt || 0));
  const earliest = matchedEntries[0] || null;
  const prevState = earliest?.rec?.prevLedgerState || null;

  // Build reverse patch for stat_data.主角.气运 (applied newest -> oldest)
  const restoreEntries = {};
  const removeKeys = new Set();
  for (let i = matchedEntries.length - 1; i >= 0; i -= 1) {
    const rec = matchedEntries[i].rec;
    for (const k of rec.addedKeys || []) {
      removeKeys.add(k);
      delete restoreEntries[k];
    }
    for (const [k, origVal] of Object.entries(rec.mutatedBeforeMap || {})) {
      restoreEntries[k] = clonePlainSafe(origVal);
      removeKeys.delete(k);
    }
    for (const [k, origVal] of Object.entries(rec.removedMap || {})) {
      restoreEntries[k] = clonePlainSafe(origVal);
      removeKeys.delete(k);
    }
  }

  const remainingOps = { ...opsMap };
  for (const item of matchedEntries) {
    delete remainingOps[item.key];
  }

  const remainingInstantOps = { ...instantMap };
  for (const ik of matchedInstantKeys) {
    delete remainingInstantOps[ik];
  }

  const restoredLedger = prevState
    ? createDefaultFateLedger({
        ...prevState,
        // Difficulty belongs to the chat, not the reversible floor operation.
        openingDifficulty: ledger.openingDifficulty,
        openingDifficultyDetected: ledger.openingDifficultyDetected,
        difficulty: ledger.difficulty,
        difficultyUpgraded: ledger.difficultyUpgraded,
        chatId,
        floorQiyunOps: remainingOps,
        floorInstantOps: remainingInstantOps,
        updatedAt: Date.now(),
      })
    : createDefaultFateLedger({
        ...ledger,
        floorQiyunOps: remainingOps,
        floorInstantOps: remainingInstantOps,
        updatedAt: Date.now(),
      });

  if (prevState && ledger.difficultyUpgraded) {
    const upgrades = ledger.historyLog.filter((entry) => entry?.type === 'difficulty-upgrade');
    const prior = restoredLedger.historyLog.filter((entry) => entry?.type !== 'difficulty-upgrade');
    restoredLedger.historyLog = [...prior, ...upgrades].sort((a, b) => a.ts - b.ts).slice(-30);
  }
  discardIncompatibleOffer(restoredLedger);

  return {
    rolledBack: true,
    ledger: restoredLedger,
    revertedKeys: matchedEntries.map((m) => m.key),
    revertedInstantKeys: matchedInstantKeys,
    qiyunRestorePatch: {
      restoreEntries,
      removeKeys: Array.from(removeKeys),
    },
  };
}

/**
 * Prepares a 3-choice offer (or returns locked pending offer) for breakthrough draws.
 * Anti-exploit lock: once generated, `pendingTripleOffer` stays locked until confirmed OR explicitly
 * rerolled via `{ forceReroll: true }` which consumes 1 `availableRerolls` (floor-rollback safe).
 */
export function generateBreakthroughTripleOffer(rawLedger, statData, optsOrRng = Math.random) {
  const opts = typeof optsOrRng === 'function' ? { rng: optsOrRng } : optsOrRng || {};
  const forceReroll = Boolean(opts.forceReroll);
  const floorKey = String(opts.floorKey || '');
  const rng = typeof opts.rng === 'function' ? opts.rng : Math.random;

  const ledger = normalizeFateLedger(rawLedger, rawLedger?.chatId);
  if (ledger.availableBreakthroughDraws <= 0) {
    return { ok: false, ledger, reason: '当前没有剩余突破抽取次数' };
  }

  const hasPending = Array.isArray(ledger.pendingTripleOffer) && ledger.pendingTripleOffer.length > 0;
  if (hasPending && !forceReroll) {
    return {
      ok: true,
      ledger,
      choices: clonePlainSafe(ledger.pendingTripleOffer),
      reusedPending: true,
      rerolled: false,
    };
  }

  const pool = getEligibleBreakthroughPool(statData, {
    difficulty: ledger.difficulty,
    includeHeavyEro: ledger.includeHeavyEro,
  });
  if (pool.length === 0) {
    return { ok: false, ledger, reason: '原卡常规突破气运池已全部集齐' };
  }

  const isConsumingReroll = hasPending && forceReroll;
  if (isConsumingReroll && ledger.availableRerolls <= 0) {
    return { ok: false, ledger, reason: '逆天改命次数已耗尽（每突破一大境额外获赠 1 次）' };
  }

  const prevCore = isConsumingReroll ? snapshotLedgerCoreWithoutOps(ledger) : null;
  const prevNames = new Set(isConsumingReroll ? ledger.pendingTripleOffer.map((c) => c.name) : []);
  const profile = getDifficultyProfile(ledger.difficulty);
  const picks = [];
  const chosenKeys = new Set();
  const currentNames = uses571(statData, opts.stContext);
  const outputKey = (item) => currentNames ? cardFortuneName(item) : item.name;
  const nonDupPool = prevNames.size > 0
    ? pool.filter((x) => !prevNames.has(x.name) && !prevNames.has(cardFortuneName(x)))
    : pool;
  const working = nonDupPool.length >= Math.min(3, pool.length) ? [...nonDupPool] : [...pool];
  const targetCount = Math.min(3, working.length);

  for (let i = 0; i < targetCount; i += 1) {
    const available = working.filter((x) => !chosenKeys.has(outputKey(x)));
    const picked = pickWeightedFromPool(available, profile.trueRate, rng);
    if (!picked) break;
    const outName = outputKey(picked);
    chosenKeys.add(outName);
    picks.push({
      id: picked.id,
      name: outName,
      poolId: picked.poolId,
      poolLabel: picked.poolLabel,
      desc: cardEffect(picked, currentNames),
      isTrue: picked.isTrue,
    });
  }

  if (isConsumingReroll) {
    ledger.availableRerolls = Math.max(0, ledger.availableRerolls - 1);
    ledger.historyLog.push({
      ts: Date.now(),
      type: 'triple-reroll',
      text: `发动「逆天改命」重演三生卜筮（余 ${ledger.availableRerolls} 次改命）`,
    });
    if (ledger.historyLog.length > 30) ledger.historyLog = ledger.historyLog.slice(-30);
  }
  ledger.pendingTripleOffer = picks;
  ledger.updatedAt = Date.now();

  if (isConsumingReroll && prevCore) {
    recordFloorQiyunOperation(ledger, floorKey, prevCore, {});
  }

  return {
    ok: true,
    ledger,
    choices: picks,
    reusedPending: false,
    rerolled: isConsumingReroll,
  };
}

/**
 * Executes a breakthrough draw (either direct single draw OR confirming a pick from pendingTripleOffer).
 * Returns the updated ledger and a `statMutator(draft)` function for atomic MVU write-back.
 */
export function prepareBreakthroughDrawExecution(rawLedger, statData, opts = {}) {
  const {
    chosenName = '',
    floorKey = '',
    rng = Math.random,
  } = opts;

  const ledger = normalizeFateLedger(rawLedger, rawLedger?.chatId);
  if (ledger.availableBreakthroughDraws <= 0) {
    return { ok: false, ledger, reason: '当前没有剩余突破抽取次数' };
  }

  const pending = ledger.pendingTripleOffer;
  if (chosenName && !pending?.some((c) => c?.name === chosenName)) {
    return { ok: false, ledger, reason: '只能领取当前三生命牒中的候选气运' };
  }
  if (!chosenName && pending?.length) {
    return { ok: false, ledger, reason: '三生命牒已锁定，请先择一纳命或逆天改命' };
  }
  const pool = getEligibleBreakthroughPool(statData, {
    difficulty: ledger.difficulty,
    // Changing pool preferences affects future rolls, not an already locked offer.
    includeHeavyEro: ledger.includeHeavyEro || Boolean(chosenName),
  });
  if (pool.length === 0) {
    return { ok: false, ledger, reason: '原卡常规突破气运池已全部集齐' };
  }

  let selected = null;
  let chosenOffer = null;
  if (chosenName) {
    chosenOffer = pending?.find((c) => c?.name === chosenName) || null;
    const matches = pool.filter(item =>
      (!chosenOffer?.id || item.id === chosenOffer.id) &&
      (!chosenOffer?.poolId || item.poolId === chosenOffer.poolId) &&
      (item.name === chosenName || cardFortuneName(item) === chosenName));
    selected = matches.length === 1 ? matches[0] : null;
    if (!selected) {
      return { ok: false, ledger, reason: '所选气运已拥有或不再符合当前突破条件' };
    }
  } else {
    const profile = getDifficultyProfile(ledger.difficulty);
    selected = pickWeightedFromPool(pool, profile.trueRate, rng);
  }

  if (!selected) {
    return { ok: false, ledger, reason: '未能从常规突破池抽到有效气运' };
  }

  const outputName = resolveDrawOutputName(selected, statData, opts.stContext || null);
  if (Object.hasOwn(safeVal(statData?.主角?.气运) || {}, outputName)) {
    return { ok: false, ledger, reason: '同名气运已存在，请核对来源池' };
  }
  const selectedWithOutput = { ...selected, name: outputName, desc: cardEffect(selected, uses571(statData, opts.stContext)) };
  const prevCore = snapshotLedgerCoreWithoutOps(ledger);
  const mvuEntry = buildCanonicalMvuQiyunEntry(selectedWithOutput);

  ledger.availableBreakthroughDraws = Math.max(0, ledger.availableBreakthroughDraws - 1);
  ledger.pendingTripleOffer = null;
  if (!selected.isTrue) {
    ledger.fortuneBaseEffects[outputName] = mvuEntry.效果;
  }
  ledger.historyLog.push({
    ts: Date.now(),
    type: 'breakthrough-draw',
    text: `破境造化抽得${selected.isTrue ? '真·气运' : '气运'}「${outputName}」（剩余 ${ledger.availableBreakthroughDraws} 次）`,
  });
  if (ledger.historyLog.length > 30) ledger.historyLog = ledger.historyLog.slice(-30);
  ledger.updatedAt = Date.now();

  recordFloorQiyunOperation(ledger, floorKey, prevCore, {
    addedKeys: [outputName],
    mutatedAfterMap: { [outputName]: mvuEntry },
  });

  const statMutator = (draft) => {
    if (!draft.主角 || typeof draft.主角 !== 'object') draft.主角 = {};
    if (!draft.主角.气运 || typeof draft.主角.气运 !== 'object') draft.主角.气运 = {};
    draft.主角.气运[outputName] = clonePlainSafe(mvuEntry);
  };

  return {
    ok: true,
    ledger,
    drawnFortune: selectedWithOutput,
    mvuEntry,
    statMutator,
  };
}

/**
 * Executes ordinary breakthrough furnace strengthening (`5%/15% base + 14/28 pity`):
 *  - Strictly blocks `真·` fortunes AND Heart-Seal special pool fortunes as targets.
 *  - Each normal fodder provides `+5%` base rate (`1` pity pull); each `真·` fodder provides `+15%` base rate (`3` pity pulls).
 *  - Small pity (reaching 14 cumulative pulls while < 14): grants `+50%` extra rate on top of fodder base rate (capped at 100%).
 *  - Big pity (reaching 28 cumulative pulls): `100%` guaranteed success.
 *  - On success: upgrades +1 step (or evolves to authentic `真·<name>` at step 3) and resets pity to `0/14`.
 *  - On failure: consumes fodder, preserves target level, and accumulates `furnacePity` toward 14/28 (entering big-pity phase once >= 14).
 */
export function prepareRegularStrengthenExecution(rawLedger, statData, opts = {}) {
  const {
    targetName = '',
    fodderNames = [],
    floorKey = '',
    rng = Math.random,
  } = opts;

  const ledger = normalizeFateLedger(rawLedger, rawLedger?.chatId);
  const qMap = statData?.主角?.气运 && typeof statData.主角.气运 === 'object' ? statData.主角.气运 : {};
  const cleanTarget = String(targetName || '').trim();
  if (isCompanion(cleanTarget)) {
    return { ok: false, ledger, reason: '灵根伴生底牌独立留存，不参与强化、进阶或献祭' };
  }
  if (!cleanTarget || !qMap[cleanTarget]) {
    return { ok: false, ledger, reason: '请先选择一项当前拥有的普通气运作为强化目标' };
  }

  const targetInfo = inspectFortuneStrengthenTarget(cleanTarget, qMap[cleanTarget], ledger, 'regular');
  if (!targetInfo.eligible) {
    return { ok: false, ledger, reason: targetInfo.lockedReason || '该气运当前无法在常规炉鼎强化' };
  }

  const rawFodderList = Array.isArray(fodderNames) ? fodderNames.map((n) => String(n || '').trim()).filter(Boolean) : [];
  if (rawFodderList.some((n) => isCompanion(n))) {
    return { ok: false, ledger, reason: '灵根伴生底牌独立留存，禁止作为献祭耗材' };
  }
  const cleanFodders = Array.from(
    new Set(
      rawFodderList.filter((n) => n && n !== cleanTarget && Boolean(qMap[n]))
    )
  );
  if (cleanFodders.length === 0) {
    return { ok: false, ledger, reason: '请至少勾选 1 项其他气运作为献祭耗材' };
  }

  const prevCore = snapshotLedgerCoreWithoutOps(ledger);
  const preview = computeFodderPullPreview(cleanFodders, {
    pity: ledger.furnacePity,
    guaranteed: ledger.furnaceGuaranteed,
  });

  const roll = Math.floor(rng() * 10000) / 100; // 0.00 .. 99.99
  const succeeded = preview.finalRate >= 100 || roll < preview.finalRate;

  const nextPity = succeeded ? 0 : Math.min(FURNACE_BIG_PITY - 1, preview.projectedPity);
  const nextGuaranteed = !succeeded && nextPity >= FURNACE_SMALL_PITY;
  ledger.furnacePity = nextPity;
  ledger.furnaceGuaranteed = nextGuaranteed;
  ledger.furnaceStreakLoss = 0;

  const removedMap = {};
  for (const fName of cleanFodders) {
    removedMap[fName] = clonePlainSafe(qMap[fName]);
    delete ledger.fortuneEnhanceLevels[fName];
    delete ledger.fortuneBaseEffects[fName];
  }

  const beforeTargetObj = clonePlainSafe(qMap[cleanTarget]);
  const mutatedBeforeMap = {};
  const mutatedAfterMap = {};
  const addedKeys = [];
  let resultFortuneName = cleanTarget;
  let evolvedToTrue = false;
  let newLevel = targetInfo.level;

  if (succeeded) {
    const nextLv = targetInfo.level + 1;
    const truePair = getCanonicalTrueCounterpart(cleanTarget, safeVal(beforeTargetObj?.效果));
    if (truePair && nextLv >= MAX_TRUE_EVOLVE_STEP) {
      evolvedToTrue = true;
      resultFortuneName = truePair.name;
      newLevel = MAX_TRUE_EVOLVE_STEP;
      const evolvedEntry = buildCanonicalMvuQiyunEntry({ ...truePair, desc: cardEffect(truePair, uses571(statData)) });
      removedMap[cleanTarget] = beforeTargetObj;
      addedKeys.push(truePair.name);
      mutatedAfterMap[truePair.name] = evolvedEntry;
      delete ledger.fortuneEnhanceLevels[cleanTarget];
      delete ledger.fortuneBaseEffects[cleanTarget];
    } else {
      newLevel = Math.min(targetInfo.maxLevel, nextLv);
      const baseEff = strengthenBase(ledger, cleanTarget, beforeTargetObj, statData);
      ledger.fortuneBaseEffects[cleanTarget] = baseEff;
      ledger.fortuneEnhanceLevels[cleanTarget] = newLevel;

      const updatedObj = {
        类型: String(safeVal(beforeTargetObj?.类型) || '被动'),
        效果: buildEnhancedEffectText(cleanTarget, baseEff, newLevel),
        使用状态: String(safeVal(beforeTargetObj?.使用状态) || '常驻'),
        压制状态: String(safeVal(beforeTargetObj?.压制状态) || '正常'),
      };
      mutatedBeforeMap[cleanTarget] = beforeTargetObj;
      mutatedAfterMap[cleanTarget] = updatedObj;
    }
  }

  const rateDesc =
    preview.pityTrigger === 'big'
      ? `大保底 100% 必成`
      : preview.pityTrigger === 'small'
        ? `基础 ${preview.baseRate}% + 小保底 50% = ${preview.finalRate}%`
        : `成算 ${preview.finalRate}%`;
  const pityTail = succeeded
    ? `保底水位已重置 0/${FURNACE_SMALL_PITY}`
    : nextGuaranteed
      ? `已入【太一定命】大保底蓄势 ${nextPity}/${FURNACE_BIG_PITY}（满 28 必成）`
      : `当前保底水位 ${nextPity}/${FURNACE_SMALL_PITY}（满 14 小保底 +50%）`;

  const outcomeSummary = succeeded
    ? evolvedToTrue
      ? `淬炼化真成功！「${cleanTarget}」晋升原卡「${resultFortuneName}」（${rateDesc} · 耗 ${cleanFodders.length} 枚祭品 / ${preview.totalPulls} 抽 · ${pityTail}）`
      : `淬炼成功！「${cleanTarget}」升至 +${newLevel}（${rateDesc} · 耗 ${cleanFodders.length} 枚祭品 / ${preview.totalPulls} 抽 · ${pityTail}）`
    : preview.pityTrigger === 'small'
      ? `小保底劫雷走岔（${rateDesc}，掷骰 ${roll.toFixed(1)}）！「${cleanTarget}」保持原状，${pityTail}`
      : `淬炼未成（${rateDesc}，掷骰 ${roll.toFixed(1)}），「${cleanTarget}」保持原状 · 耗 ${cleanFodders.length} 枚祭品 / ${preview.totalPulls} 抽 · ${pityTail}`;

  ledger.historyLog.push({
    ts: Date.now(),
    type: succeeded ? 'strengthen-success' : 'strengthen-fail',
    text: outcomeSummary,
  });
  if (ledger.historyLog.length > 30) ledger.historyLog = ledger.historyLog.slice(-30);
  ledger.updatedAt = Date.now();

  recordFloorQiyunOperation(ledger, floorKey, prevCore, {
    addedKeys,
    removedMap,
    mutatedBeforeMap,
    mutatedAfterMap,
  });

  const statMutator = (draft) => {
    if (!draft.主角 || typeof draft.主角 !== 'object') draft.主角 = {};
    if (!draft.主角.气运 || typeof draft.主角.气运 !== 'object') draft.主角.气运 = {};
    for (const fName of cleanFodders) {
      delete draft.主角.气运[fName];
    }
    if (succeeded) {
      if (evolvedToTrue) {
        delete draft.主角.气运[cleanTarget];
        draft.主角.气运[resultFortuneName] = clonePlainSafe(mutatedAfterMap[resultFortuneName]);
      } else {
        draft.主角.气运[cleanTarget] = clonePlainSafe(mutatedAfterMap[cleanTarget]);
      }
    }
  };

  return {
    ok: true,
    ledger,
    succeeded,
    evolvedToTrue,
    targetName: cleanTarget,
    resultFortuneName,
    newLevel,
    baseRate: preview.baseRate,
    pityBonus: preview.pityBonus,
    rate: preview.finalRate,
    roll,
    pityTrigger: preview.pityTrigger,
    pullsSpent: preview.totalPulls,
    consumedFodders: cleanFodders,
    furnaceState: {
      pity: nextPity,
      smallPity: FURNACE_SMALL_PITY,
      bigPity: FURNACE_BIG_PITY,
      hardPity: FURNACE_SMALL_PITY,
      smallPityBonus: FURNACE_SMALL_PITY_BONUS,
      guaranteed: nextGuaranteed,
      remainToSmallPity: Math.max(0, FURNACE_SMALL_PITY - nextPity),
      remainToBigPity: Math.max(0, FURNACE_BIG_PITY - nextPity),
    },
    summary: outcomeSummary,
    statMutator,
  };
}

/**
 * Executes a Dao Companion Heart-Seal Pool action (mutually exclusive `'draw'` vs `'strengthen'`):
 *  - 1st Heart-Seal (`orderIndex === 1`): ONLY `'draw'` is permitted.
 *  - 2nd+ Heart-Seal (`orderIndex >= 2`): `'draw'` OR `'strengthen'` (mutually exclusive; consuming the seal ticket).
 *  - Probability is strictly computed from the companion's original-card realm (`15%..100%`).
 *  - `'strengthen'` requires ZERO fodder and strictly applies to owned Heart-Seal special pool fortunes.
 */
export function prepareHeartSealExecution(rawLedger, statData, opts = {}) {
  const {
    sealId = '',
    action = 'draw', // 'draw' | 'strengthen'
    targetName = '',
    floorKey = '',
    rng = Math.random,
  } = opts;

  const ledger = normalizeFateLedger(rawLedger, rawLedger?.chatId);
  const sealIdx = sealId
    ? ledger.companionSeals.findIndex((s) => s.id === sealId && s.status === 'pending')
    : ledger.companionSeals.findIndex((s) => s.status === 'pending');

  if (sealIdx < 0) {
    return { ok: false, ledger, reason: '当前暂无待开启的道侣心印机缘' };
  }

  const seal = ledger.companionSeals[sealIdx];
  const act = action === 'strengthen' ? 'strengthen' : 'draw';
  if (act === 'strengthen' && seal.orderIndex < 2) {
    return { ok: false, ledger, reason: '首次道侣心印仅开放专属池抽取，第 2 次起方可选择强化专属气运' };
  }

  // Refresh live realm from stat_data.道侣 if present
  const liveDaolvObj = statData?.道侣?.[seal.charName] || null;
  const effectiveRealm = String(safeVal(liveDaolvObj?.境界) || seal.snapshotRealm || '凡人').trim();
  const successRate = computeCompanionSealSuccessRate(effectiveRealm);

  const qMap = statData?.主角?.气运 && typeof statData.主角.气运 === 'object' ? statData.主角.气运 : {};
  let drawCandidate = null;
  let targetInfo = null;

  if (act === 'draw') {
    const specialPool = getEligibleHeartSealDrawPool(statData);
    if (specialPool.length === 0) {
      return { ok: false, ledger, reason: '道侣心印专属气运池已全部集齐' };
    }
    const pickIdx = Math.min(specialPool.length - 1, Math.floor(rng() * specialPool.length));
    drawCandidate = specialPool[pickIdx];
  } else {
    const cleanTarget = String(targetName || '').trim();
    if (isCompanion(cleanTarget)) {
      return { ok: false, ledger, reason: '灵根伴生底牌独立留存，禁止通过道侣心印强化' };
    }
    if (!cleanTarget || !qMap[cleanTarget]) {
      return { ok: false, ledger, reason: '请选择一项已拥有的道侣心印专属气运进行强化' };
    }
    targetInfo = inspectFortuneStrengthenTarget(cleanTarget, qMap[cleanTarget], ledger, 'heart_seal');
    if (!targetInfo.eligible) {
      return { ok: false, ledger, reason: targetInfo.lockedReason || '该气运无法通过道侣心印强化' };
    }
  }

  const prevCore = snapshotLedgerCoreWithoutOps(ledger);
  const roll = Math.floor(rng() * 10000) / 100;
  const succeeded = roll < successRate;

  const addedKeys = [];
  const removedMap = {};
  const mutatedBeforeMap = {};
  const mutatedAfterMap = {};
  let resultFortuneName = '';
  let evolvedToTrue = false;
  let newLevel = 0;

  if (succeeded) {
    if (act === 'draw' && drawCandidate) {
      const outName = resolveDrawOutputName(drawCandidate, statData, opts.stContext || null);
      resultFortuneName = outName;
      const entry = buildCanonicalMvuQiyunEntry({ ...drawCandidate, name: outName, desc: cardEffect(drawCandidate, uses571(statData)) });
      addedKeys.push(outName);
      mutatedAfterMap[outName] = entry;
      ledger.fortuneBaseEffects[outName] = entry.效果;
    } else if (act === 'strengthen' && targetInfo) {
      const cleanTarget = targetInfo.name;
      const beforeTargetObj = clonePlainSafe(qMap[cleanTarget]);
      const nextLv = targetInfo.level + 1;
      const truePair = getCanonicalTrueCounterpart(cleanTarget, safeVal(beforeTargetObj?.效果));
      if (truePair && nextLv >= MAX_TRUE_EVOLVE_STEP) {
        evolvedToTrue = true;
        resultFortuneName = truePair.name;
        newLevel = MAX_TRUE_EVOLVE_STEP;
        const evolvedEntry = buildCanonicalMvuQiyunEntry({ ...truePair, desc: cardEffect(truePair, uses571(statData)) });
        removedMap[cleanTarget] = beforeTargetObj;
        addedKeys.push(truePair.name);
        mutatedAfterMap[truePair.name] = evolvedEntry;
        delete ledger.fortuneEnhanceLevels[cleanTarget];
        delete ledger.fortuneBaseEffects[cleanTarget];
      } else {
        resultFortuneName = cleanTarget;
        newLevel = nextLv;
        const baseEff = strengthenBase(ledger, cleanTarget, beforeTargetObj, statData);
        ledger.fortuneBaseEffects[cleanTarget] = baseEff;
        ledger.fortuneEnhanceLevels[cleanTarget] = nextLv;
        mutatedBeforeMap[cleanTarget] = beforeTargetObj;
        mutatedAfterMap[cleanTarget] = {
          类型: String(safeVal(beforeTargetObj?.类型) || '被动'),
          效果: buildEnhancedEffectText(cleanTarget, baseEff, nextLv),
          使用状态: String(safeVal(beforeTargetObj?.使用状态) || '常驻'),
          压制状态: String(safeVal(beforeTargetObj?.压制状态) || '正常'),
        };
      }
    }
  }

  const summary =
    act === 'draw'
      ? succeeded
        ? `红鸾心印共鸣成功！「${seal.charName}」（${effectiveRealm}·${successRate}%）赐予专属气运「${resultFortuneName}」`
        : `红鸾心印抽取未中（掷骰 ${roll.toFixed(1)} ≥ ${successRate}%），本次「${seal.charName}」心印机缘已核销`
      : succeeded
        ? evolvedToTrue
          ? `红鸾心印化真成功！「${targetInfo.name}」借「${seal.charName}」之力晋升为原卡「${resultFortuneName}」`
          : `红鸾心印强化成功！「${resultFortuneName}」纯数值升至 +${newLevel}（无视 ΔDC≤${OCULAR_ANTI_SUPPRESSION_DC_BY_LEVEL[newLevel] || 42}）`
        : `红鸾心印强化未中（掷骰 ${roll.toFixed(1)} ≥ ${successRate}%），本次「${seal.charName}」心印机缘已核销`;

  seal.snapshotRealm = effectiveRealm;
  seal.successRate = successRate;
  seal.status = 'used';
  seal.actionTaken = act;
  seal.resultSummary = summary;
  seal.resolvedAt = Date.now();

  ledger.historyLog.push({
    ts: Date.now(),
    type: `heart-seal-${act}-${succeeded ? 'ok' : 'fail'}`,
    text: summary,
  });
  if (ledger.historyLog.length > 30) ledger.historyLog = ledger.historyLog.slice(-30);
  ledger.updatedAt = Date.now();

  recordFloorQiyunOperation(ledger, floorKey, prevCore, {
    addedKeys,
    removedMap,
    mutatedBeforeMap,
    mutatedAfterMap,
  });

  const statMutator = (draft) => {
    if (!succeeded) return;
    if (!draft.主角 || typeof draft.主角 !== 'object') draft.主角 = {};
    if (!draft.主角.气运 || typeof draft.主角.气运 !== 'object') draft.主角.气运 = {};
    for (const remKey of Object.keys(removedMap)) {
      delete draft.主角.气运[remKey];
    }
    for (const [k, v] of Object.entries(mutatedAfterMap)) {
      draft.主角.气运[k] = clonePlainSafe(v);
    }
  };

  return {
    ok: true,
    ledger,
    action: act,
    succeeded,
    evolvedToTrue,
    seal: clonePlainSafe(seal),
    resultFortuneName,
    newLevel,
    rate: successRate,
    roll,
    summary,
    statMutator,
  };
}

/**
 * Helper to prune `extension_settings.fateLedgers` to at most `MAX_PERSISTED_FATE_LEDGERS` recent chats.
 */
export function prunePersistedFateLedgers(ledgersMap) {
  if (!ledgersMap || typeof ledgersMap !== 'object') return {};
  const entries = Object.entries(ledgersMap).filter(([, v]) => v && typeof v === 'object');
  if (entries.length <= MAX_PERSISTED_FATE_LEDGERS) return ledgersMap;
  entries.sort((a, b) => (Number(a[1]?.updatedAt) || 0) - (Number(b[1]?.updatedAt) || 0));
  const keep = entries.slice(entries.length - MAX_PERSISTED_FATE_LEDGERS);
  return Object.fromEntries(keep);
}

function buildFateSummaryCacheKey(ledger, statData, drivingArr) {
  const hero = statData?.主角 && typeof statData.主角 === 'object' ? statData.主角 : {};
  const qMap = hero.气运 && typeof hero.气运 === 'object' ? hero.气运 : {};
  const qParts = Object.entries(qMap).map(([k, v]) =>
    `${k}:${String(safeVal(v?.压制状态) || '')}:${String(safeVal(v?.效果) || '').length}`
  );
  const daolvMap = statData?.道侣 && typeof statData.道侣 === 'object' ? statData.道侣 : {};
  const dParts = Object.entries(daolvMap).map(([k, v]) => `${k}:${String(safeVal(v?.境界) || '')}`);
  const sealSig = (ledger.companionSeals || []).map((s) => `${s.id}:${s.status}:${s.snapshotRealm}`).join(',');
  const legacySig = (ledger.legacyBaselineCompanions || []).map((c) => `${c.canonicalName || c.charName}:${c.claimed}:${c.realm}`).join(',');
  const enhanceSig = Object.entries(ledger.fortuneEnhanceLevels || {}).map(([k, v]) => `${k}=${v}`).join(',');
  const offerSig = ledger.pendingTripleOffer
    ? `${ledger.pendingTripleOffer.id || ''}:${(ledger.pendingTripleOffer.options || []).map((o) => o?.name || '').join(',')}`
    : '';
  return [
    ledger.chatId,
    ledger.updatedAt,
    ledger.difficulty,
    ledger.openingDifficulty,
    ledger.difficultyUpgraded,
    ledger.includeHeavyEro,
    ledger.highestClaimedRealmIndex,
    ledger.availableBreakthroughDraws,
    ledger.availableRerolls,
    ledger.furnacePity,
    offerSig,
    sealSig,
    (ledger.claimedCompanionNames || []).join(','),
    legacySig,
    enhanceSig,
    (ledger.historyLog || []).length,
    String(safeVal(hero.境界) || ''),
    String(safeVal(hero.性别) || ''),
    qParts.join(';'),
    dParts.join(';'),
    drivingArr.join(','),
  ].join('\u001e');
}

/**
 * Builds a complete, UI-ready summary view of the Fate Progression System for HUD / API Bridge.
 */
export function buildFateSummaryView(rawLedger, statData, opts = {}) {
  const ledger = normalizeFateLedger(rawLedger, rawLedger?.chatId);
  const drivingArr = opts.pluginDrivingFortunes instanceof Set
    ? Array.from(opts.pluginDrivingFortunes)
    : Array.isArray(opts.pluginDrivingFortunes)
      ? opts.pluginDrivingFortunes
      : [];
  const memoKey = statData && typeof statData === 'object'
    ? buildFateSummaryCacheKey(ledger, statData, drivingArr)
    : '';
  if (memoKey) {
    const cached = fateSummaryViewMemo.get(statData);
    if (cached && cached.key === memoKey) {
      return {
        ...cached.summary,
        regularTargets: cached.summary.regularTargets.slice(),
        heartSealTargets: cached.summary.heartSealTargets.slice(),
        pendingSeals: cached.summary.pendingSeals.slice(),
        manualClaimCandidates: cached.summary.manualClaimCandidates.slice(),
        historyLog: cached.summary.historyLog.slice(),
        secondedFortunes: cached.summary.secondedFortunes.slice(),
        pluginDrivingFortunes: drivingArr.slice(),
      };
    }
  }

  const hero = statData?.主角 && typeof statData.主角 === 'object' ? statData.主角 : {};
  const realmInfo = parseMajorRealmInfo(hero.境界, { statData });
  const nextRealmIdx = Math.min(CANONICAL_MAJOR_REALMS.length - 1, realmInfo.index + 1);
  const nextRealmName =
    realmInfo.index < CANONICAL_MAJOR_REALMS.length - 1
      ? CANONICAL_MAJOR_REALMS[nextRealmIdx].name
      : '已至极境';
  const nextRealmDraws =
    realmInfo.index < CANONICAL_MAJOR_REALMS.length - 1
      ? computeBreakthroughDrawsForRealm(nextRealmIdx)
      : 0;

  const qMap = hero.气运 && typeof hero.气运 === 'object' ? hero.气运 : {};
  const ownedEntries = Object.entries(qMap).filter(([k]) => k && !k.startsWith('$') && !isCompanion(k));
  const regularTargets = ownedEntries.map(([name, obj]) =>
    inspectFortuneStrengthenTarget(name, obj, ledger, 'regular')
  );
  const heartSealTargets = ownedEntries
    .filter(([name]) => isHeartSealSpecialFortune(name))
    .map(([name, obj]) => inspectFortuneStrengthenTarget(name, obj, ledger, 'heart_seal'));

  const pendingSeals = (ledger.companionSeals || []).filter((s) => s.status === 'pending');
  const unclaimedLegacyCompanions = (ledger.legacyBaselineCompanions || []).filter(
    (c) => !c.claimed && !ledger.claimedCompanionNames.includes(normalizeCompanionCanonicalName(c.canonicalName || c.charName))
  );

  // Also include any current `stat_data.道侣` not yet in claimedCompanionNames (for manual claim picker)
  const daolvMap = statData?.道侣 && typeof statData.道侣 === 'object' ? statData.道侣 : {};
  const manualClaimCandidates = [...unclaimedLegacyCompanions];
  const seenManual = new Set(
    manualClaimCandidates.map((c) => normalizeCompanionCanonicalName(c.canonicalName || c.charName))
  );
  for (const [dName, dObj] of Object.entries(daolvMap)) {
    const canon = normalizeCompanionCanonicalName(dName);
    if (!canon || seenManual.has(canon) || ledger.claimedCompanionNames.includes(canon)) continue;
    seenManual.add(canon);
    manualClaimCandidates.push({
      charName: dName,
      canonicalName: canon,
      realm: String(safeVal(dObj?.境界) || '凡人').trim() || '凡人',
      claimed: false,
    });
  }

  const secondedFortunes = ownedEntries
    .filter(([, obj]) => isFortuneSecondedByZaohua(obj))
    .map(([name]) => name);

  const summary = {
    chatId: ledger.chatId,
    difficulty: ledger.difficulty,
    openingDifficulty: ledger.openingDifficulty,
    difficultyUpgraded: ledger.difficultyUpgraded,
    difficultyProfile: getDifficultyProfile(ledger.difficulty),
    heroGenderKind: resolveHeroGenderKind(statData),
    includeHeavyEro: Boolean(ledger.includeHeavyEro),
    realmInfo,
    nextRealmName,
    nextRealmDraws,
    highestClaimedRealmIndex: ledger.highestClaimedRealmIndex,
    availableBreakthroughDraws: ledger.availableBreakthroughDraws,
    availableRerolls: ledger.availableRerolls,
    pendingTripleOffer: ledger.pendingTripleOffer || null,
    eligibleBreakthroughCount: getEligibleBreakthroughPool(statData, {
      difficulty: ledger.difficulty,
      includeHeavyEro: ledger.includeHeavyEro,
    }).length,
    eligibleHeartSealCount: getEligibleHeartSealDrawPool(statData).length,
    furnaceState: {
      pity: ledger.furnacePity,
      smallPity: FURNACE_SMALL_PITY,
      bigPity: FURNACE_BIG_PITY,
      hardPity: FURNACE_SMALL_PITY,
      smallPityBonus: FURNACE_SMALL_PITY_BONUS,
      guaranteed: ledger.furnacePity >= FURNACE_SMALL_PITY,
      remainToSmallPity: Math.max(0, FURNACE_SMALL_PITY - ledger.furnacePity),
      remainToBigPity: Math.max(0, FURNACE_BIG_PITY - ledger.furnacePity),
    },
    regularTargets,
    heartSealTargets,
    pendingSeals,
    totalSealsCount: (ledger.companionSeals || []).length,
    usedSealsCount: (ledger.companionSeals || []).filter((s) => s.status === 'used').length,
    manualClaimCandidates,
    historyLog: (ledger.historyLog || []).slice(-12).reverse(),
    secondedFortunes,
    pluginDrivingFortunes: drivingArr,
  };
  if (memoKey) {
    fateSummaryViewMemo.set(statData, { key: memoKey, summary });
  }
  return summary;
}

// ============================================================================
// Standardized Instant Reward Router (`grantFortune` / `grantItem` / `grantRewards`)
// + Conservative `auto` Whitelist + Anti-Downgrade + Idempotent `delta` Replay
// ============================================================================

const FURNACE_COMPOUND_STRIP_RE = /炼丹炉|丹炉|丹鼎|药鼎|神农鼎/g;

const BAG_FORCE_CONSUMABLE_RE =
  /丹|药|散|膏|丸|液|露|酒|茶|果|草|花|木|竹|叶|根|芝|参|石|矿|晶|玉髓|灵髓|符|箓|阵旗|卷轴|玉简|残页|残卷|碎片|残片|材料|妖丹|兽核|精血|骨|鳞|羽|丝|砂|粉|心印|令牌|令|钥|匙|礼包|宝箱|盲盒|福袋|储物|乾坤袋|袋|囊|钱|银|金叶子|灵米|食材/;

const MANUAL_COMPLETE_WHITELIST_RE =
  /功法|心法|剑诀|刀诀|枪诀|拳谱|掌法|身法|步法|遁术|宝术|秘术|禁术|瞳术|神通|真经|仙经|帝经|道经|魔功|奇功|秘典|法诀|口诀|呼吸法|观想法|锻体术|炼神术/;

const ARTIFACT_EQUIPPABLE_WHITELIST_RE =
  /飞剑|灵剑|仙剑|神剑|魔剑|宝剑|重剑|长剑|短剑|战刀|宝刀|魔刀|神刀|长枪|战戟|神兵|帝兵|仙器|灵宝|法宝|古宝|法器|灵器|至宝|宝塔|玲珑塔|神钟|东皇钟|宝镜|昆仑镜|阵盘|罗盘|炼丹炉|丹炉|丹鼎|药鼎|器鼎|宝鼎|炼妖壶|宝印|番天印|山河扇|羽扇|神弓|护甲|宝甲|战甲|软甲|道袍|法衣|战衣|仙衣|霞帔|护心镜|护心玉|玉佩|手镯|灵戒|发簪|玉簪|步摇|魂幡|万魂幡|傀儡/;

function clampBoundedPercent(val, fallback = 0) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(100, Math.round(n)));
}

export function parseItemGradeRank(rawText) {
  const s = String(rawText || '').trim();
  if (!s) return 0;
  if (/仙阶|仙品|仙器|帝兵|帝阶|圣阶|圣品|神品|神阶|先天至宝|混沌|太古/.test(s)) return 5;
  if (/天阶|天品|极品|灵宝|镇派/.test(s)) return 4;
  if (/地阶|地品|上品|镇宗|古宝/.test(s)) return 3;
  if (/玄阶|玄品|中品|法宝/.test(s)) return 2;
  if (/黄阶|黄品|下品|灵器|法器/.test(s)) return 1;
  return 0;
}

export function inferCanonicalItemGradeLabel(name, typeText = '', descText = '') {
  const blob = `${name || ''} ${typeText || ''} ${descText || ''}`;
  if (/仙品|仙阶|仙器/.test(blob)) return '仙品';
  if (/圣阶|圣品|帝兵/.test(blob)) return '圣阶';
  if (/天阶|天品/.test(blob)) return '天阶';
  if (/地阶|地品/.test(blob)) return '地阶';
  if (/玄阶|玄品/.test(blob)) return '玄阶';
  if (/黄阶|黄品/.test(blob)) return '黄阶';
  if (/极品/.test(blob)) return '极品';
  if (/上品/.test(blob)) return '上品';
  if (/中品/.test(blob)) return '中品';
  if (/下品/.test(blob)) return '下品';
  return '';
}

export function parseManualStageRank(rawStage) {
  const s = String(rawStage || '').trim();
  if (!s || /未入门|未修|未习|无/.test(s)) return 0;
  if (/化境|返璞归真|大圆满|圆满|登峰造极/.test(s)) return 4;
  if (/大成|精通|炉火纯青/.test(s)) return 3;
  if (/小成|熟练|渐入佳境/.test(s)) return 2;
  if (/初窥门径|入门|略知一二|初成/.test(s)) return 1;
  return 1;
}

/**
 * Conservative `category` router for `grantItem` / `grantRewards`:
 *  - Explicit `'储物袋' | '器物' | '功法'` (and English aliases) honored directly.
 *  - `'auto'` (default) strictly defaults to `'储物袋'`:
 *      1) `count !== 1` -> `'储物袋'`
 *      2) Consumables, pills, herbs, ores, talismans, jade slips, fragments, spirit stones,
 *         Heart-Seals (`心印`), tokens, gift boxes -> 100% `'储物袋'` EVEN IF prefixed with `玄阶/地阶/天阶`!
 *      3) Single complete cultivation manual/art -> `'功法'`
 *      4) Single equippable weapon/artifact/armor/furnace -> `'器物'`
 *      5) Everything else -> `'储物袋'`
 */
export function classifyGrantItemCategory(rawInput) {
  const item =
    typeof rawInput === 'string'
      ? { name: rawInput }
      : rawInput && typeof rawInput === 'object'
        ? rawInput
        : {};
  const explicitCat = String(item.category ?? item.类别 ?? 'auto').trim().toLowerCase();
  if (explicitCat === '灵石' || explicitCat === 'stone' || explicitCat === 'stones') {
    return '灵石';
  }
  if (explicitCat === '储物袋' || explicitCat === 'bag' || explicitCat === 'storage') {
    return '储物袋';
  }
  if (explicitCat === '器物' || explicitCat === 'artifact' || explicitCat === 'equipment') {
    return '器物';
  }
  if (explicitCat === '功法' || explicitCat === 'manual' || explicitCat === 'technique') {
    return '功法';
  }

  const rawCount = item.数量 ?? item.count ?? item.qty ?? 1;
  const numCount = Number(rawCount);
  if (!Number.isFinite(numCount) || numCount !== 1) {
    return '储物袋';
  }

  const name = String(item.name ?? item.名称 ?? '').trim();
  const typeText = String(item.type ?? item.类型 ?? '').trim();
  const primaryBlob = `${name} ${typeText}`.trim();
  const sanitizedConsumableBlob = primaryBlob.replace(FURNACE_COMPOUND_STRIP_RE, '');

  if (BAG_FORCE_CONSUMABLE_RE.test(sanitizedConsumableBlob)) {
    return '储物袋';
  }

  if (
    MANUAL_COMPLETE_WHITELIST_RE.test(primaryBlob) ||
    item.熟练度 !== undefined ||
    item.proficiency !== undefined ||
    item.proficiencyDelta !== undefined ||
    item.熟练度增量 !== undefined
  ) {
    return '功法';
  }

  if (
    ARTIFACT_EQUIPPABLE_WHITELIST_RE.test(primaryBlob) ||
    item.损耗度 !== undefined ||
    item.wear !== undefined
  ) {
    return '器物';
  }

  return '储物袋';
}

/**
 * Records per-floor instant grant operations (`气运` / `储物袋` delta / `器物` / `功法`)
 * into `ledger.floorInstantOps[floorKey]` bounded to 24 recent floor keys.
 */
export function recordFloorInstantOperation(ledger, floorKey, delta = {}) {
  if (!ledger || typeof ledger !== 'object' || !floorKey) return;
  if (!ledger.floorInstantOps || typeof ledger.floorInstantOps !== 'object') {
    ledger.floorInstantOps = {};
  }
  let rec = ledger.floorInstantOps[floorKey];
  if (!rec) {
    rec = {
      floorKey,
      createdAt: Date.now(),
      qiyunRemovedMap: {},
      qiyunAfterMap: {},
      artifactAfterMap: {},
      manualAfterMap: {},
      bagDeltas: {},
      stoneDeltas: {},
    };
    ledger.floorInstantOps[floorKey] = rec;
  }
  if (!rec.stoneDeltas || typeof rec.stoneDeltas !== 'object') {
    rec.stoneDeltas = {};
  }

  for (const [k, origVal] of Object.entries(delta.qiyunRemovedMap || {})) {
    if (!rec.qiyunRemovedMap[k]) {
      rec.qiyunRemovedMap[k] = clonePlainSafe(origVal);
    }
    delete rec.qiyunAfterMap[k];
  }
  for (const [k, afterVal] of Object.entries(delta.qiyunAfterMap || {})) {
    rec.qiyunAfterMap[k] = clonePlainSafe(afterVal);
    delete rec.qiyunRemovedMap[k];
  }
  for (const [k, afterVal] of Object.entries(delta.artifactAfterMap || {})) {
    rec.artifactAfterMap[k] = clonePlainSafe(afterVal);
  }
  for (const [k, afterVal] of Object.entries(delta.manualAfterMap || {})) {
    rec.manualAfterMap[k] = clonePlainSafe(afterVal);
  }
  for (const [itemName, bagPatch] of Object.entries(delta.bagDeltas || {})) {
    if (!itemName || !bagPatch || typeof bagPatch !== 'object') continue;
    const addDelta = Math.round(Number(bagPatch.delta) || 0);
    if (addDelta === 0) continue;
    const prevRec = rec.bagDeltas[itemName];
    const nextNetDelta = (Number(prevRec?.delta) || 0) + addDelta;
    rec.bagDeltas[itemName] = {
      delta: nextNetDelta,
      desc: String(bagPatch.desc || prevRec?.desc || '机缘所得灵物。'),
    };
  }

  for (const [sKey, rawStoneDelta] of Object.entries(delta.stoneDeltas || {})) {
    const canonKey = stoneKey(sKey);
    if (!canonKey) continue;
    const addDelta = Math.trunc(Number(rawStoneDelta) || 0);
    if (addDelta === 0) continue;
    rec.stoneDeltas[canonKey] = (Math.trunc(Number(rec.stoneDeltas[canonKey]) || 0)) + addDelta;
  }

  const keys = Object.keys(ledger.floorInstantOps);
  if (keys.length > 24) {
    keys
      .sort(
        (a, b) =>
          (ledger.floorInstantOps[a]?.createdAt || 0) - (ledger.floorInstantOps[b]?.createdAt || 0)
      )
      .slice(0, keys.length - 24)
      .forEach((oldKey) => {
        delete ledger.floorInstantOps[oldKey];
      });
  }
}

/**
 * Replays recorded current-floor instant grants onto `statData.主角` during `reprocessLatestFloorVariables`:
 *  - `储物袋` uses idempotent `delta` adjustments on top of `parseMessage` output (`fromBaseline: true`),
 *    so clicking「重新处理本层变量」any number of times NEVER double-adds quantities or wipes floor narrative changes!
 *  - `气运` / `器物` / `功法` preserve anti-downgrade invariants if the floor narrative also upgraded them.
 */
export function applyFloorInstantOpsToStatData(ledger, statData, floorKey, opts = {}) {
  if (!ledger?.floorInstantOps || !floorKey || !statData?.主角) {
    return { applied: false, qiyunCount: 0, bagCount: 0, artifactCount: 0, manualCount: 0 };
  }
  const rec = ledger.floorInstantOps[floorKey];
  if (!rec || typeof rec !== 'object') {
    return { applied: false, qiyunCount: 0, bagCount: 0, artifactCount: 0, manualCount: 0 };
  }
  const fromBaseline = opts?.fromBaseline !== false;
  const hero = statData.主角;
  let qiyunCount = 0;
  let bagCount = 0;
  let artifactCount = 0;
  let manualCount = 0;

  // 1) Replay 气运
  if (
    Object.keys(rec.qiyunRemovedMap || {}).length > 0 ||
    Object.keys(rec.qiyunAfterMap || {}).length > 0
  ) {
    if (!hero.气运 || typeof hero.气运 !== 'object') hero.气运 = {};
    for (const remKey of Object.keys(rec.qiyunRemovedMap || {})) {
      if (remKey in hero.气运) {
        delete hero.气运[remKey];
      }
    }
    for (const [qName, qVal] of Object.entries(rec.qiyunAfterMap || {})) {
      if (!isTrueFortuneName(qName)) {
        const truePairName = getCanonicalTrueCounterpart(qName)?.name || `真·${qName}`;
        if (hero.气运[truePairName] || hero.气运[`真・${qName}`]) {
          continue;
        }
      }
      hero.气运[qName] = clonePlainSafe(qVal);
      qiyunCount += 1;
    }
  }

  // 2) Replay 器物 (preserving higher wear/grade if narrative nurtured it further)
  if (Object.keys(rec.artifactAfterMap || {}).length > 0) {
    if (!hero.器物 || typeof hero.器物 !== 'object') hero.器物 = {};
    for (const [aName, aVal] of Object.entries(rec.artifactAfterMap || {})) {
      const existing = hero.器物[aName];
      if (existing && typeof existing === 'object') {
        const exRank = parseItemGradeRank(safeVal(existing.等级));
        const inRank = parseItemGradeRank(safeVal(aVal?.等级));
        if (exRank > inRank) continue;
      }
      hero.器物[aName] = clonePlainSafe(aVal);
      artifactCount += 1;
    }
  }

  // 3) Replay 功法 (preserving higher stage/proficiency if narrative raised it)
  if (Object.keys(rec.manualAfterMap || {}).length > 0) {
    if (!hero.功法 || typeof hero.功法 !== 'object') hero.功法 = {};
    for (const [mName, mVal] of Object.entries(rec.manualAfterMap || {})) {
      const existing = hero.功法[mName];
      if (existing && typeof existing === 'object') {
        const merged = clonePlainSafe(mVal);
        const exStage = String(safeVal(existing.境界) || '');
        const exProf = clampBoundedPercent(safeVal(existing.熟练度), 0);
        if (parseManualStageRank(exStage) > parseManualStageRank(merged.境界)) {
          merged.境界 = exStage;
        }
        if (exProf > clampBoundedPercent(merged.熟练度, 0)) {
          merged.熟练度 = exProf;
        }
        hero.功法[mName] = merged;
      } else {
        hero.功法[mName] = clonePlainSafe(mVal);
      }
      manualCount += 1;
    }
  }

  // 4) Replay 储物袋 via idempotent net `delta`
  if (Object.keys(rec.bagDeltas || {}).length > 0) {
    if (!hero.储物袋 || typeof hero.储物袋 !== 'object') hero.储物袋 = {};
    for (const [itemName, bagPatch] of Object.entries(rec.bagDeltas || {})) {
      const netDelta = Math.round(Number(bagPatch?.delta) || 0);
      if (netDelta === 0) continue;
      const curItem = hero.储物袋[itemName];
      if (fromBaseline) {
        const baseQty = Number(safeVal(curItem?.数量) || 0);
        const nextQty = baseQty + netDelta;
        if (nextQty <= 0) {
          delete hero.储物袋[itemName];
        } else {
          hero.储物袋[itemName] = {
            描述: String(safeVal(curItem?.描述) || bagPatch?.desc || '机缘所得灵物。'),
            数量: nextQty,
          };
        }
        bagCount += 1;
      } else if (!curItem && netDelta > 0) {
        // Non-baseline sandbox guard: ensure granted item exists without double-adding delta
        hero.储物袋[itemName] = {
          描述: String(bagPatch?.desc || '机缘所得灵物。'),
          数量: netDelta,
        };
        bagCount += 1;
      }
    }
  }

  // 5) Replay v5.7.1 主角.灵石 wallet via idempotent net `delta` (never touches 储物袋, preserves VWD tuples, blocks negatives)
  let stoneCount = 0;
  if (Object.keys(rec.stoneDeltas || {}).length > 0 && hasWallet(hero)) {
    for (const [sKey, rawDelta] of Object.entries(rec.stoneDeltas || {})) {
      const netDelta = Math.trunc(Number(rawDelta) || 0);
      if (netDelta === 0) continue;
      if (fromBaseline) {
        const res = applyDualStoneDelta(statData, sKey, netDelta);
        if (res.ok) stoneCount += 1;
      }
    }
  }

  const applied = qiyunCount > 0 || bagCount > 0 || stoneCount > 0 || artifactCount > 0 || manualCount > 0;
  return { applied, qiyunCount, bagCount, stoneCount, artifactCount, manualCount };
}

/**
 * Prepares a single-transaction batch grant of fortunes and/or items (`grantFortune` / `grantItem` / `grantRewards`)
 * with conservative `auto` item routing, 5-field Qiyun schema, anti-downgrade protection, and per-floor delta ledgering.
 */
export function prepareGrantRewardsExecution(rawLedger, statData, batchSpec = {}, opts = {}) {
  const ledger = normalizeFateLedger(rawLedger, rawLedger?.chatId);
  const spec = batchSpec && typeof batchSpec === 'object' ? batchSpec : {};
  const floorKey = String(opts?.floorKey || '').trim();
  const defaultOverwrite = Boolean(opts?.overwrite);

  const rawFortunes = [
    ...(Array.isArray(spec.fortunes) ? spec.fortunes : []),
    ...(spec.fortune !== undefined && spec.fortune !== null ? [spec.fortune] : []),
  ];
  const rawItems = [
    ...(Array.isArray(spec.items) ? spec.items : []),
    ...(spec.item !== undefined && spec.item !== null ? [spec.item] : []),
  ];

  if (rawFortunes.length === 0 && rawItems.length === 0) {
    return {
      ok: false,
      ledger,
      reason: '未提供待发放的气运或物品条目',
      grantedFortunes: [],
      grantedItems: [],
      skipped: [],
    };
  }

  const hero = statData?.主角 && typeof statData.主角 === 'object' ? statData.主角 : {};
  const liveQiyun = clonePlainSafe(hero.气运 && typeof hero.气运 === 'object' ? hero.气运 : {});
  const liveBag = clonePlainSafe(hero.储物袋 && typeof hero.储物袋 === 'object' ? hero.储物袋 : {});
  const liveArtifacts = clonePlainSafe(hero.器物 && typeof hero.器物 === 'object' ? hero.器物 : {});
  const liveManuals = clonePlainSafe(hero.功法 && typeof hero.功法 === 'object' ? hero.功法 : {});

  const grantedFortunes = [];
  const grantedItems = [];
  const skipped = [];

  const instantDelta = {
    qiyunRemovedMap: {},
    qiyunAfterMap: {},
    artifactAfterMap: {},
    manualAfterMap: {},
    bagDeltas: {},
    stoneDeltas: {},
  };
  const walletMode = hasWallet(hero);
  const liveWalletStat = walletMode ? { 主角: clonePlainSafe(hero) } : null;

  // 1. Process Fortunes
  for (const rawF of rawFortunes) {
    const fObj =
      typeof rawF === 'string'
        ? { name: rawF }
        : rawF && typeof rawF === 'object'
          ? rawF
          : null;
    const inputName = String(fObj?.name ?? fObj?.名称 ?? '').trim();
    const catalogHit = identifyFortune({
      name: inputName, id: fObj?.id ?? fObj?.catalogId, poolId: fObj?.poolId ?? fObj?.来源池,
      effect: fObj?.效果 ?? fObj?.desc ?? fObj?.effect,
    });
    if (!catalogHit && namedRoutes(inputName).length) {
      skipped.push({ kind: 'fortune', name: inputName, reason: '气运来源不明或与目录冲突' });
      continue;
    }
    const name = catalogHit ? resolveDrawOutputName(catalogHit, statData, opts.stContext) : inputName;
    if (!name || name.startsWith('$')) {
      skipped.push({ kind: 'fortune', name: name || '(空)', reason: '气运名称无效' });
      continue;
    }
    if (isCompanion(name)) {
      skipped.push({ kind: 'fortune', name, reason: '灵根伴生底牌由原卡独立留存，插件不写入或覆盖' });
      continue;
    }

    const overwrite = fObj?.overwrite !== undefined ? Boolean(fObj.overwrite) : defaultOverwrite;
    const defaultEffect = cardEffect(catalogHit, uses571(statData, opts.stContext));
    const canonicalDefaults = buildCanonicalMvuQiyunEntry({
      name,
      desc: fObj?.desc ?? fObj?.效果 ?? fObj?.effect ?? defaultEffect,
    });

    const explicitEffect = String(
      fObj?.效果 ?? fObj?.desc ?? fObj?.effect ?? defaultEffect
    ).trim();
    const explicitType = String(fObj?.类型 ?? fObj?.type ?? canonicalDefaults.类型).trim();
    const explicitStatus = String(
      fObj?.使用状态 ?? fObj?.status ?? canonicalDefaults.使用状态
    ).trim();
    const explicitSuppression = String(
      fObj?.压制状态 ?? fObj?.suppression ?? '正常'
    ).trim();

    const nextEntry = {
      类型: explicitType || canonicalDefaults.类型,
      效果: explicitEffect || '天道机缘赐福词条。',
      使用状态: explicitStatus || canonicalDefaults.使用状态,
      压制状态: explicitSuppression || '正常',
    };

    if (!overwrite) {
      // 1a) Skip base mortal fortune if protagonist already owns its `真·` counterpart
      if (!isTrueFortuneName(name)) {
        const truePair = getCanonicalTrueCounterpart(name, nextEntry.效果);
        const trueName = truePair?.name || '';
        if (trueName && (liveQiyun[trueName] || liveQiyun[trueName.replace(/^真·/, '真・')])) {
          skipped.push({
            kind: 'fortune',
            name,
            reason: `已拥有上位「${liveQiyun[trueName] ? trueName : trueName.replace(/^真·/, '真・')}」，防降级自动跳过`,
          });
          continue;
        }
      }

      // 1b) Protect already owned higher-level tempered or active same-name fortune
      const existingF = liveQiyun[name];
      if (existingF && typeof existingF === 'object') {
        const existingEff = String(safeVal(existingF.效果) || '').trim();
        const existingLv = readFortuneEnhanceLevel(name, existingEff, ledger);
        const incomingLv = readFortuneEnhanceLevel(name, nextEntry.效果, null);
        if (existingLv > incomingLv) {
          skipped.push({
            kind: 'fortune',
            name,
            reason: `已拥有更高淬炼层数（+${existingLv}）的同名气运，防降级保留原词条`,
          });
          continue;
        }
        if (existingLv === incomingLv && existingEff) {
          skipped.push({
            kind: 'fortune',
            name,
            reason: '已拥有同名气运，保持现有词条状态不变',
          });
          continue;
        }
      }
    }

    let upgradedFromBase = '';
    if (isTrueFortuneName(name) && opts?.keepMortalOnTrue !== true) {
      const baseName = stripTrueFortunePrefix(name);
      const candidates = baseName === '吞噬进化'
        ? ['伪·吞噬进化', '吞噬进化']
        : [baseName, `伪·${baseName}`, `淫·${baseName}`];
      for (const cand of candidates) {
        if (!cand || cand === name || !liveQiyun[cand]) continue;
        if (cand === '吞噬进化' && !getCanonicalTrueCounterpart(cand, safeVal(liveQiyun[cand]?.效果))) continue;
        instantDelta.qiyunRemovedMap[cand] = clonePlainSafe(liveQiyun[cand]);
        delete liveQiyun[cand];
        delete ledger.fortuneEnhanceLevels[cand];
        delete ledger.fortuneBaseEffects[cand];
        upgradedFromBase = cand;
        break;
      }
    }

    liveQiyun[name] = clonePlainSafe(nextEntry);
    instantDelta.qiyunAfterMap[name] = clonePlainSafe(nextEntry);
    if (!isTrueFortuneName(name)) {
      const cleanBaseEff = stripEnhanceMarkersFromEffect(nextEntry.效果);
      if (cleanBaseEff && !ledger.fortuneBaseEffects[name]) {
        ledger.fortuneBaseEffects[name] = cleanBaseEff;
      }
    }
    grantedFortunes.push({
      name,
      entry: clonePlainSafe(nextEntry),
      upgradedFromBase: upgradedFromBase || undefined,
    });
  }

  // 2. Process Items
  for (const rawIt of rawItems) {
    const itObj =
      typeof rawIt === 'string'
        ? { name: rawIt, count: 1 }
        : rawIt && typeof rawIt === 'object'
          ? rawIt
          : null;
    const name = String(itObj?.name ?? itObj?.名称 ?? '').trim();
    if (!name || name.startsWith('$')) {
      skipped.push({ kind: 'item', name: name || '(空)', reason: '物品名称无效' });
      continue;
    }

    const overwrite = itObj?.overwrite !== undefined ? Boolean(itObj.overwrite) : defaultOverwrite;
    const category = classifyGrantItemCategory(itObj);
    const canonStone = stoneKey(name);

    if (canonStone && (category === '灵石' || category === '储物袋') && walletMode) {
      const rawDelta = itObj?.数量 ?? itObj?.count ?? itObj?.qty ?? 1;
      const deltaCount = Math.trunc(Number(rawDelta));
      if (!Number.isSafeInteger(deltaCount) || deltaCount === 0) {
        skipped.push({ kind: 'item', name: canonStone, reason: '灵石数量增量无效或为 0' });
        continue;
      }
      const applied = applyDualStoneDelta(liveWalletStat, canonStone, deltaCount);
      if (!applied.ok) {
        skipped.push({ kind: 'item', name: canonStone, reason: applied.reason || '灵石余额不足或账户异常' });
        continue;
      }
      instantDelta.stoneDeltas[canonStone] = (instantDelta.stoneDeltas[canonStone] || 0) + deltaCount;
      grantedItems.push({
        name: canonStone,
        category: '灵石',
        countDelta: deltaCount,
        totalCount: applied.after,
        entry: applied.after,
      });
      continue;
    }

    if (category === '储物袋' || category === '灵石') {
      const rawDelta = itObj?.数量 ?? itObj?.count ?? itObj?.qty ?? 1;
      const deltaCount = Math.round(Number(rawDelta));
      if (!Number.isFinite(deltaCount) || deltaCount === 0) {
        skipped.push({ kind: 'item', name, reason: '储物袋物品数量增量为 0' });
        continue;
      }
      const targetBagKey = canonStone && canonStone === '仙灵石' && !(name in liveBag) && ('仙石' in liveBag)
        ? '仙石'
        : name;
      const prevItem = liveBag[targetBagKey];
      const prevQty = Number(safeVal(prevItem?.数量) || 0);
      const nextQty = prevQty + deltaCount;
      if (canonStone && nextQty < 0) {
        skipped.push({ kind: 'item', name: targetBagKey, reason: `${targetBagKey}余额不足` });
        continue;
      }
      const desc =
        String(itObj?.描述 ?? itObj?.desc ?? safeVal(prevItem?.描述) ?? '').trim() ||
        '机缘所得灵物。';

      if (nextQty <= 0) {
        delete liveBag[targetBagKey];
      } else {
        liveBag[targetBagKey] = { 描述: desc, 数量: nextQty };
      }

      const prevRecorded = instantDelta.bagDeltas[targetBagKey];
      instantDelta.bagDeltas[targetBagKey] = {
        delta: (Number(prevRecorded?.delta) || 0) + deltaCount,
        desc,
      };
      grantedItems.push({
        name: targetBagKey,
        category: '储物袋',
        countDelta: deltaCount,
        totalCount: Math.max(0, nextQty),
        entry: nextQty > 0 ? clonePlainSafe(liveBag[targetBagKey]) : null,
      });
      continue;
    }

    if (category === '器物') {
      const existingArt = liveArtifacts[name];
      const rawType = String(itObj?.类型 ?? itObj?.type ?? '').trim();
      const rawDesc = String(itObj?.描述 ?? itObj?.desc ?? '').trim();
      const inferredGrade = inferCanonicalItemGradeLabel(name, rawType, rawDesc);
      const incomingGrade = String(
        itObj?.等级 ?? itObj?.品阶 ?? itObj?.grade ?? inferredGrade ?? '玄阶'
      ).trim() || '玄阶';
      const incomingType = rawType || '法宝';
      const incomingWear = clampBoundedPercent(itObj?.损耗度 ?? itObj?.wear ?? 0, 0);
      const incomingStatus = String(itObj?.状态 ?? itObj?.status ?? '正常').trim() || '正常';
      const incomingDesc = rawDesc || '天道机缘所得护道器物。';

      let finalArt = {
        等级: incomingGrade,
        类型: incomingType,
        损耗度: incomingWear,
        状态: incomingStatus,
        描述: incomingDesc,
      };

      if (existingArt && typeof existingArt === 'object' && !overwrite) {
        const exGrade = String(
          safeVal(existingArt.等级) || safeVal(existingArt.品阶) || '玄阶'
        ).trim();
        const exType = String(safeVal(existingArt.类型) || '法宝').trim();
        const exWear = clampBoundedPercent(safeVal(existingArt.损耗度), 0);
        const exStatus = String(safeVal(existingArt.状态) || '正常').trim();
        const exDesc = String(safeVal(existingArt.描述) || '').trim();

        const inGradeRank = parseItemGradeRank(incomingGrade);
        const exGradeRank = parseItemGradeRank(exGrade);
        const mergedGrade = inGradeRank > exGradeRank ? incomingGrade : exGrade;
        const mergedWear =
          itObj?.wearDelta !== undefined
            ? clampBoundedPercent(exWear + Number(itObj.wearDelta || 0), exWear)
            : Math.min(exWear, incomingWear);
        const exDamaged = /损毁|破碎|封印|失效|损坏|报废/.test(exStatus);
        const inDamaged = /损毁|破碎|封印|失效|损坏|报废/.test(incomingStatus);
        const mergedStatus = exDamaged && !inDamaged ? incomingStatus : exStatus;
        const mergedDesc = inGradeRank > exGradeRank && rawDesc ? rawDesc : exDesc || incomingDesc;
        const mergedType = inGradeRank > exGradeRank && rawType ? rawType : exType || incomingType;

        if (
          mergedGrade === exGrade &&
          mergedWear === exWear &&
          mergedStatus === exStatus &&
          mergedDesc === exDesc &&
          mergedType === exType
        ) {
          skipped.push({
            kind: 'item',
            name,
            reason: `已拥有同阶或更高阶器物「${name}」（${exGrade}），防降级保留原器物`,
          });
          continue;
        }
        finalArt = {
          等级: mergedGrade,
          类型: mergedType,
          损耗度: mergedWear,
          状态: mergedStatus,
          描述: mergedDesc,
        };
      }

      liveArtifacts[name] = clonePlainSafe(finalArt);
      instantDelta.artifactAfterMap[name] = clonePlainSafe(finalArt);
      grantedItems.push({
        name,
        category: '器物',
        countDelta: 1,
        entry: clonePlainSafe(finalArt),
      });
      continue;
    }

    // category === '功法'
    const existingMan = liveManuals[name];
    const rawType = String(itObj?.类型 ?? itObj?.type ?? '').trim();
    const rawGrade = String(itObj?.品阶 ?? itObj?.等级 ?? itObj?.grade ?? '').trim();
    const rawDesc = String(itObj?.描述 ?? itObj?.desc ?? '').trim();
    const inferredGrade = inferCanonicalItemGradeLabel(name, rawType, rawGrade, rawDesc) || '玄阶';
    const incomingType =
      rawType ||
      (rawGrade ? (rawGrade.includes('功法') ? rawGrade : `${rawGrade}功法`) : `${inferredGrade}功法`);
    const incomingStage = String(
      itObj?.境界 ?? itObj?.层数 ?? itObj?.stage ?? '初窥门径'
    ).trim() || '初窥门径';
    const incomingProf = clampBoundedPercent(itObj?.熟练度 ?? itObj?.proficiency ?? 0, 0);
    const profDelta = Number(itObj?.proficiencyDelta ?? itObj?.熟练度增量 ?? 0);
    const incomingDesc = rawDesc || '天道机缘所得功法秘籍。';

    let finalManual = {
      类型: incomingType,
      境界: incomingStage,
      熟练度:
        Number.isFinite(profDelta) && profDelta !== 0
          ? clampBoundedPercent(incomingProf + profDelta, 0)
          : incomingProf,
      描述: incomingDesc,
    };

    if (existingMan && typeof existingMan === 'object' && !overwrite) {
      const exType = String(
        safeVal(existingMan.类型) || safeVal(existingMan.品阶) || incomingType
      ).trim();
      const exStage = String(
        safeVal(existingMan.境界) || safeVal(existingMan.层数) || '初窥门径'
      ).trim();
      const exProf = clampBoundedPercent(safeVal(existingMan.熟练度), 0);
      const exDesc = String(safeVal(existingMan.描述) || '').trim();

      const inGradeRank = parseItemGradeRank(incomingType);
      const exGradeRank = parseItemGradeRank(exType);
      const mergedType = inGradeRank > exGradeRank ? incomingType : exType;
      const mergedStage =
        parseManualStageRank(incomingStage) > parseManualStageRank(exStage)
          ? incomingStage
          : exStage;
      const mergedProf =
        Number.isFinite(profDelta) && profDelta !== 0
          ? clampBoundedPercent(exProf + profDelta, exProf)
          : Math.max(exProf, incomingProf);
      const mergedDesc = inGradeRank > exGradeRank && rawDesc ? rawDesc : exDesc || incomingDesc;

      if (
        mergedType === exType &&
        mergedStage === exStage &&
        mergedProf === exProf &&
        mergedDesc === exDesc
      ) {
        skipped.push({
          kind: 'item',
          name,
          reason: `已修习同名功法「${name}」（${exStage}·熟练度${exProf}），防降级保留原进度`,
        });
        continue;
      }

      finalManual = {
        类型: mergedType,
        境界: mergedStage,
        熟练度: mergedProf,
        描述: mergedDesc,
      };
    }

    liveManuals[name] = clonePlainSafe(finalManual);
    instantDelta.manualAfterMap[name] = clonePlainSafe(finalManual);
    grantedItems.push({
      name,
      category: '功法',
      countDelta: 1,
      entry: clonePlainSafe(finalManual),
    });
  }

  const hasChanges = grantedFortunes.length > 0 || grantedItems.length > 0;
  if (!hasChanges) {
    const firstSkipReason = skipped[0]?.reason || '无可变更条目';
    return {
      ok: true,
      noop: true,
      ledger,
      grantedFortunes: [],
      grantedItems: [],
      skipped,
      summary: firstSkipReason,
      statMutator: null,
    };
  }

  if (floorKey) {
    recordFloorInstantOperation(ledger, floorKey, instantDelta);
  }

  const summaryParts = [];
  if (grantedFortunes.length > 0) {
    summaryParts.push(`气运：${grantedFortunes.map((f) => f.name).join('、')}`);
  }
  if (grantedItems.length > 0) {
    summaryParts.push(
      `物品：${grantedItems
        .map((it) =>
          it.category === '储物袋'
            ? `${it.name}${it.countDelta >= 0 ? `×${it.countDelta}` : `${it.countDelta}`}`
            : `${it.name}[${it.category}]`
        )
        .join('、')}`
    );
  }
  const summary = `已即时同步入栏（${summaryParts.join('；')}）`;

  ledger.historyLog.push({
    ts: Date.now(),
    type: 'instant-grant',
    text: summary,
  });
  if (ledger.historyLog.length > 30) ledger.historyLog = ledger.historyLog.slice(-30);
  ledger.updatedAt = Date.now();

  const statMutator = (draft) => {
    if (!draft.主角 || typeof draft.主角 !== 'object') draft.主角 = {};

    if (
      Object.keys(instantDelta.qiyunRemovedMap).length > 0 ||
      Object.keys(instantDelta.qiyunAfterMap).length > 0
    ) {
      if (!draft.主角.气运 || typeof draft.主角.气运 !== 'object') draft.主角.气运 = {};
      for (const remKey of Object.keys(instantDelta.qiyunRemovedMap)) {
        delete draft.主角.气运[remKey];
      }
      for (const [qKey, qVal] of Object.entries(instantDelta.qiyunAfterMap)) {
        draft.主角.气运[qKey] = clonePlainSafe(qVal);
      }
    }

    if (Object.keys(instantDelta.stoneDeltas).length > 0) {
      for (const [sKey, sDelta] of Object.entries(instantDelta.stoneDeltas)) {
        const res = applyDualStoneDelta(draft, sKey, sDelta);
        if (!res.ok) {
          throw new Error(res.reason || '灵石账户写入失败');
        }
      }
    }

    if (Object.keys(instantDelta.bagDeltas).length > 0) {
      if (!draft.主角.储物袋 || typeof draft.主角.储物袋 !== 'object') draft.主角.储物袋 = {};
      for (const [bName, bPatch] of Object.entries(instantDelta.bagDeltas)) {
        const cur = draft.主角.储物袋[bName];
        const prevQty = Number(safeVal(cur?.数量) || 0);
        const nextQty = prevQty + Math.round(Number(bPatch.delta) || 0);
        if (nextQty <= 0) {
          delete draft.主角.储物袋[bName];
        } else {
          draft.主角.储物袋[bName] = {
            描述: String(bPatch.desc || safeVal(cur?.描述) || '机缘所得灵物。'),
            数量: nextQty,
          };
        }
      }
    }

    if (Object.keys(instantDelta.artifactAfterMap).length > 0) {
      if (!draft.主角.器物 || typeof draft.主角.器物 !== 'object') draft.主角.器物 = {};
      for (const [aKey, aVal] of Object.entries(instantDelta.artifactAfterMap)) {
        draft.主角.器物[aKey] = clonePlainSafe(aVal);
      }
    }

    if (Object.keys(instantDelta.manualAfterMap).length > 0) {
      if (!draft.主角.功法 || typeof draft.主角.功法 !== 'object') draft.主角.功法 = {};
      for (const [mKey, mVal] of Object.entries(instantDelta.manualAfterMap)) {
        draft.主角.功法[mKey] = clonePlainSafe(mVal);
      }
    }
  };

  return {
    ok: true,
    noop: false,
    ledger,
    grantedFortunes,
    grantedItems,
    skipped,
    summary,
    statMutator,
  };
}

export {
  CANONICAL_749_BY_NAME,
  CANONICAL_749_FORTUNES,
  CANONICAL_TRUE_PAIR_MAP,
  HEART_SEAL_ISOLATED_ALL_NAMES,
  HEART_SEAL_SPECIAL_POOL_NAMES,
  getCanonicalTrueCounterpart,
  isHeartSealSpecialFortune,
  isTrueFortuneName,
  lookupCanonical749Fortune,
  stripTrueFortunePrefix,
};
