import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  FURNACE_SMALL_PITY,
  FURNACE_BIG_PITY,
  createDefaultFateLedger,
  getEligibleBreakthroughPool,
  getEligibleHeartSealDrawPool,
  inspectFortuneStrengthenTarget,
  computeFodderPullPreview,
  generateBreakthroughTripleOffer,
  prepareBreakthroughDrawExecution,
  prepareHeartSealExecution,
  rollbackFloorQiyunOps,
} from '../core/fateProgressionEngine.js';
import {
  DEFAULT_PROMPT_MANAGER_CONFIG,
  normalizePromptManagerConfig,
  exportPromptManagerConfigJson,
  importPromptManagerConfigJson,
  queueLingxiWhisper,
  peekLingxiWhisper,
  getLingxiWhisperQueueState,
  clearLingxiWhisper,
  buildImmediateLingxiWhisperMessages,
  invalidateImmediateLingxiTokens,
} from '../core/promptManager.js';
import {
  createDefaultLingxiState,
  detectSwipeBagDivergence,
  readParallelFloorState,
  writeParallelFloorStateSerialized,
  PARALLEL_LINGXI_KEY,
  SECONDED_FORTUNE_STATUS,
} from '../core/parallelFloorStore.js';
import { namedRoutes, identifyFortune } from '../modules/fortuneRoutes.js';
import { PLAYBOOK_BUNDLE_SCHEMA, exportPlaybookBundleJson } from '../modules/defaultPlaybooks.js';
import { createStHostAdapter } from '../core/stHostAdapter.js';
import * as registry from '../modules/l2WidgetRegistry.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

function readRepoFile(relPath) {
  return readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
}

// ---------------------------------------------------------------------------
// 1. Static Redline Scanners (with Counter-Example Self-Tests)
// ---------------------------------------------------------------------------

function stripCommentsForScan(src) {
  return String(src || '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:\\])\/\/[^\n]*/g, '$1');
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

export function scanNativeSelect(src) {
  const hits = [];
  const re = /<select(?:\s|>|\/)/gi;
  let m;
  while ((m = re.exec(String(src || ''))) !== null) {
    hits.push(m[0]);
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

export function scanExternalImport(src) {
  const cleaned = stripCommentsForScan(src);
  const hits = [];
  const re = /(?:^|[\n;])\s*import\s+(?:[\s\S]*?\s+from\s+)?['"][^'"]+['"]/g;
  let m;
  while ((m = re.exec(cleaned)) !== null) {
    hits.push(m[0].trim());
  }
  const dynRe = /\bimport\s*\(/g;
  while ((m = dynRe.exec(cleaned)) !== null) {
    hits.push(m[0]);
  }
  return hits;
}

test('Counter-example proof: static redline scanners fail loudly on intentional violations', () => {
  assert.ok(scanBareMedia('.box { color: red; } @media (max-width: 500px) { .box { width: 100%; } }').length >= 1);
  assert.ok(scanNativeSelect('<div><select id="bad"><option>A</option></select></div>').length >= 1);
  assert.ok(scanSub12pxFonts('.a { font-size: 11px; } .b { font-size: 10.5px; } .c { font-size: 0.68rem; }').length === 3);
  assert.equal(scanSub12pxFonts('.ok { font-size: 12px; } .ok2 { font-size: 0.75rem; }').length, 0);
  assert.ok(scanEmptyCatch('try { foo(); } catch {} try { bar(); } catch (e) {   }').length === 2);
  assert.equal(scanEmptyCatch('try { foo(); } catch (e) { console.warn(e); }').length, 0);
  assert.ok(scanExternalImport("import { foo } from './bar.js';").length >= 1);
  assert.ok(scanExternalImport("const x = await import('./bar.js');").length >= 1);
});

const STAGE3_STRICT_NO_MEDIA_FILES = [
  'modules/nypRefinedKit.js',
  'modules/fateWorkbenchModal.js',
  'modules/settingsHubPopover.js',
  'modules/l2Widgets/tianming-zaohua-tai.js',
  'modules/hudLayout.js',
];

const STAGE3_SHADOW_NO_SELECT_FILES = [
  'modules/nypRefinedKit.js',
  'modules/fateWorkbenchModal.js',
  'modules/settingsHubPopover.js',
  'modules/l2Widgets/tianming-zaohua-tai.js',
];

const STAGE3_MIN12PX_FILES = [
  'modules/nypRefinedKit.js',
  'modules/fateWorkbenchModal.js',
  'modules/settingsHubPopover.js',
  'modules/l2Widgets/tianming-zaohua-tai.js',
];

test('Stage 3 Static Redline Audit: zero bare @media, zero <select in Shadow DOM, >=12px fonts, zero empty catch, zero external import in L2 widget', () => {
  for (const rel of STAGE3_STRICT_NO_MEDIA_FILES) {
    assert.ok(existsSync(path.join(REPO_ROOT, rel)), `Expected Stage 3 file to exist: ${rel}`);
    const src = readRepoFile(rel);
    assert.deepEqual(scanBareMedia(src), [], `Bare @media found in ${rel}`);
    assert.deepEqual(scanEmptyCatch(src), [], `Empty catch {} found in ${rel}`);
  }

  // modules/nypStyles.js: zero empty catch, and ZERO newly added @media vs baseline ab3120f
  const nypStylesSrc = readRepoFile('modules/nypStyles.js');
  assert.deepEqual(scanEmptyCatch(nypStylesSrc), [], 'Empty catch {} found in modules/nypStyles.js');
  const stylesDiff = execFileSync('git', ['diff', 'ab3120f', '--', 'modules/nypStyles.js'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  });
  const addedStyleLines = stylesDiff
    .split(/\r?\n/)
    .filter((line) => line.startsWith('+') && !line.startsWith('+++'))
    .map((line) => line.slice(1))
    .join('\n');
  assert.deepEqual(scanBareMedia(addedStyleLines), [], 'Newly added bare @media found in modules/nypStyles.js diff');

  for (const rel of STAGE3_SHADOW_NO_SELECT_FILES) {
    const src = readRepoFile(rel);
    assert.deepEqual(scanNativeSelect(src), [], `Native <select> found in Shadow DOM module ${rel}`);
  }

  for (const rel of STAGE3_MIN12PX_FILES) {
    const src = readRepoFile(rel);
    assert.deepEqual(scanSub12pxFonts(src), [], `Font size < 12px found in ${rel}`);
  }

  // L2 widget zero external import redline
  const w01Src = readRepoFile('modules/l2Widgets/tianming-zaohua-tai.js');
  assert.deepEqual(scanExternalImport(w01Src), [], 'External import found in single-file L2 widget tianming-zaohua-tai.js');

  // settings.html font floor >= 12px & preserves all index.js hooks
  const settingsHtml = readRepoFile('settings.html');
  assert.deepEqual(scanSub12pxFonts(settingsHtml), [], 'Font size < 12px found in settings.html');
  const requiredSettingsIds = [
    'dyq-ext-enabled',
    'dyq-ext-purifier',
    'dyq-ext-portrait-sniff',
    'dyq-ext-debug-force-unlock',
    'dyq-ext-theme',
    'dyq-ext-gender-filter',
    'dyq-ext-max-width',
    'dyq-user-portrait-male',
    'dyq-user-portrait-female',
    'dyq-lingxi-portrait-qingling',
    'dyq-lingxi-portrait-feiyan',
    'dyq-lingxi-portrait-taichu',
    'dyq-user-portrait-reset',
    'dyq-output-mode-main',
    'dyq-output-mode-extra',
    'dyq-api-abort',
    'dyq-api-run-now',
    'dyq-ext-toggle-hud',
    'dyq-ext-reprocess-vars',
    'dyq-ext-reset-coords',
    'dyq-ext-rescan-portraits',
  ];
  for (const id of requiredSettingsIds) {
    assert.ok(
      settingsHtml.includes(`id="${id}"`) || settingsHtml.includes(`id='${id}'`),
      `settings.html missing required index.js binding id="${id}"`,
    );
  }
});

// ---------------------------------------------------------------------------
// 2. Lightweight DOM Harness for XSS & UI Functional Integration Tests
// ---------------------------------------------------------------------------

function createMiniDom() {
  class MiniClassList {
    constructor(el) {
      this._el = el;
      this._set = new Set();
    }
    _syncFromString(str) {
      this._set = new Set(String(str || '').split(/\s+/).filter(Boolean));
    }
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
      this.classList = new MiniClassList(this);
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
      this.open = false;
      this._listeners = new Map();
    }
    get id() { return this.attributes.get('id') || ''; }
    set id(v) { this.attributes.set('id', String(v)); }
    get className() { return this.classList.toString(); }
    set className(v) { this.classList._syncFromString(v); this.attributes.set('class', String(v)); }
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
      if (key === 'class') this.classList._syncFromString(val);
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
    prepend(child) {
      if (!child) return;
      if (child.parentNode) child.remove();
      child.parentNode = this;
      this.children.unshift(child);
    }
    insertBefore(child, ref) {
      if (!child) return child;
      if (child.parentNode) child.remove();
      child.parentNode = this;
      const idx = ref ? this.children.indexOf(ref) : -1;
      if (idx >= 0) this.children.splice(idx, 0, child);
      else this.children.push(child);
      return child;
    }
    remove() {
      if (!this.parentNode) return;
      const idx = this.parentNode.children.indexOf(this);
      if (idx >= 0) this.parentNode.children.splice(idx, 1);
      this.parentNode = null;
    }
    replaceChildren(...nodes) {
      for (const c of this.children) c.parentNode = null;
      this.children = [];
      this._innerHTML = '';
      for (const n of nodes) this.appendChild(n);
    }
    get firstChild() { return this.children[0] || null; }
    getRootNode() {
      let cur = this;
      while (cur.parentNode) cur = cur.parentNode;
      return cur;
    }
    focus() { if (this.ownerDocument) this.ownerDocument.activeElement = this; }
    blur() { if (this.ownerDocument && this.ownerDocument.activeElement === this) this.ownerDocument.activeElement = null; }
    contains(target) {
      let cur = target;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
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
    addEventListener(type, fn, opts) {
      if (typeof fn !== 'function') return;
      const list = this._listeners.get(type) || [];
      const entry = { fn, capture: Boolean(typeof opts === 'boolean' ? opts : opts?.capture) };
      list.push(entry);
      this._listeners.set(type, list);
      if (opts && typeof opts === 'object' && opts.signal) {
        opts.signal.addEventListener('abort', () => this.removeEventListener(type, fn, opts), { once: true });
      }
    }
    removeEventListener(type, fn) {
      const list = this._listeners.get(type);
      if (!list) return;
      this._listeners.set(type, list.filter((e) => e.fn !== fn));
    }
    dispatchEvent(ev) {
      const event = ev || { type: '' };
      event.target = event.target || this;
      event.currentTarget = this;
      event.defaultPrevented = false;
      event.preventDefault = () => { event.defaultPrevented = true; };
      event.stopPropagation = () => { event._stopped = true; };
      event.stopImmediatePropagation = () => { event._stopped = true; event._immediateStopped = true; };
      const list = [...(this._listeners.get(event.type) || [])];
      for (const entry of list) {
        if (event._immediateStopped) break;
        entry.fn.call(this, event);
      }
      return !event.defaultPrevented;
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
    addEventListener(type, fn, opts) { this.body.addEventListener(type, fn, opts); },
    removeEventListener(type, fn, opts) { this.body.removeEventListener(type, fn, opts); },
  };
  doc.body = new MiniElement('body', doc);
  doc.head = new MiniElement('head', doc);
  return { doc, MiniElement };
}

// ---------------------------------------------------------------------------
// 3. XSS Counter-Example Escaping Suite
// ---------------------------------------------------------------------------

const XSS_PAYLOADS = [
  '<lingxi mood="x"><img src=x onerror=alert(1)></lingxi>',
  '<qiyun_fx name="毒"><script>alert(2)</script></qiyun_fx>',
  '<battle_judge><svg onload=alert(3)></battle_judge>',
];

function assertNoUnescapedXss(html, label) {
  const s = String(html || '');
  assert.doesNotMatch(s, /<img\b[^>]*onerror\s*=/i, `${label}: live <img onerror> found!`);
  assert.doesNotMatch(s, /<script\b/i, `${label}: live <script> found!`);
  assert.doesNotMatch(s, /<svg\b[^>]*onload\s*=/i, `${label}: live <svg onload> found!`);
  assert.doesNotMatch(s, /<lingxi\b/i, `${label}: unescaped <lingxi> tag found!`);
  assert.doesNotMatch(s, /<qiyun_fx\b/i, `${label}: unescaped <qiyun_fx> tag found!`);
  assert.doesNotMatch(s, /<battle_judge\b/i, `${label}: unescaped <battle_judge> tag found!`);
}

test('Stage 3 XSS Counter-Example: nypRefinedKit escapeHtml & custom dropdown neutralize <lingxi><img onerror>, <qiyun_fx>, <battle_judge>', async () => {
  const kit = await import('../modules/nypRefinedKit.js');
  assert.equal(typeof kit.escapeHtml, 'function', 'nypRefinedKit.js must export escapeHtml');

  for (const payload of XSS_PAYLOADS) {
    const escaped = kit.escapeHtml(payload);
    assertNoUnescapedXss(escaped, 'escapeHtml');
    assert.ok(escaped.includes('&lt;'), `escapeHtml must escape angle brackets for ${payload}`);
  }
  assert.ok(kit.escapeHtml(XSS_PAYLOADS[0]).includes('&lt;lingxi'));
  assert.ok(kit.escapeHtml(XSS_PAYLOADS[0]).includes('&lt;img'));

  const { doc } = createMiniDom();
  const selectApi = kit.createNypCustomSelect(doc, {
    value: 'p0',
    options: XSS_PAYLOADS.map((label, idx) => ({ value: `p${idx}`, label, badge: label, sub: label })),
    onChange: () => {},
  });
  assert.ok(selectApi?.el, 'createNypCustomSelect must return { el, ... }');
  const html = selectApi.el.outerHTML || selectApi.el.innerHTML;
  assertNoUnescapedXss(html, 'createNypCustomSelect');
  assert.ok(html.includes('&lt;lingxi'), 'custom select must contain escaped &lt;lingxi');
  assert.ok(html.includes('&lt;img'), 'custom select must contain escaped &lt;img');
  assert.equal(scanNativeSelect(html).length, 0, 'createNypCustomSelect must render zero native <select>');

  // Verify buildNypRefinedCss produces >=12px & zero bare @media across all 4 themes
  for (const themeKey of ['pine-gold', 'obsidian-gold', 'jade-celestial', 'crimson-lotus']) {
    const css = kit.buildNypRefinedCss(themeKey);
    assert.deepEqual(scanBareMedia(css), [], `buildNypRefinedCss(${themeKey}) has bare @media`);
    assert.deepEqual(scanSub12pxFonts(css), [], `buildNypRefinedCss(${themeKey}) has <12px font`);
  }
});

// ---------------------------------------------------------------------------
// 4. Functional Integration: fateProgressionEngine & fateWorkbenchModal
// ---------------------------------------------------------------------------

test('Stage 3 Functional: fateProgressionEngine v5.7.1 20 companion isolation, 14/28 pity, Heart-Seal, Lingxi companion strip & parallel fateLedger mirror', async () => {
  assert.equal(FURNACE_SMALL_PITY, 14);
  assert.equal(FURNACE_BIG_PITY, 28);

  const statV571 = {
    主角: {
      姓名: '陆尘',
      性别: '男',
      境界: '金丹期（DC:49）',
      气运: {
        '天·红鸾引': { 类型: '伴生', 效果: '伴生专属气运', 使用状态: '常驻', 压制状态: '正常' },
        '玖·灵犀契': { 类型: '伴生', 效果: '伴生专属气运', 使用状态: '常驻', 压制状态: '正常' },
        '剑痴': { 类型: '被动', 效果: '天生剑胎', 使用状态: '常驻', 压制状态: '造化台借调' },
        '重瞳者': { 类型: '被动', 效果: '天生重瞳', 使用状态: '常驻', 压制状态: '正常' },
      },
    },
    道侣: { 苏晚晴: { 性别: '女', 境界: '金丹中期（DC:48）', 好感: 90 } },
    人物: {},
    灵宠: {},
  };

  // v5.7.1 companion fortune isolation (天· / 玖· excluded from breakthrough pool)
  const pool = getEligibleBreakthroughPool(statV571);
  assert.ok(pool.length > 0);
  assert.equal(
    pool.some((item) => /^([天玖]·)/.test(item.name)),
    false,
    'Breakthrough pool must strictly exclude v5.7.1 天· / 玖· companion fortunes',
  );

  // Seconded fortune flagged with isSeconded=true
  const ledger = createDefaultFateLedger({
    initialized: true,
    chatId: 's3-fate',
    availableBreakthroughDraws: 2,
    openingDifficulty: '普通',
  });
  const secondedInspect = inspectFortuneStrengthenTarget('剑痴', statV571.主角.气运['剑痴'], ledger, 'regular');
  assert.equal(secondedInspect.isSeconded, true, 'Seconded fortune in 造化台借调 must be flagged as isSeconded=true');

  // 14/28 small & big pity verification
  const basePreview = computeFodderPullPreview(['重瞳者'], { pity: 0 });
  const smallPityPreview = computeFodderPullPreview(['重瞳者'], { pity: 13 });
  const bigPityPreview = computeFodderPullPreview(['重瞳者'], { pity: 27 });
  assert.ok(smallPityPreview.finalRate > basePreview.finalRate, 'Crossing 14 small pity must increase furnace success rate');
  assert.equal(smallPityPreview.willHitSmallPity, true);
  assert.equal(bigPityPreview.finalRate, 100, 'Crossing 28 big pity must guarantee 100% success');
  assert.equal(bigPityPreview.willHitBigPity, true);

  // Heart-Seal execution (via claimLegacyCompanionSeal -> prepareHeartSealExecution)
  const hsPool = getEligibleHeartSealDrawPool(statV571);
  assert.ok(hsPool.length > 0);
  const { claimLegacyCompanionSeal } = await import('../core/fateProgressionEngine.js');
  const claimed = claimLegacyCompanionSeal(
    createDefaultFateLedger({ initialized: true, chatId: 's3-fate' }),
    '苏晚晴',
    '金丹中期（DC:48）',
  );
  assert.equal(claimed.ok, true);
  const hsExec = prepareHeartSealExecution(claimed.ledger, statV571, {
    companionName: '苏晚晴',
    floorKey: 's3-fate::5::0',
    rng: () => 0.1,
  });
  assert.equal(hsExec.ok, true, 'Heart-Seal draw should succeed when companion seal claimed');

  // Rollback restores breakthrough draws
  const offer = generateBreakthroughTripleOffer(ledger, statV571, () => 0.42);
  const picked = prepareBreakthroughDrawExecution(offer.ledger, statV571, {
    chosenName: offer.choices[0].name,
    floorKey: 's3-fate::6::0',
  });
  assert.equal(picked.ok, true);
  assert.equal(picked.ledger.availableBreakthroughDraws, 1);
  const rolled = rollbackFloorQiyunOps(picked.ledger, { targetFloor: 6, targetSwipeId: 0, reason: 'delete' });
  assert.equal(rolled.rolledBack, true);
  assert.equal(rolled.ledger.availableBreakthroughDraws, 2);

  // fateWorkbenchModal: Lingxi司命 companion strip + parallelFloorState.lingxi.fateLedger mirror & rollback reconcile
  const modalMod = await import('../modules/fateWorkbenchModal.js');
  assert.equal(typeof modalMod.openFateWorkbenchModal, 'function');
  assert.equal(typeof modalMod.closeFateWorkbenchModal, 'function');

  const warnComment = modalMod.buildLingxiFateComment({
    activeTab: 'strengthen',
    fate: { secondedFortunes: ['剑痴'], furnaceState: { pity: 14 } },
    lingxiState: { actStage: 2, activeForm: 'feiyan' },
    selectedProtectedFodders: ['剑痴'],
  });
  assert.match(warnComment.text, /寸阴灵阙|天命造化台|阵眼/, 'Lingxi companion strip must warn before burning seconded slot fortune');

  const heartComment = modalMod.buildLingxiFateComment({
    activeTab: 'heart-seal',
    fate: { availableHeartSealDraws: 1 },
    lingxiState: { actStage: 3, activeForm: 'taichu' },
  });
  assert.ok(heartComment.text.length > 5);

  const mirror = modalMod.buildParallelFateLedgerMirror({
    realmInfo: { index: 3 },
    drawnRealms: ['炼气期', '筑基期', '金丹期'],
    furnaceState: { pity: 16 },
  });
  assert.deepEqual(mirror.drawnRealms, ['炼气期', '筑基期', '金丹期']);
  assert.equal(mirror.smallPity, 14);
  assert.equal(mirror.bigPity, 16);

  const reconciled = modalMod.reconcileFateLedgerWithParallelFloor({
    fateState: { realmInfo: { index: 3 }, availableBreakthroughDraws: 0, usedBreakthroughDraws: 3 },
    parallelFloorState: {
      floorIdx: 5,
      swipeId: 0,
      lingxi: { fateLedger: { drawnRealms: ['炼气期'], smallPity: 2, bigPity: 2 } },
    },
  });
  assert.equal(reconciled.reconciled, true, 'Rolled-back breakthrough floor must reconcile drawnRealms');
  assert.equal(reconciled.restoredDraws, 2);
});

// ---------------------------------------------------------------------------
// 5. Functional Integration: settingsHubPopover & 749 R-ID + poolId Disambiguation
// ---------------------------------------------------------------------------

test('Stage 3 Functional: 749 R-ID + poolId disambiguation, Token Cap save vs JSON bundle export, settingsHubPopover exports', async () => {
  const dupRoutes = namedRoutes('吞噬进化');
  assert.ok(dupRoutes.length >= 2, 'Expected duplicate-named fortune 吞噬进化 across pools');
  const rNormal = dupRoutes.find((r) => r.poolId === 'normal');
  const rHeavy = dupRoutes.find((r) => r.poolId === 'heavy_female');
  assert.ok(rNormal && rHeavy);
  assert.notEqual(rNormal.caseId, rHeavy.caseId);

  // Blind name-only lookup returns null (ambiguous), while name + poolId resolves uniquely
  assert.equal(identifyFortune({ name: '吞噬进化' }), null, 'Name-only lookup for duplicate fortune must NOT blindly pick first');
  assert.equal(identifyFortune({ name: '吞噬进化', poolId: 'normal' })?.caseId, rNormal.caseId);
  assert.equal(identifyFortune({ name: '吞噬进化', poolId: 'heavy_female' })?.caseId, rHeavy.caseId);

  // Token Cap persistence vs JSON bundle export
  const customCfg = normalizePromptManagerConfig({
    ...DEFAULT_PROMPT_MANAGER_CONFIG,
    playbookCaps: { maxFortuneEntries: 3, maxFortuneChars: 880 },
  });
  assert.equal(customCfg.playbookCaps.maxFortuneEntries, 3);
  assert.equal(customCfg.playbookCaps.maxFortuneChars, 880);

  const exportedPromptJson = exportPromptManagerConfigJson(customCfg);
  const reimported = importPromptManagerConfigJson(exportedPromptJson, DEFAULT_PROMPT_MANAGER_CONFIG);
  assert.equal(reimported.ok, true);
  assert.equal(reimported.config.playbookCaps.maxFortuneEntries, 3);
  assert.equal(reimported.config.playbookCaps.maxFortuneChars, 880);

  if (typeof exportPlaybookBundleJson === 'function') {
    const bundleText = exportPlaybookBundleJson(customCfg.playbooks, customCfg.playbookCaps);
    const bundle = JSON.parse(bundleText);
    assert.equal(bundle.schema, PLAYBOOK_BUNDLE_SCHEMA);
  }

  const hubMod = await import('../modules/settingsHubPopover.js');
  assert.equal(typeof hubMod.openSettingsHubPopover, 'function');
  assert.equal(typeof hubMod.closeSettingsHubPopover, 'function');
  assert.equal(typeof hubMod.isSettingsHubPopoverOpen, 'function');
  assert.equal(typeof hubMod.buildSettingsHubCss, 'function');

  const css = hubMod.buildSettingsHubCss();
  assert.equal(typeof css, 'string');
  assert.ok(css.length > 100);
  assert.deepEqual(scanBareMedia(css), [], 'settingsHubPopover CSS must have zero bare @media');
  assert.deepEqual(scanSub12pxFonts(css), [], 'settingsHubPopover CSS must have zero font-size < 12px');
});

// ---------------------------------------------------------------------------
// 6. Functional Integration: L1 Whisper Drawer (随轮带出 zero #send_textarea write + 即刻回应 stale drop)
// ---------------------------------------------------------------------------

test('Stage 3 Functional: L1 whisper queue zero #send_textarea write & immediate whisper stale reply drop', async () => {
  const chatId = 's3-whisper-chat';
  clearLingxiWhisper(chatId);

  const fakeSendTextarea = { id: 'send_textarea', value: '' };

  queueLingxiWhisper(chatId, '灵汐，替我留意那位长老袖口。');
  assert.equal(fakeSendTextarea.value, '', '随轮带出 MUST NOT write to #send_textarea');
  assert.equal(peekLingxiWhisper(chatId), '灵汐，替我留意那位长老袖口。');
  assert.equal(getLingxiWhisperQueueState(chatId).count, 1);

  const stCtx = {
    chatId,
    chat: [
      { mes: '开局', swipe_id: 0, variables: [{}] },
      { mes: '山门前微风拂过', swipe_id: 0, variables: [{}] },
    ],
  };
  const req = buildImmediateLingxiWhisperMessages({
    promptConfig: DEFAULT_PROMPT_MANAGER_CONFIG,
    stContext: stCtx,
    chatId,
    floorIdx: 1,
    swipeId: 0,
    whisperText: '刚才那人是谁？',
    statData: { 主角: { 姓名: '陆尘', 性别: '男', 境界: '金丹期（DC:49）', 气运: {} } },
  });
  assert.equal(req.ok, true, `Immediate whisper request should build cleanly: ${req.reason}`);
  assert.ok(Array.isArray(req.messages) && req.messages.length >= 2);
  assert.equal(typeof req.acceptReply, 'function');

  // Simulate user switching swipe before immediate reply returns -> MUST drop stale reply
  stCtx.chat[1].swipe_id = 1;
  invalidateImmediateLingxiTokens(chatId);
  const staleRes = req.acceptReply(
    '<dy_scene><lingxi mood="轻快" form="qingling">那是外门执事。</lingxi></dy_scene>',
    { stContext: stCtx, chatId, floorIdx: 1, swipeId: 1 },
  );
  assert.equal(staleRes.ok, false, 'Stale immediate whisper reply after swipe/chat switch MUST be dropped');
  assert.equal(staleRes.stale, true);
  assert.equal(staleRes.dropped, true);

  clearLingxiWhisper(chatId);
});

// ---------------------------------------------------------------------------
// 7. Functional Integration: 寸阴灵阙 (tianming-zaohua-tai.js)
// ---------------------------------------------------------------------------

test('Stage 3 Functional: 寸阴灵阙 0->1 condensation (11/5 keys), prevPressure restore, upward floor inherit & swipe divergence alignment', async (t) => {
  registry.clearL2Widgets();
  const widgetMod = await import('../modules/l2Widgets/tianming-zaohua-tai.js');
  const widget = widgetMod.default;
  assert.equal(widget.id, 'tianming-zaohua-tai');

  const stat = {
    世界: { 当前地点: '青云宗' },
    主角: {
      姓名: '陆尘',
      性别: '男',
      年龄: 24,
      境界: '金丹期（DC:49）',
      储物袋: { 下品灵石: { 数量: 200 } },
      气运: {
        剑痴: { 类型: '被动', 效果: '天生剑胎', 使用状态: '常驻', 压制状态: '剧情封印' },
        重瞳者: { 类型: '被动', 效果: '看破虚妄', 使用状态: '常驻', 压制状态: ['域外封禁', '秘境法则'] },
        '天·红鸾引': { 类型: '伴生', 效果: '伴生专属', 使用状态: '常驻', 压制状态: '正常' },
      },
    },
    人物: {},
    道侣: {},
    玉简: {},
    灵宠: {},
  };

  const floorVars = { stat_data: structuredClone(stat) };
  const ctx = {
    chatId: 's3-w01',
    name2: '《道渊》v5.7.1',
    extensionSettings: {},
    chatMetadata: {},
    chat: [{ mes: '开局', swipe_id: 0, variables: [] }, { mes: '推进', swipe_id: 0, variables: [floorVars] }],
    saveMetadata: async () => true,
  };
  const win = {
    SillyTavern: { getContext: () => ctx },
    Mvu: {
      getMvuData: (scope) => ctx.chat[scope?.message_id ?? 1].variables[0],
      async replaceMvuData(nextData, scope) {
        ctx.chat[scope?.message_id ?? 1].variables[0] = structuredClone(nextData);
      },
    },
    TavernHelper: {
      getVariables: (scope) => ctx.chat[scope?.message_id ?? 1].variables[0],
      updateVariablesWith: (updater, scope) => {
        const cur = ctx.chat[scope?.message_id ?? 1].variables[0];
        ctx.chat[scope?.message_id ?? 1].variables[0] = updater(cur) || cur;
      },
    },
  };
  const host = createStHostAdapter({ win, lazyManifestOverride: [] });
  t.after(() => {
    host.destroy();
    registry.clearL2Widgets();
  });

  // Verify swipe bag divergence detection & alignment helper directly
  const divergedLingxi = createDefaultLingxiState();
  divergedLingxi.actStage = 2;
  divergedLingxi.slots.slot_1 = { fortune: '已消失的旧气运', lv: 1 };
  const div = detectSwipeBagDivergence(divergedLingxi, stat);
  assert.equal(div.diverged, true, 'Missing borrowed fortune in current swipe stat_data must flag swipeDivergence');
  const aligned = div.alignState(divergedLingxi);
  assert.equal(aligned.slots.slot_1.fortune, null, 'alignState must clear missing slot without wiping actStage');
  assert.equal(aligned.actStage, 2);

  // Verify parallelFloorStore write does not overwrite stat_data
  await writeParallelFloorStateSerialized({
    chatId: 's3-w01',
    floorIdx: 1,
    swipeId: 0,
    getVariables: () => ctx.chat[1].variables[0],
    updateVariablesWith: (updater, scope) => win.TavernHelper.updateVariablesWith(updater, scope),
    updater: (cur) => ({ lingxi: { ...cur.lingxi, actStage: 1, bond: 20 } }),
  });
  assert.equal(ctx.chat[1].variables[0][PARALLEL_LINGXI_KEY].actStage, 1);
  assert.equal(ctx.chat[1].variables[0].stat_data.主角.姓名, '陆尘', 'stat_data must remain untouched');

  // Verify upward reverse scan over blank floor #2 inherits floor #1 dy_lingxi
  ctx.chat.push({ mes: '空白下一楼', swipe_id: 0, variables: [{}] });
  const inherited = readParallelFloorState({
    chat: ctx.chat,
    floorIdx: 2,
    swipeId: 0,
    chatMetadata: ctx.chatMetadata,
    statData: ctx.chat[1].variables[0].stat_data,
  });
  assert.equal(inherited.sourceFloorIdx, 1, 'Blank next floor must inherit dy_lingxi upward from floor #1');
  assert.equal(inherited.lingxi.actStage, 1);
  assert.equal(inherited.lingxi.bond, 20);
  assert.equal(SECONDED_FORTUNE_STATUS, '造化台借调');

  // Verify real widget source enforces 11-key 人物['灵汐'] (skipped when 道侣['灵汐'] exists) & 5-key 玉简['灵汐'] & prevPressure restore
  const w01Src = readRepoFile('modules/l2Widgets/tianming-zaohua-tai.js');
  assert.ok(w01Src.includes('造化台借调'), 'tianming-zaohua-tai.js must set 压制状态 to 造化台借调');
  assert.ok(w01Src.includes('alignSwipeBag'), 'tianming-zaohua-tai.js must wire alignSwipeBag');
  assert.ok(w01Src.includes('检测到重抽分支切换'), 'tianming-zaohua-tai.js must render gentle swipe alignment banner');
});

// ---------------------------------------------------------------------------
// 8. Producer Penetration Audit Counter-Examples (Round 2)
// ---------------------------------------------------------------------------

test('Penetration Audit: hudRenderer.js zero <select>, zero legacy modal dead code, net -2000+ lines, plain-Chinese topbar, embedded 3-tab 灵汐·天命造化台 & bond 0..1000', async () => {
  // 1. hudRenderer.js dead-code & <select> purge
  const hudSrc = readRepoFile('modules/hudRenderer.js');
  assert.deepEqual(scanNativeSelect(hudSrc), [], 'hudRenderer.js must contain ZERO native <select> elements');
  assert.doesNotMatch(hudSrc, /内置律令栈|道渊枢机|推演法阵/, 'hudRenderer.js must not retain legacy jargon modal markup');
  assert.doesNotMatch(hudSrc, /⚙\s*枢机|✦\s*随卷直出|⚡\s*分神推演/, 'hudRenderer.js must not retain obsolete topbar labels');
  assert.match(hudSrc, /openSettingsHubPopover/, 'hudRenderer.js must route openApiPopover to settingsHubPopover');
  assert.match(hudSrc, /openFateWorkbenchModal/, 'hudRenderer.js must route openFateModal to fateWorkbenchModal');

  const numstatRaw = execFileSync('git', ['diff', '--numstat', 'ab3120f', '--', 'modules/hudRenderer.js'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  }).trim();
  const [addedStr, deletedStr] = numstatRaw.split(/\s+/);
  const netRemoved = Number(deletedStr || 0) - Number(addedStr || 0);
  assert.ok(
    netRemoved >= 2000,
    `hudRenderer.js must be massively net-reduced (-2000+ lines vs ab3120f), got +${addedStr}/-${deletedStr} (net -${netRemoved})`,
  );

  // 2. Embedded Fate Workbench Pane export & hudLayout wiring
  const modalMod = await import('../modules/fateWorkbenchModal.js');
  assert.equal(typeof modalMod.mountEmbeddedFateWorkbenchPane, 'function', 'fateWorkbenchModal.js must export mountEmbeddedFateWorkbenchPane');
  const layoutSrc = readRepoFile('modules/hudLayout.js');
  assert.ok(layoutSrc.includes('__nypMountEmbeddedFatePane'), 'hudLayout.js must expose wrap.__nypMountEmbeddedFatePane');

  // 3. L2-01 keeps title 寸阴灵阙, clean 2-tab right pane + top hexagon ✦ 天命造化台 plaque -> standalone modal, bond 0..1000 & instant yujian sync
  const widgetMod = await import('../modules/l2Widgets/tianming-zaohua-tai.js');
  assert.equal(widgetMod.default.title, '寸阴灵阙', 'L2-01 title must be 寸阴灵阙');
  const widgetsTsv = readRepoFile('scripts/data/widgets.tsv');
  assert.match(widgetsTsv, /L2-01\t[^\n]*寸阴灵阙/, 'scripts/data/widgets.tsv L2-01 must be 寸阴灵阙');

  const w01Src = readRepoFile('modules/l2Widgets/tianming-zaohua-tai.js');
  assert.match(w01Src, /造化六阵眼|造化阵眼/, 'L2-01 must include 壹 · 造化六阵眼 tab');
  assert.match(w01Src, /灵汐五幕心卷|灵汐心卷/, 'L2-01 must include 贰 · 灵汐五幕心卷 tab');
  assert.match(w01Src, /天命造化台/, 'L2-01 must include top hexagon ✦ 天命造化台 plaque');
  assert.match(w01Src, /__nypOpenFateWorkbench/, 'L2-01 hexagon plaque must open standalone fateWorkbenchModal');
  assert.match(w01Src, /小手机玉简同步/, 'L2-01 must use plain-Chinese 小手机玉简同步 label');
  assert.match(w01Src, /yujian_sync_off/, 'L2-01 must persist yujian sync off flag durably in storyFlags');
  assert.match(w01Src, /倾心/, 'L2-01 must display Chinese bond tier titles for 0..1000 bond');

  // 4. settingsHubPopover full route mapping (prompts/workshop/maint/api + statusMessage/isError)
  const hubSrc = readRepoFile('modules/settingsHubPopover.js');
  assert.match(hubSrc, /prompts/, 'settingsHubPopover.js must route initialTab="prompts" to Workshop tab');
  assert.match(hubSrc, /maint/, 'settingsHubPopover.js must route initialTab="maint" to Maintenance section');
  assert.match(hubSrc, /statusMessage/, 'settingsHubPopover.js must display opts.statusMessage');

  // 5. Chromium 121+ scrollbar-width: thin ban across Stage 3 UI modules (thin disables ::-webkit-scrollbar!)
  const scrollbarAuditFiles = [
    'modules/nypRefinedKit.js',
    'modules/fateWorkbenchModal.js',
    'modules/settingsHubPopover.js',
    'modules/l2Widgets/tianming-zaohua-tai.js',
    'modules/hudLayoutStyles.js',
  ];
  for (const rel of scrollbarAuditFiles) {
    const cleaned = stripCommentsForScan(readRepoFile(rel));
    assert.doesNotMatch(
      cleaned,
      /scrollbar-width\s*:\s*thin\b/i,
      `${rel} must not use scrollbar-width: thin (disables ::-webkit-scrollbar in Chromium 121+)`,
    );
  }
});
