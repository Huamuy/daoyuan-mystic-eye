const assert = require('node:assert/strict');
const { launch, render } = require('./hudFixture.cjs');

async function run() {
  const browser = await launch();
  try {
    const { page, errors, unexpected } = await render(browser, 390, 844, { n: 5, motion: true, empty: true });
    await page.evaluate(async () => {
      const { registerHostAdapterCapabilities, bindSessionToHost } = await import('./modules/l2HostStoreCoordinator.js');
      const { snapshotAccess } = await import('./modules/fortuneSession.js');
      const context = { chatId: 'TEST', characterId: 0, characters: [{ avatar: 'card.png', chat: 'TEST' }] };
      window.events = [];
      const handle = {
        ref: { kind: 'character', characterId: 'card', fileName: 'TEST' },
        store: {
          getJson: async () => { events.push('read'); return 'right'; },
          setJson: async value => events.push(value),
        },
      };
      const host = registerHostAdapterCapabilities({
        getStContext: () => context,
        getNativeChat: () => ({ current: { handle: () => handle } }),
      });
      hud.closeDrawer();
      Object.defineProperty(document, 'hidden', { value: true, configurable: true });
      bindSessionToHost(snapshotAccess(ctx.adapter.getSnapshot().statData).sessionId, host);
      await hud.refresh(true);
      const wrap = $('.nyp-wrap');
      const hydrate = wrap.__nypHydrateSide;
      wrap.__nypHydrateSide = side => { events.push(side); return hydrate(side); };
      hud.openDrawer();
    });
    await page.waitForFunction(() => s.host.classList.contains('is-open'));
    assert.deepEqual(await page.evaluate(() => events), []);
    await page.evaluate(() => {
      delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForFunction(() => events.includes('left') && events.includes('right'), null, { timeout: 5000 });
    assert.deepEqual(await page.evaluate(() => [events, !!$('.nyp-layer-l2.is-active'), ctx.writes]),
      [['read', 'right', 'left'], false, []]);
    await page.evaluate(() => $('.nyp-char-row[data-char-name="灵汐"]').click());
    await page.waitForFunction(() => events.some(x => x.value === 'left'), null, { timeout: 4000 });
    assert.deepEqual(await page.evaluate(() => [events.filter(x => x.value), ctx.writes]),
      [[{ namespace: 'daoyuan-mystic-eye', key: 'hud-side-v1', value: 'left' }], []]);
    assert.deepEqual(unexpected, []);
    assert.deepEqual(errors, []);
    console.log('PASS mobile native preference, right-first idle hydration, no auto-opening or widget writes');
  } finally {
    await browser.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
