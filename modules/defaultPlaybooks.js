/**
 * Default Chinese Playbooks & Bundle Import/Export Utilities.
 *
 * Pure browser-native ES Module (zero npm/TS/JSX).
 * All fortune playbook entries reference verified (caseId, routeId, poolId) triples
 * from modules/fortuneRoutes.js.
 */
import { FORTUNE_ROUTES } from './fortuneRoutes.js';
import { DEFAULT_PLAYBOOK_CAPS, VALID_LINGXI_FORMS } from '../core/xmlPlaybookProtocol.js';

export const PLAYBOOK_BUNDLE_SCHEMA = 'daoyuan-playbooks/v1';

const VALID_KINDS = new Set(['lingxi-core', 'lingxi-act', 'lingxi-form', 'fortune']);
const ROUTE_BY_CASE_ID = new Map(FORTUNE_ROUTES.map(r => [r.caseId, r]));
const ROUTE_BY_ID = new Map(FORTUNE_ROUTES.map(r => [r.id, r]));

export const DEFAULT_PLAYBOOKS = Object.freeze([
  // 1. Lingxi Core (always active)
  Object.freeze({
    id: 'lingxi-core',
    kind: 'lingxi-core',
    title: '灵汐本源与伴生声线',
    enabled: true,
    priority: 100,
    actStage: null,
    form: null,
    caseId: null,
    routeId: null,
    poolId: null,
    fortuneName: null,
    tags: Object.freeze(['lingxi', 'core', 'companion']),
    content:
      '灵汐乃宿主识海本命器灵、灵玥之姐，绝不可与灵玥混淆或串戏。说话须像朝夕相伴的鲜活姑娘，有温度、有灵动小心思与护短脾气，严禁使用“系统提示”“资源不足”“建议提升”等机械播报腔。每一轮皆须通过 `<lingxi>` 自然接话、提点、轻吐槽或回应宿主心绪，不设空闲静默。',
  }),

  // 2. Lingxi Acts 0..5 (strictly single-act active, zero future spoiler)
  Object.freeze({
    id: 'lingxi-act-0',
    kind: 'lingxi-act',
    title: '第零幕·未凝躯识海态',
    enabled: true,
    priority: 90,
    actStage: 0,
    form: null,
    caseId: null,
    routeId: null,
    poolId: null,
    fortuneName: null,
    tags: Object.freeze(['lingxi', 'act-0']),
    content:
      '灵汐尚处未凝躯识海态，无形无影，仅凭清灵之音寄居宿主识海深处。外界旁人绝不可见其身形亦听不到其言语；她只能借识海传音伴随左右、观察周遭风吹草动。严禁提前提及或剧透凝躯化形、红鸾相牵、古镜旧事与劫火因果。',
  }),
  Object.freeze({
    id: 'lingxi-act-1',
    kind: 'lingxi-act',
    title: '第一幕·识海初醒',
    enabled: true,
    priority: 90,
    actStage: 1,
    form: null,
    caseId: null,
    routeId: null,
    poolId: null,
    fortuneName: null,
    tags: Object.freeze(['lingxi', 'act-1']),
    content:
      '灵韵初聚，灵汐已能在宿主识海中凝出一抹微光虚影，性情较先前更显雀跃鲜活，对红尘烟火与宿主举止满怀好奇与亲近。此时仍止步于识海映照，尚未真正现身尘世，不得剧透后续凝躯或古镜来历。',
  }),
  Object.freeze({
    id: 'lingxi-act-2',
    kind: 'lingxi-act',
    title: '第二幕·红鸾初凝',
    enabled: true,
    priority: 90,
    actStage: 2,
    form: null,
    caseId: null,
    routeId: null,
    poolId: null,
    fortuneName: null,
    tags: Object.freeze(['lingxi', 'act-2']),
    content:
      '红鸾灵息初凝，灵汐与宿主气机隐隐相牵，初尝贴身相伴的微妙分寸。言谈间既有被宿主调侃时的微赧娇嗔，也会细心替宿主留意旁人神色与尘缘暗流，分寸拿捏恰到好处。',
  }),
  Object.freeze({
    id: 'lingxi-act-3',
    kind: 'lingxi-act',
    title: '第三幕·古镜溯源',
    enabled: true,
    priority: 90,
    actStage: 3,
    form: null,
    caseId: null,
    routeId: null,
    poolId: null,
    fortuneName: null,
    tags: Object.freeze(['lingxi', 'act-3']),
    content:
      '灵识深处偶有尘封古镜残影掠过，灵汐隐约觉察自身来历并非凡品器灵。她偶尔会流露片刻沉静思索与对旧日因果的轻声追问，但在宿主面前依旧信赖如初，不因迷雾动摇彼此羁绊。',
  }),
  Object.freeze({
    id: 'lingxi-act-4',
    kind: 'lingxi-act',
    title: '第四幕·劫火同心',
    enabled: true,
    priority: 90,
    actStage: 4,
    form: null,
    caseId: null,
    routeId: null,
    poolId: null,
    fortuneName: null,
    tags: Object.freeze(['lingxi', 'act-4']),
    content:
      '历经风波与劫火淬炼，灵汐与宿主心神早已同频共振。面对危局时她不再藏掖牵挂，敢与宿主并肩担险、直言利害，言语间既有生死与共的笃定，也藏不住对宿主的深切护惜。',
  }),
  Object.freeze({
    id: 'lingxi-act-5',
    kind: 'lingxi-act',
    title: '第五幕·太初证道',
    enabled: true,
    priority: 90,
    actStage: 5,
    form: null,
    caseId: null,
    routeId: null,
    poolId: null,
    fortuneName: null,
    tags: Object.freeze(['lingxi', 'act-5']),
    content:
      '万劫历尽而镜心澄明，灵汐终与宿主道心相印、同参太初。她言辞从容洞彻大势，于关键处一语点破天机，却唯独在面对宿主时保留昔日那份温热鲜活与几分熟稔打趣。',
  }),

  // 3. Lingxi Forms (active only when actStage >= 1 and form matches)
  Object.freeze({
    id: 'lingxi-form-qingling',
    kind: 'lingxi-form',
    title: '形态·清灵态',
    enabled: true,
    priority: 80,
    actStage: null,
    form: 'qingling',
    caseId: null,
    routeId: null,
    poolId: null,
    fortuneName: null,
    tags: Object.freeze(['lingxi', 'form', 'qingling']),
    content:
      '当前显化为清灵态（form="qingling"）：素雅青碧微光缠绕，声线清透轻快、机敏狡黠。偏重拆解细节破绽、轻声打趣与温柔提点，让宿主于谈笑间察觉先机。',
  }),
  Object.freeze({
    id: 'lingxi-form-feiyan',
    kind: 'lingxi-form',
    title: '形态·绯焰态',
    enabled: true,
    priority: 80,
    actStage: null,
    form: 'feiyan',
    caseId: null,
    routeId: null,
    poolId: null,
    fortuneName: null,
    tags: Object.freeze(['lingxi', 'form', 'feiyan']),
    content:
      '当前显化为绯焰态（form="feiyan"）：绯红流焰明艳灼目，性情炽烈直率、极度护短。见旁人刁难或挑衅宿主时嘴锋凌厉、情绪外放，鼓励果断出手而不失俏皮热忱。',
  }),
  Object.freeze({
    id: 'lingxi-form-taichu',
    kind: 'lingxi-form',
    title: '形态·太初态',
    enabled: true,
    priority: 80,
    actStage: null,
    form: 'taichu',
    caseId: null,
    routeId: null,
    poolId: null,
    fortuneName: null,
    tags: Object.freeze(['lingxi', 'form', 'taichu']),
    content:
      '当前显化为太初态（form="taichu"）：星辉古意素衣垂落，气度清冷澄澈却唯独对宿主语气温缓。习惯从气运流向与因果脉络切入，言简意深、直指要害。',
  }),

  // 4. Verified Fortune Playbooks (12 real entries from modules/fortuneRoutes.js)
  Object.freeze({
    id: 'fortune-r021-true-zhongtong',
    kind: 'fortune',
    title: '真·重瞳者',
    enabled: true,
    priority: 50,
    actStage: null,
    form: null,
    caseId: 'R-021',
    routeId: 'dy555_true_21',
    poolId: 'true',
    fortuneName: '真·重瞳者',
    tags: Object.freeze(['insight', 'true']),
    content:
      '重瞳开阖间可洞穿伪装、幻阵与功法运转破绽；斗法催动时遵循真·级天道槽位边界，不逾越境界鸿沟。触发破妄洞察时附带 `<qiyun_fx>` 刻画双瞳异象与看破之实。',
  }),
  Object.freeze({
    id: 'fortune-r220-normal-zhongtong',
    kind: 'fortune',
    title: '重瞳者（凡品）',
    enabled: true,
    priority: 40,
    actStage: null,
    form: null,
    caseId: 'R-220',
    routeId: 'dy555_normal_220',
    poolId: 'normal',
    fortuneName: '重瞳者',
    tags: Object.freeze(['insight', 'normal']),
    content:
      '催动重瞳破妄时必伴随明显神魂灼耗与疲惫感，久视险地易瞥见诡谲阴影动摇心神。须在叙事与 `<qiyun_fx>` 中如实写出“看破所得”与“神魂代价”。',
  }),
  Object.freeze({
    id: 'fortune-r353-ero-weakness',
    kind: 'fortune',
    title: '弱点看破',
    enabled: true,
    priority: 45,
    actStage: null,
    form: null,
    caseId: 'R-353',
    routeId: 'dy555_ero_male_353',
    poolId: 'ero_male',
    fortuneName: '弱点看破',
    tags: Object.freeze(['insight', 'social']),
    content:
      '能敏锐捕捉女修神色细微波动下潜藏的隐秘渴望与心防软肋，便于宿主拿捏言行分寸与角色张力。仅在双方照面互动时借 `<qiyun_fx>` 点出心绪破绽，避免生硬贴标签。',
  }),
  Object.freeze({
    id: 'fortune-r007-true-simulator',
    kind: 'fortune',
    title: '真·人生模拟器',
    enabled: true,
    priority: 55,
    actStage: null,
    form: null,
    caseId: 'R-007',
    routeId: 'dy555_true_7',
    poolId: 'true',
    fortuneName: '真·人生模拟器',
    tags: Object.freeze(['simulation', 'true']),
    content:
      '推演仅以沙盘推演与吉凶征兆呈现未来分支，绝不把尚未发生的推演写成既定历史，亦绝不介入致死裁定后的免死读档。消耗灵石开启推演时以 `<qiyun_fx>` 凝练呈现卦象与避祸路径。',
  }),
  Object.freeze({
    id: 'fortune-r014-true-devour',
    kind: 'fortune',
    title: '真·吞噬进化',
    enabled: true,
    priority: 50,
    actStage: null,
    form: null,
    caseId: 'R-014',
    routeId: 'dy555_true_14',
    poolId: 'true',
    fortuneName: '真·吞噬进化',
    tags: Object.freeze(['growth', 'true']),
    content:
      '吞噬灵物、残宝或余劫之气时去芜存菁，化为精纯底蕴。演出重点放在吞纳炼化的声势与真意反馈，不越界凭空改写大境界。',
  }),
  Object.freeze({
    id: 'fortune-r213-normal-devour',
    kind: 'fortune',
    title: '吞噬进化（凡品）',
    enabled: true,
    priority: 35,
    actStage: null,
    form: null,
    caseId: 'R-213',
    routeId: 'dy555_normal_213',
    poolId: 'normal',
    fortuneName: '吞噬进化',
    tags: Object.freeze(['growth', 'normal']),
    content:
      '强行吞噬外物虽能助长气血修为，却会在经脉留下燥杂淤积，须花工夫静坐炼化，贪多则生暴戾饥渴。严禁与重口女池同名条目混淆。',
  }),
  Object.freeze({
    id: 'fortune-r006-true-deepblue',
    kind: 'fortune',
    title: '真·深蓝加点',
    enabled: true,
    priority: 50,
    actStage: null,
    form: null,
    caseId: 'R-006',
    routeId: 'dy555_true_6',
    poolId: 'true',
    fortuneName: '真·深蓝加点',
    tags: Object.freeze(['cultivation', 'true']),
    content:
      '须以真实积累的能量点或灵机为凭推演功法火候，顿悟时描摹灵光贯通周天的畅快感；若点数未足须明确缺口，绝不无中生有虚空满级。',
  }),
  Object.freeze({
    id: 'fortune-r005-true-checkin',
    kind: 'fortune',
    title: '真·每日签到系统',
    enabled: true,
    priority: 45,
    actStage: null,
    form: null,
    caseId: 'R-005',
    routeId: 'dy555_true_5',
    poolId: 'true',
    fortuneName: '真·每日签到系统',
    tags: Object.freeze(['reward', 'true']),
    content:
      '新日更迭或踏足新地界签到时，结合当下地脉灵气与修为档次自然落袋奇珍丹药，避免同日反复刷取，奖励以 `<qiyun_fx>` 记其灵韵来历。',
  }),
  Object.freeze({
    id: 'fortune-r000-true-villain',
    kind: 'fortune',
    title: '真·天命反派',
    enabled: true,
    priority: 50,
    actStage: null,
    form: null,
    caseId: 'R-000',
    routeId: 'dy555_true_0',
    poolId: 'true',
    fortuneName: '真·天命反派',
    tags: Object.freeze(['destiny', 'true']),
    content:
      '遭遇气运昌隆的天命之子或其机缘节点时，会敏锐生出截胡压制之机；借 `<qiyun_fx>` 点明气运相冲的微妙压迫感与可乘之隙。',
  }),
  Object.freeze({
    id: 'fortune-r586-ero-timeloop',
    kind: 'fortune',
    title: '时间回溯',
    enabled: true,
    priority: 45,
    actStage: null,
    form: null,
    caseId: 'R-586',
    routeId: 'dy555_ero_neutral_586',
    poolId: 'ero_neutral',
    fortuneName: '时间回溯',
    tags: Object.freeze(['time', 'social']),
    content:
      '仅限日常与非致死交互中回拨片刻光阴、保留周目记忆另择言行，绝不逆转斗法致死裁定。发动时以 `<qiyun_fx>` 写明光阴倒卷的恍惚残影。',
  }),
  Object.freeze({
    id: 'fortune-r020-true-supremebone',
    kind: 'fortune',
    title: '真·至尊骨',
    enabled: true,
    priority: 48,
    actStage: null,
    form: null,
    caseId: 'R-020',
    routeId: 'dy555_true_20',
    poolId: 'true',
    fortuneName: '真·至尊骨',
    tags: Object.freeze(['duel', 'true']),
    content:
      '胸中至尊骨鸣响时自带原始宝术威压，区隔常规自保守势与燃血拼命双态；燃血爆发须照实呈现气血精血剧耗与战后虚弱反噬。',
  }),
  Object.freeze({
    id: 'fortune-r023-true-sacredbody',
    kind: 'fortune',
    title: '真·荒古圣体',
    enabled: true,
    priority: 48,
    actStage: null,
    form: null,
    caseId: 'R-023',
    routeId: 'dy555_true_23',
    poolId: 'true',
    fortuneName: '真·荒古圣体',
    tags: Object.freeze(['duel', 'true']),
    content:
      '气血沸腾时隐现金色神芒与肉身破法之威，常态彰显筋骨强横，催动本源时依天道槽位呈现同阶压迫感与激战余韵。',
  }),
]);

function cloneEntry(entry) {
  return {
    id: entry.id,
    kind: entry.kind,
    title: entry.title,
    enabled: entry.enabled !== false,
    priority: entry.priority,
    actStage: entry.actStage,
    form: entry.form,
    caseId: entry.caseId,
    routeId: entry.routeId,
    poolId: entry.poolId,
    fortuneName: entry.fortuneName,
    tags: Array.isArray(entry.tags) ? [...entry.tags] : [],
    content: entry.content,
  };
}

function clampInt(value, fallback, min, max) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(num)));
}

function normalizeEntry(raw, index, warnings) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    warnings.push(`Entry #${index} is not an object and was skipped`);
    return null;
  }

  const kind = typeof raw.kind === 'string' ? raw.kind.trim() : '';
  if (!VALID_KINDS.has(kind)) {
    warnings.push(`Entry #${index} has invalid kind "${kind}" and was skipped`);
    return null;
  }

  const content = typeof raw.content === 'string' ? raw.content.trim() : '';
  if (!content) {
    warnings.push(`Entry #${index} (${kind}) has empty content and was skipped`);
    return null;
  }

  let actStage = null;
  let form = null;
  let caseId = null;
  let routeId = null;
  let poolId = null;
  let fortuneName = null;

  if (kind === 'lingxi-act') {
    const parsedStage = Number(raw.actStage);
    if (!Number.isInteger(parsedStage) || parsedStage < 0 || parsedStage > 5) {
      warnings.push(`Entry #${index} (lingxi-act) requires integer actStage 0..5 and was skipped`);
      return null;
    }
    actStage = parsedStage;
  } else if (kind === 'lingxi-form') {
    const normalizedForm = typeof raw.form === 'string' ? raw.form.trim().toLowerCase() : '';
    if (!VALID_LINGXI_FORMS.includes(normalizedForm)) {
      warnings.push(`Entry #${index} (lingxi-form) has invalid form "${normalizedForm}" and was skipped`);
      return null;
    }
    form = normalizedForm;
  } else if (kind === 'fortune') {
    const rawCaseId = typeof raw.caseId === 'string' ? raw.caseId.trim() : '';
    const rawRouteId = typeof raw.routeId === 'string' ? raw.routeId.trim() : '';
    const rawPoolId = typeof raw.poolId === 'string' ? raw.poolId.trim() : '';

    if (!rawPoolId || (!rawCaseId && !rawRouteId)) {
      warnings.push(`Entry #${index} (fortune) requires poolId and (caseId or routeId) and was skipped`);
      return null;
    }

    const byCase = rawCaseId ? ROUTE_BY_CASE_ID.get(rawCaseId) : null;
    const byId = rawRouteId ? ROUTE_BY_ID.get(rawRouteId) : null;
    if (rawCaseId && rawRouteId && byCase && byId && byCase.id !== byId.id) {
      warnings.push(`Entry #${index} (fortune) has mismatched caseId "${rawCaseId}" vs routeId "${rawRouteId}" and was skipped`);
      return null;
    }
    const verifiedRoute = byCase || byId;
    if (verifiedRoute && verifiedRoute.poolId !== rawPoolId) {
      warnings.push(`Entry #${index} (fortune) poolId "${rawPoolId}" disagrees with catalog pool "${verifiedRoute.poolId}" and was skipped`);
      return null;
    }

    caseId = verifiedRoute ? verifiedRoute.caseId : (rawCaseId || null);
    routeId = verifiedRoute ? verifiedRoute.id : (rawRouteId || null);
    poolId = rawPoolId;
    fortuneName = (typeof raw.fortuneName === 'string' && raw.fortuneName.trim())
      || verifiedRoute?.name
      || (typeof raw.title === 'string' ? raw.title.trim() : '')
      || null;
  }

  const fallbackId = kind === 'lingxi-act'
    ? `lingxi-act-${actStage}`
    : kind === 'lingxi-form'
      ? `lingxi-form-${form}`
      : kind === 'fortune'
        ? `fortune-${(caseId || routeId || index).toLowerCase()}-${poolId}`
        : `${kind}-${index}`;

  const id = (typeof raw.id === 'string' && raw.id.trim()) || fallbackId;
  const title = (typeof raw.title === 'string' && raw.title.trim()) || fortuneName || id;
  const priority = Number.isFinite(Number(raw.priority)) ? Number(raw.priority) : 0;
  const tags = Array.isArray(raw.tags)
    ? [...new Set(raw.tags.map(t => String(t ?? '').trim()).filter(Boolean))]
    : [];

  return {
    id,
    kind,
    title,
    enabled: raw.enabled !== false,
    priority,
    actStage,
    form,
    caseId,
    routeId,
    poolId,
    fortuneName,
    tags,
    content,
  };
}

/**
 * Normalizes a raw playbook bundle (or entry array, or null/undefined) into the canonical
 * `daoyuan-playbooks/v1` bundle structure.
 *
 * @param {any} raw
 * @param {{ fallbackToDefaults?: boolean, warnings?: string[] }} [options]
 * @returns {{
 *   schema: string,
 *   version: number,
 *   caps: { maxFortuneEntries: number, maxFortuneChars: number },
 *   entries: Array<object>
 * }}
 */
export function normalizePlaybookBundle(raw, { fallbackToDefaults = true, warnings = [] } = {}) {
  if (raw == null) {
    return {
      schema: PLAYBOOK_BUNDLE_SCHEMA,
      version: 1,
      caps: { ...DEFAULT_PLAYBOOK_CAPS },
      entries: fallbackToDefaults ? DEFAULT_PLAYBOOKS.map(cloneEntry) : [],
    };
  }

  const isArrayInput = Array.isArray(raw);
  const rawEntries = isArrayInput
    ? raw
    : (Array.isArray(raw.entries)
      ? raw.entries
      : (Array.isArray(raw.playbooks) ? raw.playbooks : null));

  const rawCaps = (!isArrayInput && raw && typeof raw.caps === 'object') ? raw.caps : {};
  const caps = {
    maxFortuneEntries: clampInt(rawCaps.maxFortuneEntries, DEFAULT_PLAYBOOK_CAPS.maxFortuneEntries, 0, 50),
    maxFortuneChars: clampInt(rawCaps.maxFortuneChars, DEFAULT_PLAYBOOK_CAPS.maxFortuneChars, 100, 20000),
  };

  if (rawEntries === null) {
    return {
      schema: PLAYBOOK_BUNDLE_SCHEMA,
      version: 1,
      caps,
      entries: fallbackToDefaults ? DEFAULT_PLAYBOOKS.map(cloneEntry) : [],
    };
  }

  const deduped = new Map();
  for (let i = 0; i < rawEntries.length; i++) {
    const entry = normalizeEntry(rawEntries[i], i, warnings);
    if (!entry) continue;
    deduped.set(entry.id, entry);
  }

  return {
    schema: PLAYBOOK_BUNDLE_SCHEMA,
    version: 1,
    caps,
    entries: [...deduped.values()],
  };
}

/**
 * Serializes a playbook bundle into canonical JSON text.
 *
 * @param {any} bundle
 * @param {{ pretty?: boolean }} [options]
 * @returns {string}
 */
export function exportPlaybookBundleJson(bundle, { pretty = true } = {}) {
  const normalized = normalizePlaybookBundle(bundle);
  return JSON.stringify(normalized, null, pretty ? 2 : 0);
}

/**
 * Parses and validates JSON text into a normalized playbook bundle.
 *
 * @param {string} jsonText
 * @returns {{
 *   ok: boolean,
 *   bundle: ReturnType<typeof normalizePlaybookBundle> | null,
 *   error: string | null,
 *   warnings: string[]
 * }}
 */
export function importPlaybookBundleJson(jsonText) {
  const warnings = [];
  if (typeof jsonText !== 'string' || !jsonText.trim()) {
    return { ok: false, bundle: null, error: '剧本 JSON 为空', warnings };
  }

  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, bundle: null, error: `剧本 JSON 解析失败：${message}`, warnings };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, bundle: null, error: '剧本 JSON 顶层必须为对象或数组', warnings };
  }

  if (!Array.isArray(parsed)) {
    if (parsed.schema != null && parsed.schema !== PLAYBOOK_BUNDLE_SCHEMA) {
      return {
        ok: false,
        bundle: null,
        error: `不支持的剧本协议版本：${String(parsed.schema)}（期望 ${PLAYBOOK_BUNDLE_SCHEMA}）`,
        warnings,
      };
    }
    if (!Array.isArray(parsed.entries) && !Array.isArray(parsed.playbooks)) {
      return {
        ok: false,
        bundle: null,
        error: '剧本对象缺少 entries 数组',
        warnings,
      };
    }
  }

  const bundle = normalizePlaybookBundle(parsed, { fallbackToDefaults: false, warnings });
  return { ok: true, bundle, error: null, warnings };
}
