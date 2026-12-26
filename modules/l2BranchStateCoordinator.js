/**
 * Branch-isolated state resolution, light-core governance tracking, and one-time
 * pre-upgrade legacy archive confirmation coordinator for W02–W04 L2 widgets.
 *
 * Pure browser/Node ES Module — zero third-party dependencies.
 */

import {
  PARALLEL_LINGXI_KEY,
  PARALLEL_QIYUN_KEY,
  getParallelFloorStateForStat,
} from '../core/parallelFloorStore.js';
import { warnOnce } from '../core/runtimeGuards.js';
import { sourceStat } from './fortuneView.js';
import {
  getHostPartitionId,
  isHostDestroyedForStore,
  readRealStWidgetBucketFromDisk,
  resolveHostRecord,
  runWithoutDebouncedSave,
} from './l2HostStoreCoordinator.js';

export const L2_WIDGET_METADATA_KEY = 'daoyuan_l2_widgets_v1';
export const L2_BRANCH_GOVERNANCE_KEY = 'daoyuan_l2_branch_governance_v1';
export const SUPPORTED_WIDGET_V2_VERSION = 2;
export const SUPPORTED_WIDGET_SCHEMA_VERSION = 4;

export const BRANCH_MANAGED_WIDGET_IDS = new Set([
  'xiuzhen-chat-group',
  'daoqu-yudie',
  'feiyin-lingqi',
]);

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_KNOWN_MANAGED_CHATS = 64;

let coordinatorWriteEpoch = 0;
let governanceOpSeq = 0;

/** @type {WeakMap<Array<any>, { writeEpoch: number, chatLen: number, headMsg: any, tailMsg: any, tailVarsLen: number, widgetsEverSeen: Set<string>, hasAnyLightCoreVars: boolean, hasMultiSwipe: boolean }>} */
const chatExistenceCache = new WeakMap();

/** @type {Map<string, Set<string>>} */
const knownManagedWidgetsByChatScope = new Map();

function cleanStr(val, fallback = '') {
  if (val === undefined || val === null) return fallback;
  const s = String(val).trim();
  return s || fallback;
}

function isPlainObject(val) {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return false;
  const proto = Object.getPrototypeOf(val);
  return proto === Object.prototype || proto === null;
}

function cloneSafe(val) {
  if (val === null || val === undefined || typeof val !== 'object') return val;
  try {
    return JSON.parse(JSON.stringify(val));
  } catch (err) {
    warnOnce(`分支状态克隆回退：${err?.message || '异常'}`);
    return val;
  }
}

export function isBranchManagedWidget(widgetId) {
  return BRANCH_MANAGED_WIDGET_IDS.has(cleanStr(widgetId));
}

export function bumpBranchCoordinatorWriteEpoch() {
  coordinatorWriteEpoch += 1;
  return coordinatorWriteEpoch;
}

function buildChatScopeKey(hostPartition, chatId) {
  return `${cleanStr(hostPartition, 'default-host')}::${cleanStr(chatId, 'default')}`;
}

export function rememberKnownManagedWidget(hostPartition, chatId, widgetId) {
  const cleanWid = cleanStr(widgetId);
  if (!isBranchManagedWidget(cleanWid)) return;
  const key = buildChatScopeKey(hostPartition, chatId);
  let set = knownManagedWidgetsByChatScope.get(key);
  if (!set) {
    if (knownManagedWidgetsByChatScope.size >= MAX_KNOWN_MANAGED_CHATS) {
      const oldest = knownManagedWidgetsByChatScope.keys().next().value;
      if (oldest) knownManagedWidgetsByChatScope.delete(oldest);
    }
    set = new Set();
    knownManagedWidgetsByChatScope.set(key, set);
  }
  set.add(cleanWid);
}

function isKnownManagedWidget(hostPartition, chatId, widgetId) {
  const key = buildChatScopeKey(hostPartition, chatId);
  return Boolean(knownManagedWidgetsByChatScope.get(key)?.has(cleanStr(widgetId)));
}

/**
 * Unconditional Class 5 inspection: detects future v2/schema versions, rollbackReadonly locks,
 * non-object payloads, circular references, or corrupted widget business structures.
 */
export function inspectRawMetadataHealth(widgetId, rawMeta) {
  if (rawMeta === undefined || rawMeta === null) {
    return { ok: true, empty: true };
  }
  if (!isPlainObject(rawMeta)) {
    return {
      ok: false,
      readonly: true,
      corrupted: true,
      reason: '组件元数据非合法普通对象，已启用只读保护',
    };
  }

  const v2 = rawMeta.v2;
  if (v2 !== undefined && v2 !== null && !isPlainObject(v2)) {
    return {
      ok: false,
      readonly: true,
      corrupted: true,
      reason: '组件 v2 信封结构损坏，已启用只读保护',
    };
  }
  if (v2?.version !== undefined && v2?.version !== null) {
    const ver = Number(v2.version);
    if (!Number.isFinite(ver) || ver > SUPPORTED_WIDGET_V2_VERSION) {
      return {
        ok: false,
        readonly: true,
        highVersion: true,
        version: v2.version,
        reason: `组件存档版本（v${String(v2.version)}）高于当前支持版本（v${SUPPORTED_WIDGET_V2_VERSION}），已启用只读保护`,
      };
    }
  }
  if (rawMeta.version !== undefined && rawMeta.version !== null && typeof rawMeta.version !== 'string') {
    const topVer = Number(rawMeta.version);
    if (!Number.isFinite(topVer) || topVer > SUPPORTED_WIDGET_V2_VERSION) {
      return {
        ok: false,
        readonly: true,
        highVersion: true,
        version: rawMeta.version,
        reason: `组件数据版本（${String(rawMeta.version)}）高于当前支持版本，已启用只读保护`,
      };
    }
  }
  if (rawMeta.schemaVersion !== undefined && rawMeta.schemaVersion !== null) {
    const schemaVer = Number(rawMeta.schemaVersion);
    if (!Number.isFinite(schemaVer) || schemaVer > SUPPORTED_WIDGET_SCHEMA_VERSION) {
      return {
        ok: false,
        readonly: true,
        highVersion: true,
        version: rawMeta.schemaVersion,
        reason: `组件结构版本（schemaVersion=${String(rawMeta.schemaVersion)}）高于当前支持版本，已启用只读保护`,
      };
    }
  }
  if (v2?.rollbackReadonly === true) {
    return {
      ok: false,
      readonly: true,
      rollbackReadonly: true,
      reason: '该组件已触发回档只读保护，禁止继续写入',
    };
  }

  // Structural check for circular references / forbidden own keys
  const seen = new Set();
  function walk(node, depth) {
    if (depth > 24) return '对象嵌套层级超出上限';
    if (node === null || node === undefined) return '';
    const t = typeof node;
    if (t === 'boolean' || t === 'string') return '';
    if (t === 'number') return Number.isFinite(node) ? '' : '包含非有限数值';
    if (t !== 'object') return `包含非法类型 ${t}`;
    if (seen.has(node)) return '包含循环引用';
    seen.add(node);
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i += 1) {
        const err = walk(node[i], depth + 1);
        if (err) {
          seen.delete(node);
          return err;
        }
      }
    } else {
      if (!isPlainObject(node)) {
        seen.delete(node);
        return '包含非普通对象实例';
      }
      for (const k of Object.keys(node)) {
        if (FORBIDDEN_KEYS.has(k)) {
          seen.delete(node);
          return `包含非法键名 ${k}`;
        }
        const err = walk(node[k], depth + 1);
        if (err) {
          seen.delete(node);
          return err;
        }
      }
    }
    seen.delete(node);
    return '';
  }

  const structErr = walk(rawMeta, 0);
  if (structErr) {
    return {
      ok: false,
      readonly: true,
      corrupted: true,
      reason: `组件存档结构损坏（${structErr}），已启用只读保护`,
    };
  }

  const unwrapped = unwrapLegacyBusinessObject(rawMeta);
  const cleanWid = cleanStr(widgetId);
  if (cleanWid === 'daoqu-yudie') {
    if (unwrapped.reports !== undefined && unwrapped.reports !== null && !isPlainObject(unwrapped.reports)) {
      return { ok: false, readonly: true, corrupted: true, reason: '道躯玉牒 reports 结构损坏，已启用只读保护' };
    }
  } else if (cleanWid === 'feiyin-lingqi') {
    if (unwrapped.contracts !== undefined && unwrapped.contracts !== null && !isPlainObject(unwrapped.contracts)) {
      return { ok: false, readonly: true, corrupted: true, reason: '绯印灵契 contracts 结构损坏，已启用只读保护' };
    }
    if (
      unwrapped.bloodlineTargets !== undefined &&
      unwrapped.bloodlineTargets !== null &&
      !Array.isArray(unwrapped.bloodlineTargets)
    ) {
      return { ok: false, readonly: true, corrupted: true, reason: '绯印灵契血脉记录结构损坏，已启用只读保护' };
    }
  } else if (cleanWid === 'xiuzhen-chat-group') {
    if (unwrapped.messages !== undefined && unwrapped.messages !== null && !Array.isArray(unwrapped.messages)) {
      return { ok: false, readonly: true, corrupted: true, reason: '诸天聊天群 messages 结构损坏，已启用只读保护' };
    }
  }

  return { ok: true, empty: Object.keys(rawMeta).length === 0 };
}

function unwrapLegacyBusinessObject(rawMeta) {
  if (!isPlainObject(rawMeta)) return {};
  for (const field of ['raw', 'data', 'state', 'payload']) {
    if (isPlainObject(rawMeta[field])) {
      return rawMeta[field];
    }
  }
  if (isPlainObject(rawMeta.v2)) {
    for (const field of ['payload', 'data', 'state']) {
      if (isPlainObject(rawMeta.v2[field])) {
        return rawMeta.v2[field];
      }
    }
  }
  return rawMeta;
}

export function hasMeaningfulLegacyBusinessData(widgetId, rawMeta) {
  if (!isPlainObject(rawMeta) || Object.keys(rawMeta).length === 0) return false;
  const obj = unwrapLegacyBusinessObject(rawMeta);
  if (!isPlainObject(obj)) return false;
  const cleanWid = cleanStr(widgetId);

  if (cleanWid === 'xiuzhen-chat-group') {
    if (Number(obj.points) > 0) return true;
    if (cleanStr(obj.lastSignInTime)) return true;
    if (Number(obj.unreadCount) > 0) return true;
    if (Array.isArray(obj.messages) && obj.messages.some((m) => m && m.id !== 'sys_welcome_real')) {
      return true;
    }
    if (Array.isArray(obj.bounties) && obj.bounties.length > 0) return true;
    if (Array.isArray(obj.dynamicMembers) && obj.dynamicMembers.length > 0) return true;
    return false;
  }

  if (cleanWid === 'daoqu-yudie') {
    if (isPlainObject(obj.reports)) {
      return Object.keys(obj.reports).some((k) => !k.startsWith('$') && isPlainObject(obj.reports[k]));
    }
    return false;
  }

  if (cleanWid === 'feiyin-lingqi') {
    if (isPlainObject(obj.contracts)) {
      const hasContract = Object.keys(obj.contracts).some((k) => {
        if (k.startsWith('$') || !isPlainObject(obj.contracts[k])) return false;
        const c = obj.contracts[k];
        return (
          (Array.isArray(c.crests) && c.crests.length > 0) ||
          Number(c.semenMarks) > 0 ||
          Boolean(cleanStr(c.currentPartner)) ||
          Boolean(c.hasCurse) ||
          Number(c.sexCount) > 0 ||
          Number(c.orgasmCount) > 0
        );
      });
      if (hasContract) return true;
    }
    if (isPlainObject(obj.heroState)) {
      if (Array.isArray(obj.heroState.crests) && obj.heroState.crests.length > 0) return true;
      if (obj.heroState.curseIrrigatedToday === true) return true;
      if (Number(obj.heroState.sexCount) > 0 || Number(obj.heroState.orgasmCount) > 0) return true;
    }
    if (Array.isArray(obj.bloodlineTargets) && obj.bloodlineTargets.length > 0) return true;
    return false;
  }

  return false;
}

export function summarizeLegacyBusinessData(widgetId, rawMeta) {
  const obj = unwrapLegacyBusinessObject(rawMeta);
  const cleanWid = cleanStr(widgetId);
  if (cleanWid === 'xiuzhen-chat-group') {
    const pts = Number.isFinite(Number(obj.points)) ? Math.max(0, Math.floor(Number(obj.points))) : 0;
    const msgs = Array.isArray(obj.messages)
      ? obj.messages.filter((m) => m && m.id !== 'sys_welcome_real').length
      : 0;
    const bounties = Array.isArray(obj.bounties) ? obj.bounties.length : 0;
    const bits = [`积分 ${pts}`, `消息 ${msgs} 条`];
    if (bounties > 0) bits.push(`悬赏 ${bounties} 项`);
    return `检测到升级前聊天群旧档（${bits.join(' · ')}），无法自动判定所属回复分支。`;
  }
  if (cleanWid === 'daoqu-yudie') {
    const count = isPlainObject(obj.reports)
      ? Object.keys(obj.reports).filter((k) => !k.startsWith('$') && isPlainObject(obj.reports[k])).length
      : 0;
    return `检测到升级前道躯玉牒旧档（含 ${count} 份历史档案），无法自动判定所属回复分支。`;
  }
  if (cleanWid === 'feiyin-lingqi') {
    const contractCount = isPlainObject(obj.contracts)
      ? Object.keys(obj.contracts).filter((k) => !k.startsWith('$') && isPlainObject(obj.contracts[k])).length
      : 0;
    const heroCrestCount = Array.isArray(obj.heroState?.crests) ? obj.heroState.crests.length : 0;
    const bits = [`人物契录 ${contractCount} 份`];
    if (heroCrestCount > 0) bits.push(`主角自身纹 ${heroCrestCount} 枚`);
    return `检测到升级前绯印灵契旧档（${bits.join(' · ')}），无法自动判定所属回复分支。`;
  }
  return '检测到升级前组件旧档，无法自动判定所属回复分支。';
}

export function extractLegacySnapshotForFloor(widgetId, rawMeta) {
  const obj = cloneSafe(unwrapLegacyBusinessObject(rawMeta)) || {};
  const cleanWid = cleanStr(widgetId);
  if (cleanWid === 'xiuzhen-chat-group') {
    return {
      initialized: true,
      isRealHostSeed: true,
      activeChannel: cleanStr(obj.activeChannel, 'chat'),
      sendModePref: cleanStr(obj.sendModePref, 'auto'),
      bufferOnly: Boolean(obj.bufferOnly),
      points: Number.isFinite(Number(obj.points)) ? Number(obj.points) : 0,
      lastSignInTime: cleanStr(obj.lastSignInTime),
      unreadCount: Number.isFinite(Number(obj.unreadCount)) ? Math.max(0, Number(obj.unreadCount)) : 0,
      memberCount: Number.isFinite(Number(obj.memberCount)) ? Number(obj.memberCount) : 128,
      messages: Array.isArray(obj.messages) ? obj.messages.slice(-40) : [],
      bounties: Array.isArray(obj.bounties) ? obj.bounties.slice(-8) : [],
      dynamicMembers: Array.isArray(obj.dynamicMembers) ? obj.dynamicMembers.slice(-24) : [],
      inboxLogs: Array.isArray(obj.inboxLogs) ? obj.inboxLogs.slice(0, 24) : [],
      settlementReceipts: isPlainObject(obj.settlementReceipts) ? obj.settlementReceipts : {},
    };
  }
  if (cleanWid === 'daoqu-yudie') {
    const reports = {};
    if (isPlainObject(obj.reports)) {
      for (const [k, v] of Object.entries(obj.reports)) {
        if (!k.startsWith('$') && isPlainObject(v)) reports[k] = v;
      }
    }
    const clearedKeys = {};
    if (isPlainObject(obj.clearedKeys)) {
      for (const [k, v] of Object.entries(obj.clearedKeys)) {
        if (!k.startsWith('$') && v) clearedKeys[k] = true;
      }
    }
    return {
      reports,
      clearedKeys,
      activeTargetKey: cleanStr(obj.activeTargetKey),
      syncStamp: Date.now(),
    };
  }
  if (cleanWid === 'feiyin-lingqi') {
    return {
      seededVersion: cleanStr(obj.seededVersion, 'v1'),
      contracts: isPlainObject(obj.contracts) ? obj.contracts : {},
      heroState: isPlainObject(obj.heroState) ? obj.heroState : { crests: [] },
      bloodlineTargets: Array.isArray(obj.bloodlineTargets) ? obj.bloodlineTargets : [],
      lastUpdatedAt: Date.now(),
    };
  }
  return obj;
}

function readRawMetaFromHostDeps(hostDeps, widgetId, ctx = null) {
  if (typeof hostDeps?.getWidgetStateRaw === 'function') {
    try {
      return hostDeps.getWidgetStateRaw(widgetId);
    } catch (err) {
      warnOnce(`读取原始组件状态失败（${widgetId}）：${err?.message || '异常'}`);
      return {};
    }
  }
  if (typeof hostDeps?.getWidgetState === 'function') {
    try {
      return hostDeps.getWidgetState(widgetId);
    } catch (err) {
      warnOnce(`读取组件状态失败（${widgetId}）：${err?.message || '异常'}`);
      return {};
    }
  }
  const store = ctx?.chatMetadata?.[L2_WIDGET_METADATA_KEY];
  if (isPlainObject(store) && Object.hasOwn(store, widgetId)) {
    return store[widgetId];
  }
  return {};
}

function findLatestValidAssistantFloor(chat) {
  if (!Array.isArray(chat) || chat.length === 0) return -1;
  for (let i = chat.length - 1; i >= 0; i -= 1) {
    const msg = chat[i];
    if (msg && typeof msg === 'object' && !msg.is_user && !msg.is_system) {
      return i;
    }
  }
  return -1;
}

export function resolveParallelContext(hostDeps = {}, statData = null) {
  const safeDeps = hostDeps && typeof hostDeps === 'object' ? hostDeps : {};
  let liveStat = statData;
  if (!liveStat && typeof safeDeps.getStatData === 'function') {
    try {
      liveStat = safeDeps.getStatData();
    } catch (err) {
      warnOnce(`获取 stat_data 失败：${err?.message || '异常'}`);
      liveStat = null;
    }
  }
  const origStat = liveStat && typeof liveStat === 'object' ? sourceStat(liveStat) : null;

  let pf = null;
  if (typeof safeDeps.getParallelFloorState === 'function') {
    try {
      pf = safeDeps.getParallelFloorState();
    } catch (err) {
      warnOnce(`调用 hostDeps.getParallelFloorState 失败：${err?.message || '异常'}`);
    }
  }
  if (!pf && typeof safeDeps.getFateState === 'function') {
    try {
      pf = safeDeps.getFateState()?.parallelFloorState || null;
    } catch (err) {
      warnOnce(`调用 hostDeps.getFateState 失败：${err?.message || '异常'}`);
    }
  }
  if (!pf && liveStat && typeof liveStat === 'object') {
    pf = getParallelFloorStateForStat(liveStat) || (origStat ? getParallelFloorStateForStat(origStat) : null);
  }

  const hostRec = resolveHostRecord(safeDeps, origStat || liveStat, '');
  let ctx = null;
  if (typeof safeDeps.getStContext === 'function') {
    try {
      ctx = safeDeps.getStContext();
    } catch (err) {
      warnOnce(`调用 hostDeps.getStContext 失败：${err?.message || '异常'}`);
    }
  }
  if (!ctx && hostRec?.getStContext) {
    try {
      ctx = hostRec.getStContext();
    } catch (err) {
      warnOnce(`调用 hostRecord.getStContext 失败：${err?.message || '异常'}`);
    }
  }

  const chat = Array.isArray(ctx?.chat) ? ctx.chat : null;
  const chatMetadata = isPlainObject(ctx?.chatMetadata) ? ctx.chatMetadata : null;

  let chatId = '';
  if (typeof safeDeps.getActiveChatId === 'function') {
    try {
      chatId = cleanStr(safeDeps.getActiveChatId(ctx));
    } catch (err) {
      warnOnce(`调用 hostDeps.getActiveChatId 失败：${err?.message || '异常'}`);
    }
  }
  if (!chatId && hostRec?.getActiveChatId && ctx) {
    try {
      chatId = cleanStr(hostRec.getActiveChatId(ctx));
    } catch (err) {
      warnOnce(`调用 hostRecord.getActiveChatId 失败：${err?.message || '异常'}`);
    }
  }
  if (!chatId) {
    chatId = cleanStr(ctx?.chatId || pf?.chatId || safeDeps.chatId || 'default', 'default');
  }

  const hostPartition = getHostPartitionId(safeDeps, origStat || liveStat, '') || hostRec?.hostId || 'default-host';

  let floorIdx = -1;
  if (chat && chat.length > 0) {
    if (
      pf &&
      pf.chatId === chatId &&
      Number.isInteger(pf.floorIdx) &&
      pf.floorIdx >= 0 &&
      pf.floorIdx < chat.length &&
      !chat[pf.floorIdx]?.is_user &&
      !chat[pf.floorIdx]?.is_system
    ) {
      floorIdx = pf.floorIdx;
    } else {
      floorIdx = findLatestValidAssistantFloor(chat);
    }
  } else if (Number.isInteger(pf?.floorIdx) && pf.floorIdx >= 0) {
    floorIdx = pf.floorIdx;
  }

  let swipeId = 0;
  if (chat && floorIdx >= 0 && floorIdx < chat.length) {
    const targetMsg = chat[floorIdx];
    if (Number.isInteger(targetMsg?.swipe_id) && targetMsg.swipe_id >= 0) {
      swipeId = targetMsg.swipe_id;
    } else if (pf && pf.chatId === chatId && pf.floorIdx === floorIdx && Number.isInteger(pf.swipeId)) {
      swipeId = pf.swipeId;
    }
  } else if (Number.isInteger(pf?.swipeId) && pf.swipeId >= 0) {
    swipeId = pf.swipeId;
  }

  return {
    pf,
    hostRec,
    ctx,
    chat,
    chatMetadata,
    chatId,
    hostPartition,
    floorIdx,
    swipeId,
    liveStat,
    origStat,
  };
}

function getGovernanceMap(chatMetadata) {
  if (!isPlainObject(chatMetadata)) return null;
  const gov = chatMetadata[L2_BRANCH_GOVERNANCE_KEY];
  return isPlainObject(gov) ? gov : null;
}

export function getWidgetGovernanceRecord(chatMetadata, widgetId) {
  const gov = getGovernanceMap(chatMetadata);
  const cleanWid = cleanStr(widgetId);
  if (!gov || !cleanWid || !Object.hasOwn(gov, cleanWid)) return null;
  return isPlainObject(gov[cleanWid]) ? gov[cleanWid] : null;
}

function createGovernanceOpId(widgetId, choice) {
  governanceOpSeq += 1;
  return `gov_${cleanStr(widgetId)}_${cleanStr(choice)}_${Date.now()}_${governanceOpSeq}`;
}

function hasFloorWriteMethod(pf) {
  return Boolean(pf && typeof pf === 'object' && typeof pf.ingestReplyXmlAndPatch === 'function');
}

function ensureWidgetGovernanceRecord(
  chatMetadata,
  {
    chatId,
    widgetId,
    source,
    legacyChoice = undefined,
    adoptedTarget = undefined,
    managedByLightCore = true,
    lastOpId = undefined,
    pendingChoice = undefined,
    pendingFloorTarget = undefined,
    needsReview = undefined,
    rawMetaForBackup = null,
  } = {}
) {
  if (!isPlainObject(chatMetadata)) return null;
  const cleanWid = cleanStr(widgetId);
  if (!cleanWid) return null;
  if (!isPlainObject(chatMetadata[L2_BRANCH_GOVERNANCE_KEY])) {
    chatMetadata[L2_BRANCH_GOVERNANCE_KEY] = {};
  }
  const govMap = chatMetadata[L2_BRANCH_GOVERNANCE_KEY];
  const prev = isPlainObject(govMap[cleanWid]) ? govMap[cleanWid] : null;
  let legacyBackup = prev?.legacyBackup || null;
  if (!legacyBackup && isPlainObject(rawMetaForBackup) && Object.keys(rawMetaForBackup).length > 0) {
    const alreadyManaged = Boolean(prev?.managedByLightCore || rawMetaForBackup.v2?.lightCoreManaged);
    if (!alreadyManaged) {
      legacyBackup = {
        backedUpAt: Date.now(),
        raw: cloneSafe(rawMetaForBackup),
      };
    }
  }
  const nextLegacyChoice = legacyChoice !== undefined ? legacyChoice : (prev?.legacyChoice ?? null);
  const nextAdoptedTarget = adoptedTarget !== undefined ? adoptedTarget : (prev?.adoptedTarget ?? null);
  const nextLastOpId = lastOpId !== undefined ? lastOpId : (prev?.lastOpId ?? null);
  const nextPendingChoice = pendingChoice !== undefined ? pendingChoice : (prev?.pendingChoice ?? null);
  const nextPendingFloorTarget =
    pendingFloorTarget !== undefined ? pendingFloorTarget : (prev?.pendingFloorTarget ?? null);
  const nextNeedsReview = needsReview !== undefined ? Boolean(needsReview) : Boolean(prev?.needsReview);

  const nextRecord = {
    schemaVersion: 1,
    chatId: cleanStr(chatId, prev?.chatId || 'default'),
    widgetId: cleanWid,
    managedByLightCore: Boolean(managedByLightCore),
    source: cleanStr(source, prev?.source || 'parallel-floor-write'),
    legacyChoice: nextLegacyChoice,
    adoptedTarget: nextAdoptedTarget,
    decidedAt: nextLegacyChoice ? Date.now() : (prev?.decidedAt || Date.now()),
    supportedVersion: SUPPORTED_WIDGET_V2_VERSION,
    ...(nextLastOpId ? { lastOpId: nextLastOpId } : {}),
    ...(nextPendingChoice ? { pendingChoice: nextPendingChoice } : {}),
    ...(nextPendingFloorTarget ? { pendingFloorTarget: cloneSafe(nextPendingFloorTarget) } : {}),
    ...(nextNeedsReview ? { needsReview: true } : {}),
    ...(legacyBackup ? { legacyBackup } : {}),
  };
  govMap[cleanWid] = nextRecord;
  return nextRecord;
}

/**
 * Lazy chat-wide existence scan across all floors & all swipes.
 * Cached by `WeakMap(chat)` + structural tail markers so normal renders are O(1) zero-scan.
 */
function scanChatExistenceCached(chat, hostPartition, chatId) {
  if (!Array.isArray(chat)) {
    return {
      widgetsEverSeen: new Set(),
      hasAnyLightCoreVars: false,
      hasMultiSwipe: false,
    };
  }
  const chatLen = chat.length;
  const headMsg = chatLen > 0 ? chat[0] : null;
  const tailMsg = chatLen > 0 ? chat[chatLen - 1] : null;
  const tailVarsLen = Array.isArray(tailMsg?.variables) ? tailMsg.variables.length : 0;

  const hit = chatExistenceCache.get(chat);
  if (
    hit &&
    hit.writeEpoch === coordinatorWriteEpoch &&
    hit.chatLen === chatLen &&
    hit.headMsg === headMsg &&
    hit.tailMsg === tailMsg &&
    hit.tailVarsLen === tailVarsLen
  ) {
    return hit;
  }

  const widgetsEverSeen = new Set();
  let hasAnyLightCoreVars = false;
  let hasMultiSwipe = false;

  for (let i = 0; i < chatLen; i += 1) {
    const msg = chat[i];
    if (!msg || typeof msg !== 'object') continue;
    if (Array.isArray(msg.swipes) && msg.swipes.length > 1) {
      hasMultiSwipe = true;
    }
    const varsList = Array.isArray(msg.variables)
      ? msg.variables
      : isPlainObject(msg.variables)
        ? Object.values(msg.variables)
        : [];
    for (let s = 0; s < varsList.length; s += 1) {
      const bucket = varsList[s];
      if (!isPlainObject(bucket)) continue;
      if (isPlainObject(bucket[PARALLEL_LINGXI_KEY])) {
        hasAnyLightCoreVars = true;
      }
      const qy = bucket[PARALLEL_QIYUN_KEY];
      if (isPlainObject(qy)) {
        hasAnyLightCoreVars = true;
        if (isPlainObject(qy.widgets)) {
          for (const wid of Object.keys(qy.widgets)) {
            if (isBranchManagedWidget(wid)) {
              widgetsEverSeen.add(wid);
              rememberKnownManagedWidget(hostPartition, chatId, wid);
            }
          }
        }
      }
    }
  }

  const entry = {
    writeEpoch: coordinatorWriteEpoch,
    chatLen,
    headMsg,
    tailMsg,
    tailVarsLen,
    widgetsEverSeen,
    hasAnyLightCoreVars,
    hasMultiSwipe,
  };
  chatExistenceCache.set(chat, entry);
  return entry;
}

function detectHostFloorVariableWriteCapability(hostDeps, pf) {
  if (hostDeps?.enforceLegacyBranchConfirm === true) return true;
  if (hostDeps?.hasFloorVariableCapability === true || pf?.hasFloorVariableCapability === true) return true;
  if (typeof hostDeps?.hasFloorVariableCapability === 'function') {
    try {
      if (hostDeps.hasFloorVariableCapability() === true) return true;
    } catch (err) {
      warnOnce(`探测 hasFloorVariableCapability 失败：${err?.message || '异常'}`);
    }
  }
  if (typeof pf?.hasFloorVariableCapability === 'function') {
    try {
      if (pf.hasFloorVariableCapability() === true) return true;
    } catch (err) {
      warnOnce(`探测 pf.hasFloorVariableCapability 失败：${err?.message || '异常'}`);
    }
  }
  if (typeof hostDeps?.updateVariablesWith === 'function') return true;
  if (typeof hostDeps?.getTavernHelper === 'function') {
    try {
      if (typeof hostDeps.getTavernHelper()?.updateVariablesWith === 'function') return true;
    } catch (err) {
      warnOnce(`探测 hostDeps.getTavernHelper 失败：${err?.message || '异常'}`);
    }
  }
  try {
    if (typeof globalThis?.TavernHelper?.updateVariablesWith === 'function') return true;
    if (
      typeof globalThis?.parent !== 'undefined' &&
      globalThis.parent &&
      globalThis.parent !== globalThis &&
      typeof globalThis.parent.TavernHelper?.updateVariablesWith === 'function'
    ) {
      return true;
    }
  } catch (err) {
    // Cross-origin frame access guard
    if (err?.name !== 'SecurityError') {
      warnOnce(`跨帧探测 TavernHelper.updateVariablesWith 回退：${err?.message || '异常'}`);
    }
  }
  return false;
}

export function isLightCoreIsolationActive({
  widgetId,
  hostDeps,
  pf,
  ctx,
  chat,
  chatMetadata,
  scanInfo,
  hostPartition,
  chatId,
  rawMeta,
} = {}) {
  if (!pf && !ctx) return false;
  if (hostDeps?.enforceLegacyBranchConfirm === true) return true;
  const govMap = getGovernanceMap(chatMetadata);
  if (govMap && Object.keys(govMap).length > 0) return true;
  if (rawMeta?.v2?.lightCoreManaged === true) return true;
  if (isKnownManagedWidget(hostPartition, chatId, widgetId)) return true;
  if (scanInfo?.hasAnyLightCoreVars || scanInfo?.widgetsEverSeen?.size > 0) return true;
  if (
    (Number.isInteger(pf?.qiyunSourceFloorIdx) && pf.qiyunSourceFloorIdx >= 0) ||
    (Number.isInteger(pf?.lingxiSourceFloorIdx) && pf.lingxiSourceFloorIdx >= 0) ||
    (isPlainObject(pf?.qiyun?.widgets) && Object.keys(pf.qiyun.widgets).length > 0)
  ) {
    return true;
  }
  if (scanInfo?.hasMultiSwipe) return true;
  if (detectHostFloorVariableWriteCapability(hostDeps, pf)) return true;
  return false;
}

function readWidgetSnapshotAlongSelectedChain(chat, pf, floorIdx, swipeId, widgetId) {
  const cleanWid = cleanStr(widgetId);
  if (Array.isArray(chat) && floorIdx >= 0 && floorIdx < chat.length) {
    for (let i = floorIdx; i >= 0; i -= 1) {
      const msg = chat[i];
      if (!msg || typeof msg !== 'object') continue;
      const sw = i === floorIdx ? swipeId : (Number.isInteger(msg.swipe_id) ? msg.swipe_id : 0);
      const bucket = msg.variables?.[sw];
      const widgetsMap = bucket?.[PARALLEL_QIYUN_KEY]?.widgets;
      if (isPlainObject(widgetsMap) && Object.hasOwn(widgetsMap, cleanWid)) {
        const entry = widgetsMap[cleanWid];
        if (entry === null || entry?.__dyCleared === true) {
          return { found: true, cleared: true, sourceFloorIdx: i, snapshot: {} };
        }
        if (isPlainObject(entry)) {
          return { found: true, cleared: false, sourceFloorIdx: i, snapshot: cloneSafe(entry) };
        }
      }
    }
    return { found: false, cleared: false, sourceFloorIdx: -1, snapshot: null };
  }

  // Fallback when only `pf` snapshot object is supplied without `ctx.chat`
  const pfWidgets = pf?.qiyun?.widgets;
  if (isPlainObject(pfWidgets) && Object.hasOwn(pfWidgets, cleanWid)) {
    const entry = pfWidgets[cleanWid];
    const srcIdx = Number.isInteger(pf?.qiyunSourceFloorIdx) ? pf.qiyunSourceFloorIdx : floorIdx;
    if (entry === null || entry?.__dyCleared === true) {
      return { found: true, cleared: true, sourceFloorIdx: srcIdx, snapshot: {} };
    }
    if (isPlainObject(entry)) {
      return { found: true, cleared: false, sourceFloorIdx: srcIdx, snapshot: cloneSafe(entry) };
    }
  }
  return { found: false, cleared: false, sourceFloorIdx: -1, snapshot: null };
}

/**
 * Resolves W02–W04 state strictly in P0-06 order ① → ② → ③ → ④ → ⑤.
 * Zero side effects on read: never writes to `chatMetadata` or floor variables during reading!
 */
export function resolveBranchWidgetState({ widgetId, hostDeps = {}, statData = null } = {}) {
  const cleanWid = cleanStr(widgetId);
  const pCtx = resolveParallelContext(hostDeps, statData);
  const rawMeta = readRawMetaFromHostDeps(hostDeps, cleanWid, pCtx.ctx);

  if (!isBranchManagedWidget(cleanWid)) {
    return {
      classification: 'passthrough',
      classNum: 0,
      isolated: false,
      readonly: false,
      state: isPlainObject(rawMeta) ? rawMeta : {},
      rawMeta,
      pCtx,
    };
  }

  // ⑤ Unconditional high-version / corrupted / rollbackReadonly protection
  const health = inspectRawMetadataHealth(cleanWid, rawMeta);
  if (!health.ok) {
    return {
      classification: 'readonly_protected',
      classNum: 5,
      isolated: true,
      readonly: true,
      highVersion: Boolean(health.highVersion),
      corrupted: Boolean(health.corrupted),
      reason: health.reason,
      state: {},
      rawMeta,
      pCtx,
    };
  }

  const scanInfo = scanChatExistenceCached(pCtx.chat, pCtx.hostPartition, pCtx.chatId);
  const active = isLightCoreIsolationActive({
    widgetId: cleanWid,
    hostDeps,
    pf: pCtx.pf,
    ctx: pCtx.ctx,
    chat: pCtx.chat,
    chatMetadata: pCtx.chatMetadata,
    scanInfo,
    hostPartition: pCtx.hostPartition,
    chatId: pCtx.chatId,
    rawMeta,
  });

  if (!active) {
    return {
      classification: 'legacy_harness_passthrough',
      classNum: 0,
      isolated: false,
      readonly: false,
      state: isPlainObject(rawMeta) ? rawMeta : {},
      rawMeta,
      pCtx,
    };
  }

  const gov = getWidgetGovernanceRecord(pCtx.chatMetadata, cleanWid);
  // If a previous legacy 'adopt' wrote to a floor without confirmed governance persistence,
  // keep it isolated as Class 4 so unconfirmed legacy data never leaks into badges/prompts/auto-analysis.
  if (
    gov &&
    gov.managedByLightCore !== true &&
    gov.pendingChoice === 'adopt' &&
    isPlainObject(gov.pendingFloorTarget)
  ) {
    return {
      classification: 'unconfirmed_legacy',
      classNum: 4,
      isolated: true,
      readonly: false,
      unconfirmedLegacy: true,
      needsReview: Boolean(gov.needsReview),
      pendingAdoptFloorTarget: cloneSafe(gov.pendingFloorTarget),
      legacySummary: sameArchiveTarget(gov.pendingFloorTarget, pCtx)
        ? '上次接入尚未确认，可在本回复继续接入或重新开始。'
        : `请先回到第 ${gov.pendingFloorTarget.floorIdx} 楼的第 ${gov.pendingFloorTarget.swipeId + 1} 条回复，完成上次旧档处理。`,
      state: {},
      rawMeta,
      pCtx,
    };
  }

  // ① & ② Current reply snapshot or upward inheritance strictly along selected swipe chain
  const chainHit = readWidgetSnapshotAlongSelectedChain(
    pCtx.chat,
    pCtx.pf,
    pCtx.floorIdx,
    pCtx.swipeId,
    cleanWid
  );
  if (chainHit.found) {
    rememberKnownManagedWidget(pCtx.hostPartition, pCtx.chatId, cleanWid);
    const isCurrentFloor = chainHit.sourceFloorIdx === pCtx.floorIdx;
    return {
      classification: chainHit.cleared
        ? isCurrentFloor
          ? 'current_cleared'
          : 'inherited_cleared'
        : isCurrentFloor
          ? 'current_floor_snapshot'
          : 'inherited_floor_snapshot',
      classNum: isCurrentFloor ? 1 : 2,
      isolated: true,
      readonly: false,
      sourceFloorIdx: chainHit.sourceFloorIdx,
      state: chainHit.snapshot || {},
      rawMeta,
      pCtx,
    };
  }

  // ③ No inheritable snapshot on current branch, BUT light-core governance marker exists
  //    OR any branch in this chat has (or had) `dy_qiyun.widgets[widgetId]`
  //    OR `chatMetadata` has no meaningful pre-upgrade legacy business data
  const everManaged =
    Boolean(gov?.managedByLightCore) ||
    rawMeta?.v2?.lightCoreManaged === true ||
    scanInfo.widgetsEverSeen.has(cleanWid) ||
    isKnownManagedWidget(pCtx.hostPartition, pCtx.chatId, cleanWid);

  if (everManaged || !hasMeaningfulLegacyBusinessData(cleanWid, rawMeta)) {
    return {
      classification: 'clean_initial',
      classNum: 3,
      isolated: true,
      readonly: false,
      state: {},
      rawMeta,
      pCtx,
    };
  }

  // ④ Pure pre-light-core legacy archive (`version <= SUPPORTED`):
  //    Silently isolated from background badges/prompts/scans/pending; prompts 3-choice once in UI!
  return {
    classification: 'unconfirmed_legacy',
    classNum: 4,
    isolated: true,
    readonly: false,
    unconfirmedLegacy: true,
    legacySummary: summarizeLegacyBusinessData(cleanWid, rawMeta),
    state: {},
    rawMeta,
    pCtx,
  };
}

export function shouldBlockUnconfirmedLegacyHydration({ widgetId, hostDeps = {}, statData = null } = {}) {
  const cleanWid = cleanStr(widgetId);
  if (!isBranchManagedWidget(cleanWid)) return false;
  const res = resolveBranchWidgetState({ widgetId: cleanWid, hostDeps, statData });
  return res.classNum === 4 || res.classNum === 5;
}

export function recordLightCoreGovernanceOnWrite({
  widgetId,
  hostDeps = {},
  statData = null,
  source = 'parallel-floor-write',
} = {}) {
  const cleanWid = cleanStr(widgetId);
  if (!isBranchManagedWidget(cleanWid)) return null;
  const pCtx = resolveParallelContext(hostDeps, statData);
  rememberKnownManagedWidget(pCtx.hostPartition, pCtx.chatId, cleanWid);
  if (!pCtx.chatMetadata) return null;
  const rawMeta = readRawMetaFromHostDeps(hostDeps, cleanWid, pCtx.ctx);
  return ensureWidgetGovernanceRecord(pCtx.chatMetadata, {
    chatId: pCtx.chatId,
    widgetId: cleanWid,
    source,
    rawMetaForBackup: rawMeta,
  });
}

async function triggerHostMetadataSave(ctx, { requireStrictBool = false } = {}) {
  if (!ctx || typeof ctx !== 'object') {
    if (requireStrictBool) {
      return {
        ok: false,
        mode: 'missing_ctx',
        strictConfirmed: false,
        ack: undefined,
        reason: '宿主上下文缺失，无法确认元数据保存',
      };
    }
    return { ok: true, mode: 'memory_only', strictConfirmed: false, ack: undefined };
  }
  if (typeof ctx.saveMetadata === 'function') {
    try {
      const ack = await ctx.saveMetadata();
      if (ack === false) {
        return {
          ok: false,
          mode: 'saveMetadata',
          strictConfirmed: false,
          ack,
          reason: '宿主元数据保存返回失败',
        };
      }
      if (ack === true) {
        return {
          ok: true,
          mode: 'saveMetadata',
          strictConfirmed: true,
          ack,
        };
      }
      // Standard ST returns `undefined` on both HTTP 200 and lock-timeout/503;
      // callers must verify via disk readback when supported, or reject when offline.
      return {
        ok: !requireStrictBool,
        mode: 'saveMetadata',
        strictConfirmed: false,
        indeterminateAck: true,
        ack,
        ...(requireStrictBool
          ? { reason: '宿主元数据保存未返回明确确认（可能等待锁超时或异常）' }
          : {}),
      };
    } catch (err) {
      return {
        ok: false,
        mode: 'saveMetadata',
        strictConfirmed: false,
        ack: undefined,
        reason: `宿主元数据保存失败：${err?.message || '异常'}`,
      };
    }
  }
  if (typeof ctx.saveMetadataDebounced === 'function') {
    try {
      ctx.saveMetadataDebounced();
      return {
        ok: !requireStrictBool,
        mode: 'debounced',
        strictConfirmed: false,
        indeterminateAck: true,
        ack: undefined,
        ...(requireStrictBool
          ? { reason: '宿主仅提供防抖保存接口，无法独立确认元数据已落盘' }
          : {}),
      };
    } catch (err) {
      return {
        ok: false,
        mode: 'debounced',
        strictConfirmed: false,
        ack: undefined,
        reason: `宿主元数据防抖保存失败：${err?.message || '异常'}`,
      };
    }
  }
  return {
    ok: !requireStrictBool,
    mode: 'memory_only',
    strictConfirmed: false,
    ack: undefined,
    ...(requireStrictBool ? { reason: '宿主未提供元数据保存接口，无法确认保存结果' } : {}),
  };
}

async function verifyGovernanceMetadataOnDisk({
  hostDeps,
  statData,
  widgetId,
  expectedChatId,
  expectedChoice,
  expectedOpId,
  requireBackup = false,
} = {}) {
  const cleanWid = cleanStr(widgetId);
  const diskRes = await readRealStWidgetBucketFromDisk(hostDeps, { widgetId: cleanWid, statData });
  if (!diskRes?.supported) {
    return { supported: false, ok: false, evidenceLevel: 'offline_no_disk_backend' };
  }
  if (!diskRes.ok) {
    return {
      supported: true,
      ok: false,
      reason: '独立读回磁盘聊天元数据失败（可能网络异常、读盘被拒或已切聊）',
    };
  }
  if (expectedChatId && diskRes.chatId && diskRes.chatId !== expectedChatId) {
    return {
      supported: true,
      ok: false,
      reason: '磁盘聊天元数据与原目标聊天不一致',
    };
  }
  const diskGov = diskRes.meta?.[L2_BRANCH_GOVERNANCE_KEY]?.[cleanWid];
  if (!isPlainObject(diskGov)) {
    return {
      supported: true,
      ok: false,
      reason: '磁盘聊天元数据中未读到对应的旧档治理记录',
    };
  }
  if (diskGov.managedByLightCore !== true) {
    return {
      supported: true,
      ok: false,
      reason: '磁盘旧档治理记录尚未标记托管确认',
    };
  }
  if (expectedChoice && diskGov.legacyChoice !== expectedChoice) {
    return {
      supported: true,
      ok: false,
      reason: `磁盘旧档治理记录选择不一致（期望 ${expectedChoice}）`,
    };
  }
  if (expectedChatId && cleanStr(diskGov.chatId) !== cleanStr(expectedChatId)) {
    return {
      supported: true,
      ok: false,
      reason: '磁盘旧档治理记录聊天标识不一致',
    };
  }
  if (expectedOpId && cleanStr(diskGov.lastOpId) !== cleanStr(expectedOpId)) {
    return {
      supported: true,
      ok: false,
      reason: '磁盘旧档治理记录操作凭据不一致，无法确认本次保存已落盘',
    };
  }
  if (requireBackup && !isPlainObject(diskGov.legacyBackup)) {
    return {
      supported: true,
      ok: false,
      reason: '磁盘旧档治理记录缺少可恢复备份',
    };
  }
  return {
    supported: true,
    ok: true,
    evidenceLevel: 'disk_readback',
    diskGov,
  };
}

// Only an opaque, session-local message identity crosses the widget bridge.
const branchMessageIds = new WeakMap();
let branchMessageSeq = 0;
export function getBranchWriteTarget(hostDeps, statData) {
  const { hostPartition, chatId, chat, floorIdx, swipeId } = resolveParallelContext(hostDeps, statData);
  const msg = chat?.[floorIdx];
  if (!msg || typeof msg !== 'object') return null;
  if (!branchMessageIds.has(msg)) branchMessageIds.set(msg, ++branchMessageSeq);
  const key = JSON.stringify([hostPartition, chatId, floorIdx, swipeId, branchMessageIds.get(msg)]);
  return { chatId, floorIdx, swipeId, key };
}

function verifyFloorSnapshotReadback(widgetId, readback, expectedSnap) {
  if (!isPlainObject(readback)) {
    return { ok: false, reason: '楼层快照独立读回校验未找到写入结果，已保留可恢复数据' };
  }
  if (widgetId === 'xiuzhen-chat-group' && isPlainObject(expectedSnap)) {
    if (
      expectedSnap.lastSignInTime !== undefined &&
      String(readback.lastSignInTime ?? '') !== String(expectedSnap.lastSignInTime ?? '')
    ) {
      return { ok: false, reason: '楼层签到时间读回不一致，已阻止误报成功' };
    }
    if (
      expectedSnap.points !== undefined &&
      Number.isFinite(Number(expectedSnap.points)) &&
      Number(readback.points) !== Number(expectedSnap.points)
    ) {
      return { ok: false, reason: '楼层群积分读回不一致，已阻止误报成功' };
    }
    if (isPlainObject(expectedSnap.settlementReceipts)) {
      const rbReceipts = isPlainObject(readback.settlementReceipts) ? readback.settlementReceipts : null;
      if (!rbReceipts) {
        return { ok: false, reason: '楼层结算凭据读回缺失，已阻止误报成功' };
      }
      for (const [rk, rv] of Object.entries(expectedSnap.settlementReceipts)) {
        if (!Object.hasOwn(rbReceipts, rk) || rbReceipts[rk]?.phase !== rv?.phase ||
            rbReceipts[rk]?.opId !== rv?.opId || rbReceipts[rk]?.swipeId !== rv?.swipeId ||
            rbReceipts[rk]?.floorIdx !== rv?.floorIdx) {
          return { ok: false, reason: '楼层结算凭据阶段读回不一致，已阻止误报成功' };
        }
      }
    }
  }
  return { ok: true };
}

/**
 * Awaited parallel-floor snapshot writer for W02–W04.
 * NEVER mutates `pf.qiyun.widgets[widgetId]` in memory unless `ingestReplyXmlAndPatch` succeeds
 * AND target identity remains valid.
 * Always ignores defective `pfOverride` clones that lack `ingestReplyXmlAndPatch`, falling back
 * to the bridge's live `pCtx.pf`.
 */
export async function syncWidgetSnapshotToParallelFloor({
  widgetId,
  snapshot,
  hostDeps = {},
  statData = null,
  pfOverride = null,
  silentSelfRefresh = true,
  isLegacyAdopt = false,
  deferGovernanceFinalize = false,
} = {}) {
  const cleanWid = cleanStr(widgetId);
  if (!isBranchManagedWidget(cleanWid)) {
    return { ok: true, passthrough: true, status: 'passthrough' };
  }

  const resolved = resolveBranchWidgetState({ widgetId: cleanWid, hostDeps, statData });
  if (resolved.classNum === 5) {
    return {
      ok: false,
      status: 'blocked',
      readonly: true,
      reason: resolved.reason || '当前组件处于只读保护状态，禁止写入',
    };
  }
  if (resolved.classNum === 4 && !isLegacyAdopt) {
    return {
      ok: false,
      status: 'blocked',
      unconfirmedLegacy: true,
      reason: '检测到待确认的升级前旧档，请先在组件顶部选择「接入当前分支」或「从当前分支重新开始」',
    };
  }
  if (!resolved.isolated && !pfOverride) {
    return { ok: true, passthrough: true, status: 'memory_only' };
  }

  const { pCtx } = resolved;
  // F03.1: Ignore defective `pfOverride` clones that lack `ingestReplyXmlAndPatch`;
  // fall back to live `pCtx.pf` resolved by the bridge layer.
  const pf = hasFloorWriteMethod(pfOverride)
    ? pfOverride
    : hasFloorWriteMethod(pCtx.pf)
      ? pCtx.pf
      : null;
  const safeSnap = cloneSafe(isPlainObject(snapshot) ? snapshot : {});

  if (!pf) {
    return {
      ok: false,
      status: 'failed',
      reason: '当前楼层变量写入通道未就绪，已保留可恢复数据',
      recoverableSnapshot: safeSnap,
    };
  }

  const originChatId = pCtx.chatId;
  const originFloorIdx = pCtx.floorIdx;
  const originSwipeId = pCtx.swipeId;
  const originMsgRef = Array.isArray(pCtx.chat) && originFloorIdx >= 0 ? pCtx.chat[originFloorIdx] : null;

  if (originFloorIdx < 0) {
    return {
      ok: false,
      status: 'blocked',
      reason: '当前尚无有效回复楼层可写入，请生成回复后再试',
      recoverableSnapshot: safeSnap,
    };
  }

  let writeRes;
  try {
    writeRes = await pf.ingestReplyXmlAndPatch(
      {
        dyPatch: {
          found: true,
          ops: [{ op: 'add', path: `/qiyun/widgets/${cleanWid}`, value: safeSnap }],
        },
      },
      {
        channel: 'ui-action',
        force: true,
        silentSelfRefresh: silentSelfRefresh !== false,
        chatId: originChatId,
        floorIdx: originFloorIdx,
        swipeId: originSwipeId,
      }
    );
  } catch (err) {
    return {
      ok: false,
      status: 'failed',
      reason: `写入平行楼层快照失败：${err?.message || '未知异常'}`,
      recoverableSnapshot: safeSnap,
    };
  }

  if (!writeRes?.ok) {
    return {
      ok: false,
      status: writeRes?.status || 'failed',
      reason: writeRes?.reason || '平行楼层快照保存未确认，已保留原数据',
      recoverableSnapshot: safeSnap,
    };
  }

  // Re-verify live host & target branch identity after await!
  const postCtx = resolveParallelContext(hostDeps, null);
  if (
    isHostDestroyedForStore(hostDeps, pCtx.origStat || pCtx.liveStat, '') ||
    (originChatId && postCtx.chatId && postCtx.chatId !== originChatId) ||
    (originMsgRef && Array.isArray(postCtx.chat) && postCtx.chat[originFloorIdx] !== originMsgRef) ||
    (originMsgRef &&
      Array.isArray(postCtx.chat) &&
      Number.isInteger(postCtx.chat[originFloorIdx]?.swipe_id) &&
      postCtx.chat[originFloorIdx].swipe_id !== originSwipeId)
  ) {
    return {
      ok: false,
      status: 'stale',
      reason: '保存等待期间聊天或回复分支已切换，未覆盖当前界面',
      recoverableSnapshot: safeSnap,
    };
  }

  // Independent readback check from floor bucket (when chat array is accessible) or writeRes.qiyun
  const floorReadback = Array.isArray(postCtx.chat)
    ? postCtx.chat[originFloorIdx]?.variables?.[originSwipeId]?.[PARALLEL_QIYUN_KEY]?.widgets?.[cleanWid]
    : writeRes.qiyun?.widgets?.[cleanWid];
  const rbCheck = verifyFloorSnapshotReadback(cleanWid, floorReadback, safeSnap);
  if (!rbCheck.ok) {
    return {
      ok: false,
      status: 'failed',
      reason: rbCheck.reason,
      recoverableSnapshot: safeSnap,
    };
  }

  if (writeRes.qiyun && isPlainObject(pf)) {
    pf.qiyun = cloneSafe(writeRes.qiyun);
  }
  bumpBranchCoordinatorWriteEpoch();

  if (!deferGovernanceFinalize) {
    rememberKnownManagedWidget(pCtx.hostPartition, originChatId, cleanWid);
    if (pCtx.chatMetadata) {
      ensureWidgetGovernanceRecord(pCtx.chatMetadata, {
        chatId: originChatId,
        widgetId: cleanWid,
        source: isLegacyAdopt ? 'legacy-adopted' : 'parallel-floor-write',
        ...(isLegacyAdopt
          ? {
              legacyChoice: 'adopted',
              adoptedTarget: {
                chatId: originChatId,
                floorIdx: originFloorIdx,
                swipeId: originSwipeId,
                at: Date.now(),
              },
            }
          : {}),
        rawMetaForBackup: resolved.rawMeta,
      });
    }
  }

  return {
    ok: true,
    status: writeRes.status || 'applied',
    qiyun: writeRes.qiyun,
    snapshot: cloneSafe(floorReadback),
    target: {
      chatId: originChatId,
      floorIdx: originFloorIdx,
      swipeId: originSwipeId,
    },
  };
}

const activeLegacyChoices = new Set();

function sameArchiveTarget(target, ctx) {
  return target.chatId === ctx.chatId && target.floorIdx === ctx.floorIdx && target.swipeId === ctx.swipeId;
}

function sameArchiveSnapshot(actual, expected) {
  if (actual === expected) return true;
  if (Array.isArray(expected)) {
    return Array.isArray(actual) && actual.length === expected.length &&
      expected.every((v, i) => sameArchiveSnapshot(actual[i], v));
  }
  if (!isPlainObject(actual) || !isPlainObject(expected)) return false;
  const keys = Object.keys(expected);
  return keys.length === Object.keys(actual).length &&
    keys.every((k) => Object.hasOwn(actual, k) && sameArchiveSnapshot(actual[k], expected[k]));
}

/**
 * Executes the player's one-time choice for a Class 4 pre-upgrade legacy archive:
 * - `'adopt'` ("接入当前分支"): backup+opId -> write/verify target floor (skip re-import if already written)
 *   -> register governance -> saveMetadata -> independent disk readback (or strict `=== true` offline)
 *   -> finalize knownManaged + compat mirror + UI notify.
 * - `'restart'` ("从当前分支重新开始"): backup+opId -> clear any previously unconfirmed adopt floor
 *   -> register governance -> saveMetadata -> independent disk readback (or strict `=== true` offline)
 *   -> finalize knownManaged + UI notify.
 * - `'defer'` ("稍后决定"): closes banner for current render without mutating any business or governance data.
 */
export async function executeLegacyArchiveChoice({
  widgetId,
  choice,
  hostDeps = {},
  statData = null,
} = {}) {
  const cleanWid = cleanStr(widgetId);
  const cleanChoice = cleanStr(choice).toLowerCase();
  if (!['adopt', 'restart', 'defer'].includes(cleanChoice)) {
    return { ok: false, status: 'failed', reason: `无效的旧档确认选项：${String(choice)}` };
  }

  if (cleanChoice === 'defer') {
    return { ok: true, choice: 'defer', deferred: true, status: 'deferred' };
  }

  const resolved = resolveBranchWidgetState({ widgetId: cleanWid, hostDeps, statData });
  if (resolved.classNum === 5) {
    return {
      ok: false,
      choice: cleanChoice,
      status: 'blocked',
      readonly: true,
      reason: resolved.reason || '该旧档处于高版本或结构损坏只读保护中，禁止自动写入',
    };
  }
  const { pCtx } = resolved;
  const key = JSON.stringify([pCtx.hostPartition, pCtx.chatId, cleanWid]);
  if (activeLegacyChoices.has(key)) {
    return { ok: false, status: 'blocked', reason: '旧档正在处理中，请等待保存确认' };
  }
  if (resolved.classNum !== 4) {
    return {
      ok: true,
      choice: cleanChoice,
      alreadyResolved: true,
      status: 'duplicate',
      state: resolved.state,
    };
  }

  activeLegacyChoices.add(key);
  try {
    return await applyArchiveChoice({ resolved, cleanWid, cleanChoice, hostDeps, statData });
  } finally {
    activeLegacyChoices.delete(key);
  }
}

async function applyArchiveChoice({ resolved, cleanWid, cleanChoice, hostDeps, statData }) {
  const { pCtx, rawMeta } = resolved;
  const originChatId = pCtx.chatId;
  const originFloorIdx = pCtx.floorIdx;
  const originSwipeId = pCtx.swipeId;
  const originMsgRef = Array.isArray(pCtx.chat) && originFloorIdx >= 0 ? pCtx.chat[originFloorIdx] : null;
  const opId = createGovernanceOpId(cleanWid, cleanChoice);
  const hasMeaningfulRaw = isPlainObject(rawMeta) && Object.keys(rawMeta).length > 0;
  const origin = { chatId: originChatId, floorIdx: originFloorIdx, swipeId: originSwipeId };
  const isOriginalTarget = () => {
    const live = resolveParallelContext(hostDeps);
    return sameArchiveTarget(origin, live) && live.hostPartition === pCtx.hostPartition &&
      (!originMsgRef || live.chat?.[originFloorIdx] === originMsgRef) &&
      !isHostDestroyedForStore(hostDeps, pCtx.origStat || pCtx.liveStat, '');
  };
  const changedTarget = () => ({
    ok: false, status: 'needs_review', choice: cleanChoice, opId,
    reason: '保存时已切换聊天、楼层或回复，请回原回复核对旧档处理结果',
  });
  const prevGov = cloneSafe(getWidgetGovernanceRecord(pCtx.chatMetadata, cleanWid));
  const pending = prevGov?.pendingChoice === 'adopt' ? prevGov.pendingFloorTarget : null;
  const readOriginalFloor = () => originMsgRef?.variables?.[originSwipeId]?.[PARALLEL_QIYUN_KEY]?.widgets?.[cleanWid];
  if (pending) {
    if (!sameArchiveTarget(pending, pCtx)) {
      return {
        ok: false, status: 'blocked', choice: cleanChoice, pendingFloorTarget: pending,
        reason: `旧档尚未确认，请回到第 ${pending.floorIdx} 楼的第 ${pending.swipeId + 1} 条回复处理，当前分支未改动`,
      };
    }
    // Never replace newer progress when the old index has been reused.
    const prior = readOriginalFloor();
    const expected = extractLegacySnapshotForFloor(cleanWid, prevGov.legacyBackup?.raw || rawMeta);
    // Extraction initializes these two timestamps at the time of conversion.
    if (cleanWid === 'daoqu-yudie') expected.syncStamp = prior?.syncStamp;
    if (cleanWid === 'feiyin-lingqi') expected.lastUpdatedAt = prior?.lastUpdatedAt;
    if (!isPlainObject(prior) || (prior.__dyCleared !== true && !sameArchiveSnapshot(prior, expected))) {
      return { ...changedTarget(), reason: '原回复快照缺失或已有变化，已保留旧档和备份，请先核对' };
    }
  }

  const restoreGovSlot = (prevGovSnap) => {
    if (!pCtx.chatMetadata || !isPlainObject(pCtx.chatMetadata[L2_BRANCH_GOVERNANCE_KEY])) return;
    if (prevGovSnap) {
      pCtx.chatMetadata[L2_BRANCH_GOVERNANCE_KEY][cleanWid] = cloneSafe(prevGovSnap);
    } else {
      delete pCtx.chatMetadata[L2_BRANCH_GOVERNANCE_KEY][cleanWid];
    }
  };

  if (cleanChoice === 'restart') {
    if (!pCtx.chatMetadata) {
      return {
        ok: false,
        choice: 'restart',
        status: 'failed',
        reason: '当前聊天元数据不可用，无法保存重新开始选择，旧档原件已保留',
      };
    }
    // If an earlier aborted adopt had written to this branch floor, mark it cleared before finalizing restart.
    if (pending && readOriginalFloor()?.__dyCleared !== true) {
      const clearRes = await syncWidgetSnapshotToParallelFloor({
        widgetId: cleanWid,
        snapshot: { __dyCleared: true },
        hostDeps,
        statData,
        silentSelfRefresh: true,
        isLegacyAdopt: true,
        deferGovernanceFinalize: true,
      });
      if (!clearRes.ok) {
        return {
          ok: false,
          choice: 'restart',
          status: clearRes.status || 'needs_review',
          reason: clearRes.reason || '清理先前未确认的接入楼层快照失败，旧档原件与备份已保留',
        };
      }
      if (!isOriginalTarget() || readOriginalFloor()?.__dyCleared !== true) return changedTarget();
    }

    ensureWidgetGovernanceRecord(pCtx.chatMetadata, {
      chatId: originChatId,
      widgetId: cleanWid,
      source: 'legacy-restarted-clean',
      managedByLightCore: true,
      legacyChoice: 'restarted_clean',
      lastOpId: opId,
      pendingChoice: null,
      pendingFloorTarget: null,
      needsReview: false,
      rawMetaForBackup: rawMeta,
    });

    const saveRes = await triggerHostMetadataSave(pCtx.ctx);
    const diskCheck = await verifyGovernanceMetadataOnDisk({
      hostDeps,
      statData: pCtx.origStat || pCtx.liveStat,
      widgetId: cleanWid,
      expectedChatId: originChatId,
      expectedChoice: 'restarted_clean',
      expectedOpId: opId,
      requireBackup: hasMeaningfulRaw,
    });

    // Confirm: disk readback when supported; strict `saveMetadata() === true` when offline
    const confirmed = diskCheck.supported
      ? diskCheck.ok && saveRes.ack !== false && saveRes.mode !== 'missing_ctx'
      : saveRes.strictConfirmed === true;

    if (!confirmed) {
      if (!pending && diskCheck.supported && saveRes.indeterminateAck && !diskCheck.ok) {
        ensureWidgetGovernanceRecord(pCtx.chatMetadata, {
          chatId: originChatId,
          widgetId: cleanWid,
          source: 'legacy-restart-unconfirmed',
          managedByLightCore: false,
          legacyChoice: null,
          lastOpId: opId,
          pendingChoice: 'restart',
          needsReview: true,
          rawMetaForBackup: rawMeta,
        });
      } else {
        restoreGovSlot(prevGov);
      }
      const failStatus =
        saveRes.indeterminateAck || (diskCheck.supported && !diskCheck.ok) ? 'needs_review' : 'failed';
      return {
        ok: false,
        choice: 'restart',
        status: failStatus,
        opId,
        backupPreserved: Boolean(prevGov?.legacyBackup || pCtx.chatMetadata[L2_BRANCH_GOVERNANCE_KEY]?.[cleanWid]?.legacyBackup || hasMeaningfulRaw),
        reason: diskCheck.supported
          ? diskCheck.reason || saveRes.reason || '重新开始选择未通过磁盘读回确认，旧档原件已保留'
          : saveRes.reason || '宿主元数据保存未返回确认（需明确返回 true），旧档原件已保留',
      };
    }

    if (!isOriginalTarget()) return changedTarget();
    rememberKnownManagedWidget(pCtx.hostPartition, originChatId, cleanWid);
    bumpBranchCoordinatorWriteEpoch();
    try {
      hostDeps.onWidgetStateChanged?.(cleanWid);
    } catch (err) {
      console.warn('[MysticEye][l2BranchStateCoordinator] onWidgetStateChanged warning:', err);
    }
    return {
      ok: true,
      choice: 'restart',
      status: 'applied',
      opId,
      evidenceLevel: diskCheck.supported ? 'disk_readback' : 'host_save_ack_true',
      state: {},
    };
  }

  // `cleanChoice === 'adopt'` ("接入当前分支")
  const floorSnap = extractLegacySnapshotForFloor(cleanWid, rawMeta);

  // Save recoverable backup + pending op receipt BEFORE mutating the target floor
  if (pCtx.chatMetadata) {
    ensureWidgetGovernanceRecord(pCtx.chatMetadata, {
      chatId: originChatId,
      widgetId: cleanWid,
      source: 'legacy-adopt-pending',
      managedByLightCore: false,
      legacyChoice: null,
      lastOpId: opId,
      pendingChoice: 'adopt',
      pendingFloorTarget: { ...origin, opId, at: Date.now() },
      needsReview: false,
      rawMetaForBackup: rawMeta,
    });
  }

  // Reuse an already-verified floor write on this exact branch to prevent double-import after metadata save failure
  let verifiedFloorSnap = null;
  let floorStatus = 'applied';
  let writtenTarget = null;
  if (pending) {
    const existingReadback = readOriginalFloor();
    if (isPlainObject(existingReadback) && existingReadback.__dyCleared !== true) {
      verifiedFloorSnap = cloneSafe(existingReadback);
      writtenTarget = { chatId: originChatId, floorIdx: originFloorIdx, swipeId: originSwipeId };
      floorStatus = 'duplicate';
    }
  }

  if (!verifiedFloorSnap) {
    const syncRes = await syncWidgetSnapshotToParallelFloor({
      widgetId: cleanWid,
      snapshot: floorSnap,
      hostDeps,
      statData,
      silentSelfRefresh: false,
      isLegacyAdopt: true,
      deferGovernanceFinalize: true,
    });

    if (!syncRes.ok) {
      if (!readOriginalFloor()) restoreGovSlot(prevGov);
      return {
        ok: false,
        choice: 'adopt',
        status: syncRes.status || 'failed',
        opId,
        reason: syncRes.reason || '接入当前分支失败，旧档原件已完整保留，可稍后重试',
      };
    }
    verifiedFloorSnap = syncRes.snapshot || floorSnap;
    floorStatus = syncRes.status || 'applied';
    writtenTarget = syncRes.target || {
      chatId: originChatId,
      floorIdx: originFloorIdx,
      swipeId: originSwipeId,
    };
  }

  // Target check before registering governance metadata
  if (!isOriginalTarget()) {
    if (pCtx.chatMetadata) {
      ensureWidgetGovernanceRecord(pCtx.chatMetadata, {
        chatId: originChatId,
        widgetId: cleanWid,
        source: 'legacy-adopt-pending',
        managedByLightCore: false,
        legacyChoice: null,
        lastOpId: opId,
        pendingChoice: 'adopt',
        pendingFloorTarget: { ...writtenTarget, opId, at: Date.now() },
        needsReview: true,
        rawMetaForBackup: rawMeta,
      });
    }
    return {
      ok: false,
      choice: 'adopt',
      status: 'needs_review',
      opId,
      partialFloorWritten: true,
      pendingFloorTarget: writtenTarget,
      backupPreserved: true,
      reason: '楼层快照已写入，但等待期间聊天或楼层已切换，旧档治理记录待回切核对（不会重复导入）',
    };
  }

  if (!pCtx.chatMetadata) {
    return {
      ok: false,
      choice: 'adopt',
      status: 'needs_review',
      opId,
      partialFloorWritten: true,
      pendingFloorTarget: writtenTarget,
      reason: '楼层快照已写入，但聊天元数据不可用，尚未确认旧档接入完成',
    };
  }

  // Stage finalized governance record for persistence, then independently verify
  ensureWidgetGovernanceRecord(pCtx.chatMetadata, {
    chatId: originChatId,
    widgetId: cleanWid,
    source: 'legacy-adopted',
    managedByLightCore: true,
    legacyChoice: 'adopted',
    adoptedTarget: { ...writtenTarget, at: Date.now() },
    lastOpId: opId,
    pendingChoice: null,
    pendingFloorTarget: null,
    needsReview: false,
    rawMetaForBackup: rawMeta,
  });

  const saveRes = await triggerHostMetadataSave(pCtx.ctx);
  const diskCheck = await verifyGovernanceMetadataOnDisk({
    hostDeps,
    statData: pCtx.origStat || pCtx.liveStat,
    widgetId: cleanWid,
    expectedChatId: originChatId,
    expectedChoice: 'adopted',
    expectedOpId: opId,
    requireBackup: hasMeaningfulRaw,
  });

  const confirmed = diskCheck.supported
    ? diskCheck.ok && saveRes.ack !== false && saveRes.mode !== 'missing_ctx'
    : saveRes.strictConfirmed === true;

  if (!confirmed) {
    // Keep backup & pending floor target so a retry skips re-importing the already-written floor;
    // DO NOT leave legacyChoice as 'adopted' or managedByLightCore as true!
    ensureWidgetGovernanceRecord(pCtx.chatMetadata, {
      chatId: originChatId,
      widgetId: cleanWid,
      source: 'legacy-adopt-unconfirmed',
      managedByLightCore: false,
      legacyChoice: null,
      adoptedTarget: null,
      lastOpId: opId,
      pendingChoice: 'adopt',
      pendingFloorTarget: { ...writtenTarget, opId, at: Date.now() },
      needsReview: true,
      rawMetaForBackup: rawMeta,
    });
    return {
      ok: false,
      choice: 'adopt',
      status: 'needs_review',
      opId,
      partialFloorWritten: true,
      pendingFloorTarget: writtenTarget,
      backupPreserved: Boolean(pCtx.chatMetadata[L2_BRANCH_GOVERNANCE_KEY]?.[cleanWid]?.legacyBackup),
      reason: diskCheck.supported
        ? diskCheck.reason || saveRes.reason || '楼层快照已写入，但旧档治理元数据未通过磁盘读回确认（重试不会重复导入）'
        : saveRes.reason || '楼层快照已写入，但宿主元数据保存未返回明确确认（重试不会重复导入）',
    };
  }

  // Confirmed! Now register managed scope & mirror compatibility state without clobbering `legacyBackup`.
  if (!isOriginalTarget()) return changedTarget();
  rememberKnownManagedWidget(pCtx.hostPartition, originChatId, cleanWid);
  bumpBranchCoordinatorWriteEpoch();

  if (typeof hostDeps?.setWidgetState === 'function') {
    try {
      runWithoutDebouncedSave(() =>
        hostDeps.setWidgetState(cleanWid, (prev) => {
          const base = isPlainObject(prev) ? prev : {};
          return {
            ...base,
            ...cloneSafe(verifiedFloorSnap),
            v2: {
              ...(isPlainObject(base.v2) ? base.v2 : { version: SUPPORTED_WIDGET_V2_VERSION, rev: 0 }),
              version: SUPPORTED_WIDGET_V2_VERSION,
              lightCoreManaged: true,
            },
          };
        })
      );
    } catch (err) {
      warnOnce(`同步旧档接入兼容镜像警告：${err?.message || '异常'}`);
    }
  }
  try {
    hostDeps.onWidgetStateChanged?.(cleanWid);
  } catch (err) {
    console.warn('[MysticEye][l2BranchStateCoordinator] onWidgetStateChanged warning:', err);
  }

  return {
    ok: true,
    choice: 'adopt',
    status: floorStatus,
    opId,
    evidenceLevel: diskCheck.supported ? 'disk_readback' : 'host_save_ack_true',
    state: verifiedFloorSnap,
  };
}
