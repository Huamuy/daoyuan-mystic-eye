// Real W02 and registry. No host, network, or test-save files.
const assert = require('node:assert/strict');
const path = require('node:path');
const { launch } = require('./hudFixture.cjs');

async function scenario(page, mode) {
  return page.evaluate(async (mode) => {
    const { createStHostAdapter } = await import('/core/stHostAdapter.js');
    const registry = await import('/modules/l2WidgetRegistry.js');
    const widget = (await import('/modules/l2Widgets/xiuzhen-chat-group.js')).default;
    registry.clearL2Widgets();
    const w = registry.registerL2Widget(widget);
    const stat = {
      世界: { 当前时间: '太初历·卯时', 当前地点: '青云宗' },
      主角: {
        姓名: '测试', 性别: '男', 境界: '化神期（DC:97）', 生命: 100, 修为: 80, 储物袋: {},
        灵石: { 下品灵石: 12000, 中品灵石: 0, 上品灵石: 0, 极品灵石: 0, 仙灵石: 0 },
        气运: { '真·诸天聊天群': { id: 'dy555_true_12', 类型: '系统', 使用状态: '常驻', 压制状态: '正常' } },
      },
      道侣: {}, 人物: {}, 玉简: {}, 灵宠: {},
    };
    const msg = {
      is_user: false, mes: 'A', swipe_id: 0, swipes: ['A', 'B'],
      variables: [
        { stat_data: stat, dy_qiyun: { schemaVersion: 1, widgets: { [w.id]: { initialized: true, points: 300 } } } },
        { stat_data: structuredClone(stat) },
      ],
    };
    const ctx = {
      chatId: 'recovery-' + mode, name2: '《道渊》v5.7.1', extensionSettings: {}, chatMetadata: {},
      chat: [{ is_user: true, mes: '开局', variables: [{}] }, msg], saveMetadata: async () => true,
    };
    let cards = 0, floors = 0;
    const notes = [];
    const bucket = () => msg.variables[msg.swipe_id];
    const win = {
      SillyTavern: { getContext: () => ctx },
      Mvu: {
        getMvuData: () => structuredClone(bucket()), isDuringExtraAnalysis: () => false,
        async replaceMvuData(next) { cards++; msg.variables[msg.swipe_id] = structuredClone(next); },
      },
      TavernHelper: {
        getVariables: () => structuredClone(bucket()),
        async updateVariablesWith(fn) {
          if (++floors === 2 && mode !== 'parallel') throw Error('injected failure after reward');
          return msg.variables[msg.swipe_id] = structuredClone(fn(structuredClone(bucket())));
        },
      },
    };
    const host = createStHostAdapter({ win, lazyManifestOverride: [] });
    const roots = [];
    function mount() {
      const deps = {
        side: 'user', actualSide: 'user', chatId: ctx.chatId, isDaoyuan: true,
        hasFloorVariableCapability: () => true, getStContext: () => ctx, getActiveChatId: () => ctx.chatId,
        getParallelFloorState: () => host.getSnapshot().fateState.parallelFloorState,
        getStatData: () => host.getSnapshot().statData,
        getWidgetState: host.getL2WidgetState, setWidgetState: host.setL2WidgetState,
        mutateStatData: host.mutateStatDataSafeViaMvu,
        notify: (level, text) => notes.push({ level, text }),
      };
      const root = document.body.appendChild(document.createElement('div'));
      const dispose = w.mount(root, registry.createL2WidgetBridge(w, deps), {
        side: 'user', fateState: host.getSnapshot().fateState,
      });
      roots.push(() => { dispose?.(); root.remove(); });
      root.querySelector('[data-channel="sect"]').click();
      return () => root.querySelector(mode === 'redeem' ? '[data-redeem-id="pts_talisman"]' : '[data-act="signin"]').click();
    }
    const read = () => msg.variables.map(({ stat_data, dy_qiyun }) => [
      stat_data.主角.灵石.下品灵石, dy_qiyun?.widgets?.[w.id]?.points ?? null,
      stat_data.主角.储物袋.九转护心符?.数量 || 0,
    ]);
    async function settle() {
      const start = performance.now();
      while (!notes.length || !/补录缺失|success/.test(notes.at(-1).level + notes.at(-1).text)) {
        if (performance.now() - start > 3000) throw Error(JSON.stringify(notes));
        await new Promise(r => setTimeout(r, 15));
      }
      notes.length = 0;
    }
    try {
      const first = mount();
      const other = mode === 'parallel' && mount();
      first();
      if (other) other();
      await settle();
      const partial = read();
      if (mode === 'parallel') {
        await new Promise(r => setTimeout(r, 180));
      } else {
        roots.pop()();
        msg.variables = JSON.parse(JSON.stringify(msg.variables));
        if (mode === 'swipe') msg.swipe_id = 1;
        mount()();
        await settle();
      }
      const next = read();
      if (mode !== 'parallel') {
        roots.pop()();
        msg.swipe_id = 0;
        mount()();
        await settle();
      }
      return { partial, next, final: read(), cards };
    } finally {
      for (const dispose of roots) dispose();
      host.destroy();
    }
  }, mode);
}

(async () => {
  const browser = await launch();
  try {
    for (const mode of ['parallel', 'swipe', 'redeem']) {
      const page = await browser.newPage();
      const errors = [];
      page.on('pageerror', err => errors.push(err.message));
      await page.route('**/*', route => {
        const u = new URL(route.request().url());
        if (u.origin !== 'https://recovery.test') return route.abort();
        if (u.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<body></body>' });
        if (!/^\/(core|modules)\/(l2Widgets\/)?[\w-]+\.js$/.test(u.pathname)) return route.abort();
        return route.fulfill({ path: path.join(__dirname, '../..', u.pathname), contentType: 'text/javascript' });
      });
      await page.goto('https://recovery.test/');
      const r = await scenario(page, mode);
      assert.deepEqual(errors, []);
      if (mode === 'parallel') {
        assert.equal(r.cards, 1);
        assert.deepEqual(r.final[0], [12060, 335, 0]);
      } else if (mode === 'swipe') {
        assert.deepEqual(r.partial[0], [12060, 300, 0]);
        assert.deepEqual(r.next[1], [12060, 35, 0]);
        assert.deepEqual(r.final, [[12060, 335, 0], [12060, 35, 0]]);
        assert.equal(r.cards, 2);
      } else {
        assert.deepEqual(r.partial[0], [12000, 300, 1]);
        assert.deepEqual(r.next[0], [12000, 270, 1]);
        assert.deepEqual(r.final[0], [12000, 240, 2]);
        assert.equal(r.cards, 2);
      }
      console.log('PASS', mode, JSON.stringify(r));
      await page.close();
    }
  } finally {
    await browser.close();
  }
})().catch(err => { console.error(err); process.exitCode = 1; });
