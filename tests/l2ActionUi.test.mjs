import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test, { afterEach, beforeEach } from 'node:test';
import {
  TEMPLATE_VARIANTS,
  bindL2ActionStatusBar,
  collectVisibleActionItems,
  createL2TemplateShell,
  renderL2ActionBar,
} from '../modules/l2ActionBar.js';
import { HUD_LAYOUT_CSS } from '../modules/hudLayoutStyles.js';
import { createFortuneSession, eligibleTargets } from '../modules/fortuneSession.js';
import { FORTUNE_ROUTES as rows } from '../modules/fortuneRoutes.js';
import {
  ACTION_STATUSES,
  clearL2Widgets,
  clearWidgetPendingBuffer,
  createL2WidgetBridge,
  invalidateFortuneActions,
  registerL2Widget,
} from '../modules/l2WidgetRegistry.js';

function createMiniDom() {
  class MiniEl {
    constructor(tag) {
      this.tagName = tag.toUpperCase();
      this.className = '';
      this.textContent = '';
      this.children = [];
      this.attributes = {};
      this.dataset = {};
      this.listeners = {};
      this.disabled = false;
      this.scrollHeight = 400;
      this.clientHeight = 200;
      this.scrollTop = 0;
    }
    appendChild(child) {
      this.children.push(child);
      return child;
    }
    prepend(child) {
      this.children.unshift(child);
      return child;
    }
    querySelectorAll() {
      return [];
    }
    setAttribute(k, v) { this.attributes[k] = String(v); }
    addEventListener(ev, fn) {
      if (!this.listeners[ev]) this.listeners[ev] = [];
      this.listeners[ev].push(fn);
    }
    click() {
      for (const fn of this.listeners.click || []) fn({ target: this });
    }
    findAll(pred, acc = []) {
      if (pred(this)) acc.push(this);
      for (const c of this.children) c.findAll(pred, acc);
      return acc;
    }
  }
  return { createElement: (tag) => new MiniEl(tag) };
}

beforeEach(() => {
  clearL2Widgets();
  clearWidgetPendingBuffer();
});

afterEach(() => {
  clearL2Widgets();
  clearWidgetPendingBuffer();
});

test('C6-UI-01: action bar renders plain text only (XSS-safe), wires single-item cancel/retry/review, and returns null when empty', () => {
  const doc = createMiniDom();
  assert.equal(renderL2ActionBar(doc, []), null);

  const cancelled = [];
  const retried = [];
  const reviewed = [];
  const bar = renderL2ActionBar(
    doc,
    [
      {
        kind: 'action',
        actionId: 'a-1',
        widgetId: 'xiuzhen-chat-group',
        widgetTitle: '诸天聊天群',
        status: ACTION_STATUSES.QUEUED,
        statusLabel: '待发送',
        summary: '<img src=x onerror=alert(1)>普通纯文本',
        cost: '10 灵石',
      },
      {
        kind: 'action',
        actionId: 'a-2',
        widgetId: 'xiuzhen-chat-group',
        widgetTitle: '诸天聊天群',
        status: ACTION_STATUSES.RETRYABLE,
        statusLabel: '可重试',
        summary: '超时项',
        lastError: 'timeout',
      },
      {
        kind: 'action',
        actionId: 'a-3',
        widgetId: 'xiuzhen-chat-group',
        widgetTitle: '诸天聊天群',
        status: ACTION_STATUSES.NEEDS_REVIEW,
        statusLabel: '待核对',
        summary: '中断项',
      },
    ],
    {
      onCancel: (item) => cancelled.push(item.actionId),
      onRetry: (item) => retried.push(item.actionId),
      onReview: (item, spec) => reviewed.push([item.actionId, spec?.resolution]),
    }
  );

  // Verify raw HTML string is placed strictly in textContent, zero <img> elements created!
  assert.equal(bar.findAll((n) => n.tagName === 'IMG').length, 0);
  const summaries = bar.findAll((n) => n.className.includes('nyp-l2-action-summary'));
  assert.equal(summaries[0].textContent, '<img src=x onerror=alert(1)>普通纯文本');

  // Trigger single-item cancel, retry, and two-step explicit review (never silent discard on first click!)
  const buttons = bar.findAll((n) => n.tagName === 'BUTTON');
  buttons.find((b) => b.textContent === '撤销').click();
  buttons.find((b) => b.textContent === '重试').click();
  buttons.find((b) => b.textContent === '核对状态').click();
  assert.equal(reviewed.length, 0);
  buttons.find((b) => b.textContent === '确认未生效并释放').click();

  assert.deepEqual(cancelled, ['a-1']);
  assert.deepEqual(retried, ['a-2']);
  assert.deepEqual(reviewed, [['a-3', 'discard']]);
});

test('C6-UI-02: unauthorized restricted actions NEVER leak into collectVisibleActionItems', async () => {
  const w = registerL2Widget({
    id: 'daoqu-yudie',
    version: '1.0.6',
    title: '道躯玉牒',
    icon: '玉',
    side: 'both',
    matchMode: 'all',
    matchFortunes: [rows[325].name, rows[353].name, rows[381].name],
    mount() {},
  });
  const session = createFortuneSession(invalidateFortuneActions);
  const stat = {
    世界: { 当前地点: '测试' },
    主角: {
      姓名: '主角',
      性别: '女',
      年龄: 26,
      气运: Object.fromEntries([325, 353, 381].map((i) => [rows[i].name, { id: rows[i].id, 效果: rows[i].cardText }])),
    },
    人物: { 云舒: { 性别: '女', 年龄: 25, 在场: true } },
    道侣: {},
    灵宠: {},
  };
  let info = session.attach(stat, { isDaoyuan: true, chatId: 'chat-ui', floor: 1, nextFloor: 2, swipe: 0, inScene: { 云舒: true } });
  const refs = eligibleTargets(stat).map((t) => t.ref);
  info.apply({ permission: true, heroAdult: true, targets: refs, orientations: refs });
  info = session.attach(stat, { isDaoyuan: true, chatId: 'chat-ui', floor: 1, nextFloor: 2, swipe: 0, inScene: { 云舒: true } });

  const b = createL2WidgetBridge(w, {
    chatId: 'chat-ui',
    side: 'char',
    actualSide: 'char',
    targetCharName: '云舒',
    getStatData: () => stat,
    notify: () => {},
  });
  assert.equal((await b.enqueueAction({ kind: 'scan_single', targetName: '云舒', targetKey: 'char::云舒', targetSide: 'char' })).ok, true);
  assert.equal(collectVisibleActionItems(stat, { side: 'char', targetCharName: '云舒' }).length, 1);

  // Revoke permission -> zero visible items, zero counts
  info.apply({ permission: false });
  session.attach(stat, { isDaoyuan: true, chatId: 'chat-ui', floor: 1, nextFloor: 2, swipe: 0, inScene: { 云舒: true } });
  assert.equal(collectVisibleActionItems(stat, { side: 'char', targetCharName: '云舒' }).length, 0);
});

test('C6-UI-03: A–D template shells construct fixed header/scroll-body/footer, B preserves reading scroll position, and CSS respects 1C guardrails', () => {
  const doc = createMiniDom();
  for (const code of ['A', 'B', 'C', 'D']) {
    const shell = createL2TemplateShell(doc, { variant: code, title: `样板 ${code}`, meta: '已核实' });
    assert.equal(shell.root.dataset.tplVariant, code);
    assert.equal(shell.spec.code, TEMPLATE_VARIANTS[code].code);
    assert.equal(shell.root.children.length, 3);
  }

  // Variant B reading scroll guard: scrolled up reading history MUST NOT yank to bottom
  const bShell = createL2TemplateShell(doc, { variant: 'B', title: '诸天传讯' });
  bShell.body.scrollHeight = 1000;
  bShell.body.clientHeight = 300;
  bShell.body.scrollTop = 100; // reading older messages
  const resReading = bShell.appendStreamItem(doc.createElement('div'));
  assert.equal(resReading.autoScrolled, false);
  assert.equal(bShell.body.scrollTop, 100);

  // Near bottom -> auto-scrolls cleanly
  bShell.body.scrollTop = 690;
  const resBottom = bShell.appendStreamItem(doc.createElement('div'));
  assert.equal(resBottom.autoScrolled, true);
  assert.equal(bShell.body.scrollTop, 1000);

  // CSS guardrails in added 1C block: zero bare @media, mobile backdrop-filter: none, 44px touch targets,
  // valid font declarations (no illegal `inherit` in font shorthand), and real `--nyp-*` theme tokens.
  const c1Block = HUD_LAYOUT_CSS.slice(HUD_LAYOUT_CSS.indexOf('/* Stage 1C:'));
  assert.equal(/@media\s*\(/i.test(c1Block), false);
  assert.equal(/font:\s*[^;]*\binherit\b/i.test(c1Block), false);
  assert.equal(c1Block.includes('--nyp-bg-panel'), false);
  assert.ok(c1Block.includes('var(--nyp-bg1'));
  assert.ok(c1Block.includes('var(--nyp-bg2'));
  assert.ok(c1Block.includes('var(--nyp-border'));
  assert.ok(c1Block.includes('backdrop-filter: none'));
  assert.ok(c1Block.includes('min-height: 44px'));
  assert.ok(c1Block.includes('min-width: 44px'));

  // Production entry `index.js` must NEVER import verification pages or test fixtures
  const indexSrc = fs.readFileSync(path.resolve('index.js'), 'utf8');
  assert.equal(/verify-1c|serve-1c|tests\//i.test(indexSrc), false);
});

test('C6-UI-04: bindL2ActionStatusBar live-HUD default handlers mutate real actionLedger without custom callbacks', async () => {
  const w = registerL2Widget({
    id: 'tianming-zaohua-tai',
    version: '1.0.0',
    title: '天命造化台',
    icon: '台',
    side: 'user',
    matchMode: 'any',
    matchFortunes: [],
    mount() {},
  });
  const session = createFortuneSession(invalidateFortuneActions);
  const stat = {
    世界: { 当前地点: '测试' },
    主角: { 姓名: '主角', 性别: '女', 年龄: 25, 气运: {} },
    人物: {},
    道侣: {},
    灵宠: {},
  };
  session.attach(stat, { isDaoyuan: true, chatId: 'chat-live-bar', floor: 1, nextFloor: 2, swipe: 0, inScene: {} });

  const b = createL2WidgetBridge(w, {
    chatId: 'chat-live-bar',
    side: 'user',
    actualSide: 'user',
    getStatData: () => stat,
    notify: () => {},
  });
  assert.equal((await b.enqueueAction({ kind: 'zaohua.enhance', text: '默认桥待撤销项' })).ok, true);
  assert.equal(b.setDraft({ kind: 'zaohua.enhance', input: { text: '默认桥草稿' } }).ok, true);
  assert.equal(collectVisibleActionItems(stat, { side: 'user' }).length, 2);

  const doc = createMiniDom();
  const pane = doc.createElement('div');
  pane.ownerDocument = doc;
  const refreshCalls = [];
  bindL2ActionStatusBar(pane, 'right', {
    snap: { statData: stat },
    hostAdapter: { getSnapshot: () => ({ statData: stat }), getSettings: () => ({ extraApiEnabled: false }) },
    refresh: async (...args) => { refreshCalls.push(args); },
  });

  const buttons = pane.findAll((n) => n.tagName === 'BUTTON');
  buttons.find((btn) => btn.textContent === '撤销').click();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(collectVisibleActionItems(stat, { side: 'user' }).length, 1);

  buttons.find((btn) => btn.textContent === '取消草稿').click();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(collectVisibleActionItems(stat, { side: 'user' }).length, 0);
  assert.equal(refreshCalls.length, 2);
  assert.equal(refreshCalls[0][0], true);
});
