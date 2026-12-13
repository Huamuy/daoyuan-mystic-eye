import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { syncManifest } from '../scripts/sync-l2-manifest.mjs';
import { L2_WIDGET_LAZY_MANIFEST } from '../modules/l2Widgets/index.js';

test('bundled L2 declarations match the normalized widgets and exact checked-out bytes', async () => {
  const result = await syncManifest();
  assert.deepEqual(result.changes, []);
  assert.equal(result.count, L2_WIDGET_LAZY_MANIFEST.length);
  for (const entry of L2_WIDGET_LAZY_MANIFEST) {
    const bytes = await readFile(new URL('../' + entry.localChunkPath, import.meta.url));
    assert.equal(entry.byteLength, bytes.length);
    assert.equal(entry.sha256, createHash('sha256').update(bytes).digest('hex'));
  }
});

async function fixture(t, entries = 1) {
  const path = await mkdtemp(join(tmpdir(), 'daoyuan-l2-'));
  t.after(() => rm(path, { recursive: true, force: true }));
  const dir = pathToFileURL(path + sep);
  const index = new URL('index.js', dir);
  const chunk = new URL('demo.js', dir);
  const entry = { id: 'demo', localChunkPath: 'modules/l2Widgets/demo.js', remoteFile: 'remote.js', bundledLocal: true };
  const list = JSON.stringify(Array(entries).fill(entry), null, 2);
  const original = `// before\nexport const L2_WIDGET_LAZY_MANIFEST = ${list};\n// after\n`.replaceAll('\n', '\r\n');
  const source = "export default {id:'demo', title:' 星图 ', side:'user', matchFortunes:['云','云'], mount(){}};\r\n";
  await writeFile(index, original);
  await writeFile(chunk, source);
  return { dir, index, chunk, original, source };
}

test('check is read-only and write normalizes metadata without changing wrappers, paths or CRLF bytes', async t => {
  const { dir, index, chunk, original, source } = await fixture(t);
  assert.equal((await syncManifest({ dir })).changes.length, 1);
  assert.equal(await readFile(index, 'utf8'), original);
  await syncManifest({ dir, write: true });
  const updated = await readFile(index, 'utf8');
  assert.ok(updated.startsWith('// before\r\n') && updated.endsWith('];\r\n// after\r\n'));
  assert.doesNotMatch(updated, /(?<!\r)\n/);
  const [entry] = (await import(index.href)).L2_WIDGET_LAZY_MANIFEST;
  assert.equal(entry.title, '星图');
  assert.equal(entry.matchMode, 'any');
  assert.deepEqual(entry.matchFortunes, ['云']);
  assert.equal(entry.remoteFile, 'remote.js');
  assert.equal(entry.byteLength, Buffer.byteLength(source));
  assert.equal(entry.sha256, createHash('sha256').update(source).digest('hex'));
  assert.deepEqual((await syncManifest({ dir, write: true })).changes, []);
  assert.equal(await readFile(index, 'utf8'), updated);
  await writeFile(chunk, source.replace('星图', '浮云'));
  assert.deepEqual((await syncManifest({ dir })).changes[0].fields, ['title', 'sha256']);
});

test('duplicate, mismatched, invalid and unlisted modules never trigger a partial rewrite', async t => {
  const dup = await fixture(t, 2);
  await assert.rejects(syncManifest({ dir: dup.dir, write: true }), /重复/);
  assert.equal(await readFile(dup.index, 'utf8'), dup.original);
  const { dir, index, chunk, original, source } = await fixture(t);
  for (const bad of [source.replace("id:'demo'", "id:'other'"), 'export default {};', Buffer.from([0xff])]) {
    await writeFile(chunk, bad);
    await assert.rejects(syncManifest({ dir, write: true }));
    assert.equal(await readFile(index, 'utf8'), original);
  }
  await writeFile(chunk, source);
  await writeFile(new URL('unlisted.js', dir), source);
  await assert.rejects(syncManifest({ dir, write: true }), /未登记/);
  assert.equal(await readFile(index, 'utf8'), original);
});
