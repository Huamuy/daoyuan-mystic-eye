// Exercise the extension entry point and the actual touch UI. The host,
// native metadata store and model are isolated. No live chat or provider.
const assert = require('node:assert/strict');
const path = require('node:path');
const { launch, render } = require('./hudFixture.cjs');

async function boot({ person, extra }) {
  const { bootDaoyuanMysticEyeExtension } = await import('./index.js');
  const reg = await import('./modules/l2WidgetRegistry.js');
  const stat = structuredClone(ctx.adapter.getSnapshot().statData);
  const id = 'daoqu-yudie', name = '苏清雪', key = 'char::' + name;
  const scene = { 在场: Object.fromEntries(Object.keys(stat.道侣).map(n => [n, { 性别:'女' }])) };
  stat.道侣[name].性别 = '女修';
  if (person) {
    stat.人物 = { [name]:stat.道侣[name] };
    delete stat.道侣[name];
  }
  const tag = data => '<MysticEyeData>' + JSON.stringify(data) + '</MysticEyeData>';
  const report = { l2Widgets:{ [id]:{ reports:{ [key]:{ targetName:name, side:'char', sensitivityScore:74 } } } } };
  const bucket = reg.L2_WIDGET_METADATA_KEY;
  const old = { targetName:name, targetKey:key, side:'char', sensitivityScore:26, parts:[] };
  const chatMetadata = { [bucket]:{ [id]:{ reports:{ [key]:old } } } };
  const disk = { meta:structuredClone(chatMetadata), saves:0, reads:0 };
  const chat = [
    { mes:'开局' + tag(scene), swipe_id:0 },
    { mes:'测试' + tag(scene), swipe_id:0, variables:[{ stat_data:stat }] },
  ];
  const listeners = new Map();
  const eventSource = {
    on(k,f) { listeners.set(k,[...(listeners.get(k) || []),f]); },
    removeListener(k,f) { listeners.set(k,(listeners.get(k) || []).filter(l => l !== f)); },
    async emit(k,...args) { for (const f of listeners.get(k) || []) await f(...args); },
  };
  const host = {
    chat, chatMetadata, chatId:'TEST', extensionSettings:{}, name2:'《道渊》v5.7.1', characterId:0,
    characters:[{ name:'《道渊》v5.7.1', chat:'TEST', avatar:'card.png' }],
    eventSource, eventTypes:{ CHAT_CHANGED:'chat_id_changed', GENERATE_AFTER_DATA:'generate_after_data' },
    saveMetadata:async () => { disk.meta = structuredClone(chatMetadata); disk.saves++; },
    saveMetadataDebounced() {}, saveSettingsDebounced() {},
  };
  hud.destroy();
  window.SillyTavern = { getContext:() => ({ ...host }) };
  window.Mvu = { getMvuData:s => chat[s.message_id]?.variables?.[0] };
  const calls = [];
  window.TavernHelper = { generateRaw:async args => {
    calls.push(JSON.stringify(args).includes(key));
    return tag(report);
  } };
  window.__TAURITAVERN__ = { api:{ chat:{ current:{ handle:() => ({
    ref:{ kind:'character', characterId:'card', fileName:'TEST' },
    metadata:{ get:async () => { disk.reads++; return structuredClone(disk.meta); } },
  }) } } } };
  const ext = await bootDaoyuanMysticEyeExtension();
  const pm = ext.adapter.getPromptConfig();
  ext.adapter.onUpdateSettings({promptManager:{...pm,entries:[...pm.entries,{
    id:'turn-control',enabled:true,name:'控制项',role:'system',scope:'chat',position:'system',content:'custom-main-rule',
  }]}});
  if (extra) ext.adapter.onUpdateSettings({
    extraApi:{ provider:'st-native', enabled:true, stNativeConfirmed:true, autoParseOnMissing:true },
  });
  window.hud = ext.hud;
  window.s = document.querySelector('#nyp-mvu-floating-drawer').shadowRoot;
  window.$ = sel => s.querySelector(sel);
  window.$$ = sel => [...s.querySelectorAll(sel)];
  window.turn = {
    id, name, key, stat, chat, calls, tag, report, emit:eventSource.emit,
    pending:() => reg.getWidgetPendingBuffer(id).map(a => a.status),
    saved:() => ({ score:disk.meta[bucket][id].reports[key].sensitivityScore,
      reads:disk.reads, saves:disk.saves, calls }),
  };
  await hud.refresh(true);
  hud.openDrawer();
}

async function send(mode) {
  const { chat, key, tag, report, emit, pending, stat } = turn;
  const message = mode === 'auto' ? '苏清雪完成了双修。' : '继续';
  const preview = { chat:[{ role:'user', content:'预览' }], dryRun:true };
  await emit('generation_started','normal',{},true);
  await emit('chat_completion_prompt_ready',preview);
  await emit('generate_after_data',{ prompt:preview.chat },true);
  const afterPreview = pending();

  await emit('generation_started','normal',{},false);
  if (mode === 'auto') {
    const early = { chat:[{role:'user',content:'后台请求'}] };
    await emit('chat_completion_prompt_ready',early);
    if (JSON.stringify(early.chat).includes(key)) throw new Error('后台请求抢走自动补查');
  }
  chat.push({ is_user:true, mes:message });
  await emit('message_sent',chat.length-1);
  // A nested raw prompt can fire even after MESSAGE_SENT.
  const raw = { chat:[{ role:'assistant', content:'往事'+tag(report) },{ role:'user', content:'后台' }] };
  await emit('chat_completion_prompt_ready',raw);
  const background = JSON.stringify(raw.chat);
  const afterRaw = pending();
  const e = { chat:[{ role:'system', content:'道渊小手机 Mandatory per-category checklist' },
    { role:'user', content:message }], dryRun:false };
  if (mode === 'locked') await emit('mag_variable_update_started');
  if (mode !== 'text') await emit('chat_completion_prompt_ready',e);
  const data = { prompt:mode === 'text' ? message + '\nAssistant:' : e.chat };
  await emit('generate_after_data',data,false);
  const text = Array.isArray(data.prompt) ? data.prompt.map(m => m.content).join('\n') : data.prompt;
  const requested = text.includes(key);
  if (mode === 'auto' && !text.includes('custom-main-rule')) throw new Error('漏发自定义提示');
  if (mode === 'stop' || mode === 'network') {
    await emit(mode === 'stop' ? 'generation_stopped' : 'generation_ended',chat.length);
    return {afterPreview,afterRaw,requested,count:text.split('[daoqu-yudie]').length-1,
      leaked:background.includes(key) || background.includes('MysticEyeData'),suffix:true};
  }
  const msg = { mes:'...', swipe_id:0, swipes:['...'] };
  chat.push(msg);
  await emit('stream_token_received','...');
  if (mode === 'normal' || mode === 'stub') await emit('message_received',chat.length-1,'normal');
  await hud.refresh(true);
  if (mode === 'stub') {
    await emit('generation_ended',chat.length);
    await emit('generation_stopped');
    return {afterPreview,afterRaw,requested,count:text.split('[daoqu-yudie]').length-1,
      leaked:background.includes(key) || background.includes('MysticEyeData'),suffix:true};
  }
  msg.mes = '正文' + (mode !== 'missing' && (requested || mode === 'locked') ? tag(report) : '');
  msg.swipes = [msg.mes];
  await emit('generation_ended',chat.length);
  await emit('message_received',chat.length-1,'normal');
  await emit('character_message_rendered',chat.length-1,'normal');
  msg.variables = [{ stat_data:structuredClone(stat) }];
  await emit('mag_variable_update_ended');
  return { afterPreview, afterRaw, requested, count:text.split('[daoqu-yudie]').length-1,
    leaked:background.includes(key) || background.includes('MysticEyeData'),
    suffix:mode !== 'text' || text.endsWith('继续\nAssistant:') };
}

async function exercise(browser, mode) {
  const h = await render(browser,390,844,{ n:3, empty:true, touch:true });
  const { page, click, settle } = h;
  const pane = '.nyp-char-detail-view.is-active ';
  const extra = mode === 'extra';
  const missed = ['missing','locked','stop','stub','network'].includes(mode);
  try {
    // The shared fixture only serves module directories, not the entry point.
    await page.route('**/*',route => {
      const u = new URL(route.request().url());
      if (u.origin !== 'https://local-hud.test') return route.abort();
      if (/^\/(index|(?:core|modules)\/(?:l2Widgets\/)?[\w-]+)\.js$/.test(u.pathname)) {
        return route.fulfill({ path:path.resolve(u.pathname.slice(1)), contentType:'application/javascript' });
      }
      if (/portrait|\.(?:webp|png|json|jpg|jpeg)$/i.test(u.pathname)) {
        return route.fulfill({ contentType:'application/json', body:'{}' });
      }
      return route.fallback();
    });
    await page.evaluate(boot,{ person:mode === 'text', extra });
    await settle();
    await page.evaluate(() => hud.openCharDetail(turn.name));
    await settle();
    await click(pane+'.nyp-vision-tab[data-l2-widget-id="daoqu-yudie"]');
    if (mode !== 'auto') await click(pane+'[data-dqyd-act="'+(extra?'scan-single':'queue-single')+'"]');
    if (mode === 'cancel') {
      const bar = page.locator('.is-left-l2 .nyp-l2-actionbar-title');
      const banner = page.locator(pane+'[data-dqyd-pending-banner]');
      assert.match(await bar.textContent(),/1 项/);
      await click(pane+'[data-dqyd-act="cancel-pending"]');
      assert.deepEqual(await page.evaluate(() => turn.pending()),[]);
      assert.equal(await banner.count(),0);
      assert.equal(await bar.count(),0,'顶部动作账本必须与取消待办同步');
      const next = await page.evaluate(send,'normal');
      assert.equal(next.requested,false);
      assert.equal(next.count,0);
      assert.equal((await page.evaluate(() => turn.saved())).score,26);
      assert.deepEqual(h.errors.filter(e => !e.includes('Permissions policy violation: unload')),[]);
      console.log('PASS mobile cancel, ledger and next prompt both empty');
      return;
    }
    if (mode === 'normal') {
      for (const type of ['continue','regenerate','swipe','normal']) {
        const result = await page.evaluate(async type => {
          await turn.emit('generation_started',type,{},false);
          const e = {chat:[{role:'user',content:'历史内容'}],dryRun:false};
          await turn.emit('chat_completion_prompt_ready',e);
          const data = {prompt:e.chat};
          await turn.emit('generate_after_data',data,false);
          await turn.emit('generation_ended',turn.chat.length);
          const text = JSON.stringify(data.prompt);
          return {custom:text.includes('custom-main-rule'), requested:text.includes(turn.key),
            emptyRule:text.includes('魔眼二级扩展组件单通道协议'), state:turn.pending()};
        },type);
        assert.deepEqual(result,{custom:true,requested:false,emptyRule:false,state:['queued']},type);
      }
    }
    await click('[data-hud-act="minimize"]:visible');
    await page.setViewportSize({width:390,height:471});
    await settle();

    const checkTurn = async (kind, staged) => {
      const sent = await page.evaluate(send,kind);
      const expected = staged ? [staged] : [];
      assert.deepEqual(sent.afterPreview,expected);
      assert.deepEqual(sent.afterRaw,expected);
      assert.equal(sent.leaked,false);
      assert.equal(sent.requested,kind !== 'locked');
      assert.equal(sent.count,kind === 'locked' ? 0 : 1);
      assert.equal(sent.suffix,true);
    };
    if (!extra) await checkTurn(mode,mode === 'auto' ? null : 'queued');
    await page.setViewportSize({width:390,height:844});
    await page.evaluate(async () => { await hud.refresh(true); hud.openDrawer(); });
    await settle();
    const banner = page.locator(pane+'[data-dqyd-pending-banner]');
    if (missed) {
      assert.deepEqual(await page.evaluate(() => turn.pending()),['retryable']);
      assert.equal((await page.evaluate(() => turn.saved())).score,26);
      assert.match(await banner.textContent(),mode === 'locked' ? /未随正文发送/ :
        mode === 'missing' ? /没有可用/ : /中断|未产生回复/);
      await click('[data-op="retry"]:visible');
      assert.match(await banner.textContent(),/发送下一条/);
      if (mode === 'network') {
        await click('[data-op="cancel"]:visible');
        assert.deepEqual(await page.evaluate(() => turn.pending()),[]);
        assert.equal(await banner.count(),0);
        await click(pane+'[data-dqyd-act="queue-single"]');
      }
      await click('[data-hud-act="minimize"]:visible');
      await checkTurn('retry',mode === 'network' ? 'queued' : 'sending');
    }
    await page.waitForFunction(() => !turn.pending().length && turn.saved().score === 74);
    await page.evaluate(async () => { await hud.refresh(true); hud.openDrawer(); });
    await settle();
    const result = await page.evaluate(() => turn.saved());
    assert.equal(result.saves,1);
    assert.ok(result.reads >= 1);
    assert.deepEqual(result.calls,extra ? [true] : []);
    assert.equal(await page.locator(pane+'.dyw-dqyd-kpi-val.is-gold').first().textContent(),'74 / 100');
    assert.equal(await banner.count(),0);
    assert.deepEqual(h.unexpected,[]);
    assert.deepEqual(h.errors.filter(e => !e.includes('Permissions policy violation: unload')),[]);
    console.log('PASS mobile',mode,result);
  } finally {
    await page.close();
  }
}

(async () => {
  const browser = await launch();
  try {
    for (const mode of ['cancel','normal','stop','stub','network','missing','locked','text','auto','extra']) await exercise(browser,mode);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode=1; });
