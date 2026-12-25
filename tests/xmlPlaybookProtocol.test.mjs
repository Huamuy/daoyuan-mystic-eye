import test from 'node:test';
import assert from 'node:assert/strict';
import { FORTUNE_ROUTES, readHeldFortunes } from '../modules/fortuneRoutes.js';
import {
  DEFAULT_PLAYBOOK_CAPS,
  buildPlaybookProtocolBlock,
  hasPlaybookTags,
  parseDyPatchFromText,
  parseDySceneFromText,
  resolveHeldFortuneRoute,
  selectActivePlaybooks,
  stripPlaybookTagsFromText,
} from '../core/xmlPlaybookProtocol.js';
import {
  DEFAULT_PLAYBOOKS,
  PLAYBOOK_BUNDLE_SCHEMA,
  exportPlaybookBundleJson,
  importPlaybookBundleJson,
  normalizePlaybookBundle,
} from '../modules/defaultPlaybooks.js';

// ---------------------------------------------------------------------------
// 1. parseDySceneFromText
// ---------------------------------------------------------------------------

test('parseDySceneFromText parses normal <dy_scene> with lingxi, qiyun_fx, and self-closing + paired char_state', () => {
  const raw = [
    '山风掠过竹林，两人相对而立。',
    '<dy_scene>',
    '  <lingxi mood="戏谑" form="qingling">你瞧她袖口那枚残符，八成是装模作样呢。</lingxi>',
    '  <qiyun_fx name="真·重瞳者" target="苏清雪" id="R-021" pool="true">双瞳微亮，识破对方灵力虚浮。</qiyun_fx>',
    '  <char_state name="苏清雪" present="true" mood="戒备" note="左手暗掐剑诀" />',
    '  <char_state name="林长老" present="false" mood="沉郁">已退至山门之外</char_state>',
    '</dy_scene>',
  ].join('\n');

  const parsed = parseDySceneFromText(raw);
  assert.equal(parsed.found, true);
  assert.deepEqual(parsed.lingxi, {
    mood: '戏谑',
    form: 'qingling',
    line: '你瞧她袖口那枚残符，八成是装模作样呢。',
  });
  assert.deepEqual(parsed.qiyunFx, [
    {
      name: '真·重瞳者',
      target: '苏清雪',
      id: 'R-021',
      pool: 'true',
      text: '双瞳微亮，识破对方灵力虚浮。',
    },
  ]);
  assert.deepEqual(parsed.charStates, [
    { name: '苏清雪', present: true, mood: '戒备', note: '左手暗掐剑诀' },
    { name: '林长老', present: false, mood: '沉郁', note: '已退至山门之外' },
  ]);
});

test('parseDySceneFromText handles case-insensitivity, multiple blocks (takes latest lingxi), and escaped \\n / \\"', () => {
  const raw =
    '<DY_SCENE>\\n' +
    '  <LingXi MOOD=\\"平静\\" FORM=\\"qingling\\">第一句旧台词</LingXi>\\n' +
    '  <QIYUN_FX name=\\"真·人生模拟器\\" target=\\"主角\\" id=\\"R-007\\" pool=\\"true\\">卦象微震：前路有伏兵。</QIYUN_FX>\\n' +
    '</DY_SCENE >\\n' +
    '<dy_scene>\\n' +
    '  <lingxi mood=\\"护短\\" form=\\"feiyan\\">哼，敢算计你？\\n待会儿直接掀了他的摊子！&quot;别怂&quot;</lingxi>\\n' +
    '  <char_state name=\\"黑袍修士\\" present=\\"true\\" mood=\\"阴鸷\\" note=\\"躲在廊柱后\\" />\\n' +
    '</dy_scene>';

  const parsed = parseDySceneFromText(raw);
  assert.equal(parsed.found, true);
  assert.deepEqual(parsed.lingxi, {
    mood: '护短',
    form: 'feiyan',
    line: '哼，敢算计你？\n待会儿直接掀了他的摊子！"别怂"',
  });
  assert.equal(parsed.qiyunFx.length, 1);
  assert.equal(parsed.qiyunFx[0].id, 'R-007');
  assert.equal(parsed.charStates.length, 1);
  assert.equal(parsed.charStates[0].name, '黑袍修士');
});

test('parseDySceneFromText safely ignores unclosed streaming tags', () => {
  const onlyUnclosed = '正文输出完毕。\n<dy_scene>\n<lingxi mood="好奇" form="qingling">正在流式输出中...';
  assert.deepEqual(parseDySceneFromText(onlyUnclosed), {
    found: false,
    lingxi: null,
    qiyunFx: [],
    charStates: [],
  });

  const completePlusUnclosed =
    '<dy_scene><lingxi mood="轻快" form="qingling">已闭合的台词</lingxi></dy_scene>\n' +
    '<dy_scene><lingxi mood="未完" form="feiyan">半截流式';
  const parsed = parseDySceneFromText(completePlusUnclosed);
  assert.equal(parsed.found, true);
  assert.equal(parsed.lingxi?.line, '已闭合的台词');
});

// ---------------------------------------------------------------------------
// 2. parseDyPatchFromText
// ---------------------------------------------------------------------------

test('parseDyPatchFromText parses analysis + fenced JSON Patch with trailing commas and single quotes', () => {
  const raw = [
    '<DY_PATCH>',
    '<Analysis>宿主突破识海阈值，灵汐进入绯焰态并记录新线索</Analysis>',
    '```json',
    '[',
    "  {'op': 'replace', 'path': '/activeForm', 'value': 'feiyan',},",
    '  {"op": "add", "path": "/notes/-", "value": "don\'t blink, hold steady",},',
    ']',
    '```',
    '</DY_PATCH >',
  ].join('\n');

  const parsed = parseDyPatchFromText(raw);
  assert.equal(parsed.found, true);
  assert.equal(parsed.analysis, '宿主突破识海阈值，灵汐进入绯焰态并记录新线索');
  assert.deepEqual(parsed.parseWarnings, []);
  assert.deepEqual(parsed.ops, [
    { op: 'replace', path: '/activeForm', value: 'feiyan' },
    { op: 'add', path: '/notes/-', value: "don't blink, hold steady" },
  ]);
});

test('parseDyPatchFromText handles literal \\n / \\" escapes, empty blocks, [], malformed payloads, and unclosed streaming tags', () => {
  const escaped =
    '<dy_patch>\\n<analysis>转义测试</analysis>\\n[\\n  {\\"op\\": \\"replace\\", \\"path\\": \\"/mood\\", \\"value\\": \\"欣喜\\"}\\n]\\n</dy_patch>';
  const resEscaped = parseDyPatchFromText(escaped);
  assert.equal(resEscaped.found, true);
  assert.equal(resEscaped.analysis, '转义测试');
  assert.deepEqual(resEscaped.ops, [{ op: 'replace', path: '/mood', value: '欣喜' }]);
  assert.deepEqual(resEscaped.parseWarnings, []);

  for (const emptyCase of [
    '<dy_patch></dy_patch>',
    '<dy_patch>   \n\t  </dy_patch>',
    '<dy_patch><analysis>本轮无变化</analysis></dy_patch>',
    '<dy_patch>[]</dy_patch>',
    '<dy_patch>\n```json\n[]\n```\n</dy_patch>',
  ]) {
    const res = parseDyPatchFromText(emptyCase);
    assert.equal(res.found, true);
    assert.deepEqual(res.ops, []);
    assert.deepEqual(res.parseWarnings, []);
  }

  const malformed = '<dy_patch>{ totally broken json ???</dy_patch>';
  const resMalformed = parseDyPatchFromText(malformed);
  assert.equal(resMalformed.found, true);
  assert.deepEqual(resMalformed.ops, []);
  assert.ok(resMalformed.parseWarnings.length > 0);

  const partialBadOps =
    '<dy_patch>[' +
    '{"op":"replace","path":"/ok","value":1},' +
    '{"op":"delta","path":"/bond","value":5},' +
    '{"op":"insert","path":"/storyFlags/met","value":true},' +
    '{"op":"bogus","path":"/bad"},' +
    '{"op":"add","path":"no-leading-slash","value":2}' +
    ']</dy_patch>';
  const resPartial = parseDyPatchFromText(partialBadOps);
  assert.deepEqual(resPartial.ops, [
    { op: 'replace', path: '/ok', value: 1 },
    { op: 'delta', path: '/bond', value: 5 },
    { op: 'insert', path: '/storyFlags/met', value: true },
  ]);
  assert.equal(resPartial.parseWarnings.length, 2);

  const unclosed = '正文\n<dy_patch><analysis>流式输出中[{"op":"replace","path":"/mood"';
  assert.deepEqual(parseDyPatchFromText(unclosed), {
    found: false,
    analysis: '',
    ops: [],
    parseWarnings: [],
  });
});

// ---------------------------------------------------------------------------
// 3. stripPlaybookTagsFromText & hasPlaybookTags
// ---------------------------------------------------------------------------

test('stripPlaybookTagsFromText removes complete and streaming tags while preserving prose, <UpdateVariable>, and <MysticEyeData>', () => {
  const updateVar =
    '<UpdateVariable>\n' +
    '<Analysis>原卡变量结算</Analysis>\n' +
    '<JSONPatch>[{"op":"replace","path":"/主角/灵石","value":500}]</JSONPatch>\n' +
    '</UpdateVariable>';
  const mysticEye = '<MysticEyeData>{"legacy":true}</MysticEyeData>';

  const full =
    '青衫少年收剑入鞘，神色波澜不惊。\n\n' +
    updateVar + '\n' +
    mysticEye + '\n' +
    '<dy_scene>\n<lingxi mood="轻快" form="qingling">收剑收得还挺利落嘛。</lingxi>\n</dy_scene>\n' +
    '<dy_patch>\n<analysis>无变更</analysis>\n[]\n</dy_patch>\n' +
    '<dy_scene><lingxi mood="streaming">半截未闭合';

  assert.equal(hasPlaybookTags(full), true);
  const stripped = stripPlaybookTagsFromText(full);
  assert.equal(hasPlaybookTags(stripped), false);
  assert.ok(stripped.includes('青衫少年收剑入鞘，神色波澜不惊。'));
  assert.ok(stripped.includes(updateVar), '<UpdateVariable> must be preserved byte-for-byte');
  assert.ok(stripped.includes(mysticEye), '<MysticEyeData> must remain untouched');
  assert.ok(!stripped.includes('<dy_scene'));
  assert.ok(!stripped.includes('<dy_patch'));

  // Untouched text without playbook tags returns verbatim
  const plain = '纯小说正文，无任何扩展标签。\n  保留缩进。  ';
  assert.equal(hasPlaybookTags(plain), false);
  assert.equal(stripPlaybookTagsFromText(plain), plain);

  // Even if an unclosed <dy_scene precedes <UpdateVariable>, <UpdateVariable> stays intact
  const weirdOrder = '前文。\n<dy_scene><lingxi>未闭合\n' + updateVar;
  const strippedWeird = stripPlaybookTagsFromText(weirdOrder);
  assert.ok(strippedWeird.includes(updateVar));
  assert.ok(!strippedWeird.includes('<dy_scene'));
});

// ---------------------------------------------------------------------------
// 4. selectActivePlaybooks: 0..5 Act Isolation & Form Gating
// ---------------------------------------------------------------------------

test('selectActivePlaybooks enforces strict 0..5 act isolation and disables forms at actStage 0', () => {
  for (let stage = 0; stage <= 5; stage++) {
    const sel = selectActivePlaybooks(DEFAULT_PLAYBOOKS, {
      actStage: stage,
      activeForm: 'feiyan',
      heldRecords: [],
    });

    const core = sel.lingxiEntries.filter(e => e.kind === 'lingxi-core');
    const acts = sel.lingxiEntries.filter(e => e.kind === 'lingxi-act');
    const forms = sel.lingxiEntries.filter(e => e.kind === 'lingxi-form');

    assert.equal(core.length, 1);
    assert.equal(acts.length, 1);
    assert.equal(acts[0].actStage, stage, `actStage ${stage} must activate only stage ${stage}`);

    // Zero spoiler: no other act stage is present
    assert.equal(sel.lingxiEntries.some(e => e.kind === 'lingxi-act' && e.actStage !== stage), false);

    if (stage === 0) {
      assert.equal(forms.length, 0, 'actStage 0 must NOT activate any lingxi-form');
    } else {
      assert.equal(forms.length, 1, `actStage ${stage} must activate matching form`);
      assert.equal(forms[0].form, 'feiyan');
    }
  }
});

// ---------------------------------------------------------------------------
// 5. selectActivePlaybooks: Strict R-ID + poolId Same-Name Cross-Pool Disambiguation
// ---------------------------------------------------------------------------

test('selectActivePlaybooks strictly disambiguates same-name cross-pool collision (吞噬进化 R-213 normal vs R-738 heavy_female)', () => {
  const normalRoute = FORTUNE_ROUTES.find(r => r.caseId === 'R-213');
  const heavyRoute = FORTUNE_ROUTES.find(r => r.caseId === 'R-738');
  assert.ok(normalRoute && heavyRoute);
  assert.equal(normalRoute.name, '吞噬进化');
  assert.equal(heavyRoute.name, '吞噬进化');
  assert.equal(normalRoute.poolId, 'normal');
  assert.equal(heavyRoute.poolId, 'heavy_female');

  const playbooks = [
    ...DEFAULT_PLAYBOOKS,
    {
      id: 'fortune-r738-heavy-devour',
      kind: 'fortune',
      title: '吞噬进化（重口女池）',
      enabled: true,
      caseId: 'R-738',
      routeId: 'dy555_heavy_female_738',
      poolId: 'heavy_female',
      fortuneName: '吞噬进化',
      content: '重口女池专属演剧条目，严禁串入凡品池。',
    },
    {
      id: 'fortune-invalid-name-only',
      kind: 'fortune',
      title: '吞噬进化（无池ID非法条目）',
      enabled: true,
      caseId: null,
      routeId: null,
      poolId: null,
      fortuneName: '吞噬进化',
      content: '不应被匹配。',
    },
  ];

  // Case A: Held normal-pool 吞噬进化 (via readHeldFortunes with poolId + id)
  const statNormal = {
    主角: {
      气运: {
        吞噬进化: {
          id: 'dy555_normal_213',
          poolId: 'normal',
          效果: normalRoute.desc,
        },
      },
    },
  };
  const heldNormal = readHeldFortunes(statNormal);
  assert.equal(heldNormal.length, 1);
  assert.equal(heldNormal[0].route?.caseId, 'R-213');

  const selNormal = selectActivePlaybooks(playbooks, { actStage: 1, heldRecords: heldNormal });
  assert.deepEqual(selNormal.fortuneEntries.map(e => e.caseId), ['R-213']);
  assert.deepEqual(selNormal.fortuneEntries.map(e => e.poolId), ['normal']);

  // Case B: Held heavy_female-pool 吞噬进化
  const statHeavy = {
    主角: {
      气运: {
        吞噬进化: {
          id: 'dy555_heavy_female_738',
          poolId: 'heavy_female',
          效果: heavyRoute.desc,
        },
      },
    },
  };
  const selHeavy = selectActivePlaybooks(playbooks, {
    actStage: 1,
    heldRecords: readHeldFortunes(statHeavy),
  });
  assert.deepEqual(selHeavy.fortuneEntries.map(e => e.caseId), ['R-738']);
  assert.deepEqual(selHeavy.fortuneEntries.map(e => e.poolId), ['heavy_female']);

  // Case C: Ambiguous 吞噬进化 (missing id/poolId and non-matching custom effect) matches NEITHER!
  const statAmbiguous = {
    主角: {
      气运: {
        吞噬进化: {
          效果: '自定义模糊描述，未写来源池',
        },
      },
    },
  };
  const heldAmbiguous = readHeldFortunes(statAmbiguous);
  assert.equal(heldAmbiguous[0].route, null);
  assert.equal(heldAmbiguous[0].ambiguous, true);
  assert.equal(resolveHeldFortuneRoute(heldAmbiguous[0]), null);

  const selAmbiguous = selectActivePlaybooks(playbooks, { actStage: 1, heldRecords: heldAmbiguous });
  assert.deepEqual(selAmbiguous.fortuneEntries, []);

  // Case D: Suppressed fortune (造化台借调) is excluded even with valid route
  const statSuppressed = {
    主角: {
      气运: {
        '真·重瞳者': {
          id: 'dy555_true_21',
          poolId: 'true',
          压制状态: '造化台借调',
          效果: '重瞳被借调中',
        },
      },
    },
  };
  const selSuppressed = selectActivePlaybooks(playbooks, {
    actStage: 1,
    statData: statSuppressed,
  });
  assert.deepEqual(selSuppressed.fortuneEntries, []);
});

// ---------------------------------------------------------------------------
// 6. selectActivePlaybooks: Single-Turn Token Cap & Priority Ordering (15+ Fortunes)
// ---------------------------------------------------------------------------

test('selectActivePlaybooks enforces maxFortuneEntries=5, maxFortuneChars=1200, and pinned > isTrue/main > duelTag > others priority across 16 held fortunes', () => {
  // Pick 16 real routes spanning all priority tiers:
  // - 1 low-tier regular normal route that we will PIN (should rank #1!)
  // - 4 true/main routes
  // - 4 non-true duelTag routes (or true duelTag routes)
  // - 7 regular non-true non-duel routes
  const regularPool = FORTUNE_ROUTES.filter(r => !r.isTrue && r.role === 'regular' && !r.duelTag);
  const duelOnlyPool = FORTUNE_ROUTES.filter(r => !r.isTrue && r.role !== 'main' && r.duelTag);
  const trueMainPool = FORTUNE_ROUTES.filter(r => r.isTrue && r.role === 'main');

  assert.ok(regularPool.length >= 8);
  assert.ok(trueMainPool.length >= 4);

  const pinnedTarget = regularPool[0];
  const selectedRoutes = [
    ...regularPool.slice(0, 10),
    ...duelOnlyPool.slice(0, 4),
    ...trueMainPool.slice(0, 2),
  ];
  assert.equal(selectedRoutes.length, 16);

  const playbooks = selectedRoutes.map((route, i) => ({
    id: `pb-${route.caseId}`,
    kind: 'fortune',
    title: route.name,
    enabled: true,
    priority: i,
    caseId: route.caseId,
    routeId: route.id,
    poolId: route.poolId,
    fortuneName: route.name,
    content: `演剧指引第${i + 1}条：以修真语境呈现「${route.name}」的异象细节与代价边界，绝不越界改写原卡数值。`,
  }));

  const heldRecords = selectedRoutes.map(route => ({
    name: route.name,
    route,
    suppressed: false,
  }));

  const sel = selectActivePlaybooks(playbooks, {
    actStage: 2,
    activeForm: 'qingling',
    heldRecords,
    pinnedIds: [pinnedTarget.caseId],
    maxFortuneEntries: DEFAULT_PLAYBOOK_CAPS.maxFortuneEntries,
    maxFortuneChars: DEFAULT_PLAYBOOK_CAPS.maxFortuneChars,
  });

  assert.equal(sel.capHit, true);
  assert.equal(sel.fortuneEntries.length, 5);
  assert.equal(sel.deferredFortunes.length, 11);
  assert.ok(sel.fortuneCharsUsed <= 1200, `Expected <= 1200 chars, got ${sel.fortuneCharsUsed}`);

  // #1 MUST be the pinned regular route despite being lowest natural tier!
  assert.equal(sel.fortuneEntries[0].caseId, pinnedTarget.caseId);
  assert.equal(sel.fortuneEntries[0].pinned, true);

  // #2..#3 MUST be the 2 true/main routes!
  const trueMainCaseIds = new Set(trueMainPool.slice(0, 2).map(r => r.caseId));
  for (const idx of [1, 2]) {
    assert.ok(
      trueMainCaseIds.has(sel.fortuneEntries[idx].caseId),
      `Slot #${idx + 1} (${sel.fortuneEntries[idx].caseId}) should be a true/main route`,
    );
  }

  // #4..#5 MUST be duelTag routes ahead of regular non-duel routes!
  const duelOnlyCaseIds = new Set(duelOnlyPool.slice(0, 4).map(r => r.caseId));
  for (const idx of [3, 4]) {
    assert.ok(
      duelOnlyCaseIds.has(sel.fortuneEntries[idx].caseId),
      `Slot #${idx + 1} (${sel.fortuneEntries[idx].caseId}) should be a duelTag route`,
    );
  }

  // Also test character-cap truncation strictly below maxFortuneEntries
  const charCapped = selectActivePlaybooks(playbooks, {
    actStage: 2,
    heldRecords,
    pinnedIds: [pinnedTarget.caseId],
    maxFortuneEntries: 5,
    maxFortuneChars: 220,
  });
  assert.equal(charCapped.capHit, true);
  assert.ok(charCapped.fortuneEntries.length < 5);
  assert.ok(charCapped.fortuneCharsUsed <= 220);
  assert.equal(charCapped.fortuneEntries.length + charCapped.deferredFortunes.length, 16);
});

// ---------------------------------------------------------------------------
// 7. buildPlaybookProtocolBlock
// ---------------------------------------------------------------------------

test('buildPlaybookProtocolBlock compiles active playbooks, pendingWhisper, and strict <UpdateVariable> independence instructions', () => {
  const sel = selectActivePlaybooks(DEFAULT_PLAYBOOKS, {
    actStage: 2,
    activeForm: 'taichu',
    heldRecords: [
      { caseId: 'R-021', routeId: 'dy555_true_21', poolId: 'true', name: '真·重瞳者' },
    ],
  });

  const block = buildPlaybookProtocolBlock(sel, {
    pendingWhisper: '灵汐，帮我留意左侧那位白衣女修的气息。',
    channel: 'main',
  });

  assert.ok(block.includes('灵汐乃宿主识海本命器灵、灵玥之姐'));
  assert.ok(block.includes('第二幕·红鸾初凝'));
  assert.ok(block.includes('形态·太初态'));
  assert.ok(!block.includes('第五幕·太初证道'), 'Must not leak future act 5 into act 2 prompt');
  assert.ok(block.includes('[R-021 / dy555_true_21 / true]'));
  assert.ok(block.includes('随轮带出'));
  assert.ok(block.includes('灵汐，帮我留意左侧那位白衣女修的气息。'));
  assert.ok(block.includes('<dy_scene>'));
  assert.ok(block.includes('<dy_patch>'));
  assert.ok(block.includes('<UpdateVariable>'));
  assert.ok(block.includes('严禁嵌套在 `<UpdateVariable>` 内部'));

  // Non-main channel (e.g. extra-API / immediate) must compile cleanly without ReferenceError
  const extraBlock = buildPlaybookProtocolBlock(sel, {
    pendingWhisper: '',
    channel: 'extra',
  });
  assert.ok(extraBlock.includes('当前为辅助通道（extra）'));
  assert.ok(extraBlock.includes('`<dy_scene>`'));
  assert.ok(extraBlock.includes('`<dy_patch>`'));
});

// ---------------------------------------------------------------------------
// 8. DEFAULT_PLAYBOOKS catalog verification & Bundle Import/Export Roundtrip
// ---------------------------------------------------------------------------

test('DEFAULT_PLAYBOOKS contains complete Lingxi entries and >=8 catalog-verified fortune templates', () => {
  assert.equal(PLAYBOOK_BUNDLE_SCHEMA, 'daoyuan-playbooks/v1');

  const core = DEFAULT_PLAYBOOKS.filter(e => e.kind === 'lingxi-core');
  const acts = DEFAULT_PLAYBOOKS.filter(e => e.kind === 'lingxi-act');
  const forms = DEFAULT_PLAYBOOKS.filter(e => e.kind === 'lingxi-form');
  const fortunes = DEFAULT_PLAYBOOKS.filter(e => e.kind === 'fortune');

  assert.equal(core.length, 1);
  assert.match(core[0].content, /灵玥之姐/);
  assert.match(core[0].content, /不设空闲静默/);

  assert.deepEqual(acts.map(e => e.actStage).sort((a, b) => a - b), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(forms.map(e => e.form).sort(), ['feiyan', 'qingling', 'taichu']);
  assert.ok(fortunes.length >= 8, `Expected >=8 fortune templates, got ${fortunes.length}`);

  for (const entry of fortunes) {
    const route = FORTUNE_ROUTES.find(r => r.caseId === entry.caseId);
    assert.ok(route, `Missing catalog route for ${entry.caseId}`);
    assert.equal(entry.routeId, route.id, `routeId mismatch for ${entry.caseId}`);
    assert.equal(entry.poolId, route.poolId, `poolId mismatch for ${entry.caseId}`);
  }
});

test('normalizePlaybookBundle, exportPlaybookBundleJson, and importPlaybookBundleJson roundtrip cleanly and reject invalid inputs', () => {
  const defaultBundle = normalizePlaybookBundle(null);
  assert.equal(defaultBundle.schema, PLAYBOOK_BUNDLE_SCHEMA);
  assert.deepEqual(defaultBundle.caps, { maxFortuneEntries: 5, maxFortuneChars: 1200 });
  assert.equal(defaultBundle.entries.length, DEFAULT_PLAYBOOKS.length);

  // Customize caps and add a valid custom fortune entry, then export -> import roundtrip
  const custom = {
    ...defaultBundle,
    caps: { maxFortuneEntries: 4, maxFortuneChars: 960 },
    entries: [
      ...defaultBundle.entries,
      {
        id: 'fortune-custom-r738',
        kind: 'fortune',
        title: '吞噬进化（重口女池定制）',
        enabled: true,
        priority: 30,
        caseId: 'R-738',
        routeId: 'dy555_heavy_female_738',
        poolId: 'heavy_female',
        fortuneName: '吞噬进化',
        tags: ['custom'],
        content: '定制演剧说明。',
      },
    ],
  };

  const jsonText = exportPlaybookBundleJson(custom);
  const imported = importPlaybookBundleJson(jsonText);
  assert.equal(imported.ok, true);
  assert.equal(imported.error, null);
  assert.deepEqual(imported.warnings, []);
  assert.deepEqual(imported.bundle, normalizePlaybookBundle(custom));

  // Invalid inputs rejected cleanly
  assert.equal(importPlaybookBundleJson('').ok, false);
  assert.equal(importPlaybookBundleJson('{bad json').ok, false);
  assert.equal(importPlaybookBundleJson(JSON.stringify({ schema: 'wrong/v99', entries: [] })).ok, false);
  assert.equal(importPlaybookBundleJson(JSON.stringify({ schema: PLAYBOOK_BUNDLE_SCHEMA })).ok, false);

  // Invalid entries inside an otherwise valid bundle are dropped with warnings
  const withBadEntries = importPlaybookBundleJson(JSON.stringify({
    schema: PLAYBOOK_BUNDLE_SCHEMA,
    entries: [
      { id: 'bad-pool', kind: 'fortune', caseId: 'R-213', poolId: 'heavy_female', content: '池子对不上' },
      { id: 'no-pool', kind: 'fortune', title: '仅按名字', content: '缺池ID' },
      { id: 'bad-act', kind: 'lingxi-act', actStage: 9, content: '越界幕次' },
      { id: 'good-core', kind: 'lingxi-core', title: '有效核心', content: '保留条目' },
    ],
  }));
  assert.equal(withBadEntries.ok, true);
  assert.equal(withBadEntries.warnings.length, 3);
  assert.deepEqual(withBadEntries.bundle.entries.map(e => e.id), ['good-core']);
});
