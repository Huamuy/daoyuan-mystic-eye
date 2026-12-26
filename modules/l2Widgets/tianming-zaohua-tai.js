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
const WIDGET_VERSION = '1.0.6';
const LINGXI_NAME = '灵汐';
const SECONDED_STATUS = '造化台借调';
const YUJIAN_SYNC_OFF_FLAG = 'yujian_sync_off';

function getBondTierTitle(bondVal) {
  const n = Math.max(0, Math.min(1000, Math.round(Number(bondVal) || 0)));
  if (n >= 600) return '同心';
  if (n >= 300) return '痴恋';
  if (n >= 150) return '倾心';
  if (n >= 60) return '熟稔';
  return '初识';
}

function normalizeBondForMvu100(bondVal, existingNpcBond, isParallelScale = false) {
  const npcBond = Number.isFinite(existingNpcBond)
    ? Math.max(0, Math.min(100, Math.round(existingNpcBond)))
    : 0;
  const rawNum = Math.round(Number(bondVal) || 0);
  if (!isParallelScale) {
    return Math.max(Math.max(0, Math.min(100, rawNum)), npcBond);
  }
  const clamped = Math.max(0, Math.min(1000, rawNum));
  const scaled = clamped <= 100 ? clamped : Math.min(100, Math.round(60 + ((clamped - 100) / 900) * 40));
  return Math.max(scaled, npcBond);
}

function mergeYujianStoryFlags(storyFlags, syncEnabled) {
  const out = Array.isArray(storyFlags)
    ? storyFlags.filter((f) => typeof f === 'string' && f && f !== YUJIAN_SYNC_OFF_FLAG)
    : [];
  if (!syncEnabled) out.push(YUJIAN_SYNC_OFF_FLAG);
  return out;
}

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
  const s = String(name ?? '').trim();
  return COMPANION_FORTUNE_SET.has(s) || /^[天玖]·/.test(s);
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
const FORM_PILL_SHORT = Object.freeze({ qingling: '清灵', feiyan: '绯烟', taichu: '太初' });
const prewarmedPortraitUrls = new Set();

function prewarmLingxiPortraits(bridge, unlockedForms) {
  if (typeof Image !== 'function' || !bridge) return;
  const list = Array.isArray(unlockedForms) && unlockedForms.length > 0 ? unlockedForms : ['qingling'];
  for (const fId of list) {
    if (!FORM_META[fId]) continue;
    const pair = resolveLingxiPortraitPair(bridge, fId);
    const url = String(pair?.url || '').trim();
    if (!url || url.startsWith('data:') || prewarmedPortraitUrls.has(url)) continue;
    prewarmedPortraitUrls.add(url);
    try {
      const img = new Image();
      img.decoding = 'async';
      img.src = url;
    } catch (err) {
      console.warn('[DaoyuanMysticEye][tianming-zaohua-tai] portrait prewarm failed:', err);
    }
  }
}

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

function clonePressureValue(rawPressure, fallback = '正常') {
  if (Array.isArray(rawPressure)) {
    const cloned = cloneJson(rawPressure, null);
    if (Array.isArray(cloned) && cloned.length > 0) return cloned;
  }
  if (typeof rawPressure === 'string') {
    const trimmed = rawPressure.trim();
    if (trimmed) return trimmed;
  }
  return fallback;
}

function readRawFortunePressure(statData, fortuneName) {
  const hero = safeVal(statData?.主角);
  const qiyun = safeVal(hero?.气运);
  if (!qiyun || typeof qiyun !== 'object' || !fortuneName) return undefined;
  const rawEntry = qiyun[fortuneName];
  if (!rawEntry) return undefined;
  if (Array.isArray(rawEntry) && rawEntry[0] && typeof rawEntry[0] === 'object') {
    return rawEntry[0].压制状态;
  }
  if (typeof rawEntry === 'object') {
    return rawEntry.压制状态;
  }
  return undefined;
}

const pfLedgerCache = new Map();
const pfUiMetaCache = new Map();

function getPfChatKey(pf, bridge) {
  return String(pf?.chatId || bridge?.getLingxiScope?.()?.chatId || 'default').trim() || 'default';
}

function rememberPfLedgerEntry(chatKey, fortuneName, entry) {
  if (!fortuneName) return;
  let bucket = pfLedgerCache.get(chatKey);
  if (!bucket) {
    if (pfLedgerCache.size >= 16) pfLedgerCache.delete(pfLedgerCache.keys().next().value);
    bucket = new Map();
    pfLedgerCache.set(chatKey, bucket);
  }
  if (entry) bucket.set(fortuneName, cloneJson(entry, entry));
  else bucket.delete(fortuneName);
}

function getPfLedgerEntry(chatKey, fortuneName) {
  return pfLedgerCache.get(chatKey)?.get(fortuneName) || null;
}

function getPfUiMeta(chatKey) {
  let meta = pfUiMetaCache.get(chatKey);
  if (!meta) {
    if (pfUiMetaCache.size >= 16) pfUiMetaCache.delete(pfUiMetaCache.keys().next().value);
    meta = { syncYujianEnabled: null, realmOrigin: null, activeForm: null };
    pfUiMetaCache.set(chatKey, meta);
  }
  return meta;
}

function resolveFateState(ctx, bridge) {
  if (ctx?.fateState && typeof ctx.fateState === 'object') return ctx.fateState;
  try {
    const fromHostDeps = ctx?.hostDeps?.getFateState?.();
    if (fromHostDeps && typeof fromHostDeps === 'object') return fromHostDeps;
  } catch (err) {
    console.warn('[DaoyuanMysticEye][tianming-zaohua-tai] ctx.hostDeps.getFateState failed:', err);
  }
  try {
    const fromBridge = bridge?.getFateState?.();
    if (fromBridge && typeof fromBridge === 'object') return fromBridge;
  } catch (err) {
    console.warn('[DaoyuanMysticEye][tianming-zaohua-tai] bridge.getFateState failed:', err);
  }
  return null;
}

function hasLiveParallelFloorFns(pf) {
  return Boolean(
    pf &&
      typeof pf === 'object' &&
      (typeof pf.ingestReplyXmlAndPatch === 'function' ||
        typeof pf.alignSwipeBag === 'function' ||
        typeof pf.queueLingxiWhisper === 'function')
  );
}

function readWrapLiveParallelFloorState(rootEl) {
  if (!rootEl) return null;
  try {
    const wrap =
      rootEl.closest?.('.nyp-wrap') ||
      rootEl.getRootNode?.()?.querySelector?.('.nyp-wrap') ||
      null;
    if (typeof wrap?.__nypGetParallelFloorState === 'function') {
      const pf = wrap.__nypGetParallelFloorState();
      if (pf && typeof pf === 'object') return pf;
    }
  } catch (err) {
    console.warn('[DaoyuanMysticEye][tianming-zaohua-tai] __nypGetParallelFloorState failed:', err);
  }
  return null;
}

function resolveParallelFloorState(ctx, bridge, rootEl = null) {
  let fallback = null;
  const fromWrap = readWrapLiveParallelFloorState(rootEl);
  if (fromWrap) {
    if (hasLiveParallelFloorFns(fromWrap)) return fromWrap;
    fallback = fromWrap;
  }
  const fromCtx = ctx?.fateState?.parallelFloorState;
  if (fromCtx && typeof fromCtx === 'object') {
    if (hasLiveParallelFloorFns(fromCtx)) return fromCtx;
    if (!fallback) fallback = fromCtx;
  }
  try {
    const fromHostDeps = ctx?.hostDeps?.getFateState?.()?.parallelFloorState;
    if (fromHostDeps && typeof fromHostDeps === 'object') {
      if (hasLiveParallelFloorFns(fromHostDeps)) return fromHostDeps;
      if (!fallback) fallback = fromHostDeps;
    }
  } catch (err) {
    console.warn('[DaoyuanMysticEye][tianming-zaohua-tai] resolveParallelFloorState hostDeps failed:', err);
  }
  try {
    const fromBridge = bridge?.getFateState?.()?.parallelFloorState;
    if (fromBridge && typeof fromBridge === 'object') {
      if (hasLiveParallelFloorFns(fromBridge)) return fromBridge;
      if (!fallback) fallback = fromBridge;
    }
  } catch (err) {
    console.warn('[DaoyuanMysticEye][tianming-zaohua-tai] resolveParallelFloorState bridge failed:', err);
  }
  return fallback;
}

function isPfNeedsReviewBypassed(pf) {
  if (!pf || typeof pf !== 'object') return false;
  if (typeof pf.isNeedsReviewBypassed === 'function') {
    try {
      return Boolean(pf.isNeedsReviewBypassed(WIDGET_ID));
    } catch (err) {
      console.warn('[DaoyuanMysticEye][tianming-zaohua-tai] isNeedsReviewBypassed failed:', err);
    }
  }
  return pf.bypassNeedsReview === true;
}

function hydrateStateFromParallelFloor(rawState, pf, statData, bridge = null) {
  const state = normalizeState(rawState);
  if (!pf || typeof pf !== 'object' || !pf.lingxi || typeof pf.lingxi !== 'object') {
    return state;
  }
  const lx = pf.lingxi;
  const chatKey = getPfChatKey(pf, bridge);
  const uiMeta = getPfUiMeta(chatKey);

  if (/^[0-5]$/.test(String(lx.actStage))) {
    state.actStage = Number(lx.actStage);
  }
  if (Number.isFinite(Number(lx.zaohuaEssence))) {
    state.zaohuaEssence = Math.max(0, Math.floor(Number(lx.zaohuaEssence)));
  }
  if (typeof lx.firstCondenseBonusClaimed === 'boolean') {
    state.firstCondenseBonusClaimed = lx.firstCondenseBonusClaimed;
  }
  const pfBondNum = Number(lx.bond);
  if (Number.isFinite(pfBondNum) && pfBondNum >= 0) {
    state.bondLevel = Math.max(0, Math.min(1000, Math.round(pfBondNum)));
  }
  if (Array.isArray(lx.unlockedForms)) {
    const validForms = lx.unlockedForms.filter((f) => f === 'qingling' || f === 'feiyan' || f === 'taichu');
    state.unlockedForms = Array.from(new Set(validForms));
  }
  const effectiveActiveForm =
    uiMeta.activeForm === 'qingling' || uiMeta.activeForm === 'feiyan' || uiMeta.activeForm === 'taichu'
      ? uiMeta.activeForm
      : lx.activeForm;
  if (effectiveActiveForm === 'qingling' || effectiveActiveForm === 'feiyan' || effectiveActiveForm === 'taichu') {
    if (state.unlockedForms.includes(effectiveActiveForm) && (effectiveActiveForm !== 'qingling' || state.transmogLockedForm === 'qingling' || uiMeta.activeForm === 'qingling')) {
      state.transmogLockedForm = effectiveActiveForm;
    } else if (state.actStage >= 1 && state.unlockedForms.includes(effectiveActiveForm)) {
      state.transmogLockedForm = effectiveActiveForm;
    }
  }
  if (lx.slots && typeof lx.slots === 'object') {
    const nextSlots = createEmptySlots();
    for (const spec of SLOT_SPECS) {
      const pfSlot = lx.slots[spec.slotId];
      const prevSlot = state.slots[spec.slotId];
      if (pfSlot && typeof pfSlot === 'object') {
        const fortuneName = typeof pfSlot.fortune === 'string' ? pfSlot.fortune.trim() : '';
        nextSlots[spec.slotId] = {
          slotId: spec.slotId,
          fortuneName,
          enhanceLevel: Math.max(0, Math.min(5, Math.floor(Number(pfSlot.lv ?? prevSlot?.enhanceLevel ?? 0) || 0))),
          equippedAtFloor: prevSlot?.equippedAtFloor || Math.max(0, Number(pf.floorIdx) || 0),
        };
      } else if (prevSlot) {
        nextSlots[spec.slotId] = prevSlot;
      }
    }
    state.slots = nextSlots;
  }

  // Merge in-memory prevPressure ledger for currently slotted fortunes
  for (const spec of SLOT_SPECS) {
    const fName = state.slots[spec.slotId]?.fortuneName;
    if (!fName) continue;
    const cached = getPfLedgerEntry(chatKey, fName);
    if (cached) {
      state.secondmentLedger[fName] = { ...(state.secondmentLedger[fName] || {}), ...cached, slotId: spec.slotId };
    }
  }

  const floorLine = typeof lx.floorScene?.line === 'string' ? lx.floorScene.line.trim() : '';
  if (floorLine) {
    state.moodLine = floorLine;
  }
  const uiSettingsSync = bridge?.getUiSettings?.()?.syncYujianEnabled;
  const flagOff = Array.isArray(lx.storyFlags) && lx.storyFlags.includes(YUJIAN_SYNC_OFF_FLAG);
  if (typeof uiMeta.syncYujianEnabled === 'boolean') {
    state.syncYujianEnabled = uiMeta.syncYujianEnabled;
  } else if (flagOff) {
    state.syncYujianEnabled = false;
  } else if (typeof uiSettingsSync === 'boolean') {
    state.syncYujianEnabled = uiSettingsSync;
  }
  if (uiMeta.realmOrigin && typeof uiMeta.realmOrigin === 'object') {
    state.realmOrigin = { ...state.realmOrigin, ...uiMeta.realmOrigin };
  }
  return state;
}

function buildParallelLingxiPatchOps(state, derived, pf) {
  const activeForm = derived?.displayForm || state.transmogLockedForm || pf?.lingxi?.activeForm || 'qingling';
  const unlockedForms = Array.from(new Set(['qingling', ...(derived?.unlockedForms || state.unlockedForms || [])]));
  const nextStoryFlags = mergeYujianStoryFlags(pf?.lingxi?.storyFlags, state.syncYujianEnabled);
  const ops = [
    { op: 'replace', path: '/lingxi/actStage', value: Math.max(0, Math.min(5, Number(state.actStage) || 0)) },
    { op: 'replace', path: '/lingxi/storyFlags', value: nextStoryFlags },
    { op: 'replace', path: '/lingxi/zaohuaEssence', value: Math.max(0, Math.floor(Number(state.zaohuaEssence) || 0)) },
    { op: 'replace', path: '/lingxi/firstCondenseBonusClaimed', value: Boolean(state.firstCondenseBonusClaimed) },
    { op: 'replace', path: '/lingxi/activeForm', value: activeForm },
    { op: 'replace', path: '/lingxi/unlockedForms', value: unlockedForms },
  ];
  for (const spec of SLOT_SPECS) {
    const s = state.slots[spec.slotId] || { fortuneName: '', enhanceLevel: 0 };
    ops.push({
      op: 'replace',
      path: `/lingxi/slots/${spec.slotId}/fortune`,
      value: s.fortuneName ? s.fortuneName : null,
    });
    ops.push({
      op: 'replace',
      path: `/lingxi/slots/${spec.slotId}/lv`,
      value: Math.max(0, Math.min(5, Math.floor(Number(s.enhanceLevel) || 0))),
    });
  }
  return ops;
}

function syncPfLingxiInPlace(pf, state, derived) {
  if (!pf || typeof pf !== 'object') return;
  if (!pf.lingxi || typeof pf.lingxi !== 'object') {
    pf.lingxi = { schemaVersion: 1, storyFlags: [], slots: {}, floorScene: { mood: '', form: '', line: '', whispers: [] } };
  }
  pf.lingxi.actStage = Math.max(0, Math.min(5, Number(state.actStage) || 0));
  pf.lingxi.storyFlags = mergeYujianStoryFlags(pf.lingxi.storyFlags, state.syncYujianEnabled);
  pf.lingxi.zaohuaEssence = Math.max(0, Math.floor(Number(state.zaohuaEssence) || 0));
  pf.lingxi.firstCondenseBonusClaimed = Boolean(state.firstCondenseBonusClaimed);
  pf.lingxi.activeForm = derived?.displayForm || state.transmogLockedForm || pf.lingxi.activeForm || 'qingling';
  pf.lingxi.unlockedForms = Array.from(new Set(['qingling', ...(derived?.unlockedForms || state.unlockedForms || [])]));
  if (!pf.lingxi.slots || typeof pf.lingxi.slots !== 'object') pf.lingxi.slots = {};
  for (const spec of SLOT_SPECS) {
    const s = state.slots[spec.slotId] || { fortuneName: '', enhanceLevel: 0 };
    pf.lingxi.slots[spec.slotId] = {
      fortune: s.fortuneName ? s.fortuneName : null,
      lv: Math.max(0, Math.min(5, Math.floor(Number(s.enhanceLevel) || 0))),
    };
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
    bondLevel: Math.max(0, Math.min(1000, Math.round(Number(raw.bondLevel ?? 65)))),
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
function computeZaohuaDerived(state, statData, bridge, borrowing = [], pf = null) {
  const hero = safeVal(statData?.主角) || {};
  const heroQiyun = safeVal(hero.气运) || {};
  const isV571 = detectStatUses571(statData);
  const heroRealm = parseHeroRealmInfo(hero.境界, isV571);
  const heroStones = computeHeroSpiritStoneEquivalent(statData);
  const bypassPf = isPfNeedsReviewBypassed(pf);
  const mismatchedSlotIds = new Set(
    Array.isArray(pf?.swipeDivergence?.mismatchedSlots)
      ? pf.swipeDivergence.mismatchedSlots.map((m) => String(m?.slotId || ''))
      : []
  );

  const existingNpc = safeVal(statData?.人物?.[LINGXI_NAME]) || null;
  const isDaolv = false;
  const existingBond = Number(safeVal(existingNpc?.好感));
  const hasParallelBond = Boolean(pf && pf.lingxi && Number.isFinite(Number(pf.lingxi.bond)));
  const pfBond = hasParallelBond ? Math.max(0, Math.min(1000, Math.round(Number(pf.lingxi.bond)))) : null;
  const displayBond = hasParallelBond
    ? pfBond
    : Math.max(
        Math.max(0, Math.min(1000, Math.round(Number(state.bondLevel) || 0))),
        Number.isFinite(existingBond) ? Math.max(0, Math.min(100, Math.round(existingBond))) : 0
      );
  const bondTierTitle = getBondTierTitle(displayBond);
  const effectiveBond = normalizeBondForMvu100(
    hasParallelBond ? pfBond : state.bondLevel,
    existingBond,
    hasParallelBond || state.bondLevel > 100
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
    const changed = !bypassPf && sources && (!source || (ledger?.source && (!sameSource(ledger.source,source) ||
      ledger.slotId !== spec.slotId || (source.pressure !== SECONDED_STATUS && !borrowing.includes(liveName)))));
    const swipeMismatched = bypassPf && mismatchedSlotIds.has(spec.slotId) && !borrowing.includes(liveName);
    const suppressed = changed || swipeMismatched || isExternallySuppressed(qItem);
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
    (derivedAct >= 2 || (bypassPf && derivedAct >= 1)) &&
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
    displayBond,
    bondTierTitle,
    mismatchedSlotIds,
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
  const pressureValue = Array.isArray(nextSuppressStatus)
    ? clonePressureValue(nextSuppressStatus, '正常')
    : String(nextSuppressStatus || '正常');
  return {
    类型: String(safeVal(src.类型) || '被动'),
    效果: String(safeVal(src.效果) || ''),
    使用状态: String(safeVal(src.使用状态) || '常驻'),
    压制状态: pressureValue,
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
  const pf = opts.pf || null;
  const bypassPf = isPfNeedsReviewBypassed(pf);
  const state = normalizeState(nextStateRaw);
  const previousOrigin = { ...state.realmOrigin };
  const derived = computeZaohuaDerived(state, statBefore, bridge, opts.secondFortunes, pf);

  // 不因读取、重算、回滚或传念补发奖励。
  state.actStage = derived.derivedAct;
  state.unlockedForms = derived.unlockedForms;
  if (opts.secondFortunes?.length && !nextStateRaw.actStage && derived.isCondensed && !state.firstCondenseBonusClaimed) {
    state.firstCondenseBonusClaimed = true;
    state.zaohuaEssence += 25;
  }
  state.isDaolvPromoted = false;
  state.bondLevel = bypassPf ? derived.displayBond : derived.effectiveBond;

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

    // 1. 归还卸下气运（严格保持 v5.6 4 字段，精确还原借调前 prevPressure，且若已被剧情外部封印则绝不洗白）
    for (const r of restoreList) {
      const targetKey = String(r?.name || '').trim();
      if (!targetKey || !draft.主角.气运[targetKey]) continue;
      const curItem = safeVal(draft.主角.气运[targetKey]);
      if (!curItem || typeof curItem !== 'object') continue;
      const curSup = String(safeVal(curItem.压制状态) || '正常').trim();
      if (curSup === SECONDED_STATUS) {
        const restorePressure = r.prevPressure !== undefined ? r.prevPressure : (r.origSuppress || '正常');
        draft.主角.气运[targetKey] = normalizeV56Fortune4Keys(curItem, restorePressure);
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
      const latest = computeZaohuaDerived({ ...state, realmOrigin: previousOrigin }, draft, bridge, [], pf);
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
    if (bypassPf) {
      if (change && typeof bridge.mutateStatData !== 'function') {
        result = { ok: false, reason: '当前宿主未提供原卡同步接口。' };
      } else {
        const chatKey = getPfChatKey(pf, bridge);
        const uiMeta = getPfUiMeta(chatKey);
        const prevPfSnapshot = cloneJson(pf.lingxi, null);
        const prevUiMeta = {
          syncYujianEnabled: uiMeta.syncYujianEnabled,
          realmOrigin: uiMeta.realmOrigin ? { ...uiMeta.realmOrigin } : null,
          activeForm: uiMeta.activeForm,
        };
        const prevLedgers = new Map();
        for (const r of restoreList) {
          if (r?.name) prevLedgers.set(r.name, getPfLedgerEntry(chatKey, r.name));
        }
        for (const fName of secondList) {
          if (fName) prevLedgers.set(fName, getPfLedgerEntry(chatKey, fName));
        }

        // Persist synchronously in memory & patch floor dy_lingxi FIRST (0ms — before mutateStatData sets selfMutatingMvuUntilMs!)
        uiMeta.syncYujianEnabled = state.syncYujianEnabled;
        uiMeta.realmOrigin = { ...state.realmOrigin };
        if (state.transmogLockedForm) uiMeta.activeForm = state.transmogLockedForm;
        for (const r of restoreList) {
          if (r?.name) rememberPfLedgerEntry(chatKey, r.name, null);
        }
        for (const fName of secondList) {
          if (fName && state.secondmentLedger[fName]) {
            rememberPfLedgerEntry(chatKey, fName, state.secondmentLedger[fName]);
          }
        }

        const ops = buildParallelLingxiPatchOps(state, derived, pf);
        let patchedFloor = false;
        let floorPatchFailure = null;
        if (typeof pf.ingestReplyXmlAndPatch === 'function') {
          try {
            const pfRes = await pf.ingestReplyXmlAndPatch(
              { dyPatch: { found: true, ops } },
              { channel: 'ui-action', force: true, silentSelfRefresh: true }
            );
            if (pfRes?.ok && pfRes.lingxi) {
              pf.lingxi = pfRes.lingxi;
              patchedFloor = true;
            } else {
              floorPatchFailure = {
                ok: false,
                status: pfRes?.status || 'failed',
                needsReview: Boolean(pfRes?.status === 'needs_review' || pfRes?.needsReview),
                reason: pfRes?.reason || '当前楼层变量保存未完成，已取消本次操作并保留原状态。',
              };
            }
          } catch (pfErr) {
            console.warn('[DaoyuanMysticEye][tianming-zaohua-tai] parallel floor patch failed:', pfErr);
            floorPatchFailure = {
              ok: false,
              status: 'failed',
              reason: `当前楼层变量写入异常：${pfErr?.message || '未知异常'}`,
            };
          }
        } else {
          syncPfLingxiInPlace(pf, state, derived);
        }

        if (floorPatchFailure) {
          uiMeta.syncYujianEnabled = prevUiMeta.syncYujianEnabled;
          uiMeta.realmOrigin = prevUiMeta.realmOrigin;
          uiMeta.activeForm = prevUiMeta.activeForm;
          for (const [k, v] of prevLedgers.entries()) {
            rememberPfLedgerEntry(chatKey, k, v);
          }
          if (prevPfSnapshot) {
            pf.lingxi = prevPfSnapshot;
          }
          result = floorPatchFailure;
        } else {
          // Now run legal MVU stat_data sync (without making waitForMvuIdle wait 1.5s afterward!)
          result = change ? await bridge.mutateStatData(change) : { ok: true };

          if (!result?.ok) {
            const liveStatAfter = bridge.getStatData?.() || {};
            const liveHeroQiyun = safeVal(safeVal(liveStatAfter?.主角)?.气运) || {};
            const statAlreadySeconded = secondList.some(
              (fName) => fName && String(safeVal(safeVal(liveHeroQiyun[fName])?.压制状态) || '').trim() === SECONDED_STATUS
            );
            const uncertainMvu = Boolean(
              result?.needsReview || result?.status === 'needs_review' || statAlreadySeconded
            );
            if (uncertainMvu) {
              // 原卡结果未知时禁止盲目撤销或重复执行，保留恢复依据
              result = {
                ...result,
                ok: false,
                needsReview: true,
                status: 'needs_review',
                reason: result?.reason || '原卡同步结果未知，已保留当前记录待核对，请勿重复操作。',
              };
            } else {
              // Clean rollback of pf & caches only when MVU is confirmed NOT mutated
              uiMeta.syncYujianEnabled = prevUiMeta.syncYujianEnabled;
              uiMeta.realmOrigin = prevUiMeta.realmOrigin;
              uiMeta.activeForm = prevUiMeta.activeForm;
              for (const [k, v] of prevLedgers.entries()) {
                rememberPfLedgerEntry(chatKey, k, v);
              }
              if (prevPfSnapshot) {
                pf.lingxi = prevPfSnapshot;
                if (patchedFloor && result?.status !== 'stale' && typeof pf.ingestReplyXmlAndPatch === 'function') {
                  const rbState = hydrateStateFromParallelFloor(bridge.getWidgetState(), { ...pf, lingxi: prevPfSnapshot }, statBefore, bridge);
                  const rbOps = buildParallelLingxiPatchOps(rbState, computeZaohuaDerived(rbState, statBefore, bridge, [], { ...pf, lingxi: prevPfSnapshot }), { ...pf, lingxi: prevPfSnapshot });
                  void pf.ingestReplyXmlAndPatch({ dyPatch: { found: true, ops: rbOps } }, { channel: 'ui-action', force: true }).catch((rbErr) => {
                    console.warn('[DaoyuanMysticEye][tianming-zaohua-tai] parallel rollback patch failed:', rbErr);
                  });
                }
              }
            }
          } else {
            if (!patchedFloor && !pf.inheritedFromLegacy && !bridge.getLingxiScope?.()?.review && typeof bridge.setWidgetState === 'function') {
              bridge.setWidgetState(state);
            }
            if (pf.swipeDivergence?.diverged && Array.isArray(pf.swipeDivergence.mismatchedSlots) && (secondList.length || restoreList.length)) {
              const touchedSlots = new Set(
                SLOT_SPECS
                  .filter((sp) => secondList.includes(state.slots[sp.slotId]?.fortuneName) || restoreList.some((r) => r?.name))
                  .map((sp) => sp.slotId)
              );
              pf.swipeDivergence.mismatchedSlots = pf.swipeDivergence.mismatchedSlots.filter((m) => !touchedSlots.has(m?.slotId));
              if (pf.swipeDivergence.mismatchedSlots.length === 0) {
                pf.swipeDivergence.diverged = false;
              }
            }
          }
        }
      }
    } else if (bridge.commitLingxiLocal) {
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
  return { ...result, didMutateStat: Boolean(change && result?.ok), state, derived };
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

function confirmLocal(bridge, title, text, run, parent = null, pf = null) {
  const bypassPf = isPfNeedsReviewBypassed(pf);
  const token = bridge.getLingxiScope?.();
  const before = JSON.stringify(hydrateStateFromParallelFloor(bridge.getWidgetState(), pf, bridge.getStatData(), bridge));
  const hero = JSON.stringify(bridge.getStatData()?.主角);
  let running = false;
  const apply = async () => {
    if (running) return;
    running = true;
    const curStateStr = JSON.stringify(hydrateStateFromParallelFloor(bridge.getWidgetState(), pf, bridge.getStatData(), bridge));
    const scopeBlocked =
      !bypassPf &&
      bridge.getLingxiScope &&
      (!token || token.readonly || token.review || token.key !== bridge.getLingxiScope()?.key);
    if (before !== curStateStr || hero !== JSON.stringify(bridge.getStatData()?.主角) || scopeBlocked) {
      bridge.notify('warning', '阵眼、余额或聊天已变化，请重新查看。');
      bridge.closeSubModal?.();
      return;
    }
    try { await run(token); }
    finally { bridge.closeSubModal?.(); }
  };
  if (!bridge.openSubModal && (!isRealSillyTavernHost() || bypassPf)) return apply();
  const render = body => {
    body.innerHTML = `<div class="dyw-tmzh-modal-body">
      <strong>${escapeHtml(title)}</strong><div class="dyw-tmzh-item-desc">${escapeHtml(text)}</div>
      <div class="dyw-tmzh-action-row"><button type="button" class="dyw-tmzh-btn dyw-tmzh-btn-ghost" data-tmzh-cancel>取消</button>
      <button type="button" class="dyw-tmzh-btn dyw-tmzh-btn-primary" data-tmzh-confirm>确认</button></div></div>`;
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

const rootRenderSeq = new WeakMap();
let fallbackRenderSeq = 0;
const mountedRoots = new WeakSet();

function getRootRenderSeq(rootEl) {
  if (rootEl && typeof rootEl === 'object') {
    return rootRenderSeq.get(rootEl) || 0;
  }
  return fallbackRenderSeq;
}

function bumpRootRenderSeq(rootEl) {
  if (rootEl && typeof rootEl === 'object') {
    const next = (rootRenderSeq.get(rootEl) || 0) + 1;
    rootRenderSeq.set(rootEl, next);
    return next;
  }
  fallbackRenderSeq += 1;
  return fallbackRenderSeq;
}

function isRootStillMounted(rootEl) {
  return Boolean(rootEl && mountedRoots.has(rootEl) && rootEl.isConnected !== false);
}

function captureAsyncTargetAnchor(rootEl, bridge, pf = null, ctx = null) {
  const livePf = resolveParallelFloorState(ctx, bridge, rootEl) || pf;
  const scope = bridge?.getLingxiScope?.();
  return {
    seq: getRootRenderSeq(rootEl),
    scopeKey: String(scope?.key || ''),
    chatId: String(livePf?.chatId || scope?.chatId || ''),
    floorIdx: Number.isInteger(livePf?.floorIdx) ? livePf.floorIdx : null,
    swipeId: Number.isInteger(livePf?.swipeId) ? livePf.swipeId : null,
  };
}

function isAsyncTargetStillValid(rootEl, bridge, pf = null, ctx = null, anchor = null) {
  if (rootEl && !isRootStillMounted(rootEl)) return false;
  if (anchor && getRootRenderSeq(rootEl) !== anchor.seq) return false;
  const livePf = resolveParallelFloorState(ctx, bridge, rootEl) || pf;
  const liveScope = bridge?.getLingxiScope?.();
  if (anchor?.scopeKey && liveScope?.key && String(liveScope.key) !== anchor.scopeKey) return false;
  const curChat = String(livePf?.chatId || liveScope?.chatId || '');
  if (anchor?.chatId && curChat && curChat !== anchor.chatId) return false;
  if (anchor?.floorIdx !== null && Number.isInteger(livePf?.floorIdx) && livePf.floorIdx !== anchor.floorIdx) {
    return false;
  }
  if (anchor?.swipeId !== null && Number.isInteger(livePf?.swipeId) && livePf.swipeId !== anchor.swipeId) {
    return false;
  }
  return true;
}

function openFortunePickerModal(bridge, state, slotId, rerender, pf = null, rootEl = null, ctx = null) {
  const bypassPf = isPfNeedsReviewBypassed(pf);
  const opened = bridge.getLingxiScope?.();
  if (!derivedSlotOpen(state, slotId)) return;
  const statData = bridge.getStatData() || {};
  const candidates = collectHeroCanonicalFortunes(statData, state, bridge).filter(
    (c) => !isCompanionFortuneW01(c.name) && (bypassPf || !opened || opened.sources.some((s) => s.key === c.name))
  );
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
          <div class="dyw-tmzh-item-desc">借给灵汐后，这一运在你身上暂时停用。归还时精确还原原压制状态并保留阵眼温养等级。</div>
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
            const liveStat = bridge.getStatData() || {};
            const latestState = hydrateStateFromParallelFloor(bridge.getWidgetState(), pf, liveStat, bridge);
            const candidate = candidates.find((c) => c.name === chosenName);
            const prev = latestState.slots[slotId]?.fortuneName;
            const origin = SLOT_SPECS.find((s) => latestState.slots[s.slotId].fortuneName === chosenName);
            const old = latestState.secondmentLedger[prev];
            const existing = latestState.secondmentLedger[chosenName];
            const rawPrevPressure = readRawFortunePressure(liveStat, chosenName);
            const fallbackOrigSuppress = String(safeVal(candidate?.item?.压制状态) || '正常').trim() || '正常';
            const capturedPrevPressure = clonePressureValue(rawPrevPressure, fallbackOrigSuppress);

            if (bypassPf) {
              if (!candidate || candidate.isExternallySuppressed || prev === chosenName || !derivedSlotOpen(latestState, slotId)) {
                bridge.notify('warning', '气运来源、阵眼或压制状态已变化，请先核对原档。');
                return;
              }
              const text = [
                `「${chosenName}」移入${slotSpec.short} +${latestState.slots[slotId].enhanceLevel}，主角暂时停用此运。`,
                origin && `${origin.short}腾空，保留 +${latestState.slots[origin.slotId].enhanceLevel}。`,
                prev && `「${prev}」归还主角。`,
                !latestState.firstCondenseBonusClaimed && !latestState.actStage && '首凝获得 25 灵韵。',
              ].filter(Boolean).join('');
              confirmLocal(bridge, '确认借运', text, async (token) => {
                const prevRestoreEntry = prev
                  ? {
                      name: prev,
                      origSuppress: old?.origSuppress || '正常',
                      prevPressure: old?.prevPressure !== undefined ? old.prevPressure : (old?.origSuppress || '正常'),
                    }
                  : null;
                if (prev) delete latestState.secondmentLedger[prev];
                if (origin) latestState.slots[origin.slotId].fortuneName = '';
                latestState.slots[slotId].fortuneName = chosenName;
                latestState.secondmentLedger[chosenName] = existing
                  ? { ...existing, slotId }
                  : {
                      slotId,
                      origSuppress: fallbackOrigSuppress,
                      prevPressure: capturedPrevPressure,
                      origUse: String(safeVal(candidate.item?.使用状态) || '常驻'),
                      secondedAtFloor: pf?.floorIdx ?? token?.floor ?? 0,
                    };
                const anchor = captureAsyncTargetAnchor(rootEl, bridge, pf, ctx);
                const res = await commitStateAndSyncMvu(bridge, latestState, {
                  token,
                  pf,
                  kind: 'borrow',
                  secondFortunes: [chosenName],
                  restoreFortunes: prevRestoreEntry ? [prevRestoreEntry] : [],
                });
                if (res.ok) bridge.notify('success', `「${chosenName}」已入${slotSpec.label}。`);
                if (isAsyncTargetStillValid(rootEl, bridge, pf, ctx, anchor)) rerender();
              }, modalBodyEl, pf);
              return;
            }

            const source = opened?.sources.find((x) => x.key === chosenName);
            const restore = prev && returnSource(opened, prev, old);
            const moved = origin && returnSource(opened, chosenName, existing);
            if (!candidate || candidate.isExternallySuppressed || !source || prev === chosenName ||
                !derivedSlotOpen(latestState, slotId) || (prev && !restore) ||
                (origin ? !moved : existing || source.pressure === SECONDED_STATUS) ||
                JSON.stringify(state) !== JSON.stringify(latestState) ||
                JSON.stringify(opened) !== JSON.stringify(bridge.getLingxiScope?.())) {
              bridge.notify('warning', '气运来源、阵眼或压制状态已变化，请先核对原档。');
              return;
            }
            const text = [
              `「${chosenName}」移入${slotSpec.short} +${latestState.slots[slotId].enhanceLevel}，主角暂时停用此运。`,
              origin && `${origin.short}腾空，保留 +${latestState.slots[origin.slotId].enhanceLevel}。`,
              prev && `「${prev}」归还主角。`,
              !latestState.firstCondenseBonusClaimed && !latestState.actStage && '首凝获得 25 灵韵。',
            ].filter(Boolean).join('');
            confirmLocal(bridge, '确认借运', text, async (token) => {
              if (prev) delete latestState.secondmentLedger[prev];
              if (origin) latestState.slots[origin.slotId].fortuneName = '';
              latestState.slots[slotId].fortuneName = chosenName;
              latestState.secondmentLedger[chosenName] = existing ? { ...existing, slotId } : {
                slotId,
                source,
                origSuppress: source.pressure,
                prevPressure: capturedPrevPressure,
                origUse: source.use,
                secondedAtFloor: token.floor,
              };
              const anchor = captureAsyncTargetAnchor(rootEl, bridge, pf, ctx);
              const res = await commitStateAndSyncMvu(bridge, latestState, {
                token,
                kind: 'borrow',
                sources: [source, restore].filter(Boolean),
                secondFortunes: [chosenName],
                restoreFortunes: prev
                  ? [{ name: prev, origSuppress: old.origSuppress, prevPressure: old.prevPressure }]
                  : [],
              });
              if (res.ok) bridge.notify('success', `「${chosenName}」已入${slotSpec.label}。`);
              if (isAsyncTargetStillValid(rootEl, bridge, pf, ctx, anchor)) rerender();
            }, modalBodyEl);
          });
        });
      };

      renderPicker();
    },
  });
}

function openChronicleModal(bridge, state, derived, rerender, pf = null, rootEl = null, ctx = null) {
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
        (derived.derivedAct >= 2 || (isPfNeedsReviewBypassed(pf) && derived.derivedAct >= 1)) && derived.unlockedForms.length > 0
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
          if (btn.disabled) return;
          modalBodyEl.querySelectorAll('[data-tmzh-transmog]').forEach((b) => {
            b.disabled = true;
          });
          try {
            const val = btn.getAttribute('data-tmzh-transmog') || '';
            const livePf = resolveParallelFloorState(ctx, bridge, rootEl) || pf;
            const anchor = captureAsyncTargetAnchor(rootEl, bridge, livePf, ctx);
            const nextState = hydrateStateFromParallelFloor(bridge.getWidgetState(), livePf, bridge.getStatData(), bridge);
            nextState.transmogLockedForm = val || null;
            const res = await commitStateAndSyncMvu(bridge, nextState, { kind: 'form', pf: livePf });
            if (!res.ok) return;
            bridge.notify('info', val ? `已将灵汐外观幻化锁定为「${FORM_META[val]?.name}」` : '已恢复按三池权重自动判定形态');
            bridge.closeSubModal();
            if (isAsyncTargetStillValid(rootEl, bridge, livePf, ctx, anchor)) rerender();
          } finally {
            if (modalBodyEl.isConnected) {
              modalBodyEl.querySelectorAll('[data-tmzh-transmog]').forEach((b) => {
                b.disabled = false;
              });
            }
          }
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

function openFateWorkbenchSafe(rootEl, bridge, ctx, tabKey = 'draw') {
  const cleanTab = String(tabKey || 'draw').trim() || 'draw';
  try {
    const wrapFn = rootEl?.getRootNode?.()?.querySelector?.('.nyp-wrap')?.__nypOpenFateWorkbench;
    if (typeof wrapFn === 'function') {
      wrapFn(cleanTab);
      return true;
    }
  } catch (err) {
    console.warn('[DaoyuanMysticEye][tianming-zaohua-tai] __nypOpenFateWorkbench call failed:', err);
  }
  try {
    if (typeof ctx?.hostDeps?.openFateWorkbench === 'function') {
      ctx.hostDeps.openFateWorkbench(cleanTab);
      return true;
    }
  } catch (err) {
    console.warn('[DaoyuanMysticEye][tianming-zaohua-tai] ctx.hostDeps.openFateWorkbench call failed:', err);
  }
  try {
    if (typeof bridge?.openFateWorkbench === 'function') {
      bridge.openFateWorkbench(cleanTab);
      return true;
    }
  } catch (err) {
    console.warn('[DaoyuanMysticEye][tianming-zaohua-tai] bridge.openFateWorkbench call failed:', err);
  }
  return false;
}

function renderFateCabinHtml(bridge, ctx, rootEl = null) {
  const fateState = resolveFateState(ctx, bridge);
  const seals = Array.isArray(fateState?.pendingSeals) ? fateState.pendingSeals.length : 0;
  const draws = Math.max(0, Math.floor(Number(fateState?.availableBreakthroughDraws || 0)));
  const hasWrapFn = typeof (rootEl?.closest?.('.nyp-wrap') || rootEl?.getRootNode?.()?.querySelector?.('.nyp-wrap'))?.__nypOpenFateWorkbench === 'function';
  const canOpen =
    hasWrapFn ||
    typeof ctx?.hostDeps?.openFateWorkbench === 'function' ||
    typeof bridge?.openFateWorkbench === 'function';
  const disabled = canOpen ? '' : 'disabled';
  const statusBits = [];
  if (draws > 0) statusBits.push(`余 ${draws} 次破境赐命`);
  if (seals > 0) statusBits.push(`待启 ${seals} 枚红鸾心印`);
  const subText =
    statusBits.length > 0
      ? `${statusBits.join(' · ')} · 点击开启完整天命造化台`
      : '点击开启完整天命造化台 · 灵汐全程司命参谋';
  return `<div class="dyw-tmzh-fate-plaque-wrap" data-tmzh-fate-cabin>
    <button type="button" class="dyw-tmzh-hex-plaque" data-fate-open="draw" ${disabled} title="点击打开原版完整「✦ 天命造化台」（破境问道 / 乾坤淬命 / 红鸾心印）">
      <span class="dyw-tmzh-hex-title">✦ 天命造化台 · 破境问道 · 乾坤淬命 · 红鸾心印</span>
      <span class="dyw-tmzh-hex-sub">${escapeHtml(subText)}</span>
    </button>
    ${seals > 0 ? `<button type="button" class="dyw-tmzh-btn dyw-tmzh-btn-primary dyw-tmzh-seal-shortcut" data-fate-open="heart-seal" ${disabled}>♡ 红鸾心印 · ${seals}</button>` : ''}
  </div>`;
}

// Keep navigation state only for the active chat and revision, never in the save.
const panelMemory = new Map();
function viewMemory(bridge, pf = null) {
  const key = bridge.getLingxiScope?.()?.key || (pf?.chatId ? `pf:${pf.chatId}` : bridge);
  if (!panelMemory.has(key)) {
    if (panelMemory.size >= 12) panelMemory.delete(panelMemory.keys().next().value);
    panelMemory.set(key, {});
  }
  return panelMemory.get(key);
}
const scrollBindings = new WeakMap();
const resizeBindings = new WeakMap();

function rememberScroll(root, panel) {
  scrollBindings.get(root)?.();
  let el = root;
  while (el && !/auto|scroll/.test(getComputedStyle(el).overflowY)) el = el.parentElement;
  if (!el) return;
  const save = () => { if (root.isConnected && el.clientHeight) panel.scroll = el.scrollTop; };
  el.addEventListener('scroll', save, { passive: true });
  if (panel.scroll) el.scrollTop = panel.scroll;
  scrollBindings.set(root, () => { el.removeEventListener('scroll', save); scrollBindings.delete(root); });
}

function applyContainerWidthClasses(rootEl, ctx, bridge) {
  const shell = rootEl?.querySelector?.('.dyw-tmzh');
  if (!shell) return;
  const cardEl = shell.querySelector('.dyw-tmzh-companion-card');
  const mainCol = shell.querySelector('.dyw-tmzh-main-col');
  // Batch DOM layout reads first to avoid read-write forced synchronous reflow thrashing
  const width = Math.round(rootEl.getBoundingClientRect?.().width || rootEl.clientWidth || 0);
  const cardWidth = Math.round(cardEl?.getBoundingClientRect?.().width || cardEl?.clientWidth || 0);
  const rightW = Math.round(mainCol?.getBoundingClientRect?.().width || mainCol?.clientWidth || 0);
  const hostMobile = Boolean(
    ctx?.isMobileMode ||
    bridge?.isMobile ||
    rootEl?.closest?.('.is-mobile-mode')
  );
  const narrow = hostMobile || (width > 0 && width <= 520);
  const ultraNarrow = width > 0 ? width <= 300 : hostMobile;
  const compactPills = cardWidth > 0 ? cardWidth < 270 : (narrow || width <= 640);
  const compactRight = rightW > 0 && rightW < 360;
  // Batch class writes after all geometry reads complete
  shell.classList.toggle('is-narrow-container', narrow);
  shell.classList.toggle('is-ultra-narrow', ultraNarrow);
  shell.classList.toggle('is-compact-pills', compactPills);
  shell.classList.toggle('is-compact-right', compactRight);
}

function ensureResizeObserver(rootEl, ctx, bridge) {
  applyContainerWidthClasses(rootEl, ctx, bridge);
  if (typeof ResizeObserver !== 'function' || !rootEl) return;
  const existing = resizeBindings.get(rootEl);
  if (existing) {
    existing.ctx = ctx;
    existing.bridge = bridge;
    return;
  }
  const state = { ctx, bridge, lastWidth: -1, ro: null, disconnect: null };
  const ro = new ResizeObserver((entries) => {
    const nextW = Math.round(entries?.[0]?.contentRect?.width || rootEl.clientWidth || 0);
    if (nextW > 0 && nextW === state.lastWidth) return;
    state.lastWidth = nextW;
    applyContainerWidthClasses(rootEl, state.ctx, state.bridge);
  });
  ro.observe(rootEl);
  state.ro = ro;
  state.disconnect = () => {
    ro.disconnect();
    resizeBindings.delete(rootEl);
  };
  resizeBindings.set(rootEl, state);
}

function safetyMessage(bridge, scope = bridge.getLingxiScope?.(), pf = null) {
  const bypassPf = isPfNeedsReviewBypassed(pf);
  if (bridge.getLingxiScope && !scope && !bypassPf) return '此页已失效，请重新打开当前聊天。';
  if (bypassPf) return '';
  if (scope?.readonly) return '存档异常、版本较新或超出回档窗口，只可查看。请核对同一聊天的备份。';
  if (scope?.review) {
    const base = `待核对 · 原有 ${scope.review.beforeEssence ?? 0} 灵韵，预计余 ${scope.review.afterEssence ?? scope.review.beforeEssence ?? 0}。`;
    const info = scope.reviewInfo;
    if (info?.reason) return `${base}${info.reason}`;
    return `${base}请核对原卡与同层备份，勿重复操作。`;
  }
  return '';
}

function renderSwipeDivergenceBanner(pf, panel) {
  if (!pf?.swipeDivergence?.diverged || panel?.swipeBannerDismissed) return '';
  const mismatched = Array.isArray(pf.swipeDivergence.mismatchedSlots) ? pf.swipeDivergence.mismatchedSlots : [];
  const detail = mismatched.length > 0
    ? `（差异 ${mismatched.length} 项：${mismatched.map((m) => String(m?.fortuneName || m?.slotId || '')).filter(Boolean).join('、')}）`
    : '';
  const canAlign = typeof pf.alignSwipeBag === 'function';
  return `<div class="dyw-tmzh-sync-banner" role="status" data-tmzh-swipe-banner>
    <div class="dyw-tmzh-sync-text">检测到重抽分支切换，阵眼借调记录与当前气运袋存在差异${escapeHtml(detail)}</div>
    <div class="dyw-tmzh-sync-actions">
      <button type="button" class="dyw-tmzh-btn dyw-tmzh-btn-primary" data-tmzh-align-swipe="1" ${canAlign ? '' : 'disabled'}>一键按当前气运袋对齐状态</button>
      <button type="button" class="dyw-tmzh-btn dyw-tmzh-btn-ghost" data-tmzh-dismiss-swipe="1">忽略</button>
    </div>
  </div>`;
}

function bindSwipeDivergenceBanner(rootEl, pf, bridge, panel, rerender, ctx = null) {
  const banner = rootEl.querySelector('[data-tmzh-swipe-banner]');
  if (!banner) return;
  const alignBtn = banner.querySelector('[data-tmzh-align-swipe]');
  const dismissBtn = banner.querySelector('[data-tmzh-dismiss-swipe]');
  if (alignBtn) {
    alignBtn.addEventListener('click', async () => {
      const livePf = resolveParallelFloorState(ctx, bridge, rootEl) || pf;
      if (alignBtn.disabled || typeof livePf?.alignSwipeBag !== 'function') return;
      alignBtn.disabled = true;
      alignBtn.textContent = '对齐中…';
      try {
        const res = await livePf.alignSwipeBag();
        if (res?.ok) {
          if (res.lingxi && livePf) livePf.lingxi = res.lingxi;
          if (livePf?.swipeDivergence) livePf.swipeDivergence.diverged = false;
          bridge.notify?.('success', '已按当前气运袋完成阵眼状态对齐。');
        } else {
          bridge.notify?.('warning', res?.reason || '对齐未完成，请稍后重试。');
        }
      } catch (err) {
        bridge.notify?.('warning', `对齐失败：${err?.message || '未知异常'}`);
      } finally {
        if (rootEl.isConnected) rerender();
      }
    });
  }
  if (dismissBtn) {
    dismissBtn.addEventListener('click', () => {
      if (panel) panel.swipeBannerDismissed = true;
      banner.remove();
    });
  }
}

function collectMergedWhisperLogs(state, bridge, pf) {
  const items = [];
  const seen = new Set();
  const pushEntry = (entry) => {
    if (!entry) return;
    const text = String(entry.userText || entry.text || '').trim();
    const reply = String(entry.reply || '').trim();
    if (!text && !reply) return;
    const key = `${text}::${reply}::${entry.pending ? 'p' : 'd'}`;
    if (seen.has(key)) return;
    seen.add(key);
    items.push({
      text,
      reply,
      pending: Boolean(entry.pending),
      status: entry.status || '',
      channel: entry.channel || '',
      mood: String(entry.mood || '').trim(),
      speaker: String(entry.speaker || '灵汐').trim() || '灵汐',
    });
  };

  const pfWhispers = Array.isArray(pf?.lingxi?.floorScene?.whispers) ? pf.lingxi.floorScene.whispers : [];
  for (const w of pfWhispers) {
    if (typeof w === 'string') {
      pushEntry({ reply: w, speaker: '灵汐' });
    } else if (w && typeof w === 'object') {
      pushEntry({
        userText: w.userText || w.text || '',
        reply: w.reply || '',
        channel: w.channel || '',
        mood: w.mood || '',
        speaker: w.speaker || '灵汐',
      });
    }
  }

  const live = bridge.getPendingActions?.().filter((a) => a.kind === 'zaohua-resonance') || [];
  for (const e of state.echoLogs || []) {
    if (e && !live.some((a) => a.echoId === e.id)) {
      pushEntry({ text: e.text, reply: e.reply, pending: e.pending, channel: e.channel });
    }
  }
  for (const a of live) {
    pushEntry({ text: a.whisper || a.text, pending: true, status: a.status, channel: a.channel });
  }
  return items.slice(-12);
}

function renderWhisperHistoryHtml(logs) {
  if (!logs || logs.length === 0) {
    return `<div class="dyw-tmzh-empty">尚未留下识海传音记录，可在左侧向灵汐传音搭话。</div>`;
  }
  return logs
    .map((e) => {
      const statusLabel = {
        queued: '已留待下轮',
        sending: '正在传念…',
        retryable: '传念未完成，请查看动作栏',
        needs_review: '结果待核对',
        settling: '正在保存回响…',
      }[e.status];
      const reply = e.reply || statusLabel || (e.pending ? '等待回响…' : '');
      const userPart = e.text
        ? `<div class="dyw-tmzh-chat-msg is-user"><span class="dyw-tmzh-chat-role">你</span><span class="dyw-tmzh-chat-body">${escapeHtml(e.text)}</span></div>`
        : '';
      const lingxiPart = reply
        ? `<div class="dyw-tmzh-chat-msg is-lingxi${e.pending ? ' is-pending' : ''}"><span class="dyw-tmzh-chat-role">${escapeHtml(e.speaker || '灵汐')}</span><span class="dyw-tmzh-chat-body">${escapeHtml(reply)}</span></div>`
        : '';
      return `<div class="dyw-tmzh-whisper-pair">${userPart}${lingxiPart}</div>`;
    })
    .join('');
}

function renderWhisper(state, bridge, condensed = false, pf = null, compact = false) {
  const live = bridge.getPendingActions?.().filter((a) => a.kind === 'zaohua-resonance') || [];
  const queuedPfWhisper = typeof pf?.peekLingxiWhisper === 'function' ? String(pf.peekLingxiWhisper() || '').trim() : '';
  const draft = bridge.getDraft?.();
  const logs = compact ? [] : collectMergedWhisperLogs(state, bridge, pf).slice(-4);
  const historyHtml = compact ? '' : `<div class="dyw-tmzh-chat-list">${renderWhisperHistoryHtml(logs)}</div>`;
  const queuedBar = queuedPfWhisper
    ? `<div class="dyw-tmzh-queued-bar" data-tmzh-queued-bar>
        <span class="dyw-tmzh-queued-text">已备随轮带出：${escapeHtml(queuedPfWhisper)}</span>
        <button type="button" class="dyw-tmzh-chip-btn" data-tmzh-cancel-queued="1">撤回</button>
      </div>`
    : '';
  const busyAttr = live.length ? 'disabled' : '';
  return `<div class="${compact ? 'dyw-tmzh-whisper-inline' : 'dyw-tmzh-card'}" data-tmzh-whisper>
    ${compact ? '' : `<div class="dyw-tmzh-sec-head"><span class="dyw-tmzh-sec-title">${condensed ? '灵汐私语' : '识海传念'}</span><span class="dyw-tmzh-sec-sub">共鸣 ${state.resonanceCount} 次</span></div>`}
    ${historyHtml}
    ${queuedBar}
    <div class="dyw-tmzh-whisper-input-wrap">
      <input class="dyw-tmzh-input" type="text" aria-label="在识海向灵汐传音" maxlength="120" autocomplete="off" data-tmzh-resonance-input placeholder="在识海向灵汐传音搭话…" value="${escapeHtml(draft?.input?.text || '')}">
    </div>
    <div class="dyw-tmzh-whisper-btns">
      <button type="button" class="dyw-tmzh-btn dyw-tmzh-btn-ghost" data-tmzh-whisper-queue="1" ${busyAttr}>随轮带出</button>
      <button type="button" class="dyw-tmzh-btn dyw-tmzh-btn-primary" data-tmzh-whisper-instant="1" ${busyAttr}>${live.length ? '传念中…' : '即刻回应'}</button>
    </div>
  </div>`;
}

function bindWhisper(rootEl, bridge, rerender, pf = null, derived = null, ctx = null) {
  const box = rootEl.querySelector('[data-tmzh-whisper]');
  if (!box) return;
  const input = box.querySelector('[data-tmzh-resonance-input]');
  const queueBtn = box.querySelector('[data-tmzh-whisper-queue]');
  const instantBtn = box.querySelector('[data-tmzh-whisper-instant]');
  const cancelQueuedBtn = box.querySelector('[data-tmzh-cancel-queued]');
  const getLivePf = () => resolveParallelFloorState(ctx, bridge, rootEl) || pf;
  const scopeKey = bridge.getLingxiScope?.()?.key || getLivePf()?.chatId || '';
  box.dataset.viewKey = scopeKey;

  let sending = false;
  const setBusy = (flag) => {
    sending = flag;
    if (queueBtn) queueBtn.disabled = flag;
    if (instantBtn) instantBtn.disabled = flag;
    if (input) input.readOnly = flag;
  };

  const saveDraft = (channel = 'main-chat') => {
    if ((bridge.getLingxiScope?.()?.key || getLivePf()?.chatId || '') !== scopeKey || !box.isConnected) return;
    if (input.value) bridge.setDraft?.({ kind: 'zaohua-resonance', input: { text: input.value, channel } });
    else bridge.discardDraft?.();
  };
  input.addEventListener('input', () => saveDraft());

  if (cancelQueuedBtn) {
    cancelQueuedBtn.addEventListener('click', () => {
      const livePf = getLivePf();
      if (typeof livePf?.clearLingxiWhisper !== 'function') return;
      livePf.clearLingxiWhisper();
      bridge.notify?.('info', '已撤回待带出的识海传音。');
      rerender();
    });
  }

  const submit = async (mode) => {
    const livePf = getLivePf();
    const text = input.value.trim().slice(0, 120);
    if (!text || sending || !box.isConnected || safetyMessage(bridge, undefined, livePf)) return;
    if ((bridge.getLingxiScope?.()?.key || livePf?.chatId || '') !== scopeKey) return;

    const instant = mode === 'immediate';
    if (!instant && livePf && typeof livePf.queueLingxiWhisper === 'function') {
      setBusy(true);
      try {
        livePf.queueLingxiWhisper(text, { source: 'lingxi-widget', actStage: derived?.derivedAct ?? 0 });
        if (bridge.getDraft?.()?.input?.text === input.value) bridge.discardDraft?.();
        input.value = '';
        bridge.notify?.('success', '已备妥识海传音，将随下轮主聊带出。');
      } catch (err) {
        bridge.notify?.('warning', `随轮传音排队失败：${err?.message || '未知异常'}`);
      } finally {
        setBusy(false);
        if (box.isConnected) {
          input.blur();
          rerender();
        }
      }
      return;
    }

    const echoId = `echo_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    setBusy(true);
    saveDraft(instant ? 'immediate' : 'main-chat');
    try {
      if (typeof bridge.enqueueAction !== 'function') {
        bridge.notify?.('warning', '当前宿主未启用即刻传念通道，请改用「随轮带出」。');
        return;
      }
      const result = await bridge.enqueueAction(
        { echoId, kind: 'zaohua-resonance', targetCharName: LINGXI_NAME, text, channel: instant ? 'immediate' : 'main-chat' },
        { immediate: instant }
      );
      if ((bridge.getLingxiScope?.()?.key || getLivePf()?.chatId || '') !== scopeKey) return;
      if (result?.ok) {
        if (bridge.getDraft?.()?.input?.text === input.value) bridge.discardDraft?.();
        input.value = '';
        const latestPf = getLivePf();
        if (instant && latestPf && typeof latestPf.ingestReplyXmlAndPatch === 'function') {
          const rawReply = typeof result.rawText === 'string' ? result.rawText : '';
          const plainReply = typeof result.reply === 'string' ? result.reply.trim() : '';
          if (rawReply && /<dy_(?:scene|patch)\b/i.test(rawReply)) {
            await latestPf.ingestReplyXmlAndPatch(rawReply, { channel: 'extra-api', userWhisper: text });
          } else if (plainReply) {
            await latestPf.ingestReplyXmlAndPatch(
              { dyScene: { found: true, lingxi: { mood: '', form: derived?.displayForm || 'qingling', line: plainReply } } },
              { channel: 'extra-api', userWhisper: text }
            );
          }
        }
      } else {
        const msg = result?.needsReview && !isPfNeedsReviewBypassed(getLivePf())
          ? '回响待核对，请勿重发。'
          : (result?.reason || '传念未确认，草稿已保留。');
        bridge.notify?.('warning', msg);
      }
    } catch (err) {
      bridge.notify?.('warning', `传念未完成，请稍后重试。${err?.message || ''}`);
    } finally {
      setBusy(false);
      if (box.isConnected) {
        input.blur();
        rerender();
      }
    }
  };

  bindProtectedInputEvents(input, () => void submit(typeof getLivePf()?.queueLingxiWhisper === 'function' ? 'queue' : 'immediate'));
  if (queueBtn) queueBtn.onclick = () => void submit('queue');
  if (instantBtn) instantBtn.onclick = () => void submit('immediate');
}

function guardView(rootEl, bridge, rerender = null, pf = null) {
  if (isPfNeedsReviewBypassed(pf)) return;
  const scope = bridge.getLingxiScope?.();
  const msg = safetyMessage(bridge, scope, pf);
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


function renderUserSideView(rootEl, bridge, state, derived, rerender, ctx = null, pf = null) {
  bumpRootRenderSeq(rootEl);
  if (rootEl && typeof rootEl === 'object') mountedRoots.add(rootEl);
  const bypassPf = isPfNeedsReviewBypassed(pf);
  const activeMeta = derived.isCondensed ? derived.formInfo : DORMANT_FORM_META;
  const formToneKey = derived.isCondensed ? derived.displayForm : 'dormant';
  const accentVars = `--tmzh-accent:${activeMeta.accent};--tmzh-accent-soft:${activeMeta.softBg};--tmzh-accent-border:${activeMeta.border};`;
  const actMeta = ACT_CHRONICLES[derived.derivedAct] || ACT_CHRONICLES[0];
  const realmDisplay = derived.isCondensed ? derived.realmSync.notice + derived.lingxiRealm.realmText : '识海未凝躯';
  const heroTitleText = derived.isCondensed ? `灵汐 · ${activeMeta.short}` : '灵汐 · 识海器灵';
  const panel = viewMemory(bridge, pf);
  const selected = derivedSlotOpen(state, panel.slot) ? panel.slot : 'slot_1';
  const activeZtab = panel.ztab === 'scroll' ? 'scroll' : 'array';

  const portraitPair = resolveLingxiPortraitPair(bridge, derived.displayForm);
  const formPillsHtml = LINGXI_FORM_ORDER.map((fId) => {
    const fMeta = FORM_META[fId];
    const isUnlocked = fId === 'qingling' || derived.unlockedForms.includes(fId);
    const isCurrent = derived.displayForm === fId && (derived.isCondensed || fId === 'qingling');
    const canSwitch = isUnlocked && (derived.derivedAct >= 2 || (bypassPf && derived.derivedAct >= 1));
    return `<button type="button" class="dyw-tmzh-form-pill${isCurrent ? ' is-active' : ''}" data-tmzh-switch-form="${fId}" ${canSwitch ? '' : 'disabled'} title="${escapeHtml(fMeta.name)}"><span class="dyw-tmzh-pill-full">${escapeHtml(fMeta.short)}</span><span class="dyw-tmzh-pill-short">${escapeHtml(FORM_PILL_SHORT[fId] || fMeta.short)}</span></button>`;
  }).join('');

  const latestPfLine = typeof pf?.lingxi?.floorScene?.line === 'string' ? pf.lingxi.floorScene.line.trim() : '';
  const latestSpiritQuote =
    derived.activeSpiritLines.length > 0
      ? derived.activeSpiritLines[derived.activeSpiritLines.length - 1]
      : '';
  const liveSpeechText =
    latestPfLine ||
    latestSpiritQuote ||
    state.moodLine ||
    (derived.isCondensed
      ? activeMeta.voice
      : '尚未借运凝躯，我正安稳待在你识海里。择一道气运入阵便可凝出形躯，此刻也能随时传音搭话。');

  const slotsHtml = derived.slots
    .map((s) => {
      const locked = !s.unlocked;
      const picked = s.spec.slotId === selected;
      const swipeDiff = derived.mismatchedSlotIds?.has?.(s.spec.slotId);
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

      let metaLine = `${s.spec.roleHint}`;
      if (locked) {
        metaLine = `第 ${s.spec.unlockAct} 幕解锁 · ×${s.spec.weight.toFixed(2)}`;
      } else if (swipeDiff) {
        metaLine = '重抽差异 · 请点击顶部一键对齐';
      } else if (conflict) {
        metaLine = '来源或状态已变化，暂停助阵。';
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
          <button type="button" class="dyw-tmzh-slot-name" data-select-slot="${s.spec.slotId}" aria-pressed="${picked}" ${locked ? 'disabled' : ''}>${escapeHtml(s.spec.short)} <span class="dyw-tmzh-slot-weight">×${s.spec.weight.toFixed(2)}</span></button>
          <span class="dyw-tmzh-slot-lv">+${s.slotRec.enhanceLevel}</span>
        </div>
        <div class="dyw-tmzh-slot-fortune ${eq ? '' : 'is-empty'}">${escapeHtml(conflict ? '待核对' : eq ? s.liveName : '虚位以待')}</div>
        <div class="dyw-tmzh-slot-meta">${escapeHtml(metaLine)}${nextTier && !locked ? ` · 温养需 ${nextTier.essenceCost} 灵韵` : ''}</div>
        <div class="dyw-tmzh-slot-btns" ${picked ? '' : 'hidden'}>${btnsHtml}</div>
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

  const actsTimelineHtml = ACT_CHRONICLES.map((item) => {
    const isCur = item.act === derived.derivedAct;
    const isReached = derived.derivedAct >= item.act;
    return `<div class="dyw-tmzh-act-step${isCur ? ' is-current' : isReached ? ' is-reached' : ''}">
      <span class="dyw-tmzh-act-num">第${item.act}幕</span>
      <span class="dyw-tmzh-act-name">${escapeHtml(item.short.replace(/^第[0-5]幕·/, ''))}</span>
    </div>`;
  }).join('');

  const mergedWhispers = collectMergedWhisperLogs(state, bridge, pf);
  const swipeBannerHtml = renderSwipeDivergenceBanner(pf, panel);
  const viewCharBtnHtml = derived.isCondensed
    ? '<button type="button" class="dyw-tmzh-chip-btn" data-tmzh-jump-lingxi="1">看灵汐</button>'
    : '';

  rootEl.innerHTML = `<div class="dyw-tmzh" style="${accentVars}" data-tmzh-side="user" data-tmzh-act="${derived.derivedAct}" data-tmzh-form="${formToneKey}">
    ${swipeBannerHtml}
    <div class="dyw-tmzh-home-grid">
      <div class="dyw-tmzh-companion-card${!derived.isCondensed ? ' is-act-zero' : ''}" data-tmzh-companion-card>
        <img class="dyw-tmzh-art-img" src="${escapeHtml(portraitPair.url)}" data-tmzh-portrait-form="${escapeHtml(derived.displayForm)}" data-fallback-src="${escapeHtml(portraitPair.fallbackUrl)}" alt="本命器灵灵汐" />
        <div class="dyw-tmzh-art-grad"></div>
        <div class="dyw-tmzh-companion-top">
          <div class="dyw-tmzh-form-pills" role="group" aria-label="灵汐形态切换">${formPillsHtml}</div>
          <span class="dyw-tmzh-act-badge">${escapeHtml(actMeta.short)}</span>
        </div>
        <div class="dyw-tmzh-companion-bottom">
          <div class="dyw-tmzh-companion-head">
            <div class="dyw-tmzh-emblem-box is-form-${formToneKey}" data-tmzh-bind-form="${escapeHtml(derived.displayForm)}" title="点击预览或绑定灵汐立绘">${renderFormEmblemSvg(derived.displayForm, 28)}</div>
            <div class="dyw-tmzh-hero-meta">
              <div class="dyw-tmzh-title-row">
                <span class="dyw-tmzh-name">${escapeHtml(heroTitleText)}</span>
                ${viewCharBtnHtml}
              </div>
              <div class="dyw-tmzh-realm-line">羁绊 ${derived.displayBond}（${escapeHtml(derived.bondTierTitle)}） · ${escapeHtml(realmDisplay)} · 灵韵 ${state.zaohuaEssence}</div>
            </div>
          </div>
          <div class="dyw-tmzh-speech-bubble" data-tmzh-speech-bubble>
            <span class="dyw-tmzh-speech-tag">【灵汐】</span>${escapeHtml(liveSpeechText)}
          </div>
          ${renderWhisper(state, bridge, derived.isCondensed, pf, true)}
        </div>
      </div>

      <div class="dyw-tmzh-main-col">
        ${renderFateCabinHtml(bridge, ctx, rootEl)}

        <div class="dyw-tmzh-subtabs" role="tablist" aria-label="寸阴灵阙分页">
          <button type="button" class="dyw-tmzh-ztab-btn${activeZtab === 'array' ? ' is-active' : ''}" role="tab" aria-selected="${activeZtab === 'array'}" data-tmzh-ztab="array">
            <span class="dyw-tmzh-ztab-title">壹 · 造化六阵眼</span>
            <span class="dyw-tmzh-ztab-sub">已借 ${derived.activeSlots.length}/${derived.slots.filter((s) => s.unlocked).length} · 4+2 借运温养</span>
          </button>
          <button type="button" class="dyw-tmzh-ztab-btn${activeZtab === 'scroll' ? ' is-active' : ''}" role="tab" aria-selected="${activeZtab === 'scroll'}" data-tmzh-ztab="scroll">
            <span class="dyw-tmzh-ztab-title">贰 · 灵汐五幕心卷</span>
            <span class="dyw-tmzh-ztab-sub">0~5 幕绘卷 · 识海传音录</span>
          </button>
        </div>

        <div class="dyw-tmzh-card dyw-tmzh-zpanel" data-tmzh-zpanel="array" ${activeZtab === 'array' ? '' : 'hidden'}>
          <div class="dyw-tmzh-zpanel-body">
            <div class="dyw-tmzh-sec-head">
              <span class="dyw-tmzh-sec-title">四象二仪 · 六道造化阵眼</span>
              <div class="dyw-tmzh-action-row">
                <span class="dyw-tmzh-sec-sub">灵韵 ${state.zaohuaEssence} · 灵石 ${derived.heroStones}</span>
                <button type="button" class="dyw-tmzh-btn dyw-tmzh-btn-primary" data-tmzh-quick-equip="1">${derived.isCondensed ? '继续择运' : '择运凝躯'}</button>
              </div>
            </div>
            <div class="dyw-tmzh-slot-grid">${slotsHtml}</div>
            <div class="dyw-tmzh-cost" data-slot-cost></div>
          </div>
          <div class="dyw-tmzh-zpanel-foot">
            <div class="dyw-tmzh-assist-bar">${escapeHtml(derived.assistLabel)} · 战力 ${escapeHtml(String(derived.isCondensed ? derived.combatPower : '—'))} · 双修 ×${derived.dualCultivationRate.toFixed(2)}</div>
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
            <div class="dyw-tmzh-yujian-box">
              <div class="dyw-tmzh-action-row dyw-tmzh-foot-ops">
                <button type="button" class="dyw-tmzh-chip-btn${state.syncYujianEnabled ? ' is-active' : ''}" data-tmzh-toggle-yujian="1" aria-pressed="${state.syncYujianEnabled}">小手机玉简同步：${state.syncYujianEnabled ? '已开启' : '已关闭'}</button>
                <button type="button" class="dyw-tmzh-chip-btn" data-tmzh-chronicle="1">绘卷与幻化</button>
                <button type="button" class="dyw-tmzh-chip-btn" data-tmzh-bind-form="${escapeHtml(derived.displayForm)}">立绘绑图</button>
              </div>
              <div class="dyw-tmzh-yujian-hint">开启后自动将灵汐境界与好感同步至原卡「道渊小手机」传讯玉简</div>
            </div>
          </div>
        </div>

        <div class="dyw-tmzh-card dyw-tmzh-zpanel" data-tmzh-zpanel="scroll" ${activeZtab === 'scroll' ? '' : 'hidden'}>
          <div class="dyw-tmzh-zpanel-body">
            <div class="dyw-tmzh-sec-head">
              <span class="dyw-tmzh-sec-title">${escapeHtml(actMeta.title)}</span>
              <span class="dyw-tmzh-sec-sub">共鸣 ${state.resonanceCount} 次 · 羁绊 ${derived.displayBond}（${escapeHtml(derived.bondTierTitle)}）</span>
            </div>
            <div class="dyw-tmzh-acts-strip">${actsTimelineHtml}</div>
            <div class="dyw-tmzh-item">
              <div class="dyw-tmzh-item-title">当前阶段指引</div>
              <div class="dyw-tmzh-item-desc">条件：${escapeHtml(actMeta.requirement)} · 造化：${escapeHtml(actMeta.reward)}</div>
            </div>
            <div class="dyw-tmzh-sec-head">
              <span class="dyw-tmzh-sec-title">识海传音记录</span>
              <span class="dyw-tmzh-sec-sub">${mergedWhispers.length} 条</span>
            </div>
            <div class="dyw-tmzh-chat-list" data-tmzh-whisper-history>${renderWhisperHistoryHtml(mergedWhispers)}</div>
          </div>
          <div class="dyw-tmzh-zpanel-foot">
            <details class="dyw-tmzh-portrait-fold" open><summary>三态幻化立绘与绑图</summary>
              <div class="dyw-tmzh-portraits-strip">${portraitsStripHtml}</div>
            </details>
          </div>
        </div>
      </div>
    </div>
  </div>`;

  applyContainerWidthClasses(rootEl, ctx, bridge);

  const select = (id) => {
    panel.slot = id;
    rootEl.querySelectorAll('[data-slot]').forEach((el) => {
      const active = el.dataset.slot === id;
      el.classList.toggle('is-selected', active);
      el.querySelector('[data-select-slot]')?.setAttribute('aria-pressed', String(active));
      const btns = el.querySelector('.dyw-tmzh-slot-btns');
      if (btns) btns.hidden = !active;
    });
    const slot = derived.slots.find((s) => s.spec.slotId === id);
    const costEl = rootEl.querySelector('[data-slot-cost]');
    if (slot && costEl) {
      const tier = getSlotEnhanceTiers(derived.isV571)[slot.slotRec.enhanceLevel];
      costEl.textContent =
        `${slot.spec.label}（×${slot.spec.weight.toFixed(2)}）+${slot.slotRec.enhanceLevel} · 余 ${state.zaohuaEssence} 灵韵` +
        (tier ? ` · 温养需 ${tier.essenceCost}` : ' · 圆满');
    }
  };
  rootEl.querySelectorAll('[data-slot]').forEach((el) =>
    el.addEventListener('click', (ev) => {
      if (ev.target.closest('.dyw-tmzh-slot-btns') || el.classList.contains('is-locked')) return;
      select(el.dataset.slot);
    })
  );
  select(selected);
  rememberScroll(rootEl, panel);

  rootEl.querySelectorAll('[data-tmzh-ztab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.getAttribute('data-tmzh-ztab') === 'scroll' ? 'scroll' : 'array';
      panel.ztab = tab;
      rootEl.querySelectorAll('[data-tmzh-ztab]').forEach((b) => {
        const on = b.getAttribute('data-tmzh-ztab') === tab;
        b.classList.toggle('is-active', on);
        b.setAttribute('aria-selected', String(on));
      });
      rootEl.querySelectorAll('[data-tmzh-zpanel]').forEach((p) => {
        p.hidden = p.getAttribute('data-tmzh-zpanel') !== tab;
      });
      if (tab === 'scroll') {
        const pFold = rootEl.querySelector('.dyw-tmzh-portrait-fold');
        if (pFold?.open) {
          pFold.querySelectorAll('img[data-portrait-src]').forEach((img) => {
            img.src = img.dataset.portraitSrc;
            delete img.dataset.portraitSrc;
          });
        }
      }
    });
  });

  prewarmLingxiPortraits(bridge, derived.unlockedForms);

  let formSwitching = false;
  rootEl.querySelectorAll('[data-tmzh-switch-form]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (btn.disabled || formSwitching) return;
      const formId = btn.getAttribute('data-tmzh-switch-form') || '';
      const fMeta = FORM_META[formId];
      if (!fMeta) return;
      const livePf = resolveParallelFloorState(ctx, bridge, rootEl) || pf;
      const liveBypassPf = isPfNeedsReviewBypassed(livePf);

      if (liveBypassPf) {
        formSwitching = true;
        const formButtons = [...rootEl.querySelectorAll('[data-tmzh-switch-form]')];
        const prevBtnDisabled = new Map(formButtons.map((b) => [b, b.disabled]));
        formButtons.forEach((b) => {
          b.disabled = true;
        });
        const chatKey = getPfChatKey(livePf, bridge);
        const uiMeta = getPfUiMeta(chatKey);
        const prevUiActiveForm = uiMeta.activeForm;
        const prevPfActiveForm = livePf?.lingxi?.activeForm;
        const anchor = captureAsyncTargetAnchor(rootEl, bridge, livePf, ctx);
        try {
          // 1. 0ms synchronous optimistic update (state cache + pill + portrait + emblem + accent)
          uiMeta.activeForm = formId;
          if (livePf?.lingxi && typeof livePf.lingxi === 'object') {
            livePf.lingxi.activeForm = formId;
          }
          const shellEl = rootEl.querySelector('.dyw-tmzh');
          if (shellEl) {
            shellEl.setAttribute('data-tmzh-form', derived.isCondensed ? formId : 'dormant');
            shellEl.style.setProperty('--tmzh-accent', fMeta.accent);
            shellEl.style.setProperty('--tmzh-accent-soft', fMeta.softBg);
            shellEl.style.setProperty('--tmzh-accent-border', fMeta.border);
          }
          formButtons.forEach((el) => {
            el.classList.toggle('is-active', el.getAttribute('data-tmzh-switch-form') === formId);
          });
          const artImg = rootEl.querySelector('.dyw-tmzh-art-img');
          if (artImg) {
            const nextPair = resolveLingxiPortraitPair(bridge, formId);
            artImg.setAttribute('data-tmzh-portrait-form', formId);
            artImg.setAttribute('data-fallback-src', nextPair.fallbackUrl);
            if (artImg.getAttribute('src') !== nextPair.url) artImg.src = nextPair.url;
          }
          const nameEl = rootEl.querySelector('.dyw-tmzh-name');
          if (nameEl && derived.isCondensed) nameEl.textContent = `灵汐 · ${fMeta.short}`;
          const embEl = rootEl.querySelector('.dyw-tmzh-emblem-box');
          if (embEl) {
            embEl.className = `dyw-tmzh-emblem-box is-form-${derived.isCondensed ? formId : 'dormant'}`;
            embEl.setAttribute('data-tmzh-bind-form', formId);
            embEl.innerHTML = renderFormEmblemSvg(formId, 28);
          }

          // 2. Patch floor dy_lingxi.activeForm FIRST (0ms — zero MVU lock wait!)
          if (typeof livePf?.ingestReplyXmlAndPatch === 'function') {
            let patchOk = false;
            let patchReason = '';
            try {
              const pfRes = await livePf.ingestReplyXmlAndPatch(
                { dyPatch: { found: true, ops: [{ op: 'replace', path: '/lingxi/activeForm', value: formId }] } },
                { channel: 'ui-action', force: true, silentSelfRefresh: true }
              );
              if (pfRes?.ok && pfRes.lingxi) {
                livePf.lingxi = pfRes.lingxi;
                patchOk = true;
              } else {
                patchReason = pfRes?.reason || '';
              }
            } catch (pfErr) {
              console.warn('[DaoyuanMysticEye][tianming-zaohua-tai] activeForm patch failed:', pfErr);
              patchReason = pfErr?.message || '';
            }
            if (!patchOk) {
              uiMeta.activeForm = prevUiActiveForm;
              if (livePf?.lingxi && typeof livePf.lingxi === 'object' && prevPfActiveForm !== undefined) {
                livePf.lingxi.activeForm = prevPfActiveForm;
              }
              bridge.notify?.('warning', patchReason || '形态切换保存未完成，已恢复原形态。');
              if (isAsyncTargetStillValid(rootEl, bridge, livePf, ctx, anchor)) rerender();
              return;
            }
          }
          bridge.notify?.('info', `灵汐已切换为「${fMeta.name}」`);

          // 3. Optional non-blocking background MVU NPC title sync if condensed & Act >= 2
          const liveStat = bridge.getStatData() || {};
          const existingNpc = safeVal(liveStat?.人物?.[LINGXI_NAME]);
          if (
            derived.isCondensed &&
            derived.derivedAct >= 2 &&
            existingNpc &&
            !liveStat?.道侣?.[LINGXI_NAME] &&
            safeVal(existingNpc.头衔) !== fMeta.name &&
            typeof bridge.mutateStatData === 'function'
          ) {
            const nextState = hydrateStateFromParallelFloor(bridge.getWidgetState(), livePf, liveStat, bridge);
            nextState.transmogLockedForm = formId;
            void bridge.mutateStatData(
              (draft) => {
                const latest = computeZaohuaDerived(nextState, draft, bridge, [], livePf);
                const npc = safeVal(draft.人物?.[LINGXI_NAME]);
                const owned = !npc || (safeVal(npc.关系阶段) === '本命器灵' &&
                  String(safeVal(npc.描述) || '').startsWith('主角识海本命器灵灵汐'));
                if (!draft.道侣?.[LINGXI_NAME] && owned) {
                  draft.人物 ??= {};
                  draft.人物[LINGXI_NAME] = buildExactV56Npc11(latest, nextState, npc);
                }
                return draft;
              },
              { silentHudRefresh: true }
            ).catch((mvuErr) => {
              console.warn('[DaoyuanMysticEye][tianming-zaohua-tai] background form MVU sync failed:', mvuErr);
            });
          }
        } finally {
          formSwitching = false;
          for (const [b, wasDis] of prevBtnDisabled.entries()) {
            if (b.isConnected) b.disabled = wasDis;
          }
        }
        return;
      }

      formSwitching = true;
      const formButtons = [...rootEl.querySelectorAll('[data-tmzh-switch-form]')];
      const prevBtnDisabled = new Map(formButtons.map((b) => [b, b.disabled]));
      formButtons.forEach((b) => {
        b.disabled = true;
      });
      try {
        const anchor = captureAsyncTargetAnchor(rootEl, bridge, livePf, ctx);
        const nextState = hydrateStateFromParallelFloor(bridge.getWidgetState(), livePf, bridge.getStatData(), bridge);
        nextState.transmogLockedForm = formId;
        const res = await commitStateAndSyncMvu(bridge, nextState, { kind: 'form', pf: livePf });
        if (!res.ok) return;
        bridge.notify?.('info', `灵汐已切换为「${fMeta.name}」`);
        if (isAsyncTargetStillValid(rootEl, bridge, livePf, ctx, anchor)) rerender();
      } finally {
        formSwitching = false;
        for (const [b, wasDis] of prevBtnDisabled.entries()) {
          if (b.isConnected) b.disabled = wasDis;
        }
      }
    });
  });

  rootEl.querySelectorAll('[data-fate-open]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const tabKey = btn.getAttribute('data-fate-open') || 'draw';
      openFateWorkbenchSafe(rootEl, bridge, ctx, tabKey);
    });
  });

  // 收起时不下载缩略图，展开后才交给浏览器解码。
  const portraits = rootEl.querySelector('.dyw-tmzh-portrait-fold');
  const loadFoldPortraits = () => {
    if (portraits?.open) {
      portraits.querySelectorAll('img[data-portrait-src]').forEach((img) => {
        img.src = img.dataset.portraitSrc;
        delete img.dataset.portraitSrc;
      });
    }
  };
  portraits?.addEventListener('toggle', loadFoldPortraits);
  if (activeZtab === 'scroll') loadFoldPortraits();
  rootEl.querySelectorAll('img[data-tmzh-portrait-form]').forEach((imgEl) => {
    const tried = new Set();
    imgEl.addEventListener('error', () => {
      const formId = imgEl.getAttribute('data-tmzh-portrait-form') || '';
      const fallbackSrc = imgEl.getAttribute('data-fallback-src') || '';
      const curSrc = imgEl.getAttribute('src') || '';
      tried.add(curSrc);
      const healed = tried.size <= 3 && bridge.evictDeadPortrait?.(curSrc, LINGXI_NAME, formId);
      const next = [typeof healed === 'string' ? healed : healed?.url, fallbackSrc]
        .find((url) => url && !tried.has(url));
      if (next) imgEl.src = next;
      else if (imgEl.classList.contains('dyw-tmzh-portrait-thumb')) imgEl.replaceWith(document.createTextNode('灵'));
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

  rootEl.querySelector('[data-tmzh-quick-equip]')?.addEventListener('click', () => {
    const livePf = resolveParallelFloorState(ctx, bridge, rootEl) || pf;
    const firstEmpty = derived.slots.find((s) => s.unlocked && !s.equippedName);
    const targetSlotId = firstEmpty ? firstEmpty.spec.slotId : 'slot_1';
    openFortunePickerModal(bridge, state, targetSlotId, rerender, livePf, rootEl, ctx);
  });

  rootEl.querySelector('[data-tmzh-chronicle]')?.addEventListener('click', () => {
    const livePf = resolveParallelFloorState(ctx, bridge, rootEl) || pf;
    openChronicleModal(bridge, state, derived, rerender, livePf, rootEl, ctx);
  });

  const yujianBtn = rootEl.querySelector('[data-tmzh-toggle-yujian]');
  let yujianToggling = false;
  yujianBtn?.addEventListener('click', async () => {
    if (yujianToggling || yujianBtn.disabled) return;
    const livePf = resolveParallelFloorState(ctx, bridge, rootEl) || pf;
    const liveBypassPf = isPfNeedsReviewBypassed(livePf);
    const liveStat = bridge.getStatData() || {};
    const nextState = hydrateStateFromParallelFloor(bridge.getWidgetState(), livePf, liveStat, bridge);
    const nextEnabled = !nextState.syncYujianEnabled;
    nextState.syncYujianEnabled = nextEnabled;

    if (liveBypassPf) {
      yujianToggling = true;
      yujianBtn.disabled = true;
      try {
        // 1. Persist synchronously BEFORE any async call so hud.refresh() can never snap it back
        const chatKey = getPfChatKey(livePf, bridge);
        const uiMeta = getPfUiMeta(chatKey);
        uiMeta.syncYujianEnabled = nextEnabled;
        try {
          bridge.setUiSettings?.({ syncYujianEnabled: nextEnabled });
        } catch (uiErr) {
          console.warn('[DaoyuanMysticEye][tianming-zaohua-tai] setUiSettings failed:', uiErr);
        }
        const nextFlags = mergeYujianStoryFlags(livePf?.lingxi?.storyFlags, nextEnabled);
        if (livePf?.lingxi && typeof livePf.lingxi === 'object') {
          livePf.lingxi.storyFlags = nextFlags;
        }
        // 2. Instant UI flip (<20ms, zero freeze)
        yujianBtn.classList.toggle('is-active', nextEnabled);
        yujianBtn.setAttribute('aria-pressed', String(nextEnabled));
        yujianBtn.textContent = `小手机玉简同步：${nextEnabled ? '已开启' : '已关闭'}`;
        bridge.notify?.('info', nextEnabled ? '小手机玉简同步已开启' : '小手机玉简同步已关闭');

        // 3. Patch floor dy_lingxi.storyFlags FIRST (zero MVU lock wait, zero self-rebuild!)
        if (typeof livePf?.ingestReplyXmlAndPatch === 'function') {
          try {
            const pfRes = await livePf.ingestReplyXmlAndPatch(
              { dyPatch: { found: true, ops: [{ op: 'replace', path: '/lingxi/storyFlags', value: nextFlags }] } },
              { channel: 'ui-action', force: true, silentSelfRefresh: true }
            );
            if (pfRes?.ok && pfRes.lingxi) livePf.lingxi = pfRes.lingxi;
          } catch (pfErr) {
            console.warn('[DaoyuanMysticEye][tianming-zaohua-tai] yujian storyFlags patch failed:', pfErr);
          }
        }

        // 4. Turning OFF never calls mutateStatData (0ms). Turning ON only syncs stat_data.玉简['灵汐'] if condensed & actually outdated.
        if (nextEnabled) {
          const liveDerived = computeZaohuaDerived(nextState, liveStat, bridge, [], livePf);
          const curJade = safeVal(liveStat?.玉简?.[LINGXI_NAME]);
          const jadeNeedsSync =
            liveDerived.isCondensed &&
            (!curJade ||
              (liveDerived.realmSync.writeJade && safeVal(curJade.境界) !== liveDerived.lingxiRealm.realmText) ||
              Number(safeVal(curJade.好感度)) !== liveDerived.effectiveBond);
          if (jadeNeedsSync && typeof bridge.mutateStatData === 'function') {
            await bridge.mutateStatData(
              (draft) => {
                const latest = computeZaohuaDerived(nextState, draft, bridge, [], livePf);
                const existingJade = safeVal(draft.玉简?.[LINGXI_NAME]);
                if (!existingJade || !existingJade.关系 || safeVal(existingJade.关系) === '本命器灵') {
                  draft.玉简 ??= {};
                  draft.玉简[LINGXI_NAME] = buildExactV56Yujian5(latest, existingJade);
                }
                return draft;
              },
              { silentHudRefresh: true }
            );
          }
        }
      } finally {
        yujianToggling = false;
        if (yujianBtn.isConnected) yujianBtn.disabled = false;
      }
      return;
    }

    yujianToggling = true;
    yujianBtn.disabled = true;
    try {
      const anchor = captureAsyncTargetAnchor(rootEl, bridge, livePf, ctx);
      const res = await commitStateAndSyncMvu(bridge, nextState, { kind: 'jade', pf: livePf });
      if (!res.ok) return;
      bridge.notify?.('info', `小手机玉简同步已${nextState.syncYujianEnabled ? '开启' : '关闭'}`);
      if (isAsyncTargetStillValid(rootEl, bridge, livePf, ctx, anchor)) rerender();
    } finally {
      yujianToggling = false;
      if (yujianBtn.isConnected) yujianBtn.disabled = false;
    }
  });

  rootEl.querySelector('[data-tmzh-jump-lingxi]')?.addEventListener('click', () => {
    bridge.navigateToPeer?.({ side: 'char', charName: LINGXI_NAME, widgetId: WIDGET_ID });
  });

  rootEl.querySelectorAll('[data-tmzh-equip]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const livePf = resolveParallelFloorState(ctx, bridge, rootEl) || pf;
      const slotId = btn.getAttribute('data-tmzh-equip') || 'slot_1';
      openFortunePickerModal(bridge, state, slotId, rerender, livePf, rootEl, ctx);
    });
  });

  rootEl.querySelectorAll('[data-tmzh-unequip]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (btn.disabled) return;
      const livePf = resolveParallelFloorState(ctx, bridge, rootEl) || pf;
      const liveBypassPf = isPfNeedsReviewBypassed(livePf);
      const slotId = btn.getAttribute('data-tmzh-unequip') || '';
      const liveStat = bridge.getStatData() || {};
      const nextState = hydrateStateFromParallelFloor(bridge.getWidgetState(), livePf, liveStat, bridge);
      const eqName = nextState.slots[slotId]?.fortuneName || '';
      if (!eqName) return;
      const slot = nextState.slots[slotId];
      const label = SLOT_SPECS.find((x) => x.slotId === slotId)?.short || slotId;
      const last = derived.activeSlots.length === 1 ? '灵汐将回到识海。' : '';

      if (liveBypassPf) {
        const chatKey = getPfChatKey(livePf, bridge);
        const ledger = getPfLedgerEntry(chatKey, eqName) || nextState.secondmentLedger[eqName] || null;
        const savedPrevPressure =
          ledger?.prevPressure !== undefined ? ledger.prevPressure : (ledger?.origSuppress || '正常');
        const origStr = typeof savedPrevPressure === 'string' ? savedPrevPressure : String(safeVal(savedPrevPressure) || '正常');
        confirmLocal(bridge, '确认归还', `归还「${eqName}」，${label}保留 +${slot.enhanceLevel}。${last}`, async (token) => {
          btn.disabled = true;
          try {
            slot.fortuneName = '';
            delete nextState.secondmentLedger[eqName];
            const anchor = captureAsyncTargetAnchor(rootEl, bridge, livePf, ctx);
            const res = await commitStateAndSyncMvu(bridge, nextState, {
              kind: 'return',
              token,
              pf: livePf,
              restoreFortunes: [{ name: eqName, origSuppress: origStr, prevPressure: savedPrevPressure }],
            });
            if (res.ok) bridge.notify?.('success', `已归还「${eqName}」，${label}保留 +${slot.enhanceLevel}。`);
            if (isAsyncTargetStillValid(rootEl, bridge, livePf, ctx, anchor)) rerender();
          } finally {
            if (btn.isConnected) btn.disabled = false;
          }
        }, null, livePf);
        return;
      }

      const ledger = nextState.secondmentLedger[eqName];
      const source = returnSource(bridge.getLingxiScope?.(), eqName, ledger);
      if (!source || ledger.slotId !== slotId) {
        bridge.notify?.('warning', '借运凭据缺失或已被外部改动，未解除压制。请核对原档。');
        return;
      }
      confirmLocal(bridge, '确认归还', `归还「${eqName}」，${label}保留 +${slot.enhanceLevel}。${last}`, async (token) => {
        btn.disabled = true;
        try {
          slot.fortuneName = '';
          delete nextState.secondmentLedger[eqName];
          const anchor = captureAsyncTargetAnchor(rootEl, bridge, livePf, ctx);
          const res = await commitStateAndSyncMvu(bridge, nextState, {
            kind: 'return',
            token,
            sources: [source],
            restoreFortunes: [{ name: eqName, origSuppress: ledger.origSuppress, prevPressure: ledger.prevPressure }],
          });
          if (res.ok) bridge.notify?.('success', `已归还「${eqName}」，${label}保留 +${slot.enhanceLevel}。`);
          if (isAsyncTargetStillValid(rootEl, bridge, livePf, ctx, anchor)) rerender();
        } finally {
          if (btn.isConnected) btn.disabled = false;
        }
      });
    });
  });

  rootEl.querySelectorAll('[data-tmzh-enhance]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.disabled) return;
      const livePf = resolveParallelFloorState(ctx, bridge, rootEl) || pf;
      const slotId = btn.dataset.tmzhEnhance;
      const liveStat = bridge.getStatData() || {};
      const current = hydrateStateFromParallelFloor(bridge.getWidgetState(), livePf, liveStat, bridge);
      const slot = current.slots[slotId];
      const live = computeZaohuaDerived(current, liveStat, bridge, [], livePf);
      const tier = slot && getSlotEnhanceTiers(live.isV571)[slot.enhanceLevel];
      if (!tier || !derivedSlotOpen(current, slotId)) return;
      const dcGap = live.heroRealm.isInfinite ? 0 : (tier.minHeroDc - live.heroRealm.dc);
      const gaps = [
        [tier.essenceCost - current.zaohuaEssence, '灵韵'],
        [dcGap, 'DC'],
        [tier.minStones - live.heroStones, '下品灵石当量'],
      ].filter(([n]) => n > 0);
      if (gaps.length) {
        bridge.notify?.('warning', '还差 ' + gaps.map(([n, u]) => n + ' ' + u).join('、'));
        return;
      }
      const label = SLOT_SPECS.find((x) => x.slotId === slotId)?.short || slotId;
      const msg = `消耗 ${tier.essenceCost} 灵韵，余 ${current.zaohuaEssence - tier.essenceCost}。境界 DC ${live.heroRealm.dcDisplay}，灵石 ${live.heroStones}，均已达标，灵石不扣除。`;
      confirmLocal(bridge, `${label} +${slot.enhanceLevel} → +${tier.nextLv}`, msg, async (token) => {
        btn.disabled = true;
        try {
          current.zaohuaEssence -= tier.essenceCost;
          slot.enhanceLevel = tier.nextLv;
          const anchor = captureAsyncTargetAnchor(rootEl, bridge, livePf, ctx);
          const res = await commitStateAndSyncMvu(bridge, current, { kind: 'enhance', token, pf: livePf });
          if (res.ok) bridge.notify?.('success', `${label}已温养至 +${tier.nextLv}，余 ${current.zaohuaEssence} 灵韵。`);
          if (isAsyncTargetStillValid(rootEl, bridge, livePf, ctx, anchor)) rerender();
        } finally {
          if (btn.isConnected) btn.disabled = false;
        }
      }, null, livePf);
    });
  });

  bindSwipeDivergenceBanner(rootEl, pf, bridge, panel, rerender, ctx);
  bindWhisper(rootEl, bridge, rerender, pf, derived, ctx);
  guardView(rootEl, bridge, rerender, pf);
}


function renderCharSideView(rootEl, bridge, state, derived, ctx = null, pf = null) {
  bumpRootRenderSeq(rootEl);
  if (rootEl && typeof rootEl === 'object') mountedRoots.add(rootEl);
  const activeMeta = derived.isCondensed ? derived.formInfo : DORMANT_FORM_META;
  const accentVars = `--tmzh-accent:${activeMeta.accent};--tmzh-accent-soft:${activeMeta.softBg};--tmzh-accent-border:${activeMeta.border};`;
  const panel = viewMemory(bridge, pf);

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
    pf?.lingxi?.floorScene?.line ||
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
    ${renderSwipeDivergenceBanner(pf, panel)}
    <div class="dyw-tmzh-card dyw-tmzh-hero">
      <div class="dyw-tmzh-hero-top">
        <div class="dyw-tmzh-emblem-box is-form-${formToneKey}">${renderFormEmblemSvg(derived.displayForm, 30)}</div>
        <div class="dyw-tmzh-hero-meta">
          <div class="dyw-tmzh-title-row">
            <span class="dyw-tmzh-name">灵汐 · ${escapeHtml(activeMeta.name)}</span>
            <span class="dyw-tmzh-form-tag is-form-${formToneKey}">本命器灵 · ${escapeHtml(activeMeta.honorific)}</span>
          </div>
          <div class="dyw-tmzh-epigraph">「${escapeHtml(activeMeta.epigraph)}」</div>
          <div class="dyw-tmzh-realm-line">${escapeHtml(derived.realmSync.notice + derived.lingxiRealm.realmText)} · 战力 ${escapeHtml(String(derived.combatPower))} · 双修 ×${derived.dualCultivationRate.toFixed(2)}</div>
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
    ${renderWhisper(state, bridge, true, pf, false)}
  </div>`;
  applyContainerWidthClasses(rootEl, ctx, bridge);
  rememberScroll(rootEl, panel);
  const rerenderChar = () => {
    const livePf = resolveParallelFloorState(ctx, bridge, rootEl);
    const liveStat = bridge.getStatData() || {};
    const next = hydrateStateFromParallelFloor(bridge.getWidgetState(), livePf, liveStat, bridge);
    renderCharSideView(rootEl, bridge, next, computeZaohuaDerived(next, liveStat, bridge, [], livePf), ctx, livePf);
  };
  bindSwipeDivergenceBanner(rootEl, pf, bridge, panel, rerenderChar, ctx);
  bindWhisper(rootEl, bridge, rerenderChar, pf, derived, ctx);
  guardView(rootEl, bridge, rerenderChar, pf);

  rootEl.querySelector('[data-tmzh-back-user]')?.addEventListener('click', () => {
    bridge.navigateToPeer?.({ side: 'user', widgetId: WIDGET_ID });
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
  border-color: color-mix(in srgb, var(--nyp-gold, #E2C285) 38%, transparent);
  background: linear-gradient(165deg, color-mix(in srgb, var(--nyp-bg1, #0f211e) 90%, transparent), color-mix(in srgb, var(--nyp-bg2, #071210) 94%, transparent));
  color: var(--nyp-ink, #E6F0EC);
  box-shadow: inset 0 1px 0 rgba(255, 243, 212, 0.08);
}
.dyw-tmzh-chip-btn {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 30px;
  padding: 4px 10px;
  border-radius: 7px;
  border: 1px solid color-mix(in srgb, var(--nyp-gold, #E2C285) 38%, transparent);
  background: linear-gradient(165deg, color-mix(in srgb, var(--nyp-bg1, #0f211e) 90%, transparent), color-mix(in srgb, var(--nyp-bg2, #071210) 94%, transparent));
  color: var(--nyp-ink, #E6F0EC);
  font-size: 12px;
  font-weight: 600;
  line-height: 1.25;
  white-space: normal;
  overflow-wrap: anywhere;
  text-align: center;
  cursor: pointer;
  touch-action: manipulation;
  box-shadow: inset 0 1px 0 rgba(255, 243, 212, 0.08);
  transition: border-color 150ms ease-out, color 150ms ease-out, background 150ms ease-out, box-shadow 150ms ease-out;
}
.dyw-tmzh-chip-btn:hover {
  border-color: color-mix(in srgb, var(--nyp-gold, #E2C285) 70%, transparent);
  color: #FFF7E2;
}
.dyw-tmzh-chip-btn.is-active {
  border-color: var(--nyp-gold, #E2C285);
  background: linear-gradient(165deg, color-mix(in srgb, var(--nyp-accent, #E2C285) 28%, var(--nyp-bg1, #122823)), color-mix(in srgb, var(--nyp-bg2, #081513) 94%, transparent));
  color: #FFF7E2 !important;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.92);
  box-shadow: 0 0 10px color-mix(in srgb, var(--nyp-gold, #E2C285) 26%, transparent), inset 0 1px 0 rgba(255, 247, 226, 0.24);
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
  white-space: normal;
  overflow-wrap: anywhere;
  min-width: 0;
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
.dyw-tmzh-sync-banner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid color-mix(in srgb, var(--nyp-jade, #7fd1c7) 48%, transparent);
  background: color-mix(in srgb, var(--nyp-bg1, #132824) 92%, transparent);
  color: var(--nyp-ink, #E6F4F0);
  font-size: 12px;
  line-height: 1.45;
  min-width: 0;
}
.dyw-tmzh-sync-text {
  flex: 1 1 180px;
  min-width: 0;
  word-break: break-word;
}
.dyw-tmzh-sync-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
}

.dyw-tmzh-home-grid {
  display: grid;
  grid-template-columns: minmax(248px, 308px) minmax(0, 1fr);
  align-items: stretch;
  gap: 12px;
  width: 100%;
  min-width: 0;
  min-height: 510px;
}

.dyw-tmzh-companion-card {
  position: relative;
  border-radius: 10px;
  overflow: hidden;
  background: var(--nyp-bg2, #091312);
  border: 1px solid color-mix(in srgb, var(--nyp-gold, #E2C285) 36%, transparent);
  min-height: 510px;
  height: 100%;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  min-width: 0;
}
.dyw-tmzh-art-img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center 14%;
  z-index: 1;
  transition: opacity 0.25s ease, filter 0.25s ease;
}
.dyw-tmzh-companion-card.is-act-zero .dyw-tmzh-art-img {
  opacity: 0.34;
  filter: saturate(0.45) brightness(0.84);
}
.dyw-tmzh-art-grad {
  position: absolute;
  inset: 0;
  background: linear-gradient(180deg, rgba(7, 13, 13, 0.62) 0%, rgba(7, 13, 13, 0.16) 36%, rgba(7, 13, 13, 0.86) 68%, rgba(6, 11, 11, 0.97) 100%);
  z-index: 2;
}
.dyw-tmzh-companion-top,
.dyw-tmzh-companion-bottom {
  position: relative;
  z-index: 4;
  padding: 10px 11px;
  min-width: 0;
}
.dyw-tmzh-companion-top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.dyw-tmzh-form-pills {
  display: inline-flex;
  flex-wrap: nowrap;
  align-items: center;
  width: fit-content;
  max-width: calc(100% - 8px);
  gap: 3px;
  padding: 2px;
  border-radius: 10px;
  background: rgba(7, 14, 13, 0.88);
  border: 1px solid var(--nyp-border, rgba(226, 194, 133, 0.34));
  overflow: hidden;
}
.dyw-tmzh-form-pill {
  appearance: none;
  padding: 3px 7px;
  border-radius: 7px;
  border: none;
  background: transparent;
  color: var(--nyp-ink-2, #B7C8C4);
  font-size: 12px;
  line-height: 1.25;
  cursor: pointer;
  white-space: nowrap;
  flex: 0 0 auto;
}
.dyw-tmzh-pill-short {
  display: none;
}
.dyw-tmzh.is-compact-pills .dyw-tmzh-pill-full {
  display: none;
}
.dyw-tmzh.is-compact-pills .dyw-tmzh-pill-short {
  display: inline;
}
.dyw-tmzh-form-pill.is-active {
  background: color-mix(in srgb, var(--tmzh-accent, #E2C285) 32%, transparent);
  color: #FFF7E2 !important;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.9);
  font-weight: 700;
}
.dyw-tmzh-form-pill:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.dyw-tmzh-act-badge {
  padding: 2px 9px;
  border-radius: 999px;
  background: rgba(9, 19, 17, 0.9);
  border: 1px solid var(--nyp-gold, #E2C285);
  color: var(--nyp-gold, #F6E3B4);
  font-size: 12px;
  font-weight: 700;
  white-space: nowrap;
}
.dyw-tmzh-companion-bottom {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.dyw-tmzh-companion-head {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.dyw-tmzh-speech-bubble {
  padding: 8px 10px;
  border-radius: 8px;
  background: rgba(9, 20, 18, 0.92);
  border: 1px solid color-mix(in srgb, var(--tmzh-accent, #7FD1C7) 40%, transparent);
  font-size: 12px;
  line-height: 1.5;
  color: var(--nyp-ink, #EEF2EC);
  word-break: break-word;
  overflow-wrap: anywhere;
}
.dyw-tmzh-speech-tag {
  font-weight: 700;
  color: var(--nyp-gold, #F6E3B4);
  margin-right: 4px;
}
.dyw-tmzh-whisper-inline {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}
.dyw-tmzh-whisper-input-wrap {
  display: flex;
  min-width: 0;
  width: 100%;
}
.dyw-tmzh-whisper-btns {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
}
.dyw-tmzh-whisper-btns .dyw-tmzh-btn {
  flex: 1 1 92px;
  min-width: 0;
}
.dyw-tmzh-queued-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 6px 8px;
  border-radius: 7px;
  border: 1px solid color-mix(in srgb, var(--nyp-gold, #E2C285) 42%, transparent);
  background: rgba(12, 26, 23, 0.9);
  font-size: 12px;
  color: var(--nyp-gold, #F6E3B4);
  min-width: 0;
}
.dyw-tmzh-queued-text {
  flex: 1 1 120px;
  min-width: 0;
  word-break: break-word;
}
.dyw-tmzh-whisper-pair {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.dyw-tmzh-main-col {
  display: flex;
  flex-direction: column;
  gap: 9px;
  min-width: 0;
  min-height: 0;
  height: 100%;
  padding: 9px;
  border-radius: 10px;
  border: 1px solid color-mix(in srgb, var(--nyp-gold, #E2C285) 36%, transparent);
  background: linear-gradient(165deg, color-mix(in srgb, var(--nyp-bg1, #0b1816) 86%, transparent), color-mix(in srgb, var(--nyp-bg2, #07100f) 94%, transparent));
  overflow: hidden;
}
.dyw-tmzh-fate-plaque-wrap {
  display: flex;
  flex-wrap: wrap;
  align-items: stretch;
  gap: 8px;
  width: 100%;
  min-width: 0;
}
.dyw-tmzh-hex-plaque {
  position: relative;
  appearance: none;
  flex: 1 1 200px;
  width: 100%;
  min-width: 0;
  min-height: 54px;
  padding: 10px 18px;
  border: 1px solid color-mix(in srgb, var(--nyp-gold, #E2C285) 54%, transparent);
  border-radius: 10px;
  background: linear-gradient(160deg, color-mix(in srgb, var(--nyp-bg1, #102420) 94%, transparent), color-mix(in srgb, var(--nyp-bg2, #071210) 96%, transparent));
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  gap: 3px;
  cursor: pointer;
  overflow: hidden;
  touch-action: manipulation;
  transition: filter 150ms ease-out, border-color 150ms ease-out;
}
.dyw-tmzh-hex-plaque::before {
  content: "";
  position: absolute;
  inset: 0;
  background: var(--nyp-img-fate-btn) center / 100% 100% no-repeat;
  opacity: 0.92;
  z-index: 0;
}
.dyw-tmzh-hex-plaque:hover:not(:disabled) {
  filter: brightness(1.08);
  border-color: var(--nyp-gold, #F6E3B4);
}
.dyw-tmzh-hex-plaque:disabled {
  opacity: 0.56;
  cursor: not-allowed;
}
.dyw-tmzh-hex-plaque > * {
  position: relative;
  z-index: 1;
}
.dyw-tmzh-hex-title {
  font-family: "Noto Serif SC", "Songti SC", serif;
  font-size: 14.5px;
  font-weight: 700;
  color: #FFF4D4;
  letter-spacing: 0.04em;
  text-shadow: 0 2px 5px rgba(0, 0, 0, 0.9);
  word-break: break-word;
}
.dyw-tmzh-hex-sub {
  font-size: 12px;
  color: var(--nyp-ink-2, #C9D8D4);
  line-height: 1.35;
  word-break: break-word;
}
.dyw-tmzh-seal-shortcut {
  flex: 0 0 auto;
  align-self: center;
}

.dyw-tmzh-subtabs {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  width: 100%;
  min-width: 0;
}
.dyw-tmzh-ztab-btn {
  position: relative;
  appearance: none;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: center;
  gap: 2px;
  padding: 8px 10px;
  border-radius: 9px;
  border: 1px solid color-mix(in srgb, var(--nyp-gold, #E2C285) 38%, transparent);
  background: linear-gradient(165deg, color-mix(in srgb, var(--nyp-bg1, #0f211e) 90%, transparent), color-mix(in srgb, var(--nyp-bg2, #071210) 94%, transparent));
  color: var(--nyp-ink, #E6F0EC);
  text-align: left;
  cursor: pointer;
  min-width: 0;
  overflow: hidden;
  box-shadow: inset 0 1px 0 rgba(255, 243, 212, 0.1);
  transition: border-color 150ms ease-out, box-shadow 150ms ease-out, filter 150ms ease-out;
}
.dyw-tmzh-ztab-btn::before {
  content: "";
  position: absolute;
  inset: 0;
  background: var(--nyp-img-daobody) center / 100% 100% no-repeat;
  opacity: 0.42;
  z-index: 0;
  pointer-events: none;
}
.dyw-tmzh-ztab-btn > * {
  position: relative;
  z-index: 1;
}
.dyw-tmzh-ztab-btn:hover {
  border-color: color-mix(in srgb, var(--nyp-gold, #E2C285) 72%, transparent);
  filter: brightness(1.06);
}
.dyw-tmzh-ztab-btn.is-active {
  border-color: var(--nyp-gold, #E2C285);
  background: linear-gradient(160deg, color-mix(in srgb, var(--nyp-accent, #E2C285) 28%, var(--nyp-bg1, #122823)), color-mix(in srgb, var(--nyp-bg2, #071311) 94%, transparent));
  color: #FFF7E2 !important;
  box-shadow: 0 0 12px color-mix(in srgb, var(--nyp-gold, #E2C285) 26%, transparent), inset 0 1px 0 rgba(255, 247, 226, 0.28);
}
.dyw-tmzh-ztab-btn.is-active::before {
  opacity: 0.68;
}
.dyw-tmzh-ztab-title {
  font-family: "Noto Serif SC", "Songti SC", serif;
  font-size: 13px;
  font-weight: 700;
  color: inherit;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.9);
  word-break: break-word;
}
.dyw-tmzh-ztab-btn.is-active .dyw-tmzh-ztab-title {
  color: #FFF7E2 !important;
}
.dyw-tmzh-ztab-sub {
  font-size: 12px;
  color: var(--nyp-ink-2, #B9CCC7);
  word-break: break-word;
  overflow-wrap: anywhere;
}
.dyw-tmzh-ztab-btn.is-active .dyw-tmzh-ztab-sub {
  color: #F4E6C6 !important;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.85);
}

.dyw-tmzh-zpanel {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  min-width: 0;
  min-height: 0;
  padding-top: 8px;
  overflow-y: auto;
  overflow-x: hidden;
}
.dyw-tmzh,
.dyw-tmzh *,
.dyw-tmzh-modal-body,
.dyw-tmzh-modal-body * {
  scrollbar-width: auto;
}
.dyw-tmzh::-webkit-scrollbar,
.dyw-tmzh *::-webkit-scrollbar,
.dyw-tmzh-modal-body::-webkit-scrollbar,
.dyw-tmzh-modal-body *::-webkit-scrollbar {
  width: 12px;
  height: 12px;
  background: transparent;
}
.dyw-tmzh::-webkit-scrollbar-track,
.dyw-tmzh *::-webkit-scrollbar-track,
.dyw-tmzh-modal-body::-webkit-scrollbar-track,
.dyw-tmzh-modal-body *::-webkit-scrollbar-track {
  background: rgba(8, 18, 16, 0.72);
  border: 1px solid rgba(214, 186, 128, 0.28);
  border-radius: 999px;
  margin: 2px 0;
}
.dyw-tmzh::-webkit-scrollbar-thumb,
.dyw-tmzh *::-webkit-scrollbar-thumb,
.dyw-tmzh-modal-body::-webkit-scrollbar-thumb,
.dyw-tmzh-modal-body *::-webkit-scrollbar-thumb {
  background: linear-gradient(180deg, #e8cb8e 0%, #c69f59 100%);
  border-radius: 999px;
  border: 2px solid transparent;
  background-clip: content-box;
  min-height: 28px;
}
.dyw-tmzh::-webkit-scrollbar-thumb:hover,
.dyw-tmzh *::-webkit-scrollbar-thumb:hover,
.dyw-tmzh-modal-body::-webkit-scrollbar-thumb:hover,
.dyw-tmzh-modal-body *::-webkit-scrollbar-thumb:hover {
  background: linear-gradient(180deg, #f5deb0 0%, #d9b26a 100%);
  border: 2px solid transparent;
  background-clip: content-box;
}
.dyw-tmzh::-webkit-scrollbar-button:single-button:vertical:decrement,
.dyw-tmzh *::-webkit-scrollbar-button:single-button:vertical:decrement,
.dyw-tmzh-modal-body::-webkit-scrollbar-button:single-button:vertical:decrement,
.dyw-tmzh-modal-body *::-webkit-scrollbar-button:single-button:vertical:decrement {
  display: block;
  height: 12px;
  width: 12px;
  background-color: transparent;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12'%3E%3Cpath d='M6 2.2 L10.6 9.5 H1.4 Z' fill='%23c8ad75'/%3E%3C/svg%3E");
  background-repeat: no-repeat;
  background-position: center;
  background-size: 9px 7px;
}
.dyw-tmzh::-webkit-scrollbar-button:single-button:vertical:increment,
.dyw-tmzh *::-webkit-scrollbar-button:single-button:vertical:increment,
.dyw-tmzh-modal-body::-webkit-scrollbar-button:single-button:vertical:increment,
.dyw-tmzh-modal-body *::-webkit-scrollbar-button:single-button:vertical:increment {
  display: block;
  height: 12px;
  width: 12px;
  background-color: transparent;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12'%3E%3Cpath d='M1.4 2.5 H10.6 L6 9.8 Z' fill='%23c8ad75'/%3E%3C/svg%3E");
  background-repeat: no-repeat;
  background-position: center;
  background-size: 9px 7px;
}
.dyw-tmzh::-webkit-scrollbar-corner,
.dyw-tmzh *::-webkit-scrollbar-corner,
.dyw-tmzh-modal-body::-webkit-scrollbar-corner,
.dyw-tmzh-modal-body *::-webkit-scrollbar-corner {
  background: transparent;
}
.dyw-tmzh-zpanel[hidden] {
  display: none;
}
.dyw-tmzh-yujian-box {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding-top: 6px;
  border-top: 1px solid color-mix(in srgb, var(--nyp-gold, #E2C285) 20%, transparent);
  min-width: 0;
}
.dyw-tmzh-yujian-hint {
  font-size: 12px;
  line-height: 1.45;
  color: var(--nyp-muted, #9EB5B0);
  word-break: break-word;
  overflow-wrap: anywhere;
}
.dyw-tmzh-zpanel-body,
.dyw-tmzh-zpanel-foot {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}
.dyw-tmzh-slot-weight {
  font-size: 12px;
  font-weight: 500;
  color: var(--nyp-muted, #9EB5B0);
}
.dyw-tmzh-acts-strip {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
  min-width: 0;
}
.dyw-tmzh-act-step {
  padding: 6px 8px;
  border-radius: 7px;
  border: 1px solid color-mix(in srgb, var(--nyp-accent, #E2C285) 22%, transparent);
  background: color-mix(in srgb, var(--nyp-bg2, #081210) 80%, transparent);
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 12px;
  color: var(--nyp-muted, #9EB5B0);
  min-width: 0;
}
.dyw-tmzh-act-step.is-reached {
  border-color: color-mix(in srgb, var(--nyp-accent, #E2C285) 45%, transparent);
  color: var(--nyp-ink, #EEF2EC);
}
.dyw-tmzh-act-step.is-current {
  border-color: var(--nyp-gold, #E2C285);
  background: color-mix(in srgb, var(--nyp-accent, #E2C285) 16%, var(--nyp-bg1, #0c1d1a));
  color: var(--nyp-gold, #F6E3B4);
  font-weight: 700;
}
.dyw-tmzh-act-num,
.dyw-tmzh-act-name {
  font-size: 12px;
  word-break: break-word;
}
.dyw-tmzh-foot-ops {
  justify-content: flex-start;
}

.dyw-tmzh.is-compact-right .dyw-tmzh-slot-grid {
  grid-template-columns: minmax(0, 1fr);
  gap: 6px;
}
.dyw-tmzh.is-compact-right .dyw-tmzh-portraits-strip {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 5px;
}
.is-desktop-mode .dyw-tmzh {
  gap: 10px;
}
.is-desktop-mode .dyw-tmzh-slot-grid {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 9px;
}

/* 手机窄屏及 <=520px 窄容器（239/255/293/320px 安全底线）：零 backdrop-filter / 字号 >=12px / 单栏防溢出 */
.is-mobile-mode .dyw-tmzh,
.is-mobile-mode .dyw-tmzh *,
.nyp-widget-submodal-mask.is-mobile-mode,
.nyp-widget-submodal-mask.is-mobile-mode * {
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
}
.is-mobile-mode .dyw-tmzh,
.dyw-tmzh.is-narrow-container,
.nyp-widget-submodal-mask.is-mobile-mode .dyw-tmzh-modal-body {
  gap: 8px;
  font-size: 12px;
}
.is-mobile-mode .dyw-tmzh-home-grid,
.dyw-tmzh.is-narrow-container .dyw-tmzh-home-grid {
  grid-template-columns: minmax(0, 1fr);
  min-height: 0;
  gap: 9px;
}
.is-mobile-mode .dyw-tmzh-companion-card,
.dyw-tmzh.is-narrow-container .dyw-tmzh-companion-card {
  min-height: 260px;
  height: auto;
}
.is-mobile-mode .dyw-tmzh-main-col,
.dyw-tmzh.is-narrow-container .dyw-tmzh-main-col {
  height: auto;
}
.is-mobile-mode .dyw-tmzh-hex-plaque,
.dyw-tmzh.is-narrow-container .dyw-tmzh-hex-plaque {
  padding: 9px 12px;
}
.is-mobile-mode .dyw-tmzh-hex-title,
.dyw-tmzh.is-narrow-container .dyw-tmzh-hex-title {
  font-size: 13px;
}
.dyw-tmzh.is-ultra-narrow .dyw-tmzh-subtabs,
.dyw-tmzh.is-ultra-narrow .dyw-tmzh-slot-grid,
.dyw-tmzh.is-ultra-narrow .dyw-tmzh-weights-bar {
  grid-template-columns: minmax(0, 1fr);
  gap: 6px;
}
.dyw-tmzh.is-ultra-narrow .dyw-tmzh-main-col {
  padding: 6px;
}
.dyw-tmzh.is-ultra-narrow .dyw-tmzh-acts-strip {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 5px;
}
.dyw-tmzh.is-ultra-narrow .dyw-tmzh-portraits-strip {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 5px;
}
.is-mobile-mode .dyw-tmzh-card,
.dyw-tmzh.is-narrow-container .dyw-tmzh-card {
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
.is-mobile-mode .dyw-tmzh-slot,
.dyw-tmzh.is-narrow-container .dyw-tmzh-slot {
  padding: 7px;
  gap: 4px;
}
.is-mobile-mode .dyw-tmzh-btn,
.dyw-tmzh.is-narrow-container .dyw-tmzh-btn,
.nyp-widget-submodal-mask.is-mobile-mode .dyw-tmzh-btn {
  padding: 4px 8px;
  height: auto;
  min-height: 32px;
  font-size: 12px;
  white-space: normal;
  overflow-wrap: anywhere;
  text-align: center;
}
.is-mobile-mode .dyw-tmzh-btn-primary,
.dyw-tmzh.is-narrow-container .dyw-tmzh-btn-primary,
.nyp-widget-submodal-mask.is-mobile-mode .dyw-tmzh-btn-primary {
  padding: 4px 11px;
  height: auto;
  min-height: 32px;
  max-height: none;
}
.is-mobile-mode .dyw-tmzh-plaque-ops,
.dyw-tmzh.is-narrow-container .dyw-tmzh-plaque-ops {
  justify-content: flex-end;
}
.is-mobile-mode .dyw-tmzh-slot-btns .dyw-tmzh-btn {
  padding: 0 6px;
  height: 32px;
  min-height: 32px;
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
    const pf = resolveParallelFloorState(ctx, bridge);
    const statData = bridge.getStatData() || {};
    const state = hydrateStateFromParallelFloor(bridge.getWidgetState(), pf, statData, bridge);
    const derived = computeZaohuaDerived(state, statData, bridge, [], pf);
    if (ctx?.side === 'char' || bridge.side === 'char') {
      return derived.isCondensed ? derived.formInfo.short : null;
    }
    const fateState = resolveFateState(ctx, bridge);
    const pendingSealsCount = Array.isArray(fateState?.pendingSeals) ? fateState.pendingSeals.length : 0;
    const availDraws = Math.max(0, Number(fateState?.availableBreakthroughDraws || 0));
    if (pendingSealsCount > 0) return `心印${pendingSealsCount}`;
    if (availDraws > 0) return `待抽${availDraws}`;
    return derived.isCondensed ? `${derived.activeSlots.length}运` : '未凝';
  },

  getLingxiMeta(bridge) {
    const pf = resolveParallelFloorState(null, bridge);
    const statData = bridge?.getStatData?.() || {};
    const state = hydrateStateFromParallelFloor(bridge?.getWidgetState?.(), pf, statData, bridge);
    const derived = computeZaohuaDerived(state, statData, bridge, [], pf);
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
      bond: derived.displayBond,
      bondTier: derived.bondTierTitle,
      moodLine: pf?.lingxi?.floorScene?.line || state.moodLine || '',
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
      const pf = resolveParallelFloorState(ctx, bridge, rootEl);
      const statData = bridge.getStatData() || {};
      const state = hydrateStateFromParallelFloor(bridge.getWidgetState(), pf, statData, bridge);
      const derived = computeZaohuaDerived(state, statData, bridge, [], pf);
      const effectiveSide = ctx?.side || bridge.side || 'user';
      if (effectiveSide === 'char') {
        renderCharSideView(rootEl, bridge, state, derived, ctx, pf);
      } else {
        renderUserSideView(rootEl, bridge, state, derived, render, ctx, pf);
      }
    };
    render();
    ensureResizeObserver(rootEl, ctx, bridge);
    return () => {
      if (rootEl && typeof rootEl === 'object') mountedRoots.delete(rootEl);
      bumpRootRenderSeq(rootEl);
      scrollBindings.get(rootEl)?.();
      resizeBindings.get(rootEl)?.disconnect?.();
      rootEl.innerHTML = '';
    };
  },

  update(rootEl, bridge, ctx) {
    const pf = resolveParallelFloorState(ctx, bridge, rootEl);
    const scopeKey = bridge.getLingxiScope?.()?.key || pf?.chatId || '';
    if (
      isInputFocusedInside(rootEl) &&
      !safetyMessage(bridge, undefined, pf) &&
      rootEl.querySelector('[data-tmzh-whisper]')?.dataset.viewKey === scopeKey
    ) {
      return;
    }
    const statData = bridge.getStatData() || {};
    const state = hydrateStateFromParallelFloor(bridge.getWidgetState(), pf, statData, bridge);
    const derived = computeZaohuaDerived(state, statData, bridge, [], pf);
    const effectiveSide = ctx?.side || bridge.side || 'user';
    if (effectiveSide === 'char') {
      renderCharSideView(rootEl, bridge, state, derived, ctx, pf);
    } else {
      renderUserSideView(rootEl, bridge, state, derived, () => this.update(rootEl, bridge, ctx), ctx, pf);
    }
    ensureResizeObserver(rootEl, ctx, bridge);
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
      const pf = resolveParallelFloorState(null, bridge);
      const statData = bridge.getStatData() || {};
      const state = hydrateStateFromParallelFloor(bridge.getWidgetState(), pf, statData, bridge);
      const derived = computeZaohuaDerived(state, statData, bridge, [], pf);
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
        `阶段:第${derived.derivedAct}幕(${derived.isCondensed ? `已凝躯·${derived.lingxiRealm.realmText}` : '识海器灵态'})｜灵韵:${state.zaohuaEssence}｜羁绊:${derived.displayBond}(${derived.bondTierTitle})｜阵眼:${slotSummary}｜双修×${derived.dualCultivationRate.toFixed(2)}`,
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
      const pf = resolveParallelFloorState(null, bridge);
      const statData = bridge.getStatData() || {};
      const state = hydrateStateFromParallelFloor(bridge.getWidgetState(), pf, statData, bridge);
      const derived = computeZaohuaDerived(state, statData, bridge, [], pf);
      if (!derived.isCondensed && Object.keys(state.secondmentLedger).length === 0) {
        return;
      }
      if (safetyMessage(bridge, undefined, pf)) return;
      await commitStateAndSyncMvu(bridge, state, { kind: 'sync', pf });
    },
  },
};
