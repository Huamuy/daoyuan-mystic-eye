// Chromium page zoom, not CSS scaling or a simulated device pixel ratio.
const { chromium } = require('playwright');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { render } = require('./hudFixture.cjs');
const { measure } = require('./hudLayout.cjs');
const out = process.env.EVIDENCE_DIR;
const samples = [];

async function check(scale) {
  const width = 1594, height = 1088;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(),'nyp-zoom-'));
  const level = Math.log(scale) / Math.log(1.2);
  fs.mkdirSync(path.join(profile, 'Default'));
  fs.writeFileSync(path.join(profile, 'Default','Preferences'), JSON.stringify({
    partition:{ default_zoom_level:{ x:level } }, profile:{ default_zoom_level:level },
  }));
  let context;
  try {
    context = await chromium.launchPersistentContext(profile,{
      executablePath: process.env.CHROME_PATH || (fs.existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
      viewport:{ width, height }, headless:true, reducedMotion:'reduce', locale:'zh-CN', serviceWorkers:'block',
    });
    const browser = { newPage:async () => context.pages()[0] };
    const h = await render(browser,width,height,{manualAccess:true,n:2});
    const {page,show,update,click} = h;
    const actual = await page.evaluate(()=>({cssWidth:innerWidth,cssHeight:innerHeight,zoom:devicePixelRatio}));
    assert.ok(Math.abs(actual.zoom-scale)<0.01,JSON.stringify(actual));
    assert.ok(Math.abs(actual.cssWidth-width/scale)<1);
    const themes = await page.evaluate(()=>ctx.themes);
    assert.equal(themes.length,4);
    for (const [index,theme] of themes.entries()) {
      if (index) {
        await page.evaluate(()=>{
          const wrap = $('.nyp-wrap');
          wrap.__nypCloseLeftChar({immediate:true});
          wrap.__nypCloseRightUser({immediate:true});
        });
        await update({theme});
      }
      const baseline = await page.evaluate(()=>ctx.read());
      const checkBox = async (selector,stage) => {
        const m = await measure(page, selector, theme + ' ' + scale + ' ' + stage);
        samples.push({theme,scale,stage,...actual,...m});
      };
      await checkBox('.nyp-hud-shell','L1');
      await show('lr');
      await checkBox('.is-left-l2','left');
      await checkBox('.is-right-l2','right');
      const access = page.locator('.nyp-l2-access');
      if (!await access.evaluate(el=>el.open)) await click('.nyp-l2-access > summary');
      await checkBox('.nyp-l2-access','scope');
      if (out && !index) await h.shot(path.join(out,'zoom-'+scale*100));
      await click('.nyp-l2-access > summary');
      assert.equal(await page.evaluate(()=>ctx.read()),baseline);
      assert.deepEqual(h.unexpected,[]);
      assert.deepEqual(h.errors,[]);
      console.log('PASS',scale,theme,actual.cssWidth,actual.cssHeight);
    }
  } finally {
    await context?.close();
    fs.rmSync(profile,{recursive:true,force:true});
  }
}

(async () => {
  if (out) fs.mkdirSync(out,{recursive:true});
  for (const scale of [1.25,1.5]) await check(scale);
  assert.equal(samples.length,32);
  if (out) fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(samples,null,2)+'\n');
})().catch(error=>{console.error(error);process.exitCode=1;});
