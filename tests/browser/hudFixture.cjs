// Used only by the standalone browser tests. Run the real renderer, palettes,
// widget registry and local widgets against synthetic host data in a shadow root.
// All network traffic is fulfilled locally or recorded as an unexpected request.
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright');
const repo = process.env.SOURCE || path.resolve(__dirname, '../..');
const art = process.env.NYP_TEST_ART;
const sample = [
  'daoyuan-xiawanwan-1.png',
  'lingxi.feiyan.png',
  'daoyuan-xiawanwan-3.png',
  'daoyuan-xiawanwan-2.png',
  'lingxi.taichu.png.png',
  'user.man.png',
];
const launch = async () =>
  chromium.launch({
    executablePath:
      process.env.CHROME_PATH || (fs.existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
    headless: true,
  });
const host = 'https://local-hud.test/';
async function render(browser, width = 1280, height = 900, conf = {}) {
  const page = await browser.newPage({
    serviceWorkers: 'block',
    viewport: { width, height },
    deviceScaleFactor: conf.dpr || 1,
    locale: 'zh-CN',
    reducedMotion: conf.motion ? 'no-preference' : 'reduce',
    hasTouch: conf.touch ?? width < 500,
  });
  const errors = [],
    unexpected = [];
  page.setDefaultTimeout(5500);
  if (conf.lifecycle)
    await page.addInitScript(() => {
      // Count live observers, including the original scroll rails.
      const live = new Set();
      for (const key of ['MutationObserver', 'ResizeObserver']) {
        const Original = window[key];
        window[key] = class CountedObserver extends Original {
          observe(...args) {
            super.observe(...args);
            live.add(this);
          }
          disconnect() {
            super.disconnect();
            live.delete(this);
          }
        };
      }
      const timers = new Set();
      const start = window.setInterval,
        stop = window.clearInterval;
      window.setInterval = (...args) => {
        const id = start(...args);
        timers.add(id);
        return id;
      };
      window.clearInterval = (id) => {
        timers.delete(id);
        stop(id);
      };
      const globalListeners = new Set();
      for (const host of [document, window, window.visualViewport]) {
        const add = host.addEventListener.bind(host),
          remove = host.removeEventListener.bind(host);
        host.addEventListener = (event, listener, options) => {
          if (!options?.once) {
            globalListeners.add(listener);
            options?.signal?.addEventListener('abort', () => globalListeners.delete(listener), {
              once: true,
            });
          }
          return add(event, listener, options);
        };
        host.removeEventListener = (event, listener, options) => {
          globalListeners.delete(listener);
          return remove(event, listener, options);
        };
      }
      window.liveResources = () => [live.size, timers.size, globalListeners.size];
    });

  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (['error', 'warning'].includes(m.type()) && !/preload|intervention|resource/.test(m.text()))
      errors.push(m.text().slice(0, 190));
  });
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url === host)
      return route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><style>body{background:#192426;margin:0}</style><div id=root style="width:100vw;height:100dvh;position:relative;overflow:hidden"></div>',
      });
    const name = url.slice(host.length);
    if (url.startsWith(host) && /^(?:core|modules)\/(?:l2Widgets\/)?[\w-]+\.js$/.test(name))
      return route.fulfill({ path: path.join(repo, name), contentType: 'application/javascript' });
    if (url.startsWith(host) && /^image[0-5]$/.test(name)) {
      const idx = Number(name.slice(-1));
      if (art && fs.existsSync(path.join(art, sample[idx])))
        return route.fulfill({ path: path.join(art, sample[idx]), contentType: 'image/png' });
      const fill = idx % 2 ? '#f2f2ef' : '#243b4a';
      return route.fulfill({
        contentType: 'image/svg+xml',
        body:
          '<svg xmlns="http://www.w3.org/2000/svg" width="500" height="800"><rect width="100%" height="100%" fill="' +
          fill +
          '"/><circle cx="250" cy="177" r="60" fill="#c89c71"/></svg>',
      });
    }
    unexpected.push(url.slice(0, 90));
    return route.abort();
  });
  await page.goto(host);
  await page.evaluate(async (conf) => {
    const { createDaoyuanExtensionHud } = await import('./modules/hudRenderer.js');
    const { registerL2Widget, getPendingActionBuffersSignature } = await import(
      './modules/l2WidgetRegistry.js'
    );
    const { L2_WIDGET_LAZY_MANIFEST: manifest } = await import('./modules/l2Widgets/index.js');
    const { NYP_THEME_PALETTES } = await import('./modules/nypStyles.js');
    for (const item of manifest) registerL2Widget((await import('./' + item.localChunkPath)).default);
    const quote = '檐下的铃声又响了。入夜前，我们去一趟水阁吧，兴许能找到上次留下的那枚玉简。';
    const description = '发间银簪微动，手中折扇轻合。她望向西苑水阁，静听檐下铃声。';
    const names = ['云舒', '苏清雪', '灵汐', '夏婉婉', '沈清霜', '云岚'];
    const config = {
      n: 5,
      gender: '男',
      body: 3,
      theme: 'pine-gold',
      time: '3726年4月10日 21:10',
      crisis: '无',
      loc: '玄天界·南域·春夜微凉宫·临水阁',
      ...conf,
    };
    const { createFortuneSession, eligibleTargets } = await import('./modules/fortuneSession.js');
    const { invalidateFortuneActions } = await import('./modules/l2WidgetRegistry.js');
    const session = createFortuneSession(invalidateFortuneActions);
    const makeSnapshot = (opts) => {
      const people = names.slice(0, opts.n);
      if (opts.long && people.length) people[0] = '云舒长名测试'.repeat(3);
      const bodies =
        opts.gender === '男' ? ['至阳圣体', '先天纯阳体', '九阳神体'] : ['合欢图腾', '标记渴望', '羞耻烙印'];
      const fortuneNames = opts.simple
        ? []
        : [
            '好感度显示',
            '真·诸天聊天群',
            '真·重瞳者',
            '真·天命反派',
            '真·强制配对',
            '强制着装',
            '弱点看破',
            '弱点识破',
            '调教宗师',
          ];
      const fortunes = Object.fromEntries(
        [...fortuneNames, ...bodies.slice(0, opts.body)].map((name) => [
          name,
          {
            使用状态: '常驻',
            压制状态: opts.suppressed && bodies[0] === name ? '压制' : '正常',
            效果: '运转灵力。随天地流转。',
            品阶: '天级',
          },
        ]),
      );
      const persons = people.map((name, i) => [
        name,
        {
          性别: opts.mixed && i === 1 ? '男' : '女',
          境界: i === 0 ? '超脱境(DC:999)' : '元婴后期（DC:81）',
          亲密: i === 0 ? 100 : 95 - i,
          外观: opts.long ? description.repeat(8) : description,
          心声: quote,
          状态: '整理行装',
        },
      ]);
      if (opts.chaos)
        fortunes['真·混沌体'] = {
          效果: '古今第一体质，万法不侵，亲和万道，未成仙已拥有镇压当世之力。',
          压制状态: opts.suppressed ? '压制' : '正常',
        };
      const statData = {
        主角: {
          姓名: opts.long ? '司空青云长名测试' : '陆长明',
          性别: opts.gender,
          境界: '渡劫期（DC:182）',
          灵根: '天品灵根',
          气运: fortunes,
          身份: '执剑长老',
          修为: '75%',
          气血: '93%',
          器物: Object.fromEntries(
            Array.from({ length: opts.equip || 0 }, (_, i) => ['佩饰' + i, { 状态: '正常' }]),
          ),
        },
        道侣: Object.fromEntries(persons),
        世界: { 当前地点: opts.loc, 当前时间: opts.time, 危机程度: opts.crisis },
        $器灵台词: ['云深处有一处旧亭，若赶得及，也许还能听见今夜的第一阵钟声。'],
      };
      if (opts.noLines) statData.$器灵台词 = [];
      const sidecarData = {
        在场: Object.fromEntries(
          people.slice(0, 3).map((name) => [name, { 唤醒: 42, 状态简评: quote, 性别: '女' }]),
        ),
      };
      if (opts.fortunes) statData.主角.气运 = opts.fortunes;
      if (opts.people) statData.道侣 = opts.people;
      if (opts.pets) statData.灵宠 = opts.pets;
      const meta = { chatId: opts.chatId || 'TEST', floor: 25, swipe: 0, inScene: sidecarData.在场,
        isDaoyuan: opts.active !== false };
      if (opts.permission === false) {
        const binding = session.attach(statData, meta);
        binding.apply(null);
      } else if (Array.isArray(opts.allowedTargets)) {
        const binding = session.attach(statData, meta);
        binding.apply({
          permission: true,
          targets: eligibleTargets(statData)
            .filter((t) => opts.allowedTargets.includes(t.name))
            .map((t) => t.ref),
        });
      }
      return {
        statData,
        bindingMeta: meta,
        sidecarData,
        settings: { theme: opts.theme, minimized: false, enabled: true },
        isLatestFloor: true,
        activeOnDaoyuan: opts.active !== false,
        floorLabel: '#25 · 最新楼层',
      };
    };
    let snap = makeSnapshot(config);
    const writes = [];
    const meta = config.empty
      ? {}
      : {
          'daoqu-yudie': {
            reports: { 'char::云舒': { sensitivityScore: 88 }, 'user::陆长明': { sensitivityScore: 56 } },
          },
        };
    if (config.condensed)
      meta['tianming-zaohua-tai'] = {
        schemaVersion: 4,
        actStage: 1,
        slots: { slot_1: { fortuneName: '真·重瞳者' } },
        moodLine: '檐外春深。',
      };
    const pm = {
      getPortraitRevision: () => 1,
      rescanAllPortraitSources: () => {},
      resolvePortraitForTarget: ({ name, isUser }) => {
        const url = '/image' + (isUser ? 5 : Math.max(0, names.indexOf(name)));
        return { url, sourceType: config.noArt ? 'fallback' : 'custom', fallbackUrl: url };
      },
    };
    const adapter = {
      getSnapshot() {
        session.attach(snap.statData, snap.bindingMeta);
        return snap;
      },
      getPortraitManager: () => pm,
      getL2WidgetState: (id) => meta[id] || {},
      getL2WidgetUiSettings: () => ({}),
      getPendingActions: () => [],
      getFateState: () => ({}),
      getEffectiveL2LazyManifest: () => manifest,
      getSettings: () => snap.settings,
      setL2WidgetState: (id) => writes.push('widget ' + id),
      setL2WidgetUiSettings: (id) => writes.push('ui ' + id),
      queueL2Action: (id) => writes.push('queue ' + id),
      notifyHost: () => {},
      saveSettings: () => {},
    };
    const start = async () => {
      const hud = createDaoyuanExtensionHud(adapter, {
        embedded: true,
        mountTarget: document.getElementById('root'),
      });
      await hud.refresh(true);
      window.hud = hud;
      window.s = document.querySelector('#nyp-mvu-floating-drawer').shadowRoot;
      window.$ = (sel) => s.querySelector(sel);
      window.$$ = (sel) => [...s.querySelectorAll(sel)];
    };
    window.ctx = { adapter,
      themes: Object.keys(NYP_THEME_PALETTES),
      start,
      writes,
      meta,
      read: () =>
        JSON.stringify([snap.statData, snap.sidecarData, meta, writes, getPendingActionBuffersSignature()]),
      update: async (changes) => {
        Object.assign(config, changes);
        snap = makeSnapshot(config);
        await hud.refresh(!changes.passive);
      },
      applyAccess: async (input) => {
        const binding = session.attach(snap.statData, snap.bindingMeta);
        if (input && Array.isArray(input.targetNames)) {
          const targets = eligibleTargets(snap.statData)
            .filter((t) => input.targetNames.includes(t.name))
            .map((t) => t.ref);
          binding.apply({ permission: input.permission !== false, targets, vaultAllowed: input.vaultAllowed === true });
        } else {
          binding.apply(input);
        }
        await hud.refresh(true);
      },
    };
    await start();
  }, conf);
  const settle = () =>
    page.evaluate(async () => {
      await document.fonts.ready;
      if (matchMedia('(prefers-reduced-motion: reduce)').matches)
        s.getAnimations()
          .filter((a) => a.effect?.getTiming().iterations === 1)
          .forEach((a) => a.finish());
      await Promise.all($$('img').map((img) => img.decode().catch(() => {})));
      await new Promise((r) =>
        requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))),
      );
    });
  await settle();
  const click = async (sel) => {
    await page.locator(sel).first().click();
    await settle();
  };
  const show = async (side) => {
    await page.evaluate((side) => {
      const w = $('.nyp-wrap');
      if (side.includes('l'))
        w.__nypOpenLeftChar($('.nyp-char-row:not(.is-presence-hidden)').dataset.charKey, null, {
          immediate: true,
        });
      if (side.includes('r')) w.__nypOpenRightUser({ immediate: true });
    }, side);
    await settle();
  };
  const update = async (changes) => {
    await page.evaluate((c) => ctx.update(c), changes);
    await settle();
  };
  const shot = async (file) => {
    await settle();
    await page.screenshot({ path: file + '.png', animations: 'disabled' });
  };
  return { page, settle, click, show, update, errors, unexpected, shot };
}
module.exports = { launch, render };
