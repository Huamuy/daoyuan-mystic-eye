/**
 * 《道渊 5.5》淫纹全系气运二级菜单插件：绯印灵契（Char + User 双端标准单文件 ES Module）
 *
 * 特性：
 *  - 零外部依赖，纯浏览器原生 ES6+ `export default { ... }`，兼容 daoyuan-mystic-eye v1.3.0 与工坊热挂载
 *  - 8 项原卡标准气运全量门控（兼容 `真·` 前缀并自动排除被压制项）：
 *      淫纹刻印 / 淫纹画家 / 强制着装 / 淫纹诅咒 / 淫纹共鸣 / 血脉污染 / 精液印记 / 爱液作画
 *  - 收录图鉴全部 32 枚常规淫纹 + 第 33 枚天命专属「淫纹诅咒」，全套 33 枚内置去底透明发光 WebP 符印（144×120 Retina 独立内嵌）
 *  - 常规达成条件后严格单枚永久不可逆；女主自身持「淫纹刻印/淫纹画家」可无门槛自铭1枚永久淫纹；
 *    男主「强制着装」可无门槛添加/覆写单枚；「精液印记（满10枚）」与「爱液作画（连续高潮3次）」支持无上限破限叠加、替换与消除常规淫纹
 *  - 女主「淫纹共鸣」自动聚合本插件已刻与 stat_data 野生持纹女修，支持快感共享与隔空交合
 *  - 「血脉污染」保留原效果，展示并同步已受污染的作用对象名录
 *  - SillyTavern 实机零演示污染短路 + `floorNum >= Number(meta.messageId)` 级联楼层回滚
 *  - 全面继承 `--nyp-*` 四套深浅主题令牌，显式双端类、零裸视口媒体查询、全字号 >= 12px、移动端零 backdrop-filter
 */
const WIDGET_ID = 'feiyin-lingqi';

const unwrapFeiyinVal = (v) =>
  Array.isArray(v) && v.length === 2 && typeof v[1] === 'string' ? v[0] : v;

const isPetOrUnknownFeiyinEntity = (stat, name, obj) => {
  const cleanName = String(name || '').trim();
  if (cleanName && /^(?:身份不明|未知|神秘人|无名氏?|\?+|？+)$/.test(cleanName)) return true;
  const petBucket = unwrapFeiyinVal(stat?.灵宠);
  if (cleanName && petBucket && typeof petBucket === 'object' && Object.prototype.hasOwnProperty.call(petBucket, cleanName)) {
    return true;
  }
  if (obj && typeof obj === 'object') {
    const race = String(unwrapFeiyinVal(obj.种族) || '').trim();
    const role = String(unwrapFeiyinVal(obj.身份) || unwrapFeiyinVal(obj.关系) || unwrapFeiyinVal(obj.头衔) || '').trim();
    if (/(?:灵宠|灵兽|妖兽|异兽|神兽|凶兽|仙禽|灵禽|兽族|妖宠|宠物)/.test(`${race} ${role}`)) {
      return true;
    }
    if (/身份不明|未知身份/.test(role)) {
      return true;
    }
  }
  return false;
};

const resolveFeiyinParallelFloorState = (rootEl, ctx, bridge) => {
  try {
    const fromWrap =
      rootEl?.closest?.('.nyp-wrap')?.__nypGetParallelFloorState?.() ||
      rootEl?.getRootNode?.()?.querySelector?.('.nyp-wrap')?.__nypGetParallelFloorState?.() ||
      null;
    if (fromWrap && typeof fromWrap === 'object') return fromWrap;
  } catch (err) {
    console.warn('[feiyin-lingqi] __nypGetParallelFloorState failed:', err);
  }
  try {
    const fromHostDeps = ctx?.hostDeps?.getFateState?.()?.parallelFloorState;
    if (fromHostDeps && typeof fromHostDeps === 'object') return fromHostDeps;
  } catch (err) {
    console.warn('[feiyin-lingqi] hostDeps.getFateState failed:', err);
  }
  if (ctx?.fateState?.parallelFloorState && typeof ctx.fateState.parallelFloorState === 'object') {
    return ctx.fateState.parallelFloorState;
  }
  try {
    const fromBridge = bridge?.getFateState?.()?.parallelFloorState;
    if (fromBridge && typeof fromBridge === 'object') return fromBridge;
  } catch (err) {
    console.warn('[feiyin-lingqi] bridge.getFateState failed:', err);
  }
  return null;
};

const pickFeiyinParallelSnapshot = (st) => {
  if (!st || typeof st !== 'object') return null;
  try {
    return JSON.parse(
      JSON.stringify({
        seededVersion: st.seededVersion || 'v1',
        contracts: st.contracts && typeof st.contracts === 'object' ? st.contracts : {},
        heroState: st.heroState && typeof st.heroState === 'object' ? st.heroState : { crests: [] },
        bloodlineTargets: Array.isArray(st.bloodlineTargets) ? st.bloodlineTargets : [],
        lastKnownChatId: String(st.lastKnownChatId || ''),
        lastKnownFloor: Number.isFinite(Number(st.lastKnownFloor)) ? Number(st.lastKnownFloor) : 0,
        lastUpdatedAt: Number(st.lastUpdatedAt || Date.now()),
      })
    );
  } catch (err) {
    console.warn('[feiyin-lingqi] pickFeiyinParallelSnapshot failed:', err);
    return null;
  }
};

const syncFeiyinStateToParallelFloor = (pf, st) => {
  if (!pf || typeof pf !== 'object') return;
  const snapshot = pickFeiyinParallelSnapshot(st);
  if (!snapshot) return;
  try {
    if (!pf.qiyun || typeof pf.qiyun !== 'object') {
      pf.qiyun = { schemaVersion: 1, trackers: {}, widgets: {}, floorScene: { qiyunFx: [], charStates: [] } };
    }
    if (!pf.qiyun.widgets || typeof pf.qiyun.widgets !== 'object' || Array.isArray(pf.qiyun.widgets)) {
      pf.qiyun.widgets = {};
    }
    pf.qiyun.widgets[WIDGET_ID] = snapshot;
  } catch (err) {
    console.warn('[feiyin-lingqi] local pf.qiyun.widgets update failed:', err);
  }
  if (typeof pf.ingestReplyXmlAndPatch === 'function') {
    try {
      const pending = pf.ingestReplyXmlAndPatch(
        {
          dyPatch: {
            found: true,
            ops: [{ op: 'add', path: `/qiyun/widgets/${WIDGET_ID}`, value: snapshot }],
          },
        },
        { channel: 'ui-action', force: true }
      );
      if (pending && typeof pending.catch === 'function') {
        pending.catch((err) => {
          console.warn('[feiyin-lingqi] parallel floor patch sync failed:', err);
        });
      }
    } catch (err) {
      console.warn('[feiyin-lingqi] parallel floor patch sync threw:', err);
    }
  }
};

export default {
  id: 'feiyin-lingqi',
  version: '1.0.3',
  title: '绯印灵契',
  icon: '纹',
  side: 'both',
  matchMode: 'any',
  matchFortunes: [
    '淫纹刻印',
    '淫纹画家',
    '强制着装',
    '淫纹诅咒',
    '淫纹共鸣',
    '血脉污染',
    '精液印记',
    '爱液作画',
  ],
  supersedeBuiltin: false,
  foldUserHeaderBlocks: true,

  canShow(ctx) {
    const unwrap = (v) =>
      Array.isArray(v) && v.length === 2 && typeof v[1] === 'string' ? v[0] : v;
    const isFemale = (rawGender, rawObj, isDaoLv = false) => {
      const g = String(unwrap(rawGender) || unwrap(rawObj?.性别) || '').trim();
      if (g) {
        if (g.includes('女') || g.includes('雌') || g.includes('坤')) return true;
        if (g.includes('男') || g.includes('雄') || g.includes('乾')) return false;
      }
      const desc = `${String(unwrap(rawObj?.状态) || '')} ${String(unwrap(rawObj?.外观) || '')} ${String(unwrap(rawObj?.描述) || '')}`;
      if (/性转女|女体|化女/.test(desc)) return true;
      if (isDaoLv && (!g || g === '未知')) return true;
      return false;
    };

    const side = String(ctx?.side || 'prompt');
    const heroIsFemale = isFemale(ctx?.heroGender, ctx?.statData?.主角, false);
    const activeFn = typeof ctx?.isFortuneActive === 'function' ? ctx.isFortuneActive : () => false;
    const debugForce = Boolean(ctx?.debugForceUnlock);

    const hasKeyin = activeFn('淫纹刻印');
    const hasPainter = activeFn('淫纹画家');
    const hasForcedGarment = activeFn('强制着装');
    const hasCurse = activeFn('淫纹诅咒');
    const hasResonance = activeFn('淫纹共鸣');
    const hasBloodline = activeFn('血脉污染');
    const hasSemenMark = activeFn('精液印记');
    const hasLoveJuice = activeFn('爱液作画');

    if (side === 'char') {
      if (ctx?.isSpiritPet) return false;
      if (isPetOrUnknownFeiyinEntity(ctx?.statData, ctx?.charName, ctx?.charData)) return false;
      const daoLvBucket = unwrap(ctx?.statData?.道侣);
      const isDaoLvChar = Boolean(
        ctx?.charName &&
          daoLvBucket &&
          typeof daoLvBucket === 'object' &&
          Object.prototype.hasOwnProperty.call(daoLvBucket, ctx.charName)
      );
      if (ctx?.charData || ctx?.charName || ctx?.charGender) {
        const targetIsFemale = isFemale(ctx?.charGender, ctx?.charData, isDaoLvChar);
        if (!targetIsFemale) {
          // 道渊伦理净化红线：男主严禁对直男 NPC 解锁绯印绘刻面板；仅女主视角且显式激活「淫纹画家」时允许对男修绘刻
          return heroIsFemale && hasPainter;
        }
        return (
          debugForce ||
          hasKeyin ||
          hasPainter ||
          hasSemenMark ||
          hasLoveJuice ||
          (!heroIsFemale && hasForcedGarment)
        );
      }
      return (
        debugForce ||
        hasKeyin ||
        hasPainter ||
        hasSemenMark ||
        hasLoveJuice ||
        (!heroIsFemale && hasForcedGarment)
      );
    }

    if (side === 'user') {
      if (heroIsFemale) {
        return (
          debugForce ||
          hasCurse ||
          hasResonance ||
          hasBloodline ||
          hasKeyin ||
          hasPainter ||
          hasLoveJuice
        );
      }
      // 主角为男性时，仅在显式持有有效 血脉污染 时于右栏展示作用对象名录
      return hasBloodline;
    }

    // side === 'prompt'
    return (
      debugForce ||
      hasKeyin ||
      hasPainter ||
      hasForcedGarment ||
      hasCurse ||
      hasResonance ||
      hasBloodline ||
      hasSemenMark ||
      hasLoveJuice
    );
  },

  css: `
    .dyw-fylq,
    .dyw-fylq *,
    .dyw-fylq-modal,
    .dyw-fylq-modal * {
      box-sizing: border-box;
      min-width: 0;
      max-width: 100%;
    }

    /* 桌面端图鉴弹窗尺寸（显式双端类，零裸视口媒体查询） */
    .nyp-wrap.is-desktop-mode ~ .nyp-widget-submodal-mask[data-widget-submodal="feiyin-lingqi"] .nyp-widget-submodal-card,
    .is-desktop-mode .nyp-widget-submodal-mask[data-widget-submodal="feiyin-lingqi"] .nyp-widget-submodal-card,
    .nyp-widget-submodal-mask[data-widget-submodal="feiyin-lingqi"][data-fylq-mode="desktop"] .nyp-widget-submodal-card {
      width: min(96%, 880px);
      max-width: 880px;
      height: min(90%, 660px);
      max-height: 90%;
    }
    .nyp-wrap.is-desktop-mode ~ .nyp-widget-submodal-mask[data-widget-submodal="feiyin-lingqi"] .nyp-widget-submodal-body,
    .is-desktop-mode .nyp-widget-submodal-mask[data-widget-submodal="feiyin-lingqi"] .nyp-widget-submodal-body,
    .nyp-widget-submodal-mask[data-widget-submodal="feiyin-lingqi"][data-fylq-mode="desktop"] .nyp-widget-submodal-body {
      padding: 12px 14px 14px;
      overflow-y: auto;
      overflow-x: hidden;
    }

    /* 移动端全层级禁用 backdrop-filter，保证流畅滚动与 6/6 护栏合规 */
    .nyp-wrap.is-mobile-mode ~ .nyp-widget-submodal-mask[data-widget-submodal="feiyin-lingqi"],
    .is-mobile-mode .nyp-widget-submodal-mask[data-widget-submodal="feiyin-lingqi"],
    .nyp-widget-submodal-mask[data-widget-submodal="feiyin-lingqi"][data-fylq-mode="mobile"],
    .is-mobile-mode .dyw-fylq,
    .is-mobile-mode .dyw-fylq *,
    .dyw-fylq.is-mobile-mode,
    .dyw-fylq.is-mobile-mode *,
    .is-mobile-mode .dyw-fylq-modal,
    .is-mobile-mode .dyw-fylq-modal *,
    .dyw-fylq-modal.is-mobile-mode,
    .dyw-fylq-modal.is-mobile-mode * {
      backdrop-filter: none !important;
      -webkit-backdrop-filter: none !important;
    }
    .nyp-wrap.is-mobile-mode ~ .nyp-widget-submodal-mask[data-widget-submodal="feiyin-lingqi"],
    .is-mobile-mode .nyp-widget-submodal-mask[data-widget-submodal="feiyin-lingqi"],
    .nyp-widget-submodal-mask[data-widget-submodal="feiyin-lingqi"][data-fylq-mode="mobile"] {
      background: rgba(10, 8, 12, 0.88);
    }

    /* Ornate Gilded WebKit Scrollbars (auto width, recessed jade rail, champagne-gold finials) */
    .dyw-fylq,
    .dyw-fylq *,
    .dyw-fylq-modal,
    .dyw-fylq-modal *,
    .nyp-widget-submodal-mask[data-widget-submodal="feiyin-lingqi"] .nyp-widget-submodal-body {
      scrollbar-width: auto;
    }
    .dyw-fylq::-webkit-scrollbar,
    .dyw-fylq *::-webkit-scrollbar,
    .dyw-fylq-modal::-webkit-scrollbar,
    .dyw-fylq-modal *::-webkit-scrollbar,
    .nyp-widget-submodal-mask[data-widget-submodal="feiyin-lingqi"] .nyp-widget-submodal-body::-webkit-scrollbar {
      width: 12px;
      height: 12px;
      background: transparent;
    }
    .dyw-fylq::-webkit-scrollbar-track,
    .dyw-fylq *::-webkit-scrollbar-track,
    .dyw-fylq-modal::-webkit-scrollbar-track,
    .dyw-fylq-modal *::-webkit-scrollbar-track,
    .nyp-widget-submodal-mask[data-widget-submodal="feiyin-lingqi"] .nyp-widget-submodal-body::-webkit-scrollbar-track {
      background: rgba(8, 18, 16, 0.72);
      border: 1px solid rgba(214, 186, 128, 0.28);
      border-radius: 999px;
      margin: 2px 0;
    }
    .dyw-fylq::-webkit-scrollbar-thumb,
    .dyw-fylq *::-webkit-scrollbar-thumb,
    .dyw-fylq-modal::-webkit-scrollbar-thumb,
    .dyw-fylq-modal *::-webkit-scrollbar-thumb,
    .nyp-widget-submodal-mask[data-widget-submodal="feiyin-lingqi"] .nyp-widget-submodal-body::-webkit-scrollbar-thumb {
      background: linear-gradient(180deg, #e8cb8e 0%, #c69f59 100%);
      border-radius: 999px;
      border: 2px solid transparent;
      background-clip: content-box;
      min-height: 28px;
    }
    .dyw-fylq::-webkit-scrollbar-thumb:hover,
    .dyw-fylq *::-webkit-scrollbar-thumb:hover,
    .dyw-fylq-modal::-webkit-scrollbar-thumb:hover,
    .dyw-fylq-modal *::-webkit-scrollbar-thumb:hover,
    .nyp-widget-submodal-mask[data-widget-submodal="feiyin-lingqi"] .nyp-widget-submodal-body::-webkit-scrollbar-thumb:hover {
      background: linear-gradient(180deg, #f5deb0 0%, #d9b26a 100%);
      border: 2px solid transparent;
      background-clip: content-box;
    }
    .dyw-fylq::-webkit-scrollbar-button:single-button:vertical:decrement,
    .dyw-fylq *::-webkit-scrollbar-button:single-button:vertical:decrement,
    .dyw-fylq-modal::-webkit-scrollbar-button:single-button:vertical:decrement,
    .dyw-fylq-modal *::-webkit-scrollbar-button:single-button:vertical:decrement,
    .nyp-widget-submodal-mask[data-widget-submodal="feiyin-lingqi"] .nyp-widget-submodal-body::-webkit-scrollbar-button:single-button:vertical:decrement {
      display: block;
      height: 12px;
      width: 12px;
      background-color: transparent;
      background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12'%3E%3Cpath d='M6 2.2 L10.6 9.5 H1.4 Z' fill='%23c8ad75'/%3E%3C/svg%3E");
      background-repeat: no-repeat;
      background-position: center;
      background-size: 9px 7px;
    }
    .dyw-fylq::-webkit-scrollbar-button:single-button:vertical:increment,
    .dyw-fylq *::-webkit-scrollbar-button:single-button:vertical:increment,
    .dyw-fylq-modal::-webkit-scrollbar-button:single-button:vertical:increment,
    .dyw-fylq-modal *::-webkit-scrollbar-button:single-button:vertical:increment,
    .nyp-widget-submodal-mask[data-widget-submodal="feiyin-lingqi"] .nyp-widget-submodal-body::-webkit-scrollbar-button:single-button:vertical:increment {
      display: block;
      height: 12px;
      width: 12px;
      background-color: transparent;
      background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12'%3E%3Cpath d='M1.4 2.5 H10.6 L6 9.8 Z' fill='%23c8ad75'/%3E%3C/svg%3E");
      background-repeat: no-repeat;
      background-position: center;
      background-size: 9px 7px;
    }
    .dyw-fylq::-webkit-scrollbar-corner,
    .dyw-fylq *::-webkit-scrollbar-corner,
    .dyw-fylq-modal::-webkit-scrollbar-corner,
    .dyw-fylq-modal *::-webkit-scrollbar-corner,
    .nyp-widget-submodal-mask[data-widget-submodal="feiyin-lingqi"] .nyp-widget-submodal-body::-webkit-scrollbar-corner {
      background: transparent;
    }
    .nyp-wrap.is-mobile-mode ~ .nyp-widget-submodal-mask[data-widget-submodal="feiyin-lingqi"] .nyp-widget-submodal-card,
    .is-mobile-mode .nyp-widget-submodal-mask[data-widget-submodal="feiyin-lingqi"] .nyp-widget-submodal-card,
    .nyp-widget-submodal-mask[data-widget-submodal="feiyin-lingqi"][data-fylq-mode="mobile"] .nyp-widget-submodal-card {
      width: min(95%, 520px);
      max-height: 92%;
    }

    /* 主容器：继承宿主 --nyp-* 四套深浅主题令牌，融合绯莲鎏金质感 */
    .dyw-fylq {
      --fylq-crimson: #e35d7f;
      width: 100%;
      display: flex;
      flex-direction: column;
      gap: 10px;
      padding: 11px;
      border-radius: 10px;
      border: 1px solid color-mix(in srgb, var(--nyp-gold, #e2c285) 36%, var(--nyp-border, rgba(198, 174, 126, 0.34)));
      background: linear-gradient(168deg, color-mix(in srgb, var(--nyp-bg1, #15121a) 94%, rgba(56, 18, 32, 0.16)) 0%, color-mix(in srgb, var(--nyp-bg2, #100d15) 98%, transparent) 100%);
      box-shadow: inset 0 1px 0 rgba(255, 243, 212, 0.08);
      color: var(--nyp-ivory, var(--nyp-ink, #f0eae6));
      font-size: 12.5px;
      line-height: 1.55;
      overflow-x: hidden;
      word-break: break-word;
      overflow-wrap: anywhere;
    }

    .dyw-fylq-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      padding: 8px 10px;
      border-radius: 8px;
      border: 1px solid color-mix(in srgb, var(--nyp-gold, #e2c285) 34%, transparent);
      background: linear-gradient(160deg, var(--nyp-l1-topbar-jade, color-mix(in srgb, var(--nyp-bg1, #1b1724) 92%, rgba(92, 26, 48, 0.2))) 0%, var(--nyp-l1-topbar-dark, color-mix(in srgb, var(--nyp-bg2, #100d16) 96%, transparent)) 100%);
      box-shadow: inset 0 1px 0 rgba(255, 243, 212, 0.1);
    }
    .dyw-fylq-title-wrap {
      display: flex;
      flex-direction: column;
      gap: 2px;
      flex: 1 1 140px;
    }
    .dyw-fylq-title {
      font-family: "Noto Serif SC", "Songti SC", serif;
      font-size: 15px;
      font-weight: 700;
      color: var(--nyp-gold, #f3d79e);
      letter-spacing: 0.04em;
      text-shadow: 0 1px 3px rgba(0, 0, 0, 0.88);
    }
    .dyw-fylq-meta {
      font-size: 12px;
      color: var(--nyp-ink-2, var(--nyp-muted, #bcb5ae));
      font-variant-numeric: tabular-nums;
    }
    .dyw-fylq-head-actions {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }

    /* 单层区块（杜绝卡片套卡片与厚左色条，四主题自适应通透底纹） */
    .dyw-fylq-section {
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding: 10px 11px;
      border-radius: 9px;
      border: 1px solid color-mix(in srgb, var(--nyp-gold, #e2c285) 28%, var(--nyp-border, rgba(198, 174, 126, 0.24)));
      background: linear-gradient(165deg, color-mix(in srgb, var(--nyp-bg1, #14121b) 88%, transparent), color-mix(in srgb, var(--nyp-bg2, #0b0a10) 94%, transparent));
      box-shadow: inset 0 1px 0 rgba(255, 243, 212, 0.06);
    }
    .dyw-fylq-section-curse {
      border-color: color-mix(in srgb, #dc5656 58%, var(--nyp-gold, #e2c285));
      background: linear-gradient(165deg, color-mix(in srgb, #7a1b26 32%, var(--nyp-bg1, #181016)), color-mix(in srgb, var(--nyp-bg2, #0d090e) 94%, transparent));
    }
    .dyw-fylq-section-forced {
      border-color: color-mix(in srgb, var(--nyp-gold, #d8b26a) 56%, transparent);
      background: linear-gradient(165deg, color-mix(in srgb, var(--nyp-gold, #d8b26a) 16%, var(--nyp-bg1, #171512)), color-mix(in srgb, var(--nyp-bg2, #0d0c0a) 94%, transparent));
    }
    .dyw-fylq-section-essence {
      border-color: color-mix(in srgb, var(--fylq-crimson, #e35d7f) 52%, var(--nyp-gold, #e2c285));
      background: linear-gradient(165deg, color-mix(in srgb, #9b264d 24%, var(--nyp-bg1, #17111a)), color-mix(in srgb, var(--nyp-bg2, #0d0a10) 94%, transparent));
    }

    .dyw-fylq-sec-hd {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .dyw-fylq-sec-title {
      font-family: "Noto Serif SC", "Songti SC", serif;
      font-size: 13.5px;
      font-weight: 700;
      color: var(--nyp-ivory, #f0eae6);
    }
    .dyw-fylq-sec-sub {
      font-size: 12px;
      color: var(--nyp-muted, #a9a29a);
      font-variant-numeric: tabular-nums;
    }

    /* 语义文字强调（零静态胶囊） */
    .dyw-fylq-tone-crimson {
      color: #e35d7f;
      font-weight: 600;
    }
    .dyw-fylq-tone-jade {
      color: #2da88a;
      font-weight: 600;
    }
    .dyw-fylq-tone-gold {
      color: var(--nyp-gold, #d8b26a);
      font-weight: 600;
    }
    .dyw-fylq-tone-danger {
      color: #dc5656;
      font-weight: 600;
    }

    /* 按钮系统：全触控热区 >= 40px，精致静置玉金肌理与高对比亮金激活字色 #fff7e2 */
    .dyw-fylq-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      min-height: 40px;
      padding: 7px 12px;
      border-radius: 8px;
      border: 1px solid color-mix(in srgb, var(--nyp-gold, #e2c285) 38%, transparent);
      background: linear-gradient(165deg, color-mix(in srgb, var(--nyp-bg1, #142220) 90%, transparent), color-mix(in srgb, var(--nyp-bg2, #091311) 95%, transparent));
      box-shadow: inset 0 1px 0 rgba(255, 243, 212, 0.09);
      color: var(--nyp-ivory, var(--nyp-ink, #f0eae6));
      text-shadow: 0 1px 2px rgba(0, 0, 0, 0.85);
      font-size: 12.5px;
      font-weight: 600;
      line-height: 1.35;
      cursor: pointer;
      white-space: normal;
      word-break: break-word;
      overflow-wrap: anywhere;
      text-align: center;
      transition: filter 160ms cubic-bezier(0.16, 1, 0.3, 1), border-color 160ms ease, transform 160ms cubic-bezier(0.16, 1, 0.3, 1);
    }
    .dyw-fylq-btn:hover:not(:disabled) {
      border-color: var(--nyp-gold, #ebd094);
      color: #fff7e2;
      filter: brightness(1.08);
    }
    .dyw-fylq-btn:active:not(:disabled) {
      transform: scale(0.985);
    }
    .dyw-fylq-btn:disabled {
      opacity: 0.48;
      cursor: not-allowed;
    }
    .dyw-fylq-btn-primary {
      border-color: color-mix(in srgb, #f288a8 65%, var(--nyp-gold, #e2c285));
      background: linear-gradient(155deg, rgba(188, 45, 86, 0.92) 0%, rgba(126, 24, 58, 0.96) 100%);
      box-shadow: 0 0 10px rgba(217, 72, 107, 0.25), inset 0 1px 0 rgba(255, 243, 212, 0.24);
      color: #fff7e2 !important;
      text-shadow: 0 1px 3px rgba(0, 0, 0, 0.92);
      font-weight: 700;
    }
    .dyw-fylq-btn-gold {
      border-color: var(--nyp-gold, #e5c389);
      background: linear-gradient(160deg, color-mix(in srgb, var(--nyp-gold, #e2c285) 32%, var(--nyp-bg1, #261f14)), color-mix(in srgb, var(--nyp-bg2, #120f09) 94%, transparent));
      box-shadow: inset 0 1px 0 rgba(255, 247, 226, 0.22);
      color: #fff7e2 !important;
      text-shadow: 0 1px 3px rgba(0, 0, 0, 0.92);
      font-weight: 700;
    }
    .dyw-fylq-btn-jade {
      border-color: color-mix(in srgb, var(--nyp-jade, #5ad2ba) 58%, transparent);
      background: linear-gradient(160deg, color-mix(in srgb, var(--nyp-jade, #5ad2ba) 24%, var(--nyp-bg1, #102824)), color-mix(in srgb, var(--nyp-bg2, #081614) 94%, transparent));
      box-shadow: inset 0 1px 0 rgba(230, 255, 248, 0.16);
      color: #fff7e2 !important;
      text-shadow: 0 1px 3px rgba(0, 0, 0, 0.9);
      font-weight: 700;
    }
    .dyw-fylq-btn-danger {
      border-color: rgba(226, 98, 98, 0.65);
      background: linear-gradient(160deg, rgba(146, 34, 42, 0.88) 0%, rgba(86, 18, 24, 0.94) 100%);
      box-shadow: inset 0 1px 0 rgba(255, 228, 228, 0.16);
      color: #fff7e2 !important;
      text-shadow: 0 1px 3px rgba(0, 0, 0, 0.9);
    }
    .dyw-fylq-btn-full {
      width: 100%;
    }
    .dyw-fylq-btn-row {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      width: 100%;
    }
    .dyw-fylq-btn-row > .dyw-fylq-btn {
      flex: 1 1 104px;
      max-width: 100%;
    }

    /* 待办提示横幅（main-chat 模式） */
    .dyw-fylq-pending-bar {
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding: 9px 10px;
      border-radius: 8px;
      border: 1px solid rgba(45, 168, 138, 0.45);
      background: rgba(45, 168, 138, 0.09);
      font-size: 12px;
    }
    .dyw-fylq-pending-text {
      color: var(--nyp-ivory, #eef5f2);
      line-height: 1.45;
    }

    /* 已刻淫纹铭牌（窄栏弹性防横向溢出） */
    .dyw-fylq-crest-row {
      display: flex;
      align-items: flex-start;
      flex-wrap: wrap;
      gap: 8px 10px;
      padding: 8px 0;
      border-top: 1px solid var(--nyp-topbar-border, rgba(198, 174, 126, 0.16));
      width: 100%;
    }
    .dyw-fylq-crest-row:first-of-type {
      border-top: none;
      padding-top: 2px;
    }
    .dyw-fylq-sigil-box {
      flex: 0 0 56px;
      width: 56px;
      height: 48px;
      display: flex;
      align-items: center;
      justify-content: center;
      border-radius: 8px;
      border: 1px solid rgba(217, 72, 107, 0.34);
      background: rgba(18, 10, 18, 0.56);
      overflow: hidden;
    }
    .dyw-fylq-sigil-box.is-curse {
      border-color: rgba(220, 86, 86, 0.56);
      background: rgba(34, 10, 14, 0.68);
    }
    .dyw-fylq-sigil-box .dyw-fylq-sigil-img,
    .dyw-fylq-sigil-box svg {
      width: 48px;
      height: 40px;
      object-fit: contain;
      display: block;
    }
    .dyw-fylq-crest-info {
      flex: 1 1 130px;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .dyw-fylq-crest-name {
      font-family: "Noto Serif SC", "Songti SC", serif;
      font-size: 14px;
      font-weight: 700;
      color: #f38ba8;
    }
    .dyw-fylq-crest-desc {
      font-size: 12px;
      color: var(--nyp-ivory, #e6dfd9);
      line-height: 1.5;
    }
    .dyw-fylq-crest-kv {
      font-size: 12px;
      color: var(--nyp-muted, #b2a8a0);
      font-variant-numeric: tabular-nums;
    }

    /* 进度条 */
    .dyw-fylq-bar-track {
      width: 100%;
      height: 8px;
      border-radius: 4px;
      background: rgba(255, 255, 255, 0.1);
      overflow: hidden;
    }
    .dyw-fylq-bar-fill {
      height: 100%;
      border-radius: 4px;
      background: linear-gradient(90deg, #c93b6b 0%, #f07ea2 100%);
      transition: transform 180ms cubic-bezier(0.16, 1, 0.3, 1);
      transform-origin: left center;
    }
    .dyw-fylq-bar-fill-gold {
      background: linear-gradient(90deg, #b68a3e 0%, #ebd08f 100%);
    }

    /* 输入控件（窄槽省略截断防 scrollWidth 溢出） */
    .dyw-fylq-field {
      display: flex;
      flex-direction: column;
      gap: 4px;
      width: 100%;
      min-width: 0;
    }
    .dyw-fylq-label {
      font-size: 12px;
      color: var(--nyp-muted, #b5aba2);
      font-weight: 600;
    }
    .dyw-fylq-input {
      width: 100%;
      max-width: 100%;
      min-width: 0;
      min-height: 40px;
      padding: 7px 10px;
      border-radius: 7px;
      border: 1px solid color-mix(in srgb, var(--nyp-gold, #e2c285) 36%, transparent);
      background: color-mix(in srgb, var(--nyp-bg2, #0b0a10) 94%, transparent);
      color: var(--nyp-ivory, var(--nyp-ink, #f0eae6));
      font-size: 12.5px;
      line-height: 1.4;
      outline: none;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .dyw-fylq-input:focus {
      border-color: var(--nyp-gold, #e5c389);
    }

    /* 分段交互筛选栏 */
    .dyw-fylq-tabs {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      width: 100%;
      max-width: 100%;
    }
    .dyw-fylq-tab {
      min-height: 36px;
      max-width: 100%;
      padding: 5px 10px;
      border-radius: 7px;
      border: 1px solid color-mix(in srgb, var(--nyp-gold, #e2c285) 34%, transparent);
      background: linear-gradient(165deg, color-mix(in srgb, var(--nyp-bg1, #13211e) 90%, transparent), color-mix(in srgb, var(--nyp-bg2, #091210) 95%, transparent));
      box-shadow: inset 0 1px 0 rgba(255, 243, 212, 0.08);
      color: var(--nyp-ink-2, #c8c0b8);
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      white-space: normal;
      word-break: break-word;
      overflow-wrap: anywhere;
      text-align: left;
      transition: border-color 150ms ease, background 150ms ease, color 150ms ease;
    }
    .dyw-fylq-tab:hover {
      border-color: var(--nyp-gold, #e5c389);
      color: #fff7e2;
    }
    .dyw-fylq-tab.is-active {
      border-color: color-mix(in srgb, #f288a8 58%, var(--nyp-gold, #e2c285));
      background: linear-gradient(160deg, color-mix(in srgb, #c93b6b 42%, var(--nyp-bg1, #261320)), color-mix(in srgb, var(--nyp-bg2, #120911) 94%, transparent));
      box-shadow: 0 0 10px rgba(217, 72, 107, 0.24), inset 0 1px 0 rgba(255, 247, 226, 0.24);
      color: #fff7e2 !important;
      text-shadow: 0 1px 3px rgba(0, 0, 0, 0.92);
      font-weight: 700;
    }

    /* 共鸣节点与血脉行 */
    .dyw-fylq-list-item {
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding: 9px 0;
      border-top: 1px solid var(--nyp-topbar-border, rgba(198, 174, 126, 0.16));
    }
    .dyw-fylq-list-item:first-of-type {
      border-top: none;
      padding-top: 2px;
    }

    /* 图鉴子模态框 */
    .dyw-fylq-modal {
      display: flex;
      flex-direction: column;
      gap: 10px;
      color: var(--nyp-ivory, #f0eae6);
      font-size: 12.5px;
      line-height: 1.5;
      overflow-x: hidden;
    }
    .dyw-fylq-modal-controls {
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding-bottom: 8px;
      border-bottom: 1px solid var(--nyp-topbar-border, rgba(198, 174, 126, 0.2));
    }
    .dyw-fylq-codex-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
      width: 100%;
    }
    .is-mobile-mode .dyw-fylq-codex-grid,
    .dyw-fylq-modal.is-mobile-mode .dyw-fylq-codex-grid {
      grid-template-columns: minmax(0, 1fr);
    }
    .dyw-fylq-codex-card {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      width: 100%;
      padding: 10px;
      border-radius: 8px;
      border: 1px solid color-mix(in srgb, var(--nyp-gold, #e2c285) 30%, transparent);
      background: linear-gradient(165deg, color-mix(in srgb, var(--nyp-bg1, #14121b) 90%, transparent), color-mix(in srgb, var(--nyp-bg2, #0b0a10) 95%, transparent));
      color: inherit;
      text-align: left;
      cursor: pointer;
      transition: transform 150ms cubic-bezier(0.16, 1, 0.3, 1), border-color 150ms ease, background 150ms ease;
    }
    .dyw-fylq-codex-card:hover:not(:disabled) {
      border-color: color-mix(in srgb, #e35d7f 65%, var(--nyp-gold, #e2c285));
    }
    .dyw-fylq-codex-card.is-selected {
      border-color: var(--nyp-gold, #e5c389);
      background: linear-gradient(160deg, color-mix(in srgb, #c93b6b 34%, var(--nyp-bg1, #261320)), color-mix(in srgb, var(--nyp-bg2, #120911) 94%, transparent));
      box-shadow: 0 0 10px rgba(217, 72, 107, 0.22);
    }
    .dyw-fylq-codex-card.is-selected .dyw-fylq-crest-name {
      color: #fff7e2;
      text-shadow: 0 1px 3px rgba(0, 0, 0, 0.9);
    }
    .dyw-fylq-codex-card.is-locked-curse {
      opacity: 0.72;
      cursor: not-allowed;
      border-color: rgba(201, 59, 59, 0.42);
      background: rgba(201, 59, 59, 0.07);
    }
    .dyw-fylq-modal-footer {
      position: sticky;
      bottom: -14px;
      z-index: 4;
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding: 10px 0 6px;
      margin-top: 4px;
      background: var(--nyp-bg1, #16121c);
      border-top: 1px solid var(--nyp-topbar-border, rgba(198, 174, 126, 0.24));
      backdrop-filter: none;
      -webkit-backdrop-filter: none;
    }
    .is-mobile-mode .dyw-fylq-modal-footer,
    .dyw-fylq-modal.is-mobile-mode .dyw-fylq-modal-footer {
      gap: 6px;
      padding: 8px 0 4px;
    }
    .dyw-fylq-slot-remove-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
      width: 100%;
    }
    .dyw-fylq-slot-option {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      width: 100%;
      min-height: 44px;
      padding: 10px;
      border-radius: 8px;
      border: 1px solid var(--nyp-border, rgba(198, 174, 126, 0.28));
      background: var(--nyp-card, rgba(255, 255, 255, 0.03));
      color: inherit;
      text-align: left;
      cursor: pointer;
    }
    .dyw-fylq-slot-option.is-selected {
      border-color: #dc5656;
      background: rgba(201, 59, 59, 0.14);
    }
    .dyw-fylq-slot-option.is-selected .dyw-fylq-sigil-box {
      border-color: #dc5656;
      background: rgba(145, 24, 34, 0.34);
    }

    /* 空状态 */
    .dyw-fylq-empty {
      padding: 10px 8px;
      font-size: 12.5px;
      color: var(--nyp-muted, #a9a29a);
      line-height: 1.55;
    }

    /* 桌面端小幅增强 + ResizeObserver 窄栏防溢出守护（239 / 255 / 293 / 320px） */
    .is-desktop-mode .dyw-fylq {
      padding: 12px 14px;
    }
    .is-mobile-mode .dyw-fylq {
      padding: 9px;
    }
    .dyw-fylq.is-narrow-320 {
      padding: 8px;
      gap: 8px;
    }
    .dyw-fylq.is-narrow-320 .dyw-fylq-head {
      padding: 7px 8px;
    }
    .dyw-fylq.is-narrow-320 .dyw-fylq-section {
      padding: 8px 9px;
      gap: 6px;
    }
    .dyw-fylq.is-narrow-260 {
      padding: 6px;
      gap: 6px;
    }
    .dyw-fylq.is-narrow-260 .dyw-fylq-section {
      padding: 7px;
    }
    .dyw-fylq.is-narrow-260 .dyw-fylq-sigil-box {
      flex: 0 0 46px;
      width: 46px;
      height: 40px;
    }
    .dyw-fylq.is-narrow-260 .dyw-fylq-sigil-box .dyw-fylq-sigil-img,
    .dyw-fylq.is-narrow-260 .dyw-fylq-sigil-box svg {
      width: 38px;
      height: 32px;
    }
    .dyw-fylq.is-narrow-260 .dyw-fylq-btn-row > .dyw-fylq-btn {
      flex: 1 1 88px;
      padding: 6px 8px;
    }
  `,

  getBadge(bridge, meta) {
    const unwrap = (v) =>
      Array.isArray(v) && v.length === 2 && typeof v[1] === 'string' ? v[0] : v;
    const isSuppressed = (item) => {
      if (!item || typeof item !== 'object') return false;
      const sup = String(unwrap(item?.压制状态) || '').trim();
      if (sup && sup !== '正常' && /压制|封印|受损|禁锢|失效|禁用/.test(sup)) return true;
      const use = String(unwrap(item?.使用状态) || unwrap(item?.状态) || '').trim();
      if (use && /未激活|已耗尽|失效|封印|禁用/.test(use)) return true;
      return false;
    };
    const isFemale = (rawGender, rawObj, isDaoLv = false) => {
      const g = String(unwrap(rawGender) || unwrap(rawObj?.性别) || '').trim();
      if (g) {
        if (g.includes('女') || g.includes('雌') || g.includes('坤')) return true;
        if (g.includes('男') || g.includes('雄') || g.includes('乾')) return false;
      }
      const desc = `${String(unwrap(rawObj?.状态) || '')} ${String(unwrap(rawObj?.外观) || '')} ${String(unwrap(rawObj?.描述) || '')}`;
      if (/性转女|女体|化女/.test(desc)) return true;
      if (isDaoLv && (!g || g === '未知')) return true;
      return false;
    };
    const hasFortune = (stat, name) => {
      const qy = unwrap(stat?.主角?.气运);
      if (!qy || typeof qy !== 'object') return false;
      for (const [k, v] of Object.entries(qy)) {
        if (!k || k.startsWith('$')) continue;
        const clean = k.replace(/^真[·・.\-\s]*/, '').trim();
        if (clean === name && !isSuppressed(unwrap(v))) return true;
      }
      return false;
    };

    const stat = typeof bridge?.getStatData === 'function' ? bridge.getStatData() : {};
    const state = typeof bridge?.getWidgetState === 'function' ? bridge.getWidgetState() : {};
    const contracts = state?.contracts && typeof state.contracts === 'object' ? state.contracts : {};
    const resolvedSide = meta?.side || bridge?.side || '';

    if (resolvedSide === 'char') {
      const charName = String(meta?.charName || bridge?.targetCharName || '').trim();
      if (!charName) return null;
      const key = `char::${charName}`;
      const rec = contracts[key] || contracts[charName] || null;
      const daoLv = unwrap(stat?.道侣)?.[charName];
      const npc = unwrap(stat?.人物)?.[charName];
      const charBlob = JSON.stringify(daoLv || npc || {});
      if (/淫纹诅咒/.test(charBlob) || rec?.hasCurse) return '咒';
      const count = Array.isArray(rec?.crests) ? rec.crests.length : 0;
      if (count > 1) return `契${count}`;
      if (count === 1) return '契';
      return null;
    }

    if (resolvedSide === 'user') {
      if (hasFortune(stat, '淫纹诅咒')) return '咒';
      const heroCrests = Array.isArray(state?.heroState?.crests) ? state.heroState.crests.length : 0;
      if (heroCrests > 0) return heroCrests > 1 ? `契${heroCrests}` : '契';
      if (hasFortune(stat, '淫纹共鸣')) {
        const heroName = String(unwrap(stat?.主角?.姓名) || '').trim();
        const names = new Set();
        for (const [k, rec] of Object.entries(contracts)) {
          if (!rec || !Array.isArray(rec.crests) || rec.crests.length === 0) continue;
          const n = String(rec.targetName || k.replace(/^char::/, '')).trim();
          if (!n || n === heroName) continue;
          const charEntry = unwrap(stat?.道侣)?.[n] || unwrap(stat?.人物)?.[n] || null;
          if (isPetOrUnknownFeiyinEntity(stat, n, unwrap(charEntry))) continue;
          names.add(n);
        }
        for (const bucketKey of ['道侣', '人物']) {
          const bucket = unwrap(stat?.[bucketKey]);
          if (!bucket || typeof bucket !== 'object') continue;
          for (const [n, rawVal] of Object.entries(bucket)) {
            if (!n || n.startsWith('$') || n === heroName || names.has(n)) continue;
            const entry = unwrap(rawVal);
            if (!entry || typeof entry !== 'object') continue;
            if (isPetOrUnknownFeiyinEntity(stat, n, entry)) continue;
            if (!isFemale(entry?.性别, entry, bucketKey === '道侣')) continue;
            const probeText = [
              unwrap(entry.印记),
              unwrap(entry.状态),
              unwrap(entry.外观),
              unwrap(entry.描述),
              unwrap(entry.气运),
              unwrap(entry.心声),
            ]
              .map((x) => (typeof x === 'string' ? x : JSON.stringify(x || '')))
              .join(' ');
            if (/(淫纹|淫纹诅咒|契纹|绯印|子宫纹)/.test(probeText)) {
              names.add(n);
            }
          }
        }
        if (names.size > 0) return String(names.size);
      }
      return null;
    }

    const total = Object.values(contracts).filter(
      (c) => Array.isArray(c?.crests) && c.crests.length > 0
    ).length;
    return total > 0 ? String(total) : null;
  },

  mainChatContextMaxChars: 240,
  buildMainChatContext(bridge) {
    const unwrap = (v) =>
      Array.isArray(v) && v.length === 2 && typeof v[1] === 'string' ? v[0] : v;
    const stat = typeof bridge?.getStatData === 'function' ? bridge.getStatData() : {};
    const st = typeof bridge?.getWidgetState === 'function' ? bridge.getWidgetState() : {};
    const heroName = String(unwrap(stat?.主角?.姓名) || '主角').trim();
    const pending = typeof bridge?.getPendingActions === 'function' ? bridge.getPendingActions() : [];

    const fmtCrestShort = (list) =>
      (Array.isArray(list) ? list : [])
        .slice(0, 4)
        .map((sl) => {
          const p = sl?.customParams || {};
          const extras = [];
          if (p.command) extras.push(`敕令:${String(p.command).slice(0, 14)}`);
          if (p.task) extras.push(`任务:${String(p.task).slice(0, 14)}`);
          if (p.phrase1 || p.phrase2) {
            extras.push(`短句:${String(p.phrase1 || p.phrase2).slice(0, 10)}`);
          }
          return `${sl.crestName || sl.crestId || '绯纹'}${extras.length ? `(${extras.join('/')})` : ''}`;
        })
        .join('+');

    const chunks = [];
    const heroCrests = Array.isArray(st?.heroState?.crests) ? st.heroState.crests : [];
    if (heroCrests.length > 0) {
      chunks.push(`主角${heroName}自身纹:${fmtCrestShort(heroCrests)}`);
    }
    const contracts = st?.contracts && typeof st.contracts === 'object' ? st.contracts : {};
    for (const c of Object.values(contracts)) {
      if (!c || typeof c !== 'object') continue;
      const hasCrests = Array.isArray(c.crests) && c.crests.length > 0;
      const marks = Number(c.semenMarks || 0);
      if (!hasCrests && marks <= 0 && !c.currentPartner) continue;
      const parts = [];
      if (hasCrests) parts.push(fmtCrestShort(c.crests));
      if (marks > 0) parts.push(`精印${marks}/10`);
      if (c.currentPartner) parts.push(`交合:${c.currentPartner}`);
      chunks.push(`${c.targetName}:${parts.join(',')}`);
      if (chunks.length >= 4) break;
    }
    const bl = Array.isArray(st?.bloodlineTargets) ? st.bloodlineTargets : [];
    if (bl.length > 0 && chunks.length < 4) {
      chunks.push(`血脉污染:${bl.slice(0, 2).map((b) => b.targetName).join('、')}`);
    }
    if (chunks.length === 0 && pending.length === 0) {
      return '';
    }
    const pendingHint =
      pending.length > 0
        ? `｜待兑现指令:${String(pending[pending.length - 1]?.text || pending[pending.length - 1]?.kind || '').slice(0, 32)}`
        : '';
    const line = `【绯印灵契·永久契纹生效】${chunks.join('；') || '待结算新契'}${pendingHint}。正文须如实兑现已刻永久绯纹与敕令反应（严禁作用于灵宠或男主对直男）。`;
    return line.length > 240 ? `${line.slice(0, 239)}。` : line;
  },

  promptSpec: {
    role: 'system',
    triggerMode: 'when_unlocked',
    injectMode: 'protocol_merge',
    scope: 'both',
    depth: 1,
    schemaHint:
      '{"contracts":{"女修名":{"crests":[{"crestId":"合法ID(如qingyu/aiyi/shuncong/duanju/renwu/mingling/shuju_tongji/gao_chao等32枚)","crestName":"情欲","bodyPart":"小腹丹田","customParams":{"phrase1":"好色短句","phrase2":"服从短句","task":"24h任务","command":"绝对敕令"}}],"semenMarks":0,"semenMarksDelta":0,"consecutiveOrgasms":0,"currentPartner":"无或对象名","pleasurePercent":0,"pleasureState":"平静","sexCount":0,"orgasmCount":0}},"heroState":{"crests":[...],"consecutiveOrgasms":0,"consecutiveOrgasmsDelta":0,"curseIrrigatedToday":false,"sexCount":0,"orgasmCount":0},"bloodlineTargets":[{"targetName":"受染男修名","realmOrRole":"境界或身份","note":"简述"}]}',
    buildContext(bridge) {
      const unwrap = (v) =>
        Array.isArray(v) && v.length === 2 && typeof v[1] === 'string' ? v[0] : v;
      const isSuppressed = (item) => {
        if (!item || typeof item !== 'object') return false;
        const sup = String(unwrap(item?.压制状态) || '').trim();
        if (sup && sup !== '正常' && /压制|封印|受损|禁锢|失效|禁用/.test(sup)) return true;
        const use = String(unwrap(item?.使用状态) || unwrap(item?.状态) || '').trim();
        if (use && /未激活|已耗尽|失效|封印|禁用/.test(use)) return true;
        return false;
      };
      const formatCrestList = (list, countersObj) => {
        if (!Array.isArray(list) || list.length === 0) return '未刻纹';
        return list
          .map((sl) => {
            const p = sl.customParams || {};
            const tags = [];
            if (p.phrase1 || p.phrase2) {
              tags.push(`短句:好色「${p.phrase1 || '-'}」|服从「${p.phrase2 || '-'}」`);
            }
            if (p.task) tags.push(`24h任务:${p.task}`);
            if (p.command) tags.push(`敕令:${p.command}`);
            if (sl.crestId === 'shuju_tongji' || sl.crestName === '数据统计') {
              tags.push(
                `体表计数:交合${Number(countersObj?.sexCount || 0)}次/高潮${Number(countersObj?.orgasmCount || 0)}次`
              );
            }
            const extra = tags.length > 0 ? `[${tags.join(';')}]` : '';
            return `${sl.crestName}(${sl.bodyPart || '小腹丹田'}${extra})`;
          })
          .join('+');
      };

      const stat = typeof bridge?.getStatData === 'function' ? bridge.getStatData() : {};
      const st = typeof bridge?.getWidgetState === 'function' ? bridge.getWidgetState() : {};
      const heroName = String(unwrap(stat?.主角?.姓名) || '主角').trim();
      const qy = unwrap(stat?.主角?.气运) || {};
      const activeNames = Object.entries(qy)
        .filter(([k, v]) => k && !k.startsWith('$') && !isSuppressed(unwrap(v)))
        .map(([k]) => k.replace(/^真[·・.\-\s]*/, '').trim());
      const relevant = [
        '淫纹刻印',
        '淫纹画家',
        '强制着装',
        '淫纹诅咒',
        '淫纹共鸣',
        '血脉污染',
        '精液印记',
        '爱液作画',
      ].filter((n) => activeNames.includes(n));

      const lines = [];
      lines.push(`已激活相关气运：${relevant.length ? relevant.join('、') : '无'}`);
      const contracts = st?.contracts && typeof st.contracts === 'object' ? st.contracts : {};
      const activeContracts = Object.values(contracts).filter(
        (c) =>
          c &&
          ((Array.isArray(c.crests) && c.crests.length > 0) ||
            Number(c.semenMarks || 0) > 0 ||
            c.currentPartner)
      );
      const heroCrests = Array.isArray(st?.heroState?.crests) ? st.heroState.crests : [];

      if (heroCrests.length > 0) {
        lines.push(
          `主角自身已铭刻永久淫纹（${heroName} · 共${heroCrests.length}枚）：${formatCrestList(heroCrests, st?.heroState)}`
        );
      }

      if (activeContracts.length > 0) {
        const summary = activeContracts
          .slice(0, 10)
          .map((c) => {
            const crestTxt = formatCrestList(c.crests, c);
            const extras = [];
            if (Number(c.semenMarks || 0) > 0) extras.push(`精印${c.semenMarks}/10`);
            if (c.currentPartner) extras.push(`交合对象:${c.currentPartner}`);
            if (Number(c.pleasurePercent || 0) > 0) extras.push(`快感${c.pleasurePercent}%`);
            return `${c.targetName}:${crestTxt}${extras.length ? `(${extras.join(',')})` : ''}`;
          })
          .join('；');
        lines.push(`当前持纹与灵液契约：${summary}`);
      } else if (heroCrests.length === 0) {
        lines.push('当前尚无已刻淫纹契约。');
      }

      if (relevant.includes('爱液作画')) {
        lines.push(`主角连潮爱液灵墨：${Number(st?.heroState?.consecutiveOrgasms || 0)}/3`);
      }
      if (relevant.includes('淫纹诅咒')) {
        lines.push(
          `主角淫纹诅咒：今日阳精灌溉=${st?.heroState?.curseIrrigatedToday ? '已灌溉' : '未灌溉'}`
        );
      }
      if (relevant.includes('血脉污染')) {
        const bl = Array.isArray(st?.bloodlineTargets) ? st.bloodlineTargets : [];
        lines.push(
          `血脉污染作用对象：${bl.length ? bl.map((b) => b.targetName).join('、') : '暂无记录'}`
        );
      }
      const hasAnyActiveState =
        heroCrests.length > 0 ||
        activeContracts.length > 0 ||
        relevant.includes('爱液作画') ||
        relevant.includes('淫纹诅咒') ||
        relevant.includes('血脉污染');
      if (!hasAnyActiveState) {
        return `已激活气运：${relevant.length ? relevant.join('、') : '无'}｜当前尚无已刻绯纹契约（无指令且无新刻纹/变动时保持 0 输出）。`;
      }
      return lines.join('\n');
    },
    template: [
      '【{{widget_title}}（{{widget_id}}）· 《道渊 v5.6》同步协议】',
      '{{widget_context}}',
      '本轮待结算玩家指令：{{widget_pending}}',
      '核心铁律：',
      '1. 常规永久淫纹一旦刻成即永久生效（正文须如实兑现），仅「强制着装」或消耗10枚「精液印记」/连潮3次「爱液作画」可叠加、替换或消除；「淫纹诅咒」不可手选添加。',
      '2. 【伦理红线】严禁对任何「灵宠」或男主视角下的直男 NPC 写入 contracts 或情欲契纹；增量回传新纹时仅填新纹或变动字段，系统自动保留原有永久绯纹。',
      '3. 若待结算指令为空且本轮剧情未发生新刻纹、敕令/短句/任务触发、精印/爱液或共鸣变动，严禁输出 l2Widgets["{{widget_id}}"]（0 输出省流）。',
      '4. 合法 crestId 32 枚速查：qingyu/shuju_tongji/gao_chao/aiyi/jingye_xinao/huaiyun/shuncong/duanju/nuxing_gaochao/zhipei/beinue/jiaoyan/shouku/faguang/qiliang/gaixie/chufa/jiefang/renwu/huimie/ningshi/hunsuo/shendu_zhuanzhu/yinghe/mingan/jiqu/jingyin/shouhua/mangcong/shengzhi_gaochao/miru/mingling。',
      '5. 有指令或变动时按此精简 JSON 回传 l2Widgets["{{widget_id}}"]：{{widget_schema}}',
    ].join('\n'),
  },

  sidecarSpec: {
    onIngestSidecar(payload, meta, bridge) {
      if (!payload || typeof payload !== 'object') return;
      const stat = typeof bridge?.getStatData === 'function' ? bridge.getStatData() : {};
      const chatId = String(meta?.chatId || 'default');
      const floorNum = Number.isFinite(Number(meta?.messageId)) ? Number(meta.messageId) : 0;

      const CREST_PAIRS = [
        ['nuli', '奴隶'],
        ['xinzhi_ronghua', '心智融化'],
        ['rongqi', '容器'],
        ['siwei_xinxi', '思维信息'],
        ['xiyin', '吸引'],
        ['qingyu', '情欲'],
        ['zigong_gaochao', '子宫高潮'],
        ['feiluomeng', '费洛蒙'],
        ['zibei', '自卑'],
        ['shuju_tongji', '数据统计'],
        ['beinue', '被虐'],
        ['jiaoyan', '娇艳'],
        ['shouku', '受苦'],
        ['faguang', '发光'],
        ['qiliang', '凄凉'],
        ['gaixie', '改写'],
        ['chufa', '触发'],
        ['jiefang', '解放'],
        ['renwu', '任务'],
        ['huimie', '毁灭'],
        ['ningshi', '凝视'],
        ['hunsuo', '魂锁'],
        ['shendu_zhuanzhu', '深度专注'],
        ['yinghe', '迎合'],
        ['mingan', '敏感'],
        ['jiqu', '汲取'],
        ['jingyin', '精瘾'],
        ['shouhua', '兽化'],
        ['mangcong', '盲从'],
        ['shengzhi_gaochao', '生殖高潮'],
        ['miru', '泌乳'],
        ['mingling', '命令'],
      ];
      const ID_TO_NAME = new Map(CREST_PAIRS);
      const NAME_TO_ID = new Map(CREST_PAIRS.map(([id, name]) => [name, id]));

      const unwrap = (v) =>
        Array.isArray(v) && v.length === 2 && typeof v[1] === 'string' ? v[0] : v;
      const normalizeVariant = (str) =>
        String(str || '')
          .trim()
          .replace(/婠/g, '绾')
          .replace(/琬/g, '婉')
          .replace(/琦/g, '琪')
          .replace(/（[^）]*）|\([^)]*\)|【[^】]*】|\[[^\]]*\]/g, '')
          .replace(/^[^·•・\s]{1,8}[·•・]/, '')
          .trim();

      const roster = [];
      for (const bucketKey of ['道侣', '人物']) {
        const bucket = unwrap(stat?.[bucketKey]);
        if (!bucket || typeof bucket !== 'object') continue;
        for (const [k, v] of Object.entries(bucket)) {
          if (!k || k.startsWith('$') || !v || typeof v !== 'object') continue;
          roster.push({ name: k, norm: normalizeVariant(k), bucket: bucketKey });
        }
      }

      const resolveCanonicalName = (rawKey) => {
        const clean = String(rawKey || '')
          .replace(/^char::/i, '')
          .replace(/^user::/i, '')
          .trim();
        if (!clean) return '';
        const exact = roster.find((r) => r.name === clean);
        if (exact) return exact.name;
        const norm = normalizeVariant(clean);
        const normHit = roster.find((r) => r.norm === norm);
        if (normHit) return normHit.name;
        const inclHit = roster.find(
          (r) => norm.length >= 2 && (r.norm.includes(norm) || norm.includes(r.norm))
        );
        return inclHit ? inclHit.name : clean;
      };

      const mergeNormalizedCrests = (existingList, rawPatchObj) => {
        const current = Array.isArray(existingList) ? existingList : [];
        let incomingRaw = null;
        if (Array.isArray(rawPatchObj?.crests)) {
          if (rawPatchObj.crests.length === 0 && current.length > 0) {
            return current;
          }
          incomingRaw = rawPatchObj.crests;
        } else if (rawPatchObj?.crestId || rawPatchObj?.crestName) {
          incomingRaw = [
            {
              slotId: rawPatchObj.slotId,
              crestId: rawPatchObj.crestId,
              crestName: rawPatchObj.crestName,
              bodyPart: rawPatchObj.bodyPart,
              sourceFortune: rawPatchObj.sourceFortune,
              isForcedGarment: rawPatchObj.isForcedGarment,
              customParams: rawPatchObj.customParams,
              engravedAt: rawPatchObj.engravedAt,
            },
          ];
        }
        if (!incomingRaw) return current;

        const filtered = incomingRaw.filter((s) => {
          if (!s || typeof s !== 'object') return false;
          const rid = String(s.crestId || '').trim();
          const rname = String(s.crestName || '').trim();
          if (!rid && !rname) return false;
          if (rid === 'yinwen_zuzhou' || rname === '淫纹诅咒') return false;
          return true;
        });

        if (filtered.length === 0 && current.length > 0) {
          return current;
        }

        const usedExistingIndices = new Set();
        const replaceAll = rawPatchObj?.replaceAll === true;
        const nextList = replaceAll ? [] : current.map((item) => ({ ...item }));

        filtered.forEach((s, idx) => {
          const rawId = String(s.crestId || '').trim();
          const rawName = String(s.crestName || '').trim();
          const resolvedId = rawId || NAME_TO_ID.get(rawName) || '';
          const resolvedName = rawName || ID_TO_NAME.get(resolvedId) || resolvedId;

          const matchIdx = current.findIndex((ex, ei) => {
            if (usedExistingIndices.has(ei) || !ex) return false;
            if (s.slotId && ex.slotId === s.slotId) return true;
            if (resolvedId && ex.crestId && ex.crestId === resolvedId) return true;
            if (resolvedName && ex.crestName && ex.crestName === resolvedName) return true;
            return false;
          });
          const matched = matchIdx >= 0 ? current[matchIdx] : null;
          if (matchIdx >= 0) usedExistingIndices.add(matchIdx);

          const mergedParams = {
            ...(matched?.customParams && typeof matched.customParams === 'object' ? matched.customParams : {}),
          };
          if (s.customParams && typeof s.customParams === 'object') {
            for (const [pk, pv] of Object.entries(s.customParams)) {
              if (pv != null && String(pv).trim() !== '') {
                mergedParams[pk] = typeof pv === 'string' ? pv.trim() : pv;
              }
            }
          }

          const mergedEntry = {
            slotId: String(s.slotId || matched?.slotId || `slot_${Date.now()}_${idx}`),
            crestId: resolvedId || String(matched?.crestId || ''),
            crestName: resolvedName || String(matched?.crestName || ''),
            bodyPart: String(s.bodyPart || matched?.bodyPart || '小腹丹田').trim(),
            sourceFortune: String(s.sourceFortune || matched?.sourceFortune || '天机洞察同步').trim(),
            isForcedGarment:
              typeof s.isForcedGarment === 'boolean'
                ? s.isForcedGarment
                : Boolean(matched?.isForcedGarment),
            customParams: mergedParams,
            engravedAt:
              String(s.engravedAt || matched?.engravedAt || new Date().toISOString().slice(0, 16)),
          };

          if (!replaceAll && matchIdx >= 0) {
            nextList[matchIdx] = mergedEntry;
          } else {
            nextList.push(mergedEntry);
          }
        });

        return nextList;
      };

      // 解包对象、顶层裸角色键、数组与 RFC 6902 JSON Patch
      const extractedContracts = {};
      let extractedHero = null;
      const extractedBloodline = [];

      const CONTRACT_SIGNAL_KEYS = [
        'crests',
        'crestId',
        'crestName',
        'semenMarks',
        'semenMarksDelta',
        'consecutiveOrgasms',
        'currentPartner',
        'pleasurePercent',
        'pleasureState',
        'sexCount',
        'orgasmCount',
      ];
      const RESERVED_TOP_KEYS = new Set([
        'contracts',
        'updates',
        'resonance',
        'heroState',
        'bloodlineTargets',
        '$meta',
        'targetName',
        'name',
        'curseIrrigatedToday',
        'consecutiveOrgasmsDelta',
        ...CONTRACT_SIGNAL_KEYS,
      ]);

      const looksLikeContractPatch = (obj) =>
        Boolean(
          obj &&
            typeof obj === 'object' &&
            !Array.isArray(obj) &&
            CONTRACT_SIGNAL_KEYS.some((k) => obj[k] !== undefined)
        );

      const heroRawName = String(unwrap(stat?.主角?.姓名) || '').trim();
      const heroNormName = normalizeVariant(heroRawName);
      const isHeroTargetKey = (rawKey) => {
        const raw = String(rawKey || '').trim();
        if (!raw) return false;
        if (/^user::/i.test(raw)) return true;
        const clean = raw.replace(/^char::/i, '').replace(/^user::/i, '').trim();
        if (!clean) return false;
        if (clean === '主角' || clean.toLowerCase() === 'hero' || clean.toLowerCase() === 'user') {
          return true;
        }
        if (heroRawName && clean === heroRawName) return true;
        if (heroNormName && normalizeVariant(clean) === heroNormName) return true;
        return false;
      };

      const mergeIntoExtractedHero = (patch) => {
        if (!patch || typeof patch !== 'object') return;
        extractedHero = {
          ...(extractedHero || {}),
          ...patch,
        };
      };

      const ingestContractEntry = (rawName, val) => {
        if (!val || typeof val !== 'object') return;
        if (isHeroTargetKey(rawName) || isHeroTargetKey(val.targetName)) {
          mergeIntoExtractedHero(val);
          return;
        }
        const targetName = resolveCanonicalName(val.targetName || rawName);
        if (!targetName) return;
        if (isHeroTargetKey(targetName)) {
          mergeIntoExtractedHero(val);
          return;
        }
        extractedContracts[targetName] = {
          ...(extractedContracts[targetName] || {}),
          ...val,
          targetName,
        };
      };

      const unwrapItems = (node) => {
        if (!node) return;
        if (Array.isArray(node)) {
          for (const el of node) {
            if (!el || typeof el !== 'object') continue;
            if (typeof el.op === 'string' && typeof el.path === 'string') {
              const segs = el.path.split('/').filter(Boolean);
              const lastSeg = decodeURIComponent(segs[segs.length - 1] || '');
              if (el.path.includes('bloodline')) {
                if (Array.isArray(el.value)) {
                  for (const b of el.value) extractedBloodline.push(b);
                } else if (el.value && typeof el.value === 'object') {
                  extractedBloodline.push(el.value);
                }
              } else if (el.path.includes('heroState') && el.value && typeof el.value === 'object') {
                extractedHero = { ...(extractedHero || {}), ...el.value };
              } else if (el.value && typeof el.value === 'object') {
                ingestContractEntry(el.value.targetName || lastSeg, el.value);
              }
              continue;
            }
            if (el.targetName || looksLikeContractPatch(el)) {
              ingestContractEntry(el.targetName || el.name || '', el);
              continue;
            }
            const keys = Object.keys(el);
            if (keys.length === 1 && el[keys[0]] && typeof el[keys[0]] === 'object') {
              ingestContractEntry(keys[0], el[keys[0]]);
            }
          }
          return;
        }
        if (typeof node === 'object') {
          if (node.contracts || node.updates || node.resonance) {
            const cSrc = node.contracts || node.updates || node.resonance;
            if (Array.isArray(cSrc)) {
              unwrapItems(cSrc);
            } else if (cSrc && typeof cSrc === 'object') {
              for (const [k, v] of Object.entries(cSrc)) {
                ingestContractEntry(k, v);
              }
            }
          }
          if (node.heroState && typeof node.heroState === 'object') {
            extractedHero = { ...(extractedHero || {}), ...node.heroState };
          }
          if (Array.isArray(node.bloodlineTargets)) {
            for (const b of node.bloodlineTargets) extractedBloodline.push(b);
          }
          if (node.targetName && looksLikeContractPatch(node)) {
            ingestContractEntry(node.targetName, node);
          }
          // 兼容省略 contracts 包裹的顶层角色键：{"白薇": {"pleasurePercent": 80}}
          for (const [k, v] of Object.entries(node)) {
            if (!k || k.startsWith('$') || RESERVED_TOP_KEYS.has(k)) continue;
            if (looksLikeContractPatch(v)) {
              ingestContractEntry(k, v);
            }
          }
        }
      };

      unwrapItems(payload);

      const hasChanges =
        Object.keys(extractedContracts).length > 0 ||
        Boolean(extractedHero) ||
        extractedBloodline.length > 0;
      if (!hasChanges) return;

      const savedIngestState = bridge.setWidgetState((prev) => {
        const cur = prev && typeof prev === 'object' ? prev : {};
        const floorSnapshots =
          cur.floorSnapshots && typeof cur.floorSnapshots === 'object'
            ? { ...cur.floorSnapshots }
            : {};
        const snapKey = `${chatId}::${floorNum}`;
        if (!floorSnapshots[snapKey]) {
          floorSnapshots[snapKey] = {
            chatId,
            floorNum,
            prevState: {
              contracts: JSON.parse(JSON.stringify(cur.contracts || {})),
              heroState: JSON.parse(JSON.stringify(cur.heroState || {})),
              bloodlineTargets: JSON.parse(JSON.stringify(cur.bloodlineTargets || [])),
            },
          };
          const keys = Object.keys(floorSnapshots);
          if (keys.length > 24) {
            delete floorSnapshots[keys[0]];
          }
        }

        const petBucket = unwrap(stat?.灵宠);
        const petNames = new Set();
        const petNorms = new Set();
        if (petBucket && typeof petBucket === 'object') {
          for (const pk of Object.keys(petBucket)) {
            if (pk && !pk.startsWith('$')) {
              petNames.add(pk);
              const pn = normalizeVariant(pk);
              if (pn) petNorms.add(pn);
            }
          }
        }
        const heroGenderRaw = String(unwrap(stat?.主角?.性别) || '').trim();
        const heroIsFemaleIngest = /女|坤|雌|female/i.test(heroGenderRaw) && !/男/.test(heroGenderRaw);
        const isDisallowedContractTarget = (targetName) => {
          const tn = String(targetName || '').trim();
          if (!tn) return true;
          const tNorm = normalizeVariant(tn);
          if (petNames.has(tn) || (tNorm && petNorms.has(tNorm))) return true;
          const daoLvObj = unwrap(stat?.道侣)?.[tn];
          const charObj = daoLvObj || unwrap(stat?.人物)?.[tn];
          if (!charObj || typeof charObj !== 'object') return false;
          const raceText = String(unwrap(charObj.种族) || '').trim();
          if (/(?:灵宠|灵兽|妖兽|异兽|神兽|凶兽|仙禽|灵禽|兽族|妖宠)/.test(raceText)) return true;
          const gText = String(unwrap(charObj.性别) || '').trim();
          const descText = `${String(unwrap(charObj.状态) || '')} ${String(unwrap(charObj.外观) || '')} ${String(unwrap(charObj.描述) || '')}`;
          const targetIsMale =
            /男|乾|雄|male/i.test(gText) &&
            !/女|坤|雌|female/i.test(gText) &&
            !/(?:性转女|女体化|化作.{0,6}女|雌堕|变为女子|女儿身)/.test(descText);
          if (targetIsMale && !heroIsFemaleIngest) return true;
          return false;
        };

        const nextContracts = JSON.parse(JSON.stringify(cur.contracts || {}));
        for (const [name, patch] of Object.entries(extractedContracts)) {
          if (isDisallowedContractTarget(name)) continue;
          const key = `char::${name}`;
          const existing = nextContracts[key] || {
            targetName: name,
            crests: [],
            semenMarks: 0,
            consecutiveOrgasms: 0,
            currentPartner: '',
            pleasurePercent: 0,
            pleasureState: '平静',
            sexCount: 0,
            orgasmCount: 0,
          };
          const nextRec = { ...existing, targetName: name };
          if (Array.isArray(patch.crests) || patch.crestId || patch.crestName) {
            nextRec.crests = mergeNormalizedCrests(existing.crests, patch);
          }
          if (patch.semenMarks != null && Number.isFinite(Number(patch.semenMarks))) {
            nextRec.semenMarks = Math.max(0, Math.round(Number(patch.semenMarks)));
          } else if (patch.semenMarksDelta != null && Number.isFinite(Number(patch.semenMarksDelta))) {
            nextRec.semenMarks = Math.max(0, Number(nextRec.semenMarks || 0) + Math.round(Number(patch.semenMarksDelta)));
          }
          if (patch.consecutiveOrgasms != null && Number.isFinite(Number(patch.consecutiveOrgasms))) {
            nextRec.consecutiveOrgasms = Math.max(0, Math.round(Number(patch.consecutiveOrgasms)));
          }
          if (typeof patch.currentPartner === 'string') {
            nextRec.currentPartner = patch.currentPartner.trim();
          }
          if (patch.pleasurePercent != null && Number.isFinite(Number(patch.pleasurePercent))) {
            nextRec.pleasurePercent = Math.max(0, Math.min(100, Math.round(Number(patch.pleasurePercent))));
          }
          if (typeof patch.pleasureState === 'string' && patch.pleasureState.trim()) {
            nextRec.pleasureState = patch.pleasureState.trim();
          }
          if (patch.sexCount != null && Number.isFinite(Number(patch.sexCount))) {
            nextRec.sexCount = Math.max(0, Math.round(Number(patch.sexCount)));
          }
          if (patch.orgasmCount != null && Number.isFinite(Number(patch.orgasmCount))) {
            nextRec.orgasmCount = Math.max(0, Math.round(Number(patch.orgasmCount)));
          }
          nextContracts[key] = nextRec;
        }

        const nextHero = {
          crests: [],
          consecutiveOrgasms: 0,
          curseIrrigatedToday: false,
          sexCount: 0,
          orgasmCount: 0,
          ...(cur.heroState || {}),
        };
        if (extractedHero) {
          if (extractedHero.consecutiveOrgasms != null && Number.isFinite(Number(extractedHero.consecutiveOrgasms))) {
            nextHero.consecutiveOrgasms = Math.max(0, Math.round(Number(extractedHero.consecutiveOrgasms)));
          } else if (
            extractedHero.consecutiveOrgasmsDelta != null &&
            Number.isFinite(Number(extractedHero.consecutiveOrgasmsDelta))
          ) {
            nextHero.consecutiveOrgasms = Math.max(
              0,
              Number(nextHero.consecutiveOrgasms || 0) + Math.round(Number(extractedHero.consecutiveOrgasmsDelta))
            );
          }
          if (typeof extractedHero.curseIrrigatedToday === 'boolean') {
            nextHero.curseIrrigatedToday = extractedHero.curseIrrigatedToday;
          }
          if (extractedHero.sexCount != null && Number.isFinite(Number(extractedHero.sexCount))) {
            nextHero.sexCount = Math.max(0, Math.round(Number(extractedHero.sexCount)));
          }
          if (extractedHero.orgasmCount != null && Number.isFinite(Number(extractedHero.orgasmCount))) {
            nextHero.orgasmCount = Math.max(0, Math.round(Number(extractedHero.orgasmCount)));
          }
          if (Array.isArray(extractedHero.crests) || extractedHero.crestId || extractedHero.crestName) {
            nextHero.crests = mergeNormalizedCrests(nextHero.crests, extractedHero);
          }
        }

        const nextBloodline = Array.isArray(cur.bloodlineTargets)
          ? JSON.parse(JSON.stringify(cur.bloodlineTargets))
          : [];
        for (const item of extractedBloodline) {
          if (!item) continue;
          const bName =
            typeof item === 'string'
              ? item.trim()
              : String(item.targetName || item.name || '').trim();
          if (!bName) continue;
          const idx = nextBloodline.findIndex((x) => x.targetName === bName);
          const entry = {
            targetName: bName,
            realmOrRole: typeof item === 'object' ? String(item.realmOrRole || item.realm || '受染男修').trim() : '受染男修',
            note: typeof item === 'object' ? String(item.note || '血脉已染淫纹烙印，后裔世世臣服').trim() : '血脉已染淫纹烙印',
            updatedAt: new Date().toISOString().slice(0, 16),
          };
          if (idx >= 0) nextBloodline[idx] = entry;
          else nextBloodline.push(entry);
        }

        return {
          ...cur,
          seededVersion: cur.seededVersion || 'v1',
          lastKnownChatId: chatId,
          lastKnownFloor: floorNum,
          contracts: nextContracts,
          heroState: nextHero,
          bloodlineTargets: nextBloodline,
          floorSnapshots,
          lastUpdatedAt: Date.now(),
        };
      });
      syncFeiyinStateToParallelFloor(resolveFeiyinParallelFloorState(null, null, bridge), savedIngestState);
    },

    onRollbackFloor(meta, bridge) {
      const targetFloor = Number(meta?.messageId);
      if (!Number.isFinite(targetFloor)) return;
      const chatId = String(meta?.chatId || 'default');
      const isSandboxDefaultAlias = (a, b) =>
        (a === 'default' && b === 'studio-sandbox') || (a === 'studio-sandbox' && b === 'default');
      const rolledFeiyinState = bridge.setWidgetState((prev) => {
        const cur = prev && typeof prev === 'object' ? prev : {};
        const snaps =
          cur.floorSnapshots && typeof cur.floorSnapshots === 'object'
            ? { ...cur.floorSnapshots }
            : {};

        // 扫描同一 chatId 下所有 floorNum >= targetFloor 的快照，取最早一层基线回退并清空后续快照
        const matched = [];
        for (const [k, v] of Object.entries(snaps)) {
          if (!v || typeof v !== 'object') continue;
          const entryChat = String(v.chatId || 'default');
          const entryFloor = Number(v.floorNum);
          const chatMatched = entryChat === chatId || isSandboxDefaultAlias(entryChat, chatId);
          if (chatMatched && Number.isFinite(entryFloor) && entryFloor >= targetFloor) {
            matched.push({ key: k, floorNum: entryFloor, prevState: v.prevState });
          }
        }
        if (matched.length === 0) return cur;

        matched.sort((a, b) => a.floorNum - b.floorNum);
        const baseline = matched[0].prevState || {};
        for (const m of matched) {
          delete snaps[m.key];
        }

        return {
          ...cur,
          contracts: JSON.parse(JSON.stringify(baseline.contracts || {})),
          heroState: {
            crests: [],
            consecutiveOrgasms: 0,
            curseIrrigatedToday: false,
            sexCount: 0,
            orgasmCount: 0,
            ...JSON.parse(JSON.stringify(baseline.heroState || {})),
          },
          bloodlineTargets: JSON.parse(JSON.stringify(baseline.bloodlineTargets || [])),
          floorSnapshots: snaps,
          lastRollbackFloor: targetFloor,
        };
      });
      syncFeiyinStateToParallelFloor(resolveFeiyinParallelFloorState(null, null, bridge), rolledFeiyinState);
    },
  },

  mount(rootEl, bridge, ctx) {
    let liveCtx = ctx && typeof ctx === 'object' ? ctx : {};
    let lastHydratedPfSig = '';
    let rootResizeObserver = null;

    const hydrateFromParallelFloor = () => {
      const pf = resolveFeiyinParallelFloorState(rootEl, liveCtx, bridge);
      if (!pf || typeof pf !== 'object') return;
      const pfSnap = pf?.qiyun?.widgets?.[WIDGET_ID];
      const pfSig = `${String(pf.chatId || 'default')}::${Number(pf.floorIdx ?? -1)}::${Number(pf.swipeId ?? 0)}::${Number(pf.qiyunSourceFloorIdx ?? -1)}`;
      if (!pfSnap || typeof pfSnap !== 'object' || Array.isArray(pfSnap)) return;
      if (pfSig === lastHydratedPfSig) return;
      lastHydratedPfSig = pfSig;
      try {
        bridge.setWidgetState((prev) => ({
          ...(prev && typeof prev === 'object' ? prev : {}),
          seededVersion: pfSnap.seededVersion || prev?.seededVersion || 'v1',
          contracts:
            pfSnap.contracts && typeof pfSnap.contracts === 'object'
              ? JSON.parse(JSON.stringify(pfSnap.contracts))
              : prev?.contracts || {},
          heroState:
            pfSnap.heroState && typeof pfSnap.heroState === 'object'
              ? JSON.parse(JSON.stringify(pfSnap.heroState))
              : prev?.heroState || { crests: [] },
          bloodlineTargets: Array.isArray(pfSnap.bloodlineTargets)
            ? JSON.parse(JSON.stringify(pfSnap.bloodlineTargets))
            : prev?.bloodlineTargets || [],
          lastKnownChatId: pfSnap.lastKnownChatId || prev?.lastKnownChatId,
          lastKnownFloor: pfSnap.lastKnownFloor ?? prev?.lastKnownFloor,
        }));
      } catch (err) {
        console.warn('[feiyin-lingqi] hydrateFromParallelFloor failed:', err);
      }
    };

    const applyNarrowWidthClasses = (width) => {
      if (!rootWrap) return;
      const w = Number(width || rootEl?.clientWidth || 0);
      if (!w) return;
      rootWrap.classList.toggle('is-narrow-320', w <= 330);
      rootWrap.classList.toggle('is-narrow-260', w <= 270);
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
        console.warn('[feiyin-lingqi] ResizeObserver attach failed:', err);
      }
    };

    const getSide = () => String(liveCtx?.side || bridge?.side || 'char');
    const getTargetCharName = () =>
      String(liveCtx?.charName || liveCtx?.targetCharName || bridge?.targetCharName || '').trim();
    const getIsMobile = () => Boolean(liveCtx?.isMobileMode ?? bridge?.isMobile);
    const getDebugForceUnlock = () => Boolean(liveCtx?.debugForceUnlock);

    // ===== 1. 32 常规淫纹 + 第 33 枚专属「淫纹诅咒」完整图鉴与独立透明 WebP 符印 =====
    const BODY_PARTS = ['小腹丹田', '后腰命门', '锁骨心口', '大腿内侧'];
    const CATEGORIES = ['全部', '心神支配', '情欲改造', '外显诱引', '精元异变', '天命诅咒'];

    const CREST_ICON_WEBPS = {
      nuli: "data:image/webp;base64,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",
      rongqi: "data:image/webp;base64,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",
      xinzhi_ronghua: "data:image/webp;base64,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",
      yinghe: "data:image/webp;base64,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",
      gaixie: "data:image/webp;base64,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",
      siwei_xinxi: "data:image/webp;base64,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",
      qingyu: "data:image/webp;base64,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",
      miru: "data:image/webp;base64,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",
      xiyin: "data:image/webp;base64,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",
      zigong_gaochao: "data:image/webp;base64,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",
      feiluomeng: "data:image/webp;base64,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",
      shuju_tongji: "data:image/webp;base64,UklGRjILAABXRUJQVlA4WAoAAAAQAAAAjwAAdwAAQUxQSGQFAAABPyAQSOEwHRGRbQlFbSM5036z/AlfhRDR/wnAdauN3QQYWlIYVd9LcuEFP/HXJeHJ1ra9bSRt27eq2unrhqqfIlUDKEkxg8hpZ47APzGAMMDol3BdrL551V/8LBP124oIhWnbMHHS+Yn/92JK4hr3Vgwmwhx3zmmpPeM8r0vc0zFfH6cvH1/+cfjx+Z7PcfqX9bSclvOodT093rHFLx1J1KPcvn64YytxOnMe4nnWdsfOfB7ihKfz4F7rwA5Add8pTQI9oLK4x2GgkZU9Tch7lMAotW2depgy1R3mImLIbKU6BnLvmHc5B8xX20qcnUdKI9T3VGOoGDGn17+9e30wh7iK+K6hMFs2nH9+egA5eyr6O16q2R/6NNAxpmxiyWVX2d/t1Hpne6p4oNY15qx1xaw//dIqv1cr9dPN7NmBbcvbHFvmToxc9mG7fafW+pO49rUD3ZWj9sokRsVlUe/fp5W6fHO6RBlUU3sL2agP16fhSwIwxx9W6k0sXyYoy+k85uvDAHr+aVHvDROIAUAMMapV69puTuOvA6iO0T0aYL6/DBtymjABMM05kdvalHi8fhwauv0O8fPT3xF4ep6DfF4mQDy9/fimOot4+svC3qjEGIs5YhGDxnX7xumRQszz69vzDBDz7XnY1j3p8TK47ADidTgNp/OgGNTanIb69NePn762eP2HMWG8PuLzu2rTwJqNUXgaIM4PEIJLY1C5beuOlwU8PZNStWBrtUOE3yaoNlAr+WFAZiOeB7wOXz7d5jsxYtTN1j2IocUAbE06ga3liAnml6/tnxZ4VGt+GqKH08N1s5om50FcdkDQp4WIWXv103kMuH5dd84w1C23v2c4/TCWutz6PBEjmdlw6aHiNPA67OL17XnCpWttJ2ArGl6GJbL8+XngNJiVqFsMFQ84LZWXNrwM1JpZBNDUjliIuXXlaYHR4iFb7SYfFjhfW32YgzGQ1A0gmwbE0lxuE2Jwuq6ZGYMJfEndCyY07feZg7gmuQKI83XdTwuAyzsyACCB9jtUU9s7gFgyfhVYu0kYgIoCBRKgID/fAMR4AuDLXtSlEQBV7VdiAmSj8nPLBjEfQG3U3o1sAE0kqB4oxMAOatvVuoNlgLy1z3uBHVBZjAajJwJwSSDXntXgCVTG2PZqqA0RNGL0gEgDRPxqr8S2xxXIhuhZazdQjaHQcf0A4hKAqfrSqjW19gSAMrYsJPJWHQRGbH8Gcf0GjMXn/aZ+NW77qZDGqMap9m5KpsrPewxg7BOYGxDjp/3zXg1arR8emtGhBzkvmVSDL++fexlgmwM4PYB4GV9za0C17etEpGrq6bo2GtqWub9Mc+JlXOAW58A8P263Vg2gtm9XXDsnxudbUqCaWuN5wHz0GT55eV7m6fXtl09JAxT5uZshBv1lLzRQ2bZvL29zirfx0zts/+z1x7cfnkelSgBS5bckKih7Nwmgsv52e/3LW8xRPyfEfDsPbJ926XeoL1uLOag1i/LbzJcfBrZPe4MZ54Xcfj9JdgOZ3bTfJsZpmWpdGxAjhvT7syYK+FB/oGOashqAGKr9AYiHhprQ7kgGiKt2X8rV1kC5L6Ea995p2Q7CtesIexGCuu+3gHmEpRBjHOURB0iDg5Qm0P6nog6jvrurAfR91YC890yCuvva6hBf1K/KAYZqqHRnSjakcmfaf1a7PwlHSKVSff+hFCodgGrKEcgueYyhtXYI0iE+XekYvTR5jGGrPManq0s5BnWMUpUH+ciuo+z7fpS/dgziaTgIr8tBNJdzHGN/eTg9HON0Fg99CO0cIzaX2yFUl66DlOqtjqHed8eg9m7H4JIOwtb+PwxWUDggqAUAAFAbAJ0BKpAAeAA+bTSVSBMQ0JMrbORABsSxgGeugEnT0DQfD7eir/K7q/nnfR1vI288/4V/emZdxGdCuOPEnD73X0OlBteck/fQ7e8PIvSAuCf+lMfeROjQdt3U5g/4Ks/n7YiirvZwYIHXiGEyl8IqoVWTnb5fAkv2Y3O608d0hmdtb/yZEwYIxkJk8GzKJiWCYAq5n2dPbaQsAMVJu14IA41cApTrxnok1/aD8rrQZLifZE6IPQ3d8qSqu6jU3dXzGxHLzsfI1zG6tEskVfGsyoU9lF8CA9rNtXL0hPjkOEuAAP7guVd8X//+5wP/7OB//ZwP4/wyI5ZPagj7h12HeNc5YXn7/dFh/QeFe5wTSz0cci5rPl8zuD9Z33RZQmPm8wbHHMUO6BOiW8SMKiPG8wpE6ZiaSjA7gBnv/1VgNTXbBO0WI2BDK15J/VJahY+Led4ThyiaVHarYiYDXVRmSeztUVzhFd0Vl5G4lQfv1GzSlAcJH38jdyZf0p1sSSjEB3WstT/KgDHwU/h5XEMCDw7XNw7F9zSM7SmCxkE6NnzBZ++FPF+EEsEdmU+LkToU/zGgv2PLJ/Z7KzVe35690Tg3c6R/zN5+zr55Q5thHWiGYc4SuWt6XXajo87M3g6fzzTrL7u3dd/ULOwKRsK9hEy5u8iZHkbOFcRJePnDpYEYxlny7pxvWVqJD+dpBCMR9i9FZ5tVEoACjpr315I2039ALrRLpZhtnOWmmVwM8YbWWl+9lAcL/tcNNL4oMfMv1eTFZ85MZ5cAWOc6stFM99G653gNpfmzYr7JpFMkj3JgUdXWzIZtrxV2PIdasgmtnpPv6V/vun+NIPNop/lOr9MJTgPjOo04I3zDxznb+wLhST5DLOqfdYIzWg0T1WryXfKanWm66fW7tFUooaxe9sixItGstjtc6T2ISeaas8M0MVPgrd06a1go+cxLs8oRLD93ouSNlTzfuU2COUTRj8ooCW17bpd054AzLrlR2eBofoq7TF4Nn7FYFcE/sMpUTZxt8/ZtlfB3khtjA+nX/xCZYmbAvP+8v5QgmugQFHuky8rWRT5sIkh0jjrMvH7ywUspba+2Ey8XHnsEqyWiJFOzrfSH41JDkfUEvDEzxx9V0Owj4tGBQBTGTeXDTwDE/2rKwSiAs4DCiDC+3ISIYxPkmrPXd4ZqfE4AhoVWcbvdsErZLHODfBA0qaw0ycsmxL3lpHW+Zakdn2EFSYeLRlBMujS95sN4CcjEqLtHJM72XFFIdKmKcrtNxCjO2j2k11rZjUlKfwJmC816AeGIDWgfTHTx7yjapvW+VvhG8EKmqeLykhWUoHLgSFmR72dULD72TTUsAMJF4Byho15+KogWMM1NpcYn1EIe9yv16lO+EGBkIte7/0dyQdrzUpzwxjyLTMWCvRUU0TSXBu48e6WpBrkxLr1A6RW/++iO+KerWmbiokDd0lSbxM1mUe5wOdlnWjJSNQqdnQo6fSQtW+P7AuuQFOEFPtLR8VdUVlkdj+jCJZMxykTWkOoG7sDpkf2gxPcE17G6LRLxqadmQgL+l0lIIL/TrsjZ+fBifi/NNiGH3GtYFWoMWycRoFTpfez8t2faBFoMgzUUghvT6ZD/IhMdRzKJDRM4DsEnzZ2DrByUFY88J+DLgkWPZodLU8ITEyWm5QEmYUChewuNByXmzxRPw5pQCTuK641V4jPsV1zBdocpzyaWpdNaa+F512BODaUuLZwcJSTLUygFFN3EXJnkObMYjwubNd/PCScTIzYTf2XhVcE3I0SAqmteyE9q2Xei8O3wol//bg7GOyUZBB0aYM8UXPM1N25PmDi9drNv7ImwB/iJsim2RyebOsPQBvTJl85Xiog1PzkRDpdA11ocAQEMRwvPXRu0ffcRPTzcQUutBFpQRagAAgSIAAAAAAAA",
      zibei: "data:image/webp;base64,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",
      jiefang: "data:image/webp;base64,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",
      beinue: "data:image/webp;base64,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",
      renwu: "data:image/webp;base64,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",
      faguang: "data:image/webp;base64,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",
      ningshi: "data:image/webp;base64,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",
      shouku: "data:image/webp;base64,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",
      jiaoyan: "data:image/webp;base64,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",
      chufa: "data:image/webp;base64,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",
      mangcong: "data:image/webp;base64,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",
      huimie: "data:image/webp;base64,UklGRvYJAABXRUJQVlA4WAoAAAAQAAAAjwAAdwAAQUxQSBQFAAABgB3JbtgmxbAZFINmUAyaecVwxnx4gGTJn5mIcCjbStw8oZiXDY0LJv2Cv/+q0+rTw0pyR7Fn6Tm7binGWp2j5mZDmEpfI6r37sX7afnclkJgA6F9VN5HcopwP57dnyPXQSkz+NQenthIq4j90b3TtYPMAFslIOn53Zkz8rxzPbzNWLBrWYGdHrk33EzmIrEHCRm2bszNPN9oMuZ5XIncqNg7zJyFUs3NEnm37slF7rnnUS/N5T2P27EV3KpDPs51D9tvkOW5L6XkzCk+VX+LEC6d7kK5vrWVlInjXl4llyV5F06J/e3bG3lEZTWGpO2kYAcHLoerhlae2v6QF5XbQtMrA7sluI9FKTQEyk2mjzZHY+IhrsjyFGOEGoWvlIutQta6cQzdbEdzUa4113A5ZqvaGwqKlRcKcaPoXGy1H2PHsH64bgUNotodFceJHFAgH2Kul/ZfmDlr10DH1UFOVCQ/gJZKqkNlnxFUcLlUR9UdBia8zA3qiLrzIQ7S1tNAhREjNOqtgJ0KvkHOpLxFEuJ5CEJAjH5Bc3jsrcaJ9dkMr52uhT0X+gTPz7bCitOAOB6pBreiuMWD0K0AH+EnsoilQIbDLI857gw6L8AELa5LUw7bJd30I91Fkw+5KLdF1KsH1KBX1I+z0gTVEodfTCD7SerWYH9oa6yQXLBEGUtyH67z0871aIBErTaUEGRcOh3YKw9miwRpgwBuiOzE8YJiy17UUBQQCFHKtnSiZFGCcScXamb09KwgUQ+rFU6h7kA8AX5wXii5GdEXr7haY6goLtRM558RxLxZ5qFS1LoUGNVyDZJRBQWWWvo4AQD6OESWJ0Jvo05QpXFd7qJ6PpcXdXhXujUOhVPv5CrMxori3DeCSdEG1gZejvEyo/mxgAs7ieZuWlCfAKOvZ0NaE2la7GGKDo6wQeXKxnSbBCZUlNhX/IzRaKm+od454+qI54h84GvdB2pekhvpjZlTjb0A1iCv0YsP2vUcrTXO/aK4WSlUA+zLCw8H/IJ+QzAIr8N0285LlgcDDg+6VveNMK523ES31A9dTDOfCELCQgTmQkUv+6aIIOmYNNPA6A2F7mjRrYjhRe+XpmnqGf5QU6nTpuayewuRVb8pDRmRkjKWRrWNvYP8/qrOIhlJZqKlZNsu79wkh2ieaw05vi5NYSDnYCuiVflEIZZ+HyL0++LRCLyRTFR1qfQ2tOnvj1iviUzTX7KKKUGGtEYcdP8S+l0ZdhhNiZ0Z3tjcuxvFH/Z5wdp7duIfCW8Oapxs2eeQrt+HtFLUBiEHevZhZA6PMY74NTdln5hJjMWGHLMzPOme4piB9EE24qjMPZTUYt1Pw2HCPpVM1AsMEo/AtZ5a9rmkh1jalrPLy//66WF6zYeT5TVN+RiGTHRv89Ob3HMzHQn+yKLfYTOHaHJPz8h1QXofV5ljpG8gi0QTuoPfxiJk7m2S0eJwVV/3rwD+2NFFngG9Tn+fBBVdx/W5d75R/9TCZX+grdK3ZQSVkQq54ayvlZCbSFoVkr5XyEDtB3MvFWFSWsaLxVwcjIi6/9U/ljvp0xltp70ffHACGe/f/isx8QcBBG3/BORmnO1fAGqtFZFhR98sBvBQzHPUzvcjNzZCTA9B+upNFyMexcd+8HbDSP5ibW/V7gs03DMtin27lHfb8dkq+3+AYPsyW1G591PlA2Hsw/0EcYbjY39DsliEOPobDD8Psx/yJ+3SgP/+401/VlA4ILwEAABwHACdASqQAHgAPm02lUgmp6GhJlbZyIANiWMIcAGVCaWnSVnzTO5XmX4vRJt0ueR9OH+t31XedF/hPLQtsLPVHICreSHre8bfFoPLrEbutgHpZDVodEA6ntKYlgsZJyLVwC+YCUacmmb/rZv7bVnodcdlzCBXPy5ad5j64vo5nf1iM58jhyOAVRGVjVGICyB9YovnNP0cEQ7unh8WuTLfdoCEy2/zXrEnLT6ancrXFsNvOf7lA5y2kkBx7lHdEJrFx5MTZ3+nPDYHBBeQ9QnLiCt8xnlUmqGYxOFK1x3euy0BTYQbe/ICrhW8gAD5uI/9gO4Dj1Wx//2/9/+v/f/r/39tfstcJAzPxYQ2M4UXoYsvjVX9F3UERfEYM+Q2WeTr5E1Gaj8drZLkeqSyUhsp9jU1UUi678s22tF83k1PfccjetH/H8nZ9N+v9YrnVIJyuCosduyfViZS85qBU0mqd47/Fup2UCurFkuDFEXoPo+pi9G/1z3SERVHEsnK7IeTrc3v5sO5Gt4Grq8Gr/G9+Ps9JxOcFWCmU4sJcrE233GswsN6IWHw81ixRNabQRXr4QbKG07wSS2EH29sXACnKRP+pF3eBiVrg/Pzn+hO+MglQE+Rze7992DjOWeIP3BXywd1UjTG+VLfq4uSTNI0pRR7n8ppAJZLdXXNCjasAxlayO+7VSiai8beQCv3tjVjBlizYnKNhBo+AHcx3pYUks7L//ue1R997/fXuwQbJQbsfeUsnK2VmUteFoyWatXH1WmJEqKcVoXcBNuOo0+bDBjAWSVg0ij7PyoTccSGvMSCqlIH+qFlnwGC8Nla3QNajkzN0+cOGDWDjXyDeJf/mKn9Z8TU0CRrwGJsC4pI8n+mI9VNwRYO8D+9DINfVXVl1bgpOUR+K9Depmb3VqIhJ5SYRjQSo1bUbKDkufaRBl6X7O6jVmirY2y/PS1Jv2EhU0tjpNS9ZWmbS5dyp/EBLnRvm0jbVaT4OxEElqAgorZQmjV8+FHvFUw1a+HwGYk6ZjJkiLWNXMWWnHdGMUX+MQy2Cj6YKBJBdTh+9ghC/bZYsuIHC6IHEbbUKSjJXUJjEaLimrBCVTTIQfyY7j0QN6En03vRirNSO1OLnjCCqrVAG6CBm9EsX8eHTtavEvWp8bL/otrC0hpm59DFgWWDRIdnduQuHhPCebZs0EvsUJgGdQEyV1H0mgoIDcuUv1Kswp9M8sMPa/71KiqGTnrl2ljTYTobMTtpvEw8guMzFldCoz+EAHMiDOXU+JL2ExkYUDSSLTEHFPQl/K1lfA4dKf+IO2GvFoPMcYw83l69PJ4QWZbUZBzxVVASkIQzzWe3AWz/Q3j54xJRmWaAVusYokITU8cerSO7GaLdYSmYBbCNz/qTgulRdZv6EGfUrmjUkZM+TKHU2TIyrmZkcGJn5I/EE7xFaUkJvlq52ehYcE1cUYbiqA3TJKf7w2hr7unwAIOK//nuRnj42qMqm1QEVSjk//23FGn3yYzNi8Al7sjxl5h9j4cnX9I4f56xJ+K9V7KXeBIgraNIkeGje6ZFzdLZ/AK9uvKq0qSYukVqIJTcBfkWxXFmCh3hRpkhCrPBjsmpbdIREwAAAAA=",
      hunsuo: "data:image/webp;base64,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",
      qiliang: "data:image/webp;base64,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",
      jiqu: "data:image/webp;base64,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",
      shengzhi_gaochao: "data:image/webp;base64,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",
      jingyin: "data:image/webp;base64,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",
      shouhua: "data:image/webp;base64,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",
      mingan: "data:image/webp;base64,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",
      shendu_zhuanzhu: "data:image/webp;base64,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",
      mingling: "data:image/webp;base64,UklGRvQLAABXRUJQVlA4WAoAAAAQAAAAjwAAdwAAQUxQSI8GAAABkFTbbhhJAWMyAiMyH4zICIzPKX99uauUWc0iIhxKsto2zxCwXAJqqPgLnv8CjvXP8c/sJYrZ9/ILNiPX1xrj3ULa39xbZrb+5iabxtb9xbn4Yul7xj0tQ0RmRoTbutbMI3PvzIBdK8sTX8TKfUtreW5xJGzdmRbHtqy2XdKx358vAvtD60535HHO3RFJykW55c5wN/dIzqtbzq82Dsu9YevuCd8bfIVcDlt9uZ0KxHZ5bpwKflm6n/PvCqK1LgC2ZxVlpwvj2A5tVmy/AeUfya+K2FtlsCCCszGlmDKLq1xQoTRtpMrHU6/3ZvlV4dwIqqKgslqQcB0ntQNWd3Aqy68LrfRFr7NZlIUf/ivspFb5bZGiMzENWQxLuF+y6MM9wu60Hd+PPMeHarNOxC5QuWNgZ6F8rpb6TlcaP8Vp6/k+UVL/kMUHfaWwOMJ0/yKM27CL1JM5PwnDduJRm+ing64ZovwOWwbI7m7DGFWYuUilWPEbMnOU//TiffXw9NRRQrWdd3q4lePUsJDWqds4pNj6DZ6an1HIjKoOOO/3pnBUPA9HGMEpkpXisOCGWDlqo3x+Bs7S8rcejYObEnASPBHgYuSqVYrPwFnoyNpFVP6tUryIXSsAV0KV4BkJfl61Fav2JUpRKe2n1LoNq01UK5EZQlNtz7j8crf8e6X2WNx2mBslOb0n3ZpdpgxIMNTS5zZxe9wRsuM5FCXNXHLmHylddAt10DSIPGsTbf7NEepSgI5IrYJbH2mjyMB+QWheO7pIEc6KKZGKPCmNME0ceG7t9CK3azciDocyz7PKiSJE2uHSUYvIVC0hEqLGzmFcgmDUPwziJnKgscSjCmQ/Axj0Dwrt4NA5MAnIDg+oI/uRoiK9AwoaIQAbC4RnP1QVnWK0QEX4UNA4pwzDopMlTHenAmfAMRIOM/gVZChSVJFO0XPmT/gp/asf0fdc4hQRhgLUXGvyhQi7QlD18oN5BMrj2G0dVTGsQ8hxiM2EJ4u7fi8vssZTyRgL8gpXgtCey6Eg1kxYbnIriujRSjkZ8qkIPUpGD2s4BHvm2LgA9kw42SDsjqnCxEQ0qwCCrmFW7Co2YI2Nm7HT6qxbkzUwvahntBAzj1T3BluaNC64yoG46U7OK8TE2xidQbUAdX2aplFQuPGXW9aBMsdNZhAN8Acp7I6XGdTp8fRkIaFQLSie19WUjM8BlIH+AE2slcjZnWtq4CkZ0dibvL73Y01MmJqEDHdFznChOy8/NYsLcrb4Q4V2ZDIDcDrOjLeZE3shZ3hhd7Xk09tNJbl+p9HktxuNRwqlUoHiZhrajkCQZ57zE0aEqmZdQnGyUhAUI2pOqWtd3YsfbHwa0ORed3uKFkXeg4A8hoiSC5i8v99L9K9zX7mWNZNM4SuVQuID+gN33M2cL/7VnOmHO9vL3AQoMfkuTvogeJ1H7bc0NX5dufbV/uVumwBW0BGJSNqlhNAbNr9qOb/uk3ljonAZ3kUSkTi5UjkzYQqchc+8camFClF8D3AocER+ZOUo40XBtHc5kLBTEq2yVMojaRLPbwoFox2WkbwsP6SRzsTxQhVTFogJDtZQQK5Nkn9lAyKP2MHMoaKAzUufCk8iBdQlQpzzIP5ArmF6XZF6hgq5nkvxoOw1ZdCL67yTlzXlDGguPEswKO8u8zoSEWqiV5Z3XMwQ50IEaJR5hJWaGSShpoUh1uPTB8NwsQ1RB38hx8fRjBxjNLwBRIig6ylaWDestplYjF4KcV6hQkabW+tDQwHNqBsVahGlFc0a8DQ27zO8hmrRclzGjJviGycsotmXTRmKxD6FqXFiIxyYB5qjN86pkRXf7M02jqbMjYHJ5y/uoFdcJLKzcuK4q6VEA5ffh1wgYTMfq831ciScHaLloTCPP5zCljz/oP8o55lKqU470QCpi28u1pWHNwed68xaM/mRs3T9Adkled7wYBJ3wa/hkJFsMQYT33X3YYpc9S4BSvFQ9ITiZWtY3fbS/BKKvk42O1ya55Peqb1o/J6ilRW8hIS4/CSo4cnULIFffX9RP8AJs/HaZeO9CNDi0znFL6Iz07pCtC3+LUopAL/BmVEIfhfxLkp/izffqL1MsaTTi3PB71NAp/252FV/nSKcbt/qxC8ldKflS/TDbyXjUugWW498L8VGh0yS7yXPMA3fIH6zSFs3ZrxadEi8nJ/H0iWM5MtF6DV/i9fz8zikEWU37e2XNez5Bxza9c/1/72OBwBWUDggPgUAAPAdAJ0BKpAAeAA+bTSWSKKjoRI41OhABsSxk4AwQmwFuX1/eDyWsA9nzoeZAvKQC+i7/Lbs3nivSV/ht9r3mz++v9gzfu7aq5rfep7dfywMMzogWgynrktBMeduYRzmO0bpwqya5Aff1K5vxdyha8oe4uMdefLNcHLVOXbdlXf6x3JeoNxka+GtXZwoUPK3wATf8FDlzORPRObd0mnPv9Nd6KNIvdPJBEQvmQFqEmT2Ua4E5Hk0VcTrQWBTd8FW1nLb04v+UW907NxqIWJXFk4leQBJ047SH1QZVL+f2rCQSR14cb+0CqFAlA0uBohsyq1qtayvwLLQAP6XF//w89iN6vab//75df3l1/eXX/Ce5+A3PBQNL4VukIHOrckOh39rWh8Mm0sFdPFUoEKXOuxmfpoZIBDzVoJDFOkUuWWmzEPfrQM+Y7YEVNO3cBqyQ/L4tLLt4CWC6JgHdcyZH/qfpbueOjUsyM643FFOM8Nfdv9bkwq99urz8J6Zw6Xbn/OeImcxvjsyPOMJd9ILiGWaT2TpSYAhUOTzXlVxJH2KAHZTNnGrScgYDVQus+w9IhkxrJiZEYcxZ1tsKIh3ml6BaGbEvcfqNCTMXKFIADIgwfzseUDTd3DdbV6O9Nc7dJ82Ry/OLxrzOwauEZ7BQR0D0lw8PZL48D0RiK25JAcbRYiPUXq5FleyIOmySKog9YrSJ5vjPtblFR07czxCV5rUsZ/awObxM83KkjSY5RH4XMydq7QaIfnbtyRCq64x7RpTR0l3J9Eemflsvd6Ylii7Tt500DnWpFmd1XpcRbK+b8Nm8V2l9Cw0WYUeaE07YYl2piXm9zwLoLmASFKrKbiTF+QdRzTofWmJ+t2xcoqScyUcw/T81UtLyYAEX2GW+vVzBN/v5i8qKhgxs2AZFXzdqBvBQnq/sY6/tRVqh8zrf5IGUAJMAZRp4QgOXOv3EfpyID/GTDXvvVPGEZcyH65VM3hKlw9WuzglBA7ZC0b/t03yQ0HQ92piS0nvDwq68ZhvzpU49bBQtoJ7cQmwrgHNAoZWuZChuth7Zmjval9efnwoAAxxRuvmU+YrDmYp2+bxp/rjJl1mkBR5L9gM05Q/F3jzhuU8BW0INq/S5grQbMT2F8y19Zlj8wrs7nzPswqaspTFD38Pu7jYpaieN1rkYj6QCb95mSPJjGbd5e24m5OqR6rWi8zx0qrTv3x08wtNf7aI7fG+AlfSpPTCiodY/XTchNtRDNYqayrC8/lOvK0/0baiccPcZ8NekiyolehSVIptFF+5P28n6+inDWnnDLB27uBGPw9xaAVHCBuoZF/YxG02BPxJFkmLUIWPqscak9YUEtHAuES2EyN6jvT6shTARGd7d3XfbtP2dXdaf+NFRFSb4RE7eIHFQpo34a8ekPgq0ZdO9x4jMCa2mSXSYK9zXISQ29vDF7tlD98uUdqdQk9uNvteTHhIoQa1Mkol5LA/Tvdhme3Kh9iJhbwJtfnTIvFpaN+4tz9037QoC4eKTQnY8JhRdUACxKPCcFdM9Iw49TBlz2HAcFco8lIc2qhfFxExr+pYNZpmD6qER4wd9tIG+ao+W+UXSTAurjSHiBv5dGB/O5XBTLcRsVb9RsUWpCwAU+wi3az1nxFuW0mH7nNfBlurw78/rL8qjuLOLgp60oKaohQYdqwy/toFv6vQKQX/w1iuKjccA4TMbFZSbrzMCUH9Xrz1DDcAbtR8dCNVrhCNU8iUGbT8iS3GZHshUWJ5w1DrfwUZMgQVu7mqOw/fOgK3wAAAAAA=",
      yinwen_zuzhou: "data:image/webp;base64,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",
    };

    const CREST_CATALOG = [
      {
        id: 'nuli',
        name: '奴隶',
        category: '心神支配',
        desc: '违抗命令时会感到痛苦与难受。',
        paramType: null,
      },
      {
        id: 'xinzhi_ronghua',
        name: '心智融化',
        category: '心神支配',
        desc: '每次高潮都会失去一段记忆。每次高潮都会带来更加强烈的欲望。',
        paramType: null,
      },
      {
        id: 'rongqi',
        name: '容器',
        category: '精元异变',
        desc: '时常感到疲倦与虚弱，除非体内有新鲜的精液。',
        paramType: null,
      },
      {
        id: 'siwei_xinxi',
        name: '思维信息',
        category: '外显诱引',
        desc: '下流的想法会显示在皮肤上，使其成为行走的性爱广告牌。',
        paramType: null,
      },
      {
        id: 'xiyin',
        name: '吸引',
        category: '外显诱引',
        desc: '当附近有男性时，如果距离对方超过1米就会感到难受。',
        paramType: null,
      },
      {
        id: 'qingyu',
        name: '情欲',
        category: '情欲改造',
        desc: '欲望高涨到完全无法自已。毕生都将在不断自慰，或是乞求男性与其交合之中渡过。',
        paramType: null,
      },
      {
        id: 'zigong_gaochao',
        name: '子宫高潮',
        category: '精元异变',
        desc: '只有精液穿过子宫口时才能高潮，子宫里没有精液就会不断发情。',
        paramType: null,
      },
      {
        id: 'feiluomeng',
        name: '费洛蒙',
        category: '外显诱引',
        desc: '附近30米内的任何男性都将被吸引并对其产生性趣。距离越近效果越强。',
        paramType: null,
      },
      {
        id: 'zibei',
        name: '自卑',
        category: '心神支配',
        desc: '当与男性交合时会贬低自身，甚至对对方产生崇拜之情。',
        paramType: null,
      },
      {
        id: 'shuju_tongji',
        name: '数据统计',
        category: '外显诱引',
        desc: '做爱与高潮的次数将显示在身体上。',
        paramType: 'bodyCounters',
      },
      {
        id: 'beinue',
        name: '被虐',
        category: '情欲改造',
        desc: '被男性虐待时会感到兴奋，并不可救药地爱上对方。并不会减少或转化痛苦。',
        paramType: null,
      },
      {
        id: 'jiaoyan',
        name: '娇艳',
        category: '情欲改造',
        desc: '身体会随着欲望的增加而变化，使胸部、臀部和嘴唇变得愈加丰满。',
        paramType: null,
      },
      {
        id: 'shouku',
        name: '受苦',
        category: '情欲改造',
        desc: '痛苦变为快感，温柔和友善变为恶心。强暴变为情欲，爱情则变为麻木。',
        paramType: null,
      },
      {
        id: 'faguang',
        name: '发光',
        category: '外显诱引',
        desc: '淫纹会发光。可穿透20cm厚的布料，或3cm厚的物体，使淫纹无法隐藏。',
        paramType: null,
      },
      {
        id: 'qiliang',
        name: '凄凉',
        category: '心神支配',
        desc: '失落、害怕与恐惧会产生最强烈的情欲。',
        paramType: null,
      },
      {
        id: 'gaixie',
        name: '改写',
        category: '心神支配',
        desc: '可命令其改写自身的性格与思维等方面，睡过一觉之后就会产生变化。暂时性效果。',
        paramType: 'singleCommand',
      },
      {
        id: 'chufa',
        name: '触发',
        category: '心神支配',
        desc: '刻上淫纹时，可使其对两个不同的短句产生反应。每当听到第一个短句时都会略微变得更加好色。听到第二个短句时则会略微变得更加服从。',
        paramType: 'triggerPhrases',
      },
      {
        id: 'jiefang',
        name: '解放',
        category: '外显诱引',
        desc: '无法在公众场合完全遮蔽自己的身体，只能穿着不会妨碍交合的衣物。款式可任意变化，通常包含使自己无法抗拒被侵犯的自我绑缚。',
        paramType: null,
      },
      {
        id: 'renwu',
        name: '任务',
        category: '心神支配',
        desc: '必须在24小时内完成指定的任务，完成之前无法回家或睡觉。如果未指定任务，则需要被陌生人爱抚五分钟。每周最多可指定五个任务。',
        paramType: 'timedTask',
      },
      {
        id: 'huimie',
        name: '毁灭',
        category: '精元异变',
        desc: '如果在怀孕时被中出，胚胎将死亡并在10天内液化。在此期间产生的高潮强烈程度与持续时间都是以往的三倍。可能会对此上瘾。',
        paramType: null,
      },
      {
        id: 'ningshi',
        name: '凝视',
        category: '外显诱引',
        desc: '每当被好色的目光盯着时，都会产生一种体内的震动棒被打开的感觉。第一次持续1分钟，随后当天每次触发都增加10秒。',
        paramType: null,
      },
      {
        id: 'hunsuo',
        name: '魂锁',
        category: '心神支配',
        desc: '无论是否合意，只要被男性亲吻就会无法入眠，直到被对方中出或被要求离开为止。效果也会在三个晚上后消失。',
        paramType: null,
      },
      {
        id: 'shendu_zhuanzhu',
        name: '深度专注',
        category: '情欲改造',
        desc: '可以细致地感受到性器内发生的一切，从阴唇开始到卵巢为止。脑海中可以显现出精液射入时的景象。受精会带来足以引起精神崩溃的高潮。',
        paramType: null,
      },
      {
        id: 'yinghe',
        name: '迎合',
        category: '心神支配',
        desc: '可感觉到10米内的男性对自身的意淫，并产生让对方的幻想变为现实的冲动。',
        paramType: null,
      },
      {
        id: 'mingan',
        name: '敏感',
        category: '情欲改造',
        desc: '原本性感带的敏感度增加三倍，且胸口往下直到大腿的部分都变得和原性感带一样敏感。',
        paramType: null,
      },
      {
        id: 'jiqu',
        name: '汲取',
        category: '精元异变',
        desc: '如果男性在触摸自身的同时高潮，会使对方整天感到精力充沛，并使自身精神萎靡不振。效果可累加。',
        paramType: null,
      },
      {
        id: 'jingyin',
        name: '精瘾',
        category: '精元异变',
        desc: '下次尝到精液时会对之上瘾。24小时未摄入精液会出现严重戒断反应。精液也可通过阴部和肛门摄入。',
        paramType: null,
      },
      {
        id: 'shouhua',
        name: '兽化',
        category: '情欲改造',
        desc: '性奋时会发出与自身最相似的动物般的叫声。在与男性亲热时则会发出他认为最贴切的动物叫声。',
        paramType: null,
      },
      {
        id: 'mangcong',
        name: '盲从',
        category: '心神支配',
        desc: '会相信男性说的任何话。信念受此影响而改变得越大，就会变得越温顺。变化的过程很慢，但效果永久。',
        paramType: null,
      },
      {
        id: 'shengzhi_gaochao',
        name: '生殖高潮',
        category: '精元异变',
        desc: '被中出时会变为拟似怀孕的状态，并在两小时后会产下胚胎大小的蛋。出产时会获得与痛楚同等程度的高潮。蛋被打破会使自身在一小时内变温顺。',
        paramType: null,
      },
      {
        id: 'miru',
        name: '泌乳',
        category: '情欲改造',
        desc: '胸部变大并开始分泌乳汁。被榨得越多快感越强烈。可能会对此上瘾。',
        paramType: null,
      },
      {
        id: 'mingling',
        name: '命令',
        category: '心神支配',
        desc: '被下命令时必须服从。只能同时下1个命令。未指定时命令持续1小时。',
        paramType: 'singleCommand',
      },
      {
        id: 'yinwen_zuzhou',
        name: '淫纹诅咒',
        category: '天命诅咒',
        exclusiveCurse: true,
        desc: '小腹上刻有无法消除的淫纹，每当情欲高涨时便会发光发热。需每日接受阳精灌溉，否则淫纹会带来钻心蚀骨的瘙痒，让人当众出丑。',
        paramType: null,
      },
    ];

    const CREST_BY_ID = new Map(CREST_CATALOG.map((c) => [c.id, c]));
    const CREST_BY_NAME = new Map(CREST_CATALOG.map((c) => [c.name, c]));

    const esc = (str) =>
      String(str == null ? '' : str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

    const unwrap = (v) =>
      Array.isArray(v) && v.length === 2 && typeof v[1] === 'string' ? v[0] : v;

    const isSuppressedFortune = (item) => {
      if (!item || typeof item !== 'object') return false;
      const sup = String(unwrap(item?.压制状态) || '').trim();
      if (sup && sup !== '正常' && /压制|封印|受损|禁锢|失效|禁用/.test(sup)) return true;
      const use = String(unwrap(item?.使用状态) || unwrap(item?.状态) || '').trim();
      if (use && /未激活|已耗尽|失效|封印|禁用/.test(use)) return true;
      return false;
    };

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
          console.warn('[feiyin-lingqi] parent host probe fallback:', err);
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
          console.warn('[feiyin-lingqi] host detection fallback:', err);
        }
        return false;
      }
    };

    const isFemaleEntity = (rawGender, rawObj, isDaoLv = false) => {
      const g = String(unwrap(rawGender) || unwrap(rawObj?.性别) || '').trim();
      if (g) {
        if (g.includes('女') || g.includes('雌') || g.includes('坤')) return true;
        if (g.includes('男') || g.includes('雄') || g.includes('乾')) return false;
      }
      const desc = `${String(unwrap(rawObj?.状态) || '')} ${String(unwrap(rawObj?.外观) || '')} ${String(unwrap(rawObj?.描述) || '')}`;
      if (/性转女|女体|化女/.test(desc)) return true;
      if (isDaoLv && (!g || g === '未知')) return true;
      return false;
    };

    const getActiveFortunesMap = (stat) => {
      const qy = unwrap(stat?.主角?.气运) || {};
      const activeSet = new Set();
      if (qy && typeof qy === 'object') {
        for (const [k, v] of Object.entries(qy)) {
          if (!k || k.startsWith('$')) continue;
          const entry = unwrap(v);
          if (!isSuppressedFortune(entry)) {
            activeSet.add(k.replace(/^真[·・.\-\s]*/, '').trim());
          }
        }
      }
      return {
        has: (name) => activeSet.has(name),
        hasKeyin: activeSet.has('淫纹刻印'),
        hasPainter: activeSet.has('淫纹画家'),
        hasForcedGarment: activeSet.has('强制着装'),
        hasCurse: activeSet.has('淫纹诅咒'),
        hasResonance: activeSet.has('淫纹共鸣'),
        hasBloodline: activeSet.has('血脉污染'),
        hasSemenMark: activeSet.has('精液印记'),
        hasLoveJuice: activeSet.has('爱液作画'),
      };
    };

    const getOutputMode = () => {
      try {
        const m = typeof bridge?.getOutputMode === 'function' ? bridge.getOutputMode() : 'main-chat';
        return m === 'extra-api' ? 'extra-api' : 'main-chat';
      } catch (err) {
        console.warn('[feiyin-lingqi] getOutputMode fallback:', err);
        return 'main-chat';
      }
    };

    const FALLBACK_SIGIL_SVG =
      '<path d="M40 50 C26 38 22 24 30 18 C35 15 39 19 40 24 C41 19 45 15 50 18 C58 24 54 38 40 50 Z" fill="none" stroke="currentColor" stroke-width="2.4"/>';

    const renderSigilSvg = (crest, colorHex = '#e35d7f') => {
      const c = crest || CREST_BY_ID.get('qingyu');
      const iconSrc = c && c.id ? CREST_ICON_WEBPS[c.id] : '';
      if (iconSrc) {
        return `<img class="dyw-fylq-sigil-img" src="${iconSrc}" alt="" decoding="async" />`;
      }
      return `<svg class="dyw-fylq-sigil-svg" viewBox="0 0 80 64" width="48" height="40" aria-hidden="true" style="color:${colorHex};">${FALLBACK_SIGIL_SVG}</svg>`;
    };

    // 仅工坊沙盒初始化预览态；酒馆实机环境强制返回纯净空态，严禁预置假淫纹
    const normalizeHeroState = (hs) =>
      hs && typeof hs === 'object'
        ? {
            crests: Array.isArray(hs.crests) ? hs.crests : [],
            consecutiveOrgasms: Number(hs.consecutiveOrgasms || 0),
            curseIrrigatedToday: Boolean(hs.curseIrrigatedToday),
            sexCount: Number(hs.sexCount || 0),
            orgasmCount: Number(hs.orgasmCount || 0),
          }
        : {
            crests: [],
            consecutiveOrgasms: 0,
            curseIrrigatedToday: false,
            sexCount: 0,
            orgasmCount: 0,
          };

    const ensureWidgetState = (stat) => {
      const raw = bridge.getWidgetState() || {};
      if (isRealSillyTavernHost()) {
        return {
          contracts: raw.contracts && typeof raw.contracts === 'object' ? raw.contracts : {},
          heroState: normalizeHeroState(raw.heroState),
          bloodlineTargets: Array.isArray(raw.bloodlineTargets) ? raw.bloodlineTargets : [],
          floorSnapshots: raw.floorSnapshots && typeof raw.floorSnapshots === 'object' ? raw.floorSnapshots : {},
          lastKnownChatId: raw.lastKnownChatId,
          lastKnownFloor: raw.lastKnownFloor,
        };
      }

      if (raw.seededVersion === 'v1' || raw.contracts) {
        return {
          contracts: raw.contracts && typeof raw.contracts === 'object' ? raw.contracts : {},
          heroState: normalizeHeroState(raw.heroState),
          bloodlineTargets: Array.isArray(raw.bloodlineTargets) ? raw.bloodlineTargets : [],
          floorSnapshots: raw.floorSnapshots && typeof raw.floorSnapshots === 'object' ? raw.floorSnapshots : {},
          lastKnownChatId: raw.lastKnownChatId,
          lastKnownFloor: raw.lastKnownFloor,
        };
      }

      const daoLv = unwrap(stat?.道侣) || {};
      const isWorkshopPreset = Boolean(daoLv && daoLv['瑶汐'] && daoLv['白薇']);
      if (!isWorkshopPreset) {
        return {
          contracts: {},
          heroState: normalizeHeroState(null),
          bloodlineTargets: [],
          floorSnapshots: {},
        };
      }

      const seeded = {
        seededVersion: 'v1',
        contracts: {
          'char::瑶汐': {
            targetName: '瑶汐',
            crests: [
              {
                slotId: 'seed_yaoxi_1',
                crestId: 'qingyu',
                crestName: '情欲',
                bodyPart: '小腹丹田',
                sourceFortune: '淫纹刻印',
                customParams: {},
                engravedAt: '工坊预置示例',
              },
            ],
            semenMarks: 6,
            consecutiveOrgasms: 1,
            currentPartner: '青云宗外门执事',
            pleasurePercent: 74,
            pleasureState: '绯纹微烫 · 春潮渐涌',
            sexCount: 12,
            orgasmCount: 19,
          },
        },
        heroState: {
          crests: [],
          consecutiveOrgasms: 2,
          curseIrrigatedToday: false,
          sexCount: 0,
          orgasmCount: 0,
        },
        bloodlineTargets: [
          {
            targetName: '赵无极',
            realmOrRole: '金丹后期 · 丹霞阁长老',
            note: '血脉已染灵纹印记，其后裔皆带世袭烙印',
            updatedAt: '工坊预置示例',
          },
        ],
        floorSnapshots: {},
      };
      bridge.setWidgetState(seeded);
      return seeded;
    };

    const resolveTargetEntry = (stat, targetName) => {
      const clean = String(targetName || '').trim();
      if (!clean) return null;
      const daoLv = unwrap(stat?.道侣);
      if (daoLv && typeof daoLv === 'object' && daoLv[clean]) {
        const obj = unwrap(daoLv[clean]);
        return {
          name: clean,
          bucket: '道侣',
          data: obj,
          isFemale: isFemaleEntity(obj?.性别, obj, true),
          bond: Number(unwrap(obj?.亲密) ?? 0),
          bondLabel: '亲密',
          daoHeart: Number(unwrap(obj?.道心) ?? 50),
          realm: String(unwrap(obj?.境界) || '未知境界'),
          status: String(unwrap(obj?.状态) || '正常'),
        };
      }
      const npcs = unwrap(stat?.人物);
      if (npcs && typeof npcs === 'object' && npcs[clean]) {
        const obj = unwrap(npcs[clean]);
        return {
          name: clean,
          bucket: '人物',
          data: obj,
          isFemale: isFemaleEntity(obj?.性别, obj, false),
          bond: Number(unwrap(obj?.好感) ?? 0),
          bondLabel: '好感',
          daoHeart: Number(unwrap(obj?.道心) ?? 50),
          realm: String(unwrap(obj?.境界) || '未知境界'),
          status: String(unwrap(obj?.关系阶段) || unwrap(obj?.状态) || '正常'),
        };
      }
      return null;
    };

    const evaluateRegularEligibility = (target) => {
      if (!target) {
        return { ok: false, reason: '未检测到在场目标数据' };
      }
      if (Number.isFinite(target.bond) && target.bond >= 60) {
        return { ok: true, reason: `${target.bondLabel}达标（${target.bond} ≥ 60）` };
      }
      if (Number.isFinite(target.daoHeart) && target.daoHeart <= 35) {
        return { ok: true, reason: `道心失守（${target.daoHeart} ≤ 35）` };
      }
      const statusBlob = `${target.status} ${String(unwrap(target.data?.描述) || '')} ${String(unwrap(target.data?.心声) || '')}`;
      if (/(双修|动情|调教|臣服|战败|俘虏|禁锢|束缚|催眠|发情|沉沦|屈服)/.test(statusBlob)) {
        return { ok: true, reason: '目标处于双修/调教/战败臣服态' };
      }
      return {
        ok: false,
        reason: `尚未达标（需${target.bondLabel} ≥ 60、道心 ≤ 35，或处于双修/调教/战败俘虏态；当前${target.bondLabel} ${target.bond} · 道心 ${target.daoHeart}）`,
      };
    };

    const collectResonanceNodes = (stat, state) => {
      const heroName = String(unwrap(stat?.主角?.姓名) || '').trim();
      const contracts = state.contracts || {};
      const nodeMap = new Map();

      // 1. 本插件已刻纹女修
      for (const [k, rec] of Object.entries(contracts)) {
        if (!rec || !Array.isArray(rec.crests) || rec.crests.length === 0) continue;
        const name = String(rec.targetName || k.replace(/^char::/, '')).trim();
        if (!name || name === heroName) continue;
        const target = resolveTargetEntry(stat, name);
        if (isPetOrUnknownFeiyinEntity(stat, name, target?.data)) continue;
        if (target && !target.isFemale) continue;
        nodeMap.set(name, {
          targetName: name,
          realm: target?.realm || '未知境界',
          crestNames: rec.crests.map((s) => s.crestName),
          currentPartner: String(rec.currentPartner || '').trim(),
          pleasurePercent: Math.max(0, Math.min(100, Number(rec.pleasurePercent || 0))),
          pleasureState: String(rec.pleasureState || '平静温养'),
          isWild: false,
        });
      }

      // 2. 自动扫描 stat_data 中带有淫纹/淫纹诅咒/契纹特征的野生持纹女修
      for (const bucketKey of ['道侣', '人物']) {
        const bucket = unwrap(stat?.[bucketKey]);
        if (!bucket || typeof bucket !== 'object') continue;
        for (const [name, rawVal] of Object.entries(bucket)) {
          if (!name || name.startsWith('$') || name === heroName || nodeMap.has(name)) continue;
          const entry = unwrap(rawVal);
          if (!entry || typeof entry !== 'object') continue;
          if (isPetOrUnknownFeiyinEntity(stat, name, entry)) continue;
          if (!isFemaleEntity(entry?.性别, entry, bucketKey === '道侣')) continue;
          const probeText = [
            unwrap(entry.印记),
            unwrap(entry.状态),
            unwrap(entry.外观),
            unwrap(entry.描述),
            unwrap(entry.气运),
            unwrap(entry.心声),
          ]
            .map((x) => (typeof x === 'string' ? x : JSON.stringify(x || '')))
            .join(' ');
          if (/(淫纹|淫纹诅咒|契纹|绯印|子宫纹)/.test(probeText)) {
            const existing = contracts[`char::${name}`] || {};
            const wildLabel = /淫纹诅咒/.test(probeText) ? '淫纹诅咒（野生）' : '野生淫纹';
            nodeMap.set(name, {
              targetName: name,
              realm: String(unwrap(entry.境界) || '未知境界'),
              crestNames: [wildLabel],
              currentPartner: String(existing.currentPartner || '').trim(),
              pleasurePercent: Math.max(0, Math.min(100, Number(existing.pleasurePercent || 35))),
              pleasureState: String(existing.pleasureState || '感应到野生灵纹同频微震'),
              isWild: true,
            });
          }
        }
      }

      return Array.from(nodeMap.values());
    };

    const resolveLiveChatAndFloor = (curState) => {
      try {
        const stHost = getSillyTavernHostSafe();
        if (stHost && typeof stHost.getContext === 'function') {
          const stCtx = stHost.getContext();
          if (stCtx && typeof stCtx === 'object') {
            const chatId = String(stCtx.chatId || stCtx.characterId || curState?.lastKnownChatId || 'default');
            const floorNum =
              Array.isArray(stCtx.chat) && stCtx.chat.length > 0
                ? stCtx.chat.length - 1
                : Number.isFinite(Number(curState?.lastKnownFloor))
                  ? Number(curState.lastKnownFloor)
                  : 0;
            return { chatId, floorNum };
          }
        }
      } catch (err) {
        if (err?.name !== 'SecurityError') {
          console.warn('[feiyin-lingqi] resolveLiveChatAndFloor fallback:', err);
        }
      }
      const fallbackChat = String(liveCtx?.chatId || curState?.lastKnownChatId || 'default');
      const fallbackFloor = Number.isFinite(Number(liveCtx?.floorId))
        ? Number(liveCtx.floorId)
        : Number.isFinite(Number(curState?.lastKnownFloor))
          ? Number(curState.lastKnownFloor)
          : 12;
      return { chatId: fallbackChat, floorNum: fallbackFloor };
    };

    const saveWithRollbackSnapshot = (mutator) => {
      const saved = bridge.setWidgetState((prev) => {
        const cur = prev && typeof prev === 'object' ? prev : {};
        const { chatId, floorNum } = resolveLiveChatAndFloor(cur);
        const snaps =
          cur.floorSnapshots && typeof cur.floorSnapshots === 'object'
            ? { ...cur.floorSnapshots }
            : {};
        const snapKey = `${chatId}::${floorNum}`;
        const hasExistingSnap = Boolean(snaps[snapKey]);
        const preSnapshot = {
          chatId,
          floorNum,
          prevState: {
            contracts: JSON.parse(JSON.stringify(cur.contracts || {})),
            heroState: JSON.parse(JSON.stringify(cur.heroState || {})),
            bloodlineTargets: JSON.parse(JSON.stringify(cur.bloodlineTargets || [])),
          },
        };
        const draft = {
          ...cur,
          seededVersion: 'v1',
          lastKnownChatId: chatId,
          lastKnownFloor: floorNum,
          contracts: JSON.parse(JSON.stringify(cur.contracts || {})),
          heroState: JSON.parse(
            JSON.stringify(
              normalizeHeroState(cur.heroState)
            )
          ),
          bloodlineTargets: JSON.parse(JSON.stringify(cur.bloodlineTargets || [])),
          floorSnapshots: snaps,
        };
        const next = mutator(draft);
        if (!next || next === cur) return cur;
        if (!hasExistingSnap) {
          next.floorSnapshots = { ...(next.floorSnapshots || snaps), [snapKey]: preSnapshot };
          const keys = Object.keys(next.floorSnapshots);
          if (keys.length > 24) {
            delete next.floorSnapshots[keys[0]];
          }
        }
        return next;
      });
      syncFeiyinStateToParallelFloor(resolveFeiyinParallelFloorState(rootEl, liveCtx, bridge), saved);
    };

    const dispatchAction = async (record, forceImmediate = false) => {
      const mode = getOutputMode();
      const immediate = forceImmediate || mode === 'extra-api';
      const res = await bridge.enqueueAction(record, { immediate });
      if (!immediate) {
        bridge.notify('info', `已挂入下轮主对话：${record.summary || record.text}`);
      } else {
        bridge.notify('success', `已触发即时推演：${record.summary || record.text}`);
      }
      render();
      return res;
    };

    // ===== 2. 图鉴子模态框（同时兼容 render / mount 回调与多槽位精准选槽替换） =====
    const openCrestCodexModal = (opts) => {
      const {
        mode, // 'engrave' | 'forced_garment' | 'semen_stack' | 'semen_replace' | 'love_stack' | 'love_replace'
        targetScope, // 'char' | 'user'
        targetName,
        slotIndex = 0,
        sourceFortune,
        costLabel = '',
      } = opts;

      const modalTitleMap = {
        engrave:
          targetScope === 'user'
            ? `挑选并永久自铭淫纹 · ${targetName}`
            : `挑选并烙印淫纹 · ${targetName}`,
        forced_garment: `强制着装破限绘纹 · ${targetName}`,
        semen_stack: `消耗10枚精液印记 · 叠加新纹（${targetName}）`,
        semen_replace: `消耗10枚精液印记 · 替换淫纹（${targetName}）`,
        love_stack: `耗3连潮爱液 · 叠加新纹（${targetName}）`,
        love_replace: `耗3连潮爱液 · 替换淫纹（${targetName}）`,
      };

      const isReplaceMode =
        mode === 'forced_garment' || mode === 'semen_replace' || mode === 'love_replace';
      const curState = ensureWidgetState(bridge.getStatData() || {});
      const existingCrests =
        targetScope === 'user'
          ? Array.isArray(curState.heroState?.crests)
            ? curState.heroState.crests
            : []
          : Array.isArray(curState.contracts?.[`char::${targetName}`]?.crests)
            ? curState.contracts[`char::${targetName}`].crests
            : [];

      const isMobileModal = getIsMobile();
      let activeCategory = '全部';
      let searchKeyword = '';
      let selectedSlotIndex = Math.max(
        0,
        Math.min(Number(slotIndex) || 0, Math.max(0, existingCrests.length - 1))
      );
      let selectedCrestId = 'qingyu';
      let selectedBodyPart =
        (isReplaceMode && existingCrests[selectedSlotIndex]?.bodyPart) || BODY_PARTS[0];
      let paramPhrase1 = '';
      let paramPhrase2 = '';
      let paramTask = '';
      let paramCommand = '';
      let isImeComposing = false;

      const renderModalBody = (modalBodyEl, modalApi) => {
        const closeModal = () => {
          if (typeof modalApi?.close === 'function') {
            modalApi.close();
          } else {
            bridge.closeSubModal?.();
          }
        };

        const maskEl = modalBodyEl.closest('.nyp-widget-submodal-mask');
        if (maskEl) {
          maskEl.setAttribute('data-fylq-mode', isMobileModal ? 'mobile' : 'desktop');
        }

        const docRef = modalBodyEl.ownerDocument || document;
        const wrap = docRef.createElement('div');
        wrap.className = `dyw-fylq-modal ${isMobileModal ? 'is-mobile-mode' : 'is-desktop-mode'}`;
        modalBodyEl.appendChild(wrap);

        // SillyTavern 输入隔离：composedPath + stopPropagation + IME 保护
        const guardKeys = (ev) => {
          const path = typeof ev.composedPath === 'function' ? ev.composedPath() : [];
          const inInput = path.some(
            (n) =>
              n &&
              n.tagName &&
              (n.tagName === 'INPUT' || n.tagName === 'TEXTAREA' || n.tagName === 'SELECT')
          );
          if (inInput) {
            if (ev.isComposing || ev.keyCode === 229 || isImeComposing) {
              ev.stopPropagation();
              return;
            }
            if (ev.key !== 'Escape') {
              ev.stopPropagation();
            }
          }
        };
        wrap.addEventListener('keydown', guardKeys);
        wrap.addEventListener('keyup', guardKeys);
        wrap.addEventListener('keypress', guardKeys);
        wrap.addEventListener('compositionstart', () => {
          isImeComposing = true;
        });
        wrap.addEventListener('compositionend', () => {
          isImeComposing = false;
        });

        const renderModal = () => {
          const activeEl =
            (wrap.getRootNode && wrap.getRootNode().activeElement) || document.activeElement;
          const focusedRole = activeEl?.getAttribute?.('data-fylq-input') || '';
          const selStart = typeof activeEl?.selectionStart === 'number' ? activeEl.selectionStart : null;

          const kw = searchKeyword.trim().toLowerCase();
          const filtered = CREST_CATALOG.filter((c) => {
            if (activeCategory !== '全部' && c.category !== activeCategory) return false;
            if (!kw) return true;
            return (
              c.name.toLowerCase().includes(kw) ||
              c.desc.toLowerCase().includes(kw) ||
              c.category.toLowerCase().includes(kw)
            );
          });

          const picked = CREST_BY_ID.get(selectedCrestId) || CREST_CATALOG[0];

          const slotSelectorHtml =
            isReplaceMode && existingCrests.length >= 2
              ? `
                <div class="dyw-fylq-field">
                  <label class="dyw-fylq-label">目标替换槽位（共 ${existingCrests.length} 枚，请指定欲覆写的槽位）</label>
                  <div class="dyw-fylq-tabs">
                    ${existingCrests
                      .map(
                        (sl, i) => `
                        <button type="button" class="dyw-fylq-tab ${selectedSlotIndex === i ? 'is-active' : ''}" data-fylq-target-slot="${i}">
                          槽位 #${i + 1}：${esc(sl.crestName || '常规淫纹')}（${esc(sl.bodyPart || '小腹丹田')}）
                        </button>
                      `
                      )
                      .join('')}
                  </div>
                </div>
              `
              : '';

          let extraParamHtml = '';
          if (picked.paramType === 'triggerPhrases') {
            extraParamHtml = `
              <div class="dyw-fylq-field">
                <label class="dyw-fylq-label">触发短句一（听到后略微变得更加好色）</label>
                <input class="dyw-fylq-input" data-fylq-input="phrase1" type="text" value="${esc(paramPhrase1)}" placeholder="例：春风拂槛" />
              </div>
              <div class="dyw-fylq-field">
                <label class="dyw-fylq-label">触发短句二（听到后略微变得更加服从）</label>
                <input class="dyw-fylq-input" data-fylq-input="phrase2" type="text" value="${esc(paramPhrase2)}" placeholder="例：跪听法旨" />
              </div>
            `;
          } else if (picked.paramType === 'timedTask') {
            extraParamHtml = `
              <div class="dyw-fylq-field">
                <label class="dyw-fylq-label">24小时指定任务（留空则按原图触发陌生人爱抚五分钟惩罚）</label>
                <input class="dyw-fylq-input" data-fylq-input="task" type="text" value="${esc(paramTask)}" placeholder="例：子时前独自前往洞府奉茶" />
              </div>
            `;
          } else if (picked.paramType === 'singleCommand') {
            extraParamHtml = `
              <div class="dyw-fylq-field">
                <label class="dyw-fylq-label">${picked.id === 'gaixie' ? '改写敕令（睡醒后生效的性格/思维改写）' : '初始命令（同时仅限1条，留空默认持续1小时）'}</label>
                <input class="dyw-fylq-input" data-fylq-input="command" type="text" value="${esc(paramCommand)}" placeholder="输入具体敕令内容" />
              </div>
            `;
          }

          wrap.innerHTML = `
            <div class="dyw-fylq-modal-controls">
              <div class="dyw-fylq-meta">
                目标：${esc(targetName)} · 来源气运：${esc(sourceFortune)}${costLabel ? ` · 消耗：${esc(costLabel)}` : ' · 常规烙印刻成后永久不可改祛'}
              </div>
              <div class="dyw-fylq-field">
                <input class="dyw-fylq-input" data-fylq-input="search" type="text" value="${esc(searchKeyword)}" placeholder="检索 32 枚图鉴淫纹名称或效果关键词..." />
              </div>
              <div class="dyw-fylq-tabs" role="tablist">
                ${CATEGORIES.map(
                  (cat) => `
                  <button type="button" class="dyw-fylq-tab ${activeCategory === cat ? 'is-active' : ''}" data-fylq-cat="${esc(cat)}">${esc(cat)}</button>
                `
                ).join('')}
              </div>
            </div>

            <div class="dyw-fylq-codex-grid">
              ${filtered
                .map((c) => {
                  const isCurse = Boolean(c.exclusiveCurse);
                  const isSelected = !isCurse && c.id === selectedCrestId;
                  return `
                    <button
                      type="button"
                      class="dyw-fylq-codex-card ${isSelected ? 'is-selected' : ''} ${isCurse ? 'is-locked-curse' : ''}"
                      data-fylq-pick="${esc(c.id)}"
                      ${isCurse ? 'disabled aria-disabled="true"' : ''}
                    >
                      <div class="dyw-fylq-sigil-box ${isCurse ? 'is-curse' : ''}">${renderSigilSvg(c, isCurse ? '#dc5656' : '#e35d7f')}</div>
                      <div class="dyw-fylq-crest-info">
                        <div class="dyw-fylq-crest-name">${esc(c.name)}</div>
                        <div class="dyw-fylq-crest-kv">${esc(c.category)}${isCurse ? ' · 天命专属不可手选' : ''}</div>
                        <div class="dyw-fylq-crest-desc">${esc(c.desc)}</div>
                      </div>
                    </button>
                  `;
                })
                .join('')}
            </div>

            <div class="dyw-fylq-modal-footer">
              ${slotSelectorHtml}
              <div class="dyw-fylq-field">
                <label class="dyw-fylq-label">烙印部位</label>
                <div class="dyw-fylq-tabs">
                  ${BODY_PARTS.map(
                    (bp) => `
                    <button type="button" class="dyw-fylq-tab ${selectedBodyPart === bp ? 'is-active' : ''}" data-fylq-part="${esc(bp)}">${esc(bp)}</button>
                  `
                  ).join('')}
                </div>
              </div>
              ${extraParamHtml}
              <div class="dyw-fylq-meta">
                当前选定：<span class="dyw-fylq-tone-crimson">${esc(picked.name)}</span> · 部位：${esc(selectedBodyPart)}${
                  isReplaceMode && existingCrests.length >= 2
                    ? ` · 替换槽位 #${selectedSlotIndex + 1}（${esc(existingCrests[selectedSlotIndex]?.crestName || '')}）`
                    : ''
                }
              </div>
              <div class="dyw-fylq-btn-row">
                <button type="button" class="dyw-fylq-btn" data-fylq-modal-cancel="1">取消</button>
                <button type="button" class="dyw-fylq-btn dyw-fylq-btn-primary" data-fylq-modal-confirm="1">
                  ${mode === 'engrave' ? `确认永久烙印「${esc(picked.name)}」` : `确认执行「${esc(picked.name)}」`}
                </button>
              </div>
            </div>
          `;

          const searchEl = wrap.querySelector('[data-fylq-input="search"]');
          if (searchEl) {
            searchEl.addEventListener('input', (e) => {
              searchKeyword = e.target.value;
              renderModal();
            });
          }
          const p1El = wrap.querySelector('[data-fylq-input="phrase1"]');
          if (p1El) p1El.addEventListener('input', (e) => { paramPhrase1 = e.target.value; });
          const p2El = wrap.querySelector('[data-fylq-input="phrase2"]');
          if (p2El) p2El.addEventListener('input', (e) => { paramPhrase2 = e.target.value; });
          const taskEl = wrap.querySelector('[data-fylq-input="task"]');
          if (taskEl) taskEl.addEventListener('input', (e) => { paramTask = e.target.value; });
          const cmdEl = wrap.querySelector('[data-fylq-input="command"]');
          if (cmdEl) cmdEl.addEventListener('input', (e) => { paramCommand = e.target.value; });

          if (focusedRole) {
            const restored = wrap.querySelector(`[data-fylq-input="${focusedRole}"]`);
            if (restored) {
              restored.focus();
              if (selStart != null && typeof restored.setSelectionRange === 'function') {
                try {
                  restored.setSelectionRange(selStart, selStart);
                } catch (err) {
                  console.warn('[feiyin-lingqi] restore selection failed:', err);
                }
              }
            }
          }
        };

        wrap.addEventListener('click', async (ev) => {
          const catBtn = ev.target.closest('[data-fylq-cat]');
          if (catBtn) {
            activeCategory = catBtn.getAttribute('data-fylq-cat') || '全部';
            renderModal();
            return;
          }
          const slotBtn = ev.target.closest('[data-fylq-target-slot]');
          if (slotBtn) {
            const nextIdx = Number(slotBtn.getAttribute('data-fylq-target-slot'));
            if (Number.isFinite(nextIdx) && nextIdx >= 0 && nextIdx < existingCrests.length) {
              selectedSlotIndex = nextIdx;
              if (existingCrests[nextIdx]?.bodyPart && BODY_PARTS.includes(existingCrests[nextIdx].bodyPart)) {
                selectedBodyPart = existingCrests[nextIdx].bodyPart;
              }
              renderModal();
            }
            return;
          }
          const pickBtn = ev.target.closest('[data-fylq-pick]');
          if (pickBtn && !pickBtn.disabled) {
            const cid = pickBtn.getAttribute('data-fylq-pick');
            const c = CREST_BY_ID.get(cid);
            if (c && !c.exclusiveCurse) {
              selectedCrestId = c.id;
              renderModal();
            }
            return;
          }
          const partBtn = ev.target.closest('[data-fylq-part]');
          if (partBtn) {
            selectedBodyPart = partBtn.getAttribute('data-fylq-part') || BODY_PARTS[0];
            renderModal();
            return;
          }
          if (ev.target.closest('[data-fylq-modal-cancel]')) {
            closeModal();
            return;
          }
          if (ev.target.closest('[data-fylq-modal-confirm]')) {
            const picked = CREST_BY_ID.get(selectedCrestId);
            if (!picked || picked.exclusiveCurse) {
              bridge.notify('warning', '淫纹诅咒为天命专属，不可手动选择');
              return;
            }
            const customParams = {};
            if (picked.paramType === 'triggerPhrases') {
              if (paramPhrase1.trim()) customParams.phrase1 = paramPhrase1.trim();
              if (paramPhrase2.trim()) customParams.phrase2 = paramPhrase2.trim();
            } else if (picked.paramType === 'timedTask' && paramTask.trim()) {
              customParams.task = paramTask.trim();
            } else if (picked.paramType === 'singleCommand' && paramCommand.trim()) {
              customParams.command = paramCommand.trim();
            }

            const newSlot = {
              slotId: `slot_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              crestId: picked.id,
              crestName: picked.name,
              bodyPart: selectedBodyPart,
              sourceFortune,
              isForcedGarment: mode === 'forced_garment',
              customParams,
              engravedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
            };

            let applied = false;
            let failReason = '';
            let replacedOldName = '';
            saveWithRollbackSnapshot((draft) => {
              if (targetScope === 'user') {
                const hs = draft.heroState;
                if (mode === 'engrave') {
                  if (hs.crests.length >= 1) {
                    failReason = '自身已永久铭刻常规淫纹，常规手段不可更改';
                    return null;
                  }
                  hs.crests = [newSlot];
                } else if (mode === 'love_stack' || mode === 'love_replace') {
                  if (Number(hs.consecutiveOrgasms || 0) < 3) {
                    failReason = '连续高潮爱液不足 3 次';
                    return null;
                  }
                  hs.consecutiveOrgasms = Math.max(0, Number(hs.consecutiveOrgasms) - 3);
                  if (mode === 'love_stack') {
                    hs.crests.push(newSlot);
                  } else if (hs.crests.length > 0) {
                    const idx = Math.max(0, Math.min(selectedSlotIndex, hs.crests.length - 1));
                    replacedOldName = hs.crests[idx]?.crestName || '';
                    hs.crests[idx] = newSlot;
                  } else {
                    hs.crests = [newSlot];
                  }
                } else {
                  hs.crests = [newSlot];
                }
                applied = true;
                return draft;
              }

              const key = `char::${targetName}`;
              const rec = draft.contracts[key] || {
                targetName,
                crests: [],
                semenMarks: 0,
                consecutiveOrgasms: 0,
                currentPartner: '',
                pleasurePercent: 0,
                pleasureState: '平静',
                sexCount: 0,
                orgasmCount: 0,
              };

              if (mode === 'engrave') {
                if (rec.crests.length >= 1) {
                  failReason = '该角色已永久烙印淫纹，常规手段不可更改';
                  return null;
                }
                rec.crests = [newSlot];
              } else if (mode === 'forced_garment') {
                if (rec.crests.length === 0) {
                  rec.crests = [newSlot];
                } else {
                  const idx = Math.max(0, Math.min(selectedSlotIndex, rec.crests.length - 1));
                  replacedOldName = rec.crests[idx]?.crestName || '';
                  rec.crests[idx] = newSlot;
                }
              } else if (mode === 'semen_stack' || mode === 'semen_replace') {
                if (Number(rec.semenMarks || 0) < 10) {
                  failReason = '该目标体内精液印记不足 10 枚';
                  return null;
                }
                rec.semenMarks = Math.max(0, Number(rec.semenMarks) - 10);
                if (mode === 'semen_stack') {
                  rec.crests.push(newSlot);
                } else if (rec.crests.length > 0) {
                  const idx = Math.max(0, Math.min(selectedSlotIndex, rec.crests.length - 1));
                  replacedOldName = rec.crests[idx]?.crestName || '';
                  rec.crests[idx] = newSlot;
                } else {
                  rec.crests = [newSlot];
                }
              } else if (mode === 'love_stack' || mode === 'love_replace') {
                if (Number(draft.heroState.consecutiveOrgasms || 0) < 3) {
                  failReason = '连续高潮爱液不足 3 次';
                  return null;
                }
                draft.heroState.consecutiveOrgasms = Math.max(
                  0,
                  Number(draft.heroState.consecutiveOrgasms) - 3
                );
                if (mode === 'love_stack') {
                  rec.crests.push(newSlot);
                } else if (rec.crests.length > 0) {
                  const idx = Math.max(0, Math.min(selectedSlotIndex, rec.crests.length - 1));
                  replacedOldName = rec.crests[idx]?.crestName || '';
                  rec.crests[idx] = newSlot;
                } else {
                  rec.crests = [newSlot];
                }
              }

              draft.contracts[key] = rec;
              applied = true;
              return draft;
            });

            if (!applied) {
              bridge.notify('warning', failReason || '执行条件未满足');
              return;
            }

            closeModal();

            const verbMap = {
              engrave: targetScope === 'user' ? '永久自铭' : '永久烙印',
              forced_garment: '发动强制着装添改',
              semen_stack: '消耗10枚精液印记叠加',
              semen_replace: '消耗10枚精液印记替换',
              love_stack: '消耗连续3次高潮爱液叠加',
              love_replace: '消耗连续3次高潮爱液替换',
            };
            const replaceSuffix = replacedOldName ? `（覆盖原「${replacedOldName}」）` : '';
            const extraTxt =
              customParams.phrase1 || customParams.phrase2
                ? `（触发短句：好色「${customParams.phrase1 || '未设'}」/ 服从「${customParams.phrase2 || '未设'}」）`
                : customParams.task
                  ? `（24h任务：${customParams.task}）`
                  : customParams.command
                    ? `（敕令：${customParams.command}）`
                    : '';

            const summaryText =
              targetScope === 'user'
                ? `${targetName}在自身${verbMap[mode] || '自铭'}「${picked.name}」${replaceSuffix}`
                : `对${targetName}${verbMap[mode] || '烙印'}「${picked.name}」${replaceSuffix}`;
            const detailText =
              targetScope === 'user'
                ? `女主「${targetName}」催动「${sourceFortune}」，于自身${selectedBodyPart}${verbMap[mode] || '自铭'}淫纹【${picked.name}】${replaceSuffix}${extraTxt}。规则：${picked.desc}`
                : `通过「${sourceFortune}」对「${targetName}」的${selectedBodyPart}${verbMap[mode] || '烙印'}淫纹【${picked.name}】${replaceSuffix}${extraTxt}。规则：${picked.desc}`;

            await dispatchAction({
              kind: targetScope === 'user' && mode === 'engrave' ? 'user_engrave' : mode,
              targetName,
              crestId: picked.id,
              crestName: picked.name,
              bodyPart: selectedBodyPart,
              sourceFortune,
              summary: summaryText,
              text: detailText,
            });
          }
        });

        renderModal();
      };

      bridge.openSubModal({
        title: modalTitleMap[mode] || `绯印灵契图鉴 · ${targetName}`,
        render: renderModalBody,
        mount: renderModalBody,
      });
    };

    // ===== 2b. 多槽位指定消除确认子弹窗（持有 2~4 枚常规淫纹时精确挑选抹除槽位） =====
    const openSlotRemoveModal = (opts) => {
      const { act, targetScope, targetName, crests } = opts;
      const costText = act === 'semen_remove' ? '消耗 10 枚精液印记' : '消耗连续高潮 3 次爱液';
      const isMobileModal = getIsMobile();
      let selectedIdx = 0;

      const renderRemoveBody = (modalBodyEl, modalApi) => {
        const closeModal = () => {
          if (typeof modalApi?.close === 'function') {
            modalApi.close();
          } else {
            bridge.closeSubModal?.();
          }
        };

        const maskEl = modalBodyEl.closest('.nyp-widget-submodal-mask');
        if (maskEl) {
          maskEl.setAttribute('data-fylq-mode', isMobileModal ? 'mobile' : 'desktop');
        }

        const docRef = modalBodyEl.ownerDocument || document;
        const wrap = docRef.createElement('div');
        wrap.className = `dyw-fylq-modal ${isMobileModal ? 'is-mobile-mode' : 'is-desktop-mode'}`;
        modalBodyEl.appendChild(wrap);

        const renderRemoveView = () => {
          const pickedSlot = crests[selectedIdx] || crests[0];
          wrap.innerHTML = `
            <div class="dyw-fylq-meta">
              目标：${esc(targetName)} · ${esc(costText)} · 请指定要洗去的 1 枚常规淫纹（共 ${crests.length} 枚）
            </div>
            <div class="dyw-fylq-slot-remove-list">
              ${crests
                .map((sl, i) => {
                  const c = CREST_BY_ID.get(sl.crestId) || CREST_BY_NAME.get(sl.crestName) || CREST_CATALOG[0];
                  return `
                    <button
                      type="button"
                      class="dyw-fylq-slot-option ${selectedIdx === i ? 'is-selected' : ''}"
                      data-fylq-rem-idx="${i}"
                    >
                      <div class="dyw-fylq-sigil-box">${renderSigilSvg(c, '#dc5656')}</div>
                      <div class="dyw-fylq-crest-info">
                        <div class="dyw-fylq-crest-name">槽位 #${i + 1} · ${esc(sl.crestName || c.name)}</div>
                        <div class="dyw-fylq-crest-kv">${esc(sl.bodyPart || '小腹丹田')} · ${esc(sl.sourceFortune || '淫纹刻印')}</div>
                        <div class="dyw-fylq-crest-desc">${esc(c.desc)}</div>
                      </div>
                    </button>
                  `;
                })
                .join('')}
            </div>
            <div class="dyw-fylq-modal-footer">
              <div class="dyw-fylq-meta">
                将消除：<span class="dyw-fylq-tone-danger">槽位 #${selectedIdx + 1}「${esc(pickedSlot?.crestName || '常规淫纹')}」</span>（${esc(costText)}）
              </div>
              <div class="dyw-fylq-btn-row">
                <button type="button" class="dyw-fylq-btn" data-fylq-rem-cancel="1">取消</button>
                <button type="button" class="dyw-fylq-btn dyw-fylq-btn-danger" data-fylq-rem-confirm="1">
                  确认消除「${esc(pickedSlot?.crestName || '常规淫纹')}」
                </button>
              </div>
            </div>
          `;
        };

        wrap.addEventListener('click', async (ev) => {
          const optBtn = ev.target.closest('[data-fylq-rem-idx]');
          if (optBtn) {
            const idx = Number(optBtn.getAttribute('data-fylq-rem-idx'));
            if (Number.isFinite(idx) && idx >= 0 && idx < crests.length) {
              selectedIdx = idx;
              renderRemoveView();
            }
            return;
          }
          if (ev.target.closest('[data-fylq-rem-cancel]')) {
            closeModal();
            return;
          }
          if (ev.target.closest('[data-fylq-rem-confirm]')) {
            const ok = await executeRemoveCrestSlot(act, targetScope, targetName, selectedIdx);
            if (ok) closeModal();
          }
        });

        renderRemoveView();
      };

      bridge.openSubModal({
        title: `指定消除常规淫纹 · ${targetName}`,
        render: renderRemoveBody,
        mount: renderRemoveBody,
      });
    };

    const executeRemoveCrestSlot = async (act, targetScope, targetLabel, slotIdx) => {
      let removedName = '';
      let failReason = '';
      saveWithRollbackSnapshot((draft) => {
        if (targetScope === 'user' || act === 'user_love_remove') {
          if (Number(draft.heroState.consecutiveOrgasms || 0) < 3) {
            failReason = '连续高潮爱液不足 3 次';
            return null;
          }
          if (!draft.heroState.crests.length) {
            failReason = '当前没有可消除的常规淫纹';
            return null;
          }
          const idx = Math.max(0, Math.min(Number(slotIdx) || 0, draft.heroState.crests.length - 1));
          const [removed] = draft.heroState.crests.splice(idx, 1);
          removedName = removed?.crestName || '常规淫纹';
          draft.heroState.consecutiveOrgasms = Math.max(0, Number(draft.heroState.consecutiveOrgasms) - 3);
          return draft;
        }
        const key = `char::${targetLabel}`;
        const rec = draft.contracts[key];
        if (!rec || !Array.isArray(rec.crests) || rec.crests.length === 0) {
          failReason = '该目标当前无常规淫纹可消除';
          return null;
        }
        if (act === 'semen_remove') {
          if (Number(rec.semenMarks || 0) < 10) {
            failReason = '精液印记不足 10 枚';
            return null;
          }
          rec.semenMarks = Math.max(0, Number(rec.semenMarks) - 10);
        } else {
          if (Number(draft.heroState.consecutiveOrgasms || 0) < 3) {
            failReason = '连续高潮爱液不足 3 次';
            return null;
          }
          draft.heroState.consecutiveOrgasms = Math.max(0, Number(draft.heroState.consecutiveOrgasms) - 3);
        }
        const idx = Math.max(0, Math.min(Number(slotIdx) || 0, rec.crests.length - 1));
        const [removed] = rec.crests.splice(idx, 1);
        removedName = removed?.crestName || '常规淫纹';
        return draft;
      });

      if (failReason) {
        bridge.notify('warning', failReason);
        return false;
      }
      const costText = act === 'semen_remove' ? '消耗10枚精液印记' : '消耗连续高潮3次爱液';
      await dispatchAction({
        kind: act,
        targetName: targetLabel,
        summary: `${costText}消除${targetLabel}的「${removedName}」`,
        text: `${costText}，彻底洗去并消除了「${targetLabel}」身上的常规淫纹【${removedName}】。`,
      });
      return true;
    };

    // ===== 3. 主面板渲染函数（严格区分 char / user 双端） =====
    let rootWrap = null;
    let isRootComposing = false;
    let bloodlineDraftName = '';
    let bloodlineDraftRole = '';
    let orderDraftBySlot = {};
    let heroOrderDraftBySlot = {};

    const render = () => {
      // SillyTavern 焦点防抖保护：用户正在本组件内输入时不重绘覆盖光标
      const rootNode = rootEl.getRootNode ? rootEl.getRootNode() : document;
      const activeEl = rootNode?.activeElement || document.activeElement;
      if (
        activeEl &&
        rootEl.contains(activeEl) &&
        (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA')
      ) {
        return;
      }

      const stat = bridge.getStatData() || {};
      const state = ensureWidgetState(stat);
      const fortunes = getActiveFortunesMap(stat);
      const hero = unwrap(stat?.主角) || {};
      const heroName = String(unwrap(hero?.姓名) || '主角').trim();
      const heroIsFemale = isFemaleEntity(hero?.性别, hero, false);
      const isMobile = getIsMobile();
      const side = getSide();
      const debugForce = getDebugForceUnlock();
      const outputMode = getOutputMode();
      const pending = typeof bridge.getPendingActions === 'function' ? bridge.getPendingActions() : [];

      if (!rootWrap) {
        rootWrap = document.createElement('div');
        rootEl.innerHTML = '';
        rootEl.appendChild(rootWrap);

        const guardRootKeys = (ev) => {
          const path = typeof ev.composedPath === 'function' ? ev.composedPath() : [];
          const inInput = path.some(
            (n) =>
              n &&
              n.tagName &&
              (n.tagName === 'INPUT' || n.tagName === 'TEXTAREA' || n.tagName === 'SELECT')
          );
          if (inInput) {
            if (ev.isComposing || ev.keyCode === 229 || isRootComposing) {
              ev.stopPropagation();
              return;
            }
            if (ev.key !== 'Escape') {
              ev.stopPropagation();
            }
          }
        };
        rootWrap.addEventListener('keydown', guardRootKeys);
        rootWrap.addEventListener('keyup', guardRootKeys);
        rootWrap.addEventListener('keypress', guardRootKeys);
        rootWrap.addEventListener('compositionstart', () => {
          isRootComposing = true;
        });
        rootWrap.addEventListener('compositionend', () => {
          isRootComposing = false;
        });
      }

      rootWrap.className = `dyw-fylq ${isMobile ? 'is-mobile-mode' : 'is-desktop-mode'}`;

      const pendingBannerHtml =
        pending.length > 0
          ? `
          <div class="dyw-fylq-pending-bar">
            <div class="dyw-fylq-pending-text">
              <span class="dyw-fylq-tone-jade">✦ 已挂入下轮主对话（${pending.length}条）</span>：${esc(
                pending[pending.length - 1]?.summary || pending[pending.length - 1]?.text || '待结算灵纹动作'
              )}
            </div>
            <div class="dyw-fylq-btn-row">
              <button type="button" class="dyw-fylq-btn dyw-fylq-btn-jade" data-fylq-act="sync_pending_now">⚡ 改为静默即时同步</button>
              <button type="button" class="dyw-fylq-btn" data-fylq-act="clear_pending">✕ 撤回待办</button>
            </div>
          </div>
        `
          : '';

      if (side === 'char') {
        const charName = getTargetCharName();
        const target = resolveTargetEntry(stat, charName);
        if (
          liveCtx?.isSpiritPet ||
          isPetOrUnknownFeiyinEntity(stat, charName, target?.data) ||
          (target && !target.isFemale && !(heroIsFemale && fortunes.hasPainter))
        ) {
          rootWrap.innerHTML = '';
          rootWrap.hidden = true;
          return;
        }
        rootWrap.hidden = false;
        const key = `char::${charName}`;
        const rec = state.contracts[key] || {
          targetName: charName,
          crests: [],
          semenMarks: 0,
          consecutiveOrgasms: 0,
          currentPartner: '',
          pleasurePercent: 0,
          pleasureState: '平静',
          sexCount: 0,
          orgasmCount: 0,
        };
        const crests = Array.isArray(rec.crests) ? rec.crests : [];
        const elig = evaluateRegularEligibility(target);
        const targetBlob = JSON.stringify(target?.data || {});
        const targetHasCurse = /淫纹诅咒/.test(targetBlob);
        const canRegularEngrave =
          (fortunes.hasKeyin && (target ? target.isFemale : true)) ||
          fortunes.hasPainter ||
          (debugForce &&
            (target ? target.isFemale : true) &&
            !fortunes.hasForcedGarment &&
            !fortunes.hasSemenMark &&
            !fortunes.hasLoveJuice);
        const primaryFortuneLabel = fortunes.hasPainter
          ? '淫纹画家'
          : fortunes.hasKeyin
            ? '淫纹刻印'
            : !heroIsFemale && fortunes.hasForcedGarment
              ? '强制着装'
              : fortunes.hasSemenMark
                ? '精液印记'
                : fortunes.hasLoveJuice
                  ? '爱液作画'
                  : '淫纹刻印';

        const semenMarks = Number(rec.semenMarks || 0);
        const loveOrgasms = Number(state.heroState?.consecutiveOrgasms || 0);
        const showForcedGarment = !heroIsFemale && fortunes.hasForcedGarment && (target ? target.isFemale : true);
        const showSemenPanel = fortunes.hasSemenMark && (target ? target.isFemale : true);
        const showLovePanel = fortunes.hasLoveJuice;

        const curseRowHtml = targetHasCurse
          ? (() => {
              const curseCrest = CREST_BY_ID.get('yinwen_zuzhou');
              return `
                <div class="dyw-fylq-section dyw-fylq-section-curse">
                  <div class="dyw-fylq-sec-hd">
                    <span class="dyw-fylq-sec-title dyw-fylq-tone-danger">天命专属 · 淫纹诅咒</span>
                    <span class="dyw-fylq-sec-sub">气运伴生 · 不可手选/不可祛除</span>
                  </div>
                  <div class="dyw-fylq-crest-row">
                    <div class="dyw-fylq-sigil-box is-curse">${renderSigilSvg(curseCrest, '#dc5656')}</div>
                    <div class="dyw-fylq-crest-info">
                      <div class="dyw-fylq-crest-name">${esc(curseCrest.name)}</div>
                      <div class="dyw-fylq-crest-desc">${esc(curseCrest.desc)}</div>
                    </div>
                  </div>
                </div>
              `;
            })()
          : '';

        const crestsListHtml =
          crests.length === 0
            ? `
            <div class="dyw-fylq-empty">
              当前尚未烙印常规淫纹。${
                elig.ok
                  ? `<span class="dyw-fylq-tone-jade">已满足烙印条件（${esc(elig.reason)}）</span>，刻成后常规手段不可更改、不可祛除。`
                  : `<span class="dyw-fylq-tone-gold">${esc(elig.reason)}</span>`
              }
            </div>
            ${
              canRegularEngrave
                ? `<button type="button" class="dyw-fylq-btn dyw-fylq-btn-primary dyw-fylq-btn-full" data-fylq-act="open_engrave" ${
                    elig.ok ? '' : 'disabled'
                  }>✦ 挑选并永久烙印淫纹（32图鉴）</button>`
                : ''
            }
          `
            : `
            <div class="dyw-fylq-meta">
              契约状态：<span class="dyw-fylq-tone-crimson">已入髓固化（${crests.length}枚）</span> · 常规手段不可更改或祛除
            </div>
            ${crests
              .map((sl, idx) => {
                const c = CREST_BY_ID.get(sl.crestId) || CREST_BY_NAME.get(sl.crestName) || CREST_CATALOG[0];
                const p = sl.customParams || {};
                const paramSummary =
                  c.paramType === 'triggerPhrases'
                    ? `好色短句：${p.phrase1 || '未设'} · 服从短句：${p.phrase2 || '未设'}`
                    : c.paramType === 'timedTask'
                      ? `24h任务：${p.task || '未指定（触发陌生人爱抚惩罚）'}`
                      : c.paramType === 'singleCommand'
                        ? `当前敕令：${p.command || '待下达'}`
                        : c.paramType === 'bodyCounters'
                          ? `体表显化计数：交合 ${Number(rec.sexCount || 0)} 次 · 高潮 ${Number(rec.orgasmCount || 0)} 次`
                          : '';

                const orderControlHtml =
                  c.paramType === 'timedTask' || c.paramType === 'singleCommand'
                    ? `
                    <div class="dyw-fylq-field">
                      <input class="dyw-fylq-input" data-fylq-order-input="${idx}" type="text" value="${esc(orderDraftBySlot[idx] || '')}" placeholder="${
                        c.paramType === 'timedTask' ? '下达新的24小时任务...' : '下达新的单一命令/改写指令...'
                      }" />
                      <button type="button" class="dyw-fylq-btn dyw-fylq-btn-gold" data-fylq-act="issue_order" data-slot-idx="${idx}">
                        下达「${esc(c.name)}」敕令
                      </button>
                    </div>
                  `
                    : c.paramType === 'triggerPhrases'
                      ? `
                    <div class="dyw-fylq-btn-row">
                      <button type="button" class="dyw-fylq-btn dyw-fylq-btn-gold" data-fylq-act="fire_trigger" data-slot-idx="${idx}" data-phrase-num="1">念出好色短句</button>
                      <button type="button" class="dyw-fylq-btn dyw-fylq-btn-gold" data-fylq-act="fire_trigger" data-slot-idx="${idx}" data-phrase-num="2">念出服从短句</button>
                    </div>
                  `
                      : '';

                return `
                  <div class="dyw-fylq-crest-row">
                    <div class="dyw-fylq-sigil-box">${renderSigilSvg(c, '#e35d7f')}</div>
                    <div class="dyw-fylq-crest-info">
                      <div class="dyw-fylq-crest-name">${esc(c.name)}</div>
                      <div class="dyw-fylq-crest-kv">${esc(sl.bodyPart || '小腹丹田')} · ${esc(sl.sourceFortune || '淫纹刻印')}${sl.isForcedGarment ? ' · 血肉衣装覆写' : ''}</div>
                      <div class="dyw-fylq-crest-desc">${esc(c.desc)}</div>
                      ${paramSummary ? `<div class="dyw-fylq-crest-kv dyw-fylq-tone-gold">${esc(paramSummary)}</div>` : ''}
                      ${orderControlHtml}
                    </div>
                  </div>
                `;
              })
              .join('')}
          `;

        const forcedGarmentHtml = showForcedGarment
          ? `
            <div class="dyw-fylq-section dyw-fylq-section-forced">
              <div class="dyw-fylq-sec-hd">
                <span class="dyw-fylq-sec-title dyw-fylq-tone-gold">强制着装 · 血肉衣装破限</span>
                <span class="dyw-fylq-sec-sub">无视常规门槛 · 可添加或覆盖替换</span>
              </div>
              <div class="dyw-fylq-meta">
                男主发动「强制着装」为女修披上血肉衣装时，可直接刻画 1 枚淫纹或覆盖替换其当前淫纹。
              </div>
              <button type="button" class="dyw-fylq-btn dyw-fylq-btn-gold dyw-fylq-btn-full" data-fylq-act="open_forced_garment">
                ${crests.length === 0 ? '✦ 发动强制着装 · 无门槛添加淫纹' : '✦ 发动强制着装 · 覆盖替换当前淫纹'}
              </button>
            </div>
          `
          : '';

        const semenPanelHtml = showSemenPanel
          ? `
            <div class="dyw-fylq-section dyw-fylq-section-essence">
              <div class="dyw-fylq-sec-hd">
                <span class="dyw-fylq-sec-title">精液印记 · 定量破限绘改</span>
                <span class="dyw-fylq-sec-sub dyw-fylq-tone-gold">${semenMarks} / 10 枚</span>
              </div>
              <div class="dyw-fylq-bar-track">
                <div class="dyw-fylq-bar-fill dyw-fylq-bar-fill-gold" style="transform:scaleX(${Math.min(1, semenMarks / 10).toFixed(3)})"></div>
              </div>
              <div class="dyw-fylq-meta">
                消耗 10 枚精液印记可破限无限叠加新纹、替换或消除常规淫纹。
              </div>
              <div class="dyw-fylq-btn-row">
                <button type="button" class="dyw-fylq-btn" data-fylq-act="add_semen_mark">+1 凝结精印</button>
                <button type="button" class="dyw-fylq-btn dyw-fylq-btn-primary" data-fylq-act="semen_stack" ${semenMarks >= 10 ? '' : 'disabled'}>耗10印·叠加新纹</button>
                <button type="button" class="dyw-fylq-btn dyw-fylq-btn-gold" data-fylq-act="semen_replace" ${semenMarks >= 10 && crests.length > 0 ? '' : 'disabled'}>耗10印·替换淫纹</button>
                <button type="button" class="dyw-fylq-btn dyw-fylq-btn-danger" data-fylq-act="semen_remove" ${semenMarks >= 10 && crests.length > 0 ? '' : 'disabled'}>耗10印·消除淫纹</button>
              </div>
            </div>
          `
          : '';

        const loveJuicePanelHtml = showLovePanel
          ? `
            <div class="dyw-fylq-section dyw-fylq-section-essence">
              <div class="dyw-fylq-sec-hd">
                <span class="dyw-fylq-sec-title">爱液作画 · 连潮灵墨破限</span>
                <span class="dyw-fylq-sec-sub dyw-fylq-tone-crimson">连续高潮 ${loveOrgasms} / 3 次</span>
              </div>
              <div class="dyw-fylq-bar-track">
                <div class="dyw-fylq-bar-fill" style="transform:scaleX(${Math.min(1, loveOrgasms / 3).toFixed(3)})"></div>
              </div>
              <div class="dyw-fylq-meta">
                集满并消耗连续高潮 3 次的爱液，可破限无限叠加新纹、替换或消除该目标的常规淫纹。
              </div>
              <div class="dyw-fylq-btn-row">
                <button type="button" class="dyw-fylq-btn" data-fylq-act="add_love_orgasm">+1 采撷高潮爱液</button>
                <button type="button" class="dyw-fylq-btn dyw-fylq-btn-primary" data-fylq-act="love_stack" ${loveOrgasms >= 3 ? '' : 'disabled'}>耗3潮爱液·叠加</button>
                <button type="button" class="dyw-fylq-btn dyw-fylq-btn-gold" data-fylq-act="love_replace" ${loveOrgasms >= 3 && crests.length > 0 ? '' : 'disabled'}>耗3潮爱液·替换</button>
                <button type="button" class="dyw-fylq-btn dyw-fylq-btn-danger" data-fylq-act="love_remove" ${loveOrgasms >= 3 && crests.length > 0 ? '' : 'disabled'}>耗3潮爱液·消除</button>
              </div>
            </div>
          `
          : '';

        rootWrap.innerHTML = `
          <div class="dyw-fylq-head">
            <div class="dyw-fylq-title-wrap">
              <div class="dyw-fylq-title">绯印灵契 · ${esc(charName || '未选目标')}</div>
              <div class="dyw-fylq-meta">
                ${target ? `${esc(target.realm)} · ${esc(target.bondLabel)} ${target.bond} · 道心 ${target.daoHeart}` : '待识别在场目标'} · ${outputMode === 'extra-api' ? '⚡ 分神推演' : '✦ 随卷直出'}
              </div>
            </div>
          </div>
          ${pendingBannerHtml}
          ${curseRowHtml}
          <div class="dyw-fylq-section">
            <div class="dyw-fylq-sec-hd">
              <span class="dyw-fylq-sec-title">灵纹契约档案</span>
              <span class="dyw-fylq-sec-sub">${esc(primaryFortuneLabel)}</span>
            </div>
            ${crestsListHtml}
          </div>
          ${forcedGarmentHtml}
          ${semenPanelHtml}
          ${loveJuicePanelHtml}
        `;
      } else {
        rootWrap.hidden = false;
        // ===== User 右栏视图：女主总枢（淫纹诅咒 + 自身契纹/爱液作画 + 淫纹共鸣 + 血脉污染）/ 男主仅血脉污染 =====
        const heroCrests = Array.isArray(state.heroState?.crests) ? state.heroState.crests : [];
        const loveOrgasms = Number(state.heroState?.consecutiveOrgasms || 0);
        const resonanceNodes = collectResonanceNodes(stat, state);
        const bloodlineList = Array.isArray(state.bloodlineTargets) ? state.bloodlineTargets : [];
        const curseCrest = CREST_BY_ID.get('yinwen_zuzhou');

        const heroCurseHtml =
          heroIsFemale && fortunes.hasCurse
            ? `
            <div class="dyw-fylq-section dyw-fylq-section-curse">
              <div class="dyw-fylq-sec-hd">
                <span class="dyw-fylq-sec-title dyw-fylq-tone-danger">天命专属 · 淫纹诅咒</span>
                <span class="dyw-fylq-sec-sub">${state.heroState?.curseIrrigatedToday ? '今日已承阳精温养' : '待阳精灌溉 · 情动发热'}</span>
              </div>
              <div class="dyw-fylq-crest-row">
                <div class="dyw-fylq-sigil-box is-curse">${renderSigilSvg(curseCrest, '#dc5656')}</div>
                <div class="dyw-fylq-crest-info">
                  <div class="dyw-fylq-crest-name">${esc(curseCrest.name)}</div>
                  <div class="dyw-fylq-crest-kv">小腹丹田 · 气运自带 · 不可手选添加亦不可常规消除</div>
                  <div class="dyw-fylq-crest-desc">${esc(curseCrest.desc)}</div>
                </div>
              </div>
              <button type="button" class="dyw-fylq-btn dyw-fylq-btn-danger dyw-fylq-btn-full" data-fylq-act="toggle_curse_irrigation">
                ${state.heroState?.curseIrrigatedToday ? '标记为待灌溉状态' : '记入今日已受阳精灌溉'}
              </button>
            </div>
          `
            : '';

        const canHeroRegularEngrave =
          heroIsFemale &&
          (fortunes.hasKeyin ||
            fortunes.hasPainter ||
            (debugForce && !fortunes.hasLoveJuice && !fortunes.hasCurse && !fortunes.hasResonance && !fortunes.hasBloodline));
        const heroPrimaryFortuneLabel = fortunes.hasPainter
          ? '淫纹画家'
          : fortunes.hasKeyin
            ? '淫纹刻印'
            : fortunes.hasLoveJuice
              ? '爱液作画'
              : '自身契纹';

        const heroSelfCrestHtml =
          heroIsFemale &&
          (canHeroRegularEngrave || fortunes.hasLoveJuice || heroCrests.length > 0)
            ? `
            <div class="dyw-fylq-section">
              <div class="dyw-fylq-sec-hd">
                <span class="dyw-fylq-sec-title">自身灵纹契约档案</span>
                <span class="dyw-fylq-sec-sub">${esc(heroPrimaryFortuneLabel)}</span>
              </div>
              ${
                heroCrests.length === 0
                  ? `
                  <div class="dyw-fylq-empty">
                    ${
                      canHeroRegularEngrave
                        ? '当前自身尚未铭刻常规淫纹。<span class="dyw-fylq-tone-jade">女修自铭无门槛，随时可刻</span>；刻成后常规手段不可更改、不可祛除。'
                        : '当前自身尚未铭刻常规淫纹，可通过下方「爱液作画」消耗连续高潮 3 次爱液为自身绘刻。'
                    }
                  </div>
                  ${
                    canHeroRegularEngrave
                      ? `<button type="button" class="dyw-fylq-btn dyw-fylq-btn-primary dyw-fylq-btn-full" data-fylq-act="open_user_engrave">✦ 挑选并永久自铭淫纹（32图鉴）</button>`
                      : ''
                  }
                `
                  : `
                  <div class="dyw-fylq-meta">
                    自身契约：<span class="dyw-fylq-tone-crimson">已入髓固化（${heroCrests.length}枚）</span> · 常规手段不可更改或祛除
                  </div>
                  ${heroCrests
                    .map((sl, idx) => {
                      const c = CREST_BY_ID.get(sl.crestId) || CREST_BY_NAME.get(sl.crestName) || CREST_CATALOG[0];
                      const p = sl.customParams || {};
                      const paramSummary =
                        c.paramType === 'triggerPhrases'
                          ? `好色短句：${p.phrase1 || '未设'} · 服从短句：${p.phrase2 || '未设'}`
                          : c.paramType === 'timedTask'
                            ? `24h任务：${p.task || '未指定（触发陌生人爱抚惩罚）'}`
                            : c.paramType === 'singleCommand'
                              ? `当前敕令：${p.command || '待下达'}`
                              : c.paramType === 'bodyCounters'
                                ? `体表显化计数：交合 ${Number(state.heroState?.sexCount || 0)} 次 · 高潮 ${Number(state.heroState?.orgasmCount || 0)} 次`
                                : '';

                      const heroOrderControlHtml =
                        c.paramType === 'timedTask' || c.paramType === 'singleCommand'
                          ? `
                          <div class="dyw-fylq-field">
                            <input class="dyw-fylq-input" data-fylq-hero-order-input="${idx}" type="text" value="${esc(heroOrderDraftBySlot[idx] || '')}" placeholder="${
                              c.paramType === 'timedTask' ? '设定自身24小时任务...' : '设定自身单一命令/改写...'
                            }" />
                            <button type="button" class="dyw-fylq-btn dyw-fylq-btn-gold" data-fylq-act="user_issue_order" data-slot-idx="${idx}">
                              设定自身「${esc(c.name)}」敕令
                            </button>
                          </div>
                        `
                          : c.paramType === 'triggerPhrases'
                            ? `
                          <div class="dyw-fylq-btn-row">
                            <button type="button" class="dyw-fylq-btn dyw-fylq-btn-gold" data-fylq-act="user_fire_trigger" data-slot-idx="${idx}" data-phrase-num="1">触发好色短句</button>
                            <button type="button" class="dyw-fylq-btn dyw-fylq-btn-gold" data-fylq-act="user_fire_trigger" data-slot-idx="${idx}" data-phrase-num="2">触发服从短句</button>
                          </div>
                        `
                            : '';

                      return `
                        <div class="dyw-fylq-crest-row">
                          <div class="dyw-fylq-sigil-box">${renderSigilSvg(c, '#e35d7f')}</div>
                          <div class="dyw-fylq-crest-info">
                            <div class="dyw-fylq-crest-name">${esc(c.name)}</div>
                            <div class="dyw-fylq-crest-kv">${esc(sl.bodyPart || '小腹丹田')} · ${esc(sl.sourceFortune || '淫纹刻印')}</div>
                            <div class="dyw-fylq-crest-desc">${esc(c.desc)}</div>
                            ${paramSummary ? `<div class="dyw-fylq-crest-kv dyw-fylq-tone-gold">${esc(paramSummary)}</div>` : ''}
                            ${heroOrderControlHtml}
                          </div>
                        </div>
                      `;
                    })
                    .join('')}
                `
              }
            </div>
          `
            : '';

        const heroLoveJuiceHtml =
          heroIsFemale && fortunes.hasLoveJuice
            ? `
            <div class="dyw-fylq-section dyw-fylq-section-essence">
              <div class="dyw-fylq-sec-hd">
                <span class="dyw-fylq-sec-title">爱液作画 · 连潮灵墨破限</span>
                <span class="dyw-fylq-sec-sub dyw-fylq-tone-crimson">连潮高潮 ${loveOrgasms} / 3 次</span>
              </div>
              <div class="dyw-fylq-bar-track">
                <div class="dyw-fylq-bar-fill" style="transform:scaleX(${Math.min(1, loveOrgasms / 3).toFixed(3)})"></div>
              </div>
              <div class="dyw-fylq-meta">
                集满并消耗连续高潮 3 次的爱液，可破限无限叠加新纹、替换或消除自身常规淫纹。
              </div>
              <div class="dyw-fylq-btn-row">
                <button type="button" class="dyw-fylq-btn" data-fylq-act="add_love_orgasm">+1 采撷高潮爱液</button>
                <button type="button" class="dyw-fylq-btn dyw-fylq-btn-primary" data-fylq-act="user_love_stack" ${loveOrgasms >= 3 ? '' : 'disabled'}>耗3潮·自绘叠加</button>
                <button type="button" class="dyw-fylq-btn dyw-fylq-btn-gold" data-fylq-act="user_love_replace" ${loveOrgasms >= 3 && heroCrests.length > 0 ? '' : 'disabled'}>耗3潮·自绘替换</button>
                <button type="button" class="dyw-fylq-btn dyw-fylq-btn-danger" data-fylq-act="user_love_remove" ${loveOrgasms >= 3 && heroCrests.length > 0 ? '' : 'disabled'}>耗3潮·自绘消除</button>
              </div>
            </div>
          `
            : '';

        const resonanceHtml =
          heroIsFemale && fortunes.hasResonance
            ? `
            <div class="dyw-fylq-section">
              <div class="dyw-fylq-sec-hd">
                <span class="dyw-fylq-sec-title dyw-fylq-tone-crimson">淫纹共鸣 · 跨界灵网</span>
                <span class="dyw-fylq-sec-sub">已感应 ${resonanceNodes.length} 名持纹女修</span>
              </div>
              <button type="button" class="dyw-fylq-btn dyw-fylq-btn-jade dyw-fylq-btn-full" data-fylq-act="sync_resonance">
                ⟳ 感应共鸣灵网（同步众女交合对象与快感）
              </button>
              ${
                resonanceNodes.length === 0
                  ? '<div class="dyw-fylq-empty">当前暂未感应到其他身怀淫纹或淫纹诅咒的女修。可在左栏刻纹，或点击上方按钮扫描同频野生持纹者。</div>'
                  : resonanceNodes
                      .map(
                        (node) => `
                        <div class="dyw-fylq-list-item">
                          <div class="dyw-fylq-sec-hd">
                            <span class="dyw-fylq-crest-name">${esc(node.targetName)}</span>
                            <span class="dyw-fylq-sec-sub">${esc(node.realm)} · ${esc(node.crestNames.join('+'))}</span>
                          </div>
                          <div class="dyw-fylq-meta">
                            当前交合对象：<span class="dyw-fylq-tone-gold">${esc(node.currentPartner || '暂独处温养（无交合对象）')}</span>
                          </div>
                          <div class="dyw-fylq-meta">
                            性爱快感：<span class="dyw-fylq-tone-crimson">${node.pleasurePercent}%</span> · ${esc(node.pleasureState)}
                          </div>
                          <div class="dyw-fylq-bar-track">
                            <div class="dyw-fylq-bar-fill" style="transform:scaleX(${(node.pleasurePercent / 100).toFixed(3)})"></div>
                          </div>
                          <div class="dyw-fylq-btn-row">
                            <button type="button" class="dyw-fylq-btn dyw-fylq-btn-primary" data-fylq-act="share_pleasure" data-res-target="${esc(node.targetName)}">共享快感</button>
                            <button type="button" class="dyw-fylq-btn dyw-fylq-btn-gold" data-fylq-act="remote_union" data-res-target="${esc(node.targetName)}" data-res-partner="${esc(node.currentPartner || '')}">
                              ${node.currentPartner ? `与「${esc(node.currentPartner)}」隔空交合` : '发起共鸣隔空交合'}
                            </button>
                          </div>
                        </div>
                      `
                      )
                      .join('')
              }
            </div>
          `
            : '';

        const bloodlineHtml = fortunes.hasBloodline
          ? `
            <div class="dyw-fylq-section">
              <div class="dyw-fylq-sec-hd">
                <span class="dyw-fylq-sec-title">血脉污染 · 作用对象名录</span>
                <span class="dyw-fylq-sec-sub">${bloodlineList.length} 名</span>
              </div>
              <div class="dyw-fylq-meta">
                维持原气运效果：体液污染男修血脉，使其后代世世代代带上你的淫纹烙印并沦为性奴家族。
              </div>
              ${
                bloodlineList.length === 0
                  ? '<div class="dyw-fylq-empty">当前暂无已记录的血脉污染作用对象。</div>'
                  : bloodlineList
                      .map(
                        (b, idx) => `
                        <div class="dyw-fylq-list-item">
                          <div class="dyw-fylq-sec-hd">
                            <span class="dyw-fylq-sec-title">${esc(b.targetName)}</span>
                            <span class="dyw-fylq-sec-sub">${esc(b.realmOrRole || '受染男修')}</span>
                          </div>
                          <div class="dyw-fylq-meta">${esc(b.note || '血脉已染淫纹烙印')}</div>
                          <button type="button" class="dyw-fylq-btn" data-fylq-act="remove_bloodline" data-bl-idx="${idx}">移除记录</button>
                        </div>
                      `
                      )
                      .join('')
              }
              <div class="dyw-fylq-field">
                <input class="dyw-fylq-input" data-fylq-bl="name" type="text" value="${esc(bloodlineDraftName)}" placeholder="补录受污染男修姓名..." />
                <input class="dyw-fylq-input" data-fylq-bl="role" type="text" value="${esc(bloodlineDraftRole)}" placeholder="境界或宗门身份（可选）" />
                <button type="button" class="dyw-fylq-btn dyw-fylq-btn-gold dyw-fylq-btn-full" data-fylq-act="add_bloodline">登记血脉污染对象</button>
              </div>
            </div>
          `
          : '';

        const fallbackUserHint =
          !heroCurseHtml && !heroSelfCrestHtml && !heroLoveJuiceHtml && !resonanceHtml && !bloodlineHtml
            ? '<div class="dyw-fylq-section"><div class="dyw-fylq-empty">请在左栏选择在场角色进行灵纹烙印，或激活「淫纹刻印 / 淫纹画家 / 淫纹诅咒 / 淫纹共鸣 / 爱液作画 / 血脉污染」以开启右栏总枢功能。</div></div>'
            : '';

        rootWrap.innerHTML = `
          <div class="dyw-fylq-head">
            <div class="dyw-fylq-title-wrap">
              <div class="dyw-fylq-title">绯印灵契 · ${esc(heroName)}总枢</div>
              <div class="dyw-fylq-meta">
                ${heroIsFemale ? '坤泽道躯视界' : '血脉污染名录'} · ${outputMode === 'extra-api' ? '⚡ 分神推演' : '✦ 随卷直出'}
              </div>
            </div>
          </div>
          ${pendingBannerHtml}
          ${heroCurseHtml}
          ${heroSelfCrestHtml}
          ${heroLoveJuiceHtml}
          ${resonanceHtml}
          ${bloodlineHtml}
          ${fallbackUserHint}
        `;
      }

      // 绑定输入框草稿同步
      rootWrap.querySelectorAll('[data-fylq-order-input]').forEach((el) => {
        el.addEventListener('input', (e) => {
          const idx = el.getAttribute('data-fylq-order-input');
          orderDraftBySlot[idx] = e.target.value;
        });
      });
      rootWrap.querySelectorAll('[data-fylq-hero-order-input]').forEach((el) => {
        el.addEventListener('input', (e) => {
          const idx = el.getAttribute('data-fylq-hero-order-input');
          heroOrderDraftBySlot[idx] = e.target.value;
        });
      });
      const blNameEl = rootWrap.querySelector('[data-fylq-bl="name"]');
      if (blNameEl) blNameEl.addEventListener('input', (e) => { bloodlineDraftName = e.target.value; });
      const blRoleEl = rootWrap.querySelector('[data-fylq-bl="role"]');
      if (blRoleEl) blRoleEl.addEventListener('input', (e) => { bloodlineDraftRole = e.target.value; });
      applyNarrowWidthClasses(rootEl?.clientWidth || 0);
    };

    // ===== 4. 统一委托点击事件处理 =====
    const onRootClick = async (ev) => {
      const btn = ev.target.closest('[data-fylq-act]');
      if (!btn || btn.disabled) return;
      const act = btn.getAttribute('data-fylq-act');
      const stat = bridge.getStatData() || {};
      const state = ensureWidgetState(stat);
      const fortunes = getActiveFortunesMap(stat);
      const charName = getTargetCharName();
      const heroName = String(unwrap(stat?.主角?.姓名) || '主角').trim();

      if (act === 'clear_pending') {
        bridge.clearPendingActions();
        bridge.notify('info', '已撤回本轮挂起的灵纹待办');
        render();
        return;
      }

      if (act === 'sync_pending_now') {
        const list = bridge.getPendingActions();
        const latest = list[list.length - 1];
        if (!latest) return;
        const combinedText = list
          .map((item, idx) => `${list.length > 1 ? `${idx + 1}. ` : ''}${item.text || item.summary || ''}`)
          .filter(Boolean)
          .join('\n');
        const combinedSummary =
          list.length > 1 ? `静默即时同步 ${list.length} 项灵纹待办` : latest.summary || '静默即时同步';
        bridge.clearPendingActions();
        await dispatchAction(
          {
            kind: latest.kind || 'sync_now',
            targetName: latest.targetName || charName,
            summary: combinedSummary,
            text: combinedText || latest.summary || '立即同步当前灵纹状态',
          },
          true
        );
        return;
      }

      if (act === 'open_engrave') {
        const src = fortunes.hasPainter ? '淫纹画家' : '淫纹刻印';
        openCrestCodexModal({
          mode: 'engrave',
          targetScope: 'char',
          targetName: charName,
          sourceFortune: src,
        });
        return;
      }

      if (act === 'open_user_engrave') {
        const hero = unwrap(stat?.主角) || {};
        if (!isFemaleEntity(hero?.性别, hero, false)) {
          bridge.notify('warning', '仅女修主角支持对自身铭刻常规淫纹');
          return;
        }
        const src = fortunes.hasPainter ? '淫纹画家' : '淫纹刻印';
        openCrestCodexModal({
          mode: 'engrave',
          targetScope: 'user',
          targetName: heroName,
          sourceFortune: src,
        });
        return;
      }

      if (act === 'open_forced_garment') {
        openCrestCodexModal({
          mode: 'forced_garment',
          targetScope: 'char',
          targetName: charName,
          slotIndex: Number(btn.getAttribute('data-slot-idx') || 0),
          sourceFortune: '强制着装',
          costLabel: '发动强制着装（无视常规门槛）',
        });
        return;
      }

      if (act === 'add_semen_mark') {
        saveWithRollbackSnapshot((draft) => {
          const key = `char::${charName}`;
          const rec = draft.contracts[key] || {
            targetName: charName,
            crests: [],
            semenMarks: 0,
            consecutiveOrgasms: 0,
            currentPartner: '',
            pleasurePercent: 0,
            pleasureState: '平静',
            sexCount: 0,
            orgasmCount: 0,
          };
          rec.semenMarks = Number(rec.semenMarks || 0) + 1;
          draft.contracts[key] = rec;
          return draft;
        });
        bridge.notify('success', `${charName} 体内精液印记 +1`);
        render();
        return;
      }

      if (act === 'add_love_orgasm') {
        saveWithRollbackSnapshot((draft) => {
          draft.heroState.consecutiveOrgasms = Number(draft.heroState.consecutiveOrgasms || 0) + 1;
          return draft;
        });
        bridge.notify('success', '采撷连续高潮爱液 +1');
        render();
        return;
      }

      if (act === 'semen_stack' || act === 'semen_replace') {
        openCrestCodexModal({
          mode: act,
          targetScope: 'char',
          targetName: charName,
          slotIndex: Number(btn.getAttribute('data-slot-idx') || 0),
          sourceFortune: '精液印记',
          costLabel: '10 枚精液印记',
        });
        return;
      }

      if (act === 'love_stack' || act === 'love_replace') {
        openCrestCodexModal({
          mode: act,
          targetScope: 'char',
          targetName: charName,
          slotIndex: Number(btn.getAttribute('data-slot-idx') || 0),
          sourceFortune: '爱液作画',
          costLabel: '连续高潮 3 次爱液',
        });
        return;
      }

      if (act === 'user_love_stack' || act === 'user_love_replace') {
        openCrestCodexModal({
          mode: act === 'user_love_stack' ? 'love_stack' : 'love_replace',
          targetScope: 'user',
          targetName: heroName,
          slotIndex: Number(btn.getAttribute('data-slot-idx') || 0),
          sourceFortune: '爱液作画',
          costLabel: '连续高潮 3 次爱液',
        });
        return;
      }

      if (act === 'semen_remove' || act === 'love_remove' || act === 'user_love_remove') {
        const targetScope = act === 'user_love_remove' ? 'user' : 'char';
        const targetLabel = targetScope === 'user' ? heroName : charName;
        const currentCrests =
          targetScope === 'user'
            ? Array.isArray(state.heroState?.crests)
              ? state.heroState.crests
              : []
            : Array.isArray(state.contracts?.[`char::${charName}`]?.crests)
              ? state.contracts[`char::${charName}`].crests
              : [];
        if (currentCrests.length === 0) {
          bridge.notify('warning', '当前没有可消除的常规淫纹');
          return;
        }
        const explicitIdxAttr = btn.getAttribute('data-slot-idx');
        if (currentCrests.length >= 2 && explicitIdxAttr == null) {
          openSlotRemoveModal({
            act,
            targetScope,
            targetName: targetLabel,
            crests: currentCrests,
          });
          return;
        }
        const targetIdx = explicitIdxAttr != null ? Number(explicitIdxAttr) : 0;
        await executeRemoveCrestSlot(act, targetScope, targetLabel, targetIdx);
        return;
      }

      if (act === 'issue_order') {
        const idx = Number(btn.getAttribute('data-slot-idx') || 0);
        const text = String(orderDraftBySlot[idx] || '').trim();
        if (!text) {
          bridge.notify('warning', '请先输入具体任务或敕令内容');
          return;
        }
        let crestTitle = '命令';
        saveWithRollbackSnapshot((draft) => {
          const rec = draft.contracts[`char::${charName}`];
          if (rec && rec.crests && rec.crests[idx]) {
            crestTitle = rec.crests[idx].crestName || '命令';
            const c = CREST_BY_ID.get(rec.crests[idx].crestId);
            rec.crests[idx].customParams = {
              ...(rec.crests[idx].customParams || {}),
              ...(c?.paramType === 'timedTask' ? { task: text } : { command: text }),
            };
          }
          return draft;
        });
        orderDraftBySlot[idx] = '';
        await dispatchAction({
          kind: 'issue_order',
          targetName: charName,
          summary: `对${charName}下达「${crestTitle}」敕令`,
          text: `催动「${charName}」身上的【${crestTitle}】淫纹下达敕令：「${text}」。对方受淫纹绝对法则支配，必须严格遵从执行。`,
        });
        return;
      }

      if (act === 'fire_trigger') {
        const idx = Number(btn.getAttribute('data-slot-idx') || 0);
        const num = btn.getAttribute('data-phrase-num') === '2' ? 2 : 1;
        const rec = state.contracts[`char::${charName}`];
        const sl = rec?.crests?.[idx];
        const phrase = num === 1 ? sl?.customParams?.phrase1 || '第一短句' : sl?.customParams?.phrase2 || '第二短句';
        const effectDesc = num === 1 ? '略微变得更加好色' : '略微变得更加服从';
        await dispatchAction({
          kind: 'fire_trigger',
          targetName: charName,
          summary: `对${charName}念出触发短句「${phrase}」`,
          text: `向「${charName}」轻声念出【触发】淫纹绑定的短句「${phrase}」，引动灵纹微震，使其${effectDesc}。`,
        });
        return;
      }

      if (act === 'user_issue_order') {
        const idx = Number(btn.getAttribute('data-slot-idx') || 0);
        const text = String(heroOrderDraftBySlot[idx] || '').trim();
        if (!text) {
          bridge.notify('warning', '请先输入自身任务或敕令内容');
          return;
        }
        let crestTitle = '命令';
        saveWithRollbackSnapshot((draft) => {
          const hs = draft.heroState;
          if (hs && Array.isArray(hs.crests) && hs.crests[idx]) {
            crestTitle = hs.crests[idx].crestName || '命令';
            const c = CREST_BY_ID.get(hs.crests[idx].crestId);
            hs.crests[idx].customParams = {
              ...(hs.crests[idx].customParams || {}),
              ...(c?.paramType === 'timedTask' ? { task: text } : { command: text }),
            };
          }
          return draft;
        });
        heroOrderDraftBySlot[idx] = '';
        await dispatchAction({
          kind: 'user_issue_order',
          targetName: heroName,
          summary: `${heroName}为自身设定「${crestTitle}」敕令`,
          text: `女主「${heroName}」催动自身铭刻的【${crestTitle}】淫纹并立下敕令：「${text}」。受灵纹绝对法则反制，自身身心必须严格遵从执行。`,
        });
        return;
      }

      if (act === 'user_fire_trigger') {
        const idx = Number(btn.getAttribute('data-slot-idx') || 0);
        const num = btn.getAttribute('data-phrase-num') === '2' ? 2 : 1;
        const sl = state.heroState?.crests?.[idx];
        const phrase = num === 1 ? sl?.customParams?.phrase1 || '第一短句' : sl?.customParams?.phrase2 || '第二短句';
        const effectDesc = num === 1 ? '略微变得更加好色' : '略微变得更加服从';
        await dispatchAction({
          kind: 'user_fire_trigger',
          targetName: heroName,
          summary: `触发${heroName}自身短句「${phrase}」`,
          text: `女主「${heroName}」听闻或低念自身【触发】淫纹绑定的短句「${phrase}」，自身绯纹骤然发烫微震，心神与道躯不由自主地${effectDesc}。`,
        });
        return;
      }

      if (act === 'toggle_curse_irrigation') {
        saveWithRollbackSnapshot((draft) => {
          draft.heroState.curseIrrigatedToday = !draft.heroState.curseIrrigatedToday;
          return draft;
        });
        bridge.notify('info', '已更新淫纹诅咒今日阳精灌溉状态');
        render();
        return;
      }

      if (act === 'sync_resonance') {
        await dispatchAction({
          kind: 'sync_resonance',
          targetName: heroName,
          summary: '感应淫纹共鸣灵网（同步持纹女修状态）',
          text: '催动「淫纹共鸣」感应当前所有身怀淫纹或淫纹诅咒的女修，在天机洞察中回传她们最新的交合对象（currentPartner）、性爱快感百分比（pleasurePercent）与状态简评（pleasureState）。',
        });
        return;
      }

      if (act === 'share_pleasure') {
        const resTarget = String(btn.getAttribute('data-res-target') || '').trim();
        await dispatchAction({
          kind: 'share_pleasure',
          targetName: resTarget,
          summary: `与${resTarget}共享性爱快感`,
          text: `女主催动「淫纹共鸣」与持纹女修「${resTarget}」建立感官同频，实时共享对方此刻交合与高潮时的全部快感与春潮震颤。`,
        });
        return;
      }

      if (act === 'remote_union') {
        const resTarget = String(btn.getAttribute('data-res-target') || '').trim();
        const partner = String(btn.getAttribute('data-res-partner') || '').trim();
        await dispatchAction({
          kind: 'remote_union',
          targetName: resTarget,
          partner,
          summary: partner
            ? `借${resTarget}灵纹与「${partner}」隔空交合`
            : `向${resTarget}发起淫纹共鸣隔空交合`,
          text: partner
            ? `女主催动「淫纹共鸣」，借由持纹女修「${resTarget}」小腹灵纹的跨空间通道，直接与「${resTarget}」当前的交合对象「${partner}」展开隔空交合，同步承接阳精与快感冲击。`
            : `女主催动「淫纹共鸣」连结持纹女修「${resTarget}」，以灵纹远程感应并展开隔空交合共鸣。`,
        });
        return;
      }

      if (act === 'add_bloodline') {
        const name = bloodlineDraftName.trim();
        if (!name) {
          bridge.notify('warning', '请填写受血脉污染的男修姓名');
          return;
        }
        const role = bloodlineDraftRole.trim() || '受染男修';
        saveWithRollbackSnapshot((draft) => {
          const exists = draft.bloodlineTargets.findIndex((b) => b.targetName === name);
          const item = {
            targetName: name,
            realmOrRole: role,
            note: '血脉已染淫纹烙印，后裔世世臣服',
            updatedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
          };
          if (exists >= 0) draft.bloodlineTargets[exists] = item;
          else draft.bloodlineTargets.push(item);
          return draft;
        });
        bloodlineDraftName = '';
        bloodlineDraftRole = '';
        bridge.notify('success', `已登记血脉污染作用对象：${name}`);
        render();
        return;
      }

      if (act === 'remove_bloodline') {
        const idx = Number(btn.getAttribute('data-bl-idx'));
        saveWithRollbackSnapshot((draft) => {
          if (Number.isFinite(idx) && idx >= 0 && idx < draft.bloodlineTargets.length) {
            draft.bloodlineTargets.splice(idx, 1);
          }
          return draft;
        });
        render();
      }
    };

    hydrateFromParallelFloor();
    rootEl.addEventListener('click', onRootClick);
    attachResizeObserver();
    render();
    const cleanup = () => {
      rootEl.removeEventListener('click', onRootClick);
      if (rootResizeObserver) {
        try {
          rootResizeObserver.disconnect();
        } catch (err) {
          console.warn('[feiyin-lingqi] ResizeObserver disconnect failed:', err);
        }
        rootResizeObserver = null;
      }
      delete rootEl.__fylqUpdate;
      delete rootEl.__fylqRender;
      delete rootEl.__fylqCleanup;
    };
    rootEl.__fylqRender = render;
    rootEl.__fylqCleanup = cleanup;
    rootEl.__fylqUpdate = (nextBridge, nextCtx) => {
      if (nextBridge) bridge = nextBridge;
      if (nextCtx && typeof nextCtx === 'object') liveCtx = nextCtx;
      hydrateFromParallelFloor();
      attachResizeObserver();
      render();
    };

    return cleanup;
  },

  update(rootEl, nextBridge, nextCtx) {
    if (typeof rootEl?.__fylqUpdate === 'function') {
      rootEl.__fylqUpdate(nextBridge, nextCtx);
    } else if (typeof rootEl?.__fylqRender === 'function') {
      rootEl.__fylqRender();
    }
  },

  unmount(rootEl) {
    if (typeof rootEl?.__fylqCleanup === 'function') {
      rootEl.__fylqCleanup();
    }
  },
};
