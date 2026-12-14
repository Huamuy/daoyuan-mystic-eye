/**
 * Dedicated Stage 1C Rework Regression Suite (F01–F11).
 * Mirrors end-to-end host adapter, real bundled 01–04 widgets, cold reload,
 * floor rollback + receipt invalidation, and W02 21st-item overflow rollback.
 */
import assert from 'node:assert/strict';
import test, { afterEach, beforeEach } from 'node:test';
import { createStHostAdapter } from '../core/stHostAdapter.js';
import * as R from '../modules/l2WidgetRegistry.js';
import * as P from '../modules/l2StatePersistence.js';
import { bindL2ActionStatusBar } from '../modules/l2ActionBar.js';
import { HUD_LAYOUT_CSS } from '../modules/hudLayoutStyles.js';
import { FORTUNE_ROUTES as rows } from '../modules/fortuneRoutes.js';
import { snapshotAccess, eligibleTargets } from '../modules/fortuneSession.js';
import chatWidget from '../modules/l2Widgets/xiuzhen-chat-group.js';
import scanWidget from '../modules/l2Widgets/daoqu-yudie.js';

const inv = (...ids) =>
  Object.fromEntries(ids.map((i) => [rows[i].name, { id: rows[i].id, 效果: rows[i].cardText, 使用状态: '常驻' }]));

function makeActor() {
  return {
    世界: { 当前地点: '测试', 当前时间: '当日' },
    主角: { 姓名: '云', 性别: '女', 年龄: 27, 境界: '金丹期', 灵力: 70, 气运: inv(325, 353, 381, 457, 211) },
    人物: { 甲: { 性别: '女', 年龄: 26 }, 乙: { 性别: '女', 年龄: 27 } },
  };
}

function makeMsg(stat, n = 0) {
  return { mes: `测试 #${n}`, swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] };
}

function createSyntheticHost() {
  const stat = makeActor();
  const ctx = {
    chatId: 'rework-chat',
    name2: '《道渊》v5.6',
    extensionSettings: {},
    chatMetadata: {},
    chat: [{ mes: '开局' }, makeMsg(stat, 1)],
    saveMetadata: async () => true,
  };
  let mvuWrites = 0;
  const win = {
    SillyTavern: { getContext: () => ctx },
    Mvu: {
      getMvuData: (s) => ctx.chat[s.message_id]?.variables?.[0],
      async replaceMvuData(next, scope) {
        mvuWrites += 1;
        const idx = scope?.message_id === 'latest' ? ctx.chat.length - 1 : Number(scope?.message_id ?? ctx.chat.length - 1);
        if (ctx.chat[idx]) ctx.chat[idx].variables = [structuredClone(next)];
      },
    },
  };
  const adapter = createStHostAdapter({ win, lazyManifestOverride: [] });
  const deps = {
    side: 'user',
    getStatData: () => adapter.getSnapshot().statData,
    getWidgetState: adapter.getL2WidgetState,
    setWidgetState: adapter.setL2WidgetState,
    mutateStatData: adapter.mutateStatDataSafeViaMvu,
    triggerImmediateAction: adapter.triggerImmediateL2Action,
    notify() {},
  };
  return {
    ctx,
    stat,
    adapter,
    deps,
    bridge: (w, overrides = {}) => R.createL2WidgetBridge(w, { ...deps, ...overrides }),
    writes: () => mvuWrites,
  };
}

beforeEach(() => {
  R.clearL2Widgets();
});

afterEach(() => {
  R.clearL2Widgets();
});

test('F03+F04 st-floor end-to-end: floor 2 settlement deducts MP & saves receipt, MESSAGE_DELETED restores counter=1 & prunes receipt', async () => {
  const h = createSyntheticHost();
  try {
    const w = R.registerL2Widget(chatWidget);
    // Floor 1: counter = 1
    assert.equal((await h.bridge(w).commitWidgetState({ opId: 'f1', update: (v) => ({ ...v, counter: 1 }) })).ok, true);
    // Floor 2: counter = 2, MP starts at 70 -> deduct 1 via settleAction -> 69
    h.ctx.chat.push(makeMsg(h.stat, 2));
    h.adapter.getSnapshot();
    const b2 = h.bridge(w);
    assert.equal((await b2.commitWidgetState({ opId: 'f2', update: (v) => ({ ...v, counter: 2 }) })).ok, true);
    const enq = await b2.enqueueAction({ kind: 'chat.send', text: '扣灵力测试' });
    const aid = enq.queued.actionId;
    const att = R.beginWidgetAttempt({ chatId: 'rework-chat', widgetId: w.id, actionIds: [aid], channel: 'extra-api', originFloor: 2, expectedReplyFloor: 2 });
    const settle = await b2.settleAction({
      actionId: aid,
      requestId: att.attempt.requestId,
      sourceIds: [rows[211].id],
      ruleDefined: true,
      checkBalance: (s) => s.主角.灵力 >= 1,
      applyResourceWrite: () => b2.mutateStatData((draft) => { draft.主角.灵力 -= 1; }),
      verifyResourceReadback: (s) => s.主角.灵力 === 69,
    });
    assert.equal(settle.ok, true);
    assert.equal(settle.settled, true);
    assert.equal(h.adapter.getSnapshot().statData.主角.灵力, 69);
    assert.ok(R.getWidgetActionReceipt(aid));
    assert.equal(h.adapter.getL2WidgetState(w.id).v2.actionLedger.receipts.length, 1);

    // Delete floor 2 -> MVU returns to floor 1 (70), private counter rolls back to 1, receipt pruned
    h.ctx.chat.pop();
    const rb = h.adapter.handleFloorRollback({ chatId: 'rework-chat', messageId: 2, reason: 'delete' });
    assert.notEqual(rb.readonly, true);
    assert.equal(h.adapter.getSnapshot().statData.主角.灵力, 70);
    assert.equal(h.adapter.getL2WidgetState(w.id).v2.counter, 1);
    assert.equal(h.adapter.getL2WidgetState(w.id).v2.actionLedger.receipts.length, 0);
    assert.equal(R.getWidgetActionReceipt(aid), null);
  } finally {
    h.adapter.destroy();
  }
});

test('F03 cold reload: confirmed business receipt from settleAction persists and hydrates in a fresh registry module', async () => {
  const h = createSyntheticHost();
  try {
    const w = R.registerL2Widget(chatWidget);
    const b = h.bridge(w);
    const enq = await b.enqueueAction({ kind: 'chat.send', text: '持久回执测试' });
    const aid = enq.queued.actionId;
    const att = R.beginWidgetAttempt({ chatId: 'rework-chat', widgetId: w.id, actionIds: [aid], channel: 'extra-api', originFloor: 1, expectedReplyFloor: 1 });
    const settle = await b.settleAction({
      actionId: aid,
      requestId: att.attempt.requestId,
      sourceIds: [rows[211].id],
      ruleDefined: true,
      checkBalance: (s) => s.主角.灵力 >= 1,
      applyResourceWrite: () => b.mutateStatData((draft) => { draft.主角.灵力 -= 1; }),
      verifyResourceReadback: (s) => s.主角.灵力 === 69,
    });
    assert.equal(settle.settled, true);

    const fresh = await import('../modules/l2WidgetRegistry.js?rework-cold-reload');
    try {
      const w2 = fresh.registerL2Widget(chatWidget);
      fresh.createL2WidgetBridge(w2, h.deps).getPendingActions();
      assert.ok(fresh.getWidgetActionReceipt(aid));
    } finally {
      fresh.clearL2Widgets();
    }
  } finally {
    h.adapter.destroy();
  }
});

test('F09 W02 21st overflow rolls back optimistic message & floorSnapshots without modifying bundled widget source', async () => {
  const h = createSyntheticHost();
  try {
    const w = R.registerL2Widget(chatWidget);
    const b = h.bridge(w);
    for (let i = 0; i < 20; i += 1) {
      b.setWidgetState((prev) => ({
        ...prev,
        messages: [...(prev.messages || []), { id: `m_${i}`, text: `msg ${i}` }],
      }));
      assert.equal((await b.enqueueAction({ kind: 'chat', text: `发言 ${i}` })).ok, true);
    }
    assert.equal(h.adapter.getL2WidgetState(w.id).messages.length, 20);

    // Simulate W02 handleSendMessage on full queue: appendMessage -> recordPendingRefund -> enqueueAction (overflow!)
    b.setWidgetState((prev) => ({
      ...prev,
      messages: [...(prev.messages || []), { id: 'm_21', text: '第21条' }],
    }));
    b.setWidgetState((prev) => ({
      ...prev,
      floorSnapshots: { ...(prev.floorSnapshots || {}), 'rework-chat::1': [{ messageIdsAdded: ['m_21'] }] },
    }));
    const over = await b.enqueueAction({ kind: 'chat', text: '第21条' });
    assert.equal(over.ok, false);
    assert.equal(over.overflow, true);
    assert.equal(h.adapter.getL2WidgetState(w.id).messages.length, 20);
    assert.equal(h.adapter.getL2WidgetState(w.id).floorSnapshots?.['rework-chat::1'], undefined);
  } finally {
    h.adapter.destroy();
  }
});

test('F11 live action bar auto-renders on enqueueAction without forced refresh and bounds max-height/overflow-y', async () => {
  const h = createSyntheticHost();
  try {
    const w = R.registerL2Widget(chatWidget);
    const b = h.bridge(w);

    class MiniEl {
      constructor(tag) {
        this.tagName = tag.toUpperCase();
        this.className = '';
        this.textContent = '';
        this.children = [];
        this.attributes = {};
        this.dataset = {};
        this.listeners = {};
        this.scrollTop = 0;
      }
      appendChild(c) { this.children.push(c); return c; }
      prepend(c) { this.children.unshift(c); return c; }
      remove() {}
      querySelector(sel) {
        if (sel.includes('nyp-l2-actionbar')) return this.children.find((c) => c.className.includes('nyp-l2-actionbar')) || null;
        return null;
      }
      querySelectorAll(sel) {
        if (sel.includes('nyp-l2-actionbar')) {
          const hits = this.children.filter((c) => c.className.includes('nyp-l2-actionbar'));
          return hits.map((el) => ({
            remove: () => {
              const i = this.children.indexOf(el);
              if (i >= 0) this.children.splice(i, 1);
            },
          }));
        }
        return [];
      }
      setAttribute(k, v) { this.attributes[k] = String(v); }
      addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
      findAll(pred, acc = []) {
        if (pred(this)) acc.push(this);
        for (const c of this.children) c.findAll(pred, acc);
        return acc;
      }
    }
    const doc = { createElement: (t) => new MiniEl(t) };
    const pane = doc.createElement('div');
    pane.ownerDocument = doc;
    const ctrl = new AbortController();

    // Bind while queue is empty -> 0 bars rendered
    bindL2ActionStatusBar(pane, 'right', { snap: h.adapter.getSnapshot(), hostAdapter: h.adapter }, ctrl.signal);
    assert.equal(pane.findAll((n) => n.className === 'nyp-l2-actionbar').length, 0);

    // Enqueue 1 action WITHOUT calling hud.refresh -> action bar MUST appear immediately!
    await b.enqueueAction({ kind: 'chat', text: '即时可见待办' });
    assert.equal(pane.findAll((n) => n.className === 'nyp-l2-actionbar').length, 1);
    assert.equal(pane.findAll((n) => n.className.includes('nyp-l2-action-row')).length, 1);

    // Destroy via AbortSignal -> subsequent enqueue MUST NOT leak updates to detached pane
    ctrl.abort();
    await b.enqueueAction({ kind: 'chat', text: '卸载后不更新' });
    assert.equal(pane.findAll((n) => n.className.includes('nyp-l2-action-row')).length, 1);

    // CSS bounds actionbar height & enables independent vertical scrolling
    const c1Block = HUD_LAYOUT_CSS.slice(HUD_LAYOUT_CSS.indexOf('/* Stage 1C:'));
    assert.ok(c1Block.includes('max-height:'));
    assert.ok(c1Block.includes('overflow-y: auto;'));
  } finally {
    h.adapter.destroy();
  }
});

test('P1-Gate: syncDurableActionLedger preserves legacy preMigrationBackup and honors persisted rollbackReadonly', async () => {
  const w = R.registerL2Widget(chatWidget);
  const h = createSyntheticHost();
  try {
    // 1) Legacy pre-v2 save -> immediate enqueue triggers syncDurableActionLedger -> commitVersionedWidgetState must still keep preMigrationBackup.raw!
    const legacyRaw = { version: 1, legacyRoom: '玄天宗旧群', unread: 3 };
    h.adapter.setL2WidgetState(w.id, () => structuredClone(legacyRaw));
    const b = R.createL2WidgetBridge(w, {
      ...h.deps,
      side: 'user',
      actualSide: 'user',
      triggerImmediateAction: async () => ({ ok: false, error: 'simulated-500' }),
    });
    await b.enqueueAction({ kind: 'chat.send', text: '旧档首次入队', immediate: true }, { immediate: true });
    const afterLedgerSync = h.adapter.getL2WidgetState(w.id);
    assert.ok(afterLedgerSync.v2?.preMigrationBackup, 'syncDurableActionLedger must create preMigrationBackup on legacy save');
    assert.deepEqual(afterLedgerSync.v2.preMigrationBackup.raw, legacyRaw);

    const commit = await b.commitWidgetState({
      opId: 'p1-after-sync',
      update: (v2) => ({ ...v2, customKey: 'after-commit' }),
    });
    assert.equal(commit.ok, true);
    assert.deepEqual(
      h.adapter.getL2WidgetState(w.id).v2.preMigrationBackup.raw,
      legacyRaw,
      'preMigrationBackup.raw must remain intact after subsequent commitVersionedWidgetState'
    );

    // 2) Cold-reloaded save with persisted v2.rollbackReadonly === true -> syncDurableActionLedger must refuse to overwrite
    const frozenSnapshot = {
      version: 1,
      legacyRoom: '冻结群',
      v2: {
        version: 2,
        rev: 5,
        rollbackReadonly: true,
        actionLedger: { active: [], receipts: [{ actionId: 'keep_me' }] },
      },
    };
    h.adapter.setL2WidgetState(w.id, () => structuredClone(frozenSnapshot));
    const bFrozen = R.createL2WidgetBridge(w, {
      ...h.deps,
      side: 'user',
      actualSide: 'user',
      triggerImmediateAction: async () => ({ ok: false, error: 'frozen-test' }),
    });
    await bFrozen.enqueueAction({ kind: 'chat.send', text: '冻结后尝试写盘', immediate: true }, { immediate: true });
    assert.deepEqual(
      h.adapter.getL2WidgetState(w.id).v2.actionLedger,
      frozenSnapshot.v2.actionLedger,
      'persisted rollbackReadonly === true must block syncDurableActionLedger writes'
    );
  } finally {
    h.adapter.destroy();
  }
});
