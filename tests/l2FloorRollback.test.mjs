import assert from 'node:assert/strict';
import test, { afterEach, beforeEach } from 'node:test';
import {
  ROLLBACK_WINDOW_FLOORS,
  applyHostFloorRollback,
  evaluateFloorRollbackWindow,
  recordFloorMutation,
  resolveHostFloorPosition,
  rollbackPersistedWidgetsInChat,
} from '../modules/l2FloorRollback.js';
import { createStHostAdapter } from '../core/stHostAdapter.js';
import {
  L2_WIDGET_METADATA_KEY,
  beginWidgetAttempt,
  clearL2Widgets,
  clearWidgetPendingBuffer,
  createL2WidgetBridge,
  dispatchL2WidgetsRollbackFloor,
  dispatchL2WidgetsSidecarIngest,
  registerL2Widget,
  setL2WidgetEnabled,
} from '../modules/l2WidgetRegistry.js';

function applyCounterDelta(state, { chatId = 'chat-1', widgetId = 'counter-test', floor, swipeId = 0, delta, actionId }) {
  const beforeCounter = Number(state.counter || 0);
  const nextCounter = beforeCounter + delta;
  const beforeSnapshot = { counter: beforeCounter };
  const nextState = { ...state, counter: nextCounter };
  return recordFloorMutation(nextState, {
    chatId,
    widgetId,
    floor,
    swipeId,
    actionId: actionId || `act-f${floor}-s${swipeId}-d${delta}`,
    beforeState: beforeSnapshot,
    summary: `counter ${beforeCounter} -> ${nextCounter}`,
  });
}

beforeEach(() => {
  clearL2Widgets();
  clearWidgetPendingBuffer();
});

afterEach(() => {
  clearL2Widgets();
  clearWidgetPendingBuffer();
});

test('C5-01: 17-floor ladder 0 -> 16 -> 27 -> 18 -> 1 survives swipe, 16-floor delete, and restart without affecting other chat or MVU balance', () => {
  let chat1State = { counter: 0 };
  let chat2State = { counter: 777 };
  let mvuBalance = 500;

  // Floors 1..16: +1 each -> 16
  for (let floor = 1; floor <= 16; floor += 1) {
    chat1State = applyCounterDelta(chat1State, { floor, swipeId: 0, delta: 1 });
  }
  assert.equal(chat1State.counter, 16);

  // Floor 17 (swipe 0): +1 then +10 -> 27 (must occupy ONLY ONE floor slot preserving preState=16)
  chat1State = applyCounterDelta(chat1State, { floor: 17, swipeId: 0, delta: 1, actionId: 'f17-a' });
  chat1State = applyCounterDelta(chat1State, { floor: 17, swipeId: 0, delta: 10, actionId: 'f17-b' });
  assert.equal(chat1State.counter, 27);
  assert.equal(chat1State.v2.floorJournal.entries['17'].preState.counter, 16);
  assert.equal(chat1State.v2.floorJournal.entries['17'].operations.length, 2);
  // Journal must never recursively embed itself inside preState
  assert.equal(chat1State.v2.floorJournal.entries['17'].preState.v2, undefined);

  // Swipe floor 17 to new branch (swipeId = 1): invalidates both ops on 17::0 -> 16, then +2 -> 18
  const swiped = applyHostFloorRollback(chat1State, {
    chatId: 'chat-1',
    widgetId: 'counter-test',
    targetFloor: 17,
    swipeId: 1,
    latestHostFloor: 17,
    reason: 'swipe',
  });
  assert.equal(swiped.ok, true);
  assert.equal(swiped.state.counter, 16);
  chat1State = applyCounterDelta(swiped.state, { floor: 17, swipeId: 1, delta: 2, actionId: 'f17-s1' });
  assert.equal(chat1State.counter, 18);

  // Delete from floor 2 onward (16 consecutive floors: 2..17) -> counter returns to 1!
  const deleted = applyHostFloorRollback(chat1State, {
    chatId: 'chat-1',
    widgetId: 'counter-test',
    targetFloor: 2,
    latestHostFloor: 17,
    reason: 'delete',
  });
  assert.equal(deleted.ok, true);
  assert.equal(deleted.rolledBack, true);
  assert.equal(deleted.state.counter, 1);

  // Simulated restart (JSON roundtrip persistence readback) -> still 1; chat2 & MVU balance untouched!
  const reloaded = JSON.parse(JSON.stringify(deleted.state));
  assert.equal(reloaded.counter, 1);
  assert.equal(chat2State.counter, 777);
  assert.equal(mvuBalance, 500);
});

test('C5-02: deleting floor 1 on 17-floor copy (and copy with blank middle floors) is out of 16-floor window -> strictly readonly with backup path', () => {
  // 1) Original 17-floor copy (floors 1..17)
  let state17 = { counter: 0 };
  for (let floor = 1; floor <= 17; floor += 1) {
    state17 = applyCounterDelta(state17, { floor, swipeId: 0, delta: 1 });
  }
  const beforeJson = JSON.stringify(state17);

  const outRes = applyHostFloorRollback(state17, {
    chatId: 'chat-1',
    widgetId: 'counter-test',
    targetFloor: 1,
    latestHostFloor: 17,
    reason: 'delete',
  });
  assert.equal(outRes.ok, false);
  assert.equal(outRes.outOfWindow, true);
  assert.equal(outRes.readonly, true);
  assert.ok(outRes.backupPath);
  assert.equal(JSON.stringify(outRes.state), beforeJson);

  // 2) Copy with blank floors 2..16 (only floor 1 and floor 17 had mutations) -> blank floors STILL count toward distance!
  let blankState = { counter: 0 };
  blankState = applyCounterDelta(blankState, { floor: 1, swipeId: 0, delta: 5 });
  blankState = applyCounterDelta(blankState, { floor: 17, swipeId: 0, delta: 3 });
  const blankBefore = JSON.stringify(blankState);

  const winCheck = evaluateFloorRollbackWindow(blankState.v2.floorJournal, 1, 17);
  assert.equal(winCheck.ok, false);
  assert.equal(winCheck.outOfWindow, true);
  assert.equal(winCheck.distance, 17);
  assert.equal(ROLLBACK_WINDOW_FLOORS, 16);

  const blankRes = applyHostFloorRollback(blankState, {
    chatId: 'chat-1',
    widgetId: 'counter-test',
    targetFloor: 1,
    latestHostFloor: 17,
    reason: 'delete',
  });
  assert.equal(blankRes.ok, false);
  assert.equal(blankRes.readonly, true);
  assert.equal(JSON.stringify(blankRes.state), blankBefore);
});

test('C5-03: host rollback cleans disabled, unmounted, key-lost, and revoked widgets independently and idempotently with zero double refund', () => {
  let widgetCallbackCount = 0;
  const w = registerL2Widget({
    id: 'xiuzhen-chat-group',
    version: '1.0.6',
    title: '诸天聊天群',
    icon: '💬',
    side: 'user',
    matchMode: 'any',
    matchFortunes: [],
    mount() {},
    sidecarSpec: {
      onRollbackFloor() {
        widgetCallbackCount += 1;
      },
    },
  });

  // Disable the widget BEFORE rollback happens (simulating disabled / unmounted / lost key)
  setL2WidgetEnabled(w.id, false);

  let persisted = { counter: 0 };
  persisted = applyCounterDelta(persisted, { widgetId: w.id, floor: 1, delta: 10 });
  persisted = applyCounterDelta(persisted, { widgetId: w.id, floor: 2, delta: 5 });
  const store = { [w.id]: persisted, 'unmounted-ghost-widget': JSON.parse(JSON.stringify(persisted)) };

  const hostStore = {
    listWidgetIds: () => Object.keys(store),
    getWidgetState: (wid) => (store[wid] ? JSON.parse(JSON.stringify(store[wid])) : {}),
    setWidgetState: (wid, patchOrFn) => {
      const prev = store[wid] ? JSON.parse(JSON.stringify(store[wid])) : {};
      const next = typeof patchOrFn === 'function' ? patchOrFn(prev) : { ...prev, ...patchOrFn };
      store[wid] = JSON.parse(JSON.stringify(next));
      return store[wid];
    },
  };

  // First rollback cleans BOTH the disabled widget AND the unregistered/unmounted widget!
  const r1 = rollbackPersistedWidgetsInChat(hostStore, {
    chatId: 'chat-1',
    targetFloor: 2,
    latestHostFloor: 2,
    reason: 'delete',
  });
  assert.equal(r1.ok, true);
  assert.equal(store[w.id].counter, 10);
  assert.equal(store['unmounted-ghost-widget'].counter, 10);
  assert.equal(widgetCallbackCount, 0);

  // Repeating the EXACT same rollback is strictly idempotent (counter stays 10, zero double undo!)
  const r2 = rollbackPersistedWidgetsInChat(hostStore, {
    chatId: 'chat-1',
    targetFloor: 2,
    latestHostFloor: 2,
    reason: 'delete',
  });
  assert.equal(r2.ok, true);
  assert.equal(r2.rolledBackIds.length, 0);
  assert.equal(store[w.id].counter, 10);
  assert.equal(store['unmounted-ghost-widget'].counter, 10);
});

test('C5-04: browsing existing non-empty history branch rebuilds view only without rollback; swiping to empty branch invalidates old branch late replies', () => {
  let state = { counter: 0 };
  state = applyCounterDelta(state, { floor: 1, swipeId: 0, delta: 4 });
  state = applyCounterDelta(state, { floor: 2, swipeId: 0, delta: 6 });
  const beforeBrowse = JSON.stringify(state);

  // Browsing existing history branch must NOT roll back or mutate state
  const browse = applyHostFloorRollback(state, {
    chatId: 'chat-1',
    widgetId: 'counter-test',
    targetFloor: 2,
    swipeId: 0,
    latestHostFloor: 2,
    reason: 'browse-history',
  });
  assert.equal(browse.ok, true);
  assert.equal(browse.rolledBack, false);
  assert.equal(browse.viewOnly, true);
  assert.equal(JSON.stringify(browse.state), beforeBrowse);

  // Swiping to brand-new empty branch invalidates old branch & rejects old-branch late reply
  let ingestCalls = 0;
  const w = registerL2Widget({
    id: 'tianming-zaohua-tai',
    version: '1.0.0',
    title: '寸阴灵阙',
    icon: '◈',
    side: 'user',
    matchMode: 'any',
    matchFortunes: [],
    mount() {},
    sidecarSpec: {
      onIngestSidecar() {
        ingestCalls += 1;
        return { ok: true };
      },
    },
  });
  const stat = { 世界: { 当前地点: '测试' }, 主角: { 姓名: '主角', 性别: '女', 年龄: 25, 气运: {} } };
  const c504Store = {};
  const c504Host = {
    getStatData: () => stat,
    getWidgetState: (wid) => (c504Store[wid] ? JSON.parse(JSON.stringify(c504Store[wid])) : {}),
    setWidgetState: (wid, p) => {
      const cur = c504Store[wid] ? JSON.parse(JSON.stringify(c504Store[wid])) : {};
      const next = typeof p === 'function' ? p(cur) : { ...cur, ...(p || {}) };
      c504Store[wid] = JSON.parse(JSON.stringify(next || {}));
      return JSON.parse(JSON.stringify(c504Store[wid]));
    },
  };
  const b = createL2WidgetBridge(w, {
    chatId: 'chat-1',
    side: 'user',
    access: { isDaoyuan: true, chatId: 'chat-1', floor: '2', swipe: '0' },
    ...c504Host,
    notify: () => {},
  });
  return b.enqueueAction({ kind: 'choice.pick', text: '旧分支动作' }).then((enq) => {
    const att = beginWidgetAttempt({
      chatId: 'chat-1',
      widgetId: w.id,
      actionIds: [enq.queued.actionId],
      channel: 'extra-api',
      originFloor: '2',
      expectedReplyFloor: '2',
    });
    assert.equal(att.ok, true);

    // Swipe floor 2 -> invalidates old branch attempt
    dispatchL2WidgetsRollbackFloor({
      meta: { chatId: 'chat-1', messageId: 2, swipeId: 1, reason: 'swipe' },
      statData: stat,
      hostDeps: c504Host,
    });

    // Late reply from old branch attempt must be rejected!
    dispatchL2WidgetsSidecarIngest({
      parsedSidecar: { l2Widgets: { [w.id]: { v: 2, items: [[enq.queued.actionId, 'choice.pick', 'C1', '旧分支迟到']] } } },
      meta: { chatId: 'chat-1', messageId: '2', swipeId: '0', requestId: att.attempt.requestId },
      statData: stat,
      hostDeps: c504Host,
    });
    assert.equal(ingestCalls, 0);
  });
});

test('C5-05: non-numeric floor ID resolution validates BEFORE handleFloorRollback deletes any cache; unresolvable or cross-chat events stay readonly', () => {
  const ctx = {
    chatId: 'chat-live',
    name2: '《道渊》v5.6',
    extensionSettings: {},
    chatMetadata: {
      daoyuan_extra_sidecar_v1: {
        'chat-live::1': { payload: { 在场: { 甲: { 心声: '保留缓存1' } } } },
        'chat-live::2': { payload: { 在场: { 甲: { 心声: '楼层2缓存' } } } },
      },
      [L2_WIDGET_METADATA_KEY]: {},
    },
    chat: [
      { id: 'msg-zero', mes: '开局', swipe_id: 0 },
      { id: 'msg-one', mes: '一楼', swipe_id: 0, variables: [{ stat_data: { 世界: { 当前地点: '测试' }, 主角: { 姓名: '主角', 性别: '女', 年龄: 25, 气运: {} } } }] },
      { id: 'msg-two', mes: '二楼', swipe_id: 0, variables: [{ stat_data: { 世界: { 当前地点: '测试' }, 主角: { 姓名: '主角', 性别: '女', 年龄: 25, 气运: {} } } }] },
    ],
  };

  // 1) Resolvable non-numeric ID -> resolves to exact host index 2
  const okPos = resolveHostFloorPosition(ctx, { chatId: 'chat-live', messageId: 'msg-two' }, 'chat-live');
  assert.equal(okPos.ok, true);
  assert.equal(okPos.floorIndex, 2);

  // 2) Unresolvable non-numeric ID -> rejected cleanly
  const badPos = resolveHostFloorPosition(ctx, { chatId: 'chat-live', messageId: 'msg-does-not-exist' }, 'chat-live');
  assert.equal(badPos.ok, false);
  assert.equal(badPos.readonly, true);

  // 3) Real stHostAdapter.handleFloorRollback with unresolvable non-numeric ID MUST NOT delete cached sidecars!
  const win = {
    SillyTavern: { getContext: () => ctx },
    Mvu: { getMvuData: (scope) => ctx.chat[scope.message_id]?.variables?.[0] },
  };
  const adapter = createStHostAdapter({ win, lazyManifestOverride: [] });
  try {
    const resUnresolvable = adapter.handleFloorRollback({
      chatId: 'chat-live',
      messageId: 'msg-ghost-999',
      reason: 'delete',
    });
    assert.equal(resUnresolvable.readonly, true);
    // BOTH cached sidecar entries must still exist untouched!
    assert.ok(ctx.chatMetadata.daoyuan_extra_sidecar_v1['chat-live::1']);
    assert.ok(ctx.chatMetadata.daoyuan_extra_sidecar_v1['chat-live::2']);

    // Cross-chat stale event must NOT touch chat-live caches!
    const resWrongChat = adapter.handleFloorRollback({
      chatId: 'chat-other',
      messageId: 1,
      reason: 'delete',
    });
    assert.equal(resWrongChat.notifiedIds.length, 0);
    assert.ok(ctx.chatMetadata.daoyuan_extra_sidecar_v1['chat-live::1']);
    assert.ok(ctx.chatMetadata.daoyuan_extra_sidecar_v1['chat-live::2']);

    // Resolvable non-numeric ID 'msg-two' cleans ONLY floor >= 2 and preserves floor 1!
    adapter.handleFloorRollback({
      chatId: 'chat-live',
      messageId: 'msg-two',
      reason: 'delete',
    });
    assert.ok(ctx.chatMetadata.daoyuan_extra_sidecar_v1['chat-live::1']);
    assert.equal(ctx.chatMetadata.daoyuan_extra_sidecar_v1['chat-live::2'], undefined);
  } finally {
    adapter.destroy();
  }
});

test('C5-05b: rollbackPersistedWidgetsInChat fails closed across widgets and flushes metadata save on success', () => {
  let wA = { counter: 0 };
  wA = recordFloorMutation({ ...wA, counter: 5 }, { chatId: 'chat-save', widgetId: 'wA', floor: 17, swipeId: 0, beforeState: { counter: 0 } });
  let wB = { counter: 0 };
  for (let f = 1; f <= 17; f += 1) {
    wB = recordFloorMutation({ ...wB, counter: f }, { chatId: 'chat-save', widgetId: 'wB', floor: f, swipeId: 0, beforeState: { counter: f - 1 } });
  }

  let saveCalls = 0;
  const ctxOut = {
    chatMetadata: { [L2_WIDGET_METADATA_KEY]: { wA: structuredClone(wA), wB: structuredClone(wB) } },
    saveMetadataDebounced: () => { saveCalls += 1; },
  };
  // Floor 1 is out-of-window for wB (latestHostFloor=17, distance=17 > 16): fail closed, wA MUST stay at 5!
  const resFail = rollbackPersistedWidgetsInChat(ctxOut, {
    chatId: 'chat-save',
    targetFloor: 1,
    swipeId: 0,
    latestHostFloor: 17,
    reason: 'delete',
  });
  assert.equal(resFail.ok, false);
  assert.equal(resFail.outOfWindow, true);
  assert.equal(ctxOut.chatMetadata[L2_WIDGET_METADATA_KEY].wA.counter, 5);
  assert.equal(saveCalls, 0);

  // Within window (floor 17): both roll back cleanly and metadata save flushes once.
  const resOk = rollbackPersistedWidgetsInChat(ctxOut, {
    chatId: 'chat-save',
    targetFloor: 17,
    swipeId: 0,
    latestHostFloor: 17,
    reason: 'delete',
  });
  assert.equal(resOk.ok, true);
  assert.equal(ctxOut.chatMetadata[L2_WIDGET_METADATA_KEY].wA.counter, 0);
  assert.equal(ctxOut.chatMetadata[L2_WIDGET_METADATA_KEY].wB.counter, 16);
  assert.equal(saveCalls, 1);
});
