/**
 * node scripts/sync-fortune-routes.mjs [--check] [--from /path/to/daoyuan-v2/data]
 * Only the generated ES module ships. The tabular source and independent test
 * vectors are kept here so normal builds do not require the player card or ZIP.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { CANONICAL_749_FORTUNES as catalog } from '../modules/canonicalFortuneCatalog.js';

const args = process.argv.slice(2);
const check = args.includes('--check');
const from = args.includes('--from') ? resolve(args[args.indexOf('--from') + 1]) : '';
const sha = text => createHash('sha256').update(text).digest('hex');
const path = name => new URL(name, import.meta.url);
const fields = ['id', 'group', 'role', 'pairedId', 'blueprintScope', 'activationScope',
  'proposedLane', 'lane', 'feature', 'duelTag', 'sourceLine', 'catalogEffectSha256', 'cardEffectSha256', 'cardText'];
const roleNames = ['main','add','modify','limit','regular'];
function tsv(text) {
  const [header, ...rows] = text.trimEnd().split(/\r?\n/).map(line => line.split('\t'));
  return rows.map(row => {
    assert.equal(row.length, header.length, row[0]);
    return Object.fromEntries(header.map((k,i) => [k,row[i]]));
  });
}
const files = new Map();
function source(name, proposed) {
  const filename = path('data/' + name);
  if (proposed == null) return readFileSync(filename, 'utf8');
  files.set(filename, proposed);
  return proposed;
}
function readPlan() {
  const read = name => readFileSync(resolve(from,name), 'utf8');
  const json = name => JSON.parse(read(name + '.json'));
  const groups = read('widgets.tsv').trimEnd() + '\n';
  const byId = rows => {
    const result = new Map(rows.map(row => [row.id, row]));
    assert.equal(result.size, rows.length);
    return result;
  };
  const bindings = byId(json('bindings'));
  const diff = byId(json('differences'));
  const routes = byId(json('routes').rows);
  const cases = json('cases');
  const vectors = byId(cases.rows);
  const widgets = new Map(tsv(groups).map(g => [g.group, g.id || null]));
  for (const map of [routes, bindings, vectors]) assert.equal(map.size, catalog.length);
  const fixtures = [];
  const lines = catalog.map((c,i) => {
    const r = routes.get(c.id);
    const b = bindings.get(c.id);
    const v = vectors.get(c.id);
    assert.equal(b.caseId, 'R-' + String(i).padStart(3,'0'));
    assert.equal(v.caseId, b.caseId);
    assert.equal(b.ruleKey, r.group + '/' + c.id);
    assert.equal(r.widgetId, widgets.get(r.group));
    for (const key of ['name','poolId','isTrue','genderScope','isHeavyEro']) assert.equal(c[key], r[key], c.id);
    assert.equal(r.scopeDiff, r.genderScope !== r.blueprintScope);
    assert.equal(r.descriptionDiff, r.catalogEffectSha256 !== r.cardEffectSha256);
    assert.equal(diff.has(c.id), r.scopeDiff || r.descriptionDiff);
    const row = { ...r, ...b, duelTag: +r.duelTag, cardText: JSON.stringify(diff.get(c.id)?.cardText || '') };
    const s = v.setup, e = v.expected;
    fixtures.push([c.id, s.group, s.side, s.hero, s.held.filter(id => id !== c.id),
      e.placement, e.panel, e.mayCover, e.alone || '', e.withoutPermission || '', e.whenSuppressed || '']);
    return fields.map(k => row[k] ?? '').join('\t');
  });
  files.set(path('../tests/fixtures/fortune-cases.json'), '[\n' + fixtures.map(v => '  ' + JSON.stringify(v)).join(',\n') + '\n]\n');
  return { groups, routes: [fields.join('\t'), ...lines].join('\n') + '\n' };
}
const input = from ? readPlan() : {};
const groups = tsv(source('widgets.tsv', input.groups));
const rows = tsv(source('fortune-routes.tsv', input.routes));
const byId = new Map(rows.map(r => [r.id, r]));
assert.equal(rows.length, 749);
assert.equal(byId.size, catalog.length);
assert.equal(new Set(groups.map(g => g.group)).size, 21);
// A changed card, source line or activation decision must be reviewed, even
// when the roster is still exactly 749 rows. Never regenerate approvals.
const reviews = tsv(source('fortune-decisions.tsv'));
const reviewed = new Map(reviews.map(d => [d.id, d]));
assert.equal(reviews.length, 74);
assert.equal(reviewed.size, reviews.length);
assert.equal(reviews.filter(d => d.field === 'effect').length, 49);
const pools = new Map();
const lines = catalog.map(c => {
  const r = byId.get(c.id);
  assert(r, c.id);
  assert.deepEqual(Object.keys(r), fields);
  assert.equal(sha(c.desc), r.catalogEffectSha256, c.id);
  const alt = JSON.parse(r.cardText);
  assert.equal(sha(alt || c.desc), r.cardEffectSha256, c.id);
  const review = reviewed.get(c.id);
  const differs = c.genderScope !== r.blueprintScope;
  assert.ok(!(alt && differs), 'Recheck both fields: ' + c.id);
  assert.equal(!!review, Boolean(alt || differs), c.id);
  if (review) {
    const fingerprint = sha([c.id, r.group, r.role, r.sourceLine, r.blueprintScope,
      c.genderScope, r.activationScope, r.catalogEffectSha256, r.cardEffectSha256].join('|'));
    assert.equal(review.fingerprint, fingerprint, 'Recheck decision: ' + c.id);
    assert.equal(review.field, alt ? 'effect' : 'activationScope', c.id);
    assert.ok(review.adoption && review.reason && review.guard, c.id);
  }
  assert.equal(r.lane, r.proposedLane === 'review' ? 'restricted' : r.proposedLane, c.id);
  assert.equal(r.lane === 'story-only', r.group === 'REG-E');
  assert.ok(r.lane !== 'vault' || r.group === 'L2-16');
  assert.ok(['public','restricted','vault','story-only'].includes(r.lane));
  assert.ok(['all','male','female','legacy03','legacy04'].includes(r.activationScope));
  assert.ok(groups.some(g => g.group === r.group) && roleNames.includes(r.role) && r.feature, c.id);
  assert.ok(['1','0'].includes(r.duelTag));
  if (r.pairedId) {
    const pair = byId.get(r.pairedId);
    assert.equal(pair.pairedId, r.id);
    assert.equal(pair.group, r.group);
    assert.notEqual(c.isTrue, catalog.find(entry => entry.id === pair.id)?.isTrue);
  }
  const poolIndex = pools.get(c.poolId) || 0;
  pools.set(c.poolId, poolIndex + 1);
  return [r.id, r.group, r.role, r.pairedId || null, r.blueprintScope, r.activationScope,
    r.proposedLane, r.feature, +r.duelTag, +r.sourceLine, poolIndex, ...(alt ? [alt] : [])];
});
assert.equal(rows.filter(r => r.pairedId).length, 124);
assert.equal(rows.filter(r => r.duelTag === '1').length, 28);
for (const g of groups) {
  for (const role of roleNames) {
    assert.equal(rows.filter(r => r.group === g.group && r.role === role).length, +g[role], g.group + '/' + role);
  }
}
function array(name, values) {
  return 'export const ' + name + ' = Object.freeze([\n' +
    values.map(row => '  Object.freeze(' + JSON.stringify(row) + '),').join('\n') + '\n]);\n';
}
files.set(path('../modules/fortuneRouteData.js'), [
  '// Generated by scripts/sync-fortune-routes.mjs from scripts/data. Do not edit directly.',
  '// group, label, widgetId, side',
  array('GROUPS', groups.map(g => [g.group, g.name, g.id || null, g.side])),
  '// id, group, role, pairedId, blueprintScope, activationScope, proposedLane, feature, duelTag, sourceLine, poolIndex, v5.6 alternative',
  array('ROWS', lines),
  '// Reviewed rule constraints only. Evidence and both source hashes stay in scripts/data.',
  array('RULE_NOTES', reviews.map(r => [r.id, r.guard])),
].join('\n'));
for (const [file, expected] of files) {
  if (check) assert.ok(readFileSync(file,'utf8') === expected, 'Out of date: ' + file.pathname);
  else writeFileSync(file,expected);
}
console.log((check ? 'Checked' : 'Generated') + ' ' + rows.length + ' routes, ' + groups.length + ' groups, ' + files.size + ' files.');
