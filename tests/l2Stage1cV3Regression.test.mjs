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
import { clearWidgetRollbackFrozen } from '../modules/l2FloorRollback.js';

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
