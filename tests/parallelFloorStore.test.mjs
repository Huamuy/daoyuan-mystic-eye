import test from 'node:test';
import assert from 'node:assert/strict';

import {
  PARALLEL_LINGXI_KEY,
  PARALLEL_QIYUN_KEY,
  LINGXI_SLOT_SPECS,
  createDefaultLingxiState,
  createDefaultQiyunState,
  conformLingxiState,
  conformQiyunState,
  readParallelFloorState,
  extractLegacyLingxiReadOnly,
  applyGentlePatch,
  writeParallelFloorStateSerialized,
  detectSwipeBagDivergence,
  bindParallelFloorStateToStat,
  getParallelFloorStateForStat,
} from '../core/parallelFloorStore.js';

function deepFreeze(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  Object.freeze(obj);
  for (const key of Object.keys(obj)) {
    deepFreeze(obj[key]);
  }
  return obj;
}

test('1. Constants, defaults, and gentle state conformance', () => {
  assert.equal(PARALLEL_LINGXI_KEY, 'dy_lingxi');
  assert.equal(PARALLEL_QIYUN_KEY, 'dy_qiyun');
  assert.equal(LINGXI_SLOT_SPECS.length, 6);
  assert.deepEqual(
    LINGXI_SLOT_SPECS.map((s) => [s.slotId, s.short, s.weight, s.unlockAct]),
    [
      ['slot_1', '天枢', 1.25, 0],
      ['slot_2', '青龙', 1.1, 0],
      ['slot_3', '朱雀', 1.1, 0],
      ['slot_4', '玄武', 1.0, 0],
      ['slot_5', '太阴', 1.15, 3],
      ['slot_6', '太阳', 1.3, 5],
    ]
  );

  const defLingxi = createDefaultLingxiState();
  assert.deepEqual(defLingxi, {
    schemaVersion: 1,
    actStage: 0,
    storyFlags: [],
    bond: 0,
    activeForm: 'qingling',
    unlockedForms: ['qingling'],
    zaohuaEssence: 0,
    firstCondenseBonusClaimed: false,
    slots: {
      slot_1: { fortune: null, lv: 0 },
      slot_2: { fortune: null, lv: 0 },
      slot_3: { fortune: null, lv: 0 },
      slot_4: { fortune: null, lv: 0 },
      slot_5: { fortune: null, lv: 0 },
      slot_6: { fortune: null, lv: 0 },
    },
    fateLedger: { drawnRealms: [], smallPity: 0, bigPity: 0 },
    floorScene: { mood: '', form: '', line: '', whispers: [], appliedIngestIds: [] },
  });

  const defQiyun = createDefaultQiyunState();
  assert.deepEqual(defQiyun, {
    schemaVersion: 1,
    trackers: {},
    widgets: {},
    floorScene: { qiyunFx: [], charStates: [] },
  });

  // Gentle coercion & clamping
  const whispers25 = Array.from({ length: 25 }, (_, i) => ({ id: `w${i}`, text: `msg-${i}` }));
  const conformedLingxi = conformLingxiState({
    actStage: '99',
    bond: '1450',
    zaohuaEssence: '-42',
    firstCondenseBonusClaimed: 'true',
    activeForm: 'not_a_form',
    unlockedForms: ['feiyan', 'bad_form', 'feiyan'],
    storyFlags: ['  flag_a ', '', 'flag_a', 'flag_b'],
    slots: {
      slot_1: { fortune: ' 剑痴 ', lv: '7' },
      slot_2: { fortune: '', lv: '-3' },
      slot_99: { fortune: '非法槽位', lv: 5 },
    },
    fateLedger: { drawnRealms: ['炼气', '炼气', '筑基'], smallPity: '14', bigPity: '-5' },
    floorScene: { mood: ' 娇嗔 ', form: 'feiyan', line: ' 哼 ', whispers: whispers25 },
  });

  assert.equal(conformedLingxi.actStage, 5);
  assert.equal(conformedLingxi.bond, 1000);
  assert.equal(conformedLingxi.zaohuaEssence, 0);
  assert.equal(conformedLingxi.firstCondenseBonusClaimed, true);
  assert.equal(conformedLingxi.activeForm, 'qingling');
  assert.deepEqual(conformedLingxi.unlockedForms, ['qingling', 'feiyan']);
  assert.deepEqual(conformedLingxi.storyFlags, ['flag_a', 'flag_b']);
  assert.deepEqual(conformedLingxi.slots.slot_1, { fortune: '剑痴', lv: 5 });
  assert.deepEqual(conformedLingxi.slots.slot_2, { fortune: null, lv: 0 });
  assert.equal(Object.hasOwn(conformedLingxi.slots, 'slot_99'), false);
  assert.deepEqual(conformedLingxi.fateLedger, {
    drawnRealms: ['炼气', '筑基'],
    smallPity: 14,
    bigPity: 0,
  });
  assert.equal(conformedLingxi.floorScene.whispers.length, 20);
  assert.equal(conformedLingxi.floorScene.whispers[0].id, 'w5');
  assert.equal(conformedLingxi.floorScene.whispers[19].id, 'w24');

  const conformedQiyun = conformQiyunState({
    trackers: { swordStacks: 3, __proto__: { hacked: true } },
    floorScene: {
      qiyunFx: [{ name: '重瞳者', target: '魔修', id: 'R-021', pool: 'hero', text: '看穿破绽' }],
      charStates: [{ name: '苏清浅', present: 'false', mood: '警惕', note: '暗中观察' }],
    },
  });
  assert.equal(conformedQiyun.trackers.swordStacks, 3);
  assert.equal(({}).hacked, undefined);
  assert.equal(conformedQiyun.floorScene.charStates[0].present, false);
  assert.equal(conformedQiyun.floorScene.qiyunFx[0].name, '重瞳者');
});

test('2. Upward reverse baseline scan over blank floors preserves persistent state & scopes floorScene', () => {
  const whispers22 = Array.from({ length: 22 }, (_, i) => ({ id: `h${i}`, text: `whisper-${i}` }));
  const floor2Lingxi = {
    schemaVersion: 1,
    actStage: 3,
    storyFlags: ['mirror_origin'],
    bond: 260,
    activeForm: 'feiyan',
    unlockedForms: ['qingling', 'feiyan'],
    zaohuaEssence: 185,
    firstCondenseBonusClaimed: true,
    slots: {
      slot_1: { fortune: '剑痴', lv: 3 },
      slot_2: { fortune: null, lv: 0 },
      slot_3: { fortune: null, lv: 0 },
      slot_4: { fortune: null, lv: 0 },
      slot_5: { fortune: null, lv: 1 },
      slot_6: { fortune: null, lv: 0 },
    },
    fateLedger: { drawnRealms: ['炼气', '筑基', '金丹'], smallPity: 9, bigPity: 18 },
    floorScene: {
      mood: '灵动',
      form: 'feiyan',
      line: '旧楼层台词不应原封不动冒充新楼层输出',
      whispers: whispers22,
    },
  };
  const floor2Qiyun = {
    schemaVersion: 1,
    trackers: { eyeCooldown: 2, killCount: 7 },
    floorScene: {
      qiyunFx: [{ name: '剑痴', target: '主角', id: 'R-001', pool: 'hero', text: '剑意沸腾' }],
      charStates: [{ name: '林长老', present: true, mood: '惊愕', note: '旧楼层在场' }],
    },
  };

  const chat = [
    { mes: 'floor 0', swipe_id: 0, variables: [{}] },
    { mes: 'floor 1', swipe_id: 0, variables: [] },
    {
      mes: 'floor 2',
      swipe_id: 1,
      variables: [
        { [PARALLEL_LINGXI_KEY]: { actStage: 0, bond: 1 } }, // swipe 0 (inactive)
        { [PARALLEL_LINGXI_KEY]: floor2Lingxi, [PARALLEL_QIYUN_KEY]: floor2Qiyun }, // swipe 1 (active)
      ],
    },
    { mes: 'floor 3 (blank)', swipe_id: 0, variables: [{}] },
    { mes: 'floor 4 (no vars)', swipe_id: 0 },
    { mes: 'floor 5 (current empty)', swipe_id: 0, variables: [{ stat_data: {} }] },
  ];

  const statData = {
    主角: {
      气运: {
        剑痴: { 类型: '被动', 压制状态: ['造化台借调', '借调给造化台'] },
      },
    },
  };

  const res = readParallelFloorState({
    chat,
    floorIdx: 5,
    swipeId: 0,
    getFloorVars: (i) => (i === 5 ? { stat_data: {} } : undefined),
    statData,
  });

  assert.equal(res.sourceFloorIdx, 2);
  assert.equal(res.inheritedFromLegacy, false);
  assert.equal(res.swipeDivergence.diverged, false);

  // Persistent lingxi fields preserved
  assert.equal(res.lingxi.actStage, 3);
  assert.equal(res.lingxi.bond, 260);
  assert.equal(res.lingxi.activeForm, 'feiyan');
  assert.deepEqual(res.lingxi.unlockedForms, ['qingling', 'feiyan']);
  assert.equal(res.lingxi.zaohuaEssence, 185);
  assert.deepEqual(res.lingxi.slots.slot_1, { fortune: '剑痴', lv: 3 });
  assert.deepEqual(res.lingxi.fateLedger, { drawnRealms: ['炼气', '筑基', '金丹'], smallPity: 9, bigPity: 18 });
  // Whisper history carried forward capped at last 20
  assert.equal(res.lingxi.floorScene.whispers.length, 20);
  assert.equal(res.lingxi.floorScene.whispers[0].id, 'h2');
  assert.equal(res.lingxi.floorScene.whispers[19].id, 'h21');
  // Per-floor scene cleared when inherited from earlier floor
  assert.equal(res.lingxi.floorScene.line, '');
  assert.equal(res.lingxi.floorScene.mood, '');

  // Qiyun trackers preserved, per-floor FX/charStates cleanly scoped (empty on blank floor 5)
  assert.deepEqual(res.qiyun.trackers, { eyeCooldown: 2, killCount: 7 });
  assert.deepEqual(res.qiyun.floorScene, { qiyunFx: [], charStates: [] });
});

test('3. Swipe rollback isolates swipes on current floor and falls back to earlier floor baseline', () => {
  const chat = [
    {
      mes: 'floor 0',
      swipe_id: 0,
      variables: [
        {
          [PARALLEL_LINGXI_KEY]: {
            actStage: 1,
            bond: 80,
            activeForm: 'qingling',
            unlockedForms: ['qingling'],
            floorScene: { mood: '平静', form: 'qingling', line: '第0层', whispers: [{ id: 'w0', text: '早安' }] },
          },
        },
      ],
    },
    {
      mes: 'floor 1',
      swipe_id: 1,
      variables: [
        {
          // Swipe 0 had advanced bond to 200
          [PARALLEL_LINGXI_KEY]: {
            actStage: 2,
            bond: 200,
            activeForm: 'feiyan',
            unlockedForms: ['qingling', 'feiyan'],
            floorScene: { mood: '炽热', form: 'feiyan', line: '分支0台词', whispers: [{ id: 'w1', text: '分支0' }] },
          },
        },
        {
          // Swipe 1 is freshly rolled/empty
        },
      ],
    },
  ];

  // Reading swipe 0 gets swipe 0's exact floor scene
  const swipe0 = readParallelFloorState({ chat, floorIdx: 1, swipeId: 0 });
  assert.equal(swipe0.sourceFloorIdx, 1);
  assert.equal(swipe0.lingxi.bond, 200);
  assert.equal(swipe0.lingxi.floorScene.line, '分支0台词');

  // Reading swipe 1 MUST NOT leak swipe 0 — rolls back to floor 0 baseline
  const swipe1 = readParallelFloorState({ chat, floorIdx: 1, swipeId: 1 });
  assert.equal(swipe1.sourceFloorIdx, 0);
  assert.equal(swipe1.lingxi.bond, 80);
  assert.equal(swipe1.lingxi.actStage, 1);
  assert.equal(swipe1.lingxi.floorScene.whispers.length, 1);
  assert.equal(swipe1.lingxi.floorScene.whispers[0].id, 'w0');
});

test('4. Read-only legacy migration handles schemaVersion 4 & v2 envelopes, discards needs_review, cross-checks statData, and never mutates chatMetadata', () => {
  const statData = {
    主角: {
      气运: {
        剑痴: { 类型: '被动', 效果: '剑意', 使用状态: '常驻', 压制状态: ['造化台借调', '已借调'] },
        重瞳者: { 类型: '被动', 效果: '重瞳', 使用状态: '常驻', 压制状态: ['正常', '未借调'] },
      },
    },
  };

  // Case A: Stage 1C envelope (top-level schemaVersion 4 + v2 with needs_review & lingxiIntent)
  const legacyMetaA = {
    daoyuan_l2_widgets_v1: {
      'tianming-zaohua-tai': {
        schemaVersion: 4,
        actStage: 2,
        zaohuaEssence: 95,
        firstCondenseBonusClaimed: true,
        unlockedForms: ['qingling', 'feiyan'],
        transmogLockedForm: 'feiyan',
        bondLevel: 76,
        moodLine: '器灵轻笑',
        slots: {
          slot_1: { slotId: 'slot_1', fortuneName: '剑痴', enhanceLevel: 3, equippedAtFloor: 5 },
          slot_2: { slotId: 'slot_2', fortuneName: '重瞳者', enhanceLevel: 2, equippedAtFloor: 6 },
          slot_3: { slotId: 'slot_3', fortuneName: '已遗失气运', enhanceLevel: 1, equippedAtFloor: 7 },
        },
        echoLogs: [{ id: 'e1', at: 1000, speaker: '道主传念', text: '在吗', reply: '在呢', channel: 'immediate' }],
        v2: {
          version: 2,
          rev: 4,
          rollbackReadonly: true,
          lingxiIntent: { actionId: 'act-1', writeState: 'write_ok_unconfirmed' },
          actionLedger: {
            active: [{ actionId: 'act-1', status: 'needs_review' }],
            receipts: [],
          },
        },
      },
    },
  };
  const snapshotBeforeA = structuredClone(legacyMetaA);
  deepFreeze(legacyMetaA); // Guarantees any mutation attempt throws TypeError

  const migratedA = extractLegacyLingxiReadOnly(legacyMetaA, statData);
  assert.ok(migratedA);
  assert.deepEqual(legacyMetaA, snapshotBeforeA); // Strict deep equality unchanged
  assert.equal(migratedA.schemaVersion, 1);
  assert.equal(migratedA.actStage, 2);
  assert.equal(migratedA.bond, 76);
  assert.equal(migratedA.zaohuaEssence, 95);
  assert.equal(migratedA.firstCondenseBonusClaimed, true);
  assert.equal(migratedA.activeForm, 'feiyan');
  assert.deepEqual(migratedA.unlockedForms, ['qingling', 'feiyan']);
  // Slot cross-check: ONLY 剑痴 has 压制状态 === '造化台借调'
  assert.deepEqual(migratedA.slots.slot_1, { fortune: '剑痴', lv: 3 });
  assert.deepEqual(migratedA.slots.slot_2, { fortune: null, lv: 2 }); // status was '正常'
  assert.deepEqual(migratedA.slots.slot_3, { fortune: null, lv: 1 }); // missing in bag
  // needs_review / v2 lock state completely discarded
  assert.equal(Object.hasOwn(migratedA, 'v2'), false);
  assert.equal(Object.hasOwn(migratedA, 'needs_review'), false);
  assert.equal(migratedA.floorScene.whispers.length, 1);
  assert.equal(migratedA.floorScene.whispers[0].reply, '在呢');

  // Case B: direct v2 envelope `{ version: 2, payload: { ... } }` and `{ version: 2, data: { ... } }`
  for (const field of ['data', 'state', 'payload']) {
    const metaB = {
      daoyuan_l2_widgets_v1: {
        'tianming-zaohua-tai': {
          version: 2,
          needs_review: true,
          [field]: {
            schemaVersion: 4,
            actStage: 4,
            bondLevel: 88,
            slots: {
              slot_1: { fortuneName: '剑痴', enhanceLevel: 4 },
            },
          },
        },
      },
    };
    const snapB = structuredClone(metaB);
    deepFreeze(metaB);
    const resB = extractLegacyLingxiReadOnly(metaB, statData);
    assert.deepEqual(metaB, snapB);
    assert.equal(resB.actStage, 4);
    assert.equal(resB.bond, 88);
    assert.deepEqual(resB.slots.slot_1, { fortune: '剑痴', lv: 4 });
  }

  // Case C: readParallelFloorState triggers legacy ONLY when #floorIdx..#0 has NO dy_lingxi
  const blankChat = [{ mes: 'f0', swipe_id: 0, variables: [{}] }];
  const fromLegacy = readParallelFloorState({
    chat: blankChat,
    floorIdx: 0,
    chatMetadata: legacyMetaA,
    statData,
  });
  assert.equal(fromLegacy.inheritedFromLegacy, true);
  assert.equal(fromLegacy.sourceFloorIdx, -1);
  assert.equal(fromLegacy.lingxi.actStage, 2);
  assert.equal(fromLegacy.lingxi.slots.slot_1.fortune, '剑痴');
  assert.equal(fromLegacy.lingxi.slots.slot_2.fortune, null);

  // If floor 0 already has dy_lingxi, legacy MUST NOT override it
  const existingChat = [
    { mes: 'f0', swipe_id: 0, variables: [{ [PARALLEL_LINGXI_KEY]: { actStage: 5, bond: 500 } }] },
  ];
  const notLegacy = readParallelFloorState({
    chat: existingChat,
    floorIdx: 0,
    chatMetadata: legacyMetaA,
    statData,
  });
  assert.equal(notLegacy.inheritedFromLegacy, false);
  assert.equal(notLegacy.sourceFloorIdx, 0);
  assert.equal(notLegacy.lingxi.actStage, 5);
  assert.equal(notLegacy.lingxi.bond, 500);
});

test('5. Gentle tolerant JSON Patch engine supports add/insert/replace/remove/move/delta, coerces/clamps, and skips bad ops without throwing', () => {
  const initial = {
    lingxi: createDefaultLingxiState(),
    qiyun: createDefaultQiyunState(),
  };
  initial.lingxi.slots.slot_1 = { fortune: '剑痴', lv: 2 };
  initial.lingxi.bond = 950;
  initial.lingxi.storyFlags = ['intro', 'old_flag'];

  const ops = [
    // Direct root paths & numeric string coercion + clamping
    { op: 'replace', path: '/actStage', value: '4' },
    { op: 'delta', path: '/bond', value: '120' }, // 950 + 120 -> clamped to 1000
    { op: 'delta', path: '/lingxi/zaohuaEssence', value: 45 },
    { op: 'insert', path: '/unlockedForms/-', value: 'feiyan' },
    { op: 'replace', path: '/lingxi/activeForm', value: 'feiyan' },
    { op: 'replace', path: '/firstCondenseBonusClaimed', value: 'true' },
    // Move fortune from slot_1 to slot_2
    { op: 'move', from: '/slots/slot_1/fortune', path: '/slots/slot_2/fortune' },
    // Delta slot lv with clamping
    { op: 'delta', path: '/slots/slot_1/lv', value: '10' }, // 2 + 10 -> clamped to 5
    // Remove array item
    { op: 'remove', path: '/storyFlags/1' },
    { op: 'add', path: '/storyFlags/-', value: 'new_flag' },
    // Qiyun trackers auto-create nested path + delta
    { op: 'add', path: '/qiyun/trackers/swordIntent/stacks', value: '3' },
    { op: 'delta', path: '/qiyun/trackers/swordIntent/stacks', value: 2 },
    // --- Bad / invalid ops that MUST be skipped without throwing or blocking valid ops ---
    { op: 'explode', path: '/bond', value: 1 },
    { op: 'delta', path: '/bond', value: 'not-a-number' },
    { op: 'replace', path: '/activeForm', value: 'illegal_form' },
    { op: 'add', path: '/slots/slot_99/lv', value: 3 },
    { op: 'add', path: '/__proto__/polluted', value: true },
    { op: 'remove', path: '/unlockedForms/0' }, // cannot remove default qingling
    { op: 'remove', path: '/storyFlags/99' }, // out of bounds
    // Valid op AFTER bad ops must still apply!
    { op: 'add', path: '/qiyun/trackers/survived', value: 'true' },
  ];

  const snapInitial = structuredClone(initial);
  const res = applyGentlePatch(initial, ops, { root: 'both' });

  // Input state never mutated
  assert.deepEqual(initial, snapInitial);

  assert.equal(res.appliedCount, 13);
  assert.equal(res.skippedOps.length, 7);
  assert.equal(res.warnings.length, 7);

  assert.equal(res.lingxi.actStage, 4);
  assert.equal(res.lingxi.bond, 1000);
  assert.equal(res.lingxi.zaohuaEssence, 45);
  assert.deepEqual(res.lingxi.unlockedForms, ['qingling', 'feiyan']);
  assert.equal(res.lingxi.activeForm, 'feiyan');
  assert.equal(res.lingxi.firstCondenseBonusClaimed, true);
  assert.deepEqual(res.lingxi.slots.slot_1, { fortune: null, lv: 5 });
  assert.deepEqual(res.lingxi.slots.slot_2, { fortune: '剑痴', lv: 0 });
  assert.deepEqual(res.lingxi.storyFlags, ['intro', 'new_flag']);
  assert.equal(res.qiyun.trackers.swordIntent.stacks, 5);
  assert.equal(res.qiyun.trackers.survived, true);
  assert.equal(({}).polluted, undefined);
});

test('6. Serialized per-(chatId, floorIdx) write guard awaits MVU idle, serializes concurrent writes, and never touches stat_data', async () => {
  const mvuStatRef = { 主角: { 姓名: '陆尘', 生命: 100 } };
  const floorBucket = {
    stat_data: mvuStatRef,
    unrelatedPluginFlag: 'keep-me',
  };

  let mvuBusy = true;
  let releaseMvu;
  const mvuIdlePromise = new Promise((resolve) => {
    releaseMvu = () => {
      mvuBusy = false;
      resolve();
    };
  });

  const events = [];
  const seenOptions = [];
  const updateVariablesWith = async (fn, option) => {
    seenOptions.push(option);
    assert.equal(mvuBusy, false, 'Must wait for MVU idle before mutating floor variables');
    // Simulate async host flush
    await new Promise((r) => setTimeout(r, 10));
    const ret = fn(floorBucket);
    assert.equal(ret, floorBucket, 'Must mutate bucket in-place without replacing whole bucket');
    return ret;
  };

  const p1 = writeParallelFloorStateSerialized({
    chatId: 'chat-alpha',
    floorIdx: 7,
    swipeId: 0,
    waitForMvuIdle: () => mvuIdlePromise,
    updateVariablesWith,
    updater: ({ lingxi }) => {
      events.push(`w1-start:${lingxi.bond}`);
      return {
        lingxi: { ...lingxi, bond: lingxi.bond + 15 },
        qiyun: { trackers: { step: 1 } },
      };
    },
    onAfterWrite: (r) => events.push(`w1-end:${r.lingxi.bond}`),
  });

  // Throwing write in the middle must NOT deadlock subsequent writes
  const pFail = writeParallelFloorStateSerialized({
    chatId: 'chat-alpha',
    floorIdx: 7,
    swipeId: 0,
    waitForMvuIdle: () => mvuIdlePromise,
    updateVariablesWith,
    updater: () => {
      events.push('wFail-throw');
      throw new Error('simulated updater error');
    },
  });

  const p2 = writeParallelFloorStateSerialized({
    chatId: 'chat-alpha',
    floorIdx: 7,
    swipeId: 0,
    waitForMvuIdle: () => mvuIdlePromise,
    updateVariablesWith,
    getVariables: () => floorBucket,
    updater: async ({ lingxi, qiyun }) => {
      events.push(`w2-start:${lingxi.bond}`);
      await new Promise((r) => setTimeout(r, 5));
      return {
        lingxi: { ...lingxi, bond: lingxi.bond + 25 },
        qiyun: { ...qiyun, trackers: { ...qiyun.trackers, step: 2 } },
      };
    },
    onAfterWrite: (r) => events.push(`w2-end:${r.lingxi.bond}`),
  });

  // Release MVU after all 3 calls are queued
  setTimeout(releaseMvu, 15);

  const [r1, rFailSettled, r2] = await Promise.all([
    p1,
    pFail.then(
      () => ({ threw: false }),
      (err) => ({ threw: true, message: err.message })
    ),
    p2,
  ]);

  assert.equal(r1.ok, true);
  assert.equal(r1.lingxi.bond, 15);
  assert.equal(rFailSettled.threw, true);
  assert.equal(r2.ok, true);
  assert.equal(r2.lingxi.bond, 40);

  // Strict serialization order preserved
  assert.deepEqual(events, ['w1-start:0', 'w1-end:15', 'wFail-throw', 'w2-start:15', 'w2-end:40']);

  // Correct TavernHelper message target option used
  for (const opt of seenOptions) {
    assert.deepEqual(opt, { type: 'message', message_id: 7 });
  }

  // stat_data reference & contents completely untouched
  assert.equal(floorBucket.stat_data, mvuStatRef);
  assert.deepEqual(floorBucket.stat_data, { 主角: { 姓名: '陆尘', 生命: 100 } });
  assert.equal(floorBucket.unrelatedPluginFlag, 'keep-me');
  assert.equal(floorBucket[PARALLEL_LINGXI_KEY].bond, 40);
  assert.equal(floorBucket[PARALLEL_QIYUN_KEY].trackers.step, 2);
});

test('7. detectSwipeBagDivergence detects missing & non-seconded slots and aligns immutably', () => {
  const lingxi = createDefaultLingxiState();
  lingxi.slots.slot_1 = { fortune: '剑痴', lv: 4 };
  lingxi.slots.slot_2 = { fortune: '重瞳者', lv: 2 };
  lingxi.slots.slot_3 = { fortune: '吞噬进化', lv: 3 };

  const statData = {
    主角: {
      气运: {
        剑痴: { 类型: '被动', 压制状态: ['造化台借调', '借调中'] },
        重瞳者: { 类型: '被动', 压制状态: ['正常', '已归还'] },
        // 吞噬进化 missing after swipe rollback
      },
    },
  };

  const snapBefore = structuredClone(lingxi);
  const div = detectSwipeBagDivergence(lingxi, statData);

  assert.equal(div.diverged, true);
  assert.deepEqual(div.mismatchedSlots, [
    { slotId: 'slot_2', fortuneName: '重瞳者', reason: 'not_seconded' },
    { slotId: 'slot_3', fortuneName: '吞噬进化', reason: 'missing_in_bag' },
  ]);

  const aligned = div.alignState(lingxi);
  // Original state not mutated
  assert.deepEqual(lingxi, snapBefore);
  // Valid seconded slot intact; mismatched slots cleared to null while preserving lv
  assert.deepEqual(aligned.slots.slot_1, { fortune: '剑痴', lv: 4 });
  assert.deepEqual(aligned.slots.slot_2, { fortune: null, lv: 2 });
  assert.deepEqual(aligned.slots.slot_3, { fortune: null, lv: 3 });

  // Re-checking aligned state reports zero divergence
  const afterCheck = detectSwipeBagDivergence(aligned, statData);
  assert.equal(afterCheck.diverged, false);
  assert.deepEqual(afterCheck.mismatchedSlots, []);
});

test('8. Edge cases: partial-key write preserves reverse scan, independent lingxi/qiyun floors, and single-root gentle patches', async () => {
  // Partial write (only qiyun) must NOT stamp default dy_lingxi onto current floor
  const bucket = { stat_data: { ok: true } };
  const writeRes = await writeParallelFloorStateSerialized({
    chatId: 'chat-edge',
    floorIdx: 3,
    updateVariablesWith: (fn) => fn(bucket),
    updater: () => ({
      qiyun: {
        trackers: { eyeSeen: 1 },
        floorScene: { qiyunFx: [{ name: '重瞳者', text: '现世' }], charStates: [] },
      },
    }),
  });
  assert.equal(writeRes.ok, true);
  assert.equal(Object.hasOwn(bucket, PARALLEL_LINGXI_KEY), false);
  assert.equal(bucket[PARALLEL_QIYUN_KEY].trackers.eyeSeen, 1);

  // Independent scan: floor 3 has dy_qiyun, floor 1 has dy_lingxi
  const chat = [
    { mes: 'f0', swipe_id: 0, variables: [{}] },
    { mes: 'f1', swipe_id: 0, variables: [{ [PARALLEL_LINGXI_KEY]: { actStage: 2, bond: 120 } }] },
    { mes: 'f2', swipe_id: 0, variables: [{}] },
    { mes: 'f3', swipe_id: 0, variables: [bucket] },
  ];
  const scan = readParallelFloorState({ chat, floorIdx: 3 });
  assert.equal(scan.lingxi.actStage, 2);
  assert.equal(scan.lingxi.bond, 120);
  assert.equal(scan.qiyun.floorScene.qiyunFx.length, 1);
  assert.equal(scan.qiyun.floorScene.qiyunFx[0].name, '重瞳者');
  assert.equal(scan.lingxiSourceFloorIdx, 1);
  assert.equal(scan.qiyunSourceFloorIdx, 3);

  // Single-root patches ('lingxi' and 'qiyun') + empty/null ops safety
  const pLingxi = applyGentlePatch(
    scan.lingxi,
    [{ op: 'delta', path: '/bond', value: 30 }],
    { root: 'lingxi' }
  );
  assert.equal(pLingxi.appliedCount, 1);
  assert.equal(pLingxi.lingxi.bond, 150);

  const pQiyun = applyGentlePatch(
    scan.qiyun,
    [{ op: 'delta', path: '/trackers/eyeSeen', value: '4' }],
    { root: 'qiyun' }
  );
  assert.equal(pQiyun.appliedCount, 1);
  assert.equal(pQiyun.qiyun.trackers.eyeSeen, 5);

  const pNull = applyGentlePatch({ lingxi: scan.lingxi, qiyun: scan.qiyun }, null);
  assert.equal(pNull.appliedCount, 0);
  assert.equal(pNull.warnings.length, 0);
});

test('9. appliedIngestIds conforms (unique, capped at 16), persists on same floor, and resets across floors/swipes', () => {
  const ids20 = Array.from({ length: 20 }, (_, i) => `ing_${i}`);
  const conformed = conformLingxiState({
    floorScene: {
      appliedIngestIds: ['  ing_0 ', '', null, ...ids20, 'ing_19'],
    },
  });
  assert.equal(conformed.floorScene.appliedIngestIds.length, 16);
  assert.equal(conformed.floorScene.appliedIngestIds[0], 'ing_4');
  assert.equal(conformed.floorScene.appliedIngestIds[15], 'ing_19');

  const chat = [
    {
      mes: 'f0',
      swipe_id: 0,
      variables: [
        {
          [PARALLEL_LINGXI_KEY]: {
            actStage: 2,
            bond: 15,
            floorScene: {
              mood: '轻快',
              form: 'qingling',
              line: '已入账',
              whispers: [{ id: 'w0', text: 'hi' }],
              appliedIngestIds: ['chat1::0::0::abc'],
            },
          },
        },
        {}, // swipe 1 empty
      ],
    },
    { mes: 'f1 blank', swipe_id: 0, variables: [{}] },
  ];

  // Same floor & swipe preserves appliedIngestIds (supports F5 reload idempotency)
  const sameFloor = readParallelFloorState({ chat, floorIdx: 0, swipeId: 0 });
  assert.deepEqual(sameFloor.lingxi.floorScene.appliedIngestIds, ['chat1::0::0::abc']);

  // Newer blank floor clears appliedIngestIds while preserving persistent bond & whispers
  const nextFloor = readParallelFloorState({ chat, floorIdx: 1, swipeId: 0 });
  assert.equal(nextFloor.sourceFloorIdx, 0);
  assert.equal(nextFloor.lingxi.bond, 15);
  assert.deepEqual(nextFloor.lingxi.floorScene.appliedIngestIds, []);
  assert.equal(nextFloor.lingxi.floorScene.whispers.length, 1);

  // Different swipe on same floor does not leak swipe 0's appliedIngestIds
  const otherSwipe = readParallelFloorState({ chat, floorIdx: 0, swipeId: 1 });
  assert.equal(otherSwipe.sourceFloorIdx, -1);
  assert.deepEqual(otherSwipe.lingxi.floorScene.appliedIngestIds, []);

  // Gentle patch can append to appliedIngestIds
  const patched = applyGentlePatch(
    sameFloor.lingxi,
    [{ op: 'add', path: '/floorScene/appliedIngestIds/-', value: 'chat1::0::0::def' }],
    { root: 'lingxi' }
  );
  assert.equal(patched.appliedCount, 1);
  assert.deepEqual(patched.lingxi.floorScene.appliedIngestIds, ['chat1::0::0::abc', 'chat1::0::0::def']);
});

test('10. bindParallelFloorStateToStat & getParallelFloorStateForStat WeakMap helpers', () => {
  const statA = { 主角: { 姓名: '陆尘' } };
  const statB = { 主角: { 姓名: '苏清浅' } };
  const stateA = { lingxi: { actStage: 3, activeForm: 'taichu' }, qiyun: createDefaultQiyunState() };

  // Null/primitive inputs are safely ignored without throwing
  assert.equal(bindParallelFloorStateToStat(null, stateA), false);
  assert.equal(bindParallelFloorStateToStat('not-obj', stateA), false);
  assert.equal(getParallelFloorStateForStat(null), null);
  assert.equal(getParallelFloorStateForStat(statA), null);

  // Bind and retrieve without mutating statA
  const snapA = structuredClone(statA);
  assert.equal(bindParallelFloorStateToStat(statA, stateA), true);
  assert.deepEqual(statA, snapA);
  assert.equal(getParallelFloorStateForStat(statA), stateA);
  assert.equal(getParallelFloorStateForStat(statB), null);

  // Unbind via null
  assert.equal(bindParallelFloorStateToStat(statA, null), false);
  assert.equal(getParallelFloorStateForStat(statA), null);
});

test('11. dy_qiyun.widgets dictionary: sanitizeJsonSafe conformance, upward inheritance across blank floors, and /qiyun/widgets/<widgetId> gentle patch', () => {
  const conformed = conformQiyunState({
    widgets: {
      'daoqu-yudie': { reports: { 'char::云舒': { sensitivityScore: 88 } }, __proto__: { polluted: true } },
      'bad-primitive': 'ignore-me',
      'bad-array': [1, 2, 3],
    },
  });
  assert.deepEqual(conformed.widgets, {
    'daoqu-yudie': { reports: { 'char::云舒': { sensitivityScore: 88 } } },
  });
  assert.equal(({}).polluted, undefined);

  // Upward inheritance across blank floors + swipe isolation
  const chat = [
    { mes: 'f0', swipe_id: 0, variables: [{}] },
    {
      mes: 'f1',
      swipe_id: 0,
      variables: [
        {
          [PARALLEL_QIYUN_KEY]: {
            trackers: { eyeCooldown: 1 },
            widgets: {
              'daoqu-yudie': { reports: { 'char::云舒': { sensitivityScore: 91 } }, scanCount: 2 },
              'xiuzhen-chat-group': { messages: [{ id: 'm1', text: '道友安好' }] },
            },
            floorScene: {
              qiyunFx: [{ name: '重瞳者', text: '旧层特效' }],
              charStates: [],
            },
          },
        },
        {}, // swipe 1 empty
      ],
    },
    { mes: 'f2 blank', swipe_id: 0, variables: [{}] },
    { mes: 'f3 blank', swipe_id: 0, variables: [{}] },
  ];

  const inherited = readParallelFloorState({ chat, floorIdx: 3, swipeId: 0 });
  assert.equal(inherited.qiyunSourceFloorIdx, 1);
  assert.deepEqual(inherited.qiyun.widgets['daoqu-yudie'], {
    reports: { 'char::云舒': { sensitivityScore: 91 } },
    scanCount: 2,
  });
  assert.equal(inherited.qiyun.widgets['xiuzhen-chat-group'].messages[0].text, '道友安好');
  // Per-floor scene cleared on blank floor while persistent widgets stay intact
  assert.deepEqual(inherited.qiyun.floorScene, { qiyunFx: [], charStates: [] });

  // Swipe 1 on floor 1 must NOT leak swipe 0's widgets
  const swipe1 = readParallelFloorState({ chat, floorIdx: 1, swipeId: 1 });
  assert.deepEqual(swipe1.qiyun.widgets, {});

  // Gentle patch via /qiyun/widgets/daoqu-yudie (replace whole bucket, nested add, delta, invalid non-object skip)
  const patched = applyGentlePatch(
    { lingxi: createDefaultLingxiState(), qiyun: inherited.qiyun },
    [
      { op: 'add', path: '/qiyun/widgets/daoqu-yudie/reports/char::苏璃', value: { sensitivityScore: 76 } },
      { op: 'delta', path: '/qiyun/widgets/daoqu-yudie/scanCount', value: '1' },
      { op: 'add', path: '/qiyun/widgets/feiyin-lingqi', value: { contracts: { 'char::云舒': { seal: '绯印' } } } },
      { op: 'add', path: '/qiyun/widgets/bad-widget', value: 'not-an-object' }, // skipped
    ],
    { root: 'both' }
  );
  assert.equal(patched.appliedCount, 3);
  assert.equal(patched.skippedOps.length, 1);
  assert.equal(patched.qiyun.widgets['daoqu-yudie'].reports['char::云舒'].sensitivityScore, 91);
  assert.equal(patched.qiyun.widgets['daoqu-yudie'].reports['char::苏璃'].sensitivityScore, 76);
  assert.equal(patched.qiyun.widgets['daoqu-yudie'].scanCount, 3);
  assert.deepEqual(patched.qiyun.widgets['feiyin-lingqi'], {
    contracts: { 'char::云舒': { seal: '绯印' } },
  });
  assert.equal(Object.hasOwn(patched.qiyun.widgets, 'bad-widget'), false);
});
