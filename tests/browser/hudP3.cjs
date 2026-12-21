const assert = require('node:assert/strict');
const { launch, render } = require('./hudFixture.cjs');

async function run() {
  const browser = await launch();
  try {
    const { page, settle, errors, unexpected } = await render(browser, 1536, 864, { n: 5, motion: true });
    const sheet = await page.evaluate(async () => {
      const { buildNypShadowCss } = await import('./modules/nypStyles.js');
      const original = s.adoptedStyleSheets[0];
      const floor = () => getComputedStyle($('.nyp-hud-floor-tag')).color;
      const color = floor();
      const foreign = new CSSStyleSheet();
      s.adoptedStyleSheets = [foreign, original];
      const replace = original.replaceSync.bind(original);
      let rebuilds = 0;
      original.replaceSync = text => { rebuilds++; return replace(text); };
      const old = $('.nyp-wrap');
      await hud.refresh(true);
      const same = rebuilds === 0 && s.adoptedStyleSheets[1] === original && !old.isConnected;
      const theme = getComputedStyle(s.host).getPropertyValue('--nyp-bg1');
      await ctx.update({ theme: 'crimson-lotus' });
      const changed = theme !== getComputedStyle(s.host).getPropertyValue('--nyp-bg1') && rebuilds === 1;
      const snap = ctx.adapter.getSnapshot();
      snap.isLatestFloor = false;
      await hud.refresh(true);
      const history = floor() !== color && rebuilds === 2;
      const fallback = buildNypShadowCss('pine-gold', { shadowRoot: {} }).includes('.nyp-wrap');
      // Embedded previews stay visible on ordinary cards. Exercise the
      // live-host teardown explicitly, including the unrelated sheet.
      const { clearInactiveHud } = await import('./modules/hudLayout.js');
      clearInactiveHud(s, () => hud.closeDrawer(), () => {});
      const cleared = !$('.nyp-wrap') && s.adoptedStyleSheets.length === 1 && s.adoptedStyleSheets[0] === foreign;
      await ctx.update({ active: true });
      return { same, changed, history, fallback, cleared };
    });
    assert.deepEqual(sheet, { same: true, changed: true, history: true, fallback: true, cleared: true });
    // Control only the idle deadlines. Use the production renderer and timers.
    await page.evaluate(async () => {
      window.tasks = new Map();
      let seq = 0;
      window.requestIdleCallback = fn => { tasks.set(++seq, fn); return seq; };
      window.cancelIdleCallback = id => tasks.delete(id);
      window.runIdle = budget => {
        const [id, fn] = tasks.entries().next().value;
        tasks.delete(id);
        fn({ timeRemaining: () => budget });
      };
      window.countTemplates = () => $$('template.nyp-l2-tpl').length;
      hud.closeDrawer();
      await hud.refresh(true);
      hud.openDrawer();
    });
    const idle = () => page.waitForFunction(() => tasks.size > 0);
    await idle();
    await page.evaluate(() => runIdle(1));
    assert.equal(await page.evaluate(() => countTemplates()), 2);
    await idle();
    await page.evaluate(() => {
      window.stale = [...tasks.values()][0];
      hud.closeDrawer();
    });
    assert.deepEqual(await page.evaluate(() => {
      stale({ timeRemaining: () => 40 });
      return [tasks.size, countTemplates()];
    }), [0, 2]);
    await page.evaluate(() => hud.openDrawer());
    await idle();
    await page.evaluate(async () => {
      const staleTask = [...tasks.values()][0];
      const old = $('.nyp-wrap');
      await ctx.update({ chatId: 'desktop-B' });
      staleTask({ timeRemaining: () => 40 });
      if (old.isConnected || old.querySelectorAll('template.nyp-l2-tpl').length !== 2) throw Error('stale work');
      window.originals = $$('template.nyp-l2-tpl').map(t => t.content.firstElementChild);
    });
    for (const remaining of [1, 0]) {
      await idle();
      await page.evaluate(() => runIdle(25));
      await settle();
      assert.equal(await page.evaluate(() => countTemplates()), remaining);
    }
    assert.deepEqual(await page.evaluate(() => [
      originals.every(el => el.isConnected), !!$('.nyp-layer-l2.is-active'),
      !!$('[data-user-widget-slot] > *, [data-l2-widget-mount] > *'), ctx.writes,
    ]), [true, false, false, []]);
    await page.evaluate(() => {
      $('.nyp-char-row:not(.is-presence-hidden)').click();
      $('.nyp-user-l1').click();
    });
    await page.waitForFunction(() => $$('.nyp-layer-l2.is-active').length === 2);
    await settle();
    assert.equal(await page.evaluate(() => $$('.nyp-user-tabs-shell').length), 1);
    await page.evaluate(async () => {
      $('.nyp-wrap').__nypCloseLeftChar({ immediate: true });
      $('.nyp-wrap').__nypCloseRightUser({ immediate: true });
      await hud.refresh(true);
      $('.nyp-wrap').querySelector('template[data-nyp-tpl="right"]').content
        .querySelector('.nyp-user-l2-widget-slot').classList.add('is-active');
    });
    await idle();
    await page.evaluate(() => runIdle(25));
    await idle();
    await page.evaluate(() => runIdle(25));
    assert.deepEqual(await page.evaluate(() => [
      countTemplates(), !!$('template[data-nyp-tpl="right"]'), ctx.writes,
    ]), [1, true, []]);
    assert.deepEqual(errors, []);
    assert.deepEqual(unexpected, []);
    console.log('PASS sheet reuse, theme/floor change, fallback, desktop idle cancellation, template move and real clicks');
  } finally {
    await browser.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
