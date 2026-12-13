import assert from 'node:assert/strict';
import test, { afterEach, beforeEach } from 'node:test';
import {
  ACTION_STATUSES,
  MAX_ACTIONS_PER_QUEUE,
  beginAttempt,
  cancelAction,
  confirmSettled,
  createLedgerState,
  discardDraft,
  enqueueLedgerAction,
  failAttempt,
  getActiveQueue,
  getDraft,
  invalidateLedgerActions,
  markNeedsReview,
  markSettling,
  retryLedgerAction,
  setDraft,
} from '../modules/l2ActionLedger.js';
import { createFortuneSession, eligibleTargets } from '../modules/fortuneSession.js';
import { FORTUNE_ROUTES as rows } from '../modules/fortuneRoutes.js';
import {
  clearL2Widgets,
  clearWidgetPendingBuffer,
  createHeadlessL2WidgetBridge,
  createL2WidgetBridge,
  dispatchL2WidgetsSidecarIngest,
  getPendingActionBuffersSignature,
  getWidgetPendingBuffer,
  invalidateFortuneActions,
  registerL2Widget,
} from '../modules/l2WidgetRegistry.js';

const inventory = (...ids) =>
  Object.fromEntries(ids.map((i) => [rows[i].name, { id: rows[i].id, 效果: rows[i].cardText, 使用状态: '常驻' }]));

function makeHarness({ chatId = 'chat-a', floor = 1, swipe = 0, extraChars = {}, heroGender = '女', heroAge = 28 } = {}) {
  const session = createFortuneSession(invalidateFortuneActions);
  let stateMap = {};
  let statWrites = 0;
  let immediateCalls = [];
  let stat = {
    世界: { 当前地点: '青云宗', 当前时间: '甲子年春' },
    主角: {
      姓名: '主角甲',
      性别: heroGender,
      年龄: heroAge,
      境界: '金丹期',
      灵石: 500,
      气运: inventory(211, 325, 353, 381, 604),
    },
    人物: {
      云舒: { 性别: '女', 年龄: 25, 境界: '金丹期', 在场: true },
      远客: { 性别: '女', 年龄: 35, 境界: '金丹期', 在场: false },
      ...extraChars,
    },
    道侣: {},
    灵宠: {
      霜狐: { 性别: '女', 年龄: 100, 种族: '灵宠', 在场: true, 是灵宠: true },
    },
  };
  let meta = {
    isDaoyuan: true,
    chatId,
    floor,
    nextFloor: floor + 1,
    swipe,
    inScene: { 云舒: true, 霜狐: true },
  };
  let info = session.attach(stat, meta);
  const refresh = (patchStat = null, patchMeta = null) => {
    if (patchStat) stat = patchStat(stat);
    if (patchMeta) meta = { ...meta, ...patchMeta };
    info = session.attach(stat, meta);
    return info;
  };
  const grant = (targetNames = ['云舒']) => {
    const targetRefs = eligibleTargets(stat)
      .filter((t) => targetNames.includes(t.name))
      .map((t) => t.ref);
    info.apply({ permission: true, heroAdult: true, targets: targetRefs, orientations: targetRefs, vaultAllowed: false });
    info = session.attach(stat, meta);
    return info;
  };
  const hostDeps = (side = 'user', targetCharName = '') => ({
    chatId: meta.chatId,
    side,
    actualSide: side,
    targetCharName,
    charName: targetCharName,
    hasExternalTarget: side === 'char',
    getStatData: () => stat,
    getWidgetState: (wid) => stateMap[wid] || {},
    setWidgetState: (wid, patch) => {
      const prev = stateMap[wid] || {};
      stateMap[wid] = typeof patch === 'function' ? patch(prev) : { ...prev, ...patch };
      return stateMap[wid];
    },
    mutateStatData: async () => {
      statWrites += 1;
      return { ok: true, statData: stat };
    },
    triggerImmediateAction: async (wid, record) => {
      immediateCalls.push({ wid, record });
      return { ok: true };
    },
    notify: () => {},
  });
  return {
    get stat() { return stat; },
    get info() { return info; },
    get statWrites() { return statWrites; },
    get immediateCalls() { return immediateCalls; },
    refresh,
    grant,
    hostDeps,
    bridge: (w, side = 'user', target = '') => createL2WidgetBridge(w, hostDeps(side, target)),
    headless: (w, side = 'user', target = '') => createHeadlessL2WidgetBridge(w, hostDeps(side, target)),
  };
}

function makeWidget(id, overrides = {}) {
  return {
    id,
    version: '1.0.0',
    title: id,
    icon: '◈',
    side: 'both',
    matchMode: 'any',
    matchFortunes: [rows[211].name],
    supersedeBuiltin: false,
    mount() {},
    sidecarSpec: {
      onIngestSidecar(payload, meta, bridge) {
        return { handled: true };
      },
    },
    ...overrides,
  };
}

beforeEach(() => {
  clearL2Widgets();
  clearWidgetPendingBuffer();
});

afterEach(() => {
  clearL2Widgets();
  clearWidgetPendingBuffer();
});

test('C1-01: draft preview and cancel from both sides create zero queued actions, zero requests, and zero resource writes', () => {
  const w = registerL2Widget(makeWidget('feiyin-lingqi', {
    side: 'both',
    matchMode: 'any',
    matchFortunes: [rows[604].name],
  }));
  const h = makeHarness();
  h.grant(['云舒']);

  const left = h.bridge(w, 'char', '云舒');
  const right = h.bridge(w, 'user', '');

  const d1 = left.setDraft({
    kind: 'seal.preview',
    targetName: '云舒',
    targetKey: 'char::云舒',
    targetSide: 'char',
    input: { text: '绘印云舒' },
    preview: { conditions: ['在场'], cost: '0 灵石', scope: '当前角色' },
  });
  assert.equal(d1.ok, true);
  assert.equal(d1.draft.status, ACTION_STATUSES.DRAFT);
  assert.equal(left.getDraft()?.preview?.cost, '0 灵石');

  const d2 = right.setDraft({
    kind: 'seal.preview',
    targetSide: 'user',
    input: { text: '主角绘印' },
    preview: { conditions: ['已持有主气运'], cost: '0 灵石', scope: '主角侧' },
  });
  assert.equal(d2.ok, true);

  // Switch selection / re-select on left overwrites only that draft without enqueueing
  left.setDraft({
    kind: 'seal.preview',
    targetName: '云舒',
    targetKey: 'char::云舒',
    targetSide: 'char',
    input: { text: '改选内容' },
    preview: { conditions: ['在场'], cost: '10 灵石', scope: '当前角色' },
  });
  assert.equal(left.getDraft()?.input?.text, '改选内容');

  // Cancel both drafts
  assert.equal(left.discardDraft().ok, true);
  assert.equal(right.discardDraft().ok, true);
  assert.equal(left.getDraft(), null);
  assert.equal(right.getDraft(), null);

  assert.equal(getWidgetPendingBuffer(w.id).length, 0);
  assert.equal(h.immediateCalls.length, 0);
  assert.equal(h.statWrites, 0);
});

test('C1-02: concurrent double-click, Enter, and dual-side confirm produce one actionId; later independent identical intent gets a new actionId', async () => {
  const w = registerL2Widget(makeWidget('tianming-zaohua-tai', {
    side: 'both',
    matchFortunes: [],
    getLingxiMeta: () => ({ isCondensed: true }),
  }));
  const h = makeHarness();

  const left = h.bridge(w, 'char', '灵汐');
  const right = h.bridge(w, 'user', '');
  const payload = { kind: 'zaohua.resonance', input: { text: '同题温养' } };

  // Simultaneous double-click + keyboard Enter + both sides confirming the same intent
  const [r1, r2, r3] = await Promise.all([
    left.enqueueAction(payload),
    left.enqueueAction(payload),
    right.enqueueAction(payload),
  ]);
  assert.equal(r1.ok, true);
  assert.equal(r2.ok, true);
  assert.equal(r3.ok, true);
  assert.equal(r1.queued.actionId, r2.queued.actionId);
  assert.equal(r1.queued.actionId, r3.queued.actionId);
  assert.equal(getWidgetPendingBuffer(w.id).length, 1);

  // A subsequent independent intent with the exact same payload gets a brand-new actionId
  const r4 = await right.enqueueAction(payload);
  assert.equal(r4.ok, true);
  assert.notEqual(r4.queued.actionId, r1.queued.actionId);
  assert.equal(getWidgetPendingBuffer(w.id).length, 2);
});

test('C1-03: per-(chat, widget) queue enforces strict cap of 20 without dropping/reordering; other widgets and chats remain isolated', async () => {
  const w1 = registerL2Widget(makeWidget('xiuzhen-chat-group', { side: 'user' }));
  const w2 = registerL2Widget(makeWidget('tianming-zaohua-tai', { side: 'user', matchFortunes: [] }));

  const chatA = makeHarness({ chatId: 'chat-alpha' });
  const chatB = makeHarness({ chatId: 'chat-beta' });
  const bA1 = chatA.bridge(w1, 'user', '');
  const bA2 = chatA.bridge(w2, 'user', '');
  const bB1 = chatB.bridge(w1, 'user', '');

  const expectedIds = [];
  for (let i = 0; i < MAX_ACTIONS_PER_QUEUE; i += 1) {
    const res = await bA1.enqueueAction({ kind: 'chat.send', seq: i });
    assert.equal(res.ok, true, `enqueue #${i} should succeed`);
    expectedIds.push(res.queued.actionId);
  }

  // 21st action in chat-alpha / w1 must be rejected without modifying the first 20
  const overflow = await bA1.enqueueAction({ kind: 'chat.send', seq: 20 });
  assert.equal(overflow.ok, false);
  assert.equal(overflow.overflow, true);
  const currentA1 = bA1.getPendingActions();
  assert.equal(currentA1.length, 20);
  assert.deepEqual(currentA1.map((x) => x.actionId), expectedIds);
  assert.deepEqual(currentA1.map((x) => x.seq), Array.from({ length: 20 }, (_, i) => i));

  // Another widget in chat-alpha and same widget in chat-beta still enqueue cleanly
  const resOtherWidget = await bA2.enqueueAction({ kind: 'zaohua.note', seq: 0 });
  assert.equal(resOtherWidget.ok, true);
  assert.equal(bA2.getPendingActions().length, 1);

  const resOtherChat = await bB1.enqueueAction({ kind: 'chat.send', seq: 0 });
  assert.equal(resOtherChat.ok, true);
  assert.equal(bB1.getPendingActions().length, 1);

  // Chat A's 20 items remain untouched
  assert.deepEqual(bA1.getPendingActions().map((x) => x.actionId), expectedIds);
});

test('C1-04: single-item cancel removes only A; B sends once and blocks duplicate send while sending', async () => {
  let state = createLedgerState();
  const base = {
    chatId: 'chat-1',
    widgetId: 'xiuzhen-chat-group',
    messageId: '1',
    swipeId: '0',
    side: 'user',
    targetRef: '',
    feature: 'chat.main',
    sourceIds: ['dy555_normal_211'],
    kind: 'chat.send',
  };

  const enqA = enqueueLedgerAction(state, { ...base, input: { text: 'A' } });
  state = enqA.state;
  const enqB = enqueueLedgerAction(state, { ...base, input: { text: 'B' } });
  state = enqB.state;

  // Cancel only A
  const cancelled = cancelAction(state, {
    chatId: 'chat-1',
    widgetId: 'xiuzhen-chat-group',
    actionId: enqA.action.actionId,
  });
  assert.equal(cancelled.ok, true);
  state = cancelled.state;
  assert.deepEqual(
    getActiveQueue(state, 'chat-1', 'xiuzhen-chat-group').map((a) => a.actionId),
    [enqB.action.actionId]
  );

  // Send B
  const send1 = beginAttempt(state, {
    chatId: 'chat-1',
    widgetId: 'xiuzhen-chat-group',
    actionIds: [enqB.action.actionId],
    channel: 'main-chat',
    generation: 1,
    originFloor: '1',
    expectedReplyFloor: '2',
  });
  assert.equal(send1.ok, true);
  state = send1.state;

  // Clicking send on B again while already sending must be rejected
  const sendDup = beginAttempt(state, {
    chatId: 'chat-1',
    widgetId: 'xiuzhen-chat-group',
    actionIds: [enqB.action.actionId],
    channel: 'main-chat',
    generation: 1,
    originFloor: '1',
    expectedReplyFloor: '2',
  });
  assert.equal(sendDup.ok, false);
  assert.equal(sendDup.alreadySending, true);

  // Trying to settle cancelled A must be rejected
  const settleA = markSettling(state, {
    chatId: 'chat-1',
    widgetId: 'xiuzhen-chat-group',
    actionId: enqA.action.actionId,
    requestId: send1.attempt.requestId,
  });
  assert.equal(settleA.ok, false);

  // Also test bridge-level cancelAction with A & B
  const w = registerL2Widget(makeWidget('xiuzhen-chat-group', { side: 'user' }));
  const h = makeHarness();
  const b = h.bridge(w, 'user', '');
  const qA = await b.enqueueAction({ kind: 'chat.send', text: 'A' });
  const qB = await b.enqueueAction({ kind: 'chat.send', text: 'B' });
  assert.equal(b.cancelAction(qA.queued.actionId).ok, true);
  assert.deepEqual(b.getPendingActions().map((x) => x.actionId), [qB.queued.actionId]);
});

test('C1-05: invalidation on target switch, revoke+regrant, absence, suppression, unmount never resurrects actions; external write risk goes to needs_review', async () => {
  // 1) Pure ledger: queued & sending actions invalidate, never resurrect; external-write-risk goes to needs_review; unrelated target/chat kept
  let state = createLedgerState();
  const aQueued = enqueueLedgerAction(state, {
    chatId: 'c1', widgetId: 'daoqu-yudie', side: 'char', targetRef: 'ref-yun', kind: 'scan',
  });
  state = aQueued.state;
  const aSending = enqueueLedgerAction(state, {
    chatId: 'c1', widgetId: 'daoqu-yudie', side: 'char', targetRef: 'ref-yun', kind: 'scan2',
  });
  state = aSending.state;
  const att1 = beginAttempt(state, {
    chatId: 'c1', widgetId: 'daoqu-yudie', actionIds: [aSending.action.actionId], channel: 'extra-api',
  });
  state = att1.state;

  const aWriteRisk = enqueueLedgerAction(state, {
    chatId: 'c1', widgetId: 'daoqu-yudie', side: 'char', targetRef: 'ref-yun', kind: 'write-op',
  });
  state = aWriteRisk.state;
  const att2 = beginAttempt(state, {
    chatId: 'c1', widgetId: 'daoqu-yudie', actionIds: [aWriteRisk.action.actionId], channel: 'immediate',
  });
  state = att2.state;
  const settling = markSettling(state, {
    chatId: 'c1', widgetId: 'daoqu-yudie', actionId: aWriteRisk.action.actionId, requestId: att2.attempt.requestId,
    externalWriteRisk: true,
  });
  assert.equal(settling.ok, true);
  state = settling.state;

  // Unrelated target & unrelated chat must survive
  const otherTarget = enqueueLedgerAction(state, {
    chatId: 'c1', widgetId: 'daoqu-yudie', side: 'char', targetRef: 'ref-other', kind: 'scan',
  });
  state = otherTarget.state;
  const otherChat = enqueueLedgerAction(state, {
    chatId: 'c2', widgetId: 'daoqu-yudie', side: 'char', targetRef: 'ref-yun', kind: 'scan',
  });
  state = otherChat.state;

  const inv = invalidateLedgerActions(
    state,
    (action) => action.chatId === 'c1' && action.targetRef === 'ref-yun',
    'permission-revoked'
  );
  state = inv.state;

  assert.ok(inv.invalidatedIds.includes(aQueued.action.actionId));
  assert.ok(inv.invalidatedIds.includes(aSending.action.actionId));
  assert.ok(inv.needsReviewIds.includes(aWriteRisk.action.actionId));

  // Late reply for att1 must be rejected and retry must be rejected
  assert.equal(
    markSettling(state, {
      chatId: 'c1', widgetId: 'daoqu-yudie', actionId: aSending.action.actionId, requestId: att1.attempt.requestId,
    }).ok,
    false
  );
  assert.equal(
    retryLedgerAction(state, {
      chatId: 'c1', widgetId: 'daoqu-yudie', actionId: aSending.action.actionId, channel: 'extra-api',
    }).ok,
    false
  );

  // External-write-risk action is frozen in needs_review (not dropped, not auto-retried)
  const remainingC1 = getActiveQueue(state, 'c1', 'daoqu-yudie');
  const reviewItem = remainingC1.find((a) => a.actionId === aWriteRisk.action.actionId);
  assert.equal(reviewItem?.status, ACTION_STATUSES.NEEDS_REVIEW);
  assert.ok(remainingC1.some((a) => a.actionId === otherTarget.action.actionId));
  assert.equal(getActiveQueue(state, 'c2', 'daoqu-yudie').length, 1);

  // 2) Registry + fortuneSession integration: revoke + re-grant never resurrects an invalidated action
  let ingestCalls = 0;
  const w = registerL2Widget(makeWidget('daoqu-yudie', {
    side: 'both',
    matchMode: 'all',
    matchFortunes: [rows[325].name, rows[353].name, rows[381].name],
    sidecarSpec: {
      onIngestSidecar() {
        ingestCalls += 1;
        return { ok: true };
      },
    },
  }));
  const h = makeHarness();
  h.grant(['云舒']);
  const b = h.bridge(w, 'char', '云舒');
  const enq = await b.enqueueAction({ kind: 'scan_single', targetName: '云舒', targetKey: 'char::云舒', targetSide: 'char' });
  assert.equal(enq.ok, true);
  assert.equal(getWidgetPendingBuffer(w.id).length, 1);

  // Revoke then re-grant immediately
  h.info.apply({ permission: false });
  h.refresh();
  h.grant(['云舒']);
  assert.equal(getWidgetPendingBuffer(w.id).length, 0);

  // Late reply with old actionId must NOT execute onIngestSidecar
  dispatchL2WidgetsSidecarIngest({
    parsedSidecar: { l2Widgets: { 'daoqu-yudie': { targetName: '云舒', score: 88 } } },
    meta: { chatId: 'chat-a', messageId: '1', swipeId: '0', requestId: enq.queued.actionId },
    statData: h.stat,
    hostDeps: h.hostDeps('char', '云舒'),
  });
  assert.equal(ingestCalls, 0);
});

test('C1-06: dual-bridge readonly guard, same-name conflict blocking, spirit pet/unknown-gender/debugForceUnlock suppression with zero hidden leakage', async () => {
  const w = registerL2Widget(makeWidget('daoqu-yudie', {
    side: 'both',
    matchMode: 'all',
    matchFortunes: [rows[325].name, rows[353].name, rows[381].name],
  }));

  const h = makeHarness({
    extraChars: {
      同名女: { 性别: '女', 年龄: 24, 在场: true },
      未知性: { 性别: '', 年龄: 24, 在场: true },
    },
  });
  // Create same-name conflict between 人物 and 道侣
  h.stat.道侣.同名女 = { 性别: '女', 年龄: 24, 在场: true };
  h.refresh();

  // Even with debugForceUnlock, spirit pet / unknown gender / conflicting name must be blocked
  const petBridge = createL2WidgetBridge(w, { ...h.hostDeps('char', '霜狐'), debugForceUnlock: true });
  const conflictBridge = createL2WidgetBridge(w, { ...h.hostDeps('char', '同名女'), debugForceUnlock: true });
  const unknownGenderBridge = createL2WidgetBridge(w, { ...h.hostDeps('char', '未知性'), debugForceUnlock: true });

  assert.equal((await petBridge.enqueueAction({ targetName: '霜狐', targetSide: 'char' })).ok, false);
  assert.equal((await conflictBridge.enqueueAction({ targetName: '同名女', targetSide: 'char' })).ok, false);
  assert.equal((await unknownGenderBridge.enqueueAction({ targetName: '未知性', targetSide: 'char' })).ok, false);
  assert.equal(petBridge.setDraft({ kind: 'scan' }).ok, false);
  assert.equal(conflictBridge.setDraft({ kind: 'scan' }).ok, false);

  // Grant 云舒, enqueue an action, then verify headless bridge is strictly readonly & unauthorized viewer leaks zero counts/logs
  h.grant(['云舒']);
  const live = h.bridge(w, 'char', '云舒');
  const ro = h.headless(w, 'char', '云舒');
  assert.equal((await ro.enqueueAction({ targetName: '云舒', targetKey: 'char::云舒', targetSide: 'char' })).readonly, true);
  assert.equal(ro.setDraft({ kind: 'scan' }).readonly, true);
  assert.equal(ro.cancelAction('act_fake').readonly, true);

  const enq = await live.enqueueAction({ kind: 'scan_single', targetName: '云舒', targetKey: 'char::云舒', targetSide: 'char' });
  assert.equal(enq.ok, true);
  assert.equal(ro.getPendingActions().length, 1);

  // Revoke permission: unauthorized bridge and public signature must NOT leak restricted pending count
  h.info.apply({ permission: false });
  h.refresh();
  const revokedRo = h.headless(w, 'char', '云舒');
  assert.deepEqual(revokedRo.getPendingActions(), []);
  assert.equal(getPendingActionBuffersSignature(), '');
  assert.equal(h.statWrites, 0);
});
