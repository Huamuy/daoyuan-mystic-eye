import test from 'node:test';
import assert from 'node:assert/strict';
import { createPortraitManager, buildLingxiPortraitCandidateChain,
  DAOYUAN_IMAGES_CACHE_KEY, OFFICIAL_IMAGES_URLS } from '../modules/portraitManager.js';
import { isLazyWidgetLoaded, getLazyWidgetStatusList, ensureUnlockedLazyWidgets, subscribeLazyWidgetStatus } from '../core/l2WidgetLazyLoader.js';
import { L2_WIDGET_LAZY_MANIFEST as manifest } from '../modules/l2Widgets/index.js';

test('only ready states count towards loaded widgets', () => {
  const states = ['loaded', 'loaded-cloud', 'loaded-local', 'loading', 'error', 'dormant'];
  assert.deepEqual(states.map(state => isLazyWidgetLoaded({ state })), [true, true, true, false, false, false]);
});

test('all four bundled widgets register with a local badge', async () => {
  const observed = new Map();
  const unsubscribe = subscribeLazyWidgetStatus(({ id, status }) => {
    if (isLazyWidgetLoaded(status)) {
      observed.set(id, getLazyWidgetStatusList(manifest).find(item => item.id === id)?.state);
    }
  });
  const result = await ensureUnlockedLazyWidgets({ manifest, forceLoadAll: true }).finally(unsubscribe);
  assert.deepEqual(result.failed, []);
  assert.deepEqual([...observed.values()], Array(4).fill('loaded-local'));
  const statuses = getLazyWidgetStatusList(manifest);
  assert.equal(statuses.filter(isLazyWidgetLoaded).length, 4);
  assert.ok(statuses.every(s => s.state === 'loaded-local'));
});

for (const [form, file] of [['taichu', 'lingxi.taichu.png.png'], ['qingling', 'lingxi.qingling.jpg']]) {
  test(form + ' tries current and archived images before the crest', () => {
    const pm = createPortraitManager({ disableRemoteFetch: true });
    const meta = { name: '灵汐', lingxiForm: form };
    const chain = buildLingxiPortraitCandidateChain(form).candidates;
    assert.ok(chain[0].endsWith('lingxi.' + form + '.png'));
    assert.ok(chain.some(x => x.endsWith('/' + file)));
    let result = pm.resolvePortraitForTarget(meta);
    for (const url of chain) {
      assert.equal(result.url, url);
      result = pm.evictDeadLocalBlobAndHeal(result.url, meta);
    }
    assert.equal(result.sourceType, 'fallback');
    assert.match(result.url, /nyp-crest-svg/);
    pm.destroy();
  });
}

test('custom Lingxi image wins without contaminating other forms', () => {
  const url = 'https://example.org/profile.png';
  const pm = createPortraitManager({ userDefaultPortraits: { lingxiTaichu: url } });
  assert.equal(pm.resolvePortraitForTarget({ name: '灵汐::taichu' }).url, url);
  assert.notEqual(pm.resolvePortraitForTarget({ name: '灵汐::feiyan' }).url, url);
  pm.destroy();
});

test('simultaneous scans share downloads, skip invalid mirrors and reuse cached variants offline', async () => {
  const storage = new Map();
  const win = { localStorage: { getItem: k => storage.get(k), setItem: (k, v) => storage.set(k, v) } };
  const calls = [];
  const urls = ['https://example.org/a.png', 'https://example.org/b.png'];
  const fetch = async url => {
    calls.push(url);
    if (url === OFFICIAL_IMAGES_URLS[0]) throw Error('timeout');
    if (url === OFFICIAL_IMAGES_URLS[1]) return new Response('not JSON');
    return Response.json({ data: { entities: { 沈青: { type: 'character', images: urls } } } });
  };
  const pm = createPortraitManager({ win, fetch });
  await Promise.all([pm.rescanAllPortraitSources(), pm.rescanAllPortraitSources()]);
  assert.deepEqual(calls, OFFICIAL_IMAGES_URLS);
  assert.ok(storage.has(DAOYUAN_IMAGES_CACHE_KEY));
  pm.destroy();
  const offline = createPortraitManager({ win, fetch });
  await offline.rescanAllPortraitSources();
  assert.equal(calls.length, 3);
  const meta = { name: '沈青' };
  assert.equal(offline.resolvePortraitForTarget(meta).url, urls[0]);
  assert.equal(offline.evictDeadLocalBlobAndHeal(urls[0], meta).url, urls[1]);
  assert.equal(offline.evictDeadLocalBlobAndHeal(urls[1], meta).sourceType, 'fallback');
  offline.destroy();
});

test('failed catalog mirrors are not repeatedly downloaded on every message', async () => {
  let calls = 0;
  const pm = createPortraitManager({ fetch: async () => { calls++; return new Response('', { status: 503 }); } });
  await pm.rescanAllPortraitSources();
  await pm.rescanAllPortraitSources();
  assert.equal(calls, OFFICIAL_IMAGES_URLS.length);
  pm.destroy();
});
