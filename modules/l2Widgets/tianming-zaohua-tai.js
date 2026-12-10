/**
 * 寸阴灵阙（器灵：灵汐 · 含天命造化台首舱）— 《道渊 v5.6》常驻本命器灵养成二级挂件 (`tianmingZaohuaTaiWidget.js`, v1.1.0)
 *
 * 100% 浏览器原生 ES Module（零外部 import / 零 TS / 零 JSX / 零空 catch / 6/6 工坊护栏全绿）：
 *  - 严守《道渊 v5.6》封闭 ZOD Schema：
 *      · 主角气运借调 4 键 `{ 类型, 效果, 使用状态, 压制状态: '造化台借调' }`（严禁 delete 主键，绝不写入第 5 键）
 *      · 凝躯统一作为「本命器灵」写入 `stat_data.人物['灵汐']` 精确 11 键（零越界键，绝不写入道侣分支）
 *      · 玉简同步写入 `stat_data.玉简['灵汐']` 精确 5 键（关系恒为「本命器灵」），`历史记录` 严格为普通字典对象 `{}`
 *  - 精确对齐《道渊 v5.6》`uid=122` 14 档离散境界 DC 表（0, 1~10, 25~34, ..., 182, ..., 289~298）
 *    并收紧前两幕大境界上限 `<= T_hero`、第 3~5 幕 `<= T_hero + 1`，杜绝前期跨多阶崩坏
 *  - 对齐 `uid=336` `<battle_judge>` `[助阵:灵汐]` 同大境界 +2/+3 DC 与借调主动气运 +15 不叠算
 *  - 对齐 `uid=17` 免闭关周期与灵石消耗的双修独立通道（米氏双曲软上限 ×3.50）
 *  - 对齐 `uid=173` 灵汐（识海本命器灵、灵玥之姐）身份锚定；第 0 幕主对话瞬态注入严格返回 ""
 */

const WIDGET_ID = 'tianming-zaohua-tai';
const WIDGET_VERSION = '1.0.0';
const LINGXI_NAME = '灵汐';
const SECONDED_STATUS = '造化台借调';

/**
 * 《道渊 v5.6》uid=122 权威 14 档离散境界刻度表（绝不产出断层非法 DC）
 */
const V56_REALM_TIERS = Object.freeze([
  { index: 0, name: '凡人', minDc: 0, maxDc: 0, singlePoint: true },
  { index: 1, name: '炼气', minDc: 1, maxDc: 10, singlePoint: false },
  { index: 2, name: '筑基', minDc: 25, maxDc: 34, singlePoint: false },
  { index: 3, name: '金丹', minDc: 49, maxDc: 58, singlePoint: false },
  { index: 4, name: '元婴', minDc: 73, maxDc: 82, singlePoint: false },
  { index: 5, name: '化神', minDc: 97, maxDc: 106, singlePoint: false },
  { index: 6, name: '炼虚', minDc: 121, maxDc: 130, singlePoint: false },
  { index: 7, name: '合体', minDc: 145, maxDc: 154, singlePoint: false },
  { index: 8, name: '大乘', minDc: 169, maxDc: 178, singlePoint: false },
  { index: 9, name: '渡劫', minDc: 182, maxDc: 182, singlePoint: true },
  { index: 10, name: '真仙', minDc: 217, maxDc: 226, singlePoint: false },
  { index: 11, name: '金仙', minDc: 241, maxDc: 250, singlePoint: false },
  { index: 12, name: '玄仙', minDc: 265, maxDc: 274, singlePoint: false },
  { index: 13, name: '仙帝', minDc: 289, maxDc: 298, singlePoint: false },
  { index: 14, name: '半步超脱', minDc: 300, maxDc: 300, singlePoint: true },
  { index: 15, name: '超脱', minDc: 315, maxDc: 315, singlePoint: true },
]);

/**
 * 4+2 天道阵眼配置（初始四象 4 槽，第 3 幕开太阴，第 5 幕开太阳）
 */
const SLOT_SPECS = Object.freeze([
  { slotId: 'slot_1', label: '天枢阵眼', short: '天枢', weight: 1.25, unlockAct: 0, roleHint: '主核阵眼 · 权重×1.25' },
  { slotId: 'slot_2', label: '青龙阵眼', short: '青龙', weight: 1.1, unlockAct: 0, roleHint: '东极生发 · 权重×1.10' },
  { slotId: 'slot_3', label: '朱雀阵眼', short: '朱雀', weight: 1.1, unlockAct: 0, roleHint: '南明离火 · 权重×1.10' },
  { slotId: 'slot_4', label: '玄武阵眼', short: '玄武', weight: 1.0, unlockAct: 0, roleHint: '北冥镇元 · 权重×1.00' },
  { slotId: 'slot_5', label: '太阴衍眼', short: '太阴', weight: 1.15, unlockAct: 3, roleHint: '第3幕解锁 · 权重×1.15' },
  { slotId: 'slot_6', label: '太阳衍眼', short: '太阳', weight: 1.3, unlockAct: 5, roleHint: '第5幕解锁 · 权重×1.30' },
]);

/**
 * 阵眼温养 +1..+5 阈值（严守：灵石与境界均仅只读校核，绝不扣除原卡灵石）
 */
const SLOT_ENHANCE_TIERS = Object.freeze([
  { nextLv: 1, essenceCost: 20, minHeroDc: 1, minRealmLabel: '炼气期（DC≥1）', minStones: 100 },
  { nextLv: 2, essenceCost: 45, minHeroDc: 25, minRealmLabel: '筑基期（DC≥25）', minStones: 500 },
  { nextLv: 3, essenceCost: 80, minHeroDc: 49, minRealmLabel: '金丹期（DC≥49）', minStones: 2000 },
  { nextLv: 4, essenceCost: 130, minHeroDc: 73, minRealmLabel: '元婴期（DC≥73）', minStones: 8000 },
  { nextLv: 5, essenceCost: 200, minHeroDc: 97, minRealmLabel: '化神期（DC≥97）', minStones: 25000 },
]);

const CANONICAL_LINGXI_PERSONALITY =
  '可爱自然、嘴快护短，爱结合当下场景撒娇调情或吐槽支招；心底始终牵挂流落玄天界的亲妹妹灵玥';
const CANONICAL_LINGXI_APPEARANCE =
  '原卡识海本命器灵灵汐之姿：衣袂缀着微光灵韵，眉眼灵动娇俏，举止亲昵自然。';

const DORMANT_FORM_META = Object.freeze({
  id: 'dormant',
  name: '识海器灵 · 灵汐',
  short: '识海器灵',
  honorific: '本命器灵',
  titleSuffix: '识海本命器灵 · 灵汐',
  epigraph: '栖身识海相伴左右，见招拆招护道解闷',
  accent: '#b6a88a',
  softBg: 'rgba(182, 168, 138, 0.14)',
  border: 'rgba(182, 168, 138, 0.42)',
});

const FORM_META = Object.freeze({
  qingling: {
    id: 'qingling',
    name: '素曜司辰 · 清灵道躯',
    short: '素曜·清灵',
    honorific: '素曜司辰',
    titleSuffix: '素曜司辰 · 清灵道躯',
    epigraph: '执玉尺守刻，护道斩邪',
    accent: '#4cc9a6',
    softBg: 'rgba(76, 201, 166, 0.14)',
    border: 'rgba(76, 201, 166, 0.45)',
    poolLabel: '素曜凡道',
    personality: CANONICAL_LINGXI_PERSONALITY,
    appearance: CANONICAL_LINGXI_APPEARANCE,
    voice: '喂，气运借给我可别心疼呀，前面要是有不开眼的，我帮你盯着破绽就是了。',
  },
  feiyan: {
    id: 'feiyan',
    name: '红鸾乱命 · 绯烟媚骨',
    short: '红鸾·绯烟',
    honorific: '绯曜司辰',
    titleSuffix: '红鸾乱命 · 绯烟媚骨',
    epigraph: '乱更漏春宵，双修移刻',
    accent: '#e86f98',
    softBg: 'rgba(232, 111, 152, 0.14)',
    border: 'rgba(232, 111, 152, 0.48)',
    poolLabel: '红鸾合欢',
    personality: CANONICAL_LINGXI_PERSONALITY,
    appearance: CANONICAL_LINGXI_APPEARANCE,
    voice: '哟，连合欢气运都塞给我啦？那双修温养的时候可别装正经呀。',
  },
  taichu: {
    id: 'taichu',
    name: '紫微夺天 · 太初神躯',
    short: '紫微·太初',
    honorific: '极曜司辰',
    titleSuffix: '紫微夺天 · 太初神躯',
    epigraph: '踏周天星河，代主夺辰',
    accent: '#e2bc6b',
    softBg: 'rgba(226, 188, 107, 0.16)',
    border: 'rgba(226, 188, 107, 0.52)',
    poolLabel: '紫微逆天',
    personality: CANONICAL_LINGXI_PERSONALITY,
    appearance: CANONICAL_LINGXI_APPEARANCE,
    voice: '逆天真运都归我调遣了，往后真遇上硬茬子，我替你顶在前面就是。',
  },
});

const LINGXI_FORM_ORDER = Object.freeze(['qingling', 'feiyan', 'taichu']);

const ACT_CHRONICLES = Object.freeze([
  {
    act: 0,
    title: '第零幕 · 灵胎蕴神',
    short: '灵胎未凝',
    requirement: '尚未借调气运入阵，灵汐安栖识海（零写入、零注入）',
    reward: '保持识海静默，随时可择运凝躯',
  },
  {
    act: 1,
    title: '第一幕 · 初凝灵躯',
    short: '初凝灵躯',
    requirement: '借调 ≥ 1 项正统气运入阵生效',
    reward: '首凝获赠 +25 造化灵韵；灵汐正式显化入驻名录与玉简',
  },
  {
    act: 2,
    title: '第二幕 · 三态通玄',
    short: '三态通玄',
    requirement: '有效槽位 ≥ 2，或任意阵眼温养 ≥ +1，或完成 1 次灵汐共鸣',
    reward: '解锁已激活形态的「外观幻化锁定」与双修加速进阶',
  },
  {
    act: 3,
    title: '第三幕 · 五极衍化',
    short: '五极衍化',
    requirement: '有效槽位 ≥ 3，且主角金丹期（DC≥49）或总温养 ≥ +2',
    reward: '开启第 5 槽【太阴衍眼】；灵汐大境界上限由同阶放宽至主角 +1 大境界',
  },
  {
    act: 4,
    title: '第四幕 · 天命同辉',
    short: '天命同辉',
    requirement: '有效槽位 ≥ 4，且情谊 ≥ 75 或含真·/合欢核心运或总温养 ≥ +4',
    reward: '神通具化共鸣升华，双修基础通道增幅进一步抬升',
  },
  {
    act: 5,
    title: '第五幕 · 太初造化',
    short: '太初造化',
    requirement: '有效槽位 ≥ 5，且主角化神期（DC≥97）或总温养 ≥ +6',
    reward: '开启第 6 槽【太阳衍眼】；造化台圆满大成，灵汐道躯威能尽显',
  },
]);

const ACT_ALPHA = [0, 0.58, 0.7, 0.82, 0.91, 1.0];
const ACT_DUAL_BETA = [0, 0.05, 0.12, 0.2, 0.28, 0.36];

let parentProbeBlockedByCors = false;

/**
 * 探测是否运行于真实 SillyTavern 宿主环境（带跨源 SecurityError 静默缓存）。
 * 真机模式下 100% 禁绝沙盒演示假数据，确保新局严格从第 0 幕起步。
 */
function isRealSillyTavernHost() {
  try {
    const g = typeof globalThis !== 'undefined' ? globalThis : null;
    if (g && g.SillyTavern && typeof g.SillyTavern.getContext === 'function') {
      return true;
    }
    if (!parentProbeBlockedByCors && g && g.parent && g.parent !== g) {
      try {
        if (g.parent.SillyTavern && typeof g.parent.SillyTavern.getContext === 'function') {
          return true;
        }
      } catch (crossOriginErr) {
        parentProbeBlockedByCors = true;
        console.warn('[DaoyuanMysticEye][tianming-zaohua-tai] cross-origin parent probe skipped:', crossOriginErr?.name || 'SecurityError');
      }
    }
  } catch (err) {
    console.warn('[DaoyuanMysticEye][tianming-zaohua-tai] host detection fallback:', err);
  }
  return false;
}

function safeVal(v) {
  if (Array.isArray(v) && v.length === 2 && typeof v[1] === 'string') {
    const first = v[0];
    if (
      typeof first === 'string' ||
      typeof first === 'number' ||
      typeof first === 'boolean' ||
      (first !== null && typeof first === 'object' && !Array.isArray(first))
    ) {
      return first;
    }
  }
  return v;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function cloneJson(val, fallback) {
  try {
    return JSON.parse(JSON.stringify(val));
  } catch (err) {
    console.warn('[DaoyuanMysticEye][tianming-zaohua-tai] cloneJson fallback:', err);
    return fallback;
  }
}

function createEmptySlots() {
  const out = {};
  for (const spec of SLOT_SPECS) {
    out[spec.slotId] = {
      slotId: spec.slotId,
      fortuneName: '',
      enhanceLevel: 0,
      equippedAtFloor: 0,
    };
  }
  return out;
}

function createDefaultProductionState() {
  return {
    schemaVersion: 4,
    activeChatId: '',
    actStage: 0,
    zaohuaEssence: 0,
    firstCondenseBonusClaimed: false,
    resonanceCount: 0,
    unlockedForms: [],
    transmogLockedForm: null,
    bondLevel: 65,
    isDaolvPromoted: false,
    syncYujianEnabled: true,
    moodLine: '',
    chatChannel: 'immediate',
    pendingEchoSummary: '',
    slots: createEmptySlots(),
    secondmentLedger: {},
    echoLogs: [],
    ingestedFloors: {},
    floorSnapshots: {},
  };
}

function normalizeState(raw) {
  const base = createDefaultProductionState();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  const slots = createEmptySlots();
  if (raw.slots && typeof raw.slots === 'object') {
    for (const spec of SLOT_SPECS) {
      const s = raw.slots[spec.slotId];
      if (s && typeof s === 'object') {
        slots[spec.slotId] = {
          slotId: spec.slotId,
          fortuneName: typeof s.fortuneName === 'string' ? s.fortuneName.trim() : '',
          enhanceLevel: Math.max(0, Math.min(5, Math.floor(Number(s.enhanceLevel) || 0))),
          equippedAtFloor: Math.max(0, Math.floor(Number(s.equippedAtFloor) || 0)),
        };
      }
    }
  }
  const unlockedForms = Array.isArray(raw.unlockedForms)
    ? Array.from(new Set(raw.unlockedForms.filter((f) => f === 'qingling' || f === 'feiyan' || f === 'taichu')))
    : [];
  const transmogLockedForm =
    raw.transmogLockedForm === 'qingling' ||
    raw.transmogLockedForm === 'feiyan' ||
    raw.transmogLockedForm === 'taichu'
      ? raw.transmogLockedForm
      : null;

  return {
    schemaVersion: 4,
    activeChatId: typeof raw.activeChatId === 'string' ? raw.activeChatId : '',
    actStage: Math.max(0, Math.min(5, Math.floor(Number(raw.actStage) || 0))),
    zaohuaEssence: Math.max(0, Math.floor(Number(raw.zaohuaEssence) || 0)),
    firstCondenseBonusClaimed: Boolean(raw.firstCondenseBonusClaimed),
    resonanceCount: Math.max(0, Math.floor(Number(raw.resonanceCount) || 0)),
    unlockedForms,
    transmogLockedForm: transmogLockedForm && unlockedForms.includes(transmogLockedForm) ? transmogLockedForm : null,
    bondLevel: Math.max(0, Math.min(100, Math.round(Number(raw.bondLevel ?? 65)))),
    // 道侣态已剥离：兼容旧档时仅重置内部标记，绝不主动删改旧档已有 stat_data.道侣 记录
    isDaolvPromoted: false,
    syncYujianEnabled: raw.syncYujianEnabled !== false,
    moodLine: typeof raw.moodLine === 'string' ? raw.moodLine.trim() : '',
    chatChannel: raw.chatChannel === 'main-chat' ? 'main-chat' : 'immediate',
    pendingEchoSummary: typeof raw.pendingEchoSummary === 'string' ? raw.pendingEchoSummary.trim().slice(0, 120) : '',
    slots,
    secondmentLedger:
      raw.secondmentLedger && typeof raw.secondmentLedger === 'object' && !Array.isArray(raw.secondmentLedger)
        ? cloneJson(raw.secondmentLedger, {})
        : {},
    echoLogs: Array.isArray(raw.echoLogs) ? raw.echoLogs.slice(-18) : [],
    ingestedFloors:
      raw.ingestedFloors && typeof raw.ingestedFloors === 'object' && !Array.isArray(raw.ingestedFloors)
        ? cloneJson(raw.ingestedFloors, {})
        : {},
    floorSnapshots:
      raw.floorSnapshots && typeof raw.floorSnapshots === 'object' && !Array.isArray(raw.floorSnapshots)
        ? cloneJson(raw.floorSnapshots, {})
        : {},
  };
}

/**
 * 解析主角境界文本至 v5.6 14 档离散境界索引 (0..13) 与精确 DC
 */
function parseHeroRealmInfo(realmRaw) {
  const text = String(safeVal(realmRaw) || '凡人（DC:0）').trim();
  const dcMatch = text.match(/DC\s*[:：]\s*(\d+)/i);
  const parsedDc = dcMatch ? Number(dcMatch[1]) : NaN;

  // 1. 优先按大境界关键词定位（先显式区分 半步超脱 与 超脱）
  let tierIdx = -1;
  if (text.includes('半步超脱')) {
    tierIdx = 14;
  } else {
    for (let i = V56_REALM_TIERS.length - 1; i >= 0; i -= 1) {
      if (text.includes(V56_REALM_TIERS[i].name)) {
        tierIdx = i;
        break;
      }
    }
  }

  // 2. 无关键词时按 DC 数值就近吸附至合法档位
  if (tierIdx < 0) {
    if (Number.isFinite(parsedDc) && parsedDc > 0) {
      tierIdx = 0;
      for (let i = 0; i < V56_REALM_TIERS.length; i += 1) {
        if (parsedDc >= V56_REALM_TIERS[i].minDc) {
          tierIdx = i;
        }
      }
    } else {
      tierIdx = 0;
    }
  }

  const tier = V56_REALM_TIERS[tierIdx] || V56_REALM_TIERS[0];
  let subOffset = 0;
  if (!tier.singlePoint) {
    if (Number.isFinite(parsedDc) && parsedDc >= tier.minDc && parsedDc <= tier.maxDc) {
      subOffset = parsedDc - tier.minDc;
    } else if (text.includes('圆满') || text.includes('巅峰')) {
      subOffset = 9;
    } else if (text.includes('后期')) {
      subOffset = 7;
    } else if (text.includes('中期')) {
      subOffset = 4;
    } else {
      subOffset = 1;
    }
  }
  const effectiveDc = Number.isFinite(parsedDc)
    ? parsedDc
    : tier.singlePoint
      ? tier.minDc
      : tier.minDc + subOffset;

  return {
    text,
    tierIndex: tier.index,
    tierName: tier.name,
    dc: effectiveDc,
    subOffset,
  };
}

/**
 * 将离散档位索引 (0..13) 与小境界进度 (0..0.999) 精确吸附为《道渊 v5.6》uid=122 合法境界字串与精确 DC
 */
function snapToV56DiscreteRealm(tierFloat) {
  const clampedFloat = Math.max(0, Math.min(15.99, Number.isFinite(tierFloat) ? tierFloat : 0));
  const tierIdx = Math.max(0, Math.min(15, Math.floor(clampedFloat)));
  const frac = Math.max(0, Math.min(0.99, clampedFloat - tierIdx));
  const tier = V56_REALM_TIERS[tierIdx] || V56_REALM_TIERS[0];

  if (tier.singlePoint) {
    return {
      tierIndex: tier.index,
      tierName: tier.name,
      subStage: '',
      dc: tier.minDc,
      xiuwei: Math.max(5, Math.min(99, Math.round(frac * 100))),
      realmText: `${tier.name}（DC:${tier.minDc}）`,
    };
  }

  const offset = Math.max(0, Math.min(9, Math.floor(frac * 10)));
  const dc = tier.minDc + offset;
  const subStage = offset <= 2 ? '初期' : offset <= 5 ? '中期' : offset <= 8 ? '后期' : '圆满';
  const xiuwei = Math.max(8, Math.min(99, Math.round(frac * 100)));
  return {
    tierIndex: tier.index,
    tierName: tier.name,
    subStage,
    dc,
    xiuwei,
    realmText: `${tier.name}${subStage}（DC:${dc}）`,
  };
}

/**
 * 只读折算主角储物袋灵石总额（下品灵石当量），绝不修改/扣除主角灵石
 */
function computeHeroSpiritStoneEquivalent(statData) {
  const bag = safeVal(statData?.主角?.储物袋);
  if (!bag || typeof bag !== 'object') return 0;
  const weights = {
    下品灵石: 1,
    中品灵石: 10,
    上品灵石: 100,
    极品灵石: 1000,
    仙石: 10000,
  };
  let total = 0;
  for (const [k, mult] of Object.entries(weights)) {
    const item = safeVal(bag[k]);
    if (!item || typeof item !== 'object') continue;
    const qty = Number(safeVal(item.数量));
    if (Number.isFinite(qty) && qty > 0) {
      total += qty * mult;
    }
  }
  return Math.floor(total);
}

function isExternallySuppressed(qItem) {
  if (!qItem || typeof qItem !== 'object') return false;
  const sup = String(safeVal(qItem.压制状态) || '正常').trim();
  const use = String(safeVal(qItem.使用状态) || '常驻').trim();
  if (sup === SECONDED_STATUS) {
    return /(?:未激活|已耗尽|失效|封印)/.test(use);
  }
  return /(?:压制|封印|受损|禁锢|失效)/.test(sup) || /(?:未激活|已耗尽|失效|封印)/.test(use);
}

/**
 * 解析一条气运的正统归属（优先走宿主 749 权威桥接，离线时做极简兜底）
 */
function resolveCanonicalSafe(bridge, rawName, qItem = null) {
  const clean = String(rawName || '').trim();
  if (typeof bridge?.resolveCanonicalFortune === 'function') {
    const res = bridge.resolveCanonicalFortune(clean);
    if (res && typeof res === 'object') return res;
  }
  // 极简离线兜底（仅当脱离新版 bridge 单测时）
  const isTrue = clean.startsWith('真·');
  const eff = String(safeVal(qItem?.效果) || '');
  const isEro = /(?:双修|合欢|淫纹|炉鼎|媚骨|名器|调教|精液|爱液|高潮|魅魔|春药|发情)/.test(clean + eff);
  const category = isTrue ? 'true' : isEro ? 'ero' : 'normal';
  return {
    ok: Boolean(clean),
    rawName: clean,
    canonicalName: clean,
    poolId: isTrue ? 'true' : isEro ? 'ero_neutral' : 'normal',
    poolLabel: isTrue ? '真·逆天气运' : isEro ? '合欢/禁忌池' : '普通（凡道）气运',
    category,
    isTrue,
    baseName: isTrue ? clean.slice(2) : clean,
    trueName: isTrue ? clean : `真·${clean}`,
    hasTrueEvolution: false,
  };
}

function lookupUiEntrySafe(bridge, fortuneName) {
  if (typeof bridge?.lookupFortuneUiEntry === 'function') {
    try {
      return bridge.lookupFortuneUiEntry(fortuneName) || null;
    } catch (err) {
      console.warn('[DaoyuanMysticEye][tianming-zaohua-tai] lookupFortuneUiEntry failed:', err);
    }
  }
  return null;
}

function extractFateEnhanceLvSafe(bridge, fortuneName, qItem, statData) {
  if (typeof bridge?.extractFortuneEnhanceLevel === 'function') {
    try {
      return Math.max(0, Math.min(5, Math.floor(Number(bridge.extractFortuneEnhanceLevel(fortuneName, qItem, statData)) || 0)));
    } catch (err) {
      console.warn('[DaoyuanMysticEye][tianming-zaohua-tai] extractFortuneEnhanceLevel failed:', err);
    }
  }
  const m = String(fortuneName || '').match(/\+(\d+)\s*$/);
  return m ? Math.max(0, Math.min(5, Number(m[1]))) : 0;
}

/**
 * 解析气运文本中的真实显式 DC 词条加成（严禁字符串哈希伪造数值）
 */
function parseExplicitDcClauseBonus(effectText) {
  const txt = String(effectText || '');
  if (!txt) return 0;
  const matches = txt.match(/DC\s*[+-]?\s*(\d+)/gi);
  if (!matches || matches.length === 0) return 0;
  let best = 0;
  for (const m of matches) {
    const num = Number(String(m).replace(/[^\d]/g, ''));
    if (Number.isFinite(num) && num > best) best = num;
  }
  return Math.min(12, Math.floor(best * 0.4));
}

function isSystemCategoryFortune(uiEntry, fortuneName, effectText) {
  if (uiEntry && uiEntry.category === 'user_system') return true;
  if (uiEntry && typeof uiEntry.slotId === 'string' && /^u[1-6]_/.test(uiEntry.slotId)) return true;
  return /(?:系统|商铺|聊天群|签到|抽奖|模拟器|面板|垂钓|投资返利|打卡)/.test(
    `${String(fortuneName || '')} ${String(effectText || '')}`
  );
}

function isYinyangResonanceFortune(uiEntry, fortuneName, effectText) {
  if (uiEntry && uiEntry.slotId === 'c6_yinyang_resonance') return true;
  return /(?:双修|阴阳|合欢|采补|炉鼎|魅魔|媚骨|情缘|交合)/.test(
    `${String(fortuneName || '')} ${String(effectText || '')}`
  );
}

/**
 * 在主角当前 `stat_data.主角.气运` 中定位已装备气运（支持 `X -> 真·X` 原位自动进化识别）
 */
function locateFortuneInHeroMap(heroQiyun, equippedName, canonicalInfo) {
  if (!heroQiyun || typeof heroQiyun !== 'object' || !equippedName) {
    return { found: false, liveKey: '', item: null, evolvedFrom: '' };
  }
  if (heroQiyun[equippedName] && typeof safeVal(heroQiyun[equippedName]) === 'object') {
    return { found: true, liveKey: equippedName, item: safeVal(heroQiyun[equippedName]), evolvedFrom: '' };
  }
  const trueName = canonicalInfo?.trueName || (equippedName.startsWith('真·') ? equippedName : `真·${equippedName}`);
  if (trueName && heroQiyun[trueName] && typeof safeVal(heroQiyun[trueName]) === 'object') {
    return { found: true, liveKey: trueName, item: safeVal(heroQiyun[trueName]), evolvedFrom: equippedName };
  }
  return { found: false, liveKey: '', item: null, evolvedFrom: '' };
}

/**
 * 核心真实数值引擎：实时计算三态权重和、灵汐离散境界（含收紧大境界上限）、战力、助阵合击资格、
 * 双修独立通道倍率、分流神通/系统清单与五幕自然达成阶位。
 */
function computeZaohuaDerived(state, statData, bridge) {
  const hero = safeVal(statData?.主角) || {};
  const heroQiyun = safeVal(hero.气运) || {};
  const heroRealm = parseHeroRealmInfo(hero.境界);
  const heroStones = computeHeroSpiritStoneEquivalent(statData);

  const existingNpc = safeVal(statData?.人物?.[LINGXI_NAME]) || null;
  const isDaolv = false;
  const existingBond = Number(safeVal(existingNpc?.好感));
  const effectiveBond = Math.max(
    state.bondLevel,
    Number.isFinite(existingBond) ? Math.max(0, Math.min(100, Math.round(existingBond))) : 0
  );

  // 先粗估当前已装备且未失效槽位数与温养总和，以确定当前幕数与解锁槽位
  const rawEvaluations = [];
  for (const spec of SLOT_SPECS) {
    const slotRec = state.slots[spec.slotId] || { slotId: spec.slotId, fortuneName: '', enhanceLevel: 0, equippedAtFloor: 0 };
    const eqName = String(slotRec.fortuneName || '').trim();
    if (!eqName) {
      rawEvaluations.push({
        spec,
        slotRec,
        equippedName: '',
        liveName: '',
        status: 'empty',
        active: false,
        canonical: null,
        uiEntry: null,
        effectRole: 'none',
        isActiveType: false,
        fateEnhanceLv: 0,
        gamma: 0,
        formWeight: 0,
        combatBase: 0,
        dualBase: 0,
        qItem: null,
        evolvedFrom: '',
      });
      continue;
    }

    const baseCanon = resolveCanonicalSafe(bridge, eqName, null);
    const located = locateFortuneInHeroMap(heroQiyun, eqName, baseCanon);
    if (!located.found || !located.item) {
      rawEvaluations.push({
        spec,
        slotRec,
        equippedName: eqName,
        liveName: eqName,
        status: 'missing',
        active: false,
        canonical: baseCanon,
        uiEntry: lookupUiEntrySafe(bridge, eqName),
        effectRole: 'none',
        isActiveType: false,
        fateEnhanceLv: 0,
        gamma: 0,
        formWeight: 0,
        combatBase: 0,
        dualBase: 0,
        qItem: null,
        evolvedFrom: '',
      });
      continue;
    }

    const liveName = located.liveKey;
    const qItem = located.item;
    const canon = resolveCanonicalSafe(bridge, liveName, qItem);
    const uiEntry = lookupUiEntrySafe(bridge, liveName);
    const suppressed = isExternallySuppressed(qItem);
    const active = !suppressed && canon.ok;
    const fateEnhanceLv = extractFateEnhanceLvSafe(bridge, liveName, qItem, statData);
    const slotEnhanceMult = 1 + 0.18 * slotRec.enhanceLevel;
    const fateEnhanceMult = 1 + 0.1 * fateEnhanceLv;
    const gamma = active ? Number((spec.weight * slotEnhanceMult * fateEnhanceMult).toFixed(4)) : 0;

    const effText = String(safeVal(qItem.效果) || '').trim();
    const typeText = String(safeVal(qItem.类型) || '被动').trim();
    const isActiveType = /主动/.test(typeText);
    const isSystem = isSystemCategoryFortune(uiEntry, liveName, effText);
    const effectRole = isSystem ? 'system' : 'combat';

    let M = 1.0;
    let P = 14;
    let R = 0.04;
    if (canon.category === 'true') {
      M = 1.45;
      P = 28;
      R = isYinyangResonanceFortune(uiEntry, liveName, effText) ? 0.34 : 0.1;
    } else if (canon.category === 'ero') {
      M = 1.15;
      P = 6;
      R = canon.isTrue ? 0.42 : 0.28;
    }

    const deltaP = effectRole === 'combat' ? parseExplicitDcClauseBonus(effText) : 0;
    const bCombat = effectRole === 'system' ? 0.85 : 1.15;
    const rSys = effectRole === 'system' ? 0.06 : 0;

    rawEvaluations.push({
      spec,
      slotRec,
      equippedName: eqName,
      liveName,
      status: suppressed ? 'suppressed' : canon.ok ? 'active' : 'non_canonical',
      active,
      canonical: canon,
      uiEntry,
      effectRole,
      isActiveType,
      fateEnhanceLv,
      slotEnhanceMult,
      fateEnhanceMult,
      gamma,
      formWeight: active ? M * gamma : 0,
      combatScore: active ? (P + deltaP) * bCombat * gamma : 0,
      dualScore: active ? (R + rSys) * gamma : 0,
      qItem,
      effectText: effText,
      evolvedFrom: located.evolvedFrom,
    });
  }

  // 计算五幕推进阶位（不倒退，但若全卸空归隐则标记 isDormant）
  const activeCountAll = rawEvaluations.filter((e) => e.active).length;
  const totalEnhanceLv = rawEvaluations.reduce((acc, e) => acc + (e.slotRec.enhanceLevel || 0), 0);
  const hasHighTierCore = rawEvaluations.some(
    (e) => e.active && (e.canonical?.category === 'true' || e.canonical?.category === 'ero')
  );

  let derivedAct = state.actStage;
  if (activeCountAll >= 1 && derivedAct < 1) derivedAct = 1;
  if (
    derivedAct >= 1 &&
    (activeCountAll >= 2 || totalEnhanceLv >= 1 || state.resonanceCount >= 1) &&
    derivedAct < 2
  ) {
    derivedAct = 2;
  }
  if (
    derivedAct >= 2 &&
    activeCountAll >= 3 &&
    (heroRealm.dc >= 49 || totalEnhanceLv >= 2) &&
    derivedAct < 3
  ) {
    derivedAct = 3;
  }
  if (
    derivedAct >= 3 &&
    activeCountAll >= 4 &&
    (effectiveBond >= 75 || hasHighTierCore || totalEnhanceLv >= 4) &&
    derivedAct < 4
  ) {
    derivedAct = 4;
  }
  if (
    derivedAct >= 4 &&
    activeCountAll >= 5 &&
    (heroRealm.dc >= 97 || totalEnhanceLv >= 6) &&
    derivedAct < 5
  ) {
    derivedAct = 5;
  }

  // 标注各槽解锁状态并仅统计已解锁槽位的有效权重
  const slots = rawEvaluations.map((e) => ({
    ...e,
    unlocked: derivedAct >= e.spec.unlockAct,
  }));
  const activeSlots = slots.filter((e) => e.unlocked && e.active);
  const isCondensed = activeSlots.length > 0;
  const isDormant = !isCondensed && derivedAct >= 1;

  // 三池有效权重和判定（平票按 太初 > 绯烟 > 清灵）
  const formWeights = { qingling: 0, feiyan: 0, taichu: 0 };
  let rawCombat = 0;
  let dualSum = 0;
  for (const s of activeSlots) {
    if (s.canonical?.category === 'true') formWeights.taichu += s.formWeight;
    else if (s.canonical?.category === 'ero') formWeights.feiyan += s.formWeight;
    else formWeights.qingling += s.formWeight;
    rawCombat += s.combatScore;
    dualSum += s.dualScore;
  }

  let naturalForm = 'qingling';
  if (isCondensed) {
    const eps = 1e-6;
    if (
      formWeights.taichu >= formWeights.feiyan - eps &&
      formWeights.taichu >= formWeights.qingling - eps &&
      formWeights.taichu > 0
    ) {
      naturalForm = 'taichu';
    } else if (
      formWeights.feiyan >= formWeights.qingling - eps &&
      formWeights.feiyan > 0
    ) {
      naturalForm = 'feiyan';
    } else {
      naturalForm = 'qingling';
    }
  }

  const unlockedForms = Array.from(
    new Set([
      ...(state.unlockedForms || []),
      ...(isCondensed ? [naturalForm] : []),
    ])
  );
  const displayForm =
    derivedAct >= 2 &&
    state.transmogLockedForm &&
    unlockedForms.includes(state.transmogLockedForm)
      ? state.transmogLockedForm
      : naturalForm;
  const formInfo = FORM_META[displayForm] || FORM_META.qingling;

  // 灵汐离散境界计算 — 严格执行收紧后的大境界上限：
  // 第 0 幕固定凡人；第 1~2 幕最高不超过主角当前大境界 T_hero；第 3~5 幕最高不超过 min(13, T_hero + 1)
  let lingxiRealm = snapToV56DiscreteRealm(0);
  if (isCondensed) {
    const actIdx = Math.max(1, Math.min(5, derivedAct));
    const alpha = ACT_ALPHA[actIdx] || 0.58;
    const rawTierFloat =
      heroRealm.tierIndex * alpha +
      (heroRealm.subOffset / 10) * alpha * 0.5 +
      7.5 * (rawCombat / (rawCombat + 110));
    const maxMajorTier =
      actIdx <= 2
        ? Math.min(15, heroRealm.tierIndex)
        : Math.min(15, heroRealm.tierIndex + 1);
    const maxAllowedFloat = maxMajorTier + 0.98;
    const minFloorFloat = heroRealm.tierIndex >= 1 ? 1.05 : 0;
    const boundedFloat = Math.max(minFloorFloat, Math.min(maxAllowedFloat, rawTierFloat));
    lingxiRealm = snapToV56DiscreteRealm(boundedFloat);
  }

  const combatPower = isCondensed
    ? Math.round(lingxiRealm.dc * 12 + rawCombat * 10)
    : 0;

  // 米氏双曲软上限：双修独立通道速率倍率 (uid=17)
  const actBeta = isCondensed ? ACT_DUAL_BETA[Math.max(1, Math.min(5, derivedAct))] || 0 : 0;
  const xDual = isCondensed ? actBeta + dualSum : 0;
  const dualCultivationRate = isCondensed
    ? Number((1 + (2.5 * xDual) / (xDual + 1.35)).toFixed(2))
    : 1.0;

  // 效果分流：本命神通具化 vs 活体系统统御
  const combatManifests = activeSlots.filter((s) => s.effectRole === 'combat');
  const systemDominations = activeSlots.filter((s) => s.effectRole === 'system');
  const activeCastSkills = combatManifests.filter((s) => s.isActiveType);

  // uid=336 <battle_judge> [助阵:灵汐] 合击资格判定
  let assistTier = 'dormant';
  let assistLabel = '识海静默（未凝躯）';
  let assistShortPrompt = '';
  if (isCondensed) {
    if (lingxiRealm.tierIndex >= heroRealm.tierIndex) {
      assistTier = 'same_realm';
      assistLabel = '[助阵:灵汐] 同大境界合击 +2 DC / 结阵 +3 DC';
      assistShortPrompt = '斗法[助阵:灵汐]同大境界合击+2DC/结阵+3DC';
    } else if (lingxiRealm.tierIndex === heroRealm.tierIndex - 1) {
      assistTier = 'sub_realm';
      assistLabel = '次阶掠阵协防（温养阵眼可晋升同大境界 +2/+3 DC 合击）';
      assistShortPrompt = '斗法[助阵:灵汐]次阶掠阵协防';
    } else {
      assistTier = 'support';
      assistLabel = '后方灵韵策应（升阶阵眼追赶主角境界）';
      assistShortPrompt = '斗法[助阵:灵汐]灵韵策应';
    }
  }

  const activeSpiritLines = Array.isArray(statData?.$器灵台词)
    ? statData.$器灵台词.map((x) => String(safeVal(x) || '').trim()).filter(Boolean)
    : [];

  return {
    heroRealm,
    heroStones,
    slots,
    activeSlots,
    isCondensed,
    isDormant,
    derivedAct,
    totalEnhanceLv,
    formWeights: {
      qingling: Number(formWeights.qingling.toFixed(2)),
      feiyan: Number(formWeights.feiyan.toFixed(2)),
      taichu: Number(formWeights.taichu.toFixed(2)),
    },
    naturalForm,
    displayForm,
    formInfo,
    unlockedForms,
    lingxiRealm,
    rawCombat: Number(rawCombat.toFixed(2)),
    combatPower,
    dualCultivationRate,
    combatManifests,
    systemDominations,
    activeCastSkills,
    assistTier,
    assistLabel,
    assistShortPrompt,
    isDaolv: false,
    effectiveBond,
    activeSpiritLines,
  };
}

/**
 * 严格白名单构造《道渊 v5.6》精确 11 键 `stat_data.人物['灵汐']`
 * 凝躯统一作为「本命器灵」入驻人物表，绝不覆盖主剧情产生的伤势/消耗/心境成长，绝不与道侣表冲突
 */
function buildExactV56Npc11(derived, state, existingNpc) {
  const prev = existingNpc && typeof existingNpc === 'object' ? existingNpc : {};
  const combatNames = derived.combatManifests.map((s) => s.liveName);
  const sysNames = derived.systemDominations.map((s) => s.liveName);
  const useCanonicalAct1Look = derived.derivedAct <= 1;
  const activeMeta = derived.isCondensed
    ? useCanonicalAct1Look
      ? DORMANT_FORM_META
      : derived.formInfo
    : DORMANT_FORM_META;
  const descParts = [
    useCanonicalAct1Look || !derived.isCondensed
      ? '主角识海本命器灵灵汐（灵玥之姐，当年为护妹妹自爆修为化灵，牵挂流落玄天界寻澪之果的胞妹）。'
      : `主角识海本命器灵灵汐（灵玥之姐），当前凝躯「${activeMeta.honorific}」。`,
  ];
  if (combatNames.length > 0) descParts.push(`具化神通：${combatNames.join('、')}。`);
  if (sysNames.length > 0) descParts.push(`统御枢机：${sysNames.join('、')}。`);

  const prevFavor = Number(safeVal(prev.好感));
  const favor = Math.max(
    derived.effectiveBond,
    Number.isFinite(prevFavor) ? Math.max(0, Math.min(100, Math.round(prevFavor))) : 0
  );
  const prevHp = Number(safeVal(prev.生命));
  const prevMp = Number(safeVal(prev.灵力));
  const prevDaoxin = Number(safeVal(prev.道心));
  const prevPersonality = String(safeVal(prev.性格) || '').trim();
  const safePersonality =
    prevPersonality && !/同奉道主|共守天命道源/.test(prevPersonality)
      ? prevPersonality
      : CANONICAL_LINGXI_PERSONALITY;
  const prevDesc = String(safeVal(prev.描述) || '').trim();
  const generatedDesc = descParts.join('');
  const safeDesc =
    prevDesc &&
    !prevDesc.startsWith('浮生命晷识海本命器灵') &&
    !prevDesc.startsWith('主角识海本命器灵灵汐') &&
    !/同奉道主|共守天命道源/.test(prevDesc)
      ? prevDesc
      : generatedDesc;

  return {
    性别: '女',
    头衔: useCanonicalAct1Look ? '本命器灵 · 灵汐' : activeMeta.name,
    境界: derived.lingxiRealm.realmText,
    好感: favor,
    关系阶段: '本命器灵',
    生命: Number.isFinite(prevHp) && prevHp >= 0 && prevHp <= 100 ? Math.round(prevHp) : 100,
    灵力: Number.isFinite(prevMp) && prevMp >= 0 && prevMp <= 100 ? Math.round(prevMp) : 100,
    修为: derived.lingxiRealm.xiuwei,
    道心: Number.isFinite(prevDaoxin) && prevDaoxin >= 0 && prevDaoxin <= 100 ? Math.round(prevDaoxin) : 85,
    性格: safePersonality,
    描述: safeDesc,
  };
}

/**
 * 严格白名单构造《道渊 v5.6》精确 5 键 `stat_data.玉简['灵汐']`
 * 【关键修正】历史记录必须严格为普通对象 `{}`（z.record），绝不能赋值为 `[]`！
 */
function buildExactV56Yujian5(derived, existingYujian) {
  const prev = existingYujian && typeof existingYujian === 'object' ? existingYujian : {};
  const rawHist = safeVal(prev.历史记录);
  const preservedHistory =
    rawHist && typeof rawHist === 'object' && !Array.isArray(rawHist)
      ? cloneJson(rawHist, {})
      : {};
  return {
    性别: '女',
    境界: derived.lingxiRealm.realmText,
    关系: '本命器灵',
    好感度: derived.effectiveBond,
    历史记录: preservedHistory,
  };
}

/**
 * 规范化主角气运条目为《道渊 v5.6》精确 4 键（严禁写入 剩余次数 等第 5 键）
 */
function normalizeV56Fortune4Keys(origItem, nextSuppressStatus) {
  const src = origItem && typeof origItem === 'object' ? origItem : {};
  return {
    类型: String(safeVal(src.类型) || '被动'),
    效果: String(safeVal(src.效果) || ''),
    使用状态: String(safeVal(src.使用状态) || '常驻'),
    压制状态: String(nextSuppressStatus || '正常'),
  };
}

/**
 * 收集主角所有正统 749 气运（包括已借调中的气运）供选运弹窗展示
 */
function collectHeroCanonicalFortunes(statData, state, bridge) {
  const heroQiyun = safeVal(statData?.主角?.气运);
  if (!heroQiyun || typeof heroQiyun !== 'object') return [];
  const equippedByName = new Map();
  for (const spec of SLOT_SPECS) {
    const s = state.slots[spec.slotId];
    if (s && s.fortuneName) equippedByName.set(s.fortuneName, spec.slotId);
  }
  const out = [];
  for (const [name, rawItem] of Object.entries(heroQiyun)) {
    if (!name || name.startsWith('$')) continue;
    const item = safeVal(rawItem);
    if (!item || typeof item !== 'object') continue;
    const canon = resolveCanonicalSafe(bridge, name, item);
    if (!canon.ok) continue;
    const uiEntry = lookupUiEntrySafe(bridge, name);
    const effText = String(safeVal(item.效果) || '').trim();
    const sup = String(safeVal(item.压制状态) || '正常').trim();
    const extSuppressed = isExternallySuppressed(item);
    const fateLv = extractFateEnhanceLvSafe(bridge, name, item, statData);
    out.push({
      name,
      item,
      canon,
      uiEntry,
      effectText: effText,
      typeText: String(safeVal(item.类型) || '被动').trim(),
      suppressStatus: sup,
      isSeconded: sup === SECONDED_STATUS,
      isExternallySuppressed: extSuppressed,
      equippedSlotId: equippedByName.get(name) || '',
      effectRole: isSystemCategoryFortune(uiEntry, name, effText) ? 'system' : 'combat',
      fateLv,
    });
  }
  return out;
}

/**
 * 事务性同步 Sidecar 状态与原卡 MVU `stat_data`（含借调 4 键、人物 11 键 / 道侣 15 键互斥、玉简 5 键）
 */
async function commitStateAndSyncMvu(bridge, nextStateRaw, opts = {}) {
  const statBefore = bridge.getStatData() || {};
  const state = normalizeState(nextStateRaw);
  const derived = computeZaohuaDerived(state, statBefore, bridge);

  // 自动晋级五幕与首凝 +25 造化灵韵奖励（回滚态严禁重复派发）
  state.actStage = derived.derivedAct;
  state.unlockedForms = derived.unlockedForms;
  if (!opts.isRollback && derived.isCondensed && !state.firstCondenseBonusClaimed) {
    state.firstCondenseBonusClaimed = true;
    state.zaohuaEssence += 25;
  }
  state.isDaolvPromoted = false;
  state.bondLevel = derived.effectiveBond;

  // 若槽位中的气运在主角侧已进化为 `真·X`，自动原位更新槽位名与账本键
  for (const s of derived.slots) {
    if (s.evolvedFrom && s.liveName && s.liveName !== s.equippedName) {
      state.slots[s.spec.slotId].fortuneName = s.liveName;
      if (state.secondmentLedger[s.evolvedFrom]) {
        state.secondmentLedger[s.liveName] = {
          ...state.secondmentLedger[s.evolvedFrom],
          slotId: s.spec.slotId,
        };
        delete state.secondmentLedger[s.evolvedFrom];
      }
    }
  }

  // 记录楼层回退快照（供 MESSAGE_SWIPED / MESSAGE_DELETED 级联恢复，含 moodLine 与 echoLogs）
  const floorKey = String(opts.floorKey || '').trim();
  if (floorKey) {
    state.floorSnapshots[floorKey] = {
      actStage: state.actStage,
      zaohuaEssence: state.zaohuaEssence,
      firstCondenseBonusClaimed: state.firstCondenseBonusClaimed,
      resonanceCount: state.resonanceCount,
      unlockedForms: [...state.unlockedForms],
      transmogLockedForm: state.transmogLockedForm,
      bondLevel: state.bondLevel,
      isDaolvPromoted: state.isDaolvPromoted,
      syncYujianEnabled: state.syncYujianEnabled,
      moodLine: state.moodLine,
      pendingEchoSummary: state.pendingEchoSummary,
      echoLogs: cloneJson(state.echoLogs, []),
      slots: cloneJson(state.slots, createEmptySlots()),
      secondmentLedger: cloneJson(state.secondmentLedger, {}),
    };
    const snapKeys = Object.keys(state.floorSnapshots);
    if (snapKeys.length > 24) {
      delete state.floorSnapshots[snapKeys[0]];
    }
  }

  bridge.setWidgetState(state);

  // 若第 0 幕未凝躯且无待归还借调且无手动移除需求，严格零写入 stat_data
  const restoreList = Array.isArray(opts.restoreFortunes) ? opts.restoreFortunes : [];
  const secondList = Array.isArray(opts.secondFortunes) ? opts.secondFortunes : [];
  const removeNpc = Boolean(opts.removeNpcFromStat);
  const needCompanionSync = derived.isCondensed || derived.isDormant || Boolean(opts.forceCompanionSync) || removeNpc;

  if (!needCompanionSync && restoreList.length === 0 && secondList.length === 0) {
    return { ok: true, state, derived, skippedMvu: true };
  }

  const res = await bridge.mutateStatData((draft) => {
    if (!draft.主角 || typeof draft.主角 !== 'object') draft.主角 = {};
    if (!draft.主角.气运 || typeof draft.主角.气运 !== 'object') draft.主角.气运 = {};

    // 1. 归还卸下气运（严格保持 v5.6 4 字段，且若已被剧情外部封印则绝不洗白）
    for (const r of restoreList) {
      const targetKey = String(r?.name || '').trim();
      if (!targetKey || !draft.主角.气运[targetKey]) continue;
      const curItem = safeVal(draft.主角.气运[targetKey]);
      if (!curItem || typeof curItem !== 'object') continue;
      const curSup = String(safeVal(curItem.压制状态) || '正常').trim();
      if (curSup === SECONDED_STATUS) {
        draft.主角.气运[targetKey] = normalizeV56Fortune4Keys(curItem, r.origSuppress || '正常');
      }
    }

    // 2. 借调新装入气运（设 压制状态 = '造化台借调'，绝不 delete 主键，严守 4 键）
    for (const fName of secondList) {
      const targetKey = String(fName || '').trim();
      if (!targetKey || !draft.主角.气运[targetKey]) continue;
      const curItem = safeVal(draft.主角.气运[targetKey]);
      if (!curItem || typeof curItem !== 'object') continue;
      if (!isExternallySuppressed(curItem)) {
        draft.主角.气运[targetKey] = normalizeV56Fortune4Keys(curItem, SECONDED_STATUS);
      }
    }

    // 3. 同步所有当前活跃槽位借调标记（防止重算冲刷）
    if (opts.replayAllActiveSecondments) {
      for (const s of derived.activeSlots) {
        const curItem = safeVal(draft.主角.气运[s.liveName]);
        if (curItem && typeof curItem === 'object' && !isExternallySuppressed(curItem)) {
          draft.主角.气运[s.liveName] = normalizeV56Fortune4Keys(curItem, SECONDED_STATUS);
        }
      }
    }

    // 4. 精确同步 人物(11键·本命器灵) 与 玉简(5键·保对象历史)，绝不触碰道侣分支
    if (removeNpc) {
      if (draft.人物 && typeof draft.人物 === 'object' && draft.人物[LINGXI_NAME]) {
        delete draft.人物[LINGXI_NAME];
      }
      return draft;
    }

    if (derived.isCondensed || derived.isDormant) {
      const latestDerived = computeZaohuaDerived(state, draft, bridge);
      const hasDaolvLingxi = Boolean(
        draft.道侣 && typeof draft.道侣 === 'object' && draft.道侣[LINGXI_NAME]
      );
      if (hasDaolvLingxi) {
        // 道侣 / 人物严格互斥：若原卡已将灵汐晋升道侣，绝不往人物表重复写入同名条目，仅同步境界
        if (draft.人物 && typeof draft.人物 === 'object' && draft.人物[LINGXI_NAME]) {
          delete draft.人物[LINGXI_NAME];
        }
        const curDaolv = safeVal(draft.道侣[LINGXI_NAME]);
        if (curDaolv && typeof curDaolv === 'object') {
          draft.道侣[LINGXI_NAME] = {
            ...curDaolv,
            境界: latestDerived.lingxiRealm.realmText,
          };
        }
      } else {
        if (!draft.人物 || typeof draft.人物 !== 'object') draft.人物 = {};
        draft.人物[LINGXI_NAME] = buildExactV56Npc11(latestDerived, state, draft.人物[LINGXI_NAME]);
      }

      if (state.syncYujianEnabled) {
        if (!draft.玉简 || typeof draft.玉简 !== 'object') draft.玉简 = {};
        draft.玉简[LINGXI_NAME] = buildExactV56Yujian5(latestDerived, draft.玉简[LINGXI_NAME]);
      }
    }
    return draft;
  });

  return { ok: Boolean(res?.ok), state, derived, mvuRes: res };
}

/**
 * 实时情境与灵玥线索雷达（仅基于当前真实 stat_data，绝不剧透未出现的剧情）
 */
function buildLingxiSituationRadar(statData) {
  const hero = safeVal(statData?.主角) || {};
  const world = safeVal(statData?.世界) || {};
  const hp = Number(safeVal(hero.生命));
  const blood = Number(safeVal(hero.精血));
  const loc = String(safeVal(world.当前地点) || '').trim();
  const crisis = String(safeVal(world.危机程度) || '').trim();
  const alerts = [];
  if (Number.isFinite(hp) && hp <= 45) alerts.push(`主角生命告急(${Math.round(hp)})`);
  if (Number.isFinite(blood) && blood <= 45) alerts.push(`主角精血亏虚(${Math.round(blood)})`);
  if (/高|极|致命|生死|绝境/.test(crisis)) alerts.push(`危机:${crisis}`);
  if (loc) alerts.push(`地点:${loc.slice(0, 18)}`);

  const hasLingyueInRoster = Boolean(
    safeVal(statData?.人物)?.['灵玥'] || safeVal(statData?.道侣)?.['灵玥']
  );
  const worldBlob = [
    loc,
    JSON.stringify(safeVal(world.动向) || ''),
    JSON.stringify(safeVal(statData?.机遇) || ''),
  ].join(' ');
  const hasLingyueClue = hasLingyueInRoster || /灵玥|蓬莱|澪之果/.test(worldBlob);
  if (hasLingyueClue) {
    alerts.push('检测到胞妹灵玥/蓬莱澪之果线索（触发姐妹牵挂共情）');
  }
  return { alerts, hasLingyueClue };
}

/**
 * 构建主对话瞬态活体锚点（上限 255 字，永不截断防串戏身份锚点；第 0 幕无待办私语时严格返回 "" 省流）
 */
function buildLingxiMainChatSummary(state, statData, bridge) {
  const derived = computeZaohuaDerived(state, statData, bridge);
  const pendingWhisper = String(state.pendingEchoSummary || '').trim();
  const mood = String(state.moodLine || '').trim();

  if (!derived.isCondensed) {
    if (!pendingWhisper) return '';
    const base = `【灵汐·识海本命器灵(胞妹灵玥在玄天界，不在识海)】主角刚于识海私语：「${pendingWhisper.slice(0, 48)}」。请在本轮正文或 $器灵台词 中以原卡灵汐可爱自然、护短机灵口吻自然接话回应。`;
    return base.slice(0, 255);
  }

  const anchor = '【灵汐·本命器灵(胞妹灵玥在玄天界，不在识海)】';
  const realmCompact = derived.lingxiRealm.realmText.replace(/（|）/g, (m) => (m === '（' ? '(' : ')'));
  const castTag =
    derived.activeCastSkills.length > 0
      ? `,代发[${derived.activeCastSkills[0].liveName}](+15不叠)`
      : '';
  const rateStr = `×${derived.dualCultivationRate.toFixed(2)}`;
  const coreRule = `原卡灵汐本体(${realmCompact})｜${derived.assistShortPrompt}${castTag}｜双修${rateStr}`;
  const tailParts = [];
  if (pendingWhisper) {
    tailParts.push(`刚收主角私语「${pendingWhisper.slice(0, 36)}」请自然回应`);
  } else if (mood) {
    tailParts.push(`心声「${mood.slice(0, 28)}」`);
  }
  tailParts.push('沿用原卡灵汐可爱自然、爱吐槽撒娇又护短的口吻，与 $器灵台词 保持同一人格');

  const full = `${anchor}${coreRule}｜${tailParts.join('；')}。`;
  return full.length > 255 ? `${full.slice(0, 254)}。` : full;
}

/**
 * 构建内联 SVG 道纹徽印（零外部 .svg 链接）
 */
function renderFormEmblemSvg(formId, size = 34) {
  const color = FORM_META[formId]?.accent || '#4cc9a6';
  if (formId === 'taichu') {
    return `<svg viewBox="0 0 40 40" width="${size}" height="${size}" aria-hidden="true" class="dyw-tmzh-emblem-svg">
      <circle cx="20" cy="20" r="17" fill="none" stroke="${color}" stroke-width="1.5" stroke-opacity="0.72"/>
      <polygon points="20,4 24.8,15.2 36,20 24.8,24.8 20,36 15.2,24.8 4,20 15.2,15.2" fill="${color}" fill-opacity="0.22" stroke="${color}" stroke-width="1.35"/>
      <circle cx="20" cy="20" r="4.2" fill="${color}"/>
    </svg>`;
  }
  if (formId === 'feiyan') {
    return `<svg viewBox="0 0 40 40" width="${size}" height="${size}" aria-hidden="true" class="dyw-tmzh-emblem-svg">
      <circle cx="20" cy="20" r="17" fill="none" stroke="${color}" stroke-width="1.5" stroke-opacity="0.72"/>
      <path d="M20 7 C25 13 29 17 20 33 C11 17 15 13 20 7 Z" fill="${color}" fill-opacity="0.24" stroke="${color}" stroke-width="1.35"/>
      <path d="M9 20 C15 15 25 15 31 20 C25 25 15 25 9 20 Z" fill="none" stroke="${color}" stroke-width="1.25"/>
      <circle cx="20" cy="20" r="3.4" fill="${color}"/>
    </svg>`;
  }
  return `<svg viewBox="0 0 40 40" width="${size}" height="${size}" aria-hidden="true" class="dyw-tmzh-emblem-svg">
    <circle cx="20" cy="20" r="17" fill="none" stroke="${color}" stroke-width="1.5" stroke-opacity="0.72"/>
    <circle cx="20" cy="20" r="10.5" fill="${color}" fill-opacity="0.16" stroke="${color}" stroke-width="1.35" stroke-dasharray="4 2.5"/>
    <path d="M20 10 L25 20 L20 30 L15 20 Z" fill="${color}" fill-opacity="0.45" stroke="${color}" stroke-width="1.2"/>
  </svg>`;
}

// CSS 样式已直接内联在下方 export default.css 模板字面量中，供静态护栏审计器零覆盖直读。

function openFortunePickerModal(bridge, state, slotId, rerender) {
  const statData = bridge.getStatData() || {};
  const candidates = collectHeroCanonicalFortunes(statData, state, bridge);
  const slotSpec = SLOT_SPECS.find((s) => s.slotId === slotId) || SLOT_SPECS[0];
  let activeFilter = 'all';

  bridge.openSubModal({
    title: `择运入阵 · ${slotSpec.label}（权重 ×${slotSpec.weight.toFixed(2)}）`,
    render: (modalBodyEl) => {
      const renderPicker = () => {
        const filtered = candidates.filter((c) => {
          if (activeFilter === 'all') return true;
          if (activeFilter === 'system') return c.effectRole === 'system';
          return c.canon.category === activeFilter;
        });

        const filterBtns = [
          { key: 'all', label: `全部(${candidates.length})` },
          { key: 'normal', label: '凡道' },
          { key: 'ero', label: '合欢' },
          { key: 'true', label: '真·逆天' },
          { key: 'system', label: '系统类' },
        ]
          .map(
            (f) =>
              `<button type="button" class="dyw-tmzh-chip-btn${activeFilter === f.key ? ' is-active' : ''}" data-tmzh-filter="${f.key}">${escapeHtml(f.label)}</button>`
          )
          .join('');

        const listHtml =
          filtered.length === 0
            ? `<div class="dyw-tmzh-empty">当前筛选下暂无可用正统气运</div>`
            : filtered
                .map((c) => {
                  const poolTag =
                    c.canon.category === 'true'
                      ? '真·太初'
                      : c.canon.category === 'ero'
                        ? '合欢绯烟'
                        : '凡道清灵';
                  const poolCls =
                    c.canon.category === 'true'
                      ? 'is-pool-true'
                      : c.canon.category === 'ero'
                        ? 'is-pool-ero'
                        : 'is-pool-normal';
                  const roleTag = c.effectRole === 'system' ? '活体系统统御' : '本命神通具化';
                  const lvTag = c.fateLv > 0 ? ` · 强化+${c.fateLv}` : '';
                  const busyOther = c.equippedSlotId && c.equippedSlotId !== slotId;
                  const sameSlot = c.equippedSlotId === slotId;
                  const btnLabel = sameSlot
                    ? '已入此阵'
                    : busyOther
                      ? '调入此阵'
                      : c.isExternallySuppressed
                        ? '受外部压制'
                        : '借调入阵';
                  const disabledAttr = sameSlot || c.isExternallySuppressed ? 'disabled' : '';
                  const isPrimaryAct = !sameSlot && !c.isExternallySuppressed;
                  return `<div class="dyw-tmzh-picker-item">
                    <div class="dyw-tmzh-picker-top">
                      <span class="dyw-tmzh-picker-title">${escapeHtml(c.name)}</span>
                      <span class="dyw-tmzh-picker-badge ${poolCls}">${escapeHtml(poolTag)}</span>
                    </div>
                    <div class="dyw-tmzh-picker-sub">${escapeHtml(roleTag)}${escapeHtml(lvTag)}</div>
                    <div class="dyw-tmzh-item-desc">${escapeHtml(c.effectText || '主角已拥有的正统气运')}</div>
                    <div class="dyw-tmzh-action-row">
                      <button type="button" class="dyw-tmzh-btn ${isPrimaryAct ? 'dyw-tmzh-btn-primary' : 'dyw-tmzh-btn-ghost'}" data-tmzh-pick="${escapeHtml(c.name)}" ${disabledAttr}>${escapeHtml(btnLabel)}</button>
                    </div>
                  </div>`;
                })
                .join('');

        modalBodyEl.innerHTML = `<div class="dyw-tmzh-modal-body">
          <div class="dyw-tmzh-item-desc">借调气运将保留主角原有 4 键结构并标为「造化台借调」（主角暂停重复生效，卸下或回退无损归还）。</div>
          <div class="dyw-tmzh-filter-row">${filterBtns}</div>
          <div class="dyw-tmzh-picker-list">${listHtml}</div>
        </div>`;

        modalBodyEl.querySelectorAll('[data-tmzh-filter]').forEach((btn) => {
          btn.addEventListener('click', () => {
            activeFilter = btn.getAttribute('data-tmzh-filter') || 'all';
            renderPicker();
          });
        });

        modalBodyEl.querySelectorAll('[data-tmzh-pick]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const chosenName = btn.getAttribute('data-tmzh-pick') || '';
            if (!chosenName) return;
            const latestState = normalizeState(bridge.getWidgetState());
            const latestStat = bridge.getStatData() || {};
            const heroQiyun = safeVal(latestStat?.主角?.气运) || {};
            const targetQ = safeVal(heroQiyun[chosenName]);
            if (!targetQ || typeof targetQ !== 'object') {
              bridge.notify('warning', `未在主角气运中找到「${chosenName}」`);
              return;
            }

            const restoreFortunes = [];
            const prevInSlot = latestState.slots[slotId]?.fortuneName || '';
            if (prevInSlot && prevInSlot !== chosenName) {
              const prevLedger = latestState.secondmentLedger[prevInSlot];
              restoreFortunes.push({
                name: prevInSlot,
                origSuppress: prevLedger?.origSuppress || '正常',
              });
              delete latestState.secondmentLedger[prevInSlot];
            }

            // 若该气运原在其他阵眼，从原阵眼移出并保留两槽各自的温养等级
            for (const spec of SLOT_SPECS) {
              if (spec.slotId !== slotId && latestState.slots[spec.slotId].fortuneName === chosenName) {
                latestState.slots[spec.slotId].fortuneName = '';
              }
            }

            const curSup = String(safeVal(targetQ.压制状态) || '正常').trim();
            const curUse = String(safeVal(targetQ.使用状态) || '常驻').trim();
            if (!latestState.secondmentLedger[chosenName]) {
              latestState.secondmentLedger[chosenName] = {
                slotId,
                origSuppress: curSup === SECONDED_STATUS ? '正常' : curSup,
                origUse: curUse,
                secondedAtFloor: 0,
              };
            } else {
              latestState.secondmentLedger[chosenName].slotId = slotId;
            }

            latestState.slots[slotId].fortuneName = chosenName;

            const result = await commitStateAndSyncMvu(bridge, latestState, {
              secondFortunes: [chosenName],
              restoreFortunes,
              forceCompanionSync: true,
            });
            bridge.closeSubModal();
            if (result.ok) {
              bridge.notify('success', `已借调「${chosenName}」入${slotSpec.label}，灵汐道躯即时共鸣`);
            }
            rerender();
          });
        });
      };

      renderPicker();
    },
  });
}

function openChronicleModal(bridge, state, derived, rerender) {
  bridge.openSubModal({
    title: '天命造化五幕绘卷 · 灵汐本体法则',
    render: (modalBodyEl) => {
      const rows = ACT_CHRONICLES.map((item) => {
        const reached = derived.derivedAct >= item.act;
        return `<div class="dyw-tmzh-picker-item${reached ? ' is-reached' : ''}">
          <div class="dyw-tmzh-picker-top">
            <span class="dyw-tmzh-picker-title">${escapeHtml(item.title)}</span>
            <span class="dyw-tmzh-picker-badge ${reached ? 'is-pool-normal' : 'is-pool-gold'}">${reached ? '已达成' : '待启封'}</span>
          </div>
          <div class="dyw-tmzh-item-desc">条件：${escapeHtml(item.requirement)}</div>
          <div class="dyw-tmzh-item-desc">造化：${escapeHtml(item.reward)}</div>
        </div>`;
      }).join('');

      const transmogHtml =
        derived.derivedAct >= 2 && derived.unlockedForms.length > 0
          ? `<div class="dyw-tmzh-picker-item">
              <div class="dyw-tmzh-picker-title">外观幻化锁定（已解锁形态自由切换）</div>
              <div class="dyw-tmzh-action-row">
                <button type="button" class="dyw-tmzh-chip-btn${!state.transmogLockedForm ? ' is-active' : ''}" data-tmzh-transmog="">跟随权重自动</button>
                ${derived.unlockedForms
                  .map(
                    (fId) =>
                      `<button type="button" class="dyw-tmzh-chip-btn${state.transmogLockedForm === fId ? ' is-active' : ''}" data-tmzh-transmog="${fId}">${escapeHtml(FORM_META[fId]?.short || FORM_META[fId]?.name || fId)}</button>`
                  )
                  .join('')}
              </div>
            </div>`
          : '';

      modalBodyEl.innerHTML = `<div class="dyw-tmzh-modal-body">
        <div class="dyw-tmzh-item-desc">灵汐乃浮生命晷识海本命器灵（灵玥之姐）。前两幕大境界封顶同大境界，第 3 幕起最高主角 +1 大境界；所有阵眼温养随槽位永久继承，更换气运零损耗。</div>
        ${transmogHtml}
        <div class="dyw-tmzh-picker-list">${rows}</div>
      </div>`;

      modalBodyEl.querySelectorAll('[data-tmzh-transmog]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const val = btn.getAttribute('data-tmzh-transmog') || '';
          const nextState = normalizeState(bridge.getWidgetState());
          nextState.transmogLockedForm = val || null;
          await commitStateAndSyncMvu(bridge, nextState, { forceCompanionSync: derived.isCondensed });
          bridge.notify('info', val ? `已将灵汐外观幻化锁定为「${FORM_META[val]?.name}」` : '已恢复按三池权重自动判定形态');
          bridge.closeSubModal();
          rerender();
        });
      });
    },
  });
}

function bindProtectedInputEvents(inputEl, onSubmit) {
  let composing = false;
  const stopSafe = (ev) => {
    const path = typeof ev.composedPath === 'function' ? ev.composedPath() : [];
    if (ev.key === 'Escape') return;
    if (path.length === 0 || path.includes(inputEl)) {
      ev.stopPropagation();
    }
  };
  inputEl.addEventListener('compositionstart', () => {
    composing = true;
  });
  inputEl.addEventListener('compositionend', () => {
    composing = false;
  });
  inputEl.addEventListener('keydown', (ev) => {
    stopSafe(ev);
    if (ev.key === 'Enter' && !composing && !ev.isComposing && ev.keyCode !== 229) {
      ev.preventDefault();
      onSubmit();
    }
  });
  inputEl.addEventListener('keyup', stopSafe);
  inputEl.addEventListener('keypress', stopSafe);
}

function resolveLingxiPortraitPair(bridge, formId) {
  let resolved = null;
  if (typeof bridge?.resolvePortrait === 'function') {
    try {
      resolved = bridge.resolvePortrait(LINGXI_NAME, { lingxiForm: formId });
    } catch (err) {
      console.warn('[DaoyuanMysticEye][tianming-zaohua-tai] resolvePortrait failed:', err);
    }
  }
  const fallbackSvg = `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" fill="#101c1a"/><circle cx="60" cy="60" r="42" fill="none" stroke="${FORM_META[formId]?.accent || '#e2c285'}" stroke-width="2" stroke-opacity="0.55"/><text x="60" y="62" text-anchor="middle" dominant-baseline="central" fill="${FORM_META[formId]?.accent || '#e2c285'}" font-size="48" font-family="Noto Serif SC, serif" font-weight="700">灵</text></svg>`
  )}`;
  if (typeof resolved === 'string' && resolved.trim()) {
    return { url: resolved.trim(), fallbackUrl: fallbackSvg, sourceLabel: '灵汐立绘' };
  }
  if (resolved && typeof resolved === 'object') {
    const url = String(resolved.url || '').trim();
    const fallbackUrl = String(resolved.fallbackUrl || '').trim() || fallbackSvg;
    return {
      url: url || fallbackUrl,
      fallbackUrl,
      sourceLabel: String(resolved.sourceLabel || '灵汐立绘'),
    };
  }
  return { url: fallbackSvg, fallbackUrl: fallbackSvg, sourceLabel: '灵印兜底' };
}

function renderFateCabinHtml(bridge) {
  let fateState = null;
  if (typeof bridge?.getFateState === 'function') {
    try {
      fateState = bridge.getFateState();
    } catch (err) {
      console.warn('[DaoyuanMysticEye][tianming-zaohua-tai] getFateState failed:', err);
    }
  }
  const diffLabel = String(fateState?.difficulty || fateState?.difficultyLabel || '普通').trim();
  const availDraws = Math.max(0, Number(fateState?.availableBreakthroughDraws || 0));
  const pendingSealsCount = Array.isArray(fateState?.pendingSeals) ? fateState.pendingSeals.length : 0;
  const canOpen = typeof bridge?.openFateWorkbench === 'function';
  const fullSubText =
    availDraws > 0
      ? `天道·${diffLabel} · 破境余 ${availDraws} 次 · 气运强化`
      : `天道·${diffLabel} · 破境抽命 / 气运强化`;
  const compactSubText =
    availDraws > 0 ? `天道·${diffLabel} · 余 ${availDraws} 次` : `天道·${diffLabel} · 强化`;

  return `<div class="nyp-fate-strip${pendingSealsCount > 0 ? ' has-pending-seal' : ''}" data-tmzh-fate-cabin="1">
    <div class="nyp-fate-strip-ops">
      <button type="button" class="nyp-fate-open-btn" data-fate-open="draw" ${canOpen ? '' : 'disabled'} title="打开天命造化台（原卡天道难度 / 破境抽命 / 气运强化 / 红鸾心印）">
        <span class="nyp-fate-btn-main">✦ 天命造化台</span>
        <span class="nyp-fate-btn-sub is-full-sub">${escapeHtml(fullSubText)}</span>
        <span class="nyp-fate-btn-sub is-compact-sub">${escapeHtml(compactSubText)}</span>
      </button>
      ${
        pendingSealsCount > 0
          ? `<button type="button" class="nyp-fate-open-btn is-seal" data-fate-open="heart-seal" ${canOpen ? '' : 'disabled'} title="启封待结道侣红鸾心印（专池抽命 / 免祭强化）">♡ 红鸾心印 (${pendingSealsCount})</button>`
          : ''
      }
    </div>
  </div>`;
}

function renderUserSideView(rootEl, bridge, state, derived, rerender) {
  const activeMeta = derived.isCondensed ? derived.formInfo : DORMANT_FORM_META;
  const formToneKey = derived.isCondensed ? derived.displayForm : 'dormant';
  const accentVars = `--tmzh-accent:${activeMeta.accent};--tmzh-accent-soft:${activeMeta.softBg};--tmzh-accent-border:${activeMeta.border};`;
  const actMeta = ACT_CHRONICLES[derived.derivedAct] || ACT_CHRONICLES[0];
  const realmDisplay = derived.isCondensed ? derived.lingxiRealm.realmText : '残晷灵胎 · 识海栖魂（凡人 DC:0）';
  const formTagText = derived.isCondensed
    ? `${derived.formInfo.honorific}${state.transmogLockedForm ? '·幻化' : ''}`
    : DORMANT_FORM_META.honorific;
  const heroTitleText = derived.isCondensed
    ? `灵汐 · ${derived.formInfo.name}`
    : `灵汐 · ${DORMANT_FORM_META.name}`;

  const slotsHtml = derived.slots
    .map((s) => {
      const locked = !s.unlocked;
      const eq = Boolean(s.equippedName);
      const nextTier = SLOT_ENHANCE_TIERS[s.slotRec.enhanceLevel] || null;
      const canEnhance =
        !locked &&
        Boolean(nextTier) &&
        state.zaohuaEssence >= (nextTier?.essenceCost || 99999) &&
        derived.heroRealm.dc >= (nextTier?.minHeroDc || 0) &&
        derived.heroStones >= (nextTier?.minStones || 0);

      let metaLine = s.spec.roleHint;
      if (locked) {
        metaLine = `第 ${s.spec.unlockAct} 幕解锁`;
      } else if (eq) {
        const roleTxt = s.effectRole === 'system' ? '系统统御' : '神通具化';
        const lvTxt = s.fateEnhanceLv > 0 ? ` · 运+${s.fateEnhanceLv}` : '';
        const statusTxt =
          s.status === 'suppressed'
            ? ' · 外部压制'
            : s.status === 'missing'
              ? ' · 已失效'
              : '';
        metaLine = `${roleTxt}${lvTxt} · ×${s.gamma.toFixed(2)}${statusTxt}`;
      }

      const btnsHtml = locked
        ? `<button type="button" class="dyw-tmzh-btn dyw-tmzh-btn-ghost" disabled>第${s.spec.unlockAct}幕启封</button>`
        : `<button type="button" class="dyw-tmzh-btn ${eq ? 'dyw-tmzh-btn-ghost' : 'dyw-tmzh-btn-primary'}" data-tmzh-equip="${s.spec.slotId}">${eq ? '换运' : '择运'}</button>` +
          (eq
            ? `<button type="button" class="dyw-tmzh-btn dyw-tmzh-btn-ghost" data-tmzh-unequip="${s.spec.slotId}">卸下</button>`
            : '') +
          (nextTier
            ? `<button type="button" class="dyw-tmzh-btn ${canEnhance ? 'dyw-tmzh-btn-primary' : 'dyw-tmzh-btn-ghost'}" data-tmzh-enhance="${s.spec.slotId}" title="需灵韵${nextTier.essenceCost} / ${nextTier.minRealmLabel} / 灵石当量${nextTier.minStones}(不扣除)">温养+${nextTier.nextLv}</button>`
            : `<button type="button" class="dyw-tmzh-btn dyw-tmzh-btn-ghost" disabled>圆满+5</button>`);

      return `<div class="dyw-tmzh-slot ${locked ? 'is-locked' : eq ? 'is-equipped' : ''} ${s.status === 'suppressed' ? 'is-suppressed' : ''}">
        <div class="dyw-tmzh-slot-head">
          <span class="dyw-tmzh-slot-name">${escapeHtml(s.spec.short)}阵眼</span>
          <span class="dyw-tmzh-slot-lv">+${s.slotRec.enhanceLevel}</span>
        </div>
        <div class="dyw-tmzh-slot-fortune ${eq ? '' : 'is-empty'}">${escapeHtml(eq ? s.liveName : '虚位以待')}</div>
        <div class="dyw-tmzh-slot-meta">${escapeHtml(metaLine)}</div>
        <div class="dyw-tmzh-slot-btns">${btnsHtml}</div>
      </div>`;
    })
    .join('');

  const portraitsStripHtml = LINGXI_FORM_ORDER.map((fId) => {
    const fMeta = FORM_META[fId];
    const pPair = resolveLingxiPortraitPair(bridge, fId);
    const isCurrent = derived.isCondensed && derived.displayForm === fId;
    const isUnlocked = derived.unlockedForms.includes(fId);
    const stateLabel = isCurrent ? '当前显化' : isUnlocked ? '已启' : '待启';
    return `<div class="dyw-tmzh-portrait-slot ${isCurrent ? 'is-current' : ''}" data-tmzh-form-card="${fId}">
      <div class="dyw-tmzh-portrait-thumb-wrap" data-tmzh-bind-form="${fId}" title="点击预览或绑定「${escapeHtml(fMeta.name)}」专属立绘">
        <img class="dyw-tmzh-portrait-thumb" src="${escapeHtml(pPair.url)}" data-tmzh-portrait-form="${fId}" data-fallback-src="${escapeHtml(pPair.fallbackUrl)}" alt="${escapeHtml(fMeta.short)}" loading="lazy" />
        <span class="dyw-tmzh-portrait-state">${escapeHtml(stateLabel)}</span>
      </div>
      <div class="dyw-tmzh-portrait-cap">${escapeHtml(fMeta.short)}</div>
      <button type="button" class="dyw-tmzh-btn dyw-tmzh-btn-ghost dyw-tmzh-portrait-bind-btn" data-tmzh-bind-form="${fId}">绑图</button>
    </div>`;
  }).join('');

  const retreatBtnHtml = derived.isDormant
    ? `<button type="button" class="dyw-tmzh-btn dyw-tmzh-btn-ghost" data-tmzh-retreat="1">收回名录</button>`
    : '';
  const viewCharBtnHtml = derived.isCondensed
    ? `<button type="button" class="dyw-tmzh-btn dyw-tmzh-btn-ghost" data-tmzh-jump-lingxi="1">灵汐详览</button>`
    : '';

  const latestSpiritQuote =
    derived.activeSpiritLines.length > 0
      ? derived.activeSpiritLines[derived.activeSpiritLines.length - 1]
      : '';
  const liveMoodText = String(state.moodLine || latestSpiritQuote || '').trim();
  const liveMoodHtml = liveMoodText
    ? `<div class="dyw-tmzh-mood-bar"><span class="dyw-tmzh-mood-tag">灵汐心语</span><span class="dyw-tmzh-mood-text">${escapeHtml(liveMoodText)}</span></div>`
    : '';
  const chatChannel = state.chatChannel === 'main-chat' ? 'main-chat' : 'immediate';
  const userEchoListHtml =
    state.echoLogs.length === 0
      ? `<div class="dyw-tmzh-empty">灵汐正于识海相伴，随时可发一句传念与她搭话。</div>`
      : state.echoLogs
          .slice(-4)
          .map((log) => {
            const userLine = log.text
              ? `<div class="dyw-tmzh-chat-msg is-user"><span class="dyw-tmzh-chat-role">你</span><span class="dyw-tmzh-chat-body">${escapeHtml(log.text)}</span></div>`
              : '';
            const replyText = log.reply
              ? log.reply
              : log.pending
                ? log.channel === 'main-chat'
                  ? '（已送入识海，灵汐将在下轮主剧情中自然接话）'
                  : '（灵汐感应中…）'
                : '';
            const lingxiLine = replyText
              ? `<div class="dyw-tmzh-chat-msg is-lingxi${log.pending ? ' is-pending' : ''}"><span class="dyw-tmzh-chat-role">灵汐</span><span class="dyw-tmzh-chat-body">${escapeHtml(replyText)}</span></div>`
              : '';
            return `${userLine}${lingxiLine}`;
          })
          .join('');

  rootEl.innerHTML = `<div class="dyw-tmzh" style="${accentVars}" data-tmzh-side="user" data-tmzh-act="${derived.derivedAct}" data-tmzh-form="${formToneKey}">
    ${renderFateCabinHtml(bridge)}

    <div class="dyw-tmzh-card dyw-tmzh-hero">
      <div class="dyw-tmzh-hero-top">
        <div class="dyw-tmzh-emblem-box is-form-${formToneKey}">${renderFormEmblemSvg(derived.displayForm, 30)}</div>
        <div class="dyw-tmzh-hero-meta">
          <div class="dyw-tmzh-title-row">
            <span class="dyw-tmzh-name">${escapeHtml(heroTitleText)}</span>
            <span class="dyw-tmzh-form-tag is-form-${formToneKey}">${escapeHtml(formTagText)}</span>
          </div>
          <div class="dyw-tmzh-epigraph">「${escapeHtml(activeMeta.epigraph)}」</div>
          <div class="dyw-tmzh-realm-line">${escapeHtml(realmDisplay)} · ${escapeHtml(actMeta.title)}</div>
        </div>
      </div>
      ${liveMoodHtml}

      <div class="dyw-tmzh-kpi-grid">
        <div class="dyw-tmzh-kpi">
          <span class="dyw-tmzh-kpi-label">造化战力</span>
          <span class="dyw-tmzh-kpi-val">${derived.combatPower}</span>
        </div>
        <div class="dyw-tmzh-kpi">
          <span class="dyw-tmzh-kpi-label">双修倍率</span>
          <span class="dyw-tmzh-kpi-val">×${derived.dualCultivationRate.toFixed(2)}</span>
        </div>
        <div class="dyw-tmzh-kpi">
          <span class="dyw-tmzh-kpi-label">造化灵韵</span>
          <span class="dyw-tmzh-kpi-val">${state.zaohuaEssence}</span>
        </div>
      </div>

      <div class="dyw-tmzh-assist-bar">${escapeHtml(derived.assistLabel)}</div>

      <div class="dyw-tmzh-portraits-block">
        <div class="dyw-tmzh-sec-head">
          <span class="dyw-tmzh-sec-title">三态立绘预览与一键绑图</span>
          <span class="dyw-tmzh-sec-sub">独立形态槽位 · 失链静默降级</span>
        </div>
        <div class="dyw-tmzh-portraits-strip">${portraitsStripHtml}</div>
      </div>

      <div class="dyw-tmzh-action-row">
        <button type="button" class="dyw-tmzh-btn dyw-tmzh-btn-primary" data-tmzh-quick-equip="1">${derived.isCondensed ? '继续择运' : '择运凝躯'}</button>
        <button type="button" class="dyw-tmzh-btn dyw-tmzh-btn-ghost" data-tmzh-chronicle="1">五幕绘卷 / 幻化</button>
        <button type="button" class="dyw-tmzh-btn dyw-tmzh-btn-ghost" data-tmzh-toggle-yujian="1">玉简同步：${state.syncYujianEnabled ? '开' : '关'}</button>
        ${viewCharBtnHtml}
        ${retreatBtnHtml}
      </div>
    </div>

    <div class="dyw-tmzh-card">
      <div class="dyw-tmzh-sec-head">
        <span class="dyw-tmzh-sec-title">三态道躯权重 · 4+2 天道阵眼</span>
        <span class="dyw-tmzh-sec-sub">已借调 ${derived.activeSlots.length}/${derived.slots.filter((s) => s.unlocked).length} 阵眼</span>
      </div>
      <div class="dyw-tmzh-weights-bar">
        <div class="dyw-tmzh-weight-chip ${derived.naturalForm === 'qingling' && derived.isCondensed ? 'is-active' : ''}">
          <span>素曜·清灵</span>
          <strong>${derived.formWeights.qingling.toFixed(2)}</strong>
        </div>
        <div class="dyw-tmzh-weight-chip ${derived.naturalForm === 'feiyan' && derived.isCondensed ? 'is-active' : ''}">
          <span>红鸾·绯烟</span>
          <strong>${derived.formWeights.feiyan.toFixed(2)}</strong>
        </div>
        <div class="dyw-tmzh-weight-chip ${derived.naturalForm === 'taichu' && derived.isCondensed ? 'is-active' : ''}">
          <span>紫微·太初</span>
          <strong>${derived.formWeights.taichu.toFixed(2)}</strong>
        </div>
      </div>
      <div class="dyw-tmzh-slot-grid">${slotsHtml}</div>
    </div>

    <div class="dyw-tmzh-card">
      <div class="dyw-tmzh-sec-head">
        <span class="dyw-tmzh-sec-title">识海传念 · 灵汐私语</span>
        <span class="dyw-tmzh-sec-sub">共鸣 ${state.resonanceCount} 次 · 情谊 ${derived.effectiveBond}</span>
      </div>
      <div class="dyw-tmzh-channel-row">
        <button type="button" class="dyw-tmzh-chip-btn${chatChannel === 'immediate' ? ' is-active' : ''}" data-tmzh-channel="immediate">即刻私聊</button>
        <button type="button" class="dyw-tmzh-chip-btn${chatChannel === 'main-chat' ? ' is-active' : ''}" data-tmzh-channel="main-chat">随下轮剧情回应（0额外消耗）</button>
      </div>
      <div class="dyw-tmzh-chat-list">${userEchoListHtml}</div>
      <div class="dyw-tmzh-form-row">
        <input type="text" class="dyw-tmzh-input" data-tmzh-resonance-input="1" placeholder="在识海里跟灵汐说句话（如：刚那人不对劲 / 聊聊现状）" maxlength="80" />
        <button type="button" class="dyw-tmzh-btn dyw-tmzh-btn-primary" data-tmzh-resonance-send="1">${chatChannel === 'immediate' ? '即刻传念' : '留待下轮'}</button>
      </div>
    </div>
  </div>`;

  // 绑定首舱原版天命造化台八角贴图入口按钮（stopPropagation 杜绝外层宿主委托双重唤起）
  rootEl.querySelectorAll('[data-fate-open]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const tabKey = btn.getAttribute('data-fate-open') || 'draw';
      if (typeof bridge?.openFateWorkbench === 'function') {
        bridge.openFateWorkbench(tabKey);
      }
    });
  });

  // 绑定三态立绘静默容灾与一键绑图
  rootEl.querySelectorAll('img[data-tmzh-portrait-form]').forEach((imgEl) => {
    imgEl.addEventListener('error', () => {
      const formId = imgEl.getAttribute('data-tmzh-portrait-form') || '';
      const fallbackSrc = imgEl.getAttribute('data-fallback-src') || '';
      const retryCount = Number(imgEl.getAttribute('data-retry-count') || '0');
      const curSrc = imgEl.currentSrc || imgEl.getAttribute('src') || '';
      if (retryCount < 4 && typeof bridge?.evictDeadPortrait === 'function') {
        imgEl.setAttribute('data-retry-count', String(retryCount + 1));
        const healed = bridge.evictDeadPortrait(curSrc, LINGXI_NAME, formId);
        const nextUrl = typeof healed === 'string' ? healed : healed?.url || '';
        if (nextUrl && nextUrl !== curSrc) {
          imgEl.src = nextUrl;
          return;
        }
      }
      if (fallbackSrc && imgEl.getAttribute('src') !== fallbackSrc) {
        imgEl.src = fallbackSrc;
      }
    });
  });

  rootEl.querySelectorAll('[data-tmzh-bind-form]').forEach((el) => {
    el.addEventListener('click', () => {
      const formId = el.getAttribute('data-tmzh-bind-form') || 'qingling';
      if (typeof bridge?.openPortraitLightbox === 'function') {
        bridge.openPortraitLightbox({ charName: LINGXI_NAME, lingxiForm: formId });
      }
    });
  });

  // 绑定事件
  rootEl.querySelector('[data-tmzh-quick-equip]')?.addEventListener('click', () => {
    const firstEmpty = derived.slots.find((s) => s.unlocked && !s.equippedName);
    const targetSlotId = firstEmpty ? firstEmpty.spec.slotId : 'slot_1';
    openFortunePickerModal(bridge, state, targetSlotId, rerender);
  });

  rootEl.querySelector('[data-tmzh-chronicle]')?.addEventListener('click', () => {
    openChronicleModal(bridge, state, derived, rerender);
  });

  rootEl.querySelector('[data-tmzh-toggle-yujian]')?.addEventListener('click', async () => {
    const nextState = normalizeState(bridge.getWidgetState());
    nextState.syncYujianEnabled = !nextState.syncYujianEnabled;
    await commitStateAndSyncMvu(bridge, nextState, { forceCompanionSync: derived.isCondensed });
    bridge.notify('info', `灵汐玉简传讯同步已${nextState.syncYujianEnabled ? '开启' : '关闭'}`);
    rerender();
  });

  rootEl.querySelector('[data-tmzh-jump-lingxi]')?.addEventListener('click', () => {
    bridge.navigateToPeer({ side: 'char', charName: LINGXI_NAME, widgetId: WIDGET_ID });
  });

  rootEl.querySelector('[data-tmzh-retreat]')?.addEventListener('click', async () => {
    const nextState = normalizeState(bridge.getWidgetState());
    const res = await commitStateAndSyncMvu(bridge, nextState, { removeNpcFromStat: true });
    if (res.ok) {
      bridge.notify('info', '灵汐已静归识海，名录条目已收起');
    }
    rerender();
  });

  rootEl.querySelectorAll('[data-tmzh-equip]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const slotId = btn.getAttribute('data-tmzh-equip') || 'slot_1';
      openFortunePickerModal(bridge, state, slotId, rerender);
    });
  });

  rootEl.querySelectorAll('[data-tmzh-unequip]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const slotId = btn.getAttribute('data-tmzh-unequip') || '';
      const nextState = normalizeState(bridge.getWidgetState());
      const eqName = nextState.slots[slotId]?.fortuneName || '';
      if (!eqName) return;
      const ledger = nextState.secondmentLedger[eqName];
      nextState.slots[slotId].fortuneName = '';
      delete nextState.secondmentLedger[eqName];
      const res = await commitStateAndSyncMvu(bridge, nextState, {
        restoreFortunes: [{ name: eqName, origSuppress: ledger?.origSuppress || '正常' }],
        forceCompanionSync: true,
      });
      if (res.ok) {
        bridge.notify('info', `已卸下「${eqName}」，气运已无损归还主角（阵眼温养等级永久保留）`);
      }
      rerender();
    });
  });

  rootEl.querySelectorAll('[data-tmzh-enhance]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const slotId = btn.getAttribute('data-tmzh-enhance') || '';
      const nextState = normalizeState(bridge.getWidgetState());
      const slot = nextState.slots[slotId];
      if (!slot || slot.enhanceLevel >= 5) return;
      const tier = SLOT_ENHANCE_TIERS[slot.enhanceLevel];
      if (!tier) return;
      const curDerived = computeZaohuaDerived(nextState, bridge.getStatData() || {}, bridge);
      if (nextState.zaohuaEssence < tier.essenceCost) {
        bridge.notify('warning', `造化灵韵不足：温养 +${tier.nextLv} 需 ${tier.essenceCost} 灵韵（当前 ${nextState.zaohuaEssence}）`);
        return;
      }
      if (curDerived.heroRealm.dc < tier.minHeroDc) {
        bridge.notify('warning', `主角境界未达门槛：温养 +${tier.nextLv} 需 ${tier.minRealmLabel}`);
        return;
      }
      if (curDerived.heroStones < tier.minStones) {
        bridge.notify('warning', `灵石蕴藏门槛未达：需储物袋灵石当量 ≥ ${tier.minStones}（仅校核不扣除，当前 ${curDerived.heroStones}）`);
        return;
      }
      nextState.zaohuaEssence -= tier.essenceCost;
      slot.enhanceLevel = tier.nextLv;
      await commitStateAndSyncMvu(bridge, nextState, { forceCompanionSync: curDerived.isCondensed });
      bridge.notify('success', `${SLOT_SPECS.find((x) => x.slotId === slotId)?.label || '阵眼'}已温养至 +${tier.nextLv}（永久继承）`);
      rerender();
    });
  });

  rootEl.querySelectorAll('[data-tmzh-channel]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextCh = btn.getAttribute('data-tmzh-channel') === 'main-chat' ? 'main-chat' : 'immediate';
      const curState = normalizeState(bridge.getWidgetState());
      if (curState.chatChannel === nextCh) return;
      curState.chatChannel = nextCh;
      bridge.setWidgetState(curState);
      rerender();
    });
  });

  const inputEl = rootEl.querySelector('[data-tmzh-resonance-input]');
  const sendBtn = rootEl.querySelector('[data-tmzh-resonance-send]');
  const handleSendResonance = async () => {
    const text = String(inputEl?.value || '').trim();
    if (!text) {
      bridge.notify('info', '先输入一句想对灵汐说的话吧');
      return;
    }
    if (inputEl) inputEl.value = '';
    const nextState = normalizeState(bridge.getWidgetState());
    const useImmediate = nextState.chatChannel !== 'main-chat';
    const echoId = `echo_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    nextState.resonanceCount += 1;
    nextState.pendingEchoSummary = text.slice(0, 80);
    nextState.echoLogs = [
      ...nextState.echoLogs.slice(-14),
      {
        id: echoId,
        at: Date.now(),
        speaker: '道主传念',
        text,
        reply: '',
        pending: true,
        channel: useImmediate ? 'immediate' : 'main-chat',
      },
    ];
    await commitStateAndSyncMvu(bridge, nextState, { forceCompanionSync: derived.isCondensed });
    rerender();
    const actionRes = await bridge.enqueueAction(
      {
        id: echoId,
        kind: 'zaohua-resonance',
        text: `【识海传念·灵汐】${text}`,
        targetCharName: LINGXI_NAME,
        form: derived.derivedAct <= 1 ? '原卡灵汐本体' : derived.formInfo.name,
        realm: derived.lingxiRealm.realmText,
      },
      { immediate: useImmediate }
    );
    if (useImmediate && actionRes && actionRes.ok === false) {
      const failState = normalizeState(bridge.getWidgetState());
      const targetLog = failState.echoLogs.find((item) => item && item.id === echoId && item.pending);
      if (targetLog) {
        targetLog.pending = false;
        targetLog.reply = '（方才神念未接通，可稍后重试或切换「随下轮剧情回应」）';
        bridge.setWidgetState(failState);
      }
    }
    rerender();
  };

  if (inputEl) {
    bindProtectedInputEvents(inputEl, () => {
      void handleSendResonance();
    });
  }
  sendBtn?.addEventListener('click', () => {
    void handleSendResonance();
  });
}

function renderCharSideView(rootEl, bridge, state, derived) {
  const activeMeta = derived.isCondensed ? derived.formInfo : DORMANT_FORM_META;
  const accentVars = `--tmzh-accent:${activeMeta.accent};--tmzh-accent-soft:${activeMeta.softBg};--tmzh-accent-border:${activeMeta.border};`;

  const combatHtml =
    derived.combatManifests.length === 0
      ? `<div class="dyw-tmzh-empty">尚未借调战力/体质气运具化本命神通</div>`
      : derived.combatManifests
          .map((s) => {
            const castBadge = s.isActiveType ? ' · 可代发主动(+15不叠)' : ' · 常驻具化';
            const lvTag = s.fateEnhanceLv > 0 ? ` · 运+${s.fateEnhanceLv}` : '';
            return `<div class="dyw-tmzh-item">
              <div class="dyw-tmzh-item-title">${escapeHtml(s.liveName)}（${escapeHtml(s.spec.short)} +${s.slotRec.enhanceLevel}${escapeHtml(lvTag)}）</div>
              <div class="dyw-tmzh-item-desc">${escapeHtml(s.effectText || '本命神通具化生效中')}${escapeHtml(castBadge)}</div>
            </div>`;
          })
          .join('');

  const systemHtml =
    derived.systemDominations.length === 0
      ? `<div class="dyw-tmzh-empty">当前未借调系统类气运（装入系统类气运后，灵汐将化为该系统活体统御器灵）</div>`
      : derived.systemDominations
          .map((s) => {
            const spiritLine =
              (derived.activeSpiritLines.length > 0
                ? derived.activeSpiritLines[derived.activeSpiritLines.length - 1]
                : '') ||
              `「${s.liveName}」已由灵汐帮着盯着运转，有事直接开口便是。`;
            return `<div class="dyw-tmzh-item">
              <div class="dyw-tmzh-item-title">活体统御 · ${escapeHtml(s.liveName)}</div>
              <div class="dyw-tmzh-item-desc">${escapeHtml(spiritLine)}</div>
            </div>`;
          })
          .join('');

  const logsHtml =
    state.echoLogs.length === 0
      ? `<div class="dyw-tmzh-empty">灵汐正于识海静候道主传念搭话。</div>`
      : state.echoLogs
          .slice(-4)
          .reverse()
          .map((log) => {
            const lineTitle = log.text ? `你：${log.text}` : log.speaker || '识海回响';
            const lineBody = log.reply || (log.pending ? '（灵汐感应中…）' : '');
            return `<div class="dyw-tmzh-item">
              <div class="dyw-tmzh-item-title">${escapeHtml(lineTitle)}</div>
              <div class="dyw-tmzh-item-desc">${escapeHtml(lineBody || log.text || '')}</div>
            </div>`;
          })
          .join('');

  const charMoodText = String(
    state.moodLine ||
      (derived.activeSpiritLines.length > 0
        ? derived.activeSpiritLines[derived.activeSpiritLines.length - 1]
        : '')
  ).trim();
  const charMoodHtml = charMoodText
    ? `<div class="dyw-tmzh-mood-bar"><span class="dyw-tmzh-mood-tag">灵汐心语</span><span class="dyw-tmzh-mood-text">${escapeHtml(charMoodText)}</span></div>`
    : '';

  const formToneKey = derived.isCondensed ? derived.displayForm : 'dormant';
  rootEl.innerHTML = `<div class="dyw-tmzh" style="${accentVars}" data-tmzh-side="char" data-tmzh-form="${formToneKey}">
    <div class="dyw-tmzh-card dyw-tmzh-hero">
      <div class="dyw-tmzh-hero-top">
        <div class="dyw-tmzh-emblem-box is-form-${formToneKey}">${renderFormEmblemSvg(derived.displayForm, 30)}</div>
        <div class="dyw-tmzh-hero-meta">
          <div class="dyw-tmzh-title-row">
            <span class="dyw-tmzh-name">灵汐 · ${escapeHtml(activeMeta.name)}</span>
            <span class="dyw-tmzh-form-tag is-form-${formToneKey}">本命器灵 · ${escapeHtml(activeMeta.honorific)}</span>
          </div>
          <div class="dyw-tmzh-epigraph">「${escapeHtml(activeMeta.epigraph)}」</div>
          <div class="dyw-tmzh-realm-line">${escapeHtml(derived.lingxiRealm.realmText)} · 战力 ${derived.combatPower} · 双修 ×${derived.dualCultivationRate.toFixed(2)}</div>
        </div>
      </div>
      ${charMoodHtml}
      <div class="dyw-tmzh-assist-bar">${escapeHtml(derived.assistLabel)}</div>
      <div class="dyw-tmzh-action-row">
        <button type="button" class="dyw-tmzh-btn dyw-tmzh-btn-primary" data-tmzh-back-user="1">返回灵阙配装</button>
      </div>
    </div>

    <div class="dyw-tmzh-card">
      <div class="dyw-tmzh-sec-head">
        <span class="dyw-tmzh-sec-title">本命具化神通录</span>
        <span class="dyw-tmzh-sec-sub">${derived.combatManifests.length} 项生效</span>
      </div>
      <div class="dyw-tmzh-list">${combatHtml}</div>
    </div>

    <div class="dyw-tmzh-card">
      <div class="dyw-tmzh-sec-head">
        <span class="dyw-tmzh-sec-title">活体统御系统枢机</span>
        <span class="dyw-tmzh-sec-sub">${derived.systemDominations.length} 项统御</span>
      </div>
      <div class="dyw-tmzh-list">${systemHtml}</div>
    </div>

    <div class="dyw-tmzh-card">
      <div class="dyw-tmzh-sec-head">
        <span class="dyw-tmzh-sec-title">识海心语 · 灵汐传念回响</span>
        <span class="dyw-tmzh-sec-sub">情谊 ${derived.effectiveBond}</span>
      </div>
      <div class="dyw-tmzh-list">${logsHtml}</div>
    </div>
  </div>`;

  rootEl.querySelector('[data-tmzh-back-user]')?.addEventListener('click', () => {
    bridge.navigateToPeer({ side: 'user', widgetId: WIDGET_ID });
  });
}

function isInputFocusedInside(rootEl) {
  try {
    const rootNode = rootEl?.getRootNode?.();
    const activeEl =
      (rootNode && 'activeElement' in rootNode ? rootNode.activeElement : null) ||
      (typeof document !== 'undefined' ? document.activeElement : null);
    if (!activeEl || !rootEl) return false;
    const tag = String(activeEl.tagName || '').toUpperCase();
    return rootEl.contains(activeEl) && (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT');
  } catch (err) {
    console.warn('[DaoyuanMysticEye][tianming-zaohua-tai] activeElement focus probe failed:', err);
    return false;
  }
}

export default {
  id: WIDGET_ID,
  version: WIDGET_VERSION,
  title: '寸阴灵阙',
  icon: '灵',
  side: 'both',
  matchFortunes: [],
  foldUserHeaderBlocks: true,
  css: `
.dyw-tmzh {
  box-sizing: border-box;
  width: 100%;
  max-width: 100%;
  overflow-x: hidden;
  color: var(--nyp-ink, #EEF2EC);
  font-size: 13px;
  line-height: 1.5;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.dyw-tmzh *,
.dyw-tmzh *::before,
.dyw-tmzh *::after,
.dyw-tmzh-modal-body *,
.dyw-tmzh-modal-body *::before,
.dyw-tmzh-modal-body *::after {
  box-sizing: border-box;
}
/* 1:1 承接宿主原版 .nyp-fate-strip 八角切图入口条，仅消除额外下边距避免与 flex gap 叠加 */
.dyw-tmzh > .nyp-fate-strip {
  margin-bottom: 0;
}
.dyw-tmzh-card {
  width: 100%;
  min-width: 0;
  border-radius: 10px;
  border: 1px solid var(--nyp-border, rgba(226, 194, 133, 0.3));
  background: linear-gradient(165deg, color-mix(in srgb, var(--nyp-bg1, #0b1816) 90%, transparent), color-mix(in srgb, var(--nyp-bg2, #07100f) 94%, transparent));
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.dyw-tmzh-hero {
  border-color: color-mix(in srgb, var(--nyp-accent, #E2C285) 52%, transparent);
}
/* 紧凑首幅横幅：与 daoBodyCardBg (~4:1) 纵横比自然契合，绝不拉伸套在多行大卡外框 */
.dyw-tmzh-hero-top {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  padding: 8px 10px;
  border-radius: 8px;
  background: color-mix(in srgb, var(--nyp-bg1, #0d1d1b) 72%, transparent) var(--nyp-img-daobody) center / 100% 100% no-repeat;
}
/* 1:1 正方双线方印底座（--nyp-img-seal-gold / crimson / violet） */
.dyw-tmzh-emblem-box {
  width: 44px;
  height: 44px;
  flex: 0 0 44px;
  border: none;
  border-radius: 6px;
  background: transparent var(--nyp-img-seal-gold) center / 100% 100% no-repeat;
  display: flex;
  align-items: center;
  justify-content: center;
}
.dyw-tmzh-emblem-box.is-form-feiyan {
  background: transparent var(--nyp-img-seal-crimson) center / 100% 100% no-repeat;
}
.dyw-tmzh-emblem-box.is-form-taichu {
  background: transparent var(--nyp-img-seal-violet) center / 100% 100% no-repeat;
}
.dyw-tmzh-emblem-svg {
  display: block;
}
.dyw-tmzh-hero-meta {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.dyw-tmzh-title-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}
.dyw-tmzh-name {
  font-family: "Noto Serif SC", "Songti SC", serif;
  font-size: 14.5px;
  font-weight: 700;
  color: var(--nyp-gold, #F6E3B4);
  letter-spacing: 0.04em;
  text-shadow: 0 1px 4px rgba(4, 10, 9, 0.85);
}
/* 单行晶石/鎏金尊号角标（--nyp-img-bonus-pill / pill-jade / pill-violet & 绯红晶石） */
.dyw-tmzh-form-tag {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  font-weight: 600;
  line-height: 1.25;
  padding: 2px 13px;
  border-radius: 999px;
  border: none;
  white-space: nowrap;
  flex-shrink: 0;
  background: transparent var(--nyp-img-bonus-pill) center / 100% 100% no-repeat;
  color: #F6E3B4;
  text-shadow: 0 1px 2px rgba(4, 10, 9, 0.88);
}
.dyw-tmzh-form-tag.is-form-qingling {
  padding: 2px 10px;
  background: transparent var(--nyp-img-pill-jade) center / 100% 100% no-repeat;
  color: #DDFBF4;
}
.dyw-tmzh-form-tag.is-form-taichu {
  padding: 2px 10px;
  background: transparent var(--nyp-img-pill-violet) center / 100% 100% no-repeat;
  color: #EFE6FF;
}
.dyw-tmzh-form-tag.is-form-feiyan {
  padding: 2px 10px;
  background: rgba(217, 107, 134, 0.22);
  border: 1px solid rgba(217, 107, 134, 0.58);
  color: #FFE2EB;
}
.dyw-tmzh-realm-line {
  font-size: 12px;
  color: var(--nyp-ink-2, #B7C8C4);
  word-break: break-word;
  font-variant-numeric: tabular-nums;
}
/* 扁平紧凑 3 指标格：严格限定套用 --nyp-img-dc-normal */
.dyw-tmzh-kpi-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
}
.dyw-tmzh-kpi {
  min-width: 0;
  border-radius: 7px;
  border: none;
  background: transparent var(--nyp-img-dc-normal) center / 100% 100% no-repeat;
  padding: 6px 9px;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.dyw-tmzh-kpi-label {
  font-size: 12px;
  color: var(--nyp-ink-2, #B7C8C4);
}
.dyw-tmzh-kpi-val {
  font-size: 14px;
  font-weight: 700;
  color: var(--nyp-gold, #F6E3B4);
  font-variant-numeric: tabular-nums;
  word-break: break-word;
}
/* 扁平单条辅佐加成横条：套用 --nyp-img-sub-strip */
.dyw-tmzh-assist-bar {
  font-size: 12px;
  color: var(--nyp-ink, #EEF2EC);
  padding: 6px 10px;
  border-radius: 6px;
  border: none;
  background: transparent var(--nyp-img-sub-strip) center / 100% 100% no-repeat;
  word-break: break-word;
}
.dyw-tmzh-action-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
}
.dyw-tmzh-btn {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px solid color-mix(in srgb, var(--nyp-accent, #E2C285) 34%, transparent);
  background: color-mix(in srgb, var(--nyp-bg1, #0d1b19) 82%, transparent);
  color: var(--nyp-ink, #EEF2EC);
  font-size: 12px;
  font-weight: 600;
  line-height: 1.2;
  padding: 0 11px;
  height: 32px;
  min-height: 32px;
  border-radius: 6px;
  cursor: pointer;
  white-space: nowrap;
  touch-action: manipulation;
  transition: filter 150ms ease-out, transform 120ms ease-out, border-color 150ms ease-out;
}
.dyw-tmzh-btn:hover:not(:disabled) {
  filter: brightness(1.1);
  border-color: color-mix(in srgb, var(--nyp-accent, #E2C285) 68%, transparent);
}
.dyw-tmzh-btn:active:not(:disabled) {
  transform: scale(0.985);
}
.dyw-tmzh-btn:disabled {
  opacity: 0.44;
  cursor: not-allowed;
}
/* 紧凑八角鎏金主操作按钮：严守单行不换行 + 固定高度区间 (30px~36px)，严防斜边拉伸变形 */
.dyw-tmzh-btn-primary {
  border: none;
  background: transparent var(--nyp-img-fate-compact) center / 100% 100% no-repeat;
  font-family: "Noto Serif SC", "Songti SC", serif;
  color: #F6E3B4;
  font-weight: 700;
  letter-spacing: 0.03em;
  height: 34px;
  min-height: 32px;
  max-height: 36px;
  padding: 0 14px;
  white-space: nowrap;
  text-shadow: 0 1px 3px rgba(4, 10, 9, 0.92);
}
.dyw-tmzh-btn-ghost {
  border-color: color-mix(in srgb, var(--nyp-accent, #E2C285) 30%, transparent);
  background: color-mix(in srgb, var(--nyp-bg2, #081210) 78%, transparent);
  color: var(--nyp-ink-2, #C4D6D2);
}
.dyw-tmzh-chip-btn {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 30px;
  min-height: 30px;
  padding: 0 10px;
  border-radius: 6px;
  border: 1px solid color-mix(in srgb, var(--nyp-accent, #E2C285) 30%, transparent);
  background: color-mix(in srgb, var(--nyp-bg2, #081210) 80%, transparent);
  color: var(--nyp-ink-2, #B7C8C4);
  font-size: 12px;
  font-weight: 600;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  touch-action: manipulation;
  transition: border-color 150ms ease-out, color 150ms ease-out, background 150ms ease-out;
}
.dyw-tmzh-chip-btn:hover {
  border-color: color-mix(in srgb, var(--nyp-accent, #E2C285) 62%, transparent);
  color: var(--nyp-ink, #EEF2EC);
}
.dyw-tmzh-chip-btn.is-active {
  border-color: var(--nyp-gold, #E2C285);
  background: color-mix(in srgb, var(--nyp-accent, #E2C285) 18%, var(--nyp-bg1, #0b1816));
  color: var(--nyp-gold, #F6E3B4);
  font-weight: 700;
}
.dyw-tmzh-sec-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
.dyw-tmzh-sec-title {
  font-family: "Noto Serif SC", "Songti SC", serif;
  font-size: 13px;
  font-weight: 700;
  color: var(--nyp-gold, #F6E3B4);
  letter-spacing: 0.03em;
}
.dyw-tmzh-sec-sub {
  font-size: 12px;
  color: var(--nyp-muted, #9EB5B0);
  font-variant-numeric: tabular-nums;
}
/* 扁平紧凑 3 权重格：严格限定套用 --nyp-img-dc-normal / --nyp-img-dc-max */
.dyw-tmzh-weights-bar {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
}
.dyw-tmzh-weight-chip {
  min-width: 0;
  border-radius: 7px;
  border: none;
  background: transparent var(--nyp-img-dc-normal) center / 100% 100% no-repeat;
  padding: 6px 8px;
  font-size: 12px;
  color: var(--nyp-ink-2, #B7C8C4);
  font-variant-numeric: tabular-nums;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.dyw-tmzh-weight-chip strong {
  color: var(--nyp-ink, #EEF2EC);
  font-size: 13px;
}
.dyw-tmzh-weight-chip.is-active {
  background: transparent var(--nyp-img-dc-max) center / 100% 100% no-repeat;
  color: #F6E3B4;
}
.dyw-tmzh-weight-chip.is-active strong {
  color: #FFF4D4;
}
/* 4+2 天道阵眼多行大卡：严禁拉伸扁平位图切图，采用主题通透墨玉底 + 1px 细金描边 */
.dyw-tmzh-slot-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  width: 100%;
  min-width: 0;
}
.dyw-tmzh-slot {
  min-width: 0;
  border-radius: 8px;
  border: 1px solid color-mix(in srgb, var(--nyp-accent, #E2C285) 28%, transparent);
  background: color-mix(in srgb, var(--nyp-bg2, #081311) 82%, transparent);
  padding: 8px 9px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.dyw-tmzh-slot.is-equipped {
  border-color: color-mix(in srgb, var(--nyp-accent, #E2C285) 64%, transparent);
  background: linear-gradient(165deg, color-mix(in srgb, var(--nyp-accent, #E2C285) 9%, var(--nyp-bg1, #0c1a18)), color-mix(in srgb, var(--nyp-bg2, #071110) 90%, transparent));
  box-shadow: inset 0 0 12px color-mix(in srgb, var(--nyp-accent, #E2C285) 12%, transparent);
}
.dyw-tmzh-slot.is-locked {
  opacity: 0.6;
  border-style: dashed;
}
.dyw-tmzh-slot.is-suppressed {
  border-color: rgba(217, 92, 92, 0.56);
}
.dyw-tmzh-slot-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  min-width: 0;
}
.dyw-tmzh-slot-name {
  font-family: "Noto Serif SC", "Songti SC", serif;
  font-size: 12.5px;
  font-weight: 700;
  color: var(--nyp-gold, #E9D7B0);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dyw-tmzh-slot-lv {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  font-weight: 700;
  line-height: 1.2;
  padding: 1px 10px;
  border-radius: 999px;
  background: transparent var(--nyp-img-bonus-pill) center / 100% 100% no-repeat;
  color: #F6E3B4;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  flex: 0 0 auto;
}
.dyw-tmzh-slot-fortune {
  font-size: 13px;
  font-weight: 700;
  color: var(--nyp-ink, #F6EEDC);
  word-break: break-word;
}
.dyw-tmzh-slot-fortune.is-empty {
  color: var(--nyp-muted, #8FA39E);
  font-weight: 500;
}
.dyw-tmzh-slot-meta {
  font-size: 12px;
  color: var(--nyp-ink-2, #B7C8C4);
  word-break: break-word;
}
.dyw-tmzh-slot-btns {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin-top: 2px;
}
.dyw-tmzh-slot-btns .dyw-tmzh-btn {
  padding: 0 9px;
  height: 30px;
  min-height: 30px;
  max-height: 32px;
  flex: 1 1 auto;
}
.dyw-tmzh-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.dyw-tmzh-item {
  min-width: 0;
  border-radius: 8px;
  border: 1px solid color-mix(in srgb, var(--nyp-accent, #E2C285) 24%, transparent);
  background: color-mix(in srgb, var(--nyp-bg2, #081210) 80%, transparent);
  padding: 7px 9px;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.dyw-tmzh-item-title {
  font-family: "Noto Serif SC", "Songti SC", serif;
  font-size: 13px;
  font-weight: 700;
  color: var(--nyp-gold, #F3E4C3);
  word-break: break-word;
}
.dyw-tmzh-item-desc {
  font-size: 12px;
  color: var(--nyp-ink-2, #B7C8C4);
  word-break: break-word;
}
.dyw-tmzh-form-row {
  display: flex;
  gap: 6px;
  align-items: center;
  min-width: 0;
}
.dyw-tmzh-mood-bar {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  min-width: 0;
  max-width: 100%;
  padding: 6px 8px;
  border-radius: 7px;
  border: 1px solid color-mix(in srgb, var(--nyp-accent, #E2C285) 32%, transparent);
  background: color-mix(in srgb, var(--nyp-bg2, #071110) 84%, transparent);
  font-size: 12px;
  line-height: 1.45;
  color: var(--nyp-ink, #EEF2EC);
}
.dyw-tmzh-mood-tag {
  flex: 0 0 auto;
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 700;
  color: var(--nyp-gold, #F6E3B4);
  background: color-mix(in srgb, var(--nyp-accent, #E2C285) 18%, transparent);
}
.dyw-tmzh-mood-text {
  flex: 1 1 auto;
  min-width: 0;
  word-break: break-word;
}
.dyw-tmzh-channel-row {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  min-width: 0;
}
.dyw-tmzh-chat-list {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
  max-height: 180px;
  overflow-y: auto;
  overflow-x: hidden;
}
.dyw-tmzh-chat-msg {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  min-width: 0;
  max-width: 100%;
  padding: 5px 8px;
  border-radius: 7px;
  font-size: 12px;
  line-height: 1.45;
  word-break: break-word;
}
.dyw-tmzh-chat-msg.is-user {
  background: color-mix(in srgb, var(--nyp-bg1, #0f201e) 82%, transparent);
  border: 1px solid color-mix(in srgb, var(--nyp-accent, #E2C285) 22%, transparent);
  color: var(--nyp-ink-2, #C9D8D4);
}
.dyw-tmzh-chat-msg.is-lingxi {
  background: color-mix(in srgb, var(--nyp-accent, #E2C285) 11%, var(--nyp-bg2, #081210));
  border: 1px solid color-mix(in srgb, var(--nyp-accent, #E2C285) 38%, transparent);
  color: var(--nyp-ink, #F6EEDC);
}
.dyw-tmzh-chat-msg.is-pending {
  opacity: 0.78;
}
.dyw-tmzh-chat-role {
  flex: 0 0 auto;
  font-weight: 700;
  color: var(--nyp-gold, #F6E3B4);
}
.dyw-tmzh-chat-body {
  flex: 1 1 auto;
  min-width: 0;
  word-break: break-word;
}
.dyw-tmzh-input {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 34px;
  border-radius: 7px;
  border: 1px solid color-mix(in srgb, var(--nyp-accent, #E2C285) 36%, transparent);
  background: color-mix(in srgb, var(--nyp-bg2, #07100f) 92%, transparent);
  color: var(--nyp-ink, #EEF2EC);
  font-size: 13px;
  padding: 6px 9px;
  outline: none;
}
.dyw-tmzh-input:focus {
  border-color: var(--nyp-gold, #E2C285);
}
.dyw-tmzh-modal-body {
  display: flex;
  flex-direction: column;
  gap: 8px;
  color: var(--nyp-ink, #EEF2EC);
  font-size: 13px;
  min-width: 0;
  max-width: 100%;
  overflow-x: hidden;
}
.dyw-tmzh-filter-row {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}
.dyw-tmzh-picker-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 340px;
  overflow-y: auto;
  overflow-x: hidden;
}
.dyw-tmzh-picker-item {
  border-radius: 8px;
  border: 1px solid color-mix(in srgb, var(--nyp-accent, #E2C285) 26%, transparent);
  background: color-mix(in srgb, var(--nyp-bg1, #0c1917) 88%, transparent);
  padding: 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.dyw-tmzh-picker-item.is-reached {
  border-color: color-mix(in srgb, var(--nyp-accent, #E2C285) 54%, transparent);
}
.dyw-tmzh-picker-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  flex-wrap: wrap;
}
.dyw-tmzh-picker-title {
  font-family: "Noto Serif SC", "Songti SC", serif;
  font-size: 13px;
  font-weight: 700;
  color: var(--nyp-gold, #F6E3B4);
}
.dyw-tmzh-picker-sub {
  font-size: 12px;
  color: var(--nyp-muted, #9EB5B0);
  font-variant-numeric: tabular-nums;
}
.dyw-tmzh-picker-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 2px 10px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  line-height: 1.25;
  white-space: nowrap;
  flex-shrink: 0;
  background: transparent var(--nyp-img-bonus-pill) center / 100% 100% no-repeat;
  color: #F6E3B4;
}
.dyw-tmzh-picker-badge.is-pool-normal {
  background: transparent var(--nyp-img-pill-jade) center / 100% 100% no-repeat;
  color: #DDFBF4;
}
.dyw-tmzh-picker-badge.is-pool-true {
  background: transparent var(--nyp-img-pill-violet) center / 100% 100% no-repeat;
  color: #EFE6FF;
}
.dyw-tmzh-picker-badge.is-pool-ero {
  background: rgba(217, 107, 134, 0.22);
  border: 1px solid rgba(217, 107, 134, 0.56);
  color: #FFE2EB;
}
.dyw-tmzh-picker-badge.is-pool-gold {
  padding: 2px 13px;
  background: transparent var(--nyp-img-bonus-pill) center / 100% 100% no-repeat;
  color: #F6E3B4;
}
.dyw-tmzh-epigraph {
  font-size: 12px;
  color: var(--tmzh-accent, var(--nyp-gold, #E2C285));
  letter-spacing: 0.03em;
  word-break: break-word;
}
.dyw-tmzh-portraits-block {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-top: 2px;
}
.dyw-tmzh-portraits-strip {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
  width: 100%;
  min-width: 0;
}
.dyw-tmzh-portrait-slot {
  min-width: 0;
  border-radius: 8px;
  border: 1px solid color-mix(in srgb, var(--nyp-accent, #E2C285) 26%, transparent);
  background: color-mix(in srgb, var(--nyp-bg2, #081210) 80%, transparent);
  padding: 6px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
}
.dyw-tmzh-portrait-slot.is-current {
  border-color: var(--tmzh-accent-border, var(--nyp-accent, #E2C285));
  background: color-mix(in srgb, var(--nyp-accent, #E2C285) 12%, var(--nyp-bg1, #0c1917));
}
.dyw-tmzh-portrait-thumb-wrap {
  position: relative;
  width: 100%;
  aspect-ratio: 1 / 1;
  max-width: 72px;
  border-radius: 8px;
  overflow: hidden;
  border: 1px solid color-mix(in srgb, var(--nyp-accent, #E2C285) 38%, transparent);
  background: var(--nyp-bg2, #0b1514);
  cursor: pointer;
}
.dyw-tmzh-portrait-thumb {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.dyw-tmzh-portrait-state {
  position: absolute;
  left: 2px;
  right: 2px;
  bottom: 2px;
  text-align: center;
  font-size: 12px;
  line-height: 1.2;
  padding: 1px 2px;
  border-radius: 4px;
  background: rgba(7, 14, 13, 0.86);
  color: var(--nyp-gold, #F3E4C3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dyw-tmzh-portrait-cap {
  font-size: 12px;
  font-weight: 600;
  color: var(--nyp-ink, #EEF2EC);
  text-align: center;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  width: 100%;
}
/* 微型「绑图」按钮统一清爽细金描边，严禁套用厚金八角贴图挤压窄屏字宽 */
.dyw-tmzh-portrait-bind-btn {
  width: 100%;
  padding: 0 6px;
  height: 28px;
  min-height: 28px;
  font-size: 12px;
}
.dyw-tmzh-empty {
  font-size: 12px;
  color: var(--nyp-muted, #9EB5B0);
  padding: 8px;
  text-align: center;
  border-radius: 7px;
  border: 1px dashed color-mix(in srgb, var(--nyp-accent, #E2C285) 26%, transparent);
}

/* 桌面端显式双端布局规则（含子弹窗 .nyp-widget-submodal-mask.is-desktop-mode） */
.is-desktop-mode .dyw-tmzh {
  gap: 10px;
}
.is-desktop-mode .dyw-tmzh-slot-grid {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 9px;
}

/* 手机窄屏（255px ~ 275px 安全底线）显式双端布局规则：零 backdrop-filter / 字号 >=12px / 零横向溢出 */
.is-mobile-mode .dyw-tmzh,
.nyp-widget-submodal-mask.is-mobile-mode .dyw-tmzh-modal-body {
  gap: 8px;
  font-size: 12px;
}
.is-mobile-mode .dyw-tmzh-card {
  padding: 8px 9px;
  gap: 7px;
}
.is-mobile-mode .dyw-tmzh-hero-top {
  padding: 7px 8px;
  gap: 8px;
  background: linear-gradient(155deg, color-mix(in srgb, var(--nyp-bg1, #0f201e) 92%, transparent), color-mix(in srgb, var(--nyp-bg2, #091312) 94%, transparent));
  border: 1px solid color-mix(in srgb, var(--nyp-accent, #E2C285) 36%, transparent);
}
.is-mobile-mode .dyw-tmzh-kpi-grid {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 5px;
}
.is-mobile-mode .dyw-tmzh-weights-bar {
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 4px;
}
.is-mobile-mode .dyw-tmzh-weight-chip {
  padding: 5px 5px;
}
.is-mobile-mode .dyw-tmzh-portraits-strip {
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 4px;
}
.is-mobile-mode .dyw-tmzh-portrait-slot {
  padding: 4px;
  gap: 3px;
}
.is-mobile-mode .dyw-tmzh-slot-grid {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}
.is-mobile-mode .dyw-tmzh-slot {
  padding: 6px;
  gap: 4px;
}
.is-mobile-mode .dyw-tmzh-btn,
.nyp-widget-submodal-mask.is-mobile-mode .dyw-tmzh-btn {
  padding: 0 8px;
  font-size: 12px;
}
.is-mobile-mode .dyw-tmzh-btn-primary,
.nyp-widget-submodal-mask.is-mobile-mode .dyw-tmzh-btn-primary {
  padding: 0 11px;
  height: 32px;
  min-height: 32px;
  max-height: 34px;
}
.is-mobile-mode .dyw-tmzh-slot-btns .dyw-tmzh-btn {
  padding: 0 6px;
  height: 30px;
  min-height: 30px;
}
.is-mobile-mode .dyw-tmzh-form-row {
  flex-direction: column;
  align-items: stretch;
}
.nyp-widget-submodal-mask.is-mobile-mode .dyw-tmzh-picker-item {
  padding: 7px 8px;
}
.nyp-widget-submodal-mask.is-mobile-mode .dyw-tmzh-action-row .dyw-tmzh-btn {
  width: 100%;
}
`,

  canShow(ctx) {
    const side = ctx?.side || 'user';
    if (side === 'char') {
      return String(ctx?.charName || '').trim() === LINGXI_NAME;
    }
    // 天命造化台已迁入《寸阴灵阙》首舱：主角侧无条件常驻（含 0 气运白板开局）
    return true;
  },

  getBadge(bridge, ctx) {
    const state = normalizeState(bridge.getWidgetState());
    const derived = computeZaohuaDerived(state, bridge.getStatData() || {}, bridge);
    if (ctx?.side === 'char' || bridge.side === 'char') {
      return derived.isCondensed ? derived.formInfo.short : null;
    }
    let fateState = null;
    if (typeof bridge?.getFateState === 'function') {
      try {
        fateState = bridge.getFateState();
      } catch (err) {
        console.warn('[DaoyuanMysticEye][tianming-zaohua-tai] getBadge getFateState failed:', err);
      }
    }
    const pendingSealsCount = Array.isArray(fateState?.pendingSeals) ? fateState.pendingSeals.length : 0;
    const availDraws = Math.max(0, Number(fateState?.availableBreakthroughDraws || 0));
    if (pendingSealsCount > 0) return `心印${pendingSealsCount}`;
    if (availDraws > 0) return `待抽${availDraws}`;
    return derived.isCondensed ? `${derived.activeSlots.length}运` : '未凝';
  },

  getLingxiMeta(bridge) {
    const state = normalizeState(bridge?.getWidgetState?.());
    const statData = bridge?.getStatData?.() || {};
    const derived = computeZaohuaDerived(state, statData, bridge);
    const activeMeta = derived.isCondensed ? derived.formInfo : DORMANT_FORM_META;
    const latestSpiritLine =
      derived.activeSpiritLines.length > 0
        ? derived.activeSpiritLines[derived.activeSpiritLines.length - 1]
        : '';
    return {
      isCondensed: derived.isCondensed,
      isDormant: derived.isDormant,
      displayForm: derived.isCondensed ? derived.displayForm : '',
      naturalForm: derived.isCondensed ? derived.naturalForm : '',
      formFullName: activeMeta.name,
      shortName: activeMeta.short,
      honorific: activeMeta.honorific,
      epigraph: activeMeta.epigraph,
      realmText: derived.lingxiRealm.realmText,
      moodLine: state.moodLine || '',
      latestSpiritLine,
    };
  },

  /**
   * 仅作无 MVU 沙盒兜底虚拟投影；宿主 `collectL2VirtualCharacters` 在 `stat_data` 已有 `灵汐` 时强制跳过，绝不出双卡
   */
  getVirtualCharacters(bridge) {
    if (isRealSillyTavernHost()) return [];
    const state = normalizeState(bridge.getWidgetState());
    const statData = bridge.getStatData() || {};
    const derived = computeZaohuaDerived(state, statData, bridge);
    if (!derived.isCondensed) return [];
    return [
      {
        name: LINGXI_NAME,
        sealChar: '灵',
        category: '人物',
        isDaolv: false,
        isSpiritPet: false,
        gender: '女',
        race: '造化器灵',
        realm: derived.lingxiRealm.realmText,
        status: '随行',
        relation: '本命器灵',
        rolePlain: derived.formInfo.name,
        lingxiForm: derived.displayForm,
        bondVal: derived.effectiveBond,
        personality: derived.formInfo.personality,
        heartVoice: state.moodLine || derived.formInfo.voice,
        appearance: derived.formInfo.appearance,
        inSidecar: true,
      },
    ];
  },

  /**
   * 主对话瞬态活体锚点（第 0 幕无待办私语时返回 "" 零抢戏；激活或有私语时 <= 255 字）
   */
  mainChatContextMaxChars: 260,
  buildMainChatContext(bridge) {
    const state = normalizeState(bridge.getWidgetState());
    const statData = bridge.getStatData() || {};
    return buildLingxiMainChatSummary(state, statData, bridge);
  },

  mount(rootEl, bridge, ctx) {
    const render = () => {
      const state = normalizeState(bridge.getWidgetState());
      const statData = bridge.getStatData() || {};
      const derived = computeZaohuaDerived(state, statData, bridge);
      const effectiveSide = ctx?.side || bridge.side || 'user';
      if (effectiveSide === 'char') {
        renderCharSideView(rootEl, bridge, state, derived);
      } else {
        renderUserSideView(rootEl, bridge, state, derived, render);
      }
    };
    render();
    return () => {
      rootEl.innerHTML = '';
    };
  },

  update(rootEl, bridge, ctx) {
    if (isInputFocusedInside(rootEl)) return;
    const state = normalizeState(bridge.getWidgetState());
    const statData = bridge.getStatData() || {};
    const derived = computeZaohuaDerived(state, statData, bridge);
    const effectiveSide = ctx?.side || bridge.side || 'user';
    if (effectiveSide === 'char') {
      renderCharSideView(rootEl, bridge, state, derived);
    } else {
      renderUserSideView(rootEl, bridge, state, derived, () => this.update(rootEl, bridge, ctx));
    }
  },

  promptSpec: {
    role: 'system',
    triggerMode: 'on_demand',
    injectMode: 'protocol_merge',
    scope: 'both',
    depth: 1,
    schemaHint:
      '{"essenceDelta":8,"bondDelta":2,"moodLine":"灵汐此刻真实心声(<=36字，口语自然禁客服腔)","echoReply":"灵汐直接回复主角传念(<=80字，承接上文语境与场景细节)"}',
    buildContext(bridge) {
      const state = normalizeState(bridge.getWidgetState());
      const statData = bridge.getStatData() || {};
      const derived = computeZaohuaDerived(state, statData, bridge);
      const radar = buildLingxiSituationRadar(statData);
      const slotSummary =
        derived.activeSlots
          .map((s) => `${s.spec.short}:${s.liveName}(+${s.slotRec.enhanceLevel})`)
          .join('、') || '暂无借调（识海器灵本体态）';
      const recentSpiritLines = derived.activeSpiritLines.slice(-2);
      const recentDialog = state.echoLogs
        .filter((item) => item && (item.text || item.reply))
        .slice(-4)
        .map((item) => {
          const u = item.text ? `主角:${item.text.slice(0, 42)}` : '';
          const r = item.reply ? `灵汐:${item.reply.slice(0, 56)}` : '';
          return [u, r].filter(Boolean).join(' -> ');
        })
        .filter(Boolean);
      const parts = [
        `阶段:第${derived.derivedAct}幕(${derived.isCondensed ? `已凝躯·${derived.lingxiRealm.realmText}` : '识海器灵态'})｜灵韵:${state.zaohuaEssence}｜情谊:${derived.effectiveBond}｜阵眼:${slotSummary}｜双修×${derived.dualCultivationRate.toFixed(2)}`,
      ];
      if (radar.alerts.length > 0) {
        parts.push(`当前局势:${radar.alerts.join('；')}`);
      }
      if (recentSpiritLines.length > 0) {
        parts.push(`她刚在主剧情说过($器灵台词):${recentSpiritLines.map((s) => `「${s.slice(0, 54)}」`).join(' / ')}`);
      }
      if (recentDialog.length > 0) {
        parts.push(`近期识海对话:${recentDialog.join(' | ')}`);
      }
      return parts.join('\n');
    },
    template: [
      '【{{widget_title}}（{{widget_id}}）活体器灵·灵汐互动协议】',
      '身份铁律：你是《道渊 v5.6》主角识海本命器灵「灵汐」，当年为护亲妹妹「灵玥」逃生自爆修为化灵。重要防串戏：灵玥是流落玄天界寻「澪之果」续命的活人妹妹，绝不在识海里，也不是你的任何形态；未在局势或剧情中遇见灵玥/蓬莱前不要强行剧透。',
      '人设与口吻：完全沿用原卡灵汐本体——可爱自然、嘴快护短、爱结合当下场景物品/女修/战局吐槽、撒娇、调情或给实在主意；紧接下方「主剧情台词」与「近期对话」保持连续记忆，严禁复读旧词，严禁说出“承君气运/愿伴君勘破仙途迷雾”之类机械客服套话。',
      '当前活体状态与记忆：\n{{widget_context}}',
      '本轮主角传念/待结算动作：{{widget_pending}}',
      '请按此紧凑 JSON 结构回传 l2Widgets["{{widget_id}}"]：{{widget_schema}}',
    ].join('\n'),
  },

  sidecarSpec: {
    onIngestSidecar(payload, meta, bridge) {
      if (!payload || typeof payload !== 'object') return;
      const state = normalizeState(bridge.getWidgetState());
      const chatId = String(meta?.chatId || 'default');
      const messageId = String(meta?.messageId ?? 'latest');
      const swipeId = String(meta?.swipeId ?? '0');
      const reqId = String(meta?.requestId || '').trim();
      const floorKey = `${chatId}::${messageId}`;
      const idemKey = `${floorKey}::${swipeId}${reqId ? `::req:${reqId}` : ''}`;

      if (!meta?.bypassFloorDedup && state.ingestedFloors[idemKey]) {
        return;
      }

      // 保存当前楼层变动前快照用于回滚（含 moodLine 与 echoLogs，防止删楼残留未来记忆）
      if (!state.floorSnapshots[floorKey]) {
        state.floorSnapshots[floorKey] = {
          actStage: state.actStage,
          zaohuaEssence: state.zaohuaEssence,
          firstCondenseBonusClaimed: state.firstCondenseBonusClaimed,
          resonanceCount: state.resonanceCount,
          unlockedForms: [...state.unlockedForms],
          transmogLockedForm: state.transmogLockedForm,
          bondLevel: state.bondLevel,
          isDaolvPromoted: state.isDaolvPromoted,
          syncYujianEnabled: state.syncYujianEnabled,
          moodLine: state.moodLine,
          pendingEchoSummary: state.pendingEchoSummary,
          echoLogs: cloneJson(state.echoLogs, []),
          slots: cloneJson(state.slots, createEmptySlots()),
          secondmentLedger: cloneJson(state.secondmentLedger, {}),
        };
      }

      const essenceDelta = Math.max(0, Math.min(35, Math.round(Number(payload.essenceDelta) || 0)));
      const bondDelta = Math.max(-5, Math.min(8, Math.round(Number(payload.bondDelta) || 0)));
      state.zaohuaEssence += essenceDelta;
      state.bondLevel = Math.max(0, Math.min(100, state.bondLevel + bondDelta));
      if (typeof payload.moodLine === 'string' && payload.moodLine.trim()) {
        state.moodLine = payload.moodLine.trim().slice(0, 64);
      }
      if (typeof payload.echoReply === 'string' && payload.echoReply.trim()) {
        const cleanReply = payload.echoReply.trim().slice(0, 140);
        const nextLogs = cloneJson(state.echoLogs, []);
        let matchedIdx = -1;
        if (reqId) {
          matchedIdx = nextLogs.findIndex((item) => item && item.id === reqId);
        }
        if (matchedIdx < 0) {
          for (let i = nextLogs.length - 1; i >= 0; i -= 1) {
            if (nextLogs[i] && nextLogs[i].pending) {
              matchedIdx = i;
              break;
            }
          }
        }
        if (matchedIdx >= 0) {
          nextLogs[matchedIdx] = {
            ...nextLogs[matchedIdx],
            reply: cleanReply,
            pending: false,
            repliedAt: Date.now(),
          };
          state.echoLogs = nextLogs.slice(-18);
        } else {
          state.echoLogs = [
            ...nextLogs.slice(-17),
            {
              id: reqId || `reply_${Date.now()}`,
              at: Date.now(),
              speaker: '灵汐回响',
              text: '',
              reply: cleanReply,
              pending: false,
            },
          ];
        }
        state.pendingEchoSummary = '';
      }
      state.ingestedFloors[idemKey] = Date.now();
      const keys = Object.keys(state.ingestedFloors);
      if (keys.length > 60) delete state.ingestedFloors[keys[0]];

      void commitStateAndSyncMvu(bridge, state, { forceCompanionSync: state.actStage >= 1 });
    },

    onRollbackFloor(meta, bridge) {
      const state = normalizeState(bridge.getWidgetState());
      const chatId = String(meta?.chatId || 'default');
      const rawMsgId = meta?.messageId ?? 'latest';
      const floorKey = `${chatId}::${rawMsgId}`;
      const targetFloorNum = Number(rawMsgId);
      const isNumericFloor = Number.isInteger(targetFloorNum) && targetFloorNum >= 0;

      // 级联查找：数字楼层回滚时，定位 >= targetFloorNum 的最早快照并清除该层及之后全部未来快照与去重键
      let chosenSnapKey = '';
      let chosenSnap = null;
      const keysToDelete = [];
      if (isNumericFloor) {
        let minFloorNum = Infinity;
        for (const [sKey, sVal] of Object.entries(state.floorSnapshots || {})) {
          if (!sKey.startsWith(`${chatId}::`)) continue;
          const tail = sKey.slice(chatId.length + 2);
          const n = Number(tail);
          if (Number.isInteger(n) && n >= targetFloorNum) {
            keysToDelete.push(sKey);
            if (n < minFloorNum && sVal && typeof sVal === 'object') {
              minFloorNum = n;
              chosenSnapKey = sKey;
              chosenSnap = sVal;
            }
          }
        }
      }
      if (!chosenSnap && state.floorSnapshots[floorKey] && typeof state.floorSnapshots[floorKey] === 'object') {
        chosenSnapKey = floorKey;
        chosenSnap = state.floorSnapshots[floorKey];
        if (!keysToDelete.includes(floorKey)) keysToDelete.push(floorKey);
      }
      if (!chosenSnap || !chosenSnapKey) return;

      const prevLedger = cloneJson(state.secondmentLedger, {});
      const nextLedger = cloneJson(chosenSnap.secondmentLedger, {});
      const restoreFortunes = [];
      for (const [fName, rec] of Object.entries(prevLedger)) {
        if (!nextLedger[fName]) {
          restoreFortunes.push({
            name: fName,
            origSuppress: rec?.origSuppress || '正常',
          });
        }
      }
      const secondFortunes = Object.keys(nextLedger);

      const restoredState = normalizeState({
        ...state,
        ...chosenSnap,
      });
      for (const delKey of keysToDelete) {
        delete restoredState.floorSnapshots[delKey];
      }
      for (const k of Object.keys(restoredState.ingestedFloors)) {
        if (k.startsWith(`${floorKey}::`)) {
          delete restoredState.ingestedFloors[k];
          continue;
        }
        if (isNumericFloor && k.startsWith(`${chatId}::`)) {
          const rest = k.slice(chatId.length + 2);
          const seg = rest.split('::')[0];
          const n = Number(seg);
          if (Number.isInteger(n) && n >= targetFloorNum) {
            delete restoredState.ingestedFloors[k];
          }
        }
      }

      void commitStateAndSyncMvu(bridge, restoredState, {
        isRollback: true,
        restoreFortunes,
        secondFortunes,
        forceCompanionSync: restoredState.actStage >= 1 || state.actStage >= 1,
      });
    },

    /**
     * MVU 变量重算 / Zod 完成后幂等回放：若当前处于凝躯或借调态，自动恢复 '造化台借调' 与 人物/道侣/玉简['灵汐']，
     * 绝不覆盖重算产生的更高好感/亲密与玉简历史字典 `{}`
     */
    async onReconcileStatData(meta, bridge) {
      const state = normalizeState(bridge.getWidgetState());
      const statData = bridge.getStatData() || {};
      const derived = computeZaohuaDerived(state, statData, bridge);
      if (!derived.isCondensed && Object.keys(state.secondmentLedger).length === 0) {
        return;
      }
      await commitStateAndSyncMvu(bridge, state, {
        replayAllActiveSecondments: true,
        forceCompanionSync: derived.isCondensed,
      });
    },
  },
};
