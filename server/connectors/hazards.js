// Earthquakes, weather warnings, storms, disasters, tsunamis, satellite heat and disease outbreaks.
import { defineKey } from '../config.js';
import { parseXML, SourceError, complete } from '../fetcher.js';
import { parseFeed } from '../feeds.js';
import { makeItem } from '../item.js';
import { countryByCode } from '../places.js';
import { cleanText, fold } from '../util.js';
import { aboutPlace, badData, countryWords, distanceFact, grow, hits, inBox, isSmall, locate, notCovered, num, overlaps, saysAny, shortDate, windowFor } from './geo.js';

defineKey('FIRMS_MAP_KEY', { label: 'NASA FIRMS', signup: 'https://firms.modaps.eosdis.nasa.gov/api/map_key/', gives: 'Heat seen by satellite: fires, explosions, burning fuel. Free, sent by email.' });

const DAY = 864e5;
const join = (...parts) => parts.filter(Boolean).join(' ');
/** "2026-08-18T05:19:00-05:00" as "2026-08-18 05:19 (UTC-05:00)": the source's own clock, with its offset. */
const stamp = (iso) => String(iso ?? '').replace(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::\d{2})?(?:\.\d+)?(Z|[+-]\d{2}:\d{2})?$/, (m, d, t, z) => `${d} ${t}${z ? ` (UTC${z === 'Z' ? '' : z})` : ''}`);
const RANK = { critical: 0, warning: 1, notice: 2, info: 3 };
const worstFirst = (items) => items.sort((a, b) => (RANK[a.severity] ?? 4) - (RANK[b.severity] ?? 4) || String(b.time).localeCompare(String(a.time)));
const ageText = (iso, now = Date.now()) => { const h = Math.round((now - Date.parse(iso)) / 36e5); return h < 48 ? `${h} hour${h === 1 ? '' : 's'}` : `${Math.round(h / 24)} days`; };
/** JSON that may legitimately be empty (HTTP 204 means "no results"). */
async function jsonOrNone(ctx, url, opts) {
  const r = await ctx.getText(url, { ...opts, headers: { accept: 'application/json', ...(opts?.headers || {}) } });
  if (r.status === 204) return { ...r, json: null };
  try { return { ...r, json: JSON.parse(r.text) }; } catch { throw new SourceError(`The source sent something other than data: “${cleanText(r.text).slice(0, 140)}”`, 'bad-data'); }
}

// ---------- United States areas (rough outlines, used only to choose which state to ask about) ----------
export const US_AREAS = [
  ['AL', 'Alabama', -88.5, 30.1, -84.8, 35.1], ['AK', 'Alaska', -180, 51, -129.9, 71.5], ['AZ', 'Arizona', -114.9, 31.3, -109, 37.1], ['AR', 'Arkansas', -94.7, 32.9, -89.6, 36.6], ['CA', 'California', -124.5, 32.5, -114.1, 42.1], ['CO', 'Colorado', -109.1, 36.9, -102, 41.1],
  ['CT', 'Connecticut', -73.8, 40.9, -71.7, 42.1], ['DE', 'Delaware', -75.8, 38.4, -75, 39.9], ['DC', 'District of Columbia', -77.2, 38.7, -76.9, 39], ['FL', 'Florida', -87.7, 24.4, -79.9, 31.1], ['GA', 'Georgia', -85.7, 30.3, -80.8, 35.1], ['HI', 'Hawaii', -160.3, 18.8, -154.7, 22.3],
  ['ID', 'Idaho', -117.3, 41.9, -111, 49.1], ['IL', 'Illinois', -91.6, 36.9, -87, 42.6], ['IN', 'Indiana', -88.1, 37.7, -84.7, 41.8], ['IA', 'Iowa', -96.7, 40.3, -90.1, 43.6], ['KS', 'Kansas', -102.1, 36.9, -94.5, 40.1], ['KY', 'Kentucky', -89.6, 36.4, -81.9, 39.2],
  ['LA', 'Louisiana', -94.1, 28.9, -88.8, 33.1], ['ME', 'Maine', -71.1, 43, -66.9, 47.5], ['MD', 'Maryland', -79.5, 37.8, -75, 39.8], ['MA', 'Massachusetts', -73.6, 41.2, -69.9, 42.9], ['MI', 'Michigan', -90.5, 41.6, -82.3, 48.3], ['MN', 'Minnesota', -97.3, 43.4, -89.4, 49.4],
  ['MS', 'Mississippi', -91.7, 30.1, -88, 35.1], ['MO', 'Missouri', -95.8, 35.9, -89, 40.7], ['MT', 'Montana', -116.1, 44.3, -104, 49.1], ['NE', 'Nebraska', -104.1, 39.9, -95.3, 43.1], ['NV', 'Nevada', -120.1, 35, -114, 42.1], ['NH', 'New Hampshire', -72.6, 42.6, -70.6, 45.4],
  ['NJ', 'New Jersey', -75.6, 38.8, -73.8, 41.4], ['NM', 'New Mexico', -109.1, 31.3, -103, 37.1], ['NY', 'New York', -79.8, 40.4, -71.8, 45.1], ['NC', 'North Carolina', -84.4, 33.8, -75.4, 36.6], ['ND', 'North Dakota', -104.1, 45.9, -96.5, 49.1], ['OH', 'Ohio', -84.9, 38.4, -80.5, 42.4],
  ['OK', 'Oklahoma', -103.1, 33.6, -94.4, 37.1], ['OR', 'Oregon', -124.6, 41.9, -116.4, 46.3], ['PA', 'Pennsylvania', -80.6, 39.7, -74.6, 42.3], ['RI', 'Rhode Island', -71.9, 41.1, -71.1, 42.1], ['SC', 'South Carolina', -83.4, 32, -78.5, 35.3], ['SD', 'South Dakota', -104.1, 42.4, -96.4, 46],
  ['TN', 'Tennessee', -90.4, 34.9, -81.6, 36.7], ['TX', 'Texas', -106.7, 25.8, -93.5, 36.6], ['UT', 'Utah', -114.1, 36.9, -109, 42.1], ['VT', 'Vermont', -73.5, 42.7, -71.4, 45.1], ['VA', 'Virginia', -83.7, 36.5, -75.2, 39.5], ['WA', 'Washington', -124.8, 45.5, -116.9, 49.1],
  ['WV', 'West Virginia', -82.7, 37.2, -77.7, 40.7], ['WI', 'Wisconsin', -92.9, 42.4, -86.7, 47.1], ['WY', 'Wyoming', -111.1, 40.9, -104, 45.1], ['PR', 'Puerto Rico', -67.4, 17.8, -65.1, 18.6], ['VI', 'US Virgin Islands', -65.2, 17.6, -64.5, 18.5], ['GU', 'Guam', 144.6, 13.2, 145, 13.7], ['AS', 'American Samoa', -171.1, -14.6, -168.1, -11], ['MP', 'Northern Mariana Islands', 144.8, 14.1, 146.1, 20.6],
].map(([code, name, ...bbox]) => ({ code, name, bbox }));
const US_CODES = ['US', 'PR', 'VI', 'GU', 'AS', 'MP'];
/** "Washington" is left out because it usually means the government, and Georgia when the country is meant. */
const statesNamed = (q) => US_AREAS.filter((a) => a.code !== 'WA' && !(a.code === 'GA' && q.place?.country === 'GE') && saysAny(q.text, [fold(a.name)]) && !(a.code === 'VA' && saysAny(q.text, ['west virginia'])));
const statesAt = (place) => US_AREAS.filter((a) => (isSmall(place, 40) ? inBox(place.lat, place.lon, a.bbox) : overlaps(a.bbox, place.bbox)));
/** Which part of the United States a question is about: { national } or { states } or { point }, else null. */
export function usScope(q) {
  const named = statesNamed(q); if (named.length) return { states: named };
  const p = q.place; if (!p) return null;
  if (p.country && !US_CODES.includes(p.country)) return null;
  if (p.level === 'country') return p.country === 'US' ? { national: true } : { states: US_AREAS.filter((a) => a.code === p.country) };
  const states = statesAt(p); if (!states.length) return null;
  return isSmall(p, 40) ? { point: [p.lat, p.lon], states } : { states };
}
/** Same for a desk. Null means the desk has nothing to do with the United States. */
export function usDeskScope(desk) {
  if (!desk.bbox || desk.countries?.includes('US')) return { national: true };
  const states = US_AREAS.filter((a) => overlaps(a.bbox, desk.bbox)); return states.length ? { states } : null;
}

// ---------- earthquakes ----------
const QUAKE = /\b(earthquake|earthquakes|quake|quakes|aftershock|aftershocks|seismic|tremor|sismo|sismos|temblor|terremoto|tsunami|maremoto|explosion|explosions|blast|detonation|nuclear test)\b/;
const quakeSeverity = (mag, alert) => (alert === 'red' ? 'critical' : alert === 'orange' || mag >= 7 ? 'warning' : alert === 'yellow' || mag >= 6 ? 'notice' : 'info');
const depthText = (km) => (km == null ? null : `${Math.round(km * 10) / 10} km${km === 10 || km === 33 ? ' (a common default when depth could not be measured)' : ''}`);
const BLAST = 'Small explosions and most strikes are too weak to show up as earthquakes, so nothing here does not rule one out.';
function quakeArea(place) {
  if (!place) return { minmag: 5, note: 'No place was recognised, so this shows magnitude 5 and up worldwide.' };
  if (isSmall(place, 300)) return { minmag: 1, circle: [place.lat, place.lon, 300], note: `Within 300 km of ${place.name}.` };
  return { minmag: 2.5, box: grow(place.bbox, 2), note: `Inside a box around ${place.name}, so some may be in neighbouring areas.` };
}
export function parseUSGS(json) {
  if (num(json?.metadata?.status) != null && json.metadata.status !== 200) throw new SourceError(`USGS reported an error: ${cleanText(json.metadata.error || json.metadata.status)}`, 'error');
  if (!Array.isArray(json?.features)) throw badData('USGS');
  return json.features.filter((f) => f?.properties && f.properties.status !== 'deleted');
}
export function usgsItem(connector, f, meta, place = null) {
  const p = f.properties; const [lon, lat, depth] = f.geometry?.coordinates || []; const quake = !p.type || p.type === 'earthquake';
  return makeItem(connector, {
    kind: 'event', key: f.id, series: `usgs:${f.id}`, title: p.title || `M ${p.mag} - ${p.place}`, url: p.url, time: p.time, timeKind: 'occurred', lat, lon, severity: quakeSeverity(p.mag, p.alert),
    facts: [['Recorded as', quake ? null : p.type], ['Magnitude', p.mag == null ? null : `${p.mag}${p.magType ? ` (${p.magType})` : ''}`], ['Depth', depthText(num(depth))], distanceFact(place, lat, lon), ['Checked by', p.status === 'reviewed' ? 'A seismologist' : p.status === 'automatic' ? 'Nobody yet (automatic)' : p.status], ['Estimated impact', p.alert ? `${p.alert} (USGS model, not a damage count)` : null], ['Felt reports', p.felt], ['Last updated', p.updated ? new Date(p.updated).toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : null]],
    caution: join(p.status === 'automatic' && 'Preliminary. Size and place can change for hours.', p.tsunami === 1 && 'USGS set its tsunami flag. That is not a tsunami warning: check tsunami.gov.') || null,
    links: p.tsunami === 1 ? [{ label: 'tsunami.gov', url: 'https://www.tsunami.gov/' }] : [],
  }, meta);
}
const ISF = { h: 'explosion', x: 'explosion', m: 'mine explosion', n: 'nuclear explosion', r: 'rock burst', i: 'quake caused by human activity' };
export function parseEMSC(json) { if (!Array.isArray(json?.features)) throw badData('EMSC'); return json.features.map((f) => f.properties).filter(Boolean); }
export function emscItem(connector, p, meta, place = null) {
  const odd = /^[ks][hxmnri]$/.test(p.evtype || '') ? `${p.evtype[0] === 's' ? 'Suspected ' : ''}${ISF[p.evtype[1]]}` : null;
  return makeItem(connector, {
    kind: 'event', key: p.unid || p.source_id, title: `M ${p.mag} - ${cleanText(p.flynn_region) || 'place not given'}`, url: p.unid ? `https://www.seismicportal.eu/eventdetails.html?unid=${encodeURIComponent(p.unid)}` : null, time: p.time, timeKind: 'occurred', lat: p.lat, lon: p.lon, severity: quakeSeverity(p.mag, null),
    facts: [['Recorded as', odd], ['Magnitude', p.mag == null ? null : `${p.mag}${p.magtype ? ` (${p.magtype})` : ''}`], ['Depth', depthText(num(p.depth))], distanceFact(place, num(p.lat), num(p.lon)), ['Reported by', p.auth], ['Last updated', p.lastupdate ? String(p.lastupdate).replace('T', ' ').slice(0, 16) + ' UTC' : null]],
  }, meta);
}

// ---------- US weather alerts ----------
const NWS_SEVERITY = { Extreme: 'critical', Severe: 'warning', Moderate: 'notice', Minor: 'info' };
const NWS_WORDS = /\b(weather|storm|storms|hurricane|tornado|tornadoes|flood|flooding|wildfire|fire|heat|snow|blizzard|wind|surge|tropical|rain|thunderstorm|warning|evacuation|huracan|tormenta|inundacion|alert)\b/;
function middle(geometry) { const ring = geometry?.type === 'Polygon' ? geometry.coordinates[0] : geometry?.type === 'MultiPolygon' ? geometry.coordinates[0][0] : null; if (!ring?.length) return {}; const pts = ring.slice(0, -1); return { lon: pts.reduce((a, p) => a + p[0], 0) / pts.length, lat: pts.reduce((a, p) => a + p[1], 0) / pts.length }; }
export function parseNWS(json) {
  if (!Array.isArray(json?.features)) throw badData('The US weather service');
  return json.features.filter((f) => f?.properties?.status === 'Actual' && f.properties.messageType !== 'Cancel'); // test messages do appear in the live feed
}
export function nwsItem(connector, f, meta) {
  const p = f.properties; const at = middle(f.geometry);
  return makeItem(connector, {
    kind: 'alert', key: p.id || f.id, title: `${p.event}: ${cleanText(p.areaDesc)}`.slice(0, 220), summary: p.headline || p.description, url: typeof f.id === 'string' ? f.id : null, time: p.sent, timeKind: 'issued', ...at, approx: at.lat == null ? null : 'Marker is the middle of the warned area.', severity: NWS_SEVERITY[p.severity] || 'info',
    facts: [['Severity', p.severity], ['Certainty', p.certainty], ['Urgency', p.urgency], ['Hazard starts', stamp(p.onset)], ['Hazard ends', stamp(p.ends)], ['Message expires', stamp(p.expires)], ['Issued by', p.senderName], ['What to do', cleanText(p.instruction).slice(0, 200)]],
  }, meta);
}
async function nws(connector, ctx, scope) {
  if (!scope) throw new SourceError('The US weather service covers only the United States and its territories.', 'bad-input');
  const query = scope.national ? 'severity=Extreme,Severe' : scope.point ? `point=${scope.point.map((n) => n.toFixed(4)).join(',')}` : `area=${scope.states.map((s) => s.code).join(',')}`;
  const r = await ctx.getJSON(`https://api.weather.gov/alerts/active?status=actual&${query}`, { ttl: 120, headers: { accept: 'application/geo+json' }, maxBytes: 30e6 });
  const all = worstFirst(parseNWS(r.json).map((f) => nwsItem(connector, f, r)));
  return { items: all.slice(0, 60), total: all.length, note: join(scope.national ? 'Severe and extreme alerts across the United States.' : `In force for ${scope.point ? 'this point' : scope.states.map((s) => s.name).join(', ')}.`, 'The US weather service covers the United States and its territories only.', all.length > 60 && `Showing 60 of ${all.length}.`) };
}

// ---------- hurricanes ----------
const STORM = { HU: 'Hurricane', TS: 'Tropical Storm', TD: 'Tropical Depression', STS: 'Subtropical Storm', STD: 'Subtropical Depression', TY: 'Typhoon', PTC: 'Post-tropical cyclone', PC: 'Potential tropical cyclone' };
const STORM_WORDS = /\b(hurricane|hurricanes|tropical|cyclone|storm|storms|huracan|ciclon|tormenta|landfall)\b/;
const NHC_AREA = [-180, -5, 0, 60];
export function parseNHC(json) { if (!Array.isArray(json?.activeStorms)) throw badData('The National Hurricane Center'); return json.activeStorms; }
export function nhcItem(connector, s, meta, place = null) {
  const kt = num(s.intensity), lat = num(s.latitudeNumeric ?? s.latitude_numeric), lon = num(s.longitudeNumeric ?? s.longitude_numeric); const mph = num(s.movementSpeed); // NHC: wind in knots, forward speed in miles per hour
  const cat = kt == null || kt < 64 || !['HU', 'TY'].includes(s.classification) ? null : kt >= 137 ? 5 : kt >= 113 ? 4 : kt >= 96 ? 3 : kt >= 83 ? 2 : 1;
  const adv = s.publicAdvisory; const type = STORM[s.classification] || (s.classification ? `Storm system (${s.classification})` : 'Storm');
  return makeItem(connector, {
    kind: 'alert', key: `${s.id}:${adv?.advNum || s.lastUpdate}`, series: `nhc:${s.id}`, title: `${type} ${s.name}${kt == null ? '' : `, winds ${Math.round(kt * 1.15078)} mph (${Math.round(kt * 1.852)} km/h)`}${cat ? `, category ${cat}` : ''}`, url: adv?.url || s.forecastGraphics?.url || 'https://www.nhc.noaa.gov/', time: adv?.issuance || s.lastUpdate, timeKind: adv?.issuance ? 'issued' : 'updated', allowFuture: true, lat, lon, severity: cat >= 3 ? 'critical' : cat ? 'warning' : 'notice',
    facts: [['Advisory', adv?.advNum], ['Top wind', kt == null ? null : `${kt} knots`], ['Pressure', num(s.pressure) == null ? null : `${s.pressure} mb`], ['Moving', mph == null ? null : `${mph} mph (${Math.round(mph * 1.60934)} km/h) towards ${s.movementDir}°`], distanceFact(place, lat, lon)],
    caution: 'The forecast cone shows where the centre may go. Wind, rain and flooding reach well outside it.',
    links: [['Forecast map', s.forecastGraphics?.url], ['Discussion', s.forecastDiscussion?.url]].filter(([, u]) => u).map(([label, url]) => ({ label, url })),
  }, meta);
}
const fetchNHC = (ctx) => ctx.getJSON('https://www.nhc.noaa.gov/CurrentStorms.json', { ttl: 600 });
const NHC_SCOPE = 'Covers the Atlantic, Caribbean, Gulf, and the eastern and central Pacific.';

// ---------- GDACS ----------
const GDACS_TYPE = { EQ: 'Earthquake', TC: 'Tropical cyclone', FL: 'Flood', VO: 'Volcano', WF: 'Wildfire', DR: 'Drought', TS: 'Tsunami' };
const GDACS_SEVERITY = { Red: 'critical', Orange: 'warning', Green: 'info' };
const DISASTER = /\b(earthquake|quake|sismo|terremoto|hurricane|huracan|cyclone|typhoon|flood|floods|flooding|inundacion|inundaciones|volcano|eruption|wildfire|drought|sequia|disaster|desastre|storm|tormenta|tsunami)\b/;
export function parseGDACS(text) {
  if (!/<rss[\s>]/i.test(text.slice(0, 600))) throw new SourceError('GDACS sent a web page instead of its data feed. It does this to requests it takes for a browser or a robot.', /<html|<script/i.test(text) ? 'blocked' : 'bad-data');
  const v = (x) => (x == null ? '' : typeof x === 'object' ? String(x['#text'] ?? '') : String(x)).trim();
  return parseFeed(text).entries.map((e) => { const g = (k) => v(e.raw[`gdacs:${k}`]); return { title: e.title, url: e.link, id: e.id, lat: e.lat, lon: e.lon, summary: e.summary, type: g('eventtype'), level: g('alertlevel'), name: g('eventname'), country: g('country'), iso3: g('iso3'), from: g('fromdate'), to: g('todate'), modified: g('datemodified'), current: g('iscurrent') !== 'false', size: g('severity'), people: g('population') }; });
}
export function gdacsItem(connector, e, meta, place = null) {
  const quake = e.type === 'EQ';
  return makeItem(connector, {
    kind: 'alert', key: e.id, series: `gdacs:${e.id}`, title: e.title, summary: e.summary, url: e.url, time: quake ? e.from : e.modified || e.from, timeKind: quake ? 'occurred' : e.modified ? 'updated' : 'occurred', lat: e.lat, lon: e.lon, severity: GDACS_SEVERITY[e.level] || null,
    facts: [['Type', GDACS_TYPE[e.type] || e.type], ['Alert level', e.level ? `${e.level} (computer estimate of impact)` : null], ['Size', e.size], ['People exposed', e.people], ['Country', e.country], ['Started', quake ? null : e.from], ['Data up to', quake ? null : e.to], distanceFact(place, e.lat, e.lon)],
  }, meta);
}
/** GDACS drops its "current" mark from slow events such as droughts while it still updates them. */
const active = (e, now = Date.now()) => e.current || now - Date.parse(e.to) < 7 * DAY;
const fetchGDACS = async (ctx) => { const r = await ctx.getText('https://www.gdacs.org/xml/rss.xml', { ttl: 600 }); return { r, events: parseGDACS(r.text) }; };
/** Matches by the country the source names, and by position for smaller areas. */
function gdacsNear(e, place) {
  const c = place.level === 'country' ? countryByCode(place.country) : null; if (c && (e.iso3 === c.iso3 || saysAny(e.country, [fold(c.name)]))) return true;
  const b = place.bbox; return Boolean(b) && Math.abs(b[2] - b[0]) < 40 && inBox(e.lat, e.lon, grow(b, isSmall(place, 300) ? 3 : 1.5));
}

// ---------- tsunami ----------
const TSUNAMI_FEEDS = [['National Tsunami Warning Center (US mainland, Alaska, Canada)', 'https://www.tsunami.gov/events/xml/PAAQAtom.xml'], ['Pacific Tsunami Warning Center (Hawaii and the Pacific)', 'https://www.tsunami.gov/events/xml/PHEBAtom.xml']];
const TSUNAMI_LEVEL = { Warning: 'critical', Advisory: 'warning', Watch: 'warning', Information: 'info' };
export function parseTsunami(text) {
  const doc = parseXML(text); if (!doc.feed) throw badData('The tsunami centre');
  const raw = text.match(/<entry[\s>][\s\S]*?<\/entry>/g) || [];
  return parseFeed(text).entries.map((e, i) => { const t = cleanText((raw[i] || '').replace(/<\/?(?:strong|b|br|div|summary)\b[^>]*>/g, ' ')); const pick = (re) => (t.match(re) || [])[1]?.trim() || ''; return { title: e.title, url: e.link, id: e.id, time: e.updatedAt, lat: e.lat, lon: e.lon, category: pick(/Category:\s*([A-Za-z]+)/), magnitude: pick(/Preliminary Magnitude:\s*(\S+)/), text: pick(/Note:\s*(.*?)\s*Definition:/).replace(/^\*\s*/, '') }; });
}
export function tsunamiItem(connector, e, centre, meta, now = Date.now()) {
  const old = e.time && now - Date.parse(e.time) > DAY; const kind = e.category === 'Information' ? 'information statement' : e.category ? e.category.toLowerCase() : 'message';
  return makeItem(connector, {
    kind: 'alert', key: `${e.id}`, title: `Tsunami ${kind}: ${e.title}`, summary: e.text, url: e.url || 'https://www.tsunami.gov/', time: e.time, timeKind: 'issued', lat: e.lat, lon: e.lon, severity: old ? 'info' : TSUNAMI_LEVEL[e.category] || 'notice', series: `tsunami:${centre}`,
    facts: [['Category', e.category || 'Could not be read; open the bulletin'], ['Magnitude (preliminary)', e.magnitude], ['Issued by', centre]],
    caution: join(old && `This message is ${ageText(e.time, now)} old. It is the latest one issued, not a current alert.`, e.category === 'Information' && 'An information statement is not a warning.') || null,
  }, meta);
}
async function tsunami(connector, ctx) {
  const got = await Promise.allSettled(TSUNAMI_FEEDS.map(async ([centre, url]) => { const r = await ctx.getText(url, { ttl: 120, staleFor: 1800 }); return parseTsunami(r.text).map((e) => tsunamiItem(connector, e, centre, r)); }));
  const bad = got.filter((g) => g.status === 'rejected'); if (bad.length === got.length) throw bad[0].reason;
  const heard = got.flatMap((g) => g.value || []);
  complete(heard, bad.length && `One of the two tsunami centres did not answer.`, bad[0]?.reason);
  return { items: worstFirst(heard), note: join(bad.length && `One of the two centres did not answer: ${TSUNAMI_FEEDS[got.indexOf(bad[0])][0]}. Its status is unknown.`, 'Each centre’s feed holds only its latest message. Caribbean messages are not in these feeds: check tsunami.gov.') };
}

// ---------- NASA FIRMS ----------
const HEAT = /\b(explosion|explosions|blast|fire|fires|burning|smoke|strike|strikes|airstrike|bombing|attack|ataque|incendio|incendios|refinery|wildfire|wildfires|missile|drone)\b/;
const CONFIDENCE = { l: 'Low', n: 'Normal', h: 'High' };
export function parseFIRMS(text) {
  const lines = String(text).trim().split(/\r?\n/); const head = lines[0].split(',').map((s) => s.trim());
  if (!head.includes('latitude') || !head.includes('acq_time')) throw new SourceError(/map_key/i.test(text) ? 'NASA did not accept the FIRMS key. Check it in Settings.' : `NASA FIRMS sent a message instead of data: “${cleanText(text).slice(0, 140)}”`, /map_key/i.test(text) ? 'blocked' : 'bad-data');
  return lines.slice(1).filter(Boolean).map((l) => {
    const c = Object.fromEntries(l.split(',').map((v, i) => [head[i], v.trim()])); const t = c.acq_time.padStart(4, '0');
    return { lat: num(c.latitude), lon: num(c.longitude), time: `${c.acq_date}T${t.slice(0, 2)}:${t.slice(2)}:00Z`, power: num(c.frp), confidence: CONFIDENCE[c.confidence] || c.confidence, satellite: c.satellite, night: c.daynight === 'N' };
  }).filter((x) => x.lat != null && x.lon != null);
}
export function firmsItem(connector, x, meta, place = null) {
  return makeItem(connector, {
    kind: 'event', key: `${x.lat},${x.lon},${x.time},${x.satellite}`, title: `Heat seen by satellite${x.power == null ? '' : `, ${x.power} MW`}`, url: `https://firms.modaps.eosdis.nasa.gov/map/#d:${x.time.slice(0, 10)};@${x.lon},${x.lat},12z`, time: x.time, timeKind: 'observed', lat: x.lat, lon: x.lon, approx: 'Middle of a pixel about 375 m wide.', severity: null,
    facts: [distanceFact(place, x.lat, x.lon), ['Heat power', x.power == null ? null : `${x.power} MW`], ['Confidence', x.confidence], ['Pass', x.night ? 'Night' : 'Day'], ['Satellite', { N20: 'NOAA-20', N21: 'NOAA-21', 1: 'NOAA-20', 2: 'NOAA-21' }[x.satellite] || x.satellite]],
  }, meta);
}
const HEAT_NOTE = 'Heat is not proof of an explosion or a strike: farm burning, gas flares, steel works and power stations also show. Each satellite passes about twice a day and clouds block the view, so nothing here does not mean nothing happened.';
async function firms(ctx, bbox, from, to) {
  const key = ctx.getKey('FIRMS_MAP_KEY'); const box = bbox.map((v, i) => (i < 2 ? Math.floor(v * 10) / 10 : Math.ceil(v * 10) / 10)); const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
  const last = Date.parse(iso(to - 1)); const days = Math.min(5, Math.round((last - Date.parse(iso(from))) / DAY) + 1); const start = iso(last - (days - 1) * DAY);
  const sets = last < Date.now() - 60 * DAY ? ['VIIRS_NOAA20_SP', 'VIIRS_NOAA20_NRT'] : ['VIIRS_NOAA20_NRT', 'VIIRS_NOAA21_NRT'];
  const got = await Promise.allSettled(sets.map(async (set) => {
    let r; try { r = await ctx.getText(`https://firms.modaps.eosdis.nasa.gov/api/area/csv/${encodeURIComponent(key)}/${set}/${box.join(',')}/${days}/${start}`, { ttl: 900, timeout: 25000, maxBytes: 20e6 }); } catch (e) { if (/map_key/i.test(e.detail || '')) parseFIRMS(e.detail); throw e; }
    return parseFIRMS(r.text).map((x) => ({ ...x, r }));
  }));
  const bad = got.filter((g) => g.status === 'rejected'); if (bad.length === got.length) throw bad[0].reason;
  const rows = got.flatMap((g) => g.value || []).filter((x) => Date.parse(x.time) >= from && Date.parse(x.time) < to);
  complete(rows, bad.length && 'One of the two satellites’ data did not load.', bad[0]?.reason);
  return { rows: rows.sort((a, b) => (b.power ?? 0) - (a.power ?? 0)), start, note: join(bad.length && 'One of the two satellites’ data did not load, so passes are missing.', to - from > 5.5 * DAY && 'Limited to the last 5 days here.') };
}

// ---------- WHO ----------
const HEALTH = /\b(outbreak|outbreaks|disease|virus|epidemic|pandemic|cholera|dengue|measles|ebola|mpox|influenza|flu|avian|oropouche|chikungunya|zika|malaria|polio|plague|marburg|meningitis|covid|infection|infections|brote|epidemia|colera|sarampion|fiebre|chikunguna|yellow fever|health emergency)\b/;
const HEALTH_STOP = new Set(['outbreak', 'outbreaks', 'disease', 'virus', 'epidemic', 'brote', 'epidemia', 'health', 'emergency', 'cases', 'deaths', 'reported', 'spread', 'news', 'confirmed', 'infection', 'infections', 'with', 'from', 'over', 'after', 'about', 'more', 'than']);
export function parseWHO(json) { if (json?.error) throw new SourceError(`WHO reported an error: ${cleanText(json.error.message || json.error)}`, 'error'); if (!Array.isArray(json?.value)) throw badData('WHO'); return json.value.filter((v) => v?.Title); }
export function whoItem(connector, v, meta) { return makeItem(connector, { kind: 'official', key: v.ItemDefaultUrl || v.Title, title: v.Title, summary: v.Summary, url: v.ItemDefaultUrl ? `https://www.who.int/emergencies/disease-outbreak-news/item${v.ItemDefaultUrl}` : 'https://www.who.int/emergencies/disease-outbreak-news', outletName: 'World Health Organization', time: v.PublicationDateAndTime, timeKind: 'published', lang: 'en' }, meta); }
const fetchWHO = async (ctx) => { const r = await ctx.getJSON('https://www.who.int/api/emergencies/diseaseoutbreaknews?sf_provider=dynamicProvider372&sf_culture=en&$orderby=PublicationDateAndTime%20desc&$select=Title,ItemDefaultUrl,PublicationDateAndTime,Summary&$top=100', { ttl: 3600, timeout: 20000 }); return { r, list: parseWHO(r.json) }; };
const WHO_NOTE = 'WHO publishes only events it has checked, often weeks after the first local reports. No notice does not mean no outbreak.';

export default [
  {
    id: 'usgs', name: 'USGS earthquakes', group: 'hazard', homepage: 'https://earthquake.usgs.gov/', hosts: ['earthquake.usgs.gov'],
    about: 'Did an earthquake happen here, how strong and how deep?', caveat: 'First figures are automatic and can change. Outside the US, quakes below about magnitude 4.5 are often missing.',
    accepts: ['place', 'topic'], when: (q) => aboutPlace(q) || hits(q, QUAKE),
    async search(q, ctx) {
      const place = await locate(q), win = windowFor(q), a = quakeArea(place);
      const p = new URLSearchParams({ format: 'geojson', starttime: new Date(win.from).toISOString().slice(0, 16), endtime: new Date(win.to).toISOString().slice(0, 16), minmagnitude: a.minmag, orderby: 'time', limit: 100 });
      if (a.circle) { p.set('latitude', a.circle[0]); p.set('longitude', a.circle[1]); p.set('maxradiuskm', a.circle[2]); }
      if (a.box) { const [w, s, e, n] = a.box; p.set('minlongitude', w); p.set('maxlongitude', w > e ? e + 360 : e); p.set('minlatitude', s); p.set('maxlatitude', n); }
      const r = await jsonOrNone(ctx, `https://earthquake.usgs.gov/fdsnws/event/1/query?${p}`, { ttl: 120, timeout: 20000 });
      const items = (r.status === 204 ? [] : parseUSGS(r.json)).map((f) => usgsItem(this, f, r, place));
      return { items, note: join(place?.note, a.note, win.note, items.length >= 100 && 'Showing the newest 100.', hits(q, /\b(explosion|explosions|blast|detonation)\b/) && BLAST) };
    },
    async panel(desk, ctx) {
      if (!desk.bbox) { const r = await ctx.getJSON(`https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_day.geojson`, { ttl: 60 }); return { items: worstFirst(parseUSGS(r.json).map((f) => usgsItem(this, f, r))), note: 'Magnitude 4.5 and up worldwide, last 24 hours, strongest impact first.' }; }
      const [w, s, e, n] = grow(desk.bbox, 1); const r = await jsonOrNone(ctx, `https://earthquake.usgs.gov/fdsnws/event/1/query?${new URLSearchParams({ format: 'geojson', starttime: new Date(Math.floor(Date.now() / 36e5) * 36e5 - 7 * DAY).toISOString().slice(0, 16), minmagnitude: 2.5, minlongitude: w, maxlongitude: w > e ? e + 360 : e, minlatitude: s, maxlatitude: n, orderby: 'time', limit: 100 })}`, { ttl: 120 });
      return { items: (r.status === 204 ? [] : parseUSGS(r.json)).map((f) => usgsItem(this, f, r)), note: 'Magnitude 2.5 and up in this area, last 7 days.' };
    },
    panelTitle: 'Earthquakes', panelTtl: 300,
    async layer(bbox, ctx) {
      const r = await ctx.getJSON('https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_week.geojson', { ttl: 120 });
      return { items: parseUSGS(r.json).map((f) => usgsItem(this, f, r)).filter((i) => inBox(i.lat, i.lon, bbox)), note: 'Magnitude 2.5 and up, last 7 days.' };
    },
    layerTitle: 'Earthquakes',
  },
  {
    id: 'emsc', name: 'EMSC earthquakes', group: 'hazard', homepage: 'https://www.seismicportal.eu/', hosts: ['www.seismicportal.eu'],
    about: 'Does a second, independent earthquake network agree with USGS?', caveat: 'A difference of a few tenths of magnitude from USGS is normal.',
    accepts: ['place', 'topic'], when: (q) => aboutPlace(q) || hits(q, QUAKE),
    async search(q, ctx) {
      const place = await locate(q), win = windowFor(q), a = quakeArea(place);
      const p = new URLSearchParams({ format: 'json', starttime: new Date(win.from).toISOString().slice(0, 19), endtime: new Date(win.to).toISOString().slice(0, 19), minmagnitude: a.minmag, orderby: 'time', limit: 100 });
      if (a.circle) { p.set('latitude', a.circle[0]); p.set('longitude', a.circle[1]); p.set('maxradius', (a.circle[2] / 111.2).toFixed(2)); }
      if (a.box) { const [w, s, e, n] = a.box; p.set('minlatitude', s); p.set('maxlatitude', n); if (w <= e) { p.set('minlongitude', Math.max(-180, w)); p.set('maxlongitude', Math.min(180, e)); } }
      const r = await jsonOrNone(ctx, `https://www.seismicportal.eu/fdsnws/event/1/query?${p}`, { ttl: 120, timeout: 20000 });
      const items = (r.status === 204 ? [] : parseEMSC(r.json)).filter((x) => !a.box || inBox(num(x.lat), num(x.lon), a.box)).map((x) => emscItem(this, x, r, place));
      return { items, note: join(place?.note, a.note, win.note, items.length >= 100 && 'Showing the newest 100.', hits(q, /\b(explosion|explosions|blast|detonation)\b/) && BLAST) };
    },
  },
  {
    id: 'nws', name: 'US National Weather Service', group: 'hazard', homepage: 'https://www.weather.gov/', hosts: ['api.weather.gov'],
    about: 'Which official US weather warnings are in force here?', caveat: 'United States and its territories only. It says nothing about Cuba or any other country.',
    accepts: ['place', 'topic'], when: (q) => Boolean(usScope(q)) && (aboutPlace(q) || hits(q, NWS_WORDS)),
    async search(q, ctx) { return nws(this, ctx, usScope(q)); },
    async panel(desk, ctx) { const scope = usDeskScope(desk); if (!scope) throw notCovered('the US weather service covers only the United States and its territories, so nothing was checked.'); return nws(this, ctx, scope); },
    panelTitle: 'US weather alerts', panelTtl: 300,
    async layer(bbox, ctx) {
      if (!US_AREAS.some((a) => overlaps(a.bbox, bbox))) throw notCovered('US weather alerts cover only the United States.');
      const r = await ctx.getJSON('https://api.weather.gov/alerts/active?status=actual', { ttl: 180, headers: { accept: 'application/geo+json' }, maxBytes: 40e6, timeout: 25000 }); const all = parseNWS(r.json);
      const drawn = all.filter((f) => f.geometry);
      return { items: drawn.map((f) => nwsItem(this, f, r)).filter((i) => inBox(i.lat, i.lon, bbox)), note: `${all.length - drawn.length} of ${all.length} US alerts name counties instead of a shape, so they cannot be drawn here.` };
    },
    layerTitle: 'US weather alerts',
  },
  {
    id: 'nhc', name: 'National Hurricane Center', group: 'hazard', homepage: 'https://www.nhc.noaa.gov/', hosts: ['www.nhc.noaa.gov'],
    about: 'Is there a tropical storm or hurricane, where is it and how strong?', caveat: 'New advisories come every 6 hours, or 3 when watches or warnings are up. Atlantic and eastern Pacific only.',
    accepts: ['place', 'topic'], when: (q) => hits(q, STORM_WORDS) || (aboutPlace(q) && (!q.place || overlaps(q.place.bbox, NHC_AREA))),
    async search(q, ctx) { const r = await fetchNHC(ctx); const items = parseNHC(r.json).map((s) => nhcItem(this, s, r, q.place)); return { items, note: join(items.length ? 'All storms active now, wherever they are.' : 'No active storms are listed.', NHC_SCOPE) }; },
    async panel(desk, ctx) { const r = await fetchNHC(ctx); const items = worstFirst(parseNHC(r.json).map((s) => nhcItem(this, s, r))); return { items, note: join(items.length ? '' : 'No active storms are listed.', NHC_SCOPE) }; },
    panelTitle: 'Hurricanes and tropical storms', panelTtl: 900,
    async layer(bbox, ctx) { const r = await fetchNHC(ctx); const all = parseNHC(r.json).map((s) => nhcItem(this, s, r)); return { items: all.filter((i) => inBox(i.lat, i.lon, bbox)), note: all.length ? NHC_SCOPE : 'No active storms are listed.' }; },
    layerTitle: 'Hurricanes and tropical storms',
  },
  {
    id: 'gdacs', name: 'GDACS disaster alerts', group: 'hazard', homepage: 'https://www.gdacs.org/', hosts: ['www.gdacs.org'],
    about: 'Is this disaster big enough to need international help? Covers the whole world.', caveat: 'Green, orange and red come from a computer estimate of impact. They are not warnings and not damage reports.',
    accepts: ['place', 'topic'], when: (q) => aboutPlace(q) || hits(q, DISASTER),
    async search(q, ctx) {
      const { r, events } = await fetchGDACS(ctx); const win = windowFor(q); const said = fold(q.text).split(/[^a-z0-9]+/).filter((w) => w.length > 3);
      const inTime = events.filter((e) => { const a = Date.parse(e.from), b = Date.parse(e.to || e.from); return Number.isNaN(a) || (a <= win.to && b >= win.from); });
      const named = inTime.filter((e) => e.name && said.some((w) => fold(e.name).split(/[^a-z0-9]+/).includes(w)));
      const place = named.length ? null : aboutPlace(q) ? await locate(q) : q.place; const found = named.length ? named : place ? inTime.filter((e) => gdacsNear(e, place)) : inTime.filter((e) => e.level !== 'Green');
      return { items: worstFirst(found.map((e) => gdacsItem(this, e, r, place))), note: join(named.length ? 'Matched by name.' : place ? `In or near ${place.name}.` : 'No place was recognised, so this shows orange and red alerts worldwide.', win.note, `GDACS lists ${events.length} events now.`, 'Source: GDACS (CC BY 4.0).') };
    },
    async panel(desk, ctx) {
      const { r, events } = await fetchGDACS(ctx); const now = events.filter((e) => active(e)); const box = desk.bbox && grow(desk.bbox, 1); const show = box ? now.filter((e) => inBox(e.lat, e.lon, box)) : now.filter((e) => e.level !== 'Green');
      return { items: worstFirst(show.map((e) => gdacsItem(this, e, r))), note: join(box ? 'Active events in this area.' : `Orange and red only. ${now.length - show.length} smaller (green) events are not shown.`, 'Source: GDACS (CC BY 4.0).') };
    },
    panelTitle: 'Disasters', panelTtl: 900,
    async layer(bbox, ctx) { const { r, events } = await fetchGDACS(ctx); return { items: events.filter((e) => active(e) && inBox(e.lat, e.lon, bbox)).map((e) => gdacsItem(this, e, r)), note: 'Active events. Source: GDACS (CC BY 4.0).' }; },
    layerTitle: 'Disasters (GDACS)',
  },
  {
    id: 'tsunami', name: 'US tsunami centres', group: 'hazard', homepage: 'https://www.tsunami.gov/', hosts: ['www.tsunami.gov'],
    about: 'What is the latest official US tsunami message?', caveat: 'Each feed holds only the latest message, which can be weeks old. Caribbean messages are not included.',
    accepts: ['topic'], when: (q) => hits(q, /\b(tsunami|tsunamis|maremoto|maremotos|earthquake|quake|terremoto|sismo)\b/),
    async search(q, ctx) { return tsunami(this, ctx); },
    async panel(desk, ctx) { return tsunami(this, ctx); },
    panelTitle: 'Tsunami messages', panelTtl: 300,
  },
  {
    id: 'firms', name: 'NASA FIRMS heat detections', group: 'hazard', homepage: 'https://firms.modaps.eosdis.nasa.gov/', hosts: ['firms.modaps.eosdis.nasa.gov'], keys: ['FIRMS_MAP_KEY'], timeout: 45000,
    about: 'Did a satellite see unusual heat at this place and time?', caveat: 'It sees heat, not causes. Clouds hide everything, and each satellite passes about twice a day.',
    accepts: ['place', 'topic'], when: (q) => aboutPlace(q) || hits(q, HEAT),
    async search(q, ctx) {
      const place = await locate(q); if (!place) throw new SourceError('No place was recognised in your question, so no satellite data was checked. Add a town or coordinates.', 'bad-input');
      const win = windowFor(q); const small = isSmall(place, 60); const box = small ? [place.lon - 0.3, Math.max(-90, place.lat - 0.3), place.lon + 0.3, Math.min(90, place.lat + 0.3)] : place.bbox;
      if (box[2] - box[0] > 60 || box[0] > box[2]) throw new SourceError(`${place.name} is too large for this check. Search for a town, region or coordinates.`, 'bad-input');
      const { rows, note } = await firms(ctx, box, win.from, win.to);
      return { items: rows.slice(0, 80).map((x) => firmsItem(this, x, x.r, place)), total: rows.length, note: join(place.note, small ? `Within about 30 km of ${place.name}.` : `In a box around ${place.name}.`, win.note, note, rows.length > 80 && `Showing the 80 strongest of ${rows.length}.`, HEAT_NOTE) };
    },
    async panel(desk, ctx) {
      if (!desk.bbox || desk.bbox[2] - desk.bbox[0] > 60) throw new SourceError('This desk has no area small enough to check for heat. Set one in the desk’s settings.', 'bad-input');
      const now = Math.floor(Date.now() / 9e5) * 9e5; const { rows, note } = await firms(ctx, desk.bbox, now - DAY, now);
      return { items: rows.slice(0, 20).map((x) => firmsItem(this, x, x.r)), total: rows.length, note: join(`${rows.length} detections in this area in the last 24 hours, strongest first.`, note, HEAT_NOTE) };
    },
    panelTitle: 'Heat seen by satellite', panelTtl: 1800,
    async layer(bbox, ctx) {
      if (bbox[2] - bbox[0] > 40 || bbox[3] - bbox[1] > 30) throw new SourceError('Zoom in to see heat detections.', 'bad-input');
      const now = Math.floor(Date.now() / 9e5) * 9e5; const wide = [Math.max(-180, Math.floor(bbox[0])), Math.max(-90, Math.floor(bbox[1])), Math.min(180, Math.ceil(bbox[2])), Math.min(90, Math.ceil(bbox[3]))]; const { rows, note } = await firms(ctx, wide, now - DAY, now); const seen = rows.filter((x) => inBox(x.lat, x.lon, bbox));
      return { items: seen.slice(0, 1200).map((x) => firmsItem(this, x, x.r)), total: seen.length, note: join('Last 24 hours.', note, seen.length > 1200 && `Showing the 1,200 strongest of ${seen.length}.`) };
    },
    layerTitle: 'Heat seen by satellite (NASA)',
  },
  {
    id: 'who', name: 'WHO outbreak notices', group: 'hazard', homepage: 'https://www.who.int/emergencies/disease-outbreak-news', hosts: ['www.who.int'],
    about: 'Has the World Health Organization confirmed a disease outbreak?', caveat: 'Notices often come weeks after the first local reports.',
    accepts: ['topic', 'place'], when: (q) => hits(q, HEALTH) || (aboutPlace(q) && Boolean(q.place?.country)),
    async search(q, ctx) {
      const { r, list } = await fetchWHO(ctx); const text = (v) => `${v.Title} ${cleanText(v.Summary)}`; const oldest = list.map((v) => v.PublicationDateAndTime).filter(Boolean).sort()[0];
      const names = q.place?.country ? countryWords(q.place.country) : []; const terms = fold(q.text).split(/[^a-z0-9]+/).filter((w) => w.length > 3 && !HEALTH_STOP.has(w) && !names.some((n) => n.split(' ').includes(w)));
      const found = list.filter((v) => (!names.length || saysAny(text(v), names)) && (aboutPlace(q) || terms.every((w) => fold(text(v)).includes(w))));
      return { items: found.map((v) => whoItem(this, v, r)), note: join(found.length ? '' : 'No WHO notice matches your words.', oldest && `Checked the last ${list.length} notices, back to ${shortDate(Date.parse(oldest))}.`, WHO_NOTE) };
    },
    async panel(desk, ctx) {
      const { r, list } = await fetchWHO(ctx); const names = (desk.countries || []).flatMap((c) => countryWords(c)); const mine = names.length ? list.filter((v) => saysAny(`${v.Title} ${cleanText(v.Summary)}`, names)) : [];
      const show = mine.length ? mine : list.slice(0, 10); return { items: show.map((v) => whoItem(this, v, r)), note: join(names.length && !mine.length && `None of the last ${list.length} notices names this desk’s countries. Showing the newest worldwide.`, WHO_NOTE) };
    },
    panelTitle: 'Disease outbreaks', panelTtl: 3600,
  },
];
