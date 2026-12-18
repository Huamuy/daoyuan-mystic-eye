import test from 'node:test';
import assert from 'node:assert/strict';
import { createStHostAdapter } from '../core/stHostAdapter.js';
import { FORTUNE_ROUTES } from '../modules/fortuneRoutes.js';
import W01 from '../modules/l2Widgets/tianming-zaohua-tai.js';
import W02 from '../modules/l2Widgets/xiuzhen-chat-group.js';
import { collectVisibleActionItems } from '../modules/l2ActionBar.js';
import {
  L2_WIDGET_METADATA_KEY,
  beginWidgetAttempt,
  clearL2Widgets,
  createL2WidgetBridge,
  dispatchL2WidgetsSidecarIngest,
  failWidgetAttempt,
  getActionLedgerSnapshot,
  getL2Widget,
  getWidgetActionReceipt,
  markWidgetActionSettling,
  registerL2Widget,
} from '../modules/l2WidgetRegistry.js';
import { clearWidgetRollbackFrozen, recordFloorMutation } from '../modules/l2FloorRollback.js';
import {
  getHostByStatData,
  isHostDestroyedForStore,
  runWithoutDebouncedSave,
  suppressDebouncedMetadataSaveForCurrentTick,
} from '../modules/l2HostStoreCoordinator.js';
import { hasResavableUnconfirmedResult } from '../modules/l2ReplyCommitCoordinator.js';

const route211 = FORTUNE_ROUTES[211];
const WID = W02.id;

function makeHost(opts = {}) {
  if (!opts.alongside) {
    clearL2Widgets();
    clearWidgetRollbackFrozen();
  }
  const chatId = opts.chatId || 'v3-reg-chat';
  const stat = {
    世界: { 当前地点: '测试山', 当前时间: '测试日' },
    主角: {
      姓名: '甲',
      性别: '女',
      年龄: 27,
      境界: '金丹期',
      灵力: 70,
      气运: { [route211.name]: { id: route211.id, 效果: route211.cardText, 使用状态: '常驻' } },
    },
    人物: {},
    道侣: {},
    灵宠: {},
  };
  const makeMsg = (n) => ({ mes: `测试楼层 ${n}`, swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] });
  const ctx = {
    chatId,
    name2: '《道渊》v5.6',
    extensionSettings: {},
    chatMetadata: opts.chatMetadata ?? { [L2_WIDGET_METADATA_KEY]: { [WID]: structuredClone(opts.state || { version: 1, room: '测试' }) } },
    chat: opts.chat ?? [{ mes: '开局' }, makeMsg(1)],
  };
  if (opts.saveMetadata !== undefined) ctx.saveMetadata = opts.saveMetadata;
  else ctx.saveMetadata = async () => true;
  if (opts.saveMetadataDebounced !== undefined) ctx.saveMetadataDebounced = opts.saveMetadataDebounced;

  let statWrites = 0;
  const wire = [];
  const win = {
    SillyTavern: { getContext: () => ctx },
    Mvu: {
      getMvuData: (s) => ctx.chat.at(s.message_id === 'latest' ? -1 : Number(s.message_id))?.variables?.[0],
      async replaceMvuData(next, s) {
        const target = ctx.chat.at(s?.message_id === undefined || s.message_id === 'latest' ? -1 : Number(s.message_id));
        if (!target) throw new Error('MVU target missing');
        target.variables = [structuredClone(next)];
        statWrites += 1;
      },
    },
    TavernHelper: {
      async generateRaw(q) {
        if (opts.onGenerateRaw) return opts.onGenerateRaw(q);
        return `<MysticEyeData>${JSON.stringify({ l2Widgets: { [WID]: { replies: [{ sender: '青莲', text: '回包' }] } } })}</MysticEyeData>`;
      },
    },
  };
  const host = createStHostAdapter({ win, lazyManifestOverride: [] });
  const widget = opts.alongside ? getL2Widget(WID) : registerL2Widget(W02);
  const deps = {
    side: 'user',
    actualSide: 'user',
    chatId,
    isDaoyuan: true,
    getStatData: () => host.getSnapshot().statData,
    getWidgetState: host.getL2WidgetState,
    setWidgetState: host.setL2WidgetState,
    mutateStatData: host.mutateStatDataSafeViaMvu,
    triggerImmediateAction: async (wid, record) => {
      wire.push({ wid, actionId: record.actionId || record.id, requestId: record.requestId });
      return { ok: true };
    },
    notify() {},
  };
  const bridge = createL2WidgetBridge(widget, deps);
  return {
    host,
    ctx,
    win,
    widget,
    deps,
    bridge,
    wire,
    makeMsg,
    statWrites: () => statWrites,
    money: () => ctx.chat.at(-1).variables[0].stat_data.主角.灵力,
    active: () => host.getL2WidgetState(WID)?.v2?.actionLedger?.active || [],
    dispose() {
      host.destroy();
      if (!opts.alongside) {
        clearL2Widgets();
        clearWidgetRollbackFrozen();
      }
    },
  };
}

test('V3-Reg-1: 宿主保存拒绝或无强确认信号时禁止外发', async () => {
  const h = makeHost({ saveMetadata: async () => false });
  try {
    const res = await h.bridge.enqueueAction({ kind: 'chat.send', text: '测试', immediate: true }, { immediate: true });
    assert.equal(res.ok, false);
    assert.equal(h.wire.length, 0);
  } finally {
    h.dispose();
  }
});

test('V3-Reg-2: 同聊天号双适配器必须隔离队列、元数据、状态栏与回执', async () => {
  const a = makeHost({ chatId: 'shared-chat-id' });
  const b = makeHost({ alongside: true, chatId: 'shared-chat-id' });
  try {
    const qA = await a.bridge.enqueueAction({ kind: 'chat.send', text: '仅甲可见' });
    const qB = await b.bridge.enqueueAction({ kind: 'chat.send', text: '仅乙可见' });
    assert.ok(qA.ok && qB.ok);
    const aid = qA.queued.actionId;
    const bid = qB.queued.actionId;
    const attA = beginWidgetAttempt({ chatId: 'shared-chat-id', widgetId: WID, actionIds: [aid], channel: 'extra-api', originFloor: '1', expectedReplyFloor: '1' });
    assert.ok(attA.ok);
    assert.equal(b.active().some((x) => x.actionId === aid), false);
    const barB = collectVisibleActionItems(b.host.getSnapshot().statData, { widgetId: WID, side: 'user' }).map((x) => x.actionId);
    assert.deepEqual(barB, [bid]);
  } finally {
    b.dispose();
    a.dispose();
  }
});

test('V3-Reg-3: 结算意图落盘后推进楼层，禁止跨楼扣费或签发错楼回执', async () => {
  const h = makeHost();
  try {
    const q = await h.bridge.enqueueAction({ kind: 'chat.send', text: '跨楼测试' });
    const aid = q.queued.actionId;
    const att = beginWidgetAttempt({ chatId: h.ctx.chatId, widgetId: WID, actionIds: [aid], channel: 'extra-api', originFloor: '1', expectedReplyFloor: '1' });
    const origGet = h.deps.getWidgetState;
    let moved = false;
    const b2 = createL2WidgetBridge(h.widget, {
      ...h.deps,
      getWidgetState(wid) {
        const val = origGet(wid);
        if (!moved && val?.v2?.actionLedger?.active?.some((x) => x.actionId === aid && x.status === 'settling')) {
          moved = true;
          h.ctx.chat.push(h.makeMsg(2));
          h.host.getSnapshot();
        }
        return val;
      },
    });
    const res = await b2.settleAction({
      actionId: aid,
      requestId: att.attempt.requestId,
      sourceIds: [route211.id],
      ruleDefined: true,
      resourceScope: 'stat_data',
      checkBalance: (s) => s.主角.灵力 >= 1,
      applyResourceWrite: () => b2.mutateStatData((d) => { d.主角.灵力 -= 1; }),
      verifyResourceReadback: (s) => s.主角.灵力 === 69,
    });
    assert.equal(moved, true);
    assert.equal(Boolean(res?.settled), false);
    assert.equal(h.statWrites(), 0);
    assert.equal(h.ctx.chat[1].variables[0].stat_data.主角.灵力, 70);
    assert.equal(h.ctx.chat[2].variables[0].stat_data.主角.灵力, 70);
  } finally {
    h.dispose();
  }
});

test('V3-Reg-4: 主聊 6 条入队按 FIFO 前 5 条注入与消费，第 6 条保留', async () => {
  const h = makeHost();
  try {
    const ids = [];
    for (let i = 0; i < 6; i++) {
      const q = await h.bridge.enqueueAction({ kind: 'chat.send', text: `消息${i + 1}` });
      ids.push(q.queued.actionId);
    }
    const ev = { chat: [{ role: 'user', content: '推进剧情' }] };
    await h.host.injectMainChatPromptsOnReady(ev);
    const body = ev.chat.map((m) => m.content).join('\n');
    for (let i = 0; i < 5; i++) assert.ok(body.includes(ids[i]), `missing ${i + 1}`);
    assert.equal(body.includes(ids[5]), false);
    const req = getActionLedgerSnapshot().actionsById[ids[0]]?.activeRequestId;
    assert.equal(getActionLedgerSnapshot().attemptsById[req]?.actionIds?.length, 5);
    h.ctx.chat.push(h.makeMsg(2));
    h.host.getSnapshot();
    dispatchL2WidgetsSidecarIngest({
      parsedSidecar: { l2Widgets: { [WID]: { replies: [{ sender: '青莲', text: '本轮回包' }] } } },
      meta: { chatId: h.ctx.chatId, messageId: '2', swipeId: '0', requestId: '' },
      statData: h.host.getSnapshot().statData,
      hostDeps: h.deps,
    });
    assert.deepEqual(h.bridge.getPendingActions().map((x) => x.actionId), [ids[5]]);
  } finally {
    h.dispose();
  }
});

test('V3-Reg-5: 同批双动作首项进入 settling 时，第二项仍可独立认领', async () => {
  const h = makeHost();
  try {
    const a = (await h.bridge.enqueueAction({ kind: 'chat.send', text: '甲' })).queued.actionId;
    const b = (await h.bridge.enqueueAction({ kind: 'chat.send', text: '乙' })).queued.actionId;
    const att = beginWidgetAttempt({ chatId: h.ctx.chatId, widgetId: WID, actionIds: [a, b], channel: 'extra-api', originFloor: '1', expectedReplyFloor: '1' });
    const c1 = markWidgetActionSettling({ actionId: a, widgetId: WID, chatId: h.ctx.chatId, requestId: att.attempt.requestId });
    const c2 = markWidgetActionSettling({ actionId: b, widgetId: WID, chatId: h.ctx.chatId, requestId: att.attempt.requestId });
    const dup = markWidgetActionSettling({ actionId: a, widgetId: WID, chatId: h.ctx.chatId, requestId: att.attempt.requestId });
    assert.equal(c1.ok, true);
    assert.equal(c2.ok, true);
    assert.equal(dup.ok, false);
    assert.equal(getActionLedgerSnapshot().attemptsById[att.attempt.requestId]?.status, 'sending');
  } finally {
    h.dispose();
  }
});

test('V3-Reg-6: 结算意图落盘后超时尝试不得覆盖扣费并产生错态', async () => {
  const h = makeHost();
  try {
    const a = (await h.bridge.enqueueAction({ kind: 'chat.send', text: '超时扣费' })).queued.actionId;
    const att = beginWidgetAttempt({ chatId: h.ctx.chatId, widgetId: WID, actionIds: [a], channel: 'extra-api', originFloor: '1', expectedReplyFloor: '1' });
    const origGet = h.deps.getWidgetState;
    let timedOut = false;
    const b2 = createL2WidgetBridge(h.widget, {
      ...h.deps,
      getWidgetState(wid) {
        const val = origGet(wid);
        if (!timedOut && val?.v2?.actionLedger?.active?.some((x) => x.actionId === a && x.status === 'settling')) {
          timedOut = true;
          failWidgetAttempt(att.attempt.requestId, { reason: '模拟超时' });
        }
        return val;
      },
    });
    const res = await b2.settleAction({
      actionId: a,
      requestId: att.attempt.requestId,
      sourceIds: [route211.id],
      ruleDefined: true,
      resourceScope: 'stat_data',
      checkBalance: (s) => s.主角.灵力 >= 1,
      applyResourceWrite: () => b2.mutateStatData((d) => { d.主角.灵力 -= 1; }),
      verifyResourceReadback: (s) => s.主角.灵力 === 69,
    });
    assert.equal(timedOut, true);
    assert.equal(Boolean(res?.settled), false);
    assert.equal(h.statWrites(), 0);
    assert.equal(Boolean(getWidgetActionReceipt(a)), false);
  } finally {
    h.dispose();
  }
});

test('V3-Reg-7: 销毁宿主后旧 statData 引用立即感知 destroyed 并拒绝旧桥操作（无浅拷贝残留）', async () => {
  const h = makeHost();
  try {
    const oldStat = h.host.getSnapshot().statData;
    assert.ok(getHostByStatData(oldStat), '销毁前应能通过 statData 解析宿主');
    assert.equal(isHostDestroyedForStore(null, oldStat), false);
    const a = (await h.bridge.enqueueAction({ kind: 'chat.send', text: '销毁前待办' })).queued.actionId;
    const att = beginWidgetAttempt({
      chatId: h.ctx.chatId,
      widgetId: WID,
      actionIds: [a],
      channel: 'extra-api',
      originFloor: '1',
      expectedReplyFloor: '1',
    });
    assert.equal(att.ok, true);

    h.host.destroy();

    // Old statData MUST immediately see destroyed=true (no shallow-copied hostRecord leak!)
    assert.equal(getHostByStatData(oldStat), null);
    assert.equal(isHostDestroyedForStore(null, oldStat), true);
    assert.equal(isHostDestroyedForStore(h.deps, oldStat), true);

    const staleEnq = await h.bridge.enqueueAction({ kind: 'chat.send', text: '销毁后不应入队' }, { immediate: true });
    assert.equal(Boolean(staleEnq?.ok), false);
    assert.equal(h.wire.length, 0);

    const staleSettle = await h.bridge.settleAction({
      actionId: a,
      requestId: att.attempt.requestId,
      sourceIds: [route211.id],
      ruleDefined: true,
      resourceScope: 'stat_data',
      checkBalance: (s) => s.主角.灵力 >= 1,
      applyResourceWrite: () => h.bridge.mutateStatData((d) => { d.主角.灵力 -= 1; }),
      verifyResourceReadback: (s) => s.主角.灵力 === 69,
    });
    assert.equal(Boolean(staleSettle?.settled), false);
    assert.equal(h.statWrites(), 0);
  } finally {
    h.dispose();
  }
});

test('V3-Reg-8: 每次返回新上下文对象仍先等保存确认，且结算异步写入前换楼零扣减', async () => {
  const h = makeHost();
  try {
    // 1) Fresh wrapper per getContext() call (matching real SillyTavern)
    h.win.SillyTavern.getContext = () => ({ ...h.ctx });
    let releaseSave;
    const saveGate = new Promise((r) => { releaseSave = r; });
    let saves = 0;
    h.ctx.saveMetadata = () => {
      saves += 1;
      return saveGate;
    };
    const p = h.bridge.enqueueAction({ kind: 'chat.send', text: '新上下文门控' }, { immediate: true });
    await new Promise((r) => setImmediate(r));
    assert.ok(saves > 0, '应已触发宿主保存');
    assert.equal(h.wire.length, 0, '保存未确认前不得发送');
    releaseSave(false);
    const immRes = await p;
    assert.equal(Boolean(immRes?.ok), false);
    assert.equal(h.wire.length, 0);

    // 2) Settlement floor race: floor changes during async applyResourceWrite -> 0 MVU writes on both floors
    h.ctx.saveMetadata = async () => true;
    const a = (await h.bridge.enqueueAction({ kind: 'chat.send', text: '换楼竞态' })).queued.actionId;
    const att = beginWidgetAttempt({
      chatId: h.ctx.chatId,
      widgetId: WID,
      actionIds: [a],
      channel: 'extra-api',
      originFloor: '1',
      expectedReplyFloor: '1',
    });
    const res = await h.bridge.settleAction({
      actionId: a,
      requestId: att.attempt.requestId,
      sourceIds: [route211.id],
      ruleDefined: true,
      resourceScope: 'stat_data',
      checkBalance: (s) => s.主角.灵力 >= 1,
      applyResourceWrite: async () => {
        await new Promise((r) => setImmediate(r));
        h.ctx.chat.push({ mes: '新楼层 2', swipe_id: 0, variables: [structuredClone(h.ctx.chat[1].variables[0])] });
        h.host.getSnapshot();
        return h.bridge.mutateStatData((d) => { d.主角.灵力 -= 1; });
      },
      verifyResourceReadback: (s) => s.主角.灵力 === 69,
    });
    assert.equal(Boolean(res?.settled), false);
    assert.equal(h.statWrites(), 0);
    assert.equal(h.ctx.chat[1].variables[0].stat_data.主角.灵力, 70);
    assert.equal(h.ctx.chat[2].variables[0].stat_data.主角.灵力, 70);
  } finally {
    h.dispose();
  }
});

test('V3-Reg-9: 同号双宿主草稿与冻结隔离、W02 原子合并无空队列快照及来源缺失拦截', async () => {
  const h1 = makeHost({ chatId: 'shared-chat-iso' });
  const h2 = makeHost({ alongside: true, chatId: 'shared-chat-iso' });
  try {
    // 1) Draft isolation on same chatId
    assert.equal(h1.bridge.setDraft({ kind: 'chat.send', input: { text: '甲私有草稿' } }).ok, true);
    assert.equal(h2.bridge.getDraft(), null);
    assert.equal(h2.bridge.discardDraft().existed, false);
    assert.equal(h1.bridge.getDraft()?.input?.text, '甲私有草稿');

    // 2) Out-of-window rollback freeze isolation on same chatId
    let st1 = h1.host.getL2WidgetState(WID);
    for (const fl of [1, 17]) {
      st1 = recordFloorMutation(st1, { chatId: 'shared-chat-iso', widgetId: WID, floor: fl, swipeId: 0, actionId: `act_f_${fl}`, beforeState: {}, summary: 'test' });
    }
    h1.ctx.chatMetadata[L2_WIDGET_METADATA_KEY][WID] = st1;
    for (let k = 2; k <= 17; k += 1) {
      h1.ctx.chat.push({ mes: `f${k}`, swipe_id: 0, variables: [structuredClone(h1.ctx.chat[1].variables[0])] });
    }
    const rb = h1.host.handleFloorRollback({ chatId: 'shared-chat-iso', messageId: 1, reason: 'delete', swipeId: 0 });
    assert.equal(rb.readonly, true);
    assert.equal((await h2.bridge.enqueueAction({ kind: 'chat.send', text: '乙首条不受冻结影响' })).ok, true);

    // 3) Atomic W02 merge: ZERO empty queue snapshots
    h2.bridge.setWidgetState((prev) => ({
      ...prev,
      messages: [
        { id: 'm1', isSelf: true, text: '合并甲' },
        { id: 'm2', isSelf: true, text: '合并乙' },
      ],
    }));
    const q1 = await h2.bridge.enqueueAction({ kind: 'chat.send', text: '合并甲' });
    const q2 = await h2.bridge.enqueueAction({ kind: 'chat.send', text: '合并乙' });
    assert.ok(q1.ok && q2.ok);
    const counts = [];
    h2.ctx.saveMetadata = async () => {
      counts.push((h2.host.getL2WidgetState(WID)?.v2?.actionLedger?.active || []).length);
      return true;
    };
    h2.bridge.clearPendingActions();
    h2.bridge.setWidgetState((prev) => ({ ...prev, awaitingReply: true }));
    const merged = await h2.bridge.enqueueAction({ kind: 'flush-pending', count: 2, text: '合并甲，合并乙' }, { immediate: true });
    assert.equal(merged.ok, true);
    assert.equal(counts.includes(0), false, `合并过程出现空队列快照: ${JSON.stringify(counts)}`);
  } finally {
    h2.dispose();
    h1.dispose();
  }
});

test('V3-Reg-10: hudRenderer 风格箭头包装桥仍强确认存盘、拦截冻结写并识别纯 sessionId 销毁', async () => {
  const h1 = makeHost({ chatId: 'hud-wrap-chat' });
  const h2 = makeHost({ alongside: true, chatId: 'hud-wrap-chat' });
  try {
    // Mirror modules/hudRenderer.js:2337-2342 arrow-function wrappers around hostAdapter
    const wrappedDeps1 = {
      ...h1.deps,
      getWidgetState: (wid) => h1.host.getL2WidgetState(wid),
      setWidgetState: (wid, patch) => h1.host.setL2WidgetState(wid, patch),
    };
    const b1 = createL2WidgetBridge(h1.widget, wrappedDeps1);

    // 1) Immediate enqueue under arrow-wrapped bridge MUST still reject saveMetadata->false & undefined
    h1.ctx.saveMetadata = async () => false;
    const rejFalse = await b1.enqueueAction({ kind: 'chat.send', text: '包装桥503模拟' }, { immediate: true });
    assert.equal(Boolean(rejFalse?.ok), false);
    assert.equal(h1.wire.length, 0);

    h1.ctx.saveMetadata = async () => undefined;
    const rejUndef = await b1.enqueueAction({ kind: 'chat.send', text: '包装桥undefined模拟' }, { immediate: true });
    assert.equal(Boolean(rejUndef?.ok), false);
    assert.equal(h1.wire.length, 0);

    // 2) Cancel & settlement under arrow-wrapped bridge MUST reject saveMetadata->false
    h1.ctx.saveMetadata = async () => true;
    const q = await b1.enqueueAction({ kind: 'chat.send', text: '包装桥正常入队' });
    assert.equal(q.ok, true);
    h1.ctx.saveMetadata = async () => false;
    const cancelRes = await b1.cancelAction(q.queued.actionId);
    assert.equal(Boolean(cancelRes?.ok), false);
    assert.equal(b1.getPendingActions().length, 1);

    // 3) Out-of-window rollback freeze blocks bridge.setWidgetState & commitWidgetState on h1, NOT h2
    h1.ctx.saveMetadata = async () => true;
    let st1 = h1.host.getL2WidgetState(WID);
    for (const fl of [1, 17]) {
      st1 = recordFloorMutation(st1, { chatId: 'hud-wrap-chat', widgetId: WID, floor: fl, swipeId: 0, actionId: `act_wrap_${fl}`, beforeState: {}, summary: 'wrap' });
    }
    h1.ctx.chatMetadata[L2_WIDGET_METADATA_KEY][WID] = st1;
    for (let k = 2; k <= 17; k += 1) {
      h1.ctx.chat.push({ mes: `f${k}`, swipe_id: 0, variables: [structuredClone(h1.ctx.chat[1].variables[0])] });
    }
    const rb = h1.host.handleFloorRollback({ chatId: 'hud-wrap-chat', messageId: 1, reason: 'delete', swipeId: 0 });
    assert.equal(rb.readonly, true);
    b1.setWidgetState((prev) => ({ ...prev, shouldNotWrite: true }));
    assert.equal(Boolean(h1.host.getL2WidgetState(WID)?.shouldNotWrite), false);
    const cmt = await b1.commitWidgetState({ opId: 'frozen-wrap', update: (v) => ({ ...v, bad: 1 }) });
    assert.equal(Boolean(cmt?.ok), false);
    assert.equal(Boolean(cmt?.readonly), true);
    assert.equal((await h2.bridge.enqueueAction({ kind: 'chat.send', text: '宿主2不受影响' })).ok, true);

    // 4) Pure sessionId destruction check
    const oldStat = h1.host.getSnapshot().statData;
    const oldHostRec = getHostByStatData(oldStat);
    assert.ok(oldStat && oldHostRec?.hostId);
    const oldSessionId = oldHostRec.lastSessionId || oldHostRec.sessionId || '';
    h1.host.destroy();
    assert.equal(isHostDestroyedForStore(null, oldStat), true);
    if (oldSessionId) {
      assert.equal(isHostDestroyedForStore(null, null, oldSessionId), true);
    }
  } finally {
    h2.dispose();
    h1.dispose();
  }
});

test('V3-Reg-11: 跨桥接实例拒发拦截假成功、撤回未发送气泡保留草稿，且下次正常保存不吞成功、无气泡残留', async () => {
  const h = makeHost({ chatId: 'cross-bridge-reject' });
  try {
    const notices = [];
    const makeBridge = () =>
      createL2WidgetBridge(h.widget, {
        ...h.deps,
        getWidgetState: (wid) => h.host.getL2WidgetState(wid),
        setWidgetState: (wid, patch) => h.host.setL2WidgetState(wid, patch),
        triggerImmediateAction: h.host.triggerImmediateL2Action,
        notify: (level, msg) => notices.push({ level, msg: String(msg || '') }),
      });

    // Bridge 1 writes optimistic W02 bubble & pending refund (simulating appendMessage + recordPendingRefund)
    const b1 = makeBridge();
    b1.setWidgetState((prev) => ({
      ...prev,
      messages: [...(prev.messages || []), { id: 'msg_opt_1', type: 'text', text: '绝不能残留的气泡', isSelf: true }],
      pendingRefunds: [{ messageIdsAdded: ['msg_opt_1'] }],
      inboxLogs: [{ id: 'log_1', text: '你在群内传讯：「绝不能残留的气泡」' }],
      awaitingReply: true,
    }));

    // Simulate HUD swapping bridge before enqueueAction & before W02's unconditional success toast
    const b2 = makeBridge();
    h.ctx.saveMetadata = async () => false; // Pre-transport save 503
    const rej = await b2.enqueueAction({ kind: 'chat', text: '甲在诸天聊天群发言：「绝不能残留的气泡」' }, { immediate: true });
    assert.equal(Boolean(rej?.ok), false);

    // Bridge 2 fires W02's unconditional success toast — MUST be suppressed cross-bridge!
    b2.notify('success', '已即时发往诸天聊天群');
    assert.equal(notices.some((n) => n.level === 'success'), false);

    // Optimistic bubble, refund, and inboxLog MUST be completely rolled back, while draft is preserved
    const stAfterReject = h.host.getL2WidgetState(WID);
    assert.equal((stAfterReject.messages || []).some((m) => m.id === 'msg_opt_1'), false);
    assert.equal((stAfterReject.pendingRefunds || []).length, 0);
    assert.equal((stAfterReject.inboxLogs || []).length, 0);
    assert.equal(Boolean(stAfterReject.awaitingReply), false);
    const drafts = Object.values(getActionLedgerSnapshot().drafts || {}).filter((d) => d.widgetId === WID);
    assert.equal(drafts.some((d) => d.input?.text === '绝不能残留的气泡'), true);

    // Next normal save recovers (200) -> MUST NOT swallow normal success and MUST NOT persist old rejected bubble!
    notices.length = 0;
    h.ctx.saveMetadata = async () => true;
    h.win.TavernHelper = {
      async generateRaw() {
        return '<MysticEyeData>{"l2Widgets":{"xiuzhen-chat-group":{"replies":[{"sender":"乙","text":"恢复后正常回复","ts":100}]}}}</MysticEyeData>';
      },
    };
    const b3 = makeBridge();
    b3.setWidgetState((prev) => ({
      ...prev,
      messages: [...(prev.messages || []), { id: 'msg_ok_2', type: 'text', text: '恢复后的正常传讯', isSelf: true }],
      awaitingReply: true,
    }));
    const okRes = await b3.enqueueAction({ kind: 'chat', text: '甲在诸天聊天群发言：「恢复后的正常传讯」' }, { immediate: true });
    assert.equal(okRes.ok, true);
    b3.notify('success', '已即时发往诸天聊天群');
    assert.equal(notices.filter((n) => n.level === 'success').length >= 1, true);
    const stFinal = h.host.getL2WidgetState(WID);
    assert.equal((stFinal.messages || []).some((m) => m.text === '绝不能残留的气泡'), false);
    assert.equal((stFinal.messages || []).some((m) => m.text === '恢复后的正常传讯'), true);
    assert.equal((stFinal.messages || []).some((m) => m.text === '恢复后正常回复'), true);
  } finally {
    h.dispose();
  }
});

test('V3-Reg-12: 传输后保存失败统一转 needs_review（禁转 retryable）+ 同会话手动幂等重存零二次生成', async () => {
  const h = makeHost({ chatId: 'post-save-fail-resave' });
  try {
    const notices = [];
    let genCalls = 0;
    let allowPostSave = false;
    h.ctx.saveMetadata = async () => {
      // Allow pre-transport checkpoint save; fail post-transport reply saves until flipped!
      return genCalls === 0 ? true : allowPostSave;
    };
    h.win.TavernHelper = {
      async generateRaw() {
        genCalls += 1;
        return '<MysticEyeData>{"l2Widgets":{"xiuzhen-chat-group":{"replies":[{"sender":"乙","text":"待重存的原回包","ts":200}]}}}</MysticEyeData>';
      },
    };
    const b = createL2WidgetBridge(h.widget, {
      ...h.deps,
      getWidgetState: (wid) => h.host.getL2WidgetState(wid),
      setWidgetState: (wid, patch) => h.host.setL2WidgetState(wid, patch),
      triggerImmediateAction: h.host.triggerImmediateL2Action,
      notify: (level, msg) => notices.push({ level, msg: String(msg || '') }),
    });

    b.setWidgetState((prev) => ({
      ...prev,
      messages: [{ id: 'msg_send_1', type: 'text', text: '主发消息', isSelf: true }],
      awaitingReply: true,
    }));
    const res = await b.enqueueAction({ kind: 'chat', text: '甲在诸天聊天群发言：「主发消息」' }, { immediate: true });
    b.notify('success', '已即时发往诸天聊天群'); // Must be suppressed!

    assert.equal(res.ok, false);
    assert.equal(res.needsReview, true);
    assert.equal(genCalls, 1);
    assert.equal(notices.some((n) => n.level === 'success'), false);
    assert.equal(notices.some((n) => n.level === 'warning' && n.msg.includes('已发出，回复未保存，请核对')), true);

    const aid = res.queued.actionId;
    const act = getActionLedgerSnapshot().actionsById[aid];
    assert.equal(act.status, 'needs_review');

    // Retry MUST be rejected (no regeneration!)
    const retryDenied = await b.retryAction(aid, { invokeTransport: true });
    assert.equal(retryDenied.ok, false);
    assert.equal(genCalls, 1);

    // In-session action bar shows canResaveResult === true
    const itemsBefore = collectVisibleActionItems(h.host.getSnapshot().statData, {
      side: 'user',
      widgetId: WID,
      hostAdapter: h.host,
    });
    assert.equal(itemsBefore.some((it) => it.actionId === aid && it.status === 'needs_review' && it.canResaveResult === true), true);

    // Recover save -> manual idempotent resave succeeds with ZERO extra generation!
    allowPostSave = true;
    const resaveRes = await b.resolveActionReview(aid, { resolution: 'resave_result' });
    assert.equal(resaveRes.ok, true);
    assert.equal(genCalls, 1);
    const stAfterResave = h.host.getL2WidgetState(WID);
    assert.equal((stAfterResave.messages || []).some((m) => m.text === '待重存的原回包'), true);
    assert.equal(Boolean(stAfterResave.awaitingReply), false);
    assert.equal(b.getPendingActions().length, 0);
  } finally {
    h.dispose();
  }
});

test('V3-Reg-13: 刷新重开后无内存原回包仅可核对（不可重存/不可重生成），且 W02 awaitingReply 与动作栏一致解除等待', async () => {
  const persistedBucket = {
    version: 1,
    messages: [{ id: 'msg_cold_1', type: 'text', text: '刷新前发出的消息', isSelf: true }],
    awaitingReply: true,
    awaitingSince: Date.now() - 5000,
    v2: {
      version: 2,
      rev: 1,
      lastOpId: 'enqueue-imm::xiuzhen-chat-group::1::1',
      actionLedger: {
        version: 2,
        chatId: 'cold-reopen-chat',
        widgetId: WID,
        active: [
          {
            actionId: 'act_cold_1',
            widgetId: WID,
            chatId: 'cold-reopen-chat',
            messageId: '1',
            swipeId: '0',
            side: 'user',
            targetRef: '',
            feature: '',
            sourceIds: [route211.id],
            kind: 'chat',
            status: 'sending',
            revision: 1,
            attemptCount: 1,
            hasExternalAttempt: true,
            allowedChannel: 'immediate',
            externalWriteRisk: false,
            lastError: '',
          },
        ],
        receipts: [],
      },
    },
  };
  const h = makeHost({ chatId: 'cold-reopen-chat', state: persistedBucket });
  try {
    let genCalls = 0;
    h.win.TavernHelper = {
      async generateRaw() {
        genCalls += 1;
        return '<MysticEyeData>{"l2Widgets":{}}</MysticEyeData>';
      },
    };
    const b = createL2WidgetBridge(h.widget, {
      ...h.deps,
      getWidgetState: (wid) => h.host.getL2WidgetState(wid),
      setWidgetState: (wid, patch) => h.host.setL2WidgetState(wid, patch),
      triggerImmediateAction: h.host.triggerImmediateL2Action,
    });

    // Hydrated ledger transitions sending -> needs_review, NEVER queued
    const act = getActionLedgerSnapshot().actionsById.act_cold_1;
    assert.equal(act.status, 'needs_review');

    // W02 bridge projection clears stale awaitingReply so panel and action bar are consistent!
    assert.equal(b.getWidgetState().awaitingReply, false);

    // ActionBar shows needs_review with canResaveResult === false
    const items = collectVisibleActionItems(h.host.getSnapshot().statData, {
      side: 'user',
      widgetId: WID,
      hostAdapter: h.host,
    });
    assert.equal(items.some((it) => it.actionId === 'act_cold_1' && it.status === 'needs_review' && it.canResaveResult === false), true);

    // Manual resave without trusted in-session cache MUST be rejected with reviewOnly: true, zero generation
    const resaveDenied = await b.resaveUnconfirmedResult('act_cold_1');
    assert.equal(resaveDenied.ok, false);
    assert.equal(resaveDenied.reviewOnly, true);
    assert.equal(genCalls, 0);

    // Retry MUST also be rejected with zero generation
    const retryDenied = await b.retryAction('act_cold_1', { invokeTransport: true });
    assert.equal(retryDenied.ok, false);
    assert.equal(genCalls, 0);
  } finally {
    h.dispose();
  }
});

test('V3-Reg-14: Extra API 通道后置保存失败同样转待核对，且切聊天/旧请求迟到拒绝跨聊天写入', async () => {
  const h = makeHost({ chatId: 'extra-and-switch-chat' });
  try {
    let fetchCalls = 0;
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url) => {
      if (String(url).includes('/mock-extra') && String(url).includes('/chat/completions')) {
        fetchCalls += 1;
        return {
          ok: true,
          status: 200,
          async json() {
            return {
              choices: [
                {
                  message: {
                    role: 'assistant',
                    content:
                      '<MysticEyeData>{"l2Widgets":{"xiuzhen-chat-group":{"replies":[{"sender":"丙","text":"独立通道待核对回包","ts":300}]}}}</MysticEyeData>',
                  },
                },
              ],
            };
          },
          async text() {
            return '';
          },
        };
      }
      throw new Error(`unexpected fetch ${url}`);
    };
    try {
      const cfg = h.host.getSettings();
      cfg.extraApi = {
        ...cfg.extraApi,
        enabled: true,
        provider: 'openai',
        baseUrl: 'http://127.0.0.1:9999/mock-extra',
        model: 'fixture-only',
        apiKey: '',
      };

      const notices = [];
      let allowSave = true;
      h.ctx.saveMetadata = async () => {
        if (fetchCalls > 0) return allowSave;
        return true;
      };
      const b = createL2WidgetBridge(h.widget, {
        ...h.deps,
        getOutputMode: () => 'extra-api',
        getWidgetState: (wid) => h.host.getL2WidgetState(wid),
        setWidgetState: (wid, patch) => h.host.setL2WidgetState(wid, patch),
        triggerImmediateAction: h.host.triggerImmediateL2Action,
        notify: (level, msg) => notices.push({ level, msg: String(msg || '') }),
      });

      // 1) Extra API post-transport save failure -> needs_review, no false success
      allowSave = false;
      const res = await b.enqueueAction({ kind: 'chat', text: '独立通道发送测试' }, { immediate: true });
      b.notify('success', '已即时发往诸天聊天群');
      assert.equal(res.ok, false);
      assert.equal(res.needsReview, true);
      assert.equal(fetchCalls, 1);
      assert.equal(notices.some((n) => n.level === 'success'), false);
      assert.equal(notices.some((n) => n.level === 'warning' && n.msg.includes('已发出，回复未保存，请核对')), true);

      // 2) Switch chat before manual resave -> MUST refuse cross-chat write!
      allowSave = true;
      h.ctx.chatId = 'other-chat-id';
      const crossResave = await b.resaveUnconfirmedResult(res.queued.actionId);
      assert.equal(crossResave.ok, false);
      assert.equal((h.host.getL2WidgetState(WID)?.messages || []).some((m) => m.text === '独立通道待核对回包'), false);
    } finally {
      globalThis.fetch = origFetch;
    }
  } finally {
    h.dispose();
  }
});

test('V3-Reg-15: singleton getContext restores saveMetadataDebounced, concurrent resave coalesces once & ActionBar checks swipeId', async () => {
  // Part A: P2-1 singleton SillyTavern.getContext() restoration
  const origST = globalThis.SillyTavern;
  let debouncedCount = 0;
  const singletonCtx = {
    chatId: 'singleton-chat',
    chatMetadata: {},
    saveMetadataDebounced() {
      debouncedCount += 1;
    },
  };
  globalThis.SillyTavern = { getContext: () => singletonCtx };
  try {
    suppressDebouncedMetadataSaveForCurrentTick();
    globalThis.SillyTavern.getContext().saveMetadataDebounced();
    assert.equal(debouncedCount, 0, 'should suppress during current tick');
    await Promise.resolve();
    globalThis.SillyTavern.getContext().saveMetadataDebounced();
    assert.equal(debouncedCount, 1, 'must restore saveMetadataDebounced on singleton ctx after microtask');

    runWithoutDebouncedSave(() => {
      globalThis.SillyTavern.getContext().saveMetadataDebounced();
    });
    assert.equal(debouncedCount, 1, 'should suppress inside runWithoutDebouncedSave');
    globalThis.SillyTavern.getContext().saveMetadataDebounced();
    assert.equal(debouncedCount, 2, 'must restore saveMetadataDebounced on singleton ctx after runWithoutDebouncedSave');
  } finally {
    if (origST === undefined) delete globalThis.SillyTavern;
    else globalThis.SillyTavern = origST;
  }

  // Part B: P2-3 concurrent resave coalescing + P3-2 swipeId visibility
  let genCalls = 0;
  let resaveSaveCalls = 0;
  let allowPostSave = false;
  let inResavePhase = false;
  const h = makeHost({
    chatId: 'v3-reg-15-resave',
    onGenerateRaw: async () => {
      genCalls += 1;
      return '<MysticEyeData>{"l2Widgets":{"xiuzhen-chat-group":{"replies":[{"sender":"剑尊","text":"并发重存幂等回包","ts":300}]}}}</MysticEyeData>';
    },
  });
  try {
    const notices = [];
    h.ctx.saveMetadata = async () => {
      if (inResavePhase) {
        resaveSaveCalls += 1;
        await new Promise((r) => setTimeout(r, 25));
        return true;
      }
      if (genCalls > 0 && !allowPostSave) return false;
      return true;
    };
    const b = createL2WidgetBridge(h.widget, {
      ...h.deps,
      getWidgetState: (wid) => h.host.getL2WidgetState(wid),
      setWidgetState: (wid, patch) => h.host.setL2WidgetState(wid, patch),
      triggerImmediateAction: h.host.triggerImmediateL2Action,
      notify: (level, msg) => notices.push({ level, msg: String(msg || '') }),
    });

    const first = await b.enqueueAction({ kind: 'chat', text: '测试并发重存' }, { immediate: true });
    assert.equal(first.ok, false);
    assert.equal(first.needsReview, true);
    const aid = first.queued.actionId;

    // P3-2: swipeId check on ActionBar & coordinator
    const sameSwipeItems = collectVisibleActionItems(h.host.getSnapshot().statData, {
      side: 'user',
      widgetId: WID,
      hostAdapter: h.host,
    });
    assert.equal(sameSwipeItems.length, 1);
    assert.equal(sameSwipeItems[0].canResaveResult, true);
    assert.equal(
      hasResavableUnconfirmedResult(aid, { widgetId: WID, chatId: 'v3-reg-15-resave', swipeId: '0' }),
      true
    );
    assert.equal(
      hasResavableUnconfirmedResult(aid, { widgetId: WID, chatId: 'v3-reg-15-resave', swipeId: '1' }),
      false,
      'mismatched swipeId must reject resave visibility'
    );

    // P2-3: concurrent double-click resave
    allowPostSave = true;
    inResavePhase = true;
    notices.length = 0;
    const [r1, r2] = await Promise.all([
      b.resaveUnconfirmedResult(aid),
      b.resaveUnconfirmedResult(aid),
    ]);
    assert.equal(r1.ok, true);
    assert.equal(r2.ok, true);
    assert.equal(resaveSaveCalls, 1, 'concurrent double-click must coalesce into a single saveMetadata call');
    assert.equal(genCalls, 1, 'must never regenerate model output');
    assert.equal(
      notices.some((n) => n.level === 'warning' && n.msg.includes('不处于待核对')),
      false,
      'must not emit misleading warning toast on concurrent double-click'
    );
  } finally {
    h.dispose();
  }
});

test('V3-Reg-16 (P0-1): persisted v2.consumedSidecars blocks reload replay, allows distinct identical-text requests & protects legacy saves', async () => {
  const payload = {
    replies: [{ sender: '甲', text: '同文合法回复', ts: 2000 }],
    incomingPacket: { sender: '甲', title: '灵石红包', stone: '下品灵石', qty: 7 },
    incomingTreasure: { sender: '甲', itemName: '鉴宝古玉', itemKind: '器物', costQty: 1 },
  };
  let genCount = 0;
  const h = makeHost({
    chatId: 'p0-1-chat',
    onGenerateRaw: async () => {
      genCount += 1;
      return `<MysticEyeData>${JSON.stringify({ l2Widgets: { [WID]: payload } })}</MysticEyeData>`;
    },
  });
  try {
    const b = createL2WidgetBridge(h.widget, {
      ...h.deps,
      getWidgetState: (wid) => h.host.getL2WidgetState(wid),
      setWidgetState: (wid, patch) => h.host.setL2WidgetState(wid, patch),
      triggerImmediateAction: h.host.triggerImmediateL2Action,
    });
    const r1 = await b.enqueueAction({ kind: 'chat', text: '第一次发言' }, { immediate: true });
    assert.equal(r1.ok, true);
    assert.equal(genCount, 1);
    const st1 = h.host.getL2WidgetState(WID);
    assert.equal(st1.messages.filter((m) => m.packetTitle === '灵石红包').length, 1);
    assert.equal(Array.isArray(st1.v2?.consumedSidecars) && st1.v2.consumedSidecars.length === 1, true);

    // Simulate cold reload (clear in-memory dedupe sets) + passive lazy-widget-hydrated replay of cached sidecar
    const savedMeta = structuredClone(h.ctx.chatMetadata);
    h.dispose();
    const h2 = makeHost({ chatId: 'p0-1-chat', state: savedMeta[L2_WIDGET_METADATA_KEY][WID] });
    try {
      h2.ctx.chatMetadata = structuredClone(savedMeta);
      const replayRes = dispatchL2WidgetsSidecarIngest({
        parsedSidecar: { l2Widgets: { [WID]: payload } },
        statData: h2.host.getSnapshot().statData,
        hostDeps: {
          ...h2.deps,
          getWidgetState: (wid) => h2.host.getL2WidgetState(wid),
          setWidgetState: (wid, patch) => h2.host.setL2WidgetState(wid, patch),
        },
        meta: {
          chatId: 'p0-1-chat',
          messageId: '1',
          swipeId: '0',
          source: 'lazy-widget-hydrated',
        },
      });
      assert.equal(replayRes.skippedDuplicateIds.includes(WID), true, 'passive reload replay must be skipped via v2.consumedSidecars');
      const stAfterReload = h2.host.getL2WidgetState(WID);
      assert.equal(stAfterReload.messages.filter((m) => m.packetTitle === '灵石红包').length, 1);
      assert.equal(stAfterReload.messages.filter((m) => m.text === '同文合法回复').length, 1);

      // Distinct second active request on the SAME floor returning IDENTICAL text must still be accepted!
      h2.win.TavernHelper.generateRaw = async () =>
        `<MysticEyeData>${JSON.stringify({ l2Widgets: { [WID]: { replies: [{ sender: '甲', text: '同文合法回复', ts: 2001 }] } } })}</MysticEyeData>`;
      const b2 = createL2WidgetBridge(h2.widget, {
        ...h2.deps,
        getWidgetState: (wid) => h2.host.getL2WidgetState(wid),
        setWidgetState: (wid, patch) => h2.host.setL2WidgetState(wid, patch),
        triggerImmediateAction: h2.host.triggerImmediateL2Action,
      });
      const r2 = await b2.enqueueAction({ kind: 'chat', text: '第二次合法请求' }, { immediate: true });
      assert.equal(r2.ok, true);
      const stAfterSecond = h2.host.getL2WidgetState(WID);
      assert.equal(
        stAfterSecond.messages.filter((m) => m.text === '同文合法回复').length,
        2,
        'distinct legitimate request with identical text must be preserved'
      );
    } finally {
      h2.dispose();
    }

    // Legacy pre-update save (multi-reply, same-text multi-reply, non-zero swipe, claimed packet & mixed consumedSidecars)
    const legacyMultiPayload = {
      replies: [
        { sender: '甲', text: '同文合法回复', ts: 2000 },
        { sender: '乙', text: '同文合法回复', ts: 2001 },
      ],
      incomingPacket: { sender: '甲', title: '灵石红包', stone: '下品灵石', qty: 7 },
      incomingTreasure: { sender: '甲', itemName: '鉴宝古玉', itemKind: '器物', costQty: 1 },
    };
    const legacyState = {
      version: 1,
      messages: [
        { id: 'ai_rep_1_0_oldtok', sender: '甲', text: '同文合法回复' },
        { id: 'ai_rep_1_1_oldtok', sender: '乙', text: '同文合法回复' },
        { id: 'ai_pkt_1_0_oldtok', sender: '甲', packetTitle: '灵石红包', rewardQty: 7, opened: true },
        { id: 'ai_trs_1_0_oldtok', sender: '甲', itemName: '鉴宝古玉', exchanged: true },
      ],
      v2: {
        version: 2,
        rev: 2,
        lastOpId: 'other-op',
        consumedSidecars: [
          { chatId: 'p0-1-legacy', messageId: '0', swipeId: '0', payloadFingerprint: 'unrelated-newer-entry' },
        ],
      },
    };
    const h3 = makeHost({ chatId: 'p0-1-legacy', state: legacyState });
    try {
      h3.ctx.chat[1].swipe_id = 1;
      for (let openRound = 0; openRound < 2; openRound += 1) {
        const legacyReplay = dispatchL2WidgetsSidecarIngest({
          parsedSidecar: { l2Widgets: { [WID]: legacyMultiPayload } },
          statData: h3.host.getSnapshot().statData,
          hostDeps: {
            ...h3.deps,
            getWidgetState: (wid) => h3.host.getL2WidgetState(wid),
            setWidgetState: (wid, patch) => h3.host.setL2WidgetState(wid, patch),
          },
          meta: {
            chatId: 'p0-1-legacy',
            messageId: '1',
            swipeId: '1',
            source: 'lazy-widget-hydrated',
          },
        });
        assert.equal(legacyReplay.skippedDuplicateIds.includes(WID), true, `legacy reload #${openRound + 1} must be skipped`);
        assert.equal(h3.host.getL2WidgetState(WID).messages.filter((m) => m.packetTitle === '灵石红包').length, 1);
        assert.equal(h3.host.getL2WidgetState(WID).messages.filter((m) => m.text === '同文合法回复').length, 2);
      }
    } finally {
      h3.dispose();
    }

    // Legacy pre-update saves with colon-prefixed string replies, plain string replies (default 荒天帝),
    // and { author, message } object aliases (both with red packet & pure-reply cases)
    const legacyFormatCases = [
      {
        name: 'colon-prefix-with-packet',
        payload: {
          replies: [
            { sender: '甲', text: '第一条', ts: 2000 },
            '乙：第二条',
            '无冒号第三条',
          ],
          incomingPacket: { sender: '甲', title: '灵石红包', stone: '下品灵石', qty: 7 },
          incomingTreasure: { sender: '甲', itemName: '鉴宝古玉', itemKind: '器物', costQty: 1 },
        },
        state: {
          version: 1,
          messages: [
            { id: 'ai_rep_1_0_fmt1', sender: '甲', text: '第一条' },
            { id: 'ai_rep_1_1_fmt1', sender: '乙', text: '第二条' },
            { id: 'ai_rep_1_2_fmt1', sender: '荒天帝', text: '无冒号第三条' },
            { id: 'ai_pkt_1_0_fmt1', sender: '甲', packetTitle: '灵石红包', rewardQty: 7, opened: true },
            { id: 'ai_trs_1_0_fmt1', sender: '甲', itemName: '鉴宝古玉', exchanged: false },
          ],
        },
        expectedReplies: 3,
        expectedPackets: 1,
      },
      {
        name: 'author-message-pure-replies',
        payload: {
          replies: [
            { author: '丙', message: '别名发言一' },
            { author: '丁', message: '别名发言二' },
          ],
        },
        state: {
          version: 1,
          messages: [
            { id: 'ai_rep_1_0_fmt2', sender: '丙', text: '别名发言一' },
            { id: 'ai_rep_1_1_fmt2', sender: '丁', text: '别名发言二' },
          ],
        },
        expectedReplies: 2,
        expectedPackets: 0,
      },
      {
        name: 'whitespace-only-sender-with-packet',
        payload: {
          replies: [
            { sender: '甲', text: '第一条', ts: 2000 },
            { sender: '   ', text: '空格发言人', ts: 2001 },
            '   ：冒号前全空格',
          ],
          incomingPacket: { sender: '甲', title: '灵石红包', stone: '下品灵石', qty: 7 },
          incomingTreasure: { sender: '甲', itemName: '鉴宝古玉', itemKind: '器物', costQty: 1 },
        },
        state: {
          version: 1,
          messages: [
            { id: 'ai_rep_1_0_fmt3', sender: '甲', text: '第一条' },
            { id: 'ai_rep_1_1_fmt3', sender: '', text: '空格发言人' },
            { id: 'ai_rep_1_2_fmt3', sender: '荒天帝', text: '：冒号前全空格' },
            { id: 'ai_pkt_1_0_fmt3', sender: '甲', packetTitle: '灵石红包', rewardQty: 7, opened: true },
            { id: 'ai_trs_1_0_fmt3', sender: '甲', itemName: '鉴宝古玉', exchanged: false },
          ],
        },
        expectedReplies: 3,
        expectedPackets: 1,
      },
    ];
    for (const tc of legacyFormatCases) {
      const h4 = makeHost({ chatId: `p0-1-legacy-${tc.name}`, state: tc.state });
      try {
        for (let openRound = 0; openRound < 2; openRound += 1) {
          const replay = dispatchL2WidgetsSidecarIngest({
            parsedSidecar: { l2Widgets: { [WID]: tc.payload } },
            statData: h4.host.getSnapshot().statData,
            hostDeps: {
              ...h4.deps,
              getWidgetState: (wid) => h4.host.getL2WidgetState(wid),
              setWidgetState: (wid, patch) => h4.host.setL2WidgetState(wid, patch),
            },
            meta: {
              chatId: `p0-1-legacy-${tc.name}`,
              messageId: '1',
              swipeId: '0',
              source: 'lazy-widget-hydrated',
            },
          });
          assert.equal(
            replay.skippedDuplicateIds.includes(WID),
            true,
            `${tc.name} reload #${openRound + 1} must be skipped`
          );
          const curMsgs = h4.host.getL2WidgetState(WID).messages;
          assert.equal(
            curMsgs.filter((m) => String(m.id || '').startsWith('ai_rep_')).length,
            tc.expectedReplies,
            `${tc.name} reload #${openRound + 1} must not duplicate replies`
          );
          assert.equal(
            curMsgs.filter((m) => m.packetTitle === '灵石红包').length,
            tc.expectedPackets,
            `${tc.name} reload #${openRound + 1} must not duplicate red packets`
          );
        }
      } finally {
        h4.dispose();
      }
    }
  } finally {
    h.dispose();
  }
});

test('V3-Reg-17 (P0-2): switching chat mid-save never rolls back into Chat B metadata and suppresses false success toast', async () => {
  for (const mode of ['legacy', 'empty', 'absent', 'newer']) {
    let releaseSave;
    const saveGate = new Promise((r) => {
      releaseSave = r;
    });
    let saveCalls = 0;
    const h = makeHost({
      chatId: 'chat-A',
      state: { version: 1, room: 'only-A', messages: [{ id: 'a1', sender: '甲', text: 'only-in-A' }] },
    });
    try {
      const notices = [];
      const b = createL2WidgetBridge(h.widget, {
        ...h.deps,
        getWidgetState: (wid) => h.host.getL2WidgetState(wid),
        setWidgetState: (wid, patch) => h.host.setL2WidgetState(wid, patch),
        triggerImmediateAction: h.host.triggerImmediateL2Action,
        notify: (level, msg) => notices.push({ level, msg: String(msg || '') }),
      });

      h.ctx.saveMetadata = () => {
        saveCalls += 1;
        return saveCalls === 1 ? saveGate : Promise.resolve(true);
      };
      const pendingSend = b.enqueueAction({ kind: 'chat', text: '甲发出的消息' }, { immediate: true });
      await new Promise((r) => setImmediate(r));
      assert.equal(saveCalls, 1);

      // Switch to Chat B with fresh chatMetadata object while Chat A save is suspended
      const chatBMeta =
        mode === 'absent'
          ? { marker: 'B' }
          : mode === 'empty'
            ? { marker: 'B', [L2_WIDGET_METADATA_KEY]: {} }
            : {
                marker: 'B',
                [L2_WIDGET_METADATA_KEY]: {
                  [WID]: {
                    version: 1,
                    room: 'only-B',
                    messages: [{ id: 'b1', sender: '乙', text: 'only-in-B' }],
                    ...(mode === 'newer' ? { v2: { version: 2, rev: 3, lastOpId: 'other-B-op' } } : {}),
                  },
                },
              };
      const snapBeforeB = structuredClone(chatBMeta);
      h.ctx.chatId = 'chat-B';
      h.ctx.chatMetadata = chatBMeta;
      h.host.getSnapshot();

      releaseSave(true);
      const res = await pendingSend;
      b.notify('success', '已即时发往诸天聊天群');
      // Simulate W02 finally clearing awaitingReply on stale bridge closure
      b.setWidgetState((prev) => ({ ...prev, awaitingReply: false }));

      assert.equal(res.ok, false);
      assert.equal(h.wire.length, 0);
      assert.equal(
        Object.hasOwn(h.ctx.chatMetadata, L2_WIDGET_METADATA_KEY),
        Object.hasOwn(snapBeforeB, L2_WIDGET_METADATA_KEY),
        `Chat B (${mode}) widget metadata key presence must remain untouched`
      );
      assert.deepEqual(
        h.ctx.chatMetadata[L2_WIDGET_METADATA_KEY],
        snapBeforeB[L2_WIDGET_METADATA_KEY],
        `Chat B (${mode}) widget metadata must remain byte-for-byte untouched`
      );
      assert.equal(
        notices.some((n) => n.level === 'success'),
        false,
        `Chat B (${mode}) must never receive false success toast`
      );
    } finally {
      h.dispose();
    }
  }
});

test('V3-Reg-18 (P1-1): main-chat prompt injection strips ALL stale actions across single & dual widgets when context changes mid-save', async () => {
  for (const kind of ['floor', 'swipe', 'chat', 'destroy']) {
    let releaseSave;
    const saveGate = new Promise((r) => {
      releaseSave = r;
    });
    let saveCalls = 0;
    const h = makeHost({ chatId: `p1-1-dual-${kind}` });
    try {
      const w01 = registerL2Widget(W01);
      const b01 = createL2WidgetBridge(w01, h.deps);
      const q2 = await h.bridge.enqueueAction({ kind: 'chat', text: `主聊旧动作-W02-${kind}` }, { immediate: false });
      const q1 = await b01.enqueueAction(
        { id: 'echo_reg18', kind: 'zaohua-resonance', targetCharName: '灵汐', text: `【识海传念·灵汐】主聊旧动作-W01-${kind}` },
        { immediate: false }
      );
      assert.equal(q2.ok, true);
      assert.equal(q1.ok, true);
      const aid2 = q2.queued.actionId;
      const aid1 = q1.queued.actionId;

      // Hold on the SECOND widget's save so widget #1 has ALREADY saved `sending` when context changes!
      h.ctx.saveMetadata = () => {
        saveCalls += 1;
        return saveCalls === 2 ? saveGate : Promise.resolve(true);
      };
      const ev = { chat: [{ role: 'user', content: '测试双组件主聊' }] };
      const p = h.host.injectMainChatPromptsOnReady(ev);
      for (let i = 0; i < 10 && saveCalls < 2; i += 1) {
        await new Promise((r) => setImmediate(r));
      }
      assert.equal(saveCalls, 2);

      if (kind === 'floor') {
        h.ctx.chat.push(structuredClone(h.ctx.chat[1]));
      } else if (kind === 'swipe') {
        h.ctx.chat[1].swipe_id = 1;
      } else if (kind === 'chat') {
        h.ctx.chatId = 'other-chat-p1-1';
      } else if (kind === 'destroy') {
        h.host.destroy();
      }
      if (kind !== 'destroy') h.host.getSnapshot();

      releaseSave(true);
      await p;

      const blob = JSON.stringify(ev.chat);
      assert.equal(blob.includes(aid1), false, `${kind}: stale W01 actionId must not enter ev.chat`);
      assert.equal(blob.includes(`主聊旧动作-W01-${kind}`), false, `${kind}: stale W01 text must not enter ev.chat`);
      assert.equal(blob.includes(aid2), false, `${kind}: stale W02 actionId must not enter ev.chat`);
      assert.equal(blob.includes(`主聊旧动作-W02-${kind}`), false, `${kind}: stale W02 text must not enter ev.chat`);
    } finally {
      h.dispose();
    }
  }

  // Concurrent cancel of first-saved widget while awaiting sibling widget's main-chat confirmation (both enqueue orders)
  for (const order of ['w02-first', 'w01-first']) {
    let releaseSecondSave;
    const secondSaveGate = new Promise((r) => {
      releaseSecondSave = r;
    });
    let saveCalls = 0;
    const h = makeHost({ chatId: `p1-1-cancel-${order}` });
    try {
      const w01 = registerL2Widget(W01);
      const b01 = createL2WidgetBridge(w01, h.deps);
      let qFirst;
      let qSecond;
      let firstWidgetId;
      let secondWidgetId;
      let firstBridge;
      let firstText;
      let secondText;

      if (order === 'w02-first') {
        firstText = `撤销目标-W02-${order}`;
        secondText = `保留目标-W01-${order}`;
        qFirst = await h.bridge.enqueueAction({ kind: 'chat', text: firstText }, { immediate: false });
        qSecond = await b01.enqueueAction(
          { id: `echo_${order}`, kind: 'zaohua-resonance', targetCharName: '灵汐', text: `【识海传念·灵汐】${secondText}` },
          { immediate: false }
        );
        firstWidgetId = WID;
        secondWidgetId = W01.id;
        firstBridge = h.bridge;
      } else {
        firstText = `撤销目标-W01-${order}`;
        secondText = `保留目标-W02-${order}`;
        qFirst = await b01.enqueueAction(
          { id: `echo_${order}`, kind: 'zaohua-resonance', targetCharName: '灵汐', text: `【识海传念·灵汐】${firstText}` },
          { immediate: false }
        );
        qSecond = await h.bridge.enqueueAction({ kind: 'chat', text: secondText }, { immediate: false });
        firstWidgetId = W01.id;
        secondWidgetId = WID;
        firstBridge = b01;
      }
      assert.equal(qFirst.ok, true);
      assert.equal(qSecond.ok, true);
      const firstAid = qFirst.queued.actionId;
      const secondAid = qSecond.queued.actionId;

      // Hold the 2nd widget's save while allowing the 1st widget's save and subsequent cancel save to resolve immediately
      h.ctx.saveMetadata = () => {
        saveCalls += 1;
        return saveCalls === 2 ? secondSaveGate : Promise.resolve(true);
      };
      const ev = { chat: [{ role: 'user', content: `测试撤销竞态-${order}` }] };
      const injectPromise = h.host.injectMainChatPromptsOnReady(ev);
      for (let i = 0; i < 10 && saveCalls < 2; i += 1) {
        await new Promise((r) => setImmediate(r));
      }
      assert.equal(saveCalls, 2);

      // Cancel the first-saved widget while second widget save is suspended
      const cancelRes = await firstBridge.cancelAction(firstAid, 'user-cancelled');
      assert.equal(cancelRes.ok, true, `${order}: cancelAction on first widget must succeed`);
      const firstDiskAfterCancel = h.host.getL2WidgetState(firstWidgetId);
      assert.equal(
        String(firstDiskAfterCancel?.v2?.lastOpId || '').startsWith('cancel::'),
        true,
        `${order}: disk lastOpId must record cancel`
      );
      assert.equal(
        (firstDiskAfterCancel?.v2?.actionLedger?.active || []).some((a) => a.actionId === firstAid),
        false,
        `${order}: cancelled action must be absent from disk active list`
      );

      releaseSecondSave(true);
      await injectPromise;

      const blob = JSON.stringify(ev.chat);
      assert.equal(blob.includes(firstAid), false, `${order}: cancelled widget actionId must NOT enter ev.chat`);
      assert.equal(blob.includes(firstText), false, `${order}: cancelled widget text must NOT enter ev.chat`);
      assert.equal(blob.includes(secondAid), true, `${order}: uncancelled sibling actionId MUST enter ev.chat`);
      assert.equal(blob.includes(secondText), true, `${order}: uncancelled sibling text MUST enter ev.chat`);

      // Verify cancelled widget stays cancelled in BOTH memory and disk, while sibling is sending
      const firstMemPending = firstBridge.getPendingActions().map((a) => a.actionId || a.id);
      assert.equal(firstMemPending.includes(firstAid), false, `${order}: cancelled action must not resurrect in memory`);
      const firstDiskFinal = h.host.getL2WidgetState(firstWidgetId);
      assert.equal(
        String(firstDiskFinal?.v2?.lastOpId || '').startsWith('cancel::'),
        true,
        `${order}: cancelled widget disk lastOpId must remain cancel`
      );
      assert.equal(
        (firstDiskFinal?.v2?.actionLedger?.active || []).some((a) => a.actionId === firstAid),
        false,
        `${order}: cancelled action must not resurrect on disk`
      );
      const secondDiskFinal = h.host.getL2WidgetState(secondWidgetId);
      assert.equal(
        (secondDiskFinal?.v2?.actionLedger?.active || []).some(
          (a) => a.actionId === secondAid && a.status === 'sending'
        ),
        true,
        `${order}: uncancelled sibling must remain sending on disk`
      );
    } finally {
      h.dispose();
    }
  }

  // Swipe invalidation mid-save (direct swipe AND cancel-first-then-swipe, both enqueue orders):
  // disk `sending` records owned by this main-chat confirm MUST be cleaned up so reload has 0 needs_review!
  for (const mode of ['direct-swipe', 'cancel-then-swipe']) {
    for (const order of ['w02-first', 'w01-first']) {
      let releaseSecondSave;
      const secondSaveGate = new Promise((r) => {
        releaseSecondSave = r;
      });
      let saveCalls = 0;
      const chatId = `p1-1-${mode}-${order}`;
      const h = makeHost({ chatId });
      try {
        const w01 = registerL2Widget(W01);
        const b01 = createL2WidgetBridge(w01, h.deps);
        let q1;
        let q2;
        let firstWid;
        let secondWid;
        let firstBridge;
        if (order === 'w02-first') {
          q1 = await h.bridge.enqueueAction({ kind: 'chat', text: `分支清理1-${mode}-${order}` }, { immediate: false });
          q2 = await b01.enqueueAction(
            { id: `sw_${mode}_${order}`, kind: 'zaohua-resonance', targetCharName: '灵汐', text: `【识海传念·灵汐】分支清理2-${mode}-${order}` },
            { immediate: false }
          );
          firstWid = WID;
          secondWid = W01.id;
          firstBridge = h.bridge;
        } else {
          q1 = await b01.enqueueAction(
            { id: `sw_${mode}_${order}`, kind: 'zaohua-resonance', targetCharName: '灵汐', text: `【识海传念·灵汐】分支清理1-${mode}-${order}` },
            { immediate: false }
          );
          q2 = await h.bridge.enqueueAction({ kind: 'chat', text: `分支清理2-${mode}-${order}` }, { immediate: false });
          firstWid = W01.id;
          secondWid = WID;
          firstBridge = b01;
        }
        assert.equal(q1.ok, true);
        assert.equal(q2.ok, true);
        const aid1 = q1.queued.actionId;
        const aid2 = q2.queued.actionId;

        h.ctx.saveMetadata = () => {
          saveCalls += 1;
          return saveCalls === 2 ? secondSaveGate : Promise.resolve(true);
        };
        const ev = { chat: [{ role: 'user', content: `测试分支清理-${mode}-${order}` }] };
        const injectPromise = h.host.injectMainChatPromptsOnReady(ev);
        for (let i = 0; i < 10 && saveCalls < 2; i += 1) {
          await new Promise((r) => setImmediate(r));
        }
        assert.equal(saveCalls, 2);

        if (mode === 'cancel-then-swipe') {
          const cancelRes = await firstBridge.cancelAction(aid1, 'user-cancelled');
          assert.equal(cancelRes.ok, true, `${mode}/${order}: cancel before swipe must succeed`);
        }

        // Switch swipe & trigger snapshot so memory actions become `invalidated` before release!
        h.ctx.chat[1].swipe_id = 1;
        h.host.getSnapshot();

        releaseSecondSave(true);
        await injectPromise;

        const blob = JSON.stringify(ev.chat);
        assert.equal(blob.includes(aid1), false, `${mode}/${order}: aid1 must not enter ev.chat`);
        assert.equal(blob.includes(aid2), false, `${mode}/${order}: aid2 must not enter ev.chat`);

        const firstDisk = h.host.getL2WidgetState(firstWid);
        const secondDisk = h.host.getL2WidgetState(secondWid);
        assert.equal(
          (firstDisk?.v2?.actionLedger?.active || []).length,
          0,
          `${mode}/${order}: first widget disk active must be empty after swipe abort`
        );
        assert.equal(
          (secondDisk?.v2?.actionLedger?.active || []).length,
          0,
          `${mode}/${order}: second widget disk active must be empty after swipe abort`
        );
        if (mode === 'cancel-then-swipe') {
          assert.equal(
            String(firstDisk?.v2?.lastOpId || '').startsWith('cancel::'),
            true,
            `${mode}/${order}: cancelled first widget must keep cancel:: opId on disk`
          );
        } else {
          assert.equal(
            String(firstDisk?.v2?.lastOpId || '').startsWith('main-chat-abort::'),
            true,
            `${mode}/${order}: direct-swipe first widget must record main-chat-abort::`
          );
        }
        assert.equal(
          String(secondDisk?.v2?.lastOpId || '').startsWith('main-chat-abort::'),
          true,
          `${mode}/${order}: second widget must record main-chat-abort::`
        );

        // Cold reload from persisted metadata MUST show 0 needs_review & 0 pending on BOTH widgets!
        const savedMeta = structuredClone(h.ctx.chatMetadata);
        h.dispose();
        const hReload = makeHost({ chatId });
        try {
          hReload.ctx.chat[1].swipe_id = 1;
          hReload.ctx.chatMetadata = structuredClone(savedMeta);
          hReload.host.getSnapshot();
          const w01R = registerL2Widget(W01);
          const b01R = createL2WidgetBridge(w01R, hReload.deps);
          assert.equal(
            hReload.bridge.getPendingActions().length,
            0,
            `${mode}/${order}: reloaded W02 must have 0 pending / needs_review`
          );
          assert.equal(
            b01R.getPendingActions().length,
            0,
            `${mode}/${order}: reloaded W01 must have 0 pending / needs_review`
          );
        } finally {
          hReload.dispose();
        }
      } finally {
        h.dispose();
      }
    }
  }

  // Same-widget two-action (W02 solo, W01 solo) & dual-widget three-action: cancel A then switch swipe
  // mid-save -> B must NOT resurrect after cold reload or enter the next swipe-1 main-chat prompt!
  for (const scenario of ['solo-w02', 'solo-w01', 'dual-w02-pair-plus-w01']) {
    let releaseHold;
    const holdGate = new Promise((r) => {
      releaseHold = r;
    });
    let saveCalls = 0;
    const chatId = `p1-pair-cancel-swipe-${scenario}`;
    const h = makeHost({ chatId });
    try {
      const w01 = registerL2Widget(W01);
      const b01 = createL2WidgetBridge(w01, h.deps);
      let qA;
      let qB;
      let qC = null;
      let pairBridge;
      let pairWid;
      if (scenario === 'solo-w01') {
        pairBridge = b01;
        pairWid = W01.id;
        qA = await b01.enqueueAction(
          { id: 'pair_a', kind: 'zaohua-resonance', targetCharName: '灵汐', text: '【识海传念·灵汐】同组件动作A-W01' },
          { immediate: false }
        );
        qB = await b01.enqueueAction(
          { id: 'pair_b', kind: 'zaohua-resonance', targetCharName: '灵汐', text: '【识海传念·灵汐】同组件动作B-W01' },
          { immediate: false }
        );
      } else {
        pairBridge = h.bridge;
        pairWid = WID;
        qA = await h.bridge.enqueueAction({ kind: 'chat', text: `同组件动作A-${scenario}` }, { immediate: false });
        qB = await h.bridge.enqueueAction({ kind: 'chat', text: `同组件动作B-${scenario}` }, { immediate: false });
        if (scenario === 'dual-w02-pair-plus-w01') {
          qC = await b01.enqueueAction(
            { id: 'pair_c', kind: 'zaohua-resonance', targetCharName: '灵汐', text: '【识海传念·灵汐】兄弟动作C-W01' },
            { immediate: false }
          );
          assert.equal(qC.ok, true);
        }
      }
      assert.equal(qA.ok, true);
      assert.equal(qB.ok, true);
      const aidA = qA.queued.actionId;
      const aidB = qB.queued.actionId;
      const aidC = qC?.queued?.actionId || '';

      const holdOnCall = scenario === 'dual-w02-pair-plus-w01' ? 2 : 1;
      h.ctx.saveMetadata = () => {
        saveCalls += 1;
        return saveCalls === holdOnCall ? holdGate : Promise.resolve(true);
      };
      const ev1 = { chat: [{ role: 'user', content: `首次主聊-${scenario}` }] };
      const injectP = h.host.injectMainChatPromptsOnReady(ev1);
      for (let i = 0; i < 10 && saveCalls < holdOnCall; i += 1) {
        await new Promise((r) => setImmediate(r));
      }
      assert.equal(saveCalls, holdOnCall);

      // Cancel A while save/readback is suspended, then switch to swipe 1
      const cRes = await pairBridge.cancelAction(aidA, 'user-cancelled');
      assert.equal(cRes.ok, true, `${scenario}: cancelAction(A) must succeed`);
      h.ctx.chat[1].swipe_id = 1;
      h.host.getSnapshot();

      releaseHold(true);
      await injectP;

      const blob1 = JSON.stringify(ev1.chat);
      assert.equal(blob1.includes(aidA), false, `${scenario}: A must not enter ev1`);
      assert.equal(blob1.includes(aidB), false, `${scenario}: B must not enter ev1`);
      if (aidC) assert.equal(blob1.includes(aidC), false, `${scenario}: C must not enter ev1`);

      assert.equal(
        (h.host.getL2WidgetState(pairWid)?.v2?.actionLedger?.active || []).length,
        0,
        `${scenario}: pair widget disk active must be empty after cancel+swipe`
      );
      if (aidC) {
        assert.equal(
          (h.host.getL2WidgetState(W01.id)?.v2?.actionLedger?.active || []).length,
          0,
          `${scenario}: sibling widget disk active must be empty after swipe`
        );
      }

      // Cold reload on swipe 1 and trigger a SECOND main-chat prompt ready: B MUST NOT resurrect!
      const savedMeta = structuredClone(h.ctx.chatMetadata);
      h.dispose();
      const hR = makeHost({ chatId });
      try {
        hR.ctx.chat[1].swipe_id = 1;
        hR.ctx.chatMetadata = structuredClone(savedMeta);
        hR.host.getSnapshot();
        const w01R = registerL2Widget(W01);
        const b01R = createL2WidgetBridge(w01R, hR.deps);
        assert.equal(hR.bridge.getPendingActions().length, 0, `${scenario}: W02 reloaded pending must be 0`);
        assert.equal(b01R.getPendingActions().length, 0, `${scenario}: W01 reloaded pending must be 0`);

        const ev2 = { chat: [{ role: 'user', content: `重开后新分支主聊-${scenario}` }] };
        await hR.host.injectMainChatPromptsOnReady(ev2);
        const blob2 = JSON.stringify(ev2.chat);
        assert.equal(blob2.includes(aidA), false, `${scenario}: A must not appear after reload`);
        assert.equal(blob2.includes(aidB), false, `${scenario}: B must not resurrect into swipe-1 prompt`);
        if (aidC) assert.equal(blob2.includes(aidC), false, `${scenario}: C must not appear after reload`);
      } finally {
        hR.dispose();
      }
    } finally {
      h.dispose();
    }
  }
});

test('V3-Reg-19 (P1-2): group new session readback uses actual chatId as body.id and validates group membership', async () => {
  const origFetch = globalThis.fetch;
  const origLoc = globalThis.location;
  const requests = [];
  const groupId = 'grp_1001';
  const newChatId = 'grp_chat_uuid_2002';
  const h = makeHost({ chatId: newChatId });
  try {
    h.ctx.groupId = groupId;
    h.ctx.groups = [{ id: groupId, chat_id: newChatId, chats: [groupId, newChatId] }];
    h.ctx.getRequestHeaders = () => ({ 'Content-Type': 'application/json' });
    h.ctx.saveMetadata = async () => undefined; // Real ST saveMetadata returns undefined!
    Object.defineProperty(globalThis, 'location', { value: { origin: 'http://127.0.0.1:8012' }, configurable: true });
    globalThis.fetch = async (url, init) => {
      const body = JSON.parse(String(init?.body || '{}'));
      requests.push({ url: String(url), body });
      if (String(url) === '/api/chats/group/get' && body.id === newChatId) {
        return {
          ok: true,
          status: 200,
          json: async () => [{ chat_metadata: structuredClone(h.ctx.chatMetadata) }],
        };
      }
      return { ok: true, status: 200, json: async () => [{ chat_metadata: {} }] };
    };

    const res = await h.bridge.enqueueAction({ kind: 'chat', text: '群组新会话传讯' }, { immediate: false });
    assert.equal(res.ok, true, 'group new session must succeed when readback uses body.id === chatId');
    assert.equal(
      requests.some((r) => r.url === '/api/chats/group/get' && r.body.id === newChatId),
      true,
      'must query /api/chats/group/get with id === actual chatId'
    );
  } finally {
    globalThis.fetch = origFetch;
    if (origLoc === undefined) delete globalThis.location;
    else Object.defineProperty(globalThis, 'location', { value: origLoc, configurable: true });
    h.dispose();
  }
});

test('V3-Reg-20 (P1-3): interleaved dual-host enqueue preserves both hosts pending items across same & different chatIds', async () => {
  for (const sameChat of [true, false]) {
    let releaseA;
    const gateA = new Promise((r) => {
      releaseA = r;
    });
    let callsA = 0;
    const hA = makeHost({ chatId: 'dual-chat-A' });
    const hB = makeHost({
      alongside: true,
      chatId: sameChat ? 'dual-chat-A' : 'dual-chat-B',
    });
    try {
      hA.ctx.saveMetadata = () => {
        callsA += 1;
        return callsA === 1 ? gateA : Promise.resolve(true);
      };
      const pA = hA.bridge.enqueueAction({ kind: 'chat', text: '甲延迟入队' }, { immediate: false });
      await new Promise((r) => setImmediate(r));
      assert.equal(callsA, 1);

      const rB1 = await hB.bridge.enqueueAction({ kind: 'chat', text: '乙首条入队' }, { immediate: false });
      assert.equal(rB1.ok, true);
      const idB1 = rB1.queued.actionId;

      releaseA(true);
      const rA = await pA;
      assert.equal(rA.ok, true);
      assert.equal(hA.bridge.getPendingActions().length, 1);
      assert.equal(hB.bridge.getPendingActions().length, 1, `sameChat=${sameChat}: Host B pending must survive Host A completion`);

      const rB2 = await hB.bridge.enqueueAction({ kind: 'chat', text: '乙追加第二条' }, { immediate: false });
      assert.equal(rB2.ok, true);
      const bHot = hB.bridge.getPendingActions().map((a) => a.actionId || a.id);
      const bDisk = (hB.host.getL2WidgetState(WID)?.v2?.actionLedger?.active || []).map((a) => a.actionId);
      assert.equal(bHot.includes(idB1) && bHot.includes(rB2.queued.actionId), true, 'Host B hot queue must keep both items');
      assert.equal(bDisk.includes(idB1) && bDisk.includes(rB2.queued.actionId), true, 'Host B disk queue must keep both items');
      assert.equal(hA.bridge.getPendingActions().length, 1, 'Host A must still only see its own item');
    } finally {
      hB.dispose();
      hA.dispose();
    }
  }
});

function actionProbe(h, widget) {
  const bridge = createL2WidgetBridge(widget === W02 ? h.widget : registerL2Widget(widget), h.deps);
  return {
    bridge,
    active: () => h.host.getL2WidgetState(widget.id)?.v2?.actionLedger?.active || [],
    async enqueue(text) {
      const record = widget === W02
        ? { kind: 'chat', text }
        : { id: text, kind: 'zaohua-resonance', targetCharName: '灵汐', text: '【识海传念·灵汐】' + text };
      const result = await bridge.enqueueAction(record, { immediate: false });
      assert.equal(result.ok, true, result.reason);
      return result.queued.actionId;
    },
  };
}

async function readyPrompt(h) {
  const event = { chat: [{ role: 'user', content: '继续' }] };
  await h.host.injectMainChatPromptsOnReady(event);
  return JSON.stringify(event.chat);
}

// Hold the first metadata acknowledgement, not a timer. A later cancel can finish independently.
async function whilePromptSaving(h, change) {
  const held = Promise.withResolvers();
  const release = Promise.withResolvers();
  let saveCalls = 0;
  h.ctx.saveMetadata = () => {
    if (++saveCalls !== 1) return Promise.resolve(true);
    held.resolve();
    return release.promise;
  };
  const prompt = readyPrompt(h);
  try {
    await Promise.race([held.promise, prompt.then(() => assert.fail('主聊未等待保存确认'))]);
    await change();
  } finally {
    release.resolve(true);
  }
  return prompt;
}

function reopenHost(h) {
  const { chatId, chat, chatMetadata } = structuredClone({
    chatId: h.ctx.chatId, chat: h.ctx.chat, chatMetadata: h.ctx.chatMetadata,
  });
  h.dispose();
  return makeHost({ chatId, chat, chatMetadata });
}

for (const widget of [W01, W02]) {
  test(`V3-Reg-21: ${widget.id} 中止新批次只移除该批，保留上一轮未确认记录并禁止重发`, async () => {
    for (const cancel of [true, false]) {
      let h = makeHost();
      try {
        const q = actionProbe(h, widget);
        const x = await q.enqueue('上轮动作');
        assert.ok((await readyPrompt(h)).includes(x));
        const a = await q.enqueue('本轮第一条');
        const b = await q.enqueue('本轮第二条');
        let prior;
        const body = await whilePromptSaving(h, async () => {
          assert.deepEqual(q.active().map(r => r.status), ['sending', 'sending', 'sending']);
          if (cancel) assert.ok((await q.bridge.cancelAction(a)).ok);
          prior = structuredClone(q.active().find(r => r.actionId === x));
          assert.ok(prior.hasExternalAttempt);
          h.ctx.chat[1].swipe_id = 1;
          h.host.getSnapshot();
        });
        for (const id of [x, a, b]) assert.ok(!body.includes(id));
        const visible = collectVisibleActionItems(h.host.getSnapshot().statData, { widgetId: widget.id });
        assert.deepEqual(visible.map(r => [r.actionId, r.status]), [[x, 'needs_review']]);
        assert.deepEqual(q.active(), [prior], '清理不得覆盖上一轮的存档或引入待发记录');
        h = reopenHost(h);
        const reopened = actionProbe(h, widget);
        const pending = reopened.bridge.getPendingActions();
        assert.deepEqual(pending.map(r => [r.actionId, r.status]), [[x, 'needs_review']]);
        const next = await readyPrompt(h);
        for (const id of [x, a, b]) assert.ok(!next.includes(id));
      } finally {
        h.dispose();
      }
    }
  });

  test(`V3-Reg-22: ${widget.id} 跨楼恢复核对来源分支，保留来源未变的积压`, async () => {
    for (const start of [0, 1]) {
      for (const changed of [true, false]) {
        let h = makeHost();
        try {
          h.ctx.chat[1].swipe_id = start;
          h.host.getSnapshot();
          const q = actionProbe(h, widget);
          const id = await q.enqueue('跨楼待办');
          assert.equal(q.active()[0].swipeId, String(start));
          if (changed) h.ctx.chat[1].swipe_id = 1 - start;
          // Latest swipe matches the saved one only in the stale case.
          h.ctx.chat.push({ ...h.makeMsg(2), swipe_id: changed ? start : 1 - start });
          h = reopenHost(h);
          const reopened = actionProbe(h, widget);
          assert.deepEqual(reopened.bridge.getPendingActions().map(r => r.actionId), changed ? [] : [id]);
          assert.equal((await readyPrompt(h)).includes(id), !changed);
          assert.equal(reopened.active().some(r => r.actionId === id && r.status === 'sending'), !changed);
        } finally {
          h.dispose();
        }
      }
    }
  });
}

test('V3-Reg-23: 新分支先入队 C，再完成旧批次的中止，上一轮 X 仍可核对，只有 C 可发', async () => {
  let h = makeHost();
  try {
    const q = actionProbe(h, W02);
    const x = await q.enqueue('上轮待确认');
    assert.ok((await readyPrompt(h)).includes(x));
    const a = await q.enqueue('本轮撤销');
    const b = await q.enqueue('旧分支');
    let c;
    const body = await whilePromptSaving(h, async () => {
      assert.ok((await q.bridge.cancelAction(a)).ok);
      h.ctx.chat[1].swipe_id = 1;
      h.host.getSnapshot();
      c = await actionProbe(h, W02).enqueue('新分支');
    });
    for (const id of [a, b, c, x]) assert.ok(!body.includes(id));
    assert.deepEqual(q.active().map(r => r.actionId), [x, c]);
    h = reopenHost(h);
    assert.deepEqual(h.bridge.getPendingActions().map(r => [r.actionId, r.status]), [[x, 'needs_review'], [c, 'queued']]);
    const next = await readyPrompt(h);
    assert.ok(next.includes(c));
    for (const id of [x, a, b]) assert.ok(!next.includes(id));
  } finally {
    h.dispose();
  }
});

test('V3-Reg-24: 跨楼动作在编译前或保存期间失去来源分支，不得进入主聊或重开后复活', async () => {
  for (const when of ['before', 'during', 'missing']) {
    let h = makeHost();
    try {
      const q = actionProbe(h, W02);
      const id = await q.enqueue('未过期时曾经可见');
      h.ctx.chat.push(h.makeMsg(2));
      h.host.getSnapshot();
      const change = () => {
        if (when === 'missing') h.ctx.chat[1] = null;
        else h.ctx.chat[1].swipe_id = 1;
      };
      if (when !== 'during') change();
      const body = await (when === 'during' ? whilePromptSaving(h, change) : readyPrompt(h));
      assert.ok(!body.includes(id), when);
      assert.ok(!q.active().some(r => r.actionId === id && r.status === 'sending'));
      h = reopenHost(h);
      assert.ok(!h.bridge.getPendingActions().some(r => r.actionId === id));
      assert.ok(!(await readyPrompt(h)).includes(id));
    } finally {
      h.dispose();
    }
  }
});

test('V3-Reg-25: 中止时保留宿主独立写入的活动项与回执，不覆盖同组件其他操作', async () => {
  const h = makeHost();
  try {
    const q = actionProbe(h, W02);
    const a = await q.enqueue('撤销');
    const b = await q.enqueue('中止');
    let other, receipt;
    await whilePromptSaving(h, async () => {
      assert.ok((await q.bridge.cancelAction(a)).ok);
      h.ctx.chat[1].swipe_id = 1;
      h.host.getSnapshot();
      // Another writer committed after cancellation. These records exist only on the host.
      const v2 = h.ctx.chatMetadata[L2_WIDGET_METADATA_KEY][WID].v2;
      assert.equal(v2.actionLedger.active[0].actionId, b);
      other = { ...v2.actionLedger.active[0], actionId: 'other-batch', swipeId: '1' };
      receipt = { actionId: 'prior-receipt', requestId: 'settled', floor: '0' };
      v2.actionLedger.active.push(other);
      v2.actionLedger.receipts.push(receipt);
      v2.rev++;
      v2.lastOpId = 'enqueue::independent';
    });
    assert.deepEqual(q.active(), [other]);
    assert.deepEqual(h.host.getL2WidgetState(WID).v2.actionLedger.receipts, [receipt]);
  } finally {
    h.dispose();
  }
});

test('V3-Reg-26: 原主聊回包在换分支后不可认领，人工核对后不再恢复', async () => {
  let h = makeHost();
  try {
    const q = actionProbe(h, W02);
    const id = await q.enqueue('上轮待确认');
    assert.ok((await readyPrompt(h)).includes(id));
    const requestId = getActionLedgerSnapshot().actionsById[id].activeRequestId;
    h.ctx.chat[1].swipe_id = 1;
    h.host.getSnapshot();
    h.ctx.chat.push(h.makeMsg(2));
    dispatchL2WidgetsSidecarIngest({
      parsedSidecar: { l2Widgets: { [WID]: { replies: [{ sender: '青莲', text: '旧分支回包' }] } } },
      meta: { chatId: h.ctx.chatId, messageId: '2', swipeId: '0', requestId },
      statData: h.host.getSnapshot().statData,
      hostDeps: h.deps,
    });
    assert.equal(getActionLedgerSnapshot().actionsById[id].status, 'needs_review');
    const current = actionProbe(h, W02);
    assert.ok((await current.bridge.resolveActionReview(id, { resolution: 'discard' })).ok);
    assert.deepEqual(current.active(), []);
    h = reopenHost(h);
    assert.deepEqual(h.bridge.getPendingActions(), []);
    assert.ok(!(await readyPrompt(h)).includes(id));
  } finally {
    h.dispose();
  }
});
