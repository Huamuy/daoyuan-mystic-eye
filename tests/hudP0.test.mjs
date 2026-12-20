import assert from 'node:assert/strict';
import test from 'node:test';
import { createHudHost, isGeometryPatch } from '../core/hudHost.js';
import { createFortuneSession } from '../modules/fortuneSession.js';
import { getUnlockedL2Widgets as tabs } from '../modules/hudLayout.js';
import { clearL2Widgets, registerL2Widget, setL2WidgetDebugForceUnlock,
  createL2WidgetBridge, resolveWidgetAccess, buildActiveL2WidgetsPromptAddon } from '../modules/l2WidgetRegistry.js';
import scan from '../modules/l2Widgets/daoqu-yudie.js';

test('shell settings skip snapshots, registry redraw is coalesced and disposable', () => {
  const frames = new Map();
  let reads = 0, draws = 0, hydrated = 0, next = 0;
  const settings = { minimized: false };
  const host = createHudHost({
    getSnapshot: () => ({ floor: ++reads, settings }),
    getSettings: () => settings,
  }, {
    requestAnimationFrame(fn) { frames.set(++next, fn); return next; },
    cancelAnimationFrame(id) { frames.delete(id); },
  });
  const dispose = host.onLazyWidgetHydrated(() => { draws++; host.readHudSnapshot(true); });
  assert.equal(host.getSnapshot().settings, settings);
  assert.equal(reads, 0);
  assert.equal(isGeometryPatch({ minimized: false }), true);
  assert.equal(isGeometryPatch({ minimized: true, enabled: false }), false);
  const snap = host.getSnapshot();
  assert.deepEqual({ ...snap }, { floor: 1, settings });
  assert.equal(snap.floor, 1);
  assert.equal(host.getSnapshot().floor, 2);
  host.scheduleWidgetRefresh();
  host.scheduleWidgetRefresh(() => hydrated++);
  assert.equal(frames.size, 1);
  const fn = frames.get(next);
  frames.clear();
  fn();
  assert.deepEqual([reads, draws, hydrated], [3, 1, 1]);
  host.scheduleWidgetRefresh();
  host.readHudSnapshot(true);
  assert.equal(frames.size, 0);
  host.scheduleWidgetRefresh();
  dispose();
  assert.equal(frames.size, 0);
});

test('debug preview honors target, revocation, chat and widget lifetime without write or prompt access', async t => {
  t.after(() => { setL2WidgetDebugForceUnlock(false); clearL2Widgets(); });
  const session = createFortuneSession(() => {});
  const stat = { 主角: { 姓名: '云', 性别: '女', 年龄: 25, 气运: {} },
    人物: { 甲: { 性别: '女', 年龄: 26 }, 乙: { 性别: '男' }, 丙: {}, 丁: { 性别: '女', 年龄: '十七岁' } },
    灵宠: { 狐: { 性别: '女' } } };
  const attach = chatId => session.attach(stat, { isDaoyuan: true, chatId, floor: 1 });
  attach('A');
  let preview, writes = 0;
  const w = registerL2Widget({ ...scan, mount(_root, bridge) { preview = bridge; } });
  const visible = charName => tabs('char', stat, { charName }).some(row => row.id === w.id);
  const deps = { side: 'char', targetCharName: '甲', getStatData: () => stat,
    getWidgetState: () => ({ private: true }), setWidgetState: () => writes++ };
  assert.equal(visible('甲'), false);
  setL2WidgetDebugForceUnlock(true);
  assert.deepEqual(['甲','乙','丙','丁','狐','不存在'].map(visible), [true,false,false,false,false,false]);
  assert.equal(resolveWidgetAccess(w, stat, { ...deps, debugForceUnlock: true }).panel, false);
  assert.equal(buildActiveL2WidgetsPromptAddon({ statData: stat, hostDeps: deps, debugForceUnlock: true }), '');
  const original = createL2WidgetBridge(w, deps);
  w.mount({}, original, {});
  assert.ok(preview && preview !== original);
  assert.deepEqual(preview.getWidgetState(), {});
  preview.setWidgetState({ bad: 1 });
  assert.equal((await preview.enqueueAction({})).ok, false);
  assert.equal(writes, 0);
  attach('B');
  preview = null;
  w.mount({}, original, {});
  assert.equal(preview, null);
  const current = attach('B');
  current.apply(null);
  attach('B');
  assert.equal(visible('甲'), false);
  attach('C');
  assert.equal(visible('甲'), true);
  const stale = createL2WidgetBridge(w, deps);
  registerL2Widget(scan);
  w.mount({}, stale, {});
  assert.equal(preview, null);
  setL2WidgetDebugForceUnlock(false);
  assert.equal(visible('甲'), false);
});
