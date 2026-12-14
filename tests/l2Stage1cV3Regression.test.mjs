import test from 'node:test';
import assert from 'node:assert/strict';
import { createStHostAdapter } from '../core/stHostAdapter.js';
import { FORTUNE_ROUTES } from '../modules/fortuneRoutes.js';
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
import { getHostByStatData, isHostDestroyedForStore } from '../modules/l2HostStoreCoordinator.js';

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
    chatMetadata: { [L2_WIDGET_METADATA_KEY]: { [WID]: structuredClone(opts.state || { version: 1, room: '测试' }) } },
    chat: [{ mes: '开局' }, makeMsg(1)],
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
    const oldSessionId = Object.values(getActionLedgerSnapshot().actionsById || {}).length ? h1.host.getSnapshot().statData : null;
    assert.ok(oldSessionId);
    h1.host.destroy();
    assert.equal(isHostDestroyedForStore(null, oldSessionId), true);
  } finally {
    h2.dispose();
    h1.dispose();
  }
});
