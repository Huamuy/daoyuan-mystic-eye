/**
 * Independent Sidecar Model Analysis Engine (`extraApiEngine.js`) for 《道渊 5.5》.
 *
 * Capabilities & Safety Redlines:
 *  - Three channels: 'st-native' (TavernHelper.generateRaw), 'openai' (OpenAI-compatible), 'gemini' (Gemini REST).
 *  - Default timeout is 180 seconds (`timeoutSec = 180`) to avoid prematurely aborting long `<think>` reasoning models
 *    or slow reverse proxies.
 *  - Smart `baseUrl` path normalization prevents duplicated `/v1/v1/` or `/v1beta/v1beta/` 404 errors regardless of
 *    whether the user enters a bare origin, `/v1`, `/v1/chat/completions`, or `/v1beta`.
 *  - Anti-reentrancy lock (`isRunning`), `<think>` / `<thought>` & code-fence stripper, strict sidecar schema guard.
 *  - `apiKey` is strictly kept in local client extension storage, never logged to console, and stripped on export.
 *  - Zero Node.js APIs (100% isomorphic browser + Node unit test runtime).
 */

import { parseMysticEyeSidecarFromText, safeVal } from './s012Protocol.js';

export const DEFAULT_EXTRA_API_TIMEOUT_SEC = 180;
export const DEFAULT_GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';

export const DEFAULT_EXTRA_API_CONFIG = {
  enabled: false,
  provider: 'st-native', // 'st-native' | 'openai' | 'gemini'
  baseUrl: '',
  apiKey: '',
  model: '',
  autoParseOnMissing: false,
  timeoutSec: DEFAULT_EXTRA_API_TIMEOUT_SEC,
};

/**
 * Normalizes and validates persisted `extraApi` config with safe bounds.
 * @param {any} raw
 */
export function normalizeExtraApiConfig(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const provider =
    src.provider === 'openai' || src.provider === 'gemini' || src.provider === 'st-native'
      ? src.provider
      : 'st-native';
  const parsedTimeout = Number(src.timeoutSec);
  const timeoutSec = Number.isFinite(parsedTimeout)
    ? Math.max(15, Math.min(600, Math.round(parsedTimeout)))
    : DEFAULT_EXTRA_API_TIMEOUT_SEC;
  return {
    enabled: Boolean(src.enabled),
    provider,
    baseUrl: typeof src.baseUrl === 'string' ? src.baseUrl.trim() : '',
    apiKey: typeof src.apiKey === 'string' ? src.apiKey.trim() : '',
    model: typeof src.model === 'string' ? src.model.trim() : '',
    autoParseOnMissing: Boolean(src.autoParseOnMissing),
    timeoutSec,
  };
}

/**
 * Returns an export/public-safe copy of `extraApi` config with `apiKey` scrubbed.
 * @param {any} raw
 */
export function sanitizeExtraApiForPublic(raw) {
  const norm = normalizeExtraApiConfig(raw);
  return {
    enabled: norm.enabled,
    provider: norm.provider,
    baseUrl: norm.baseUrl,
    hasApiKey: norm.apiKey.length > 0,
    apiKey: '',
    model: norm.model,
    autoParseOnMissing: norm.autoParseOnMissing,
    timeoutSec: norm.timeoutSec,
  };
}

/**
 * Smartly normalizes user-entered `baseUrl` for OpenAI-compatible or Gemini-compatible APIs,
 * preventing duplicate `/v1/v1/` or `/v1beta/v1beta/` 404 paths.
 *
 * @param {'openai' | 'gemini' | 'st-native'} provider
 * @param {string} rawBaseUrl
 * @returns {string}
 */
export function normalizeApiBaseUrl(provider, rawBaseUrl) {
  const trimmed = String(rawBaseUrl || '').trim();
  if (provider === 'st-native') return '';

  if (provider === 'gemini') {
    let base = trimmed || DEFAULT_GEMINI_BASE_URL;
    base = base.replace(/\/+$/, '');
    // Strip accidental full generateContent or /models suffix
    base = base.replace(/\/models(?:\/[^/?#]+(?::[a-zA-Z]+)?)?(?:\?.*)?$/i, '');
    base = base.replace(/\/+$/, '');
    // Deduplicate repeated /v1beta or /v1 segments (e.g. /v1beta/v1beta)
    base = base.replace(/(\/v1beta)(\/v1beta)+$/i, '$1');
    base = base.replace(/(\/v1)(\/v1)+$/i, '$1');
    if (!/\/v1(?:beta)?$/i.test(base)) {
      base = `${base}/v1beta`;
    }
    return base;
  }

  // OpenAI-compatible endpoint normalization
  if (!trimmed) return '';
  let base = trimmed.replace(/\/+$/, '');
  // Strip accidental endpoint leaf paths (/chat/completions, /completions, /models)
  base = base.replace(/\/(?:chat\/completions|completions|models)(?:\?.*)?$/i, '');
  base = base.replace(/\/+$/, '');
  // Deduplicate repeated /v1 segments (e.g. /v1/v1 -> /v1)
  base = base.replace(/(\/v1)(\/v1)+$/i, '$1');
  if (!/\/v1$/i.test(base)) {
    base = `${base}/v1`;
  }
  return base;
}

/**
 * Derives exact chat & models URLs from provider + rawBaseUrl + model name.
 * @param {'openai' | 'gemini' | 'st-native'} provider
 * @param {string} rawBaseUrl
 * @param {string} [modelName]
 */
export function buildProviderEndpoints(provider, rawBaseUrl, modelName = '') {
  const normalizedBase = normalizeApiBaseUrl(provider, rawBaseUrl);
  if (provider === 'st-native') {
    return { normalizedBase: '', chatUrl: '', modelsUrl: '' };
  }
  if (provider === 'gemini') {
    const cleanModel = String(modelName || 'gemini-2.5-flash')
      .trim()
      .replace(/^models\//i, '');
    return {
      normalizedBase,
      chatUrl: `${normalizedBase}/models/${encodeURIComponent(cleanModel)}:generateContent`,
      modelsUrl: `${normalizedBase}/models`,
    };
  }
  if (!normalizedBase) {
    return { normalizedBase: '', chatUrl: '', modelsUrl: '' };
  }
  return {
    normalizedBase,
    chatUrl: `${normalizedBase}/chat/completions`,
    modelsUrl: `${normalizedBase}/models`,
  };
}

/**
 * Strips `<think>...</think>`, `<thought>...</thought>`, and markdown code fences,
 * then parses and validates `<MysticEyeData>` sidecar JSON safely.
 * @param {string} rawText
 */
export function parseExtraModelSidecarOutput(rawText) {
  if (!rawText || typeof rawText !== 'string') return null;
  let cleaned = rawText
    .replace(/<think\b[^>]*>[\s\S]*?<\/think>/gi, '')
    .replace(/<thought\b[^>]*>[\s\S]*?<\/thought>/gi, '')
    .replace(/<think\b[^>]*>[\s\S]*$/gi, '')
    .replace(/```(?:json|xml|html)?\s*/gi, '')
    .replace(/```/g, '')
    .trim();

  if (!cleaned) return null;

  // Try direct XML-wrapped parser first
  const wrapped = cleaned.includes('<MysticEyeData')
    ? cleaned
    : `<MysticEyeData>${cleaned}</MysticEyeData>`;
  const parsed = parseMysticEyeSidecarFromText(wrapped);
  if (
    parsed &&
    (Object.keys(parsed.在场 || {}).length > 0 ||
      Object.keys(parsed.气运补全 || {}).length > 0 ||
      Object.keys(parsed.ext_panels || {}).length > 0)
  ) {
    return parsed;
  }

  // Fallback: locate first balanced JSON object inside prose
  const startIdx = cleaned.indexOf('{');
  const endIdx = cleaned.lastIndexOf('}');
  if (startIdx >= 0 && endIdx > startIdx) {
    const slice = cleaned.slice(startIdx, endIdx + 1);
    const secondTry = parseMysticEyeSidecarFromText(`<MysticEyeData>${slice}</MysticEyeData>`);
    if (
      secondTry &&
      (Object.keys(secondTry.在场 || {}).length > 0 ||
        Object.keys(secondTry.气运补全 || {}).length > 0 ||
        Object.keys(secondTry.ext_panels || {}).length > 0)
    ) {
      return secondTry;
    }
  }
  return null;
}

/**
 * Builds a compact, token-efficient system + user prompt for independent sidecar inference.
 * @param {Record<string, any>} statData
 * @param {string} latestNarrativeText
 */
export function buildCompactSidecarAnalysisPrompt(statData, latestNarrativeText = '') {
  const hero = statData?.主角 || {};
  const heroName = String(safeVal(hero.姓名) || '道友').trim();
  const heroGender = String(safeVal(hero.性别) || '男').trim();
  const heroRealm = String(safeVal(hero.境界) || '凡人（DC:0）').trim();

  const qiyunNames = Object.entries(hero.气运 || {})
    .filter(([k, v]) => k && !k.startsWith('$') && v !== null && v !== undefined)
    .map(([k]) => k)
    .slice(0, 24);

  const charEntries = [];
  for (const [k, v] of Object.entries(statData?.道侣 || {})) {
    if (!k.startsWith('$') && v) charEntries.push(`${k}(道侣/${safeVal(v.境界) || '未知'}/亲密:${safeVal(v.亲密) ?? '?'})`);
  }
  for (const [k, v] of Object.entries(statData?.人物 || {})) {
    if (!k.startsWith('$') && v) charEntries.push(`${k}(人物/${safeVal(v.境界) || '未知'}/好感:${safeVal(v.好感) ?? '?'})`);
  }
  for (const [k, v] of Object.entries(statData?.灵宠 || {})) {
    if (!k.startsWith('$') && v) charEntries.push(`${k}(灵宠/${safeVal(v.境界) || '未知'}/亲密度:${safeVal(v.亲密度) ?? '?'})`);
  }

  const systemPrompt = [
    '你是《道渊 5.5》魔眼万象气运侧车推演引擎。',
    '请仅输出一段严格合法的 JSON 对象（不要包含 Markdown 代码块或额外解释），格式如下：',
    '{"在场":{"角色名":{"模式":"情缘","唤醒":0,"弱点":[{"名":"...","效":"..."}],"天机洞察":["..."],"攻略建议":"...","心声":"..."}},"气运补全":{},"ext_panels":{}}',
    '规则：1. 严禁虚构不存在的角色；2. 对灵宠与男主视角的男性NPC严禁输出情色/炉鼎/春思类描述（模式填"交涉"，唤醒为0）；3. 内容精炼、贴合修真古风与最新剧情。',
  ].join('\n');

  const trimmedNarrative = String(latestNarrativeText || '')
    .replace(/<MysticEyeData[\s\S]*?<\/MysticEyeData>/gi, '')
    .replace(/<UpdateVariable[\s\S]*?<\/UpdateVariable>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(-1800);

  const userPrompt = [
    `【主角】${heroName}｜${heroGender}｜${heroRealm}`,
    `【生效气运】${qiyunNames.join('、') || '无'}`,
    `【名录人物】${charEntries.slice(0, 14).join('；') || '暂无'}`,
    `【最新回合剧情摘录】\n${trimmedNarrative || '（当前回合暂无剧情文本，请基于名录人物状态给出常规洞察）'}`,
    '请直接输出上述 JSON：',
  ].join('\n');

  return { systemPrompt, userPrompt };
}

async function fetchWithTimeout(fetchImpl, url, init, timeoutMs) {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller
    ? setTimeout(() => {
        try {
          controller.abort();
        } catch {
          // ignore
        }
      }, timeoutMs)
    : null;
  try {
    return await fetchImpl(url, {
      ...init,
      signal: controller ? controller.signal : undefined,
    });
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Extracts text payload from OpenAI or Gemini JSON response cleanly.
 */
function extractTextFromProviderJson(provider, json) {
  if (!json || typeof json !== 'object') return '';
  if (provider === 'gemini') {
    const parts = json?.candidates?.[0]?.content?.parts;
    if (Array.isArray(parts)) {
      return parts.map((p) => String(p?.text || '')).join('\n');
    }
    return '';
  }
  const choice = json?.choices?.[0];
  if (!choice) return '';
  const content = choice?.message?.content ?? choice?.text ?? '';
  if (Array.isArray(content)) {
    return content.map((part) => String(part?.text || part || '')).join('\n');
  }
  return String(content || '');
}

/**
 * Creates the independent sidecar API runner controller.
 * @param {{
 *   getSettings: () => any,
 *   getSnapshot: () => any,
 *   getLatestNarrativeText?: () => string,
 *   onSidecarParsed?: (parsed: any, meta: { floorId: string | number, model: string, provider: string }) => void,
 *   onStatusChange?: (status: any) => void,
 *   isSandbox?: boolean,
 *   fetchImpl?: typeof fetch,
 * }} opts
 */
export function createExtraApiEngine(opts) {
  const {
    getSettings,
    getSnapshot,
    getLatestNarrativeText,
    onSidecarParsed,
    onStatusChange,
    isSandbox = false,
    fetchImpl = typeof fetch === 'function' ? fetch.bind(globalThis) : null,
  } = opts || {};

  let isRunning = false;
  let status = {
    state: 'idle', // 'idle' | 'running' | 'ok' | 'error'
    message: '待命',
    lastRunAt: 0,
    lastModel: '',
  };

  function emitStatus(next) {
    status = { ...status, ...next };
    try {
      onStatusChange?.({ ...status });
    } catch {
      // ignore
    }
  }

  function resolveConfig(overrideConfig) {
    const baseCfg = normalizeExtraApiConfig(getSettings?.()?.extraApi);
    if (!overrideConfig || typeof overrideConfig !== 'object') return baseCfg;
    return normalizeExtraApiConfig({ ...baseCfg, ...overrideConfig });
  }

  async function fetchAvailableModels(overrideConfig) {
    const cfg = resolveConfig(overrideConfig);
    if (cfg.provider === 'st-native') {
      return {
        ok: true,
        models: ['(复用酒馆当前模型连接)'],
        message: '酒馆原生通道自动复用当前连接，无需拉取外部模型列表',
      };
    }

    const { modelsUrl } = buildProviderEndpoints(cfg.provider, cfg.baseUrl, cfg.model);
    if (!modelsUrl) {
      return { ok: false, models: [], error: '请先填写自定义接口地址 Base URL' };
    }

    if (isSandbox && !cfg.apiKey && cfg.baseUrl.includes('example')) {
      return {
        ok: true,
        models:
          cfg.provider === 'gemini'
            ? ['gemini-2.5-flash', 'gemini-2.5-pro']
            : ['gpt-4.1-mini', 'deepseek-chat', 'claude-3-7-sonnet'],
        message: '工坊沙盒示例模型列表已加载',
      };
    }

    if (!fetchImpl) {
      return { ok: false, models: [], error: '当前运行环境不支持 fetch 请求' };
    }

    try {
      const headers = { Accept: 'application/json' };
      if (cfg.provider === 'openai' && cfg.apiKey) {
        headers.Authorization = `Bearer ${cfg.apiKey}`;
      } else if (cfg.provider === 'gemini' && cfg.apiKey) {
        headers['x-goog-api-key'] = cfg.apiKey;
      }

      const res = await fetchWithTimeout(fetchImpl, modelsUrl, { method: 'GET', headers }, 20_000);
      if (!res.ok) {
        return { ok: false, models: [], error: `拉取模型列表失败 (HTTP ${res.status})` };
      }
      const data = await res.json();
      let models = [];
      if (cfg.provider === 'gemini' && Array.isArray(data?.models)) {
        models = data.models
          .map((m) => String(m?.name || '').replace(/^models\//i, '').trim())
          .filter(Boolean);
      } else if (Array.isArray(data?.data)) {
        models = data.data.map((m) => String(m?.id || '').trim()).filter(Boolean);
      } else if (Array.isArray(data?.models)) {
        models = data.models.map((m) => String(m?.id || m?.name || m || '').trim()).filter(Boolean);
      }
      models = Array.from(new Set(models)).sort((a, b) => a.localeCompare(b));
      return {
        ok: true,
        models,
        message: models.length > 0 ? `成功拉取 ${models.length} 个可用模型` : '接口已连通，但未返回模型列表（可手动填写模型名）',
      };
    } catch (err) {
      return {
        ok: false,
        models: [],
        error: err?.name === 'AbortError' ? '拉取模型列表超时' : `连接异常：${err?.message || '请求失败'}`,
      };
    }
  }

  async function testConnection(overrideConfig) {
    const cfg = resolveConfig(overrideConfig);
    const t0 = Date.now();

    if (cfg.provider === 'st-native') {
      const win = typeof window !== 'undefined' ? window : globalThis;
      const hasTh = typeof win?.TavernHelper?.generateRaw === 'function';
      if (hasTh) {
        return {
          ok: true,
          latencyMs: Date.now() - t0,
          message: '已就绪：检测到酒馆助手 TavernHelper.generateRaw 原生静默生成通道',
        };
      }
      if (isSandbox) {
        return {
          ok: true,
          latencyMs: 18,
          message: '工坊沙盒模式就绪：支持一键模拟天机推演（实机酒馆将自动调用 TavernHelper 原生通道）',
        };
      }
      return {
        ok: false,
        latencyMs: Date.now() - t0,
        message: '未检测到 TavernHelper.generateRaw，建议切换为 OpenAI 兼容或 Gemini 自定义接口',
      };
    }

    const endpoints = buildProviderEndpoints(cfg.provider, cfg.baseUrl, cfg.model);
    if (!endpoints.chatUrl) {
      return { ok: false, latencyMs: 0, message: '请先填写接口地址 Base URL' };
    }

    const modelRes = await fetchAvailableModels(cfg);
    const latencyMs = Date.now() - t0;
    if (modelRes.ok) {
      return {
        ok: true,
        latencyMs,
        modelsCount: modelRes.models.length,
        models: modelRes.models,
        message: `连通成功 (${latencyMs}ms) · 归一化地址：${endpoints.normalizedBase} · ${modelRes.message}`,
      };
    }

    return {
      ok: false,
      latencyMs,
      message: `${modelRes.error || '连通性测试失败'}（归一化地址：${endpoints.normalizedBase}）`,
    };
  }

  async function runSidecarAnalysis(runOpts = {}) {
    if (isRunning) {
      return { ok: false, skipped: true, reason: '正在推演中，请勿重复提交' };
    }
    const cfg = resolveConfig(runOpts.overrideConfig);
    const snap = getSnapshot?.() || {};
    if (!snap.activeOnDaoyuan && !isSandbox) {
      return { ok: false, skipped: true, reason: '非《道渊》角色卡作用域' };
    }

    const force = Boolean(runOpts.force);
    if (!force) {
      if (!cfg.enabled || !cfg.autoParseOnMissing) {
        return { ok: false, skipped: true, reason: '未开启自动独立解析' };
      }
      const existingInSceneCount = Object.keys(snap.sidecarData?.在场 || {}).length;
      if (existingInSceneCount > 0) {
        return { ok: false, skipped: true, reason: '当前楼层已存在侧车洞察' };
      }
    }

    isRunning = true;
    emitStatus({
      state: 'running',
      message: `正在通过 ${cfg.provider === 'st-native' ? '酒馆原生通道' : cfg.model || cfg.provider} 推演当层天机洞察…`,
    });

    try {
      const narrative =
        typeof runOpts.narrativeText === 'string'
          ? runOpts.narrativeText
          : typeof getLatestNarrativeText === 'function'
            ? getLatestNarrativeText()
            : '';
      const { systemPrompt, userPrompt } = buildCompactSidecarAnalysisPrompt(
        snap.statData || {},
        narrative
      );
      const timeoutMs = cfg.timeoutSec * 1000;
      let rawOutput = '';

      if (cfg.provider === 'st-native') {
        const win = typeof window !== 'undefined' ? window : globalThis;
        if (typeof win?.TavernHelper?.generateRaw === 'function') {
          rawOutput = await Promise.race([
            win.TavernHelper.generateRaw({
              ordered_prompts: [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: userPrompt },
              ],
              should_stream: false,
            }),
            new Promise((_, reject) =>
              setTimeout(() => reject(new Error(`酒馆原生通道推演超时 (${cfg.timeoutSec}s)`)), timeoutMs)
            ),
          ]);
        } else if (isSandbox) {
          // Deterministic sandbox simulation so Workshop users can experience full round-trip safely
          await new Promise((r) => setTimeout(r, 260));
          const chars = [
            ...Object.keys(snap.statData?.道侣 || {}),
            ...Object.keys(snap.statData?.人物 || {}),
          ]
            .filter((n) => n && !n.startsWith('$'))
            .slice(0, 3);
          const simInScene = {};
          for (const cName of chars) {
            simInScene[cName] = {
              模式: '情缘',
              唤醒: 24,
              弱点: [{ 名: '灵台微澜', 效: '独立枢机推演：气机牵引有效检定 +12%' }],
              天机洞察: ['枢机解析｜独立模型已补全当层气机与心绪侧车洞察（沙盒演练）'],
              攻略建议: '顺势以灵识温和探询，可稳步推进亲近契机。',
              心声: '「方才那一瞬的气机波动，竟令我心湖微颤……」',
            };
          }
          rawOutput = JSON.stringify({ 在场: simInScene, 气运补全: {}, ext_panels: {} });
        } else {
          throw new Error('未检测到 TavernHelper.generateRaw，请切换 OpenAI/Gemini 自定义接口');
        }
      } else {
        if (!fetchImpl) throw new Error('当前环境不支持 fetch 请求');
        const endpoints = buildProviderEndpoints(cfg.provider, cfg.baseUrl, cfg.model);
        if (!endpoints.chatUrl) throw new Error('接口地址 Base URL 未配置');
        if (cfg.provider === 'openai' && !cfg.model) {
          throw new Error('请先选择或填写模型名称');
        }

        if (cfg.provider === 'openai') {
          const headers = { 'Content-Type': 'application/json' };
          if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;
          const res = await fetchWithTimeout(
            fetchImpl,
            endpoints.chatUrl,
            {
              method: 'POST',
              headers,
              body: JSON.stringify({
                model: cfg.model,
                temperature: 0.35,
                messages: [
                  { role: 'system', content: systemPrompt },
                  { role: 'user', content: userPrompt },
                ],
              }),
            },
            timeoutMs
          );
          if (!res.ok) throw new Error(`OpenAI 兼容接口返回 HTTP ${res.status}`);
          const json = await res.json();
          rawOutput = extractTextFromProviderJson('openai', json);
        } else if (cfg.provider === 'gemini') {
          const headers = { 'Content-Type': 'application/json' };
          if (cfg.apiKey) headers['x-goog-api-key'] = cfg.apiKey;
          const res = await fetchWithTimeout(
            fetchImpl,
            endpoints.chatUrl,
            {
              method: 'POST',
              headers,
              body: JSON.stringify({
                system_instruction: { parts: [{ text: systemPrompt }] },
                contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
                generationConfig: { temperature: 0.35 },
              }),
            },
            timeoutMs
          );
          if (!res.ok) throw new Error(`Gemini 接口返回 HTTP ${res.status}`);
          const json = await res.json();
          rawOutput = extractTextFromProviderJson('gemini', json);
        }
      }

      const parsed = parseExtraModelSidecarOutput(String(rawOutput || ''));
      if (!parsed) {
        throw new Error('模型返回未能解析出有效侧车 JSON 结构');
      }

      const modelLabel = cfg.provider === 'st-native' ? 'st-native' : cfg.model || cfg.provider;
      onSidecarParsed?.(parsed, {
        floorId: snap.floorId ?? 'latest',
        model: modelLabel,
        provider: cfg.provider,
      });

      const count = Object.keys(parsed.在场 || {}).length;
      emitStatus({
        state: 'ok',
        lastRunAt: Date.now(),
        lastModel: modelLabel,
        message: `推演完成：已热回填 ${count} 名在场角色洞察`,
      });
      return { ok: true, parsed, inSceneCount: count };
    } catch (err) {
      const msg =
        err?.name === 'AbortError'
          ? `推演超时（已达 ${cfg.timeoutSec} 秒上限）`
          : err?.message || '独立模型解析失败';
      emitStatus({ state: 'error', message: msg });
      return { ok: false, error: msg };
    } finally {
      isRunning = false;
    }
  }

  return {
    isRunning: () => isRunning,
    getStatus: () => ({ ...status }),
    fetchAvailableModels,
    testConnection,
    runSidecarAnalysis,
  };
}
