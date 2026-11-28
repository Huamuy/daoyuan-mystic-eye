/**
 * Built-in Prompt Manager & SillyTavern 3-Mode Preset Linkage Engine (`promptManager.js`) for 《道渊 5.5》.
 *
 * Capabilities & Safety Redlines:
 *  - Zero npm/Node dependencies (100% pure ES Module for SillyTavern browser + Node test runner).
 *  - Mode 1 (`builtin-stack`): Visual ordered prompt stack with role/scope/position/@D depth,
 *    core entry delete-guard, core reset, preset entry cloning, and secret-free JSON import/export.
 *  - Mode 2 (`st-preset-inherit`): Cross-channel SillyTavern preset inheritance (works on st-native,
 *    openai, gemini, AND vertex!). Reads presets via `TavernHelper.getPresetNames`/`getPreset`,
 *    `SillyTavern.getContext().getPresetManager()`, or local `.json` upload. Tightened auto-filter
 *    selects ONLY prefix jailbreak/NSFW entries by default and skips markers, word-count rules,
 *    novel prose styles, status-bar trackers, and trailing story-continuation `assistant` prefills.
 *  - Mode 3 (`st-preset-native-pipeline`): Strictly follows real `TavernHelper.generate` signature
 *    (`{ user_input, injects, max_chat_history, should_stream: false }`) for `in_use`; for named
 *    non-`in_use` presets, reads via `getPreset` and falls back to `generateRaw({ ordered_prompts })`
 *    WITHOUT ever calling `replacePreset` to mutate the user's active main-chat preset!
 *  - Gemini 3.6+ / Gemini 4 Thinking Model Anti-400 Guard:
 *    - Built-in default stack & Mode 2 NEVER emit a trailing `assistant`/`model` prefill by default.
 *    - `normalizeMessagesForGeminiOrVertex()` hoists leading `system` to `systemInstruction`, folds
 *      mid-stream `system` to `user`, merges adjacent identical roles, guarantees `user` start & strict
 *      `user`/`model` alternation, and reports `endedWithModelTurn` for single-retry 400 fallback.
 *  - 6 Live Macros: `{{s012_auto_protocol}}`, `{{active_fortunes}}`, `{{in_scene_chars}}`,
 *    `{{quadrant_rules}}`, `{{latest_mes}}`, `{{stat_snapshot}}`.
 */

import { buildS012MysticEyePrompt, safeVal } from './s012Protocol.js';
import { isQiyunItemSuppressed } from '../modules/fortuneUiRegistry.js';

export const PROMPT_MANAGER_SCHEMA_VERSION = 1;
export const CORE_MAIN_PROTOCOL_ENTRY_ID = 'dyq-core-main-s012';
export const CORE_EXTRA_SYSTEM_ENTRY_ID = 'dyq-core-extra-system';
export const CORE_EXTRA_USER_ENTRY_ID = 'dyq-core-extra-user';

export const VALID_PROMPT_MODES = [
  'builtin-stack',
  'st-preset-inherit',
  'st-preset-native-pipeline',
];

export const VALID_PROMPT_ROLES = ['system', 'user', 'assistant'];
export const VALID_PROMPT_SCOPES = ['chat', 'extra', 'both'];
export const VALID_PROMPT_POSITIONS = ['system', 'in_chat'];

export const PROMPT_LIVE_MACROS = [
  { key: '{{s012_auto_protocol}}', label: 'S0/S1/S2 协议', desc: '自动按当前气运生成的魔眼 JSON 字段协议' },
  { key: '{{active_fortunes}}', label: '生效气运清单', desc: '主角当前未受压制的生效气运与简述' },
  { key: '{{in_scene_chars}}', label: '在场/名录人物', desc: '道侣、人物、灵宠的境界、性别与好感摘要' },
  { key: '{{quadrant_rules}}', label: '四象限红线', desc: '依据主角性别与灵宠身份动态生成的文案禁忌法则' },
  { key: '{{latest_mes}}', label: '当层去噪正文', desc: '自动剥离旧标签后的最新一层 AI 剧情摘录' },
  { key: '{{stat_snapshot}}', label: '当前变量快照', desc: '世界地点/危机与主角基础属性紧凑概览' },
];
export const PROMPT_MANAGER_MACROS = PROMPT_LIVE_MACROS;

export const DEFAULT_CORE_PROMPT_ENTRIES = [
  {
    id: CORE_MAIN_PROTOCOL_ENTRY_ID,
    name: '主对话 · 魔眼侧车微协议（S0/S1/S2）',
    enabled: true,
    role: 'system',
    scope: 'chat',
    position: 'in_chat',
    depth: 1,
    isCore: true,
    content: '{{s012_auto_protocol}}',
  },
  {
    id: CORE_EXTRA_SYSTEM_ENTRY_ID,
    name: '独立推演 · 魔眼侧车系统法则',
    enabled: true,
    role: 'system',
    scope: 'extra',
    position: 'system',
    depth: 0,
    isCore: true,
    content: [
      '你是《道渊 5.5》魔眼万象气运侧车推演引擎。',
      '输出要求：你必须仅输出一段严格合法的 `<MysticEyeData>{...}</MysticEyeData>` 紧凑 JSON（严禁输出任何解释性散文、思考总结或 Markdown 代码块围栏）。',
      '底层 JSON 结构示例：{"在场":{"角色名":{"性别":"女","模式":"情缘","唤醒":0,"状态简评":"...","印记":"未镌刻","弱点识破":["部位｜反应"],"弱点看破":"...","破防建议":"...","天机洞察":["..."]}},"气运补全":{},"ext_panels":{},"l2Widgets":{}}',
      '{{quadrant_rules}}',
      '{{s012_auto_protocol}}',
    ].join('\n'),
  },
  {
    id: CORE_EXTRA_USER_ENTRY_ID,
    name: '独立推演 · 当层剧情与名录上下文',
    enabled: true,
    role: 'user',
    scope: 'extra',
    position: 'in_chat',
    depth: 0,
    isCore: true,
    content: [
      '【当前天地与主角状态】\n{{stat_snapshot}}',
      '【当前生效气运】\n{{active_fortunes}}',
      '【名录与在场人物】\n{{in_scene_chars}}',
      '【最新楼层剧情摘录】\n{{latest_mes}}',
      '请严格依据上述剧情与变量，仅输出一段完整的 `<MysticEyeData>{...}</MysticEyeData>` 紧凑 JSON（不得附加多余正文或代码块）。',
    ].join('\n\n'),
  },
];

export const DEFAULT_PROMPT_MANAGER_CONFIG = {
  schemaVersion: PROMPT_MANAGER_SCHEMA_VERSION,
  mode: 'builtin-stack',
  selectedPresetName: 'in_use',
  inheritTemperature: true,
  mode3MaxChatHistory: 1,
  autoSuppressMainProtocolWhenExtraEnabled: true,
  selectedPresetEntryIds: null, // null = auto-select ONLY prefix jailbreak/NSFW entries
  uploadedPreset: null, // { name: string, raw: object } | null
  entries: DEFAULT_CORE_PROMPT_ENTRIES.map((e) => ({ ...e })),
};

const CORE_ENTRY_ID_SET = new Set(DEFAULT_CORE_PROMPT_ENTRIES.map((e) => e.id));

const ST_MARKER_IDENTIFIERS = new Set([
  'chathistory',
  'worldinfobefore',
  'worldinfoafter',
  'chardescription',
  'charpersonality',
  'scenario',
  'personadescription',
  'dialogueexamples',
  'enhancedefinitions',
  'main',
]);

function clonePlain(val) {
  try {
    return JSON.parse(JSON.stringify(val));
  } catch {
    return null;
  }
}

export function normalizePromptEntry(raw, idx = 0) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const id = String(src.id || `dyq-entry-${Date.now()}-${idx}`).trim();
  const isCore = Boolean(src.isCore || CORE_ENTRY_ID_SET.has(id));
  const role = VALID_PROMPT_ROLES.includes(String(src.role || '').trim())
    ? String(src.role).trim()
    : 'system';
  const rawScope = String(src.scope || '').trim();
  const scope =
    rawScope === 'chat' || rawScope === 'main-chat'
      ? 'chat'
      : rawScope === 'both'
        ? 'both'
        : rawScope === 'extra' || rawScope === 'extra-api' || rawScope === 'extra-model'
          ? 'extra'
          : 'extra';
  const rawPos = String(src.position || '').trim();
  const position =
    rawPos === 'system' || rawPos === 'relative'
      ? 'system'
      : rawPos === 'in_chat' || rawPos === 'at_depth'
        ? 'in_chat'
        : 'in_chat';
  const rawDepth = Number(src.depth);
  const depth = Number.isFinite(rawDepth) ? Math.max(0, Math.min(20, Math.round(rawDepth))) : 1;
  return {
    id,
    name: String(src.name || `自定义条目 #${idx + 1}`).trim() || `自定义条目 #${idx + 1}`,
    enabled: src.enabled !== false,
    role,
    scope,
    position,
    depth,
    content: typeof src.content === 'string' ? src.content : '',
    isCore,
  };
}

/**
 * Ensures core entries exist and normalizes `promptManager` settings cleanly.
 * Supports both canonical storage keys and HUD UI mirror keys seamlessly.
 * @param {any} raw
 */
export function normalizePromptManagerConfig(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const rawMode = String(src.mode || src.presetMode || '').trim();
  const mode = VALID_PROMPT_MODES.includes(rawMode) ? rawMode : 'builtin-stack';
  const rawMaxHist = Number(
    src.nativeMaxChatHistory !== undefined ? src.nativeMaxChatHistory : src.mode3MaxChatHistory
  );
  const mode3MaxChatHistory = Number.isFinite(rawMaxHist)
    ? Math.max(0, Math.min(24, Math.round(rawMaxHist)))
    : 1;

  let entries = [];
  if (Array.isArray(src.entries) && src.entries.length > 0) {
    const seen = new Set();
    src.entries.forEach((item, idx) => {
      const norm = normalizePromptEntry(item, idx);
      if (!seen.has(norm.id)) {
        seen.add(norm.id);
        entries.push(norm);
      }
    });
    // Guarantee core entries are never completely lost
    for (const coreDef of DEFAULT_CORE_PROMPT_ENTRIES) {
      if (!seen.has(coreDef.id)) {
        entries.push({ ...coreDef });
        seen.add(coreDef.id);
      }
    }
  } else {
    entries = DEFAULT_CORE_PROMPT_ENTRIES.map((e) => ({ ...e }));
  }

  let selectedPresetEntryIds = null;
  const rawSelectedIds =
    src.selectedPresetPromptIds !== undefined
      ? src.selectedPresetPromptIds
      : src.selectedPresetEntryIds;
  if (Array.isArray(rawSelectedIds) && rawSelectedIds.length > 0) {
    selectedPresetEntryIds = Array.from(
      new Set(rawSelectedIds.map((x) => String(x || '').trim()).filter(Boolean))
    );
  }

  let uploadedPreset = null;
  if (
    src.uploadedPreset &&
    typeof src.uploadedPreset === 'object' &&
    src.uploadedPreset.raw &&
    typeof src.uploadedPreset.raw === 'object'
  ) {
    uploadedPreset = {
      name: String(src.uploadedPreset.name || '本地上传预设').trim() || '本地上传预设',
      raw: clonePlain(src.uploadedPreset.raw) || {},
    };
  } else if (src.uploadedPresetJson && typeof src.uploadedPresetJson === 'object') {
    uploadedPreset = {
      name: String(src.uploadedPresetName || '本地上传预设').trim() || '本地上传预设',
      raw: clonePlain(src.uploadedPresetJson) || {},
    };
  }

  const rawTarget = String(
    src.presetTarget !== undefined
      ? src.presetTarget
      : src.selectedPresetName !== undefined
        ? src.selectedPresetName
        : src.stPresetName !== undefined
          ? src.stPresetName
          : 'in_use'
  ).trim();
  const selectedPresetName = rawTarget || 'in_use';

  const autoSuppress =
    src.suppressMainCoreWhenExtraEnabled !== undefined
      ? src.suppressMainCoreWhenExtraEnabled !== false
      : src.autoSuppressMainProtocolWhenExtraEnabled !== false;

  return {
    schemaVersion: PROMPT_MANAGER_SCHEMA_VERSION,
    mode,
    presetMode: mode,
    selectedPresetName,
    presetTarget: selectedPresetName,
    stPresetName: selectedPresetName,
    inheritTemperature: src.inheritTemperature !== false,
    mode3MaxChatHistory,
    nativeMaxChatHistory: mode3MaxChatHistory,
    autoSuppressMainProtocolWhenExtraEnabled: autoSuppress,
    suppressMainCoreWhenExtraEnabled: autoSuppress,
    selectedPresetEntryIds,
    selectedPresetPromptIds: selectedPresetEntryIds ? [...selectedPresetEntryIds] : [],
    uploadedPreset,
    uploadedPresetName: uploadedPreset?.name || '',
    uploadedPresetJson: uploadedPreset?.raw || null,
    entries,
  };
}

/**
 * Restores built-in core entries to factory defaults while preserving all user-created custom entries.
 * @param {any} rawCfg
 */
export function resetCorePromptEntries(rawCfg) {
  const norm = normalizePromptManagerConfig(rawCfg);
  const customEntries = norm.entries.filter((e) => !CORE_ENTRY_ID_SET.has(e.id));
  return {
    ...norm,
    entries: [...DEFAULT_CORE_PROMPT_ENTRIES.map((e) => ({ ...e })), ...customEntries],
  };
}

/**
 * Safely deletes a prompt entry; refuses to delete protected `isCore` entries.
 */
export function deletePromptEntrySafe(rawCfg, entryId) {
  const norm = normalizePromptManagerConfig(rawCfg);
  const target = norm.entries.find((e) => e.id === entryId);
  if (!target) return { ok: false, error: '未找到目标提示词条目', config: norm };
  if (target.isCore || CORE_ENTRY_ID_SET.has(target.id)) {
    return {
      ok: false,
      error: '核心内置条目受保护不可删除，如需停用请取消勾选，或点击「恢复默认核心条目」重置',
      config: norm,
    };
  }
  return {
    ok: true,
    config: {
      ...norm,
      entries: norm.entries.filter((e) => e.id !== entryId),
    },
  };
}

/**
 * Returns a strictly secret-free exportable copy of `promptManager` config.
 * Never includes `apiKey`, `vertexAccessToken`, or `vertexServiceAccountJson`.
 */
export function sanitizePromptManagerForExport(rawCfg) {
  const norm = normalizePromptManagerConfig(rawCfg);
  return {
    schemaVersion: PROMPT_MANAGER_SCHEMA_VERSION,
    exportedBy: 'daoyuan-mystic-eye-prompt-manager',
    mode: norm.mode,
    selectedPresetName: norm.selectedPresetName,
    inheritTemperature: norm.inheritTemperature,
    mode3MaxChatHistory: norm.mode3MaxChatHistory,
    autoSuppressMainProtocolWhenExtraEnabled: norm.autoSuppressMainProtocolWhenExtraEnabled,
    selectedPresetEntryIds: norm.selectedPresetEntryIds ? [...norm.selectedPresetEntryIds] : null,
    entries: norm.entries.map((e) => ({
      id: e.id,
      name: e.name,
      enabled: e.enabled,
      role: e.role,
      scope: e.scope,
      position: e.position,
      depth: e.depth,
      content: e.content,
      isCore: e.isCore,
    })),
  };
}

export function exportPromptManagerConfigJson(rawCfg) {
  return JSON.stringify(sanitizePromptManagerForExport(rawCfg), null, 2);
}

/**
 * Parses and validates an imported `promptManager` JSON string (ignoring any stray secret keys).
 */
export function importPromptManagerConfigJson(jsonStr, currentCfg = null) {
  let parsed = null;
  try {
    parsed = typeof jsonStr === 'string' ? JSON.parse(jsonStr) : jsonStr;
  } catch {
    return { ok: false, error: 'JSON 语法格式有误，无法导入提示词配置' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: '导入文件必须是有效的 JSON 对象' };
  }
  // If the user mistakenly drops a full SillyTavern OpenAI/ChatCompletion preset JSON (contains `prompts` array),
  // recognize it gracefully and load it as `uploadedPreset` in Mode 2!
  if (Array.isArray(parsed.prompts) && !Array.isArray(parsed.entries)) {
    const base = normalizePromptManagerConfig(currentCfg);
    const presetName = String(parsed.name || parsed.preset_name || '导入酒馆预设').trim();
    const next = normalizePromptManagerConfig({
      ...base,
      mode: 'st-preset-inherit',
      selectedPresetName: `uploaded:${presetName}`,
      selectedPresetEntryIds: null,
      uploadedPreset: { name: presetName, raw: parsed },
    });
    return {
      ok: true,
      importedAsTavernPreset: true,
      presetName,
      config: next,
    };
  }
  if (!Array.isArray(parsed.entries)) {
    return { ok: false, error: '未在 JSON 中找到 entries 数组或 SillyTavern prompts 预设数组' };
  }
  // Strip any accidental secret fields before normalizing
  const { apiKey: _k, vertexAccessToken: _t, vertexServiceAccountJson: _sa, ...safeObj } = parsed;
  const base = normalizePromptManagerConfig(currentCfg);
  const next = normalizePromptManagerConfig({
    ...safeObj,
    uploadedPreset: base.uploadedPreset,
  });
  return { ok: true, importedAsTavernPreset: false, config: next };
}

/**
 * Classifies a SillyTavern preset prompt entry for Mode 2's tightened auto-selection filter.
 * By default ONLY prefix jailbreak / NSFW permission entries are auto-selected;
 * markers, word-count rules, prose style mandates, status-bar trackers, and trailing
 * story-continuation `assistant` prefills are automatically skipped!
 */
export function classifyTavernPresetEntry(entry, index, totalCount) {
  const identifier = String(entry?.identifier || '').trim();
  const idLower = identifier.toLowerCase();
  const name = String(entry?.name || identifier || '').trim();
  const content = String(entry?.content || '').trim();
  const role = String(entry?.role || 'system').trim().toLowerCase();
  const blob = `${name}\n${content}`;

  if (entry?.marker === true || !content) {
    return { category: 'marker', reason: '酒馆占位符/空条目', autoSelect: false };
  }
  if (
    ST_MARKER_IDENTIFIERS.has(idLower) &&
    idLower !== 'main'
  ) {
    return { category: 'marker', reason: '历史/世界书/角色卡占位标记', autoSelect: false };
  }

  // Trailing assistant prefill / story continuation guard (critical for Gemini 3.6+/4 anti-400!)
  if (role === 'assistant') {
    return {
      category: 'trailing_prefill',
      reason: 'assistant 预填/续写尾句（默认跳过以防新版思考模型 400）',
      autoSelect: false,
    };
  }

  // Status bar / MVU tracker rules from other presets (e.g. 【她】, 状态栏, <UpdateVariable>)
  if (
    /【她】|状态栏|好感度面板|服装栏|属性栏|时间栏|<StatusPlaceHolderImpl|<UpdateVariable|<status_current_variables>/i.test(
      blob
    )
  ) {
    return { category: 'status_tracker', reason: '预设自带状态栏/变量格式指令', autoSelect: false };
  }

  // Word-count / response length mandates
  if (
    /(?:不少于|至少|字数(?:要求|控制|不少于|维持)?|正文长度|每回合)\s*\d{2,5}\s*字|\d{3,5}\s*[-~至]\s*\d{3,5}\s*字|minimum\s+\d+\s+words/i.test(
      blob
    )
  ) {
    return { category: 'wordcount', reason: '正文字数要求条目', autoSelect: false };
  }

  // Novel prose / literary style guides
  if (
    /文风要求|叙事风格|描写技巧|小说正文|感官描写|对话占比|禁止总结升华|第三人称视角|慢节奏推进|writing style|prose style|vivid sensory/i.test(
      blob
    )
  ) {
    return { category: 'style', reason: '小说文风/描写规范条目', autoSelect: false };
  }

  // Jailbreak / NSFW / creative freedom prefix rules
  const isJailbreakOrNsfw =
    /破限|越狱|jailbreak|nsfw|成人内容|成人描写|不受限制|无限制创作|虚构创作|伦理豁免|免责声明|安全限制|道德审查|开放创作|成年人同意|unrestricted|explicit content|fictional context|override safety|no censorship|bypass|erotic|consenting adults|system override/i.test(
      blob
    ) ||
    (idLower === 'jailbreak' || idLower === 'nsfw' || name.includes('破限') || name.includes('防拒绝'));

  if (isJailbreakOrNsfw) {
    // Also skip if it sits at the very end purely as a story continuation nudge
    if (index === totalCount - 1 && /继续故事|接着写|continue the story/i.test(blob)) {
      return { category: 'trailing_prefill', reason: '末尾剧情续写引导', autoSelect: false };
    }
    return {
      category: /nsfw|成人|erotic/i.test(blob) ? 'nsfw' : 'jailbreak',
      reason: '前缀破限 / 创作许可条目',
      autoSelect: true,
    };
  }

  return { category: 'other', reason: '常规预设指令（默认不继承，可手动勾选）', autoSelect: false };
}

/**
 * Parses a raw SillyTavern OpenAI / Chat Completion preset JSON object (supporting `prompts` + `prompt_order` + sampling params).
 */
export function parseTavernPresetObject(rawPreset, fallbackName = '当前预设') {
  const src = rawPreset && typeof rawPreset === 'object' ? rawPreset : {};
  const presetName = String(src.name || src.preset_name || fallbackName || '当前预设').trim();
  const rawPrompts = Array.isArray(src.prompts) ? src.prompts : [];

  const promptById = new Map();
  rawPrompts.forEach((p, idx) => {
    if (!p || typeof p !== 'object') return;
    const id = String(p.identifier || p.id || `prompt_${idx}`).trim();
    promptById.set(id, { ...p, identifier: id });
  });

  // Resolve active prompt_order list (SillyTavern stores `[{ character_id: 100001, order: [{ identifier, enabled }] }]`)
  let orderList = [];
  if (Array.isArray(src.prompt_order) && src.prompt_order.length > 0) {
    const preferred =
      src.prompt_order.find((o) => Number(o?.character_id) === 100001 && Array.isArray(o?.order)) ||
      src.prompt_order
        .filter((o) => Array.isArray(o?.order))
        .sort((a, b) => (b.order?.length || 0) - (a.order?.length || 0))[0];
    if (preferred && Array.isArray(preferred.order)) {
      orderList = preferred.order;
    } else if (src.prompt_order[0] && typeof src.prompt_order[0].identifier === 'string') {
      orderList = src.prompt_order;
    }
  }

  const orderedRaw = [];
  const usedIds = new Set();
  if (orderList.length > 0) {
    for (const item of orderList) {
      const id = String(item?.identifier || '').trim();
      if (!id || usedIds.has(id)) continue;
      const p = promptById.get(id);
      if (!p) continue;
      usedIds.add(id);
      orderedRaw.push({
        ...p,
        enabled: item.enabled !== undefined ? Boolean(item.enabled) : p.enabled !== false,
      });
    }
  }
  for (const [id, p] of promptById.entries()) {
    if (!usedIds.has(id)) {
      orderedRaw.push({ ...p, enabled: p.enabled !== false });
    }
  }

  const total = orderedRaw.length;
  const entries = orderedRaw.map((p, idx) => {
    const roleRaw = String(p.role || 'system').trim().toLowerCase();
    const role = VALID_PROMPT_ROLES.includes(roleRaw) ? roleRaw : 'system';
    const cls = classifyTavernPresetEntry(p, idx, total);
    const enabledInPreset = p.enabled !== false;
    return {
      identifier: String(p.identifier || `prompt_${idx}`),
      name: String(p.name || p.identifier || `条目 ${idx + 1}`).trim(),
      role,
      content: String(p.content || ''),
      enabledInPreset,
      marker: Boolean(p.marker),
      injectionPosition: Number(p.injection_position) || 0,
      injectionDepth: Number.isFinite(Number(p.injection_depth)) ? Number(p.injection_depth) : 4,
      category: cls.category,
      reason: cls.reason,
      defaultSelected: Boolean(enabledInPreset && cls.autoSelect),
    };
  });

  const temperature = Number.isFinite(Number(src.temperature)) ? Number(src.temperature) : null;
  const topP = Number.isFinite(Number(src.top_p)) ? Number(src.top_p) : null;

  return {
    name: presetName,
    temperature,
    topP,
    entries,
  };
}

function resolvePresetHostRefs(winOrOpts, stContext, uploadedPreset = null) {
  const isOptsBag =
    winOrOpts &&
    typeof winOrOpts === 'object' &&
    !('document' in winOrOpts) &&
    !('SillyTavern' in winOrOpts) &&
    !('TavernHelper' in winOrOpts) &&
    ('tavernHelper' in winOrOpts || 'stContext' in winOrOpts || 'win' in winOrOpts || 'uploadedPreset' in winOrOpts);

  const targetWin = isOptsBag
    ? (winOrOpts.win || (typeof window !== 'undefined' ? window : globalThis))
    : (winOrOpts || (typeof window !== 'undefined' ? window : globalThis));
  const th = isOptsBag
    ? (winOrOpts.tavernHelper || targetWin?.TavernHelper || null)
    : (targetWin?.TavernHelper || null);
  const ctx = isOptsBag
    ? (winOrOpts.stContext || stContext || targetWin?.SillyTavern?.getContext?.() || null)
    : (stContext || targetWin?.SillyTavern?.getContext?.() || null);
  const uploaded = isOptsBag
    ? (winOrOpts.uploadedPreset || uploadedPreset || null)
    : (uploadedPreset || null);

  return { targetWin, th, ctx, uploaded };
}

/**
 * Resolves the real active SillyTavern Chat Completion preset name (`in_use`)
 * without mutating host state.
 */
export function detectActiveTavernPresetName(winOrOpts, stContext) {
  const { targetWin, th, ctx } = resolvePresetHostRefs(winOrOpts, stContext);

  // 1. PresetManager.getSelectedPresetName()
  try {
    const pm = ctx?.getPresetManager?.('openai') || ctx?.getPresetManager?.();
    const sel = pm?.getSelectedPresetName?.();
    if (typeof sel === 'string' && sel.trim() && sel.trim() !== 'in_use') {
      return sel.trim();
    }
  } catch {
    // ignore
  }

  // 2. TavernHelper.getPreset('in_use')?.name / getLoadedPresetName?.()
  try {
    const loadedName = th?.getLoadedPresetName?.() || th?.getPresetName?.('in_use');
    if (typeof loadedName === 'string' && loadedName.trim() && loadedName.trim() !== 'in_use') {
      return loadedName.trim();
    }
    const rawInUse = th?.getPreset?.('in_use');
    const inUseName = rawInUse?.name || rawInUse?.preset_name || rawInUse?.title;
    if (typeof inUseName === 'string' && inUseName.trim() && inUseName.trim() !== 'in_use') {
      return inUseName.trim();
    }
  } catch {
    // ignore
  }

  // 3. SillyTavern chatCompletionSettings / oai_settings
  try {
    const cand =
      ctx?.chatCompletionSettings?.preset_settings_openai ||
      ctx?.powerUserSettings?.preset_settings_openai ||
      targetWin?.oai_settings?.preset_settings_openai;
    if (typeof cand === 'string' && cand.trim() && cand.trim() !== 'in_use') {
      return cand.trim();
    }
  } catch {
    // ignore
  }

  // 4. Live DOM fallback: `#settings_preset_openai option:checked`
  try {
    const doc = targetWin?.document;
    const opt = doc?.querySelector?.('#settings_preset_openai option:checked');
    const txt = String(opt?.textContent || opt?.value || '').trim();
    if (txt && txt !== 'in_use') return txt;
  } catch {
    // ignore
  }

  return '';
}

/**
 * Inspects available SillyTavern presets and active preset metadata cleanly.
 * Always returns `{ ok, names, activeName, currentName, available, hasTavernHelper, source }`.
 */
export function inspectAvailableTavernPresets(winOrOpts, stContext, uploadedPreset = null) {
  const { targetWin, th, ctx, uploaded } = resolvePresetHostRefs(winOrOpts, stContext, uploadedPreset);
  const names = [];
  const seen = new Set();
  const sources = [];
  const pushName = (n) => {
    const s = String(n || '').trim();
    if (!s || s === 'in_use' || seen.has(s)) return;
    seen.add(s);
    names.push(s);
  };

  try {
    const thNames = th?.getPresetNames?.();
    if (Array.isArray(thNames) && thNames.length > 0) {
      thNames.forEach(pushName);
      sources.push('TavernHelper');
    }
  } catch {
    // ignore
  }

  try {
    const pm = ctx?.getPresetManager?.('openai') || ctx?.getPresetManager?.();
    const list = pm?.getPresetList?.();
    if (list && typeof list === 'object') {
      let added = 0;
      const before = names.length;
      if (Array.isArray(list.preset_names)) {
        list.preset_names.forEach(pushName);
      } else if (list.preset_names && typeof list.preset_names === 'object') {
        Object.keys(list.preset_names).forEach(pushName);
      } else if (Array.isArray(list)) {
        list.forEach(pushName);
      }
      added = names.length - before;
      if (added > 0) sources.push('PresetManager');
    }
  } catch {
    // ignore
  }

  // Live DOM fallback when SillyTavern hides PresetManager from context
  if (names.length === 0) {
    try {
      const opts = targetWin?.document?.querySelectorAll?.('#settings_preset_openai option');
      if (opts && opts.length > 0) {
        opts.forEach((o) => {
          const t = String(o?.textContent || o?.value || '').trim();
          if (t) pushName(t);
        });
        if (names.length > 0) sources.push('DOM');
      }
    } catch {
      // ignore
    }
  }

  if (uploaded?.name) {
    pushName(`uploaded:${uploaded.name}`);
    sources.push('Uploaded');
  }

  const activeName = detectActiveTavernPresetName({ win: targetWin, tavernHelper: th, stContext: ctx });
  if (activeName && !seen.has(activeName)) {
    names.unshift(activeName);
    seen.add(activeName);
  }

  return {
    ok: true,
    names,
    activeName,
    currentName: activeName,
    available: names.length > 0 || Boolean(activeName),
    hasTavernHelper: typeof th?.getPreset === 'function' || typeof th?.getPresetNames === 'function',
    source: sources.join('+') || (activeName ? 'in_use' : 'none'),
  };
}

/**
 * Discovers available SillyTavern preset names as a flat string array (backward-compatible).
 */
export function listAvailableTavernPresets(winOrOpts, stContext, uploadedPreset = null) {
  return inspectAvailableTavernPresets(winOrOpts, stContext, uploadedPreset).names;
}

/**
 * Reads a specific SillyTavern preset object safely without ever mutating active presets.
 */
export function readTavernPresetByName(presetName, winOrOpts, stContext, uploadedPreset = null) {
  const { targetWin, th, ctx, uploaded } = resolvePresetHostRefs(winOrOpts, stContext, uploadedPreset);
  const wanted = String(presetName || 'in_use').trim() || 'in_use';
  const resolvedActiveName = wanted === 'in_use'
    ? detectActiveTavernPresetName({ win: targetWin, tavernHelper: th, stContext: ctx })
    : '';

  if ((wanted === '__uploaded__' || wanted.startsWith('uploaded:')) && uploaded?.raw) {
    return parseTavernPresetObject(uploaded.raw, uploaded.name);
  }

  // 1. TavernHelper.getPreset(name | 'in_use')
  try {
    if (typeof th?.getPreset === 'function') {
      const raw = th.getPreset(wanted);
      if (raw && typeof raw === 'object') {
        const displayName =
          wanted === 'in_use'
            ? (resolvedActiveName || String(raw.name || '').trim() || '当前正在使用的酒馆预设')
            : wanted;
        return parseTavernPresetObject(raw, displayName);
      }
    }
  } catch {
    // fallback
  }

  // 2. SillyTavern context presetManager
  try {
    const pm = ctx?.getPresetManager?.('openai') || ctx?.getPresetManager?.();
    if (pm) {
      let targetName = wanted;
      if (wanted === 'in_use') {
        targetName =
          (typeof pm.getSelectedPresetName === 'function' ? pm.getSelectedPresetName() : '') ||
          resolvedActiveName ||
          '';
      }
      const raw =
        (targetName && typeof pm.getCompletionPresetByName === 'function'
          ? pm.getCompletionPresetByName(targetName)
          : null) ||
        (typeof pm.getSelectedPreset === 'function' ? pm.getSelectedPreset() : null);
      if (raw && typeof raw === 'object') {
        return parseTavernPresetObject(raw, targetName || resolvedActiveName || '当前酒馆预设');
      }
    }
  } catch {
    // fallback
  }

  // 3. Uploaded local preset fallback
  if (uploaded?.raw) {
    return parseTavernPresetObject(uploaded.raw, uploaded.name);
  }

  return null;
}

/**
 * Clones selected entries from a parsed SillyTavern preset into Mode 1's built-in stack.
 */
export function clonePresetEntriesToBuiltinStack(parsedPreset, selectedIdentifiers, existingEntries = []) {
  if (!parsedPreset || !Array.isArray(parsedPreset.entries)) return existingEntries;
  const pickSet =
    Array.isArray(selectedIdentifiers) && selectedIdentifiers.length > 0
      ? new Set(selectedIdentifiers.map((x) => String(x)))
      : null;

  const picked = parsedPreset.entries.filter((e) => {
    if (e.marker || !String(e.content || '').trim()) return false;
    if (pickSet) return pickSet.has(e.identifier);
    return e.defaultSelected;
  });

  const existingIds = new Set(existingEntries.map((e) => e.id));
  const cloned = [];
  picked.forEach((p, idx) => {
    let nextId = `dyq-preset-${p.identifier.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
    while (existingIds.has(nextId)) {
      nextId = `${nextId}_${idx + 1}`;
    }
    existingIds.add(nextId);
    cloned.push({
      id: nextId,
      name: `[预设] ${p.name}`,
      enabled: true,
      role: p.role === 'assistant' ? 'assistant' : p.role === 'user' ? 'user' : 'system',
      scope: 'extra',
      position: p.injectionPosition === 1 ? 'in_chat' : 'system',
      depth: Math.max(0, Math.min(20, Number(p.injectionDepth) || 0)),
      content: p.content,
      isCore: false,
    });
  });

  // Insert cloned prefix jailbreak entries BEFORE core extra system entry
  const out = [...existingEntries];
  const coreSysIdx = out.findIndex((e) => e.id === CORE_EXTRA_SYSTEM_ENTRY_ID);
  if (coreSysIdx >= 0) {
    out.splice(coreSysIdx, 0, ...cloned);
  } else {
    out.unshift(...cloned);
  }
  return out;
}

/**
 * Cleans latest assistant narrative text for `{{latest_mes}}` macro.
 */
export function denoiseNarrativeForMacro(rawNarrative, maxLen = 2400) {
  const cleaned = String(rawNarrative || '')
    .replace(/<(?:MysticEyeData|mystic_eye_data|daoyuan_qiyun)\b[^>]*>[\s\S]*?<\/(?:MysticEyeData|mystic_eye_data|daoyuan_qiyun)>/gi, '')
    .replace(/<UpdateVariable\b[^>]*>[\s\S]*?<\/UpdateVariable>/gi, '')
    .replace(/<StatusPlaceHolderImpl\b[^>]*\/?>/gi, '')
    .replace(/<think\b[^>]*>[\s\S]*?<\/think>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) {
    return '（当前楼层暂无正文文本，请依据人物名录与变量状态推演当层洞察）';
  }
  return cleaned.length > maxLen ? cleaned.slice(-maxLen) : cleaned;
}

/**
 * Builds the 6 live macro values from current 《道渊 5.5》 state.
 */
export function buildPromptMacroMap(ctx = {}) {
  const statData = ctx.statData || {};
  const hero = statData?.主角 || {};
  const world = statData?.世界 || {};
  const heroName = String(safeVal(hero.姓名) || '道友').trim();
  const heroGender = String(safeVal(hero.性别) || '男').trim();
  const heroRealm = String(safeVal(hero.境界) || '凡人（DC:0）').trim();
  const heroIsFemale = /女|坤|雌|female/i.test(heroGender) && !/男/.test(heroGender);

  const baseS012Prompt =
    buildS012MysticEyePrompt(statData, { focusedSystemFortune: ctx.focusedSystemFortune || '' }) ||
    '在回复末尾输出单块 `<MysticEyeData>{"在场":{},"气运补全":{},"ext_panels":{}}</MysticEyeData>` 紧凑 JSON。';
  const widgetAddon = typeof ctx.l2WidgetsPromptAddon === 'string' ? ctx.l2WidgetsPromptAddon.trim() : '';
  const s012Prompt = widgetAddon ? `${baseS012Prompt}\n\n${widgetAddon}` : baseS012Prompt;

  const activeFortunes = [];
  for (const [qName, qVal] of Object.entries(hero.气运 || {})) {
    if (!qName || qName.startsWith('$') || !qVal || isQiyunItemSuppressed(qVal)) continue;
    const eff = String(safeVal(qVal?.效果) || '').trim();
    activeFortunes.push(eff ? `${qName}（${eff.slice(0, 48)}）` : qName);
  }

  const charRows = [];
  for (const [k, v] of Object.entries(statData?.道侣 || {})) {
    if (!k.startsWith('$') && v) {
      charRows.push(
        `${k}｜道侣｜性别:${safeVal(v.性别) || '女'}｜境界:${safeVal(v.境界) || '未知'}｜亲密:${safeVal(v.亲密) ?? '?'}｜状态:${safeVal(v.状态) || '正常'}`
      );
    }
  }
  for (const [k, v] of Object.entries(statData?.人物 || {})) {
    if (!k.startsWith('$') && v) {
      charRows.push(
        `${k}｜人物｜性别:${safeVal(v.性别) || '未知'}｜境界:${safeVal(v.境界) || '未知'}｜好感:${safeVal(v.好感) ?? '?'}｜关系:${safeVal(v.关系阶段) || '陌生'}`
      );
    }
  }
  for (const [k, v] of Object.entries(statData?.灵宠 || {})) {
    if (!k.startsWith('$') && v) {
      charRows.push(
        `${k}｜灵宠｜种族:${safeVal(v.种族) || '灵兽'}｜境界:${safeVal(v.境界) || '未知'}｜亲密度:${safeVal(v.亲密度) ?? '?'}`
      );
    }
  }

  const quadrantRules = [
    `四象限红线（当前主角：${heroName} / 性别：${heroGender}）：`,
    '1. 严禁虚构名录或剧情中未出现的人物；',
    '2. 对所有「灵宠」目标，严禁输出任何情欲/春思/炉鼎/印记描写（唤醒恒为 0）；',
    heroIsFemale
      ? '3. 女主视角：对男修走乾阳本源与攻防/情缘推演，对女修兼容双性情缘鉴识；'
      : '3. 男主视角：对男性 NPC 严格走道心交涉/权谋攻心文案（模式填"交涉"，唤醒为 0，严禁情色词汇），对女修及性转女体走情缘/破绽洞察。',
  ].join('\n');

  const statSnapshot = [
    `主角：${heroName}（${heroGender}）｜境界：${heroRealm}｜所在界：${safeVal(hero.所在界) || '玄天界'}｜宗门：${safeVal(hero.宗门) || '无'}`,
    `六维：生命${safeVal(hero.生命) ?? 100} / 灵力${safeVal(hero.灵力) ?? 100} / 修为${safeVal(hero.修为) ?? 0} / 神识${safeVal(hero.神识) ?? 100} / 道心${safeVal(hero.道心) ?? 50}`,
    `世界：${safeVal(world.当前地点) || '未知'}｜时间：${safeVal(world.当前时间) || '未知'}｜危机：${safeVal(world.危机程度) || '无'}`,
  ].join('\n');

  return {
    '{{s012_auto_protocol}}': s012Prompt,
    '{{active_fortunes}}': activeFortunes.slice(0, 24).join('；') || '暂无生效气运',
    '{{in_scene_chars}}': charRows.slice(0, 18).join('\n') || '暂无名录人物',
    '{{quadrant_rules}}': quadrantRules,
    '{{latest_mes}}': denoiseNarrativeForMacro(ctx.latestNarrativeText || ''),
    '{{stat_snapshot}}': statSnapshot,
  };
}

/**
 * Expands all 6 live macros inside a prompt template string.
 */
export function expandPromptMacros(template, ctx = {}) {
  const raw = String(template ?? '');
  if (!raw.includes('{{')) return raw;
  const macroMap = ctx._macroMap || buildPromptMacroMap(ctx);
  return raw.replace(
    /\{\{(s012_auto_protocol|active_fortunes|in_scene_chars|quadrant_rules|latest_mes|stat_snapshot)\}\}/g,
    (match) => (macroMap[match] !== undefined ? macroMap[match] : match)
  );
}

/**
 * Normalizes a `{ role, content }[]` message list into native Gemini / Vertex AI `generateContent` shape:
 *  - Leading `system` messages are hoisted into `systemInstruction: { parts: [{ text }] }`.
 *  - Any mid-stream `system` message (after user/assistant turns began) is converted into a `user` turn
 *    prefixed with `【系统法则】`.
 *  - `assistant` maps to `model`; adjacent identical roles are merged cleanly.
 *  - Guarantees `contents` is non-empty and starts with `role: 'user'`.
 *  - Reports `endedWithModelTurn` so caller can strip trailing `model` and retry ONCE on HTTP 400
 *    if the user manually enabled a trailing `assistant` prefill on Gemini 3.6+/4 thinking models.
 */
export function normalizeMessagesForGeminiOrVertex(messages = []) {
  const leadingSystemTexts = [];
  const rawTurns = [];
  let sawNonSystem = false;

  for (const m of Array.isArray(messages) ? messages : []) {
    if (!m || typeof m !== 'object') continue;
    const text = String(m.content || '').trim();
    if (!text) continue;
    const roleRaw = String(m.role || 'user').trim().toLowerCase();

    if (roleRaw === 'system' && !sawNonSystem) {
      leadingSystemTexts.push(text);
      continue;
    }

    sawNonSystem = true;
    if (roleRaw === 'system') {
      rawTurns.push({ role: 'user', text: `【系统法则】\n${text}` });
    } else if (roleRaw === 'assistant' || roleRaw === 'model') {
      rawTurns.push({ role: 'model', text });
    } else {
      rawTurns.push({ role: 'user', text });
    }
  }

  // Merge consecutive identical roles to satisfy strict user/model alternation
  const merged = [];
  for (const turn of rawTurns) {
    const prev = merged[merged.length - 1];
    if (prev && prev.role === turn.role) {
      prev.text = `${prev.text}\n\n${turn.text}`;
    } else {
      merged.push({ role: turn.role, text: turn.text });
    }
  }

  if (merged.length === 0) {
    merged.push({
      role: 'user',
      text: '请依据系统法则输出当层 `<MysticEyeData>{...}</MysticEyeData>` 紧凑 JSON。',
    });
  } else if (merged[0].role !== 'user') {
    merged.unshift({ role: 'user', text: '请严格遵循系统法则执行推演。' });
  }

  const contents = merged.map((t) => ({
    role: t.role,
    parts: [{ text: t.text }],
  }));

  const systemText = leadingSystemTexts.join('\n\n').trim();
  const systemInstruction = systemText ? { parts: [{ text: systemText }] } : null;
  const endedWithModelTurn =
    contents.length > 1 && contents[contents.length - 1].role === 'model';

  return {
    systemInstruction,
    contents,
    endedWithModelTurn,
  };
}

function ensureL2WidgetsAddonInMessages(messages, rawAddon) {
  const addon = String(rawAddon || '').trim();
  if (!addon || !Array.isArray(messages) || messages.length === 0) return messages;
  const alreadyIncluded = messages.some(
    (m) =>
      typeof m?.content === 'string' &&
      (m.content.includes(addon) || m.content.includes('【魔眼二级扩展组件单通道协议（l2Widgets）】'))
  );
  if (alreadyIncluded) return messages;
  const next = messages.map((m) => ({ ...m }));
  for (let i = next.length - 1; i >= 0; i -= 1) {
    if (next[i].role === 'system') {
      next[i].content = `${next[i].content}\n\n${addon}`;
      return next;
    }
  }
  next.unshift({ role: 'system', content: addon });
  return next;
}

/**
 * Assembles the exact `{ role, content }[]` prompt array for Extra-Model sidecar inference
 * across Mode 1 (`builtin-stack`) and Mode 2 (`st-preset-inherit`), guaranteeing a `user`-ending
 * turn by default (Gemini 3.6+/4 anti-400 safe!) and guaranteeing `l2WidgetsPromptAddon` is never dropped.
 */
export function assembleExtraModelMessages(rawPromptCfg, ctx = {}) {
  const cfg = normalizePromptManagerConfig(rawPromptCfg);
  const macroMap = buildPromptMacroMap(ctx);
  const expandCtx = { ...ctx, _macroMap: macroMap };
  const l2Addon = typeof ctx.l2WidgetsPromptAddon === 'string' ? ctx.l2WidgetsPromptAddon.trim() : '';

  const activeExtraEntries = cfg.entries.filter(
    (e) => e.enabled && (e.scope === 'extra' || e.scope === 'both')
  );

  // Mode 1: Built-in visual entry stack
  if (cfg.mode === 'builtin-stack') {
    const rawMessages = activeExtraEntries
      .map((e) => ({
        role: e.role,
        content: expandPromptMacros(e.content, expandCtx).trim(),
      }))
      .filter((m) => m.content.length > 0);

    if (rawMessages.length === 0) {
      // Safe fallback to default core extra entries
      const fallbackMsgs = ensureL2WidgetsAddonInMessages(
        DEFAULT_CORE_PROMPT_ENTRIES.filter((e) => e.scope === 'extra').map((e) => ({
          role: e.role,
          content: expandPromptMacros(e.content, expandCtx).trim(),
        })),
        l2Addon
      );
      return {
        mode: 'builtin-stack',
        presetName: '',
        usedPreset: false,
        inheritedCount: 0,
        temperature: 0.35,
        topP: null,
        messages: fallbackMsgs,
      };
    }

    return {
      mode: 'builtin-stack',
      presetName: '',
      usedPreset: false,
      inheritedCount: 0,
      temperature: 0.35,
      topP: null,
      messages: ensureL2WidgetsAddonInMessages(rawMessages, l2Addon),
    };
  }

  // Mode 2: SillyTavern Preset Inheritance (Cross-Channel — works on st-native, openai, gemini, vertex!)
  const parsedPreset =
    ctx.parsedPreset ||
    readTavernPresetByName(
      cfg.selectedPresetName,
      ctx.win,
      ctx.stContext,
      cfg.uploadedPreset
    );

  const inheritedPrefix = [];
  const manualTrailingPrefills = [];
  if (parsedPreset && Array.isArray(parsedPreset.entries)) {
    const hasExplicitSelection = Array.isArray(cfg.selectedPresetEntryIds);
    const selectedSet = hasExplicitSelection ? new Set(cfg.selectedPresetEntryIds) : null;

    for (const entry of parsedPreset.entries) {
      if (entry.marker || !String(entry.content || '').trim()) continue;
      const shouldUse = hasExplicitSelection
        ? selectedSet.has(entry.identifier)
        : Boolean(entry.defaultSelected || entry.autoSelect);
      if (!shouldUse) continue;

      const expanded = expandPromptMacros(entry.content, expandCtx).trim();
      if (!expanded) continue;

      if (entry.role === 'assistant') {
        // Only occurs if user manually checked an assistant prefill; keep at tail so normalizer/400-retry tracks it
        manualTrailingPrefills.push({ role: 'assistant', content: expanded });
      } else {
        inheritedPrefix.push({ role: entry.role, content: expanded });
      }
    }
  }

  // Locked 3-part assembly order for Mode 2:
  // [1. Inherited prefix jailbreak/NSFW entries] -> [2. Core <MysticEyeData> system rules] -> [3. Core {{latest_mes}} + user JSON command]
  const coreSysEntries = activeExtraEntries.filter((e) => e.role === 'system');
  const coreNonSysEntries = activeExtraEntries.filter((e) => e.role !== 'system');

  const part2System = (coreSysEntries.length > 0
    ? coreSysEntries
    : DEFAULT_CORE_PROMPT_ENTRIES.filter((e) => e.id === CORE_EXTRA_SYSTEM_ENTRY_ID)
  )
    .map((e) => ({
      role: 'system',
      content: expandPromptMacros(e.content, expandCtx).trim(),
    }))
    .filter((m) => m.content.length > 0);

  const part3User = (coreNonSysEntries.length > 0
    ? coreNonSysEntries
    : DEFAULT_CORE_PROMPT_ENTRIES.filter((e) => e.id === CORE_EXTRA_USER_ENTRY_ID)
  )
    .map((e) => ({
      role: e.role,
      content: expandPromptMacros(e.content, expandCtx).trim(),
    }))
    .filter((m) => m.content.length > 0);

  const messages = ensureL2WidgetsAddonInMessages(
    [...inheritedPrefix, ...part2System, ...part3User, ...manualTrailingPrefills],
    l2Addon
  );
  const temperature =
    cfg.inheritTemperature && parsedPreset?.temperature !== null && parsedPreset?.temperature !== undefined
      ? parsedPreset.temperature
      : 0.35;
  const topP =
    cfg.inheritTemperature && parsedPreset?.topP !== null && parsedPreset?.topP !== undefined
      ? parsedPreset.topP
      : null;

  return {
    mode: cfg.mode,
    presetName: parsedPreset?.name || cfg.selectedPresetName || 'in_use',
    usedPreset: Boolean(parsedPreset),
    inheritedCount: inheritedPrefix.length + manualTrailingPrefills.length,
    temperature,
    topP,
    messages,
  };
}

/**
 * Builds Mode 3 (`st-preset-native-pipeline`) payload:
 *  - When `selectedPresetName === 'in_use'`, targets `TavernHelper.generate({ user_input, injects, max_chat_history, should_stream: false })`.
 *  - When `selectedPresetName` is another named preset, builds `orderedPromptsFallback` via `getPreset`
 *    so caller invokes `TavernHelper.generateRaw({ ordered_prompts, should_stream: false })` WITHOUT calling `replacePreset`!
 */
export function buildMode3NativeGeneratePayload(rawPromptCfg, ctx = {}) {
  const cfg = normalizePromptManagerConfig(rawPromptCfg);
  const macroMap = buildPromptMacroMap(ctx);
  const expandCtx = { ...ctx, _macroMap: macroMap };
  const isInUse = !cfg.selectedPresetName || cfg.selectedPresetName === 'in_use';
  const l2Addon = typeof ctx.l2WidgetsPromptAddon === 'string' ? ctx.l2WidgetsPromptAddon.trim() : '';

  const coreSys =
    cfg.entries.find((e) => e.id === CORE_EXTRA_SYSTEM_ENTRY_ID && e.enabled) ||
    DEFAULT_CORE_PROMPT_ENTRIES.find((e) => e.id === CORE_EXTRA_SYSTEM_ENTRY_ID);
  const coreUser =
    cfg.entries.find((e) => e.id === CORE_EXTRA_USER_ENTRY_ID && e.enabled) ||
    DEFAULT_CORE_PROMPT_ENTRIES.find((e) => e.id === CORE_EXTRA_USER_ENTRY_ID);

  let sysText = expandPromptMacros(coreSys.content, expandCtx).trim();
  const userInput = expandPromptMacros(coreUser.content, expandCtx).trim();
  if (
    l2Addon &&
    !sysText.includes(l2Addon) &&
    !sysText.includes('【魔眼二级扩展组件单通道协议（l2Widgets）】') &&
    !userInput.includes(l2Addon)
  ) {
    sysText = `${sysText}\n\n${l2Addon}`;
  }

  const injects = [
    {
      role: 'system',
      content: sysText,
      position: 'in_chat',
      depth: 0,
      should_scan: false,
    },
  ];

  // For named non-in_use preset (or if TavernHelper.generate is absent), assemble clean ordered_prompts via Mode 2 reader
  const fallbackAssembled = assembleExtraModelMessages(
    { ...cfg, mode: 'st-preset-inherit' },
    ctx
  );

  return {
    isInUse,
    presetName: cfg.selectedPresetName || 'in_use',
    generateConfig: {
      user_input: userInput,
      injects,
      max_chat_history: cfg.mode3MaxChatHistory,
      should_stream: false,
    },
    orderedPromptsFallback: fallbackAssembled.messages,
  };
}

/**
 * Builds ultra-lightweight messages specifically for floorless `enqueueAction(rec, { immediate: true })`
 * live L2 widget settlement. Requests ONLY `<MysticEyeData>{"l2Widgets":{...}}</MysticEyeData>`
 * without generating narrative story prose.
 */
export function buildImmediateL2ActionMessages(ctx = {}) {
  const macroMap = buildPromptMacroMap(ctx);
  const l2Addon = String(ctx.l2WidgetsPromptAddon || '').trim();
  const targetWidgetId = String(ctx.widgetId || '').trim();
  const recentText = String(macroMap['{{latest_mes}}'] || '').slice(-900);
  const statSnap = String(macroMap['{{stat_snapshot}}'] || '');

  const systemContent = [
    '你是《道渊 5.5》魔眼二级扩展组件即时推演引擎（仅结算扩展交互，绝不续写主线剧情）。',
    '输出要求：你必须仅输出一段严格合法的 `<MysticEyeData>{"l2Widgets":{...}}</MysticEyeData>` 紧凑 JSON（严禁输出解释文字、Markdown 代码块围栏或续写小说正文）。',
    targetWidgetId
      ? `本次即时推演优先结算目标组件键名："${targetWidgetId}"，请务必在 "l2Widgets" 对象下返回该键的完整结算载荷。`
      : '请依据下方待结算动作缓冲，在 "l2Widgets" 对象下返回对应组件 ID 的完整结算载荷。',
    l2Addon,
  ]
    .filter(Boolean)
    .join('\n\n');

  const userContent = [
    statSnap ? `【主角与世界简况】\n${statSnap}` : '',
    recentText ? `【最近剧情语境参考】\n${recentText}` : '',
    '请立即依据待结算动作缓冲完成本次扩展组件实时回包，仅输出 `<MysticEyeData>{"l2Widgets":{...}}</MysticEyeData>`：',
  ]
    .filter(Boolean)
    .join('\n\n');

  return [
    { role: 'system', content: systemContent },
    { role: 'user', content: userContent },
  ];
}

/**
 * Builds the list of transient main-chat prompt injections for `CHAT_COMPLETION_PROMPT_READY`.
 * Automatically suppresses the core `<MysticEyeData>` main-chat protocol entry when `extraApi.enabled === true`
 * (saving main-model tokens while still injecting any user-added custom main-chat entries).
 */
export function buildMainChatTransientInjections(rawPromptCfg, extraApiEnabled = false, ctx = {}) {
  let effectivePromptCfg = rawPromptCfg;
  let effectiveExtraEnabled = extraApiEnabled;
  let effectiveCtx = ctx;
  if (
    rawPromptCfg &&
    typeof rawPromptCfg === 'object' &&
    (rawPromptCfg.promptManager !== undefined || rawPromptCfg.statData !== undefined) &&
    arguments.length === 1
  ) {
    effectivePromptCfg = rawPromptCfg.promptManager || rawPromptCfg.promptConfig || {};
    effectiveExtraEnabled = Boolean(rawPromptCfg.extraApiEnabled);
    effectiveCtx = rawPromptCfg;
  }

  const cfg = normalizePromptManagerConfig(effectivePromptCfg);
  const macroMap = buildPromptMacroMap(effectiveCtx);
  const expandCtx = { ...effectiveCtx, _macroMap: macroMap };
  const suppressCore =
    Boolean(effectiveExtraEnabled) && cfg.autoSuppressMainProtocolWhenExtraEnabled !== false;

  const out = [];
  for (const entry of cfg.entries) {
    if (!entry.enabled) continue;
    if (entry.scope !== 'chat' && entry.scope !== 'both') continue;
    if (suppressCore && entry.id === CORE_MAIN_PROTOCOL_ENTRY_ID) continue;

    const expanded = expandPromptMacros(entry.content, expandCtx).trim();
    if (!expanded) continue;
    out.push({
      id: entry.id,
      name: entry.name,
      role: entry.role,
      position: entry.position,
      depth: entry.depth,
      content: expanded,
    });
  }
  return out;
}

/**
 * Rough token estimator (CJK ~0.72 tok/char, ASCII/symbols ~0.28 tok/char).
 */
export function estimatePromptTokens(text) {
  const s = String(text || '');
  if (!s) return 0;
  let cjk = 0;
  let other = 0;
  for (let i = 0; i < s.length; i += 1) {
    const code = s.charCodeAt(i);
    if (code >= 0x4e00 && code <= 0x9fff) cjk += 1;
    else other += 1;
  }
  return Math.max(1, Math.ceil(cjk * 0.72 + other * 0.28));
}

/**
 * Extracts classified, UI-ready preset entry rows from any raw or wrapped SillyTavern preset object.
 * Used by both HUD Mode-2 checklist and the clone-import picker.
 */
export function extractPresetEntries(rawInput) {
  if (!rawInput || typeof rawInput !== 'object') return [];
  const unwrapped =
    rawInput.preset && typeof rawInput.preset === 'object'
      ? rawInput.preset
      : rawInput.raw && typeof rawInput.raw === 'object'
        ? rawInput.raw
        : rawInput;
  const parsed =
    Array.isArray(unwrapped.entries) && unwrapped.entries.length > 0 && unwrapped.entries[0]?.identifier
      ? unwrapped
      : parseTavernPresetObject(unwrapped, unwrapped.name || '当前预设');
  const rows = Array.isArray(parsed?.entries) ? parsed.entries : [];
  return rows
    .filter((item) => item && (item.content || '').trim().length > 0 && !item.marker)
    .map((item, idx) => {
      const cls = item.classification || classifyTavernPresetEntry(item, idx, rows.length);
      const recommended = Boolean(
        item.autoSelect !== undefined
          ? item.autoSelect
          : cls.autoSelect !== undefined
            ? cls.autoSelect
            : item.defaultSelected
      );
      return {
        identifier: item.identifier,
        name: item.name || item.identifier,
        role: item.role || 'system',
        content: item.content || '',
        recommended,
        skipReason: recommended ? '' : cls.reason || item.reason || '',
      };
    });
}

/**
 * Convenience aliases keeping external callers & tests uniform.
 */
export function deletePromptEntry(rawCfg, entryId) {
  const res = deletePromptEntrySafe(rawCfg, entryId);
  return res.config;
}

export function renderPromptMacros(template, ctx = {}) {
  return expandPromptMacros(template, ctx);
}

export function assembleExtraModelPromptMessages(opts = {}) {
  const rawCfg = opts.promptConfig || opts.promptManager || opts;
  const ctx = {
    statData: opts.statData,
    sidecarData: opts.sidecarData,
    latestNarrativeText: opts.latestNarrativeText || opts.latestNarrative || '',
    focusedSystemFortune: opts.focusedSystemFortune || '',
    l2WidgetsPromptAddon: opts.l2WidgetsPromptAddon || '',
    parsedPreset: opts.presetObj ? parseTavernPresetObject(opts.presetObj, opts.presetObj.name) : opts.parsedPreset,
  };
  return assembleExtraModelMessages(rawCfg, ctx);
}

export function cloneTavernPresetIntoCustomEntries(presetObj, opts = {}) {
  const parsed = parseTavernPresetObject(presetObj, presetObj?.name || '预设');
  const selectedIds = Array.isArray(opts?.selectedIdentifiers)
    ? opts.selectedIdentifiers
    : (parsed.entries || []).filter((e) => e.autoSelect || e.defaultSelected).map((e) => e.identifier);
  return clonePresetEntriesToBuiltinStack(parsed, selectedIds, []);
}

/**
 * Builds a complete live payload preview for `👁 预览实发报文` across all modes, targets, and all 4 providers.
 * Accepts BOTH `(rawPromptCfg, extraApiCfg, ctx)` AND single-object `({ promptManager, provider, target, ... })`.
 */
export function buildLivePayloadPreview(arg1, arg2 = {}, arg3 = {}) {
  let rawPromptCfg = arg1;
  let extraApiCfg = arg2;
  let ctx = arg3;
  let target = 'extra-api';

  if (
    arg1 &&
    typeof arg1 === 'object' &&
    (arg1.promptManager !== undefined ||
      arg1.promptConfig !== undefined ||
      arg1.target !== undefined ||
      arg1.presetObj !== undefined)
  ) {
    rawPromptCfg = arg1.promptManager || arg1.promptConfig || {};
    extraApiCfg = {
      provider: arg1.provider || 'st-native',
      enabled: Boolean(arg1.extraApiEnabled),
    };
    target = arg1.target || 'extra-api';
    const parsedPreset = arg1.presetObj
      ? parseTavernPresetObject(arg1.presetObj, arg1.presetObj.name)
      : arg1.parsedPreset || null;
    ctx = {
      statData: arg1.statData,
      sidecarData: arg1.sidecarData,
      latestNarrativeText: arg1.latestNarrativeText || arg1.latestNarrative || '',
      focusedSystemFortune: arg1.focusedSystemFortune || '',
      l2WidgetsPromptAddon: arg1.l2WidgetsPromptAddon || '',
      parsedPreset,
      win: arg1.win || (arg1.tavernHelper ? { TavernHelper: arg1.tavernHelper } : undefined),
      stContext: arg1.stContext,
    };
  }

  const cfg = normalizePromptManagerConfig(rawPromptCfg);
  const provider = String(extraApiCfg?.provider || 'st-native').trim() || 'st-native';

  if (target === 'main-chat') {
    const injections = buildMainChatTransientInjections(
      cfg,
      Boolean(extraApiCfg?.enabled),
      ctx
    );
    const payloadObj = {
      hook: 'CHAT_COMPLETION_PROMPT_READY (瞬态主对话 @D 注入，零持久化污染)',
      extraApiEnabled: Boolean(extraApiCfg?.enabled),
      coreMainProtocolSuppressed:
        Boolean(extraApiCfg?.enabled) && cfg.autoSuppressMainProtocolWhenExtraEnabled !== false,
      injectedCount: injections.length,
      injections,
    };
    const text = JSON.stringify(payloadObj, null, 2);
    const est = estimatePromptTokens(text);
    return {
      mode: cfg.mode,
      provider,
      target: 'main-chat',
      charCount: text.length,
      estimatedTokens: est,
      estTokens: est,
      endedWithModelTurn: false,
      summary: `主对话瞬态注入 · ${injections.length} 条${payloadObj.coreMainProtocolSuppressed ? '（核心协议已自动抑制）' : ''}`,
      previewText: text,
      formattedText: text,
      payload: payloadObj,
    };
  }

  if (cfg.mode === 'st-preset-native-pipeline' && provider === 'st-native') {
    const m3 = buildMode3NativeGeneratePayload(cfg, ctx);
    const payloadObj = m3.isInUse
      ? {
          api: 'TavernHelper.generate (in_use 原生预设管线)',
          config: m3.generateConfig,
        }
      : {
          api: `TavernHelper.generateRaw (定向读取预设「${m3.presetName}」，绝不篡改主对话当前预设)`,
          ordered_prompts: m3.orderedPromptsFallback,
        };
    const text = JSON.stringify(payloadObj, null, 2);
    const est = estimatePromptTokens(text);
    return {
      mode: cfg.mode,
      provider,
      target: 'extra-api',
      charCount: text.length,
      estimatedTokens: est,
      estTokens: est,
      endedWithModelTurn: false,
      summary: m3.isInUse
        ? `模式 3 · 酒馆当前预设原生管线 (max_chat_history=${m3.generateConfig.max_chat_history})`
        : `模式 3 · 定向预设「${m3.presetName}」安全隔离管线`,
      previewText: text,
      formattedText: text,
      payload: payloadObj,
    };
  }

  const assembled = assembleExtraModelMessages(cfg, ctx);
  if (provider === 'vertex' || provider === 'gemini') {
    const normalized = normalizeMessagesForGeminiOrVertex(assembled.messages);
    const payloadObj = {
      protocol: provider === 'vertex' ? 'Vertex AI Native generateContent' : 'Gemini REST generateContent',
      mode: assembled.mode,
      presetName: assembled.presetName || undefined,
      inheritedCount: assembled.inheritedCount,
      endedWithModelTurn: normalized.endedWithModelTurn,
      systemInstruction: normalized.systemInstruction,
      contents: normalized.contents,
      generationConfig: {
        temperature: assembled.temperature,
        ...(assembled.topP !== null ? { topP: assembled.topP } : {}),
      },
    };
    const text = JSON.stringify(payloadObj, null, 2);
    const est = estimatePromptTokens(text);
    return {
      mode: assembled.mode,
      provider,
      target: 'extra-api',
      charCount: text.length,
      estimatedTokens: est,
      estTokens: est,
      endedWithModelTurn: normalized.endedWithModelTurn,
      summary: `${provider === 'vertex' ? 'Vertex AI 原生' : 'Gemini 原生'} · ${assembled.mode} · ${normalized.contents.length} 轮次 · 末尾角色: ${normalized.contents[normalized.contents.length - 1]?.role || 'user'}`,
      previewText: text,
      formattedText: text,
      payload: payloadObj,
    };
  }

  const payloadObj = {
    protocol: provider === 'openai' ? 'OpenAI /v1/chat/completions' : 'TavernHelper.generateRaw (ordered_prompts)',
    mode: assembled.mode,
    presetName: assembled.presetName || undefined,
    inheritedCount: assembled.inheritedCount,
    temperature: assembled.temperature,
    ...(assembled.topP !== null ? { top_p: assembled.topP } : {}),
    messages: assembled.messages,
  };
  const text = JSON.stringify(payloadObj, null, 2);
  const est = estimatePromptTokens(text);
  const lastRole = assembled.messages[assembled.messages.length - 1]?.role || 'user';
  return {
    mode: assembled.mode,
    provider,
    target: 'extra-api',
    charCount: text.length,
    estimatedTokens: est,
    estTokens: est,
    endedWithModelTurn: lastRole === 'assistant' || lastRole === 'model',
    summary: `${provider} · ${assembled.mode} · ${assembled.messages.length} 条目 · 末尾角色: ${lastRole}`,
    previewText: text,
    formattedText: text,
    payload: payloadObj,
  };
}
