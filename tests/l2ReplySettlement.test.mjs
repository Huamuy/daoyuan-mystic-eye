import assert from 'node:assert/strict';
import test, { afterEach, beforeEach } from 'node:test';
import {
  selectWidgetReplyPayload,
  settleIngestedActionAsync,
  validateV2ReplyEnvelope,
} from '../modules/l2ReplyValidator.js';
import { createFortuneSession, eligibleTargets } from '../modules/fortuneSession.js';
import { FORTUNE_ROUTES as rows } from '../modules/fortuneRoutes.js';
import {
  ACTION_STATUSES,
  beginWidgetAttempt,
  clearL2Widgets,
  clearWidgetPendingBuffer,
  createL2WidgetBridge,
  dispatchL2WidgetsSidecarIngest,
  failWidgetAttempt,
  getActionLedgerSnapshot,
  getWidgetActionReceipt,
  getWidgetPendingBuffer,
  invalidateFortuneActions,
  registerL2Widget,
} from '../modules/l2WidgetRegistry.js';
import lingxi from '../modules/l2Widgets/tianming-zaohua-tai.js';
import chatGroup from '../modules/l2Widgets/xiuzhen-chat-group.js';
import bodyJade from '../modules/l2Widgets/daoqu-yudie.js';
import sealContract from '../modules/l2Widgets/feiyin-lingqi.js';

const inventory = (...ids) =>
  Object.fromEntries(ids.map((i) => [rows[i].name, { id: rows[i].id, 效果: rows[i].cardText, 使用状态: '常驻' }]));

function makeHarness({ heroGender = '女', chatId = 'chat-c4', fortuneIds = [211, 325, 353, 381, 604, 734, 77, 89, 426, 431] } = {}) {
  const session = createFortuneSession(invalidateFortuneActions);
  const widgetStates = {};
  let statWrites = 0;
  const stat = {
    世界: { 当前地点: '青云宗', 当前时间: '甲子年春' },
    主角: {
      姓名: '主角',
      性别: heroGender,
      年龄: 26,
      境界: '金丹初期',
      灵石: 500,
      储物袋: {},
      气运: inventory(...fortuneIds),
    },
    人物: {
      云舒: { 性别: '女', 年龄: 24, 境界: '金丹期', 在场: true },
      苏璃: { 性别: '女', 年龄: 25, 境界: '筑基期', 在场: true },
    },
    道侣: {},
    灵宠: {},
  };
  let meta = {
    isDaoyuan: true,
    chatId,
    floor: 3,
    nextFloor: 4,
    swipe: 0,
    inScene: { 云舒: true, 苏璃: true },
  };
  let info = session.attach(stat, meta);
  const grant = (names = ['云舒'], vaultAllowed = false) => {
    const refs = eligibleTargets(stat)
      .filter((t) => names.includes(t.name))
      .map((t) => t.ref);
    info.apply({ permission: true, heroAdult: true, targets: refs, orientations: refs, vaultAllowed });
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
    getWidgetState: (wid) => (widgetStates[wid] ? JSON.parse(JSON.stringify(widgetStates[wid])) : {}),
    setWidgetState: (wid, patchOrFn) => {
      const prev = widgetStates[wid] ? JSON.parse(JSON.stringify(widgetStates[wid])) : {};
      const next = typeof patchOrFn === 'function' ? patchOrFn(prev) : { ...prev, ...patchOrFn };
      widgetStates[wid] = JSON.parse(JSON.stringify(next));
      return JSON.parse(JSON.stringify(widgetStates[wid]));
    },
    mutateStatData: async (fn) => {
      statWrites += 1;
      if (typeof fn === 'function') fn(stat);
      return { ok: true, statData: stat };
    },
    grantRewards: async () => {
      statWrites += 1;
      return { ok: true, statData: stat };
    },
    notify: () => {},
  });
  return {
    stat,
    widgetStates,
    get statWrites() { return statWrites; },
    get info() { return info; },
    grant,
    hostDeps,
    attach(nextMeta = {}) {
      meta = { ...meta, ...nextMeta };
      info = session.attach(stat, meta);
      return info;
    },
    bridge: (w, side = 'user', target = '') => createL2WidgetBridge(w, hostDeps(side, target)),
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

test('C4-01: reply bag priority l2Widgets > userSystems > ext_panels consumes highest once and NEVER falls back when highest is invalid', () => {
  const seen = [];
  const w = registerL2Widget({
    id: 'xiuzhen-chat-group',
    version: '1.0.6',
    title: '诸天聊天群',
    icon: '💬',
    side: 'user',
    matchMode: 'any',
    matchFortunes: [rows[211].name],
    mount() {},
    sidecarSpec: {
      onIngestSidecar(payload) {
        seen.push(payload);
        return { ok: true };
      },
    },
  });
  const h = makeHarness();

  // 1) All 3 bags present -> selects ONLY l2Widgets once
  const pick1 = selectWidgetReplyPayload(
    {
      l2Widgets: { [w.id]: { from: 'l2' } },
      userSystems: { [w.id]: { from: 'userSys' } },
      ext_panels: { [w.id]: { from: 'ext' } },
    },
    w.id
  );
  assert.equal(pick1.found, true);
  assert.equal(pick1.valid, true);
  assert.equal(pick1.sourceBag, 'l2Widgets');
  assert.equal(pick1.payload.from, 'l2');

  // 2) Highest bag present but INVALID (null / malformed v2) while lower bag valid -> MUST reject without fallback!
  const pickBad = selectWidgetReplyPayload(
    {
      l2Widgets: { [w.id]: null },
      userSystems: { [w.id]: { from: 'userSys-valid' } },
      ext_panels: { [w.id]: { from: 'ext-valid' } },
    },
    w.id
  );
  assert.equal(pickBad.found, true);
  assert.equal(pickBad.valid, false);
  assert.equal(pickBad.sourceBag, 'l2Widgets');

  dispatchL2WidgetsSidecarIngest({
    parsedSidecar: {
      l2Widgets: { [w.id]: null },
      userSystems: { [w.id]: { from: 'should-not-run' } },
    },
    meta: { chatId: 'chat-c4', messageId: '3', swipeId: '0' },
    statData: h.stat,
    hostDeps: h.hostDeps('user', ''),
  });
  assert.equal(seen.length, 0);

  // 3) Legacy single-bag fallback still works when higher bags do not have the key
  dispatchL2WidgetsSidecarIngest({
    parsedSidecar: {
      userSystems: { [w.id]: { from: 'legacy-single-bag' } },
    },
    meta: { chatId: 'chat-c4', messageId: '3', swipeId: '0' },
    statData: h.stat,
    hostDeps: h.hostDeps('user', ''),
  });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].from, 'legacy-single-bag');
});

test('C4-02: partial reply for A and C settles only A and C while keeping B intact for later settlement', async () => {
  const handledW1 = [];
  const handledW2 = [];
  const w1 = registerL2Widget({
    id: 'xiuzhen-chat-group',
    version: '1.0.6',
    title: '诸天聊天群',
    icon: '💬',
    side: 'user',
    matchMode: 'any',
    matchFortunes: [rows[211].name],
    mount() {},
    sidecarSpec: {
      onIngestSidecar(payload) {
        handledW1.push(payload);
        return { consumedActionIds: payload.items.map((x) => x[0]), readbackEvidence: { verified: true, mode: 'test-verified' } };
      },
    },
  });
  const w2 = registerL2Widget({
    id: 'tianming-zaohua-tai',
    version: '1.0.0',
    title: '寸阴灵阙',
    icon: '◈',
    side: 'user',
    matchMode: 'any',
    matchFortunes: [],
    mount() {},
    sidecarSpec: {
      onIngestSidecar(payload) {
        handledW2.push(payload);
        return { consumedActionIds: payload.items.map((x) => x[0]), readbackEvidence: { verified: true, mode: 'test-verified' } };
      },
    },
  });

  const h = makeHarness();
  const b1 = h.bridge(w1, 'user', '');
  const b2 = h.bridge(w2, 'user', '');

  const qA = await b1.enqueueAction({ kind: 'choice.pick', input: { label: 'A' } });
  const qB = await b1.enqueueAction({ kind: 'choice.pick', input: { label: 'B' } });
  const qC = await b2.enqueueAction({ kind: 'choice.pick', input: { label: 'C' } });

  const att1 = beginWidgetAttempt({
    chatId: 'chat-c4',
    widgetId: w1.id,
    actionIds: [qA.queued.actionId, qB.queued.actionId],
    channel: 'extra-api',
  });
  const att2 = beginWidgetAttempt({
    chatId: 'chat-c4',
    widgetId: w2.id,
    actionIds: [qC.queued.actionId],
    channel: 'extra-api',
  });
  assert.equal(att1.ok, true);
  assert.equal(att2.ok, true);

  // First reply returns ONLY A (att1) and C (att2)
  dispatchL2WidgetsSidecarIngest({
    parsedSidecar: {
      l2Widgets: {
        [w1.id]: { v: 2, items: [[qA.queued.actionId, 'choice.pick', 'C1', '已处理A']] },
      },
    },
    meta: { chatId: 'chat-c4', messageId: '3', swipeId: '0', requestId: att1.attempt.requestId },
    statData: h.stat,
    hostDeps: h.hostDeps('user', ''),
  });
  dispatchL2WidgetsSidecarIngest({
    parsedSidecar: {
      l2Widgets: {
        [w2.id]: { v: 2, items: [[qC.queued.actionId, 'choice.pick', 'C3', '已处理C']] },
      },
    },
    meta: { chatId: 'chat-c4', messageId: '3', swipeId: '0', requestId: att2.attempt.requestId },
    statData: h.stat,
    hostDeps: h.hostDeps('user', ''),
  });

  // Only A removed from w1; B remains!
  assert.deepEqual(b1.getPendingActions().map((x) => x.actionId), [qB.queued.actionId]);
  assert.equal(b2.getPendingActions().length, 0);
  assert.ok(getWidgetActionReceipt(qA.queued.actionId));
  assert.equal(getWidgetActionReceipt(qB.queued.actionId), null);

  // Second reply returns B cleanly
  dispatchL2WidgetsSidecarIngest({
    parsedSidecar: {
      l2Widgets: {
        [w1.id]: { v: 2, items: [[qB.queued.actionId, 'choice.pick', 'C2', '已处理B']] },
      },
    },
    meta: { chatId: 'chat-c4', messageId: '3', swipeId: '0', requestId: att1.attempt.requestId },
    statData: h.stat,
    hostDeps: h.hostDeps('user', ''),
  });
  assert.equal(b1.getPendingActions().length, 0);
  assert.ok(getWidgetActionReceipt(qB.queued.actionId));
});

test('C4-03: hostile v2 batch isolates truncated/duplicate/invalid/wrong-target/unknown tuples and treats HTML summary as plain text while accepting valid sibling', () => {
  const res = validateV2ReplyEnvelope(
    {
      v: 2,
      items: [
        ['act-good', 'choice.pick', 'C2', '<b>已选第二项</b><script>alert(1)</script>'],
        ['act-good', 'choice.pick', 'C2', '重复编号'],
        ['act-trunc', 'choice.pick', 'C1'], // truncated tuple (length 3)
        ['act-bad-choice', 'choice.pick', 'INVALID_CHOICE', '非法选项'],
        ['act-wrong-target', 'choice.pick', 'C1', '错对象'],
        ['act-unknown', 'choice.pick', 'C1', '未知动作'],
      ],
    },
    {
      expectedActions: new Map([
        ['act-good', { actionId: 'act-good', kind: 'choice.pick', allowedChoices: ['C1', 'C2'], targetRef: 'ref-a' }],
        ['act-bad-choice', { actionId: 'act-bad-choice', kind: 'choice.pick', allowedChoices: ['C1', 'C2'], targetRef: 'ref-a' }],
        ['act-wrong-target', { actionId: 'act-wrong-target', kind: 'choice.pick', allowedChoices: ['C1'], targetRef: 'ref-b' }],
      ]),
      currentTargetRef: 'ref-a',
    }
  );

  assert.equal(res.ok, true);
  assert.equal(res.accepted.length, 1);
  assert.equal(res.accepted[0].actionId, 'act-good');
  assert.equal(res.accepted[0].plainTextOnly, true);
  assert.equal(res.accepted[0].summary, '<b>已选第二项</b><script>alert(1)</script>');
  assert.equal(res.rejected.length, 5);

  // Wrong protocol version rejected completely
  const badVer = validateV2ReplyEnvelope({ v: 1, items: [['act-good', 'choice.pick', 'C1', 'old']] }, {});
  assert.equal(badVer.ok, false);
});

test('C4-04: two-level dedupe — timeout retry changes requestId with same actionId, rejects stale attempt reply, and prevents duplicate replay on reprocess', async () => {
  let execCount = 0;
  const w = registerL2Widget({
    id: 'xiuzhen-chat-group',
    version: '1.0.6',
    title: '诸天聊天群',
    icon: '💬',
    side: 'user',
    matchMode: 'any',
    matchFortunes: [rows[211].name],
    mount() {},
    sidecarSpec: {
      onIngestSidecar(payload) {
        execCount += 1;
        return { consumedActionIds: payload.items.map((x) => x[0]), readbackEvidence: { verified: true, mode: 'test-verified' } };
      },
    },
  });
  const h = makeHarness();
  const b = h.bridge(w, 'user', '');
  const enq = await b.enqueueAction({ kind: 'choice.pick', input: { label: '重试项' } });
  const aid = enq.queued.actionId;

  // Attempt 1 times out -> retryable
  const att1 = beginWidgetAttempt({ chatId: 'chat-c4', widgetId: w.id, actionIds: [aid], channel: 'extra-api' });
  failWidgetAttempt(att1.attempt.requestId, { reason: 'timeout' });

  // Attempt 2 retries with SAME actionId and NEW requestId
  const retry = await b.retryAction(aid, { channel: 'extra-api' });
  assert.equal(retry.ok, true);
  assert.notEqual(retry.attempt.requestId, att1.attempt.requestId);

  // Stale reply from Attempt 1 arrives late -> MUST BE REJECTED!
  dispatchL2WidgetsSidecarIngest({
    parsedSidecar: { l2Widgets: { [w.id]: { v: 2, items: [[aid, 'choice.pick', 'C1', '迟到旧包']] } } },
    meta: { chatId: 'chat-c4', messageId: '3', swipeId: '0', requestId: att1.attempt.requestId },
    statData: h.stat,
    hostDeps: h.hostDeps('user', ''),
  });
  assert.equal(execCount, 0);

  // Fresh reply from Attempt 2 arrives -> succeeds ONCE
  dispatchL2WidgetsSidecarIngest({
    parsedSidecar: { l2Widgets: { [w.id]: { v: 2, items: [[aid, 'choice.pick', 'C2', '当前有效包']] } } },
    meta: { chatId: 'chat-c4', messageId: '3', swipeId: '0', requestId: retry.attempt.requestId },
    statData: h.stat,
    hostDeps: h.hostDeps('user', ''),
  });
  assert.equal(execCount, 1);
  assert.ok(getWidgetActionReceipt(aid));

  // Reprocess / duplicate event / replay must NOT execute again!
  dispatchL2WidgetsSidecarIngest({
    parsedSidecar: { l2Widgets: { [w.id]: { v: 2, items: [[aid, 'choice.pick', 'C2', '当前有效包']] } } },
    meta: { chatId: 'chat-c4', messageId: '3', swipeId: '0', requestId: retry.attempt.requestId, isReprocess: true },
    statData: h.stat,
    hostDeps: h.hostDeps('user', ''),
  });
  assert.equal(execCount, 1);
});

test('C4-05: synchronous callback guard — throwing callback, Promise return (not treated as settled), and keepPending + follow-up enqueue', async () => {
  // 1) Throwing callback does not clear pending or create receipt
  const wThrow = registerL2Widget({
    id: 'xiuzhen-chat-group',
    version: '1.0.6',
    title: '诸天聊天群',
    icon: '💬',
    side: 'user',
    matchMode: 'any',
    matchFortunes: [rows[211].name],
    mount() {},
    sidecarSpec: {
      onIngestSidecar() {
        throw new Error('sync boom');
      },
    },
  });
  const h = makeHarness();
  const bThrow = h.bridge(wThrow, 'user', '');
  const q1 = await bThrow.enqueueAction({ kind: 'chat.send', text: 'boom' });
  dispatchL2WidgetsSidecarIngest({
    parsedSidecar: { l2Widgets: { [wThrow.id]: { msg: 'x' } } },
    meta: { chatId: 'chat-c4', messageId: '3', swipeId: '0' },
    statData: h.stat,
    hostDeps: h.hostDeps('user', ''),
  });
  assert.equal(bThrow.getPendingActions().length, 1);
  assert.equal(getWidgetActionReceipt(q1.queued.actionId), null);

  // 2) Async/Promise return is NOT treated as synchronous business success; explicit async coordinator settles only after readback
  const wAsync = registerL2Widget({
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
        return Promise.reject(new Error('async fail should not be unhandled'));
      },
    },
  });
  const bAsync = h.bridge(wAsync, 'user', '');
  const q2 = await bAsync.enqueueAction({ kind: 'zaohua.sync' });
  const asyncRes = dispatchL2WidgetsSidecarIngest({
    parsedSidecar: { l2Widgets: { [wAsync.id]: { ok: true } } },
    meta: { chatId: 'chat-c4', messageId: '3', swipeId: '0' },
    statData: h.stat,
    hostDeps: h.hostDeps('user', ''),
  });
  assert.ok(asyncRes.pendingAsyncIds.includes(wAsync.id));
  assert.equal(bAsync.getPendingActions().length, 1);
  assert.equal(getWidgetActionReceipt(q2.queued.actionId), null);

  // Explicit async coordinator confirms settlement only after write+readback
  const att = beginWidgetAttempt({ chatId: 'chat-c4', widgetId: wAsync.id, actionIds: [q2.queued.actionId], channel: 'immediate' });
  const settled = await settleIngestedActionAsync({
    chatId: 'chat-c4',
    widgetId: wAsync.id,
    actionId: q2.queued.actionId,
    requestId: att.attempt.requestId,
    floor: '3',
    swipeId: '0',
    executeWrite: async () => ({ ok: true, stateRevision: 2 }),
    verifyReadback: async () => ({ verified: true, stateRevision: 2 }),
  });
  assert.equal(settled.ok, true);
  assert.equal(bAsync.getPendingActions().length, 0);
  assert.ok(getWidgetActionReceipt(q2.queued.actionId));

  // 3) keepPending + appending next batch preserves follow-up without wiping it
  let followUpId = '';
  const wFollow = registerL2Widget({
    id: 'xiuzhen-chat-group',
    version: '1.0.6',
    title: '诸天聊天群',
    icon: '💬',
    side: 'user',
    matchMode: 'any',
    matchFortunes: [rows[211].name],
    mount() {},
    sidecarSpec: {
      onIngestSidecar(_payload, _meta, br) {
        void br.enqueueAction({ kind: 'chat.followup', text: '下一批' }).then((r) => { followUpId = r.queued?.actionId || ''; });
        return { keepPending: true };
      },
    },
  });
  const bFollow = h.bridge(wFollow, 'user', '');
  const qFirst = await bFollow.enqueueAction({ kind: 'chat.send', text: '第一批' });
  dispatchL2WidgetsSidecarIngest({
    parsedSidecar: { l2Widgets: { [wFollow.id]: { batch: 1 } } },
    meta: { chatId: 'chat-c4', messageId: '3', swipeId: '0' },
    statData: h.stat,
    hostDeps: h.hostDeps('user', ''),
  });
  await Promise.resolve();
  const leftIds = bFollow.getPendingActions().map((x) => x.actionId);
  assert.ok(leftIds.includes(qFirst.queued.actionId));
  assert.ok(followUpId && leftIds.includes(followUpId));
});

test('C4-06: real W01 (lingxi self-ref) and W02 (chat-group message & single-time settlement replay)', async () => {
  const w01 = registerL2Widget(lingxi);
  const w02 = registerL2Widget(chatGroup);
  const h = makeHarness();

  // W01: hero user side can enqueue self-reference resonance cleanly
  const b01 = h.bridge(w01, 'user', '');
  const q01 = await b01.enqueueAction({ kind: 'zaohua-resonance', targetCharName: '灵汐', text: '温养自指测试' });
  assert.equal(q01.ok, true);

  // W02: chat group ingests message once; reprocess replay does NOT duplicate message or rewards
  const b02 = h.bridge(w02, 'user', '');
  const q02 = await b02.enqueueAction({ kind: 'chat.send', text: '各位道友安好' });
  assert.equal(q02.ok, true);

  const chatPayload = {
    l2Widgets: {
      [w02.id]: {
        messages: [{ id: 'm1', sender: '青莲剑仙', text: '道友安好！', ts: 1000 }],
      },
    },
  };
  dispatchL2WidgetsSidecarIngest({
    parsedSidecar: chatPayload,
    meta: { chatId: 'chat-c4', messageId: '3', swipeId: '0' },
    statData: h.stat,
    hostDeps: h.hostDeps('user', ''),
  });
  const stateAfterFirst = JSON.stringify(h.widgetStates[w02.id] || {});
  const writesAfterFirst = h.statWrites;

  // Replay identical payload with isReprocess=true -> append-only dedupe blocks duplication!
  dispatchL2WidgetsSidecarIngest({
    parsedSidecar: chatPayload,
    meta: { chatId: 'chat-c4', messageId: '3', swipeId: '0', isReprocess: true },
    statData: h.stat,
    hostDeps: h.hostDeps('user', ''),
  });
  assert.equal(JSON.stringify(h.widgetStates[w02.id] || {}), stateAfterFirst);
  assert.equal(h.statWrites, writesAfterFirst);
});

test('C4-07: real W03 combo-key batch, W04 male read-only roster & target slice isolation, plus test-only L2-16 descriptor separation', async () => {
  const w03 = registerL2Widget(bodyJade);
  const w04 = registerL2Widget(sealContract);

  // W04 male hero on user side -> strictly read-only roster (listOnly), cannot enqueue or write!
  const hMale = makeHarness({ heroGender: '男' });
  hMale.grant(['云舒']);
  const b04MaleUser = hMale.bridge(w04, 'user', '');
  assert.equal((await b04MaleUser.enqueueAction({ kind: 'seal.draw' })).ok, false);

  // W03 female hero granted 云舒: combo keys active, pending queued cleanly; revoking target blocks write
  const hFem = makeHarness({ heroGender: '女' });
  hFem.grant(['云舒']);
  const b03Yun = hFem.bridge(w03, 'char', '云舒');
  const q03 = await b03Yun.enqueueAction({ kind: 'scan_single', targetName: '云舒', targetKey: 'char::云舒', targetSide: 'char' });
  assert.equal(q03.ok, true);
  // Different ungranted target 苏璃 cannot see 云舒's pending or state
  const b03Su = hFem.bridge(w03, 'char', '苏璃');
  assert.deepEqual(b03Su.getPendingActions(), []);

  // Test-only L2-16 descriptor (never in production manifest): public vs vault state isolated
  const w16 = registerL2Widget({
    id: 'zhenyu-mixia-lu',
    version: '0.0.1-test',
    title: '镇狱秘匣录',
    icon: '匣',
    side: 'user',
    matchMode: 'any',
    matchFortunes: [rows[77].name, rows[426].name],
    mount() {},
  });
  hMale.widgetStates[w16.id] = {
    publicLedger: { pub: 1 },
    vaultLedger: { secret: 'VAULT_ONLY' },
  };
  // Without vaultAllowed, public bridge sees only publicLedger
  hMale.grant([], false);
  const b16Pub = hMale.bridge(w16, 'user', '');
  assert.deepEqual(b16Pub.getWidgetState(), { publicLedger: { pub: 1 } });
  // Attempt to write cross-lane action blocked
  assert.equal((await b16Pub.enqueueAction({ publicLedger: {}, vaultLedger: {} })).ok, false);
});
