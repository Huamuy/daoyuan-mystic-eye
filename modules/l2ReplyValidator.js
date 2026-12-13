/**
 * Reply bag selection, v2 compact tuple validation, and async settlement coordination
 * for Daoyuan Mystic Eye L2 widgets (Stage 1C / C4).
 *
 * Enforces:
 * - Strict bag priority: `l2Widgets > userSystems > ext_panels`, consumed once.
 *   An invalid payload in a higher-priority bag NEVER falls back to a lower bag.
 * - Strict v2 tuple validation `[actionId, kind, choiceId, summary]` with per-item
 *   isolation, plain-text-only summary enforcement, and host-side context lookup.
 * - Async settlement coordinator that commits a business receipt and removes the
 *   specific `actionId` ONLY after write + readback verification succeeds.
 */

const REPLY_BAG_PRIORITY = ['l2Widgets', 'userSystems', 'ext_panels'];
const DEFAULT_MAX_SUMMARY_LEN = 280;

let ledgerCoordinator = null;

export function bindLedgerCoordinator(ops) {
  ledgerCoordinator = ops || null;
}

function cleanStr(val, fallback = '') {
  if (val === undefined || val === null) return fallback;
  return String(val).trim();
}

/**
 * Selects the single highest-priority reply bag entry for `widgetId`.
 * Returns `{ found, valid, isV2, sourceBag, payload, reason }`.
 */
export function selectWidgetReplyPayload(parsedSidecar, widgetId) {
  const cleanWid = cleanStr(widgetId);
  if (!parsedSidecar || typeof parsedSidecar !== 'object' || !cleanWid) {
    return { found: false, valid: false, isV2: false, sourceBag: '', payload: undefined, reason: '' };
  }

  for (const bagName of REPLY_BAG_PRIORITY) {
    const bag = parsedSidecar[bagName];
    if (!bag || typeof bag !== 'object' || Array.isArray(bag)) continue;
    if (!Object.hasOwn(bag, cleanWid)) continue;

    const payload = bag[cleanWid];
    if (payload === null || payload === undefined || typeof payload !== 'object' || Array.isArray(payload)) {
      return {
        found: true,
        valid: false,
        isV2: false,
        sourceBag: bagName,
        payload,
        reason: `${bagName}.${cleanWid} 载荷非合法对象，禁止降级至低优先级包`,
      };
    }

    if (Object.hasOwn(payload, 'v')) {
      if (payload.v !== 2 || !Array.isArray(payload.items)) {
        return {
          found: true,
          valid: false,
          isV2: true,
          sourceBag: bagName,
          payload,
          reason: `${bagName}.${cleanWid} v2 协议版本或 items 字段非法`,
        };
      }
      return { found: true, valid: true, isV2: true, sourceBag: bagName, payload, reason: '' };
    }

    return { found: true, valid: true, isV2: false, sourceBag: bagName, payload, reason: '' };
  }

  return { found: false, valid: false, isV2: false, sourceBag: '', payload: undefined, reason: '' };
}

/**
 * Validates a v2 compact tuple envelope:
 * `{ v: 2, items: [[actionId, kind, choiceId, summary], ...] }`.
 * Isolates bad items individually so valid sibling tuples in the same batch still proceed.
 */
export function validateV2ReplyEnvelope(payload, opts = {}) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, accepted: [], rejected: [], reason: '回包不是有效对象' };
  }
  if (payload.v !== 2) {
    return { ok: false, accepted: [], rejected: [], reason: `不支持的协议版本：${String(payload.v)}` };
  }
  if (!Array.isArray(payload.items)) {
    return { ok: false, accepted: [], rejected: [], reason: 'v2 回包缺少 items 数组' };
  }

  const maxSummaryLen = Number.isFinite(Number(opts.maxSummaryLen))
    ? Math.max(16, Math.floor(Number(opts.maxSummaryLen)))
    : DEFAULT_MAX_SUMMARY_LEN;
  const expectedMap =
    opts.expectedActions instanceof Map
      ? opts.expectedActions
      : opts.expectedActions && typeof opts.expectedActions === 'object'
        ? new Map(Object.entries(opts.expectedActions))
        : null;
  const hasTargetFilter = opts.currentTargetRef !== undefined && opts.currentTargetRef !== null;
  const currentTargetRef = hasTargetFilter ? cleanStr(opts.currentTargetRef) : '';
  const incomingReqId = cleanStr(opts.requestId);

  const accepted = [];
  const rejected = [];
  const seenActionIds = new Set();

  for (let idx = 0; idx < payload.items.length; idx += 1) {
    const raw = payload.items[idx];
    if (!Array.isArray(raw) || raw.length !== 4) {
      rejected.push({ index: idx, raw, reason: '元组长度必须为 4（疑被截断或格式非法）' });
      continue;
    }
    const [rawActionId, rawKind, rawChoiceId, rawSummary] = raw;
    if (
      typeof rawActionId !== 'string' ||
      typeof rawKind !== 'string' ||
      typeof rawChoiceId !== 'string' ||
      typeof rawSummary !== 'string'
    ) {
      rejected.push({ index: idx, raw, reason: '元组四项必须全部为字符串' });
      continue;
    }

    const actionId = rawActionId.trim();
    const kind = rawKind.trim();
    const choiceId = rawChoiceId.trim();
    const summary = rawSummary;

    if (!actionId || !kind) {
      rejected.push({ index: idx, actionId, reason: '缺少动作编号或动作类型' });
      continue;
    }
    if (summary.length > maxSummaryLen) {
      rejected.push({ index: idx, actionId, reason: `摘要超出长度上限（${maxSummaryLen}）` });
      continue;
    }
    if (seenActionIds.has(actionId)) {
      rejected.push({ index: idx, actionId, reason: '同批回包含重复动作编号' });
      continue;
    }
    seenActionIds.add(actionId);

    if (expectedMap) {
      const expected = expectedMap.get(actionId);
      if (!expected) {
        rejected.push({ index: idx, actionId, reason: '未知或未请求的动作编号' });
        continue;
      }
      if (expected.kind && expected.kind !== kind) {
        rejected.push({ index: idx, actionId, reason: `动作类型不匹配（预期 ${expected.kind}）` });
        continue;
      }
      if (Array.isArray(expected.allowedChoices) && expected.allowedChoices.length > 0 && !expected.allowedChoices.includes(choiceId)) {
        rejected.push({ index: idx, actionId, reason: `选项不在允许集合内：${choiceId}` });
        continue;
      }
      if (hasTargetFilter && expected.targetRef !== undefined && cleanStr(expected.targetRef) !== currentTargetRef) {
        rejected.push({ index: idx, actionId, reason: '动作归属对象与当前上下文不符' });
        continue;
      }
      if (incomingReqId && expected.activeRequestId && cleanStr(expected.activeRequestId) !== incomingReqId) {
        rejected.push({ index: idx, actionId, reason: '回包尝试号与当前有效尝试不符（迟到旧包）' });
        continue;
      }
    }

    accepted.push({
      actionId,
      kind,
      choiceId,
      summary,
      plainTextOnly: true,
    });
  }

  return {
    ok: true,
    accepted,
    rejected,
  };
}

/**
 * Async settlement coordinator: transitions action to `settling`, runs the async write,
 * verifies readback, and only then commits the immutable business receipt and removes
 * that exact `actionId`. On failure/uncertain readback, freezes action in `needs_review`.
 */
export async function settleIngestedActionAsync({
  chatId = 'default',
  widgetId = '',
  actionId = '',
  requestId = '',
  floor = 'latest',
  swipeId = '0',
  summary = '',
  executeWrite,
  verifyReadback,
  ledger = null,
} = {}) {
  const ops = ledger || ledgerCoordinator;
  if (!ops) {
    return { ok: false, reason: '宿主动作账本协调器尚未初始化' };
  }

  const cleanAid = cleanStr(actionId);
  const cleanReqId = cleanStr(requestId);
  const existingReceipt = ops.getReceipt?.(cleanAid);
  if (existingReceipt) {
    return { ok: true, alreadySettled: true, receipt: existingReceipt };
  }

  const settling = ops.markSettling({
    chatId,
    widgetId,
    actionId: cleanAid,
    requestId: cleanReqId,
    externalWriteRisk: true,
    payloadSummary: summary,
  });
  if (!settling.ok) {
    return { ok: false, reason: settling.reason, staleAttempt: Boolean(settling.staleAttempt) };
  }

  let writeRes;
  try {
    writeRes = typeof executeWrite === 'function' ? await executeWrite() : { ok: true };
  } catch (err) {
    ops.markNeedsReview({
      actionId: cleanAid,
      requestId: cleanReqId,
      reason: err?.message || '异步写入抛出异常',
      externalWriteRisk: true,
    });
    return { ok: false, needsReview: true, reason: err?.message || '异步写入失败' };
  }

  if (!writeRes || writeRes.ok !== true) {
    ops.markNeedsReview({
      actionId: cleanAid,
      requestId: cleanReqId,
      reason: writeRes?.reason || '异步写入未确认成功',
      externalWriteRisk: true,
    });
    return { ok: false, needsReview: true, reason: writeRes?.reason || '异步写入未确认' };
  }

  let readback;
  try {
    readback = typeof verifyReadback === 'function' ? await verifyReadback(writeRes) : { verified: false };
  } catch (err) {
    ops.markNeedsReview({
      actionId: cleanAid,
      requestId: cleanReqId,
      reason: err?.message || '读回核对异常',
      externalWriteRisk: true,
    });
    return { ok: false, needsReview: true, reason: err?.message || '读回核对异常' };
  }

  if (!readback || readback.verified !== true) {
    ops.markNeedsReview({
      actionId: cleanAid,
      requestId: cleanReqId,
      reason: '读回校验未通过，已转待核对',
      externalWriteRisk: true,
    });
    return { ok: false, needsReview: true, reason: '读回校验未通过' };
  }

  const settled = ops.confirmSettled({
    chatId,
    widgetId,
    actionId: cleanAid,
    requestId: cleanReqId,
    floor,
    swipeId,
    summary,
    readbackEvidence: readback,
    stateRevision: readback.stateRevision ?? writeRes.stateRevision ?? null,
  });
  if (!settled.ok) {
    ops.markNeedsReview({
      actionId: cleanAid,
      requestId: cleanReqId,
      reason: settled.reason || '回执登记失败',
      externalWriteRisk: true,
    });
    return { ok: false, needsReview: true, reason: settled.reason };
  }

  return { ok: true, settled: true, receipt: settled.receipt };
}
