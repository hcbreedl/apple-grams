// Aircraft in flight, US airspace limits and US airport delays.
import { makeItem } from '../item.js';
import { HOST_PACING, SourceError } from '../fetcher.js';
import { cleanText, fold, haversineKm, inBbox } from '../util.js';
import { byNewest, joinNotes, settle } from './news.js';
import { complete } from '../fetcher.js';

HOST_PACING['opendata.adsb.fi'] = 1100; // 1 request a second, and refused requests count
HOST_PACING['api.adsb.lol'] = 2000; // 500 requests a day without a key
HOST_PACING['tfr.faa.gov'] = 1000;

const FI = 'https://opendata.adsb.fi/api'; const LOL = 'https://api.adsb.lol/v2';
const NM = 1.852;
const round = (n, d = 0) => { const p = 10 ** d; return Math.round(n * p) / p; };
const fmt = (n) => Math.round(n).toLocaleString('en-US');
export function ageText(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return null;
  if (seconds < 90) return `${Math.round(seconds)} ${Math.round(seconds) === 1 ? 'second' : 'seconds'} ago`;
  if (seconds < 5400) return `${Math.round(seconds / 60)} minutes ago`;
  if (seconds < 48 * 3600) return `${Math.round(seconds / 3600)} hours ago`;
  return `${Math.round(seconds / 86400)} days ago`;
}
const finite = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

// ---------- aircraft ----------
/** adsb.fi and adsb.lol share this layout. Times are worked out from the reply's own clock, never from ours. */
export function parseAircraft(json) {
  const list = json?.ac ?? json?.aircraft;
  if (!Array.isArray(list)) throw new SourceError('The aircraft network’s reply has no aircraft list.', 'bad-data');
  const raw = finite(json.now); const now = raw == null ? null : raw > 1e12 ? raw : raw * 1000;
  const at = (age) => (now != null && age != null ? new Date(now - age * 1000).toISOString() : null);
  return list.filter((a) => a && /^~?[0-9a-f]{6}$/i.test(a.hex || '')).map((a) => {
    const live = finite(a.lat) != null && finite(a.lon) != null; const last = !live && a.lastPosition ? a.lastPosition : null;
    const flags = finite(a.dbFlags) || 0; const seen = finite(a.seen); const seenPos = live ? finite(a.seen_pos) ?? seen : finite(last?.seen_pos);
    return {
      hex: a.hex.toLowerCase(), callsign: cleanText(a.flight) || null, reg: cleanText(a.r) || null, type: cleanText(a.t) || null, model: cleanText(a.desc) || null, owner: cleanText(a.ownOp) || null, year: a.year || null,
      lat: live ? Number(a.lat) : finite(last?.lat), lon: live ? Number(a.lon) : finite(last?.lon), oldPosition: Boolean(last), posAge: seenPos, seen, posTime: at(seenPos), seenTime: at(seen),
      onGround: a.alt_baro === 'ground', altitude: a.alt_baro === 'ground' ? null : finite(a.alt_baro) ?? finite(a.alt_geom), speed: finite(a.gs), track: finite(a.track), heading: finite(a.true_heading) ?? finite(a.mag_heading), climb: finite(a.baro_rate) ?? finite(a.geom_rate),
      squawk: a.squawk ? String(a.squawk) : null, emergency: a.emergency && a.emergency !== 'none' ? String(a.emergency) : null, method: a.type || null,
      military: Boolean(flags & 1), interesting: Boolean(flags & 2), privacy: Boolean(flags & 4), limited: Boolean(flags & 8), gpsLost: finite(a.gpsOkBefore) != null,
    };
  });
}
const SQUAWK = { 7500: 'hijacking code', 7600: 'radio failure code', 7700: 'emergency code' };
const METHOD = [[/^adsb/, 'Sent by the aircraft'], [/^adsr/, 'Relayed by a ground station'], [/^mlat/, 'Worked out from several receivers, less exact'], [/^tisb/, 'From ground radar, less exact'], [/^adsc/, 'Sent by satellite link, updated rarely'], [/^mode_s/, 'No position sent']];
export function aircraftFields(a, seenBy = []) {
  const name = a.callsign || a.reg || a.hex.toUpperCase(); const alarm = SQUAWK[a.squawk];
  const today = (a.posTime || a.seenTime || '').slice(0, 10); const hexOk = !a.hex.startsWith('~');
  return {
    kind: 'aircraft', key: a.hex, title: [name, a.model || a.type].filter(Boolean).join(' · '), url: hexOk ? `https://globe.adsb.fi/?icao=${a.hex}` : 'https://globe.adsb.fi/',
    summary: [a.military && 'Listed as military.', a.onGround ? 'On the ground.' : a.altitude != null && `At ${fmt(a.altitude)} feet.`, a.oldPosition && 'Only an older position is known.'].filter(Boolean).join(' '),
    lat: a.lat, lon: a.lon, approx: a.oldPosition ? 'Last known position, no longer being received' : /^(mlat|tisb)/.test(a.method || '') ? 'Estimated by receivers' : null,
    time: a.posTime || a.seenTime, timeKind: 'observed', severity: alarm ? 'warning' : null,
    facts: [
      ['Registration', a.reg], ['Callsign', a.callsign], ['Type', a.model || a.type], ['Altitude', a.onGround ? 'On the ground' : a.altitude != null ? `${fmt(a.altitude)} ft (${fmt(a.altitude * 0.3048)} m)` : null],
      ['Speed', a.speed != null ? `${fmt(a.speed)} kt (${fmt(a.speed * NM)} km/h)` : null], ['Track', a.track != null ? `${round(a.track)}°` : null], ['Heading', a.track == null && a.heading != null ? `${round(a.heading)}°` : null],
      ['Climb', a.climb != null && Math.abs(a.climb) >= 100 ? `${a.climb > 0 ? 'Climbing' : 'Descending'} ${fmt(Math.abs(a.climb))} ft a minute` : null],
      ['Position seen', a.lat == null ? 'No position received' : ageText(a.posAge)], ['Last seen', ageText(a.seen)], ['Squawk', a.squawk ? `${a.squawk}${alarm ? ` (${alarm})` : ''}` : null], ['Emergency flag', a.emergency],
      ['Marked as', [a.military && 'military', a.interesting && 'of interest', a.privacy && 'using a privacy address', a.limited && 'owner asked for limited display'].filter(Boolean).join(', ')],
      ['Position source', (METHOD.find(([re]) => re.test(a.method || '')) || [])[1]], ['Owner or operator', a.owner], ['Built', a.year], ['Transponder code', a.hex.toUpperCase()], ['Data from', seenBy.join(' and ')],
    ],
    caution: joinNotes(alarm && 'Emergency codes are often set by mistake or in tests. Look for a second source.', a.gpsLost && 'This aircraft recently lost reliable GPS, so its position may be wrong.', !hexOk && 'This is a temporary radar address, not the aircraft’s own.'),
    links: hexOk ? [{ label: 'adsb.fi map', url: `https://globe.adsb.fi/?icao=${a.hex}` }, { label: 'adsb.lol map', url: `https://adsb.lol/?icao=${a.hex}` }, { label: 'Flight path that day (ADS-B Exchange)', url: `https://globe.adsbexchange.com/?icao=${a.hex}${today ? `&showTrace=${today}` : ''}` },
      ...(a.lat != null ? [{ label: 'GPS interference here (GPSJam)', url: `https://gpsjam.org/?lat=${round(a.lat, 2)}&lon=${round(a.lon, 2)}&z=5` }] : [])] : [],
  };
}
/** Same aircraft from two networks: keep the fresher position. */
export function mergeAircraft(lists) {
  const by = new Map();
  for (const { from, rows, r } of lists) for (const a of rows) {
    const old = by.get(a.hex); const when = (x) => x.posTime || x.seenTime || '';
    if (!old) by.set(a.hex, { a, r, from: [from] });
    else { old.from.push(from); if ((a.lat != null && old.a.lat == null) || (Boolean(a.lat != null) === Boolean(old.a.lat != null) && when(a) > when(old.a))) { old.a = { ...a, owner: a.owner || old.a.owner, model: a.model || old.a.model }; old.r = r; } }
  }
  return [...by.values()];
}
/** What to look up, or null when the text cannot be an aircraft identifier. */
export function aircraftKey(ids = {}) {
  if (ids.hex) return { by: 'hex', value: ids.hex.toLowerCase() };
  if (ids.reg) return { by: 'reg', value: ids.reg.toUpperCase() };
  if (ids.callsign) return { by: 'callsign', value: ids.callsign.toUpperCase() };
  const n = String(ids.name || '').trim().toUpperCase().replace(/\s+/g, '');
  if (/^[A-Z]{3}\d[A-Z0-9]{0,4}$/.test(n)) return { by: 'callsign', value: n };
  if (/^(?:N\d{1,5}[A-Z]{0,2}|[A-Z0-9]{1,2}-[A-Z0-9]{3,5}|YV\d{3,4})$/.test(n)) return { by: 'reg', value: n };
  if (/^[0-9A-F]{6}$/.test(n)) return { by: 'hex', value: n.toLowerCase() };
  if (/^[A-Z]{2,7}\d{1,4}$/.test(n) && n.length <= 8) return { by: 'callsign', value: n };
  return null;
}
// A look-up of one aircraft may answer 404 in the service's own data format. Any other 404 means the address has moved.
const orEmpty = (e) => { if (e.status === 404 && /^\s*[{[]/.test(e.detail || '')) return { rows: [], r: {} }; throw e; };
const fromNet = (url, ttl, ctx, orElse = (e) => { throw e; }) => ctx.getJSON(url, { ttl, retries: 0, timeout: 12000, staleFor: 120, signal: ctx.signal }).then((r) => ({ rows: parseAircraft(r.json), r })).catch(orElse);
let fiDown = 0;
/** One map circle or one list, from adsb.fi, or from adsb.lol when adsb.fi does not answer. */
async function fiThenLol(fiPath, lolPath, ttl, ctx) {
  let first;
  if (Date.now() > fiDown) { try { return { ...(await fromNet(FI + fiPath, ttl, ctx)), from: 'adsb.fi' }; } catch (e) { if (e.kind === 'cancelled') throw e; first = e; fiDown = Date.now() + 60e3; } }
  try { return { ...(await fromNet(LOL + lolPath, Math.max(ttl, 180), ctx)), from: 'adsb.lol' }; } catch (e) { throw first || e; }
}
/** Circles of up to 250 nautical miles that cover a map area, nearest the centre first. */
export function coverTiles([w, s, e, n], max = 6) {
  s = Math.max(-85, s); n = Math.min(85, n); const width = e >= w ? e - w : e + 360 - w; const lat = (s + n) / 2; const wrap = (x) => ((x + 540) % 360) - 180; const lon = wrap(w + width / 2);
  const reach = width >= 170 ? Infinity : Math.max(...[s, lat, n].map((y) => haversineKm(lat, 0, y, width / 2))) / NM;
  if (reach <= 249) return { tiles: [{ lat: round(lat, 2), lon: round(lon, 2), nm: Math.max(5, Math.ceil(reach) + 1) }], complete: true };
  const cells = []; const rows = Math.ceil((n - s) / 5.8); const h = (n - s) / rows;
  for (let i = 0; i < rows; i += 1) {
    const y0 = s + i * h, y1 = y0 + h; const low = y0 <= 0 && y1 >= 0 ? 0 : Math.min(Math.abs(y0), Math.abs(y1)); const cols = Math.ceil((width * Math.cos((low * Math.PI) / 180)) / 5.8); const step = width / cols;
    for (let j = 0; j < cols; j += 1) { const y = y0 + h / 2, x = wrap(w + (j + 0.5) * step); cells.push({ lat: round(y, 2), lon: round(x, 2), nm: 250, d: haversineKm(lat, lon, y, x) }); }
  }
  cells.sort((a, b) => a.d - b.d);
  return { tiles: cells.slice(0, max).map(({ lat: y, lon: x, nm }) => ({ lat: y, lon: x, nm })), complete: cells.length <= max };
}
const NOT_EVIDENCE = 'No aircraft shown is not evidence that none are there.';
const credit = 'Data from adsb.fi and adsb.lol volunteers.';
const aircraft = {
  id: 'aircraft', name: 'Aircraft positions (adsb.fi, adsb.lol)', group: 'air',
  about: 'Where an aircraft is now, by registration, callsign or transponder code, and what is flying in the map area.',
  caveat: `${NOT_EVIDENCE} Many military and private flights do not broadcast, and receivers are sparse over the sea and Cuba. Positions can be faked.`,
  homepage: 'https://adsb.fi/', hosts: ['opendata.adsb.fi', 'api.adsb.lol'], accepts: ['aircraft'], timeout: 60000,
  async search(q, ctx) {
    const k = aircraftKey(q.ids?.hex || q.ids?.reg || q.ids?.callsign ? q.ids : { name: q.ids?.name || q.text });
    if (!k) throw new SourceError('Enter a registration such as N123AB, a flight callsign such as AAL123, or a six-character transponder code.', 'bad-input');
    const v = encodeURIComponent(k.value);
    const { ok, failed } = await settle([
      { label: 'adsb.fi', run: () => fromNet(`${FI}/v2/${{ hex: 'hex', reg: 'registration', callsign: 'callsign' }[k.by]}/${v}`, 20, ctx, orEmpty) },
      { label: 'adsb.lol', run: () => fromNet(`${LOL}/${k.by}/${v}`, 60, ctx, orEmpty) },
    ]);
    const plain = (s) => String(s || '').toUpperCase().replace(/[^0-9A-Z]/g, ''); const asked = (a) => plain({ hex: a.hex, reg: a.reg, callsign: a.callsign }[k.by]) === plain(k.value);
    const items = mergeAircraft(ok.map((o) => ({ from: o.label, ...o.value, rows: o.value.rows.filter(asked) }))).map(({ a, r, from }) => makeItem(aircraft, aircraftFields(a, from), r));
    complete(items, failed.map((f) => `${f.label} did not answer: ${f.error.message}`), failed[0]?.error);
    return { items, note: joinNotes(failed.length && `${failed[0].label} did not answer: ${failed[0].error.message}`, !items.length && `Not being received now. It may be on the ground, out of range or not broadcasting. ${NOT_EVIDENCE}`, !items.length && k.by === 'callsign' && 'Callsigns use the airline’s three-letter code, so flight AA123 is AAL123.', items.length && credit) };
  },
  layerTitle: 'Aircraft now',
  async layer(bbox, ctx) {
    const { tiles, complete } = coverTiles(bbox); const lists = []; const errors = [];
    for (const t of tiles) { try { lists.push(await fiThenLol(`/v3/lat/${t.lat}/lon/${t.lon}/dist/${t.nm}`, `/point/${t.lat}/${t.lon}/${t.nm}`, 20, ctx)); } catch (e) { if (e.kind === 'cancelled') throw e; errors.push(e); if (errors.length >= 2 && !lists.length) break; } }
    if (!lists.length) throw errors[0];
    const all = mergeAircraft(lists).filter(({ a }) => a.lat != null && inBbox(a.lat, a.lon, bbox)).sort((x, y) => Number(y.a.military || Boolean(SQUAWK[y.a.squawk])) - Number(x.a.military || Boolean(SQUAWK[x.a.squawk])));
    const items = all.slice(0, 1200).map(({ a, r, from }) => makeItem(aircraft, aircraftFields(a, [...new Set(from)]), r));
    return { items, total: all.length, note: joinNotes(!complete && 'The map area is too large to cover. Aircraft are shown near its centre only. Zoom in to see the rest.', errors.length && `${errors.length} of ${tiles.length} parts of the map did not load.`, all.length > items.length && `Showing ${fmt(items.length)} of ${fmt(all.length)} aircraft.`, NOT_EVIDENCE, credit) };
  },
};
const widen = ([w, s, e, n], d) => (e >= w && e - w + 2 * d >= 360 ? [-180, Math.max(-90, s - d), 180, Math.min(90, n + d)] : [((w - d + 540) % 360) - 180, Math.max(-90, s - d), ((e + d + 540) % 360) - 180, Math.min(90, n + d)]);
async function militaryIn(bbox, ctx) {
  const list = await fiThenLol('/v2/mil', '/mil', 60, ctx);
  const inside = list.rows.filter((a) => a.lat != null && inBbox(a.lat, a.lon, bbox)); const unplaced = list.rows.filter((a) => a.lat == null).length;
  const items = inside.map((a) => makeItem(military, aircraftFields(a, [list.from]), list.r)).sort(byNewest);
  return { items, note: joinNotes(`In this area: ${items.length} of ${fmt(list.rows.length)} military-listed aircraft heard worldwide.`, unplaced && `${fmt(unplaced)} sent no position, so they could be anywhere.`, NOT_EVIDENCE, `Data from ${list.from}.`) };
}
const AIR_TOPIC = /\b(?:aircraft|airspace|jets?|warplanes?|bombers?|fighters?|drones?|air ?strikes?|strikes?|air force|missiles?|military|invasion|surveillance|avion(?:es)?|ataques?|militar)\b/;
const SPACE_TOPIC = /\b(?:airspace|flights?|no.fly|notam|tfr|rockets?|launch|aviation|air ?traffic|espacio aereo|vuelos?)\b/;
const military = {
  id: 'military-air', name: 'Military-listed aircraft', group: 'air',
  about: 'Aircraft that a public database lists as military and that are broadcasting now.',
  caveat: `${NOT_EVIDENCE} Many military flights stay silent. The military label comes from a database that misses some aircraft and includes trainers and transports.`,
  homepage: 'https://adsb.fi/', hosts: ['opendata.adsb.fi', 'api.adsb.lol'], accepts: ['place', 'topic'], timeout: 40000, when: (q) => Boolean(q.place?.bbox) && (q.type === 'place' || AIR_TOPIC.test(fold(q.text))),
  async search(q, ctx) { const r = await militaryIn(widen(q.place.bbox, 2), ctx); return { ...r, note: joinNotes('Includes a margin of about 200 km around the place.', r.note) }; },
  panelTitle: 'Military-listed aircraft in this area', panelTtl: 120,
  async panel(desk, ctx) { if (!desk?.bbox) return { items: [], note: 'This desk has no map area. Pick a desk with one to see aircraft here.' }; return militaryIn(desk.bbox, ctx); },
  layerTitle: 'Military-listed aircraft',
  async layer(bbox, ctx) { return militaryIn(bbox, ctx); },
};

// ---------- aircraft register ----------
export function parseAdsbdb(json) {
  const r = json?.response; if (r === undefined) throw new SourceError('The aircraft register’s reply was not understood.', 'bad-data');
  if (typeof r === 'string') return { aircraft: null, route: null };
  return { aircraft: r?.aircraft || null, route: r?.flightroute || null };
}
const airport = (a) => (a ? [a.municipality, a.name, a.iata_code || a.icao_code].filter(Boolean).join(', ') : null);
const register = {
  id: 'adsbdb', name: 'Aircraft register (adsbdb)', group: 'air',
  about: 'Who an aircraft is registered to, and the usual route of a flight number.',
  caveat: 'Kept by volunteers, so owners can be out of date. Routes are the usual ones, not proof of where a flight went today.',
  homepage: 'https://www.adsbdb.com/', hosts: ['api.adsbdb.com'], accepts: ['aircraft'],
  async search(q, ctx) {
    const k = aircraftKey(q.ids?.hex || q.ids?.reg || q.ids?.callsign ? q.ids : { name: q.ids?.name || q.text });
    if (!k) throw new SourceError('Enter a registration such as N123AB, a flight callsign such as AAL123, or a six-character transponder code.', 'bad-input');
    const r = await ctx.getJSON(`https://api.adsbdb.com/v0/${k.by === 'callsign' ? 'callsign' : 'aircraft'}/${encodeURIComponent(k.value)}`, { ttl: 86400, signal: ctx.signal, okStatuses: [404] });
    // Its "not found" is {"response":"unknown …"}. Anything else at 404 is not an answer.
    if (r.status === 404 && !/^unknown /i.test(r.json?.response || '')) throw new SourceError('Not found at the source (HTTP 404). Its address may have changed.', 'not-found');
    const { aircraft: a, route } = r.status === 404 ? {} : parseAdsbdb(r.json); const items = [];
    if (a) items.push(makeItem(register, { kind: 'record', title: [a.registration, a.manufacturer, a.type].filter(Boolean).join(' · '), key: `a:${a.mode_s || k.value}`, url: null, facts: [['Registration', a.registration], ['Registered to', a.registered_owner], ['Registered in', a.registered_owner_country_name], ['Maker', a.manufacturer], ['Type', a.type], ['Type code', a.icao_type], ['Transponder code', a.mode_s]], links: a.registration ? [{ label: 'Photos (JetPhotos)', url: `https://www.jetphotos.com/registration/${encodeURIComponent(a.registration)}` }] : [] }, r));
    if (route) items.push(makeItem(register, { kind: 'record', title: `${route.callsign}: usual route`, key: `r:${route.callsign}`, url: null, facts: [['Airline', route.airline?.name], ['From', airport(route.origin)], ['Via', airport(route.midpoint)], ['To', airport(route.destination)]], caution: 'This is the usual route for the flight number. Today’s flight may differ.' }, r));
    return { items, note: items.length ? null : 'Not in this register. It is incomplete, above all for military and Cuban aircraft.' };
  },
};

// ---------- FAA flight restrictions ----------
export function parseTfrList(json) {
  if (!Array.isArray(json)) throw new SourceError('The FAA’s list of flight restrictions was not understood.', 'bad-data');
  const by = new Map();
  for (const t of json) {
    if (!/^\d+\/\d+$/.test(t?.notam_id || '')) continue;
    const m = String(t.mod_abs_time || '').match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})$/); // UTC, checked against the FAA's own detail file
    by.set(t.notam_id, { id: t.notam_id, state: t.state || null, type: t.type || null, facility: t.facility || null, text: cleanText(t.description).replace(/^,\s*/, ''), changed: m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00Z` : null });
  }
  // Some restrictions are permanent, so a list with none in it was not read properly.
  if (!by.size) throw new SourceError('The FAA’s list of flight restrictions came back empty, which is not believable.', 'bad-data');
  return [...by.values()];
}
/** NOTAM number to the box around its shapes. The key looks like "6/9306-1-FDC-F" and one notice can have several shapes. */
export function parseTfrShapes(json) {
  if (!Array.isArray(json?.features)) throw new SourceError('The FAA’s restriction shapes were not understood.', 'bad-data');
  const by = new Map();
  for (const f of json.features) {
    const id = String(f?.properties?.NOTAM_KEY || '').split('-')[0]; const g = f?.geometry; if (!id || !g) continue;
    const pts = g.type === 'Polygon' ? g.coordinates.flat(1) : g.type === 'MultiPolygon' ? g.coordinates.flat(2) : [];
    for (const [lon, lat] of pts) { if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue; const b = by.get(id); by.set(id, b ? [Math.min(b[0], lon), Math.min(b[1], lat), Math.max(b[2], lon), Math.max(b[3], lat)] : [lon, lat, lon, lat]); }
  }
  return by;
}
const TFR_TYPE = { VIP: 'VIP movement', SECURITY: 'Security', HAZARDS: 'Hazard', 'SPACE OPERATIONS': 'Space launch or landing', SPECIAL: 'Special', 'UAS PUBLIC GATHERING': 'Drones banned over a public event', 'AIR SHOWS/SPORTS': 'Air show or sports event' };
async function restrictions(ctx) {
  const { ok, failed } = await settle([
    { label: 'list', run: () => ctx.getJSON('https://tfr.faa.gov/tfrapi/getTfrList', { ttl: 300, timeout: 20000, signal: ctx.signal }).then((r) => ({ r, rows: parseTfrList(r.json) })) },
    { label: 'shapes', run: () => ctx.getJSON('https://tfr.faa.gov/geoserver/TFR/ows?service=WFS&version=1.1.0&request=GetFeature&typeName=TFR:V_TFR_LOC&maxFeatures=1000&outputFormat=application/json&srsname=EPSG:4326', { ttl: 600, timeout: 25000, signal: ctx.signal }).then((r) => parseTfrShapes(r.json)) },
  ]);
  const list = ok.find((o) => o.label === 'list')?.value; if (!list) throw failed.find((f) => f.label === 'list').error;
  const shapes = ok.find((o) => o.label === 'shapes')?.value || new Map();
  const rows = list.rows.map((t) => {
    const b = shapes.get(t.id); const kind = TFR_TYPE[t.type] || cleanText(t.type) || 'Flight restriction';
    const item = makeItem(tfr, {
      kind: 'alert', title: `${kind}: ${t.text || t.state || t.id}`, key: t.id, series: `tfr:${t.id}`, url: `https://tfr.faa.gov/tfr3/?page=detail_${t.id.replace('/', '_')}`, time: t.changed, timeKind: 'updated', outletName: 'FAA', severity: /SECURITY|VIP|HAZARDS|SPACE/.test(t.type || '') ? 'notice' : 'info',
      lat: b ? (b[1] + b[3]) / 2 : null, lon: b ? (b[0] + b[2]) / 2 : null, approx: b ? 'Centre of the restricted area' : null,
      facts: [['Notice number', `FDC ${t.id}`], ['State', t.state], ['Size', b ? `About ${fmt(Math.max(1, haversineKm(b[1], (b[0] + b[2]) / 2, b[3], (b[0] + b[2]) / 2) / NM))} by ${fmt(Math.max(1, haversineKm((b[1] + b[3]) / 2, b[0], (b[1] + b[3]) / 2, b[2]) / NM))} nautical miles` : null], ['Control centre', t.facility]],
      caution: 'Open the notice for exact times and heights. Pilots must use an official briefing.',
    }, list.r);
    return { t, item };
  });
  return { rows, unplaced: rows.filter((x) => x.item.lat == null).length, shapesError: failed.find((f) => f.label === 'shapes')?.error || null };
}
const tfrNote = (d, shown, more) => joinNotes(more, d.shapesError ? `The FAA’s map shapes did not load, so places are missing: ${d.shapesError.message}` : null, shown.length ? null : 'The FAA covers US airspace only.');
const tfr = {
  id: 'faa-tfr', name: 'FAA flight restrictions', group: 'air',
  about: 'Where the US has closed or limited airspace, such as for security, rocket launches or VIP visits.',
  caveat: 'US airspace only. Overseas airspace warnings and permanent zones are published elsewhere.',
  homepage: 'https://tfr.faa.gov/', hosts: ['tfr.faa.gov'], accepts: ['place', 'topic'], timeout: 50000, when: (q) => Boolean(q.place?.bbox) && (q.type === 'place' || SPACE_TOPIC.test(fold(q.text))) && [null, undefined, 'US', 'PR', 'CU', 'BS', 'MX', 'CA', 'VI', 'GU'].includes(q.place.country),
  async search(q, ctx) {
    const d = await restrictions(ctx); const box = widen(q.place.bbox, 1.5);
    const items = d.rows.map((x) => x.item).filter((i) => i.lat != null && inBbox(i.lat, i.lon, box)).sort(byNewest);
    return { items, note: tfrNote(d, items, d.unplaced && !d.shapesError ? `${d.unplaced} restrictions have no mapped area and are not included.` : null) };
  },
  panelTitle: 'US flight restrictions', panelTtl: 600,
  async panel(desk, ctx) {
    const d = await restrictions(ctx); const all = d.rows.map((x) => x.item).sort(byNewest); const box = desk?.bbox ? widen(desk.bbox, 2) : null;
    const items = box && !d.shapesError ? all.filter((i) => i.lat != null && inBbox(i.lat, i.lon, box)) : all.slice(0, 40);
    return { items, note: tfrNote(d, items, `${items.length} of ${all.length} current restrictions${box && !d.shapesError ? ' are in or near this area.' : ' shown, newest first.'}`) };
  },
  layerTitle: 'US flight restrictions',
  async layer(bbox, ctx) { const d = await restrictions(ctx); if (d.shapesError) throw d.shapesError; const items = d.rows.map((x) => x.item).filter((i) => i.lat != null && inBbox(i.lat, i.lon, bbox)); return { items, note: joinNotes('Points mark the centre of each area, not its full extent.', d.unplaced && `${d.unplaced} have no mapped area.`) }; },
};

// ---------- FAA airport delays ----------
const arr = (v) => (v == null || v === '' ? [] : Array.isArray(v) ? v : [v]);
const say = (v) => cleanText(typeof v === 'object' ? '' : v);
export function parseDelays(doc) {
  const root = doc?.AIRPORT_STATUS_INFORMATION; if (root === undefined) throw new SourceError('The FAA’s airport status reply was not understood.', 'bad-data');
  const out = []; const updated = say(root.Update_Time) || null;
  const add = (what, code, x, severity, facts, caution) => { if (code) out.push({ what, code, reason: say(x.Reason), severity, facts, caution: caution || null }); };
  for (const g of arr(root.Delay_type)) {
    for (const x of [...arr(g.Ground_Stop_List?.Program), ...arr(g.Ground_Stop_List?.Ground_Stop)]) add('Ground stop', say(x.ARPT), x, 'warning', [['Expected to end', say(x.End_Time)]]);
    for (const x of arr(g.Ground_Delay_List?.Ground_Delay)) add('Ground delay', say(x.ARPT), x, 'notice', [['Average delay', say(x.Avg)], ['Longest delay', say(x.Max)]]);
    for (const x of arr(g.Arrival_Departure_Delay_List?.Delay)) for (const d of arr(x.Arrival_Departure)) add(`${say(d['@Type']) || 'Flight'} delays`, say(x.ARPT), x, 'info', [['Delay', [say(d.Min), say(d.Max)].filter(Boolean).join(' to ')], ['Trend', say(d.Trend)]]);
    for (const x of arr(g.Airport_Closure_List?.Airport)) { const part = /\bCLSD TO\b|\bEXC\b|\bPPR\b|NON ?SKED|TRANSIENT/i.test(say(x.Reason)); add(part ? 'Closed to some aircraft' : 'Airport closed', say(x.ARPT), x, part ? 'info' : 'warning', [['Closed from', say(x.Start)], ['Reopens', say(x.Reopen)]], part && 'The wording limits only some aircraft, so airline flights may be normal.'); }
    for (const x of arr(g.Airspace_Flow_List?.Airspace_Flow)) add('Airspace flow limit', say(x.CTL_Element), x, 'notice', [['Average delay', say(x.Avg)], ['Longest delay', say(x.Max)]]);
  }
  return { updated, rows: out };
}
const delays = {
  id: 'faa-delays', name: 'FAA airport status', group: 'air',
  about: 'Ground stops, delays and closures at US airports now.',
  caveat: 'Covers US airports only, and only delays the FAA manages. An airline can still cancel flights.',
  homepage: 'https://nasstatus.faa.gov/', hosts: ['nasstatus.faa.gov'], accepts: [],
  panelTitle: 'US airport delays', panelTtl: 300,
  async panel(desk, ctx) {
    const r = await ctx.getXML('https://nasstatus.faa.gov/api/airport-status-information', { ttl: 180, signal: ctx.signal }); const { updated, rows } = parseDelays(r.xml);
    const rank = { warning: 0, notice: 1, info: 2 };
    const items = rows.sort((a, b) => rank[a.severity] - rank[b.severity]).map((x) => makeItem(delays, { kind: 'alert', title: `${x.code}: ${x.what}`, summary: x.reason, key: `${x.what}|${x.code}|${x.reason}`, url: 'https://nasstatus.faa.gov/', time: updated, timeKind: 'updated', outletName: 'FAA', severity: x.severity, facts: [['Airport or area', x.code], ...x.facts], caution: x.caution }, r));
    return { items, note: items.length ? null : 'The FAA lists no managed delays right now.' };
  },
};

export default [aircraft, military, register, tfr, delays];
