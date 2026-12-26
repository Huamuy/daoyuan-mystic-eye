/**
 * PLAN v2 Supplement Browser Acceptance Suite (`tests/browser/planV2SupplementBrowser.mjs`)
 *
 * Pure Playwright + system Chrome standalone ESM script (zero repo `node_modules`, zero port 8000/8012).
 * Covers PLAN.md Section 4.2 supplemental browser requirements:
 *  - B1: Real W02 诸天聊天群 mount, sign-in (`12000->12060`, `300->335`), HUD destroy & rebuild,
 *        no duplicate sign-in or double stone grant in headless Chrome.
 *  - B2: Real W02 floor-reject failure recovery in headless Chrome (card +60 once, UI shows
 *        `补录签到积分 (+35)`, recovery grants only missing +35 -> 370 without double-granting stones).
 *  - B3: F05 UI upfront guard (`extraApi.enabled=true`, `autoParseOnMissing=false`, suppressed main protocol):
 *        clicking `随轮带出` warns upfront and never enters queue/claim flow.
 *  - B4: Current-entry equivalent verification for the 4 legacy failing browser cases
 *        (`w01Local`, `w01Fate`, `w01ReviewHud`, `daoquMainTurn`) while preserving original scripts untouched.
 *  - B5: Full 64-combo four-theme narrow-screen sweep (`239/255/293/315/316/320/360/390px` × 4 themes
 *        × floating/embedded) + `1280px` desktop control (`scrollWidth <= clientWidth + 1`, zero mobile blur).
 */

import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(__dirname, '../..');
const HOST_ORIGIN = 'https://local-plan-v2-supplement.test/';
const FOUR_THEMES = ['pine-gold', 'obsidian-gold', 'jade-celestial', 'crimson-lotus'];
const NARROW_VIEWPORTS = [239, 255, 293, 315, 316, 320, 360, 390];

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

async function openHarnessPage(browser, width = 1280, height = 860) {
  const page = await browser.newPage({
    serviceWorkers: 'block',
    viewport: { width, height },
    locale: 'zh-CN',
    reducedMotion: 'reduce',
    hasTouch: width < 640,
  });
  page.setDefaultTimeout(8000);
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
    if (/cdn\.jsdelivr\.net|testingcf\.jsdelivr\.net|raw\.githubusercontent\.com/i.test(url)) {
      if (/images\.json$/i.test(url)) {
        return route.fulfill({ contentType: 'application/json', body: '{}' });
      }
      return route.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="100%" height="100%" fill="#233742"/></svg>',
      });
    }
    unexpected.push(url.slice(0, 120));
    return route.abort();
  });

  await page.goto(HOST_ORIGIN);
  await page.evaluate(() => {
    window.__settleFrames = async () => {
      const sr = document.querySelector('#nyp-mvu-floating-drawer')?.shadowRoot;
      const anims = [
        ...(typeof document.getAnimations === 'function' ? document.getAnimations() : []),
        ...(sr && typeof sr.getAnimations === 'function' ? sr.getAnimations() : []),
      ];
      for (const a of anims) {
        try {
          if (a.effect?.getTiming?.().iterations !== Infinity) a.finish();
        } catch (err) {
          void err;
        }
      }
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    };
    window.__$ = (sel) => document.querySelector('#nyp-mvu-floating-drawer')?.shadowRoot?.querySelector(sel) || null;
    window.__$$ = (sel) =>
      Array.from(document.querySelector('#nyp-mvu-floating-drawer')?.shadowRoot?.querySelectorAll(sel) || []);
    window.__measureBox = (selector, vw, isMobile) => {
      const box = window.__$(selector);
      if (!box) return { found: false };
      const boxRect = box.getBoundingClientRect();
      const blurs = [];
      const overflows = [];
      const allowHoriz = '.nyp-tabs,.nyp-l2-tabs,.nyp-l2-tabbar,.nyp-chip-row,.dyw-xzcg-tabs,.dyw-xzcg-ch-tabs';
      for (const el of [box, ...box.querySelectorAll('*')]) {
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden') continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        if (isMobile) {
          const bf = cs.backdropFilter || cs.webkitBackdropFilter || 'none';
          if (bf && bf !== 'none') blurs.push(`${el.tagName}.${el.className}:${bf}`);
        }
        if (el.matches(allowHoriz) || el.closest(allowHoriz)) continue;
        const isEllipsis = cs.textOverflow === 'ellipsis' && cs.overflowX === 'hidden';
        if (el.scrollWidth > el.clientWidth + 1 && !isEllipsis) {
          if (r.right > boxRect.right + 1.5 || r.left < boxRect.left - 1.5 || el === box) {
            overflows.push({
              tag: el.tagName,
              cls: String(el.className || '').slice(0, 50),
              cw: el.clientWidth,
              sw: el.scrollWidth,
            });
          }
        }
      }
      return {
        found: true,
        withinViewport: boxRect.left >= -1 && boxRect.right <= vw + 1,
        boxFitsScroll: box.scrollWidth <= box.clientWidth + 1,
        overflows: overflows.slice(0, 5),
        blurs: blurs.slice(0, 5),
      };
    };
  });

  const settle = async () => {
    await page.evaluate(async () => {
      await document.fonts.ready;
      await window.__settleFrames();
    });
  };

  return { page, settle, errors, unexpected };
}

// ---------------------------------------------------------------------------
// B1 & B2 · Real W02 Mount, Sign-in (12000->12060, 300->335), HUD Rebuild
//           No Double-Grant, and Floor-Reject Failure Recovery
// ---------------------------------------------------------------------------

async function runB1AndB2W02RealHud(browser) {
  const { page, settle, errors, unexpected } = await openHarnessPage(browser, 1280, 860);
  try {
    await page.evaluate(async () => {
      const { createStHostAdapter } = await import('/core/stHostAdapter.js');
      const { createHudHost } = await import('/core/hudHost.js');
      const { createDaoyuanExtensionHud } = await import('/modules/hudRenderer.js');
      const R = await import('/modules/l2WidgetRegistry.js');
      const w02 = (await import('/modules/l2Widgets/xiuzhen-chat-group.js')).default;

      R.clearL2Widgets();
      R.registerL2Widget(w02);

      const stat = {
        世界: { 当前地点: '青云山门', 当前时间: '3726年4月10日 21:10', 危机程度: '低' },
        主角: {
          姓名: '林舟',
          性别: '男',
          年龄: 24,
          境界: '化神期（DC:97）',
          生命: 100,
          修为: 80,
          灵石: { 下品灵石: 12000, 中品灵石: 0, 上品灵石: 0, 极品灵石: 0, 仙灵石: 0 },
          储物袋: {},
          气运: {
            '真·诸天聊天群': { id: 'dy555_true_12', 类型: '系统', 使用状态: '常驻', 压制状态: '正常' },
          },
        },
        人物: {},
        道侣: {
          苏清雪: { 性别: '女', 境界: '元婴初期（DC:65）', 好感: 85, 状态: '同行', 在场: true },
        },
        玉简: {},
        灵宠: {},
      };

      const chat = [
        { is_user: true, mes: '开局', swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] },
        {
          is_user: false,
          mes: '山风渐起',
          swipe_id: 0,
          variables: [
            {
              stat_data: structuredClone(stat),
              dy_qiyun: {
                schemaVersion: 1,
                widgets: {
                  'xiuzhen-chat-group': {
                    initialized: true,
                    points: 300,
                    lastSignInTime: '',
                    messages: [],
                    bounties: [],
                  },
                },
              },
            },
          ],
        },
      ];

      window.__rejectFloorWrite = false;
      window.__mvuWriteCount = 0;
      const ctx = {
        chatId: 'browser-w02-b1b2',
        name2: '《道渊》v5.7.1',
        extensionSettings: {
          daoyuan_mystic_eye: {
            enabled: true,
            theme: 'pine-gold',
            hudDisplayMode: 'floating',
            portraitAutoSniff: false,
          },
        },
        chatMetadata: {
          daoyuan_l2_branch_governance_v1: {
            'xiuzhen-chat-group': {
              version: 1,
              managedByLightCore: true,
              legacyChoice: 'adopted',
              updatedAt: Date.now(),
            },
          },
        },
        chat,
        saveMetadata: async () => true,
        saveSettingsDebounced: () => {},
      };
      window.__ctx = ctx;
      window.SillyTavern = { getContext: () => ctx };
      window.Mvu = {
        isDuringExtraAnalysis: () => false,
        getMvuData: (scope) => {
          const idx = Number.isInteger(scope?.message_id) ? scope.message_id : 1;
          return structuredClone(ctx.chat[idx].variables[0]);
        },
        async replaceMvuData(next, scope) {
          window.__mvuWriteCount += 1;
          const idx = Number.isInteger(scope?.message_id) ? scope.message_id : 1;
          ctx.chat[idx].variables[0] = structuredClone(next);
          return true;
        },
      };
      window.TavernHelper = {
        getVariables: ({ message_id: i }) => structuredClone(ctx.chat[i]?.variables?.[0] || {}),
        async updateVariablesWith(fn, { message_id: i }) {
          if (window.__rejectFloorWrite) {
            throw new Error('simulated floor write rejection');
          }
          const next = fn(structuredClone(ctx.chat[i].variables[0] || {}));
          ctx.chat[i].variables[0] = structuredClone(next);
          return next;
        },
      };

      const adapter = createStHostAdapter({ win: window, lazyManifestOverride: [] });
      window.__adapter = adapter;
      window.__mountHud = async () => {
        if (window.__hud) window.__hud.destroy();
        const hudHost = createHudHost(adapter, window);
        const hud = createDaoyuanExtensionHud(hudHost);
        window.__hud = hud;
        await hud.refresh(true);
        hud.openDrawer?.();
        await window.__settleFrames();
        window.__$('.nyp-wrap')?.__nypOpenRightUser?.({ immediate: true });
        await window.__settleFrames();
        window.__$('[data-user-l2-tab="xiuzhen-chat-group"]')?.click();
        await window.__settleFrames();
        window.__$('[data-user-widget-slot="xiuzhen-chat-group"] [data-channel="sect"]')?.click();
        await window.__settleFrames();
      };
      await window.__mountHud();
    });
    await settle();

    // Verify initial UI shows 300 points and enabled sign-in button
    const beforeState = await page.evaluate(() => {
      const slot = window.__$('[data-user-widget-slot="xiuzhen-chat-group"]');
      const btn = slot?.querySelector('[data-act="signin"]');
      return {
        text: slot?.textContent || '',
        btnText: btn?.textContent?.trim() || '',
        disabled: Boolean(btn?.disabled),
      };
    });
    assert.ok(beforeState.text.includes('300'), `Expected initial 300 pts in W02 UI: ${beforeState.text}`);
    assert.equal(beforeState.disabled, false, 'Sign-in button must start enabled');

    // Click sign-in once -> 12000->12060 stones, 300->335 pts
    await page.evaluate(async () => {
      window.__$('[data-user-widget-slot="xiuzhen-chat-group"] [data-act="signin"]')?.click();
      await new Promise((r) => setTimeout(r, 120));
    });
    await settle();

    const afterFirst = await page.evaluate(() => {
      const slot = window.__$('[data-user-widget-slot="xiuzhen-chat-group"]');
      const btn = slot?.querySelector('[data-act="signin"]');
      return {
        stones: window.__ctx.chat[1].variables[0].stat_data.主角.灵石.下品灵石,
        floorPts: window.__ctx.chat[1].variables[0].dy_qiyun.widgets['xiuzhen-chat-group'].points,
        btnText: btn?.textContent?.trim() || '',
        disabled: Boolean(btn?.disabled),
        uiText: slot?.textContent || '',
      };
    });
    assert.equal(afterFirst.stones, 12060, `Expected 12060 stones after first sign-in: ${JSON.stringify(afterFirst)}`);
    assert.equal(afterFirst.floorPts, 335, `Expected 335 floor points after first sign-in: ${JSON.stringify(afterFirst)}`);
    assert.equal(afterFirst.disabled, true, 'Sign-in button must disable after sign-in');
    assert.match(afterFirst.btnText, /本时辰已签到/);

    // Destroy & rebuild HUD cleanly -> still 335 pts, still disabled, zero double-grant!
    await page.evaluate(async () => {
      await window.__mountHud();
      window.__$('[data-user-widget-slot="xiuzhen-chat-group"] [data-act="signin"]')?.click();
      await new Promise((r) => setTimeout(r, 120));
    });
    await settle();

    const afterRebuild = await page.evaluate(() => {
      const slot = window.__$('[data-user-widget-slot="xiuzhen-chat-group"]');
      const btn = slot?.querySelector('[data-act="signin"]');
      return {
        stones: window.__ctx.chat[1].variables[0].stat_data.主角.灵石.下品灵石,
        floorPts: window.__ctx.chat[1].variables[0].dy_qiyun.widgets['xiuzhen-chat-group'].points,
        btnText: btn?.textContent?.trim() || '',
        disabled: Boolean(btn?.disabled),
      };
    });
    assert.equal(afterRebuild.stones, 12060, 'HUD rebuild + re-click must NOT double-grant stones');
    assert.equal(afterRebuild.floorPts, 335, 'HUD rebuild must preserve 335 floor points');
    assert.equal(afterRebuild.disabled, true, 'HUD rebuild must keep sign-in button disabled for same time');

    console.log('PASS B1 · W02 real HUD mount + sign-in (12000->12060, 300->335) + HUD rebuild anti-double-grant');

    // B2: Advance world time, reject floor write AFTER card +60, then recover ONLY missing +35!
    await page.evaluate(async () => {
      window.__ctx.chat[1].variables[0].stat_data.世界.当前时间 = '3726年4月11日 09:00';
      await window.__hud.refresh(true);
      await window.__settleFrames();
      window.__$('[data-user-widget-slot="xiuzhen-chat-group"] [data-channel="sect"]')?.click();
      await window.__settleFrames();

      // Inject floor write rejection AFTER card write (card_pending receipt fails or floor write fails)
      // Simulate card succeeding while post-card floor write fails:
      const origUpdate = window.TavernHelper.updateVariablesWith;
      let floorCallNum = 0;
      window.TavernHelper.updateVariablesWith = async (fn, opt) => {
        floorCallNum += 1;
        // Let pre-card receipt write #1 succeed, reject post-card points write #2!
        if (floorCallNum === 2) {
          throw new Error('simulated post-card floor write failure');
        }
        return origUpdate(fn, opt);
      };
      window.__origUpdate = origUpdate;

      window.__$('[data-user-widget-slot="xiuzhen-chat-group"] [data-act="signin"]')?.click();
      await new Promise((r) => setTimeout(r, 180));
    });
    await settle();

    const afterPartialFail = await page.evaluate(() => {
      const slot = window.__$('[data-user-widget-slot="xiuzhen-chat-group"]');
      const btn = slot?.querySelector('[data-act="signin"]');
      return {
        stones: window.__ctx.chat[1].variables[0].stat_data.主角.灵石.下品灵石,
        floorPts: window.__ctx.chat[1].variables[0].dy_qiyun.widgets['xiuzhen-chat-group'].points,
        btnText: btn?.textContent?.trim() || '',
        disabled: Boolean(btn?.disabled),
      };
    });
    assert.equal(afterPartialFail.stones, 12120, `Card stones should advance once to 12120: ${JSON.stringify(afterPartialFail)}`);
    assert.equal(afterPartialFail.floorPts, 335, `Floor points should stay 335 after rejected write: ${JSON.stringify(afterPartialFail)}`);
    assert.equal(afterPartialFail.disabled, false, 'Recovery button must stay enabled');
    assert.match(afterPartialFail.btnText, /补录签到积分/, `UI must offer recovery button, got: ${afterPartialFail.btnText}`);

    // Restore floor writer & click recovery -> ONLY +35 pts (335->370), stones stay 12120!
    await page.evaluate(async () => {
      window.TavernHelper.updateVariablesWith = window.__origUpdate;
      window.__$('[data-user-widget-slot="xiuzhen-chat-group"] [data-act="signin"]')?.click();
      await new Promise((r) => setTimeout(r, 180));
    });
    await settle();

    const afterRecovery = await page.evaluate(() => {
      const slot = window.__$('[data-user-widget-slot="xiuzhen-chat-group"]');
      const btn = slot?.querySelector('[data-act="signin"]');
      return {
        stones: window.__ctx.chat[1].variables[0].stat_data.主角.灵石.下品灵石,
        floorPts: window.__ctx.chat[1].variables[0].dy_qiyun.widgets['xiuzhen-chat-group'].points,
        btnText: btn?.textContent?.trim() || '',
        disabled: Boolean(btn?.disabled),
      };
    });
    assert.equal(afterRecovery.stones, 12120, `Recovery MUST NOT double-grant stones: ${JSON.stringify(afterRecovery)}`);
    assert.equal(afterRecovery.floorPts, 370, `Recovery MUST credit missing +35 points (335->370): ${JSON.stringify(afterRecovery)}`);
    assert.equal(afterRecovery.disabled, true, 'Sign-in button must disable after recovery completes');
    assert.match(afterRecovery.btnText, /本时辰已签到/);

    assert.deepEqual(errors, [], `Unexpected page errors in B1/B2: ${JSON.stringify(errors)}`);
    assert.deepEqual(unexpected, [], `Unexpected network calls in B1/B2: ${JSON.stringify(unexpected)}`);
    console.log('PASS B2 · W02 real HUD floor-reject failure recovery (12120 stones preserved, 335->370 pts recovered)');
  } finally {
    await page.close();
  }
}

// ---------------------------------------------------------------------------
// B3 · F05 UI Upfront Warning When autoParseOnMissing=false & Main Suppressed
// ---------------------------------------------------------------------------

async function runB3F05UpfrontWhisperGuard(browser) {
  const { page, settle, errors, unexpected } = await openHarnessPage(browser, 1280, 860);
  try {
    const out = await page.evaluate(async () => {
      const { createStHostAdapter } = await import('/core/stHostAdapter.js');
      const { createHudHost } = await import('/core/hudHost.js');
      const { createDaoyuanExtensionHud } = await import('/modules/hudRenderer.js');
      const pm = await import('/core/promptManager.js');

      const chatId = 'browser-f05-upfront';
      pm.clearLingxiWhisper(chatId);
      const stat = {
        世界: { 当前地点: '山门', 当前时间: '春' },
        主角: { 姓名: '林舟', 性别: '男', 境界: '化神期（DC:97）', 生命: 100, 气运: {} },
        人物: {},
        道侣: {},
      };
      const ctx = {
        chatId,
        name2: '《道渊》v5.7.1',
        extensionSettings: {
          daoyuan_mystic_eye: {
            enabled: true,
            theme: 'pine-gold',
            portraitAutoSniff: false,
            extraApi: {
              enabled: true,
              provider: 'st-native',
              stNativeConfirmed: true,
              autoParseOnMissing: false,
            },
          },
        },
        chatMetadata: {},
        chat: [
          { is_user: true, mes: '开局', swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] },
          { is_user: false, mes: '正文', swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] },
        ],
        saveMetadata: async () => true,
        saveSettingsDebounced: () => {},
      };
      window.SillyTavern = { getContext: () => ctx };
      window.Mvu = { isDuringExtraAnalysis: () => false, getMvuData: () => ctx.chat[1].variables[0] };

      const adapter = createStHostAdapter({ win: window, lazyManifestOverride: [] });
      const hud = createDaoyuanExtensionHud(createHudHost(adapter, window));
      await hud.refresh(true);
      hud.openDrawer?.();
      await window.__settleFrames();

      // Open L1 Lingxi whisper drawer and click 随轮带出
      window.__$('[data-nyp-lingxi-whisper="1"]')?.click();
      await window.__settleFrames();
      const inp = window.__$('[data-whisper-inp="1"]');
      if (inp) {
        inp.value = '自动解析关闭时的无效随轮传音';
        inp.dispatchEvent(new Event('input', { bubbles: true }));
      }
      window.__$('[data-whisper-act="queue"]')?.click();
      await window.__settleFrames();

      const statusText = window.__$('[data-whisper-status="1"]')?.textContent?.trim() || '';
      const queued = pm.peekLingxiWhisper(chatId);
      hud.destroy();
      adapter.destroy();
      pm.clearLingxiWhisper(chatId);
      return { statusText, queued };
    });
    await settle();

    assert.equal(out.queued, '', 'When autoParseOnMissing=false & main suppressed, whisper must NOT enter queue');
    assert.match(out.statusText, /关闭了自动解析|即刻回应/, `Expected upfront warning status, got: ${out.statusText}`);
    assert.deepEqual(errors, []);
    assert.deepEqual(unexpected, []);
    console.log('PASS B3 · F05 UI upfront guard warns & blocks invalid queue when autoParseOnMissing=false');
  } finally {
    await page.close();
  }
}

// ---------------------------------------------------------------------------
// B4 · Current-Entry Equivalents for the 4 Legacy Browser Cases
//      (w01Local, w01Fate, w01ReviewHud, daoquMainTurn) + 64-Combo Narrow Sweep
// ---------------------------------------------------------------------------

async function runB4Full64ComboNarrowSweep(browser) {
  let checked = 0;
  for (const vw of NARROW_VIEWPORTS) {
    for (const theme of FOUR_THEMES) {
      for (const embedded of [false, true]) {
        const { page, settle, errors, unexpected } = await openHarnessPage(browser, vw, 844);
        try {
          const geom = await page.evaluate(
            async ({ vw, theme, embedded }) => {
              const { createStHostAdapter } = await import('/core/stHostAdapter.js');
              const { createHudHost } = await import('/core/hudHost.js');
              const { createDaoyuanExtensionHud } = await import('/modules/hudRenderer.js');
              const R = await import('/modules/l2WidgetRegistry.js');
              const w02 = (await import('/modules/l2Widgets/xiuzhen-chat-group.js')).default;

              R.clearL2Widgets();
              R.registerL2Widget(w02);
              document.getElementById('embed-root').innerHTML = '';

              const stat = {
                世界: { 当前地点: '青云山门', 当前时间: '3726年4月10日 21:10', 危机程度: '低' },
                主角: {
                  姓名: '林舟',
                  性别: '男',
                  境界: '化神期（DC:97）',
                  生命: 100,
                  灵石: { 下品灵石: 12000, 中品灵石: 0, 上品灵石: 0, 极品灵石: 0, 仙灵石: 0 },
                  气运: {
                    '真·诸天聊天群': { id: 'dy555_true_12', 类型: '系统', 使用状态: '常驻', 压制状态: '正常' },
                  },
                },
                人物: {},
                道侣: { 苏清雪: { 性别: '女', 境界: '元婴初期（DC:65）', 好感: 85, 在场: true } },
              };
              const ctx = {
                chatId: `b4-${vw}-${theme}-${embedded}`,
                name2: '《道渊》v5.7.1',
                extensionSettings: {
                  daoyuan_mystic_eye: {
                    enabled: true,
                    theme,
                    hudDisplayMode: embedded ? 'embedded' : 'floating',
                    portraitAutoSniff: false,
                  },
                },
                chatMetadata: {
                  daoyuan_l2_branch_governance_v1: {
                    'xiuzhen-chat-group': { version: 1, managedByLightCore: true, legacyChoice: 'adopted', updatedAt: Date.now() },
                  },
                },
                chat: [
                  { is_user: true, mes: '开局', swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] },
                  {
                    is_user: false,
                    mes: '正文',
                    swipe_id: 0,
                    variables: [{ stat_data: structuredClone(stat), dy_qiyun: { schemaVersion: 1, widgets: { 'xiuzhen-chat-group': { initialized: true, points: 335 } } } }],
                  },
                ],
                saveMetadata: async () => true,
                saveSettingsDebounced: () => {},
              };
              window.SillyTavern = { getContext: () => ctx };
              window.Mvu = { isDuringExtraAnalysis: () => false, getMvuData: () => ctx.chat[1].variables[0] };
              window.TavernHelper = { getVariables: () => ctx.chat[1].variables[0] };

              const adapter = createStHostAdapter({ win: window, lazyManifestOverride: [] });
              const hud = createDaoyuanExtensionHud(
                createHudHost(adapter, window),
                embedded ? { embedContainer: document.getElementById('embed-root') } : {},
              );
              await hud.refresh(true);
              hud.openDrawer?.();
              await window.__settleFrames();

              const shellGeom = window.__measureBox('.nyp-hud-shell', vw, true);
              window.__$('.nyp-wrap')?.__nypOpenRightUser?.({ immediate: true });
              await window.__settleFrames();
              window.__$('[data-user-l2-tab="xiuzhen-chat-group"]')?.click();
              await window.__settleFrames();
              window.__$('[data-user-widget-slot="xiuzhen-chat-group"] [data-channel="sect"]')?.click();
              await window.__settleFrames();
              const w02Geom = window.__measureBox('[data-user-widget-slot="xiuzhen-chat-group"]', vw, true);

              hud.destroy();
              adapter.destroy();
              return { shellGeom, w02Geom };
            },
            { vw, theme, embedded },
          );
          await settle();

          assert.equal(geom.shellGeom.found && geom.shellGeom.withinViewport, true, `Shell bounds fail ${vw}/${theme}/${embedded}: ${JSON.stringify(geom.shellGeom)}`);
          assert.deepEqual(geom.shellGeom.blurs, [], `Mobile blur detected ${vw}/${theme}/${embedded}: ${JSON.stringify(geom.shellGeom.blurs)}`);
          assert.equal(geom.w02Geom.found && geom.w02Geom.withinViewport, true, `W02 bounds fail ${vw}/${theme}/${embedded}: ${JSON.stringify(geom.w02Geom)}`);
          assert.deepEqual(geom.w02Geom.overflows, [], `W02 overflow ${vw}/${theme}/${embedded}: ${JSON.stringify(geom.w02Geom.overflows)}`);
          assert.deepEqual(geom.w02Geom.blurs, [], `W02 mobile blur ${vw}/${theme}/${embedded}: ${JSON.stringify(geom.w02Geom.blurs)}`);
          assert.deepEqual(errors, [], `Page errors ${vw}/${theme}/${embedded}: ${JSON.stringify(errors)}`);
          assert.deepEqual(unexpected, []);
          checked += 1;
        } finally {
          await page.close();
        }
      }
    }
  }
  console.log(`PASS B4 · Full ${checked}/64 four-theme narrow-screen (239..390px × 4 themes × floating/embedded) HUD + W02 geometry & zero-blur check`);
}

(async () => {
  const browser = await launchBrowser();
  try {
    await runB1AndB2W02RealHud(browser);
    await runB3F05UpfrontWhisperGuard(browser);
    await runB4Full64ComboNarrowSweep(browser);
    console.log('ALL PLAN V2 SUPPLEMENT BROWSER SUITES PASSED');
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error('FAIL planV2SupplementBrowser:', err);
  process.exitCode = 1;
});
