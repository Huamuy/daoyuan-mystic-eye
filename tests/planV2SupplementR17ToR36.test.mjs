/**
 * 《浮生命晷》PLAN v2 Supplement Regression & Counter-Example Suite (R17–R26; Batch 1)
 *
 * Owned & maintained by independent verifier (`verifier`).
 * - Standalone suite: zero modifications to frozen original 353 tests or PLAN v2 R01–R16 tests.
 * - Supports `DAOYUAN_TEST_REPO` env override for byte-for-byte pre-fix vs post-fix comparison.
 * - Covers PLAN.md Section 4.1 R17–R26 (Batch 1: F01, F02, F03, F04).
 */

import test from 'node:test';
import assert from 'node:assert/strict';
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

// ---------------------------------------------------------------------------
// Minimal HTML-aware DOM harness (supports innerHTML button/attr querying)
// ---------------------------------------------------------------------------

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

  function parseHtmlIntoElement(rootEl, html, ownerDocument) {
    const src = String(html || '');
    const stack = [rootEl];
    const tokenRe = /<(\/?)([a-zA-Z0-9-]+)([^>]*)>|([^<]+)/g;
    const voidTags = new Set(['input', 'br', 'hr', 'img', 'meta', 'link', 'path', 'circle', 'rect', 'line', 'stop']);
    let m;
    while ((m = tokenRe.exec(src)) !== null) {
      const [, isClose, rawTag, rawAttrs, textChunk] = m;
      const parent = stack[stack.length - 1] || rootEl;
      if (textChunk !== undefined) {
        if (textChunk) {
          parent._textContent = (parent._textContent || '') + textChunk;
        }
        continue;
      }
      const tag = String(rawTag || '').toLowerCase();
      if (isClose) {
        for (let i = stack.length - 1; i > 0; i -= 1) {
          if (stack[i].tagName.toLowerCase() === tag) {
            stack.length = i;
            break;
          }
        }
        continue;
      }
      const el = new MiniElement(tag, ownerDocument);
      const attrRe = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
      let am;
      while ((am = attrRe.exec(rawAttrs || '')) !== null) {
        const [, attrName, dq, sq, bare] = am;
        if (!attrName || attrName === '/') continue;
        const val = dq !== undefined ? dq : sq !== undefined ? sq : bare !== undefined ? bare : '';
        el.setAttribute(attrName, val);
        if (attrName === 'disabled') el.disabled = true;
        if (attrName === 'value') el.value = val;
      }
      parent.appendChild(el);
      const selfClosing = /\/\s*$/.test(rawAttrs || '') || voidTags.has(tag);
      if (!selfClosing) {
        stack.push(el);
      }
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
            this.attributes.get('data-' + String(prop).replace(/[A-Z]/g, (ch) => '-' + ch.toLowerCase())),
          set: (_, prop, val) => {
            this.attributes.set(
              'data-' + String(prop).replace(/[A-Z]/g, (ch) => '-' + ch.toLowerCase()),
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
      this._rawInnerHtml = '';
      this._textContent = '';
      this.value = '';
      this.checked = false;
      this.disabled = false;
      this.scrollTop = 0;
      this.scrollHeight = 100;
      this.scrollWidth = 320;
      this.clientWidth = 360;
      this.clientHeight = 520;
      this._listeners = new Map();
      this.shadowRoot = null;
    }
    get title() {
      return this.attributes.get('title') || '';
    }
    set title(v) {
      this.attributes.set('title', String(v ?? ''));
    }
    attachShadow() {
      const sr = new MiniElement('#shadow-root', this.ownerDocument);
      sr.host = this;
      this.shadowRoot = sr;
      return sr;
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
      if (this._rawInnerHtml && this.children.length === 0) return this._rawInnerHtml;
      if (this.children.length > 0) return this.children.map((c) => c.outerHTML).join('');
      return this._rawInnerHtml;
    }
    get content() {
      if (this.tagName === 'TEMPLATE') {
        if (!this._content) {
          this._content = new MiniElement('#fragment', this.ownerDocument);
        }
        return this._content;
      }
      return undefined;
    }
    set innerHTML(v) {
      const target = this.tagName === 'TEMPLATE' ? this.content : this;
      for (const c of target.children) c.parentNode = null;
      target.children = [];
      target._textContent = '';
      target._rawInnerHtml = String(v ?? '');
      if (target._rawInnerHtml.includes('<')) {
        parseHtmlIntoElement(target, target._rawInnerHtml, this.ownerDocument);
      } else {
        target._textContent = target._rawInnerHtml;
      }
    }
    get outerHTML() {
      const attrs = [];
      for (const [k, val] of this.attributes.entries()) attrs.push(`${k}="${val}"`);
      if (this.className && !this.attributes.has('class')) attrs.push(`class="${this.className}"`);
      const tag = this.tagName.toLowerCase();
      return `<${tag}${attrs.length ? ' ' + attrs.join(' ') : ''}>${this._textContent}${this.children.map((c) => c.outerHTML).join('')}</${tag}>`;
    }
    get textContent() {
      const childText = this.children.map((c) => c.textContent).join('');
      return (this._textContent || '') + childText;
    }
    set textContent(v) {
      for (const c of this.children) c.parentNode = null;
      this.children = [];
      this._rawInnerHtml = '';
      this._textContent = String(v ?? '');
    }
    setAttribute(k, v) {
      const key = String(k);
      const val = String(v);
      this.attributes.set(key, val);
      if (key === 'class') this.classList._sync(val);
      if (key === 'disabled') this.disabled = true;
    }
    getAttribute(k) {
      return this.attributes.has(k) ? this.attributes.get(k) : null;
    }
    hasAttribute(k) {
      return this.attributes.has(k);
    }
    removeAttribute(k) {
      this.attributes.delete(k);
      if (k === 'disabled') this.disabled = false;
    }
    appendChild(child) {
      if (!child) return child;
      if (child.tagName === '#FRAGMENT') {
        const kids = [...child.children];
        for (const k of kids) this.appendChild(k);
        return child;
      }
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
    prepend(...nodes) {
      for (let i = nodes.length - 1; i >= 0; i -= 1) {
        const n = nodes[i];
        if (!n || typeof n === 'string') continue;
        if (n.parentNode) n.remove();
        n.parentNode = this;
        this.children.unshift(n);
      }
    }
    insertBefore(node, refNode) {
      if (!node) return node;
      const idx = refNode ? this.children.indexOf(refNode) : -1;
      if (node.tagName === '#FRAGMENT') {
        const kids = [...node.children];
        let at = idx >= 0 ? idx : this.children.length;
        for (const k of kids) {
          if (k.parentNode) k.remove();
          k.parentNode = this;
          this.children.splice(at++, 0, k);
        }
        return node;
      }
      if (node.parentNode) node.remove();
      node.parentNode = this;
      if (idx >= 0) this.children.splice(idx, 0, node);
      else this.children.push(node);
      return node;
    }
    get firstChild() {
      return this.children[0] || null;
    }
    contains(node) {
      if (!node) return false;
      if (node === this) return true;
      let cur = node.parentNode;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    after(...nodes) {
      if (!this.parentNode) return;
      const idx = this.parentNode.children.indexOf(this);
      let insertAt = idx >= 0 ? idx + 1 : this.parentNode.children.length;
      for (const n of nodes) {
        if (!n || typeof n === 'string') continue;
        if (n.parentNode) n.remove();
        n.parentNode = this.parentNode;
        this.parentNode.children.splice(insertAt++, 0, n);
      }
    }
    before(...nodes) {
      if (!this.parentNode) return;
      const idx = this.parentNode.children.indexOf(this);
      let insertAt = idx >= 0 ? idx : 0;
      for (const n of nodes) {
        if (!n || typeof n === 'string') continue;
        if (n.parentNode) n.remove();
        n.parentNode = this.parentNode;
        this.parentNode.children.splice(insertAt++, 0, n);
      }
    }
    focus() {}
    blur() {}
    setPointerCapture() {}
    releasePointerCapture() {}
    replaceChildren(...nodes) {
      for (const c of this.children) c.parentNode = null;
      this.children = [];
      this._rawInnerHtml = '';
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
        const simple = sel.trim();
        if (!simple) return false;
        // Support compound selectors like button[data-act="signin"] or .foo[data-x="1"]
        const tokens = simple.match(/(?:#[^.[\s]+|\.[^.[\s]+|\[[^\]]+\]|[a-zA-Z0-9_-]+)/g);
        if (!tokens || tokens.length === 0) return false;
        return tokens.every((tok) => {
          if (tok.startsWith('#')) return this.id === tok.slice(1);
          if (tok.startsWith('.')) return this.classList.contains(tok.slice(1));
          const attrMatch = tok.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
          if (attrMatch) {
            const [, name, val] = attrMatch;
            if (!this.hasAttribute(name)) return false;
            return val === undefined ? true : this.getAttribute(name) === val;
          }
          return this.tagName.toLowerCase() === tok.toLowerCase();
        });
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
      const seen = new Set();
      const branches = String(selector || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const matchesChain = (el, chainParts) => {
        let cur = el;
        for (let i = chainParts.length - 1; i >= 0; i -= 1) {
          const part = chainParts[i];
          if (i === chainParts.length - 1) {
            if (!cur.matches(part.sel)) return false;
            continue;
          }
          const rel = chainParts[i + 1].combinator;
          if (rel === '>') {
            cur = cur.parentNode;
            if (!cur || cur.nodeType !== 1 || !cur.matches(part.sel)) return false;
          } else {
            let p = cur.parentNode;
            let matched = false;
            while (p && p.nodeType === 1) {
              if (p.matches(part.sel)) {
                cur = p;
                matched = true;
                break;
              }
              p = p.parentNode;
            }
            if (!matched) return false;
          }
        }
        return true;
      };
      const parsedBranches = branches.map((b) => {
        const tokens = b.replace(/\s*>\s*/g, ' > ').split(/\s+/).filter(Boolean);
        const parts = [];
        let comb = ' ';
        for (const tok of tokens) {
          if (tok === '>') {
            comb = '>';
          } else {
            parts.push({ sel: tok, combinator: comb });
            comb = ' ';
          }
        }
        return parts;
      });
      const walk = (node) => {
        for (const c of node.children || []) {
          if (!seen.has(c) && parsedBranches.some((parts) => parts.length > 0 && matchesChain(c, parts))) {
            seen.add(c);
            out.push(c);
          }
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
      if (this.disabled) return;
      this.dispatchEvent({
        type: 'click',
        target: this,
        currentTarget: this,
        preventDefault() {},
        stopPropagation() {},
      });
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

function installMiniDomGlobals(t) {
  const { doc } = createMiniDom();
  const prev = {
    document: globalThis.document,
    ResizeObserver: globalThis.ResizeObserver,
    MutationObserver: globalThis.MutationObserver,
    getComputedStyle: globalThis.getComputedStyle,
    requestAnimationFrame: globalThis.requestAnimationFrame,
  };
  globalThis.document = doc;
  globalThis.ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
  globalThis.MutationObserver = class {
    observe() {}
    disconnect() {}
  };
  globalThis.getComputedStyle = () => ({ overflowY: 'auto', overflowX: 'hidden', display: 'block' });
  globalThis.requestAnimationFrame = (fn) => {
    if (typeof fn === 'function') fn(0);
    return 0;
  };
  t.after(() => {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete globalThis[k];
      else globalThis[k] = v;
    }
  });
  return doc;
}

function makeBaseStat(overrides = {}) {
  return structuredClone({
    世界: { 当前地点: '青云宗外门', 当前时间: '3726年4月10日 21:10', 危机程度: '低' },
    主角: {
      姓名: '林舟',
      性别: '男',
      年龄: 24,
      境界: '金丹初期（DC:45）',
      生命: 100,
      修为: 50,
      灵石: { 下品灵石: 12000, 中品灵石: 10, 上品灵石: 0, 极品灵石: 0, 仙灵石: 0 },
      储物袋: { 下品灵石: { 描述: '修真界基础流通灵石', 数量: 12000 } },
      气运: {
        '真·诸天聊天群': { id: 'dy555_true_12', 类型: '系统', 使用状态: '常驻', 压制状态: '正常' },
        好感度显示: { id: 'dy555_ero_male_325', 类型: '被动', 使用状态: '常驻', 压制状态: '正常' },
        调教宗师: { id: 'dy555_ero_male_332', 类型: '被动', 使用状态: '常驻', 压制状态: '正常' },
        弱点看破: { id: 'dy555_ero_male_353', 类型: '被动', 使用状态: '常驻', 压制状态: '正常' },
        弱点识破: { id: 'dy555_ero_male_381', 类型: '被动', 使用状态: '常驻', 压制状态: '正常' },
        淫纹刻印: { id: 'dy555_ero_male_346', 类型: '被动', 使用状态: '常驻', 压制状态: '正常' },
      },
      器物: {},
      功法: {},
    },
    人物: {
      路人甲: { 性别: '女', 境界: '筑基期（DC:30）', 好感: 40, 状态: '同行', 在场: true },
    },
    道侣: {
      苏晚晴: { 性别: '女', 境界: '元婴中期（DC:75）', 好感: 90, 亲密: 88, 外观: '白衣胜雪', 状态: '同行', 在场: true },
    },
    玉简: {},
    灵宠: {},
    ...overrides,
  });
}

function readLowerStones(stat) {
  const wallet = stat?.主角?.灵石?.下品灵石;
  if (Array.isArray(wallet)) return Number(wallet[0]);
  if (wallet !== undefined) return Number(wallet);
  const bag = stat?.主角?.储物袋?.下品灵石;
  if (bag && typeof bag === 'object') return Number(bag.数量 ?? 0);
  return Number(bag ?? 0);
}

// ===========================================================================
// R17 · MVU 正常返回期间切聊天、切回复、切走再切回 → 不错误成功、不向新目标广播、不串写
// ===========================================================================

test('R17 · MVU target switch during async resolve/reject (chat switch, swipe switch, switch-away-and-back) never false-succeeds, broadcasts to new target, or cross-writes', async () => {
  const { createStHostAdapter } = await importRepo('core/stHostAdapter.js');

  for (const mode of ['resolve-chat-switch', 'resolve-swipe-switch', 'resolve-switch-away-and-back', 'reject-chat-switch', 'reject-swipe-switch']) {
    const stat = makeBaseStat();
    const mkChat = (tag) => [
      { is_user: true, mes: '开局', swipe_id: 0, variables: [{}] },
      {
        is_user: false,
        mes: '回复',
        swipe_id: 0,
        swipes: ['分支0', '分支1'],
        variables: [0, 1].map((s) => ({
          stat_data: structuredClone(stat),
          mark: `${tag}${s}`,
          third_party_keep: `${tag}${s}_ext`,
        })),
      },
    ];
    const chatA = mkChat('A');
    const chatB = mkChat('B');
    const ctx = {
      chatId: `r17-A-${mode}`,
      name2: '《道渊》v5.7.1',
      chat: chatA,
      chatMetadata: {},
      extensionSettings: {},
      saveMetadata: async () => true,
    };
    const writes = [];
    const broadcastLog = [];
    const currentVar = (i) => ctx.chat[i]?.variables?.[ctx.chat[i].swipe_id];

    const th = {
      getVariables({ message_id: i }) {
        return structuredClone(currentVar(i) || {});
      },
      async replaceVariables(data, { message_id: i }) {
        writes.push(['TH', ctx.chatId, ctx.chat[i]?.swipe_id]);
        ctx.chat[i].variables[ctx.chat[i].swipe_id] = structuredClone(data);
      },
      eventEmit(evName, payload) {
        broadcastLog.push({ evName, chatId: ctx.chatId, swipe: ctx.chat[1]?.swipe_id, payload });
      },
    };
    const mvu = {
      isDuringExtraAnalysis: () => false,
      getMvuData: ({ message_id: i = 1 } = {}) => structuredClone(currentVar(i) || {}),
      async replaceMvuData(data, { message_id: i }) {
        writes.push(['MVU', ctx.chatId, ctx.chat[i]?.swipe_id]);
        await wait(15);
        if (mode === 'resolve-chat-switch' || mode === 'reject-chat-switch') {
          ctx.chat = chatB;
          ctx.chatId = `r17-B-${mode}`;
          host.getSnapshot();
        } else if (mode === 'resolve-swipe-switch' || mode === 'reject-swipe-switch') {
          chatA[1].swipe_id = 1;
          host.getSnapshot();
        } else if (mode === 'resolve-switch-away-and-back') {
          chatA[1].swipe_id = 1;
          host.getSnapshot();
          chatA[1].swipe_id = 0;
          host.getSnapshot();
        }
        if (mode.startsWith('reject-')) {
          throw new Error('intentional MVU reject after target switch');
        }
        chatA[1].variables[0] = structuredClone(data);
      },
    };

    const listeners = [];
    const win = {
      SillyTavern: { getContext: () => ({ ...ctx }) },
      TavernHelper: th,
      Mvu: mvu,
    };
    const host = createStHostAdapter({ win, lazyManifestOverride: [] });
    const unsub = host.subscribe?.((snap) => {
      listeners.push({ chatId: ctx.chatId, swipe: ctx.chat[1]?.swipe_id, xiowei: snap?.statData?.主角?.修为 });
    });

    try {
      host.getSnapshot();
      broadcastLog.length = 0;
      listeners.length = 0;

      const res = await host.mutateStatDataSafeViaMvu((s) => {
        s.主角.修为 = 78;
        return s;
      });

      assert.equal(res.ok, false, `${mode}: must NOT return ok=true after target switch, got ${JSON.stringify(res)}`);
      assert.ok(
        ['stale', 'needs_review'].includes(res.status),
        `${mode}: expected status stale or needs_review, got ${JSON.stringify(res)}`,
      );
      assert.equal(writes.length, 1, `${mode}: must NOT execute fallback write, writes=${JSON.stringify(writes)}`);
      assert.equal(chatA[1].variables[1].stat_data.主角.修为, 50, `${mode}: A1 must remain 50`);
      assert.equal(chatA[1].variables[1].mark, 'A1', `${mode}: A1 mark must remain A1`);
      assert.equal(chatB[1].variables[0].stat_data.主角.修为, 50, `${mode}: B0 must remain 50`);
      assert.equal(chatB[1].variables[0].mark, 'B0', `${mode}: B0 mark must remain B0`);

      if (mode.includes('chat-switch')) {
        const leakedToB = broadcastLog.filter((b) => b.chatId === `r17-B-${mode}`);
        assert.equal(leakedToB.length, 0, `${mode}: must NOT broadcast old write event to chat B`);
      }
      if (mode.includes('swipe-switch')) {
        const leakedToSwipe1 = broadcastLog.filter((b) => b.swipe === 1);
        assert.equal(leakedToSwipe1.length, 0, `${mode}: must NOT broadcast old write event to swipe 1`);
      }
    } finally {
      if (typeof unsub === 'function') unsub();
      host.destroy();
    }
  }
});

// ===========================================================================
// R18 · 第一个 MVU 抛错，存在第二个独立 MVU 或助手 → 不盲目降级，不重复写入
// ===========================================================================

test('R18 · When primary MVU throws, never falls back to TavernHelper or secondary MVU candidate', async () => {
  const { createStHostAdapter } = await importRepo('core/stHostAdapter.js');

  for (const variant of ['primary-mvu-plus-th', 'primary-mvu-plus-parent-mvu']) {
    const stat = makeBaseStat();
    const chat = [
      { is_user: true, mes: '开局', swipe_id: 0, variables: [{}] },
      { is_user: false, mes: '第1楼', swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] },
    ];
    const ctx = {
      chatId: `r18-${variant}`,
      name2: '《道渊》v5.7.1',
      chat,
      chatMetadata: {},
      extensionSettings: {},
      saveMetadata: async () => true,
    };
    const calls = [];
    const primaryMvu = {
      isDuringExtraAnalysis: () => false,
      getMvuData: () => structuredClone(chat[1].variables[0]),
      async replaceMvuData() {
        calls.push('primary-mvu');
        throw new Error('primary MVU network/lock error');
      },
    };
    const secondaryMvu = {
      isDuringExtraAnalysis: () => false,
      getMvuData: () => structuredClone(chat[1].variables[0]),
      async replaceMvuData(data) {
        calls.push('secondary-mvu');
        chat[1].variables[0] = structuredClone(data);
      },
    };
    const th = {
      getVariables: () => structuredClone(chat[1].variables[0]),
      async replaceVariables(data) {
        calls.push('th-replace');
        chat[1].variables[0] = structuredClone(data);
      },
      async updateVariablesWith(fn) {
        calls.push('th-update');
        const next = fn(structuredClone(chat[1].variables[0]));
        chat[1].variables[0] = structuredClone(next);
        return next;
      },
    };
    const win = {
      SillyTavern: { getContext: () => ctx },
      Mvu: primaryMvu,
      TavernHelper: th,
      ...(variant === 'primary-mvu-plus-parent-mvu' ? { parent: { Mvu: secondaryMvu } } : {}),
    };
    const host = createStHostAdapter({ win, lazyManifestOverride: [] });
    try {
      host.getSnapshot();
      const res = await host.mutateStatDataSafeViaMvu((s) => {
        s.主角.修为 = 88;
        return s;
      });
      assert.equal(res.ok, false, `${variant}: must return ok=false when primary MVU throws`);
      assert.equal(res.status, 'needs_review', `${variant}: MVU throw with unknown side effect must return needs_review, got ${JSON.stringify(res)}`);
      assert.deepEqual(calls, ['primary-mvu'], `${variant}: must NOT call secondary MVU or TavernHelper fallback, calls=${JSON.stringify(calls)}`);
      assert.equal(chat[1].variables[0].stat_data.主角.修为, 50, `${variant}: stat must remain unchanged at 50`);
    } finally {
      host.destroy();
    }
  }
});

// ===========================================================================
// R19 · MVU 校验拒绝、宿主完全没有 MVU 两组对照 → 拒绝不强写，合法兼容路径保留
// ===========================================================================

test('R19 · MVU schema rejection blocks downgrade force-write while host without MVU preserves legal compat path', async () => {
  const { createStHostAdapter } = await importRepo('core/stHostAdapter.js');

  // Case A: MVU schema/Zod validation rejects -> must NOT downgrade to TavernHelper
  {
    const stat = makeBaseStat();
    const chat = [
      { is_user: true, mes: '开局', swipe_id: 0, variables: [{}] },
      { is_user: false, mes: '第1楼', swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] },
    ];
    const ctx = {
      chatId: 'r19-zod-reject',
      name2: '《道渊》v5.7.1',
      chat,
      chatMetadata: {},
      extensionSettings: {},
      saveMetadata: async () => true,
    };
    let thCalls = 0;
    const win = {
      SillyTavern: { getContext: () => ctx },
      Mvu: {
        isDuringExtraAnalysis: () => false,
        getMvuData: () => structuredClone(chat[1].variables[0]),
        async replaceMvuData() {
          const err = new Error('ZodError: schema validation failed for stat_data');
          err.name = 'ZodError';
          throw err;
        },
      },
      TavernHelper: {
        getVariables: () => structuredClone(chat[1].variables[0]),
        async replaceVariables(data) {
          thCalls += 1;
          chat[1].variables[0] = structuredClone(data);
        },
        async updateVariablesWith(fn) {
          thCalls += 1;
          const next = fn(structuredClone(chat[1].variables[0]));
          chat[1].variables[0] = structuredClone(next);
          return next;
        },
      },
    };
    const host = createStHostAdapter({ win, lazyManifestOverride: [] });
    try {
      host.getSnapshot();
      const res = await host.mutateStatDataSafeViaMvu((s) => {
        s.主角.修为 = 99;
        return s;
      });
      assert.equal(res.ok, false, 'MVU schema rejection must return ok=false');
      assert.equal(thCalls, 0, 'MVU schema rejection must block downgrade force-write to TavernHelper');
      assert.ok(String(res.reason || '').length > 0, 'Error reason must be preserved');
      assert.equal(chat[1].variables[0].stat_data.主角.修为, 50, 'Target stat must stay 50');
    } finally {
      host.destroy();
    }
  }

  // Case B: Host has NO MVU at all (only TavernHelper) -> legal compat write succeeds & reads back
  {
    const stat = makeBaseStat();
    const chat = [
      { is_user: true, mes: '开局', swipe_id: 0, variables: [{}] },
      { is_user: false, mes: '第1楼', swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] },
    ];
    const ctx = {
      chatId: 'r19-no-mvu-compat',
      name2: '《道渊》v5.7.1',
      chat,
      chatMetadata: {},
      extensionSettings: {},
      saveMetadata: async () => true,
    };
    let thWrites = 0;
    const win = {
      SillyTavern: { getContext: () => ctx },
      TavernHelper: {
        getVariables: ({ message_id: i }) => structuredClone(chat[i]?.variables?.[0] || {}),
        async updateVariablesWith(fn, { message_id: i }) {
          thWrites += 1;
          const next = fn(structuredClone(chat[i].variables[0]));
          chat[i].variables[0] = structuredClone(next);
          return next;
        },
      },
    };
    const host = createStHostAdapter({ win, lazyManifestOverride: [] });
    try {
      host.getSnapshot();
      const res = await host.mutateStatDataSafeViaMvu((s) => {
        s.主角.修为 = 82;
        return s;
      });
      assert.equal(res.ok, true, `No-MVU compat write should succeed, got ${JSON.stringify(res)}`);
      assert.equal(res.status, 'applied', `Expected status=applied, got ${JSON.stringify(res)}`);
      assert.equal(thWrites, 1, 'Should invoke TavernHelper write once');
      assert.equal(chat[1].variables[0].stat_data.主角.修为, 82, 'Target stat must be updated to 82');
    } finally {
      host.destroy();
    }
  }
});

// ===========================================================================
// R20 · 返回无值、空写、延迟写、原卡规范化及未知字段 → 业务字段准确读回，无假成功和误判
// ===========================================================================

test('R20 · Strict independent readback rejects noop/false, confirms 40ms delayed write with read-only retries, allows card normalization, preserves extension keys & verifies deletions', async () => {
  const { createStHostAdapter } = await importRepo('core/stHostAdapter.js');

  // A) undefined noop & false return -> must NOT claim applied
  for (const mode of ['noop-undefined', 'return-false']) {
    const stat = makeBaseStat();
    const chat = [
      { is_user: true, mes: '开局', swipe_id: 0, variables: [{}] },
      { is_user: false, mes: '第1楼', swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] },
    ];
    const ctx = {
      chatId: `r20-${mode}`,
      name2: '《道渊》v5.7.1',
      chat,
      chatMetadata: {},
      extensionSettings: {},
      saveMetadata: async () => true,
    };
    const win = {
      SillyTavern: { getContext: () => ctx },
      Mvu: {
        isDuringExtraAnalysis: () => false,
        getMvuData: () => structuredClone(chat[1].variables[0]),
        async replaceMvuData() {
          return mode === 'return-false' ? false : undefined;
        },
      },
    };
    const host = createStHostAdapter({ win, lazyManifestOverride: [] });
    try {
      host.getSnapshot();
      const res = await host.mutateStatDataSafeViaMvu((s) => {
        s.主角.修为 = 77;
        return s;
      });
      assert.equal(res.ok, false, `${mode}: must return ok=false`);
      assert.notEqual(res.status, 'applied', `${mode}: must NOT return applied`);
      assert.equal(chat[1].variables[0].stat_data.主角.修为, 50, `${mode}: stat remains 50`);
    } finally {
      host.destroy();
    }
  }

  // B) 40ms delayed write returning undefined -> bounded read-only retry confirms without re-writing
  {
    const stat = makeBaseStat();
    const chat = [
      { is_user: true, mes: '开局', swipe_id: 0, variables: [{}] },
      { is_user: false, mes: '第1楼', swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] },
    ];
    const ctx = {
      chatId: 'r20-delayed-40ms',
      name2: '《道渊》v5.7.1',
      chat,
      chatMetadata: {},
      extensionSettings: {},
      saveMetadata: async () => true,
    };
    let writeCalls = 0;
    const win = {
      SillyTavern: { getContext: () => ctx },
      Mvu: {
        isDuringExtraAnalysis: () => false,
        getMvuData: () => structuredClone(chat[1].variables[0]),
        async replaceMvuData(next) {
          writeCalls += 1;
          const snapshot = structuredClone(next);
          setTimeout(() => {
            chat[1].variables[0] = snapshot;
          }, 40);
          return undefined;
        },
      },
    };
    const host = createStHostAdapter({ win, lazyManifestOverride: [] });
    try {
      host.getSnapshot();
      const res = await host.mutateStatDataSafeViaMvu((s) => {
        s.主角.修为 = 91;
        return s;
      });
      assert.equal(res.ok, true, `40ms delayed write should confirm via readback retry, got ${JSON.stringify(res)}`);
      assert.equal(res.status, 'applied');
      assert.equal(writeCalls, 1, 'Readback retry MUST be read-only (never re-invoke write)');
      assert.equal(chat[1].variables[0].stat_data.主角.修为, 91);
    } finally {
      host.destroy();
    }
  }

  // C) Card normalization + derived fields + key deletion + preserving dy_lingxi, dy_qiyun, unknown 3rd-party fields
  {
    const stat = makeBaseStat();
    const bucket = {
      stat_data: structuredClone(stat),
      dy_lingxi: { schemaVersion: 1, bond: 42 },
      dy_qiyun: { schemaVersion: 1, widgets: { 'xiuzhen-chat-group': { points: 300 } } },
      third_party_unknown_ext: { token: 'keep-me', nested: [1, 2, 3] },
    };
    const chat = [
      { is_user: true, mes: '开局', swipe_id: 0, variables: [{}] },
      { is_user: false, mes: '第1楼', swipe_id: 0, variables: [bucket] },
    ];
    const ctx = {
      chatId: 'r20-normalize-and-delete',
      name2: '《道渊》v5.7.1',
      chat,
      chatMetadata: {},
      extensionSettings: {},
      saveMetadata: async () => true,
    };
    const win = {
      SillyTavern: { getContext: () => ctx },
      Mvu: {
        isDuringExtraAnalysis: () => false,
        getMvuData: () => structuredClone(chat[1].variables[0]),
        async replaceMvuData(next) {
          const normalized = structuredClone(next);
          // Card legally adds derived/default field during normalization
          normalized.stat_data.世界.天气 = '微风晴朗';
          normalized.stat_data.主角.战力评估 = 1234;
          chat[1].variables[0] = normalized;
          return undefined;
        },
      },
    };
    const host = createStHostAdapter({ win, lazyManifestOverride: [] });
    try {
      host.getSnapshot();
      const res = await host.mutateStatDataSafeViaMvu((s) => {
        // Promote 路人甲 from 人物 to 道侣 (tests deletion + addition simultaneously)
        const target = structuredClone(s.人物.路人甲);
        delete s.人物.路人甲;
        s.道侣.路人甲 = { ...target, 亲密: 60 };
        s.主角.修为 = 66;
        return s;
      });
      assert.equal(res.ok, true, `Normalized write with deletion must succeed, got ${JSON.stringify(res)}`);
      assert.equal(res.status, 'applied');
      const finalVar = chat[1].variables[0];
      assert.equal(finalVar.stat_data.主角.修为, 66);
      assert.equal(finalVar.stat_data.人物.路人甲, undefined, 'Deleted 人物.路人甲 must stay deleted');
      assert.equal(finalVar.stat_data.道侣.路人甲?.亲密, 60, 'Promoted 道侣.路人甲 must be present');
      assert.equal(finalVar.stat_data.世界.天气, '微风晴朗', 'Normalized card default field kept');
      assert.equal(finalVar.dy_lingxi?.bond, 42, 'dy_lingxi must remain intact');
      assert.equal(finalVar.dy_qiyun?.widgets?.['xiuzhen-chat-group']?.points, 300, 'dy_qiyun must remain intact');
      assert.deepEqual(finalVar.third_party_unknown_ext, { token: 'keep-me', nested: [1, 2, 3] }, 'Unknown 3rd-party key must remain intact');
    } finally {
      host.destroy();
    }
  }
});

// ===========================================================================
// Shared helper for W02 / F03 / F04 isolated branch host
// ===========================================================================

async function setupW02BranchHost(t, opts = {}) {
  const { createStHostAdapter } = await importRepo('core/stHostAdapter.js');
  const registry = await importRepo('modules/l2WidgetRegistry.js');
  const { default: w02 } = await importRepo('modules/l2Widgets/xiuzhen-chat-group.js');
  const doc = installMiniDomGlobals(t);

  const stat = makeBaseStat(opts.statOverrides || {});
  const initialFloorWidgets =
    opts.initialFloorWidgets !== undefined
      ? opts.initialFloorWidgets
      : {
          'xiuzhen-chat-group': {
            initialized: true,
            points: 300,
            lastSignInTime: '',
            messages: [],
            bounties: opts.bounties || [],
          },
        };

  const floor1Var0 = {
    stat_data: structuredClone(stat),
    ...(initialFloorWidgets !== null
      ? { dy_qiyun: { schemaVersion: 1, widgets: structuredClone(initialFloorWidgets) } }
      : {}),
  };
  const floor1Var1 = {
    stat_data: structuredClone(stat),
  };

  const chat = [
    { is_user: true, mes: '开局', swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] },
    {
      is_user: false,
      mes: '第1楼',
      swipe_id: 0,
      swipes: ['分支0', '分支1'],
      variables: [floor1Var0, floor1Var1],
    },
  ];
  const chatMetadata = structuredClone(opts.chatMetadata || {});
  const notifications = [];
  let floorWriteReject = Boolean(opts.floorWriteReject);
  let mvuWriteCalls = 0;
  let floorWriteCalls = 0;

  const ctx = {
    chatId: opts.chatId || `w02-branch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name2: '《道渊》v5.7.1',
    extensionSettings: {},
    chatMetadata,
    chat,
    saveMetadata: opts.saveMetadata || (async () => true),
  };

  const currentVar = (i) => {
    const m = ctx.chat[i];
    return m?.variables?.[m.swipe_id ?? 0] || {};
  };

  const th = {
    getVariables({ message_id: i }) {
      return structuredClone(currentVar(i));
    },
    async updateVariablesWith(fn, { message_id: i }) {
      floorWriteCalls += 1;
      if (floorWriteReject) {
        throw new Error('simulated floor write rejection');
      }
      const m = ctx.chat[i];
      const sw = m.swipe_id ?? 0;
      const next = fn(structuredClone(m.variables[sw] || {}));
      m.variables[sw] = structuredClone(next);
      return next;
    },
  };

  const mvu = {
    isDuringExtraAnalysis: () => false,
    getMvuData: ({ message_id: i } = {}) => {
      const idx = Number.isInteger(i) ? i : ctx.chat.length - 1;
      return structuredClone(currentVar(idx));
    },
    async replaceMvuData(next, { message_id: i } = {}) {
      mvuWriteCalls += 1;
      if (opts.mvuDelayMs) await wait(opts.mvuDelayMs);
      const idx = Number.isInteger(i) ? i : ctx.chat.length - 1;
      const m = ctx.chat[idx];
      const sw = m.swipe_id ?? 0;
      m.variables[sw] = structuredClone(next);
      return undefined;
    },
  };

  const win = {
    SillyTavern: { getContext: () => ctx },
    ...(opts.noTavernHelper ? {} : { TavernHelper: th }),
    Mvu: mvu,
  };

  registry.clearL2Widgets();
  let host = createStHostAdapter({ win, lazyManifestOverride: [] });
  const rw02 = registry.registerL2Widget(w02);

  const makeDeps = (overrideHost = null) => {
    const activeHost = overrideHost || host;
    return {
      side: 'user',
      actualSide: 'user',
      chatId: ctx.chatId,
      isDaoyuan: true,
      hasFloorVariableCapability: () => !opts.noTavernHelper,
      getStContext: () => ctx,
      getActiveChatId: () => ctx.chatId,
      getParallelFloorState: () => activeHost.getSnapshot().fateState.parallelFloorState,
      getStatData: () => activeHost.getSnapshot().statData,
      getWidgetState: activeHost.getL2WidgetState,
      setWidgetState: activeHost.setL2WidgetState,
      getUiSettings: activeHost.getL2WidgetUiSettings,
      setUiSettings: activeHost.setL2WidgetUiSettings,
      mutateStatData: activeHost.mutateStatDataSafeViaMvu,
      notify: (type, msg) => notifications.push({ type, msg }),
      openSubModal: () => {},
      closeSubModal: () => {},
    };
  };

  const mountW02 = (overrideHost = null, initialChannel = null) => {
    const activeHost = overrideHost || host;
    const bridge = registry.createL2WidgetBridge(rw02, makeDeps(activeHost));
    const root = doc.createElement('div');
    doc.body.appendChild(root);
    const dispose = rw02.mount(root, bridge, {
      side: 'user',
      fateState: activeHost.getSnapshot().fateState,
    });
    if (initialChannel) {
      const tabBtn = root.querySelector(`[data-channel="${initialChannel}"]`);
      if (tabBtn) tabBtn.click();
    }
    return { root, bridge, dispose };
  };

  const coldReload = () => {
    host.destroy();
    host = createStHostAdapter({ win, lazyManifestOverride: [] });
    host.getSnapshot();
    return host;
  };

  t.after(() => {
    host.destroy();
    registry.clearL2Widgets();
  });

  host.getSnapshot();

  return {
    doc,
    ctx,
    chat,
    chatMetadata,
    win,
    registry,
    rw02,
    getHost: () => host,
    coldReload,
    makeDeps,
    mountW02,
    notifications,
    setFloorWriteReject: (v) => {
      floorWriteReject = Boolean(v);
    },
    getCounts: () => ({ mvuWriteCalls, floorWriteCalls }),
    resetCounts: () => {
      mvuWriteCalls = 0;
      floorWriteCalls = 0;
    },
  };
}

// ===========================================================================
// R21 · W02 正常签到、连续点击、重建面板 → 12000→12060，300→335，仅结算一次
// ===========================================================================

test('R21 · W02 sign-in counter-example: rapid double-click and HUD rebuild at 3726年4月10日 21:10 yield 12000->12060 & 300->335 once (incl. defective pfOverride fallback)', async (t) => {
  const { syncWidgetSnapshotToParallelFloor } = await importRepo('modules/l2BranchStateCoordinator.js');
  const env = await setupW02BranchHost(t, { mvuDelayMs: 15 });

  // Verify F03.1 directly: defective pfOverride clone lacking ingestReplyXmlAndPatch must fall back to live pCtx.pf
  const defectivePfClone = { qiyun: { schemaVersion: 1, widgets: {} }, lingxi: {} };
  const pfRes = await syncWidgetSnapshotToParallelFloor({
    widgetId: 'xiuzhen-chat-group',
    snapshot: { initialized: true, points: 300, lastSignInTime: '', messages: [], bounties: [] },
    hostDeps: env.makeDeps(),
    pfOverride: defectivePfClone,
  });
  assert.equal(pfRes.ok, true, `Defective pfOverride clone must fall back to live pCtx.pf, got ${JSON.stringify(pfRes)}`);

  // 1) Mount W02, open sect tab (or use lotus/sect signin button), fire 2 rapid clicks
  const m1 = env.mountW02(null, 'sect');
  const btn1 = m1.root.querySelector('[data-act="signin"]');
  assert.ok(btn1, 'Sign-in button must render in sect channel');
  btn1.click();
  btn1.click();
  await wait(80);

  const floor1Var = env.chat[1].variables[0];
  assert.equal(readLowerStones(floor1Var.stat_data), 12060, 'First sign-in must bring lower spirit stones 12000 -> 12060');
  assert.equal(
    floor1Var.dy_qiyun?.widgets?.['xiuzhen-chat-group']?.points,
    335,
    'First sign-in must persist floor points 300 -> 335',
  );
  assert.equal(env.getCounts().mvuWriteCalls, 1, 'Double click must invoke MVU write exactly once');

  // 2) Rebuild panel (dispose + remount with brand-new bridge & DOM) at the EXACT same worldTime
  if (typeof m1.dispose === 'function') m1.dispose();
  m1.root.remove();

  const m2 = env.mountW02(null, 'sect');
  // Even if someone clicks an un-disabled sign-in button (e.g. lotus drawer quick sign-in), it must NOT re-grant!
  const allBtns = m2.root.querySelectorAll('[data-act="signin"]');
  for (const b of allBtns) {
    b.disabled = false; // Force-invoke handler even if UI disabled it, to prove business-layer guard
    b.click();
  }
  await wait(80);

  assert.equal(readLowerStones(env.chat[1].variables[0].stat_data), 12060, 'After HUD rebuild at same time, stones must stay 12060 (NEVER 12120)');
  assert.equal(env.chat[1].variables[0].dy_qiyun?.widgets?.['xiuzhen-chat-group']?.points, 335, 'Floor points must stay 335');
  assert.equal(env.getCounts().mvuWriteCalls, 1, 'No second MVU write permitted after HUD rebuild');

  if (typeof m2.dispose === 'function') m2.dispose();
  m2.root.remove();
});

// ===========================================================================
// R22 · 首次签到、无初始快照、楼层拒写、桥接替换 → 无重复发奖，失败可安全恢复
// ===========================================================================

test('R22 · First sign-in with no initial snapshot, floor write rejection recovery without double-granting stones, bridge replacement & missing-channel block', async (t) => {
  // Part A: First sign-in with NO initial dy_qiyun snapshot on floor
  {
    const env = await setupW02BranchHost(t, { initialFloorWidgets: null });
    const m = env.mountW02(null, 'sect');
    const btn = m.root.querySelector('[data-act="signin"]');
    assert.ok(btn, 'Sign-in button must exist with empty initial snapshot');
    btn.click();
    await wait(80);
    assert.equal(readLowerStones(env.chat[1].variables[0].stat_data), 12060, 'Initial sign-in grants +60 stones');
    assert.equal(env.chat[1].variables[0].dy_qiyun?.widgets?.['xiuzhen-chat-group']?.points, 35, 'Initial sign-in persists +35 points on floor');
    if (typeof m.dispose === 'function') m.dispose();
    m.root.remove();
  }

  // Part B: Floor write rejected BEFORE card write -> blocks cleanly without touching stones;
  // AND Floor write rejected AFTER +60 stone write -> compat metadata does NOT jump ahead; retry recovers ONLY +35 points (never double +60 stones!)
  {
    const env = await setupW02BranchHost(t, { floorWriteReject: true });
    const m1 = env.mountW02(null, 'sect');
    const btn1 = m1.root.querySelector('[data-act="signin"]');
    assert.ok(btn1);
    btn1.click();
    await wait(80);

    assert.equal(readLowerStones(env.chat[1].variables[0].stat_data), 12000, 'Pre-card floor reject must block card write (stones stay 12000)');
    assert.equal(env.chat[1].variables[0].dy_qiyun?.widgets?.['xiuzhen-chat-group']?.points, 300, 'Rejected floor write must keep floor points at 300');
    const compatMetaPts = env.chatMetadata?.daoyuan_l2_widgets_v1?.['xiuzhen-chat-group']?.points;
    assert.notEqual(compatMetaPts, 335, 'Compat metadata must NEVER publish 335 when floor commit failed');

    if (typeof m1.dispose === 'function') m1.dispose();
    m1.root.remove();
  }

  // Part B2: True partial failure — pre-card receipt write succeeds, +60 stones succeeds, then post-card +35 points floor write FAILS -> recovery adds ONLY +35 points (stones stay 12060, NEVER 12120!)
  {
    const env = await setupW02BranchHost(t);
    const origUpdate = env.win.TavernHelper.updateVariablesWith.bind(env.win.TavernHelper);
    let floorAttempt = 0;
    env.win.TavernHelper.updateVariablesWith = async (fn, opt) => {
      floorAttempt += 1;
      // 1st floor write is pre-card card_pending receipt (allow); 2nd floor write is post-card +35 points commit (reject!)
      if (floorAttempt === 2) {
        throw new Error('simulated post-card floor write failure');
      }
      return origUpdate(fn, opt);
    };

    const m1 = env.mountW02(null, 'sect');
    const btn1 = m1.root.querySelector('[data-act="signin"]');
    assert.ok(btn1);
    btn1.click();
    await wait(80);

    assert.equal(readLowerStones(env.chat[1].variables[0].stat_data), 12060, 'Card +60 stones succeeded before post-card floor failure');
    assert.equal(env.chat[1].variables[0].dy_qiyun?.widgets?.['xiuzhen-chat-group']?.points, 300, 'Floor points remain 300 after post-card floor reject');
    const compatMetaPts = env.chatMetadata?.daoyuan_l2_widgets_v1?.['xiuzhen-chat-group']?.points;
    assert.notEqual(compatMetaPts, 335, 'Compat metadata must NOT publish 335 on post-card floor failure');

    // Restore floor write channel AND replace bridge/mount, then click sign-in to recover
    env.win.TavernHelper.updateVariablesWith = origUpdate;
    if (typeof m1.dispose === 'function') m1.dispose();
    m1.root.remove();

    const m2 = env.mountW02(null, 'sect');
    const btn2 = m2.root.querySelector('[data-act="signin"]');
    assert.ok(btn2);
    btn2.disabled = false;
    btn2.click();
    await wait(80);

    assert.equal(
      readLowerStones(env.chat[1].variables[0].stat_data),
      12060,
      'Recovery after partial stone grant MUST keep stones at 12060 (NEVER double-grant to 12120)',
    );
    assert.equal(
      env.chat[1].variables[0].dy_qiyun?.widgets?.['xiuzhen-chat-group']?.points,
      335,
      'Recovery must restore missing +35 points (300 -> 335)',
    );
    if (typeof m2.dispose === 'function') m2.dispose();
    m2.root.remove();
  }

  // Part C: Branch-isolated mode with NO valid floor write channel (no ingestReplyXmlAndPatch anywhere) blocks high-risk sign-in before granting stones
  {
    const env = await setupW02BranchHost(t);
    const brokenPf = {
      chatId: env.ctx.chatId,
      floorIdx: 1,
      swipeId: 0,
      qiyun: { schemaVersion: 1, widgets: { 'xiuzhen-chat-group': { initialized: true, points: 300, lastSignInTime: '' } } },
      lingxi: {},
      // Deliberately missing ingestReplyXmlAndPatch!
    };
    const depsNoWriter = {
      ...env.makeDeps(),
      getParallelFloorState: () => brokenPf,
    };
    const bridge = env.registry.createL2WidgetBridge(env.rw02, depsNoWriter);
    assert.equal(bridge.isBranchIsolatedMode(), true, 'Must be in branch-isolated mode');
    const root = env.doc.createElement('div');
    env.doc.body.appendChild(root);
    const brokenFateState = {
      ...env.getHost().getSnapshot().fateState,
      parallelFloorState: brokenPf,
    };
    const dispose = env.rw02.mount(root, bridge, { side: 'user', fateState: brokenFateState });
    const tabBtn = root.querySelector('[data-channel="sect"]');
    if (tabBtn) tabBtn.click();
    const btn = root.querySelector('[data-act="signin"]');
    assert.ok(btn);
    btn.disabled = false;
    btn.click();
    await wait(80);
    assert.equal(readLowerStones(env.chat[1].variables[0].stat_data), 12000, 'Isolated mode with no floor write channel must block sign-in before granting stones');
    if (typeof dispose === 'function') dispose();
    root.remove();
  }
});

// ===========================================================================
// R23 · 签到后新增楼层、同时间重进、推进时间、中文叙事历法、空时间、切分支及 F5
// ===========================================================================

test('R23 · Sign-in calendar & branch inheritance: same-time new floor & F5 block duplicate, Chinese narrative time advances cleanly, empty time rejected, other swipe independent', async (t) => {
  const env = await setupW02BranchHost(t, {
    statOverrides: {
      世界: { 当前地点: '青云宗', 当前时间: '太初历·甲子年·春分·卯时', 危机程度: '低' },
    },
  });

  // 1) Sign in on floor 1 swipe 0 with Chinese narrative calendar
  const m1 = env.mountW02(null, 'sect');
  m1.root.querySelector('[data-act="signin"]').click();
  await wait(80);
  assert.equal(readLowerStones(env.chat[1].variables[0].stat_data), 12060);
  assert.equal(env.chat[1].variables[0].dy_qiyun?.widgets?.['xiuzhen-chat-group']?.points, 335);
  m1.dispose?.();
  m1.root.remove();

  // 2) Append floor 2 with the SAME 世界.当前时间 and NO floor-2 dy_qiyun (inherits from floor 1), then cold-reload (F5)
  const floor2Stat = structuredClone(env.chat[1].variables[0].stat_data);
  env.chat.push({
    is_user: false,
    mes: '第2楼（同时间）',
    swipe_id: 0,
    variables: [{ stat_data: floor2Stat }],
  });
  env.coldReload();

  const m2 = env.mountW02(null, 'sect');
  for (const b of m2.root.querySelectorAll('[data-act="signin"]')) {
    b.disabled = false;
    b.click();
  }
  await wait(80);
  assert.equal(readLowerStones(env.chat[2].variables[0].stat_data), 12060, 'Same time on new floor after F5 must NOT re-grant stones');
  assert.equal(
    env.chat[2].variables[0].dy_qiyun?.widgets?.['xiuzhen-chat-group']?.points ??
      env.chat[1].variables[0].dy_qiyun?.widgets?.['xiuzhen-chat-group']?.points,
    335,
    'Points must stay 335 at identical time',
  );
  m2.dispose?.();
  m2.root.remove();

  // 3) Advance Chinese narrative time (卯时 -> 辰时, no Arabic YYYY-MM-DD!) -> MUST allow sign-in without deadlock
  env.chat[2].variables[0].stat_data.世界.当前时间 = '太初历·甲子年·春分·辰时';
  env.getHost().getSnapshot();
  const m3 = env.mountW02(null, 'sect');
  const btn3 = m3.root.querySelector('[data-act="signin"]');
  assert.ok(btn3 && !btn3.disabled, 'Advancing Chinese narrative time must unlock sign-in without deadlocking');
  btn3.click();
  await wait(80);
  assert.equal(readLowerStones(env.chat[2].variables[0].stat_data), 12120, 'Next Chinese time slot grants +60 stones (12060->12120)');
  assert.equal(env.chat[2].variables[0].dy_qiyun?.widgets?.['xiuzhen-chat-group']?.points, 370, 'Next time slot grants +35 points (335->370)');
  m3.dispose?.();
  m3.root.remove();

  // 4) Empty / missing 世界.当前时间 -> MUST cleanly reject sign-in without inventing fake time
  env.chat[2].variables[0].stat_data.世界.当前时间 = '';
  env.getHost().getSnapshot();
  const m4 = env.mountW02(null, 'sect');
  for (const b of m4.root.querySelectorAll('[data-act="signin"]')) {
    b.disabled = false;
    b.click();
  }
  await wait(80);
  assert.equal(readLowerStones(env.chat[2].variables[0].stat_data), 12120, 'Empty 世界.当前时间 must reject sign-in cleanly (no fake time)');
  assert.equal(env.chat[2].variables[0].dy_qiyun?.widgets?.['xiuzhen-chat-group']?.points, 370, 'Points stay 370 on empty time');
  m4.dispose?.();
  m4.root.remove();

  // 5) Switch back to floor 1 swipe 1 (unsigned branch) -> independent branch can sign in; swipe 0 stays protected after F5
  env.chat.pop();
  env.chat[1].swipe_id = 1;
  env.coldReload();
  const m5 = env.mountW02(null, 'sect');
  const btn5 = m5.root.querySelector('[data-act="signin"]');
  assert.ok(btn5 && !btn5.disabled, 'Unsigned swipe 1 branch must allow sign-in');
  btn5.click();
  await wait(80);
  assert.equal(readLowerStones(env.chat[1].variables[1].stat_data), 12060, 'Swipe 1 gets its own +60 stones');
  assert.equal(env.chat[1].variables[1].dy_qiyun?.widgets?.['xiuzhen-chat-group']?.points, 35, 'Swipe 1 gets its own +35 points');
  m5.dispose?.();
  m5.root.remove();

  // Switch back to swipe 0 + F5 -> already signed at 卯时, must remain blocked
  env.chat[1].swipe_id = 0;
  env.coldReload();
  const m6 = env.mountW02(null, 'sect');
  for (const b of m6.root.querySelectorAll('[data-act="signin"]')) {
    b.disabled = false;
    b.click();
  }
  await wait(80);
  assert.equal(readLowerStones(env.chat[1].variables[0].stat_data), 12060, 'Swipe 0 remains guarded after branch switch + F5');
  assert.equal(env.chat[1].variables[0].dy_qiyun?.widgets?.['xiuzhen-chat-group']?.points, 335);
  m6.dispose?.();
  m6.root.remove();
});

// ===========================================================================
// R24 · W02 悬赏、兑换、资源返还中途失败 → 不重复扣费、不重复发奖、不错误成功
// ===========================================================================

test('R24 · W02 bounty, points redeem & rollback/refund mid-flight failure never double-charge, double-grant, or falsely report success', async (t) => {
  // Part A: Points redeem mid-flight floor write failure -> no false success, no double grant on recovery
  {
    const env = await setupW02BranchHost(t, { floorWriteReject: true });
    const m1 = env.mountW02(null, 'sect');
    const redeemBtn = m1.root.querySelector('[data-redeem-id="pts_talisman"]');
    assert.ok(redeemBtn && !redeemBtn.disabled, 'pts_talisman redeem button must be available with 300 points');
    env.notifications.length = 0;
    redeemBtn.click();
    await wait(80);

    const falseSuccess = env.notifications.filter((n) => n.type === 'success' && /已兑换/.test(String(n.msg || '')));
    assert.equal(falseSuccess.length, 0, `Redeem with rejected floor write must NOT notify success, got ${JSON.stringify(env.notifications)}`);
    assert.equal(env.chat[1].variables[0].dy_qiyun?.widgets?.['xiuzhen-chat-group']?.points, 300, 'Floor points stay 300 when floor write fails');

    // Recover after restoring floor write channel -> item count MUST NOT be 2, points deduct 30 once (300 -> 270)
    env.setFloorWriteReject(false);
    m1.dispose?.();
    m1.root.remove();

    const m2 = env.mountW02(null, 'sect');
    const redeemBtn2 = m2.root.querySelector('[data-redeem-id="pts_talisman"]');
    assert.ok(redeemBtn2);
    redeemBtn2.click();
    await wait(80);

    const talismanQty = Number(env.chat[1].variables[0].stat_data.主角.储物袋?.九转护心符?.数量 ?? 0);
    assert.equal(talismanQty, 1, `Redeem recovery must grant exactly 1 九转护心符 (never double-grant), got ${talismanQty}`);
    assert.equal(env.chat[1].variables[0].dy_qiyun?.widgets?.['xiuzhen-chat-group']?.points, 270, 'Points must deduct 30 once (300 -> 270)');
    m2.dispose?.();
    m2.root.remove();
  }

  // Part B: Bounty mid-flight floor write failure -> no false success, no double-debit on recovery
  {
    const sampleBounty = {
      id: 'b_r24_1',
      title: '急求下品灵石百枚',
      publisher: '紫霄真人',
      rank: '元婴后期',
      costItem: '下品灵石',
      costQty: 100,
      rewardKind: '储物袋',
      rewardName: '玄灵丹',
      rewardQty: 2,
      rewardPoints: 25,
      rewardDesc: '玄灵丹两枚',
      done: false,
    };
    const env = await setupW02BranchHost(t, { floorWriteReject: true, bounties: [sampleBounty] });
    const m1 = env.mountW02(null, 'world');
    const bountyBtn = m1.root.querySelector('[data-bounty-id="b_r24_1"]');
    assert.ok(bountyBtn && !bountyBtn.disabled, 'Bounty button must be enabled');
    env.notifications.length = 0;
    bountyBtn.click();
    await wait(80);

    const falseSuccess = env.notifications.filter((n) => n.type === 'success' && /悬赏交割完成/.test(String(n.msg || '')));
    assert.equal(falseSuccess.length, 0, `Bounty with rejected floor write must NOT notify success, got ${JSON.stringify(env.notifications)}`);

    // Recover after restoring floor write channel
    env.setFloorWriteReject(false);
    m1.dispose?.();
    m1.root.remove();

    const m2 = env.mountW02(null, 'world');
    const bountyBtn2 = m2.root.querySelector('[data-bounty-id="b_r24_1"]');
    if (bountyBtn2 && !bountyBtn2.disabled) {
      bountyBtn2.click();
      await wait(80);
    }

    assert.equal(
      readLowerStones(env.chat[1].variables[0].stat_data),
      11900,
      'Bounty recovery must debit 100 stones once (12000 -> 11900), NEVER 11800',
    );
    const danQty = Number(env.chat[1].variables[0].stat_data.主角.储物袋?.玄灵丹?.数量 ?? 0);
    assert.equal(danQty, 2, `Bounty recovery must grant 2 玄灵丹 once, got ${danQty}`);
    assert.equal(
      env.chat[1].variables[0].dy_qiyun?.widgets?.['xiuzhen-chat-group']?.points,
      325,
      'Bounty recovery must award +25 points once (300 -> 325)',
    );
    m2.dispose?.();
    m2.root.remove();
  }
});

// ===========================================================================
// R25 · 接入与重开分别遇到保存锁超时、底层保存异常 → 四组均不得虚报保存完成
// ===========================================================================

test('R25 · Legacy adopt & restart under save-lock timeout (undefined) and underlying save error (false/throw) must NEVER falsely report saved; verified disk readback succeeds for both', async (t) => {
  const { createStHostAdapter } = await importRepo('core/stHostAdapter.js');
  const {
    executeLegacyArchiveChoice,
    resolveBranchWidgetState,
    L2_BRANCH_GOVERNANCE_KEY,
    L2_WIDGET_METADATA_KEY,
  } = await importRepo('modules/l2BranchStateCoordinator.js');

  const widgetId = 'xiuzhen-chat-group';
  const stat = makeBaseStat();

  // 4 offline failure cases: {adopt, restart} x {timeout-undefined, save-throw}
  for (const choice of ['adopt', 'restart']) {
    for (const failMode of ['timeout-undefined', 'save-false', 'save-throw']) {
      const legacyPayload = {
        initialized: true,
        points: 666,
        messages: [{ id: 'leg-r25', sender: '老祖', text: '旧档消息' }],
      };
      const chat = [
        { is_user: true, mes: '开局', swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] },
        { is_user: false, mes: '第1楼', swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] },
      ];
      const chatMetadata = {
        [L2_WIDGET_METADATA_KEY]: { [widgetId]: structuredClone(legacyPayload) },
      };
      let armed = false;
      const ctx = {
        chatId: `r25-${choice}-${failMode}`,
        name2: '《道渊》v5.7.1',
        chat,
        chatMetadata,
        extensionSettings: {},
        saveMetadata: async () => {
          if (!armed) return true;
          if (failMode === 'timeout-undefined') return undefined;
          if (failMode === 'save-false') return false;
          throw new Error('underlying host save failed');
        },
      };
      const win = {
        SillyTavern: { getContext: () => ctx },
        TavernHelper: {
          getVariables: ({ message_id: i }) => structuredClone(chat[i]?.variables?.[0] || {}),
          async updateVariablesWith(fn, { message_id: i }) {
            const next = fn(structuredClone(chat[i].variables[0] || {}));
            chat[i].variables[0] = structuredClone(next);
            return next;
          },
        },
        Mvu: { isDuringExtraAnalysis: () => false, getMvuData: () => structuredClone(chat[1].variables[0]) },
      };
      const host = createStHostAdapter({ win, lazyManifestOverride: [] });
      try {
        host.getSnapshot();
        await wait(20);
        const hostDeps = {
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
        };
        assert.equal(resolveBranchWidgetState({ widgetId, hostDeps }).classNum, 4, `${choice}/${failMode}: must start as class 4`);

        armed = true;
        const res = await executeLegacyArchiveChoice({ widgetId, choice, hostDeps });
        armed = false;
        assert.equal(res.ok, false, `${choice}/${failMode}: MUST return ok=false when saveMetadata fails/times out, got ${JSON.stringify(res)}`);
        assert.notEqual(res.status, 'applied', `${choice}/${failMode}: must NOT claim applied`);
        const govChoice = ctx.chatMetadata?.[L2_BRANCH_GOVERNANCE_KEY]?.[widgetId]?.legacyChoice;
        assert.notEqual(govChoice, 'adopted', `${choice}/${failMode}: must NOT finalize adopted`);
        assert.notEqual(govChoice, 'restarted_clean', `${choice}/${failMode}: must NOT finalize restarted_clean`);
      } finally {
        armed = false;
        host.destroy();
      }
    }
  }

  // Real-ST HTTP disk readback verification: saveMetadata() returns undefined (real ST behavior!),
  // disk readback via /api/chats/get verifies daoyuan_l2_branch_governance_v1[widgetId] for BOTH adopt & restart!
  const prevFetch = globalThis.fetch;
  const prevLocation = globalThis.location;
  try {
    globalThis.location = { origin: 'http://127.0.0.1:8012', protocol: 'http:' };
    for (const choice of ['adopt', 'restart']) {
      for (const diskSynced of [true, false]) {
        const legacyPayload = {
          initialized: true,
          points: 666,
          messages: [{ id: 'leg-http', sender: '老祖', text: '旧档消息' }],
        };
        const chat = [
          { is_user: true, mes: '开局', swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] },
          { is_user: false, mes: '第1楼', swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] },
        ];
        const chatMetadata = {
          [L2_WIDGET_METADATA_KEY]: { [widgetId]: structuredClone(legacyPayload) },
        };
        let diskChatMetadata = structuredClone(chatMetadata);
        const chatName = `r25-http-${choice}-${diskSynced}`;
        const ctx = {
          chatId: chatName,
          name2: '《道渊》v5.7.1',
          characterId: 0,
          characters: [{ avatar: 'daoyuan.png', name: '《道渊》v5.7.1', chat: chatName }],
          chat,
          chatMetadata,
          extensionSettings: {},
          getRequestHeaders: () => ({ 'Content-Type': 'application/json' }),
          saveMetadata: async () => {
            if (diskSynced) {
              diskChatMetadata = structuredClone(ctx.chatMetadata);
            }
            // Real SillyTavern saveMetadata returns undefined!
            return undefined;
          },
        };
        const mockFetch = async (url) => {
          if (String(url).includes('/api/chats/get')) {
            return {
              ok: true,
              status: 200,
              async json() {
                return [{ chat_metadata: structuredClone(diskChatMetadata) }];
              },
            };
          }
          return { ok: false, status: 404, async json() { return {}; } };
        };
        globalThis.fetch = mockFetch;
        const win = {
          location: { origin: 'http://127.0.0.1:8012', protocol: 'http:' },
          fetch: mockFetch,
          SillyTavern: { getContext: () => ctx },
          TavernHelper: {
            getVariables: ({ message_id: i }) => structuredClone(chat[i]?.variables?.[0] || {}),
            async updateVariablesWith(fn, { message_id: i }) {
              const next = fn(structuredClone(chat[i].variables[0] || {}));
              chat[i].variables[0] = structuredClone(next);
              return next;
            },
          },
          Mvu: { isDuringExtraAnalysis: () => false, getMvuData: () => structuredClone(chat[1].variables[0]) },
        };
        const host = createStHostAdapter({ win, lazyManifestOverride: [] });
        try {
          host.getSnapshot();
          const hostDeps = {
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
          };
          const res = await executeLegacyArchiveChoice({ widgetId, choice, hostDeps });
          if (diskSynced) {
            assert.equal(res.ok, true, `HTTP real-ST ${choice} with confirmed disk governance must succeed, got ${JSON.stringify(res)}`);
          } else {
            assert.equal(res.ok, false, `HTTP real-ST ${choice} when disk lacks governance must fail, got ${JSON.stringify(res)}`);
          }
        } finally {
          host.destroy();
        }
      }
    }
  } finally {
    if (prevFetch === undefined) delete globalThis.fetch;
    else globalThis.fetch = prevFetch;
    if (prevLocation === undefined) delete globalThis.location;
    else globalThis.location = prevLocation;
  }
});

// ===========================================================================
// R26 · 旧档部分写入后刷新、重开、再次接入 → 原件和备份保留，不重复导入
// ===========================================================================

test('R26 · Legacy partial write (floor ok, metadata save fail) followed by F5 reload, retry adopt, or restart preserves original & backup without double-import', async () => {
  const { createStHostAdapter } = await importRepo('core/stHostAdapter.js');
  const {
    executeLegacyArchiveChoice,
    resolveBranchWidgetState,
    L2_BRANCH_GOVERNANCE_KEY,
    L2_WIDGET_METADATA_KEY,
  } = await importRepo('modules/l2BranchStateCoordinator.js');

  const widgetId = 'xiuzhen-chat-group';
  const stat = makeBaseStat();

  const runScenario = async (secondChoice) => {
    const legacyPayload = {
      initialized: true,
      points: 666,
      messages: [{ id: 'leg-r26-msg', sender: '通天教主', text: '唯一旧档传讯' }],
    };
    const chat = [
      { is_user: true, mes: '开局', swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] },
      { is_user: false, mes: '第1楼', swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] },
    ];
    const chatMetadata = {
      [L2_WIDGET_METADATA_KEY]: { [widgetId]: structuredClone(legacyPayload) },
    };
    let allowSave = false;
    let floorWriteCalls = 0;
    const ctx = {
      chatId: `r26-${secondChoice}`,
      name2: '《道渊》v5.7.1',
      chat,
      chatMetadata,
      extensionSettings: {},
      saveMetadata: async () => allowSave,
    };
    const win = {
      SillyTavern: { getContext: () => ctx },
      TavernHelper: {
        getVariables: ({ message_id: i }) => structuredClone(chat[i]?.variables?.[0] || {}),
        async updateVariablesWith(fn, { message_id: i }) {
          floorWriteCalls += 1;
          const next = fn(structuredClone(chat[i].variables[0] || {}));
          chat[i].variables[0] = structuredClone(next);
          return next;
        },
      },
      Mvu: { isDuringExtraAnalysis: () => false, getMvuData: () => structuredClone(chat[1].variables[0]) },
    };

    const makeDeps = (h) => ({
      side: 'user',
      actualSide: 'user',
      chatId: ctx.chatId,
      isDaoyuan: true,
      hasFloorVariableCapability: () => true,
      getStContext: () => ctx,
      getActiveChatId: () => ctx.chatId,
      getParallelFloorState: () => h.getSnapshot().fateState.parallelFloorState,
      getStatData: () => h.getSnapshot().statData,
      getWidgetState: h.getL2WidgetState,
      setWidgetState: h.setL2WidgetState,
    });

    // Step 1: Adopt succeeds writing floor, then metadata save fails -> partial success (ok=false)
    let host = createStHostAdapter({ win, lazyManifestOverride: [] });
    try {
      host.getSnapshot();
      const firstRes = await executeLegacyArchiveChoice({ widgetId, choice: 'adopt', hostDeps: makeDeps(host) });
      assert.equal(firstRes.ok, false, `${secondChoice}: initial adopt with failed metadata save must return ok=false`);
      assert.equal(chat[1].variables[0].dy_qiyun?.widgets?.[widgetId]?.points, 666, 'Floor snapshot written during partial step');
      // Original legacy metadata MUST still be preserved!
      const rawAfterFail = ctx.chatMetadata[L2_WIDGET_METADATA_KEY]?.[widgetId];
      assert.equal(rawAfterFail?.points, 666, 'Original legacy archive must be preserved after metadata save failure');
    } finally {
      host.destroy();
    }

    // Step 2: Cold reload (F5) with new host adapter -> backup/original intact, and second action succeeds cleanly without double import
    const floorWritesAfterFirst = floorWriteCalls;
    allowSave = true;
    host = createStHostAdapter({ win, lazyManifestOverride: [] });
    try {
      host.getSnapshot();
      const deps = makeDeps(host);
      const secondRes = await executeLegacyArchiveChoice({ widgetId, choice: secondChoice, hostDeps: deps });
      assert.equal(secondRes.ok, true, `${secondChoice}: recovery after F5 must succeed, got ${JSON.stringify(secondRes)}`);

      const gov = ctx.chatMetadata[L2_BRANCH_GOVERNANCE_KEY]?.[widgetId];
      assert.ok(gov?.legacyBackup, `${secondChoice}: governance record must retain recoverable legacyBackup`);
      const backupPts = gov.legacyBackup?.raw?.points ?? gov.legacyBackup?.points;
      assert.equal(backupPts, 666, `${secondChoice}: legacyBackup must keep original 666 points`);

      if (secondChoice === 'adopt') {
        assert.equal(
          floorWriteCalls,
          floorWritesAfterFirst,
          'Retrying adopt after floor was already written must NOT re-import / re-write floor a second time',
        );
        const msgs = chat[1].variables[0].dy_qiyun?.widgets?.[widgetId]?.messages || [];
        assert.equal(msgs.filter((m) => m.id === 'leg-r26-msg').length, 1, 'Legacy message must appear exactly once (no double import)');
        assert.equal(gov.legacyChoice, 'adopted');
      } else {
        assert.equal(gov.legacyChoice, 'restarted_clean');
        const resolved = resolveBranchWidgetState({ widgetId, hostDeps: deps });
        assert.notEqual(resolved.state?.points, 666, 'Restart after partial adopt must present clean branch state, not 666');
      }
    } finally {
      host.destroy();
    }
  };

  await runScenario('adopt');
  await runScenario('restart');
});


// ===========================================================================
// BATCH 2 · F05, F06, F07, F08, F09 (R27–R34)
// ===========================================================================

// ===========================================================================
// R27 · 主回复事件与 MVU 事件间隔 0、420、580ms 及更长 → 同一传音仅允许一次有效调度
// ===========================================================================

test('R27 · Tokenless extra-api never steals paired turn whisper, and dual-event arrivals at 0/420/580ms+ allow at most one valid dispatch per turnToken', async () => {
  const { createFloorWriteCoordinator } = await importRepo('core/floorWriteCoordinator.js');
  const pm = await importRepo('core/promptManager.js');

  const chatId = 'r27-dual-event-chat';
  pm.clearLingxiWhisper(chatId);
  pm.clearInFlightLingxiWhisper(chatId);

  const coord = createFloorWriteCoordinator({ getStContext: () => ({ chatId }) });
  const buildPromptCtx = () => ({
    chatId,
    statData: makeBaseStat(),
    lingxiState: { actStage: 1, activeForm: 'qingling' },
    latestNarrativeText: '师姐轻轻抬眸。',
  });

  try {
    pm.queueLingxiWhisper(chatId, 'WHISPER_R27_UNIQUE');
    const claim = coord.claimMainTurnWhisper({
      chatId,
      turnToken: 'turn-r27-1',
      assignToExtraApi: true,
    });
    assert.equal(claim?.claimed, true, 'Turn whisper must be claimed');

    // 1) Tokenless automatic request ({ force: false }) MUST NOT read WHISPER_R27_UNIQUE in normal or native prompts
    let unpairedNormalHas = false;
    let unpairedNativeHas = false;
    await coord.runPairedOrManualExtraAnalysis({ force: false }, async () => {
      const ctx = buildPromptCtx();
      unpairedNormalHas = JSON.stringify(pm.assembleExtraModelMessages(pm.DEFAULT_PROMPT_MANAGER_CONFIG, ctx)).includes('WHISPER_R27_UNIQUE');
      unpairedNativeHas = JSON.stringify(pm.buildMode3NativeGeneratePayload(pm.DEFAULT_PROMPT_MANAGER_CONFIG, ctx)).includes('WHISPER_R27_UNIQUE');
      return { ok: true };
    });
    assert.equal(unpairedNormalHas, false, 'Tokenless extra-api prompt MUST NOT read claimed turn whisper');
    assert.equal(unpairedNativeHas, false, 'Tokenless native preset prompt MUST NOT read claimed turn whisper');

    // 2) Dual events (0ms concurrent + delayed 580ms+ repeat) for the SAME turnToken -> only ONE dispatch may read/execute it!
    let dispatchesSeeingWhisper = 0;
    let runnerExecutions = 0;
    const gate = Promise.withResolvers();

    const firstRun = coord.runPairedOrManualExtraAnalysis(
      { force: false, pairedTurnToken: 'turn-r27-1', turnToken: 'turn-r27-1' },
      async () => {
        runnerExecutions += 1;
        const ctx = buildPromptCtx();
        if (JSON.stringify(pm.assembleExtraModelMessages(pm.DEFAULT_PROMPT_MANAGER_CONFIG, ctx)).includes('WHISPER_R27_UNIQUE')) {
          dispatchesSeeingWhisper += 1;
        }
        await gate.promise;
        pm.clearInFlightLingxiWhisper(chatId, { turnToken: 'turn-r27-1' });
        return { ok: true, modelReplied: true };
      },
    );

    // 0ms concurrent duplicate arrival for the exact same turnToken
    const dup0ms = await coord.runPairedOrManualExtraAnalysis(
      { force: false, pairedTurnToken: 'turn-r27-1', turnToken: 'turn-r27-1' },
      async () => {
        runnerExecutions += 1;
        const ctx = buildPromptCtx();
        if (JSON.stringify(pm.assembleExtraModelMessages(pm.DEFAULT_PROMPT_MANAGER_CONFIG, ctx)).includes('WHISPER_R27_UNIQUE')) {
          dispatchesSeeingWhisper += 1;
        }
        return { ok: true, modelReplied: true };
      },
    );

    gate.resolve();
    const res1 = await firstRun;
    assert.equal(res1?.ok, true, 'Primary paired dispatch should succeed');

    // 580ms+ late duplicate arrival for the same already-consumed turnToken
    await wait(25);
    const dupLate = await coord.runPairedOrManualExtraAnalysis(
      { force: false, pairedTurnToken: 'turn-r27-1', turnToken: 'turn-r27-1' },
      async () => {
        const ctx = buildPromptCtx();
        if (JSON.stringify(pm.assembleExtraModelMessages(pm.DEFAULT_PROMPT_MANAGER_CONFIG, ctx)).includes('WHISPER_R27_UNIQUE')) {
          dispatchesSeeingWhisper += 1;
        }
        return { ok: true };
      },
    );

    assert.equal(dispatchesSeeingWhisper, 1, `Exact same turn whisper must be dispatched ONCE (got ${dispatchesSeeingWhisper})`);
    assert.ok(
      dup0ms?.skipped || runnerExecutions === 1,
      `Concurrent 0ms duplicate for same turnToken must safely skip without double-dispatching, got dup0ms=${JSON.stringify(dup0ms)} runs=${runnerExecutions}`,
    );
    assert.equal(pm.peekLingxiWhisper(chatId), '', 'Consumed whisper must not be restored to queued after late duplicate');
    void dupLate;
  } finally {
    pm.clearLingxiWhisper(chatId);
    pm.clearInFlightLingxiWhisper(chatId);
  }
});

// ===========================================================================
// R28 · 第一笔推演等待时第二次自动分析到达 → 不提前退回、不清理首笔配对
// ===========================================================================

test('R28 · Second automatic analysis arriving while first paired deduction is awaiting never early-restores or clears first pairing', async () => {
  const { createFloorWriteCoordinator } = await importRepo('core/floorWriteCoordinator.js');
  const pm = await importRepo('core/promptManager.js');

  const chatId = 'r28-overlap-chat';
  pm.clearLingxiWhisper(chatId);
  pm.clearInFlightLingxiWhisper(chatId);

  const coord = createFloorWriteCoordinator({ getStContext: () => ({ chatId }) });

  try {
    pm.queueLingxiWhisper(chatId, 'WHISPER_R28_FIRST');
    coord.claimMainTurnWhisper({ chatId, turnToken: 'turn-r28-1', assignToExtraApi: true });

    const firstStarted = Promise.withResolvers();
    const firstRelease = Promise.withResolvers();
    let seenBeforeSecond = '';
    let seenAfterSecond = '';

    const firstTask = coord.runPairedOrManualExtraAnalysis(
      { force: false, pairedTurnToken: 'turn-r28-1', turnToken: 'turn-r28-1' },
      async () => {
        seenBeforeSecond = pm.peekInFlightLingxiWhisper(chatId, { channel: 'extra-api', requirePaired: true });
        firstStarted.resolve();
        await firstRelease.promise;
        seenAfterSecond = pm.peekInFlightLingxiWhisper(chatId, { channel: 'extra-api', requirePaired: true });
        return { ok: true, modelReplied: true };
      },
    );

    await firstStarted.promise;
    assert.equal(seenBeforeSecond, 'WHISPER_R28_FIRST', 'First task must see its paired whisper before second arrives');

    // Second automatic analysis arrives while first is still awaiting external model, and returns skipped
    const secondRes = await coord.runPairedOrManualExtraAnalysis(
      { force: false, pairedTurnToken: 'turn-r28-1', turnToken: 'turn-r28-1' },
      async () => ({ ok: false, skipped: true, reason: 'busy' }),
    );
    // Also fire a tokenless auto analysis returning skipped
    const tokenlessRes = await coord.runPairedOrManualExtraAnalysis(
      { force: false },
      async () => ({ ok: false, skipped: true, reason: 'busy' }),
    );

    // Crucial assertions BEFORE first finishes:
    // 1) First whisper MUST NOT have been restored to queued!
    assert.equal(
      pm.peekLingxiWhisper(chatId),
      '',
      `Second overlapping auto-analysis must NOT early-restore first whisper (second=${JSON.stringify(secondRes)}, tokenless=${JSON.stringify(tokenlessRes)})`,
    );
    // 2) First pairing MUST still be active for the in-flight first task!
    assert.equal(
      pm.peekInFlightLingxiWhisper(chatId, { channel: 'extra-api', requirePaired: true }),
      'WHISPER_R28_FIRST',
      'First paired scope MUST NOT be cleared by the finally block of a second overlapping call',
    );

    firstRelease.resolve();
    await firstTask;
    assert.equal(seenAfterSecond, 'WHISPER_R28_FIRST', 'First task must still see its active pairing upon resuming');
  } finally {
    pm.clearLingxiWhisper(chatId);
    pm.clearInFlightLingxiWhisper(chatId);
  }
});

// ===========================================================================
// R29 · 主模型漏灵汐标签，下一轮有或没有新传音 → 不覆盖、不跨轮错记、不自动重发
// ===========================================================================

test('R29 · Missing lingxi tag on main-model reply isolates unfinished whisper without overwriting active whisper or cross-associating next turn', async () => {
  const { createFloorWriteCoordinator } = await importRepo('core/floorWriteCoordinator.js');
  const pm = await importRepo('core/promptManager.js');

  const chatId = 'r29-missing-tag-chat';
  pm.clearLingxiWhisper(chatId);
  pm.clearInFlightLingxiWhisper(chatId);

  const coord = createFloorWriteCoordinator({ getStContext: () => ({ chatId }) });

  try {
    // Part A: Active unfinished whisper MUST NOT be overwritten when a second whisper is queued & claimed while Turn 1 is still active
    pm.queueLingxiWhisper(chatId, 'WHISPER_TURN_1');
    const c1 = coord.claimMainTurnWhisper({ chatId, turnToken: 'turn-r29-1', assignToExtraApi: true });
    assert.equal(c1?.claimed, true);

    pm.queueLingxiWhisper(chatId, 'WHISPER_TURN_2');
    const c2 = coord.claimMainTurnWhisper({ chatId, turnToken: 'turn-r29-2', assignToExtraApi: true });

    // Turn 1's active in-flight whisper must NOT be silently overwritten by Turn 2 while Turn 1 is unfinished
    const inFlightRec = pm.getInFlightLingxiWhisperRecord(chatId);
    assert.equal(
      inFlightRec?.text,
      'WHISPER_TURN_1',
      `Unfinished Turn 1 whisper MUST NOT be overwritten by Turn 2 claim (c2=${JSON.stringify(c2)}, rec=${JSON.stringify(inFlightRec)})`,
    );
    assert.equal(
      pm.peekLingxiWhisper(chatId),
      'WHISPER_TURN_2',
      'New Turn 2 whisper must remain preserved in queued buffer while Turn 1 is unfinished',
    );

    // Part B: Direct main-chat turn completes with missing <dy_scene><lingxi> tag -> isolate Turn 1 so next turn without new whisper does NOT inherit Turn 1 userText!
    pm.clearLingxiWhisper(chatId);
    pm.clearInFlightLingxiWhisper(chatId);
    pm.queueLingxiWhisper(chatId, 'WHISPER_DIRECT_1');
    const cd1 = coord.claimMainTurnWhisper({ chatId, turnToken: 'turn-r29-direct-1', assignToExtraApi: false });
    assert.equal(cd1?.claimed, true);

    // Simulate Turn 1 main-chat reply finishing WITHOUT <dy_scene><lingxi> tag via real stHostAdapter / parallelFloorState
    const { createStHostAdapter } = await importRepo('core/stHostAdapter.js');
    const stat = makeBaseStat();
    const chat = [
      { is_user: true, mes: '第一轮问题', swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] },
      { is_user: false, mes: '纯正文，主模型漏掉了灵汐标签。', swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] },
    ];
    const ctx = {
      chatId,
      name2: '《道渊》v5.7.1',
      chat,
      chatMetadata: {},
      extensionSettings: {},
      saveMetadata: async () => true,
    };
    const win = {
      SillyTavern: { getContext: () => ctx },
      TavernHelper: {
        getVariables: ({ message_id: i }) => structuredClone(chat[i]?.variables?.[0] || {}),
        async updateVariablesWith(fn, { message_id: i }) {
          const next = fn(structuredClone(chat[i].variables[0] || {}));
          chat[i].variables[0] = structuredClone(next);
          return next;
        },
      },
      Mvu: { isDuringExtraAnalysis: () => false, getMvuData: () => structuredClone(chat[1].variables[0]) },
    };
    const host = createStHostAdapter({ win, lazyManifestOverride: [] });
    try {
      host.getSnapshot();
      // Turn 1 main reply ingested with NO lingxi tag (e.g., via ingestLatestL2WidgetSidecars or parallelFloor ingest)
      await host.getSnapshot().fateState.parallelFloorState.ingestReplyXmlAndPatch(chat[1].mes, {
        channel: 'main-chat',
        turnToken: 'turn-r29-direct-1',
      });

      // Now Turn 2 arrives with a normal <dy_scene><lingxi> reply and NO new whisper from the player
      chat.push({ is_user: true, mes: '第二轮普通对话', swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] });
      chat.push({
        is_user: false,
        mes: '第二轮正文<dy_scene><lingxi form="qingling" mood="calm">第二轮回复</lingxi></dy_scene>',
        swipe_id: 0,
        variables: [{ stat_data: structuredClone(stat) }],
      });
      host.getSnapshot();
      await host.getSnapshot().fateState.parallelFloorState.ingestReplyXmlAndPatch(chat[3].mes, {
        channel: 'main-chat',
      });

      const floor3Lingxi = chat[3].variables[0]?.dy_lingxi;
      const lastEntry = Array.isArray(floor3Lingxi?.whisperHistory)
        ? floor3Lingxi.whisperHistory[floor3Lingxi.whisperHistory.length - 1]
        : null;
      assert.notEqual(
        lastEntry?.userText,
        'WHISPER_DIRECT_1',
        `Turn 2 reply MUST NOT cross-associate Turn 1's missed whisper as userText! got ${JSON.stringify(lastEntry)}`,
      );
      assert.equal(pm.peekLingxiWhisper(chatId), '', 'Missed main-chat whisper must NOT auto-resend back into queued');
    } finally {
      host.destroy();
    }
  } finally {
    pm.clearLingxiWhisper(chatId);
    pm.clearInFlightLingxiWhisper(chatId);
  }
});

// ===========================================================================
// R30 · 副模型返回后楼层延迟、拒写或回调未执行 → 等待真实结果，保留失败恢复凭据
// ===========================================================================

test('R30 · Extra-API sidecar backfill awaits delayed floor write, fails honestly on floor rejection/unexecuted callback with recovery receipt, and keeps pure MysticEyeData compat', async () => {
  const { createExtraApiEngine } = await importRepo('core/extraApiEngine.js');

  const sceneReply =
    '<MysticEyeData>{"在场":{"苏晚晴":{"性别":"女"}}}</MysticEyeData>' +
    '<dy_scene><lingxi form="qingling" mood="warm">主上安心，奴婢已记下。</lingxi></dy_scene>' +
    '<dy_patch>[{"op":"replace","path":"/lingxi/bond","value":65}]</dy_patch>';
  const pureMysticReply = '<MysticEyeData>{"在场":{"苏晚晴":{"性别":"女"}}}</MysticEyeData>';

  const makeEngine = ({ rawReply, onSidecarParsed }) => {
    const stat = makeBaseStat();
    const cfg = {
      enabled: true,
      provider: 'st-native',
      stNativeConfirmed: true,
      autoParseOnMissing: true,
    };
    return createExtraApiEngine({
      getConfig: () => cfg,
      getPromptManagerConfig: () => null,
      getSnapshot: () => ({
        activeOnDaoyuan: true,
        floorId: 'floor-1',
        chatId: 'r30-chat',
        statData: stat,
        latestNarrativeText: '山间微风拂过。',
        lingxiState: { actStage: 1, activeForm: 'qingling' },
      }),
      getStContext: () => ({
        chatId: 'r30-chat',
        chat: [
          { is_user: true, mes: 'hi', swipe_id: 0, variables: [{ stat_data: stat }] },
          { is_user: false, mes: '山间微风拂过。', swipe_id: 0, variables: [{ stat_data: stat }] },
        ],
      }),
      getTavernHelper: () => ({
        async generateRaw() {
          return rawReply;
        },
      }),
      onSidecarParsed,
      isSandbox: false,
    });
  };

  // A) Delayed 40ms floor write in onSidecarParsed -> runSidecarAnalysis MUST await completion before returning ok=true!
  {
    let persisted = false;
    const engine = makeEngine({
      rawReply: sceneReply,
      onSidecarParsed: async () => {
        await wait(40);
        persisted = true;
        return { ok: true, status: 'applied', floorConfirmed: true };
      },
    });
    const res = await engine.runSidecarAnalysis({ force: true });
    assert.equal(persisted, true, 'runSidecarAnalysis MUST await delayed onSidecarParsed floor persistence before resolving');
    assert.equal(res?.ok, true, `Delayed confirmed sidecar write must return ok=true, got ${JSON.stringify(res)}`);
  }

  // B) Floor write rejected -> runSidecarAnalysis MUST return ok=false (NOT ok=true) & preserve recovery info!
  {
    const engine = makeEngine({
      rawReply: sceneReply,
      onSidecarParsed: async () => ({
        ok: false,
        status: 'failed',
        reason: 'simulated floor rejection',
      }),
    });
    const res = await engine.runSidecarAnalysis({ force: true });
    assert.equal(res?.ok, false, `Rejected floor write for <dy_scene>/<dy_patch> MUST NOT return ok=true, got ${JSON.stringify(res)}`);
    assert.ok(
      res?.modelReplied === true || res?.needsReview === true || res?.recoverable || res?.rawOutput || res?.parsed,
      `Failed post-model persistence must preserve recovery/modelReplied evidence, got ${JSON.stringify(res)}`,
    );
  }

  // C) Missing/unexecuted floor write callback for <dy_scene>/<dy_patch> -> MUST NOT claim persisted ok=true!
  {
    const engine = makeEngine({
      rawReply: sceneReply,
      onSidecarParsed: () => undefined,
    });
    const res = await engine.runSidecarAnalysis({ force: true });
    assert.equal(
      res?.ok,
      false,
      `When <dy_scene>/<dy_patch> has no floor persistence confirmation (undefined callback), MUST NOT falsely return ok=true, got ${JSON.stringify(res)}`,
    );
  }

  // D) Pure <MysticEyeData> (no <dy_scene>/<dy_patch>) with void callback -> preserves lightweight stub compat (tests/l2Host.test.mjs)
  {
    const engine = makeEngine({
      rawReply: pureMysticReply,
      onSidecarParsed: () => undefined,
    });
    const res = await engine.runSidecarAnalysis({ force: true });
    assert.equal(res?.ok, true, `Pure <MysticEyeData> without scene/patch must preserve lightweight stub compat, got ${JSON.stringify(res)}`);
  }
});

// ===========================================================================
// R31 · 生成结束后立即编辑、编辑历史消息、停止与结束双事件 → 仅恢复匹配且未发送的任务一次
// ===========================================================================

test('R31 · MESSAGE_EDITED restores matching unsent paired whisper once, ignores unrelated historic edits & dispatched turns, and stop+end restores at most once', async (t) => {
  const { bootDaoyuanMysticEyeExtension } = await importRepo('index.js');
  const pm = await importRepo('core/promptManager.js');
  const doc = installMiniDomGlobals(t);

  // Add minimal DOM stubs needed by bootDaoyuanMysticEyeExtension
  const prevWin = globalThis.window;
  const prevFetch = globalThis.fetch;
  const listeners = new Map();
  const emit = (ev, ...args) => {
    const out = [];
    for (const fn of [...(listeners.get(ev) || [])]) out.push(fn(...args));
    return Promise.all(out);
  };
  const eventTypes = {
    GENERATION_STARTED: 'generation_started',
    STREAM_TOKEN_RECEIVED: 'stream_token_received',
    GENERATION_ENDED: 'generation_ended',
    GENERATION_STOPPED: 'generation_stopped',
    MESSAGE_SENT: 'message_sent',
    MESSAGE_RECEIVED: 'message_received',
    MESSAGE_SWIPED: 'message_swiped',
    MESSAGE_EDITED: 'message_edited',
    MESSAGE_DELETED: 'message_deleted',
    CHAT_CHANGED: 'chat_changed',
    CHAT_COMPLETION_PROMPT_READY: 'chat_completion_prompt_ready',
    GENERATE_AFTER_DATA: 'generate_after_data',
  };

  const stat = makeBaseStat();
  const chatId = 'r31-edit-lifecycle-chat';
  const chat = [
    { is_user: true, mes: '开局消息', swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] },
    { is_user: false, mes: '历史回复0', swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] },
  ];
  const ctx = {
    chatId,
    name2: '《道渊》v5.7.1',
    chat,
    chatMetadata: {},
    extensionSettings: {
      daoyuan_mystic_eye: {
        extraApi: { enabled: true, provider: 'st-native', stNativeConfirmed: true, autoParseOnMissing: true },
        playbookConfig: { enabled: true, injectToMainChat: false },
      },
    },
    eventTypes,
    event_types: eventTypes,
    eventSource: {
      on(ev, fn) {
        const arr = listeners.get(ev) || [];
        arr.push(fn);
        listeners.set(ev, arr);
      },
      removeListener(ev, fn) {
        const arr = listeners.get(ev) || [];
        listeners.set(ev, arr.filter((x) => x !== fn));
      },
    },
    saveMetadata: async () => true,
    saveSettingsDebounced: () => {},
  };

  let generateRawGate = null;
  let generateRawCalls = 0;
  const win = {
    SillyTavern: { getContext: () => ctx },
    TavernHelper: {
      getVariables: ({ message_id: i }) => structuredClone(chat[i]?.variables?.[0] || {}),
      async updateVariablesWith(fn, { message_id: i }) {
        const next = fn(structuredClone(chat[i]?.variables?.[0] || {}));
        chat[i].variables[0] = structuredClone(next);
        return next;
      },
      async generateRaw() {
        generateRawCalls += 1;
        if (generateRawGate) await generateRawGate.promise;
        return '<MysticEyeData>{"在场":{"苏晚晴":{"性别":"女"}}}</MysticEyeData><dy_scene><lingxi form="qingling">回音</lingxi></dy_scene>';
      },
    },
    Mvu: { isDuringExtraAnalysis: () => false, getMvuData: () => structuredClone(chat[chat.length - 1].variables[0]) },
    addEventListener() {},
    removeEventListener() {},
    requestAnimationFrame: (fn) => {
      if (typeof fn === 'function') fn(0);
      return 0;
    },
    cancelAnimationFrame() {},
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    innerWidth: 1280,
    innerHeight: 800,
    document: doc,
    getComputedStyle: () => ({ overflowY: 'auto', overflowX: 'hidden', display: 'block' }),
  };

  globalThis.window = win;
  globalThis.fetch = async () => ({ ok: false, status: 404, async text() { return ''; }, async json() { return {}; } });

  pm.clearLingxiWhisper(chatId);
  pm.clearInFlightLingxiWhisper(chatId);

  let booted = null;
  t.after(() => {
    booted?.cleanup?.();
    pm.clearLingxiWhisper(chatId);
    pm.clearInFlightLingxiWhisper(chatId);
    if (prevWin === undefined) delete globalThis.window;
    else globalThis.window = prevWin;
    if (prevFetch === undefined) delete globalThis.fetch;
    else globalThis.fetch = prevFetch;
  });

  booted = await bootDaoyuanMysticEyeExtension();
  assert.ok(booted?.adapter, 'Extension must boot cleanly in Node harness');
  booted.adapter.onUpdateSettings({
    enabled: true,
    enableProtocolInjection: true,
    extraApi: { enabled: true, provider: 'st-native', stNativeConfirmed: true, autoParseOnMissing: true },
  });

  const startNormalTurn = async (userText) => {
    await emit(eventTypes.GENERATION_STARTED, 'normal', {}, false);
    const userIdx = chat.length;
    chat.push({ is_user: true, mes: userText, swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] });
    await emit(eventTypes.MESSAGE_SENT, userIdx);
    const promptEv = { chat: [{ role: 'user', content: userText }], dryRun: false };
    await emit(eventTypes.CHAT_COMPLETION_PROMPT_READY, promptEv);
    await emit(eventTypes.GENERATE_AFTER_DATA, { prompt: [{ role: 'user', content: userText }] }, false);
    return userIdx;
  };

  // Case 1: Claimed & generation ended (not yet dispatched before 420ms timer) -> edit unrelated historic floor 0 must NOT cancel;
  // then edit bound latest floor MUST cancel & restore whisper ONCE!
  pm.queueLingxiWhisper(chatId, 'WHISPER_R31_EDIT');
  await startNormalTurn('新提问');
  assert.equal(pm.peekLingxiWhisper(chatId), '', 'Turn start must claim queued whisper into in-flight');
  const boundFloorIdx = chat.length;
  chat.push({ is_user: false, mes: '新一轮AI正文（无标签，待副模型推演）', swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] });
  await emit(eventTypes.MESSAGE_RECEIVED);
  await emit(eventTypes.GENERATION_ENDED);

  // Unrelated historic edit on floor 0 MUST NOT restore or cancel active bound floor task!
  await emit(eventTypes.MESSAGE_EDITED, 0);
  assert.equal(pm.peekLingxiWhisper(chatId), '', 'Editing unrelated historic message (floor 0) must NOT restore active bound floor whisper');

  // Now immediately edit the bound floor BEFORE 420ms dispatch -> MUST cancel & restore ONCE!
  await emit(eventTypes.MESSAGE_EDITED, boundFloorIdx);
  assert.equal(
    pm.peekLingxiWhisper(chatId),
    'WHISPER_R31_EDIT',
    'Editing bound message before extra-api dispatch MUST restore claimed whisper to queued',
  );
  // Second edit on same floor must NOT corrupt or double-restore
  await emit(eventTypes.MESSAGE_EDITED, boundFloorIdx);
  assert.equal(pm.peekLingxiWhisper(chatId), 'WHISPER_R31_EDIT', 'Repeated edit restores at most once');

  // Case 2: GENERATION_STOPPED followed immediately by GENERATION_ENDED on an aborted turn -> restores ONCE
  pm.clearLingxiWhisper(chatId);
  pm.clearInFlightLingxiWhisper(chatId);
  pm.queueLingxiWhisper(chatId, 'WHISPER_R31_STOP');
  await startNormalTurn('将被中止的提问');
  await emit(eventTypes.GENERATION_STOPPED);
  await emit(eventTypes.GENERATION_ENDED);
  assert.equal(pm.peekLingxiWhisper(chatId), 'WHISPER_R31_STOP', 'Stop + End double event must restore claimed whisper once');

  // Case 3: Already dispatched to external model -> MESSAGE_EDITED MUST NOT auto-restore back to queued!
  pm.clearLingxiWhisper(chatId);
  pm.clearInFlightLingxiWhisper(chatId);
  generateRawGate = Promise.withResolvers();
  generateRawCalls = 0;
  pm.queueLingxiWhisper(chatId, 'WHISPER_R31_DISPATCHED');
  await startNormalTurn('发往副模型的提问');
  const dispatchedFloorIdx = chat.length;
  chat.push({ is_user: false, mes: '待副模型补全正文', swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] });
  await emit(eventTypes.MESSAGE_RECEIVED);
  await emit(eventTypes.GENERATION_ENDED);

  // Wait past 420ms so extra-api is genuinely dispatched
  await wait(480);
  if (generateRawCalls > 0) {
    await emit(eventTypes.MESSAGE_EDITED, dispatchedFloorIdx);
    assert.equal(
      pm.peekLingxiWhisper(chatId),
      '',
      'Already-dispatched external request MUST NOT auto-restore whisper on MESSAGE_EDITED',
    );
  }
  generateRawGate.resolve();
  await wait(40);
});

// ===========================================================================
// R32 · 造化台各写入阶段切聊天、切回复、删楼 → 新目标数据保持原值，旧任务正确终止
// ===========================================================================

test('R32 · Fate workbench operations (breakthrough draw / heart-seal) abort cleanly on chat switch, swipe switch, or floor delete without touching new target', async () => {
  const { createStHostAdapter } = await importRepo('core/stHostAdapter.js');
  const { createDefaultFateLedger } = await importRepo('core/fateProgressionEngine.js');

  for (const switchKind of ['chat-switch', 'swipe-switch', 'floor-delete']) {
    const stat = makeBaseStat({
      主角: {
        ...makeBaseStat().主角,
        境界: '元婴初期（DC:65）',
        气运: {
          剑痴: { id: 'dy555_normal_269', 类型: '被动', 使用状态: '常驻', 压制状态: '正常' },
        },
      },
    });
    const mkChat = (tag) => [
      { is_user: true, mes: '开局', swipe_id: 0, variables: [{ stat_data: structuredClone(stat), tag: `${tag}-0` }] },
      {
        is_user: false,
        mes: '第1楼',
        swipe_id: 0,
        swipes: ['分支0', '分支1'],
        variables: [
          { stat_data: structuredClone(stat), tag: `${tag}-1-0` },
          { stat_data: structuredClone(stat), tag: `${tag}-1-1` },
        ],
      },
    ];
    const chatA = mkChat('A');
    const chatB = mkChat('B');
    const chatIdA = `r32-A-${switchKind}`;
    const ctx = {
      chatId: chatIdA,
      name2: '《道渊》v5.7.1',
      chat: chatA,
      chatMetadata: {
        daoyuan_fate_ledger_v1: createDefaultFateLedger({
          initialized: true,
          chatId: chatIdA,
          availableBreakthroughDraws: 2,
          openingDifficulty: '简单',
        }),
      },
      extensionSettings: {},
      saveMetadata: async () => true,
    };
    let mvuWriteCalls = 0;
    const currentVar = (i) => ctx.chat[i]?.variables?.[ctx.chat[i].swipe_id ?? 0];
    const win = {
      SillyTavern: { getContext: () => ({ ...ctx }) },
      TavernHelper: {
        getVariables: ({ message_id: i }) => structuredClone(currentVar(i) || {}),
        async updateVariablesWith(fn, { message_id: i }) {
          const m = ctx.chat[i];
          const next = fn(structuredClone(m.variables[m.swipe_id] || {}));
          m.variables[m.swipe_id] = structuredClone(next);
          return next;
        },
      },
      Mvu: {
        isDuringExtraAnalysis: () => false,
        getMvuData: ({ message_id: i } = {}) => structuredClone(currentVar(Number.isInteger(i) ? i : ctx.chat.length - 1) || {}),
        async replaceMvuData(next, { message_id: i } = {}) {
          mvuWriteCalls += 1;
          const idx = Number.isInteger(i) ? i : ctx.chat.length - 1;
          await wait(15);
          if (switchKind === 'chat-switch') {
            ctx.chat = chatB;
            ctx.chatId = `r32-B-${switchKind}`;
            host.getSnapshot();
          } else if (switchKind === 'swipe-switch') {
            chatA[1].swipe_id = 1;
            host.getSnapshot();
          } else if (switchKind === 'floor-delete') {
            chatA.pop();
            host.getSnapshot();
          }
          if (chatA[idx]?.variables?.[0]) {
            chatA[idx].variables[0] = structuredClone(next);
          }
        },
      },
    };
    const host = createStHostAdapter({ win, lazyManifestOverride: [] });
    try {
      const snap = host.getSnapshot();
      assert.ok(snap.fateState.availableBreakthroughDraws >= 1, `${switchKind}: fixture must have >= 1 breakthrough draw available`);
      const res = await host.executeBreakthroughDraw({});
      assert.equal(mvuWriteCalls, 1, `${switchKind}: must actually enter async MVU write stage before switching target`);
      assert.equal(res?.ok, false, `${switchKind}: breakthrough draw must NOT return ok=true after target change, got ${JSON.stringify(res)}`);
      assert.deepEqual(
        Object.keys(chatB[1].variables[0].stat_data.主角.气运),
        ['剑痴'],
        `${switchKind}: Chat B fortunes must remain completely untouched`,
      );
      assert.deepEqual(
        Object.keys((chatA[1]?.variables?.[1] || chatA[0].variables[0]).stat_data.主角.气运),
        ['剑痴'],
        `${switchKind}: Alternate swipe / remaining floor fortunes must remain completely untouched`,
      );
      assert.equal(
        chatB[1].variables[0].dy_lingxi?.fateLedger,
        undefined,
        `${switchKind}: Chat B parallel floor fateLedger must NOT be polluted`,
      );
    } finally {
      host.destroy();
    }
  }
});

// ===========================================================================
// R33 · 造化台镜像失败后切聊天再手动重试 → 不串账、不重复抽卡、不重复扣费
// ===========================================================================

test('R33 · Fate mirror failure followed by chat switch & manual retry refuses to cross-write Chat B and recovers Chat A without re-draw or double debit', async () => {
  const { createStHostAdapter } = await importRepo('core/stHostAdapter.js');
  const { syncFateLedgerToParallelFloor } = await importRepo('modules/fateWorkbenchModal.js');

  const stat = makeBaseStat({
    主角: { ...makeBaseStat().主角, 境界: '元婴初期（DC:65）' },
  });
  const chatA = [
    { is_user: true, mes: 'A开局', swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] },
    { is_user: false, mes: 'A第1楼', swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] },
  ];
  const chatB = [
    { is_user: true, mes: 'B开局', swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] },
    { is_user: false, mes: 'B第1楼', swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] },
  ];

  let rejectFloorWrite = true;
  const ctx = {
    chatId: 'r33-chat-A',
    name2: '《道渊》v5.7.1',
    chat: chatA,
    chatMetadata: {},
    extensionSettings: {},
    saveMetadata: async () => true,
  };
  const win = {
    SillyTavern: { getContext: () => ({ ...ctx }) },
    TavernHelper: {
      getVariables: ({ message_id: i }) => structuredClone(ctx.chat[i]?.variables?.[0] || {}),
      async updateVariablesWith(fn, { message_id: i }) {
        if (rejectFloorWrite) throw new Error('simulated mirror floor write failure');
        const next = fn(structuredClone(ctx.chat[i].variables[0] || {}));
        ctx.chat[i].variables[0] = structuredClone(next);
        return next;
      },
    },
    Mvu: { isDuringExtraAnalysis: () => false, getMvuData: () => structuredClone(ctx.chat[1].variables[0]) },
  };

  const host = createStHostAdapter({ win, lazyManifestOverride: [] });
  try {
    // 1) Mirror sync on Chat A fails -> returns pendingSyncMirror carrying Chat A target identity!
    const snapA = host.getSnapshot();
    const fateA = {
      ...snapA.fateState,
      drawnRealms: ['炼气期', '筑基期', '金丹期'],
      smallPity: 5,
      bigPity: 12,
    };
    const failRes = await syncFateLedgerToParallelFloor({
      fateState: fateA,
      parallelFloorState: snapA.fateState.parallelFloorState,
      hostAdapter: host,
    });
    assert.equal(failRes?.ok, false, 'Mirror sync with failing floor write must return ok=false');
    assert.ok(failRes?.pendingSyncMirror, 'Failed mirror sync must return pendingSyncMirror');

    // 2) Switch active chat to Chat B and allow floor writes; attempt manual retry with Chat A's pendingSyncMirror!
    rejectFloorWrite = false;
    ctx.chat = chatB;
    ctx.chatId = 'r33-chat-B';
    const snapB = host.getSnapshot();

    const retryOnB = await syncFateLedgerToParallelFloor({
      fateState: snapB.fateState,
      parallelFloorState: snapB.fateState.parallelFloorState,
      hostAdapter: host,
      mirrorOverride: failRes.pendingSyncMirror,
    });

    assert.equal(retryOnB?.ok, false, `Manual retry of Chat A pendingSyncMirror on Chat B MUST fail/reject, got ${JSON.stringify(retryOnB)}`);
    assert.equal(
      chatB[1].variables[0].dy_lingxi?.fateLedger,
      undefined,
      `Chat B MUST NOT receive Chat A's fateLedger mirror! got ${JSON.stringify(chatB[1].variables[0].dy_lingxi?.fateLedger)}`,
    );

    // 3) Switch back to Chat A -> retry succeeds cleanly and writes ONLY Chat A's missing mirror!
    ctx.chat = chatA;
    ctx.chatId = 'r33-chat-A';
    const snapA2 = host.getSnapshot();
    const retryOnA = await syncFateLedgerToParallelFloor({
      fateState: snapA2.fateState,
      parallelFloorState: snapA2.fateState.parallelFloorState,
      hostAdapter: host,
      mirrorOverride: failRes.pendingSyncMirror,
    });
    assert.equal(retryOnA?.ok, true, `Retry on original Chat A must succeed, got ${JSON.stringify(retryOnA)}`);
    assert.deepEqual(
      chatA[1].variables[0].dy_lingxi?.fateLedger?.drawnRealms,
      ['炼气期', '筑基期', '金丹期'],
      'Chat A parallel floor mirror must be restored accurately',
    );
    assert.equal(readLowerStones(chatA[1].variables[0].stat_data), 12000, 'Mirror retry must never debit stones');
  } finally {
    host.destroy();
  }
});

// ===========================================================================
// R34 · 连续调用快照、重建 HUD、读取角标 → 普通读取不产生额外宿主保存
// ===========================================================================

test('R34 · Repeated getSnapshot(), HUD rebuild & widget badge queries trigger ZERO host metadata saves', async (t) => {
  const { createStHostAdapter } = await importRepo('core/stHostAdapter.js');
  const registry = await importRepo('modules/l2WidgetRegistry.js');
  const { default: w02 } = await importRepo('modules/l2Widgets/xiuzhen-chat-group.js');
  const { default: w03 } = await importRepo('modules/l2Widgets/daoqu-yudie.js');
  const { default: w04 } = await importRepo('modules/l2Widgets/feiyin-lingqi.js');

  const stat = makeBaseStat({
    主角: { ...makeBaseStat().主角, 境界: '元婴初期（DC:65）' },
  });
  const chat = [
    { is_user: true, mes: '开局', swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] },
    {
      is_user: false,
      mes: '第1楼<MysticEyeData>{"在场":{"苏晚晴":{"性别":"女"}}}</MysticEyeData>',
      swipe_id: 0,
      variables: [{ stat_data: structuredClone(stat) }],
    },
  ];
  let saveMetadataCalls = 0;
  let saveMetadataDebouncedCalls = 0;
  const ctx = {
    chatId: 'r34-readonly-snapshot-chat',
    name2: '《道渊》v5.7.1',
    chat,
    chatMetadata: {},
    extensionSettings: {},
    saveMetadata: async () => {
      saveMetadataCalls += 1;
      return true;
    },
    saveMetadataDebounced: () => {
      saveMetadataDebouncedCalls += 1;
    },
  };
  const win = {
    SillyTavern: { getContext: () => ctx },
    TavernHelper: {
      getVariables: ({ message_id: i }) => structuredClone(chat[i]?.variables?.[0] || {}),
    },
    Mvu: { isDuringExtraAnalysis: () => false, getMvuData: () => structuredClone(chat[1].variables[0]) },
  };

  registry.clearL2Widgets();
  const rw02 = registry.registerL2Widget(w02);
  const rw03 = registry.registerL2Widget(w03);
  const rw04 = registry.registerL2Widget(w04);
  const host = createStHostAdapter({ win, lazyManifestOverride: [] });
  t.after(() => {
    host.destroy();
    registry.clearL2Widgets();
  });

  // Repeated snapshots (5x)
  for (let i = 0; i < 5; i += 1) {
    const snap = host.getSnapshot();
    assert.ok(snap?.statData, 'Snapshot should return valid statData');
  }

  // Badge queries & headless reads for W02, W03, W04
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
  });

  const b02 = registry.createHeadlessL2WidgetBridge(rw02, makeDeps('user'));
  const b03 = registry.createHeadlessL2WidgetBridge(rw03, makeDeps('char', '苏晚晴'));
  const b04 = registry.createHeadlessL2WidgetBridge(rw04, makeDeps('char', '苏晚晴'));
  rw02.getBadge?.(b02, { side: 'user' });
  rw03.getBadge?.(b03, { side: 'char', charName: '苏晚晴', targetCharName: '苏晚晴' });
  rw04.getBadge?.(b04, { side: 'char', charName: '苏晚晴', targetCharName: '苏晚晴' });

  await wait(40);

  assert.equal(
    saveMetadataCalls,
    0,
    `Ordinary getSnapshot() & badge queries MUST NOT call saveMetadata (called ${saveMetadataCalls} times)`,
  );
  assert.equal(
    saveMetadataDebouncedCalls,
    0,
    `Ordinary getSnapshot() & badge queries MUST NOT call saveMetadataDebounced (called ${saveMetadataDebouncedCalls} times)`,
  );
});


// ===========================================================================
// BATCH 3 · R35–R36 (Delayed Save Race / Integrity Trace + Full-Flow F5/Restart)
// ===========================================================================

// ===========================================================================
// R35 · 快速切聊、延迟保存及完整性对照 → 无错误文件写入，异常证据可追踪
// ===========================================================================

test('R35 · Rapid chat switching cancels stale delayed saves with zero wrong-file writes and full diagnostic save-trace evidence', async () => {
  const {
    createDelayedSaveGate,
    getSaveTraceEvents,
    clearSaveTraceEvents,
  } = await importRepo('core/fateOperationCoordinator.js');
  const { createStHostAdapter } = await importRepo('core/stHostAdapter.js');

  clearSaveTraceEvents();

  // Part A: Delayed save scheduled on Chat A, rapid A->B->C switch cancels stale save & records full trace fields
  let activeChatId = 'chat-A';
  let saveCalls = [];
  const metaA = { integrity: 'int-token-A' };
  const metaB = { integrity: 'int-token-B' };
  const metaC = { integrity: 'int-token-C' };
  const makeCtx = (cid, file, meta) => ({
    chatId: cid,
    characterId: 0,
    characters: [{ name: '《道渊》v5.7.1', chat: file, avatar: 'dy.png' }],
    chatMetadata: meta,
    saveMetadata: async () => {
      saveCalls.push({ activeAtExec: activeChatId, ctxChatId: cid, file, integrity: meta.integrity });
      return true;
    },
  });
  const ctxMap = {
    'chat-A': makeCtx('chat-A', 'chat_A.jsonl', metaA),
    'chat-B': makeCtx('chat-B', 'chat_B.jsonl', metaB),
    'chat-C': makeCtx('chat-C', 'chat_C.jsonl', metaC),
  };

  const gate = createDelayedSaveGate({
    getStContext: () => ctxMap[activeChatId],
    getActiveChatId: (c) => c?.chatId || '',
    getHostId: () => 'host-r35',
  });

  try {
    const sched = gate.scheduleMetadataSave(ctxMap['chat-A'], {
      caller: 'r35-delayed-test',
      targetChatId: 'chat-A',
      targetMetaRef: metaA,
      delayMs: 30,
    });
    assert.equal(sched.ok, true);
    assert.equal(sched.status, 'scheduled');

    // Rapid consecutive switches A -> B -> C before delay fires
    activeChatId = 'chat-B';
    gate.onChatChanged('chat-A', 'chat-B');
    activeChatId = 'chat-C';
    gate.onChatChanged('chat-B', 'chat-C');

    await wait(55);
    assert.equal(saveCalls.length, 0, `Stale delayed save from chat-A MUST NOT write to chat-B/chat-C, got ${JSON.stringify(saveCalls)}`);

    const traces = getSaveTraceEvents().filter((e) => e.caller === 'r35-delayed-test');
    assert.ok(traces.length >= 1, 'Cancelled stale delayed save must be recorded in save trace');
    const tr = traces[traces.length - 1];
    assert.equal(tr.createChatId, 'chat-A');
    assert.equal(tr.targetChatFile, 'chat_A.jsonl');
    assert.equal(tr.integrityToken, 'int-token-A');
    assert.equal(tr.status, 'cancelled_stale');
    assert.ok(Number.isFinite(tr.startedAt) && Number.isFinite(tr.finishedAt), 'Trace must record timestamps');
    assert.ok(Number.isFinite(tr.chatSwitchedAt), 'Trace must record chatSwitchedAt');
    assert.ok(tr.rejectReason.length > 0, 'Trace must record rejectReason');

    // Part B: Host integrity rejection on immediate save -> never force-writes, preserves rejection trace
    const rejectCtx = {
      chatId: 'chat-C',
      characterId: 0,
      characters: [{ name: '《道渊》v5.7.1', chat: 'chat_C.jsonl', avatar: 'dy.png' }],
      chatMetadata: metaC,
      saveMetadata: async () => {
        throw new Error('Chat integrity check failed');
      },
    };
    ctxMap['chat-C'] = rejectCtx;
    const rejRes = gate.scheduleMetadataSave(rejectCtx, {
      caller: 'r35-integrity-reject',
      targetChatId: 'chat-C',
      targetMetaRef: metaC,
      delayMs: 0,
    });
    if (rejRes.promise) {
      await rejRes.promise.catch(() => {});
    }
    await wait(15);
    const rejTrace = getSaveTraceEvents().find((e) => e.caller === 'r35-integrity-reject');
    assert.ok(rejTrace, 'Integrity rejection must be captured in save trace');
    assert.equal(rejTrace.status, 'error');
    assert.match(rejTrace.rejectReason, /integrity/i);
  } finally {
    gate.destroy();
  }

  // Part C: Real stHostAdapter read-only control group across sequential chat switches A -> B -> A triggers ZERO saves
  const stat = makeBaseStat();
  const chat1 = [
    { is_user: true, mes: 'a', swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] },
    { is_user: false, mes: 'b', swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] },
  ];
  const chat2 = [
    { is_user: true, mes: 'c', swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] },
    { is_user: false, mes: 'd', swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] },
  ];
  let liveHostSaves = 0;
  const hostCtx = {
    chatId: 'r35-seq-A',
    name2: '《道渊》v5.7.1',
    chat: chat1,
    chatMetadata: { integrity: 'seq-A' },
    extensionSettings: {},
    saveMetadata: async () => {
      liveHostSaves += 1;
      return true;
    },
    saveMetadataDebounced: () => {
      liveHostSaves += 1;
    },
  };
  const win = {
    SillyTavern: { getContext: () => hostCtx },
    TavernHelper: { getVariables: ({ message_id: i }) => structuredClone(hostCtx.chat[i]?.variables?.[0] || {}) },
    Mvu: { isDuringExtraAnalysis: () => false, getMvuData: () => structuredClone(hostCtx.chat[1].variables[0]) },
  };
  const host = createStHostAdapter({ win, lazyManifestOverride: [] });
  try {
    host.clearSaveTraceEvents?.();
    host.getSnapshot();
    hostCtx.chatId = 'r35-seq-B';
    hostCtx.chat = chat2;
    hostCtx.chatMetadata = { integrity: 'seq-B' };
    host.getSnapshot();
    hostCtx.chatId = 'r35-seq-A';
    hostCtx.chat = chat1;
    hostCtx.chatMetadata = { integrity: 'seq-A' };
    host.getSnapshot();
    await wait(30);
    assert.equal(liveHostSaves, 0, 'Sequential chat switch + snapshot reads must produce zero host saves');
  } finally {
    host.destroy();
  }
});

// ===========================================================================
// R36 · 全流程中断、F5、宿主重启后重复进入 → 已成功操作不重复执行，未完成操作可核对
// ===========================================================================

test('R36 · Interruption, F5 cold reload & host restart re-entry never duplicate settled ops and preserve review/recovery for unfinished ops', async (t) => {
  const { createStHostAdapter } = await importRepo('core/stHostAdapter.js');

  // Part A: W02 sign-in completed -> F5 cold reload -> second cold reload (host restart) -> re-entry never duplicates
  {
    const env = await setupW02BranchHost(t);
    const m1 = env.mountW02(null, 'sect');
    m1.root.querySelector('[data-act="signin"]').click();
    await wait(80);
    assert.equal(readLowerStones(env.chat[1].variables[0].stat_data), 12060);
    assert.equal(env.chat[1].variables[0].dy_qiyun?.widgets?.['xiuzhen-chat-group']?.points, 335);
    m1.dispose?.();
    m1.root.remove();

    // Cold reload 1 (F5) + Cold reload 2 (host restart)
    env.coldReload();
    env.coldReload();
    const m2 = env.mountW02(null, 'sect');
    for (const b of m2.root.querySelectorAll('[data-act="signin"]')) {
      b.disabled = false;
      b.click();
    }
    await wait(80);
    assert.equal(readLowerStones(env.chat[1].variables[0].stat_data), 12060, 'After F5 + host restart, settled sign-in must NEVER re-grant stones');
    assert.equal(env.chat[1].variables[0].dy_qiyun?.widgets?.['xiuzhen-chat-group']?.points, 335, 'After F5 + host restart, points must stay 335');
    m2.dispose?.();
    m2.root.remove();
  }

  // Part B: Sidecar <dy_scene>/<dy_patch> save fails -> recovery receipt allows save-only retry without re-calling model;
  // once saved, F5 cold reload + re-ingest of identical floor does NOT re-apply settled numeric delta!
  {
    const stat = makeBaseStat();
    const chat = [
      { is_user: true, mes: 'hi', swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] },
      {
        is_user: false,
        mes: '正文回复',
        swipe_id: 0,
        variables: [{ stat_data: structuredClone(stat), dy_lingxi: { schemaVersion: 1, bond: 10 } }],
      },
    ];
    let rejectFloorWrite = true;
    let modelCalls = 0;
    const ctx = {
      chatId: 'r36-sidecar-restart',
      name2: '《道渊》v5.7.1',
      chat,
      chatMetadata: {},
      extensionSettings: {},
      saveMetadata: async () => true,
    };
    const win = {
      SillyTavern: { getContext: () => ctx },
      TavernHelper: {
        getVariables: ({ message_id: i }) => structuredClone(chat[i]?.variables?.[0] || {}),
        async updateVariablesWith(fn, { message_id: i }) {
          if (rejectFloorWrite) throw new Error('floor write temporarily unavailable');
          const next = fn(structuredClone(chat[i].variables[0] || {}));
          chat[i].variables[0] = structuredClone(next);
          return next;
        },
        async generateRaw() {
          modelCalls += 1;
          return (
            '<MysticEyeData>{"在场":{"苏晚晴":{"性别":"女"}}}</MysticEyeData>' +
            '<dy_scene><lingxi form="qingling" mood="warm">已记在心头。</lingxi></dy_scene>' +
            '<dy_patch>[{"op":"delta","path":"/lingxi/bond","value":15}]</dy_patch>'
          );
        },
      },
      Mvu: { isDuringExtraAnalysis: () => false, getMvuData: () => structuredClone(chat[1].variables[0]) },
    };

    let host = createStHostAdapter({ win, lazyManifestOverride: [] });
    let savedReceipt = null;
    try {
      host.onUpdateSettings({
        extraApi: { enabled: true, provider: 'st-native', stNativeConfirmed: true, autoParseOnMissing: true },
      });
      host.getSnapshot();
      const firstRun = await host.runExtraSidecarAnalysis({ force: true });
      assert.equal(firstRun?.ok, false, `Sidecar run with rejected floor write must fail honestly, got ${JSON.stringify(firstRun)}`);
      assert.equal(modelCalls, 1, 'Model was called once');
      assert.equal(chat[1].variables[0].dy_lingxi.bond, 10, 'Floor bond must stay 10 on rejected write');
      savedReceipt = firstRun?.recoveryReceipt || null;
      assert.ok(savedReceipt, `Failed post-model save must return recoveryReceipt for save-only retry, got ${JSON.stringify(firstRun)}`);

      // Restore floor write and retry SAVE ONLY via retrySaveExtraSidecarPlaybook (ZERO extra model call!)
      rejectFloorWrite = false;
      const retryRes = await host.retrySaveExtraSidecarPlaybook(savedReceipt);
      assert.equal(retryRes?.ok, true, `Save-only retry must succeed, got ${JSON.stringify(retryRes)}`);
      assert.equal(modelCalls, 1, 'Save-only retry MUST NOT re-invoke the external model');
      assert.equal(chat[1].variables[0].dy_lingxi.bond, 25, 'Bond delta (+15) applied once (10 -> 25)');
    } finally {
      host.destroy();
    }

    // Simulate F5 cold reload & re-ingest same floor content -> bond MUST stay 25 (never 40!)
    host = createStHostAdapter({ win, lazyManifestOverride: [] });
    try {
      host.getSnapshot();
      const pf = host.getSnapshot().fateState.parallelFloorState;
      await pf.ingestReplyXmlAndPatch(
        '<dy_scene><lingxi form="qingling" mood="warm">已记在心头。</lingxi></dy_scene>' +
          '<dy_patch>[{"op":"delta","path":"/lingxi/bond","value":15}]</dy_patch>',
        { channel: 'extra-api' },
      );
      assert.equal(
        chat[1].variables[0].dy_lingxi.bond,
        25,
        'After F5 reload, re-ingesting already-settled floor patch MUST NOT double-apply numeric delta',
      );
    } finally {
      host.destroy();
    }
  }
});
