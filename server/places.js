// Offline country lookup first (no network); town and street names go to a geocoder connector.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './config.js';
import { fold } from './util.js';

export const COUNTRIES = JSON.parse(fs.readFileSync(path.join(ROOT, 'server', 'countries.json'), 'utf8'));
const byName = new Map();
for (const c of COUNTRIES) for (const n of [c.name, ...(c.aka || [])]) byName.set(fold(n), c);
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
  const words = fold(q.text).split(/[^a-z0-9]+/).filter(Boolean);
  for (let n = 4; n >= 1; n -= 1) for (let i = 0; i + n <= words.length; i += 1) { const c = byName.get(words.slice(i, i + n).join(' ')); if (c) return asPlace(c); }
  return null;
}
