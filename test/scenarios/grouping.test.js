// Labelled headline pairs: 1 = same event, 0 = different events. All constructed.
// Merging different events overstates confirmation, so the limit on wrong merges is the tighter one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeItem } from '../../server/item.js';
import { analyze } from '../../server/analyze.js';

const PAIRS = [
['Havana shipyard strike',1,'US military strikes Havana naval shipyard, Pentagon confirms','US strikes Havana shipyard in Cuba: everything we know'],
['Havana shipyard strike',1,'US military strikes Havana naval shipyard, Pentagon confirms','Trump says US strike on Havana shipyard destroyed Cuba drone and missile program'],
['Havana shipyard strike',1,'US military strikes Havana naval shipyard, Pentagon confirms','Ataque de Estados Unidos contra el astillero de La Habana deja un herido'],
['Cuba blackout',1,'Cuba hit by nationwide blackout after power grid collapses','Cuba suffers total electric grid collapse, leaving island without power'],
['Cuba blackout',1,'Cuba hit by nationwide blackout after power grid collapses','Apagón nacional en Cuba tras colapso del sistema eléctrico'],
['bridge collapse Baltimore',1,'Baltimore bridge collapses after ship hits it','Cargo ship crashes into Baltimore Key Bridge, causing collapse'],
['Microsoft outage',1,'Microsoft Teams and Outlook down in global outage','Microsoft says it is investigating outage affecting Teams, Outlook users'],
['earthquake Chile',1,'Magnitude 7.1 earthquake hits northern Chile','Strong quake of 7.0 magnitude shakes northern Chile, no damage reported'],
['Fed rate cut',1,'Fed cuts interest rates by quarter point','Federal Reserve lowers rates a quarter point, signals pause'],
['Ukraine drone strike',0,'Russian drone strike on Kharkiv kills three','Russian drone strike on Odesa port injures five'],
['Ukraine drone strike',0,'Russian drone strike on Kharkiv kills three','Ukraine drone strike sets Russian oil refinery ablaze'],
['Cuba oil tanker',0,'Russian tanker carrying oil arrives in Cuba','US Coast Guard seizes tanker carrying Venezuelan oil bound for Cuba'],
['Cuba sanctions',0,'US imposes new sanctions on Cuba military conglomerate','UN votes to condemn US embargo and sanctions on Cuba'],
['Cuba sanctions',0,'Treasury sanctions Cuban officials over protest crackdown','US imposes new sanctions on Cuba military conglomerate GAESA'],
['shooting Texas',0,'Two dead in shooting at Austin Texas nightclub','Police: four injured in Dallas Texas mall shooting'],
['Israel Gaza strike',0,'Israeli strike on Gaza school kills 20','Israeli strike on Gaza hospital kills 12'],
['Havana strike video',0,'Video of fiery street does not show Havana after US strike','US strike on Havana shipyard leaves one hurt, video shows'],
['earthquake Indonesia',0,'Magnitude 6.0 earthquake strikes off Java, Indonesia','Magnitude 5.1 earthquake strikes Sumatra, Indonesia'],
['Trump tariffs China',0,'Trump raises tariffs on China to 60 percent','China retaliates to Trump tariffs with rare earth export curbs'],
['Boeing crash',0,'Boeing 737 crashes in India, 100 feared dead','Boeing shares fall after crash report on 737'],
['CVE Fortinet',0,'Fortinet warns of exploited FortiWeb zero-day','Fortinet patches critical FortiOS flaw'],
];
const make = (t, i) => makeItem({ id: 't', name: 'T' }, { kind: 'article', title: t, url: `https://o${i}.example/a${i}`, time: `2026-12-30T0${i}:00:00Z`, timeKind: 'published', outletName: `O${i}`, allowFuture: true });

test('grouping: few wrong merges, and missed merges are offered as possibly the same event', () => {
  const wrongMerge = []; const lost = [];
  for (const [q, same, a, b] of PAIRS) {
    const r = analyze([make(a, 1), make(b, 2)], q); const merged = r.stories.length === 1;
    if (merged && !same) wrongMerge.push(a);
    if (!merged && same && !r.stories[0].related.stories.length) lost.push(a);
  }
  assert.ok(wrongMerge.length <= 2, wrongMerge.join('\n')); assert.ok(lost.length <= 1, lost.join('\n'));
});
