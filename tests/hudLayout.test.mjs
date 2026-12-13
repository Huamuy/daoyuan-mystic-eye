import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { computeHeavenlyDaoEffectiveDc } from '../core/s012Protocol.js';
import { formatCompactHudMeta } from '../modules/hudRenderer.js';
import { readDcTracks, renderDcSummary } from '../modules/hudLayout.js';
import { renderSymmetricDaoBodyCabin, renderUserAstrolabeInstrument } from '../modules/nypDualPaneCore.js';

const hero = {
  境界: '渡劫期（DC:182）',
  灵根: '天品灵根',
  气运: { '真·诸天聊天群': {}, 好感度显示: {} },
};

function assertDc(stats, expected) {
  const hd = computeHeavenlyDaoEffectiveDc({ 主角: stats });
  const copy = structuredClone(hd);
  assert.deepEqual(Object.values(readDcTracks({ heavenlyDao: hd })), expected);
  const short = renderDcSummary(hd);
  const full = renderUserAstrolabeInstrument({ heavenlyDao: hd });
  assert.deepEqual(short.match(/\d+/g).map(Number), expected);
  assert.deepEqual([...full.matchAll(/nyp-astro-track-num">(\d+)</g)].map(m => Number(m[1])), expected);
  assert.ok(full.includes('外物 ' + hd.normalExternalBonus + '/3'));
  assert.ok(full.includes(`常态 ${expected[0]} ＋ 气运 ${hd.fortuneSlotBonus} ＝ ${expected[1]}`));
  const remaining = 3 - hd.normalExternalBonus;
  assert.ok(full.includes(remaining ? `外物尚余 ${remaining} 格` : '已达满配'));
  assert.deepEqual(hd, copy);
  return full;
}

test('equipped sources count once in each DC track, up to three', () => {
  for (let n = 0; n <= 4; n++) {
    const 器物 = Object.fromEntries(Array.from({ length: n }, (_, i) => ['佩饰' + i, { 状态: '正常' }]));
    const bonus = Math.min(n, 3);
    const html = assertDc({ ...hero, 器物 }, [185 + bonus, 200 + bonus, 203]);
    assert.match(html, /<details class="nyp-dc-rules">/);
    assert.match(html, /同阶或破壁时，Δ0–3 可双向交锋/);
    assert.match(html, /Δ4–14[\s\S]*Δ15–29[\s\S]*Δ≥30/);
    assert.match(html, /燃40精血\+3/);
  }
});

test('the v5.6 chaos body differs from a normal active fortune and respects suppression', () => {
  const 效果 = '古今第一体质，万法不侵，亲和万道，未成仙已拥有镇压当世之力。';
  const 气运 = { '真·混沌体': { 效果 } };
  assertDc({ ...hero, 气运 }, [186, 201, 203]);
  气运['真·混沌体'].压制状态 = '压制';
  assertDc({ ...hero, 气运 }, [185, 185, 188]);
  assertDc({ ...hero, 气运: { ...hero.气运, ...气运 } }, [185, 200, 203]);
});

test('zero is a valid DC, inactive sources give no bonus, and cross-realm conditions survive', () => {
  const mortal = assertDc({ 境界: '凡人（DC:0）', 灵根: hero.灵根, 器物: { 玉佩: { 状态: '失效' } } }, [0, 0, 3]);
  assert.match(mortal, /凡人锁/);
  const advanced = assertDc({ ...hero, 器物: { 仙器: {} } }, [186, 201, 203]);
  assert.match(advanced, /越阶外物[\s\S]*80血60精血/);
  assertDc({ 境界: '超脱境(DC:999)' }, [999, 999, 1002]);
});

test('HUD reads supplied DC tracks before considering incomplete legacy input', () => {
  const hd = { normalEffectiveDc: 0, activeFortuneDc: 7, maxCapEffectiveDc: 10, fortuneSlotBonus: 15 };
  assert.deepEqual(Object.values(readDcTracks({ heavenlyDao: hd, effectiveDc: 9 })), [0, 7, 10]);
  assert.deepEqual(Object.values(readDcTracks({ effectiveDc: '52', fortuneSlotBonus: 15 })), [52, 67, 67]);
  const output = renderDcSummary({ normalEffectiveDc: '<b>', activeFortuneDc: NaN, maxCapEffectiveDc: Infinity });
  assert.doesNotMatch(output, /<b>|NaN|Infinity/);
});

for (const [gender, title, entries] of [
  ['男', '乾元道体', ['至阳圣体', '先天纯阳体', '九阳神体']],
  ['女', '坤泽道体', ['合欢图腾', '标记渴望', '羞耻烙印']],
]) {
  test(title + ' keeps its title and reports only active entries in the numerator', () => {
    assert.equal(renderSymmetricDaoBodyCabin(gender, {}), '');
    const data = Object.fromEntries(entries.map((name, index) => [name, {
      压制状态: index === 0 ? '压制' : '正常',
      效果: '试用。后续说明 <b>不会成为标签</b>。',
    }]));
    const html = renderSymmetricDaoBodyCabin(gender, data, false);
    assert.ok(html.includes(title));
    assert.match(html, /活跃 2 \/ 共 3 项/);
    assert.match(html, /&lt;b&gt;/);
    assert.doesNotMatch(html, /<details[^>]* open|<b>不会/);
  });
}

test('a shortened header retains the original location, real time and alert', () => {
  const loc = '玄天界 → 南域 / 白石城 · 明月水阁';
  const time = '天元历 · 3726年4月10日 · 1时5分';
  for (const mobile of [false, true]) {
    const meta = formatCompactHudMeta(loc, time, '山洪', mobile);
    assert.ok(meta.displayLoc.endsWith('明月水阁'));
    for (const part of [loc, time, '危机：山洪']) assert.ok(meta.metaTitlePlain.includes(part));
    const blank = formatCompactHudMeta(loc, '未知', '', mobile);
    assert.equal(blank.hasRealTime, false);
    assert.doesNotMatch(blank.metaTitlePlain, /未知/);
  }
});

test('the visible settings version agrees with the extension manifest', () => {
  const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
  const version = JSON.parse(read('manifest.json')).version;
  assert.ok(read('settings.html').includes('(v' + version + ')'));
});
