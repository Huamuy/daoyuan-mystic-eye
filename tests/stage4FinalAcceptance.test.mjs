/**
 * Stage 4 Final Acceptance & Counter-Example Security Gate
 *
 * Covers:
 * 1. Zero-import & physical deletion verification for the 6 retired 1C heavy-ledger files,
 *    plus multi-chat session switch isolation via l2HostStoreCoordinator & tauriChat.
 * 2. All 4 L2 Widgets static redline audit (0 external imports, 0 <select>, 0 bare @media,
 *    0 font-size < 12px, 0 scrollbar-width: thin, 0 empty catch {}, 0 #send_textarea writes).
 * 3. Counter-example XSS injection across all 4 mounted L2 widgets' DOM.
 * 4. l2Access privacy gating across daoqu-yudie, feiyin-lingqi, and xiuzhen-chat-group
 *    (spirit pets, unknown identity, unauthorized male-on-male completely hidden, zero residue).
 * 5. dy_qiyun.widgets parallel floor persistence, blank-floor upward inheritance,
 *    and floor delete / Swipe rollback.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  registerHostAdapterCapabilities,
  destroyHostAdapterCapabilities,
  bindSessionToHost,
  bindStatDataToHost,
  isHostDestroyedForStore,
} from '../modules/l2HostStoreCoordinator.js';
import { currentNativeChat } from '../modules/tauriChat.js';
import { createStHostAdapter } from '../core/stHostAdapter.js';
import {
  PARALLEL_QIYUN_KEY,
  createDefaultQiyunState,
  conformQiyunState,
  readParallelFloorState,
  applyGentlePatch,
  writeParallelFloorStateSerialized,
} from '../core/parallelFloorStore.js';
import { allowsRestricted, projectFortuneAccess } from '../modules/l2Access.js';
import { FORTUNE_ROUTES as ROUTES } from '../modules/fortuneRoutes.js';
import { createFortuneSession, eligibleTargets } from '../modules/fortuneSession.js';
import {
  clearL2Widgets,
  registerL2Widget,
  createL2WidgetBridge,
  resolveWidgetAccess,
  invalidateFortuneActions,
} from '../modules/l2WidgetRegistry.js';

import w01Lingxi from '../modules/l2Widgets/tianming-zaohua-tai.js';
import w02ChatGroup from '../modules/l2Widgets/xiuzhen-chat-group.js';
import w03Daoqu from '../modules/l2Widgets/daoqu-yudie.js';
import w04Feiyin from '../modules/l2Widgets/feiyin-lingqi.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

const OBSOLETE_1C_FILES = [
  'modules/l2ActionLedger.js',
  'modules/l2StatePersistence.js',
  'modules/l2FloorRollback.js',
  'modules/l2ReplyValidator.js',
  'modules/l2ReplyCommitCoordinator.js',
  'modules/l2ActionBar.js',
];

const OBSOLETE_1C_BASENAMES = OBSOLETE_1C_FILES.map((p) => path.basename(p));

const ALL_4_WIDGET_FILES = [
  'modules/l2Widgets/tianming-zaohua-tai.js',
  'modules/l2Widgets/xiuzhen-chat-group.js',
  'modules/l2Widgets/daoqu-yudie.js',
  'modules/l2Widgets/feiyin-lingqi.js',
];

function readRepoFile(relPath) {
  return readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
}

// ---------------------------------------------------------------------------
// Static Scanners (with Counter-Example Self-Tests)
// ---------------------------------------------------------------------------

function stripCommentsForScan(src) {
  return String(src || '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:\\])\/\/[^\n]*/g, '$1');
}

export function scanExternalImport(src) {
  const cleaned = stripCommentsForScan(src);
  const hits = [];
  const staticRe = /(?:^|[\n;])\s*import\s+(?:[\s\S]*?\s+from\s+)?['"][^'"]+['"]/g;
  let m;
  while ((m = staticRe.exec(cleaned)) !== null) {
    hits.push(m[0].trim());
  }
  const dynRe = /\bimport\s*\(/g;
  while ((m = dynRe.exec(cleaned)) !== null) {
    hits.push(m[0]);
  }
  return hits;
}

export function scanObsolete1CImport(src) {
  const cleaned = stripCommentsForScan(src);
  const namesPattern = OBSOLETE_1C_BASENAMES.map((n) => n.replace(/\./g, '\\.')).join('|');
  const hits = [];
  const staticImportRe = new RegExp(
    `(?:^|[\\n;])\\s*(?:import|export)\\s+[^;{}]*(?:\\{[^;]*\\}[^;]*)?\\bfrom\\s*['"][^'"]*(?:${namesPattern})['"]`,
    'g',
  );
  let m;
  while ((m = staticImportRe.exec(cleaned)) !== null) {
    hits.push(m[0].trim());
  }
  const sideEffectImportRe = new RegExp(
    `(?:^|[\\n;])\\s*import\\s*['"][^'"]*(?:${namesPattern})['"]`,
    'g',
  );
  while ((m = sideEffectImportRe.exec(cleaned)) !== null) {
    hits.push(m[0].trim());
  }
  const dynOrRequireRe = new RegExp(
    `\\b(?:import|require)\\s*\\(\\s*['"][^'"]*(?:${namesPattern})['"]\\s*\\)`,
    'g',
  );
  while ((m = dynOrRequireRe.exec(cleaned)) !== null) {
    hits.push(m[0].trim());
  }
  const htmlScriptRe = new RegExp(
    `<script\\b[^>]*\\bsrc\\s*=\\s*['"][^'"]*(?:${namesPattern})['"]`,
    'gi',
  );
  while ((m = htmlScriptRe.exec(cleaned)) !== null) {
    hits.push(m[0].trim());
  }
  return hits;
}

export function scanNativeSelect(src) {
  const cleaned = stripCommentsForScan(src);
  const hits = [];
  const re = /<select(?:\s|>|\/)/gi;
  let m;
  while ((m = re.exec(cleaned)) !== null) {
    hits.push(m[0]);
  }
  return hits;
}

export function scanBareMedia(src) {
  const cleaned = stripCommentsForScan(src);
  const hits = [];
  const re = /@media\b[^\n{;]*/g;
  let m;
  while ((m = re.exec(cleaned)) !== null) {
    hits.push(m[0].trim());
  }
  return hits;
}

export function scanSub12pxFonts(src) {
  const cleaned = stripCommentsForScan(src);
  const hits = [];
  const pxRe = /font-size\s*:\s*([0-9]+(?:\.[0-9]+)?)\s*px/gi;
  let m;
  while ((m = pxRe.exec(cleaned)) !== null) {
    const val = Number(m[1]);
    if (Number.isFinite(val) && val < 12) {
      hits.push(m[0]);
    }
  }
  const remRe = /font-size\s*:\s*([0-9]+(?:\.[0-9]+)?)\s*rem/gi;
  while ((m = remRe.exec(cleaned)) !== null) {
    const val = Number(m[1]);
    if (Number.isFinite(val) && val < 0.75) {
      hits.push(m[0]);
    }
  }
  return hits;
}

export function scanScrollbarThin(src) {
  const cleaned = stripCommentsForScan(src);
  const hits = [];
  const re = /scrollbar-width\s*:\s*thin\b/gi;
  let m;
  while ((m = re.exec(cleaned)) !== null) {
    hits.push(m[0]);
  }
  return hits;
}

export function scanEmptyCatch(src) {
  const cleaned = stripCommentsForScan(src);
  const hits = [];
  const re = /catch\s*(?:\([^)]*\))?\s*\{\s*\}/g;
  let m;
  while ((m = re.exec(cleaned)) !== null) {
    hits.push(m[0]);
  }
  return hits;
}

export function scanSendTextareaWrite(src) {
  const cleaned = stripCommentsForScan(src);
  const hits = [];
  const re = /#send_textarea|\bsend_textarea\b/gi;
  let m;
  while ((m = re.exec(cleaned)) !== null) {
    hits.push(m[0]);
  }
  return hits;
}

function walkRepoCodeFiles(dir, relBase = '') {
  const SKIP_DIRS = new Set(['.git', '.agents', '.daoyuan', 'dev-sandbox', 'node_modules', 'progress', 'docs']);
  const EXTS = new Set(['.js', '.mjs', '.cjs', '.html']);
  const out = [];
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const abs = path.join(dir, name);
    const rel = relBase ? `${relBase}/${name}` : name;
    const st = statSync(abs);
    if (st.isDirectory()) {
      out.push(...walkRepoCodeFiles(abs, rel));
    } else if (EXTS.has(path.extname(name).toLowerCase())) {
      out.push(rel);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// 0. Counter-Example Self-Test for Static Scanners
// ---------------------------------------------------------------------------

test('Stage 4 Scanner Counter-Examples: every redline scanner catches intentional violations', () => {
  const imp = 'im' + 'port';
  assert.ok(scanExternalImport(`${imp} x from './foo.js';`).length >= 1);
  assert.ok(scanExternalImport(`const m = await ${imp}('./bar.js');`).length >= 1);
  assert.ok(scanObsolete1CImport(`${imp} { x } from '../modules/l2ActionLedger.js';`).length === 1);
  assert.ok(scanObsolete1CImport(`await ${imp}('./l2ActionBar.js');`).length === 1);
  assert.ok(scanObsolete1CImport('<scr' + 'ipt type="module" src="../modules/l2FloorRollback.js"></scr' + 'ipt>').length === 1);
  assert.equal(scanObsolete1CImport("const names = ['l2ActionLedger.js'];").length, 0);
  assert.ok(scanNativeSelect('<div><select id="bad"><option>1</option></select></div>').length === 1);
  assert.ok(scanBareMedia('@media (max-width: 600px) { .a { display:none; } }').length === 1);
  assert.equal(scanSub12pxFonts('.a { font-size: 11.5px; } .b { font-size: 10px; } .c { font-size: 0.7rem; }').length, 3);
  assert.equal(scanSub12pxFonts('.ok { font-size: 12px; } .ok2 { font-size: 0.75rem; }').length, 0);
  assert.equal(scanScrollbarThin('.s { scrollbar-width: thin; }').length, 1);
  assert.equal(scanScrollbarThin('.s { scrollbar-width: auto; }').length, 0);
  assert.equal(scanEmptyCatch('try { a(); } catch {} try { b(); } catch (e) {  }').length, 2);
  assert.equal(scanEmptyCatch('try { a(); } catch (e) { console.warn(e); }').length, 0);
  assert.ok(scanSendTextareaWrite("document.querySelector('#send_textarea').value = 'hack';").length >= 1);
});

// ---------------------------------------------------------------------------
// 1. Zero-Import & 1C Deletion Verification + Multi-Chat Isolation
// ---------------------------------------------------------------------------

test('Stage 4 Gate 1: 6 obsolete 1C files deleted, 0 imports across repo, l2HostStoreCoordinator & tauriChat intact with clean multi-chat isolation', (t) => {
  for (const rel of OBSOLETE_1C_FILES) {
    assert.equal(
      existsSync(path.join(REPO_ROOT, rel)),
      false,
      `Obsolete 1C file must be deleted from disk: ${rel}`,
    );
  }

  assert.equal(
    existsSync(path.join(REPO_ROOT, 'modules/l2HostStoreCoordinator.js')),
    true,
    'modules/l2HostStoreCoordinator.js must remain intact',
  );
  assert.equal(
    existsSync(path.join(REPO_ROOT, 'modules/tauriChat.js')),
    true,
    'modules/tauriChat.js must remain intact',
  );

  const codeFiles = walkRepoCodeFiles(REPO_ROOT);
  assert.ok(codeFiles.length > 20, 'Expected to scan >20 repo code files');
  const violations = [];
  for (const rel of codeFiles) {
    const hits = scanObsolete1CImport(readRepoFile(rel));
    if (hits.length > 0) {
      violations.push({ file: rel, hits });
    }
  }
  assert.deepEqual(violations, [], `Found lingering imports of deleted 1C files: ${JSON.stringify(violations)}`);

  // Multi-chat session switch isolation via l2HostStoreCoordinator + tauriChat
  const ctxA = {
    chatId: 'chat_A',
    characterId: 0,
    characters: [{ name: '道渊', avatar: 'daoyuan.png', chat: 'chat_A' }],
    groupId: null,
    chatMetadata: {},
    chat: [],
  };
  const handleA = {
    ref: { kind: 'character', characterId: 'daoyuan', fileName: 'chat_A' },
    metadata: { get: async () => ctxA.chatMetadata },
  };
  const statA = { 主角: { 姓名: '陆尘' } };
  const sessionA = Symbol('chat_A');
  const hostA = registerHostAdapterCapabilities({
    getStContext: () => ctxA,
    getNativeChat: () => ({ current: { handle: () => handleA } }),
    getActiveChatId: () => ctxA.chatId,
    getL2WidgetState: () => ({}),
    setL2WidgetState: () => ({}),
  });
  bindStatDataToHost(statA, hostA, { ctx: ctxA, chatId: 'chat_A', floor: 1, swipe: 0, sessionId: sessionA });
  bindSessionToHost(sessionA, hostA);

  assert.equal(isHostDestroyedForStore(null, statA, sessionA), false);
  assert.ok(currentNativeChat(hostA, ctxA, 'chat_A'), 'Active chat A native handle should resolve');

  // Switch character/chat -> native handle rejected before destroy
  ctxA.chatId = 'chat_B';
  assert.equal(currentNativeChat(hostA, ctxA, 'chat_B'), null, 'Cross-chat handle mismatch must be rejected');

  // Destroy hostA -> all bound statData, sessionId, and store references invalidated cleanly
  assert.equal(destroyHostAdapterCapabilities(hostA), true);
  assert.equal(isHostDestroyedForStore(null, statA, ''), true, 'statA must be invalidated after host destroy');
  assert.equal(isHostDestroyedForStore(null, null, sessionA), true, 'sessionA must be invalidated after host destroy');
  assert.equal(
    isHostDestroyedForStore({ getWidgetState: hostA.getL2WidgetState }, null, ''),
    true,
    'hostStore capability fn must be invalidated after host destroy',
  );

  // Live adapter multi-chat switch isolation
  const liveCtx = {
    chatId: 'chat_alpha',
    name2: '《道渊》v5.7.1',
    extensionSettings: {},
    chatMetadata: {},
    chat: [{ mes: '开局', swipe_id: 0, variables: [{ stat_data: { 主角: { 姓名: '甲' } } }] }],
  };
  const win = {
    SillyTavern: { getContext: () => liveCtx },
    Mvu: { getMvuData: (s) => liveCtx.chat[s.message_id]?.variables?.[0] },
  };
  const adapter = createStHostAdapter({ win, lazyManifestOverride: [] });
  t.after(() => adapter.destroy());
  adapter.setL2WidgetState('daoqu-yudie', { reports: { 'char::白薇': { targetName: '白薇', sensitivityScore: 77 } } });
  assert.equal(adapter.getL2WidgetState('daoqu-yudie').reports['char::白薇'].sensitivityScore, 77);

  // Switch to chat_beta with fresh metadata
  liveCtx.chatId = 'chat_beta';
  liveCtx.chatMetadata = {};
  liveCtx.chat = [{ mes: '新开局', swipe_id: 0, variables: [{ stat_data: { 主角: { 姓名: '乙' } } }] }];
  adapter.getSnapshot();
  assert.deepEqual(
    adapter.getL2WidgetState('daoqu-yudie'),
    {},
    'Switching chats must completely isolate widget state with zero cross-chat leak',
  );
});

// ---------------------------------------------------------------------------
// 2. All 4 L2 Widgets Static Redline Audit
// ---------------------------------------------------------------------------

test('Stage 4 Gate 2: All 4 L2 widgets pass all 7 static redlines', () => {
  for (const rel of ALL_4_WIDGET_FILES) {
    assert.ok(existsSync(path.join(REPO_ROOT, rel)), `Widget file must exist: ${rel}`);
    const src = readRepoFile(rel);
    assert.deepEqual(scanExternalImport(src), [], `External import found in ${rel}`);
    assert.deepEqual(scanNativeSelect(src), [], `Native <select> found in ${rel}`);
    assert.deepEqual(scanBareMedia(src), [], `Bare @media found in ${rel}`);
    assert.deepEqual(scanSub12pxFonts(src), [], `Font size < 12px found in ${rel}`);
    assert.deepEqual(scanScrollbarThin(src), [], `scrollbar-width: thin found in ${rel}`);
    assert.deepEqual(scanEmptyCatch(src), [], `Empty catch {} found in ${rel}`);
    assert.deepEqual(scanSendTextareaWrite(src), [], `#send_textarea reference found in ${rel}`);
  }
});

// ---------------------------------------------------------------------------
// 3. Counter-Example XSS Injection Across All 4 Mounted L2 Widgets
// ---------------------------------------------------------------------------

function createMiniDom() {
  class MiniClassList {
    constructor() { this._set = new Set(); }
    _sync(str) { this._set = new Set(String(str || '').split(/\s+/).filter(Boolean)); }
    add(...cls) { cls.forEach((c) => c && this._set.add(c)); }
    remove(...cls) { cls.forEach((c) => this._set.delete(c)); }
    toggle(c, force) {
      const next = force === undefined ? !this._set.has(c) : Boolean(force);
      if (next) this._set.add(c);
      else this._set.delete(c);
      return next;
    }
    contains(c) { return this._set.has(c); }
    toString() { return [...this._set].join(' '); }
  }

  class MiniElement {
    constructor(tagName, ownerDocument) {
      this.tagName = String(tagName || 'DIV').toUpperCase();
      this.nodeType = 1;
      this.ownerDocument = ownerDocument;
      this.attributes = new Map();
      this.dataset = new Proxy({}, {
        get: (_, prop) => this.attributes.get('data-' + String(prop).replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())),
        set: (_, prop, val) => {
          this.attributes.set('data-' + String(prop).replace(/[A-Z]/g, (m) => '-' + m.toLowerCase()), String(val));
          return true;
        },
      });
      this.classList = new MiniClassList();
      this.style = {
        setProperty(k, v) { this[k] = v; },
        removeProperty(k) { delete this[k]; },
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
      this.clientHeight = 400;
      this._listeners = new Map();
    }
    get id() { return this.attributes.get('id') || ''; }
    set id(v) { this.attributes.set('id', String(v)); }
    get className() { return this.classList.toString(); }
    set className(v) { this.classList._sync(v); this.attributes.set('class', String(v)); }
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
    get textContent() { return this._textContent || this._innerHTML.replace(/<[^>]+>/g, ''); }
    set textContent(v) { this._textContent = String(v ?? ''); this._innerHTML = ''; this.children = []; }
    setAttribute(k, v) {
      const key = String(k);
      const val = String(v);
      this.attributes.set(key, val);
      if (key === 'class') this.classList._sync(val);
    }
    getAttribute(k) { return this.attributes.has(k) ? this.attributes.get(k) : null; }
    hasAttribute(k) { return this.attributes.has(k); }
    removeAttribute(k) { this.attributes.delete(k); }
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
      return { width: this.clientWidth, height: this.clientHeight, top: 0, left: 0, right: this.clientWidth, bottom: this.clientHeight };
    }
    matches(selector) {
      const parts = String(selector || '').split(',').map((s) => s.trim()).filter(Boolean);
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
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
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
  }

  const doc = {
    activeElement: null,
    body: null,
    head: null,
    createElement(tag) { return new MiniElement(tag, doc); },
    createDocumentFragment() { return new MiniElement('#fragment', doc); },
    getElementById(id) { return this.body.querySelector('#' + id); },
    querySelector(sel) { return this.body.querySelector(sel); },
    querySelectorAll(sel) { return this.body.querySelectorAll(sel); },
    addEventListener(type, fn) { this.body.addEventListener(type, fn); },
    removeEventListener(type, fn) { this.body.removeEventListener(type, fn); },
  };
  doc.body = new MiniElement('body', doc);
  doc.head = new MiniElement('head', doc);
  return { doc, MiniElement };
}

const XSS_LINGXI = '<lingxi><img src=x onerror=alert(1)></lingxi>';
const XSS_QIYUN = '<qiyun_fx><script>alert(2)</script></qiyun_fx>';
const XSS_BATTLE = '<battle_judge><svg onload=alert(3)></battle_judge>';

function assertDomEscapedXss(html, label) {
  const s = String(html || '');
  assert.ok(s.length > 50, `${label}: mounted HTML must be non-empty`);
  assert.doesNotMatch(s, /<img\b[^>]*onerror\s*=/i, `${label}: unescaped <img onerror> found!`);
  assert.doesNotMatch(s, /<script\b/i, `${label}: unescaped <script> found!`);
  assert.doesNotMatch(s, /<svg\b[^>]*onload\s*=/i, `${label}: unescaped <svg onload> found!`);
  assert.doesNotMatch(s, /<lingxi\b/i, `${label}: unescaped <lingxi> tag found!`);
  assert.doesNotMatch(s, /<qiyun_fx\b/i, `${label}: unescaped <qiyun_fx> tag found!`);
  assert.doesNotMatch(s, /<battle_judge\b/i, `${label}: unescaped <battle_judge> tag found!`);
  assert.equal(scanNativeSelect(s).length, 0, `${label}: rendered DOM contains native <select>!`);
  assert.ok(
    s.includes('&lt;lingxi') || s.includes('&lt;qiyun_fx') || s.includes('&lt;battle_judge'),
    `${label}: XSS counter-example payload must actually reach the rendered DOM in escaped form`,
  );
}

test('Stage 4 Gate 3: Counter-example XSS injection across all 4 mounted L2 widgets is 100% escaped', (t) => {
  const { doc } = createMiniDom();
  const prevDoc = globalThis.document;
  const prevRO = globalThis.ResizeObserver;
  const prevGcs = globalThis.getComputedStyle;
  const prevRaf = globalThis.requestAnimationFrame;
  globalThis.document = doc;
  globalThis.ResizeObserver = class { observe() {} disconnect() {} };
  globalThis.getComputedStyle = () => ({ overflowY: 'auto', overflowX: 'hidden', display: 'block' });
  globalThis.requestAnimationFrame = (fn) => { if (typeof fn === 'function') fn(0); return 0; };
  t.after(() => {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
    if (prevRO === undefined) delete globalThis.ResizeObserver;
    else globalThis.ResizeObserver = prevRO;
    if (prevGcs === undefined) delete globalThis.getComputedStyle;
    else globalThis.getComputedStyle = prevGcs;
    if (prevRaf === undefined) delete globalThis.requestAnimationFrame;
    else globalThis.requestAnimationFrame = prevRaf;
    clearL2Widgets();
  });

  const makeStat = () => ({
    世界: { 当前地点: '测试洞府', 时间: '第1日' },
    主角: {
      姓名: `陆尘 ${XSS_LINGXI}`,
      性别: '女',
      年龄: 26,
      境界: '金丹期',
      灵石: { 下品灵石: 500 },
      气运: Object.fromEntries(
        [211, 325, 353, 381, 450, 604, 346].map((idx) => [
          ROUTES[idx].name,
          { id: ROUTES[idx].id, 效果: `${ROUTES[idx].cardText} ${XSS_QIYUN}`, 压制状态: '正常' },
        ]),
      ),
    },
    道侣: {
      苏晚晴: { 性别: '女', 年龄: 25, 境界: '金丹中期', 好感: 85, 外观: XSS_BATTLE },
    },
    人物: {},
    灵宠: {},
  });

  const baseBridge = (stateRef, stat, extra = {}) => ({
    side: extra.side || 'user',
    targetCharName: extra.targetCharName || '',
    isMobile: false,
    getStatData: () => stat,
    getWidgetState: () => stateRef.current,
    setWidgetState: (patch) => {
      stateRef.current = typeof patch === 'function' ? patch(stateRef.current) : { ...stateRef.current, ...patch };
      return stateRef.current;
    },
    getUiSettings: () => ({}),
    setUiSettings: () => {},
    getPendingActions: () => [],
    getActiveSubFortunes: () => [],
    getOutputMode: () => 'main-chat',
    enqueueAction: async () => ({ ok: true }),
    mutateStatData: async () => ({ ok: true }),
    notify: () => {},
    openSubModal: () => {},
    closeSubModal: () => {},
    ...extra,
  });

  // 1) W01 寸阴灵阙 / 天命造化台 (tianming-zaohua-tai.js)
  {
    const stat = makeStat();
    const stateRef = {
      current: {
        actStage: 2,
        bond: 180,
        activeForm: 'qingling',
        unlockedForms: ['qingling'],
        zaohuaEssence: 100,
        floorScene: {
          mood: '灵动',
          form: 'qingling',
          line: `灵汐回应 ${XSS_LINGXI} ${XSS_QIYUN}`,
          whispers: [{ id: 'w1', text: `传音 ${XSS_BATTLE}`, reply: XSS_LINGXI }],
        },
        whisperHistory: [{ id: 'w1', userText: XSS_BATTLE, lingxiReply: XSS_LINGXI }],
      },
    };
    const root = doc.createElement('div');
    doc.body.appendChild(root);
    const cleanup = w01Lingxi.mount(root, baseBridge(stateRef, stat, { side: 'user' }), {
      side: 'user',
      fateState: {
        parallelFloorState: {
          chatId: 'xss-chat',
          lingxi: {
            schemaVersion: 1,
            actStage: 2,
            bond: 180,
            activeForm: 'qingling',
            unlockedForms: ['qingling'],
            zaohuaEssence: 100,
            slots: {
              slot_1: { fortune: null, lv: 0 },
              slot_2: { fortune: null, lv: 0 },
              slot_3: { fortune: null, lv: 0 },
              slot_4: { fortune: null, lv: 0 },
              slot_5: { fortune: null, lv: 0 },
              slot_6: { fortune: null, lv: 0 },
            },
            fateLedger: { drawnRealms: [], smallPity: 0, bigPity: 0 },
            floorScene: {
              mood: '灵动',
              form: 'qingling',
              line: `${XSS_LINGXI} ${XSS_QIYUN}`,
              whispers: [{ id: 'w1', userText: XSS_BATTLE, reply: XSS_LINGXI }],
              appliedIngestIds: [],
            },
          },
          qiyun: { schemaVersion: 1, trackers: {}, widgets: {}, floorScene: { qiyunFx: [], charStates: [] } },
        },
      },
    });
    assertDomEscapedXss(root.innerHTML, 'W01 tianming-zaohua-tai');
    if (typeof cleanup === 'function') cleanup();
  }

  // 2) W02 诸天聊天群 (xiuzhen-chat-group.js)
  {
    const stat = makeStat();
    const stateRef = {
      current: {
        initialized: true,
        points: 300,
        messages: [
          {
            id: 'm1',
            sender: `荒天帝 ${XSS_LINGXI}`,
            title: XSS_QIYUN,
            text: `群聊测试 ${XSS_BATTLE} ${XSS_LINGXI}`,
            content: `群聊内容 ${XSS_BATTLE}`,
            type: 'text',
            time: '刚刚',
          },
        ],
      },
    };
    const root = doc.createElement('div');
    doc.body.appendChild(root);
    const cleanup = w02ChatGroup.mount(root, baseBridge(stateRef, stat, { side: 'user' }), { side: 'user' });
    assertDomEscapedXss(root.innerHTML, 'W02 xiuzhen-chat-group');
    if (typeof cleanup === 'function') cleanup();
  }

  // 3) W03 道躯玉牒 (daoqu-yudie.js)
  {
    const stat = makeStat();
    const stateRef = {
      current: {
        reports: {
          'char::苏晚晴': {
            targetKey: 'char::苏晚晴',
            targetName: '苏晚晴',
            side: 'char',
            tierLevel: 2,
            sensitivityScore: 82,
            summary: `摘要 ${XSS_LINGXI} ${XSS_QIYUN}`,
            constitutionNote: `体质 ${XSS_BATTLE}`,
            parts: {
              唇舌: { lv: 2, note: XSS_LINGXI },
            },
            toys: [{ name: XSS_QIYUN, desc: XSS_BATTLE }],
            experiences: [{ title: XSS_LINGXI, detail: XSS_BATTLE }],
          },
        },
      },
    };
    const root = doc.createElement('div');
    doc.body.appendChild(root);
    const cleanup = w03Daoqu.mount(
      root,
      baseBridge(stateRef, stat, { side: 'char', targetCharName: '苏晚晴' }),
      { side: 'char', charName: '苏晚晴', charData: stat.道侣.苏晚晴, charGender: '女' },
    );
    assertDomEscapedXss(root.innerHTML, 'W03 daoqu-yudie');
    if (typeof cleanup === 'function') cleanup();
  }

  // 4) W04 绯印灵契 (feiyin-lingqi.js)
  {
    const stat = makeStat();
    const stateRef = {
      current: {
        contracts: {
          'char::苏晚晴': {
            targetName: '苏晚晴',
            currentPartner: `道侣 ${XSS_QIYUN}`,
            pleasurePercent: 65,
            pleasureState: `心神微颤 ${XSS_LINGXI}`,
            crests: [
              {
                id: 'nuli',
                crestId: 'nuli',
                name: `奴隶纹 ${XSS_LINGXI}`,
                bodyPart: `小腹丹田 ${XSS_QIYUN}`,
                part: `小腹丹田 ${XSS_QIYUN}`,
                effect: `效果 ${XSS_BATTLE}`,
                customNote: `备注 ${XSS_BATTLE}`,
                note: XSS_LINGXI,
              },
            ],
          },
        },
        bloodlineTargets: [
          { targetName: `受染者 ${XSS_LINGXI}`, realmOrRole: XSS_QIYUN, note: XSS_BATTLE },
        ],
      },
    };
    const root = doc.createElement('div');
    doc.body.appendChild(root);
    const cleanup = w04Feiyin.mount(
      root,
      baseBridge(stateRef, stat, { side: 'char', targetCharName: '苏晚晴' }),
      { side: 'char', charName: '苏晚晴', charData: stat.道侣.苏晚晴, charGender: '女' },
    );
    assertDomEscapedXss(root.innerHTML, 'W04 feiyin-lingqi');
    if (typeof cleanup === 'function') cleanup();
  }
});

// ---------------------------------------------------------------------------
// 4. l2Access Privacy Check Across daoqu-yudie, feiyin-lingqi, xiuzhen-chat-group
// ---------------------------------------------------------------------------

test('Stage 4 Gate 4: l2Access strictly hides spirit pets, unknown identity, and unauthorized male-on-male with zero residue', (t) => {
  clearL2Widgets();
  t.after(() => clearL2Widgets());

  const wChat = registerL2Widget(w02ChatGroup);
  const wDaoqu = registerL2Widget(w03Daoqu);
  const wFeiyin = registerL2Widget(w04Feiyin);

  const item = (idx) => [ROUTES[idx].name, { id: ROUTES[idx].id, poolId: ROUTES[idx].poolId, 效果: ROUTES[idx].cardText }];
  // Male hero holding all main keys for W02 (211), W03 (325,332,353,381), W04 (346,604,647,734)
  const stat = {
    主角: {
      姓名: '陆尘',
      性别: '男',
      年龄: 28,
      境界: '金丹期',
      气运: Object.fromEntries([211, 325, 332, 353, 381, 346, 604, 647, 734].map(item)),
    },
    道侣: {
      苏晚晴: { 性别: '女', 年龄: 26 },
    },
    人物: {
      男修丙: { 性别: '男', 年龄: 29 },
      无名客: { 性别: '', 年龄: null },
      未冠女: { 性别: '女', 年龄: 15 },
    },
    灵宠: {
      灵狐小雪: { 性别: '女', 年龄: 100, 是灵宠: true, 种族: '妖兽' },
    },
  };

  const session = createFortuneSession(invalidateFortuneActions);
  const meta = {
    chatId: 'priv-chat',
    floor: 3,
    swipe: 0,
    isDaoyuan: true,
    inScene: { 苏晚晴: {}, 男修丙: {}, 无名客: {}, 未冠女: {}, 灵狐小雪: {} },
  };
  const binding = session.attach(stat, meta);
  // Authorize eligible adult targets (eligibleTargets strictly excludes spirit pets and unknown gender)
  const eligible = eligibleTargets(stat);
  assert.equal(eligible.some((e) => e.name === '灵狐小雪'), false, 'Spirit pet must never be in eligibleTargets');
  assert.equal(eligible.some((e) => e.name === '无名客'), false, 'Unknown identity must never be in eligibleTargets');

  // Grant adult female 苏晚晴 & male 男修丙 (without orientationOK); omit 未冠女
  binding.apply({
    permission: true,
    heroAdult: true,
    targets: eligible.filter((e) => e.name !== '未冠女').map((e) => e.ref),
  });
  session.attach(stat, meta);

  // Direct allowsRestricted checks
  assert.equal(
    allowsRestricted({
      isDaoyuan: true,
      permission: true,
      hero: 'male',
      side: 'char',
      target: '灵狐小雪',
      targetPresent: true,
      isPet: true,
      targetGender: 'female',
      targetEligible: true,
    }),
    false,
    'allowsRestricted must reject spirit pet',
  );
  assert.equal(
    allowsRestricted({
      isDaoyuan: true,
      permission: true,
      hero: 'male',
      side: 'char',
      target: '无名客',
      targetPresent: true,
      isPet: false,
      targetGender: 'unknown',
      targetEligible: false,
    }),
    false,
    'allowsRestricted must reject unknown identity',
  );
  assert.equal(
    allowsRestricted({
      isDaoyuan: true,
      permission: true,
      hero: 'male',
      side: 'char',
      target: '男修丙',
      targetPresent: true,
      isPet: false,
      targetGender: 'male',
      targetEligible: true,
      orientationOK: false,
    }),
    false,
    'allowsRestricted must reject unauthorized male-on-male',
  );

  // Check W03 daoqu-yudie & W04 feiyin-lingqi across all 3 forbidden target categories
  for (const forbidden of [
    { name: '灵狐小雪', isPet: true, data: stat.灵宠.灵狐小雪, gender: '女' },
    { name: '无名客', isPet: false, data: stat.人物.无名客, gender: '' },
    { name: '男修丙', isPet: false, data: stat.人物.男修丙, gender: '男' },
  ]) {
    for (const w of [wDaoqu, wFeiyin]) {
      const access = resolveWidgetAccess(w, stat, { side: 'char', targetCharName: forbidden.name });
      assert.equal(access.panel, false, `${w.id} panel must be hidden for ${forbidden.name}`);
      assert.deepEqual(access.main, [], `${w.id} must have zero main routes for ${forbidden.name}`);
      assert.deepEqual(access.chips, [], `${w.id} must have zero chips for ${forbidden.name}`);
      assert.equal(
        w.canShow({
          side: 'char',
          heroGender: '男',
          statData: stat,
          charName: forbidden.name,
          charData: forbidden.data,
          charGender: forbidden.gender,
          isSpiritPet: forbidden.isPet,
          isFortuneActive: () => true,
        }),
        false,
        `${w.id}.canShow must return false for ${forbidden.name}`,
      );
    }
  }

  // Authorized adult female partner 苏晚晴 SHOULD unlock both W03 and W04
  assert.equal(resolveWidgetAccess(wDaoqu, stat, { side: 'char', targetCharName: '苏晚晴' }).panel, true);
  assert.equal(resolveWidgetAccess(wFeiyin, stat, { side: 'char', targetCharName: '苏晚晴' }).panel, true);

  // W02 xiuzhen-chat-group is strictly user-side public lane: never opens on char side, never exposes restricted char targets
  assert.equal(resolveWidgetAccess(wChat, stat, { side: 'char', targetCharName: '灵狐小雪' }).panel, false);
  assert.equal(resolveWidgetAccess(wChat, stat, { side: 'char', targetCharName: '男修丙' }).panel, false);
  assert.equal(resolveWidgetAccess(wChat, stat, { side: 'user', targetCharName: '' }).panel, true);

  // Also verify projectFortuneAccess directly for L2-03 & L2-04 male-on-male without orientationOK
  const proj04 = projectFortuneAccess({
    isDaoyuan: true,
    permission: true,
    hero: 'male',
    side: 'char',
    group: 'L2-04',
    target: '男修丙',
    targetPresent: true,
    isPet: false,
    targetGender: 'male',
    targetEligible: true,
    orientationOK: false,
    enabled: true,
    registered: true,
    renderable: true,
    canShow: true,
    held: [ROUTES[346].id, ROUTES[604].id, ROUTES[647].id],
  });
  assert.equal(proj04.panel, false);
  assert.deepEqual(proj04.main, []);
});

// ---------------------------------------------------------------------------
// 5. dy_qiyun.widgets Parallel Floor Persistence, Upward Inheritance & Rollback
// ---------------------------------------------------------------------------

test('Stage 4 Gate 5: dy_qiyun.widgets parallel floor persistence, blank-floor upward inheritance, and floor delete/Swipe rollback', async () => {
  const def = createDefaultQiyunState();
  assert.deepEqual(def.widgets, {}, 'createDefaultQiyunState must initialize widgets: {}');

  const conformed = conformQiyunState({
    widgets: {
      'daoqu-yudie': { reports: { 'char::苏晚晴': { sensitivityScore: 80 } } },
      __proto__: { polluted: true },
    },
  });
  assert.equal(conformed.widgets['daoqu-yudie'].reports['char::苏晚晴'].sensitivityScore, 80);
  assert.equal(({}).polluted, undefined, 'conformQiyunState must guard prototype pollution');

  // Build mock ST context with 3 floors
  const stat = { 主角: { 姓名: '陆尘', 气运: {} } };
  const chat = [
    { mes: '楼层0开局', swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] },
    { mes: '楼层1正文', swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] },
    { mes: '楼层2空白无写入', swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] },
  ];
  const updateVariablesWith = async (updater, { message_id }) => {
    const msg = chat[message_id];
    const swipe = Number(msg.swipe_id || 0);
    if (!Array.isArray(msg.variables)) msg.variables = [];
    if (!msg.variables[swipe]) msg.variables[swipe] = { stat_data: structuredClone(stat) };
    updater(msg.variables[swipe]);
    return msg.variables[swipe];
  };

  // Patch & write dy_qiyun.widgets on floor 1
  const read1Before = readParallelFloorState({ chat, floorIdx: 1 });
  const patched1 = applyGentlePatch(
    { lingxi: read1Before.lingxi, qiyun: read1Before.qiyun },
    [
      { op: 'add', path: '/qiyun/widgets/daoqu-yudie', value: { reports: { 'char::苏晚晴': { sensitivityScore: 76 } } } },
      { op: 'add', path: '/qiyun/widgets/xiuzhen-chat-group', value: { points: 520, unreadCount: 2 } },
      { op: 'add', path: '/qiyun/widgets/feiyin-lingqi', value: { contracts: { 'char::苏晚晴': { crests: ['nuli'] } } } },
    ],
  );
  assert.equal(patched1.warnings.length, 0, `Expected 0 gentle patch warnings, got: ${JSON.stringify(patched1.warnings)}`);

  const w1Res = await writeParallelFloorStateSerialized({
    chatId: 'pf-widgets-test',
    floorIdx: 1,
    swipeId: 0,
    updater: () => ({ qiyun: patched1.qiyun }),
    updateVariablesWith,
  });
  assert.equal(w1Res.ok, true, `writeParallelFloorStateSerialized floor 1 failed: ${JSON.stringify(w1Res)}`);

  // Verify floor 1 persisted cleanly without touching stat_data
  assert.equal(chat[1].variables[0][PARALLEL_QIYUN_KEY].widgets['daoqu-yudie'].reports['char::苏晚晴'].sensitivityScore, 76);
  assert.equal(chat[1].variables[0][PARALLEL_QIYUN_KEY].widgets['xiuzhen-chat-group'].points, 520);
  assert.deepEqual(chat[1].variables[0][PARALLEL_QIYUN_KEY].widgets['feiyin-lingqi'].contracts['char::苏晚晴'].crests, ['nuli']);
  assert.deepEqual(chat[1].variables[0].stat_data, stat, 'Parallel write must never mutate stat_data');

  // Blank floor 2 must inherit floor 1's dy_qiyun.widgets upward!
  const read2 = readParallelFloorState({ chat, floorIdx: 2 });
  assert.equal(read2.qiyun.widgets['daoqu-yudie'].reports['char::苏晚晴'].sensitivityScore, 76);
  assert.equal(read2.qiyun.widgets['xiuzhen-chat-group'].points, 520);
  assert.deepEqual(read2.qiyun.widgets['feiyin-lingqi'].contracts['char::苏晚晴'].crests, ['nuli']);

  // Mutate floor 2 (swipe 0) to new values
  const patched2 = applyGentlePatch(
    { lingxi: read2.lingxi, qiyun: read2.qiyun },
    [
      { op: 'replace', path: '/qiyun/widgets/daoqu-yudie', value: { reports: { 'char::苏晚晴': { sensitivityScore: 99 } } } },
    ],
  );
  const w2Res = await writeParallelFloorStateSerialized({
    chatId: 'pf-widgets-test',
    floorIdx: 2,
    swipeId: 0,
    updater: () => ({ qiyun: patched2.qiyun }),
    updateVariablesWith,
  });
  assert.equal(w2Res.ok, true);
  assert.equal(readParallelFloorState({ chat, floorIdx: 2 }).qiyun.widgets['daoqu-yudie'].reports['char::苏晚晴'].sensitivityScore, 99);

  // Swipe rollback on floor 2 (swipe_id: 0 -> 1 where swipe 1 is fresh/empty): must inherit floor 1 (76), NOT leak swipe 0 (99)!
  chat[2].swipe_id = 1;
  chat[2].variables[1] = { stat_data: structuredClone(stat) };
  const read2Swipe1 = readParallelFloorState({ chat, floorIdx: 2, swipeId: 1 });
  assert.equal(
    read2Swipe1.qiyun.widgets['daoqu-yudie'].reports['char::苏晚晴'].sensitivityScore,
    76,
    'Swipe switch must roll back cleanly to floor 1 baseline (76) without leaking swipe 0 (99)',
  );

  // Floor delete rollback: pop floor 2 and floor 1 -> floor 0 must have clean empty widgets {}
  chat.pop();
  assert.equal(readParallelFloorState({ chat, floorIdx: 1 }).qiyun.widgets['daoqu-yudie'].reports['char::苏晚晴'].sensitivityScore, 76);
  chat.pop();
  assert.deepEqual(
    readParallelFloorState({ chat, floorIdx: 0 }).qiyun.widgets,
    {},
    'Deleting floors back to floor 0 must cleanly roll back dy_qiyun.widgets to {}',
  );
});
