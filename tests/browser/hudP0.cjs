// Real renderer + production host adapter, synthetic chat and MVU only.
const assert = require('node:assert/strict');
const { launch, render } = require('./hudFixture.cjs');

async function run() {
  const browser = await launch();
  try {
    const { page, show, settle, errors, unexpected } = await render(browser, 390, 844,
      { gender: '女', simple: true, empty: true, body: 0 });
    const counts = await page.evaluate(async () => {
      const { createHudHost } = await import('./core/hudHost.js');
      const { createDaoyuanExtensionHud } = await import('./modules/hudRenderer.js');
      const { createStHostAdapter } = await import('./core/stHostAdapter.js');
      const registry = await import('./modules/l2WidgetRegistry.js');
      const { default: channel } = await import('./modules/l2Widgets/xiuzhen-chat-group.js');
      const stat = ctx.adapter.getSnapshot().statData;
      hud.destroy();
      const chat = Array.from({ length: 61 }, (_, i) => ({
        mes: String(i) + '楼层'.repeat(500), swipe_id: 0, variables: [{ stat_data: stat }],
      }));
      const st = { chat, chatId: 'P0-A', name2: '《道渊》v5.6', extensionSettings: {}, chatMetadata: {} };
      let reads = 0, writes = 0;
      const adapter = createStHostAdapter({ lazyManifestOverride: [], win: {
        SillyTavern: { getContext: () => st },
        Mvu: { getMvuData: scope => chat[scope.message_id]?.variables?.[0], replaceMvuData: () => writes++ },
        TavernHelper: { generateRaw: () => writes++ },
      } });
      const host = createHudHost({ ...adapter, getSnapshot() { reads++; return adapter.getSnapshot(); },
        getPortraitManager: ctx.adapter.getPortraitManager }, window);
      window.hud = createDaoyuanExtensionHud(host);
      const off = registry.subscribeL2Widgets(() => host.scheduleWidgetRefresh());
      await hud.refresh(true);
      window.s = hud.getShadowRoot();
      const wrap = $('.nyp-wrap');
      reads = 0;
      hud.openDrawer();
      hud.closeDrawer();
      hud.openDrawer();
      const toggles = reads;
      const preserved = wrap === $('.nyp-wrap');
      reads = 0;
      registry.unregisterL2Widget(channel.id);
      registry.registerL2Widget(channel);
      host.scheduleWidgetRefresh();
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const reload = reads;
      window.p0 = { adapter, st, off, writes: () => writes };
      return { toggles, preserved, reload, rebuilt: wrap !== $('.nyp-wrap') };
    });
    console.log('HUD counters', counts);
    assert.deepEqual(counts, { toggles: 0, preserved: true, reload: 1, rebuilt: true });
    await show('r');
    const tabs = () => page.evaluate(() => $$('[data-user-l2-tab]').map(t => t.dataset.userL2Tab));
    assert.deepEqual(await tabs(), ['qiyun', 'tianming-zaohua-tai']);
    await page.evaluate(() => p0.adapter.setDebugForceUnlock(true));
    await settle();
    await show('r');
    for (const id of ['xiuzhen-chat-group','daoqu-yudie','feiyin-lingqi']) {
      assert.ok((await tabs()).includes(id), id);
      const mounted = await page.evaluate(id => {
        $('[data-user-l2-tab="' + id + '"]').click();
        const slot = $('[data-user-widget-slot="' + id + '"]');
        return slot?.childElementCount > 0 && !slot.querySelector('.nyp-widget-err-card');
      }, id);
      assert.ok(mounted, id + ' must render a real preview');
    }
    await page.evaluate(() => p0.adapter.setDebugForceUnlock(false));
    await settle();
    await show('r');
    assert.deepEqual(await tabs(), ['qiyun', 'tianming-zaohua-tai']);
    await page.evaluate(async () => {
      p0.st.chatId = 'P0-B';
      await hud.refresh(true);
    });
    await settle();
    await show('r');
    assert.deepEqual(await tabs(), ['qiyun', 'tianming-zaohua-tai']);
    assert.equal(await page.evaluate(() => {
      p0.off();
      hud.destroy();
      p0.adapter.destroy();
      return p0.writes();
    }), 0);
    assert.deepEqual(errors, []);
    assert.deepEqual(unexpected, []);
    console.log('PASS mobile HUD preview, close, redraw and chat switch');
  } finally {
    await browser.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
