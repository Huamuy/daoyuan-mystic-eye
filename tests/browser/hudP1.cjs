const assert = require('node:assert/strict');
const { launch, render } = require('./hudFixture.cjs');

async function run() {
  const browser = await launch();
  try {
    const { page, errors, unexpected } = await render(browser, 390, 844,
      { n: 5, motion: true, empty: true });
    await page.evaluate(() => {
      window.decodeRequests = 0;
      const decode = HTMLImageElement.prototype.decode;
      HTMLImageElement.prototype.decode = function () {
        decodeRequests++;
        return decode.call(this);
      };
      window.orbit = root => root.querySelector('.nyp-char-detail-view[data-char-name="灵汐"] .nyp-orbit-art-bleed img');
      const pm = ctx.adapter.getPortraitManager();
      const resolve = pm.resolvePortraitForTarget;
      window.newUrl = '/image4';
      pm.resolvePortraitForTarget = who => who.name === '灵汐' ? { ...resolve(who), url: newUrl } : resolve(who);
      hud.handlePortraitUpdate();
      $('.nyp-char-row[data-char-name="灵汐"]').click();
    });
    // The shared settle() explicitly calls decode() on all images.
    // Wait for the visible image only, so we count the HUD's own requests.
    await page.waitForFunction(() => orbit(s)?.naturalWidth > 0);
    assert.deepEqual(await page.evaluate(() => [
      orbit(s).getAttribute('src'), $('.nyp-char-l2-head.is-active .nyp-circle-avatar-img').getAttribute('src'),
      orbit(s).dataset.lingxiForm, decodeRequests,
    ]), ['/image4', '/image4', 'qingling', 0]);
    await page.evaluate(() => { orbit(s).src = 'data:image/png;base64,AA=='; });
    await page.waitForFunction(() => orbit(s).getAttribute('src') === '/image4' && orbit(s).naturalWidth > 0);
    // Even if the shared source fails, no broken icon or empty portrait slot.
    await page.evaluate(() => {
      const img = orbit(s);
      const head = $('.nyp-char-l2-head.is-active .nyp-head-art-img');
      head.style.display = 'none';
      img.src = 'data:image/png;base64,AA==';
    });
    await page.waitForFunction(() => orbit(s).parentElement.hidden);
    assert.equal(await page.evaluate(() => orbit(s).closest('.nyp-star-orbit').classList.contains('has-art-bleed')), false);
    await page.evaluate(() => { window.newUrl = '/image1'; hud.handlePortraitUpdate(); });
    await page.waitForFunction(() => orbit(s).getAttribute('src') === '/image1' &&
      orbit(s).naturalWidth > 0 && !orbit(s).parentElement.hidden);

    await page.evaluate(async () => {
      $('.nyp-wrap').__nypCloseLeftChar({ immediate: true });
      hud.closeDrawer();
      await ctx.update({ chatId: 'B' });
      window.wrapB = $('.nyp-wrap');
    });
    await page.waitForTimeout(950);
    assert.equal(await page.evaluate(() => wrapB.querySelectorAll('template.nyp-l2-tpl').length), 2);
    await page.evaluate(() => hud.openDrawer());
    await page.waitForFunction(() => !wrapB.querySelector('template.nyp-l2-tpl'));
    assert.deepEqual(await page.evaluate(() => [
      wrapB.isConnected, !!wrapB.querySelector('.nyp-layer-l2.is-active'), ctx.writes, decodeRequests,
    ]), [true, false, [], 0]);

    const result = await page.evaluate(async () => {
      const { warmSidecars } = await import('./core/sidecarWarmup.js');
      const { hasWindow } = await import('./core/sidecarReadCache.js');
      const { collectRecentCharacterSidecars: collect } = await import('./core/s012Protocol.js');
      const { registerL2Widget } = await import('./modules/l2WidgetRegistry.js');
      registerL2Widget({ id: 'sample-reader', title: '测算', side: 'user', mount() {} });
      const chat = Array.from({ length: 40 }, (_, i) => ({
        mes: '正文'.repeat(3500) + (i % 2 ? '{"sample-reader":{"count":1}}' :
          '<MysticEyeData>{"在场":{"灵汐":{"状态":"在场"}},"测算":{"count":2}}</MysticEyeData>'),
      }));
      const copy = structuredClone(chat);
      const ctx = { chatId: 'worker', name2: '道渊', chat };
      const cancel = warmSidecars(() => ctx);
      if (!cancel) return 'worker skipped';
      const stop = performance.now() + 4500;
      while (!hasWindow(chat) && performance.now() < stop) await new Promise(resolve => setTimeout(resolve, 20));
      cancel();
      if (!hasWindow(chat)) return 'worker timeout';
      if (chat.some(row => row.extra)) return 'worker changed chat';
      const warm = collect(chat, 39);
      const cold = collect(copy, 39);
      return JSON.stringify(warm) === JSON.stringify(cold) &&
        JSON.stringify(chat) === JSON.stringify(copy) && warm.latestFloorL2Widgets['sample-reader']?.count === 1;
    });
    assert.equal(result, true);
    assert.deepEqual(unexpected, []);
    assert.deepEqual(errors, []);
    console.log('PASS portrait recovery, mobile warmup, real worker and synchronous parser parity');
  } finally {
    await browser.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
