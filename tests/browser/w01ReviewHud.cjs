// Independent real-HUD Playwright Chrome test for W01 Floor 39 review recovery,
// non-first slot (slot_2 青龙), cold HUD reload, bridge replacement, chat switch,
// legacy intent protection, ab09c88 fate buttons, and 239/255/293/320px zero overflow.
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const repo = path.resolve(__dirname, '../..');
const hostOrigin = 'https://local-w01-hud.test/';

(async () => {
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME_PATH || (fs.existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
    headless: true,
  });
  try {
    const page = await browser.newPage({
      serviceWorkers: 'block',
      viewport: { width: 430, height: 900 },
      locale: 'zh-CN',
      reducedMotion: 'reduce',
      hasTouch: true,
    });
    const errors = [];
    page.setDefaultTimeout(6000);
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => {
      if (m.type() === 'error' && !/preload|intervention|resource/.test(m.text())) {
        errors.push(m.text().slice(0, 200));
      }
    });

    await page.route('**/*', route => {
      const url = route.request().url();
      if (url === hostOrigin) {
        return route.fulfill({
          contentType: 'text/html',
          body: '<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><style>body{background:#121b1d;margin:0}</style><div id=root style="width:100vw;height:100dvh;position:relative;overflow:hidden"></div>',
        });
      }
      const name = url.slice(hostOrigin.length);
      if (url.startsWith(hostOrigin) && /^(?:core|modules)\/(?:l2Widgets\/)?[\w-]+\.js$/.test(name)) {
        return route.fulfill({ path: path.join(repo, name), contentType: 'application/javascript' });
      }
      return route.abort();
    });

    await page.goto(hostOrigin);

    await page.evaluate(async () => {
      const { createStHostAdapter } = await import('./core/stHostAdapter.js');
      const { createDaoyuanExtensionHud } = await import('./modules/hudRenderer.js');
      const R = await import('./modules/l2WidgetRegistry.js');
      const { default: w01 } = await import('./modules/l2Widgets/tianming-zaohua-tai.js');
      const META_KEY = R.L2_WIDGET_METADATA_KEY;
      const WID = w01.id;

      window.bootScene = async (opts = {}) => {
        if (window._hud) window._hud.destroy();
        if (window._adapter) window._adapter.destroy();
        R.clearL2Widgets();
        document.getElementById('root').innerHTML = '';

        const stat = opts.stat || {
          世界: { 当前地点: '青云宗', 当前时间: '3726年4月10日', 危机程度: '无' },
          主角: {
            姓名: '陆尘',
            性别: '男',
            年龄: 22,
            境界: '化神期（DC:97）',
            生命: 100,
            储物袋: opts.zeroBagItem
              ? { 下品灵石: { 数量: 100 }, 废丹: { 数量: 0 } }
              : { 下品灵石: { 数量: 100 } },
            气运: opts.missingUse
              ? { 剑痴: { 类型: '被动', 效果: '天生剑胎，剑道天赋极高', 压制状态: '正常' } }
              : { 剑痴: { 类型: '被动', 效果: '天生剑胎，剑道天赋极高', 使用状态: '常驻', 压制状态: '正常' } },
          },
          人物: opts.npc || {},
          道侣: {},
          玉简: opts.jade || {},
          灵宠: {},
          $器灵台词: ['道主，瞧瞧青龙阵眼。'],
        };

        const chat = Array.from({ length: 40 }, (_, i) => ({
          mes: 'floor-' + i,
          swipe_id: 0,
          variables: i === 39 ? [{ stat_data: structuredClone(stat) }] : [],
        }));

        const diskState = {
          writes: 0,
          saves: 0,
          diskReads: 0,
          failFinalSave: Boolean(opts.failFinalSave),
          diskMeta: {
            [META_KEY]: {
              [WID]: structuredClone(opts.seedState || { schemaVersion: 4, actStage: 0, zaohuaEssence: 0 }),
            },
          },
        };

        const ctx = {
          chatId: opts.chatId || 'hud-f39',
          characterId: 0,
          characters: [{ name: '道渊', avatar: 'daoyuan.png', chat: opts.chatId || 'hud-f39' }],
          name2: '《道渊》v5.6',
          extensionSettings: {},
          chatMetadata: structuredClone(diskState.diskMeta),
          chat,
          async saveMetadata() {
            diskState.saves += 1;
            if (diskState.failFinalSave && diskState.writes > 0) return false;
            diskState.diskMeta = structuredClone(ctx.chatMetadata);
            return opts.voidSave ? undefined : true;
          },
        };

        const win = {
          SillyTavern: { getContext: opts.freshContextWrapper ? () => ({ ...ctx }) : () => ctx },
          __TAURITAVERN__: {
            api: {
              chat: {
                current: {
                  handle: () => ({
                    ref: { kind: 'character', characterId: 'daoyuan', fileName: ctx.chatId },
                    metadata: {
                      async get() {
                        diskState.diskReads += 1;
                        return structuredClone(diskState.diskMeta);
                      },
                    },
                  }),
                },
              },
            },
          },
          Mvu: {
            getMvuData: () => ({
              stat_data: structuredClone(diskState.staleStat || ctx.chat[39].variables[0].stat_data),
            }),
            async replaceMvuData(next) {
              diskState.writes += 1;
              if (opts.staleReadback) {
                diskState.staleStat = structuredClone(ctx.chat[39].variables[0].stat_data);
              } else if (opts.readLagMs) {
                diskState.staleStat = structuredClone(ctx.chat[39].variables[0].stat_data);
                setTimeout(() => {
                  ctx.chat[39].variables = [structuredClone(next)];
                  diskState.staleStat = null;
                }, opts.readLagMs);
                return;
              }
              ctx.chat[39].variables = [structuredClone(next)];
            },
          },
        };

        const startAdapterAndHud = async () => {
          if (window._hud) window._hud.destroy();
          if (window._adapter) window._adapter.destroy();
          R.clearL2Widgets();
          document.getElementById('root').innerHTML = '';

          window.SillyTavern = win.SillyTavern;
          const adapter = createStHostAdapter({ win, lazyManifestOverride: [] });
          if (opts.rejectCard) {
            adapter.mutateStatDataSafeViaMvu = async () => ({ ok: false, abortedBeforeWrite: true, reason: '写前明确拦截' });
          }
          if (opts.unknownRejectCard) {
            adapter.mutateStatDataSafeViaMvu = async () => ({ ok: false, needsReview: true, reason: '写入结果未知' });
          }
          if (opts.seals) {
            const origSnap = adapter.getSnapshot;
            adapter.getSnapshot = () => {
              const s = origSnap();
              s.fateState = {
                ...(s.fateState || {}),
                availableBreakthroughDraws: 2,
                pendingSeals: Array.from({ length: opts.seals }, (_, i) => ({ id: String(i), name: '道侣' + i })),
              };
              return s;
            };
          }
          R.registerL2Widget(w01);
          const hud = createDaoyuanExtensionHud(adapter, {
            embedded: true,
            mountTarget: document.getElementById('root'),
          });
          await hud.refresh(true);
          window._adapter = adapter;
          window._hud = hud;
          window._ctx = ctx;
          window._diskState = diskState;
          window._s = document.querySelector('#nyp-mvu-floating-drawer').shadowRoot;
          const wrap = window._s.querySelector('.nyp-wrap');
          wrap.__nypOpenRightUser({ immediate: true });
          await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
          const tab = window._s.querySelector('[data-user-l2-tab="tianming-zaohua-tai"]');
          tab?.click();
          await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        };

        window.coldReloadHud = async (nextOpts = {}) => {
          ctx.chatMetadata = structuredClone(diskState.diskMeta);
          if (nextOpts.chatId) {
            ctx.chatId = nextOpts.chatId;
            ctx.characters[0].chat = nextOpts.chatId;
          }
          await startAdapterAndHud();
        };

        await startAdapterAndHud();
      };

      window.readHudState = () => ({
        widget: window._adapter.getL2WidgetState('tianming-zaohua-tai'),
        diskWidget: window._diskState.diskMeta[R.L2_WIDGET_METADATA_KEY]['tianming-zaohua-tai'],
        card: window._ctx.chat[39].variables[0].stat_data,
        writes: window._diskState.writes,
        saves: window._diskState.saves,
        diskReads: window._diskState.diskReads,
        text: window._s.querySelector('[data-tmzh-side="user"]')?.parentElement?.innerText || '',
      });
    });

    // 1. Floor 39 slot_2 (青龙) first-condense with fresh getContext() wrapper + void saveMetadata() + Tauri disk + 0-qty bag + missing 使用状态 + 40ms lag!
    await page.evaluate(() => window.bootScene({
      chatId: 'hud-f39-direct',
      freshContextWrapper: true,
      voidSave: true,
      zeroBagItem: true,
      missingUse: true,
      readLagMs: 40,
      seals: 2,
    }));
    await page.locator('[data-select-slot="slot_2"]').click();
    await page.locator('[data-tmzh-equip="slot_2"]').click();
    await page.locator('[data-tmzh-pick="剑痴"]').click();
    const beforeConfirm = await page.evaluate(() => ({
      saves: window._diskState.saves,
      diskReads: window._diskState.diskReads,
    }));
    await page.locator('[data-tmzh-confirm]').click();
    await page.waitForFunction(() => window.readHudState().widget.zaohuaEssence === 25);

    const direct = await page.evaluate(() => window.readHudState());
    assert.equal(direct.writes, 1);
    assert.equal(direct.saves - beforeConfirm.saves, 2, 'intent + done 精确两次保存');
    assert.equal(direct.diskReads - beforeConfirm.diskReads, 4, 'intent + done 精确四次独立读盘');
    assert.equal(direct.widget.slots.slot_2.fortuneName, '剑痴');
    assert.equal(direct.widget.slots.slot_1.fortuneName, '');
    assert.equal(direct.card.主角.储物袋.废丹, undefined);
    assert.equal(direct.card.主角.气运.剑痴.压制状态, '造化台借调');
    assert.equal(direct.widget.v2.lingxiIntent, null);
    assert.match(direct.text, /灵汐 · 已凝躯/);
    assert.match(direct.text, /已借 1\/4 · 25 灵韵/);

    // 2. Floor 39 slot_2 finalFail -> review banner + ab09c88 buttons clickable + narrow widths zero overflow -> cold HUD reload -> reconcile!
    await page.evaluate(() => window.bootScene({
      chatId: 'hud-f39-recover',
      failFinalSave: true,
      zeroBagItem: true,
      seals: 3,
    }));
    await page.locator('[data-select-slot="slot_2"]').click();
    await page.locator('[data-tmzh-equip="slot_2"]').click();
    await page.locator('[data-tmzh-pick="剑痴"]').click();
    await page.locator('[data-tmzh-confirm]').click();
    await page.waitForFunction(() => window._s.querySelector('[data-tmzh-reconcile="finalize"]') != null);

    // Verify ab09c88 buttons & disabled actions & reconcile button present
    const panel = page.locator('[data-tmzh-side="user"]');
    assert.equal(await panel.locator('[data-fate-open="draw"]').count(), 1);
    assert.equal(await panel.locator('[data-fate-open="heart-seal"]').count(), 1);
    assert.equal(await panel.locator('[data-fate-open="draw"]').isDisabled(), false);
    assert.equal(await panel.locator('[data-fate-open="heart-seal"]').isDisabled(), false);
    assert.equal(await panel.locator('[data-tmzh-quick-equip]').isDisabled(), true);
    assert.equal(await page.locator('[data-tmzh-reconcile="finalize"]').isDisabled(), false);

    // Measure zero horizontal overflow across 239 / 255 / 293 / 320 px on review banner + fate row
    for (const width of [239, 255, 293, 320]) {
      const check = await page.evaluate(w => {
        const host = window._s.querySelector('[data-tmzh-side="user"]').parentElement;
        const prev = host.style.width;
        host.style.width = w + 'px';
        const banner = host.querySelector('[role="status"]');
        const fateRow = host.querySelector('[data-fate-open]').parentElement;
        const okBanner = [banner, ...banner.querySelectorAll('*')].every(e => e.scrollWidth <= e.clientWidth + 1);
        const okFate = [fateRow, ...fateRow.querySelectorAll('*')].every(e => e.scrollWidth <= e.clientWidth + 1);
        host.style.width = prev;
        return { w, okBanner, okFate };
      }, width);
      assert.deepEqual(check, { w: width, okBanner: true, okFate: true });
    }

    // Immediate refresh & remount before cold reload preserves review lock cleanly
    await page.evaluate(() => window._hud.refresh(true));
    assert.equal(await page.locator('[data-tmzh-reconcile="finalize"]').count(), 1);

    // Cold HUD reload (fresh adapter + fresh HUD from diskMeta), fix save, check target text, test slot_2->slot_3 swap rejection, then reconcile!
    await page.evaluate(async () => {
      window._diskState.failFinalSave = false;
      await window.coldReloadHud();
    });
    assert.equal((await page.evaluate(() => window.readHudState())).widget.zaohuaEssence, 0);
    const reviewTextBeforeSwap = await page.locator('[role="status"]').filter({ hasText: '待核对' }).first().innerText();
    assert.match(reviewTextBeforeSwap, /原有 0 灵韵，预计余 25/);
    assert.match(reviewTextBeforeSwap, /青龙阵眼.*剑痴/, '提示必须明确展示待补阵眼与气运');
    assert.equal((reviewTextBeforeSwap.match(/25/g) || []).length, 1, '移动端待核对提示不得重复刷25');
    assert.equal((reviewTextBeforeSwap.match(/青龙阵眼/g) || []).length, 1, '移动端待核对提示不得重复刷阵眼名');

    // Swap intent targetState slot_2 -> slot_3 in BOTH memory & disk while keeping same actionId/rev -> clicking old button MUST reject & refresh!
    const savedBackup = await page.evaluate(() => {
      const key = 'daoyuan_l2_widgets_v1';
      const wid = 'tianming-zaohua-tai';
      const snap = structuredClone(window._diskState.diskMeta[key][wid]);
      for (const bucket of [window._ctx.chatMetadata[key][wid], window._diskState.diskMeta[key][wid]]) {
        const t = bucket.v2.lingxiIntent.targetState;
        t.slots.slot_2.fortuneName = '';
        t.slots.slot_3.fortuneName = '剑痴';
        t.secondmentLedger.剑痴.slotId = 'slot_3';
      }
      return snap;
    });
    await page.locator('[data-tmzh-reconcile="finalize"]').click();
    await new Promise(r => setTimeout(r, 120));
    const afterSwapClick = await page.evaluate(() => window.readHudState());
    assert.equal(afterSwapClick.widget.zaohuaEssence, 0, '旧青龙按钮被偷换到朱雀后绝不可执行写入或发25');
    assert.match(await page.locator('[role="status"]').filter({ hasText: '待核对' }).first().innerText(), /朱雀阵眼.*剑痴/);

    // Restore original slot_2 intent and cold-reload to confirm normal slot_2 recovery!
    await page.evaluate(async (snap) => {
      window._diskState.diskMeta.daoyuan_l2_widgets_v1['tianming-zaohua-tai'] = snap;
      await window.coldReloadHud();
    }, savedBackup);
    await page.locator('[data-tmzh-reconcile="finalize"]').click();
    await page.waitForFunction(() => window.readHudState().widget.zaohuaEssence === 25);

    const recovered = await page.evaluate(() => window.readHudState());
    assert.equal(recovered.writes, 1, '绝不重复写原卡');
    assert.equal(recovered.widget.slots.slot_2.fortuneName, '剑痴');
    assert.equal(recovered.widget.slots.slot_1.fortuneName, '');
    assert.equal(recovered.diskWidget.slots.slot_2.fortuneName, '剑痴');
    assert.equal(recovered.diskWidget.zaohuaEssence, 25);
    assert.equal(recovered.widget.v2.lingxiIntent, null);
    assert.equal(await page.locator('[data-tmzh-reconcile]').count(), 0);
    assert.equal(await panel.locator('[data-tmzh-quick-equip]').isDisabled(), false);

    // 3. Legacy Floor 39 intent where card already has 造化台借调 -> NO reconcile button, stays protected, guidance visible, ab09c88 buttons work!
    await page.evaluate(() => window.bootScene({
      chatId: 'hud-f39-legacy',
      seals: 4,
      stat: {
        世界: { 当前地点: '青云宗', 当前时间: '3726年4月10日', 危机程度: '无' },
        主角: {
          姓名: '陆尘', 性别: '男', 年龄: 22, 境界: '化神期（DC:97）', 生命: 100,
          储物袋: { 下品灵石: { 数量: 100 } },
          气运: { 剑痴: { 类型: '被动', 效果: '天生剑胎，剑道天赋极高', 使用状态: '常驻', 压制状态: '造化台借调' } },
        },
        人物: { 灵汐: { 性别: '女', 头衔: '本命器灵', 境界: '化神期（DC:97）', 好感: 65, 关系阶段: '本命器灵', 生命: 100, 灵力: 100, 修为: 0, 道心: 90, 性格: '护短', 描述: '主角识海本命器灵灵汐' } },
        道侣: {}, 玉简: {}, 灵宠: {},
      },
      seedState: {
        schemaVersion: 4,
        actStage: 0,
        zaohuaEssence: 0,
        v2: {
          version: 2,
          rev: 1,
          lastOpId: 'w01-borrow-0-legacy-intent',
          lingxiIntent: {
            actionId: 'w01-borrow-0-legacy',
            kind: 'borrow',
            floor: '39',
            swipe: '0',
            status: 'needs_review',
            keys: ['剑痴'],
            beforeEssence: 0,
            afterEssence: 25,
          },
          floorJournal: {
            version: 2,
            chatId: 'hud-f39-legacy',
            widgetId: 'tianming-zaohua-tai',
            latestFloor: 39,
            earliestRecordedFloor: 39,
            entries: {
              39: {
                floor: 39,
                swipeId: '0',
                preState: { schemaVersion: 4, actStage: 0, zaohuaEssence: 0 },
                operations: [{ actionId: 'w01-borrow-0-legacy', swipeId: '0', sourceIds: ['dy555_normal_269'], summary: 'w01-borrow-0-legacy-intent' }],
              },
            },
          },
        },
      },
    }));
    const statusText = await page.locator('[role="status"]').filter({ hasText: '待核对' }).first().innerText();
    assert.match(statusText, /原有 0 灵韵，预计余 25/);
    assert.match(statusText, /备份/);
    assert.doesNotMatch(statusText, /重生成|自动恢复/);
    assert.equal(await page.locator('[data-tmzh-reconcile]').count(), 0, '证据不足禁止提供一键解锁或补奖');
    assert.equal(await page.locator('[data-tmzh-recheck]').count(), 1, '保留只读复查按钮');
    assert.equal(await panel.locator('[data-fate-open="draw"]').isDisabled(), false);
    assert.equal(await panel.locator('[data-fate-open="heart-seal"]').isDisabled(), false);
    await page.locator('[data-tmzh-recheck]').click();
    assert.equal((await page.evaluate(() => window.readHudState())).widget.zaohuaEssence, 0);

    // 4. UI Blocker #1: stale readback > 205ms renders read-only recheck ONLY (no unlock button!)
    await page.evaluate(() => window.bootScene({
      chatId: 'hud-f39-stale',
      staleReadback: true,
    }));
    await page.locator('[data-select-slot="slot_2"]').click();
    await page.locator('[data-tmzh-equip="slot_2"]').click();
    await page.locator('[data-tmzh-pick="剑痴"]').click();
    await page.locator('[data-tmzh-confirm]').click();
    await page.waitForFunction(() => window.readHudState().widget.v2?.lingxiIntent?.writeState === 'write_ok_unconfirmed');
    assert.equal(await page.locator('[data-tmzh-reconcile]').count(), 0, '读回未确认禁止显示解锁按钮');
    assert.equal(await page.locator('[data-tmzh-recheck]').count(), 1, '显示只读复查按钮');
    // Once real readback catches up and user clicks read-only recheck -> banner upgrades to finalize without mutating
    await page.evaluate(() => { window._diskState.staleStat = null; });
    await page.locator('[data-tmzh-recheck]').click();
    assert.equal(await page.locator('[data-tmzh-reconcile="finalize"]').count(), 1);
    assert.equal((await page.evaluate(() => window.readHudState())).widget.zaohuaEssence, 0);

    // 5. UI Blocker #2: button rendered for clear_not_written; card changes before click -> click ONLY refreshes, does NOT execute finalize (+25)!
    await page.evaluate(() => window.bootScene({
      chatId: 'hud-f39-pinned-ui',
      rejectCard: true,
    }));
    await page.locator('[data-select-slot="slot_2"]').click();
    await page.locator('[data-tmzh-equip="slot_2"]').click();
    await page.locator('[data-tmzh-pick="剑痴"]').click();
    await page.locator('[data-tmzh-confirm]').click();
    await page.waitForFunction(() => window._s.querySelector('[data-tmzh-reconcile="clear_not_written"]') != null);
    // Simulate delayed write landing BEFORE user clicks the rendered clear_not_written button
    await page.evaluate(() => {
      const intent = window.readHudState().widget.v2.lingxiIntent;
      const card = window._ctx.chat[39].variables[0].stat_data;
      card.主角.气运.剑痴.压制状态 = '造化台借调';
      card.人物.灵汐 = structuredClone(intent.expectedCard.npc);
      card.玉简.灵汐 = structuredClone(intent.expectedCard.jade);
    });
    await page.locator('[data-tmzh-reconcile="clear_not_written"]').click();
    const afterStaleClick = await page.evaluate(() => window.readHudState());
    assert.equal(afterStaleClick.widget.zaohuaEssence, 0, '过期解除锁定按钮绝不能变成补发25');
    assert.ok(afterStaleClick.widget.v2.lingxiIntent, '过期点击不得清锁');
    assert.equal(await page.locator('[data-tmzh-reconcile="finalize"]').count(), 1, '应刷新为最新补全提示');

    // 6. UI Finding ②: { ok: false, needsReview: true, reason: '写入结果未知' } MUST NOT show unlock button!
    await page.evaluate(() => window.bootScene({
      chatId: 'hud-f39-unknown-reject',
      unknownRejectCard: true,
    }));
    await page.locator('[data-select-slot="slot_2"]').click();
    await page.locator('[data-tmzh-equip="slot_2"]').click();
    await page.locator('[data-tmzh-pick="剑痴"]').click();
    await page.locator('[data-tmzh-confirm]').click();
    await page.waitForFunction(() => Boolean(window.readHudState().widget.v2?.lingxiIntent));
    assert.equal(await page.locator('[data-tmzh-reconcile]').count(), 0, '写入结果未知绝不能显示解除锁定按钮');
    assert.equal(await page.locator('[data-tmzh-recheck]').count(), 1);

    // Switch chat -> still protected and zero cross-chat mutation
    await page.evaluate(() => window.coldReloadHud({ chatId: 'other-chat' }));
    assert.equal(await page.locator('[data-tmzh-reconcile]').count(), 0);

    assert.deepEqual(errors, []);
    console.log('W01 real HUD review recovery PASS');
  } finally {
    await browser.close();
  }
})().catch(err => {
  console.error(err);
  process.exitCode = 1;
});
