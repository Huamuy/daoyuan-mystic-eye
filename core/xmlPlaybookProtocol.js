/**
 * Lightweight XML Scene & Incremental Patch Protocol + Playbook Selector.
 *
 * Pure browser-native ES Module (zero npm/TS/JSX).
 * Strict separation from <UpdateVariable>: <dy_scene> and <dy_patch> never nest inside
 * or mutate <UpdateVariable>. Fortune matching uses authoritative R-ID + routeId + poolId
 * disambiguation from modules/fortuneRoutes.js (never blind name-only matching).
 */
import { FORTUNE_ROUTES, identifyFortune, readHeldFortunes } from '../modules/fortuneRoutes.js';
import { safeVal } from './vwd.js';

export const DEFAULT_PLAYBOOK_CAPS = Object.freeze({
  maxFortuneEntries: 5,
  maxFortuneChars: 1200,
});

export const VALID_LINGXI_FORMS = Object.freeze(['qingling', 'feiyan', 'taichu']);

const VALID_PATCH_OPS = new Set(['add', 'insert', 'remove', 'replace', 'delta', 'move', 'copy', 'test']);

const ROUTE_BY_ID = new Map();
const ROUTE_BY_CASE_ID = new Map();
for (const route of FORTUNE_ROUTES) {
  ROUTE_BY_ID.set(route.id, route);
  ROUTE_BY_CASE_ID.set(route.caseId, route);
}

const UPDATE_VAR_SPLIT_RE = /(<UpdateVariable\b[^>]*>[\s\S]*?<\/UpdateVariable\s*>)/gi;
const DY_SCENE_BLOCK_RE = /<dy_scene(?:\s[^>]*)?>([\s\S]*?)<\/dy_scene\s*>/gi;
const DY_PATCH_BLOCK_RE = /<dy_patch(?:\s[^>]*)?>([\s\S]*?)<\/dy_patch\s*>/gi;
const DY_TAG_DETECT_RE = /<\/?dy_(?:scene|patch)(?=[\s>/]|$)/i;
const ANALYSIS_BLOCK_RE = /<analysis(?:\s[^>]*)?>([\s\S]*?)<\/analysis\s*>/gi;

const LINGXI_TAG_RE = /<lingxi\b((?:"[^"]*"|'[^']*'|[^'">])*?)(?:\/>|>((?:(?!<\/?lingxi\b)[\s\S])*?)<\/lingxi\s*>)/gi;
const QIYUN_FX_TAG_RE = /<qiyun_fx\b((?:"[^"]*"|'[^']*'|[^'">])*?)(?:\/>|>((?:(?!<\/?qiyun_fx\b)[\s\S])*?)<\/qiyun_fx\s*>)/gi;
const CHAR_STATE_TAG_RE = /<char_state\b((?:"[^"]*"|'[^']*'|[^'">])*?)(?:\/>|>((?:(?!<\/?char_state\b)[\s\S])*?)<\/char_state\s*>)/gi;
const ATTR_PAIR_RE = /([a-zA-Z_][a-zA-Z0-9_:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;

function cleanString(value) {
  const unwrapped = safeVal(value);
  return unwrapped == null ? '' : String(unwrapped).trim();
}

function decodeXmlEntities(str) {
  return String(str ?? '')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#39;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&');
}

function unescapeXmlFragment(str) {
  return String(str ?? '')
    .replace(/\\r\\n/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\n')
    .replace(/\\t/g, '\t')
    .replace(/\\"/g, '"')
    .replace(/\\'/g, "'");
}

function parseXmlAttributes(attrSource) {
  const attrs = Object.create(null);
  if (!attrSource) return attrs;
  const normalized = unescapeXmlFragment(attrSource);
  ATTR_PAIR_RE.lastIndex = 0;
  let match;
  while ((match = ATTR_PAIR_RE.exec(normalized)) !== null) {
    const key = match[1].toLowerCase();
    const rawVal = match[2] ?? match[3] ?? match[4] ?? '';
    attrs[key] = decodeXmlEntities(rawVal).trim();
  }
  return attrs;
}

function parseBooleanAttr(rawVal, defaultValue = true) {
  const lower = String(rawVal ?? '').trim().toLowerCase();
  if (!lower) return defaultValue;
  if (lower === 'false' || lower === '0' || lower === 'no' || lower === 'off' || lower === '否') {
    return false;
  }
  if (lower === 'true' || lower === '1' || lower === 'yes' || lower === 'on' || lower === '是') {
    return true;
  }
  return defaultValue;
}

/**
 * Parses all complete `<dy_scene>...</dy_scene>` blocks from raw text.
 * Safely ignores unclosed streaming tags.
 *
 * @param {string} rawText
 * @returns {{
 *   found: boolean,
 *   lingxi: { mood: string, form: string, line: string } | null,
 *   qiyunFx: Array<{ name: string, target: string, id: string, pool: string, text: string }>,
 *   charStates: Array<{ name: string, present: boolean, mood: string, note: string }>
 * }}
 */
export function parseDySceneFromText(rawText) {
  const result = {
    found: false,
    lingxi: null,
    qiyunFx: [],
    charStates: [],
  };
  if (typeof rawText !== 'string' || !rawText) return result;

  DY_SCENE_BLOCK_RE.lastIndex = 0;
  let blockMatch;
  while ((blockMatch = DY_SCENE_BLOCK_RE.exec(rawText)) !== null) {
    result.found = true;
    const body = unescapeXmlFragment(blockMatch[1] || '');

    LINGXI_TAG_RE.lastIndex = 0;
    let lingxiMatch;
    while ((lingxiMatch = LINGXI_TAG_RE.exec(body)) !== null) {
      const attrs = parseXmlAttributes(lingxiMatch[1]);
      const innerText = lingxiMatch[2] != null
        ? decodeXmlEntities(lingxiMatch[2]).trim()
        : '';
      result.lingxi = {
        mood: attrs.mood || '',
        form: attrs.form || '',
        line: innerText || attrs.line || '',
      };
    }

    QIYUN_FX_TAG_RE.lastIndex = 0;
    let fxMatch;
    while ((fxMatch = QIYUN_FX_TAG_RE.exec(body)) !== null) {
      const attrs = parseXmlAttributes(fxMatch[1]);
      const innerText = fxMatch[2] != null
        ? decodeXmlEntities(fxMatch[2]).trim()
        : '';
      result.qiyunFx.push({
        name: attrs.name || '',
        target: attrs.target || '',
        id: attrs.id || attrs.caseid || attrs.routeid || '',
        pool: attrs.pool || attrs.poolid || '',
        text: innerText || attrs.text || '',
      });
    }

    CHAR_STATE_TAG_RE.lastIndex = 0;
    let charMatch;
    while ((charMatch = CHAR_STATE_TAG_RE.exec(body)) !== null) {
      const attrs = parseXmlAttributes(charMatch[1]);
      const innerText = charMatch[2] != null
        ? decodeXmlEntities(charMatch[2]).trim()
        : '';
      result.charStates.push({
        name: attrs.name || '',
        present: parseBooleanAttr(attrs.present, true),
        mood: attrs.mood || '',
        note: attrs.note || innerText || '',
      });
    }
  }

  return result;
}

function stripMarkdownFences(text) {
  let s = String(text ?? '').trim();
  const fenced = s.match(/^```[a-zA-Z0-9_-]*\s*\r?\n?([\s\S]*?)\r?\n?```\s*$/);
  if (fenced) {
    s = fenced[1].trim();
  }
  return s;
}

/**
 * Converts single-quoted JSON strings to double-quoted strings and removes trailing commas
 * before `]` or `}` using a character-level scanner so string contents are never corrupted.
 */
function normalizeRelaxedJson(input) {
  let converted = '';
  let quote = null;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quote) {
      if (ch === '\\') {
        const next = input[i + 1];
        if (next !== undefined) {
          if (quote === "'" && next === "'") {
            converted += "'";
          } else if (quote === "'" && next === '"') {
            converted += '\\"';
          } else {
            converted += ch + next;
          }
          i++;
          continue;
        }
      }
      if (ch === quote) {
        converted += '"';
        quote = null;
        continue;
      }
      if (quote === "'" && ch === '"') {
        converted += '\\"';
        continue;
      }
      if (ch === '\n') {
        converted += '\\n';
        continue;
      }
      if (ch === '\r') {
        converted += '\\r';
        continue;
      }
      converted += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      converted += '"';
    } else {
      converted += ch;
    }
  }

  // Strip trailing commas outside double-quoted strings
  let out = '';
  let inStr = false;
  for (let i = 0; i < converted.length; i++) {
    const ch = converted[i];
    if (inStr) {
      out += ch;
      if (ch === '\\' && i + 1 < converted.length) {
        out += converted[++i];
      } else if (ch === '"') {
        inStr = false;
      }
      continue;
    }
    if (ch === '"') {
      inStr = true;
      out += ch;
      continue;
    }
    if (ch === ',') {
      let j = i + 1;
      while (j < converted.length && /\s/.test(converted[j])) j++;
      if (converted[j] === ']' || converted[j] === '}') {
        continue;
      }
    }
    out += ch;
  }
  return out;
}

function tryJsonParse(text) {
  try {
    return { ok: true, value: JSON.parse(text), error: null };
  } catch (err) {
    return { ok: false, value: null, error: err instanceof Error ? err.message : String(err) };
  }
}

function extractOutermostArraySlice(text) {
  const start = text.indexOf('[');
  const end = text.lastIndexOf(']');
  if (start !== -1 && end > start) {
    return text.slice(start, end + 1);
  }
  return '';
}

function parseTolerantPatchPayload(rawPayload) {
  const warnings = [];
  const cleaned = stripMarkdownFences(rawPayload);
  if (!cleaned) {
    return { ops: [], warnings };
  }

  const candidates = [cleaned];
  if (/\\[nrt"']/.test(cleaned)) {
    const unescaped = stripMarkdownFences(unescapeXmlFragment(cleaned));
    if (unescaped && unescaped !== cleaned) {
      candidates.push(unescaped);
    }
  }

  let parsed = null;
  let lastError = 'Invalid JSON Patch payload';

  for (const candidate of candidates) {
    const direct = tryJsonParse(candidate);
    if (direct.ok) {
      parsed = direct.value;
      break;
    }
    lastError = direct.error;

    const relaxed = tryJsonParse(normalizeRelaxedJson(candidate));
    if (relaxed.ok) {
      parsed = relaxed.value;
      break;
    }
    lastError = relaxed.error;

    const sliced = extractOutermostArraySlice(candidate);
    if (sliced && sliced !== candidate) {
      const slicedDirect = tryJsonParse(sliced);
      if (slicedDirect.ok) {
        parsed = slicedDirect.value;
        break;
      }
      const slicedRelaxed = tryJsonParse(normalizeRelaxedJson(sliced));
      if (slicedRelaxed.ok) {
        parsed = slicedRelaxed.value;
        break;
      }
      lastError = slicedRelaxed.error;
    }
  }

  if (parsed === null) {
    warnings.push(`Failed to parse <dy_patch> JSON: ${lastError}`);
    return { ops: [], warnings };
  }

  let rawOps;
  if (Array.isArray(parsed)) {
    rawOps = parsed;
  } else if (parsed && typeof parsed === 'object' && typeof parsed.op === 'string' && typeof parsed.path === 'string') {
    warnings.push('Wrapped single patch operation object into array');
    rawOps = [parsed];
  } else {
    warnings.push('Expected JSON Patch array inside <dy_patch>');
    return { ops: [], warnings };
  }

  const ops = [];
  for (let i = 0; i < rawOps.length; i++) {
    const item = rawOps[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      warnings.push(`Skipped non-object patch op at index ${i}`);
      continue;
    }
    const op = typeof item.op === 'string' ? item.op.trim().toLowerCase() : '';
    const path = typeof item.path === 'string' ? item.path.trim() : '';
    if (!VALID_PATCH_OPS.has(op)) {
      warnings.push(`Skipped unsupported patch op "${String(item.op ?? '')}" at index ${i}`);
      continue;
    }
    if (path !== '' && !path.startsWith('/')) {
      warnings.push(`Skipped invalid patch path "${path}" at index ${i}`);
      continue;
    }
    if ((op === 'move' || op === 'copy') && (typeof item.from !== 'string' || (item.from !== '' && !item.from.startsWith('/')))) {
      warnings.push(`Skipped "${op}" op missing valid "from" at index ${i}`);
      continue;
    }
    const normalizedOp = { op, path };
    if ('from' in item && typeof item.from === 'string') {
      normalizedOp.from = item.from.trim();
    }
    if ('value' in item) {
      normalizedOp.value = item.value;
    }
    ops.push(normalizedOp);
  }

  return { ops, warnings };
}

/**
 * Parses all complete `<dy_patch>...</dy_patch>` blocks from raw text.
 * Safely ignores unclosed streaming tags.
 *
 * @param {string} rawText
 * @returns {{
 *   found: boolean,
 *   analysis: string,
 *   ops: Array<{ op: string, path: string, value?: any, from?: string }>,
 *   parseWarnings: string[]
 * }}
 */
export function parseDyPatchFromText(rawText) {
  const result = {
    found: false,
    analysis: '',
    ops: [],
    parseWarnings: [],
  };
  if (typeof rawText !== 'string' || !rawText) return result;

  const analyses = [];
  DY_PATCH_BLOCK_RE.lastIndex = 0;
  let blockMatch;
  while ((blockMatch = DY_PATCH_BLOCK_RE.exec(rawText)) !== null) {
    result.found = true;
    const rawBody = blockMatch[1] || '';

    ANALYSIS_BLOCK_RE.lastIndex = 0;
    const withoutAnalysis = rawBody.replace(ANALYSIS_BLOCK_RE, (_full, inner) => {
      const text = decodeXmlEntities(unescapeXmlFragment(inner || '')).trim();
      if (text) analyses.push(text);
      return '';
    });

    const parsed = parseTolerantPatchPayload(withoutAnalysis);
    result.ops.push(...parsed.ops);
    result.parseWarnings.push(...parsed.warnings);
  }

  result.analysis = analyses.join('\n');
  return result;
}

/**
 * Returns true if rawText contains any `<dy_scene` or `<dy_patch` tag (complete or streaming).
 *
 * @param {string} rawText
 * @returns {boolean}
 */
export function hasPlaybookTags(rawText) {
  if (typeof rawText !== 'string' || !rawText) return false;
  return DY_TAG_DETECT_RE.test(rawText);
}

function stripSegmentPlaybookTags(segment) {
  if (!segment || !DY_TAG_DETECT_RE.test(segment)) return segment;
  let cleaned = segment
    .replace(/[ \t]*<dy_scene(?:\s[^>]*)?>[\s\S]*?<\/dy_scene\s*>[ \t]*(?:\r?\n)?/gi, '')
    .replace(/[ \t]*<dy_patch(?:\s[^>]*)?>[\s\S]*?<\/dy_patch\s*>[ \t]*(?:\r?\n)?/gi, '');

  // Strip unclosed trailing streaming <dy_scene ... or <dy_patch ... blocks
  cleaned = cleaned
    .replace(/[ \t]*<dy_scene(?=[\s>/]|$)[\s\S]*$/i, '')
    .replace(/[ \t]*<dy_patch(?=[\s>/]|$)[\s\S]*$/i, '');

  return cleaned;
}

/**
 * Cleanly strips `<dy_scene>...</dy_scene>` and `<dy_patch>...</dy_patch>` blocks
 * (including unclosed trailing streaming tags) without altering surrounding prose
 * or `<UpdateVariable>...</UpdateVariable>`.
 *
 * @param {string} rawText
 * @returns {string}
 */
export function stripPlaybookTagsFromText(rawText) {
  if (typeof rawText !== 'string') return '';
  if (!rawText || !hasPlaybookTags(rawText)) return rawText;

  const parts = rawText.split(UPDATE_VAR_SPLIT_RE);
  for (let i = 0; i < parts.length; i++) {
    // Odd indices are captured `<UpdateVariable>...</UpdateVariable>` segments — keep verbatim!
    if (i % 2 === 1) continue;
    parts[i] = stripSegmentPlaybookTags(parts[i]);
  }

  return parts.join('').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trimEnd();
}

/**
 * Strictly resolves a held fortune record to an authoritative route from `FORTUNE_ROUTES`.
 * Never guesses across colliding pools when ID/pool/effect disambiguation is missing.
 *
 * @param {any} record
 * @returns {object | null}
 */
export function resolveHeldFortuneRoute(record) {
  if (!record || typeof record !== 'object') return null;
  if (record.suppressed === true) return null;

  // If `readHeldFortunes` already attached an authoritative route, trust it (re-verify via catalog map).
  if (record.route && typeof record.route === 'object') {
    const routeId = cleanString(record.route.id);
    const caseId = cleanString(record.route.caseId);
    const poolId = cleanString(record.route.poolId);
    const canonical = (routeId && ROUTE_BY_ID.get(routeId))
      || (caseId && ROUTE_BY_CASE_ID.get(caseId))
      || null;
    if (!canonical) return null;
    if (poolId && canonical.poolId !== poolId) return null;
    return canonical;
  }

  // Explicitly unresolved record from readHeldFortunes -> never fall back to blind name match!
  if ('route' in record && record.route === null) {
    return null;
  }

  const caseId = cleanString(record.caseId);
  const routeId = cleanString(record.routeId || record.id || record.catalogId || record.fortuneId);
  const poolId = cleanString(record.poolId || record.pool);
  const name = cleanString(record.name || record.key);
  const effect = cleanString(record.effect || record.item?.效果 || record.item?.描述);

  if (caseId || routeId) {
    const byCase = caseId ? ROUTE_BY_CASE_ID.get(caseId) : null;
    const byId = routeId ? ROUTE_BY_ID.get(routeId) : null;
    if (caseId && routeId && (!byCase || !byId || byCase.id !== byId.id)) {
      return null;
    }
    const hit = byCase || byId;
    if (!hit) return null;
    if (poolId && hit.poolId !== poolId) return null;
    return hit;
  }

  // Fallback to authoritative `identifyFortune` which ONLY returns a route when hits.length === 1.
  if (name) {
    return identifyFortune({ name, id: routeId, poolId, effect });
  }
  return null;
}

function normalizeActStage(value) {
  const num = Number(safeVal(value));
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, Math.min(5, Math.trunc(num)));
}

function normalizeActiveForm(value) {
  const form = cleanString(value).toLowerCase();
  return VALID_LINGXI_FORMS.includes(form) ? form : 'qingling';
}

function normalizeCapInt(value, fallback, min = 0) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.trunc(num));
}

function matchesFortunePlaybookEntry(entry, route) {
  if (!entry || entry.kind !== 'fortune' || !route) return false;
  const entryPool = cleanString(entry.poolId || entry.pool);
  const entryCaseId = cleanString(entry.caseId);
  const entryRouteId = cleanString(entry.routeId || entry.catalogId);

  // Strict disambiguation: a fortune playbook MUST declare poolId AND (caseId or routeId).
  if (!entryPool || (!entryCaseId && !entryRouteId)) {
    return false;
  }
  if (entryPool !== route.poolId) {
    return false;
  }
  if (entryCaseId && entryCaseId !== route.caseId) {
    return false;
  }
  if (entryRouteId && entryRouteId !== route.id) {
    return false;
  }
  return true;
}

function isEntryPinned(entry, route, pinnedSet) {
  if (!pinnedSet.size) return false;
  const keys = [
    entry.id,
    entry.caseId,
    entry.routeId,
    route.id,
    route.caseId,
    `${route.poolId}:${route.id}`,
    `${route.poolId}:${route.caseId}`,
  ];
  return keys.some(k => k && pinnedSet.has(String(k)));
}

function fortunePriorityTier(route, pinned) {
  if (pinned) return 0;
  if (route.isTrue || route.role === 'main') return 1;
  if (route.duelTag) return 2;
  return 3;
}

function fortuneSubRank(route, entry, inSceneNames) {
  let score = 0;
  if (route.isTrue && route.role === 'main') score += 40;
  else if (route.isTrue) score += 25;
  else if (route.role === 'main') score += 15;
  if (route.duelTag) score += 10;

  if (inSceneNames.length > 0) {
    const body = `${entry.title || ''} ${entry.content || ''} ${(entry.tags || []).join(' ')}`;
    if (inSceneNames.some(n => n && body.includes(n))) {
      score += 5;
    }
  }
  const customPriority = Number(entry.priority);
  if (Number.isFinite(customPriority)) {
    score += Math.max(-20, Math.min(20, customPriority)) * 0.1;
  }
  return score;
}

function formatFortuneLine(entry, route) {
  const title = cleanString(entry.title) || route.name;
  const content = cleanString(entry.content);
  return `- [${route.caseId} / ${route.id} / ${route.poolId}] ${title}：${content}`;
}

/**
 * Selects active Lingxi playbooks (strictly isolated by actStage 0..5 and activeForm)
 * and active fortune playbooks (strictly disambiguated by R-ID/routeId + poolId,
 * prioritized and capped by maxFortuneEntries and maxFortuneChars).
 *
 * @param {Array<object> | { entries?: Array<object>, playbooks?: Array<object>, caps?: object }} playbooks
 * @param {object} [context]
 * @returns {{
 *   lingxiEntries: Array<object>,
 *   fortuneEntries: Array<object>,
 *   deferredFortunes: Array<object>,
 *   fortuneCharsUsed: number,
 *   capHit: boolean
 * }}
 */
export function selectActivePlaybooks(playbooks, context = {}) {
  const rawList = Array.isArray(playbooks)
    ? playbooks
    : (Array.isArray(playbooks?.entries)
      ? playbooks.entries
      : (Array.isArray(playbooks?.playbooks) ? playbooks.playbooks : []));

  const bundleCaps = (!Array.isArray(playbooks) && playbooks && typeof playbooks.caps === 'object')
    ? playbooks.caps
    : null;

  const actStage = normalizeActStage(context?.actStage ?? 0);
  const activeForm = normalizeActiveForm(context?.activeForm ?? 'qingling');
  const maxFortuneEntries = normalizeCapInt(
    context?.maxFortuneEntries ?? bundleCaps?.maxFortuneEntries,
    DEFAULT_PLAYBOOK_CAPS.maxFortuneEntries,
    0,
  );
  const maxFortuneChars = normalizeCapInt(
    context?.maxFortuneChars ?? bundleCaps?.maxFortuneChars,
    DEFAULT_PLAYBOOK_CAPS.maxFortuneChars,
    0,
  );

  const pinnedSet = new Set(
    (Array.isArray(context?.pinnedIds) ? context.pinnedIds : [])
      .map(v => cleanString(v))
      .filter(Boolean),
  );
  const inSceneNames = (Array.isArray(context?.inSceneNames) ? context.inSceneNames : [])
    .map(v => cleanString(v))
    .filter(Boolean);

  // Support either explicit `heldRecords` or raw `statData` via `readHeldFortunes`.
  let heldRecords = Array.isArray(context?.heldRecords) ? context.heldRecords : null;
  if ((!heldRecords || heldRecords.length === 0) && context?.statData) {
    heldRecords = readHeldFortunes(context.statData);
  }
  heldRecords = heldRecords || [];

  const resolvedRoutes = [];
  const seenRouteKeys = new Set();
  const routeByPoolAndId = new Map();
  const routeByPoolAndCase = new Map();
  for (const record of heldRecords) {
    const route = resolveHeldFortuneRoute(record);
    if (!route) continue;
    const dedupKey = `${route.poolId}::${route.id}`;
    if (seenRouteKeys.has(dedupKey)) continue;
    seenRouteKeys.add(dedupKey);
    resolvedRoutes.push(route);
    routeByPoolAndId.set(dedupKey, route);
    if (route.caseId) {
      routeByPoolAndCase.set(`${route.poolId}::${route.caseId}`, route);
    }
  }

  const lingxiCore = [];
  const lingxiAct = [];
  const lingxiForm = [];
  const matchedFortunes = [];
  const seenFortuneEntryIds = new Set();

  for (let idx = 0; idx < rawList.length; idx++) {
    const entry = rawList[idx];
    if (!entry || typeof entry !== 'object') continue;
    if (entry.enabled === false) continue;

    if (entry.kind === 'lingxi-core') {
      lingxiCore.push(entry);
    } else if (entry.kind === 'lingxi-act') {
      const entryStage = Number(entry.actStage);
      if (Number.isInteger(entryStage) && entryStage === actStage) {
        lingxiAct.push(entry);
      }
    } else if (entry.kind === 'lingxi-form') {
      if (actStage >= 1 && cleanString(entry.form).toLowerCase() === activeForm) {
        lingxiForm.push(entry);
      }
    } else if (entry.kind === 'fortune') {
      const entryPool = cleanString(entry.poolId || entry.pool);
      const entryCaseId = cleanString(entry.caseId);
      const entryRouteId = cleanString(entry.routeId || entry.catalogId);
      if (!entryPool || (!entryCaseId && !entryRouteId)) continue;
      const byCase = entryCaseId ? routeByPoolAndCase.get(`${entryPool}::${entryCaseId}`) : null;
      const byId = entryRouteId ? routeByPoolAndId.get(`${entryPool}::${entryRouteId}`) : null;
      if (entryCaseId && entryRouteId && (!byCase || !byId || byCase.id !== byId.id)) continue;
      const route = byCase || byId;
      if (!route || !matchesFortunePlaybookEntry(entry, route)) continue;

      const entryDedup = entry.id || `${route.poolId}::${route.id}`;
      if (seenFortuneEntryIds.has(entryDedup)) continue;
      seenFortuneEntryIds.add(entryDedup);

      const pinned = isEntryPinned(entry, route, pinnedSet);
      const rendered = formatFortuneLine(entry, route);
      matchedFortunes.push({
        entry: {
          ...entry,
          caseId: route.caseId,
          routeId: route.id,
          poolId: route.poolId,
          fortuneName: entry.fortuneName || route.name,
          resolvedRoute: route,
          pinned,
          charCount: rendered.length,
        },
        tier: fortunePriorityTier(route, pinned),
        subRank: fortuneSubRank(route, entry, inSceneNames),
        order: idx,
        charCount: rendered.length,
      });
    }
  }

  matchedFortunes.sort((a, b) => {
    if (a.tier !== b.tier) return a.tier - b.tier;
    if (a.subRank !== b.subRank) return b.subRank - a.subRank;
    return a.order - b.order;
  });

  const fortuneEntries = [];
  const deferredFortunes = [];
  let fortuneCharsUsed = 0;
  let capHit = false;

  for (const item of matchedFortunes) {
    if (fortuneEntries.length >= maxFortuneEntries) {
      deferredFortunes.push(item.entry);
      capHit = true;
      continue;
    }
    if (fortuneCharsUsed + item.charCount > maxFortuneChars) {
      deferredFortunes.push(item.entry);
      capHit = true;
      continue;
    }
    fortuneEntries.push(item.entry);
    fortuneCharsUsed += item.charCount;
  }

  return {
    lingxiEntries: [...lingxiCore, ...lingxiAct, ...lingxiForm],
    fortuneEntries,
    deferredFortunes,
    fortuneCharsUsed,
    capHit,
  };
}

/**
 * Compiles active Lingxi & fortune playbooks, optional transient whisper (`随轮带出`),
 * and concise `<dy_scene>` / `<dy_patch>` output instructions into a single prompt block.
 *
 * @param {ReturnType<typeof selectActivePlaybooks>} selection
 * @param {{ pendingWhisper?: string, channel?: string }} [options]
 * @returns {string}
 */
export function buildPlaybookProtocolBlock(selection, { pendingWhisper = '', channel = 'main' } = {}) {
  const lingxiEntries = Array.isArray(selection?.lingxiEntries) ? selection.lingxiEntries : [];
  const fortuneEntries = Array.isArray(selection?.fortuneEntries) ? selection.fortuneEntries : [];
  const deferredFortunes = Array.isArray(selection?.deferredFortunes) ? selection.deferredFortunes : [];
  const capHit = Boolean(selection?.capHit);
  const whisper = cleanString(pendingWhisper);
  const mode = cleanString(channel) || 'main';

  const sections = [];
  sections.push('【浮生命晷·演剧与器灵协议】');

  if (lingxiEntries.length > 0) {
    const lingxiLines = ['[灵汐当幕演剧准则]'];
    for (const entry of lingxiEntries) {
      const title = cleanString(entry.title) || entry.id || entry.kind;
      const content = cleanString(entry.content);
      if (content) {
        lingxiLines.push(`- ${title}：${content}`);
      }
    }
    sections.push(lingxiLines.join('\n'));
  }

  if (fortuneEntries.length > 0) {
    const fortuneLines = ['[已持有且本轮生效的气运演剧剧本]'];
    for (const entry of fortuneEntries) {
      const route = entry.resolvedRoute || {
        caseId: cleanString(entry.caseId),
        id: cleanString(entry.routeId),
        poolId: cleanString(entry.poolId),
        name: cleanString(entry.fortuneName || entry.title),
      };
      fortuneLines.push(formatFortuneLine(entry, route));
    }
    if (capHit && deferredFortunes.length > 0) {
      fortuneLines.push(`（其余 ${deferredFortunes.length} 条已持有气运本轮保持后台静默待命，切勿凭空编造未激活条目。）`);
    }
    sections.push(fortuneLines.join('\n'));
  }

  if (whisper) {
    sections.push(
      '[本轮识海私语（随轮带出）]\n'
      + `宿主在识海中私下向灵汐传音：“${whisper}”\n`
      + '要求：灵汐须在本轮 `<lingxi>` 标签内以鲜活口吻直接回应此语；此传音仅限识海内部，除非宿主于正文中主动开口，否则外界旁人不得听闻。'
    );
  }

  const channelHint = mode === 'main'
    ? '每轮正文结束后，在回复末尾输出 `<dy_scene>` 与 `<dy_patch>`。'
    : `当前为辅助通道（${mode}），请聚焦输出合规的 \`<dy_scene>\` 与 \`<dy_patch>\`，保持与正文剧情一致。`;

  sections.push(
    '[结构化标签输出协议（与 <UpdateVariable> 严格独立）]\n'
    + `1. ${channelHint}\n`
    + '2. 严格隔离：`<dy_scene>` 与 `<dy_patch>` 独立于原卡 `<UpdateVariable>`，严禁嵌套在 `<UpdateVariable>` 内部，严禁修改 `<UpdateVariable>` 的键名、路径或既有格式；请置于 `<UpdateVariable>...</UpdateVariable>` 之外的回复最末尾。\n'
    + '3. `<dy_scene>` 规范：\n'
    + '   - `<lingxi mood="情绪词" form="qingling|feiyan|taichu">灵汐本轮台词（自然接话，不设空闲静默）</lingxi>`\n'
    + '   - 若本轮触发气运异象或洞察，附加 `<qiyun_fx name="气运名" target="目标名" id="R-XXX" pool="来源池">简短异象或洞察</qiyun_fx>`\n'
    + '   - 若需记录在场或离场人物神态，附加 `<char_state name="人物名" present="true|false" mood="神态" note="简注" />`\n'
    + '4. `<dy_patch>` 规范：可选 `<analysis>简要说明状态变化</analysis>` 后紧跟 JSON Patch 数组（支持 `replace` / `add` / `insert` / `remove` / `move` / `delta`，如 `[{"op":"delta","path":"/bond","value":5}]`）；若本轮无状态变更则直接输出 `[]`。'
  );

  return sections.join('\n\n');
}
