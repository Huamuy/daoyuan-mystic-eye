import test from 'node:test';
import assert from 'node:assert/strict';
import { collectRecentCharacterSidecars as collect, createFloorParser } from '../core/s012Protocol.js';
import { hasWindow, readWindow, recentInputs } from '../core/sidecarReadCache.js';
import { warmSidecars } from '../core/sidecarWarmup.js';

const tagged = name => '<MysticEyeData>' + JSON.stringify({
  在场: { [name]: { 状态: '正常' } }, l2Widgets: { demo: { nested: { n: 1 } } },
}) + '</MysticEyeData>';

test('cache hits only unchanged floors and rechecks aliases, hero, message identity and swipe', () => {
  const hero = { 姓名: '甲' };
  const chat = [{ mes: 'a', variables: [{ stat_data: { 主角: hero } }] },
    { is_user: true, mes: 'skip' }, { mes: 'b' }];
  let calls = 0;
  const read = (v = []) => readWindow(chat, v, recentInputs(chat, 0, 2), () => {
    calls++;
    return { parsed: null, source: 'none' };
  });
  read();
  read();
  assert.equal(calls, 2);
  chat[2].swipe_id = 1;
  read();
  assert.equal(calls, 3);
  chat[2].mes = 'c';
  read();
  assert.equal(calls, 4);
  chat[2] = { ...chat[2] };
  read();
  assert.equal(calls, 5);
  hero.姓名 = '乙';
  read();
  assert.equal(calls, 7);
  read(['new-widget']);
  assert.equal(calls, 9);
});

test('a cached parse never trusts a mutated consumer or masks changes in live fallback data', () => {
  const msg = { mes: tagged('甲'), swipe_id: 0 };
  const chat = [msg];
  const old = collect(chat, 0);
  old.l2Widgets.demo.nested.n = 42;
  msg.extra.nyp_mystic_eye['0'].l2Widgets.demo.nested.n = 43;
  assert.equal(collect(chat, 0).l2Widgets.demo.nested.n, 1);
  msg.mes = tagged('乙');
  assert.deepEqual(collect(chat, 0).currentFloorNames, ['乙']);
  msg.mes = '无标签';
  assert.equal(collect(chat, 0).latestFloorHasSidecar, false);
  msg.extra.nyp_mystic_eye['0'] = { 在场: { 丙: { 状态: '变更' } } };
  assert.deepEqual(collect(chat, 0).currentFloorNames, ['丙']);
  msg.swipe_id = 1;
  assert.deepEqual(collect(chat, 0).currentFloorNames, []);
  assert.deepEqual(collect([{ mes: tagged('丁') }], 0).currentFloorNames, ['丁']);
});

test('startup worker result cannot cross edits, cancellation, chat changes or synchronous reads', () => {
  let pending;
  class ControlledWorker {
    postMessage({ rows, vocabulary }) {
      const data = rows.map(createFloorParser(vocabulary));
      pending = () => this.onmessage({ data });
    }
    terminate() {}
  }
  for (const change of ['cancel','edit','swipe','chat','sync','same']) {
    const chat = Array.from({ length: 10 }, () => ({ mes: 'x'.repeat(27000) + tagged('甲') }));
    const ctx = { name2: '道渊', chatId: 'A', chat };
    const cancel = warmSidecars(() => ctx, ControlledWorker);
    assert.equal(typeof cancel, 'function');
    if (change === 'cancel') cancel();
    if (change === 'edit') chat[0].mes = tagged('乙');
    if (change === 'swipe') chat[0].swipe_id = 2;
    if (change === 'chat') ctx.chatId = 'B';
    if (change === 'sync') collect(chat, 9);
    pending();
    assert.equal(hasWindow(chat), ['sync','same'].includes(change), change);
    if (change !== 'sync') assert.equal(chat[0].extra, undefined);
    assert.deepEqual(collect(chat, 9), collect(structuredClone(chat), 9));
  }
});
