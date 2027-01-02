// Faults found while following a breaking strike: a group's label must not lend weight to a claim only one member makes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../server/analyze.js';
import { creditIn, outletFor } from '../server/outlets.js';
import { intentOf } from '../server/wording.js';

const ago = (m) => new Date(Date.now() - m * 60e3).toISOString();
const art = (n, domain, title, extra = {}) => ({ id: `i${n}`, kind: 'article', title, summary: '', url: `https://${domain}/${n}`, time: ago(60 - n), timeKind: 'published', source: { id: 'google-news', name: 'Google News' }, outlet: outletFor(domain), facts: [], ...extra });
const WAVE = [
  art(1, 'axios.com', 'Israel tries to assassinate Iran Supreme Leader Mojtaba Khamenei, sources say'),
  art(2, 'timesofindia.indiatimes.com', "Israel tried to assassinate Iran's supreme leader Mojtaba Khamenei during fresh strikes: Report"),
  art(3, 'indianexpress.com', 'Iran Supreme Leader Mojtaba Khamenei targeted in Israel attack: Report'),
  art(4, 'independent.co.uk', "Israel tried to kill Iran's supreme leader Mojtaba Khamenei in major new wave of strikes: report"),
  art(5, 'hungarianconservative.com', 'Iran’s Supreme Leader Mojtaba Khamenei ‘Presumed Dead’ After Israeli Strike'),
];

test('reports passing on another report do not add up to independent confirmation', () => {
  const [story] = analyze(WAVE, '').stories;
  assert.equal(story.independent, 1, story.origins.map((o) => o.name).join()); assert.notEqual(story.status, 'strong');
});

test('the headline of a group is a counted newsroom’s, never one outlet’s stronger claim', () => {
  const [story] = analyze(WAVE, 'Khamenei killed').stories;
  assert.match(story.headline, /tries to assassinate/);
  assert.equal(story.origins.some((o) => o.says && o.tier === 'established'), false, '“tried to kill” is not “killed”');
  assert.equal(story.unasserted, true);
});

test('a question, an attempt or “whether” does not answer that something happened; a plain statement does', () => {
  for (const title of ['Was Khamenei killed?', 'Israel investigating whether Khamenei was killed', 'Israel tried to kill Khamenei', 'Khamenei may have been killed in strike']) {
    assert.equal(analyze([art(1, 'reuters.com', title)], 'Khamenei killed').stories[0].whole, false, title);
  }
  assert.equal(analyze([art(1, 'reuters.com', 'Khamenei killed in Israeli strike, Iran confirms')], 'Khamenei killed').stories[0].whole, true);
  // Asking about the attempt itself is answered by reports of the attempt.
  assert.equal(analyze([art(1, 'reuters.com', 'Israel tried to kill Khamenei')], 'attempt to kill Khamenei').stories[0].unasserted, false);
});

test('unnamed relays alone count once, and a trailing “: Axios” is a credit', () => {
  const alone = analyze([art(2, 'timesofindia.indiatimes.com', 'Iran leader targeted in Mashhad bunker strike: Report'), art(3, 'indianexpress.com', 'Iran leader targeted in strike on Mashhad bunker: Report')], '').stories;
  assert.ok(alone.every((s) => s.independent === 1));
  assert.equal(creditIn('Israel tried to assassinate Iran’s supreme leader: Axios', '', outletFor('zaobao.com.sg')).name, 'Axios');
});

test('attacks bring the connection monitors into the summary', () => {
  assert.ok(intentOf('Iran strikes').includes('conflict')); assert.ok(!intentOf('Iran trade talks').includes('conflict'));
});

test('a claim question is flagged, and each group says which reports make the claim', () => {
  const r = analyze(WAVE, 'Khamenei killed'); assert.equal(r.claim, true); assert.deepEqual(r.stories[0].saying, ['i5']);
  assert.equal(analyze(WAVE, 'Iran strikes').claim, false); assert.equal(analyze(WAVE, 'attempt to kill Khamenei').claim, false);
});
