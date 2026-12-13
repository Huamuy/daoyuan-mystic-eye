import assert from 'node:assert/strict';
import test, { afterEach, beforeEach } from 'node:test';
import { createStHostAdapter } from '../core/stHostAdapter.js';
import { snapshotAccess, eligibleTargets } from '../modules/fortuneSession.js';
import { FORTUNE_ROUTES as rows } from '../modules/fortuneRoutes.js';
import { clearL2Widgets, createL2WidgetBridge, getWidgetPendingBuffer, registerL2Widget,
  setL2WidgetEnabled, L2_WIDGET_METADATA_KEY } from '../modules/l2WidgetRegistry.js';
import scan from '../modules/l2Widgets/daoqu-yudie.js';
import lingxi from '../modules/l2Widgets/tianming-zaohua-tai.js';
import channel from '../modules/l2Widgets/xiuzhen-chat-group.js';

const extraKey = 'daoyuan_extra_sidecar_v1';
const config = { provider:'st-native',stNativeConfirmed:true,enabled:true,autoParseOnMissing:true };
const sidecar = data => '<MysticEyeData>' + JSON.stringify(data) + '</MysticEyeData>';
const targets = { 甲:{ 性别:'女',年龄:26 }, 乙:{ 性别:'女',年龄:33 } };
const inventory = (...ids) => Object.fromEntries(ids.map(i => [rows[i].name,{id:rows[i].id,效果:rows[i].cardText}]));
const reply = (name='甲') => sidecar({ 在场:{ [name]:{ 心声:'DELAYED_BODY' } }, l2Widgets:{
  [scan.id]:{ reports:{ ['char::'+name]:{ targetName:name, targetKey:'char::'+name, sensitivityScore:88 } } },
} });
const adapters = [];
beforeEach(() => clearL2Widgets());
afterEach(() => {
  for (const a of adapters.splice(0)) a.destroy();
  clearL2Widgets();
});

// Execute the production adapter, parser, compiler, cache and registry. Only
// TavernHelper's transport and the enclosing ST window are test doubles.
function host() {
  const stat = { 世界:{ 当前地点:'测试' }, 主角:{姓名:'云',性别:'女',年龄:27,境界:'金丹期',
    气运:inventory(325,353,381,457,211) },人物:structuredClone(targets) };
  const ctx = {
    chatId:'A', name2:'《道渊》v5.6', extensionSettings:{},chatMetadata:{},
    chat:[{mes:'开局'}, {mes:'测试 '+sidecar({在场:{甲:{身份:'修士'}}}),swipe_id:0,variables:[{stat_data:stat}]}],
  };
  let writes = 0;
  const requests = [];
  const win = {
    SillyTavern: {getContext:()=>ctx},
    Mvu: {
      getMvuData: scope => ctx.chat[scope.message_id]?.variables?.[0],
      async replaceMvuData() { writes++; },
    },
    TavernHelper:{ generateRaw(args) {
      const gate = Promise.withResolvers();
      requests.push({...gate,args});
      return gate.promise;
    } },
  };
  const a = createStHostAdapter({win,lazyManifestOverride:[]});
  adapters.push(a);
  const snap = () => a.getSnapshot();
  const current = () => snapshotAccess(snap().statData);
  function grant(allow=true) {
    const info = current();
    assert.equal(info.apply(allow ? { permission:true,heroAdult:true,
      targets:eligibleTargets(info.stat).filter(t=>t.name==='甲').map(t=>t.ref) } : null), true);
    current();
  }
  const b = (w, targetCharName='甲') => createL2WidgetBridge(w,{
    getStatData:()=>snap().statData, getWidgetState:a.getL2WidgetState, setWidgetState:a.setL2WidgetState,
    side:targetCharName?'char':'user',targetCharName,triggerImmediateAction:a.triggerImmediateL2Action,
  });
  const issue = async w => {
    const {queued} = await b(w).enqueueAction({kind:'scan_single', targetKey:'char::甲',targetSide:'char',targetName:'甲'});
    assert.ok(queued?.id);
    return queued;
  };
  return {a,ctx,stat,snap,current,grant,b,issue,requests,writes:()=>writes};
}

async function sent(h, expected=1) {
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.requests.length,expected);
  return h.requests.at(-1);
}

test('real host caches only the public part of old metadata and per-swipe fallbacks', () => {
  const h = host();
  const old = {l2Widgets:{[scan.id]:{marker:'OLD_SCAN'},[channel.id]:{text:'PLAIN'}},
    latestFloorUserSystems:{[scan.id]:{marker:'OLD_SCAN'}},在场:{甲:{弱点看破:'OLD_SCAN'}}};
  h.ctx.chatMetadata[extraKey] = { 'A::1::s0': {payload:structuredClone(old)} };
  h.ctx.chat[1].mes = '无新侧车';
  h.ctx.chat[1].extra = { nyp_mystic_eye:{0:structuredClone(old)} };
  const stored = JSON.stringify(h.ctx.chatMetadata[extraKey]);
  const w = registerL2Widget(scan);
  for (const permitted of [false,true,false]) {
    if (permitted || h.current().permission) h.grant(permitted);
    const serialized = JSON.stringify(h.snap().sidecarData);
    assert.doesNotMatch(serialized,/OLD_SCAN/);
    assert.match(serialized,/PLAIN/);
    assert.deepEqual(h.a.ingestLatestL2WidgetSidecars().dispatchedIds,[]);
  }
  assert.equal(JSON.stringify(h.ctx.chatMetadata[extraKey]),stored);
  assert.deepEqual(h.a.getL2WidgetState(w.id),{});
  assert.equal(h.writes(),0);
  assert.equal(h.requests.length,0);
});

for (const mode of ['silent','extra','forced']) {
  const start = (h,w,queued) => mode==='silent'
    ? h.a.triggerImmediateL2Action(w.id,queued)
    : mode==='extra' ? h.a.runImmediateL2WidgetAnalysis({
      widgetId:w.id,requestId:queued.id,targetCharName:'甲',overrideConfig:config,
    }) : h.a.runExtraSidecarAnalysis({overrideConfig:config,force:true});

  test(mode+' adapter accepts a valid reply once and restores the original floor when disabled', async () => {
    const w = registerL2Widget(scan);
    const h = host();
    h.grant();
    const queued = await h.issue(w);
    const pending = start(h,w,queued);
    const req = await sent(h);
    assert.match(JSON.stringify(req.args),/daoqu-yudie/);
    req.resolve(reply());
    const res = await pending;
    assert.ok(res.ok,res.reason || res.error);
    assert.equal(h.a.getL2WidgetState(w.id).reports['char::甲'].sensitivityScore,88);
    assert.equal(getWidgetPendingBuffer(w.id).length,0);
    assert.doesNotMatch(JSON.stringify(h.ctx.chatMetadata[extraKey] || {}),/daoqu-yudie|sensitivityScore/);
    assert.deepEqual(h.a.ingestLatestL2WidgetSidecars().dispatchedIds,[]);
    h.grant(false);
    setL2WidgetEnabled(w.id,false);
    const meta = h.a.getLatestFloorMeta();
    const before = structuredClone(h.ctx.chatMetadata);
    assert.deepEqual(h.a.handleFloorRollback({...meta,chatId:'old'}).notifiedIds,[]);
    assert.deepEqual(h.ctx.chatMetadata,before);
    assert.deepEqual(h.a.handleFloorRollback(meta).notifiedIds,[w.id]);
    assert.deepEqual(h.a.getL2WidgetState(w.id).reports,{});
    assert.equal(h.writes(),0);
    assert.equal(h.requests.length,1);
  });

  test(mode+' drops stale replies before metadata, cache, callbacks or MVU writes', async () => {
    for (const change of ['chat','floor','swipe','consent','target','key','disabled']) {
      clearL2Widgets();
      const w = registerL2Widget(scan);
      const h = host();
      h.grant();
      h.current().selectTarget('甲');
      const action = await h.issue(w);
      const pending = start(h,w,action);
      const req = await sent(h);
      if (change==='chat') {
        h.ctx.chatId='B';
        h.ctx.chatMetadata={};
      } else if (change==='floor') h.ctx.chat.push({mes:'下一层'});
      else if (change==='swipe') h.ctx.chat[1].swipe_id=1;
      else if (change==='consent') { h.grant(false); h.grant(); }
      else if (change==='target') { h.current().selectTarget('乙'); h.current().selectTarget('甲'); }
      else if (change==='key') {
        const owned = h.stat.主角.气运;
        h.stat.主角.气运={};
        h.snap();
        h.stat.主角.气运=owned;
      } else { setL2WidgetEnabled(w.id,false); setL2WidgetEnabled(w.id,true); }
      h.snap();
      const previous = structuredClone(h.ctx.chatMetadata);
      req.resolve(reply());
      const res = await pending;
      assert.ok(res.blocked,change+' '+JSON.stringify({ok:res.ok,reason:res.reason,error:res.error}));
      assert.deepEqual(h.ctx.chatMetadata,previous,change);
      assert.equal(getWidgetPendingBuffer(w.id).length,0,change);
      assert.ok(!h.ctx.chatMetadata[L2_WIDGET_METADATA_KEY]?.[w.id],change);
      assert.doesNotMatch(JSON.stringify(h.snap().sidecarData),/DELAYED_BODY/,change);
      assert.equal(h.writes(),0);
      assert.equal(h.requests.length,1);
    }
  });
}

test('real host rejects revoked or stale forced retries without starting any requests', async () => {
  const w = registerL2Widget(scan);
  const h = host();
  h.grant();
  const queued = await h.issue(w);
  h.grant(false);
  for (const allow of [false,true]) {
    if (allow) h.grant();
    const results = await Promise.all([h.a.triggerImmediateL2Action(w.id,queued),
      h.a.runImmediateL2WidgetAnalysis({widgetId:w.id,requestId:queued.id,overrideConfig:config,debugForceUnlock:true})]);
    assert.ok(results.every(r=>r.blocked));
  }
  assert.equal(h.writes(),0);
  assert.equal(h.requests.length,0);
});

test('01 self-side resonance still reaches its own transport once', async () => {
  const w = registerL2Widget(lingxi);
  const h = host();
  const b = h.b(w,'');
  const {queued} = await b.enqueueAction({kind:'zaohua-resonance',targetCharName:'灵汐',text:'测试'});
  const pending = h.a.triggerImmediateL2Action(w.id,queued);
  const req = await sent(h);
  req.resolve(sidecar({l2Widgets:{[w.id]:{echoReply:'收到'}}}));
  assert.equal((await pending).ok,true);
  assert.equal(h.requests.length,1);
});

test('freshly queued actions cannot re-ingest an older report from a raw floor, a copy or a reprocess', async () => {
  const w = registerL2Widget(scan);
  const h = host();
  h.ctx.chat[1].mes = reply();
  h.grant();
  const action = await h.issue(w);
  const copy = JSON.parse(reply().replace(/<[^>]*>/g,''));
  const baseline = structuredClone(h.ctx.chatMetadata);
  for (const [data, meta] of [
    [null,{source:'character-rendered'}], [copy,{source:'reprocess-variables',isReprocess:true}],
    [copy,{requestId:'extra_force_1_1'}], [copy,{requestId:'act_old'}],
  ]) assert.deepEqual(h.a.ingestLatestL2WidgetSidecars(data,meta).dispatchedIds,[]);
  assert.deepEqual(getWidgetPendingBuffer(w.id).map(x=>x.id),[action.id]);
  assert.deepEqual(h.ctx.chatMetadata,baseline);
  assert.equal(h.writes(),0);
  assert.equal(h.requests.length,0);
});

test('main chat binds only actions actually sent for the next response and consumes each report once', async () => {
  for (const mode of ['sent','streaming','skipped','changed','preview','no-injection']) {
    clearL2Widgets();
    const w = registerL2Widget(scan);
    const h = host();
    h.grant();
    const action = await h.issue(w);
    h.ctx.chat.push({mes:'进行检查',is_user:true});
    const event = { chat:[{role:'user',content:'进行检查'}] };
    if (mode==='preview') h.a.getL2WidgetsPromptAddon?.();
    else if (mode!=='no-injection') {
      const run = h.a.injectMainChatPromptsOnReady(event,mode==='skipped');
      if (mode==='skipped') assert.equal(run.injectedCount,0);
      else {
        assert.ok(run.injectedCount>0);
        assert.match(JSON.stringify(event.chat),/daoqu-yudie/);
      }
    }
    if (mode==='changed') {
      h.grant(false);
      h.grant();
      assert.notEqual((await h.issue(w)).id,action.id);
    }
    if (mode==='streaming') {
      h.a.setHostStreaming(true);
      h.ctx.chat.push({mes:'尚未完成',swipe_id:0});
      h.snap();
      h.a.ingestLatestL2WidgetSidecars();
      assert.equal(getWidgetPendingBuffer(w.id).length,1);
      h.ctx.chat.pop();
      h.a.setHostStreaming(false);
    }
    const delivered = mode==='sent'||mode==='streaming';
    h.ctx.chat.push({mes:reply(),swipe_id:0,variables:[{stat_data:structuredClone(h.stat)}]});
    const ingest = () => h.a.ingestLatestL2WidgetSidecars(null,{source:'message-received'}).dispatchedIds;
    assert.deepEqual(ingest(),delivered?[w.id]:[],mode);
    assert.deepEqual(ingest(),[]);
    assert.equal(getWidgetPendingBuffer(w.id).length,0,mode);
    const score = h.a.getL2WidgetState(w.id).reports?.['char::甲']?.sensitivityScore;
    assert.equal(score,delivered?88:undefined,mode);
    assert.equal(h.writes(),0);
    assert.equal(h.requests.length,0);
  }
});
