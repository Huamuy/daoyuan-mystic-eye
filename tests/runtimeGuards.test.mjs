import { test } from 'node:test';
import assert from 'node:assert/strict';
import { capturePointer, releasePointer, runCleanup } from '../core/runtimeGuards.js';
import { isProtectedStatusElement } from '../core/s012Protocol.js';
import { createPortraitManager, DAOYUAN_PORTRAIT_THEME_KEY } from '../modules/portraitManager.js';

const detail = 'private fixture value';
function fail() { throw new Error(detail); }

function collectWarnings(t) {
  const messages = [];
  t.mock.method(console, 'warn', (...args) => messages.push(args.join(' ')));
  t.after(() => assert.ok(messages.every(msg => !msg.includes(detail))));
  return messages;
}

test('cleanup catches throws and rejected promises once, then continues unloading', async t => {
  const warnings = collectWarnings(t);
  const next = t.mock.fn();
  runCleanup('test cleanup', fail);
  runCleanup('test cleanup', () => Promise.reject(new Error(detail)));
  runCleanup('test next', next);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(next.mock.callCount(), 1);
  assert.equal(warnings.length, 1);
});

test('unsupported, disconnected or already released pointers do not break the end of a drag', t => {
  const warnings = collectWarnings(t);
  const held = new Set();
  const el = {
    setPointerCapture: id => held.add(id),
    hasPointerCapture: id => held.has(id),
    releasePointerCapture: t.mock.fn(id => held.delete(id)),
  };
  assert.equal(capturePointer({}, 1), false);
  assert.equal(capturePointer(el, 2), true);
  releasePointer(el, 2);
  releasePointer(el, 2);
  assert.equal(el.releasePointerCapture.mock.callCount(), 1);
  assert.equal(capturePointer({ ...el, isConnected: false }, 2), false);
  const stale = () => { throw new DOMException(detail, 'NotFoundError'); };
  assert.equal(capturePointer({ setPointerCapture: stale }, 3), false);
  releasePointer({ releasePointerCapture: stale }, 3);
  assert.equal(warnings.length, 0);
  assert.equal(capturePointer({ setPointerCapture: fail }, 3), false);
  assert.equal(warnings.length, 1);
});

test('uninspectable status nodes stay protected without protecting plain paragraphs', () => {
  assert.equal(isProtectedStatusElement({ tagName: 'P', textContent: '正文' }), false);
  assert.equal(isProtectedStatusElement({ querySelector: () => ({ tagName: 'DETAILS' }) }), true);
  assert.equal(isProtectedStatusElement({ closest: () => ({}) }), true);
  assert.equal(isProtectedStatusElement({ querySelector: fail }), true);
  assert.equal(isProtectedStatusElement({ closest: fail }), true);
});

const url = 'https://example.org/p.png';
const name = '沈青';

test('blocked storage and bad themes fall back to memory without exposing values or repeating warnings', async t => {
  const warnings = collectWarnings(t);
  const win = {
    get indexedDB() { return fail(); },
    localStorage: { getItem: k => k === DAOYUAN_PORTRAIT_THEME_KEY ? '{' + detail : null },
  };
  const pm = createPortraitManager({ win, disableRemoteFetch: true });
  t.after(pm.destroy);
  for (let i = 0; i < 2; i++) {
    await pm.rescanAllPortraitSources(false);
    await pm.bindCustomPortraitUrl(name, url);
  }
  assert.equal(pm.resolvePortraitForTarget({ name }).url, url);
  assert.equal(warnings.filter(msg => msg.includes('主题')).length, 1);
  assert.equal(warnings.filter(msg => msg.includes('保存')).length, 1);
  assert.equal(warnings.length, new Set(warnings).size);
});

test('a failing catalog and malformed cache URL do not skip later cached portraits', async t => {
  const warnings = collectWarnings(t);
  const good = 'https://example.org/' + encodeURIComponent(name) + '.png';
  const win = {
    DaoyuanWorkshopAPI: { getImages: fail },
    DaoyuanStatusStorage: { getCatalog: async () => fail() },
    caches: {
      keys: async () => ['portrait-a', 'portrait-b'],
      open: async key => key === 'portrait-a' ? fail() : {
        keys: async () => [{ url: 'https://example.org/%XX.png' }, { url: good }],
      },
    },
    get portraitPools() { return fail(); },
    getImageLibraryState: fail,
  };
  const pm = createPortraitManager({ win, disableRemoteFetch: true, getStContext: fail });
  t.after(pm.destroy);
  await pm.rescanAllPortraitSources(false);
  const count = warnings.length;
  await pm.rescanAllPortraitSources(false);
  assert.ok(count >= 6);
  assert.equal(warnings.length, count);
  assert.equal(pm.resolvePortraitForTarget({ name }).url, good);
});

function mockIdb(db) {
  return {
    open() {
      const request = { result: db };
      queueMicrotask(() => request.onsuccess());
      return request;
    },
  };
}

test('aborted portrait transactions and failed reads always close the database', { timeout: 2000 }, async t => {
  const warnings = collectWarnings(t);
  const close = t.mock.fn();
  const indexedDB = mockIdb({
    close,
    transaction() {
      const tx = { objectStore: () => ({ openCursor: () => ({}), put() {}, get() { return {}; }, delete() {} }) };
      queueMicrotask(() => tx.onabort());
      return tx;
    },
  });
  const pm = createPortraitManager({ indexedDB, autoSniff: false });
  t.after(pm.destroy);
  await pm.rescanAllPortraitSources(false);
  await pm.bindCustomPortraitUrl(name, url);
  assert.equal(pm.resolvePortraitForTarget({ name }).url, url);
  assert.equal(await pm.hydrateLibraryEntry({ dbName: 'demo', storeName: 'portraits', rawKey: name }), '');
  await pm.deleteCustomPortrait(name);
  assert.notEqual(pm.resolvePortraitForTarget({ name }).url, url);
  assert.equal(close.mock.callCount(), 4);
  assert.ok(warnings.length >= 3);
});

test('a failed portrait delete still attempts other aliases and tolerates a close error', async t => {
  const warnings = collectWarnings(t);
  const attempted = [];
  const indexedDB = mockIdb({
    close: fail,
    transaction() {
      const tx = { objectStore: () => ({ delete(key) {
        attempted.push(key);
        if (attempted.length === 1) fail();
      } }) };
      queueMicrotask(() => tx.oncomplete());
      return tx;
    },
  });
  const pm = createPortraitManager({ indexedDB, autoSniff: false });
  t.after(pm.destroy);
  await pm.deleteCustomPortrait('__user__');
  assert.ok(attempted.length > 1);
  assert.ok(warnings.some(m => m.includes('关闭失败')));
});
