// Offline regression. Use the unchanged HUD fixture and the real adapter,
// registry, prompt injector and W03 buttons. Only ST and transport are mocked.
const assert = require('node:assert/strict');
const { launch, render } = require('./hudFixture.cjs');
const pane = '.nyp-char-detail-view.is-active ';
const tab = pane + '.nyp-vision-tab[data-l2-widget-id="daoqu-yudie"]';
const button = name => pane + '[data-dqyd-act="' + name + '"]';

async function start(mode) {
  const {createStHostAdapter} = await import('./core/stHostAdapter.js');
  const reg = await import('./modules/l2WidgetRegistry.js');
  const id = 'daoqu-yudie';
  const stat = structuredClone(ctx.adapter.getSnapshot().statData);
  stat.主角.年龄 = 29;
  stat.道侣.云舒.年龄 = 27;
  const tag = data => '<MysticEyeData>' + JSON.stringify(data) + '</MysticEyeData>';
  const scene = {在场:{云舒:{身份:'修士',性别:'女'}}};
  const report = {l2Widgets:{[id]:{reports:{'char::云舒':{
    targetName:'云舒',side:'char',sensitivityScore:74,updatedAt:'<b data-unsafe="1">演练</b>',
  }}}}};
  const old = {targetName:'云舒',targetKey:'char::云舒',side:'char',sensitivityScore:26,updatedAt:'旧档案',parts:[]};
  const c = {
    chatId:'TEST', name2:'《道渊》v5.7.1', extensionSettings:{},
    chatMetadata:{[reg.L2_WIDGET_METADATA_KEY]:{[id]:{reports:{'char::云舒':old}}}},
    saveMetadata:async () => true,
    chat:[{mes:'开局' + tag(scene),swipe_id:0},
      {mes:'测试' + (['prior','extraPrior'].includes(mode) ? '' : tag(scene)),swipe_id:0,variables:[{stat_data:stat}]}],
  };
  const calls = [];
  const win = {
    SillyTavern:{getContext:() => c},
    Mvu:{getMvuData:s => c.chat[s.message_id]?.variables?.[0]},
    TavernHelper:{generateRaw:async args => {
      calls.push(JSON.stringify(args).includes(id));
      if (mode === 'extraStale') await new Promise(resolve => { window.qa.release = resolve; });
      return tag(mode === 'extraWithScene' ? {...scene,...report} : report);
    }},
  };
  window.SillyTavern = win.SillyTavern;
  const a = createStHostAdapter({win,lazyManifestOverride:[]});
  if (mode.startsWith('extra')) {
    a.onUpdateSettings({extraApi:{provider:'st-native',enabled:true,stNativeConfirmed:true,autoParseOnMissing:true}});
  }
  const pending = () => reg.getWidgetPendingBuffer(id).map(i => i.status);
  window.qa = {c,a,stat,scene,report,tag,calls,mode,id,pending};
  const adapter = ctx.adapter;
  const pm = adapter.getPortraitManager();
  hud.destroy();
  Object.assign(adapter,a,{
    getPortraitManager:() => pm,notifyHost:() => {},
    getSnapshot:() => {
      const sn = a.getSnapshot();
      return {...sn,settings:{...sn.settings,theme:'pine-gold',minimized:false,enabled:true}};
    },
  });
  await ctx.start();
}

async function mainReply() {
  const {c,a,stat,scene,report,tag,mode,id,pending} = qa;
  c.chat.push({mes:'检查',is_user:true});
  a.setHostStreaming(true);
  const e = {chat:[{role:'user',content:'检查'}]};
  a.syncPrompt(false);
  await a.injectMainChatPromptsOnReady(e,false);
  // Rendering between send and reply observes the last assistant floor.
  a.getSnapshot();
  const sent = pending();
  if (mode === 'late') {
    c.chat.push({mes:'临时',swipe_id:0});
    a.setHostStreaming(false);
    a.getSnapshot();
    c.chat.pop();
  }
  const data = mode === 'noReport' ? scene : mode === 'noScene' ? report : {...scene,...report};
  c.chat.push({mes:'回复' + (mode === 'retry' ? '' : tag(data)),swipe_id:0,variables:[{stat_data:structuredClone(stat)}]});
  a.setHostStreaming(false);
  a.getSnapshot();
  const consumed = a.ingestLatestL2WidgetSidecars(null,{source:'message-received'}).dispatchedIds.includes(id);
  const duplicate = a.ingestLatestL2WidgetSidecars(null,{source:'character-rendered'}).dispatchedIds.includes(id);
  return {injected:JSON.stringify(e.chat).includes(id),sent,consumed,duplicate};
}

async function checkWidths({page,settle},mode) {
  const body = page.locator(pane + '.nyp-char-l2-body');
  for (const width of [239,255,293,320]) {
    await body.evaluate((el,w) => { el.style.width = w + 'px'; },width);
    await settle();
    const result = await body.evaluate(el => {
      const regions = [el,...el.querySelectorAll('.dyw-dqyd,.dyw-dqyd-pending-bar,.dyw-dqyd-scanbar,.dyw-dqyd-mode-bar')];
      return {width:el.clientWidth,overflow:regions
        .filter(node => node.clientWidth && node.scrollWidth > node.clientWidth + 1)
        .map(node => [node.className,node.clientWidth,node.scrollWidth])};
    });
    assert.deepEqual(result,{width,overflow:[]},mode + ' width ' + width + ' ' + JSON.stringify(result));
  }
  await body.evaluate(el => { el.style.width = ''; });
}

async function run(browser,mode) {
  const h = await render(browser,1360,920,{n:1,empty:true});
  const {page,settle,click,show} = h;
  const score = () => page.locator(pane + '.dyw-dqyd-kpi-val.is-gold').first().textContent();
  try {
    await page.evaluate(start,mode);
    await settle();
    await show('l');
    await click(tab);
    assert.equal(await score(),'26 / 100');
    const immediate = mode.startsWith('extra') || mode === 'silent';
    await click(button(immediate ? 'scan-single' : 'queue-single'));
    if (!immediate) {
      assert.deepEqual(await page.evaluate(() => qa.pending()),['queued']);
      if (mode === 'normal') await checkWidths(h,mode);
      await page.evaluate(() => hud.refresh(true));
      const injected = await page.evaluate(mainReply);
      assert.deepEqual(injected,{injected:true,sent:['sending'],consumed:!['noReport','retry'].includes(mode),duplicate:false});
      if (mode === 'retry') {
        await page.evaluate(() => hud.refresh(true));
        await settle();
        assert.deepEqual(await page.evaluate(() => qa.pending()),['retryable']);
        assert.equal(await score(),'26 / 100');
        await click('[data-op="retry"]:visible');
        await page.evaluate(() => { qa.mode = 'noScene'; });
        assert.deepEqual(await page.evaluate(mainReply),{injected:true,sent:['sending'],consumed:true,duplicate:false});
      }
    } else if (mode === 'extraStale') {
      await page.waitForFunction(() => !!qa.release);
      await page.evaluate(() => { qa.c.chatId = 'OTHER'; qa.a.getSnapshot(); qa.release(); });
    }
    await page.waitForFunction(() => !qa.pending().includes('sending'));
    await page.evaluate(() => hud.refresh(true));
    await settle();
    const result = await page.evaluate(() => ({
      score:qa.a.getL2WidgetState(qa.id)?.reports?.['char::云舒']?.sensitivityScore,
      pending:qa.pending(), calls:qa.calls,
    }));
    const expected = ['noReport','extraStale'].includes(mode) ? 26 : 74;
    assert.equal(result.score,expected);
    assert.deepEqual(result.calls,immediate ? [true] : []);
    if (mode !== 'extraStale') {
      assert.deepEqual(result.pending,mode === 'noReport' ? ['retryable'] : []);
      assert.equal(await score(),expected + ' / 100');
    }
    if (mode === 'noReport') {
      assert.match(await page.locator(pane + '[data-dqyd-pending-banner]').textContent(),/重试/);
      await checkWidths(h,mode);
    }
    if (mode === 'noScene') {
      await checkWidths(h,mode);
      await click(button('open-wide'));
      assert.equal(await page.locator('[data-unsafe]').count(),0);
    }
    assert.deepEqual(h.errors,[]);
    assert.deepEqual(h.unexpected,[]);
    console.log('PASS',mode,JSON.stringify(result));
  } finally {
    await page.close();
  }
}

(async () => {
  const browser = await launch();
  try {
    for (const mode of ['normal','noScene','noReport','retry','late','prior','silent','extra','extraPrior','extraWithScene','extraStale']) {
      await run(browser,mode);
    }
  } finally {
    await browser.close();
  }
})().catch(err => { console.error(err); process.exitCode = 1; });
