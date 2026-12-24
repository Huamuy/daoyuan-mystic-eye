import test from 'node:test';
import assert from 'node:assert/strict';
import { createStHostAdapter } from '../core/stHostAdapter.js';
import * as R from '../modules/l2WidgetRegistry.js';
import { rollbackPersistedWidgetsInChat } from '../modules/l2FloorRollback.js';
import widget from '../modules/l2Widgets/tianming-zaohua-tai.js';

const WIDGET_ID = widget.id;
const META_KEY = R.L2_WIDGET_METADATA_KEY;

function makeLingxiNpc() {
  return {
    性别: '女', 头衔: '本命器灵', 境界: '化神期（DC:97）', 好感: 65, 关系阶段: '本命器灵',
    生命: 100, 灵力: 100, 修为: 0, 道心: 90, 性格: '护短', 描述: '主角识海本命器灵灵汐',
  };
}

function makeLingxiJade() {
  return { 性别: '女', 境界: '化神期（DC:97）', 关系: '本命器灵', 好感度: 65, 历史记录: {} };
}

function reconcileWithScope(bridge, scope = bridge.getLingxiScope()) {
  const info = scope?.reviewInfo;
  return bridge.reconcileLingxiReview({
    token: scope,
    expectedAction: info?.action,
    expectedActionId: info?.actionId,
    expectedRev: scope?.rev,
    expectedEvidence: info?.evidenceDigest,
  });
}

function createFloor39Harness(t, opts = {}) {
  R.clearL2Widgets();
  const baseQiyun = opts.qiyun || {
    剑痴: opts.missingUse
      ? { 类型: '被动', 效果: '天生剑胎，剑道天赋极高', 压制状态: '正常' }
      : { 类型: '被动', 效果: '天生剑胎，剑道天赋极高', 使用状态: '常驻', 压制状态: '正常' },
    重瞳者: { 类型: '被动', 效果: '天生重瞳', 使用状态: '常驻', 压制状态: '正常' },
  };
  const bag = opts.zeroBagItem
    ? { 下品灵石: { 数量: 100 }, 废丹: { 数量: 0, 描述: '已耗尽' } }
    : { 下品灵石: { 数量: 100 } };
  const initialStat = {
    世界: { 当前地点: '青云宗' },
    主角: {
      姓名: '陆尘',
      性别: '男',
      年龄: 22,
      境界: '化神期（DC:97）',
      生命: opts.outOfRangeVital ? 125 : 100,
      储物袋: bag,
      气运: baseQiyun,
    },
    人物: opts.npc ? structuredClone(opts.npc) : {},
    道侣: {},
    玉简: opts.jade ? structuredClone(opts.jade) : {},
    灵宠: {},
  };
  const seedState = opts.seedState !== undefined
    ? structuredClone(opts.seedState)
    : { schemaVersion: 4, actStage: 0, zaohuaEssence: 0 };

  const chat = Array.from({ length: 40 }, (_, i) => ({
    mes: `floor-${i}`,
    swipe_id: opts.swipeId ?? 0,
    variables: i === 39 ? [{ stat_data: structuredClone(initialStat) }] : [],
  }));

  const state = {
    writes: 0,
    saves: 0,
    diskMeta: structuredClone({ [META_KEY]: { [WIDGET_ID]: seedState } }),
    allowDiskWrite: opts.allowDiskWrite !== false,
    diskAvailable: opts.withNativeDisk !== false,
    diskReadFails: Boolean(opts.diskReadFails),
    onDiskRead: null,
    failSaveAfterCardWrite: Boolean(opts.failSaveAfterCardWrite),
    failSaveAfterWrites: opts.failSaveAfterCardWrite ? 0 : null,
    readLagMs: opts.readLagMs || 0,
    neverUpdateReadback: Boolean(opts.neverUpdateReadback),
    laggedStat: structuredClone(initialStat),
    readLagActive: Boolean(opts.readLagMs || opts.neverUpdateReadback),
  };

  const ctx = {
    chatId: opts.chatId || 'mobile-f39',
    characterId: 0,
    characters: [{ name: '道渊', avatar: 'daoyuan.png', chat: opts.chatId || 'mobile-f39' }],
    name2: '《道渊》v5.6',
    extensionSettings: {},
    chatMetadata: structuredClone(state.diskMeta),
    chat,
    async saveMetadata() {
      state.saves += 1;
      if (state.failSaveAfterCardWrite && state.writes > (state.failSaveAfterWrites ?? 0)) return false;
      if (state.allowDiskWrite) {
        state.diskMeta = structuredClone(ctx.chatMetadata);
      }
      return true;
    },
  };

  const nativeChat = {
    get current() {
      if (!state.diskAvailable) return null;
      return {
        handle: () => ({
          ref: { kind: 'character', characterId: 'daoyuan', fileName: ctx.chatId },
          metadata: {
            async get() {
              if (typeof state.onDiskRead === 'function') {
                await state.onDiskRead();
              }
              if (state.diskReadFails) throw new Error('disk read unavailable');
              return structuredClone(state.diskMeta);
            },
          },
        }),
      };
    },
  };

  const win = {
    SillyTavern: { getContext: () => ctx },
    __TAURITAVERN__: { api: { chat: nativeChat } },
    Mvu: {
      getMvuData: () => ({
        stat_data: state.readLagActive
          ? structuredClone(state.laggedStat)
          : structuredClone(ctx.chat[39].variables[0].stat_data),
      }),
      async replaceMvuData(next) {
        state.writes += 1;
        if (state.neverUpdateReadback) {
          state.pendingLateWrite = structuredClone(next);
          return;
        }
        if (state.readLagMs > 0) {
          setTimeout(() => {
            ctx.chat[39].variables = [structuredClone(next)];
            state.readLagActive = false;
          }, state.readLagMs);
          return;
        }
        ctx.chat[39].variables = [structuredClone(next)];
      },
    },
  };

  let host = createStHostAdapter({ win, lazyManifestOverride: [] });
  let registered = R.registerL2Widget(widget);
  const notes = [];

  const makeDeps = (override = {}) => ({
    side: 'user',
    actualSide: 'user',
    chatId: ctx.chatId,
    isDaoyuan: true,
    getStatData: () => host.getSnapshot().statData,
    getWidgetState: host.getL2WidgetState,
    setWidgetState: host.setL2WidgetState,
    mutateStatData: opts.mutateStatData || host.mutateStatDataSafeViaMvu,
    notify: (k, m) => notes.push([k, m]),
    ...override,
  });

  const makeBridge = (override = {}) => R.createL2WidgetBridge(registered, makeDeps(override));

  const coldReload = (nextOpts = {}) => {
    host.destroy();
    R.clearL2Widgets();
    ctx.chatMetadata = structuredClone(state.diskMeta);
    if (nextOpts.chatId) {
      ctx.chatId = nextOpts.chatId;
      ctx.characters[0].chat = nextOpts.chatId;
    }
    if (nextOpts.swipeId !== undefined) ctx.chat[39].swipe_id = nextOpts.swipeId;
    if (nextOpts.pushFloor) {
      ctx.chat.push({
        mes: `floor-${ctx.chat.length}`,
        swipe_id: 0,
        variables: [{ stat_data: structuredClone(ctx.chat[39].variables[0].stat_data) }],
      });
    }
    host = createStHostAdapter({ win, lazyManifestOverride: [] });
    registered = R.registerL2Widget(widget);
    return makeBridge(nextOpts.depsOverride);
  };

  t.after(() => {
    host.destroy();
    R.clearL2Widgets();
  });

  return {
    ctx,
    state,
    notes,
    getHost: () => host,
    readWidget: () => host.getL2WidgetState(WIDGET_ID),
    readDiskWidget: () => state.diskMeta?.[META_KEY]?.[WIDGET_ID] || {},
    readCard: () => ctx.chat[39].variables[0].stat_data,
    makeBridge,
    coldReload,
  };
}

function makeSixSlots(overrides = {}) {
  const slots = {};
  for (const slotId of ['slot_1', 'slot_2', 'slot_3', 'slot_4', 'slot_5', 'slot_6']) {
    slots[slotId] = {
      slotId,
      fortuneName: '',
      enhanceLevel: 0,
      equippedAtFloor: 0,
      ...(overrides[slotId] || {}),
    };
  }
  return slots;
}

function buildBorrowSlot2Payload(bridge, key = '剑痴', slotId = 'slot_2') {
  const token = bridge.getLingxiScope();
  const src = token.sources.find(s => s.key === key);
  assert.ok(src, `expected source ${key}`);
  const next = {
    schemaVersion: 4,
    actStage: 1,
    zaohuaEssence: 25,
    firstCondenseBonusClaimed: true,
    unlockedForms: ['qingling'],
    syncYujianEnabled: true,
    realmOrigin: { npc: '化神期（DC:97）', jade: '化神期（DC:97）' },
    slots: makeSixSlots({
      [slotId]: { fortuneName: key, equippedAtFloor: 39 },
    }),
    secondmentLedger: {
      [key]: {
        slotId,
        source: src,
        origSuppress: src.pressure,
        origUse: src.use,
        secondedAtFloor: token.floor,
      },
    },
  };
  const change = draft => {
    draft.主角.气运[key] = {
      类型: src.type,
      效果: src.effect,
      使用状态: src.use,
      压制状态: '造化台借调',
    };
    draft.人物 ??= {};
    draft.人物.灵汐 = makeLingxiNpc();
    draft.玉简 ??= {};
    draft.玉简.灵汐 = makeLingxiJade();
    return draft;
  };
  return { token, next, change, sources: [src], kind: 'borrow' };
}

test('W01 真实 HUD 包装读写接口 + Symbol sessionId + saveMetadata 返回 undefined（实机 ST/Tauri 路径）可正常独立读盘确认', async t => {
  const h = createFloor39Harness(t, { chatId: 'f39-real-hud-void-save', zeroBagItem: true, missingUse: true });
  // Simulate real SillyTavern 1.19 / TauriTavern: saveMetadata() resolves undefined (not boolean true)
  h.ctx.saveMetadata = async () => {
    h.state.saves += 1;
    h.state.diskMeta = structuredClone(h.ctx.chatMetadata);
    return undefined;
  };
  // Simulate real hudRenderer.js buildWidgetHostDeps(): arrow-wrapped getWidgetState / setWidgetState
  // so fnToHost misses and resolution MUST succeed via sourceStat(start.stat) + sessionKeyOf(Symbol)!
  const host = h.getHost();
  const bridge = h.makeBridge({
    getWidgetState: (wid) => host.getL2WidgetState(wid),
    setWidgetState: (wid, patchOrFn) => host.setL2WidgetState(wid, patchOrFn),
  });
  const keyBefore = bridge.getLingxiScope().key;
  assert.doesNotMatch(keyBefore, /^\[null,/, 'identity() 不得把 Symbol sessionId 序列化成 null');
  const res = await bridge.commitLingxiLocal(buildBorrowSlot2Payload(bridge, '剑痴', 'slot_2'));
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.equal(h.state.writes, 1);
  assert.equal(h.readDiskWidget().slots.slot_2.fortuneName, '剑痴');
  assert.equal(h.readDiskWidget().zaohuaEssence, 25);
  assert.equal(h.readDiskWidget().v2.lingxiIntent, null);
  // Cold reload creates a brand-new Symbol session -> identity key MUST differ!
  const reloadedBridge = h.coldReload();
  assert.notEqual(reloadedBridge.getLingxiScope().key, keyBefore, '不同 Symbol 会话必须生成不同 scope key');
});

test('W01 第39层非首槽青龙(slot_2)首凝：储物袋0数量物品被清理与超界生命钳位不再误判待核对', async t => {
  const h = createFloor39Harness(t, { zeroBagItem: true, outOfRangeVital: true });
  const bridge = h.makeBridge();
  const res = await bridge.commitLingxiLocal(buildBorrowSlot2Payload(bridge, '剑痴', 'slot_2'));

  assert.equal(res.ok, true, JSON.stringify(res));
  assert.equal(h.state.writes, 1);
  assert.equal(h.readCard().主角.储物袋.废丹, undefined);
  assert.equal(h.readCard().主角.生命, 100);
  assert.equal(h.readCard().主角.气运.剑痴.压制状态, '造化台借调');
  assert.equal(h.readCard().人物.灵汐.关系阶段, '本命器灵');
  assert.equal(h.readWidget().actStage, 1);
  assert.equal(h.readWidget().zaohuaEssence, 25);
  assert.equal(h.readWidget().slots.slot_1.fortuneName, '');
  assert.equal(h.readWidget().slots.slot_2.fortuneName, '剑痴');
  assert.equal(h.readWidget().v2.lingxiIntent, null);
  assert.equal(bridge.getLingxiScope().review, null);
});

test('W01 第39层非首槽青龙(slot_2)首凝：旧气运缺少使用状态/类型/压制状态或为字符串均可一次成功', async t => {
  for (const [label, entry] of [
    ['missing-use', { 类型: '被动', 效果: '天生剑胎，剑道天赋极高', 压制状态: '正常' }],
    ['missing-type-and-pressure', { 效果: '天生剑胎，剑道天赋极高' }],
    ['string-legacy', '天生剑胎，剑道天赋极高'],
  ]) {
    const h = createFloor39Harness(t, { chatId: 'f39-' + label, qiyun: { 剑痴: entry } });
    const bridge = h.makeBridge();
    const res = await bridge.commitLingxiLocal(buildBorrowSlot2Payload(bridge, '剑痴', 'slot_2'));
    assert.equal(res.ok, true, `${label}: ${JSON.stringify(res)}`);
    assert.equal(h.state.writes, 1, label);
    assert.equal(h.readCard().主角.气运.剑痴.压制状态, '造化台借调', label);
    assert.equal(h.readWidget().slots.slot_2.fortuneName, '剑痴', label);
    assert.equal(h.readWidget().zaohuaEssence, 25, label);
  }
});

test('W01 反例①：独立读盘能力缺失（渲染时缺失、点击前消失、保存后消失）一律中止并保持只读，绝不覆盖磁盘89', async t => {
  const h = createFloor39Harness(t, { chatId: 'f39-disk-loss', failSaveAfterCardWrite: true });
  const b = h.makeBridge();
  const res = await b.commitLingxiLocal(buildBorrowSlot2Payload(b, '剑痴', 'slot_2'));
  assert.equal(res.needsReview, true);
  h.state.failSaveAfterCardWrite = false;

  // Render button while disk readback is still available
  const scopeAtRender = b.getLingxiScope();
  assert.equal(scopeAtRender.reviewInfo.action, 'finalize');

  // Now Tauri disk handle disappears (no HTTP fallback), AND disk actually holds rev+3 & essence 89!
  h.state.diskMeta[META_KEY][WIDGET_ID].v2.rev += 3;
  h.state.diskMeta[META_KEY][WIDGET_ID].zaohuaEssence = 89;
  h.state.diskAvailable = false;

  // Re-inspect without disk capability -> strictly read-only, no reconcile button!
  assert.equal(b.getLingxiScope().reviewInfo.canReconcile, false);
  assert.equal(b.getLingxiScope().reviewInfo.action, 'none');

  // Calling reconcile with previously rendered pinned scope MUST abort (NOT skip preDisk!) and preserve 89!
  const aborted = await reconcileWithScope(b, scopeAtRender);
  assert.equal(aborted.ok, false);
  assert.equal(h.readDiskWidget().zaohuaEssence, 89, '缺读盘能力时绝不可覆盖磁盘最新余额89');

  // Also test post-write disk capability disappearing mid-reconcile -> fails closed (uncertain), never trusts memory!
  const h2 = createFloor39Harness(t, { chatId: 'f39-post-disk-loss', failSaveAfterCardWrite: true });
  const b2 = h2.makeBridge();
  await b2.commitLingxiLocal(buildBorrowSlot2Payload(b2, '剑痴', 'slot_2'));
  h2.state.failSaveAfterCardWrite = false;
  const r2 = h2.coldReload();
  const s2 = r2.getLingxiScope();
  const origSave2 = h2.ctx.saveMetadata;
  h2.ctx.saveMetadata = async () => {
    const ok = await origSave2();
    // Native disk handle vanishes right after saveMetadata resolves, before post-write disk verification!
    h2.state.diskAvailable = false;
    return ok;
  };
  const postLoss = await reconcileWithScope(r2, s2);
  assert.equal(postLoss.ok, false);
  assert.equal(postLoss.needsReview, true);
});

test('W01 反例②：普通 ok:false+reason、ok:false+needsReview:true、断线异常、读回滞后超205ms 一律保持只读复查不给解锁；仅写前明确拦截才允许解除或清理', async t => {
  for (const [label, fn] of [
    ['generic-ok-false', async () => ({ ok: false, reason: '原卡拒写' })],
    ['needs-review-unknown', async () => ({ ok: false, needsReview: true, reason: '写入结果未知' })],
    ['network-throw', async () => { throw new Error('断线'); }],
  ]) {
    const h = createFloor39Harness(t, { chatId: 'f39-' + label, mutateStatData: fn });
    const b = h.makeBridge();
    const res = await b.commitLingxiLocal(buildBorrowSlot2Payload(b, '剑痴', 'slot_2'));
    assert.equal(res.needsReview, true, label);
    assert.equal(h.readDiskWidget().v2.lingxiIntent.writeState, 'dispatched', label);
    const scope = b.getLingxiScope();
    assert.equal(scope.reviewInfo.classification, 'unknown', label);
    assert.equal(scope.reviewInfo.canReconcile, false, `${label}: 严禁凭普通失败或文案给解锁按钮`);
    assert.equal(scope.reviewInfo.action, 'none', label);
  }

  // Stale cache > 205ms after write.ok=true -> readback_unconfirmed, NO unlock button
  const stuck = createFloor39Harness(t, { chatId: 'f39-stale-cache', neverUpdateReadback: true });
  const stuckBridge = stuck.makeBridge();
  const stuckRes = await stuckBridge.commitLingxiLocal(buildBorrowSlot2Payload(stuckBridge, '剑痴', 'slot_2'));
  assert.equal(stuckRes.needsReview, true);
  assert.equal(stuck.readWidget().v2.lingxiIntent.writeState, 'write_ok_unconfirmed');
  assert.equal(stuckBridge.getLingxiScope().reviewInfo.classification, 'readback_unconfirmed');
  assert.equal(stuckBridge.getLingxiScope().reviewInfo.canReconcile, false);

  // Catch up later -> finalize works cleanly on slot_2 with writes === 1
  stuck.ctx.chat[39].variables = [structuredClone(stuck.state.pendingLateWrite)];
  stuck.state.readLagActive = false;
  const caught = stuck.coldReload();
  const fin = await reconcileWithScope(caught, caught.getLingxiScope());
  assert.equal(fin.ok, true, JSON.stringify(fin));
  assert.equal(stuck.state.writes, 1);
  assert.equal(stuck.readWidget().slots.slot_2.fortuneName, '剑痴');
  assert.equal(stuck.readWidget().zaohuaEssence, 25);

  // Explicit structured pre-write proof (abortedBeforeWrite: true, no needsReview/error) -> clear_not_written allowed
  const preAborted = createFloor39Harness(t, {
    chatId: 'f39-prewrite-abort',
    mutateStatData: async () => ({ ok: false, abortedBeforeWrite: true, reason: '写前边界拦截' }),
  });
  const pb = preAborted.makeBridge();
  const pres = await pb.commitLingxiLocal(buildBorrowSlot2Payload(pb, '剑痴', 'slot_2'));
  assert.equal(pres.needsReview, true);
  assert.equal(preAborted.readDiskWidget().v2.lingxiIntent.writeState, 'explicit_rejected');
  const pbReloaded = preAborted.coldReload();
  assert.equal(pbReloaded.getLingxiScope().reviewInfo.action, 'clear_not_written');
  const cleared = await reconcileWithScope(pbReloaded, pbReloaded.getLingxiScope());
  assert.equal(cleared.ok, true, JSON.stringify(cleared));
  assert.equal(preAborted.readWidget().zaohuaEssence, 0);
  assert.equal(preAborted.readWidget().v2.lingxiIntent, null);

  // Deterministic blocked:true pre-write guard -> auto-aborts intent cleanly without locking user
  const hBlocked = createFloor39Harness(t, {
    chatId: 'f39-blocked',
    mutateStatData: async () => ({ ok: false, blocked: true, reason: '开局创角面板仍在配置中' }),
  });
  const bb = hBlocked.makeBridge();
  const bres = await bb.commitLingxiLocal(buildBorrowSlot2Payload(bb, '剑痴', 'slot_2'));
  assert.equal(bres.blocked, true);
  assert.equal(hBlocked.readDiskWidget().v2.lingxiIntent, null);
});

test('W01 反例③：篡改首凝 targetState 到未解锁太阳衍眼(slot_6)/太阴(slot_5)被拒；有效移槽(slot_1→slot_2)与归还可正常核对恢复', async t => {
  // 3A. Tamper Act 0 first-condense targetState from slot_2 -> locked slot_6 (太阳衍眼, unlockAct=5)
  for (const lockedSlot of ['slot_5', 'slot_6']) {
    const h = createFloor39Harness(t, { chatId: 'f39-locked-' + lockedSlot, failSaveAfterCardWrite: true });
    const b = h.makeBridge();
    await b.commitLingxiLocal(buildBorrowSlot2Payload(b, '剑痴', 'slot_2'));
    h.state.failSaveAfterCardWrite = false;
    const intent = h.state.diskMeta[META_KEY][WIDGET_ID].v2.lingxiIntent;
    intent.targetState.slots.slot_2.fortuneName = '';
    intent.targetState.slots[lockedSlot] = { slotId: lockedSlot, fortuneName: '剑痴', enhanceLevel: 0, equippedAtFloor: 39 };
    intent.targetState.secondmentLedger.剑痴.slotId = lockedSlot;

    const reloaded = h.coldReload();
    const scope = reloaded.getLingxiScope();
    assert.equal(scope.reviewInfo.classification, 'unknown', `${lockedSlot} 未解锁槽位必须拒认`);
    assert.equal(scope.reviewInfo.canReconcile, false, lockedSlot);
  }

  // 3B. Valid move-slot (slot_1 -> slot_2, where src.pressure === '造化台借调' differs from origSuppress === '正常')
  {
    const h = createFloor39Harness(t, { chatId: 'f39-move-slot' });
    const b1 = h.makeBridge();
    // First condense cleanly into slot_1
    const first = await b1.commitLingxiLocal(buildBorrowSlot2Payload(b1, '剑痴', 'slot_1'));
    assert.equal(first.ok, true);
    assert.equal(h.state.writes, 1);

    // Move 剑痴 from slot_1 -> slot_2 while also updating Lingxi npc/jade (external write) and failing final save!
    h.state.failSaveAfterCardWrite = true;
    h.state.failSaveAfterWrites = 1;
    const b2 = h.makeBridge();
    const token2 = b2.getLingxiScope();
    const src2 = token2.sources.find(s => s.key === '剑痴');
    assert.equal(src2.pressure, '造化台借调');
    const prior = h.readWidget();
    const nextMove = {
      schemaVersion: 4,
      actStage: 1,
      zaohuaEssence: 25,
      firstCondenseBonusClaimed: true,
      unlockedForms: ['qingling'],
      syncYujianEnabled: true,
      realmOrigin: { npc: '化神期（DC:97）', jade: '化神期（DC:97）' },
      slots: makeSixSlots({
        slot_2: { fortuneName: '剑痴', equippedAtFloor: 39 },
      }),
      secondmentLedger: {
        剑痴: { ...prior.secondmentLedger.剑痴, slotId: 'slot_2' },
      },
    };
    const moveChange = draft => {
      draft.人物.灵汐.描述 = '主角识海本命器灵灵汐·移入青龙阵眼';
      return draft;
    };
    const moveRes = await b2.commitLingxiLocal({ token: token2, next: nextMove, kind: 'borrow', change: moveChange, sources: [src2] });
    assert.equal(moveRes.needsReview, true);
    assert.equal(h.state.writes, 2);

    h.state.failSaveAfterCardWrite = false;
    const reloaded = h.coldReload();
    const moveScope = reloaded.getLingxiScope();
    assert.equal(moveScope.reviewInfo.classification, 'applied_pending_finalize', '合法移槽应通过校验');
    const finMove = await reconcileWithScope(reloaded, moveScope);
    assert.equal(finMove.ok, true, JSON.stringify(finMove));
    assert.equal(h.state.writes, 2, '移槽恢复不重写原卡');
    assert.equal(h.readWidget().slots.slot_1.fortuneName, '');
    assert.equal(h.readWidget().slots.slot_2.fortuneName, '剑痴');

    // 3C. Valid return (slot_2 -> returned to '正常') with finalFail + cold reload recovery!
    h.state.failSaveAfterCardWrite = true;
    h.state.failSaveAfterWrites = 2;
    const b3 = h.makeBridge();
    const token3 = b3.getLingxiScope();
    const src3 = token3.sources.find(s => s.key === '剑痴');
    const nextReturn = {
      schemaVersion: 4,
      actStage: 1,
      zaohuaEssence: 25,
      firstCondenseBonusClaimed: true,
      unlockedForms: ['qingling'],
      syncYujianEnabled: true,
      realmOrigin: { npc: '化神期（DC:97）', jade: '化神期（DC:97）' },
      slots: makeSixSlots(),
      secondmentLedger: {},
    };
    const returnChange = draft => {
      draft.主角.气运.剑痴.压制状态 = '正常';
      return draft;
    };
    const retRes = await b3.commitLingxiLocal({ token: token3, next: nextReturn, kind: 'return', change: returnChange, sources: [src3] });
    assert.equal(retRes.needsReview, true);
    assert.equal(h.state.writes, 3);

    h.state.failSaveAfterCardWrite = false;
    const reloadedRet = h.coldReload();
    const retScope = reloadedRet.getLingxiScope();
    assert.equal(retScope.reviewInfo.classification, 'applied_pending_finalize', '合法归还应通过校验');
    const finRet = await reconcileWithScope(reloadedRet, retScope);
    assert.equal(finRet.ok, true, JSON.stringify(finRet));
    assert.equal(h.state.writes, 3, '归还恢复不重写原卡');
    assert.equal(h.readWidget().slots.slot_2.fortuneName, '');
    assert.deepEqual(h.readWidget().secondmentLedger, {});
  }
});

test('W01 阻断反例2/3/4 汇总：绑定证据防错动作、磁盘分歧防覆盖、篡改新版 actionId/日志/奖励与残缺新版绝不降级', async t => {
  // Pinned button action mismatch (clear_not_written -> card changed to borrowed before click)
  {
    const h = createFloor39Harness(t, {
      chatId: 'f39-pinned',
      mutateStatData: async () => ({ ok: false, abortedBeforeWrite: true, reason: '写前拦截' }),
    });
    const b = h.makeBridge();
    await b.commitLingxiLocal(buildBorrowSlot2Payload(b, '剑痴', 'slot_2'));
    const r = h.coldReload();
    const pinnedScope = r.getLingxiScope();
    assert.equal(pinnedScope.reviewInfo.action, 'clear_not_written');
    h.readCard().主角.气运.剑痴.压制状态 = '造化台借调';
    h.readCard().人物.灵汐 = makeLingxiNpc();
    h.readCard().玉简.灵汐 = makeLingxiJade();
    const stale = await reconcileWithScope(r, pinnedScope);
    assert.equal(stale.ok, false);
    assert.equal(stale.stale, true);
    assert.equal(h.readWidget().zaohuaEssence, 0);
  }

  // Disk rev+3 & balance 89 divergence aborts write
  {
    const h = createFloor39Harness(t, { chatId: 'f39-diverge', failSaveAfterCardWrite: true });
    const b = h.makeBridge();
    await b.commitLingxiLocal(buildBorrowSlot2Payload(b, '剑痴', 'slot_2'));
    h.state.failSaveAfterCardWrite = false;
    h.state.diskMeta[META_KEY][WIDGET_ID].v2.rev += 3;
    h.state.diskMeta[META_KEY][WIDGET_ID].zaohuaEssence = 89;
    h.state.diskMeta[META_KEY][WIDGET_ID].v2.lingxiIntent = null;
    const scope = b.getLingxiScope();
    const div = await reconcileWithScope(b, scope);
    assert.equal(div.ok, false);
    assert.equal(div.conflict, true);
    assert.equal(h.readDiskWidget().zaohuaEssence, 89);
  }

  // Tampered actionId / journal / writeState / partial v2 / illegal reward
  async function makePendingDisk() {
    const h = createFloor39Harness(t, { chatId: 'f39-v2-check', failSaveAfterCardWrite: true });
    const b = h.makeBridge();
    await b.commitLingxiLocal(buildBorrowSlot2Payload(b, '剑痴', 'slot_2'));
    h.state.failSaveAfterCardWrite = false;
    return h;
  }

  for (const [label, tamper] of [
    ['tamper-actionId', d => { d.v2.lingxiIntent.actionId = 'w01-forged'; }],
    ['tamper-journal', d => { d.v2.floorJournal.entries[39].operations[0].actionId = 'other-op'; }],
    ['partial-v2', d => { delete d.v2.lingxiIntent.targetState; }],
    ['illegal-reward', d => { d.v2.lingxiIntent.afterEssence = 50; d.v2.lingxiIntent.targetState.zaohuaEssence = 50; }],
    ['jump-actStage-5', d => { d.v2.lingxiIntent.targetState.actStage = 5; }],
    ['swallow-first-bonus', d => {
      d.v2.lingxiIntent.afterEssence = 0;
      d.v2.lingxiIntent.targetState.zaohuaEssence = 0;
      d.v2.lingxiIntent.targetState.firstCondenseBonusClaimed = false;
    }],
    ['smuggle-resonanceCount', d => { d.v2.lingxiIntent.targetState.resonanceCount = 4455; }],
    ['missing-slot-3', d => { delete d.v2.lingxiIntent.targetState.slots.slot_3; }],
    ['wrong-secondedAtFloor-37', d => { d.v2.lingxiIntent.targetState.secondmentLedger.剑痴.secondedAtFloor = '37'; }],
  ]) {
    const h = await makePendingDisk();
    tamper(h.state.diskMeta[META_KEY][WIDGET_ID]);
    const b = h.coldReload();
    const info = b.getLingxiScope().reviewInfo;
    assert.equal(info.classification, 'unknown', label);
    assert.equal(info.legacy, false, label);
    assert.equal(info.canReconcile, false, label);
  }

  // Same actionId + same rev, but intent targetState swapped from slot_2 (青龙) -> slot_3 (朱雀) in memory & disk
  // AFTER button rendered: old rendered button MUST reject as stale and NOT commit slot_3!
  {
    const h = await makePendingDisk();
    const b = h.coldReload();
    const renderedScope = b.getLingxiScope();
    assert.equal(renderedScope.reviewInfo.action, 'finalize');
    assert.match(renderedScope.reviewInfo.summary.targetSummary, /青龙阵眼.*剑痴/);

    for (const targetBucket of [h.ctx.chatMetadata[META_KEY][WIDGET_ID], h.state.diskMeta[META_KEY][WIDGET_ID]]) {
      const t = targetBucket.v2.lingxiIntent.targetState;
      t.slots.slot_2.fortuneName = '';
      t.slots.slot_3.fortuneName = '剑痴';
      t.secondmentLedger.剑痴.slotId = 'slot_3';
    }
    const staleSwap = await reconcileWithScope(b, renderedScope);
    assert.equal(staleSwap.ok, false);
    assert.equal(staleSwap.stale, true);
    assert.equal(h.readWidget().zaohuaEssence, 0, '旧青龙按钮绝不可把朱雀目标写入并发25');
    assert.equal(h.readDiskWidget().zaohuaEssence, 0);
    assert.match(b.getLingxiScope().reviewInfo.summary.targetSummary, /朱雀阵眼.*剑痴/);
  }
});

test('W01 最终保存回执丢失（内存25而冷读磁盘仍为0）与并发重复核对：回齐磁盘0后再补全slot_2，绝不重写原卡或双发25', async t => {
  const h = createFloor39Harness(t, { chatId: 'f39-mem25-disk0' });
  h.ctx.saveMetadata = async () => {
    h.state.saves += 1;
    if (h.state.writes === 0) {
      h.state.diskMeta = structuredClone(h.ctx.chatMetadata);
    } else {
      h.state.diskReadFails = true;
    }
    return true;
  };
  const b = h.makeBridge();
  const res = await b.commitLingxiLocal(buildBorrowSlot2Payload(b, '剑痴', 'slot_2'));
  assert.equal(res.needsReview, true);
  assert.equal(h.readWidget().zaohuaEssence, 25);
  assert.equal(h.readDiskWidget().zaohuaEssence, 0);
  assert.equal(b.getLingxiScope().reviewInfo.action, 'confirm_disk');

  h.state.diskReadFails = false;
  const syncRes = await reconcileWithScope(b, b.getLingxiScope());
  assert.equal(syncRes.ok, false);
  assert.equal(syncRes.syncedFromDisk, true);
  assert.equal(h.readWidget().zaohuaEssence, 0);

  h.ctx.saveMetadata = async () => {
    h.state.diskMeta = structuredClone(h.ctx.chatMetadata);
    return true;
  };
  const scope = b.getLingxiScope();
  const [r1, r2] = await Promise.all([
    reconcileWithScope(b, scope),
    reconcileWithScope(b, scope),
  ]);
  assert.equal([r1.ok, r2.ok].filter(Boolean).length, 1);
  assert.equal(h.state.writes, 1);
  assert.equal(h.readWidget().slots.slot_2.fortuneName, '剑痴');
  assert.equal(h.readDiskWidget().zaohuaEssence, 25);
});

test('W01 旧版 lingxiIntent、同名来源/压制/跨档变更与第39层回滚', async t => {
  // Legacy intent: always locked, player-friendly backup guidance, zero auto-clear or slot_1 guess
  const legacyOp = 'w01-borrow-0-1700000000000-legacy';
  const legacySeed = {
    schemaVersion: 4, actStage: 0, zaohuaEssence: 0,
    v2: {
      version: 2, rev: 1, lastOpId: legacyOp + '-intent',
      lingxiIntent: {
        actionId: legacyOp, kind: 'borrow', floor: '39', swipe: '0',
        status: 'needs_review', keys: ['剑痴'], beforeEssence: 0, afterEssence: 25,
      },
    },
  };
  const hl = createFloor39Harness(t, { chatId: 'f39-legacy', seedState: legacySeed });
  const bl = hl.makeBridge();
  const lInfo = bl.getLingxiScope().reviewInfo;
  assert.equal(lInfo.classification, 'unknown');
  assert.equal(lInfo.legacy, true);
  assert.equal(lInfo.canReconcile, false);
  assert.match(lInfo.guidance, /备份/);
  assert.doesNotMatch(lInfo.guidance, /重生成|自动恢复/);

  // Same-name source / suppression / cross-chat / cross-floor / cross-branch
  for (const [label, mutateScene] of [
    ['same-name-source', h => { h.readCard().主角.气运.剑痴.效果 = '被替换的同名剑痴'; return {}; }],
    ['suppression', h => { h.readCard().主角.气运.剑痴.压制状态 = '外部封印'; return {}; }],
    ['cross-chat', () => ({ chatId: 'other-chat-99' })],
    ['cross-floor', () => ({ pushFloor: true })],
    ['cross-branch', () => ({ swipeId: 1 })],
  ]) {
    const h = createFloor39Harness(t, { chatId: 'f39-' + label, failSaveAfterCardWrite: true });
    const b = h.makeBridge();
    await b.commitLingxiLocal(buildBorrowSlot2Payload(b, '剑痴', 'slot_2'));
    h.state.failSaveAfterCardWrite = false;
    const opts = mutateScene(h);
    const r = h.coldReload(opts);
    assert.equal(r.getLingxiScope().reviewInfo.canReconcile, false, label);
  }

  // Floor 39 rollback after finalize restores 0 essence & empty slot_2 idempotently; >16 floors freezes readonly
  const hr = createFloor39Harness(t, { chatId: 'f39-rb', failSaveAfterCardWrite: true });
  const br = hr.makeBridge();
  await br.commitLingxiLocal(buildBorrowSlot2Payload(br, '剑痴', 'slot_2'));
  hr.state.failSaveAfterCardWrite = false;
  const rr = hr.coldReload();
  assert.equal((await reconcileWithScope(rr, rr.getLingxiScope())).ok, true);
  for (let i = 0; i < 2; i++) {
    const rb = rollbackPersistedWidgetsInChat(hr.ctx, {
      chatId: 'f39-rb', targetFloor: 39, latestHostFloor: 39, reason: 'delete',
    });
    assert.equal(rb.ok, true);
    assert.equal(hr.readWidget().zaohuaEssence, 0);
    assert.equal(hr.readWidget().slots?.slot_2?.fortuneName || '', '');
  }
});
