// Exercise the real HUD and W01 against synthetic chat metadata, without settling any action.
const assert = require('node:assert/strict');
const { launch, render } = require('./hudFixture.cjs');

(async () => {
  const browser = await launch();
  try {
    for (const [width, seals, draws, review, theme] of [
      [239, 4, 0, true, 'pine-gold'],
      [255, 0, 0, false, 'obsidian-gold'],
      [293, 0, 3, false, 'jade-celestial'],
      [320, 4, 0, false, 'crimson-lotus'],
      [540, 4, 2, true, 'pine-gold'],
    ]) {
      const { page, show, click, errors, unexpected } = await render(browser, width > 320 ? 1440 : 430, 900, { theme });
      page.setDefaultTimeout(4000);
      const before = await page.evaluate(({ seals, draws, review }) => {
        ctx.adapter.getFateState = () => ({
          availableBreakthroughDraws: draws,
          pendingSeals: Array.from({ length: seals }, (_, i) => ({ id: String(i), name: '道侣' + i })),
        });
        if (review) ctx.meta['tianming-zaohua-tai'] = {
          v2: { version: 2, lingxiIntent: { status: 'needs_review', beforeEssence: 0, afterEssence: 25 } },
        };
        return ctx.read();
      }, { seals, draws, review });
      await show('r');
      await click('[data-user-l2-tab="tianming-zaohua-tai"]');
      const panel = page.locator('[data-tmzh-side="user"]');
      const draw = panel.locator('[data-fate-open="draw"]');
      const heart = panel.locator('[data-fate-open="heart-seal"]');
      assert.equal(await draw.count(), 1, 'always show a dedicated workbench button');
      assert.match(await draw.innerText(), /天命造化台/);
      if (draws) assert.ok((await draw.innerText()).includes(String(draws)));
      assert.equal(await heart.count(), seals ? 1 : 0);
      if (seals) assert.match(await heart.innerText(), /红鸾心印.*4/);
      if (review) {
        assert.match(await page.locator('[role="status"]').filter({ hasText: '待核对' }).first().innerText(), /预计余 25/);
        for (const key of ['quick-equip', 'equip', 'enhance', 'go-echo']) {
          assert.ok(await panel.locator('[data-tmzh-' + key + ']').first().isDisabled(), key);
        }
      }
      const measured = await panel.evaluate((el, width) => {
        el.style.width = width + 'px';
        const row = el.querySelector('[data-fate-open]').parentElement;
        const fits = [row, ...row.querySelectorAll('*')].every(e => e.scrollWidth <= e.clientWidth + 1);
        const actual = el.clientWidth;
        el.style.removeProperty('width');
        return { actual, fits };
      }, width);
      assert.deepEqual(measured, { actual: width, fits: true });
      for (const [button, tab] of [[draw, 'draw'], ...(seals ? [[heart, 'heart-seal']] : [])]) {
        await button.click();
        await page.locator('[data-fate-tab="' + tab + '"].is-active').waitFor();
        await click('[data-submodal-close="1"]');
      }
      assert.equal(await page.evaluate(() => ctx.read()), before);
      assert.deepEqual(errors, []);
      assert.deepEqual(unexpected, []);
      console.log('PASS', { width, seals, draws, review, theme });
      await page.close();
    }
  } finally {
    await browser.close();
  }
})().catch(err => { console.error(err); process.exitCode = 1; });
