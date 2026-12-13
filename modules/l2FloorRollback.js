/**
 * 16-floor continuous rollback journal, host floor-position resolver, and idempotent
 * host-first widget cleanup for Daoyuan Mystic Eye (Stage 1C / C5).
 *
 * Guarantees:
 * - Tracks per-floor pre-states grouped by `(chatId, widgetId, floor)` without recursively
 *   embedding the journal or action ledger inside snapshots.
 * - Multiple mutations on the same floor occupy a single floor slot, preserving the FIRST
 *   pre-state while recording operations in order.
 * - Blank host floors count toward the 16-floor rollback distance (`latest - target + 1 <= 16`).
 * - Out-of-window rollbacks or unresolvable non-numeric floor IDs refuse writes and return
 *   `readonly: true` with backup metadata BEFORE clearing caches.
 * - Host cleans persisted states independently of widget enabled/mounted/key/permission state
 *   and does so idempotently (no double undo or duplicate refund).
 */

export const ROLLBACK_WINDOW_FLOORS = 16;
const L2_WIDGET_METADATA_KEY = 'daoyuan_l2_widgets_v1';

function clonePlain(val) {
  if (val === null || val === undefined || typeof val !== 'object') return val;
  return JSON.parse(JSON.stringify(val));
}

function cleanStr(val, fallback = '') {
  if (val === undefined || val === null) return fallback;
  return String(val).trim();
}

function stripRecursiveMeta(snapshot) {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) return {};
  const copy = clonePlain(snapshot);
  if (copy.v2 && typeof copy.v2 === 'object') {
    const { floorJournal: _fj, actionLedger: _al, ...restV2 } = copy.v2;
    if (Object.keys(restV2).length > 0) copy.v2 = restV2;
    else delete copy.v2;
  }
  return copy;
}

/**
 * Resolves a rollback event's `messageId` strictly against the live host context.
 * Validates chat identity first and resolves non-numeric IDs via `ctx.chat` ordering.
 */
export function resolveHostFloorPosition(ctx, meta = {}, activeChatId = '') {
  const expectedChat = cleanStr(activeChatId || ctx?.chatId || ctx?.characterId, 'default');
  const incomingChat = cleanStr(meta?.chatId, expectedChat);
  if (incomingChat !== expectedChat) {
    return {
      ok: false,
      crossChat: true,
      readonly: true,
      reason: '回滚事件不属于当前活跃聊天，已拦截且未修改缓存',
    };
  }

  const rawMsgId = meta?.messageId;
  const chatArr = Array.isArray(ctx?.chat) ? ctx.chat : [];
  const latestHostFloor = chatArr.length > 0 ? chatArr.length - 1 : -1;

  // Reject explicit 'latest' string — never guess broad cleanup
  if (typeof rawMsgId === 'string' && rawMsgId.trim().toLowerCase() === 'latest') {
    return {
      ok: false,
      unresolvable: true,
      readonly: true,
      reason: '禁止将 latest 作为破坏性回滚楼层，已保持只读',
    };
  }

  if (rawMsgId !== undefined && rawMsgId !== null && String(rawMsgId).trim() !== '') {
    const num = Number(rawMsgId);
    if (Number.isInteger(num) && num >= 0 && String(rawMsgId).trim() === String(num)) {
      return {
        ok: true,
        floorIndex: num,
        latestHostFloor: Math.max(latestHostFloor, num),
        resolvedFrom: 'numeric',
      };
    }

    // Non-numeric ID: must locate exact index in host chat array
    const needle = String(rawMsgId).trim();
    const idx = chatArr.findIndex((msg) => {
      if (!msg || typeof msg !== 'object') return false;
      return (
        String(msg.id ?? '') === needle ||
        String(msg.mesId ?? '') === needle ||
        String(msg.uid ?? '') === needle ||
        String(msg.extra?.id ?? '') === needle ||
        String(msg.send_date ?? '') === needle
      );
    });
    if (idx >= 0) {
      return {
        ok: true,
        floorIndex: idx,
        latestHostFloor: Math.max(latestHostFloor, idx),
        resolvedFrom: 'host-order',
      };
    }
    return {
      ok: false,
      unresolvable: true,
      readonly: true,
      reason: `无法在宿主消息列表中定位楼层标识「${needle}」，已保持只读并保留缓存`,
    };
  }

  // Omitted messageId: only safe if host chat array is present (uses latest concrete index)
  if (latestHostFloor >= 0) {
    return {
      ok: true,
      floorIndex: latestHostFloor,
      latestHostFloor,
      resolvedFrom: 'tail-fallback',
    };
  }
  return {
    ok: false,
    unresolvable: true,
    readonly: true,
    reason: '缺少可验证的楼层序号，已保持只读',
  };
}

/**
 * Records a private mutation on `floor` inside `state.v2.floorJournal`.
 * Multiple mutations on the same floor keep the FIRST `preState` and occupy a single floor slot.
 */
export function recordFloorMutation(
  state,
  { chatId = 'default', widgetId = '', floor, swipeId = 0, actionId = '', sourceIds = [], beforeState = {}, summary = '' } = {}
) {
  const floorNum = Number(floor);
  if (!Number.isInteger(floorNum) || floorNum < 0) {
    throw new Error(`无效的楼层序号：${String(floor)}`);
  }
  const base = state && typeof state === 'object' ? clonePlain(state) : {};
  const v2 = base.v2 && typeof base.v2 === 'object' ? { ...base.v2 } : { version: 2, rev: 0 };
  const prevJournal =
    v2.floorJournal && typeof v2.floorJournal === 'object'
      ? clonePlain(v2.floorJournal)
      : {
          version: 2,
          chatId: cleanStr(chatId, 'default'),
          widgetId: cleanStr(widgetId),
          latestFloor: floorNum,
          earliestRecordedFloor: floorNum,
          entries: {},
        };

  const key = String(floorNum);
  const swipeStr = cleanStr(swipeId, '0');
  const existing = prevJournal.entries[key];
  const op = {
    actionId: cleanStr(actionId),
    swipeId: swipeStr,
    sourceIds: Array.isArray(sourceIds) ? sourceIds.map((s) => cleanStr(s)).filter(Boolean) : [],
    summary: cleanStr(summary),
    recordedAt: Date.now(),
  };

  if (existing && cleanStr(existing.swipeId, '0') === swipeStr) {
    existing.operations = [...(Array.isArray(existing.operations) ? existing.operations : []), op];
  } else {
    prevJournal.entries[key] = {
      floor: floorNum,
      swipeId: swipeStr,
      preState: stripRecursiveMeta(beforeState),
      operations: [op],
      backupRef: `backup://${cleanStr(chatId, 'default')}/${cleanStr(widgetId)}/floor-${floorNum}`,
    };
  }

  prevJournal.latestFloor = Math.max(Number(prevJournal.latestFloor ?? floorNum), floorNum);
  prevJournal.earliestRecordedFloor = Math.min(Number(prevJournal.earliestRecordedFloor ?? floorNum), floorNum);

  // Prune entries strictly older than the 16-floor rolling window
  const minKeepFloor = prevJournal.latestFloor - (ROLLBACK_WINDOW_FLOORS - 1);
  for (const k of Object.keys(prevJournal.entries)) {
    if (Number(k) < minKeepFloor) {
      delete prevJournal.entries[k];
    }
  }

  v2.floorJournal = prevJournal;
  base.v2 = v2;
  return base;
}

/**
 * Evaluates whether rolling back `targetFloor` falls within the continuous 16-floor window.
 * Blank floors between mutations count toward distance (`latest - target + 1`).
 */
export function evaluateFloorRollbackWindow(journal, targetFloor, latestHostFloor = -1) {
  const target = Number(targetFloor);
  if (!Number.isInteger(target) || target < 0) {
    return {
      ok: false,
      unresolvable: true,
      readonly: true,
      distance: Infinity,
      limit: ROLLBACK_WINDOW_FLOORS,
      affectedFloors: [],
      reason: '目标楼层无效，无法回档',
    };
  }
  const journalLatest = Number.isFinite(Number(journal?.latestFloor)) ? Number(journal.latestFloor) : -1;
  const effectiveLatest = Math.max(Number(latestHostFloor), journalLatest);
  if (effectiveLatest < 0 || target > effectiveLatest) {
    return {
      ok: true,
      distance: 0,
      limit: ROLLBACK_WINDOW_FLOORS,
      affectedFloors: [],
      backupPath: '',
    };
  }

  const distance = effectiveLatest - target + 1;
  if (distance > ROLLBACK_WINDOW_FLOORS) {
    return {
      ok: false,
      outOfWindow: true,
      readonly: true,
      distance,
      limit: ROLLBACK_WINDOW_FLOORS,
      affectedFloors: [],
      backupPath: `backup://${cleanStr(journal?.chatId, 'default')}/${cleanStr(journal?.widgetId)}/pre-floor-${target}`,
      reason: `回档跨度 ${distance} 层超出最近 ${ROLLBACK_WINDOW_FLOORS} 层窗口，已切换只读并保留备份路径`,
    };
  }

  const entries = journal?.entries && typeof journal.entries === 'object' ? journal.entries : {};
  const affectedFloors = Object.keys(entries)
    .map(Number)
    .filter((f) => Number.isInteger(f) && f >= target)
    .sort((a, b) => b - a); // descending for reverse-order undo

  return {
    ok: true,
    distance,
    limit: ROLLBACK_WINDOW_FLOORS,
    affectedFloors,
    backupPath: '',
  };
}

/**
 * Applies a host-authoritative floor rollback to a single widget's persisted state.
 */
export function applyHostFloorRollback(
  state,
  { chatId = 'default', widgetId = '', targetFloor, swipeId = 0, latestHostFloor = -1, reason = 'delete' } = {}
) {
  const before = state && typeof state === 'object' ? clonePlain(state) : {};
  const cleanReason = cleanStr(reason, 'delete');

  // Browsing existing non-empty history branch: view rebuild ONLY, zero destructive writes!
  if (cleanReason === 'browse-history' || cleanReason === 'view-history') {
    return {
      ok: true,
      rolledBack: false,
      viewOnly: true,
      revertedFloors: [],
      state: before,
    };
  }

  const journal = before.v2?.floorJournal;
  if (!journal || typeof journal !== 'object') {
    return {
      ok: true,
      rolledBack: false,
      idempotent: true,
      revertedFloors: [],
      state: before,
    };
  }

  const win = evaluateFloorRollbackWindow(journal, targetFloor, latestHostFloor);
  if (!win.ok) {
    return {
      ok: false,
      rolledBack: false,
      outOfWindow: Boolean(win.outOfWindow),
      readonly: true,
      distance: win.distance,
      backupPath: win.backupPath,
      reason: win.reason,
      state: before,
    };
  }

  if (win.affectedFloors.length === 0) {
    return {
      ok: true,
      rolledBack: false,
      idempotent: true,
      revertedFloors: [],
      state: before,
    };
  }

  // Restore from the earliest affected floor's pre-state (equivalent to reverse-order undo of all affected floors)
  const earliestAffected = win.affectedFloors[win.affectedFloors.length - 1];
  const anchorEntry = journal.entries[String(earliestAffected)];
  if (!anchorEntry || !anchorEntry.preState || typeof anchorEntry.preState !== 'object') {
    return {
      ok: false,
      rolledBack: false,
      readonly: true,
      backupPath: `backup://${cleanStr(chatId, 'default')}/${cleanStr(widgetId)}/floor-${earliestAffected}`,
      reason: '缺少可信回滚前态，已停止写入并保持只读',
      state: before,
    };
  }

  const next = clonePlain(before);
  // Restore preState fields cleanly without wiping unrelated v2 metadata or preMigrationBackup
  for (const [k, v] of Object.entries(anchorEntry.preState)) {
    if (k === 'v2') continue;
    next[k] = clonePlain(v);
  }

  const nextJournal = clonePlain(journal);
  const removedActionIds = new Set();
  for (const floorNum of win.affectedFloors) {
    const entry = nextJournal.entries[String(floorNum)];
    for (const op of Array.isArray(entry?.operations) ? entry.operations : []) {
      if (op?.actionId) removedActionIds.add(op.actionId);
    }
    delete nextJournal.entries[String(floorNum)];
  }
  const remainingFloors = Object.keys(nextJournal.entries).map(Number).filter(Number.isInteger);
  nextJournal.latestFloor = remainingFloors.length > 0 ? Math.max(...remainingFloors) : Math.max(0, Number(targetFloor) - 1);

  if (!next.v2 || typeof next.v2 !== 'object') next.v2 = { version: 2, rev: 0 };
  next.v2.floorJournal = nextJournal;

  // Prune receipts and active actions belonging to reverted floors / actions
  if (next.v2.actionLedger && typeof next.v2.actionLedger === 'object') {
    if (Array.isArray(next.v2.actionLedger.receipts)) {
      next.v2.actionLedger.receipts = next.v2.actionLedger.receipts.filter((r) => {
        if (removedActionIds.has(r?.actionId)) return false;
        const rf = Number(r?.floor);
        return !Number.isInteger(rf) || rf < Number(targetFloor);
      });
    }
    if (Array.isArray(next.v2.actionLedger.active)) {
      next.v2.actionLedger.active = next.v2.actionLedger.active.filter((a) => {
        if (removedActionIds.has(a?.actionId)) return false;
        const af = Number(a?.messageId);
        return !Number.isInteger(af) || af < Number(targetFloor);
      });
    }
  }

  return {
    ok: true,
    rolledBack: true,
    revertedFloors: win.affectedFloors,
    revertedActionIds: [...removedActionIds],
    swipeId: cleanStr(swipeId, '0'),
    state: next,
  };
}

/**
 * Host-first rollback over ALL persisted widgets in a chat (including disabled,
 * unmounted, revoked, or unregistered widgets) before live callbacks run.
 */
export function rollbackPersistedWidgetsInChat(
  hostStoreOrCtx,
  { chatId = 'default', targetFloor, swipeId = 0, latestHostFloor = -1, reason = 'delete' } = {}
) {
  const isCustomStore =
    typeof hostStoreOrCtx?.getWidgetState === 'function' &&
    typeof hostStoreOrCtx?.setWidgetState === 'function';

  const widgetIds = isCustomStore
    ? typeof hostStoreOrCtx.listWidgetIds === 'function'
      ? hostStoreOrCtx.listWidgetIds()
      : []
    : Object.keys(hostStoreOrCtx?.chatMetadata?.[L2_WIDGET_METADATA_KEY] || {});

  const rolledBackIds = [];
  const readonlyIds = [];
  const outOfWindowIds = [];
  const staged = [];

  // Pass 1: evaluate every widget before mutating so an out-of-window / readonly
  // failure fails closed across the chat instead of leaving partial rollback state.
  for (const wid of widgetIds) {
    const raw = isCustomStore
      ? hostStoreOrCtx.getWidgetState(wid)
      : hostStoreOrCtx?.chatMetadata?.[L2_WIDGET_METADATA_KEY]?.[wid];
    if (!raw || typeof raw !== 'object' || !raw.v2?.floorJournal) continue;

    const res = applyHostFloorRollback(raw, {
      chatId,
      widgetId: wid,
      targetFloor,
      swipeId,
      latestHostFloor,
      reason,
    });
    if (!res.ok) {
      readonlyIds.push(wid);
      if (res.outOfWindow) outOfWindowIds.push(wid);
      continue;
    }
    if (res.rolledBack) {
      staged.push({ wid, state: res.state });
    }
  }

  if (readonlyIds.length > 0) {
    return {
      ok: false,
      outOfWindow: outOfWindowIds.length > 0,
      readonly: true,
      rolledBackIds,
      readonlyIds,
      outOfWindowIds,
    };
  }

  // Pass 2: commit all rolled-back widget states and flush host metadata persistence.
  for (const { wid, state } of staged) {
    if (isCustomStore) {
      hostStoreOrCtx.setWidgetState(wid, () => state);
    } else if (hostStoreOrCtx?.chatMetadata?.[L2_WIDGET_METADATA_KEY]) {
      hostStoreOrCtx.chatMetadata[L2_WIDGET_METADATA_KEY][wid] = state;
    }
    rolledBackIds.push(wid);
  }

  if (!isCustomStore && rolledBackIds.length > 0) {
    try {
      if (typeof hostStoreOrCtx?.saveMetadataDebounced === 'function') {
        hostStoreOrCtx.saveMetadataDebounced();
      } else if (typeof hostStoreOrCtx?.saveMetadata === 'function') {
        hostStoreOrCtx.saveMetadata();
      }
    } catch (err) {
      console.warn('[MysticEye]', err);
    }
  }

  return {
    ok: true,
    outOfWindow: false,
    readonly: false,
    rolledBackIds,
    readonlyIds,
    outOfWindowIds,
  };
}
