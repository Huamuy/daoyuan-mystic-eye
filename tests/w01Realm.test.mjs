import test from 'node:test';
import assert from 'node:assert/strict';
import widget from '../modules/l2Widgets/tianming-zaohua-tai.js';

function scene(realm) {
  const stat = { 主角: { 境界: realm, 气运: { 剑痴: { 类型: '被动', 效果: '', 使用状态: '常驻', 压制状态: '造化台借调' } } } };
  let state = { actStage: 5, firstCondenseBonusClaimed: true, slots: {slot_1:{fortuneName:'剑痴'}} };
  const bridge = {
    getStatData: () => structuredClone(stat), getWidgetState: () => structuredClone(state),
    setWidgetState: s => { state = structuredClone(s); },
    mutateStatData: async fn => { Object.assign(stat, fn(structuredClone(stat))); return {ok:true}; },
  };
  return { stat, bridge, meta: () => widget.getLingxiMeta(bridge),
    sync: () => widget.sidecarSpec.onReconcileStatData({}, bridge) };
}

test('W01 高阶离散派生与上限，重开不改主角', async () => {
  for (const [realm, expected] of [['仙帝（DC:289）','半步超脱（DC:666）'],['半步超脱（DC:666）','超脱（DC:999）'],['超脱（DC:999）','超脱（DC:999）']]) {
    const h = scene(realm);
    assert.equal(h.meta().realmText,expected);
    await h.sync();
    await h.sync();
    assert.equal(h.stat.人物.灵汐.境界,expected);
    assert.equal(h.stat.玉简.灵汐.境界,expected);
    assert.equal(h.stat.主角.境界,realm);
  }
});

test('W01 无名和断层值只用于估算，不改旧档、修为或历史', async () => {
  for (const n of [298,299,300,315,665,666,998,999,1234]) {
    for (const realm of [n,String(n),'DC:'+n]) {
      const h = scene(realm);
      const custom = ['自定（DC:'+n+'）','旧注'];
      h.stat.人物 = { 灵汐:{ 境界:custom, 修为:72, 关系阶段:'本命器灵', 描述:'主角识海本命器灵灵汐（灵玥之姐）' } };
      h.stat.玉简 = { 灵汐:{ 境界:realm, 历史记录:{上次:'旧言'} } };
      assert.match(h.meta().realmText,n>=666?/^超脱/:/^半步超脱/);
      await h.sync(); await h.sync();
      assert.equal(h.stat.主角.境界,realm);
      assert.deepEqual(h.stat.人物.灵汐.境界,custom);
      assert.equal(h.stat.人物.灵汐.修为,72);
      assert.equal(h.stat.玉简.灵汐.境界,realm);
      assert.deepEqual(h.stat.玉简.灵汐.历史记录,{上次:'旧言'});
    }
  }
});

test('W01 有写入记录才更新，手改玉简与同名道侣各自保留', async () => {
  const h = scene('仙帝（DC:289）');
  await h.sync();
  h.stat.主角.境界='半步超脱（DC:666）';
  h.stat.玉简.灵汐.境界='半步超脱（DC:300）';
  await h.sync(); await h.sync();
  assert.equal(h.stat.人物.灵汐.境界,'超脱（DC:999）');
  assert.equal(h.stat.玉简.灵汐.境界,'半步超脱（DC:300）');
  h.stat.道侣={灵汐:{境界:'超脱（DC:315）',修为:7}};
  delete h.stat.人物.灵汐;
  await h.sync(); await h.sync();
  assert.deepEqual(h.stat.道侣.灵汐,{境界:'超脱（DC:315）',修为:7});
  assert.equal(h.stat.人物.灵汐,undefined);
  assert.match(h.meta().realmNotice,/保留/);
});
