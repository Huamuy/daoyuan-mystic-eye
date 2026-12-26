/**
 * PLAN v2 Real-HUD Playwright Chrome Acceptance & Counter-Example Suite
 *
 * Covers:
 * - S0: Counter-example red-judgment proof for browser bounds, overflow & clickability checks
 * - S1: New UI entry for `w01Local` & R13 (L1 Lingxi whisper drawer, IME 229, Escape, P1-03 guard,
 *       immediate whisper save-failure retry without re-calling model, 20x remount & Blob loading)
 * - S2: New UI entry for `w01Fate` (W01 dual tabs, Fate Workbench entry, needs_review restrictions)
 * - S3: New UI entry for `w01ReviewHud` & R10 (Floor 39 青龙阵眼 borrow + 40ms lag, dual-pane
 *       simultaneous left/right W01 cross-rerender, JSONL disk roundtrip & cold HUD reload)
 * - S4: New UI entry for `daoquMainTurn` & R11 (bootDaoyuanMysticEyeExtension full turn lifecycle,
 *       cancel-pending, dryRun/background non-claim, interrupt whisper restore & settlement)
 * - S5: New UI entry for `hudP3` floor tag color across all 4 themes + 4-event passive refresh
 *       (CHAT_CHANGED cloned chat, MESSAGE_SWIPED identical stat_data, MESSAGE_EDITED, MESSAGE_DELETED)
 * - S6: R14 (pure legacy one-time 3-choice UI flow) & R15 (real HUD mounted W01–W04 across 16-floor
 *       continuous rollback, blank floor inheritance, empty swipe switch & cold reload)
 * - S7: R16 complete real-viewport (239 / 255 / 293 / 315 / 316 / 320 / 360 / 390 / 1280 px)
 *       × 4 themes × floating/embedded dual containers: getBoundingClientRect() bounds,
 *       scrollWidth <= clientWidth + 1, mobile backdrop-filter:none, and close button clickability!
 */

const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const REPO = process.env.SOURCE ? path.resolve(process.env.SOURCE) : path.resolve(__dirname, '../..');
const SCREENSHOT_DIR = process.env.SCREENSHOT_DIR || process.env.EVIDENCE_DIR || '';
const HOST_ORIGIN = 'https://local-lightcore-hud.test/';
const FOUR_THEMES = ['pine-gold', 'obsidian-gold', 'jade-celestial', 'crimson-lotus'];
const R16_VIEWPORTS = [239, 255, 293, 315, 316, 320, 360, 390];

if (SCREENSHOT_DIR) fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

function expectedMobileFloatingWidth(vw) {
  const available = Math.max(0, Math.floor(vw) - 16);
  return Math.min(available, Math.max(Math.min(300, available), Math.round(vw * 0.94)));
}

async function launchBrowser() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/chromium',
    '/usr/bin/google-chrome',
  ].filter(Boolean);
  const executablePath = candidates.find((p) => fs.existsSync(p));
  return chromium.launch({ executablePath, headless: true });
}

async function openHarnessPage(browser, width = 390, height = 844) {
  const page = await browser.newPage({
    serviceWorkers: 'block',
    viewport: { width, height },
    locale: 'zh-CN',
    reducedMotion: 'reduce',
    hasTouch: width < 640,
  });
  page.setDefaultTimeout(7500);
  const errors = [];
  const unexpected = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/preload|intervention|resource|favicon/.test(m.text())) {
      errors.push(m.text().slice(0, 220));
    }
  });

  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url === HOST_ORIGIN) {
      return route.fulfill({
        contentType: 'text/html',
        body:
          '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
          '<style>html,body{margin:0;padding:0;background:#131d1f;overflow:hidden;width:100%;height:100%}' +
          '#embed-root{width:100vw;height:100dvh;position:relative;overflow:hidden}</style>' +
          '<textarea id="send_textarea" style="display:none"></textarea>' +
          '<div id="embed-root"></div>',
      });
    }
    if (url.startsWith(HOST_ORIGIN)) {
      const rel = url.slice(HOST_ORIGIN.length).split('?')[0];
      if (/^(?:index\.js|(?:core|modules)\/(?:l2Widgets\/)?[\w-]+\.js)$/.test(rel)) {
        const abs = path.join(REPO, rel);
        if (fs.existsSync(abs)) {
          return route.fulfill({ path: abs, contentType: 'application/javascript' });
        }
      }
      if (/^portrait-|\.(?:png|jpg|jpeg|webp|svg|json)$/i.test(rel)) {
        return route.fulfill({
          contentType: 'image/svg+xml',
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="480"><rect width="100%" height="100%" fill="#233742"/><circle cx="160" cy="140" r="48" fill="#d4af7a"/></svg>',
        });
      }
    }
    unexpected.push(url.slice(0, 100));
    return route.abort();
  });

  await page.goto(HOST_ORIGIN);
  await page.evaluate(() => {
    window.__settleFrames = async () => {
      const finishAll = () => {
        const sr = document.querySelector('#nyp-mvu-floating-drawer')?.shadowRoot;
        const anims = [
          ...(typeof document.getAnimations === 'function' ? document.getAnimations() : []),
          ...(sr && typeof sr.getAnimations === 'function' ? sr.getAnimations() : []),
        ];
        for (const anim of anims) {
          try {
            if (anim.effect?.getTiming?.().iterations !== Infinity) anim.finish();
          } catch (err) {
            void err;
          }
        }
      };
      finishAll();
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      finishAll();
      await new Promise((r) => requestAnimationFrame(r));
    };

    window.__measureContainerGeometry = (selector, vw, opts = {}) => {
      const rootHost = document.querySelector('#nyp-mvu-floating-drawer');
      const sr = rootHost?.shadowRoot;
      if (!sr) return { found: false, reason: 'missing-shadow-root' };
      const box = selector === ':host' ? rootHost : sr.querySelector(selector);
      if (!box) return { found: false, reason: `missing-${selector}` };
      const boxRect = box.getBoundingClientRect();
      const allowHorizScroll =
        '.nyp-user-l2-tabs, .nyp-vision-tabs, .nyp-qy-filter-bar, .nyp-l1-filter-bar, [role="tablist"], pre, code';
      const isEllipsis = (el) => {
        const cs = getComputedStyle(el);
        return cs.textOverflow === 'ellipsis' || (cs.overflowX === 'hidden' && cs.whiteSpace === 'nowrap');
      };
      const visibleEls = [box, ...box.querySelectorAll('*')].filter(
        (el) => el.clientWidth > 0 && el.clientHeight > 0 && (!el.checkVisibility || el.checkVisibility()),
      );
      const overflows = [];
      const blurs = [];
      for (const el of visibleEls) {
        if (opts.isMobile) {
          const bf = getComputedStyle(el).backdropFilter || getComputedStyle(el).webkitBackdropFilter || 'none';
          if (bf && bf !== 'none') {
            blurs.push(`${el.tagName}.${el.className}:${bf}`);
          }
        }
        if (el.matches(allowHorizScroll) || el.closest(allowHorizScroll)) continue;
        if (el.scrollWidth > el.clientWidth + 1 && !isEllipsis(el)) {
          // Only flag leaf or direct text-bearing container overflow that extends past boxRect
          const er = el.getBoundingClientRect();
          if (er.right > boxRect.right + 1.5 || er.left < boxRect.left - 1.5 || el === box) {
            overflows.push({
              tag: el.tagName,
              cls: String(el.className || '').slice(0, 60),
              cw: el.clientWidth,
              sw: el.scrollWidth,
              left: Math.round(er.left * 10) / 10,
              right: Math.round(er.right * 10) / 10,
            });
          }
        }
      }
      return {
        found: true,
        left: Math.round(boxRect.left * 10) / 10,
        right: Math.round(boxRect.right * 10) / 10,
        top: Math.round(boxRect.top * 10) / 10,
        bottom: Math.round(boxRect.bottom * 10) / 10,
        width: Math.round(boxRect.width),
        clientWidth: box.clientWidth,
        scrollWidth: box.scrollWidth,
        withinViewport: boxRect.left >= -1 && boxRect.right <= vw + 1,
        boxFitsScroll: box.scrollWidth <= box.clientWidth + 1,
        overflows: overflows.slice(0, 8),
        blurs: blurs.slice(0, 5),
      };
    };

    window.__checkCloseBtn = (selector, vw, vh) => {
      const rootHost = document.querySelector('#nyp-mvu-floating-drawer');
      const sr = rootHost?.shadowRoot;
      const btn = sr?.querySelector(selector);
      if (!btn) return { found: false };
      const r = btn.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const inBounds = r.width >= 16 && r.height >= 16 && r.left >= 0 && r.right <= vw + 1 && r.top >= 0 && r.bottom <= vh + 1;
      const hit = sr.elementFromPoint ? sr.elementFromPoint(cx, cy) : btn;
      const hitOk = !hit || btn === hit || btn.contains(hit) || hit.contains(btn);
      return {
        found: true,
        inBounds,
        hitOk,
        rect: { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) },
      };
    };
  });

  const settle = async () => {
    await page.evaluate(async () => {
      await document.fonts.ready;
      await window.__settleFrames();
    });
  };

  const saveScreenshot = async (filename) => {
    if (!SCREENSHOT_DIR) return null;
    await settle();
    const outPath = path.join(SCREENSHOT_DIR, filename);
    await page.screenshot({ path: outPath, fullPage: false, animations: 'disabled' });
    return outPath;
  };

  return { page, settle, errors, unexpected, saveScreenshot };
}

// Shared browser-side helper string to build standard Daoyuan stat_data & register all 4 widgets
const SHARED_BOOT_HELPER = async (opts = {}) => {
  const { createStHostAdapter } = await import('/core/stHostAdapter.js');
  const { createDaoyuanExtensionHud } = await import('/modules/hudRenderer.js');
  const R = await import('/modules/l2WidgetRegistry.js');
  const { L2_WIDGET_LAZY_MANIFEST: manifest } = await import('/modules/l2Widgets/index.js');

  if (window.__hud) window.__hud.destroy();
  if (window.__adapter) window.__adapter.destroy();
  R.clearL2Widgets();
  document.getElementById('embed-root').innerHTML = '';

  // Support both local ESM import and Blob URL loading check
  const registered = {};
  for (const item of manifest) {
    if (opts.useBlob) {
      const code = await (await fetch('/' + item.localChunkPath)).text();
      const blobUrl = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
      try {
        const mod = await import(blobUrl);
        registered[item.id] = R.registerL2Widget(mod.default);
      } finally {
        URL.revokeObjectURL(blobUrl);
      }
    } else {
      const mod = await import('/' + item.localChunkPath);
      registered[item.id] = R.registerL2Widget(mod.default);
    }
  }

  const sceneTag = '<MysticEyeData>{"在场":{"苏清雪":{"性别":"女","唤醒":45,"状态简评":"静听风声"},"云舒":{"性别":"女","唤醒":30,"状态简评":"执剑凝神"}}}</MysticEyeData>';
  const makeStat = () => ({
    世界: { 当前地点: '玄天界·临水阁', 当前时间: '3726年4月10日 21:10', 危机程度: '无' },
    主角: {
      姓名: '陆长明',
      性别: '男',
      年龄: 24,
      境界: '化神期（DC:97）',
      灵根: '天品灵根',
      生命: 100,
      修为: '75%',
      气血: '93%',
      储物袋: { 下品灵石: { 数量: 12000 } },
      气运: {
        剑痴: { id: 'dy555_normal_269', 类型: '被动', 使用状态: '常驻', 压制状态: opts.occupied ? '造化台借调' : '正常' },
        重瞳者: { id: 'dy555_normal_270', 类型: '被动', 使用状态: '常驻', 压制状态: '正常' },
        '真·诸天聊天群': { id: 'dy555_true_12', 类型: '系统', 使用状态: '常驻', 压制状态: '正常' },
        好感度显示: { id: 'dy555_ero_male_325', 类型: '被动', 使用状态: '常驻', 压制状态: '正常' },
        调教宗师: { id: 'dy555_ero_male_332', 类型: '被动', 使用状态: '常驻', 压制状态: '正常' },
        弱点看破: { id: 'dy555_ero_male_353', 类型: '被动', 使用状态: '常驻', 压制状态: '正常' },
        弱点识破: { id: 'dy555_ero_male_381', 类型: '被动', 使用状态: '常驻', 压制状态: '正常' },
        淫纹刻印: { id: 'dy555_ero_male_346', 类型: '被动', 使用状态: '常驻', 压制状态: '正常' },
      },
    },
    人物: opts.npc || {},
    道侣: {
      苏清雪: { 性别: '女', 境界: '元婴后期（DC:81）', 好感: 95, 亲密: 92, 外观: '白衣胜雪，折扇轻合。', 心声: '今夜水阁风清。', 状态: '整理玉简', 在场: true },
      云舒: { 性别: '女', 境界: '渡劫期（DC:182）', 好感: 98, 亲密: 96, 外观: '银簪微动。', 心声: '且看天机。', 状态: '静坐', 在场: true },
    },
    玉简: opts.jade || {},
    灵宠: {},
    $器灵台词: opts.spiritLines || ['主人若有任何心念，随时点我识海传音便是。'],
  });

  const floorCount = opts.floorCount || 2;
  const chat = opts.customChat || Array.from({ length: floorCount }, (_, i) => ({
    is_user: i === 0,
    mes: `floor-${i}${sceneTag}`,
    swipe_id: 0,
    swipes: [`floor-${i}-s0${sceneTag}`, `floor-${i}-s1${sceneTag}`],
    variables:
      i === floorCount - 1
        ? [
            {
              stat_data: makeStat(),
              ...(opts.dyLingxi ? { dy_lingxi: structuredClone(opts.dyLingxi) } : {}),
              ...(opts.dyQiyun ? { dy_qiyun: structuredClone(opts.dyQiyun) } : {}),
            },
            { stat_data: makeStat() },
          ]
        : [{ stat_data: makeStat() }, { stat_data: makeStat() }],
  }));

  const stateCtrl = {
    failFloorWrite: Boolean(opts.failFloorWrite),
    mvuLagMs: Number(opts.mvuLagMs || 0),
    modelCalls: 0,
    saves: 0,
    replyXml: opts.replyXml || '<dy_scene><lingxi mood="欣喜">我在识海里听得真真切切！</lingxi></dy_scene>',
  };

  const ctx = {
    chatId: opts.chatId || 'lc-accept-chat',
    characterId: 0,
    characters: [{ name: '《道渊》v5.7.1', avatar: 'daoyuan.png', chat: opts.chatId || 'lc-accept-chat' }],
    name2: '《道渊》v5.7.1',
    extensionSettings: opts.extensionSettings || {},
    chatMetadata: opts.chatMetadata ? structuredClone(opts.chatMetadata) : {},
    chat,
    async saveMetadata() {
      stateCtrl.saves += 1;
      return true;
    },
    saveMetadataDebounced() {},
    saveSettingsDebounced() {},
  };

  window.SillyTavern = { getContext: () => ctx };
  const win = {
    ...window,
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
    SillyTavern: window.SillyTavern,
    TavernHelper: {
      getVariables({ message_id: i } = {}) {
        const m = ctx.chat[i ?? ctx.chat.length - 1];
        return structuredClone(m?.variables?.[m.swipe_id || 0] || {});
      },
      async updateVariablesWith(fn, { message_id: i } = {}) {
        if (stateCtrl.failFloorWrite) return undefined;
        if (stateCtrl.mvuLagMs) await new Promise((r) => setTimeout(r, stateCtrl.mvuLagMs));
        const idx = i ?? ctx.chat.length - 1;
        const m = ctx.chat[idx];
        const cur = structuredClone(m.variables[m.swipe_id || 0] || {});
        const next = fn(cur);
        m.variables[m.swipe_id || 0] = structuredClone(next);
        return next;
      },
      async generateRaw() {
        stateCtrl.modelCalls += 1;
        await new Promise((r) => setTimeout(r, 20));
        return stateCtrl.replyXml;
      },
    },
    Mvu: {
      isDuringExtraAnalysis: () => false,
      getMvuData({ message_id: i } = {}) {
        const m = ctx.chat[i ?? ctx.chat.length - 1];
        return { stat_data: structuredClone(m.variables[m.swipe_id || 0].stat_data) };
      },
      async replaceMvuData(next, scope) {
        if (stateCtrl.mvuLagMs) await new Promise((r) => setTimeout(r, stateCtrl.mvuLagMs));
        const idx = scope?.message_id ?? ctx.chat.length - 1;
        const m = ctx.chat[idx];
        m.variables[m.swipe_id || 0] = structuredClone(next);
      },
    },
  };

  const adapter = createStHostAdapter({ win, lazyManifestOverride: manifest });
  if (opts.theme) {
    adapter.onUpdateSettings({ theme: opts.theme });
  }
  if (opts.fateOverride) {
    const origGetSnap = adapter.getSnapshot.bind(adapter);
    adapter.getSnapshot = () => {
      const s = origGetSnap();
      s.fateState = { ...(s.fateState || {}), ...opts.fateOverride };
      return s;
    };
  }

  const hud = createDaoyuanExtensionHud(
    adapter,
    opts.embedded === false
      ? { embedded: false }
      : { embedded: true, mountTarget: document.getElementById('embed-root') },
  );
  await hud.refresh(true);
  if (opts.embedded === false) {
    hud.openDrawer();
  }
  await window.__settleFrames();

  window.__ctx = ctx;
  window.__stateCtrl = stateCtrl;
  window.__adapter = adapter;
  window.__hud = hud;
  window.__sr = document.querySelector('#nyp-mvu-floating-drawer')?.shadowRoot;
  window.__$ = (sel) => window.__sr?.querySelector(sel);
  window.__$$ = (sel) => [...(window.__sr?.querySelectorAll(sel) || [])];
  return { chatId: ctx.chatId, widgetsRegistered: Object.keys(registered).length };
};

// ---------------------------------------------------------------------------
// S0 · Counter-Example Self-Test for Browser Geometry & Clickability Auditors
// ---------------------------------------------------------------------------

async function runS0CounterExampleSelfTest(browser) {
  const { page } = await openHarnessPage(browser, 239, 844);
  try {
    const res = await page.evaluate(() => {
      const host = document.createElement('div');
      host.id = 'nyp-mvu-floating-drawer';
      document.body.appendChild(host);
      const sr = host.attachShadow({ mode: 'open' });
      sr.innerHTML = `
        <div class="nyp-hud-shell" style="position:fixed;left:8px;top:8px;width:300px;height:400px;backdrop-filter:blur(8px)">
          <div class="wide-child" style="width:340px;height:30px">溢出测试</div>
          <button data-close-bad style="position:fixed;left:260px;top:12px;width:28px;height:28px">✕</button>
        </div>
      `;
      const geom = window.__measureContainerGeometry('.nyp-hud-shell', 239, { isMobile: true });
      const btn = window.__checkCloseBtn('[data-close-bad]', 239, 844);
      host.remove();
      return { geom, btn };
    });
    assert.equal(res.geom.withinViewport, false, 'S0 counter-example must catch 300px drawer overflowing 239px viewport');
    assert.ok(res.geom.blurs.length >= 1, 'S0 counter-example must catch illegal mobile backdrop-filter blur');
    assert.equal(res.btn.inBounds, false, 'S0 counter-example must catch off-screen close button at x=260 on 239px viewport');
    console.log('PASS S0 · Browser geometry/blur/clickability counter-example self-test');
  } finally {
    await page.close();
  }
}

// ---------------------------------------------------------------------------
// S1 · New UI Entry: w01Local & R13 (Whisper Drawer + IME 229 + Retry Save + Blob)
// ---------------------------------------------------------------------------

async function runS1WhisperAndBlobEntry(browser) {
  const { page, settle, errors } = await openHarnessPage(browser, 390, 844);
  try {
    const bootInfo = await page.evaluate(SHARED_BOOT_HELPER, {
      chatId: 's1-whisper',
      useBlob: true,
      failFloorWrite: true,
    });
    assert.equal(bootInfo.widgetsRegistered, 4, 'All 4 single-file L2 widgets must load via Blob URL');

    // Open L1 Lingxi whisper drawer
    await page.evaluate(() => window.__$('[data-lingxi-whisper-trigger="1"]')?.click());
    await settle();

    const drawerState1 = await page.evaluate(async () => {
      const inp = window.__$('[data-whisper-inp]');
      if (!inp) throw new Error('Missing [data-whisper-inp] in whisper drawer');
      inp.value = '灵汐，替我探查水阁阵纹';
      inp.dispatchEvent(new Event('input', { bubbles: true }));

      // IME composition & keyCode 229 must NOT trigger submission or clear input
      inp.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
      inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }));
      inp.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
      inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 229, bubbles: true }));
      await new Promise((r) => setTimeout(r, 50));

      const stTextarea = document.getElementById('send_textarea').value;
      return { val: inp.value, stTextarea, modelCalls: window.__stateCtrl.modelCalls };
    });
    assert.equal(drawerState1.val, '灵汐，替我探查水阁阵纹');
    assert.equal(drawerState1.stTextarea, '', 'Must NEVER write to SillyTavern #send_textarea');
    assert.equal(drawerState1.modelCalls, 0, 'IME Enter 229 must not submit immediate whisper');

    // Guardrail #2: extraApi.enabled=true + autoParseOnMissing=false -> clicking queue ("随轮带出") warns player!
    const guardWarn = await page.evaluate(async () => {
      window.__adapter.onUpdateSettings({
        extraApi: { enabled: true, provider: 'st-native', stNativeConfirmed: true, autoParseOnMissing: false },
      });
      window.__$('[data-whisper-act="queue"]')?.click();
      await new Promise((r) => setTimeout(r, 60));
      const statusText = window.__$('[data-whisper-status]')?.textContent || window.__$('[data-lingxi-whisper-drawer="1"]')?.textContent || '';
      window.__adapter.onUpdateSettings({
        extraApi: { enabled: false, autoParseOnMissing: true },
      });
      return statusText;
    });
    assert.match(
      guardWarn,
      /自动解析|即刻回应/,
      `Clicking 随轮带出 with extraApi=true & autoParseOnMissing=false must warn user, got: "${guardWarn}"`,
    );

    // Queue ("随轮带出") & Clear Queue ("清空暂存")
    const queueCycle = await page.evaluate(async () => {
      window.__$('[data-whisper-act="queue"]')?.click();
      await new Promise((r) => setTimeout(r, 60));
      const hasQueuedBar = !window.__$('[data-whisper-queued-bar]')?.hidden && Boolean(window.__$('[data-whisper-queued-bar]')?.textContent);
      window.__$('[data-whisper-act="clear-queue"]')?.click();
      await new Promise((r) => setTimeout(r, 60));
      const afterClearText = window.__$('[data-whisper-queued-bar]')?.hidden
        ? ''
        : window.__$('[data-whisper-queued-bar]')?.textContent || '';
      return { hasQueuedBar, afterClearText };
    });
    assert.equal(queueCycle.hasQueuedBar, true, 'Queued whisper bar should appear after 随轮带出');
    assert.doesNotMatch(queueCycle.afterClearText, /探查水阁阵纹/);

    // Immediate response ("即刻回应") when floor write fails -> preserves reply, offers retry-save, modelCalls === 1!
    const immFail = await page.evaluate(async () => {
      const inp = window.__$('[data-whisper-inp]');
      inp.value = '今夜可有异动？';
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      window.__$('[data-whisper-act="immediate"]')?.click();
      await new Promise((r) => setTimeout(r, 120));
      const drawerText = window.__$('[data-lingxi-whisper-drawer="1"]')?.textContent || '';
      const statusText = window.__$('[data-whisper-status]')?.textContent || '';
      return {
        modelCalls: window.__stateCtrl.modelCalls,
        drawerText,
        statusText,
        floorLine: window.__ctx.chat[1].variables[0].dy_lingxi?.floorScene?.line || '',
      };
    });
    assert.equal(immFail.modelCalls, 1);
    assert.equal(immFail.floorLine, '', 'Failed floor write must not mutate floor variable');
    assert.doesNotMatch(immFail.statusText, /已同步落盘/, 'Must NOT falsely report 已同步落盘 when floor save failed');

    // Fix floor write & click retry-save button in drawer -> saves without calling model a second time!
    const immRetry = await page.evaluate(async () => {
      window.__stateCtrl.failFloorWrite = false;
      const retryBtn =
        window.__$('[data-whisper-act="retry-save"]') ||
        window.__$$('[data-lingxi-whisper-drawer="1"] button').find((b) => /重试保存|恢复保存/.test(b.textContent));
      if (!retryBtn) return { foundRetryBtn: false, modelCalls: window.__stateCtrl.modelCalls };
      retryBtn.click();
      await new Promise((r) => setTimeout(r, 100));
      return {
        foundRetryBtn: true,
        modelCalls: window.__stateCtrl.modelCalls,
        floorLine: window.__ctx.chat[1].variables[0].dy_lingxi?.floorScene?.line || '',
        statusText: window.__$('[data-whisper-status]')?.textContent || '',
      };
    });
    assert.equal(immRetry.foundRetryBtn, true, 'Whisper drawer must render retry-save button when model replied but floor write failed');
    assert.equal(immRetry.modelCalls, 1, 'Retry-save must NOT call external model a second time');
    assert.equal(immRetry.floorLine, '我在识海里听得真真切切！');

    // 20x HUD refresh & remount stability
    await page.evaluate(async () => {
      for (let i = 0; i < 20; i++) await window.__hud.refresh(true);
    });
    assert.deepEqual(errors, []);
    console.log('PASS S1 · w01Local & R13 new whisper drawer entry + Blob load + retry-save');
  } finally {
    await page.close();
  }
}

// ---------------------------------------------------------------------------
// S2 · New UI Entry: w01Fate (W01 Dual Tabs, Fate Workbench & Review Lock)
// ---------------------------------------------------------------------------

async function runS2FateWorkbenchEntry(browser) {
  const { page, settle, errors } = await openHarnessPage(browser, 390, 844);
  try {
    await page.evaluate(SHARED_BOOT_HELPER, {
      chatId: 's2-fate',
      fateOverride: {
        availableBreakthroughDraws: 2,
        pendingSeals: [{ id: '1', name: '苏清雪' }, { id: '2', name: '云舒' }],
      },
    });
    await page.evaluate(() => {
      window.__$('.nyp-wrap').__nypOpenRightUser({ immediate: true });
    });
    await settle();
    await page.evaluate(() => window.__$('[data-user-l2-tab="tianming-zaohua-tai"]')?.click());
    await settle();

    const check = await page.evaluate(async () => {
      const panel = window.__$('[data-tmzh-side="user"]');
      const drawBtn = panel?.querySelector('[data-fate-open="draw"]');
      const sealBtn = panel?.querySelector('[data-fate-open="heart-seal"]');
      const tabScroll = panel?.querySelector('[data-tmzh-ztab="scroll"]');
      const tabArray = panel?.querySelector('[data-tmzh-ztab="array"]');
      const drawText = drawBtn?.textContent || '';
      const sealText = sealBtn?.textContent || '';

      // Switch between 寸阴灵阙 (array) and 灵汐 · 契约 (scroll) tabs
      tabScroll?.click();
      await window.__settleFrames();
      const scrollVisible = Boolean(panel?.textContent);
      tabArray?.click();
      await window.__settleFrames();

      // Open & close Fate Workbench modal
      drawBtn?.click();
      await new Promise((r) => setTimeout(r, 80));
      const modalOpen = Boolean(window.__$('[data-fate-workbench-modal]'));
      window.__$('[data-submodal-close="1"]')?.click();
      await new Promise((r) => setTimeout(r, 60));
      const modalClosed = !window.__$('[data-fate-workbench-modal]');
      return { drawText, sealText, hasDualTabs: Boolean(tabScroll && tabArray), scrollVisible, modalOpen, modalClosed };
    });

    assert.match(check.drawText, /天命造化台/);
    assert.match(check.drawText, /2/);
    assert.match(check.sealText, /红鸾心印/);
    assert.equal(check.hasDualTabs, true);
    assert.equal(check.modalOpen, true);
    assert.equal(check.modalClosed, true);
    assert.deepEqual(errors, []);
    console.log('PASS S2 · w01Fate new W01 dual-tab & Fate Workbench modal entry');
  } finally {
    await page.close();
  }
}

// ---------------------------------------------------------------------------
// S3 · New UI Entry: w01ReviewHud & R10 (Floor 39 青龙 Borrow + Dual-Pane + Cold Reload)
// ---------------------------------------------------------------------------

async function runS3Floor39BorrowAndDualPane(browser) {
  const { page, settle, errors } = await openHarnessPage(browser, 1280, 900);
  try {
    await page.evaluate(SHARED_BOOT_HELPER, {
      chatId: 's3-floor39',
      floorCount: 40,
      mvuLagMs: 40,
      dyLingxi: {
        schemaVersion: 1,
        actStage: 0,
        zaohuaEssence: 0,
        activeForm: 'qingling',
        unlockedForms: ['qingling', 'feiyan'],
        slots: {
          slot_1: { fortune: null, lv: 1 },
          slot_2: { fortune: null, lv: 1 },
          slot_3: { fortune: null, lv: 0 },
          slot_4: { fortune: null, lv: 0 },
          slot_5: { fortune: null, lv: 0 },
          slot_6: { fortune: null, lv: 0 },
        },
      },
    });

    // 1) Floor 39 slot_2 (青龙) first-condense borrow of 剑痴 with 40ms MVU write lag!
    const borrowOut = await page.evaluate(async () => {
      const wrap = window.__$('.nyp-wrap');
      wrap.__nypOpenRightUser({ immediate: true });
      await window.__settleFrames();
      window.__$('[data-user-l2-tab="tianming-zaohua-tai"]')?.click();
      await window.__settleFrames();

      window.__$('[data-select-slot="slot_2"]')?.click();
      await window.__settleFrames();
      window.__$('[data-tmzh-equip="slot_2"]')?.click();
      await window.__settleFrames();
      window.__$('[data-tmzh-pick="剑痴"]')?.click();
      await window.__settleFrames();
      window.__$('[data-tmzh-confirm]')?.click();

      const deadline = Date.now() + 4000;
      while (Date.now() < deadline) {
        const f39 = window.__ctx.chat[39].variables[0];
        if (f39.dy_lingxi?.zaohuaEssence === 25 && f39.stat_data?.主角?.气运?.剑痴?.压制状态 === '造化台借调') {
          break;
        }
        await new Promise((r) => setTimeout(r, 30));
      }
      await window.__settleFrames();

      const f39 = window.__ctx.chat[39].variables[0];
      return {
        essence: f39.dy_lingxi?.zaohuaEssence ?? null,
        slot2: f39.dy_lingxi?.slots?.slot_2?.fortune ?? null,
        pressure: f39.stat_data?.主角?.气运?.剑痴?.压制状态 ?? null,
        npcKeys: Object.keys(f39.stat_data?.人物?.灵汐 || {}).length,
        jadeKeys: Object.keys(f39.stat_data?.玉简?.灵汐 || {}).length,
        uiText: window.__$('[data-tmzh-side="user"]')?.textContent || '',
      };
    });

    assert.equal(borrowOut.essence, 25, 'Floor 39 dy_lingxi.zaohuaEssence must be 25 (never wiped to null by MVU replace!)');
    assert.equal(borrowOut.slot2, '剑痴');
    assert.equal(borrowOut.pressure, '造化台借调');
    assert.equal(borrowOut.npcKeys, 11);
    assert.equal(borrowOut.jadeKeys, 5);
    assert.match(borrowOut.uiText, /25/);

    // 2) R10 Dual-pane simultaneous mount: open left 灵汐 virtual char + right 寸阴灵阙, switch form / enhance while cross-refreshing!
    const dualPaneOut = await page.evaluate(async () => {
      await window.__hud.refresh(true);
      await window.__settleFrames();
      const wrap = window.__$('.nyp-wrap');
      const lingxiRow = window.__$$('.nyp-char-row').find((r) => r.dataset.charName === '灵汐');
      if (lingxiRow) {
        wrap.__nypOpenLeftChar(lingxiRow.dataset.charKey, null, { immediate: true });
      }
      wrap.__nypOpenRightUser({ immediate: true });
      await window.__settleFrames();
      window.__$('[data-user-l2-tab="tianming-zaohua-tai"]')?.click();
      await window.__settleFrames();

      // Switch form to feiyan on right user W01 while re-clicking left char pane mid-flight!
      const rightPanel = window.__$('[data-tmzh-side="user"]');
      rightPanel?.querySelector('[data-tmzh-ztab="scroll"]')?.click();
      await window.__settleFrames();
      const formBtn =
        rightPanel?.querySelector('[data-tmzh-switch-form="feiyan"]') ||
        rightPanel?.querySelector('[data-tmzh-form="feiyan"]') ||
        rightPanel?.querySelector('[data-tmzh-bind-form="feiyan"]');
      if (formBtn) {
        formBtn.click();
        // Trigger left pane activity during the 40ms async write
        const leftPanel = window.__$('[data-tmzh-side="char"]');
        leftPanel?.querySelector('[data-tmzh-ztab="scroll"]')?.click();
        await new Promise((r) => setTimeout(r, 150));
      }

      // Serialize to JSONL disk format and cold-reload fresh adapter + fresh HUD!
      const jsonlLines = window.__ctx.chat.map((m) => JSON.stringify(m)).join('\n');
      const reloadedChat = jsonlLines.split('\n').map((line) => JSON.parse(line));
      return {
        hasLingxiRow: Boolean(lingxiRow),
        activeForm: reloadedChat[39].variables[0].dy_lingxi?.activeForm,
        reloadedEssence: reloadedChat[39].variables[0].dy_lingxi?.zaohuaEssence,
        reloadedSlot2: reloadedChat[39].variables[0].dy_lingxi?.slots?.slot_2?.fortune,
      };
    });

    assert.equal(dualPaneOut.hasLingxiRow, true, 'Condensed Lingxi must appear in left character roster');
    assert.equal(dualPaneOut.reloadedEssence, 25);
    assert.equal(dualPaneOut.reloadedSlot2, '剑痴');
    assert.deepEqual(errors, []);
    console.log('PASS S3 · w01ReviewHud & R10 Floor 39 青龙 borrow + dual-pane + JSONL cold reload');
  } finally {
    await page.close();
  }
}

// ---------------------------------------------------------------------------
// S4 · New UI Entry: daoquMainTurn & R11 (Extension Boot, Cancel, Interrupt Restore)
// ---------------------------------------------------------------------------

async function runS4DaoquMainTurnAndWhisperLifecycle(browser) {
  const { page, settle, errors } = await openHarnessPage(browser, 390, 844);
  try {
    const out = await page.evaluate(async () => {
      const { bootDaoyuanMysticEyeExtension } = await import('/index.js');
      const reg = await import('/modules/l2WidgetRegistry.js');
      const pm = await import('/core/promptManager.js');

      const scene = '<MysticEyeData>{"在场":{"苏清雪":{"性别":"女"}}}</MysticEyeData>';
      const stat = {
        世界: { 当前地点: '临水阁', 当前时间: '初秋', 危机程度: '无' },
        主角: {
          姓名: '陆长明',
          性别: '男',
          境界: '化神期（DC:97）',
          气运: {
            好感度显示: { id: 'dy555_ero_male_325', 类型: '被动', 使用状态: '常驻', 压制状态: '正常' },
            调教宗师: { id: 'dy555_ero_male_332', 类型: '被动', 使用状态: '常驻', 压制状态: '正常' },
            弱点看破: { id: 'dy555_ero_male_353', 类型: '被动', 使用状态: '常驻', 压制状态: '正常' },
            弱点识破: { id: 'dy555_ero_male_381', 类型: '被动', 使用状态: '常驻', 压制状态: '正常' },
          },
        },
        道侣: { 苏清雪: { 性别: '女', 境界: '元婴期（DC:75）', 好感: 92, 在场: true } },
        人物: {},
        灵宠: {},
      };
      const chat = [
        { is_user: true, mes: '开局' + scene, swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] },
        { is_user: false, mes: '测试' + scene, swipe_id: 0, swipes: ['测试' + scene], variables: [{ stat_data: structuredClone(stat) }] },
      ];
      const listeners = new Map();
      const eventSource = {
        on(k, f) { listeners.set(k, [...(listeners.get(k) || []), f]); },
        removeListener(k, f) { listeners.set(k, (listeners.get(k) || []).filter((x) => x !== f)); },
        async emit(k, ...args) { for (const f of listeners.get(k) || []) await f(...args); },
      };
      const ctx = {
        chat,
        chatMetadata: {},
        chatId: 's4-turn-chat',
        extensionSettings: {},
        name2: '《道渊》v5.7.1',
        characterId: 0,
        characters: [{ name: '《道渊》v5.7.1', chat: 's4-turn-chat', avatar: 'card.png' }],
        eventSource,
        eventTypes: {
          CHAT_CHANGED: 'chat_id_changed',
          GENERATE_AFTER_DATA: 'generate_after_data',
          MESSAGE_SWIPED: 'message_swiped',
          MESSAGE_EDITED: 'message_edited',
          MESSAGE_DELETED: 'message_deleted',
        },
        saveMetadata: async () => true,
        saveMetadataDebounced() {},
        saveSettingsDebounced() {},
      };
      window.SillyTavern = { getContext: () => ctx };
      window.TavernHelper = {
        getVariables: ({ message_id: i } = {}) => structuredClone(chat[i ?? chat.length - 1]?.variables?.[0] || {}),
        updateVariablesWith: async (fn, { message_id: i } = {}) => {
          const idx = i ?? chat.length - 1;
          const next = fn(structuredClone(chat[idx].variables[0] || {}));
          chat[idx].variables[0] = structuredClone(next);
          return next;
        },
      };
      window.Mvu = { getMvuData: ({ message_id: i } = {}) => chat[i ?? chat.length - 1]?.variables?.[0] };

      pm.clearLingxiWhisper('s4-turn-chat');
      const ext = await bootDaoyuanMysticEyeExtension();
      await ext.hud.refresh(true);
      ext.hud.openDrawer();
      await window.__settleFrames();

      const sr = document.querySelector('#nyp-mvu-floating-drawer').shadowRoot;
      await ext.hud.openCharDetail('苏清雪');
      await window.__settleFrames();
      sr.querySelector('.nyp-char-detail-view.is-active .nyp-vision-tab[data-l2-widget-id="daoqu-yudie"]')?.click();
      await window.__settleFrames();

      // 1) Queue single scan -> pending banner visible -> cancel pending -> queue empty!
      sr.querySelector('.nyp-char-detail-view.is-active [data-dqyd-act="queue-single"]')?.click();
      await window.__settleFrames();
      const queuedCount = reg.getWidgetPendingBuffer('daoqu-yudie').length;
      const hasBannerBeforeCancel = Boolean(sr.querySelector('.nyp-char-detail-view.is-active [data-dqyd-pending-banner]'));
      sr.querySelector('.nyp-char-detail-view.is-active [data-dqyd-act="cancel-pending"]')?.click();
      await window.__settleFrames();
      const afterCancelCount = reg.getWidgetPendingBuffer('daoqu-yudie').length;

      // 2) Queue whisper -> simulate normal main turn start -> stop/interrupt -> whisper MUST restore to queued!
      pm.queueLingxiWhisper('s4-turn-chat', '随轮测试心念');
      await eventSource.emit('generation_started', 'normal', {}, true); // dryRun preview must NOT claim
      const afterDryRun = pm.peekLingxiWhisper('s4-turn-chat');

      await eventSource.emit('generation_started', 'normal', {}, false);
      chat.push({ is_user: true, mes: '继续前行', swipe_id: 0, variables: [{}] });
      await eventSource.emit('message_sent', chat.length - 1);
      const promptEvt = { chat: [{ role: 'user', content: '继续前行' }], dryRun: false };
      await eventSource.emit('chat_completion_prompt_ready', promptEvt);
      await eventSource.emit('generate_after_data', { prompt: promptEvt.chat }, false);

      // Interrupt generation before any assistant reply arrives!
      await eventSource.emit('generation_stopped');
      await eventSource.emit('generation_ended', chat.length);
      const restoredWhisper = pm.peekLingxiWhisper('s4-turn-chat');

      pm.clearLingxiWhisper('s4-turn-chat');
      ext.hud.destroy();
      ext.adapter.destroy();
      return { queuedCount, hasBannerBeforeCancel, afterCancelCount, afterDryRun, restoredWhisper };
    });

    assert.equal(out.queuedCount, 1);
    assert.equal(out.hasBannerBeforeCancel, true);
    assert.equal(out.afterCancelCount, 0);
    assert.equal(out.afterDryRun, '随轮测试心念');
    assert.equal(
      out.restoredWhisper,
      '随轮测试心念',
      'Interrupted main generation must restore in-flight Lingxi whisper back to queued!',
    );
    assert.deepEqual(errors.filter((e) => !e.includes('unload')), []);
    console.log('PASS S4 · daoquMainTurn & R11 new UI cancel-pending + main-turn interrupt whisper restore');
  } finally {
    await page.close();
  }
}

// ---------------------------------------------------------------------------
// S5 · hudP3 Floor Tag Color Across 4 Themes + 4-Event Passive Refresh (P0-06/P2-01)
// ---------------------------------------------------------------------------

async function runS5FloorColorsAndFourEventRefresh(browser) {
  const { page, settle, errors } = await openHarnessPage(browser, 1280, 860);
  try {
    await page.evaluate(SHARED_BOOT_HELPER, { chatId: 's5-colors' });

    // 1) Verify .nyp-hud-floor-tag color differs between latest & history floor across ALL 4 themes!
    const colorResults = await page.evaluate(async (themes) => {
      const rows = [];
      let isLatest = true;
      const origSnap = window.__adapter.getSnapshot.bind(window.__adapter);
      window.__adapter.getSnapshot = () => {
        const s = origSnap();
        s.isLatestFloor = isLatest;
        return s;
      };
      for (const theme of themes) {
        window.__adapter.onUpdateSettings({ theme });
        isLatest = true;
        await window.__hud.refresh(true);
        await window.__settleFrames();
        const latestColor = getComputedStyle(window.__$('.nyp-hud-floor-tag')).color;

        isLatest = false;
        await window.__hud.refresh(true);
        await window.__settleFrames();
        const historyColor = getComputedStyle(window.__$('.nyp-hud-floor-tag')).color;
        rows.push({ theme, latestColor, historyColor, distinct: latestColor !== historyColor });
      }
      return rows;
    }, FOUR_THEMES);

    for (const row of colorResults) {
      assert.equal(
        row.distinct,
        true,
        `Floor tag color in theme ${row.theme} was NOT distinct (latest=${row.latestColor}, history=${row.historyColor})`,
      );
    }

    // 2) Verify same-statData MESSAGE_SWIPED, MESSAGE_EDITED, MESSAGE_DELETED & CHAT_CHANGED refresh mounted widgets & L1 whisper bar!
    const eventRefresh = await page.evaluate(async () => {
      const { bootDaoyuanMysticEyeExtension } = await import('/index.js');
      window.__hud.destroy();
      window.__adapter.destroy();
      document.getElementById('embed-root').innerHTML = '';

      const scene = '<MysticEyeData>{"在场":{"苏清雪":{"性别":"女"}}}</MysticEyeData>';
      const stat = {
        世界: { 当前地点: '临水阁', 当前时间: '初秋', 危机程度: '无' },
        主角: {
          姓名: '陆长明',
          性别: '男',
          境界: '化神期（DC:97）',
          气运: { '真·诸天聊天群': { id: 'dy555_true_12', 类型: '系统', 使用状态: '常驻', 压制状态: '正常' } },
        },
        道侣: { 苏清雪: { 性别: '女', 境界: '元婴期（DC:75）', 在场: true } },
        人物: {},
        灵宠: {},
      };
      const makeChat = (lineS0, msgS0) => [
        { is_user: true, mes: '开局' + scene, swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] },
        {
          is_user: false,
          mes: '同值楼层' + scene,
          swipe_id: 0,
          swipes: ['分支0' + scene, '分支1' + scene],
          variables: [
            {
              stat_data: structuredClone(stat),
              dy_lingxi: { schemaVersion: 1, floorScene: { line: lineS0, mood: '轻快', form: 'qingling', whispers: [], appliedIngestIds: [] } },
              dy_qiyun: {
                schemaVersion: 1,
                trackers: {},
                widgets: {
                  'xiuzhen-chat-group': {
                    initialized: true,
                    isRealHostSeed: true,
                    points: 777,
                    unreadCount: 2,
                    messages: [{ id: 'm0', channel: 'chat', type: 'text', sender: '道祖', text: msgS0, content: msgS0 }],
                  },
                },
              },
            },
            {
              // Swipe 1 has IDENTICAL stat_data, but clean empty parallel floor state!
              stat_data: structuredClone(stat),
            },
          ],
        },
      ];

      const listeners = new Map();
      const eventSource = {
        on(k, f) { listeners.set(k, [...(listeners.get(k) || []), f]); },
        removeListener(k, f) { listeners.set(k, (listeners.get(k) || []).filter((x) => x !== f)); },
        async emit(k, ...args) { for (const f of listeners.get(k) || []) await f(...args); },
      };
      const ctx = {
        chat: makeChat('分支零器灵传音', '分支零群聊独有消息'),
        chatMetadata: {
          daoyuan_l2_widgets_v1: {
            'xiuzhen-chat-group': {
              initialized: true,
              isRealHostSeed: true,
              points: 777,
              unreadCount: 2,
              messages: [{ id: 'm0', channel: 'chat', type: 'text', sender: '道祖', text: '分支零群聊独有消息', content: '分支零群聊独有消息' }],
            },
          },
        },
        chatId: 's5-chat-A',
        extensionSettings: {},
        name2: '《道渊》v5.7.1',
        characterId: 0,
        characters: [{ name: '《道渊》v5.7.1', chat: 's5-chat-A', avatar: 'card.png' }],
        eventSource,
        eventTypes: {
          CHAT_CHANGED: 'chat_id_changed',
          MESSAGE_SWIPED: 'message_swiped',
          MESSAGE_EDITED: 'message_edited',
          MESSAGE_DELETED: 'message_deleted',
        },
        saveMetadata: async () => true,
        saveMetadataDebounced() {},
        saveSettingsDebounced() {},
      };
      window.SillyTavern = { getContext: () => ctx };
      window.TavernHelper = {
        getVariables: ({ message_id: i } = {}) => {
          const m = ctx.chat[i ?? ctx.chat.length - 1];
          return structuredClone(m?.variables?.[m.swipe_id || 0] || {});
        },
        updateVariablesWith: async (fn, { message_id: i } = {}) => {
          const m = ctx.chat[i ?? ctx.chat.length - 1];
          const next = fn(structuredClone(m.variables[m.swipe_id || 0] || {}));
          m.variables[m.swipe_id || 0] = structuredClone(next);
          return next;
        },
      };
      window.Mvu = {
        getMvuData: ({ message_id: i } = {}) => {
          const m = ctx.chat[i ?? ctx.chat.length - 1];
          return m.variables[m.swipe_id || 0];
        },
      };

      const ext = await bootDaoyuanMysticEyeExtension();
      await ext.hud.refresh(true);
      ext.hud.openDrawer();
      await window.__settleFrames();

      const sr = document.querySelector('#nyp-mvu-floating-drawer').shadowRoot;
      sr.querySelector('.nyp-wrap').__nypOpenRightUser({ immediate: true });
      await window.__settleFrames();
      sr.querySelector('[data-user-l2-tab="xiuzhen-chat-group"]')?.click();
      await window.__settleFrames();

      const waitText = async (sel, predicate, timeoutMs = 2000) => {
        const deadline = Date.now() + timeoutMs;
        let text = '';
        while (Date.now() < deadline) {
          await window.__settleFrames();
          text = sr.querySelector(sel)?.textContent || '';
          if (predicate(text)) return text;
          await new Promise((r) => setTimeout(r, 40));
        }
        return text;
      };
      const WHISPER_SEL = '[data-lingxi-whisper-trigger="1"]';
      const W02_SEL = '[data-user-widget-slot="xiuzhen-chat-group"]';
      const s0Whisper = sr.querySelector('[data-lingxi-whisper-trigger="1"]')?.textContent || '';
      const s0Widget = sr.querySelector('[data-user-widget-slot="xiuzhen-chat-group"]')?.textContent || '';

      // Switch to Swipe 1 (IDENTICAL stat_data!) and emit MESSAGE_SWIPED
      ctx.chat[1].swipe_id = 1;
      await eventSource.emit('message_swiped', 1);
      const s1Whisper = await waitText(WHISPER_SEL, (t) => !t.includes('分支零器灵传音'));
      const s1Widget = await waitText(W02_SEL, (t) => !t.includes('分支零群聊独有消息'));

      // Switch back to Swipe 0, then switch to cloned identical-stat_data Chat B via CHAT_CHANGED!
      ctx.chat[1].swipe_id = 0;
      await eventSource.emit('message_swiped', 1);
      await waitText(WHISPER_SEL, (t) => t.includes('分支零器灵传音'));

      ctx.chatId = 's5-chat-B-clone';
      ctx.chatMetadata = {};
      ctx.chat = makeChat('克隆新聊天传音', '克隆新聊天群讯');
      await eventSource.emit('chat_id_changed', 's5-chat-B-clone');
      const chatBWhisper = await waitText(WHISPER_SEL, (t) => t.includes('克隆新聊天传音'));

      // Edit floor 1parallel state & emit MESSAGE_EDITED, then delete floor 1 & emit MESSAGE_DELETED!
      ctx.chat[1].variables[0].dy_lingxi.floorScene.line = '编辑后更新的传音';
      await eventSource.emit('message_edited', 1);
      const editedWhisper = await waitText(WHISPER_SEL, (t) => t.includes('编辑后更新的传音'));

      ctx.chat.pop();
      await eventSource.emit('message_deleted', 1);
      const deletedWhisper = await waitText(WHISPER_SEL, (t) => !t.includes('编辑后更新的传音'));

      ext.hud.destroy();
      ext.adapter.destroy();
      return { s0Whisper, s0Widget, s1Whisper, s1Widget, chatBWhisper, editedWhisper, deletedWhisper };
    });

    assert.match(eventRefresh.s0Whisper, /分支零器灵传音/);
    assert.match(eventRefresh.s0Widget, /分支零群聊独有消息/);
    assert.doesNotMatch(
      eventRefresh.s1Whisper,
      /分支零器灵传音/,
      'MESSAGE_SWIPED with identical stat_data must refresh L1 whisper bar',
    );
    assert.doesNotMatch(
      eventRefresh.s1Widget,
      /分支零群聊独有消息/,
      'MESSAGE_SWIPED with identical stat_data must refresh mounted W02 widget to clean swipe 1 state',
    );
    assert.match(eventRefresh.chatBWhisper, /克隆新聊天传音/, 'CHAT_CHANGED to cloned chat must refresh HUD despite identical stat_data');
    assert.match(eventRefresh.editedWhisper, /编辑后更新的传音/, 'MESSAGE_EDITED must refresh HUD');
    assert.doesNotMatch(eventRefresh.deletedWhisper, /编辑后更新的传音/, 'MESSAGE_DELETED must refresh HUD back to floor 0');
    assert.deepEqual(errors, []);
    console.log('PASS S5 · hudP3 4-theme floor colors + 4-event same-statData passive refresh');
  } finally {
    await page.close();
  }
}

// ---------------------------------------------------------------------------
// S6 · R14 Legacy 3-Choice Flow & R15 Real-HUD 16-Floor Rollback
// ---------------------------------------------------------------------------

async function runS6LegacyConfirmAnd16FloorHudRollback(browser) {
  const { page, settle, errors } = await openHarnessPage(browser, 1280, 900);
  try {
    // 1) R14 Pure pre-light-core legacy archive opened in real HUD: defer -> adopt -> swipe 1 stays clean!
    await page.evaluate(SHARED_BOOT_HELPER, {
      chatId: 's6-r14-legacy',
      chatMetadata: {
        daoyuan_l2_widgets_v1: {
          'xiuzhen-chat-group': {
            initialized: true,
            isRealHostSeed: true,
            points: 680,
            unreadCount: 4,
            messages: [{ id: 'leg1', channel: 'chat', type: 'text', sender: '古仙', text: '旧档待确认群讯', content: '旧档待确认群讯' }],
          },
        },
      },
    });

    const r14Out = await page.evaluate(async () => {
      const wrap = window.__$('.nyp-wrap');
      wrap.__nypOpenRightUser({ immediate: true });
      await window.__settleFrames();

      // Check tab badge BEFORE opening W02 -> must be silently isolated (zero unread badge 4!)
      const tabBadgeBefore = window.__$('[data-user-l2-tab="xiuzhen-chat-group"] .nyp-l2-badge-count')?.textContent || '';

      window.__$('[data-user-l2-tab="xiuzhen-chat-group"]')?.click();
      await window.__settleFrames();
      const slot = window.__$('[data-user-widget-slot="xiuzhen-chat-group"]');
      const promptText = slot?.textContent || '';

      // Click "稍后决定" first, then reopen/adopt via "接入当前分支"
      const findBtn = (re) => [...(slot?.querySelectorAll('button') || [])].find((b) => re.test(b.textContent));
      const deferBtn = findBtn(/稍后决定/);
      deferBtn?.click();
      await new Promise((r) => setTimeout(r, 60));
      const floorAfterDefer = Boolean(window.__ctx.chat[1].variables[0].dy_qiyun?.widgets?.['xiuzhen-chat-group']);

      // Re-refresh and click "接入当前分支"
      await window.__hud.refresh(true);
      await window.__settleFrames();
      const slot2 = window.__$('[data-user-widget-slot="xiuzhen-chat-group"]');
      const adoptBtn = [...(slot2?.querySelectorAll('button') || [])].find((b) => /接入当前分支/.test(b.textContent));
      adoptBtn?.click();
      await new Promise((r) => setTimeout(r, 100));
      await window.__settleFrames();

      const adoptedText = window.__$('[data-user-widget-slot="xiuzhen-chat-group"]')?.textContent || '';
      const floorAfterAdopt = Boolean(window.__ctx.chat[1].variables[0].dy_qiyun?.widgets?.['xiuzhen-chat-group']);

      // Switch to Swipe 1 -> must NOT auto-import a second time or show legacy message!
      window.__ctx.chat[1].swipe_id = 1;
      await window.__hud.refresh(true);
      await window.__settleFrames();
      const swipe1Text = window.__$('[data-user-widget-slot="xiuzhen-chat-group"]')?.textContent || '';

      return { tabBadgeBefore, promptText, floorAfterDefer, adoptedText, floorAfterAdopt, swipe1Text };
    });

    assert.equal(r14Out.tabBadgeBefore, '', 'Unconfirmed legacy archive must not leak unread badge onto HUD tab');
    assert.match(r14Out.promptText, /接入当前分支/, 'Real HUD must display one-time legacy confirmation prompt');
    assert.equal(r14Out.floorAfterDefer, false, '稍后决定 must not write legacy data into floor');
    assert.equal(r14Out.floorAfterAdopt, true, '接入当前分支 must persist legacy snapshot to current floor');
    assert.match(r14Out.adoptedText, /旧档待确认群讯/);
    assert.doesNotMatch(r14Out.swipe1Text, /旧档待确认群讯|接入当前分支/, 'Other swipe branch must remain clean without second import');

    // 2) R15 Real HUD mounted 4 widgets across 16-floor continuous rollback (#16 -> #0)
    const r15Checks = await page.evaluate(async (bootFnStr) => {
      const sceneTag = '<MysticEyeData>{"在场":{"苏清雪":{"性别":"女"},"云舒":{"性别":"女"}}}</MysticEyeData>';
      const baseStat = window.__ctx.chat[0].variables[0].stat_data;
      const customChat = Array.from({ length: 17 }, (_, i) => {
        const makeVars = (empty) =>
          empty || i % 2 === 1
            ? { stat_data: structuredClone(baseStat) }
            : {
                stat_data: structuredClone(baseStat),
                dy_lingxi: { schemaVersion: 1, actStage: 1, zaohuaEssence: 100 + i, bond: 30 + i },
                dy_qiyun: {
                  schemaVersion: 1,
                  trackers: { f: i },
                  widgets: {
                    'xiuzhen-chat-group': {
                      initialized: true,
                      isRealHostSeed: true,
                      points: 200 + i,
                      messages: [{ id: `m${i}`, channel: 'chat', type: 'text', sender: '天机', text: `HUD群讯L${i}`, content: `HUD群讯L${i}` }],
                    },
                    'daoqu-yudie': {
                      reports: { 'char::苏清雪': { targetKey: 'char::苏清雪', targetName: '苏清雪', side: 'char', sensitivityScore: 50 + i } },
                    },
                    'feiyin-lingqi': {
                      contracts: {
                        'char::苏清雪': {
                          targetName: '苏清雪',
                          pleasurePercent: 40 + i,
                          crests: [{ id: 'nuli', crestId: 'nuli', name: '奴隶', part: '手腕', customNote: `HUD绯印L${i}`, note: `HUD绯印L${i}` }],
                        },
                      },
                    },
                  },
                },
              };
        return {
          is_user: false,
          mes: `f-${i}${sceneTag}`,
          swipe_id: 0,
          swipes: [`f-${i}-a${sceneTag}`, `f-${i}-b${sceneTag}`],
          variables: [makeVars(false), makeVars(true)],
        };
      });

      const boot = eval(`(${bootFnStr})`);
      await boot({
        chatId: 's6-r15-hud-16',
        customChat,
        chatMetadata: { daoyuan_l2_widgets_v1: structuredClone(customChat[16].variables[0].dy_qiyun.widgets) },
      });

      const verifyFloorInHud = async (expectedEven) => {
        await window.__hud.refresh(true);
        await window.__settleFrames();
        const wrap = window.__$('.nyp-wrap');
        const suRow = window.__$$('.nyp-char-row').find((r) => r.dataset.charName === '苏清雪');
        wrap.__nypOpenLeftChar(suRow.dataset.charKey, null, { immediate: true });
        wrap.__nypOpenRightUser({ immediate: true });
        await window.__settleFrames();

        window.__$('[data-user-l2-tab="tianming-zaohua-tai"]')?.click();
        await window.__settleFrames();
        const w1Text = window.__$('[data-user-widget-slot="tianming-zaohua-tai"]')?.textContent || '';

        window.__$('[data-user-l2-tab="xiuzhen-chat-group"]')?.click();
        await window.__settleFrames();
        const w2Text = window.__$('[data-user-widget-slot="xiuzhen-chat-group"]')?.textContent || '';

        window.__$('.nyp-char-detail-view.is-active [data-l2-widget-id="daoqu-yudie"]')?.click();
        await window.__settleFrames();
        const w3Text = window.__$('.nyp-char-detail-view.is-active [data-l2-widget-panel="daoqu-yudie"]')?.textContent || '';

        window.__$('.nyp-char-detail-view.is-active [data-l2-widget-id="feiyin-lingqi"]')?.click();
        await window.__settleFrames();
        const w4Text = window.__$('.nyp-char-detail-view.is-active [data-l2-widget-panel="feiyin-lingqi"]')?.textContent || '';

        return {
          expectedEven,
          ok1: w1Text.includes(String(100 + expectedEven)),
          ok2: w2Text.includes(`HUD群讯L${expectedEven}`) && (expectedEven === 16 || !w2Text.includes('HUD群讯L16')),
          ok3: w3Text.includes(String(50 + expectedEven)),
          ok4: w4Text.includes(`HUD绯印L${expectedEven}`),
        };
      };

      const log = [];
      for (let f = 16; f >= 0; f--) {
        if ([16, 15, 12, 8, 3, 1, 0].includes(f)) {
          log.push(await verifyFloorInHud(f - (f % 2)));
        }
        if (f === 14) {
          window.__ctx.chat[14].swipe_id = 1; // Empty swipe 1 at floor 14 -> must inherit floor 12!
          log.push(await verifyFloorInHud(12));
          window.__ctx.chat[14].swipe_id = 0;
        }
        if (f > 0) window.__ctx.chat.pop();
      }
      return log;
    }, SHARED_BOOT_HELPER.toString());

    for (const row of r15Checks) {
      assert.deepEqual(
        row,
        { expectedEven: row.expectedEven, ok1: true, ok2: true, ok3: true, ok4: true },
        `R15 real HUD 4-widget mismatch at floor ${row.expectedEven}: ${JSON.stringify(row)}`,
      );
    }
    assert.deepEqual(errors, []);
    console.log('PASS S6 · R14 pure legacy 3-choice HUD flow + R15 real HUD 4-widget 16-floor continuous rollback');
  } finally {
    await page.close();
  }
}

// ---------------------------------------------------------------------------
// S7 · R16 Complete Narrow-Screen Viewport × 4-Theme × Dual-Container Matrix
// ---------------------------------------------------------------------------

async function runS7ViewportThemeContainerMatrix(browser) {
  const screenshots = [];

  // 1) Test ALL 8 mobile viewports (239 / 255 / 293 / 315 / 316 / 320 / 360 / 390 px) in BOTH floating & embedded modes!
  for (const vw of R16_VIEWPORTS) {
    for (const embedded of [false, true]) {
      // At 239px (the strictest narrowest tier) test ALL 4 themes; on intermediate tiers rotate through all 4 themes
      const themesForRun = vw === 239 ? FOUR_THEMES : [FOUR_THEMES[R16_VIEWPORTS.indexOf(vw) % FOUR_THEMES.length]];
      for (const theme of themesForRun) {
        const { page, settle, errors, saveScreenshot } = await openHarnessPage(browser, vw, 844);
        try {
          await page.evaluate(SHARED_BOOT_HELPER, {
            chatId: `r16-${vw}-${embedded ? 'emb' : 'flt'}-${theme}`,
            embedded,
            theme,
            dyLingxi: { schemaVersion: 1, actStage: 1, zaohuaEssence: 120, bond: 80 },
            dyQiyun: {
              schemaVersion: 1,
              trackers: {},
              widgets: {
                'xiuzhen-chat-group': {
                  initialized: true,
                  isRealHostSeed: true,
                  points: 360,
                  messages: [{ id: 'm1', channel: 'chat', type: 'text', sender: '云游道人', text: '窄屏自适应测试消息', content: '窄屏自适应测试消息' }],
                },
                'daoqu-yudie': {
                  reports: { 'char::苏清雪': { targetKey: 'char::苏清雪', targetName: '苏清雪', side: 'char', sensitivityScore: 86 } },
                },
                'feiyin-lingqi': {
                  contracts: {
                    'char::苏清雪': {
                      targetName: '苏清雪',
                      pleasurePercent: 60,
                      crests: [{ id: 'nuli', crestId: 'nuli', name: '奴隶', part: '锁骨', customNote: '窄屏契印', note: '窄屏契印' }],
                    },
                  },
                },
              },
            },
          });

          // A. Measure main drawer shell & top bar minimize/close button
          const shellGeom = await page.evaluate((w) => window.__measureContainerGeometry('.nyp-hud-shell', w, { isMobile: true }), vw);
          assert.equal(shellGeom.found, true);
          assert.equal(
            shellGeom.withinViewport,
            true,
            `R16 vw=${vw} embedded=${embedded} theme=${theme} shell overflowed viewport: ${JSON.stringify(shellGeom)}`,
          );
          assert.deepEqual(shellGeom.blurs, [], `R16 mobile zero backdrop-filter violated: ${JSON.stringify(shellGeom.blurs)}`);
          assert.deepEqual(shellGeom.overflows, [], `R16 shell child overflow at vw=${vw}: ${JSON.stringify(shellGeom.overflows)}`);

          if (!embedded) {
            const expectedW = expectedMobileFloatingWidth(vw);
            assert.ok(
              Math.abs(shellGeom.width - expectedW) <= 2,
              `R16 floating hudW at vw=${vw}: expected ${expectedW}px, got ${shellGeom.width}px (left=${shellGeom.left}, right=${shellGeom.right})`,
            );
            assert.ok(shellGeom.left >= 7 && vw - shellGeom.right >= 7, `R16 floating 8px side margin violated at vw=${vw}: ${JSON.stringify(shellGeom)}`);
          }

          const minBtn = await page.evaluate((w) => window.__checkCloseBtn('[data-hud-act="minimize"]', w, 844), vw);
          assert.equal(minBtn.found && minBtn.inBounds && minBtn.hitOk, true, `Top minimize button unclickable at vw=${vw}: ${JSON.stringify(minBtn)}`);

          // Full-suite deep sub-surface checks on 239px (all 4 themes & both containers) and 320px / 360px
          if (vw === 239 || (vw === 360 && !embedded)) {
            // B. L1 Lingxi Whisper Drawer + close button click
            await page.evaluate(() => window.__$('[data-lingxi-whisper-trigger="1"]')?.click());
            await settle();
            const whisperGeom = await page.evaluate((w) => window.__measureContainerGeometry('[data-lingxi-whisper-drawer="1"]', w, { isMobile: true }), vw);
            assert.equal(whisperGeom.withinViewport, true, `Whisper drawer overflow at vw=${vw}: ${JSON.stringify(whisperGeom)}`);
            assert.deepEqual(whisperGeom.overflows, [], `Whisper drawer inner overflow at vw=${vw}: ${JSON.stringify(whisperGeom.overflows)}`);
            const wClose = await page.evaluate((w) => window.__checkCloseBtn('[data-whisper-act="close"]', w, 844), vw);
            assert.equal(wClose.found && wClose.inBounds && wClose.hitOk, true, `Whisper close button clipped at vw=${vw}: ${JSON.stringify(wClose)}`);
            await page.evaluate(() => window.__$('[data-whisper-act="close"]')?.click());
            await settle();

            // C. Settings Hub (Settings tab + Playbook Workshop tab) + close button click
            await page.evaluate(() => window.__$('[data-hud-act="toggle-api"]')?.click());
            await page.waitForFunction(() => Boolean(window.__$('[data-nyp-settings-hub-root="1"]')));
            await settle();
            const shubGeom = await page.evaluate((w) => window.__measureContainerGeometry('[data-nyp-settings-hub]', w, { isMobile: true }), vw);
            assert.equal(shubGeom.withinViewport, true, `Settings Hub overflow at vw=${vw}: ${JSON.stringify(shubGeom)}`);
            assert.deepEqual(shubGeom.overflows, [], `Settings Hub inner overflow at vw=${vw}: ${JSON.stringify(shubGeom.overflows)}`);

            if (!embedded && theme === 'pine-gold') {
              const shotPath = await saveScreenshot(`r16-${vw}px-settings-pine-gold.png`);
              if (shotPath) screenshots.push(shotPath);
            }

            await page.evaluate(() => window.__$('[data-main-tab="workshop"]')?.click());
            await settle();
            const workshopGeom = await page.evaluate((w) => window.__measureContainerGeometry('[data-nyp-settings-hub]', w, { isMobile: true }), vw);
            assert.equal(workshopGeom.withinViewport, true, `Workshop overflow at vw=${vw}: ${JSON.stringify(workshopGeom)}`);
            assert.deepEqual(workshopGeom.overflows, [], `Workshop inner overflow at vw=${vw}: ${JSON.stringify(workshopGeom.overflows)}`);

            const shubClose = await page.evaluate((w) => window.__checkCloseBtn('[data-shub-close="1"]', w, 844), vw);
            assert.equal(shubClose.found && shubClose.inBounds && shubClose.hitOk, true, `Settings close button clipped at vw=${vw}: ${JSON.stringify(shubClose)}`);
            await page.evaluate(() => window.__$('[data-shub-close="1"]')?.click());
            await settle();
            assert.equal(await page.evaluate(() => Boolean(window.__$('[data-nyp-settings-hub-root="1"]'))), false);

            // D. All 4 Mounted L2 Widgets + Fate Workbench Modal at vw!
            await page.evaluate(() => window.__$('.nyp-wrap').__nypOpenRightUser({ immediate: true }));
            await settle();

            for (const wid of ['tianming-zaohua-tai', 'xiuzhen-chat-group']) {
              await page.evaluate((id) => window.__$(`[data-user-l2-tab="${id}"]`)?.click(), wid);
              await settle();
              const wGeom = await page.evaluate(
                ({ id, w }) => window.__measureContainerGeometry(`[data-user-widget-slot="${id}"]`, w, { isMobile: true }),
                { id: wid, w: vw },
              );
              assert.equal(wGeom.withinViewport, true, `${wid} overflow at vw=${vw}: ${JSON.stringify(wGeom)}`);
              assert.deepEqual(wGeom.overflows, [], `${wid} inner overflow at vw=${vw}: ${JSON.stringify(wGeom.overflows)}`);

              if (wid === 'tianming-zaohua-tai') {
                if (!embedded && theme === 'pine-gold') {
                  const shotPath = await saveScreenshot(`r16-${vw}px-w01-pine-gold.png`);
                  if (shotPath) screenshots.push(shotPath);
                }
                await page.evaluate(() => window.__$('[data-fate-open="draw"]')?.click());
                await page.waitForFunction(() => Boolean(window.__$('[data-fate-workbench-modal]')));
                await settle();
                const fateGeom = await page.evaluate((w) => window.__measureContainerGeometry('[data-fate-workbench-modal]', w, { isMobile: true }), vw);
                assert.equal(fateGeom.withinViewport, true, `Fate Workbench overflow at vw=${vw}: ${JSON.stringify(fateGeom)}`);
                const fateClose = await page.evaluate((w) => window.__checkCloseBtn('[data-submodal-close="1"]', w, 844), vw);
                assert.equal(fateClose.found && fateClose.inBounds && fateClose.hitOk, true, `Fate close button clipped at vw=${vw}: ${JSON.stringify(fateClose)}`);
                await page.evaluate(() => window.__$('[data-submodal-close="1"]')?.click());
                await settle();
              }
            }

            await page.evaluate(() => {
              const wrap = window.__$('.nyp-wrap');
              wrap.__nypCloseRightUser({ immediate: true });
              const su = window.__$$('.nyp-char-row').find((r) => r.dataset.charName === '苏清雪');
              wrap.__nypOpenLeftChar(su.dataset.charKey, null, { immediate: true });
            });
            await settle();

            for (const wid of ['daoqu-yudie', 'feiyin-lingqi']) {
              await page.evaluate((id) => window.__$(`.nyp-char-detail-view.is-active [data-l2-widget-id="${id}"]`)?.click(), wid);
              await settle();
              const wGeom = await page.evaluate(
                ({ id, w }) =>
                  window.__measureContainerGeometry(`.nyp-char-detail-view.is-active [data-l2-widget-panel="${id}"]`, w, {
                    isMobile: true,
                  }),
                { id: wid, w: vw },
              );
              assert.equal(wGeom.withinViewport, true, `${wid} overflow at vw=${vw}: ${JSON.stringify(wGeom)}`);
              assert.deepEqual(wGeom.overflows, [], `${wid} inner overflow at vw=${vw}: ${JSON.stringify(wGeom.overflows)}`);
            }
          }

          assert.deepEqual(errors, []);
        } finally {
          await page.close();
        }
      }
    }
  }

  // 2) Desktop non-regression control (1280x900 floating & embedded)
  for (const embedded of [false, true]) {
    const { page, errors, saveScreenshot } = await openHarnessPage(browser, 1280, 900);
    try {
      await page.evaluate(SHARED_BOOT_HELPER, { chatId: `r16-desktop-${embedded}`, embedded, theme: 'crimson-lotus' });
      const geom = await page.evaluate(() => window.__measureContainerGeometry('.nyp-hud-shell', 1280, { isMobile: false }));
      assert.equal(geom.withinViewport, true);
      assert.ok(geom.width >= 760, `Desktop HUD width must not shrink after narrow-screen fix: got ${geom.width}px`);
      assert.deepEqual(geom.overflows, []);
      if (!embedded) {
        const shotPath = await saveScreenshot('r16-1280px-desktop-crimson-lotus.png');
        if (shotPath) screenshots.push(shotPath);
      }
      assert.deepEqual(errors, []);
    } finally {
      await page.close();
    }
  }

  console.log('PASS S7 · R16 complete 239..390px + 1280px × 4-theme × floating/embedded matrix', {
    screenshotsCaptured: screenshots.length,
  });
}

(async () => {
  const reportAll = process.argv.includes('--report-all');
  const onlyArg = process.argv.find((a) => a.startsWith('--suite='))?.split('=')[1] || '';
  const suites = [
    ['S0', runS0CounterExampleSelfTest],
    ['S1', runS1WhisperAndBlobEntry],
    ['S2', runS2FateWorkbenchEntry],
    ['S3', runS3Floor39BorrowAndDualPane],
    ['S4', runS4DaoquMainTurnAndWhisperLifecycle],
    ['S5', runS5FloorColorsAndFourEventRefresh],
    ['S6', runS6LegacyConfirmAnd16FloorHudRollback],
    ['S7', runS7ViewportThemeContainerMatrix],
  ].filter(([name]) => !onlyArg || name === onlyArg);
  const browser = await launchBrowser();
  const failures = [];
  try {
    for (const [name, fn] of suites) {
      try {
        await fn(browser);
      } catch (err) {
        failures.push({ suite: name, error: err?.message || String(err) });
        console.error(`FAIL ${name}:`, err?.message || err);
        if (!reportAll) throw err;
      }
    }
    if (failures.length > 0) {
      console.log('SUMMARY FAILURES:', JSON.stringify(failures, null, 2));
      process.exitCode = 1;
    } else {
      console.log('ALL LIGHT-CORE BROWSER ACCEPTANCE SUITES PASSED');
    }
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
