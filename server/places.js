// Offline country lookup first (no network); town and street names go to a geocoder connector.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './config.js';
import { fold } from './util.js';

export const COUNTRIES = JSON.parse(fs.readFileSync(path.join(ROOT, 'server', 'countries.json'), 'utf8'));
const byName = new Map();
for (const c of COUNTRIES) for (const n of [c.name, c.es, ...(c.aka || [])].filter(Boolean)) if (n === c.name || !byName.has(fold(n))) byName.set(fold(n), c);

// Cities and regions that are often in the news. Capitals come from the country list.
const CITIES = {
  CU: ['La Habana', 'Habana', 'Guantánamo', 'Guantánamo Bay', 'Santiago de Cuba', 'Matanzas', 'Holguín', 'Camagüey', 'Cienfuegos', 'Pinar del Río', 'Varadero', 'Isla de la Juventud'],
  PS: ['Gaza', 'Gaza Strip', 'Gaza City', 'Rafah', 'Khan Younis', 'West Bank', 'Jenin'], IL: ['Tel Aviv', 'Haifa', 'Eilat'], UA: ['Kiev', 'Crimea', 'Donbas', 'Donetsk', 'Kharkiv', 'Odesa', 'Kherson', 'Zaporizhzhia', 'Lviv'], RU: ['Belgorod', 'Kursk', 'Vladivostok', 'Kaliningrad'],
  TR: ['Istanbul', 'Izmir'], SY: ['Aleppo', 'Idlib', 'Latakia'], IQ: ['Mosul', 'Basra', 'Erbil'], IR: ['Isfahan', 'Natanz', 'Fordow', 'Bushehr', 'Kharg Island', 'Bandar Abbas'], YE: ['Hodeidah', 'Aden'], SA: ['Jeddah', 'Mecca'], AE: ['Dubai'],
  SD: ['Darfur', 'El Fasher', 'Port Sudan'], CD: ['Goma', 'Bukavu'], ET: ['Tigray', 'Amhara'], NG: ['Lagos', 'Kano', 'Maiduguri'], IN: ['Mumbai', 'Kashmir', 'Kolkata', 'Chennai'], PK: ['Karachi', 'Lahore', 'Peshawar', 'Balochistan'], MM: ['Yangon', 'Rakhine', 'Mandalay'],
  CN: ['Shanghai', 'Xinjiang', 'Tibet', 'Shenzhen', 'Wuhan'], JP: ['Osaka', 'Hokkaido', 'Okinawa', 'Fukushima'], ID: ['Java', 'Bali', 'Sumatra', 'Sulawesi', 'Aceh'], PH: ['Mindanao', 'Luzon', 'Cebu'], VN: ['Ho Chi Minh City', 'Saigon'],
  VE: ['Maracaibo', 'La Guaira', 'Puerto Cabello'], CO: ['Medellín', 'Cartagena', 'Catatumbo'], EC: ['Guayaquil'], MX: ['Tijuana', 'Ciudad Juárez', 'Culiacán', 'Cancún', 'Sinaloa', 'Veracruz', 'Guadalajara'], DO: ['Punta Cana', 'Haina'], BR: ['Rio de Janeiro', 'São Paulo'], ES: ['Barcelona', 'Catalonia'], DE: ['Munich', 'Frankfurt'],
};
// Capitals that are also people, other cities or ordinary words. Alone they settle nothing.
const UNCLEAR = new Set(['georgetown', 'kingston', 'hamilton', 'victoria', 'san jose', 'santiago', 'male', 'jamestown', 'washington d.c.', 'the valley', 'stanley', 'douglas', 'castries', 'plymouth', 'nassau', 'san juan', 'american']);
const hints = new Map(); // folded word → [country, weight]; weaker than a country's own name
for (const c of COUNTRIES) for (const [n, w] of [[c.capital, 2], [c.dem, 1]]) { const k = n && fold(n); if (k && k.length > 3 && !UNCLEAR.has(k) && !byName.has(k) && !hints.has(k)) hints.set(k, [c, w]); }
for (const [cc, names] of Object.entries(CITIES)) { const c = COUNTRIES.find((x) => x.iso2 === cc); for (const n of names) if (c && !byName.has(fold(n))) hints.set(fold(n), [c, 2]); }
const GIVEN = /^(Michael|Mike|Vernon|Barbara|Hamilton|Jim|Dorothy|Mark|Louis|Robert|Neil|Melania|Eddie|Steve|Montell|Luis|Alex|DeAndre)$/;
const HAPPENS_IN = /\b(?:in|on|at|near|off|over|against|across|strikes?|struck|attacks?|attacked|bombs?|bombed|hits?|invades?|invaded|en|sobre|contra|ataca|ataco|bombardea)\s+(?:the\s+|la\s+|el\s+)?$/;
// Towns, states and people that share a country's or a foreign city's name.
const US_STATES = new Set(['alabama', 'alaska', 'arizona', 'arkansas', 'california', 'colorado', 'connecticut', 'delaware', 'florida', 'georgia', 'hawaii', 'idaho', 'illinois', 'indiana', 'iowa', 'kansas', 'kentucky', 'louisiana', 'maine', 'maryland', 'massachusetts', 'michigan', 'minnesota', 'mississippi', 'missouri', 'montana', 'nebraska', 'nevada', 'new hampshire', 'new jersey', 'new york', 'north carolina', 'north dakota', 'ohio', 'oklahoma', 'oregon', 'pennsylvania', 'rhode island', 'south carolina', 'south dakota', 'tennessee', 'texas', 'utah', 'vermont', 'virginia', 'west virginia', 'wisconsin', 'wyoming', 'ontario', 'illinois', 'tx', 'ga', 'va', 'oh', 'nm']);
const NOT_COUNTRIES = new Set(['new mexico', 'cuba gooding', 'paris hilton', 'paris jackson', 'jordan peterson', 'jordan peele', 'jordan spieth', 'jordan henderson', 'chad wolf', 'israel adesanya', 'west georgia', 'south georgia', 'georgia southern', 'georgia tech', 'georgia state', 'lebanon county', 'peru indiana', 'china lake', 'panama city beach', 'panama city florida']);
const US_GEORGIA = /\b(?:atlanta|savannah|augusta|fulton|dekalb|macon|kemp|ossoff|warnock|raffensperger|gop|republicans?|democrats?|senate|senator|governor|runoff|primary|ballots?|legislature|house district|secretary of state|sheriff|county|bulldogs)\b/i;
const THE_COUNTRY = /\b(?:tbilisi|batumi|abkhazia|south ossetia|ivanishvili|georgian dream|kobakhidze|caucasus|russian?|eu)\b/i;
/** Every country a sentence points to, best first. A place the event happened in beats the country that did it. */
export function countriesIn(text, desk) {
  const words = [...String(text).matchAll(/[\p{L}\p{N}]+(?:[.'’][\p{L}\p{N}]+)*\.?/gu)].map((m) => ({ w: fold(m[0]).replace(/\.$/, ''), raw: m[0], at: m.index })); const found = [];
  for (let i = 0; i < words.length; i += 1) for (let n = Math.min(4, words.length - i); n >= 1; n -= 1) {
    const k = words.slice(i, i + n).map((x) => x.w).join(' '); const own = byName.get(k); const hint = own ? null : hints.get(k); if (!own && !hint) continue;
    if (i && NOT_COUNTRIES.has(`${words[i - 1].w} ${k}`)) continue; // New Mexico
    if (NOT_COUNTRIES.has(words.slice(i, i + 2).map((x) => x.w).join(' ')) || NOT_COUNTRIES.has(words.slice(i, i + 3).map((x) => x.w).join(' '))) { i += 1; break; }
    // "Paris, Texas" and "Moscow, Idaho" are in the United States.
    const next = words[i + n]?.w; const next2 = `${next} ${words[i + n + 1]?.w}`; if (words[i + n] && !US_STATES.has(k) && k !== 'georgia' && (US_STATES.has(next) || US_STATES.has(next2)) && !/[.;:]/.test(text.slice(words[i].at, words[i + n].at)) && (next !== 'georgia' || !THE_COUNTRY.test(text)) && /^[A-Z]/.test(words[i + n].raw) && hint) { i += n; break; }
    if (k === 'georgia' && US_GEORGIA.test(text) && !THE_COUNTRY.test(text)) continue;
    if (k === 'polish' && words[i].raw[0] !== 'P') continue; // the verb
    if (/^(jordan|chad|georgia|israel)$/.test(k) && i > 0 && GIVEN.test(words[i - 1].raw)) continue; // Michael Jordan
    const c = own || hint[0]; let score = own ? 3 : hint[1]; if (HAPPENS_IN.test(fold(text.slice(0, words[i].at)))) score += 3; if (c.iso2 === 'US') score -= 2; if (desk?.countries?.includes(c.iso2)) score += 2;
    found.push({ c, score, at: i }); i += n - 1; break;
  }
  found.sort((a, b) => b.score - a.score || a.at - b.at); return [...new Map(found.map((f) => [f.c.iso2, f.c])).values()];
}
/** "Havana", "La Habana, Cuba": a place and nothing else. */
export function isPlaceName(text) {
  if (String(text).includes(',') && !/^(?:[\p{Lu}][\p{L}'’.-]*|de|del|la|las|los|el|of|the)(?:[\s,]+(?:[\p{Lu}][\p{L}'’.-]*|de|del|la|las|los|el|of|the))*$/u.test(String(text).trim())) return false;
  const parts = String(text).split(',').map((s) => fold(s).trim()).filter(Boolean); if (!parts.length || parts.length > 3) return false; const known = (k) => byName.get(k) || hints.get(k)?.[1] === 2;
  return parts.length === 1 ? hints.get(parts[0])?.[1] === 2 : Boolean(byName.get(parts.at(-1))) && (parts.length === 2 ? parts[0].split(' ').length <= 4 : parts.slice(0, -1).every((k) => known(k) || k.split(' ').length <= 3));
}
export const countryByCode = (cc) => COUNTRIES.find((c) => c.iso2 === String(cc).toUpperCase()) || null;
export const countryByName = (n) => byName.get(fold(n).trim()) || null;

let geocoder = null;
export function registerGeocoder(fn) { geocoder = fn; }
export async function geocode(text, limit = 5) { return geocoder ? geocoder(text, limit) : []; }

const asPlace = (c) => ({ name: c.name, lat: c.lat, lon: c.lon, bbox: c.bbox, country: c.iso2, level: 'country' });
export async function resolvePlace(q) {
  if (q.ids?.lat != null) return { name: `${q.ids.lat}, ${q.ids.lon}`, lat: q.ids.lat, lon: q.ids.lon, bbox: [q.ids.lon - 1.5, Math.max(-90, q.ids.lat - 1.5), q.ids.lon + 1.5, Math.min(90, q.ids.lat + 1.5)], country: null, level: 'point' };
  const whole = countryByName(q.text);
  if (whole) return asPlace(whole);
  if (q.type === 'place') { const [hit] = await geocode(q.text, 1); return hit || null; }
  if (q.type !== 'topic') return null;
  const [c] = countriesIn(q.text, q.desk); if (c) return asPlace(c);
  return null;
}
