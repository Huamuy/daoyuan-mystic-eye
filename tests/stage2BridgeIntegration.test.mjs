import test from 'node:test';
import assert from 'node:assert/strict';

import {
  parseMysticEyeSidecarFromText,
  parsePlaybookSidecarFromText,
  sanitizeTransientPromptChat,
  injectTransientMainChatPrompts,
  stripMysticEyeBlocksFromText,
  purifyMysticEyeDomNodes,
} from '../core/s012Protocol.js';
import {
  DEFAULT_PROMPT_MANAGER_CONFIG,
  assembleExtraModelMessages,
  buildImmediateLingxiWhisperMessages,
  buildMainChatTransientInjections,
  buildMode3NativeGeneratePayload,
  clearLingxiWhisper,
  consumeLingxiWhisper,
  exportPromptManagerConfigJson,
  importPromptManagerConfigJson,
  invalidateImmediateLingxiTokens,
  normalizeMessagesForGeminiOrVertex,
  normalizePromptManagerConfig,
  peekInFlightLingxiWhisper,
  peekLingxiWhisper,
  queueLingxiWhisper,
  restoreInFlightLingxiWhisper,
} from '../core/promptManager.js';
import { createStHostAdapter } from '../core/stHostAdapter.js';
import { parseExtraModelSidecarOutput } from '../core/extraApiEngine.js';
import { createHostFortuneAccess, isLingxiNeedsReviewBypassed } from '../modules/l2Requests.js';
import { PLAYBOOK_BUNDLE_SCHEMA, DEFAULT_PLAYBOOKS } from '../modules/defaultPlaybooks.js';
import {
  LEGACY_L2_METADATA_KEY,
  LEGACY_LINGXI_WIDGET_ID,
  PARALLEL_LINGXI_KEY,
  PARALLEL_QIYUN_KEY,
} from '../core/parallelFloorStore.js';
import * as registry from '../modules/l2WidgetRegistry.js';

function deepFreeze(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  Object.freeze(obj);
  for (const val of Object.values(obj)) {
    deepFreeze(val);
  }
  return obj;
}

function makeDaoyuanStat(extraQiyun = {}) {
  return {
    世界: { 当前地点: '青云宗外门', 当前时间: '初秋午后', 危机程度: '低' },
    主角: {
      姓名: '林舟',
      性别: '男',
      境界: '金丹初期（DC:45）',
      灵根: '天品剑灵根',
      生命: 100,
      修为: 120,
      气运: {
        '真·重瞳者': {
          类型: '被动',
          效果: '看破虚妄与阵法破绽',
          使用状态: '常驻',
          压制状态: '正常',
        },
        ...extraQiyun,
      },
    },
    人物: {
      苏晚晴: { 性别: '女', 境界: '金丹中期（DC:48）', 好感: 42, 关系阶段: '同门' },
    },
    道侣: {},
    灵宠: {},
  };
}

test('Stage 2.1: sanitizeTransientPromptChat strips <dy_scene>, <dy_patch>, <MysticEyeData> without mutating chat[i].mes or <UpdateVariable>', () => {
  const originalUpdateVar =
    '<UpdateVariable><json_patch>[{"op":"replace","path":"/主角/修为","value":135}]</json_patch></UpdateVariable>';
  const fullAssistantMsg = [
    '山风拂过竹林，苏晚晴微微抬眸。',
    originalUpdateVar,
    '<MysticEyeData>{"在场":{"苏晚晴":{"状态简评":"指尖微紧"}}}</MysticEyeData>',
    '<dy_scene><lingxi mood="轻快" form="qingling">她方才袖口微动，怕是藏着传音符呢。</lingxi><qiyun_fx name="真·重瞳者" target="苏晚晴" id="R-021" pool="true">双瞳微亮，识破袖中灵纹。</qiyun_fx></dy_scene>',
    '<dy_patch><analysis>羁绊微增</analysis>[{"op":"delta","path":"/lingxi/bond","value":5}]</dy_patch>',
  ].join('\n');

  const streamingMultimodalText =
    '夜色渐深。\n' + originalUpdateVar + '\n<dy_scene><lingxi mood="警觉" form="qingling">慢着，前面';

  // Persistent chat history must remain completely untouched
  const persistentChat = [
    { is_user: true, mes: '继续前行' },
    { is_user: false, mes: fullAssistantMsg },
  ];
  const persistentSnapshot = JSON.stringify(persistentChat);

  const evData = {
    chat: [
      { role: 'user', content: '继续前行' },
      { role: 'assistant', content: persistentChat[1].mes },
      {
        role: 'assistant',
        content: [
          { type: 'text', text: streamingMultimodalText },
          { type: 'image_url', image_url: { url: 'data:image/png;base64,AAA' } },
        ],
      },
    ],
  };

  const changed = sanitizeTransientPromptChat(evData, true, false, true);
  assert.equal(changed, true);

  // Persistent chat[1].mes untouched
  assert.equal(JSON.stringify(persistentChat), persistentSnapshot);

  // Transient prompt stripped <dy_scene>, <dy_patch>, <MysticEyeData>, kept prose & <UpdateVariable> intact
  const cleaned1 = evData.chat[1].content;
  assert.ok(cleaned1.includes('山风拂过竹林，苏晚晴微微抬眸。'));
  assert.ok(cleaned1.includes(originalUpdateVar));
  assert.equal(/<dy_scene|<dy_patch|<MysticEyeData/i.test(cleaned1), false);

  // Multimodal array text part stripped streaming unclosed <dy_scene>, kept <UpdateVariable> & image part untouched
  const cleaned2Text = evData.chat[2].content[0].text;
  assert.ok(cleaned2Text.includes('夜色渐深。'));
  assert.ok(cleaned2Text.includes(originalUpdateVar));
  assert.equal(/<dy_scene/i.test(cleaned2Text), false);
  assert.deepEqual(evData.chat[2].content[1], {
    type: 'image_url',
    image_url: { url: 'data:image/png;base64,AAA' },
  });

  // Non-Daoyuan card: never strips <dy_scene>/<dy_patch>
  const nonDaoyuanEv = {
    chat: [{ role: 'assistant', content: '普通对话\n<dy_scene><lingxi>保留</lingxi></dy_scene>' }],
  };
  assert.equal(sanitizeTransientPromptChat(nonDaoyuanEv, false, false, true), false);
  assert.ok(nonDaoyuanEv.chat[0].content.includes('<dy_scene>'));

  // Helper direct check
  const directStripped = stripMysticEyeBlocksFromText(fullAssistantMsg);
  assert.ok(directStripped.includes(originalUpdateVar));
  assert.equal(/<dy_scene|<dy_patch|<MysticEyeData/i.test(directStripped), false);
});

test('Stage 2.2: parseMysticEyeSidecarFromText & parsePlaybookSidecarFromText support both main-chat and extra-API replies with 100% <MysticEyeData> backward compat', () => {
  // 1. Legacy <MysticEyeData> only -> zero unexpected keys
  const legacyOnly = parseMysticEyeSidecarFromText(
    '<MysticEyeData>{"在场":{"苏晚晴":{"状态简评":"眉眼含笑"}}}</MysticEyeData>'
  );
  assert.equal(legacyOnly.在场['苏晚晴'].状态简评, '眉眼含笑');
  assert.equal(Object.hasOwn(legacyOnly, 'dyScene'), false);
  assert.equal(Object.hasOwn(legacyOnly, 'dyPatch'), false);

  // 2. Combined main-chat reply with <UpdateVariable> + <MysticEyeData> + <dy_scene> + <dy_patch>
  const combinedText = [
    '山巅风止。',
    '<UpdateVariable><json_patch>[{"op":"replace","path":"/主角/生命","value":98}]</json_patch></UpdateVariable>',
    '<MysticEyeData>{"在场":{"苏晚晴":{"状态简评":"衣袂微扬"}}}</MysticEyeData>',
    '<dy_scene>',
    '  <lingxi mood="温柔" form="qingling">刚才那一剑收势很稳呀。</lingxi>',
    '  <qiyun_fx name="真·重瞳者" target="苏晚晴" id="R-021" pool="true">重瞳洞穿其灵力运转节点。</qiyun_fx>',
    '  <char_state name="苏晚晴" present="true" mood="钦佩" note="目光柔和" />',
    '</dy_scene>',
    '<dy_patch><analysis>增进羁绊</analysis>[{"op":"delta","path":"/lingxi/bond","value":8},{"op":"add","path":"/qiyun/trackers/zhongtongHits","value":1}]</dy_patch>',
  ].join('\n');

  const combined = parseMysticEyeSidecarFromText(combinedText);
  assert.equal(combined.在场['苏晚晴'].状态简评, '衣袂微扬');
  assert.equal(combined.dyScene.found, true);
  assert.equal(combined.dyScene.lingxi.line, '刚才那一剑收势很稳呀。');
  assert.equal(combined.dyScene.qiyunFx.length, 1);
  assert.equal(combined.dyScene.qiyunFx[0].id, 'R-021');
  assert.equal(combined.dyPatch.found, true);
  assert.equal(combined.dyPatch.ops.length, 2);
  assert.equal(combined.dyPatch.ops[0].op, 'delta');

  // 3. Extra-API wrapped pure XML playbook reply (simulating extraApiEngine `<MysticEyeData>${cleaned}</MysticEyeData>`)
  const extraWrapped =
    '<MysticEyeData><dy_scene><lingxi mood="雀跃" form="feiyan">哼，算那家伙识相！</lingxi><char_state name="苏晚晴" present="true" mood="松弛" note="收剑入鞘" /></dy_scene><dy_patch>[{"op":"delta","path":"/lingxi/bond","value":3}]</dy_patch></MysticEyeData>';
  const parsedExtra = parseMysticEyeSidecarFromText(extraWrapped);
  assert.ok(parsedExtra);
  assert.equal(parsedExtra.dyScene.found, true);
  assert.equal(parsedExtra.dyScene.lingxi.form, 'feiyan');
  assert.equal(parsedExtra.dyPatch.ops[0].value, 3);
  assert.equal(parsedExtra.在场['苏晚晴'].状态简评, '收剑入鞘');

  // 4. Standalone companion parser
  const companion = parsePlaybookSidecarFromText('<think>思考中</think>' + combinedText);
  assert.equal(companion.found, true);
  assert.equal(companion.dyScene.lingxi.mood, '温柔');
  assert.equal(companion.dyPatch.analysis, '增进羁绊');

  // 5. DOM purifier hides <dy_scene> and <dy_patch> without touching <UpdateVariable>
  const fakeDySceneEl = { tagName: 'DY_SCENE', style: { display: '' }, textContent: '隐藏' };
  const fakeUpdateVarEl = { tagName: 'UPDATEVARIABLE', style: { display: '' }, textContent: '<UpdateVariable>keep</UpdateVariable>' };
  const fakeMesEl = {
    children: [fakeDySceneEl, fakeUpdateVarEl],
    getAttribute: () => null,
    setAttribute: () => {},
  };
  const fakeDoc = { querySelectorAll: () => [fakeMesEl] };
  const hiddenCount = purifyMysticEyeDomNodes(fakeDoc);
  assert.equal(hiddenCount, 1);
  assert.equal(fakeDySceneEl.style.display, 'none');
  assert.equal(fakeUpdateVarEl.style.display, '');
});

test('Stage 2.3: promptManager playbook config export/import, act/form isolation, caps, and MVU extra-analysis silence', () => {
  registry.clearL2Widgets();
  const norm = normalizePromptManagerConfig({});
  assert.equal(norm.playbookEnabled, true);
  assert.deepEqual(norm.playbookCaps, { maxFortuneEntries: 5, maxFortuneChars: 1200 });
  assert.equal(norm.playbooks.length, DEFAULT_PLAYBOOKS.length);

  // User edits a playbook & cap, exports and re-imports
  const edited = normalizePromptManagerConfig({
    ...norm,
    playbookCaps: { maxFortuneEntries: 3, maxFortuneChars: 600 },
    playbooks: norm.playbooks.map((p) =>
      p.id === 'lingxi-act-2' ? { ...p, content: '用户自定义第二幕演剧提示。' } : p
    ),
  });
  const exportedJson = exportPromptManagerConfigJson(edited);
  assert.equal(exportedJson.includes('apiKey'), false);
  const imported = importPromptManagerConfigJson(exportedJson, DEFAULT_PROMPT_MANAGER_CONFIG);
  assert.equal(imported.ok, true);
  assert.deepEqual(imported.config.playbookCaps, { maxFortuneEntries: 3, maxFortuneChars: 600 });
  assert.equal(
    imported.config.playbooks.find((p) => p.id === 'lingxi-act-2')?.content,
    '用户自定义第二幕演剧提示。'
  );

  // Also supports importing standalone daoyuan-playbooks/v1 bundle
  const bundleImport = importPromptManagerConfigJson(
    JSON.stringify({
      schema: PLAYBOOK_BUNDLE_SCHEMA,
      version: 1,
      caps: { maxFortuneEntries: 4, maxFortuneChars: 900 },
      entries: edited.playbooks,
    }),
    DEFAULT_PROMPT_MANAGER_CONFIG
  );
  assert.equal(bundleImport.ok, true);
  assert.equal(bundleImport.kind, 'playbooks');
  assert.equal(bundleImport.config.playbookCaps.maxFortuneEntries, 4);

  // Act 2 + feiyan form active; Act 3/4/5 must NOT leak; R-021 fortune active
  const stat = makeDaoyuanStat();
  const mainInjections = buildMainChatTransientInjections(imported.config, false, {
    statData: stat,
    lingxiState: { actStage: 2, activeForm: 'feiyan' },
    chatId: 'chat-pm-test',
  });
  const playbookEntry = mainInjections.find((e) => e.id === 'dyq-playbook-protocol');
  assert.ok(playbookEntry, 'main-chat should inject playbook block');
  assert.ok(playbookEntry.content.includes('用户自定义第二幕演剧提示'));
  assert.ok(playbookEntry.content.includes('绯焰态'));
  assert.ok(playbookEntry.content.includes('R-021'));
  assert.equal(playbookEntry.content.includes('古镜溯源'), false, 'must not spoiler act 3');
  assert.equal(playbookEntry.content.includes('劫火同心'), false, 'must not spoiler act 4');

  // Extra-API assembly & Mode 3 also include playbook block and stay Gemini user-ending safe
  const extraAssembled = assembleExtraModelMessages(imported.config, {
    statData: stat,
    lingxiState: { actStage: 2, activeForm: 'feiyan' },
    chatId: 'chat-pm-test',
  });
  assert.ok(extraAssembled.messages.some((m) => m.content.includes('【浮生命晷·演剧与器灵协议】')));
  assert.equal(extraAssembled.messages.at(-1).role, 'user');
  const gemNorm = normalizeMessagesForGeminiOrVertex(extraAssembled.messages);
  assert.equal(gemNorm.endedWithModelTurn, false);

  const m3 = buildMode3NativeGeneratePayload(imported.config, {
    statData: stat,
    lingxiState: { actStage: 2, activeForm: 'feiyan' },
    chatId: 'chat-pm-test',
  });
  assert.ok(m3.generateConfig.injects[0].content.includes('【浮生命晷·演剧与器灵协议】'));

  // MVU extra_analysis lock -> playbook MUST stay silent
  const lockedInjections = buildMainChatTransientInjections(imported.config, false, {
    statData: stat,
    lingxiState: { actStage: 2, activeForm: 'feiyan' },
    mvuExtraAnalysisLock: true,
    chatId: 'chat-pm-test',
  });
  assert.equal(lockedInjections.some((e) => e.id === 'dyq-playbook-protocol'), false);

  const extraAnalysisEvInjections = buildMainChatTransientInjections(imported.config, false, {
    statData: stat,
    lingxiState: { actStage: 2, activeForm: 'feiyan' },
    evData: {
      chat: [
        { role: 'system', content: '增量校正 <status_current_variables> <UpdateVariable>' },
        { role: 'user', content: 'check' },
      ],
    },
    chatId: 'chat-pm-test',
  });
  assert.equal(extraAnalysisEvInjections.some((e) => e.id === 'dyq-playbook-protocol'), false);
});

test('Stage 2.4: main-chat and extra-API replies persist <dy_scene> + <dy_patch> into parallel floor variables and survive reload / blank next floor upward scan', async (t) => {
  registry.clearL2Widgets();
  const stat1 = makeDaoyuanStat();
  const stat2 = makeDaoyuanStat();
  const stat3 = makeDaoyuanStat();

  const chat = [
    { is_user: true, mes: '开局', swipe_id: 0, variables: [{}] },
    {
      is_user: false,
      mes: [
        '青云宗山门雾气氤氲。',
        '<UpdateVariable><json_patch>[{"op":"replace","path":"/主角/修为","value":130}]</json_patch></UpdateVariable>',
        '<dy_scene>',
        '  <lingxi mood="好奇" form="qingling">山门外灵气倒挺清冽，我们往东边走走？</lingxi>',
        '  <qiyun_fx name="真·重瞳者" target="苏晚晴" id="R-021" pool="true">看破护山阵眼余韵。</qiyun_fx>',
        '  <char_state name="苏晚晴" present="true" mood="淡然" note="立于阶前" />',
        '</dy_scene>',
        '<dy_patch>[{"op":"replace","path":"/lingxi/actStage","value":1},{"op":"delta","path":"/lingxi/bond","value":15},{"op":"add","path":"/qiyun/trackers/shamenScan","value":1}]</dy_patch>',
      ].join('\n'),
      swipe_id: 0,
      variables: [{ stat_data: structuredClone(stat1) }],
    },
  ];

  let mvuBusy = false;
  const writeTimeline = [];
  const tavernHelper = {
    getVariables({ message_id }) {
      const msg = chat[message_id];
      return msg?.variables?.[msg.swipe_id ?? 0] || {};
    },
    async updateVariablesWith(fn, { message_id }) {
      writeTimeline.push({ floor: message_id, busyAtWrite: mvuBusy });
      const msg = chat[message_id];
      const sw = msg.swipe_id ?? 0;
      if (!Array.isArray(msg.variables)) msg.variables = [];
      if (!msg.variables[sw]) msg.variables[sw] = {};
      fn(msg.variables[sw]);
      return msg.variables[sw];
    },
  };

  const ctx = {
    chatId: 'chat-parallel-e2e',
    name2: '《道渊》v5.6',
    extensionSettings: {},
    chatMetadata: {},
    chat,
    saveMetadata: async () => true,
  };
  const win = {
    SillyTavern: { getContext: () => ctx },
    TavernHelper: tavernHelper,
    Mvu: {
      isDuringExtraAnalysis: () => mvuBusy,
      getMvuData: () => chat.at(-1).variables[0],
    },
  };

  const host = createStHostAdapter({ win, lazyManifestOverride: [] });
  t.after(() => {
    host.destroy();
    clearLingxiWhisper();
    invalidateImmediateLingxiTokens();
  });

  // 1. Snapshot on floor #1 exposes parallelFloorState + ingestReplyXmlAndPatch for main-chat
  const snap1 = host.getSnapshot();
  assert.ok(snap1.fateState?.parallelFloorState);
  assert.equal(snap1.fateState.parallelFloorState.bypassNeedsReview, true);
  assert.equal(isLingxiNeedsReviewBypassed('tianming-zaohua-tai'), true);
  assert.equal(isLingxiNeedsReviewBypassed('daoqu-yudie'), false);

  const mainRes = await snap1.fateState.parallelFloorState.ingestReplyXmlAndPatch(chat[1].mes, {
    channel: 'main-chat',
    floorIdx: 1,
    swipeId: 0,
  });
  assert.equal(mainRes.ok, true);
  assert.equal(mainRes.bypassedNeedsReview, true);
  assert.equal(mainRes.lingxi.actStage, 1);
  assert.equal(mainRes.lingxi.bond, 15);
  assert.equal(mainRes.lingxi.floorScene.line, '山门外灵气倒挺清冽，我们往东边走走？');
  assert.equal(mainRes.lingxi.floorScene.whispers.length, 1);
  assert.equal(mainRes.qiyun.trackers.shamenScan, 1);
  assert.equal(mainRes.qiyun.floorScene.qiyunFx[0].id, 'R-021');
  // stat_data untouched
  assert.equal(chat[1].variables[0].stat_data.主角.姓名, '林舟');
  assert.ok(chat[1].variables[0][PARALLEL_LINGXI_KEY]);
  assert.ok(chat[1].variables[0][PARALLEL_QIYUN_KEY]);

  // 2. Floor #2 receives an Extra-API reply while MVU extra analysis is temporarily busy -> waits for MVU idle!
  chat.push({
    is_user: false,
    mes: '林舟迈入演武场，四周剑气森然。',
    swipe_id: 0,
    variables: [{ stat_data: structuredClone(stat2) }],
  });
  const snap2 = host.getSnapshot();
  mvuBusy = true;
  setTimeout(() => {
    mvuBusy = false;
  }, 60);

  const extraReplyText = [
    '<dy_scene>',
    '  <lingxi mood="专注" form="qingling">演武场阵法有异，小心西南角。</lingxi>',
    '  <qiyun_fx name="真·重瞳者" target="演武场" id="R-021" pool="true">发现西南角剑阵缺口。</qiyun_fx>',
    '  <char_state name="苏晚晴" present="true" mood="戒备" note="手按剑柄" />',
    '</dy_scene>',
    '<dy_patch>[{"op":"delta","path":"/lingxi/bond","value":10},{"op":"add","path":"/lingxi/unlockedForms/-","value":"feiyan"},{"op":"replace","path":"/qiyun/trackers/shamenScan","value":2}]</dy_patch>',
  ].join('\n');
  const parsedExtra = parseMysticEyeSidecarFromText(extraReplyText);

  const extraRes = await snap2.fateState.parallelFloorState.ingestReplyXmlAndPatch(parsedExtra, {
    channel: 'extra-api',
    floorIdx: 2,
    swipeId: 0,
    userWhisper: '灵汐，替我盯住西南角',
  });
  assert.equal(extraRes.ok, true);
  // Verified MVU was idle at the exact moment updateVariablesWith executed!
  assert.equal(writeTimeline.at(-1).busyAtWrite, false);
  assert.equal(extraRes.lingxi.actStage, 1);
  assert.equal(extraRes.lingxi.bond, 25); // 15 carried upward + 10 delta
  assert.ok(extraRes.lingxi.unlockedForms.includes('feiyan'));
  assert.equal(extraRes.lingxi.floorScene.whispers.length, 2);
  assert.equal(extraRes.lingxi.floorScene.whispers[1].userText, '灵汐，替我盯住西南角');
  assert.equal(extraRes.qiyun.trackers.shamenScan, 2);

  // 3. Reload host + advance to blank floor #3 (no dy_lingxi/dy_qiyun written yet) -> upward scan preserves everything!
  host.destroy();
  chat.push({
    is_user: false,
    mes: '众人暂歇片刻，本层未触发任何侧车。',
    swipe_id: 0,
    variables: [{ stat_data: structuredClone(stat3) }],
  });
  const reloadedHost = createStHostAdapter({ win, lazyManifestOverride: [] });
  t.after(() => reloadedHost.destroy());

  const snap3 = reloadedHost.getSnapshot();
  const pf3 = snap3.fateState.parallelFloorState;
  assert.equal(pf3.floorIdx, 3);
  assert.equal(pf3.sourceFloorIdx, 2);
  assert.equal(pf3.inheritedFromLegacy, false);
  assert.equal(pf3.lingxi.actStage, 1);
  assert.equal(pf3.lingxi.bond, 25);
  assert.ok(pf3.lingxi.unlockedForms.includes('feiyan'));
  assert.equal(pf3.lingxi.floorScene.whispers.length, 2);
  assert.equal(pf3.qiyun.trackers.shamenScan, 2);
  // Per-floor FX/charStates cleanly scoped to blank floor #3
  assert.deepEqual(pf3.qiyun.floorScene.qiyunFx, []);
  assert.deepEqual(pf3.qiyun.floorScene.charStates, []);
});

test('Stage 2.5: 随轮带出 transient whisper injection & clearing + 即刻回应 chat/swipe switch stale-reply rejection', () => {
  registry.clearL2Widgets();
  clearLingxiWhisper();
  invalidateImmediateLingxiTokens();

  const chatId = 'chat-whisper-dual';
  const stat = makeDaoyuanStat();

  // Part A: 随轮带出 (pure in-memory per chatId, never writes DOM)
  const queued = queueLingxiWhisper(chatId, '灵汐，待会儿帮我留意她袖口动静');
  assert.equal(queued.ok, true);
  assert.equal(peekLingxiWhisper(chatId), '灵汐，待会儿帮我留意她袖口动静');
  assert.equal(peekLingxiWhisper('other-chat'), '');

  // Preview / dryRun sees the whisper WITHOUT consuming/clearing the queue
  const previewEntries = buildMainChatTransientInjections(DEFAULT_PROMPT_MANAGER_CONFIG, false, {
    statData: stat,
    chatId,
    lingxiState: { actStage: 1, activeForm: 'qingling' },
    dryRun: true,
  });
  assert.ok(
    previewEntries.some((e) => e.content.includes('灵汐，待会儿帮我留意她袖口动静')),
    'preview prompt should include queued whisper'
  );
  const dryEv = { dryRun: true, chat: [{ role: 'user', content: '走过去打招呼' }] };
  injectTransientMainChatPrompts(dryEv, previewEntries, {
    isDaoyuanActive: true,
    isExtraAnalysis: false,
    enabled: true,
  });
  assert.equal(peekLingxiWhisper(chatId), '灵汐，待会儿帮我留意她袖口动静', 'dryRun must NOT clear whisper');

  // Live injection injects the whisper AND clears the queue immediately upon injection
  const liveEntries = buildMainChatTransientInjections(DEFAULT_PROMPT_MANAGER_CONFIG, false, {
    statData: stat,
    chatId,
    lingxiState: { actStage: 1, activeForm: 'qingling' },
  });
  const liveEv = { chat: [{ role: 'user', content: '走过去打招呼' }] };
  const injectedCount = injectTransientMainChatPrompts(liveEv, liveEntries, {
    isDaoyuanActive: true,
    isExtraAnalysis: false,
    enabled: true,
  });
  assert.ok(injectedCount > 0);
  assert.ok(liveEv.chat.some((m) => m.content.includes('灵汐，待会儿帮我留意她袖口动静')));
  assert.equal(peekLingxiWhisper(chatId), '', 'live injection must clear queued whisper');
  assert.equal(consumeLingxiWhisper(chatId), '');

  // Next turn has no stale whisper
  const nextTurnEntries = buildMainChatTransientInjections(DEFAULT_PROMPT_MANAGER_CONFIG, false, {
    statData: stat,
    chatId,
    lingxiState: { actStage: 1, activeForm: 'qingling' },
  });
  assert.equal(
    nextTurnEntries.some((e) => e.content.includes('灵汐，待会儿帮我留意她袖口动静')),
    false
  );

  // Part B: 即刻回应 (works with extra API messages AND generateRaw orderedPrompts, drops stale replies)
  const req1 = buildImmediateLingxiWhisperMessages({
    promptManager: DEFAULT_PROMPT_MANAGER_CONFIG,
    statData: stat,
    chatId,
    floorIdx: 4,
    swipeId: 0,
    lingxiState: { actStage: 2, activeForm: 'qingling', floorScene: { whispers: [] } },
    whisperText: '你觉得她刚才说的是真话吗？',
  });
  assert.equal(req1.ok, true);
  assert.ok(req1.requestToken);
  assert.equal(req1.messages.at(-1).role, 'user');
  assert.equal(req1.orderedPrompts.length, req1.messages.length);
  assert.equal(normalizeMessagesForGeminiOrVertex(req1.messages).endedWithModelTurn, false);

  const modelReply =
    '<dy_scene><lingxi mood="狡黠" form="qingling">多半藏了三分话，她眼神往右偏了一下。</lingxi></dy_scene><dy_patch>[{"op":"delta","path":"/lingxi/bond","value":4}]</dy_patch>';

  // Same chat/floor/swipe -> accepted
  const okAccepted = req1.acceptReply(modelReply, { chatId, floorIdx: 4, swipeId: 0 });
  assert.equal(okAccepted.ok, true);
  assert.equal(okAccepted.stale, false);
  assert.equal(okAccepted.lingxiReply.line, '多半藏了三分话，她眼神往右偏了一下。');
  assert.equal(okAccepted.dyPatch.ops[0].value, 4);

  // Chat switched -> late reply dropped
  const droppedChat = req1.acceptReply(modelReply, { chatId: 'another-chat', floorIdx: 4, swipeId: 0 });
  assert.equal(droppedChat.ok, false);
  assert.equal(droppedChat.stale, true);
  assert.equal(droppedChat.dropped, true);

  // Swipe switched -> late reply dropped
  const droppedSwipe = req1.acceptReply(modelReply, { chatId, floorIdx: 4, swipeId: 1 });
  assert.equal(droppedSwipe.ok, false);
  assert.equal(droppedSwipe.stale, true);
  assert.equal(droppedSwipe.dropped, true);

  // Floor changed -> late reply dropped
  const droppedFloor = req1.acceptReply(modelReply, { chatId, floorIdx: 5, swipeId: 0 });
  assert.equal(droppedFloor.ok, false);
  assert.equal(droppedFloor.stale, true);

  // Newer whisper supersedes previous token -> older reply dropped even on same floor/swipe
  const req2 = buildImmediateLingxiWhisperMessages({
    promptManager: DEFAULT_PROMPT_MANAGER_CONFIG,
    statData: stat,
    chatId,
    floorIdx: 4,
    swipeId: 0,
    lingxiState: { actStage: 2, activeForm: 'qingling', floorScene: { whispers: [] } },
    whisperText: '那我们先按兵不动？',
  });
  assert.notEqual(req2.requestToken, req1.requestToken);
  assert.equal(req1.isReplyFresh({ chatId, floorIdx: 4, swipeId: 0 }), false);
  assert.equal(req2.isReplyFresh({ chatId, floorIdx: 4, swipeId: 0 }), true);
});

test('Stage 2.6: legacy chatMetadata read-only migration leaves chatMetadata untouched and swipeDivergence aligns safely', async (t) => {
  registry.clearL2Widgets();

  const stat = makeDaoyuanStat({
    剑痴: {
      类型: '被动',
      效果: '剑道悟性倍增',
      使用状态: '常驻',
      压制状态: ['造化台借调', '由造化台阵眼借调'],
    },
    荒古圣体: {
      类型: '被动',
      效果: '肉身强横',
      使用状态: '常驻',
      压制状态: '正常', // NOT seconded -> must NOT be retained in slot!
    },
  });

  const legacyWidgetBucket = deepFreeze({
    [LEGACY_LINGXI_WIDGET_ID]: {
      schemaVersion: 4,
      actStage: 3,
      bondLevel: 188,
      zaohuaEssence: 45,
      activeForm: 'taichu',
      unlockedForms: ['qingling', 'feiyan', 'taichu'],
      slots: {
        slot_1: { fortuneName: '剑痴', enhanceLevel: 3 },
        slot_2: { fortuneName: '荒古圣体', enhanceLevel: 2 },
      },
      echoLogs: [{ id: 'e1', at: 1000, speaker: '灵汐', text: '旧梦回响', reply: '我在呢', channel: 'main' }],
      v2: {
        version: 2,
        lingxiIntent: { status: 'needs_review', actionId: 'old-locked-op' },
        actionLedger: { active: [{ actionId: 'old-locked-op', status: 'needs_review' }] },
      },
    },
  });
  const frozenFullMeta = deepFreeze({ [LEGACY_L2_METADATA_KEY]: legacyWidgetBucket });
  const frozenFullMetaBefore = JSON.stringify(frozenFullMeta);

  const chat = [
    { is_user: false, mes: '旧存档首层', swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] },
  ];

  // 1A. Direct createHostFortuneAccess.attach with completely deep-frozen chatMetadata -> zero mutation anywhere!
  const directAccess = createHostFortuneAccess({});
  t.after(() => directAccess.destroy());
  const directFate = directAccess.attach(stat, {}, {
    ctx: { chatId: 'chat-legacy-direct', chat, chatMetadata: frozenFullMeta },
    chat,
    chatId: 'chat-legacy-direct',
    activeOnDaoyuan: true,
    settings: { enabled: true },
    sidecarFloorIdx: 0,
    sidecarData: {},
  });
  assert.equal(directFate.parallelFloorState.inheritedFromLegacy, true);
  assert.equal(directFate.parallelFloorState.lingxi.actStage, 3);
  assert.equal(directFate.parallelFloorState.lingxi.slots.slot_1.fortune, '剑痴');
  assert.equal(directFate.parallelFloorState.lingxi.slots.slot_2.fortune, null);
  assert.equal(JSON.stringify(frozenFullMeta), frozenFullMetaBefore);

  // 1B. Full createStHostAdapter with frozen legacy widget bucket
  const legacyBucketBefore = JSON.stringify(legacyWidgetBucket);
  const ctx = {
    chatId: 'chat-legacy-readonly',
    name2: '《道渊》v5.6',
    extensionSettings: {},
    chatMetadata: { [LEGACY_L2_METADATA_KEY]: legacyWidgetBucket },
    chat,
    saveMetadata: async () => true,
  };
  const win = {
    SillyTavern: { getContext: () => ctx },
    Mvu: { getMvuData: () => chat[0].variables[0] },
  };

  const host = createStHostAdapter({ win, lazyManifestOverride: [] });
  t.after(() => host.destroy());

  const snap = host.getSnapshot();
  const pf = snap.fateState.parallelFloorState;
  assert.equal(pf.inheritedFromLegacy, true);
  assert.equal(pf.lingxi.actStage, 3);
  assert.equal(pf.lingxi.bond, 188);
  assert.equal(pf.lingxi.zaohuaEssence, 45);
  assert.equal(pf.lingxi.activeForm, 'taichu');
  assert.equal(pf.lingxi.slots.slot_1.fortune, '剑痴');
  assert.equal(pf.lingxi.slots.slot_1.lv, 3);
  // slot_2 was NOT '造化台借调' in stat_data -> cleared to null
  assert.equal(pf.lingxi.slots.slot_2.fortune, null);
  assert.equal(pf.lingxi.slots.slot_2.lv, 2);
  // Legacy widget metadata bucket 100% unchanged
  assert.equal(JSON.stringify(ctx.chatMetadata[LEGACY_L2_METADATA_KEY]), legacyBucketBefore);

  // 2. Simulate swipe divergence where persisted dy_lingxi still holds '剑痴' in slot_1,
  //    but this swipe's stat_data no longer has '剑痴' as '造化台借调'
  chat[0].variables[0][PARALLEL_LINGXI_KEY] = structuredClone(pf.lingxi);
  chat[0].variables[0].stat_data.主角.气运['剑痴'].压制状态 = '正常';

  const snapDiverged = host.getSnapshot();
  const pfDiv = snapDiverged.fateState.parallelFloorState;
  assert.equal(pfDiv.swipeDivergence.diverged, true);
  assert.equal(pfDiv.swipeDivergence.mismatchedSlots[0].slotId, 'slot_1');

  const aligned = await pfDiv.alignSwipeBag();
  assert.equal(aligned.ok, true);
  assert.equal(aligned.bypassedNeedsReview, true);
  assert.equal(aligned.lingxi.slots.slot_1.fortune, null);
  assert.equal(chat[0].variables[0][PARALLEL_LINGXI_KEY].slots.slot_1.fortune, null);
  // Legacy metadata bucket STILL 100% untouched
  assert.equal(JSON.stringify(ctx.chatMetadata[LEGACY_L2_METADATA_KEY]), legacyBucketBefore);
});

test('Stage 2.7: F5 reload idempotency prevents re-applying <dy_patch> delta on same floor+swipe while still applying on new swipe or force', async (t) => {
  registry.clearL2Widgets();
  const stat = makeDaoyuanStat();
  const floor1Mes = [
    '初踏山门。',
    '<dy_scene><lingxi mood="雀跃" form="qingling">我们终于到青云宗了！</lingxi></dy_scene>',
    '<dy_patch>[{"op":"delta","path":"/lingxi/bond","value":15}]</dy_patch>',
  ].join('\n');
  const floor1Swipe1Mes = [
    '另一分支初踏山门。',
    '<dy_scene><lingxi mood="好奇" form="qingling">换条小路走也不错呀。</lingxi></dy_scene>',
    '<dy_patch>[{"op":"delta","path":"/lingxi/bond","value":7}]</dy_patch>',
  ].join('\n');

  const chat = [
    { is_user: true, mes: '出发', swipe_id: 0, variables: [{}] },
    {
      is_user: false,
      mes: floor1Mes,
      swipe_id: 0,
      swipes: [floor1Mes, floor1Swipe1Mes],
      variables: [{ stat_data: structuredClone(stat) }, { stat_data: structuredClone(stat) }],
    },
  ];

  let updateWriteCount = 0;
  const tavernHelper = {
    getVariables({ message_id }) {
      const msg = chat[message_id];
      return msg?.variables?.[msg.swipe_id ?? 0] || {};
    },
    async updateVariablesWith(fn, { message_id }) {
      updateWriteCount += 1;
      const msg = chat[message_id];
      const sw = msg.swipe_id ?? 0;
      if (!msg.variables[sw]) msg.variables[sw] = {};
      fn(msg.variables[sw]);
      return msg.variables[sw];
    },
  };
  const ctx = {
    chatId: 'chat-reload-idempotent',
    name2: '《道渊》v5.6',
    extensionSettings: {},
    chatMetadata: {},
    chat,
    saveMetadata: async () => true,
  };
  const win = {
    SillyTavern: { getContext: () => ctx },
    TavernHelper: tavernHelper,
    Mvu: { getMvuData: () => chat[1].variables[chat[1].swipe_id] },
  };

  // Session 1: initial snapshot auto-persists floor #1 swipe #0 (bond: 0 -> 15)
  const host1 = createStHostAdapter({ win, lazyManifestOverride: [] });
  const snap1 = host1.getSnapshot();
  await snap1.fateState.parallelFloorState.ingestReplyXmlAndPatch(floor1Mes, {
    channel: 'main-chat',
    floorIdx: 1,
    swipeId: 0,
  });
  assert.equal(chat[1].variables[0][PARALLEL_LINGXI_KEY].bond, 15);
  assert.equal(chat[1].variables[0][PARALLEL_LINGXI_KEY].floorScene.appliedIngestIds.length, 1);
  const writesAfterSession1 = updateWriteCount;
  host1.destroy();

  // Session 2 (F5 reload on exact same floor #1 swipe #0): MUST NOT double-apply delta +15 or issue extra writes!
  const host2 = createStHostAdapter({ win, lazyManifestOverride: [] });
  t.after(() => host2.destroy());
  const snap2 = host2.getSnapshot();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(chat[1].variables[0][PARALLEL_LINGXI_KEY].bond, 15, 'F5 reload must keep bond at 15, never 30');
  assert.equal(updateWriteCount, writesAfterSession1, 'F5 reload should issue zero duplicate writes');

  // Calling ingestReplyXmlAndPatch again explicitly without force still idempotently returns bond: 15
  const repeatRes = await snap2.fateState.parallelFloorState.ingestReplyXmlAndPatch(floor1Mes, {
    channel: 'main-chat',
    floorIdx: 1,
    swipeId: 0,
  });
  assert.equal(repeatRes.ok, true);
  assert.equal(repeatRes.alreadyApplied, true);
  assert.equal(chat[1].variables[0][PARALLEL_LINGXI_KEY].bond, 15);

  // Switching to swipe #1 on the same floor #1 applies swipe #1's delta +7 cleanly once!
  chat[1].swipe_id = 1;
  chat[1].mes = floor1Swipe1Mes;
  const snapSwipe1 = host2.getSnapshot();
  await snapSwipe1.fateState.parallelFloorState.ingestReplyXmlAndPatch(floor1Swipe1Mes, {
    channel: 'main-chat',
    floorIdx: 1,
    swipeId: 1,
  });
  assert.equal(chat[1].variables[1][PARALLEL_LINGXI_KEY].bond, 7);
  // Original swipe #0 remains untouched at 15
  assert.equal(chat[1].variables[0][PARALLEL_LINGXI_KEY].bond, 15);

  // Explicit `force: true` bypasses appliedIngestIds deduplication when intentionally requested
  const forcedRes = await snapSwipe1.fateState.parallelFloorState.ingestReplyXmlAndPatch(floor1Swipe1Mes, {
    channel: 'main-chat',
    floorIdx: 1,
    swipeId: 1,
    force: true,
  });
  assert.equal(forcedRes.ok, true);
  assert.equal(chat[1].variables[1][PARALLEL_LINGXI_KEY].bond, 14);
});

test('Stage 2.8: live stHostAdapter.injectMainChatPromptsOnReady preserves persisted actStage=3 and activeForm=taichu via stat binding', async (t) => {
  registry.clearL2Widgets();
  const stat = makeDaoyuanStat();
  const chat = [
    { is_user: true, mes: '启程', swipe_id: 0, variables: [{}] },
    {
      is_user: false,
      mes: '古镜微光浮现。',
      swipe_id: 0,
      variables: [
        {
          stat_data: structuredClone(stat),
          [PARALLEL_LINGXI_KEY]: {
            schemaVersion: 1,
            actStage: 3,
            storyFlags: ['mirror_awakened'],
            bond: 240,
            activeForm: 'taichu',
            unlockedForms: ['qingling', 'feiyan', 'taichu'],
            zaohuaEssence: 60,
            firstCondenseBonusClaimed: true,
            slots: {},
            fateLedger: { drawnRealms: [], smallPity: 0, bigPity: 0 },
            floorScene: { mood: '沉静', form: 'taichu', line: '这面镜纹似曾相识。', whispers: [] },
          },
        },
      ],
    },
  ];
  const ctx = {
    chatId: 'chat-live-inject-act3',
    name2: '《道渊》v5.6',
    extensionSettings: {},
    chatMetadata: {},
    chat,
    saveMetadata: async () => true,
  };
  const win = {
    SillyTavern: { getContext: () => ctx },
    Mvu: { getMvuData: () => chat[1].variables[0] },
  };

  const host = createStHostAdapter({ win, lazyManifestOverride: [] });
  t.after(() => host.destroy());

  const evData = { chat: [{ role: 'user', content: '查看石碑上的古纹' }] };
  const res = await host.injectMainChatPromptsOnReady(evData, false);
  assert.equal(res.skipped, false);
  assert.ok(res.injectedCount > 0);

  const injectedBlob = evData.chat.map((m) => String(m.content || '')).join('\n');
  assert.ok(injectedBlob.includes('古镜溯源'), 'live injection MUST include Act 3 playbook');
  assert.ok(injectedBlob.includes('太初态'), 'live injection MUST include taichu form playbook');
  assert.equal(injectedBlob.includes('未凝躯识海态'), false, 'live injection MUST NOT regress to Act 0');
  assert.equal(injectedBlob.includes('清灵态'), false, 'live injection MUST NOT regress to qingling form');
});

test('Stage 2.9 [P0]: parseExtraModelSidecarOutput accepts pure <dy_scene>/<dy_patch> with no <char_state> and with present="false" departing chars without dropping <dy_scene>', () => {
  // Counter-example A: pure XML with no <char_state> at all (在场 is empty)
  const pureXmlNoChars = [
    '<think>推演灵汐识海私语</think>',
    '<dy_scene>',
    '  <lingxi mood="关切" form="qingling">此处灵压骤降，主人切莫大意。</lingxi>',
    '  <qiyun_fx name="真·重瞳者" target="断崖石碑" id="R-021" pool="true">识破碑面隐匿禁制。</qiyun_fx>',
    '</dy_scene>',
    '<dy_patch><analysis>识海互动微增羁绊</analysis>[{"op":"delta","path":"/lingxi/bond","value":6}]</dy_patch>',
  ].join('\n');

  const parsedNoChars = parseExtraModelSidecarOutput(pureXmlNoChars);
  assert.ok(parsedNoChars, 'pure <dy_scene>+<dy_patch> without <char_state> MUST NOT return null');
  assert.equal(parsedNoChars.dyScene?.found, true, 'must preserve dyScene (never lost to secondTry array slice)');
  assert.equal(parsedNoChars.dyScene.lingxi.line, '此处灵压骤降，主人切莫大意。');
  assert.equal(parsedNoChars.dyScene.qiyunFx.length, 1);
  assert.equal(parsedNoChars.dyScene.qiyunFx[0].id, 'R-021');
  assert.equal(parsedNoChars.dyPatch?.found, true);
  assert.equal(parsedNoChars.dyPatch.ops.length, 1);
  assert.deepEqual(parsedNoChars.dyPatch.ops[0], { op: 'delta', path: '/lingxi/bond', value: 6 });

  // Counter-example B: departing character only (`present="false"`, so 在场 remains empty)
  const departingOnlyXml = [
    '<dy_scene>',
    '  <lingxi mood="轻叹" form="feiyan">她御剑走了，院子里倒是清静下来。</lingxi>',
    '  <char_state name="苏晚晴" present="false" mood="决绝" note="御剑离开竹林" />',
    '</dy_scene>',
    '<dy_patch>[{"op":"delta","path":"/lingxi/bond","value":3}]</dy_patch>',
  ].join('\n');

  const parsedDeparting = parseExtraModelSidecarOutput(departingOnlyXml);
  assert.ok(parsedDeparting, '<dy_scene> with present="false" departing char MUST NOT return null');
  assert.equal(Object.keys(parsedDeparting.在场 || {}).length, 0);
  assert.equal(parsedDeparting.dyScene?.found, true);
  assert.equal(parsedDeparting.dyScene.lingxi.form, 'feiyan');
  assert.equal(parsedDeparting.dyScene.lingxi.line, '她御剑走了，院子里倒是清静下来。');
  assert.equal(parsedDeparting.dyScene.charStates.length, 1);
  assert.equal(parsedDeparting.dyScene.charStates[0].name, '苏晚晴');
  assert.equal(parsedDeparting.dyScene.charStates[0].present, false);
  assert.equal(parsedDeparting.dyPatch?.found, true);
  assert.equal(parsedDeparting.dyPatch.ops[0].value, 3);
});

test('Stage 2.10 [P1]: main-chat 随轮带出 whisper preserves player userText across handoff, abort-restore, and end-to-end createStHostAdapter persistence', async (t) => {
  registry.clearL2Widgets();
  clearLingxiWhisper();
  invalidateImmediateLingxiTokens();

  const chatId = 'chat-whisper-handoff-e2e';
  const stat = makeDaoyuanStat();
  const chat = [
    { is_user: true, mes: '夜探古宅', swipe_id: 0, variables: [{}] },
    {
      is_user: false,
      mes: [
        '古宅门扉半掩。',
        '<dy_scene><lingxi mood="平静" form="qingling">门内似有阵纹残息。</lingxi></dy_scene>',
      ].join('\n'),
      swipe_id: 0,
      variables: [{ stat_data: structuredClone(stat) }],
    },
  ];
  const tavernHelper = {
    getVariables({ message_id }) {
      const msg = chat[message_id];
      return msg?.variables?.[msg.swipe_id ?? 0] || {};
    },
    async updateVariablesWith(fn, { message_id }) {
      const msg = chat[message_id];
      const sw = msg.swipe_id ?? 0;
      if (!msg.variables[sw]) msg.variables[sw] = {};
      fn(msg.variables[sw]);
      return msg.variables[sw];
    },
  };
  const ctx = {
    chatId,
    name2: '《道渊》v5.6',
    extensionSettings: {},
    chatMetadata: {},
    chat,
    saveMetadata: async () => true,
  };
  const win = {
    SillyTavern: { getContext: () => ctx },
    TavernHelper: tavernHelper,
    Mvu: { getMvuData: () => chat.at(-1).variables[0] },
  };

  const host = createStHostAdapter({ win, lazyManifestOverride: [] });
  t.after(() => {
    host.destroy();
    clearLingxiWhisper();
    invalidateImmediateLingxiTokens();
  });

  // Settle floor #1 first
  host.getSnapshot();
  await new Promise((r) => setTimeout(r, 30));

  // 1. Player queues whisper & sends main-chat turn -> hands off to in-flight slot
  queueLingxiWhisper(chatId, '灵汐，替我盯着左翼暗哨');
  const abortedEv = { chat: [{ role: 'user', content: '缓步踏入庭院' }] };
  await host.injectMainChatPromptsOnReady(abortedEv, false);
  assert.equal(peekLingxiWhisper(chatId), '', 'queued bucket cleared after send');
  assert.equal(peekInFlightLingxiWhisper(chatId), '灵汐，替我盯着左翼暗哨', 'in-flight slot preserves userText');

  // 2. Simulate aborted request -> restoreInFlightLingxiWhisper recovers player question cleanly
  const restored = restoreInFlightLingxiWhisper(chatId);
  assert.equal(restored.ok, true);
  assert.equal(restored.restored, true);
  assert.equal(peekLingxiWhisper(chatId), '灵汐，替我盯着左翼暗哨');
  assert.equal(peekInFlightLingxiWhisper(chatId), '');

  // 3. Re-send live prompt -> hands off again; trailing user#2 inserted before AI replies
  const liveEv = { chat: [{ role: 'user', content: '缓步踏入庭院' }] };
  await host.injectMainChatPromptsOnReady(liveEv, false);
  assert.equal(peekInFlightLingxiWhisper(chatId), '灵汐，替我盯着左翼暗哨');

  chat.push({ is_user: true, mes: '缓步踏入庭院', swipe_id: 0, variables: [{}] });
  host.getSnapshot();
  await new Promise((r) => setTimeout(r, 30));
  // In-flight whisper MUST still be intact while waiting for AI reply #3!
  assert.equal(
    peekInFlightLingxiWhisper(chatId),
    '灵汐，替我盯着左翼暗哨',
    'trailing user floor must NOT steal in-flight whisper onto old floor #1'
  );

  // 4. Main AI replies on floor #3 -> auto-persist captures userText on whispers[last]
  chat.push({
    is_user: false,
    mes: [
      '庭院静谧无声，唯有檐角铜铃微晃。',
      '<dy_scene><lingxi mood="警惕" form="qingling">左翼屋檐下确有两人潜伏，呼吸压得很低。</lingxi></dy_scene>',
      '<dy_patch>[{"op":"delta","path":"/lingxi/bond","value":4}]</dy_patch>',
    ].join('\n'),
    swipe_id: 0,
    variables: [{ stat_data: structuredClone(stat) }],
  });

  host.getSnapshot();
  await new Promise((r) => setTimeout(r, 40));

  const persistedLingxi = chat[3].variables[0][PARALLEL_LINGXI_KEY];
  assert.ok(persistedLingxi, 'floor #3 parallel state should be persisted');
  const lastWhisper = persistedLingxi.floorScene.whispers.at(-1);
  assert.ok(lastWhisper, 'whispers[last] must exist');
  assert.equal(lastWhisper.userText, '灵汐，替我盯着左翼暗哨', 'whispers[last].userText must preserve player question');
  assert.equal(lastWhisper.reply, '左翼屋檐下确有两人潜伏，呼吸压得很低。');
  assert.equal(lastWhisper.channel, 'main-chat');
  assert.equal(peekInFlightLingxiWhisper(chatId), '', 'in-flight whisper cleared once persisted');
});

test('Stage 2.11 [P1]: async parallel-floor persistence fires host refresh notification once without loop, and fortuneAccess.cache forwards explicit { ctx, floorIdx }', async (t) => {
  registry.clearL2Widgets();
  const stat = makeDaoyuanStat();
  const chat = [
    { is_user: true, mes: '入山', swipe_id: 0, variables: [{}] },
    {
      is_user: false,
      mes: [
        '山雾散开。',
        '<dy_scene><lingxi mood="轻快" form="qingling">风里有松针清气。</lingxi></dy_scene>',
        '<dy_patch>[{"op":"delta","path":"/lingxi/bond","value":5}]</dy_patch>',
      ].join('\n'),
      swipe_id: 0,
      variables: [{ stat_data: structuredClone(stat) }],
    },
  ];
  const tavernHelper = {
    getVariables({ message_id }) {
      const msg = chat[message_id];
      return msg?.variables?.[msg.swipe_id ?? 0] || {};
    },
    async updateVariablesWith(fn, { message_id }) {
      const msg = chat[message_id];
      const sw = msg.swipe_id ?? 0;
      if (!msg.variables[sw]) msg.variables[sw] = {};
      fn(msg.variables[sw]);
      return msg.variables[sw];
    },
  };
  const ctx = {
    chatId: 'chat-refresh-notify',
    name2: '《道渊》v5.6',
    extensionSettings: {},
    chatMetadata: {},
    chat,
    saveMetadata: async () => true,
  };
  const win = {
    SillyTavern: { getContext: () => ctx },
    TavernHelper: tavernHelper,
    Mvu: { getMvuData: () => chat.at(-1).variables[0] },
  };

  const host = createStHostAdapter({ win, lazyManifestOverride: [] });
  t.after(() => host.destroy());

  let sidecarRefreshCount = 0;
  let widgetRefreshIds = [];
  // Simulate index.js HUD refresh loop calling host.getSnapshot() upon onExtraSidecarParsed
  host.onExtraSidecarParsed((evt) => {
    if (evt?.meta?.source === 'parallel-floor') {
      sidecarRefreshCount += 1;
      host.getSnapshot();
    }
  });
  host.onL2WidgetStateChange((wid) => {
    widgetRefreshIds.push(wid);
  });

  // Trigger initial main-chat async persist
  host.getSnapshot();
  await new Promise((r) => setTimeout(r, 50));

  assert.equal(sidecarRefreshCount, 1, 'host refresh callback must fire exactly ONCE (no infinite loop)');
  assert.equal(widgetRefreshIds.filter((id) => id === 'tianming-zaohua-tai').length, 1);
  assert.equal(chat[1].variables[0][PARALLEL_LINGXI_KEY].bond, 5, 'delta must apply strictly once');

  // Verify explicit { ctx, floorIdx } forwarding in fortuneAccess.cache writes to floor #2 even before attach() advances from floor #1
  chat.push({
    is_user: false,
    mes: '步入古殿。',
    swipe_id: 0,
    variables: [{ stat_data: structuredClone(stat) }],
  });
  let directNotified = 0;
  const directAccess = createHostFortuneAccess({
    getStContext: () => ctx,
    getActiveChatId: () => ctx.chatId,
    getTavernHelper: () => tavernHelper,
    onParallelStatePersisted: (meta) => {
      directNotified += 1;
      assert.equal(meta.floorIdx, 2);
      assert.equal(meta.channel, 'extra-api');
    },
  });
  t.after(() => directAccess.destroy());

  // Attach on floor #1 first so parallelCtx.floorIdx is 1
  directAccess.attach(stat, {}, {
    ctx,
    chat,
    chatId: ctx.chatId,
    activeOnDaoyuan: true,
    settings: { enabled: true },
    sidecarFloorIdx: 1,
    sidecarData: {},
  });

  // Now cache extra-API reply explicitly for floor #2
  const parsedFloor2 = parseExtraModelSidecarOutput(
    '<dy_scene><lingxi mood="肃然" form="qingling">殿内有残阵。</lingxi></dy_scene><dy_patch>[{"op":"delta","path":"/lingxi/bond","value":9}]</dy_patch>'
  );
  directAccess.cache(parsedFloor2, { ctx, floorIdx: 2 });
  await new Promise((r) => setTimeout(r, 50));

  assert.equal(directNotified, 1, 'explicit cache({ ctx, floorIdx: 2 }) must notify once');
  assert.equal(chat[2].variables[0][PARALLEL_LINGXI_KEY].bond, 14, 'floor #2 inherits bond 5 + delta 9 = 14');
  assert.equal(chat[1].variables[0][PARALLEL_LINGXI_KEY].bond, 5, 'floor #1 remains untouched at 5');
});

test('Stage 2.12 [P1]: locks main-chat auto-extract & immediate whisper strictly to latest non-user non-system AI reply floor', async (t) => {
  registry.clearL2Widgets();
  const stat = makeDaoyuanStat();

  const floor1XmlMes = [
    '旧层剧情。',
    '<dy_scene><lingxi mood="平静" form="qingling">这是旧楼层台词。</lingxi></dy_scene>',
    '<dy_patch>[{"op":"delta","path":"/lingxi/bond","value":11}]</dy_patch>',
  ].join('\n');

  // Case A: Trailing is_user message inserted at tail -> MUST NOT write to user#2 or auto-scan old ai#1
  const chatTrailingUser = [
    { is_user: true, mes: '起手', swipe_id: 0, variables: [{}] },
    { is_user: false, mes: floor1XmlMes, swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] },
    { is_user: true, mes: '刚发出的新用户消息', swipe_id: 0, variables: [{}] },
  ];
  const ctxA = {
    chatId: 'chat-floor-guard-a',
    name2: '《道渊》v5.6',
    extensionSettings: {},
    chatMetadata: {},
    chat: chatTrailingUser,
    saveMetadata: async () => true,
  };
  const winA = {
    SillyTavern: { getContext: () => ctxA },
    Mvu: { getMvuData: () => chatTrailingUser[1].variables[0] },
  };
  const hostA = createStHostAdapter({ win: winA, lazyManifestOverride: [] });
  t.after(() => hostA.destroy());

  const snapA = hostA.getSnapshot();
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(chatTrailingUser[2].variables[0][PARALLEL_LINGXI_KEY], undefined, 'must NEVER write to trailing user floor');
  assert.equal(chatTrailingUser[1].variables[0][PARALLEL_LINGXI_KEY], undefined, 'must NOT auto-scan old floor #1 when user#2 is at tail');

  // Direct ingest targeting user floor #2 must be rejected
  const rejectUser = await snapA.fateState.parallelFloorState.ingestReplyXmlAndPatch(floor1XmlMes, {
    channel: 'main-chat',
    floorIdx: 2,
    swipeId: 0,
  });
  assert.equal(rejectUser.ok, false);
  assert.equal(rejectUser.reason, 'non-assistant-target-floor');
  assert.equal(chatTrailingUser[2].variables[0][PARALLEL_LINGXI_KEY], undefined);

  // Case B: sidecarFloorIdx rolled back to historical ai#1 while chat tail is newer ai#3 -> must NOT auto-persist old ai#1
  const chatRolledBack = [
    { is_user: true, mes: '起手', swipe_id: 0, variables: [{}] },
    { is_user: false, mes: floor1XmlMes, swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] },
    { is_user: true, mes: '第二轮', swipe_id: 0, variables: [{}] },
    { is_user: false, mes: '最新无侧车楼层', swipe_id: 0, variables: [{ stat_data: structuredClone(stat) }] },
  ];
  const accessB = createHostFortuneAccess({});
  t.after(() => accessB.destroy());
  accessB.attach(stat, {}, {
    ctx: { chatId: 'chat-floor-guard-b', chat: chatRolledBack, chatMetadata: {} },
    chat: chatRolledBack,
    chatId: 'chat-floor-guard-b',
    activeOnDaoyuan: true,
    settings: { enabled: true },
    sidecarFloorIdx: 1,
    sidecarData: {},
  });
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(chatRolledBack[1].variables[0][PARALLEL_LINGXI_KEY], undefined, 'rolled-back sidecarFloorIdx must NOT auto-persist old historical floor');

  // Case C: buildImmediateLingxiWhisperMessages floor boundary guards
  // C1: chat with only user message -> blocked
  const immOnlyUser = buildImmediateLingxiWhisperMessages({
    promptManager: DEFAULT_PROMPT_MANAGER_CONFIG,
    statData: stat,
    chatId: 'chat-imm-guard',
    chat: [{ is_user: true, mes: '开局用户消息', swipe_id: 0 }],
    whisperText: '灵汐在吗？',
  });
  assert.equal(immOnlyUser.ok, false);
  assert.equal(immOnlyUser.blocked, true);

  // C2: explicit floorIdx pointing to is_user or is_system -> blocked
  const immSystemTarget = buildImmediateLingxiWhisperMessages({
    promptManager: DEFAULT_PROMPT_MANAGER_CONFIG,
    statData: stat,
    chatId: 'chat-imm-guard',
    chat: [
      { is_user: false, mes: 'AI回复', swipe_id: 0 },
      { is_user: false, is_system: true, mes: '系统提示', swipe_id: 0 },
    ],
    floorIdx: 1,
    whisperText: '灵汐在吗？',
  });
  assert.equal(immSystemTarget.ok, false);
  assert.equal(immSystemTarget.blocked, true);

  // C3: omitted floorIdx with trailing is_user anchors to latest AI floor #1 (NOT user #2)
  const immTrailingUser = buildImmediateLingxiWhisperMessages({
    promptManager: DEFAULT_PROMPT_MANAGER_CONFIG,
    statData: stat,
    chatId: 'chat-imm-guard',
    chat: chatTrailingUser,
    whisperText: '帮我看一下气运',
  });
  assert.equal(immTrailingUser.ok, true);
  assert.equal(immTrailingUser.origin.floorIdx, 1, 'must anchor to latest AI floor #1, never trailing user #2');

  // C4: immediate whisper started on [user#0, ai#1] becomes stale if user#2 is appended before reply arrives
  const chatLiveImm = [
    { is_user: true, mes: '起手', swipe_id: 0 },
    { is_user: false, mes: 'AI初层回复', swipe_id: 0 },
  ];
  const immLive = buildImmediateLingxiWhisperMessages({
    promptManager: DEFAULT_PROMPT_MANAGER_CONFIG,
    statData: stat,
    chatId: 'chat-imm-live-stale',
    chat: chatLiveImm,
    whisperText: '这把剑靠谱吗？',
  });
  assert.equal(immLive.ok, true);
  assert.equal(immLive.origin.floorIdx, 1);
  chatLiveImm.push({ is_user: true, mes: '玩家不等即刻传音就发了新消息', swipe_id: 0 });
  const lateDrop = immLive.acceptReply(
    '<dy_scene><lingxi mood="无奈" form="qingling">迟到的回复</lingxi></dy_scene>',
    { chatId: 'chat-imm-live-stale', chat: chatLiveImm }
  );
  assert.equal(lateDrop.ok, false);
  assert.equal(lateDrop.stale, true);
  assert.equal(lateDrop.dropped, true);
});
