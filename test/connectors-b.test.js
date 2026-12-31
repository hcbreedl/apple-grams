// Sources in gov.js, sanctions.js, companies.js, people.js and market.js. No test touches the network:
// `fetch` is replaced below and answers only from the replies listed here.
//
// Where the samples come from
//  b-ofac-sdn/alt/add.csv    rows 306–26137: real OFAC rows from https://raw.githubusercontent.com/moov-io/watchman/master/test/testdata/ (sdn.csv, alt.csv, add.csv);
//                            social security numbers removed and email addresses replaced. Rows 900001 up: constructed from OFAC's format description.
//  b-ofac-comments.csv       constructed from OFAC's format description
//  b-ofac-cons.csv           rows 9639–9647: real CONS_PRIM rows from the same project. Row 900051: constructed
//  b-csl.json                real rows of https://data.trade.gov/downloadable_consolidated_screening_list/v1/consolidated.json (copy of 18 Oct 2026)
//  b-state-*.csv             real rows of https://github.com/opensanctions/opensanctions/tree/main/datasets/us/cuba_sanctions
//  b-legislators.json        real rows of https://raw.githubusercontent.com/unitedstates/congress-legislators/gh-pages/legislators-current.json, without addresses and phone numbers
//  b-uk.csv, b-un.xml        constructed from the column and element names in the official files
//  Everything written out in this file is constructed from each source's documentation.
import { after, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desk-b-'));
process.env.DESK_DATA_DIR = dir;
for (const k of ['DATA_GOV_KEY', 'COURTLISTENER_TOKEN', 'CONTACT_EMAIL', 'COMPANIES_HOUSE_KEY', 'EIA_KEY', 'FRED_KEY']) delete process.env[k];
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const fx = (n) => fs.readFileSync(new URL(`./fixtures/b-${n}`, import.meta.url), 'utf8');

const { HOST_PACING, parseXML } = await import('../server/fetcher.js');
const { run } = await import('../server/engine.js');
const { TIME_KINDS } = await import('../server/item.js');
const S = await import('../server/connectors/sanctions.js');
const G = await import('../server/connectors/gov.js');
const C = await import('../server/connectors/companies.js');
const P = await import('../server/connectors/people.js');
const M = await import('../server/connectors/market.js');
for (const h of Object.keys(HOST_PACING)) HOST_PACING[h] = 0;
const all = [S, G, C, P, M].flatMap((m) => m.default); const con = Object.fromEntries(all.map((c) => [c.id, { keys: [], ...c }]));

// ---------- stand-in network ----------
let routes = []; let asked = [];
const realFetch = globalThis.fetch; after(() => { globalThis.fetch = realFetch; });
globalThis.fetch = async (url, init = {}) => {
  asked.push({ url: String(url), ...init });
  const hit = routes.find(([m]) => (m instanceof RegExp ? m.test(url) : String(url).includes(m)));
  if (!hit) return new Response('not in this test', { status: 404 });
  const [, body, status = 200, headers = {}] = hit; const value = typeof body === 'function' ? body(String(url), init) : body;
  return new Response(typeof value === 'string' || value instanceof Uint8Array ? value : JSON.stringify(value), { status, headers });
};
// The clock moves two days between tests, so nothing cached by one test is reused by the next.
mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-31T12:00:00Z') });
beforeEach(() => { routes = []; asked = []; mock.timers.tick(2 * 864e5); });
const ask = (type, text, more = {}) => ({ raw: text, text, type, ids: ['person', 'company', 'vessel', 'aircraft'].includes(type) && !more.ids ? { name: text } : {}, spanHours: 72, desk: null, place: null, variants: [{ lang: null, text }], ...more });
const CUBA = { name: 'Cuba', lat: 21.5, lon: -80, bbox: [-85, 19.8, -74, 23.3], country: 'CU' };
const feed = (...items) => `<?xml version="1.0"?><rss version="2.0"><channel><title>x</title>${items.map(([t, d, l, s = '']) => `<item><title>${t}</title><link>${l}</link><guid>${l}</guid><pubDate>${d}</pubDate><description>${s}</description></item>`).join('')}</channel></rss>`;
const fact = (i, k) => (i.facts.find((f) => f[0] === k) || [])[1];
const iso = (days) => new Date(Date.now() + days * 864e5).toISOString().slice(0, 10);

test('every source describes itself fully', () => {
  assert.equal(new Set(all.map((c) => c.id)).size, all.length);
  for (const c of all) {
    for (const k of ['id', 'name', 'group', 'about', 'caveat', 'homepage']) assert.ok(c[k], `${c.id} lacks ${k}`);
    assert.ok(c.hosts.length && c.hosts.every((h) => /^(\*\.)?[a-z0-9.-]+$/.test(h)), c.id);
    assert.ok(c.search || c.panel, c.id); assert.ok(!c.panel || c.panelTitle, c.id);
    assert.ok(!/!/.test(`${c.about}${c.caveat}${c.name}`), c.id);
  }
});

// ---------- the sanctions matcher ----------
const sdn = S.parseOFAC({ main: fx('ofac-sdn.csv'), alt: fx('ofac-alt.csv'), add: fx('ofac-add.csv'), comments: fx('ofac-comments.csv') }, 'OFAC SDN list');
const index = S.buildIndex(sdn); const row = (id) => sdn.find((r) => r.id === id);
const match = (type, text, ids) => S.matchList(index, { ...S.readQuery(ask(type, text, ids ? { ids } : {})), type });

test('OFAC rows are read in full, and private contact details are dropped', () => {
  assert.equal(sdn.length, 12);
  assert.deepEqual(row('15036').ids.map((i) => [i.t, i.v]), [['imo', '9187629'], ['mmsi', '572469210']]);
  assert.deepEqual(row('15036').aliases.map((a) => a.n), ['ABADAN', 'ALPHA', 'SHONA']);
  assert.equal(row('15036').flag, 'Iran'); assert.deepEqual(row('15036').linked, ['NATIONAL IRANIAN TANKER COMPANY']);
  assert.deepEqual(row('2676').programs, ['SDGT', 'SDT']);
  assert.deepEqual(row('2676').ids.map((i) => [i.v, i.country]), [['1084010', 'Egypt'], ['19820215', null]]);
  assert.deepEqual(row('4257').ids.map((i) => i.v), ['265 216']);
  assert.deepEqual(row('26137').ids.map((i) => i.t), ['wallet', 'doc']);
  const joined = row('900006'); // the remarks continue in the comments file
  assert.deepEqual(joined.linked, ['CONSTRUCTED PARENT']); assert.deepEqual(joined.ids.map((i) => [i.t, i.v]), [['imoco', '5123456'], ['doc', '155555555-2-2020'], ['lei', '5493001KJTIIGC8Y1R12'], ['doc', 'AB-998877']]);
  assert.equal(joined.type, 'company'); assert.deepEqual(row('900004').address, []);
  assert.ok(!/example\.com|5355500000|5715550000|Private Street/.test(JSON.stringify(sdn)));
});
test('an IMO number is an identifier match with score 1', () => {
  for (const q of [match('vessel', '9540273', { imo: '9540273', imoOk: true }), match('vessel', 'IMO 9540273'), match('vessel', 'Gloria C IMO 9540273')]) { assert.equal(q.hits[0].record.name, 'GLORIA C'); assert.equal(q.hits[0].score, 1); assert.equal(q.hits[0].by, 'identifier'); assert.equal(q.hits.length, 1); }
  const item = S.hitItem(con.ofac, match('vessel', 'IMO 9540273').hits[0], { listDate: '2026-12-18', fetchedAt: '2026-12-20T00:00:00Z' });
  assert.equal(item.title, 'Identifier match: IMO 9540273 is on the OFAC SDN list as GLORIA C'); assert.equal(item.caution, null); assert.equal(fact(item, 'List date'), '18 Dec 2026'); assert.equal(fact(item, 'Programme'), 'CUBA-EO14404');
});
test('a ship name alone is only a possible match', () => {
  const m = match('vessel', 'Grace'); assert.equal(m.hits[0].record.name, 'GRACE 1'); assert.ok(m.hits[0].score < 1 && m.hits[0].score >= S.NAME_FLOOR);
  const item = S.hitItem(con.ofac, m.hits[0], { listDate: null, fetchedAt: '2026-12-20T00:00:00Z' });
  assert.match(item.title, /^Possible match/); assert.match(item.caution, /IMO number: this one is 9116412/); assert.match(fact(item, 'List date'), /Not stated/); assert.equal(item.severity, null);
  assert.ok(match('vessel', 'GRACE 1').hits[0].score < 1);
});
test('a common name never outranks an exact identifier', () => {
  const m = match('vessel', 'ESPERANZA IMO 9540273'); assert.equal(m.hits[0].record.name, 'GLORIA C'); assert.equal(m.hits.length, 1); assert.equal(m.otherShip, 1);
  assert.ok(match('vessel', 'ESPERANZA').hits[0].score < 0.8);
});
test('accents, word order and small typing errors do not matter', () => {
  const s = (a) => match('person', a).hits.find((h) => h.record.id === '900004')?.score ?? 0;
  assert.ok(s('Raúl Castro') >= 0.9); assert.ok(s('CASTRO RUZ, Raul') >= 0.9); assert.ok(s('raul castro ruz') >= 0.9); assert.equal(s('Raúl Castro Ruz'), s('CASTRO RUZ, Raul'));
  assert.equal(match('person', 'jose angel munoz pena').hits[0].record.id, '900005'); assert.equal(match('person', 'Ayman al-Zawahiri').hits[0].record.id, '2676'); assert.equal(match('person', 'Ayman Zawahri').hits[0].record.id, '2676');
  assert.equal(S.nameScore('Aero-Caribbean', 'AEROCARIBBEAN'), S.nameScore('AEROCARIBBEAN', 'AEROCARIBBEAN')); assert.ok(S.nameScore('José Pérez', 'JOSE PEREZ') < 1);
});
test('unrelated names and lone generic words give nothing', () => {
  for (const n of ['John Smith', 'Donald Trump', 'Maria Garcia', '']) assert.equal(match('person', n).hits.length, 0, n);
  for (const n of ['Apple Inc.', 'Bank of America', 'The Company', 'Bank']) assert.equal(match('company', n).hits.length, 0, n);
  assert.equal(match('vessel', 'Queen Mary 2').hits.length, 0); assert.equal(S.wordLikeness('9540273', '9540274'), 0); assert.equal(S.wordLikeness('raul', 'paul'), 0);
});
test('wallets, passports, tail numbers and LEIs match exactly', () => {
  assert.equal(match('wallet', '', { wallet: '149w62rY42aZBox8fGcmqNsXUzSStKeq8C' }).hits[0].record.id, '26137'); assert.equal(match('wallet', '', { wallet: '149w62ry42azbox8fgcmqnsxuzsstkeq8c' }).hits.length, 0);
  assert.equal(match('person', 'passport 265216').hits[0].record.id, '4257'); assert.equal(match('person', 'T14553558').hits[0].score, 1);
  assert.equal(match('aircraft', 'EPGOM', { reg: 'EPGOM' }).hits[0].record.name, 'EP-GOM'); assert.equal(match('lei', '', { lei: '5493001KJTIIGC8Y1R12' }).hits[0].record.id, '900006');
  const doc = S.hitItem(con.ofac, match('person', 'passport 265216').hits[0], { listDate: '2026-12-18', fetchedAt: '2026-12-20T00:00:00Z' }); assert.match(doc.caution, /Egypt/);
  assert.equal(con.ofac.when({ type: 'aircraft', ids: { callsign: 'CUB450' } }), false); assert.equal(con.ofac.when({ type: 'aircraft', ids: { reg: 'EP-GOM' } }), true);
});
test('questions are cut to their main words before a search', () => {
  assert.equal(S.keywords('Is the U.S. going to blockade Cuba?'), 'blockade Cuba'); assert.equal(S.keywords('what happened today'), 'happened'); assert.equal(S.keywords('José Martí airport'), 'José Martí airport');
  assert.deepEqual(S.readQuery(ask('company', '7-Eleven')), { ids: [{ t: 'doc', v: '7-Eleven' }], name: '7-Eleven' });
  const e = (title) => ({ title, summary: '' }); const f = (text) => S.filterEntries([e('Cuban Assets Control Regulations'), e('Portland weather'), e('Cuba blackout')], ask('topic', text)).map((x) => x.title); assert.deepEqual(f('Cuba'), ['Cuban Assets Control Regulations', 'Cuba blackout']); assert.deepEqual(f('port'), []);
});
test('travel advice finds countries under their other names', () => {
  const entries = ['Cote d Ivoire - Level 2: Exercise Increased Caution', 'Burma (Myanmar) - Level 4: Do Not Travel', 'Equatorial Guinea - Level 2: Exercise Increased Caution', 'Israel, the West Bank and Gaza - Level 3: Reconsider Travel'].map((title) => ({ title })); const find = (name, aka = []) => G.findAdvisory(entries, { name, aka })?.a.place;
  assert.equal(find('Ivory Coast', ["Republic of Côte d'Ivoire"]), 'Cote d Ivoire'); assert.equal(find('Myanmar', ['burma']), 'Burma (Myanmar)'); assert.equal(find('Guinea'), undefined); assert.equal(find('Israel'), 'Israel, the West Bank and Gaza');
});
test('a name of another type is mentioned, not hidden', () => { const m = match('company', 'Gloria C'); assert.equal(m.hits.length, 0); assert.equal(m.otherTypes.get('vessel'), 1); });

const ofacRoutes = (extra = {}) => [['exports/sdn.csv', fx('ofac-sdn.csv'), 200, { 'last-modified': 'Fri, 18 Dec 2026 15:00:00 GMT' }], ['exports/alt.csv', fx('ofac-alt.csv')], ['exports/add.csv', fx('ofac-add.csv')], ['sdn_comments.csv', fx('ofac-comments.csv')], ['CONS_PRIM.CSV', extra.cons ?? fx('ofac-cons.csv'), 200, { 'last-modified': 'Thu, 10 Dec 2026 15:00:00 GMT' }], ['CONS_ALT.CSV', ''], ['CONS_ADD.CSV', ''], ['CONS_COMMENTS.CSV', '']];
test('the OFAC check says which lists it used, survives a bad download, and never clears a name', async () => {
  routes = [['exports/', '<html>Access denied</html>']];
  const blocked = await run(con.ofac, 'search', ask('person', 'Raúl Castro')); assert.equal(blocked.state, 'failed'); assert.match(blocked.error, /not in the expected format/);
  assert.ok(!fs.existsSync(path.join(dir, 'lists', 'ofac-sdn.json')));

  routes = ofacRoutes(); const hit = await run(con.ofac, 'search', ask('person', 'Raúl Castro'));
  assert.equal(hit.state, 'ok'); assert.equal(hit.items[0].kind, 'match'); assert.match(hit.items[0].title, /^Possible match: CASTRO RUZ, Raul/); assert.equal(hit.items[0].caution, 'People share names. Compare the date of birth (03 Jun 1931) and nationality (Cuba).');
  assert.match(hit.note, /OFAC SDN list dated 18 Dec 2026 and the OFAC consolidated list dated 10 Dec 2026/);
  const n = asked.length; const none = await run(con.ofac, 'search', ask('company', 'Apple Inc.')); assert.equal(asked.length, n, 'the saved list is used'); assert.equal(none.state, 'empty');
  assert.match(none.note, /^No match in .* That does not prove the name is clear\. Firms owned 50% or more/);
  assert.match((await run(con.ofac, 'search', ask('person', 'Castro'))).note, /Add a first name/); assert.match((await run(con.ofac, 'search', ask('vessel', 'Grace'))).note, /Search by IMO number/);
  assert.match((await run(con.ofac, 'search', ask('vessel', 'IMO 9540274', { ids: { imo: '9540274', imoOk: false } }))).note, /check digit/);
});
test('an older copy stands in when a list cannot be refreshed, with its date', async () => {
  let bad = false; const def = { id: 'test-list', label: 'the test list', ttl: 0, timeout: 2000, download: async () => { if (bad) throw new Error('nope'); return { records: sdn, listDate: '2026-12-18T00:00:00.000Z' }; } }; const ctx = {};
  assert.equal((await S.loadList(def, ctx)).stale, false); bad = true;
  const again = await S.loadList(def, ctx); assert.equal(again.stale, true); assert.equal(again.records.length, 12);
  const out = await S.searchLists(con.ofac, [def], ask('vessel', 'IMO 9540273'), ctx); assert.equal(out.items[0].stale, true); assert.match(out.note, /could not be refreshed, so a copy saved/);
});
test('a list that suddenly shrinks is rejected', async () => {
  const def = { id: 'shrink', label: 'the test list', ttl: 0, timeout: 2000, download: async () => ({ records: sdn }) }; await S.loadList(def, {});
  mock.timers.tick(700e3);
  def.download = async () => ({ records: sdn.slice(0, 2) }); const r = await S.loadList(def, {}); assert.equal(r.stale, true); assert.equal(r.records.length, 12); assert.match(r.error, /incomplete/);
});
test('malformed and empty sanctions files are errors, not empty lists', () => {
  assert.throws(() => S.parseOFAC({ main: '' }, 'x'), /expected format/); assert.throws(() => S.parseOFAC({ main: '<html><body>Sign in</body></html>' }, 'x'), /expected format/);
  assert.throws(() => S.parseUK('<html>'), /column names/); assert.throws(() => S.parseUN({ html: {} }), /expected format/); assert.throws(() => S.parseCSL({}), /expected format/); assert.throws(() => S.parseStateCuba('404: Not Found', ''), /column names/);
});
test('UK list: banner row, grouped names, first-day-first dates, private details dropped', () => {
  const { records, listDate } = S.parseUK(fx('uk.csv')); assert.equal(records.length, 3); assert.equal(listDate?.slice(0, 10), '2026-12-18');
  const p = records[0]; assert.equal(p.name, 'Iván PETRÓV'); assert.equal(p.listed, '2022-02-24'); assert.deepEqual(p.aliases.map((a) => [a.n, Boolean(a.weak)]), [['Иван Петров', false], ['Ivan PETROFF', true]]);
  assert.equal(records[2].type, 'vessel'); const ix = S.buildIndex(records); const m = (q) => S.matchList(ix, q).hits[0];
  assert.equal(m({ ids: [{ t: 'imo', v: '9502453' }] }).record.name, 'ESPERANZA'); assert.equal(m({ ids: [{ t: 'wallet', v: '149w62rY42aZBox8fGcmqNsXUzSStKeq8C' }] }).record.id, 'TST0002'); assert.equal(m({ name: 'иван петров' }).record.id, 'TST0001');
  assert.ok(!/person@example|\+7 000/.test(JSON.stringify(records)));
  const item = S.hitItem(con['uk-sanctions'], m({ name: 'Ivan Petrov' }), { listDate, fetchedAt: listDate }); assert.ok(!/Private Street/.test(JSON.stringify(item))); assert.equal(item.dateOnly, true); assert.equal(item.timeKind, 'listed');
});
test('UN list: aliases, documents, dates', () => {
  const { records, listDate } = S.parseUN(parseXML(fx('un.xml'))); assert.equal(listDate, '2026-12-18T00:00:04.100Z'); assert.equal(records.length, 2);
  assert.equal(records[0].name, 'CONSTRUCTED PERSON EXAMPLE'); assert.deepEqual(records[0].aliases.map((a) => a.n), ['Muster Beispiel', 'Exemple Personne', 'Beispielmann', 'مثال']); assert.equal(records[0].aliases[2].weak, true);
  assert.deepEqual(records[0].ids.map((i) => i.v), ['A0001112']); assert.equal(records[0].listed, '2016-03-02'); assert.ok(!/Private Street/.test(JSON.stringify(records)));
});
test('US export lists: blank addresses removed, expired and Treasury rows left out', () => {
  const j = JSON.parse(fx('csl.json')); const text = JSON.stringify(j).replace('"addresses":[', `"addresses":[${'{"address":"","city":"","state":"","postal_code":"","country":""},'.repeat(3000)}`);
  const parsed = S.parseCSL(JSON.parse(S.dropBlankAddresses(Buffer.from(text), 1000)), Date.parse('2026-12-31')); const names = parsed.records.map((r) => r.name);
  assert.ok(names.includes('China Aeronautical Radio Electronics Research Institute')); assert.ok(names.includes('CAST Xi’an Spaceflight Engine Factory')); assert.ok(!names.some((n) => /SEMICONDUCTOR SYSTEMS|AEROCARIBBEAN/.test(n))); assert.ok(names.includes('THANE-COAT, INC'));
  const r = parsed.records.find((x) => /^China Aero/.test(x.name)); assert.ok(r.address.length > 0 && r.address.length < 10 && r.address.every((a) => /China|CN/.test(a))); assert.equal(r.country, 'China'); assert.ok(parsed.listDate);
});
test('State Department Cuba lists: hotels and state groups', async () => {
  routes = [['accommodations.csv', fx('state-hotels.csv')], ['restricted_entities.csv', fx('state-entities.csv')]]; const c = con['state-cuba-lists'];
  const h = await run(c, 'search', ask('topic', 'Hotel Moka')); assert.match(h.items[0].title, /Hotel Moka/); assert.match(h.items[0].source.name, /State/); assert.match(h.note, /newest entry in this copy/);
  const g = await run(c, 'search', ask('company', 'GAESA')); assert.match(g.items[0].title, /Grupo de Administración Empresarial/); assert.match(g.items[0].summary, /GAESA/); assert.ok(g.items[0].score < 1);
  assert.match((await run(c, 'search', ask('topic', 'Can I stay at the Hotel Moka next week?'))).items[0].title, /Hotel Moka/); const none = await run(c, 'search', ask('topic', 'Is the Hilton hotel in Miami open?')); assert.equal(none.state, 'empty'); assert.match(none.note, /enter only the name/);
  assert.equal(c.when(ask('topic', 'Trump tariffs news')), false); assert.equal(c.when(ask('topic', 'Hotel Moka')), true);
});
test('OFAC recent actions: filtered by subject; panel shows the newest', async () => {
  routes = [['USTREAS_61', feed(['Cuba-related Designations; Issuance of Cuba General License', 'Fri, 18 Dec 2026 15:00:00 GMT', 'https://content.govdelivery.com/a'], ['Iran-related Designations', 'Sat, 19 Dec 2026 15:00:00 GMT', 'https://content.govdelivery.com/b'])]]; const c = con['ofac-actions'];
  const s = await run(c, 'search', ask('topic', 'Cuba sanctions designations')); assert.equal(s.items.length, 1); assert.equal(s.items[0].timeKind, 'published'); assert.match(s.note, /2 newest/);
  assert.match((await run(c, 'panel', null)).items[0].title, /Iran/);
});

// ---------- government ----------
const FRDOC = () => ({ document_number: '2026-24001', title: 'Imposing Further Measures on Cuba', type: 'PRESDOCU', subtype: 'Executive Order', abstract: null, agency_names: ['Executive Office of the President'], publication_date: iso(-3), effective_on: iso(20), signing_date: iso(-8), dates: null, citation: '91 FR 60001', executive_order_number: '14404', html_url: 'https://www.federalregister.gov/d/2026-24001', pdf_url: 'https://www.govinfo.gov/x.pdf' });
const PIDOC = () => ({ document_number: '2026-24050', title: 'Cuban Assets Control Regulations', type: 'Rule', filed_at: new Date(Date.now() - 36e5).toISOString(), publication_date: iso(2), filing_type: 'special', agencies: [{ name: 'Foreign Assets Control Office' }], html_url: 'https://www.federalregister.gov/public-inspection/2026-24050/x', pdf_url: 'https://public-inspection.federalregister.gov/x.pdf' });
test('Federal Register: publication, effective and signing dates stay apart', async () => {
  routes = [['public-inspection-documents', { results: [PIDOC(), { ...PIDOC(), document_number: '2', title: 'Fishing quotas' }] }], ['documents.json', { count: 10000, results: [FRDOC()] }]]; const c = con['federal-register'];
  const r = await run(c, 'search', ask('topic', 'Cuba')); assert.equal(r.items.length, 2); const [a, b] = r.items;
  assert.equal(a.timeKind, 'published'); assert.match(a.caution, /not in force until/); assert.equal(fact(a, 'Executive order'), '14404'); assert.ok(fact(a, 'Effective') && fact(a, 'Signed') !== fact(a, 'Published'));
  assert.equal(b.timeKind, 'filed'); assert.match(b.caution, /Advance copy/); assert.match(r.note, /at least 10,000/);
  const u = new URL(asked.find((x) => x.url.includes('documents.json?')).url); assert.equal(u.searchParams.get('conditions[term]'), 'Cuba');
  const p = await run(c, 'panel', { countries: ['CU'] }); assert.equal(p.items.length, 2); assert.match(p.note, /mention Cuba/);
});
test('Federal Register: one part down is said, both down is a failure, nothing found is empty', async () => {
  const c = con['federal-register']; routes = [['public-inspection-documents', 'x', 503], ['documents.json', { count: 0 }]];
  const part = await run(c, 'search', ask('topic', 'zzqx')); assert.equal(part.state, 'failed'); assert.match(part.error, /pre-publication desk could not be loaded.*found nothing/);
  routes = [['federalregister.gov', { oops: true }]]; assert.equal((await run(c, 'search', ask('topic', 'other subject'))).state, 'failed');
});
test('White House and War Department feeds are filtered by the question', async () => {
  routes = [['whitehouse.gov/presidential-actions', feed(['Blockade of Cuba', 'Mon, 28 Dec 2026 15:00:00 GMT', 'https://www.whitehouse.gov/1'], ['National Bird Day', 'Mon, 28 Dec 2026 16:00:00 GMT', 'https://www.whitehouse.gov/2'])], ['whitehouse.gov/briefings', 'x', 500], ['ContentType=400', feed(['Contracts for Dec. 28', 'Mon, 28 Dec 2026 22:00:00 GMT', 'https://www.war.gov/c', 'Acme Rockets Inc., Tulsa, was awarded $5'])], ['ContentType=1', feed(['Statement on Haiti', 'Mon, 28 Dec 2026 22:00:00 GMT', 'https://www.war.gov/n'])]];
  const w = await run(con['white-house'], 'search', ask('topic', 'Cuba blockade')); assert.equal(w.items.length, 1); assert.match(w.note, /Statements could not be loaded/);
  assert.equal((await run(con['war-dept'], 'search', ask('company', 'Acme Rockets'))).items.length, 1); assert.equal((await run(con['war-dept'], 'panel', null)).items[0].title, 'Statement on Haiti');
});
test('travel advice: US level and UK status for the right country only', async () => {
  assert.deepEqual(G.parseAdvisoryTitle('Cuba - Level 2: Exercise Increased Caution'), { place: 'Cuba', level: 2, advice: 'Exercise Increased Caution' }); assert.equal(G.parseAdvisoryTitle('Worldwide Caution'), null);
  routes = [['TAsTWs.xml', feed(['Guinea-Bissau - Level 3: Reconsider Travel', 'Mon, 21 Dec 2026 00:00:00 GMT', 'https://travel.state.gov/gb'], ['Cuba - Level 4: Do Not Travel', 'Tue, 22 Dec 2026 00:00:00 GMT', 'https://travel.state.gov/cuba'])],
    ['foreign-travel-advice/cuba', { title: 'Cuba travel advice', base_path: '/foreign-travel-advice/cuba', public_updated_at: '2026-12-20T10:00:00Z', details: { country: { name: 'Cuba' }, alert_status: ['avoid_all_but_essential_travel_to_whole_country'], change_description: 'Fuel shortages.' } }]];
  const c = con['travel-advice']; const r = await run(c, 'search', ask('place', 'Cuba', { place: CUBA })); const us = r.items.find((i) => /^US/.test(i.title)); const uk = r.items.find((i) => /^UK/.test(i.title));
  assert.equal(us.severity, 'critical'); assert.equal(us.series, 'travel-advice:US:CU'); assert.equal(us.timeKind, 'updated'); assert.match(uk.title, /against all but essential travel to the whole country/); assert.equal(uk.severity, 'warning');
  assert.equal((await run(c, 'panel', { countries: ['CU'] })).items.length, 2); assert.equal((await run(c, 'panel', { countries: [] })).items.length, 2); assert.equal(c.when(ask('topic', 'x')), false);
});
test('US embassy alerts: an older alert is not marked as replaced, and Google fills in when the site refuses', async () => {
  routes = [['cu.usembassy.gov/category/alert/feed', feed(['Security Alert: Avoid the Malecón', 'Tue, 29 Dec 2026 10:00:00 GMT', 'https://cu.usembassy.gov/a'], ['Alert: Power outages', 'Mon, 21 Dec 2026 10:00:00 GMT', 'https://cu.usembassy.gov/b'])]];
  const r = await run(con['us-embassy'], 'panel', { countries: ['CU'] }); assert.equal(r.items[0].severity, 'warning'); assert.ok(!r.items[1].superseded); assert.match(r.note, /does not cancel/);
  mock.timers.tick(2 * 864e5); routes = [['//cu.usembassy.gov', 'no', 403], ['news.google.com', feed(['Security Alert: Avoid the Malecón - usembassy.gov', 'Tue, 29 Dec 2026 10:00:00 GMT', 'https://news.google.com/rss/articles/x'], ['About the ambassador - usembassy.gov', 'Tue, 29 Dec 2026 09:00:00 GMT', 'https://news.google.com/rss/articles/y'])]];
  const g = await run(con['us-embassy'], 'panel', { countries: ['CU'] }); assert.equal(g.state, 'ok', g.error); assert.equal(g.items.length, 1); assert.match(g.note, /come from Google News and may be incomplete/); assert.match(g.items[0].caution, /Title and date only/);
  routes = []; assert.equal((await run(con['us-embassy'], 'search', ask('place', 'Haiti', { place: { country: 'HT' } }))).state, 'failed');
});
test('Congress: bill numbers, current Congress from the source, title search', async () => {
  assert.deepEqual(G.billNumber('H.R. 1234'), { type: 'HR', number: '1234', congress: null }); assert.deepEqual(G.billNumber('s.j. res. 5 (119th)'), { type: 'SJRES', number: '5', congress: 119 }); assert.deepEqual(G.billNumber('S. 77'), { type: 'S', number: '77', congress: null }); assert.equal(G.billNumber('hurricane 5'), null); assert.equal(G.billNumber('Section 12'), null);
  assert.equal(G.parseCongress({ congress: { name: '120th Congress' } }), 120); assert.throws(() => G.parseCongress({}), /did not say/); assert.equal(G.ordinal(121), '121st'); assert.equal(G.ordinal(112), '112th');
  const bill = { congress: 120, type: 'HR', number: '9', title: 'Cuba Trade Act', latestAction: { actionDate: '2026-12-10', text: 'Referred to committee.' }, updateDate: '2026-12-11' }; const c = con.congress;
  assert.equal((await run(c, 'search', ask('topic', 'Cuba'))).state, 'needs-key'); process.env.DATA_GOV_KEY = 'test-key-123';
  routes = [['/congress/current', { congress: { name: '120th Congress', number: 120 } }], ['/bill/120/hr/9?', { bill }], ['/bill/120?', { bills: [bill, { ...bill, number: '10', title: 'Post office naming' }] }], ['/crsreport', { CRSReports: [{ id: 'R40001', title: 'Cuba: U.S. Policy Overview', publishDate: '2026-01-01T00:00:00Z', updateDate: '2026-12-01T00:00:00Z', status: 'Active' }] }]];
  const one = await run(c, 'search', ask('topic', 'H.R. 9')); assert.equal(one.items[0].url, 'https://www.congress.gov/bill/120th-congress/house-bill/9'); assert.equal(one.items[0].timeKind, 'occurred');
  const s = await run(c, 'search', ask('topic', 'Cuba')); assert.deepEqual(s.items.map((i) => i.title), ['H.R. 9: Cuba Trade Act', 'Cuba: U.S. Policy Overview']); assert.match(s.note, /titles of the 2 bills/);
  const none = await run(c, 'search', ask('topic', 'S. 999')); assert.equal(none.state, 'empty'); assert.match(none.note, /no S\. 999/); assert.ok(asked.every((a) => !a.url.includes('test-key') && a.headers['x-api-key'] === 'test-key-123'));
});
test('GovInfo and Regulations.gov', async () => {
  process.env.DATA_GOV_KEY = 'test-key-123';
  routes = [['api.govinfo.gov/search', { count: 90, results: [{ title: 'Hearing on Cuba', packageId: 'CHRG-119hhrg1', granuleId: null, dateIssued: '2026-11-02', lastModified: '2026-12-01T00:00:00Z', collectionCode: 'CHRG', governmentAuthor: ['Congress'] }] }], ['api.regulations.gov', { data: [{ id: 'OFAC-2026-0001-0001', attributes: { title: 'Cuba rule', documentType: 'Rule', docketId: 'OFAC-2026-0001', agencyId: 'OFAC', postedDate: '2026-12-01T05:00:00Z', commentEndDate: null, withdrawn: false } }], meta: { totalElements: 1 } }]];
  const g = await run(con.govinfo, 'search', ask('topic', 'Cuba')); assert.equal(g.items[0].url, 'https://www.govinfo.gov/app/details/CHRG-119hhrg1'); assert.match(g.note, /of 90/); assert.equal(fact(g.items[0], 'Collection'), 'Hearing');
  const r = await run(con['regulations-gov'], 'search', ask('topic', 'Cuba')); assert.equal(r.items[0].timeKind, 'posted'); assert.equal(fact(r.items[0], 'Comments close'), undefined);
  routes = [['api.', { message: 'x' }]]; for (const id of ['govinfo', 'regulations-gov']) assert.equal((await run(con[id], 'search', ask('topic', 'else'))).state, 'failed');
});
test('courts: docket lookup by number, with and without a token', async () => {
  assert.equal(G.docketCore('1:26-cv-09608-ABC'), '1:26-cv-09608'); const q = ask('docket', '1:26-cv-09608-ABC', { ids: { docket: '1:26-cv-09608-ABC' } });
  routes = [['/feed/search/', '<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Doe v. United States</title><link href="/docket/1/2/doe/" rel="alternate"/><published>2026-12-20T00:00:00-08:00</published><author><name>District Court, S.D. New York</name></author><id>/docket/1/2/doe/</id><summary>Complaint</summary></entry></feed>'],
    ['/api/rest/v4/search/', { count: 1, results: [{ docket_id: 7, caseName: 'Doe v. United States', docketNumber: '1:26-cv-09608', court: 'District Court, S.D. New York', dateFiled: '2026-11-19', dateTerminated: null, assignedTo: 'A. Judge', party: ['John Doe'], docket_absolute_url: '/docket/7/doe/', recap_documents: [{ description: 'Complaint', entry_date_filed: '2026-11-19', absolute_url: '/docket/7/1/doe/' }] }] }]];
  const f = await run(con['court-filings'], 'search', q); assert.equal(new URL(asked[0].url).searchParams.get('docket_number'), '1:26-cv-09608'); assert.equal(f.items[0].url, 'https://www.courtlistener.com/docket/1/2/doe/'); assert.equal(fact(f.items[0], 'Court'), 'District Court, S.D. New York');
  assert.equal((await run(con.courtlistener, 'search', q)).state, 'needs-key'); process.env.COURTLISTENER_TOKEN = 'tok-123456';
  const d = await run(con.courtlistener, 'search', q); assert.equal(d.items[0].timeKind, 'filed'); assert.equal(d.items[0].time.slice(0, 10), '2026-11-19'); assert.match(d.items[0].caution, /not a finding/); assert.match(d.note, /does not mean no case/); assert.equal(asked.at(-1).headers.authorization, 'Token tok-123456');
  delete process.env.COURTLISTENER_TOKEN;
});

// ---------- companies ----------
test('SEC: needs a contact email, sends it only to sec.gov, shows filings and mentions', async () => {
  const c = con['sec-edgar']; assert.equal((await run(c, 'search', ask('company', 'Apple'))).state, 'needs-key');
  process.env.CONTACT_EMAIL = 'not an address'; assert.equal((await run(c, 'search', ask('company', 'Apple'))).kind, 'bad-input'); process.env.CONTACT_EMAIL = 'someone@example.com';
  routes = [['company_tickers.json', { 0: { cik_str: 320193, ticker: 'AAPL', title: 'Apple Inc.' }, 1: { cik_str: 1, ticker: 'ZZZ', title: 'Zebra Corp' } }],
    ['CIK0000320193.json', { cik: '320193', name: 'Apple Inc.', tickers: ['AAPL'], exchanges: ['Nasdaq'], sicDescription: 'Electronic Computers', filings: { recent: { accessionNumber: ['0000320193-26-000001'], filingDate: ['2026-12-10'], reportDate: ['2026-12-08'], acceptanceDateTime: ['2026-12-10T21:30:00.000Z'], form: ['8-K'], items: ['5.02,9.01'], primaryDocument: ['a.htm'], primaryDocDescription: ['8-K'] } } }],
    ['efts.sec.gov', { hits: { total: { value: 10000, relation: 'gte' }, hits: [{ _id: '0001-26-000009:b.htm', _source: { ciks: ['0000000099'], display_names: ['Other Co  (OTH)  (CIK 0000000099)'], form: '10-K', file_date: '2026-11-01', period_ending: '2026-09-30' } }] } }]];
  const r = await run(c, 'search', ask('company', 'Apple')); assert.equal(r.items.length, 3); assert.equal(r.items[1].url, 'https://www.sec.gov/Archives/edgar/data/320193/000032019326000001/a.htm'); assert.match(r.items[1].summary, /change of director/); assert.match(r.items[2].title, /^Other Co \(OTH\): 10-K/); assert.match(r.note, /at least 10,000/);
  assert.ok(asked.length && asked.every((a) => /^https:\/\/(\w+\.)?sec\.gov\//.test(a.url) && a.headers['user-agent'].endsWith('someone@example.com') && a.redirect === 'error'));
  asked = []; routes = [['gleif', { data: [] }]]; await run(con.gleif, 'search', ask('company', 'Apple')); assert.ok(asked.every((a) => !a.headers['user-agent'].includes('example.com')));
});
test('GLEIF: legal entity by number, parents, lapsed records', async () => {
  const rec = (id, name, status = 'ISSUED') => ({ id, attributes: { entity: { legalName: { name }, legalAddress: { country: 'PA', city: 'Panama City', addressLines: ['Calle 50'] }, jurisdiction: 'PA', status: 'ACTIVE' }, registration: { status, lastUpdateDate: '2026-05-01T00:00:00Z' } } }); const id = '5493001KJTIIGC8Y1R12';
  routes = [[`${id}/direct-parent`, { data: rec('X', 'Parent SA') }], [`${id}/ultimate-parent`, 'x', 404], [`lei-records/${id}`, { data: rec(id, 'Example Shipping SA', 'LAPSED') }], ['lei-records?', { data: [rec('A', 'Example Shipping Panama SA'), rec('B', 'Example Shipping SA')], meta: { pagination: { total: 2 } } }]];
  const one = await run(con.gleif, 'search', ask('lei', id, { ids: { lei: id } })); assert.match(fact(one.items[0], 'Direct parent'), /Parent SA/); assert.equal(fact(one.items[0], 'Ultimate parent'), 'None reported'); assert.match(one.items[0].caution, /does not mean the company closed/);
  const many = await run(con.gleif, 'search', ask('company', 'Example Shipping SA')); assert.equal(many.items[0].title, 'Possible match: Example Shipping SA'); assert.ok(many.items[0].score < 1);
  routes = [['gleif', { errors: [{ status: '404', title: 'Resource not found.' }] }, 404]]; assert.match((await run(con.gleif, 'search', ask('lei', 'Z', { ids: { lei: 'ZZZZZZZZZZZZZZZZZZ00' } }))).note, /No entity/);
  routes = [['gleif', '<html>gone</html>', 404]]; assert.equal((await run(con.gleif, 'search', ask('lei', 'Y', { ids: { lei: 'YYYYYYYYYYYYYYYYYY00' } }))).state, 'failed'); // a moved address is not an answer
});
test('USAspending flags a different recipient name', async () => {
  const a = { 'Award ID': 'W1', 'Recipient Name': 'ACME ROCKETS INC.', 'Award Amount': 1234567.8, 'Awarding Agency': 'Department of Defense', 'Awarding Sub Agency': 'Department of the Army', 'Start Date': '2026-01-01', 'End Date': '2027-01-01', 'Base Obligation Date': '2026-01-02', generated_internal_id: 'CONT_AWD_W1' };
  routes = [['spending_by_award', (u, i) => (JSON.parse(i.body).filters.award_type_codes[0] === 'A' ? { results: [a, { ...a, generated_internal_id: 'Z', 'Recipient Name': 'UNRELATED ACMEN' }], page_metadata: { hasNext: true } } : { results: [], page_metadata: { hasNext: false } })]];
  const r = await run(con.usaspending, 'search', ask('company', 'Acme Rockets')); assert.equal(r.items[0].title, '$1,234,568 contract to ACME ROCKETS INC.'); assert.equal(r.items[0].caution, null); assert.match(r.items[1].caution, /not the same/); assert.equal(r.items[0].timeKind, 'issued');
});
function zip(name, data) { const body = zlib.deflateRawSync(data); const n = Buffer.from(name); const l = Buffer.alloc(30); l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(8, 8); l.writeUInt32LE(body.length, 18); l.writeUInt16LE(n.length, 26); const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(body.length, 20); c.writeUInt16LE(n.length, 28); const e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(1, 10); e.writeUInt32LE(46 + n.length, 12); e.writeUInt32LE(30 + n.length + body.length, 16); return Buffer.concat([l, n, body, c, n, e]); }
test('foreign agents register: who represents a country, by name, without addresses', async () => {
  const r = (n, p, co, to = '') => `<ROW><Foreign_principal>${p}</Foreign_principal><FP_registration_date>02/0${n}/2026</FP_registration_date><FP_termination_date>${to}</FP_termination_date><Country_location_represented>${co}</Country_location_represented><Registration_number>${n}</Registration_number><Registrant_name>Firm ${n} LLC</Registrant_name><Address_1>1 Private Street</Address_1></ROW>`;
  const xml = `<?xml version="1.0" encoding="ISO-8859-1"?><ROWSET>${r(1, 'Embassy of Exampleland', 'CUBA', '03/01/2026')}${r(2, 'Asociaci\u00f3n Ejemplo', 'CUBA')}${r(3, 'Other Ministry', 'QATAR')}</ROWSET>`; routes = [['ForeignPrincipals.xml.zip', zip('FARA_All_ForeignPrincipals.xml', Buffer.from(xml, 'latin1'))]];
  const c = con.fara; const place = await run(c, 'search', ask('place', 'Cuba', { place: CUBA })); assert.equal(place.items.length, 2); assert.equal(place.items[0].title, 'Firm 2 LLC represents Asociación Ejemplo'); assert.match(place.items[1].title, /represented/); assert.match(place.note, /1 active and 1 ended for Cuba/); assert.equal(place.items[0].time.slice(0, 10), '2026-02-02');
  const name = await run(c, 'search', ask('company', 'Asociacion Ejemplo')); assert.equal(name.items[0].kind, 'match'); assert.ok(!/Private Street/.test(JSON.stringify([place, name])));
  assert.throws(() => C.unzipFirst(Buffer.from('<html>no</html>')), /not a zip/); assert.throws(() => C.parseFARA('<html><body>x</body></html>'), /unexpected format/);
});
test('lobbying reports, election records and UK companies', async () => {
  process.env.DATA_GOV_KEY = 'test-key-123'; process.env.COMPANIES_HOUSE_KEY = 'ch-key-123';
  routes = [['lda.gov', { count: 1, results: [{ filing_uuid: 'u1', filing_type_display: '3rd Quarter - Report', filing_year: 2026, filing_period_display: '3rd Quarter (July 1 - Sep 30)', filing_document_url: 'https://lda.gov/filings/u1/', dt_posted: '2026-10-20T10:00:00-04:00', income: '50000.00', expenses: null, registrant: { name: 'Firm LLP' }, client: { name: 'Acme Rockets' }, lobbying_activities: [{ general_issue_code_display: 'Defense', description: 'Cuba embargo' }] }] }],
    ['candidates/search', { pagination: { count: 1 }, results: [{ candidate_id: 'H0XX01', name: 'DOE, JANE', office: 'H', office_full: 'House', state: 'FL', district: '26', party_full: 'REPUBLICAN PARTY', election_years: [2024, 2026] }] }],
    ['/search/companies', { total_results: 1, items: [{ title: 'ACME ROCKETS LIMITED', company_number: '01234567', company_status: 'active', company_type: 'ltd', date_of_creation: '1999-01-02', address_snippet: '1 High Street, London' }] }],
    ['/search/officers', { total_results: 1, items: [{ title: 'Jane DOE', date_of_birth: { month: 5, year: 1970 }, appointment_count: 2, address_snippet: '9 Private Road', links: { self: '/officers/x/appointments' } }] }]];
  const l = await run(con['us-lobbying'], 'search', ask('company', 'Acme Rockets')); assert.equal(l.items.length, 1); assert.equal(l.items[0].title, 'Firm LLP lobbied for Acme Rockets'); assert.equal(fact(l.items[0], 'Paid to the firm'), '$50,000'); assert.equal(fact(l.items[0], 'Spent by the organisation'), undefined);
  const f = await run(con.fec, 'search', ask('person', 'Jane Doe')); assert.equal(f.items[0].kind, 'match'); assert.ok(f.items[0].score < 1); assert.match(fact(f.items[0], 'Office sought'), /House, FL, district 26/);
  assert.match((await run(con['companies-house'], 'search', ask('company', 'Acme Rockets'))).items[0].title, /ACME ROCKETS LIMITED/); const o = await run(con['companies-house'], 'search', ask('person', 'Jane Doe')); assert.equal(o.items[0].time, null); assert.ok(!/Private Road/.test(JSON.stringify(o)));
  routes = [['', { detail: 'x' }]]; for (const [id, t] of [['us-lobbying', 'company'], ['fec', 'person'], ['companies-house', 'company'], ['usaspending', 'company'], ['gleif', 'company']]) assert.equal((await run(con[id], 'search', ask(t, 'Something Else'))).state, 'failed', id);
});

// ---------- people ----------
const snak = (v) => ({ datavalue: { value: v } }); const item = (id) => snak({ id }); const day = (t, precision = 11) => snak({ time: `+${t}T00:00:00Z`, precision });
const PERSON = { id: 'Q1', modified: '2026-12-01T00:00:00Z', labels: { en: { value: 'Jane Example' } }, aliases: { en: [{ value: 'J. Example' }] }, descriptions: { en: { value: 'Testland politician' } }, sitelinks: { enwiki: { title: 'Jane Example' } }, claims: { P31: [{ mainsnak: item('Q5') }], P39: [{ mainsnak: item('Q10'), qualifiers: { P580: [day('2020-00-00', 9)], P582: [day('2022-05-00', 10)] }, references: [{ snaks: { P854: [] } }] }, { mainsnak: item('Q11'), qualifiers: { P580: [day('2023-01-05')] }, references: [{ snaks: { P143: [] } }] }], P26: [{ mainsnak: item('Q99') }], P569: [{ mainsnak: day('1970-01-01', 9) }] } };
test('Wikidata: offices with honest dates; private people and family are left out', async () => {
  assert.deepEqual(P.wikiDate({ time: '+1970-01-01T00:00:00Z', precision: 9 }), { iso: '1970', text: '1970' }); assert.equal(P.wikiDate({ time: '+2022-05-00T00:00:00Z', precision: 10 }).text, 'May 2022'); assert.equal(P.wikiDate(undefined), null);
  routes = [['wbsearchentities', { search: [{ id: 'Q1' }, { id: 'Q2' }] }], [/ids=Q1%7CQ2/, { entities: { Q1: PERSON, Q2: { id: 'Q2', labels: { en: { value: 'Jane Example' } }, claims: { P31: [{ mainsnak: item('Q5') }] }, sitelinks: {} } } }], ['wbgetentities', { entities: { Q10: { id: 'Q10', labels: { en: { value: 'mayor' } } }, Q11: { id: 'Q11', labels: { en: { value: 'foreign minister' } } } } }]];
  const r = await run(con.wikidata, 'search', ask('person', 'Jane Example')); assert.equal(r.items.length, 1); const i = r.items[0]; assert.equal(fact(i, 'Offices with no end date'), 'foreign minister, from 5 Jan 2023 [no source given]'); assert.equal(fact(i, 'Past offices'), 'mayor, from 2020 until May 2022'); assert.equal(fact(i, 'Born'), '1970');
  assert.ok(!asked.some((a) => a.url.includes('Q99'))); assert.equal(i.timeKind, 'updated'); assert.ok(i.score < 1);
  routes = [['wikidata', { error: { code: 'maxlag' } }]]; assert.equal((await run(con.wikidata, 'search', ask('person', 'Someone Else'))).kind, 'rate-limited');
});
test('members of Congress: right person, and a warning when the term is about to end', async () => {
  const list = P.parseLegislators(JSON.parse(fx('legislators.json'))); assert.equal(P.findMembers(list, 'Maria Cantwell')[0].m.id, 'C000127'); assert.equal(P.findMembers(list, 'Díaz-Balart')[0].m.last, 'Diaz-Balart'); assert.equal(P.findMembers(list, 'Joaquín Castro')[0].m.state, 'TX'); assert.equal(P.findMembers(list, 'Raúl Castro').filter((h) => h.score > 0.7).length, 0); assert.equal(P.findMembers(list, 'John Smith').length, 0);
  const h = P.findMembers(list, 'Maria Elvira Salazar')[0]; const meta = { fetchedAt: '2026-12-31T00:00:00Z' }; assert.match(P.memberItem(h, con['us-congress-members'], meta, '2026-12-31').caution, /ends on 3 Jan 2027/); const past = P.memberItem(h, con['us-congress-members'], meta, '2027-02-01'); assert.match(past.caution, /term ended/); assert.match(past.summary, /^Last known seat/);
  assert.throws(() => P.parseLegislators([]), /unexpected format/); assert.throws(() => P.parseLegislators({ a: 1 }), /unexpected format/);
});

// ---------- market ----------
test('market panel: rates, oil with a key, and an honest note about missing rates', async () => {
  routes = [['frankfurter', { amount: 1, base: 'USD', start_date: '2026-12-18', end_date: '2026-12-30', rates: { '2026-12-18': { EUR: 0.85, MXN: 18 }, '2026-12-23': { EUR: 0.86, MXN: 18.1 }, '2026-12-30': { EUR: 0.8772, MXN: 17.9 } } }], ['api.eia.gov', { response: { data: [{ period: '2026-12-28', series: 'RBRTE', value: '88.10' }, { period: '2026-12-21', series: 'RBRTE', value: '80' }, { period: '2026-12-28', series: 'RWTC', value: '84.5' }] } }]];
  const a = await run(con.market, 'panel', { countries: ['CU'] }); assert.match(a.note, /no rate for the Cuban peso/); assert.match(a.note, /free EIA or FRED key/); assert.match(a.items[0].title, /1 US dollar = 0\.8772 EUR/); assert.match(a.items[0].summary, /^\+2\.0% against 23 Dec 2026/); assert.equal(a.items[0].dateOnly, true); assert.equal(a.items.length, 2);
  process.env.EIA_KEY = 'eia-key-123'; const b = await run(con.market, 'panel', { countries: [] }); assert.equal(b.items[0].title, 'Brent crude oil: $88.10 a barrel'); assert.match(b.items[0].summary, /\+10\.1%/); assert.equal(b.items[1].summary, '');
  assert.deepEqual(M.parseFRED({ observations: [{ date: '2026-12-25', value: '.' }, { date: '2026-12-24', value: '80.1' }] }), [['2026-12-24', 80.1]]); assert.throws(() => M.parseFRED({}), /unexpected/); assert.throws(() => M.parseEIA({}, 'RBRTE'), /unexpected/); assert.equal(M.summarise([]), null);
  delete process.env.EIA_KEY;
});
test('time kinds used are all known', () => { const text = ['gov', 'sanctions', 'companies', 'people', 'market'].map((f) => fs.readFileSync(new URL(`../server/connectors/${f}.js`, import.meta.url), 'utf8')).join('\n'); for (const [, k] of text.matchAll(/timeKind: '(\w+)'/g)) assert.ok(TIME_KINDS[k], k); });
