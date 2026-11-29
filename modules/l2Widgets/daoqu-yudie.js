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
 *  - 窄栏采用「总览铭牌 + 4 子标签（部位开发 / 秘戏法器 / 调教经历 / 解锁玩法）」，大屏通过 bridge.openSubModal 双栏全览
 *  - 仅对工坊沙盒预设角色展示示例档案，新角色一律呈现干净空态待扫描；私有隔离存储零污染 stat_data，支持幂等楼层回滚
 */
export default {
  id: 'daoqu-yudie',
  version: '1.0.3',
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
    const isFemale = (rawGender, rawObj) => {
      const g = String(unwrap(rawGender) || unwrap(rawObj?.性别) || '').trim();
      if (g) {
        if (g.includes('女') || g.includes('雌') || g.includes('坤')) return true;
        if (g.includes('男') || g.includes('雄') || g.includes('乾')) return false;
      }
      const desc = `${String(unwrap(rawObj?.状态) || '')} ${String(unwrap(rawObj?.外观) || '')} ${String(unwrap(rawObj?.描述) || '')}`;
      return /性转女|女体|化女/.test(desc);
    };
    const hasAnyEligibleFemale = (stat) => {
      if (isFemale(stat?.主角?.性别, stat?.主角)) return true;
      for (const bucketKey of ['道侣', '人物']) {
        const bucket = unwrap(stat?.[bucketKey]);
        if (!bucket || typeof bucket !== 'object') continue;
        for (const [k, v] of Object.entries(bucket)) {
          if (!k || k.startsWith('$') || !v || typeof v !== 'object') continue;
          const entry = unwrap(v);
          if (isFemale(entry?.性别, entry)) return true;
        }
      }
      return false;
    };

    const side = String(ctx?.side || 'prompt');
    const heroIsFemale = isFemale(ctx?.heroGender, ctx?.statData?.主角);

    // 1. 性别与目标硬过滤（即便开启沙盒强制解锁预览，男主右栏 / 男性NPC / 灵宠依然严禁显示）
    if (side === 'user') {
      if (!heroIsFemale) return false;
    } else if (side === 'char') {
      if (ctx?.isSpiritPet) return false;
      if (ctx?.charData || ctx?.charName || ctx?.charGender) {
        if (!isFemale(ctx?.charGender, ctx?.charData)) return false;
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

    /* 桌面端宽幅玉牒子模态框尺寸（显式双端类，零裸 @media） */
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
    .nyp-widget-submodal-mask[data-widget-submodal="daoqu-yudie"][data-dqyd-mode="mobile"] {
      backdrop-filter: none;
      -webkit-backdrop-filter: none;
      background: rgba(6, 12, 11, 0.86);
    }
    .nyp-wrap.is-mobile-mode ~ .nyp-widget-submodal-mask[data-widget-submodal="daoqu-yudie"] .nyp-widget-submodal-card,
    .is-mobile-mode .nyp-widget-submodal-mask[data-widget-submodal="daoqu-yudie"] .nyp-widget-submodal-card,
    .nyp-widget-submodal-mask[data-widget-submodal="daoqu-yudie"][data-dqyd-mode="mobile"] .nyp-widget-submodal-card {
      width: min(94%, 520px);
      max-height: 92%;
    }

    /* 主容器：全面继承宿主 --nyp-* 四套深浅主题令牌，零横向溢出 */
    .dyw-dqyd {
      width: 100%;
      max-width: 100%;
      display: flex;
      flex-direction: column;
      gap: 10px;
      padding: 10px;
      border-radius: 10px;
      border: 1px solid var(--nyp-border, rgba(198, 174, 126, 0.34));
      background: linear-gradient(168deg, var(--nyp-bg1, #12211e) 0%, var(--nyp-bg2, #192c28) 100%);
      color: var(--nyp-ivory, #eef2ec);
      font-size: 12.5px;
      line-height: 1.55;
      overflow-x: hidden;
      word-break: break-word;
      overflow-wrap: anywhere;
    }
    .dyw-dqyd.is-modal-host {
      padding: 0;
      border: none;
      background: transparent;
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
      border-bottom: 1px solid var(--nyp-topbar-border, rgba(198, 174, 126, 0.22));
    }
    .dyw-dqyd-title-wrap {
      display: flex;
      flex-direction: column;
      gap: 2px;
      flex: 1 1 140px;
      min-width: 0;
    }
    .dyw-dqyd-title {
      font-family: "Noto Serif SC", "Songti SC", serif;
      font-size: 15px;
      font-weight: 700;
      color: var(--nyp-gold, #e6cb94);
      letter-spacing: 0.04em;
      line-height: 1.3;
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

    /* 按钮统一自适应折行、高可读与触控热区 */
    .dyw-dqyd-btn {
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      min-height: 32px;
      padding: 4px 10px;
      border-radius: 7px;
      border: 1px solid var(--nyp-border, rgba(198, 174, 126, 0.34));
      background: var(--nyp-card, rgba(15, 29, 26, 0.76));
      color: var(--nyp-ivory, #eef2ec);
      font-size: 12px;
      font-weight: 600;
      line-height: 1.25;
      white-space: normal;
      text-align: center;
      word-break: break-word;
      overflow-wrap: anywhere;
      flex: 0 1 auto;
      touch-action: manipulation;
      transition: border-color 160ms ease-out, color 160ms ease-out, background 160ms ease-out;
    }
    .dyw-dqyd-btn:hover:not([disabled]) {
      border-color: var(--nyp-gold, #e6cb94);
      color: var(--nyp-gold, #e6cb94);
      background: var(--nyp-topbar-bg, rgba(198, 174, 126, 0.14));
    }
    .dyw-dqyd-btn.is-primary {
      border-color: var(--nyp-gold, #e6cb94);
      background: var(--nyp-topbar-bg, rgba(198, 174, 126, 0.16));
      color: var(--nyp-gold, #e6cb94);
    }
    .dyw-dqyd-btn.is-jade {
      border-color: var(--nyp-jade, #5ad2ba);
      color: var(--nyp-jade, #5ad2ba);
    }
    .dyw-dqyd-btn[disabled] {
      opacity: 0.48;
      cursor: default;
    }
    .is-mobile-mode .dyw-dqyd-btn {
      min-height: 40px;
      padding: 6px 12px;
    }

    /* 在场众女快切条（可交互按钮组，自适应折行零横向溢出） */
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
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      min-height: 30px;
      padding: 4px 10px;
      border-radius: 7px;
      border: 1px solid var(--nyp-topbar-border, rgba(198, 174, 126, 0.24));
      background: var(--nyp-card, rgba(15, 29, 26, 0.64));
      color: var(--nyp-muted, #9eb5b0);
      font-size: 12px;
      font-weight: 600;
      white-space: normal;
      text-align: center;
      word-break: break-word;
      overflow-wrap: anywhere;
      flex: 0 1 auto;
      touch-action: manipulation;
      transition: border-color 150ms ease-out, color 150ms ease-out, background 150ms ease-out;
    }
    .dyw-dqyd-roster-btn:hover {
      color: var(--nyp-ivory, #eef2ec);
      border-color: var(--nyp-border, rgba(198, 174, 126, 0.48));
    }
    .dyw-dqyd-roster-btn.is-active {
      border-color: var(--nyp-gold, #e6cb94);
      background: var(--nyp-topbar-bg, rgba(198, 174, 126, 0.16));
      color: var(--nyp-gold, #e6cb94);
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
      border: 1px solid var(--nyp-topbar-border, rgba(198, 174, 126, 0.28));
      background: var(--nyp-card, rgba(10, 20, 18, 0.72));
      color: var(--nyp-ivory, #eef2ec);
      font-size: 12px;
      font-family: inherit;
      outline: none;
    }
    .dyw-dqyd-focus-inp::placeholder {
      color: var(--nyp-muted, #9eb5b0);
      opacity: 0.78;
    }
    .dyw-dqyd-focus-inp:focus {
      border-color: var(--nyp-gold, #e6cb94);
    }
    .is-mobile-mode .dyw-dqyd-focus-inp {
      min-height: 40px;
    }

    /* 总览铭牌：单层平面结构 + 细描边（无厚左边框、无卡片套娃） */
    .dyw-dqyd-plaque {
      width: 100%;
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding: 10px 12px;
      border-radius: 9px;
      border: 1px solid var(--nyp-border, rgba(198, 174, 126, 0.3));
      background: var(--nyp-card, rgba(14, 27, 25, 0.72));
      overflow-x: hidden;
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

    /* 核心四维数值网格（自适应弹性列数 + 等宽数字对齐） */
    .dyw-dqyd-kpi-grid {
      width: 100%;
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 108px), 1fr));
      gap: 8px;
      padding-top: 6px;
      border-top: 1px solid var(--nyp-topbar-border, rgba(198, 174, 126, 0.18));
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
      border-radius: 6px;
      background: var(--nyp-topbar-bg, rgba(198, 174, 126, 0.08));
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
      border: 1px solid var(--nyp-border, rgba(242, 141, 168, 0.36));
      background: var(--nyp-topbar-bg, rgba(242, 141, 168, 0.1));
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

    /* 窄栏 4 子标签分段控制器（弹性网格防极窄栏溢出，宽屏模态下展开为 4 列） */
    .dyw-dqyd-tabs {
      width: 100%;
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 84px), 1fr));
      gap: 4px;
      padding: 4px;
      border-radius: 8px;
      border: 1px solid var(--nyp-topbar-border, rgba(198, 174, 126, 0.24));
      background: var(--nyp-card, rgba(10, 20, 18, 0.65));
      overflow-x: hidden;
    }
    .nyp-wrap.is-desktop-mode ~ .nyp-widget-submodal-mask .dyw-dqyd.is-modal-host .dyw-dqyd-tabs,
    .is-desktop-mode .dyw-dqyd.is-modal-host .dyw-dqyd-tabs,
    .dyw-dqyd.is-modal-host.is-desktop-mode .dyw-dqyd-tabs {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
    .dyw-dqyd-tab {
      cursor: pointer;
      min-width: 0;
      min-height: 32px;
      padding: 4px 6px;
      border-radius: 6px;
      border: 1px solid transparent;
      background: transparent;
      color: var(--nyp-muted, #9eb5b0);
      font-size: 12px;
      font-weight: 600;
      line-height: 1.25;
      white-space: normal;
      text-align: center;
      word-break: break-word;
      overflow-wrap: anywhere;
      touch-action: manipulation;
      transition: background 150ms ease-out, color 150ms ease-out, border-color 150ms ease-out;
    }
    .dyw-dqyd-tab:hover {
      color: var(--nyp-ivory, #eef2ec);
    }
    .dyw-dqyd-tab.is-active {
      border-color: var(--nyp-gold, #e6cb94);
      background: var(--nyp-topbar-bg, rgba(198, 174, 126, 0.16));
      color: var(--nyp-gold, #e6cb94);
    }
    .is-mobile-mode .dyw-dqyd-tab {
      min-height: 40px;
    }

    /* 三大灵枢特写（描金几何纹章 SVG） */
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
      border: 1px solid var(--nyp-topbar-border, rgba(198, 174, 126, 0.24));
      background: var(--nyp-card, rgba(14, 27, 25, 0.68));
      overflow-x: hidden;
    }
    .dyw-dqyd-hl-emblem {
      flex: 0 0 38px;
      width: 38px;
      height: 38px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border-radius: 8px;
      border: 1px solid var(--nyp-topbar-border, rgba(198, 174, 126, 0.3));
      background: var(--nyp-topbar-bg, rgba(198, 174, 126, 0.08));
      color: var(--nyp-gold, #e6cb94);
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
      cursor: pointer;
      min-height: 28px;
      padding: 3px 9px;
      border-radius: 6px;
      border: 1px solid var(--nyp-topbar-border, rgba(198, 174, 126, 0.24));
      background: transparent;
      color: var(--nyp-muted, #9eb5b0);
      font-size: 12px;
      font-weight: 600;
      white-space: normal;
      text-align: center;
      word-break: break-word;
      overflow-wrap: anywhere;
      touch-action: manipulation;
    }
    .dyw-dqyd-filter-btn.is-active {
      border-color: var(--nyp-jade, #5ad2ba);
      background: var(--nyp-topbar-bg, rgba(90, 210, 186, 0.12));
      color: var(--nyp-jade, #5ad2ba);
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
      border: 1px solid var(--nyp-topbar-border, rgba(198, 174, 126, 0.24));
      background: var(--nyp-card, rgba(14, 27, 25, 0.68));
      overflow: hidden;
    }
    .dyw-dqyd-part-row {
      width: 100%;
      display: flex;
      flex-direction: column;
      gap: 5px;
      padding: 9px 11px;
      border-bottom: 1px solid var(--nyp-topbar-border, rgba(198, 174, 126, 0.14));
      overflow-x: hidden;
    }
    .dyw-dqyd-part-row:last-child {
      border-bottom: none;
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
      background: var(--nyp-topbar-bg, rgba(198, 174, 126, 0.16));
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
      border: 1px solid var(--nyp-topbar-border, rgba(198, 174, 126, 0.24));
      background: var(--nyp-card, rgba(14, 27, 25, 0.68));
      overflow-x: hidden;
    }
    .dyw-dqyd-sec-head {
      width: 100%;
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 6px 8px;
      flex-wrap: wrap;
      padding-bottom: 5px;
      border-bottom: 1px solid var(--nyp-topbar-border, rgba(198, 174, 126, 0.16));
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
      border-bottom: 1px solid var(--nyp-topbar-border, rgba(198, 174, 126, 0.12));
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
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 112px), 1fr));
      gap: 4px 12px;
    }
    .dyw-dqyd-exp-cell {
      width: 100%;
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 2px 6px;
      padding: 3px 0;
      border-bottom: 1px dotted var(--nyp-topbar-border, rgba(198, 174, 126, 0.18));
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
      padding: 20px 14px;
      border-radius: 9px;
      border: 1px dashed var(--nyp-border, rgba(198, 174, 126, 0.34));
      background: var(--nyp-card, rgba(14, 27, 25, 0.56));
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
      border-radius: 7px;
      border: 1px solid var(--nyp-border, rgba(198, 174, 126, 0.28));
      background: var(--nyp-card, rgba(14, 27, 25, 0.64));
      overflow-x: hidden;
    }
    .dyw-dqyd-mode-badge {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-size: 12px;
      font-weight: 700;
      line-height: 1.35;
      padding: 2px 8px;
      border-radius: 999px;
      border: 1px solid var(--nyp-border, rgba(198, 174, 126, 0.34));
      max-width: 100%;
      overflow-wrap: anywhere;
    }
    .dyw-dqyd-mode-badge.is-main {
      color: var(--nyp-jade, #78d2ad);
      background: rgba(94, 194, 152, 0.14);
      border-color: rgba(120, 210, 173, 0.45);
    }
    .dyw-dqyd-mode-badge.is-extra {
      color: var(--nyp-gold, #e6cb94);
      background: rgba(212, 176, 106, 0.16);
      border-color: rgba(212, 176, 106, 0.5);
    }
    .dyw-dqyd-mode-note {
      font-size: 12px;
      color: var(--nyp-muted, #9eb5b0);
      line-height: 1.4;
      overflow-wrap: anywhere;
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
      border-radius: 7px;
      border: 1px solid rgba(120, 210, 173, 0.48);
      background: rgba(94, 194, 152, 0.12);
      overflow-x: hidden;
    }
    .dyw-dqyd-pending-text {
      flex: 1 1 180px;
      min-width: 0;
      font-size: 12px;
      font-weight: 600;
      color: var(--nyp-jade, #78d2ad);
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
      '【道躯玉牒 · 玄牝灵枢系统解析法则（省流增量随出规范）】',
      '你当前正在为《道渊 5.5》维护「{{widget_title}}（{{widget_id}}）」系统玉牒。',
      '请严格遵守以下触发与省流铁律（0 废话、绝不挤占主对话字数）：',
      '1. 【点名扫描必出全卷】若下方「本轮待结算扫描指令」非空（存在点名扫描或全员解析指令），必须完整输出目标角色的 9 大细分部位（throat/chest/armpit/navel/limbs/clitoris/vagina/womb/anus）、秘戏法器（toys）、调教经历（trainingLogs）、分类经验计数（experienceCounters）与已解锁玩法（unlockedPlays）。',
      '2. 【无点名时仅亲密变动增量输出】若本轮无点名扫描指令，**仅当本轮最新剧情实际发生了亲密接触、双修、调教、秘戏法器穿戴或孕育状态变化时**，才增量输出所涉女修的 `reports` 更新。',
      '3. 【日常剧情严格 0 输出省流】若本轮仅为日常跑图、宗门议事、炼丹战斗、清谈等无亲密变动剧情，且无点名扫描指令，**严禁输出 `daoqu-yudie` 字段（保持 0 输出 Token 消耗，绝不挤占主对话字数）**！',
      '4. 【如实记录严禁臆造】若目标尚未发生过对应亲密或调教剧情，严禁凭空编造高开发度或虚假经历，应如实标注未启/微澜与零次经验；当解析对象为「女性主角本人（side === user）」时，必须如实填报 pregnancyCount（怀孕次数，整数 >= 0）与 pregnancyStatus。',
      '5. 当前宿主输出通道与可解析目标摘要：{{widget_context}}',
      '6. 本轮待结算扫描指令：{{widget_pending}}',
      '7. 回传 JSON 规范：{{widget_schema}}',
    ].join('\n'),
    schemaHint:
      '{"reports":{"<targetKey 如 char::白薇 或 user::沈清川，亦可直接填姓名>":{"targetName":"白薇","side":"char","tierLevel":3,"tierTitle":"三阶·熟稔承欢","sensitivityScore":82,"arousalCurrent":640,"arousalMax":1000,"erosionScore":74,"chastityMark":"初承雨露","bodyFigure":"身段匀停 · 盈盈一握","equippedSummary":"玉露跳灵珠","cravings":["轻唤道号","温热灵息包裹"],"servicePrefs":["唇舌轻侍"],"pregnancyCount":0,"pregnancyStatus":"未孕","highlights":[{"zone":"upper","badgeTitle":"凝脂酥峰·微澜","caption":"..."},{"zone":"core","badgeTitle":"幽谷春水·敏锐","caption":"..."},{"zone":"limbs","badgeTitle":"玲珑玉足·微蜷","caption":"..."}],"parts":[{"key":"throat","label":"咽喉 / 唇舌","group":"upper","devPercent":72,"level":3,"stateTag":"已开发","comment":"..."}],"toys":{"equipped":[{"name":"...","part":"...","effect":"...","reaction":"..."}],"history":[{"name":"...","part":"...","uses":3,"note":"..."}]},"experienceCounters":{"intimacy":{"接吻经验":12,"爱抚经验":18,"自渎经验":2,"唇舌侍奉":6,"足尖素股":3},"union":{"前穴交合":9,"后庭交合":1,"元阳内灌":7,"檀口吞精":4,"琼浆沐浴":2,"巅峰高潮":14,"连续绝顶峰值":3,"单次最高快感":860},"discipline":{"神识催眠":0,"合欢秘药":1,"人前显露":2,"束缚禁锢":1,"战败屈从":0,"灵触异种":0},"pregnancy":{"怀孕次数":0,"孕育历时":"0日"}},"trainingLogs":[{"when":"玄天历372年·霜降","title":"...","detail":"..."}],"unlockedPlays":[{"name":"...","stage":"顺从","desc":"..."}]}}}',
    buildContext(bridge) {
      const stat = bridge?.getStatData?.() || {};
      const state = bridge?.getWidgetState?.() || {};
      const outputMode = bridge?.getOutputMode?.() === 'extra-api' ? 'extra-api' : 'main-chat';
      const channelLabel =
        outputMode === 'extra-api'
          ? '⚡ 额外API（独立侧车自动解析）'
          : '✦ 随AI直出（主对话正文破限随出）';
      const unwrap = (v) =>
        Array.isArray(v) && v.length === 2 && typeof v[1] === 'string' ? v[0] : v;
      const isFemale = (g, obj) => {
        const s = String(unwrap(g) || unwrap(obj?.性别) || '').trim();
        if (s.includes('女') || s.includes('雌') || s.includes('坤')) return true;
        if (s.includes('男') || s.includes('雄') || s.includes('乾')) return false;
        return /性转女|女体|化女/.test(`${String(unwrap(obj?.状态) || '')} ${String(unwrap(obj?.外观) || '')}`);
      };
      const hero = unwrap(stat?.主角) || {};
      const heroName = String(unwrap(hero?.姓名) || '主角').trim();
      const heroGender = String(unwrap(hero?.性别) || '未知').trim();
      const heroRealm = String(unwrap(hero?.境界) || '未知').trim();
      const reports = state?.reports && typeof state.reports === 'object' ? state.reports : {};

      const targets = [];
      if (isFemale(heroGender, hero)) {
        const tKey = `user::${heroName}`;
        const rep = reports[tKey];
        targets.push(
          `[女修主角 ${tKey}] 境界:${heroRealm} 衣着:${String(unwrap(hero?.衣着) || '未知')} 已有档案:${
            rep ? `LV${rep.tierLevel ?? 0} 敏感${rep.sensitivityScore ?? 0}/100 怀孕${rep.pregnancyCount ?? 0}次` : '未扫描'
          }`
        );
      }
      for (const bucketKey of ['道侣', '人物']) {
        const bucket = unwrap(stat?.[bucketKey]);
        if (!bucket || typeof bucket !== 'object') continue;
        for (const [name, raw] of Object.entries(bucket)) {
          if (!name || name.startsWith('$') || !raw || typeof raw !== 'object') continue;
          const obj = unwrap(raw);
          if (!isFemale(obj?.性别, obj)) continue;
          const tKey = `char::${name}`;
          const bond = bucketKey === '道侣' ? unwrap(obj?.亲密) : unwrap(obj?.好感);
          const rep = reports[tKey];
          targets.push(
            `[${bucketKey} ${tKey}] 境界:${String(unwrap(obj?.境界) || '未知')} ${
              bucketKey === '道侣' ? '亲密' : '好感'
            }:${bond ?? '—'} 状态:${String(unwrap(obj?.状态) || unwrap(obj?.关系阶段) || '正常')} 已有档案:${
              rep ? `LV${rep.tierLevel ?? 0} 敏感${rep.sensitivityScore ?? 0}/100` : '未扫描'
            }`
          );
        }
      }
      if (targets.length === 0) {
        return `当前通道：${channelLabel}\n主角：${heroName}（${heroGender} · ${heroRealm}）；当前在场暂无可解析女性目标。`;
      }
      return `当前通道：${channelLabel}\n主角：${heroName}（${heroGender} · ${heroRealm}）\n可解析目标（${targets.length}人）：\n- ${targets.join('\n- ')}`;
    },
  },

  sidecarSpec: {
    buildPromptHint(bridge) {
      const pending = bridge?.getPendingActions?.() || [];
      if (!pending.length) return '';
      const last = pending[pending.length - 1];
      return `【道躯玉牒】请针对「${last?.targetName || '在场众女'}」输出 9 大细分部位开发度、情趣法器、调教经历与解锁玩法报告。`;
    },

    onIngestSidecar(payload, meta, bridge) {
      if (!payload || typeof payload !== 'object') return;
      const floorKey = `${meta?.chatId || 'default'}::${meta?.messageId ?? 'latest'}`;
      const stat = bridge.getStatData() || {};
      const unwrap = (v) =>
        Array.isArray(v) && v.length === 2 && typeof v[1] === 'string' ? v[0] : v;
      const heroName = String(unwrap(stat?.主角?.姓名) || '主角').trim();

      const incomingMap = {};
      if (payload.reports && typeof payload.reports === 'object' && !Array.isArray(payload.reports)) {
        for (const [k, v] of Object.entries(payload.reports)) {
          if (v && typeof v === 'object') incomingMap[k] = v;
        }
      } else if (payload.report && typeof payload.report === 'object') {
        const k = String(payload.targetKey || payload.report.targetKey || payload.report.targetName || '').trim();
        if (k) incomingMap[k] = payload.report;
      } else if (payload.parts || payload.targetName || payload.sensitivityScore !== undefined) {
        const k = String(payload.targetKey || payload.targetName || '').trim();
        if (k) incomingMap[k] = payload;
      }

      const entries = Object.entries(incomingMap);
      if (entries.length === 0) return;

      const resolveCanonicalKey = (rawKey, rec) => {
        const s = String(rawKey || '').trim();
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

      const normalizeReport = (key, raw, prev) => {
        const side = key.startsWith('user::') ? 'user' : 'char';
        const targetName = String(raw?.targetName || key.replace(/^(?:char|user)::/, '')).trim();
        const rawParts = Array.isArray(raw?.parts) ? raw.parts : [];
        const rawPartsByKey = new Map();
        for (const p of rawParts) {
          if (p && typeof p === 'object' && p.key) {
            rawPartsByKey.set(String(p.key).trim(), p);
          }
        }
        const prevPartsByKey = new Map();
        if (Array.isArray(prev?.parts)) {
          for (const p of prev.parts) {
            if (p && p.key) prevPartsByKey.set(String(p.key).trim(), p);
          }
        }
        const parts = defaultPartsOrder.map((metaPart) => {
          const src = rawPartsByKey.get(metaPart.key) || prevPartsByKey.get(metaPart.key) || {};
          const devPercent = clampPct(src.devPercent ?? src.percent ?? 0);
          const level = clampLv(src.level, devPercent);
          return {
            key: metaPart.key,
            label: String(src.label || metaPart.label),
            group: metaPart.group,
            devPercent,
            level,
            stateTag: String(src.stateTag || stateTagFromPct(devPercent)),
            comment: String(src.comment || src.evaluation || '灵脉澄明，尚待进一步细察。').trim(),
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
        const rawExp = raw?.experienceCounters || {};
        const experienceCounters = {
          intimacy: { ...(prevExp.intimacy || {}), ...(rawExp.intimacy || {}) },
          union: { ...(prevExp.union || {}), ...(rawExp.union || {}) },
          discipline: { ...(prevExp.discipline || {}), ...(rawExp.discipline || {}) },
          pregnancy: { ...(prevExp.pregnancy || {}), ...(rawExp.pregnancy || {}) },
        };
        const pregCountNum = Number(
          raw?.pregnancyCount ??
            rawExp?.pregnancy?.怀孕次数 ??
            prev?.pregnancyCount ??
            0
        );
        const pregnancyCount = Number.isFinite(pregCountNum) ? Math.max(0, Math.round(pregCountNum)) : 0;
        const pregnancyStatus = String(
          raw?.pregnancyStatus ||
            rawExp?.pregnancy?.孕育历时 ||
            prev?.pregnancyStatus ||
            (pregnancyCount > 0 ? `累计孕育 ${pregnancyCount} 次` : '未孕 · 丹田澄明')
        );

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
          trainingLogs: Array.isArray(raw?.trainingLogs)
            ? raw.trainingLogs.slice(0, 20)
            : prev?.trainingLogs || [],
          unlockedPlays: Array.isArray(raw?.unlockedPlays)
            ? raw.unlockedPlays.slice(0, 24)
            : prev?.unlockedPlays || [],
          updatedAt: String(raw?.updatedAt || `楼层 #${meta?.messageId ?? '实时'} 拓印`),
          isSandboxSeed: false,
        };
      };

      const updatedNames = [];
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
        for (const [rawKey, rawRec] of entries) {
          const canonicalKey = resolveCanonicalKey(rawKey, rawRec);
          nextReports[canonicalKey] = normalizeReport(canonicalKey, rawRec, prevReports[canonicalKey]);
          updatedNames.push(nextReports[canonicalKey].targetName);
        }
        return {
          ...cur,
          reports: nextReports,
          floorSnapshots: prevSnapshots,
          scanning: false,
          lastScanStatus: `已更新 ${updatedNames.join('、')} 的道躯玉牒档案`,
        };
      });

      bridge.notify('success', `道躯玉牒已拓印更新：${updatedNames.join('、')}`);
    },

    onRollbackFloor(meta, bridge) {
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
      const state = bridge?.getWidgetState?.() || {};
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
        const stat = bridge?.getStatData?.() || {};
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
    const isFemale = (rawGender, rawObj) => {
      const g = String(unwrap(rawGender) || unwrap(rawObj?.性别) || '').trim();
      if (g) {
        if (g.includes('女') || g.includes('雌') || g.includes('坤')) return true;
        if (g.includes('男') || g.includes('雄') || g.includes('乾')) return false;
      }
      const desc = `${String(unwrap(rawObj?.状态) || '')} ${String(unwrap(rawObj?.外观) || '')} ${String(unwrap(rawObj?.描述) || '')}`;
      return /性转女|女体|化女/.test(desc);
    };

    // 仅给工坊沙盒预设角色提供演示档案；真实 SillyTavern 宿主环境一律短路返回 null，实机新角色严格留空待扫
    const buildSandboxDemoReport = (target) => {
      if (Boolean(globalThis?.SillyTavern?.getContext)) return null;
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
      const hero = unwrap(statData?.主角) || {};
      const heroName = String(unwrap(hero?.姓名) || '主角').trim();
      const heroGender = String(unwrap(hero?.性别) || '').trim();
      const heroRealm = String(unwrap(hero?.境界) || '未知').trim();
      const heroSect = String(unwrap(hero?.宗门) || '').trim();

      for (const bucketKey of ['道侣', '人物']) {
        const bucket = unwrap(statData?.[bucketKey]);
        if (!bucket || typeof bucket !== 'object') continue;
        for (const [name, raw] of Object.entries(bucket)) {
          if (!name || name.startsWith('$') || !raw || typeof raw !== 'object') continue;
          const obj = unwrap(raw);
          if (!isFemale(obj?.性别, obj)) continue;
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
          });
        }
      }

      if (isFemale(heroGender, hero)) {
        list.push({
          key: `user::${heroName}`,
          side: 'user',
          name: heroName,
          bucket: '主角',
          realm: heroRealm,
          bgOrRole: heroSect || '女修主角',
          bondLabel: '自察',
          bondVal: '本尊',
        });
      }
      return list;
    };

    const renderEmblemSvg = (zone) => {
      if (zone === 'upper') {
        return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4c3 3.5 6 5.8 6 9.5a6 6 0 1 1-12 0C6 9.8 9 7.5 12 4Z"/><path d="M9 14c1.2 1.2 4.8 1.2 6 0"/><circle cx="12" cy="10.5" r="1.2"/></svg>`;
      }
      if (zone === 'core') {
        return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l6.5 9L12 21 5.5 12 12 3Z"/><circle cx="12" cy="12" r="2.6"/><path d="M12 7v2.2M12 14.8V17"/></svg>`;
      }
      return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 18c4-1 7-4.5 8.5-10.5C15.5 10 17 13 19 15.5c-2.5 2-6.5 3.5-14 2.5Z"/><path d="M9 15.5c2.2-.8 4.2-2.4 5.5-4.8"/></svg>`;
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

    const localUi = {
      activeTargetKey: defaultTargetKey,
      lastHostCharName: initialHostChar,
      activeTab: 'parts', // 'parts' | 'toys' | 'logs' | 'plays'
      partGroup: 'all', // 'all' | 'upper' | 'core' | 'limbs'
      scanFocusNote: '',
      scanning: false,
      modalBodyEl: null,
      modalActiveKey: defaultTargetKey,
    };

    const getEffectiveReport = (target, state) => {
      if (!target) return null;
      const reports = state?.reports && typeof state.reports === 'object' ? state.reports : {};
      if (reports[target.key]) return reports[target.key];
      const dismissed = state?.clearedKeys && typeof state.clearedKeys === 'object' ? state.clearedKeys : {};
      if (dismissed[target.key]) return null;
      return buildSandboxDemoReport(target);
    };

    const renderPartRowsHtml = (parts, groupFilter) => {
      const filtered =
        groupFilter === 'all' ? parts : parts.filter((p) => p.group === groupFilter);
      return `<div class="dyw-dqyd-part-list">${filtered
        .map((p) => {
          const pct = Math.max(0, Math.min(100, Number(p.devPercent) || 0));
          const toneCls = pct >= 75 ? ' is-high' : pct >= 45 ? ' is-mid' : '';
          return `<div class="dyw-dqyd-part-row" data-part-key="${esc(p.key)}">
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
        <div class="dyw-dqyd-meta-line">
          <span>境界：<strong>${esc(target.realm)}</strong></span>
          <span class="dyw-dqyd-sep">·</span>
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
      return `<div class="dyw-dqyd-highlights">${items
        .map(
          (hl) => `<div class="dyw-dqyd-hl-card">
            <span class="dyw-dqyd-hl-emblem">${renderEmblemSvg(hl.zone)}</span>
            <div class="dyw-dqyd-hl-body">
              <span class="dyw-dqyd-hl-title">${esc(hl.badgeTitle || '灵枢特写')}</span>
              <span class="dyw-dqyd-hl-cap">${esc(hl.caption || '')}</span>
            </div>
          </div>`
        )
        .join('')}</div>`;
    };

    let activeBridge = bridge;

    const getOutputMode = () => {
      const m = activeBridge?.getOutputMode?.() || currentCtx?.outputMode || 'main-chat';
      return m === 'extra-api' ? 'extra-api' : 'main-chat';
    };

    const getPendingScanList = () => {
      const list = activeBridge?.getPendingActions?.() || [];
      return Array.isArray(list) ? list : [];
    };

    const buildScanActionPayload = (mode, target, allTargets) => {
      const focusNote = String(localUi.scanFocusNote || '').trim();
      return mode === 'batch'
        ? {
            kind: 'scan_batch',
            text: `全员解析在场众女（${allTargets.map((t) => t.name).join('、')}）${focusNote ? ` · 侧重：${focusNote}` : ''}`,
            targets: allTargets.map((t) => ({ key: t.key, name: t.name, side: t.side })),
            focusNote,
          }
        : {
            kind: 'scan_single',
            text: `扫描解析「${target?.name || '目标'}」道躯全维度报告${focusNote ? ` · 侧重：${focusNote}` : ''}`,
            targetKey: target?.key || '',
            targetName: target?.name || '',
            targetSide: target?.side || 'char',
            focusNote,
          };
    };

    const queueScan = async (mode, target, allTargets) => {
      const actionPayload = buildScanActionPayload(mode, target, allTargets);
      try {
        await activeBridge.enqueueAction(actionPayload, { immediate: false });
        activeBridge.notify?.(
          'success',
          mode === 'batch'
            ? `已将全员（${allTargets.length} 人）挂入下轮待办，发送消息即随正文破限直出`
            : `已将「${target?.name || '目标'}」挂入下轮待办，发送消息即随正文破限直出`
        );
      } catch (err) {
        activeBridge.notify?.('error', `道躯玉牒挂入待办失败：${err?.message || '未知错误'}`);
      } finally {
        renderNarrow();
        renderWideModal();
      }
    };

    const cancelPendingScans = () => {
      try {
        activeBridge.clearPendingActions?.();
        activeBridge.notify?.('info', '已取消挂入下轮的道躯玉牒待办');
      } catch (err) {
        activeBridge.notify?.('error', `取消待办失败：${err?.message || '未知错误'}`);
      }
      renderNarrow();
      renderWideModal();
    };

    const triggerScan = async (mode, target, allTargets) => {
      if (localUi.scanning) return;
      localUi.scanning = true;
      renderNarrow();
      renderWideModal();

      const actionPayload = buildScanActionPayload(mode, target, allTargets);
      try {
        await activeBridge.enqueueAction(actionPayload, { immediate: true });
      } catch (err) {
        activeBridge.notify?.('error', `道躯玉牒扫描触发异常：${err?.message || '未知错误'}`);
      } finally {
        localUi.scanning = false;
        renderNarrow();
        renderWideModal();
      }
    };

    const renderChannelStatusHtml = (outputMode, pendingList, isModal) => {
      const isExtra = outputMode === 'extra-api';
      const badgeText = isExtra ? '⚡ 当前跟随：额外API' : '✦ 当前跟随：随AI直出';
      const noteText = isExtra
        ? '亲密变动由独立API随轮接管，无变动 0 消耗'
        : '亲密变动随正文增量出卷，日常剧情 0 输出省流';
      const cancelAct = isModal ? 'cancel-pending-modal' : 'cancel-pending';
      const pendingHtml =
        !isExtra && pendingList.length > 0
          ? `<div class="dyw-dqyd-pending-bar" data-dqyd-pending-banner="1">
              <span class="dyw-dqyd-pending-text">✦ 已挂入下轮待办（${pendingList.length} 项）· 发消息随正文破限直出</span>
              <button type="button" class="dyw-dqyd-btn" data-dqyd-act="${cancelAct}">取消待办</button>
            </div>`
          : '';
      return `
        <div class="dyw-dqyd-mode-bar" data-dqyd-output-mode="${outputMode}">
          <span class="dyw-dqyd-mode-badge ${isExtra ? 'is-extra' : 'is-main'}">${badgeText}</span>
          <span class="dyw-dqyd-mode-note">${noteText}</span>
        </div>
        ${pendingHtml}
      `;
    };

    const renderWideModal = (forceInitial = false) => {
      const bodyEl = localUi.modalBodyEl;
      if (!bodyEl || (!forceInitial && !bodyEl.isConnected)) return;
      const maskEl = bodyEl.closest?.('.nyp-widget-submodal-mask');
      const isMob = Boolean(currentCtx?.isMobileMode ?? activeBridge?.isMobile);
      const modeCls = isMob ? 'is-mobile-mode' : 'is-desktop-mode';
      if (maskEl) {
        maskEl.setAttribute('data-dqyd-mode', isMob ? 'mobile' : 'desktop');
      }
      const stat = activeBridge.getStatData() || {};
      const state = activeBridge.getWidgetState() || {};
      const outputMode = getOutputMode();
      const isExtraMode = outputMode === 'extra-api';
      const pendingList = getPendingScanList();
      const targets = collectEligibleTargets(stat);
      if (targets.length === 0) {
        bodyEl.innerHTML = `<div class="dyw-dqyd dyw-dqyd-modal is-modal-host ${modeCls}"><div class="dyw-dqyd-empty"><span class="dyw-dqyd-empty-title">暂无可析道躯目标</span><span class="dyw-dqyd-empty-desc">当前在场暂无符合条件的女性角色。</span></div></div>`;
        return;
      }
      const activeTarget =
        targets.find((t) => t.key === localUi.modalActiveKey) ||
        targets.find((t) => t.key === localUi.activeTargetKey) ||
        targets[0];
      localUi.modalActiveKey = activeTarget.key;
      const report = getEffectiveReport(activeTarget, state);
      const isFemaleUserTarget = activeTarget.side === 'user';

      const rosterHtml = `<div class="dyw-dqyd-roster" role="tablist" aria-label="在场可解析众女切换">${targets
        .map(
          (t) =>
            `<button type="button" class="dyw-dqyd-roster-btn${t.key === activeTarget.key ? ' is-active' : ''}" data-dqyd-modal-target="${esc(t.key)}">${esc(t.name)}${t.side === 'user' ? '（本尊）' : ''}</button>`
        )
        .join('')}</div>`;

      const modalHeadOpsHtml = isExtraMode
        ? `<button type="button" class="dyw-dqyd-btn is-primary" data-dqyd-act="scan-single-modal"${localUi.scanning ? ' disabled' : ''}>${localUi.scanning ? '灵枢扫描中…' : '⚡ 额外API即时扫'}</button>
           <button type="button" class="dyw-dqyd-btn is-jade" data-dqyd-act="scan-batch-modal"${localUi.scanning ? ' disabled' : ''}>⚡ 全员额外API解析 (${targets.length})</button>`
        : `<button type="button" class="dyw-dqyd-btn is-primary" data-dqyd-act="queue-single-modal">✦ 纳入下轮随正文</button>
           <button type="button" class="dyw-dqyd-btn is-jade" data-dqyd-act="scan-single-modal"${localUi.scanning ? ' disabled' : ''}>${localUi.scanning ? '静默扫描中…' : '⚡ 当场静默扫'}</button>
           <button type="button" class="dyw-dqyd-btn" data-dqyd-act="queue-batch-modal">✦ 众女纳入下轮 (${targets.length})</button>
           <button type="button" class="dyw-dqyd-btn" data-dqyd-act="scan-batch-modal"${localUi.scanning ? ' disabled' : ''}>⚡ 众女静默扫</button>`;

      const modalEmptyOpsHtml = isExtraMode
        ? `<div class="dyw-dqyd-btn-row">
            <button type="button" class="dyw-dqyd-btn is-primary" data-dqyd-act="scan-single-modal"${localUi.scanning ? ' disabled' : ''}>${localUi.scanning ? '灵枢扫描中…' : '⚡ 额外API即时扫'}</button>
           </div>`
        : `<div class="dyw-dqyd-btn-row">
            <button type="button" class="dyw-dqyd-btn is-primary" data-dqyd-act="queue-single-modal">✦ 纳入下轮随正文</button>
            <button type="button" class="dyw-dqyd-btn is-jade" data-dqyd-act="scan-single-modal"${localUi.scanning ? ' disabled' : ''}>${localUi.scanning ? '静默扫描中…' : '⚡ 当场静默扫'}</button>
           </div>`;

      bodyEl.innerHTML = `<div class="dyw-dqyd dyw-dqyd-modal is-modal-host ${modeCls}" data-dqyd-modal-active="${esc(activeTarget.key)}" data-dqyd-output-mode="${outputMode}">
        <div class="dyw-dqyd-head">
          <div class="dyw-dqyd-title-wrap">
            <span class="dyw-dqyd-title">道躯玉牒 · 玄牝灵枢详尽全览</span>
            <span class="dyw-dqyd-subtitle">实时监测 · ${targets.length} 位可析道躯${report?.updatedAt ? ` · ${report.updatedAt}` : ''}</span>
          </div>
          <div class="dyw-dqyd-head-ops">
            ${modalHeadOpsHtml}
          </div>
        </div>
        ${renderChannelStatusHtml(outputMode, pendingList, true)}
        ${rosterHtml}
        ${
          !report
            ? `<div class="dyw-dqyd-empty">
                <span class="dyw-dqyd-empty-title">尚未拓印「${esc(activeTarget.name)}」的道躯灵脉</span>
                <span class="dyw-dqyd-empty-desc">${
                  isExtraMode
                    ? '新角色初始档案默认留空待扫，点击下方按钮即可走额外 API 立即解析 9 大部位开发度、秘戏法器、调教经历与玩法报告。'
                    : '新角色初始档案默认留空待扫。可点击「✦ 纳入下轮随正文」在下次发消息时随主对话破限直出，或点击「⚡ 当场静默扫」立即解析。'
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
                   ${renderPartRowsHtml(report.parts || [], 'all')}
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
      let boundBodyEl = null;
      let boundClickHandler = null;
      activeBridge.openSubModal({
        title: '道躯玉牒 · 玄牝灵枢鉴',
        render(bodyEl) {
          localUi.modalBodyEl = bodyEl;
          boundBodyEl = bodyEl;
          const onModalClick = (ev) => {
            const path = typeof ev.composedPath === 'function' ? ev.composedPath() : [ev.target];
            const hit = path.find((n) => n && n.nodeType === 1 && n.getAttribute);
            if (!hit) return;
            const targetBtn = hit.closest?.('[data-dqyd-modal-target]');
            if (targetBtn) {
              localUi.modalActiveKey = targetBtn.getAttribute('data-dqyd-modal-target') || '';
              localUi.activeTargetKey = localUi.modalActiveKey;
              renderWideModal();
              renderNarrow();
              return;
            }
            const actBtn = hit.closest?.('[data-dqyd-act]');
            if (!actBtn) return;
            const act = actBtn.getAttribute('data-dqyd-act');
            const stat = activeBridge.getStatData() || {};
            const targets = collectEligibleTargets(stat);
            const curT = targets.find((t) => t.key === localUi.modalActiveKey) || targets[0];
            if (act === 'scan-single-modal' && curT) {
              void triggerScan('single', curT, targets);
            } else if (act === 'scan-batch-modal' && targets.length > 0) {
              void triggerScan('batch', curT, targets);
            } else if (act === 'queue-single-modal' && curT) {
              void queueScan('single', curT, targets);
            } else if (act === 'queue-batch-modal' && targets.length > 0) {
              void queueScan('batch', curT, targets);
            } else if (act === 'cancel-pending-modal') {
              cancelPendingScans();
            }
          };
          boundClickHandler = onModalClick;
          bodyEl.addEventListener('click', onModalClick);
          renderWideModal(true);
        },
        onClose() {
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
      const stat = activeBridge.getStatData() || {};
      const state = activeBridge.getWidgetState() || {};
      const outputMode = getOutputMode();
      const isExtraMode = outputMode === 'extra-api';
      const pendingList = getPendingScanList();
      const targets = collectEligibleTargets(stat);

      if (targets.length === 0) {
        rootEl.innerHTML = `<div class="dyw-dqyd" data-dqyd-output-mode="${outputMode}"><div class="dyw-dqyd-empty"><span class="dyw-dqyd-empty-title">暂无可解析女性道躯</span><span class="dyw-dqyd-empty-desc">当前场景内尚无符合条件的女性角色。</span></div></div>`;
        return;
      }

      const activeTarget =
        targets.find((t) => t.key === localUi.activeTargetKey) || targets[0];
      localUi.activeTargetKey = activeTarget.key;
      const report = getEffectiveReport(activeTarget, state);
      const isFemaleUserTarget = activeTarget.side === 'user';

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
        ? `<button type="button" class="dyw-dqyd-btn is-primary" data-dqyd-act="scan-single"${localUi.scanning ? ' disabled' : ''}>${localUi.scanning ? '扫描中…' : '⚡ 额外API即时扫'}</button>
           <button type="button" class="dyw-dqyd-btn is-jade" data-dqyd-act="scan-batch"${localUi.scanning ? ' disabled' : ''}>⚡ 全员额外API解析</button>`
        : `<button type="button" class="dyw-dqyd-btn is-primary" data-dqyd-act="queue-single">✦ 纳入下轮随正文</button>
           <button type="button" class="dyw-dqyd-btn is-jade" data-dqyd-act="scan-single"${localUi.scanning ? ' disabled' : ''}>${localUi.scanning ? '静默扫描中…' : '⚡ 当场静默扫'}</button>
           <button type="button" class="dyw-dqyd-btn" data-dqyd-act="queue-batch">✦ 众女纳入下轮</button>
           <button type="button" class="dyw-dqyd-btn" data-dqyd-act="scan-batch"${localUi.scanning ? ' disabled' : ''}>⚡ 众女静默扫</button>`;

      const emptyActionBtnsHtml = isExtraMode
        ? `<div class="dyw-dqyd-btn-row">
            <button type="button" class="dyw-dqyd-btn is-primary" data-dqyd-act="scan-single"${localUi.scanning ? ' disabled' : ''}>${localUi.scanning ? '灵枢扫描中…' : '⚡ 额外API即时扫'}</button>
          </div>`
        : `<div class="dyw-dqyd-btn-row">
            <button type="button" class="dyw-dqyd-btn is-primary" data-dqyd-act="queue-single">✦ 纳入下轮随正文</button>
            <button type="button" class="dyw-dqyd-btn is-jade" data-dqyd-act="scan-single"${localUi.scanning ? ' disabled' : ''}>${localUi.scanning ? '静默扫描中…' : '⚡ 当场静默扫'}</button>
          </div>`;

      let subViewHtml = '';
      if (!report) {
        subViewHtml = `<div class="dyw-dqyd-empty" data-dqyd-empty="1">
          <span class="dyw-dqyd-empty-title">尚未拓印「${esc(activeTarget.name)}」的道躯灵脉</span>
          <span class="dyw-dqyd-empty-desc">${
            isExtraMode
              ? '新角色初始档案保持纯净留空。点击下方「⚡ 额外API即时扫」即可由独立 API 静默解析 9 大细分部位开发度、秘戏法器、调教经历与已解锁玩法。'
              : '新角色初始档案保持纯净留空。可点击「✦ 纳入下轮随正文」随下轮主对话破限直出，或点击「⚡ 当场静默扫」立即解析。'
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
            ${renderPartRowsHtml(report.parts || [], localUi.partGroup)}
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

      rootEl.innerHTML = `<div class="dyw-dqyd" data-dqyd-active-target="${esc(activeTarget.key)}" data-dqyd-output-mode="${outputMode}">
        <div class="dyw-dqyd-head">
          <div class="dyw-dqyd-title-wrap">
            <span class="dyw-dqyd-title">道躯玉牒 · 玄牝灵枢鉴</span>
            <span class="dyw-dqyd-subtitle">在场可析 ${targets.length} 人 · 私有玉牒隔离存储</span>
          </div>
          <div class="dyw-dqyd-head-ops">
            <button type="button" class="dyw-dqyd-btn" data-dqyd-act="open-wide" title="在大屏双栏玉牒中纵览全部指标">⤢ 展开详尽玉牒</button>
          </div>
        </div>
        ${renderChannelStatusHtml(outputMode, pendingList, false)}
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

      const targetBtn = hit.closest?.('[data-dqyd-target]');
      if (targetBtn) {
        localUi.activeTargetKey = targetBtn.getAttribute('data-dqyd-target') || '';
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
        renderNarrow();
        return;
      }

      const actBtn = hit.closest?.('[data-dqyd-act]');
      if (!actBtn) return;
      const act = actBtn.getAttribute('data-dqyd-act');
      const stat = activeBridge.getStatData() || {};
      const targets = collectEligibleTargets(stat);
      const curT = targets.find((t) => t.key === localUi.activeTargetKey) || targets[0];

      if (act === 'open-wide') {
        openWideJadeRegister();
      } else if (act === 'queue-single' && curT) {
        void queueScan('single', curT, targets);
      } else if (act === 'queue-batch' && targets.length > 0) {
        void queueScan('batch', curT, targets);
      } else if (act === 'cancel-pending') {
        cancelPendingScans();
      } else if (act === 'scan-single' && curT) {
        void triggerScan('single', curT, targets);
      } else if (act === 'scan-batch' && targets.length > 0) {
        void triggerScan('batch', curT, targets);
      } else if (act === 'clear-current' && curT) {
        activeBridge.setWidgetState((prev) => {
          const cur = prev && typeof prev === 'object' ? prev : {};
          const nextReports = { ...(cur.reports || {}) };
          delete nextReports[curT.key];
          const nextCleared = { ...(cur.clearedKeys || {}), [curT.key]: true };
          return { ...cur, reports: nextReports, clearedKeys: nextCleared };
        });
        renderNarrow();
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
          const stat = activeBridge.getStatData() || {};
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
        activeBridge = nextBridge;
      }
      if (nextCtx && typeof nextCtx === 'object') {
        currentCtx = nextCtx;
      }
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
        const s = activeBridge.getStatData() || {};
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

    renderNarrow();

    return () => {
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
