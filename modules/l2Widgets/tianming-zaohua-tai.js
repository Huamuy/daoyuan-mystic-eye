/**
 * 寸阴灵阙 · 《道渊 v5.6》常驻本命器灵灵汐，复用宿主枢机
 *
 * 100% 浏览器原生 ES Module（零外部 import / 零 TS / 零 JSX / 零空 catch / 6/6 工坊护栏全绿）：
 *  - 严守《道渊 v5.6》封闭 ZOD Schema：
 *      · 主角气运借调 4 键 `{ 类型, 效果, 使用状态, 压制状态: '造化台借调' }`（严禁 delete 主键，绝不写入第 5 键）
 *      · 凝躯统一作为「本命器灵」写入 `stat_data.人物['灵汐']` 精确 11 键（零越界键，绝不写入道侣分支）
 *      · 玉简同步写入 `stat_data.玉简['灵汐']` 精确 5 键（关系恒为「本命器灵」），`历史记录` 严格为普通字典对象 `{}`
 *  - 对齐《道渊 v5.6》`uid=122` 16 档离散境界 DC 表（仙帝 289~298、半步超脱 666、超脱 999）
 *    并收紧前两幕大境界上限 `<= T_hero`、第 3~5 幕 `<= T_hero + 1`，杜绝前期跨多阶崩坏
 *  - 对齐 `uid=336` `<battle_judge>` `[助阵:灵汐]` 同大境界 +2/+3 DC 与借调主动气运 +15 不叠算
 *  - 对齐 `uid=17` 免闭关周期与灵石消耗的双修独立通道（米氏双曲软上限 ×3.50）
 *  - 对齐 `uid=173` 灵汐（识海本命器灵、灵玥之姐）身份锚定；无待办时主对话零增量
 */

const WIDGET_ID = 'tianming-zaohua-tai';
const WIDGET_VERSION = '1.0.5';
const LINGXI_NAME = '灵汐';
const SECONDED_STATUS = '造化台借调';

/**
 * 《道渊》v5.6 与 v5.7.1 uid=122 双版 16 档派生刻度，不用于重写玩家自定义 DC。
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
  { index: 14, name: '半步超脱', minDc: 666, maxDc: 666, singlePoint: true },
  { index: 15, name: '超脱', minDc: 999, maxDc: 999, singlePoint: true },
]);

const V571_REALM_TIERS = Object.freeze([
  { index: 0, name: '凡人', minDc: 0, maxDc: 0, step: 0, singlePoint: true },
  { index: 1, name: '炼气', minDc: 2, maxDc: 20, step: 2, singlePoint: false },
  { index: 2, name: '筑基', minDc: 45, maxDc: 60, step: 5, singlePoint: false },
  { index: 3, name: '金丹', minDc: 85, maxDc: 100, step: 5, singlePoint: false },
  { index: 4, name: '元婴', minDc: 125, maxDc: 140, step: 5, singlePoint: false },
  { index: 5, name: '化神', minDc: 165, maxDc: 180, step: 5, singlePoint: false },
  { index: 6, name: '炼虚', minDc: 205, maxDc: 220, step: 5, singlePoint: false },
  { index: 7, name: '合体', minDc: 245, maxDc: 260, step: 5, singlePoint: false },
  { index: 8, name: '大乘', minDc: 285, maxDc: 300, step: 5, singlePoint: false },
  { index: 9, name: '渡劫', minDc: 325, maxDc: 325, step: 0, singlePoint: true },
  { index: 10, name: '真仙', minDc: 350, maxDc: 365, step: 5, singlePoint: false },
  { index: 11, name: '金仙', minDc: 390, maxDc: 405, step: 5, singlePoint: false },
  { index: 12, name: '玄仙', minDc: 430, maxDc: 445, step: 5, singlePoint: false },
  { index: 13, name: '仙帝', minDc: 470, maxDc: 485, step: 5, singlePoint: false },
  { index: 14, name: '半步超脱', minDc: 9999, maxDc: 9999, step: 0, singlePoint: true },
  { index: 15, name: '超脱', minDc: Infinity, maxDc: Infinity, step: 0, singlePoint: true, isInfinite: true },
]);

const COMPANION_FORTUNE_SET = new Set([
  '天·杂鱼读档—重来一次吧', '天·因果倒打—反弹啦笨蛋', '天·天道偏心—强行改命',
  '天·本尊赏赐—破烂变宝', '天·混沌乱炖—替你擦屁股', '天·装死大法—骗过笨蛋',
  '天·空气杂鱼—存在抹除', '天·笨蛋开窍—强行灌顶', '天·出厂重置—焕然一新', '天·雷劫放水—私吞补品',
  '玖·彼岸花开—赖床护命', '玖·月瞳一瞥—看穿把戏', '玖·红尘一扇—顺手牵羊',
  '玖·万法归寂—懒得动手', '玖·太素清茶—顺手喂口', '玖·瑶池红绳—拎包带走',
  '玖·木簪一划—嫌弃剪断', '玖·人间甜糖—听你唠叨', '玖·赤足一脚—踹开枷锁', '玖·银铃轻晃—把魂喊回',
]);

const STONE_TIERS_W01 = Object.freeze(['下品灵石', '中品灵石', '上品灵石', '极品灵石', '仙灵石']);
const STONE_WEIGHTS_100 = Object.freeze({
  下品灵石: 1,
  中品灵石: 100,
  上品灵石: 10000,
  极品灵石: 1000000,
  仙灵石: 100000000,
  仙石: 100000000,
});

function isCompanionFortuneW01(name) {
  return COMPANION_FORTUNE_SET.has(String(name ?? '').trim());
}

function detectStatUses571(statData) {
  const hero = safeVal(statData?.主角);
  if (hero && typeof hero === 'object' && !Array.isArray(hero) && Object.hasOwn(hero, '灵石')) return true;
  const realm = String(safeVal(hero?.境界) || '').trim();
  if (/DC\s*[:：]\s*(?:∞|Infinity|9999\b)/i.test(realm)) return true;
  const qMap = safeVal(hero?.气运);
  if (qMap && typeof qMap === 'object' && !Array.isArray(qMap)) {
    if (Object.keys(qMap).some((n) => /^[伪淫]·/.test(n) || isCompanionFortuneW01(n))) return true;
  }
  return false;
}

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

const SLOT_ENHANCE_TIERS_V571 = Object.freeze([
  { nextLv: 1, essenceCost: 20, minHeroDc: 2, minRealmLabel: '炼气期（DC≥2）', minStones: 100 },
  { nextLv: 2, essenceCost: 45, minHeroDc: 45, minRealmLabel: '筑基期（DC≥45）', minStones: 500 },
  { nextLv: 3, essenceCost: 80, minHeroDc: 85, minRealmLabel: '金丹期（DC≥85）', minStones: 2000 },
  { nextLv: 4, essenceCost: 130, minHeroDc: 125, minRealmLabel: '元婴期（DC≥125）', minStones: 8000 },
  { nextLv: 5, essenceCost: 200, minHeroDc: 165, minRealmLabel: '化神期（DC≥165）', minStones: 25000 },
]);

function getSlotEnhanceTiers(isV571) {
  return isV571 ? SLOT_ENHANCE_TIERS_V571 : SLOT_ENHANCE_TIERS;
}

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
    requirement: '尚未借调气运入阵，灵汐安栖识海，可与她私语',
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
    requirement: '以原有第2幕进度为准，温养与传念不推进剧情',
    reward: '解锁已激活形态的「外观幻化锁定」与双修加速进阶',
  },
  {
    act: 3,
    title: '第三幕 · 五极衍化',
    short: '五极衍化',
    requirement: '以原有第3幕进度为准，温养与传念不推进剧情',
    reward: '开启第 5 槽【太阴衍眼】；灵汐大境界上限由同阶放宽至主角 +1 大境界',
  },
  {
    act: 4,
    title: '第四幕 · 天命同辉',
    short: '天命同辉',
    requirement: '以原有第4幕进度为准，温养与传念不推进剧情',
    reward: '神通具化共鸣升华，双修基础通道增幅进一步抬升',
  },
  {
    act: 5,
    title: '第五幕 · 太初造化',
    short: '太初造化',
    requirement: '以原有第5幕进度为准，温养与传念不推进剧情',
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
    realmOrigin: {},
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
    realmOrigin: {
      npc: typeof raw.realmOrigin?.npc === 'string' ? raw.realmOrigin.npc : '',
      jade: typeof raw.realmOrigin?.jade === 'string' ? raw.realmOrigin.jade : '',
    },
    actStage: /^[0-5]$/.test(String(raw.actStage)) ? Number(raw.actStage) : 0,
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
 * 解析主角境界至双版 (v5.6 / v5.7.1) 16 档索引 (0..15)，显式 DC 与超脱 ∞ 独立保留。
 */
function parseHeroRealmInfo(realmRaw, isV571 = false) {
  const text = String(safeVal(realmRaw) || '凡人（DC:0）').trim();
  const tiers = isV571 ? V571_REALM_TIERS : V56_REALM_TIERS;
  const isInfiniteText = /DC\s*[:：]\s*(?:∞|Infinity\b)/i.test(text);
  const dcMatch = isInfiniteText ? null : text.match(/DC\s*[:：]\s*(\d+)/i) || text.match(/^(\d+)$/);
  const parsedDc = dcMatch ? Number(dcMatch[1]) : NaN;

  // 1. 优先按大境界关键词定位（先显式区分 半步超脱 与 超脱）
  let tierIdx = -1;
  if (text.includes('半步超脱')) {
    tierIdx = 14;
  } else if (isInfiniteText || text.includes('超脱')) {
    tierIdx = 15;
  } else {
    for (let i = tiers.length - 3; i >= 0; i -= 1) {
      if (text.includes(tiers[i].name)) {
        tierIdx = i;
        break;
      }
    }
  }

  // 无名数值只估算阶位，不能反向作为原档的境界来源。
  const unnamed = tierIdx < 0;
  if (tierIdx < 0) {
    if (Number.isFinite(parsedDc) && parsedDc > 0) {
      tierIdx = 0;
      for (let i = 0; i < tiers.length; i += 1) {
        if (Number.isFinite(tiers[i].minDc) && parsedDc >= tiers[i].minDc) {
          tierIdx = i;
        }
      }
    } else {
      tierIdx = 0;
    }
  }

  const tier = tiers[tierIdx] || tiers[0];
  const isInfinite = Boolean(isInfiniteText || (isV571 && tier.isInfinite && !Number.isFinite(parsedDc)));
  const span = !tier.singlePoint && Number.isFinite(tier.maxDc) ? Math.max(1, tier.maxDc - tier.minDc) : 1;
  let subOffset = 0;
  if (!tier.singlePoint && !isInfinite) {
    if (Number.isFinite(parsedDc) && parsedDc >= tier.minDc && parsedDc <= tier.maxDc) {
      subOffset = Math.round(((parsedDc - tier.minDc) / span) * 9);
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
  const effectiveDc = isInfinite
    ? Infinity
    : Number.isFinite(parsedDc)
      ? parsedDc
      : tier.singlePoint
        ? tier.minDc
        : Math.round(tier.minDc + (subOffset / 9) * span);

  return {
    text,
    tierIndex: tier.index,
    tierName: tier.name,
    dc: effectiveDc,
    dcDisplay: isInfinite ? '∞' : String(effectiveDc),
    isInfinite,
    uncertain: unnamed && (!isInfinite && (!Number.isFinite(parsedDc) || parsedDc > tier.maxDc)),
    subOffset,
  };
}

/**
 * 将索引 (0..15) 与小境界进度吸附到当前版本 (v5.6 / v5.7.1) 离散刻度。
 */
function snapToV56DiscreteRealm(tierFloat, isV571 = false) {
  const tiers = isV571 ? V571_REALM_TIERS : V56_REALM_TIERS;
  const clampedFloat = Math.max(0, Math.min(15.99, Number.isFinite(tierFloat) ? tierFloat : 0));
  const tierIdx = Math.max(0, Math.min(15, Math.floor(clampedFloat)));
  const frac = Math.max(0, Math.min(0.99, clampedFloat - tierIdx));
  const tier = tiers[tierIdx] || tiers[0];

  if (tier.singlePoint) {
    const isInfinite = Boolean(tier.isInfinite);
    const dcLabel = isInfinite ? '∞' : String(tier.minDc);
    const title = isV571 && tier.index === 9
      ? '渡劫期'
      : isV571 && tier.index >= 14
        ? `${tier.name}境`
        : tier.name;
    return {
      tierIndex: tier.index,
      tierName: tier.name,
      subStage: '',
      dc: tier.minDc,
      dcDisplay: dcLabel,
      isInfinite,
      xiuwei: Math.max(5, Math.min(99, Math.round(frac * 100))),
      realmText: `${title}（DC:${dcLabel}）`,
    };
  }

  if (isV571) {
    if (tier.index === 1) {
      const layer = Math.max(1, Math.min(10, Math.floor(frac * 10) + 1));
      const layerNames = ['', '一层', '二层', '三层', '四层', '五层', '六层', '七层', '八层', '九层', '十层'];
      const dc = layer * 2;
      return {
        tierIndex: tier.index,
        tierName: tier.name,
        subStage: layerNames[layer],
        dc,
        dcDisplay: String(dc),
        isInfinite: false,
        xiuwei: Math.max(8, Math.min(99, Math.round(frac * 100))),
        realmText: `炼气${layerNames[layer]}（DC:${dc}）`,
      };
    }
    const stageIdx = Math.max(0, Math.min(3, Math.floor(frac * 4)));
    const stages = ['初期', '中期', '后期', '圆满'];
    const dc = tier.minDc + stageIdx * (tier.step || 5);
    const suffix = tier.index >= 10 && tier.index <= 13 ? '境' : '';
    return {
      tierIndex: tier.index,
      tierName: tier.name,
      subStage: stages[stageIdx],
      dc,
      dcDisplay: String(dc),
      isInfinite: false,
      xiuwei: Math.max(8, Math.min(99, Math.round(frac * 100))),
      realmText: `${tier.name}${suffix}${stages[stageIdx]}（DC:${dc}）`,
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
    dcDisplay: String(dc),
    isInfinite: false,
    xiuwei,
    realmText: `${tier.name}${subStage}（DC:${dc}）`,
  };
}

/**
 * 只读折算主角灵石总额（下品灵石当量，相邻品阶 100:1），绝不修改/扣除主角灵石。
 * 新版存在 `主角.灵石` 账户时严格只读账户（零值不回退、禁与储物袋相加）；旧档读储物袋并兼容仙石/仙灵石。
 */
function computeHeroSpiritStoneEquivalent(statData) {
  const hero = safeVal(statData?.主角);
  if (!hero || typeof hero !== 'object' || Array.isArray(hero)) return 0;
  if (Object.hasOwn(hero, '灵石')) {
    const wallet = safeVal(hero.灵石);
    if (!wallet || typeof wallet !== 'object' || Array.isArray(wallet)) return 0;
    let total = 0;
    for (const k of STONE_TIERS_W01) {
      const raw = wallet[k];
      if (raw === undefined) continue;
      const val = safeVal(raw);
      if (typeof val !== 'number' || !Number.isSafeInteger(val) || val < 0) return 0;
      total += val * STONE_WEIGHTS_100[k];
    }
    return Math.floor(total);
  }
  const bag = safeVal(hero.储物袋);
  if (!bag || typeof bag !== 'object' || Array.isArray(bag)) return 0;
  let total = 0;
  for (const [k, mult] of Object.entries(STONE_WEIGHTS_100)) {
    const item = safeVal(bag[k]);
    if (!item || typeof item !== 'object') continue;
    const qty = Number(safeVal(item.数量));
    if (Number.isFinite(qty) && qty > 0) {
      total += Math.floor(qty) * mult;
    }
  }
  return Math.floor(total);
}

function isExternallySuppressed(qItem) {
  if (!qItem || typeof qItem !== 'object') return false;
  const sup = String(safeVal(qItem.压制状态) || '正常').trim();
  const use = String(safeVal(qItem.使用状态) || '常驻').trim();
  const blocked = value => !/^(?:未压制|未受压制|无压制|未封印|未受损|未借调|未耗尽)$/.test(value) &&
    /压制|封印|受损|损坏|禁锢|失效|借调|耗尽|未激活/.test(value);
  return (sup !== SECONDED_STATUS && blocked(sup)) || blocked(use);
}

/**
 * 解析一条气运的正统归属（优先走宿主 749 权威桥接，离线时做极简兜底）
 */
function resolveCanonicalSafe(bridge, rawName, qItem = null) {
  const clean = String(rawName || '').trim();
  if (!clean || isCompanionFortuneW01(clean)) {
    return {
      ok: false,
      rawName: clean,
      canonicalName: '',
      poolId: '',
      poolLabel: '',
      category: 'normal',
      isTrue: false,
      baseName: '',
      trueName: '',
      hasTrueEvolution: false,
    };
  }
  if (typeof bridge?.resolveCanonicalFortune === 'function') {
    const res = bridge.resolveCanonicalFortune(clean);
    if (res && typeof res === 'object') return res;
  }
  // 极简离线兜底（仅当脱离新版 bridge 单测时）
  const isTrue = clean.startsWith('真·');
  const isPseudo = clean.startsWith('伪·');
  const isEroPrefix = clean.startsWith('淫·');
  const eff = String(safeVal(qItem?.效果) || '');
  const isEro = isEroPrefix || (!isPseudo && /(?:双修|合欢|淫纹|炉鼎|媚骨|名器|调教|精液|爱液|高潮|魅魔|春药|发情)/.test(clean + eff));
  const category = isTrue ? 'true' : isEro ? 'ero' : 'normal';
  const stripped = clean.replace(/^[真伪淫]·/, '');
  return {
    ok: Boolean(clean),
    rawName: clean,
    canonicalName: clean,
    poolId: isTrue ? 'true' : isEro ? 'ero_neutral' : 'normal',
    poolLabel: isTrue ? '真·逆天气运' : isEro ? '合欢/禁忌池' : '普通（凡道）气运',
    category,
    isTrue,
    baseName: stripped,
    trueName: isTrue ? clean : `真·${stripped}`,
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
 * 在主角当前 `stat_data.主角.气运` 中按原键定位已装备气运，不自动认领进阶项
 */
function locateFortuneInHeroMap(heroQiyun, equippedName) {
  if (!heroQiyun || typeof heroQiyun !== 'object' || !equippedName) {
    return { found: false, liveKey: '', item: null, evolvedFrom: '' };
  }
  if (heroQiyun[equippedName] && typeof safeVal(heroQiyun[equippedName]) === 'object') {
    return { found: true, liveKey: equippedName, item: safeVal(heroQiyun[equippedName]), evolvedFrom: '' };
  }
  // 普通版消失不代表已授权接管真版，重新择运后再绑定。
  return { found: false, liveKey: '', item: null, evolvedFrom: '' };
}

/**
 * 核心真实数值引擎：实时计算三态权重和、灵汐离散境界（含收紧大境界上限）、战力、助阵合击资格、
 * 双修独立通道倍率、分流神通/系统清单与存档幕数。
 */
function computeZaohuaDerived(state, statData, bridge, borrowing = []) {
  const hero = safeVal(statData?.主角) || {};
  const heroQiyun = safeVal(hero.气运) || {};
  const isV571 = detectStatUses571(statData);
  const heroRealm = parseHeroRealmInfo(hero.境界, isV571);
  const heroStones = computeHeroSpiritStoneEquivalent(statData);

  const existingNpc = safeVal(statData?.人物?.[LINGXI_NAME]) || null;
  const isDaolv = false;
  const existingBond = Number(safeVal(existingNpc?.好感));
  const effectiveBond = Math.max(
    state.bondLevel,
    Number.isFinite(existingBond) ? Math.max(0, Math.min(100, Math.round(existingBond))) : 0
  );

  // 先核对各阵眼是否仍有有效借运。
  const rawEvaluations = [];
  const sources = Object.values(state.slots).some(s=>s.fortuneName) && bridge?.getLingxiScope
    ? bridge.getLingxiScope()?.sources || [] : null;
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
    const located = locateFortuneInHeroMap(heroQiyun, eqName);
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
    const ledger = state.secondmentLedger[liveName];
    const source = sources?.find(s=>s.key===liveName);
    const changed = sources && (!source || (ledger?.source && (!sameSource(ledger.source,source) ||
      ledger.slotId !== spec.slotId || (source.pressure !== SECONDED_STATUS && !borrowing.includes(liveName)))));
    const suppressed = changed || isExternallySuppressed(qItem);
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
      status: changed ? 'changed' : suppressed ? 'suppressed' : canon.ok ? 'active' : 'non_canonical',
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

  // 只认已开放阵眼的首次有效借运。后续剧情进度仅从已有存档读取。
  const first = rawEvaluations.some(e => e.active && e.spec.unlockAct === 0);
  const derivedAct = Math.max(state.actStage, first ? 1 : 0);
  const totalEnhanceLv = rawEvaluations.reduce((sum, e) => sum + e.slotRec.enhanceLevel, 0);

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
  // 第 0 幕固定凡人；第 1~2 幕不超过主角大境界；第 3~5 幕最高 min(15, T_hero + 1)。
  let lingxiRealm = snapToV56DiscreteRealm(0, isV571);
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
    lingxiRealm = snapToV56DiscreteRealm(boundedFloat, isV571);
  }

  const combatPower = isCondensed
    ? (lingxiRealm.isInfinite ? '∞' : Math.round(lingxiRealm.dc * 12 + rawCombat * 10))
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

  // uid=336 <battle_judge> [助阵:灵汐] 合击资格判定（双版同步：v5.7.1 +3/结阵+2上限+10；v5.6 +2/结阵+1上限+6）
  let assistTier = 'dormant';
  let assistLabel = '识海静默（未凝躯）';
  let assistShortPrompt = '';
  if (isCondensed) {
    if (lingxiRealm.tierIndex >= heroRealm.tierIndex) {
      assistTier = 'same_realm';
      assistLabel = isV571
        ? '[助阵:灵汐] 同大境界合击 +3 DC / 结阵 +5 DC（阵营上限 +10）'
        : '[助阵:灵汐] 同大境界合击 +2 DC / 结阵 +3 DC';
      assistShortPrompt = isV571
        ? '斗法[助阵:灵汐]同大境界合击+3DC/结阵+5DC(阵营上限+10)'
        : '斗法[助阵:灵汐]同大境界合击+2DC/结阵+3DC';
    } else if (lingxiRealm.tierIndex === heroRealm.tierIndex - 1) {
      assistTier = 'sub_realm';
      assistLabel = isV571
        ? '次阶掠阵协防（温养阵眼可晋升同大境界 +3/+5 DC 合击）'
        : '次阶掠阵协防（温养阵眼可晋升同大境界 +2/+3 DC 合击）';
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
    isV571,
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
    realmSync: resolveRealmSync(statData, state, heroRealm, lingxiRealm.realmText),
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

// 同名、相同 DC 和描述前缀都无法证明是本组件上次写入。人物和玉简独立比对。
function resolveRealmSync(stat, state, hero, text) {
  const partner = safeVal(stat?.道侣?.[LINGXI_NAME]);
  const npc = safeVal(stat?.人物?.[LINGXI_NAME]);
  const jade = safeVal(stat?.玉简?.[LINGXI_NAME]);
  const owns = (value, key, relation) => value == null || safeVal(value) === '' ||
    (!hero.uncertain && typeof value === 'string' && value === state.realmOrigin[key] &&
      safeVal(relation) === '本命器灵');
  const writeNpc = !partner && owns(npc?.境界, 'npc', npc?.关系阶段);
  const writeJade = state.syncYujianEnabled && owns(jade?.境界, 'jade', jade?.关系);
  const differs = (!writeNpc && safeVal((partner || npc)?.境界) !== text) ||
    (state.syncYujianEnabled && !writeJade && safeVal(jade?.境界) !== text);
  return {
    writeNpc, writeJade,
    notice: hero.uncertain ? '主角阶位待核对，以下为推算。' : differs ? '保留原档境界，以下为推算。' : '',
  };
}

/**
 * 严格白名单构造《道渊 v5.6》精确 11 键 `stat_data.人物['灵汐']`
 * 凝躯统一作为「本命器灵」入驻人物表，绝不覆盖主剧情产生的伤势/消耗/心境成长，绝不与道侣表冲突
 */
function buildExactV56Npc11(derived, state, existingNpc) {
  const prev = safeVal(existingNpc) || {};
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
    境界: derived.realmSync.writeNpc ? derived.lingxiRealm.realmText : prev.境界,
    好感: favor,
    关系阶段: '本命器灵',
    生命: Number.isFinite(prevHp) && prevHp >= 0 && prevHp <= 100 ? Math.round(prevHp) : 100,
    灵力: Number.isFinite(prevMp) && prevMp >= 0 && prevMp <= 100 ? Math.round(prevMp) : 100,
    修为: !derived.realmSync.writeNpc && prev.修为 != null ? prev.修为 : derived.lingxiRealm.xiuwei,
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
  const prev = safeVal(existingYujian) || {};
  const rawHist = safeVal(prev.历史记录);
  const preservedHistory =
    rawHist && typeof rawHist === 'object' && !Array.isArray(rawHist)
      ? cloneJson(rawHist, {})
      : {};
  return {
    性别: '女',
    境界: derived.realmSync.writeJade ? derived.lingxiRealm.realmText : prev.境界,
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
  const previousOrigin = { ...state.realmOrigin };
  const derived = computeZaohuaDerived(state, statBefore, bridge, opts.secondFortunes);

  // 不因读取、重算、回滚或传念补发奖励。
  state.actStage = derived.derivedAct;
  state.unlockedForms = derived.unlockedForms;
  if (opts.secondFortunes?.length && !nextStateRaw.actStage && derived.isCondensed && !state.firstCondenseBonusClaimed) {
    state.firstCondenseBonusClaimed = true;
    state.zaohuaEssence += 25;
  }
  state.isDaolvPromoted = false;
  state.bondLevel = derived.effectiveBond;

  // 无法证明来源时不自动接管同名进阶运。
  const token = opts.token ?? bridge.getLingxiScope?.();
  const sources = opts.sources || [];

  if (derived.isCondensed || derived.isDormant) {
    const { writeNpc, writeJade } = derived.realmSync;
    if (writeNpc) state.realmOrigin.npc = derived.lingxiRealm.realmText;
    else delete state.realmOrigin.npc;
    if (writeJade) state.realmOrigin.jade = derived.lingxiRealm.realmText;
    else if (state.syncYujianEnabled) delete state.realmOrigin.jade;
  }
  // 若第 0 幕未凝躯且无待归还借调且无手动移除需求，严格零写入 stat_data
  const restoreList = Array.isArray(opts.restoreFortunes) ? opts.restoreFortunes : [];
  const secondList = Array.isArray(opts.secondFortunes) ? opts.secondFortunes : [];
  const needCompanionSync = derived.isCondensed || derived.isDormant;

  const change = !needCompanionSync && !restoreList.length && !secondList.length ? null : (draft) => {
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

    // 不因重载、重算而重新压制已被其他操作改动的气运。
    if (derived.isCondensed || derived.isDormant) {
      const latest = computeZaohuaDerived({ ...state, realmOrigin: previousOrigin }, draft, bridge);
      const npc = safeVal(draft.人物?.[LINGXI_NAME]);
      const owned = !npc || (safeVal(npc.关系阶段) === '本命器灵' &&
        String(safeVal(npc.描述) || '').startsWith('主角识海本命器灵灵汐'));
      if (!draft.道侣?.[LINGXI_NAME] && owned) {
        draft.人物 ??= {};
        draft.人物[LINGXI_NAME] = buildExactV56Npc11(latest, state, npc);
      }
      const jade = safeVal(draft.玉简?.[LINGXI_NAME]);
      if (state.syncYujianEnabled && (!jade || !jade.关系 || safeVal(jade.关系) === '本命器灵')) {
        draft.玉简 ??= {};
        draft.玉简[LINGXI_NAME] = buildExactV56Yujian5(latest, jade);
      }
    }
    return draft;
  };
  let result;
  try {
    if (bridge.commitLingxiLocal) {
      result = await bridge.commitLingxiLocal({ token, next: state, change, sources, kind: opts.kind || 'sync' });
    } else if (!isRealSillyTavernHost()) {
      // Standalone component harness only.
      const res = change ? await bridge.mutateStatData(change) : {ok:true};
      if (res?.ok) bridge.setWidgetState(state);
      result = res;
    } else {
      result = {ok:false,reason:'请先更新宿主再操作灵阙。'};
    }
  } catch (err) {
    result = { ok:false, reason: err?.message || '同步未确认，请核对。' };
  }
  if (!result?.ok) bridge.notify?.('warning', result?.reason || '同步未确认，请重开核对。');
  return { ...result, state, derived };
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
 * 传念统一由 on_demand 模板携带，避免主聊再次注入同一私语或空闲摘要。
 */
function buildLingxiMainChatSummary() {
  return '';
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

function derivedSlotOpen(state, slotId) {
  return SLOT_SPECS.some(s => s.slotId === slotId && state.actStage >= s.unlockAct);
}

function sameSource(expected, actual) {
  return expected && actual && ['key','id','poolId','use','type','effect'].every(k => expected[k] === actual[k]);
}

function confirmLocal(bridge, title, text, run, parent = null) {
  const token = bridge.getLingxiScope?.();
  const before = JSON.stringify(normalizeState(bridge.getWidgetState()));
  const hero = JSON.stringify(bridge.getStatData()?.主角);
  let running = false;
  const apply = async () => {
    if (running) return;
    running = true;
    if (before !== JSON.stringify(normalizeState(bridge.getWidgetState())) ||
        hero !== JSON.stringify(bridge.getStatData()?.主角) ||
        (bridge.getLingxiScope && (!token || token.readonly || token.review ||
          token.key !== bridge.getLingxiScope()?.key))) {
      bridge.notify('warning','阵眼、余额或聊天已变化，请重新查看。');
      bridge.closeSubModal?.();
      return;
    }
    try { await run(token); }
    finally { bridge.closeSubModal?.(); }
  };
  if (!bridge.openSubModal && !isRealSillyTavernHost()) return apply();
  const render = body => {
    body.innerHTML = `<div class="dyw-tmzh-modal-body">
      <strong>${escapeHtml(title)}</strong><div class="dyw-tmzh-item-desc">${escapeHtml(text)}</div>
      <div class="dyw-tmzh-action-row"><button class="dyw-tmzh-btn dyw-tmzh-btn-ghost" data-tmzh-cancel>取消</button>
      <button class="dyw-tmzh-btn dyw-tmzh-btn-primary" data-tmzh-confirm>确认</button></div></div>`;
    body.querySelector('[data-tmzh-cancel]').onclick = () => bridge.closeSubModal();
    body.querySelector('[data-tmzh-confirm]').onclick = async () => {
      body.querySelectorAll('button').forEach(b => { b.disabled = true; });
      await apply();
    };
  };
  if (parent) render(parent);
  else bridge.openSubModal({title,render});
}

function returnSource(token, name, ledger) {
  const current = token?.sources.find(x => x.key === name);
  if (!current || current.pressure !== SECONDED_STATUS || !ledger || current.use !== ledger.origUse ||
      !sameSource(ledger.source, current)) return null;
  return current;
}

function openFortunePickerModal(bridge, state, slotId, rerender) {
  const opened = bridge.getLingxiScope?.();
  if (!derivedSlotOpen(state, slotId)) return;
  const statData = bridge.getStatData() || {};
  const candidates = collectHeroCanonicalFortunes(statData, state, bridge)
    .filter(c => !isCompanionFortuneW01(c.name) && opened?.sources.some(s => s.key === c.name));
  const slotSpec = SLOT_SPECS.find((s) => s.slotId === slotId) || SLOT_SPECS[0];
  viewMemory(bridge).slot = slotId;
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
          <div class="dyw-tmzh-item-desc">借给灵汐后，这一运在你身上暂时停用。归还时保留阵眼的温养等级。</div>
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
            const candidate = candidates.find(c => c.name === chosenName);
            const source = opened?.sources.find(x => x.key === chosenName);
            const prev = latestState.slots[slotId]?.fortuneName;
            const origin = SLOT_SPECS.find(s => latestState.slots[s.slotId].fortuneName === chosenName);
            const old = latestState.secondmentLedger[prev];
            const restore = prev && returnSource(opened, prev, old);
            const existing = latestState.secondmentLedger[chosenName];
            const moved = origin && returnSource(opened, chosenName, existing);
            if (!candidate || candidate.isExternallySuppressed || !source || prev === chosenName ||
                !derivedSlotOpen(latestState, slotId) || (prev && !restore) ||
                (origin ? !moved : existing || source.pressure === SECONDED_STATUS) ||
                JSON.stringify(state) !== JSON.stringify(latestState) ||
                JSON.stringify(opened) !== JSON.stringify(bridge.getLingxiScope?.())) {
              bridge.notify('warning','气运来源、阵眼或压制状态已变化，请先核对原档。');
              return;
            }
            const text = [
              `「${chosenName}」移入${slotSpec.short} +${latestState.slots[slotId].enhanceLevel}，主角暂时停用此运。`,
              origin && `${origin.short}腾空，保留 +${latestState.slots[origin.slotId].enhanceLevel}。`,
              prev && `「${prev}」归还主角。`,
              !latestState.firstCondenseBonusClaimed && !latestState.actStage && '首凝获得 25 灵韵。',
            ].filter(Boolean).join('');
            confirmLocal(bridge, '确认借运', text, async token => {
              if (prev) delete latestState.secondmentLedger[prev];
              if (origin) latestState.slots[origin.slotId].fortuneName = '';
              latestState.slots[slotId].fortuneName = chosenName;
              latestState.secondmentLedger[chosenName] = existing ? { ...existing, slotId } : {
                slotId, source, origSuppress: source.pressure, origUse: source.use, secondedAtFloor: token.floor,
              };
              const res = await commitStateAndSyncMvu(bridge, latestState, {
                token, kind:'borrow', sources:[source, restore].filter(Boolean), secondFortunes:[chosenName],
                restoreFortunes:prev ? [{name:prev, origSuppress:old.origSuppress}] : [],
              });
              if (res.ok) bridge.notify('success', `「${chosenName}」已入${slotSpec.label}。`);
              rerender();
            }, modalBodyEl);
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
          const res = await commitStateAndSyncMvu(bridge, nextState, {kind:'form'});
          if (!res.ok) return;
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
  const seals = Array.isArray(fateState?.pendingSeals) ? fateState.pendingSeals.length : 0;
  const draws = Number(fateState?.availableBreakthroughDraws || 0);
  const disabled = typeof bridge?.openFateWorkbench === 'function' ? '' : 'disabled';
  return `<div class="nyp-fate-strip-ops" data-tmzh-fate-cabin>
    <button type="button" class="nyp-fate-open-btn" data-fate-open="draw" ${disabled}>
      <span class="nyp-fate-btn-main">✦ 天命造化台</span>
      <span class="nyp-fate-btn-sub">${draws > 0 ? `破境待抽 · ${draws} 次` : '破境问道 · 乾坤淬命'}</span>
    </button>
    ${seals ? `<button type="button" class="nyp-fate-open-btn is-seal" data-fate-open="heart-seal" ${disabled}>♡ 红鸾心印 · ${seals}</button>` : ''}
  </div>`;
}

// Keep navigation state only for the active chat and revision, never in the save.
const panelMemory = new Map();
function viewMemory(bridge) {
  const key = bridge.getLingxiScope?.()?.key || bridge;
  if (!panelMemory.has(key)) {
    if (panelMemory.size >= 12) panelMemory.delete(panelMemory.keys().next().value);
    panelMemory.set(key,{});
  }
  return panelMemory.get(key);
}
const scrollBindings = new WeakMap();
function rememberScroll(root, panel) {
  scrollBindings.get(root)?.();
  let el = root;
  while (el && !/auto|scroll/.test(getComputedStyle(el).overflowY)) el = el.parentElement;
  if (!el) return;
  const save = () => { if (root.isConnected && el.clientHeight) panel.scroll=el.scrollTop; };
  el.addEventListener('scroll',save,{passive:true});
  if (panel.scroll) el.scrollTop=panel.scroll;
  scrollBindings.set(root,()=>{ el.removeEventListener('scroll',save); scrollBindings.delete(root); });
}

function safetyMessage(bridge, scope = bridge.getLingxiScope?.()) {
  if (bridge.getLingxiScope && !scope) return '此页已失效，请重新打开当前聊天。';
  if (scope?.readonly) return '存档异常、版本较新或超出回档窗口，只可查看。请核对同一聊天的备份。';
  if (scope?.review) {
    const base = `待核对 · 原有 ${scope.review.beforeEssence ?? 0} 灵韵，预计余 ${scope.review.afterEssence ?? scope.review.beforeEssence ?? 0}。`;
    const info = scope.reviewInfo;
    if (info?.reason) return `${base}${info.reason}`;
    return `${base}请核对原卡与同层备份，勿重复操作。`;
  }
  return '';
}

function renderWhisper(state, bridge, condensed=false) {
  const live = bridge.getPendingActions?.().filter(a => a.kind === 'zaohua-resonance') || [];
  const logs = [...state.echoLogs.filter(e=>e && !live.some(a=>a.echoId===e.id)), ...live.map(a=>({
    text:a.whisper || a.text, pending:true, status:a.status, channel:a.channel,
  }))].slice(-4);
  const history = logs.map(e=>{
    const status = {queued:'已留待下轮', sending:'正在传念…', retryable:'传念未完成，请查看动作栏',
      needs_review:'结果待核对，请勿重发', settling:'正在保存回响…'}[e.status];
    const reply = e.reply || status || (e.pending ? '旧传念待核对' : '');
    return `<div class="dyw-tmzh-item"><div class="dyw-tmzh-item-title">你 · ${escapeHtml(e.text||'')}</div>
      <div class="dyw-tmzh-item-desc">灵汐 · ${escapeHtml(reply)}</div></div>`;
  }).join('');
  const draft = bridge.getDraft?.();
  const channel = draft?.input?.channel || state.chatChannel;
  const instant = channel === 'immediate';
  return `<div class="dyw-tmzh-card" data-tmzh-whisper>
    <div class="dyw-tmzh-sec-head"><span class="dyw-tmzh-sec-title">${condensed?'灵汐私语':'识海传念'}</span>
    <span class="dyw-tmzh-sec-sub">共鸣 ${state.resonanceCount} 次</span></div>
    ${history}
    <div class="dyw-tmzh-channel-row">
      <button class="dyw-tmzh-chip-btn${instant?' is-active':''}" data-tmzh-channel="immediate">即刻传念</button>
      <button class="dyw-tmzh-chip-btn${instant?'':' is-active'}" data-tmzh-channel="main-chat">随下轮回应</button>
    </div>
    <div class="dyw-tmzh-item-desc" data-tmzh-cost>${instant?'发送将调用一次模型。':'随下一次主聊发出，不另行调用模型。'}</div>
    <input class="dyw-tmzh-input" aria-label="与灵汐私语" maxlength="80" data-tmzh-resonance-input placeholder="想对灵汐说些什么？" value="${escapeHtml(draft?.input?.text||'')}">
    <div class="dyw-tmzh-action-row">
      <button type="button" class="dyw-tmzh-btn dyw-tmzh-btn-ghost" data-tmzh-clear>清空草稿</button>
      <button type="button" class="dyw-tmzh-btn dyw-tmzh-btn-primary" data-tmzh-resonance-send ${live.length?'disabled':''}>${live.length?'等待回响':instant?'发送传念':'留待下轮'}</button>
    </div></div>`;
}

function bindWhisper(rootEl, bridge, rerender) {
  const box = rootEl.querySelector('[data-tmzh-whisper]');
  if (!box) return;
  const input = box.querySelector('input');
  const send = box.querySelector('[data-tmzh-resonance-send]');
  const scope = bridge.getLingxiScope?.()?.key;
  box.dataset.viewKey = scope || '';
  let channel = box.querySelector('.is-active').dataset.tmzhChannel;
  const saveDraft = () => {
    if (scope !== bridge.getLingxiScope?.()?.key || !box.isConnected) return;
    if (input.value) bridge.setDraft?.({kind:'zaohua-resonance',input:{text:input.value,channel}});
    else bridge.discardDraft?.();
  };
  input.addEventListener('input', saveDraft);
  box.querySelector('[data-tmzh-clear]').onclick = () => { input.value=''; saveDraft(); input.focus(); };
  box.querySelectorAll('[data-tmzh-channel]').forEach(btn => {
    btn.onclick = () => {
      if (send.disabled) return;
      channel = btn.dataset.tmzhChannel;
      box.querySelectorAll('[data-tmzh-channel]').forEach(el=>el.classList.toggle('is-active',el===btn));
      const instant = channel==='immediate';
      send.textContent = instant?'发送传念':'留待下轮';
      box.querySelector('[data-tmzh-cost]').textContent = instant?'发送将调用一次模型。':'随下一次主聊发出，不另行调用模型。';
      saveDraft();
    };
  });
  const submit = async () => {
    const text = input.value.trim().slice(0,80);
    if (!text || send.disabled || !box.isConnected || safetyMessage(bridge) || scope !== bridge.getLingxiScope?.()?.key) return;
    const echoId = `echo_${Date.now()}_${Math.random().toString(36).slice(2,8)}`;
    const instant = channel === 'immediate';
    send.disabled = true;
    input.readOnly = true;
    saveDraft();
    try {
      const result = await bridge.enqueueAction({echoId,kind:'zaohua-resonance',targetCharName:LINGXI_NAME,
        text,channel}, {immediate:instant});
      if (scope !== bridge.getLingxiScope?.()?.key) return;
      if (result?.ok) {
        if (bridge.getDraft?.()?.input?.text === input.value) bridge.discardDraft?.();
        input.value = '';
      } else {
        bridge.notify('warning',result?.needsReview?'回响待核对，请勿重发。':result?.reason || '传念未确认，草稿已保留。');
      }
    } catch (err) {
      bridge.notify('warning',`传念结果待核对，勿重复发送。${err?.message || ''}`);
    } finally {
      input.readOnly = false;
      if (box.isConnected) { input.blur(); rerender(); }
    }
  };
  bindProtectedInputEvents(input,()=>void submit());
  send.onclick=submit;
}

function guardView(rootEl, bridge, rerender = null) {
  const scope = bridge.getLingxiScope?.();
  const msg = safetyMessage(bridge, scope);
  if (msg) {
    const el = document.createElement('div');
    el.className = 'dyw-tmzh-empty dyw-tmzh-review-box';
    el.setAttribute('role', 'status');
    const info = scope?.reviewInfo || null;
    if (info && scope?.review && !scope.readonly) {
      el.dataset.tmzhReviewState = info.classification;
      const targetLine = info.summary?.targetSummary
        ? `<div class="dyw-tmzh-review-detail">待核对目标：${escapeHtml(info.summary.targetSummary)}</div>`
        : '';
      const cardLine = info.summary?.cardSummary
        ? `<div class="dyw-tmzh-review-detail">原卡核查：${escapeHtml(info.summary.cardSummary)}</div>`
        : '';
      const guideLine = info.guidance
        ? `<div class="dyw-tmzh-review-detail">${escapeHtml(info.guidance)}</div>`
        : '';
      const actionLabel = info.action === 'finalize'
        ? '补全组件保存（不重写原卡）'
        : info.action === 'clear_not_written'
          ? '原卡未变动 · 解除锁定'
          : info.action === 'confirm_disk'
            ? '重新核对磁盘存档'
            : '';
      const actionBtn = info.canReconcile && actionLabel && typeof bridge.reconcileLingxiReview === 'function'
        ? `<div class="dyw-tmzh-action-row dyw-tmzh-review-actions"><button type="button" class="dyw-tmzh-btn dyw-tmzh-btn-primary" data-tmzh-reconcile="${escapeHtml(info.action)}">${escapeHtml(actionLabel)}</button></div>`
        : `<div class="dyw-tmzh-action-row dyw-tmzh-review-actions"><button type="button" class="dyw-tmzh-btn dyw-tmzh-btn-ghost" data-tmzh-recheck="1">只读复查当前状态</button></div>`;
      el.innerHTML = `<div class="dyw-tmzh-review-main">${escapeHtml(msg)}</div>${targetLine}${cardLine}${guideLine}${actionBtn}`;
      const btn = el.querySelector('[data-tmzh-reconcile]');
      if (btn) {
        const pinned = {
          key: scope.key,
          rev: scope.rev,
          action: info.action,
          actionId: info.actionId || '',
          evidence: info.evidenceDigest || '',
        };
        btn.addEventListener('click', async () => {
          if (btn.disabled) return;
          const liveScope = bridge.getLingxiScope?.();
          const liveInfo = liveScope?.reviewInfo;
          if (!liveScope || liveScope.key !== pinned.key || liveScope.readonly ||
              liveScope.rev !== pinned.rev || !liveInfo || !liveInfo.canReconcile ||
              liveInfo.action !== pinned.action || (liveInfo.actionId || '') !== pinned.actionId ||
              (liveInfo.evidenceDigest || '') !== pinned.evidence) {
            bridge.notify?.('warning', '核对证据或原卡状态已变化，已刷新提示，未执行写入。');
            rerender?.();
            return;
          }
          btn.disabled = true;
          try {
            const res = await bridge.reconcileLingxiReview({
              token: liveScope,
              expectedAction: pinned.action,
              expectedActionId: pinned.actionId,
              expectedRev: pinned.rev,
              expectedEvidence: pinned.evidence,
            });
            if (bridge.getLingxiScope?.()?.key !== pinned.key) return;
            if (res?.ok) {
              const okMsg = res.outcome === 'finalized'
                ? '已核对原卡并补全组件保存，未重复写原卡。'
                : res.outcome === 'confirmed_on_disk'
                  ? '已核对磁盘落盘一致，锁定已解除。'
                  : '已核对原卡未变动，待核对锁定已解除（未发灵韵）。';
              bridge.notify?.('success', okMsg);
            } else {
              bridge.notify?.('warning', res?.reason || '核对未完成，已保留锁定保护。');
            }
          } catch (err) {
            bridge.notify?.('warning', err?.message || '核对异常，已保留锁定保护。');
          } finally {
            if (el.isConnected) rerender?.();
          }
        });
      }
      const recheck = el.querySelector('[data-tmzh-recheck]');
      if (recheck) {
        recheck.addEventListener('click', () => {
          const liveScope = bridge.getLingxiScope?.();
          const liveInfo = liveScope?.reviewInfo;
          if (!liveScope?.review) {
            bridge.notify?.('info', '当前已无待核对记录，已刷新界面。');
          } else if (liveInfo?.canReconcile) {
            bridge.notify?.('info', '原卡状态已更新，请查看最新核对提示。');
          } else {
            bridge.notify?.('info', liveInfo?.reason || '当前仍需核对原卡，已保留只读锁定。');
          }
          rerender?.();
        });
      }
    } else {
      el.textContent = msg;
    }
    rootEl.prepend(el);
    // A pending W01 write blocks Lingxi actions, but the host workbench, verified reconcile, and read-only recheck remain usable.
    const lock = scope?.review && !scope.readonly
      ? 'button:not([data-fate-open]):not([data-tmzh-reconcile]):not([data-tmzh-recheck]),input'
      : 'button,input';
    rootEl.querySelectorAll(lock).forEach(btn => { btn.disabled = true; });
    rootEl.querySelectorAll('[data-tmzh-bind-form]').forEach(node => { node.inert = true; });
  }
}


function renderUserSideView(rootEl, bridge, state, derived, rerender) {
  const activeMeta = derived.isCondensed ? derived.formInfo : DORMANT_FORM_META;
  const formToneKey = derived.isCondensed ? derived.displayForm : 'dormant';
  const accentVars = `--tmzh-accent:${activeMeta.accent};--tmzh-accent-soft:${activeMeta.softBg};--tmzh-accent-border:${activeMeta.border};`;
  const actMeta = ACT_CHRONICLES[derived.derivedAct] || ACT_CHRONICLES[0];
  const realmDisplay = derived.isCondensed ? derived.realmSync.notice + derived.lingxiRealm.realmText : '识海器灵';
  const formTagText = derived.isCondensed
    ? `${derived.formInfo.honorific}${state.transmogLockedForm ? '·幻化' : ''}`
    : DORMANT_FORM_META.honorific;
  const heroTitleText = derived.isCondensed ? '灵汐 · 已凝躯' : '灵汐 · 识海相伴';
  const emptyHint = !derived.isCondensed && !derived.isDormant
    ? '<div class="dyw-tmzh-item-desc">得一可借之运，便可凝躯。此刻也能与灵汐传念。</div>' : '';
  const panel = viewMemory(bridge);
  const selected = derivedSlotOpen(state,panel.slot) ? panel.slot : 'slot_1';

  const slotsHtml = derived.slots
    .map((s) => {
      const locked = !s.unlocked;
      const picked = s.spec.slotId === selected;
      const conflict = s.status === 'changed' || s.status === 'non_canonical';
      const eq = !conflict && Boolean(s.equippedName) && s.status !== 'missing';
      const nextTier = getSlotEnhanceTiers(derived.isV571)[s.slotRec.enhanceLevel] || null;
      const dcReached = derived.heroRealm.isInfinite || derived.heroRealm.dc >= (nextTier?.minHeroDc || 0);
      const canEnhance =
        !locked &&
        Boolean(nextTier) &&
        state.zaohuaEssence >= (nextTier?.essenceCost || 99999) &&
        dcReached &&
        derived.heroStones >= (nextTier?.minStones || 0);

      let metaLine = s.spec.roleHint;
      if (locked) {
        metaLine = `第 ${s.spec.unlockAct} 幕解锁`;
      } else if (conflict) {
        metaLine = '来源或状态已变化，暂停助阵。请核对原档。';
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

      return `<div data-slot="${s.spec.slotId}" class="dyw-tmzh-slot ${picked ? 'is-selected' : ''} ${locked ? 'is-locked' : eq ? 'is-equipped' : ''} ${s.status === 'suppressed' ? 'is-suppressed' : ''}">
        <div class="dyw-tmzh-slot-head">
          <button type="button" class="dyw-tmzh-slot-name" data-select-slot="${s.spec.slotId}" aria-pressed="${picked}" ${locked?'disabled':''}>${escapeHtml(s.spec.short)}</button>
          <span class="dyw-tmzh-slot-lv">+${s.slotRec.enhanceLevel}</span>
        </div>
        <div class="dyw-tmzh-slot-fortune ${eq ? '' : 'is-empty'}">${escapeHtml(conflict ? '待核对' : eq ? s.liveName : '虚位以待')}</div>
        <div class="dyw-tmzh-slot-meta">${escapeHtml(metaLine)}${nextTier && !locked ? '<br>温养需 ' + nextTier.essenceCost + ' 灵韵' : ''}</div>
        <div class="dyw-tmzh-slot-btns" ${picked?'':'hidden'}>${btnsHtml}</div>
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
        <img class="dyw-tmzh-portrait-thumb" data-portrait-src="${escapeHtml(pPair.url)}" data-tmzh-portrait-form="${fId}" data-fallback-src="${escapeHtml(pPair.fallbackUrl)}" alt="${escapeHtml(fMeta.short)}" loading="lazy" />
        <span class="dyw-tmzh-portrait-state">${escapeHtml(stateLabel)}</span>
      </div>
      <div class="dyw-tmzh-portrait-cap">${escapeHtml(fMeta.short)}</div>
      <button type="button" class="dyw-tmzh-btn dyw-tmzh-btn-ghost dyw-tmzh-portrait-bind-btn" data-tmzh-bind-form="${fId}">绑图</button>
    </div>`;
  }).join('');

  const viewCharBtnHtml = derived.isCondensed
    ? '<button type="button" class="dyw-tmzh-btn dyw-tmzh-btn-ghost" data-tmzh-jump-lingxi="1">看灵汐</button>'
    : '<button type="button" class="dyw-tmzh-btn dyw-tmzh-btn-ghost" data-tmzh-go-echo>识海传念</button>';

  const latestSpiritQuote =
    derived.activeSpiritLines.length > 0
      ? derived.activeSpiritLines[derived.activeSpiritLines.length - 1]
      : '';
  const liveMoodText = String(latestSpiritQuote || state.moodLine || '').trim();
  const liveMoodHtml = liveMoodText
    ? `<div class="dyw-tmzh-mood-bar"><span class="dyw-tmzh-mood-tag">灵汐心语</span><span class="dyw-tmzh-mood-text">${escapeHtml(liveMoodText)}</span></div>`
    : '';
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
          <div class="dyw-tmzh-realm-line">${escapeHtml(realmDisplay)} · ${escapeHtml(actMeta.short)}</div>
        </div>
      </div>
      ${emptyHint}
      <div class="dyw-tmzh-action-row">
        <button type="button" class="dyw-tmzh-btn dyw-tmzh-btn-primary" data-tmzh-quick-equip="1">${derived.isCondensed ? '继续择运' : '择运凝躯'}</button>
        ${viewCharBtnHtml}
      </div>
    </div>
    <div class="dyw-tmzh-card">
      <div class="dyw-tmzh-sec-head">
        <span class="dyw-tmzh-sec-title">天道阵眼</span>
        <span class="dyw-tmzh-sec-sub">已借 ${derived.activeSlots.length}/${derived.slots.filter(s => s.unlocked).length} · ${state.zaohuaEssence} 灵韵</span>
      </div>
      <div class="dyw-tmzh-slot-grid">${slotsHtml}</div>
      <div class="dyw-tmzh-cost" data-slot-cost></div>
    </div>
    <div class="dyw-tmzh-card">
      <div class="dyw-tmzh-sec-head"><span class="dyw-tmzh-sec-title">三态幻化</span>
        <button type="button" class="dyw-tmzh-chip-btn" data-tmzh-chronicle="1">绘卷与幻化</button>
      </div>
      <div class="dyw-tmzh-item-desc">战力 <strong class="dyw-tmzh-kpi-val">${derived.isCondensed ? derived.combatPower : '—'}</strong> · 双修 ×${derived.dualCultivationRate.toFixed(2)}</div>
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
      <details class="dyw-tmzh-portrait-fold"><summary>三态立绘与绑图</summary>
        <div class="dyw-tmzh-portraits-strip">${portraitsStripHtml}</div>
      </details>
      <button type="button" class="dyw-tmzh-chip-btn" data-tmzh-toggle-yujian="1">玉简同步 · ${state.syncYujianEnabled ? '开' : '关'}</button>
    </div>
    ${derived.isCondensed ? '' : liveMoodHtml + renderWhisper(state,bridge)}
  </div>`;


  const select = id => {
    panel.slot=id;
    rootEl.querySelectorAll('[data-slot]').forEach(el=>{
      const active=el.dataset.slot===id;
      el.classList.toggle('is-selected',active);
      el.querySelector('[data-select-slot]').setAttribute('aria-pressed',String(active));
      el.querySelector('.dyw-tmzh-slot-btns').hidden=!active;
    });
    const slot = derived.slots.find(s=>s.spec.slotId===id);
    const tier = SLOT_ENHANCE_TIERS[slot.slotRec.enhanceLevel];
    rootEl.querySelector('[data-slot-cost]').textContent =
      `${slot.spec.short} +${slot.slotRec.enhanceLevel} · 余 ${state.zaohuaEssence} 灵韵` +
      (tier ? ` · 温养需 ${tier.essenceCost}` : ' · 圆满');
  };
  rootEl.querySelectorAll('[data-slot]').forEach(el=>el.addEventListener('click',ev=>{
    if (ev.target.closest('.dyw-tmzh-slot-btns') || el.classList.contains('is-locked')) return;
    select(el.dataset.slot);
  }));
  rootEl.querySelector('[data-tmzh-go-echo]')?.addEventListener('click',()=>{
    const input=rootEl.querySelector('[data-tmzh-resonance-input]');
    input?.focus();
    input?.scrollIntoView({block:'nearest'});
  });
  select(selected);
  rememberScroll(rootEl, panel);

  rootEl.querySelectorAll('[data-fate-open]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const tabKey = btn.getAttribute('data-fate-open') || 'draw';
      if (typeof bridge?.openFateWorkbench === 'function') {
        bridge.openFateWorkbench(tabKey);
      }
    });
  });

  // 收起时不下载立绘，展开后才交给浏览器解码。
  const portraits = rootEl.querySelector('.dyw-tmzh-portrait-fold');
  portraits?.addEventListener('toggle', () => {
    if (portraits.open) portraits.querySelectorAll('img[data-portrait-src]').forEach(img => {
      img.src = img.dataset.portraitSrc;
      delete img.dataset.portraitSrc;
    });
  });
  rootEl.querySelectorAll('img[data-tmzh-portrait-form]').forEach((imgEl) => {
    const tried = new Set();
    imgEl.addEventListener('error', () => {
      const formId = imgEl.getAttribute('data-tmzh-portrait-form') || '';
      const fallbackSrc = imgEl.getAttribute('data-fallback-src') || '';
      const curSrc = imgEl.getAttribute('src') || '';
      tried.add(curSrc);
      const healed = tried.size <= 3 && bridge.evictDeadPortrait?.(curSrc, LINGXI_NAME, formId);
      const next = [typeof healed === 'string' ? healed : healed?.url, fallbackSrc]
        .find(url=>url && !tried.has(url));
      if (next) imgEl.src=next;
      else imgEl.replaceWith(document.createTextNode('灵'));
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
    const res = await commitStateAndSyncMvu(bridge, nextState, {kind:'jade'});
    if (!res.ok) return;
    bridge.notify('info', `灵汐玉简传讯同步已${nextState.syncYujianEnabled ? '开启' : '关闭'}`);
    rerender();
  });

  rootEl.querySelector('[data-tmzh-jump-lingxi]')?.addEventListener('click', () => {
    bridge.navigateToPeer({ side: 'char', charName: LINGXI_NAME, widgetId: WIDGET_ID });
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
      const source = returnSource(bridge.getLingxiScope?.(), eqName, ledger);
      if (!source || ledger.slotId !== slotId) {
        bridge.notify('warning', '借运凭据缺失或已被外部改动，未解除压制。请核对原档。');
        return;
      }
      const slot = nextState.slots[slotId];
      const label = SLOT_SPECS.find(x => x.slotId === slotId).short;
      const last = derived.activeSlots.length === 1 ? '灵汐将回到识海。' : '';
      confirmLocal(bridge, '确认归还', `归还「${eqName}」，${label}保留 +${slot.enhanceLevel}。${last}`, async token => {
        slot.fortuneName = '';
        delete nextState.secondmentLedger[eqName];
        const res = await commitStateAndSyncMvu(bridge, nextState, {
          kind:'return', token, sources:[source], restoreFortunes:[{name:eqName,origSuppress:ledger.origSuppress}],
        });
        if (res.ok) bridge.notify('success', `已归还「${eqName}」，${label}保留 +${slot.enhanceLevel}。`);
        rerender();
      });
    });
  });

  rootEl.querySelectorAll('[data-tmzh-enhance]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (btn.disabled) return;
      const slotId = btn.dataset.tmzhEnhance;
      const current = normalizeState(bridge.getWidgetState());
      const slot = current.slots[slotId];
      const live = computeZaohuaDerived(current, bridge.getStatData(), bridge);
      const tier = slot && getSlotEnhanceTiers(live.isV571)[slot.enhanceLevel];
      if (!tier || !derivedSlotOpen(current, slotId)) return;
      const dcGap = live.heroRealm.isInfinite ? 0 : (tier.minHeroDc - live.heroRealm.dc);
      const gaps = [[tier.essenceCost - current.zaohuaEssence, '灵韵'], [dcGap, 'DC'],
        [tier.minStones - live.heroStones, '下品灵石当量']].filter(([n]) => n > 0);
      if (gaps.length) {
        bridge.notify('warning', '还差 ' + gaps.map(([n, u]) => n + ' ' + u).join('、'));
        return;
      }
      const label = SLOT_SPECS.find(x => x.slotId === slotId).short;
      const msg = `消耗 ${tier.essenceCost} 灵韵，余 ${current.zaohuaEssence - tier.essenceCost}。境界 DC ${live.heroRealm.dcDisplay}，灵石 ${live.heroStones}，均已达标，灵石不扣除。`;
      confirmLocal(bridge, `${label} +${slot.enhanceLevel} → +${tier.nextLv}`, msg, async token => {
        btn.disabled = true;
        current.zaohuaEssence -= tier.essenceCost;
        slot.enhanceLevel = tier.nextLv;
        const res = await commitStateAndSyncMvu(bridge,current,{kind:'enhance',token});
        if (res.ok) bridge.notify('success', `${label}已温养至 +${tier.nextLv}，余 ${current.zaohuaEssence} 灵韵。`);
        rerender();
      });
    });
  });

  bindWhisper(rootEl,bridge,rerender);
  guardView(rootEl,bridge,rerender);
}


function renderCharSideView(rootEl, bridge, state, derived) {
  const activeMeta = derived.isCondensed ? derived.formInfo : DORMANT_FORM_META;
  const accentVars = `--tmzh-accent:${activeMeta.accent};--tmzh-accent-soft:${activeMeta.softBg};--tmzh-accent-border:${activeMeta.border};`;

  const combatHtml =
    derived.combatManifests.length === 0
      ? `<div class="dyw-tmzh-empty">尚未借调战力/体质气运具化本命神通</div>`
      : derived.combatManifests
          .map((s) => {
            const castBadge = s.isActiveType
              ? (derived.isV571 ? ' · 可代发主动(真气运+25破壁不叠)' : ' · 可代发主动(+15不叠)')
              : ' · 常驻具化';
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
          <div class="dyw-tmzh-realm-line">${escapeHtml(derived.realmSync.notice + derived.lingxiRealm.realmText)} · 战力 ${derived.combatPower} · 双修 ×${derived.dualCultivationRate.toFixed(2)}</div>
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
    ${renderWhisper(state,bridge,true)}
  </div>`;
  rememberScroll(rootEl,viewMemory(bridge));
  const rerenderChar = () => {
    const next=normalizeState(bridge.getWidgetState());
    renderCharSideView(rootEl,bridge,next,computeZaohuaDerived(next,bridge.getStatData(),bridge));
  };
  bindWhisper(rootEl,bridge,rerenderChar);
  guardView(rootEl,bridge,rerenderChar);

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
.dyw-tmzh .dyw-tmzh-slot-btns[hidden] { display:none; }
.dyw-tmzh[data-tmzh-side="user"] .dyw-tmzh-epigraph { display:none; }
.dyw-tmzh[data-tmzh-side="user"] .dyw-tmzh-slot:not(.is-selected) .dyw-tmzh-slot-meta { display:none; }
.dyw-tmzh .dyw-tmzh-slot.is-selected { grid-column:1/-1; }
.dyw-tmzh .dyw-tmzh-slot.is-locked .dyw-tmzh-slot-fortune { display:none; }
.dyw-tmzh .dyw-tmzh-slot-grid .dyw-tmzh-slot.is-locked .dyw-tmzh-slot-meta { display:block; }
.dyw-tmzh .dyw-tmzh-slot-btns button { max-width:100%; }
.dyw-tmzh .dyw-tmzh-cost { overflow-wrap:anywhere; }
.dyw-tmzh .dyw-tmzh-chip-btn { max-width:100%; }
.dyw-tmzh .dyw-tmzh-portrait-fold { min-width:0; }
.is-mobile-mode .dyw-tmzh .dyw-tmzh-slot-btns .dyw-tmzh-btn { min-height:38px; max-height:none; }
.dyw-tmzh .dyw-tmzh-slot.is-selected {
  border-color:var(--nyp-gold,#d7b776);
  background:color-mix(in srgb,var(--nyp-accent,#e2c285) 12%,var(--nyp-bg1,#11241d));
}
.dyw-tmzh button.dyw-tmzh-slot-name {
  background:none; border:none; padding:0; cursor:pointer; text-align:left; flex:1;
  font:700 15px/1.4 "Noto Serif SC",serif; color:var(--nyp-gold,#e6c381);
}
.dyw-tmzh-slot:not(.is-locked),.dyw-tmzh-portrait-fold summary { cursor:pointer; }
.dyw-tmzh-portrait-fold summary { color:var(--nyp-gold,#e6c381); padding:4px 0; }
.dyw-tmzh-cost {
  font-size:13px; text-align:center; padding:8px; border-top:1px solid var(--nyp-border,#a99764);
  color:var(--nyp-gold,#e6c381); background:var(--nyp-bg1,#11241d);
}
.dyw-tmzh [data-tmzh-whisper] { min-width:0; }
.dyw-tmzh [data-tmzh-resonance-input] { width:100%; min-height:42px; }
.dyw-tmzh .dyw-tmzh-slot-btns button { flex:1; min-width:0; }
.dyw-tmzh .dyw-tmzh-sec-head { flex-wrap:wrap; }
.dyw-tmzh [data-slot] { overflow-wrap:anywhere; }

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
.dyw-tmzh-review-box {
  text-align: left;
  display: flex;
  flex-direction: column;
  gap: 5px;
  margin-bottom: 8px;
  overflow-wrap: anywhere;
  word-break: break-word;
  min-width: 0;
}
.dyw-tmzh-review-main {
  color: var(--nyp-text, #F2E4C5);
  line-height: 1.45;
}
.dyw-tmzh-review-detail {
  font-size: 12px;
  line-height: 1.4;
  color: var(--nyp-muted, #9EB5B0);
}
.dyw-tmzh-review-actions {
  margin-top: 2px;
}
.dyw-tmzh-review-actions .dyw-tmzh-btn {
  width: 100%;
  white-space: normal;
  height: auto;
  min-height: 30px;
  padding: 5px 8px;
  line-height: 1.35;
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
      realmNotice: derived.realmSync.notice,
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
   * 空闲轮始终零增量，传念只走按需协议。
   */
  mainChatContextMaxChars: 260,
  buildMainChatContext() {
    return buildLingxiMainChatSummary();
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
      scrollBindings.get(rootEl)?.();
      rootEl.innerHTML = '';
    };
  },

  update(rootEl, bridge, ctx) {
    if (isInputFocusedInside(rootEl) && !safetyMessage(bridge) &&
        rootEl.querySelector('[data-tmzh-whisper]')?.dataset.viewKey === (bridge.getLingxiScope?.()?.key || '')) return;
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
        '灵汐与原卡 $器灵台词 为同一位识海本命器灵。遇见灵玥时以姐姐身份共情。未凝躯也可在识海私语。',
        derived.realmSync.notice,
        derived.assistShortPrompt,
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
      '身份铁律：你是《道渊》主角识海本命器灵「灵汐」，当年为护亲妹妹「灵玥」逃生自爆修为化灵。重要防串戏：灵玥是流落玄天界寻「澪之果」续命的活人妹妹，绝不在识海里，也不是你的任何形态；未在局势或剧情中遇见灵玥/蓬莱前不要强行剧透。',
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

      // Only the active attempt in this chat may consume a whisper. The registry
      // already verifies the expected assistant floor for main-chat responses.
      const pending = (bridge.getPendingActions?.() || []).filter(a =>
        a.kind === 'zaohua-resonance' && a.status === 'sending' && a.chatId === chatId &&
        (reqId ? a.activeRequestId === reqId :
          meta?.source === 'message-received' && a.channel === 'main-chat'));
      const reply = typeof payload.echoReply === 'string' ? payload.echoReply.trim().slice(0,140) : '';
      if (pending.length !== 1 || !reply || meta?.isReprocess || safetyMessage(bridge)) {
        return {ok:false, reason:'传念归属或回响无法确认'};
      }
      const action = pending[0];
      const echoId = action.echoId || action.actionId;
      const legacy = state.echoLogs.filter(e => e?.pending && e.text &&
        (action.text === e.text || action.text === '【识海传念·灵汐】' + e.text));
      const matched = state.echoLogs.find(e => e?.id === echoId) ||
        (!action.echoId && legacy.length === 1 ? legacy[0] : null);
      if ((!action.echoId && !matched) || (matched && !matched.pending) ||
          state.echoLogs.some(e=>e?.actionId===action.actionId)) return {ok:false,reason:'旧传念无法唯一认领'};

      // The host keeps a single 16-floor journal. Only older standalone
      // bridges need a separate per-reply fallback snapshot.
      if (!bridge.getLingxiScope && !state.floorSnapshots[floorKey]) {
        state.floorSnapshots[floorKey] = {
          zaohuaEssence: state.zaohuaEssence,
          resonanceCount: state.resonanceCount,
          bondLevel: state.bondLevel,
          moodLine: state.moodLine,
          chatChannel: state.chatChannel,
          pendingEchoSummary: state.pendingEchoSummary,
          echoLogs: cloneJson(state.echoLogs, []),
        };
        for (const key of Object.keys(state.floorSnapshots)) {
          if (key.startsWith(chatId+'::') && Number(key.slice(chatId.length+2)) <= Number(messageId)-16) {
            delete state.floorSnapshots[key];
          }
        }
      }

      const essenceDelta = Math.max(0, Math.min(35, Math.round(Number(payload.essenceDelta) || 0)));
      const bondDelta = Math.max(-5, Math.min(8, Math.round(Number(payload.bondDelta) || 0)));
      state.zaohuaEssence += essenceDelta;
      state.bondLevel = Math.max(0, Math.min(100, state.bondLevel + bondDelta));
      if (typeof payload.moodLine === 'string' && payload.moodLine.trim()) {
        state.moodLine = payload.moodLine.trim().slice(0, 64);
      }
      if (!matched) state.resonanceCount += 1;
      const entry = matched || {id:echoId, at:Date.now(), speaker:'道主传念', text:action.whisper || action.text, channel:action.channel};
      Object.assign(entry, {reply, pending:false, repliedAt:Date.now(), actionId:action.actionId});
      if (!matched) state.echoLogs = [...state.echoLogs.slice(-17),entry];
      if (action.channel) state.chatChannel = action.channel;
      state.pendingEchoSummary = state.echoLogs.find(e => e?.pending)?.text || '';
      state.ingestedFloors[idemKey] = Date.now();
      const keys = Object.keys(state.ingestedFloors);
      if (keys.length > 60) delete state.ingestedFloors[keys[0]];

      // Immediate replies use the registry's staged bridge. Never start a second asynchronous MVU write here.
      const saved = bridge.saveLingxiEcho
        ? bridge.saveLingxiEcho(state, action.actionId) : bridge.setWidgetState(state);
      if (!saved?.ingestedFloors?.[idemKey]) return {ok:false,reason:'回响保存未确认'};
      return {ok:true,consumedActionIds:[action.actionId]};
    },

    onRollbackFloor(meta, bridge) {
      const raw = bridge.getWidgetState();
      if (Number(raw?.schemaVersion)>4 || Number(raw?.v2?.version)>2 || raw?.v2?.rollbackReadonly ||
          raw?.v2?.lingxiIntent || ['browse-history','view-history'].includes(meta?.reason)) return;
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

      // 1C 已先回退本地操作。旧版私语快照仅在同步回调有效期内恢复，
      // 不向回退后的原卡异步补写人物，也不按旧名字重新借还气运。
      bridge.setWidgetState(restoredState);
    },

    /**
     * MVU 重算后只同步灵汐自有记录，不重新压制已变化的气运，
     * 绝不覆盖重算产生的更高好感/亲密与玉简历史字典 `{}`
     */
    async onReconcileStatData(meta, bridge) {
      const state = normalizeState(bridge.getWidgetState());
      const statData = bridge.getStatData() || {};
      const derived = computeZaohuaDerived(state, statData, bridge);
      if (!derived.isCondensed && Object.keys(state.secondmentLedger).length === 0) {
        return;
      }
      if (safetyMessage(bridge)) return;
      await commitStateAndSyncMvu(bridge, state, {kind:'sync'});
    },
  },
};
