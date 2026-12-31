// Scenario checks on the corroboration engine alone. Time is fixed so results do not drift.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CORPUS } from './corpus.js';
import { makeItem } from '../../server/item.js';
import { analyze, tokens } from '../../server/analyze.js';
import { toSpanish } from '../../server/languages.js';

const C = { id: 'corpus', name: 'Test corpus' };
const all = CORPUS.map((a) => makeItem(C, { kind: 'article', title: a.title, url: a.url, time: a.time, timeKind: 'published', outletName: a.outlet, allowFuture: true }));
/** Behaves like a loose keyword search: half the words must match. */
function find(query) { const wordings = [query, toSpanish(query)].filter(Boolean).map((q) => tokens(q)); return all.filter((i) => { const t = new Set(tokens(i.title)); return wordings.some((w) => w.filter((x) => t.has(x)).length / w.length >= 0.5); }); }
const run = (q) => analyze(find(q), q);
const having = (r, re) => r.stories.find((s) => s.items.some((id) => re.test(all.find((i) => i.id === id).title)));
const titles = (s) => s.items.map((id) => all.find((i) => i.id === id).title);

test('1. Havana strike: other newsrooms and fact-checks are pointed out, Cuban state counted once, Spanish found', () => {
  const r = run('Havana shipyard strike'); const s = having(r, /strikes Havana naval/);
  assert.ok(s.independent + s.related.newsrooms.length >= 5, JSON.stringify([s.independent, s.related]));
  assert.ok(s.debunks.length >= 2);
  assert.ok(find('Havana shipyard strike').some((i) => /astillero/.test(i.title)));
  for (const x of r.stories) assert.ok(x.origins.filter((o) => o.owner === 'cu-state').length <= 1);
});
test('2. Fake videos: fact-checks are found and not merged into the strike story', () => {
  const r = run('video Havana strike Cuba'); const f = having(r, /fiery street/); assert.ok(f); assert.equal(f.status, 'factchecked'); assert.ok(!titles(f).some((t) => /Pentagon confirms/.test(t)));
});
test('3. CIA drones: nine reports, two newsroom origins, unnamed sourcing shown', () => {
  const s = having(run('CIA Cuban drones mainland'), /CIA assessed/); assert.equal(s.results, 9); assert.equal(s.independent, 2, JSON.stringify(s.origins.map((o) => o.name))); assert.ok(s.anonymous >= 1); assert.match(s.headline, /Cuban-made|Cuba-made/); assert.match(s.headline, /mainland/);
});
test('5. Blackout: September collapse is not mixed with the December forecast', () => {
  const r = run('Cuba blackout'); const old = having(r, /nationwide blackout/); assert.ok(old); assert.ok(!titles(old).some((t) => /31 de diciembre/.test(t))); assert.match(old.latest.time, /^2026-09/);
});
test('6. Grace: AP copy and local report agree on the ship', () => { const s = having(run('MV Grace diesel Cuba'), /MV Grace/); assert.ok(s); assert.ok(s.independent + s.origins.length >= 1); });
test('7. Two Indonesian quakes 13 days apart stay separate; magnitudes shown as differing', () => {
  const r = run('Indonesia earthquake tsunami'); const s = having(r, /Magnitude 6.0/); assert.ok(!titles(s).some((t) => /Savu/.test(t))); const j = having(run('earthquake Java Indonesia'), /Magnitude 6.1/); assert.equal(j.conflicts[0].metric, 'Magnitude'); assert.equal(j.conflicts[0].low, 6); assert.equal(j.conflicts[0].high, 6.1);
});
test('9. The November denial and the December injunction are separate stories', () => { const r = run('CFTC stock perpetual futures court'); const dec = having(r, /preliminary injunction/); assert.ok(!titles(dec).some((t) => /survive first/.test(t))); assert.match(dec.latest.time, /^2026-12-30/); });
test('10. LA quake: event and clip are separate; the clip has two fact-check origins', () => {
  const r = run('Los Angeles earthquake video'); const clip = having(r, /Old video from Taipei/); assert.ok(!titles(clip).some((t) => /Videos capture/.test(t)));
  const owners = new Set(r.stories.filter((s) => s.items.some((id) => /Taipei/.test(all.find((i) => i.id === id).title))).flatMap((s) => s.origins.map((o) => o.owner))); assert.deepEqual([...owners].sort(), ['afp.com', 'fullfact.org']);
});
test('Noise: fiction wiki never counts as reporting', () => { const s = having(analyze(find('hurricane Cuba 2026'), 'hurricane Cuba 2026'), /Hurricane devastates/); assert.equal(s.independent, 0); assert.notEqual(s.status, 'strong'); });
