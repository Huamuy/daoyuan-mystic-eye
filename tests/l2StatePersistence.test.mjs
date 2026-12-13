import assert from 'node:assert/strict';
import test, { afterEach, beforeEach } from 'node:test';
import {
  SUPPORTED_V2_VERSION,
  applyChipModifiers,
  assertValidWidgetState,
  commitVersionedWidgetState,
  executeCrashSafeSettlement,
  inspectStatDisplayValue,
  validateHostStatBoundary,
} from '../modules/l2StatePersistence.js';
import {
  ACTION_STATUSES,
  createLedgerState,
  hydratePersistedLedger,
  serializePersistedLedger,
} from '../modules/l2ActionLedger.js';
import { createFortuneSession } from '../modules/fortuneSession.js';
import { FORTUNE_ROUTES as rows } from '../modules/fortuneRoutes.js';
import {
  clearL2Widgets,
  clearWidgetPendingBuffer,
  createL2WidgetBridge,
  invalidateFortuneActions,
  registerL2Widget,
} from '../modules/l2WidgetRegistry.js';

const inventory = (...ids) =>
  Object.fromEntries(ids.map((i) => [rows[i].name, { id: rows[i].id, 效果: rows[i].cardText, 使用状态: '常驻' }]));

function makeMemoryStore(initial = {}, { failSave = false, tamperReadback = null } = {}) {
  const store = JSON.parse(JSON.stringify(initial));
  let saveCalls = 0;
  return {
    store,
    get saveCalls() { return saveCalls; },
    getWidgetState: (wid) => (store[wid] ? JSON.parse(JSON.stringify(store[wid])) : {}),
    setWidgetState: (wid, patchOrFn) => {
      saveCalls += 1;
      if (failSave) throw new Error('Simulated save failure');
      const cur = store[wid] ? JSON.parse(JSON.stringify(store[wid])) : {};
      const next = typeof patchOrFn === 'function' ? patchOrFn(cur) : { ...cur, ...patchOrFn };
      const cloned = JSON.parse(JSON.stringify(next));
      store[wid] = tamperReadback ? tamperReadback(cloned) : cloned;
      return JSON.parse(JSON.stringify(store[wid]));
    },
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

test('C2-01: legacy saves have zero migration on read, backup before first write, preserve unknown keys/hidden slices, and enforce readonly on future versions', async () => {
  const legacyInitial = {
    'daoqu-yudie': {
      reports: { 'char::云舒': { score: 88 }, 'char::隐藏角色': { score: 77 } },
      customLegacyFlag: 'keep-me',
      floorSnapshots: { 'chat-a::1': { reports: {} } },
      v2: undefined,
    },
    'future-widget': {
      v2: { version: SUPPORTED_V2_VERSION + 1, rev: 5, payload: 'future-data' },
      legacyKey: 'intact',
    },
  };
  delete legacyInitial['daoqu-yudie'].v2;
  const mem = makeMemoryStore(legacyInitial);

  // 1) Read-only access must NOT migrate or touch storage
  const snapBefore = mem.getWidgetState('daoqu-yudie');
  assert.equal(snapBefore.v2, undefined);
  assert.equal(mem.saveCalls, 0);

  // 2) First legitimate write backs up pre-migration state and preserves unknown keys & hidden records
  const firstWrite = await commitVersionedWidgetState(mem, {
    chatId: 'chat-a',
    widgetId: 'daoqu-yudie',
    branch: '0',
    expectedRev: 0,
    opId: 'op-1',
    update: (v2) => ({ ...v2, customNote: 'ok' }),
  });
  assert.equal(firstWrite.ok, true);
  assert.equal(firstWrite.backedUp, true);

  const afterFirst = mem.getWidgetState('daoqu-yudie');
  assert.equal(afterFirst.customLegacyFlag, 'keep-me');
  assert.deepEqual(afterFirst.reports['char::隐藏角色'], { score: 77 });
  assert.deepEqual(afterFirst.floorSnapshots, { 'chat-a::1': { reports: {} } });
  assert.equal(afterFirst.v2.version, 2);
  assert.equal(afterFirst.v2.rev, 1);
  assert.equal(afterFirst.v2.preMigrationBackup.chatId, 'chat-a');
  assert.equal(afterFirst.v2.preMigrationBackup.widgetId, 'daoqu-yudie');
  assert.equal(afterFirst.v2.preMigrationBackup.raw.customLegacyFlag, 'keep-me');

  // Reopen / second write keeps original preMigrationBackup intact
  const secondWrite = await commitVersionedWidgetState(mem, {
    chatId: 'chat-a',
    widgetId: 'daoqu-yudie',
    branch: '0',
    expectedRev: 1,
    opId: 'op-2',
    update: (v2) => ({ ...v2, customNote: 'ok-2' }),
  });
  assert.equal(secondWrite.ok, true);
  assert.equal(secondWrite.backedUp, false);
  const afterSecond = mem.getWidgetState('daoqu-yudie');
  assert.equal(afterSecond.v2.rev, 2);
  assert.equal(afterSecond.v2.preMigrationBackup.raw.customLegacyFlag, 'keep-me');

  // 3) Future version (> 2) is strictly readonly
  const futureBefore = JSON.stringify(mem.getWidgetState('future-widget'));
  const futureRes = await commitVersionedWidgetState(mem, {
    chatId: 'chat-a',
    widgetId: 'future-widget',
    expectedRev: 5,
    opId: 'op-future',
    update: (v2) => ({ ...v2, hacked: true }),
  });
  assert.equal(futureRes.ok, false);
  assert.equal(futureRes.readonly, true);
  assert.equal(JSON.stringify(mem.getWidgetState('future-widget')), futureBefore);
});

test('C2-02: circular refs, non-finite numbers, invalid fields, duplicate IDs, oversized strings, and corrupted states are rejected without clearing existing data', async () => {
  const initial = { 'xiuzhen-chat-group': { messages: ['保留历史'], v2: { version: 2, rev: 1, lastOpId: 'init' } } };
  const mem = makeMemoryStore(initial);
  const beforeHash = JSON.stringify(mem.getWidgetState('xiuzhen-chat-group'));

  // Circular object
  const circular = { a: 1 };
  circular.self = circular;
  assert.equal(assertValidWidgetState(circular).ok, false);

  // Non-finite numbers
  assert.equal(assertValidWidgetState({ score: Number.NaN }).ok, false);
  assert.equal(assertValidWidgetState({ score: Number.POSITIVE_INFINITY }).ok, false);

  // Invalid value types (function / symbol)
  assert.equal(assertValidWidgetState({ fn: () => {} }).ok, false);

  // Duplicate IDs inside actionLedger.active or receipts
  assert.equal(
    assertValidWidgetState({
      v2: {
        version: 2,
        rev: 2,
        actionLedger: {
          active: [{ actionId: 'a1' }, { actionId: 'a1' }],
          receipts: [],
        },
      },
    }).ok,
    false
  );

  // Oversized string value
  assert.equal(assertValidWidgetState({ huge: 'x'.repeat(250000) }).ok, false);

  // Commit with circular / NaN must fail cleanly and NOT clear/truncate stored state
  const badCommit1 = await commitVersionedWidgetState(mem, {
    chatId: 'chat-a',
    widgetId: 'xiuzhen-chat-group',
    expectedRev: 1,
    opId: 'op-bad-1',
    update: () => ({ bad: circular }),
  });
  assert.equal(badCommit1.ok, false);
  assert.equal(JSON.stringify(mem.getWidgetState('xiuzhen-chat-group')), beforeHash);

  const badCommit2 = await commitVersionedWidgetState(mem, {
    chatId: 'chat-a',
    widgetId: 'xiuzhen-chat-group',
    expectedRev: 1,
    opId: 'op-bad-2',
    update: () => ({ count: Number.NaN }),
  });
  assert.equal(badCommit2.ok, false);
  assert.equal(JSON.stringify(mem.getWidgetState('xiuzhen-chat-group')), beforeHash);

  // Bridge setWidgetState also rejects circular payloads without writing {}
  const w = registerL2Widget({
    id: 'xiuzhen-chat-group',
    version: '1.0.6',
    title: '诸天聊天群',
    icon: '💬',
    side: 'user',
    matchMode: 'any',
    matchFortunes: [rows[211].name],
    mount() {},
  });
  const session = createFortuneSession(invalidateFortuneActions);
  const stat = {
    世界: { 当前地点: '测试' },
    主角: { 姓名: '主角', 性别: '女', 年龄: 25, 气运: inventory(211) },
  };
  session.attach(stat, { isDaoyuan: true, chatId: 'chat-a', floor: 1, nextFloor: 2, swipe: 0 });
  const bridge = createL2WidgetBridge(w, {
    chatId: 'chat-a',
    side: 'user',
    getStatData: () => stat,
    getWidgetState: mem.getWidgetState,
    setWidgetState: mem.setWidgetState,
    notify: () => {},
  });
  bridge.setWidgetState(() => ({ broken: circular }));
  assert.equal(JSON.stringify(mem.getWidgetState('xiuzhen-chat-group')), beforeHash);
});

test('C2-03: optimistic revision competition prevents overwrites and readback mismatch (same rev, wrong opId/content) triggers needs_review', async () => {
  const mem = makeMemoryStore({
    'xiuzhen-chat-group': { v2: { version: 2, rev: 1, lastOpId: 'op-0', counter: 10 } },
  });

  // Two interleaved operations both read expectedRev = 1
  const [res1, res2] = await Promise.all([
    commitVersionedWidgetState(mem, {
      chatId: 'chat-a',
      widgetId: 'xiuzhen-chat-group',
      expectedRev: 1,
      opId: 'op-A',
      update: (v2) => ({ ...v2, counter: v2.counter + 5 }),
    }),
    commitVersionedWidgetState(mem, {
      chatId: 'chat-a',
      widgetId: 'xiuzhen-chat-group',
      expectedRev: 1,
      opId: 'op-B',
      update: (v2) => ({ ...v2, counter: v2.counter + 7 }),
    }),
  ]);
  // Exactly one succeeds, the other gets conflict without overwriting
  assert.equal(Number(res1.ok) + Number(res2.ok), 1);
  const loser = res1.ok ? res2 : res1;
  assert.equal(loser.conflict, true);
  assert.equal(mem.getWidgetState('xiuzhen-chat-group').v2.rev, 2);

  // Tampered readback: rev matches 3, but opId/content differs -> MUST NOT confirm success!
  const tamperedMem = makeMemoryStore(
    { 'xiuzhen-chat-group': { v2: { version: 2, rev: 2, lastOpId: 'op-A', counter: 15 } } },
    {
      tamperReadback: (written) => ({
        ...written,
        v2: { ...written.v2, lastOpId: 'someone-else', counter: 999 },
      }),
    }
  );
  const badReadback = await commitVersionedWidgetState(tamperedMem, {
    chatId: 'chat-a',
    widgetId: 'xiuzhen-chat-group',
    expectedRev: 2,
    opId: 'op-C',
    update: (v2) => ({ ...v2, counter: 20 }),
  });
  assert.equal(badReadback.ok, false);
  assert.equal(badReadback.readbackMismatch, true);
  assert.equal(badReadback.needsReview, true);
});

test('C2-04: resource contention serializes shared balance so at most one widget succeeds, no negative balance, and missing rule/source stays quote-only', async () => {
  let lingshi = 100;
  const mem = makeMemoryStore({});
  const makeStat = () => ({
    世界: { 当前地点: '坊市', 当前时间: '甲子年' },
    主角: { 姓名: '主角', 性别: '男', 年龄: 25, 灵石: lingshi, 气运: inventory(211) },
  });

  let mvuCalls = 0;
  const spendLingshi = async (cost) => {
    await new Promise((r) => setTimeout(r, 15));
    if (lingshi < cost) return { ok: false, reason: '灵石不足' };
    lingshi -= cost;
    mvuCalls += 1;
    return { ok: true, statData: makeStat() };
  };

  // Two widgets race for the last 100 lingshi simultaneously
  const [wA, wB] = await Promise.all([
    executeCrashSafeSettlement({
      chatId: 'chat-a',
      widgetId: 'widget-A',
      actionId: 'act-A',
      requestId: 'req-A',
      resourceScope: 'hero:lingshi',
      ruleDefined: true,
      sourceIds: ['dy555_normal_211'],
      getStatData: makeStat,
      hostStore: mem,
      checkBalance: (stat) => Number(stat.主角.灵石) >= 100,
      applyResourceWrite: () => spendLingshi(100),
      verifyResourceReadback: (stat) => Number(stat.主角.灵石) === 0,
    }),
    executeCrashSafeSettlement({
      chatId: 'chat-a',
      widgetId: 'widget-B',
      actionId: 'act-B',
      requestId: 'req-B',
      resourceScope: 'hero:lingshi',
      ruleDefined: true,
      sourceIds: ['dy555_normal_211'],
      getStatData: makeStat,
      hostStore: mem,
      checkBalance: (stat) => Number(stat.主角.灵石) >= 100,
      applyResourceWrite: () => spendLingshi(100),
      verifyResourceReadback: (stat) => Number(stat.主角.灵石) === 0,
    }),
  ]);

  assert.equal(Number(wA.ok) + Number(wB.ok), 1);
  assert.equal(lingshi, 0);
  assert.equal(mvuCalls, 1);

  // Missing deterministic rule -> stops at quote-only with zero writes
  const noRule = await executeCrashSafeSettlement({
    chatId: 'chat-a',
    widgetId: 'widget-A',
    actionId: 'act-no-rule',
    requestId: 'req-no-rule',
    resourceScope: 'hero:lingshi',
    ruleDefined: false,
    sourceIds: ['dy555_normal_211'],
    getStatData: makeStat,
    hostStore: mem,
    checkBalance: () => true,
    applyResourceWrite: () => spendLingshi(10),
    verifyResourceReadback: () => true,
  });
  assert.equal(noRule.ok, false);
  assert.equal(noRule.quoteOnly, true);
  assert.equal(mvuCalls, 1);

  // Missing sourceIds -> rejected
  const noSource = await executeCrashSafeSettlement({
    chatId: 'chat-a',
    widgetId: 'widget-A',
    actionId: 'act-no-src',
    requestId: 'req-no-src',
    resourceScope: 'hero:lingshi',
    ruleDefined: true,
    sourceIds: [],
    getStatData: makeStat,
    hostStore: mem,
    checkBalance: () => true,
    applyResourceWrite: () => spendLingshi(10),
    verifyResourceReadback: () => true,
  });
  assert.equal(noSource.ok, false);
  assert.equal(mvuCalls, 1);

  // Chip modifier ordering: limit -> modify -> add, each ID applied at most once
  const modRes = applyChipModifiers(100, [
    { id: 'c-add', role: 'add', apply: (v) => v + 20 },
    { id: 'c-add', role: 'add', apply: (v) => v + 20 }, // duplicate ID ignored
    { id: 'c-mod', role: 'modify', apply: (v) => v * 2 },
    { id: 'c-lim', role: 'limit', allow: () => true, apply: (v) => v - 10 },
  ]);
  // (100 - 10) * 2 + 20 = 200
  assert.equal(modRes.ok, true);
  assert.equal(modRes.value, 200);
  assert.deepEqual(modRes.appliedIds, ['c-lim', 'c-mod', 'c-add']);
});

test('C2-05: crash/interrupt recovery at intent, after resource write, before receipt, and on save failure enters needs_review without duplicate grants', async () => {
  // Breakpoint 1: crash right after persisting intent (before resource write)
  let writes1 = 0;
  const mem1 = makeMemoryStore({});
  const res1 = await executeCrashSafeSettlement({
    chatId: 'chat-a',
    widgetId: 'xiuzhen-chat-group',
    actionId: 'act-crash-1',
    requestId: 'req-1',
    resourceScope: 'hero:lingshi',
    ruleDefined: true,
    sourceIds: ['dy555_normal_211'],
    getStatData: () => ({ 主角: { 灵石: 100 } }),
    hostStore: mem1,
    checkBalance: () => true,
    applyResourceWrite: async () => { throw new Error('process interrupted before write'); },
    verifyResourceReadback: () => true,
  });
  assert.equal(res1.ok, false);
  assert.equal(res1.needsReview, true);
  assert.equal(writes1, 0);

  // Hydrate after simulated restart -> item is in needs_review, never auto-re-executed
  const persisted1 = mem1.getWidgetState('xiuzhen-chat-group').v2.actionLedger;
  const restored1 = hydratePersistedLedger(createLedgerState(), persisted1, { chatId: 'chat-a', widgetId: 'xiuzhen-chat-group' });
  assert.equal(restored1.actionsById['act-crash-1'].status, ACTION_STATUSES.NEEDS_REVIEW);

  // Breakpoint 2: resource write succeeds, then receipt save fails -> enters needs_review, NEVER repeats resource write
  let writes2 = 0;
  let saveStep = 0;
  const flakyStore = {
    data: {},
    getWidgetState: (wid) => (flakyStore.data[wid] ? JSON.parse(JSON.stringify(flakyStore.data[wid])) : {}),
    setWidgetState: (wid, patchOrFn) => {
      saveStep += 1;
      if (saveStep === 2) throw new Error('disk full on receipt save');
      const cur = flakyStore.data[wid] ? JSON.parse(JSON.stringify(flakyStore.data[wid])) : {};
      const next = typeof patchOrFn === 'function' ? patchOrFn(cur) : { ...cur, ...patchOrFn };
      flakyStore.data[wid] = JSON.parse(JSON.stringify(next));
      return JSON.parse(JSON.stringify(flakyStore.data[wid]));
    },
  };
  const res2 = await executeCrashSafeSettlement({
    chatId: 'chat-a',
    widgetId: 'xiuzhen-chat-group',
    actionId: 'act-crash-2',
    requestId: 'req-2',
    resourceScope: 'hero:lingshi',
    ruleDefined: true,
    sourceIds: ['dy555_normal_211'],
    getStatData: () => ({ 主角: { 灵石: 100 } }),
    hostStore: flakyStore,
    checkBalance: () => true,
    applyResourceWrite: async () => {
      writes2 += 1;
      return { ok: true, statData: { 主角: { 灵石: 50 } } };
    },
    verifyResourceReadback: () => true,
  });
  assert.equal(res2.ok, false);
  assert.equal(res2.needsReview, true);
  assert.equal(writes2, 1);

  // Re-running the exact same actionId while intent is already persisted must NOT run applyResourceWrite a second time!
  const retrySame = await executeCrashSafeSettlement({
    chatId: 'chat-a',
    widgetId: 'xiuzhen-chat-group',
    actionId: 'act-crash-2',
    requestId: 'req-2b',
    resourceScope: 'hero:lingshi',
    ruleDefined: true,
    sourceIds: ['dy555_normal_211'],
    getStatData: () => ({ 主角: { 灵石: 50 } }),
    hostStore: flakyStore,
    checkBalance: () => true,
    applyResourceWrite: async () => {
      writes2 += 1;
      return { ok: true, statData: { 主角: { 灵石: 0 } } };
    },
    verifyResourceReadback: () => true,
  });
  assert.equal(retrySame.ok, false);
  assert.equal(retrySame.needsReview, true);
  assert.equal(writes2, 1);
});

test('C2-06: host stat boundary protects VWD tuples, world clock, battle results, vital 100 cap, and forbids private keys in card fortunes', () => {
  const before = {
    $meta: { schema: 'v5.6' },
    世界: { 当前时间: ['甲子年三月初一', '日期'], 当前地点: ['青云宗', '地点'] },
    战斗: { 结果: '胜' },
    主角: {
      生命: [80, '当前生命'],
      灵力: [90, '当前灵力'],
      境界: ['金丹初期', '境界'],
      气运: {
        诸天聊天群: { 类型: '普通', 效果: '自定义存档原文' },
      },
    },
  };

  // Missing stat displays 未同步
  assert.equal(inspectStatDisplayValue(before, '主角.神识'), '未同步');
  assert.equal(inspectStatDisplayValue(before, '主角.生命'), 80);

  // Violating world clock -> blocked
  const clockTamper = JSON.parse(JSON.stringify(before));
  clockTamper.世界.当前时间 = ['甲子年三月初二', '日期'];
  assert.equal(validateHostStatBoundary(before, clockTamper).ok, false);

  // Stripping VWD tuple wrapper -> blocked
  const vwdBroken = JSON.parse(JSON.stringify(before));
  vwdBroken.主角.生命 = 85;
  assert.equal(validateHostStatBoundary(before, vwdBroken).ok, false);

  // Exceeding 100 vital cap without explicit exception -> blocked
  const vitalOverflow = JSON.parse(JSON.stringify(before));
  vitalOverflow.主角.生命 = [150, '当前生命'];
  assert.equal(validateHostStatBoundary(before, vitalOverflow).ok, false);

  // Injecting forbidden private keys (widgetId / panelId / requestId / catalogId) into 主角.气运 -> blocked
  const pollutedFortune = JSON.parse(JSON.stringify(before));
  pollutedFortune.主角.气运.诸天聊天群.widgetId = 'xiuzhen-chat-group';
  assert.equal(validateHostStatBoundary(before, pollutedFortune).ok, false);

  // Valid bounded change preserving VWD & metadata -> passes
  const validNext = JSON.parse(JSON.stringify(before));
  validNext.主角.生命 = [95, '当前生命'];
  assert.equal(validateHostStatBoundary(before, validNext).ok, true);
});
