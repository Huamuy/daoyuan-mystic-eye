import assert from 'node:assert/strict';
import test, { beforeEach, afterEach } from 'node:test';
import lingxi from '../modules/l2Widgets/tianming-zaohua-tai.js';
import channel from '../modules/l2Widgets/xiuzhen-chat-group.js';
import scan from '../modules/l2Widgets/daoqu-yudie.js';
import crest from '../modules/l2Widgets/feiyin-lingqi.js';
import { FORTUNE_ROUTES as rows, fortuneGroup } from '../modules/fortuneRoutes.js';
import { readFortuneView, cacheableSidecar } from '../modules/fortuneView.js';
import { adultPossible, createFortuneSession, eligibleTargets } from '../modules/fortuneSession.js';
import { compileWidgetPromptsForChannel, buildImmediateL2ActionMessages, assembleExtraModelMessages,
  buildMode3NativeGeneratePayload, buildMainChatTransientInjections } from '../core/promptManager.js';
import {
  registerL2Widget, unregisterL2Widget, clearL2Widgets, setL2WidgetEnabled, setL2WidgetDebugForceUnlock,
  getUnlockedL2Widgets, getWidgetPendingBuffer, getPendingActionBuffersSignature,
  createL2WidgetBridge, createHeadlessL2WidgetBridge, resolveWidgetAccess,
  invalidateFortuneActions, buildActiveL2WidgetsPromptAddon, dispatchL2WidgetsSidecarIngest,
  dispatchL2WidgetsRollbackFloor, dispatchL2WidgetsReconcileStatData, collectL2VirtualCharacters,
  collectL2MainChatContexts, resolveSupersededFortuneSets,
} from '../modules/l2WidgetRegistry.js';

beforeEach(() => clearL2Widgets());
afterEach(() => { clearL2Widgets(); setL2WidgetDebugForceUnlock(false); });
const id = n => rows[n].id;
const item = n => [rows[n].name, { id: id(n), poolId: rows[n].poolId, 效果: rows[n].cardText }];
const actor = (sex = '女', age = 26) => ({ 性别: [sex, '已核对'], 年龄: age });
const subject = name => ({ side: 'char', targetCharName: name });
const internal = { side: 'user', targetCharName: '' };
const makers = [createL2WidgetBridge, createHeadlessL2WidgetBridge];
const probe = (group, patch = {}) => {
  const { widgetId, label, side } = fortuneGroup(group);
  return registerL2Widget({ id: widgetId, side, title: label, mount() {}, ...patch });
};
const keys = [325,353,381];
const byId = list => list.map(row => row.id);

function harness(held, sex = '女', permission = true) {
  let stat = { 主角: { 姓名: '云', ...actor(sex), 气运: Object.fromEntries(held.map(item)) },
    人物: { 甲: actor(), 乙: actor(), 云: actor(), 丙: actor('男'), 幼: actor('女', 16), 未知: {} },
    灵宠: { 丁: actor() }, 道侣: {} };
  const meta = { chatId: 'A', floor: 7, swipe: 0, isDaoyuan: true, inScene: { 甲: {}, 云: {} } };
  const session = createFortuneSession(invalidateFortuneActions);
  const state = {};
  const writes = [];
  const deps = {
    getStatData: () => stat,
    getWidgetState: key => state[key] || {},
    setWidgetState: (key, patch) => {
      writes.push(key);
      return state[key] = typeof patch === 'function' ? patch(state[key] || {}) : { ...state[key], ...patch };
    },
    getUiSettings: () => ({}),
    setUiSettings: key => writes.push('ui-' + key),
    mutateStatData: () => writes.push('stat'),
    grantRewards: () => writes.push('rewards'),
    getOutputMode: () => 'main-chat',
    notify() {},
  };
  const refresh = (change = {}) => {
    stat = structuredClone(stat);
    return session.attach(stat, Object.assign(meta, change));
  };
  const authorize = (targets = ['甲','乙','丙','云'], vaultAllowed = false) => {
    assert.ok(refresh().apply(targets && { permission: true, heroAdult: true,
      vaultAllowed, targets: eligibleTargets(stat).filter(t => targets.includes(t.name)).map(t => t.ref) }));
    refresh();
  };
  if (permission) authorize();
  else refresh();
  const packet = (widget, payload, overrides = {}) => ({
    statData: stat, hostDeps: deps, parsedSidecar: { l2Widgets: { [widget.id]: payload } },
    meta: { chatId: meta.chatId, messageId: meta.floor, swipeId: meta.swipe, ...overrides },
  });
  return { get stat() { return stat; }, state, deps, writes, refresh, authorize, packet,
    setHeld(list) { stat.主角.气运 = Object.fromEntries(list.map(item)); refresh(); },
    bridge(w, options = internal, maker = createL2WidgetBridge) { return maker(w, { ...deps, ...options }); },
    params(options = internal) { return { statData: stat, hostDeps: deps, ...options }; },
    ingest(w, payload, overrides) { return dispatchL2WidgetsSidecarIngest(packet(w,payload,overrides)).dispatchedIds; },
  };
}

test('both real bridges read the latest four frozen fields and ignore a supplied widget ID', async () => {
  const w = registerL2Widget(channel);
  const h = harness([211,122,49,248,323], '女', false);
  const original = structuredClone(h.stat);
  const bridges = makers.map(m => h.bridge(w, internal, m));
  const expected = off => [off ? 248 : 49,122].map(n => {
    const { id, name, role, feature } = rows[n];
    return { id, name, role, feature };
  });
  for (const b of bridges) {
    const read = b.getActiveSubFortunes(scan.id, { side: 'char' });
    assert.deepEqual(read, expected(false));
    assert.ok(Object.isFrozen(read) && read.every(Object.isFrozen));
    assert.notEqual(read, b.getActiveSubFortunes());
    assert.notEqual(read[0], b.getActiveSubFortunes()[0]);
    assert.throws(() => { read[0].feature = 'override'; }, TypeError);
    assert.throws(() => read.pop(), TypeError);
    assert.equal(b.getStatData().主角.气运[rows[323].name], undefined);
    assert.deepEqual(h.stat, original);
  }
  for (const off of [true,false]) {
    h.stat.主角.气运[rows[49].name].压制状态 = off ? '借调' : '正常';
    h.refresh();
    for (const b of bridges) assert.deepEqual(b.getActiveSubFortunes(), expected(off));
  }
  assert.ok((await bridges[1].enqueueAction({})).readonly);
  assert.ok((await bridges[1].grantRewards({})).readonly);
  assert.deepEqual(h.writes, []);
  assert.deepEqual(createL2WidgetBridge(w, {}).getActiveSubFortunes(), []);
  assert.deepEqual(createHeadlessL2WidgetBridge({ ...w }, h.deps).getActiveSubFortunes(), []);
});

test('01 has no fortune prerequisite and a single virtual 灵汐 only while condensed', () => {
  const w = registerL2Widget(lingxi);
  const h = harness([], '女', false);
  const list = () => collectL2VirtualCharacters(h.params());
  assert.equal(getUnlockedL2Widgets('user',h.stat).includes(w),true);
  assert.equal(list().length,0);
  assert.deepEqual(h.bridge(w,subject('灵汐')).getStatData(), {});
  assert.equal(resolveWidgetAccess(w,h.stat,subject('灵汐')).panel,false);
  h.setHeld([211]);
  h.state[w.id] = { slots: { slot_1: { fortuneName: rows[211].name } } };
  assert.equal(w.getLingxiMeta(h.bridge(w)).isCondensed, true);
  assert.deepEqual(list().map(x => x.name),['灵汐']);
  for (const m of makers) {
    const b = h.bridge(w,subject('灵汐'),m);
    assert.equal(b.getStatData().主角.姓名, '云');
    assert.deepEqual(b.getActiveSubFortunes(), []);
  }
  assert.equal(getUnlockedL2Widgets('char',h.stat,{ charName:'灵汐',hostDeps:h.deps }).includes(w),true);
  h.stat.道侣.灵汐 = actor();
  h.refresh();
  assert.equal(list().length,0);
  h.setHeld([]);
  assert.deepEqual(h.bridge(w,subject('灵汐')).getStatData(), {});
  assert.equal(resolveSupersededFortuneSets(h.stat).supersededUserFortunes.size,0);
});

test('03 evaluates each missing key, fourth male key, real targets, side, debug, ambiguity and loss', () => {
  const w = registerL2Widget(scan);
  setL2WidgetDebugForceUnlock(true);
  for (const sex of ['男','女']) {
    const all = sex === '男' ? [...keys,332] : keys;
    const h = harness(all,sex);
    const panel = opts => resolveWidgetAccess(w,h.stat,{ ...opts, skipCanShow:true,debugForceUnlock:true }).panel;
    assert.equal(panel(internal), sex === '女');
    assert.equal(panel(subject('甲')),true);
    for (const name of ['幼','丙','丁','未知','已删除','']) assert.equal(panel(subject(name)),false, name);
    for (const n of all) {
      h.setHeld(all.filter(k => k !== n));
      assert.equal(panel(subject('甲')),false, String(n));
    }
    h.setHeld(all);
    h.stat.道侣.甲 = actor();
    h.refresh();
    assert.ok(!panel(subject('甲')));
    delete h.stat.道侣.甲;
    h.refresh();
    assert.ok(!panel(subject('甲')));
    h.authorize(['甲']);
    assert.ok(panel(subject('甲')));
    h.stat.灵宠.甲 = actor();
    h.refresh();
    assert.ok(!panel(subject('甲')));
    assert.equal(resolveSupersededFortuneSets(h.stat,{ charName:'甲' }).supersededCharFortunes.size,0);
  }
});

test('04 all eight real keys match the female/male/self/other matrix and the male directory stays read-only', async () => {
  const w = registerL2Widget(crest);
  for (const sex of ['男','女']) {
    for (const key of [346,356,450,494,546,604,647,734]) {
      const h = harness([key], sex);
      const panel = opts => resolveWidgetAccess(w,h.stat,opts).panel;
      assert.equal(panel(internal), (sex === '女' ? [450,494,734,346,604,546] : [734]).includes(key), sex+key);
      assert.equal(panel(subject('甲')), [346,604,356,546].includes(key) || sex === '男' && key === 647,sex+key);
      assert.equal(panel(subject('丙')), sex === '女' && key === 604, sex+key);
      assert.equal(panel(subject('丁')), false);
    }
  }
  const h = harness([734,604],'男');
  h.authorize(['甲']);
  h.state[w.id] = { contracts: { 'char::甲': { targetName:'甲' }, 'char::乙': { secret:'hidden' } },
    heroState: { secret:'hidden' } };
  for (const make of makers) {
    const b = h.bridge(w,internal,make);
    assert.deepEqual(Object.keys(b.getWidgetState().contracts), ['char::甲']);
    assert.equal(JSON.stringify(b.getWidgetState()).includes('hidden'),false);
    b.setWidgetState({ contracts:{} });
    b.setUiSettings({ changed:true });
    assert.equal((await b.enqueueAction({ targetName:'甲' })).ok, false);
    assert.equal((await b.mutateStatData(() => {})).ok,false);
    assert.equal((await b.grantRewards({})).ok,false);
  }
  assert.deepEqual(h.writes,[]);
  assert.equal(buildActiveL2WidgetsPromptAddon(h.params()),'');
  assert.deepEqual(h.ingest(w,{ contracts:{} }),[]);
  assert.equal(buildImmediateL2ActionMessages({ ...h.params(), widgetId:w.id }).length,0);
});

const privateTemplate = {
  triggerMode:'when_unlocked', content:'{{widget_context}}\n{{widget_pending}}',
  buildContext: b => JSON.stringify({ marker: 'CHECK_SCOPE', target: b.targetCharName,
    chips: b.getActiveSubFortunes(), state: b.getWidgetState(), view: b.getStatData() }),
};

test('16 public and vault abilities, state, write merges, counts and prompt are separated', () => {
  const w = probe('L2-16', { promptSpec:privateTemplate });
  const h = harness([77,89,426,431,351], '男');
  h.state[w.id] = { publicLedger:{ value:1 }, vaultLedger:{ private:'DO_NOT_REPLAY' },
    v2:{ publicLedger:{ value:1 }, vaultLedger:{ private:'DO_NOT_REPLAY_V2' } } };
  const hidden = new RegExp(['DO_NOT_REPLAY', ...[426,431,351].flatMap(i => [id(i),rows[i].name])].join('|'));
  const visible = () => {
    for (const m of makers) {
      const b = h.bridge(w, internal, m);
      assert.deepEqual(byId(b.getActiveSubFortunes()),[id(89)]);
      assert.doesNotMatch(JSON.stringify([b.getWidgetState(), b.getStatData()]),hidden);
    }
    assert.doesNotMatch(buildActiveL2WidgetsPromptAddon(h.params()), hidden);
    assert.doesNotMatch(JSON.stringify(compileWidgetPromptsForChannel({},h.params())),hidden);
    assert.deepEqual(readFortuneView(h.stat).records.map(e => e.route.index),[77,89]);
  };
  visible();
  h.bridge(w).setWidgetState(() => ({ publicLedger:{value:3}, vaultLedger:{}, v2:{ vaultLedger:{} } }));
  assert.equal(h.state[w.id].publicLedger.value,3);
  assert.equal(h.state[w.id].vaultLedger.private,'DO_NOT_REPLAY');
  assert.equal(h.state[w.id].v2.vaultLedger.private,'DO_NOT_REPLAY_V2');
  h.authorize([],true);
  const authorized = h.bridge(w);
  assert.deepEqual(new Set(byId(authorized.getActiveSubFortunes())),new Set([89,431,351].map(id)));
  assert.match(buildActiveL2WidgetsPromptAddon(h.params()),/DO_NOT_REPLAY/);
  h.setHeld([77,89,431,351]);
  visible();
  h.setHeld([426,431,351,89]);
  const privateOnly = h.bridge(w);
  assert.deepEqual(byId(privateOnly.getActiveSubFortunes()),[431,351].map(id));
  assert.ok(!Object.hasOwn(privateOnly.getWidgetState(),'publicLedger'));
  h.authorize(null);
  assert.deepEqual(authorized.getWidgetState(),{});
  assert.equal(buildActiveL2WidgetsPromptAddon(h.params()),'');
  assert.equal(compileWidgetPromptsForChannel({},h.params()).compiledWidgets.length,0);
});

test('legacy hint without promptSpec has the same live, filtered bridge', () => {
  const w = probe('L2-02',{ sidecarSpec:{ buildPromptHint:b => 'legacy-'+byId(b.getActiveSubFortunes()).join() } });
  const h = harness([211,122]);
  assert.match(buildActiveL2WidgetsPromptAddon(h.params()),new RegExp('legacy-'+id(122)));
  h.setHeld([122]);
  assert.equal(buildActiveL2WidgetsPromptAddon({ ...h.params(),targetWidgetId:w.id,debugForceUnlock:true }),'');
});

test('03 separates names shared by hero and character and only merges the selected slice, including real rollback', async () => {
  const w = registerL2Widget(scan);
  const h = harness([...keys,457]);
  const reports = { 'user::云': { targetKey:'user::云', sensitivityScore:66 },
    'char::云': { targetKey:'char::云', sensitivityScore:88 },
    'char::乙': { targetKey:'char::乙', sensitivityScore:71 } };
  h.state[w.id] = { reports:structuredClone(reports), queuedMainTargets:[{ key:'char::乙',name:'乙' }],
    lastRequestedTarget:{ key:'char::乙',name:'乙' }, scanning:true };
  const a = h.bridge(w,subject('云'));
  const self = h.bridge(w);
  assert.equal(w.getBadge(a,subject('云')), '88');
  assert.equal(w.getBadge(self,internal),'66');
  assert.deepEqual(Object.keys(a.getWidgetState().reports),['char::云']);
  assert.equal(a.getWidgetState().scanning,false);
  assert.deepEqual(a.getWidgetState().queuedMainTargets,[]);
  for (const bad of [{ targetKey:'user::云' },{ targetName:'乙' },{ batch:{ reports:{ 'char::乙':{} } } },
    { targets:[{ key:'char::云', name:'乙' }] },{ targets:[{ key:'char::乙',name:'云' }] }]) {
    assert.equal((await a.enqueueAction(bad)).ok,false,JSON.stringify(bad));
  }
  const action = await a.enqueueAction({ targetKey:'char::云',targetName:'云',targetSide:'char' });
  assert.ok(action.ok);
  const meta = { requestId:action.queued.id };
  assert.deepEqual(h.ingest(w,{ reports:{'user::云':{sensitivityScore:98}} },meta),[]);
  assert.deepEqual(h.ingest(w,{ reports:{'char::云':{targetName:'乙',sensitivityScore:98}} },meta),[]);
  assert.deepEqual(h.ingest(w,{ reports:{'char::云':{targetKey:'char::云',targetName:'云',sensitivityScore:91}} },meta),[w.id]);
  assert.equal(h.state[w.id].reports['char::云'].sensitivityScore,91);
  assert.deepEqual(h.state[w.id].reports['user::云'],reports['user::云']);
  assert.deepEqual(h.state[w.id].reports['char::乙'],reports['char::乙']);
  assert.equal(getWidgetPendingBuffer(w.id).length,0);
  h.authorize(null);
  setL2WidgetEnabled(w.id,false);
  const packet = h.packet(w,{});
  assert.deepEqual(dispatchL2WidgetsRollbackFloor(packet).notifiedIds,[w.id]);
  assert.deepEqual(h.state[w.id].reports,reports);
  assert.deepEqual(a.getWidgetState(),{});
});

test('04 real sidecar update preserves unrelated contracts, hero and history after disabled rollback', async () => {
  const w = registerL2Widget(crest);
  const h = harness([604]);
  const contracts = { 'char::甲': { targetName:'甲',currentPartner:'原值' },'char::乙':{ targetName:'乙', protected:true } };
  const original = { contracts,heroState:{ protected:true },bloodlineTargets:[{ targetName:'乙', protected:true }] };
  h.state[w.id] = structuredClone(original);
  const b = h.bridge(w,subject('甲'));
  const pending = await b.enqueueAction({ targetName:'甲', targetKey:'char::甲' });
  const meta = { requestId:pending.queued.id };
  assert.deepEqual(h.ingest(w,{ contracts:{'char::乙':{ targetName:'乙',currentPartner:'新值' }} },meta),[]);
  assert.deepEqual(h.ingest(w,{ contracts:{'char::甲':{ targetName:'甲',currentPartner:'新值' }} },meta),[w.id]);
  const current = h.state[w.id];
  assert.notDeepEqual(current.contracts['char::甲'],contracts['char::甲']);
  assert.deepEqual(current.contracts['char::乙'],contracts['char::乙']);
  assert.deepEqual(current.heroState,original.heroState);
  assert.deepEqual(current.bloodlineTargets,original.bloodlineTargets);
  setL2WidgetEnabled(w.id,false);
  h.authorize(null);
  assert.deepEqual(dispatchL2WidgetsRollbackFloor(h.packet(w,{})).notifiedIds,[w.id]);
  for (const k of Object.keys(original)) assert.deepEqual(h.state[w.id][k],original[k]);
});

test('queued actions cannot revive after an intervening loss, suppression, chat, swipe, toggle or target switch', async () => {
  for (const change of ['lost','suppressed','chip','chat','swipe','toggle','target','consent','replacement','absence','branch','rollback']) {
    clearL2Widgets();
    const effects = [];
    const w = probe('L2-03', { promptSpec:privateTemplate, sidecarSpec:{
      onIngestSidecar() { effects.push('ingest'); }, onRollbackFloor() { effects.push('rollback'); },
    } });
    const h = harness([...keys,457]);
    h.refresh().selectTarget('甲');
    const b = h.bridge(w,subject('甲'));
    const request = { targetName:'甲',kind:'scan_single',targetKey:'char::甲' };
    const { queued } = await b.enqueueAction(request);
    assert.ok(queued?.id,change);
    const initial = h.packet(w,{targetName:'甲'},{requestId:queued.id});
    switch (change) {
      case 'lost': h.setHeld([457]); h.setHeld([...keys,457]); break;
      case 'suppressed':
      case 'chip': {
        const name = rows[change === 'chip' ? 457 : 325].name;
        h.stat.主角.气运[name].压制状态 = '借调';
        h.refresh();
        h.stat.主角.气运[name].压制状态 = '正常';
        h.refresh();
        break;
      }
      case 'chat': h.refresh({chatId:'B'}); h.refresh({chatId:'A'}); h.authorize(); break;
      case 'swipe': h.refresh({swipe:1}); h.refresh({swipe:0}); break;
      case 'toggle': setL2WidgetEnabled(w.id,false); setL2WidgetEnabled(w.id,true); break;
      case 'target': h.refresh().selectTarget('乙'); h.refresh().selectTarget('甲'); break;
      case 'consent': h.authorize(null); h.authorize(); break;
      case 'replacement': unregisterL2Widget(w.id); registerL2Widget(w); break;
      case 'absence': h.refresh({inScene:{}}); h.refresh({inScene:{甲:{}}}); break;
      case 'branch': {
        h.stat.道侣.甲 = h.stat.人物.甲;
        delete h.stat.人物.甲;
        h.refresh();
        h.authorize();
        break;
      }
      case 'rollback': dispatchL2WidgetsRollbackFloor(h.packet(w,{})); break;
    }
    assert.equal(getPendingActionBuffersSignature(),'',change);
    assert.deepEqual(dispatchL2WidgetsSidecarIngest(initial).dispatchedIds,[],change);
    assert.deepEqual(h.ingest(w,{targetName:'甲'},{requestId:queued.id}),[],change);
    assert.deepEqual(h.ingest(w,{targetName:'甲'},{requestId:'legacy-old',isReprocess:true}),[],change);
    assert.equal(effects.includes('ingest'),false,change);
    b.setWidgetState({ reports:{'char::甲':{new:true}} });
    assert.deepEqual(h.writes,[],change);
    assert.equal((await b.enqueueAction(request)).ok,false,change);
  }
});

test('normal, extra, forced, headless, virtual and reconcile hooks share the same live restriction', async () => {
  const callbacks = [];
  const w = probe('L2-03', { promptSpec:privateTemplate,
    getVirtualCharacters: () => [{name:'CHECK_SCOPE'}],
    buildMainChatContext: () => 'CHECK_SCOPE',
    sidecarSpec:{ onReconcileStatData: (_meta,b) => callbacks.push(b.getActiveSubFortunes().map(c => c.id)) } });
  const h = harness([...keys,457]);
  const debug = { forceActivateTarget:true, targetWidgetId:w.id, widgetId:w.id,
    skipCanShow:true, debugForceUnlock:true, l2WidgetsPromptAddon:'OLD_ADDON' };
  const read = async () => {
    const ctx = { ...h.params(),...debug };
    const opts = ['main-chat','extra-api','immediate'].map(channel =>
      compileWidgetPromptsForChannel({},{...ctx,channel}).compiledWidgets.filter(w => w.active));
    const reconciled = await dispatchL2WidgetsReconcileStatData(ctx);
    const channels = [buildActiveL2WidgetsPromptAddon(ctx), buildImmediateL2ActionMessages(ctx),
      assembleExtraModelMessages({},ctx).messages, buildMode3NativeGeneratePayload({},ctx),
      buildMainChatTransientInjections({},false,ctx),collectL2VirtualCharacters(ctx),
      collectL2MainChatContexts(ctx),reconciled];
    assert.doesNotMatch(JSON.stringify(channels),/OLD_ADDON/);
    return {opts,channels};
  };
  const initial = await read();
  assert.ok(initial.opts.every(ws => ws.length===1));
  assert.match(JSON.stringify(initial.channels[1]),/CHECK_SCOPE/);
  assert.deepEqual(callbacks, [[id(457)]]);
  h.authorize(null);
  const denied = await read();
  assert.ok(denied.opts.every(ws => ws.length===0));
  assert.doesNotMatch(JSON.stringify(denied.channels),/CHECK_SCOPE|daoqu-yudie/);
  assert.equal(callbacks.length,1);
  h.authorize();
  h.setHeld([457]);
  assert.doesNotMatch(JSON.stringify((await read()).channels),/CHECK_SCOPE|daoqu-yudie/);
  assert.equal(callbacks.length,1);
});

test('away history is readable, an on-scene action and mismatched retry are rejected', async () => {
  const w = registerL2Widget(scan);
  const h = harness(keys);
  h.state[w.id] = { reports:{ 'char::乙':{ targetName:'乙',sensitivityScore:71 } } };
  const b = h.bridge(w,subject('乙'));
  assert.equal(b.getWidgetState().reports['char::乙'].sensitivityScore,71);
  assert.equal((await b.enqueueAction({ targetName:'乙',requiresPresence:true })).ok,false);
  assert.equal((await b.enqueueAction({ targetName:'乙',kind:'scan_single',targetSide:'char' })).ok,false);
  const {queued} = await h.bridge(w,subject('甲')).enqueueAction({ targetName:'甲',requiresPresence:true });
  const retry = (name,requestId) => buildImmediateL2ActionMessages({ ...h.params(subject(name)),
    widgetId:w.id, forceActivateTarget:true, meta:{requestId} });
  assert.ok(retry('甲',queued.id).length);
  assert.equal(retry('乙',queued.id).length,0);
  assert.equal(retry('甲','act_missing').length,0);
  h.refresh({ inScene:{} });
  assert.equal(retry('甲',queued.id).length,0);
  assert.equal(getWidgetPendingBuffer(w.id).length,0);
});

test('exact source IDs are rechecked on both queues and cannot grant an unspecified numeric settlement', async () => {
  const w = registerL2Widget(channel);
  const h = harness([211,122]);
  const b = h.bridge(w);
  const good = { feature:rows[122].feature,sourceIds:[id(122)] };
  for (const action of [{ ...good,sourceIds:[id(125)] },{ ...good,feature:'wrong' },
    { ...good,sourceIds:[id(122),id(122)] },{...good,settle:true}]) {
    assert.ok((await b.enqueueAction(action)).blocked);
  }
  assert.ok((await b.enqueueAction(good)).ok);
  h.setHeld([211]);
  assert.equal(getWidgetPendingBuffer(w.id).length,0);
  assert.ok((await b.enqueueAction(good)).blocked);
});

test('cache excludes every private alias without mutating the source', () => {
  const bags = ['l2Widgets','userSystems','ext_panels','latestFloorUserSystems','latestFloorL2Widgets'];
  const payload = Object.fromEntries(bags.map(key => [key,{ [scan.id]:{ note:'hidden' },[channel.id]:{keep:1} }]));
  payload.在场 = {甲:{ 弱点看破:'hidden',身份:'普通' }};
  const copy = structuredClone(payload);
  const cached = cacheableSidecar(payload);
  assert.doesNotMatch(JSON.stringify(cached),/hidden/);
  assert.ok(bags.every(b => cached[b][channel.id].keep === 1));
  assert.equal(cached.在场.甲.身份,'普通');
  assert.deepEqual(payload,copy);
});


test('an explicit age or status indicating a minor overrides the session checkbox', () => {
  for (const age of ['17 岁半','十七岁','未满十八岁','年龄：16周岁','１６ 歲','15 years','12','零岁','约十六','未成年']) {
    assert.equal(adultPossible(actor('女',age)),false,age);
  }
  for (const age of [18,'成年','一百一十七岁','三十岁','十八岁','117 岁','不详']) {
    assert.equal(adultPossible(actor('女',age)),true,String(age));
  }
  const w = registerL2Widget(scan);
  const h = harness(keys);
  h.stat.人物.甲.年龄 = '十七岁';
  h.authorize(['甲']);
  assert.equal(resolveWidgetAccess(w,h.stat,subject('甲')).panel,false);
  h.stat.主角.年龄 = '十七岁';
  h.authorize();
  assert.equal(resolveWidgetAccess(w,h.stat,internal).panel,false);
});

test('a visible report never authorizes direct item, fortune, stat or batch settlement', async () => {
  const w = registerL2Widget(scan);
  const h = harness(keys);
  const b = h.bridge(w,subject('甲'));
  assert.ok(b.getStatData().主角);
  for (const result of [await b.mutateStatData(()=>{}),await b.grantFortune('test'),
    await b.grantItem('test'),await b.grantRewards({})]) assert.ok(result?.blocked);
  assert.deepEqual(h.writes,[]);
});

test('only a matching receipt retires a queued request, including actions queued by a callback', async () => {
  let count=0;
  const w = probe('L2-03',{sidecarSpec:{onIngestSidecar(_payload,_meta,b) {
    count++;
    void b.enqueueAction({targetName:'甲',kind:'new'});
  }}});
  const h = harness(keys);
  const b = h.bridge(w,subject('甲'));
  const {queued:first} = await b.enqueueAction({targetName:'甲',kind:'one'});
  const {queued:second} = await b.enqueueAction({targetName:'甲',kind:'two'});
  assert.deepEqual(h.ingest(w,{targetName:'甲'},{requestId:second.id}),[w.id]);
  assert.deepEqual(getWidgetPendingBuffer(w.id).map(e=>e.kind),['one','new']);
  assert.equal(getWidgetPendingBuffer(w.id)[0].id,first.id);
  assert.deepEqual(h.ingest(w,{targetName:'甲'},{requestId:second.id}),[]);
  assert.equal(count,1);
});

test('same-name branch replacements do not inherit or overwrite 03 or 04 history after fresh consent', async () => {
  for (const entry of [scan,crest]) {
    clearL2Widgets();
    const w = registerL2Widget(entry);
    const h = harness([...keys,604]);
    const key='char::甲';
    const field = w.id===scan.id?'reports':'contracts';
    const old = {targetName:'甲',targetKey:key,marker:'OLD_BRANCH',sensitivityScore:68,currentPartner:'旧值'};
    h.state[w.id] = {[field]:{[key]:structuredClone(old)},v2:{version:2,other:'preserved'}};
    const read = () => h.bridge(w,subject('甲')).getWidgetState()[field]?.[key];
    assert.deepEqual(read(),old);
    assert.deepEqual(h.writes,[]);
    const move = (from,to) => {
      h.stat[to].甲=h.stat[from].甲;
      delete h.stat[from].甲;
      h.refresh();
      assert.equal(read(),undefined);
      h.authorize(['甲']);
    };
    move('人物','道侣');
    for (const make of makers) {
      const b=h.bridge(w,subject('甲'),make);
      assert.doesNotMatch(JSON.stringify(b.getWidgetState()),/OLD_BRANCH/);
    }
    assert.equal(read(),undefined);
    const b = h.bridge(w,subject('甲'));
    const {queued} = await b.enqueueAction({targetName:'甲',targetKey:key});
    const payload = {[field]:{[key]:{targetName:'甲',currentPartner:'新值',sensitivityScore:88}}};
    assert.deepEqual(h.ingest(w,payload,{requestId:queued.id}),[w.id]);
    assert.ok(read());
    assert.doesNotMatch(JSON.stringify(read()),/OLD_BRANCH/);
    assert.deepEqual(h.state[w.id][field][key],old);
    assert.equal(h.state[w.id].v2.other,'preserved');
    move('道侣','人物');
    assert.deepEqual(read(),old);
    move('人物','道侣');
    assert.ok(read());
    const meta=h.packet(w,{});
    h.authorize(null);
    setL2WidgetEnabled(w.id,false);
    assert.deepEqual(dispatchL2WidgetsRollbackFloor({...meta,statData:h.stat}).notifiedIds,[w.id]);
    assert.deepEqual(h.state[w.id][field][key],old);
    assert.deepEqual(h.state[w.id].v2,{version:2,other:'preserved'});
  }
});

test('03 an old saved draft does not reappear when a new action is queued for the same target',async()=>{
  const w=registerL2Widget(scan);
  const h=harness(keys);
  const fake={key:'char::甲',name:'甲',side:'char',focusNote:'OLD_NOTE'};
  h.state[w.id]={queuedMainTargets:[fake],lastRequestedTarget:fake,scanning:true};
  h.authorize(null);
  h.authorize(['甲']);
  const b=h.bridge(w,subject('甲'));
  assert.deepEqual(b.getWidgetState().queuedMainTargets,[]);
  assert.ok((await b.enqueueAction({targetName:'甲',targetKey:fake.key,kind:'scan_single',focusNote:'NEW_NOTE'})).ok);
  assert.doesNotMatch(JSON.stringify([b.getWidgetState(),buildActiveL2WidgetsPromptAddon(h.params(subject('甲')))]),/OLD_NOTE/);
  assert.equal(b.getWidgetState().queuedMainTargets.length,1);
  b.clearPendingActions();
  assert.deepEqual(b.getWidgetState().queuedMainTargets,[]);
});

test('16 rejects actions combining both ledgers even if both are visible',async()=>{
  const w=probe('L2-16');
  const h=harness([77,426],'男');
  h.authorize([],true);
  const b=h.bridge(w);
  assert.ok((await b.enqueueAction({publicLedger:{},patch:{vaultLedger:{}}})).blocked);
  assert.ok((await b.enqueueAction({publicLedger:{}})).ok);
  assert.ok((await b.enqueueAction({vaultLedger:{}})).ok);
});

test('settings and remote lists cannot show restricted options for an old target or an unregistered widget',async()=>{
  const {visibleWidgetOptions}=await import('../modules/hudLayout.js');
  const h=harness([...keys,332],'男');
  const host={getSnapshot:()=>({statData:h.stat})};
  const options=[channel.id,{id:scan.id},crest.id];
  const list=()=>visibleWidgetOptions(host,options);
  const ordinary=[channel.id];
  h.refresh().selectTarget('甲');
  assert.deepEqual(list(),ordinary);
  const w=registerL2Widget(scan);
  assert.deepEqual(list(),options.slice(0,2));
  h.refresh().selectTarget('丙');
  assert.deepEqual(list(),ordinary);
  h.refresh().selectTarget('甲');
  h.authorize(null);
  assert.deepEqual(list(),ordinary);
  h.authorize(['甲']);
  assert.deepEqual(list(),options.slice(0,2));
  unregisterL2Widget(w.id);
  assert.deepEqual(list(),ordinary);
});

test('stale UI callbacks and leaked queue objects cannot reopen a restricted view or cancel another request',async()=>{
  const w=registerL2Widget(scan);
  const h=harness(keys);
  const calls=[];
  const names=['notify','openSubModal','closeSubModal','navigateToPeer','openFateWorkbench',
    'resolvePortrait','evictDeadPortrait','openPortraitLightbox','abortExtraApiRequest'];
  for(const name of names) h.deps[name]=()=>calls.push(name);
  const b=h.bridge(w,subject('甲'));
  b.openSubModal({title:'active'});
  assert.deepEqual(calls,['openSubModal']);
  const {queued}=await b.enqueueAction({targetName:'甲',kind:'scan_single',extra:{value:1}});
  queued.extra.value=2;
  queued.id='different';
  const live=b.getPendingActions()[0];
  assert.equal(live.extra.value,1);
  assert.notEqual(live.id,queued.id);
  h.authorize(null);
  h.authorize();
  for(const name of names) b[name]('warning','PRIVATE');
  assert.deepEqual(calls,['openSubModal']);
});

test('public HUD snapshot preserves the VWD shape and hides forbidden raw reports while leaving MVU untouched',async()=>{
  const {createPluginApiBridge}=await import('../core/pluginApiBridge.js');
  const h=harness([211,325,352,426,431],'女',false);
  h.stat.主角.气运=[h.stat.主角.气运,'持有说明'];
  h.stat.主角=[h.stat.主角,'角色说明'];
  h.refresh();
  const copy=structuredClone(h.stat);
  const sidecarData={在场:{甲:{身份:'门人',印记:'PRIVATE'}},latestFloorL2Widgets:{[scan.id]:{value:'HISTORIC'}}};
  const {api,destroy}=createPluginApiBridge({win:{},adapter:{
    getSnapshot:()=>({activeOnDaoyuan:true,statData:h.stat,sidecarData}),
  }});
  const read=()=>{
    const snap=api.getSnapshot();
    assert.equal(snap.statData.主角[1],'角色说明');
    assert.equal(snap.statData.主角[0].气运[1],'持有说明');
    assert.equal(snap.sidecarData.在场.甲.身份,'门人');
    assert.doesNotMatch(JSON.stringify(snap.sidecarData),/HISTORIC/);
    return Object.keys(snap.statData.主角[0].气运[0]);
  };
  try {
    assert.deepEqual(read(),[rows[211].name]);
    assert.doesNotMatch(JSON.stringify(api.getSnapshot()),/PRIVATE/);
    h.authorize(['甲'],true);
    assert.deepEqual(read(),[rows[211].name,rows[325].name]);
    h.authorize(null);
    assert.deepEqual(read(),[rows[211].name]);
    assert.deepEqual(h.stat,copy);
    assert.equal(sidecarData.在场.甲.印记,'PRIVATE');
  } finally {destroy();}
});

test('a mislabeled legacy slot is neither exposed nor silently replaced during an unrelated update',()=>{
  for (const [entry,field] of [[scan,'reports'],[crest,'contracts']]) {
    clearL2Widgets();
    const w=registerL2Widget(entry);
    const h=harness([...keys,604]);
    const conflict={targetName:'乙',targetKey:'char::乙',opaque:'LEGACY_OTHER'};
    h.state[w.id]={[field]:{'char::甲':structuredClone(conflict)}};
    const b=h.bridge(w,subject('甲'));
    assert.deepEqual(b.getWidgetState()[field],{});
    b.setWidgetState({lastKnownFloor:8});
    assert.deepEqual(h.state[w.id][field]['char::甲'],conflict);
    b.setWidgetState({[field]:{'char::甲':{targetName:'甲',marker:'NEW'}}});
    assert.deepEqual(h.state[w.id][field]['char::甲'],conflict);
    assert.equal(b.getWidgetState()[field]['char::甲'].marker,'NEW');
    assert.doesNotMatch(JSON.stringify(b.getWidgetState()),/LEGACY_OTHER/);
  }
});

test('a declared other branch, target or side cannot hide inside a recognized report or contract',async()=>{
  const h=harness(keys);
  const w=registerL2Widget(scan);
  const b=h.bridge(w,subject('甲'));
  for(const attempt of [
    {targetName:'甲',targetRef:'OTHER'},
    {reports:{'char::甲':{name:'乙'}}},
    {contracts:{'char::甲':{targetSide:'user'}}},
    {reports:[{name:'乙'}]},
  ]) assert.ok((await b.enqueueAction(attempt)).blocked,JSON.stringify(attempt));
  assert.deepEqual(b.getPendingActions(),[]);
});

test('16 typed sources, pending action and incoming ledger must agree even with permission for both',async()=>{
  const replies=[];
  const w=probe('L2-16',{sidecarSpec:{onIngestSidecar(payload){replies.push(payload);}}});
  const h=harness([77,426],'男');
  h.authorize([],true);
  const b=h.bridge(w);
  const pub={sourceIds:[id(77)],feature:rows[77].feature,publicLedger:{value:1}};
  assert.ok((await b.enqueueAction({...pub,publicLedger:undefined,vaultLedger:{}})).blocked);
  const {queued}=await b.enqueueAction(pub);
  assert.ok(queued?.id);
  const meta={requestId:queued.id};
  assert.deepEqual(h.ingest(w,{vaultLedger:{value:2}},meta),[]);
  assert.equal(replies.length,0);
  assert.deepEqual(h.ingest(w,{publicLedger:{value:3}},meta),[w.id]);
  assert.deepEqual(replies,[{publicLedger:{value:3}}]);
});
