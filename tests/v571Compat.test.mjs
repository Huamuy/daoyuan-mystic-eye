import test from 'node:test';
import assert from 'node:assert/strict';
import { renderDcSummary } from '../modules/hudLayout.js';
import { renderUserAstrolabeInstrument } from '../modules/nypDualPaneCore.js';

import {
  COMPANION_FORTUNE_NAMES,
  STONES,
  applyDualStoneDelta,
  computeDualStoneEquivalent,
  compareDc571,
  hasLegacyV56SaveMarker,
  hasWallet,
  isCompanion,
  parseDcValue,
  readDualStoneBalance,
  setStoneBalance,
  stoneBalance,
  uses571,
} from '../core/cardRules.js';
import {
  CANONICAL_749_FORTUNES,
  cardFortuneName,
  getCanonicalTrueCounterpart,
  isHeartSealSpecialFortune,
  lookupCanonical749Fortune,
} from '../modules/canonicalFortuneCatalog.js';
import { identifyFortune, readHeldFortunes } from '../modules/fortuneRoutes.js';
import { publicHudData, readFortuneView } from '../modules/fortuneView.js';
import {
  lookupFortuneUiEntry,
  resolveFortuneVisionDomains,
  resolveUserSystemSpec,
} from '../modules/fortuneUiRegistry.js';
import {
  applyFloorInstantOpsToStatData,
  buildFateSummaryView,
  formatCanonicalBreakthroughRealm,
  getEligibleBreakthroughPool,
  inspectFortuneStrengthenTarget,
  parseMajorRealmInfo,
  prepareBreakthroughDrawExecution,
  prepareGrantRewardsExecution,
  prepareHeartSealExecution,
  prepareRegularStrengthenExecution,
} from '../core/fateProgressionEngine.js';
import {
  classifyFortuneHeavenlyDaoSlot,
  computeHeavenlyDaoEffectiveDc,
  computeRealHeroBonuses,
  extractRealFortuneClauses,
  isDaoyuanCardActive,
  parseRealDcMeta,
  parseRealDcNumber,
  previewBattle571,
} from '../core/s012Protocol.js';
import { buildPromptMacroMap } from '../core/promptManager.js';
import { buildCompactSidecarAnalysisPrompt } from '../core/extraApiEngine.js';
import { createStHostAdapter } from '../core/stHostAdapter.js';
import { mutateStatDataSafe } from '../modules/l2WidgetRegistry.js';
import w01Widget from '../modules/l2Widgets/tianming-zaohua-tai.js';
import w02Widget from '../modules/l2Widgets/xiuzhen-chat-group.js';

const R213_DESC = CANONICAL_749_FORTUNES.find((e) => e.id === 'dy555_normal_213').desc;
const R738_DESC = CANONICAL_749_FORTUNES.find((e) => e.id === 'dy555_heavy_female_738').desc;

// ============================================================================
// K0: Dual-version detection, legacy save protection & mixed-data guard
// ============================================================================

test('K0: v5.7.1 card name loading legacy walletless v5.6 saves across all 16 realms never misclassifies as v5.7.1', () => {
  const ctxV571 = { name2: '《道渊》v5.7.1', characterId: 0, characters: [{ name: '《道渊》v5.7.1' }] };
  assert.equal(isDaoyuanCardActive(ctxV571, {}), true);

  const legacyRealms = [
    '炼气一层（DC:1）', '炼气五层（DC:5）', '筑基初期（DC:25）', '金丹中期（DC:52）',
    '元婴后期（DC:79）', '化神初期（DC:97）', '炼虚圆满（DC:130）', '合体初期（DC:145）',
    '大乘中期（DC:172）', '渡劫期（DC:182）', '真仙境初期（DC:217）', '金仙境中期（DC:244）',
    '玄仙境后期（DC:271）', '仙帝境初期（DC:289）', '半步超脱境（DC:666）', '超脱境（DC:999）',
  ];
  for (const realm of legacyRealms) {
    const legacyStat = { 主角: { 姓名: '旧修', 性别: '男', 境界: realm, 气运: {} } };
    assert.equal(hasLegacyV56SaveMarker(legacyStat), true, `should mark v5.6 legacy: ${realm}`);
    assert.equal(uses571(legacyStat, ctxV571), false, `must not treat as v5.7.1: ${realm}`);
  }

  // Fresh v5.7.1 opening under v5.7.1 card with no legacy markers -> v5.7.1
  const freshV571 = { 主角: { 姓名: '新修', 性别: '女', 境界: '凡人（DC:0）', 气运: {} } };
  assert.equal(uses571(freshV571, ctxV571), true);

  // Bare numeric DC without card or wallet markers never triggers v5.7.1 migration
  const bareDcStat = { 主角: { 姓名: '自定义', 性别: '男', 境界: '165', 气运: {} } };
  assert.equal(uses571(bareDcStat), false);
});

test('K0: mixed save (wallet present + legacy bag stones) stays v5.7.1 without mutating or migrating bag', () => {
  const mixed = {
    主角: {
      姓名: '混合档',
      性别: '女',
      境界: '化神初期（DC:165）',
      灵石: { 下品灵石: 0, 中品灵石: 0, 上品灵石: 0, 极品灵石: 0, 仙灵石: 0 },
      储物袋: { 下品灵石: { 描述: '旧袋残留', 数量: 999 } },
      气运: {},
    },
  };
  assert.equal(uses571(mixed), true);
  assert.equal(readDualStoneBalance(mixed, '下品灵石'), 0);
  assert.equal(computeDualStoneEquivalent(mixed), 0);
  assert.equal(mixed.主角.储物袋.下品灵石.数量, 999);
});

test('K0: recognize both card titles without requiring private PNGs in a clean checkout', () => {
  assert.equal(isDaoyuanCardActive({ name2: '《道渊》v5.6' }, {}), true);
  assert.equal(isDaoyuanCardActive({ name2: '《道渊》v5.7.1' }, {}), true);
});

test('K1: locked choices require matching name, ID and pool, then use the card effect', () => {
  const claim = (stat, offer) => prepareBreakthroughDrawExecution({
    availableBreakthroughDraws: 1, pendingTripleOffer: [offer],
  }, stat, { chosenName: offer.name });
  const legacy = { 主角: { 性别: '女', 气运: {} } };
  const current = { 主角: { ...legacy.主角, 灵石: {} } };
  const heavy = { name: '吞噬进化', id: 'dy555_heavy_female_738', poolId: 'heavy_female' };
  assert.equal(claim(legacy, heavy).mvuEntry.效果, R738_DESC);
  assert.equal(claim(legacy, { name: heavy.name }).ok, false);
  assert.equal(claim(current, { ...heavy, name: '伪·吞噬进化' }).ok, false);
  assert.equal(claim(current, { ...heavy, poolId: 'normal' }).ok, false);
  const draw = claim(current, { name: '真·不化骨' });
  assert.equal(draw.ok, true);
  assert.equal(draw.mvuEntry.效果, identifyFortune({ name: '真·不化骨' }).cardText);
  assert.doesNotMatch(draw.mvuEntry.效果, /主动气运\s*\+15/);
});

test('K2: old fifth-tier keys debit only the selected stack when both names exist', () => {
  const stat = { 主角: { 储物袋: { 仙石: { 数量: 2 }, 仙灵石: { 数量: 3 } } } };
  assert.equal(readDualStoneBalance(stat, '仙石'), 2);
  assert.equal(readDualStoneBalance(stat, '仙灵石'), 3);
  assert.equal(applyDualStoneDelta(stat, '仙石', -3).ok, false);
  assert.equal(applyDualStoneDelta(stat, '仙石', -1).ok, true);
  assert.equal(stat.主角.储物袋.仙石.数量, 1);
  assert.equal(stat.主角.储物袋.仙灵石.数量, 3);
});

test('K3: suppression boundaries, cross-realm floor, and transcendent display', () => {
  for (const [start, end, label] of [[0,5,'双向交锋'],[6,10,'轻压制'],[11,16,'中压制'],
    [17,24,'重压制'],[25,49,'大境界压制'],[50,100,'绝对压制']]) {
    for (const gap of [start,end]) assert.equal(compareDc571(85, 85 + gap).label, label);
  }
  assert.deepEqual(compareDc571(83, 85, { crossRealm: true }), { delta: 2, label: '大境界压制' });
  assert.equal(compareDc571(83, 85, { crossRealm: true, broken: true }).label, '双向交锋');
  assert.equal(compareDc571(Infinity, Infinity).delta, null);
  const hd = computeHeavenlyDaoEffectiveDc({ 主角: { 境界: '超脱境（DC:∞）', 灵石: {} } });
  for (const html of [renderDcSummary(hd), renderUserAstrolabeInstrument({ heavenlyDao: hd })]) {
    assert.match(html, /∞/);
    assert.doesNotMatch(html, /NaN|Infinity|DC 0/);
  }
});

test('K3: declared round bonuses, non-stacking, health and restricted modes', () => {
  const stat = { 主角: { 境界: '金丹初期（DC:85）', 灵石: {}, 精血: 60, 生命: 80,
    气运: { '真·剑道独尊': {} }, 器物: { 剑符: { 类型: '越阶外物' }, 法剑: { 类型: '主战', 等级: '极品', 状态: '正常' } },
  } };
  const hd = computeHeavenlyDaoEffectiveDc(stat);
  assert.equal(hd.normalEffectiveDc, 85);
  const round = { fortune: '真·剑道独尊', chargedArtifact: '剑符', homeArray: true, eligibleAllies: 4, formation: true, burn: 'desperate' };
  const full = previewBattle571(hd, round);
  assert.deepEqual(full, { effectiveDc: 130, broken: true, breakBonus: 25, coOp: 10, home: 10, hpModifier: -15, hpLock: 1, essenceCost: 60 });
  assert.equal(previewBattle571(hd, { burn: 'regular' }).effectiveDc, 89);
  assert.equal(previewBattle571(hd, { eligibleAllies: 1, formation: true }).effectiveDc, 90);
  assert.equal(previewBattle571(hd, { ...round, mode: '宗门大比' }).effectiveDc, 110);
  assert.equal(previewBattle571(hd, { ...round, artifactBaseDc: 165, realmGap: 2 }).effectiveDc, 185);
  stat.主角.生命 = 79;
  assert.equal(previewBattle571(computeHeavenlyDaoEffectiveDc(stat), round).hpLock, null);
  assert.equal(stat.主角.精血, 60);
});

test('K3: manual grade wins over comparison text, two main weapons do not stack', () => {
  const stat = { 主角: { 境界: '金丹初期（DC:85）', 灵石: {}, 精血: 41,
    功法: { 心诀: { 品阶: '玄阶', 描述: '源于天阶功法' } },
    器物: { 甲: { 等级: '下品法宝' }, 乙: { 等级: '上品法宝' } },
    气运: { '真·时间停止': {}, '伪·剑痴': {} },
  } };
  const hd = computeHeavenlyDaoEffectiveDc(stat);
  assert.equal(hd.normalEffectiveDc, 87);
  assert.equal(hd.fortuneSlotBonus, 0);
  assert.equal(hd.burstRef.canBurnEssence40, true);
  const active = computeHeavenlyDaoEffectiveDc(stat, null, { declaredArtifacts: ['甲','乙'] });
  assert.equal(active.normalEffectiveDc, 90);
  assert.equal(active.auxExternalBonus, 0);
  const html = renderUserAstrolabeInstrument({ heavenlyDao: active });
  assert.match(html, /燃40精血\+4/);
  assert.doesNotMatch(html, /\+15封顶|燃40精血\+3|Δ≥30/);
});

// ============================================================================
// K1: 749 aliases, homonym 吞噬进化 (R-213 vs R-738), permission & 20 companions
// ============================================================================

test('K1: 伪·/淫· exact aliases resolve, fake separators/mismatched prefixes fail, and 吞噬进化 disambiguates R-213 vs R-738', () => {
  assert.equal(identifyFortune({ name: '伪·诸天聊天群' })?.id, 'dy555_normal_211');
  assert.equal(identifyFortune({ name: '淫·天生名器' })?.id, 'dy555_ero_female_448');
  assert.equal(identifyFortune({ name: '伪·吞噬进化' })?.id, 'dy555_normal_213');
  assert.equal(identifyFortune({ name: '淫·吞噬进化' })?.id, 'dy555_heavy_female_738');

  // Negative cases: fake fullwidth dot, mismatched pool prefixes
  assert.equal(identifyFortune({ name: '真・诸天聊天群' }), null);
  assert.equal(identifyFortune({ name: '伪・诸天聊天群' }), null);
  assert.equal(identifyFortune({ name: '伪·天生名器' }), null);
  assert.equal(identifyFortune({ name: '淫·诸天聊天群' }), null);
  assert.equal(identifyFortune({ name: '伪·吞噬进化', poolId: 'heavy_female' }), null);
  assert.equal(identifyFortune({ name: '淫·吞噬进化', id: 'dy555_normal_213' }), null);

  // Legacy unprefixed 吞噬进化 distinguishes true counterpart strictly by canonical card effect
  assert.equal(getCanonicalTrueCounterpart('伪·吞噬进化')?.name, '真·吞噬进化');
  assert.equal(getCanonicalTrueCounterpart('淫·吞噬进化'), null);
  assert.equal(getCanonicalTrueCounterpart('吞噬进化', R213_DESC)?.name, '真·吞噬进化');
  assert.equal(getCanonicalTrueCounterpart('吞噬进化', R738_DESC), null);
  assert.equal(getCanonicalTrueCounterpart('吞噬进化', ''), null);
  assert.equal(getCanonicalTrueCounterpart('吞噬进化', '自定义效果'), null);

  // Heart-seal special pool recognizes v5.7.1 aliases
  assert.equal(isHeartSealSpecialFortune('伪·重瞳者') || isHeartSealSpecialFortune('淫·重瞳者'), true);
});

test('K1: female v5.7.1 breakthrough pool keeps R-738 independent of R-213/真-14, and legacy save avoids overwriting homonym key', () => {
  const baseV571Female = (qiyun) => ({
    主角: {
      姓名: '云汐',
      性别: '女',
      境界: '筑基初期（DC:45）',
      灵石: { 下品灵石: 10, 中品灵石: 0, 上品灵石: 0, 极品灵石: 0, 仙灵石: 0 },
      气运: qiyun,
    },
  });

  // Holding 213 (伪·吞噬进化) -> still eligible to draw 738 (dy555_heavy_female_738)
  const poolWith213 = getEligibleBreakthroughPool(
    baseV571Female({ '伪·吞噬进化': { 类型: '被动', 效果: R213_DESC, 使用状态: '常驻', 压制状态: '正常' } }),
    { difficulty: '普通', includeHeavyEro: true }
  );
  assert.equal(poolWith213.some((e) => e.id === 'dy555_heavy_female_738'), true);
  assert.equal(poolWith213.some((e) => e.id === 'dy555_normal_213'), false);
  assert.equal(poolWith213.some((e) => e.id === 'dy555_true_14'), false);

  // Holding 真-14 (真·吞噬进化) -> still eligible to draw 738
  const poolWithTrue14 = getEligibleBreakthroughPool(
    baseV571Female({ '真·吞噬进化': { 类型: '被动', 效果: '吞噬万物进化', 使用状态: '常驻', 压制状态: '正常' } }),
    { difficulty: '普通', includeHeavyEro: true }
  );
  assert.equal(poolWithTrue14.some((e) => e.id === 'dy555_heavy_female_738'), true);
  assert.equal(poolWithTrue14.some((e) => e.id === 'dy555_normal_213'), false);

  // Holding 738 (淫·吞噬进化) -> keeps 213 and 真-14 eligible
  const poolWith738 = getEligibleBreakthroughPool(
    baseV571Female({ '淫·吞噬进化': { 类型: '被动', 效果: R738_DESC, 使用状态: '常驻', 压制状态: '正常' } }),
    { difficulty: '普通', includeHeavyEro: true }
  );
  assert.equal(poolWith738.some((e) => e.id === 'dy555_heavy_female_738'), false);
  assert.equal(poolWith738.some((e) => e.id === 'dy555_normal_213'), true);
  assert.equal(poolWith738.some((e) => e.id === 'dy555_true_14'), true);

  // Legacy v5.6 save already holding unprefixed key `吞噬进化` (R-213) -> must NOT draw R-738 which would overwrite the same unprefixed key
  const legacyFemale = {
    主角: {
      姓名: '旧女修',
      性别: '女',
      境界: '筑基初期（DC:25）',
      气运: { 吞噬进化: { 类型: '被动', 效果: R213_DESC, 使用状态: '常驻', 压制状态: '正常' } },
    },
  };
  const legacyPool = getEligibleBreakthroughPool(legacyFemale, { difficulty: '普通', includeHeavyEro: true });
  assert.equal(legacyPool.some((e) => e.id === 'dy555_heavy_female_738'), false);
  assert.equal(legacyPool.some((e) => e.id === 'dy555_normal_213'), false);
});

test('K1: all 20 天·/玖· companions are isolated from 749, HUD, UI, draw, strengthen, sacrifice, heart-seal, bonus & prompts', () => {
  assert.equal(COMPANION_FORTUNE_NAMES.length, 20);
  const compA = COMPANION_FORTUNE_NAMES[0];
  const compB = COMPANION_FORTUNE_NAMES[10];
  const stat = {
    主角: {
      姓名: '主角',
      性别: '男',
      境界: '筑基初期（DC:45）',
      灵石: { 下品灵石: 50, 中品灵石: 0, 上品灵石: 0, 极品灵石: 0, 仙灵石: 0 },
      气运: {
        [compA]: { 类型: '被动', 效果: '天道伴生一次性底牌', 使用状态: '常驻', 压制状态: '正常' },
        [compB]: { 类型: '被动', 效果: '玖柒伴生一次性底牌', 使用状态: '常驻', 压制状态: '正常' },
        '伪·诸天聊天群': { 类型: '主动', 效果: CANONICAL_749_FORTUNES.find((e) => e.id === 'dy555_normal_211').desc, 使用状态: '可用', 压制状态: '正常' },
        // Unauthorized restricted + story-only/vault samples
        '淫·天生名器': { 类型: '被动', 效果: CANONICAL_749_FORTUNES.find((e) => e.id === 'dy555_ero_female_448').desc, 使用状态: '常驻', 压制状态: '正常' },
      },
    },
  };

  for (const name of COMPANION_FORTUNE_NAMES) {
    assert.equal(isCompanion(name), true);
    assert.equal(lookupCanonical749Fortune(name), null);
    assert.equal(getCanonicalTrueCounterpart(name), null);
    assert.equal(lookupFortuneUiEntry(name), null);
    assert.deepEqual(resolveFortuneVisionDomains(name, '重置 瞳术'), []);
    assert.equal(resolveUserSystemSpec(name, '系统 重置'), null);
    assert.equal(classifyFortuneHeavenlyDaoSlot(name, '天道伴生', '被动', { isV571: true }).isCompanion, true);
    assert.deepEqual(extractRealFortuneClauses('天道伴生', name, { isV571: true }).explicitTags, []);
  }

  // Excluded from held 749 routes, public HUD, fate summary, prompts & secondary model
  assert.equal(readHeldFortunes(stat).some((r) => isCompanion(r.name)), false);
  const pub = publicHudData({ activeOnDaoyuan: true, statData: stat, sidecarData: {} });
  assert.equal(Object.hasOwn(pub.statData.主角.气运, compA), false);
  assert.equal(Object.hasOwn(pub.statData.主角.气运, compB), false);
  assert.equal(Object.hasOwn(pub.statData.主角.气运, '淫·天生名器'), false);
  assert.equal(Object.hasOwn(pub.statData.主角.气运, '伪·诸天聊天群'), true);

  const summary = buildFateSummaryView({}, stat);
  assert.equal(summary.regularTargets.some((t) => isCompanion(t.name)), false);
  assert.equal(summary.heartSealTargets.some((t) => isCompanion(t.name)), false);

  const macros = buildPromptMacroMap({ statData: stat, sidecarData: {}, channel: 'main-chat' });
  assert.equal(macros['{{active_fortunes}}'].includes(compA), false);
  assert.equal(macros['{{active_fortunes}}'].includes(compB), false);
  assert.equal(macros['{{active_fortunes}}'].includes('淫·天生名器'), false);
  assert.equal(macros['{{active_fortunes}}'].includes('伪·诸天聊天群'), true);

  const extraPrompt = buildCompactSidecarAnalysisPrompt(stat, '测试剧情');
  assert.equal(extraPrompt.userPrompt.includes(compA), false);
  assert.equal(extraPrompt.userPrompt.includes('淫·天生名器'), false);

  // Blocked at actual strengthen, sacrifice, heart-seal & instant grant entrypoints
  assert.equal(inspectFortuneStrengthenTarget(compA, stat.主角.气运[compA], {}, 'regular').eligible, false);
  const strCompTarget = prepareRegularStrengthenExecution({}, stat, {
    targetName: compA,
    fodderNames: ['伪·诸天聊天群'],
  });
  assert.equal(strCompTarget.ok, false);

  const strCompFodder = prepareRegularStrengthenExecution({}, stat, {
    targetName: '伪·诸天聊天群',
    fodderNames: [compA],
  });
  assert.equal(strCompFodder.ok, false);

  const sealComp = prepareHeartSealExecution(
    { companionSeals: [{ id: 's2', charName: '甲', orderIndex: 2, status: 'pending', snapshotRealm: '金丹初期' }] },
    stat,
    { sealId: 's2', action: 'strengthen', targetName: compA }
  );
  assert.equal(sealComp.ok, false);

  const grantComp = prepareGrantRewardsExecution({}, stat, { fortunes: [{ name: compA, 效果: '企图覆盖' }] });
  assert.equal(grantComp.noop, true);
  assert.equal(stat.主角.气运[compA].效果, '天道伴生一次性底牌');
});

// ============================================================================
// K2: 5-tier 100:1 stones, wallet priority, VWD tuples, replay, display sync & W02 double-click
// ============================================================================

test('K2: 100:1 5-tier stone math, wallet priority (zero never falls back), VWD tuple preservation & non-negative guard', () => {
  const walletStat = {
    主角: {
      灵石: [
        {
          下品灵石: [10, '低阶灵石'],
          中品灵石: 2,
          上品灵石: 1,
          极品灵石: 0,
          仙灵石: 1,
        },
        '灵石账户说明',
      ],
      储物袋: { 下品灵石: { 描述: '残留旧袋', 数量: 999 } },
    },
  };
  assert.equal(hasWallet(walletStat.主角), true);
  assert.equal(computeDualStoneEquivalent(walletStat), 10 + 2 * 100 + 1 * 10000 + 1 * 100000000);

  // Applying delta preserves both outer and inner VWD tuples and touches only 主角.灵石
  const addRes = applyDualStoneDelta(walletStat, '下品灵石', 60);
  assert.equal(addRes.ok, true);
  assert.deepEqual(walletStat.主角.灵石[0].下品灵石, [70, '低阶灵石']);
  assert.equal(walletStat.主角.灵石[1], '灵石账户说明');
  assert.equal(walletStat.主角.储物袋.下品灵石.数量, 999);

  // Negative balance blocked cleanly
  const negRes = applyDualStoneDelta(walletStat, '下品灵石', -999);
  assert.equal(negRes.ok, false);
  assert.equal(stoneBalance(walletStat.主角, '下品灵石'), 70);

  // Legacy bag supports 仙石 and 仙灵石 at 100:1 without creating 主角.灵石
  const legacyStat = {
    主角: {
      储物袋: { 下品灵石: { 数量: 5 }, 仙石: { 数量: 1 } },
    },
  };
  assert.equal(hasWallet(legacyStat.主角), false);
  assert.equal(computeDualStoneEquivalent(legacyStat), 100000005);
  assert.equal(applyDualStoneDelta(legacyStat, '仙灵石', 1).ok, true);
  assert.equal(hasWallet(legacyStat.主角), false);
  assert.equal(legacyStat.主角.储物袋.仙石.数量, 2);

  // Instant grant + idempotent baseline replay + host display_data sync
  const grantStat = {
    主角: {
      姓名: '新主',
      性别: '男',
      境界: '筑基初期（DC:45）',
      灵石: [{ 下品灵石: [100, '账户说明'], 中品灵石: 0, 上品灵石: 0, 极品灵石: 0, 仙灵石: 0 }, '灵石外元组'],
      储物袋: { 下品灵石: { 描述: '旧袋', 数量: 999 } },
      气运: {},
    },
  };
  const prep = prepareGrantRewardsExecution({}, grantStat, { items: [{ name: '下品灵石', count: 60 }] }, { floorKey: 'c1::1::0' });
  assert.equal(prep.ok, true);
  assert.equal(prep.grantedItems[0].category, '灵石');
  const afterGrant = mutateStatDataSafe(grantStat, prep.statMutator);
  assert.deepEqual(afterGrant.主角.灵石[0].下品灵石, [160, '账户说明']);
  assert.equal(afterGrant.主角.储物袋.下品灵石.数量, 999);

  // Replay from baseline yields 160 (idempotent)
  const baseline = structuredClone(grantStat);
  applyFloorInstantOpsToStatData(prep.ledger, baseline, 'c1::1::0', { fromBaseline: true });
  assert.equal(stoneBalance(baseline.主角, '下品灵石'), 160);
  assert.equal(baseline.主角.储物袋.下品灵石.数量, 999);

  // Corrupt wallet rejects write via setStoneBalance
  const corruptStat = { 主角: { 灵石: { 下品灵石: -5 } } };
  assert.throws(() => setStoneBalance(corruptStat.主角, '下品灵石', 10));
});

test('K2: host display_data sync includes 主角.灵石 while preserving VWD tuples', async () => {
  let savedBucket = null;
  const bucket = {
    stat_data: {
      主角: {
        姓名: '测试',
        性别: '男',
        境界: '筑基初期（DC:45）',
        灵石: [{ 下品灵石: [100, '低阶'], 中品灵石: 0, 上品灵石: 0, 极品灵石: 0, 仙灵石: 0 }, '外层'],
        气运: {},
      },
    },
    display_data: {
      主角: {
        灵石: [{ 下品灵石: 100, 中品灵石: 0, 上品灵石: 0, 极品灵石: 0, 仙灵石: 0 }, '显示元组'],
      },
    },
  };
  const win = {
    SillyTavern: {
      getContext: () => ({
        chatId: 'sync-test',
        name2: '《道渊》v5.7.1',
        extensionSettings: {},
        chatMetadata: {},
        chat: [{ mes: 'hi', swipe_id: 0, variables: [bucket] }],
      }),
    },
    Mvu: {
      getMvuData: () => bucket,
      replaceMvuData: async (next) => {
        savedBucket = next;
        Object.assign(bucket, next);
      },
    },
  };
  const host = createStHostAdapter({ win });
  const res = await host.mutateStatDataSafeViaMvu((draft) => {
    draft.主角.灵石.下品灵石 = 160;
  });
  host.destroy();
  assert.equal(res.ok, true);
  assert.deepEqual(savedBucket.display_data.主角.灵石[0].下品灵石, [160, '低阶']);
  assert.equal(savedBucket.display_data.主角.灵石[1], '显示元组');
});

test('K2: W02 sign-in concurrent double-click with 20ms write delay writes once (35 pts, wallet 100->160, bag 999 untouched) and rolls back cleanly', async () => {
  const stat = {
    世界: { 当前时间: '二十六元会历·3726年·4月9日·卯时' },
    主角: {
      姓名: '林玄',
      性别: '男',
      境界: '筑基初期（DC:45）',
      灵石: { 下品灵石: [100, '账户'], 中品灵石: 0, 上品灵石: 0, 极品灵石: 0, 仙灵石: 0 },
      储物袋: { 下品灵石: { 描述: '残留旧袋', 数量: 999 } },
      气运: { '伪·诸天聊天群': { 类型: '主动', 效果: '聊天群', 使用状态: '可用', 压制状态: '正常' } },
    },
    道侣: {},
    人物: {},
    灵宠: {},
  };
  let widgetState = { points: 0, lastSignInTime: '', messages: [], bounties: [], floorSnapshots: {}, floorLedgers: {} };
  let mutateCalls = 0;

  // Minimal DOM stub for mounting W02 and firing two rapid clicks on sign-in
  const listeners = new Map();
  const makeEl = (tag = 'div') => {
    const el = {
      tagName: tag.toUpperCase(),
      innerHTML: '',
      style: {},
      dataset: {},
      classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
      addEventListener(evt, fn) {
        if (!listeners.has(evt)) listeners.set(evt, []);
        listeners.get(evt).push(fn);
      },
      removeEventListener() {},
      querySelector() { return null; },
      querySelectorAll(sel) {
        if (sel === '[data-xzcg-signin="1"]' || sel === '[data-action="signin"]') return [signInBtn];
        return [];
      },
      contains() { return false; },
      getRootNode() { return null; },
    };
    return el;
  };
  const signInClicks = [];
  const signInBtn = {
    tagName: 'BUTTON',
    disabled: false,
    dataset: { action: 'signin' },
    addEventListener(evt, fn) {
      if (evt === 'click') signInClicks.push(fn);
    },
    getAttribute(k) { return k === 'data-action' ? 'signin' : null; },
    closest(sel) { return sel.includes('data-action') ? this : null; },
  };
  const rootEl = makeEl('div');
  // Intercept root delegation too
  const rootClickHandlers = [];
  rootEl.addEventListener = (evt, fn) => {
    if (evt === 'click') rootClickHandlers.push(fn);
  };
  rootEl.querySelectorAll = (sel) => (sel.includes('signin') ? [signInBtn] : []);

  const bridge = {
    getStatData: () => stat,
    getWidgetState: () => widgetState,
    setWidgetState: (fn) => {
      widgetState = typeof fn === 'function' ? fn(widgetState) : fn;
      return widgetState;
    },
    mutateStatData: async (mutator) => {
      mutateCalls += 1;
      await new Promise((r) => setTimeout(r, 20));
      mutator(stat);
      return { ok: true };
    },
    enqueueAction: async () => ({ ok: true, triggerRes: { channel: 'buffered' } }),
    getPendingActions: () => [],
    clearPendingActions: () => {},
    getOutputMode: () => 'main-chat',
    notify: () => {},
    openSubModal: () => {},
    closeSubModal: () => {},
  };

  w02Widget.mount(rootEl, bridge, { side: 'user' });
  const fireClick = () => {
    for (const fn of signInClicks) fn({ preventDefault() {}, stopPropagation() {}, target: signInBtn });
    for (const fn of rootClickHandlers) fn({ preventDefault() {}, stopPropagation() {}, target: signInBtn });
  };
  fireClick();
  fireClick();
  await new Promise((r) => setTimeout(r, 80));

  assert.equal(mutateCalls, 1);
  assert.equal(widgetState.points, 35);
  assert.deepEqual(stat.主角.灵石.下品灵石, [160, '账户']);
  assert.equal(stat.主角.储物袋.下品灵石.数量, 999);

  // Rollback once restores wallet 160->100 and points 35->0, leaving bag 999 untouched
  w02Widget.sidecarSpec.onRollbackFloor({ chatId: 'default', messageId: 0 }, bridge);
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(widgetState.points, 0);
  assert.deepEqual(stat.主角.灵石.下品灵石, [100, '账户']);
  assert.equal(stat.主角.储物袋.下品灵石.数量, 999);
});

// ============================================================================
// K3: v5.7.1 16-tier realms (半步超脱 9999 / 超脱 ∞), combat formula & v5.6 retention
// ============================================================================

test('K3: v5.7.1 16-tier realms, 半步超脱 9999, 超脱 ∞ independent check & combat formula vs v5.6 retention', () => {
  // Realm parsing & breakthrough labels
  assert.equal(formatCanonicalBreakthroughRealm(1, { isV571: true }), '炼气一层（DC:2）');
  assert.equal(formatCanonicalBreakthroughRealm(5, { isV571: true }), '化神初期（DC:165）');
  assert.equal(formatCanonicalBreakthroughRealm(9, { isV571: true }), '渡劫期（DC:325）');
  assert.equal(formatCanonicalBreakthroughRealm(14, { isV571: true }), '半步超脱境（DC:9999）');
  assert.equal(formatCanonicalBreakthroughRealm(15, { isV571: true }), '超脱境（DC:∞）');
  assert.equal(formatCanonicalBreakthroughRealm(15, { isV571: false }), '超脱境（DC:999）');

  assert.equal(parseRealDcNumber('超脱境（DC:∞）'), null);
  assert.deepEqual(parseRealDcMeta('超脱境（DC:∞）', true), { dc: Infinity, finiteDc: null, isInfinite: true, display: '∞' });
  assert.equal(parseMajorRealmInfo('半步超脱境（DC:9999）', { isV571: true }).index, 14);
  assert.equal(parseMajorRealmInfo('超脱境（DC:∞）', { isV571: true }).index, 15);
  assert.equal(parseMajorRealmInfo('超脱境（DC:∞）', { isV571: true }).isInfinite, true);

  // v5.7.1 combat calculation: 金丹中期(90) + 地阶功法(+4) + 天品灵根(+4) + 极品主战器物(+5) + 辅助外物(2件: +2,+1 = +3, cap 5) + 真气运破壁(+25)
  const v571CombatStat = {
    主角: {
      姓名: '剑修',
      性别: '男',
      境界: '金丹中期（DC:90）',
      灵根: '天品单灵根',
      生命: 90,
      精血: 45,
      灵石: { 下品灵石: 0, 中品灵石: 0, 上品灵石: 0, 极品灵石: 0, 仙灵石: 0 },
      功法: { 太虚剑典: { 类型: '地阶上品', 境界: '小成', 熟练度: 40 } },
      器物: {
        太阿剑: { 等级: '极品古宝', 类型: '主战', 损耗度: 0, 状态: '正常', 描述: '' },
        青莲地心火: { 等级: '极品异火', 类型: '辅助', 损耗度: 0, 状态: '正常', 描述: '' },
        护心镜: { 等级: '下品法器', 类型: '防御', 损耗度: 0, 状态: '正常', 描述: '' },
      },
      气运: {
        '真·剑道独尊': { 类型: '主动', 效果: '剑意通神', 使用状态: '可用', 压制状态: '正常' },
        '伪·每日签到系统': { 类型: '主动', 效果: '签到', 使用状态: '可用', 压制状态: '正常' },
        '淫·极乐魔尊': { 类型: '被动', 效果: '双修因果', 使用状态: '常驻', 压制状态: '正常' },
        [COMPANION_FORTUNE_NAMES[0]]: { 类型: '被动', 效果: '天道伴生', 使用状态: '常驻', 压制状态: '正常' },
      },
    },
  };
  const hd571 = computeHeavenlyDaoEffectiveDc(v571CombatStat, null, {
    declaredArtifacts: ['太阿剑', '青莲地心火', '护心镜'],
  });
  assert.equal(hd571.ruleVersion, 'v5.7.1');
  assert.equal(hd571.baseDc, 90);
  assert.equal(hd571.manualBonus, 4);
  assert.equal(hd571.spiritRootBonus, 4);
  assert.equal(hd571.mainArtifactBonus, 5);
  assert.equal(hd571.auxExternalBonus, 3);
  assert.equal(hd571.normalEffectiveDc, 90 + 4 + 4 + 5 + 3);
  assert.equal(hd571.fortuneSlotBonus, 25);
  assert.equal(hd571.activeFortuneDc, 90 + 4 + 4 + 5 + 3 + 25);
  assert.equal(hd571.homeArrayBonusRef, 10);
  assert.deepEqual(hd571.coOpRef, { perAlly: 3, formation: 2, cap: 10 });
  assert.equal(hd571.suppressionBrackets.absoluteSuppressionMin, 50);
  assert.equal(hd571.burstRef.burnEssenceBonus, 4);
  assert.equal(hd571.burstRef.canBurnEssence40, true);
  assert.deepEqual(hd571.eligibleFortuneNames, ['真·剑道独尊']);

  // Pseudo/ero/companion alone give +0 break bonus under v5.7.1
  const v571NoTrue = structuredClone(v571CombatStat);
  delete v571NoTrue.主角.气运['真·剑道独尊'];
  v571NoTrue.主角.精血 = 40; // v5.7.1 requires > 40
  const hd571NoTrue = computeHeavenlyDaoEffectiveDc(v571NoTrue);
  assert.equal(hd571NoTrue.fortuneSlotBonus, 0);
  assert.equal(hd571NoTrue.burstRef.canBurnEssence40, false);

  // Transcendent ∞ does not yield NaN
  const infStat = {
    主角: { 境界: '超脱境（DC:∞）', 灵石: { 下品灵石: 0, 中品灵石: 0, 上品灵石: 0, 极品灵石: 0, 仙灵石: 0 }, 气运: {} },
  };
  const hdInf = computeHeavenlyDaoEffectiveDc(infStat);
  assert.equal(hdInf.isInfinite, true);
  assert.equal(hdInf.effectiveDcDisplay, '∞');
  assert.equal(Number.isNaN(hdInf.normalEffectiveDc), false);

  // Legacy v5.6 save retains v5.6 combat formula (地+3, 天灵根+3, 外物上限+3, 气运+15, 压制30, 燃血>=40加+3)
  const v56Stat = {
    主角: {
      境界: '金丹中期（DC:52）',
      灵根: '天品单灵根',
      生命: 90,
      精血: 40,
      功法: { 太虚剑典: { 类型: '地阶上品', 境界: '小成', 熟练度: 40 } },
      器物: { 太阿剑: { 等级: '极品古宝', 类型: '主战', 损耗度: 0, 状态: '正常' } },
      气运: { 剑道独尊: { 类型: '主动', 效果: '剑意', 使用状态: '可用', 压制状态: '正常' } },
    },
  };
  const hd56 = computeHeavenlyDaoEffectiveDc(v56Stat);
  assert.equal(hd56.ruleVersion, 'v5.6');
  assert.equal(hd56.manualBonus, 3);
  assert.equal(hd56.spiritRootBonus, 3);
  assert.equal(hd56.normalExternalBonus, 1);
  assert.equal(hd56.fortuneSlotBonus, 15);
  assert.equal(hd56.suppressionBrackets.absoluteSuppressionMin, 30);
  assert.equal(hd56.burstRef.burnEssenceBonus, 3);
  assert.equal(hd56.burstRef.canBurnEssence40, true);

  // Companion fortunes never inflate computeRealHeroBonuses
  const bonuses = computeRealHeroBonuses('金丹中期（DC:90）', v571CombatStat.主角.气运, null, v571CombatStat);
  assert.equal(bonuses.activeCount, 3); // excludes companion
});

test('K3+K2: W01 Lingxi derives v5.7.1 realms (incl. 半步超脱 9999 & 超脱 ∞), assist +3/+5, and wallet-only read-only stone check', () => {
  const row = (name, desc = '剑意通神') => ({ 类型: '被动', 效果: desc, 使用状态: '常驻', 压制状态: '正常' });
  const makeState = (actStage = 5, eq = '真·剑痴') => ({
    actStage,
    zaohuaEssence: 100,
    bondLevel: 50,
    slots: {
      slot_1: { slotId: 'slot_1', fortuneName: eq, enhanceLevel: 0, equippedAtFloor: 1 },
      slot_2: { slotId: 'slot_2', fortuneName: '', enhanceLevel: 0, equippedAtFloor: 0 },
      slot_3: { slotId: 'slot_3', fortuneName: '', enhanceLevel: 0, equippedAtFloor: 0 },
      slot_4: { slotId: 'slot_4', fortuneName: '', enhanceLevel: 0, equippedAtFloor: 0 },
      slot_5: { slotId: 'slot_5', fortuneName: '', enhanceLevel: 0, equippedAtFloor: 0 },
      slot_6: { slotId: 'slot_6', fortuneName: '', enhanceLevel: 0, equippedAtFloor: 0 },
    },
    secondmentLedger: {},
    echoLogs: [],
  });

  // v5.7.1 半步超脱 (9999) + 超脱 (∞) + wallet-only 100:1 stones (0 wallet must NOT read bag 999)
  const v571Stat = {
    主角: {
      姓名: '主角',
      性别: '女',
      境界: '超脱境（DC:∞）',
      灵石: { 下品灵石: 0, 中品灵石: 1, 上品灵石: 0, 极品灵石: 0, 仙灵石: 0 },
      储物袋: { 下品灵石: { 数量: 999 } },
      气运: { '真·剑痴': row('真·剑痴'), [COMPANION_FORTUNE_NAMES[0]]: row('伴生') },
    },
    人物: {},
    道侣: {},
    玉简: {},
    灵宠: {},
  };
  const bridge = {
    getStatData: () => v571Stat,
    getWidgetState: () => makeState(5, '真·剑痴'),
    setWidgetState: (fn) => (typeof fn === 'function' ? fn(makeState(5, '真·剑痴')) : fn),
    getPendingActions: () => [],
    notify: () => {},
  };
  const ctxPrompt = w01Widget.promptSpec.buildContext(bridge);
  assert.equal(ctxPrompt.includes('+3DC/结阵+5DC'), true);
  assert.equal(ctxPrompt.includes('DC:∞') || ctxPrompt.includes('DC:9999'), true);
  assert.equal(ctxPrompt.includes(COMPANION_FORTUNE_NAMES[0]), false);
  // Wallet untouched (read-only)
  assert.equal(v571Stat.主角.灵石.中品灵石, 1);
  assert.equal(v571Stat.主角.储物袋.下品灵石.数量, 999);

  // Legacy v5.6 save retains +2DC/+3DC assist and v5.6 discrete scale
  const v56Bridge = {
    getStatData: () => ({
      主角: { 姓名: '旧主', 性别: '女', 境界: '化神初期（DC:97）', 储物袋: { 下品灵石: { 数量: 100 } }, 气运: { '真·剑痴': row('真·剑痴') } },
      人物: {}, 道侣: {}, 玉简: {}, 灵宠: {},
    }),
    getWidgetState: () => makeState(2, '真·剑痴'),
    getPendingActions: () => [],
    notify: () => {},
  };
  const v56Prompt = w01Widget.promptSpec.buildContext(v56Bridge);
  assert.equal(v56Prompt.includes('+2DC/结阵+3DC'), true);
  assert.equal(v56Prompt.includes('DC:∞'), false);
});
