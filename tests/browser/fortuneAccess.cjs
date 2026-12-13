// Optional integration checks using Playwright and Chromium. Only synthetic
// data is supplied to the real HUD. No AI requests, ST account or saves needed.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { launch, render } = require('./hudFixture.cjs');

const out = process.env.EVIDENCE_DIR;
if (out) fs.mkdirSync(out, { recursive: true });
const checks = [];
const control = '.nyp-l2-access';
const toggle = control + ' > summary';
const select = control + ' input[name=target]';
const secret = /HIDDEN_EFFECT|dy555_heavy_female_738|STORY_ONLY|data-l2-widget-id="daoqu-yudie"|data-user-l2-tab="feiyin-lingqi"/;

async function exercise(browser, width, name, options, run) {
  const h = await render(browser, width, width <= 500 ? 844 : 930, {
    manualAccess: true, n: 2, ...options,
  });
  const { page, errors, unexpected } = h;
  h.capture = async label => {
    if (out) await h.shot(path.join(out, name + '-' + width + '-' + label));
  };
  h.raw = () => page.evaluate(() => ctx.read());
  try {
    await run(h);
    assert.deepEqual(unexpected, []);
    assert.deepEqual(errors, []);
    console.log('PASS', name, width);
    checks.push({ name, width, unexpected, errors });
  } catch (error) {
    await h.capture('failure');
    console.error(name, width, errors.slice(0, 2));
    throw error;
  } finally {
    await page.close();
  }
}

async function setAccess(h, grant) {
  const { click, page, show } = h;
  await show('r');
  if (!await page.locator(control).evaluate(el => el.open)) await click(toggle);
  if (grant) {
    const input = field => page.locator(control + ' input[name=' + field + ']');
    await input('heroAdult').check();
    await input('permission').check();
    assert.equal(await page.locator(select).count(), 2);
    await page.locator(select).first().check();
    await h.capture('scope');
    await click('.nyp-l2-access-actions button:first-child');
  } else {
    await click('.nyp-l2-access-actions button:last-child');
  }
  await show('r');
  assert.match(await page.locator(toggle).innerText(), grant ? /已自定/ : /仅普通/);
}

async function main() {
  const { FORTUNE_ROUTES: rows } = await import('../../modules/fortuneRoutes.js');
  const item = (i, text) => ({ id: rows[i].id, 效果: text || '以存档效果为准。' });
  const inventory = ids => Object.fromEntries(ids.map(i => [rows[i].name, item(i)]));
  const fortunes = inventory([3,58,122,262,264,274,325,332,353,381,647,314,352]);
  fortunes[rows[325].name].效果 = 'HIDDEN_EFFECT';
  fortunes[rows[352].name].效果 = 'STORY_ONLY';
  fortunes[rows[264].name].使用状态 = '借调';
  fortunes[rows[262].name].效果 = '每次生效受原卡限制。<b>存档末段</b>';
  const people = { 云舒: { 性别: '女', 年龄: 30 }, 苏清雪: { 性别: '女', 年龄: 25 },
    未核验: { 性别: '未知' }, 不合格: { 年龄: '17 岁', 性别: '女' } };
  const pets = { 灵鹿: { 性别: '女', 年龄: 110 } };
  const browser = await launch();
  try {
    for (const width of [1280, 375, 320]) {
      await exercise(browser, width, 'permission', { fortunes, people, pets }, async h => {
        const { page, show, click, update } = h;
        const html = () => page.evaluate(() => s.innerHTML);
        const before = await h.raw();
        await page.evaluate(async () => (await import('./modules/l2WidgetRegistry.js')).setL2WidgetDebugForceUnlock(true));
        await show('r');
        assert.doesNotMatch(await html(), secret);
        await setAccess(h, true);
        assert.match(await html(), /HIDDEN_EFFECT/);
        assert.doesNotMatch(await html(), /STORY_ONLY/);
        assert.equal(await page.locator('[data-user-l2-tab=daoqu-yudie]').count(), 0);
        assert.equal(await page.locator('.nyp-l2-debts').evaluate(el => el.open), false);
        assert.match(await page.locator('.nyp-l2-debts > summary').textContent(), /生效 2 · 受限 1/);
        await click('.nyp-l2-debts > summary');
        const debt = page.locator('[data-route-id="' + rows[262].id + '"]');
        await debt.locator('summary').click();
        assert.match(await debt.innerText(), /<b>存档末段<\/b>/);
        assert.equal(await debt.locator('b').count(), 0);
        await click('.nyp-l2-combat');
        const visible = '.nyp-qy-acc:not(.is-filtered-out)';
        assert.equal(await page.locator(visible).count(), 3);
        assert.equal(await page.locator(visible + ' .nyp-l2-duel').count(), 3);
        await click('[data-qy-filter=all]');
        assert.equal(await page.locator(visible).count(), 11);
        assert.equal(await page.locator('.nyp-l2-debts .nyp-qy-card-off').count(), 1);
        assert.match(await page.locator('[data-route-id="' + rows[122].id + '"]').textContent(), /需主气运/);
        const overflow = await page.evaluate(() =>
          $$('.nyp-l2-access,.nyp-l2-debts,.nyp-qy-filter-group,.nyp-qy-sum,.nyp-qy-drawer')
            .filter(el => el.clientWidth && el.scrollWidth > el.clientWidth + 1)
            .map(el => [el.className, el.scrollWidth, el.clientWidth]));
        assert.deepEqual(overflow, []);
        await show('l');
        const tab = '.nyp-vision-tab[data-l2-widget-id=daoqu-yudie]';
        assert.equal(await page.locator('.nyp-char-detail-view[data-char-name="云舒"] ' + tab).count(), 1);
        assert.equal(await page.locator('.nyp-char-detail-view[data-char-name="苏清雪"] ' + tab).count(), 0);
        await page.evaluate(() => $('.nyp-wrap').__nypActivateCharByName('苏清雪', '', { immediate: true }));
        await h.settle();
        assert.equal(await page.locator('.nyp-char-detail-view.is-active ' + tab).count(), 0);
        await setAccess(h, false);
        assert.doesNotMatch(await html(), secret);
        assert.equal(await h.raw(), before);
        await setAccess(h, true);
        await update({ chatId: 'OTHER' });
        await show('r');
        assert.doesNotMatch(await html(), secret);
        assert.match(await page.locator(toggle).innerText(), /仅普通/);
        assert.deepEqual(await page.evaluate(() => ctx.writes), []);
      });
    }

    const mixed = inventory(rows.filter(r => ['REG-B','REG-C','REG-D','REG-E'].includes(r.group)).map(r => r.index));
    await exercise(browser, 390, 'regular', { fortunes: mixed }, async h => {
      const { page, click, show } = h;
      await show('r');
      await setAccess(h, true);
      const counts = () => page.evaluate(() => ['B','C','D','E'].map(letter => {
        const entries = $$('[data-fortune-group="REG-' + letter + '"]');
        return [entries.length, entries.filter(card => card.querySelector('.nyp-l2-duel')).length];
      }));
      const expected = [[52,24],[47,3],[36,1],[0,0]];
      assert.deepEqual(await counts(), expected);
      assert.equal(await page.locator('.nyp-l2-past').count(), 33);
      await click('.nyp-l2-combat');
      assert.equal(await page.locator('.nyp-l2-archive').isVisible(), false);
      await h.capture('combat');
      await click('[data-qy-filter=all]');
      assert.deepEqual(await counts(), expected);
      await click('.nyp-l2-archive > summary');
      await click('.nyp-l2-past > summary');
      assert.match(await page.locator('.nyp-l2-archive').innerText(), /不叠加计算/);
      await h.capture('archive');
      assert.deepEqual(await page.evaluate(() => ctx.writes), []);
    });

    for (const width of [1280, 375]) {
      await exercise(browser, width, 'draft', { fortunes, people, pets }, async h => {
        const { page, click, show, settle, update } = h;
        await setAccess(h,true);
        await show('l');
        const active = '.nyp-char-detail-view.is-active ';
        const tab = '.nyp-vision-tab[data-l2-widget-id=daoqu-yudie]';
        const focus = '[data-dqyd-focus-input]';
        await click(active + tab);
        const input = page.locator(active + focus).first();
        await input.fill('DRAFT_FOR_ORIGINAL_ONLY');
        assert.equal(await input.inputValue(),'DRAFT_FOR_ORIGINAL_ONLY');
        const selectName = async name => {
          await page.evaluate(name => $('.nyp-wrap').__nypActivateCharByName(name,'',{immediate:true}),name);
          await settle();
        };
        await selectName('苏清雪');
        assert.equal(await page.locator(active + tab).count(),0);
        assert.equal(await page.locator(focus).count(),0);
        await selectName('云舒');
        await click(active + tab);
        assert.equal(await input.inputValue(),'');
        await input.fill('OLD_CHAT_ONLY');
        // A real change must bypass the passive focus guard.
        await update({chatId:'OTHER',passive:true});
        assert.equal(await page.locator(focus).count(),0);
        assert.doesNotMatch(await page.evaluate(()=>s.innerHTML),secret);
        assert.deepEqual(await page.evaluate(()=>ctx.writes),[]);
        await h.capture('switched');
      });
    }

    await exercise(browser,1280,'failed-mount',{fortunes:{
      [rows[211].name]:item(211,rows[211].desc),[rows[122].name]:item(122,rows[122].desc),
    }},async h=>{
      const {page,click,show,update}=h;
      const cabin = page.locator('.nyp-sys-cabin');
      const tab = '[data-user-l2-tab=xiuzhen-chat-group]';
      for (const mode of ['throw','false','empty','async','incompatible','update']) {
        await page.evaluate(async mode=>{
          const reg=await import('./modules/l2WidgetRegistry.js');
          const {default:w}=await import('./modules/l2Widgets/xiuzhen-chat-group.js');
          reg.registerL2Widget({...w,version:mode==='incompatible'?'0.0.1':w.version,
            mount(root){
              root.innerHTML=mode==='empty'?'<div></div>':'<span class="dyw-xzcg-channel-badge">channel</span>';
              if(mode==='async')return Promise.reject(new Error('PRIVATE_MARKER'));
              if(mode==='throw')throw new Error('PRIVATE_MARKER');
              if(mode==='false')return false;
            },
            update(){throw new Error('PRIVATE_MARKER')},
          });
        },mode);
        await update({time:'更次 '+mode});
        await show('r');
        await click(tab);
        if (mode==='update') {
          assert.equal(await cabin.getAttribute('data-l2-covered'),'');
          await click('[data-user-l2-tab=qiyun]');
          await click(tab);
        }
        assert.equal(await cabin.getAttribute('data-l2-covered'),null,mode);
        assert.equal(await page.evaluate(async()=>{
          const reg=await import('./modules/l2WidgetRegistry.js');
          return reg.resolveSupersededFortuneSets(ctx.adapter.getSnapshot().statData).supersededUserFortunes.size;
        }),0,mode);
        assert.equal(await page.evaluate(()=>s.innerHTML.includes('PRIVATE_MARKER')),false);
        await click('[data-user-l2-tab=qiyun]');
        assert.ok(await cabin.isVisible(),mode);
      }
      await h.capture('restored');
    });

    await exercise(browser, 1280, 'coverage', { fortunes: {
      [rows[211].name]: item(211, rows[211].desc), [rows[122].name]: item(122, rows[122].desc),
    } }, async h => {
      const { page, click, show } = h;
      await show('r');
      const covered = () => page.evaluate(async () => {
        const reg = await import('./modules/l2WidgetRegistry.js');
        const current = reg.resolveSupersededFortuneSets(ctx.adapter.getSnapshot().statData);
        return [...current.supersededUserFortunes];
      });
      const cabin = page.locator('.nyp-sys-cabin');
      assert.equal(await cabin.count(), 1);
      assert.deepEqual(await covered(), []);
      await click('[data-user-l2-tab=xiuzhen-chat-group]');
      assert.deepEqual(await covered(), [rows[211].name]);
      assert.equal(await cabin.getAttribute('data-l2-covered'), '');
      await page.evaluate(async () => (await import('./modules/l2WidgetRegistry.js')).setL2WidgetEnabled('xiuzhen-chat-group', false));
      assert.deepEqual(await covered(), []);
      assert.equal(await cabin.getAttribute('data-l2-covered'), null);
      await click('[data-user-l2-tab=qiyun]');
      assert.ok(await cabin.isVisible());
    });
  } finally {
    await browser.close();
  }
  if (out) fs.writeFileSync(path.join(out, 'scenarios.json'), JSON.stringify(checks, null, 2) + '\n');
}
main().catch(err => {
  console.error(err);
  process.exitCode = 1;
});
