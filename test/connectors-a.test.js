// Parsers and search logic for news, social, air, sea and conflict sources. No network.
// Where each fixture comes from is written inside it (a comment, or an "_origin" field). Three are plain copies and cannot carry a note:
//   a-faa-tfr-list.json  real reply of https://tfr.faa.gov/tfrapi/getTfrList (11 Dec 2026), copied from github.com/nhasan/tfr-client
//   a-nga-iv.txt         real file https://msi.nga.mil/apology_objects/DailyMemIV.txt (6 Nov 2026), US government text, copied from github.com/koala73/worldmonitor
//   a-nga-pac.txt        real file https://msi.nga.mil/apology_objects/DailyMemPAC.txt (6 Nov 2026), shortened, same origin
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeItem } from '../server/item.js';
import { parseFeed } from '../server/feeds.js';
import { SourceError, parseXML } from '../server/fetcher.js';
import { variants } from '../server/languages.js';
import { CUBA_FEEDS, WORLD_FEEDS } from '../server/feedlist.js';
import * as N from '../server/connectors/news.js';
import * as S from '../server/connectors/social.js';
import * as A from '../server/connectors/air.js';
import * as M from '../server/connectors/sea.js';
import * as K from '../server/connectors/conflict.js';

const text = (n) => fs.readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8');
const json = (n) => JSON.parse(text(n));
const bad = (kind) => (e) => e instanceof SourceError && (!kind || e.kind === kind);
const C = { id: 't', name: 'Test' };
const fact = (i, k) => (i.facts.find((f) => f[0] === k) || [])[1];
const byId = (mod, id) => mod.default.find((c) => c.id === id);
const at = '2026-12-31T12:00:00.000Z';
const HOURS = (from) => Math.ceil((Date.now() - Date.parse(from)) / 3600e3);
const CUBA = { id: 'cuba-us', query: 'Cuba United States', bbox: [-85.5, 18.8, -73.5, 25.8], countries: ['CU'], match: ['cuba', 'havana'], feeds: [] };
const CUBA_PLACE = { name: 'Cuba', country: 'CU', level: 'country', lat: 21.5, lon: -80, bbox: [-84.89, 19.86, -74.14, 23.19] };
/** A stand-in for the network: `reply(url, opts)` returns text, an object, or throws. */
function fakeCtx(reply, keys = {}) {
  const calls = []; const one = async (url, opts = {}) => { calls.push({ url, opts }); const v = await reply(url, opts); return { fetchedAt: at, stale: false, raw: v }; };
  return { calls, settings: {}, signal: undefined, getKey: (k) => keys[k] || '', get: one,
    getText: async (u, o) => { const r = await one(u, o); return { ...r, text: typeof r.raw === 'string' ? r.raw : JSON.stringify(r.raw) }; }, getJSON: async (u, o) => { const r = await one(u, o); return { ...r, json: typeof r.raw === 'string' ? JSON.parse(r.raw) : r.raw }; },
    getXML: async (u, o) => { const r = await one(u, o); return { ...r, xml: parseXML(r.raw) }; }, getFeed: async (u, o) => { const r = await one(u, o); return { ...r, ...parseFeed(r.raw) }; } };
}
const topic = (t, extra = {}) => ({ raw: t, text: t, type: 'topic', ids: {}, spanHours: 72, desk: CUBA, place: null, variants: variants(t, { countries: ['CU'] }), ...extra });
const fail = (kind = 'error', status = null) => { throw new SourceError('It did not work.', kind, status); };

test('Every connector here follows the contract', () => {
  for (const c of [N, S, A, M, K].flatMap((m) => m.default)) {
    for (const f of ['id', 'name', 'group', 'about', 'caveat']) assert.ok(c[f], `${c.id} needs ${f}`);
    assert.ok(c.hosts.length && c.hosts.every((h) => /^(\*\.)?[a-z0-9.-]+\.[a-z]+$/.test(h)), `${c.id} hosts`);
    assert.ok(c.search || c.panel || c.layer); assert.ok(!/!/.test(`${c.about}${c.caveat}`));
    if (c.search) assert.ok(c.accepts.length);
  }
  for (const id of ['aircraft', 'military-air']) assert.match(byId(A, id).caveat, /not evidence that none/);
  assert.match(byId(M, 'openwaters').caveat, /not evidence that none/);
});
test('Feed lists are well formed, rated A or B, and free of repeats', () => {
  for (const f of [...WORLD_FEEDS, ...CUBA_FEEDS]) { assert.ok(f.name); assert.match(f.url, /^https?:\/\/\S+$/); assert.match(f.confidence, /^[AB]$/); }
  assert.ok(WORLD_FEEDS.length >= 16 && WORLD_FEEDS.length <= 26); assert.ok(WORLD_FEEDS.some((f) => f.name === 'UN News'));
  assert.equal(new Set([...WORLD_FEEDS, ...CUBA_FEEDS].map((f) => f.url)).size, WORLD_FEEDS.length + CUBA_FEEDS.length);
});

// ---------- news ----------
test('Google News: the publisher is the outlet, never Google', () => {
  const rows = N.parseGoogleNews(parseFeed(text('a-google-news.xml')).entries); const items = rows.map((f) => makeItem(C, f));
  assert.equal(items[0].title, 'Cuba\'s grid fails for the third time this month'); assert.equal(items[0].outlet.name, 'Reuters'); assert.equal(items[0].domain, 'reuters.com'); assert.equal(items[0].summary, ''); assert.equal(items[0].timeKind, 'published');
  assert.equal(items[1].title, 'Statement on power aid - Update'); assert.equal(items[1].kind, 'official');
  assert.equal(items[2].outlet.name, 'Some Local Paper'); assert.equal(items[2].title, 'Lights out in Matanzas'); assert.equal(items[2].time, null); assert.ok(items[2].caution); assert.notEqual(items[2].outlet.tier, 'aggregator');
  assert.ok(items.every((i) => !/Google/.test(i.outlet.name)));
});
test('Google News: empty feed gives nothing, a web page is an error', () => {
  assert.deepEqual(N.parseGoogleNews(parseFeed('<rss><channel><title>x</title></channel></rss>').entries), []);
  assert.throws(() => parseFeed('<html><body>Sorry</body></html>'), bad('bad-data'));
});
test('Google News: wording, edition and time span', () => {
  const all = N.googleSearches(topic('Cuba blackout')); assert.equal(all.length, 5); assert.match(decodeURIComponent(all[1].url), /site:reuters\.com OR site:apnews\.com/); const s = all.filter((x) => !/major/.test(x.label)); assert.equal(s.length, 2);
  assert.match(s[0].url, /hl=en-US&gl=US&ceid=US:en$/); assert.match(decodeURIComponent(s[0].url), /q=Cuba blackout when:3d&/); assert.match(s[1].url, /hl=es-419&gl=US&ceid=US:es-419$/); assert.match(decodeURIComponent(s[1].url), /apagón/);
  const g = N.googleSearches(topic('GAESA', { variants: [{ lang: null, text: 'GAESA' }] })); assert.deepEqual(g.map((x) => x.edition), ['en', 'en', 'en', 'en', 'es']);
  for (const x of [...all, ...g]) { const asked = decodeURIComponent(new URL(x.url).searchParams.get('q')); assert.ok(asked.split(/\s+/).length <= 24, 'Google reads only about 32 words'); assert.ok(!asked.includes('site:') || asked.indexOf('when:') < asked.indexOf('site:'), 'the time span comes before the sites'); }
  assert.match(N.googleQuery({ text: 'x' }, 6), /when:6h$/); assert.match(N.googleQuery({ text: 'x' }, 24 * 30), /when:30d$/); assert.match(N.googleQuery({ text: 'x' }, 24 * 800), /after:\d{4}-\d\d-\d\d$/);
  assert.deepEqual(N.googleSearches({ type: 'place', ids: { lat: 1, lon: 2 }, text: '1, 2', spanHours: 24 }), []);
});
test('Names are searched as exact phrases, ships with ship words, legal endings dropped', () => {
  assert.deepEqual(N.newsWordings({ type: 'company', ids: { name: 'Acme Holdings, Inc.' }, text: '' }).map((w) => w.text), ['Acme Holdings']);
  assert.match(N.googleQuery(N.newsWordings({ type: 'vessel', ids: { name: 'Grace' }, text: 'MV Grace' })[0], 72), /^"Grace" \(ship OR vessel/);
  assert.match(N.googleQuery(N.newsWordings({ type: 'vessel', ids: { imo: '9540273' }, text: '9540273' })[0], 72), /^\("IMO 9540273" OR "9540273"\)/);
  assert.deepEqual(N.newsWordings({ type: 'aircraft', ids: { hex: 'ae1234' }, text: 'x' }), []);
});
test('Google News search: a failed Spanish edition is named, old items are left out, total failure throws', async () => {
  const span = { spanHours: HOURS('2026-12-01T00:00:00Z') }; const c = byId(N, 'google-news');
  const r = await c.search(topic('Cuba blackout', span), fakeCtx((u) => (/es-419/.test(u) ? fail() : text('a-google-news.xml'))));
  assert.equal(r.items.length, 3); assert.match(r.note, /Spanish search failed/); assert.match(r.note, /1 older result was left out/); assert.equal(r.items.at(-1).time, null);
  await assert.rejects(c.search(topic('Cuba blackout'), fakeCtx(() => fail('rate-limited', 429))), bad('rate-limited'));
});
test('GDELT: seen time is labelled indexed, missing dates stay empty', () => {
  const rows = N.parseGdelt(text('a-gdelt.json')); assert.equal(rows.length, 2); const [a, b] = rows.map((f) => makeItem(C, f));
  assert.equal(a.time, '2026-12-30T14:00:00.000Z'); assert.equal(a.timeKind, 'indexed'); assert.equal(a.title, 'Cuba: power returns to Havana, officials say'); assert.equal(b.time, null); assert.equal(b.lang, 'es'); assert.equal(b.title, 'Apagón en Cuba (última hora)');
});
test('GDELT: throttling, bad wording, empty and broken replies are told apart', () => {
  assert.throws(() => N.parseGdelt('Please limit requests to one every 5 seconds or contact …'), bad('rate-limited'));
  assert.throws(() => N.parseGdelt('The specified phrase is too short.'), bad('bad-input'));
  assert.throws(() => N.parseGdelt('<html>502</html>'), bad('bad-data')); assert.throws(() => N.parseGdelt(''), bad('bad-data')); assert.throws(() => N.parseGdelt('{"status":"x"}'), bad('bad-data')); assert.throws(() => N.parseGdelt('{"articles":[{'), bad('bad-data'));
  assert.deepEqual(N.parseGdelt('{}'), []);
});
test('GDELT: query leaves out words it rejects and reports them; one throttled search does not hide the other', async () => {
  assert.deepEqual(N.gdeltQuery({ text: 'US strike on Díaz-Canel "Coast Guard"' }), { query: 'strike "Díaz Canel" "Coast Guard"', dropped: ['US', 'on'] });
  assert.equal(N.gdeltSpan(6), '6h'); assert.equal(N.gdeltSpan(24 * 7), '7d'); assert.equal(N.gdeltSpan(24 * 365), '3months');
  const c = byId(N, 'gdelt'); let n = 0; const ctx = fakeCtx(() => { n += 1; return n === 1 ? text('a-gdelt.json') : 'Please limit requests to one every 5 seconds'; });
  const r = await c.search(topic('Cuba blackout'), ctx); assert.equal(r.items.length, 2); assert.match(r.note, /Spanish search failed: GDELT throttled/); assert.ok(ctx.calls.every((x) => x.opts.noStore && x.opts.retries === 0));
  await assert.rejects(c.search(topic('Venezuela oil', { variants: [{ lang: null, text: 'Venezuela oil' }] }), fakeCtx(() => text('a-gdelt.json'))), bad('rate-limited')); // still cooling down
});
test('Publisher feeds: matching, single-subject outlets and failed feeds by name', async () => {
  const w = (t) => [{ lang: null, text: t }];
  assert.ok(N.feedMatch('Nationwide blackout hits Cuba again', w('Cuba blackout'))); assert.ok(!N.feedMatch('Cuba wins at baseball', w('Cuba blackout'))); assert.ok(N.feedMatch('Apagón general en la isla', w('Cuba blackout'), ['cuba']));
  assert.ok(!N.feedMatch('Grace Jones on tour', N.newsWordings({ type: 'vessel', ids: { name: 'Grace' } }))); assert.ok(N.feedMatch('Tanker Grace seized', N.newsWordings({ type: 'vessel', ids: { name: 'Grace' } })));
  assert.ok(N.mentions('Protests in Cuba', ['cuba'])); assert.ok(!N.mentions('A new incubator opens', ['cuba']));
  const rss = `<rss><channel><title>x</title><item><title>Cuba blackout spreads</title><link>https://www.bbc.co.uk/news/1</link><pubDate>${new Date().toUTCString()}</pubDate></item><item><title>Undated Cuba blackout note</title><link>https://www.bbc.co.uk/news/2</link></item><item><title>Football</title><link>https://www.bbc.co.uk/news/3</link></item></channel></rss>`;
  const r = await byId(N, 'desk-feeds').search(topic('Cuba blackout'), fakeCtx((u) => (/bbci/.test(u) ? rss : fail('offline'))));
  assert.equal(r.items.length, 2); assert.equal(r.items[1].time, null); assert.match(r.note, new RegExp(`${WORLD_FEEDS.length - 1} of ${WORLD_FEEDS.length} feeds did not answer: .*UN News`));
  await assert.rejects(byId(N, 'desk-feeds').search(topic('Cuba'), fakeCtx(() => fail('offline'))), bad('offline'));
});
test('Guardian: live page warning, missing date, refusal and wrong shape', () => {
  const { rows, total } = N.parseGuardian(json('a-guardian.json')); assert.equal(total, 134); assert.match(rows[0].caution, /live page/); assert.equal(makeItem(C, rows[0]).summary, 'Latest updates'); assert.equal(rows[1].time, null);
  assert.throws(() => N.parseGuardian({ response: { status: 'error', message: 'Invalid key' } }), /Invalid key/); assert.throws(() => N.parseGuardian({}), bad('bad-data'));
  assert.equal(N.guardianQuery({ text: 'strike on the Havana shipyard' }), 'strike AND Havana AND shipyard');
});
test('Fact-checks: rating, exact claim and missing dates', () => {
  const [a, b] = N.parseFactChecks(json('a-factcheck.json')).map((f) => makeItem(C, f));
  assert.equal(a.kind, 'factcheck'); assert.equal(fact(a, 'Rating'), 'False'); assert.match(a.summary, /Claim checked: “Video shows an explosion.*Rating by AFP Fact Check: False\./); assert.equal(a.time, '2026-12-29T00:00:00.000Z'); assert.equal(a.dateOnly, true);
  assert.equal(b.time, null); assert.equal(fact(b, 'Rating'), 'No rating given'); assert.deepEqual(N.parseFactChecks({}), []);
  assert.throws(() => N.parseFactChecks({ error: { code: 429, message: 'Quota' } }), bad('rate-limited')); assert.throws(() => N.parseFactChecks({ items: [] }), bad('bad-data')); assert.throws(() => N.parseFactChecks([]), bad('bad-data'));
});
test('Wikipedia: order, edit time, no hits and refusal', () => {
  const rows = N.parseWikiSearch(json('a-wikipedia-search.json')); assert.equal(rows[0].title, '2024–2026 Cuba blackouts'); assert.equal(rows[0].timeKind, 'updated'); assert.equal(rows[1].time, null);
  assert.deepEqual(N.parseWikiSearch({ batchcomplete: true }), []); assert.throws(() => N.parseWikiSearch({ error: { code: 'ratelimited', info: 'Slow down' } }), bad('rate-limited')); assert.throws(() => N.parseWikiSearch({}), bad('bad-data'));
});
test('Wikipedia current events: categories, nesting and cited sources', () => {
  const ev = N.parseCurrentEvents(text('a-current-events.txt')); assert.equal(ev.length, 3);
  assert.equal(ev[0].category, 'Armed conflicts and attacks'); assert.equal(ev[0].topic, 'Example war > Example offensive'); assert.equal(ev[0].text, 'Twelve people are killed in a strike on Example City, the Defence Ministry says.'); assert.deepEqual(ev[0].sources.map((s) => s.label), ['Reuters', 'AP']);
  assert.equal(ev[1].topic, 'Example war'); assert.equal(ev[1].sources[0].label, 'BBC News'); assert.equal(ev[2].category, 'Disasters and accidents'); assert.equal(ev[2].text, 'Cuba\'s grid collapses again.');
  const page = N.parseEventsReply({ query: { pages: [{ title: 'Portal:Current events/2026 December 30', revisions: [{ slots: { main: { content: text('a-current-events.txt') } } }] }, { title: 'Portal:Current events/2027 January 1', missing: true }] } });
  assert.equal(page.length, 1); assert.equal(page[0].date, '2026-12-30'); assert.equal(N.eventsPage(new Date('2026-12-31T05:00:00Z')), 'Portal:Current events/2026 December 31'); assert.deepEqual(N.parseCurrentEvents(''), []); assert.throws(() => N.parseEventsReply({}), bad('bad-data'));
});
test('The contact address is sent only when the user has filled it in', () => {
  assert.match(N.contactHeaders({ getKey: () => '' })['user-agent'], /personal local dashboard/); assert.equal(N.contactHeaders({ getKey: () => 'me@example.org\r\nx: y' })['user-agent'], 'SituationDesk/1.0 (me@example.orgx: y)');
});

// ---------- social ----------
test('Bluesky: server time is shown, a different claimed time is flagged', () => {
  const { rows, adult } = S.parseBluesky(json('a-bluesky.json')); assert.equal(adult.length, 1); const [a, b] = rows.map((f) => makeItem(C, f));
  assert.equal(a.time, '2026-12-31T02:00:03.000Z'); assert.equal(a.timeKind, 'posted'); assert.equal(a.url, 'https://bsky.app/profile/reporter.example/post/3kabc'); assert.equal(a.caution, null); assert.equal(a.links[0].url, 'https://www.example.org/story');
  assert.match(b.caution, /2026-12-01 00:00 UTC/); assert.match(b.url, /did:plc:def/); assert.deepEqual(S.parseBluesky({ posts: [] }).rows, []); assert.throws(() => S.parseBluesky({ error: 'x' }), bad('bad-data')); assert.equal(S.parseBluesky({ posts: [{ uri: 'at://a/b/c', author: { did: 'd', handle: 'h.x' }, record: {} }] }).rows[0].time, null);
});
test('Bluesky: tokens go only to Bluesky servers', () => {
  const doc = (u) => ({ service: [{ id: '#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: u }] });
  assert.equal(S.sessionServer(doc('https://morel.us-east.host.bsky.network')), 'https://morel.us-east.host.bsky.network');
  for (const u of ['https://evil.example', 'http://bsky.social', 'https://host.bsky.network.evil.example', 'nonsense', undefined]) assert.equal(S.sessionServer(doc(u)), 'https://bsky.social');
  assert.equal(S.cleanHandle('@name'), 'name.bsky.social'); assert.equal(S.cleanHandle('name.example'), 'name.example'); assert.throws(() => S.parseSession({}), bad('bad-data'));
});
test('Bluesky: signs in once, renews an expired session, and explains a wrong password', async () => {
  S.resetBlueskySession(); const c = byId(S, 'bluesky'); const keys = { BLUESKY_HANDLE: 'name', BLUESKY_APP_PASSWORD: 'abcd-efgh' }; let logins = 0, renewals = 0; let expired = false;
  const ctx = fakeCtx((u, o) => {
    if (/createSession/.test(u)) { logins += 1; assert.equal(JSON.parse(o.body).identifier, 'name.bsky.social'); return { accessJwt: 'a1', refreshJwt: 'r1', didDoc: { service: [{ id: '#atproto_pds', serviceEndpoint: 'https://x.host.bsky.network' }] } }; }
    if (/refreshSession/.test(u)) { renewals += 1; assert.equal(o.headers.authorization, 'Bearer r1'); return { accessJwt: 'a2', refreshJwt: 'r2', didDoc: {} }; }
    if (expired && o.headers.authorization === 'Bearer a1') fail('blocked', 401); assert.equal(o.headers['atproto-proxy'], 'did:web:api.bsky.app#bsky_appview'); return json('a-bluesky.json');
  }, keys);
  const r = await c.search(topic('Cuba blackout'), ctx); assert.equal(logins, 1); assert.equal(r.items.length, 2); assert.equal(ctx.calls.filter((x) => /searchPosts/.test(x.url)).length, 2); assert.match(r.note, /1 adult post was left out/);
  expired = true; await c.search(topic('Cuba blackout'), ctx); assert.equal(logins, 1); assert.equal(renewals, 1);
  S.resetBlueskySession(); await assert.rejects(c.search(topic('Cuba'), fakeCtx(() => fail('blocked', 401), keys)), /did not accept the handle or app password/);
  S.resetBlueskySession(); await assert.rejects(c.search(topic('Cuba'), fakeCtx(() => fail('rate-limited', 429), keys)), bad('rate-limited')); let asked = 0; await assert.rejects(c.search(topic('Cuba'), fakeCtx(() => { asked += 1; return {}; }, keys)), bad('rate-limited')); assert.equal(asked, 0); S.resetBlueskySession();
});
test('Telegram: own text only, views, forwards, edits and missing times', () => {
  const { channel, posts } = S.parseTelegram(text('a-telegram.html')); assert.equal(channel, 'Example Channel'); assert.deepEqual(posts.map((p) => p.id), ['101', '102', '104']);
  assert.equal(posts[0].text, 'Apagón en La Habana : la UNE informa & explica. Dentro Fin del texto.'); assert.ok(!/replied/.test(posts[0].text)); assert.equal(posts[0].time, '2026-12-31T10:00:05+00:00'); assert.equal(posts[0].views, 12400); assert.equal(posts[0].edited, true);
  assert.equal(posts[1].forwardedFrom, 'Other Channel'); assert.equal(posts[1].media, 'Video'); assert.equal(posts[1].text, ''); assert.equal(posts[1].time, '2026-12-31T11:30:00+00:00'); assert.equal(posts[1].edited, false); assert.equal(posts[2].time, null);
  assert.deepEqual(S.parseTelegram('<div class="tgme_channel_info"></div>').posts, []); assert.throws(() => S.parseTelegram('<div class="tgme_page"></div>'), /no public preview/); assert.throws(() => S.parseTelegram(''), bad('bad-data'));
});
test('Telegram: right channels for the place, right language, failures named', async () => {
  const names = S.channelsFor({ feeds: [{ name: 'Mine', url: 'https://t.me/s/my_channel' }, { name: 'Web', url: 'https://x.example/feed' }] }, ['CU']).map((c) => c.handle); assert.deepEqual(names.slice(0, 3), ['my_channel', 'presidenciaCuba', 'cubadebate']); assert.ok(!names.includes('rybar')); assert.ok(!names.includes('feed'));
  const ctx = fakeCtx((u) => (/cubadebate/.test(u) ? text('a-telegram.html') : /presidencia/.test(u) ? fail('timeout') : '<div class="tgme_channel_info"></div>')); const span = HOURS('2026-12-30T00:00:00Z');
  const r = await byId(S, 'telegram').search(topic('Havana blackout', { spanHours: span }), ctx); assert.equal(r.items.length, 1); assert.equal(r.items[0].kind, 'social'); assert.equal(fact(r.items[0], 'Channel run by'), 'Cuban state media'); assert.match(r.note, /No reply from Presidency of Cuba/); assert.match(decodeURIComponent(ctx.calls.find((x) => /cubadebate/.test(x.url)).url), /apagón/); assert.match(decodeURIComponent(ctx.calls.find((x) => /OSINTdefender/.test(x.url)).url), /blackout/);
  const local = await byId(S, 'telegram').search(topic('Cuba blackout', { spanHours: span }), ctx); assert.equal(local.items.length, 1); assert.equal(S.channelQuery({ where: ['CU'] }, 'Cuba apagón'), 'apagón'); assert.equal(S.channelQuery({ where: ['CU'] }, 'Cuba'), 'Cuba');
  const ua = await byId(S, 'telegram').search(topic('Kyiv attack', { place: { country: 'UA' }, variants: [{ lang: null, text: 'Kyiv attack' }] }), fakeCtx(() => '<div class="tgme_channel_info"></div>')); assert.match(ua.note, /post in Ukrainian and Russian/);
});

// ---------- air ----------
test('Aircraft: times come from the reply, old positions and emergencies are marked', () => {
  const rows = A.parseAircraft(json('a-adsb.json')); assert.equal(rows.length, 4); const [baw, c17, tisb, cub] = rows.map((a) => makeItem(C, A.aircraftFields(a, ['adsb.fi'])));
  assert.equal(baw.time, '2024-10-27T03:33:18.923Z'); assert.equal(baw.timeKind, 'observed'); assert.equal(fact(baw, 'Altitude'), '35,000 ft (10,668 m)'); assert.equal(fact(baw, 'Speed'), '452 kt (838 km/h)'); assert.equal(fact(baw, 'Track'), '83°'); assert.equal(fact(baw, 'Last seen'), '1 second ago'); assert.equal(baw.title, 'BAW123 · B738');
  assert.equal(fact(c17, 'Position seen'), '12 seconds ago'); assert.equal(fact(c17, 'Marked as'), 'military'); assert.equal(c17.severity, 'warning'); assert.match(c17.caution, /set by mistake.*lost reliable GPS/); assert.equal(fact(c17, 'Climb'), 'Descending 1,200 ft a minute'); assert.match(fact(c17, 'Squawk'), /emergency code/);
  assert.equal(tisb.lat, null); assert.equal(fact(tisb, 'Position seen'), 'No position received'); assert.equal(fact(tisb, 'Altitude'), 'On the ground'); assert.match(tisb.caution, /temporary radar address/);
  assert.match(cub.approx, /no longer being received/); assert.equal(fact(cub, 'Position seen'), '67 minutes ago'); assert.equal(cub.time, '2024-10-27T02:26:40.123Z');
  assert.equal(A.parseAircraft({ aircraft: [{ hex: 'abcdef', lat: 1, lon: 2 }] })[0].posTime, null); assert.deepEqual(A.parseAircraft({ ac: [], now: 1 }), []); assert.throws(() => A.parseAircraft({ msg: 'x' }), bad('bad-data')); assert.equal(A.parseAircraft({ now: 1730000000, ac: [{ hex: 'abcdef', lat: 1, lon: 2, seen_pos: 0 }] })[0].posTime, '2024-10-27T03:33:20.000Z');
});
test('Aircraft: identifiers and merging of two networks', () => {
  assert.deepEqual(A.aircraftKey({ name: 'n123ab' }), { by: 'reg', value: 'N123AB' }); assert.deepEqual(A.aircraftKey({ name: 'CU-T1234' }), { by: 'reg', value: 'CU-T1234' }); assert.deepEqual(A.aircraftKey({ name: 'rch 201' }), { by: 'callsign', value: 'RCH201' }); assert.deepEqual(A.aircraftKey({ hex: 'AE1234' }), { by: 'hex', value: 'ae1234' }); assert.equal(A.aircraftKey({ name: 'the presidents plane' }), null);
  const p = (t, lat) => ({ hex: 'aaaaaa', posTime: t, lat, lon: lat }); const m = A.mergeAircraft([{ from: 'x', rows: [p('2026-01-01T00:00:00Z', 1)] }, { from: 'y', rows: [p('2026-01-01T00:01:00Z', 2)] }]); assert.equal(m.length, 1); assert.equal(m[0].a.lat, 2); assert.deepEqual(m[0].from, ['x', 'y']);
});
test('Aircraft: map circles cover the whole area or say they do not', () => {
  const box = [-85.5, 18.8, -73.5, 25.8]; const { tiles, complete } = A.coverTiles(box); assert.ok(complete && tiles.length <= 6);
  const km = (a, b, c, d) => { const r = Math.PI / 180, x = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2; return 12742 * Math.asin(Math.sqrt(x)); };
  for (let lat = box[1]; lat <= box[3]; lat += 0.5) for (let lon = box[0]; lon <= box[2]; lon += 0.5) assert.ok(tiles.some((t) => km(lat, lon, t.lat, t.lon) <= t.nm * 1.852), `${lat},${lon}`);
  assert.equal(A.coverTiles([-83, 22.5, -81.5, 23.8]).tiles.length, 1); assert.equal(A.coverTiles([-180, -90, 180, 90]).complete, false); const line = A.coverTiles([179, -1, -179, 1]).tiles[0]; assert.ok(Math.abs(Math.abs(line.lon) - 180) < 0.01);
});
test('Aircraft: lookup names the network that failed; an empty answer is explained; fallback works', async () => {
  const c = byId(A, 'aircraft'); const q = { type: 'aircraft', ids: { hex: 'ae1234' }, text: 'x' };
  const r = await c.search(q, fakeCtx((u) => (/adsb\.lol/.test(u) ? fail('rate-limited', 429) : json('a-adsb.json')))); assert.match(r.note, /adsb\.lol did not answer/);
  const none = await c.search(q, fakeCtx(() => ({ ac: [], now: 1 }))); assert.equal(none.items.length, 0); assert.match(none.note, /not evidence that none/); await assert.rejects(c.search(q, fakeCtx(() => fail('offline'))), bad('offline'));
  await assert.rejects(c.search({ type: 'aircraft', ids: { name: 'some plane' }, text: 'some plane' }, fakeCtx(() => ({ ac: [] }))), bad('bad-input'));
  const m = byId(A, 'military-air'); const ctx = fakeCtx((u) => (/adsb\.fi/.test(u) ? fail() : json('a-adsb.json'))); const p = await m.panel(CUBA, ctx); assert.equal(p.items.length, 2); assert.match(p.note, /Data from adsb\.lol/); assert.match(p.note, /1 sent no position/);
  assert.equal(m.when({ type: 'topic', text: 'US drones over Cuba', place: CUBA_PLACE }), true); assert.equal(m.when({ type: 'topic', text: 'Cuba baseball', place: CUBA_PLACE }), false); assert.equal(m.when({ type: 'topic', text: 'drones', place: null }), false);
  const no = await m.panel({ bbox: null }, ctx); assert.deepEqual(no.items, []); assert.match(no.note, /no map area/);
});
test('Aircraft register: known, unknown and broken', () => {
  assert.deepEqual(A.parseAdsbdb({ response: 'unknown aircraft' }), { aircraft: null, route: null }); assert.equal(A.parseAdsbdb({ response: { aircraft: { registration: 'N1' } } }).aircraft.registration, 'N1'); assert.throws(() => A.parseAdsbdb({}), bad('bad-data'));
});
test('FAA restrictions: UTC change time, repeats dropped, shapes joined', async () => {
  const rows = A.parseTfrList(json('a-faa-tfr-list.json')); assert.equal(rows.filter((x) => x.id === '6/2793').length, 1); assert.equal(rows[0].changed, '2026-12-11T21:51:00Z');
  const shapes = A.parseTfrShapes(json('a-faa-tfr-shapes.json')); assert.deepEqual(shapes.get('6/2793'), [-80.6, 26.2, -79.4, 27.2]); assert.equal(shapes.has('6/2789'), false);
  assert.throws(() => A.parseTfrList({ error: 1 }), bad('bad-data')); assert.throws(() => A.parseTfrShapes({}), bad('bad-data')); assert.throws(() => A.parseTfrList([]), bad('bad-data')); assert.equal(A.parseTfrList([{ notam_id: '6/1' }])[0].changed, null);
  const c = byId(A, 'faa-tfr'); const r = await c.panel(CUBA, fakeCtx((u) => json(/geoserver/.test(u) ? 'a-faa-tfr-shapes.json' : 'a-faa-tfr-list.json'))); assert.equal(r.items.length, 1); assert.equal(r.items[0].approx, 'Centre of the restricted area'); assert.equal(r.items[0].url, 'https://tfr.faa.gov/tfr3/?page=detail_6_2793'); assert.match(r.note, /1 of 5 current restrictions/);
  const half = await c.panel(CUBA, fakeCtx((u) => (/geoserver/.test(u) ? fail() : json('a-faa-tfr-list.json')))); assert.equal(half.items.length, 5); assert.match(half.note, /map shapes did not load/); await assert.rejects(c.panel(CUBA, fakeCtx((u) => (/geoserver/.test(u) ? json('a-faa-tfr-shapes.json') : fail()))), bad());
});
test('FAA airport status: kinds, partial closures, quiet day and wrong page', async () => {
  const { updated, rows } = A.parseDelays(parseXML(text('a-faa-status.xml'))); assert.match(updated, /^Wed Nov 25/); assert.deepEqual(rows.map((x) => [x.code, x.what]), [['DCA', 'Ground delay'], ['MIA', 'Ground stop'], ['EWR', 'Departure delays'], ['LAS', 'Closed to some aircraft'], ['PNS', 'Airport closed']]); assert.ok(rows[3].caution);
  assert.deepEqual(A.parseDelays(parseXML('<AIRPORT_STATUS_INFORMATION><Update_Time/></AIRPORT_STATUS_INFORMATION>')).rows, []); assert.throws(() => A.parseDelays(parseXML('<html/>')), bad('bad-data'));
  const p = await byId(A, 'faa-delays').panel(CUBA, fakeCtx(() => text('a-faa-status.xml'))); assert.equal(p.items[0].time, '2026-11-25T19:01:09.000Z'); assert.equal(p.items[0].severity, 'warning');
});

// ---------- sea ----------
test('Ships: position age, no position, and navigation marks left out', () => {
  const { ships, truncated, credits } = M.parseShips(json('a-openwaters.json')); assert.equal(ships.length, 2); assert.equal(truncated, true); const now = Date.parse('2026-08-20T19:40:04Z'); const [a, b] = ships.map((s) => makeItem(C, M.shipFields(s, credits, now)));
  assert.equal(a.time, '2026-08-20T19:10:04.000Z'); assert.equal(a.timeKind, 'observed'); assert.equal(fact(a, 'Position age'), '30 minutes ago'); assert.equal(fact(a, 'Track'), '237°'); assert.match(fact(a, 'Data from'), /Open Waters/); assert.equal(b.lat, null); assert.equal(b.time, null); assert.equal(fact(b, 'Position age'), 'No position received'); assert.equal(fact(b, 'Flag'), 'Cuba');
  const old = makeItem(C, M.shipFields(ships[0], [], now + 5 * 864e5)); assert.match(old.caution, /may be anywhere now/); assert.match(old.approx, /5 days ago/); assert.throws(() => M.parseShips({ error: 'x' }), bad('bad-data')); assert.deepEqual(M.parseShips({ features: [] }).ships, []);
});
test('Ships: area limits, receiver check, age limit always sent', async () => {
  assert.deepEqual(M.shipBoxes([-85.5, 18.8, -73.5, 25.8]), { boxes: ['18.8,-85.5,25.8,-73.5'], trimmed: false }); const big = M.shipBoxes([-100, 0, -40, 40]); assert.ok(big.trimmed); const [s, w, n, e] = big.boxes[0].split(',').map(Number); assert.ok((n - s) * (e - w) <= 100); assert.equal(M.shipBoxes([178, -2, -178, 2]).boxes.length, 2);
  const st = [{ bbox: [24, -82, 26, -79], last_seen: '2026-12-31T00:00:00Z' }, { bbox: [59, 10, 60, 11], last_seen: '2026-12-31T00:00:00Z' }, { bbox: [24, -82, 26, -79], last_seen: '2026-12-01T00:00:00Z' }]; assert.equal(M.stationsNear(st, [-85, 19, -74, 25], Date.parse('2026-12-31T12:00:00Z')), 1); assert.throws(() => M.stationsNear({}, [0, 0, 1, 1]), bad('bad-data'));
  const ctx = fakeCtx((u) => (/stations/.test(u) ? [] : { type: 'FeatureCollection', features: [] })); const r = await byId(M, 'openwaters').panel(CUBA, ctx); assert.match(r.note, /No volunteer receiver/); assert.match(r.note, /not evidence that none/); assert.ok(ctx.calls.filter((x) => /vessels/.test(x.url)).every((x) => /max_age=/.test(x.url)));
  const name = await byId(M, 'openwaters').search({ type: 'vessel', ids: { name: 'Cerulean' }, text: 'x' }, fakeCtx(() => json('a-openwaters.json'))); assert.equal(name.items[0].score, 1); assert.match(name.items[0].caution, /share a name/);
  const imo = await byId(M, 'openwaters').search({ type: 'vessel', ids: { imo: '9540273' }, text: 'x' }, fakeCtx(() => fail())); assert.match(imo.note, /cannot look up an IMO/);
  const linked = await byId(M, 'openwaters').search({ type: 'vessel', ids: { imo: '9540273' }, text: 'x' }, fakeCtx((u) => json(/globalfishing/.test(u) ? 'a-gfw-vessels.json' : 'a-openwaters.json'), { GFW_TOKEN: 't' })); assert.deepEqual(linked.items.map((i) => fact(i, 'MMSI')), ['323000001']); assert.match(linked.note, /links IMO 9540273 to MMSI 323000001/);
  assert.match((await byId(M, 'openwaters').panel({ bbox: [-125, 24, -66.5, 49.5] }, fakeCtx(() => fail()))).note, /too large/);
  await assert.rejects(byId(M, 'openwaters').panel(CUBA, fakeCtx(() => fail('blocked', 403))), /contact address/);
});
test('Ship history: names, flags and owners over time', async () => {
  const { rows } = M.parseGfwVessels(json('a-gfw-vessels.json')); assert.equal(rows[0].name, 'MAR NUEVO'); assert.deepEqual(rows[0].flags, ['CUB', 'PAN']); assert.deepEqual(rows[0].ids, ['v-new', 'v-old']); assert.equal(rows[0].current, '323000001'); assert.match(rows[0].history.at(-1), /OLD NAME \(2015 to 2021\)/); assert.match(rows[0].owners[0], /Panama \(2022 to 2026\)/); assert.equal(rows[1].to, null); assert.throws(() => M.parseGfwVessels({}), bad('bad-data')); assert.deepEqual(M.parseGfwVessels({ entries: [] }).rows, []);
  const c = byId(M, 'gfw'); const reply = (u) => (/search/.test(u) ? json('a-gfw-vessels.json') : json('a-gfw-events.json')); const ctx = fakeCtx(reply, { GFW_TOKEN: 't' }); const r = await c.search({ type: 'vessel', ids: { imo: '9540273' }, text: '9540273', spanHours: 72 }, ctx);
  assert.equal(r.items[0].kind, 'record'); assert.equal(r.items.filter((i) => i.kind === 'record').length, 1); assert.ok(r.items.some((i) => /called at MATANZAS, Cuba/.test(i.title))); const post = ctx.calls.find((x) => /events/.test(x.url)); assert.deepEqual(JSON.parse(post.opts.body).vessels, ['v-new', 'v-old']);
  const n = await c.search({ type: 'vessel', ids: { name: 'Mar Nuevo' }, text: 'x', spanHours: 72 }, fakeCtx((u) => (/search/.test(u) ? reply(u) : fail()), { GFW_TOKEN: 't' })); assert.equal(n.items[0].kind, 'match'); assert.equal(n.items[0].score, 1); assert.ok(n.items[1].score < 1); assert.match(n.items[0].caution, /Compare the IMO/); assert.match(n.note, /events did not load/);
});
test('Ship events: missing ends and names do not break or invent anything', () => {
  const ev = M.parseGfwEvents(json('a-gfw-events.json'), 'port_visit'); assert.equal(ev.length, 2); const [a, b] = ev.map((f) => makeItem(C, f)); assert.equal(fact(a, 'Lasted'), '2 days'); assert.equal(fact(b, 'Ended'), undefined); assert.equal(b.lat, null); assert.equal(b.title, 'MMSI 323000001 called at a port'); assert.throws(() => M.parseGfwEvents({}, 'gaps'), bad('bad-data')); assert.match(M.parseGfwEvents(json('a-gfw-events.json'), 'gaps')[0].caution, /model/);
});
test('Sea warnings: real memo is read, undated entries stay undated', () => {
  const iv = M.parseMemo(text('a-nga-iv.txt')); assert.equal(iv.asOf, '2026-11-06T14:40:00.000Z'); assert.deepEqual(iv.warnings.map((w) => w.id), ['NAVAREA IV 1070/26', 'NAVAREA IV 227/22']); assert.equal(iv.warnings[0].time, '2026-11-05T21:29:00.000Z'); assert.equal(iv.warnings[0].ends, '2026-11-07T00:01:00.000Z'); assert.equal(iv.warnings[1].time, null); assert.deepEqual(iv.warnings[1].area, ['Western North Atlantic', 'Dominican Republic']); assert.deepEqual(iv.warnings[1].points, [[19.8033, -70.695]]); assert.ok(!/MSGID/.test(iv.warnings[0].text));
  const pac = M.parseMemo(text('a-nga-pac.txt')); assert.deepEqual(pac.warnings.map((w) => w.kind), ['Wreck or obstacle', 'Cable work', 'Security incident', 'Wreck or obstacle']); assert.equal(pac.warnings[3].time, '2024-01-25T15:48:00.000Z'); assert.equal(pac.warnings[2].severity, 'warning');
  assert.throws(() => M.parseMemo('<html>Site under maintenance</html>'), bad('bad-data')); assert.throws(() => M.parseMemo(''), bad('bad-data')); assert.deepEqual(M.parseMemo('NAVAREA IV IN FORCE AS OF 061440Z NOV 26.\n').warnings, []); assert.equal(M.parseDTG('311200Z FEB 26'), null); assert.deepEqual(M.parseSeaPoints('52-10-30S 001-30E'), [[-52.175, 1.5]]);
});
test('Sea warnings: area filter, ended warnings dropped, old list flagged', async () => {
  const c = byId(M, 'nga-warnings'); const ctx = fakeCtx((u) => (/DailyMemIV/.test(u) ? text('a-nga-iv.txt') : fail('timeout'))); const r = await c.panel({ bbox: [-75, 15, -65, 25] }, ctx); assert.deepEqual(r.items.map((i) => i.title), ['Navigation aid or radio change: Western North Atlantic, Dominican Republic']); assert.match(r.note, /dated 2026-11-06/); assert.match(r.note, /Not loaded/);
  assert.equal(c.when({ type: 'topic', text: 'missile test' }), true); assert.equal(c.when({ type: 'topic', text: 'Cuba blackout' }), false);
});

// ---------- conflict ----------
test('ReliefWeb: author shown, missing dates empty, refusal explained', async () => {
  const { rows, total } = K.parseReliefWeb(json('a-reliefweb.json')); assert.equal(total, 120); assert.equal(rows.length, 2); const [a, b] = rows.map((f) => makeItem(C, f)); assert.equal(fact(a, 'Written by'), 'OCHA'); assert.equal(a.dateOnly, true); assert.equal(b.time, null); assert.throws(() => K.parseReliefWeb({ error: { message: 'Nope' } }), /Nope/); assert.deepEqual(K.parseReliefWeb({ data: [], totalCount: 0 }).rows, []);
  const c = byId(K, 'reliefweb'); const ctx = fakeCtx(() => json('a-reliefweb.json'), { RELIEFWEB_APPNAME: 'x' }); const r = await c.search({ type: 'place', text: 'Cuba', ids: {}, place: CUBA_PLACE, spanHours: 24 * 3650 }, ctx); assert.equal(JSON.parse(ctx.calls[0].opts.body).filter.conditions[1].value, 'cub'); assert.match(r.note, /newest 50 of 120/); await assert.rejects(c.search(topic('Cuba'), fakeCtx(() => fail('blocked', 403), { RELIEFWEB_APPNAME: 'x' })), /approved/);
});
test('UCDP: provisional data marked, unpublished months tolerated, unfiltered replies refused', async () => {
  const rows = K.parseUcdp(json('a-ucdp.json'), true); const [a, b] = rows.map((r) => makeItem(C, r.item)); assert.equal(a.title, 'Gang A and Gang B, Port-au-Prince city'); assert.equal(fact(a, 'Deaths, best estimate'), '7'); assert.equal(fact(a, 'Status'), 'Provisional'); assert.equal(b.time, null); assert.equal(b.lat, null); assert.equal(fact(b, 'Deaths, best estimate'), '0'); assert.throws(() => K.parseUcdp({}), bad('bad-data')); assert.deepEqual(K.parseUcdp({ Result: [] }), []);
  assert.deepEqual(K.ucdpMonths(new Date('2027-01-05T00:00:00Z'), 2), ['26.0.12', '26.0.11']); const c = byId(K, 'ucdp'); const q = (cc, name) => ({ type: 'place', text: name, ids: {}, spanHours: 72, place: { country: cc, name } });
  const r = await c.search(q('HT', 'Haiti'), fakeCtx((u) => (/\.0\./.test(u) ? fail('not-found', 404) : json('a-ucdp.json')), { UCDP_TOKEN: 't' })); assert.equal(r.items.length, 2); assert.match(r.note, /about 7 deaths/); await assert.rejects(c.search(q('CU', 'Cuba'), fakeCtx(() => json('a-ucdp.json'), { UCDP_TOKEN: 't' })), /did not limit its reply/); await assert.rejects(c.search(q('CU', 'Cuba'), fakeCtx(() => fail('blocked', 401), { UCDP_TOKEN: 't' })), bad('blocked'));
});
test('Ukraine alerts: Kyiv time converted; stale, partial and empty lists are never read as calm', () => {
  // Constructed from the reply shape of https://ubilling.net.ua/aerialalerts/
  const names = ['Вінницька область', 'Івано-Франківська область', 'м. Київ', ...Array.from({ length: 21 }, (_, i) => `Область ${i}`)]; const make = (o = {}) => ({ cachedat: '2026-12-11 19:59:00', states: Object.fromEntries(names.map((n) => [n, { alertnow: false, changed: '2026-12-11 12:00:00' }])), ...o }); const now = Date.parse('2026-12-11T18:00:00Z');
  const on = make(); on.states['Івано-Франківська область'] = { alertnow: true, changed: '2026-12-11 19:15:00' }; on.states['м. Київ'] = { alertnow: true }; const r = K.parseUkraineAlerts(on, now); assert.equal(r.asOf, '2026-12-11T17:59:00.000Z'); assert.deepEqual(r.active.map((a) => [a.region, a.since]), [['Ivano-Frankivsk region', '2026-12-11T17:15:00.000Z'], ['Kyiv city', null]]); assert.deepEqual(K.parseUkraineAlerts(make(), now).active, []);
  for (const x of [null, {}, make({ states: {} }), make({ states: { a: { alertnow: false } } }), make({ cachedat: undefined }), make({ cachedat: '2026-12-11 18:00:00' })]) assert.throws(() => K.parseUkraineAlerts(x, now), bad('bad-data'));
  assert.equal(K.kyivISO('2026-07-01 12:00:00'), '2026-07-01T09:00:00.000Z');
});
test('A bug in one part is reported as a failed part, not hidden', async () => {
  const log = console.error; console.error = () => {}; try { const { ok, failed } = await N.settle([{ label: 'A', run: async () => 1 }, { label: 'B', run: async () => { throw new TypeError('x'); } }]); assert.equal(ok.length, 1); assert.match(N.failedNote(failed), /^B failed: The reply could not be read/); await assert.rejects(N.settle([{ label: 'B', run: async () => { throw new TypeError('x'); } }]), bad('bad-data')); } finally { console.error = log; }
});
