import { explainFortuneRule, groupRoutes } from './fortuneRoutes.js';
import { ruleForFortune } from './fortuneRules.js';
import { allowsRoute } from './l2Access.js';

const category = { 'REG-A': '道体', 'REG-B': '神通', 'REG-C': '身世', 'REG-D': '劫数' };
const roleLabel = { main: '主运', add: '增益', modify: '修正', limit: '限制' };
const node = (doc, tag, cls, text) => {
  const el = doc.createElement(tag);
  if (cls) el.className = cls;
  if (text) el.textContent = text;
  return el;
};

function routeNote(record, view) {
  const r = record.route;
  if (!r || record.suppressed) return explainFortuneRule(record);
  const rule = ruleForFortune(r.id);
  if (r.role === 'regular') return [r.label, record.custom ? explainFortuneRule(record) : rule.constraint].filter(Boolean).join(' · ');
  const main = groupRoutes(r.group).filter(item => item.role === 'main' && allowsRoute(item, view.context)
    && (r.group !== 'L2-16' || r.lane === item.lane));
  const required = main.filter(key => !(key.index === 332 && view.context.hero !== 'male'));
  const missing = required.filter(key => !view.records.some(e => e.route === key && !e.suppressed));
  const needsMain = r.group === 'L2-03' ? missing.length > 0 : missing.length === required.length;
  const parts = [r.label, rule.behavior];
  if (rule.featureLabel !== r.name) parts.push(rule.featureLabel);
  if (record.custom) parts.push(explainFortuneRule(record));
  else if (rule.constraint) parts.push(rule.constraint);
  if (needsMain && required.length) {
    const names = missing.slice(0, 3).map(x => x.name).join(r.group === 'L2-03' ? '、' : '或');
    parts.push(r.group === 'L2-03' ? '还需持有' + names : '需主气运「' + names + (missing.length > 3 ? '等' : '') + '」');
  } else if (r.role !== 'main') {
    parts.push(r.side === 'char' ? '在合适的人物详情中核验' : '随对应主气运核验');
  }
  return parts.join(' · ');
}

export function bindFortunePanel(pane, options, signal) {
  const wrap = pane.querySelector('.nyp-user-l2-qiyun-wrap');
  if (!wrap || !options?.snap?.fortuneView || wrap.dataset.routed) return;
  wrap.dataset.routed = '1';
  const doc = wrap.ownerDocument;
  const view = options.snap.fortuneView;
  const byName = new Map(view.records.map(e => [e.name, e]));
  const list = wrap.querySelector(':scope > .nyp-qy-list');
  if (!list) return;
  const debts = [];
  const cards = [...list.querySelectorAll('[data-qy-key]')];
  const duel = new Set();
  for (const card of cards) {
    const record = byName.get(card.dataset.qyKey);
    if (!record) continue;
    const r = record.route;
    const text = r ? category[r.group] || roleLabel[r.role] : record.ambiguous ? '待核' : '';
    if (r) {
      card.dataset.routeId = r.id;
      card.dataset.fortuneGroup = r.group;
      if (r.duelTag) duel.add(card);
      if (r.group === 'REG-D') debts.push(card);
    }
    const head = card.querySelector('.nyp-qy-sum-left');
    if (text) head.prepend(node(doc, 'span', 'nyp-l2-kind', text));
    if (r?.duelTag) head.querySelector('.nyp-qy-chips')?.prepend(node(doc, 'span', 'nyp-l2-duel', '斗法'));
    const drawer = card.querySelector('.nyp-qy-drawer');
    const note = routeNote(record, view);
    if (drawer && note) drawer.prepend(node(doc, 'p', 'nyp-l2-rule', note));
    // The legacy formatter truncates to three clauses. Always retain the
    // complete saved wording for modified and incomplete rules.
    if (drawer && record.effect && (record.custom || !r || r.guard || r.role !== 'main')) {
      const prose = node(doc, 'p', 'nyp-l2-original', record.effect);
      drawer.replaceChildren(node(doc, 'p', 'nyp-l2-rule', note), prose);
    }
  }

  // Keep both texts readable when a save contains both grades, while
  // combat, bonuses, prompts and counters only see the active grade.
  let archive;
  if (view.shadowed.length) {
    archive = node(doc, 'details', 'nyp-l2-archive');
    archive.append(node(doc, 'summary', '', '普通版留档 · ' + view.shadowed.length + ' 项'));
    archive.append(node(doc, 'p', 'nyp-l2-rule', '以下原卡已由进阶版生效，不叠加计算。'));
    for (const e of view.shadowed) {
      const archived = node(doc, 'details', 'nyp-l2-past');
      archived.dataset.routeId = e.route.id;
      archived.dataset.fortuneGroup = e.route.group;
      const heading = node(doc, 'summary', '', e.name);
      if (e.route.duelTag) heading.append(node(doc, 'span', 'nyp-l2-duel', '斗法'));
      archived.append(heading, node(doc, 'p', 'nyp-l2-original', e.effect || '原卡无效果说明'));
      archive.append(archived);
    }
    list.after(archive);
    wrap.querySelector('[data-qy-act="collapse-all"]')?.addEventListener('click', () => {
      archive.open = false;
    }, { signal });
  }
  const restricted = wrap.querySelector('[data-subfold="restricted"]');
  const off = [...(restricted?.querySelectorAll('.nyp-qy-card-off') || [])];
  const inactiveDebts = [];
  for (const item of off) {
    const record = byName.get(item.querySelector('.nyp-qy-name-off')?.textContent.replace(/^◇\s*/, ''));
    if (record?.route?.group === 'REG-D') {
      item.dataset.routeId = record.route.id;
      inactiveDebts.push(item);
    }
  }
  let fold;
  if (debts.length || inactiveDebts.length) {
    fold = node(doc, 'details', 'nyp-l2-debts');
    const inside = node(doc, 'div', 'nyp-qy-list');
    inside.append(...debts, ...inactiveDebts);
    fold.append(node(doc, 'summary', '', '劫数因果 · 生效 ' + debts.length + ' · 受限 ' + inactiveDebts.length), inside);
    list.after(fold);
    if (inactiveDebts.length) {
      const left = off.length - inactiveDebts.length;
      if (!left) restricted.remove();
      else restricted.querySelector('summary span').textContent = '▸ 受限 / 压制中气运（' + left + ' 项）';
    }
    wrap.querySelector('[data-qy-act="collapse-all"]')?.addEventListener('click', () => {
      fold.open = debts.some(card => card.open && !card.classList.contains('is-filtered-out'));
    }, { signal });
  }
  const filters = wrap.querySelector('.nyp-qy-filter-group');
  let combat;
  if (duel.size) {
    combat = node(doc, 'button', 'nyp-qy-filter-btn nyp-l2-combat', '斗法 ' + duel.size);
    combat.type = 'button';
    combat.setAttribute('aria-pressed', 'false');
    filters.append(combat);
    combat.addEventListener('click', () => {
      const on = combat.getAttribute('aria-pressed') === 'false';
      filters.querySelector('[data-qy-filter="all"]').click();
      if (!on) return;
      if (archive) archive.hidden = true;
      for (const card of cards) card.classList.toggle('is-filtered-out', !duel.has(card));
      filters.querySelector('[data-qy-filter="all"]').classList.remove('is-active');
      combat.classList.add('is-active');
      combat.setAttribute('aria-pressed','true');
      if (fold) {
        fold.hidden = !debts.some(card => duel.has(card));
        fold.open = !fold.hidden;
        for (const item of inactiveDebts) item.hidden = true;
      }
    }, { signal });
  }
  for (const button of filters.querySelectorAll('[data-qy-filter]')) {
    button.addEventListener('click', () => {
      if (archive) archive.hidden = button.dataset.qyFilter !== 'all';
      combat?.classList.remove('is-active');
      combat?.setAttribute('aria-pressed','false');
      if (fold) {
        fold.hidden = button.dataset.qyFilter !== 'all' && debts.every(card => card.classList.contains('is-filtered-out'));
        for (const item of inactiveDebts) item.hidden = button.dataset.qyFilter !== 'all';
      }
    }, { signal });
  }
}
