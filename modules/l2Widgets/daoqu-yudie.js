/**
 * 《道渊 5.5》复合气运二级菜单插件：道躯玉牒（Char + 女修 User 双端标准单文件 ES Module）
 *
 * 特性：
 *  - 零外部 npm/TS 依赖，纯浏览器原生 ES6+ `export default { ... }`，可直接拖入 daoyuan-qiyun 挂载仓
 *  - 严格门控：
 *      1. 复合气运 AND 门控（兼容 `真·` 进阶气运且排除被压制）：好感度显示 + 弱点看破 + 弱点识破
 *      2. 主角为男性时额外要求激活 调教宗师；右栏 User 端永不挂载（仅左栏在场女修可见，严格排除男性角色与灵宠）
 *      3. 主角为女性时无需 调教宗师，左栏在场女修与右栏女修主角双端同开，且右栏女修主角额外呈现「怀孕次数 / 孕育状态」
 *      4. 显式声明 supersedeBuiltin: false，100% 保留原卡内置「好感度显示」星轨与「灵眸锁穴」面板
 *      5. 区分 UI 侧 (char/user) 与提示词编译全局侧 (prompt)：男主集齐 4 气运且有可析女修时 prompt 侧正常解锁
 *  - 视觉全面继承宿主 `--nyp-*` 四套深浅主题令牌（含浅色宣纸与深色松烟/曜石/青玉/合欢），移动端全层级禁用 backdrop-filter
 *  - 内置 9 枚去框去黑底透明发光 WebP 部位示意图（144×144 Retina 独立内嵌），覆盖九大细分部位列表（支持点击展开 144×144 高清端详）与三大灵枢特写徽章
 *  - 窄栏采用「总览铭牌 + 4 子标签（部位开发 / 秘戏法器 / 调教经历 / 解锁玩法）」，大屏通过 bridge.openSubModal 双栏全览
 *  - 仅对工坊沙盒预设角色展示示例档案，真实酒馆（含同源 iframe）自动短路留空待扫；私有隔离存储零污染 stat_data，支持幂等楼层回滚
 */
// The standalone widget must agree with the host at all four entry points
// (visibility, prompt, ingest and rendering), including when loaded as a Blob.
function isFemale(rawGender, rawObj, isDaoLv = false) {
  const unwrap = v => Array.isArray(v) && v.length === 2 && typeof v[1] === 'string' ? v[0] : v;
  const gender = String(unwrap(rawGender) || unwrap(rawObj?.性别) || '').trim()
    .replace(/\s*[（(](?:人族|人类|修士)[）)]$/, '');
  if (!/^(?:女(?:性|修士?|子)?|坤泽?|雌性?|female)$/i.test(gender)) return false;
  if (/^(?:true|是|1)$/i.test(String(unwrap(rawObj?.是灵宠) ?? '').trim())) return false;
  const race = String(unwrap(rawObj?.种族) || '').trim();
  const species = isDaoLv && /^(?:人族|人类)/.test(race)
    ? race.replace(/(?:神兽|妖兽|异兽)(?:血脉|血统)/g, '') : race;
  return !/灵宠|灵兽|妖兽|异兽|神兽|凶兽|仙禽|灵禽|兽族|妖宠/.test(species);
}

const DQYD_WIDGET_ID = 'daoqu-yudie';
const DQYD_VIEW_STATE_MAX_CHATS = 32;
const dqydActiveTargetByChat = new Map();

function getRememberedDqydTargetKey(scopeKey) {
  const key = String(scopeKey || 'default').trim() || 'default';
  if (!dqydActiveTargetByChat.has(key)) return '';
  const val = dqydActiveTargetByChat.get(key) || '';
  dqydActiveTargetByChat.delete(key);
  dqydActiveTargetByChat.set(key, val);
  return val;
}

function setRememberedDqydTargetKey(scopeKey, targetKey) {
  const key = String(scopeKey || 'default').trim() || 'default';
  const val = String(targetKey || '').trim();
  if (!val) return;
  if (dqydActiveTargetByChat.has(key)) dqydActiveTargetByChat.delete(key);
  dqydActiveTargetByChat.set(key, val);
  while (dqydActiveTargetByChat.size > DQYD_VIEW_STATE_MAX_CHATS) {
    const oldest = dqydActiveTargetByChat.keys().next().value;
    dqydActiveTargetByChat.delete(oldest);
  }
}

function unwrapMvuVal(v) {
  return Array.isArray(v) && v.length === 2 && typeof v[1] === 'string' ? v[0] : v;
}

function collectDisallowedPetNames(statData) {
  const pets = new Set();
  const petBucket = unwrapMvuVal(statData?.灵宠);
  if (petBucket && typeof petBucket === 'object') {
    for (const pk of Object.keys(petBucket)) {
      if (pk && !pk.startsWith('$')) pets.add(pk.trim());
    }
  }
  return pets;
}

function isEligibleFemaleKeyInStat(targetKey, statData) {
  const key = String(targetKey || '').trim();
  if (!key || !statData || typeof statData !== 'object') return false;
  if (key.startsWith('user::')) {
    const hero = unwrapMvuVal(statData?.主角) || {};
    const heroName = String(unwrapMvuVal(hero?.姓名) || '主角').trim();
    const targetName = key.slice(6).trim();
    return Boolean(targetName && targetName === heroName && isFemale(hero?.性别, hero, false));
  }
  if (!key.startsWith('char::')) return false;
  const name = key.slice(6).trim();
  if (!name) return false;
  const pets = collectDisallowedPetNames(statData);
  if (pets.has(name)) return false;
  for (const bucketKey of ['道侣', '人物']) {
    const bucket = unwrapMvuVal(statData?.[bucketKey]);
    if (!bucket || typeof bucket !== 'object') continue;
    if (!Object.prototype.hasOwnProperty.call(bucket, name)) continue;
    const obj = unwrapMvuVal(bucket[name]);
    if (obj && typeof obj === 'object' && isFemale(obj?.性别, obj, bucketKey === '道侣')) {
      return true;
    }
  }
  return false;
}

function resolveParallelFloorState(targetCtx, targetBridge, targetRootEl = null) {
  const candidates = [];
  if (targetRootEl) {
    try {
      const wrap =
        targetRootEl.closest?.('.nyp-wrap') ||
        targetRootEl.getRootNode?.()?.querySelector?.('.nyp-wrap') ||
        null;
      if (typeof wrap?.__nypGetParallelFloorState === 'function') {
        const fromWrap = wrap.__nypGetParallelFloorState();
        if (fromWrap && typeof fromWrap === 'object') candidates.push(fromWrap);
      }
    } catch (err) {
      console.warn('[daoqu-yudie] __nypGetParallelFloorState failed:', err);
    }
  }
  try {
    const fromHostDeps = targetCtx?.hostDeps?.getFateState?.()?.parallelFloorState;
    if (fromHostDeps && typeof fromHostDeps === 'object') candidates.push(fromHostDeps);
  } catch (err) {
    console.warn('[daoqu-yudie] resolveParallelFloorState hostDeps failed:', err);
  }
  const fromCtx = targetCtx?.fateState?.parallelFloorState;
  if (fromCtx && typeof fromCtx === 'object') candidates.push(fromCtx);
  try {
    const fromBridge = targetBridge?.getFateState?.()?.parallelFloorState;
    if (fromBridge && typeof fromBridge === 'object') candidates.push(fromBridge);
  } catch (err) {
    console.warn('[daoqu-yudie] resolveParallelFloorState bridge failed:', err);
  }
  const live = candidates.find(
    (pf) => pf && typeof pf === 'object' && typeof pf.ingestReplyXmlAndPatch === 'function'
  );
  return live || candidates[0] || null;
}

function getParallelFloorIdentity(pf) {
  if (!pf || typeof pf !== 'object') return '';
  const chatId = String(pf.chatId || 'default');
  const floorIdx = pf.floorIdx !== undefined && pf.floorIdx !== null ? String(pf.floorIdx) : '';
  const swipeId = pf.swipeId !== undefined && pf.swipeId !== null ? String(pf.swipeId) : '0';
  return `${chatId}::${floorIdx}::${swipeId}`;
}

function filterAuthorizedPfReports(rawReports, statData, allowedKeysSet = null) {
  const out = {};
  if (!rawReports || typeof rawReports !== 'object' || Array.isArray(rawReports)) return out;
  for (const [k, rec] of Object.entries(rawReports)) {
    if (!k || k.startsWith('$') || !rec || typeof rec !== 'object' || Array.isArray(rec)) continue;
    if (rec.isSandboxSeed) continue;
    if (!isEligibleFemaleKeyInStat(k, statData)) continue;
    if (allowedKeysSet && !allowedKeysSet.has(k)) continue;
    out[k] = rec;
  }
  return out;
}

function getAuthorizedAccessKeySet(bridgeState, targetBridge) {
  if (typeof targetBridge?.getScanTargets !== 'function') return null;
  const allowed = new Set();
  try {
    const scanRows = targetBridge.getScanTargets();
    if (Array.isArray(scanRows)) {
      for (const row of scanRows) {
        if (row?.key) allowed.add(String(row.key).trim());
      }
    }
  } catch (err) {
    console.warn('[daoqu-yudie] getScanTargets failed during pf filter:', err);
  }
  const bReports = bridgeState?.reports;
  if (bReports && typeof bReports === 'object') {
    for (const k of Object.keys(bReports)) {
      if (k && !k.startsWith('$')) allowed.add(k);
    }
  }
  return allowed;
}

function buildAuthorizedPfSnapshot(rawState, statData, targetBridge, syncStamp = Date.now()) {
  const bridgeState = targetBridge?.getWidgetState?.() || rawState || {};
  const sourceState = rawState && typeof rawState === 'object' ? rawState : bridgeState;
  const allowedKeys = getAuthorizedAccessKeySet(bridgeState, targetBridge);
  const reports = filterAuthorizedPfReports(sourceState?.reports, statData, allowedKeys);
  const clearedKeys = {};
  if (sourceState?.clearedKeys && typeof sourceState.clearedKeys === 'object') {
    for (const [k, v] of Object.entries(sourceState.clearedKeys)) {
      if (!v || !isEligibleFemaleKeyInStat(k, statData)) continue;
      if (allowedKeys && !allowedKeys.has(k)) continue;
      clearedKeys[k] = true;
    }
  }
  const rawActive = String(sourceState?.activeTargetKey || '').trim();
  const activeTargetKey =
    rawActive &&
    isEligibleFemaleKeyInStat(rawActive, statData) &&
    (!allowedKeys || allowedKeys.has(rawActive))
      ? rawActive
      : '';
  return {
    reports,
    activeTargetKey,
    clearedKeys,
    syncStamp: Number.isFinite(Number(syncStamp)) ? Number(syncStamp) : Date.now(),
  };
}

async function syncWidgetStateToParallelFloor(pf, snapshot, targetBridge = null) {
  let safeSnap = null;
  try {
    safeSnap = JSON.parse(JSON.stringify(snapshot || {}));
  } catch (err) {
    console.warn('[daoqu-yudie] parallel floor snapshot serialize failed:', err);
    return { ok: false, status: 'failed', reason: '无法序列化道躯玉牒快照' };
  }
  if (typeof targetBridge?.syncBranchWidgetSnapshot === 'function') {
    try {
      const res = await targetBridge.syncBranchWidgetSnapshot(safeSnap, { pf });
      if (!res?.ok && !res?.passthrough) {
        targetBridge.notify?.('warning', res?.reason || '道躯玉牒楼层快照保存未确认，已保留可恢复记录');
      }
      return res;
    } catch (err) {
      console.warn('[daoqu-yudie] bridge.syncBranchWidgetSnapshot failed:', err);
      targetBridge.notify?.('warning', `道躯玉牒楼层快照保存失败：${err?.message || '异常'}`);
      return { ok: false, status: 'failed', reason: err?.message || '保存失败', recoverableSnapshot: safeSnap };
    }
  }
  if (!pf || typeof pf !== 'object') {
    return { ok: true, passthrough: true, status: 'memory_only' };
  }
  if (typeof pf.ingestReplyXmlAndPatch !== 'function') {
    return { ok: false, status: 'failed', reason: '缺少楼层变量写入接口', recoverableSnapshot: safeSnap };
  }
  try {
    const res = await pf.ingestReplyXmlAndPatch(
      {
        dyPatch: {
          found: true,
          ops: [
            {
              op: 'add',
              path: `/qiyun/widgets/${DQYD_WIDGET_ID}`,
              value: safeSnap,
            },
          ],
        },
      },
      { channel: 'ui-action', force: true }
    );
    if (!res?.ok) {
      targetBridge?.notify?.('warning', res?.reason || '道躯玉牒楼层快照保存未确认');
      return {
        ok: false,
        status: res?.status || 'failed',
        reason: res?.reason || '未完成保存',
        recoverableSnapshot: safeSnap,
      };
    }
    if (res.qiyun) {
      pf.qiyun = res.qiyun;
    }
    return { ok: true, status: res.status || 'applied', snapshot: safeSnap };
  } catch (err) {
    console.warn('[daoqu-yudie] parallel floor patch sync failed:', err);
    targetBridge?.notify?.('warning', `道躯玉牒楼层快照同步异常：${err?.message || '异常'}`);
    return { ok: false, status: 'failed', reason: err?.message || '同步异常', recoverableSnapshot: safeSnap };
  }
}

function hydrateStateWithParallelFloor(rawBridgeState, pf, statData, targetBridge) {
  const base = rawBridgeState && typeof rawBridgeState === 'object' ? rawBridgeState : {};
  const allowedKeys = getAuthorizedAccessKeySet(base, targetBridge);

  // When bridge layer handles branch-isolated coordination, respect its exact decision:
  // isolated mode returns selected-swipe state; 1C passthrough returns `base` unchanged!
  if (typeof targetBridge?.isBranchIsolatedMode === 'function') {
    if (!targetBridge.isBranchIsolatedMode()) {
      return base;
    }
    const scopedReports = filterAuthorizedPfReports(base.reports, statData, allowedKeys);
    const scopedCleared = {};
    if (base.clearedKeys && typeof base.clearedKeys === 'object') {
      for (const [k, v] of Object.entries(base.clearedKeys)) {
        if (!v || !isEligibleFemaleKeyInStat(k, statData)) continue;
        if (allowedKeys && !allowedKeys.has(k)) continue;
        scopedCleared[k] = true;
      }
    }
    return {
      ...base,
      reports: scopedReports,
      clearedKeys: scopedCleared,
    };
  }

  const pfWidget = pf?.qiyun?.widgets?.[DQYD_WIDGET_ID];
  if (!pfWidget || typeof pfWidget !== 'object' || Array.isArray(pfWidget)) {
    if (pf && typeof pf.ingestReplyXmlAndPatch === 'function') {
      return {
        ...base,
        reports: {},
        clearedKeys: {},
        activeTargetKey: '',
      };
    }
    return base;
  }
  const pfReports = filterAuthorizedPfReports(pfWidget.reports, statData, allowedKeys);
  const pfCleared = {};
  if (pfWidget.clearedKeys && typeof pfWidget.clearedKeys === 'object') {
    for (const [k, v] of Object.entries(pfWidget.clearedKeys)) {
      if (!v || !isEligibleFemaleKeyInStat(k, statData)) continue;
      if (allowedKeys && !allowedKeys.has(k)) continue;
      pfCleared[k] = true;
    }
  }
  const hasPfReportsField = Boolean(pfWidget.reports && typeof pfWidget.reports === 'object');
  return {
    ...base,
    reports: hasPfReportsField ? pfReports : {},
    clearedKeys:
      pfWidget.clearedKeys && typeof pfWidget.clearedKeys === 'object'
        ? pfCleared
        : {},
    activeTargetKey:
      pfWidget.activeTargetKey &&
      isEligibleFemaleKeyInStat(pfWidget.activeTargetKey, statData) &&
      (!allowedKeys || allowedKeys.has(pfWidget.activeTargetKey))
        ? pfWidget.activeTargetKey
        : base.activeTargetKey || '',
  };
}

export default {
  id: 'daoqu-yudie',
  version: '1.0.8',
  title: '道躯玉牒',
  icon: '玉',
  side: 'both',
  matchMode: 'all',
  matchFortunes: ['好感度显示', '弱点看破', '弱点识破'],
  supersedeBuiltin: false,
  foldUserHeaderBlocks: true,

  canShow(ctx) {
    const unwrap = (v) =>
      Array.isArray(v) && v.length === 2 && typeof v[1] === 'string' ? v[0] : v;
    const hasAnyEligibleFemale = (stat) => {
      if (isFemale(stat?.主角?.性别, stat?.主角, false)) return true;
      for (const bucketKey of ['道侣', '人物']) {
        const bucket = unwrap(stat?.[bucketKey]);
        if (!bucket || typeof bucket !== 'object') continue;
        for (const [k, v] of Object.entries(bucket)) {
          if (!k || k.startsWith('$') || !v || typeof v !== 'object') continue;
          const entry = unwrap(v);
          if (isFemale(entry?.性别, entry, bucketKey === '道侣')) return true;
        }
      }
      return false;
    };

    const side = String(ctx?.side || 'prompt');
    const heroIsFemale = isFemale(ctx?.heroGender, ctx?.statData?.主角, false);

    // 1. 性别与目标硬过滤（即便开启沙盒强制解锁预览，男主右栏 / 男性NPC / 灵宠依然严禁显示）
    if (side === 'user') {
      if (!heroIsFemale) return false;
    } else if (side === 'char') {
      if (ctx?.isSpiritPet) return false;
      if (ctx?.charData || ctx?.charName || ctx?.charGender) {
        const daoLvBucket = unwrap(ctx?.statData?.道侣);
        const isDaoLvChar = Boolean(
          ctx?.charName &&
            daoLvBucket &&
            typeof daoLvBucket === 'object' &&
            Object.prototype.hasOwnProperty.call(daoLvBucket, ctx.charName)
        );
        if (!isFemale(ctx?.charGender, ctx?.charData, isDaoLvChar)) return false;
      } else if (!hasAnyEligibleFemale(ctx?.statData)) {
        return false;
      }
    } else {
      // side === 'prompt'：提示词编译、即时扫描与独立提示词面板解锁态检查
      if (!hasAnyEligibleFemale(ctx?.statData)) return false;
    }

    // 2. 复合气运条件（沙盒开启 debugForceUnlock 时跳过气运数量校验）
    if (ctx?.debugForceUnlock) return true;
    const activeFn = typeof ctx?.isFortuneActive === 'function' ? ctx.isFortuneActive : () => false;
    const baseOk =
      activeFn('好感度显示') && activeFn('弱点看破') && activeFn('弱点识破');
    if (!baseOk) return false;

    // 主角为男性时必须额外激活 调教宗师（兼容 真·调教宗师）；主角为女性时仅需上述三项
    if (!heroIsFemale && !activeFn('调教宗师')) {
      return false;
    }
    return true;
  },

  css: `
    .dyw-dqyd,
    .dyw-dqyd *,
    .dyw-dqyd-modal,
    .dyw-dqyd-modal * {
      box-sizing: border-box;
      min-width: 0;
      max-width: 100%;
    }

    /* 鎏金细轨自定义滚动条（仅用标准 auto 与 WebKit 轨道纹理，全链路无白底） */
    .dyw-dqyd,
    .dyw-dqyd *,
    .dyw-dqyd-modal,
    .dyw-dqyd-modal *,
    .nyp-widget-submodal-mask[data-widget-submodal="daoqu-yudie"] .nyp-widget-submodal-body,
    .nyp-widget-submodal-mask[data-widget-submodal="daoqu-yudie"] .nyp-widget-submodal-body * {
      scrollbar-width: auto;
    }
    .dyw-dqyd::-webkit-scrollbar,
    .dyw-dqyd *::-webkit-scrollbar,
    .dyw-dqyd-modal::-webkit-scrollbar,
    .dyw-dqyd-modal *::-webkit-scrollbar,
    .nyp-widget-submodal-mask[data-widget-submodal="daoqu-yudie"] .nyp-widget-submodal-body::-webkit-scrollbar,
    .nyp-widget-submodal-mask[data-widget-submodal="daoqu-yudie"] .nyp-widget-submodal-body *::-webkit-scrollbar {
      width: 12px;
      height: 12px;
      background: transparent;
    }
    .dyw-dqyd::-webkit-scrollbar-track,
    .dyw-dqyd *::-webkit-scrollbar-track,
    .dyw-dqyd-modal::-webkit-scrollbar-track,
    .dyw-dqyd-modal *::-webkit-scrollbar-track,
    .nyp-widget-submodal-mask[data-widget-submodal="daoqu-yudie"] .nyp-widget-submodal-body::-webkit-scrollbar-track,
    .nyp-widget-submodal-mask[data-widget-submodal="daoqu-yudie"] .nyp-widget-submodal-body *::-webkit-scrollbar-track {
      background: rgba(8, 18, 16, 0.72);
      border: 1px solid rgba(214, 186, 128, 0.28);
      border-radius: 999px;
      margin: 2px 0;
    }
    .dyw-dqyd::-webkit-scrollbar-thumb,
    .dyw-dqyd *::-webkit-scrollbar-thumb,
    .dyw-dqyd-modal::-webkit-scrollbar-thumb,
    .dyw-dqyd-modal *::-webkit-scrollbar-thumb,
    .nyp-widget-submodal-mask[data-widget-submodal="daoqu-yudie"] .nyp-widget-submodal-body::-webkit-scrollbar-thumb,
    .nyp-widget-submodal-mask[data-widget-submodal="daoqu-yudie"] .nyp-widget-submodal-body *::-webkit-scrollbar-thumb {
      background: linear-gradient(180deg, #e8cb8e 0%, #c69f59 100%);
      border-radius: 999px;
      border: 2px solid transparent;
      background-clip: content-box;
      min-height: 28px;
    }
    .dyw-dqyd::-webkit-scrollbar-thumb:hover,
    .dyw-dqyd *::-webkit-scrollbar-thumb:hover,
    .dyw-dqyd-modal::-webkit-scrollbar-thumb:hover,
    .dyw-dqyd-modal *::-webkit-scrollbar-thumb:hover,
    .nyp-widget-submodal-mask[data-widget-submodal="daoqu-yudie"] .nyp-widget-submodal-body::-webkit-scrollbar-thumb:hover,
    .nyp-widget-submodal-mask[data-widget-submodal="daoqu-yudie"] .nyp-widget-submodal-body *::-webkit-scrollbar-thumb:hover {
      background: linear-gradient(180deg, #f5deb0 0%, #d9b26a 100%);
      border: 2px solid transparent;
      background-clip: content-box;
    }
    .dyw-dqyd::-webkit-scrollbar-button:single-button:vertical:decrement,
    .dyw-dqyd *::-webkit-scrollbar-button:single-button:vertical:decrement,
    .dyw-dqyd-modal::-webkit-scrollbar-button:single-button:vertical:decrement,
    .dyw-dqyd-modal *::-webkit-scrollbar-button:single-button:vertical:decrement,
    .nyp-widget-submodal-mask[data-widget-submodal="daoqu-yudie"] .nyp-widget-submodal-body::-webkit-scrollbar-button:single-button:vertical:decrement,
    .nyp-widget-submodal-mask[data-widget-submodal="daoqu-yudie"] .nyp-widget-submodal-body *::-webkit-scrollbar-button:single-button:vertical:decrement {
      display: block;
      height: 12px;
      width: 12px;
      background-color: transparent;
      background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12'%3E%3Cpath d='M6 2.2 L10.6 9.5 H1.4 Z' fill='%23c8ad75'/%3E%3C/svg%3E");
      background-repeat: no-repeat;
      background-position: center;
      background-size: 9px 7px;
    }
    .dyw-dqyd::-webkit-scrollbar-button:single-button:vertical:increment,
    .dyw-dqyd *::-webkit-scrollbar-button:single-button:vertical:increment,
    .dyw-dqyd-modal::-webkit-scrollbar-button:single-button:vertical:increment,
    .dyw-dqyd-modal *::-webkit-scrollbar-button:single-button:vertical:increment,
    .nyp-widget-submodal-mask[data-widget-submodal="daoqu-yudie"] .nyp-widget-submodal-body::-webkit-scrollbar-button:single-button:vertical:increment,
    .nyp-widget-submodal-mask[data-widget-submodal="daoqu-yudie"] .nyp-widget-submodal-body *::-webkit-scrollbar-button:single-button:vertical:increment {
      display: block;
      height: 12px;
      width: 12px;
      background-color: transparent;
      background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12'%3E%3Cpath d='M1.4 2.5 H10.6 L6 9.8 Z' fill='%23c8ad75'/%3E%3C/svg%3E");
      background-repeat: no-repeat;
      background-position: center;
      background-size: 9px 7px;
    }
    .dyw-dqyd::-webkit-scrollbar-corner,
    .dyw-dqyd *::-webkit-scrollbar-corner,
    .dyw-dqyd-modal::-webkit-scrollbar-corner,
    .dyw-dqyd-modal *::-webkit-scrollbar-corner,
    .nyp-widget-submodal-mask[data-widget-submodal="daoqu-yudie"] .nyp-widget-submodal-body::-webkit-scrollbar-corner,
    .nyp-widget-submodal-mask[data-widget-submodal="daoqu-yudie"] .nyp-widget-submodal-body *::-webkit-scrollbar-corner {
      background: transparent;
    }

    /* 桌面端宽幅玉牒子模态框尺寸（显式双端类，零裸媒体查询） */
    .nyp-wrap.is-desktop-mode ~ .nyp-widget-submodal-mask[data-widget-submodal="daoqu-yudie"] .nyp-widget-submodal-card,
    .is-desktop-mode .nyp-widget-submodal-mask[data-widget-submodal="daoqu-yudie"] .nyp-widget-submodal-card,
    .nyp-widget-submodal-mask[data-widget-submodal="daoqu-yudie"][data-dqyd-mode="desktop"] .nyp-widget-submodal-card {
      width: min(96%, 900px);
      max-width: 900px;
      height: min(90%, 660px);
      max-height: 90%;
    }
    .nyp-wrap.is-desktop-mode ~ .nyp-widget-submodal-mask[data-widget-submodal="daoqu-yudie"] .nyp-widget-submodal-body,
    .is-desktop-mode .nyp-widget-submodal-mask[data-widget-submodal="daoqu-yudie"] .nyp-widget-submodal-body,
    .nyp-widget-submodal-mask[data-widget-submodal="daoqu-yudie"][data-dqyd-mode="desktop"] .nyp-widget-submodal-body {
      padding: 12px 14px 14px;
      overflow-y: auto;
      overflow-x: hidden;
    }

    /* 移动端全层级禁用 backdrop-filter，保证流畅滚动与 6/6 护栏合规 */
    .nyp-wrap.is-mobile-mode ~ .nyp-widget-submodal-mask[data-widget-submodal="daoqu-yudie"],
    .is-mobile-mode .nyp-widget-submodal-mask[data-widget-submodal="daoqu-yudie"],
    .nyp-widget-submodal-mask[data-widget-submodal="daoqu-yudie"][data-dqyd-mode="mobile"],
    .is-mobile-mode .dyw-dqyd,
    .is-mobile-mode .dyw-dqyd *,
    .dyw-dqyd.is-mobile-mode,
    .dyw-dqyd.is-mobile-mode * {
      backdrop-filter: none !important;
      -webkit-backdrop-filter: none !important;
    }
    .nyp-wrap.is-mobile-mode ~ .nyp-widget-submodal-mask[data-widget-submodal="daoqu-yudie"],
    .is-mobile-mode .nyp-widget-submodal-mask[data-widget-submodal="daoqu-yudie"],
    .nyp-widget-submodal-mask[data-widget-submodal="daoqu-yudie"][data-dqyd-mode="mobile"] {
      background: rgba(6, 12, 11, 0.88);
    }
    .nyp-wrap.is-mobile-mode ~ .nyp-widget-submodal-mask[data-widget-submodal="daoqu-yudie"] .nyp-widget-submodal-card,
    .is-mobile-mode .nyp-widget-submodal-mask[data-widget-submodal="daoqu-yudie"] .nyp-widget-submodal-card,
    .nyp-widget-submodal-mask[data-widget-submodal="daoqu-yudie"][data-dqyd-mode="mobile"] .nyp-widget-submodal-card {
      width: min(94%, 520px);
      max-height: 92%;
    }

    /* 主容器：全面继承宿主 --nyp-* 四套主题令牌 + 9-slice 鎏金玉框，零横向溢出 */
    .dyw-dqyd {
      position: relative;
      isolation: isolate;
      width: 100%;
      max-width: 100%;
      display: flex;
      flex-direction: column;
      gap: 10px;
      padding: 11px;
      border-radius: 10px;
      border: 1px solid var(--nyp-border, rgba(198, 174, 126, 0.38));
      background: linear-gradient(168deg, var(--nyp-bg2, #192c28) 0%, var(--nyp-bg1, #12211e) 100%);
      box-shadow: inset 0 1px 0 rgba(255, 243, 212, 0.12), 0 6px 18px rgba(0, 0, 0, 0.28);
      color: var(--nyp-ivory, #eef2ec);
      font-size: 12.5px;
      line-height: 1.55;
      overflow-x: hidden;
      word-break: break-word;
      overflow-wrap: anywhere;
    }
    .dyw-dqyd:not(.is-modal-host)::before {
      content: "";
      position: absolute;
      inset: 0;
      z-index: 0;
      pointer-events: none;
      border-radius: inherit;
      border-style: solid;
      border-color: transparent;
      border-width: 14px 18px;
      border-image-source: var(--nyp-img-astro-9slice);
      border-image-slice: 46.97% 47.67%;
      border-image-repeat: stretch;
      filter: var(--nyp-tex-filter, none);
      opacity: 0.42;
    }
    .dyw-dqyd:not(.is-modal-host) > * {
      position: relative;
      z-index: 1;
    }
    .dyw-dqyd.is-ultra-narrow {
      padding: 8px;
      gap: 8px;
    }
    .dyw-dqyd.is-modal-host {
      padding: 0;
      border: none;
      background: transparent;
      box-shadow: none;
      gap: 12px;
    }

    /* 顶部玉牒标题行与众女快切栏 */
    .dyw-dqyd-head {
      width: 100%;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      padding-bottom: 8px;
      border-bottom: 1px solid color-mix(in srgb, var(--nyp-gold, #e6cb94) 26%, transparent);
    }
    .dyw-dqyd-title-wrap {
      display: flex;
      flex-direction: column;
      gap: 2px;
      flex: 1 1 130px;
      min-width: 0;
    }
    .dyw-dqyd-title {
      font-family: "Noto Serif SC", "Songti SC", serif;
      font-size: 15px;
      font-weight: 700;
      color: var(--nyp-gold, #e6cb94);
      letter-spacing: 0.04em;
      line-height: 1.3;
      text-shadow: 0 1px 3px rgba(0, 0, 0, 0.72);
      word-break: break-word;
      overflow-wrap: anywhere;
    }
    .dyw-dqyd-subtitle {
      font-size: 12px;
      color: var(--nyp-muted, #9eb5b0);
      font-variant-numeric: tabular-nums;
      white-space: normal;
      word-break: break-word;
      overflow-wrap: anywhere;
    }
    .dyw-dqyd-head-ops {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
      max-width: 100%;
    }

    /* 按钮统一精雕玉底纹理、高对比明金文字与自适应折行 */
    .dyw-dqyd-btn {
      position: relative;
      z-index: 0;
      isolation: isolate;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      min-height: 32px;
      padding: 4px 11px;
      border-radius: 7px;
      border: 1px solid color-mix(in srgb, var(--nyp-gold, #e6cb94) 40%, var(--nyp-border, rgba(198, 174, 126, 0.38)));
      background: linear-gradient(168deg, color-mix(in srgb, var(--nyp-bg2, #192c28) 92%, var(--nyp-gold, #e6cb94) 8%) 0%, color-mix(in srgb, var(--nyp-bg1, #0d1b18) 96%, transparent) 100%);
      box-shadow: inset 0 1px 0 rgba(255, 243, 212, 0.14), 0 2px 6px rgba(0, 0, 0, 0.24);
      color: #f6ecd4;
      text-shadow: 0 1px 2px rgba(0, 0, 0, 0.88);
      font-size: 12px;
      font-weight: 600;
      line-height: 1.25;
      white-space: normal;
      text-align: center;
      word-break: break-word;
      overflow-wrap: anywhere;
      flex: 0 1 auto;
      overflow: hidden;
      touch-action: manipulation;
      transition: border-color 160ms ease-out, color 160ms ease-out, background 160ms ease-out, filter 160ms ease-out;
    }
    .dyw-dqyd-btn::before {
      content: "";
      position: absolute;
      inset: 0;
      z-index: -1;
      border-style: solid;
      border-color: transparent;
      border-width: 0 10px;
      border-image-source: var(--nyp-l1-topbar-dark);
      border-image-slice: 0 46 0 46 fill;
      border-image-repeat: stretch;
      filter: var(--nyp-tex-filter, none);
      opacity: 0.72;
      pointer-events: none;
    }
    .dyw-dqyd-btn:hover:not([disabled]),
    .dyw-dqyd-btn:focus-visible:not([disabled]) {
      border-color: var(--nyp-gold, #e6cb94);
      color: #fff7e2 !important;
      text-shadow: 0 1px 3px rgba(0, 0, 0, 0.94);
      filter: brightness(1.08);
    }
    .dyw-dqyd-btn.is-primary {
      border-color: color-mix(in srgb, var(--nyp-gold, #e6cb94) 76%, transparent);
      background: linear-gradient(165deg, color-mix(in srgb, var(--nyp-gold, #e6cb94) 24%, var(--nyp-bg2, #192c28)) 0%, color-mix(in srgb, var(--nyp-bg1, #0d1b18) 94%, transparent) 100%);
      color: #fff7e2 !important;
      text-shadow: 0 1px 3px rgba(0, 0, 0, 0.94);
      box-shadow: inset 0 1px 0 rgba(255, 247, 226, 0.24), 0 0 10px color-mix(in srgb, var(--nyp-gold, #e6cb94) 22%, transparent);
    }
    .dyw-dqyd-btn.is-primary::before {
      border-image-source: var(--nyp-l1-topbar-jade);
      opacity: 0.84;
    }
    .dyw-dqyd-btn.is-jade {
      border-color: color-mix(in srgb, var(--nyp-jade, #5ad2ba) 64%, transparent);
      background: linear-gradient(165deg, color-mix(in srgb, var(--nyp-jade, #5ad2ba) 18%, var(--nyp-bg2, #192c28)) 0%, color-mix(in srgb, var(--nyp-bg1, #0d1b18) 94%, transparent) 100%);
      color: #eefef9 !important;
      text-shadow: 0 1px 3px rgba(0, 0, 0, 0.92);
    }
    .dyw-dqyd-btn.is-jade::before {
      border-image-source: var(--nyp-l1-topbar-jade);
      opacity: 0.78;
    }
    .dyw-dqyd-btn[disabled] {
      opacity: 0.48;
      cursor: default;
    }
    .dyw-dqyd.is-ultra-narrow .dyw-dqyd-btn {
      padding: 4px 8px;
    }
    .is-mobile-mode .dyw-dqyd-btn {
      min-height: 40px;
      padding: 6px 12px;
    }

    /* 在场众女快切条（精雕玉底 + 激活明金高亮，零横向溢出） */
    .dyw-dqyd-roster {
      width: 100%;
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px;
      overflow-x: hidden;
      padding-bottom: 2px;
    }
    .dyw-dqyd-roster-btn {
      position: relative;
      z-index: 0;
      isolation: isolate;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      min-height: 30px;
      padding: 4px 10px;
      border-radius: 7px;
      border: 1px solid color-mix(in srgb, var(--nyp-gold, #e6cb94) 30%, transparent);
      background: linear-gradient(165deg, color-mix(in srgb, var(--nyp-bg2, #182b27) 88%, transparent) 0%, color-mix(in srgb, var(--nyp-bg1, #0d1a18) 94%, transparent) 100%);
      box-shadow: inset 0 1px 0 rgba(255, 243, 212, 0.08);
      color: var(--nyp-ivory, #eef2ec);
      text-shadow: 0 1px 2px rgba(0, 0, 0, 0.8);
      font-size: 12px;
      font-weight: 600;
      white-space: normal;
      text-align: center;
      word-break: break-word;
      overflow-wrap: anywhere;
      flex: 0 1 auto;
      overflow: hidden;
      touch-action: manipulation;
      transition: border-color 150ms ease-out, color 150ms ease-out, background 150ms ease-out, box-shadow 150ms ease-out;
    }
    .dyw-dqyd-roster-btn::before {
      content: "";
      position: absolute;
      inset: 0;
      z-index: -1;
      border-style: solid;
      border-color: transparent;
      border-width: 0 9px;
      border-image-source: var(--nyp-l1-topbar-dark);
      border-image-slice: 0 46 0 46 fill;
      border-image-repeat: stretch;
      filter: var(--nyp-tex-filter, none);
      opacity: 0.62;
      pointer-events: none;
    }
    .dyw-dqyd-roster-btn:hover {
      color: #fff7e2 !important;
      text-shadow: 0 1px 3px rgba(0, 0, 0, 0.92);
      border-color: color-mix(in srgb, var(--nyp-gold, #e6cb94) 68%, transparent);
    }
    .dyw-dqyd-roster-btn.is-active {
      border-color: var(--nyp-gold, #e6cb94);
      background: linear-gradient(165deg, color-mix(in srgb, var(--nyp-gold, #e6cb94) 26%, var(--nyp-bg2, #192c28)) 0%, color-mix(in srgb, var(--nyp-bg1, #0d1a18) 94%, transparent) 100%);
      color: #fff7e2 !important;
      text-shadow: 0 1px 3px rgba(0, 0, 0, 0.95);
      box-shadow: 0 0 10px color-mix(in srgb, var(--nyp-gold, #e6cb94) 26%, transparent), inset 0 1px 0 rgba(255, 247, 226, 0.24);
      font-weight: 700;
    }
    .dyw-dqyd-roster-btn.is-active::before {
      border-image-source: var(--nyp-l1-topbar-jade);
      opacity: 0.86;
    }
    .is-mobile-mode .dyw-dqyd-roster-btn {
      min-height: 38px;
      padding: 6px 11px;
    }

    /* 扫描指令栏（输入框满宽独立成行，彻底消除窄栏溢出） */
    .dyw-dqyd-scanbar {
      width: 100%;
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
      overflow-x: hidden;
    }
    .dyw-dqyd-focus-inp {
      width: 100%;
      min-width: 0;
      max-width: 100%;
      flex: 1 1 100%;
      min-height: 34px;
      padding: 5px 10px;
      border-radius: 7px;
      border: 1px solid color-mix(in srgb, var(--nyp-gold, #e6cb94) 32%, transparent);
      background: linear-gradient(180deg, color-mix(in srgb, var(--nyp-bg1, #0b1614) 94%, #000 6%) 0%, color-mix(in srgb, var(--nyp-bg2, #152522) 88%, transparent) 100%);
      box-shadow: inset 0 1px 4px rgba(0, 0, 0, 0.38);
      color: var(--nyp-ivory, #eef2ec);
      font-size: 12px;
      font-family: inherit;
      outline: none;
    }
    .dyw-dqyd-focus-inp::placeholder {
      color: var(--nyp-muted, #9eb5b0);
      opacity: 0.82;
    }
    .dyw-dqyd-focus-inp:focus {
      border-color: var(--nyp-gold, #e6cb94);
      box-shadow: inset 0 1px 4px rgba(0, 0, 0, 0.4), 0 0 0 2px color-mix(in srgb, var(--nyp-gold, #e6cb94) 18%, transparent);
    }
    .is-mobile-mode .dyw-dqyd-focus-inp {
      min-height: 40px;
    }

    /* 总览铭牌：单层平面结构 + 细金描边 */
    .dyw-dqyd-plaque {
      width: 100%;
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding: 10px 12px;
      border-radius: 9px;
      border: 1px solid color-mix(in srgb, var(--nyp-gold, #e6cb94) 34%, var(--nyp-border, rgba(198, 174, 126, 0.3)));
      background: linear-gradient(168deg, color-mix(in srgb, var(--nyp-bg2, #192c28) 86%, transparent) 0%, color-mix(in srgb, var(--nyp-bg1, #0e1c1a) 94%, transparent) 100%);
      box-shadow: inset 0 1px 0 rgba(255, 243, 212, 0.1);
      overflow-x: hidden;
    }
    .dyw-dqyd.is-ultra-narrow .dyw-dqyd-plaque {
      padding: 8px 9px;
    }
    .dyw-dqyd-plaque-top {
      width: 100%;
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 6px 8px;
      flex-wrap: wrap;
    }
    .dyw-dqyd-target-name {
      font-family: "Noto Serif SC", "Songti SC", serif;
      font-size: 15px;
      font-weight: 700;
      color: var(--nyp-gold, #e6cb94);
      text-shadow: 0 1px 2px rgba(0, 0, 0, 0.72);
      word-break: break-word;
      overflow-wrap: anywhere;
    }
    .dyw-dqyd-tier-text {
      font-size: 12.5px;
      font-weight: 700;
      color: var(--nyp-lust, #f28da8);
      font-variant-numeric: tabular-nums;
      white-space: normal;
      word-break: break-word;
      overflow-wrap: anywhere;
    }
    .dyw-dqyd-meta-line {
      width: 100%;
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 4px 6px;
      font-size: 12px;
      color: var(--nyp-muted, #9eb5b0);
      line-height: 1.45;
      word-break: break-word;
      overflow-wrap: anywhere;
    }
    .dyw-dqyd-meta-line strong {
      color: var(--nyp-ivory, #eef2ec);
      font-weight: 600;
    }
    .dyw-dqyd-sep {
      opacity: 0.45;
    }

    /* 核心四维数值网格（自适应弹性列数 + 主题精调徽牌 + 等宽数字对齐） */
    .dyw-dqyd-kpi-grid {
      width: 100%;
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 96px), 1fr));
      gap: 7px;
      padding-top: 7px;
      border-top: 1px solid color-mix(in srgb, var(--nyp-gold, #e6cb94) 22%, transparent);
    }
    .dyw-dqyd.is-ultra-narrow .dyw-dqyd-kpi-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 6px;
    }
    .nyp-wrap.is-desktop-mode ~ .nyp-widget-submodal-mask .dyw-dqyd.is-modal-host .dyw-dqyd-kpi-grid,
    .is-desktop-mode .dyw-dqyd.is-modal-host .dyw-dqyd-kpi-grid,
    .dyw-dqyd.is-modal-host.is-desktop-mode .dyw-dqyd-kpi-grid {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
    .dyw-dqyd-kpi {
      display: flex;
      flex-direction: column;
      gap: 2px;
      padding: 6px 8px;
      border-radius: 7px;
      border: 1px solid color-mix(in srgb, var(--nyp-gold, #e6cb94) 22%, transparent);
      background: linear-gradient(165deg, color-mix(in srgb, var(--nyp-bg1, #0c1816) 86%, var(--nyp-gold, #e6cb94) 6%) 0%, color-mix(in srgb, var(--nyp-bg2, #162623) 76%, transparent) 100%);
      box-shadow: inset 0 1px 0 rgba(255, 243, 212, 0.08);
      overflow-x: hidden;
    }
    .dyw-dqyd-kpi-lbl {
      font-size: 12px;
      color: var(--nyp-muted, #9eb5b0);
    }
    .dyw-dqyd-kpi-val {
      font-size: 13.5px;
      font-weight: 700;
      color: var(--nyp-ivory, #eef2ec);
      font-variant-numeric: tabular-nums;
      white-space: normal;
      word-break: break-word;
      overflow-wrap: anywhere;
    }
    .dyw-dqyd-kpi-val.is-gold {
      color: var(--nyp-gold, #e6cb94);
    }
    .dyw-dqyd-kpi-val.is-lust {
      color: var(--nyp-lust, #f28da8);
    }
    .dyw-dqyd-kpi-val.is-jade {
      color: var(--nyp-jade, #5ad2ba);
    }
    .dyw-dqyd-kpi-val.is-violet {
      color: var(--nyp-violet, #b29df2);
    }

    /* 女修主角专属怀孕次数横栏 */
    .dyw-dqyd-preg-bar {
      width: 100%;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px 8px;
      flex-wrap: wrap;
      padding: 7px 10px;
      border-radius: 7px;
      border: 1px solid color-mix(in srgb, var(--nyp-lust, #f28da8) 44%, transparent);
      background: linear-gradient(165deg, color-mix(in srgb, var(--nyp-lust, #f28da8) 14%, var(--nyp-bg2, #192c28)) 0%, color-mix(in srgb, var(--nyp-bg1, #0d1a18) 92%, transparent) 100%);
      font-size: 12.5px;
    }
    .dyw-dqyd-preg-title {
      font-weight: 700;
      color: var(--nyp-gold, #e6cb94);
    }
    .dyw-dqyd-preg-val {
      font-weight: 700;
      color: var(--nyp-lust, #f28da8);
      font-variant-numeric: tabular-nums;
    }

    /* 窄栏 4 子标签分段控制器（精雕玉底 + 明金高对比激活态，防极窄栏溢出） */
    .dyw-dqyd-tabs {
      width: 100%;
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 5px;
      padding: 5px;
      border-radius: 9px;
      border: 1px solid color-mix(in srgb, var(--nyp-gold, #e6cb94) 28%, transparent);
      background: color-mix(in srgb, var(--nyp-bg1, #0c1715) 86%, transparent);
      box-shadow: inset 0 1px 4px rgba(0, 0, 0, 0.34);
      overflow-x: hidden;
    }
    .nyp-wrap.is-desktop-mode ~ .nyp-widget-submodal-mask .dyw-dqyd.is-modal-host .dyw-dqyd-tabs,
    .is-desktop-mode .dyw-dqyd.is-modal-host .dyw-dqyd-tabs,
    .dyw-dqyd.is-modal-host.is-desktop-mode .dyw-dqyd-tabs {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
    .dyw-dqyd-tab {
      position: relative;
      z-index: 0;
      isolation: isolate;
      cursor: pointer;
      min-width: 0;
      min-height: 32px;
      padding: 4px 7px;
      border-radius: 6px;
      border: 1px solid color-mix(in srgb, var(--nyp-gold, #e6cb94) 22%, transparent);
      background: linear-gradient(168deg, color-mix(in srgb, var(--nyp-bg2, #172925) 88%, transparent) 0%, color-mix(in srgb, var(--nyp-bg1, #0c1715) 94%, transparent) 100%);
      color: var(--nyp-ivory, #eef2ec);
      text-shadow: 0 1px 2px rgba(0, 0, 0, 0.8);
      font-size: 12px;
      font-weight: 600;
      line-height: 1.25;
      white-space: normal;
      text-align: center;
      word-break: break-word;
      overflow-wrap: anywhere;
      overflow: hidden;
      touch-action: manipulation;
      transition: background 150ms ease-out, color 150ms ease-out, border-color 150ms ease-out, box-shadow 150ms ease-out;
    }
    .dyw-dqyd-tab::before {
      content: "";
      position: absolute;
      inset: 0;
      z-index: -1;
      border-style: solid;
      border-color: transparent;
      border-width: 0 9px;
      border-image-source: var(--nyp-l1-topbar-dark);
      border-image-slice: 0 46 0 46 fill;
      border-image-repeat: stretch;
      filter: var(--nyp-tex-filter, none);
      opacity: 0.62;
      pointer-events: none;
    }
    .dyw-dqyd-tab:hover {
      border-color: color-mix(in srgb, var(--nyp-gold, #e6cb94) 64%, transparent);
      color: #fff7e2 !important;
      text-shadow: 0 1px 3px rgba(0, 0, 0, 0.92);
    }
    .dyw-dqyd-tab.is-active {
      border-color: var(--nyp-gold, #e6cb94);
      background: linear-gradient(165deg, color-mix(in srgb, var(--nyp-gold, #e6cb94) 28%, var(--nyp-bg2, #192c28)) 0%, color-mix(in srgb, var(--nyp-bg1, #0d1a18) 94%, transparent) 100%);
      color: #fff7e2 !important;
      text-shadow: 0 1px 3px rgba(0, 0, 0, 0.95);
      box-shadow: 0 0 10px color-mix(in srgb, var(--nyp-gold, #e6cb94) 28%, transparent), inset 0 1px 0 rgba(255, 247, 226, 0.24);
      font-weight: 700;
    }
    .dyw-dqyd-tab.is-active::before {
      border-image-source: var(--nyp-l1-topbar-jade);
      opacity: 0.88;
    }
    .is-mobile-mode .dyw-dqyd-tab {
      min-height: 40px;
    }

    /* 三大灵枢特写（内置去底透明发光 WebP 部位纹章） */
    .dyw-dqyd-highlights {
      width: 100%;
      display: grid;
      grid-template-columns: 1fr;
      gap: 8px;
    }
    .nyp-wrap.is-desktop-mode ~ .nyp-widget-submodal-mask .dyw-dqyd.is-modal-host .dyw-dqyd-highlights,
    .is-desktop-mode .dyw-dqyd.is-modal-host .dyw-dqyd-highlights,
    .dyw-dqyd.is-modal-host.is-desktop-mode .dyw-dqyd-highlights {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
    .dyw-dqyd-hl-card {
      width: 100%;
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 8px 10px;
      border-radius: 8px;
      border: 1px solid color-mix(in srgb, var(--nyp-gold, #e6cb94) 28%, transparent);
      background: linear-gradient(168deg, color-mix(in srgb, var(--nyp-bg2, #192c28) 84%, transparent) 0%, color-mix(in srgb, var(--nyp-bg1, #0e1c1a) 94%, transparent) 100%);
      box-shadow: inset 0 1px 0 rgba(255, 243, 212, 0.08);
      overflow-x: hidden;
    }
    .dyw-dqyd-hl-emblem {
      flex: 0 0 42px;
      width: 42px;
      height: 42px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border-radius: 8px;
      border: 1px solid color-mix(in srgb, var(--nyp-lust, #f28da8) 48%, transparent);
      background: color-mix(in srgb, var(--nyp-bg1, #0c1816) 86%, var(--nyp-lust, #f28da8) 14%);
      color: var(--nyp-gold, #e6cb94);
      overflow: hidden;
    }
    .dyw-dqyd-hl-emblem .dyw-dqyd-part-img {
      width: 36px;
      height: 36px;
      object-fit: contain;
      display: block;
    }
    .dyw-dqyd-hl-body {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
      flex: 1 1 auto;
    }
    .dyw-dqyd-hl-title {
      font-family: "Noto Serif SC", "Songti SC", serif;
      font-size: 13px;
      font-weight: 700;
      color: var(--nyp-gold, #e6cb94);
      line-height: 1.3;
      word-break: break-word;
      overflow-wrap: anywhere;
    }
    .dyw-dqyd-hl-cap {
      font-size: 12px;
      color: var(--nyp-muted, #9eb5b0);
      line-height: 1.4;
      word-break: break-word;
      overflow-wrap: anywhere;
    }

    /* 部位筛选栏 */
    .dyw-dqyd-filter-row {
      width: 100%;
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }
    .dyw-dqyd-filter-btn {
      position: relative;
      z-index: 0;
      isolation: isolate;
      cursor: pointer;
      min-height: 28px;
      padding: 3px 9px;
      border-radius: 6px;
      border: 1px solid color-mix(in srgb, var(--nyp-gold, #e6cb94) 28%, transparent);
      background: linear-gradient(165deg, color-mix(in srgb, var(--nyp-bg2, #182b27) 86%, transparent) 0%, color-mix(in srgb, var(--nyp-bg1, #0d1a18) 94%, transparent) 100%);
      color: var(--nyp-ivory, #eef2ec);
      text-shadow: 0 1px 2px rgba(0, 0, 0, 0.8);
      font-size: 12px;
      font-weight: 600;
      white-space: normal;
      text-align: center;
      word-break: break-word;
      overflow-wrap: anywhere;
      overflow: hidden;
      touch-action: manipulation;
      transition: border-color 150ms ease-out, color 150ms ease-out, background 150ms ease-out;
    }
    .dyw-dqyd-filter-btn:hover {
      border-color: color-mix(in srgb, var(--nyp-gold, #e6cb94) 68%, transparent);
      color: #fff7e2 !important;
      text-shadow: 0 1px 3px rgba(0, 0, 0, 0.92);
    }
    .dyw-dqyd-filter-btn.is-active {
      border-color: var(--nyp-jade, #5ad2ba);
      background: linear-gradient(165deg, color-mix(in srgb, var(--nyp-jade, #5ad2ba) 24%, var(--nyp-bg2, #192c28)) 0%, color-mix(in srgb, var(--nyp-bg1, #0d1a18) 94%, transparent) 100%);
      color: #fff7e2 !important;
      text-shadow: 0 1px 3px rgba(0, 0, 0, 0.94);
      box-shadow: 0 0 8px color-mix(in srgb, var(--nyp-jade, #5ad2ba) 26%, transparent), inset 0 1px 0 rgba(255, 247, 226, 0.2);
      font-weight: 700;
    }
    .is-mobile-mode .dyw-dqyd-filter-btn {
      min-height: 36px;
    }

    /* 九大细分部位列表 */
    .dyw-dqyd-part-list {
      width: 100%;
      display: flex;
      flex-direction: column;
      gap: 0;
      border-radius: 9px;
      border: 1px solid color-mix(in srgb, var(--nyp-gold, #e6cb94) 28%, transparent);
      background: linear-gradient(168deg, color-mix(in srgb, var(--nyp-bg2, #192c28) 84%, transparent) 0%, color-mix(in srgb, var(--nyp-bg1, #0e1c1a) 94%, transparent) 100%);
      box-shadow: inset 0 1px 0 rgba(255, 243, 212, 0.08);
      overflow: hidden;
    }
    .dyw-dqyd-part-row {
      width: 100%;
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding: 9px 11px;
      border-bottom: 1px solid color-mix(in srgb, var(--nyp-gold, #e6cb94) 16%, transparent);
      overflow-x: hidden;
    }
    .dyw-dqyd.is-ultra-narrow .dyw-dqyd-part-row {
      padding: 8px 9px;
    }
    .dyw-dqyd-part-row:last-child {
      border-bottom: none;
    }
    .dyw-dqyd-part-main {
      width: 100%;
      display: flex;
      align-items: flex-start;
      gap: 9px;
    }
    .dyw-dqyd-part-thumb {
      flex: 0 0 46px;
      width: 46px;
      height: 46px;
      padding: 0;
      border-radius: 8px;
      border: 1px solid color-mix(in srgb, var(--nyp-gold, #e6cb94) 38%, transparent);
      background: color-mix(in srgb, var(--nyp-bg1, #0c1816) 86%, var(--nyp-lust, #f28da8) 14%);
      color: var(--nyp-gold, #e6cb94);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      overflow: hidden;
      touch-action: manipulation;
      transition: transform 150ms cubic-bezier(0.16, 1, 0.3, 1), border-color 150ms cubic-bezier(0.16, 1, 0.3, 1);
    }
    .dyw-dqyd-part-thumb:hover {
      border-color: var(--nyp-lust, #f28da8);
    }
    .dyw-dqyd-part-thumb.is-mid {
      border-color: color-mix(in srgb, var(--nyp-gold, #e6cb94) 64%, transparent);
    }
    .dyw-dqyd-part-thumb.is-high {
      border-color: color-mix(in srgb, var(--nyp-lust, #f28da8) 72%, transparent);
    }
    .dyw-dqyd-part-thumb.is-expanded {
      border-color: var(--nyp-lust, #f28da8);
    }
    .dyw-dqyd-part-thumb .dyw-dqyd-part-img {
      width: 38px;
      height: 38px;
      object-fit: contain;
      display: block;
    }
    .is-mobile-mode .dyw-dqyd-part-thumb,
    .dyw-dqyd.is-ultra-narrow .dyw-dqyd-part-thumb {
      flex: 0 0 42px;
      width: 42px;
      height: 42px;
    }
    .is-mobile-mode .dyw-dqyd-part-thumb .dyw-dqyd-part-img,
    .dyw-dqyd.is-ultra-narrow .dyw-dqyd-part-thumb .dyw-dqyd-part-img {
      width: 36px;
      height: 36px;
    }
    .dyw-dqyd-part-content {
      flex: 1 1 0%;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .dyw-dqyd-part-zoom {
      width: 100%;
      margin-top: 2px;
      padding: 10px;
      border-radius: 9px;
      border: 1px solid color-mix(in srgb, var(--nyp-lust, #f28da8) 48%, transparent);
      background: color-mix(in srgb, var(--nyp-bg1, #0c1816) 88%, var(--nyp-lust, #f28da8) 12%);
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 6px;
      cursor: pointer;
      color: inherit;
      text-align: center;
      touch-action: manipulation;
    }
    .dyw-dqyd-part-zoom-img {
      width: min(144px, 100%);
      height: auto;
      aspect-ratio: 1 / 1;
      object-fit: contain;
      display: block;
    }
    .dyw-dqyd-part-zoom-cap {
      font-size: 12px;
      color: var(--nyp-muted, #9eb5b0);
      line-height: 1.4;
    }
    .dyw-dqyd-part-head {
      width: 100%;
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 4px 8px;
      flex-wrap: wrap;
    }
    .dyw-dqyd-part-name {
      font-size: 13px;
      font-weight: 700;
      color: var(--nyp-ivory, #eef2ec);
      word-break: break-word;
      overflow-wrap: anywhere;
    }
    .dyw-dqyd-part-metrics {
      display: inline-flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 4px 6px;
      font-size: 12px;
      font-variant-numeric: tabular-nums;
      white-space: normal;
    }
    .dyw-dqyd-part-lv {
      color: var(--nyp-gold, #e6cb94);
      font-weight: 700;
    }
    .dyw-dqyd-part-pct {
      color: var(--nyp-ivory, #eef2ec);
      font-weight: 700;
    }
    .dyw-dqyd-part-state {
      font-weight: 600;
      color: var(--nyp-jade, #5ad2ba);
    }
    .dyw-dqyd-part-state.is-high {
      color: var(--nyp-lust, #f28da8);
    }
    .dyw-dqyd-part-state.is-mid {
      color: var(--nyp-gold, #e6cb94);
    }
    .dyw-dqyd-bar-track {
      width: 100%;
      height: 5px;
      border-radius: 999px;
      background: color-mix(in srgb, var(--nyp-gold, #e6cb94) 18%, var(--nyp-bg1, #0c1816));
      overflow: hidden;
    }
    .dyw-dqyd-bar-fill {
      height: 100%;
      border-radius: 999px;
      background: linear-gradient(90deg, var(--nyp-jade, #5ad2ba) 0%, var(--nyp-gold, #e6cb94) 65%, var(--nyp-lust, #f28da8) 100%);
    }
    .dyw-dqyd-part-comment {
      font-size: 12.5px;
      color: var(--nyp-muted, #9eb5b0);
      line-height: 1.5;
      word-break: break-word;
      overflow-wrap: anywhere;
    }

    /* 通用区块容器（法器 / 经历 / 玩法） */
    .dyw-dqyd-section {
      width: 100%;
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding: 10px 12px;
      border-radius: 9px;
      border: 1px solid color-mix(in srgb, var(--nyp-gold, #e6cb94) 28%, transparent);
      background: linear-gradient(168deg, color-mix(in srgb, var(--nyp-bg2, #192c28) 84%, transparent) 0%, color-mix(in srgb, var(--nyp-bg1, #0e1c1a) 94%, transparent) 100%);
      box-shadow: inset 0 1px 0 rgba(255, 243, 212, 0.08);
      overflow-x: hidden;
    }
    .dyw-dqyd.is-ultra-narrow .dyw-dqyd-section {
      padding: 8px 9px;
    }
    .dyw-dqyd-sec-head {
      width: 100%;
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 6px 8px;
      flex-wrap: wrap;
      padding-bottom: 5px;
      border-bottom: 1px solid color-mix(in srgb, var(--nyp-gold, #e6cb94) 20%, transparent);
    }
    .dyw-dqyd-sec-title {
      font-family: "Noto Serif SC", "Songti SC", serif;
      font-size: 13.5px;
      font-weight: 700;
      color: var(--nyp-gold, #e6cb94);
    }
    .dyw-dqyd-sec-count {
      font-size: 12px;
      color: var(--nyp-muted, #9eb5b0);
      font-variant-numeric: tabular-nums;
    }

    /* 法器与玩法条目列表 */
    .dyw-dqyd-item-list {
      width: 100%;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .dyw-dqyd-item-row {
      width: 100%;
      display: flex;
      flex-direction: column;
      gap: 3px;
      padding-bottom: 8px;
      border-bottom: 1px solid color-mix(in srgb, var(--nyp-gold, #e6cb94) 14%, transparent);
    }
    .dyw-dqyd-item-row:last-child {
      padding-bottom: 0;
      border-bottom: none;
    }
    .dyw-dqyd-item-top {
      width: 100%;
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 4px 8px;
      flex-wrap: wrap;
    }
    .dyw-dqyd-item-name {
      font-size: 13px;
      font-weight: 700;
      color: var(--nyp-ivory, #eef2ec);
      word-break: break-word;
      overflow-wrap: anywhere;
    }
    .dyw-dqyd-item-meta {
      font-size: 12px;
      color: var(--nyp-gold, #e6cb94);
      font-weight: 600;
      word-break: break-word;
      overflow-wrap: anywhere;
    }
    .dyw-dqyd-item-desc {
      font-size: 12px;
      color: var(--nyp-muted, #9eb5b0);
      line-height: 1.5;
      word-break: break-word;
      overflow-wrap: anywhere;
    }

    /* 分类经验计数账本（自适应等宽对齐，拒绝杂乱文本墙与横向溢出） */
    .dyw-dqyd-exp-group {
      width: 100%;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .dyw-dqyd-exp-gtitle {
      font-size: 12px;
      font-weight: 700;
      color: var(--nyp-jade, #5ad2ba);
      margin-top: 2px;
    }
    .dyw-dqyd-exp-grid {
      width: 100%;
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 104px), 1fr));
      gap: 4px 10px;
    }
    .dyw-dqyd-exp-cell {
      width: 100%;
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 2px 6px;
      padding: 3px 0;
      border-bottom: 1px dotted color-mix(in srgb, var(--nyp-gold, #e6cb94) 22%, transparent);
      font-size: 12px;
    }
    .dyw-dqyd-exp-k {
      color: var(--nyp-muted, #9eb5b0);
      white-space: normal;
      word-break: break-word;
      overflow-wrap: anywhere;
    }
    .dyw-dqyd-exp-v {
      color: var(--nyp-ivory, #eef2ec);
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      white-space: normal;
      word-break: break-word;
      overflow-wrap: anywhere;
    }

    /* 大屏玉牒双栏网格 */
    .dyw-dqyd-modal-cols {
      width: 100%;
      display: grid;
      grid-template-columns: 1fr;
      gap: 12px;
      align-items: start;
    }
    .nyp-wrap.is-desktop-mode ~ .nyp-widget-submodal-mask .dyw-dqyd-modal-cols,
    .is-desktop-mode .dyw-dqyd-modal-cols,
    .dyw-dqyd.is-modal-host.is-desktop-mode .dyw-dqyd-modal-cols {
      grid-template-columns: minmax(0, 1.12fr) minmax(0, 0.88fr);
    }
    .dyw-dqyd-modal-col {
      display: flex;
      flex-direction: column;
      gap: 10px;
      min-width: 0;
    }

    /* 空状态（未扫描新角色） */
    .dyw-dqyd-empty {
      width: 100%;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 8px;
      padding: 18px 12px;
      border-radius: 9px;
      border: 1px dashed color-mix(in srgb, var(--nyp-gold, #e6cb94) 38%, transparent);
      background: linear-gradient(168deg, color-mix(in srgb, var(--nyp-bg2, #192c28) 76%, transparent) 0%, color-mix(in srgb, var(--nyp-bg1, #0d1a18) 88%, transparent) 100%);
      text-align: center;
      overflow-x: hidden;
    }
    .dyw-dqyd-empty-title {
      font-family: "Noto Serif SC", "Songti SC", serif;
      font-size: 14px;
      font-weight: 700;
      color: var(--nyp-gold, #e6cb94);
    }
    .dyw-dqyd-empty-desc {
      font-size: 12.5px;
      color: var(--nyp-muted, #9eb5b0);
      max-width: 36ch;
      line-height: 1.55;
      word-break: break-word;
      overflow-wrap: anywhere;
    }

    /* 宿主通道状态条与下轮待办挂起提示 */
    .dyw-dqyd-mode-bar {
      width: 100%;
      min-width: 0;
      max-width: 100%;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      flex-wrap: wrap;
      padding: 6px 9px;
      border-radius: 8px;
      border: 1px solid color-mix(in srgb, var(--nyp-gold, #e6cb94) 30%, transparent);
      background: linear-gradient(168deg, color-mix(in srgb, var(--nyp-bg2, #192c28) 84%, transparent) 0%, color-mix(in srgb, var(--nyp-bg1, #0e1c1a) 94%, transparent) 100%);
      box-shadow: inset 0 1px 0 rgba(255, 243, 212, 0.08);
      overflow-x: hidden;
    }
    .dyw-dqyd-mode-badge {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-size: 12px;
      font-weight: 700;
      line-height: 1.35;
      padding: 2px 9px;
      border-radius: 999px;
      border: 1px solid color-mix(in srgb, var(--nyp-gold, #e6cb94) 38%, transparent);
      max-width: 100%;
      white-space: normal;
      word-break: break-word;
      overflow-wrap: anywhere;
    }
    .dyw-dqyd-mode-badge.is-main {
      color: #dffcf4;
      text-shadow: 0 1px 2px rgba(0, 0, 0, 0.78);
      background: color-mix(in srgb, var(--nyp-jade, #5ad2ba) 20%, var(--nyp-bg1, #0d1a18));
      border-color: color-mix(in srgb, var(--nyp-jade, #5ad2ba) 52%, transparent);
    }
    .dyw-dqyd-mode-badge.is-extra {
      color: #fff7e2;
      text-shadow: 0 1px 2px rgba(0, 0, 0, 0.82);
      background: color-mix(in srgb, var(--nyp-gold, #e6cb94) 22%, var(--nyp-bg1, #0d1a18));
      border-color: color-mix(in srgb, var(--nyp-gold, #e6cb94) 56%, transparent);
    }
    .dyw-dqyd-mode-note {
      font-size: 12px;
      color: var(--nyp-muted, #9eb5b0);
      line-height: 1.4;
      overflow-wrap: anywhere;
    }
    .dyw-dqyd-tier-group {
      display: inline-flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 4px;
      max-width: 100%;
    }
    .dyw-dqyd-tier-label {
      font-size: 12px;
      font-weight: 600;
      color: var(--nyp-muted, #9eb5b0);
    }
    .dyw-dqyd-tier-btn {
      position: relative;
      z-index: 0;
      isolation: isolate;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-height: 26px;
      padding: 2px 8px;
      border-radius: 6px;
      border: 1px solid color-mix(in srgb, var(--nyp-gold, #e6cb94) 30%, transparent);
      background: linear-gradient(165deg, color-mix(in srgb, var(--nyp-bg2, #182b27) 88%, transparent) 0%, color-mix(in srgb, var(--nyp-bg1, #0c1715) 94%, transparent) 100%);
      color: var(--nyp-ivory, #eef2ec);
      text-shadow: 0 1px 2px rgba(0, 0, 0, 0.8);
      font-size: 12px;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      line-height: 1.25;
      white-space: normal;
      word-break: break-word;
      overflow-wrap: anywhere;
      touch-action: manipulation;
      transition: border-color 150ms ease-out, color 150ms ease-out, background 150ms ease-out;
    }
    .dyw-dqyd-tier-btn:hover {
      color: #fff7e2 !important;
      text-shadow: 0 1px 3px rgba(0, 0, 0, 0.92);
      border-color: var(--nyp-gold, #e6cb94);
    }
    .dyw-dqyd-tier-btn.is-active {
      border-color: var(--nyp-jade, #5ad2ba);
      background: linear-gradient(165deg, color-mix(in srgb, var(--nyp-jade, #5ad2ba) 26%, var(--nyp-bg2, #192c28)) 0%, color-mix(in srgb, var(--nyp-bg1, #0d1a18) 94%, transparent) 100%);
      color: #fff7e2 !important;
      text-shadow: 0 1px 3px rgba(0, 0, 0, 0.94);
      font-weight: 700;
    }
    .is-mobile-mode .dyw-dqyd-tier-btn {
      min-height: 36px;
      padding: 4px 10px;
    }
    .dyw-dqyd-pending-bar {
      width: 100%;
      min-width: 0;
      max-width: 100%;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      padding: 7px 10px;
      border-radius: 8px;
      border: 1px solid color-mix(in srgb, var(--nyp-jade, #5ad2ba) 48%, transparent);
      background: linear-gradient(165deg, color-mix(in srgb, var(--nyp-jade, #5ad2ba) 15%, var(--nyp-bg2, #192c28)) 0%, color-mix(in srgb, var(--nyp-bg1, #0d1a18) 92%, transparent) 100%);
      overflow-x: hidden;
    }
    .dyw-dqyd-pending-ops {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
      max-width: 100%;
    }
    .dyw-dqyd-pending-text {
      flex: 1 1 150px;
      min-width: 0;
      font-size: 12px;
      font-weight: 600;
      color: #dffcf4;
      line-height: 1.45;
      word-break: break-word;
      overflow-wrap: anywhere;
    }
    .dyw-dqyd-btn-row {
      width: 100%;
      min-width: 0;
      max-width: 100%;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      flex-wrap: wrap;
    }

    /* MVU 实时动态态势条（与原秘戏法器穿戴独立并存） */
    .dyw-dqyd-live-strip {
      width: 100%;
      min-width: 0;
      max-width: 100%;
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding: 6px 9px;
      border-radius: 7px;
      border: 1px solid color-mix(in srgb, var(--nyp-jade, #5ad2ba) 34%, transparent);
      background: linear-gradient(165deg, color-mix(in srgb, var(--nyp-jade, #5ad2ba) 10%, var(--nyp-bg2, #192c28)) 0%, color-mix(in srgb, var(--nyp-bg1, #0d1a18) 92%, transparent) 100%);
      overflow-x: hidden;
    }
    .dyw-dqyd-live-row {
      width: 100%;
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 4px 6px;
      font-size: 12px;
      line-height: 1.45;
      color: var(--nyp-muted, #9eb5b0);
      font-variant-numeric: tabular-nums;
      word-break: break-word;
      overflow-wrap: anywhere;
    }
    .dyw-dqyd-live-row strong {
      color: var(--nyp-ivory, #eef2ec);
      font-weight: 600;
    }
    .dyw-dqyd-live-kicker {
      font-size: 12px;
      font-weight: 700;
      color: var(--nyp-jade, #5ad2ba);
    }

    /* 分批微队列实时进度条与停止按钮 */
    .dyw-dqyd-batch-bar {
      width: 100%;
      min-width: 0;
      max-width: 100%;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      padding: 7px 10px;
      border-radius: 8px;
      border: 1px solid color-mix(in srgb, var(--nyp-gold, #e6cb94) 52%, transparent);
      background: linear-gradient(165deg, color-mix(in srgb, var(--nyp-gold, #e6cb94) 16%, var(--nyp-bg2, #192c28)) 0%, color-mix(in srgb, var(--nyp-bg1, #0d1a18) 92%, transparent) 100%);
      overflow-x: hidden;
    }
    .dyw-dqyd-batch-text {
      flex: 1 1 150px;
      min-width: 0;
      font-size: 12px;
      font-weight: 700;
      color: #fff7e2;
      font-variant-numeric: tabular-nums;
      line-height: 1.45;
      word-break: break-word;
      overflow-wrap: anywhere;
    }
    .dyw-dqyd-btn.is-danger {
      border-color: rgba(235, 110, 110, 0.58);
      background: linear-gradient(165deg, rgba(168, 48, 48, 0.72) 0%, rgba(92, 24, 24, 0.88) 100%);
      color: #fff0f0 !important;
      text-shadow: 0 1px 2px rgba(0, 0, 0, 0.88);
    }
    .dyw-dqyd-btn.is-danger::before {
      opacity: 0.28;
    }
    .dyw-dqyd-btn.is-danger:hover:not(:disabled) {
      border-color: rgba(245, 130, 130, 0.85);
      background: linear-gradient(165deg, rgba(192, 56, 56, 0.84) 0%, rgba(112, 28, 28, 0.94) 100%);
    }

    /* 底部提示条 */
    .dyw-dqyd-foot-note {
      width: 100%;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      font-size: 12px;
      color: var(--nyp-muted, #9eb5b0);
      padding-top: 4px;
    }
  `,

  promptSpec: {
    role: 'system',
    triggerMode: 'when_unlocked',
    injectMode: 'protocol_merge',
    scope: 'both',
    depth: 1,
    template: [
      '【道躯玉牒 · 玄牝灵枢系统解析法则（《道渊 v5.6》紧凑元组省流规范）】',
      '你当前正在为《道渊 v5.6》维护「{{widget_title}}（{{widget_id}}）」系统玉牒。',
      '请严格遵守以下触发、省流与伦理铁律（0 废话、绝不挤占主对话字数）：',
      '1. 【点名扫描必出紧凑全卷】若下方「本轮待结算扫描指令」非空，仅输出本轮被点名女修（随AI直出按档位 1/3/6 人，额外API 每批最多 2 人）的完整 9 部位紧凑元组（`parts` 键：throat/chest/armpit/navel/clitoris/vagina/womb/limbs/anus，值为 `[开发度0-100, "<=25字简评"]`），严禁越界输出未点名角色。',
      '2. 【无点名时仅亲密变动增量输出】若本轮无点名扫描指令，**仅当本轮最新剧情实际发生了亲密接触、双修、调教、秘戏法器穿戴或孕育状态变化时**，才增量输出所涉女修的 `reports` 更新。',
      '3. 【日常剧情严格 0 输出省流】若本轮仅为日常跑图、宗门议事、炼丹战斗、清谈等无亲密变动剧情，且无点名扫描指令，**严禁输出 `daoqu-yudie` 字段（0 输出省流）**！',
      '4. 【伦理与对象红线】严禁对任何「灵宠」或男性角色输出道躯玉牒档案；尚无亲密经历者直接省略全为 0 或空的 `toys / experienceCounters / trainingLogs / unlockedPlays / cravings / servicePrefs`，绝不编造虚假经历；当目标为女修主角本人（`side: "user"`）时如实填报 `pregnancyCount` 与 `pregnancyStatus`。',
      '5. 当前宿主输出通道与精简 MVU 快照：{{widget_context}}',
      '6. 本轮待结算扫描指令：{{widget_pending}}',
      '若有点名，即使是日常剧情也必须在本轮 MysticEyeData 的 l2Widgets 下返回 daoqu-yudie.reports，键名逐字使用本批 targetKey 或 targets 中的 key。仅报告档案时可省略在场名单，切勿用空名单占位。',
      '7. 回传紧凑 JSON 规范：{{widget_schema}}',
    ].join('\n'),
    schemaHint:
      '{"reports":{"char::女修名或user::女修主角名":{"targetName":"名","side":"char","tierLevel":2,"tierTitle":"二阶·春水初融","sensitivityScore":55,"arousalCurrent":360,"erosionScore":42,"chastityMark":"完好","bodyFigure":"纤柔","equippedSummary":"无","pregnancyCount":0,"pregnancyStatus":"未孕","parts":{"throat":[45,"<=25字简评"],"chest":[50,"..."],"armpit":[20,"..."],"navel":[30,"..."],"clitoris":[55,"..."],"vagina":[48,"..."],"womb":[35,"..."],"limbs":[40,"..."],"anus":[10,"..."]},"toys":{"equipped":[],"history":[]},"experienceCounters":{},"trainingLogs":[],"unlockedPlays":[],"cravings":[],"servicePrefs":[]}}}',
    buildContext(bridge) {
      const stat = bridge?.getStatData?.() || {};
      const state = bridge?.getWidgetState?.() || {};
      const uiSettings = bridge?.getUiSettings?.() || {};
      const rawBatch = Number(uiSettings?.mainChatBatchSize ?? state?.mainChatBatchSize);
      const mainBatchSize = rawBatch === 1 || rawBatch === 6 ? rawBatch : 3;
      const outputMode = bridge?.getOutputMode?.() === 'extra-api' ? 'extra-api' : 'main-chat';
      const channelLabel =
        outputMode === 'extra-api'
          ? '⚡ 额外API（独立侧车分批自动解析 · 紧凑元组）'
          : `✦ 随AI直出（主对话正文破限随出 · 每轮最多${mainBatchSize}人 · 紧凑元组）`;
      const unwrap = (v) =>
        Array.isArray(v) && v.length === 2 && typeof v[1] === 'string' ? v[0] : v;
      const cleanStr = (v, maxLen = 48) => {
        const s = String(unwrap(v) ?? '').trim();
        if (!s || s === '未知' || s === '无') return '';
        return s.length > maxLen ? `${s.slice(0, maxLen)}…` : s;
      };
      const summarizeRecordKeys = (rawMap, limit = 6, withQty = false) => {
        const obj = unwrap(rawMap);
        if (!obj || typeof obj !== 'object') return '';
        const items = [];
        for (const [k, v] of Object.entries(obj)) {
          if (!k || k.startsWith('$') || !v || typeof v !== 'object') continue;
          const entry = unwrap(v);
          if (withQty) {
            const qty = unwrap(entry?.数量);
            items.push(qty !== undefined ? `${k}×${qty}` : k);
          } else {
            const st = cleanStr(entry?.状态, 12);
            items.push(st && st !== '正常' ? `${k}(${st})` : k);
          }
          if (items.length >= limit) break;
        }
        return items.join('、');
      };

      const hero = unwrap(stat?.主角) || {};
      const heroName = String(unwrap(hero?.姓名) || '主角').trim();
      const heroGender = String(unwrap(hero?.性别) || '未知').trim();
      const heroRealm = String(unwrap(hero?.境界) || '未知').trim();
      const reports = state?.reports && typeof state.reports === 'object' ? state.reports : {};
      const queuedList = Array.isArray(state?.queuedMainTargets) ? state.queuedMainTargets : [];
      const pendingActions = typeof bridge?.getPendingActions === 'function' ? bridge.getPendingActions() : [];
      const sidecarData = typeof bridge?.getSidecarData === 'function' ? bridge.getSidecarData() : {};
      const inSceneNames = new Set(Object.keys(sidecarData?.在场 || {}));

      const explicitTargetNames = new Set();
      const explicitKeys = new Set();
      for (const act of pendingActions) {
        if (act?.targetKey) explicitKeys.add(act.targetKey);
        if (act?.targetName) explicitTargetNames.add(String(act.targetName).trim());
        if (Array.isArray(act?.targets)) {
          for (const t of act.targets) {
            if (t?.key) explicitKeys.add(t.key);
            if (t?.name) explicitTargetNames.add(String(t.name).trim());
          }
        }
      }
      if (outputMode !== 'extra-api' && queuedList.length > 0) {
        for (const q of queuedList.slice(0, mainBatchSize)) {
          if (q?.key) explicitKeys.add(q.key);
          if (q?.name) explicitTargetNames.add(String(q.name).trim());
        }
      }

      const candidateEntries = [];
      if (isFemale(heroGender, hero, false)) {
        const tKey = `user::${heroName}`;
        const rep = reports[tKey];
        const heroParts = [
          `境界:${heroRealm}`,
          `状态:${String(unwrap(hero?.状态) || '无异常').trim()}`,
          `衣着:${cleanStr(hero?.衣着, 22) || '常服'}`,
        ];
        const appear = [cleanStr(hero?.容貌, 18), cleanStr(hero?.身形, 18)].filter(Boolean).join('/');
        if (appear) heroParts.push(`容貌:${appear}`);
        const vital = unwrap(hero?.精血);
        if (vital !== undefined) heroParts.push(`精血:${vital}`);
        heroParts.push(
          `档案:${
            rep
              ? `LV${rep.tierLevel ?? 0} 敏感${rep.sensitivityScore ?? 0} 孕${rep.pregnancyCount ?? 0}`
              : '未扫描'
          }`
        );
        candidateEntries.push({
          name: heroName, key: tKey,
          priority: explicitTargetNames.has(heroName) ? 4 : 2,
          line: `[女修主角 ${tKey}] ${heroParts.join(' | ')}`,
        });
      }

      for (const bucketKey of ['道侣', '人物']) {
        const bucket = unwrap(stat?.[bucketKey]);
        if (!bucket || typeof bucket !== 'object') continue;
        for (const [name, raw] of Object.entries(bucket)) {
          if (!name || name.startsWith('$') || !raw || typeof raw !== 'object') continue;
          const obj = unwrap(raw);
          if (!isFemale(obj?.性别, obj, bucketKey === '道侣')) continue;
          const tKey = `char::${name}`;
          const bondLabel = bucketKey === '道侣' ? '亲密' : '好感';
          const bond = bucketKey === '道侣' ? unwrap(obj?.亲密) : unwrap(obj?.好感);
          const rep = reports[tKey];
          const fields = [
            `境界:${String(unwrap(obj?.境界) || '未知').trim()}`,
            `${bondLabel}:${bond ?? '—'}`,
            `状态:${cleanStr(obj?.状态, 16) || '正常'}`,
          ];
          const appearance = cleanStr(obj?.外观 || obj?.描述, 28);
          if (appearance) fields.push(`外观:${appearance}`);
          const personality = cleanStr(obj?.性格, 18);
          if (personality) fields.push(`性格:${personality}`);
          const innerVoice = cleanStr(obj?.心声, 24);
          if (innerVoice) fields.push(`心声:${innerVoice}`);
          fields.push(`档案:${rep ? `LV${rep.tierLevel ?? 0}/敏感${rep.sensitivityScore ?? 0}` : '未扫描'}`);

          const priority = explicitTargetNames.has(name)
            ? 4
            : inSceneNames.has(name)
              ? 3
              : bucketKey === '道侣'
                ? 2
                : rep
                  ? 1
                  : 0;
          candidateEntries.push({
            name, key: tKey,
            priority,
            line: `[${bucketKey} ${tKey}] ${fields.join(' | ')}`,
          });
        }
      }

      let selectedEntries = candidateEntries;
      if (explicitKeys.size > 0) {
        selectedEntries = candidateEntries.filter(c => explicitKeys.has(c.key)).slice(0, 6);
      } else if (explicitTargetNames.size > 0) {
        const matchedExplicit = candidateEntries.filter((c) => explicitTargetNames.has(c.name));
        selectedEntries = (matchedExplicit.length > 0 ? matchedExplicit : candidateEntries).slice(0, 6);
      } else {
        selectedEntries = [...candidateEntries]
          .sort((a, b) => b.priority - a.priority)
          .slice(0, 6);
      }
      const targets = selectedEntries.map((c) => c.line);
      const omittedCount = Math.max(0, candidateEntries.length - targets.length);

      const activeBatchNames = queuedList
        .slice(0, mainBatchSize)
        .map((q) => q?.name)
        .filter(Boolean)
        .join('、');
      const queueLine =
        outputMode !== 'extra-api' && queuedList.length > 0
          ? `\n随正文队列：剩余 ${queuedList.length} 人（本轮仅解析「${activeBatchNames}」，其余顺延下轮）`
          : '';
      if (targets.length === 0) {
        return `当前通道：${channelLabel}\n主角：${heroName}（${heroGender} · ${heroRealm}）；当前在场暂无可解析女性目标。`;
      }
      const omittedNote = omittedCount > 0 ? `（已按省流策略折叠其余 ${omittedCount} 位非焦点角色）` : '';
      return `当前通道：${channelLabel}${queueLine}\n主角：${heroName}（${heroGender} · ${heroRealm}）\n焦点女性目标快照（${targets.length}/${candidateEntries.length}人${omittedNote}）：\n- ${targets.join('\n- ')}`;
    },
  },

  sidecarSpec: {
    scopedReports: true,
    buildPromptHint(bridge) {
      const pending = bridge?.getPendingActions?.() || [];
      if (!pending.length) return '';
      const last = pending[pending.length - 1];
      return `【道躯玉牒】请针对「${last?.targetName || '本批目标'}」输出精简 9 大细分部位开发度、情趣法器、调教经历与解锁玩法报告。`;
    },

    onIngestSidecar(payload, meta, bridge) {
      if (!payload || typeof payload !== 'object') return;
      const floorKey = `${meta?.chatId || 'default'}::${meta?.messageId ?? 'latest'}`;
      const stat = bridge.getStatData() || {};
      const curSnapshot = bridge.getWidgetState?.() || {};
      const pendingSnapshot = bridge.getPendingActions?.() || [];
      const uiSettings = bridge.getUiSettings?.() || {};
      const rawBatchSize = Number(uiSettings?.mainChatBatchSize ?? curSnapshot?.mainChatBatchSize);
      const mainBatchSize = rawBatchSize === 1 || rawBatchSize === 6 ? rawBatchSize : 3;
      const unwrap = (v) =>
        Array.isArray(v) && v.length === 2 && typeof v[1] === 'string' ? v[0] : v;
      const heroObj = unwrap(stat?.主角) || {};
      const heroName = String(unwrap(heroObj?.姓名) || '主角').trim();

      const CJK_VARIANT_MAP = {
        绾: '婠',
        瑤: '瑶',
        嫣: '妍',
        琉: '璃',
        昔: '汐',
        暄: '萱',
        轩: '萱',
        宛: '婉',
        微: '薇',
        熙: '曦',
        云: '芸',
        兰: '岚',
        盈: '莹',
        琦: '绮',
        媚: '魅',
      };
      const normalizeCjkVariants = (s) =>
        String(s || '').replace(/[绾瑤嫣琉昔暄轩宛微熙云兰盈琦媚]/g, (ch) => CJK_VARIANT_MAP[ch] || ch);
      const stripNameDecorations = (raw) => {
        const noPrefix = String(raw || '')
          .trim()
          .replace(/^(?:char|user)::/, '')
          .replace(/[（(【\[「『][^）)】\]」』]*[）)】\]」』]/g, '')
          .replace(/\s+/g, '');
        const segs = noPrefix.split(/[·・•\-—:：之]/).filter(Boolean);
        return {
          full: noPrefix,
          tail: segs.length > 0 ? segs[segs.length - 1] : noPrefix,
        };
      };

      // Build current on-scene eligible female roster for smart key alignment
      const eligibleRoster = [];
      for (const bucketKey of ['道侣', '人物']) {
        const bucket = unwrap(stat?.[bucketKey]);
        if (!bucket || typeof bucket !== 'object') continue;
        for (const [name, raw] of Object.entries(bucket)) {
          if (!name || name.startsWith('$') || !raw || typeof raw !== 'object') continue;
          const obj = unwrap(raw);
          if (!isFemale(obj?.性别, obj, bucketKey === '道侣')) continue;
          const stripped = stripNameDecorations(name);
          eligibleRoster.push({
            key: `char::${name}`,
            name,
            side: 'char',
            normFull: normalizeCjkVariants(stripped.full),
            normTail: normalizeCjkVariants(stripped.tail),
          });
        }
      }
      if (isFemale(heroObj?.性别, heroObj, false)) {
        const stripped = stripNameDecorations(heroName);
        eligibleRoster.push({
          key: `user::${heroName}`,
          name: heroName,
          side: 'user',
          normFull: normalizeCjkVariants(stripped.full),
          normTail: normalizeCjkVariants(stripped.tail),
        });
      }

      const looksLikeReportObj = (v) =>
        Boolean(
          v &&
            typeof v === 'object' &&
            !Array.isArray(v) &&
            (v.parts !== undefined ||
              v.sensitivityScore !== undefined ||
              v.tierLevel !== undefined ||
              v.arousalCurrent !== undefined ||
              v.chastityMark !== undefined ||
              v.bodyFigure !== undefined ||
              v.toys !== undefined ||
              v.highlights !== undefined ||
              v.experienceCounters !== undefined ||
              v.experienceCounts !== undefined ||
              v.unlockedPlays !== undefined ||
              v.trainingLogs !== undefined ||
              v.erosionScore !== undefined ||
              v.arousalMax !== undefined ||
              v.tierTitle !== undefined ||
              v.equippedSummary !== undefined ||
              v.cravings !== undefined ||
              v.servicePrefs !== undefined ||
              v.pregnancyCount !== undefined ||
              v.pregnancyStatus !== undefined)
        );

      const isJsonPatchItem = (v) =>
        Boolean(
          v &&
            typeof v === 'object' &&
            !Array.isArray(v) &&
            typeof v.op === 'string' &&
            typeof v.path === 'string' &&
            v.value !== undefined
        );

      const PATCH_SKIP_SEGMENTS = new Set([
        '',
        'l2Widgets',
        'daoqu-yudie',
        'reports',
        'report',
        'stat_data',
        '道侣',
        '人物',
        '主角',
        'parts',
        'toys',
        'experienceCounters',
        'experienceCounts',
        'trainingLogs',
        'unlockedPlays',
        'highlights',
        'sensitivityScore',
        'tierLevel',
        'tierTitle',
        'arousalCurrent',
        'arousalMax',
        'erosionScore',
      ]);

      const extractPatchPathHint = (pathStr) => {
        const rawSegs = String(pathStr || '')
          .split('/')
          .map((seg) => seg.replace(/~1/g, '/').replace(/~0/g, '~').trim())
          .filter(Boolean);
        for (let idx = rawSegs.length - 1; idx >= 0; idx -= 1) {
          const seg = rawSegs[idx];
          if (!PATCH_SKIP_SEGMENTS.has(seg) && !/^\d+$/.test(seg) && !seg.startsWith('$')) {
            return seg;
          }
        }
        return '';
      };

      const inferPendingSingleTargetKey = () => {
        for (let idx = pendingSnapshot.length - 1; idx >= 0; idx -= 1) {
          const act = pendingSnapshot[idx];
          if (act?.targetKey) return String(act.targetKey).trim();
          if (act?.kind === 'scan_single' && act?.targetName) {
            const s = act?.targetSide === 'user' || act?.side === 'user' ? 'user' : 'char';
            return `${s}::${String(act.targetName).trim()}`;
          }
          if (Array.isArray(act?.targets) && act.targets.length === 1 && act.targets[0]?.key) {
            return String(act.targets[0].key).trim();
          }
        }
        return '';
      };

      const inferFallbackTargetKey = () => {
        const pendingSingle = inferPendingSingleTargetKey();
        if (pendingSingle) return pendingSingle;
        const lastReq = curSnapshot?.lastRequestedTarget;
        if (lastReq?.key || lastReq?.targetKey) {
          return String(lastReq.key || lastReq.targetKey).trim();
        }
        if (lastReq?.name || lastReq?.targetName) {
          const s = lastReq.side === 'user' || lastReq.targetSide === 'user' ? 'user' : 'char';
          return `${s}::${String(lastReq.name || lastReq.targetName).trim()}`;
        }
        if (curSnapshot?.activeTargetKey) {
          return String(curSnapshot.activeTargetKey).trim();
        }
        if (eligibleRoster.length === 1) return eligibleRoster[0].key;
        return '';
      };

      const incomingMap = {};
      const pushIncomingRecord = (rawKey, rec) => {
        if (!rec || typeof rec !== 'object' || Array.isArray(rec)) return;
        const explicitKey = String(rawKey || rec.targetKey || rec.key || rec.targetName || rec.name || '').trim();
        const resolvedKey = explicitKey || inferFallbackTargetKey();
        if (!resolvedKey) return;
        incomingMap[resolvedKey] = rec;
      };

      const META_SKIP_KEYS = new Set([
        'reports',
        'report',
        'status',
        'updatedAt',
        'message',
        'note',
        '$meta',
        'l2Widgets',
        '在场',
        'op',
        'path',
        'from',
      ]);

      const extractIncomingRecords = (node, hintKey = '', depth = 0) => {
        if (!node || typeof node !== 'object' || depth > 6) return;
        if (Array.isArray(node)) {
          for (const item of node) {
            if (!item || typeof item !== 'object') continue;
            if (isJsonPatchItem(item)) {
              if (String(item.op || '').toLowerCase() === 'remove') continue;
              const patchHint = extractPatchPathHint(item.path) || hintKey;
              if (looksLikeReportObj(item.value)) {
                const explicit = String(
                  item.value.targetKey || item.value.targetName || patchHint || ''
                ).trim();
                pushIncomingRecord(explicit, item.value);
              } else {
                extractIncomingRecords(item.value, patchHint, depth + 1);
              }
            } else if (looksLikeReportObj(item)) {
              pushIncomingRecord(hintKey, item);
            } else {
              extractIncomingRecords(item, hintKey, depth + 1);
            }
          }
          return;
        }

        if (isJsonPatchItem(node)) {
          if (String(node.op || '').toLowerCase() === 'remove') return;
          const patchHint = extractPatchPathHint(node.path) || hintKey;
          if (looksLikeReportObj(node.value)) {
            const explicit = String(
              node.value.targetKey || node.value.targetName || patchHint || ''
            ).trim();
            pushIncomingRecord(explicit, node.value);
          } else {
            extractIncomingRecords(node.value, patchHint, depth + 1);
          }
          return;
        }

        if (Array.isArray(node.reports)) {
          extractIncomingRecords(node.reports, hintKey, depth + 1);
          return;
        }
        if (node.reports && typeof node.reports === 'object') {
          for (const [k, v] of Object.entries(node.reports)) {
            if (looksLikeReportObj(v)) {
              pushIncomingRecord(k, v);
            } else {
              extractIncomingRecords(v, k, depth + 1);
            }
          }
          return;
        }
        if (node.report && typeof node.report === 'object') {
          const k = String(
            node.targetKey ||
              node.targetName ||
              node.report.targetKey ||
              node.report.targetName ||
              hintKey ||
              ''
          ).trim();
          if (looksLikeReportObj(node.report)) {
            pushIncomingRecord(k, node.report);
          } else {
            extractIncomingRecords(node.report, k, depth + 1);
          }
          return;
        }
        if (looksLikeReportObj(node)) {
          const k = String(node.targetKey || node.targetName || hintKey || '').trim();
          pushIncomingRecord(k, node);
          return;
        }
        for (const [k, v] of Object.entries(node)) {
          if (!k || META_SKIP_KEYS.has(k) || k.startsWith('$')) continue;
          if (looksLikeReportObj(v)) {
            pushIncomingRecord(k, v);
          } else if (v && typeof v === 'object') {
            extractIncomingRecords(v, k, depth + 1);
          }
        }
      };

      extractIncomingRecords(payload, '', 0);

      const entries = Object.entries(incomingMap);
      if (entries.length === 0) return { ok: false, reason: '未收到可用的玉牒档案' };

      const GENERIC_PLACEHOLDER_NAMES = new Set([
        '',
        '未知',
        '目标',
        '女修',
        '道侣',
        '角色',
        '师姐',
        '师妹',
        '仙子',
        '圣女',
        '宫主',
        'target',
        'unknown',
        'report',
        'default',
      ]);

      const resolveCanonicalKey = (rawKey, rec, isSingleEntry) => {
        const s = String(rawKey || '').trim();
        const rawStripped = stripNameDecorations(s || rec?.targetName || '');
        const recStripped = stripNameDecorations(rec?.targetName || '');
        const candidateNames = [rawStripped.full, recStripped.full].filter(Boolean);

        // Tier 1: Exact match against current on-scene eligible female roster
        for (const cand of eligibleRoster) {
          if (s === cand.key) return cand.key;
          if (candidateNames.includes(cand.name)) return cand.key;
        }

        // Tier 2: CJK homophone/variant normalization + title/bracket stripping containment match
        const normTargets = [
          normalizeCjkVariants(rawStripped.full),
          normalizeCjkVariants(rawStripped.tail),
          normalizeCjkVariants(recStripped.full),
          normalizeCjkVariants(recStripped.tail),
        ].filter(Boolean);

        for (const cand of eligibleRoster) {
          if (
            normTargets.includes(cand.normFull) ||
            (cand.normTail && normTargets.includes(cand.normTail))
          ) {
            return cand.key;
          }
        }

        let bestContain = null;
        for (const cand of eligibleRoster) {
          if (!cand.normFull || cand.normFull.length < 2) continue;
          for (const nt of normTargets) {
            if (!nt || nt.length < 2) continue;
            if (nt.includes(cand.normFull) || cand.normFull.includes(nt)) {
              const score = Math.min(nt.length, cand.normFull.length);
              if (!bestContain || score > bestContain.score) {
                bestContain = { key: cand.key, score };
              }
            }
          }
        }
        if (bestContain) return bestContain.key;

        // Tier 3: Single-report miss fallback (pending single scan / generic placeholder / partial char overlap)
        if (isSingleEntry) {
          const pendingSingleKey = inferPendingSingleTargetKey();
          if (pendingSingleKey) return pendingSingleKey;
          const fallbackKey = inferFallbackTargetKey();
          if (fallbackKey) {
            const fbName = fallbackKey.replace(/^(?:char|user)::/, '');
            const normFb = normalizeCjkVariants(stripNameDecorations(fbName).full);
            const normRaw = normalizeCjkVariants(rawStripped.full);
            const sharesChar =
              normFb &&
              normRaw &&
              Array.from(normRaw).some((ch) => ch.length > 0 && normFb.includes(ch));
            if (
              !rawStripped.full ||
              GENERIC_PLACEHOLDER_NAMES.has(rawStripped.full.toLowerCase()) ||
              sharesChar
            ) {
              return fallbackKey;
            }
          }
        }

        if (s.startsWith('char::') || s.startsWith('user::')) return s;
        const side = rec?.side === 'user' || s === heroName ? 'user' : 'char';
        const name = String(rec?.targetName || s || heroName).trim();
        return `${side}::${name}`;
      };

      const clampPct = (n) => {
        const num = Number(n);
        if (!Number.isFinite(num)) return 0;
        return Math.max(0, Math.min(100, Math.round(num)));
      };
      const clampLv = (n, pct) => {
        const num = Number(n);
        if (Number.isFinite(num)) return Math.max(0, Math.min(5, Math.round(num)));
        if (pct >= 90) return 5;
        if (pct >= 72) return 4;
        if (pct >= 50) return 3;
        if (pct >= 28) return 2;
        if (pct >= 10) return 1;
        return 0;
      };
      const stateTagFromPct = (pct) => {
        if (pct >= 90) return '极乐';
        if (pct >= 75) return '过敏';
        if (pct >= 58) return '敏锐';
        if (pct >= 36) return '已开发';
        if (pct >= 12) return '微澜';
        return '未启';
      };
      const defaultPartsOrder = [
        { key: 'throat', label: '咽喉 / 唇舌', group: 'upper' },
        { key: 'chest', label: '酥胸 / 乳首', group: 'upper' },
        { key: 'armpit', label: '香肩 / 腋窝', group: 'upper' },
        { key: 'navel', label: '纤腰 / 肚脐', group: 'core' },
        { key: 'clitoris', label: '阴蒂 / 灵核', group: 'core' },
        { key: 'vagina', label: '蜜穴 / 前穴', group: 'core' },
        { key: 'womb', label: '子宫 / 宫口', group: 'core' },
        { key: 'limbs', label: '纤手 / 玉足', group: 'limbs' },
        { key: 'anus', label: '后庭 / 雪臀', group: 'limbs' },
      ];
      const DEFAULT_EXP_COUNTERS = {
        intimacy: { 接吻经验: 0, 爱抚经验: 0, 自渎经验: 0, 唇舌侍奉: 0, 足尖素股: 0 },
        union: {
          前穴交合: 0,
          后庭交合: 0,
          元阳内灌: 0,
          檀口吞精: 0,
          琼浆沐浴: 0,
          巅峰高潮: 0,
          连续绝顶峰值: 0,
          单次最高快感: 0,
        },
        discipline: {
          神识催眠: 0,
          合欢秘药: 0,
          人前显露: 0,
          束缚禁锢: 0,
          战败屈从: 0,
          灵触异种: 0,
        },
        pregnancy: { 怀孕次数: 0, 孕育历时: '0日' },
      };

      const normalizeExpGroup = (rawGroup) => {
        if (!rawGroup || typeof rawGroup !== 'object') return {};
        if (Array.isArray(rawGroup)) {
          const out = {};
          for (const item of rawGroup) {
            if (item && typeof item === 'object' && item.label) {
              out[String(item.label).trim()] = item.count ?? item.value ?? 0;
            }
          }
          return out;
        }
        return rawGroup;
      };

      const normalizeReport = (key, raw, prev) => {
        const side = key.startsWith('user::') ? 'user' : 'char';
        const canonicalName = key.replace(/^(?:char|user)::/, '');
        const rosterMatch = eligibleRoster.find((c) => c.key === key);
        const targetName = String(rosterMatch?.name || canonicalName || raw?.targetName || '').trim();
        const rawPartsByKey = new Map();
        if (Array.isArray(raw?.parts)) {
          for (const p of raw.parts) {
            if (p && typeof p === 'object' && p.key) {
              rawPartsByKey.set(String(p.key).trim(), p);
            }
          }
        } else if (raw?.parts && typeof raw.parts === 'object') {
          // Support compact tuple `parts: { throat: [74, "25字内评语", optionalStateTag?, optionalLevel?] }`,
          // numeric shorthand `parts: { throat: 74 }`, and standard object-map `parts: { throat: { devPercent, ... } }`
          for (const [pk, pv] of Object.entries(raw.parts)) {
            const cleanPk = String(pk || '').trim();
            if (!cleanPk) continue;
            if (Array.isArray(pv)) {
              const devNum = Number(pv[0]);
              const tupleObj = {
                key: cleanPk,
                devPercent: Number.isFinite(devNum) ? devNum : 0,
                comment: pv[1] !== undefined && pv[1] !== null ? String(pv[1]) : '',
              };
              if (pv[2] !== undefined && pv[2] !== null && String(pv[2]).trim()) {
                tupleObj.stateTag = String(pv[2]).trim();
              }
              if (pv[3] !== undefined && Number.isFinite(Number(pv[3]))) {
                tupleObj.level = Number(pv[3]);
              }
              rawPartsByKey.set(cleanPk, tupleObj);
            } else if ((typeof pv === 'number' || (typeof pv === 'string' && pv.trim())) && Number.isFinite(Number(pv))) {
              rawPartsByKey.set(cleanPk, { key: cleanPk, devPercent: Number(pv) });
            } else if (pv && typeof pv === 'object') {
              rawPartsByKey.set(cleanPk, { key: cleanPk, ...pv });
            }
          }
        }
        const prevPartsByKey = new Map();
        if (Array.isArray(prev?.parts)) {
          for (const p of prev.parts) {
            if (p && p.key) prevPartsByKey.set(String(p.key).trim(), p);
          }
        }
        const parts = defaultPartsOrder.map((metaPart) => {
          const old = prevPartsByKey.get(metaPart.key) || {};
          const src = rawPartsByKey.get(metaPart.key) || old;
          const devPercent = clampPct(src.devPercent ?? src.percent ?? 0);
          const level = clampLv(src.level, devPercent);
          return {
            key: metaPart.key,
            label: String(src.label || old.label || metaPart.label),
            group: metaPart.group,
            devPercent,
            level,
            stateTag: String(src.stateTag || (devPercent === old.devPercent && old.stateTag) || stateTagFromPct(devPercent)),
            comment: String(src.comment || src.evaluation || old.comment || '灵脉澄明，尚待进一步细察。').trim(),
          };
        });
        const avgPct = Math.round(parts.reduce((acc, p) => acc + p.devPercent, 0) / parts.length);
        const sensitivityScore = clampPct(raw?.sensitivityScore ?? prev?.sensitivityScore ?? avgPct);
        const tierLevel = clampLv(raw?.tierLevel ?? prev?.tierLevel, sensitivityScore);
        const tierNames = [
          '零阶·冰清玉洁',
          '一阶·情窦微澜',
          '二阶·春水初融',
          '三阶·熟稔承欢',
          '四阶·靡音蚀骨',
          '五阶·道躯极乐',
        ];
        const tierTitle = String(raw?.tierTitle || prev?.tierTitle || tierNames[tierLevel] || tierNames[0]);
        const equipped = Array.isArray(raw?.toys?.equipped)
          ? raw.toys.equipped
          : Array.isArray(prev?.toys?.equipped)
            ? prev.toys.equipped
            : [];
        const history = Array.isArray(raw?.toys?.history)
          ? raw.toys.history
          : Array.isArray(prev?.toys?.history)
            ? prev.toys.history
            : [];
        const highlights =
          Array.isArray(raw?.highlights) && raw.highlights.length > 0
            ? raw.highlights.slice(0, 3)
            : Array.isArray(prev?.highlights) && prev.highlights.length > 0
              ? prev.highlights.slice(0, 3)
              : [
                  { zone: 'upper', badgeTitle: `${parts[1].label}·${parts[1].stateTag}`, caption: parts[1].comment.slice(0, 28) },
                  { zone: 'core', badgeTitle: `${parts[5].label}·${parts[5].stateTag}`, caption: parts[5].comment.slice(0, 28) },
                  { zone: 'limbs', badgeTitle: `${parts[7].label}·${parts[7].stateTag}`, caption: parts[7].comment.slice(0, 28) },
                ];
        const prevExp = prev?.experienceCounters || {};
        const rawExp = raw?.experienceCounters || raw?.experienceCounts || {};
        const experienceCounters = {
          intimacy: { ...DEFAULT_EXP_COUNTERS.intimacy, ...(prevExp.intimacy || {}), ...normalizeExpGroup(rawExp.intimacy) },
          union: { ...DEFAULT_EXP_COUNTERS.union, ...(prevExp.union || {}), ...normalizeExpGroup(rawExp.union) },
          discipline: { ...DEFAULT_EXP_COUNTERS.discipline, ...(prevExp.discipline || {}), ...normalizeExpGroup(rawExp.discipline) },
          pregnancy: { ...DEFAULT_EXP_COUNTERS.pregnancy, ...(prevExp.pregnancy || {}), ...normalizeExpGroup(rawExp.pregnancy) },
        };
        const pregCountNum = Number(
          raw?.pregnancyCount ??
            rawExp?.pregnancy?.怀孕次数 ??
            prev?.pregnancyCount ?? experienceCounters.pregnancy.怀孕次数 ??
            0
        );
        const pregnancyCount = Number.isFinite(pregCountNum) ? Math.max(0, Math.round(pregCountNum)) : 0;
        const pregnancyStatus = String(
          raw?.pregnancyStatus ||
            (rawExp?.pregnancy?.孕育历时 && experienceCounters.pregnancy.孕育历时 !== '0日'
              ? experienceCounters.pregnancy.孕育历时
              : '') ||
            prev?.pregnancyStatus ||
            (pregnancyCount > 0 ? `累计孕育 ${pregnancyCount} 次` : '未孕 · 丹田澄明')
        );

        const normLogs = Array.isArray(raw?.trainingLogs)
          ? raw.trainingLogs.slice(0, 20).map((lg) => ({
              when: String(lg?.when || lg?.date || '近日'),
              title: String(lg?.title || '经历记录'),
              detail: String(lg?.detail || lg?.summary || ''),
            }))
          : prev?.trainingLogs || [];

        return {
          targetKey: key,
          targetName,
          side,
          tierLevel,
          tierTitle,
          sensitivityScore,
          arousalCurrent: Number.isFinite(Number(raw?.arousalCurrent))
            ? Math.max(0, Math.round(Number(raw.arousalCurrent)))
            : prev?.arousalCurrent ?? Math.round(sensitivityScore * 8),
          arousalMax: Number.isFinite(Number(raw?.arousalMax))
            ? Math.max(100, Math.round(Number(raw.arousalMax)))
            : prev?.arousalMax ?? 1000,
          erosionScore: clampPct(raw?.erosionScore ?? prev?.erosionScore ?? Math.round(sensitivityScore * 0.82)),
          chastityMark: String(raw?.chastityMark || prev?.chastityMark || '元阴澄明'),
          bodyFigure: String(raw?.bodyFigure || prev?.bodyFigure || '亭亭玉立 · 冰肌玉骨'),
          equippedSummary: String(
            raw?.equippedSummary ||
              (!raw?.toys?.equipped && prev?.equippedSummary) ||
              (equipped.length > 0 ? equipped.map((t) => t.name).filter(Boolean).join('、') : '未穿戴秘戏法器')
          ),
          cravings: Array.isArray(raw?.cravings) ? raw.cravings.slice(0, 6) : prev?.cravings || [],
          servicePrefs: Array.isArray(raw?.servicePrefs) ? raw.servicePrefs.slice(0, 6) : prev?.servicePrefs || [],
          pregnancyCount,
          pregnancyStatus,
          highlights,
          parts,
          toys: { equipped, history },
          experienceCounters,
          trainingLogs: normLogs,
          unlockedPlays: Array.isArray(raw?.unlockedPlays)
            ? raw.unlockedPlays.slice(0, 24)
            : prev?.unlockedPlays || [],
          updatedAt: String(raw?.updatedAt || `楼层 #${meta?.messageId ?? '实时'} 拓印`),
          isSandboxSeed: false,
        };
      };

      // 伦理净化红线名单：严禁对灵宠或非女性目标写入道躯玉牒档案
      const disallowedTargetNames = new Set();
      const petBucket = unwrap(stat?.灵宠);
      if (petBucket && typeof petBucket === 'object') {
        for (const pk of Object.keys(petBucket)) {
          if (pk && !pk.startsWith('$')) disallowedTargetNames.add(pk.trim());
        }
      }
      for (const bKey of ['人物', '道侣']) {
        const bObj = unwrap(stat?.[bKey]);
        if (!bObj || typeof bObj !== 'object') continue;
        for (const [k, raw] of Object.entries(bObj)) {
          if (!k || k.startsWith('$') || !raw || typeof raw !== 'object') continue;
          const o = unwrap(raw);
          if (!isFemale(o?.性别, o, bKey === '道侣')) {
            disallowedTargetNames.add(k.trim());
          }
        }
      }
      const isHeroFemale = isFemale(heroObj?.性别, heroObj, false);

      const updatedNames = [];
      const updatedKeys = new Set();
      let nextBatchQueuedTargets = [];
      let remainingQueueLength = 0;
      const isSingleEntry = entries.length === 1;

      bridge.setWidgetState((prev) => {
        const cur = prev && typeof prev === 'object' ? prev : {};
        const prevReports = cur.reports && typeof cur.reports === 'object' ? { ...cur.reports } : {};
        const prevSnapshots =
          cur.floorSnapshots && typeof cur.floorSnapshots === 'object' ? { ...cur.floorSnapshots } : {};

        // 仅在首次写入该楼层时记录回滚前快照，保证 onRollbackFloor 幂等退回
        if (!prevSnapshots[floorKey]) {
          prevSnapshots[floorKey] = {
            reports: JSON.parse(JSON.stringify(prevReports)),
            savedAt: Date.now(),
          };
          const snapKeys = Object.keys(prevSnapshots);
          if (snapKeys.length > 16) {
            delete prevSnapshots[snapKeys[0]];
          }
        }

        const nextReports = { ...prevReports };
        const nextCleared = cur.clearedKeys && typeof cur.clearedKeys === 'object' ? { ...cur.clearedKeys } : {};
        for (const [rawKey, rawRec] of entries) {
          const canonicalKey = resolveCanonicalKey(rawKey, rawRec, isSingleEntry);
          const strippedTarget = canonicalKey.replace(/^(?:char|user)::/, '').trim();
          if (canonicalKey.startsWith('user::') && !isHeroFemale) continue;
          if (!strippedTarget || disallowedTargetNames.has(strippedTarget)) continue;
          nextReports[canonicalKey] = normalizeReport(canonicalKey, rawRec, prevReports[canonicalKey]);
          delete nextCleared[canonicalKey];
          updatedKeys.add(canonicalKey);
          updatedNames.push(nextReports[canonicalKey].targetName);
        }
        if (updatedNames.length === 0) {
          return { ...cur, scanning: false };
        }

        const prevQueue = Array.isArray(cur.queuedMainTargets) ? cur.queuedMainTargets : [];
        const remainingQueue = prevQueue.filter((q) => q && q.key && !updatedKeys.has(q.key));
        remainingQueueLength = remainingQueue.length;
        if (remainingQueue.length > 0) {
          nextBatchQueuedTargets = remainingQueue.slice(0, mainBatchSize);
        }
        const nextHead = nextBatchQueuedTargets[0] || null;

        const syncStamp = Date.now();
        return {
          ...cur,
          reports: nextReports,
          clearedKeys: nextCleared,
          floorSnapshots: prevSnapshots,
          queuedMainTargets: remainingQueue,
          lastRequestedTarget: nextHead
            ? {
                key: nextHead.key,
                name: nextHead.name,
                side: nextHead.side || 'char',
              }
            : cur.lastRequestedTarget,
          scanning: false,
          pfSyncStamp: syncStamp,
          lastScanStatus: `已更新 ${updatedNames.join('、')} 的道躯玉牒档案`,
        };
      });

      if (updatedNames.length === 0) return { ok: false, reason: '报告目标不匹配' };
      const livePf = resolveParallelFloorState(meta, bridge, null);
      if (livePf || bridge?.isBranchIsolatedMode?.()) {
        const afterState = bridge.getWidgetState?.() || {};
        const pfSnap = buildAuthorizedPfSnapshot(afterState, stat, bridge, afterState?.pfSyncStamp || Date.now());
        void syncWidgetStateToParallelFloor(livePf, pfSnap, bridge);
      }
      bridge.notify('success', `道躯玉牒已拓印更新：${updatedNames.join('、')}`);

      // 若随正文队列仍有剩余角色，按当前每轮人数档位 (1/3/6) 自动递补下一批进待办缓冲区
      if (nextBatchQueuedTargets.length > 0) {
        try {
          const first = nextBatchQueuedTargets[0];
          const focusNote = first?.focusNote || '';
          const focusSuffix = focusNote ? ` · 侧重：${focusNote}` : '';
          const nextPayload =
            nextBatchQueuedTargets.length === 1
              ? {
                  kind: 'scan_single',
                  text: `扫描解析「${first.name}」道躯全维度报告（紧凑元组）${focusSuffix}`,
                  targetKey: first.key,
                  targetName: first.name,
                  targetSide: first.side || 'char',
                  focusNote,
                }
              : {
                  kind: 'scan_batch',
                  text: `本轮随正文解析 ${nextBatchQueuedTargets.length} 人（${nextBatchQueuedTargets
                    .map((t) => t.name)
                    .join('、')}；每轮档位 ${mainBatchSize} 人，队列余 ${remainingQueueLength} 人，紧凑元组）${focusSuffix}`,
                  targetName: nextBatchQueuedTargets.map((t) => t.name).join('、'),
                  targets: nextBatchQueuedTargets.map((t) => ({
                    key: t.key,
                    name: t.name,
                    side: t.side || 'char',
                  })),
                  maxTargets: mainBatchSize,
                  focusNote,
                };
          void bridge.enqueueAction?.(nextPayload, { immediate: false })?.then(result => {
            if (!result?.ok) bridge.notify?.('warning','本批已更新，下批未能入队。');
          }).catch(err => bridge.notify?.('warning','下批入队失败：' + err.message));
          return { ok:true, updatedKeys:[...updatedKeys] };
        } catch (err) {
          console.warn('[daoqu-yudie] Failed to stage next main-chat queue batch:', err);
        }
      }
      return { ok: true, updatedKeys: [...updatedKeys] };
    },

    onRollbackFloor(meta, bridge) {
      // A host-first rollback may already have restored this floor before
      // the widget was loaded. Never write over it or a newer save format.
      const existing = bridge.getWidgetState?.();
      if (existing && (!Object.keys(existing.floorSnapshots || {}).length ||
          (existing.v2?.version != null && existing.v2.version !== 2) || existing.v2?.rollbackReadonly)) return;
      const targetChatId = String(meta?.chatId || 'default');
      const rawMsgId = meta?.messageId;
      const targetFloorNum =
        rawMsgId !== undefined && rawMsgId !== null && rawMsgId !== '' ? Number(rawMsgId) : NaN;
      const hasNumericFloor = Number.isFinite(targetFloorNum);
      const exactKey = `${targetChatId}::${rawMsgId ?? 'latest'}`;
      let rolledBack = false;
      let restoredCount = 0;

      bridge.setWidgetState((prev) => {
        const cur = prev && typeof prev === 'object' ? prev : {};
        const snaps =
          cur.floorSnapshots && typeof cur.floorSnapshots === 'object' ? { ...cur.floorSnapshots } : {};

        if (hasNumericFloor) {
          const matching = [];
          for (const [snapKey, snapVal] of Object.entries(snaps)) {
            if (!snapVal || typeof snapVal !== 'object' || snapVal.rolledBack) continue;
            const sepIdx = snapKey.lastIndexOf('::');
            const snapChatId = sepIdx >= 0 ? snapKey.slice(0, sepIdx) : 'default';
            const snapFloorRaw = sepIdx >= 0 ? snapKey.slice(sepIdx + 2) : snapKey;
            if (snapChatId !== targetChatId) continue;
            const snapFloorNum = Number(snapFloorRaw);
            if (Number.isFinite(snapFloorNum) && snapFloorNum >= targetFloorNum) {
              matching.push({ key: snapKey, floorNum: snapFloorNum, snap: snapVal });
            }
          }
          if (matching.length === 0) {
            return { ...cur, scanning: false };
          }
          matching.sort((a, b) => a.floorNum - b.floorNum);
          const earliest = matching[0];
          const restoredReports =
            earliest.snap.reports && typeof earliest.snap.reports === 'object'
              ? JSON.parse(JSON.stringify(earliest.snap.reports))
              : {};
          for (const item of matching) {
            delete snaps[item.key];
          }
          rolledBack = true;
          restoredCount = matching.length;
          return {
            ...cur,
            reports: restoredReports,
            floorSnapshots: snaps,
            scanning: false,
            lastScanStatus: `已随楼层 #${targetFloorNum} 级联回滚 ${matching.length} 层道躯玉牒快照`,
          };
        }

        const snap = snaps[exactKey];
        if (!snap || snap.rolledBack) {
          return { ...cur, scanning: false };
        }
        rolledBack = true;
        restoredCount = 1;
        const restoredReports =
          snap.reports && typeof snap.reports === 'object'
            ? JSON.parse(JSON.stringify(snap.reports))
            : {};
        delete snaps[exactKey];
        return {
          ...cur,
          reports: restoredReports,
          floorSnapshots: snaps,
          scanning: false,
          lastScanStatus: `已随楼层 #${rawMsgId ?? ''} 回滚恢复道躯玉牒快照`,
        };
      });
      if (rolledBack) {
        bridge.notify(
          'info',
          restoredCount > 1
            ? `道躯玉牒已级联回滚至楼层 #${rawMsgId ?? ''} 之前状态（清理 ${restoredCount} 层快照）`
            : `道躯玉牒已无损回滚至楼层 #${rawMsgId ?? ''} 之前状态`
        );
      }
    },
  },

  getBadge(bridge, meta) {
    try {
      const stat = bridge?.getStatData?.() || {};
      const pf = resolveParallelFloorState(meta, bridge, null);
      const state = hydrateStateWithParallelFloor(bridge?.getWidgetState?.() || {}, pf, stat, bridge);
      const reports = state?.reports && typeof state.reports === 'object' ? state.reports : {};
      const side = String(meta?.side || bridge?.side || '').trim();
      const charName = String(
        meta?.charName || meta?.targetCharName || bridge?.targetCharName || ''
      ).trim();

      if (side === 'char') {
        if (!charName) return null;
        const rep = reports[`char::${charName}`];
        if (rep && Number.isFinite(Number(rep.sensitivityScore))) {
          return `${rep.sensitivityScore}`;
        }
        return null;
      }

      if (side === 'user') {
        const unwrap = (v) =>
          Array.isArray(v) && v.length === 2 && typeof v[1] === 'string' ? v[0] : v;
        const heroName = String(unwrap(stat?.主角?.姓名) || '主角').trim();
        const rep = reports[`user::${heroName}`];
        if (rep && Number.isFinite(Number(rep.sensitivityScore))) {
          return `${rep.sensitivityScore}`;
        }
        return null;
      }

      const count = Object.keys(reports).length;
      return count > 0 ? count : null;
    } catch (err) {
      console.warn('[daoqu-yudie] getBadge error:', err);
      return null;
    }
  },

  mount(rootEl, bridge, ctx) {
    const unwrap = (v) =>
      Array.isArray(v) && v.length === 2 && typeof v[1] === 'string' ? v[0] : v;
    const esc = (s) =>
      String(s ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    let cachedParentHostProbe = { checked: false, host: null };
    const getSillyTavernHostSafe = () => {
      if (typeof globalThis === 'undefined') return null;
      if (globalThis?.SillyTavern?.getContext) {
        return globalThis.SillyTavern;
      }
      if (cachedParentHostProbe.checked) {
        return cachedParentHostProbe.host;
      }
      cachedParentHostProbe.checked = true;
      try {
        const parentHost = globalThis?.parent?.SillyTavern;
        if (parentHost && typeof parentHost.getContext === 'function') {
          cachedParentHostProbe.host = parentHost;
          return parentHost;
        }
      } catch (err) {
        if (err?.name !== 'SecurityError') {
          console.warn('[daoqu-yudie] parent host probe fallback:', err);
        }
        cachedParentHostProbe.host = null;
        return null;
      }
      cachedParentHostProbe.host = null;
      return null;
    };

    const isRealSillyTavernHost = () => {
      try {
        return Boolean(getSillyTavernHostSafe());
      } catch (err) {
        if (err?.name !== 'SecurityError') {
          console.warn('[daoqu-yudie] host detection fallback:', err);
        }
        return false;
      }
    };

    // 仅给工坊沙盒预设角色提供演示档案；真实 SillyTavern 宿主环境（含同源 iframe）一律短路返回 null，实机新角色严格留空待扫
    const buildSandboxDemoReport = (target) => {
      if (isRealSillyTavernHost()) return null;
      if (!target) return null;
      const isSandboxPreset =
        (target.side === 'char' &&
          target.name === '白薇' &&
          String(target.bgOrRole || '').includes('太虚剑宗')) ||
        (target.side === 'char' &&
          target.name === '瑶汐' &&
          String(target.bgOrRole || '').includes('蓬莱')) ||
        (target.side === 'char' &&
          target.name === '苏清雪' &&
          String(target.bgOrRole || '').includes('剑宗圣女')) ||
        (target.side === 'user' &&
          target.name === '沈清川' &&
          String(target.bgOrRole || '').includes('太虚剑宗'));
      if (!isSandboxPreset) return null;

      if (target.name === '白薇') {
        return {
          targetKey: target.key,
          targetName: '白薇',
          side: 'char',
          tierLevel: 3,
          tierTitle: '三阶·熟稔承欢',
          sensitivityScore: 84,
          arousalCurrent: 680,
          arousalMax: 1000,
          erosionScore: 76,
          chastityMark: '心印契合 · 唯系师弟',
          bodyFigure: '168cm · 凝脂素腰 · 柔韧丰盈',
          equippedSummary: '寒玉温灵珠（贴身蕴养）',
          cravings: ['耳畔低唤道号', '双修灵息交融', '轻抚锁骨与腰窝'],
          servicePrefs: ['温润唇舌轻侍', '十指缠绵引导'],
          pregnancyCount: 0,
          pregnancyStatus: '未孕',
          highlights: [
            {
              zone: 'upper',
              badgeTitle: '凝脂双峰·粉晕微澜',
              caption: '肤白胜雪，轻揉乳尖即生酥麻颤意，主动贴近承接灵息。',
            },
            {
              zone: 'core',
              badgeTitle: '素心幽谷·春水初盈',
              caption: '经双修温养已极敏锐，触及灵核便泛起细密温热秘露。',
            },
            {
              zone: 'limbs',
              badgeTitle: '纤手玉足·温婉依恋',
              caption: '十指素净灵巧，足弓受抚时会克制蜷起却不肯抽离。',
            },
          ],
          parts: [
            { key: 'throat', label: '咽喉 / 唇舌', group: 'upper', devPercent: 74, level: 3, stateTag: '已开发', comment: '唇舌温软湿润，极依恋熟悉气息，深吻时气息凌乱仍乖顺回应。' },
            { key: 'chest', label: '酥胸 / 乳首', group: 'upper', devPercent: 86, level: 4, stateTag: '过敏', comment: '曲线温润饱满，乳首呈淡樱色，轻捻把玩时脊背微弓、低吟难抑。' },
            { key: 'armpit', label: '香肩 / 腋窝', group: 'upper', devPercent: 48, level: 2, stateTag: '已开发', comment: '肌肤莹洁细腻，被轻吻肩颈与腋侧时会泛起羞怯绯红与细颤。' },
            { key: 'navel', label: '纤腰 / 肚脐', group: 'core', devPercent: 56, level: 3, stateTag: '已开发', comment: '腰肢软韧纤细，指腹划过小腹与脐眼时灵力微微散乱。' },
            { key: 'clitoris', label: '阴蒂 / 灵核', group: 'core', devPercent: 88, level: 4, stateTag: '过敏', comment: '灵核娇嫩敏锐，隔衣微震即可令春水渗出、双腿发软。' },
            { key: 'vagina', label: '蜜穴 / 前穴', group: 'core', devPercent: 84, level: 4, stateTag: '过敏', comment: '幽谷紧致温热，已铭记道侣脉动节奏，极易在双修中攀至余韵。' },
            { key: 'womb', label: '子宫 / 宫口', group: 'core', devPercent: 68, level: 3, stateTag: '敏锐', comment: '常受精纯元阳温养，宫口微软，承接满灌时生出深沉安心感。' },
            { key: 'limbs', label: '纤手 / 玉足', group: 'limbs', devPercent: 62, level: 3, stateTag: '敏锐', comment: '素手擅丹道亦精轻抚侍奉，足踝纤巧，被握于掌心时微红轻颤。' },
            { key: 'anus', label: '后庭 / 雪臀', group: 'limbs', devPercent: 26, level: 1, stateTag: '微澜', comment: '雪臀圆润弹性颇佳，后庭尚属初启阶段，仅允许轻柔安抚试探。' },
          ],
          toys: {
            equipped: [
              { name: '寒玉温灵珠', part: '蜜穴 / 灵核', effect: '低频温养 · 静息聚灵', reaction: '静坐烹茶时暗自生暖，眸底波光流转却端持不露。' },
            ],
            history: [
              { name: '素丝捆仙绫', part: '双腕 / 腰际', uses: 3, note: '柔丝微缚而不伤肌肤，略添羞赧顺从感。' },
              { name: '青莲玉势', part: '前穴温养', uses: 5, note: '闭关思念期间用于疏导双修余韵，适应度极佳。' },
            ],
          },
          experienceCounters: {
            intimacy: { 接吻经验: 46, 爱抚经验: 62, 自渎经验: 8, 唇舌侍奉: 19, 足尖素股: 7 },
            union: { 前穴交合: 24, 后庭交合: 1, 元阳内灌: 18, 檀口吞精: 11, 琼浆沐浴: 5, 巅峰高潮: 39, 连续绝顶峰值: 3, 单次最高快感: 1240 },
            discipline: { 神识催眠: 0, 合欢秘药: 2, 人前显露: 3, 束缚禁锢: 3, 战败屈从: 0, 灵触异种: 0 },
            pregnancy: { 怀孕次数: 0, 孕育历时: '0日' },
          },
          trainingLogs: [
            { when: '玄天历 372年 · 寒露', title: '丹房夜话 · 温灵珠初佩', detail: '于静室烹茶对坐间应允佩戴寒玉温灵珠，以灵识微调频率，初尝端庄表象下的隐秘暗潮。' },
            { when: '玄天历 372年 · 白露', title: '太虚静室 · 双修灵脉共鸣', detail: '素心凝露诀与太上引气诀周天互融，胸腹与灵核敏感度显著跃升。' },
          ],
          unlockedPlays: [
            { name: '雅阁端坐暗藏玉珠', stage: '沉迷', desc: '外示温婉端庄，暗中承受低频温震，越是克制越易动情。' },
            { name: '双修周天灵息共鸣', stage: '主动索求', desc: '主动引动本命灵力交缠，双倍放大身魂快感与道心契合。' },
            { name: '素丝轻缚腕间侍奉', stage: '顺从', desc: '轻微束缚带来毫无保留的托付感，呼息柔糯顺从。' },
          ],
          updatedAt: '沙盒预设演示卷（实机新角色默认留空）',
          isSandboxSeed: true,
        };
      }

      if (target.name === '瑶汐') {
        return {
          targetKey: target.key,
          targetName: '瑶汐',
          side: 'char',
          tierLevel: 3,
          tierTitle: '三阶·潮音缠绵',
          sensitivityScore: 79,
          arousalCurrent: 610,
          arousalMax: 1000,
          erosionScore: 68,
          chastityMark: '沧海明珠 · 娇俏独占',
          bodyFigure: '164cm · 鲛绡纤腰 · 娇巧玲珑',
          equippedSummary: '潮汐鸣玉铃（脚踝）',
          cravings: ['故意逗弄挑衅', '腰间轻掐', '玉足把玩'],
          servicePrefs: ['足尖撩拨', '耳语缠吻'],
          pregnancyCount: 0,
          pregnancyStatus: '未孕',
          highlights: [
            { zone: 'upper', badgeTitle: '鲛绡锁骨·娇嗔敏锐', caption: '笑意盈盈却怕痒，轻舔耳垂与锁骨便立刻软成一团。' },
            { zone: 'core', badgeTitle: '潮音灵谷·暗涌频生', caption: '潮汐功法令体液充沛温滑，一旦动情便难以自持。' },
            { zone: 'limbs', badgeTitle: '明珠玉足·灵巧撩人', caption: '极擅以足尖轻点试探，反被握紧脚踝时羞得眼尾泛红。' },
          ],
          parts: [
            { key: 'throat', label: '咽喉 / 唇舌', group: 'upper', devPercent: 68, level: 3, stateTag: '敏锐', comment: '口齿伶俐，激吻时却很快气息紊乱，喉间溢出细碎娇哼。' },
            { key: 'chest', label: '酥胸 / 乳首', group: 'upper', devPercent: 72, level: 3, stateTag: '已开发', comment: '娇挺匀称，轻纱拂过即可挺立，嘴上拌嘴身体却愈发诚实。' },
            { key: 'armpit', label: '香肩 / 腋窝', group: 'upper', devPercent: 54, level: 2, stateTag: '已开发', comment: '极为怕痒敏感，被贴近轻嗅便笑闹求饶，浑身发软。' },
            { key: 'navel', label: '纤腰 / 肚脐', group: 'core', devPercent: 66, level: 3, stateTag: '敏锐', comment: '纤腰盈盈一握，脐下灵纹在动情时泛出淡淡海蓝微光。' },
            { key: 'clitoris', label: '阴蒂 / 灵核', group: 'core', devPercent: 82, level: 4, stateTag: '过敏', comment: '敏感度颇高，稍加挑逗便春潮暗涌，双眸水光潋滟。' },
            { key: 'vagina', label: '蜜穴 / 前穴', group: 'core', devPercent: 78, level: 4, stateTag: '过敏', comment: '紧致湿润且富有韵律，如潮汐起伏般紧紧裹吸。' },
            { key: 'womb', label: '子宫 / 宫口', group: 'core', devPercent: 58, level: 3, stateTag: '敏锐', comment: '灵韵充盈，承受冲击时小腹轻颤，贪恋温热余韵。' },
            { key: 'limbs', label: '纤手 / 玉足', group: 'limbs', devPercent: 85, level: 4, stateTag: '过敏', comment: '玉足莹白如贝，足心与脚趾敏感异常，把玩时极易触发羞耻战栗。' },
            { key: 'anus', label: '后庭 / 雪臀', group: 'limbs', devPercent: 34, level: 2, stateTag: '微澜', comment: '轻拍雪臀会娇嗔回瞪，却暗自享受酥麻微痛。' },
          ],
          toys: {
            equipped: [{ name: '潮汐鸣玉铃', part: '双踝', effect: '步履清音 · 灵力牵引', reaction: '每步微响皆提醒彼此约定，增幅足部与腰腹感知。' }],
            history: [{ name: '幻海鲛绡眼罩', part: '双眸', uses: 4, note: '遮蔽视觉后听觉与触觉倍增，娇喘声格外清甜。' }],
          },
          experienceCounters: {
            intimacy: { 接吻经验: 38, 爱抚经验: 51, 自渎经验: 6, 唇舌侍奉: 14, 足尖素股: 21 },
            union: { 前穴交合: 19, 后庭交合: 2, 元阳内灌: 14, 檀口吞精: 8, 琼浆沐浴: 4, 巅峰高潮: 31, 连续绝顶峰值: 3, 单次最高快感: 1080 },
            discipline: { 神识催眠: 1, 合欢秘药: 1, 人前显露: 5, 束缚禁锢: 2, 战败屈从: 0, 灵触异种: 0 },
            pregnancy: { 怀孕次数: 0, 孕育历时: '0日' },
          },
          trainingLogs: [
            { when: '玄天历 372年 · 霜降', title: '蓬莱水榭 · 鸣玉铃之约', detail: '于水榭输掉灵棋赌约，甘愿系上潮汐鸣玉铃，任由掌心细细摩挲足弓。' },
          ],
          unlockedPlays: [
            { name: '明珠玉足轻撩侍奉', stage: '主动索求', desc: '以娇巧玉足试探嬉闹，反客为主亦享受被牢牢掌控。' },
            { name: '鲛绡遮目听音辨触', stage: '沉迷', desc: '视觉受限下敏感度倍增，轻触腰窝即轻颤求饶。' },
          ],
          updatedAt: '沙盒预设演示卷（实机新角色默认留空）',
          isSandboxSeed: true,
        };
      }

      if (target.name === '苏清雪') {
        return {
          targetKey: target.key,
          targetName: '苏清雪',
          side: 'char',
          tierLevel: 1,
          tierTitle: '一阶·霜雪初融',
          sensitivityScore: 28,
          arousalCurrent: 160,
          arousalMax: 1000,
          erosionScore: 18,
          chastityMark: '元阴完好 · 霜雪剑心',
          bodyFigure: '171cm · 清冷修长 · 剑骨玉肌',
          equippedSummary: '未穿戴秘戏法器',
          cravings: ['剑意切磋后的默契靠近'],
          servicePrefs: ['尚在戒备与试探之中'],
          pregnancyCount: 0,
          pregnancyStatus: '未孕',
          highlights: [
            { zone: 'upper', badgeTitle: '冰肌玉骨·清冷未染', caption: '霜华剑意护体，耳尖受近身气息撩拨时偶现极浅淡红。' },
            { zone: 'core', badgeTitle: '冰心玉壶·元阴完固', caption: '从未受人触碰，灵脉纯净敏锐，防御戒备极强。' },
            { zone: 'limbs', badgeTitle: '执剑素手·修长微凉', caption: '常年握剑微带薄茧，指尖相触时本能收紧却未立刻躲开。' },
          ],
          parts: [
            { key: 'throat', label: '咽喉 / 唇舌', group: 'upper', devPercent: 16, level: 1, stateTag: '微澜', comment: '言辞清冷克制，尚未历经深吻，仅在贴近耳语时呼吸微滞。' },
            { key: 'chest', label: '酥胸 / 乳首', group: 'upper', devPercent: 14, level: 1, stateTag: '微澜', comment: '雪色剑袍严密遮掩，灵气护持下未曾示人，潜在敏感度颇高。' },
            { key: 'armpit', label: '香肩 / 腋窝', group: 'upper', devPercent: 10, level: 0, stateTag: '未启', comment: '冰清玉洁，毫无开发痕迹。' },
            { key: 'navel', label: '纤腰 / 肚脐', group: 'core', devPercent: 18, level: 1, stateTag: '微澜', comment: '习剑锻造出极佳腰腹线条，被虚扶腰际时剑意骤紧。' },
            { key: 'clitoris', label: '阴蒂 / 灵核', group: 'core', devPercent: 12, level: 1, stateTag: '微澜', comment: '纯阴剑体天生敏锐，然从未开启，尚如未化初雪。' },
            { key: 'vagina', label: '蜜穴 / 前穴', group: 'core', devPercent: 5, level: 0, stateTag: '未启', comment: '元阴完好无损，守身如玉。' },
            { key: 'womb', label: '子宫 / 宫口', group: 'core', devPercent: 4, level: 0, stateTag: '未启', comment: '纯净澄明，蕴藏浓郁先天剑元。' },
            { key: 'limbs', label: '纤手 / 玉足', group: 'limbs', devPercent: 24, level: 1, stateTag: '微澜', comment: '曾于疗伤时被握住腕脉，事后耳根泛红久久未褪。' },
            { key: 'anus', label: '后庭 / 雪臀', group: 'limbs', devPercent: 4, level: 0, stateTag: '未启', comment: '完全未启，不可轻犯。' },
          ],
          toys: { equipped: [], history: [] },
          experienceCounters: {
            intimacy: { 接吻经验: 0, 爱抚经验: 2, 自渎经验: 0, 唇舌侍奉: 0, 足尖素股: 0 },
            union: { 前穴交合: 0, 后庭交合: 0, 元阳内灌: 0, 檀口吞精: 0, 琼浆沐浴: 0, 巅峰高潮: 0, 连续绝顶峰值: 0, 单次最高快感: 95 },
            discipline: { 神识催眠: 0, 合欢秘药: 0, 人前显露: 0, 束缚禁锢: 0, 战败屈从: 0, 灵触异种: 0 },
            pregnancy: { 怀孕次数: 0, 孕育历时: '0日' },
          },
          trainingLogs: [
            { when: '玄天历 372年 · 寒露', title: '论剑亭 · 腕脉渡灵', detail: '剑气反噬时短暂借脉疏导，虽神色如霜，心防已裂开一线微隙。' },
          ],
          unlockedPlays: [
            { name: '渡灵疗伤 · 执腕相触', stage: '初尝', desc: '仅允许以正道疗伤或论剑为名的克制触碰。' },
          ],
          updatedAt: '沙盒预设演示卷（实机新角色默认留空）',
          isSandboxSeed: true,
        };
      }

      // 女修主角（沙盒切为女性时演示右栏 User 端玉牒 + 怀孕次数指标）
      return {
        targetKey: target.key,
        targetName: target.name,
        side: 'user',
        tierLevel: 2,
        tierTitle: '二阶·道心自察',
        sensitivityScore: 54,
        arousalCurrent: 340,
        arousalMax: 1000,
        erosionScore: 32,
        chastityMark: '青莲剑骨 · 自察灵脉',
        bodyFigure: '修长匀停 · 剑骨生香',
        equippedSummary: '未穿戴秘戏法器',
        cravings: ['道侣双修温养', '灵脉共鸣淬体'],
        servicePrefs: ['内视调息', '清雅双修'],
        pregnancyCount: 1,
        pregnancyStatus: '历孕 1 次 · 当前未孕（道基圆融）',
        highlights: [
          { zone: 'upper', badgeTitle: '玉颈灵枢·剑息流转', caption: '吐纳行气间锁骨微暖，对亲近道侣的吐息极为敏锐。' },
          { zone: 'core', badgeTitle: '丹田玄牝·春潮蓄势', caption: '青莲剑元与阴柔灵气交融，孕育印记令道躯感知更显细腻。' },
          { zone: 'limbs', badgeTitle: '剑指莲足·灵巧柔韧', caption: '经流云步淬炼，足踝柔韧纤细，经脉传导敏锐。' },
        ],
        parts: [
          { key: 'throat', label: '咽喉 / 唇舌', group: 'upper', devPercent: 48, level: 2, stateTag: '已开发', comment: '气息清冽温润，动情时呼吸微促，喉间轻颤。' },
          { key: 'chest', label: '酥胸 / 乳首', group: 'upper', devPercent: 58, level: 3, stateTag: '敏锐', comment: '因曾历孕育滋养，酥峰更为敏感柔润，轻触即生温热酥意。' },
          { key: 'armpit', label: '香肩 / 腋窝', group: 'upper', devPercent: 32, level: 2, stateTag: '微澜', comment: '肌肤莹润，偶受轻抚会起细微战栗。' },
          { key: 'navel', label: '纤腰 / 肚脐', group: 'core', devPercent: 52, level: 2, stateTag: '已开发', comment: '丹田气海所在，小腹温热敏感，对灵力灌注反应强烈。' },
          { key: 'clitoris', label: '阴蒂 / 灵核', group: 'core', devPercent: 64, level: 3, stateTag: '敏锐', comment: '灵脉汇聚之枢，微受灵息刺激便春水微生。' },
          { key: 'vagina', label: '蜜穴 / 前穴', group: 'core', devPercent: 62, level: 3, stateTag: '敏锐', comment: '温润紧致，经双修调和后气血通畅、回馈迅捷。' },
          { key: 'womb', label: '子宫 / 宫口', group: 'core', devPercent: 66, level: 3, stateTag: '敏锐', comment: '曾孕育灵胎一次，宫壁灵韵丰沛，对精纯灵气颇为眷恋。' },
          { key: 'limbs', label: '纤手 / 玉足', group: 'limbs', devPercent: 44, level: 2, stateTag: '已开发', comment: '指节修长、足弓清秀，触觉反馈敏锐。' },
          { key: 'anus', label: '后庭 / 雪臀', group: 'limbs', devPercent: 18, level: 1, stateTag: '微澜', comment: '初通微澜，尚以护持本源为主。' },
        ],
        toys: {
          equipped: [],
          history: [{ name: '温玉聚灵佩', part: '丹田 / 脐下', uses: 6, note: '平日静坐温养玄牝经脉所用。' }],
        },
        experienceCounters: {
          intimacy: { 接吻经验: 22, 爱抚经验: 30, 自渎经验: 5, 唇舌侍奉: 8, 足尖素股: 4 },
          union: { 前穴交合: 14, 后庭交合: 0, 元阳内灌: 10, 檀口吞精: 4, 琼浆沐浴: 2, 巅峰高潮: 19, 连续绝顶峰值: 2, 单次最高快感: 890 },
          discipline: { 神识催眠: 0, 合欢秘药: 1, 人前显露: 1, 束缚禁锢: 1, 战败屈从: 0, 灵触异种: 0 },
          pregnancy: { 怀孕次数: 1, 孕育历时: '十月圆满' },
        },
        trainingLogs: [
          { when: '玄天历 371年 · 冬至', title: '道躯自察 · 灵胎孕育纪要', detail: '历经一次完整孕育蜕变，玄牝经脉与丹田感知全面苏醒。' },
        ],
        unlockedPlays: [
          { name: '玄牝内视 · 自察灵脉', stage: '顺从', desc: '可随时以内视神念审视自身九大部位灵敏度与孕育印记。' },
        ],
        updatedAt: '沙盒女修主角演示卷（实机默认随剧情拓印）',
        isSandboxSeed: true,
      };
    };

    const collectEligibleTargets = (statData) => {
      const list = [];
      const cleanLive = (v, maxLen = 40) => {
        const s = String(unwrap(v) ?? '').trim();
        if (!s || s === '未知' || s === '无') return '';
        return s.length > maxLen ? `${s.slice(0, maxLen)}…` : s;
      };
      const summarizeMap = (rawMap, limit = 4, withQty = false) => {
        const obj = unwrap(rawMap);
        if (!obj || typeof obj !== 'object') return '';
        const arr = [];
        for (const [k, v] of Object.entries(obj)) {
          if (!k || k.startsWith('$') || !v || typeof v !== 'object') continue;
          const entry = unwrap(v);
          if (withQty) {
            const q = unwrap(entry?.数量);
            arr.push(q !== undefined ? `${k}×${q}` : k);
          } else {
            arr.push(k);
          }
          if (arr.length >= limit) break;
        }
        return arr.join('、');
      };

      const hero = unwrap(statData?.主角) || {};
      const heroName = String(unwrap(hero?.姓名) || '主角').trim();
      const heroGender = String(unwrap(hero?.性别) || '').trim();
      const heroRealm = String(unwrap(hero?.境界) || '未知').trim();
      const heroSect = String(unwrap(hero?.宗门) || '').trim();
      const petNames = collectDisallowedPetNames(statData);

      for (const bucketKey of ['道侣', '人物']) {
        const bucket = unwrap(statData?.[bucketKey]);
        if (!bucket || typeof bucket !== 'object') continue;
        for (const [name, raw] of Object.entries(bucket)) {
          if (!name || name.startsWith('$') || !raw || typeof raw !== 'object') continue;
          if (petNames.has(name.trim())) continue;
          const obj = unwrap(raw);
          if (!isFemale(obj?.性别, obj, bucketKey === '道侣')) continue;
          const realm = String(unwrap(obj?.境界) || '未知').trim();
          const role =
            bucketKey === '道侣'
              ? String(unwrap(obj?.背景) || '道侣').trim()
              : String(unwrap(obj?.头衔) || '女修').trim();
          const bond = bucketKey === '道侣' ? unwrap(obj?.亲密) : unwrap(obj?.好感);
          list.push({
            key: `char::${name}`,
            side: 'char',
            name,
            bucket: bucketKey,
            realm,
            bgOrRole: role,
            bondLabel: bucketKey === '道侣' ? '亲密' : '好感',
            bondVal: bond ?? '—',
            relationStage: cleanLive(obj?.关系阶段, 18),
            liveStatus: String(unwrap(obj?.状态) || '正常').trim(),
            liveAttire: cleanLive(obj?.衣着, 36),
            liveAppearance: cleanLive(obj?.外观 || obj?.容貌 || obj?.描述, 46),
            height: cleanLive(obj?.身高, 14),
            personality: cleanLive(obj?.性格, 28),
            innerVoice: cleanLive(obj?.心声, 44),
            imprint: cleanLive(obj?.印记, 32),
            abilities: cleanLive(obj?.神通, 28),
          });
        }
      }

      if (isFemale(heroGender, hero, false)) {
        const heroAppear = [cleanLive(hero?.容貌, 22), cleanLive(hero?.身形, 22)]
          .filter(Boolean)
          .join(' · ');
        list.push({
          key: `user::${heroName}`,
          side: 'user',
          name: heroName,
          bucket: '主角',
          realm: heroRealm,
          bgOrRole: heroSect || '女修主角',
          bondLabel: '自察',
          bondVal: '本尊',
          relationStage: '',
          liveStatus: String(unwrap(hero?.状态) || '无异常').trim(),
          liveAttire: cleanLive(hero?.衣着, 36),
          liveAppearance: heroAppear,
          height: '',
          personality: '',
          innerVoice: '',
          imprint: '',
          abilities: '',
          vitalEssence: unwrap(hero?.精血),
          divineSense: unwrap(hero?.神识),
          daoHeart: unwrap(hero?.道心),
          artifactsSummary: summarizeMap(hero?.器物, 4, false),
          bagSummary: summarizeMap(hero?.储物袋, 4, true),
        });
      }
      return list;
    };

    // ===== 九大细分部位独立透明发光 WebP 示意图（144×144 Retina） =====
    const PART_SCHEMATIC_WEBPS = Object.freeze({
    throat: "data:image/webp;base64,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",
    chest: "data:image/webp;base64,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",
    armpit: "data:image/webp;base64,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",
    navel: "data:image/webp;base64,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",
    clitoris: "data:image/webp;base64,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",
    vagina: "data:image/webp;base64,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",
    womb: "data:image/webp;base64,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",
    limbs: "data:image/webp;base64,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",
    anus: "data:image/webp;base64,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"
  });

    const renderEmblemSvg = (zone) => {
      if (zone === 'upper') {
        return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4c3 3.5 6 5.8 6 9.5a6 6 0 1 1-12 0C6 9.8 9 7.5 12 4Z"/><path d="M9 14c1.2 1.2 4.8 1.2 6 0"/><circle cx="12" cy="10.5" r="1.2"/></svg>`;
      }
      if (zone === 'core') {
        return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l6.5 9L12 21 5.5 12 12 3Z"/><circle cx="12" cy="12" r="2.6"/><path d="M12 7v2.2M12 14.8V17"/></svg>`;
      }
      return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 18c4-1 7-4.5 8.5-10.5C15.5 10 17 13 19 15.5c-2.5 2-6.5 3.5-14 2.5Z"/><path d="M9 15.5c2.2-.8 4.2-2.4 5.5-4.8"/></svg>`;
    };

    const renderPartSchematicHtml = (partKey, opts = {}) => {
      const src = partKey ? PART_SCHEMATIC_WEBPS[partKey] : '';
      const imgCls = opts.imgClass || 'dyw-dqyd-part-img';
      if (src) {
        return `<img class="${imgCls}" src="${src}" alt="" decoding="async" />`;
      }
      return renderEmblemSvg(opts.fallbackZone || 'core');
    };

    const resolveHighlightPartKey = (hl, parts) => {
      if (hl?.partKey && PART_SCHEMATIC_WEBPS[hl.partKey]) return hl.partKey;
      const text = `${String(hl?.badgeTitle || '')} ${String(hl?.caption || '')}`;
      if (/阴蒂|灵核/.test(text)) return 'clitoris';
      if (/子宫|宫口|玄牝|丹田|孕育|元阴|玉壶/.test(text)) return 'womb';
      if (/蜜穴|前穴|灵谷|花径|春潮/.test(text)) return 'vagina';
      if (/后庭|雪臀|翘臀|股间|臀/.test(text)) return 'anus';
      if (/玉足|莲足|素手|纤手|脚踝|执剑|足尖/.test(text)) return 'limbs';
      if (/酥胸|乳首|双峰|胸/.test(text)) return 'chest';
      if (/香肩|腋窝|玉臂/.test(text)) return 'armpit';
      if (/咽喉|唇舌|玉颈|耳垂|锁骨|耳尖|冰肌/.test(text)) return 'throat';
      if (/纤腰|肚脐|小腹|腰窝/.test(text)) return 'navel';
      const zone = String(hl?.zone || 'core');
      const zoneParts = Array.isArray(parts)
        ? parts.filter((p) => p && p.group === zone && PART_SCHEMATIC_WEBPS[p.key])
        : [];
      if (zoneParts.length > 0) {
        let best = zoneParts[0];
        for (const p of zoneParts) {
          if (Number(p.devPercent || 0) > Number(best.devPercent || 0)) best = p;
        }
        return best.key;
      }
      if (zone === 'upper') return 'throat';
      if (zone === 'limbs') return 'limbs';
      return 'womb';
    };

    let currentCtx = ctx || {};
    const initialStat = bridge.getStatData() || {};
    const initialHeroName = String(unwrap(initialStat?.主角?.姓名) || '主角').trim();
    const initialHostChar =
      currentCtx?.side === 'char'
        ? String(currentCtx?.charName || currentCtx?.targetCharName || '').trim()
        : '';
    const defaultTargetKey =
      currentCtx?.side === 'user'
        ? `user::${initialHeroName}`
        : initialHostChar
          ? `char::${initialHostChar}`
          : '';

    const resolveViewScopeKey = () => {
      const pf = resolveParallelFloorState(currentCtx, bridge, rootEl);
      const chatId = String(pf?.chatId || currentCtx?.chatId || 'default').trim() || 'default';
      const side = String(currentCtx?.side || bridge?.side || 'char').trim() || 'char';
      return `${chatId}::${side}`;
    };

    const rememberedKey = getRememberedDqydTargetKey(resolveViewScopeKey());
    const initialActiveTargetKey =
      currentCtx?.side === 'char' && initialHostChar && currentCtx?.charActivated === true
        ? `char::${initialHostChar}`
        : rememberedKey || defaultTargetKey;

    const localUi = {
      activeTargetKey: initialActiveTargetKey,
      lastHostCharName: initialHostChar,
      activeTab: 'parts', // 'parts' | 'toys' | 'logs' | 'plays'
      partGroup: 'all', // 'all' | 'upper' | 'core' | 'limbs'
      expandedPartKey: '',
      modalExpandedPartKey: '',
      scanFocusNote: '',
      scanning: false,
      batch: {
        running: false,
        stopRequested: false,
        completed: 0,
        total: 0,
        batchIndex: 0,
        totalBatches: 0,
        currentNames: [],
      },
      modalBodyEl: null,
      modalActiveKey: initialActiveTargetKey,
      lastPfIdentity: '',
      lastSyncedPfStamp: 0,
      legacyDeferred: false,
      recoverableSnap: null,
      containerWidth: 0,
    };

    const getHostModeClasses = (widthOverride) => {
      const isMob = Boolean(currentCtx?.isMobileMode ?? bridge?.isMobile);
      const cls = [isMob ? 'is-mobile-mode' : 'is-desktop-mode'];
      const w = Number.isFinite(widthOverride) && widthOverride > 0 ? widthOverride : localUi.containerWidth;
      if (w > 0 && w <= 340) cls.push('is-narrow');
      if (w > 0 && w <= 275) cls.push('is-ultra-narrow');
      return cls.join(' ');
    };

    const syncContainerWidthClasses = (hostEl, widthPx) => {
      if (!hostEl || !Number.isFinite(widthPx) || widthPx <= 0) return;
      const shell = hostEl.querySelector?.('.dyw-dqyd');
      if (!shell) return;
      shell.classList.toggle('is-narrow', widthPx <= 340);
      shell.classList.toggle('is-ultra-narrow', widthPx <= 275);
    };

    const getLiveParallelState = () => resolveParallelFloorState(currentCtx, bridge, rootEl);

    const pushStateToParallelFloor = async (nextState, statData) => {
      const pf = getLiveParallelState();
      if (!pf && !bridge?.isBranchIsolatedMode?.()) return { ok: true, passthrough: true };
      const stamp = Number(nextState?.pfSyncStamp || Date.now());
      if (pf) localUi.lastPfIdentity = getParallelFloorIdentity(pf);
      localUi.lastSyncedPfStamp = stamp;
      const snap = buildAuthorizedPfSnapshot(nextState, statData, bridge, stamp);
      const res = await syncWidgetStateToParallelFloor(pf, snap, bridge);
      if (!res?.ok && !res?.passthrough) {
        localUi.recoverableSnap = res?.recoverableSnapshot || snap;
      } else if (res?.ok) {
        localUi.recoverableSnap = null;
      }
      return res;
    };

    const getLiveWidgetState = (statData) => {
      const bridgeState = bridge.getWidgetState?.() || {};
      const pf = getLiveParallelState();
      if (pf) {
        localUi.lastPfIdentity = getParallelFloorIdentity(pf);
      }
      if (!pf && !bridge?.isBranchIsolatedMode?.()) return bridgeState;
      return hydrateStateWithParallelFloor(bridgeState, pf, statData, bridge);
    };

    const renderLegacyArchiveBannerHtml = () => {
      const legacyInfo = bridge?.getLegacyArchiveStatus?.() || { status: 'none' };
      if (legacyInfo.status === 'readonly') {
        return `<div class="dyw-dqyd-pending-bar" data-dqyd-readonly-banner="1" style="display:flex;flex-direction:column;gap:6px;word-break:break-word;overflow-wrap:anywhere;">
          <span>🔒 ${esc(legacyInfo.reason || '检测到高版本或异常旧档，已启用只读保护')}</span>
        </div>`;
      }
      if (legacyInfo.status === 'unconfirmed_legacy' && !localUi.legacyDeferred) {
        return `<div class="dyw-dqyd-pending-bar" data-dqyd-legacy-banner="1" style="display:flex;flex-direction:column;gap:6px;word-break:break-word;overflow-wrap:anywhere;">
          <span>📦 ${esc(legacyInfo.summary || '检测到升级前道躯玉牒旧档，请选择是否接入当前回复分支：')}</span>
          <div style="display:flex;flex-wrap:wrap;gap:6px;min-width:0;">
            <button type="button" class="dyw-dqyd-btn is-primary" data-dqyd-legacy-choice="adopt" style="max-width:100%;white-space:normal;">接入当前分支</button>
            <button type="button" class="dyw-dqyd-btn is-jade" data-dqyd-legacy-choice="restart" style="max-width:100%;white-space:normal;">从当前分支重新开始</button>
            <button type="button" class="dyw-dqyd-btn" data-dqyd-legacy-choice="defer" style="max-width:100%;white-space:normal;">稍后决定</button>
          </div>
        </div>`;
      }
      if (localUi.recoverableSnap) {
        return `<div class="dyw-dqyd-pending-bar" data-dqyd-recover-banner="1" style="display:flex;flex-wrap:wrap;gap:6px;word-break:break-word;overflow-wrap:anywhere;">
          <span>⚠ 上次楼层快照保存未确认，已保留恢复副本</span>
          <button type="button" class="dyw-dqyd-btn is-primary" data-dqyd-retry-sync="1">重试保存快照</button>
        </div>`;
      }
      return '';
    };

    const getEffectiveReport = (target, state) => {
      if (!target) return null;
      const reports = state?.reports && typeof state.reports === 'object' ? state.reports : {};
      if (reports[target.key]) return reports[target.key];
      const dismissed = state?.clearedKeys && typeof state.clearedKeys === 'object' ? state.clearedKeys : {};
      if (dismissed[target.key]) return null;
      return buildSandboxDemoReport(target);
    };

    const buildPartZoomHtml = (partKey, label, group, scope) => `<button
                    type="button"
                    class="dyw-dqyd-part-zoom"
                    data-dqyd-zoom-close="${esc(partKey)}"
                    data-dqyd-zoom-scope="${scope}"
                    aria-label="收起高清部位纹章"
                  >
                    ${renderPartSchematicHtml(partKey, { imgClass: 'dyw-dqyd-part-zoom-img', fallbackZone: group })}
                    <span class="dyw-dqyd-part-zoom-cap">${esc(label)} · 点击收起大图</span>
                  </button>`;

    const applyPartZoomInPlace = (containerEl, nextPartKey, isModal = false) => {
      if (!containerEl) return false;
      const listEl = containerEl.querySelector('.dyw-dqyd-part-list');
      if (!listEl) return false;
      const scope = isModal ? 'modal' : 'narrow';
      listEl.querySelectorAll('.dyw-dqyd-part-row.is-expanded').forEach((row) => {
        row.classList.remove('is-expanded');
        const thumb = row.querySelector('.dyw-dqyd-part-thumb');
        if (thumb) {
          thumb.classList.remove('is-expanded');
          thumb.setAttribute('aria-expanded', 'false');
          thumb.setAttribute('title', '点击端详 144×144 高清部位纹章');
        }
        row.querySelector('.dyw-dqyd-part-zoom')?.remove();
      });
      if (!nextPartKey) return true;
      const targetRow = Array.from(listEl.querySelectorAll('.dyw-dqyd-part-row')).find(
        (row) => row.getAttribute('data-part-key') === nextPartKey
      );
      if (!targetRow) return false;
      targetRow.classList.add('is-expanded');
      const thumb = targetRow.querySelector('.dyw-dqyd-part-thumb');
      if (thumb) {
        thumb.classList.add('is-expanded');
        thumb.setAttribute('aria-expanded', 'true');
        thumb.setAttribute('title', '点击收起高清纹章');
      }
      const label = targetRow.getAttribute('data-part-label') || nextPartKey;
      const group = targetRow.getAttribute('data-part-group') || '';
      targetRow.insertAdjacentHTML('beforeend', buildPartZoomHtml(nextPartKey, label, group, scope));
      return true;
    };

    const applyPartGroupFilterInPlace = (containerEl, nextGroup) => {
      if (!containerEl) return false;
      const listEl = containerEl.querySelector('.dyw-dqyd-part-list');
      if (!listEl) return false;
      containerEl.querySelectorAll('[data-dqyd-part-group]').forEach((btn) => {
        btn.classList.toggle('is-active', btn.getAttribute('data-dqyd-part-group') === nextGroup);
      });
      listEl.querySelectorAll('.dyw-dqyd-part-row').forEach((row) => {
        const g = row.getAttribute('data-part-group') || '';
        row.hidden = nextGroup !== 'all' && g !== nextGroup;
      });
      applyPartZoomInPlace(containerEl, '', false);
      return true;
    };

    const renderPartRowsHtml = (parts, groupFilter, expandedPartKey = '', isModal = false) => {
      const partArr = Array.isArray(parts) ? parts : [];
      const scope = isModal ? 'modal' : 'narrow';
      return `<div class="dyw-dqyd-part-list">${partArr
        .filter(Boolean)
        .map((p) => {
          const pct = Math.max(0, Math.min(100, Number(p.devPercent) || 0));
          const toneCls = pct >= 75 ? ' is-high' : pct >= 45 ? ' is-mid' : '';
          const isHidden = groupFilter !== 'all' && p.group !== groupFilter;
          const isExpanded = !isHidden && Boolean(expandedPartKey && expandedPartKey === p.key);
          return `<div class="dyw-dqyd-part-row${isExpanded ? ' is-expanded' : ''}" data-part-key="${esc(p.key)}" data-part-group="${esc(p.group || '')}" data-part-label="${esc(p.label || '')}"${isHidden ? ' hidden' : ''}>
            <div class="dyw-dqyd-part-main">
              <button
                type="button"
                class="dyw-dqyd-part-thumb${toneCls}${isExpanded ? ' is-expanded' : ''}"
                data-dqyd-zoom-part="${esc(p.key)}"
                data-dqyd-zoom-scope="${scope}"
                aria-expanded="${isExpanded}"
                title="${isExpanded ? '点击收起高清纹章' : '点击端详 144×144 高清部位纹章'}"
              >${renderPartSchematicHtml(p.key, { fallbackZone: p.group })}</button>
              <div class="dyw-dqyd-part-content">
                <div class="dyw-dqyd-part-head">
                  <span class="dyw-dqyd-part-name">${esc(p.label)}</span>
                  <span class="dyw-dqyd-part-metrics">
                    <span class="dyw-dqyd-part-lv">LV.${esc(p.level ?? 0)}/5</span>
                    <span class="dyw-dqyd-sep">·</span>
                    <span class="dyw-dqyd-part-pct">${pct}%</span>
                    <span class="dyw-dqyd-sep">·</span>
                    <span class="dyw-dqyd-part-state${toneCls}">[${esc(p.stateTag || '未启')}]</span>
                  </span>
                </div>
                <div class="dyw-dqyd-bar-track" aria-hidden="true"><div class="dyw-dqyd-bar-fill" style="width:${pct}%"></div></div>
                <div class="dyw-dqyd-part-comment">${esc(p.comment || '尚无评语')}</div>
              </div>
            </div>
            ${isExpanded ? buildPartZoomHtml(p.key, p.label, p.group, scope) : ''}
          </div>`;
        })
        .join('')}</div>`;
    };

    const renderToysHtml = (report) => {
      const equipped = Array.isArray(report?.toys?.equipped) ? report.toys.equipped : [];
      const history = Array.isArray(report?.toys?.history) ? report.toys.history : [];
      return `
        <div class="dyw-dqyd-section">
          <div class="dyw-dqyd-sec-head">
            <span class="dyw-dqyd-sec-title">当前贴身穿戴</span>
            <span class="dyw-dqyd-sec-count">${equipped.length} 件</span>
          </div>
          ${
            equipped.length === 0
              ? '<div class="dyw-dqyd-item-desc">当前未穿戴任何情趣秘戏法器，道躯状态澄明。</div>'
              : `<div class="dyw-dqyd-item-list">${equipped
                  .map(
                    (it) => `<div class="dyw-dqyd-item-row">
                      <div class="dyw-dqyd-item-top">
                        <span class="dyw-dqyd-item-name">${esc(it.name || '未知法器')}</span>
                        <span class="dyw-dqyd-item-meta">${esc(it.part || '随身')} · ${esc(it.effect || '灵韵蕴养')}</span>
                      </div>
                      <div class="dyw-dqyd-item-desc">${esc(it.reaction || '静息贴合。')}</div>
                    </div>`
                  )
                  .join('')}</div>`
          }
        </div>
        <div class="dyw-dqyd-section">
          <div class="dyw-dqyd-sec-head">
            <span class="dyw-dqyd-sec-title">曾用秘戏法器名录</span>
            <span class="dyw-dqyd-sec-count">${history.length} 项</span>
          </div>
          ${
            history.length === 0
              ? '<div class="dyw-dqyd-item-desc">尚无过往秘戏法器施用记录。</div>'
              : `<div class="dyw-dqyd-item-list">${history
                  .map(
                    (it) => `<div class="dyw-dqyd-item-row">
                      <div class="dyw-dqyd-item-top">
                        <span class="dyw-dqyd-item-name">${esc(it.name || '秘戏法器')}</span>
                        <span class="dyw-dqyd-item-meta">${esc(it.part || '全身')}${it.uses !== undefined ? ` · 累计 ${esc(it.uses)} 次` : ''}</span>
                      </div>
                      <div class="dyw-dqyd-item-desc">${esc(it.note || '已留存躯体记忆。')}</div>
                    </div>`
                  )
                  .join('')}</div>`
          }
        </div>`;
    };

    const renderLogsAndExpHtml = (report, isFemaleUserTarget) => {
      const exp = report?.experienceCounters || {};
      const groups = [
        { title: '亲昵侍奉经验', data: exp.intimacy || {} },
        { title: '灵肉交合与绝顶计数', data: exp.union || {} },
        { title: '调教境遇与心防印记', data: exp.discipline || {} },
        ...(isFemaleUserTarget
          ? [
              {
                title: '女修主角孕育记录',
                data: {
                  怀孕次数: report?.pregnancyCount ?? exp.pregnancy?.怀孕次数 ?? 0,
                  孕育历时: report?.pregnancyStatus || exp.pregnancy?.孕育历时 || '未孕',
                },
              },
            ]
          : []),
      ];
      const logs = Array.isArray(report?.trainingLogs) ? report.trainingLogs : [];
      return `
        <div class="dyw-dqyd-section">
          <div class="dyw-dqyd-sec-head">
            <span class="dyw-dqyd-sec-title">细分经验账目</span>
            <span class="dyw-dqyd-sec-count">等宽实录</span>
          </div>
          ${groups
            .map((g) => {
              const entries = Object.entries(g.data || {});
              if (entries.length === 0) return '';
              return `<div class="dyw-dqyd-exp-group">
                <div class="dyw-dqyd-exp-gtitle">${esc(g.title)}</div>
                <div class="dyw-dqyd-exp-grid">${entries
                  .map(
                    ([k, v]) => `<div class="dyw-dqyd-exp-cell">
                      <span class="dyw-dqyd-exp-k">${esc(k)}</span>
                      <span class="dyw-dqyd-exp-v">${esc(v)}</span>
                    </div>`
                  )
                  .join('')}</div>
              </div>`;
            })
            .join('')}
        </div>
        <div class="dyw-dqyd-section">
          <div class="dyw-dqyd-sec-head">
            <span class="dyw-dqyd-sec-title">被调教经历与蜕变档案</span>
            <span class="dyw-dqyd-sec-count">${logs.length} 条</span>
          </div>
          ${
            logs.length === 0
              ? '<div class="dyw-dqyd-item-desc">尚未收录特殊调教事件，随剧情推进或扫描后自动记入。</div>'
              : `<div class="dyw-dqyd-item-list">${logs
                  .map(
                    (lg) => `<div class="dyw-dqyd-item-row">
                      <div class="dyw-dqyd-item-top">
                        <span class="dyw-dqyd-item-name">${esc(lg.title || '经历记录')}</span>
                        <span class="dyw-dqyd-item-meta">${esc(lg.when || '近日')}</span>
                      </div>
                      <div class="dyw-dqyd-item-desc">${esc(lg.detail || '')}</div>
                    </div>`
                  )
                  .join('')}</div>`
          }
        </div>`;
    };

    const renderPlaysHtml = (report) => {
      const plays = Array.isArray(report?.unlockedPlays) ? report.unlockedPlays : [];
      return `
        <div class="dyw-dqyd-section">
          <div class="dyw-dqyd-sec-head">
            <span class="dyw-dqyd-sec-title">已解锁玩法词条</span>
            <span class="dyw-dqyd-sec-count">${plays.length} 项</span>
          </div>
          ${
            plays.length === 0
              ? '<div class="dyw-dqyd-item-desc">当前尚未解锁特殊玩法词条，可随亲密互动或调教逐步开启。</div>'
              : `<div class="dyw-dqyd-item-list">${plays
                  .map(
                    (pl) => `<div class="dyw-dqyd-item-row">
                      <div class="dyw-dqyd-item-top">
                        <span class="dyw-dqyd-item-name">${esc(pl.name || '玩法词条')}</span>
                        <span class="dyw-dqyd-item-meta">${esc(pl.stage || '初尝')}</span>
                      </div>
                      <div class="dyw-dqyd-item-desc">${esc(pl.desc || '')}</div>
                    </div>`
                  )
                  .join('')}</div>`
          }
        </div>`;
    };

    const renderLiveMvuStripHtml = (target, isFemaleUserTarget) => {
      if (!target) return '';
      const row1Parts = [
        `<span class="dyw-dqyd-live-kicker">MVU实时</span>`,
        `<span>境界：<strong>${esc(target.realm || '未知')}</strong></span>`,
      ];
      if (isFemaleUserTarget) {
        if (target.vitalEssence !== undefined) {
          row1Parts.push(`<span>精血：<strong>${esc(target.vitalEssence)}</strong></span>`);
        }
        if (target.divineSense !== undefined) {
          row1Parts.push(`<span>神识：<strong>${esc(target.divineSense)}</strong></span>`);
        }
      } else {
        const relSuffix = target.relationStage ? `（${esc(target.relationStage)}）` : '';
        row1Parts.push(
          `<span>${esc(target.bondLabel)}：<strong>${esc(target.bondVal)}</strong>${relSuffix}</span>`
        );
      }
      row1Parts.push(`<span>状态：<strong>${esc(target.liveStatus || '正常')}</strong></span>`);
      if (target.liveAttire) {
        row1Parts.push(`<span>外衣：<strong>${esc(target.liveAttire)}</strong></span>`);
      }

      const row2Parts = [];
      if (target.imprint) {
        row2Parts.push(`<span>印记：<strong>${esc(target.imprint)}</strong></span>`);
      }
      if (target.innerVoice) {
        row2Parts.push(`<span>心声：「${esc(target.innerVoice)}」</span>`);
      } else if (target.liveAppearance) {
        row2Parts.push(`<span>外貌：${esc(target.liveAppearance)}</span>`);
      }
      if (isFemaleUserTarget && target.artifactsSummary) {
        row2Parts.push(`<span>器物：${esc(target.artifactsSummary)}</span>`);
      }

      return `<div class="dyw-dqyd-live-strip" data-dqyd-live-mvu="1">
        <div class="dyw-dqyd-live-row">${row1Parts.join('<span class="dyw-dqyd-sep">·</span>')}</div>
        ${
          row2Parts.length > 0
            ? `<div class="dyw-dqyd-live-row">${row2Parts.join('<span class="dyw-dqyd-sep">·</span>')}</div>`
            : ''
        }
      </div>`;
    };

    const renderPlaqueHtml = (target, report, isFemaleUserTarget) => {
      const cravingsText =
        Array.isArray(report.cravings) && report.cravings.length > 0
          ? report.cravings.join(' · ')
          : '尚未显露隐秘渴求';
      return `<div class="dyw-dqyd-plaque">
        <div class="dyw-dqyd-plaque-top">
          <span class="dyw-dqyd-target-name">${esc(target.name)} · ${esc(target.bgOrRole)}</span>
          <span class="dyw-dqyd-tier-text">LV.${esc(report.tierLevel ?? 0)} ${esc(report.tierTitle || '未启')}</span>
        </div>
        ${renderLiveMvuStripHtml(target, isFemaleUserTarget)}
        <div class="dyw-dqyd-meta-line">
          <span>元阴：<strong>${esc(report.chastityMark || '元阴澄明')}</strong></span>
          <span class="dyw-dqyd-sep">·</span>
          <span>当前穿戴：<strong>${esc(report.equippedSummary || '未穿戴')}</strong></span>
        </div>
        <div class="dyw-dqyd-meta-line">
          <span>体态：${esc(report.bodyFigure || '亭亭玉立')}</span>
          <span class="dyw-dqyd-sep">·</span>
          <span>隐秘渴求：${esc(cravingsText)}</span>
        </div>
        <div class="dyw-dqyd-kpi-grid">
          <div class="dyw-dqyd-kpi">
            <span class="dyw-dqyd-kpi-lbl">敏感总评</span>
            <span class="dyw-dqyd-kpi-val is-gold">${esc(report.sensitivityScore ?? 0)} / 100</span>
          </div>
          <div class="dyw-dqyd-kpi">
            <span class="dyw-dqyd-kpi-lbl">情潮灵压</span>
            <span class="dyw-dqyd-kpi-val is-lust">${esc(report.arousalCurrent ?? 0)} / ${esc(report.arousalMax ?? 1000)}</span>
          </div>
          <div class="dyw-dqyd-kpi">
            <span class="dyw-dqyd-kpi-lbl">神魂沉沦度</span>
            <span class="dyw-dqyd-kpi-val is-violet">${esc(report.erosionScore ?? 0)} / 100</span>
          </div>
          <div class="dyw-dqyd-kpi">
            <span class="dyw-dqyd-kpi-lbl">已解锁玩法</span>
            <span class="dyw-dqyd-kpi-val is-jade">${esc((report.unlockedPlays || []).length)} 项</span>
          </div>
        </div>
        ${
          isFemaleUserTarget
            ? `<div class="dyw-dqyd-preg-bar" data-dqyd-pregnancy-bar="1">
                <span class="dyw-dqyd-preg-title">女修主角专属 · 怀孕次数</span>
                <span class="dyw-dqyd-preg-val">${esc(report.pregnancyCount ?? 0)} 次 · ${esc(report.pregnancyStatus || '未孕')}</span>
              </div>`
            : ''
        }
      </div>`;
    };

    const renderHighlightsHtml = (report) => {
      const items = Array.isArray(report?.highlights) ? report.highlights.slice(0, 3) : [];
      if (items.length === 0) return '';
      const parts = Array.isArray(report?.parts) ? report.parts : [];
      return `<div class="dyw-dqyd-highlights">${items
        .map((hl) => {
          const partKey = resolveHighlightPartKey(hl, parts);
          return `<div class="dyw-dqyd-hl-card">
            <span class="dyw-dqyd-hl-emblem" data-dqyd-hl-part="${esc(partKey)}">${renderPartSchematicHtml(partKey, { imgClass: 'dyw-dqyd-part-img dyw-dqyd-hl-img', fallbackZone: hl.zone })}</span>
            <div class="dyw-dqyd-hl-body">
              <span class="dyw-dqyd-hl-title">${esc(hl.badgeTitle || '灵枢特写')}</span>
              <span class="dyw-dqyd-hl-cap">${esc(hl.caption || '')}</span>
            </div>
          </div>`;
        })
        .join('')}</div>`;
    };

    const getOutputMode = () => {
      const m = bridge?.getOutputMode?.() || currentCtx?.outputMode || 'main-chat';
      return m === 'extra-api' ? 'extra-api' : 'main-chat';
    };

    const normalizeMainBatchSize = (val) => {
      const n = Number(val);
      return n === 1 || n === 6 ? n : 3;
    };

    const getMainChatBatchSize = (stateOverride) => {
      const uiCfg = bridge?.getUiSettings?.() || {};
      const st = stateOverride || bridge?.getWidgetState?.() || {};
      return normalizeMainBatchSize(uiCfg?.mainChatBatchSize ?? st?.mainChatBatchSize);
    };

    const getPendingScanList = () => {
      const list = bridge?.getPendingActions?.() || [];
      return Array.isArray(list) ? list : [];
    };

    const orderTargetsUnscannedFirst = (allTargets, state) => {
      const reports = state?.reports && typeof state.reports === 'object' ? state.reports : {};
      const unscanned = [];
      const scanned = [];
      for (const t of allTargets || []) {
        if (!reports[t.key]) unscanned.push(t);
        else scanned.push(t);
      }
      return [...unscanned, ...scanned];
    };

    const buildSingleTargetPayload = (target, focusNoteOverride) => {
      const focusNote = String(
        focusNoteOverride !== undefined ? focusNoteOverride : localUi.scanFocusNote || ''
      ).trim();
      return {
        kind: 'scan_single',
        text: `扫描解析「${target?.name || '目标'}」道躯全维度报告（紧凑元组）${focusNote ? ` · 侧重：${focusNote}` : ''}`,
        targetKey: target?.key || '',
        targetName: target?.name || '',
        targetSide: target?.side || 'char',
        focusNote,
      };
    };

    const buildMainChatQueuePayload = (sliceTargets, totalRemaining, batchSize) => {
      if (!Array.isArray(sliceTargets) || sliceTargets.length === 0) return null;
      const first = sliceTargets[0];
      const focusNote = String(
        first?.focusNote !== undefined ? first.focusNote : localUi.scanFocusNote || ''
      ).trim();
      if (sliceTargets.length === 1) {
        return buildSingleTargetPayload(first, focusNote);
      }
      const names = sliceTargets.map((t) => t.name).join('、');
      return {
        kind: 'scan_batch',
        text: `本轮随正文解析 ${sliceTargets.length} 人（${names}；每轮档位 ${batchSize} 人，队列余 ${totalRemaining} 人，紧凑元组）${focusNote ? ` · 侧重：${focusNote}` : ''}`,
        targetName: names,
        targets: sliceTargets.map((t) => ({ key: t.key, name: t.name, side: t.side || 'char' })),
        maxTargets: batchSize,
        focusNote,
      };
    };

    const buildChunkBatchPayload = (chunkTargets, batchIdx, totalBatches) => {
      const focusNote = String(localUi.scanFocusNote || '').trim();
      if (chunkTargets.length === 1) {
        return buildSingleTargetPayload(chunkTargets[0], focusNote);
      }
      const names = chunkTargets.map((t) => t.name).join('、');
      return {
        kind: 'scan_batch',
        text: `分批解析第 ${batchIdx}/${totalBatches} 批（仅限本批 ${chunkTargets.length} 人：${names}，紧凑元组）${focusNote ? ` · 侧重：${focusNote}` : ''}`,
        targetName: names,
        targets: chunkTargets.map((t) => ({ key: t.key, name: t.name, side: t.side })),
        batchIndex: batchIdx,
        totalBatches,
        maxTargets: 2,
        focusNote,
      };
    };

    const submitScan = async (payload, options) => {
      const current = bridge.getPendingActions?.() || [];
      if (current.some(item => ['sending', 'settling'].includes(item.status))) {
        bridge.notify?.('warning', '上一份扫描正在处理中，请稍候完成。');
        return null;
      }
      const result = await bridge.enqueueAction(payload, options);
      if (!result?.ok) {
        if (!result?.triggerRes && !result?.needsReview) {
          bridge.notify?.('warning', result?.blocked
            ? '扫描未受理，请确认目标仍在场且有访问权限。'
            : result?.reason || result?.error || '扫描未受理，请检查目标和当前聊天。');
        }
        return null;
      }
      // Replace only previously queued scans, and only after acceptance.
      const replaced = current.filter(item => ['queued','retryable'].includes(item.status))
        .map(item => item.actionId || item.id).filter(id => id && id !== result.queued?.id);
      if (replaced.length && !options.immediate) bridge.clearPendingActions?.(replaced);
      return result;
    };

    const setMainChatBatchSize = async (rawSize) => {
      const nextSize = normalizeMainBatchSize(rawSize);
      try {
        bridge.setUiSettings?.({ mainChatBatchSize: nextSize });

        const state = bridge.getWidgetState?.() || {};
        const queuedList = Array.isArray(state?.queuedMainTargets) ? state.queuedMainTargets : [];
        if (getOutputMode() !== 'extra-api' && queuedList.length > 0) {
          const nextSlice = queuedList.slice(0, nextSize);
          const nextPayload = buildMainChatQueuePayload(nextSlice, queuedList.length, nextSize);
          const roster = bridge.getScanTargets?.();
          const scanTargets = roster && queuedList.map(t => roster.find(row => row.key === t.key));
          if (!nextPayload || !await submitScan(nextPayload, { immediate:false, scanTargets, batchSize:nextSize })) return;
          bridge.notify?.(
            'info',
            `每轮档位已切换为 ${nextSize} 人，本轮待办已同步刷新为：${nextSlice
              .map((t) => t.name)
              .join('、')}`
          );
        } else {
          bridge.notify?.('info', `随正文每轮解析档位已切换为 ${nextSize} 人（紧凑元组省流）`);
        }
      } catch (err) {
        bridge.notify?.('error', `切换每轮人数档位失败：${err?.message || '未知错误'}`);
      } finally {
        renderNarrow();
        renderWideModal();
      }
    };

    const queueScan = async (mode, target, allTargets) => {
      const state = bridge.getWidgetState?.() || {};
      const focusNote = String(localUi.scanFocusNote || '').trim();
      const batchSize = getMainChatBatchSize(state);
      let orderedQueue = [];

      const roster = mode === 'batch' ? bridge.getScanTargets?.() : null;
      if (mode === 'batch') {
        orderedQueue = (roster || orderTargetsUnscannedFirst(allTargets, state)).map((t) => ({
          key: t.key,
          name: t.name,
          side: t.side,
          focusNote,
        }));
      } else if (target) {
        const prevQueue = Array.isArray(state?.queuedMainTargets) ? state.queuedMainTargets : [];
        orderedQueue = [
          { key: target.key, name: target.name, side: target.side, focusNote },
          ...prevQueue.filter((item) => item && item.key && item.key !== target.key),
        ];
      }
      if (orderedQueue.length === 0) {
        bridge.notify?.('warning','当前没有在场且有权限的扫描目标。');
        return;
      }

      const slice =
        mode === 'batch'
          ? orderedQueue.slice(0, batchSize)
          : orderedQueue.slice(0, Math.min(batchSize, orderedQueue.length));
      const headPayload = buildMainChatQueuePayload(slice, orderedQueue.length, batchSize);
      if (!headPayload) return;

      try {
        const available = roster || (orderedQueue.length > 1 && bridge.getScanTargets?.());
        const scanTargets = available && orderedQueue.map(t => available.find(row => row.key === t.key));
        if (!await submitScan(headPayload, { immediate:false, scanTargets, batchSize })) return;
        const sliceNames = slice.map((t) => t.name).join('、');
        bridge.notify?.(
          'success',
          mode === 'batch' && orderedQueue.length > 1
            ? `已按未扫优先排入 ${orderedQueue.length} 人队列，本轮按 ${batchSize} 人/轮解析「${sliceNames}」`
            : `已将「${sliceNames}」挂入下轮待办，发送消息即随正文破限直出`
        );
      } catch (err) {
        bridge.notify?.('error', `道躯玉牒挂入待办失败：${err?.message || '未知错误'}`);
      } finally {
        renderNarrow();
        renderWideModal();
      }
    };

    const cancelPendingScans = () => {
      try {
        const ids = (bridge.getPendingActions?.() || []).filter(a => ['queued','retryable'].includes(a.status) || a.awaitingMainSend)
          .map(a => a.actionId || a.id);
        if (!ids.length) return;
        bridge.clearPendingActions?.(ids);
        bridge.notify?.('info', '已取消挂入下轮的道躯玉牒待办队列');
      } catch (err) {
        bridge.notify?.('error', `取消待办失败：${err?.message || '未知错误'}`);
      }
      renderNarrow();
      renderWideModal();
    };

    const retryPendingScan = async () => {
      const pending = bridge.getPendingActions?.() || [];
      const retry = pending.find((item) => item && item.status === 'retryable');
      if (!retry) return;
      const isExtra = getOutputMode() === 'extra-api';
      try {
        const res = await bridge.retryAction?.(retry.actionId || retry.id, {
          channel: isExtra ? 'immediate' : 'main-chat',
          invokeTransport: isExtra,
        });
        if (!res?.ok) {
          bridge.notify?.('warning', res?.reason || res?.error || '当前无法重新安排该扫描，请检查目标是否在场。');
        }
      } catch (err) {
        bridge.notify?.('error', `重新安排扫描失败：${err?.message || '未知错误'}`);
      } finally {
        renderNarrow();
        renderWideModal();
      }
    };

    const stopBatchScan = () => {
      if (!localUi.batch.running) return;
      localUi.batch.stopRequested = true;
      try {
        bridge.abortExtraApiRequest?.('用户手动停止道躯玉牒批量拓印');
      } catch (err) {
        console.warn('[daoqu-yudie] abortExtraApiRequest error:', err);
      }
      bridge.notify?.(
        'info',
        `已请求停止批量拓印，已完成的前 ${localUi.batch.completed}/${localUi.batch.total} 人档案将完整保留`
      );
      renderNarrow();
      renderWideModal();
    };

    const triggerScan = async (mode, target, allTargets) => {
      if (localUi.scanning || localUi.batch.running) return;

      if (mode !== 'batch') {
        if (!target) return;
        localUi.scanning = true;
        renderNarrow();
        renderWideModal();

        const actionPayload = buildSingleTargetPayload(target);
        try {
          await submitScan(actionPayload, { immediate: true });
        } catch (err) {
          bridge.notify?.('error', `道躯玉牒扫描触发异常：${err?.message || '未知错误'}`);
        } finally {
          localUi.scanning = false;
          renderNarrow();
          renderWideModal();
        }
        return;
      }

      // 严禁单次打包超过 2 人！全员解析自动切分为每批最多 2 人的顺序微队列
      const state = bridge.getWidgetState?.() || {};
      const roster = bridge.getScanTargets?.();
      const ordered = roster || orderTargetsUnscannedFirst(allTargets || [], state);
      if (ordered.length === 0) {
        bridge.notify?.('warning','当前没有在场且有权限的扫描目标。');
        return;
      }

      const MAX_BATCH_SIZE = 2;
      const chunks = [];
      for (let idx = 0; idx < ordered.length; idx += MAX_BATCH_SIZE) {
        chunks.push(ordered.slice(idx, idx + MAX_BATCH_SIZE));
      }

      localUi.scanning = true;
      localUi.batch = {
        running: true,
        stopRequested: false,
        completed: 0,
        total: ordered.length,
        batchIndex: 0,
        totalBatches: chunks.length,
        currentNames: [],
      };
      renderNarrow();
      renderWideModal();

      let failedBatches = 0;
      let stoppedEarly = false;

      try {
        for (let bIdx = 0; bIdx < chunks.length; bIdx += 1) {
          if (localUi.batch.stopRequested) {
            stoppedEarly = true;
            break;
          }
          const chunk = chunks[bIdx];
          localUi.batch.batchIndex = bIdx + 1;
          localUi.batch.currentNames = chunk.map((t) => t.name);
          renderNarrow();
          renderWideModal();

          const chunkPayload = buildChunkBatchPayload(chunk, bIdx + 1, chunks.length);
          const res = await submitScan(chunkPayload, { immediate:true, scanTargets:roster && chunk });
          const triggerRes = res?.triggerRes;

          if (localUi.batch.stopRequested || triggerRes?.aborted || res?.aborted) {
            stoppedEarly = true;
            break;
          }
          if (!res?.ok || (triggerRes && triggerRes.ok === false)) {
            failedBatches += 1;
            bridge.notify?.(
              'warning',
              `第 ${bIdx + 1}/${chunks.length} 批（${chunk.map((t) => t.name).join('、')}）解析未完成，已保留前序 ${localUi.batch.completed} 人档案`
            );
            if (!res || res.needsReview || failedBatches >= 2) {
              stoppedEarly = true;
              break;
            }
          } else {
            localUi.batch.completed += res.commitOutcome?.updatedCount ?? chunk.length;
          }
          renderNarrow();
          renderWideModal();
        }
      } catch (err) {
        bridge.notify?.(
          'error',
          `分批拓印异常中断（已保留 ${localUi.batch.completed}/${ordered.length} 人档案）：${err?.message || '未知错误'}`
        );
      } finally {
        const doneCount = localUi.batch.completed;
        const totalCount = ordered.length;
        localUi.scanning = false;
        localUi.batch = {
          running: false,
          stopRequested: false,
          completed: 0,
          total: 0,
          batchIndex: 0,
          totalBatches: 0,
          currentNames: [],
        };
        if (stoppedEarly) {
          bridge.notify?.('info', `批量拓印已停止，已安全保留 ${doneCount}/${totalCount} 人道躯玉牒`);
        } else if (doneCount > 0 && doneCount === totalCount && chunks.length > 1) {
          bridge.notify?.('success', `全员分批拓印完成（共 ${doneCount}/${totalCount} 人，分 ${chunks.length} 批）`);
        }
        renderNarrow();
        renderWideModal();
      }
    };

    const renderChannelStatusHtml = (outputMode, pendingList, state, isModal) => {
      const isExtra = outputMode === 'extra-api';
      const batchSize = getMainChatBatchSize(state);
      const badgeText = isExtra ? '⚡ 当前跟随：分神推演' : '✦ 当前跟随：随卷直出';
      const noteText = isExtra
        ? '每批最多 2 人分批拓印，紧凑元组省流'
        : '紧凑元组省流，日常剧情 0 输出';
      const cancelAct = isModal ? 'cancel-pending-modal' : 'cancel-pending';
      const retryAct = isModal ? 'retry-pending-modal' : 'retry-pending';
      const stopAct = isModal ? 'stop-batch-modal' : 'stop-batch';
      const queuedList = Array.isArray(state?.queuedMainTargets) ? state.queuedMainTargets : [];

      const tierSelectorHtml = !isExtra
        ? `<div class="dyw-dqyd-tier-group" role="group" aria-label="随正文每轮人数档位" data-dqyd-tier-group="1">
            <span class="dyw-dqyd-tier-label">每轮:</span>
            ${[1, 3, 6]
              .map(
                (sz) =>
                  `<button type="button" class="dyw-dqyd-tier-btn${batchSize === sz ? ' is-active' : ''}" data-dqyd-batch-size="${sz}" aria-pressed="${batchSize === sz}">${sz}人</button>`
              )
              .join('')}
          </div>`
        : '';

      const batchProgressHtml = localUi.batch.running
        ? `<div class="dyw-dqyd-batch-bar" data-dqyd-batch-progress="1">
            <span class="dyw-dqyd-batch-text">正在分批拓印 (${localUi.batch.completed}/${localUi.batch.total} · 第 ${localUi.batch.batchIndex}/${localUi.batch.totalBatches} 批：${esc(localUi.batch.currentNames.join('、'))})…</span>
            <button type="button" class="dyw-dqyd-btn is-danger" data-dqyd-act="${stopAct}"${localUi.batch.stopRequested ? ' disabled' : ''}>${localUi.batch.stopRequested ? '正在停止…' : '⏹ 停止批量'}</button>
          </div>`
        : '';

      const staged = pendingList.some(item => item.awaitingMainSend);
      const sending = pendingList.some(item => !item.awaitingMainSend && ['sending', 'settling'].includes(item.status));
      const retry = pendingList.find(item => item.status === 'retryable');
      const queuedOnly = pendingList.filter(item => item.status === 'queued');
      const showPending = sending || staged || Boolean(retry) || (!isExtra && (queuedOnly.length > 0 || queuedList.length > 0));
      const activeSlice = queuedList.slice(0, batchSize);
      const sliceNames = activeSlice.map((t) => t?.name).filter(Boolean).join('、');
      const pendingBannerText =
        queuedList.length > activeSlice.length
          ? `✦ 已挂入下轮待办队列（本轮 ${activeSlice.length} 人：${esc(sliceNames)} · 总余 ${queuedList.length} 人 · 档位 ${batchSize} 人/轮）`
          : activeSlice.length > 1
            ? `✦ 已挂入下轮待办（本轮 ${activeSlice.length} 人：${esc(sliceNames)} · 档位 ${batchSize} 人/轮）· 发消息随正文破限直出`
            : `✦ 已挂入下轮待办（${sliceNames ? `目标：${esc(sliceNames)}` : `${queuedOnly.length || pendingList.length} 项`}）· 发消息随正文破限直出`;

      const statusText = staged ? '已安排重试，发送下一条消息时会带上本次点名。'
        : sending ? '扫描已发出，正在等待回复或保存确认。'
        : retry ? esc(retry.lastError || '上次扫描未完成，档案未更新，可直接点击重试。')
        : pendingBannerText;
      const pendingOpsHtml = sending
        ? ''
        : `<div class="dyw-dqyd-pending-ops">
            ${retry ? `<button type="button" class="dyw-dqyd-btn is-primary" data-dqyd-act="${retryAct}" data-op="retry">重新扫描重试</button>` : ''}
            <button type="button" class="dyw-dqyd-btn" data-dqyd-act="${cancelAct}" data-op="cancel">取消待办</button>
          </div>`;
      const pendingHtml = showPending
        ? `<div class="dyw-dqyd-pending-bar" data-dqyd-pending-banner="1">
            <span class="dyw-dqyd-pending-text" role="status">${statusText}</span>
            ${pendingOpsHtml}
          </div>`
        : '';

      return `
        <div class="dyw-dqyd-mode-bar" data-dqyd-output-mode="${outputMode}" data-dqyd-batch-tier="${batchSize}">
          <span class="dyw-dqyd-mode-badge ${isExtra ? 'is-extra' : 'is-main'}">${badgeText}</span>
          ${tierSelectorHtml}
          <span class="dyw-dqyd-mode-note">${noteText}</span>
        </div>
        ${batchProgressHtml}
        ${pendingHtml}
      `;
    };

    const renderWideModal = (forceInitial = false) => {
      const bodyEl = localUi.modalBodyEl;
      if (!bodyEl || (!forceInitial && !bodyEl.isConnected)) return;
      const maskEl = bodyEl.closest?.('.nyp-widget-submodal-mask');
      const isMob = Boolean(currentCtx?.isMobileMode ?? bridge?.isMobile);
      const modeCls = isMob ? 'is-mobile-mode' : 'is-desktop-mode';
      if (maskEl) {
        maskEl.setAttribute('data-dqyd-mode', isMob ? 'mobile' : 'desktop');
      }
      const stat = bridge.getStatData() || {};
      const state = getLiveWidgetState(stat);
      const outputMode = getOutputMode();
      const isExtraMode = outputMode === 'extra-api';
      const pendingList = getPendingScanList();
      const targets = collectEligibleTargets(stat);
      const modalWidth = bodyEl.clientWidth || 0;
      const modalModeCls = getHostModeClasses(modalWidth);
      if (targets.length === 0) {
        bodyEl.innerHTML = `<div class="dyw-dqyd dyw-dqyd-modal is-modal-host ${modalModeCls}"><div class="dyw-dqyd-empty"><span class="dyw-dqyd-empty-title">暂无可析道躯目标</span><span class="dyw-dqyd-empty-desc">当前在场暂无符合条件的女性角色。</span></div></div>`;
        return;
      }
      const activeTarget =
        targets.find((t) => t.key === localUi.modalActiveKey) ||
        targets.find((t) => t.key === localUi.activeTargetKey) ||
        targets[0];
      localUi.modalActiveKey = activeTarget.key;
      const report = getEffectiveReport(activeTarget, state);
      const isFemaleUserTarget = activeTarget.side === 'user';
      const busy = localUi.scanning || localUi.batch.running;

      const rosterHtml = `<div class="dyw-dqyd-roster" role="tablist" aria-label="在场可解析众女切换">${targets
        .map(
          (t) =>
            `<button type="button" class="dyw-dqyd-roster-btn${t.key === activeTarget.key ? ' is-active' : ''}" data-dqyd-modal-target="${esc(t.key)}">${esc(t.name)}${t.side === 'user' ? '（本尊）' : ''}</button>`
        )
        .join('')}</div>`;

      const modalHeadOpsHtml = isExtraMode
        ? `<button type="button" class="dyw-dqyd-btn is-primary" data-dqyd-act="scan-single-modal"${busy ? ' disabled' : ''}>${busy ? '灵枢扫描中…' : '⚡ 分神即时推演'}</button>
           <button type="button" class="dyw-dqyd-btn is-jade" data-dqyd-act="scan-batch-modal"${busy ? ' disabled' : ''}>${localUi.batch.running ? `分批中 (${localUi.batch.completed}/${localUi.batch.total})` : '⚡ 全员分神推演'}</button>`
        : `<button type="button" class="dyw-dqyd-btn is-primary" data-dqyd-act="queue-single-modal">✦ 纳入下轮随正文</button>
           <button type="button" class="dyw-dqyd-btn is-jade" data-dqyd-act="scan-single-modal"${busy ? ' disabled' : ''}>${busy ? '静默扫描中…' : '⚡ 当场静默扫'}</button>
           <button type="button" class="dyw-dqyd-btn" data-dqyd-act="queue-batch-modal">✦ 众女纳入下轮</button>
           <button type="button" class="dyw-dqyd-btn" data-dqyd-act="scan-batch-modal"${busy ? ' disabled' : ''}>${localUi.batch.running ? `分批中 (${localUi.batch.completed}/${localUi.batch.total})` : '⚡ 众女静默扫'}</button>`;

      const modalEmptyOpsHtml = isExtraMode
        ? `<div class="dyw-dqyd-btn-row">
            <button type="button" class="dyw-dqyd-btn is-primary" data-dqyd-act="scan-single-modal"${busy ? ' disabled' : ''}>${busy ? '灵枢扫描中…' : '⚡ 分神即时推演'}</button>
           </div>`
        : `<div class="dyw-dqyd-btn-row">
            <button type="button" class="dyw-dqyd-btn is-primary" data-dqyd-act="queue-single-modal">✦ 纳入下轮随正文</button>
            <button type="button" class="dyw-dqyd-btn is-jade" data-dqyd-act="scan-single-modal"${busy ? ' disabled' : ''}>${busy ? '静默扫描中…' : '⚡ 当场静默扫'}</button>
           </div>`;

      bodyEl.innerHTML = `<div class="dyw-dqyd dyw-dqyd-modal is-modal-host ${modalModeCls}" data-dqyd-modal-active="${esc(activeTarget.key)}" data-dqyd-output-mode="${esc(outputMode)}">
        <div class="dyw-dqyd-head">
          <div class="dyw-dqyd-title-wrap">
            <span class="dyw-dqyd-title">道躯玉牒 · 玄牝灵枢详尽全览</span>
            <span class="dyw-dqyd-subtitle">当前查看 ${targets.length} 人${report?.updatedAt ? ` · ${esc(report.updatedAt)}` : ''}</span>
          </div>
          <div class="dyw-dqyd-head-ops">
            ${modalHeadOpsHtml}
          </div>
        </div>
        ${renderLegacyArchiveBannerHtml()}
        ${renderChannelStatusHtml(outputMode, pendingList, state, true)}
        ${rosterHtml}
        ${
          !report
            ? `${renderLiveMvuStripHtml(activeTarget, isFemaleUserTarget)}
               <div class="dyw-dqyd-empty">
                <span class="dyw-dqyd-empty-title">尚未拓印「${esc(activeTarget.name)}」的道躯灵脉</span>
                <span class="dyw-dqyd-empty-desc">${
                  isExtraMode
                    ? '上方已同步最新 MVU 态势，9 大部位默认留空待扫。点击下方按钮即可通过「⚡ 分神推演」独立模型立即解析 9 大部位开发度、秘戏法器、调教经历与玩法报告。'
                    : '上方已同步最新 MVU 态势，9 大部位默认留空待扫。可点击「✦ 纳入下轮随正文」在下次发消息时随主对话破限直出，或点击「⚡ 当场静默扫」立即解析。'
                }</span>
                ${modalEmptyOpsHtml}
              </div>`
            : `${renderPlaqueHtml(activeTarget, report, isFemaleUserTarget)}
               ${renderHighlightsHtml(report)}
               <div class="dyw-dqyd-modal-cols">
                 <div class="dyw-dqyd-modal-col">
                   <div class="dyw-dqyd-sec-head">
                     <span class="dyw-dqyd-sec-title">九大细分部位开发详评</span>
                     <span class="dyw-dqyd-sec-count">9 / 9 部位</span>
                   </div>
                   ${renderPartRowsHtml(report.parts || [], 'all', localUi.modalExpandedPartKey, true)}
                 </div>
                 <div class="dyw-dqyd-modal-col">
                   ${renderToysHtml(report)}
                   ${renderPlaysHtml(report)}
                   ${renderLogsAndExpHtml(report, isFemaleUserTarget)}
                 </div>
               </div>`
        }
      </div>`;
    };

    const openWideJadeRegister = () => {
      localUi.modalActiveKey = localUi.activeTargetKey;
      localUi.modalExpandedPartKey = '';
      let boundBodyEl = null;
      let boundClickHandler = null;
      let modalResizeObserver = null;
      bridge.openSubModal({
        title: '道躯玉牒 · 玄牝灵枢鉴',
        render(bodyEl) {
          localUi.modalBodyEl = bodyEl;
          boundBodyEl = bodyEl;
          if (typeof ResizeObserver === 'function') {
            try {
              modalResizeObserver = new ResizeObserver((entries) => {
                const entry = entries?.[0];
                const w = entry?.contentRect?.width || bodyEl.clientWidth || 0;
                syncContainerWidthClasses(bodyEl, w);
              });
              modalResizeObserver.observe(bodyEl);
            } catch (err) {
              console.warn('[daoqu-yudie] modal ResizeObserver failed:', err);
            }
          }
          const onModalClick = (ev) => {
            const path = typeof ev.composedPath === 'function' ? ev.composedPath() : [ev.target];
            const hit = path.find((n) => n && n.nodeType === 1 && n.getAttribute);
            if (!hit) return;
            const zoomCloseBtn = hit.closest?.('[data-dqyd-zoom-close]');
            if (zoomCloseBtn) {
              localUi.modalExpandedPartKey = '';
              if (!applyPartZoomInPlace(bodyEl, '', true)) renderWideModal();
              return;
            }
            const zoomBtn = hit.closest?.('[data-dqyd-zoom-part]');
            if (zoomBtn) {
              const partKey = zoomBtn.getAttribute('data-dqyd-zoom-part') || '';
              localUi.modalExpandedPartKey = localUi.modalExpandedPartKey === partKey ? '' : partKey;
              if (!applyPartZoomInPlace(bodyEl, localUi.modalExpandedPartKey, true)) renderWideModal();
              return;
            }
            const tierBtn = hit.closest?.('[data-dqyd-batch-size]');
            if (tierBtn) {
              const sz = Number(tierBtn.getAttribute('data-dqyd-batch-size'));
              void setMainChatBatchSize(sz);
              return;
            }
            const targetBtn = hit.closest?.('[data-dqyd-modal-target]');
            if (targetBtn) {
              const nextKey = targetBtn.getAttribute('data-dqyd-modal-target') || '';
              localUi.modalActiveKey = nextKey;
              localUi.activeTargetKey = nextKey;
              localUi.modalExpandedPartKey = '';
              localUi.expandedPartKey = '';
              setRememberedDqydTargetKey(resolveViewScopeKey(), nextKey);
              renderWideModal();
              renderNarrow();
              return;
            }
            const actBtn = hit.closest?.('[data-dqyd-act]');
            if (!actBtn) return;
            const act = actBtn.getAttribute('data-dqyd-act');
            const stat = bridge.getStatData() || {};
            const targets = collectEligibleTargets(stat);
            const curT = targets.find((t) => t.key === localUi.modalActiveKey) || targets[0];
            if (act === 'scan-single-modal' && curT) {
              void triggerScan('single', curT, targets);
            } else if (act === 'scan-batch-modal' && targets.length > 0) {
              void triggerScan('batch', curT, targets);
            } else if (act === 'stop-batch-modal') {
              stopBatchScan();
            } else if (act === 'queue-single-modal' && curT) {
              void queueScan('single', curT, targets);
            } else if (act === 'queue-batch-modal' && targets.length > 0) {
              void queueScan('batch', curT, targets);
            } else if (act === 'retry-pending-modal') {
              void retryPendingScan();
            } else if (act === 'cancel-pending-modal') {
              cancelPendingScans();
            }
          };
          boundClickHandler = onModalClick;
          bodyEl.addEventListener('click', onModalClick);
          renderWideModal(true);
        },
        onClose() {
          if (modalResizeObserver) {
            modalResizeObserver.disconnect();
            modalResizeObserver = null;
          }
          if (boundBodyEl && boundClickHandler) {
            boundBodyEl.removeEventListener('click', boundClickHandler);
          }
          if (boundBodyEl && localUi.modalBodyEl === boundBodyEl) {
            localUi.modalBodyEl = null;
          }
          boundBodyEl = null;
          boundClickHandler = null;
        },
      });
    };

    const renderNarrow = () => {
      const stat = bridge.getStatData() || {};
      const state = getLiveWidgetState(stat);
      const outputMode = getOutputMode();
      const isExtraMode = outputMode === 'extra-api';
      const pendingList = getPendingScanList();
      const targets = collectEligibleTargets(stat);
      const hostWidth = rootEl?.clientWidth || localUi.containerWidth || 0;
      if (hostWidth > 0) localUi.containerWidth = hostWidth;
      const modeCls = getHostModeClasses(hostWidth);

      if (targets.length === 0) {
        rootEl.innerHTML = `<div class="dyw-dqyd ${modeCls}" data-dqyd-output-mode="${esc(outputMode)}">${renderLegacyArchiveBannerHtml()}<div class="dyw-dqyd-empty"><span class="dyw-dqyd-empty-title">暂无可解析女性道躯</span><span class="dyw-dqyd-empty-desc">当前场景内尚无符合条件的女性角色。</span></div></div>`;
        return;
      }

      const activeTarget =
        targets.find((t) => t.key === localUi.activeTargetKey) || targets[0];
      localUi.activeTargetKey = activeTarget.key;
      const report = getEffectiveReport(activeTarget, state);
      const isFemaleUserTarget = activeTarget.side === 'user';
      const busy = localUi.scanning || localUi.batch.running;

      const rosterHtml =
        targets.length > 1
          ? `<div class="dyw-dqyd-roster" role="tablist" aria-label="在场可解析众女快切">${targets
              .map(
                (t) =>
                  `<button type="button" class="dyw-dqyd-roster-btn${t.key === activeTarget.key ? ' is-active' : ''}" data-dqyd-target="${esc(t.key)}">${esc(t.name)}${t.side === 'user' ? '（本尊）' : ''}</button>`
              )
              .join('')}</div>`
          : '';

      const narrowScanBtnsHtml = isExtraMode
        ? `<button type="button" class="dyw-dqyd-btn is-primary" data-dqyd-act="scan-single"${busy ? ' disabled' : ''}>${busy ? '扫描中…' : '⚡ 分神即时推演'}</button>
           <button type="button" class="dyw-dqyd-btn is-jade" data-dqyd-act="scan-batch"${busy ? ' disabled' : ''}>${localUi.batch.running ? `分批中 (${localUi.batch.completed}/${localUi.batch.total})` : '⚡ 全员分神推演'}</button>`
        : `<button type="button" class="dyw-dqyd-btn is-primary" data-dqyd-act="queue-single">✦ 纳入下轮随正文</button>
           <button type="button" class="dyw-dqyd-btn is-jade" data-dqyd-act="scan-single"${busy ? ' disabled' : ''}>${busy ? '静默扫描中…' : '⚡ 当场静默扫'}</button>
           <button type="button" class="dyw-dqyd-btn" data-dqyd-act="queue-batch">✦ 众女纳入下轮</button>
           <button type="button" class="dyw-dqyd-btn" data-dqyd-act="scan-batch"${busy ? ' disabled' : ''}>${localUi.batch.running ? `分批中 (${localUi.batch.completed}/${localUi.batch.total})` : '⚡ 众女静默扫'}</button>`;

      const emptyActionBtnsHtml = isExtraMode
        ? `<div class="dyw-dqyd-btn-row">
            <button type="button" class="dyw-dqyd-btn is-primary" data-dqyd-act="scan-single"${busy ? ' disabled' : ''}>${busy ? '灵枢扫描中…' : '⚡ 分神即时推演'}</button>
          </div>`
        : `<div class="dyw-dqyd-btn-row">
            <button type="button" class="dyw-dqyd-btn is-primary" data-dqyd-act="queue-single">✦ 纳入下轮随正文</button>
            <button type="button" class="dyw-dqyd-btn is-jade" data-dqyd-act="scan-single"${busy ? ' disabled' : ''}>${busy ? '静默扫描中…' : '⚡ 当场静默扫'}</button>
          </div>`;

      let subViewHtml = '';
      if (!report) {
        subViewHtml = `
          ${renderLiveMvuStripHtml(activeTarget, isFemaleUserTarget)}
          <div class="dyw-dqyd-empty" data-dqyd-empty="1">
            <span class="dyw-dqyd-empty-title">尚未拓印「${esc(activeTarget.name)}」的道躯灵脉</span>
            <span class="dyw-dqyd-empty-desc">${
              isExtraMode
                ? '上方已同步最新 MVU 态势，9 大部位初始留空。点击下方「⚡ 分神即时推演」即可由独立模型静默解析全维度报告。'
                : '上方已同步最新 MVU 态势，9 大部位初始留空。可点击「✦ 纳入下轮随正文」随下轮主对话破限直出，或点击「⚡ 当场静默扫」立即解析。'
            }</span>
            ${emptyActionBtnsHtml}
          </div>`;
      } else {
        let tabBody = '';
        if (localUi.activeTab === 'parts') {
          const filters = [
            { id: 'all', label: '全部 (9)' },
            { id: 'upper', label: '上躯 (3)' },
            { id: 'core', label: '核心 (4)' },
            { id: 'limbs', label: '肢体后庭 (2)' },
          ];
          tabBody = `
            ${renderHighlightsHtml(report)}
            <div class="dyw-dqyd-filter-row" role="group" aria-label="部位分组筛选">
              ${filters
                .map(
                  (f) =>
                    `<button type="button" class="dyw-dqyd-filter-btn${localUi.partGroup === f.id ? ' is-active' : ''}" data-dqyd-part-group="${f.id}">${f.label}</button>`
                )
                .join('')}
            </div>
            ${renderPartRowsHtml(report.parts || [], localUi.partGroup, localUi.expandedPartKey, false)}
          `;
        } else if (localUi.activeTab === 'toys') {
          tabBody = renderToysHtml(report);
        } else if (localUi.activeTab === 'logs') {
          tabBody = renderLogsAndExpHtml(report, isFemaleUserTarget);
        } else {
          tabBody = renderPlaysHtml(report);
        }

        subViewHtml = `
          ${renderPlaqueHtml(activeTarget, report, isFemaleUserTarget)}
          <div class="dyw-dqyd-tabs" role="tablist" aria-label="道躯玉牒子视图">
            <button type="button" class="dyw-dqyd-tab${localUi.activeTab === 'parts' ? ' is-active' : ''}" data-dqyd-tab="parts" role="tab" aria-selected="${localUi.activeTab === 'parts'}">部位开发</button>
            <button type="button" class="dyw-dqyd-tab${localUi.activeTab === 'toys' ? ' is-active' : ''}" data-dqyd-tab="toys" role="tab" aria-selected="${localUi.activeTab === 'toys'}">秘戏法器</button>
            <button type="button" class="dyw-dqyd-tab${localUi.activeTab === 'logs' ? ' is-active' : ''}" data-dqyd-tab="logs" role="tab" aria-selected="${localUi.activeTab === 'logs'}">调教经历</button>
            <button type="button" class="dyw-dqyd-tab${localUi.activeTab === 'plays' ? ' is-active' : ''}" data-dqyd-tab="plays" role="tab" aria-selected="${localUi.activeTab === 'plays'}">解锁玩法</button>
          </div>
          ${tabBody}
        `;
      }

      rootEl.innerHTML = `<div class="dyw-dqyd ${modeCls}" data-dqyd-active-target="${esc(activeTarget.key)}" data-dqyd-output-mode="${esc(outputMode)}">
        <div class="dyw-dqyd-head">
          <div class="dyw-dqyd-title-wrap">
            <span class="dyw-dqyd-title">道躯玉牒 · 玄牝灵枢鉴</span>
            <span class="dyw-dqyd-subtitle">当前查看 ${targets.length} 人 · 私有玉牒隔离存储</span>
          </div>
          <div class="dyw-dqyd-head-ops">
            <button type="button" class="dyw-dqyd-btn" data-dqyd-act="open-wide" title="在大屏双栏玉牒中纵览全部指标">⤢ 展开详尽玉牒</button>
          </div>
        </div>
        ${renderLegacyArchiveBannerHtml()}
        ${renderChannelStatusHtml(outputMode, pendingList, state, false)}
        ${rosterHtml}
        <div class="dyw-dqyd-scanbar">
          <input type="text" class="dyw-dqyd-focus-inp" data-dqyd-focus-input="1" value="${esc(localUi.scanFocusNote)}" placeholder="选填扫描侧重（如：核查新穿戴法器/神魂沉沦）…" aria-label="补充扫描解析侧重" />
          ${narrowScanBtnsHtml}
        </div>
        ${subViewHtml}
        <div class="dyw-dqyd-foot-note">
          <span>${esc(report?.updatedAt || '尚未拓印，等待首次扫描')}</span>
          ${
            report
              ? `<button type="button" class="dyw-dqyd-btn" data-dqyd-act="clear-current" title="清空当前角色玉牒以测试空态或重新拓印">重置当前卷</button>`
              : ''
          }
        </div>
      </div>`;
    };

    const onClick = (ev) => {
      const path = typeof ev.composedPath === 'function' ? ev.composedPath() : [ev.target];
      const hit = path.find((n) => n && n.nodeType === 1 && n.getAttribute);
      if (!hit) return;

      const legacyBtn = hit.closest?.('[data-dqyd-legacy-choice]');
      if (legacyBtn) {
        if (legacyBtn.disabled) return;
        const choice = legacyBtn.getAttribute('data-dqyd-legacy-choice') || '';
        if (choice === 'defer') {
          localUi.legacyDeferred = true;
          void bridge.resolveLegacyArchiveChoice?.('defer');
          renderNarrow();
          renderWideModal();
          return;
        }
        const allLegacyBtns = [...rootEl.querySelectorAll('[data-dqyd-legacy-choice]')];
        allLegacyBtns.forEach((b) => {
          b.disabled = true;
        });
        void (async () => {
          try {
            const res = await bridge.resolveLegacyArchiveChoice?.(choice);
            if (res?.ok) {
              localUi.legacyDeferred = false;
              renderNarrow();
              renderWideModal();
            }
          } finally {
            allLegacyBtns.forEach((b) => {
              if (b.isConnected) b.disabled = false;
            });
          }
        })();
        return;
      }

      const retrySyncBtn = hit.closest?.('[data-dqyd-retry-sync]');
      if (retrySyncBtn) {
        if (retrySyncBtn.disabled || !localUi.recoverableSnap) return;
        retrySyncBtn.disabled = true;
        void (async () => {
          try {
            const pf = getLiveParallelState();
            const res = await syncWidgetStateToParallelFloor(pf, localUi.recoverableSnap, bridge);
            if (res?.ok) {
              localUi.recoverableSnap = null;
              bridge.notify?.('success', '已成功补存道躯玉牒当层快照');
              renderNarrow();
              renderWideModal();
            }
          } finally {
            if (retrySyncBtn.isConnected) retrySyncBtn.disabled = false;
          }
        })();
        return;
      }

      const zoomCloseBtn = hit.closest?.('[data-dqyd-zoom-close]');
      if (zoomCloseBtn) {
        localUi.expandedPartKey = '';
        if (!applyPartZoomInPlace(rootEl, '', false)) renderNarrow();
        return;
      }

      const zoomBtn = hit.closest?.('[data-dqyd-zoom-part]');
      if (zoomBtn) {
        const partKey = zoomBtn.getAttribute('data-dqyd-zoom-part') || '';
        localUi.expandedPartKey = localUi.expandedPartKey === partKey ? '' : partKey;
        if (!applyPartZoomInPlace(rootEl, localUi.expandedPartKey, false)) renderNarrow();
        return;
      }

      const tierBtn = hit.closest?.('[data-dqyd-batch-size]');
      if (tierBtn) {
        const sz = Number(tierBtn.getAttribute('data-dqyd-batch-size'));
        void setMainChatBatchSize(sz);
        return;
      }

      const targetBtn = hit.closest?.('[data-dqyd-target]');
      if (targetBtn) {
        const nextKey = targetBtn.getAttribute('data-dqyd-target') || '';
        localUi.activeTargetKey = nextKey;
        localUi.expandedPartKey = '';
        setRememberedDqydTargetKey(resolveViewScopeKey(), nextKey);
        renderNarrow();
        return;
      }

      const tabBtn = hit.closest?.('[data-dqyd-tab]');
      if (tabBtn) {
        localUi.activeTab = tabBtn.getAttribute('data-dqyd-tab') || 'parts';
        renderNarrow();
        return;
      }

      const grpBtn = hit.closest?.('[data-dqyd-part-group]');
      if (grpBtn) {
        localUi.partGroup = grpBtn.getAttribute('data-dqyd-part-group') || 'all';
        localUi.expandedPartKey = '';
        if (!applyPartGroupFilterInPlace(rootEl, localUi.partGroup)) renderNarrow();
        return;
      }

      const actBtn = hit.closest?.('[data-dqyd-act]');
      if (!actBtn) return;
      const act = actBtn.getAttribute('data-dqyd-act');
      const stat = bridge.getStatData() || {};
      const targets = collectEligibleTargets(stat);
      const curT = targets.find((t) => t.key === localUi.activeTargetKey) || targets[0];

      if (act === 'open-wide') {
        openWideJadeRegister();
      } else if (act === 'queue-single' && curT) {
        void queueScan('single', curT, targets);
      } else if (act === 'queue-batch' && targets.length > 0) {
        void queueScan('batch', curT, targets);
      } else if (act === 'retry-pending') {
        void retryPendingScan();
      } else if (act === 'cancel-pending') {
        cancelPendingScans();
      } else if (act === 'stop-batch') {
        stopBatchScan();
      } else if (act === 'scan-single' && curT) {
        void triggerScan('single', curT, targets);
      } else if (act === 'scan-batch' && targets.length > 0) {
        void triggerScan('batch', curT, targets);
      } else if (act === 'clear-current' && curT) {
        const stamp = Date.now();
        const beforeClear = bridge.getWidgetState?.() || {};
        bridge.setWidgetState((prev) => {
          const cur = prev && typeof prev === 'object' ? prev : {};
          const nextReports = { ...(cur.reports || {}) };
          delete nextReports[curT.key];
          const nextCleared = { ...(cur.clearedKeys || {}), [curT.key]: true };
          return { ...cur, reports: nextReports, clearedKeys: nextCleared, pfSyncStamp: stamp };
        });
        void (async () => {
          const syncRes = await pushStateToParallelFloor(bridge.getWidgetState?.() || {}, stat);
          if (!syncRes?.ok && !syncRes?.passthrough) {
            bridge.setWidgetState(() => beforeClear);
          }
          renderNarrow();
          renderWideModal();
        })();
      }
    };

    const onInput = (ev) => {
      const origin = typeof ev.composedPath === 'function' ? ev.composedPath()[0] : ev.target;
      if (origin && origin.getAttribute?.('data-dqyd-focus-input') === '1') {
        localUi.scanFocusNote = String(origin.value || '');
      }
    };

    // 酒馆实机防抢键隔离：拦截输入框按键冒泡（显式放行 Escape 给四层关闭栈），并做好中文 IME 组合态防护
    const onKeyDown = (ev) => {
      const origin = typeof ev.composedPath === 'function' ? ev.composedPath()[0] : ev.target;
      const tag = String(origin?.tagName || '').toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
        if (ev.key !== 'Escape') {
          ev.stopPropagation();
        }
        if (ev.key === 'Enter' && origin?.getAttribute?.('data-dqyd-focus-input') === '1') {
          if (ev.isComposing || ev.keyCode === 229) return;
          ev.preventDefault();
          const stat = bridge.getStatData() || {};
          const targets = collectEligibleTargets(stat);
          const curT = targets.find((t) => t.key === localUi.activeTargetKey) || targets[0];
          if (curT) {
            if (getOutputMode() === 'extra-api') {
              void triggerScan('single', curT, targets);
            } else {
              void queueScan('single', curT, targets);
            }
          }
        }
      }
    };
    const onKeyStop = (ev) => {
      const origin = typeof ev.composedPath === 'function' ? ev.composedPath()[0] : ev.target;
      const tag = String(origin?.tagName || '').toUpperCase();
      if ((tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') && ev.key !== 'Escape') {
        ev.stopPropagation();
      }
    };

    rootEl.addEventListener('click', onClick);
    rootEl.addEventListener('input', onInput);
    rootEl.addEventListener('keydown', onKeyDown);
    rootEl.addEventListener('keyup', onKeyStop);
    rootEl.addEventListener('keypress', onKeyStop);

    rootEl.__dqydRender = (nextCtx, nextBridge) => {
      if (nextBridge && typeof nextBridge === 'object') {
        bridge = nextBridge;
      }
      if (nextCtx && typeof nextCtx === 'object') {
        currentCtx = nextCtx;
      }
      localUi.legacyDeferred = false;
      // update() 焦点保护：玩家正在输入框打字或中文拼字时，跳过整节点重绘避免焦点丢失
      const rootNode = typeof rootEl.getRootNode === 'function' ? rootEl.getRootNode() : document;
      const activeEl = rootNode && 'activeElement' in rootNode ? rootNode.activeElement : null;
      if (
        activeEl &&
        rootEl.contains(activeEl) &&
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(String(activeEl.tagName || '').toUpperCase())
      ) {
        return;
      }
      if (currentCtx?.side === 'user') {
        const s = bridge.getStatData() || {};
        const hName = String(unwrap(s?.主角?.姓名) || '主角').trim();
        if (!localUi.activeTargetKey || localUi.activeTargetKey.startsWith('user::')) {
          localUi.activeTargetKey = `user::${hName}`;
        }
      } else if (currentCtx?.side === 'char') {
        const hostChar = String(currentCtx?.charName || currentCtx?.targetCharName || '').trim();
        if (
          hostChar &&
          (currentCtx?.charActivated === true ||
            hostChar !== localUi.lastHostCharName ||
            !localUi.activeTargetKey)
        ) {
          localUi.lastHostCharName = hostChar;
          localUi.activeTargetKey = `char::${hostChar}`;
          localUi.modalActiveKey = `char::${hostChar}`;
        }
      }
      renderNarrow();
      renderWideModal();
    };

    let rootResizeObserver = null;
    if (typeof ResizeObserver === 'function' && rootEl && typeof rootEl === 'object') {
      try {
        rootResizeObserver = new ResizeObserver((entries) => {
          const entry = entries?.[0];
          const w = entry?.contentRect?.width || rootEl.clientWidth || 0;
          if (w > 0) {
            localUi.containerWidth = w;
            syncContainerWidthClasses(rootEl, w);
          }
        });
        rootResizeObserver.observe(rootEl);
      } catch (err) {
        console.warn('[daoqu-yudie] root ResizeObserver failed:', err);
      }
    }

    renderNarrow();

    return () => {
      if (rootResizeObserver) {
        rootResizeObserver.disconnect();
        rootResizeObserver = null;
      }
      rootEl.removeEventListener('click', onClick);
      rootEl.removeEventListener('input', onInput);
      rootEl.removeEventListener('keydown', onKeyDown);
      rootEl.removeEventListener('keyup', onKeyStop);
      rootEl.removeEventListener('keypress', onKeyStop);
      delete rootEl.__dqydRender;
    };
  },

  update(rootEl, nextBridge, ctx) {
    if (typeof rootEl?.__dqydRender === 'function') {
      rootEl.__dqydRender(ctx, nextBridge);
    }
  },
};
