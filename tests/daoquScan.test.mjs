import test from 'node:test';
import assert from 'node:assert/strict';
import { createStHostAdapter } from '../core/stHostAdapter.js';
import { snapshotAccess, eligibleTargets } from '../modules/fortuneSession.js';
import { FORTUNE_ROUTES as routes } from '../modules/fortuneRoutes.js';
import { clearL2Widgets, registerL2Widget, unregisterL2Widget, setL2WidgetEnabled, createL2WidgetBridge, getWidgetPendingBuffer, getActionLedgerSnapshot,
  L2_WIDGET_METADATA_KEY as key } from '../modules/l2WidgetRegistry.js';
import scan from '../modules/l2Widgets/daoqu-yudie.js';

const id = scan.id;
const inactive = { 'char::乙': { targetName:'乙', sensitivityScore:31 } };
const tag = data => '<MysticEyeData>' + JSON.stringify(data) + '</MysticEyeData>';
const scene = { 在场:{ 甲:{身份:'修士'} } };
const report = (name = '甲', score = 74) => ({ ['char::' + name]: {
  targetName:name, side:'char', sensitivityScore:score,
} });
const envelope = (reports = report()) => ({ l2Widgets:{ [id]:{reports} } });
const flush = () => new Promise(resolve => setImmediate(resolve));
const request = { kind:'scan_single', targetKey:'char::甲', targetName:'甲', targetSide:'char', text:'扫描甲' };

function fixture(t, { initial = scene, extra = false, save, gender = '男', allow, prior, size=3, edit } = {}) {
  clearL2Widgets();
  const widget = registerL2Widget(scan);
  const stat = { 世界:{当前地点:'山谷'}, 主角:{姓名:'云', 性别:gender, 年龄:30, 境界:'金丹期',
    气运:Object.fromEntries([325,332,353,381].map(i => [routes[i].name,{id:routes[i].id,效果:routes[i].cardText}])) },
    道侣:{甲:{性别:'女',年龄:26},乙:{性别:'女',年龄:29}},人物:{丙:{性别:'女',年龄:28}} };
  edit?.(stat);
  const ui={mainChatBatchSize:size};
  const floor = data => ({mes:data ? tag(data) : '正文',swipe_id:0,variables:[{stat_data:structuredClone(stat)}]});
  const ctx = {chatId:'A', name2:'《道渊》v5.7.1', extensionSettings:{},
    chat:[floor(prior),floor(initial)], chatMetadata:{[key]:{[id]:{reports:{...report('甲',26),...structuredClone(inactive)}}}},
    saveMetadata:save || (async()=>true)};
  const calls = [], notices = [];
  const win = {SillyTavern:{getContext:()=>ctx},
    Mvu:{getMvuData:s=>ctx.chat[s.message_id]?.variables?.[0],replaceMvuData:()=>assert.fail('不得修改原卡')},
    TavernHelper:{generateRaw(args){const gate=Promise.withResolvers();calls.push({...gate,args});return gate.promise;}}};
  const a = createStHostAdapter({win,lazyManifestOverride:[]});
  t.after(()=>{a.destroy();clearL2Widgets();});
  if (extra) a.onUpdateSettings({extraApi:{enabled:true,provider:'st-native',stNativeConfirmed:true,autoParseOnMissing:true}});
  const snap = () => a.getSnapshot();
  const binding = () => snapshotAccess(snap().statData);
  if (allow) binding().apply({permission:true,heroAdult:true,targets:eligibleTargets(binding().stat)
    .filter(person=>allow.includes(person.name)).map(person=>person.ref)});
  const bridge = (name='甲') => createL2WidgetBridge(widget, {
    getStatData:()=>snap().statData, getWidgetState:wid=>a.getL2WidgetState(wid),
    setWidgetState:(wid,patch)=>a.setL2WidgetState(wid,patch),
    getUiSettings:()=>ui,setUiSettings:(_,patch)=>Object.assign(ui,patch),
    side:name?'char':'user',targetCharName:name,getOutputMode:a.getOutputMode,
    triggerImmediateAction:a.triggerImmediateL2Action,notify:(level,text)=>notices.push({level,text}),
  });
  const b=bridge();
  const listeners={};
  const el={innerHTML:'',getRootNode:()=>({}),addEventListener:(k,f)=>{listeners[k]=f;},removeEventListener(){}};
  const off=scan.mount(el,b,{side:'char',charName:'甲'});
  if(typeof off==='function') t.after(off);
  const click=async act=>{
    const button={nodeType:1,getAttribute:()=>act,closest:sel=>sel===(typeof act==='number'?'[data-dqyd-batch-size]':'[data-dqyd-act]')?button:null};
    listeners.click({target:button});
    await flush();
  };
  const inject=async (text='继续')=>{
    ctx.chat.push({is_user:true,mes:text});
    a.setHostStreaming(true);
    const e={chat:[{role:'user',content:text}]};
    await a.injectMainChatPromptsOnReady(e,false);
    return JSON.stringify(e.chat);
  };
  const receive=(data,source='message-received')=>{
    a.setHostStreaming(false);
    ctx.chat.push(floor(data));
    return a.ingestLatestL2WidgetSidecars(null,{source});
  };
  const read=()=>a.getL2WidgetState(id);
  const score=()=>read().reports['char::甲'].sensitivityScore;
  const pending=()=>getWidgetPendingBuffer(id);
  return {a,b,ctx,snap,binding,calls,notices,click,bridge,inject,receive,read,score,pending,floor,el};
}

test('W03 酒馆预览和重试预览不能抢走下轮点名或提前绑定回复楼层',async t=>{
  const h=fixture(t);
  await h.click('queue-single');
  const actionId=h.pending()[0].actionId;
  for(const retry of [false,true]){
    if(retry)assert.ok((await h.bridge().retryAction(actionId,{channel:'main-chat'})).ok);
    const before=getActionLedgerSnapshot();
    for(const flag of ['dryRun','isPreview']){
      const preview={chat:[{role:'user',content:'预览'}],[flag]:true};
      await h.a.injectMainChatPromptsOnReady(preview,false);
      assert.deepEqual(getActionLedgerSnapshot(),before,flag);
    }
    const sent=await h.inject();
    assert.match(sent,/char::甲/);
    const ledger=getActionLedgerSnapshot();
    const attempt=ledger.attemptsById[ledger.actionsById[actionId].activeRequestId];
    assert.equal(attempt.expectedReplyFloor,String(h.ctx.chat.length));
    assert.equal(attempt.injected,true);
    h.receive(retry?envelope():scene);
    await flush();
  }
  assert.equal(h.score(),74);
  assert.deepEqual(h.pending(),[]);
});

test('W03 主聊跳过点名后不接受未请求的报告，保留原动作供手动重试',async t=>{
  const h=fixture(t);
  await h.click('queue-single');
  const actionId=h.pending()[0].actionId;
  for(const staged of [false,true]){
    if(staged)assert.ok((await h.bridge().retryAction(actionId,{channel:'main-chat'})).ok);
    h.a.setExtraAnalysisLock(true);
    assert.doesNotMatch(await h.inject(),/daoqu-yudie/);
    h.a.setExtraAnalysisLock(false);
    const msg=h.floor(null);
    h.ctx.chat.push(msg);
    h.snap();
    msg.mes=tag(envelope(report('甲',92)));
    h.a.setHostStreaming(false);
    h.a.ingestLatestL2WidgetSidecars(null,{source:'message-received'});
    await flush();
    assert.equal(h.score(),26);
    assert.equal(h.pending()[0]?.actionId,actionId);
    assert.equal(h.pending()[0]?.status,'retryable');
    const skipped=getActionLedgerSnapshot().actionsById[actionId];
    assert.match(skipped.lastError,/未随正文发送/);
    assert.equal(skipped.allowedChannel,'main-chat');
    assert.equal(skipped.attemptIds.length,Number(staged));
  }
  assert.ok((await h.bridge().retryAction(actionId,{channel:'main-chat'})).ok);
  assert.match(await h.inject(),/char::甲/);
  h.receive(envelope());
  await flush();
  assert.equal(h.score(),74);
  assert.deepEqual(h.pending(),[]);
  assert.equal(h.calls.length,0);
});

for (const missing of ['omitted','late','bare','prior']) {
  test('W03 单人随正文保留已核验目标 · '+missing,async t=>{
    const h=fixture(t,missing==='prior'?{prior:scene,initial:null}:{});
    await h.click('queue-single');
    assert.equal(h.pending().length,1);
    assert.match(await h.inject(),/daoqu-yudie/);
    if(missing==='late'){
      h.a.setHostStreaming(false);
      h.ctx.chat.push(h.floor(null));
      h.snap();
      h.ctx.chat.pop();
    }
    const data=missing==='late'?{...scene,...envelope()}:envelope();
    if(missing==='bare'){
      h.ctx.chat.push({...h.floor(null),mes:JSON.stringify(data)});
      h.a.setHostStreaming(false);
      h.a.ingestLatestL2WidgetSidecars(null,{source:'message-received'});
    }else h.receive(data);
    await flush();
    assert.equal(h.score(),74);
    assert.deepEqual(h.pending(),[]);
    assert.deepEqual(h.read().reports['char::乙'],inactive['char::乙']);
    assert.deepEqual(h.a.ingestLatestL2WidgetSidecars().dispatchedIds,[]);
    assert.deepEqual(h.a.handleFloorRollback(h.a.getLatestFloorMeta()).notifiedIds,[id]);
    assert.equal(h.score(),26);
  });
}

for (const kind of ['away','empty','lost','revoke','switch','branch','identity','explicitFalse']) {
  test('W03 不得保留失去资格的旧请求 · '+kind,async t=>{
    const h=fixture(t);
    await h.click('queue-single');
    assert.match(await h.inject(),/daoqu-yudie/);
    const data=envelope();
    if(kind==='away')data.在场={乙:{}};
    if(kind==='empty')data.在场={};
    if(kind==='revoke')h.binding().apply(null);
    if(kind==='switch')h.ctx.chatId='B';
    if(kind==='branch')h.binding().selectTarget('乙');
    const msg=h.floor(data);
    const st=msg.variables[0].stat_data;
    if(kind==='lost')st.主角.气运={};
    if(kind==='identity')st.道侣.甲.id='新身份';
    if(kind==='explicitFalse')st.道侣.甲.在场=false;
    h.ctx.chat.push(msg);
    h.a.setHostStreaming(false);
    h.a.ingestLatestL2WidgetSidecars(null,{source:'message-received'});
    await flush();
    assert.equal(h.score(),26);
  });
}

test('W03 界面不能把拒绝入队说成成功',async t=>{
  const h=fixture(t,{initial:{在场:{乙:{}}}});
  await h.click('queue-single');
  assert.equal(h.pending().length,0);
  assert.ok(h.notices.some(n=>n.level!=='success' && /在场|离场|目标/.test(n.text)));
  assert.ok(!h.notices.some(n=>n.level==='success'));
});

for(const extra of [false,true]){
  test('W03 即时扫描确认已保存且不残留待核对 · extra='+extra,async t=>{
    const h=fixture(t,{extra});
    const result=h.b.enqueueAction(request,{immediate:true});
    await flush();
    assert.equal(h.calls.length,1);
    h.calls[0].resolve(tag(envelope()));
    const out=await result;
    assert.equal(out.ok,true,out.error);
    assert.equal(h.score(),74);
    assert.deepEqual(h.pending(),[]);
    assert.ok(!h.notices.some(n=>/未保存/.test(n.text)));
    assert.equal(h.read().v2.preMigrationBackup.widgetId,id);
    assert.equal(h.read().v2.actionLedger,undefined);
  });
}

for(const extra of [false,true]){
  for(const ok of [false,true]){
    test('W03 旧版直连即时传输也须等实际保存才清待办 · extra='+extra+' ok='+ok,async t=>{
      const gate=Promise.withResolvers();
      const h=fixture(t,{extra,save:()=>gate.promise});
      const {queued}=await h.b.enqueueAction(request);
      const transport=h.a.triggerImmediateL2Action(id,queued);
      await flush();
      assert.equal(h.calls.length,1);
      h.calls[0].resolve(tag(envelope()));
      await flush();
      assert.equal(h.pending()[0]?.status,'sending');
      gate.resolve(ok);
      await transport;
      await flush();
      assert.equal(h.score(),ok ? 74 : 26);
      assert.deepEqual(h.pending().map(row=>row.status),ok ? [] : ['needs_review']);
      assert.equal(h.calls.length,1);
    });
  }
}

test('W03 即时保存失败不重复发模型，不假报成功',async t=>{
  const h=fixture(t,{extra:true,save:async()=>false});
  const result=h.b.enqueueAction(request,{immediate:true});
  await flush();
  assert.equal(h.calls.length,1);
  h.calls[0].resolve(tag(envelope()));
  const out=await result;
  assert.equal(out.ok,false);
  assert.equal(h.calls.length,1);
  assert.equal(h.score(),26);
  assert.equal(h.pending()[0]?.status,'needs_review');
  assert.ok(!h.notices.some(n=>n.level==='success'));
  h.ctx.saveMetadata=async()=>true;
  const saved=await h.bridge().resaveUnconfirmedResult(h.pending()[0].id);
  assert.ok(saved.ok,saved.reason);
  assert.equal(h.calls.length,1);
  assert.equal(h.score(),74);
  assert.deepEqual(h.pending(),[]);
});

const all={在场:{甲:{},乙:{},丙:{}}};
const allReports={...report(),...report('乙',64),...report('丙',55)};
for (const gender of ['女修','女子','女性（人族）','female']) {
  test('W03 明确性别的道侣能点名并写回 · '+gender,async t=>{
    const h=fixture(t,{edit:s=>{s.道侣.甲.性别=gender;}});
    await h.click('queue-single');
    const prompt=JSON.parse(await h.inject()).map(m=>m.content).join('\n');
    assert.ok(prompt.includes('"reports":{"char::甲"'));
    assert.ok(!prompt.includes('女修名或user::女修主角名'));
    h.receive(envelope());
    await flush();
    assert.equal(h.score(),74);
    assert.equal(h.binding().stat.道侣.甲.性别,gender);
  });
}

test('W03 道侣人族血脉描述不视为灵宠，明确灵宠、未知与混写仍拒绝',async t=>{
  const h=fixture(t,{initial:all,edit:s=>{
    s.道侣.甲.种族='人族（神兽血脉）';
    s.道侣.乙={性别:'女',种族:'人族（神兽血脉）',是灵宠:true};
    s.道侣.丁={性别:'未知',外观:'女修'};
    s.道侣.戊={性别:'女（男）'};
    s.道侣.己={性别:'女',种族:'神兽'};
    s.道侣.庚={性别:'女',种族:'灵宠'};
    s.玉简={丁:{性别:'女'}};
    s.绝色榜={丁:{排名:1}};
  }});
  assert.deepEqual(eligibleTargets(h.binding().stat).map(x=>x.name).sort(),['丙','甲']);
  await h.click('queue-single');
  assert.match(await h.inject(),/char::甲/);
  h.receive(envelope());
  await flush();
  assert.equal(h.score(),74);
});

test('W03 已有未回复的用户留言时，未发送的点名仍能手动重试',async t=>{
  const h=fixture(t);
  h.ctx.chat.push({is_user:true,mes:'未回复的上一条'});
  await h.click('queue-single');
  const action=h.pending()[0];
  assert.ok(action);
  h.a.setExtraAnalysisLock(true);
  await h.inject();
  h.a.setExtraAnalysisLock(false);
  h.receive(null);
  await flush();
  assert.equal(h.pending()[0]?.status,'retryable');
  assert.equal(h.score(),26);
  assert.ok((await h.bridge().retryAction(action.actionId,{channel:'main-chat'})).ok);
  assert.equal(h.pending()[0].awaitingMainSend,true);
  assert.match(await h.inject(),/char::甲/);
  assert.equal(h.pending()[0].awaitingMainSend,undefined);
  h.receive(envelope());
  await flush();
  assert.equal(h.score(),74);
});

for (const source of ['user','assistant','extra']) {
  test('W03 浏览乙时按明确剧情仅补查甲 · '+source,async t=>{
    const h=fixture(t,{initial:all,extra:source==='extra'});
    if(source==='assistant') {
      await h.inject();
      h.a.setHostStreaming(false);
      h.ctx.chat.push({...h.floor(null),mes:'甲已完成双修。'+tag(all)});
      for(const event of ['message-received','character-rendered','mvu-ended']) {
        h.a.ingestLatestL2WidgetSidecars(null,{source:event});
      }
    }
    h.binding().selectTarget('乙');
    if(source==='extra') {
      h.ctx.chat.push({...h.floor(null),mes:'甲已完成双修。'+tag(all)});
      const pending=h.a.runExtraSidecarAnalysis({force:false});
      await flush();
      assert.equal(h.calls.length,1);
      assert.match(JSON.stringify(h.calls[0].args),/char::甲/);
      h.calls[0].resolve(tag(envelope(allReports)));
      assert.ok((await pending).ok);
    }else{
      const prompt=await h.inject(source==='assistant'?'继续':'与甲双修。');
      assert.match(prompt,/char::甲/);
      assert.doesNotMatch(prompt,/char::乙|char::丙/);
      h.receive(envelope(allReports));
    }
    await flush();
    assert.equal(h.score(),74);
    assert.deepEqual(h.read().reports['char::乙'],inactive['char::乙']);
    assert.deepEqual(h.pending(),[]);
  });
}

test('W03 上一楼流式正文省略名单，渲染后仍可按最后有效名单补查', async t=>{
  const h=fixture(t,{initial:all});
  await h.inject();
  h.ctx.chat.push({...h.floor(null),mes:'甲已完成双修。'});
  h.a.ingestLatestL2WidgetSidecars(null,{source:'message-received'});
  h.a.setHostStreaming(false);
  h.a.ingestLatestL2WidgetSidecars(null,{source:'character-rendered'});
  h.binding().selectTarget('乙');
  const prompt=await h.inject('继续');
  assert.match(prompt,/char::甲/);
  assert.doesNotMatch(prompt,/char::乙|char::丙/);
  h.receive(envelope());
  await flush();
  assert.equal(h.score(),74);
  assert.deepEqual(h.pending(),[]);
});

test('W03 同名聊天的另一个宿主收到消息不得让本宿主点名变成漏报', async t=>{
  const h=fixture(t);
  await h.click('queue-single');
  assert.match(await h.inject(),/char::甲/);
  const other={...h.ctx,chatMetadata:{},extensionSettings:{},chat:[h.floor(scene),h.floor(scene),
    {is_user:true,mes:'继续'},h.floor(scene)]};
  const win={SillyTavern:{getContext:()=>other},Mvu:{getMvuData:s=>other.chat[s.message_id]?.variables?.[0]}};
  const adapter=createStHostAdapter({win,lazyManifestOverride:[]});
  t.after(()=>adapter.destroy());
  adapter.ingestLatestL2WidgetSidecars(null,{source:'message-received'});
  assert.equal(h.pending()[0]?.status,'sending');
  h.receive(envelope());
  await flush();
  assert.equal(h.score(),74);
  assert.deepEqual(h.pending(),[]);
});

test('W03 已安排但尚未发送的重试不能被缺少报告的回调消耗', async t=>{
  const h=fixture(t);
  await h.click('queue-single');
  await h.inject();
  h.receive(scene);
  const actionId=h.pending()[0].actionId;
  assert.ok((await h.bridge().retryAction(actionId,{channel:'main-chat'})).ok);
  h.a.ingestLatestL2WidgetSidecars(null,{source:'extra-api-reply',messageId:h.ctx.chat.length});
  assert.equal(h.pending()[0]?.awaitingMainSend,true);
  assert.match(await h.inject(),/char::甲/);
  h.receive(envelope());
  await flush();
  assert.equal(h.score(),74);
  assert.deepEqual(h.pending(),[]);
});

function initialMvuSeed() {
  return {
    is_user:true, mes:'继续', swipe_id:0, variables_initialized:true,
    variables:[{initialized_lorebooks:{'《道渊》v5.7.1':true},schema:{},delta_data:{},stat_data:{
      世界:{当前时间:'未知',当前地点:'未知'},
      主角:{姓名:'未知',性别:'未知',境界:'凡人（DC:0）',生命:100,修为:0,灵根:'未知',气运:{}},
      道侣:{},人物:{},灵宠:{},
    }}],
  };
}

for (const initialized of [true, [true], [false,true]]) {
  test('W03 用户楼只有 MVU 原卡空白初值时，保留上一有效人物和待办 · '+JSON.stringify(initialized),async t=>{
    const h=fixture(t);
    await h.click('queue-single');
    const msg=initialMvuSeed();
    msg.variables_initialized=initialized;
    if(initialized.length===2){msg.swipe_id=1;msg.variables.unshift({});}
    const before=structuredClone(msg);
    h.ctx.chat.push(msg);
    h.a.setHostStreaming(true);
    assert.equal(h.snap().statData.主角.姓名,'云');
    const event={chat:[{role:'user',content:'继续'}]};
    await h.a.injectMainChatPromptsOnReady(event,false);
    assert.match(JSON.stringify(event.chat),/char::甲/);
    assert.deepEqual(msg,before);
    h.a.setHostStreaming(false);
    h.ctx.chat.push({mes:tag(envelope()),swipe_id:0});
    h.a.ingestLatestL2WidgetSidecars(null,{source:'message-received'});
    await flush();
    assert.equal(h.score(),74);
    assert.deepEqual(h.pending(),[]);
    assert.deepEqual(msg,before);
  });
}

for (const kind of ['real-user','assistant','changed','new-chat','delta','uninitialized','inactive-swipe','other-card','reset','changed-fortune','new-person']) {
  test('W03 不从旧楼接管真实清空或新开局 · '+kind,async t=>{
    const h=fixture(t);
    await h.click('queue-single');
    const msg=initialMvuSeed();
    if(kind==='real-user')Object.assign(msg.variables[0].stat_data.主角,{姓名:'云',性别:'男'});
    if(kind==='assistant')msg.is_user=false;
    if(kind==='changed')msg.variables[0].stat_data.世界.当前地点='另一座城';
    if(kind==='new-chat'){h.ctx.chatId='B';h.ctx.chat=[];h.ctx.chatMetadata={};}
    if(kind==='delta')msg.variables[0].delta_data.人物={};
    if(kind==='uninitialized')msg.variables_initialized=false;
    if(kind==='inactive-swipe')msg.variables_initialized=[false,true];
    if(kind==='other-card')msg.variables[0].initialized_lorebooks={'另一本书':true};
    if(kind==='reset')msg.variables[0].stat_data.主角.生命=0;
    if(kind==='changed-fortune')msg.variables[0].stat_data.主角.气运.新气运={};
    if(kind==='new-person')msg.variables[0].stat_data.人物.丁={性别:'女'};
    h.ctx.chat.push(msg);
    assert.ok(!h.snap().statData.道侣?.甲);
    assert.doesNotMatch(await h.inject(),/char::甲/);
  });
}

test('W03 显示沿用上一有效楼层时，原卡写操作不得回写旧楼层', async t=>{
  const h=fixture(t);
  const user=initialMvuSeed();
  h.ctx.chat.push(user, {...structuredClone(user), is_user:false, mes:'本轮正文'});
  const before=structuredClone(h.ctx.chat.map(m=>m.variables));
  assert.equal(h.snap().statFloorId,1);
  const result=await h.a.mutateStatDataSafeViaMvu(()=>assert.fail('不能对旧档执行写操作'));
  assert.equal(result.blocked,true);
  assert.match(result.reason,/初始/);
  assert.deepEqual(h.ctx.chat.map(m=>m.variables),before);
});

for (const kind of ['inherited','real-reset','changed','other-swipe','has-delta','other-source']) {
  test('W03 仅忽略紧跟用户楼原样继承的 MVU 空白初值 · '+kind,async t=>{
    const h=fixture(t);
    await h.click('queue-single');
    const user=initialMvuSeed();
    user.variables_initialized=[true];
    h.ctx.chat.push(user);
    h.a.setHostStreaming(true);
    const e={chat:[{role:'user',content:'继续'}]};
    await h.a.injectMainChatPromptsOnReady(e,false);
    assert.match(JSON.stringify(e.chat),/char::甲/);
    const reply={...structuredClone(user),is_user:false,mes:'正文'+tag(envelope())};
    if(kind==='real-reset')reply.mes+='<UpdateVariable><JSONPatch>[{"op":"remove","path":"/道侣/甲"}]</JSONPatch></UpdateVariable>';
    if(kind==='changed')reply.variables[0].stat_data.主角.神识=73;
    if(kind==='other-swipe'){reply.swipe_id=1;reply.variables_initialized=[true,true];reply.variables.unshift({});}
    if(kind==='has-delta')reply.variables[0].delta_data.道侣={};
    if(kind==='other-source')user.variables[0].initialized_lorebooks={'另一本书':true};
    h.ctx.chat.push(reply);
    const original=structuredClone(h.ctx.chat.map(m=>m.variables));
    h.a.setHostStreaming(false);
    h.a.ingestLatestL2WidgetSidecars(null,{source:'message-received'});
    await flush();
    assert.equal(h.snap().floorId,3);
    if(kind==='inherited') {
      assert.equal(h.snap().statFloorId,1);
      assert.equal(h.score(),74);
      assert.deepEqual(h.pending(),[]);
    }else{
      assert.equal(h.snap().statFloorId,3);
      assert.ok(!h.snap().statData.道侣?.甲);
      assert.equal(h.score(),26);
    }
    assert.deepEqual(h.ctx.chat.map(m=>m.variables),original);
  });
}

test('W03 流式占位消息不算漏报，接受该楼最终报告', async t=>{
  const h=fixture(t);
  await h.click('queue-single');
  await h.inject();
  const reply={mes:'...',swipe_id:0,swipes:['...']};
  h.ctx.chat.push(reply);
  h.a.ingestLatestL2WidgetSidecars(null,{source:'message-received'});
  assert.equal(h.pending()[0]?.status,'sending');
  reply.mes='正文'+tag(envelope());
  reply.swipes=[reply.mes];
  h.a.setHostStreaming(false);
  h.a.ingestLatestL2WidgetSidecars(null,{source:'message-received'});
  await flush();
  assert.equal(h.score(),74);
  assert.deepEqual(h.pending(),[]);
});

test('W03 仅追加完整 MVU 变量块不使上一楼真实剧情失效', async t=>{
  const h=fixture(t);
  await h.inject();
  h.a.setHostStreaming(false);
  const reply={...h.floor(null),mes:'甲已完成双修。'+tag(scene)};
  h.ctx.chat.push(reply);
  h.a.ingestLatestL2WidgetSidecars(null,{source:'message-received'});
  reply.mes+='\n\n<UpdateVariable><JSONPatch>[]</JSONPatch></UpdateVariable>';
  h.a.ingestLatestL2WidgetSidecars(null,{source:'mvu-ended'});
  assert.match(await h.inject('继续'),/char::甲/);
  h.receive(envelope());
  await flush();
  assert.equal(h.score(),74);
});

test('W03 切换到额外 API 补旧楼时不带走明确安排的正文点名', async t=>{
  const h=fixture(t,{prior:scene,initial:null});
  await h.click('queue-single');
  const mod=h.a.setOutputMode('extra-api',{draftExtraApi:{provider:'st-native',stNativeConfirmed:true},
    confirmStNative:true,silent:true});
  assert.ok(mod.triggeredAnalysis);
  await flush();
  assert.equal(h.calls.length,1);
  h.calls[0].resolve(tag({...scene,...envelope()}));
  await flush();
  assert.equal(h.a.getExtraApiStatus().running,false);
  assert.doesNotMatch(JSON.stringify(h.calls[0].args),/char::甲/);
  assert.equal(h.score(),26);
  assert.equal(h.pending()[0]?.status,'queued');
  await h.a.setOutputMode('main-chat',{silent:true});
  assert.match(await h.inject(),/char::甲/);
  h.receive(envelope());
  await flush();
  assert.equal(h.score(),74);
});

test('W03 固定角色编号、分支、姓名与明确性别不变时允许等价写法',async t=>{
  const h=fixture(t,{edit:stat=>{stat.道侣.甲.id='stable-A';}});
  await h.click('queue-single');
  await h.inject();
  const msg=h.floor(envelope());
  msg.variables[0].stat_data.道侣.甲.性别='女修';
  h.ctx.chat.push(msg);
  h.a.setHostStreaming(false);
  h.a.ingestLatestL2WidgetSidecars(null,{source:'message-received'});
  await flush();
  assert.equal(h.score(),74);
  assert.equal(h.bridge().getWidgetState().reports['char::甲']?.sensitivityScore,74);
  assert.deepEqual(h.pending(),[]);
});

for (const kind of ['replaced','edited','after-patch','away-back','lost-restored','revoke','swipe']) {
  test('W03 作废的上一楼剧情不能重新取得补查资格 · '+kind, async t=>{
    const h=fixture(t,{initial:all});
    await h.inject();
    h.a.setHostStreaming(false);
    const last={...h.floor(null),mes:'甲已完成双修。'+tag(all)};
    h.ctx.chat.push(last);
    h.a.ingestLatestL2WidgetSidecars(null,{source:'message-received'});
    const st=last.variables[0].stat_data;
    if(kind==='replaced')st.道侣.甲.id='另一个人';
    if(kind==='edited')last.mes+='修改';
    if(kind==='after-patch')last.mes+='<UpdateVariable>1</UpdateVariable>修改<UpdateVariable>2</UpdateVariable>';
    if(kind==='away-back'){
      st.道侣.甲.在场=false;
      h.snap();
      delete st.道侣.甲.在场;
    }
    if(kind==='lost-restored'){
      const q=st.主角.气运;
      st.主角.气运={};
      h.snap();
      st.主角.气运=q;
    }
    if(kind==='swipe')last.swipe_id=1;
    if(kind==='revoke'){
      h.binding().apply(null);
      h.binding().apply({permission:true,targets:eligibleTargets(st).map(x=>x.ref)});
    }
    h.a.ingestLatestL2WidgetSidecars(null,{source:'mvu-ended'});
    assert.doesNotMatch(await h.inject(),/daoqu-yudie/);
    assert.equal(h.score(),26);
  });
}

test('W03 全员按权限与在场过滤，不接受伪造目标或泄露其他档案',async t=>{
  const h=fixture(t,{initial:all,allow:['甲','丙']});
  const roster=h.b.getScanTargets();
  assert.deepEqual(roster.map(t=>t.name),['丙','甲']);
  assert.deepEqual(Object.keys(h.b.getWidgetState().reports),['char::甲']);
  assert.equal((await h.b.enqueueAction(request,{scanTargets:structuredClone(roster)})).ok,false);
  assert.equal((await h.b.enqueueAction(request,{scanTargets:[roster[0],roster[0]]})).ok,false);
  assert.equal((await h.b.enqueueAction({kind:'scan_batch',targets:roster})).ok,false);
  await h.click('queue-batch');
  assert.equal(h.pending().length,1);
  const prompt=await h.inject();
  assert.match(prompt,/char::丙/);
  assert.match(prompt,/char::甲/);
  assert.doesNotMatch(prompt,/char::乙/);
  h.receive(envelope(allReports));
  await flush();
  assert.equal(h.score(),74);
  assert.equal(h.read().reports['char::丙'].sensitivityScore,55);
  assert.deepEqual(h.read().reports['char::乙'],inactive['char::乙']);
  assert.deepEqual(h.pending(),[]);
  assert.deepEqual(h.a.handleFloorRollback(h.a.getLatestFloorMeta()).notifiedIds,[id]);
  assert.equal(h.score(),26);
  assert.equal(h.read().reports['char::丙'],undefined);
});

test('W03 每轮一人仅递补未发送名额，换档只改新名单',async t=>{
  const h=fixture(t,{initial:all,size:1});
  await h.click('queue-batch');
  assert.equal(h.pending()[0].targetKey,'char::丙');
  assert.equal(h.b.getWidgetState().queuedMainTargets.length,3);
  const prompt=await h.inject();
  assert.match(prompt,/char::丙/);
  assert.doesNotMatch(prompt,/char::甲|char::乙/);
  h.receive(envelope(allReports));
  await flush();
  assert.equal(h.read().reports['char::丙'].sensitivityScore,55);
  assert.equal(h.score(),26);
  assert.equal(h.pending().length,1);
  assert.equal(h.bridge().getWidgetState().queuedMainTargets.length,2);
  await h.click(6);
  assert.equal(h.pending().length,1);
  assert.equal(h.pending()[0].targets.length,2);
  assert.match(await h.inject(),/char::乙/);
  h.receive(envelope(allReports));
  await flush();
  assert.equal(h.score(),74);
  assert.equal(h.read().reports['char::乙'].sensitivityScore,64);
  assert.deepEqual(h.pending(),[]);
});

test('W03 额外 API 每批至多二人，最后单人仍绑定正确对象',async t=>{
  const h=fixture(t,{initial:all,extra:true});
  await h.click('scan-batch');
  assert.equal(h.calls.length,1);
  const first=h.pending()[0].targets;
  assert.equal(first.length,2);
  const missing=['甲','乙','丙'].find(name=>!first.some(t=>t.name===name));
  assert.ok(!JSON.stringify(h.calls[0].args).includes('char::'+missing));
  h.calls[0].resolve(tag(envelope(allReports)));
  await flush();
  assert.equal(h.calls.length,2,JSON.stringify(h.notices));
  assert.equal(h.pending()[0].targetKey,'char::'+missing);
  assert.notEqual(h.read().reports['char::'+missing]?.sensitivityScore,allReports['char::'+missing].sensitivityScore);
  h.calls[1].resolve(tag(envelope(allReports)));
  await flush();
  assert.deepEqual(h.pending(),[]);
  for (const [k,r] of Object.entries(allReports)) assert.equal(h.read().reports[k].sensitivityScore,r.sensitivityScore);
  assert.equal(Object.keys(h.read().floorSnapshots).length,1);
  assert.equal(h.read().v2.preMigrationBackup.raw.reports['char::甲'].sensitivityScore,26);
  assert.equal(h.read().v2.preMigrationBackup.raw.v2,undefined);
  assert.deepEqual(h.a.handleFloorRollback(h.a.getLatestFloorMeta()).notifiedIds,[id]);
  assert.equal(h.score(),26);
  assert.equal(h.read().reports['char::丙'],undefined);
});

test('W03 混入错人、漏报与同名主角，逐条校验并保留旧值',async t=>{
  const h=fixture(t,{initial:all,gender:'女'});
  await h.click('queue-batch');
  assert.match(await h.inject(),/user::云/);
  const reports={...report('丙',55),...report('甲',70),'user::云':{targetName:'云',side:'user',sensitivityScore:61}};
  reports['char::甲'].targetName='乙';
  h.receive(envelope(reports));
  await flush();
  assert.equal(h.score(),26);
  assert.equal(h.read().reports['char::丙'].sensitivityScore,55);
  assert.equal(h.read().reports['user::云'].sensitivityScore,61);
  assert.equal(h.pending().length,1);
  assert.equal(h.pending()[0].targetKey,'char::乙');
});

test('W03 不纳入男性、身份不明、灵宠、离场及同名歧义目标',async t=>{
  const h=fixture(t,{initial:{在场:{甲:{},乙:{},丙:{},子:{},卯:{},未:{}}},edit:stat=>{
    stat.道侣.乙.性别='男';
    stat.人物.丙.在场=false;
    stat.人物.子={性别:'未知'};
    stat.人物.卯=stat.道侣.卯={性别:'女',年龄:32};
    stat.灵宠={未:{性别:'女',年龄:29}};
  }});
  assert.deepEqual(h.b.getScanTargets().map(t=>t.name),['甲']);
  for(const name of ['乙','丙','子','卯','未']) {
    assert.equal((await h.bridge(name).enqueueAction({targetName:name,kind:'scan_single'})).ok,false);
  }
});

for(const [description, bad] of Object.entries({empty:{},nameOnly:{targetName:'甲'},nan:{sensitivityScore:'坏值'},
  wrong:report('乙')['char::乙'],mismatch:{sensitivityScore:80,targetRef:'OTHER'},
  nested:{sensitivityScore:80,toys:{equipped:[{targetName:'乙'}]}}})){
  test('W03 拒绝无效报告并保留待办 · '+description,async t=>{
    const h=fixture(t);
    await h.click('queue-single');
    await h.inject();
    h.receive(envelope({'char::甲':bad}));
    await flush();
    assert.equal(h.score(),26);
    assert.equal(h.pending()[0]?.status,'retryable');
    assert.equal(h.read().v2,undefined);
  });
}

for (const text of ['继续','我和甲去巡山','甲拒绝双修','与甲讨论双修功法','乙亲吻了我',
  tag({在场:{甲:{备注:'与甲双修'}}}),'<think>甲与我双修</think>继续']){
  test('W03 普通或未授权剧情零增量，不接受自行出现的档案 · '+text,async t=>{
    const h=fixture(t,{initial:all,allow:['甲']});
    assert.doesNotMatch(await h.inject(text),/daoqu-yudie/);
    h.receive(envelope(allReports));
    await flush();
    assert.equal(h.score(),26);
    assert.deepEqual(h.read().reports['char::乙'],inactive['char::乙']);
    assert.deepEqual(h.pending(),[]);
    assert.equal(h.calls.length,0);
  });
}

test('W03 已授权在场人物的相关剧情只接收实际点名者的增量',async t=>{
  const h=fixture(t,{initial:all});
  const prompt=await h.inject('与甲双修。');
  assert.ok(prompt.includes('daoqu-yudie'));
  assert.match(prompt,/char::甲/);
  assert.doesNotMatch(prompt,/char::乙|char::丙/);
  assert.equal(h.pending()[0]?.status,'sending');
  h.receive(envelope({'char::甲':{pregnancyStatus:'状态更新'},...report('乙',45)}));
  await flush();
  assert.equal(h.score(),26);
  assert.equal(h.read().reports['char::甲'].pregnancyStatus,'状态更新');
  assert.deepEqual(h.read().reports['char::乙'],inactive['char::乙']);
  assert.deepEqual(h.pending(),[]);
  assert.doesNotMatch(await h.inject('继续'),/daoqu-yudie/);
});

test('W03 相关剧情确无变动时，下一轮不残留自动待办',async t=>{
  const h=fixture(t);
  assert.ok((await h.inject('与甲双修')).includes('daoqu-yudie'));
  h.receive(scene);
  await flush();
  assert.equal(h.score(),26);
  assert.deepEqual(h.pending(),[]);
  assert.doesNotMatch(await h.inject(),/daoqu-yudie/);
});

for(const hasScene of [false,true]) {
  test('W03 额外 API 整楼增量等待存档确认且不重复调用 · '+hasScene,async t=>{
    const gate=Promise.withResolvers();
    const h=fixture(t,{extra:true,save:()=>gate.promise});
    h.ctx.chat.push({...h.floor(null),mes:'甲完成了双修。'+(hasScene?tag(scene):'')});
    const analysis=h.a.runExtraSidecarAnalysis({force:false});
    await flush();
    assert.equal(h.calls.length,1);
    assert.ok(JSON.stringify(h.calls[0].args).includes('daoqu-yudie'));
    h.calls[0].resolve(tag(envelope()));
    await flush();
    assert.equal(h.pending()[0]?.status,'sending');
    gate.resolve(true);
    const outcome=await analysis;
    assert.ok(outcome.ok,outcome.error);
    assert.equal(h.score(),74);
    assert.deepEqual(h.pending(),[]);
    assert.equal(h.calls.length,1);
  });
}

test('W03 整楼额外 API 已点名时保存失败保留原结果',async t=>{
  const h=fixture(t,{extra:true,save:async()=>false});
  const queued=await h.b.enqueueAction(request);
  const analysis=h.a.runExtraSidecarAnalysis({force:true});
  await flush();
  assert.equal(h.calls.length,1);
  h.calls[0].resolve(tag(envelope()));
  const outcome=await analysis;
  assert.equal(outcome.ok,false);
  assert.equal(outcome.needsReview,true);
  assert.equal(h.score(),26);
  assert.equal(h.pending()[0].status,'needs_review');
  h.ctx.saveMetadata=async()=>true;
  const saved=await h.bridge().resaveUnconfirmedResult(queued.queued.id);
  assert.ok(saved.ok,saved.reason);
  assert.equal(h.score(),74);
  assert.equal(h.calls.length,1);
});

async function immediate(h,value) {
  const n=h.calls.length;
  const result=h.bridge().enqueueAction(request,{immediate:true});
  await flush();
  assert.equal(h.calls.length,n+1);
  h.calls[n].resolve(tag(envelope(report('甲',value))));
  assert.ok((await result).ok);
  assert.equal(h.score(),value);
}

for (const lifecycle of ['active','disabled','unloaded']) {
  test('W03 同楼多次更新按首次前态回滚，重复回滚无副作用 · '+lifecycle,async t=>{
    const h=fixture(t);
    await immediate(h,54);
    await immediate(h,70);
    assert.equal(Object.keys(h.read().floorSnapshots).length,1);
    const meta=h.a.getLatestFloorMeta();
    if(lifecycle==='disabled')setL2WidgetEnabled(id,false);
    if(lifecycle==='unloaded')unregisterL2Widget(id);
    h.a.handleFloorRollback({...meta,reason:'delete'});
    assert.equal(h.score(),26);
    assert.deepEqual(h.read().floorSnapshots,{});
    assert.equal(h.read().v2.preMigrationBackup.raw.reports['char::甲'].sensitivityScore,26);
    assert.equal(h.read().v2.subjectOwners,undefined);
    const rolled=structuredClone(h.read());
    h.a.handleFloorRollback({...meta,reason:'delete'});
    assert.deepEqual(h.read(),rolled);
  });
}

test('W03 未加载挂件依然可逐层撤销连续 16 层，并保留无关人物',async t=>{
  const h=fixture(t);
  for(let i=1;i<=16;i++){
    if(i>1)h.ctx.chat.push(h.floor(scene));
    await immediate(h,30+i);
  }
  assert.equal(Object.keys(h.read().floorSnapshots).length,16);
  unregisterL2Widget(id);
  for(let i=16;i>=1;i--){
    h.ctx.chat.pop();
    h.a.handleFloorRollback({chatId:'A',messageId:i,reason:'delete'});
    assert.equal(h.score(),i===1?26:29+i);
    assert.equal(Object.keys(h.read().floorSnapshots).length,i-1);
    assert.deepEqual(h.read().reports['char::乙'],inactive['char::乙']);
  }
});

for(const reason of ['browse-history','view-history','too-far','future-version','broken-snapshot']){
  test('W03 浏览历史、超窗、损坏或高版本须保持只读 · '+reason,async t=>{
    const h=fixture(t);
    await immediate(h,65);
    if(reason==='too-far') for(let i=0;i<16;i++)h.ctx.chat.push(h.floor(null));
    const data=h.ctx.chatMetadata[key][id];
    if(reason==='future-version')data.v2.version=3;
    if(reason==='broken-snapshot')delete data.floorSnapshots['A::1'].reports;
    const before=structuredClone(data);
    h.a.handleFloorRollback({chatId:'A',messageId:1,reason:reason.endsWith('history')?reason:'delete'});
    assert.deepEqual(h.read(),before);
  });
}

test('W03 错过回复的旧请求不得从编辑事件拿到新结果，手动重试可重新注入',async t=>{
  const h=fixture(t);
  await h.click('queue-single');
  await h.inject();
  h.receive(scene);
  await flush();
  const action=h.pending()[0];
  assert.equal(action?.status,'retryable');
  h.ctx.chat.at(-1).mes=tag({...scene,...envelope()});
  h.a.ingestLatestL2WidgetSidecars(null,{source:'message-edited'});
  await flush();
  assert.equal(h.score(),26);
  assert.equal(h.pending()[0].status,'retryable');
  const retry=await h.bridge().retryAction(action.actionId,{channel:'main-chat'});
  assert.ok(retry.ok,retry.reason);
  assert.match(await h.inject(),/daoqu-yudie/);
  h.receive(envelope(report('甲',63)));
  await flush();
  assert.equal(h.score(),63);
  assert.deepEqual(h.pending(),[]);
});

for (const response of ['text','roster']) {
  test('W03 主聊漏报后重试，发送至回包之间刷新面板不得丢掉请求 · '+response,async t=>{
    const h=fixture(t);
    await h.click('queue-single');
    await h.inject();
    h.receive(response==='text' ? null : scene);
    await flush();
    const item=h.pending()[0];
    assert.equal(item?.status,'retryable');
    const retry=await h.bridge().retryAction(item.actionId,{channel:'main-chat'});
    assert.ok(retry.ok,retry.reason);
    assert.match(await h.inject(),/daoqu-yudie/);
    h.snap();
    h.bridge().getWidgetState();
    assert.equal(h.pending()[0]?.status,'sending');
    assert.equal(h.pending()[0].actionId,item.actionId);
    h.receive(envelope(report('甲',79)));
    await flush();
    assert.equal(h.score(),79);
    assert.deepEqual(h.pending(),[]);
    assert.equal(h.calls.length,0);
  });
}

test('W03 左栏与女主同名时，提示和档案仅包含所点的一侧',async t=>{
  const h=fixture(t,{gender:'女',edit:stat=>{stat.主角.姓名='甲';}});
  const staged=await h.b.enqueueAction(request);
  assert.ok(staged.ok);
  const text=await h.inject();
  assert.match(text,/char::甲/);
  assert.doesNotMatch(text,/user::甲/);
  h.receive(envelope({...report(),'user::甲':{side:'user',targetName:'甲',sensitivityScore:45}}));
  await flush();
  assert.equal(h.score(),74);
  assert.equal(h.read().reports['user::甲'],undefined);
});

test('W03 在场名单从正文中删掉后，旧解析缓存不能授权新请求',async t=>{
  const h=fixture(t);
  assert.ok(h.b.getScanTargets().length);
  h.ctx.chat.at(-1).mes='修订后的正文';
  assert.deepEqual(h.bridge().getScanTargets(),[]);
  assert.equal((await h.bridge().enqueueAction(request)).ok,false);
});

test('W03 仅上一楼额外解析提供在场名单时，报告能结算，明确清空名单后拒绝',async t=>{
  const h=fixture(t,{initial:null,extra:true});
  const analysis=h.a.runExtraSidecarAnalysis({force:true});
  await flush();
  h.calls[0].resolve(tag(scene));
  assert.ok((await analysis).ok);
  assert.deepEqual(h.bridge().getScanTargets().map(t=>t.name),['甲']);
  h.ctx.chat.push(h.floor(null));
  assert.deepEqual(h.bridge().getScanTargets().map(t=>t.name),['甲']);
  await immediate(h,64);
  h.ctx.chat.push(h.floor({在场:{}}));
  assert.deepEqual(h.bridge().getScanTargets(),[]);
});

test('W03 不能把更长人名的一部分识别成已授权角色',async t=>{
  const h=fixture(t,{initial:all,edit:stat=>{stat.人物.甲乙={性别:'女',年龄:26};}});
  assert.doesNotMatch(await h.inject('我与甲乙双修。'),/daoqu-yudie/);
});

test('W03 显式关掉增量、只按需、额外 API 模式，正文不主动触发',async t=>{
  const h=fixture(t);
  for(const config of [{enabled:false},{triggerMode:'on_demand'}]){
    h.a.onUpdateSettings({promptManager:{widgetPrompts:{[id]:{...config,isUserModified:true}}}});
    assert.doesNotMatch(await h.inject('与甲双修。'),/daoqu-yudie/);
    h.receive(scene);
  }
  h.a.onUpdateSettings({promptManager:{widgetPrompts:{}},extraApi:{enabled:true,autoParseOnMissing:false}});
  assert.doesNotMatch(await h.inject('与甲双修。'),/daoqu-yudie/);
  assert.ok((await h.a.runExtraSidecarAnalysis({force:false})).skipped);
  assert.equal(h.calls.length,0);
});

test('W03 仅整楼增量也不能在同层重复触发额外请求',async t=>{
  const h=fixture(t,{extra:true});
  h.ctx.chat.push({...h.floor(null),mes:'与甲完成双修。'});
  const one=h.a.runExtraSidecarAnalysis({force:false});
  const two=h.a.runExtraSidecarAnalysis({force:false});
  await flush();
  for (const call of h.calls.slice(1)) call.resolve(tag(scene));
  assert.equal(h.calls.length,1);
  h.calls[0].resolve(tag(envelope()));
  assert.ok((await one).ok);
  assert.ok((await two).skipped);
  const again=h.a.runExtraSidecarAnalysis({force:false});
  await flush();
  for (const call of h.calls.slice(1)) call.resolve(tag(scene));
  assert.equal(h.calls.length,1);
  assert.ok((await again).skipped);
  assert.equal(h.score(),74);
});

test('W03 只更新单一字段时保留其他字段、旧标记及旧计数',async t=>{
  const h=fixture(t);
  const before=h.ctx.chatMetadata[key][id].reports['char::甲'];
  Object.assign(before,{pregnancyCount:2,pregnancyStatus:'既有状态',equippedSummary:'既有清单',
    toys:{equipped:[{name:'示例'}]},experienceCounters:{pregnancy:{怀孕次数:2,孕育历时:'2日'}},
    parts:[{key:'limbs',devPercent:33,stateTag:'原标记',comment:'原评价'}]});
  await h.click('queue-single');
  await h.inject();
  h.receive(envelope({'char::甲':{parts:{limbs:[35]}}}));
  await flush();
  const after=h.read().reports['char::甲'];
  assert.equal(after.sensitivityScore,26);
  assert.equal(after.parts.find(p=>p.key==='limbs').devPercent,35);
  assert.equal(after.parts.find(p=>p.key==='limbs').comment,'原评价');
  assert.equal(after.pregnancyCount,2);
  assert.equal(after.pregnancyStatus,'既有状态');
  assert.equal(after.equippedSummary,'既有清单');
});

for (const [label,row] of Object.entries({nonNumber:{experienceCounters:{pregnancy:{怀孕次数:'坏值'}}},
  wrongKey:{key:'乙',sensitivityScore:76},invalidToys:{toys:{equipped:[null]}},invalidPart:{parts:{limbs:[]}},
  invalidCounter:{experienceCounts:{union:'bad'}},duplicate:[{targetName:'甲',sensitivityScore:85},{targetName:'甲',sensitivityScore:20}]})){
  test('W03 忽略错误目标或非法增量 · '+label,async t=>{
    const h=fixture(t);
    await h.click('queue-single');
    await h.inject();
    h.receive(envelope(Array.isArray(row)?row:{'char::甲':row}));
    await flush();
    assert.equal(h.score(),26);
    assert.equal(h.pending()[0]?.status,'retryable');
    assert.equal(h.read().v2,undefined);
  });
}

for (const [label,data] of Object.entries({map:envelope(),array:envelope([report()['char::甲']]),
  singular:{l2Widgets:{[id]:{report:report()['char::甲']}}},
  patch:[{op:'replace',path:'/道侣/甲/道躯玉牒/sensitivityScore',value:74}]})){
  test('W03 保持旧格式回包兼容 · '+label,async t=>{
    const h=fixture(t);
    await h.click('queue-single');
    await h.inject();
    h.receive(data);
    await flush();
    assert.equal(h.score(),74);
    assert.deepEqual(h.pending(),[]);
  });
}

for(const change of ['chat','revoke','disable','swipe','target','replace','rollback','newer']){
  test('W03 保存确认迟到不能覆盖变化后的上下文 · '+change,async t=>{
    const gate=Promise.withResolvers();
    const h=fixture(t,{save:()=>gate.promise});
    await h.click('queue-single');
    await h.inject();
    h.receive(envelope());
    await flush();
    assert.equal(h.pending()[0]?.status,'sending');
    h.a.ingestLatestL2WidgetSidecars(null,{source:'character-rendered'});
    assert.equal(h.pending()[0]?.status,'sending');
    if(change==='chat') {
      h.ctx.chatId='B';
      h.ctx.chatMetadata={[key]:{[id]:{reports:report('甲',92)}}};
    }
    if(change==='revoke')h.binding().apply(null);
    if(change==='disable')setL2WidgetEnabled(id,false);
    if(change==='target')h.binding().selectTarget('乙');
    if(change==='replace')h.ctx.chat.at(-1).variables[0].stat_data.道侣.甲.id='另一个人';
    if(change==='swipe')h.ctx.chat.at(-1).swipe_id=1;
    if(change==='rollback')h.a.handleFloorRollback(h.a.getLatestFloorMeta());
    if(change==='newer')h.ctx.chatMetadata[key][id]={reports:report('甲',92),v2:{version:2,rev:4,lastOpId:'other'}};
    h.snap();
    gate.resolve(true);
    await flush();
    assert.equal(h.score(),['chat','newer'].includes(change)?92:26);
    assert.equal(h.calls.length,0);
    assert.ok(!h.notices.some(n=>n.level==='success' && /已拓印/.test(n.text)));
  });
}

test('W03 待核对后改为另一个授权对象，新待办独立发出',async t=>{
  const h=fixture(t,{initial:all,save:async()=>false});
  await h.click('queue-single');
  await h.inject();
  h.receive({...all,...envelope()});
  await flush();
  assert.equal(h.pending()[0]?.status,'needs_review');
  h.ctx.saveMetadata=async()=>true;
  h.binding().selectTarget('乙');
  const b=h.bridge('乙');
  const q=await b.enqueueAction({...request,targetKey:'char::乙',targetName:'乙',text:'扫描乙'});
  assert.ok(q.ok,q.reason);
  const prompt=await h.inject();
  assert.match(prompt,/char::乙/);
  assert.doesNotMatch(prompt,/char::甲/);
  h.receive(envelope(report('乙',81)));
  await flush();
  assert.equal(h.score(),26);
  assert.equal(h.read().reports['char::乙'].sensitivityScore,81);
});

test('W03 同一对象有新值时，重存原结果不覆盖新值',async t=>{
  const h=fixture(t,{save:async()=>false});
  await h.click('queue-single');
  await h.inject();
  h.receive(envelope());
  await flush();
  const action=h.pending()[0];
  assert.equal(action.status,'needs_review');
  h.ctx.saveMetadata=async()=>true;
  h.ctx.chatMetadata[key][id].reports=report('甲',92);
  const saved=await h.bridge().resaveUnconfirmedResult(action.actionId);
  assert.equal(saved.ok,false);
  assert.equal(h.score(),92);
  assert.equal(h.calls.length,0);
});

test('W03 即时请求重复点击只调用一次，错误目标保留原值和重试入口',async t=>{
  const h=fixture(t,{extra:true});
  const calls=[h.b.enqueueAction(request,{immediate:true}),h.b.enqueueAction(request,{immediate:true})];
  await flush();
  h.calls.forEach(c=>c.resolve(tag(envelope(report('乙',98)))));
  assert.equal(h.calls.length,1);
  const results=await Promise.all(calls);
  assert.ok(results.every(r=>!r.ok));
  assert.equal(h.score(),26);
  assert.deepEqual(h.read().reports['char::乙'],inactive['char::乙']);
  assert.equal(h.pending().length,1);
  assert.equal(h.pending()[0].status,'retryable');
  const retry=h.bridge().retryAction(h.pending()[0].actionId,{channel:'immediate',invokeTransport:true});
  await flush();
  assert.equal(h.calls.length,2);
  h.calls[1].resolve(tag(envelope()));
  assert.ok((await retry).ok);
  assert.equal(h.score(),74);
  assert.deepEqual(h.pending(),[]);
});

test('W03 入队后撤权再授权不接受旧结果，恢复后可以重新点名',async t=>{
  const h=fixture(t);
  await h.click('queue-single');
  await h.inject();
  h.binding().apply(null);
  h.binding().apply({permission:true,targets:eligibleTargets(h.binding().stat).map(t=>t.ref)});
  h.receive(envelope());
  await flush();
  assert.equal(h.score(),26);
  const result=await h.bridge().enqueueAction(request);
  assert.ok(result.ok);
  assert.match(await h.inject(),/char::甲/);
  h.receive(envelope(report('甲',58)));
  await flush();
  assert.equal(h.score(),58);
});

test('W03 新档第一份报告与旧档部分字段并存，不写原卡',async t=>{
  const h=fixture(t,{initial:all});
  delete h.ctx.chatMetadata[key][id];
  await h.click('queue-single');
  await h.inject();
  h.receive(envelope());
  await flush();
  assert.equal(h.score(),74);
  assert.deepEqual(h.read().v2.preMigrationBackup.raw,{});
  assert.equal(h.read().v2.actionLedger,undefined);
  assert.deepEqual(h.pending(),[]);
});

for (const situation of ['ack-lost','wrong-score','missing-backup','changed-other','stale-local','resave-lost']){
  test('W03 依据独立回读识别真实落盘、截断和其他改动 · '+situation,async t=>{
    const h=fixture(t);
    const oldLocation=globalThis.location;
    globalThis.location={origin:'https://fixture.invalid'};
    t.after(()=>{if(oldLocation)globalThis.location=oldLocation;else delete globalThis.location;});
    Object.assign(h.ctx,{getRequestHeaders:()=>({}),characterId:0,characters:[{name:'测试',avatar:'fixture.png',chat:'A'}]});
    let writes=0,reads=0,stored;
    h.ctx.saveMetadata=async()=>{
      writes++;
      stored=structuredClone(h.ctx.chatMetadata);
      const bucket=stored[key][id];
      if(situation==='wrong-score')bucket.reports['char::甲'].sensitivityScore=99;
      if(situation==='missing-backup')delete bucket.v2.preMigrationBackup;
      if(situation==='changed-other')bucket.reports['char::乙'].sensitivityScore=82;
      return true;
    };
    t.mock.method(globalThis,'fetch',async url=>{
      assert.equal(url,'/api/chats/get');
      reads++;
      const blocked=reads===1 && ['ack-lost','stale-local','resave-lost'].includes(situation)
        || reads===2 && ['stale-local','resave-lost'].includes(situation);
      return {ok:!blocked,json:async()=>[{chat_metadata:structuredClone(stored)}]};
    });
    await h.click('queue-single');
    await h.inject();
    h.receive(envelope());
    await flush();
    assert.equal(writes,1);
    if(situation==='ack-lost'){
      assert.equal(h.score(),74);
      assert.deepEqual(h.pending(),[]);
      assert.equal(reads,2);
    }else{
      assert.equal(h.score(),26);
      assert.equal(h.pending()[0]?.status,'needs_review');
      if(situation==='stale-local' || situation==='resave-lost'){
        if(situation==='stale-local')h.ctx.chatMetadata[key][id].reports['char::乙'].sensitivityScore=92;
        const saved=await h.bridge().resaveUnconfirmedResult(h.pending()[0].actionId);
        assert.equal(saved.ok,situation==='resave-lost',saved.reason);
        assert.equal(h.read().reports['char::乙'].sensitivityScore,situation==='stale-local'?92:31);
        assert.equal(h.score(),situation==='stale-local'?26:74);
        assert.equal(writes,1);
      }
    }
    assert.equal(h.calls.length,0);
  });
}

test('W03 报告误放在在场下的旧格式仍能回填，不能由此增加授权',async t=>{
  const h=fixture(t);
  await h.click('queue-single');
  await h.inject();
  h.receive({在场:{[id]:{reports:allReports}}});
  await flush();
  assert.equal(h.score(),74);
  assert.deepEqual(h.read().reports['char::乙'],inactive['char::乙']);
});

test('W03 已确认名单可逐人接收无歧义的姓名数组',async t=>{
  const h=fixture(t,{initial:all});
  await h.click('queue-batch');
  await h.inject();
  h.receive(envelope([{targetName:'甲',sensitivityScore:56},{targetName:'乙',sensitivityScore:62}]));
  await flush();
  assert.equal(h.score(),56);
  assert.equal(h.read().reports['char::乙'].sensitivityScore,62);
  assert.equal(h.read().reports['char::丙'],undefined);
});

test('W03 单人仅有姓名且主角与角色同名时不猜测',async t=>{
  const h=fixture(t,{gender:'女',edit:stat=>{stat.主角.姓名='甲';}});
  await h.click('queue-single');
  await h.inject();
  h.receive(envelope([{targetName:'甲',sensitivityScore:56}]));
  await flush();
  assert.equal(h.score(),26);
  assert.equal(h.pending()[0]?.status,'retryable');
});

test('W03 AI 主动发生的上一轮相关剧情仅在下一次真实发送时补查一次',async t=>{
  const h=fixture(t);
  assert.doesNotMatch(await h.inject('继续'),/daoqu-yudie/);
  h.a.setHostStreaming(false);
  h.ctx.chat.push({...h.floor(null),mes:'甲已完成双修。'+tag(scene)});
  h.a.ingestLatestL2WidgetSidecars(null,{source:'message-received'});
  assert.deepEqual(h.pending(),[]);
  assert.match(await h.inject('继续'),/char::甲/);
  h.receive(envelope());
  await flush();
  assert.equal(h.score(),74);
  assert.doesNotMatch(await h.inject('继续'),/daoqu-yudie/);
});

test('W03 明确按需或普通对话不补查未授权的 AI 历史内容',async t=>{
  const h=fixture(t,{initial:all,allow:['甲']});
  h.ctx.chat[0].mes='我与甲双修。';
  h.ctx.chat[1].mes='乙与我完成双修。'+tag(all);
  assert.doesNotMatch(await h.inject('继续'),/daoqu-yudie/);
});

test('W03 原始楼层的未发送动作号不能代替已发出的模型请求',async t=>{
  const h=fixture(t);
  await h.click('queue-single');
  const item=h.pending()[0];
  h.a.ingestLatestL2WidgetSidecars(envelope(),{source:'manual',requestId:item.actionId});
  await flush();
  assert.equal(h.score(),26);
  assert.equal(h.pending()[0]?.status,'queued');
});

test('W03 整楼额外 API 漏掉已明确点名的档案时不报更新成功',async t=>{
  const h=fixture(t,{extra:true});
  await h.b.enqueueAction(request);
  const analysis=h.a.runExtraSidecarAnalysis({force:true});
  await flush();
  h.calls[0].resolve(tag({...scene,...envelope(report('乙',72))}));
  const outcome=await analysis;
  assert.equal(outcome.ok,false);
  assert.equal(h.pending()[0]?.status,'retryable');
  assert.equal(h.score(),26);
  assert.equal(h.calls.length,1);
});

for (const extra of [false,true]){
  test('W03 即时回包只有错误协议版本时，不接受低优先级数据 · '+extra,async t=>{
    const h=fixture(t,{extra});
    const result=h.b.enqueueAction(request,{immediate:true});
    await flush();
    h.calls[0].resolve(tag({l2Widgets:{[id]:{v:3,reports:report()}},userSystems:{[id]:{reports:report()}}}));
    assert.equal((await result).ok,false);
    assert.equal(h.score(),26);
    assert.equal(h.pending()[0]?.status,'retryable');
  });
}
