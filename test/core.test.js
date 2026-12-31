import test from 'node:test';
import assert from 'node:assert/strict';
import { detect, imoValid } from '../server/entity.js';
import { toSpanish, variants } from '../server/languages.js';
import { weekdayErrors, extractPage } from '../server/pagecheck.js';
import { makeItem, markSuperseded } from '../server/item.js';
import { isPrivateAddress, assertPublicURL, redact } from '../server/fetcher.js';
import { parseFeed } from '../server/feeds.js';
import { checkCitations, formatEvidence } from '../server/ai.js';
import { cleanText, toISO } from '../server/util.js';

test('query detection', () => {
  const t = (s) => detect(s).type;
  assert.equal(t('CVE-2026-149566'), 'cve'); assert.equal(t('IMO 9540273'), 'vessel'); assert.ok(imoValid('9540273')); assert.ok(!imoValid('9540274'));
  assert.equal(t('Havana shipyard strike F-35 casualties'), 'topic'); assert.equal(t('1:26-cv-09608'), 'docket'); assert.equal(t('cubadebate.cu'), 'domain'); assert.equal(t('MV Grace'), 'vessel'); assert.equal(t('2026-12-28'), 'topic');
});
test('Spanish wording keeps names and is only used where it helps', () => {
  assert.equal(toSpanish('Cuba blackout'), 'Cuba apagón'); assert.equal(toSpanish('Havana shipyard strike casualties'), 'La Habana astillero ataque víctimas'); assert.equal(toSpanish('GAESA'), null);
  assert.equal(toSpanish('tell us more'), null);
  assert.equal(variants('Tokyo earthquake', { countries: ['JP'] }).length, 1); assert.equal(variants('Cuba earthquake', { countries: ['CU'] })[1].lang, 'es');
});
test('weekday that contradicts the calendar is reported', () => {
  assert.equal(weekdayErrors('The strike on Monday 29 December hit Havana', 2026)[0].actual, 'Tuesday'); assert.equal(weekdayErrors('on Monday, December 28, 2026', 2020).length, 0); assert.equal(weekdayErrors('el lunes 28 de diciembre', 2026).length, 0); assert.equal(weekdayErrors('Sunday 12 people', 2026).length, 0);
});
test('older notices in a chain are superseded', () => {
  const C = { id: 'e', name: 'E' }; const mk = (d) => makeItem(C, { title: d, key: d, series: 'embassy:CU', time: d, kind: 'alert' });
  const r = markSuperseded([mk('2026-12-28T12:00:00Z'), mk('2026-12-30T12:00:00Z')]); assert.equal(r[0].superseded, true); assert.equal(r[1].superseded, false);
});
test('private networks are blocked', async () => {
  for (const ip of ['127.0.0.1', '10.1.1.1', '192.168.0.1', '172.20.0.1', '169.254.169.254', '::1', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '0.0.0.0', '100.64.0.1']) assert.ok(isPrivateAddress(ip), ip);
  for (const ip of ['8.8.8.8', '2606:4700::1111']) assert.ok(!isPrivateAddress(ip), ip);
  for (const u of ['http://localhost/', 'http://127.0.0.1/', 'file:///etc/passwd', 'http://[::1]/', 'http://2130706433/', 'http://a.internal/', 'http://user:pw@example.com/', 'https://example.com:22/']) await assert.rejects(assertPublicURL(u), undefined, u);
});
test('keys never reach messages', () => { assert.equal(redact('https://a.gov/x?api_key=SECRET123&b=1'), 'https://a.gov/x?api_key=[key]&b=1'); });
test('feeds: RSS, Atom, missing dates', () => {
  const r = parseFeed('<?xml version="1.0"?><rss version="2.0"><channel><title>T</title><item><title><![CDATA[A &amp; B <b>x</b>]]></title><link>https://a.com/1</link><pubDate>Mon, 28 Dec 2026 07:10:00 GMT</pubDate></item><item><title>No date</title><link>https://a.com/2</link></item></channel></rss>');
  assert.equal(r.entries[0].title, 'A & B x'); assert.equal(r.entries[0].publishedAt, '2026-12-28T07:10:00.000Z'); assert.equal(r.entries[1].publishedAt, null);
  const a = parseFeed('<feed xmlns="http://www.w3.org/2005/Atom"><title>T</title><entry><title>Z</title><link rel="self" href="https://a.com/s"/><link href="https://a.com/3"/><updated>2026-12-28T07:10:00Z</updated></entry></feed>'); assert.equal(a.entries[0].link, 'https://a.com/3');
  assert.throws(() => parseFeed('<html><body>blocked</body></html>'));
});
test('page extraction reads dates from structured data', () => {
  const p = extractPage('<html lang="en"><head><title>X</title><script type="application/ld+json">{"@type":"NewsArticle","headline":"H","datePublished":"2025-01-31T23:00:00Z","author":{"name":"Ann"}}</script><link rel="canonical" href="https://b.com/1"></head><body><p>Hi</p></body></html>', 'https://a.com/2026/12/28/x');
  assert.equal(p.title, 'H'); assert.equal(p.dates.length, 2); assert.equal(p.author, 'Ann'); assert.equal(p.canonical, 'https://b.com/1');
});
test('AI citations are checked against real evidence', () => {
  const b = checkCitations({ bottom_line: { text: 'x', evidence: ['E1'] }, established: [{ claim: 'a', evidence: ['E9'] }, { claim: 'b', evidence: ['[E2]'] }], claimed: [], disputed: [], unknown: [], next_checks: [] }, 3);
  assert.equal(b.established[0].unsupported, true); assert.deepEqual(b.established[1].evidence, ['E2']); assert.equal(b.unsupported, 1);
  assert.match(formatEvidence([{ title: 'T', outlet: { name: 'Granma', tier: 'statemedia' }, kind: 'article', time: null }]), /\[E1\] T\n.*statemedia.*not given/);
});
test('text cleaning', () => { assert.equal(cleanText('<p>a</p><script>alert(1)</script>&lt;img onerror=x&gt;b'), 'a b'); assert.equal(toISO('nonsense'), null); assert.equal(toISO('2026-12-28 07:00', { assumeUTC: true }), '2026-12-28T07:00:00.000Z'); });
