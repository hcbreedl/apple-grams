// Sources in hazards.js, outages.js, cyber.js, infra.js, archive.js and geo.js. No test touches the network:
// `fetch` is replaced below and answers only from the replies listed here.
//
// Where the samples come from
//  Real recorded replies, some shortened (files test/fixtures/c-*):
//    usgs, nws, gdacs, tsunami-ntwc, tsunami-ptwc     recorded by the open-source project alertmux
//    nhc                                              one real storm record (the outer {"activeStorms":[…]} is from NHC's documentation)
//    ioda, radar-*, netblocks, ooni-findings, status-*  recorded in 2024 to 2026 by the open-source project blackout
//    rdap-ip, rdap-asn, rdap-notfound, iana-ipv4      recorded by whois-mcp-server (rdap-asn is shortened to a few fields)
//    overpass, overpass-remark                        recorded by openstreetmap-mcp-server
//    kev                                              CISA's own file on GitHub, 30 Dec 2026, cut to a few entries
//  Hand-made from documentation or from the source code of working clients. These prove that our reading is
//  consistent, NOT that the live service looks like this:
//    EMSC, FIRMS, WHO, MassOutage, OONI test counts, EPSS, NVD (values from a real record), CIRCL, InternetDB,
//    ransomware.live, abuse.ch, urlscan, VirusTotal, IANA's domain list, domain RDAP, Cert Spotter, crt.sh,
//    DNS, RIPEstat, Wayback, Nominatim, Open-Meteo. They are all written out in this file.
import { after, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desk-c-'));
process.env.DESK_DATA_DIR = dir;
const KEYS = ['FIRMS_MAP_KEY', 'CLOUDFLARE_RADAR_TOKEN', 'ABUSECH_AUTH_KEY', 'URLSCAN_API_KEY', 'VIRUSTOTAL_API_KEY']; for (const k of KEYS) process.env[k] = `test-${k.toLowerCase()}`; delete process.env.NVD_API_KEY;
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const fx = (n) => fs.readFileSync(new URL(`./fixtures/c-${n}`, import.meta.url), 'utf8'); const fj = (n) => JSON.parse(fx(n));

const { HOST_PACING } = await import('../server/fetcher.js');
const { run } = await import('../server/engine.js');
const { detect } = await import('../server/entity.js');
const { getDesk } = await import('../server/desks.js');
const H = await import('../server/connectors/hazards.js');
const O = await import('../server/connectors/outages.js');
const Y = await import('../server/connectors/cyber.js');
const I = await import('../server/connectors/infra.js');
const A = await import('../server/connectors/archive.js');
const G = await import('../server/connectors/geo.js');
for (const h of Object.keys(HOST_PACING)) HOST_PACING[h] = -1e15; // no waiting, even when a test sets the clock back
const all = [H, O, Y, I, A, G].flatMap((m) => m.default); const con = Object.fromEntries(all.map((c) => [c.id, { keys: [], ...c }]));

// ---------- stand-in network ----------
let routes = []; let asked = [];
const realFetch = globalThis.fetch; after(() => { globalThis.fetch = realFetch; });
globalThis.fetch = async (url, init = {}) => {
  asked.push({ url: String(url), ...init }); const hit = routes.find(([m]) => (m instanceof RegExp ? m.test(url) : String(url).includes(m)));
  if (!hit) return new Response('not in this test', { status: 403 });
  const [, body, status = 200] = hit; const v = typeof body === 'function' ? body(String(url), init) : body; return new Response(status === 204 ? null : typeof v === 'string' ? v : JSON.stringify(v), { status });
};
// The clock moves two days between tests, so nothing cached by one test is reused by the next.
mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-31T12:00:00Z') });
beforeEach(() => { routes = []; asked = []; mock.timers.tick(2 * 864e5); });
const at = (when) => mock.timers.setTime(Date.parse(when));
const PLACES = { Cuba: { name: 'Cuba', lat: 21.5, lon: -80, bbox: [-85, 19.8, -74, 23.3], country: 'CU', level: 'country' }, Havana: { name: 'Havana', lat: 23.13, lon: -82.36, bbox: [-82.5, 23, -82.2, 23.2], country: 'CU', level: 'city' }, Florida: { name: 'Florida', lat: 28, lon: -82, bbox: [-87.6, 24.4, -80, 31], country: 'US', level: 'region' }, Venezuela: { name: 'Venezuela', lat: 7, lon: -66, bbox: [-73.4, 0.6, -59.8, 12.2], country: 'VE', level: 'country' } };
const Q = (text, place, more = {}) => { const d = detect(text); return { ...d, spanHours: 72, desk: getDesk('world'), place: PLACES[place] || null, variants: [{ lang: null, text }], ...more }; };
const search = (id, q) => run(con[id], 'search', q); const panel = (id, desk = 'world') => run(con[id], 'panel', getDesk(desk)); const layer = (id, box) => run(con[id], 'layer', box);
const fact = (i, k) => (i.facts.find((f) => f[0] === k) || [])[1]; const X = { id: 'x', name: 'X' }, META = { fetchedAt: '2026-12-31T12:00:00Z' };

test('every source describes itself fully', () => {
  assert.equal(new Set(all.map((c) => c.id)).size, all.length);
  for (const c of all) {
    for (const k of ['id', 'name', 'group', 'about', 'caveat']) assert.ok(c[k], `${c.id} lacks ${k}`);
    assert.ok(c.hosts.length && c.hosts.every((h) => /^[a-z0-9.-]+$/.test(h)), c.id);
    assert.ok(c.search && (!c.panel || c.panelTitle) && (!c.layer || c.layerTitle), c.id); assert.ok(!/!/.test(`${c.about}${c.caveat}${c.name}`), c.id);
  }
});

// One question per source. The rows also drive the checks at the end of this file.
const DOMAIN = 'example.com'; const EXAMPLE_IP = '192.0.2.1';
const ASK = {
  usgs: Q('Cuba earthquake', 'Cuba'), emsc: Q('Cuba earthquake', 'Cuba'), nws: Q('Florida tornado warning', 'Florida'), nhc: Q('hurricane Cuba', 'Cuba'), gdacs: Q('Cuba flood', 'Cuba'), tsunami: Q('tsunami warning', null), firms: Q('Havana', 'Havana', { type: 'place' }), who: Q('cholera outbreak', null),
  ioda: Q('Cuba blackout', 'Cuba'), radar: Q('Cuba internet outage', 'Cuba'), netblocks: Q('Cuba internet outage', 'Cuba'), ooni: Q('Cuba internet censorship', 'Cuba'), status: Q('AWS outage', null), massoutage: Q('Florida power outage', 'Florida'),
  kev: Q('CVE-2021-44228'), nvd: Q('CVE-2026-115946'), epss: Q('CVE-2021-44228'), circl: Q('CVE-2021-44228'), internetdb: Q(EXAMPLE_IP), ransomware: Q('Acme Widgets Inc'), abusech: Q(DOMAIN), urlscan: Q(DOMAIN), virustotal: Q(DOMAIN),
  rdap: Q(EXAMPLE_IP), certs: Q(DOMAIN), dns: Q(DOMAIN), ripestat: Q(EXAMPLE_IP), wayback: Q(DOMAIN),
  places: Q('Mariel, Cuba', 'Cuba', { type: 'place' }), weather: Q('Havana', 'Havana', { type: 'place' }), 'osm-sites': Q('Havana', 'Havana', { type: 'place' }),
};

// ---------- hazards ----------
test('USGS: magnitude, exact time, place and depth', async () => {
  routes = [['earthquake.usgs.gov', fj('usgs.json')]]; const sample = fj('usgs.json').features; at(new Date(sample[0].properties.time + 36e5).toISOString());
  const r = await layer('usgs', [-180, -90, 180, 90]); assert.equal(r.state, 'ok'); const i = r.items.find((x) => x.title.includes(sample[0].properties.place)); assert.ok(i, r.items.map((x) => x.title).join());
  assert.equal(i.time, new Date(sample[0].properties.time).toISOString()); assert.equal(i.timeKind, 'occurred'); assert.equal(i.lat, sample[0].geometry.coordinates[1]); assert.match(i.title, new RegExp(String(sample[0].properties.mag)));
  mock.timers.tick(2 * 864e5); routes = [['earthquake.usgs.gov', { type: 'FeatureCollection', features: [] }]]; const none = await search('usgs', ASK.usgs); assert.equal(none.state, 'empty'); assert.ok(none.note);
});
test('EMSC: HTTP 204 means no quakes, not a failure', async () => {
  const f = (over) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [-77.1, 19.6, -10] }, id: '20261230_0000123', properties: { source_id: '1', time: '2026-12-30T08:10:11.0Z', lastupdate: '2026-12-30T08:30:00.0Z', flynn_region: 'CUBA REGION', lat: 19.6, lon: -77.1, depth: 10, mag: 4.9, magtype: 'mb', evtype: 'ke', unid: '20261230_0000123', ...over } }); at('2026-12-31T12:00:00Z');
  routes = [['seismicportal.eu', { type: 'FeatureCollection', metadata: { count: 1 }, features: [f()] }]]; const r = await search('emsc', ASK.emsc); assert.equal(r.state, 'ok', r.error); assert.match(r.items[0].title, /4\.9/); assert.equal(r.items[0].time, '2026-12-30T08:10:11.000Z'); assert.equal(r.items[0].lon, -77.1);
  mock.timers.tick(2 * 864e5); routes = [['seismicportal.eu', '', 204]]; const none = await search('emsc', ASK.emsc); assert.equal(none.state, 'empty', none.error);
});
test('NWS: test messages are left out, and places outside the US are "not covered"', async () => {
  const list = H.parseNWS(fj('nws.json')); assert.ok(list.length); assert.ok(!list.some((f) => /^test$/i.test(f.properties?.status || f.status || '')));
  routes = [['api.weather.gov', fj('nws.json')]]; at('2026-07-01T00:00:00Z'); const r = await search('nws', ASK.nws); assert.equal(r.state, 'ok', r.error); assert.ok(r.items.every((i) => i.kind === 'alert' && i.time));
  const cuba = await panel('nws', 'cuba-us'); assert.notEqual(cuba.state, 'empty'); assert.equal(con.nws.when(Q('Cuba storm', 'Cuba')), false);
});
test('NHC: an off-season empty list is a real "none"', async () => {
  routes = [['nhc.noaa.gov', fj('nhc.json')]]; const s = fj('nhc.json').activeStorms[0]; at(new Date(Date.parse(s.lastUpdate) + 36e5).toISOString()); const r = await panel('nhc'); assert.equal(r.state, 'ok', r.error); assert.ok(r.items[0].title.includes(s.name)); assert.equal(r.items[0].lat, s.latitudeNumeric);
  mock.timers.tick(2 * 864e5); routes = [['nhc.noaa.gov', { activeStorms: [] }]]; const none = await panel('nhc'); assert.equal(none.state, 'empty'); assert.ok(none.note);
});
test('GDACS and tsunami.gov: real feeds', async () => {
  const events = H.parseGDACS(fx('gdacs.xml')); assert.equal(events.length, 5); for (const e of events) { const i = H.gdacsItem(X, e, META); assert.ok(i.title && i.time && i.lat != null, i.title); }
  assert.deepEqual(H.parseGDACS('<?xml version="1.0"?><rss version="2.0"><channel><title>GDACS RSS information</title></channel></rss>'), []); assert.throws(() => H.parseGDACS('<rss><other/></rss>'), { kind: 'bad-data' });
  routes = [[/PAAQ/, fx('tsunami-ntwc.xml')], [/PHEB/, fx('tsunami-ptwc.xml')]]; const r = await panel('tsunami'); assert.equal(r.state, 'ok', r.error); assert.ok(r.items.length >= 2); assert.ok(r.items.every((i) => i.time));
  mock.timers.tick(2 * 864e5); routes = [[/PAAQ/, 'gone', 403], [/PHEB/, fx('tsunami-ptwc.xml')]]; const half = await panel('tsunami'); assert.equal(half.state, 'ok'); assert.match(half.note, /not|could/i);
});
const FIRMS = 'latitude,longitude,bright_ti4,scan,track,acq_date,acq_time,satellite,instrument,confidence,version,bright_ti5,frp,daynight';
test('FIRMS: the time is UTC, and text errors inside HTTP 200 are failures', async () => {
  at('2026-12-31T12:00:00Z'); routes = [['firms.modaps', `${FIRMS}\n23.14,-82.34,340.1,0.4,0.4,2026-12-31,642,N,VIIRS,h,2.0NRT,290.2,21.5,N\n`]]; const r = await search('firms', ASK.firms); assert.equal(r.state, 'ok', r.error); assert.ok(r.items.some((i) => i.time === '2026-12-31T06:42:00.000Z' && i.lat === 23.14), JSON.stringify(r.items[0]));
  mock.timers.tick(2 * 864e5); routes = [['firms.modaps', `${FIRMS}\n`]]; assert.equal((await search('firms', ASK.firms)).state, 'empty');
  mock.timers.tick(2 * 864e5); routes = [['firms.modaps', 'Invalid MAP_KEY.']]; const bad = await search('firms', ASK.firms); assert.equal(bad.state, 'failed'); assert.doesNotMatch(bad.error, /test-firms/);
});
test('WHO: outbreak notices', async () => {
  at('2026-12-31T12:00:00Z'); const v = (n, t, s) => ({ Id: n, Title: t, PublicationDateAndTime: '2026-12-20T10:00:00Z', PublicationDate: '2026-12-20T10:00:00Z', UrlName: '2026-DON900', ItemDefaultUrl: '/2026-DON900', DonId: '2026-DON900', Summary: s });
  routes = [['who.int', { '@odata.context': 'x', value: [v('1', 'Cholera - Haiti', '<p>Cholera cases rose.</p>'), v('2', 'Dengue - Cuba', '<p>Dengue cases rose.</p>')] }]]; const r = await search('who', ASK.who); assert.equal(r.state, 'ok', r.error); assert.equal(r.items.length, 1); assert.match(r.items[0].title, /Cholera/); assert.doesNotMatch(r.items[0].summary, /</);
  mock.timers.tick(2 * 864e5); routes = [['who.int', { value: [] }]]; assert.notEqual((await search('who', ASK.who)).state, 'ok');
});

// ---------- outages ----------
const ioda = fj('ioda.json'); const signals = (cc, ...ids) => ({ ...ioda[`signals/${cc}/bgp`], data: ids.map((s) => ioda[`signals/${cc}/${s}`].data[0]) });
test('IODA: reads the raw line against the week before, and never calls an empty event list "no outage"', async () => {
  at('2026-11-12T16:40:00Z'); routes = [['/signals/raw/country/VE', signals('VE', 'bgp', 'ping-slash24')], ['/outages/events', { data: [] }]]; const r = await search('ioda', Q('Venezuela blackout', 'Venezuela')); assert.equal(r.state, 'ok', r.error);
  assert.match(r.items[0].title, /^Venezuela, active probing: 1\d\d% of usual/); assert.match(r.items[1].title, /^Venezuela, announced routes: 80% of usual/); assert.equal(r.items[1].severity, 'notice'); assert.match(r.note, /not evidence that all is well/); assert.equal(r.extra.chart.series.length, 2); assert.ok(r.extra.chart.series[1].points.some((p) => p[1] === null), 'gaps stay gaps');
  const u = new URL(asked.find((a) => a.url.includes('/signals/')).url); assert.ok(Number(u.searchParams.get('until')) - Number(u.searchParams.get('from')) <= 31 * 86400);
  mock.timers.tick(36e5); routes = [['/signals/raw/country/VE', signals('VE', 'bgp')], ['/outages/events', { data: [], error: 'Database timeout' }]]; const half = await search('ioda', Q('Venezuela blackout', 'Venezuela')); assert.equal(half.state, 'ok'); assert.match(half.note, /active probing signal.*missing/); assert.match(half.note, /event list did not load/);
});
test('IODA: a missing reading is never a zero, and a real fall is graded', () => {
  const hour = 36e5, points = Array.from({ length: 200 }, (_, i) => [i * hour, i < 168 ? 100 : i < 180 ? 40 : 95]); const r = O.readSignal([...points, [200 * hour, null]], 168 * hour); assert.equal(r.usual, 100); assert.equal(r.low[1], 40); assert.equal(r.last[1], 95); assert.equal(r.missing, 0);
  const item = O.signalItem(X, { source: 'ping-slash24', points: points.slice(0, 175) }, { from: 168 * hour, to: 175 * hour, place: 'Cuba' }, META); assert.equal(item.severity, 'critical'); assert.match(item.title, /40% of usual/);
  const gone = O.signalItem(X, { source: 'ping-slash24', points: points.slice(0, 168).concat([[168 * hour, null]]) }, { from: 168 * hour, to: 175 * hour, place: 'Cuba' }, META); assert.match(gone.title, /no readings/); assert.equal(gone.severity, null);
  assert.equal(O.spark([[0, 0], [1, 10], [2, null]], 3), '▁█·'); assert.equal(O.parseEvents(ioda.events).length, 4); assert.throws(() => O.parseSignals({ data: null, error: 'Something broke' }), /Something broke/);
  const same = Array.from({ length: 25 }, (_, i) => ({ source: 'bgp', start: 7 * hour, code: `C${i}` })); assert.equal(O.sharedFault(same).countries, 25); assert.equal(O.sharedFault(same.slice(0, 5)), null);
});
test('Cloudflare Radar: real outage and anomaly lists; an error inside HTTP 200 fails', async () => {
  at('2026-11-13T00:00:00Z'); routes = [['annotations/outages', fj('radar-outages.json')], ['traffic_anomalies', { success: true, result: { trafficAnomalies: [] } }]]; const r = await search('radar', ASK.radar); assert.equal(r.state, 'ok', r.error); assert.equal(fact(r.items[0], 'Cause given'), 'Power outage'); assert.ok(asked[0].headers.authorization.startsWith('Bearer '));
  const an = O.parseRadar(fj('radar-anomalies.json'), 'trafficAnomalies').map((a) => O.radarAnomaly(X, a, META)); assert.ok(an.length && an.every((i) => fact(i, 'Status'))); assert.ok(an.filter((i) => fact(i, 'Status') === 'Not checked by a person').every((i) => i.severity === 'info' && i.caution));
  mock.timers.tick(2 * 864e5); routes = [[/./, { success: false, errors: [{ code: 10000, message: 'Authentication error' }], result: null }]]; const bad = await search('radar', ASK.radar); assert.equal(bad.state, 'failed'); assert.match(bad.error, /Authentication error/);
});
test('NetBlocks: says so when none of its posts name the place', async () => {
  routes = [['public.api.bsky.app', fj('netblocks.json')]]; const r = await search('netblocks', ASK.netblocks); assert.equal(r.state, 'empty'); assert.match(r.note, /^None of the last \d+ posts, back to /);
  const uk = await search('netblocks', Q('Ukraine internet outage', null, { place: { name: 'Ukraine', country: 'UA', level: 'country' } })); assert.equal(uk.state, 'ok'); assert.ok(uk.items.every((i) => /ukraine/i.test(i.title) && i.kind === 'social' && i.timeKind === 'posted')); assert.equal((await panel('netblocks', 'cuba-us')).items.length > 0, true);
});
const OONI = { v: 0, dimension_count: 2, result: [{ anomaly_count: 9, confirmed_count: 2, failure_count: 1, ok_count: 88, measurement_count: 100, measurement_start_day: '2026-12-29', test_name: 'web_connectivity' }, { anomaly_count: 1, confirmed_count: 0, failure_count: 0, ok_count: 99, measurement_count: 100, measurement_start_day: '2026-12-30', test_name: 'web_connectivity' }, { anomaly_count: 3, confirmed_count: 0, failure_count: 0, ok_count: 1, measurement_count: 4, measurement_start_day: '2026-12-30', test_name: 'signal' }] };
test('OONI: adds up the days, warns about few tests, and treats "no tests" as unknown', async () => {
  routes = [['aggregation', OONI], ['incidents/search', fj('ooni-findings.json')]]; const r = await search('ooni', ASK.ooni); assert.equal(r.state, 'ok', r.error); assert.equal(r.items[0].title, 'Websites in Cuba: 2 confirmed blocks, 10 of 200 tests looked unusual'); assert.match(r.items[1].caution, /Only 4 tests/);
  mock.timers.tick(2 * 864e5); routes = [['aggregation', { v: 0, result: [] }], ['incidents/search', { incidents: [] }]]; const none = await search('ooni', ASK.ooni); assert.equal(none.state, 'empty'); assert.match(none.note, /says nothing about blocking either way/); assert.throws(() => O.parseOONI({ error: 'bad probe_cc' }), /bad probe_cc/);
});
test('status pages: open and closed incidents from real recordings', () => {
  assert.deepEqual(O.readStatuspage(fj('status-cloudflare.json')).map((x) => x.open), [true, true]); assert.deepEqual(O.readAzure(fx('status-azure-empty.xml')), []); assert.equal(O.readAzure(fx('status-azure.xml'))[0].open, true); assert.deepEqual(O.readSlack(fj('status-slack.json')), []);
  assert.deepEqual(O.readMicrosoft(fj('status-microsoft-ok.json')), []); assert.equal(O.readMicrosoft(fj('status-microsoft.json'))[0].title, 'Users may be unable to connect to multiple Microsoft 365 services.'); assert.deepEqual(O.readGoogle('https://status.cloud.google.com/')(fj('status-google.json')).map((x) => x.open), [true, false]);
  assert.equal(O.readApple(fx('status-apple.json')).filter((x) => x.open).length, 2); assert.equal(O.readApple(`jsonCallback(${fx('status-apple.json')});`).length, 3); const aws = O.readAWS(fx('status-aws.xml')); assert.equal(aws.length, 3); assert.equal(aws.filter((x) => x.open).length, 2);
  assert.ok(O.readHistory(fx('status-github.xml')).every((x) => !x.open)); assert.equal(O.readHistory(fx('status-akamai.xml')).filter((x) => x.open).length, 2); assert.match(O.statusItem(X, 'AWS', aws.find((x) => x.open), META, Date.parse('2026-11-13')).caution, /has not updated or closed this since/);
});
test('status pages: a page that fails is "unknown", not "fine"', async () => {
  const ok = { 'status.aws.amazon.com': fx('status-aws.xml'), 'azure.status.microsoft': fx('status-azure-empty.xml'), 'status.cloud.microsoft': fj('status-microsoft-ok.json'), 'status.cloud.google.com': [], 'www.google.com': [], 'www.cloudflarestatus.com': { page: {}, incidents: [] }, 'status.linode.com': { page: {}, incidents: [] }, 'www.githubstatus.com': fx('status-github.xml'), 'slack-status.com': fj('status-slack.json') }; routes = Object.entries(ok);
  const r = await panel('status', 'cyber'); assert.notEqual(r.state, 'failed', r.error); assert.match(r.note, /Could not read Akamai, Zoom, Apple, so their status is unknown/); assert.match(r.note, /Checked 9 of 12/); assert.match(r.note, /silence there does not show that Teams or Outlook are working/);
});
const MASS = (over = {}, states = [{ abbr: 'FL', state_fips: '12', customers_out: 12345 }, { abbr: 'GA', state_fips: '13', customers_out: 40 }]) => ({ data: { states, national: { customers_out: 12385, updated_at: '2026-12-31T11:50:00Z', as_of: '2026-12-31T11:30:00Z', stale: false, stale_out: 0 } }, meta: { live: { status: 'ok' }, ...over } });
test('MassOutage: US only, and its own fault flag is a failure', async () => {
  at('2026-12-31T12:00:00Z'); routes = [['massoutage.com', MASS()]]; const r = await search('massoutage', ASK.massoutage); assert.equal(r.items[0]?.title, 'Florida: 12,345 customers without power', r.error); assert.equal((await panel('massoutage', 'us')).items.length, 1);
  assert.equal(con.massoutage.when(Q('Cuba power outage', 'Cuba')), false); assert.throws(() => O.parseMassOutage(MASS({ live: { status: 'down' } })), /not working/);
});

// ---------- cyber ----------
test('KEV: real entries; "not listed" is explained; the GitHub copy stands in', async () => {
  routes = [['www.cisa.gov', fj('kev.json')]]; const r = await search('kev', ASK.kev); assert.equal(r.items.length, 1); assert.equal(r.items[0].time.slice(0, 10), '2021-12-10'); assert.equal(r.items[0].dateOnly, true); assert.equal(r.items[0].timeKind, 'listed'); assert.equal(fact(r.items[0], 'Used in ransomware attacks'), 'Known');
  const no = await search('kev', Q('CVE-2020-0001')); assert.equal(no.state, 'empty'); assert.match(no.note, /does not mean nobody is using it/); assert.equal((await search('kev', Q('Trellix vulnerability exploited'))).items.length >= 1, true); assert.equal((await search('kev', Q('Nonexistent product vulnerability'))).state, 'empty');
  mock.timers.tick(2 * 864e5); routes = [['raw.githubusercontent.com', fj('kev.json')]]; const copy = await panel('kev'); assert.equal(copy.state, 'ok'); assert.match(copy.note, /copy on GitHub/); assert.equal(copy.items[0].time.slice(0, 10), '2026-12-30');
});
const NVD = { resultsPerPage: 1, startIndex: 0, totalResults: 1, format: 'NVD_CVE', version: '2.0', vulnerabilities: [{ cve: { id: 'CVE-2026-115946', published: '2026-11-01T00:16:34.437', lastModified: '2026-11-09T17:17:12.067', vulnStatus: 'Deferred', descriptions: [{ lang: 'en', value: 'XS::libbrotli versions before 1.2.1.0 for Perl bundle a brotli library with an out-of-bounds write in the decoder.' }], metrics: { cvssMetricV31: [{ type: 'Secondary', cvssData: { version: '3.1', baseScore: 9.8, baseSeverity: 'CRITICAL' } }] } } }] };
test('NVD: times are UTC, a missing score is not "low", and the older parameter still works', async () => {
  routes = [[/[?&]cveIds=/, 'no such parameter', 404], [/[?&]cveId=/, NVD]]; const r = await search('nvd', ASK.nvd); assert.equal(r.state, 'ok', r.error); assert.equal(r.items[0].time, '2026-11-01T00:16:34.437Z'); assert.equal(r.items[0].severity, 'critical'); assert.equal(fact(r.items[0], 'Severity score'), '9.8 of 10, critical (CVSS 3.1)');
  const bare = Y.nvdItem(X, { ...NVD.vulnerabilities[0].cve, metrics: {} }, META); assert.equal(bare.severity, null); assert.match(bare.caution, /does not mean the risk is low/); mock.timers.tick(2 * 864e5); routes = [['services.nvd', { ...NVD, totalResults: 0, vulnerabilities: [] }]]; const none = await search('nvd', ASK.nvd); assert.equal(none.state, 'empty'); assert.match(none.note, /no record/);
});
test('EPSS and CIRCL', async () => {
  routes = [['api.first.org', { status: 'OK', 'status-code': 200, total: 1, data: [{ cve: 'CVE-2021-44228', epss: '0.944320000', percentile: '0.999800000', date: '2026-12-31' }] }]]; const r = await search('epss', ASK.epss); assert.match(r.items[0].title, /^94% chance of attack in the next 30 days, higher than 99\.9% of known flaws/); assert.throws(() => Y.parseEPSS({ status: 'ERROR', data: [] }), { kind: 'bad-data' });
  mock.timers.tick(2 * 864e5); routes = [['circl.lu', { dataType: 'CVE_RECORD', cveMetadata: { cveId: 'CVE-2021-44228', state: 'PUBLISHED', datePublished: '2021-12-10T00:00:00.000Z', dateUpdated: '2026-01-02T00:00:00.000Z', assignerShortName: 'apache' }, containers: { cna: { title: 'Remote code execution in Log4j2', descriptions: [{ lang: 'en', value: 'JNDI features can be controlled by an attacker.' }], affected: [{ vendor: 'Apache Software Foundation', product: 'Apache Log4j2' }], metrics: [{ other: { type: 'unknown' } }] } } }]]; const c = await search('circl', ASK.circl); assert.equal(c.items[0].title, 'CVE-2021-44228: Remote code execution in Log4j2'); assert.equal(fact(c.items[0], 'Severity score'), 'None yet');
  mock.timers.tick(2 * 864e5); routes = [['circl.lu', {}]]; assert.equal((await search('circl', ASK.circl)).state, 'empty');
});
test('InternetDB: 404 means "nothing known", and flaws are called guesses', async () => {
  routes = [['internetdb', { ip: EXAMPLE_IP, ports: [22, 443], hostnames: ['www.example.com'], cpes: [], tags: [], vulns: ['CVE-2021-44228'] }]]; const r = await search('internetdb', ASK.internetdb); assert.equal(r.items[0].title, `${EXAMPLE_IP}: 2 open ports, 1 possible flaw`); assert.match(r.items[0].caution, /guessed/); assert.equal(r.items[0].time, null);
  mock.timers.tick(2 * 864e5); routes = [['internetdb', { detail: 'No information available' }, 404]]; const none = await search('internetdb', ASK.internetdb); assert.equal(none.state, 'empty'); assert.match(none.note, /nothing on this address/);
});
const CLAIM = { victim: 'Acme Widgets', group: 'examplegang', discovered: '2026-12-30 04:05:06.123456', attackdate: '2026-12-28 00:00:00', country: 'US', domain: 'acmewidgets.example', activity: 'Manufacturing', url: 'http://abcdefghij.onion/acme' };
test('ransomware.live: always a claim, never a fact, and no link to a criminal site', async () => {
  routes = [['/searchvictims/', [CLAIM]], ['/recentvictims', [CLAIM, { ...CLAIM, victim: 'Someone Else', domain: '' }]]]; const r = await search('ransomware', ASK.ransomware); assert.equal(r.items.length, 1); const i = r.items[0]; assert.equal(i.title, 'examplegang claims to have attacked Acme Widgets'); assert.match(i.caution, /not confirmed/); assert.doesNotMatch(JSON.stringify(i), /onion/); assert.equal(i.time.slice(0, 10), '2026-12-30'); assert.equal(i.dateOnly, true);
  mock.timers.tick(2 * 864e5); routes = [['/recentvictims', []]]; const half = await search('ransomware', ASK.ransomware); assert.equal(half.state, 'failed'); assert.match(half.error, /only the newest claims were checked/);
});
test('abuse.ch: a rejected key inside HTTP 200 is a failure; addresses are made harmless', async () => {
  routes = [['urlhaus-api', { query_status: 'ok', urls: [{ id: '1', urlhaus_reference: 'https://urlhaus.abuse.ch/url/1/', url_status: 'online', date_added: '2026-12-30 10:00:00 UTC', threat: 'malware_download', url: 'http://example.com/bad.exe', tags: ['exe'] }] }], ['threatfox-api', { query_status: 'no_result', data: 'Your search did not yield any results' }]]; const r = await search('abusech', ASK.abusech); assert.equal(r.items.length, 1, r.error); assert.match(r.items[0].title, /hxxp:\/\/example\[\.\]com/); assert.equal(r.items[0].severity, 'critical'); assert.equal(r.items[0].time, '2026-12-30T10:00:00.000Z');
  mock.timers.tick(2 * 864e5); routes = [['urlhaus-api', { query_status: 'no_results' }], ['threatfox-api', { query_status: 'no_result' }]]; assert.equal((await search('abusech', ASK.abusech)).state, 'empty'); mock.timers.tick(2 * 864e5); routes = [[/abuse\.ch/, { query_status: 'unknown_auth_key' }]]; const bad = await search('abusech', ASK.abusech); assert.equal(bad.state, 'failed'); assert.match(bad.error, /did not accept the abuse\.ch key/);
});
test('urlscan and VirusTotal: read only, never submit', async () => {
  routes = [['urlscan.io', { results: [{ task: { uuid: 'aa-bb', time: '2026-12-29T01:02:03.000Z', url: 'https://example.com/' }, page: { url: 'https://example.com/', title: 'Example', ip: EXAMPLE_IP, country: 'US', asnname: 'EXAMPLE' } }], total: 1, has_more: false }]]; const u = await search('urlscan', ASK.urlscan); assert.equal(u.items[0].url, 'https://urlscan.io/result/aa-bb/'); assert.equal(u.items[0].timeKind, 'captured');
  mock.timers.tick(2 * 864e5); routes = [['virustotal', { data: { id: DOMAIN, type: 'domain', attributes: { last_analysis_date: 1798675200, last_analysis_stats: { malicious: 1, suspicious: 0, harmless: 60, undetected: 30, timeout: 0 } } } }]]; const v = await search('virustotal', ASK.virustotal); assert.equal(v.items[0].title, '1 of 91 security companies call it malicious'); assert.match(v.items[0].caution, /false alarms/); assert.equal(v.items[0].time, '2026-12-31T00:00:00.000Z');
  mock.timers.tick(2 * 864e5); routes = [['virustotal', { error: { code: 'NotFoundError', message: 'not found' } }, 404]]; const none = await search('virustotal', ASK.virustotal); assert.equal(none.state, 'empty'); assert.match(none.note, /does not mean it is safe/); assert.ok(asked.every((a) => (a.method || 'GET') === 'GET'));
});

// ---------- infrastructure and archives ----------
const TLDS = { version: '1.0', services: [[['com', 'net'], ['https://rdap.verisign.com/com/v1/']], [['uk'], ['http://insecure.example/', 'https://rdap.nominet.uk/uk/']]] };
test('RDAP: finds the right registry, reads real address records, and separates "not registered" from "not covered"', async () => {
  const v4 = fj('iana-ipv4.json'); assert.equal(I.registryFor(v4, 'ip', '88.198.10.10'), 'https://rdap.db.ripe.net/'); assert.equal(I.registryFor(v4, 'ip', '1.1.1.1'), 'https://rdap.apnic.net/'); assert.equal(I.registryFor(v4, 'ip', '10.0.0.1'), null); assert.equal(I.registryFor(TLDS, 'domain', 'bbc.co.uk'), 'https://rdap.nominet.uk/uk/'); assert.equal(I.registryFor({ services: [[['2606:4700::/32'], ['https://a.example/']], [['2600::/12'], ['https://b.example/']]] }, 'ip', '2606:4700::1111'), 'https://a.example/');
  assert.equal(I.rdapItem(X, I.parseRDAP(fj('rdap-ip.json')), { type: 'ip', key: EXAMPLE_IP }, META).title, '192.0.2.1 is in the block TEST-NET-1, held by Internet Assigned Numbers Authority'); assert.equal(I.rdapItem(X, I.parseRDAP(fj('rdap-asn.json')), { type: 'asn', key: '24940' }, META).title, 'AS24940: Hetzner Online GmbH'); assert.throws(() => I.parseRDAP(fj('rdap-notfound.json')), /Not Found/);
  at('2026-12-31T12:00:00Z'); routes = [['data.iana.org/rdap/dns.json', TLDS], ['/domain/www.example.com', '{}', 404], ['/domain/example.com', { objectClassName: 'domain', ldhName: 'EXAMPLE.COM', status: ['active'], events: [{ eventAction: 'registration', eventDate: '2026-12-20T00:00:00Z' }], entities: [{ roles: ['registrar'], vcardArray: ['vcard', [['fn', {}, 'text', 'Example Registrar']]] }, { roles: ['registrant'], vcardArray: ['vcard', [['fn', {}, 'text', 'REDACTED FOR PRIVACY']]] }], nameservers: [{ ldhName: 'NS1.EXAMPLE.COM' }] }], ['/domain/', '{}', 404]];
  const r = await search('rdap', Q('https://sub.www.example.com/x')); assert.equal(r.items[0]?.title, 'example.com was registered on 20 Dec 2026, 11 days ago', r.error); assert.equal(r.items[0].severity, 'warning'); assert.equal(fact(r.items[0], 'Owner'), 'Hidden by the registry'); assert.match(r.note, /record of example\.com/);
  const free = await search('rdap', Q('no-such-name.com')); assert.equal(free.state, 'empty'); assert.match(free.note, /no record/); const cu = await search('rdap', Q('granma.cu')); assert.equal(cu.state, 'failed'); assert.equal(cu.kind, 'bad-input'); assert.match(cu.error, /^Not covered here: the registry for \.cu/);
});
test('certificates: Cert Spotter first, crt.sh when it fails, both reasons when neither answers', async () => {
  routes = [['certspotter', [{ id: '1', dns_names: ['example.com', 'mail.example.com'], not_before: '2026-10-01T00:00:00Z', not_after: '2027-01-01T00:00:00Z', issuer: { friendly_name: "Let's Encrypt" } }, { id: '2', dns_names: ['example.com', 'other.example.org'], not_before: '2026-12-01T00:00:00Z', not_after: '2027-03-01T00:00:00Z' }]]]; const r = await search('certs', ASK.certs); assert.equal(r.items.length, 3, r.error); assert.equal(r.items[0].title, '2 names under example.com appear in its certificates'); assert.equal(fact(r.items[0], 'Other websites on the same certificates'), 'other.example.org'); assert.match(r.note, /still valid/);
  mock.timers.tick(2 * 864e5); routes = [['certspotter', { code: 'rate_limited', message: 'You have exceeded the domain search rate limit' }, 429], ['crt.sh', [{ issuer_name: "C=US, O=Let's Encrypt, CN=R3", name_value: 'example.com\nwww.example.com', id: 9, entry_timestamp: '2020-01-01T00:00:00.1', not_before: '2020-01-01T00:00:00', not_after: '2020-03-31T00:00:00', serial_number: '0a' }]]]; const b = await search('certs', ASK.certs); assert.equal(b.state, 'ok', b.error); assert.equal(b.items[1].time, '2020-01-01T00:00:00.000Z'); assert.equal(fact(b.items[1], 'Issued by'), "Let's Encrypt"); assert.match(b.note, /Cert Spotter did not answer/);
  mock.timers.tick(2 * 864e5); routes = [['certspotter', []]]; assert.equal((await search('certs', ASK.certs)).state, 'empty'); mock.timers.tick(2 * 864e5); routes = []; assert.match((await search('certs', ASK.certs)).error, /Neither certificate log answered/);
});
test('DNS: "does not exist" is an answer, "server failed" is not', async () => {
  const ans = (type, data) => ({ Status: 0, TC: false, Question: [], Answer: [{ name: 'example.com', type: 5, TTL: 60, data: 'alias.example.net.' }, { name: 'example.com', type, TTL: 60, data }] }); routes = [['type=A&', ans(1, EXAMPLE_IP)], [/type=A$/, ans(1, EXAMPLE_IP)], [/type=MX/, ans(15, '10 mail.example.com.')], [/type=TXT/, { Status: 2 }], [/dns-query/, { Status: 0 }]];
  const r = await search('dns', ASK.dns); assert.deepEqual(r.items.map((i) => i.title), [`Address (IPv4): ${EXAMPLE_IP}`, 'Mail goes to: mail.example.com']); assert.match(r.note, /No answer for: TXT/); assert.equal(asked[0].headers.accept, 'application/dns-json');
  mock.timers.tick(2 * 864e5); routes = [['dns-query', { Status: 3 }]]; const none = await search('dns', ASK.dns); assert.equal(none.state, 'empty'); assert.match(none.note, /does not exist in DNS right now/); mock.timers.tick(2 * 864e5); routes = [['dns-query', { Status: 2 }]]; assert.equal((await search('dns', ASK.dns)).state, 'failed');
});
test('RIPEstat: a network and an address', async () => {
  at('2026-12-31T12:00:00Z'); const ok = (data) => ({ status: 'ok', status_code: 200, messages: [], data }); routes = [['as-overview', ok({ holder: 'ETECSA', announced: true, resource: '27725', query_endtime: '2026-12-31T08:00:00' })], ['routing-status', ok({ visibility: { v4: { ris_peers_seeing: 330, total_ris_peers: 335 }, v6: { ris_peers_seeing: 0, total_ris_peers: 0 } }, announced_space: { v4: { prefixes: 120, ips: 256000 } }, observed_neighbours: 6, first_seen: { time: '2004-01-01T00:00:00' } })], ['prefix-overview', ok({ asns: [], announced: false, resource: EXAMPLE_IP, query_time: '2026-12-29T00:00:00' })], ['reverse-dns-ip', { status: 'error', messages: [['error', 'Lookup failed']], data: {} }]];
  const r = await search('ripestat', Q('AS27725')); assert.equal(r.items[0].title, 'AS27725, ETECSA: visible on the internet', r.error); assert.equal(fact(r.items[0], 'Seen by (IPv4)'), '330 of 335 listening points'); assert.equal(fact(r.items[0], 'Seen by (IPv6)'), undefined); assert.equal(r.items[0].time, '2026-12-31T08:00:00.000Z');
  const ip = await search('ripestat', ASK.ripestat); assert.match(ip.items[0].title, /not announced/); assert.match(ip.note, /name did not load \(RIPEstat could not answer: Lookup failed\)/); assert.match(ip.note, /out of date/);
});
const HEAD = ['timestamp', 'original', 'statuscode', 'digest'];
test('Wayback: versions newest first; the quick lookup is only a second opinion', async () => {
  routes = [['/cdx/', [HEAD, ['20200102030405', 'http://example.com/', '200', 'AAAA'], ['20260102030405', 'https://example.com/', '404', 'BBBB']]]]; const r = await search('wayback', ASK.wayback); assert.deepEqual(r.items.map((i) => i.time), ['2026-01-02T03:04:05.000Z', '2020-01-02T03:04:05.000Z'], r.error); assert.equal(r.items[1].url, 'https://web.archive.org/web/20200102030405/http://example.com/'); assert.equal(fact(r.items[0], 'What the archive saw'), 'Page not found (404)'); assert.match(r.items[1].title, /^First copy/);
  mock.timers.tick(2 * 864e5); routes = [['/cdx/', []], ['/available', { url: DOMAIN, archived_snapshots: {} }]]; const none = await search('wayback', ASK.wayback); assert.equal(none.state, 'empty'); assert.match(none.note, /no copy of this address/);
  mock.timers.tick(2 * 864e5); routes = [['/cdx/', 'busy', 403], ['/available', { url: DOMAIN, archived_snapshots: { closest: { status: '200', available: true, url: 'http://web.archive.org/web/20200102030405/http://example.com/', timestamp: '20200102030405' } } }]]; const alt = await search('wayback', ASK.wayback); assert.equal(alt.items.length, 1); assert.match(alt.note, /full history did not load/);
  mock.timers.tick(2 * 864e5); routes = [['/cdx/', 'org.archive.util.io.RuntimeIOException: AdministrativeAccessControlException: Blocked Site Error', 403]]; const hidden = await search('wayback', ASK.wayback); assert.equal(hidden.state, 'empty'); assert.match(hidden.note, /does not show this site/); assert.throws(() => A.parseAvailability({ archived_snapshots: {}, error: { code: 'timeout', message: 'client timeout at 5.0 seconds' } }), /client timeout/);
});

// ---------- places, weather, map sites ----------
const HAVANA = { place_id: 1, osm_type: 'relation', osm_id: 2, lat: '23.1339', lon: '-82.3586', display_name: 'La Habana, Cuba', name: 'La Habana', boundingbox: ['22.93', '23.21', '-82.54', '-82.10'], address: { country_code: 'cu', country: 'Cuba' }, addresstype: 'city' };
test('Nominatim: box order is turned round for the map, and an empty list is "nothing found"', async () => {
  const p = G.parsePlaces([HAVANA])[0]; assert.deepEqual(p.bbox, [-82.54, 22.93, -82.1, 23.21]); assert.equal(p.country, 'CU'); assert.equal(p.lat, 23.1339); assert.throws(() => G.parsePlaces({ error: 'Unable to geocode' }));
  routes = [['nominatim', [HAVANA]]]; const r = await search('places', ASK.places); assert.equal(r.state, 'ok', r.error); mock.timers.tick(200 * 864e5); routes = [['nominatim', []]]; assert.equal((await search('places', Q('Zzyzxville', null, { type: 'place' }))).state, 'empty');
});
test('dates in a question', () => {
  const now = Date.parse('2026-12-31T12:00:00Z'); assert.equal(G.dateInText('Havana explosion 28 December 2026', now).date, '2026-12-28'); assert.equal(G.dateInText('Cuba blackout 2026-11-02', now).date, '2026-11-02'); assert.equal(G.dateInText('Cuba blackout', now), null); assert.equal(G.dateInText('Log4j 2.17.1', now), null);
});
test('weather: labelled as model output, at the right hour', async () => {
  at('2026-12-31T12:00:00Z'); routes = [['open-meteo.com', (u) => { const p = new URL(u).searchParams; const hours = Array.from({ length: 72 }, (_, i) => new Date(Date.parse('2026-12-30T00:00Z') + i * 36e5).toISOString().slice(0, 16)); return { latitude: 23.1, longitude: -82.4, utc_offset_seconds: -18000, timezone: 'America/Havana', hourly_units: Object.fromEntries((p.get('hourly') || '').split(',').map((k) => [k, 'x'])), hourly: { time: hours, ...Object.fromEntries((p.get('hourly') || '').split(',').map((k) => [k, hours.map((_, i) => i)])) } }; }]];
  const r = await search('weather', ASK.weather); assert.equal(r.state, 'ok', r.error); assert.equal(r.items[0].time, '2026-12-31T12:00:00.000Z'); assert.match(`${con.weather.caveat} ${r.note} ${r.items[0].caution}`, /model/i);
});
test('Overpass: a run-time error inside HTTP 200 is a failure', async () => {
  const live = G.parseSites(fj('overpass.json')); assert.ok(Array.isArray(live)); assert.throws(() => G.parseSites(JSON.parse(fj('overpass-remark.json').body)), /runtime|Tried|error/i); assert.deepEqual(G.parseSites({ version: 0.6, elements: [] }), []);
});

// ---------- every source at once ----------
test('a reply in an unknown shape is a failure, never an empty result', async () => {
  at('2028-01-01T00:00:00Z');
  assert.deepEqual(Object.keys(ASK).sort(), all.map((c) => c.id).sort());
  for (const body of [{ unexpected: true }, '<html><body>Just a moment</body></html>', 'null']) for (const [id, q] of Object.entries(ASK)) {
    if (id === 'circl' && body === 'null') continue; // its way of saying "no such number"
    mock.timers.tick(2 * 864e5); routes = [[/./, body]]; const r = await search(id, q); assert.equal(r.state, 'failed', `${id} said "${r.state}" to ${JSON.stringify(body)}`); assert.equal(r.items.length, 0, id); assert.ok(r.error && !/could not be read. Its format/.test(r.error), `${id} threw a bare error: ${r.error}`);
  }
});
test('a refusal is a failure, never an empty result', async () => { for (const [id, q] of Object.entries({ ...ASK, places: Q('Moa, Cuba', 'Cuba', { type: 'place' }) })) { mock.timers.tick(2 * 864e5); const r = await search(id, q); assert.equal(r.state, 'failed', id); assert.equal(r.kind, 'blocked', id); } });
test('panels and layers also fail loudly', async () => {
  for (const body of [{ unexpected: true }, '<html></html>']) for (const c of all) for (const m of ['panel', 'layer']) if (c[m]) { mock.timers.tick(2 * 864e5); routes = [[/./, body]]; const r = await run(con[c.id], m, m === 'panel' ? getDesk(c.id === 'massoutage' ? 'us' : 'cuba-us') : [-85, 19, -74, 24]); assert.equal(r.state, 'failed', `${c.id} ${m} said "${r.state}"`); }
});
test('no request carries personal details, and keys go only to their own service', async () => {
  for (const [id, q] of Object.entries(ASK)) { mock.timers.tick(2 * 864e5); asked = []; await search(id, q); for (const a of asked) {
    const text = `${a.url} ${JSON.stringify(a.headers)} ${a.body || ''}`; assert.doesNotMatch(text, /@|mailto/, id); assert.ok(con[id].hosts.includes(new URL(a.url).host), `${id} asked ${a.url}, which it does not declare`); for (const k of KEYS) if (text.includes(`test-${k.toLowerCase()}`)) assert.ok(con[id].keys.includes(k), id);
  } }
});
