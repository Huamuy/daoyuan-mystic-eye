// Render the actual character cards inside the themed HUD shadow root.
const assert = require('node:assert/strict');
const { launch, render } = require('./hudFixture.cjs');

async function measureCards() {
  const { renderCharDynamicVisionSection } = await import('./modules/charVisionWidgets.js');
  const { readFortuneView } = await import('./modules/fortuneView.js');
  const { statData } = ctx.adapter.getSnapshot();
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;top:0;left:0;min-width:0;max-width:none';
  $('.nyp-wrap').appendChild(host);
  const point = '识海灵体眉心绯烟命核·周天灵枢｜神魂交融（×90倍·以混沌神念轻探气机，观察灵力流转。）';
  const advice = 'DC:81 · 运转灵力，等候山门开启（×90倍）。';
  const args = {
    qiyunMap:readFortuneView(statData,{side:'user'}).fortunes, heroGender:'男',
    charItem:{name:'云舒',gender:'女修',race:'人族',realm:'金丹期（DC:81）',isDaolv:true,rawObj:statData.道侣.云舒},
    sidecar:{弱点识破:[point],破防建议:advice,灵根鉴识:['先天灵根｜'+advice],剧本剧透:['山门｜'+advice]},
    supersededCharFortunes:[],
  };
  const results = [];
  const marked = renderCharDynamicVisionSection({
    ...args, activeDomainId:'acupoint', heroBonuses:{effectiveDc:786,heavenlyDao:{isV571:true}},
    sidecar:{弱点识破:['灵枢｜大乘初期（｜DC:120｜）｜气机平稳']},
  });
  host.innerHTML = marked.html;
  const details = host.querySelector('[data-vision-panel="acupoint"].is-active .nyp-tag-body')?.textContent;
  if (details !== '大乘初期（DC:120） · 气机平稳') throw new Error('DC annotation: '+details);
  // Read layout dimensions independently of the drawer's entry transform.
  const widthOf = el => el.offsetWidth;
  for (const modern of [true,false]) {
    for (const domain of ['acupoint','seethrough','appraisal','spoiler']) {
      host.innerHTML = renderCharDynamicVisionSection({
        ...args, activeDomainId:domain, heroBonuses:{effectiveDc:786,heavenlyDao:{isV571:modern}},
      }).html;
      const panel = host.querySelector('[data-vision-panel="'+domain+'"].is-active');
      const card = panel?.querySelector('.nyp-tag,.nyp-tip,.nyp-ins-tag');
      if (!card) throw new Error('Missing active card for '+domain);
      host.replaceChildren(card);
      const lower = card.querySelector('.nyp-card-lower');
      const body = lower.querySelector('.nyp-tag-body,.nyp-tip-body');
      const tags = [...lower.querySelectorAll('.nyp-mpill')];
      const ring = lower.querySelector('.nyp-dc-ring');
      for (const width of [239,255,293,320]) {
        host.style.width = width + 'px';
        results.push({
          modern,domain,width,inner:widthOf(lower),body:widthOf(body),ring:ring && widthOf(ring),
          gold:tags.filter(el => el.matches('.is-gold')).map(el => el.textContent),
          multiplier:tags.filter(el => el.textContent === '×90').length,
          overflow:Math.max(...[card,lower,body,...tags].map(el => el.scrollWidth-el.clientWidth)),
          lines:Math.round(body.offsetHeight/parseFloat(getComputedStyle(body).lineHeight)),
        });
      }
    }
  }
  host.remove();
  return results;
}

async function checkMobileHud(browser, width) {
  const h = await render(browser,width,844,{
    n:1, touch:true, people:{云舒:{性别:'女',在场:true,境界:'大乘初期（DC:120）'}},
  });
  const {page} = h;
  try {
    await page.evaluate(async () => {
      const {主角:hero} = ctx.adapter.getSnapshot().statData;
      hero.灵石 = {下品灵石:0,中品灵石:0,上品灵石:0,极品灵石:0,仙灵石:0};
      hero.境界 = '渡劫期（DC:325）';
      await hud.refresh(true);
      hud.openDrawer();
    });
    await h.settle();
    const item = await page.locator('.nyp-user-sum-metrics .nyp-metric-item').nth(2).evaluate(el =>
      ({label:el.textContent, overflow:el.scrollWidth-el.clientWidth}));
    assert.match(item.label,/主器\+0 辅物0\/5/);
    assert.ok(item.overflow <= 1,JSON.stringify(item));
    await h.show('r');
    const button = page.locator('[data-qy-act="collapse-all"]').first();
    const measureFilter = async () => {
      const bar = await button.evaluate(el => {
        const b = el.closest('.nyp-qy-filter-bar');
        return { overflow:b.scrollWidth-b.clientWidth, right:el.getBoundingClientRect().right,
          edge:b.getBoundingClientRect().right, scroll:b.scrollLeft };
      });
      assert.ok(bar.overflow <= 1 && bar.right <= bar.edge+1 && bar.scroll === 0,JSON.stringify(bar));
      return bar;
    };
    const bar = await measureFilter();
    const before = await button.textContent();
    await h.click('[data-qy-act="collapse-all"]');
    assert.notEqual(await button.textContent(),before);
    await measureFilter();
    await h.show('l');
    const body = await page.locator('.nyp-char-detail-view.is-active [data-vision-panel="acupoint"] .nyp-tag-body').first().textContent();
    assert.match(body,/大乘初期 · DC:120/);
    assert.doesNotMatch(body,/（\s*·|·\s*）|））/);
    const overlay = page.locator('.nyp-stage.has-left-open .nyp-drawer-backdrop.is-active');
    const color = await overlay.evaluate(el => getComputedStyle(el).backgroundColor);
    assert.match(color,/^rgb\(/,'The right pane should not be visible under the backdrop');
    await overlay.click({position:{x:Math.floor((await overlay.boundingBox()).width)-12,y:90}});
    await h.settle();
    assert.equal(await page.locator('.nyp-stage.has-left-open').count(),0);
    assert.deepEqual(h.errors,[]);
    assert.deepEqual(h.unexpected,[]);
    console.log('PASS mobile HUD',width,'button right',bar.right,'inside',bar.edge);
  } finally {
    await page.close();
  }
}

(async () => {
  const browser = await launch();
  try {
    for (const width of [390,320,375,430]) await checkMobileHud(browser,width);
    const { FORTUNE_ROUTES:rows } = await import('../../modules/fortuneRoutes.js');
    const fortunes = Object.fromEntries([21,70,325,332,353,381].map(i => [
      rows[i].name,{id:rows[i].id,效果:'示例',使用状态:'常驻',压制状态:'正常'},
    ]));
    const h = await render(browser,390,844,{ n:1, fortunes });
    const themes = await h.page.evaluate(() => ctx.themes);
    assert.equal(themes.length,4);
    for (const theme of themes) {
      await h.update({theme});
      const cards = await h.page.evaluate(measureCards);
      assert.equal(cards.length,32);
      for (const r of cards) {
        const message = theme + ' ' + JSON.stringify(r);
        assert.ok(r.overflow <= 1 && r.body >= 120,message);
        assert.equal(r.multiplier,1,message);
        if (r.modern) {
          assert.equal(r.ring,null,message);
          assert.equal(r.gold.length,1,message);
          assert.match(r.gold[0],/Δ705/,message);
          assert.ok(r.body >= r.inner-1 && r.lines <= 4,message);
        } else {
          assert.ok(r.ring >= 48 && r.ring <= 56,message);
          assert.equal(r.gold.length,0,message);
        }
      }
      console.log('PASS',theme,cards.length,'layouts, 239px body',cards[0].body,'px,',cards[0].lines,'lines');
    }
    assert.deepEqual(h.errors,[]);
    assert.deepEqual(h.unexpected,[]);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
