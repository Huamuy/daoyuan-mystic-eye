/** Local refinements inside the existing four-theme HUD shadow root. */
export const HUD_LAYOUT_CSS = `
  /* Fit the floor and end of the location before dedicating a row to danger. */
  .nyp-hud-bar :is(.nyp-hud-row2, .nyp-hud-meta) {
    cursor: help;
    border-radius: 4px;
  }
  .nyp-hud-bar.is-desktop-bar:has(.has-crisis-line) { height: auto; }
  .nyp-hud-bar .has-crisis-line {
    flex-wrap: wrap;
    row-gap: 2px;
    padding-block: 3px;
    white-space: normal;
  }
  .nyp-hud-bar .has-crisis-line .nyp-meta-sep:has(+ .nyp-meta-crisis) { display: none; }
  .nyp-hud-bar .has-crisis-line .nyp-meta-time { flex: 1 1 0; min-width: 0; }
  .nyp-hud-bar .has-crisis-line .nyp-meta-crisis {
    flex: 1 0 100%;
    max-width: 100%;
    white-space: normal;
    overflow-wrap: anywhere;
    line-height: 1.4;
    max-height: 4.2em;
    overflow-y: auto;
  }
  .nyp-hud-hint {
    position: absolute;
    z-index: 60;
    max-width: min(28em, 100% - 12px);
    padding: 7px 11px;
    border: 1px solid var(--nyp-accent);
    border-radius: 7px;
    color: var(--nyp-ivory);
    background: #10221f;
    box-shadow: 0 5px 18px #030a0980;
    font: 12px/1.55 "PingFang SC", "Microsoft YaHei", sans-serif;
    overflow-wrap: anywhere;
    max-height: calc(100% - 12px);
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  .nyp-hud-shell :is([role="button"], .nyp-tabs-all, [role="tab"], .nyp-dc-rules summary, .nyp-tab-picker button):focus-visible {
    outline: 2px solid var(--nyp-gold);
    outline-offset: -2px;
  }

  /* Keep the single-character scene and portrait focus overrides intact. */
  .nyp-wrap .nyp-left-l1-wrap:not([data-visible-chars="1"]) .nyp-char-row .nyp-char-row-top {
    max-width: 60%;
    min-width: 0;
  }
  .nyp-wrap .nyp-left-l1-wrap:not([data-visible-chars="1"]) .nyp-char-row .nyp-c-quote {
    -webkit-line-clamp: 2;
    overflow-wrap: anywhere;
  }
  .nyp-wrap .nyp-left-l1-wrap:not([data-visible-chars="1"]) .nyp-char-row .nyp-char-art-img {
    object-position: var(--nyp-art-focus, center 11%);
  }
  .nyp-wrap .nyp-left-l1-wrap:not([data-visible-chars="1"]) .nyp-char-row .nyp-char-art-mask {
    background: linear-gradient(90deg, rgba(var(--nyp-head-scrim-rgb), .95), rgba(var(--nyp-head-scrim-rgb), .64) 34%, transparent 55%);
  }
  .nyp-dc-chunk.is-active { color: var(--nyp-jade); }
  .nyp-wrap.is-mobile-mode .nyp-left-l1-wrap:not([data-visible-chars="1"]) .nyp-char-row-top {
    width: 60%;
    padding-right: 0;
  }
  .nyp-wrap.is-mobile-mode .nyp-left-l1-wrap:not([data-visible-chars="1"]) .nyp-char-id-line {
    display: grid;
    grid-template-columns: 26px minmax(0, 1fr);
    gap: 1px 3px;
  }
  .nyp-wrap.is-mobile-mode .nyp-left-l1-wrap:not([data-visible-chars="1"]) .nyp-seal {
    grid-row: 1 / 3;
  }
  .nyp-dc-chunk + .nyp-dc-chunk::before { content: "·"; padding-right: 5px; color: var(--nyp-accent); }
  .nyp-wrap.is-mobile-mode .nyp-dc-chunk.is-active { display: none; }
  .nyp-wrap.is-mobile-mode .nyp-user-sum-titles .nyp-user-sum-title {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  @container (max-width: 455px) {
    .nyp-wrap.is-desktop-mode .nyp-user-sum-dc .nyp-dc-chunk.is-active { display: none; }
  }

  /* Keep full hit heights without pushing the scroller past its right edge. */
  .nyp-hud-bar .nyp-hud-btn::after,
  .nyp-wrap .nyp-l2-back-btn::after { inset-inline: 0; }
  .nyp-vrail .nyp-vrail-btn::after { right: 0; }
  /* Rest a closed drawer inside the stage. Its entering/leaving classes
     provide the original off-screen transforms during a slide. */
  .nyp-wrap.is-mobile-mode .nyp-layer-l2:not(.is-active):not(.is-animating) {
    transform: none;
    transition: none;
  }
  .nyp-wrap.is-mobile-mode .nyp-user-sum-id { width: 100%; }
  .nyp-wrap.is-mobile-mode .nyp-user-l1:hover .nyp-user-l1-img { transform: none; }
  .nyp-wrap.is-mobile-mode .nyp-rail-card-foot { padding-inline: 1px; }
  .nyp-wrap.is-mobile-mode .nyp-rail-card-foot .nyp-rail-name { max-width: 100%; }
  .nyp-wrap.is-mobile-mode .nyp-user-l1-summary { container: nyp-summary / inline-size; }
  /* Keep the tap-to-return strip opaque while the left drawer is open. */
  .nyp-wrap.is-mobile-mode .nyp-stage.has-left-open .nyp-drawer-backdrop {
    background-color: var(--nyp-bg2, #081412);
  }
  .nyp-wrap.is-mobile-mode .nyp-user-sum-metrics .nyp-metric-item:nth-child(3),
  .nyp-wrap.is-desktop-mode .nyp-user-sum-metrics .nyp-metric-item:nth-child(3) {
    white-space: normal; word-break: keep-all; overflow-wrap: anywhere;
  }
  .nyp-wrap.is-desktop-mode .nyp-user-l1-summary .nyp-user-sum-lower { column-gap: 9px; }
  @container nyp-summary (max-width: 145px) {
    .nyp-wrap.is-mobile-mode .nyp-user-sum-metrics .nyp-metric-item::before { display: none; }
    .nyp-wrap.is-mobile-mode .nyp-user-sum-metrics { grid-template-columns: minmax(0, .88fr) minmax(0, 1.12fr); }
  }

  /* Character detail. Give the text and the face separate areas. */
  .nyp-star-orbit { container-name: nyp-orbit; }
  .nyp-star-orbit :is(.nyp-orbit-art-bleed, .nyp-orbit-art-scrim)[hidden] { display: none; }
  /* Avoid animating SVG geometry while the mobile panel itself slides. */
  .nyp-wrap.is-mobile-mode .nyp-layer-l2.is-animating :is(.nyp-orbit-svg, .nyp-astrolabe-svg) * {
    animation-play-state: paused !important;
  }
  .nyp-orbit-headline { white-space: normal; overflow-wrap: anywhere; }
  .nyp-star-orbit.has-art-bleed :is(.nyp-orbit-headline, .nyp-orbit-main-row) { width: 70%; }
  .nyp-star-orbit.has-art-bleed .nyp-orbit-art-bleed { width: 52%; }
  .nyp-star-orbit.has-art-bleed .nyp-orbit-art-bleed img { object-position: var(--nyp-art-focus, center 16%); }
  .nyp-star-orbit.has-art-bleed .nyp-orbit-art-scrim {
    background: linear-gradient(90deg, rgb(var(--nyp-head-scrim-rgb)) 46%, rgba(var(--nyp-head-scrim-rgb), .84) 61%, transparent 79%);
  }
  .nyp-orbit-tiers { flex-wrap: wrap; }
  .nyp-wrap.is-desktop-mode .nyp-orbit-dial { width: 120px; margin-inline: -8px; }
  .nyp-orbit-quote, .nyp-orbit-quote-only { overflow-wrap: anywhere; line-height: 1.55; }
  .nyp-star-orbit:has(.nyp-orbit-quote.is-expanded) .nyp-orbit-art-bleed { max-height: 162px; }
  .nyp-star-orbit .nyp-orbit-main-row:has(.nyp-orbit-quote.is-expanded) {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    width: 100%;
  }
  .nyp-star-orbit.has-art-bleed .nyp-orbit-main-row:has(.nyp-orbit-quote.is-expanded) {
    grid-template-columns: auto minmax(0, 1fr) 28%;
  }
  .nyp-orbit-main-row:has(.nyp-orbit-quote.is-expanded) .nyp-orbit-side { display: contents; }
  .nyp-orbit-quote.is-expanded {
    grid-column: 1 / -1;
    padding: 8px 10px;
    background: rgb(var(--nyp-head-scrim-rgb));
    border-radius: 0 6px 6px 0;
  }
  @container nyp-orbit (max-width: 391px) {
    .nyp-star-orbit.has-art-bleed :is(.nyp-orbit-headline, .nyp-orbit-main-row) { width: 100%; }
    .nyp-star-orbit.has-art-bleed .nyp-orbit-art-bleed {
      height: 78px;
      width: 100%;
      mask-image: linear-gradient(black 65%, transparent);
    }
    .nyp-star-orbit.has-art-bleed .nyp-orbit-art-bleed img {
      object-position: var(--nyp-art-focus, center 19%);
      opacity: 1;
      mask-image: none;
    }
    .nyp-star-orbit.has-art-bleed .nyp-orbit-art-scrim { display: none; }
    .nyp-star-orbit.has-art-bleed .nyp-orbit-headline,
    .nyp-star-orbit.has-art-bleed:not(.has-headline) .nyp-orbit-main-row { margin-top: 66px; }
    .nyp-star-orbit .nyp-orbit-main-row,
    .nyp-star-orbit.has-art-bleed .nyp-orbit-main-row:has(.nyp-orbit-quote.is-expanded) {
      display: grid;
      width: 100%;
      grid-template-columns: auto minmax(0, 1fr);
      gap: 6px;
    }
    .nyp-orbit-main-row .nyp-orbit-side, .nyp-orbit-main-row .nyp-orbit-head-group { display: contents; }
    .nyp-wrap.is-mobile-mode .nyp-orbit-svg { width: 100%; height: 100%; }
    .nyp-orbit-dial { grid-column: 1; grid-row: 1 / 4; }
    .nyp-orbit-top-row { grid-column: 2; grid-row: 1; align-self: end; }
    .nyp-orbit-lust-track { grid-column: 2; grid-row: 2; }
    .nyp-orbit-quote { grid-column: 2; grid-row: 3; align-self: start; }
    .nyp-orbit-tiers { grid-column: 1 / -1; grid-row: 4; max-width: none; }
    .nyp-orbit-quote.is-expanded { grid-column: 1 / -1; grid-row: 5; }
  }
  @container nyp-orbit (max-width: 205px) {
    .nyp-orbit-tiers .nyp-orbit-tier { padding-inline: 2px; }
  }

  /* One card per row unless the companion actions are actually present. */
  .nyp-daobody-fate-grid > details { min-width: 0; container: nyp-body-card / inline-size; }
  .nyp-daobody-fate-grid :is(.nyp-qianyuan-title, .nyp-kunze-title, .nyp-qianyuan-submeta, .nyp-kunze-submeta) {
    white-space: normal;
    overflow-wrap: anywhere;
    text-wrap: pretty;
    line-height: 1.5;
  }
  @container nyp-body-card (max-width: 282px) {
    .nyp-daobody-fate-grid summary { flex-wrap: wrap; align-items: flex-start; gap: 3px; }
    .nyp-daobody-fate-grid :is(.nyp-qianyuan-sum-right, .nyp-kunze-sum-right) { margin-left: auto; }
  }

  .nyp-astro-track-cell.is-active {
    color: var(--nyp-jade);
    background: linear-gradient(105deg, #102622, #16443b);
    box-shadow: inset 0 0 0 1px #68cfb861;
    border: 0;
  }
  .nyp-astro-track-cell.is-active :is(.nyp-astro-track-num, .nyp-astro-track-lbl) { color: #a2e7d4; }
  .nyp-astrolabe-svg-wrap { pointer-events: none; }
  .nyp-wrap.is-mobile-mode .nyp-astrolabe-svg { max-width: 100%; }
  @container nyp-qiyun (max-width: 285px) {
    .nyp-wrap .nyp-qy-acc.has-jump .nyp-qy-sum-left { flex-wrap: wrap; gap: 3px; }
    .nyp-wrap .nyp-qy-acc.has-jump .nyp-qy-name { white-space: normal; overflow-wrap: anywhere; }
  }
  .nyp-dc-rules { color: var(--nyp-ink-2); line-height: 1.55; }
  .nyp-dc-rules summary {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 2px 12px;
    color: #add7cb;
    cursor: pointer;
    list-style: none;
    font-variant-numeric: tabular-nums;
  }
  .nyp-dc-rules summary::-webkit-details-marker { display: none; }
  .nyp-dc-rules .nyp-dc-toggle { margin-left: auto; color: var(--nyp-gold); }
  .nyp-dc-toggle::after { content: " ▾"; }
  .nyp-dc-rules[open] .nyp-dc-toggle::after { content: " ▴"; }
  .nyp-dc-rules[open] > div { margin-top: 5px; }
  .nyp-wrap.is-mobile-mode .nyp-astro-rule-bar { padding-inline: 4px; }
  @container nyp-qiyun (max-width: 380px) {
    .nyp-wrap.is-desktop-mode .nyp-qy-sum-left,
    .nyp-wrap.is-mobile-mode .nyp-qy-sum-left,
    .nyp-wrap.is-desktop-mode .nyp-qy-chips,
    .nyp-wrap.is-mobile-mode .nyp-qy-chips,
    .nyp-wrap.is-desktop-mode .nyp-qy-acc.has-jump .nyp-qy-chips,
    .nyp-wrap.is-mobile-mode .nyp-qy-acc.has-jump .nyp-qy-chips { flex-wrap: wrap; flex-shrink: 1; min-width: 0; }
    .nyp-wrap.is-desktop-mode .nyp-qy-acc .nyp-qy-name,
    .nyp-wrap.is-mobile-mode .nyp-qy-acc .nyp-qy-name,
    .nyp-wrap.is-desktop-mode .nyp-qy-acc.has-jump .nyp-qy-name,
    .nyp-wrap.is-mobile-mode .nyp-qy-acc.has-jump .nyp-qy-name { min-width: 0; white-space: normal; overflow-wrap: anywhere; }
    .nyp-wrap.is-desktop-mode .nyp-astro-top-row { grid-template-columns: minmax(0, 1fr); }
    .nyp-wrap.is-desktop-mode .nyp-astrolabe-svg-wrap { margin: 18px 0; }
  }

  /* Only the strip scrolls. Both step buttons and the picker stay reachable. */
  .nyp-user-tabs-shell {
    position: relative;
    z-index: 6;
    display: flex;
    align-items: center;
    flex: 0 0 34px;
    min-width: 0;
    gap: 4px;
  }
  .nyp-vision-tabs, .nyp-user-l2-tabs { position: relative; pointer-events: auto; }
  .nyp-vision-tabs-shell .nyp-vtab-step { transition: background-color .14s, color .14s; }
  .nyp-vision-tabs-shell:not(.is-overflowing) .nyp-vtab-step,
  .is-measuring-tabs .nyp-vtab-step, .is-measuring-tabs .nyp-tabs-all, .nyp-tabs-all[hidden] { display: none; }
  .nyp-tabs-all, .nyp-picker-close, .nyp-picker-item {
    cursor: pointer;
    border-radius: 6px;
    border: 1px solid rgba(226, 194, 133, .42);
    background: rgba(226, 194, 133, .09);
    font: 600 12px/1.35 "PingFang SC", "Microsoft YaHei", sans-serif;
    color: var(--nyp-gold);
    touch-action: manipulation;
  }
  .nyp-tabs-all {
    flex: 0 0 46px;
    height: 28px;
    padding: 0;
    white-space: nowrap;
  }
  .nyp-user-tabs-shell .nyp-tabs-all { margin-right: 7px; }
  .nyp-wrap.is-desktop-mode .nyp-user-tabs-shell .nyp-tabs-all { margin-top: 5px; }
  .nyp-tabs-all:hover, .nyp-picker-close:hover, .nyp-picker-item:hover { background-color: #d6b47133; }
  .nyp-tab-picker {
    width: min(390px, 92vw);
    max-width: calc(100vw - 16px);
    max-height: min(78vh, 530px);
    max-height: min(78dvh, 530px);
    padding: 0 14px 14px;
    border: 1px solid var(--nyp-accent);
    border-radius: 12px;
    color: var(--nyp-ivory);
    background: linear-gradient(145deg, rgba(222, 198, 132, .09), transparent 65%), rgb(var(--nyp-head-scrim-rgb));
    box-shadow: 0 12px 50px #0009, inset 0 0 0 3px #e2c28512;
    overscroll-behavior: contain;
    scrollbar-width: thin;
    scrollbar-color: var(--nyp-accent) transparent;
  }
  .nyp-tab-picker::backdrop { background: rgba(3, 10, 11, .58); }
  .nyp-tab-picker-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 12px 0;
    overflow-wrap: anywhere;
    color: var(--nyp-gold);
    font: 700 16px/1.4 "Noto Serif SC", "Songti SC", serif;
  }
  .nyp-picker-close { flex: none; min-height: 32px; padding: 0 10px; }
  .nyp-tab-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(105px, 100%), 1fr));
    gap: 7px;
  }
  .nyp-picker-item {
    min-height: 48px;
    padding: 6px 4px;
    color: var(--nyp-ivory);
    background-color: #07121263;
    border-color: #e2c28540;
    overflow-wrap: anywhere;
  }
  .nyp-picker-item[aria-current] { border-color: var(--nyp-gold); color: var(--nyp-gold); background-color: #d6b47123; }
  .nyp-picker-item small { display: block; margin-top: 3px; color: var(--nyp-jade); font: 400 11.5px/1.35 sans-serif; }

  .nyp-sys-cabin .nyp-sys-title-group { flex-wrap: wrap; gap: 4px 8px; }
  .nyp-sys-cabin .nyp-sys-sum { flex-wrap: wrap; }
  .nyp-sys-cabin .nyp-sys-sum-right { margin-inline-start: auto; }
  .nyp-sys-cabin :is(.nyp-sys-title, .nyp-sys-submeta, .nyp-sys-name, .nyp-sys-subtitle) {
    white-space: normal; overflow-wrap: anywhere; font-size: 12.5px; line-height: 1.55;
  }
  .nyp-l2-original { color: var(--nyp-text, #efece0); }
  .nyp-wrap [data-l2-covered], .nyp-wrap .nyp-l2-debts [hidden], .nyp-wrap .nyp-l2-debts[hidden] {
    display: none !important;
  }
  .nyp-user-l2-qiyun-wrap .nyp-qy-filter-group:has(.nyp-l2-combat) {
    display: flex; flex-wrap: wrap; gap: 4px; min-width: 0; max-width: 100%;
  }
  .nyp-user-l2-qiyun-wrap .nyp-qy-filter-bar:has(.nyp-l2-combat) {
    flex-wrap: wrap; gap: 6px; overflow: visible;
  }
  .nyp-wrap.is-mobile-mode .nyp-qy-filter-bar {
    flex-wrap: wrap; flex-shrink: 0; gap: 5px; overflow: visible;
  }
  .nyp-wrap.is-mobile-mode .nyp-qy-filter-bar :is(.nyp-qy-filter-group, .nyp-qy-filter-right) {
    flex-wrap: wrap; flex-shrink: 1; min-width: 0; max-width: 100%;
  }
  .nyp-wrap.is-mobile-mode .nyp-qy-filter-right { margin-inline-start: auto; }
  .nyp-l2-kind, .nyp-l2-duel {
    font: 500 12px/1.45 "Noto Serif SC",serif;
    flex: none; color: var(--nyp-jade); white-space: nowrap;
    padding-inline-end: 5px; border-inline-end: 1px solid #80cdbc48;
  }
  .nyp-l2-duel { color: var(--nyp-gold); border-color: #d6b47148; }
  .nyp-l2-rule, .nyp-l2-original {
    overflow-wrap: anywhere; white-space: pre-wrap; margin: 0;
    line-height: 1.65; font-size: 13px;
  }
  .nyp-l2-rule { color: var(--nyp-jade); font-size: 12px; }
  .nyp-l2-debts, .nyp-l2-archive {
    font-size: 13px; line-height: 1.55; border: 1px solid #80cdbc40;
    background: #58a29009; padding: 0 12px; margin-bottom: 9px; border-radius: 9px;
    min-width: 0; overflow-wrap: anywhere; color: var(--nyp-jade);
  }
  .nyp-l2-debts { color: var(--nyp-gold); border-color: #d6b47148; }
  .nyp-wrap .nyp-l2-archive[hidden] { display: none !important; }
  .nyp-l2-archive details { border-top: 1px solid #91c5b921; }
  .nyp-l2-archive p { margin-bottom: 8px; }
  .nyp-l2-archive summary::after { content: '▾'; margin-inline-start: auto; }
  .nyp-l2-archive[open] > summary::after, .nyp-l2-past[open] > summary::after { content: '▴'; }
  .nyp-l2-debts > summary, .nyp-l2-archive summary {
    display: flex; align-items: center; gap: 7px; min-height: 44px; cursor: pointer;
    flex-wrap: wrap; font-weight: 600; list-style: none;
  }
  .nyp-l2-debts > summary::after { content: '▾'; }
  .nyp-l2-debts[open] > summary::after { content: '▴'; }
  .nyp-l2-debts .nyp-qy-list { padding-bottom: 10px; }
  .nyp-l2-debts > summary:focus-visible { outline: 2px solid var(--nyp-gold); outline-offset: 1px; }

  /* Stage 1C: Authorized L2 Action Status Bar & A–D Shared Template Shells */
  .nyp-l2-actionbar, .nyp-l2-actionbar * { box-sizing: border-box; min-width: 0; max-width: 100%; }
  .nyp-l2-actionbar {
    flex: 0 0 auto;
    max-height: min(40%, 210px);
    overflow-y: auto;
    overflow-x: hidden;
    overscroll-behavior: contain;
    touch-action: pan-y;
    scrollbar-width: thin;
    scrollbar-color: var(--nyp-accent, #d6b471) transparent;
    margin: 0 0 8px; padding: 8px 10px; border-radius: 9px;
    border: 1px solid var(--nyp-border, rgba(198, 174, 126, .38));
    background: rgba(var(--nyp-head-scrim-rgb, 14, 28, 26), .86);
    color: var(--nyp-ivory, #EEF2EC);
    font-size: 13px; line-height: 1.5;
  }
  .nyp-wrap.is-mobile-mode .nyp-l2-actionbar,
  .nyp-wrap.is-mobile-mode .nyp-l2-tpl { backdrop-filter: none; -webkit-backdrop-filter: none; }
  .nyp-l2-actionbar-head {
    display: flex; align-items: center; justify-content: space-between; gap: 6px;
    margin-bottom: 6px; font-size: 12px; font-weight: 600; color: var(--nyp-gold, #e6cb94);
  }
  .nyp-l2-actionbar-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
  .nyp-l2-action-row {
    display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 8px;
    padding: 6px 8px; border-radius: 7px; border: 1px solid var(--nyp-border, rgba(198, 174, 126, .3));
    background: var(--nyp-card, rgba(var(--nyp-head-scrim-rgb, 14, 28, 26), .62));
  }
  .nyp-l2-action-row.is-status-needs_review { border-color: rgba(217, 108, 92, .72); }
  .nyp-l2-action-meta { flex: 1 1 150px; display: grid; gap: 2px; }
  .nyp-l2-action-top { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 12px; }
  .nyp-l2-action-badge {
    padding: 1px 6px; border-radius: 99px; font-size: 12px; font-weight: 600;
    border: 1px solid rgba(127, 209, 199, .45); color: var(--nyp-jade, #7fd1c7);
  }
  .nyp-l2-action-row.is-status-needs_review .nyp-l2-action-badge {
    border-color: rgba(217, 108, 92, .75); color: #f0a193;
  }
  .nyp-l2-action-widget { color: var(--nyp-gold, #e6cb94); font-size: 12px; }
  .nyp-l2-action-summary { font-size: 13px; overflow-wrap: anywhere; }
  .nyp-l2-action-detail { font-size: 12px; color: var(--nyp-jade, #7fd1c7); overflow-wrap: anywhere; }
  .nyp-l2-action-ops { display: flex; flex-wrap: wrap; gap: 6px; flex: none; }
  .nyp-l2-action-btn {
    min-height: 44px; min-width: 44px; padding: 0 12px; border-radius: 7px; cursor: pointer;
    font-family: inherit; font-weight: 600; font-size: 12px; line-height: 1.2;
    color: var(--nyp-gold, #e6cb94);
    background: rgba(214, 180, 113, .1); border: 1px solid var(--nyp-border, rgba(214, 180, 113, .45));
  }
  .nyp-l2-action-btn.is-primary { color: var(--nyp-jade, #7fd1c7); border-color: rgba(127, 209, 199, .6); }
  .nyp-l2-action-btn.is-warn { color: #f4b2a6; border-color: rgba(217, 108, 92, .75); }
  .nyp-l2-action-btn:disabled { opacity: .55; cursor: default; }
  .nyp-l2-action-btn:focus-visible { outline: 2px solid var(--nyp-gold, #e6cb94); outline-offset: 1px; }
  .nyp-l2-review-box {
    flex: 1 0 100%; margin-top: 6px; padding: 6px 8px; border-radius: 6px;
    border: 1px solid rgba(217, 108, 92, .5);
    background: rgba(var(--nyp-head-scrim-rgb, 14, 28, 26), .92);
    display: grid; gap: 6px; font-size: 12px;
  }
  .nyp-l2-review-box[hidden] { display: none; }
  .nyp-l2-review-note { color: #f4b2a6; overflow-wrap: anywhere; }
  .nyp-l2-review-choices { display: flex; flex-wrap: wrap; gap: 6px; }

  .nyp-l2-tpl, .nyp-l2-tpl * { box-sizing: border-box; min-width: 0; max-width: 100%; }
  .nyp-l2-tpl {
    display: grid; grid-template-rows: auto minmax(0, 1fr) auto;
    height: 100%; min-height: 0; border-radius: 10px;
    border: 1px solid var(--nyp-border, rgba(198, 174, 126, .38));
    background: linear-gradient(168deg, var(--nyp-bg1, #12211e) 0%, var(--nyp-bg2, #192c28) 100%);
    color: var(--nyp-ivory, #EEF2EC);
  }
  .nyp-l2-tpl.is-tpl-d { border-color: rgba(204, 128, 138, .55); }
  .nyp-l2-tpl-head {
    display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px;
    padding: 8px 10px; border-bottom: 1px solid rgba(230, 203, 148, .22);
    font-size: 13px; line-height: 1.4;
  }
  .nyp-l2-tpl-tag {
    font-size: 12px; padding: 1px 6px; border-radius: 99px;
    color: var(--nyp-jade, #7fd1c7); border: 1px solid rgba(127, 209, 199, .45);
  }
  .nyp-l2-tpl.is-tpl-d .nyp-l2-tpl-tag { color: #e8b0b8; border-color: rgba(204, 128, 138, .55); }
  .nyp-l2-tpl-title { font-size: 14px; color: var(--nyp-gold, #e6cb94); overflow-wrap: anywhere; }
  .nyp-l2-tpl-meta { margin-inline-start: auto; font-size: 12px; color: var(--nyp-jade, #7fd1c7); }
  .nyp-l2-tpl-body {
    min-height: 0; min-width: 0; overflow-y: auto; overflow-x: hidden;
    padding: 10px; font-size: 14px; line-height: 1.55;
    overscroll-behavior: contain; scrollbar-width: thin;
    scrollbar-color: var(--nyp-accent, #d6b471) transparent;
  }
  .nyp-l2-tpl-foot {
    display: flex; flex-wrap: wrap; align-items: center; gap: 8px;
    padding: 8px 10px; border-top: 1px solid rgba(230, 203, 148, .22);
    padding-bottom: max(8px, env(safe-area-inset-bottom, 0px));
    font-size: 12px;
  }
`;
