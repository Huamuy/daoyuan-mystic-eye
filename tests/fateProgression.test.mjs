import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyDifficultyUpgrade, buildDifficultyTransientPromptEntry, createDefaultFateLedger,
  detectOpeningDifficulty, generateBreakthroughTripleOffer, getEligibleBreakthroughPool,
  prepareBreakthroughDrawExecution, rollbackFloorQiyunOps, syncFateLedgerWithState,
} from '../core/fateProgressionEngine.js';
import { createStHostAdapter } from '../core/stHostAdapter.js';

const hero = () => ({ 主角: { 姓名: '测试', 性别: '男', 境界: '凡人', 气运: {} } });
const ledger = () => createDefaultFateLedger({
  initialized: true, chatId: 'test', availableBreakthroughDraws: 2, openingDifficulty: '简单',
});
const rng = () => 0.6;
const roll = (state = ledger()) => generateBreakthroughTripleOffer(state, hero(), rng);
const pick = (offer, stat = hero()) => prepareBreakthroughDrawExecution(offer.ledger, stat, {
  chosenName: offer.choices[0].name, floorKey: 'test::3::0',
});

for (const mode of ['简单', '普通', '困难']) {
  test('v5.6 opening selects ' + mode, () => {
    const chat = [{ mes: '难度：普通' }, {}, {}, { swipe_id: 1, swipes: ['旧', '/sys [仙缘已定 - ' + mode + '模式]'] }];
    assert.deepEqual(detectOpeningDifficulty({ chat }), { difficulty: mode, detected: true });
  });
}

test('late opening repairs initialized saves without resetting rewards', () => {
  const params = { statData: hero(), stContext: { chat: [] }, chatId: 'test' };
  const first = syncFateLedgerWithState(null, params).ledger;
  assert.equal(first.openingDifficultyDetected, false);
  first.availableBreakthroughDraws = 5;
  params.stContext.chat.push({ mes: '[仙缘已定 - 困难模式]' });
  const res = syncFateLedgerWithState(first, params);
  assert.ok(res.changed);
  assert.equal(res.ledger.difficulty, '困难');
  assert.equal(res.ledger.availableBreakthroughDraws, 5);
  assert.match(JSON.stringify(buildDifficultyTransientPromptEntry(res.ledger)), /困难/);
  assert.equal(syncFateLedgerWithState(res.ledger, params).changed, false);
});

test('late easy opening cannot downgrade a permanent upgrade', () => {
  const upgraded = applyDifficultyUpgrade(ledger(), '困难').ledger;
  const res = syncFateLedgerWithState(upgraded, {
    statData: hero(), stContext: { chat: [{ mes: '[仙缘已定 - 简单模式]' }] },
  });
  assert.equal(res.ledger.openingDifficulty, '简单');
  assert.equal(res.ledger.difficulty, '困难');
});

for (const reason of ['delete', 'swipe']) {
  test(reason + ' restores draws but preserves permanent difficulty', () => {
    const before = roll();
    const upgraded = applyDifficultyUpgrade(pick(before).ledger, '困难').ledger;
    const res = rollbackFloorQiyunOps(upgraded, { targetFloor: 3, targetSwipeId: 1, reason });
    assert.ok(res.rolledBack);
    assert.equal(res.ledger.availableBreakthroughDraws, 2);
    assert.equal(res.ledger.difficulty, '困难');
    assert.ok(res.ledger.difficultyUpgraded);
    assert.equal(res.ledger.historyLog.filter(x => x.type === 'difficulty-upgrade').length, 1);
    assert.ok(!res.ledger.pendingTripleOffer?.some(item => item.isTrue));
  });
}

test('API cannot select arbitrary fortunes with or without an active offer', () => {
  const offer = roll();
  const chosenName = getEligibleBreakthroughPool(hero()).find(x => !offer.choices.some(c => c.name === x.name)).name;
  for (const state of [ledger(), offer.ledger]) {
    const res = prepareBreakthroughDrawExecution(state, hero(), { chosenName });
    assert.equal(res.ok, false);
    assert.equal(res.ledger.availableBreakthroughDraws, 2);
  }
});

test('a pending offer blocks direct rolls and free rerolls', () => {
  const offer = roll();
  assert.equal(prepareBreakthroughDrawExecution(offer.ledger, hero()).ok, false);
  assert.deepEqual(roll(offer.ledger).choices, offer.choices);
  const reroll = generateBreakthroughTripleOffer(offer.ledger, hero(), { forceReroll: true, rng });
  assert.ok(reroll.rerolled);
  assert.equal(reroll.ledger.availableRerolls, offer.ledger.availableRerolls - 1);
});

test('a stale choice cannot overwrite an already owned fortune', () => {
  const offer = roll();
  const stat = hero();
  stat.主角.气运[offer.choices[0].name] = { 效果: '原效果' };
  assert.equal(pick(offer, stat).ok, false);
  assert.equal(stat.主角.气运[offer.choices[0].name].效果, '原效果');
});

test('a choice consumes exactly one draw and cannot be claimed again', () => {
  const offer = roll();
  const res = pick(offer);
  assert.ok(res.ok);
  assert.equal(res.ledger.availableBreakthroughDraws, 1);
  assert.equal(res.ledger.pendingTripleOffer, null);
  assert.equal(pick({ ...offer, ledger: res.ledger }).ok, false);
});

function fixture(stat = hero()) {
  const ctx = {
    name2: '《道渊》v5.6', chatId: 'test', extensionSettings: {},
    chatMetadata: { daoyuan_fate_ledger_v1: ledger() },
    chat: [{ mes: '开局' }, { mes: '继续', variables: [{ stat_data: stat }] }],
  };
  let writes = 0;
  const win = {
    SillyTavern: { getContext: () => ctx },
    Mvu: {
      getMvuData: scope => ctx.chat[scope.message_id]?.variables?.[0],
      async replaceMvuData(data, scope) {
        writes++;
        await Promise.resolve();
        ctx.chat[scope.message_id].variables[0] = data;
      },
    },
  };
  const adapter = createStHostAdapter({ win, lazyManifestOverride: [] });
  return { adapter, writes: () => writes };
}

test('two concurrent claims result in just one MVU write', async () => {
  const { adapter, writes } = fixture();
  const offer = adapter.generateBreakthroughTriple({ rng });
  const opts = { chosenName: offer.choices[0].name };
  const results = await Promise.all([adapter.executeBreakthroughDraw(opts), adapter.executeBreakthroughDraw(opts)]);
  assert.equal(results.filter(x => x.ok).length, 1);
  assert.equal(writes(), 1);
  assert.equal(adapter.getFateState().availableBreakthroughDraws, 1);
  adapter.destroy();
});

test('protected fodder requires explicit confirmation of that name', async () => {
  const stat = hero();
  stat.主角.气运 = { 道心: { 效果: '测试' }, 借调: { 压制状态: '造化台借调' } };
  const { adapter, writes } = fixture(stat);
  const opts = { targetName: '道心', fodderNames: [' 借调 '] };
  for (const confirmedProtectedFodders of [undefined, ['其他']]) {
    const res = await adapter.executeRegularStrengthen({ ...opts, confirmedProtectedFodders });
    assert.equal(res.ok, false);
    assert.match(res.reason, /确认/);
  }
  assert.equal(writes(), 0);
  assert.equal((await adapter.executeRegularStrengthen({ ...opts, confirmedProtectedFodders: ['借调'] })).ok, true);
  assert.equal(writes(), 1);
  adapter.destroy();
});
