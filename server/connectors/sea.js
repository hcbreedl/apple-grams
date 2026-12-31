// Ships and warnings at sea.
import { defineKey } from '../config.js';
import { makeItem } from '../item.js';
import { HOST_PACING, SourceError, complete } from '../fetcher.js';
import { cleanText, fold, inBbox, toISO } from '../util.js';
import { COUNTRIES, countryByCode } from '../places.js';
import { ageText } from './air.js';
import { byNewest, contactHeaders, dedupe, feedMatch, joinNotes, newsWordings, settle } from './news.js';

HOST_PACING['ais.openwaters.io'] = 3000; // 20 area searches a minute without an account
HOST_PACING['gateway.api.globalfishingwatch.org'] = 500;
HOST_PACING['msi.nga.mil'] = 500;

defineKey('GFW_TOKEN', { label: 'Global Fishing Watch', signup: 'https://globalfishingwatch.org/our-apis/tokens', gives: 'Ship names, flags and owners over time, port calls, meetings at sea and gaps in tracking. Free for non-commercial use.' });

const flagName = (code) => { if (!code) return null; const iso = String(code).toUpperCase(); return countryByCode(iso)?.name || iso; };
const list = (v) => (Array.isArray(v) ? v : []);

// ---------- live positions ----------
const NAV = { 0: 'Under way', 1: 'At anchor', 2: 'Not under command', 3: 'Restricted in moving', 4: 'Limited by its depth', 5: 'Moored', 6: 'Aground', 7: 'Fishing', 8: 'Under sail', 14: 'Distress beacon' };
export function shipType(n) {
  if (!Number.isFinite(n)) return null;
  const one = { 30: 'Fishing', 31: 'Towing', 32: 'Towing', 33: 'Dredger', 34: 'Diving vessel', 35: 'Military', 36: 'Sailing', 37: 'Pleasure craft', 50: 'Pilot vessel', 51: 'Search and rescue', 52: 'Tug', 53: 'Port tender', 55: 'Law enforcement', 58: 'Medical transport' }[n];
  return one || { 4: 'High-speed craft', 6: 'Passenger', 7: 'Cargo', 8: 'Tanker' }[Math.floor(n / 10)] || 'Other or not stated';
}
export function parseShips(json) {
  const features = json?.type === 'Feature' ? [json] : json?.features;
  if (!Array.isArray(features)) throw new SourceError('The ship network’s reply has no ship list.', 'bad-data');
  const credits = Object.values(json.attribution || {}).filter((x) => typeof x === 'string');
  const ships = features.filter((f) => f?.properties?.mmsi && !['aton', 'base', 'gear'].includes(f.properties.kind)).map((f) => {
    const p = f.properties; const [lon, lat] = list(f.geometry?.coordinates);
    return { mmsi: String(p.mmsi).padStart(9, '0'), name: cleanText(p.name) || null, kind: p.kind || 'vessel', type: shipType(p.type), imo: p.imo || null, callsign: p.callsign || null, flag: p.flag || null, lat: lat ?? null, lon: lon ?? null, time: toISO(p.position_at), speed: p.sog ?? null, track: p.cog ?? null, heading: p.heading ?? null, status: NAV[p.nav_status] || null, destination: cleanText(p.destination) || null, eta: p.eta || null, draught: p.draught || null, length: p.length || null, near: p.near || null };
  });
  return { ships, truncated: Boolean(json.truncated), credits };
}
export function shipFields(s, credits = [], now = Date.now()) {
  const age = s.time ? (now - Date.parse(s.time)) / 1000 : null; const beacon = s.kind === 'sar' && s.status === 'Distress beacon';
  return {
    kind: 'vessel', key: s.mmsi, title: [s.name || `Ship ${s.mmsi}`, beacon ? 'distress beacon' : s.type].filter(Boolean).join(' · '), url: 'https://openwaters.io/ais/', time: s.time, timeKind: 'observed',
    summary: s.lat == null ? 'No position known.' : `Position from ${ageText(age) || 'an unknown time'}.`, lat: s.lat, lon: s.lon, approx: age > 6 * 3600 ? `Last known position, ${ageText(age)}` : null, severity: beacon ? 'warning' : null,
    facts: [['Position age', s.lat == null ? 'No position received' : ageText(age)], ['Speed', s.speed != null ? `${s.speed} kt` : null], ['Track', s.track != null ? `${Math.round(s.track)}°` : null], ['Heading', s.heading != null ? `${s.heading}°` : null], ['Status', s.status], ['Near', s.near], ['Destination typed by crew', s.destination], ['Arrival typed by crew', s.eta ? `${s.eta} UTC` : null], ['Flag', flagName(s.flag)], ['IMO number', s.imo], ['MMSI', s.mmsi], ['Call sign', s.callsign], ['Length', s.length ? `${s.length} m` : null], ['Draught', s.draught ? `${s.draught} m` : null], ['Data from', credits.join(', ') || 'Open Waters AIS']],
    caution: joinNotes(age > 24 * 3600 && `This position is from ${ageText(age)}. The ship may be anywhere now.`, beacon && 'Beacons are often tests. Check with the coast guard before relying on this.'),
    links: [{ label: 'MarineTraffic', url: `https://www.marinetraffic.com/en/ais/details/ships/mmsi:${s.mmsi}` }, { label: 'VesselFinder', url: `https://www.vesselfinder.com/vessels/details/${s.imo || s.mmsi}` }],
  };
}
/** Free access allows 100 square degrees, so a larger area is trimmed around its centre. Returns Open Waters' order: south, west, north, east. */
export function shipBoxes([w, s, e, n], cap = 99) {
  const width = e >= w ? e - w : e + 360 - w; const area = width * (n - s); let box = [w, s, width, n - s]; let trimmed = false;
  if (area > cap) { const h = Math.min(n - s, Math.sqrt(cap * Math.min(1, (n - s) / width))), wd = Math.min(width, cap / h); box = [w + (width - wd) / 2, s + (n - s - h) / 2, wd, h]; trimmed = true; }
  const f = (x) => Math.round(x * 1000) / 1000; const west = ((box[0] + 540) % 360) - 180, east = west + box[2]; const [south, north] = [box[1], box[1] + box[3]];
  const boxes = east > 180 ? [[south, west, north, 180], [south, -180, north, east - 360]] : [[south, west, north, east]];
  return { boxes: boxes.map((b) => b.map(f).join(',')), trimmed };
}
/** Receivers near an area, so an empty map can be read properly. */
export function stationsNear(json, [w, s, e, n], now = Date.now()) {
  if (!Array.isArray(json)) throw new SourceError('The receiver list was not understood.', 'bad-data');
  return json.filter((x) => { const b = x?.bbox; if (!Array.isArray(b) || b.length !== 4 || !(now - Date.parse(x.last_seen) < 24 * 3600e3)) return false; const lonHit = w <= e ? b[1] <= e && b[3] >= w : b[3] >= w || b[1] <= e; return b[0] <= n && b[2] >= s && lonHit; }).length;
}
const NOT_EVIDENCE = 'No ship shown is not evidence that none are there.';
const OW = 'https://ais.openwaters.io/v1';
async function shipCall(path, ttl, ctx) {
  try { return await ctx.getJSON(OW + path, { ttl, timeout: 20000, headers: contactHeaders(ctx), signal: ctx.signal }); } catch (e) {
    if (e.status === 403 && !ctx.getKey('APP_CONTACT')) throw new SourceError('Open Waters refused the request. It asks callers to give a contact address. Add one in Settings.', 'blocked', 403);
    throw e;
  }
}
async function shipsIn(bbox, ctx) {
  const { boxes, trimmed } = shipBoxes(bbox);
  const r = await shipCall(`/vessels?${boxes.map((b) => `bbox=${b}`).join('&')}&max_age=24h`, 120, ctx); const { ships, truncated, credits } = parseShips(r.json);
  let cover = null;
  if (ships.length < 5) { try { const st = await shipCall('/stations', 3600, ctx); const k = stationsNear(st.json, bbox); cover = k ? `${k} volunteer ${k === 1 ? 'receiver has' : 'receivers have'} reported from around here in the last day.` : 'No volunteer receiver has reported from around here in the last day, so this map cannot see ships here.'; } catch { cover = 'It was not possible to check whether any receiver covers this area.'; } }
  return { items: ships.map((s) => makeItem(openwaters, shipFields(s, credits), r)).sort(byNewest), note: joinNotes(trimmed && 'The area is larger than free access allows, so only its centre is covered. Zoom in for the rest.', truncated && 'Only the newest 500 ships are shown.', cover, 'Moving ships are shown for 30 minutes after their last signal, and stopped ships for 24 hours.', NOT_EVIDENCE) };
}
const SHIP_TOPIC = /\b(?:ships?|shipping|vessels?|tankers?|blockade|navy|naval|coast guard|buques?|petroleros?|bloqueo naval)\b/;
const openwaters = {
  id: 'openwaters', name: 'Ship positions (Open Waters AIS)', group: 'sea',
  about: 'Where a ship last reported itself, by name or MMSI, and which ships are reporting in the map area.',
  caveat: `${NOT_EVIDENCE} Coverage comes from volunteers and is thin, above all near Cuba. Ships can switch tracking off or send false details.`,
  homepage: 'https://openwaters.io/ais/', hosts: ['ais.openwaters.io', 'gateway.api.globalfishingwatch.org'], accepts: ['vessel', 'place', 'topic'], timeout: 60000, when: (q) => q.type === 'vessel' || Boolean(q.place?.bbox && !shipBoxes(q.place.bbox, 150).trimmed && (q.type === 'place' || SHIP_TOPIC.test(fold(q.text)))),
  async search(q, ctx) {
    if (q.type !== 'vessel') { const r = await shipsIn(q.place.bbox, ctx); return { ...r, total: r.items.length, items: r.items.slice(0, 60) }; }
    const ids = q.ids || {}; let ask = null; let via = null; let radio = ids.mmsi ? [ids.mmsi] : null;
    if (ids.mmsi) ask = `mmsi=${encodeURIComponent(ids.mmsi)}`;
    else if (ids.imo) {
      if (!ctx.getKey('GFW_TOKEN')) return { items: [], note: 'This source cannot look up an IMO number. Add a Global Fishing Watch token in Settings and the number will be matched to its radio ID. You can also search by ship name.' };
      const r = await gfwSearch(ids.imo, ctx); radio = [...new Set(parseGfwVessels(r.json).rows.filter((v) => v.imos.includes(ids.imo)).flatMap((v) => v.current ? [v.current] : []))].slice(0, 10);
      if (!radio.length) return { items: [], note: `No radio ID is known for IMO ${ids.imo}, so its position cannot be looked up here.` };
      ask = `mmsi=${radio.join(',')}`; via = `Global Fishing Watch links IMO ${ids.imo} to MMSI ${radio.join(', ')}.`;
    } else {
      const name = cleanText(ids.name || q.text).replace(/["“”]/g, ''); if (name.length < 2) throw new SourceError('Enter at least two letters of the ship’s name.', 'bad-input');
      ask = `q=${encodeURIComponent(name)}`;
    }
    const r = await shipCall(`/vessels?${ask}&max_age=all`, 120, ctx); const parsed = parseShips(r.json); const { credits } = parsed; const ships = radio ? parsed.ships.filter((s) => radio.includes(s.mmsi)) : parsed.ships; const byName = !ids.mmsi && !ids.imo; const want = fold(ids.name || q.text).replace(/[^a-z0-9]/g, '');
    const items = ships.map((s) => { const f = shipFields(s, credits); const same = fold(s.name).replace(/[^a-z0-9]/g, '') === want; return makeItem(openwaters, byName ? { ...f, score: same ? 1 : 0.6, caution: joinNotes('Several ships can share a name. Compare the IMO number and flag.', f.caution) } : f, r); }).sort((a, b) => (b.score || 0) - (a.score || 0) || byNewest(a, b));
    return { items, note: joinNotes(via, byName && items.length >= 50 && 'Showing the first 50 names that start this way.', items.length ? null : `Not heard by this network. ${NOT_EVIDENCE}`) };
  },
  layerTitle: 'Ships reporting now', async layer(bbox, ctx) { return shipsIn(bbox, ctx); },
  panelTitle: 'Ships reporting in this area', panelTtl: 300,
  async panel(desk, ctx) { if (!desk?.bbox) return { items: [], note: 'This desk has no map area. Pick a desk with one to see ships here.' }; if (shipBoxes(desk.bbox, 400).trimmed) return { items: [], note: 'This desk’s area is too large for free ship tracking. Open the map, turn on ships and zoom in.' }; const r = await shipsIn(desk.bbox, ctx); return { ...r, total: r.items.length, items: r.items.slice(0, 80) }; },
};

// ---------- Global Fishing Watch ----------
const GFW = 'https://gateway.api.globalfishingwatch.org/v3';
const gfwAuth = (ctx) => ({ authorization: `Bearer ${ctx.getKey('GFW_TOKEN')}` });
const year = (d) => String(d || '').slice(0, 4) || null;
const years = (x) => [year(x.transmissionDateFrom || x.dateFrom), year(x.transmissionDateTo || x.dateTo)].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(' to ');
const uniq = (a) => [...new Set(a.filter(Boolean))];
export function parseGfwVessels(json) {
  if (!Array.isArray(json?.entries)) throw new SourceError('Global Fishing Watch’s reply has no ship list.', 'bad-data');
  const rows = json.entries.map((e) => {
    const reg = list(e.registryInfo), self = list(e.selfReportedInfo); const all = [...reg, ...self]; const end = (x) => String(x.transmissionDateTo || ''); const latest = [...all].sort((a, b) => end(b).localeCompare(end(a)))[0] || {}; const recent = [...self].sort((a, b) => end(b).localeCompare(end(a)));
    const named = (x) => (x.shipname || x.nShipname ? `${x.shipname || x.nShipname}${years(x) ? ` (${years(x)})` : ''}` : null);
    return {
      name: latest.shipname || latest.nShipname || null, names: uniq(all.map((x) => x.shipname || x.nShipname)), history: uniq([...all].sort((a, b) => end(b).localeCompare(end(a))).map(named)), flags: uniq([...all].sort((a, b) => end(b).localeCompare(end(a))).map((x) => x.flag)),
      imos: uniq(all.map((x) => (x.imo ? String(x.imo) : null))), mmsis: uniq(all.map((x) => (x.ssvid ? String(x.ssvid) : null))), current: recent[0]?.ssvid ? String(recent[0].ssvid) : null, callsigns: uniq(all.map((x) => x.callsign)), ids: recent.map((x) => x.id).filter(Boolean),
      owners: uniq(list(e.registryOwners).map((o) => (o.name ? `${o.name}${o.flag ? `, ${flagName3(o.flag)}` : ''}${years(o) ? ` (${years(o)})` : ''}` : null))),
      types: uniq(list(e.combinedSourcesInfo).flatMap((c) => [...list(c.shiptypes), ...list(c.geartypes)].map((t) => t?.name))).map((t) => String(t).toLowerCase().replace(/_/g, ' ')), length: reg.find((x) => x.lengthM)?.lengthM || null, tonnage: reg.find((x) => x.tonnageGt)?.tonnageGt || null, from: self.map((x) => x.transmissionDateFrom).filter(Boolean).sort()[0] || null, to: self.map((x) => x.transmissionDateTo).filter(Boolean).sort().at(-1) || null,
    };
  });
  return { rows, total: Number.isFinite(json.total) ? json.total : null };
}
/** This source writes flags as three letters, such as CUB. */
export function flagName3(code) { const c = String(code || '').toUpperCase(); if (!c) return null; return COUNTRIES.find((x) => x.iso3 === c || x.iso2 === c)?.name || c; }
const gfwSearch = (text, ctx) => ctx.getJSON(`${GFW}/vessels/search?query=${encodeURIComponent(text)}&datasets[0]=public-global-vessel-identity:latest&includes[0]=OWNERSHIP&limit=20`, { ttl: 86400, headers: gfwAuth(ctx), signal: ctx.signal });
const EVENTS = { gaps: ['Tracking gap', 'gaps'], port_visit: ['Port call', 'port-visits'], encounter: ['Meeting at sea', 'encounters'], loitering: ['Loitering', 'loitering'] };
const hoursText = (h) => (Number.isFinite(h) && h > 0 ? (h < 48 ? `${Math.round(h * 10) / 10} hours` : `${Math.round(h / 24)} days`) : null);
export function parseGfwEvents(json, what) {
  if (!Array.isArray(json?.entries)) throw new SourceError('Global Fishing Watch’s reply has no event list.', 'bad-data');
  return json.entries.filter((e) => e?.start).map((e) => {
    const lasted = hoursText((Date.parse(e.end) - Date.parse(e.start)) / 3600e3); const port = e.port_visit?.intermediateAnchorage || e.port_visit?.startAnchorage || {}; const other = e.encounter?.vessel || {}; const name = e.vessel?.name || (e.vessel?.ssvid ? `MMSI ${e.vessel.ssvid}` : 'Ship');
    const portName = [port.name, flagName3(port.flag)].filter(Boolean).join(', ');
    const sure = what === 'port_visit' ? String(e.port_visit?.confidence || '') : ''; // 4 is surest; 2 means no arrival or departure was seen
    const title = { gaps: `${name} stopped sending its position`, port_visit: `${name} ${sure === '2' ? 'may have called' : 'called'} at ${portName || 'a port'}`, encounter: `${name} met ${other.name || (other.ssvid ? `MMSI ${other.ssvid}` : 'another ship')} at sea`, loitering: `${name} loitered at sea` }[what];
    return {
      kind: 'event', title, key: e.id, url: 'https://globalfishingwatch.org/map/', time: e.start, timeKind: 'occurred', lat: e.position?.lat, lon: e.position?.lon, severity: what === 'port_visit' ? 'info' : 'notice',
      facts: [['Event', EVENTS[what][0]], ['Started', toISO(e.start)?.slice(0, 16).replace('T', ' ').concat(' UTC')], ['Ended', toISO(e.end)?.slice(0, 16).replace('T', ' ').concat(' UTC')], ['Lasted', lasted], ['Port', portName], ['Confidence', { 4: 'High', 3: 'Medium', 2: 'Low: no arrival or departure was seen' }[sure]], ['Other ship', [other.name, other.ssvid && `MMSI ${other.ssvid}`, flagName3(other.flag)].filter(Boolean).join(', ')], ['Flag', flagName3(e.vessel?.flag)], ['MMSI', e.vessel?.ssvid], ['Distance from shore', Number.isFinite(e.distances?.startDistanceFromShoreKm) ? `${Math.round(e.distances.startDistanceFromShoreKm)} km` : null]],
      caution: { gaps: 'A computer model judged this gap to be deliberate. Bad reception can look the same.', encounter: 'Found by computer from two tracks close together. It does not show that anything was transferred.', loitering: 'Found by computer from slow movement. There can be ordinary reasons.', port_visit: 'Worked out from the ship’s track near a known anchorage.' }[what],
    };
  });
}
async function gfwEvents(ids, days, ctx) {
  const day = (t) => new Date(t).toISOString().slice(0, 10); const body = { startDate: day(Date.now() - days * 864e5), endDate: day(Date.now() + 864e5), vessels: ids.slice(0, 10) };
  return settle(Object.entries(EVENTS).map(([what, [label, set]]) => ({ label, what, run: async () => { const r = await ctx.getJSON(`${GFW}/events?limit=50&offset=0&sort=-start`, { method: 'POST', ttl: 3600, headers: { ...gfwAuth(ctx), 'content-type': 'application/json' }, body: JSON.stringify({ datasets: [`public-global-${set}-events:latest`], ...body }), signal: ctx.signal }); return { r, rows: parseGfwEvents(r.json, what), total: r.json.total }; } })));
}
const gfw = {
  id: 'gfw', name: 'Ship identity and history (Global Fishing Watch)', group: 'sea',
  about: 'A ship’s past names, flags and owners, and its port calls, meetings at sea and tracking gaps.',
  caveat: 'Not live: events appear about three days late. Events are found by computer models from tracking signals, which can be missing or false.',
  homepage: 'https://globalfishingwatch.org/', hosts: ['gateway.api.globalfishingwatch.org'], keys: ['GFW_TOKEN'], accepts: ['vessel'], timeout: 60000,
  async search(q, ctx) {
    const ids = q.ids || {}; const exact = ids.imo || ids.mmsi; const text = exact || cleanText(ids.name || q.text).replace(/["“”]/g, ''); if (text.length < 2) throw new SourceError('Enter a ship name, IMO number or MMSI.', 'bad-input');
    const r = await gfwSearch(text, ctx); const { rows, total } = parseGfwVessels(r.json); const want = fold(text).replace(/[^a-z0-9]/g, ''); const plain = (s) => fold(s).replace(/[^a-z0-9]/g, '');
    const hits = (exact ? rows.filter((v) => (ids.imo ? v.imos : v.mmsis).includes(exact)) : rows).map((v) => ({ v, score: exact ? null : v.names.some((n) => plain(n) === want) ? 1 : v.names.some((n) => plain(n).includes(want)) ? 0.7 : 0.4 })).sort((a, b) => (b.score || 0) - (a.score || 0) || String(b.v.to).localeCompare(String(a.v.to))).slice(0, 12);
    const items = hits.map(({ v, score }) => makeItem(gfw, {
      kind: exact ? 'record' : 'match', score, title: [v.name || 'Unnamed ship', flagName3(v.flags[0])].filter(Boolean).join(' · '), key: v.ids[0] || v.mmsis[0] || v.imos[0], url: 'https://globalfishingwatch.org/map/vessel-search', time: v.to, timeKind: 'observed',
      summary: v.history.length > 1 ? `Has used ${v.names.length} ${v.names.length === 1 ? 'name' : 'names'} and ${v.flags.length} ${v.flags.length === 1 ? 'flag' : 'flags'}.` : '', facts: [['IMO number', v.imos.join(', ')], ['MMSI', v.mmsis.join(', ')], ['Names used', v.history.join('; ')], ['Flags used', v.flags.map(flagName3).join(', ')], ['Owners', v.owners.join('; ')], ['Type', v.types.join(', ')], ['Call signs', v.callsigns.join(', ')], ['Length', v.length ? `${v.length} m` : null], ['Tonnage', v.tonnage ? `${v.tonnage} GT` : null], ['Signals seen', [v.from?.slice(0, 10), v.to?.slice(0, 10)].filter(Boolean).join(' to ')]],
      caution: exact ? (v.imos.length > 1 ? 'Records under this ID list more than one IMO number. A radio ID can be reused or faked.' : null) : 'Ships share names. Compare the IMO number, flag and dates before treating this as the same ship.',
    }, r));
    // Events only when the question points to one ship; otherwise they would mix several.
    const sure = exact ? hits : hits.filter((h) => h.score === 1); const one = exact || sure.length === 1 ? sure.flatMap((h) => h.v.ids) : []; const days = Math.max(365, Math.ceil((q.spanHours || 0) / 24)); let note = null;
    if (one.length) {
      try { const { ok, failed } = await gfwEvents(one, days, ctx); const found = ok.flatMap((o) => o.value.rows.map((f) => makeItem(gfw, f, o.value.r))).sort(byNewest); items.push(...found); note = joinNotes(found.length ? `Events go back ${Math.round(days / 30.4)} months.` : `No port calls, meetings or gaps found in the last ${Math.round(days / 30.4)} months.`, ok.some((o) => o.value.total > 50) && 'Only the newest 50 of each kind are shown.', failed.length && `Not loaded: ${failed.map((f) => f.label.toLowerCase()).join(', ')}.`); } catch (e) { if (e.kind === 'cancelled') throw e; note = `The ship was found but its events did not load: ${e.message}`; }
    } else if (sure.length > 1) note = `${sure.length} ships have used this name. Search by IMO number or MMSI to see one ship’s port calls and gaps.`;
    return { items, total: total ?? null, note: joinNotes(note, items.length ? 'Powered by Global Fishing Watch (globalfishingwatch.org), non-commercial use.' : 'Not found here. Naval ships and small boats are often missing.') };
  },
};

// ---------- NGA warnings ----------
const MON = { JAN: 0, FEB: 1, MAR: 2, APR: 3, MAY: 4, JUN: 5, JUL: 6, AUG: 7, SEP: 8, OCT: 9, NOV: 10, DEC: 11 };
export function parseDTG(s) { const m = String(s || '').match(/(\d{2})(\d{2})(\d{2})Z\s+([A-Z]{3})\s+(\d{2})\b/); if (!m || !(m[4] in MON)) return null; const d = new Date(Date.UTC(2000 + Number(m[5]), MON[m[4]], Number(m[1]), Number(m[2]), Number(m[3]))); return isNaN(d) || d.getUTCDate() !== Number(m[1]) ? null : d.toISOString(); }
export function parseSeaPoints(text) {
  const out = [];
  for (const m of text.matchAll(/(\d{1,2})-(\d{2}(?:\.\d+)?)(?:-(\d{2}(?:\.\d+)?))?\s?([NS])\s+(\d{1,3})-(\d{2}(?:\.\d+)?)(?:-(\d{2}(?:\.\d+)?))?\s?([EW])/g)) { const lat = (Number(m[1]) + Number(m[2]) / 60 + Number(m[3] || 0) / 3600) * (m[4] === 'S' ? -1 : 1), lon = (Number(m[5]) + Number(m[6]) / 60 + Number(m[7] || 0) / 3600) * (m[8] === 'W' ? -1 : 1); if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) out.push([Math.round(lat * 1e4) / 1e4, Math.round(lon * 1e4) / 1e4]); }
  return out;
}
const SEA_KIND = [[/ATTACK|SECURITY INCIDENT|BOARDED|PIRA(?:CY|TE)|HIJACK|DRONE|SEIZ/, 'Security incident', 'warning'], [/ROCKET|MISSILE|SPACE DEBRIS|LAUNCH(?:ING)? OPER|REENTRY|RE-ENTRY/, 'Rocket or missile activity', 'warning'], [/\bMINES?\b|MINEFIELD|ORDNANCE/, 'Mines or explosives', 'warning'], [/GUNNERY|LIVE FIR|FIRING|NAVAL EXERCISE|MILITARY EXERCISE|MILITARY OPER|NAVAL OPER|HAZARDOUS OPER/, 'Military exercise or dangerous operations', 'notice'], [/DISTRESS|OVERDUE|MISSING|SEARCH AND RESCUE|ADRIFT|SINKING|ON FIRE/, 'Distress, drifting or missing', 'notice'], [/CABLE/, 'Cable work', 'info'], [/DRILLING|RIG\b|SURVEY|PIPELINE/, 'Survey or drilling', 'info'], [/WRECK|DERELICT|SHOAL/, 'Wreck or obstacle', 'info'], [/ICEBERG|SEA ICE/, 'Ice', 'info'], [/UNLIT|LIGHT|BUOY|DGPS|DSC|NAVTEX|BROADCAST|STATION/, 'Navigation aid or radio change', 'info']];
/** Daily memo: a line with day and time, then the warning's number, then its text until the next one. */
export function parseMemo(text) {
  const s = String(text || '').replace(/\r/g, ''); const stamp = s.match(/IN FORCE AS OF\s+(\d{6}Z\s+[A-Z]{3}\s+\d{2})/);
  if (!stamp) throw new SourceError('The warnings file was not understood. The site may be under maintenance.', 'bad-data');
  const warnings = []; let time = null; let cur = null; const done = () => { if (cur) { cur.text = cur.lines.join('\n').trim(); delete cur.lines; if (cur.text) warnings.push(cur); } cur = null; };
  for (const line of s.split('\n')) {
    if (/^\s*\d{6}Z\s+[A-Z]{3}\s+\d{2}\s*$/.test(line)) { done(); time = parseDTG(line); continue; }
    if (/^\s*(?:MSGID|RMKS)\//.test(line)) { if (cur) time = null; done(); continue; }
    const id = line.match(/^\s*(NAVAREA\s+[IVX]+|HYDROLANT|HYDROPAC|HYDROARC)\s+(\d+\/\d+)\s*(?:\(([^)]*)\))?\.?\s*$/);
    if (id) { done(); cur = { series: id[1].replace(/\s+/g, ' '), number: id[2], id: `${id[1].replace(/\s+/g, ' ')} ${id[2]}`, charts: id[3] || null, time, lines: [] }; time = null; continue; }
    if (cur) cur.lines.push(line.trim());
  }
  done();
  for (const w of warnings) {
    const lines = w.text.split('\n'); const area = []; for (const l of lines) { if (/^[A-Z][A-Z ,'()-]+\.$/.test(l) && !SEA_KIND.some(([re]) => re.test(l)) && area.length < 3) area.push(l.slice(0, -1)); else break; }
    w.area = area.map((a) => a.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/\b(Of|And|The)\b/g, (x) => x.toLowerCase())); w.points = parseSeaPoints(w.text);
    w.ends = parseDTG((w.text.match(/CANCEL THIS MSG\s+(\d{6}Z\s+[A-Z]{3}\s+\d{2})/) || [])[1]); const k = SEA_KIND.find(([re]) => re.test(w.text)); w.kind = k ? k[1] : 'Sea warning'; w.severity = k ? k[2] : 'info';
  }
  return { asOf: parseDTG(stamp[1]), warnings };
}
const MEMOS = { IV: ['Caribbean and western Atlantic', [[-98, 7, -35, 67]]], XII: ['Eastern Pacific', [[-180, -4, -98, 67], [-98, -4, -77, 16]]], LAN: ['Rest of the Atlantic and Mediterranean', [[-70, -90, 45, 90]]], PAC: ['Rest of the Pacific and Indian Ocean', [[30, -90, -70, 5], [30, 5, 180, 67]]] };
const touches = ([w, s, e, n], [a, b, c, d]) => { const parts = (x, y) => (x <= y ? [[x, y]] : [[x, 180], [-180, y]]); return s <= d && n >= b && parts(w, e).some(([x1, y1]) => parts(a, c).some(([x2, y2]) => x1 <= y2 && y1 >= x2)); };
async function memos(bbox, ctx) {
  const names = Object.keys(MEMOS).filter((k) => !bbox || MEMOS[k][1].some((b) => touches(bbox, b))); const use = names.length ? names : Object.keys(MEMOS);
  const { ok, failed } = await settle(use.map((k) => ({ label: MEMOS[k][0], run: async () => { const r = await ctx.getText(`https://msi.nga.mil/apology_objects/DailyMem${k}.txt`, { ttl: 3600, persist: true, timeout: 20000, signal: ctx.signal }); return { r, ...parseMemo(r.text) }; } })));
  const old = ok.filter((o) => o.value.asOf && Date.now() - Date.parse(o.value.asOf) > 36 * 3600e3);
  const rows = ok.flatMap(({ value: v }) => v.warnings.filter((w) => !(w.ends && Date.parse(w.ends) < Date.now())).map((w) => {
    const lats = w.points.map((p) => p[0]), lons = w.points.map((p) => p[1]); const wide = lons.length && Math.max(...lons) - Math.min(...lons) > 180; const mid = (a) => (Math.min(...a) + Math.max(...a)) / 2; const point = !w.points.length ? null : wide ? w.points[0] : [mid(lats), mid(lons)];
    return { w, item: makeItem(nga, { kind: 'alert', title: `${w.kind}: ${w.area.join(', ') || w.id}`, summary: w.text.replace(/\n/g, ' '), key: w.id, series: `nga:${w.id}`, url: 'https://msi.nga.mil/NavWarnings', time: w.time, timeKind: 'issued', outletName: 'US National Geospatial-Intelligence Agency', severity: w.severity, lat: point?.[0], lon: point?.[1], approx: w.points.length > 1 ? 'Middle of the positions listed' : null, facts: [['Warning number', w.id], ['Ends', w.ends ? w.ends.slice(0, 16).replace('T', ' ').concat(' UTC') : null], ['Positions listed', w.points.length || null], ['List dated', v.asOf ? v.asOf.slice(0, 16).replace('T', ' ').concat(' UTC') : null]], caution: 'Read the full wording for the exact area and times.' }, v.r) };
  }));
  const broken = (items) => complete(items, failed.length && `Not loaded: ${failed.map((f) => f.label).join(', ')}.`, failed[0]?.error);
  return { rows, broken, note: joinNotes(failed.length && `Not loaded: ${failed.map((f) => f.label).join(', ')}.`, old.length && `The list for ${old.map((o) => o.label).join(' and ')} is dated ${old[0].value.asOf.slice(0, 10)}, so newer warnings may be missing.`) };
}
const inArea = (x, box) => x.w.points.some(([lat, lon]) => inBbox(lat, lon, box));
const SEA_WORDS = /\b(?:ships?|vessels?|naval|navy|sea|maritime|missiles?|rockets?|launch|exercises?|tankers?|cables?|straits?|gulf|mines?|coast guard|buques?|marina|misil|petrolero)\b/i;
const nga = {
  id: 'nga-warnings', name: 'Navigation warnings (NGA)', group: 'sea',
  about: 'Official warnings to ships about missile tests, naval exercises, attacks, wrecks and cable work.',
  caveat: 'Published once a day, so a new warning can be missing for up to a day. The short label is worked out from the wording.',
  homepage: 'https://msi.nga.mil/NavWarnings', hosts: ['msi.nga.mil'], accepts: ['place', 'topic'], timeout: 50000, when: (q) => (q.type === 'place' ? Boolean(q.place?.bbox) : SEA_WORDS.test(fold(q.text))),
  async search(q, ctx) {
    const box = q.place?.bbox || null; const d = await memos(box, ctx); const words = newsWordings(q);
    const items = d.rows.filter((x) => (box && inArea(x, box)) || (words.length && feedMatch(`${x.w.text} ${x.w.kind}`, words))).map((x) => x.item).sort(byNewest);
    d.broken(items);
    return { items: dedupe(items), note: joinNotes(d.note, `${d.rows.length} ${d.rows.length === 1 ? 'warning' : 'warnings'} in force checked.`) };
  },
  panelTitle: 'Warnings at sea', panelTtl: 3600,
  async panel(desk, ctx) {
    const d = await memos(desk?.bbox || null, ctx); const rank = { warning: 0, notice: 1, info: 2 }; const sort = (a, b) => rank[a.severity] - rank[b.severity] || byNewest(a, b);
    if (desk?.bbox) { const items = d.rows.filter((x) => inArea(x, desk.bbox)).map((x) => x.item).sort(sort); d.broken(items); return { items, note: joinNotes(d.note, `Warnings in force in this area: ${items.length} of ${d.rows.length}.`) }; }
    const items = d.rows.map((x) => x.item).filter((i) => i.severity !== 'info').sort(sort).slice(0, 40); d.broken(items); return { items, note: joinNotes(d.note, `Showing security, military and rescue warnings, out of ${d.rows.length} in force.`) };
  },
  layerTitle: 'Warnings at sea', async layer(bbox, ctx) { const d = await memos(bbox, ctx); const seen = d.broken(d.rows.filter((x) => inArea(x, bbox) && x.item.lat != null).map((x) => x.item)); return { items: seen, note: joinNotes(d.note, 'Points mark the middle of each area.') }; },
};

export default [openwaters, gfw, nga];
