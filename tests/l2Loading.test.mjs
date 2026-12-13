import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { L2_WIDGET_LAZY_MANIFEST as manifest } from '../modules/l2Widgets/index.js';
import {
  clearL2Widgets, getL2Widget, listL2Widgets, resolveSupersededFortuneSets,
} from '../modules/l2WidgetRegistry.js';
import {
  evaluateWidgetModuleFromSource, fetchRemoteL2Manifest, getLazyWidgetStatusList, loadLazyWidgetByEntry,
  mergeLazyWidgetManifests, orderLazyWidgetTabs, readCachedWidgetScript, resetLazyLoaderRuntimeState,
} from '../core/l2WidgetLazyLoader.js';

const chat = manifest.find(m => m.id === 'xiuzhen-chat-group');
const key = `${chat.id}@${chat.version}`;
const code = await readFile(new URL('../' + chat.localChunkPath, import.meta.url), 'utf8');
const cloud = { ...chat, bundledLocal: false };
const missing = async () => { throw Error('missing'); };
const offline = async () => { throw Error('offline'); };
const stat = { 主角: { 气运: { 诸天聊天群: { 使用状态: '常驻' } } } };
const hidden = () => {
  const ctx = { isDaoyuan: true };
  // Registration alone no longer conceals the old panel. Simulate the
  // host confirming actual coverage, and also check the pre-render state.
  assert.equal(resolveSupersededFortuneSets(stat, ctx).supersededUserFortunes.size, 0);
  const coverage = new Map([[chat.id, { user: ['dy555_normal_211'] }]]);
  return resolveSupersededFortuneSets(stat, { ...ctx, coverage }).supersededUserFortunes.has('诸天聊天群');
};

beforeEach(() => {
  clearL2Widgets();
  resetLazyLoaderRuntimeState();
});

test('tab order follows the manifest even if the last widget finishes first, without touching external slots', async () => {
  const pair = manifest.filter(entry => ['daoqu-yudie', 'feiyin-lingqi'].includes(entry.id));
  for (const entry of [...pair].reverse()) {
    const result = await loadLazyWidgetByEntry(entry, { disableRemoteFallback: true });
    assert.ok(result.ok);
  }
  const [last, first] = listL2Widgets();
  const external = { id: 'test-external' };
  const tabs = Object.freeze([last, external, first]);
  assert.deepEqual(orderLazyWidgetTabs(tabs, manifest), [first, external, last]);
  assert.deepEqual(orderLazyWidgetTabs([last], manifest), [last]);
  assert.deepEqual(listL2Widgets(), [last, first]);
});

test('local chunk wins over cache and network, including concurrent requests', async t => {
  const fetchImpl = t.mock.fn(offline);
  const cacheStorage = { get: t.mock.fn() };
  const results = await Promise.all([1, 2].map(() => loadLazyWidgetByEntry(chat, { fetchImpl, cacheStorage })));
  assert.ok(results.every(r => r.ok && r.tier === 'local'));
  assert.equal(fetchImpl.mock.callCount(), 0);
  assert.equal(cacheStorage.get.mock.callCount(), 0);
  assert.equal(listL2Widgets().length, 1);
  assert.equal(hidden(), true);
});

test('missing chunk loads an intact same-version cache without a network request', async t => {
  const fetchImpl = t.mock.fn(offline);
  const cacheStorage = new Map([[key, { code }]]);
  const result = await loadLazyWidgetByEntry(chat, { importLocalChunk: missing, cacheStorage, fetchImpl, forceBlobFail: true });
  assert.equal(result.tier, 'idb-cache');
  assert.equal(result.evalMode, 'data-uri');
  assert.equal(getL2Widget(chat.id).version, chat.version);
  assert.equal(fetchImpl.mock.callCount(), 0);
});

test('old remote overrides keep their own identity and cannot hide built-ins when offline', async t => {
  const importLocalChunk = t.mock.fn(missing);
  const [identical] = mergeLazyWidgetManifests([chat], [cloud]);
  assert.equal(identical.bundledLocal, true);
  for (const old of [{ version: '0.1.0' }, { sha256: '1'.repeat(64) }]) {
    const [entry] = mergeLazyWidgetManifests([chat], [{ ...cloud, ...old }]);
    assert.equal(entry.bundledLocal, false);
    const result = await loadLazyWidgetByEntry(entry, { fetchImpl: offline, importLocalChunk, cacheStorage: new Map() });
    assert.equal(result.ok, false);
    assert.equal(getL2Widget(chat.id), null);
    assert.equal(hidden(), false);
  }
  assert.equal(importLocalChunk.mock.callCount(), 0);
});

test('bad cache and wrong response digest cannot replace built-ins or run module code', async t => {
  t.mock.method(console, 'warn', () => {});
  const altered = code.replace('诸天聊天群', '错误的标题');
  assert.notEqual(altered, code);
  const cacheStorage = new Map([[key, { code: altered, sha256: chat.sha256 }]]);
  const importModule = t.mock.fn();
  const result = await loadLazyWidgetByEntry(chat, {
    importLocalChunk: missing, cacheStorage, importModule, fetchImpl: async () => new Response(altered),
  });
  assert.equal(result.ok, false);
  assert.match(result.error, /SHA-256/);
  assert.equal(cacheStorage.has(key), false);
  assert.equal(importModule.mock.callCount(), 0);
  assert.equal(hidden(), false);
});

test('remote failover stores only a valid reply and purges old versions of the same id', async () => {
  const old = `${chat.id}@0.1.0`;
  const cacheStorage = new Map([[old, {}], ['other@1.0.0', {}]]);
  const replies = ['<!doctype html><html>404</html>', code + '\n', code];
  const result = await loadLazyWidgetByEntry(cloud, {
    cacheStorage, forceBlobFail: true, fetchImpl: async () => new Response(replies.shift()),
  });
  assert.equal(result.tier, 'remote-cdn');
  assert.equal(cacheStorage.get(key).code, code);
  assert.equal(cacheStorage.has(old), false);
  assert.equal(cacheStorage.has('other@1.0.0'), true);
  assert.equal(hidden(), true);
});

test('wrong id or version never registers another widget for the requested entry', async () => {
  const actual = (await import('../modules/l2Widgets/xiuzhen-chat-group.js')).default;
  for (const field of [{ id: 'different' }, { version: '0.0.1' }]) {
    const result = await loadLazyWidgetByEntry(chat, {
      importLocalChunk: async () => ({ default: { ...actual, ...field } }), disableRemoteFallback: true,
    });
    assert.equal(result.ok, false);
    await assert.rejects(evaluateWidgetModuleFromSource(code, { ...chat, ...field }, { forceBlobFail: true }));
    assert.equal(listL2Widgets().length, 0);
    assert.equal(hidden(), false);
  }
});

test('unavailable digest verification leaves the cache untouched and built-ins visible', async t => {
  t.mock.method(console, 'warn', () => {});
  const cacheStorage = new Map([[key, { code }]]);
  const result = await loadLazyWidgetByEntry(cloud, {
    cryptoObj: {}, cacheStorage, forceBlobFail: true, fetchImpl: async () => new Response(code),
  });
  assert.equal(result.ok, false);
  assert.equal(hidden(), false);
  assert.ok(cacheStorage.has(key));
});

test('cache write failure cannot turn a verified, registered module into an error', async t => {
  t.mock.method(console, 'warn', () => {});
  const cacheStorage = new Map([[`${chat.id}@0.1.0`, {}]]);
  cacheStorage.set = async () => { throw Error('quota'); };
  const result = await loadLazyWidgetByEntry(cloud, {
    cacheStorage, forceBlobFail: true, fetchImpl: async () => new Response(code),
  });
  assert.equal(result.ok, true);
  assert.equal(result.cached, false);
  assert.equal(cacheStorage.size, 1);
  assert.equal(getLazyWidgetStatusList([chat])[0].state, 'loaded-cloud');
  assert.equal(hidden(), true);
});

test('omitted metadata preserves local checksums while malformed hashes do not bypass verification', async t => {
  const older = { ...cloud, sha256: '', byteLength: 0 };
  const [entry] = mergeLazyWidgetManifests([chat], [older]);
  assert.equal(entry.bundledLocal, true);
  assert.equal(entry.sha256, chat.sha256);
  assert.equal(entry.byteLength, chat.byteLength);
  const broken = { ...cloud, sha256: 'truncated' };
  assert.deepEqual(mergeLazyWidgetManifests([chat], [broken]), [chat]);
  const sync = await fetchRemoteL2Manifest({}, {
    fetchImpl: async () => Response.json({ widgets: [manifest[0], broken] }),
  });
  assert.equal(sync.ok, false);
  assert.deepEqual(sync.entries, []);
  const fetchImpl = t.mock.fn(offline);
  const result = await loadLazyWidgetByEntry(broken, { fetchImpl });
  assert.equal(result.ok, false);
  assert.equal(fetchImpl.mock.callCount(), 0);
  assert.equal(hidden(), false);
});

test('blocked cache opens fall back promptly and close any late connection', { timeout: 2000 }, async t => {
  const warn = t.mock.method(console, 'warn', () => {});
  const close = t.mock.fn();
  const indexedDB = { open() {
    const request = { result: { close } };
    queueMicrotask(() => {
      request.onblocked();
      request.onsuccess();
    });
    return request;
  } };
  assert.equal(await readCachedWidgetScript(chat.id, chat.version, chat.sha256, { indexedDB }), null);
  assert.equal(close.mock.callCount(), 1);
  assert.equal(warn.mock.callCount(), 1);
});
