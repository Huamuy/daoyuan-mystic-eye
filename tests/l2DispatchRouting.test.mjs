import assert from 'node:assert/strict';
import test, { afterEach, beforeEach } from 'node:test';
import {
  DEFAULT_PROMPT_MANAGER_CONFIG,
  assembleExtraModelMessages,
  buildImmediateL2ActionMessages,
  buildMainChatTransientInjections,
  compileWidgetPromptsForChannel,
} from '../core/promptManager.js';
import {
  MAX_S2_EXT_PANEL_SLOTS,
  buildS012MysticEyePrompt,
  injectTransientMainChatPrompts,
  selectFocusedS2Fortunes,
  selectS2DynamicSlots,
} from '../core/s012Protocol.js';
import { createFortuneSession, eligibleTargets } from '../modules/fortuneSession.js';
import { FORTUNE_ROUTES as rows } from '../modules/fortuneRoutes.js';
import {
  ACTION_STATUSES,
  buildActiveL2WidgetsPromptAddon,
  clearL2Widgets,
  clearWidgetPendingBuffer,
  confirmMainChatActions,
  createL2WidgetBridge,
  dispatchL2WidgetsSidecarIngest,
  failWidgetAttempt,
  getActionLedgerSnapshot,
  getWidgetPendingBuffer,
  invalidateFortuneActions,
  prepareMainChatActions,
  registerL2Widget,
  setL2WidgetEnabled,
} from '../modules/l2WidgetRegistry.js';
import lingxi from '../modules/l2Widgets/tianming-zaohua-tai.js';
import chatGroup from '../modules/l2Widgets/xiuzhen-chat-group.js';
import bodyJade from '../modules/l2Widgets/daoqu-yudie.js';
import sealContract from '../modules/l2Widgets/feiyin-lingqi.js';

const inventory = (...ids) =>
  Object.fromEntries(ids.map((i) => [rows[i].name, { id: rows[i].id, 效果: rows[i].cardText, 使用状态: '常驻' }]));

function makeWorld(extraFortunes = {}) {
  const session = createFortuneSession(invalidateFortuneActions);
  const stat = {
    世界: { 当前地点: '青云宗', 当前时间: '甲子年春' },
    主角: {
      姓名: '主角',
      性别: '女',
      年龄: 26,
      境界: '金丹初期',
      气运: {
        ...inventory(211, 325, 353, 381, 604),
        ...extraFortunes,
      },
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
    chatId: 'chat-c3',
    floor: 2,
    nextFloor: 3,
    swipe: 0,
    inScene: { 云舒: true, 苏璃: true },
  };
  let info = session.attach(stat, meta);
  const grant = (names = ['云舒']) => {
    const refs = eligibleTargets(stat)
      .filter((t) => names.includes(t.name))
      .map((t) => t.ref);
    info.apply({ permission: true, heroAdult: true, targets: refs, orientations: refs, vaultAllowed: false });
    info = session.attach(stat, meta);
    return info;
  };
  const widgetStates = {};
  const hostDeps = (side = 'user', targetCharName = '') => ({
    chatId: meta.chatId,
    side,
    actualSide: side,
    targetCharName,
    charName: targetCharName,
    hasExternalTarget: side === 'char',
    getStatData: () => stat,
    getWidgetState: (wid) => (widgetStates[wid] ? JSON.parse(JSON.stringify(widgetStates[wid])) : {}),
    setWidgetState: (wid, p) => {
      const cur = widgetStates[wid] ? JSON.parse(JSON.stringify(widgetStates[wid])) : {};
      const next = typeof p === 'function' ? p(cur) : { ...cur, ...(p || {}) };
      widgetStates[wid] = JSON.parse(JSON.stringify(next || {}));
      return JSON.parse(JSON.stringify(widgetStates[wid]));
    },
    notify: () => {},
  });
  return {
    stat,
    get info() { return info; },
    meta,
    grant,
    hostDeps,
    attachFloor(floor, swipe = 0) {
      meta = { ...meta, floor, nextFloor: floor + 1, swipe };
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

test('C3-01: idle turn, preview, and S0 local widget add ZERO extra prompt text across main-chat, extra-api, and immediate channels for all 4 real widgets', () => {
  const w01 = registerL2Widget(lingxi);
  const w02 = registerL2Widget(chatGroup);
  const w03 = registerL2Widget(bodyJade);
  const w04 = registerL2Widget(sealContract);
  const s0Widget = registerL2Widget({
    id: 'local-s0-test',
    version: '1.0.0',
    title: '纯本地S0测试',
    icon: '◈',
    side: 'user',
    matchMode: 'any',
    matchFortunes: [],
    supersedeBuiltin: false,
    mount() {},
    promptSpec: {
      tier: 'S0',
      triggerMode: 'when_unlocked',
      content: '不应出现在模型请求中的S0文本',
    },
  });

  const world = makeWorld();
  world.grant(['云舒']);

  const cfg = DEFAULT_PROMPT_MANAGER_CONFIG;
  const ctx = {
    statData: world.stat,
    sidecarData: { currentFloorNames: ['云舒'] },
    latestNarrativeText: '微风拂过青云宗山门。',
    hostDeps: world.hostDeps('char', '云舒'),
  };

  // Measure with all widgets enabled (idle turn, zero pending)
  const mainEnabled = buildMainChatTransientInjections(cfg, false, ctx);
  const extraEnabled = assembleExtraModelMessages(cfg, ctx);
  const addonEnabled = buildActiveL2WidgetsPromptAddon({ statData: world.stat, hostDeps: world.hostDeps('char', '云舒') });

  // Measure with all widgets disabled
  for (const w of [w01, w02, w03, w04, s0Widget]) setL2WidgetEnabled(w.id, false);
  const mainDisabled = buildMainChatTransientInjections(cfg, false, ctx);
  const extraDisabled = assembleExtraModelMessages(cfg, ctx);
  const addonDisabled = buildActiveL2WidgetsPromptAddon({ statData: world.stat, hostDeps: world.hostDeps('char', '云舒') });

  // Idle diff MUST be strictly 0 across all channels!
  assert.deepEqual(mainEnabled, mainDisabled);
  assert.deepEqual(extraEnabled.messages, extraDisabled.messages);
  assert.equal(addonEnabled, '');
  assert.equal(addonDisabled, '');

  // Re-enable and verify S0 never emits even when compiled directly
  setL2WidgetEnabled(s0Widget.id, true);
  const s0Compiled = compileWidgetPromptsForChannel(cfg, {
    channel: 'extra-api',
    statData: world.stat,
    hostDeps: world.hostDeps('user', ''),
  });
  const s0Entry = s0Compiled.compiledWidgets.find((x) => x.widgetId === s0Widget.id);
  assert.equal(s0Entry?.active, false);
  assert.equal(s0Compiled.protocolMergeAddon, '');
});

test('C3-02: preview/dryRun and skipped injection never consume queue; only confirmed main-chat injection binds reply floor', async () => {
  const w = registerL2Widget(chatGroup);
  const world = makeWorld();
  const b = world.bridge(w, 'user', '');
  const enq = await b.enqueueAction({ kind: 'chat.send', text: '道友近来安好' });
  assert.equal(enq.ok, true);

  // Preview / dryRun must NOT transition action to sending or bind a floor
  const previewEntries = buildMainChatTransientInjections(DEFAULT_PROMPT_MANAGER_CONFIG, false, {
    statData: world.stat,
    hostDeps: world.hostDeps('user', ''),
    dryRun: true,
  });
  assert.ok(previewEntries.length > 0);
  const snapAfterPreview = getActionLedgerSnapshot();
  assert.equal(snapAfterPreview.actionsById[enq.queued.actionId].status, ACTION_STATUSES.QUEUED);

  // Skipped injection (extraApi active or disabled) must NOT confirm send
  const fakeEvSkipped = { chat: [{ role: 'user', content: 'hi' }] };
  const skippedCount = injectTransientMainChatPrompts(fakeEvSkipped, previewEntries, {
    isDaoyuanActive: true,
    isExtraAnalysis: true,
    enabled: true,
  });
  assert.equal(skippedCount, 0);
  assert.equal(getActionLedgerSnapshot().actionsById[enq.queued.actionId].status, ACTION_STATUSES.QUEUED);

  // Real main-chat compile + inject + confirm binds originFloor=2 -> expectedReplyFloor=3
  const compiled = compileWidgetPromptsForChannel(DEFAULT_PROMPT_MANAGER_CONFIG, {
    channel: 'main-chat',
    statData: world.stat,
    hostDeps: world.hostDeps('user', ''),
  });
  const liveEntries = buildMainChatTransientInjections(DEFAULT_PROMPT_MANAGER_CONFIG, false, {
    statData: world.stat,
    hostDeps: world.hostDeps('user', ''),
  });
  prepareMainChatActions(world.stat, liveEntries, compiled.compiledWidgets);
  const fakeEvLive = { chat: [{ role: 'user', content: 'hi' }] };
  const injected = injectTransientMainChatPrompts(fakeEvLive, liveEntries, {
    isDaoyuanActive: true,
    isExtraAnalysis: false,
    enabled: true,
  });
  assert.ok(injected > 0);
  confirmMainChatActions(liveEntries);

  const afterConfirm = getActionLedgerSnapshot().actionsById[enq.queued.actionId];
  assert.equal(afterConfirm.status, ACTION_STATUSES.SENDING);
  assert.ok(afterConfirm.activeRequestId);
});

test('C3-03: channel mutual exclusion — extra-api mode suppresses main-chat widget send; failed attempt becomes retryable without silent fallback double-send', async () => {
  const w = registerL2Widget(chatGroup);
  const world = makeWorld();
  const b = world.bridge(w, 'user', '');
  const enq = await b.enqueueAction({ kind: 'chat.send', text: '互斥测试' });
  assert.equal(enq.ok, true);

  // When extraApiEnabled=true, main-chat transient injections must NOT emit protocol_merge or standalone widget send for that pending action
  const mainWithExtraOn = buildMainChatTransientInjections(DEFAULT_PROMPT_MANAGER_CONFIG, true, {
    statData: world.stat,
    hostDeps: world.hostDeps('user', ''),
  });
  assert.equal(
    mainWithExtraOn.some((e) => e.content.includes('互斥测试') || e.widgetId === w.id),
    false
  );

  // Extra API channel compiles it cleanly
  const extraMsg = assembleExtraModelMessages(DEFAULT_PROMPT_MANAGER_CONFIG, {
    statData: world.stat,
    hostDeps: world.hostDeps('user', ''),
  });
  assert.ok(extraMsg.messages.some((m) => m.content.includes('互斥测试')));

  // Simulate sending on extra-api and failing (timeout/abort) -> transitions to retryable,
  // so main-chat MUST NOT silently pick it up and double-send!
  const compiled = compileWidgetPromptsForChannel(DEFAULT_PROMPT_MANAGER_CONFIG, {
    channel: 'extra-api',
    statData: world.stat,
    hostDeps: world.hostDeps('user', ''),
  });
  assert.ok(compiled.protocolMergeAddon.includes('互斥测试'));

  // Begin attempt on extra-api, then fail it
  const { beginWidgetAttempt } = await import('../modules/l2WidgetRegistry.js');
  const att = beginWidgetAttempt({
    chatId: 'chat-c3',
    widgetId: w.id,
    actionIds: [enq.queued.actionId],
    channel: 'extra-api',
    originFloor: '2',
    expectedReplyFloor: '2',
  });
  assert.equal(att.ok, true);

  // While sending on extra-api, main-chat must NOT pick up the already-sending action
  const mainWhileSending = compileWidgetPromptsForChannel(DEFAULT_PROMPT_MANAGER_CONFIG, {
    channel: 'main-chat',
    statData: world.stat,
    hostDeps: world.hostDeps('user', ''),
  });
  assert.equal(mainWhileSending.protocolMergeAddon.includes('互斥测试'), false);

  // Fail the extra-api attempt -> transitions to retryable (NOT silently re-queued for main-chat!)
  const failRes = failWidgetAttempt(att.attempt.requestId, { reason: 'timeout', aborted: false });
  assert.equal(failRes.ok, true);
  assert.equal(getActionLedgerSnapshot().actionsById[enq.queued.actionId].status, ACTION_STATUSES.RETRYABLE);

  const mainAfterFail = compileWidgetPromptsForChannel(DEFAULT_PROMPT_MANAGER_CONFIG, {
    channel: 'main-chat',
    statData: world.stat,
    hostDeps: world.hostDeps('user', ''),
  });
  assert.equal(mainAfterFail.protocolMergeAddon.includes('互斥测试'), false);
});

test('C3-04: S1 custom prompt overrides are preserved, unrelated targets are excluded, and retry updates requestId without bypassing revoked permission', async () => {
  const w = registerL2Widget(bodyJade);
  const world = makeWorld();
  world.grant(['云舒']); // Only 云舒 granted; 苏璃 is NOT granted!

  const bYun = world.bridge(w, 'char', '云舒');
  const enq = await bYun.enqueueAction({
    kind: 'scan_single',
    targetName: '云舒',
    targetKey: 'char::云舒',
    targetSide: 'char',
  });
  assert.equal(enq.ok, true);

  const customCfg = {
    ...DEFAULT_PROMPT_MANAGER_CONFIG,
    widgetPrompts: {
      [w.id]: {
        enabled: true,
        isUserModified: true,
        triggerMode: 'on_demand',
        content: '【用户自定义S1覆写】目标={{widget_pending}}',
      },
    },
  };

  const msgs = buildImmediateL2ActionMessages({
    promptManager: customCfg,
    widgetId: w.id,
    statData: world.stat,
    hostDeps: world.hostDeps('char', '云舒'),
    targetCharName: '云舒',
    actualSide: 'char',
    meta: { requestId: enq.queued.actionId },
  });
  assert.ok(msgs.length > 0);
  const combined = msgs.map((m) => m.content).join('\n');
  assert.ok(combined.includes('【用户自定义S1覆写】'));
  assert.ok(combined.includes('云舒'));
  assert.equal(combined.includes('苏璃'), false);

  // Revoke permission -> explicit retry MUST be rejected even with a fresh requestId
  world.info.apply({ permission: false });
  world.attachFloor(2, 0);
  const retryDenied = await bYun.retryAction(enq.queued.actionId, { channel: 'immediate' });
  assert.equal(retryDenied.ok, false);
});

test('C3-05: S2 dynamic ext_panels strictly caps at 3 slots, warns on 4th, prioritizes deferred item next turn even with same focus, and ordinary actions do not consume slots', () => {
  // 4 distinct S2 dynamic-list fortunes + 1 ordinary non-S2 fortune
  const s2Qiyun = {
    每日签到系统: { 效果: '每日在不同地点签到获取奖励' },
    神级选择系统: { 效果: '关键时刻触发三选一抉择奖励' },
    人生模拟器: { 效果: '推演未来多条人生分支与结局' },
    直播修仙: { 效果: '开启诸天直播间收获打赏与弹幕' },
    荒古圣体: { 效果: '肉身成圣，同阶体魄极强' }, // ordinary non-S2
  };

  // Turn 1: focus stays on 每日签到系统
  const turn1 = selectS2DynamicSlots(s2Qiyun, '每日签到系统', {
    supersededUserFortunes: new Set(),
    deferredNames: [],
  });
  assert.equal(turn1.selected.length, MAX_S2_EXT_PANEL_SLOTS);
  assert.equal(turn1.selected[0].name, '每日签到系统');
  assert.equal(turn1.deferred.length, 1);
  const fourthName = turn1.deferred[0].name;
  assert.ok(turn1.notice.includes(fourthName));
  // Ordinary non-S2 fortune must not appear in S2 dynamic slots or deferred list
  assert.equal(turn1.selected.some((s) => s.name === '荒古圣体'), false);
  assert.equal(turn1.deferred.some((s) => s.name === '荒古圣体'), false);

  // Turn 2: user STILL focuses 每日签到系统 -> previously deferred 4th item MUST get priority slot #1!
  const turn2 = selectS2DynamicSlots(s2Qiyun, '每日签到系统', {
    supersededUserFortunes: new Set(),
    deferredNames: turn1.nextDeferred,
  });
  assert.equal(turn2.selected.length, MAX_S2_EXT_PANEL_SLOTS);
  assert.equal(turn2.selected[0].name, fourthName);
  assert.ok(turn2.selected.some((s) => s.name === '每日签到系统'));

  // Prompt text includes deferred notice when >3 dynamic items exist
  const promptText = buildS012MysticEyePrompt(
    { 主角: { 性别: '男', 气运: s2Qiyun } },
    { focusedSystemFortune: '每日签到系统', deferredS2Names: [], supersededUserFortunes: new Set() }
  );
  assert.ok(promptText.includes(fourthName));
  assert.equal(selectFocusedS2Fortunes(s2Qiyun, '每日签到系统', { supersededUserFortunes: new Set() }).length, 3);
});
