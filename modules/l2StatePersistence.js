/**
 * Crash-safe widget state persistence, optimistic concurrency control, shared resource
 * serialization, and host MVU boundary enforcement for Stage 1C.
 *
 * Guarantees:
 * - Zero migration on read; one-time pre-migration backup before first v2 write.
 * - Strict read-only mode when encountering a higher v2 version (`version > 2`).
 * - Pre-write deep validation (rejects circular refs, NaN/Infinity, functions/symbols,
 *   prototype keys, duplicate ledger IDs, oversized strings) so host `setWidgetState`
 *   never silently overwrites existing state with `{}`.
 * - Serialized read-modify-write per `(chatId, widgetId)` and per `(chatId, resourceScope)`
 *   with `rev` + `lastOpId` + content readback verification.
 * - 3-phase crash-safe settlement (persist intent -> single MVU write + readback -> receipt)
 *   falling back to `needs_review` on any uncertainty instead of duplicate grants.
 */

import { safeVal } from '../core/vwd.js';
import { warnOnce } from '../core/runtimeGuards.js';
import { ACTION_STATUSES, MAX_RECEIPTS_PER_QUEUE } from './l2ActionLedger.js';
import { isWidgetRollbackFrozen, recordFloorMutation } from './l2FloorRollback.js';
import {
  awaitCapturedHostSave,
  getHostPartitionId,
  resolveHostRecord,
  runWithHostSaveCapture,
} from './l2HostStoreCoordinator.js';

export const SUPPORTED_V2_VERSION = 2;
const MAX_STATE_DEPTH = 24;
const MAX_STRING_LENGTH = 200_000;
const MAX_JSON_BYTES = 2_000_000;

const FORBIDDEN_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const FORBIDDEN_FORTUNE_PRIVATE_KEYS = new Set([
  'widgetId',
  'panelId',
  'requestId',
  'actionId',
  'catalogId',
  'codex',
  '图鉴',
  'ledger',
  'actionLedger',
]);
const REGULAR_BOUNDED_VITALS = new Set(['生命', '灵力', '精血', '修为', '神识', '道心']);

const stateLockChains = new Map();
const resourceLockChains = new Map();

function cleanStr(val, fallback = '') {
  if (val === undefined || val === null) return fallback;
  return String(val).trim();
}

function stableJson(value) {
  if (value === null || value === undefined) return 'null';
  if (typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableJson(value[k])}`).join(',')}}`;
}

async function withSerialLock(lockMap, key, fn) {
  const prev = lockMap.get(key) || Promise.resolve();
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const tail = prev.then(() => gate, () => gate);
  lockMap.set(key, tail);
  await prev.catch(() => {
    warnOnce('前置串行锁异常已隔离');
  });
  try {
    return await fn();
  } finally {
    release();
    if (lockMap.get(key) === tail) {
      lockMap.delete(key);
    }
  }
}

export function serializeWidgetStateQueue(chatId, widgetId, fn) {
  const key = JSON.stringify([cleanStr(chatId, 'default'), cleanStr(widgetId)]);
  return withSerialLock(stateLockChains, key, fn);
}

export function serializeResourceScope(chatId, resourceScope, fn) {
  const key = JSON.stringify([cleanStr(chatId, 'default'), cleanStr(resourceScope, 'stat_data')]);
  return withSerialLock(resourceLockChains, key, fn);
}

export function assertValidWidgetState(candidate) {
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
    return { ok: false, reason: '组件状态必须为普通对象' };
  }

  const ancestors = new Set();
  function walk(node, depth, path) {
    if (depth > MAX_STATE_DEPTH) {
      return `对象层级超过上限（${path}）`;
    }
    if (node === null || node === undefined) return '';
    const t = typeof node;
    if (t === 'boolean') return '';
    if (t === 'number') {
      if (!Number.isFinite(node)) return `包含非有限数值（${path}）`;
      return '';
    }
    if (t === 'string') {
      if (node.length > MAX_STRING_LENGTH) return `字符串超出长度上限（${path}）`;
      return '';
    }
    if (t !== 'object') {
      return `包含不可序列化的类型 ${t}（${path}）`;
    }
    if (ancestors.has(node)) {
      return `检测到循环引用（${path}）`;
    }
    if (!Array.isArray(node)) {
      const proto = Object.getPrototypeOf(node);
      if (proto !== Object.prototype && proto !== null) {
        return `包含非普通对象实例（${path}）`;
      }
    }
    ancestors.add(node);
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i += 1) {
        const err = walk(node[i], depth + 1, `${path}[${i}]`);
        if (err) {
          ancestors.delete(node);
          return err;
        }
      }
    } else {
      for (const key of Object.keys(node)) {
        if (FORBIDDEN_OBJECT_KEYS.has(key)) {
          ancestors.delete(node);
          return `包含非法键名 ${key}（${path}）`;
        }
        const err = walk(node[key], depth + 1, `${path}.${key}`);
        if (err) {
          ancestors.delete(node);
          return err;
        }
      }
    }
    ancestors.delete(node);
    return '';
  }

  const walkErr = walk(candidate, 0, 'root');
  if (walkErr) return { ok: false, reason: walkErr };

  // Validate ledger uniqueness if present
  const ledger = candidate.v2?.actionLedger;
  if (ledger && typeof ledger === 'object') {
    for (const field of ['active', 'receipts']) {
      if (!Array.isArray(ledger[field])) continue;
      const seen = new Set();
      for (const item of ledger[field]) {
        const aid = cleanStr(item?.actionId);
        if (!aid) return { ok: false, reason: `账本 ${field} 含空动作编号` };
        if (seen.has(aid)) return { ok: false, reason: `账本 ${field} 含重复动作编号：${aid}` };
        seen.add(aid);
      }
    }
  }

  let json;
  try {
    json = JSON.stringify(candidate);
  } catch (err) {
    return { ok: false, reason: `JSON 序列化失败：${err?.message || '未知异常'}` };
  }
  if (typeof json !== 'string' || json.length > MAX_JSON_BYTES) {
    return { ok: false, reason: '状态体积超过安全上限' };
  }
  try {
    const safe = JSON.parse(json);
    return { ok: true, safe };
  } catch (err) {
    return { ok: false, reason: `JSON 往返校验失败：${err?.message || '未知异常'}` };
  }
}

export async function commitVersionedWidgetState(
  hostStore,
  {
    chatId = 'default',
    widgetId = '',
    branch = '0',
    floor = undefined,
    actionId = '',
    sourceIds = [],
    recordFloorJournal = true,
    expectedRev = undefined,
    opId = '',
    update,
    scopePrior = null,
    scopeV2 = null,
    mergeV2 = null,
    projectResult = null,
    statData = null,
    sessionId = '',
    requireStrongConfirmation = false,
  } = {}
) {
  const cleanWid = cleanStr(widgetId);
  if (!cleanWid || typeof hostStore?.getWidgetState !== 'function' || typeof hostStore?.setWidgetState !== 'function') {
    return { ok: false, reason: '缺少有效的状态读写接口' };
  }
  if (typeof update !== 'function') {
    return { ok: false, reason: '缺少状态更新函数' };
  }
  const cleanOpId = cleanStr(opId) || `op_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  return serializeWidgetStateQueue(chatId, cleanWid, async () => {
    let rawBefore;
    try {
      rawBefore = hostStore.getWidgetState(cleanWid);
    } catch (err) {
      return { ok: false, readFailed: true, reason: `读取组件状态失败：${err?.message || '异常'}` };
    }
    const before = rawBefore && typeof rawBefore === 'object' && !Array.isArray(rawBefore) ? rawBefore : {};

    // Higher-version save is strictly read-only
    if (before.v2?.version !== undefined && before.v2?.version !== null && Number(before.v2.version) > SUPPORTED_V2_VERSION) {
      return {
        ok: false,
        readonly: true,
        version: Number(before.v2.version),
        reason: '存档版本高于当前支持版本，仅限只读',
      };
    }

    // Out-of-window rollback freeze: refuse further writes until explicit recovery
    const freezeScope = getHostPartitionId(hostStore, statData || null, cleanStr(sessionId));
    if (before.v2?.rollbackReadonly === true || isWidgetRollbackFrozen(chatId, cleanWid, freezeScope)) {
      return {
        ok: false,
        readonly: true,
        rollbackFrozen: true,
        reason: '该组件已触发超窗回档只读保护，禁止继续写入',
      };
    }

    // F01: Existing corrupt / oversized / duplicate-ID state MUST immediately enter read-only without mutating raw bytes
    const beforeValidation = assertValidWidgetState(before);
    if (!beforeValidation.ok) {
      return {
        ok: false,
        readonly: true,
        corruptExisting: true,
        validationFailed: true,
        reason: `旧档校验失败，已切换只读并保留原始数据：${beforeValidation.reason}`,
      };
    }

    const beforeRev = Number.isFinite(Number(before.v2?.rev)) ? Number(before.v2.rev) : 0;
    const beforeLastOpId = cleanStr(before.v2?.lastOpId);
    const beforeStable = stableJson(before);
    if (expectedRev !== undefined && expectedRev !== null && beforeRev !== Number(expectedRev)) {
      return {
        ok: false,
        conflict: true,
        currentRev: beforeRev,
        expectedRev: Number(expectedRev),
        reason: '状态版本冲突，请重读后再试',
      };
    }

    const clonedBefore = beforeValidation.safe;

    // F01: Identify first v2 write via version/backup marker (covers both legacy pre-v2 and 1B subjectSlices without v2.version)
    const hasMigratedV2 = Boolean(
      clonedBefore.v2 &&
        typeof clonedBefore.v2 === 'object' &&
        (Number(clonedBefore.v2.version) >= SUPPORTED_V2_VERSION || clonedBefore.v2.preMigrationBackup)
    );
    let backedUp = false;
    const baseV2 = hasMigratedV2
      ? { ...clonedBefore.v2 }
      : {
          ...(clonedBefore.v2 && typeof clonedBefore.v2 === 'object' ? clonedBefore.v2 : {}),
          version: SUPPORTED_V2_VERSION,
          rev: beforeRev,
          preMigrationBackup: {
            chatId: cleanStr(chatId, 'default'),
            widgetId: cleanWid,
            legacyVersion: clonedBefore.version ?? 1,
            branch: cleanStr(branch, '0'),
            backedUpAt: Date.now(),
            raw: JSON.parse(JSON.stringify(clonedBefore)),
          },
        };
    if (!hasMigratedV2) backedUp = true;

    // F05: Project updater inputs when scoped bridge calls commitVersionedWidgetState
    const v2Input = typeof scopeV2 === 'function' ? scopeV2(JSON.parse(JSON.stringify(baseV2))) : JSON.parse(JSON.stringify(baseV2));
    const priorInput =
      typeof scopePrior === 'function'
        ? scopePrior(JSON.parse(JSON.stringify(clonedBefore)))
        : JSON.parse(JSON.stringify(clonedBefore));

    let updatedV2;
    try {
      updatedV2 = update(v2Input, priorInput);
    } catch (err) {
      return { ok: false, reason: `状态构造异常：${err?.message || '未知异常'}` };
    }
    if (!updatedV2 || typeof updatedV2 !== 'object' || Array.isArray(updatedV2)) {
      return { ok: false, validationFailed: true, reason: '更新函数必须返回普通 v2 状态对象' };
    }

    const nextRev = beforeRev + 1;
    const rawMergedV2 =
      typeof mergeV2 === 'function'
        ? mergeV2(baseV2, updatedV2)
        : {
            ...baseV2,
            ...updatedV2,
          };
    const mergedV2 = {
      ...rawMergedV2,
      version: SUPPORTED_V2_VERSION,
      rev: nextRev,
      lastOpId: cleanOpId,
    };
    if (baseV2.preMigrationBackup && !mergedV2.preMigrationBackup) {
      mergedV2.preMigrationBackup = baseV2.preMigrationBackup;
    }

    let candidate = {
      ...clonedBefore,
      v2: mergedV2,
    };

    // F04: Automatically record single-slot floor mutation journal when a concrete host floor is known
    if (recordFloorJournal !== false && floor !== undefined && floor !== null && String(floor).trim() !== '') {
      const floorNum = Number(floor);
      if (Number.isInteger(floorNum) && floorNum >= 0) {
        candidate = recordFloorMutation(candidate, {
          chatId,
          widgetId: cleanWid,
          floor: floorNum,
          swipeId: cleanStr(branch, '0'),
          actionId: cleanStr(actionId),
          sourceIds: Array.isArray(sourceIds) ? sourceIds : [],
          beforeState: clonedBefore,
          summary: cleanOpId,
        });
      }
    }

    const checked = assertValidWidgetState(candidate);
    if (!checked.ok) {
      return { ok: false, validationFailed: true, reason: checked.reason };
    }

    // F07: Re-verify expected version & content atomically inside host updater callback
    let boundaryConflict = false;
    const captureInfo = runWithHostSaveCapture(hostStore, {
      widgetId: cleanWid,
      statData: statData || null,
      sessionId: cleanStr(sessionId),
      opId: cleanOpId,
      writeFn: () =>
        hostStore.setWidgetState(cleanWid, (liveCurrent) => {
          const liveObj =
            liveCurrent && typeof liveCurrent === 'object' && !Array.isArray(liveCurrent) ? liveCurrent : {};
          const liveRev = Number.isFinite(Number(liveObj.v2?.rev)) ? Number(liveObj.v2.rev) : 0;
          const liveOp = cleanStr(liveObj.v2?.lastOpId);
          if (liveRev !== beforeRev || liveOp !== beforeLastOpId || stableJson(liveObj) !== beforeStable) {
            boundaryConflict = true;
            return liveCurrent;
          }
          return checked.safe;
        }),
    });

    if (boundaryConflict) {
      return {
        ok: false,
        conflict: true,
        reason: '写入边界发生并发变更，已放弃覆盖并保留最新状态',
      };
    }

    const saveAck = await awaitCapturedHostSave(captureInfo, {
      expectedChatId: cleanStr(chatId, 'default'),
      requireStrongConfirmation: Boolean(requireStrongConfirmation),
    });
    if (!saveAck.ok) {
      return {
        ok: false,
        saveFailed: true,
        deferred: Boolean(saveAck.deferred),
        chatChanged: Boolean(saveAck.chatChanged),
        needsReview: !saveAck.deferred && !saveAck.chatChanged,
        persistenceStatus: saveAck.persistenceStatus,
        reason: saveAck.reason,
      };
    }

    // Immediate readback verification: check rev, lastOpId, AND full v2 content
    let readback;
    try {
      readback = hostStore.getWidgetState(cleanWid);
    } catch (err) {
      return {
        ok: false,
        readbackMismatch: true,
        needsReview: true,
        reason: `状态读回异常：${err?.message || '未知异常'}`,
      };
    }
    const revMatches = Number(readback?.v2?.rev) === nextRev;
    const opMatches = cleanStr(readback?.v2?.lastOpId) === cleanOpId;
    const contentMatches = revMatches && opMatches && stableJson(readback?.v2) === stableJson(checked.safe.v2);
    if (!contentMatches) {
      return {
        ok: false,
        readbackMismatch: true,
        needsReview: true,
        reason: '状态读回校验不一致，已转入待核对',
      };
    }

    const resultState = typeof projectResult === 'function' ? projectResult(readback) : readback;
    return {
      ok: true,
      backedUp,
      rev: nextRev,
      opId: cleanOpId,
      state: resultState,
      persistenceStatus:
        saveAck.persistenceStatus === 'confirmed' || hostStore.hasConfirmedPersistence === true
          ? 'confirmed'
          : saveAck.persistenceStatus || 'deferred',
    };
  });
}

/**
 * Applies sub-fortune chips in strict order: `limit -> modify -> add`, each source ID at most once.
 */
export function applyChipModifiers(baseValue, chips = []) {
  if (!Number.isFinite(Number(baseValue))) {
    return { ok: false, reason: '基础数值无效', value: baseValue, appliedIds: [] };
  }
  const seen = new Set();
  const deduped = [];
  for (const chip of Array.isArray(chips) ? chips : []) {
    const id = cleanStr(chip?.id);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    deduped.push(chip);
  }

  const order = { limit: 0, modify: 1, add: 2 };
  deduped.sort((a, b) => (order[a.role] ?? 9) - (order[b.role] ?? 9));

  let value = Number(baseValue);
  const appliedIds = [];
  for (const chip of deduped) {
    if (chip.role === 'limit' && typeof chip.allow === 'function' && chip.allow(value) === false) {
      return { ok: false, blockedBy: chip.id, reason: `受限于气运 ${chip.id}`, value, appliedIds };
    }
    if (typeof chip.apply === 'function') {
      const next = chip.apply(value);
      if (!Number.isFinite(Number(next))) {
        return { ok: false, reason: `气运 ${chip.id} 计算产出非法数值`, value, appliedIds };
      }
      value = Number(next);
    }
    appliedIds.push(chip.id);
  }
  return { ok: true, value, appliedIds };
}

/**
 * 3-phase crash-safe settlement coordinator:
 *  Phase 1: Persist minimal intent (`settling`, `externalWriteRisk: true`) into `v2.actionLedger`.
 *  Phase 2: Run resource write ONCE inside shared resource lock + verify MVU readback.
 *  Phase 3: Persist immutable receipt and remove from `active` with readback verification.
 */
export async function executeCrashSafeSettlement({
  chatId = 'default',
  widgetId = '',
  actionId = '',
  requestId = '',
  floor = 'latest',
  swipeId = '0',
  side = 'user',
  targetRef = '',
  resourceScope = 'stat_data',
  ruleDefined = false,
  sourceIds = [],
  summary = '',
  getStatData,
  hostStore,
  checkBalance,
  applyResourceWrite,
  verifyResourceReadback,
  verifyBeforeIntent,
  verifyBeforeDebit,
  onSettledInLock,
  onNeedsReviewInLock,
  sessionId = '',
  requireStrongConfirmation,
} = {}) {
  const cleanWid = cleanStr(widgetId);
  const cleanAid = cleanStr(actionId);
  const cleanReqId = cleanStr(requestId);
  const cleanSources = Array.isArray(sourceIds) ? [...new Set(sourceIds.map((s) => cleanStr(s)).filter(Boolean))] : [];
  const effectiveStrong =
    requireStrongConfirmation !== undefined
      ? Boolean(requireStrongConfirmation)
      : Boolean(resolveHostRecord(hostStore, null, sessionId));

  if (!ruleDefined) {
    return { ok: false, quoteOnly: true, reason: '缺少完整确定性收支规则，停在报价状态' };
  }
  if (!cleanWid || !cleanAid || cleanSources.length === 0) {
    return { ok: false, reason: '缺少必要动作标识或有效来源' };
  }

  return serializeResourceScope(chatId, resourceScope, async () => {
    const curState = hostStore.getWidgetState(cleanWid) || {};
    const curLedger = curState.v2?.actionLedger || { version: 2, active: [], receipts: [] };
    const existingReceipt = Array.isArray(curLedger.receipts)
      ? curLedger.receipts.find((r) => cleanStr(r?.actionId) === cleanAid)
      : null;
    if (existingReceipt) {
      return { ok: true, alreadySettled: true, receipt: existingReceipt };
    }
    const existingActive = Array.isArray(curLedger.active)
      ? curLedger.active.find((a) => cleanStr(a?.actionId) === cleanAid)
      : null;
    if (existingActive && (existingActive.externalWriteRisk || existingActive.status === ACTION_STATUSES.NEEDS_REVIEW || existingActive.status === ACTION_STATUSES.SETTLING)) {
      return {
        ok: false,
        needsReview: true,
        reason: '检测到上次未确认的写入意图，已冻结为待核对，禁止重复发奖或扣费',
      };
    }

    if (typeof verifyBeforeIntent === 'function') {
      const preCheck = verifyBeforeIntent();
      if (!preCheck || preCheck.ok !== true) {
        return {
          ok: false,
          blocked: true,
          staleAttempt: Boolean(preCheck?.staleAttempt),
          reason: preCheck?.reason || '结算前置归属校验未通过',
        };
      }
    }

    const liveStat = typeof getStatData === 'function' ? getStatData() : {};
    if (typeof checkBalance === 'function' && checkBalance(liveStat) !== true) {
      return { ok: false, insufficientBalance: true, reason: '资源余额或前置条件不足' };
    }

    // Phase 1: persist minimal intent BEFORE executing MVU write
    const curRev = Number.isFinite(Number(curState.v2?.rev)) ? Number(curState.v2.rev) : 0;
    const intentOpId = `intent::${cleanAid}::${cleanReqId || '0'}`;
    const phase1 = await commitVersionedWidgetState(hostStore, {
      chatId,
      widgetId: cleanWid,
      branch: swipeId,
      floor,
      actionId: cleanAid,
      sourceIds: cleanSources,
      expectedRev: curRev,
      opId: intentOpId,
      statData: liveStat,
      sessionId,
      requireStrongConfirmation: effectiveStrong,
      update: (v2) => {
        const ledger = v2.actionLedger && typeof v2.actionLedger === 'object'
          ? {
              version: 2,
              chatId: cleanStr(chatId, 'default'),
              widgetId: cleanWid,
              active: Array.isArray(v2.actionLedger.active) ? [...v2.actionLedger.active] : [],
              receipts: Array.isArray(v2.actionLedger.receipts) ? [...v2.actionLedger.receipts] : [],
            }
          : { version: 2, chatId: cleanStr(chatId, 'default'), widgetId: cleanWid, active: [], receipts: [] };
        ledger.active = ledger.active.filter((a) => cleanStr(a?.actionId) !== cleanAid);
        ledger.active.push({
          actionId: cleanAid,
          widgetId: cleanWid,
          chatId: cleanStr(chatId, 'default'),
          messageId: cleanStr(floor, 'latest'),
          swipeId: cleanStr(swipeId, '0'),
          side: cleanStr(side, 'user'),
          targetRef: cleanStr(targetRef),
          sourceIds: cleanSources,
          status: ACTION_STATUSES.SETTLING,
          externalWriteRisk: true,
        });
        return { ...v2, actionLedger: ledger };
      },
    });
    if (!phase1.ok) {
      return { ok: false, needsReview: Boolean(phase1.needsReview), reason: phase1.reason };
    }

    // Re-verify live target floor, branch, chat, attempt ownership, and balance right before MVU debit
    if (typeof verifyBeforeDebit === 'function') {
      const debitCheck = verifyBeforeDebit({ phase1Rev: phase1.rev, intentOpId });
      if (!debitCheck || debitCheck.ok !== true) {
        // Safely clean up pre-debit intent ONLY if still on same rev & opId (zero external write occurred)
        if (debitCheck?.allowCleanup !== false) {
          await commitVersionedWidgetState(hostStore, {
            chatId,
            widgetId: cleanWid,
            branch: swipeId,
            floor,
            actionId: cleanAid,
            sourceIds: cleanSources,
            expectedRev: phase1.rev,
            opId: `abort-intent::${cleanAid}::${Date.now()}`,
            sessionId,
            update: (v2) => {
              const ledger = v2.actionLedger && typeof v2.actionLedger === 'object'
                ? {
                    ...v2.actionLedger,
                    active: Array.isArray(v2.actionLedger.active)
                      ? v2.actionLedger.active.map((a) =>
                          cleanStr(a?.actionId) === cleanAid
                            ? {
                                ...a,
                                status: debitCheck?.restoreStatus || ACTION_STATUSES.RETRYABLE,
                                externalWriteRisk: false,
                              }
                            : a
                        )
                      : [],
                  }
                : v2.actionLedger;
              return { ...v2, actionLedger: ledger };
            },
          }).catch(() => {});
        }
        return {
          ok: false,
          abortedBeforeDebit: true,
          reason: debitCheck?.reason || '扣费前上下文或尝试状态已失效，已安全中止',
        };
      }
    }

    const freshStat = typeof getStatData === 'function' ? getStatData() : liveStat;
    if (typeof checkBalance === 'function' && checkBalance(freshStat) !== true) {
      await commitVersionedWidgetState(hostStore, {
        chatId,
        widgetId: cleanWid,
        branch: swipeId,
        floor,
        actionId: cleanAid,
        sourceIds: cleanSources,
        expectedRev: phase1.rev,
        opId: `abort-balance::${cleanAid}::${Date.now()}`,
        statData: freshStat,
        sessionId,
        update: (v2) => {
          const ledger =
            v2.actionLedger && typeof v2.actionLedger === 'object'
              ? {
                  ...v2.actionLedger,
                  active: Array.isArray(v2.actionLedger.active)
                    ? v2.actionLedger.active.map((a) =>
                        cleanStr(a?.actionId) === cleanAid
                          ? { ...a, status: ACTION_STATUSES.RETRYABLE, externalWriteRisk: false }
                          : a
                      )
                    : [],
                }
              : v2.actionLedger;
          return { ...v2, actionLedger: ledger };
        },
      }).catch((err) => {
        console.warn('[MysticEye] abort-balance cleanup warning:', err);
      });
      return { ok: false, insufficientBalance: true, reason: '扣费前余额已不足，已安全中止' };
    }

    // Phase 2: execute deterministic resource write ONCE
    let writeRes;
    try {
      writeRes = await applyResourceWrite(freshStat);
    } catch (err) {
      await markPersistedActionNeedsReview(hostStore, {
        chatId,
        widgetId: cleanWid,
        actionId: cleanAid,
        reason: err?.message || '资源写入中断',
      });
      if (typeof onNeedsReviewInLock === 'function') {
        try {
          onNeedsReviewInLock(err?.message || '资源写入中断');
        } catch (cbErr) {
          console.warn('[MysticEye] onNeedsReviewInLock error:', cbErr);
        }
      }
      return {
        ok: false,
        needsReview: true,
        reason: `资源写入中断，已转待核对：${err?.message || '未知异常'}`,
      };
    }

    if (!writeRes || writeRes.ok !== true) {
      if (writeRes?.abortedBeforeDebit === true) {
        // Zero external write occurred (aborted synchronously right before MVU write): safely clear Phase 1 intent
        await commitVersionedWidgetState(hostStore, {
          chatId,
          widgetId: cleanWid,
          branch: swipeId,
          floor,
          actionId: cleanAid,
          sourceIds: cleanSources,
          expectedRev: phase1.rev,
          opId: `abort-prewrite::${cleanAid}::${Date.now()}`,
          statData: freshStat,
          sessionId,
          update: (v2) => {
            const ledger = v2.actionLedger && typeof v2.actionLedger === 'object'
              ? {
                  ...v2.actionLedger,
                  active: Array.isArray(v2.actionLedger.active)
                    ? v2.actionLedger.active.map((a) =>
                        cleanStr(a?.actionId) === cleanAid
                          ? { ...a, status: ACTION_STATUSES.RETRYABLE, externalWriteRisk: false }
                          : a
                      )
                    : [],
                }
              : v2.actionLedger;
            return { ...v2, actionLedger: ledger };
          },
        }).catch((err) => {
          console.warn('[MysticEye] abort-prewrite cleanup warning:', err);
        });
        return {
          ok: false,
          settled: false,
          abortedBeforeDebit: true,
          reason: writeRes?.reason || '写入前楼层、分支或尝试状态已变化，已中止扣减',
        };
      }
      const uncertain = writeRes?.uncertain === true;
      await markPersistedActionNeedsReview(hostStore, {
        chatId,
        widgetId: cleanWid,
        actionId: cleanAid,
        reason: writeRes?.reason || '资源写入未确认',
      });
      if (typeof onNeedsReviewInLock === 'function') {
        try {
          onNeedsReviewInLock(writeRes?.reason || '资源写入未确认');
        } catch (err) {
          console.warn('[MysticEye] onNeedsReviewInLock error:', err);
        }
      }
      return {
        ok: false,
        needsReview: true,
        uncertain,
        reason: writeRes?.reason || '资源写入未确认，已转待核对',
      };
    }

    // F03: Always re-read authoritative host stat_data (NEVER trust writer return payload alone)
    // and require a concrete readback verifier before minting a settlement receipt.
    const postStat = typeof getStatData === 'function' ? getStatData() : null;
    if (typeof verifyResourceReadback !== 'function' || !postStat || verifyResourceReadback(postStat) !== true) {
      const rbReason =
        typeof verifyResourceReadback !== 'function'
          ? '缺少权威宿主读回校验函数，已转待核对'
          : '资源写入后权威 MVU 读回不符';
      await markPersistedActionNeedsReview(hostStore, {
        chatId,
        widgetId: cleanWid,
        actionId: cleanAid,
        reason: rbReason,
      });
      if (typeof onNeedsReviewInLock === 'function') {
        try {
          onNeedsReviewInLock(rbReason);
        } catch (cbErr) {
          console.warn('[MysticEye] onNeedsReviewInLock error:', cbErr);
        }
      }
      return {
        ok: false,
        needsReview: true,
        reason:
          typeof verifyResourceReadback !== 'function'
            ? '缺少权威宿主读回校验函数，已转待核对'
            : 'MVU 权威读回校验不一致，已转待核对',
      };
    }

    // Phase 3: persist immutable receipt and remove from active
    const receipt = {
      actionId: cleanAid,
      requestId: cleanReqId,
      floor: cleanStr(floor, 'latest'),
      swipeId: cleanStr(swipeId, '0'),
      side: cleanStr(side, 'user'),
      targetRef: cleanStr(targetRef),
      summary: cleanStr(summary),
      stateRevision: phase1.rev + 1,
      settledAt: Date.now(),
    };
    const phase3 = await commitVersionedWidgetState(hostStore, {
      chatId,
      widgetId: cleanWid,
      branch: swipeId,
      floor,
      actionId: cleanAid,
      sourceIds: cleanSources,
      expectedRev: phase1.rev,
      opId: `receipt::${cleanAid}::${cleanReqId || '0'}`,
      statData: postStat,
      sessionId,
      requireStrongConfirmation: effectiveStrong,
      update: (v2) => {
        const ledger = v2.actionLedger && typeof v2.actionLedger === 'object'
          ? {
              ...v2.actionLedger,
              active: Array.isArray(v2.actionLedger.active)
                ? v2.actionLedger.active.filter((a) => cleanStr(a?.actionId) !== cleanAid)
                : [],
              receipts: [
                ...(Array.isArray(v2.actionLedger.receipts) ? v2.actionLedger.receipts : []),
                receipt,
              ].slice(-MAX_RECEIPTS_PER_QUEUE),
            }
          : { version: 2, chatId: cleanStr(chatId, 'default'), widgetId: cleanWid, active: [], receipts: [receipt] };
        return { ...v2, actionLedger: ledger };
      },
    });

    if (!phase3.ok) {
      if (typeof onNeedsReviewInLock === 'function') {
        try {
          onNeedsReviewInLock(phase3.reason || '回执持久化未确认');
        } catch (err) {
          console.warn('[MysticEye] onNeedsReviewInLock error:', err);
        }
      }
      return {
        ok: false,
        settled: false,
        needsReview: true,
        resourceWritten: true,
        reason: `回执持久化未确认，已转待核对（不重复扣发）：${phase3.reason || '保存失败'}`,
      };
    }

    if (typeof onSettledInLock === 'function') {
      try {
        onSettledInLock(receipt, phase3.rev);
      } catch (err) {
        console.warn('[MysticEye] onSettledInLock error:', err);
      }
    }

    return {
      ok: true,
      settled: true,
      receipt,
      rev: phase3.rev,
      persistenceStatus: phase3.persistenceStatus,
      statData: postStat,
    };
  });
}

async function markPersistedActionNeedsReview(hostStore, { chatId, widgetId, actionId, reason }) {
  try {
    const cur = hostStore.getWidgetState(widgetId) || {};
    const curRev = Number.isFinite(Number(cur.v2?.rev)) ? Number(cur.v2.rev) : 0;
    await commitVersionedWidgetState(hostStore, {
      chatId,
      widgetId,
      expectedRev: curRev,
      opId: `review::${actionId}::${Date.now()}`,
      update: (v2) => {
        const ledger = v2.actionLedger && typeof v2.actionLedger === 'object'
          ? {
              ...v2.actionLedger,
              active: (Array.isArray(v2.actionLedger.active) ? v2.actionLedger.active : []).map((a) =>
                cleanStr(a?.actionId) === actionId
                  ? { ...a, status: ACTION_STATUSES.NEEDS_REVIEW, externalWriteRisk: true, lastError: cleanStr(reason) }
                  : a
              ),
            }
          : v2.actionLedger;
        return { ...v2, actionLedger: ledger };
      },
    });
  } catch {
    warnOnce('待核对状态落盘失败，保留前序写入意图');
  }
}

export function inspectStatDisplayValue(stat, dotPath) {
  const parts = String(dotPath || '').split('.').filter(Boolean);
  let cur = stat;
  for (const part of parts) {
    const unwrapped = safeVal(cur);
    if (!unwrapped || typeof unwrapped !== 'object' || !Object.hasOwn(unwrapped, part)) {
      return '未同步';
    }
    cur = unwrapped[part];
  }
  const finalVal = safeVal(cur);
  if (finalVal === undefined || finalVal === null || finalVal === '') return '未同步';
  return finalVal;
}

function isVwdTuple(val) {
  return Array.isArray(val) && val.length === 2 && typeof val[1] === 'string';
}

export function validateHostStatBoundary(beforeStat, afterStat, opts = {}) {
  if (!afterStat || typeof afterStat !== 'object') {
    return { ok: false, reason: '目标 stat_data 非法' };
  }
  const beforeWorld = safeVal(beforeStat?.世界);
  const afterWorld = safeVal(afterStat?.世界);
  if (beforeWorld && afterWorld) {
    if (
      beforeWorld.当前时间 !== undefined &&
      JSON.stringify(safeVal(beforeWorld.当前时间)) !== JSON.stringify(safeVal(afterWorld.当前时间))
    ) {
      return { ok: false, reason: '插件禁止推进世界时钟' };
    }
    if (isVwdTuple(beforeWorld.当前时间) && !isVwdTuple(afterWorld.当前时间)) {
      return { ok: false, reason: '破坏了世界时间的 VWD 元组包装' };
    }
  }

  // Battle results must not be reversed by L2 plugins
  if (beforeStat?.战斗 !== undefined && JSON.stringify(beforeStat.战斗) !== JSON.stringify(afterStat.战斗)) {
    return { ok: false, reason: '插件禁止反转或篡改战斗结果' };
  }

  const beforeHero = safeVal(beforeStat?.主角);
  const afterHero = safeVal(afterStat?.主角);
  if (beforeHero && afterHero) {
    if (
      !opts.allowRealmChange &&
      beforeHero.境界 !== undefined &&
      JSON.stringify(safeVal(beforeHero.境界)) !== JSON.stringify(safeVal(afterHero.境界))
    ) {
      return { ok: false, reason: '插件禁止自行判定破境' };
    }

    const vitalExceptions = new Set(Array.isArray(opts.allowVitalExceptions) ? opts.allowVitalExceptions : []);
    for (const vital of REGULAR_BOUNDED_VITALS) {
      if (isVwdTuple(beforeHero[vital]) && afterHero[vital] !== undefined && !isVwdTuple(afterHero[vital])) {
        return { ok: false, reason: `破坏了主角.${vital} 的 VWD 元组包装` };
      }
      if (afterHero[vital] !== undefined && !vitalExceptions.has(vital)) {
        const num = Number(safeVal(afterHero[vital]));
        if (Number.isFinite(num) && (num > 100 || num < 0)) {
          return { ok: false, reason: `主角.${vital} 超出常规 0–100 上限（实得 ${num}）` };
        }
      }
    }

    // Forbid private plugin keys inside card fortunes
    const afterFortunes = safeVal(afterHero.气运);
    if (afterFortunes && typeof afterFortunes === 'object' && !Array.isArray(afterFortunes)) {
      for (const [fName, fVal] of Object.entries(afterFortunes)) {
        if (fName.startsWith('$')) continue;
        const unwrapped = safeVal(fVal);
        if (!unwrapped || typeof unwrapped !== 'object' || Array.isArray(unwrapped)) continue;
        for (const key of Object.keys(unwrapped)) {
          if (FORBIDDEN_FORTUNE_PRIVATE_KEYS.has(key)) {
            return { ok: false, reason: `禁止将私有字段 ${key} 写入角色卡气运「${fName}」` };
          }
        }
      }
    }
  }

  if (beforeStat?.$meta !== undefined && afterStat?.$meta === undefined) {
    return { ok: false, reason: '丢失了根级 $meta 元数据' };
  }

  return { ok: true };
}
