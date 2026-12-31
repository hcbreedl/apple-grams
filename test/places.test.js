import test from 'node:test';
import assert from 'node:assert/strict';
import { countriesIn, isPlaceName } from '../server/places.js';
import { detect } from '../server/entity.js';
import { variants } from '../server/languages.js';

const first = (t, desk) => countriesIn(t, desk)[0]?.iso2 || null;
test('cities, capitals and nationalities lead to the right country', () => {
  for (const [t, cc] of [['US Embassy Havana security alert', 'CU'], ['CIA assessment Cuban-made drones mainland', 'CU'], ['Java earthquake tsunami', 'ID'], ['Crimea bridge attack', 'UA'], ['Polish border closed', 'PL'], ['Nigerian army', 'NG'], ['South Sudan famine', 'SS'], ['Dominican customs seize diesel', 'DO'], ['huracán en Guantánamo', 'CU']]) assert.equal(first(t), cc, t);
});
test('where it happened beats who did it', () => {
  for (const [t, cc] of [['United States bombs Cuba', 'CU'], ['Israel strikes Iran', 'IR'], ['EEUU ataca Cuba', 'CU'], ['Russian tanker arrives in Cuba', 'CU'], ['Ukraine drones hit Moscow', 'RU']]) assert.equal(first(t), cc, t);
});
test('names and ordinary words are not mistaken for places', () => { for (const t of ['polish the report', 'Michael Jordan', 'American Airlines outage', 'Hamilton musical', 'tell us more']) assert.equal(first(t), null, t); });
test('a bare place name is treated as a place, a sentence is not', () => {
  for (const t of ['Havana', 'La Habana, Cuba', 'Moa, Cuba', 'Kyiv']) assert.ok(isPlaceName(t), t);
  for (const t of ['Strike kills one, Cuba', 'Havana strike', 'Trump', 'Kingston']) assert.ok(!isPlaceName(t), t);
});
test('a ship name ends where ordinary words begin', () => {
  assert.equal(detect('MV Grace fuel Cuba Haina').ids.name, 'Grace'); assert.equal(detect('M/T GLORIA C').ids.name, 'GLORIA C'); assert.equal(detect('Mt Everest avalanche').type, 'topic'); assert.equal(detect('USS Gerald R. Ford deployment').ids.name, 'USS Gerald R. Ford');
});
test('Spanish wordings hold no leftover English, or are not sent', () => {
  const es = (t) => variants(t, { countries: ['CU'] })[1]?.text || null;
  assert.equal(es('Havana shipyard strike casualties'), 'La Habana astillero ataque víctimas'); assert.equal(es('House vote Cuba war powers'), 'votación Cámara de Representantes Cuba poderes de guerra');
  assert.equal(es('judge blocks CFTC stock perpetual futures'), null); assert.equal(es('ataque en La Habana'), null);
});
