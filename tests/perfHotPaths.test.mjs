import test from 'node:test';
import assert from 'node:assert/strict';

import { createStHostAdapter } from '../core/stHostAdapter.js';
import {
  createSettingsCache,
  invalidateCrossFrameProbeCache,
  resolveCrossFrameMvuAndTavernHelper,
} from '../core/hostPerfCache.js';
import { EXT_SETTINGS_NAMESPACE } from '../core/legacyMigration.js';
import {
  PARALLEL_LINGXI_KEY,
  PARALLEL_QIYUN_KEY,
  readParallelFloorState,
} from '../core/parallelFloorStore.js';
import { clearInactiveHud } from '../modules/hudLayout.js';
import { createDaoyuanExtensionHud } from '../modules/hudRenderer.js';
import * as registry from '../modules/l2WidgetRegistry.js';
import {
  openSettingsHubPopover,
  closeSettingsHubPopover,
  buildSettingsHubCss,
} from '../modules/settingsHubPopover.js';
import w01Widget from '../modules/l2Widgets/tianming-zaohua-tai.js';

// ---------------------------------------------------------------------------
// Minimal Standards-Compliant In-Memory DOM / Shadow DOM for Pure Node Tests
// ---------------------------------------------------------------------------

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

function decodeEntities(str) {
  return String(str || '')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function createStyleObj() {
  const props = new Map();
  return new Proxy(
    {
      setProperty(k, v) { props.set(String(k), String(v ?? '')); },
      getPropertyValue(k) { return props.get(String(k)) || ''; },
      removeProperty(k) { const old = props.get(String(k)) || ''; props.delete(String(k)); return old; },
      cssText: '',
    },
    {
      get(target, prop) {
        if (prop in target) return target[prop];
        return props.get(String(prop)) || '';
      },
      set(target, prop, value) {
        if (prop === 'cssText') {
          target.cssText = String(value ?? '');
          return true;
        }
        props.set(String(prop), String(value ?? ''));
        return true;
      },
    }
  );
}

function parseSimpleSelectorPart(part) {
  const negations = [];
  let base = part.replace(/:not\(([^)]+)\)/g, (_, inner) => {
    negations.push(inner.trim());
    return '';
  });
  // Strip unsupported pseudo-classes like :visible / :first-child safely if not :scope
  let isScope = false;
  if (base.includes(':scope')) {
    isScope = true;
    base = base.replace(/:scope/g, '');
  }
  const attrs = [];
  base = base.replace(/\[([^\]=~|^$*]+)(?:([~|^$*]?=)(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/g, (_, name, op, v1, v2, v3) => {
    attrs.push({ name: name.trim(), op: op || null, value: v1 ?? v2 ?? v3 ?? '' });
    return '';
  });
  let id = null;
  base = base.replace(/#([A-Za-z0-9_-]+)/g, (_, m) => {
    id = m;
    return '';
  });
  const classes = [];
  base = base.replace(/\.([A-Za-z0-9_-]+)/g, (_, m) => {
    classes.push(m);
    return '';
  });
  const tag = base.trim().toLowerCase() || null;
  return { tag, id, classes, attrs, negations, isScope };
}

function matchesSimple(el, part, scopeRoot = null) {
  if (!el || el.nodeType !== 1) return false;
  const spec = parseSimpleSelectorPart(part);
  if (spec.isScope) {
    // Mirror real Chromium spec: :scope matches ONLY an Element scopeRoot, NEVER a ShadowRoot / DocumentFragment!
    if (!scopeRoot || scopeRoot.nodeType !== 1 || el !== scopeRoot) return false;
  }
  if (spec.tag && spec.tag !== '*' && el.tagName.toLowerCase() !== spec.tag) return false;
  if (spec.id && el.id !== spec.id) return false;
  for (const c of spec.classes) {
    if (!el.classList.contains(c)) return false;
  }
  for (const a of spec.attrs) {
    if (!el.hasAttribute(a.name)) return false;
    if (a.op) {
      const actual = String(el.getAttribute(a.name) ?? '');
      if (a.op === '=' && actual !== a.value) return false;
      if (a.op === '^=' && !actual.startsWith(a.value)) return false;
      if (a.op === '$=' && !actual.endsWith(a.value)) return false;
      if (a.op === '*=' && !actual.includes(a.value)) return false;
    }
  }
  for (const neg of spec.negations) {
    if (matchesSimple(el, neg, scopeRoot)) return false;
  }
  return true;
}

function splitSelectorChain(sel) {
  // Splits a single selector (no top-level commas) into tokens with combinators ' ' or '>'
  const tokens = [];
  let cur = '';
  let depth = 0;
  let inQuote = '';
  let pendingComb = null;
  const pushCur = () => {
    const t = cur.trim();
    if (t) tokens.push({ comb: pendingComb, part: t });
    cur = '';
  };
  for (let i = 0; i < sel.length; i += 1) {
    const ch = sel[i];
    if (inQuote) {
      cur += ch;
      if (ch === inQuote) inQuote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      inQuote = ch;
      cur += ch;
      continue;
    }
    if (ch === '[' || ch === '(') {
      depth += 1;
      cur += ch;
      continue;
    }
    if (ch === ']' || ch === ')') {
      depth = Math.max(0, depth - 1);
      cur += ch;
      continue;
    }
    if (depth === 0 && (ch === '>' || /\s/.test(ch))) {
      pushCur();
      if (ch === '>') pendingComb = '>';
      else if (pendingComb !== '>') pendingComb = ' ';
      continue;
    }
    cur += ch;
  }
  pushCur();
  return tokens;
}

function matchesSingleSelector(el, selector, scopeRoot = null) {
  const chain = splitSelectorChain(selector);
  if (!chain.length) return false;
  const matchAt = (node, idx) => {
    if (!matchesSimple(node, chain[idx].part, scopeRoot)) return false;
    if (idx === 0) return true;
    const comb = chain[idx].comb;
    if (comb === '>') {
      return matchAt(node.parentNode, idx - 1);
    }
    let p = node.parentNode;
    while (p) {
      if (matchAt(p, idx - 1)) return true;
      p = p.parentNode;
    }
    return false;
  };
  return matchAt(el, chain.length - 1);
}

function splitTopLevelCommas(selector) {
  const parts = [];
  let cur = '';
  let depth = 0;
  let inQuote = '';
  for (let i = 0; i < selector.length; i += 1) {
    const ch = selector[i];
    if (inQuote) {
      cur += ch;
      if (ch === inQuote) inQuote = '';
    } else if (ch === '"' || ch === "'") {
      inQuote = ch;
      cur += ch;
    } else if (ch === '[' || ch === '(') {
      depth += 1;
      cur += ch;
    } else if (ch === ']' || ch === ')') {
      depth = Math.max(0, depth - 1);
      cur += ch;
    } else if (ch === ',' && depth === 0) {
      if (cur.trim()) parts.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

function parseHtmlInto(parent, html, doc) {
  const src = String(html || '');
  const stack = [parent];
  const tagRe = /<!--[\s\S]*?-->|<\/([A-Za-z0-9-]+)\s*>|<([A-Za-z0-9-]+)((?:\s+[^\s>"'/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>"']+))?)*)\s*(\/?)>/g;
  let lastIdx = 0;
  let m;
  while ((m = tagRe.exec(src)) !== null) {
    const curParent = stack[stack.length - 1];
    if (m.index > lastIdx) {
      const txt = decodeEntities(src.slice(lastIdx, m.index));
      if (txt) curParent.appendChild(doc.createTextNode(txt));
    }
    lastIdx = tagRe.lastIndex;
    if (m[0].startsWith('<!--')) continue;
    if (m[1]) {
      const closeTag = m[1].toLowerCase();
      for (let i = stack.length - 1; i >= 1; i -= 1) {
        if (stack[i].tagName && stack[i].tagName.toLowerCase() === closeTag) {
          stack.length = i;
          break;
        }
      }
      continue;
    }
    const tagName = m[2].toLowerCase();
    const attrStr = m[3] || '';
    const selfClose = m[4] === '/' || VOID_TAGS.has(tagName);
    const el = doc.createElement(tagName);
    const attrRe = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
    let am;
    while ((am = attrRe.exec(attrStr)) !== null) {
      const aName = am[1];
      const aVal = am[2] !== undefined ? decodeEntities(am[2]) : am[3] !== undefined ? decodeEntities(am[3]) : am[4] !== undefined ? decodeEntities(am[4]) : '';
      el.setAttribute(aName, aVal);
    }
    curParent.appendChild(el);
    if (!selfClose) {
      if (tagName === 'style' || tagName === 'script') {
        const endRe = new RegExp(`</${tagName}\\s*>`, 'i');
        const rest = src.slice(lastIdx);
        const em = endRe.exec(rest);
        if (em) {
          el.textContent = rest.slice(0, em.index);
          lastIdx += em.index + em[0].length;
          tagRe.lastIndex = lastIdx;
        }
      } else if (tagName === 'template') {
        stack.push(el.content);
        el.content._templateTag = 'template';
      } else {
        stack.push(el);
      }
    }
  }
  if (lastIdx < src.length) {
    const tail = decodeEntities(src.slice(lastIdx));
    if (tail) stack[stack.length - 1].appendChild(doc.createTextNode(tail));
  }
}

function createMiniEnv() {
  const observerTracker = {
    created: 0,
    active: new Set(),
    disconnectCalls: 0,
    all: [],
  };

  class MiniMutationObserver {
    constructor(cb) { this._cb = cb; }
    observe() {}
    disconnect() {}
    takeRecords() { return []; }
  }

  class MiniResizeObserver {
    constructor(cb) {
      this._cb = cb;
      this._targets = new Set();
      this._disconnected = false;
      observerTracker.created += 1;
      observerTracker.all.push(this);
    }
    observe(target) {
      if (this._disconnected) return;
      this._targets.add(target);
      observerTracker.active.add(this);
    }
    unobserve(target) {
      this._targets.delete(target);
      if (this._targets.size === 0) observerTracker.active.delete(this);
    }
    disconnect() {
      this._disconnected = true;
      this._targets.clear();
      observerTracker.active.delete(this);
      observerTracker.disconnectCalls += 1;
    }
  }

  class MiniNode {
    constructor(nodeType, doc) {
      this.nodeType = nodeType;
      this.ownerDocument = doc;
      this.parentNode = null;
      this.childNodes = [];
      this._listeners = new Map();
    }
    get parentElement() {
      return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null;
    }
    get children() {
      return this.childNodes.filter((n) => n.nodeType === 1);
    }
    get childElementCount() { return this.children.length; }
    get firstChild() { return this.childNodes[0] || null; }
    get firstElementChild() { return this.children[0] || null; }
    get lastElementChild() { const c = this.children; return c[c.length - 1] || null; }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument?.body || cur === this.ownerDocument?.head || cur === this.ownerDocument?.documentElement) return true;
        if (cur.host) { cur = cur.host; continue; }
        cur = cur.parentNode;
      }
      return false;
    }
    getRootNode() {
      let cur = this;
      while (cur.parentNode) cur = cur.parentNode;
      return cur;
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    appendChild(child) {
      if (!child) return child;
      if (child.nodeType === 11 && !child.host) {
        const items = [...child.childNodes];
        for (const item of items) this.appendChild(item);
        return child;
      }
      if (child.parentNode) child.remove();
      child.parentNode = this;
      this.childNodes.push(child);
      return child;
    }
    insertBefore(child, refNode) {
      if (!refNode) return this.appendChild(child);
      if (child.nodeType === 11 && !child.host) {
        const items = [...child.childNodes];
        for (const item of items) this.insertBefore(item, refNode);
        return child;
      }
      if (child.parentNode) child.remove();
      const idx = this.childNodes.indexOf(refNode);
      if (idx < 0) return this.appendChild(child);
      child.parentNode = this;
      this.childNodes.splice(idx, 0, child);
      return child;
    }
    prepend(...nodes) {
      const first = this.childNodes[0] || null;
      for (let i = nodes.length - 1; i >= 0; i -= 1) {
        const n = typeof nodes[i] === 'string' ? this.ownerDocument.createTextNode(nodes[i]) : nodes[i];
        this.insertBefore(n, first);
      }
    }
    append(...nodes) {
      for (const n of nodes) {
        this.appendChild(typeof n === 'string' ? this.ownerDocument.createTextNode(n) : n);
      }
    }
    before(...nodes) {
      if (!this.parentNode) return;
      for (const n of nodes) {
        const node = typeof n === 'string' ? this.ownerDocument.createTextNode(n) : n;
        this.parentNode.insertBefore(node, this);
      }
    }
    after(...nodes) {
      if (!this.parentNode) return;
      const idx = this.parentNode.childNodes.indexOf(this);
      const next = this.parentNode.childNodes[idx + 1] || null;
      for (const n of nodes) {
        const node = typeof n === 'string' ? this.ownerDocument.createTextNode(n) : n;
        this.parentNode.insertBefore(node, next);
      }
    }
    replaceChildren(...nodes) {
      for (const c of [...this.childNodes]) c.remove();
      this.append(...nodes);
    }
    replaceWith(...nodes) {
      if (!this.parentNode) return;
      const p = this.parentNode;
      for (const n of nodes) {
        const node = typeof n === 'string' ? this.ownerDocument.createTextNode(n) : n;
        p.insertBefore(node, this);
      }
      this.remove();
    }
    remove() {
      if (!this.parentNode) return;
      const idx = this.parentNode.childNodes.indexOf(this);
      if (idx >= 0) this.parentNode.childNodes.splice(idx, 1);
      this.parentNode = null;
    }
    cloneNode(deep = false) {
      const clone = this.nodeType === 3
        ? this.ownerDocument.createTextNode(this.nodeValue)
        : this.nodeType === 11
          ? this.ownerDocument.createDocumentFragment()
          : this.ownerDocument.createElement(this.tagName);
      if (this.nodeType === 1) {
        for (const [k, v] of this._attrs.entries()) clone.setAttribute(k, v);
      }
      if (deep) {
        for (const c of this.childNodes) clone.appendChild(c.cloneNode(true));
      }
      return clone;
    }
    querySelectorAll(selector) {
      const selParts = splitTopLevelCommas(String(selector || ''));
      const out = [];
      const walk = (node) => {
        for (const c of node.childNodes) {
          if (c.nodeType === 1) {
            if (selParts.some((s) => matchesSingleSelector(c, s, this))) out.push(c);
            walk(c);
          }
        }
      };
      walk(this);
      return out;
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
    addEventListener(type, fn, opts = {}) {
      if (typeof fn !== 'function') return;
      if (opts?.signal?.aborted) return;
      const entry = { fn, once: Boolean(opts?.once) };
      const list = this._listeners.get(type) || [];
      list.push(entry);
      this._listeners.set(type, list);
      if (opts?.signal) {
        opts.signal.addEventListener('abort', () => this.removeEventListener(type, fn), { once: true });
      }
    }
    removeEventListener(type, fn) {
      const list = this._listeners.get(type);
      if (!list) return;
      this._listeners.set(type, list.filter((e) => e.fn !== fn));
    }
    dispatchEvent(ev) {
      const event = ev || { type: '' };
      if (!event.target) event.target = this;
      let stopped = false;
      let immediateStopped = false;
      event.stopPropagation = () => { stopped = true; };
      event.stopImmediatePropagation = () => { stopped = true; immediateStopped = true; };
      event.preventDefault = () => { event.defaultPrevented = true; };
      let cur = this;
      while (cur) {
        event.currentTarget = cur;
        const list = [...(cur._listeners.get(event.type) || [])];
        for (const entry of list) {
          if (entry.once) cur.removeEventListener(event.type, entry.fn);
          entry.fn.call(cur, event);
          if (immediateStopped) break;
        }
        if (stopped || event.bubbles === false) break;
        cur = cur.parentNode;
      }
      return !event.defaultPrevented;
    }
  }

  class MiniTextNode extends MiniNode {
    constructor(val, doc) {
      super(3, doc);
      this.nodeValue = String(val ?? '');
    }
    get textContent() { return this.nodeValue; }
    set textContent(v) { this.nodeValue = String(v ?? ''); }
  }

  class MiniFragment extends MiniNode {
    constructor(doc, host = null) {
      super(11, doc);
      this.host = host;
      this.adoptedStyleSheets = [];
    }
    get tagName() { return this._templateTag ? this._templateTag.toUpperCase() : '#FRAGMENT'; }
    get innerHTML() {
      return this.childNodes.map((c) => c.outerHTML || c.textContent || '').join('');
    }
    set innerHTML(v) {
      this.replaceChildren();
      parseHtmlInto(this, v, this.ownerDocument);
    }
  }

  class MiniElement extends MiniNode {
    constructor(tag, doc) {
      super(1, doc);
      this.tagName = String(tag || 'div').toUpperCase();
      this._attrs = new Map();
      this._classes = new Set();
      this.style = createStyleObj();
      this.scrollTop = 0;
      this.scrollLeft = 0;
      this.clientWidth = 960;
      this.clientHeight = 700;
      this.scrollWidth = 960;
      this.scrollHeight = 700;
      this.offsetWidth = 960;
      this.offsetHeight = 700;
      this.value = '';
      this.checked = false;
      this.disabled = false;
      this.open = false;
      this.hidden = false;
      this.shadowRoot = null;
      if (this.tagName === 'TEMPLATE') {
        this.content = new MiniFragment(doc);
      }
      this.classList = {
        add: (...names) => {
          for (const n of names) if (n) this._classes.add(String(n));
          this._attrs.set('class', [...this._classes].join(' '));
        },
        remove: (...names) => {
          for (const n of names) this._classes.delete(String(n));
          this._attrs.set('class', [...this._classes].join(' '));
        },
        toggle: (name, force) => {
          const has = this._classes.has(name);
          const next = force !== undefined ? Boolean(force) : !has;
          if (next) this._classes.add(name);
          else this._classes.delete(name);
          this._attrs.set('class', [...this._classes].join(' '));
          return next;
        },
        contains: (name) => this._classes.has(name),
      };
      this.dataset = new Proxy({}, {
        get: (_, key) => {
          const attr = 'data-' + String(key).replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
          return this._attrs.has(attr) ? this._attrs.get(attr) : undefined;
        },
        set: (_, key, val) => {
          const attr = 'data-' + String(key).replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
          this.setAttribute(attr, String(val));
          return true;
        },
        deleteProperty: (_, key) => {
          const attr = 'data-' + String(key).replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
          this.removeAttribute(attr);
          return true;
        },
      });
    }
    get id() { return this._attrs.get('id') || ''; }
    set id(v) { this.setAttribute('id', v); }
    get title() { return this._attrs.get('title') || ''; }
    set title(v) { this.setAttribute('title', v); }
    get className() { return this._attrs.get('class') || ''; }
    set className(v) { this.setAttribute('class', v); }
    get src() { return this._attrs.get('src') || ''; }
    set src(v) { this.setAttribute('src', v); }
    get type() { return this._attrs.get('type') || ''; }
    set type(v) { this.setAttribute('type', v); }
    get tabIndex() { return Number(this._attrs.get('tabindex') ?? -1); }
    set tabIndex(v) { this.setAttribute('tabindex', String(v)); }
    setAttribute(k, v) {
      const key = String(k).toLowerCase();
      const val = String(v ?? '');
      this._attrs.set(key, val);
      if (key === 'class') {
        this._classes = new Set(val.split(/\s+/).filter(Boolean));
      } else if (key === 'disabled') {
        this.disabled = true;
      } else if (key === 'open') {
        this.open = true;
      } else if (key === 'hidden') {
        this.hidden = true;
      } else if (key === 'value') {
        this.value = val;
      } else if (key === 'checked') {
        this.checked = true;
      }
    }
    getAttribute(k) {
      const key = String(k).toLowerCase();
      return this._attrs.has(key) ? this._attrs.get(key) : null;
    }
    hasAttribute(k) { return this._attrs.has(String(k).toLowerCase()); }
    removeAttribute(k) {
      const key = String(k).toLowerCase();
      this._attrs.delete(key);
      if (key === 'disabled') this.disabled = false;
      if (key === 'open') this.open = false;
      if (key === 'hidden') this.hidden = false;
    }
    get textContent() {
      return this.childNodes.map((c) => c.textContent).join('');
    }
    set textContent(v) {
      this.replaceChildren(this.ownerDocument.createTextNode(String(v ?? '')));
    }
    get innerText() { return this.textContent; }
    set innerText(v) { this.textContent = v; }
    get innerHTML() {
      if (this.tagName === 'TEMPLATE') return this.content.innerHTML;
      return this.childNodes.map((c) => c.outerHTML ?? c.textContent ?? '').join('');
    }
    set innerHTML(v) {
      if (this.tagName === 'TEMPLATE') {
        this.content.innerHTML = v;
        return;
      }
      this.replaceChildren();
      parseHtmlInto(this, v, this.ownerDocument);
    }
    get outerHTML() {
      const tag = this.tagName.toLowerCase();
      const attrs = [...this._attrs.entries()].map(([k, v]) => ` ${k}="${v}"`).join('');
      if (VOID_TAGS.has(tag)) return `<${tag}${attrs}>`;
      return `<${tag}${attrs}>${this.innerHTML}</${tag}>`;
    }
    attachShadow() {
      if (!this.shadowRoot) {
        this.shadowRoot = new MiniFragment(this.ownerDocument, this);
      }
      return this.shadowRoot;
    }
    matches(selector) {
      return splitTopLevelCommas(String(selector || '')).some((s) => matchesSingleSelector(this, s, this));
    }
    closest(selector) {
      let cur = this;
      while (cur && cur.nodeType === 1) {
        if (cur.matches(selector)) return cur;
        cur = cur.parentNode;
      }
      return null;
    }
    getBoundingClientRect() {
      return {
        left: 0, top: 0,
        width: this.clientWidth, height: this.clientHeight,
        right: this.clientWidth, bottom: this.clientHeight,
      };
    }
    focus() { this.ownerDocument.activeElement = this; }
    blur() { if (this.ownerDocument.activeElement === this) this.ownerDocument.activeElement = null; }
    click() {
      if (this.disabled) return;
      this.dispatchEvent({ type: 'click', bubbles: true, target: this });
    }
    insertAdjacentHTML(pos, html) {
      const frag = this.ownerDocument.createDocumentFragment();
      parseHtmlInto(frag, html, this.ownerDocument);
      if (pos === 'beforeend') this.appendChild(frag);
      else if (pos === 'afterbegin') this.insertBefore(frag, this.firstChild);
    }
    setPointerCapture() {}
    releasePointerCapture() {}
  }

  const winListeners = new Map();
  const doc = {
    nodeType: 9,
    activeElement: null,
    defaultView: null,
    documentElement: null,
    head: null,
    body: null,
    createElement(tag) { return new MiniElement(tag, doc); },
    createDocumentFragment() { return new MiniFragment(doc); },
    createTextNode(txt) { return new MiniTextNode(txt, doc); },
    createRange() {
      return {
        selectNodeContents() {},
        getBoundingClientRect() { return { left: 0, top: 0, width: 120, height: 18, right: 120, bottom: 18 }; },
      };
    },
    getElementById(id) {
      return doc.head.querySelector(`#${id}`) || doc.body.querySelector(`#${id}`);
    },
    querySelector(sel) {
      return doc.body.querySelector(sel) || doc.head.querySelector(sel);
    },
    querySelectorAll(sel) {
      return [...doc.head.querySelectorAll(sel), ...doc.body.querySelectorAll(sel)];
    },
    addEventListener(type, fn, opts) { doc.body.addEventListener(type, fn, opts); },
    removeEventListener(type, fn) { doc.body.removeEventListener(type, fn); },
  };
  doc.documentElement = new MiniElement('html', doc);
  doc.head = new MiniElement('head', doc);
  doc.body = new MiniElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  let rafSeq = 0;
  const win = {
    document: doc,
    innerWidth: 1366,
    innerHeight: 900,
    Element: MiniElement,
    HTMLElement: MiniElement,
    ResizeObserver: MiniResizeObserver,
    MutationObserver: MiniMutationObserver,
    requestAnimationFrame(fn) {
      const id = ++rafSeq;
      if (typeof fn === 'function') fn(performance.now());
      return id;
    },
    cancelAnimationFrame() {},
    getComputedStyle: () => ({ position: 'relative', overflowY: 'auto', overflowX: 'hidden', display: 'block', paddingLeft: '0px' }),
    addEventListener(type, fn, opts = {}) {
      if (opts?.signal?.aborted) return;
      const list = winListeners.get(type) || [];
      list.push(fn);
      winListeners.set(type, list);
      if (opts?.signal) {
        opts.signal.addEventListener('abort', () => win.removeEventListener(type, fn), { once: true });
      }
    },
    removeEventListener(type, fn) {
      const list = winListeners.get(type);
      if (!list) return;
      winListeners.set(type, list.filter((f) => f !== fn));
    },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    visualViewport: {
      width: 1366,
      height: 900,
      offsetTop: 0,
      addEventListener() {},
      removeEventListener() {},
    },
    localStorage: {
      _map: new Map(),
      getItem(k) { return this._map.has(k) ? this._map.get(k) : null; },
      setItem(k, v) { this._map.set(k, String(v)); },
      removeItem(k) { this._map.delete(k); },
    },
  };
  doc.defaultView = win;

  return { win, doc, observerTracker, MiniElement };
}

function makeBaseStatData() {
  return {
    世界: { 当前地点: '青云宗·问剑台', 当前时间: '天元历 3726年', 危机程度: '无' },
    主角: {
      姓名: '陆尘',
      性别: '男',
      年龄: 22,
      境界: '金丹期（DC:49）',
      灵根: '天品灵根',
      生命: 100,
      精血: 100,
      修为: 50,
      灵力: 100,
      储物袋: { 下品灵石: { 数量: 1200, 描述: '通用灵石' } },
      气运: {
        剑痴: { 品阶: '天品', 类型: '被动', 效果: '天生剑胎，剑意通神。', 使用状态: '常驻', 压制状态: '正常' },
      },
      功法: {},
      器物: {},
    },
    道侣: {},
    灵宠: {},
    人物: {
      灵汐: {
        性别: '女',
        头衔: '本命器灵',
        境界: '金丹期（DC:49）',
        好感: 65,
        关系阶段: '本命器灵',
        生命: 100,
        灵力: 100,
        修为: 0,
        道心: 90,
        性格: '护短',
        描述: '主角识海本命器灵灵汐',
      },
    },
    玉简: {},
    $器灵台词: ['主人，此地灵气甚佳。'],
  };
}

function installGlobalEnv(t, { win, doc }) {
  const prev = {
    window: globalThis.window,
    document: globalThis.document,
    ResizeObserver: globalThis.ResizeObserver,
    MutationObserver: globalThis.MutationObserver,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
    getComputedStyle: globalThis.getComputedStyle,
  };
  globalThis.window = win;
  globalThis.document = doc;
  globalThis.ResizeObserver = win.ResizeObserver;
  globalThis.MutationObserver = win.MutationObserver;
  globalThis.requestAnimationFrame = win.requestAnimationFrame;
  globalThis.cancelAnimationFrame = win.cancelAnimationFrame;
  globalThis.getComputedStyle = win.getComputedStyle;
  t.after(() => {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete globalThis[k];
      else globalThis[k] = v;
    }
  });
}

// ---------------------------------------------------------------------------
// Test 1: Pure-UI Settings Changes Skip HUD Rebuild; Real Data Changes Redraw
// ---------------------------------------------------------------------------

test('1. Pure-UI changes (theme / hudMaxWidthPx / extraApi.enabled) return redrawn=false & 0 widget unmounts; real stat/floor changes trigger redrawn=true', async (t) => {
  registry.clearL2Widgets();
  const env = createMiniEnv();
  installGlobalEnv(t, env);

  let mountCount = 0;
  let unmountCount = 0;
  const spyWidget = registry.registerL2Widget({
    id: 'perf-spy-user-widget',
    version: '1.0.0',
    title: '测速探针',
    side: 'user',
    matchFortunes: [],
    mount(rootEl) {
      mountCount += 1;
      rootEl.innerHTML = '<div class="spy-mounted">mounted</div>';
      return () => { unmountCount += 1; };
    },
    update() {},
  });

  const statData = makeBaseStatData();
  const settings = {
    enabled: true,
    minimized: false,
    theme: 'pine-gold',
    hudMaxWidthPx: 940,
    extraApi: { enabled: false, provider: 'openai', baseUrl: 'https://api.example/v1', apiKey: 'sk-test', model: 'gpt-4o-mini' },
  };
  let isLatestFloor = true;

  const adapter = {
    getSettings: () => settings,
    saveSettings: (patch) => Object.assign(settings, patch),
    getSnapshot: () => ({
      activeOnDaoyuan: true,
      statData,
      prevStatData: null,
      sidecarData: { 在场: { 灵汐: { 状态: '在场' } } },
      settings,
      floorId: 'floor-1',
      floorLabel: '#1 · 最新楼层',
      isLatestFloor,
      portraits: null,
      portraitRev: 0,
      chatId: 'perf-chat-1',
      swipeId: 0,
    }),
    getL2WidgetState: () => ({}),
    getL2WidgetStateRaw: () => ({}),
    setL2WidgetState: () => ({}),
    getExtraApiStatus: () => ({ state: 'idle' }),
    getOutputMode: () => (settings.extraApi.enabled ? 'extra-api' : 'main-chat'),
    onExtraApiStatusChange: () => () => {},
    onLazyWidgetHydrated: () => () => {},
    notifyHost: () => {},
  };

  const hud = createDaoyuanExtensionHud(adapter, { doc: env.doc, win: env.win });
  t.after(() => {
    hud.destroy();
    registry.clearL2Widgets();
  });

  const first = await hud.refresh(true);
  assert.equal(first.redrawn, true, 'initial refresh must redraw');
  const sr = hud.getShadowRoot();
  const initialWrap = sr.querySelector('.nyp-wrap');
  assert.ok(initialWrap, 'initial .nyp-wrap must exist');

  // Hydrate right L2 and switch to our spy widget tab so it mounts
  initialWrap.__nypOpenRightUser?.({ immediate: true });
  const spyTab = sr.querySelector(`[data-user-l2-tab="${spyWidget.id}"]`);
  assert.ok(spyTab, 'spy widget tab must exist in right L2');
  spyTab.click();
  assert.equal(mountCount, 1, 'spy widget must mount once');
  assert.equal(unmountCount, 0);

  // Pure-UI mutation A: switch theme
  settings.theme = 'crimson-lotus';
  const rTheme = await hud.refresh(false);
  assert.equal(rTheme.redrawn, false, 'theme change must NOT redraw ShadowRoot');
  assert.equal(sr.querySelector('.nyp-wrap'), initialWrap, 'wrap node identity must remain identical on theme change');
  assert.equal(unmountCount, 0, 'theme change must NOT unmount L2 widgets');

  // Pure-UI mutation B: adjust hudMaxWidthPx
  settings.hudMaxWidthPx = 1200;
  const rWidth = await hud.refresh(false);
  assert.equal(rWidth.redrawn, false, 'hudMaxWidthPx change must NOT redraw ShadowRoot');
  assert.equal(sr.querySelector('.nyp-wrap'), initialWrap);
  assert.equal(unmountCount, 0, 'hudMaxWidthPx change must NOT unmount L2 widgets');

  // Pure-UI mutation C: toggle extraApi.enabled (跟随主 AI <-> 独立副模型)
  settings.extraApi = { ...settings.extraApi, enabled: true };
  const rModeOn = await hud.refresh(false);
  assert.equal(rModeOn.redrawn, false, 'extraApi.enabled=true must NOT redraw ShadowRoot');
  assert.equal(sr.querySelector('.nyp-wrap'), initialWrap);
  assert.equal(unmountCount, 0);
  assert.equal(sr.querySelector('.nyp-output-mode-btn')?.getAttribute('data-output-mode'), 'extra-api');

  settings.extraApi = { ...settings.extraApi, enabled: false };
  const rModeOff = await hud.refresh(false);
  assert.equal(rModeOff.redrawn, false, 'extraApi.enabled=false must NOT redraw ShadowRoot');
  assert.equal(unmountCount, 0);
  assert.equal(sr.querySelector('.nyp-output-mode-btn')?.getAttribute('data-output-mode'), 'main-chat');

  // Counter-example 1: in-place mutation of fortune 品阶
  statData.主角.气运.剑痴.品阶 = '仙品';
  const rTier = await hud.refresh(false);
  assert.equal(rTier.redrawn, true, 'in-place fortune 品阶 change MUST trigger redraw');

  // Counter-example 2: in-place mutation of fortune 效果
  statData.主角.气运.剑痴.效果 = '天生剑胎，已悟无上剑道。';
  const rEff = await hud.refresh(false);
  assert.equal(rEff.redrawn, true, 'in-place fortune 效果 change MUST trigger redraw');

  // Counter-example 3: in-place mutation of hero.储物袋 灵石
  statData.主角.储物袋.下品灵石.数量 = 9999;
  const rBag = await hud.refresh(false);
  assert.equal(rBag.redrawn, true, 'in-place hero.储物袋 灵石 change MUST trigger redraw');

  // Counter-example 4: in-place mutation of statData.玉简
  statData.玉简.灵汐 = { 性别: '女', 境界: '金丹期（DC:49）', 关系: '本命器灵', 好感度: 80, 历史记录: {} };
  const rJade = await hud.refresh(false);
  assert.equal(rJade.redrawn, true, 'in-place statData.玉简 change MUST trigger redraw');

  // Counter-example 5: flip isLatestFloor
  isLatestFloor = false;
  const rFloor = await hud.refresh(false);
  assert.equal(rFloor.redrawn, true, 'isLatestFloor flip MUST trigger redraw');
});

// ---------------------------------------------------------------------------
// Test 2: W01 Yujian Sync & Lingxi 3-Form Switch Zero-Rebuild (>110ms window)
// ---------------------------------------------------------------------------

test('2. W01 「小手机玉简同步」(>110ms past 80ms refreshAll) has 0 W01 rebuilds & 0 HUD redraws; Lingxi 3-form switch keeps redrawn=false & syncs left portrait in-place', async (t) => {
  registry.clearL2Widgets();
  const env = createMiniEnv();
  installGlobalEnv(t, env);

  const stat = makeBaseStatData();
  stat.主角.气运.剑痴.压制状态 = '造化台借调';
  const floorVars = {
    stat_data: stat,
    [PARALLEL_LINGXI_KEY]: {
      schemaVersion: 1,
      actStage: 1,
      storyFlags: [],
      bond: 65,
      activeForm: 'qingling',
      unlockedForms: ['qingling', 'feiyan', 'taichu'],
      zaohuaEssence: 120,
      firstCondenseBonusClaimed: true,
      slots: {
        slot_1: { fortune: '剑痴', lv: 1 },
        slot_2: { fortune: null, lv: 0 },
        slot_3: { fortune: null, lv: 0 },
        slot_4: { fortune: null, lv: 0 },
        slot_5: { fortune: null, lv: 0 },
        slot_6: { fortune: null, lv: 0 },
      },
      fateLedger: { drawnRealms: [], smallPity: 0, bigPity: 0 },
      floorScene: { mood: '', form: '', line: '', whispers: [], appliedIngestIds: [] },
    },
    [PARALLEL_QIYUN_KEY]: {
      schemaVersion: 1,
      trackers: {},
      widgets: {},
      floorScene: { qiyunFx: [], charStates: [] },
    },
  };

  const chat = [
    { mes: '开局', swipe_id: 0, variables: [] },
    { mes: '正文第一回', swipe_id: 0, variables: [floorVars] },
  ];
  const stListeners = new Map();
  const stEventSource = {
    on(ev, fn) {
      const list = stListeners.get(ev) || [];
      list.push(fn);
      stListeners.set(ev, list);
    },
    off(ev, fn) {
      const list = stListeners.get(ev) || [];
      stListeners.set(ev, list.filter((f) => f !== fn));
    },
    emit(ev, ...args) {
      for (const fn of [...(stListeners.get(ev) || [])]) fn(...args);
    },
  };

  const stCtx = {
    chatId: 'w01-perf-chat',
    name2: '《道渊》v5.6',
    extensionSettings: {
      [EXT_SETTINGS_NAMESPACE]: {
        enabled: true,
        minimized: false,
        theme: 'pine-gold',
        userDefaultPortraits: {
          lingxiQingling: 'https://img.test/lingxi-qingling.webp',
          lingxiFeiyan: 'https://img.test/lingxi-feiyan.webp',
          lingxiTaichu: 'https://img.test/lingxi-taichu.webp',
        },
      },
    },
    chatMetadata: {},
    chat,
    eventSource: stEventSource,
    saveMetadata: async () => true,
    saveSettingsDebounced: () => {},
  };

  const mvuListeners = [];
  env.win.SillyTavern = { getContext: () => stCtx };
  env.win.Mvu = {
    events: { VARIABLE_UPDATE_ENDED: 'mvu:ended' },
    getMvuData: (scope) => chat[scope?.message_id ?? 1]?.variables?.[0],
    replaceMvuData: async (nextData, scope) => {
      const idx = scope?.message_id ?? 1;
      chat[idx].variables[0] = nextData;
      for (const fn of mvuListeners) fn();
      return true;
    },
  };
  env.win.TavernHelper = {
    getVariables: (scope) => chat[scope?.message_id ?? 1]?.variables?.[0] || {},
    replaceVariables: async (nextVars, scope) => {
      const idx = scope?.message_id ?? 1;
      chat[idx].variables[0] = nextVars;
      return true;
    },
    eventOn: (ev, fn) => {
      if (ev === 'mvu:ended') mvuListeners.push(fn);
    },
    eventRemoveListener: (ev, fn) => {
      if (ev === 'mvu:ended') {
        const i = mvuListeners.indexOf(fn);
        if (i >= 0) mvuListeners.splice(i, 1);
      }
    },
  };

  // Instrument W01 mount/unmount to count full-tree rebuilds
  let w01Mounts = 0;
  let w01Unmounts = 0;
  const wrappedW01 = {
    ...w01Widget,
    mount(rootEl, bridge, ctx) {
      w01Mounts += 1;
      const cleanup = w01Widget.mount(rootEl, bridge, ctx);
      return () => {
        w01Unmounts += 1;
        if (typeof cleanup === 'function') cleanup();
      };
    },
  };
  registry.registerL2Widget(wrappedW01);

  const adapter = createStHostAdapter({ win: env.win, lazyManifestOverride: [] });
  const hud = createDaoyuanExtensionHud(adapter, { doc: env.doc, win: env.win });

  // Wire the exact index.js 80ms refreshAll & onMvuEnded + onParallelStatePersisted loop
  let hudRedrawTrueCount = 0;
  let refreshTimer = null;
  const trackedRefresh = async (force = false) => {
    const res = await hud.refresh(force);
    if (res?.redrawn) hudRedrawTrueCount += 1;
    return res;
  };
  const scheduleRefreshAll80ms = () => {
    if (refreshTimer) clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      refreshTimer = null;
      void trackedRefresh(false);
    }, 80);
  };
  const onMvuEnded = () => {
    if (adapter.isReprocessingVariables?.()) return;
    if (adapter.isSelfMutatingMvu?.()) {
      if (adapter.isSilentSelfMutatingMvu?.()) return;
      scheduleRefreshAll80ms();
      return;
    }
    scheduleRefreshAll80ms();
  };
  mvuListeners.push(onMvuEnded);

  const offPortrait = adapter.onPortraitChange?.((_rev, reason) => {
    hud.handlePortraitUpdate?.(reason);
  });

  t.after(() => {
    if (refreshTimer) clearTimeout(refreshTimer);
    offPortrait?.();
    hud.destroy();
    adapter.destroy();
    registry.clearL2Widgets();
  });

  await hud.refresh(true);
  const sr = hud.getShadowRoot();
  const wrap = sr.querySelector('.nyp-wrap');
  // Hydrate BOTH left (for Lingxi portrait check) and right (for W01)
  wrap.__nypOpenLeftChar?.({ immediate: true });
  wrap.__nypOpenRightUser?.({ immediate: true });
  const w01Tab = sr.querySelector('[data-user-l2-tab="tianming-zaohua-tai"]');
  assert.ok(w01Tab, 'W01 tab must be rendered');
  w01Tab.click();
  assert.ok(w01Mounts >= 1, 'W01 should mount initially');

  // Switch W01 internal tab to scroll/companion panel if yujian button is inside it, or locate directly
  let yujianBtn = sr.querySelector('[data-tmzh-toggle-yujian]');
  if (!yujianBtn) {
    sr.querySelector('[data-tmzh-ztab="scroll"]')?.click();
    yujianBtn = sr.querySelector('[data-tmzh-toggle-yujian]');
  }
  assert.ok(yujianBtn, 'W01 「小手机玉简同步」 button must exist');

  // Reset counters before click
  hudRedrawTrueCount = 0;
  const mountsBeforeYujian = w01Mounts;
  const unmountsBeforeYujian = w01Unmounts;
  const wrapBefore = sr.querySelector('.nyp-wrap');

  // Click 1: 「小手机玉简同步」 (default ON -> OFF)
  yujianBtn.click();
  await new Promise((r) => setTimeout(r, 130)); // >110ms, strictly past 80ms refreshAll window

  assert.equal(w01Unmounts - unmountsBeforeYujian, 0, 'W01 must NOT unmount on yujian OFF toggle');
  assert.equal(w01Mounts - mountsBeforeYujian, 0, 'W01 must NOT re-mount/rebuild on yujian OFF toggle');
  assert.equal(yujianBtn.isConnected, true, 'yujianBtn DOM node must stay connected in-place');
  assert.equal(hudRedrawTrueCount, 0, 'Main HUD must have 0 redrawn=true across 80ms refreshAll window (OFF)');
  assert.equal(sr.querySelector('.nyp-wrap'), wrapBefore, 'Main HUD .nyp-wrap must not be rebuilt');
  assert.ok(
    chat[1].variables[0][PARALLEL_LINGXI_KEY].storyFlags.includes('yujian_sync_off'),
    'dy_lingxi.storyFlags must record yujian_sync_off'
  );

  // Click 2: 「小手机玉简同步」 (OFF -> ON, triggers both dy_lingxi patch & stat_data.玉简 MVU write!)
  yujianBtn.click();
  await new Promise((r) => setTimeout(r, 130)); // >110ms, strictly past 80ms refreshAll window

  assert.equal(w01Unmounts - unmountsBeforeYujian, 0, 'W01 must NOT unmount on yujian ON toggle');
  assert.equal(w01Mounts - mountsBeforeYujian, 0, 'W01 must NOT re-mount/rebuild on yujian ON toggle');
  assert.equal(yujianBtn.isConnected, true, 'yujianBtn DOM node must stay connected in-place');
  assert.equal(hudRedrawTrueCount, 0, 'Main HUD must have 0 redrawn=true across 80ms refreshAll window (ON + MVU write)');
  assert.equal(sr.querySelector('.nyp-wrap'), wrapBefore, 'Main HUD .nyp-wrap must not be rebuilt');
  assert.ok(chat[1].variables[0].stat_data.玉简?.灵汐, 'stat_data.玉简.灵汐 must actually be written on ON toggle');
  assert.ok(
    !chat[1].variables[0][PARALLEL_LINGXI_KEY].storyFlags.includes('yujian_sync_off'),
    'dy_lingxi.storyFlags must clear yujian_sync_off when toggled ON'
  );

  // Now test Lingxi 3-form switch -> feiyan (optimistic UI is 0ms; wait for background waitForMvuIdle & persistence to settle)
  const feiyanBtn = sr.querySelector('[data-tmzh-switch-form="feiyan"]');
  assert.ok(feiyanBtn, 'W01 feiyan form switch button must exist');
  hudRedrawTrueCount = 0;
  feiyanBtn.click();
  const waitDeadline = Date.now() + 2000;
  while (chat[1].variables[0][PARALLEL_LINGXI_KEY]?.activeForm !== 'feiyan' && Date.now() < waitDeadline) {
    await new Promise((r) => setTimeout(r, 30));
  }
  await new Promise((r) => setTimeout(r, 130)); // >110ms past 80ms refreshAll window

  assert.equal(hudRedrawTrueCount, 0, 'Lingxi 3-form switch must keep main HUD redrawn=false');
  assert.equal(sr.querySelector('.nyp-wrap'), wrapBefore, 'Lingxi 3-form switch must NOT rebuild main HUD');
  assert.equal(chat[1].variables[0][PARALLEL_LINGXI_KEY].activeForm, 'feiyan', 'dy_lingxi.activeForm must persist as feiyan');

  const lingxiImgs = sr.querySelectorAll('img[data-char-name="灵汐"]');
  assert.ok(lingxiImgs.length > 0, 'Left pane must contain Lingxi portrait <img>');
  assert.ok(
    lingxiImgs.some((img) => img.getAttribute('data-lingxi-form') === 'feiyan' && img.getAttribute('src') === 'https://img.test/lingxi-feiyan.webp'),
    'Left pane Lingxi portrait must sync in-place to feiyan form & URL'
  );
});

// ---------------------------------------------------------------------------
// Test 3: clearInactiveHud -> Re-Activate Same HUD Remounts Static Assets Style
// ---------------------------------------------------------------------------

test('3. clearInactiveHud clears ShadowRoot and re-activating the SAME HUD instance remounts <style data-nyp-static-assets="1">', async (t) => {
  registry.clearL2Widgets();
  const env = createMiniEnv();
  installGlobalEnv(t, env);

  const statData = makeBaseStatData();
  let activeOnDaoyuan = true;
  const settings = { enabled: true, minimized: false, theme: 'pine-gold' };
  const adapter = {
    getSettings: () => settings,
    getSnapshot: () => ({
      activeOnDaoyuan,
      statData,
      prevStatData: null,
      sidecarData: { 在场: {} },
      settings,
      floorId: 'floor-1',
      floorLabel: '#1',
      isLatestFloor: true,
      portraits: null,
      portraitRev: 0,
      chatId: 'static-style-chat',
      swipeId: 0,
    }),
    getL2WidgetState: () => ({}),
    getL2WidgetStateRaw: () => ({}),
    setL2WidgetState: () => ({}),
    getExtraApiStatus: () => ({ state: 'idle' }),
    onExtraApiStatusChange: () => () => {},
    onLazyWidgetHydrated: () => () => {},
    notifyHost: () => {},
  };

  const hud = createDaoyuanExtensionHud(adapter, { doc: env.doc, win: env.win });
  t.after(() => hud.destroy());

  await hud.refresh(true);
  const sr = hud.getShadowRoot();
  const style1 = sr.querySelector('style[data-nyp-static-assets="1"]');
  assert.ok(style1, 'initial mount must include <style data-nyp-static-assets="1">');
  assert.ok(style1.textContent.length > 1000, 'static assets style must contain static asset CSS');

  // Switch off Daoyuan -> triggers clearInactiveHud internally
  activeOnDaoyuan = false;
  await hud.refresh(false);
  assert.equal(sr.querySelector('style[data-nyp-static-assets="1"]'), null, 'inactive card must clear static assets style');
  assert.equal(sr.children.length, 0, 'ShadowRoot must be completely empty after clearInactiveHud');

  // Also test direct clearInactiveHud call + re-activation
  activeOnDaoyuan = true;
  const reactivated = await hud.refresh(false);
  assert.equal(reactivated.redrawn, true, 're-activating after clearInactiveHud must redraw');
  const style2 = sr.querySelector('style[data-nyp-static-assets="1"]');
  assert.ok(style2, 're-activating same HUD instance MUST remount <style data-nyp-static-assets="1">');
  assert.ok(style2.textContent.length > 1000);

  // Direct explicit clearInactiveHud + immediate refresh(false)
  clearInactiveHud(sr, () => hud.closeDrawer(), () => {});
  assert.equal(sr.querySelector('style[data-nyp-static-assets="1"]'), null);
  await hud.refresh(false);
  assert.ok(
    sr.querySelector('style[data-nyp-static-assets="1"]'),
    'explicit clearInactiveHud followed by refresh(false) MUST remount <style data-nyp-static-assets="1">'
  );
});

// ---------------------------------------------------------------------------
// Test 4: readParallelFloorState Cache Returns Strict-ESM Mutable Clones Without Pollution
// ---------------------------------------------------------------------------

test('4. readParallelFloorState cache returns mutable objects in strict ESM (zero TypeError) and stays unpolluted on next read', () => {
  const floorVars = {
    [PARALLEL_LINGXI_KEY]: {
      schemaVersion: 1,
      actStage: 2,
      storyFlags: ['initial_flag'],
      bond: 50,
      activeForm: 'qingling',
      unlockedForms: ['qingling', 'feiyan'],
      zaohuaEssence: 100,
      firstCondenseBonusClaimed: true,
      slots: {
        slot_1: { fortune: '剑痴', lv: 1 },
        slot_2: { fortune: null, lv: 0 },
        slot_3: { fortune: null, lv: 0 },
        slot_4: { fortune: null, lv: 0 },
        slot_5: { fortune: null, lv: 0 },
        slot_6: { fortune: null, lv: 0 },
      },
      fateLedger: { drawnRealms: ['炼气'], smallPity: 1, bigPity: 1 },
      floorScene: { mood: '平静', form: 'qingling', line: '你好', whispers: [{ id: 'w1', text: 'hi' }], appliedIngestIds: ['ing1'] },
    },
    [PARALLEL_QIYUN_KEY]: {
      schemaVersion: 1,
      trackers: { sword: 1 },
      widgets: { existing: { ok: true } },
      floorScene: { qiyunFx: [{ name: '剑痴', text: '斩' }], charStates: [] },
    },
  };
  const chat = [{ mes: 'f0', swipe_id: 0, variables: [floorVars] }];
  const readArgs = { chat, targetFloorIdx: 0, swipeId: 0 };

  // Warm cache
  const first = readParallelFloorState(readArgs);
  assert.equal(first.lingxi.activeForm, 'qingling');
  assert.equal(first.qiyun.widgets.foo, undefined);

  // Read cached copy and mutate in-place under strict ESM (must throw ZERO TypeError)
  const cachedCopy = readParallelFloorState(readArgs);
  assert.doesNotThrow(() => {
    cachedCopy.lingxi.activeForm = 'feiyan';
    cachedCopy.lingxi.storyFlags.push('mutated_flag');
    cachedCopy.lingxi.slots.slot_1.fortune = '篡改气运';
    cachedCopy.lingxi.fateLedger.drawnRealms.push('渡劫');
    cachedCopy.lingxi.floorScene.whispers[0].text = '污染';
    cachedCopy.qiyun.widgets.foo = { a: 1 };
    cachedCopy.qiyun.trackers.sword = 999;
  });
  assert.equal(cachedCopy.lingxi.activeForm, 'feiyan');
  assert.deepEqual(cachedCopy.qiyun.widgets.foo, { a: 1 });

  // Next cached read MUST be completely isolated from the mutations above
  const cleanNext = readParallelFloorState(readArgs);
  assert.equal(cleanNext.lingxi.activeForm, 'qingling', 'cached activeForm must NOT be polluted');
  assert.deepEqual(cleanNext.lingxi.storyFlags, ['initial_flag'], 'cached storyFlags must NOT be polluted');
  assert.equal(cleanNext.lingxi.slots.slot_1.fortune, '剑痴', 'cached slots must NOT be polluted');
  assert.deepEqual(cleanNext.lingxi.fateLedger.drawnRealms, ['炼气'], 'cached fateLedger must NOT be polluted');
  assert.equal(cleanNext.lingxi.floorScene.whispers[0].text, 'hi', 'cached whispers must NOT be polluted');
  assert.equal(cleanNext.qiyun.widgets.foo, undefined, 'cached qiyun.widgets must NOT be polluted');
  assert.equal(cleanNext.qiyun.trackers.sword, 1, 'cached qiyun.trackers must NOT be polluted');
});

// ---------------------------------------------------------------------------
// Test 5: getSettings() Cache + In-Place/saveSettings Invalidation & Cross-Frame Probe Invalidation
// ---------------------------------------------------------------------------

test('5a. getSettings() hits cache on repeated reads and returns fresh value on 1st read after in-place mutation or saveSettings()', (t) => {
  // Unit-verify cache hit count directly via createSettingsCache
  let computeCount = 0;
  const settingsCache = createSettingsCache({
    namespace: EXT_SETTINGS_NAMESPACE,
    computeNormalized: (root) => {
      computeCount += 1;
      const raw = root?.[EXT_SETTINGS_NAMESPACE] || {};
      return { theme: raw.theme || 'pine-gold', hudMaxWidthPx: raw.hudMaxWidthPx || 940 };
    },
  });
  const extRoot = { [EXT_SETTINGS_NAMESPACE]: { theme: 'pine-gold', hudMaxWidthPx: 940 } };
  const s1 = settingsCache.get(extRoot);
  const s2 = settingsCache.get(extRoot);
  assert.equal(computeCount, 1, 'repeated get() without mutation must hit cache');
  assert.equal(s1.theme, 'pine-gold');
  assert.equal(s2.theme, 'pine-gold');

  // In-place mutation without bumping rev MUST invalidate immediately on 1st read
  extRoot[EXT_SETTINGS_NAMESPACE].theme = 'crimson-lotus';
  const s3 = settingsCache.get(extRoot);
  assert.equal(computeCount, 2, 'in-place theme mutation must miss cache on 1st read');
  assert.equal(s3.theme, 'crimson-lotus');

  // Integration check on real createStHostAdapter
  const ctx = {
    chatId: 'settings-cache-chat',
    name2: '《道渊》v5.6',
    extensionSettings: {
      [EXT_SETTINGS_NAMESPACE]: { theme: 'pine-gold', hudMaxWidthPx: 940 },
    },
    chatMetadata: {},
    chat: [],
    saveSettingsDebounced: () => {},
  };
  const win = { SillyTavern: { getContext: () => ctx } };
  const adapter = createStHostAdapter({ win, lazyManifestOverride: [] });
  t.after(() => adapter.destroy());

  assert.equal(adapter.getSettings().theme, 'pine-gold');
  assert.equal(adapter.getSettings().theme, 'pine-gold');

  // In-place mutation of extensionSettings[NS].theme
  ctx.extensionSettings[EXT_SETTINGS_NAMESPACE].theme = 'crimson-lotus';
  assert.equal(adapter.getSettings().theme, 'crimson-lotus', '1st read after in-place mutation must see crimson-lotus');

  // saveSettings() via onUpdateSettings() mutation
  adapter.onUpdateSettings({ theme: 'jade-celestial', hudMaxWidthPx: 1400 });
  const afterSave = adapter.getSettings();
  assert.equal(afterSave.theme, 'jade-celestial', '1st read after saveSettings must see jade-celestial');
  assert.equal(afterSave.hudMaxWidthPx, 1400, '1st read after saveSettings must see hudMaxWidthPx=1400');
});

test('5b. Cross-frame probe cache hits when frames stay live, and re-probes immediately on iframe disconnect or contentWindow change', () => {
  invalidateCrossFrameProbeCache();
  const mvu1 = { id: 'mvu-1', getMvuData: () => null };
  const mvu2 = { id: 'mvu-2', getMvuData: () => null };
  const mvu3 = { id: 'mvu-3', getMvuData: () => null };

  const childWin1 = { Mvu: mvu1, TavernHelper: null, document: { querySelectorAll: () => [] }, frames: [] };
  const childWin2 = { Mvu: mvu2, TavernHelper: null, document: { querySelectorAll: () => [] }, frames: [] };
  const childWin3 = { Mvu: mvu3, TavernHelper: null, document: { querySelectorAll: () => [] }, frames: [] };

  const iframeEl = { isConnected: true, contentWindow: childWin1 };
  let liveIframes = [iframeEl];
  let qsaCalls = 0;

  const hostWin = {
    Mvu: null,
    TavernHelper: null,
    frames: [],
    document: {
      getElementsByTagName: (tag) => (tag === 'iframe' ? liveIframes : []),
      querySelectorAll: (sel) => {
        if (sel === 'iframe') qsaCalls += 1;
        return sel === 'iframe' ? liveIframes : [];
      },
    },
  };

  // 1st probe scans DOM; 2nd probe hits cache (qsaCalls unchanged, same object)
  const p1 = resolveCrossFrameMvuAndTavernHelper(hostWin);
  assert.equal(p1.primaryMvu, mvu1);
  assert.equal(qsaCalls, 1);

  const p2 = resolveCrossFrameMvuAndTavernHelper(hostWin);
  assert.equal(p2, p1, '2nd consecutive probe within TTL with live iframe must hit cache');
  assert.equal(qsaCalls, 1, 'cache hit must skip querySelectorAll("iframe")');

  // Disconnect iframe (even keeping array length same first to test el.isConnected check!)
  iframeEl.isConnected = false;
  liveIframes = [];
  const p3 = resolveCrossFrameMvuAndTavernHelper(hostWin);
  assert.notEqual(p3, p1, 'disconnected iframe must invalidate cache on 1st read');
  assert.equal(p3.primaryMvu, null);
  assert.equal(qsaCalls, 2);

  // Reconnect with childWin2, warm cache, then swap contentWindow -> childWin3 (same iframe element & count!)
  iframeEl.isConnected = true;
  iframeEl.contentWindow = childWin2;
  liveIframes = [iframeEl];
  const p4 = resolveCrossFrameMvuAndTavernHelper(hostWin);
  assert.equal(p4.primaryMvu, mvu2);
  assert.equal(qsaCalls, 3);

  iframeEl.contentWindow = childWin3;
  const p5 = resolveCrossFrameMvuAndTavernHelper(hostWin);
  assert.notEqual(p5, p4, 'iframe.contentWindow change must invalidate cache on 1st read');
  assert.equal(p5.primaryMvu, mvu3, '1st read after contentWindow swap must pick up new Mvu');
  assert.equal(qsaCalls, 4);
});

// ---------------------------------------------------------------------------
// Test 6: settingsHubPopover ResizeObserver.disconnect Zero-Leak Lifecycle
// ---------------------------------------------------------------------------

test('6. settingsHubPopover synchronously disconnects ResizeObserver across open -> force refresh -> close & hud.destroy()', async (t) => {
  registry.clearL2Widgets();
  const env = createMiniEnv();
  installGlobalEnv(t, env);

  const statData = makeBaseStatData();
  const settings = { enabled: true, minimized: false, theme: 'pine-gold', hudMaxWidthPx: 940 };
  const adapter = {
    getSettings: () => settings,
    saveSettings: (patch) => Object.assign(settings, patch),
    getSnapshot: () => ({
      activeOnDaoyuan: true,
      statData,
      prevStatData: null,
      sidecarData: { 在场: {} },
      settings,
      floorId: 'floor-1',
      floorLabel: '#1',
      isLatestFloor: true,
      portraits: null,
      portraitRev: 0,
      chatId: 'ro-leak-chat',
      swipeId: 0,
    }),
    getL2WidgetState: () => ({}),
    getL2WidgetStateRaw: () => ({}),
    setL2WidgetState: () => ({}),
    getExtraApiStatus: () => ({ state: 'idle' }),
    onExtraApiStatusChange: () => () => {},
    onLazyWidgetHydrated: () => () => {},
    notifyHost: () => {},
  };

  const hud = createDaoyuanExtensionHud(adapter, { doc: env.doc, win: env.win });
  t.after(() => hud.destroy());

  await hud.refresh(true);
  const sr = hud.getShadowRoot();
  const shell = sr.querySelector('.nyp-hud-shell');
  const wrap = sr.querySelector('.nyp-wrap');
  assert.ok(shell && wrap);

  const activeBeforePopover = env.observerTracker.active.size;

  // Open settingsHubPopover
  const handle1 = openSettingsHubPopover({
    shell,
    wrap,
    snap: adapter.getSnapshot(),
    hostAdapter: adapter,
    refresh: hud.refresh,
    initialTab: 'ui',
  });
  assert.ok(handle1?.el, 'settingsHubPopover must mount');
  assert.equal(typeof handle1.el.__nypShubCleanup, 'function', 'mask must expose synchronous __nypShubCleanup');
  assert.equal(env.observerTracker.active.size, activeBeforePopover + 1, 'opening popover must register 1 active ResizeObserver');

  // Force HUD redraw while popover is open: popover must stay alive on persistent shell & NOT leak observers
  const forced = await hud.refresh(true);
  assert.equal(forced.redrawn, true);
  assert.equal(
    sr.querySelectorAll('.nyp-hud-shell').length,
    1,
    'persistent .nyp-hud-shell must NEVER duplicate inside ShadowRoot on forced refresh'
  );
  assert.ok(sr.querySelector('.nyp-shub-mask[data-nyp-settings-hub-root="1"]'), 'popover must survive forced HUD refresh');
  assert.equal(
    env.observerTracker.active.size,
    activeBeforePopover + 1,
    'forced HUD refresh while popover open must NOT leak extra ResizeObservers'
  );

  // Close popover -> ResizeObserver.disconnect must execute synchronously
  const disconnectsBeforeClose = env.observerTracker.disconnectCalls;
  closeSettingsHubPopover(sr.querySelector('.nyp-hud-shell'));
  assert.equal(
    env.observerTracker.disconnectCalls,
    disconnectsBeforeClose + 1,
    'closing popover must synchronously call ResizeObserver.disconnect()'
  );
  assert.equal(
    env.observerTracker.active.size,
    activeBeforePopover,
    'active ResizeObserver count must return to baseline immediately after close'
  );

  // Re-open popover, then call hud.destroy() directly while open -> ZERO active ResizeObservers remaining!
  const handle2 = openSettingsHubPopover({
    shell: sr.querySelector('.nyp-hud-shell'),
    wrap: sr.querySelector('.nyp-wrap'),
    snap: adapter.getSnapshot(),
    hostAdapter: adapter,
    refresh: hud.refresh,
    initialTab: 'api',
  });
  assert.ok(handle2?.el);
  assert.equal(env.observerTracker.active.size, activeBeforePopover + 1);

  hud.destroy();
  assert.equal(
    env.observerTracker.active.size,
    0,
    'hud.destroy() with open settingsHubPopover must synchronously disconnect 100% of ResizeObservers (0 leaks)'
  );
});

// ---------------------------------------------------------------------------
// Test 7: Real-ST Host (globalThis.SillyTavern.getContext) W01 Slot Enhance (+0 -> +1)
//         & Cross-Slot Move (slot_1 -> slot_2) Immediate In-Place Update Without HUD Rebuild
// ---------------------------------------------------------------------------

test('7. Real-ST host W01 slot enhance (+0 -> +1) & cross-slot move (slot_1 -> slot_2) update DOM immediately without main HUD rebuild', async (t) => {
  registry.clearL2Widgets();
  const env = createMiniEnv();
  installGlobalEnv(t, env);

  const stat = makeBaseStatData();
  // Use canonical v5.6 4-key 气运 (no extra 品阶 key) + real-ST plot-owned higher realm (DC:49 > array DC)
  // so BOTH slot enhance (+0 -> +1) and cross-slot move (slot_1 -> slot_2) produce ZERO stat_data signature diff!
  delete stat.主角.气运.剑痴.品阶;
  stat.主角.气运.剑痴.压制状态 = '造化台借调';
  stat.人物.灵汐.描述 = '与陆尘于青云宗问剑台共鸣显化的识海器灵';
  stat.玉简.灵汐 = {
    性别: '女',
    境界: '金丹期（DC:49）',
    关系: '本命器灵',
    好感度: 65,
    历史记录: {},
  };

  const floorVars = {
    stat_data: stat,
    [PARALLEL_LINGXI_KEY]: {
      schemaVersion: 1,
      actStage: 1,
      storyFlags: [],
      bond: 65,
      activeForm: 'qingling',
      unlockedForms: ['qingling', 'feiyan', 'taichu'],
      zaohuaEssence: 120,
      firstCondenseBonusClaimed: true,
      slots: {
        slot_1: { fortune: '剑痴', lv: 0 },
        slot_2: { fortune: null, lv: 0 },
        slot_3: { fortune: null, lv: 0 },
        slot_4: { fortune: null, lv: 0 },
        slot_5: { fortune: null, lv: 0 },
        slot_6: { fortune: null, lv: 0 },
      },
      fateLedger: { drawnRealms: [], smallPity: 0, bigPity: 0 },
      floorScene: { mood: '', form: '', line: '', whispers: [], appliedIngestIds: [] },
    },
    [PARALLEL_QIYUN_KEY]: {
      schemaVersion: 1,
      trackers: {},
      widgets: {},
      floorScene: { qiyunFx: [], charStates: [] },
    },
  };

  const chat = [
    { mes: '开局', swipe_id: 0, variables: [] },
    { mes: '正文第一回', swipe_id: 0, variables: [floorVars] },
  ];
  const stListeners = new Map();
  const stEventSource = {
    on(ev, fn) {
      const list = stListeners.get(ev) || [];
      list.push(fn);
      stListeners.set(ev, list);
    },
    off(ev, fn) {
      const list = stListeners.get(ev) || [];
      stListeners.set(ev, list.filter((f) => f !== fn));
    },
    emit(ev, ...args) {
      for (const fn of [...(stListeners.get(ev) || [])]) fn(...args);
    },
  };

  const stCtx = {
    chatId: 'w01-real-st-enhance-chat',
    name2: '《道渊》v5.6',
    extensionSettings: {
      [EXT_SETTINGS_NAMESPACE]: {
        enabled: true,
        minimized: false,
        theme: 'pine-gold',
        portraitAutoSniff: false,
      },
    },
    chatMetadata: {},
    chat,
    eventSource: stEventSource,
    saveMetadata: async () => true,
    saveSettingsDebounced: () => {},
  };

  const mvuListeners = [];
  env.win.SillyTavern = { getContext: () => stCtx };
  // CRITICAL: Expose globalThis.SillyTavern.getContext so isRealSillyTavernHost() === true inside W01!
  const prevGlobalST = globalThis.SillyTavern;
  globalThis.SillyTavern = env.win.SillyTavern;
  const prevFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false, status: 404, json: async () => ({}), text: async () => '' });

  env.win.Mvu = {
    events: { VARIABLE_UPDATE_ENDED: 'mvu:ended' },
    getMvuData: (scope) => chat[scope?.message_id ?? 1]?.variables?.[0],
    replaceMvuData: async (nextData, scope) => {
      const idx = scope?.message_id ?? 1;
      chat[idx].variables[0] = nextData;
      for (const fn of mvuListeners) fn();
      return true;
    },
  };
  env.win.TavernHelper = {
    getVariables: (scope) => chat[scope?.message_id ?? 1]?.variables?.[0] || {},
    replaceVariables: async (nextVars, scope) => {
      const idx = scope?.message_id ?? 1;
      chat[idx].variables[0] = nextVars;
      return true;
    },
    eventOn: (ev, fn) => {
      if (ev === 'mvu:ended') mvuListeners.push(fn);
    },
    eventRemoveListener: (ev, fn) => {
      if (ev === 'mvu:ended') {
        const i = mvuListeners.indexOf(fn);
        if (i >= 0) mvuListeners.splice(i, 1);
      }
    },
  };

  registry.registerL2Widget(w01Widget);
  const adapter = createStHostAdapter({ win: env.win, lazyManifestOverride: [] });
  const hud = createDaoyuanExtensionHud(adapter, { doc: env.doc, win: env.win });

  let hudRedrawTrueCount = 0;
  let pendingPassiveL2Refresh = false;
  let refreshTimer = null;
  const origHudRefresh = hud.refresh.bind(hud);
  hud.refresh = async (force = false) => {
    const res = await origHudRefresh(force);
    if (res?.redrawn) hudRedrawTrueCount += 1;
    return res;
  };
  const scheduleRefreshAll80ms = () => {
    if (refreshTimer) clearTimeout(refreshTimer);
    refreshTimer = setTimeout(async () => {
      refreshTimer = null;
      const { redrawn = false } = (await hud.refresh(false)) || {};
      if (redrawn) {
        pendingPassiveL2Refresh = false;
      } else if (pendingPassiveL2Refresh) {
        pendingPassiveL2Refresh = false;
        hud.refreshAllMountedL2Widgets?.();
      }
    }, 80);
  };
  const onMvuEnded = () => {
    if (adapter.isReprocessingVariables?.()) return;
    if (adapter.isSelfMutatingMvu?.()) {
      if (adapter.isSilentSelfMutatingMvu?.()) return;
      pendingPassiveL2Refresh = true;
      scheduleRefreshAll80ms();
      return;
    }
    pendingPassiveL2Refresh = true;
    scheduleRefreshAll80ms();
  };
  mvuListeners.push(onMvuEnded);

  t.after(() => {
    if (refreshTimer) clearTimeout(refreshTimer);
    if (prevFetch === undefined) delete globalThis.fetch;
    else globalThis.fetch = prevFetch;
    if (prevGlobalST === undefined) delete globalThis.SillyTavern;
    else globalThis.SillyTavern = prevGlobalST;
    hud.destroy();
    adapter.destroy();
    registry.clearL2Widgets();
  });

  await hud.refresh(true);
  const sr = hud.getShadowRoot();
  const wrapBefore = sr.querySelector('.nyp-wrap');
  wrapBefore.__nypOpenRightUser?.({ immediate: true });
  sr.querySelector('[data-user-l2-tab="tianming-zaohua-tai"]')?.click();
  assert.equal(
    sr.querySelector('[data-slot="slot_1"] .dyw-tmzh-slot-fortune')?.textContent,
    '剑痴',
    'slot_1 must hold 剑痴 before enhance test'
  );
  assert.equal(
    sr.querySelector('[data-slot="slot_1"] .dyw-tmzh-slot-lv')?.textContent,
    '+0',
    'initial slot_1 enhance level must be +0'
  );

  // Step A: Slot enhance +0 -> +1 on real ST host (stat_data signature does NOT change -> redrawn === false!)
  hudRedrawTrueCount = 0;
  const enhanceBtn0 = sr.querySelector('[data-tmzh-enhance="slot_1"]');
  assert.ok(enhanceBtn0, 'slot_1 enhance button must exist');
  enhanceBtn0.click();

  const confirmBtn1 = sr.querySelector('.nyp-widget-submodal-mask [data-tmzh-confirm]');
  assert.ok(confirmBtn1, 'confirm submodal must open on real ST host');
  await confirmBtn1.onclick();

  // Inspect IMMEDIATELY (0ms, before 80ms refreshAll debounce fires!)
  assert.equal(
    sr.querySelector('[data-slot="slot_1"] .dyw-tmzh-slot-lv')?.textContent,
    '+1',
    'real-ST W01 slot_1 level must update to +1 immediately after confirm without waiting 80ms'
  );
  const enhanceBtn1 = sr.querySelector('[data-tmzh-enhance="slot_1"]');
  assert.ok(enhanceBtn1, 'slot_1 enhance button must remain present after +0 -> +1');
  assert.equal(enhanceBtn1.disabled, false, 'slot_1 enhance button must NOT stay stuck disabled');
  assert.ok(
    String(enhanceBtn1.textContent || '').includes('温养+2'),
    'slot_1 enhance button label must advance to 温养+2'
  );
  assert.equal(hudRedrawTrueCount, 0, 'slot enhance +0 -> +1 must NOT trigger main HUD rebuild');
  assert.equal(sr.querySelector('.nyp-wrap') === wrapBefore, true, '.nyp-wrap must remain the exact same DOM node');

  // Wait past 80ms refreshAll window to ensure no delayed HUD rebuild or state rollback
  await new Promise((r) => setTimeout(r, 110));
  assert.equal(hudRedrawTrueCount, 0, 'main HUD must still have 0 full redraws past 80ms window');
  assert.equal(
    sr.querySelector('[data-slot="slot_1"] .dyw-tmzh-slot-lv')?.textContent,
    '+1',
    'slot_1 +1 must persist cleanly past 80ms passive refresh'
  );

  // Step B: Cross-slot move of already-seconded fortune (剑痴: slot_1 -> slot_2) on real ST host
  sr.querySelector('[data-select-slot="slot_2"]')?.click();
  const equipSlot2Btn = sr.querySelector('[data-tmzh-equip="slot_2"]');
  assert.ok(equipSlot2Btn, 'slot_2 equip button must exist');
  equipSlot2Btn.click();

  const pickJianchiBtn = sr.querySelector('.nyp-widget-submodal-mask [data-tmzh-pick="剑痴"]');
  assert.ok(pickJianchiBtn, 'picker modal must offer already-seconded 剑痴 for cross-slot move');
  pickJianchiBtn.click();

  const confirmMoveBtn = sr.querySelector('.nyp-widget-submodal-mask [data-tmzh-confirm]');
  assert.ok(confirmMoveBtn, 'cross-slot move confirm button must render');
  await confirmMoveBtn.onclick();

  assert.equal(
    sr.querySelector('[data-slot="slot_1"] .dyw-tmzh-slot-fortune')?.textContent,
    '虚位以待',
    'slot_1 must immediately vacate to 虚位以待 on real ST host'
  );
  assert.equal(
    sr.querySelector('[data-slot="slot_1"] .dyw-tmzh-slot-lv')?.textContent,
    '+1',
    'vacated slot_1 must retain its +1 enhance level'
  );
  assert.equal(
    sr.querySelector('[data-slot="slot_2"] .dyw-tmzh-slot-fortune')?.textContent,
    '剑痴',
    'slot_2 must immediately display moved fortune 剑痴 on real ST host'
  );
  assert.equal(hudRedrawTrueCount, 0, 'cross-slot fortune move must NOT rebuild main HUD');
  assert.equal(sr.querySelector('.nyp-wrap') === wrapBefore, true, '.nyp-wrap must remain unchanged after cross-slot move');
});

// ---------------------------------------------------------------------------
// Test 8: Mobile Settings Hub Container-Relative Height & Narrow/Micro-Narrow Layout
// ---------------------------------------------------------------------------

test('8. Mobile settingsHubPopover uses container-relative 100% height (no 94vh/88vh clipping) and separates 338px mobile vs 255px micro-narrow', (t) => {
  const css = buildSettingsHubCss();
  assert.ok(
    css.includes('max-height: min(100%, 840px)'),
    'dialog base CSS must clamp max-height to container 100% (preventing floating drawer transform clipping)'
  );
  assert.ok(
    !css.includes('max-height: 94vh') && !css.includes('max-height: min(88vh'),
    'dialog CSS must NOT use viewport vh caps that overflow #nyp-mvu-floating-drawer'
  );
  assert.ok(
    !css.includes('scrollbar-width: thin'),
    'dialog CSS must respect Stage 3 redline (no scrollbar-width: thin)'
  );

  const env = createMiniEnv();
  installGlobalEnv(t, env);

  let simulatedWidth = 338; // 360px phone * 94vw drawer = 338px
  env.win.innerWidth = simulatedWidth;
  const origCreate = env.doc.createElement.bind(env.doc);
  env.doc.createElement = (tag) => {
    const el = origCreate(tag);
    el.clientWidth = simulatedWidth;
    return el;
  };

  const shell = env.doc.createElement('div');
  shell.className = 'nyp-hud-shell is-mobile-shell';
  const wrap = env.doc.createElement('div');
  wrap.className = 'nyp-wrap is-mobile-mode is-ultra-narrow';
  shell.appendChild(wrap);
  env.doc.body.appendChild(shell);

  const settings = { enabled: true, theme: 'pine-gold' };
  const dummyAdapter = {
    getSettings: () => settings,
    getSnapshot: () => ({ activeOnDaoyuan: true, settings, statData: makeBaseStatData() }),
  };

  // Case A: Standard 360px mobile phone (drawer = 338px) -> mobile + ultra-narrow, NOT micro-narrow (3 sub-tabs stay 1 row)
  const hPhone = openSettingsHubPopover({
    shell,
    wrap,
    snap: dummyAdapter.getSnapshot(),
    hostAdapter: dummyAdapter,
    refresh: () => {},
    initialTab: 'api',
  });
  assert.ok(hPhone?.el);
  assert.equal(hPhone.el.classList.contains('is-mobile-mode'), true, '338px drawer must activate is-mobile-mode');
  assert.equal(hPhone.el.classList.contains('is-micro-narrow'), false, '338px phone drawer must NOT stack sub-tabs via is-micro-narrow');
  closeSettingsHubPopover(shell);

  // Case B: Extreme 255px narrow sidebar -> activates is-micro-narrow fallback
  simulatedWidth = 255;
  env.win.innerWidth = 255;
  shell.clientWidth = 255;
  wrap.clientWidth = 255;
  const hMicro = openSettingsHubPopover({
    shell,
    wrap,
    snap: dummyAdapter.getSnapshot(),
    hostAdapter: dummyAdapter,
    refresh: () => {},
    initialTab: 'api',
  });
  assert.ok(hMicro?.el);
  assert.equal(hMicro.el.classList.contains('is-mobile-mode'), true);
  assert.equal(hMicro.el.classList.contains('is-micro-narrow'), true, '255px micro-narrow container must activate is-micro-narrow');
  closeSettingsHubPopover(shell);
});

