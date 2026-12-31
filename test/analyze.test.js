import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze, headline, numbersIn, tokens } from '../server/analyze.js';
import { outletFor } from '../server/outlets.js';
import { makeItem } from '../server/item.js';

const C = { id: 't', name: 'Test' };
const NOW = Date.now();
const art = (title, url, h = 1, extra = {}) => makeItem(C, { kind: 'article', title, url, time: new Date(NOW - h * 3600e3).toISOString(), timeKind: 'published', ...extra });

test('forty copies of one wire story are one origin, not forty', () => {
  const t = 'Cuba power grid collapses, leaving 10 million without electricity';
  const items = [art(t, 'https://apnews.com/a1', 6), ...Array.from({ length: 40 }, (_, i) => art(`${t} - Local Paper ${i}`, `https://paper${i}.example/${i}`, 5))];
  const { stories } = analyze(items, 'Cuba power grid');
  assert.equal(stories.length, 1);
  assert.equal(stories[0].independent, 1);
  assert.equal(stories[0].status, 'single');
  assert.equal(stories[0].copies, 40);
  assert.equal(stories[0].earliest.outlet, 'Associated Press');
});
test('separately written reports from different newsrooms count separately', () => {
  const s = analyze([
    art('Cuba suffers nationwide blackout after power grid collapse', 'https://www.reuters.com/x', 5),
    art('Nationwide blackout hits Cuba as national grid collapses again', 'https://www.bbc.com/x', 4),
    art('Cuba blackout: island without power after grid collapse', 'https://elpais.com/x', 4),
  ], 'Cuba blackout').stories;
  assert.equal(s.length, 1); assert.equal(s[0].independent, 3); assert.equal(s[0].status, 'strong');
});
test('Cuban state outlets are one interested origin', () => {
  const s = analyze([
    art('Díaz-Canel condemns US blockade as fuel shortage worsens in Cuba', 'https://www.granma.cu/1', 5),
    art('Cuba fuel shortage: Díaz-Canel condemns worsening US blockade', 'http://www.cubadebate.cu/2', 5),
  ], 'Cuba fuel shortage').stories;
  assert.equal(s.length, 1); assert.equal(s[0].independent, 0); assert.equal(s[0].status, 'oneside'); assert.equal(s[0].origins.length, 1);
});
test('a report crediting another outlet is not a second origin', () => {
  const s = analyze([
    art('US weighs naval blockade of Cuba, officials say', 'https://www.axios.com/1', 5),
    art('US weighing naval blockade of Cuba, Axios reports', 'https://thehill.com/2', 4),
  ], 'naval blockade Cuba').stories;
  assert.equal(s.length, 1); assert.equal(s[0].independent, 1); assert.equal(s[0].status, 'single');
});
test('Spanish and English reports of one event group together', () => {
  const s = analyze([
    art('Colapso del sistema eléctrico deja a Cuba en apagón total', 'https://www.14ymedio.com/1', 5),
    art('Cuba in total blackout after electric system collapse', 'https://www.reuters.com/2', 4),
  ], 'Cuba blackout').stories;
  assert.equal(s.length, 1);
});
test('conflicting tolls are surfaced with who said what', () => {
  const s = analyze([
    art('Havana hotel explosion kills 22 people', 'https://www.reuters.com/a', 6),
    art('Havana hotel explosion: 46 people killed, officials say', 'https://www.bbc.com/b', 2),
  ], 'Havana hotel explosion').stories;
  assert.equal(s[0].conflicts[0].metric, 'Deaths'); assert.equal(s[0].conflicts[0].low, 22); assert.equal(s[0].conflicts[0].high, 46);
});
test('different events are not merged just because they share a country', () => {
  const s = analyze([
    art('Cuba releases political prisoners after Vatican talks', 'https://www.reuters.com/a', 5),
    art('Magnitude 6.1 earthquake strikes eastern Cuba near Santiago', 'https://www.bbc.com/b', 4),
    art('Cuba baseball team wins opening game in Tokyo', 'https://www.espn.com/c', 4),
  ], 'Cuba').stories;
  assert.equal(s.length, 3);
});
test('satire and republishers never corroborate', () => {
  const s = analyze([art('Cuba annexed by Florida in surprise ceremony', 'https://www.theonion.com/1'), art('Cuba annexed by Florida in a surprise ceremony today', 'https://www.msn.com/2')], 'Cuba annexed Florida').stories;
  assert.equal(s[0].independent, 0);
});
test('missing dates stay missing; future dates are flagged', () => {
  const a = makeItem(C, { title: 'x', url: 'https://bbc.com/1' }); assert.equal(a.time, null);
  const b = makeItem(C, { title: 'x', url: 'https://bbc.com/1', time: new Date(NOW + 864e5).toISOString() }); assert.equal(b.timeSuspect, true);
});
test('number extraction', () => {
  const v = (s) => numbersIn(s).map((n) => `${n.metric}:${n.value}`);
  assert.deepEqual(v('At least 1,200 people were killed'), ['Deaths:1200']);
  assert.deepEqual(v('Three killed, 12 injured in Matanzas'), ['Deaths:3', 'Injured:12']);
  assert.deepEqual(v('Two years after 2024 killed the deal'), []);
  assert.deepEqual(v('M6.1 quake; 5.9-magnitude aftershock'), ['Magnitude:6.1', 'Magnitude:5.9']);
  assert.deepEqual(v('Mueren cinco personas; 14 heridos'), ['Deaths:5', 'Injured:14']);
});
test('headline cleaning', () => {
  assert.equal(headline('UPDATE 2-Cuba grid fails - Reuters', outletFor('reuters.com')), 'Cuba grid fails');
  assert.equal(headline('Cuba grid fails - minister', outletFor('reuters.com')), 'Cuba grid fails - minister', 'only the outlet’s own name is cut');
  assert.ok(tokens('Apagón en La Habana').includes('blackout'));
});
test('mirrors, fiction wikis and unnamed officials', () => {
  const s = analyze([
    art('Cuba severs relations with the United States after shipyard strike', 'https://www.cibercuba.com/1', 5),
    art('After shipyard strike, Cuba severs United States relations', 'https://www.cubaheadlines.com/1', 5),
    art('Cuba severs United States relations after shipyard strike 2026', 'https://hypotheticals.fandom.com/1', 5),
    art('Cuba severs relations with United States after shipyard strike, two U.S. officials say', 'https://www.cnn.com/3', 5),
  ], 'Cuba severs relations').stories;
  assert.equal(s.length, 1); assert.equal(s[0].independent, 2); assert.equal(s[0].anonymous, 1);
});
