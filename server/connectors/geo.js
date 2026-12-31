// Place names, weather at a place and time, and mapped sites nearby.
// Also holds the small "where and when is this about" helpers that hazards.js and outages.js share.
import { getJSON, HOST_PACING, SourceError, forget } from '../fetcher.js';
import { makeItem } from '../item.js';
import { countryByCode, countryByName, registerGeocoder } from '../places.js';
import { cleanText, fold, haversineKm } from '../util.js';
import { fromZone, inZone } from '../../public/js/zones.js';

HOST_PACING['nominatim.openstreetmap.org'] = 1100; // policy: at most one request a second
HOST_PACING['overpass-api.de'] = 5000;
HOST_PACING['api.open-meteo.com'] = 200;
HOST_PACING['archive-api.open-meteo.com'] = 200;

const DAY = 864e5;
const isObject = (v) => v != null && typeof v === 'object' && !Array.isArray(v);
export const num = (v) => { if (v == null || v === '' || typeof v === 'boolean') return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
export const shortDate = (ms) => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
export const badData = (what) => new SourceError(`${what} sent a reply without the expected data. Its format may have changed.`, 'bad-data');
/** For a source that cannot answer for this place. This is neither "nothing found" nor a fault at the source. */
export const notCovered = (text) => new SourceError(`Not covered here: ${text}`, 'bad-input');

// ---------- dates and times written in a question ----------
const MONTH_NO = { jan: 1, ene: 1, feb: 2, mar: 3, apr: 4, abr: 4, may: 5, jun: 6, jul: 7, aug: 8, ago: 8, sep: 9, set: 9, oct: 10, nov: 11, dec: 12, dic: 12 };
const M = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)';
const DATE_FORMS = [
  [/\b(\d{4})-(\d{2})-(\d{2})\b/, (m) => [m[1], m[2], m[3]]],
  [new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+|de\\s+)?${M}\\b\\.?(?:,?\\s+(?:de\\s+|del\\s+)?(\\d{4})\\b)?`, 'i'), (m) => [m[3], MONTH_NO[m[2].slice(0, 3).toLowerCase()], m[1]]],
  [new RegExp(`\\b${M}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(\\d{4})\\b)?`, 'i'), (m) => [m[3], MONTH_NO[m[1].slice(0, 3).toLowerCase()], m[2]]],
];
/** A date named in the text, or null. Without a year the most recent past one is taken, and `assumedYear` says so. */
export function dateInText(text, now = Date.now()) {
  for (const [re, pick] of DATE_FORMS) {
    const m = String(text).match(re); if (!m) continue;
    const [y, mo, d] = pick(m).map((v) => (v == null ? null : Number(v)));
    const make = (year) => { const t = new Date(Date.UTC(year, mo - 1, d)); return t.getUTCMonth() === mo - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null; };
    let date = make(y ?? new Date(now).getUTCFullYear());
    if (y == null && (!date || Date.parse(date) > now + DAY)) date = make(new Date(now).getUTCFullYear() - 1);
    if (date) return { date, match: m[0], assumedYear: y == null };
  }
  return null;
}
const TIME_FORM = /\b(?:([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?\s*(am|pm|a\.m\.|p\.m\.)?|(1[0-2]|0?[1-9])\s*(am|pm|a\.m\.|p\.m\.))(?:\s*(UTC|GMT|Z)\b|(?![\w:]))/i;
export function timeInText(text) {
  const m = String(text).match(TIME_FORM); if (!m) return null;
  let hour = Number(m[1] ?? m[4]); const half = (m[3] || m[5] || '').toLowerCase()[0];
  if (half === 'p' && hour < 12) hour += 12; if (half === 'a' && hour === 12) hour = 0;
  return { time: `${String(hour).padStart(2, '0')}:${m[2] || '00'}`, utc: Boolean(m[6]), match: m[0] };
}
/** Period to look at: around the date named in the question, else the chosen look-back. */
export function windowFor(q, { now = Date.now(), maxDays = 3650 } = {}) {
  const named = dateInText(q.text, now);
  if (named) {
    const day = Date.parse(named.date); const from = day - DAY, to = Math.min(now, day + 2 * DAY);
    if (from < now) return { from, to, named: named.date, note: `Looking at ${shortDate(from)} to ${shortDate(to - 1)}, because your question names ${shortDate(day)}${named.assumedYear ? ' (no year given, so the most recent was used)' : ''}.` };
  }
  const days = Math.min(maxDays, Math.max(1, q.spanHours || 72) / 24);
  return { from: now - days * DAY, to: now, named: null, note: days * 24 < (q.spanHours || 72) ? `This source is limited to the last ${maxDays} days here.` : '' };
}

// ---------- what a question is about ----------
const COORDS = /(-?\d{1,2}\.\d{1,8})\s*,\s*(-?\d{1,3}\.\d{1,8})/;
const EVENT_WORDS = /\b(?:weather|forecast|clima|tiempo|cloud\w*|rain\w*|lluvias?|wind\w*|temperature|earthquakes?|quakes?|aftershocks?|tremors?|seismic|sismos?|temblor(?:es)?|terremotos?|tsunamis?|maremotos?|magnitude|explosi[oó]n(?:es|s)?|blasts?|explodes?|fires?|wildfires?|incendios?|smoke|hurricanes?|hurac[aá]n(?:es)?|cyclones?|cicl[oó]n(?:es)?|storms?|tormentas?|floods?|flooding|inundaci[oó]n(?:es)?|volcano(?:es)?|eruptions?|outages?|blackouts?|apag[oó]n(?:es)?|internet|power|grid|electricity|connectivity|shutdowns?|cortes?|censorship|alerts?|warnings?|strikes?|airstrikes?|attacks?|ataques?|bombing|satellite|thermal|heat|deaths?|dead|casualties|news|reports?|video|photo|today|yesterday|now|hoy|ayer|ahora)\b/gi;
const EDGE = /^(?:the|a|an|in|at|on|near|of|for|from|to|and|or|is|was|by|with|after|before|during|over|around|off|el|los|las|en|cerca|sobre|por|y|del?)\s+|\s+(?:the|a|an|in|at|on|near|of|for|from|to|and|or|is|was|by|with|after|before|during|over|around|off|en|cerca|sobre|por|y|del?|el|la|los|las)$/i;
export const stripWhen = (text) => { const d = dateInText(text), t = timeInText(text); let s = String(text); if (d) s = s.replace(d.match, ' '); if (t) s = s.replace(t.match, ' '); return s.replace(/\s+/g, ' ').trim(); };
export const hits = (q, re) => re.test(fold(q.text));
/** True when the question is a place itself (a place, coordinates, or just a country name), not a story that mentions one. */
export const aboutPlace = (q) => q.type === 'place' || (q.type === 'topic' && (COORDS.test(q.text) || Boolean(countryByName(stripWhen(q.text)))));

/** The name after a word such as "near" or "in", when it is written with capitals. */
export function namedSpot(text) {
  const m = stripWhen(text).match(/\b(?:near|in|at|off|over|around|outside|en|cerca de|frente a|sobre)\s+((?:the\s+|la\s+|el\s+)?\p{Lu}[\p{L}'’-]+(?:\s+(?:(?:de|del|la|los|las|el|of)\s+)?\p{Lu}[\p{L}'’-]+){0,3})/u);
  return m ? m[1].replace(/^the\s+/i, '') : null;
}
function candidates(text) {
  const plain = stripWhen(text); const out = [namedSpot(text)].filter(Boolean);
  const parts = plain.replace(EVENT_WORDS, '|').split(/[|,;:?!()"“”]+/).map((s) => { let t = s.trim(); while (EDGE.test(t)) t = t.replace(EDGE, '').trim(); return t; }).filter((s) => /\p{L}{3}/u.test(s) && s.split(/\s+/).length <= 4);
  parts.sort((a, b) => b.length - a.length); if (parts[0]) out.push(parts[0]);
  return [...new Set(out)];
}
const pointPlace = (lat, lon) => ({ name: `${lat}, ${lon}`, lat, lon, bbox: [lon - 1.5, Math.max(-90, lat - 1.5), lon + 1.5, Math.min(90, lat + 1.5)], country: null, level: 'point' });
const fromCountry = (c) => ({ name: c.name, lat: c.lat, lon: c.lon, bbox: c.bbox, country: c.iso2, level: 'country' });

// Kinds of place a news question can be about. "Collapse" is also a shop in Ottawa, and "Regla" a street in many cities.
const AREAS = /^(city|town|village|hamlet|suburb|neighbourhood|quarter|city district|borough|municipality|county|state|province|region|state district|district|department|island|islet|archipelago|peninsula|cape|sea|ocean|strait|channel|bay|gulf|country|territory|locality|volcano|mountain range|desert|harbour|port|military|aeroway|aerodrome)$/;
/** Is a place found by guessing from the question's words the one meant? It must be in the country the question names, and a real area unless the text says "in" or "near" it. */
function fitsGuess(hit, words, q, named) {
  if (q.place?.country && hit.country !== q.place.country) return false;
  if (hit.kind && !AREAS.test(hit.kind) && !(named && q.place?.country)) return false;
  return /^\p{Lu}/u.test(words) || (hit.importance ?? 0.5) >= 0.4; // a word without a capital must be a well-known place
}
/** Where the question is about: { name, lat, lon, bbox, country, level, note } or null. Says in `note` when it had to work the place out. */
export async function locate(q, find = geocodePlace) {
  if (q.ids?.lat != null) return q.place || pointPlace(q.ids.lat, q.ids.lon);
  const xy = q.text.match(COORDS);
  if (xy && Math.abs(xy[1]) <= 90 && Math.abs(xy[2]) <= 180) return pointPlace(Number(xy[1]), Number(xy[2]));
  if (q.type === 'place' && q.place) return q.place;
  let failed = null; const named = namedSpot(q.text);
  for (const words of candidates(q.text)) {
    const c = countryByName(words); if (c) return fromCountry(c);
    try { const hit = (await find(words, 6)).find((h) => fitsGuess(h, words, q, words === named)); if (hit) return { ...hit, note: `Place taken from your words: ${hit.name}. If that is wrong, search for the place itself.` }; } catch (e) { failed = e; }
  }
  if (q.place) return q.place;
  const d = q.desk; const said = fold(q.text);
  if (d?.bbox && (d.match || []).some((w) => said.includes(fold(w)))) return { name: `the area of the “${d.name}” desk`, lat: d.point?.lat ?? (d.bbox[1] + d.bbox[3]) / 2, lon: d.point?.lon ?? (d.bbox[0] + d.bbox[2]) / 2, bbox: d.bbox, country: d.countries?.[0] || null, level: 'area', note: `Covers the area of your “${d.name}” desk.` };
  if (failed) throw new SourceError(`The place in your question could not be looked up. ${failed.message}`, failed.kind);
  return null;
}

/** Longitudes may cross 180° or run past it, as map views do. A missing box means everywhere. */
export function inBox(lat, lon, bbox) {
  if (lat == null || lon == null) return false; if (!bbox) return true;
  const [w, s, e, n] = bbox; if (lat < s || lat > n) return false; if (e - w >= 360) return true;
  return w <= e ? [lon, lon - 360, lon + 360].some((x) => x >= w && x <= e) : lon >= w || lon <= e;
}
export function grow([w, s, e, n], deg) {
  const lo = Math.max(-90, s - deg), hi = Math.min(90, n + deg);
  return w <= e && e - w + 2 * deg >= 360 ? [-180, lo, 180, hi] : [w - deg, lo, e + deg, hi];
}
export const overlaps = (a, b) => Boolean(a && b) && a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
const wideKm = (b) => haversineKm(b[1], b[0], b[3], b[2]);
/** True when a circle around the point describes the place better than its outline. */
export const isSmall = (place, km) => place.level !== 'country' && (!place.bbox || place.level === 'point' || wideKm(place.bbox) < 2 * km);
const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
export function direction(lat1, lon1, lat2, lon2) { const r = Math.PI / 180, y = Math.sin((lon2 - lon1) * r) * Math.cos(lat2 * r), x = Math.cos(lat1 * r) * Math.sin(lat2 * r) - Math.sin(lat1 * r) * Math.cos(lat2 * r) * Math.cos((lon2 - lon1) * r); return COMPASS[Math.round(((Math.atan2(y, x) / r + 360) % 360) / 45) % 8]; }
export function distanceFact(place, lat, lon) { if (!place || place.level === 'country' || place.level === 'area' || lat == null) return null; const km = haversineKm(place.lat, place.lon, lat, lon); return [`From ${cleanText(place.name).split(',')[0]}`, km < 1 ? 'Less than 1 km' : `${Math.round(km)} km ${direction(place.lat, place.lon, lat, lon)}`]; }
export const compass = (deg) => (num(deg) == null ? null : COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8]);

/** Names a text would use for a country: its own, other spellings, and the desk's words when the desk is about it. */
export function countryWords(cc, desk) { const c = countryByCode(cc); return [...new Set([c?.name, ...(c?.aka || []), c?.capital, ...(desk?.countries?.includes(cc) ? desk.match || [] : [])].filter((w) => w && w.length > 2).map(fold))]; }
export function saysAny(text, words) { const t = ` ${fold(text).replace(/[^\p{L}\p{N}]+/gu, ' ')} `; return words.some((w) => t.includes(` ${w.replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `)); }

// ---------- Nominatim ----------
export function parsePlaces(json) {
  if (isObject(json) && json.error) throw new SourceError(`The place lookup failed: ${cleanText(json.error.message || json.error)}`, 'error');
  if (!Array.isArray(json)) throw badData('OpenStreetMap');
  return json.map((p) => {
    const lat = num(p.lat), lon = num(p.lon), b = (p.boundingbox || []).map(Number); if (lat == null || lon == null) throw badData('OpenStreetMap');
    const kind = p.addresstype || p.type || '';
    return {
      name: cleanText(p.display_name || p.name).slice(0, 160), lat, lon, bbox: b.length === 4 && b.every(Number.isFinite) ? [b[2], b[0], b[3], b[1]] : [lon - 0.05, lat - 0.05, lon + 0.05, lat + 0.05],
      country: p.address?.country_code ? p.address.country_code.toUpperCase() : null, level: kind === 'country' ? 'country' : 'place',
      importance: num(p.importance), kind: cleanText(kind).replace(/_/g, ' '), osm: ['node', 'way', 'relation'].includes(p.osm_type) && p.osm_id ? `https://www.openstreetmap.org/${p.osm_type}/${p.osm_id}` : null,
    };
  });
}
const NOMINATIM = process.env.NOMINATIM_URL || 'https://nominatim.openstreetmap.org'; // its usage policy asks that it can be swapped
const KEEP = { ttl: 30 * 86400, persist: true, staleFor: 365 * 86400, timeout: 12000 };
async function lookup(text, signal) {
  const query = cleanText(text).slice(0, 200); if (!query) return { places: [], r: {} };
  const r = await getJSON(`${NOMINATIM}/search?${new URLSearchParams({ q: query, format: 'jsonv2', limit: '6', addressdetails: '1', 'accept-language': 'en' })}`, { ...KEEP, signal });
  try { return { places: parsePlaces(r.json), r }; } catch (e) { forget([r.key]); throw e; } // kept for a month, so a bad reply must not be saved
}
export async function geocodePlace(text, limit = 5, signal) { return (await lookup(text, signal)).places.slice(0, limit); }
registerGeocoder((text, limit) => geocodePlace(text, limit));

// ---------- Open-Meteo ----------
export function parseWeather(json) {
  if (json?.error) throw new SourceError(`Open-Meteo refused the request: ${cleanText(json.reason) || 'no reason given'}`, 'error');
  const h = json?.hourly; const off = num(json?.utc_offset_seconds);
  if (!Array.isArray(h?.time) || !Array.isArray(h.temperature_2m) || off == null) throw badData('Open-Meteo');
  // The service uses one fixed offset for the whole reply, so this gives exact moments even if its clock rules are out of date.
  const rows = h.time.map((t, i) => ({ ms: Date.parse(`${t}:00Z`) - off * 1000, temp: num(h.temperature_2m[i]), rain: num(h.precipitation?.[i]), cloud: num(h.cloud_cover?.[i]), wind: num(h.wind_speed_10m?.[i]), from: num(h.wind_direction_10m?.[i]) }));
  if (rows.some((x) => !Number.isFinite(x.ms))) throw badData('Open-Meteo');
  let zone = json.timezone || 'UTC'; try { new Intl.DateTimeFormat('en', { timeZone: zone }); } catch { zone = 'UTC'; }
  return { zone, rows };
}
const sky = (c) => (c == null ? null : c < 20 ? 'mostly clear' : c < 50 ? 'partly cloudy' : c < 85 ? 'mostly cloudy' : 'overcast');
const hourText = (x) => [x.cloud != null && `${sky(x.cloud)} (${Math.round(x.cloud)}% cloud)`, x.temp != null && `${Math.round(x.temp)} °C`, x.rain != null && (x.rain > 0 ? `${x.rain} mm rain` : 'no rain'), x.wind != null && `wind ${Math.round(x.wind)} km/h${x.wind >= 1 && x.from != null ? ` from the ${compass(x.from)}` : ''}`].filter(Boolean).join(', ');
const MODEL = 'Worked out by a weather model for an area several kilometres wide. It is not a reading from a weather station. Use it to ask “was it broadly overcast?”, not to settle one street at one minute.';
/** `date` is the local day at the place; `ms` (optional) is an exact moment. */
export function weatherItems(connector, { zone, rows }, { place, date, ms = null, label = '' }, meta) {
  const known = rows.filter((x) => x.temp != null || x.cloud != null); const day = known.filter((x) => inZone(x.ms, zone).date === date);
  const items = []; const name = cleanText(place.name).split(',').slice(0, 2).join(',');
  const approx = place.level === 'country' ? `Middle of ${place.name}. Weather differs across a country, so search for a town.` : null;
  const common = { kind: 'metric', lat: place.lat, lon: place.lon, approx, caution: MODEL, url: 'https://open-meteo.com/' };
  if (ms != null) {
    const x = known.reduce((a, b) => (!a || Math.abs(b.ms - ms) < Math.abs(a.ms - ms) ? b : a), null);
    if (x && Math.abs(x.ms - ms) <= 36e5) { const c = inZone(x.ms, zone); items.push(makeItem(connector, { ...common, key: `${place.lat},${place.lon},${x.ms}`, title: `${name}, ${label || `${shortDate(Date.parse(c.date))}, ${c.time}`} (${c.offset}): ${hourText(x)}`, time: new Date(x.ms).toISOString(), timeKind: 'effective', facts: [['Clock at the place', `${c.weekday} ${c.time}, ${c.offset}`], ['Data', 'Model output, nearest full hour']] }, meta)); }
  }
  if (day.length) {
    const temps = day.map((x) => x.temp).filter((v) => v != null), clouds = day.map((x) => x.cloud).filter((v) => v != null), rain = day.map((x) => x.rain).filter((v) => v != null);
    const sum = [clouds.length && `average cloud ${Math.round(clouds.reduce((a, b) => a + b, 0) / clouds.length)}%`, temps.length && `${Math.round(Math.min(...temps))} to ${Math.round(Math.max(...temps))} °C`, rain.length && `${Math.round(rain.reduce((a, b) => a + b, 0) * 10) / 10} mm rain`].filter(Boolean).join(', ');
    items.push(makeItem(connector, { ...common, key: `${place.lat},${place.lon},${date}`, title: `${name}, whole day ${shortDate(Date.parse(date))}: ${sum}`, time: date, timeKind: 'effective', facts: [...day.filter((x) => Number(inZone(x.ms, zone).time.slice(0, 2)) % 3 === 0).map((x) => { const c = inZone(x.ms, zone); return [`${c.time} (${c.offset})`, hourText(x)]; }), ['Hours with data', day.length < 23 ? `${day.length} of 24` : null]] }, meta));
  }
  return items;
}
const WEATHER = /\b(weather|forecast|clima|tiempo|cloud|cloudy|overcast|rain|rained|raining|lluvia|sunny|soleado|nublado|wind|viento|temperature|fog|humidity)\b/;

// ---------- Overpass ----------
const SITES = ['["power"="plant"]', '["military"~"^(base|airfield|naval_base|barracks|range|ammunition)$"]', '["landuse"="military"]', '["industrial"~"^(refinery|oil|gas|shipyard|port|depot)$"]', '["amenity"~"^(hospital|prison|embassy)$"]', '["office"="diplomatic"]', '["aeroway"="aerodrome"]', '["landuse"="port"]', '["harbour"="yes"]'];
export const sitesQuery = (lat, lon, metres) => `[out:json][timeout:25];(${SITES.map((s) => `nwr${s}(around:${metres},${lat},${lon});`).join('')});out center tags 300;`;
const words = (v) => String(v).replace(/[_;]/g, ' ');
export function siteType(t = {}) { return t.power === 'plant' ? `Power plant${t['plant:source'] ? ` (${words(t['plant:source'])})` : ''}` : t.military ? `Military: ${words(t.military)}` : t.landuse === 'military' ? 'Military area' : t.industrial ? `Industry: ${words(t.industrial)}` : t.amenity === 'embassy' || t.office === 'diplomatic' ? 'Embassy or consulate' : t.amenity ? words(t.amenity).replace(/^./, (c) => c.toUpperCase()) : t.aeroway ? 'Airport or airfield' : 'Port or harbour'; }
export function parseSites(json) {
  if (json?.remark && /error|timed out|out of memory/i.test(json.remark)) throw new SourceError(`The map database could not finish: ${cleanText(json.remark).slice(0, 160)}`, 'error');
  if (!Array.isArray(json?.elements)) throw badData('Overpass');
  return json.elements.map((e) => ({ id: `${e.type}/${e.id}`, lat: num(e.lat ?? e.center?.lat), lon: num(e.lon ?? e.center?.lon), tags: e.tags || {} })).filter((e) => e.lat != null && e.lon != null);
}
const SITE_WORDS = /\b(explosion|explosions|blast|fire|fires|strike|airstrike|attack|ataque|incendio|drone|missile|refinery|base|port|power plant|what is near)\b/;

const connectors = [
  {
    id: 'places', name: 'OpenStreetMap places', group: 'reference', homepage: 'https://www.openstreetmap.org/', hosts: ['nominatim.openstreetmap.org'],
    about: 'Which places have this name, or what is at these coordinates?', caveat: 'Many places share a name. Check the first match is the one you mean.',
    accepts: ['place'],
    async search(q, ctx) {
      if (q.ids?.lat != null) {
        const r = await ctx.getJSON(`${NOMINATIM}/reverse?${new URLSearchParams({ lat: q.ids.lat, lon: q.ids.lon, format: 'jsonv2', zoom: '16', 'accept-language': 'en' })}`, KEEP);
        if (r.json?.error === 'Unable to geocode') return { items: [], note: 'Nothing is mapped at this exact point. It may be open sea.' };
        return { items: parsePlaces([r.json]).map((p) => placeItem(this, p, r)), note: 'The nearest mapped feature. © OpenStreetMap contributors.' };
      }
      const { places, r } = await lookup(stripWhen(q.text), ctx.signal);
      return { items: places.map((p) => placeItem(this, p, r)), note: places.length ? `${places.length > 1 ? 'The first match is used as the place for this search. ' : ''}© OpenStreetMap contributors.` : 'No place with this name was found. Try the local spelling, or add the country.' };
    },
  },
  {
    id: 'weather', name: 'Open-Meteo weather', group: 'reference', homepage: 'https://open-meteo.com/', hosts: ['api.open-meteo.com', 'archive-api.open-meteo.com'],
    about: 'What was the weather at a place on a date? Add a date and time to your question, such as “Mariel 28 December 2026 14:30”.', caveat: 'Model output, not a weather station reading.',
    accepts: ['place', 'topic'],
    when: (q) => hits(q, WEATHER) || (aboutPlace(q) && q.place?.level !== 'country') || (dateInText(q.text) != null && stripWhen(q.text).split(' ').length <= 4),
    async search(q, ctx) {
      const place = await locate(q); if (!place) throw new SourceError('No place was recognised in your question, so no weather was looked up. Add a town or coordinates.', 'bad-input');
      const now = Date.now(); const named = dateInText(q.text, now), clock = timeInText(q.text);
      const about = named ? Date.parse(named.date) : now; if (about > now + 14 * DAY) throw new SourceError('That date is more than two weeks ahead, beyond this forecast.', 'bad-input');
      if (about < Date.parse('1940-01-02')) throw new SourceError('Weather records here start in 1940.', 'bad-input');
      const iso = (ms) => new Date(ms).toISOString().slice(0, 10); const old = about < now - 85 * DAY;
      const r = await ctx.getJSON(`https://${old ? 'archive-api.open-meteo.com/v1/archive' : 'api.open-meteo.com/v1/forecast'}?${new URLSearchParams({ latitude: place.lat, longitude: place.lon, start_date: iso(about - DAY), end_date: iso(about + DAY), hourly: 'temperature_2m,precipitation,cloud_cover,wind_speed_10m,wind_direction_10m', timezone: 'auto' })}`, { ttl: named ? 86400 : 1800, timeout: 20000 });
      const w = parseWeather(r.json); const date = named?.date || inZone(now, w.zone).date;
      const ms = clock ? (clock.utc ? Date.parse(`${date}T${clock.time}:00Z`) : fromZone(date, clock.time, w.zone)) : named ? null : now;
      const items = weatherItems(this, w, { place, date, ms, label: ms === now ? 'now' : '' }, r);
      return { items, note: [items.length ? '' : 'The model has no values for that date yet.', place.note, named?.assumedYear && `No year given, so ${shortDate(about)} was used.`, clock && !clock.utc && 'The time in your question was read as local time at the place.', 'Model output, not a station reading. Weather data by Open-Meteo.com.'].filter(Boolean).join(' ') };
    },
  },
  {
    id: 'osm-sites', name: 'Mapped sites nearby', group: 'reference', homepage: 'https://www.openstreetmap.org/', hosts: ['overpass-api.de'], timeout: 45000,
    about: 'Which power plants, bases, ports, refineries, hospitals and embassies are within 15 km?', caveat: 'Mapped by volunteers. Sites can be missing, old or wrongly named.',
    accepts: ['place', 'topic'],
    when: (q) => (q.type === 'place' && q.place?.level !== 'country') || (q.type === 'topic' && (COORDS.test(q.text) || (hits(q, SITE_WORDS) && Boolean(namedSpot(q.text)) && !countryByName(namedSpot(q.text))))),
    async search(q, ctx) {
      const place = await locate(q); if (!place || !isSmall(place, 40)) throw new SourceError('This needs an exact place. Search for a town or coordinates to list sites nearby.', 'bad-input');
      const r = await ctx.getJSON('https://overpass-api.de/api/interpreter', { method: 'POST', body: `data=${encodeURIComponent(sitesQuery(place.lat.toFixed(4), place.lon.toFixed(4), 15000))}`, headers: { 'content-type': 'application/x-www-form-urlencoded' }, ttl: 7 * 86400, persist: true, staleFor: 90 * 86400, timeout: 40000, retries: 0 });
      const found = parseSites(r.json); const near = found.map((s) => ({ ...s, km: haversineKm(place.lat, place.lon, s.lat, s.lon) })).sort((a, b) => a.km - b.km);
      const items = near.slice(0, 60).map((s) => makeItem(this, { kind: 'reference', key: s.id, title: `${s.tags['name:en'] || s.tags.name || 'Unnamed site'}, ${siteType(s.tags).toLowerCase()}`, url: `https://www.openstreetmap.org/${s.id}`, lat: s.lat, lon: s.lon, facts: [['Type', siteType(s.tags)], distanceFact({ ...place, level: 'place' }, s.lat, s.lon), ['Local name', s.tags.name && s.tags.name !== s.tags['name:en'] ? s.tags.name : null], ['Operator', s.tags.operator]] }, r));
      return { items, total: near.length, note: [place.note, near.length >= 300 ? 'More than 300 sites match, so some are missing here.' : '', 'Within 15 km. No entry does not mean no such site. © OpenStreetMap contributors.'].filter(Boolean).join(' ') };
    },
  },
];
function placeItem(c, p, r) { return makeItem(c, { kind: 'reference', key: p.osm || `${p.lat},${p.lon}`, title: p.name, url: p.osm, lat: p.lat, lon: p.lon, facts: [['Type', p.kind], ['Coordinates', `${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}`], ['Country', p.country ? countryByCode(p.country)?.name || p.country : null]] }, r); }
export default connectors;
