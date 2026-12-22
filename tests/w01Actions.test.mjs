import test from 'node:test';
import assert from 'node:assert/strict';
import { createStHostAdapter } from '../core/stHostAdapter.js';
import * as registry from '../modules/l2WidgetRegistry.js';
import { rollbackPersistedWidgetsInChat, applyHostFloorRollback } from '../modules/l2FloorRollback.js';
import widget from '../modules/l2Widgets/tianming-zaohua-tai.js';

const id = widget.id;
const key = registry.L2_WIDGET_METADATA_KEY;

function fixture(t, state = {}) {
  registry.clearL2Widgets();
  const stat = {
    世界: {当前地点:'测试山'}, 主角: {姓名:'甲', 性别:'女', 年龄:27, 境界:'金丹期（DC:49）',
      气运: {剑痴:{类型:'被动', 效果:'', 使用状态:'常驻', 压制状态:'造化台借调'}}},
    人物: {灵汐:{性别:'女',关系阶段:'本命器灵'}}, 道侣:{}, 灵宠:{}, $器灵台词:['风起了。'],
  };
  const floor = () => ({mes:'测试',swipe_id:0,variables:[{stat_data:structuredClone(stat)}]});
  const ctx = {chatId:'w01',name2:'《道渊》v5.6',extensionSettings:{},
    chatMetadata:{[key]:{[id]:structuredClone(state)}},chat:[{mes:'开局'},floor()],saveMetadata:async()=>true};
  const win = {SillyTavern:{getContext:()=>ctx},Mvu:{getMvuData:()=>ctx.chat.at(-1).variables[0]}};
  const host = createStHostAdapter({win,lazyManifestOverride:[]});
  const w = registry.registerL2Widget(widget);
  t.after(()=>{host.destroy();registry.clearL2Widgets();});
  const deps = {side:'user',actualSide:'user',chatId:ctx.chatId,isDaoyuan:true,
    getStatData:()=>host.getSnapshot().statData,getWidgetState:host.getL2WidgetState,setWidgetState:host.setL2WidgetState,notify(){}};
  const read = () => host.getL2WidgetState(id);
  const bridge = extra => registry.createL2WidgetBridge(w,{...deps,...extra});
  const inject = async () => {
    const ev = {chat:[{role:'user',content:'赏花'}]};
    await host.injectMainChatPromptsOnReady(ev);
    return ev.chat;
  };
  const reply = (requestId,echoReply,meta={}) => registry.dispatchL2WidgetsSidecarIngest({
    parsedSidecar:{l2Widgets:{[id]:{echoReply,essenceDelta:2}}},
    meta:{chatId:ctx.chatId,messageId:ctx.chat.length-1,swipeId:0,requestId,...meta},
    statData:deps.getStatData(),hostDeps:deps,
  });
  return {ctx,read,bridge,inject,reply,floor,host};
}

const active = {schemaVersion:4,actStage:1,firstCondenseBonusClaimed:true,slots:{slot_1:{fortuneName:'剑痴'}}};
const whisper = (text,channel='main-chat') => ({
  echoId:'echo-'+Math.random(),kind:'zaohua-resonance',channel,text,targetCharName:'灵汐',
});

for (const side of ['user','char']) {
  test('W01 '+side+' 空闲零增量，随轮唯一认领，重复包不再加灵韵', async t=>{
    const h=fixture(t,side==='user'?{}:active);
    const b=h.bridge(side==='char'?{side,actualSide:side,targetCharName:'灵汐'}:{});
    const idle=await h.inject();
    assert.deepEqual(idle,[{role:'user',content:'赏花'}]);
    const q=await b.enqueueAction(whisper('看看天色'));
    assert.ok(q.ok);
    const ev=await h.inject();
    assert.equal(ev.map(m=>m.content).join('').split('看看天色').length-1,1);
    assert.ok(ev.some(m=>m.content.includes('风起了。')));
    h.ctx.chat.push(h.floor());
    const meta={source:'message-received'};
    assert.deepEqual(h.reply('','暮色好看',meta).dispatchedIds,[id]);
    h.reply('','暮色好看',meta);
    assert.equal(h.read().echoLogs[0].actionId,q.queued.actionId);
    assert.equal(h.read().v2.floorJournal.entries[2].operations[0].actionId,q.queued.actionId);
    assert.equal(h.read().echoLogs[0].text,'看看天色');
    assert.equal(h.read().zaohuaEssence,2);
    assert.equal(h.read().resonanceCount,1);
    assert.deepEqual(await h.inject(),idle);
  });
}

for (const failSave of [false,true]) {
  test('W01 即刻传念只请求一次，'+(failSave?'回响保存失败只重存原结果':'落盘后才确认'),async t=>{
    const h=fixture(t);
    let sent=0, allowSave=!failSave;
    h.ctx.saveMetadata=async()=>!sent||allowSave;
    t.mock.method(globalThis,'fetch',async url=>{
      assert.match(String(url),/^http:\/\/127\.0\.0\.1:9999\/mock-extra\/v1\/chat\/completions/);
      sent++;
      const content='<MysticEyeData>'+JSON.stringify({l2Widgets:{[id]:{echoReply:'云散了',essenceDelta:3}}})+'</MysticEyeData>';
      return {ok:true,status:200,json:async()=>({choices:[{message:{role:'assistant',content}}]}),text:async()=>''};
    });
    const cfg=h.host.getSettings();
    cfg.extraApi={...cfg.extraApi,enabled:true,provider:'openai',baseUrl:'http://127.0.0.1:9999/mock-extra',model:'fixture',apiKey:''};
    const b=h.bridge({getOutputMode:()=>'extra-api',triggerImmediateAction:h.host.triggerImmediateL2Action});
    const result=await b.enqueueAction(whisper('天色如何','immediate'),{immediate:true});
    assert.equal(sent,1,JSON.stringify(result));
    assert.equal(result.ok,!failSave,JSON.stringify(result));
    if(failSave){
      assert.equal(result.needsReview,true);
      allowSave=true;
      const saved=await b.resaveUnconfirmedResult(result.queued.actionId);
      assert.equal(saved.ok,true,JSON.stringify(saved));
    }
    assert.equal(sent,1);
    assert.equal(h.read().zaohuaEssence,3);
    assert.equal(h.read().v2.floorJournal.entries[1].operations[0].actionId,result.queued.actionId);
    assert.deepEqual(h.read().echoLogs.map(e=>[e.text,e.reply]),[['天色如何','云散了']]);
    assert.equal(h.read().resonanceCount,1);
  });
}

test('W01 两条私语按实际请求归属回填，拒绝错聊、无号、伪号与重放', async t=>{
  const h=fixture(t,active);
  const b=h.bridge();
  const send=async text=>{
    const q=await b.enqueueAction(whisper(text,'immediate'));
    const a=registry.beginWidgetAttempt({chatId:'w01',widgetId:id,actionIds:[q.queued.actionId],
      channel:'extra-api',originFloor:'1',expectedReplyFloor:'1'});
    return a.attempt.requestId;
  };
  const first=await send('甲问'),second=await send('乙问');
  for (const result of [h.reply('','不明'),h.reply('x','伪造'),h.reply(first,'旧聊',{chatId:'elsewhere'})]) {
    assert.deepEqual(result.dispatchedIds,[]);
  }
  assert.equal(h.read().echoLogs,undefined);
  h.reply(second,'乙答');
  h.reply(first,'甲答');
  h.reply(first,'恶意重放');
  assert.deepEqual(h.read().echoLogs.map(v=>[v.text,v.reply]),[['乙问','乙答'],['甲问','甲答']]);
  assert.equal(h.read().zaohuaEssence,4);
});

test('W01 空来源通用结算拒绝，未来档与跨楼令牌拒写',async t=>{
  const h=fixture(t,{schemaVersion:4});
  const b=h.bridge();
  const q=await b.enqueueAction(whisper('入队'));
  const settle=await b.settleAction({actionId:q.queued.actionId,sourceIds:[]});
  assert.equal(settle.blocked,true);
  assert.match(settle.reason,/来源/);
  const token=b.getLingxiScope();
  h.ctx.chat.push(h.floor());
  const stale=await b.commitLingxiLocal({token,kind:'form',next:{schemaVersion:4}});
  assert.equal(stale.ok,false);
  h.ctx.chatMetadata[key][id].v2.version=3;
  assert.equal(b.getLingxiScope().readonly,true);
  assert.equal((await b.commitLingxiLocal({token:b.getLingxiScope(),kind:'form',next:{schemaVersion:4}})).ok,false);
});

test('W01 17 层真实版本日志，同楼双写、停用后回退、超窗冻结',async t=>{
  const h=fixture(t,{schemaVersion:4,syncYujianEnabled:false});
  const change=async value=>{
    const b=h.bridge();
    const result=await b.commitLingxiLocal({kind:'jade',token:b.getLingxiScope(),next:{schemaVersion:4,syncYujianEnabled:value}});
    assert.ok(result.ok,result.reason);
  };
  for(let i=1;i<=17;i++){
    if(i>1)h.ctx.chat.push(h.floor());
    await change(i%2===1);
    if(i===2)await change(false);
  }
  const current=h.read();
  const opts={chatId:'w01',widgetId:id,latestHostFloor:17};
  assert.equal(applyHostFloorRollback(current,{...opts,targetFloor:1}).readonly,true);
  assert.equal(applyHostFloorRollback(current,{...opts,targetFloor:5,reason:'browse-history'}).viewOnly,true);
  const rollback=applyHostFloorRollback(current,{...opts,targetFloor:2,reason:'swipe'});
  assert.equal(rollback.revertedFloors.length,16);
  assert.equal(rollback.state.syncYujianEnabled,true);
  registry.setL2WidgetEnabled(id,false);
  const result=rollbackPersistedWidgetsInChat(h.ctx,{...opts,targetFloor:2,reason:'delete'});
  assert.deepEqual(result.rolledBackIds,[id]);
  assert.equal(h.read().syncYujianEnabled,true);
});

test('W01 即刻与随轮回响在删楼时连同奖励回退，重复回退不重复扣减', async t=>{
  const h=fixture(t,{...active,zaohuaEssence:100});
  const b=h.bridge();
  const q=await b.enqueueAction(whisper('昨日雨','immediate'));
  const a=registry.beginWidgetAttempt({chatId:'w01',widgetId:id,actionIds:[q.queued.actionId],
    channel:'extra-api',originFloor:'1',expectedReplyFloor:'1'});
  h.reply(a.attempt.requestId,'雨过天青');
  assert.equal(h.read().zaohuaEssence,102);
  await b.enqueueAction(whisper('今日风'));
  await h.inject();
  h.ctx.chat.push(h.floor());
  h.reply('','风吹云散',{source:'message-received'});
  assert.equal(h.read().zaohuaEssence,104);
  registry.setL2WidgetEnabled(id,false);
  for(const floor of [2,2,1]){
    const result=h.host.handleFloorRollback({chatId:'w01',messageId:floor,reason:'delete'});
    assert.ok(!result.readonly);
    assert.equal(h.read().zaohuaEssence,floor===2?102:100);
    assert.equal(h.read().resonanceCount||0,floor===2?1:0);
    assert.equal(h.read().echoLogs?.length||0,floor===2?1:0);
  }
});

test('W01 重开仅恢复已确认的随轮传念，草稿与正文不进共享账本，撤销后清除', async t=>{
  const h=fixture(t,{schemaVersion:4});
  const b=h.bridge();
  const q=await b.enqueueAction(whisper('听雨'));
  assert.ok(q.ok);
  b.setDraft({kind:'zaohua-resonance',input:{text:'不发送'}});
  const disk=structuredClone(h.read());
  assert.doesNotMatch(JSON.stringify(disk.v2.actionLedger),/听雨|不发送/);
  assert.doesNotMatch(JSON.stringify(disk),/不发送/);
  h.host.destroy();
  for(const cancel of [true,false]){
    const fresh=fixture(t,disk);
    const reopened=fresh.bridge();
    assert.equal(reopened.getPendingActions()[0]?.text,'听雨');
    if(cancel){
      assert.ok((await reopened.cancelAction(q.queued.actionId)).ok);
      assert.doesNotMatch(JSON.stringify(fresh.read()),/听雨/);
      assert.deepEqual(await fresh.inject(),[{role:'user',content:'赏花'}]);
    }else{
      const prompt=JSON.stringify(await fresh.inject());
      assert.equal(prompt.split('听雨').length-1,1);
      fresh.ctx.chat.push(fresh.floor());
      assert.deepEqual(fresh.reply('','雨停了',{source:'message-received'}).dispatchedIds,[id]);
      assert.equal(fresh.read().echoLogs[0].text,'听雨');
      assert.equal(fresh.read().echoLogs[0].actionId,q.queued.actionId);
    }
    fresh.host.destroy();
  }
});
