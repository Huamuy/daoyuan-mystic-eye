import test from 'node:test';
import assert from 'node:assert/strict';
import {
  registerHostAdapterCapabilities, destroyHostAdapterCapabilities, bindSessionToHost,
  readRealStWidgetBucketFromDisk, awaitCapturedHostSave,
} from '../modules/l2HostStoreCoordinator.js';
import { mobileSidePreference } from '../modules/hudWarmPreference.js';
import { currentNativeChat } from '../modules/tauriChat.js';
import { createStHostAdapter } from '../core/stHostAdapter.js';

function setup(t, group = false) {
  const old = { location: globalThis.location, fetch: globalThis.fetch };
  const meta = { daoyuan_l2_widgets_v1: { sample: {
    v2: { rev: 3, lastOpId: 'op', actionLedger: { chatId: 'A' } },
  } } };
  const ctx = {
    chatId: 'A', chatMetadata: structuredClone(meta), getRequestHeaders: () => ({}),
    characterId: 0, characters: [{ name: '道渊', avatar: 'card.1.png', chat: 'A' }],
    groupId: group ? '42' : null,
  };
  const calls = [];
  globalThis.location = { origin: 'https://tauri.localhost' };
  globalThis.fetch = async (url, opts) => {
    calls.push([url, JSON.parse(opts.body)]);
    return { ok: true, json: async () => [{ chat_metadata: structuredClone(meta) }] };
  };
  const handle = {
    ref: group ? { kind: 'group', chatId: 'A' } : { kind: 'character', characterId: 'card.1', fileName: 'A' },
    metadata: { get: async () => { calls.push('native'); return structuredClone(meta); } },
  };
  const sessionId = Symbol('chat');
  const hostRecord = registerHostAdapterCapabilities({
    getStContext: () => ctx, getNativeChat: () => ({ current: { handle: () => handle } }),
  });
  bindSessionToHost(sessionId, hostRecord);
  t.after(() => {
    destroyHostAdapterCapabilities(hostRecord);
    Object.assign(globalThis, old);
    if (!old.location) delete globalThis.location;
  });
  const read = () => readRealStWidgetBucketFromDisk(null, { widgetId: 'sample', sessionId });
  const verify = constraints => awaitCapturedHostSave({
    hostRecord, ctx, widgetId: 'sample', opId: 'op', originGroupId: ctx.groupId,
    captured: { invoked: true, saveKind: 'saveMetadata', saveResult: undefined },
    rollbackIfOwned: () => calls.push('rollback'),
  }, { expectedChatId: 'A', expectedRev: 3, ...constraints });
  return { hostRecord, ctx, handle, meta, calls, read, verify, sessionId };
}

for (const group of [true, false]) {
  test(`TT ${group ? 'group' : 'character'} checks each save and resave without fetching chat history`, async t => {
    const { read, verify, calls, meta } = setup(t, group);
    assert.deepEqual((await read()).meta, meta);
    assert.equal((await verify()).persistenceStatus, 'confirmed');
    assert.deepEqual(calls, ['native', 'native']);
    assert.equal((await verify({ expectedRev: 4 })).ok, false);
    assert.equal((await verify({ verifyDiskBucket: () => false })).ok, false);
    meta.daoyuan_l2_widgets_v1.sample.v2.actionLedger.chatId = 'B';
    assert.equal((await verify()).ok, false);
    meta.daoyuan_l2_widgets_v1.sample.v2.actionLedger.chatId = 'A';
    meta.daoyuan_l2_widgets_v1.sample.v2.lastOpId = 'old';
    assert.equal((await verify()).ok, false);
    assert.deepEqual(calls.slice(2), Array(4).fill(['native', 'rollback']).flat());
  });
}

test('the actual ST adapter resolves native capabilities lazily even without HTTP', async t => {
  const { ctx, handle, calls } = setup(t);
  delete ctx.getRequestHeaders;
  globalThis.location = { origin: 'tauri://localhost' };
  const win = { SillyTavern: { getContext: () => ctx } };
  const adapter = createStHostAdapter({ win, lazyManifestOverride: [] });
  t.after(() => adapter.destroy());
  const read = () => readRealStWidgetBucketFromDisk({ getWidgetState: adapter.getL2WidgetState }, { widgetId: 'sample' });
  assert.equal((await read()).supported, false);
  win.__TAURITAVERN__ = { api: { chat: { current: { handle: () => handle } } } };
  assert.equal((await read()).bucket.v2.rev, 3);
  handle.metadata.get = async () => null;
  assert.equal((await read()).ok, false);
  assert.deepEqual(calls, ['native']);
});

test('missing native API, live metadata, failed or invalid native reads use ordinary ST readback', async t => {
  const { ctx, hostRecord, handle, calls, read } = setup(t);
  for (const get of [() => ctx.chatMetadata, () => [], () => { throw Error('offline'); }, undefined]) {
    handle.metadata.get = get;
    assert.equal((await read()).ok, true);
  }
  hostRecord.getNativeChat = null;
  assert.equal((await read()).bucket.v2.rev, 3);
  assert.equal(calls.length, 5);
  assert.ok(calls.every(([path, body]) => path === '/api/chats/get' && body.file_name === 'A'));
});

test('timeout falls back once and ignores the late native response', async t => {
  const { handle, read, calls } = setup(t, true);
  let finish;
  handle.metadata.get = () => new Promise(resolve => { finish = resolve; });
  const result = await read();
  finish({});
  assert.equal(result.bucket.v2.rev, 3);
  assert.deepEqual(calls, [['/api/chats/group/get', { id: 'A' }]]);
});

test('same file on another card, a switched group or destroyed host cannot confirm a pending read', async t => {
  const { hostRecord, ctx, handle, meta, read, calls } = setup(t);
  handle.ref.characterId = 'other';
  assert.equal(currentNativeChat(hostRecord, ctx, 'A'), null);
  handle.ref.characterId = 'card.1';
  for (const change of [() => { ctx.characters[0].avatar = 'other.png'; },
    () => { ctx.groupId = 'new'; }, () => destroyHostAdapterCapabilities(hostRecord)]) {
    ctx.characters[0].avatar = 'card.1.png';
    ctx.groupId = null;
    handle.metadata.get = async () => { change(); return meta; };
    assert.equal((await read()).ok, false);
  }
  assert.deepEqual(calls, []);
});

test('same-named chats on separate cards do not share a hint or save a stale tap', async t => {
  const { hostRecord, ctx, handle, sessionId, calls } = setup(t);
  handle.store = { getJson: async () => 'right', setJson: value => calls.push(value) };
  const binding = { isDaoyuan: true, valid: () => true, chatId: 'A', sessionId };
  const pref = mobileSidePreference(binding);
  pref.remember('left');
  ctx.characters[0].avatar = 'another.png';
  handle.ref = { ...handle.ref, characterId: 'another' };
  handle.store = { getJson: async () => { throw Error('unavailable'); }, setJson: value => calls.push(value) };
  const next = mobileSidePreference(binding);
  await new Promise(resolve => setTimeout(resolve, 700));
  assert.equal(next.side, null);
  assert.notEqual(pref, next);
  assert.deepEqual(calls, []);
});

test('late hints cannot override taps and disposed adapters do not save queued preferences', async t => {
  const { hostRecord, handle, sessionId, calls } = setup(t);
  handle.store = { getJson: async () => 'right', setJson: value => calls.push(value) };
  const binding = { isDaoyuan: true, valid: () => true, chatId: 'A', sessionId };
  const pref = mobileSidePreference(binding);
  pref.remember('left');
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(mobileSidePreference(binding).side, 'left');
  destroyHostAdapterCapabilities(hostRecord);
  await new Promise(resolve => setTimeout(resolve, 700));
  assert.deepEqual(calls, []);
});
