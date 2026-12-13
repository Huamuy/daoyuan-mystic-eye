import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { FORTUNE_ROUTES as rows, fortuneRoute, fortuneGroup, groupRoutes,
  identifyFortune, readHeldFortunes } from '../modules/fortuneRoutes.js';
import { QIANYUAN_SELF_BODY_NAMES, KUNZE_SELF_BODY_NAMES } from '../modules/fortuneUiRegistry.js';
import { readFortuneView } from '../modules/fortuneView.js';
import { createFortuneSession, eligibleTargets } from '../modules/fortuneSession.js';
import { matchedActionSources, ruleForFortune } from '../modules/fortuneRules.js';
import { projectFortuneAccess } from '../modules/l2Access.js';
import { clearL2Widgets, registerL2Widget, getL2Widget, resolveWidgetAccess, resolveSupersededFortuneSets,
  createL2WidgetBridge, createHeadlessL2WidgetBridge } from '../modules/l2WidgetRegistry.js';

const cases = JSON.parse(readFileSync(new URL('fixtures/fortune-cases.json', import.meta.url), 'utf8'));
const id = n => rows[n].id;
const setup = { isDaoyuan: true, enabled: true, registered: true, renderable: true, canShow: true,
  target: '测试对象', targetPresent: true, targetGender: 'female', permission: true, heroAdult: true,
  targetAdult: true, targetEligible: true, isPet: false, vaultAllowed: true };
const groupOf = n => 'L2-' + String(n).padStart(2,'0');
function statFor(held, gender = 'female', off = [], cause = '借调') {
  const records = held.map(key => {
    const r = fortuneRoute(key);
    return [r.name, [{ id: [key, '身份'], poolId: r.poolId, 效果: [r.cardText, '原文'],
      压制状态: [off.includes(key) ? cause : '正常','说明'] },'气运']];
  });
  return { 主角: { 姓名: '测试主角', 性别: [gender === 'female' ? '女' : '男', '说明'],
    气运: [Object.fromEntries(records), '持有'] }, 人物: { 测试对象: [{ 性别: '女' },'人物'] } };
}
function attach(stat, permission = true) {
  const session = createFortuneSession();
  const a = session.attach(stat, setup);
  if (permission) {
    a.apply({ permission, heroAdult: true, vaultAllowed: true, targets: eligibleTargets(stat).map(t => t.ref) });
    session.attach(stat, setup);
  }
}

test('generator verifies the route source against the original unmodified catalogue', () => {
  const output = execFileSync(process.execPath, [fileURLToPath(new URL('../scripts/sync-fortune-routes.mjs', import.meta.url)), '--check']);
  assert.match(output.toString(), /749 routes, 21 groups/);
  assert.ok(Object.isFrozen(rows) && rows.every(Object.isFrozen));
  for (const field of ['id','ruleKey','caseId']) assert.equal(new Set(rows.map(x => x[field])).size, 749);
  assert.equal(new Set(rows.map(x => x.name)).size, 748);
  assert.equal(rows.filter(x => x.scopeDiff).length,25);
  assert.equal(rows.filter(x => x.descriptionDiff).length,49);
  assert.equal(rows.filter(x => x.proposedLane === 'review' && x.lane === 'restricted').length,42);
  for (const [key, counts] of Object.entries({
    role: { main: 153, regular: 244, add: 211, modify: 109, limit: 32 },
    lane: { public: 307, restricted: 356, vault: 33, 'story-only': 53 },
  })) {
    for (const [value, count] of Object.entries(counts)) assert.equal(rows.filter(r => r[key] === value).length,count,value);
  }
});

test('749 exact identities resolve with pool or true source and every VWD shape, without modifying the save', () => {
  for (const r of rows) {
    assert.equal(identifyFortune(r), r);
    assert.equal(identifyFortune({ name: r.name, poolId: r.poolId }), r);
    assert.equal(identifyFortune({ name: r.name, effect: ' ' + r.cardText + '\n' }), r);
    const stat = statFor([r.id]);
    stat.主角.气运[0].$meta = { 效果: '保留' };
    stat.主角 = [stat.主角,'主角'];
    const before = structuredClone(stat);
    const held = readHeldFortunes(stat);
    assert.equal(held.length,1);
    assert.equal(held[0].route, r);
    assert.equal(held[0].custom, false);
    assert.deepEqual(stat,before);
  }
});

test('homonyms, invalid IDs, altered text, metadata and fake prefixes never pick the first match', () => {
  const name = '吞噬进化';
  assert.equal(identifyFortune({ name }),null);
  for (const [i,j] of [[213,738],[738,213]]) {
    assert.equal(identifyFortune({ name, effect: rows[i].desc }),rows[i]);
    assert.equal(identifyFortune({ name, poolId: rows[j].poolId, effect: rows[i].desc }),null);
    assert.equal(identifyFortune({ name, id: id(j), effect: rows[i].desc }),null);
    assert.equal(identifyFortune({ name, id: id(i), poolId: rows[j].poolId }),null);
  }
  assert.equal(rows[738].pairedId,null);
  assert.equal(rows[213].pairedId,id(14));
  assert.equal(identifyFortune({ name: '诸天聊天群', id: id(12) }),null);
  assert.equal(identifyFortune({ name: '真・诸天聊天群' }),null);
  const stat = { 主角: { 气运: { [name]: { 类型: 'normal' }, 测试: '自拟', $x: {}, 空: null,
    诸天聊天群: { 效果: '小窗', poolId: 'normal', 来源池: 'true' },
    '真·诸天聊天群': { 效果: '按自定义规则' } } } };
  const list = readHeldFortunes(stat);
  assert.deepEqual(list.map(e => e.route?.id), [undefined,undefined,undefined,id(12)]);
  assert.ok(list.every(e => e.custom));
  assert.equal(list.at(-1).effect, '按自定义规则');
});

test('62 true pairs only use the owned, effective level, including 11 changes in role', () => {
  const ordinary = rows.filter(r => !r.isTrue && r.pairedId);
  assert.equal(ordinary.length,62);
  assert.equal(ordinary.filter(r => r.role !== fortuneRoute(r.pairedId).role).length,11);
  for (const r of ordinary) {
    const pair = [r.id,r.pairedId];
    for (const [held,off,expected] of [
      [[r.id],[],r.id], [[r.pairedId],[],r.pairedId], [pair,[],r.pairedId],
      [pair,[r.pairedId],r.id], [[r.pairedId],[r.pairedId],null],
    ]) {
      const stat = statFor(held,'female',off);
      attach(stat);
      const view = readFortuneView(stat,{ activeOnly:true });
      assert.deepEqual(view.records.map(e => e.route.id),expected ? [expected] : [],r.caseId);
    }
  }
});

test('244 regular IDs use five distinct destinations and exactly 28 battle markings', () => {
  for (const [key,n,combat] of [['A',56,0],['B',52,24],['C',47,3],['D',36,1],['E',53,0]]) {
    const items = groupRoutes('REG-' + key);
    assert.equal(items.length,n);
    assert.equal(items.filter(r => r.duelTag).length,combat);
    for (const r of items) {
      if (key === 'A') assert.ok((r.blueprintScope === 'male' ? QIANYUAN_SELF_BODY_NAMES : KUNZE_SELF_BODY_NAMES).has(r.name));
      const stat = statFor([r.id],r.activationScope);
      attach(stat);
      const view = readFortuneView(stat);
      assert.equal(view.records.length,key === 'E' ? 0 : 1, r.caseId);
    }
  }
});

async function installTestDescriptors() {
  clearL2Widgets();
  for (let i = 1; i <= 16; i++) {
    const g = fortuneGroup(groupOf(i));
    // Only 01–04 ship. The other descriptors exercise future permissions
    // through the same registry, without registering a fake in the plugin.
    registerL2Widget(i <= 4 ? (await import('../modules/l2Widgets/' + g.widgetId + '.js')).default : {
      id: g.widgetId, title: g.label, side: g.side, mount() {},
      matchFortunes: groupRoutes(g.group).filter(r => r.role === 'main').map(r => r.name),
    });
  }
}

test('all production gates match the 749 reference cases; 352 solo, 389 denied, 505 suppressed', async () => {
  await installTestDescriptors();
  let single = 0, denied = 0, suppressed = 0;
  assert.equal(cases.length,749);
  for (const [key, group, side, hero, others, placement, panel, mayCover, alone, without, off] of cases) {
    const r = fortuneRoute(key);
    const held = [...others,key];
    const c = { ...setup, group, side, hero, held, coveredIds: [key] };
    const decision = projectFortuneAccess(c);
    assert.equal(decision.panel,panel,key);
    assert.ok(decision[placement].includes(key),key);
    assert.equal(decision.superseded.includes(key),mayCover,key);
    const stat = statFor(held,hero);
    attach(stat);
    const opts = { side, charName: side === 'char' ? setup.target : '' };
    const widget = getL2Widget(r.widgetId);
    if (widget) {
      const access = resolveWidgetAccess(widget, stat, opts);
      assert.ok(access.panel && access[placement].includes(key),r.caseId);
      const coverage = new Map([[widget.id, { [side]: [key] }]]);
      const sets = resolveSupersededFortuneSets(stat,{ ...opts,coverage });
      assert.equal((side === 'user' ? sets.supersededUserFortunes : sets.supersededCharFortunes).has(r.name),mayCover,key);
      const deps = { getStatData: () => stat, ...opts, targetCharName: opts.charName };
      for (const create of [createL2WidgetBridge,createHeadlessL2WidgetBridge]) {
        const chips = create(widget,deps).getActiveSubFortunes();
        assert.equal(chips.some(item => item.id === key), placement === 'chips',key);
      }
    }
    if (alone) {
      single++;
      const solo = statFor([key],hero);
      attach(solo);
      assert.ok(projectFortuneAccess({ ...c,held:[key] })[alone].includes(key));
      assert.equal(resolveWidgetAccess(widget, solo, { ...opts, debugForceUnlock:true }).panel,false,key);
    }
    if (without) {
      denied++;
      assert.ok(projectFortuneAccess({ ...c,permission:false })[without].includes(key));
      const revoked = statFor(held,hero);
      attach(revoked,false);
      assert.ok(!readFortuneView(revoked,opts).records.some(e => e.route?.id === key));
      if (widget) {
        const a = resolveWidgetAccess(widget,revoked,{ ...opts, skipCanShow:true, debugForceUnlock:true });
        assert.ok(![...a.main,...a.chips].includes(key));
      }
    }
    if (off) {
      suppressed++;
      const inactive = statFor(held,hero,[key]);
      attach(inactive);
      assert.ok(projectFortuneAccess({ ...c,suppressed:[key] })[off].includes(key));
      const a = resolveWidgetAccess(widget,inactive,opts);
      assert.ok(![...a.main,...a.chips].includes(key));
    }
  }
  assert.deepEqual([single,denied,suppressed],[352,389,505]);
  clearL2Widgets();
});

test('749 rule contracts have distinct keys, readable conditions, sources, cases and fallbacks', () => {
  assert.equal(ruleForFortune('missing'),null);
  assert.equal(new Set(rows.map(r=>r.ruleKey)).size,749);
  const notes = readFileSync(new URL('../scripts/data/fortune-decisions.tsv',import.meta.url),'utf8')
    .trimEnd().split(/\r?\n/).slice(1).map(line => line.split('\t'));
  const decisions = new Map(notes.map(([key, ...rest])=>[key,rest]));
  assert.equal(notes.length,74);
  assert.equal(decisions.size,74);
  assert.equal(notes.filter(row=>row[1]==='effect').length,49);
  assert.equal(notes.filter(row=>row[1]==='activationScope').length,25);
  let review=0, generic=0;
  for (const r of rows) {
    const a = ruleForFortune(r.id);
    assert.ok(Object.isFrozen(a));
    for (const key of ['feature','featureLabel','display','condition','side','behavior','source','fallback']) {
      assert.ok(a[key]?.trim(),r.id+' '+key);
      assert.doesNotMatch(a[key],/undefined|null/);
    }
    assert.equal(a.ruleKey,r.ruleKey);
    assert.equal(a.caseId,'R-'+String(r.index).padStart(3,'0'));
    assert.equal(a.settlement,false);
    assert.equal(a.order,({main:0,limit:1,modify:2,add:3,regular:null})[r.role]);
    if (r.proposedLane==='review') {
      review++;
      assert.equal(r.lane,'restricted');
    }
    if (r.feature.startsWith('chip.')) {
      generic++;
      assert.ok(a.constraint);
      assert.equal(matchedActionSources([r],r.feature),false,r.id);
    }
    if (r.role==='modify'||r.role==='limit') assert.equal(matchedActionSources([r],r.feature),false);
    const fields = decisions.get(r.id);
    assert.equal(!!fields,!!(r.descriptionDiff||r.scopeDiff),r.id);
    if (!fields) continue;
    const [kind,version,reason,guard,hash] = fields;
    assert.ok(version&&reason&&guard,r.id);
    assert.equal(a.constraint,guard,r.id);
    assert.match(hash,/^[0-9a-f]{64}$/);
    if (kind==='effect') {
      assert.ok(r.cardText&&r.desc&&r.cardText!==r.desc);
      for (const text of [r.cardText,r.desc]) {
        const held = readHeldFortunes({主角:{气运:{[r.name]:{id:r.id,poolId:r.poolId,效果:text}}}});
        assert.equal(held[0].effect,text,r.id);
        assert.equal(held[0].custom,false,r.id);
      }
    } else assert.ok(r.scopeDiff);
  }
  assert.deepEqual([review,generic],[42,345]);
  assert.equal(matchedActionSources([rows[77],rows[426]],rows[77].feature),false);
});

test('505 live cases lose, suppress and restore abilities through both bridges without a remount', async () => {
  await installTestDescriptors();
  let total=0;
  for (const [key,group,side,hero,others,placement] of cases) {
    if (!group.startsWith('L2-')) continue;
    const widget = getL2Widget(fortuneRoute(key).widgetId);
    const held = [...others,key];
    const session = createFortuneSession();
    let stat;
    function attachCurrent(ids,off=[],cause) {
      stat=statFor(ids,hero,off,cause);
      return session.attach(stat,setup);
    }
    const initial = attachCurrent(held);
    assert.ok(initial.apply({permission:true,heroAdult:true,vaultAllowed:true,
      targets:eligibleTargets(stat).map(t=>t.ref)}));
    attachCurrent(held);
    const deps = {getStatData:()=>stat,side,targetCharName:side==='char'?setup.target:''};
    const bridges = [createL2WidgetBridge,createHeadlessL2WidgetBridge].map(make=>make(widget,deps));
    function verify(visible) {
      const access=resolveWidgetAccess(widget,stat,deps);
      assert.equal(access[placement].includes(key),visible,key);
      const values=bridges.map(b=>b.getActiveSubFortunes('ignored'));
      assert.deepEqual(values[0],values[1],key);
      assert.notEqual(values[0],values[1]);
      for (const chips of values) {
        assert.ok(Object.isFrozen(chips));
        assert.equal(chips.some(e=>e.id===key),visible&&placement==='chips',key);
        for (const chip of chips) {
          assert.ok(Object.isFrozen(chip));
          assert.deepEqual(Object.keys(chip).sort(),['feature','id','name','role']);
        }
      }
    }
    verify(true);
    for (const cause of ['压制','借调']) {
      attachCurrent(held,[key],cause);
      verify(false);
      attachCurrent(held);
      verify(true);
    }
    attachCurrent(placement==='chips'?[key]:others);
    verify(false);
    attachCurrent(held);
    verify(true);
    total++;
  }
  clearL2Widgets();
  assert.equal(total,505);
});

test('each actual status field respects suppression, damage, depletion and explicit negatives across all 749 IDs',()=>{
  const positive=['压制中','封印','损坏','借调','耗尽','未激活'];
  const negative=['未压制','未受压制','未封印','未借调','未耗尽','常驻'];
  for (const r of rows) {
    const stat=statFor([r.id]);
    const item=stat.主角.气运[0][r.name][0];
    for (const key of ['使用状态','状态','压制状态']) {
      for (const label of [...positive,...negative]) {
        item[key]=[label,'说明'];
        const [entry]=readHeldFortunes(stat);
        assert.equal(entry.suppressed,positive.includes(label),r.caseId+' '+label);
        if (entry.suppressed) assert.equal(entry.reason,label);
      }
      delete item[key];
    }
  }
});
