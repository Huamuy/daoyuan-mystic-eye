/**
 * 《道渊 5.5》核心气运二级菜单插件：真·诸天聊天群（User 端标准单文件 ES Module）
 *
 * 特性：
 *  - 零外部 npm/TS 依赖，纯浏览器原生 ES6+ `export default { ... }`，可直接拖入 daoyuan-qiyun 挂载仓
 *  - 视觉 1:1 还原松烟玄玉 × 朱砂织金美学（宣纸气泡、瑶池红包、玄天剑胎鉴宝灵卡、双端频道栏、仅记缓冲拨杆）
 *  - 窄栏 380px 紧凑自适应（零横向溢出）+ 顶栏「⤢ 大屏」自包含宽屏模态（防 openSubModal 单槽位互顶）
 *  - 严守 stat_data 封闭契约：群聊与积分存组件私有状态，真实资产收支走 mutateStatData 且支持一次性幂等回滚
 *  - v1.0.5 实机全链路加固：实机酒馆零演示污染短路、顶栏双模通道联动与待办纯净直发、180s 长思考链等待+随时取消、异构/JSON Patch 侧车与全品类动态悬赏/晒宝入账、${chatId}::${floor} 实时锚定回滚、布尔 isMobile 安全兜底与空态熄灯角标
 *  - v1.0.6 MVU & Zod v4 & 基座「重新处理变量」全协同：缓存跨域安全探测、双通道零重扣同步（bridge.mutateStatData + Mvu 有效楼层保留 VWD/schema/chat同步）、额外模型解析写锁、ended_for_zod 内存原地原子合入 + 精确楼层重试核验、主楼层侧车 ingestedMainSwipes 幂等防重刷
 */
let _lastProbedParent = null;
let _parentCrossOriginBlocked = false;

const getAccessibleParentWindow = () => {
  const g = typeof globalThis !== 'undefined' ? globalThis : null;
  if (!g) return null;
  let p = null;
  try {
    p = g.parent && g.parent !== g ? g.parent : null;
  } catch (err) {
    if (err?.name === 'SecurityError') {
      _parentCrossOriginBlocked = true;
      return null;
    }
    console.warn('[xiuzhen-chat-group] parent reference lookup failed:', err);
    return null;
  }
  if (!p) return null;
  if (_parentCrossOriginBlocked && _lastProbedParent === p) return null;
  try {
    void p.SillyTavern;
    _lastProbedParent = p;
    _parentCrossOriginBlocked = false;
    return p;
  } catch (err) {
    _lastProbedParent = p;
    if (err?.name === 'SecurityError') {
      _parentCrossOriginBlocked = true;
      return null;
    }
    console.warn('[xiuzhen-chat-group] parent window probe failed:', err);
    return null;
  }
};

const resolveHostRuntime = () => {
  const g = typeof globalThis !== 'undefined' ? globalThis : null;
  const p = getAccessibleParentWindow();
  let stCtx = null;
  let hostWin = g;
  try {
    if (typeof g?.SillyTavern?.getContext === 'function') {
      stCtx = g.SillyTavern.getContext();
      hostWin = g;
    } else if (typeof p?.SillyTavern?.getContext === 'function') {
      stCtx = p.SillyTavern.getContext();
      hostWin = p;
    }
  } catch (err) {
    if (err?.name !== 'SecurityError') {
      console.warn('[xiuzhen-chat-group] SillyTavern context lookup failed:', err);
    }
  }
  let mvu = null;
  let th = null;
  try {
    mvu = g?.Mvu || p?.Mvu || null;
    th = g?.TavernHelper || p?.TavernHelper || null;
  } catch (err) {
    if (err?.name !== 'SecurityError') {
      console.warn('[xiuzhen-chat-group] MVU/TavernHelper lookup failed:', err);
    }
  }
  return { stCtx, mvu, th, hostWin };
};

const isRealSillyTavernHost = () => Boolean(resolveHostRuntime().stCtx);

const isVwdTuple = (v) => Array.isArray(v) && v.length === 2 && typeof v[1] === 'string';

const unwrapMvuVal = (v) => (isVwdTuple(v) ? v[0] : v);

const setMvuPreservingTuple = (targetObj, key, nextValue) => {
  if (!targetObj || typeof targetObj !== 'object') return;
  const cur = targetObj[key];
  if (isVwdTuple(cur)) {
    targetObj[key] = [nextValue, cur[1]];
  } else {
    targetObj[key] = nextValue;
  }
};

const clonePlainData = (obj) => {
  if (obj === null || obj === undefined || typeof obj !== 'object') return obj;
  try {
    return JSON.parse(JSON.stringify(obj));
  } catch (err) {
    console.warn('[xiuzhen-chat-group] clonePlainData fallback:', err);
    return obj;
  }
};

const getStatHeroObject = (stat, createIfMissing = false) => {
  if (!stat || typeof stat !== 'object') return null;
  let hero = unwrapMvuVal(stat.主角);
  if (!hero || typeof hero !== 'object') {
    if (!createIfMissing) return null;
    hero = {};
    setMvuPreservingTuple(stat, '主角', hero);
  }
  return hero;
};

const getStatSectionObject = (stat, sectionKey, createIfMissing = false) => {
  const hero = getStatHeroObject(stat, createIfMissing);
  if (!hero) return null;
  let sec = unwrapMvuVal(hero[sectionKey]);
  if (!sec || typeof sec !== 'object') {
    if (!createIfMissing) return null;
    sec = {};
    setMvuPreservingTuple(hero, sectionKey, sec);
  }
  return sec;
};

const STONE_TIERS = ['下品灵石', '中品灵石', '上品灵石', '极品灵石', '仙灵石'];

const normalizeStoneKey = (key) => {
  const clean = String(key ?? '').trim();
  if (clean === '仙石') return '仙灵石';
  return STONE_TIERS.includes(clean) ? clean : '';
};

const hasHeroWallet = (stat) => {
  const hero = getStatHeroObject(stat, false);
  return Boolean(hero && Object.hasOwn(hero, '灵石'));
};

const getHeroWalletObject = (stat) => {
  if (!hasHeroWallet(stat)) return null;
  const hero = getStatHeroObject(stat, false);
  const wallet = unwrapMvuVal(hero?.灵石);
  return wallet && typeof wallet === 'object' && !Array.isArray(wallet) ? wallet : null;
};

const isWalletStoneKey = (stat, key) => Boolean(normalizeStoneKey(key) && hasHeroWallet(stat));

const readWalletStoneQty = (stat, key) => {
  const canon = normalizeStoneKey(key);
  if (!canon) return null;
  const wallet = getHeroWalletObject(stat);
  if (!wallet) return null;
  const raw = wallet[canon];
  if (raw === undefined) return 0;
  const val = unwrapMvuVal(raw);
  return typeof val === 'number' && Number.isSafeInteger(val) && val >= 0 ? val : null;
};

const writeWalletStoneQty = (stat, key, nextQty) => {
  const canon = normalizeStoneKey(key);
  if (!canon || readWalletStoneQty(stat, canon) === null || !Number.isSafeInteger(nextQty) || nextQty < 0) {
    throw new Error('灵石账户异常或余额不足，已暂停写入');
  }
  const wallet = getHeroWalletObject(stat);
  setMvuPreservingTuple(wallet, canon, nextQty);
  return nextQty;
};

const resolveLegacyBagStoneKey = (bag, key) => {
  const clean = String(key ?? '').trim();
  const canon = normalizeStoneKey(clean);
  if (!canon || canon !== '仙灵石') return clean;
  if (bag && typeof bag === 'object' && !Array.isArray(bag)) {
    if (Object.hasOwn(bag, clean)) return clean;
    if (Object.hasOwn(bag, '仙灵石')) return '仙灵石';
    if (Object.hasOwn(bag, '仙石')) return '仙石';
  }
  return clean === '仙石' ? '仙石' : '仙灵石';
};

const getStatBagObject = (stat, createIfMissing = false) =>
  getStatSectionObject(stat, '储物袋', createIfMissing);

const readBagItemQty = (stat, key) => {
  const bag = getStatBagObject(stat, false);
  if (!bag || !key) return 0;
  const item = unwrapMvuVal(bag[key]);
  const qty = Number(unwrapMvuVal(item?.数量));
  return Number.isFinite(qty) && qty > 0 ? Math.floor(qty) : 0;
};

const readAssetQty = (stat, key) => {
  if (!stat || !key) return 0;
  if (isWalletStoneKey(stat, key)) {
    const bal = readWalletStoneQty(stat, key);
    return bal === null ? 0 : bal;
  }
  if (normalizeStoneKey(key) === '仙灵石') {
    return readBagItemQty(stat, resolveLegacyBagStoneKey(getStatBagObject(stat, false), key));
  }
  return readBagItemQty(stat, key);
};

const isAssetWalletCorrupt = (stat, key) => isWalletStoneKey(stat, key) && readWalletStoneQty(stat, key) === null;

const readBagItemDesc = (stat, key) => {
  const bag = getStatBagObject(stat, false);
  if (!bag || !key) return '';
  const targetKey = resolveLegacyBagStoneKey(bag, key);
  const item = unwrapMvuVal(bag[targetKey]);
  return String(unwrapMvuVal(item?.描述) || '');
};

const writeAssetQty = (stat, key, nextQty, fallbackDesc = '') => {
  if (!stat || !key) return 0;
  const cleanQty = Math.trunc(Number(nextQty));
  if (!Number.isSafeInteger(cleanQty) || cleanQty < 0) {
    throw new Error(`资产「${key}」余额不足，禁止写入负值`);
  }
  if (isWalletStoneKey(stat, key)) {
    return writeWalletStoneQty(stat, key, cleanQty);
  }
  const bag = getStatBagObject(stat, cleanQty > 0);
  const targetKey = resolveLegacyBagStoneKey(bag, key);
  return writeBagItemQty(stat, targetKey, cleanQty, fallbackDesc);
};

const syncMvuDisplayHeroWallet = (mvuBucket) => {
  if (!mvuBucket || typeof mvuBucket !== 'object') return;
  const statHero = unwrapMvuVal(mvuBucket?.stat_data?.主角);
  const displayHero = unwrapMvuVal(mvuBucket?.display_data?.主角);
  if (!statHero || !displayHero || typeof statHero !== 'object' || typeof displayHero !== 'object') return;
  if (statHero.灵石 !== undefined) {
    const statWallet = unwrapMvuVal(statHero.灵石);
    setMvuPreservingTuple(displayHero, '灵石', clonePlainData(statWallet));
  }
};

const writeBagItemQty = (stat, key, nextQty, fallbackDesc = '') => {
  if (!stat || !key) return 0;
  const bag = getStatBagObject(stat, true);
  if (!bag) return 0;
  const cleanQty = Math.floor(Number(nextQty || 0));
  if (!Number.isFinite(cleanQty) || cleanQty <= 0) {
    delete bag[key];
    return 0;
  }
  const existingRaw = bag[key];
  const existingObj = unwrapMvuVal(existingRaw);
  if (existingObj && typeof existingObj === 'object') {
    setMvuPreservingTuple(existingObj, '数量', cleanQty);
    if (existingObj.描述 === undefined && fallbackDesc) {
      existingObj.描述 = fallbackDesc;
    }
  } else {
    bag[key] = {
      描述: fallbackDesc || key,
      数量: cleanQty,
    };
  }
  return cleanQty;
};

const sanitizeStatDataForZod = (statData) => {
  if (!statData || typeof statData !== 'object') return statData;
  const hero = getStatHeroObject(statData, false);
  if (!hero) return statData;
  const bag = getStatBagObject(statData, false);
  if (bag && typeof bag === 'object') {
    for (const [k, rawItem] of Object.entries(bag)) {
      if (!k || k.startsWith('$')) continue;
      const item = unwrapMvuVal(rawItem);
      const qty = Number(unwrapMvuVal(item?.数量));
      if (!Number.isFinite(qty) || qty <= 0) {
        delete bag[k];
      } else if (item && typeof item === 'object' && qty !== Math.floor(qty)) {
        setMvuPreservingTuple(item, '数量', Math.floor(qty));
      }
    }
  }
  const vitalKeys = ['生命', '精血', '灵力', '修为', '神识', '道心'];
  for (const vk of vitalKeys) {
    if (vk in hero) {
      const num = Number(unwrapMvuVal(hero[vk]));
      if (Number.isFinite(num)) {
        const clamped = Math.max(0, Math.min(100, num));
        if (clamped !== num) {
          setMvuPreservingTuple(hero, vk, clamped);
        }
      }
    }
  }
  return statData;
};

const shouldSyncToChatVariables = (stCtx) => {
  try {
    const charIdx = stCtx?.characterId;
    const charSettings =
      charIdx !== undefined && charIdx !== null
        ? stCtx?.characters?.[charIdx]?.data?.extensions?.mvu_settings
        : null;
    const charVal = charSettings?.兼容性?.更新到聊天变量;
    if (typeof charVal === 'boolean') return charVal;
    const globalExtVal = stCtx?.extensionSettings?.mvu_settings?.兼容性?.更新到聊天变量;
    if (typeof globalExtVal === 'boolean') return globalExtVal;
    const rt = resolveHostRuntime();
    if (typeof rt.th?.getVariables === 'function') {
      const gVars = rt.th.getVariables({ type: 'global' });
      const thVal = gVars?.兼容性?.更新到聊天变量 ?? gVars?.mvu_settings?.兼容性?.更新到聊天变量;
      if (typeof thVal === 'boolean') return thVal;
    }
  } catch (err) {
    console.warn('[xiuzhen-chat-group] mvu_settings lookup failed:', err);
  }
  return true;
};

const resolveLatestValidMvuFloor = (stCtx, mvu) => {
  if (!stCtx || !Array.isArray(stCtx.chat) || stCtx.chat.length === 0) {
    let chatData = null;
    if (typeof mvu?.getMvuData === 'function') {
      try {
        chatData = mvu.getMvuData({ type: 'chat' });
      } catch (err) {
        console.warn('[xiuzhen-chat-group] Mvu.getMvuData(chat) failed:', err);
      }
    }
    return {
      floorIdx: 0,
      swipeId: 0,
      scope: { type: 'chat' },
      mvuData: chatData,
    };
  }
  for (let i = stCtx.chat.length - 1; i >= 0; i -= 1) {
    const msg = stCtx.chat[i];
    const swipeId = Number.isInteger(msg?.swipe_id) ? msg.swipe_id : 0;
    let data = null;
    if (typeof mvu?.getMvuData === 'function') {
      try {
        data = mvu.getMvuData({ type: 'message', message_id: i });
      } catch (err) {
        console.warn('[xiuzhen-chat-group] Mvu.getMvuData failed at floor', i, err);
      }
    }
    const stat = unwrapMvuVal(data?.stat_data);
    if (stat && typeof stat === 'object' && unwrapMvuVal(stat.主角)) {
      return {
        floorIdx: i,
        swipeId,
        scope: { type: 'message', message_id: i },
        mvuData: data,
      };
    }
  }
  let chatData = null;
  if (typeof mvu?.getMvuData === 'function') {
    try {
      chatData = mvu.getMvuData({ type: 'chat' });
    } catch (err) {
      console.warn('[xiuzhen-chat-group] Mvu.getMvuData(chat) fallback failed:', err);
    }
  }
  const fallbackIdx = Math.max(0, stCtx.chat.length - 1);
  const fallbackMsg = stCtx.chat[fallbackIdx];
  return {
    floorIdx: fallbackIdx,
    swipeId: Number.isInteger(fallbackMsg?.swipe_id) ? fallbackMsg.swipe_id : 0,
    scope: chatData?.stat_data ? { type: 'chat' } : { type: 'message', message_id: fallbackIdx },
    mvuData: chatData,
  };
};

const resolveLiveChatAndFloor = (meta, widgetState) => {
  const rawChatId = String(meta?.chatId || '').trim();
  const rawMsgId = meta?.messageId;
  const parsedMetaNum =
    rawMsgId !== undefined && rawMsgId !== null && rawMsgId !== '' && rawMsgId !== 'latest'
      ? Number(rawMsgId)
      : NaN;

  const { stCtx, mvu } = resolveHostRuntime();

  const chatId =
    rawChatId ||
    String(stCtx?.chatId || stCtx?.characterId || widgetState?.lastKnownChatId || 'default').trim() ||
    'default';

  let floorNum = 0;
  let swipeId = Number.isInteger(meta?.swipeId) ? meta.swipeId : 0;

  if (Number.isFinite(parsedMetaNum)) {
    floorNum = Math.max(0, Math.floor(parsedMetaNum));
    if (!Number.isInteger(meta?.swipeId) && stCtx && Array.isArray(stCtx.chat) && stCtx.chat[floorNum]) {
      const s = stCtx.chat[floorNum]?.swipe_id;
      if (Number.isInteger(s)) swipeId = s;
    }
  } else if (stCtx && typeof mvu?.getMvuData === 'function') {
    const valid = resolveLatestValidMvuFloor(stCtx, mvu);
    floorNum = valid.floorIdx;
    if (!Number.isInteger(meta?.swipeId)) swipeId = valid.swipeId;
  } else if (stCtx && Array.isArray(stCtx.chat)) {
    floorNum = stCtx.chat.length > 0 ? stCtx.chat.length - 1 : 0;
    const msg = stCtx.chat[floorNum];
    if (!Number.isInteger(meta?.swipeId) && Number.isInteger(msg?.swipe_id)) {
      swipeId = msg.swipe_id;
    }
  } else if (Number.isFinite(Number(widgetState?.lastKnownFloor))) {
    floorNum = Math.max(0, Math.floor(Number(widgetState.lastKnownFloor)));
  }

  return {
    chatId,
    floorNum,
    swipeId,
    scopedKey: `${chatId}::${floorNum}`,
  };
};

const isMvuExtraAnalysisRunning = (localLock = false) => {
  if (localLock) return true;
  const { mvu, th } = resolveHostRuntime();
  try {
    if (typeof mvu?.isDuringExtraAnalysis === 'function' && mvu.isDuringExtraAnalysis()) {
      return true;
    }
  } catch (err) {
    console.warn('[xiuzhen-chat-group] isDuringExtraAnalysis check failed:', err);
  }
  try {
    const globalVars =
      typeof th?.getVariables === 'function' ? th.getVariables({ type: 'global' }) : null;
    if (globalVars && globalVars.extra_analysis) {
      return true;
    }
  } catch (err) {
    console.warn('[xiuzhen-chat-group] global extra_analysis check failed:', err);
  }
  return false;
};

const XZCG_VIEW_STATE_MAX_CHATS = 32;
const XZCG_MSG_WINDOW = 25;
const xzcgViewStateByChat = new Map();

const getXzcgViewState = (chatKey, fallbackState = null) => {
  const key = String(chatKey || 'default').trim() || 'default';
  if (xzcgViewStateByChat.has(key)) {
    const existing = xzcgViewStateByChat.get(key);
    xzcgViewStateByChat.delete(key);
    xzcgViewStateByChat.set(key, existing);
    return existing;
  }
  const created = {
    activeChannel: String(fallbackState?.activeChannel || 'chat'),
    rosterExpanded: Boolean(fallbackState?.rosterExpanded),
    lotusOpen: Boolean(fallbackState?.lotusOpen),
    showAllMessages: false,
  };
  xzcgViewStateByChat.set(key, created);
  while (xzcgViewStateByChat.size > XZCG_VIEW_STATE_MAX_CHATS) {
    const oldestKey = xzcgViewStateByChat.keys().next().value;
    xzcgViewStateByChat.delete(oldestKey);
  }
  return created;
};

const readLiveStatDataCompat = (bridge) => {
  if (typeof bridge?.getStatData === 'function') {
    const bridgedStat = bridge.getStatData();
    if (bridgedStat && typeof bridgedStat === 'object' && unwrapMvuVal(bridgedStat.主角)) {
      return bridgedStat;
    }
  }
  const { stCtx, mvu } = resolveHostRuntime();
  if (stCtx && typeof mvu?.getMvuData === 'function') {
    const valid = resolveLatestValidMvuFloor(stCtx, mvu);
    const liveStat = unwrapMvuVal(valid?.mvuData?.stat_data);
    if (liveStat && typeof liveStat === 'object' && unwrapMvuVal(liveStat.主角)) {
      return liveStat;
    }
  }
  return (typeof bridge?.getStatData === 'function' ? bridge.getStatData() : null) || {};
};

const applyTargetSectionDiff = (targetStat, nextStat, bagKeys, artifactKeys, artKeys, stoneKeys = new Set()) => {
  if (!targetStat || typeof targetStat !== 'object') return;
  // Older floor ledgers track every item under netBagDeltas, including wallet currencies.
  if (hasHeroWallet(nextStat) && bagKeys.size) {
    const inventory = new Set();
    for (const key of bagKeys) {
      if (normalizeStoneKey(key)) stoneKeys.add(normalizeStoneKey(key));
      else inventory.add(key);
    }
    bagKeys = inventory;
  }
  if (stoneKeys.size > 0 && hasHeroWallet(targetStat)) {
    for (const k of stoneKeys) {
      const nextBal = readWalletStoneQty(nextStat, k);
      if (nextBal === null) {
        throw new Error('灵石账户异常，暂停同步');
      }
      writeWalletStoneQty(targetStat, k, nextBal);
    }
  }
  if (bagKeys.size > 0) {
    const targetBag = getStatBagObject(targetStat, true);
    const nextBag = getStatBagObject(nextStat, false) || {};
    for (const k of bagKeys) {
      if (!(k in nextBag)) {
        delete targetBag[k];
      } else {
        const nextQty = readBagItemQty(nextStat, k);
        const nextDesc = readBagItemDesc(nextStat, k);
        writeBagItemQty(targetStat, k, nextQty, nextDesc);
      }
    }
  }
  if (artifactKeys.size > 0) {
    const targetArts = getStatSectionObject(targetStat, '器物', true);
    const nextArts = getStatSectionObject(nextStat, '器物', false) || {};
    for (const k of artifactKeys) {
      if (!(k in nextArts)) delete targetArts[k];
      else targetArts[k] = clonePlainData(nextArts[k]);
    }
  }
  if (artKeys.size > 0) {
    const targetGongfa = getStatSectionObject(targetStat, '功法', true);
    const nextGongfa = getStatSectionObject(nextStat, '功法', false) || {};
    for (const k of artKeys) {
      if (!(k in nextGongfa)) delete targetGongfa[k];
      else targetGongfa[k] = clonePlainData(nextGongfa[k]);
    }
  }
  sanitizeStatDataForZod(targetStat);
};

const mutateStatDataCompat = async (bridge, mutatorFn, opts = {}) => {
  const { stCtx, mvu } = resolveHostRuntime();
  const hasRealMvu =
    Boolean(stCtx) &&
    typeof mvu?.getMvuData === 'function' &&
    typeof mvu?.replaceMvuData === 'function';

  let floorInfo = null;
  let baseMvu = null;
  if (hasRealMvu) {
    if (Number.isFinite(Number(opts?.exactFloorIdx))) {
      const fIdx = Math.max(0, Math.floor(Number(opts.exactFloorIdx)));
      const scope = { type: 'message', message_id: fIdx };
      let exactData = null;
      try {
        exactData = mvu.getMvuData(scope);
      } catch (err) {
        console.warn('[xiuzhen-chat-group] exact floor getMvuData failed:', err);
      }
      const msg = Array.isArray(stCtx.chat) ? stCtx.chat[fIdx] : null;
      floorInfo = {
        floorIdx: fIdx,
        swipeId: Number.isInteger(msg?.swipe_id) ? msg.swipe_id : 0,
        scope,
        mvuData: exactData,
      };
    } else {
      floorInfo = resolveLatestValidMvuFloor(stCtx, mvu);
    }
    baseMvu = floorInfo?.mvuData ? clonePlainData(floorInfo.mvuData) : null;
  }

  const rawBaseStat =
    baseMvu?.stat_data && typeof baseMvu.stat_data === 'object'
      ? baseMvu.stat_data
      : (typeof bridge?.getStatData === 'function' ? bridge.getStatData() : {}) || {};

  const baseStatBefore = clonePlainData(rawBaseStat);
  const nextStat = clonePlainData(rawBaseStat);
  mutatorFn(nextStat);
  sanitizeStatDataForZod(nextStat);

  // Collect changed keys across 灵石 / 储物袋 / 器物 / 功法 so both channels perform idempotent target assignment (ZERO double-deduction)
  const stoneKeys = new Set();
  if (hasHeroWallet(baseStatBefore) || hasHeroWallet(nextStat)) {
    for (const k of STONE_TIERS) {
      const prevBal = readWalletStoneQty(baseStatBefore, k);
      const nextBal = readWalletStoneQty(nextStat, k);
      if (prevBal !== nextBal) {
        stoneKeys.add(k);
      }
    }
  }

  const bagKeys = new Set();
  const beforeBag = getStatBagObject(baseStatBefore, false) || {};
  const afterBag = getStatBagObject(nextStat, false) || {};
  for (const k of new Set([...Object.keys(beforeBag), ...Object.keys(afterBag)])) {
    if (!k || k.startsWith('$')) continue;
    const prevQty = readBagItemQty(baseStatBefore, k);
    const nextQty = readBagItemQty(nextStat, k);
    const existedBefore = k in beforeBag;
    const existsAfter = k in afterBag;
    if (prevQty !== nextQty || existedBefore !== existsAfter) {
      bagKeys.add(k);
    }
  }

  const artifactKeys = new Set();
  const beforeArtifacts = getStatSectionObject(baseStatBefore, '器物', false) || {};
  const afterArtifacts = getStatSectionObject(nextStat, '器物', false) || {};
  for (const k of new Set([...Object.keys(beforeArtifacts), ...Object.keys(afterArtifacts)])) {
    if (!k || k.startsWith('$')) continue;
    if (JSON.stringify(beforeArtifacts[k]) !== JSON.stringify(afterArtifacts[k])) {
      artifactKeys.add(k);
    }
  }

  const artKeys = new Set();
  const beforeArts = getStatSectionObject(baseStatBefore, '功法', false) || {};
  const afterArts = getStatSectionObject(nextStat, '功法', false) || {};
  for (const k of new Set([...Object.keys(beforeArts), ...Object.keys(afterArts)])) {
    if (!k || k.startsWith('$')) continue;
    if (JSON.stringify(beforeArts[k]) !== JSON.stringify(afterArts[k])) {
      artKeys.add(k);
    }
  }

  // Channel 1: Sync host in-memory snapshot & MVU floor via bridge.mutateStatData
  let hostMutateDone = false;
  let hostMutateStatus = 'applied';
  if (typeof bridge?.mutateStatData === 'function') {
    const hostRes = await bridge.mutateStatData((draft) => {
      applyTargetSectionDiff(draft, nextStat, bagKeys, artifactKeys, artKeys, stoneKeys);
    });
    if (hostRes && typeof hostRes === 'object' && hostRes.ok === false) {
      return {
        ok: false,
        status: hostRes.status || (hostRes.blocked ? 'blocked' : 'failed'),
        blocked: Boolean(hostRes.blocked),
        reason: hostRes.reason || '',
      };
    }
    if (!hostRes) {
      return { ok: false, status: 'failed', reason: '宿主未返回有效写入结果' };
    }
    hostMutateDone = Boolean(hostRes.ok);
    if (hostRes.status) hostMutateStatus = String(hostRes.status);
  }

  // Channel 2: Standalone fallback when no host bridge.mutateStatData persisted the MVU floor
  if (!hostMutateDone && hasRealMvu && floorInfo) {
    try {
      const freshFloorMvu = clonePlainData(mvu.getMvuData(floorInfo.scope) || baseMvu || {});
      if (!freshFloorMvu.stat_data || typeof freshFloorMvu.stat_data !== 'object') {
        freshFloorMvu.stat_data = clonePlainData(nextStat);
      } else {
        applyTargetSectionDiff(freshFloorMvu.stat_data, nextStat, bagKeys, artifactKeys, artKeys, stoneKeys);
      }
      syncMvuDisplayHeroWallet(freshFloorMvu);
      if (freshFloorMvu.schema === undefined) {
        freshFloorMvu.schema = '没有用别管这个';
      }
      await mvu.replaceMvuData(freshFloorMvu, floorInfo.scope);

      if (floorInfo.scope.type === 'message' && shouldSyncToChatVariables(stCtx)) {
        const chatMvu = clonePlainData(mvu.getMvuData({ type: 'chat' }) || {});
        if (!chatMvu.stat_data || typeof chatMvu.stat_data !== 'object') {
          chatMvu.stat_data = clonePlainData(freshFloorMvu.stat_data);
        } else {
          applyTargetSectionDiff(chatMvu.stat_data, nextStat, bagKeys, artifactKeys, artKeys, stoneKeys);
        }
        syncMvuDisplayHeroWallet(chatMvu);
        if (chatMvu.schema === undefined) {
          chatMvu.schema = freshFloorMvu.schema;
        }
        await mvu.replaceMvuData(chatMvu, { type: 'chat' });
      }
    } catch (err) {
      console.warn('[xiuzhen-chat-group] MVU floor persistence sync failed:', err);
      return {
        ok: false,
        status: 'needs_review',
        reason: `原卡 MVU 写入结果待核对：${err?.message || '未知异常'}`,
      };
    }
  }

  const chatId =
    String(stCtx?.chatId || stCtx?.characterId || bridge?.getWidgetState?.()?.lastKnownChatId || 'default').trim() ||
    'default';
  const anchorFloor =
    floorInfo && Number.isFinite(floorInfo.floorIdx)
      ? floorInfo.floorIdx
      : resolveLiveChatAndFloor(null, bridge?.getWidgetState?.() || {}).floorNum;
  const anchorSwipe =
    floorInfo && Number.isInteger(floorInfo.swipeId)
      ? floorInfo.swipeId
      : resolveLiveChatAndFloor(null, bridge?.getWidgetState?.() || {}).swipeId;

  return {
    ok: true,
    status: hostMutateStatus,
    statData: nextStat,
    baseStatBefore,
    anchor: {
      chatId,
      floorNum: anchorFloor,
      swipeId: anchorSwipe,
      scopedKey: `${chatId}::${anchorFloor}`,
    },
  };
};

const statMatchesLedger = (statData, ledger) => {
  if (!statData || !ledger) return false;
  const bagDeltas = ledger.netBagDeltas || {};
  const expectedBag = ledger.expectedBag || {};
  let checkedCount = 0;
  for (const [k, delta] of Object.entries(bagDeltas)) {
    if (!Number(delta)) continue;
    checkedCount += 1;
    const cur = readAssetQty(statData, k);
    const exp = Number(expectedBag[k] ?? 0);
    if (cur !== exp) return false;
  }
  const arts = getStatSectionObject(statData, '器物', false) || {};
  for (const name of Object.keys(ledger.grantedArtifacts || {})) {
    checkedCount += 1;
    if (!(name in arts)) return false;
  }
  const gongfa = getStatSectionObject(statData, '功法', false) || {};
  for (const name of Object.keys(ledger.grantedArts || {})) {
    checkedCount += 1;
    if (!(name in gongfa)) return false;
  }
  return checkedCount > 0;
};

const applyLedgerToStatDataInPlace = (statData, ledger) => {
  if (!statData || typeof statData !== 'object' || !ledger) {
    return { changed: false, nextExpectedBag: {} };
  }
  let changed = false;
  const nextExpectedBag = { ...(ledger.expectedBag || {}) };
  for (const [k, deltaRaw] of Object.entries(ledger.netBagDeltas || {})) {
    const delta = Math.trunc(Number(deltaRaw || 0));
    if (!delta) continue;
    if (isAssetWalletCorrupt(statData, k)) continue;
    const cur = readAssetQty(statData, k);
    if (isWalletStoneKey(statData, k) && cur === nextExpectedBag[k]) continue;
    const merged = cur + delta;
    if (merged < 0) continue;
    const desc = readBagItemDesc(statData, k) || `${k}（诸天聊天群本层资产）`;
    writeAssetQty(statData, k, merged, desc);
    nextExpectedBag[k] = merged;
    changed = true;
  }
  const grantedArtifacts = ledger.grantedArtifacts || {};
  if (Object.keys(grantedArtifacts).length > 0) {
    const arts = getStatSectionObject(statData, '器物', true);
    for (const [name, obj] of Object.entries(grantedArtifacts)) {
      if (!(name in arts)) {
        arts[name] = clonePlainData(obj);
        changed = true;
      }
    }
  }
  const grantedArts = ledger.grantedArts || {};
  if (Object.keys(grantedArts).length > 0) {
    const gongfa = getStatSectionObject(statData, '功法', true);
    for (const [name, obj] of Object.entries(grantedArts)) {
      if (!(name in gongfa)) {
        gongfa[name] = clonePlainData(obj);
        changed = true;
      }
    }
  }
  if (changed) {
    sanitizeStatDataForZod(statData);
  }
  return { changed, nextExpectedBag };
};

const pruneScopedFloorMap = (mapObj, targetChatId, targetFloorNum, hasSwipeSuffix = false) => {
  if (!mapObj || typeof mapObj !== 'object') return { nextMap: {}, removedCount: 0 };
  const nextMap = { ...mapObj };
  let removedCount = 0;
  for (const key of Object.keys(nextMap)) {
    let chatPart = '';
    let floorPart = key;
    if (hasSwipeSuffix) {
      const parts = key.split('::');
      if (parts.length >= 3) {
        floorPart = parts[parts.length - 2];
        chatPart = parts.slice(0, -2).join('::');
      }
    } else if (key.includes('::')) {
      const sepIdx = key.lastIndexOf('::');
      chatPart = key.slice(0, sepIdx);
      floorPart = key.slice(sepIdx + 2);
    }
    if (targetChatId && chatPart && chatPart !== targetChatId) continue;
    const fNum = floorPart === 'latest' ? targetFloorNum : Number(floorPart);
    if (Number.isFinite(fNum) && fNum >= targetFloorNum) {
      delete nextMap[key];
      removedCount += 1;
    }
  }
  return { nextMap, removedCount };
};

const isFortuneInactiveOrSuppressed = (item) => {
  if (!item || typeof item !== 'object') return false;
  const sup = String(unwrapMvuVal(item?.压制状态) || '').trim();
  if (sup && sup !== '正常' && /压制|封印|受损|禁锢|失效|禁用/.test(sup)) return true;
  const use = String(unwrapMvuVal(item?.使用状态) || unwrapMvuVal(item?.状态) || '').trim();
  if (use && /未激活|已耗尽|失效|封印|禁用/.test(use)) return true;
  return false;
};

const WIDGET_ID = 'xiuzhen-chat-group';

const isDisallowedRosterEntity = (stat, name, info) => {
  const cleanName = String(name || '').trim();
  if (!cleanName || cleanName.startsWith('$')) return true;
  if (/^(?:身份不明|未知|神秘人|无名氏?|\?+|？+)$/.test(cleanName)) return true;
  const petBucket = unwrapMvuVal(stat?.灵宠);
  if (petBucket && typeof petBucket === 'object' && Object.prototype.hasOwnProperty.call(petBucket, cleanName)) {
    return true;
  }
  if (info && typeof info === 'object') {
    const race = String(unwrapMvuVal(info.种族) || '').trim();
    const role = String(unwrapMvuVal(info.身份) || unwrapMvuVal(info.关系) || unwrapMvuVal(info.头衔) || '').trim();
    if (/(?:灵宠|灵兽|妖兽|异兽|神兽|凶兽|仙禽|灵禽|兽族|妖宠|宠物)/.test(`${race} ${role}`)) {
      return true;
    }
    if (/^(?:身份不明|未知身份)$/.test(role) || /身份不明/.test(role)) {
      return true;
    }
  }
  return false;
};

const resolveParallelFloorState = (rootEl, ctx, bridge) => {
  try {
    const fromWrap =
      rootEl?.closest?.('.nyp-wrap')?.__nypGetParallelFloorState?.() ||
      rootEl?.getRootNode?.()?.querySelector?.('.nyp-wrap')?.__nypGetParallelFloorState?.() ||
      null;
    if (fromWrap && typeof fromWrap === 'object') return fromWrap;
  } catch (err) {
    console.warn('[xiuzhen-chat-group] __nypGetParallelFloorState failed:', err);
  }
  try {
    const fromHostDeps = ctx?.hostDeps?.getFateState?.()?.parallelFloorState;
    if (fromHostDeps && typeof fromHostDeps === 'object') return fromHostDeps;
  } catch (err) {
    console.warn('[xiuzhen-chat-group] hostDeps.getFateState failed:', err);
  }
  if (ctx?.fateState?.parallelFloorState && typeof ctx.fateState.parallelFloorState === 'object') {
    return ctx.fateState.parallelFloorState;
  }
  try {
    const fromBridge = bridge?.getFateState?.()?.parallelFloorState;
    if (fromBridge && typeof fromBridge === 'object') return fromBridge;
  } catch (err) {
    console.warn('[xiuzhen-chat-group] bridge.getFateState failed:', err);
  }
  return null;
};

const MAX_SETTLEMENT_RECEIPTS = 24;
let xzcgHostScopeSeq = 0;
let xzcgSettlementOpSeq = 0;
const xzcgHostScopeIds = new WeakMap();
/**
 * Session-only recovery map for settlements where the card mutation succeeded
 * but persisting the floor widget update/receipt failed. Prevents double-granting
 * across HUD rebuild/remount within the same session until floor write succeeds.
 */
const pendingSettlementRecoveryMap = new Map();
const activeSettlementTargets = new Set();
const inFlightRollbackKeys = new Set();

const resolveXzcgHostScopeKey = (chatId = 'default') => {
  const { stCtx } = resolveHostRuntime();
  const anchorObj = stCtx?.chatMetadata || stCtx?.chat || stCtx || null;
  if (anchorObj && typeof anchorObj === 'object') {
    let id = xzcgHostScopeIds.get(anchorObj);
    if (!id) {
      xzcgHostScopeSeq += 1;
      id = `hs_${xzcgHostScopeSeq}`;
      xzcgHostScopeIds.set(anchorObj, id);
    }
    return id;
  }
  return `cid_${String(chatId || 'default').trim() || 'default'}`;
};

const normalizeSettlementReceipts = (raw) => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const entries = Object.entries(raw).filter(([, v]) => v && typeof v === 'object' && !Array.isArray(v));
  if (entries.length <= MAX_SETTLEMENT_RECEIPTS) {
    return Object.fromEntries(entries.map(([k, v]) => [k, clonePlainData(v)]));
  }
  entries.sort((a, b) => Number(a[1]?.updatedAt || a[1]?.createdAt || 0) - Number(b[1]?.updatedAt || b[1]?.createdAt || 0));
  // A pending debit must not disappear when newer actions fill the history.
  const keep = new Set(entries.slice(-MAX_SETTLEMENT_RECEIPTS).map(([k]) => k));
  return Object.fromEntries(entries.filter(([k, v]) => keep.has(k) || v.phase !== 'completed')
    .map(([k, v]) => [k, clonePlainData(v)]));
};

const makeSettlementReceiptKey = ({ hostKey, chatId, kind, actionKey }) =>
  `${String(hostKey || 'default')}::${String(chatId || 'default').trim() || 'default'}::${WIDGET_ID}::${String(kind || '').trim()}::${String(actionKey || '').trim()}`;

const makeSettlementOpId = (kind) => {
  xzcgSettlementOpSeq += 1;
  return `xzcg_${String(kind || 'op')}_${Date.now()}_${xzcgSettlementOpSeq}`;
};

const findMatchingSettlementReceipt = (st, chatId, kind, actionKey, hostKey = '') => {
  const cleanChat = String(chatId || 'default').trim() || 'default';
  const cleanKind = String(kind || '').trim();
  const cleanAction = String(actionKey || '').trim();
  if (!cleanKind || !cleanAction) return null;
  const resolvedHost = hostKey || resolveXzcgHostScopeKey(cleanChat);
  const exactKey = makeSettlementReceiptKey({
    hostKey: resolvedHost,
    chatId: cleanChat,
    kind: cleanKind,
    actionKey: cleanAction,
  });

  // The selected branch must itself carry this operation. A chat-wide cache
  // hit alone cannot authorize a recovery, even for the same game time.
  const receipts = st?.settlementReceipts;
  if (receipts && typeof receipts === 'object') {
    if (receipts[exactKey] && typeof receipts[exactKey] === 'object') {
      return { key: exactKey, receipt: receipts[exactKey], fromMemory: false };
    }
    const suffix = `::${cleanChat}::${WIDGET_ID}::${cleanKind}::${cleanAction}`;
    for (const [k, v] of Object.entries(receipts)) {
      if (v && typeof v === 'object' && (k.endsWith(suffix) || (v.chatId === cleanChat && v.widgetId === WIDGET_ID && v.kind === cleanKind && String(v.actionKey || '') === cleanAction))) {
        return { key: k, receipt: v, fromMemory: false };
      }
    }
  }
  return null;
};

const hasCompletedSignInForTime = (st, worldTime, chatId = 'default') => {
  const cleanTime = String(worldTime ?? '').trim();
  if (!cleanTime) return false;
  if (String(st?.lastSignInTime || '').trim() === cleanTime) return true;
  const hit = findMatchingSettlementReceipt(st, chatId, 'signin', cleanTime);
  return Boolean(hit?.receipt?.phase === 'completed');
};

const hasCardConfirmedSignInRecovery = (st, worldTime, chatId = 'default') => {
  const cleanTime = String(worldTime ?? '').trim();
  if (!cleanTime) return false;
  const hit = findMatchingSettlementReceipt(st, chatId, 'signin', cleanTime);
  return Boolean(hit?.receipt?.phase === 'card_confirmed');
};

// Old receipts used "productId::timestamp"; both formats keep their original operation ID.
const pendingRedemption = (state, item) =>
  Object.values(state?.settlementReceipts || {}).find((r) =>
    r?.kind === 'redeem' && r.phase !== 'completed' &&
    (r.itemId ? r.itemId === item.id : String(r.actionKey || '').startsWith(item.id + '::'))
  );

const clearPendingSettlementRecoveryForChat = (chatId, predicate = null) => {
  const cleanChat = String(chatId || 'default').trim() || 'default';
  for (const [k, { receipt: v }] of [...pendingSettlementRecoveryMap.entries()]) {
    if (v?.chatId !== cleanChat) continue;
    if (typeof predicate === 'function' && !predicate(v, k)) continue;
    pendingSettlementRecoveryMap.delete(k);
  }
};

const pickXzcgParallelSnapshot = (st) => {
  if (!st || typeof st !== 'object') return null;
  try {
    return JSON.parse(
      JSON.stringify({
        initialized: Boolean(st.initialized),
        isRealHostSeed: Boolean(st.isRealHostSeed),
        activeChannel: String(st.activeChannel || 'chat'),
        sendModePref: String(st.sendModePref || 'auto'),
        bufferOnly: Boolean(st.bufferOnly),
        points: Number.isFinite(Number(st.points)) ? Number(st.points) : 0,
        lastSignInTime: String(st.lastSignInTime || ''),
        unreadCount: Number.isFinite(Number(st.unreadCount)) ? Math.max(0, Number(st.unreadCount)) : 0,
        memberCount: Number.isFinite(Number(st.memberCount)) ? Number(st.memberCount) : 128,
        messages: Array.isArray(st.messages) ? st.messages.slice(-40) : [],
        bounties: Array.isArray(st.bounties) ? st.bounties.slice(-8) : [],
        dynamicMembers: Array.isArray(st.dynamicMembers) ? st.dynamicMembers.slice(-24) : [],
        inboxLogs: Array.isArray(st.inboxLogs) ? st.inboxLogs.slice(0, 24) : [],
        settlementReceipts: normalizeSettlementReceipts(st.settlementReceipts),
        lastKnownChatId: String(st.lastKnownChatId || ''),
        lastKnownFloor: Number.isFinite(Number(st.lastKnownFloor)) ? Number(st.lastKnownFloor) : 0,
      })
    );
  } catch (err) {
    console.warn('[xiuzhen-chat-group] pickXzcgParallelSnapshot failed:', err);
    return null;
  }
};

const syncXzcgStateToParallelFloor = async (pf, st, targetBridge = null) => {
  const snapshot = pickXzcgParallelSnapshot(st);
  if (!snapshot) {
    return { ok: false, status: 'failed', reason: '无法序列化聊天群状态快照' };
  }
  if (typeof targetBridge?.syncBranchWidgetSnapshot === 'function') {
    try {
      // F03.1: Pass only a live writer-capable pf or null so the bridge resolves authoritative pCtx.pf
      const safePf = pf && typeof pf === 'object' && typeof pf.ingestReplyXmlAndPatch === 'function' ? pf : null;
      const res = await targetBridge.syncBranchWidgetSnapshot(snapshot, safePf ? { pf: safePf } : {});
      if (!res?.ok && !res?.passthrough) {
        targetBridge.notify?.('warning', res?.reason || '聊天群楼层快照保存未确认，已保留当前待核对数据');
      }
      return res;
    } catch (err) {
      console.warn('[xiuzhen-chat-group] bridge.syncBranchWidgetSnapshot failed:', err);
      targetBridge.notify?.('warning', `聊天群楼层快照保存失败：${err?.message || '未知异常'}`);
      return { ok: false, status: 'failed', reason: err?.message || '保存失败', recoverableSnapshot: snapshot };
    }
  }
  if (!pf || typeof pf !== 'object') {
    return { ok: true, passthrough: true, status: 'memory_only' };
  }
  if (typeof pf.ingestReplyXmlAndPatch !== 'function') {
    return { ok: false, status: 'failed', reason: '缺少楼层变量写入接口', recoverableSnapshot: snapshot };
  }
  try {
    const res = await pf.ingestReplyXmlAndPatch(
      {
        dyPatch: {
          found: true,
          ops: [{ op: 'add', path: `/qiyun/widgets/${WIDGET_ID}`, value: snapshot }],
        },
      },
      { channel: 'ui-action', force: true }
    );
    if (!res?.ok) {
      targetBridge?.notify?.('warning', res?.reason || '聊天群楼层快照未完成保存');
      return {
        ok: false,
        status: res?.status || 'failed',
        reason: res?.reason || '未完成保存',
        recoverableSnapshot: snapshot,
      };
    }
    if (res.qiyun) {
      pf.qiyun = res.qiyun;
    }
    return { ok: true, status: res.status || 'applied', snapshot };
  } catch (err) {
    console.warn('[xiuzhen-chat-group] parallel floor patch sync failed:', err);
    targetBridge?.notify?.('warning', `聊天群楼层快照同步异常：${err?.message || '异常'}`);
    return { ok: false, status: 'failed', reason: err?.message || '同步异常', recoverableSnapshot: snapshot };
  }
};

const resolveGroupSealText = (stat) => {
  const qy = unwrapMvuVal(stat?.主角?.气运);
  if (qy && typeof qy === 'object') {
    for (const [k, raw] of Object.entries(qy)) {
      if (!k || k.startsWith('$')) continue;
      if (/^真[·・.\-\s]*诸天聊天群$/.test(k.trim()) && !isFortuneInactiveOrSuppressed(unwrapMvuVal(raw))) {
        return { text: '逆天·真仙', isTrueGrade: true };
      }
    }
  }
  return { text: '诸天', isTrueGrade: false };
};

export default {
  id: 'xiuzhen-chat-group',
  version: '1.0.6',
  title: '诸天聊天群',
  icon: '💬',
  side: 'user',
  matchFortunes: ['真·诸天聊天群', '诸天聊天群'],
  foldUserHeaderBlocks: true,

  css: `
    .dyw-xzcg,
    .dyw-xzcg *,
    .dyw-xzcg-modal,
    .dyw-xzcg-modal * {
      box-sizing: border-box;
      min-width: 0;
    }

    /* Self-contained Big-Screen wide modal card inside ShadowRoot (Desktop only)
       Note: hudRenderer appends .nyp-widget-submodal-mask as a sibling of .nyp-wrap.is-desktop-mode inside .nyp-hud-scroll */
    .nyp-wrap.is-desktop-mode ~ .nyp-widget-submodal-mask[data-widget-submodal="xiuzhen-chat-group-bigscreen"] .nyp-widget-submodal-card,
    .nyp-wrap.is-desktop-mode ~ .nyp-widget-submodal-mask[data-widget-submodal="xiuzhen-chat-group"][data-xzcg-bigscreen="1"] .nyp-widget-submodal-card,
    .is-desktop-mode .nyp-widget-submodal-mask[data-widget-submodal="xiuzhen-chat-group-bigscreen"] .nyp-widget-submodal-card,
    .is-desktop-mode .nyp-widget-submodal-mask[data-widget-submodal="xiuzhen-chat-group"][data-xzcg-bigscreen="1"] .nyp-widget-submodal-card {
      width: min(96%, 880px);
      max-width: 880px;
      height: min(90%, 620px);
      max-height: 90%;
    }
    .nyp-wrap.is-desktop-mode ~ .nyp-widget-submodal-mask[data-widget-submodal="xiuzhen-chat-group"][data-xzcg-bigscreen="1"] .nyp-widget-submodal-body,
    .is-desktop-mode .nyp-widget-submodal-mask[data-widget-submodal="xiuzhen-chat-group"][data-xzcg-bigscreen="1"] .nyp-widget-submodal-body {
      padding: 10px 12px 12px;
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }

    /* Mobile: strictly disable backdrop-filter on widget submodal mask & all layers for smooth performance */
    .nyp-wrap.is-mobile-mode ~ .nyp-widget-submodal-mask[data-widget-submodal="xiuzhen-chat-group"],
    .nyp-wrap.is-mobile-mode ~ .nyp-widget-submodal-mask[data-widget-submodal="xiuzhen-chat-group-bigscreen"],
    .is-mobile-mode .nyp-widget-submodal-mask[data-widget-submodal="xiuzhen-chat-group"],
    .is-mobile-mode .nyp-widget-submodal-mask[data-widget-submodal="xiuzhen-chat-group-bigscreen"],
    .is-mobile-mode .dyw-xzcg,
    .is-mobile-mode .dyw-xzcg *,
    .dyw-xzcg.is-mobile-mode,
    .dyw-xzcg.is-mobile-mode *,
    .is-mobile-mode .dyw-xzcg-modal,
    .is-mobile-mode .dyw-xzcg-modal * {
      backdrop-filter: none !important;
      -webkit-backdrop-filter: none !important;
    }
    .nyp-wrap.is-mobile-mode ~ .nyp-widget-submodal-mask[data-widget-submodal="xiuzhen-chat-group"],
    .nyp-wrap.is-mobile-mode ~ .nyp-widget-submodal-mask[data-widget-submodal="xiuzhen-chat-group-bigscreen"],
    .is-mobile-mode .nyp-widget-submodal-mask[data-widget-submodal="xiuzhen-chat-group"],
    .is-mobile-mode .nyp-widget-submodal-mask[data-widget-submodal="xiuzhen-chat-group-bigscreen"] {
      background: rgba(4, 10, 9, 0.88);
    }

    /* Ornate Gilded WebKit Scrollbars (champagne-gold finials & recessed jade rail) */
    .dyw-xzcg,
    .dyw-xzcg *,
    .dyw-xzcg-modal,
    .dyw-xzcg-modal * {
      scrollbar-width: auto;
    }
    .dyw-xzcg::-webkit-scrollbar,
    .dyw-xzcg *::-webkit-scrollbar,
    .dyw-xzcg-modal::-webkit-scrollbar,
    .dyw-xzcg-modal *::-webkit-scrollbar {
      width: 12px;
      height: 12px;
      background: transparent;
    }
    .dyw-xzcg::-webkit-scrollbar-track,
    .dyw-xzcg *::-webkit-scrollbar-track,
    .dyw-xzcg-modal::-webkit-scrollbar-track,
    .dyw-xzcg-modal *::-webkit-scrollbar-track {
      background: rgba(8, 18, 16, 0.72);
      border: 1px solid rgba(214, 186, 128, 0.28);
      border-radius: 999px;
      margin: 2px 0;
    }
    .dyw-xzcg::-webkit-scrollbar-thumb,
    .dyw-xzcg *::-webkit-scrollbar-thumb,
    .dyw-xzcg-modal::-webkit-scrollbar-thumb,
    .dyw-xzcg-modal *::-webkit-scrollbar-thumb {
      background: linear-gradient(180deg, #e8cb8e 0%, #c69f59 100%);
      border-radius: 999px;
      border: 2px solid transparent;
      background-clip: content-box;
      min-height: 28px;
    }
    .dyw-xzcg::-webkit-scrollbar-thumb:hover,
    .dyw-xzcg *::-webkit-scrollbar-thumb:hover,
    .dyw-xzcg-modal::-webkit-scrollbar-thumb:hover,
    .dyw-xzcg-modal *::-webkit-scrollbar-thumb:hover {
      background: linear-gradient(180deg, #f5deb0 0%, #d9b26a 100%);
      border: 2px solid transparent;
      background-clip: content-box;
    }
    .dyw-xzcg::-webkit-scrollbar-button:single-button:vertical:decrement,
    .dyw-xzcg *::-webkit-scrollbar-button:single-button:vertical:decrement,
    .dyw-xzcg-modal::-webkit-scrollbar-button:single-button:vertical:decrement,
    .dyw-xzcg-modal *::-webkit-scrollbar-button:single-button:vertical:decrement {
      display: block;
      height: 12px;
      width: 12px;
      background-color: transparent;
      background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12'%3E%3Cpath d='M6 2.2 L10.6 9.5 H1.4 Z' fill='%23c8ad75'/%3E%3C/svg%3E");
      background-repeat: no-repeat;
      background-position: center;
      background-size: 9px 7px;
    }
    .dyw-xzcg::-webkit-scrollbar-button:single-button:vertical:increment,
    .dyw-xzcg *::-webkit-scrollbar-button:single-button:vertical:increment,
    .dyw-xzcg-modal::-webkit-scrollbar-button:single-button:vertical:increment,
    .dyw-xzcg-modal *::-webkit-scrollbar-button:single-button:vertical:increment {
      display: block;
      height: 12px;
      width: 12px;
      background-color: transparent;
      background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12'%3E%3Cpath d='M1.4 2.5 H10.6 L6 9.8 Z' fill='%23c8ad75'/%3E%3C/svg%3E");
      background-repeat: no-repeat;
      background-position: center;
      background-size: 9px 7px;
    }
    .dyw-xzcg::-webkit-scrollbar-corner,
    .dyw-xzcg *::-webkit-scrollbar-corner,
    .dyw-xzcg-modal::-webkit-scrollbar-corner,
    .dyw-xzcg-modal *::-webkit-scrollbar-corner {
      background: transparent;
    }

    /* Root container (harmonized with --nyp-* 4 themes & Stage 3 astrolabe aesthetic) */
    .dyw-xzcg {
      width: 100%;
      max-width: 100%;
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding: 9px;
      border-radius: 10px;
      border: 1px solid color-mix(in srgb, var(--nyp-gold, #e2c285) 38%, var(--nyp-border, rgba(226, 194, 133, 0.28)));
      background: linear-gradient(168deg, color-mix(in srgb, var(--nyp-bg1, #0d1f1d) 94%, transparent) 0%, color-mix(in srgb, var(--nyp-bg2, #081413) 98%, transparent) 100%);
      box-shadow: inset 0 1px 0 rgba(255, 243, 212, 0.08);
      color: var(--nyp-ivory, var(--nyp-ink, #ebe6dd));
      font-size: 12.5px;
      line-height: 1.5;
      overflow-x: hidden;
    }
    .dyw-xzcg.is-big-shell {
      flex: 1 1 auto;
      min-height: 0;
      padding: 0;
      border: none;
      background: transparent;
      box-shadow: none;
      gap: 10px;
    }

    /* Top Header Plaque (harmonized with L1 topbar jade/dark surface) */
    .dyw-xzcg-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      padding: 7px 9px;
      border-radius: 8px;
      border: 1px solid color-mix(in srgb, var(--nyp-gold, #e2c285) 34%, transparent);
      background: linear-gradient(160deg, var(--nyp-l1-topbar-jade, color-mix(in srgb, var(--nyp-bg1, #132a26) 92%, transparent)) 0%, var(--nyp-l1-topbar-dark, color-mix(in srgb, var(--nyp-bg2, #091614) 96%, transparent)) 100%);
      box-shadow: inset 0 1px 0 rgba(255, 243, 212, 0.1);
    }
    .dyw-xzcg-brand {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
      min-width: 0;
    }
    .dyw-xzcg-title {
      font-family: "Noto Serif SC", "Songti SC", serif;
      font-size: 15px;
      font-weight: 700;
      color: var(--nyp-gold, #f6e3ba);
      letter-spacing: 0.04em;
      text-shadow: 0 1px 3px rgba(0, 0, 0, 0.85);
    }
    .dyw-xzcg-seal {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 1px 6px;
      border-radius: 4px;
      border: 1px solid rgba(242, 186, 134, 0.5);
      background: linear-gradient(180deg, #9b2620 0%, #6d1713 100%);
      color: #fde9c9;
      font-size: 12px;
      font-weight: 700;
      line-height: 1.3;
      max-width: 100%;
    }
    .dyw-xzcg-seal.is-normal {
      border-color: var(--nyp-border, rgba(226, 194, 133, 0.42));
      background: var(--nyp-topbar-bg, rgba(226, 194, 133, 0.16));
      color: var(--nyp-gold, #f5e2ba);
    }
    .dyw-xzcg-channel-badge {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      padding: 1px 6px;
      border-radius: 4px;
      border: 1px solid var(--nyp-border, rgba(226, 194, 133, 0.32));
      background: var(--nyp-card, rgba(16, 36, 33, 0.85));
      color: var(--nyp-muted, #c9dad4);
      font-size: 12px;
      font-weight: 600;
      line-height: 1.35;
      max-width: 100%;
    }
    .dyw-xzcg-channel-badge.is-extra {
      border-color: var(--nyp-jade, rgba(90, 210, 186, 0.5));
      color: var(--nyp-jade, #aef5e7);
    }
    .dyw-xzcg-header-ops {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }
    .dyw-xzcg-points-tag {
      font-size: 12px;
      color: var(--nyp-muted, #c8d8d2);
      font-variant-numeric: tabular-nums;
    }
    .dyw-xzcg-pending-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      flex-wrap: wrap;
      width: 100%;
      padding: 6px 9px;
      border-radius: 8px;
      border: 1px solid var(--nyp-border, rgba(226, 194, 133, 0.32));
      background: var(--nyp-topbar-bg, rgba(226, 194, 133, 0.1));
      color: var(--nyp-gold, #f5e2ba);
      font-size: 12px;
    }

    /* Channel Tabs: Desktop 5-tab gilded bar vs Mobile capsule bar */
    .dyw-xzcg-tabs-desktop {
      display: flex;
      align-items: center;
      gap: 5px;
      flex-wrap: wrap;
      padding-bottom: 6px;
      border-bottom: 1px solid color-mix(in srgb, var(--nyp-gold, #e2c285) 24%, transparent);
    }
    .is-mobile-mode .dyw-xzcg-tabs-desktop {
      display: none;
    }
    .dyw-xzcg-tab-desk {
      position: relative;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 5px 9px;
      min-height: 32px;
      border: 1px solid color-mix(in srgb, var(--nyp-gold, #e2c285) 32%, transparent);
      border-radius: 7px;
      background: linear-gradient(165deg, color-mix(in srgb, var(--nyp-bg1, #0f211e) 90%, transparent), color-mix(in srgb, var(--nyp-bg2, #071210) 94%, transparent));
      box-shadow: inset 0 1px 0 rgba(255, 243, 212, 0.08);
      color: var(--nyp-ink-2, #c3d4cf);
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      transition: color 0.15s ease, border-color 0.15s ease, background 0.15s ease, box-shadow 0.15s ease;
    }
    .dyw-xzcg-tab-desk:hover {
      color: #fff7e2;
      border-color: color-mix(in srgb, var(--nyp-gold, #e2c285) 70%, transparent);
      filter: brightness(1.06);
    }
    .dyw-xzcg-tab-desk.is-active {
      border-color: var(--nyp-gold, #e6c68a);
      background: linear-gradient(160deg, color-mix(in srgb, var(--nyp-gold, #e2c285) 30%, var(--nyp-bg1, #132a25)), color-mix(in srgb, var(--nyp-bg2, #081513) 94%, transparent));
      color: #fff7e2 !important;
      text-shadow: 0 1px 3px rgba(0, 0, 0, 0.92);
      box-shadow: 0 0 10px color-mix(in srgb, var(--nyp-gold, #e2c285) 26%, transparent), inset 0 1px 0 rgba(255, 247, 226, 0.28);
      font-weight: 700;
    }

    .dyw-xzcg-tabs-mobile {
      display: none;
    }
    .is-mobile-mode .dyw-xzcg-tabs-mobile {
      display: flex;
      flex-direction: column;
      gap: 6px;
      width: 100%;
    }
    .dyw-xzcg-capsule-row {
      display: flex;
      align-items: center;
      gap: 4px;
      flex-wrap: wrap;
      padding: 4px;
      border-radius: 12px;
      border: 1px solid color-mix(in srgb, var(--nyp-gold, #e2c285) 36%, transparent);
      background: linear-gradient(165deg, color-mix(in srgb, var(--nyp-bg1, #0f211e) 92%, transparent), color-mix(in srgb, var(--nyp-bg2, #071210) 96%, transparent));
      width: 100%;
    }
    .dyw-xzcg-capsule-btn {
      flex: 1 1 64px;
      min-height: 36px;
      padding: 4px 8px;
      border: 1px solid color-mix(in srgb, var(--nyp-gold, #e2c285) 24%, transparent);
      border-radius: 9px;
      background: linear-gradient(165deg, color-mix(in srgb, var(--nyp-bg1, #102421) 88%, transparent), color-mix(in srgb, var(--nyp-bg2, #081412) 94%, transparent));
      color: var(--nyp-ink-2, #cddbd6);
      font-size: 12.5px;
      font-weight: 600;
      cursor: pointer;
      transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
    }
    .dyw-xzcg-capsule-btn.is-active {
      border-color: var(--nyp-gold, #e6c68a);
      background: linear-gradient(160deg, color-mix(in srgb, var(--nyp-gold, #e2c285) 34%, var(--nyp-bg1, #18322c)), color-mix(in srgb, var(--nyp-bg2, #0a1815) 92%, transparent));
      color: #fff7e2 !important;
      text-shadow: 0 1px 3px rgba(0, 0, 0, 0.92);
      box-shadow: 0 0 10px color-mix(in srgb, var(--nyp-gold, #e2c285) 24%, transparent), inset 0 1px 0 rgba(255, 247, 226, 0.28);
      font-weight: 700;
    }
    .dyw-xzcg-mob-subrow {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }

    .dyw-xzcg-unread {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 18px;
      height: 18px;
      padding: 0 5px;
      border-radius: 9px;
      background: #c6362c;
      color: #fff6ec;
      font-size: 12px;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      line-height: 1;
    }

    /* Group Roster Accordion Bar */
    .dyw-xzcg-roster-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      width: 100%;
      padding: 7px 10px;
      border-radius: 8px;
      border: 1px solid var(--nyp-border, rgba(226, 194, 133, 0.22));
      background: var(--nyp-card, rgba(16, 36, 33, 0.84));
      color: var(--nyp-gold, #f2dfb7);
      font-size: 12.5px;
      font-weight: 600;
      cursor: pointer;
      text-align: left;
    }
    .dyw-xzcg-roster-bar:hover {
      border-color: var(--nyp-accent, rgba(226, 194, 133, 0.48));
    }
    .dyw-xzcg-roster-left {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }
    .dyw-xzcg-roster-drawer {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      padding: 8px;
      border-radius: 8px;
      border: 1px solid var(--nyp-topbar-border, rgba(226, 194, 133, 0.18));
      background: var(--nyp-card, rgba(8, 20, 19, 0.78));
    }
    .dyw-xzcg-member-chip {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 4px 8px;
      min-height: 32px;
      border-radius: 7px;
      border: 1px solid var(--nyp-border, rgba(226, 194, 133, 0.22));
      background: var(--nyp-bg1, rgba(17, 37, 34, 0.8));
      color: var(--nyp-ivory, var(--nyp-text-main, #e6e0d4));
      font-size: 12px;
      cursor: pointer;
    }
    .dyw-xzcg-member-chip:hover {
      border-color: var(--nyp-accent, rgba(226, 194, 133, 0.5));
      background: var(--nyp-topbar-bg, rgba(25, 50, 46, 0.9));
    }

    /* Main Scrollable Feed */
    .dyw-xzcg-feed {
      display: flex;
      flex-direction: column;
      gap: 8px;
      width: 100%;
      max-height: 290px;
      overflow-y: auto;
      overflow-x: hidden;
      padding: 4px 2px;
    }
    .dyw-xzcg.is-big-shell .dyw-xzcg-feed {
      flex: 1 1 auto;
      max-height: none;
      min-height: 0;
      padding-right: 4px;
    }

    /* Message Row */
    .dyw-xzcg-msg {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      width: 100%;
    }
    .dyw-xzcg-msg.is-self {
      flex-direction: row-reverse;
    }
    .dyw-xzcg-avatar {
      flex: 0 0 38px;
      width: 38px;
      height: 38px;
      border-radius: 50%;
      border: 1.5px solid var(--nyp-border, rgba(226, 194, 133, 0.56));
      background: radial-gradient(circle at 30% 25%, var(--nyp-bg2, #244842) 0%, var(--nyp-bg1, #102320) 100%);
      color: var(--nyp-gold, #f6e2b8);
      font-size: 14px;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      overflow: hidden;
      padding: 0;
    }
    .dyw-xzcg-avatar img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
    .dyw-xzcg-msg-col {
      flex: 1 1 auto;
      display: flex;
      flex-direction: column;
      gap: 5px;
      align-items: flex-start;
    }
    .dyw-xzcg-msg.is-self .dyw-xzcg-msg-col {
      align-items: flex-end;
    }
    .dyw-xzcg-sender-line {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
      font-size: 12px;
    }
    .dyw-xzcg-sender-name {
      font-size: 12.5px;
      font-weight: 700;
      color: var(--nyp-ivory, var(--nyp-text-main, #e8dec8));
    }
    .dyw-xzcg-rank-stamp {
      display: inline-flex;
      align-items: center;
      padding: 0 5px;
      border-radius: 3px;
      border: 1px solid rgba(238, 165, 118, 0.5);
      background: rgba(138, 30, 26, 0.88);
      color: #fce6c5;
      font-size: 12px;
      line-height: 1.35;
    }
    .dyw-xzcg-time-text {
      font-size: 12px;
      color: var(--nyp-muted, #8ea7a1);
      font-variant-numeric: tabular-nums;
    }

    /* Xuan-paper Cream Bubble & Hero Pine-Gold Bubble */
    .dyw-xzcg-bubble {
      max-width: 100%;
      padding: 8px 11px;
      border-radius: 4px 12px 12px 12px;
      background: linear-gradient(180deg, #f3e6cc 0%, #e7d5b2 100%);
      border: 1px solid rgba(217, 178, 110, 0.72);
      color: #241b12;
      font-size: 12.5px;
      font-weight: 500;
      line-height: 1.5;
      word-break: break-word;
      overflow-wrap: anywhere;
    }
    .dyw-xzcg-msg.is-self .dyw-xzcg-bubble {
      border-radius: 12px 4px 12px 12px;
      background: linear-gradient(180deg, var(--nyp-card, rgba(31, 68, 60, 0.96)) 0%, var(--nyp-bg2, rgba(19, 46, 41, 0.98)) 100%);
      border-color: var(--nyp-border, rgba(226, 194, 133, 0.45));
      color: var(--nyp-ivory, var(--nyp-text-main, #f4ebd8));
    }

    .dyw-xzcg-sys-note {
      width: 100%;
      text-align: center;
      padding: 5px 10px;
      border-radius: 6px;
      background: var(--nyp-topbar-bg, rgba(226, 194, 133, 0.08));
      border: 1px solid var(--nyp-topbar-border, rgba(226, 194, 133, 0.16));
      color: var(--nyp-muted, #c8d4cf);
      font-size: 12px;
      word-break: break-word;
    }

    /* Yaochi Red Packet Card (Cinnabar + Silk Gold) */
    .dyw-xzcg-packet-card {
      width: 100%;
      max-width: 100%;
      border-radius: 10px;
      border: 1.5px solid rgba(239, 191, 112, 0.78);
      background:
        radial-gradient(circle at 85% 20%, rgba(255, 206, 115, 0.24) 0%, transparent 55%),
        radial-gradient(circle at 18% 85%, rgba(255, 176, 86, 0.18) 0%, transparent 50%),
        linear-gradient(135deg, #7c1512 0%, #b3261b 50%, #6d100e 100%);
      padding: 10px 12px;
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
      box-shadow: 0 6px 18px rgba(0, 0, 0, 0.34);
    }
    .dyw-xzcg-packet-card.is-opened {
      border-color: rgba(226, 194, 133, 0.42);
      background: linear-gradient(135deg, #4b1817 0%, #62201d 55%, #3d1312 100%);
    }
    .dyw-xzcg-packet-art {
      flex: 0 0 58px;
      width: 58px;
      height: 58px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .dyw-xzcg-packet-body {
      flex: 1 1 150px;
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .dyw-xzcg-packet-title {
      font-size: 15px;
      font-weight: 700;
      color: #fde8b2;
      letter-spacing: 0.04em;
      word-break: break-word;
    }
    .dyw-xzcg-packet-sub {
      font-size: 12px;
      color: #f8d4bc;
      word-break: break-word;
    }
    .dyw-xzcg-packet-btn {
      align-self: flex-start;
      min-height: 34px;
      padding: 5px 14px;
      border-radius: 18px;
      border: 1px solid #fff0c4;
      background: linear-gradient(180deg, #f6dc9c 0%, #d4a353 100%);
      color: #341b0b;
      font-size: 12.5px;
      font-weight: 700;
      cursor: pointer;
      transition: transform 0.15s ease, filter 0.15s ease;
    }
    .dyw-xzcg-packet-btn:hover {
      filter: brightness(1.06);
    }
    .dyw-xzcg-packet-card.is-opened .dyw-xzcg-packet-btn {
      border-color: rgba(235, 200, 136, 0.45);
      background: rgba(235, 200, 136, 0.16);
      color: #f3dfb6;
    }

    /* Mystic Treasure Appraisal Card (Celadon Sword Aura) */
    .dyw-xzcg-treasure-card {
      width: 100%;
      max-width: 100%;
      border-radius: 10px;
      border: 1.5px solid rgba(112, 212, 201, 0.56);
      background:
        radial-gradient(circle at 22% 50%, rgba(74, 218, 224, 0.24) 0%, transparent 56%),
        radial-gradient(circle at 86% 24%, rgba(226, 194, 133, 0.18) 0%, transparent 48%),
        linear-gradient(135deg, #0b2229 0%, #103842 52%, #0a1e25 100%);
      padding: 10px 12px;
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
      cursor: pointer;
      text-align: left;
      transition: border-color 0.15s ease;
    }
    .dyw-xzcg-treasure-card:hover {
      border-color: rgba(229, 195, 137, 0.72);
    }
    .dyw-xzcg-treasure-art {
      flex: 0 0 64px;
      width: 64px;
      height: 54px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .dyw-xzcg-treasure-body {
      flex: 1 1 150px;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .dyw-xzcg-treasure-title {
      font-size: 14px;
      font-weight: 700;
      color: #f4e3bc;
      word-break: break-word;
    }
    .dyw-xzcg-treasure-meta {
      font-size: 12px;
      color: #a9e6e0;
      word-break: break-word;
    }

    /* Bottom Action Strip & Composer */
    .dyw-xzcg-tools {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      flex-wrap: wrap;
      padding-top: 6px;
      border-top: 1px solid var(--nyp-topbar-border, rgba(226, 194, 133, 0.18));
    }
    .dyw-xzcg-tool-group {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }
    .dyw-xzcg-tool-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      min-height: 36px;
      padding: 5px 10px;
      border-radius: 9px;
      border: 1px solid color-mix(in srgb, var(--nyp-gold, #e2c285) 42%, transparent);
      background: linear-gradient(165deg, color-mix(in srgb, var(--nyp-bg1, #122824) 92%, transparent), color-mix(in srgb, var(--nyp-bg2, #081513) 96%, transparent));
      box-shadow: inset 0 1px 0 rgba(255, 243, 212, 0.1);
      color: #f6e7c4;
      text-shadow: 0 1px 2px rgba(0, 0, 0, 0.82);
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      transition: background 0.15s ease, border-color 0.15s ease, filter 0.15s ease;
    }
    .dyw-xzcg-tool-btn:hover {
      border-color: var(--nyp-gold, #e8ca8e);
      color: #fff7e2;
      filter: brightness(1.08);
    }
    .is-mobile-mode .dyw-xzcg-tool-btn {
      min-height: 40px;
      flex: 1 1 auto;
    }

    /* Buffer-Only Toggle Switch */
    .dyw-xzcg-switch-btn {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-height: 36px;
      padding: 4px 10px;
      border-radius: 18px;
      border: 1px solid var(--nyp-border, rgba(226, 194, 133, 0.3));
      background: var(--nyp-card, rgba(12, 28, 26, 0.9));
      color: var(--nyp-ivory, var(--nyp-text-main, #dce5e0));
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .is-mobile-mode .dyw-xzcg-switch-btn {
      min-height: 40px;
    }
    .dyw-xzcg-switch-track {
      width: 32px;
      height: 18px;
      border-radius: 9px;
      background: rgba(128, 128, 128, 0.24);
      border: 1px solid var(--nyp-border, rgba(226, 194, 133, 0.42));
      position: relative;
      display: inline-block;
      flex: 0 0 auto;
    }
    .dyw-xzcg-switch-btn.is-on .dyw-xzcg-switch-track {
      background: var(--nyp-jade, rgba(90, 210, 186, 0.48));
    }
    .dyw-xzcg-switch-knob {
      position: absolute;
      top: 1px;
      left: 2px;
      width: 14px;
      height: 14px;
      border-radius: 50%;
      background: #f8eed7;
      transition: transform 0.15s ease;
    }
    .dyw-xzcg-switch-btn.is-on .dyw-xzcg-switch-knob {
      transform: translateX(13px);
    }

    /* Lotus Quick Drawer */
    .dyw-xzcg-lotus-drawer {
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding: 8px;
      border-radius: 8px;
      border: 1px solid var(--nyp-border, rgba(226, 194, 133, 0.24));
      background: var(--nyp-card, rgba(10, 24, 22, 0.92));
    }
    .dyw-xzcg-quick-phrases {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }

    /* Bottom Composer Row */
    .dyw-xzcg-composer {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
      width: 100%;
    }
    .dyw-xzcg-lotus-btn {
      flex: 0 0 38px;
      width: 38px;
      height: 38px;
      border-radius: 50%;
      border: 1px solid var(--nyp-border, rgba(226, 194, 133, 0.42));
      background: var(--nyp-card, radial-gradient(circle at 50% 40%, #1d3c36 0%, #0d201d 100%));
      color: var(--nyp-gold, #f3dfb6);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
    }
    .dyw-xzcg-lotus-btn.is-active {
      border-color: var(--nyp-gold, #f3d28e);
      background: linear-gradient(160deg, color-mix(in srgb, var(--nyp-gold, #e2c285) 32%, var(--nyp-bg1, #1d3c36)), color-mix(in srgb, var(--nyp-bg2, #0d201d) 94%, transparent));
      color: #fff7e2 !important;
      box-shadow: 0 0 10px color-mix(in srgb, var(--nyp-gold, #e2c285) 26%, transparent);
    }
    .is-mobile-mode .dyw-xzcg-lotus-btn {
      flex: 0 0 40px;
      width: 40px;
      height: 40px;
    }
    .dyw-xzcg-input {
      flex: 1 1 130px;
      width: 100%;
      min-height: 38px;
      padding: 6px 11px;
      border-radius: 19px;
      border: 1px solid var(--nyp-border, rgba(226, 194, 133, 0.34));
      background: var(--nyp-card, rgba(7, 16, 15, 0.9));
      color: var(--nyp-ivory, var(--nyp-text-main, #f1eadc));
      font-size: 12.5px;
      outline: none;
      user-select: text;
      -webkit-user-select: text;
      pointer-events: auto;
    }
    .dyw-xzcg-input:focus {
      border-color: var(--nyp-accent, rgba(235, 200, 130, 0.72));
    }
    .is-mobile-mode .dyw-xzcg-input {
      min-height: 40px;
    }
    .dyw-xzcg-send-btn {
      flex: 0 0 auto;
      min-height: 38px;
      padding: 6px 14px;
      border-radius: 19px;
      border: 1px solid var(--nyp-gold, #ebd094);
      background: linear-gradient(160deg, color-mix(in srgb, var(--nyp-gold, #e2c285) 38%, var(--nyp-bg1, #2c2415)), color-mix(in srgb, var(--nyp-bg2, #18130a) 92%, transparent));
      box-shadow: inset 0 1px 0 rgba(255, 247, 226, 0.28);
      color: #fff7e2;
      text-shadow: 0 1px 3px rgba(0, 0, 0, 0.92);
      font-size: 12.5px;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      cursor: pointer;
    }
    .dyw-xzcg-send-btn:hover {
      filter: brightness(1.06);
    }
    .dyw-xzcg-send-btn:disabled {
      opacity: 0.55;
      cursor: not-allowed;
      filter: none;
    }
    .is-mobile-mode .dyw-xzcg-send-btn {
      min-height: 40px;
    }
    .dyw-xzcg-typing-banner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 7px;
      flex-wrap: wrap;
      padding: 7px 10px;
      border-radius: 8px;
      border: 1px solid var(--nyp-jade, rgba(90, 210, 186, 0.34));
      background: var(--nyp-card, rgba(14, 34, 32, 0.88));
      color: var(--nyp-jade, #b7efe3);
      font-size: 12px;
      font-weight: 600;
      word-break: break-word;
    }
    .dyw-xzcg-typing-left {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      min-width: 0;
    }
    .dyw-xzcg-cancel-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-height: 28px;
      padding: 3px 9px;
      border-radius: 6px;
      border: 1px solid rgba(235, 130, 120, 0.52);
      background: rgba(145, 36, 30, 0.28);
      color: #ffd7d0;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .dyw-xzcg-cancel-btn:hover {
      background: rgba(175, 46, 38, 0.42);
    }
    .dyw-xzcg-typing-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: var(--nyp-jade, #6ee7cf);
      flex: 0 0 auto;
      animation: dyw-xzcg-pulse 1.2s ease-in-out infinite;
    }
    @keyframes dyw-xzcg-pulse {
      0%, 100% { opacity: 0.35; transform: scale(0.88); }
      50% { opacity: 1; transform: scale(1.12); }
    }

    /* Secondary Sub-Views (World Bounties, Sect Sign-in, Members, Inbox) */
    .dyw-xzcg-subview {
      display: flex;
      flex-direction: column;
      gap: 8px;
      width: 100%;
      max-height: 390px;
      overflow-y: auto;
      overflow-x: hidden;
    }
    .dyw-xzcg.is-big-shell .dyw-xzcg-subview {
      flex: 1 1 auto;
      max-height: none;
      min-height: 0;
    }
    .dyw-xzcg-card {
      width: 100%;
      border-radius: 9px;
      border: 1px solid var(--nyp-border, rgba(226, 194, 133, 0.22));
      background: var(--nyp-card, rgba(13, 29, 27, 0.84));
      padding: 10px;
      display: flex;
      flex-direction: column;
      gap: 7px;
    }
    .dyw-xzcg-card-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .dyw-xzcg-card-title {
      font-size: 13px;
      font-weight: 700;
      color: var(--nyp-gold, #f4e2bc);
      word-break: break-word;
    }
    .dyw-xzcg-muted {
      font-size: 12px;
      color: var(--nyp-muted, #a6bcb5);
      word-break: break-word;
    }
    .dyw-xzcg-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      min-height: 34px;
      padding: 5px 11px;
      border-radius: 7px;
      border: 1px solid color-mix(in srgb, var(--nyp-gold, #e2c285) 38%, transparent);
      background: linear-gradient(165deg, color-mix(in srgb, var(--nyp-bg1, #112522) 90%, transparent), color-mix(in srgb, var(--nyp-bg2, #071311) 95%, transparent));
      box-shadow: inset 0 1px 0 rgba(255, 243, 212, 0.09);
      color: var(--nyp-gold, #f6e6c2);
      text-shadow: 0 1px 2px rgba(0, 0, 0, 0.85);
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      white-space: normal;
      word-break: break-word;
      overflow-wrap: anywhere;
      text-align: center;
    }
    .dyw-xzcg-btn:hover:not(:disabled) {
      border-color: var(--nyp-gold, #e8ca8e);
      color: #fff7e2;
      filter: brightness(1.07);
    }
    .dyw-xzcg-btn.is-jade {
      border-color: color-mix(in srgb, var(--nyp-jade, #5ad2ba) 52%, transparent);
      background: linear-gradient(165deg, color-mix(in srgb, var(--nyp-jade, #5ad2ba) 20%, var(--nyp-bg1, #0e2622)), color-mix(in srgb, var(--nyp-bg2, #071513) 95%, transparent));
      color: #e6fff8;
      text-shadow: 0 1px 2px rgba(0, 0, 0, 0.88);
    }
    .dyw-xzcg-btn.is-gold,
    .dyw-xzcg-btn.is-active {
      border-color: var(--nyp-gold, #ebd094);
      background: linear-gradient(160deg, color-mix(in srgb, var(--nyp-gold, #e2c285) 34%, var(--nyp-bg1, #262013)), color-mix(in srgb, var(--nyp-bg2, #110e08) 94%, transparent));
      box-shadow: 0 0 10px color-mix(in srgb, var(--nyp-gold, #e2c285) 24%, transparent), inset 0 1px 0 rgba(255, 247, 226, 0.28);
      color: #fff7e2 !important;
      text-shadow: 0 1px 3px rgba(0, 0, 0, 0.92);
      font-weight: 700;
    }
    .dyw-xzcg-btn:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }
    .is-mobile-mode .dyw-xzcg-btn {
      min-height: 40px;
    }
    .dyw-xzcg-btn-row {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }

    /* Big-Screen Multi-Column Grid (Desktop 3-col / Mobile 1-col) */
    .dyw-xzcg-big-layout {
      display: grid;
      gap: 10px;
      width: 100%;
      flex: 1 1 auto;
      min-height: 0;
    }
    .is-desktop-mode .dyw-xzcg-big-layout {
      grid-template-columns: 172px minmax(0, 1fr);
      overflow: hidden;
    }
    .is-desktop-mode .dyw-xzcg-big-layout.has-drawer {
      grid-template-columns: 146px minmax(0, 1fr) 224px;
    }
    .is-mobile-mode .dyw-xzcg-big-layout {
      grid-template-columns: minmax(0, 1fr);
      overflow-y: auto;
    }
    .dyw-xzcg-big-col {
      display: flex;
      flex-direction: column;
      gap: 8px;
      min-height: 0;
      border-radius: 9px;
      border: 1px solid var(--nyp-border, rgba(226, 194, 133, 0.2));
      background: var(--nyp-card, rgba(11, 25, 23, 0.88));
      padding: 10px;
      overflow-y: auto;
      overflow-x: hidden;
    }
    .is-mobile-mode .dyw-xzcg-big-rail {
      display: none;
    }

    /* Left Immortal Rail inside Big-Screen Modal */
    .dyw-xzcg-rail-card {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 8px;
      border-radius: 8px;
      border: 1px solid var(--nyp-border, rgba(226, 194, 133, 0.22));
      background: linear-gradient(135deg, var(--nyp-bg2, rgba(20, 44, 40, 0.92)) 0%, var(--nyp-bg1, rgba(11, 26, 24, 0.94)) 100%);
      color: var(--nyp-ivory, var(--nyp-text-main, #f2e4c7));
      cursor: pointer;
      text-align: left;
      width: 100%;
    }
    .dyw-xzcg-rail-card:hover {
      border-color: var(--nyp-accent, rgba(235, 200, 130, 0.56));
    }

    /* Form controls inside SubModal or Big-Screen side drawer */
    .dyw-xzcg-modal {
      display: flex;
      flex-direction: column;
      gap: 10px;
      width: 100%;
      font-size: 12.5px;
      color: var(--nyp-ivory, var(--nyp-text-main, #ebe6dd));
    }
    .dyw-xzcg-field {
      display: flex;
      flex-direction: column;
      gap: 4px;
      width: 100%;
    }
    .dyw-xzcg-label {
      font-size: 12px;
      color: var(--nyp-muted, #b4c8c1);
      font-weight: 600;
    }
    .dyw-xzcg-field-input {
      width: 100%;
      min-height: 36px;
      padding: 6px 10px;
      border-radius: 7px;
      border: 1px solid color-mix(in srgb, var(--nyp-gold, #e2c285) 36%, transparent);
      background: color-mix(in srgb, var(--nyp-bg2, #07100f) 94%, transparent);
      color: var(--nyp-ivory, var(--nyp-ink, #f2eadb));
      font-size: 12.5px;
      outline: none;
      user-select: text;
      -webkit-user-select: text;
      pointer-events: auto;
    }
    .dyw-xzcg-field-input:focus {
      border-color: var(--nyp-gold, #e6c68a);
    }

    /* Accessible Custom Jade Dropdown (Zero native select elements) */
    .dyw-xzcg-cselect {
      position: relative;
      width: 100%;
      min-width: 0;
    }
    .dyw-xzcg-cselect-btn {
      width: 100%;
      min-height: 36px;
      padding: 6px 10px;
      border-radius: 8px;
      border: 1px solid color-mix(in srgb, var(--nyp-gold, #e2c285) 38%, transparent);
      background: linear-gradient(165deg, color-mix(in srgb, var(--nyp-bg1, #102421) 92%, transparent), color-mix(in srgb, var(--nyp-bg2, #071311) 96%, transparent));
      box-shadow: inset 0 1px 0 rgba(255, 243, 212, 0.08);
      color: var(--nyp-ivory, var(--nyp-ink, #f2eadb));
      font-size: 12.5px;
      font-weight: 600;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      text-align: left;
      cursor: pointer;
    }
    .dyw-xzcg-cselect-btn:hover:not(:disabled),
    .dyw-xzcg-cselect-btn.is-open {
      border-color: var(--nyp-gold, #e8ca8e);
      color: #fff7e2;
    }
    .dyw-xzcg-cselect-btn:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
    .dyw-xzcg-cselect-lbl {
      flex: 1 1 auto;
      min-width: 0;
      word-break: break-word;
      overflow-wrap: anywhere;
      line-height: 1.35;
    }
    .dyw-xzcg-cselect-caret {
      flex: 0 0 auto;
      color: var(--nyp-gold, #e6cb94);
      font-size: 12px;
      line-height: 1;
    }
    .dyw-xzcg-cselect-list {
      display: none;
      margin-top: 4px;
      max-height: 196px;
      overflow-y: auto;
      overflow-x: hidden;
      border-radius: 8px;
      border: 1px solid var(--nyp-gold, #e6cb94);
      background: linear-gradient(180deg, color-mix(in srgb, var(--nyp-bg1, #12211e) 96%, transparent) 0%, color-mix(in srgb, var(--nyp-bg2, #081210) 98%, transparent) 100%);
      box-shadow: 0 10px 24px rgba(0, 0, 0, 0.72);
      padding: 4px;
      flex-direction: column;
      gap: 3px;
    }
    .dyw-xzcg-cselect-list.is-open {
      display: flex;
    }
    .dyw-xzcg-cselect-opt {
      width: 100%;
      min-height: 32px;
      padding: 6px 9px;
      border-radius: 6px;
      border: 1px solid transparent;
      background: transparent;
      color: var(--nyp-ivory, var(--nyp-ink, #eef2ec));
      font-size: 12px;
      font-weight: 500;
      text-align: left;
      cursor: pointer;
      word-break: break-word;
      overflow-wrap: anywhere;
    }
    .dyw-xzcg-cselect-opt:hover {
      background: color-mix(in srgb, var(--nyp-gold, #e2c285) 14%, transparent);
      color: #fff7e2;
    }
    .dyw-xzcg-cselect-opt.is-selected {
      border-color: var(--nyp-gold, #e6c68a);
      background: color-mix(in srgb, var(--nyp-jade, #7fd1c7) 18%, color-mix(in srgb, var(--nyp-bg1, #122823) 90%, transparent));
      color: #fff7e2 !important;
      text-shadow: 0 1px 2px rgba(0, 0, 0, 0.9);
      font-weight: 700;
    }

    /* ResizeObserver Narrow-Container Guards (239 / 255 / 293 / 320px zero overflow) */
    .dyw-xzcg.is-narrow-320 {
      padding: 7px;
      gap: 6px;
    }
    .dyw-xzcg.is-narrow-320 .dyw-xzcg-header {
      padding: 6px 7px;
    }
    .dyw-xzcg.is-narrow-320 .dyw-xzcg-packet-card,
    .dyw-xzcg.is-narrow-320 .dyw-xzcg-treasure-card {
      padding: 8px 9px;
      gap: 7px;
    }
    .dyw-xzcg.is-narrow-260 {
      padding: 6px;
    }
    .dyw-xzcg.is-narrow-260 .dyw-xzcg-avatar {
      flex: 0 0 30px;
      width: 30px;
      height: 30px;
      font-size: 12.5px;
    }
    .dyw-xzcg.is-narrow-260 .dyw-xzcg-msg {
      gap: 6px;
    }
    .dyw-xzcg.is-narrow-260 .dyw-xzcg-packet-art,
    .dyw-xzcg.is-narrow-260 .dyw-xzcg-treasure-art {
      flex: 0 0 44px;
      width: 44px;
      height: 44px;
    }
    .dyw-xzcg.is-narrow-260 .dyw-xzcg-packet-body,
    .dyw-xzcg.is-narrow-260 .dyw-xzcg-treasure-body {
      flex: 1 1 100px;
    }
    .dyw-xzcg.is-narrow-260 .dyw-xzcg-input {
      flex: 1 1 96px;
      padding: 6px 9px;
    }
    .dyw-xzcg.is-narrow-260 .dyw-xzcg-send-btn {
      padding: 6px 10px;
    }
    .dyw-xzcg.is-narrow-260 .dyw-xzcg-tool-btn,
    .dyw-xzcg.is-narrow-260 .dyw-xzcg-switch-btn,
    .dyw-xzcg.is-narrow-260 .dyw-xzcg-btn {
      padding: 5px 8px;
    }
    .dyw-xzcg.is-narrow-260 .dyw-xzcg-capsule-btn {
      flex: 1 1 52px;
      padding: 4px 6px;
    }
    .dyw-xzcg-stones-mini {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(78px, 1fr));
      gap: 6px;
      width: 100%;
    }
    .dyw-xzcg-stone-pill {
      padding: 6px 8px;
      border-radius: 7px;
      border: 1px solid var(--nyp-topbar-border, rgba(226, 194, 133, 0.18));
      background: var(--nyp-bg1, rgba(7, 16, 15, 0.72));
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .dyw-xzcg-stone-num {
      font-size: 13px;
      font-weight: 700;
      color: var(--nyp-gold, #f4dfae);
      font-variant-numeric: tabular-nums;
    }
  `,

  getBadge(bridge) {
    const st = bridge.getWidgetState() || {};
    const pending = bridge.getPendingActions();
    if (pending.length > 0) return String(pending.length);
    const msgs = Array.isArray(st?.messages) ? st.messages : [];
    const unopened = msgs.filter((m) => m && m.type === 'redpacket' && !m.opened).length;
    if (unopened > 0) return String(unopened);
    const unread = Number(st?.unreadCount || 0);
    return unread > 0 ? String(unread) : null;
  },

  mount(rootEl, initialBridge, initialCtx) {
    let rawBridge = initialBridge;
    let liveCtx = initialCtx && typeof initialCtx === 'object' ? initialCtx : {};
    let lastHydratedPfSig = '';
    let isHydratingFromPf = false;
    let legacyBannerDeferred = false;
    let lastRecoverableSnapshot = null;
    let retryTarget = null;
    const captureTarget = () => rawBridge?.getBranchWriteTarget?.() || null;
    const stillCurrent = (target) => !target || captureTarget()?.key === target.key;
    let rootResizeObserver = null;
    const subPanelAbortCtrls = new Set();

    const isEffectiveRealHost = () =>
      isRealSillyTavernHost() ||
      Boolean(rawBridge?.isBranchIsolatedMode?.()) ||
      Boolean(resolveParallelFloorState(rootEl, liveCtx, rawBridge));

    const syncLiveParallelFloor = async (nextState) => {
      if (isHydratingFromPf) return { ok: true, skipped: true };
      const pf = resolveParallelFloorState(rootEl, liveCtx, rawBridge);
      if (!pf && !rawBridge?.isBranchIsolatedMode?.()) return { ok: true, passthrough: true };
      const target = captureTarget();
      const syncRes = await syncXzcgStateToParallelFloor(pf, nextState, rawBridge);
      if (!stillCurrent(target)) return { ok: false, status: 'stale' };
      if (!syncRes?.ok && !syncRes?.passthrough) {
        retryTarget = target;
        lastRecoverableSnapshot = syncRes?.recoverableSnapshot || pickXzcgParallelSnapshot(nextState);
      } else if (syncRes?.ok) {
        lastRecoverableSnapshot = null;
      }
      return syncRes;
    };

    const buildRealHostCleanSeed = (st = {}) => {
      const worldTime = String(unwrapVal(readLiveStatDataCompat(rawBridge)?.世界?.当前时间) || '戌时初');
      const shortTime = worldTime.split('·').pop()?.trim() || '戌时初';
      const existingLogs = Array.isArray(st.inboxLogs) ? st.inboxLogs : [];
      const liveAnchor = resolveLiveChatAndFloor(null, st);
      const existingMsgs = Array.isArray(st.messages) ? st.messages.filter(Boolean) : [];
      const initialMessages =
        existingMsgs.length > 0
          ? existingMsgs.slice(-40)
          : [
              {
                id: 'sys_welcome_real',
                type: 'system',
                text: '✦ 诸天聊天群灵网已接通，静候道友发言，或前往「世界」刷新诸天悬赏。',
              },
            ];
      return {
        initialized: true,
        isRealHostSeed: true,
        activeChannel: st.activeChannel || 'chat',
        rosterExpanded: Boolean(st.rosterExpanded),
        lotusOpen: Boolean(st.lotusOpen),
        sendModePref: resolveSendModePref(st),
        bufferOnly: Boolean(st.bufferOnly),
        awaitingReply: Boolean(st.awaitingReply),
        awaitingSince: Number(st.awaitingSince || 0),
        points: Number.isFinite(Number(st.points)) ? Number(st.points) : 0,
        lastSignInTime: String(st.lastSignInTime || ''),
        unreadCount: Number.isFinite(Number(st.unreadCount)) ? Math.max(0, Number(st.unreadCount)) : 0,
        memberCount: Number.isFinite(Number(st.memberCount)) ? Number(st.memberCount) : 128,
        messages: initialMessages,
        bounties: Array.isArray(st.bounties) ? st.bounties : [],
        dynamicMembers: Array.isArray(st.dynamicMembers) ? st.dynamicMembers : [],
        inboxLogs:
          existingLogs.length > 0
            ? existingLogs.slice(0, 24)
            : [
                {
                  id: 'init_log_real',
                  time: shortTime,
                  text: '已连通「诸天聊天群」灵网，静候诸天传讯。',
                },
              ],
        pendingRefunds: Array.isArray(st.pendingRefunds) ? [...st.pendingRefunds] : [],
        floorSnapshots:
          st.floorSnapshots && typeof st.floorSnapshots === 'object' ? { ...st.floorSnapshots } : {},
        floorLedgers:
          st.floorLedgers && typeof st.floorLedgers === 'object' ? { ...st.floorLedgers } : {},
        ingestedMainSwipes:
          st.ingestedMainSwipes && typeof st.ingestedMainSwipes === 'object'
            ? { ...st.ingestedMainSwipes }
            : {},
        lastKnownChatId: liveAnchor.chatId,
        lastKnownFloor: liveAnchor.floorNum,
        settlementReceipts: normalizeSettlementReceipts(st.settlementReceipts),
        rollbacks: Array.isArray(st.rollbacks) ? [...st.rollbacks] : [],
      };
    };

    const makeBridgeProxy = (b) => {
      if (!b || typeof b !== 'object') return b;
      const proxyTarget = Object.create(b);
      return new Proxy(proxyTarget, {
        get(_target, prop) {
          if (prop === 'setWidgetState' && typeof b.setWidgetState === 'function') {
            return (updater) => {
              const wrappedUpdater =
                typeof updater === 'function' && isEffectiveRealHost()
                  ? (prev) => {
                      const base = prev && prev.initialized ? prev : buildRealHostCleanSeed(prev || {});
                      return updater(base);
                    }
                  : updater;
              const res = b.setWidgetState(wrappedUpdater);
              void syncLiveParallelFloor(res);
              return res;
            };
          }
          const val = Reflect.get(b, prop, b);
          return typeof val === 'function' ? val.bind(b) : val;
        },
      });
    };

    let bridge = makeBridgeProxy(rawBridge);

    const hydrateFromParallelFloor = () => {
      const pf = resolveParallelFloorState(rootEl, liveCtx, rawBridge);
      if (!pf || typeof pf !== 'object') return;
      const pfSig = `${String(pf.chatId || 'default')}::${Number(pf.floorIdx ?? -1)}::${Number(pf.swipeId ?? 0)}::${Number(pf.qiyunSourceFloorIdx ?? -1)}`;
      const branchChanged = pfSig !== lastHydratedPfSig;
      lastHydratedPfSig = pfSig;

      // When bridge layer handles branch coordination (isolated or 1C passthrough),
      // NEVER copy or wipe chatMetadata during read/mount!
      if (typeof rawBridge?.isBranchIsolatedMode === 'function') {
        if (branchChanged) {
          lastRecoverableSnapshot = null;
        }
        return;
      }

      const pfSnap = pf?.qiyun?.widgets?.[WIDGET_ID];
      isHydratingFromPf = true;
      try {
        if (!pfSnap || typeof pfSnap !== 'object' || Array.isArray(pfSnap)) {
          if (branchChanged && pf?.qiyun && typeof pf.qiyun === 'object') {
            rawBridge.setWidgetState(() => buildRealHostCleanSeed({}));
          }
          return;
        }
        if (!branchChanged) return;
        rawBridge.setWidgetState((prev) => ({
          ...(prev && typeof prev === 'object' ? prev : {}),
          ...clonePlainData(pfSnap),
          initialized: true,
        }));
      } catch (err) {
        console.warn('[xiuzhen-chat-group] hydrateFromParallelFloor failed:', err);
      } finally {
        isHydratingFromPf = false;
      }
    };

    const applyNarrowWidthClasses = (width) => {
      const host = rootEl?.querySelector?.('.dyw-xzcg');
      if (!host) return;
      const w = Number(width || rootEl?.clientWidth || 0);
      if (!w) return;
      host.classList.toggle('is-narrow-320', w <= 330);
      host.classList.toggle('is-narrow-260', w <= 270);
    };

    const attachResizeObserver = () => {
      if (rootResizeObserver || typeof ResizeObserver !== 'function' || !rootEl) return;
      try {
        rootResizeObserver = new ResizeObserver((entries) => {
          const rectW = entries?.[0]?.contentRect?.width || rootEl.clientWidth || 0;
          applyNarrowWidthClasses(rectW);
        });
        rootResizeObserver.observe(rootEl);
      } catch (err) {
        console.warn('[xiuzhen-chat-group] ResizeObserver attach failed:', err);
      }
    };

    const createXzcgCustomSelect = (docRef, opts = {}) => {
      const options = (Array.isArray(opts.options) ? opts.options : []).map((o) =>
        o && typeof o === 'object'
          ? { value: String(o.value ?? ''), label: String(o.label ?? o.value ?? '') }
          : { value: String(o ?? ''), label: String(o ?? '') }
      );
      let currentValue =
        opts.value !== undefined && opts.value !== null
          ? String(opts.value)
          : options[0]?.value ?? '';
      let isOpen = false;
      const isDisabled = Boolean(opts.disabled);
      const onChange = typeof opts.onChange === 'function' ? opts.onChange : null;

      const ctrl = new AbortController();
      const { signal } = ctrl;
      subPanelAbortCtrls.add(ctrl);

      const wrap = docRef.createElement('div');
      wrap.className = 'dyw-xzcg-cselect';
      if (opts.fieldName) wrap.setAttribute('data-cselect-field', opts.fieldName);

      const hiddenInput = docRef.createElement('input');
      hiddenInput.type = 'hidden';
      if (opts.fieldName) hiddenInput.setAttribute('data-f', opts.fieldName);
      hiddenInput.value = currentValue;

      const btn = docRef.createElement('button');
      btn.type = 'button';
      btn.className = 'dyw-xzcg-cselect-btn';
      btn.setAttribute('aria-haspopup', 'listbox');
      btn.setAttribute('aria-expanded', 'false');
      btn.setAttribute('aria-label', String(opts.ariaLabel || '下拉选择'));
      btn.disabled = isDisabled;

      const list = docRef.createElement('div');
      list.className = 'dyw-xzcg-cselect-list';
      list.setAttribute('role', 'listbox');
      list.setAttribute('aria-label', String(opts.ariaLabel || '下拉选择'));

      wrap.append(hiddenInput, btn, list);

      const renderCtrl = () => {
        const active = options.find((o) => o.value === currentValue) || options[0] || null;
        if (active && active.value !== currentValue) {
          currentValue = active.value;
          hiddenInput.value = currentValue;
        }
        btn.classList.toggle('is-open', isOpen);
        btn.setAttribute('aria-expanded', String(isOpen));
        btn.innerHTML = `<span class="dyw-xzcg-cselect-lbl">${esc(active ? active.label : '请选择')}</span><span class="dyw-xzcg-cselect-caret" aria-hidden="true">${isOpen ? '▲' : '▼'}</span>`;
        list.classList.toggle('is-open', isOpen);
        list.innerHTML = options
          .map((o) => {
            const selected = o.value === currentValue;
            return `<button type="button" class="dyw-xzcg-cselect-opt${selected ? ' is-selected' : ''}" role="option" aria-selected="${selected ? 'true' : 'false'}" data-opt-val="${esc(o.value)}">${esc(o.label)}</button>`;
          })
          .join('');
      };

      const setOpen = (nextOpen, focusBtn = false) => {
        if (isDisabled && nextOpen) return;
        isOpen = Boolean(nextOpen);
        renderCtrl();
        if (!isOpen && focusBtn) btn.focus?.();
      };

      const pickValue = (nextVal) => {
        const strVal = String(nextVal ?? '');
        const changed = strVal !== currentValue;
        currentValue = strVal;
        hiddenInput.value = currentValue;
        isOpen = false;
        renderCtrl();
        if (changed && onChange) onChange(currentValue);
      };

      btn.addEventListener(
        'click',
        (ev) => {
          ev.stopPropagation();
          setOpen(!isOpen);
        },
        { signal }
      );

      list.addEventListener(
        'click',
        (ev) => {
          const optBtn = ev.target?.closest?.('[data-opt-val]');
          if (!optBtn) return;
          ev.stopPropagation();
          pickValue(optBtn.getAttribute('data-opt-val') ?? '');
          btn.focus?.();
        },
        { signal }
      );

      wrap.addEventListener(
        'keydown',
        (ev) => {
          if (ev.isComposing || ev.keyCode === 229) {
            ev.stopPropagation();
            return;
          }
          if (ev.key === 'Escape') {
            if (isOpen) {
              ev.preventDefault();
              ev.stopPropagation();
              setOpen(false, true);
            }
            return;
          }
          ev.stopPropagation();
          if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
            ev.preventDefault();
            if (!options.length) return;
            const idx = Math.max(0, options.findIndex((o) => o.value === currentValue));
            const nextIdx = (idx + (ev.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length;
            if (!isOpen) setOpen(true);
            else pickValue(options[nextIdx].value);
          }
        },
        { signal }
      );

      const outsideTarget = opts.eventRoot || docRef;
      outsideTarget.addEventListener(
        'pointerdown',
        (ev) => {
          if (!isOpen) return;
          const path = typeof ev.composedPath === 'function' ? ev.composedPath() : null;
          if (path ? path.includes(wrap) : wrap.contains(ev.target)) return;
          setOpen(false, false);
        },
        { capture: true, signal }
      );

      renderCtrl();
      return {
        el: wrap,
        getValue: () => currentValue,
        destroy: () => {
          ctrl.abort();
          subPanelAbortCtrls.delete(ctrl);
        },
      };
    };

    const disposeSubPanelDropdowns = () => {
      for (const ctrl of Array.from(subPanelAbortCtrls)) {
        try {
          ctrl.abort();
        } catch (err) {
          console.warn('[xiuzhen-chat-group] subpanel dropdown cleanup failed:', err);
        }
        subPanelAbortCtrls.delete(ctrl);
      }
    };

    hydrateFromParallelFloor();
    const STONE_KEYS = ['下品灵石', '中品灵石', '上品灵石', '极品灵石', '仙灵石'];
    const inFlightOps = new Set();
    const withOpLock = async (lockKey, fn) => {
      if (inFlightOps.has(lockKey)) return false;
      inFlightOps.add(lockKey);
      try {
        return await fn();
      } finally {
        inFlightOps.delete(lockKey);
      }
    };

    const CORE_MEMBERS = [
      {
        name: '荒天帝',
        title: '仙帝',
        realm: '独断万古·仙帝',
        sect: '九天十地·荒天庭',
        bio: '少年意气犹存的独断万古大佬，爱护短、聊起越阶搏杀与破境最有兴致。',
        glyph: '荒',
      },
      {
        name: '叶天帝',
        title: '天帝',
        realm: '红尘仙·天庭之主',
        sect: '遮天宇宙·天庭',
        bio: '天庭之主，嘴毒善察人心，专挑局势漏洞与拆穿对手虚张声势。',
        glyph: '叶',
      },
      {
        name: '狠人大帝',
        title: '女帝',
        realm: '红尘仙·荒古女帝',
        sect: '荒古禁地',
        bio: '清冷孤傲、惜字如金，寻常潜水，唯见逆天资质或深重执念方吐一语。',
        glyph: '狠',
      },
      {
        name: '无始大帝',
        title: '大帝',
        realm: '仙道绝巅·背对众生',
        sect: '紫山·无始道统',
        bio: '沉稳少言的紫山道尊，擅长阵法封禁与一语点破强敌死穴。',
        glyph: '始',
      },
      {
        name: '韩天尊',
        title: '道祖',
        realm: '时间道祖·大罗巅峰',
        sect: '人界·黄枫谷旧脉',
        bio: '老辣务实的利己派老怪，专精丹宝估价砍价与绝境止损保命。',
        glyph: '韩',
      },
      {
        name: '九天玄女',
        title: '真仙',
        realm: '真仙后期',
        sect: '瑶池仙宫',
        bio: '温雅通透的仙宫前辈，善调解群内拌嘴、指点阵道与女修心性。',
        glyph: '玄',
      },
      {
        name: '炎帝·萧炎',
        title: '炎帝',
        realm: '斗帝·无尽火域主宰',
        sect: '无尽火域',
        bio: '豪爽护短的炼药宗师，聊到异火、炼丹与以弱胜强最爱冒头支招。',
        glyph: '炎',
      },
      {
        name: '白前辈',
        title: '尊者',
        realm: '九洲一号群·伪九品劫仙',
        sect: '九洲一号群',
        bio: '颜霸欧皇，性情温润却脑洞离谱，爱折腾奇葩法宝并顺手把话题带歪。',
        glyph: '白',
      },
      {
        name: '霸宋·宋书航',
        title: '玄圣',
        realm: '现世圣人·霸宋玄圣',
        sect: '九洲一号群',
        bio: '顶着霸气道号的现代吐槽脑回路，渡劫受苦专业户，专治各种装逼社死。',
        glyph: '宋',
      },
      {
        name: '王林',
        title: '古神',
        realm: '踏天境·顺为凡逆则仙',
        sect: '洞府界·仙逆',
        bio: '冷厉护短的杀伐派大佬，言辞极简沉重，遇血仇、魂幡或生死执念必发声。',
        glyph: '林',
      },
      {
        name: '方源',
        title: '尊者',
        realm: '九转炼道尊者',
        sect: '蛊界·天地一家大爱盟',
        bio: '彻底冷静的利益算计派，专泼冷水拆穿道德陷阱，偶尔抛出极毒辣的破局狠计。',
        glyph: '方',
      },
      {
        name: '孟奇',
        title: '元始',
        realm: '彼岸巨头·元始天尊',
        sect: '真实界·六道轮回',
        bio: '熟稔诸天布局的江湖侠客，爱推演因果走向、拆解幕后黑手套路。',
        glyph: '孟',
      },
    ];

    const CROSS_REALM_SUMMON_DOMAINS = [
      '洪荒上古仙侠',
      '现代都市修真',
      '异火玄幻高武',
      '剑道古武江湖',
      '诡秘克苏鲁奇幻',
      '仙朝帝王权谋',
      '诸天绝色女修仙子',
      '万界魔道奇诡散修',
    ];

    const QUICK_PHRASES = [
      '@炎帝·萧炎 萧大佬，下界炼丹控火可有巧劲指点一二？',
      '@方源 眼下遇着两难死局，前辈帮我算算怎样利益最大化？',
      '@白前辈 白大佬最近又鼓捣出什么稀奇法宝啦？',
      '刚破一个小关，诸天各位前辈今日可有什么新鲜见闻或出货？',
    ];

    const DEFAULT_MESSAGES = [
      {
        id: 'seed_msg_1',
        type: 'text',
        sender: '荒天帝',
        rank: '仙帝',
        time: '戌时初',
        text: '刚在界海边烤了头太古遗种，群里哪个小友在线？吹两句牛，本帝心情好再撒波雷劫液造化红包！',
      },
      {
        id: 'seed_pkt_1',
        type: 'redpacket',
        sender: '叶天帝',
        rank: '天帝',
        time: '戌时初',
        packetTitle: '天庭造化红包',
        packetMode: 'lucky',
        targetName: '',
        rewardItem: '下品灵石',
        rewardQty: 120,
        bonusItem: '悟道古茶叶',
        bonusQty: 1,
        opened: false,
        claims: [
          { name: '韩天尊', detail: '88 下品灵石' },
          { name: '荒天帝', detail: '106 下品灵石' },
        ],
      },
      {
        id: 'seed_trs_1',
        type: 'treasure',
        sender: '无始大帝',
        rank: '大帝',
        time: '戌时一刻',
        treasureName: '无始道纹剑胎 · 鉴宝灵卡',
        itemName: '无始道纹剑胎',
        itemKind: '器物',
        grade: '天阶极品',
        artifactType: '剑胚',
        costStone: '上品灵石',
        costQty: 2,
        desc: '沾染一丝无始钟先天道韵的奇异剑胚，温养百年可引动时间剑意。',
        exchanged: false,
      },
    ];

    const DEFAULT_BOUNTIES = [
      {
        id: 'bounty_1',
        publisher: '韩天尊',
        rank: '道祖',
        title: '求购千年寒潭玉露',
        costItem: '寒潭玉露',
        costQty: 1,
        rewardKind: '功法',
        rewardName: '青元剑诀残卷',
        rewardDesc: '韩天尊珍藏的跨界剑道残篇，研习可大幅增幅本命飞剑威力。',
        rewardStone: '下品灵石',
        rewardStoneQty: 220,
        done: false,
      },
      {
        id: 'bounty_2',
        publisher: '荒天帝',
        rank: '仙帝',
        title: '界海十凶雷羽易物',
        costItem: '中品灵石',
        costQty: 10,
        rewardKind: '器物',
        rewardName: '真凰雷火羽',
        rewardDesc: '自太古十凶遗迹拾得的真凰宝羽，护身焚邪、引动天雷两相宜。',
        rewardStone: '',
        rewardStoneQty: 0,
        done: false,
      },
      {
        id: 'bounty_3',
        publisher: '叶天帝',
        rank: '天帝',
        title: '天庭丹阁急收青灵凝元丹',
        costItem: '青灵凝元丹',
        costQty: 1,
        rewardKind: '灵石',
        rewardName: '上品灵石',
        rewardDesc: '叶天帝替天庭小辈高价收购基础灵丹，溢价回馈上品灵石并赠 40 群积分。',
        rewardStone: '上品灵石',
        rewardStoneQty: 4,
        rewardPoints: 40,
        done: false,
      },
    ];

    const POINTS_SHOP = [
      {
        id: 'pts_talisman',
        name: '九转护心符',
        costPoints: 30,
        kind: '储物袋',
        desc: '仙盟秘制护心玄符，危急关头可稳固道心。',
      },
      {
        id: 'pts_stone',
        name: '上品灵石 ×2',
        costPoints: 45,
        kind: '灵石',
        stoneKey: '上品灵石',
        qty: 2,
        desc: '以群积分兑换两枚高纯度上品灵石。',
      },
      {
        id: 'pts_art',
        name: '太清养神诀',
        costPoints: 60,
        kind: '功法',
        desc: '群主亲授神识吐纳法门，常修可令神念澄明。',
      },
    ];

    // Pure SVG <path> art assets (zero external URLs, zero <text> below 12px)
    const SVG_POUCH = `
      <svg viewBox="0 0 64 64" width="54" height="54" aria-hidden="true">
        <defs>
          <radialGradient id="dywXzcgPouch" cx="38%" cy="35%" r="65%">
            <stop offset="0%" stop-color="#f25738"/>
            <stop offset="55%" stop-color="#b91e19"/>
            <stop offset="100%" stop-color="#6b0d0c"/>
          </radialGradient>
        </defs>
        <path d="M23 14 C25 8 39 8 41 14 L38 21 L26 21 Z" fill="#d99a3e" stroke="#fce2a6" stroke-width="1.5"/>
        <path d="M22 22 C11 28 9 47 18 55 C25 60 39 60 46 55 C55 47 53 28 42 22 Z" fill="url(#dywXzcgPouch)" stroke="#f5cf84" stroke-width="1.8"/>
        <path d="M21 23 Q32 27 43 23" fill="none" stroke="#fce2a6" stroke-width="2.5" stroke-linecap="round"/>
        <path d="M32 31 L39 39 L32 47 L25 39 Z" fill="none" stroke="#f8d88d" stroke-width="1.8"/>
        <circle cx="32" cy="39" r="3" fill="#fce2a6"/>
      </svg>
    `;

    const SVG_SWORD = `
      <svg viewBox="0 0 72 56" width="62" height="48" aria-hidden="true">
        <defs>
          <linearGradient id="dywXzcgBlade" x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stop-color="#2ea3b8"/>
            <stop offset="55%" stop-color="#8bf7ff"/>
            <stop offset="100%" stop-color="#ffffff"/>
          </linearGradient>
        </defs>
        <path d="M10 46 C22 40 44 26 62 10" fill="none" stroke="rgba(120,240,255,0.35)" stroke-width="9" stroke-linecap="round"/>
        <path d="M19 42 L59 9 L53 19 L23 45 Z" fill="url(#dywXzcgBlade)" stroke="#d9fcff" stroke-width="1"/>
        <path d="M17 34 L27 45" stroke="#f0cd87" stroke-width="3" stroke-linecap="round"/>
        <path d="M12 49 L21 40" stroke="#c89a4d" stroke-width="3.2" stroke-linecap="round"/>
        <circle cx="11" cy="50" r="2.6" fill="#f7e2b2"/>
      </svg>
    `;

    const SVG_USERS = `
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="#ecd094" stroke-width="1.8" aria-hidden="true">
        <circle cx="9" cy="8" r="3.2"/>
        <path d="M3.5 18.5 C4 14.8 14 14.8 14.5 18.5" stroke-linecap="round"/>
        <circle cx="16.2" cy="9.2" r="2.5"/>
        <path d="M15 15.2 C18.2 15.4 20.4 16.8 20.8 18.5" stroke-linecap="round"/>
      </svg>
    `;

    const SVG_LOTUS = `
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#f2d699" stroke-width="1.6" aria-hidden="true">
        <path d="M12 4 C14.5 8 14.5 13 12 17 C9.5 13 9.5 8 12 4 Z" fill="rgba(242,214,153,0.2)"/>
        <path d="M12 17 C8 16 5 12.5 5 8.5 C8.5 9.5 10.8 12.5 12 17 Z"/>
        <path d="M12 17 C16 16 19 12.5 19 8.5 C15.5 9.5 13.2 12.5 12 17 Z"/>
        <path d="M4 18.5 Q12 20.5 20 18.5" stroke-linecap="round"/>
      </svg>
    `;

    const SVG_SEND = `
      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
        <path d="M21 3 L10 14"/>
        <path d="M21 3 L14 21 L10 14 L3 10 Z"/>
      </svg>
    `;

    const esc = (raw) =>
      String(raw ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

    const unwrapVal = unwrapMvuVal;

    const getBagQty = (stat, key) => readAssetQty(stat, key);

    const getHostOutputMode = () => {
      try {
        const mode =
          (typeof bridge?.getOutputMode === 'function' ? bridge.getOutputMode() : '') ||
          liveCtx?.outputMode ||
          'main-chat';
        return mode === 'extra-api' ? 'extra-api' : 'main-chat';
      } catch (err) {
        console.warn('[xiuzhen-chat-group] getOutputMode failed:', err);
        return 'main-chat';
      }
    };

    const resolveSendModePref = (st) => {
      if (st?.sendModePref === 'immediate' || st?.sendModePref === 'buffer' || st?.sendModePref === 'auto') {
        return st.sendModePref;
      }
      if (st?.bufferOnly === true) return 'buffer';
      return 'auto';
    };

    const resolveEffectiveImmediate = (st) => {
      const pref = resolveSendModePref(st);
      if (pref === 'immediate') return true;
      if (pref === 'buffer') return false;
      return getHostOutputMode() === 'extra-api';
    };

    const resolveIsMobile = () => {
      if (typeof liveCtx?.isMobileMode === 'boolean') return liveCtx.isMobileMode;
      const hostWrap = rootEl.closest?.('.nyp-wrap');
      if (hostWrap) return hostWrap.classList.contains('is-mobile-mode');
      return Boolean(typeof bridge?.isMobile === 'function' ? bridge.isMobile() : bridge?.isMobile);
    };

    const ensureState = () => {
      const st = bridge.getWidgetState() || {};
      if (st.initialized) {
        if (st.awaitingReply && Date.now() - Number(st.awaitingSince || 0) > 180000) {
          return bridge.setWidgetState((prev) => ({
            ...prev,
            awaitingReply: false,
            awaitingSince: 0,
          }));
        }
        return st;
      }
      const realHost = isEffectiveRealHost();
      const worldTime = String(unwrapVal(readLiveStatDataCompat(bridge)?.世界?.当前时间) || '戌时初');
      const shortTime = worldTime.split('·').pop()?.trim() || '戌时初';
      const existingLogs = Array.isArray(st.inboxLogs) ? st.inboxLogs : [];
      const liveAnchor = resolveLiveChatAndFloor(null, st);

      if (realHost) {
        // Return clean initial view state WITHOUT writing to chatMetadata or floor on read/mount!
        return buildRealHostCleanSeed(st);
      }

      const existingMsgs = Array.isArray(st.messages)
        ? st.messages.filter((m) => m && !DEFAULT_MESSAGES.some((d) => d.id === m.id))
        : [];
      const seeded = {
        initialized: true,
        isRealHostSeed: false,
        activeChannel: st.activeChannel || 'chat',
        rosterExpanded: Boolean(st.rosterExpanded),
        lotusOpen: Boolean(st.lotusOpen),
        sendModePref: resolveSendModePref(st),
        bufferOnly: Boolean(st.bufferOnly),
        awaitingReply: Boolean(st.awaitingReply),
        awaitingSince: Number(st.awaitingSince || 0),
        points: Number.isFinite(Number(st.points)) ? Number(st.points) : 80,
        lastSignInTime: String(st.lastSignInTime || ''),
        unreadCount: Math.max(1, Number(st.unreadCount || 0)),
        memberCount: Number.isFinite(Number(st.memberCount)) ? Number(st.memberCount) : 128,
        messages: [...DEFAULT_MESSAGES, ...existingMsgs].slice(-40),
        bounties: Array.isArray(st.bounties) && st.bounties.length > 0 ? st.bounties : DEFAULT_BOUNTIES,
        inboxLogs: [
          ...existingLogs,
          {
            id: 'init_log',
            time: '戌时初',
            text: '已连通诸天万界「真·诸天聊天群」，荒天帝正在吹水，叶天帝刚发出天庭造化红包。',
          },
        ].slice(0, 24),
        pendingRefunds: Array.isArray(st.pendingRefunds) ? [...st.pendingRefunds] : [],
        floorSnapshots:
          st.floorSnapshots && typeof st.floorSnapshots === 'object' ? { ...st.floorSnapshots } : {},
        floorLedgers:
          st.floorLedgers && typeof st.floorLedgers === 'object' ? { ...st.floorLedgers } : {},
        ingestedMainSwipes:
          st.ingestedMainSwipes && typeof st.ingestedMainSwipes === 'object'
            ? { ...st.ingestedMainSwipes }
            : {},
        lastKnownChatId: liveAnchor.chatId,
        lastKnownFloor: liveAnchor.floorNum,
        settlementReceipts: normalizeSettlementReceipts(st.settlementReceipts),
        rollbacks: Array.isArray(st.rollbacks) ? [...st.rollbacks] : [],
      };
      return bridge.setWidgetState(seeded);
    };

    // Local runtime state for Big-Screen Modal anti-collision routing, waiting guard & MVU reprocess handshake
    let bigScreenOpen = false;
    let bigScreenBodyEl = null;
    let bigScreenPanel = null; // null | { kind: 'send-packet' | 'show-treasure' | 'packet-detail' | 'treasure-detail' | 'member-card', data?: any }
    let bigScreenEscHandler = null;
    let draftInputValue = '';
    let isDispatchingImmediate = false;
    let awaitingReplyTimer = null;
    let localMvuUpdateLock = false;
    let mvuLockSafetyTimer = null;
    let mvuUpdateOrigin = null; // null | { scopedKey, floorNum, swipeId, mode: 'wiped-base' | 'with-ledger', mergedInMemory: boolean, hostReprocessActive: boolean }
    let mvuVerifyTimer = null;
    let boundMvuChannelKey = '';
    let boundCustomEvents = false;
    const runtimeUnsubscribers = [];
    const handledCustomEvents = typeof WeakSet !== 'undefined' ? new WeakSet() : null;

    const resolveViewState = (st = null) => {
      const pf = resolveParallelFloorState(rootEl, liveCtx, rawBridge);
      const chatKey = String(pf?.chatId || st?.lastKnownChatId || 'default').trim() || 'default';
      return getXzcgViewState(chatKey, st);
    };

    const getAllRosterMembers = (stat, portraitCache = null) => {
      const st = ensureState();
      const list = CORE_MEMBERS.map((m) => ({
        ...m,
        source: '诸天群友',
        bondText: '群内道友',
        portraitUrl: '',
      }));
      const dynList = Array.isArray(st?.dynamicMembers) ? st.dynamicMembers : [];
      for (const dm of dynList) {
        if (!dm || typeof dm !== 'object') continue;
        const dName = String(dm.name || '').trim();
        if (!dName || list.some((x) => x.name === dName)) continue;
        list.push({
          name: dName,
          title: String(dm.title || '跨界大能').trim(),
          realm: String(dm.realm || '未知大能').trim(),
          sect: String(dm.sect || '诸天跨界').trim(),
          bio: String(dm.bio || '经诸天摇人入群的跨界道友。').trim(),
          glyph: dName.slice(0, 1),
          source: '新邀跨界',
          bondText: '诸天新友',
          portraitUrl: '',
        });
      }
      const addFromStat = (record, groupLabel, bondKey) => {
        if (!record || typeof record !== 'object') return;
        for (const [name, raw] of Object.entries(record)) {
          if (!name || name.startsWith('$')) continue;
          const info = unwrapVal(raw);
          if (!info || typeof info !== 'object') continue;
          if (isDisallowedRosterEntity(stat, name, info)) continue;
          if (list.some((x) => x.name === name)) continue;
          let resolved = null;
          if (portraitCache && portraitCache.has(name)) {
            resolved = portraitCache.get(name);
          } else {
            resolved = bridge.resolvePortrait?.(name, { statData: stat }) || {};
            if (portraitCache) portraitCache.set(name, resolved);
          }
          list.push({
            name,
            title: groupLabel,
            realm: String(unwrapVal(info.境界) || '未知境界'),
            sect: String(unwrapVal(info.头衔) || unwrapVal(info.背景) || groupLabel),
            bio: String(unwrapVal(info.性格) || unwrapVal(info.描述) || '同界同行道友。'),
            glyph: name.slice(0, 1),
            source: groupLabel,
            bondText: `${bondKey} ${String(unwrapVal(info[bondKey]) ?? '—')}`,
            portraitUrl: resolved.url || '',
          });
        }
      };
      addFromStat(unwrapVal(stat?.道侣), '道侣', '亲密');
      addFromStat(unwrapVal(stat?.人物), '人物', '好感');
      return list;
    };

    const recordPendingRefund = (refundEntry, logText, explicitAnchor = null) => {
      const worldTime = String(unwrapVal(readLiveStatDataCompat(bridge)?.世界?.当前时间) || '方才');
      const shortTime = worldTime.split('·').pop()?.trim() || '方才';
      bridge.setWidgetState((prev) => {
        const anchor = explicitAnchor || resolveLiveChatAndFloor(null, prev);
        const nextSnapshots =
          prev?.floorSnapshots && typeof prev.floorSnapshots === 'object'
            ? { ...prev.floorSnapshots }
            : {};
        nextSnapshots[anchor.scopedKey] = [
          ...(Array.isArray(nextSnapshots[anchor.scopedKey]) ? nextSnapshots[anchor.scopedKey] : []),
          refundEntry,
        ];
        const nextLogs = Array.isArray(prev?.inboxLogs) ? [...prev.inboxLogs] : [];
        if (logText) {
          nextLogs.unshift({
            id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
            time: shortTime,
            text: logText,
          });
        }
        return {
          ...prev,
          floorSnapshots: nextSnapshots,
          lastKnownChatId: anchor.chatId,
          lastKnownFloor: anchor.floorNum,
          inboxLogs: nextLogs.slice(0, 24),
        };
      });
    };

    // Positive per-floor asset ledger for atomic in-memory merge during MVU / host reprocess
    const recordFloorLedger = ({
      anchor,
      baseStatBefore,
      afterStat,
      netBagDeltas = {},
      grantedArtifacts = {},
      grantedArts = {},
    }) => {
      if (!anchor) return;
      bridge.setWidgetState((prev) => {
        const prevLedgers =
          prev?.floorLedgers && typeof prev.floorLedgers === 'object' ? { ...prev.floorLedgers } : {};
        const existing = prevLedgers[anchor.scopedKey];
        const sameSwipe = existing && Number(existing.swipeId) === Number(anchor.swipeId);
        const nextLedger = sameSwipe
          ? {
              ...existing,
              baseBag: { ...(existing.baseBag || {}) },
              netBagDeltas: { ...(existing.netBagDeltas || {}) },
              expectedBag: { ...(existing.expectedBag || {}) },
              grantedArtifacts: { ...(existing.grantedArtifacts || {}) },
              grantedArts: { ...(existing.grantedArts || {}) },
              updatedAt: Date.now(),
            }
          : {
              chatId: anchor.chatId,
              floorNum: anchor.floorNum,
              swipeId: anchor.swipeId,
              baseBag: {},
              netBagDeltas: {},
              expectedBag: {},
              grantedArtifacts: {},
              grantedArts: {},
              updatedAt: Date.now(),
            };

        for (const [k, rawDelta] of Object.entries(netBagDeltas || {})) {
          const delta = Math.trunc(Number(rawDelta || 0));
          if (!delta) continue;
          if (!(k in nextLedger.baseBag)) {
            nextLedger.baseBag[k] = readAssetQty(baseStatBefore, k);
          }
          nextLedger.netBagDeltas[k] = (Number(nextLedger.netBagDeltas[k]) || 0) + delta;
          nextLedger.expectedBag[k] = readAssetQty(afterStat, k);
        }
        for (const [name, obj] of Object.entries(grantedArtifacts || {})) {
          if (name && obj) nextLedger.grantedArtifacts[name] = clonePlainData(obj);
        }
        for (const [name, obj] of Object.entries(grantedArts || {})) {
          if (name && obj) nextLedger.grantedArts[name] = clonePlainData(obj);
        }

        prevLedgers[anchor.scopedKey] = nextLedger;
        // Keep most recent 12 floors to avoid unbounded state growth
        const keys = Object.keys(prevLedgers);
        if (keys.length > 12) {
          keys
            .sort((a, b) => Number(prevLedgers[a]?.updatedAt || 0) - Number(prevLedgers[b]?.updatedAt || 0))
            .slice(0, keys.length - 12)
            .forEach((oldKey) => {
              delete prevLedgers[oldKey];
            });
        }
        return {
          ...prev,
          floorLedgers: prevLedgers,
          lastKnownChatId: anchor.chatId,
          lastKnownFloor: anchor.floorNum,
        };
      });
    };

    const appendMessage = (msg) => {
      bridge.setWidgetState((prev) => {
        const msgs = Array.isArray(prev?.messages) ? [...prev.messages] : [];
        msgs.push(msg);
        return {
          ...prev,
          messages: msgs.slice(-40),
        };
      });
    };

    const clearAwaitingTimer = () => {
      if (awaitingReplyTimer !== null) {
        clearTimeout(awaitingReplyTimer);
        awaitingReplyTimer = null;
      }
    };

    const isWaitingImmediateReply = () => {
      const st = ensureState();
      return Boolean(isDispatchingImmediate || st.awaitingReply);
    };

    const scrollFeedToBottom = (scopeEl) => {
      if (!scopeEl) return;
      const applyScroll = () => {
        const feedEl = scopeEl.querySelector('[data-chat-feed="1"]');
        if (feedEl) {
          feedEl.scrollTop = feedEl.scrollHeight;
        }
      };
      applyScroll();
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(applyScroll);
      }
    };

    const isEditingInside = (containerEl) => {
      if (!containerEl) return false;
      const rootNode = containerEl.getRootNode?.();
      const active = rootNode && 'activeElement' in rootNode ? rootNode.activeElement : null;
      if (!active || !containerEl.contains(active)) return false;
      const tag = String(active.tagName || '').toUpperCase();
      return tag === 'INPUT' || tag === 'TEXTAREA';
    };

    const isolateFormControls = (scopeEl) => {
      if (!scopeEl) return;
      if (!scopeEl._dywXzcgKeyDelegated) {
        scopeEl._dywXzcgKeyDelegated = true;
        ['keydown', 'keyup', 'keypress'].forEach((evtName) => {
          scopeEl.addEventListener(evtName, (ev) => {
            if (ev.isComposing || ev.keyCode === 229) {
              ev.stopPropagation();
              return;
            }
            if (ev.key === 'Escape') return;
            const origin = (typeof ev.composedPath === 'function' ? ev.composedPath()[0] : null) || ev.target;
            const tag = String(origin?.tagName || '').toUpperCase();
            if (tag === 'INPUT' || tag === 'TEXTAREA' || origin?.isContentEditable) {
              ev.stopPropagation();
            }
          });
        });
      }
      scopeEl
        .querySelectorAll('.dyw-xzcg-input, .dyw-xzcg-field-input, input, textarea')
        .forEach((ctrl) => {
          if (ctrl._dywXzcgKeyIsolated) return;
          ctrl._dywXzcgKeyIsolated = true;
          ['keydown', 'keyup', 'keypress'].forEach((evtName) => {
            ctrl.addEventListener(evtName, (ev) => {
              if (ev.isComposing || ev.keyCode === 229) {
                ev.stopPropagation();
                return;
              }
              if (ev.key === 'Escape') return;
              ev.stopPropagation();
            });
          });
        });
    };

    const dispatchAction = async (record, opts = {}) => {
      const st = ensureState();
      const immediate =
        typeof opts?.forceImmediate === 'boolean'
          ? opts.forceImmediate
          : resolveEffectiveImmediate(st);
      if (!immediate) {
        return await bridge.enqueueAction(record, { immediate: false });
      }
      isDispatchingImmediate = true;
      clearAwaitingTimer();
      bridge.setWidgetState((prev) => ({
        ...prev,
        awaitingReply: true,
        awaitingSince: Date.now(),
      }));
      refreshAllViews();

      let enqueueRes = null;
      try {
        enqueueRes = await bridge.enqueueAction(record, { immediate: true });
      } finally {
        isDispatchingImmediate = false;
        const ch = enqueueRes?.triggerRes?.channel;
        const isSandbox = Boolean(enqueueRes?.triggerRes?.sandbox);
        if (!enqueueRes?.ok || ch === 'buffered') {
          bridge.setWidgetState((prev) => ({ ...prev, awaitingReply: false, awaitingSince: 0 }));
          refreshAllViews();
        } else {
          const timeoutMs = isSandbox ? 1800 : 180000;
          awaitingReplyTimer = setTimeout(() => {
            awaitingReplyTimer = null;
            const cur = bridge.getWidgetState() || {};
            if (cur.awaitingReply) {
              bridge.setWidgetState((prev) => ({
                ...prev,
                awaitingReply: false,
                awaitingSince: 0,
              }));
              refreshAllViews();
            }
          }, timeoutMs);
        }
      }
      return enqueueRes;
    };

    const handleCancelWait = () => {
      clearAwaitingTimer();
      isDispatchingImmediate = false;
      try {
        bridge.abortExtraApiRequest?.('玩家手动取消聊天群传音等待');
      } catch (err) {
        console.warn('[xiuzhen-chat-group] abortExtraApiRequest failed:', err);
      }
      bridge.setWidgetState((prev) => ({
        ...prev,
        awaitingReply: false,
        awaitingSince: 0,
      }));
      bridge.notify('info', '已取消神念传音等待');
      refreshAllViews();
    };

    // Pure queue flush: merge buffered actions -> clearPendingActions -> immediate dispatch (ZERO duplicate bubbles / ZERO double deductions)
    const handleFlushPendingNow = async () => {
      if (isWaitingImmediateReply()) {
        bridge.notify('info', '诸天群友正在神念传音，请稍候...');
        return;
      }
      const queued = bridge.getPendingActions();
      if (!Array.isArray(queued) || queued.length === 0) {
        bridge.notify('info', '当前暂无待结算的群内动作');
        return;
      }
      const mergedText = queued
        .map((item, idx) => `${idx + 1}. ${String(item?.text || item?.kind || '群内互动').trim()}`)
        .join('；');
      bridge.clearPendingActions();
      await dispatchAction(
        {
          kind: 'flush-pending',
          count: queued.length,
          text: `【诸天聊天群积压传讯汇总（共${queued.length}条）】${mergedText}`,
        },
        { forceImmediate: true }
      );
      bridge.notify('success', `已将 ${queued.length} 条待结算传讯立即发往诸天群友`);
      refreshAllViews();
    };

    const handleRefreshBounties = async () => {
      const st = ensureState();
      const willImmediate = resolveEffectiveImmediate(st);
      if (willImmediate && isWaitingImmediateReply()) {
        bridge.notify('info', '诸天群友正在神念传音，请稍候...');
        return;
      }
      const stat = readLiveStatDataCompat(bridge);
      const heroName = String(unwrapVal(stat?.主角?.姓名) || '我');
      await dispatchAction({
        kind: 'refresh-bounties',
        sender: heroName,
        text: `${heroName}在诸天聊天群「世界悬赏榜」发帖征集最新跨界悬赏与百宝易物，请群内各位大佬通过 newBounties 给出 1~3 条新悬赏任务`,
      });
      bridge.notify(
        'success',
        willImmediate ? '已即时向诸天群友征集最新悬赏' : '征集悬赏请求已记入待结算队列，下轮正文一并刷新'
      );
      refreshAllViews();
    };

    const refreshAllViews = () => {
      renderInlineView();
      if (bigScreenOpen && bigScreenBodyEl) {
        renderBigScreenView();
      }
    };

    const passiveUpdateViews = () => {
      const st = ensureState();
      if (!st.awaitingReply) {
        clearAwaitingTimer();
        isDispatchingImmediate = false;
      }
      if (!isEditingInside(rootEl)) {
        renderInlineView();
      }
      if (bigScreenOpen && bigScreenBodyEl && !isEditingInside(bigScreenBodyEl)) {
        renderBigScreenView();
      }
    };

    // Action: Summon a brand-new cross-world bigshot from a random domain
    const handleSummonBigshot = async () => {
      if (isWaitingImmediateReply()) {
        bridge.notify('info', '诸天群友正在神念传音，请稍候...');
        return;
      }
      try {
        const stat = readLiveStatDataCompat(bridge);
        const heroName = String(unwrapVal(stat?.主角?.姓名) || '道友');
        const heroRealm = String(unwrapVal(stat?.主角?.境界) || '修士').split('（')[0];
        const worldTime = String(unwrapVal(stat?.世界?.当前时间) || '方才');
        const shortTime = worldTime.split('·').pop()?.trim() || '方才';
        const realmTag =
          CROSS_REALM_SUMMON_DOMAINS[Math.floor(Math.random() * CROSS_REALM_SUMMON_DOMAINS.length)] ||
          '洪荒上古仙侠';
        const existingNames = getAllRosterMembers(stat)
          .map((m) => m.name)
          .filter(Boolean)
          .slice(0, 28)
          .join('、');
        const msgId = `sys_sum_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        appendMessage({
          id: msgId,
          type: 'system',
          time: shortTime,
          text: `${heroName}催动诸天道引玉符，向【${realmTag}】位面发出跨界摇人邀约…`,
        });
        recordPendingRefund({ messageIdsAdded: [msgId] }, `向【${realmTag}】位面发起诸天摇人`);
        const willImmediate = resolveEffectiveImmediate(ensureState());
        await dispatchAction({
          kind: 'summon-bigshot',
          realmTag,
          text: `【诸天摇人·跨界拉新】请从「${realmTag}」位面随机拉入 1 位不在现有群名单（${existingNames}）内的知名跨界大佬冒头打招呼并结合主角「${heroName}」（${heroRealm}）境遇接茬，同时在 newMember 字段返回其简档！`,
        });
        bridge.notify(
          'success',
          willImmediate
            ? `已向【${realmTag}】位面发出跨界摇人，静候新大佬进群…`
            : `已将【${realmTag}】摇人邀约记入下轮直出队列`
        );
        refreshAllViews();
      } catch (err) {
        bridge.notify('error', `诸天摇人失败：${err?.message || '未知异常'}`);
      }
    };

    // Action: Send chat message
    const handleSendChat = async (rawText) => {
      if (isWaitingImmediateReply()) {
        bridge.notify('info', '诸天群友正在神念传音，请稍候...');
        return;
      }
      const text = String(rawText || '').trim();
      if (!text) {
        bridge.notify('warning', '请先输入传讯内容');
        return;
      }
      try {
        const stat = readLiveStatDataCompat(bridge);
        const heroName = String(unwrapVal(stat?.主角?.姓名) || '我');
        const heroRealm = String(unwrapVal(stat?.主角?.境界) || '修士').split('（')[0];
        const worldTime = String(unwrapVal(stat?.世界?.当前时间) || '方才');
        const shortTime = worldTime.split('·').pop()?.trim() || '方才';
        const msgId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        draftInputValue = '';

        appendMessage({
          id: msgId,
          type: 'text',
          sender: heroName,
          rank: heroRealm.slice(0, 4),
          time: shortTime,
          text,
          isSelf: true,
        });
        recordPendingRefund({ messageIdsAdded: [msgId] }, `你在群内传讯：「${text.slice(0, 24)}」`);
        const willImmediate = resolveEffectiveImmediate(ensureState());
        await dispatchAction({
          kind: 'chat',
          sender: heroName,
          text: `${heroName}在诸天聊天群发言：「${text}」`,
        });
        bridge.notify('success', willImmediate ? '已即时发往诸天聊天群' : '传讯已记入「✦ 随卷直出」队列，待下轮群友回应');
        refreshAllViews();
      } catch (err) {
        bridge.notify('error', `发送群传讯失败：${err?.message || '未知异常'}`);
      }
    };

    // Unified F03 settlement pipeline:
    // permission/target -> read trusted floor state -> check eligibility & receipts
    // -> register op receipt on floor -> update card -> independent readback
    // -> update & verify floor widget state -> commit compat metadata -> refresh & notify.
    const commitCompatStateOnly = (nextState) => {
      if (typeof rawBridge?.setWidgetState !== 'function') return nextState;
      return rawBridge.setWidgetState((prev) => ({
        ...(prev && typeof prev === 'object' ? prev : {}),
        ...clonePlainData(nextState),
        initialized: true,
      }));
    };

    const appendLedgerAndRefundIntoState = (baseState, { refundEntry, logText, ledgerSpec, anchor } = {}) => {
      const worldTime = String(unwrapVal(readLiveStatDataCompat(rawBridge)?.世界?.当前时间) || '方才');
      const shortTime = worldTime.split('·').pop()?.trim() || '方才';
      const resolvedAnchor = anchor || resolveLiveChatAndFloor(null, baseState);
      const nextSnapshots =
        baseState?.floorSnapshots && typeof baseState.floorSnapshots === 'object'
          ? clonePlainData(baseState.floorSnapshots)
          : {};
      if (refundEntry && typeof refundEntry === 'object') {
        nextSnapshots[resolvedAnchor.scopedKey] = [
          ...(Array.isArray(nextSnapshots[resolvedAnchor.scopedKey]) ? nextSnapshots[resolvedAnchor.scopedKey] : []),
          refundEntry,
        ];
      }
      const nextLogs = Array.isArray(baseState?.inboxLogs) ? [...baseState.inboxLogs] : [];
      if (logText) {
        nextLogs.unshift({
          id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          time: shortTime,
          text: logText,
        });
      }
      const nextLedgers =
        baseState?.floorLedgers && typeof baseState.floorLedgers === 'object'
          ? clonePlainData(baseState.floorLedgers)
          : {};
      if (ledgerSpec && ledgerSpec.baseStatBefore && ledgerSpec.afterStat) {
        const existing = nextLedgers[resolvedAnchor.scopedKey];
        const sameSwipe = existing && Number(existing.swipeId) === Number(resolvedAnchor.swipeId);
        const nextLedger = sameSwipe
          ? {
              ...existing,
              baseBag: { ...(existing.baseBag || {}) },
              netBagDeltas: { ...(existing.netBagDeltas || {}) },
              expectedBag: { ...(existing.expectedBag || {}) },
              grantedArtifacts: { ...(existing.grantedArtifacts || {}) },
              grantedArts: { ...(existing.grantedArts || {}) },
              updatedAt: Date.now(),
            }
          : {
              chatId: resolvedAnchor.chatId,
              floorNum: resolvedAnchor.floorNum,
              swipeId: resolvedAnchor.swipeId,
              baseBag: {},
              netBagDeltas: {},
              expectedBag: {},
              grantedArtifacts: {},
              grantedArts: {},
              updatedAt: Date.now(),
            };
        for (const [k, rawDelta] of Object.entries(ledgerSpec.netBagDeltas || {})) {
          const delta = Math.trunc(Number(rawDelta || 0));
          if (!delta) continue;
          if (!(k in nextLedger.baseBag)) {
            nextLedger.baseBag[k] = readAssetQty(ledgerSpec.baseStatBefore, k);
          }
          nextLedger.netBagDeltas[k] = (Number(nextLedger.netBagDeltas[k]) || 0) + delta;
          nextLedger.expectedBag[k] = readAssetQty(ledgerSpec.afterStat, k);
        }
        for (const [name, obj] of Object.entries(ledgerSpec.grantedArtifacts || {})) {
          if (name && obj) nextLedger.grantedArtifacts[name] = clonePlainData(obj);
        }
        for (const [name, obj] of Object.entries(ledgerSpec.grantedArts || {})) {
          if (name && obj) nextLedger.grantedArts[name] = clonePlainData(obj);
        }
        nextLedgers[resolvedAnchor.scopedKey] = nextLedger;
        const keys = Object.keys(nextLedgers);
        if (keys.length > 12) {
          keys
            .sort((a, b) => Number(nextLedgers[a]?.updatedAt || 0) - Number(nextLedgers[b]?.updatedAt || 0))
            .slice(0, keys.length - 12)
            .forEach((oldKey) => {
              delete nextLedgers[oldKey];
            });
        }
      }
      return {
        ...baseState,
        floorSnapshots: nextSnapshots,
        floorLedgers: nextLedgers,
        lastKnownChatId: resolvedAnchor.chatId,
        lastKnownFloor: resolvedAnchor.floorNum,
        inboxLogs: nextLogs.slice(0, 24),
      };
    };

    const runSettledCardAndWidgetOp = async (options) => {
      const target = captureTarget();
      if (!target && rawBridge?.getBranchWriteTarget && rawBridge.isBranchIsolatedMode?.()) {
        rawBridge.notify?.('warning', '未找到可写入的原回复，已暂停结算');
        return { ok: false, status: 'blocked' };
      }
      const key = target?.key || rawBridge;
      if (activeSettlementTargets.has(key)) return { ok: false, status: 'blocked' };
      activeSettlementTargets.add(key);
      try {
        return await settleOnTarget(options, target);
      } finally {
        activeSettlementTargets.delete(key);
      }
    };

    const settleOnTarget = async ({
      kind,
      actionKey,
      allowRepeatAfterComplete = false,
      cardMutator,
      verifyCardReadback,
      buildCompletedState,
      buildReceiptMeta = () => ({}),
      readReward = null,
      alreadyDoneMessage = '该操作已完成结算，无需重复操作',
      successMessage = '',
      onAfterConfirm = null,
    }, target) => {
      if (isMvuExtraAnalysisRunning(localMvuUpdateLock)) {
        rawBridge.notify?.('warning', 'MVU 正在进行变量解析，请待解析完成后再操作');
        return { ok: false, status: 'blocked', reason: 'MVU 正在解析' };
      }
      const legacyInfo = rawBridge?.getLegacyArchiveStatus?.() || { status: 'none' };
      if (legacyInfo.status === 'readonly') {
        rawBridge.notify?.('warning', legacyInfo.reason || '当前组件处于只读保护状态，暂停结算');
        return { ok: false, status: 'blocked', reason: legacyInfo.reason || '只读保护' };
      }
      if (legacyInfo.status === 'unconfirmed_legacy') {
        rawBridge.notify?.('warning', '检测到待确认的升级前旧档，请先在顶部选择接入或重新开始');
        return { ok: false, status: 'blocked', reason: '旧档待确认' };
      }

      const isolated = Boolean(rawBridge?.isBranchIsolatedMode?.());
      const originPf = target || resolveParallelFloorState(rootEl, liveCtx, rawBridge);
      const baseSt = ensureState();
      const anchorBefore = resolveLiveChatAndFloor(null, baseSt);
      const originChatId = String(originPf?.chatId || anchorBefore.chatId || 'default').trim() || 'default';
      const originFloorIdx = Number.isInteger(originPf?.floorIdx) ? originPf.floorIdx : anchorBefore.floorNum;
      const originSwipeId = Number.isInteger(originPf?.swipeId) ? originPf.swipeId : anchorBefore.swipeId;
      const hostKey = resolveXzcgHostScopeKey(originChatId);
      const cleanActionKey = String(actionKey || '').trim();
      let receiptHit = cleanActionKey
        ? findMatchingSettlementReceipt(baseSt, originChatId, kind, cleanActionKey, hostKey)
        : null;
      if (receiptHit && receiptHit.receipt.phase !== 'completed') {
        const rec = receiptHit.receipt;
        if (rec.chatId !== originChatId || rec.floorIdx !== originFloorIdx ||
            rec.swipeId !== originSwipeId || !rec.opId) {
          rawBridge.notify?.('warning', '这笔结算属于其他楼层或回复，请回原回复核对');
          return { ok: false, status: 'needs_review' };
        }
        const mem = pendingSettlementRecoveryMap.get(rec.opId);
        if (mem && mem.targetKey === target?.key && rec.phase === 'card_pending') {
          receiptHit = { key: receiptHit.key, receipt: mem.receipt };
        }
      }
      const receiptKey =
        receiptHit?.key ||
        makeSettlementReceiptKey({ hostKey, chatId: originChatId, kind, actionKey: cleanActionKey || makeSettlementOpId(kind) });

      let recoverCardConfirmedOnly = false;
      let opId = makeSettlementOpId(kind);
      let activeReceipt = null;

      if (receiptHit?.receipt) {
        const phase = String(receiptHit.receipt.phase || '');
        if (phase === 'completed' && !allowRepeatAfterComplete) {
          rawBridge.notify?.('info', alreadyDoneMessage);
          return { ok: true, status: 'duplicate', duplicate: true };
        }
        if (phase === 'card_needs_review') {
          rawBridge.notify?.('warning', '上次原卡写入结果待核对，已阻止重复发奖/扣费');
          return { ok: false, status: 'needs_review', reason: '原卡结果待核对' };
        }
        if (phase === 'card_pending') {
          rawBridge.notify?.('warning', '上次操作尚未确认原卡结果，已阻止重复发奖/扣费，请先核对存档');
          return { ok: false, status: 'needs_review', reason: '上次操作结果未确认' };
        }
        if (phase === 'card_confirmed') {
          if (readReward && receiptHit.receipt.rewardAfter !== undefined &&
              readReward(readLiveStatDataCompat(rawBridge)) !== receiptHit.receipt.rewardAfter) {
            rawBridge.notify?.('warning', '原卡奖励与结算记录不一致，请先核对，未重复发放或扣分');
            return { ok: false, status: 'needs_review' };
          }
          recoverCardConfirmedOnly = true;
          opId = String(receiptHit.receipt.opId || opId);
          activeReceipt = clonePlainData(receiptHit.receipt);
        }
      }

      if (isolated && typeof rawBridge?.syncBranchWidgetSnapshot !== 'function' && (!originPf || typeof originPf.ingestReplyXmlAndPatch !== 'function')) {
        rawBridge.notify?.('warning', '当前楼层写入通道未就绪，已阻止高风险结算');
        return { ok: false, status: 'blocked', reason: '缺少楼层写入通道' };
      }

      const persistFloorSnap = async (snap) => {
        if (!ensureTargetStillValid()) return { ok: false, status: 'stale' };
        if (!isolated) return { ok: true, passthrough: true, status: 'memory_only' };
        return syncXzcgStateToParallelFloor(originPf, snap, rawBridge);
      };

      const ensureTargetStillValid = () => {
        if (target) return stillCurrent(target);
        const nowPf = resolveParallelFloorState(rootEl, liveCtx, rawBridge);
        const nowAnchor = resolveLiveChatAndFloor(null, baseSt);
        const nowChatId = String(nowPf?.chatId || nowAnchor.chatId || 'default').trim() || 'default';
        return nowChatId === originChatId && (nowPf?.floorIdx ?? nowAnchor.floorNum) === originFloorIdx &&
          (nowPf?.swipeId ?? nowAnchor.swipeId) === originSwipeId;
      };

      let cardRes = null;
      if (!recoverCardConfirmedOnly) {
        activeReceipt = {
          opId,
          hostKey,
          chatId: originChatId,
          floorIdx: originFloorIdx,
          swipeId: originSwipeId,
          widgetId: WIDGET_ID,
          kind,
          actionKey: cleanActionKey,
          phase: 'card_pending',
          cardConfirmed: false,
          floorConfirmed: false,
          createdAt: Date.now(),
          updatedAt: Date.now(),
          ...buildReceiptMeta(),
        };

        // Step 4: Register pending op receipt on branch floor BEFORE mutating card stats
        if (isolated) {
          const pendingReceipts = normalizeSettlementReceipts({
            ...(baseSt.settlementReceipts || {}),
            [receiptKey]: activeReceipt,
          });
          const preSync = await persistFloorSnap({ ...baseSt, settlementReceipts: pendingReceipts });
          if (!preSync?.ok && !preSync?.passthrough) {
            return {
              ok: false,
              status: preSync?.status || 'failed',
              reason: preSync?.reason || '登记楼层结算凭据失败，未执行原卡变更',
            };
          }
        }

        if (!ensureTargetStillValid()) {
          return { ok: false, status: 'stale', reason: '目标聊天已切换，已终止结算' };
        }

        // Step 5a: Execute card mutation (zero premature compat metadata writes)
        cardRes = await mutateStatDataCompat(rawBridge, cardMutator);
        if (!cardRes?.ok) {
          if (cardRes?.status === 'needs_review') {
            const reviewReceipt = {
              ...activeReceipt,
              phase: 'card_needs_review',
              updatedAt: Date.now(),
            };
            pendingSettlementRecoveryMap.set(opId, { targetKey: target?.key, receipt: reviewReceipt });
            if (isolated) {
              await persistFloorSnap({
                ...baseSt,
                settlementReceipts: normalizeSettlementReceipts({
                  ...(baseSt.settlementReceipts || {}),
                  [receiptKey]: reviewReceipt,
                }),
              });
            }
            rawBridge.notify?.('warning', cardRes?.reason || '原卡写入结果待核对，已阻止重复发奖/扣费');
            return { ok: false, status: 'needs_review', reason: cardRes?.reason || '原卡结果待核对' };
          }
          if (isolated) {
            const clearedReceipts = normalizeSettlementReceipts(baseSt.settlementReceipts || {});
            delete clearedReceipts[receiptKey];
            await persistFloorSnap({ ...baseSt, settlementReceipts: clearedReceipts });
          }
          rawBridge.notify?.('warning', cardRes?.reason || '原卡变更未完成，已取消本次结算');
          return { ok: false, status: cardRes?.status || 'failed', reason: cardRes?.reason || '原卡变更失败' };
        }

        if (!ensureTargetStillValid()) {
          const reviewReceipt = { ...activeReceipt, phase: 'card_needs_review', updatedAt: Date.now() };
          pendingSettlementRecoveryMap.set(opId, { targetKey: target?.key, receipt: reviewReceipt });
          rawBridge.notify?.('warning', '原卡变更后目标聊天已切换，本次结算已转入待核对');
          return { ok: false, status: 'needs_review', reason: '原卡变更后目标聊天已切换' };
        }

        if (typeof verifyCardReadback === 'function') {
          const liveStatAfter = readLiveStatDataCompat(rawBridge);
          const verified = Boolean(verifyCardReadback(cardRes.baseStatBefore, cardRes.statData, liveStatAfter));
          if (!verified) {
            const reviewReceipt = { ...activeReceipt, phase: 'card_needs_review', updatedAt: Date.now() };
            pendingSettlementRecoveryMap.set(opId, { targetKey: target?.key, receipt: reviewReceipt });
            if (isolated) {
              await persistFloorSnap({
                ...baseSt,
                settlementReceipts: normalizeSettlementReceipts({
                  ...(baseSt.settlementReceipts || {}),
                  [receiptKey]: reviewReceipt,
                }),
              });
            }
            rawBridge.notify?.('warning', '原卡变量独立读回未确认更新，已转入待核对并阻止重复发奖');
            return { ok: false, status: 'needs_review', reason: '原卡读回未确认' };
          }
        }

        activeReceipt = {
          ...activeReceipt,
          phase: 'card_confirmed',
          cardConfirmed: true,
          cardAnchor: cardRes.anchor || anchorBefore,
          ...(readReward ? { rewardAfter: readReward(cardRes.statData) } : {}),
          updatedAt: Date.now(),
        };
        pendingSettlementRecoveryMap.set(opId, { targetKey: target?.key, receipt: activeReceipt });
      } else {
        cardRes = {
          ok: true,
          recoveredOnly: true,
          anchor: activeReceipt?.cardAnchor || anchorBefore,
          statData: readLiveStatDataCompat(rawBridge),
          baseStatBefore: null,
        };
      }

      // Step 5b: Update & independently read back floor widget state FIRST
      const completedReceipt = {
        ...activeReceipt,
        phase: 'completed',
        cardConfirmed: true,
        floorConfirmed: true,
        completedAt: Date.now(),
        updatedAt: Date.now(),
      };
      const builtState = buildCompletedState(baseSt, cardRes, recoverCardConfirmedOnly);
      const completedState = {
        ...builtState,
        settlementReceipts: normalizeSettlementReceipts({
          ...(builtState?.settlementReceipts || baseSt.settlementReceipts || {}),
          [receiptKey]: completedReceipt,
        }),
      };

      const finalSync = await persistFloorSnap(completedState);
      if (!ensureTargetStillValid()) return { ok: false, status: 'needs_review' };
      if (!finalSync?.ok && !finalSync?.passthrough) {
        // Recover against the current receipt, never replay a stale full snapshot.
        lastRecoverableSnapshot = null;
        if (isolated) {
          await persistFloorSnap({
            ...baseSt,
            settlementReceipts: normalizeSettlementReceipts({
              ...(baseSt.settlementReceipts || {}),
              [receiptKey]: activeReceipt,
            }),
          });
        }
        rawBridge.notify?.(
          'warning',
          '原卡结算已生效，但楼层挂件状态未确认保存；请重试补录缺失状态（不会重复发奖或扣费）'
        );
        refreshAllViews();
        return {
          ok: false,
          status: 'needs_review',
          partialCardConfirmed: true,
          reason: finalSync?.reason || '楼层挂件状态保存未确认',
        };
      }

      // Step 6: Both card & floor verified -> clear recovery cache, THEN commit compat metadata
      pendingSettlementRecoveryMap.delete(opId);
      lastRecoverableSnapshot = null;
      commitCompatStateOnly(completedState);

      if (typeof onAfterConfirm === 'function') {
        await onAfterConfirm(cardRes, completedState, recoverCardConfirmedOnly);
      }
      if (successMessage) {
        rawBridge.notify?.('success', typeof successMessage === 'function' ? successMessage(recoverCardConfirmedOnly) : successMessage);
      }
      refreshAllViews();
      return {
        ok: true,
        status: 'applied',
        recoveredOnly: recoverCardConfirmedOnly,
        state: completedState,
      };
    };

    // Action: Open Red Packet
    const handleOpenRedPacket = async (msgId) => withOpLock(`open-pkt:${msgId}`, async () => {
      try {
        const st = ensureState();
        const msgs = Array.isArray(st.messages) ? [...st.messages] : [];
        const idx = msgs.findIndex((m) => m.id === msgId);
        if (idx < 0) return;
        const pkt = msgs[idx];
        if (pkt.opened) {
          openDetailOrDrawer('packet-detail', { msgId });
          return;
        }
        const stat = readLiveStatDataCompat(rawBridge);
        const heroName = String(unwrapVal(stat?.主角?.姓名) || '我');
        const rewardItem = String(pkt.rewardItem || '下品灵石');
        const rewardQty = Math.max(1, Math.floor(Number(pkt.rewardQty || 60)));
        const bonusItem = String(pkt.bonusItem || '');
        const bonusQty = Math.max(0, Math.floor(Number(pkt.bonusQty || 0)));
        if (isAssetWalletCorrupt(stat, rewardItem) || (bonusItem && isAssetWalletCorrupt(stat, bonusItem))) {
          bridge.notify('warning', '主角灵石账户异常，暂停入账');
          return;
        }
        const gainLabel = bonusItem && bonusQty > 0
          ? `${rewardQty} ${rewardItem} + ${bonusQty} ${bonusItem}`
          : `${rewardQty} ${rewardItem}`;

        await runSettledCardAndWidgetOp({
          kind: 'open-pkt',
          actionKey: msgId,
          alreadyDoneMessage: '该红包已拆开入账',
          cardMutator: (draft) => {
            const curMain = readAssetQty(draft, rewardItem);
            writeAssetQty(
              draft,
              rewardItem,
              curMain + rewardQty,
              readBagItemDesc(draft, rewardItem) || `来自诸天聊天群「${pkt.packetTitle}」的灵石/灵物`
            );
            if (bonusItem && bonusQty > 0) {
              const curBonus = readAssetQty(draft, bonusItem);
              writeAssetQty(
                draft,
                bonusItem,
                curBonus + bonusQty,
                readBagItemDesc(draft, bonusItem) || `来自诸天聊天群「${pkt.packetTitle}」的附赠灵物`
              );
            }
          },
          verifyCardReadback: (beforeStat, afterStat, liveStat) => {
            const mainOk = readAssetQty(liveStat, rewardItem) === readAssetQty(afterStat, rewardItem) &&
              readAssetQty(afterStat, rewardItem) === readAssetQty(beforeStat, rewardItem) + rewardQty;
            const bonusOk = !(bonusItem && bonusQty > 0) ||
              (readAssetQty(liveStat, bonusItem) === readAssetQty(afterStat, bonusItem) &&
                readAssetQty(afterStat, bonusItem) === readAssetQty(beforeStat, bonusItem) + bonusQty);
            return mainOk && bonusOk;
          },
          buildReceiptMeta: () => ({ packetTitle: pkt.packetTitle, rewardItem, rewardQty, bonusItem, bonusQty }),
          buildCompletedState: (baseSt, cardRes, recoveredOnly) => {
            const nextMsgs = Array.isArray(baseSt.messages) ? [...baseSt.messages] : [...msgs];
            const tIdx = nextMsgs.findIndex((m) => m.id === msgId);
            if (tIdx >= 0 && !nextMsgs[tIdx].opened) {
              nextMsgs[tIdx] = {
                ...nextMsgs[tIdx],
                opened: true,
                claims: [
                  ...(Array.isArray(nextMsgs[tIdx].claims) ? nextMsgs[tIdx].claims : []),
                  { name: heroName, detail: gainLabel, isSelf: true },
                ],
              };
            }
            const bagDeltas = { [rewardItem]: -rewardQty };
            const netBagDeltas = { [rewardItem]: rewardQty };
            if (bonusItem && bonusQty > 0) {
              bagDeltas[bonusItem] = (bagDeltas[bonusItem] || 0) - bonusQty;
              netBagDeltas[bonusItem] = (netBagDeltas[bonusItem] || 0) + bonusQty;
            }
            return appendLedgerAndRefundIntoState(
              {
                ...baseSt,
                messages: nextMsgs,
                unreadCount: Math.max(0, Number(baseSt?.unreadCount || 0) - 1),
              },
              {
                refundEntry: { bagDeltas, reopenPacketIds: [msgId] },
                logText: `拆开「${pkt.packetTitle}」，实得 ${gainLabel}`,
                ledgerSpec: recoveredOnly ? null : { baseStatBefore: cardRes.baseStatBefore, afterStat: cardRes.statData, netBagDeltas },
                anchor: cardRes.anchor,
              }
            );
          },
          onAfterConfirm: async (_cardRes, _st, recoveredOnly) => {
            if (!recoveredOnly) {
              await dispatchAction({
                kind: 'open-packet',
                packetTitle: pkt.packetTitle,
                gain: gainLabel,
                text: `${heroName}拆开了${pkt.sender}的「${pkt.packetTitle}」，抢得 ${gainLabel}`,
              });
            }
          },
          successMessage: `已拆开「${pkt.packetTitle}」，入账 ${gainLabel}`,
        });
      } catch (err) {
        bridge.notify('error', `拆开红包失败：${err?.message || '未知异常'}`);
      }
    });

    // Action: Send Red Packet (deduct real stones or bag item)
    const handleCreateRedPacket = async ({ title, mode, targetName, itemKey, qty }) => withOpLock('send-pkt', async () => {
      const cleanQty = Math.floor(Number(qty || 0));
      if (!itemKey || !Number.isFinite(cleanQty) || cleanQty <= 0) {
        bridge.notify('warning', '请输入大于 0 的灵石或灵物数量');
        return false;
      }
      try {
        const stat = readLiveStatDataCompat(rawBridge);
        if (isAssetWalletCorrupt(stat, itemKey)) {
          bridge.notify('warning', '主角灵石账户异常，暂停发包');
          return false;
        }
        const available = getBagQty(stat, itemKey);
        if (available < cleanQty) {
          bridge.notify('warning', `${isWalletStoneKey(stat, itemKey) ? '灵石账户' : '储物袋'}中「${itemKey}」仅有 ${available}，不足 ${cleanQty}`);
          return false;
        }
        const heroName = String(unwrapVal(stat?.主角?.姓名) || '我');
        const heroRealm = String(unwrapVal(stat?.主角?.境界) || '修士').split('（')[0];
        const worldTime = String(unwrapVal(stat?.世界?.当前时间) || '方才');
        const shortTime = worldTime.split('·').pop()?.trim() || '方才';
        const pktId = `pkt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const cleanTitle = String(title || '').trim() || (mode === 'exclusive' && targetName ? `致${targetName}专属灵包` : '大道贺喜红包');

        const res = await runSettledCardAndWidgetOp({
          kind: 'send-pkt',
          actionKey: pktId,
          allowRepeatAfterComplete: false,
          cardMutator: (draft) => {
            const cur = readAssetQty(draft, itemKey);
            if (cur < cleanQty) throw new Error(`${itemKey}余额不足`);
            writeAssetQty(draft, itemKey, cur - cleanQty, readBagItemDesc(draft, itemKey));
          },
          verifyCardReadback: (beforeStat, afterStat, liveStat) =>
            readAssetQty(liveStat, itemKey) === readAssetQty(afterStat, itemKey) &&
            readAssetQty(afterStat, itemKey) === readAssetQty(beforeStat, itemKey) - cleanQty,
          buildReceiptMeta: () => ({ itemKey, qty: cleanQty, title: cleanTitle }),
          buildCompletedState: (baseSt, cardRes, recoveredOnly) => {
            const nextMsgs = Array.isArray(baseSt.messages) ? [...baseSt.messages] : [];
            if (!nextMsgs.some((m) => m?.id === pktId)) {
              nextMsgs.push({
                id: pktId,
                type: 'redpacket',
                sender: heroName,
                rank: heroRealm.slice(0, 4),
                time: shortTime,
                isSelf: true,
                packetTitle: cleanTitle,
                packetMode: mode === 'exclusive' ? 'exclusive' : 'lucky',
                targetName: mode === 'exclusive' ? String(targetName || '') : '',
                rewardItem: itemKey,
                rewardQty: cleanQty,
                bonusItem: '',
                bonusQty: 0,
                opened: true,
                claims: [{ name: '群友抢包中', detail: `总额 ${cleanQty} ${itemKey}` }],
              });
            }
            return appendLedgerAndRefundIntoState(
              { ...baseSt, messages: nextMsgs.slice(-40) },
              {
                refundEntry: { bagDeltas: { [itemKey]: cleanQty }, messageIdsAdded: [pktId] },
                logText: `发出${mode === 'exclusive' ? `专属(@${targetName})` : '拼手气'}红包「${cleanTitle}」：${cleanQty} ${itemKey}`,
                ledgerSpec: recoveredOnly ? null : { baseStatBefore: cardRes.baseStatBefore, afterStat: cardRes.statData, netBagDeltas: { [itemKey]: -cleanQty } },
                anchor: cardRes.anchor,
              }
            );
          },
          onAfterConfirm: async (_cardRes, _st, recoveredOnly) => {
            if (!recoveredOnly) {
              await dispatchAction({
                kind: 'send-packet',
                packetId: pktId,
                packetTitle: cleanTitle,
                mode,
                targetName: targetName || '',
                itemKey,
                qty: cleanQty,
                text: `${heroName}在诸天聊天群发出${mode === 'exclusive' ? `给${targetName}的专属` : '拼手气'}红包「${cleanTitle}」（${cleanQty} ${itemKey}）`,
              });
            }
          },
          successMessage: `已扣除 ${cleanQty} ${itemKey} 并发出「${cleanTitle}」`,
        });
        return Boolean(res?.ok);
      } catch (err) {
        bridge.notify('error', `发红包失败：${err?.message || '未知异常'}`);
        return false;
      }
    });

    // Action: Showcase treasure from protagonist's real 器物 / 功法 / 储物袋
    const handleShowcaseTreasure = async ({ category, itemName, askPriceStone, askPriceQty, note }) => {
      if (!itemName) {
        bridge.notify('warning', '请选择要晒出的灵宝或功法');
        return false;
      }
      try {
        const stat = readLiveStatDataCompat(bridge);
        const heroName = String(unwrapVal(stat?.主角?.姓名) || '我');
        const heroRealm = String(unwrapVal(stat?.主角?.境界) || '修士').split('（')[0];
        const worldTime = String(unwrapVal(stat?.世界?.当前时间) || '方才');
        const shortTime = worldTime.split('·').pop()?.trim() || '方才';

        let grade = '灵品';
        let desc = String(note || '').trim();
        if (category === '器物') {
          const obj = unwrapVal(getStatSectionObject(stat, '器物', false)?.[itemName]) || {};
          grade = String(unwrapVal(obj.等级) || '玄阶法宝');
          if (!desc) desc = String(unwrapVal(obj.描述) || '主角随身祭炼的灵器法宝。');
        } else if (category === '功法') {
          const obj = unwrapVal(getStatSectionObject(stat, '功法', false)?.[itemName]) || {};
          grade = String(unwrapVal(obj.境界) || '珍稀功法');
          if (!desc) desc = String(unwrapVal(obj.描述) || '玄妙非凡的修真法门。');
        } else {
          const obj = unwrapVal(getStatBagObject(stat, false)?.[itemName]) || {};
          grade = `存量 ${Number(unwrapVal(obj.数量) || 1)}`;
          if (!desc) desc = String(unwrapVal(obj.描述) || '储物袋珍藏灵物。');
        }

        const msgId = `trs_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        appendMessage({
          id: msgId,
          type: 'treasure',
          sender: heroName,
          rank: heroRealm.slice(0, 4),
          time: shortTime,
          isSelf: true,
          treasureName: `${itemName} · 鉴宝灵卡`,
          itemName,
          itemKind: category,
          grade,
          costStone: askPriceStone || '中品灵石',
          costQty: Math.max(0, Math.floor(Number(askPriceQty || 0))),
          desc,
          exchanged: false,
          isHeroShowcase: true,
        });
        recordPendingRefund(
          { messageIdsAdded: [msgId] },
          `在群内晒出${category}「${itemName}」求诸天道友品鉴`
        );
        await dispatchAction({
          kind: 'showcase',
          category,
          itemName,
          grade,
          text: `${heroName}在诸天聊天群晒出${category}「${itemName}」（${grade}）邀群友鉴宝估价`,
        });
        bridge.notify('success', `已晒出「${itemName} · 鉴宝灵卡」并入队等待群友品评`);
        refreshAllViews();
        return true;
      } catch (err) {
        bridge.notify('error', `晒宝失败：${err?.message || '未知异常'}`);
        return false;
      }
    };

    // Action: Exchange for a group member's treasure card (full-category routing: 功法 / 灵石 / 储物袋灵物丹药 / 器物)
    const handleBuyTreasureCard = async (msgId) => withOpLock(`buy:${msgId}`, async () => {
      try {
        const st = ensureState();
        const msgs = Array.isArray(st.messages) ? [...st.messages] : [];
        const idx = msgs.findIndex((m) => m.id === msgId);
        if (idx < 0) return false;
        const card = msgs[idx];
        if (card.exchanged || card.isHeroShowcase) return false;

        const stat = readLiveStatDataCompat(rawBridge);
        const costStone = String(card.costStone || '上品灵石');
        const costQty = Math.max(1, Math.floor(Number(card.costQty || 1)));
        if (isAssetWalletCorrupt(stat, costStone)) {
          bridge.notify('warning', '主角灵石账户异常，暂停易物');
          return false;
        }
        if (getBagQty(stat, costStone) < costQty) {
          bridge.notify('warning', `${costStone}不足 ${costQty}，暂无法与${card.sender}易物`);
          return false;
        }

        const itemName = String(card.itemName || card.treasureName).trim();
        const itemKind = String(card.itemKind || '器物').trim();
        const isArt = itemKind === '功法';
        const isBagItem = !isArt && /(储物袋|丹药|灵物|灵药|材料|符箓|灵石)/.test(itemKind);
        const grantQty = Math.max(1, Math.floor(Number(card.itemQty || card.qty || 1)));

        const artObj = isArt
          ? {
              类型: String(card.artifactType || '跨界秘典'),
              境界: String(card.grade || '初窥门径'),
              熟练度: 10,
              描述: String(card.desc || '自诸天聊天群易物所得功法。'),
            }
          : null;
        const artifactObj =
          !isArt && !isBagItem
            ? {
                等级: String(card.grade || '天阶下品'),
                类型: String(card.artifactType || '法宝'),
                损耗度: 0,
                状态: '完好',
                描述: String(card.desc || '自诸天聊天群易物所得珍品。'),
              }
            : null;
        const categoryLabel = isArt ? '功法' : isBagItem ? '灵物' : '器物';
        const targetLabel = isArt ? '主角功法栏' : isBagItem ? '主角储物袋' : '主角器物栏';

        const res = await runSettledCardAndWidgetOp({
          kind: 'buy-treasure',
          actionKey: msgId,
          alreadyDoneMessage: '该珍品已完成易物交割',
          cardMutator: (draft) => {
            const curCost = readAssetQty(draft, costStone);
            if (curCost < costQty) throw new Error(`${costStone}余额不足`);
            writeAssetQty(draft, costStone, curCost - costQty, readBagItemDesc(draft, costStone));

            if (isArt && artObj) {
              const gongfa = getStatSectionObject(draft, '功法', true);
              gongfa[itemName] = clonePlainData(artObj);
            } else if (isBagItem) {
              const curItemQty = readAssetQty(draft, itemName);
              writeAssetQty(
                draft,
                itemName,
                curItemQty + grantQty,
                readBagItemDesc(draft, itemName) || String(card.desc || '自诸天聊天群易物所得灵物。')
              );
            } else if (artifactObj) {
              const artifacts = getStatSectionObject(draft, '器物', true);
              artifacts[itemName] = clonePlainData(artifactObj);
            }
          },
          verifyCardReadback: (beforeStat, afterStat, liveStat) =>
            readAssetQty(liveStat, costStone) === readAssetQty(afterStat, costStone) &&
            readAssetQty(afterStat, costStone) === readAssetQty(beforeStat, costStone) - costQty,
          buildReceiptMeta: () => ({ itemName, costStone, costQty }),
          buildCompletedState: (baseSt, cardRes, recoveredOnly) => {
            const nextMsgs = Array.isArray(baseSt.messages) ? [...baseSt.messages] : [...msgs];
            const tIdx = nextMsgs.findIndex((m) => m.id === msgId);
            if (tIdx >= 0) nextMsgs[tIdx] = { ...nextMsgs[tIdx], exchanged: true };
            const bagDeltas = { [costStone]: costQty };
            const netBagDeltas = { [costStone]: -costQty };
            if (isBagItem) {
              bagDeltas[itemName] = (bagDeltas[itemName] || 0) - grantQty;
              netBagDeltas[itemName] = (netBagDeltas[itemName] || 0) + grantQty;
            }
            return appendLedgerAndRefundIntoState(
              { ...baseSt, messages: nextMsgs },
              {
                refundEntry: {
                  bagDeltas,
                  removedArtifacts: !isArt && !isBagItem ? [itemName] : [],
                  removedArts: isArt ? [itemName] : [],
                  revertTreasureIds: [msgId],
                },
                logText: `花费 ${costQty} ${costStone} 购入${categoryLabel}「${itemName}」${isBagItem && grantQty > 1 ? ` ×${grantQty}` : ''}`,
                ledgerSpec: recoveredOnly
                  ? null
                  : {
                      baseStatBefore: cardRes.baseStatBefore,
                      afterStat: cardRes.statData,
                      netBagDeltas,
                      grantedArtifacts: artifactObj ? { [itemName]: artifactObj } : {},
                      grantedArts: artObj ? { [itemName]: artObj } : {},
                    },
                anchor: cardRes.anchor,
              }
            );
          },
          onAfterConfirm: async (_cardRes, _st, recoveredOnly) => {
            if (!recoveredOnly) {
              await dispatchAction({
                kind: 'trade-treasure',
                seller: card.sender,
                itemName,
                itemKind: categoryLabel,
                cost: `${costQty} ${costStone}`,
                text: `与群友${card.sender}完成鉴宝交割，以 ${costQty} ${costStone} 购得${categoryLabel}「${itemName}」`,
              });
            }
          },
          successMessage: `已购入${categoryLabel}「${itemName}」并收入${targetLabel}`,
        });
        return Boolean(res?.ok);
      } catch (err) {
        bridge.notify('error', `易物交割失败：${err?.message || '未知异常'}`);
        return false;
      }
    });

    // Action: Complete World Bounty (full-category reward ledger & rollback parity)
    const handleCompleteBounty = async (bountyId) => withOpLock(`bounty:${bountyId}`, async () => {
      try {
        const st = ensureState();
        const bounties = Array.isArray(st.bounties) ? [...st.bounties] : [];
        const idx = bounties.findIndex((b) => b.id === bountyId);
        if (idx < 0 || bounties[idx].done) return;
        const b = bounties[idx];
        const stat = readLiveStatDataCompat(rawBridge);

        if (isAssetWalletCorrupt(stat, b.costItem) || (b.rewardStone && isAssetWalletCorrupt(stat, b.rewardStone))) {
          bridge.notify('warning', '主角灵石账户异常，暂停交付悬赏');
          return;
        }
        if (getBagQty(stat, b.costItem) < b.costQty) {
          bridge.notify('warning', `${isWalletStoneKey(stat, b.costItem) ? '灵石账户' : '储物袋'}「${b.costItem}」不足 ${b.costQty}，无法交付悬赏`);
          return;
        }

        const rewardName = String(b.rewardName || '').trim();
        const rewardKind = String(b.rewardKind || '').trim();
        const hasExplicitStone = Boolean(b.rewardStone && Number(b.rewardStoneQty) > 0);
        const shouldGrantBagReward =
          rewardKind !== '器物' &&
          rewardKind !== '功法' &&
          Boolean(rewardName) &&
          !(hasExplicitStone && rewardName === String(b.rewardStone).trim());
        const bagRewardQty = Math.max(1, Math.floor(Number(b.rewardQty || 1)));
        const rewardArtifactObj =
          rewardKind === '器物' && rewardName
            ? {
                等级: '地阶上品',
                类型: '群易灵宝',
                损耗度: 0,
                状态: '完好',
                描述: b.rewardDesc || `群悬赏报酬（${b.publisher}）`,
              }
            : null;
        const rewardArtObj =
          rewardKind === '功法' && rewardName
            ? {
                类型: '跨界秘典',
                境界: '初窥门径',
                熟练度: 12,
                描述: b.rewardDesc || `群悬赏报酬（${b.publisher}）`,
              }
            : null;
        const ptsGain = Number(b.rewardPoints || 20);

        await runSettledCardAndWidgetOp({
          kind: 'bounty',
          actionKey: bountyId,
          alreadyDoneMessage: '该悬赏已交付完成',
          cardMutator: (draft) => {
            const curCost = readAssetQty(draft, b.costItem);
            if (curCost < b.costQty) throw new Error(`${b.costItem}余额不足`);
            writeAssetQty(draft, b.costItem, curCost - b.costQty, readBagItemDesc(draft, b.costItem));

            if (hasExplicitStone) {
              const curS = readAssetQty(draft, b.rewardStone);
              writeAssetQty(
                draft,
                b.rewardStone,
                curS + Number(b.rewardStoneQty),
                readBagItemDesc(draft, b.rewardStone) || `群悬赏报酬（${b.publisher}）`
              );
            }
            if (rewardArtifactObj) {
              const artifacts = getStatSectionObject(draft, '器物', true);
              artifacts[rewardName] = clonePlainData(rewardArtifactObj);
            } else if (rewardArtObj) {
              const gongfa = getStatSectionObject(draft, '功法', true);
              gongfa[rewardName] = clonePlainData(rewardArtObj);
            } else if (shouldGrantBagReward) {
              const curBag = readAssetQty(draft, rewardName);
              writeAssetQty(
                draft,
                rewardName,
                curBag + bagRewardQty,
                readBagItemDesc(draft, rewardName) || b.rewardDesc || `群悬赏报酬（${b.publisher}）`
              );
            }
          },
          verifyCardReadback: (beforeStat, afterStat, liveStat) => {
            if (b.costItem === b.rewardStone && hasExplicitStone) {
              const net = Number(b.rewardStoneQty) - Number(b.costQty);
              return readAssetQty(liveStat, b.costItem) === readAssetQty(afterStat, b.costItem) &&
                readAssetQty(afterStat, b.costItem) === readAssetQty(beforeStat, b.costItem) + net;
            }
            return readAssetQty(liveStat, b.costItem) === readAssetQty(afterStat, b.costItem) &&
              readAssetQty(afterStat, b.costItem) === readAssetQty(beforeStat, b.costItem) - Number(b.costQty);
          },
          buildReceiptMeta: () => ({ bountyId, title: b.title, ptsGain }),
          buildCompletedState: (baseSt, cardRes, recoveredOnly) => {
            const nextBounties = Array.isArray(baseSt.bounties) ? [...baseSt.bounties] : [...bounties];
            const bIdx = nextBounties.findIndex((item) => item?.id === bountyId);
            if (bIdx >= 0) nextBounties[bIdx] = { ...nextBounties[bIdx], done: true };
            const bagDeltas = { [b.costItem]: b.costQty };
            const netBagDeltas = { [b.costItem]: -b.costQty };
            if (hasExplicitStone) {
              bagDeltas[b.rewardStone] = (bagDeltas[b.rewardStone] || 0) - Number(b.rewardStoneQty);
              netBagDeltas[b.rewardStone] = (netBagDeltas[b.rewardStone] || 0) + Number(b.rewardStoneQty);
            }
            if (shouldGrantBagReward) {
              bagDeltas[rewardName] = (bagDeltas[rewardName] || 0) - bagRewardQty;
              netBagDeltas[rewardName] = (netBagDeltas[rewardName] || 0) + bagRewardQty;
            }
            return appendLedgerAndRefundIntoState(
              {
                ...baseSt,
                bounties: nextBounties,
                points: Number(baseSt?.points || 0) + ptsGain,
              },
              {
                refundEntry: {
                  bagDeltas,
                  removedArtifacts: rewardArtifactObj ? [rewardName] : [],
                  removedArts: rewardArtObj ? [rewardName] : [],
                  pointsDelta: -ptsGain,
                  revertBountyIds: [bountyId],
                },
                logText: `交付${b.publisher}悬赏「${b.title}」，获「${rewardName || b.rewardStone}」+${ptsGain} 群积分`,
                ledgerSpec: recoveredOnly
                  ? null
                  : {
                      baseStatBefore: cardRes.baseStatBefore,
                      afterStat: cardRes.statData,
                      netBagDeltas,
                      grantedArtifacts: rewardArtifactObj ? { [rewardName]: rewardArtifactObj } : {},
                      grantedArts: rewardArtObj ? { [rewardName]: rewardArtObj } : {},
                    },
                anchor: cardRes.anchor,
              }
            );
          },
          onAfterConfirm: async (_cardRes, _st, recoveredOnly) => {
            if (!recoveredOnly) {
              await dispatchAction({
                kind: 'bounty',
                publisher: b.publisher,
                title: b.title,
                reward: rewardName || b.rewardStone,
                text: `在诸天聊天群交付${b.publisher}悬赏「${b.title}」，消耗 ${b.costQty} ${b.costItem} 换得「${rewardName || b.rewardStone}」`,
              });
            }
          },
          successMessage: `悬赏交割完成！已获得「${rewardName || b.rewardStone}」并 +${ptsGain} 群积分`,
        });
      } catch (err) {
        bridge.notify('error', `交付悬赏失败：${err?.message || '未知异常'}`);
      }
    });

    // Action: Daily Group Sign-in (keyed strictly to non-empty 世界.当前时间, +60 下品灵石 & +35 群积分)
    const handleSignIn = async () => withOpLock('signin', async () => {
      try {
        const st = ensureState();
        const stat = readLiveStatDataCompat(rawBridge);
        const worldTime = String(unwrapVal(stat?.世界?.当前时间) ?? '').trim();
        if (!worldTime) {
          rawBridge.notify?.('warning', '当前原卡历法时间（世界.当前时间）尚未就绪，暂无法签到');
          return { ok: false, status: 'blocked', reason: '当前历法时间为空' };
        }
        const liveChatId = String(
          resolveParallelFloorState(rootEl, liveCtx, rawBridge)?.chatId ||
            resolveLiveChatAndFloor(null, st).chatId ||
            'default'
        ).trim() || 'default';
        if (hasCompletedSignInForTime(st, worldTime, liveChatId) && !hasCardConfirmedSignInRecovery(st, worldTime, liveChatId)) {
          rawBridge.notify?.('info', '当前时辰已签到，可在左栏推进修真历后再次签到');
          return { ok: true, status: 'duplicate', duplicate: true };
        }
        if (isAssetWalletCorrupt(stat, '下品灵石')) {
          rawBridge.notify?.('warning', '主角灵石账户异常，暂停签到');
          return { ok: false, status: 'blocked', reason: '灵石账户异常' };
        }

        const prevStamp = String(st.lastSignInTime || '');
        return await runSettledCardAndWidgetOp({
          kind: 'signin',
          actionKey: worldTime,
          readReward: (stat) => readAssetQty(stat, '下品灵石'),
          alreadyDoneMessage: '当前时辰已签到，可在左栏推进修真历后再次签到',
          cardMutator: (draft) => {
            const cur = readAssetQty(draft, '下品灵石');
            writeAssetQty(
              draft,
              '下品灵石',
              cur + 60,
              readBagItemDesc(draft, '下品灵石') || '修真界基础流通灵石'
            );
          },
          verifyCardReadback: (beforeStat, afterStat, liveStat) =>
            readAssetQty(liveStat, '下品灵石') === readAssetQty(afterStat, '下品灵石') &&
            readAssetQty(afterStat, '下品灵石') === readAssetQty(beforeStat, '下品灵石') + 60,
          buildReceiptMeta: () => ({
            cardDelta: { 下品灵石: 60 },
            pointsDelta: 35,
            prevSignInTime: prevStamp,
          }),
          buildCompletedState: (baseSt, cardRes, recoveredOnly) =>
            appendLedgerAndRefundIntoState(
              {
                ...baseSt,
                points: Number(baseSt?.points || 0) + 35,
                lastSignInTime: worldTime,
              },
              {
                refundEntry: {
                  bagDeltas: { 下品灵石: -60 },
                  pointsDelta: -35,
                  restoreSignInTime: prevStamp,
                  signInWorldTime: worldTime,
                },
                logText: recoveredOnly
                  ? `已补录群签到积分（${worldTime}）：+35 群积分（未重复发放灵石）`
                  : `完成群签到（${worldTime}），获得 60 下品灵石 + 35 群积分`,
                ledgerSpec: recoveredOnly
                  ? null
                  : {
                      baseStatBefore: cardRes.baseStatBefore,
                      afterStat: cardRes.statData,
                      netBagDeltas: { 下品灵石: 60 },
                    },
                anchor: cardRes.anchor,
              }
            ),
          onAfterConfirm: async (_cardRes, _st, recoveredOnly) => {
            if (!recoveredOnly) {
              await dispatchAction({
                kind: 'signin',
                worldTime,
                text: `于 ${worldTime} 在诸天聊天群完成每日签到，获 60 下品灵石与 35 群积分`,
              });
            }
          },
          successMessage: (recoveredOnly) =>
            recoveredOnly
              ? '已补录缺失的 35 群积分与签到记录（未重复发放灵石）'
              : '群签到成功！入账 60 下品灵石与 35 群积分',
        });
      } catch (err) {
        rawBridge.notify?.('error', `群签到失败：${err?.message || '未知异常'}`);
        return { ok: false, status: 'failed', reason: err?.message || '未知异常' };
      }
    });

    // Action: Redeem Points Shop Item
    const handleRedeemPoints = async (itemSpec) => withOpLock(`redeem:${itemSpec?.name || ''}`, async () => {
      try {
        const st = ensureState();
        if (Number(st.points || 0) < itemSpec.costPoints) {
          bridge.notify('warning', `群积分不足 ${itemSpec.costPoints}，请先签到或交付群悬赏`);
          return;
        }
        const redeemedArtObj =
          itemSpec.kind === '功法'
            ? {
                类型: '神识心法',
                境界: '初窥门径',
                熟练度: 10,
                描述: itemSpec.desc,
              }
            : null;
        const key = itemSpec.stoneKey || itemSpec.name;
        const addQty = Math.max(1, Math.floor(Number(itemSpec.qty || 1)));
        const stat = readLiveStatDataCompat(rawBridge);
        if (!redeemedArtObj && isAssetWalletCorrupt(stat, key)) {
          bridge.notify('warning', '主角灵石账户异常，暂停兑换');
          return;
        }
        const pending = pendingRedemption(st, itemSpec);
        if (pending && (pending.costPoints !== itemSpec.costPoints ||
            (pending.qty !== undefined && pending.qty !== addQty))) {
          rawBridge.notify?.('warning', '未完成兑换的价格或数量已变化，请核对原订单');
          return;
        }
        const redeemActionKey = pending?.actionKey || `${itemSpec.id}::${makeSettlementOpId('redeem')}`;

        await runSettledCardAndWidgetOp({
          kind: 'redeem',
          actionKey: redeemActionKey,
          allowRepeatAfterComplete: false,
          cardMutator: (draft) => {
            if (redeemedArtObj) {
              const gongfa = getStatSectionObject(draft, '功法', true);
              gongfa[itemSpec.name] = clonePlainData(redeemedArtObj);
            } else {
              const cur = readAssetQty(draft, key);
              writeAssetQty(draft, key, cur + addQty, readBagItemDesc(draft, key) || itemSpec.desc);
            }
          },
          verifyCardReadback: (beforeStat, afterStat, liveStat) => {
            if (redeemedArtObj) {
              return Boolean(getStatSectionObject(liveStat, '功法', false)?.[itemSpec.name]);
            }
            return readAssetQty(liveStat, key) === readAssetQty(afterStat, key) &&
              readAssetQty(afterStat, key) === readAssetQty(beforeStat, key) + addQty;
          },
          readReward: (stat) => redeemedArtObj
            ? Boolean(getStatSectionObject(stat, '功法', false)?.[itemSpec.name])
            : readAssetQty(stat, key),
          buildReceiptMeta: () => ({ itemId: itemSpec.id, itemName: itemSpec.name, qty: addQty, costPoints: itemSpec.costPoints }),
          buildCompletedState: (baseSt, cardRes, recoveredOnly) =>
            appendLedgerAndRefundIntoState(
              {
                ...baseSt,
                points: Math.max(0, Number(baseSt?.points || 0) - itemSpec.costPoints),
              },
              {
                refundEntry: {
                  bagDeltas: redeemedArtObj ? {} : { [key]: -addQty },
                  removedArts: redeemedArtObj ? [itemSpec.name] : [],
                  pointsDelta: itemSpec.costPoints,
                },
                logText: `消耗 ${itemSpec.costPoints} 群积分兑换「${itemSpec.name}」`,
                ledgerSpec: recoveredOnly
                  ? null
                  : {
                      baseStatBefore: cardRes.baseStatBefore,
                      afterStat: cardRes.statData,
                      netBagDeltas: redeemedArtObj ? {} : { [key]: addQty },
                      grantedArts: redeemedArtObj ? { [itemSpec.name]: redeemedArtObj } : {},
                    },
                anchor: cardRes.anchor,
              }
            ),
          successMessage: (recovered) => recovered
            ? `已补扣 ${itemSpec.costPoints} 群积分，未重复发放「${itemSpec.name}」`
            : `已兑换「${itemSpec.name}」并同步至主角面板`,
        });
      } catch (err) {
        bridge.notify('error', `积分兑换失败：${err?.message || '未知异常'}`);
      }
    });

    // Build reusable sub-panel DOM (used BOTH in narrow-view openSubModal AND Big-Screen right inner drawer!)
    const renderSubPanelContent = (containerEl, panelSpec, onDone) => {
      disposeSubPanelDropdowns();
      const docRef = containerEl?.ownerDocument || document;
      const eventRoot = containerEl?.getRootNode?.() || docRef;
      const stat = readLiveStatDataCompat(bridge);
      const st = ensureState();
      const bag = unwrapVal(stat?.主角?.储物袋) || {};
      const artifacts = unwrapVal(stat?.主角?.器物) || {};
      const arts = unwrapVal(stat?.主角?.功法) || {};
      const members = getAllRosterMembers(stat);

      if (panelSpec.kind === 'send-packet') {
        const walletActive = hasHeroWallet(stat);
        const stoneOptions = walletActive
          ? STONE_TIERS.filter((k) => getBagQty(stat, k) > 0)
          : [];
        const bagKeys = Object.keys(bag).filter(
          (k) => !k.startsWith('$') && !(walletActive && normalizeStoneKey(k)) && getBagQty(stat, k) > 0
        );
        const combined = [...stoneOptions, ...bagKeys];
        const itemOptions = combined.length > 0 ? combined : ['下品灵石'];
        const presetTarget = String(panelSpec.data?.targetName || '');
        const defaultMode = presetTarget ? 'exclusive' : 'lucky';

        containerEl.innerHTML = `
          <div class="dyw-xzcg-modal">
            <div class="dyw-xzcg-field">
              <span class="dyw-xzcg-label">红包类型</span>
              <div data-slot-select="mode"></div>
            </div>
            <div class="dyw-xzcg-field" data-target-wrap="1" style="${defaultMode === 'exclusive' ? '' : 'display:none;'}">
              <span class="dyw-xzcg-label">指定接收道友</span>
              <div data-slot-select="target"></div>
            </div>
            <div class="dyw-xzcg-field">
              <span class="dyw-xzcg-label">选择扣减资产（五阶灵石 / 储物袋灵物）</span>
              <div data-slot-select="item"></div>
            </div>
            <div class="dyw-xzcg-field">
              <span class="dyw-xzcg-label">发放数量</span>
              <input type="number" min="1" value="50" class="dyw-xzcg-field-input" data-f="qty" />
            </div>
            <div class="dyw-xzcg-field">
              <span class="dyw-xzcg-label">红包祝词标题</span>
              <input type="text" value="${esc(presetTarget ? `赠${presetTarget}仙缘红包` : '瑶池同庆灵石包')}" class="dyw-xzcg-field-input" data-f="title" />
            </div>
            <div class="dyw-xzcg-btn-row">
              <button type="button" class="dyw-xzcg-btn is-gold" data-submit="1">扣减灵石并发包</button>
              <button type="button" class="dyw-xzcg-btn" data-cancel="1">返回</button>
            </div>
          </div>
        `;

        const targetWrap = containerEl.querySelector('[data-target-wrap="1"]');
        const modeCtrl = createXzcgCustomSelect(docRef, {
          fieldName: 'mode',
          ariaLabel: '红包类型',
          eventRoot,
          value: defaultMode,
          options: [
            { value: 'lucky', label: '拼手气群红包（全群可抢）' },
            { value: 'exclusive', label: '专属定向灵包（指定道友）' },
          ],
          onChange: (nextMode) => {
            if (targetWrap) {
              targetWrap.style.display = nextMode === 'exclusive' ? '' : 'none';
            }
          },
        });
        const targetCtrl = createXzcgCustomSelect(docRef, {
          fieldName: 'target',
          ariaLabel: '指定接收道友',
          eventRoot,
          value: presetTarget || members[0]?.name || '',
          options: members.map((m) => ({ value: m.name, label: `${m.name}（${m.title}）` })),
        });
        const itemCtrl = createXzcgCustomSelect(docRef, {
          fieldName: 'item',
          ariaLabel: '选择扣减资产',
          eventRoot,
          value: itemOptions[0] || '下品灵石',
          options: itemOptions.map((k) => ({ value: k, label: `${k}（当前 ${getBagQty(stat, k)}）` })),
        });

        containerEl.querySelector('[data-slot-select="mode"]')?.appendChild(modeCtrl.el);
        containerEl.querySelector('[data-slot-select="target"]')?.appendChild(targetCtrl.el);
        containerEl.querySelector('[data-slot-select="item"]')?.appendChild(itemCtrl.el);

        isolateFormControls(containerEl);
        containerEl.querySelector('[data-cancel="1"]')?.addEventListener('click', () => {
          disposeSubPanelDropdowns();
          onDone();
        });
        containerEl.querySelector('[data-submit="1"]')?.addEventListener('click', async () => {
          if (isWaitingImmediateReply()) {
            bridge.notify('info', '诸天群友正在神念传音，请稍候...');
            return;
          }
          const mode = modeCtrl.getValue() || 'lucky';
          const targetName = targetCtrl.getValue() || '';
          const itemKey = itemCtrl.getValue() || '';
          const qty = containerEl.querySelector('[data-f="qty"]')?.value || '0';
          const title = containerEl.querySelector('[data-f="title"]')?.value || '';
          const ok = await handleCreateRedPacket({ title, mode, targetName, itemKey, qty });
          if (ok) {
            disposeSubPanelDropdowns();
            onDone();
          }
        });
        return;
      }

      if (panelSpec.kind === 'show-treasure') {
        const choices = [];
        for (const k of Object.keys(artifacts).filter((x) => !x.startsWith('$'))) {
          choices.push({ category: '器物', name: k });
        }
        for (const k of Object.keys(arts).filter((x) => !x.startsWith('$'))) {
          choices.push({ category: '功法', name: k });
        }
        for (const k of Object.keys(bag).filter((x) => !x.startsWith('$') && !normalizeStoneKey(x))) {
          choices.push({ category: '储物袋', name: k });
        }

        containerEl.innerHTML = `
          <div class="dyw-xzcg-modal">
            <div class="dyw-xzcg-field">
              <span class="dyw-xzcg-label">从主角真实随身资产挑选晒宝</span>
              <div data-slot-select="choice"></div>
            </div>
            <div class="dyw-xzcg-field">
              <span class="dyw-xzcg-label">期望估价参考（灵石阶位）</span>
              <div data-slot-select="stone"></div>
            </div>
            <div class="dyw-xzcg-field">
              <span class="dyw-xzcg-label">参考估价数量（0 为纯鉴宝不售）</span>
              <input type="number" min="0" value="12" class="dyw-xzcg-field-input" data-f="price" />
            </div>
            <div class="dyw-xzcg-field">
              <span class="dyw-xzcg-label">附言说明</span>
              <input type="text" value="请群内诸位仙尊道友品鉴一番！" class="dyw-xzcg-field-input" data-f="note" />
            </div>
            <div class="dyw-xzcg-btn-row">
              <button type="button" class="dyw-xzcg-btn is-gold" data-submit="1" ${choices.length === 0 ? 'disabled' : ''}>生成鉴宝灵卡</button>
              <button type="button" class="dyw-xzcg-btn" data-cancel="1">返回</button>
            </div>
          </div>
        `;

        const choiceCtrl = createXzcgCustomSelect(docRef, {
          fieldName: 'choice',
          ariaLabel: '挑选随身晒宝资产',
          eventRoot,
          value: choices.length > 0 ? '0' : '-1',
          disabled: choices.length === 0,
          options:
            choices.length > 0
              ? choices.map((c, idx) => ({ value: String(idx), label: `[${c.category}] ${c.name}` }))
              : [{ value: '-1', label: '当前无随身器物/功法/灵物' }],
        });
        const stoneCtrl = createXzcgCustomSelect(docRef, {
          fieldName: 'stone',
          ariaLabel: '期望估价灵石阶位',
          eventRoot,
          value: '中品灵石',
          options: STONE_KEYS.map((s) => ({ value: s, label: s })),
        });

        containerEl.querySelector('[data-slot-select="choice"]')?.appendChild(choiceCtrl.el);
        containerEl.querySelector('[data-slot-select="stone"]')?.appendChild(stoneCtrl.el);

        isolateFormControls(containerEl);
        containerEl.querySelector('[data-cancel="1"]')?.addEventListener('click', () => {
          disposeSubPanelDropdowns();
          onDone();
        });
        containerEl.querySelector('[data-submit="1"]')?.addEventListener('click', async () => {
          if (isWaitingImmediateReply()) {
            bridge.notify('info', '诸天群友正在神念传音，请稍候...');
            return;
          }
          const idx = Number(choiceCtrl.getValue() ?? -1);
          const pick = choices[idx];
          if (!pick) return;
          const askPriceStone = stoneCtrl.getValue() || '中品灵石';
          const askPriceQty = containerEl.querySelector('[data-f="price"]')?.value || '0';
          const note = containerEl.querySelector('[data-f="note"]')?.value || '';
          const ok = await handleShowcaseTreasure({
            category: pick.category,
            itemName: pick.name,
            askPriceStone,
            askPriceQty,
            note,
          });
          if (ok) {
            disposeSubPanelDropdowns();
            onDone();
          }
        });
        return;
      }

      if (panelSpec.kind === 'packet-detail') {
        const msg = (st.messages || []).find((m) => m.id === panelSpec.data?.msgId);
        if (!msg) {
          containerEl.innerHTML = '<div class="dyw-xzcg-muted">未找到该红包记录。</div>';
          return;
        }
        const claims = Array.isArray(msg.claims) ? msg.claims : [];
        containerEl.innerHTML = `
          <div class="dyw-xzcg-modal">
            <div class="dyw-xzcg-card">
              <div class="dyw-xzcg-card-title">${esc(msg.packetTitle)}</div>
              <div class="dyw-xzcg-muted">发包道友：${esc(msg.sender)}（${esc(msg.rank)}） · 类型：${msg.packetMode === 'exclusive' ? `专属(@${esc(msg.targetName)})` : '拼手气'}</div>
            </div>
            <div class="dyw-xzcg-card">
              <div class="dyw-xzcg-card-title">手气领取榜单 (${claims.length})</div>
              ${claims
                .map(
                  (c) =>
                    `<div class="dyw-xzcg-card-head"><span class="dyw-xzcg-sender-name">${esc(c.name)}${c.isSelf ? '（你）' : ''}</span><span class="dyw-xzcg-muted">${esc(c.detail)}</span></div>`
                )
                .join('')}
            </div>
            <div class="dyw-xzcg-btn-row">
              <button type="button" class="dyw-xzcg-btn" data-cancel="1">返回</button>
            </div>
          </div>
        `;
        containerEl.querySelector('[data-cancel="1"]')?.addEventListener('click', () => onDone());
        return;
      }

      if (panelSpec.kind === 'treasure-detail') {
        const msg = (st.messages || []).find((m) => m.id === panelSpec.data?.msgId);
        if (!msg) {
          containerEl.innerHTML = '<div class="dyw-xzcg-muted">未找到该鉴宝灵卡。</div>';
          return;
        }
        containerEl.innerHTML = `
          <div class="dyw-xzcg-modal">
            <div class="dyw-xzcg-card">
              <div class="dyw-xzcg-card-head">
                <span class="dyw-xzcg-card-title">${esc(msg.treasureName)}</span>
                <span class="dyw-xzcg-rank-stamp">${esc(msg.grade)}</span>
              </div>
              <div class="dyw-xzcg-muted">持宝人：${esc(msg.sender)} · 类别：${esc(msg.itemKind || '器物')}</div>
              <div>${esc(msg.desc)}</div>
              <div class="dyw-xzcg-muted">交割参考价：${Number(msg.costQty || 0) > 0 ? `${msg.costQty} ${esc(msg.costStone)}` : '纯品鉴展示'}</div>
            </div>
            <div class="dyw-xzcg-btn-row">
              ${
                !msg.isHeroShowcase && !msg.exchanged && Number(msg.costQty || 0) > 0
                  ? `<button type="button" class="dyw-xzcg-btn is-gold" data-buy="1">以 ${msg.costQty} ${esc(msg.costStone)} 一键易物</button>`
                  : `<span class="dyw-xzcg-muted">${msg.exchanged ? '已完成交割并收入器物栏' : '主角晒宝展示中，静候群友出价'}</span>`
              }
              <button type="button" class="dyw-xzcg-btn" data-cancel="1">返回</button>
            </div>
          </div>
        `;
        containerEl.querySelector('[data-buy="1"]')?.addEventListener('click', async () => {
          const ok = await handleBuyTreasureCard(msg.id);
          if (ok) onDone();
        });
        containerEl.querySelector('[data-cancel="1"]')?.addEventListener('click', () => onDone());
        return;
      }

      if (panelSpec.kind === 'member-card') {
        const m = members.find((x) => x.name === panelSpec.data?.name) || members[0];
        if (!m) return;
        containerEl.innerHTML = `
          <div class="dyw-xzcg-modal">
            <div class="dyw-xzcg-card">
              <div class="dyw-xzcg-card-head">
                <span class="dyw-xzcg-card-title">${esc(m.name)}</span>
                <span class="dyw-xzcg-rank-stamp">${esc(m.title)}</span>
              </div>
              <div class="dyw-xzcg-muted">境界：${esc(m.realm)} · 势力：${esc(m.sect)} · ${esc(m.bondText)}</div>
              <div>${esc(m.bio)}</div>
            </div>
            <div class="dyw-xzcg-btn-row">
              <button type="button" class="dyw-xzcg-btn is-jade" data-at="1">@TA 传讯</button>
              <button type="button" class="dyw-xzcg-btn is-gold" data-pkt="1">发专属红包</button>
              <button type="button" class="dyw-xzcg-btn" data-cancel="1">返回</button>
            </div>
          </div>
        `;
        containerEl.querySelector('[data-at="1"]')?.addEventListener('click', () => {
          draftInputValue = `@${m.name} `;
          resolveViewState(ensureState()).activeChannel = 'chat';
          onDone();
          refreshAllViews();
        });
        containerEl.querySelector('[data-pkt="1"]')?.addEventListener('click', () => {
          if (bigScreenOpen) {
            bigScreenPanel = { kind: 'send-packet', data: { targetName: m.name } };
            renderBigScreenView();
          } else {
            openDetailOrDrawer('send-packet', { targetName: m.name });
          }
        });
        containerEl.querySelector('[data-cancel="1"]')?.addEventListener('click', () => onDone());
      }
    };

    // Anti-collision router:
    //  - When Big-Screen modal is open: NEVER call bridge.openSubModal again! Switch internal right drawer.
    //  - When inside narrow 380px User L2 pane: open via bridge.openSubModal (L3.5 Escape stack).
    const openDetailOrDrawer = (kind, data = {}) => {
      if (bigScreenOpen && bigScreenBodyEl) {
        bigScreenPanel = { kind, data };
        renderBigScreenView();
        return;
      }
      const titles = {
        'send-packet': '发红包 · 扣减主角灵石/灵物',
        'show-treasure': '晒宝 · 生成鉴宝灵卡',
        'packet-detail': '瑶池红包 · 手气明细榜',
        'treasure-detail': '鉴宝灵卡 · 详情与易物',
        'member-card': '群友道号名片',
      };
      bridge.openSubModal({
        title: titles[kind] || '诸天聊天群详情',
        render(bodyEl, modalCtrl) {
          renderSubPanelContent(bodyEl, { kind, data }, () => {
            modalCtrl.close();
          });
        },
      });
    };

    const buildChannelHtml = (st, stat, isBig, portraitCache = null) => {
      const viewState = resolveViewState(st);
      const ch = viewState.activeChannel || 'chat';
      const cache = portraitCache || new Map();
      let membersCache = null;
      const getMembers = () => {
        if (!membersCache) membersCache = getAllRosterMembers(stat, cache);
        return membersCache;
      };

      if (ch === 'world') {
        const bounties = Array.isArray(st.bounties) ? st.bounties : [];
        return `
          <div class="dyw-xzcg-subview">
            <div class="dyw-xzcg-card">
              <div class="dyw-xzcg-card-head">
                <span class="dyw-xzcg-card-title">诸天跨界悬赏与百宝易物</span>
                <button type="button" class="dyw-xzcg-btn is-jade" data-act="refresh-bounties">⟳ 刷新诸天悬赏</button>
              </div>
              <div class="dyw-xzcg-muted">交割直连主角真实储物袋、器物与功法，重 Roll 自动逆向退还。</div>
            </div>
            ${
              bounties.length > 0
                ? bounties
                    .map((b) => {
                      const owned = getBagQty(stat, b.costItem);
                      const enough = owned >= b.costQty;
                      const rewardQtySuffix =
                        Number(b.rewardQty || 0) > 1 && b.rewardKind !== '器物' && b.rewardKind !== '功法'
                          ? ` ×${Math.floor(Number(b.rewardQty))}`
                          : '';
                      const extraStoneTxt =
                        b.rewardStone &&
                        Number(b.rewardStoneQty) > 0 &&
                        b.rewardStone !== b.rewardName
                          ? ` + ${b.rewardStoneQty} ${esc(b.rewardStone)}`
                          : '';
                      return `
                        <div class="dyw-xzcg-card">
                          <div class="dyw-xzcg-card-head">
                            <span class="dyw-xzcg-card-title">${esc(b.title)}</span>
                            <span class="dyw-xzcg-rank-stamp">${esc(b.publisher)} · ${esc(b.rank)}</span>
                          </div>
                          <div class="dyw-xzcg-muted">需交付：${b.costQty} ${esc(b.costItem)}（当前持有 ${owned}）</div>
                          <div>回馈：${esc(b.rewardName || b.rewardStone || '诸天灵赏')}${rewardQtySuffix}${extraStoneTxt}</div>
                          <div class="dyw-xzcg-muted">${esc(b.rewardDesc || '诸天群友发布的跨界悬赏任务。')}</div>
                          <div class="dyw-xzcg-btn-row">
                            <button type="button" class="dyw-xzcg-btn ${b.done ? '' : 'is-gold'}" data-bounty-id="${esc(b.id)}" ${b.done || !enough ? 'disabled' : ''}>
                              ${b.done ? '已交割完成' : enough ? '一键交付易物' : `缺少 ${esc(b.costItem)}`}
                            </button>
                          </div>
                        </div>
                      `;
                    })
                    .join('')
                : `
                  <div class="dyw-xzcg-card">
                    <div class="dyw-xzcg-card-title">当前暂无跨界悬赏</div>
                    <div class="dyw-xzcg-muted">可点击上方「⟳ 刷新诸天悬赏」向诸天群友征集最新易物悬赏，或等待群友随剧情发布。</div>
                  </div>
                `
            }
          </div>
        `;
      }

      if (ch === 'sect') {
        const rawWorldTime = String(unwrapVal(stat?.世界?.当前时间) ?? '').trim();
        const hasWorldTime = Boolean(rawWorldTime);
        const liveChatKey = String(
          resolveParallelFloorState(rootEl, liveCtx, rawBridge)?.chatId ||
            resolveLiveChatAndFloor(null, st).chatId ||
            'default'
        ).trim() || 'default';
        const recoveryPending = hasWorldTime && hasCardConfirmedSignInRecovery(st, rawWorldTime, liveChatKey);
        const signed = hasWorldTime && !recoveryPending && hasCompletedSignInForTime(st, rawWorldTime, liveChatKey);
        const signInLabel = !hasWorldTime
          ? '历法未就绪'
          : recoveryPending
            ? '补录签到积分 (+35)'
            : signed
              ? '本时辰已签到'
              : '立即签到领灵石';
        return `
          <div class="dyw-xzcg-subview">
            <div class="dyw-xzcg-card">
              <div class="dyw-xzcg-card-head">
                <span class="dyw-xzcg-card-title">仙盟每日签到与群积分阁</span>
                <span class="dyw-xzcg-points-tag">当前积分：${Number(st.points || 0)}</span>
              </div>
              <div class="dyw-xzcg-muted">当前历法：${esc(hasWorldTime ? rawWorldTime : '尚未就绪')} · 签到奖励 60 下品灵石 + 35 群积分</div>
              <div class="dyw-xzcg-btn-row">
                <button type="button" class="dyw-xzcg-btn ${signed || !hasWorldTime ? '' : 'is-gold'}" data-act="signin" ${signed || !hasWorldTime ? 'disabled' : ''}>
                  ${signInLabel}
                </button>
              </div>
            </div>
            ${POINTS_SHOP.map((p) => {
              const canAfford = Number(st.points || 0) >= p.costPoints;
              return `
                <div class="dyw-xzcg-card">
                  <div class="dyw-xzcg-card-head">
                    <span class="dyw-xzcg-card-title">${esc(p.name)}</span>
                    <span class="dyw-xzcg-points-tag">${p.costPoints} 积分</span>
                  </div>
                  <div class="dyw-xzcg-muted">${esc(p.desc)}</div>
                  <div class="dyw-xzcg-btn-row">
                    <button type="button" class="dyw-xzcg-btn is-jade" data-redeem-id="${esc(p.id)}" ${canAfford ? '' : 'disabled'}>
                      ${!canAfford ? '积分不足' : pendingRedemption(st, p) ? '核对并补扣积分' : '兑换入袋'}
                    </button>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        `;
      }

      if (ch === 'members') {
        const members = getMembers();
        return `
          <div class="dyw-xzcg-subview">
            <div class="dyw-xzcg-card">
              <div class="dyw-xzcg-card-head">
                <span class="dyw-xzcg-card-title">诸天聊天群名录（共 ${Number(st.memberCount || 128)} 人）</span>
                <span class="dyw-xzcg-muted">含当前在场道侣与人物</span>
              </div>
            </div>
            ${members
              .map(
                (m) => `
                  <div class="dyw-xzcg-card">
                    <div class="dyw-xzcg-card-head">
                      <span class="dyw-xzcg-card-title">${esc(m.name)}</span>
                      <span class="dyw-xzcg-rank-stamp">${esc(m.title)}</span>
                    </div>
                    <div class="dyw-xzcg-muted">${esc(m.realm)} · ${esc(m.sect)} · ${esc(m.bondText)}</div>
                    <div class="dyw-xzcg-btn-row">
                      <button type="button" class="dyw-xzcg-btn is-jade" data-at-member="${esc(m.name)}">@TA 传讯</button>
                      <button type="button" class="dyw-xzcg-btn" data-member-card="${esc(m.name)}">查看名片</button>
                      <button type="button" class="dyw-xzcg-btn" data-exclusive-pkt="${esc(m.name)}">发专属红包</button>
                    </div>
                  </div>
                `
              )
              .join('')}
          </div>
        `;
      }

      if (ch === 'inbox') {
        const logs = Array.isArray(st.inboxLogs) ? st.inboxLogs : [];
        const pending = bridge.getPendingActions();
        const rollbacks = Array.isArray(st.rollbacks) ? st.rollbacks : [];
        return `
          <div class="dyw-xzcg-subview">
            <div class="dyw-xzcg-card">
              <div class="dyw-xzcg-card-title">个人传讯账本与回滚状态</div>
              <div class="dyw-xzcg-muted">
                待结算单通道队列：${pending.length} 条 · 已落盘楼层快照：${Object.keys(st.floorSnapshots || {}).length} 层 · 历史回滚：${rollbacks.length} 次
              </div>
            </div>
            ${
              logs.length > 0
                ? logs
                    .map(
                      (item) => `
                        <div class="dyw-xzcg-card">
                          <div class="dyw-xzcg-card-head">
                            <span class="dyw-xzcg-muted">${esc(item.time)}</span>
                          </div>
                          <div>${esc(item.text)}</div>
                        </div>
                      `
                    )
                    .join('')
                : '<div class="dyw-xzcg-card"><div class="dyw-xzcg-muted">暂无账本记录。</div></div>'
            }
          </div>
        `;
      }

      // Default: 'chat' channel
      const messages = Array.isArray(st.messages) ? st.messages : [];
      const hiddenCount =
        !viewState.showAllMessages && messages.length > XZCG_MSG_WINDOW
          ? messages.length - XZCG_MSG_WINDOW
          : 0;
      const visibleMessages = hiddenCount > 0 ? messages.slice(-XZCG_MSG_WINDOW) : messages;
      const expandHistoryHtml =
        hiddenCount > 0
          ? `<div class="dyw-xzcg-sys-note"><button type="button" class="dyw-xzcg-btn" data-act="expand-history">展开更早传音（剩余 ${hiddenCount} 条）</button></div>`
          : '';
      const feedHtml =
        expandHistoryHtml +
        visibleMessages
        .map((m) => {
          if (m.type === 'system') {
            return `<div class="dyw-xzcg-sys-note">${esc(m.text)}</div>`;
          }
          const avatarText = esc(String(m.sender || '道').slice(0, 1));
          let resolved = {};
          if (!m.isSelf) {
            const senderKey = String(m.sender || '').trim();
            if (senderKey && cache.has(senderKey)) {
              resolved = cache.get(senderKey);
            } else {
              resolved = bridge.resolvePortrait?.(m.sender, { statData: stat }) || {};
              if (senderKey) cache.set(senderKey, resolved);
            }
          }
          const avatarInner = resolved.url
            ? `<img src="${esc(resolved.url)}" alt="${esc(m.sender)}" referrerpolicy="no-referrer" />`
            : avatarText;

          if (m.type === 'redpacket') {
            return `
              <div class="dyw-xzcg-msg ${m.isSelf ? 'is-self' : ''}">
                <button type="button" class="dyw-xzcg-avatar" data-member-card="${esc(m.sender)}" aria-label="查看${esc(m.sender)}名片">${avatarInner}</button>
                <div class="dyw-xzcg-msg-col">
                  <div class="dyw-xzcg-sender-line">
                    <span class="dyw-xzcg-sender-name">${esc(m.sender)}</span>
                    <span class="dyw-xzcg-rank-stamp">${esc(m.rank || '真仙')}</span>
                    <span class="dyw-xzcg-time-text">${esc(m.time || '')}</span>
                  </div>
                  <div class="dyw-xzcg-packet-card ${m.opened ? 'is-opened' : ''}">
                    <div class="dyw-xzcg-packet-art">${SVG_POUCH}</div>
                    <div class="dyw-xzcg-packet-body">
                      <div class="dyw-xzcg-packet-title">${esc(m.packetTitle)}</div>
                      <div class="dyw-xzcg-packet-sub">
                        ${m.packetMode === 'exclusive' && m.targetName ? `专属 · @${esc(m.targetName)}` : '拼手气 · 逆天造化'}${m.bonusItem && Number(m.bonusQty || 0) > 0 ? ` · 附赠「${esc(m.bonusItem)}」` : ''}
                      </div>
                      <button type="button" class="dyw-xzcg-packet-btn" data-open-pkt="${esc(m.id)}">
                        ${m.opened ? '查看手气榜' : '点击拆开'}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            `;
          }

          if (m.type === 'treasure') {
            return `
              <div class="dyw-xzcg-msg ${m.isSelf ? 'is-self' : ''}">
                <button type="button" class="dyw-xzcg-avatar" data-member-card="${esc(m.sender)}" aria-label="查看${esc(m.sender)}名片">${avatarInner}</button>
                <div class="dyw-xzcg-msg-col">
                  <div class="dyw-xzcg-sender-line">
                    <span class="dyw-xzcg-sender-name">${esc(m.sender)}</span>
                    <span class="dyw-xzcg-rank-stamp">${esc(m.rank || '合体')}</span>
                    <span class="dyw-xzcg-time-text">${esc(m.time || '')}</span>
                  </div>
                  <button type="button" class="dyw-xzcg-treasure-card" data-open-treasure="${esc(m.id)}">
                    <div class="dyw-xzcg-treasure-art">${SVG_SWORD}</div>
                    <div class="dyw-xzcg-treasure-body">
                      <div class="dyw-xzcg-treasure-title">${esc(m.treasureName)}</div>
                      <div class="dyw-xzcg-treasure-meta">
                        ${esc(m.grade)}${m.exchanged ? ' · 已交割' : Number(m.costQty) > 0 ? ` · 易物 ${m.costQty} ${esc(m.costStone)}` : ' · 点击鉴宝'}
                      </div>
                    </div>
                  </button>
                </div>
              </div>
            `;
          }

          return `
            <div class="dyw-xzcg-msg ${m.isSelf ? 'is-self' : ''}">
              <button type="button" class="dyw-xzcg-avatar" data-member-card="${esc(m.sender)}" aria-label="查看${esc(m.sender)}名片">${avatarInner}</button>
              <div class="dyw-xzcg-msg-col">
                <div class="dyw-xzcg-sender-line">
                  <span class="dyw-xzcg-sender-name">${esc(m.sender)}</span>
                  <span class="dyw-xzcg-rank-stamp">${esc(m.rank || '修士')}</span>
                  <span class="dyw-xzcg-time-text">${esc(m.time || '')}</span>
                </div>
                <div class="dyw-xzcg-bubble">${esc(m.text ?? m.content ?? '')}</div>
              </div>
            </div>
          `;
        })
        .join('');

      const effectiveImmediate = resolveEffectiveImmediate(st);
      const isWaiting = Boolean(st.awaitingReply || isDispatchingImmediate);
      const pending = bridge.getPendingActions();

      return `
        ${
          !isBig
            ? `
          <button type="button" class="dyw-xzcg-roster-bar" data-act="toggle-roster">
            <span class="dyw-xzcg-roster-left">${SVG_USERS}<span>诸天聊天群 (${Number(st.memberCount || 128)}人)</span></span>
            <span>${viewState.rosterExpanded ? '收起 ▲' : '群友 ▼'}</span>
          </button>
          ${
            viewState.rosterExpanded
              ? `<div class="dyw-xzcg-roster-drawer">
                  ${getMembers()
                    .slice(0, 8)
                    .map(
                      (m) =>
                        `<button type="button" class="dyw-xzcg-member-chip" data-member-card="${esc(m.name)}"><span>${esc(m.name)}</span><span class="dyw-xzcg-muted">${esc(m.title)}</span></button>`
                    )
                    .join('')}
                </div>`
              : ''
          }
        `
            : ''
        }
        <div class="dyw-xzcg-feed" data-chat-feed="1">
          ${feedHtml}
          ${
            isWaiting
              ? `<div class="dyw-xzcg-typing-banner" data-typing-banner="1" role="status" aria-live="polite"><span class="dyw-xzcg-typing-left"><span class="dyw-xzcg-typing-dot"></span><span>✦ 诸天群友正在神念传音...</span></span><button type="button" class="dyw-xzcg-cancel-btn" data-act="cancel-wait">⏹ 取消等待</button></div>`
              : ''
          }
        </div>
        ${
          pending.length > 0 && !isWaiting
            ? `<div class="dyw-xzcg-pending-bar" data-pending-bar="1"><span>待随下轮结算：${pending.length} 条互动</span><button type="button" class="dyw-xzcg-btn is-jade" data-act="flush-pending">⚡ 立即神念传讯</button></div>`
            : ''
        }
        ${
          viewState.lotusOpen
            ? `<div class="dyw-xzcg-lotus-drawer">
                <div class="dyw-xzcg-muted">快捷水群短语与一键操作</div>
                <div class="dyw-xzcg-quick-phrases">
                  ${QUICK_PHRASES.map(
                    (p, idx) =>
                      `<button type="button" class="dyw-xzcg-btn" data-quick-phrase="${idx}">${esc(p.slice(0, 14))}...</button>`
                  ).join('')}
                  <button type="button" class="dyw-xzcg-btn is-gold" data-act="signin">一键群签到</button>
                </div>
              </div>`
            : ''
        }
        <div class="dyw-xzcg-tools">
          <div class="dyw-xzcg-tool-group">
            <button type="button" class="dyw-xzcg-tool-btn" data-act="send-packet">发红包</button>
            <button type="button" class="dyw-xzcg-tool-btn" data-act="show-treasure">晒宝</button>
            <button type="button" class="dyw-xzcg-tool-btn" data-act="summon-bigshot">诸天摇人</button>
          </div>
          <button type="button" role="switch" aria-checked="${effectiveImmediate ? 'true' : 'false'}" class="dyw-xzcg-switch-btn ${effectiveImmediate ? 'is-on' : ''}" data-act="toggle-immediate">
            <span class="dyw-xzcg-switch-track"><span class="dyw-xzcg-switch-knob"></span></span>
            <span>即时传音</span>
          </button>
        </div>
        <div class="dyw-xzcg-composer">
          <button type="button" class="dyw-xzcg-lotus-btn ${viewState.lotusOpen ? 'is-active' : ''}" data-act="toggle-lotus" aria-label="快捷水群与签到">${SVG_LOTUS}</button>
          <input type="text" class="dyw-xzcg-input" data-chat-input="1" value="${esc(draftInputValue)}" placeholder="请输入传讯内容..." />
          <button type="button" class="dyw-xzcg-send-btn" data-act="send-chat" ${isWaiting ? 'disabled' : ''}>${SVG_SEND}<span>${isWaiting ? '传音中' : '传讯'}</span></button>
        </div>
      `;
    };

    const buildChannelTabsHtml = (st) => {
      const ch = resolveViewState(st).activeChannel || 'chat';
      const unopened = (st.messages || []).filter((m) => m.type === 'redpacket' && !m.opened).length;
      const badgeNum = unopened > 0 ? unopened : Number(st.unreadCount || 0);
      const desktopTabs = [
        { id: 'world', label: '世界' },
        { id: 'chat', label: '诸天聊天群', badge: badgeNum },
        { id: 'sect', label: '宗门' },
        { id: 'members', label: '好友' },
        { id: 'inbox', label: '消息' },
      ];
      const mobilePrimary = [
        { id: 'chat', label: '全部' },
        { id: 'members', label: '群友' },
        { id: 'sect', label: '仙盟' },
      ];
      return `
        <div class="dyw-xzcg-tabs-desktop" role="tablist">
          ${desktopTabs
            .map(
              (t) =>
                `<button type="button" role="tab" aria-selected="${ch === t.id ? 'true' : 'false'}" class="dyw-xzcg-tab-desk ${ch === t.id ? 'is-active' : ''}" data-channel="${t.id}"><span>${t.label}</span>${t.badge ? `<span class="dyw-xzcg-unread">${t.badge}</span>` : ''}</button>`
            )
            .join('')}
        </div>
        <div class="dyw-xzcg-tabs-mobile">
          <div class="dyw-xzcg-capsule-row" role="tablist">
            ${mobilePrimary
              .map(
                (t) =>
                  `<button type="button" role="tab" aria-selected="${ch === t.id ? 'true' : 'false'}" class="dyw-xzcg-capsule-btn ${ch === t.id ? 'is-active' : ''}" data-channel="${t.id}">${t.label}</button>`
              )
              .join('')}
          </div>
          <div class="dyw-xzcg-mob-subrow">
            <button type="button" class="dyw-xzcg-btn ${ch === 'world' ? 'is-gold' : ''}" data-channel="world">世界悬赏</button>
            <button type="button" class="dyw-xzcg-btn ${ch === 'inbox' ? 'is-gold' : ''}" data-channel="inbox">消息账本</button>
          </div>
        </div>
      `;
    };

    const buildLegacyArchiveBannerHtml = () => {
      const legacyInfo = rawBridge?.getLegacyArchiveStatus?.() || { status: 'none' };
      if (legacyInfo.status === 'readonly') {
        return `<div class="dyw-xzcg-pending-bar" data-xzcg-readonly-banner="1" style="flex-direction:column;align-items:stretch;gap:6px;word-break:break-word;overflow-wrap:anywhere;">
          <span>🔒 ${esc(legacyInfo.reason || '检测到高版本或异常旧档，已启用只读保护')}</span>
        </div>`;
      }
      if (legacyInfo.status === 'unconfirmed_legacy' && !legacyBannerDeferred) {
        return `<div class="dyw-xzcg-pending-bar" data-xzcg-legacy-banner="1" style="flex-direction:column;align-items:stretch;gap:6px;word-break:break-word;overflow-wrap:anywhere;">
          <span>📦 ${esc(legacyInfo.summary || '检测到升级前聊天群旧档，请选择是否接入当前回复分支：')}</span>
          <div style="display:flex;flex-wrap:wrap;gap:6px;min-width:0;">
            <button type="button" class="dyw-xzcg-btn is-gold" data-xzcg-legacy-choice="adopt" style="max-width:100%;white-space:normal;">接入当前分支</button>
            <button type="button" class="dyw-xzcg-btn is-jade" data-xzcg-legacy-choice="restart" style="max-width:100%;white-space:normal;">从当前分支重新开始</button>
            <button type="button" class="dyw-xzcg-btn" data-xzcg-legacy-choice="defer" style="max-width:100%;white-space:normal;">稍后决定</button>
          </div>
        </div>`;
      }
      if (lastRecoverableSnapshot) {
        return `<div class="dyw-xzcg-pending-bar" data-xzcg-recover-banner="1" style="flex-wrap:wrap;gap:6px;word-break:break-word;overflow-wrap:anywhere;">
          <span>⚠ 上次楼层快照保存未确认，已保留恢复副本</span>
          <button type="button" class="dyw-xzcg-btn is-gold" data-xzcg-retry-sync="1">重试保存快照</button>
        </div>`;
      }
      return '';
    };

    const bindCommonInteractions = (scopeEl) => {
      scopeEl.querySelectorAll('[data-xzcg-legacy-choice]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          if (btn.disabled) return;
          const choice = btn.getAttribute('data-xzcg-legacy-choice') || '';
          if (choice === 'defer') {
            legacyBannerDeferred = true;
            await rawBridge?.resolveLegacyArchiveChoice?.('defer');
            refreshAllViews();
            return;
          }
          const allBtns = [...scopeEl.querySelectorAll('[data-xzcg-legacy-choice]')];
          allBtns.forEach((b) => {
            b.disabled = true;
          });
          try {
            const res = await rawBridge?.resolveLegacyArchiveChoice?.(choice);
            if (res?.ok) {
              legacyBannerDeferred = false;
              refreshAllViews();
            }
          } finally {
            allBtns.forEach((b) => {
              if (b.isConnected) b.disabled = false;
            });
          }
        });
      });

      scopeEl.querySelector('[data-xzcg-retry-sync="1"]')?.addEventListener('click', async (ev) => {
        const btn = ev.currentTarget;
        if (!lastRecoverableSnapshot || btn.disabled) return;
        if (!stillCurrent(retryTarget)) {
          rawBridge.notify?.('warning', '请回到原楼层和回复重试保存');
          return;
        }
        btn.disabled = true;
        try {
          const snapToRetry = lastRecoverableSnapshot;
          const pf = resolveParallelFloorState(rootEl, liveCtx, rawBridge);
          const res = await syncXzcgStateToParallelFloor(pf, snapToRetry, rawBridge);
          if (res?.ok && stillCurrent(retryTarget)) {
            const syncedReceipts = snapToRetry?.settlementReceipts;
            if (syncedReceipts && typeof syncedReceipts === 'object') {
              for (const rv of Object.values(syncedReceipts)) {
                if (rv?.phase === 'completed') {
                  pendingSettlementRecoveryMap.delete(rv.opId);
                }
              }
            }
            commitCompatStateOnly(snapToRetry);
            lastRecoverableSnapshot = null;
            rawBridge.notify?.('success', '已成功补存聊天群当层快照');
            refreshAllViews();
          }
        } finally {
          if (btn.isConnected) btn.disabled = false;
        }
      });

      scopeEl.querySelectorAll('[data-channel]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const nextCh = btn.getAttribute('data-channel') || 'chat';
          const st = ensureState();
          const viewState = resolveViewState(st);
          viewState.activeChannel = nextCh;
          if (nextCh === 'chat' && Number(st?.unreadCount || 0) > 0) {
            bridge.setWidgetState((prev) => ({ ...prev, unreadCount: 0 }));
          }
          refreshAllViews();
        });
      });

      scopeEl.querySelector('[data-act="toggle-roster"]')?.addEventListener('click', () => {
        const viewState = resolveViewState(ensureState());
        viewState.rosterExpanded = !viewState.rosterExpanded;
        refreshAllViews();
      });

      scopeEl.querySelector('[data-act="toggle-lotus"]')?.addEventListener('click', () => {
        const viewState = resolveViewState(ensureState());
        viewState.lotusOpen = !viewState.lotusOpen;
        refreshAllViews();
      });

      scopeEl.querySelector('[data-act="expand-history"]')?.addEventListener('click', () => {
        const viewState = resolveViewState(ensureState());
        viewState.showAllMessages = true;
        refreshAllViews();
      });

      scopeEl.querySelector('[data-act="toggle-immediate"]')?.addEventListener('click', () => {
        bridge.setWidgetState((prev) => {
          const currentlyImmediate = resolveEffectiveImmediate(prev);
          const nextImmediate = !currentlyImmediate;
          return {
            ...prev,
            sendModePref: nextImmediate ? 'immediate' : 'buffer',
            bufferOnly: !nextImmediate,
          };
        });
        refreshAllViews();
      });

      scopeEl.querySelector('[data-act="cancel-wait"]')?.addEventListener('click', () => {
        handleCancelWait();
      });

      scopeEl.querySelector('[data-act="flush-pending"]')?.addEventListener('click', () => {
        void handleFlushPendingNow();
      });

      scopeEl.querySelectorAll('[data-act="refresh-bounties"]').forEach((btn) => {
        btn.addEventListener('click', () => {
          void handleRefreshBounties();
        });
      });

      scopeEl.querySelectorAll('[data-act="send-packet"]').forEach((btn) => {
        btn.addEventListener('click', () => {
          openDetailOrDrawer('send-packet');
        });
      });

      scopeEl.querySelectorAll('[data-act="show-treasure"]').forEach((btn) => {
        btn.addEventListener('click', () => {
          openDetailOrDrawer('show-treasure');
        });
      });

      scopeEl.querySelectorAll('[data-act="summon-bigshot"]').forEach((btn) => {
        btn.addEventListener('click', () => {
          void handleSummonBigshot();
        });
      });

      scopeEl.querySelectorAll('[data-act="signin"]').forEach((btn) => {
        btn.addEventListener('click', () => {
          void handleSignIn();
        });
      });

      scopeEl.querySelector('[data-act="open-bigscreen"]')?.addEventListener('click', () => {
        openBigScreenModal();
      });

      scopeEl.querySelectorAll('[data-open-pkt]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.getAttribute('data-open-pkt');
          if (id) void handleOpenRedPacket(id);
        });
      });

      scopeEl.querySelectorAll('[data-open-treasure]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.getAttribute('data-open-treasure');
          if (id) openDetailOrDrawer('treasure-detail', { msgId: id });
        });
      });

      scopeEl.querySelectorAll('[data-member-card]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const name = btn.getAttribute('data-member-card');
          if (name) openDetailOrDrawer('member-card', { name });
        });
      });

      scopeEl.querySelectorAll('[data-at-member]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const name = btn.getAttribute('data-at-member');
          if (!name) return;
          draftInputValue = `@${name} `;
          resolveViewState(ensureState()).activeChannel = 'chat';
          refreshAllViews();
        });
      });

      scopeEl.querySelectorAll('[data-exclusive-pkt]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const name = btn.getAttribute('data-exclusive-pkt');
          if (name) openDetailOrDrawer('send-packet', { targetName: name });
        });
      });

      scopeEl.querySelectorAll('[data-bounty-id]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.getAttribute('data-bounty-id');
          if (id) void handleCompleteBounty(id);
        });
      });

      scopeEl.querySelectorAll('[data-redeem-id]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.getAttribute('data-redeem-id');
          const spec = POINTS_SHOP.find((x) => x.id === id);
          if (spec) void handleRedeemPoints(spec);
        });
      });

      scopeEl.querySelectorAll('[data-quick-phrase]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number(btn.getAttribute('data-quick-phrase') || 0);
          const phrase = QUICK_PHRASES[idx];
          if (phrase) {
            resolveViewState(ensureState()).lotusOpen = false;
            void handleSendChat(phrase);
          }
        });
      });

      isolateFormControls(scopeEl);

      const inputEl = scopeEl.querySelector('[data-chat-input="1"]');
      const sendBtn = scopeEl.querySelector('[data-act="send-chat"]');
      if (inputEl) {
        inputEl.addEventListener('input', () => {
          draftInputValue = inputEl.value;
        });
        inputEl.addEventListener('keydown', (ev) => {
          if (ev.key === 'Escape') return;
          ev.stopPropagation();
          if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing && ev.keyCode !== 229) {
            ev.preventDefault();
            void handleSendChat(inputEl.value);
          }
        });
      }
      sendBtn?.addEventListener('click', () => {
        const val = inputEl ? inputEl.value : draftInputValue;
        void handleSendChat(val);
      });

      scrollFeedToBottom(scopeEl);
    };

    // Big-Screen Multi-Column Renderer (runs inside bridge.openSubModal without nesting)
    const renderBigScreenView = () => {
      if (!bigScreenBodyEl) return;
      const st = ensureState();
      const stat = readLiveStatDataCompat(bridge);
      const portraitCache = new Map();
      const members = getAllRosterMembers(stat, portraitCache);
      const rawWorldTime = String(unwrapVal(stat?.世界?.当前时间) ?? '').trim();
      const hasWorldTime = Boolean(rawWorldTime);
      const liveChatKey = String(
        resolveParallelFloorState(rootEl, liveCtx, rawBridge)?.chatId ||
          resolveLiveChatAndFloor(null, st).chatId ||
          'default'
      ).trim() || 'default';
      const recoveryPending = hasWorldTime && hasCardConfirmedSignInRecovery(st, rawWorldTime, liveChatKey);
      const signed = hasWorldTime && !recoveryPending && hasCompletedSignInForTime(st, rawWorldTime, liveChatKey);
      const bigSignInLabel = !hasWorldTime
        ? '历法未就绪'
        : recoveryPending
          ? '补录签到积分 (+35)'
          : signed
            ? '本时辰已签到'
            : '每日签到 +60灵石';
      const pending = bridge.getPendingActions();

      const isMob = resolveIsMobile();
      const modeClass = isMob ? 'is-mobile-mode' : 'is-desktop-mode';

      bigScreenBodyEl.innerHTML = `
        <div class="dyw-xzcg is-big-shell ${modeClass}">
          <div class="dyw-xzcg-big-layout${bigScreenPanel ? ' has-drawer' : ''}">
            <!-- Left Rail: Iconic Immortals & Daily Sign-in Summary -->
            <div class="dyw-xzcg-big-col dyw-xzcg-big-rail">
              <div class="dyw-xzcg-card-head">
                <span class="dyw-xzcg-card-title">诸天仙友</span>
                <span class="dyw-xzcg-points-tag">${Number(st.points || 0)} 分</span>
              </div>
              <button type="button" class="dyw-xzcg-btn ${signed || !hasWorldTime ? '' : 'is-gold'}" data-act="signin" ${signed || !hasWorldTime ? 'disabled' : ''}>
                ${bigSignInLabel}
              </button>
              ${members
                .slice(0, 7)
                .map((m) => {
                  const av = m.portraitUrl
                    ? `<img src="${esc(m.portraitUrl)}" alt="${esc(m.name)}" referrerpolicy="no-referrer" />`
                    : esc(m.glyph);
                  return `
                    <button type="button" class="dyw-xzcg-rail-card" data-member-card="${esc(m.name)}">
                      <span class="dyw-xzcg-avatar">${av}</span>
                      <span>
                        <span class="dyw-xzcg-sender-name" style="display:block;">${esc(m.name)}</span>
                        <span class="dyw-xzcg-muted" style="display:block;">${esc(m.title)} · ${esc(m.realm.slice(0, 4))}</span>
                      </span>
                    </button>
                  `;
                })
                .join('')}
              <div class="dyw-xzcg-muted">待结算动作：${pending.length} 条</div>
            </div>

            <!-- Center Stage: Channel Bar + Chat Feed / SubView + Composer -->
            <div class="dyw-xzcg-big-col" data-big-center="1">
              ${buildChannelTabsHtml(st)}
              ${buildChannelHtml(st, stat, true, portraitCache)}
            </div>

            ${
              bigScreenPanel
                ? `
                  <!-- Right Column: Anti-Collision Inner Sub-Drawer -->
                  <div class="dyw-xzcg-big-col" data-big-right="1">
                    <div class="dyw-xzcg-card-head">
                      <span class="dyw-xzcg-card-title">群内交互操作面板</span>
                      <button type="button" class="dyw-xzcg-btn" data-close-inner="1">收起</button>
                    </div>
                    <div data-inner-slot="1"></div>
                  </div>
                `
                : ''
            }
          </div>
        </div>
      `;

      bindCommonInteractions(bigScreenBodyEl);

      if (bigScreenPanel) {
        const slot = bigScreenBodyEl.querySelector('[data-inner-slot="1"]');
        if (slot) {
          renderSubPanelContent(slot, bigScreenPanel, () => {
            bigScreenPanel = null;
            renderBigScreenView();
          });
        }
        bigScreenBodyEl.querySelector('[data-close-inner="1"]')?.addEventListener('click', () => {
          bigScreenPanel = null;
          renderBigScreenView();
        });
      }
    };

    const cleanupBigScreenListeners = () => {
      if (bigScreenEscHandler && typeof window !== 'undefined') {
        window.removeEventListener('keydown', bigScreenEscHandler, true);
        bigScreenEscHandler = null;
      }
      if (bigScreenBodyEl) {
        const maskEl = bigScreenBodyEl.closest?.('.nyp-widget-submodal-mask');
        maskEl?.removeAttribute('data-xzcg-bigscreen');
      }
      bigScreenOpen = false;
      bigScreenBodyEl = null;
      bigScreenPanel = null;
    };

    const openBigScreenModal = () => {
      if (bigScreenOpen) return;
      bigScreenPanel = null;
      bridge.openSubModal({
        widgetId: 'xiuzhen-chat-group-bigscreen',
        title: '诸天聊天群 · 诸天宽屏视界',
        render(bodyEl) {
          bigScreenOpen = true;
          bigScreenBodyEl = bodyEl;
          const maskEl = bodyEl.closest?.('.nyp-widget-submodal-mask');
          if (maskEl) {
            maskEl.setAttribute('data-xzcg-bigscreen', '1');
          }
          // Capture Escape locally: close inner drawer first before letting L3.5 stack close Big-Screen modal
          bigScreenEscHandler = (ev) => {
            if (ev.key === 'Escape' && bigScreenOpen && bigScreenPanel) {
              ev.preventDefault();
              ev.stopPropagation();
              ev.stopImmediatePropagation?.();
              bigScreenPanel = null;
              renderBigScreenView();
            }
          };
          if (typeof window !== 'undefined') {
            window.addEventListener('keydown', bigScreenEscHandler, true);
          }
          renderBigScreenView();
        },
        onClose() {
          cleanupBigScreenListeners();
          renderInlineView();
        },
      });
    };

    // Narrow 380px / Mobile Inline View
    const renderInlineView = () => {
      const st = ensureState();
      const stat = readLiveStatDataCompat(bridge);
      const modeClass = resolveIsMobile() ? 'is-mobile-mode' : 'is-desktop-mode';
      const seal = resolveGroupSealText(stat);
      const outputMode = getHostOutputMode();

      rootEl.innerHTML = `
        <div class="dyw-xzcg ${modeClass}">
          <div class="dyw-xzcg-header">
            <div class="dyw-xzcg-brand">
              <span class="dyw-xzcg-title">诸天聊天群</span>
              <span class="dyw-xzcg-seal ${seal.isTrueGrade ? '' : 'is-normal'}">${esc(seal.text)}</span>
              <span class="dyw-xzcg-channel-badge ${outputMode === 'extra-api' ? 'is-extra' : 'is-main'}">${outputMode === 'extra-api' ? '⚡ 分神推演' : '✦ 随卷直出'}</span>
            </div>
            <div class="dyw-xzcg-header-ops">
              <button type="button" class="dyw-xzcg-btn is-jade" data-act="open-bigscreen">⤢ 大屏</button>
            </div>
          </div>
          ${buildLegacyArchiveBannerHtml()}
          ${buildChannelTabsHtml(st)}
          ${buildChannelHtml(st, stat, false)}
        </div>
      `;

      applyNarrowWidthClasses(rootEl?.clientWidth || 0);
      bindCommonInteractions(rootEl);
    };

    // --- MVU & Host Reprocess Atomic Ledger Guard Lifecycle ---
    const clearMvuLockSafetyTimer = () => {
      if (mvuLockSafetyTimer !== null) {
        clearTimeout(mvuLockSafetyTimer);
        mvuLockSafetyTimer = null;
      }
    };

    const setLocalMvuLock = (locked) => {
      localMvuUpdateLock = Boolean(locked);
      clearMvuLockSafetyTimer();
      if (localMvuUpdateLock) {
        mvuLockSafetyTimer = setTimeout(() => {
          mvuLockSafetyTimer = null;
          localMvuUpdateLock = false;
        }, 180000);
      }
    };

    const clearMvuVerifyTimer = () => {
      if (mvuVerifyTimer !== null) {
        clearTimeout(mvuVerifyTimer);
        mvuVerifyTimer = null;
      }
    };

    const resolveReprocessTargetFloor = (detail) => {
      const rt = resolveHostRuntime();
      const st = bridge.getWidgetState() || {};
      const chatId =
        String(
          detail?.chatId || rt.stCtx?.chatId || rt.stCtx?.characterId || st.lastKnownChatId || 'default'
        ).trim() || 'default';
      if (detail && detail.messageId !== undefined && detail.messageId !== null && detail.messageId !== '') {
        const explicitFloor = Number(detail.messageId);
        if (Number.isFinite(explicitFloor)) {
          const f = Math.max(0, Math.floor(explicitFloor));
          const msg = Array.isArray(rt.stCtx?.chat) ? rt.stCtx.chat[f] : null;
          const swipeId = Number.isInteger(detail.swipeId)
            ? detail.swipeId
            : Number.isInteger(msg?.swipe_id)
              ? msg.swipe_id
              : 0;
          return { chatId, floorNum: f, swipeId, scopedKey: `${chatId}::${f}` };
        }
      }
      if (rt.stCtx && Array.isArray(rt.stCtx.chat) && rt.stCtx.chat.length > 0) {
        for (let i = rt.stCtx.chat.length - 1; i >= 0; i -= 1) {
          const msg = rt.stCtx.chat[i];
          if (!msg || msg.is_system || msg.is_user) continue;
          const swipeId = Number.isInteger(msg.swipe_id) ? msg.swipe_id : 0;
          return { chatId, floorNum: i, swipeId, scopedKey: `${chatId}::${i}` };
        }
        const lastIdx = rt.stCtx.chat.length - 1;
        const lastMsg = rt.stCtx.chat[lastIdx];
        return {
          chatId,
          floorNum: lastIdx,
          swipeId: Number.isInteger(lastMsg?.swipe_id) ? lastMsg.swipe_id : 0,
          scopedKey: `${chatId}::${lastIdx}`,
        };
      }
      const fallbackFloor = Number.isFinite(Number(st.lastKnownFloor))
        ? Math.max(0, Math.floor(Number(st.lastKnownFloor)))
        : 0;
      return { chatId, floorNum: fallbackFloor, swipeId: 0, scopedKey: `${chatId}::${fallbackFloor}` };
    };

    const getMatchingLedgerForTarget = (target) => {
      if (!target) return null;
      const st = bridge.getWidgetState() || {};
      const ledger = st?.floorLedgers?.[target.scopedKey];
      if (!ledger) return null;
      if (Number(ledger.floorNum) !== Number(target.floorNum)) return null;
      if (Number(ledger.swipeId) !== Number(target.swipeId)) return null;
      return ledger;
    };

    const syncHostBridgeFromPersistedStat = async (persistedStat, ledger) => {
      if (!persistedStat || !ledger || typeof bridge?.mutateStatData !== 'function') return;
      const bagKeys = new Set(Object.keys(ledger.netBagDeltas || {}));
      const artifactKeys = new Set(Object.keys(ledger.grantedArtifacts || {}));
      const artKeys = new Set(Object.keys(ledger.grantedArts || {}));
      if (bagKeys.size === 0 && artifactKeys.size === 0 && artKeys.size === 0) return;
      try {
        await bridge.mutateStatData((draft) => {
          applyTargetSectionDiff(draft, persistedStat, bagKeys, artifactKeys, artKeys);
        });
      } catch (err) {
        console.warn('[xiuzhen-chat-group] host bridge sync after reprocess failed:', err);
      }
    };

    // Strict exact-floor post-verification: reads ONLY { type: 'message', message_id: origin.floorNum }, NEVER falls back to floor - 1!
    const verifyExactFloorLedger = async (origin, attempt = 0) => {
      if (!origin) return;
      const rt = resolveHostRuntime();
      const ledger = getMatchingLedgerForTarget(origin);
      if (!ledger) {
        if (mvuUpdateOrigin === origin) mvuUpdateOrigin = null;
        passiveUpdateViews();
        return;
      }

      if (!rt.mvu || typeof rt.mvu.getMvuData !== 'function') {
        if (mvuUpdateOrigin === origin) mvuUpdateOrigin = null;
        passiveUpdateViews();
        return;
      }

      const exactScope = { type: 'message', message_id: origin.floorNum };
      let exactMvu = null;
      try {
        exactMvu = rt.mvu.getMvuData(exactScope);
      } catch (err) {
        console.warn('[xiuzhen-chat-group] exact floor verify getMvuData failed:', err);
      }

      const persistedStat = unwrapMvuVal(exactMvu?.stat_data);
      if (!persistedStat || typeof persistedStat !== 'object' || !unwrapMvuVal(persistedStat.主角)) {
        // Exact floor is still in transient unset/flush window -> retry up to 2 times, NEVER write to floor - 1!
        if (attempt < 2) {
          clearMvuVerifyTimer();
          const delayMs = attempt === 0 ? 120 : 260;
          mvuVerifyTimer = setTimeout(() => {
            mvuVerifyTimer = null;
            void verifyExactFloorLedger(origin, attempt + 1);
          }, delayMs);
        } else {
          if (mvuUpdateOrigin === origin) mvuUpdateOrigin = null;
        }
        return;
      }

      if (origin.mode === 'with-ledger') {
        // Incremental repair path: NEVER replay netBagDeltas! Shift expectedBag if persisted qty changed.
        const shiftedExpected = { ...(ledger.expectedBag || {}) };
        const shiftedBase = { ...(ledger.baseBag || {}) };
        let shifted = false;
        for (const [k, deltaRaw] of Object.entries(ledger.netBagDeltas || {})) {
          const delta = Math.trunc(Number(deltaRaw || 0));
          if (!delta) continue;
          if (isAssetWalletCorrupt(persistedStat, k)) continue;
          const liveQty = readAssetQty(persistedStat, k);
          if (liveQty !== Number(shiftedExpected[k] ?? 0)) {
            shiftedExpected[k] = liveQty;
            shiftedBase[k] = Math.max(0, liveQty - delta);
            shifted = true;
          }
        }
        if (shifted) {
          bridge.setWidgetState((prev) => {
            const nextLedgers = { ...(prev?.floorLedgers || {}) };
            if (nextLedgers[origin.scopedKey]) {
              nextLedgers[origin.scopedKey] = {
                ...nextLedgers[origin.scopedKey],
                baseBag: shiftedBase,
                expectedBag: shiftedExpected,
                updatedAt: Date.now(),
              };
            }
            return { ...prev, floorLedgers: nextLedgers };
          });
          await syncHostBridgeFromPersistedStat(persistedStat, ledger);
        }
        if (mvuUpdateOrigin === origin) mvuUpdateOrigin = null;
        passiveUpdateViews();
        return;
      }

      // origin.mode === 'wiped-base'
      if (!origin.mergedInMemory && !statMatchesLedger(persistedStat, ledger)) {
        // Fallback when reprocess bypassed ended_for_zod: apply once strictly to exact floorNum (NEVER floor - 1!)
        const nextMvu = clonePlainData(exactMvu);
        const mergeRes = applyLedgerToStatDataInPlace(nextMvu.stat_data, ledger);
        if (mergeRes.changed) {
          if (nextMvu.schema === undefined) {
            nextMvu.schema = '没有用别管这个';
          }
          try {
            if (typeof rt.mvu.replaceMvuData === 'function') {
              syncMvuDisplayHeroWallet(nextMvu);
              await rt.mvu.replaceMvuData(nextMvu, exactScope);
              if (shouldSyncToChatVariables(rt.stCtx)) {
                const chatMvu = clonePlainData(rt.mvu.getMvuData({ type: 'chat' }) || {});
                if (!chatMvu.stat_data || typeof chatMvu.stat_data !== 'object') {
                  chatMvu.stat_data = clonePlainData(nextMvu.stat_data);
                } else {
                  applyTargetSectionDiff(
                    chatMvu.stat_data,
                    nextMvu.stat_data,
                    new Set(Object.keys(ledger.netBagDeltas || {})),
                    new Set(Object.keys(ledger.grantedArtifacts || {})),
                    new Set(Object.keys(ledger.grantedArts || {}))
                  );
                }
                syncMvuDisplayHeroWallet(chatMvu);
                if (chatMvu.schema === undefined) chatMvu.schema = nextMvu.schema;
                await rt.mvu.replaceMvuData(chatMvu, { type: 'chat' });
              }
            }
          } catch (err) {
            console.warn('[xiuzhen-chat-group] exact floor fallback merge write failed:', err);
          }
          origin.mergedInMemory = true;
          bridge.setWidgetState((prev) => {
            const nextLedgers = { ...(prev?.floorLedgers || {}) };
            if (nextLedgers[origin.scopedKey]) {
              nextLedgers[origin.scopedKey] = {
                ...nextLedgers[origin.scopedKey],
                expectedBag: mergeRes.nextExpectedBag,
                updatedAt: Date.now(),
              };
            }
            const nextLogs = Array.isArray(prev?.inboxLogs) ? [...prev.inboxLogs] : [];
            nextLogs.unshift({
              id: `mvu_guard_${Date.now()}`,
              time: '护账',
              text: `楼层 #${origin.floorNum} 变量重算已完成群资产护账核验`,
            });
            return { ...prev, floorLedgers: nextLedgers, inboxLogs: nextLogs.slice(0, 24) };
          });
          await syncHostBridgeFromPersistedStat(nextMvu.stat_data, ledger);
        }
      } else {
        await syncHostBridgeFromPersistedStat(persistedStat, ledger);
      }

      if (mvuUpdateOrigin === origin) mvuUpdateOrigin = null;
      passiveUpdateViews();
    };

    const scheduleExactFloorVerify = (origin, delayMs = 120) => {
      clearMvuVerifyTimer();
      mvuVerifyTimer = setTimeout(() => {
        mvuVerifyTimer = null;
        void verifyExactFloorLedger(origin, 0);
      }, delayMs);
    };

    const handleHostReprocessStart = (ev) => {
      if (handledCustomEvents && ev && typeof ev === 'object') {
        if (handledCustomEvents.has(ev)) return;
        handledCustomEvents.add(ev);
      }
      setLocalMvuLock(true);
      clearMvuVerifyTimer();
      const target = resolveReprocessTargetFloor(ev?.detail || null);
      const ledger = getMatchingLedgerForTarget(target);
      if (ledger) {
        mvuUpdateOrigin = {
          scopedKey: target.scopedKey,
          floorNum: target.floorNum,
          swipeId: target.swipeId,
          mode: 'wiped-base',
          mergedInMemory: false,
          hostReprocessActive: true,
        };
      } else {
        mvuUpdateOrigin = null;
      }
    };

    const handleHostReprocessDone = (ev) => {
      if (handledCustomEvents && ev && typeof ev === 'object') {
        if (handledCustomEvents.has(ev)) return;
        handledCustomEvents.add(ev);
      }
      setLocalMvuLock(false);
      const target = resolveReprocessTargetFloor(ev?.detail || null);
      const activeOrigin =
        mvuUpdateOrigin &&
        mvuUpdateOrigin.scopedKey === target.scopedKey &&
        Number(mvuUpdateOrigin.swipeId) === Number(target.swipeId)
          ? mvuUpdateOrigin
          : getMatchingLedgerForTarget(target)
            ? {
                scopedKey: target.scopedKey,
                floorNum: target.floorNum,
                swipeId: target.swipeId,
                mode: 'wiped-base',
                mergedInMemory: false,
                hostReprocessActive: false,
              }
            : null;
      if (activeOrigin) {
        activeOrigin.hostReprocessActive = false;
        clearMvuVerifyTimer();
        void verifyExactFloorLedger(activeOrigin, 0);
      } else {
        passiveUpdateViews();
      }
    };

    const handleMvuUpdateStarted = (varsObj) => {
      setLocalMvuLock(true);
      clearMvuVerifyTimer();
      // If host reprocess start already pinned the exact floor, refine its mode using varsObj
      if (mvuUpdateOrigin && mvuUpdateOrigin.hostReprocessActive) {
        const ledger = getMatchingLedgerForTarget(mvuUpdateOrigin);
        if (ledger && varsObj?.stat_data && statMatchesLedger(varsObj.stat_data, ledger)) {
          mvuUpdateOrigin.mode = 'with-ledger';
        } else {
          mvuUpdateOrigin.mode = 'wiped-base';
        }
        return;
      }
      const target = resolveReprocessTargetFloor(null);
      const ledger = getMatchingLedgerForTarget(target);
      if (!ledger) {
        mvuUpdateOrigin = null;
        return;
      }
      const startedWithLedger = Boolean(varsObj?.stat_data && statMatchesLedger(varsObj.stat_data, ledger));
      mvuUpdateOrigin = {
        scopedKey: target.scopedKey,
        floorNum: target.floorNum,
        swipeId: target.swipeId,
        mode: startedWithLedger ? 'with-ledger' : 'wiped-base',
        mergedInMemory: false,
        hostReprocessActive: false,
      };
    };

    const handleMvuEndedForZod = (varsObj, startVarsObj) => {
      if (!mvuUpdateOrigin?.hostReprocessActive) {
        setLocalMvuLock(false);
      }
      let origin = mvuUpdateOrigin;
      if (!origin) {
        const target = resolveReprocessTargetFloor(null);
        const ledger = getMatchingLedgerForTarget(target);
        if (!ledger) {
          passiveUpdateViews();
          return;
        }
        const startHadLedger = Boolean(startVarsObj?.stat_data && statMatchesLedger(startVarsObj.stat_data, ledger));
        origin = {
          scopedKey: target.scopedKey,
          floorNum: target.floorNum,
          swipeId: target.swipeId,
          mode: startHadLedger ? 'with-ledger' : 'wiped-base',
          mergedInMemory: false,
          hostReprocessActive: false,
        };
        mvuUpdateOrigin = origin;
      }

      const ledger = getMatchingLedgerForTarget(origin);
      if (!ledger) {
        mvuUpdateOrigin = null;
        passiveUpdateViews();
        return;
      }

      if (
        origin.mode === 'wiped-base' &&
        !origin.mergedInMemory &&
        varsObj &&
        typeof varsObj === 'object' &&
        varsObj.stat_data &&
        typeof varsObj.stat_data === 'object'
      ) {
        // Atomic in-memory merge BEFORE upstream cn(e) or host Mvu.replaceMvuData persists to disk!
        const mergeRes = applyLedgerToStatDataInPlace(varsObj.stat_data, ledger);
        if (mergeRes.changed) syncMvuDisplayHeroWallet(varsObj);
        if (varsObj.schema === undefined) {
          varsObj.schema = '没有用别管这个';
        }
        if (mergeRes.changed) {
          origin.mergedInMemory = true;
          bridge.setWidgetState((prev) => {
            const nextLedgers = { ...(prev?.floorLedgers || {}) };
            if (nextLedgers[origin.scopedKey]) {
              nextLedgers[origin.scopedKey] = {
                ...nextLedgers[origin.scopedKey],
                expectedBag: mergeRes.nextExpectedBag,
                updatedAt: Date.now(),
              };
            }
            const nextLogs = Array.isArray(prev?.inboxLogs) ? [...prev.inboxLogs] : [];
            nextLogs.unshift({
              id: `mvu_atomic_${Date.now()}`,
              time: '护账',
              text: `楼层 #${origin.floorNum} 重算变量已原子合入本层群资产`,
            });
            return { ...prev, floorLedgers: nextLedgers, inboxLogs: nextLogs.slice(0, 24) };
          });
        }
      }

      // Schedule exact-floor post-verification (waits for done/ended event, with short safety fallback)
      scheduleExactFloorVerify(origin, origin.hostReprocessActive ? 260 : 120);
    };

    const handleMvuUpdateEnded = () => {
      if (!mvuUpdateOrigin?.hostReprocessActive) {
        setLocalMvuLock(false);
      }
      if (mvuUpdateOrigin && !mvuUpdateOrigin.hostReprocessActive) {
        const origin = mvuUpdateOrigin;
        clearMvuVerifyTimer();
        void verifyExactFloorLedger(origin, 0);
      }
    };

    const handleMvuInitialized = () => {
      setLocalMvuLock(false);
      passiveUpdateViews();
    };

    const ensureRuntimeListenersBound = () => {
      const rt = resolveHostRuntime();
      // 1) Bind CustomEvents for host '重新处理变量' handshake (deduped via WeakSet across window/document)
      if (!boundCustomEvents) {
        boundCustomEvents = true;
        const targets = [];
        if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
          targets.push(window);
        }
        if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
          targets.push(document);
        }
        if (
          rt.hostWin &&
          rt.hostWin !== (typeof window !== 'undefined' ? window : null) &&
          typeof rt.hostWin.addEventListener === 'function'
        ) {
          targets.push(rt.hostWin);
        }
        for (const t of targets) {
          t.addEventListener('daoyuan:reprocess-variables-start', handleHostReprocessStart);
          t.addEventListener('daoyuan:reprocess-variables-done', handleHostReprocessDone);
          runtimeUnsubscribers.push(() => {
            t.removeEventListener('daoyuan:reprocess-variables-start', handleHostReprocessStart);
            t.removeEventListener('daoyuan:reprocess-variables-done', handleHostReprocessDone);
          });
        }
      }

      // 2) Bind MVU lifecycle events via TavernHelper.eventOn (or stCtx.eventSource.on fallback)
      const hasTh = typeof rt.th?.eventOn === 'function';
      const hasEs = typeof rt.stCtx?.eventSource?.on === 'function';
      const nextKey = hasTh ? 'th' : hasEs ? 'es' : '';
      if (!nextKey || boundMvuChannelKey === nextKey) return;
      boundMvuChannelKey = nextKey;

      const initEvents = Array.from(
        new Set(
          [
            rt.mvu?.events?.VARIABLE_INITIALIZED,
            'mag_variable_initialized',
            'mag_variable_initiailized',
          ].filter(Boolean)
        )
      );
      const startEvents = Array.from(
        new Set([rt.mvu?.events?.VARIABLE_UPDATE_STARTED, 'mag_variable_update_started'].filter(Boolean))
      );
      const zodEndEvents = Array.from(
        new Set(['mag_variable_update_ended_for_zod'].filter(Boolean))
      );
      const endEvents = Array.from(
        new Set([rt.mvu?.events?.VARIABLE_UPDATE_ENDED, 'mag_variable_update_ended'].filter(Boolean))
      );

      const subscribeEvent = (evtName, handler) => {
        if (hasTh) {
          const handle = rt.th.eventOn(evtName, handler);
          runtimeUnsubscribers.push(() => {
            try {
              if (typeof handle?.stop === 'function') handle.stop();
              else if (typeof rt.th.eventRemoveListener === 'function') {
                rt.th.eventRemoveListener(evtName, handler);
              }
            } catch (err) {
              console.warn('[xiuzhen-chat-group] eventOn cleanup failed:', err);
            }
          });
        } else if (hasEs) {
          rt.stCtx.eventSource.on(evtName, handler);
          runtimeUnsubscribers.push(() => {
            try {
              if (typeof rt.stCtx.eventSource.removeListener === 'function') {
                rt.stCtx.eventSource.removeListener(evtName, handler);
              } else if (typeof rt.stCtx.eventSource.off === 'function') {
                rt.stCtx.eventSource.off(evtName, handler);
              }
            } catch (err) {
              console.warn('[xiuzhen-chat-group] eventSource cleanup failed:', err);
            }
          });
        }
      };

      initEvents.forEach((evtName) => subscribeEvent(evtName, handleMvuInitialized));
      startEvents.forEach((evtName) => subscribeEvent(evtName, handleMvuUpdateStarted));
      zodEndEvents.forEach((evtName) => subscribeEvent(evtName, handleMvuEndedForZod));
      endEvents.forEach((evtName) => subscribeEvent(evtName, handleMvuUpdateEnded));
    };

    const unbindRuntimeListeners = () => {
      clearMvuLockSafetyTimer();
      clearMvuVerifyTimer();
      localMvuUpdateLock = false;
      mvuUpdateOrigin = null;
      boundMvuChannelKey = '';
      boundCustomEvents = false;
      while (runtimeUnsubscribers.length > 0) {
        const unsub = runtimeUnsubscribers.pop();
        try {
          unsub?.();
        } catch (err) {
          console.warn('[xiuzhen-chat-group] unsubscriber failed:', err);
        }
      }
    };

    ensureRuntimeListenersBound();
    attachResizeObserver();
    renderInlineView();
    rootEl._dywXzcgRender = passiveUpdateViews;
    rootEl._dywXzcgUpdate = (nextBridge, nextCtx) => {
      if (nextBridge) {
        rawBridge = nextBridge;
        bridge = makeBridgeProxy(rawBridge);
      }
      if (nextCtx && typeof nextCtx === 'object') liveCtx = nextCtx;
      legacyBannerDeferred = false;
      hydrateFromParallelFloor();
      ensureRuntimeListenersBound();
      attachResizeObserver();
      passiveUpdateViews();
    };
    rootEl._dywXzcgCleanup = () => {
      clearAwaitingTimer();
      disposeSubPanelDropdowns();
      cleanupBigScreenListeners();
      unbindRuntimeListeners();
      if (rootResizeObserver) {
        try {
          rootResizeObserver.disconnect();
        } catch (err) {
          console.warn('[xiuzhen-chat-group] ResizeObserver disconnect failed:', err);
        }
        rootResizeObserver = null;
      }
    };
  },

  update(rootEl, nextBridge, nextCtx) {
    if (typeof rootEl?._dywXzcgUpdate === 'function') {
      rootEl._dywXzcgUpdate(nextBridge, nextCtx);
    } else {
      rootEl?._dywXzcgRender?.();
    }
  },

  unmount(rootEl) {
    rootEl?._dywXzcgCleanup?.();
    delete rootEl._dywXzcgRender;
    delete rootEl._dywXzcgUpdate;
    delete rootEl._dywXzcgCleanup;
  },

  promptSpec: {
    role: 'system',
    triggerMode: 'on_demand',
    injectMode: 'protocol_merge',
    scope: 'both',
    depth: 1,
    schemaHint:
      '{"replies":[{"sender":"群友名","rank":"境界","text":"鲜活接茬(15~65字)"}],"newMember":{"name":"可选新大佬名","title":"尊号","realm":"境界","sect":"出身位面","bio":"<=20字人设"},"packetClaims":[{"packetId":"可选","name":"抢包者","detail":"数额或调侃"}],"incomingPacket":{"sender":"发包者","rank":"境界","title":"标题","stone":"下品灵石","qty":120,"bonusItem":"可选灵物","bonusQty":1},"incomingTreasure":{"sender":"晒宝者","rank":"境界","itemName":"宝物名","itemKind":"器物|功法|丹药|灵物","grade":"品阶","costStone":"上品灵石","costQty":2,"desc":"简述"},"newBounties":[{"publisher":"发布者","rank":"境界","title":"标题","costItem":"交付物","costQty":1,"rewardKind":"器物|功法|丹药|灵物|灵石","rewardName":"奖励名","rewardQty":1,"rewardStone":"可选灵石","rewardStoneQty":0,"rewardDesc":"说明","rewardPoints":30}],"appraisalNote":"可选鉴宝评语"}（仅返回本轮实际发生字段，勿虚构扣灵石）',
    template: [
      '【真·诸天聊天群 · 《道渊 v5.6》跨界水群与控场法则】',
      '1. 【常驻 12 席大佬（每人 1 句人设标签）】：',
      '   荒天帝(仙帝):少年意气护短好战；叶天帝(天帝):嘴毒拆台善察人心；狠人大帝(女帝):清冷惜字唯见奇材执念方言；无始大帝(大帝):沉稳少言擅阵封破绽；韩天尊(道祖):务实老辣精估价止损；九天玄女(真仙):温雅调和指点阵道心性；',
      '   炎帝·萧炎(斗帝):豪爽护短炼丹异火宗师；白前辈(尊者):颜霸欧皇爱造奇葩法宝带歪楼；霸宋·宋书航(玄圣):现代吐槽脑回路渡劫社死专业户；王林(古神):冷厉寡言遇血仇魂幡必发声；方源(尊者):绝对冷静利益算计专泼冷水给狠计；孟奇(彼岸):江湖侠气擅推演因果拆套路。',
      '2. 【控场与反旧梗铁律】：',
      '   - 每轮严格只派 1~3 位大佬发言（1~2 位契合话题 + 至多 1 位随机插嘴；主角 @ 点名者必回），优先避开近期刚发过言者；亦可让主角在场道侣偶尔插话。',
      '   - 严禁反复复读“烤凶兽、喝兽奶、黑皇惹祸、打不过就跑、催熟灵药、大爱仙尊口号”等陈年口癖梗！',
      '   - 每条发言必须紧扣主角刚发的内容、晒的宝或当前境界/险境接茬，像活人一样捧哏、拆台或支招。',
      '3. 【诸天摇人与红包/晒宝/悬赏】：若本轮含「诸天摇人/跨界拉新」指令（或偶发跨界串场），从对应位面随机拉 1 位名录外知名跨界大佬冒头接茬并在 `newMember` 返回简档；兴起时可按需附带 `incomingPacket` / `incomingTreasure` / `newBounties`。',
      '【当前群聊上下文】\n{{widget_context}}',
      '【本轮主角群内动作】\n{{widget_pending}}',
      '【返回 JSON 约束】\n{{widget_schema}}',
    ].join('\n'),
    buildContext(bridge) {
      const stat = readLiveStatDataCompat(bridge) || {};
      const st = bridge.getWidgetState() || {};
      const realHost = isRealSillyTavernHost();

      const heroName = String(unwrapMvuVal(stat?.主角?.姓名) || '主角');
      const heroRealm = String(unwrapMvuVal(stat?.主角?.境界) || '未知境界');
      const worldTime = String(unwrapMvuVal(stat?.世界?.当前时间) || '未知历法');
      const worldLoc = String(unwrapMvuVal(stat?.世界?.当前地点) || '').trim();

      const daoLvMap = unwrapMvuVal(stat?.道侣) || {};
      const companionNames = Object.entries(daoLvMap)
        .filter(([k, v]) => !isDisallowedRosterEntity(stat, k, unwrapMvuVal(v)))
        .map(([k]) => k)
        .slice(0, 6);
      const dynMembers = (Array.isArray(st.dynamicMembers) ? st.dynamicMembers : [])
        .filter((m) => m && m.name)
        .slice(-8)
        .map((m) => `${m.name}(${m.title || '跨界'})`);
      const extraRoster = [...dynMembers, ...companionNames.map((n) => `${n}(道侣)`)];

      const rawMsgs = Array.isArray(st.messages)
        ? st.messages.filter((m) => m && m.id !== 'sys_welcome_real')
        : [];
      const liveMsgs = rawMsgs.length > 0 ? rawMsgs.slice(-6) : null;
      const lastSpeakers = liveMsgs
        ? Array.from(
            new Set(
              liveMsgs
                .filter((m) => !m.isSelf && m.type !== 'system' && m.sender)
                .slice(-3)
                .map((m) => m.sender)
            )
          )
        : [];

      let recentSummary;
      if (liveMsgs) {
        recentSummary = liveMsgs
          .map((m) => {
            if (m.type === 'redpacket') {
              return `${m.sender || '群友'}发红包「${m.packetTitle || '红包'}」(${m.opened ? '已拆' : '未拆'}${m.bonusItem ? `·含${m.bonusItem}` : ''})`;
            }
            if (m.type === 'treasure') {
              return `${m.sender || '群友'}晒宝「${m.treasureName || '灵宝'}」`;
            }
            if (m.type === 'system') {
              return `[系统]${String(m.text || '').slice(0, 36)}`;
            }
            return `${m.sender || '群友'}:${String(m.text || '').slice(0, 52)}`;
          })
          .join(' | ');
      } else if (realHost || st.initialized) {
        recentSummary = '群内刚连通，静候道友发言';
      } else {
        recentSummary = '诸天群友陆续上线，正等小友开个话头。';
      }

      const points = Number.isFinite(Number(st.points)) ? Number(st.points) : realHost ? 0 : 80;
      return [
        `主角：${heroName}（${heroRealm}）${worldLoc ? ` · 地点：${worldLoc}` : ''} · 历法：${worldTime} · 群积分：${points}`,
        extraRoster.length > 0 ? `已入群新大佬与道侣：${extraRoster.join('、')}` : '',
        lastSpeakers.length > 0 ? `上轮刚发言（优先轮换避开）：${lastSpeakers.join('、')}` : '',
        `近期群聊（最近6条）：${recentSummary}`,
      ]
        .filter(Boolean)
        .join('\n');
    },
  },

  sidecarSpec: {
    onIngestSidecar(rawPayload, meta, bridge) {
      const prevState = bridge.getWidgetState() || {};
      const anchor = resolveLiveChatAndFloor(meta, prevState);
      const floorKey = anchor.scopedKey;
      const displayFloor = String(anchor.floorNum);
      const rawMsgId = meta?.messageId;
      const hasConcreteFloor =
        rawMsgId !== undefined &&
        rawMsgId !== null &&
        rawMsgId !== '' &&
        rawMsgId !== 'latest' &&
        Number.isFinite(Number(rawMsgId));
      const sourceTag = String(meta?.source || '').trim().toLowerCase();
      const reqId = String(meta?.requestId || '').trim();
      const isReprocessScan = Boolean(meta?.isReprocess);
      const isImmediateChannel =
        !isReprocessScan &&
        (sourceTag.includes('immediate') || sourceTag === 'extra-api');
      const swipeId = Number.isInteger(meta?.swipeId) ? meta.swipeId : anchor.swipeId;
      const mainSwipeKey = `${anchor.chatId}::${anchor.floorNum}::${swipeId}${reqId ? `::req:${reqId}` : ''}`;
      const shouldDedupMainSwipe = (!isImmediateChannel && hasConcreteFloor) || isReprocessScan;

      const worldTime = String(unwrapMvuVal(readLiveStatDataCompat(bridge)?.世界?.当前时间) || '方才');
      const shortTime = worldTime.split('·').pop()?.trim() || '方才';

      // Unpack RFC 6902 JSON Patch arrays into a normalized object payload
      let payload = rawPayload;
      if (Array.isArray(rawPayload)) {
        const unpacked = {};
        const pushInto = (key, val) => {
          if (!Array.isArray(unpacked[key])) unpacked[key] = [];
          if (Array.isArray(val)) unpacked[key].push(...val);
          else if (val !== undefined && val !== null) unpacked[key].push(val);
        };
        for (const opItem of rawPayload) {
          if (!opItem || typeof opItem !== 'object') continue;
          const op = String(opItem.op || 'add').toLowerCase();
          if (op !== 'add' && op !== 'replace') continue;
          const cleanPath = String(opItem.path || '')
            .replace(/^\/+/, '')
            .replace(/\/-$/, '');
          const seg = cleanPath.split('/')[0];
          const val = opItem.value;
          if (!seg) {
            if (val && typeof val === 'object' && !Array.isArray(val)) Object.assign(unpacked, val);
          } else if (
            seg === 'replies' ||
            seg === 'packetClaims' ||
            seg === 'incomingPackets' ||
            seg === 'incomingTreasures' ||
            seg === 'newBounties' ||
            seg === 'bounties'
          ) {
            pushInto(seg, val);
          } else if (seg === 'incomingPacket' || seg === 'incomingTreasure') {
            if (Array.isArray(val)) pushInto(`${seg}s`, val);
            else unpacked[seg] = val;
          } else {
            unpacked[seg] = val;
          }
        }
        payload = unpacked;
      }

      const addedMsgIds = [];
      const newMessages = [];
      const incomingBounties = [];
      const nowToken = Date.now().toString(36);

      const parseReplyItem = (rep) => {
        if (typeof rep === 'string') {
          const trimmed = rep.trim();
          if (!trimmed) return null;
          const m = trimmed.match(/^([^：:]{1,16})[：:]\s*(.+)$/);
          if (m) {
            return { sender: m[1].trim(), rank: '仙帝', text: m[2].trim() };
          }
          return { sender: '荒天帝', rank: '仙帝', text: trimmed };
        }
        if (rep && typeof rep === 'object') {
          const txt = String(rep.text ?? rep.content ?? rep.message ?? '').trim();
          if (!txt) return null;
          return {
            sender: String(rep.sender || rep.name || rep.author || '荒天帝').trim(),
            rank: String(rep.rank || rep.realm || rep.title || '仙帝').trim(),
            text: txt,
          };
        }
        return null;
      };

      const normalizePacketItem = (inc, idx) => {
        if (!inc || typeof inc !== 'object') return null;
        const cleanBonusItem = String(inc.bonusItem || inc.extraItem || '').trim();
        const cleanBonusQty = cleanBonusItem
          ? Math.max(1, Math.floor(Number(inc.bonusQty ?? inc.extraQty ?? 1) || 1))
          : 0;
        const id = `ai_pkt_${displayFloor}_${idx}_${nowToken}`;
        addedMsgIds.push(id);
        return {
          id,
          type: 'redpacket',
          sender: String(inc.sender || inc.name || '叶天帝').trim(),
          rank: String(inc.rank || inc.realm || '天帝').trim(),
          time: shortTime,
          packetTitle: String(inc.title || inc.packetTitle || '诸天造化红包').trim(),
          packetMode: inc.packetMode === 'exclusive' ? 'exclusive' : 'lucky',
          targetName: String(inc.targetName || '').trim(),
          rewardItem: String(inc.stone || inc.rewardItem || inc.item || '下品灵石').trim(),
          rewardQty: Math.max(1, Math.floor(Number(inc.qty ?? inc.rewardQty ?? inc.amount ?? 80) || 80)),
          bonusItem: cleanBonusItem,
          bonusQty: cleanBonusQty,
          opened: false,
          claims: [],
        };
      };

      const normalizeTreasureItem = (tr, idx) => {
        if (!tr || typeof tr !== 'object') return null;
        const rawItemName = String(tr.itemName || tr.name || tr.treasureName || '').trim();
        if (!rawItemName) return null;
        const id = `ai_trs_${displayFloor}_${idx}_${nowToken}`;
        addedMsgIds.push(id);
        const rawTitle = String(tr.treasureName || '').trim();
        return {
          id,
          type: 'treasure',
          sender: String(tr.sender || tr.name_sender || '无始大帝').trim(),
          rank: String(tr.rank || tr.realm || '大帝').trim(),
          time: shortTime,
          treasureName: rawTitle || `${rawItemName} · 鉴宝灵卡`,
          itemName: rawItemName,
          itemKind: String(tr.itemKind || tr.kind || tr.category || '器物').trim(),
          grade: String(tr.grade || tr.rankGrade || '天阶下品').trim(),
          artifactType: String(tr.artifactType || tr.type || '法宝').trim(),
          costStone: String(tr.costStone || tr.stone || '上品灵石').trim(),
          costQty: Math.max(0, Math.floor(Number(tr.costQty ?? tr.price ?? tr.qty ?? 2) || 0)),
          itemQty: Math.max(1, Math.floor(Number(tr.itemQty ?? tr.rewardQty ?? 1) || 1)),
          desc: String(tr.desc || tr.description || '自诸天聊天群晒出的稀世灵珍。').trim(),
          exchanged: false,
        };
      };

      const normalizeBountyItem = (b, idx) => {
        if (!b || typeof b !== 'object') return null;
        const title = String(b.title || b.name || '').trim();
        const costItem = String(b.costItem || b.needItem || b.cost || '').trim();
        if (!title || !costItem) return null;
        const rewardKind = String(b.rewardKind || b.kind || '灵物').trim();
        const rewardName = String(b.rewardName || b.reward || b.rewardStone || '').trim();
        const rewardStone = String(b.rewardStone || '').trim();
        const rewardStoneQty = Math.max(0, Math.floor(Number(b.rewardStoneQty || 0)));
        const rewardQty = Math.max(1, Math.floor(Number(b.rewardQty ?? b.qty ?? 1) || 1));
        if (!rewardName && !(rewardStone && rewardStoneQty > 0)) return null;
        return {
          id: String(b.id || `ai_bty_${displayFloor}_${idx}_${nowToken}`),
          publisher: String(b.publisher || b.sender || '荒天帝').trim(),
          rank: String(b.rank || b.realm || '仙帝').trim(),
          title,
          costItem,
          costQty: Math.max(1, Math.floor(Number(b.costQty ?? b.needQty ?? 1) || 1)),
          rewardKind,
          rewardName: rewardName || rewardStone,
          rewardQty,
          rewardDesc: String(b.rewardDesc || b.desc || '诸天群友发布的跨界悬赏报酬。').trim(),
          rewardStone,
          rewardStoneQty,
          rewardPoints: Math.max(0, Math.floor(Number(b.rewardPoints ?? 25) || 0)),
          done: false,
        };
      };

      if (payload && typeof payload === 'object') {
        const rawReplies = Array.isArray(payload.replies)
          ? payload.replies
          : payload.replies
            ? [payload.replies]
            : [];
        for (const rep of rawReplies.slice(0, 6)) {
          const parsed = parseReplyItem(rep);
          if (!parsed) continue;
          const id = `ai_rep_${displayFloor}_${addedMsgIds.length}_${nowToken}`;
          addedMsgIds.push(id);
          newMessages.push({
            id,
            type: 'text',
            sender: parsed.sender,
            rank: parsed.rank,
            time: shortTime,
            text: parsed.text,
          });
        }

        const rawPackets = [];
        if (payload.incomingPacket && typeof payload.incomingPacket === 'object') {
          if (Array.isArray(payload.incomingPacket)) rawPackets.push(...payload.incomingPacket);
          else rawPackets.push(payload.incomingPacket);
        }
        if (Array.isArray(payload.incomingPackets)) {
          rawPackets.push(...payload.incomingPackets);
        }
        rawPackets.slice(0, 4).forEach((pkt, idx) => {
          const norm = normalizePacketItem(pkt, idx);
          if (norm) newMessages.push(norm);
        });

        const rawTreasures = [];
        if (payload.incomingTreasure && typeof payload.incomingTreasure === 'object') {
          if (Array.isArray(payload.incomingTreasure)) rawTreasures.push(...payload.incomingTreasure);
          else rawTreasures.push(payload.incomingTreasure);
        }
        if (Array.isArray(payload.incomingTreasures)) {
          rawTreasures.push(...payload.incomingTreasures);
        }
        rawTreasures.slice(0, 3).forEach((tr, idx) => {
          const norm = normalizeTreasureItem(tr, idx);
          if (norm) newMessages.push(norm);
        });

        const rawBounties = [
          ...(Array.isArray(payload.newBounties) ? payload.newBounties : []),
          ...(Array.isArray(payload.bounties) ? payload.bounties : []),
        ];
        rawBounties.slice(0, 6).forEach((b, idx) => {
          const norm = normalizeBountyItem(b, idx);
          if (norm) incomingBounties.push(norm);
        });

        if (typeof payload.appraisalNote === 'string' && payload.appraisalNote.trim()) {
          const id = `ai_app_${displayFloor}_${nowToken}`;
          addedMsgIds.push(id);
          newMessages.push({
            id,
            type: 'system',
            text: `【诸天鉴宝】${payload.appraisalNote.trim()}`,
          });
        }
      }

      // Main-swipe sidecar idempotency lock: prevent duplicate bubbles/packets when host re-scans <MysticEyeData> on reprocess
      let payloadSig = '';
      try {
        payloadSig = JSON.stringify({
          m: newMessages.map((x) => [
            x.type,
            x.sender || '',
            x.text || x.packetTitle || x.treasureName || '',
            x.rewardQty || x.costQty || 0,
          ]),
          b: incomingBounties.map((x) => [x.publisher || '', x.title || '', x.rewardName || '']),
          c: Array.isArray(payload?.packetClaims)
            ? payload.packetClaims.map((x) => [x?.name || x?.sender || '', x?.detail || x?.text || ''])
            : [],
        });
      } catch (err) {
        console.warn('[xiuzhen-chat-group] sidecar signature failed:', err);
        payloadSig = `${newMessages.length}:${incomingBounties.length}`;
      }

      if (shouldDedupMainSwipe) {
        const prevSwipes =
          prevState?.ingestedMainSwipes && typeof prevState.ingestedMainSwipes === 'object'
            ? prevState.ingestedMainSwipes
            : {};
        const existingSig = prevSwipes[mainSwipeKey];
        const hasPayloadContent =
          newMessages.length > 0 ||
          incomingBounties.length > 0 ||
          (Array.isArray(payload?.packetClaims) && payload.packetClaims.length > 0);
        if ((isReprocessScan && existingSig) || (existingSig && hasPayloadContent && existingSig === payloadSig)) {
          if (prevState?.awaitingReply) {
            bridge.setWidgetState((prev) => ({
              ...prev,
              awaitingReply: false,
              awaitingSince: 0,
            }));
          }
          return;
        }
      }

      let appliedClaimCount = 0;
      let addedBountyCount = 0;

      const savedState = bridge.setWidgetState((prev) => {
        const curMsgs = Array.isArray(prev?.messages) ? [...prev.messages] : [];
        if (payload && Array.isArray(payload.packetClaims) && payload.packetClaims.length > 0) {
          for (const cl of payload.packetClaims) {
            if (!cl || typeof cl !== 'object') continue;
            const targetIdx = cl.packetId
              ? curMsgs.findIndex((m) => m.id === cl.packetId)
              : curMsgs.map((m) => m.type).lastIndexOf('redpacket');
            if (targetIdx >= 0) {
              const target = curMsgs[targetIdx];
              const claims = Array.isArray(target.claims) ? [...target.claims] : [];
              claims.push({
                name: String(cl.name || cl.sender || '神秘大佬'),
                detail: String(cl.detail || cl.text || '抢得灵石一份'),
              });
              curMsgs[targetIdx] = { ...target, claims };
              appliedClaimCount += 1;
            }
          }
        }

        const curBounties = Array.isArray(prev?.bounties) ? [...prev.bounties] : [];
        const addedBountyIds = [];
        for (const nb of incomingBounties) {
          const dup = curBounties.some(
            (ex) => ex && ex.title === nb.title && ex.publisher === nb.publisher
          );
          if (!dup) {
            curBounties.push(nb);
            addedBountyIds.push(nb.id);
          }
        }
        addedBountyCount = addedBountyIds.length;
        const mergedBounties = curBounties.slice(-8);

        const mergedMsgs = [...curMsgs, ...newMessages].slice(-40);
        const legacyPending = Array.isArray(prev?.pendingRefunds) ? [...prev.pendingRefunds] : [];
        const sidecarRefunds = [...legacyPending];
        if (addedMsgIds.length > 0 || addedBountyIds.length > 0) {
          sidecarRefunds.push({
            ...(addedMsgIds.length > 0 ? { messageIdsAdded: addedMsgIds } : {}),
            ...(addedBountyIds.length > 0 ? { bountyIdsAdded: addedBountyIds } : {}),
          });
        }

        const floorSnapshots =
          prev?.floorSnapshots && typeof prev.floorSnapshots === 'object'
            ? { ...prev.floorSnapshots }
            : {};
        if (sidecarRefunds.length > 0) {
          floorSnapshots[floorKey] = [
            ...(Array.isArray(floorSnapshots[floorKey]) ? floorSnapshots[floorKey] : []),
            ...sidecarRefunds,
          ];
        }

        const totalChanges = newMessages.length + appliedClaimCount + addedBountyCount;
        const nextIngestedMainSwipes =
          prev?.ingestedMainSwipes && typeof prev.ingestedMainSwipes === 'object'
            ? { ...prev.ingestedMainSwipes }
            : {};
        if (shouldDedupMainSwipe && totalChanges > 0) {
          nextIngestedMainSwipes[mainSwipeKey] = payloadSig;
          const swipeKeys = Object.keys(nextIngestedMainSwipes);
          if (swipeKeys.length > 60) {
            swipeKeys.slice(0, swipeKeys.length - 60).forEach((oldKey) => {
              delete nextIngestedMainSwipes[oldKey];
            });
          }
        }

        const nextLogs = Array.isArray(prev?.inboxLogs) ? [...prev.inboxLogs] : [];
        if (totalChanges > 0) {
          const parts = [];
          if (newMessages.length > 0) parts.push(`${newMessages.length} 条群消息`);
          if (appliedClaimCount > 0) parts.push(`${appliedClaimCount} 条抢包记录`);
          if (addedBountyCount > 0) parts.push(`${addedBountyCount} 条新悬赏`);
          nextLogs.unshift({
            id: `ing_${Date.now()}`,
            time: shortTime,
            text: `楼层 #${displayFloor} 群友天机洞察已回填（新增 ${parts.join('、')}）`,
          });
        }

        const curDynamicMembers = Array.isArray(prev?.dynamicMembers) ? [...prev.dynamicMembers] : [];
        const rawNewMembers = [];
        if (payload?.newMember && typeof payload.newMember === 'object') {
          rawNewMembers.push(payload.newMember);
        }
        if (Array.isArray(payload?.newMembers)) {
          rawNewMembers.push(...payload.newMembers);
        }
        const builtinMemberNames = new Set([
          '荒天帝', '叶天帝', '狠人大帝', '无始大帝', '韩天尊', '九天玄女',
          '炎帝·萧炎', '白前辈', '霸宋·宋书航', '王林', '方源', '孟奇',
        ]);
        for (const nm of rawNewMembers) {
          if (!nm || typeof nm !== 'object') continue;
          const mName = String(nm.name || nm.sender || '').trim();
          if (!mName || builtinMemberNames.has(mName)) continue;
          if (curDynamicMembers.some((ex) => ex && ex.name === mName)) continue;
          curDynamicMembers.push({
            name: mName,
            title: String(nm.title || nm.rank || '跨界大能').trim().slice(0, 12),
            realm: String(nm.realm || nm.rank || '诸天大能').trim().slice(0, 18),
            sect: String(nm.sect || '诸天万界').trim().slice(0, 18),
            bio: String(nm.bio || '经诸天摇人入群的跨界道友。').trim().slice(0, 48),
          });
        }
        const mergedDynamicMembers = curDynamicMembers.slice(-24);

        return {
          ...prev,
          messages: mergedMsgs,
          bounties: mergedBounties,
          dynamicMembers: mergedDynamicMembers,
          unreadCount: Number(prev?.unreadCount || 0) + newMessages.length,
          awaitingReply: false,
          awaitingSince: 0,
          floorSnapshots,
          ingestedMainSwipes: nextIngestedMainSwipes,
          lastKnownChatId: anchor.chatId,
          lastKnownFloor: anchor.floorNum,
          pendingRefunds: [],
          inboxLogs: nextLogs.slice(0, 24),
        };
      });
      void syncXzcgStateToParallelFloor(resolveParallelFloorState(null, null, bridge), savedState, bridge);

      const effectiveChanges = newMessages.length + appliedClaimCount + addedBountyCount;
      if (effectiveChanges > 0) {
        const parts = [];
        if (newMessages.length > 0) parts.push(`${newMessages.length} 条互动`);
        if (appliedClaimCount > 0) parts.push(`${appliedClaimCount} 条抢包`);
        if (addedBountyCount > 0) parts.push(`${addedBountyCount} 条悬赏`);
        bridge.notify(
          'success',
          `诸天聊天群已接收楼层 #${displayFloor} 回包（新增 ${parts.join('、')}）`
        );
      }
    },

    onRollbackFloor(meta, bridge) {
      const st = bridge.getWidgetState() || {};
      const anchor = resolveLiveChatAndFloor(meta, st);
      const rawMsgId = meta?.messageId;
      const parsedRawNum =
        rawMsgId !== undefined && rawMsgId !== null && rawMsgId !== '' && rawMsgId !== 'latest'
          ? Number(rawMsgId)
          : NaN;
      const targetFloorNum = Number.isFinite(parsedRawNum) ? Math.max(0, Math.floor(parsedRawNum)) : anchor.floorNum;
      const floorKey = anchor.scopedKey;
      const displayFloor = String(targetFloorNum);
      const targetChatId = String(meta?.chatId || anchor.chatId || '').trim();

      const snapshots =
        st.floorSnapshots && typeof st.floorSnapshots === 'object' ? st.floorSnapshots : {};

      const consumedKeys = [];
      const floorRecords = [];
      const matchedEntries = [];

      for (const [snapKey, snapList] of Object.entries(snapshots)) {
        if (!Array.isArray(snapList)) continue;
        let floorPart = snapKey;
        if (snapKey.includes('::')) {
          const sepIdx = snapKey.lastIndexOf('::');
          const snapChatId = snapKey.slice(0, sepIdx);
          if (targetChatId && snapChatId && snapChatId !== targetChatId) continue;
          floorPart = snapKey.slice(sepIdx + 2);
        }
        const snapFloorNum = floorPart === 'latest' ? targetFloorNum : Number(floorPart);
        if (Number.isFinite(snapFloorNum) && snapFloorNum >= targetFloorNum) {
          matchedEntries.push({ key: snapKey, floorNum: snapFloorNum, list: snapList });
        }
      }
      matchedEntries.sort((a, b) => a.floorNum - b.floorNum);
      for (const entry of matchedEntries) {
        consumedKeys.push(entry.key);
        floorRecords.push(...entry.list);
      }

      const pendingList = Array.isArray(st.pendingRefunds) ? st.pendingRefunds : [];
      const toConsume = [...floorRecords, ...pendingList];

      // One-shot idempotency guard: if nothing remains to consume, STILL purge >= targetFloor ledgers & main-swipe locks
      if (toConsume.length === 0) {
        const ledgerPrune = pruneScopedFloorMap(st.floorLedgers, targetChatId, targetFloorNum, false);
        const swipePrune = pruneScopedFloorMap(st.ingestedMainSwipes, targetChatId, targetFloorNum, true);
        if (ledgerPrune.removedCount > 0 || swipePrune.removedCount > 0) {
          bridge.setWidgetState((prev) => ({
            ...prev,
            floorLedgers: ledgerPrune.nextMap,
            ingestedMainSwipes: swipePrune.nextMap,
          }));
        }
        bridge.clearPendingActions();
        bridge.notify('info', `楼层 #${displayFloor} 无待回滚资产（已幂等跳过）`);
        return;
      }

      // Immediately consume & delete all matching >= targetFloor snapshots BEFORE mutating stat_data so re-entrant calls cannot double-refund
      const aggBagDeltas = {};
      const removeArtifacts = new Set();
      const removeArts = new Set();
      const removeMsgIds = new Set();
      const reopenPktIds = new Set();
      const revertTreasureIds = new Set();
      const revertBountyIds = new Set();
      const removeBountyIds = new Set();
      let totalPointsDelta = 0;
      let restoreSignIn = null;
      const rolledSignInTimes = new Set();

      for (const rec of toConsume) {
        if (!rec || typeof rec !== 'object') continue;
        if (rec.bagDeltas && typeof rec.bagDeltas === 'object') {
          for (const [k, delta] of Object.entries(rec.bagDeltas)) {
            const n = Number(delta);
            if (Number.isFinite(n) && n !== 0) {
              aggBagDeltas[k] = (aggBagDeltas[k] || 0) + n;
            }
          }
        }
        for (const a of Array.isArray(rec.removedArtifacts) ? rec.removedArtifacts : []) {
          removeArtifacts.add(a);
        }
        for (const g of Array.isArray(rec.removedArts) ? rec.removedArts : []) {
          removeArts.add(g);
        }
        for (const mid of Array.isArray(rec.messageIdsAdded) ? rec.messageIdsAdded : []) {
          removeMsgIds.add(mid);
        }
        for (const pid of Array.isArray(rec.reopenPacketIds) ? rec.reopenPacketIds : []) {
          reopenPktIds.add(pid);
        }
        for (const tid of Array.isArray(rec.revertTreasureIds) ? rec.revertTreasureIds : []) {
          revertTreasureIds.add(tid);
        }
        for (const bid of Array.isArray(rec.revertBountyIds) ? rec.revertBountyIds : []) {
          revertBountyIds.add(bid);
        }
        for (const bid of Array.isArray(rec.bountyIdsAdded) ? rec.bountyIdsAdded : []) {
          removeBountyIds.add(bid);
        }
        if (Number.isFinite(Number(rec.pointsDelta))) {
          totalPointsDelta += Number(rec.pointsDelta);
        }
        if (typeof rec.restoreSignInTime === 'string' && restoreSignIn === null) {
          restoreSignIn = rec.restoreSignInTime;
        }
        if (typeof rec.signInWorldTime === 'string' && rec.signInWorldTime.trim()) {
          rolledSignInTimes.add(rec.signInWorldTime.trim());
        }
      }

      const rbLockKey = `${targetChatId || 'default'}::${targetFloorNum}`;
      if (inFlightRollbackKeys.has(rbLockKey)) {
        return;
      }
      inFlightRollbackKeys.add(rbLockKey);

      const finalizeRollback = async () => {
        try {
          const hasStatChanges =
            Object.keys(aggBagDeltas).length > 0 || removeArtifacts.size > 0 || removeArts.size > 0;
          if (hasStatChanges) {
            const cardRbRes = await mutateStatDataCompat(bridge, (draft) => {
              for (const [key, delta] of Object.entries(aggBagDeltas)) {
                if (isAssetWalletCorrupt(draft, key)) continue;
                const cur = readAssetQty(draft, key);
                const nextQty = Math.max(0, cur + Math.trunc(Number(delta)));
                writeAssetQty(draft, key, nextQty, readBagItemDesc(draft, key) || `${key}（回滚退还）`);
              }
              const arts = getStatSectionObject(draft, '器物', false);
              if (arts) {
                for (const name of removeArtifacts) {
                  delete arts[name];
                }
              }
              const gongfa = getStatSectionObject(draft, '功法', false);
              if (gongfa) {
                for (const name of removeArts) {
                  delete gongfa[name];
                }
              }
            });
            if (!cardRbRes?.ok) {
              bridge.notify('warning', cardRbRes?.reason || `楼层 #${displayFloor} 原卡资产回滚未确认，已保留回滚快照待核对`);
              return;
            }
          }

          const buildRolledState = (prev) => {
            const nextSnapshots = {
              ...(prev?.floorSnapshots && typeof prev.floorSnapshots === 'object'
                ? prev.floorSnapshots
                : {}),
            };
            for (const key of consumedKeys) {
              delete nextSnapshots[key];
            }
            delete nextSnapshots[floorKey];

            const nextMsgs = (Array.isArray(prev?.messages) ? prev.messages : [])
              .filter((m) => !removeMsgIds.has(m.id))
              .map((m) => {
                if (reopenPktIds.has(m.id)) {
                  const cleanedClaims = (Array.isArray(m.claims) ? m.claims : []).filter((c) => !c.isSelf);
                  return { ...m, opened: false, claims: cleanedClaims };
                }
                if (revertTreasureIds.has(m.id)) {
                  return { ...m, exchanged: false };
                }
                return m;
              });

            const nextBounties = (Array.isArray(prev?.bounties) ? prev.bounties : [])
              .filter((b) => !removeBountyIds.has(b.id))
              .map((b) => (revertBountyIds.has(b.id) ? { ...b, done: false } : b));

            const nextRollbacks = Array.isArray(prev?.rollbacks) ? [...prev.rollbacks] : [];
            nextRollbacks.push({
              messageId: displayFloor,
              scopedKey: floorKey,
              consumedKeys: [...consumedKeys],
              consumedCount: toConsume.length,
              at: Date.now(),
            });

            const nextLogs = Array.isArray(prev?.inboxLogs) ? [...prev.inboxLogs] : [];
            nextLogs.unshift({
              id: `rb_${Date.now()}`,
              time: '回滚',
              text:
                consumedKeys.length > 1
                  ? `楼层 #${displayFloor} 级联回滚 ${consumedKeys.length} 层：逆向退还 ${toConsume.length} 项记录`
                  : `楼层 #${displayFloor} 已回滚：逆向退还 ${toConsume.length} 项记录并销毁快照`,
            });

            const nextReceipts = normalizeSettlementReceipts(prev?.settlementReceipts);
            for (const [rk, rv] of Object.entries(nextReceipts)) {
              if (rv?.chatId !== (targetChatId || 'default')) continue;
              const matchFloor = Number.isInteger(rv?.floorIdx) && rv.floorIdx >= targetFloorNum;
              const matchSignIn = rv?.kind === 'signin' && (rolledSignInTimes.has(String(rv?.actionKey || '')) || restoreSignIn !== null);
              if (matchFloor || matchSignIn) {
                delete nextReceipts[rk];
              }
            }

            const ledgerPrune = pruneScopedFloorMap(prev?.floorLedgers, targetChatId, targetFloorNum, false);
            const swipePrune = pruneScopedFloorMap(prev?.ingestedMainSwipes, targetChatId, targetFloorNum, true);

            return {
              ...prev,
              messages: nextMsgs,
              bounties: nextBounties,
              points: Math.max(0, Number(prev?.points || 0) + totalPointsDelta),
              lastSignInTime: restoreSignIn !== null ? restoreSignIn : prev?.lastSignInTime || '',
              awaitingReply: false,
              awaitingSince: 0,
              floorSnapshots: nextSnapshots,
              floorLedgers: ledgerPrune.nextMap,
              ingestedMainSwipes: swipePrune.nextMap,
              settlementReceipts: nextReceipts,
              pendingRefunds: [],
              rollbacks: nextRollbacks.slice(-12),
              inboxLogs: nextLogs.slice(0, 24),
            };
          };

          const projectedRolled = buildRolledState(st);
          const syncRes = await syncXzcgStateToParallelFloor(resolveParallelFloorState(null, null, bridge), projectedRolled, bridge);
          if (!syncRes?.ok && !syncRes?.passthrough) {
            bridge.notify('warning', syncRes?.reason || `楼层 #${displayFloor} 回滚状态同步未确认，请核对`);
            return;
          }

          clearPendingSettlementRecoveryForChat(targetChatId || 'default', (rv) => {
            const matchFloor = Number.isInteger(rv?.floorIdx) && rv.floorIdx >= targetFloorNum;
            const matchSignIn = rv?.kind === 'signin' && (rolledSignInTimes.has(String(rv?.actionKey || '')) || restoreSignIn !== null);
            return matchFloor || matchSignIn;
          });
          bridge.setWidgetState(buildRolledState);
          bridge.clearPendingActions();
          bridge.notify(
            'info',
            consumedKeys.length > 1
              ? `诸天聊天群已从楼层 #${displayFloor} 级联回滚 ${consumedKeys.length} 层资产并释放幂等锁`
              : `诸天聊天群楼层 #${displayFloor} 已回滚：资产已逆向退还并释放幂等锁`
          );
        } catch (err) {
          console.warn('[xiuzhen-chat-group] onRollbackFloor failed:', err);
          bridge.notify('warning', `楼层 #${displayFloor} 回滚失败：${err?.message || '未知异常'}`);
        } finally {
          inFlightRollbackKeys.delete(rbLockKey);
        }
      };

      return finalizeRollback();
    },
  },
};
