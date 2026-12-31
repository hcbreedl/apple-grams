// Regressions for problems found by checking the sources against their documentation and by fault testing.
// All replies here are constructed; no test touches the network.
import { after, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desk-r-'));
process.env.DESK_DATA_DIR = dir;
const KEYS = ['DATA_GOV_KEY', 'URLSCAN_API_KEY', 'ABUSECH_AUTH_KEY', 'UCDP_TOKEN', 'FRED_KEY', 'EIA_KEY', 'APP_CONTACT', 'COURTLISTENER_TOKEN'];
for (const k of KEYS) delete process.env[k];
after(() => fs.rmSync(dir, { recursive: true, force: true }));

const { HOST_PACING, complete, parseXML } = await import('../server/fetcher.js');
const { run } = await import('../server/engine.js');
const H = await import('../server/connectors/hazards.js');
const O = await import('../server/connectors/outages.js');
const Y = await import('../server/connectors/cyber.js');
const I = await import('../server/connectors/infra.js');
const S = await import('../server/connectors/sanctions.js');
const C = await import('../server/connectors/companies.js');
const G = await import('../server/connectors/gov.js');
const M = await import('../server/connectors/market.js');
const K = await import('../server/connectors/conflict.js');
for (const h of Object.keys(HOST_PACING)) HOST_PACING[h] = 0;
const con = Object.fromEntries([H, O, Y, I, S, C, G, M, K].flatMap((m) => m.default).map((c) => [c.id, { keys: [], ...c }]));

let routes = []; let asked = [];
const realFetch = globalThis.fetch; after(() => { globalThis.fetch = realFetch; });
globalThis.fetch = async (url) => {
  asked.push(String(url));
  const hit = routes.find(([m]) => String(url).includes(m));
  if (!hit) return new Response('not in this test', { status: 500 });
  const [, body, status = 200] = hit; const value = typeof body === 'function' ? body(String(url)) : body;
  return new Response(typeof value === 'string' ? value : JSON.stringify(value), { status });
};
mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-31T12:00:00Z') });
beforeEach(() => { routes = []; asked = []; mock.timers.tick(40 * 864e5); for (const k of KEYS) delete process.env[k]; });

const ask = (type, text, more = {}) => ({ raw: text, text, type, ids: ['person', 'company', 'vessel', 'aircraft'].includes(type) ? { name: text } : {}, spanHours: 72, desk: null, place: null, variants: [{ lang: null, text }], ...more });
const search = (id, q) => run(con[id], 'search', q);
const fact = (i, k) => (i.facts.find((f) => f[0] === k) || [])[1];
const META = { url: 'https://x.test/', fetchedAt: '2027-01-01T00:00:00Z' };

test('an empty answer with a part missing is a failure; results with a part missing are kept', () => {
  assert.deepEqual(complete([], []), []); assert.deepEqual(complete([], false), []); assert.deepEqual(complete([1], 'x'), [1]);
  assert.throws(() => complete([], ['List A did not load.'], { kind: 'rate-limited' }), (e) => e.kind === 'rate-limited' && /List A did not load\. The rest/.test(e.message));
});

test('NHC: forward speed is in mph, and only hurricanes get a category', () => {
  const storm = { id: 'al01', name: 'Test', classification: 'HU', intensity: '100', movementDir: 280, movementSpeed: 10, latitude_numeric: 22, longitude_numeric: -80, lastUpdate: '2027-01-01T00:00:00Z' };
  const hu = H.nhcItem(con.nhc, storm, META); assert.match(hu.title, /category 3$/); assert.equal(fact(hu, 'Moving'), '10 mph (16 km/h) towards 280°'); assert.equal(hu.lat, 22);
  const post = H.nhcItem(con.nhc, { ...storm, classification: 'PTC' }, META); assert.match(post.title, /^Post-tropical cyclone Test/); assert.doesNotMatch(post.title, /category/);
});

test('sanctions: a list that did not load makes "no match" a failed check', async () => {
  const def = (id, ok) => ({ id: `t-${id}`, label: `the ${id} list`, file: `t-${id}`, ttl: 60, download: async () => { if (!ok) throw new Error('down'); return { records: [{ id: '1', name: 'Somebody Else', aliases: [], type: 'person', programs: [], ids: [], facts: [] }], listDate: null }; } });
  await assert.rejects(S.searchLists(con.ofac, [def('first', true), def('second', false)], ask('person', 'Zed Qqq'), { getKey: () => '', settings: {} }), /could not be checked/);
});

test('ThreatFox: look-alike addresses are not reported as the one asked about', () => {
  for (const [ioc, host, yes] of [['example.com', 'ample.com', false], ['http://bad.example.com/x', 'example.com', true], ['1.2.3.4:80', '1.2.3.4', true], ['11.2.3.4:80', '1.2.3.4', false], ['[2001:db8::1]:443', '2001:db8::1', true], ['2001:db8::1', '2001:db8::1', true], ['d41d8cd98f00b204e9800998ecf8427e', 'example.com', false]]) assert.equal(Y.iocIsFor(ioc, host), yes, ioc);
});

test('urlscan: searches the page itself and says how far back it looked', async () => {
  process.env.URLSCAN_API_KEY = 'k-urlscan-1'; routes = [['urlscan.io', { results: [], total: 0, search_date_limit_days: 30 }]];
  const r = await search('urlscan', ask('domain', 'example.com', { ids: { domain: 'example.com' } }));
  assert.match(new URL(asked[0]).searchParams.get('q'), /^page\.domain:example\.com OR task\.domain:example\.com$/); assert.match(r.note, /in the last 30 days/); assert.doesNotMatch(r.note, /Nobody/);
});

test('status and outage readers: AWS resolved notices are closed, nulls from Cloudflare are skipped', () => {
  const aws = O.readAWS('<rss><channel><item><title>Informational message: [RESOLVED] Errors</title><guid>x#ec2-us-east-1_1</guid><pubDate>Thu, 31 Dec 2026 10:00:00 GMT</pubDate></item></channel></rss>');
  assert.equal(aws[0].open, false);
  const o = O.radarOutage(con.radar, { id: '1', startDate: '2027-01-01T00:00:00Z', locationsDetails: [null, { name: 'Cuba' }], asnsDetails: [null, { asn: 27725, name: null }] }, META);
  assert.equal(o.title, 'Internet outage, Cuba'); assert.doesNotMatch(JSON.stringify(o), /null \(/);
});

test('RDAP: an edit handle is not the holder of an address', () => {
  const e = (name) => ({ roles: ['registrant'], handle: name, vcardArray: ['vcard', [['fn', {}, 'text', name]]] });
  assert.ok(!I.parseRDAP({ objectClassName: 'ip network', handle: 'H', entities: [e('EXAMPLE-MNT'), e('MNT-OTHER')] }).owner);
  assert.equal(I.parseRDAP({ objectClassName: 'ip network', handle: 'H', entities: [e('EXAMPLE-MNT'), e('Example Telecom')] }).owner, 'Example Telecom');
});

test('UN list: year ranges and approximate birth dates are not lost', () => {
  const x = '<CONSOLIDATED_LIST dateGenerated="2026-12-01T00:00:00Z"><INDIVIDUALS><INDIVIDUAL><FIRST_NAME>A</FIRST_NAME><REFERENCE_NUMBER>X.1</REFERENCE_NUMBER><INDIVIDUAL_DATE_OF_BIRTH><TYPE_OF_DATE>BETWEEN</TYPE_OF_DATE><FROM_YEAR>1960</FROM_YEAR><TO_YEAR>1962</TO_YEAR></INDIVIDUAL_DATE_OF_BIRTH><INDIVIDUAL_DATE_OF_BIRTH><TYPE_OF_DATE>APPROXIMATELY</TYPE_OF_DATE><YEAR>1970</YEAR></INDIVIDUAL_DATE_OF_BIRTH></INDIVIDUAL></INDIVIDUALS><ENTITIES/></CONSOLIDATED_LIST>';
  assert.deepEqual(S.parseUN(parseXML(x)).records[0].dob, ['1960 to 1962', 'about 1970']);
});

test('GLEIF: a comma in a name is not sent as a list; FEC: two letters are refused plainly', async () => {
  routes = [['api.gleif.org', { data: [], meta: {} }]]; await search('gleif', ask('company', 'Apple, Inc.')); assert.equal(new URL(asked[0]).searchParams.get('filter[entity.legalName]'), 'Apple Inc.');
  process.env.DATA_GOV_KEY = 'k-datagov-1'; const r = await search('fec', ask('company', 'GE')); assert.equal(r.state, 'failed'); assert.match(r.error, /three characters/);
});

test('oil prices from FRED carry the notice its terms ask for', async () => {
  process.env.FRED_KEY = 'k-fred-1'; const rows = { observations: [{ date: '2027-01-01', value: '80' }, { date: '2026-12-31', value: '79' }] };
  routes = [['api.stlouisfed.org', rows], ['api.frankfurter.dev', { base: 'USD', rates: { '2027-01-01': { EUR: 0.9 } } }]];
  assert.match((await run(con.market, 'panel', { countries: [] })).note, /not endorsed or certified by the Federal Reserve Bank of St\. Louis/);
});

test('UCDP: an empty new year does not hide the last one, and the last page is read', async () => {
  process.env.UCDP_TOKEN = 'k-ucdp-1'; const ev = (id, date) => ({ id, date_start: date, country: 'Haiti', side_a: 'A', side_b: 'B', best: 1, latitude: 18.5, longitude: -72.3 });
  const year = new Date().getUTCFullYear() - 2000; const page = (u) => Number(new URL(u).searchParams.get('page'));
  routes = [[`/${year}.1?`, { TotalPages: 0, Result: [] }], ['.0.', {}, 404], [`/${year - 1}.1?`, (u) => ({ TotalPages: 3, Result: [ev(page(u) + 1, `2025-0${page(u) + 1}-01`)] })]];
  const r = await search('ucdp', ask('place', 'Haiti', { place: { name: 'Haiti', country: 'HT', level: 'country' } }));
  assert.equal(r.state, 'ok', r.error); assert.equal(r.items.length, 2); assert.match(r.note, /Newest event: 2025-03-01/); assert.match(r.note, /totals are too low/);
});

test('court filings: the note names only what was searched', async () => {
  process.env.COURTLISTENER_TOKEN = 'k-court-1'; routes = [['courtlistener.com/feed/search', '<feed xmlns="http://www.w3.org/2005/Atom"><title>x</title></feed>']];
  const r = await search('court-filings', ask('topic', 'blockade')); assert.match(r.note, /20 newest opinions that match/); assert.doesNotMatch(r.note, /newest filings/);
});

test('a saved file of the wrong shape is kept aside and the last good copy restored', async () => {
  const { readJSON, listOf } = await import('../server/config.js');
  const f = path.join(dir, 'shape.json'); fs.writeFileSync(f, '{}'); fs.writeFileSync(`${f}.bak`, '[{"id":"a"}]');
  assert.deepEqual(readJSON(f, [], listOf(['id'])), [{ id: 'a' }]); assert.ok(fs.readdirSync(dir).some((n) => n.startsWith('shape.json.corrupt-')));
});

test('AI brief: the sign-in folder matches the SDK, and a partway failure reads plainly', async () => {
  const { signInDir, explainAIError } = await import('../server/ai.js'); const { default: Anthropic } = await import('@anthropic-ai/sdk');
  assert.equal(signInDir({ APPDATA: '/a' }, 'win32', '/h'), path.join('/a', 'Anthropic')); assert.equal(signInDir({}, 'darwin', '/h'), path.join('/h', '.config', 'anthropic')); assert.equal(signInDir({ ANTHROPIC_CONFIG_DIR: '/c' }, 'linux', '/h'), '/c');
  assert.match(explainAIError(new Anthropic.APIError(undefined, { type: 'error' }, 'Overloaded', new Headers())), /stopped partway/);
});
