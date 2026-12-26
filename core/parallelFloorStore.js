/**
 * Parallel Floor Store (`core/parallelFloorStore.js`)
 *
 * Pure browser-native ES Module storing `dy_lingxi` and `dy_qiyun` in per-floor
 * SillyTavern message variable buckets (`chat[i].variables[swipeId]`), completely
 * isolated from MVU `stat_data` while remaining natively swipe/rollback-aligned.
 *
 * Core guarantees:
 * 1. Upward Reverse Baseline Scan (`#floorIdx..#0`): never wipes state on blank floors.
 * 2. Read-Only Legacy Migration: reads `chatMetadata.daoyuan_l2_widgets_v1['tianming-zaohua-tai']`
 *    without mutating `chatMetadata`, discards `needs_review` locks, and cross-checks
 *    borrowed slot fortunes against `statData.主角.气运` (`压制状态 === '造化台借调'`).
 * 3. Gentle Tolerant JSON Patch Engine: coerces types, clamps ranges, skips bad ops
 *    with warnings without throwing or locking the batch.
 * 4. Serialized Per-`(chatId, floorIdx)` Write Guard: awaits MVU idle and ONLY mutates
 *    `vars.dy_lingxi` / `vars.dy_qiyun` inside `updateVariablesWith` — never touches
 *    `vars.stat_data` and never replaces the whole variable bucket.
 */

import { safeVal } from './vwd.js';
import { warnOnce } from './runtimeGuards.js';

export const PARALLEL_LINGXI_KEY = 'dy_lingxi';
export const PARALLEL_QIYUN_KEY = 'dy_qiyun';
export const SECONDED_FORTUNE_STATUS = '造化台借调';
export const LEGACY_L2_METADATA_KEY = 'daoyuan_l2_widgets_v1';
export const LEGACY_LINGXI_WIDGET_ID = 'tianming-zaohua-tai';
export const MAX_WHISPER_HISTORY = 20;
export const MAX_APPLIED_INGEST_IDS = 16;

export const LINGXI_FORMS = Object.freeze(['qingling', 'feiyan', 'taichu']);

export const LINGXI_SLOT_SPECS = Object.freeze([
  Object.freeze({ slotId: 'slot_1', label: '天枢阵眼', short: '天枢', weight: 1.25, unlockAct: 0, roleHint: '主核阵眼 · 权重×1.25' }),
  Object.freeze({ slotId: 'slot_2', label: '青龙阵眼', short: '青龙', weight: 1.1, unlockAct: 0, roleHint: '东极生发 · 权重×1.10' }),
  Object.freeze({ slotId: 'slot_3', label: '朱雀阵眼', short: '朱雀', weight: 1.1, unlockAct: 0, roleHint: '南明离火 · 权重×1.10' }),
  Object.freeze({ slotId: 'slot_4', label: '玄武阵眼', short: '玄武', weight: 1.0, unlockAct: 0, roleHint: '北冥镇元 · 权重×1.00' }),
  Object.freeze({ slotId: 'slot_5', label: '太阴衍眼', short: '太阴', weight: 1.15, unlockAct: 3, roleHint: '第3幕解锁 · 权重×1.15' }),
  Object.freeze({ slotId: 'slot_6', label: '太阳衍眼', short: '太阳', weight: 1.3, unlockAct: 5, roleHint: '第5幕解锁 · 权重×1.30' }),
]);

const VALID_SLOT_IDS = new Set(LINGXI_SLOT_SPECS.map((s) => s.slotId));
const VALID_FORM_SET = new Set(LINGXI_FORMS);
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const LINGXI_ROOT_KEYS = new Set([
  'schemaVersion',
  'actStage',
  'storyFlags',
  'bond',
  'activeForm',
  'unlockedForms',
  'zaohuaEssence',
  'firstCondenseBonusClaimed',
  'slots',
  'fateLedger',
  'floorScene',
]);
const QIYUN_ROOT_KEYS = new Set(['schemaVersion', 'trackers', 'widgets', 'floorScene']);

const floorWriteQueues = new Map();
const statParallelStateMap = new WeakMap();

function isPlainObject(val) {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return false;
  const proto = Object.getPrototypeOf(val);
  return proto === Object.prototype || proto === null;
}

function cleanStr(val, fallback = '') {
  if (val === undefined || val === null) return fallback;
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'number' || typeof val === 'boolean') return String(val).trim();
  return fallback;
}

function parseFiniteNumber(val) {
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : null;
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function toClampedInt(val, min, max, fallback) {
  const n = parseFiniteNumber(val);
  if (n === null) return fallback;
  const rounded = Math.round(n);
  if (rounded < min) return min;
  if (rounded > max) return max;
  return rounded;
}

function parseGentleBoolean(val) {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') {
    if (val === 1) return true;
    if (val === 0) return false;
    return null;
  }
  if (typeof val === 'string') {
    const s = val.trim().toLowerCase();
    if (s === 'true' || s === '1' || s === 'yes') return true;
    if (s === 'false' || s === '0' || s === 'no') return false;
  }
  return null;
}

function sanitizeJsonSafe(val, depth = 0) {
  if (depth > 12) return null;
  if (val === null || val === undefined) return null;
  const t = typeof val;
  if (t === 'boolean' || t === 'string') return val;
  if (t === 'number') return Number.isFinite(val) ? val : null;
  if (Array.isArray(val)) {
    const out = [];
    for (let i = 0; i < val.length; i += 1) {
      out.push(sanitizeJsonSafe(val[i], depth + 1));
    }
    return out;
  }
  if (t === 'object') {
    const out = {};
    for (const key of Object.keys(val)) {
      if (FORBIDDEN_KEYS.has(key)) continue;
      const v = val[key];
      if (v === undefined || typeof v === 'function' || typeof v === 'symbol') continue;
      out[key] = sanitizeJsonSafe(v, depth + 1);
    }
    return out;
  }
  return null;
}

function sanitizeUniqueStringList(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    const s = cleanStr(item);
    if (!s || seen.has(s)) continue;
    seen.add(s);
    out.push(s);
  }
  return out;
}

/**
 * Caps `appliedIngestIds` at `MAX_APPLIED_INGEST_IDS` while protecting `main-chat:` primary
 * floor+branch settlement markers from being evicted by >16 subsequent `ui-action` / `immediate` writes (P1-04).
 */
function capAppliedIngestIdsPreservingMainChat(raw) {
  const unique = sanitizeUniqueStringList(raw);
  if (unique.length <= MAX_APPLIED_INGEST_IDS) return unique;
  const protectedMain = unique.filter((id) => id.startsWith('main-chat:')).slice(-MAX_APPLIED_INGEST_IDS);
  if (protectedMain.length === 0) {
    return unique.slice(-MAX_APPLIED_INGEST_IDS);
  }
  const protectedSet = new Set(protectedMain);
  const othersQuota = Math.max(0, MAX_APPLIED_INGEST_IDS - protectedMain.length);
  const recentOthers = othersQuota > 0
    ? unique.filter((id) => !protectedSet.has(id)).slice(-othersQuota)
    : [];
  const keepSet = new Set([...protectedMain, ...recentOthers]);
  return unique.filter((id) => keepSet.has(id));
}

function sanitizeWhispers(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const item of raw) {
    if (typeof item === 'string') {
      const s = item.trim();
      if (s) out.push(s);
    } else if (item && typeof item === 'object' && !Array.isArray(item)) {
      const safe = sanitizeJsonSafe(item);
      if (safe && Object.keys(safe).length > 0) out.push(safe);
    }
  }
  return out.slice(-MAX_WHISPER_HISTORY);
}

function sanitizeQiyunFxList(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const item of raw) {
    if (typeof item === 'string') {
      const text = item.trim();
      if (text) out.push({ name: '', target: '', id: '', pool: '', text });
      continue;
    }
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const base = sanitizeJsonSafe(item);
    if (!base || typeof base !== 'object') continue;
    out.push({
      ...base,
      name: cleanStr(item.name),
      target: cleanStr(item.target),
      id: cleanStr(item.id),
      pool: cleanStr(item.pool),
      text: cleanStr(item.text),
    });
  }
  return out;
}

function sanitizeCharStatesList(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const base = sanitizeJsonSafe(item);
    if (!base || typeof base !== 'object') continue;
    const parsedPresent = parseGentleBoolean(item.present);
    out.push({
      ...base,
      name: cleanStr(item.name),
      present: parsedPresent !== null ? parsedPresent : true,
      mood: cleanStr(item.mood),
      note: cleanStr(item.note),
    });
  }
  return out;
}

function createEmptySlots() {
  const slots = {};
  for (const spec of LINGXI_SLOT_SPECS) {
    slots[spec.slotId] = { fortune: null, lv: 0 };
  }
  return slots;
}

export function createDefaultLingxiState() {
  return {
    schemaVersion: 1,
    actStage: 0,
    storyFlags: [],
    bond: 0,
    activeForm: 'qingling',
    unlockedForms: ['qingling'],
    zaohuaEssence: 0,
    firstCondenseBonusClaimed: false,
    slots: createEmptySlots(),
    fateLedger: {
      drawnRealms: [],
      smallPity: 0,
      bigPity: 0,
    },
    floorScene: {
      mood: '',
      form: '',
      line: '',
      whispers: [],
      appliedIngestIds: [],
    },
  };
}

export function createDefaultQiyunState() {
  return {
    schemaVersion: 1,
    trackers: {},
    widgets: {},
    floorScene: {
      qiyunFx: [],
      charStates: [],
    },
  };
}

export function conformLingxiState(raw) {
  const defaults = createDefaultLingxiState();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return defaults;
  }

  const rawForm = cleanStr(raw.activeForm);
  const activeForm = VALID_FORM_SET.has(rawForm) ? rawForm : 'qingling';

  const unlockedSet = new Set(['qingling']);
  if (Array.isArray(raw.unlockedForms)) {
    for (const f of raw.unlockedForms) {
      const cleaned = cleanStr(f);
      if (VALID_FORM_SET.has(cleaned)) unlockedSet.add(cleaned);
    }
  }

  const slots = createEmptySlots();
  const rawSlots = raw.slots && typeof raw.slots === 'object' && !Array.isArray(raw.slots) ? raw.slots : {};
  for (const spec of LINGXI_SLOT_SPECS) {
    const s = rawSlots[spec.slotId];
    if (s && typeof s === 'object' && !Array.isArray(s)) {
      const fName = typeof s.fortune === 'string' ? s.fortune.trim() : '';
      slots[spec.slotId] = {
        fortune: fName || null,
        lv: toClampedInt(s.lv, 0, 5, 0),
      };
    }
  }

  const rawLedger =
    raw.fateLedger && typeof raw.fateLedger === 'object' && !Array.isArray(raw.fateLedger)
      ? raw.fateLedger
      : {};
  const rawScene =
    raw.floorScene && typeof raw.floorScene === 'object' && !Array.isArray(raw.floorScene)
      ? raw.floorScene
      : {};

  const parsedBonus = parseGentleBoolean(raw.firstCondenseBonusClaimed);

  return {
    schemaVersion: 1,
    actStage: toClampedInt(raw.actStage, 0, 5, 0),
    storyFlags: sanitizeUniqueStringList(raw.storyFlags),
    bond: toClampedInt(raw.bond, 0, 1000, 0),
    activeForm,
    unlockedForms: Array.from(unlockedSet),
    zaohuaEssence: toClampedInt(raw.zaohuaEssence, 0, Number.MAX_SAFE_INTEGER, 0),
    firstCondenseBonusClaimed: parsedBonus !== null ? parsedBonus : false,
    slots,
    fateLedger: {
      drawnRealms: sanitizeUniqueStringList(rawLedger.drawnRealms),
      smallPity: toClampedInt(rawLedger.smallPity, 0, Number.MAX_SAFE_INTEGER, 0),
      bigPity: toClampedInt(rawLedger.bigPity, 0, Number.MAX_SAFE_INTEGER, 0),
    },
    floorScene: {
      mood: cleanStr(rawScene.mood),
      form: cleanStr(rawScene.form),
      line: cleanStr(rawScene.line),
      whispers: sanitizeWhispers(rawScene.whispers),
      appliedIngestIds: capAppliedIngestIdsPreservingMainChat(rawScene.appliedIngestIds),
    },
  };
}

export function conformQiyunState(raw) {
  const defaults = createDefaultQiyunState();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return defaults;
  }

  const rawTrackers =
    raw.trackers && typeof raw.trackers === 'object' && !Array.isArray(raw.trackers)
      ? sanitizeJsonSafe(raw.trackers)
      : {};
  const rawWidgets =
    raw.widgets && typeof raw.widgets === 'object' && !Array.isArray(raw.widgets)
      ? sanitizeJsonSafe(raw.widgets)
      : {};
  const widgets = {};
  if (isPlainObject(rawWidgets)) {
    for (const [widgetId, entry] of Object.entries(rawWidgets)) {
      if (isPlainObject(entry)) {
        widgets[widgetId] = entry;
      }
    }
  }
  const rawScene =
    raw.floorScene && typeof raw.floorScene === 'object' && !Array.isArray(raw.floorScene)
      ? raw.floorScene
      : {};

  return {
    schemaVersion: 1,
    trackers: isPlainObject(rawTrackers) ? rawTrackers : {},
    widgets,
    floorScene: {
      qiyunFx: sanitizeQiyunFxList(rawScene.qiyunFx),
      charStates: sanitizeCharStatesList(rawScene.charStates),
    },
  };
}

function isFortuneSecondedInStatData(fortuneName, statData) {
  const name = cleanStr(fortuneName);
  if (!name) return false;
  const hero = safeVal(statData?.主角);
  if (!hero || typeof hero !== 'object' || Array.isArray(hero)) return false;
  const qiyunMap = safeVal(hero.气运);
  if (!qiyunMap || typeof qiyunMap !== 'object' || Array.isArray(qiyunMap)) return false;
  if (!Object.hasOwn(qiyunMap, name)) return false;
  const item = safeVal(qiyunMap[name]);
  if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
  const status = cleanStr(safeVal(item.压制状态));
  return status === SECONDED_FORTUNE_STATUS;
}

const LEGACY_PAYLOAD_MARKER_KEYS = [
  'schemaVersion',
  'actStage',
  'bondLevel',
  'bond',
  'zaohuaEssence',
  'unlockedForms',
  'transmogLockedForm',
  'activeForm',
  'slots',
  'echoLogs',
  'moodLine',
  'firstCondenseBonusClaimed',
  'fateLedger',
  'storyFlags',
];

function hasLegacyLingxiShape(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
  return LEGACY_PAYLOAD_MARKER_KEYS.some((k) => Object.hasOwn(obj, k));
}

function unwrapLegacyRecordReadOnly(rawRecord) {
  if (!rawRecord || typeof rawRecord !== 'object' || Array.isArray(rawRecord)) return null;

  // Case 1: direct v2 envelope `{ version: 2, data / state / payload }`
  if (Number(rawRecord.version) === 2) {
    const inner = rawRecord.data ?? rawRecord.state ?? rawRecord.payload;
    if (inner && typeof inner === 'object' && !Array.isArray(inner)) {
      return inner;
    }
  }

  // Case 2: Stage 1C `l2StatePersistence` envelope `{ ...legacyFields, v2: { version: 2, ... } }`
  if (rawRecord.v2 && typeof rawRecord.v2 === 'object' && !Array.isArray(rawRecord.v2)) {
    const nested = rawRecord.v2.data ?? rawRecord.v2.state ?? rawRecord.v2.payload;
    if (nested && typeof nested === 'object' && !Array.isArray(nested) && hasLegacyLingxiShape(nested)) {
      return nested;
    }
    if (hasLegacyLingxiShape(rawRecord)) {
      return rawRecord;
    }
  }

  // Case 3: direct schemaVersion 4 (or pre-v2) object
  if (hasLegacyLingxiShape(rawRecord)) {
    return rawRecord;
  }

  return null;
}

/**
 * Strictly read-only migration from legacy `chatMetadata.daoyuan_l2_widgets_v1['tianming-zaohua-tai']`.
 * - NEVER mutates or deletes `chatMetadata`.
 * - Discards any legacy `needs_review` / `lingxiIntent` / `actionLedger` lock states.
 * - Cross-checks every inherited slot fortune against `statData.主角.气运` (`压制状态 === '造化台借调'`).
 * - Returns `null` when no legacy record exists.
 */
export function extractLegacyLingxiReadOnly(chatMetadata, statData) {
  const widgetBucket = chatMetadata?.[LEGACY_L2_METADATA_KEY];
  if (!widgetBucket || typeof widgetBucket !== 'object' || Array.isArray(widgetBucket)) {
    return null;
  }
  const rawRecord = widgetBucket[LEGACY_LINGXI_WIDGET_ID];
  const src = unwrapLegacyRecordReadOnly(rawRecord);
  if (!src) return null;

  const slots = createEmptySlots();
  const rawSlots = src.slots && typeof src.slots === 'object' && !Array.isArray(src.slots) ? src.slots : {};
  for (const spec of LINGXI_SLOT_SPECS) {
    const s = rawSlots[spec.slotId];
    if (!s || typeof s !== 'object' || Array.isArray(s)) continue;
    const candidateName = cleanStr(s.fortune ?? s.fortuneName);
    const lv = toClampedInt(s.lv ?? s.enhanceLevel, 0, 5, 0);
    const retainedFortune =
      candidateName && isFortuneSecondedInStatData(candidateName, statData) ? candidateName : null;
    slots[spec.slotId] = {
      fortune: retainedFortune,
      lv,
    };
  }

  let whispers = [];
  if (Array.isArray(src.floorScene?.whispers)) {
    whispers = sanitizeWhispers(src.floorScene.whispers);
  } else if (Array.isArray(src.echoLogs)) {
    const mapped = [];
    for (const log of src.echoLogs.slice(-MAX_WHISPER_HISTORY)) {
      if (!log || typeof log !== 'object' || Array.isArray(log)) continue;
      mapped.push({
        id: cleanStr(log.id),
        at: parseFiniteNumber(log.at) ?? 0,
        speaker: cleanStr(log.speaker),
        text: cleanStr(log.text),
        reply: cleanStr(log.reply),
        channel: cleanStr(log.channel),
      });
    }
    whispers = sanitizeWhispers(mapped);
  }

  const rawActiveForm = cleanStr(src.activeForm ?? src.transmogLockedForm);
  const rawBond = src.bond !== undefined ? src.bond : src.bondLevel;

  return conformLingxiState({
    schemaVersion: 1,
    actStage: src.actStage,
    storyFlags: Array.isArray(src.storyFlags) ? src.storyFlags : [],
    bond: rawBond ?? 0,
    activeForm: VALID_FORM_SET.has(rawActiveForm) ? rawActiveForm : 'qingling',
    unlockedForms: Array.isArray(src.unlockedForms) ? src.unlockedForms : ['qingling'],
    zaohuaEssence: src.zaohuaEssence ?? 0,
    firstCondenseBonusClaimed: src.firstCondenseBonusClaimed ?? false,
    slots,
    fateLedger: {
      drawnRealms: Array.isArray(src.fateLedger?.drawnRealms) ? src.fateLedger.drawnRealms : [],
      smallPity: src.fateLedger?.smallPity ?? 0,
      bigPity: src.fateLedger?.bigPity ?? 0,
    },
    floorScene: {
      mood: cleanStr(src.floorScene?.mood),
      form: cleanStr(src.floorScene?.form),
      line: cleanStr(src.floorScene?.line ?? src.moodLine),
      whispers,
    },
  });
}

export function detectSwipeBagDivergence(lingxiState, statData, opts = {}) {
  const conformed = opts?.alreadyConformed === true && lingxiState && typeof lingxiState === 'object'
    ? lingxiState
    : conformLingxiState(lingxiState);
  const mismatchedSlots = [];

  const hero = statData && typeof statData === 'object' ? safeVal(statData.主角) : null;
  if (hero && typeof hero === 'object' && !Array.isArray(hero)) {
    const rawQiyun = safeVal(hero.气运);
    const qiyunMap = rawQiyun && typeof rawQiyun === 'object' && !Array.isArray(rawQiyun) ? rawQiyun : {};

    for (const spec of LINGXI_SLOT_SPECS) {
      const slot = conformed.slots[spec.slotId];
      if (!slot || !slot.fortune) continue;

      if (!Object.hasOwn(qiyunMap, slot.fortune)) {
        mismatchedSlots.push({
          slotId: spec.slotId,
          fortuneName: slot.fortune,
          reason: 'missing_in_bag',
        });
        continue;
      }

      const item = safeVal(qiyunMap[slot.fortune]);
      const status = item && typeof item === 'object' && !Array.isArray(item)
        ? cleanStr(safeVal(item.压制状态))
        : '';
      if (status !== SECONDED_FORTUNE_STATUS) {
        mismatchedSlots.push({
          slotId: spec.slotId,
          fortuneName: slot.fortune,
          reason: 'not_seconded',
        });
      }
    }
  }

  const mismatchedSet = new Set(mismatchedSlots.map((m) => m.slotId));

  const alignState = (targetLingxi) => {
    const next = conformLingxiState(targetLingxi !== undefined ? targetLingxi : conformed);
    for (const slotId of mismatchedSet) {
      if (next.slots[slotId]) {
        next.slots[slotId] = {
          ...next.slots[slotId],
          fortune: null,
        };
      }
    }
    return next;
  };

  return {
    diverged: mismatchedSlots.length > 0,
    mismatchedSlots,
    alignState,
  };
}

/** @type {WeakMap<any[], Map<string, any>>} */
const parallelReadCache = new WeakMap();
let parallelWriteEpoch = 0;

function invalidateParallelReadCacheForAll() {
  parallelWriteEpoch += 1;
}

function cloneLingxiMutable(src) {
  const slots = {};
  for (const spec of LINGXI_SLOT_SPECS) {
    const s = src.slots?.[spec.slotId];
    slots[spec.slotId] = s ? { ...s } : { fortune: null, lv: 0 };
  }
  return {
    ...src,
    storyFlags: Array.isArray(src.storyFlags) ? [...src.storyFlags] : [],
    unlockedForms: Array.isArray(src.unlockedForms) ? [...src.unlockedForms] : ['qingling'],
    slots,
    fateLedger: {
      ...(src.fateLedger || { drawnRealms: [], smallPity: 0, bigPity: 0 }),
      drawnRealms: Array.isArray(src.fateLedger?.drawnRealms) ? [...src.fateLedger.drawnRealms] : [],
    },
    floorScene: {
      ...(src.floorScene || { mood: '', form: '', line: '', whispers: [], appliedIngestIds: [] }),
      whispers: Array.isArray(src.floorScene?.whispers) ? src.floorScene.whispers.map((w) => (w && typeof w === 'object' ? { ...w } : w)) : [],
      appliedIngestIds: Array.isArray(src.floorScene?.appliedIngestIds) ? [...src.floorScene.appliedIngestIds] : [],
    },
  };
}

function cloneQiyunMutable(src) {
  return {
    ...src,
    trackers: src.trackers && typeof src.trackers === 'object' ? { ...src.trackers } : {},
    widgets: src.widgets && typeof src.widgets === 'object' ? { ...src.widgets } : {},
    floorScene: {
      qiyunFx: Array.isArray(src.floorScene?.qiyunFx) ? src.floorScene.qiyunFx.map((x) => (x && typeof x === 'object' ? { ...x } : x)) : [],
      charStates: Array.isArray(src.floorScene?.charStates) ? src.floorScene.charStates.map((x) => (x && typeof x === 'object' ? { ...x } : x)) : [],
    },
  };
}

function createLazyFloorVarsReader({ chat, i, isTargetFloor, swipeId, getFloorVars }) {
  const msg = Array.isArray(chat) ? chat[i] : undefined;
  const resolvedSwipeId = isTargetFloor
    ? (swipeId !== undefined && swipeId !== null ? swipeId : (msg?.swipe_id ?? 0))
    : (msg?.swipe_id ?? 0);

  let primaryLoaded = false;
  let primaryVal = null;
  let fallbackLoaded = false;
  let fallbackVal = null;

  const readFromGetter = () => {
    if (typeof getFloorVars !== 'function') return null;
    try {
      const v = isTargetFloor ? getFloorVars(i, swipeId) : getFloorVars(i, resolvedSwipeId);
      return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
    } catch (err) {
      warnOnce(`读取楼层变量失败（floor=${i}）：${err?.message || '异常'}`);
      return null;
    }
  };

  const readFromChat = () => {
    const varsArr = msg?.variables;
    if (!varsArr || typeof varsArr !== 'object') return null;
    const v = varsArr[resolvedSwipeId];
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  };

  return {
    getPrimary() {
      if (!primaryLoaded) {
        primaryLoaded = true;
        primaryVal = isTargetFloor ? readFromGetter() : readFromChat();
      }
      return primaryVal;
    },
    getFallback() {
      if (!fallbackLoaded) {
        fallbackLoaded = true;
        fallbackVal = isTargetFloor ? readFromChat() : readFromGetter();
      }
      return fallbackVal;
    },
  };
}

function pickBucketValueLazy(reader, key) {
  const primary = reader.getPrimary();
  if (primary && Object.hasOwn(primary, key) && primary[key] && typeof primary[key] === 'object') {
    return primary[key];
  }
  const fallback = reader.getFallback();
  if (fallback && Object.hasOwn(fallback, key) && fallback[key] && typeof fallback[key] === 'object') {
    return fallback[key];
  }
  return null;
}

/**
 * Upward Reverse Baseline Scan (`#floorIdx..#0`):
 * Never resets to defaults just because the current floor's variable bucket is empty.
 */
export function readParallelFloorState({
  chat,
  floorIdx,
  swipeId,
  getFloorVars,
  chatMetadata,
  statData,
} = {}) {
  let effectiveFloorIdx = -1;
  if (Number.isInteger(floorIdx) && floorIdx >= 0) {
    effectiveFloorIdx = floorIdx;
  } else if (Array.isArray(chat) && chat.length > 0) {
    effectiveFloorIdx = chat.length - 1;
  }

  const canUseCache = Array.isArray(chat) && effectiveFloorIdx >= 0 && effectiveFloorIdx < chat.length;
  const targetMsg = canUseCache ? chat[effectiveFloorIdx] : null;
  const targetSwipeKey = swipeId !== undefined && swipeId !== null ? swipeId : (targetMsg?.swipe_id ?? 0);
  const cacheKey = `${effectiveFloorIdx}::${targetSwipeKey}`;
  const legacyRawRef = chatMetadata?.[LEGACY_L2_METADATA_KEY]?.[LEGACY_LINGXI_WIDGET_ID] ?? null;

  let preloadedTargetGetter = false;
  let targetGetterBucket = null;
  const readTargetGetterOnce = () => {
    if (!preloadedTargetGetter) {
      preloadedTargetGetter = true;
      if (typeof getFloorVars === 'function' && effectiveFloorIdx >= 0) {
        try {
          const v = getFloorVars(effectiveFloorIdx, swipeId);
          targetGetterBucket = v && typeof v === 'object' && !Array.isArray(v) ? v : null;
        } catch (err) {
          warnOnce(`读取楼层变量失败（floor=${effectiveFloorIdx}）：${err?.message || '异常'}`);
          targetGetterBucket = null;
        }
      }
    }
    return targetGetterBucket;
  };

  if (canUseCache) {
    const byKey = parallelReadCache.get(chat);
    const hit = byKey?.get(cacheKey);
    if (
      hit &&
      hit.writeEpoch === parallelWriteEpoch &&
      hit.chatLen === chat.length &&
      hit.targetMsgRef === targetMsg &&
      hit.legacyRawRef === legacyRawRef &&
      !hit.usedGetterForNonTarget
    ) {
      const curTargetGetter = readTargetGetterOnce();
      const targetGetterMatch =
        curTargetGetter === hit.targetGetterBucketRef &&
        curTargetGetter?.[PARALLEL_LINGXI_KEY] === hit.targetGetterLingxiRef &&
        curTargetGetter?.[PARALLEL_QIYUN_KEY] === hit.targetGetterQiyunRef;
      let refsMatch = targetGetterMatch;
      for (let idx = 0; refsMatch && idx < hit.scannedFloors.length; idx += 1) {
        const sf = hit.scannedFloors[idx];
        const m = chat[sf.i];
        const sw = sf.i === effectiveFloorIdx ? targetSwipeKey : (m?.swipe_id ?? 0);
        const curBucket = m?.variables?.[sw] ?? null;
        if (m !== sf.msgRef || curBucket !== sf.chatBucketRef) {
          refsMatch = false;
          break;
        }
        if (sf.lingxiRef !== undefined && curBucket?.[PARALLEL_LINGXI_KEY] !== sf.lingxiRef) {
          refsMatch = false;
          break;
        }
        if (sf.qiyunRef !== undefined && curBucket?.[PARALLEL_QIYUN_KEY] !== sf.qiyunRef) {
          refsMatch = false;
          break;
        }
      }
      if (refsMatch) {
        const lingxi = cloneLingxiMutable(hit.lingxi);
        const qiyun = cloneQiyunMutable(hit.qiyun);
        const swipeDivergence = detectSwipeBagDivergence(lingxi, statData, { alreadyConformed: true });
        return {
          lingxi,
          qiyun,
          sourceFloorIdx: hit.sourceFloorIdx,
          lingxiSourceFloorIdx: hit.lingxiSourceFloorIdx,
          qiyunSourceFloorIdx: hit.qiyunSourceFloorIdx,
          inheritedFromLegacy: hit.inheritedFromLegacy,
          swipeDivergence,
        };
      }
    }
  }

  let foundLingxiRaw = null;
  let lingxiSourceFloorIdx = -1;
  let foundQiyunRaw = null;
  let qiyunSourceFloorIdx = -1;
  let usedGetterForNonTarget = false;
  const scannedFloors = [];

  for (let i = effectiveFloorIdx; i >= 0; i -= 1) {
    if (foundLingxiRaw && foundQiyunRaw) break;
    const isTarget = i === effectiveFloorIdx;
    const msg = Array.isArray(chat) ? chat[i] : undefined;
    const resolvedSw = isTarget ? targetSwipeKey : (msg?.swipe_id ?? 0);
    const chatBucketRef = msg?.variables?.[resolvedSw] ?? null;
    const reader = createLazyFloorVarsReader({
      chat,
      i,
      isTargetFloor: isTarget,
      swipeId,
      getFloorVars: isTarget ? () => readTargetGetterOnce() : getFloorVars,
    });

    if (!foundLingxiRaw) {
      const candidate = pickBucketValueLazy(reader, PARALLEL_LINGXI_KEY);
      if (candidate) {
        foundLingxiRaw = candidate;
        lingxiSourceFloorIdx = i;
        if (!isTarget && (!chatBucketRef || chatBucketRef[PARALLEL_LINGXI_KEY] !== candidate)) {
          usedGetterForNonTarget = true;
        }
      }
    }
    if (!foundQiyunRaw) {
      const candidate = pickBucketValueLazy(reader, PARALLEL_QIYUN_KEY);
      if (candidate) {
        foundQiyunRaw = candidate;
        qiyunSourceFloorIdx = i;
        if (!isTarget && (!chatBucketRef || chatBucketRef[PARALLEL_QIYUN_KEY] !== candidate)) {
          usedGetterForNonTarget = true;
        }
      }
    }
    if (canUseCache) {
      scannedFloors.push({
        i,
        msgRef: msg,
        chatBucketRef,
        lingxiRef: chatBucketRef ? chatBucketRef[PARALLEL_LINGXI_KEY] : undefined,
        qiyunRef: chatBucketRef ? chatBucketRef[PARALLEL_QIYUN_KEY] : undefined,
      });
    }
  }

  let lingxi;
  let inheritedFromLegacy = false;

  if (foundLingxiRaw) {
    lingxi = conformLingxiState(foundLingxiRaw);
    if (lingxiSourceFloorIdx < effectiveFloorIdx) {
      // Inheriting from an earlier floor: preserve persistent fields and carry forward
      // whisper history (up to last 20), while keeping per-floor scene fields cleanly scoped.
      lingxi.floorScene = {
        mood: '',
        form: '',
        line: '',
        whispers: lingxi.floorScene.whispers.slice(-MAX_WHISPER_HISTORY),
        appliedIngestIds: [],
      };
    }
  } else {
    const migrated = extractLegacyLingxiReadOnly(chatMetadata, statData);
    if (migrated) {
      lingxi = migrated;
      inheritedFromLegacy = true;
    } else {
      lingxi = createDefaultLingxiState();
    }
  }

  let qiyun;
  if (foundQiyunRaw) {
    qiyun = conformQiyunState(foundQiyunRaw);
    if (qiyunSourceFloorIdx < effectiveFloorIdx) {
      // Preserve persistent trackers, clear prior floor's scene-scoped FX/charStates.
      qiyun.floorScene = {
        qiyunFx: [],
        charStates: [],
      };
    }
  } else {
    qiyun = createDefaultQiyunState();
  }

  const sourceFloorIdx =
    lingxiSourceFloorIdx >= 0
      ? lingxiSourceFloorIdx
      : qiyunSourceFloorIdx >= 0
        ? qiyunSourceFloorIdx
        : -1;

  if (canUseCache && !usedGetterForNonTarget && !inheritedFromLegacy) {
    let byKey = parallelReadCache.get(chat);
    if (!byKey) {
      byKey = new Map();
      parallelReadCache.set(chat, byKey);
    }
    if (byKey.size > 16) {
      const oldestKey = byKey.keys().next().value;
      if (oldestKey !== undefined) byKey.delete(oldestKey);
    }
    const tGetter = preloadedTargetGetter ? targetGetterBucket : null;
    byKey.set(cacheKey, {
      writeEpoch: parallelWriteEpoch,
      chatLen: chat.length,
      targetMsgRef: targetMsg,
      legacyRawRef,
      targetGetterBucketRef: tGetter,
      targetGetterLingxiRef: tGetter?.[PARALLEL_LINGXI_KEY],
      targetGetterQiyunRef: tGetter?.[PARALLEL_QIYUN_KEY],
      scannedFloors,
      usedGetterForNonTarget,
      lingxi: cloneLingxiMutable(lingxi),
      qiyun: cloneQiyunMutable(qiyun),
      sourceFloorIdx,
      lingxiSourceFloorIdx,
      qiyunSourceFloorIdx,
      inheritedFromLegacy,
    });
  }

  const swipeDivergence = detectSwipeBagDivergence(lingxi, statData, { alreadyConformed: true });

  return {
    lingxi,
    qiyun,
    sourceFloorIdx,
    lingxiSourceFloorIdx,
    qiyunSourceFloorIdx,
    inheritedFromLegacy,
    swipeDivergence,
  };
}

function decodePointerToken(token) {
  return token.replace(/~1/g, '/').replace(/~0/g, '~');
}

function parseJsonPointer(pathStr) {
  if (typeof pathStr !== 'string' || !pathStr.startsWith('/') || pathStr === '/') {
    return null;
  }
  const rawTokens = pathStr.slice(1).split('/');
  const tokens = [];
  for (const raw of rawTokens) {
    const decoded = decodePointerToken(raw);
    if (FORBIDDEN_KEYS.has(decoded)) {
      return null;
    }
    tokens.push(decoded);
  }
  return tokens;
}

function resolveDomainAndTokens(tokens, rootMode) {
  if (!tokens || tokens.length === 0) return null;
  const first = tokens[0];

  if (rootMode === 'lingxi') {
    const rest = first === 'lingxi' ? tokens.slice(1) : tokens;
    if (rest.length === 0 || !LINGXI_ROOT_KEYS.has(rest[0])) return null;
    return { domain: 'lingxi', tokens: rest };
  }
  if (rootMode === 'qiyun') {
    const rest = first === 'qiyun' ? tokens.slice(1) : tokens;
    if (rest.length === 0 || !QIYUN_ROOT_KEYS.has(rest[0])) return null;
    return { domain: 'qiyun', tokens: rest };
  }

  // root === 'both'
  if (first === 'lingxi') {
    const rest = tokens.slice(1);
    if (rest.length === 0 || !LINGXI_ROOT_KEYS.has(rest[0])) return null;
    return { domain: 'lingxi', tokens: rest };
  }
  if (first === 'qiyun') {
    const rest = tokens.slice(1);
    if (rest.length === 0 || !QIYUN_ROOT_KEYS.has(rest[0])) return null;
    return { domain: 'qiyun', tokens: rest };
  }
  if (LINGXI_ROOT_KEYS.has(first)) {
    return { domain: 'lingxi', tokens };
  }
  if (first === 'trackers' || first === 'widgets') {
    return { domain: 'qiyun', tokens };
  }
  return null;
}

function coerceValueForPath(domain, tokens, rawValue) {
  if (domain === 'lingxi') {
    const head = tokens[0];
    if (head === 'schemaVersion') {
      return { ok: false, reason: 'schemaVersion is read-only' };
    }
    if (head === 'actStage' && tokens.length === 1) {
      const n = parseFiniteNumber(rawValue);
      if (n === null) return { ok: false, reason: 'actStage requires a number' };
      return { ok: true, value: toClampedInt(n, 0, 5, 0) };
    }
    if (head === 'bond' && tokens.length === 1) {
      const n = parseFiniteNumber(rawValue);
      if (n === null) return { ok: false, reason: 'bond requires a number' };
      return { ok: true, value: toClampedInt(n, 0, 1000, 0) };
    }
    if (head === 'zaohuaEssence' && tokens.length === 1) {
      const n = parseFiniteNumber(rawValue);
      if (n === null) return { ok: false, reason: 'zaohuaEssence requires a number' };
      return { ok: true, value: toClampedInt(n, 0, Number.MAX_SAFE_INTEGER, 0) };
    }
    if (head === 'firstCondenseBonusClaimed' && tokens.length === 1) {
      const b = parseGentleBoolean(rawValue);
      if (b === null) return { ok: false, reason: 'firstCondenseBonusClaimed requires a boolean' };
      return { ok: true, value: b };
    }
    if (head === 'activeForm' && tokens.length === 1) {
      const f = cleanStr(rawValue);
      if (!VALID_FORM_SET.has(f)) return { ok: false, reason: `invalid activeForm: ${f}` };
      return { ok: true, value: f };
    }
    if (head === 'unlockedForms') {
      if (tokens.length === 1) {
        if (!Array.isArray(rawValue)) return { ok: false, reason: 'unlockedForms requires an array' };
        const valid = rawValue.map((x) => cleanStr(x)).filter((x) => VALID_FORM_SET.has(x));
        return { ok: true, value: Array.from(new Set(['qingling', ...valid])) };
      }
      if (tokens.length === 2) {
        const f = cleanStr(rawValue);
        if (!VALID_FORM_SET.has(f)) return { ok: false, reason: `invalid form in unlockedForms: ${f}` };
        return { ok: true, value: f };
      }
    }
    if (head === 'storyFlags') {
      if (tokens.length === 1) {
        if (!Array.isArray(rawValue)) return { ok: false, reason: 'storyFlags requires an array' };
        return { ok: true, value: sanitizeUniqueStringList(rawValue) };
      }
      if (tokens.length === 2) {
        const s = cleanStr(rawValue);
        if (!s) return { ok: false, reason: 'storyFlags item must be a non-empty string' };
        return { ok: true, value: s };
      }
    }
    if (head === 'slots') {
      if (tokens.length >= 2 && !VALID_SLOT_IDS.has(tokens[1])) {
        return { ok: false, reason: `unknown slotId: ${tokens[1]}` };
      }
      if (tokens.length === 2) {
        if (!rawValue || typeof rawValue !== 'object' || Array.isArray(rawValue)) {
          return { ok: false, reason: 'slot value must be an object' };
        }
        const f = rawValue.fortune === null || rawValue.fortune === '' ? null : cleanStr(rawValue.fortune);
        return {
          ok: true,
          value: {
            fortune: f || null,
            lv: toClampedInt(rawValue.lv, 0, 5, 0),
          },
        };
      }
      if (tokens.length === 3) {
        if (tokens[2] === 'fortune') {
          if (rawValue === null || rawValue === '') return { ok: true, value: null };
          if (typeof rawValue !== 'string') return { ok: false, reason: 'slot fortune must be string or null' };
          return { ok: true, value: rawValue.trim() || null };
        }
        if (tokens[2] === 'lv') {
          const n = parseFiniteNumber(rawValue);
          if (n === null) return { ok: false, reason: 'slot lv requires a number' };
          return { ok: true, value: toClampedInt(n, 0, 5, 0) };
        }
        return { ok: false, reason: `unknown slot field: ${tokens[2]}` };
      }
    }
    if (head === 'fateLedger') {
      if (tokens.length === 2 && (tokens[1] === 'smallPity' || tokens[1] === 'bigPity')) {
        const n = parseFiniteNumber(rawValue);
        if (n === null) return { ok: false, reason: `${tokens[1]} requires a number` };
        return { ok: true, value: toClampedInt(n, 0, Number.MAX_SAFE_INTEGER, 0) };
      }
      if (tokens.length === 2 && tokens[1] === 'drawnRealms') {
        if (!Array.isArray(rawValue)) return { ok: false, reason: 'drawnRealms requires an array' };
        return { ok: true, value: sanitizeUniqueStringList(rawValue) };
      }
      if (tokens.length === 3 && tokens[1] === 'drawnRealms') {
        const s = cleanStr(rawValue);
        if (!s) return { ok: false, reason: 'drawnRealms item must be non-empty string' };
        return { ok: true, value: s };
      }
    }
    if (head === 'floorScene') {
      if (tokens.length === 2 && (tokens[1] === 'mood' || tokens[1] === 'form' || tokens[1] === 'line')) {
        return { ok: true, value: cleanStr(rawValue) };
      }
      if (tokens.length === 2 && tokens[1] === 'whispers') {
        if (!Array.isArray(rawValue)) return { ok: false, reason: 'whispers requires an array' };
        return { ok: true, value: sanitizeWhispers(rawValue) };
      }
      if (tokens.length === 3 && tokens[1] === 'whispers') {
        if (typeof rawValue === 'string') {
          const s = rawValue.trim();
          return s ? { ok: true, value: s } : { ok: false, reason: 'whisper cannot be empty' };
        }
        if (rawValue && typeof rawValue === 'object' && !Array.isArray(rawValue)) {
          return { ok: true, value: sanitizeJsonSafe(rawValue) };
        }
        return { ok: false, reason: 'whisper must be string or object' };
      }
      if (tokens.length === 2 && tokens[1] === 'appliedIngestIds') {
        if (!Array.isArray(rawValue)) return { ok: false, reason: 'appliedIngestIds requires an array' };
        return { ok: true, value: sanitizeUniqueStringList(rawValue).slice(-MAX_APPLIED_INGEST_IDS) };
      }
      if (tokens.length === 3 && tokens[1] === 'appliedIngestIds') {
        const s = cleanStr(rawValue);
        return s ? { ok: true, value: s } : { ok: false, reason: 'appliedIngestIds item must be non-empty string' };
      }
    }
    return { ok: true, value: sanitizeJsonSafe(rawValue) };
  }

  // domain === 'qiyun'
  if (tokens[0] === 'schemaVersion') {
    return { ok: false, reason: 'schemaVersion is read-only' };
  }
  if (tokens[0] === 'widgets') {
    if (tokens.length === 1) {
      if (!rawValue || typeof rawValue !== 'object' || Array.isArray(rawValue)) {
        return { ok: false, reason: 'widgets requires a plain object dictionary' };
      }
      const safeDict = sanitizeJsonSafe(rawValue);
      const out = {};
      if (isPlainObject(safeDict)) {
        for (const [wid, val] of Object.entries(safeDict)) {
          if (isPlainObject(val)) out[wid] = val;
        }
      }
      return { ok: true, value: out };
    }
    if (tokens.length === 2) {
      if (!rawValue || typeof rawValue !== 'object' || Array.isArray(rawValue)) {
        return { ok: false, reason: `widget bucket "${tokens[1]}" requires a plain object` };
      }
      const safeEntry = sanitizeJsonSafe(rawValue);
      if (!isPlainObject(safeEntry)) {
        return { ok: false, reason: `widget bucket "${tokens[1]}" requires a plain object` };
      }
      return { ok: true, value: safeEntry };
    }
  }
  if (tokens[0] === 'floorScene') {
    if (tokens.length === 2 && tokens[1] === 'qiyunFx') {
      if (!Array.isArray(rawValue)) return { ok: false, reason: 'qiyunFx requires an array' };
      return { ok: true, value: sanitizeQiyunFxList(rawValue) };
    }
    if (tokens.length === 2 && tokens[1] === 'charStates') {
      if (!Array.isArray(rawValue)) return { ok: false, reason: 'charStates requires an array' };
      return { ok: true, value: sanitizeCharStatesList(rawValue) };
    }
  }
  if (typeof rawValue === 'string') {
    const trimmed = rawValue.trim();
    if (/^[+-]?\d+(?:\.\d+)?$/.test(trimmed)) {
      const n = Number(trimmed);
      if (Number.isFinite(n)) return { ok: true, value: n };
    }
    const b = parseGentleBoolean(trimmed);
    if (b !== null && (trimmed.toLowerCase() === 'true' || trimmed.toLowerCase() === 'false')) {
      return { ok: true, value: b };
    }
  }
  return { ok: true, value: sanitizeJsonSafe(rawValue) };
}

function resolveParent(targetRoot, domain, tokens, { createTrackerParents = false } = {}) {
  let cursor = targetRoot;
  for (let i = 0; i < tokens.length - 1; i += 1) {
    const seg = tokens[i];
    if (Array.isArray(cursor)) {
      if (!/^\d+$/.test(seg)) return null;
      const idx = Number(seg);
      if (idx < 0 || idx >= cursor.length) return null;
      cursor = cursor[idx];
      continue;
    }
    if (!cursor || typeof cursor !== 'object') return null;

    if (domain === 'lingxi' && i === 1 && tokens[0] === 'slots' && !VALID_SLOT_IDS.has(seg)) {
      return null;
    }

    if (!Object.hasOwn(cursor, seg) || cursor[seg] === null || cursor[seg] === undefined) {
      if (createTrackerParents && domain === 'qiyun' && (tokens[0] === 'trackers' || tokens[0] === 'widgets')) {
        cursor[seg] = {};
      } else {
        return null;
      }
    }
    cursor = cursor[seg];
  }
  if (!cursor || typeof cursor !== 'object') return null;
  return { parent: cursor, leaf: tokens[tokens.length - 1] };
}

function readAtLocation(parent, leaf) {
  if (Array.isArray(parent)) {
    if (!/^\d+$/.test(leaf)) return { exists: false, value: undefined };
    const idx = Number(leaf);
    if (idx < 0 || idx >= parent.length) return { exists: false, value: undefined };
    return { exists: true, value: parent[idx] };
  }
  if (!Object.hasOwn(parent, leaf)) return { exists: false, value: undefined };
  return { exists: true, value: parent[leaf] };
}

function writeAtLocation(parent, leaf, value, opKind) {
  if (Array.isArray(parent)) {
    if (leaf === '-') {
      if (opKind === 'replace') return { ok: false, reason: 'cannot replace using "-" index' };
      parent.push(value);
      return { ok: true };
    }
    if (!/^\d+$/.test(leaf)) return { ok: false, reason: `invalid array index: ${leaf}` };
    const idx = Number(leaf);
    if (opKind === 'add') {
      if (idx < 0 || idx > parent.length) return { ok: false, reason: `array index out of bounds: ${idx}` };
      parent.splice(idx, 0, value);
      return { ok: true };
    }
    if (idx < 0 || idx >= parent.length) return { ok: false, reason: `array index out of bounds: ${idx}` };
    parent[idx] = value;
    return { ok: true };
  }

  if (opKind === 'replace' && !Object.hasOwn(parent, leaf)) {
    return { ok: false, reason: `replace target does not exist: ${leaf}` };
  }
  parent[leaf] = value;
  return { ok: true };
}

function removeAtLocation(parent, leaf, domain, tokens) {
  if (Array.isArray(parent)) {
    if (!/^\d+$/.test(leaf)) return { ok: false, reason: `invalid array index for remove: ${leaf}` };
    const idx = Number(leaf);
    if (idx < 0 || idx >= parent.length) return { ok: false, reason: `remove index out of bounds: ${idx}` };
    if (domain === 'lingxi' && tokens[0] === 'unlockedForms' && parent[idx] === 'qingling') {
      return { ok: false, reason: 'cannot remove default form qingling' };
    }
    const [removed] = parent.splice(idx, 1);
    return { ok: true, removed };
  }

  if (!Object.hasOwn(parent, leaf)) {
    return { ok: false, reason: `remove target does not exist: ${leaf}` };
  }

  // Fixed schema fields like slot fortune clear to null instead of deleting the required key
  if (domain === 'lingxi' && tokens.length === 3 && tokens[0] === 'slots' && tokens[2] === 'fortune') {
    const prev = parent[leaf];
    parent[leaf] = null;
    return { ok: true, removed: prev };
  }

  if (domain === 'lingxi' && tokens.length === 1) {
    return { ok: false, reason: `cannot delete required lingxi root field: ${leaf}` };
  }
  if (domain === 'qiyun' && tokens.length === 1) {
    return { ok: false, reason: `cannot delete required qiyun root field: ${leaf}` };
  }

  const prev = parent[leaf];
  delete parent[leaf];
  return { ok: true, removed: prev };
}

/**
 * Gentle tolerant JSON Patch engine supporting RFC 6902 `add`, `replace`, `remove`, `move`,
 * plus `delta` (numeric increment) and `insert` (alias for `add`).
 * Never throws or locks the whole batch on invalid/unknown ops.
 */
export function applyGentlePatch(state, ops, { root = 'both' } = {}) {
  const rootMode = root === 'lingxi' || root === 'qiyun' ? root : 'both';

  let initialLingxi;
  let initialQiyun;
  if (rootMode === 'lingxi' && state && typeof state === 'object' && !Object.hasOwn(state, 'lingxi')) {
    initialLingxi = conformLingxiState(state);
    initialQiyun = createDefaultQiyunState();
  } else if (rootMode === 'qiyun' && state && typeof state === 'object' && !Object.hasOwn(state, 'qiyun')) {
    initialLingxi = createDefaultLingxiState();
    initialQiyun = conformQiyunState(state);
  } else {
    initialLingxi = conformLingxiState(state?.lingxi);
    initialQiyun = conformQiyunState(state?.qiyun);
  }

  const working = {
    lingxi: initialLingxi,
    qiyun: initialQiyun,
  };
  const skippedOps = [];
  const warnings = [];
  let appliedCount = 0;

  if (ops === undefined || ops === null) {
    return {
      lingxi: working.lingxi,
      qiyun: working.qiyun,
      appliedCount: 0,
      skippedOps,
      warnings,
    };
  }
  if (!Array.isArray(ops)) {
    warnings.push('Patch ops must be an array; skipped batch.');
    return {
      lingxi: working.lingxi,
      qiyun: working.qiyun,
      appliedCount: 0,
      skippedOps,
      warnings,
    };
  }

  const skip = (index, opObj, reason) => {
    skippedOps.push({ index, op: opObj, reason });
    warnings.push(`op[${index}] skipped: ${reason}`);
  };

  for (let index = 0; index < ops.length; index += 1) {
    const rawOp = ops[index];
    if (!rawOp || typeof rawOp !== 'object' || Array.isArray(rawOp)) {
      skip(index, rawOp, 'operation must be an object');
      continue;
    }

    const opName = cleanStr(rawOp.op).toLowerCase();
    const normalizedOp = opName === 'insert' ? 'add' : opName;
    if (!['add', 'replace', 'remove', 'move', 'delta'].includes(normalizedOp)) {
      skip(index, rawOp, `unsupported op "${opName || 'empty'}"`);
      continue;
    }

    const rawTokens = parseJsonPointer(rawOp.path);
    if (!rawTokens) {
      skip(index, rawOp, `invalid path "${String(rawOp.path ?? '')}"`);
      continue;
    }

    const target = resolveDomainAndTokens(rawTokens, rootMode);
    if (!target) {
      skip(index, rawOp, `unrecognized path "${rawOp.path}" for root "${rootMode}"`);
      continue;
    }

    const { domain, tokens } = target;
    const domainRoot = working[domain];

    if (normalizedOp === 'remove') {
      const loc = resolveParent(domainRoot, domain, tokens, { createTrackerParents: false });
      if (!loc) {
        skip(index, rawOp, `parent path not found for remove "${rawOp.path}"`);
        continue;
      }
      const res = removeAtLocation(loc.parent, loc.leaf, domain, tokens);
      if (!res.ok) {
        skip(index, rawOp, res.reason);
        continue;
      }
      appliedCount += 1;
      continue;
    }

    if (normalizedOp === 'move') {
      const fromRawTokens = parseJsonPointer(rawOp.from);
      if (!fromRawTokens) {
        skip(index, rawOp, `invalid move "from" path "${String(rawOp.from ?? '')}"`);
        continue;
      }
      const fromTarget = resolveDomainAndTokens(fromRawTokens, rootMode);
      if (!fromTarget) {
        skip(index, rawOp, `unrecognized move "from" path "${rawOp.from}"`);
        continue;
      }
      // Prevent moving an ancestor into its own descendant
      if (
        fromTarget.domain === domain &&
        tokens.length >= fromTarget.tokens.length &&
        fromTarget.tokens.every((t, idx) => tokens[idx] === t)
      ) {
        skip(index, rawOp, `cannot move path "${rawOp.from}" into itself/descendant "${rawOp.path}"`);
        continue;
      }
      const fromLoc = resolveParent(working[fromTarget.domain], fromTarget.domain, fromTarget.tokens, {
        createTrackerParents: false,
      });
      if (!fromLoc) {
        skip(index, rawOp, `move "from" parent not found "${rawOp.from}"`);
        continue;
      }
      const readRes = readAtLocation(fromLoc.parent, fromLoc.leaf);
      if (!readRes.exists) {
        skip(index, rawOp, `move "from" value not found "${rawOp.from}"`);
        continue;
      }
      const coerced = coerceValueForPath(domain, tokens, readRes.value);
      if (!coerced.ok) {
        skip(index, rawOp, `move target coercion failed: ${coerced.reason}`);
        continue;
      }
      // Remove first, then write to target (RFC 6902 semantics); verify target parent exists first
      const preTargetLoc = resolveParent(domainRoot, domain, tokens, { createTrackerParents: false });
      if (!preTargetLoc && !(domain === 'qiyun' && (tokens[0] === 'trackers' || tokens[0] === 'widgets'))) {
        skip(index, rawOp, `move target parent not found "${rawOp.path}"`);
        continue;
      }
      const rmRes = removeAtLocation(fromLoc.parent, fromLoc.leaf, fromTarget.domain, fromTarget.tokens);
      if (!rmRes.ok) {
        skip(index, rawOp, `move remove failed: ${rmRes.reason}`);
        continue;
      }
      const dstLoc = resolveParent(domainRoot, domain, tokens, { createTrackerParents: true });
      if (!dstLoc) {
        // Restore removed value if destination vanished unexpectedly
        writeAtLocation(fromLoc.parent, fromLoc.leaf, rmRes.removed, 'add');
        skip(index, rawOp, `move target parent lost "${rawOp.path}"`);
        continue;
      }
      const wrRes = writeAtLocation(dstLoc.parent, dstLoc.leaf, coerced.value, 'add');
      if (!wrRes.ok) {
        writeAtLocation(fromLoc.parent, fromLoc.leaf, rmRes.removed, 'add');
        skip(index, rawOp, `move write failed: ${wrRes.reason}`);
        continue;
      }
      appliedCount += 1;
      continue;
    }

    if (normalizedOp === 'delta') {
      const deltaNum = parseFiniteNumber(rawOp.value);
      if (deltaNum === null) {
        skip(index, rawOp, `delta requires a numeric value (got ${String(rawOp.value)})`);
        continue;
      }
      const loc = resolveParent(domainRoot, domain, tokens, { createTrackerParents: true });
      if (!loc) {
        skip(index, rawOp, `parent path not found for delta "${rawOp.path}"`);
        continue;
      }
      const current = readAtLocation(loc.parent, loc.leaf);
      const baseNum = current.exists ? parseFiniteNumber(current.value) : 0;
      if (current.exists && baseNum === null && current.value !== null && current.value !== undefined) {
        skip(index, rawOp, `delta target "${rawOp.path}" is not numeric`);
        continue;
      }
      const nextRaw = (baseNum ?? 0) + deltaNum;
      const coerced = coerceValueForPath(domain, tokens, nextRaw);
      if (!coerced.ok) {
        skip(index, rawOp, coerced.reason);
        continue;
      }
      const wrRes = writeAtLocation(loc.parent, loc.leaf, coerced.value, 'add');
      if (!wrRes.ok) {
        skip(index, rawOp, wrRes.reason);
        continue;
      }
      appliedCount += 1;
      continue;
    }

    // 'add' (including 'insert') or 'replace'
    if (!Object.hasOwn(rawOp, 'value')) {
      skip(index, rawOp, `${normalizedOp} requires a "value" field`);
      continue;
    }
    const coerced = coerceValueForPath(domain, tokens, rawOp.value);
    if (!coerced.ok) {
      skip(index, rawOp, coerced.reason);
      continue;
    }

    const createParents = normalizedOp === 'add';
    const loc = resolveParent(domainRoot, domain, tokens, { createTrackerParents: createParents });
    if (!loc) {
      skip(index, rawOp, `parent path not found for ${normalizedOp} "${rawOp.path}"`);
      continue;
    }
    const wrRes = writeAtLocation(loc.parent, loc.leaf, coerced.value, normalizedOp);
    if (!wrRes.ok) {
      skip(index, rawOp, wrRes.reason);
      continue;
    }
    appliedCount += 1;
  }

  return {
    lingxi: conformLingxiState(working.lingxi),
    qiyun: conformQiyunState(working.qiyun),
    appliedCount,
    skippedOps,
    warnings,
  };
}

async function runSerializedPerFloor(queueKey, task) {
  const prev = floorWriteQueues.get(queueKey) || Promise.resolve();
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const tail = prev.then(() => gate, () => gate);
  floorWriteQueues.set(queueKey, tail);

  await prev.catch((err) => {
    warnOnce(`前置楼层写入队列异常已隔离：${err?.message || '异常'}`);
  });

  try {
    return await task();
  } finally {
    release();
    if (floorWriteQueues.get(queueKey) === tail) {
      floorWriteQueues.delete(queueKey);
    }
  }
}

function cloneDetachedJson(val) {
  if (val === null || val === undefined || typeof val !== 'object') return val;
  try {
    return structuredClone(val);
  } catch (err) {
    void err;
    return sanitizeJsonSafe(val);
  }
}

function deepJsonEqual(a, b) {
  if (Object.is(a, b)) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (!deepJsonEqual(a[i], b[i])) return false;
    }
    return true;
  }
  const keysA = Object.keys(a).filter((k) => a[k] !== undefined);
  const keysB = Object.keys(b).filter((k) => b[k] !== undefined);
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    if (!Object.hasOwn(b, k) || !deepJsonEqual(a[k], b[k])) return false;
  }
  return true;
}

/**
 * Serialized write guard for parallel floor variables (`dy_lingxi` & `dy_qiyun`).
 * - When `coordinator` is supplied, uses the host-wide single Promise write queue, 13-step external
 *   busy budget, and 5-point target identity verification (PLAN v2 P0-01 / P0-03 / P0-04).
 * - Standalone calls fall back to per-`(chatId, floorIdx)` Promise serialization while still
 *   enforcing callback execution check, independent read-back verification, and post-lock `onAfterWrite`.
 * - Strictly mutates ONLY `vars.dy_lingxi` and `vars.dy_qiyun`, NEVER replacing the bucket or touching `stat_data`.
 */
export async function writeParallelFloorStateSerialized({
  chatId = 'default',
  floorIdx,
  swipeId,
  updater,
  updateVariablesWith,
  getVariables,
  readIndependentVariables,
  waitForMvuIdle,
  onAfterWrite,
  coordinator = null,
  target = null,
  verifyTarget: explicitVerifyTarget = null,
} = {}) {
  if (!Number.isInteger(floorIdx) || floorIdx < 0) {
    return { ok: false, status: 'failed', reason: 'invalid_floor_idx', evidenceLevel: 'none' };
  }
  if (typeof updater !== 'function') {
    return { ok: false, status: 'failed', reason: 'missing_updater', evidenceLevel: 'none' };
  }
  if (typeof updateVariablesWith !== 'function') {
    return { ok: false, status: 'failed', reason: 'missing_update_variables_with', evidenceLevel: 'none' };
  }

  const normalizedChatId = cleanStr(chatId, 'default');
  const normalizedSwipeId = Number.isInteger(swipeId) ? swipeId : (swipeId ?? null);
  const targetOption = { type: 'message', message_id: floorIdx };
  const effectiveTarget =
    target ||
    (coordinator && typeof coordinator.captureTarget === 'function'
      ? coordinator.captureTarget({
          scopeType: 'message',
          chatId: normalizedChatId,
          floorIdx,
          swipeId: Number.isInteger(swipeId) ? swipeId : undefined,
        })
      : {
          scopeType: 'message',
          chatId: normalizedChatId,
          floorIdx,
          swipeId: normalizedSwipeId,
        });

  const performLockedCommit = async ({ verifyTarget: coordVerify, targetSummary } = {}) => {
    const checkTarget = (phase) => {
      if (typeof explicitVerifyTarget === 'function') {
        const r = explicitVerifyTarget(phase);
        if (r && r.ok === false) return r;
      }
      if (typeof coordVerify === 'function') {
        const r = coordVerify(phase);
        if (r && r.ok === false) return r;
      }
      return { ok: true };
    };

    const resolvedTargetSummary = targetSummary || {
      scopeType: 'message',
      chatId: normalizedChatId,
      floorIdx,
      swipeId: normalizedSwipeId,
    };

    invalidateParallelReadCacheForAll();

    const preWriteCheck = checkTarget('pre-write');
    if (!preWriteCheck.ok) {
      return {
        ok: false,
        status: preWriteCheck.status || 'stale',
        stale: preWriteCheck.status === 'stale' || preWriteCheck.status === undefined,
        reason: preWriteCheck.reason || 'target_stale_pre_write',
        chatId: normalizedChatId,
        floorIdx,
        swipeId: normalizedSwipeId,
        target: resolvedTargetSummary,
        evidenceLevel: 'none',
        lingxi: null,
        qiyun: null,
      };
    }

    let wroteLingxi = false;
    let wroteQiyun = false;
    let writtenLingxi = null;
    let writtenQiyun = null;
    let deferredPromise = null;
    let updaterExecuted = false;
    let staleAbortReason = '';

    const commitIntoBucket = (vars, nextState) => {
      const cbCheck = checkTarget('in-callback');
      if (!cbCheck.ok) {
        staleAbortReason = cbCheck.reason || 'target_stale_in_callback';
        return vars;
      }
      const bucket = vars && typeof vars === 'object' && !Array.isArray(vars) ? vars : {};
      if (nextState && typeof nextState === 'object') {
        if (Object.hasOwn(nextState, 'lingxi') && nextState.lingxi !== undefined) {
          wroteLingxi = true;
          writtenLingxi = conformLingxiState(nextState.lingxi);
          // Store a detached clone so independent read-back never compares identical object references!
          bucket[PARALLEL_LINGXI_KEY] = cloneDetachedJson(writtenLingxi);
        } else if (bucket[PARALLEL_LINGXI_KEY] && typeof bucket[PARALLEL_LINGXI_KEY] === 'object') {
          writtenLingxi = conformLingxiState(bucket[PARALLEL_LINGXI_KEY]);
        }

        if (Object.hasOwn(nextState, 'qiyun') && nextState.qiyun !== undefined) {
          wroteQiyun = true;
          writtenQiyun = conformQiyunState(nextState.qiyun);
          bucket[PARALLEL_QIYUN_KEY] = cloneDetachedJson(writtenQiyun);
        } else if (bucket[PARALLEL_QIYUN_KEY] && typeof bucket[PARALLEL_QIYUN_KEY] === 'object') {
          writtenQiyun = conformQiyunState(bucket[PARALLEL_QIYUN_KEY]);
        }
      }
      return bucket;
    };

    const isAsyncUpdater = updater.constructor && updater.constructor.name === 'AsyncFunction';

    if (isAsyncUpdater) {
      let currentVars = null;
      if (typeof getVariables === 'function') {
        currentVars = await getVariables(targetOption);
      }
      const afterReadCheck = checkTarget('pre-async-updater');
      if (!afterReadCheck.ok) {
        return {
          ok: false,
          status: afterReadCheck.status || 'stale',
          stale: true,
          reason: afterReadCheck.reason || 'target_stale_before_async_updater',
          chatId: normalizedChatId,
          floorIdx,
          swipeId: normalizedSwipeId,
          target: resolvedTargetSummary,
          evidenceLevel: 'none',
          lingxi: null,
          qiyun: null,
        };
      }
      const curLingxiRaw = currentVars?.[PARALLEL_LINGXI_KEY];
      const curQiyunRaw = currentVars?.[PARALLEL_QIYUN_KEY];
      const nextState = await updater({
        lingxi: conformLingxiState(curLingxiRaw),
        qiyun: conformQiyunState(curQiyunRaw),
        hasExistingLingxi: Boolean(curLingxiRaw && typeof curLingxiRaw === 'object'),
        hasExistingQiyun: Boolean(curQiyunRaw && typeof curQiyunRaw === 'object'),
        floorIdx,
        swipeId: normalizedSwipeId,
      });

      const beforeCommitCheck = checkTarget('pre-async-commit');
      if (!beforeCommitCheck.ok) {
        return {
          ok: false,
          status: beforeCommitCheck.status || 'stale',
          stale: true,
          reason: beforeCommitCheck.reason || 'target_stale_after_async_updater',
          chatId: normalizedChatId,
          floorIdx,
          swipeId: normalizedSwipeId,
          target: resolvedTargetSummary,
          evidenceLevel: 'none',
          lingxi: null,
          qiyun: null,
        };
      }

      await updateVariablesWith((vars) => {
        updaterExecuted = true;
        return commitIntoBucket(vars, nextState);
      }, targetOption);
    } else {
      await updateVariablesWith((vars) => {
        const preSyncCheck = checkTarget('in-callback-entry');
        if (!preSyncCheck.ok) {
          staleAbortReason = preSyncCheck.reason || 'target_stale_in_callback';
          updaterExecuted = true;
          return vars;
        }
        updaterExecuted = true;
        const bucket = vars && typeof vars === 'object' && !Array.isArray(vars) ? vars : {};
        const curLingxiRaw = bucket[PARALLEL_LINGXI_KEY];
        const curQiyunRaw = bucket[PARALLEL_QIYUN_KEY];
        const nextState = updater({
          lingxi: conformLingxiState(curLingxiRaw),
          qiyun: conformQiyunState(curQiyunRaw),
          hasExistingLingxi: Boolean(curLingxiRaw && typeof curLingxiRaw === 'object'),
          hasExistingQiyun: Boolean(curQiyunRaw && typeof curQiyunRaw === 'object'),
          floorIdx,
          swipeId: normalizedSwipeId,
        });
        if (nextState && typeof nextState.then === 'function') {
          deferredPromise = nextState;
          return bucket;
        }
        return commitIntoBucket(bucket, nextState);
      }, targetOption);

      if (deferredPromise) {
        const resolvedNext = await deferredPromise;
        updaterExecuted = false;
        await updateVariablesWith((vars) => {
          updaterExecuted = true;
          return commitIntoBucket(vars, resolvedNext);
        }, targetOption);
      }
    }

    invalidateParallelReadCacheForAll();

    if (staleAbortReason) {
      return {
        ok: false,
        status: 'stale',
        stale: true,
        reason: staleAbortReason,
        chatId: normalizedChatId,
        floorIdx,
        swipeId: normalizedSwipeId,
        target: resolvedTargetSummary,
        evidenceLevel: 'none',
        lingxi: null,
        qiyun: null,
      };
    }

    if (!updaterExecuted) {
      return {
        ok: false,
        status: 'failed',
        reason: 'updater_callback_not_executed',
        chatId: normalizedChatId,
        floorIdx,
        swipeId: normalizedSwipeId,
        target: resolvedTargetSummary,
        evidenceLevel: 'none',
        lingxi: null,
        qiyun: null,
      };
    }

    const postWriteCheck = checkTarget('post-write');
    if (!postWriteCheck.ok) {
      return {
        ok: false,
        status: 'needs_review',
        needsReview: true,
        reason: postWriteCheck.reason || 'target_changed_after_commit',
        chatId: normalizedChatId,
        floorIdx,
        swipeId: normalizedSwipeId,
        target: resolvedTargetSummary,
        evidenceLevel: 'uncertain',
        lingxi: null,
        qiyun: null,
      };
    }

    // P0-04: Independent read-back verification from host variables / floor swipe bucket
    const readbackReader =
      typeof readIndependentVariables === 'function'
        ? readIndependentVariables
        : typeof getVariables === 'function'
          ? getVariables
          : null;
    let evidenceLevel = 'callback-only';

    if (readbackReader && (wroteLingxi || wroteQiyun)) {
      let readbackVars = null;
      try {
        readbackVars = await readbackReader(targetOption);
      } catch (rbErr) {
        console.warn('[parallelFloorStore] independent readback threw:', rbErr);
        return {
          ok: false,
          status: 'needs_review',
          needsReview: true,
          reason: `readback_error:${rbErr?.message || 'unknown'}`,
          chatId: normalizedChatId,
          floorIdx,
          swipeId: normalizedSwipeId,
          target: resolvedTargetSummary,
          evidenceLevel: 'readback-error',
          lingxi: null,
          qiyun: null,
        };
      }

      const postReadbackTargetCheck = checkTarget('post-readback');
      if (!postReadbackTargetCheck.ok) {
        return {
          ok: false,
          status: 'needs_review',
          needsReview: true,
          reason: postReadbackTargetCheck.reason || 'target_changed_during_readback',
          chatId: normalizedChatId,
          floorIdx,
          swipeId: normalizedSwipeId,
          target: resolvedTargetSummary,
          evidenceLevel: 'uncertain',
          lingxi: null,
          qiyun: null,
        };
      }

      const lingxiOk = !wroteLingxi || (
        readbackVars &&
        typeof readbackVars === 'object' &&
        isPlainObject(readbackVars[PARALLEL_LINGXI_KEY]) &&
        readbackVars[PARALLEL_LINGXI_KEY] !== writtenLingxi &&
        deepJsonEqual(conformLingxiState(readbackVars[PARALLEL_LINGXI_KEY]), writtenLingxi)
      );
      const qiyunOk = !wroteQiyun || (
        readbackVars &&
        typeof readbackVars === 'object' &&
        isPlainObject(readbackVars[PARALLEL_QIYUN_KEY]) &&
        readbackVars[PARALLEL_QIYUN_KEY] !== writtenQiyun &&
        deepJsonEqual(conformQiyunState(readbackVars[PARALLEL_QIYUN_KEY]), writtenQiyun)
      );

      if (!lingxiOk || !qiyunOk) {
        return {
          ok: false,
          status: 'needs_review',
          needsReview: true,
          reason: 'readback_mismatch',
          chatId: normalizedChatId,
          floorIdx,
          swipeId: normalizedSwipeId,
          target: resolvedTargetSummary,
          evidenceLevel: 'readback-mismatch',
          lingxi: null,
          qiyun: null,
        };
      }
      evidenceLevel = 'host-readback';
    }

    return {
      ok: true,
      status: 'applied',
      evidenceLevel,
      chatId: normalizedChatId,
      floorIdx,
      swipeId: normalizedSwipeId,
      target: resolvedTargetSummary,
      lingxi: writtenLingxi,
      qiyun: writtenQiyun,
    };
  };

  if (coordinator && typeof coordinator.executeCoordinatedWrite === 'function') {
    return coordinator.executeCoordinatedWrite({
      target: effectiveTarget,
      performLocked: performLockedCommit,
      afterLockReleased: async (res) => {
        if (res?.ok && typeof onAfterWrite === 'function') {
          await onAfterWrite(res);
        }
      },
    });
  }

  // Standalone fallback (direct unit tests without a host coordinator):
  // Wait for external MVU idle BEFORE acquiring lock, release lock BEFORE firing `onAfterWrite`.
  if (typeof waitForMvuIdle === 'function') {
    const idleRes = await waitForMvuIdle();
    if (idleRes && typeof idleRes === 'object' && idleRes.ok === false) {
      return {
        ok: false,
        status: idleRes.status || 'blocked',
        blocked: true,
        reason: idleRes.reason || 'external_mvu_busy',
        chatId: normalizedChatId,
        floorIdx,
        swipeId: normalizedSwipeId,
        target: effectiveTarget,
        evidenceLevel: 'none',
        lingxi: null,
        qiyun: null,
      };
    }
  }

  const queueKey = JSON.stringify([normalizedChatId, floorIdx]);
  const result = await runSerializedPerFloor(queueKey, () =>
    performLockedCommit({ targetSummary: effectiveTarget })
  );

  if (result?.ok && typeof onAfterWrite === 'function') {
    await onAfterWrite(result);
  }
  return result;
}

/**
 * Weakly binds a resolved `parallelFloorState` to a live `statData` object reference
 * so prompt compilation can read it without mutating `statData` or adding circular imports.
 */
export function bindParallelFloorStateToStat(statData, parallelFloorState) {
  if (!statData || typeof statData !== 'object') return false;
  if (parallelFloorState === null || parallelFloorState === undefined) {
    statParallelStateMap.delete(statData);
    return false;
  }
  if (typeof parallelFloorState !== 'object') return false;
  statParallelStateMap.set(statData, parallelFloorState);
  return true;
}

/**
 * Retrieves the `parallelFloorState` previously bound to `statData`, or `null` if none.
 */
export function getParallelFloorStateForStat(statData) {
  if (!statData || typeof statData !== 'object') return null;
  return statParallelStateMap.get(statData) ?? null;
}
