// One test for each fault found by trying the app on real situations, so none comes back.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DESK_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'desk-review2-'));
const { analyze } = await import('../server/analyze.js');
const { makeItem } = await import('../server/item.js');
const W = await import('../server/wording.js');

const art = (title, summary = '') => makeItem({ id: 'x', name: 'x' }, { kind: 'article', title, summary, url: `https://www.reuters.com/${encodeURIComponent(title)}`, outletName: 'Reuters', time: new Date().toISOString(), timeKind: 'published' });
const status = (title) => analyze([art(title)], '').stories[0].status;

test('a headline that only contains "not" or "fake" is not read as a denial', () => {
  for (const t of ['Trump declines to rule out sending troops into Cuba', 'Trump has not ruled out sending US ground troops to Cuba', 'Cuba has not denied the blackout is nationwide', 'Pentagon did not rule out new strikes on Havana', 'Officials have not confirmed the death toll in Havana strike', 'Cuba says US did not warn civilians before strike that killed 20', 'Embassy staff did not evacuate as strikes hit Havana', 'Rubio no descarta enviar tropas a Cuba', 'Fake doctor arrested in Havana', 'US strike destroyed fake missile decoys in Cuba', 'Strike on Havana leaves no evidence of military target, residents say', 'Cuba did not fire first, Pentagon admits', 'Cash-Strapped Cuba Has Not Held a Military Parade in a Decade']) assert.notEqual(status(t), 'denial', t);
});
test('a real denial is still marked', () => {
  for (const t of ['Pentagon says US did not strike Cuba', 'Cuba denies shooting down drone', 'White House rules out invasion', 'No evidence of Chinese troops in Cuba, Pentagon says', 'Cuba niega ataque a buque', 'Rubio descarta enviar tropas a Cuba', 'The explosion never happened, officials say', 'Reports of Havana evacuation are false']) assert.equal(status(t), 'denial', t);
});
test('sharing a name and a verb is not the same as reporting the claim', () => {
  const q = 'Díaz-Canel arrested';
  assert.equal(analyze([art('Cuban opposition figures arrested as President Miguel Diaz-Canel urges resistance')], q).stories[0].whole, false);
  assert.equal(analyze([art('Cuban President Diaz-Canel arrested, state TV says')], q).stories[0].whole, true);
});
test('a question is searched by what it is about', () => {
  assert.equal(W.plainQuestion('Is the Cuban power grid down right now?'), 'Cuban power grid');
  assert.equal(W.plainQuestion('Is there an earthquake or hurricane near Havana?'), 'earthquake OR hurricane Havana');
  assert.equal(W.plainQuestion('¿Hay apagón en Cuba hoy?'), 'apagón Cuba');
  assert.deepEqual(W.intentOf('Is the Cuban power grid down right now?'), ['outage']);
  const a = analyze([art('Apagón deja sin luz a Cuba')], '¿Hay apagón en Cuba hoy?'); assert.deepEqual(a.absent, []); assert.equal(a.stories[0].offTopic, false);
});
test('a pasted paragraph is cut to names and telling words', () => {
  const got = W.keyTerms('HAVANA, Jan 1 (Reuters) - The MV Grace, a Panama-flagged tanker, was seized in the Dominican Republic on Saturday with 70,200 gallons of diesel bound for Cuba, officials said.');
  assert.ok(got.split(' ').length <= 8, got); for (const w of ['MV Grace', 'Dominican Republic', 'Cuba']) assert.ok(got.includes(w), got); assert.ok(!/Saturday|officials|Reuters/.test(got), got);
  assert.ok(!W.keyTerms('Dominican Republic seizes 70,200 gallons of diesel bound for Cuba - The Hill').includes('Hill'));
});
test('dates typed into a question are read', () => {
  const now = Date.parse('2027-01-01T20:00:00Z'); const read = (t) => { const d = W.datesIn(t, now); return d && [new Date(d.from).toISOString().slice(0, 10), d.rest]; };
  assert.deepEqual(read('Cuba blackout 20-24 December 2026'), ['2026-12-20', 'Cuba blackout']);
  assert.deepEqual(read('Cuba news Dec 30'), ['2026-12-30', 'Cuba news']);
  assert.deepEqual(read('apagón el 31 de diciembre'), ['2026-12-31', 'apagón']);
  assert.equal(read('F-16 may deploy in may'), null); assert.equal(read('Marco Rubio'), null);
});
test('a short name is looked up on sanctions lists, an event is not', () => {
  for (const t of ['GAESA', 'Alejandro Castro Espín', 'Banco Financiero Internacional', 'rosneft', 'Marco Rubio']) assert.equal(W.looksLikeName(t), true, t);
  for (const t of ['Díaz-Canel arrested', 'Cuba power grid blackout', 'Is it true']) assert.equal(W.looksLikeName(t), false, t);
});

const { outletFor } = await import('../server/outlets.js');
const { detect } = await import('../server/entity.js');
test('an address that borrows a known name is not rated as that outlet or as a US agency', () => {
  for (const [d, real] of [['reuters.com.co', 'reuters.com'], ['bbc-news.co', 'bbc.com'], ['cibercuba.news', 'cibercuba.com'], ['granma-cu.info', 'granma.cu'], ['ofac-treasury.gov.co', 'ofac.treasury.gov'], ['usembassy.gov.co', 'usembassy.gov'], ['reutters.com', 'reuters.com']]) { const o = outletFor(d); assert.equal(o.imitates, real, d); assert.equal(o.tier, 'unrated', d); }
  for (const d of ['reuters.com', 'www.bbc.co.uk', 'cu.usembassy.gov', 'metro.net', 'time.org', 'blog.example.org', 'google.com']) assert.equal(outletFor(d).imitates, undefined, d);
  assert.match(outletFor('dian.gov.co').note, /Colombia, not of the United States/);
});
test('coordinates are read with letters, degrees and signs alike', () => {
  for (const t of ['23.1452, -82.3385', '23.1452, 82.3385 W', '23.1452,82.3385W', '23.1452 N, 82.3385 W', 'N 23.1452 W 82.3385']) assert.deepEqual(detect(t).ids, { lat: 23.1452, lon: -82.3385 }, t);
  assert.deepEqual(detect('23°08\'43"N 82°20\'19"W').ids, { lat: 23.145278, lon: -82.338611 });
  for (const t of ['12 34', '1:22-cv-00394', '2026-12-30']) assert.notEqual(detect(t).type, 'place', t);
});
test('a web address pasted without https is still a web page', () => {
  assert.equal(detect('www.granma-cu.info/apagon').type, 'url'); assert.equal(detect('granma.cu/').type, 'domain'); assert.equal(detect('and/or').type, 'topic');
});

const { foldLeads } = await import('../server/headlines.js');
test('one event takes one place on the board, and unrelated ones keep theirs', () => {
  const s = (id, headline) => ({ id, headline, related: { stories: [] }, items: [id] });
  const folded = foldLeads([s('a', 'Raúl Castro se pronuncia tras el bombardeo'), s('b', 'Raúl Castro expresses confidence that Cubans can overcome'), s('c', 'Trump, Eisenkot speak ahead of New Year’s Day meeting on Iran'), s('d', 'Trump says he expects Castros to leave Cuba at New Year’s Eve bash')], ['Cuba']);
  assert.deepEqual(folded.map((x) => [x.id, x.similar.map((y) => y.id)]), [['a', ['b']], ['c', []], ['d', []]]);
});

const E = await import('../server/engine.js');
const Watch = await import('../server/watch.js');
const News = await import('../server/connectors/news.js');
const Gov = await import('../server/connectors/gov.js');
const Store = await import('../server/store.js');
const hoursAgo = (h) => new Date(Date.now() - h * 3600e3).toISOString();

test('old reports are left out and counted, so nothing recent never reads as nothing', () => {
  const old = makeItem({ id: 'x', name: 'x' }, { kind: 'article', title: 'Old blackout in Cuba', url: 'https://www.reuters.com/old', time: hoursAgo(24 * 40) });
  const record = makeItem({ id: 'x', name: 'x' }, { kind: 'record', title: 'A court case', url: 'https://example.org/case', time: '2019-01-01' });
  const out = E.withinSpan({ state: 'ok', items: [old, record], note: null }, 72);
  assert.equal(out.older, 1); assert.deepEqual(out.items, [record]); assert.match(out.note, /1 older result was left out/);
  assert.equal(E.withinSpan({ state: 'ok', items: [old], note: null }, 72).state, 'empty'); assert.equal(E.withinSpan({ state: 'failed', items: [], note: null }, 72).state, 'failed');
});
test('a date in the question widens the look-back unless one was chosen', () => {
  const now = Date.parse('2027-01-01T12:00:00Z'); const ask = (chosen) => E.wordQuery({ text: 'Cuba blackout since December 15', type: 'topic', spanHours: chosen || 72 }, chosen, now);
  assert.equal(ask(0).text, 'Cuba blackout'); assert.ok(ask(0).spanHours >= 17 * 24); assert.equal(ask(24).spanHours, 24); assert.equal(ask(24).datesBeyond, true);
});
test('a watch tells only what is new and on the subject', () => {
  const it = (id, kind, title, extra = {}) => ({ id, kind, title, summary: '', facts: [], source: { id: 'usgs' }, ...extra });
  const items = [it('m', 'match', 'GAESA'), it('q', 'alert', 'M 4.6, 40 km SSW of Pilón, Cuba'), it('o', 'record', 'Unrelated court case', { source: { id: 'courtlistener' } }), it('a', 'article', 'Off the subject')];
  const pick = (query) => Watch.worthTelling(items, [], query).map((i) => i.id);
  assert.deepEqual(pick({ type: 'topic', text: 'GAESA hotels', intent: [] }), ['m']);
  assert.deepEqual(pick({ type: 'topic', text: 'earthquake Cuba', intent: ['quake'] }), ['m', 'q']);
  assert.equal(Watch.isBacklog({ kind: 'article', time: hoursAgo(50) }, hoursAgo(1)), true); assert.equal(Watch.isBacklog({ kind: 'article', time: hoursAgo(3) }, hoursAgo(1)), false);
  assert.equal(Watch.isBacklog({ kind: 'match', time: '2020-01-01' }, hoursAgo(1)), false);
});
test('author and topic pages are not stories', () => {
  for (const t of ['MEGAN JANETSKY', 'Cuba']) assert.equal(News.isIndexPage(t), true, t);
  for (const t of ['Cuba blackout', 'US STRIKES CUBA DRONE SITE TODAY', '古巴全国大停电']) assert.equal(News.isIndexPage(t), false, t);
});
test('a court result shows the passage that matched, not the letterhead', () => {
  const [i] = Gov.parseDockets({ results: [{ docket_id: 1, caseName: 'A v. B', recap_documents: [{ entry_date_filed: '2026-12-01', description: 'Motion', snippet: 'the <mark>Grace</mark> was seized' }] }] }, { id: 'courtlistener', name: 'CourtListener' }, {});
  assert.equal(i.summary, 'Matching passage: “…the Grace was seized…”');
});
test('an exported case says what stood behind each report and that a Google link is not the publisher’s', () => {
  const c = Store.createCase({ title: 'Export check' });
  const item = makeItem({ id: 'google-news', name: 'Google News' }, { kind: 'article', title: 'Tanker seized', url: 'https://news.google.com/rss/articles/abc', outletName: 'Reuters', time: hoursAgo(2) });
  Store.addEvidence(c.id, { item: { ...item, support: { label: 'Partly corroborated', results: 4, newsrooms: ['Reuters', 'AP'], publisherUrl: 'https://www.reuters.com/world/tanker' } } });
  const md = Store.exportMarkdown(c.id);
  assert.match(md, /Google News redirect/); assert.match(md, /Publisher link .*reuters\.com\/world\/tanker/); assert.match(md, /Partly corroborated; 4 results; newsroom origins: Reuters, AP/); assert.match(md, /web\.archive\.org\/web\/\*\/https:\/\/www\.reuters\.com/);
});

test('a blackout report answers a question about the power grid', () => {
  assert.equal(E.wordQuery({ text: 'Is the Cuban power grid down right now?', type: 'topic', spanHours: 72 }, 0).text, 'Cuban blackout');
  const s = analyze([art('Cuba suffers island-wide blackout')], 'Cuban power grid').stories[0]; assert.equal(s.offTopic, false); assert.equal(s.whole, true);
});
test('a pasted dateline is not read as the date to search from', () => {
  const q = E.wordQuery({ text: 'HAVANA, Jan 1 (Reuters) - The MV Grace, a Panama-flagged tanker, was seized in the Dominican Republic with diesel bound for Cuba', type: 'topic', spanHours: 72 }, 0);
  assert.equal(q.datesRead, undefined); assert.ok(q.text.includes('MV Grace') && !q.text.includes('Panama-flagged'), q.text);
});

test('another country’s real government site is not called a lookalike', () => {
  for (const d of ['treasury.gov.au', 'treasury.gov.za', 'minrex.gob.cu', 'presidencia.gob.mx']) assert.equal(outletFor(d).imitates, undefined, d);
});

test('“who is” asks about a name, and “power” in an outage question means a blackout', () => {
  const ask = (text) => E.wordQuery({ text, type: 'topic', spanHours: 72 }, 0);
  assert.equal(ask('Who is Alejandro Castro Espín?').nameCheck, true); assert.equal(ask('Did Cuba shoot down a US drone?').nameCheck, false);
  assert.equal(ask('Is there power in Havana?').text, 'blackout Havana'); assert.equal(ask('Did the power plant in Matanzas explode?').text.includes('power plant'), true);
});
