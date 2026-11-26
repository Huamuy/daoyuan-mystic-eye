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
  isQiyunItemSuppressed,
  resolveFortuneVisionDomains,
  resolveUserSystemSpec,
} from '../modules/fortuneUiRegistry.js';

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

/**
 * Pure S0 helper: computes real aggregate DC bonuses, multipliers, and cultivation speed.
 */
export function computeRealHeroBonuses(heroRealm, qiyunMap) {
  const baseDc = parseRealDcNumber(heroRealm) ?? 0;
  let bonusDc = 0;
  let maxMultiplier = 1;
  let cultivationPct = 0;
  let ignoreSuppression = false;
  let crossRealmDelta = 0;
  let activeCount = 0;

  const entries = qiyunMap && typeof qiyunMap === 'object' ? Object.entries(qiyunMap) : [];
  for (const [qName, qVal] of entries) {
    if (!qName || qName.startsWith('$')) continue;
    if (isQiyunItemSuppressed(qVal)) continue;
    activeCount += 1;

    const eff = String(safeVal(qVal?.效果) || '');
    if (qName.startsWith('真·') || /无视.{0,6}(?:境界|位格|压制|ΔDC)/.test(eff)) {
      ignoreSuppression = true;
    }
    const deltaHit = eff.match(/ΔDC\s*[≤<=]\s*(\d+)/i);
    if (deltaHit) {
      crossRealmDelta = Math.max(crossRealmDelta, Number(deltaHit[1]) || 0);
    }

    const dcPlus = eff.match(/检定[^。；\n]{0,10}?DC\s*\+\s*(\d+)/i);
    const dcReduce = eff.match(/(?:我方|自身|洞察|破防|交涉|魅惑|神魂|任务|鉴定|寻宝|截胡)?[^。；\n]{0,8}?检定[^。；\n]{0,8}?DC\s*[-−]\s*(\d+)/i);
    if (dcPlus) {
      bonusDc += Number(dcPlus[1]) || 0;
    } else if (dcReduce && !/对方定力.{0,6}DC\s*[-−]/.test(eff)) {
      bonusDc += Number(dcReduce[1]) || 0;
    }

    const multMatches = eff.matchAll(/[×x]\s*(\d+(?:\.\d+)?)/gi);
    for (const m of multMatches) {
      const mv = Number(m[1]);
      if (Number.isFinite(mv) && mv > maxMultiplier && mv <= 10000) {
        maxMultiplier = mv;
      }
    }
    if (/万倍/.test(eff)) maxMultiplier = Math.max(maxMultiplier, 10000);
    else if (/百倍/.test(eff)) maxMultiplier = Math.max(maxMultiplier, 100);
    else if (/十倍/.test(eff)) maxMultiplier = Math.max(maxMultiplier, 10);

    const cultHit = eff.match(/(?:修炼|参悟|反哺|效率|增速)[^。；\n]{0,8}?\+\s*(\d+)%/);
    if (cultHit) {
      cultivationPct += Number(cultHit[1]) || 0;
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
 * Pure S0 helper: splits real fortune effect description into clean clauses.
 */
export function extractRealFortuneClauses(rawEffect) {
  const cleaned = String(safeVal(rawEffect) || '').trim();
  if (!cleaned) {
    return { clauses: ['道韵内敛，随宿主本源运转生效'], explicitTags: [] };
  }
  const clauses = cleaned
    .split(/[；;\n。]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const explicitTags = [];
  const tagPatterns = [
    /DC\s*[+−-]\s*\d+/gi,
    /ΔDC\s*[≤>=<]+\s*\d+/gi,
    /[×x]\s*\d+(?:\.\d+)?\s*倍?/gi,
    /(?:十倍|百倍|千倍|万倍)/g,
    /[+−-]\s*\d+%/g,
  ];
  for (const re of tagPatterns) {
    for (const hit of cleaned.matchAll(re)) {
      const token = hit[0].replace(/\s+/g, '');
      if (token && !explicitTags.includes(token) && explicitTags.length < 4) {
        explicitTags.push(token);
      }
    }
  }

  return {
    clauses: clauses.length > 0 ? clauses : [cleaned],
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

/**
 * Parses `<MysticEyeData>{...}</MysticEyeData>` (and alias tags `<mystic_eye_data>` / `<daoyuan_qiyun>`,
 * including unclosed streaming tails) with loose JSON repair & rescue.
 * @param {string} rawText
 * @returns {{ 在场: Record<string, any>, 气运补全: Record<string, string>, ext_panels: Record<string, any> } | null}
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
  return {
    在场: parsed.在场 && typeof parsed.在场 === 'object' ? parsed.在场 : {},
    气运补全: parsed.气运补全 && typeof parsed.气运补全 === 'object' ? parsed.气运补全 : {},
    ext_panels:
      parsed.ext_panels && typeof parsed.ext_panels === 'object' && !Array.isArray(parsed.ext_panels)
        ? parsed.ext_panels
        : {},
  };
}

/**
 * Collects sidecar insights up to 60 floors back with Swipe-level caching (`chatItem.extra.nyp_mystic_eye`).
 * @param {any[]} chatArr
 * @param {number} maxIdx
 * @param {number} [lookbackDepth]
 */
export function collectRecentCharacterSidecars(chatArr, maxIdx, lookbackDepth = 60) {
  if (!Array.isArray(chatArr) || chatArr.length === 0) {
    return { 在场: {}, 气运补全: {}, ext_panels: {}, latestFloorNames: [] };
  }
  const safeMax = Math.max(0, Math.min(chatArr.length - 1, Number(maxIdx)));
  const minScan = Math.max(0, safeMax - Math.max(1, lookbackDepth));

  const mergedPresent = {};
  const mergedBackfill = {};
  const mergedExtPanels = {};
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
    const namesHere = Object.keys(parsed.在场 || {});
    if (namesHere.length > 0) latestFloorNames = namesHere;

    for (const [cName, cVal] of Object.entries(parsed.在场 || {})) {
      if (!cVal || typeof cVal !== 'object') continue;
      mergedPresent[cName] = {
        ...(mergedPresent[cName] || {}),
        ...cVal,
      };
    }
    Object.assign(mergedBackfill, parsed.气运补全 || {});
    Object.assign(mergedExtPanels, parsed.ext_panels || {});
  }

  return {
    在场: mergedPresent,
    气运补全: mergedBackfill,
    ext_panels: mergedExtPanels,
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

/**
 * Selects at most `MAX_S2_EXT_PANEL_SLOTS` (3) active S2 dynamic-list system fortunes.
 */
export function selectFocusedS2Fortunes(qiyunMap, focusedFortuneName = '') {
  const entries = qiyunMap && typeof qiyunMap === 'object' ? Object.entries(qiyunMap) : [];
  const candidates = [];

  for (const [qName, qVal] of entries) {
    if (!qName || qName.startsWith('$') || isQiyunItemSuppressed(qVal)) continue;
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

  let hasStarOrbit = false;
  const activeDomains = new Set();
  const missingEffectNames = [];

  for (const [qName, qVal] of Object.entries(qiyunMap)) {
    if (!qName || qName.startsWith('$') || isQiyunItemSuppressed(qVal)) continue;
    if (qName === '好感度显示' || qName === '真·好感度显示') {
      hasStarOrbit = true;
    }
    for (const dom of resolveFortuneVisionDomains(qName, safeVal(qVal?.效果))) {
      activeDomains.add(dom);
    }
    if (!String(safeVal(qVal?.效果) || '').trim()) {
      missingEffectNames.push(qName);
    }
  }

  const s2Focused = selectFocusedS2Fortunes(qiyunMap, opts.focusedSystemFortune || '');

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
 * Synchronizes or clears the SillyTavern extension prompt according to card scope & settings.
 */
export function syncExtensionPromptWithHost(params) {
  const { stContext, tavernHelper, statData, settings, focusedSystemFortune, isExtraAnalysis } =
    params || {};

  const activeOnDaoyuan =
    Boolean(settings?.enabled !== false) &&
    !isExtraAnalysis &&
    isDaoyuanCardActive(stContext, statData);

  const promptText = activeOnDaoyuan
    ? buildS012MysticEyePrompt(statData, { focusedSystemFortune })
    : '';

  if (stContext && typeof stContext.setExtensionPrompt === 'function') {
    stContext.setExtensionPrompt(EXT_PROMPT_ID, promptText, 1, 1);
  } else if (tavernHelper && typeof tavernHelper.injectPrompts === 'function') {
    if (!promptText && typeof tavernHelper.uninjectPrompts === 'function') {
      tavernHelper.uninjectPrompts([EXT_PROMPT_ID]);
    } else if (promptText) {
      tavernHelper.injectPrompts([
        {
          id: EXT_PROMPT_ID,
          position: 'in_chat',
          depth: 1,
          role: 'system',
          content: promptText,
        },
      ]);
    }
  }

  return { activeOnDaoyuan, promptText };
}

/**
 * Non-destructive streaming-safe DOM purifier:
 * hides `<MysticEyeData>` / `<mystic_eye_data>` / `<daoyuan_qiyun>` / `<Daoyuan_MysticEye_Rule>` / legacy `<htmlcontent>`
 * across single-block, multi-paragraph, and unclosed streaming tails while NEVER touching `<StatusPlaceHolderImpl/>` or `<UpdateVariable>`.
 * @param {ParentNode | null | undefined} rootDoc
 */
export function purifyMysticEyeDomNodes(rootDoc) {
  if (!rootDoc || typeof rootDoc.querySelectorAll !== 'function') return;
  const SAFE_HIDE_TAGS = new Set([
    'MYSTICEYEDATA',
    'MYSTIC_EYE_DATA',
    'DAOYUAN_QIYUN',
    'DAOYUAN_MYSTICEYE_RULE',
    'HTMLCONTENT',
  ]);

  rootDoc.querySelectorAll('.mes_text').forEach((mesEl) => {
    let insideOpenSidecar = false;
    Array.from(mesEl.children || []).forEach((child) => {
      const tagUpper = String(child.tagName || '').toUpperCase();
      if (SAFE_HIDE_TAGS.has(tagUpper)) {
        child.style.display = 'none';
        return;
      }
      const txt = String(child.textContent || '').trim();
      if (txt.includes('<UpdateVariable') || txt.includes('<StatusPlaceHolderImpl')) {
        insideOpenSidecar = false;
        return;
      }
      if (insideOpenSidecar) {
        child.style.display = 'none';
        if (/<\/(?:MysticEyeData|mystic_eye_data|daoyuan_qiyun)>/i.test(txt)) {
          insideOpenSidecar = false;
        }
        return;
      }
      if (tagUpper === 'P' || tagUpper === 'PRE' || tagUpper === 'CODE' || tagUpper === 'DIV') {
        if (/^<(?:MysticEyeData|mystic_eye_data|daoyuan_qiyun)(?:[\s>]|$)/i.test(txt)) {
          child.style.display = 'none';
          if (!/<\/(?:MysticEyeData|mystic_eye_data|daoyuan_qiyun)>/i.test(txt)) {
            insideOpenSidecar = true;
          }
        }
      }
    });
  });
}
