/**
 * PLAN v2 Independent Counter-Example & Contract Suite (R01–R15 + P2-01)
 *
 * Designed by independent verifier (qa-verifier):
 * - Supports `DAOYUAN_TEST_REPO` env override so the exact same test file can be
 *   executed byte-for-byte against pre-fix baseline `4fb87b1` (proving RED failure)
 *   and post-fix repository (proving GREEN pass).
 * - Every test category verifies real module call chains and includes counter-example
 *   red-judgment capabilities (Engineering Quality Rule #4).
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = process.env.DAOYUAN_TEST_REPO
  ? path.resolve(process.env.DAOYUAN_TEST_REPO)
  : path.resolve(__dirname, '..');

async function importRepo(relPath) {
  return import(pathToFileURL(path.join(REPO_ROOT, relPath)).href);
}

function readRepoText(relPath) {
  return readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
}

function stripCommentsForScan(src) {
  return String(src || '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:\\])\/\/[^\n]*/g, '$1');
}

function scanSilentEmptyCatch(src) {
  const cleaned = stripCommentsForScan(src);
  const hits = [];
  const re = /catch\s*(?:\([^)]*\))?\s*\{\s*\}/g;
  let m;
  while ((m = re.exec(cleaned)) !== null) {
    hits.push(m[0]);
  }
  return hits;
}

function createMiniDom() {
  class MiniClassList {
    constructor() {
      this._set = new Set();
    }
    _sync(str) {
      this._set = new Set(String(str || '').split(/\s+/).filter(Boolean));
    }
    add(...cls) {
      cls.forEach((c) => c && this._set.add(c));
    }
    remove(...cls) {
      cls.forEach((c) => this._set.delete(c));
    }
    toggle(c, force) {
      const next = force === undefined ? !this._set.has(c) : Boolean(force);
      if (next) this._set.add(c);
      else this._set.delete(c);
      return next;
    }
    contains(c) {
      return this._set.has(c);
    }
    toString() {
      return [...this._set].join(' ');
    }
  }

  class MiniElement {
    constructor(tagName, ownerDocument) {
      this.tagName = String(tagName || 'DIV').toUpperCase();
      this.nodeType = 1;
      this.ownerDocument = ownerDocument;
      this.attributes = new Map();
      this.dataset = new Proxy(
        {},
        {
          get: (_, prop) =>
            this.attributes.get('data-' + String(prop).replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())),
          set: (_, prop, val) => {
            this.attributes.set(
              'data-' + String(prop).replace(/[A-Z]/g, (m) => '-' + m.toLowerCase()),
              String(val),
            );
            return true;
          },
        },
      );
      this.classList = new MiniClassList();
      this.style = {
        setProperty(k, v) {
          this[k] = v;
        },
        removeProperty(k) {
          delete this[k];
        },
      };
      this.children = [];
      this.parentNode = null;
      this._innerHTML = '';
      this._textContent = '';
      this.value = '';
      this.checked = false;
      this.disabled = false;
      this.scrollTop = 0;
      this.scrollHeight = 100;
      this.clientWidth = 320;
      this.clientHeight = 480;
      this._listeners = new Map();
    }
    get isConnected() {
      let cur = this;
      while (cur.parentNode) cur = cur.parentNode;
      return cur === this.ownerDocument?.body;
    }
    get id() {
      return this.attributes.get('id') || '';
    }
    set id(v) {
      this.attributes.set('id', String(v));
    }
    get className() {
      return this.classList.toString();
    }
    set className(v) {
      this.classList._sync(v);
      this.attributes.set('class', String(v));
    }
    get innerHTML() {
      if (this.children.length > 0 && !this._innerHTML) {
        return this.children.map((c) => c.outerHTML).join('');
      }
      return this._innerHTML + this.children.map((c) => c.outerHTML).join('');
    }
    set innerHTML(v) {
      this._innerHTML = String(v ?? '');
      this.children = [];
    }
    get outerHTML() {
      const attrs = [];
      for (const [k, val] of this.attributes.entries()) attrs.push(`${k}="${val}"`);
      if (this.className && !this.attributes.has('class')) attrs.push(`class="${this.className}"`);
      const tag = this.tagName.toLowerCase();
      return `<${tag}${attrs.length ? ' ' + attrs.join(' ') : ''}>${this.innerHTML || this._textContent}</${tag}>`;
    }
    get textContent() {
      const childText = this.children.map((c) => c.textContent).join('');
      return (this._textContent || this._innerHTML.replace(/<[^>]+>/g, '')) + childText;
    }
    set textContent(v) {
      this._textContent = String(v ?? '');
      this._innerHTML = '';
      this.children = [];
    }
    setAttribute(k, v) {
      const key = String(k);
      const val = String(v);
      this.attributes.set(key, val);
      if (key === 'class') this.classList._sync(val);
    }
    getAttribute(k) {
      return this.attributes.has(k) ? this.attributes.get(k) : null;
    }
    hasAttribute(k) {
      return this.attributes.has(k);
    }
    removeAttribute(k) {
      this.attributes.delete(k);
    }
    appendChild(child) {
      if (!child) return child;
      if (child.parentNode) child.remove();
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    append(...nodes) {
      for (const n of nodes) {
        if (typeof n === 'string') this._textContent += n;
        else this.appendChild(n);
      }
    }
    replaceChildren(...nodes) {
      for (const c of this.children) c.parentNode = null;
      this.children = [];
      this._innerHTML = '';
      for (const n of nodes) this.appendChild(n);
    }
    remove() {
      if (!this.parentNode) return;
      const idx = this.parentNode.children.indexOf(this);
      if (idx >= 0) this.parentNode.children.splice(idx, 1);
      this.parentNode = null;
    }
    getRootNode() {
      let cur = this;
      while (cur.parentNode) cur = cur.parentNode;
      return cur;
    }
    getBoundingClientRect() {
      return {
        width: this.clientWidth,
        height: this.clientHeight,
        top: 0,
        left: 0,
        right: this.clientWidth,
        bottom: this.clientHeight,
      };
    }
    matches(selector) {
      const parts = String(selector || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      return parts.some((sel) => {
        if (sel.startsWith('#')) return this.id === sel.slice(1);
        if (sel.startsWith('.')) return this.classList.contains(sel.slice(1));
        const attrMatch = sel.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
        if (attrMatch) {
          const [, name, val] = attrMatch;
          if (!this.hasAttribute(name)) return false;
          return val === undefined ? true : this.getAttribute(name) === val;
        }
        return this.tagName.toLowerCase() === sel.toLowerCase();
      });
    }
    closest(selector) {
      let cur = this;
      while (cur && cur.nodeType === 1) {
        if (cur.matches(selector)) return cur;
        cur = cur.parentNode;
      }
      return null;
    }
    querySelectorAll(selector) {
      const out = [];
      const walk = (node) => {
        for (const c of node.children || []) {
          if (c.matches(selector)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
    addEventListener(type, fn) {
      if (typeof fn !== 'function') return;
      const list = this._listeners.get(type) || [];
      list.push(fn);
      this._listeners.set(type, list);
    }
    removeEventListener(type, fn) {
      const list = this._listeners.get(type);
      if (!list) return;
      this._listeners.set(type, list.filter((f) => f !== fn));
    }
    dispatchEvent(ev) {
      const list = [...(this._listeners.get(ev?.type) || [])];
      for (const fn of list) fn.call(this, ev);
      return true;
    }
    click() {
      this.dispatchEvent({ type: 'click', target: this, currentTarget: this, preventDefault() {}, stopPropagation() {} });
    }
  }

  const doc = {
    activeElement: null,
    body: null,
    head: null,
    createElement(tag) {
      return new MiniElement(tag, doc);
    },
    createDocumentFragment() {
      return new MiniElement('#fragment', doc);
    },
    getElementById(id) {
      return this.body.querySelector('#' + id);
    },
    querySelector(sel) {
      return this.body.querySelector(sel);
    },
    querySelectorAll(sel) {
      return this.body.querySelectorAll(sel);
    },
    addEventListener(type, fn) {
      this.body.addEventListener(type, fn);
    },
    removeEventListener(type, fn) {
      this.body.removeEventListener(type, fn);
    },
  };
  doc.body = new MiniElement('body', doc);
  doc.head = new MiniElement('head', doc);
  return { doc, MiniElement };
}

function makeBaseStat(overrides = {}) {
  return structuredClone({
    世界: { 当前地点: '青云宗外门', 当前时间: '初秋午后', 危机程度: '低' },
    主角: {
      姓名: '林舟',
      性别: '男',
      年龄: 24,
      境界: '化神期（DC:97）',
      生命: 100,
      修为: 120,
      储物袋: { 下品灵石: { 数量: 5000 } },
      气运: {
        剑痴: { id: 'dy555_normal_269', 类型: '被动', 使用状态: '常驻', 压制状态: '正常' },
        重瞳者: { id: 'dy555_normal_270', 类型: '被动', 使用状态: '常驻', 压制状态: '正常' },
        '真·诸天聊天群': { id: 'dy555_true_12', 类型: '系统', 使用状态: '常驻', 压制状态: '正常' },
        好感度显示: { id: 'dy555_ero_male_325', 类型: '被动', 使用状态: '常驻', 压制状态: '正常' },
        调教宗师: { id: 'dy555_ero_male_332', 类型: '被动', 使用状态: '常驻', 压制状态: '正常' },
        弱点看破: { id: 'dy555_ero_male_353', 类型: '被动', 使用状态: '常驻', 压制状态: '正常' },
        弱点识破: { id: 'dy555_ero_male_381', 类型: '被动', 使用状态: '常驻', 压制状态: '正常' },
        淫纹刻印: { id: 'dy555_ero_male_346', 类型: '被动', 使用状态: '常驻', 压制状态: '正常' },
      },
    },
    人物: {},
    道侣: {
      苏晚晴: { 性别: '女', 境界: '元婴中期（DC:75）', 好感: 90, 亲密: 88, 外观: '白衣胜雪', 状态: '同行', 在场: true },
    },
    玉简: {},
    灵宠: {},
    ...overrides,
  });
}

const SCENE_TAG = '<MysticEyeData>{"在场":{"苏晚晴":{"性别":"女"}}}</MysticEyeData>';

function assertBlockedOrStale(res, expectedStatuses, label) {
  assert.equal(res?.ok, false, `${label}: expected ok=false, got ${JSON.stringify(res)}`);
  assert.ok(
    expectedStatuses.includes(res?.status),
    `${label}: expected status in [${expectedStatuses.join(', ')}], got ${JSON.stringify(res)}`,
  );
}

// ---------------------------------------------------------------------------
// R00 · Counter-Example Self-Test (Proves validators reject false-green mocks)
// ---------------------------------------------------------------------------

test('R00 · Counter-example proof: test validators loudly reject false-green / buggy behaviors', () => {
  // 1. Empty catch scanner catches multiline & spaced empty catches, ignores commented/handled catches
  assert.equal(
    scanSilentEmptyCatch('try { a(); } catch {}\ntry { b(); } catch (err) {\n  \n}').length,
    2,
  );
  assert.equal(
    scanSilentEmptyCatch('try { a(); } catch (err) { /* intentional compat */ void err; }').length === 0 ||
      scanSilentEmptyCatch('try { a(); } catch (err) { console.warn(err); }').length === 0,
    true,
  );
  assert.equal(scanSilentEmptyCatch('try { a(); } catch (err) { console.warn(err); }').length, 0);

  // 2. False-green write result rejected by assertBlockedOrStale
  assert.throws(() => assertBlockedOrStale({ ok: true, status: 'applied' }, ['stale'], 'mock-race'));
  assert.throws(() => assertBlockedOrStale({ ok: false, status: 'applied' }, ['failed'], 'mock-noop'));
});

// ---------------------------------------------------------------------------
// R01 · Floor Write Swipe Identity, Switch-Back & Zero-Index Validity (P0-01)
// ---------------------------------------------------------------------------

test('R01 · Switching swipe during wait or inside updater aborts with stale & leaves new swipe and cache untouched', async () => {
  const { createStHostAdapter } = await importRepo('core/stHostAdapter.js');

  const stat = makeBaseStat();
  const chat = [
    { is_user: true, mes: '开局', swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] },
    {
      is_user: false,
      mes: '第1楼回复',
      swipe_id: 0,
      swipes: ['回复A', '回复B'],
      variables: [
        { stat_data: structuredClone(stat), dy_lingxi: { schemaVersion: 1, bond: 31 } },
        { stat_data: structuredClone(stat), dy_lingxi: { schemaVersion: 1, bond: 0 } },
      ],
    },
  ];
  let busy = true;
  const writes = [];
  const ctx = {
    chatId: 'r01-chat',
    name2: '《道渊》v5.7.1',
    extensionSettings: {},
    chatMetadata: {},
    chat,
    saveMetadata: async () => true,
  };
  const th = {
    getVariables({ message_id: i }) {
      const m = ctx.chat[i];
      return structuredClone(m?.variables?.[m.swipe_id] || {});
    },
    async updateVariablesWith(fn, opt) {
      const m = ctx.chat[opt.message_id];
      const before = this.getVariables(opt);
      const next = fn(structuredClone(before));
      m.variables[m.swipe_id] = next;
      writes.push({ floor: opt.message_id, swipe: m.swipe_id, bond: next?.dy_lingxi?.bond ?? null });
      return next;
    },
  };
  const win = {
    SillyTavern: { getContext: () => ({ ...ctx }) },
    TavernHelper: th,
    Mvu: {
      isDuringExtraAnalysis: () => busy,
      getMvuData: ({ message_id: i } = {}) => ctx.chat[i ?? 1].variables[ctx.chat[i ?? 1].swipe_id],
    },
  };

  const host = createStHostAdapter({ win, lazyManifestOverride: [] });
  try {
    // 1) Switch swipe 0 -> 1 while waiting for external analysis to clear
    const pf = host.getSnapshot().fateState.parallelFloorState;
    const pendingReq = pf.ingestReplyXmlAndPatch(
      '<dy_patch>[{"op":"replace","path":"/lingxi/bond","value":47}]</dy_patch>',
      { channel: 'ui-action', force: true },
    );
    await wait(15);
    chat[1].swipe_id = 1;
    host.getSnapshot();
    busy = false;

    const res = await pendingReq;
    assertBlockedOrStale(res, ['stale', 'needs_review'], 'R01 swipe switch during wait');
    assert.equal(chat[1].variables[0].dy_lingxi.bond, 31, 'Original swipe 0 must remain 31');
    assert.equal(chat[1].variables[1].dy_lingxi.bond, 0, 'Active swipe 1 must NEVER receive 47');
    assert.equal(
      host.getSnapshot().fateState.parallelFloorState.lingxi.bond,
      0,
      'Cached parallelFloorState on swipe 1 must stay 0',
    );

    // 2) Switch swipe right before updaterFn executes inside updateVariablesWith
    let flipInsideUpdate = true;
    const origUpdate = th.updateVariablesWith.bind(th);
    th.updateVariablesWith = async (fn, opt) => {
      if (flipInsideUpdate) {
        flipInsideUpdate = false;
        chat[1].swipe_id = 0; // switched inside host commit window before fn() runs
      }
      return origUpdate(fn, opt);
    };
    const pfSwipe1 = host.getSnapshot().fateState.parallelFloorState;
    const resFlip = await pfSwipe1.ingestReplyXmlAndPatch(
      '<dy_patch>[{"op":"replace","path":"/lingxi/bond","value":99}]</dy_patch>',
      { channel: 'ui-action', force: true },
    );
    assertBlockedOrStale(resFlip, ['stale', 'needs_review'], 'R01 swipe flip right before updaterFn');
    assert.equal(chat[1].variables[0].dy_lingxi.bond, 31, 'Swipe 0 must NOT be overwritten by swipe 1 request');

    // 3) Floor #0 & Swipe #0 valid zero-index write must succeed
    ctx.chat = [chat[0]];
    const pfFloor0 = host.getSnapshot().fateState.parallelFloorState;
    assert.equal(pfFloor0.floorIdx, 0);
    assert.equal(pfFloor0.swipeId, 0);
    const resZero = await pfFloor0.ingestReplyXmlAndPatch(
      '<dy_patch>[{"op":"replace","path":"/lingxi/bond","value":66}]</dy_patch>',
      { channel: 'ui-action', force: true },
    );
    assert.equal(resZero.ok, true, `Floor 0 / Swipe 0 write must succeed: ${JSON.stringify(resZero)}`);
    assert.equal(ctx.chat[0].variables[0].dy_lingxi.bond, 66);
  } finally {
    host.destroy();
  }
});

// ---------------------------------------------------------------------------
// R02 · Cross-Chat, Cloned-Chat & Concurrent Multi-Chat Serialization (P0-01)
// ---------------------------------------------------------------------------

test('R02 · Switching to cloned identical-statData chat isolates writes, whispers, and concurrent requests', async () => {
  const { createStHostAdapter } = await importRepo('core/stHostAdapter.js');
  const { queueLingxiWhisper, peekLingxiWhisper, clearLingxiWhisper } = await importRepo('core/promptManager.js');

  const stat = makeBaseStat();
  const makeChat = () => [
    { is_user: true, mes: '开局', swipe_id: 0, variables: [{}] },
    {
      is_user: false,
      mes: '同值克隆楼层',
      swipe_id: 0,
      swipes: ['同值正文'],
      variables: [{ stat_data: structuredClone(stat) }],
    },
  ];
  const chatA = makeChat();
  const chatB = makeChat(); // Cloned chat with identical stat_data & floor structure
  let busy = true;
  const ctx = {
    chatId: 'r02-chat-A',
    name2: '《道渊》v5.7.1',
    extensionSettings: {},
    chatMetadata: {},
    chat: chatA,
    saveMetadata: async () => true,
  };
  const th = {
    getVariables({ message_id: i }) {
      const m = ctx.chat[i];
      return structuredClone(m?.variables?.[m.swipe_id] || {});
    },
    async updateVariablesWith(fn, opt) {
      await wait(10);
      const m = ctx.chat[opt.message_id];
      const next = fn(this.getVariables(opt));
      m.variables[m.swipe_id] = next;
      return next;
    },
  };
  const win = {
    SillyTavern: { getContext: () => ctx },
    TavernHelper: th,
    Mvu: {
      isDuringExtraAnalysis: () => busy,
      getMvuData: () => ctx.chat[1].variables[0],
    },
  };

  clearLingxiWhisper('r02-chat-A');
  clearLingxiWhisper('r02-chat-B');
  queueLingxiWhisper('r02-chat-A', '只属于聊天A的心念');

  const host = createStHostAdapter({ win, lazyManifestOverride: [] });
  try {
    const pfA = host.getSnapshot().fateState.parallelFloorState;
    const reqA = pfA.ingestReplyXmlAndPatch(
      '<dy_patch>[{"op":"replace","path":"/lingxi/bond","value":77}]</dy_patch>',
      { channel: 'ui-action', force: true },
    );
    await wait(15);

    // Switch to cloned Chat B before Chat A's wait finishes, then immediately fire a valid Chat B write
    ctx.chatId = 'r02-chat-B';
    ctx.chat = chatB;
    ctx.chatMetadata = {};
    busy = false;

    const pfB = host.getSnapshot().fateState.parallelFloorState;
    assert.equal(pfB.chatId, 'r02-chat-B');
    assert.equal(peekLingxiWhisper('r02-chat-B'), '', 'Cloned Chat B must have zero leaked whisper from Chat A');

    const reqB = pfB.ingestReplyXmlAndPatch(
      '<dy_patch>[{"op":"replace","path":"/lingxi/bond","value":88}]</dy_patch>',
      { channel: 'ui-action', force: true },
    );

    const [resA, resB] = await Promise.all([reqA, reqB]);
    assertBlockedOrStale(resA, ['stale', 'needs_review'], 'R02 cross-chat stale request A');
    assert.equal(resB.ok, true, `R02 active chat B write should succeed: ${JSON.stringify(resB)}`);
    assert.equal(chatB[1].variables[0].dy_lingxi?.bond, 88, 'Chat B must have 88, never 77 from Chat A');
    assert.equal(chatA[1].variables[0].dy_lingxi?.bond ?? null, null, 'Chat A was not written after switch');
  } finally {
    clearLingxiWhisper('r02-chat-A');
    clearLingxiWhisper('r02-chat-B');
    host.destroy();
  }
});

// ---------------------------------------------------------------------------
// R03 · Floor Delete, Same-Index Message Replacement & Host Destroy (P0-01)
// ---------------------------------------------------------------------------

test('R03 · Replacing message object at same floorIdx or deleting floor invalidates pending write via msgRef check', async () => {
  const { createStHostAdapter } = await importRepo('core/stHostAdapter.js');

  const stat = makeBaseStat();
  const oldMsg1 = {
    is_user: false,
    mes: '旧第1楼消息',
    swipe_id: 0,
    variables: [{ stat_data: structuredClone(stat) }],
  };
  const chat = [{ is_user: true, mes: '开局', swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] }, oldMsg1];
  let busy = true;
  const ctx = {
    chatId: 'r03-chat',
    name2: '《道渊》v5.7.1',
    extensionSettings: {},
    chatMetadata: {},
    chat,
    saveMetadata: async () => true,
  };
  const th = {
    getVariables({ message_id: i }) {
      const m = ctx.chat[i];
      return structuredClone(m?.variables?.[m.swipe_id] || {});
    },
    async updateVariablesWith(fn, opt) {
      const m = ctx.chat[opt.message_id];
      if (!m) return {};
      const next = fn(this.getVariables(opt));
      m.variables[m.swipe_id] = next;
      return next;
    },
  };
  const win = {
    SillyTavern: { getContext: () => ctx },
    TavernHelper: th,
    Mvu: {
      isDuringExtraAnalysis: () => busy,
      getMvuData: ({ message_id: i } = {}) => ctx.chat[i ?? ctx.chat.length - 1]?.variables?.[0],
    },
  };

  const host = createStHostAdapter({ win, lazyManifestOverride: [] });
  try {
    // 1) Same index (floorIdx=1, swipeId=0), but message object is deleted and replaced with brand-new object!
    const pfOld = host.getSnapshot().fateState.parallelFloorState;
    const reqOld = pfOld.ingestReplyXmlAndPatch(
      '<dy_patch>[{"op":"replace","path":"/lingxi/bond","value":123}]</dy_patch>',
      { channel: 'ui-action', force: true },
    );
    await wait(15);
    const replacementMsg1 = {
      is_user: false,
      mes: '重生成替换后的新第1楼消息',
      swipe_id: 0,
      variables: [{ stat_data: structuredClone(stat) }],
    };
    ctx.chat[1] = replacementMsg1;
    busy = false;

    const resOld = await reqOld;
    assertBlockedOrStale(resOld, ['stale', 'needs_review'], 'R03 same-index msgRef replacement');
    assert.equal(
      replacementMsg1.variables[0].dy_lingxi,
      undefined,
      'New message at same floorIdx=1 must NEVER be written by stale request targeting deleted message',
    );

    // Replacement message can still accept valid fresh operations
    const pfNew = host.getSnapshot().fateState.parallelFloorState;
    const resNew = await pfNew.ingestReplyXmlAndPatch(
      '<dy_patch>[{"op":"replace","path":"/lingxi/bond","value":55}]</dy_patch>',
      { channel: 'ui-action', force: true },
    );
    assert.equal(resNew.ok, true);
    assert.equal(replacementMsg1.variables[0].dy_lingxi.bond, 55);

    // 2) Host destroy while write is waiting -> cleanly aborted
    busy = true;
    const reqBeforeDestroy = host.getSnapshot().fateState.parallelFloorState.ingestReplyXmlAndPatch(
      '<dy_patch>[{"op":"replace","path":"/lingxi/bond","value":999}]</dy_patch>',
      { channel: 'ui-action', force: true },
    );
    await wait(10);
    host.destroy();
    busy = false;
    const resDestroyed = await reqBeforeDestroy;
    assert.equal(resDestroyed.ok, false, 'Destroyed host adapter must abort pending write');
    assert.equal(replacementMsg1.variables[0].dy_lingxi.bond, 55);
  } finally {
    host.destroy();
  }
});

// ---------------------------------------------------------------------------
// R04 · Full Floor Variable Preservation, Pure Mvu, #0 Floor & 40ms Lag (P0-02)
// ---------------------------------------------------------------------------

test('R04 · mutateStatDataSafeViaMvu preserves dy_lingxi, dy_qiyun & third-party keys under projection Mvu, pure Mvu, #0 floor, chat scope & 40ms lag', async () => {
  const { createStHostAdapter } = await importRepo('core/stHostAdapter.js');

  for (const lagMs of [0, 40]) {
    const stat = makeBaseStat();
    const initialBucket = {
      stat_data: structuredClone(stat),
      dy_lingxi: { schemaVersion: 1, actStage: 1, zaohuaEssence: 25, bond: 60 },
      dy_qiyun: { schemaVersion: 1, trackers: { swordIntent: 3 }, widgets: { 'daoqu-yudie': { scanCount: 2 } } },
      third_party_plugin_state: { nested: 'must-survive', count: 9 },
    };
    const chat = [
      { is_user: true, mes: '开局', swipe_id: 0, variables: [{}] },
      { is_user: false, mes: '推进', swipe_id: 0, variables: [structuredClone(initialBucket)] },
    ];
    const ctx = {
      chatId: `r04-proj-${lagMs}`,
      name2: '《道渊》v5.7.1',
      extensionSettings: {},
      chatMetadata: {},
      chat,
      saveMetadata: async () => true,
    };
    const win = {
      SillyTavern: { getContext: () => ctx },
      TavernHelper: {
        getVariables: ({ message_id: i }) => structuredClone(ctx.chat[i]?.variables?.[0] || {}),
        updateVariablesWith: async (fn, { message_id: i }) => {
          if (lagMs) await wait(lagMs);
          const next = fn(structuredClone(ctx.chat[i].variables[0]));
          ctx.chat[i].variables[0] = structuredClone(next);
          return next;
        },
      },
      // Projection Mvu.getMvuData ONLY returns stat_data (the exact root cause of P0-02!)
      Mvu: {
        getMvuData: ({ message_id: i } = {}) => ({
          stat_data: structuredClone(ctx.chat[i ?? 1].variables[0].stat_data),
        }),
        async replaceMvuData(next, scope) {
          if (lagMs) await wait(lagMs);
          const idx = scope?.message_id ?? 1;
          ctx.chat[idx].variables[0] = structuredClone(next);
        },
      },
    };

    const host = createStHostAdapter({ win, lazyManifestOverride: [] });
    try {
      const mutRes = await host.mutateStatDataSafeViaMvu((draft) => {
        draft.主角.气运.剑痴.压制状态 = '造化台借调';
      });
      assert.equal(mutRes.ok, true, `R04 lag=${lagMs}ms mutateStatDataSafeViaMvu failed: ${JSON.stringify(mutRes)}`);
      const savedBucket = ctx.chat[1].variables[0];
      assert.equal(savedBucket.stat_data.主角.气运.剑痴.压制状态, '造化台借调');
      assert.equal(
        savedBucket.dy_lingxi?.zaohuaEssence,
        25,
        `R04 lag=${lagMs}ms: dy_lingxi.zaohuaEssence was wiped out by projection Mvu!`,
      );
      assert.equal(savedBucket.dy_qiyun?.trackers?.swordIntent, 3, 'dy_qiyun must be preserved');
      assert.deepEqual(
        savedBucket.third_party_plugin_state,
        { nested: 'must-survive', count: 9 },
        'Unknown third-party floor variable keys must be preserved',
      );
    } finally {
      host.destroy();
    }
  }

  // Pure Mvu WITHOUT TavernHelper on Opening Floor #0!
  {
    const stat0 = makeBaseStat();
    const chat0 = [
      {
        is_user: false,
        mes: '开局第0楼',
        swipe_id: 0,
        variables: [
          {
            stat_data: structuredClone(stat0),
            dy_lingxi: { schemaVersion: 1, actStage: 1, zaohuaEssence: 40 },
            custom_opening_key: 'keep-floor-0',
          },
        ],
      },
    ];
    const ctx0 = {
      chatId: 'r04-pure-mvu-floor0',
      name2: '《道渊》v5.6',
      extensionSettings: {},
      chatMetadata: { variables: { chat_only_flag: 'chat-scope-ok' } },
      chat: chat0,
      saveMetadata: async () => true,
    };
    const win0 = {
      SillyTavern: { getContext: () => ctx0 },
      Mvu: {
        getMvuData: (scope) => {
          if (scope?.type === 'chat') return { stat_data: structuredClone(chat0[0].variables[0].stat_data) };
          return { stat_data: structuredClone(chat0[0].variables[0].stat_data) };
        },
        async replaceMvuData(next, scope) {
          if (scope?.type === 'chat') {
            ctx0.chatMetadata.variables = structuredClone(next);
            return;
          }
          chat0[scope?.message_id ?? 0].variables[0] = structuredClone(next);
        },
      },
    };
    const host0 = createStHostAdapter({ win: win0, lazyManifestOverride: [] });
    try {
      const res0 = await host0.mutateStatDataSafeViaMvu((draft) => {
        draft.主角.生命 = 95;
      });
      assert.equal(res0.ok, true, `Pure Mvu on floor #0 must not be rejected: ${JSON.stringify(res0)}`);
      assert.equal(chat0[0].variables[0].stat_data.主角.生命, 95);
      assert.equal(chat0[0].variables[0].dy_lingxi?.zaohuaEssence, 40, 'Pure Mvu on floor #0 must preserve dy_lingxi');
      assert.equal(chat0[0].variables[0].custom_opening_key, 'keep-floor-0');
      assert.equal(
        ctx0.chatMetadata.variables?.dy_lingxi,
        undefined,
        'Message-level dy_lingxi must NOT be copied into chat-level scope',
      );
    } finally {
      host0.destroy();
    }
  }
});

// ---------------------------------------------------------------------------
// R05 · External Busy Timeout, Busy-Throw Guard & Internal Queue >1s (P0-03)
// ---------------------------------------------------------------------------

test('R05 · Continuous external busy or throwing busy check blocks write, while >1s internal queue wait still succeeds', async () => {
  const { createStHostAdapter } = await importRepo('core/stHostAdapter.js');

  const stat = makeBaseStat();
  const buildEnv = (busyFn, writeDelayMs = 0) => {
    const writes = [];
    const chat = [
      { is_user: true, mes: '开局', swipe_id: 0, variables: [{}] },
      { is_user: false, mes: '第1楼', swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] },
    ];
    const ctx = {
      chatId: 'r05-chat',
      name2: '《道渊》v5.7.1',
      extensionSettings: {},
      chatMetadata: {},
      chat,
      saveMetadata: async () => true,
    };
    const th = {
      getVariables: ({ message_id: i }) => structuredClone(ctx.chat[i]?.variables?.[0] || {}),
      async updateVariablesWith(fn, { message_id: i }) {
        if (writeDelayMs) await wait(writeDelayMs);
        const next = fn(structuredClone(ctx.chat[i].variables[0]));
        ctx.chat[i].variables[0] = structuredClone(next);
        writes.push(next?.dy_lingxi?.bond ?? null);
        return next;
      },
    };
    const win = {
      SillyTavern: { getContext: () => ctx },
      TavernHelper: th,
      Mvu: {
        isDuringExtraAnalysis: busyFn,
        getMvuData: () => ctx.chat[1].variables[0],
      },
    };
    return { ctx, chat, writes, host: createStHostAdapter({ win, lazyManifestOverride: [] }) };
  };

  // 1) Continuous external busy -> blocked, zero writes
  {
    const env = buildEnv(() => true);
    try {
      const pf = env.host.getSnapshot().fateState.parallelFloorState;
      const res = await pf.ingestReplyXmlAndPatch(
        '<dy_patch>[{"op":"replace","path":"/lingxi/bond","value":47}]</dy_patch>',
        { channel: 'ui-action', force: true },
      );
      assertBlockedOrStale(res, ['blocked'], 'R05 continuous external busy');
      assert.deepEqual(env.writes, [], 'Must NOT write when external analysis remains busy past budget');
    } finally {
      env.host.destroy();
    }
  }

  // 2) Throwing busy check -> treated as busy (blocked), never treated as idle
  {
    const env = buildEnv(() => {
      throw new Error('MVU bridge transient read error');
    });
    try {
      const pf = env.host.getSnapshot().fateState.parallelFloorState;
      const res = await pf.ingestReplyXmlAndPatch(
        '<dy_patch>[{"op":"replace","path":"/lingxi/bond","value":47}]</dy_patch>',
        { channel: 'ui-action', force: true },
      );
      assertBlockedOrStale(res, ['blocked'], 'R05 throwing busy probe');
      assert.deepEqual(env.writes, []);
    } finally {
      env.host.destroy();
    }
  }

  // 3) Internal write #1 holds lock for 1120ms (>1000ms external budget), write #2 still succeeds;
  //    and a throwing updater does not jam the queue!
  {
    let firstCall = true;
    const chat = [
      { is_user: true, mes: '开局', swipe_id: 0, variables: [{}] },
      { is_user: false, mes: '第1楼', swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] },
    ];
    const ctx = {
      chatId: 'r05-queue-1120ms',
      name2: '《道渊》v5.7.1',
      extensionSettings: {},
      chatMetadata: {},
      chat,
      saveMetadata: async () => true,
    };
    let throwNext = false;
    const th = {
      getVariables: ({ message_id: i }) => structuredClone(ctx.chat[i]?.variables?.[0] || {}),
      async updateVariablesWith(fn, { message_id: i }) {
        if (throwNext) {
          throwNext = false;
          throw new Error('simulated host write exception');
        }
        if (firstCall) {
          firstCall = false;
          await wait(1120);
        }
        const next = fn(structuredClone(ctx.chat[i].variables[0]));
        ctx.chat[i].variables[0] = structuredClone(next);
        return next;
      },
    };
    const win = {
      SillyTavern: { getContext: () => ctx },
      TavernHelper: th,
      Mvu: { isDuringExtraAnalysis: () => false, getMvuData: () => ctx.chat[1].variables[0] },
    };
    const host = createStHostAdapter({ win, lazyManifestOverride: [] });
    try {
      const pf = host.getSnapshot().fateState.parallelFloorState;
      const w1 = pf.ingestReplyXmlAndPatch(
        '<dy_patch>[{"op":"replace","path":"/lingxi/bond","value":10}]</dy_patch>',
        { channel: 'ui-action', force: true },
      );
      const w2 = pf.ingestReplyXmlAndPatch(
        '<dy_patch>[{"op":"delta","path":"/lingxi/bond","value":25}]</dy_patch>',
        { channel: 'ui-action', force: true },
      );
      const [r1, r2] = await Promise.all([w1, w2]);
      assert.equal(r1.ok, true, `Write #1 should succeed: ${JSON.stringify(r1)}`);
      assert.equal(
        r2.ok,
        true,
        `Write #2 waiting >1s on internal write lock must NOT be killed by external busy budget: ${JSON.stringify(r2)}`,
      );
      assert.equal(chat[1].variables[0].dy_lingxi.bond, 35);

      // Throwing write in queue does not block subsequent write
      throwNext = true;
      const rFail = await pf
        .ingestReplyXmlAndPatch('<dy_patch>[{"op":"delta","path":"/lingxi/bond","value":5}]</dy_patch>', {
          channel: 'ui-action',
          force: true,
        })
        .catch((err) => ({ ok: false, error: err.message }));
      assert.equal(rFail.ok, false);

      const rAfterFail = await pf.ingestReplyXmlAndPatch(
        '<dy_patch>[{"op":"delta","path":"/lingxi/bond","value":15}]</dy_patch>',
        { channel: 'ui-action', force: true },
      );
      assert.equal(rAfterFail.ok, true);
      assert.equal(chat[1].variables[0].dy_lingxi.bond, 50);
    } finally {
      host.destroy();
    }
  }
});

// ---------------------------------------------------------------------------
// R06 · No 900ms Guard Stall & Post-Lock Event Re-Entrancy Safety (P0-01/03)
// ---------------------------------------------------------------------------

test('R06 · Consecutive writes within 900ms echo window suffer zero artificial cooldown & emit broadcasts only after lock release', async () => {
  const { createStHostAdapter } = await importRepo('core/stHostAdapter.js');

  const stat = makeBaseStat();
  const chat = [
    { is_user: true, mes: '开局', swipe_id: 0, variables: [{}] },
    { is_user: false, mes: '第1楼', swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] },
  ];
  const listeners = new Map();
  const eventSource = {
    on(k, fn) {
      listeners.set(k, [...(listeners.get(k) || []), fn]);
    },
    removeListener(k, fn) {
      listeners.set(
        k,
        (listeners.get(k) || []).filter((x) => x !== fn),
      );
    },
    emit(k, ...args) {
      for (const fn of listeners.get(k) || []) fn(...args);
    },
  };
  const ctx = {
    chatId: 'r06-chat',
    name2: '《道渊》v5.7.1',
    extensionSettings: {},
    chatMetadata: {},
    chat,
    eventSource,
    saveMetadata: async () => true,
  };
  let insideHostCommit = false;
  let broadcastSawActiveLock = false;
  const win = {
    SillyTavern: { getContext: () => ctx },
    TavernHelper: {
      getVariables: ({ message_id: i }) => structuredClone(ctx.chat[i]?.variables?.[0] || {}),
      async updateVariablesWith(fn, { message_id: i }) {
        insideHostCommit = true;
        try {
          const next = fn(structuredClone(ctx.chat[i].variables[0]));
          ctx.chat[i].variables[0] = structuredClone(next);
          return next;
        } finally {
          insideHostCommit = false;
        }
      },
    },
    Mvu: {
      events: { VARIABLE_UPDATE_ENDED: 'mag_variable_update_ended' },
      isDuringExtraAnalysis: () => false,
      getMvuData: () => ({ stat_data: structuredClone(ctx.chat[1].variables[0].stat_data) }),
      async replaceMvuData(next, scope) {
        insideHostCommit = true;
        try {
          ctx.chat[scope?.message_id ?? 1].variables[0] = structuredClone(next);
        } finally {
          insideHostCommit = false;
        }
      },
    },
  };

  const host = createStHostAdapter({ win, lazyManifestOverride: [] });
  try {
    let followUpPromise = null;
    eventSource.on('mag_variable_update_ended', () => {
      if (insideHostCommit) broadcastSawActiveLock = true;
      const snap = host.getSnapshot();
      if (!followUpPromise) {
        followUpPromise = snap.fateState.parallelFloorState.ingestReplyXmlAndPatch(
          '<dy_patch>[{"op":"delta","path":"/lingxi/bond","value":12}]</dy_patch>',
          { channel: 'ui-action', force: true },
        );
      }
    });

    const t0 = Date.now();
    const mvuRes = await host.mutateStatDataSafeViaMvu((draft) => {
      draft.主角.生命 = 98;
    });
    assert.equal(mvuRes.ok, true);

    const pf = host.getSnapshot().fateState.parallelFloorState;
    const floorRes = await pf.ingestReplyXmlAndPatch(
      '<dy_patch>[{"op":"delta","path":"/lingxi/bond","value":20}]</dy_patch>',
      { channel: 'ui-action', force: true },
    );
    const elapsedMs = Date.now() - t0;
    assert.equal(floorRes.ok, true);
    assert.ok(
      elapsedMs < 450,
      `Consecutive MVU -> parallel floor write took ${elapsedMs}ms (must NOT stall for 900ms echo guard window!)`,
    );

    if (followUpPromise) {
      const followRes = await followUpPromise;
      assert.equal(followRes.ok, true, 'Re-entrant write triggered from event listener must succeed without deadlock');
    }
    assert.equal(broadcastSawActiveLock, false, 'Event broadcasts must fire AFTER host commit completes');
  } finally {
    host.destroy();
  }
});

// ---------------------------------------------------------------------------
// R07 · Noop Callback, Readback Mismatch & Persistence Status Contract (P0-04)
// ---------------------------------------------------------------------------

test('R07 · Noop updateVariablesWith returns failed, readback mismatch returns false, and normal write avoids sync saveChat spam', async () => {
  const { createStHostAdapter } = await importRepo('core/stHostAdapter.js');

  const stat = makeBaseStat();
  const runMode = async (mode) => {
    let saveChatCalls = 0;
    const chat = [
      { is_user: true, mes: '开局', swipe_id: 0, variables: [{}] },
      { is_user: false, mes: '第1楼', swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] },
    ];
    const ctx = {
      chatId: `r07-${mode}`,
      name2: '《道渊》v5.7.1',
      extensionSettings: {},
      chatMetadata: {},
      chat,
      saveChat: async () => {
        saveChatCalls += 1;
      },
      saveMetadata: async () => true,
    };
    const th = {
      getVariables: ({ message_id: i }) => structuredClone(ctx.chat[i]?.variables?.[0] || {}),
      async updateVariablesWith(fn, { message_id: i }) {
        if (mode === 'noop') return undefined; // Never calls fn!
        const next = fn(structuredClone(ctx.chat[i].variables[0]));
        if (mode === 'discard-readback') {
          // Callback ran on detached clone, but host dropped it without updating variables!
          return next;
        }
        ctx.chat[i].variables[0] = structuredClone(next);
        return next;
      },
    };
    const win = {
      SillyTavern: { getContext: () => ctx },
      TavernHelper: th,
      // Tauri metadata handle ONLY proves chat_metadata, never message floor variables!
      __TAURITAVERN__: {
        api: {
          chat: {
            current: {
              handle: () => ({
                ref: { kind: 'character', characterId: 'daoyuan', fileName: ctx.chatId },
                metadata: { get: async () => structuredClone(ctx.chatMetadata) },
              }),
            },
          },
        },
      },
      Mvu: { isDuringExtraAnalysis: () => false, getMvuData: () => ctx.chat[1].variables[0] },
    };
    const host = createStHostAdapter({ win, lazyManifestOverride: [] });
    try {
      const pf = host.getSnapshot().fateState.parallelFloorState;
      const res = await pf.ingestReplyXmlAndPatch(
        '<dy_patch>[{"op":"replace","path":"/lingxi/bond","value":47}]</dy_patch>',
        { channel: 'ui-action', force: true },
      );
      return { res, saveChatCalls, savedBond: chat[1].variables[0].dy_lingxi?.bond ?? null };
    } finally {
      host.destroy();
    }
  };

  const noopOut = await runMode('noop');
  assertBlockedOrStale(noopOut.res, ['failed'], 'R07 noop updateVariablesWith');
  assert.equal(noopOut.savedBond, null);

  const mismatchOut = await runMode('discard-readback');
  assertBlockedOrStale(mismatchOut.res, ['needs_review', 'failed'], 'R07 readback mismatch');
  assert.equal(mismatchOut.savedBond, null);

  const okOut = await runMode('normal');
  assert.equal(okOut.res.ok, true);
  assert.equal(
    okOut.res.status,
    'applied',
    `Floor variable readback without disk .jsonl proof must report status='applied' (not false 'persisted'): ${JSON.stringify(okOut.res)}`,
  );
  assert.equal(okOut.saveChatCalls, 0, 'Micro floor writes must NOT synchronously spam full ctx.saveChat()');
  assert.equal(okOut.savedBond, 47);
});

// ---------------------------------------------------------------------------
// R08 · Duplicate Reply, Scene-Only Zero-Patch, Edit Hash Guard & New Swipe (P0-04/P1-04)
// ---------------------------------------------------------------------------

test('R08 · Duplicate reply returns duplicate, scene-only zero-patch succeeds, edited reply does not double-delta, new swipe settles once', async () => {
  const { createStHostAdapter } = await importRepo('core/stHostAdapter.js');

  const stat = makeBaseStat();
  const initialXml =
    '正文段落<dy_scene><lingxi mood="欣喜">道主好剑法！</lingxi></dy_scene>' +
    '<dy_patch>[{"op":"delta","path":"/lingxi/bond","value":15}]</dy_patch>';
  const chat = [
    { is_user: true, mes: '出剑', swipe_id: 0, variables: [{}] },
    {
      is_user: false,
      mes: initialXml,
      swipe_id: 0,
      swipes: [initialXml, '新分支正文<dy_patch>[{"op":"delta","path":"/lingxi/bond","value":9}]</dy_patch>'],
      variables: [{ stat_data: structuredClone(stat) }, { stat_data: structuredClone(stat) }],
    },
  ];
  const ctx = {
    chatId: 'r08-chat',
    name2: '《道渊》v5.7.1',
    extensionSettings: {},
    chatMetadata: {},
    chat,
    saveMetadata: async () => true,
  };
  const win = {
    SillyTavern: { getContext: () => ctx },
    TavernHelper: {
      getVariables: ({ message_id: i }) => {
        const m = ctx.chat[i];
        return structuredClone(m?.variables?.[m.swipe_id] || {});
      },
      async updateVariablesWith(fn, { message_id: i }) {
        const m = ctx.chat[i];
        const next = fn(this.getVariables({ message_id: i }));
        m.variables[m.swipe_id] = structuredClone(next);
        return next;
      },
    },
    Mvu: {
      isDuringExtraAnalysis: () => false,
      getMvuData: () => ctx.chat[1].variables[ctx.chat[1].swipe_id],
    },
  };

  const host = createStHostAdapter({ win, lazyManifestOverride: [] });
  try {
    const pf = host.getSnapshot().fateState.parallelFloorState;

    // 1) First main-chat settlement + duplicate replay
    const first = await pf.ingestReplyXmlAndPatch(initialXml, { channel: 'main-chat' });
    assert.equal(first.ok, true);
    assert.equal(chat[1].variables[0].dy_lingxi.bond, 15);

    const dup = await pf.ingestReplyXmlAndPatch(initialXml, { channel: 'main-chat' });
    assert.equal(dup.ok, true);
    assert.equal(dup.status, 'duplicate', `Duplicate ingest must report status='duplicate': ${JSON.stringify(dup)}`);
    assert.equal(chat[1].variables[0].dy_lingxi.bond, 15, 'Duplicate replay must NOT add +15 twice');

    // 2) Edit same swipe 0 text changing <dy_patch> delta hash -> autoScan on getSnapshot() must NOT re-settle!
    const editedXml =
      '编辑后正文<dy_scene><lingxi mood="平静">改了台词</lingxi></dy_scene>' +
      '<dy_patch>[{"op":"delta","path":"/lingxi/bond","value":40}]</dy_patch>';
    chat[1].mes = editedXml;
    chat[1].swipes[0] = editedXml;
    host.getSnapshot();
    await wait(50);
    assert.equal(
      chat[1].variables[0].dy_lingxi.bond,
      15,
      'Editing an already-settled (floorIdx, swipeId) message must NOT auto-execute delta a second time',
    );

    // 3) Scene-only reply (zero numeric <dy_patch>) must succeed cleanly
    const sceneOnlyRes = await host.getSnapshot().fateState.parallelFloorState.ingestReplyXmlAndPatch(
      '<dy_scene><lingxi mood="温柔">只有台词没有数值补丁</lingxi></dy_scene>',
      { channel: 'immediate' },
    );
    assert.equal(sceneOnlyRes.ok, true, `Scene-only zero-patch reply must succeed: ${JSON.stringify(sceneOnlyRes)}`);
    assert.equal(chat[1].variables[0].dy_lingxi.floorScene.line, '只有台词没有数值补丁');

    // 4) Switch to brand-new swipe 1 -> first-time settlement on swipe 1 succeeds!
    chat[1].swipe_id = 1;
    host.getSnapshot();
    await wait(50);
    if ((chat[1].variables[1].dy_lingxi?.bond ?? 0) === 0) {
      const s1Res = await host.getSnapshot().fateState.parallelFloorState.ingestReplyXmlAndPatch(chat[1].swipes[1], {
        channel: 'main-chat',
      });
      assert.equal(s1Res.ok, true);
    }
    assert.equal(chat[1].variables[1].dy_lingxi.bond, 9, 'Fresh swipe 1 must settle its own +9 once');
  } finally {
    host.destroy();
  }
});

// ---------------------------------------------------------------------------
// R09 · W02–W04 Clean Branch Isolation, Newer-Timestamp Guard & Background Zero-Leak (P0-06)
// ---------------------------------------------------------------------------

test('R09 · W02–W04 switching to empty swipe or deleting to floor 0 leaks zero chatMetadata into UI, badges, or prompts', async (t) => {
  const { createStHostAdapter } = await importRepo('core/stHostAdapter.js');
  const registry = await importRepo('modules/l2WidgetRegistry.js');
  const { default: w02 } = await importRepo('modules/l2Widgets/xiuzhen-chat-group.js');
  const { default: w03 } = await importRepo('modules/l2Widgets/daoqu-yudie.js');
  const { default: w04 } = await importRepo('modules/l2Widgets/feiyin-lingqi.js');

  const { doc } = createMiniDom();
  const prevDoc = globalThis.document;
  const prevRO = globalThis.ResizeObserver;
  const prevGcs = globalThis.getComputedStyle;
  const prevRaf = globalThis.requestAnimationFrame;
  globalThis.document = doc;
  globalThis.ResizeObserver = class { observe() {} disconnect() {} };
  globalThis.getComputedStyle = () => ({ overflowY: 'auto', overflowX: 'hidden', display: 'block' });
  globalThis.requestAnimationFrame = (fn) => { if (typeof fn === 'function') fn(0); return 0; };

  const stat = makeBaseStat();
  const META_KEY = registry.L2_WIDGET_METADATA_KEY;

  // Floor 1 Swipe 0 has parallel-floor snapshots AND chatMetadata has even newer timestamps;
  // Floor 1 Swipe 1 is a completely clean empty branch!
  const swipe0Widgets = {
    'xiuzhen-chat-group': {
      initialized: true,
      isRealHostSeed: true,
      points: 888,
      unreadCount: 3,
      messages: [{ id: 'm-s0', channel: 'chat', type: 'text', sender: '剑尊', text: '分支0专属群消息', content: '分支0专属群消息' }],
    },
    'daoqu-yudie': {
      updatedAt: 1000,
      reports: {
        'char::苏晚晴': { targetKey: 'char::苏晚晴', targetName: '苏晚晴', side: 'char', sensitivityScore: 91 },
      },
    },
    'feiyin-lingqi': {
      contracts: {
        'char::苏晚晴': {
          targetName: '苏晚晴',
          pleasurePercent: 77,
          crests: [{ id: 'c1', crestId: 'c1', name: '分支0绯印', part: '锁骨' }],
        },
      },
    },
  };

  const chat = [
    { is_user: true, mes: '开局' + SCENE_TAG, swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] },
    {
      is_user: false,
      mes: '第1楼' + SCENE_TAG,
      swipe_id: 1, // Currently switched to EMPTY Swipe 1!
      swipes: ['分支0' + SCENE_TAG, '空分支1' + SCENE_TAG],
      variables: [
        {
          stat_data: structuredClone(stat),
          dy_qiyun: { schemaVersion: 1, trackers: {}, widgets: structuredClone(swipe0Widgets) },
        },
        {
          stat_data: structuredClone(stat), // Empty swipe 1: no dy_qiyun!
        },
      ],
    },
  ];

  // chatMetadata still holds Swipe 0's cached data with a NEWER updatedAt timestamp (9999999999999)!
  const chatMetadata = {
    [META_KEY]: {
      'xiuzhen-chat-group': structuredClone(swipe0Widgets['xiuzhen-chat-group']),
      'daoqu-yudie': {
        ...structuredClone(swipe0Widgets['daoqu-yudie']),
        updatedAt: 9_999_999_999_999,
      },
      'feiyin-lingqi': structuredClone(swipe0Widgets['feiyin-lingqi']),
    },
  };

  const ctx = {
    chatId: 'r09-branch-isolation',
    name2: '《道渊》v5.7.1',
    extensionSettings: {},
    chatMetadata,
    chat,
    saveMetadata: async () => true,
  };
  const win = {
    SillyTavern: { getContext: () => ctx },
    TavernHelper: {
      getVariables: ({ message_id: i }) => {
        const m = ctx.chat[i];
        return structuredClone(m?.variables?.[m.swipe_id] || {});
      },
      async updateVariablesWith(fn, { message_id: i }) {
        const m = ctx.chat[i];
        const next = fn(this.getVariables({ message_id: i }));
        m.variables[m.swipe_id] = structuredClone(next);
        return next;
      },
    },
    Mvu: {
      isDuringExtraAnalysis: () => false,
      getMvuData: () => ctx.chat[ctx.chat.length - 1].variables[ctx.chat[ctx.chat.length - 1].swipe_id],
    },
  };

  registry.clearL2Widgets();
  const host = createStHostAdapter({ win, lazyManifestOverride: [] });
  t.after(() => {
    host.destroy();
    registry.clearL2Widgets();
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
    if (prevRO === undefined) delete globalThis.ResizeObserver;
    else globalThis.ResizeObserver = prevRO;
    if (prevGcs === undefined) delete globalThis.getComputedStyle;
    else globalThis.getComputedStyle = prevGcs;
    if (prevRaf === undefined) delete globalThis.requestAnimationFrame;
    else globalThis.requestAnimationFrame = prevRaf;
  });

  const rw02 = registry.registerL2Widget(w02);
  const rw03 = registry.registerL2Widget(w03);
  const rw04 = registry.registerL2Widget(w04);

  const snap = host.getSnapshot();
  const makeDeps = (side, targetCharName = '') => ({
    side,
    actualSide: side,
    targetCharName,
    chatId: ctx.chatId,
    isDaoyuan: true,
    hasFloorVariableCapability: () => true,
    getStContext: () => ctx,
    getActiveChatId: () => ctx.chatId,
    getParallelFloorState: () => host.getSnapshot().fateState.parallelFloorState,
    getStatData: () => host.getSnapshot().statData,
    getWidgetState: host.getL2WidgetState,
    setWidgetState: host.setL2WidgetState,
    getUiSettings: host.getL2WidgetUiSettings,
    setUiSettings: host.setL2WidgetUiSettings,
    mutateStatData: host.mutateStatDataSafeViaMvu,
    notify: () => {},
    openSubModal: () => {},
    closeSubModal: () => {},
  });

  // 1) Before opening any widget: check badges, headless bridge, and main-chat prompt contexts on empty Swipe 1!
  const b02 = registry.createL2WidgetBridge(rw02, makeDeps('user'));
  const b03 = registry.createL2WidgetBridge(rw03, makeDeps('char', '苏晚晴'));
  const b04 = registry.createL2WidgetBridge(rw04, makeDeps('char', '苏晚晴'));

  const badge02 = rw02.getBadge?.(b02, { side: 'user' });
  const badge03 = rw03.getBadge?.(b03, { side: 'char', charName: '苏晚晴', targetCharName: '苏晚晴' });
  const badge04 = rw04.getBadge?.(b04, { side: 'char', charName: '苏晚晴', targetCharName: '苏晚晴' });

  assert.ok(!badge02 || badge02 === '0' || badge02?.count === 0, `W02 badge leaked onto empty swipe 1: ${JSON.stringify(badge02)}`);
  assert.ok(!badge03 || !String(JSON.stringify(badge03)).includes('91'), `W03 badge leaked 91 onto empty swipe 1: ${JSON.stringify(badge03)}`);
  assert.ok(!badge04 || !String(JSON.stringify(badge04)).includes('契'), `W04 badge leaked onto empty swipe 1: ${JSON.stringify(badge04)}`);

  const mainContexts = registry.collectL2MainChatContexts({
    statData: snap.statData,
    hostDeps: makeDeps('user'),
  });
  const serializedPromptCtx = JSON.stringify(mainContexts || []);
  assert.doesNotMatch(serializedPromptCtx, /分支0专属群消息|分支0绯印|888/, 'Main chat context must not leak swipe 0 widget data onto empty swipe 1');

  // 2) Mount W02, W03, W04 on empty Swipe 1 -> clean initial UI, NO swipe 0 data, and NO false legacy import prompt!
  for (const [widget, bridge, mountCtx, forbiddenRe] of [
    [rw02, b02, { side: 'user', fateState: snap.fateState }, /分支0专属群消息|888|接入当前分支/],
    [rw03, b03, { side: 'char', charName: '苏晚晴', charData: stat.道侣.苏晚晴, charGender: '女', fateState: snap.fateState }, /91\s*\/\s*100|敏感评分\s*91|接入当前分支/],
    [rw04, b04, { side: 'char', charName: '苏晚晴', charData: stat.道侣.苏晚晴, charGender: '女', fateState: snap.fateState }, /分支0绯印|接入当前分支/],
  ]) {
    const root = doc.createElement('div');
    doc.body.appendChild(root);
    const dispose = widget.mount(root, bridge, mountCtx);
    assert.doesNotMatch(
      root.innerHTML,
      forbiddenRe,
      `${widget.id} mounted on empty swipe 1 leaked swipe 0 chatMetadata or falsely showed legacy import banner`,
    );
    if (typeof dispose === 'function') dispose();
    root.remove();
  }
});

// ---------------------------------------------------------------------------
// R10 · W01 Dual-Pane Per-Root Render Generation & Floor 39 Borrow (P1-01/02)
// ---------------------------------------------------------------------------

test('R10 · W01 per-root render generation contract & Floor 39 delayed borrow keeps dy_lingxi + 压制状态 across cold reload', async () => {
  // NOTE: MiniDom in Node cannot parse widget innerHTML into clickable children, so real
  // dual-pane click/cross-rerender is exercised in tests/browser/lightCoreAcceptance.cjs S3.
  // Here we verify (1) the render-generation contract statically and (2) the Floor 39 data path.
  const { createStHostAdapter } = await importRepo('core/stHostAdapter.js');
  const { readParallelFloorState } = await importRepo('core/parallelFloorStore.js');

  // (1) Contract: no module-global shared render counter; per-root WeakMap generation required.
  const src = stripCommentsForScan(readRepoText('modules/l2Widgets/tianming-zaohua-tai.js'));
  assert.doesNotMatch(src, /^let\s+renderSeq\s*=\s*0\s*;/m, 'W01 must not keep a module-global shared renderSeq (P1-01)');
  assert.match(src, /new WeakMap\(\)[\s\S]{0,400}(?:renderSeq|RenderSeq|renderGen|RenderGen)|(?:renderSeq|RenderSeq|renderGen|RenderGen)[\s\S]{0,120}new WeakMap\(\)/,
    'W01 must track render generation per mount root via WeakMap (P1-01)');

  // (2) Floor 39: floor write (35ms lag) then MVU card write (40ms lag) must keep both.
  const stat = makeBaseStat();
  const chat = Array.from({ length: 40 }, (_, i) => ({
    is_user: i % 2 === 0, mes: `floor-${i}`, swipe_id: 0,
    variables: i === 39 ? [{ stat_data: structuredClone(stat), dy_lingxi: { schemaVersion: 1, actStage: 0, zaohuaEssence: 0,
      slots: { slot_1: { fortune: null, lv: 1 }, slot_2: { fortune: null, lv: 1 }, slot_3: { fortune: null, lv: 0 },
        slot_4: { fortune: null, lv: 0 }, slot_5: { fortune: null, lv: 0 }, slot_6: { fortune: null, lv: 0 } } } }] : [{}],
  }));
  const ctx = { chatId: 'r10-f39', name2: '《道渊》v5.6', extensionSettings: {}, chatMetadata: {}, chat, saveMetadata: async () => true };
  const win = {
    SillyTavern: { getContext: () => ({ ...ctx }) },
    TavernHelper: {
      getVariables: ({ message_id: i }) => structuredClone(ctx.chat[i]?.variables?.[0] || {}),
      async updateVariablesWith(fn, { message_id: i }) {
        await wait(35);
        const next = fn(structuredClone(ctx.chat[i].variables[0]));
        ctx.chat[i].variables[0] = structuredClone(next);
        return next;
      },
    },
    Mvu: {
      isDuringExtraAnalysis: () => false,
      getMvuData: ({ message_id: i } = {}) => ({ stat_data: structuredClone(ctx.chat[i ?? 39].variables[0].stat_data) }),
      async replaceMvuData(next, scope) {
        await wait(40);
        const idx = scope?.message_id ?? 39;
        ctx.chat[idx].variables[0] = structuredClone(next);
      },
    },
  };
  const host = createStHostAdapter({ win, lazyManifestOverride: [] });
  try {
    const pf = host.getSnapshot().fateState.parallelFloorState;
    assert.equal(pf.floorIdx, 39);
    const w = await pf.ingestReplyXmlAndPatch(
      '<dy_patch>[{"op":"replace","path":"/lingxi/zaohuaEssence","value":25},{"op":"replace","path":"/lingxi/slots/slot_2/fortune","value":"剑痴"},{"op":"replace","path":"/lingxi/actStage","value":1}]</dy_patch>',
      { channel: 'ui-action', force: true },
    );
    assert.equal(w.ok, true, JSON.stringify(w));
    const m = await host.mutateStatDataSafeViaMvu((d) => { d.主角.气运.剑痴.压制状态 = '造化台借调'; });
    assert.equal(m.ok, true, JSON.stringify(m));
    const f39 = ctx.chat[39].variables[0];
    assert.equal(f39.dy_lingxi?.zaohuaEssence, 25, 'Floor 39 dy_lingxi must survive the delayed MVU write');
    assert.equal(f39.dy_lingxi?.slots?.slot_2?.fortune, '剑痴');
    assert.equal(f39.stat_data.主角.气运.剑痴.压制状态, '造化台借调');

    // Cold reload: JSONL roundtrip then fresh read
    const disk = JSON.parse(JSON.stringify(ctx.chat));
    const reread = readParallelFloorState({ chat: disk, floorIdx: 39, swipeId: 0 });
    assert.equal(reread.lingxi.zaohuaEssence, 25);
    assert.equal(reread.lingxi.slots.slot_2.fortune, '剑痴');
  } finally {
    host.destroy();
  }
});

// ---------------------------------------------------------------------------
// R11 · Queued Whisper Main-Turn Claim, Dual-Channel & Interrupt Restore (P1-03)
// ---------------------------------------------------------------------------

test('R11 · Unpaired extra-api/preview never steals queued whisper; main turn claims exclusively and restores once on interrupt', async () => {
  const pm = await importRepo('core/promptManager.js');
  const { createStHostAdapter } = await importRepo('core/stHostAdapter.js');

  const chatId = 'r11-whisper-chat';
  pm.clearLingxiWhisper(chatId);
  pm.clearInFlightLingxiWhisper(chatId);

  const stat = makeBaseStat();
  const chat = [
    { is_user: true, mes: '开局', swipe_id: 0, variables: [{}] },
    { is_user: false, mes: '山门风起', swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] },
  ];
  const ctx = {
    chatId,
    name2: '《道渊》v5.7.1',
    extensionSettings: {},
    chatMetadata: {},
    chat,
    saveMetadata: async () => true,
  };
  const win = {
    SillyTavern: { getContext: () => ctx },
    TavernHelper: {
      getVariables: ({ message_id: i }) => structuredClone(ctx.chat[i]?.variables?.[0] || {}),
      async updateVariablesWith(fn, { message_id: i }) {
        const next = fn(structuredClone(ctx.chat[i].variables[0]));
        ctx.chat[i].variables[0] = structuredClone(next);
        return next;
      },
    },
    Mvu: { isDuringExtraAnalysis: () => false, getMvuData: () => ctx.chat[1].variables[0] },
  };

  const host = createStHostAdapter({ win, lazyManifestOverride: [] });
  try {
    // 1) Queue whisper -> unpaired extra-api reply MUST NOT consume queued whisper!
    pm.queueLingxiWhisper(chatId, '留给下一轮主聊天的心念A');
    assert.equal(pm.peekLingxiWhisper(chatId), '留给下一轮主聊天的心念A');

    const pf = host.getSnapshot().fateState.parallelFloorState;
    await pf.ingestReplyXmlAndPatch('<dy_scene><lingxi mood="平静">环境自动旁白</lingxi></dy_scene>', {
      channel: 'extra-api',
    });
    assert.equal(
      pm.peekLingxiWhisper(chatId),
      '留给下一轮主聊天的心念A',
      'Unpaired extra-api scene reply MUST NOT consume player queued main-turn whisper!',
    );

    // 2) Claim for main turn -> queue new whisper B during generation -> interrupt/restore once in order!
    assert.equal(
      typeof pm.claimMainTurnWhisper === 'function' || typeof host.claimMainTurnWhisper === 'function',
      true,
      'PLAN v2 P1-03 requires claimMainTurnWhisper API',
    );
    const claimFn = pm.claimMainTurnWhisper || host.claimMainTurnWhisper;
    const restoreFn = pm.restoreMainTurnWhisper || host.restoreMainTurnWhisper;

    const claimed = claimFn({ chatId, turnToken: 'turn-1', assignToExtraApi: false });
    assert.ok(claimed, 'claimMainTurnWhisper should claim queued whisper');
    assert.equal(pm.peekLingxiWhisper(chatId), '', 'Queued slot should empty after claim into inFlight');

    // Player queues a new whisper B while turn-1 is streaming
    pm.queueLingxiWhisper(chatId, '流式期间新增的心念B');

    // Dual stop + end event fires restore twice for turn-1 -> must restore turn-1 ONCE ahead of B!
    restoreFn({ chatId, turnToken: 'turn-1' });
    restoreFn({ chatId, turnToken: 'turn-1' });
    const restoredText = pm.peekLingxiWhisper(chatId);
    assert.ok(
      restoredText.includes('留给下一轮主聊天的心念A') && restoredText.includes('流式期间新增的心念B'),
      `Interrupted turn whisper must restore without losing new whisper B: got ${restoredText}`,
    );
    assert.equal(
      (restoredText.match(/留给下一轮主聊天的心念A/g) || []).length,
      1,
      'Dual stop/end events must NOT duplicate restored whisper A',
    );
    assert.ok(
      restoredText.indexOf('留给下一轮主聊天的心念A') < restoredText.indexOf('流式期间新增的心念B'),
      'Restored whisper A must preserve chronological order ahead of newly queued whisper B',
    );
  } finally {
    pm.clearLingxiWhisper(chatId);
    pm.clearInFlightLingxiWhisper(chatId);
    host.destroy();
  }
});

// ---------------------------------------------------------------------------
// R12 · Reprocess Floor Variables & >16 Ops Main-Chat Marker Guard (P1-04)
// ---------------------------------------------------------------------------

test('R12 · Main-chat settlement marker survives >16 ui-action ops, reprocess preserves Lingxi/Qiyun/widgets, and deleted floor unblocks new floor', async () => {
  const { createStHostAdapter } = await importRepo('core/stHostAdapter.js');

  const statBase = makeBaseStat();
  const statFloor2 = makeBaseStat();
  statFloor2.主角.修为 = 180;

  const floor2Text =
    '突破修为！<UpdateVariable><JSONPatch>[{"op":"replace","path":"/主角/修为","value":220}]</JSONPatch></UpdateVariable>' +
    '<dy_scene><lingxi mood="振奋">恭喜道主精进！</lingxi></dy_scene>' +
    '<dy_patch>[{"op":"delta","path":"/lingxi/bond","value":30}]</dy_patch>';

  const chat = [
    { is_user: false, mes: '第0楼基线', swipe_id: 0, variables: [{ stat_data: structuredClone(statBase) }] },
    { is_user: true, mes: '闭关修炼', swipe_id: 0, variables: [{}] },
    {
      is_user: false,
      mes: floor2Text,
      swipe_id: 0,
      swipes: [floor2Text],
      variables: [
        {
          stat_data: structuredClone(statFloor2),
          dy_qiyun: {
            schemaVersion: 1,
            trackers: { retreatDays: 7 },
            widgets: { 'xiuzhen-chat-group': { initialized: true, points: 520 } },
          },
        },
      ],
    },
  ];

  const ctx = {
    chatId: 'r12-reprocess',
    name2: '《道渊》v5.7.1',
    extensionSettings: {},
    chatMetadata: {},
    chat,
    saveMetadata: async () => true,
  };
  const win = {
    SillyTavern: { getContext: () => ctx },
    TavernHelper: {
      getVariables: ({ message_id: i }) => structuredClone(ctx.chat[i]?.variables?.[0] || {}),
      async updateVariablesWith(fn, { message_id: i }) {
        const next = fn(structuredClone(ctx.chat[i].variables[0]));
        ctx.chat[i].variables[0] = structuredClone(next);
        return next;
      },
    },
    Mvu: {
      isDuringExtraAnalysis: () => false,
      getMvuData: ({ message_id: i } = {}) => ctx.chat[i ?? ctx.chat.length - 1].variables[0],
      async parseMessage(rawText, prevData) {
        if (rawText.includes('220')) {
          const next = structuredClone(prevData);
          next.stat_data.主角.修为 = 220;
          return next;
        }
        return structuredClone(prevData);
      },
      async replaceMvuData(next, scope) {
        ctx.chat[scope?.message_id ?? 2].variables[0] = structuredClone(next);
      },
    },
  };

  const host = createStHostAdapter({ win, lazyManifestOverride: [] });
  try {
    // 1) Settle floor 2 main-chat once -> bond = 30
    const pf = host.getSnapshot().fateState.parallelFloorState;
    const first = await pf.ingestReplyXmlAndPatch(floor2Text, { channel: 'main-chat' });
    assert.equal(first.ok, true);
    assert.equal(chat[2].variables[0].dy_lingxi.bond, 30);

    // 2) Run 20 distinct ui-action patches (exceeding 16-entry appliedIngestIds cap!)
    for (let k = 1; k <= 20; k++) {
      const r = await host.getSnapshot().fateState.parallelFloorState.ingestReplyXmlAndPatch(
        `<dy_patch>[{"op":"replace","path":"/lingxi/zaohuaEssence","value":${k}}]</dy_patch>`,
        { channel: 'ui-action', force: true, actionId: `ui-op-${k}` },
      );
      assert.equal(r.ok, true);
    }
    assert.equal(chat[2].variables[0].dy_lingxi.zaohuaEssence, 20);
    assert.equal(chat[2].variables[0].dy_lingxi.bond, 30);

    // 3) Edit floor 2 text (changing <dy_patch> delta hash) & run reprocessLatestFloorVariables!
    chat[2].mes = floor2Text.replace('"value":30', '"value":99');
    chat[2].swipes[0] = chat[2].mes;

    const repRes = await host.reprocessLatestFloorVariables({ silent: true });
    assert.equal(repRes.ok, true, `reprocessLatestFloorVariables failed: ${JSON.stringify(repRes)}`);
    assert.match(
      String(repRes.message || ''),
      /灵汐、气运及挂件进度已保留/,
      `Reprocess completion message must confirm preservation: got "${repRes.message}"`,
    );
    assert.equal(chat[2].variables[0].stat_data.主角.修为, 220, 'MVU UpdateVariable should be reprocessed to 220');
    assert.equal(
      chat[2].variables[0].dy_lingxi?.bond,
      30,
      'Main-chat marker must survive >16 ui-actions and reprocess must NOT re-run <dy_patch> delta!',
    );
    assert.equal(chat[2].variables[0].dy_lingxi?.zaohuaEssence, 20);
    assert.equal(chat[2].variables[0].dy_qiyun?.widgets?.['xiuzhen-chat-group']?.points, 520);

    // 4) Delete floor 2 and push a brand-new floor 2 message -> new message settles cleanly!
    chat.pop();
    const freshFloor2 = '新生成第2楼<dy_patch>[{"op":"delta","path":"/lingxi/bond","value":18}]</dy_patch>';
    chat.push({
      is_user: false,
      mes: freshFloor2,
      swipe_id: 0,
      swipes: [freshFloor2],
      variables: [{ stat_data: structuredClone(statFloor2) }],
    });
    const freshRes = await host.getSnapshot().fateState.parallelFloorState.ingestReplyXmlAndPatch(freshFloor2, {
      channel: 'main-chat',
    });
    assert.equal(freshRes.ok, true);
    assert.equal(chat[2].variables[0].dy_lingxi.bond, 18, 'Deleted floor must not block new message at same index');
  } finally {
    host.destroy();
  }
});

// ---------------------------------------------------------------------------
// R13 · Fate Workbench Protected Sync & Unified Immediate Whisper (P0-05)
// ---------------------------------------------------------------------------

test('R13 · syncFateLedgerToParallelFloor never touches globalThis.TavernHelper & runImmediateLingxiWhisper supports retry-save without re-calling model', async () => {
  const { syncFateLedgerToParallelFloor } = await importRepo('modules/fateWorkbenchModal.js');
  const { createStHostAdapter } = await importRepo('core/stHostAdapter.js');

  // 1) Poison globalThis.TavernHelper to prove fateWorkbenchModal never falls back to global host!
  const prevGlobalTH = globalThis.TavernHelper;
  let globalTrapTriggered = false;
  globalThis.TavernHelper = {
    getVariables() {
      globalTrapTriggered = true;
      throw new Error('ILLEGAL globalThis.TavernHelper.getVariables bypass!');
    },
    updateVariablesWith() {
      globalTrapTriggered = true;
      throw new Error('ILLEGAL globalThis.TavernHelper.updateVariablesWith bypass!');
    },
  };

  try {
    let ingestedCalls = 0;
    let shouldFailIngest = true;
    const mockPf = {
      chatId: 'r13-fate',
      floorIdx: 2,
      swipeId: 0,
      lingxi: { fateLedger: { drawnRealms: [], smallPity: 0, bigPity: 0 } },
      async ingestReplyXmlAndPatch() {
        ingestedCalls += 1;
        if (shouldFailIngest) return { ok: false, status: 'failed', reason: 'mock-write-fail' };
        return { ok: true, status: 'applied' };
      },
    };
    const fateState = {
      chatId: 'r13-fate',
      realmInfo: { index: 2 },
      drawnRealms: ['炼气期', '筑基期'],
      furnaceState: { pity: 15 },
    };

    const failSync = await syncFateLedgerToParallelFloor({ fateState, parallelFloorState: mockPf, hostAdapter: {} });
    assert.equal(globalTrapTriggered, false, 'fateWorkbenchModal accessed globalThis.TavernHelper!');
    assert.equal(ingestedCalls, 1, 'Must route through parallelFloorState.ingestReplyXmlAndPatch');
    assert.equal(failSync?.ok, false, 'Failed floor sync must return ok=false');

    shouldFailIngest = false;
    const okSync = await syncFateLedgerToParallelFloor({ fateState, parallelFloorState: mockPf, hostAdapter: {} });
    assert.equal(okSync?.ok, true);
  } finally {
    if (prevGlobalTH === undefined) delete globalThis.TavernHelper;
    else globalThis.TavernHelper = prevGlobalTH;
  }

  // 2) Unified runImmediateLingxiWhisper + retrySaveImmediateLingxiWhisper (model called ONCE, retry saves without model call!)
  const stat = makeBaseStat();
  const chat = [
    { is_user: true, mes: '开局', swipe_id: 0, variables: [{}] },
    { is_user: false, mes: '静夜识海', swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] },
  ];
  let modelCalls = 0;
  let failFloorWrite = true;
  const ctx = {
    chatId: 'r13-immediate',
    name2: '《道渊》v5.7.1',
    extensionSettings: {},
    chatMetadata: {},
    chat,
    saveMetadata: async () => true,
  };
  const win = {
    SillyTavern: { getContext: () => ctx },
    TavernHelper: {
      getVariables: ({ message_id: i }) => structuredClone(ctx.chat[i]?.variables?.[0] || {}),
      async updateVariablesWith(fn, { message_id: i }) {
        if (failFloorWrite) return undefined; // Simulates failed floor save AFTER model already replied!
        const next = fn(structuredClone(ctx.chat[i].variables[0]));
        ctx.chat[i].variables[0] = structuredClone(next);
        return next;
      },
      async generateRaw(args) {
        modelCalls += 1;
        // Check Gemini/Vertex redline: trailing message must not be assistant/model prefill
        const prompts = Array.isArray(args?.ordered_prompts) ? args.ordered_prompts : Array.isArray(args?.prompts) ? args.prompts : [];
        if (prompts.length > 0) {
          const lastRole = String(prompts.at(-1)?.role || '').toLowerCase();
          assert.notEqual(lastRole, 'assistant', 'Immediate whisper must not end with assistant prefill');
          assert.notEqual(lastRole, 'model', 'Immediate whisper must not end with model prefill');
        }
        await wait(25);
        return '<dy_scene><lingxi mood="关切">我在识海听见你啦。</lingxi></dy_scene>';
      },
    },
    Mvu: { isDuringExtraAnalysis: () => false, getMvuData: () => ctx.chat[1].variables[0] },
  };

  const host = createStHostAdapter({ win, lazyManifestOverride: [] });
  try {
    assert.equal(
      typeof host.runImmediateLingxiWhisper,
      'function',
      'stHostAdapter must expose runImmediateLingxiWhisper (P0-05)',
    );
    assert.equal(
      typeof host.retrySaveImmediateLingxiWhisper,
      'function',
      'stHostAdapter must expose retrySaveImmediateLingxiWhisper (P0-05)',
    );

    // Concurrent mutex check + save failure preserving reply
    const p1 = host.runImmediateLingxiWhisper({
      whisperText: '灵汐在吗？',
      chatId: 'r13-immediate',
      floorIdx: 1,
      swipeId: 0,
    });
    await wait(5);
    const pConcurrent = await host.runImmediateLingxiWhisper({
      whisperText: '并发重复点击',
      chatId: 'r13-immediate',
      floorIdx: 1,
      swipeId: 0,
    });
    assert.equal(pConcurrent.ok, false, 'Concurrent immediate whisper must be blocked by mutex');

    const res1 = await p1;
    assert.equal(modelCalls, 1);
    assert.equal(res1.ok, false, 'Save failed -> must NOT falsely report ok=true');
    assert.equal(res1.modelReplied, true, 'Must report modelReplied=true when model succeeded but floor write failed');
    assert.ok(res1.savedReplyForRetry, 'Must return savedReplyForRetry payload');

    // Now fix floor storage and call retrySaveImmediateLingxiWhisper -> ZERO additional model calls!
    failFloorWrite = false;
    const retryRes = await host.retrySaveImmediateLingxiWhisper(res1.savedReplyForRetry);
    assert.equal(retryRes.ok, true, `retrySaveImmediateLingxiWhisper failed: ${JSON.stringify(retryRes)}`);
    assert.equal(modelCalls, 1, 'Retry-save MUST NOT invoke external model a second time!');
    assert.equal(chat[1].variables[0].dy_lingxi.floorScene.line, '我在识海听见你啦。');
  } finally {
    host.destroy();
  }
});

// ---------------------------------------------------------------------------
// R14 · Pure Legacy Archive Isolation, One-Time Confirmation & High-Version Guard (P0-06)
// ---------------------------------------------------------------------------

test('R14 · Pure pre-light-core legacy chatMetadata stays silently isolated until confirmed once, preserves original backup, and guards high-version data', async (t) => {
  const { createStHostAdapter } = await importRepo('core/stHostAdapter.js');
  const registry = await importRepo('modules/l2WidgetRegistry.js');
  const { default: w02 } = await importRepo('modules/l2Widgets/xiuzhen-chat-group.js');

  const { doc } = createMiniDom();
  const prevDoc = globalThis.document;
  const prevRO = globalThis.ResizeObserver;
  const prevGcs = globalThis.getComputedStyle;
  const prevRaf = globalThis.requestAnimationFrame;
  globalThis.document = doc;
  globalThis.ResizeObserver = class { observe() {} disconnect() {} };
  globalThis.getComputedStyle = () => ({ overflowY: 'auto', overflowX: 'hidden', display: 'block' });
  globalThis.requestAnimationFrame = (fn) => { if (typeof fn === 'function') fn(0); return 0; };

  const stat = makeBaseStat();
  const META_KEY = registry.L2_WIDGET_METADATA_KEY;
  const legacyW02 = {
    initialized: true,
    points: 666,
    unreadCount: 2,
    messages: [{ id: 'leg-1', sender: '太上老君', text: '升级前纯旧档消息', content: '升级前纯旧档消息' }],
  };
  const highVerW03 = {
    v2: { version: 99, payload: { reports: { 'char::苏晚晴': { sensitivityScore: 99 } } } },
    schemaVersion: 99,
  };

  // Zero dy_qiyun on any floor or swipe -> genuine pre-upgrade legacy archive!
  const chat = [
    { is_user: true, mes: '开局' + SCENE_TAG, swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] },
    {
      is_user: false,
      mes: '第1楼' + SCENE_TAG,
      swipe_id: 0,
      swipes: ['分支0' + SCENE_TAG, '分支1' + SCENE_TAG],
      variables: [{ stat_data: structuredClone(stat) }, { stat_data: structuredClone(stat) }],
    },
  ];
  const chatMetadata = {
    [META_KEY]: {
      'xiuzhen-chat-group': structuredClone(legacyW02),
      'daoqu-yudie': structuredClone(highVerW03),
    },
  };
  const ctx = {
    chatId: 'r14-pure-legacy',
    name2: '《道渊》v5.7.1',
    extensionSettings: {},
    chatMetadata,
    chat,
    saveMetadata: async () => true,
  };
  const win = {
    SillyTavern: { getContext: () => ctx },
    TavernHelper: {
      getVariables: ({ message_id: i }) => {
        const m = ctx.chat[i];
        return structuredClone(m?.variables?.[m.swipe_id] || {});
      },
      async updateVariablesWith(fn, { message_id: i }) {
        const m = ctx.chat[i];
        const next = fn(this.getVariables({ message_id: i }));
        m.variables[m.swipe_id] = structuredClone(next);
        return next;
      },
    },
    Mvu: { isDuringExtraAnalysis: () => false, getMvuData: () => ctx.chat[1].variables[ctx.chat[1].swipe_id] },
  };

  registry.clearL2Widgets();
  const host = createStHostAdapter({ win, lazyManifestOverride: [] });
  t.after(() => {
    host.destroy();
    registry.clearL2Widgets();
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
    if (prevRO === undefined) delete globalThis.ResizeObserver;
    else globalThis.ResizeObserver = prevRO;
    if (prevGcs === undefined) delete globalThis.getComputedStyle;
    else globalThis.getComputedStyle = prevGcs;
    if (prevRaf === undefined) delete globalThis.requestAnimationFrame;
    else globalThis.requestAnimationFrame = prevRaf;
  });

  const rw02 = registry.registerL2Widget(w02);
  const deps = {
    side: 'user',
    actualSide: 'user',
    chatId: ctx.chatId,
    isDaoyuan: true,
    hasFloorVariableCapability: () => true,
    getStContext: () => ctx,
    getActiveChatId: () => ctx.chatId,
    getParallelFloorState: () => host.getSnapshot().fateState.parallelFloorState,
    getStatData: () => host.getSnapshot().statData,
    getWidgetState: host.getL2WidgetState,
    setWidgetState: host.setL2WidgetState,
    getUiSettings: host.getL2WidgetUiSettings,
    setUiSettings: host.setL2WidgetUiSettings,
    mutateStatData: host.mutateStatDataSafeViaMvu,
    notify: () => {},
    openSubModal: () => {},
    closeSubModal: () => {},
  };

  // 1) Before confirmation: background badge, headless bridge & prompt context MUST silently isolate!
  const headless = registry.createHeadlessL2WidgetBridge(rw02, deps);
  const unconfirmedState = headless.getWidgetState();
  assert.notEqual(
    unconfirmedState?.points,
    666,
    'Unconfirmed legacy archive MUST be silently isolated from headless/background getWidgetState!',
  );
  const badgeBefore = rw02.getBadge?.(headless, { side: 'user' });
  assert.ok(!badgeBefore || badgeBefore === '0' || badgeBefore?.count === 0, 'Unconfirmed legacy archive must produce zero badge');
  assert.equal(
    chatMetadata[META_KEY]['xiuzhen-chat-group']?.points ??
      chatMetadata[META_KEY]['xiuzhen-chat-group']?.raw?.points ??
      666,
    666,
    'Reading unconfirmed legacy state must never overwrite original chatMetadata with empty state',
  );
  assert.equal(
    chatMetadata[META_KEY]['daoqu-yudie']?.v2?.version,
    99,
    'High-version widget metadata must remain untouched in read-only protection',
  );

  // 2) Mount W02 in UI -> must present the one-time legacy confirmation prompt (接入当前分支 / 重新开始 / 稍后决定)
  const uiBridge = registry.createL2WidgetBridge(rw02, deps);
  const root = doc.createElement('div');
  doc.body.appendChild(root);
  const dispose = rw02.mount(root, uiBridge, { side: 'user', fateState: host.getSnapshot().fateState });
  assert.match(
    root.textContent,
    /接入当前分支/,
    'First-time open of pure legacy W02 archive must render one-time confirmation option "接入当前分支"',
  );
  assert.match(root.textContent, /重新开始/, 'Must render option "从当前分支重新开始"');
  assert.match(root.textContent, /稍后决定/, 'Must render option "稍后决定"');
  if (typeof dispose === 'function') dispose();
});

// ---------------------------------------------------------------------------
// R15 · Mounted All 4 Widgets 16-Floor Continuous Rollback & Cold Reload
// ---------------------------------------------------------------------------

test('R15 · All 4 mounted L2 widgets maintain exact consistency across 16 consecutive floor rollbacks, blank floors, swipes & cold reload', async (t) => {
  const { createStHostAdapter } = await importRepo('core/stHostAdapter.js');
  const registry = await importRepo('modules/l2WidgetRegistry.js');
  const { default: w01 } = await importRepo('modules/l2Widgets/tianming-zaohua-tai.js');
  const { default: w02 } = await importRepo('modules/l2Widgets/xiuzhen-chat-group.js');
  const { default: w03 } = await importRepo('modules/l2Widgets/daoqu-yudie.js');
  const { default: w04 } = await importRepo('modules/l2Widgets/feiyin-lingqi.js');

  const { doc } = createMiniDom();
  const prevDoc = globalThis.document;
  const prevRO = globalThis.ResizeObserver;
  const prevGcs = globalThis.getComputedStyle;
  const prevRaf = globalThis.requestAnimationFrame;
  globalThis.document = doc;
  globalThis.ResizeObserver = class { observe() {} disconnect() {} };
  globalThis.getComputedStyle = () => ({ overflowY: 'auto', overflowX: 'hidden', display: 'block' });
  globalThis.requestAnimationFrame = (fn) => { if (typeof fn === 'function') fn(0); return 0; };

  const stat = makeBaseStat();
  const META_KEY = registry.L2_WIDGET_METADATA_KEY;

  // Build 17 floors (#0..#16): even floors have distinct W01..W04 snapshots on swipe 0 and EMPTY swipe 1 (except floor 0);
  // odd floors are blank floors inheriting upward along selected swipe chain!
  const buildFloorVars = (floor, isEmptyBranch = false) => {
    if (isEmptyBranch) return { stat_data: structuredClone(stat) };
    if (floor % 2 === 1) return { stat_data: structuredClone(stat) }; // Blank floor!
    const score = 40 + floor * 3;
    const pts = 100 + floor * 10;
    const essence = 50 + floor * 5;
    return {
      stat_data: structuredClone(stat),
      dy_lingxi: {
        schemaVersion: 1,
        actStage: 1,
        zaohuaEssence: essence,
        bond: 20 + floor,
      },
      dy_qiyun: {
        schemaVersion: 1,
        trackers: { floorMarker: floor },
        widgets: {
          'xiuzhen-chat-group': {
            initialized: true,
            isRealHostSeed: true,
            points: pts,
            messages: [{ id: `m-${floor}`, channel: 'chat', type: 'text', sender: '天机老人', text: `第${floor}层群讯`, content: `第${floor}层群讯` }],
          },
          'daoqu-yudie': {
            reports: {
              'char::苏晚晴': {
                targetKey: 'char::苏晚晴',
                targetName: '苏晚晴',
                side: 'char',
                sensitivityScore: score,
              },
            },
          },
          'feiyin-lingqi': {
            contracts: {
              'char::苏晚晴': {
                targetName: '苏晚晴',
                pleasurePercent: score,
                crests: [{ id: 'nuli', crestId: 'nuli', name: `印记F${floor}`, bodyPart: '手腕', part: '手腕', customNote: `印记F${floor}`, note: `印记F${floor}` }],
              },
            },
          },
        },
      },
    };
  };

  const chat = Array.from({ length: 17 }, (_, i) => ({
    is_user: false,
    mes: `floor-${i}${SCENE_TAG}`,
    swipe_id: 0,
    swipes: [`主分支${SCENE_TAG}`, `空旁支${SCENE_TAG}`],
    variables: [buildFloorVars(i, false), buildFloorVars(i, true)],
  }));

  // Simulate chatMetadata polluted with floor 16's latest snapshot!
  const chatMetadata = {
    [META_KEY]: structuredClone(chat[16].variables[0].dy_qiyun.widgets),
  };

  const ctx = {
    chatId: 'r15-16floors',
    name2: '《道渊》v5.7.1',
    extensionSettings: {},
    chatMetadata,
    chat,
    saveMetadata: async () => true,
  };
  const win = {
    SillyTavern: { getContext: () => ctx },
    TavernHelper: {
      getVariables: ({ message_id: i }) => {
        const m = ctx.chat[i];
        return structuredClone(m?.variables?.[m.swipe_id] || {});
      },
      async updateVariablesWith(fn, { message_id: i }) {
        const m = ctx.chat[i];
        const next = fn(this.getVariables({ message_id: i }));
        m.variables[m.swipe_id] = structuredClone(next);
        return next;
      },
    },
    Mvu: {
      isDuringExtraAnalysis: () => false,
      getMvuData: () => {
        const top = ctx.chat[ctx.chat.length - 1];
        return top.variables[top.swipe_id];
      },
    },
  };

  registry.clearL2Widgets();
  let host = createStHostAdapter({ win, lazyManifestOverride: [] });
  t.after(() => {
    host.destroy();
    registry.clearL2Widgets();
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
    if (prevRO === undefined) delete globalThis.ResizeObserver;
    else globalThis.ResizeObserver = prevRO;
    if (prevGcs === undefined) delete globalThis.getComputedStyle;
    else globalThis.getComputedStyle = prevGcs;
    if (prevRaf === undefined) delete globalThis.requestAnimationFrame;
    else globalThis.requestAnimationFrame = prevRaf;
  });

  const rw01 = registry.registerL2Widget(w01);
  const rw02 = registry.registerL2Widget(w02);
  const rw03 = registry.registerL2Widget(w03);
  const rw04 = registry.registerL2Widget(w04);

  const mountAndVerifyAt = (expectedSourceFloor) => {
    const snap = host.getSnapshot();
    const expectedEssence = 50 + expectedSourceFloor * 5;
    const expectedPts = 100 + expectedSourceFloor * 10;
    const expectedScore = 40 + expectedSourceFloor * 3;

    assert.equal(snap.fateState.parallelFloorState.lingxi.zaohuaEssence, expectedEssence);

    const makeDeps = (side, targetCharName = '') => ({
      side,
      actualSide: side,
      targetCharName,
      chatId: ctx.chatId,
      isDaoyuan: true,
      getStContext: () => ctx,
      getActiveChatId: () => ctx.chatId,
      getParallelFloorState: () => host.getSnapshot().fateState.parallelFloorState,
      getStatData: () => host.getSnapshot().statData,
      getWidgetState: host.getL2WidgetState,
      setWidgetState: host.setL2WidgetState,
      getUiSettings: host.getL2WidgetUiSettings,
      setUiSettings: host.setL2WidgetUiSettings,
      mutateStatData: host.mutateStatDataSafeViaMvu,
      notify: () => {},
      openSubModal: () => {},
      closeSubModal: () => {},
    });

    // Mount all 4 widgets and verify live rendered DOM matches expectedSourceFloor (NOT floor 16 chatMetadata!)
    const r1 = doc.createElement('div');
    const r2 = doc.createElement('div');
    const r3 = doc.createElement('div');
    const r4 = doc.createElement('div');
    doc.body.append(r1, r2, r3, r4);

    const d1 = rw01.mount(r1, registry.createL2WidgetBridge(rw01, makeDeps('user')), {
      side: 'user',
      fateState: snap.fateState,
    });
    const d2 = rw02.mount(r2, registry.createL2WidgetBridge(rw02, makeDeps('user')), {
      side: 'user',
      fateState: snap.fateState,
    });
    const d3 = rw03.mount(r3, registry.createL2WidgetBridge(rw03, makeDeps('char', '苏晚晴')), {
      side: 'char',
      charName: '苏晚晴',
      charData: stat.道侣.苏晚晴,
      charGender: '女',
      fateState: snap.fateState,
    });
    const d4 = rw04.mount(r4, registry.createL2WidgetBridge(rw04, makeDeps('char', '苏晚晴')), {
      side: 'char',
      charName: '苏晚晴',
      charData: stat.道侣.苏晚晴,
      charGender: '女',
      fateState: snap.fateState,
    });

    assert.match(r1.textContent, new RegExp(String(expectedEssence)), `W01 DOM mismatch at source floor ${expectedSourceFloor}`);
    assert.match(r2.textContent, new RegExp(`第${expectedSourceFloor}层群讯`), `W02 DOM mismatch at source floor ${expectedSourceFloor}`);
    if (expectedSourceFloor < 16) {
      assert.doesNotMatch(r2.textContent, /第16层群讯/, `W02 leaked floor 16 chatMetadata after rollback to ${expectedSourceFloor}`);
    }
    assert.match(r3.textContent, new RegExp(String(expectedScore)), `W03 DOM mismatch at source floor ${expectedSourceFloor}`);
    assert.match(r4.textContent, new RegExp(`印记F${expectedSourceFloor}`), `W04 DOM mismatch at source floor ${expectedSourceFloor}`);
    assert.equal(registry.createL2WidgetBridge(rw02, makeDeps('user')).getWidgetState()?.points, expectedPts);

    for (const d of [d1, d2, d3, d4]) if (typeof d === 'function') d();
    r1.remove();
    r2.remove();
    r3.remove();
    r4.remove();
  };

  // Continuous 16-floor rollback from #16 down to #0!
  for (let floor = 16; floor >= 0; floor--) {
    const expectedEvenSource = floor - (floor % 2);
    mountAndVerifyAt(expectedEvenSource);

    // On even floors > 0, switch to empty swipe 1 -> must inherit from (floor - 2), NEVER floor 16 chatMetadata!
    if (floor > 0 && floor % 2 === 0) {
      ctx.chat[floor].swipe_id = 1;
      mountAndVerifyAt(floor - 2);
      ctx.chat[floor].swipe_id = 0;
    }

    // At floor 8, simulate F5 cold reload from JSON-serialized disk chat & chatMetadata + widget disable/re-enable!
    if (floor === 8) {
      registry.setL2WidgetEnabled('xiuzhen-chat-group', false);
      assert.equal(registry.isL2WidgetUnlocked('xiuzhen-chat-group', host.getSnapshot().statData), false);
      registry.setL2WidgetEnabled('xiuzhen-chat-group', true);

      host.destroy();
      ctx.chat = JSON.parse(JSON.stringify(ctx.chat));
      ctx.chatMetadata = JSON.parse(JSON.stringify(ctx.chatMetadata));
      host = createStHostAdapter({ win, lazyManifestOverride: [] });
      mountAndVerifyAt(8);
    }

    if (floor > 0) ctx.chat.pop();
  }
});

// ---------------------------------------------------------------------------
// P2-01 · 10 Baseline Files + New PLAN v2 Modules Zero Silent Empty catch {}
// ---------------------------------------------------------------------------

test('P2-01 · All 10 baseline files and newly added PLAN v2 modules contain zero silent empty catch {} blocks', () => {
  const baseline10Files = [
    'index.js',
    'core/stHostAdapter.js',
    'core/extraApiEngine.js',
    'core/legacyMigration.js',
    'core/pluginApiBridge.js',
    'core/promptManager.js',
    'core/s012Protocol.js',
    'modules/hudRenderer.js',
    'modules/l2WidgetRegistry.js',
    'modules/portraitManager.js',
  ];
  const newPlanV2OptionalFiles = [
    'core/floorWriteCoordinator.js',
    'modules/l2BranchStateCoordinator.js',
    'modules/hudViewportHelper.js',
  ];

  const violations = [];
  for (const rel of baseline10Files) {
    assert.equal(existsSync(path.join(REPO_ROOT, rel)), true, `Required baseline file missing: ${rel}`);
    const hits = scanSilentEmptyCatch(readRepoText(rel));
    if (hits.length > 0) violations.push({ file: rel, count: hits.length });
  }
  for (const rel of newPlanV2OptionalFiles) {
    if (!existsSync(path.join(REPO_ROOT, rel))) continue;
    const hits = scanSilentEmptyCatch(readRepoText(rel));
    if (hits.length > 0) violations.push({ file: rel, count: hits.length });
  }

  assert.deepEqual(
    violations,
    [],
    `Silent empty catch {} blocks remaining in target files: ${JSON.stringify(violations)}`,
  );
});
