// Optional integration checks. With Playwright and Chromium installed:
// node tests/browser/hudLayout.cjs
// Set EVIDENCE_DIR to retain measurements and select local screenshots.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { launch, render } = require('./hudFixture.cjs');

const out = process.env.EVIDENCE_DIR;
if (out) fs.mkdirSync(out, { recursive: true });
const samples = [];
const active = '.nyp-char-detail-view.is-active ';
const left = active + '.nyp-vision-tabs-shell';
const right = '.nyp-user-tabs-shell';
const score = active + '[data-l2-widget-id="daoqu-yudie"]';
const checks = [];

async function scenario(browser, name, width, options, run) {
  const h = await render(browser, width, options.height || (width <= 500 ? 844 : 960), options);
  const { page } = h;
  const mark = () => page.evaluate(() => ctx.read());
  const before = await mark();
  const capture = async (id) => {
    if (out) await h.shot(path.join(out, id));
  };
  try {
    await run({ ...h, capture, mark });
    if (!options.changeFixture)
      assert.ok((await mark()) === before, 'game data, metadata, pending actions or writes changed');
    assert.deepEqual(h.unexpected, [], 'unexpected request');
    assert.deepEqual(h.errors, []);
    checks.push(name);
    console.log('PASS', name);
  } catch (err) {
    console.error('FAIL', name, h.errors, h.unexpected);
    await capture('failure-' + width);
    throw err;
  } finally {
    await page.close();
  }
}

// Horizontal tab strips and explicit ellipsis on compact labels are intentional.
// Measure every other visible box, including the parent of each clipped label.
async function measure(page, root, name) {
  const sample = await page.evaluate((sel) => {
    const box = $(sel);
    const nav = '.nyp-user-l2-tabs, .nyp-vision-tabs, .nyp-qy-filter-bar, .nyp-l1-filter-bar';
    const visible = (e) => e.clientWidth && e.clientHeight && e.checkVisibility();
    const all = [box, ...box.querySelectorAll('*')].filter(visible);
    const wider = all.filter((e) => !e.matches(nav) && e.scrollWidth > e.clientWidth + 1);
    const describe = (el) => [el.classList[0] || el.tagName, el.clientWidth, el.scrollWidth];
    const isLabel = (el) =>
      getComputedStyle(el).textOverflow === 'ellipsis' &&
      el.matches(
        '.nyp-char-row-name, .nyp-user-sum-title, .nyp-user-sum-sub, .nyp-rail-name, .nyp-char-foot-meta, .nyp-sub-meta, .nyp-meta-loc, .nyp-meta-time',
      );
    const rect = box.getBoundingClientRect();
    const outside = all.filter((e) => {
      if (
        !e.matches('button,summary,.nyp-orbit-tier,.nyp-dc-chunk,.nyp-astro-track-num,.nyp-astro-plaque') ||
        e.closest(nav)
      )
        return false;
      const r = e.getBoundingClientRect();
      return r.left < rect.left - 1 || r.right > rect.right + 1;
    });
    return {
      width: box.clientWidth,
      scroll: box.scrollWidth,
      count: all.length,
      overflow: wider.filter((e) => !isLabel(e)).map(describe),
      labels: wider.filter(isLabel).map(describe),
      outside: outside.map(describe),
    };
  }, root);
  samples.push({ name, ...sample });
  assert.ok(sample.width > 0, name);
  assert.deepEqual(sample.overflow, [], name + ' overflow');
  assert.deepEqual(sample.outside, [], name + ' outside');
  return sample;
}

async function matrix(browser) {
  for (const width of [320, 375, 390, 430, 1024, 1280, 1536]) {
    await scenario(
      browser,
      'themes ' + width,
      width,
      { condensed: true, changeFixture: true },
      async ({ page, show, update, mark, settle, click }) => {
        const themes = await page.evaluate(() => ctx.themes);
        assert.equal(themes.length, 4);
        for (const [i, theme] of themes.entries()) {
          const gender = i % 2 ? '女' : '男';
          const key = theme + ' ' + width;
          if (i) {
            await page.mouse.move(0, 0);
            await page.evaluate(() => {
              const wrap = $('.nyp-wrap');
              wrap.__nypCloseLeftChar({ immediate: true });
              wrap.__nypCloseRightUser({ immediate: true });
            });
            await update({
              theme,
              gender,
              chaos: i === 1,
              long: i === 2,
              noArt: i === 3,
              body: i === 3 ? 1 : 3,
              suppressed: i === 3,
              equip: i === 2 ? 4 : 0,
              loc: i === 2 ? '玄天界·南域·万古无量山·秘藏万法太虚楼' : '玄天界·南域·春夜微凉宫·临水阁',
              crisis: i === 2 ? '云海翻涌，仙钟长鸣，天地间雷声交织。'.repeat(4) : '无',
              time: i === 2 ? '未知' : '3726年4月10日 21:10',
            });
          }
          const before = await mark();
          await measure(page, '.nyp-hud-shell', key + ' L1');
          const l1 = await page.evaluate(() => {
            const row = $('.nyp-char-row');
            const head = row.querySelector('.nyp-char-row-top');
            return {
              names: $$('.nyp-char-row-name').map((e) => e.scrollWidth - e.clientWidth),
              filters: $$('.nyp-l1-filter-btn').map((e) => e.dataset.l1Presence),
              ratio: head.clientWidth / row.clientWidth,
              dc: $$('.nyp-dc-chunk').filter((e) => e.clientWidth > 0).length,
              floor: $('.nyp-hud-floor-tag').textContent,
              hasTime: !!$('.nyp-meta-time'),
              title: $('.nyp-hud-meta,.nyp-hud-row2').title,
            };
          });
          assert.deepEqual(l1.filters, ['all', 'present', 'away', 'lingxi']);
          assert.ok(l1.ratio <= 0.62, JSON.stringify(l1));
          if (i !== 2)
            assert.ok(
              l1.names.every((x) => x <= 1),
              JSON.stringify(l1),
            );
          assert.equal(l1.hasTime, i !== 2);
          assert.ok(l1.title.includes('#25 · 最新楼层'));
          assert.equal(l1.dc, width >= 1024 ? 3 : 2);
          if (i === 2) {
            assert.equal(l1.floor, '#25');
            await click('.nyp-hud-meta, .nyp-hud-row2');
            assert.equal(await page.locator('.nyp-hud-hint').textContent(), l1.title);
            await page.keyboard.press('Escape');
            assert.ok(await page.locator('.nyp-hud-hint').isHidden());
          }
          await show('l');
          await measure(page, '.is-left-l2', key + ' char');
          const detail = await page.evaluate((sel) => {
            const view = $(sel);
            const box = view.querySelector('.nyp-star-orbit');
            const art = box.querySelector('.nyp-orbit-art-bleed');
            const head = box.querySelector('.nyp-orbit-headline');
            const main = box.querySelector('.nyp-orbit-main-row');
            const width = box.clientWidth - 2 * parseFloat(getComputedStyle(box).paddingLeft);
            return {
              headline: head.textContent,
              tiers: [...view.querySelectorAll('.nyp-orbit-tier')].filter((t) => t.offsetWidth).length,
              hasArt: !!art,
              width,
              textRatio: main.clientWidth / width,
              stacked: !!art && art.getBoundingClientRect().bottom <= head.getBoundingClientRect().top + 7,
            };
          }, active.trim());
          assert.match(detail.headline, /999/);
          assert.equal(detail.tiers, 5);
          assert.equal(detail.hasArt, i !== 3);
          if (detail.hasArt) {
            if (detail.width <= 391) assert.ok(detail.stacked, JSON.stringify(detail));
            else assert.ok(Math.abs(detail.textRatio - 0.7) < 0.02, JSON.stringify(detail));
          }
          if (i === 2) {
            const quote = page.locator(active + '.nyp-orbit-quote');
            await quote.focus();
            await page.keyboard.press('Enter');
            await settle();
            assert.equal(await quote.getAttribute('aria-expanded'), 'true');
            assert.ok(
              await quote.evaluate(
                (e) =>
                  e.scrollHeight <= e.clientHeight + 1 &&
                  getComputedStyle(e).backgroundColor !== 'rgba(0, 0, 0, 0)',
              ),
            );
            await measure(page, '.is-left-l2', key + ' full quote');
            await page.keyboard.press('Space');
            assert.equal(await quote.getAttribute('aria-expanded'), 'false');
          }
          await show('r');
          const dc = await page.locator('.nyp-astro-track-num').allTextContents();
          assert.deepEqual(
            dc.map(Number),
            [
              [185, 200, 203],
              [186, 201, 203],
              [188, 203, 203],
              [185, 200, 203],
            ][i],
          );
          const cabin = '.nyp-daobody-fate-grid';
          const name = gender === '男' ? '乾元道体' : '坤泽道体';
          const summary = await page.locator(cabin + ' summary').innerText();
          assert.ok(
            summary.includes(name) && summary.includes(i === 3 ? '活跃 0 / 共 1 项' : '活跃 3 / 共 3 项'),
            summary,
          );
          assert.ok(
            await page
              .locator(cabin)
              .evaluate((e) => Math.abs(e.clientWidth - e.firstElementChild.offsetWidth) < 2),
          );
          await measure(page, '.is-right-l2', key + ' hero');
          await click('.nyp-dc-rules summary');
          await click(cabin + ' summary');
          assert.ok(await page.locator('.nyp-dc-rules').evaluate((e) => e.open));
          await measure(page, '.is-right-l2', key + ' rules');
          assert.ok((await mark()) === before, key + ' modified gameplay');
        }
      },
    );
  }
}

async function openMenu(h, selector) {
  const { page, click } = h;
  const names = await page
    .locator(selector + ' [role="tab"]')
    .evaluateAll((tabs) =>
      tabs
        .filter((t) => t.checkVisibility() && !t.disabled && t.getAttribute('aria-hidden') !== 'true')
        .map((t) =>
          [...t.children].find((e) => e.tagName === 'SPAN' && !e.classList.length).textContent.trim(),
        ),
    );
  await click(selector + ' .nyp-tabs-all');
  const menu = page.locator('dialog.nyp-tab-picker[open]');
  assert.ok(await menu.isVisible());
  assert.deepEqual(
    await menu.locator('.nyp-picker-item').evaluateAll((items) => items.map((e) => e.firstChild.textContent)),
    names,
  );
  assert.equal(await menu.locator('[aria-current=true]').count(), 1);
  return names;
}
async function picker(browser) {
  await scenario(
    browser,
    'touch menu and keyboard',
    375,
    { gender: '女', mixed: true, condensed: true },
    async (h) => {
      const { page, show, click, settle, capture } = h;
      const press = async (key) => {
        await page.keyboard.press(key);
        await settle();
      };
      const focused = (sel) => page.evaluate((sel) => s.activeElement === $(sel), sel);
      const hint = () => page.locator('.nyp-hud-hint').textContent();
      await page.evaluate(() => {
        window.swipeKeys = [];
        document.addEventListener('keydown', (event) => {
          if (/^Arrow(Left|Right)$/.test(event.key)) window.swipeKeys.push(event.key);
        });
      });
      const first = active + '.nyp-vision-tab';
      const leftAll = left + ' .nyp-tabs-all';
      const rightAll = right + ' .nyp-tabs-all';
      await page.locator('.nyp-hud-row2').tap();
      assert.match(await hint(), /玄天界.*临水阁/);
      await press('Escape');
      await show('l');
      await openMenu(h, left);
      assert.match(await page.locator('dialog').innerText(), /云舒.*全部页签[\s\S]*敏感评分 88/);
      await capture('character-menu');
      await press('ArrowLeft');
      await press('Escape');
      assert.ok(await focused(leftAll));
      assert.equal(await page.locator('dialog').count(), 0);
      await page.locator(first).first().focus();
      await press('End');
      assert.ok(await focused(first + ':last-child'));
      if (!(await focused(score))) await press('ArrowLeft');
      assert.ok(await focused(score));
      assert.equal(await hint(), '敏感评分 88');
      assert.deepEqual(await page.evaluate(() => window.swipeKeys), []);
      await press('Escape');
      assert.equal(await hint(), '');
      await page.locator(score + ' .nyp-l2-badge-count').tap();
      await settle();
      assert.equal(await hint(), '敏感评分 88');
      await capture('score');
      await click('.nyp-rail-item:nth-child(2)');
      await openMenu(h, left);
      assert.match(await page.locator('dialog').innerText(), /苏清雪/);
      assert.doesNotMatch(await page.locator('dialog').innerText(), /云舒|评分|道躯玉牒/);
      await click('.nyp-picker-item:last-child');
      assert.ok(await focused(first + ':last-child'));
      assert.ok(
        await page.locator(first + ':last-child').evaluate((e) => {
          const b = e.parentElement.getBoundingClientRect(),
            r = e.getBoundingClientRect();
          return e.getAttribute('aria-selected') === 'true' && r.right <= b.right + 1;
        }),
      );
      await press('Home');
      assert.ok(await focused(first));
      await click('.nyp-char-l2-head.is-active [data-nyp-left-back]');
      await show('r');
      const items = await openMenu(h, right);
      assert.equal(items[0], '气运录');
      assert.equal(items.at(-1), '灵汐·天命造化台');
      assert.doesNotMatch(await page.locator('dialog').innerText(), /88/);
      assert.match(await page.locator('dialog').innerText(), /敏感评分 56/);
      await capture('hero-menu');
      await click('.nyp-picker-close');
      assert.ok(await focused(rightAll));
      await page.locator(rightAll).tap();
      await click('.nyp-picker-item:last-child');
      assert.ok(await focused('.nyp-user-l2-tab:last-child'));
      assert.equal(
        await page.locator('.nyp-user-l2-tab.is-active').getAttribute('data-user-l2-tab'),
        'tianming-zaohua-tai',
      );
      await openMenu(h, right);
      await click('.nyp-picker-item:first-child');
      assert.equal(
        await page.locator('.nyp-user-l2-tab.is-active').getAttribute('data-user-l2-tab'),
        'qiyun',
      );
      await page.locator('.nyp-dc-rules summary').focus();
      await press('Enter');
      assert.ok(await page.locator('.nyp-dc-rules').evaluate((e) => e.open));
      await click('[data-nyp-right-back]');
    },
  );
}

async function sizing(browser) {
  await scenario(
    browser,
    'resizing, independent sides and full text',
    1280,
    { mixed: true, gender: '女', condensed: true, noLines: true },
    async (h) => {
      const { page, show, settle, click, capture } = h;
      await show('lr');
      const visible = (sel) => page.locator(sel).isVisible();
      const countCols = () =>
        page
          .locator('.nyp-daobody-fate-grid')
          .evaluate((e) => getComputedStyle(e).gridTemplateColumns.split(' ').length);
      const setWidth = async (sel, w) => {
        await page.locator(sel).evaluate((el, w) => {
          el.style.width = w ? w + 'px' : '';
        }, w);
        await settle();
      };
      assert.ok(await visible(left + ' .nyp-tabs-all'));
      assert.ok(!(await visible(right + ' .nyp-tabs-all')));
      await click(left + ' [data-vtab-step="1"]');
      await page.waitForFunction(() => $('.nyp-char-detail-view.is-active .nyp-vision-tabs').scrollLeft > 0);
      await click('.nyp-rail-item:nth-child(2)');
      assert.ok(!(await visible(left + ' .nyp-tabs-all')));
      await click('.nyp-rail-item:first-child');
      assert.ok(await visible(left + ' .nyp-tabs-all'));
      await click('.nyp-char-l2-head.is-active [data-nyp-left-back]');
      assert.ok(await visible('.nyp-dc-rules'));
      await show('l');
      await click('[data-nyp-right-back]');
      assert.ok(await visible(left));
      await show('r');
      const qiyun = '.nyp-user-l2-qiyun-wrap';
      const char = active + '.nyp-char-l2-body';
      for (const w of [239, 255, 293]) {
        for (const sel of [qiyun, char, right]) await setWidth(sel, w);
        await measure(page, qiyun, 'content hero ' + w);
        await measure(page, char, 'content char ' + w);
        assert.equal(await page.locator(qiyun).evaluate((e) => e.clientWidth), w);
        assert.equal(await page.locator(char).evaluate((e) => e.clientWidth), w);
        assert.equal(await countCols(), 1);
        await capture('inside-' + w);
      }
      for (const sel of [qiyun, char, right]) await setWidth(sel, 0);
      // The two-column style is reserved for a real, closed companion. Exercise
      // the future sibling in the fixture only, without mounting a game action.
      const cabin = '.nyp-daobody-fate-grid';
      assert.equal(await countCols(), 1);
      await page.locator(cabin).evaluate((e) => {
        const peer = document.createElement('div');
        peer.className = 'nyp-fate-strip';
        e.append(peer);
      });
      await settle();
      assert.equal(await countCols(), 2);
      await click(cabin + ' summary');
      assert.equal(await countCols(), 1);
      await click(cabin + ' summary');
      assert.equal(await countCols(), 2);
      await page.locator(cabin).evaluate((e) => e.classList.add('has-pending-seal'));
      assert.equal(await countCols(), 1);
      await page.locator(cabin).evaluate((e) => e.classList.remove('has-pending-seal'));
      await setWidth(qiyun, 510);
      assert.equal(await countCols(), 1);
      await setWidth(qiyun, 0);
      await page.locator(cabin + ' .nyp-fate-strip').evaluate((e) => e.remove());

      // Re-establish the natural width independently of any installed trigger.
      // At +1px the strip still fits. The next pixel must change that outcome.
      for (const sel of [right, left]) {
        const natural = await page.locator(sel).evaluate((el) => {
          const copy = el.cloneNode(true);
          copy.querySelectorAll('.nyp-vtab-step,.nyp-tabs-all').forEach((e) => e.remove());
          copy.style.cssText = 'width:120px;position:absolute;visibility:hidden';
          el.after(copy);
          const bar = copy.querySelector('[role=tablist]');
          const required = bar.scrollWidth + copy.offsetWidth - bar.clientWidth;
          copy.remove();
          return required;
        });
        await page.locator(sel).evaluate((e) => (e.style.maxWidth = 'none'));
        for (const delta of [0, -1, -2, -1, -20, 10, -2, 1]) {
          await setWidth(sel, natural + delta);
          assert.equal(
            await visible(sel + ' .nyp-tabs-all'),
            delta < -1,
            sel + ' delta ' + delta + ' natural ' + natural,
          );
        }
        await setWidth(sel, 239);
        await openMenu(h, sel);
        await setWidth(sel, natural + 1);
        assert.equal(await page.locator('dialog').count(), 0);
        await setWidth(sel, 0);
      }
      const jade = '[data-subfold="jade-spirit"]';
      await click(jade + ' summary');
      assert.match(await page.locator(jade).innerText(), /檐外春深/);
      await page.locator('.nyp-user-l2-scroll').evaluate((e) => (e.scrollTop = e.scrollHeight));
      assert.ok(
        await page
          .locator('.nyp-user-l2-scroll')
          .evaluate(
            (e) =>
              Math.abs(e.scrollWidth - e.clientWidth) <= 1 &&
              e.scrollHeight - e.scrollTop - e.clientHeight <= 1,
          ),
      );
    },
  );
}

async function cleanup(browser) {
  await scenario(
    browser,
    '20 mounts with an open dialog',
    1024,
    { n: 2, lifecycle: true },
    async ({ page }) => {
      const rounds = await page.evaluate(async () => {
        const counts = [];
        for (let round = 0; round < 20; round++) {
          if (round) await ctx.start();
          const wrap = $('.nyp-wrap');
          wrap.__nypOpenLeftChar($('.nyp-char-row').dataset.charKey, null, { immediate: true });
          wrap.__nypOpenRightUser({ immediate: true });
          const trigger = $('.nyp-char-detail-view.is-active .nyp-tabs-all');
          trigger.click();
          const mounted = liveResources();
          if ($$('dialog[open]').length !== 1) throw Error('expected exactly one open menu');
          hud.destroy();
          trigger.click();
          if (document.querySelector('#nyp-mvu-floating-drawer') || s.querySelector('dialog'))
            throw Error('stale HUD or menu');
          counts.push([mounted, liveResources()]);
        }
        return counts;
      });
      assert.ok(rounds[0][0][0] > 0);
      assert.equal(rounds.length, 20);
      assert.deepEqual(rounds[0][1], [0, 0, 0]);
      for (const pair of rounds) assert.deepEqual(pair, rounds[0]);
      samples.push({
        name: 'observers, intervals, global listeners',
        rounds: rounds.length,
        mounted: rounds[0][0],
        unmounted: rounds.at(-1)[1],
      });
    },
  );
}

async function flows(browser) {
  for (const width of [1280, 375, 320])
    await scenario(
      browser,
      'filters, full list and return ' + width,
      width,
      { condensed: true },
      async (h) => {
        const { page, click, settle, capture } = h;
        for (const [filter, n] of [
          ['present', 3],
          ['away', 2],
          ['lingxi', 1],
          ['all', 5],
        ]) {
          await click('[data-l1-presence="' + filter + '"]');
          assert.equal(await page.locator('.nyp-char-row:visible').count(), n);
          await measure(page, '.nyp-hud-shell', width + ' ' + filter);
          if (filter === 'lingxi')
            assert.equal(await page.locator('.nyp-char-row:visible').getAttribute('data-char-name'), '灵汐');
        }
        await click('.nyp-char-row');
        assert.ok(await page.locator(left).isVisible());
        const quote = active + '.nyp-orbit-quote';
        await click(quote);
        await capture(width + '-expanded');
        await click('.nyp-char-l2-head.is-active [data-nyp-left-back]');
        await click('.nyp-user-l1');
        const toggle = '[data-qy-act=collapse-all]';
        await click(toggle);
        const list = '.nyp-qy-acc:not(.is-filtered-out)';
        assert.ok(
          await page.locator(list).evaluateAll((rows) => rows.length > 0 && rows.every((r) => r.open)),
        );
        await measure(page, '.is-right-l2', width + ' all open');
        await page.locator('.nyp-daobody-fate-grid').scrollIntoViewIfNeeded();
        await capture(width + '-body');
        const item = page.locator(list).last();
        await item.scrollIntoViewIfNeeded();
        await settle();
        assert.ok(
          await item.evaluate(
            (e) =>
              e.getBoundingClientRect().bottom <=
              e.closest('.nyp-user-l2-scroll').getBoundingClientRect().bottom + 1,
          ),
        );
        await click(toggle);
        assert.equal(await page.locator(list + '[open]').count(), 0);
        await click('[data-subfold=jade-spirit] summary');
        assert.match(await page.locator('[data-subfold=jade-spirit]').innerText(), /最后|第一阵钟声/);
        await click('[data-nyp-right-back]');
        assert.ok(await page.locator('.nyp-user-l1').isVisible());
      },
    );
  await scenario(
    browser,
    'empty status and no dormant entries',
    390,
    { empty: true, body: 0, n: 0, simple: true, noLines: true },
    async ({ page, show }) => {
      assert.equal(await page.locator('.nyp-char-row').count(), 0);
      assert.equal(await page.locator('.nyp-l1-filter-bar').count(), 0);
      await show('r');
      assert.equal(await page.locator('.nyp-daobody-fate-grid > details').count(), 0);
      assert.equal(await page.locator('[data-user-l2-tab=daoqu-yudie]').count(), 0);
      assert.equal(await page.locator('.nyp-tabs-all:visible').count(), 0);
      assert.equal(await page.locator('[data-subfold=jade-spirit]').count(), 0);
    },
  );
}

async function updates(browser) {
  await scenario(browser, 'live badge changes and IME', 390, { gender: '女', condensed: true }, async (h) => {
    const { page, show, settle, click } = h;
    // Mimic a fractional host-font overflow that would still fit under
    // the tab strip's one-pixel tolerance.
    await page.evaluate(() => {
      const loc = $('.nyp-meta-loc');
      const range = document.createRange();
      range.selectNodeContents(loc);
      loc.style.maxWidth = range.getBoundingClientRect().width - 0.4 + 'px';
      document.fonts.dispatchEvent(new Event('loadingdone'));
    });
    assert.equal(await page.locator('.nyp-meta-loc').textContent(), '临水阁');
    await show('l');
    await openMenu(h, left);
    const badge = page.locator(score + ' .nyp-l2-badge-count');
    await badge.evaluate((el) => el.replaceWith(el.cloneNode(true)));
    await settle();
    assert.equal(await page.locator('dialog[open]').count(), 1);
    await badge.evaluate((el) => (el.textContent = '0'));
    await settle();
    assert.equal(await page.locator('dialog').count(), 0);
    await page.locator(score).focus();
    await settle();
    assert.equal(await page.locator('.nyp-hud-hint').textContent(), '敏感评分 0');
    await badge.evaluate((el) => el.remove());
    await settle();
    assert.equal(await page.locator('.nyp-hud-hint').textContent(), '');
    assert.equal(await page.locator(score).getAttribute('aria-description'), null);
    const ignored = await page
      .locator(score)
      .evaluate((el) =>
        ['ArrowRight', 'Escape'].every((key) =>
          el.dispatchEvent(
            new KeyboardEvent('keydown', { isComposing: true, key, bubbles: true, cancelable: true }),
          ),
        ),
      );
    assert.ok(ignored);
    await openMenu(h, left);
    await page.locator(score).evaluate((el) => el.setAttribute('aria-hidden', 'true'));
    await settle();
    assert.equal(await page.locator('dialog').count(), 0);
    await openMenu(h, left);
    assert.doesNotMatch(await page.locator('dialog').innerText(), /道躯玉牒|敏感评分/);
    await click('.nyp-picker-close');
    await page.setViewportSize({ width: 390, height: 490 });
    await page.waitForFunction(
      () =>
        document
          .getElementById('nyp-mvu-floating-drawer')
          ?.shadowRoot.querySelector('.nyp-hud-shell')
          ?.getBoundingClientRect()?.height < 500,
    );
    await settle();
    await show('r');
    await openMenu(h, right);
    await page.keyboard.press('Tab');
    assert.ok(await page.evaluate(() => !!s.activeElement?.closest('dialog[open]')));
    await page.keyboard.press('Escape');
    await click('[data-nyp-right-back]');
  });
  await scenario(
    browser,
    'motion and held pointer',
    375,
    { motion: true },
    async ({ page, click, settle }) => {
      const row = page.locator('.nyp-char-row').first();
      await row.dispatchEvent('pointerdown', { pointerType: 'touch', clientX: 60, clientY: 265 });
      await page.waitForFunction(() => $('.nyp-char-row').classList.contains('is-pressing'));
      await row.dispatchEvent('pointercancel', { pointerType: 'touch' });
      assert.ok(!(await row.evaluate((e) => e.classList.contains('is-pressing'))));
      await row.tap();
      await page.locator('.is-left-l2.is-active:not(.is-animating)').waitFor();
      await click('.nyp-char-l2-head.is-active [data-nyp-left-back]');
      await page.locator('.is-left-l2.is-animating').waitFor({ state: 'detached' });
      await page.locator('.nyp-user-l1').tap();
      await page.locator('.is-right-l2.is-active:not(.is-animating)').waitFor();
      await click('[data-nyp-right-back]');
      await page.locator('.is-right-l2.is-animating').waitFor({ state: 'detached' });
      await settle();
      assert.ok(await page.locator('.nyp-stage').evaluate((e) => e.scrollWidth <= e.clientWidth + 1));
    },
  );
}

async function main() {
  const browser = await launch();
  try {
    await matrix(browser);
    await flows(browser);
    await picker(browser);
    await sizing(browser);
    await updates(browser);
    await cleanup(browser);
    console.log(checks.length, 'scenarios,', samples.filter((s) => s.width).length, 'layout measurements');
  } finally {
    if (out)
      fs.writeFileSync(
        path.join(out, 'results.json'),
        JSON.stringify({ chromium: browser.version(), checks, samples }, null, 2) + '\n',
      );
    await browser.close();
  }
}

module.exports = { measure };
if (require.main === module) main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
