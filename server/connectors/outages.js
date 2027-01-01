// Internet, power and cloud outages, and signs of censorship.
import { defineKey } from '../config.js';
import { HOST_PACING, SourceError, complete } from '../fetcher.js';
import { parseFeed } from '../feeds.js';
import { makeItem } from '../item.js';
import { countryByCode } from '../places.js';
import { cleanText, fold, toISO } from '../util.js';
import { aboutPlace, badData, countryWords, hits, locate, namedSpot, notCovered, num, saysAny, shortDate, windowFor } from './geo.js';
import { US_AREAS, usDeskScope, usScope } from './hazards.js';

HOST_PACING['api.cloudflare.com'] = 500;
HOST_PACING['public.api.bsky.app'] = 200;
defineKey('CLOUDFLARE_RADAR_TOKEN', { label: 'Cloudflare Radar', signup: 'https://dash.cloudflare.com/profile/api-tokens', gives: 'Confirmed internet outages with their cause. Create a custom token with only “Account, Radar, Read”.' });

const DAY = 864e5;
const join = (...parts) => parts.filter(Boolean).join(' ');
const stamp = (ms) => `${new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })} ${new Date(ms).toISOString().slice(11, 16)} UTC`;
const lengthText = (sec) => (sec < 5400 ? `${Math.round(sec / 60)} minutes` : sec < 172800 ? `${Math.round(sec / 360) / 10} hours` : `${Math.round(sec / 8640) / 10} days`);
const words = (v) => cleanText(v).replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase());
const OUTAGE = /\b(outage|outages|blackout|blackouts|power|electricity|grid|internet|connectivity|offline|shutdown|telecom|cable|network|censorship|blocked|apagon|apagones|corte|cortes|electricidad|conexion|strike|strikes|airstrike|attack|invasion|coup|protest|protests|unrest|hurricane|earthquake|ataque|protestas|huracan|terremoto)\b/;
const deskSays = (q) => { const t = fold(q.text); return (q.desk?.match || []).some((w) => t.includes(fold(w))); };
const byCountry = (q) => (aboutPlace(q) || hits(q, OUTAGE)) && Boolean(q.place?.country || namedSpot(q.text) || deskSays(q) || q.type === 'place');
async function countryOf(q) {
  const place = await locate(q); const c = place?.country ? countryByCode(place.country) : null;
  if (!c) throw notCovered(place ? 'this source reports by country, and no country is known for this point. Search for the country by name.' : 'no country was recognised in your question, so nothing was checked.');
  return { cc: c.iso2, name: c.name, note: join(place.note, place.level !== 'country' && `These figures are for all of ${c.name}, not one town.`) };
}

// ---------- IODA ----------
const IODA = 'https://api.ioda.inetintel.cc.gatech.edu/v2';
const IODA_FETCH = { ttl: 600, timeout: 80000, retries: 0, maxBytes: 20e6 }; // uncached answers have taken 28 to 67 seconds since 13 Dec 2026
const SIGNALS = {
  'ping-slash24': { name: 'Active probing', unit: 'address blocks answering', why: 'Falls when power or the last link to homes fails. The best of these signals for a power cut.', caution: 'Counts networks that answer, not people online.' },
  bgp: { name: 'Announced routes', unit: 'address blocks announced', why: 'Falls in a shutdown or a cut backbone. Often stays level in a power cut.', caution: 'A steady line here does not mean people are online.' },
  'merit-nt': { name: 'Background traffic', unit: 'sources seen', why: 'Stray traffic reaching a listening station.', caution: 'Very noisy. Use it only alongside the other signals.' },
};
const EMPTY_EVENTS = 'IODA’s own event list misses most power cuts, so an empty list is not evidence that all is well. Read the signal lines.';
function iodaData(json) { if (json?.error) throw new SourceError(`IODA reported an error: ${cleanText(json.error).slice(0, 160)}`, 'error'); if (!Array.isArray(json?.data)) throw badData('IODA'); return json.data; }
export function parseSignals(json) {
  return iodaData(json).flat().filter(Boolean).map((s) => {
    if (!Array.isArray(s.values) || num(s.from) == null || !(num(s.step) > 0)) throw badData('IODA');
    return { source: s.datasource, entity: s.entityName, points: s.values.map((v, i) => [(s.from + i * s.step) * 1000, num(v)]) };
  });
}
export function parseEvents(json) { return iodaData(json).map((e) => { if (num(e.start) == null || !e.datasource) throw badData('IODA'); return { place: e.location_name || e.location, code: String(e.location || '').split('/').pop(), start: e.start * 1000, seconds: num(e.duration), source: e.datasource, score: num(e.score) }; }); }
const median = (list) => { const a = [...list].sort((x, y) => x - y); return a.length ? (a.length % 2 ? a[(a.length - 1) / 2] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2) : null; };
/** Compares the chosen period with the median of the days before it. Gaps are gaps, never zero. */
export function readSignal(points, from) {
  const known = points.filter(([, v]) => v != null); const before = known.filter(([t]) => t < from).map(([, v]) => v), during = known.filter(([t]) => t >= from);
  const usual = before.length >= 12 ? median(before) : null; const last = during.at(-1) || null; const low = during.reduce((a, p) => (!a || p[1] < a[1] ? p : a), null);
  const share = (p) => (p && usual >= 5 ? p[1] / usual : null); // percentages of a handful of blocks mean nothing
  return { usual, last, low, lastShare: share(last), lowShare: share(low), missing: points.filter(([t, v]) => t >= from && v == null && last && t < last[0]).length };
}
/** A small text picture of the line, drawn from zero so that small wobbles stay small. A dot is a missing reading. */
export function spark(points, width = 48) {
  const size = Math.max(1, Math.ceil(points.length / width)); const cells = []; for (let i = 0; i < points.length; i += size) { const v = points.slice(i, i + size).map((p) => p[1]).filter((x) => x != null); cells.push(v.length ? v.reduce((a, b) => a + b, 0) / v.length : null); }
  const top = Math.max(...cells.filter((x) => x != null), 0); return cells.map((v) => (v == null ? '·' : '▁▂▃▄▅▆▇█'[top ? Math.min(7, Math.round((v / top) * 7)) : 0])).join('');
}
const pct = (x) => `${Math.round(x * 100)}%`;
const tidy = (n) => (n >= 100 ? Math.round(n).toLocaleString('en-US') : String(Math.round(n * 10) / 10));
export function signalItem(connector, s, { from, to, place, url }, meta) {
  const def = SIGNALS[s.source]; const r = readSignal(s.points, from); const seen = s.points.filter(([t]) => t >= from);
  const noisy = s.source === 'merit-nt'; const lag = r.last ? to - r.last[0] : null;
  const level = noisy || r.lastShare == null ? null : r.lastShare < 0.5 ? 'critical' : r.lastShare < 0.75 ? 'warning' : r.lastShare < 0.9 || r.lowShare < 0.75 ? 'notice' : 'info';
  const title = !r.last ? `${place}, ${def.name.toLowerCase()}: no readings in this period` : r.lastShare == null ? `${place}, ${def.name.toLowerCase()}: ${tidy(r.last[1])} ${def.unit}` : `${place}, ${def.name.toLowerCase()}: ${pct(r.lastShare)} of usual at the last reading; lowest ${pct(r.lowShare)} on ${stamp(r.low[0])}`;
  return makeItem(connector, {
    kind: 'metric', key: `${s.source}:${place}`, title, summary: def.why, url, time: r.last ? new Date(r.last[0]).toISOString() : null, timeKind: 'observed', severity: level,
    facts: [['Last reading', r.last && `${tidy(r.last[1])} ${def.unit}, ${stamp(r.last[0])}`], ['Usual level', r.usual == null ? 'Not enough earlier readings to say' : `${tidy(r.usual)} (middle value of the 7 days before)`], ['Lowest', r.low && `${tidy(r.low[1])}, ${stamp(r.low[0])}`], ['Line, oldest to newest', r.last ? spark(seen) : null], ['Missing readings', r.missing || null]],
    caution: join(lag > 3 * 36e5 && `Nothing newer than ${stamp(r.last[0])} has been published. A gap is a measuring fault or delay, not proof of an outage.`, def.caution),
  }, meta);
}
function eventItem(connector, e, url, meta) {
  const def = SIGNALS[e.source];
  return makeItem(connector, { kind: 'event', key: `${e.code}:${e.source}:${e.start}`, title: `${e.place}: IODA flagged a drop in ${def ? def.name.toLowerCase() : e.source}, lasting ${e.seconds == null ? 'an unknown time' : lengthText(e.seconds)}`, url, time: new Date(e.start).toISOString(), timeKind: 'occurred', severity: 'notice', facts: [['Started', stamp(e.start)], ['Ended', e.seconds == null ? null : stamp(e.start + e.seconds * 1000)], ['Signal', def?.name || e.source], ['Score', e.score == null ? null : `${Math.round(e.score).toLocaleString('en-US')} (IODA’s own scale, not a percentage)`]] }, meta);
}
async function ioda(connector, ctx, type, code, win) {
  const until = Math.floor(win.to / 6e5) * 600, since = Math.floor(win.from / 6e5) * 600, base = since - 7 * 86400;
  const human = `https://ioda.inetintel.cc.gatech.edu/${type}/${code}?from=${since}&until=${until}`;
  const [sig, ev] = await Promise.allSettled([ctx.getJSON(`${IODA}/signals/raw/${type}/${code}?from=${base}&until=${until}&maxPoints=600`, IODA_FETCH), ctx.getJSON(`${IODA}/outages/events?entityType=${type}&entityCode=${code}&from=${since}&until=${until}&format=codf&limit=100`, IODA_FETCH)]);
  if (sig.status === 'rejected') throw sig.reason;
  const all = parseSignals(sig.value.json).filter((s) => SIGNALS[s.source]); const order = Object.keys(SIGNALS); all.sort((a, b) => order.indexOf(a.source) - order.indexOf(b.source));
  const name = all[0]?.entity || code; const about = { from: since * 1000, to: until * 1000, place: name, url: human };
  let events = [], evNote = ''; try { if (ev.status === 'rejected') throw ev.reason; events = parseEvents(ev.value.json); evNote = events.length ? '' : EMPTY_EVENTS; } catch (e) { evNote = `IODA’s event list did not load (${e.message}).`; }
  complete([...all, ...events], ev.status === 'rejected' && evNote, ev.reason);
  return {
    items: [...all.map((s) => signalItem(connector, s, about, sig.value)), ...events.sort((a, b) => b.start - a.start).map((e) => eventItem(connector, e, human, ev.value))],
    note: join(!all.length && 'IODA has no signals for this in the period.', all.length && !all.some((s) => s.source === 'ping-slash24') && 'The active probing signal, the one that shows power cuts, is missing.', evNote, 'Source: IODA, Georgia Tech.'),
    extra: { chart: { title: `Internet signals, ${name}`, from: new Date(about.from).toISOString(), to: new Date(about.to).toISOString(), series: all.map((s) => ({ id: s.source, name: SIGNALS[s.source].name, unit: SIGNALS[s.source].unit, usual: readSignal(s.points, about.from).usual, points: s.points.map(([t, v]) => [new Date(t).toISOString(), v]) })) } },
  };
}
/** The same signal falling in many countries at the same hour is a fault in the measuring, not many outages. */
export function sharedFault(events) { const n = new Map(); for (const e of events) { const k = `${e.source}|${Math.round(e.start / 36e5)}`; n.set(k, (n.get(k) || new Set()).add(e.code)); } const worst = [...n].sort((a, b) => b[1].size - a[1].size)[0]; return worst && worst[1].size >= 20 ? { source: worst[0].split('|')[0], countries: worst[1].size } : null; }

// ---------- Cloudflare Radar ----------
export function parseRadar(json, field) {
  if (json?.success !== true) throw new SourceError(`Cloudflare refused the request: ${cleanText(json?.errors?.[0]?.message) || 'no reason given'}`, 'error');
  if (!Array.isArray(json.result?.[field])) throw badData('Cloudflare Radar'); return json.result[field];
}
const iso16 = (v) => (v ? `${String(v).replace('T', ' ').slice(0, 16)} UTC` : null);
export function radarOutage(connector, a, meta) {
  const where = (a.locationsDetails || []).map((l) => l?.name).filter(Boolean).join(', ') || (a.locations || []).filter(Boolean).join(', '); const nets = (a.asnsDetails || []).filter(Boolean).map((n) => (n.name ? `${n.name} (AS${n.asn})` : `AS${n.asn}`)).join(', '); const scope = a.outage?.outageType;
  return makeItem(connector, { kind: 'event', key: `outage:${a.id}`, title: cleanText(a.description) || `Internet outage, ${where}`, url: 'https://radar.cloudflare.com/outage-center', time: a.startDate, timeKind: 'occurred', severity: a.endDate ? 'notice' : scope === 'NATIONWIDE' ? 'critical' : 'warning', facts: [['Where', where], ['Networks', nets], ['Cause given', a.outage?.outageCause ? words(a.outage.outageCause) : null], ['Extent', scope ? words(scope) : null], ['Started', iso16(a.startDate)], ['Ended', iso16(a.endDate) || 'No end given, so it may still be going on']], links: a.linkedUrl ? [{ label: 'Cloudflare’s post', url: a.linkedUrl }] : [] }, meta);
}
const ANOMALY = { UNVERIFIED: 'Not checked by a person', TP: 'Marked as real by Cloudflare', VERIFIED: 'Verified by Cloudflare' };
export function radarAnomaly(connector, a, meta) {
  const net = a.asnDetails, where = a.locationDetails?.name || net?.location?.name || ''; const code = (a.locationDetails?.code || net?.location?.code || '').toLowerCase();
  return makeItem(connector, { kind: 'event', key: `anomaly:${a.uuid}`, title: `Unusual drop in traffic: ${net ? `${net.name ? `${net.name} (AS${net.asn})` : `AS${net.asn}`}, ` : ''}${where}`, url: net ? `https://radar.cloudflare.com/as${net.asn}` : `https://radar.cloudflare.com/${code}`, time: a.startDate, timeKind: 'occurred', severity: a.status === 'UNVERIFIED' ? 'info' : a.endDate ? 'notice' : 'warning', facts: [['Status', ANOMALY[a.status] || a.status], ['Started', iso16(a.startDate)], ['Ended', iso16(a.endDate) || 'No end given']], caution: a.status === 'UNVERIFIED' ? 'Found by a computer and not checked. Many turn out to be nothing.' : null }, meta);
}
async function radar(connector, ctx, filter, win) {
  const opts = { ttl: 600, headers: { authorization: `Bearer ${ctx.getKey('CLOUDFLARE_RADAR_TOKEN')}` } };
  const period = (min) => (win?.named ? { dateStart: new Date(win.from).toISOString().slice(0, 19) + 'Z', dateEnd: new Date(Math.floor(win.to / 6e5) * 6e5).toISOString().slice(0, 19) + 'Z' } : { dateRange: `${Math.min(364, Math.max(min, win ? Math.ceil((win.to - win.from) / DAY) : min))}d` });
  const url = (path, min) => `https://api.cloudflare.com/client/v4/radar/${path}?${new URLSearchParams({ ...period(min), ...filter, limit: '100', format: 'json' })}`;
  const [a, b] = await Promise.allSettled([ctx.getJSON(url('annotations/outages', 28), opts).then((r) => parseRadar(r.json, 'annotations').map((x) => radarOutage(connector, x, r))), Object.keys(filter).length ? ctx.getJSON(url('traffic_anomalies', 7), opts).then((r) => parseRadar(r.json, 'trafficAnomalies').filter((x) => !filter.location || [x.locationDetails?.code, x.asnDetails?.location?.code].includes(filter.location)).map((x) => radarAnomaly(connector, x, r))) : Promise.resolve([])]);
  if (a.status === 'rejected' && b.status === 'rejected') throw a.reason;
  if (a.status === 'rejected' && !Object.keys(filter).length) throw a.reason;
  complete([...(a.value || []), ...(b.value || [])], [a.status === 'rejected' && `The list of confirmed outages did not load (${a.reason.message}).`, b.status === 'rejected' && `The list of unusual drops did not load (${b.reason.message}).`], a.reason || b.reason);
  return { items: [...(a.value || []), ...(b.value || [])].sort((x, y) => String(y.time).localeCompare(String(x.time))), note: join(a.status === 'rejected' && `The list of confirmed outages did not load (${a.reason.message}).`, b.status === 'rejected' && `The list of unusual drops did not load (${b.reason.message}).`, win?.named ? win.note : 'Confirmed outages cover at least the last 28 days, unusual drops at least 7.', 'Staff write the outage list by hand, so it lags and is not complete. Source: Cloudflare Radar (CC BY-NC 4.0).') };
}

// ---------- NetBlocks on Bluesky ----------
export function parseNetBlocks(json) { if (!Array.isArray(json?.feed)) throw badData('Bluesky'); return json.feed.filter((f) => f?.post?.record && !f.reason).map(({ post }) => ({ text: cleanText(post.record.text), time: post.record.createdAt, id: String(post.uri || '').split('/').pop() })).filter((p) => p.text && p.id); }
export function netblocksItem(connector, p, meta) { const short = p.text.length > 220 ? `${p.text.slice(0, 219).trimEnd()}…` : p.text; return makeItem(connector, { kind: 'social', key: p.id, title: short, url: `https://bsky.app/profile/netblocks.org/post/${p.id}`, outletUrl: 'https://netblocks.org', outletName: 'NetBlocks', author: 'NetBlocks', time: p.time, timeKind: 'posted', lang: 'en' }, meta); }
const fetchNetBlocks = async (ctx) => { const r = await ctx.getJSON('https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed?actor=netblocks.org&filter=posts_and_author_threads&limit=100', { ttl: 300 }); return { r, posts: parseNetBlocks(r.json) }; };
const backTo = (posts) => { const t = posts.map((p) => p.time).filter(Boolean).sort()[0]; return t ? `, back to ${shortDate(Date.parse(t))}` : ''; };

// ---------- OONI ----------
const TESTS = { web_connectivity: 'Websites', whatsapp: 'WhatsApp', telegram: 'Telegram', signal: 'Signal', facebook_messenger: 'Facebook Messenger', tor: 'Tor', psiphon: 'Psiphon' };
export function parseOONI(json) {
  if (json?.error || json?.detail) throw new SourceError(`OONI reported an error: ${cleanText(typeof json.error === 'string' ? json.error : JSON.stringify(json.detail)).slice(0, 160)}`, 'error');
  if (!Array.isArray(json?.result)) throw badData('OONI');
  const sums = new Map();
  for (const x of json.result) { if (!TESTS[x.test_name]) continue; const s = sums.get(x.test_name) || { test: x.test_name, days: new Set(), total: 0, anomaly: 0, confirmed: 0, failed: 0 }; const n = num(x.measurement_count); if (n == null) throw badData('OONI'); if (n) s.days.add(x.measurement_start_day); s.total += n; s.anomaly += num(x.anomaly_count) || 0; s.confirmed += num(x.confirmed_count) || 0; s.failed += num(x.failure_count) || 0; sums.set(x.test_name, s); }
  return [...sums.values()].filter((s) => s.total > 0).map((s) => ({ ...s, days: s.days.size })).sort((a, b) => b.total - a.total);
}
export function ooniItem(connector, s, { cc, name, until }, meta) {
  const few = s.total < 50; const name2 = TESTS[s.test];
  return makeItem(connector, { kind: 'metric', key: `${cc}:${s.test}`, title: `${name2} in ${name}: ${s.confirmed ? `${s.confirmed.toLocaleString('en-US')} confirmed blocks, ` : ''}${s.anomaly.toLocaleString('en-US')} of ${s.total.toLocaleString('en-US')} tests looked unusual`, url: `https://explorer.ooni.org/country/${cc}`, time: until, dateOnly: true, timeKind: 'observed', severity: s.confirmed ? 'notice' : 'info', facts: [['Tests run', s.total], ['Looked unusual', `${s.anomaly} (${pct(s.anomaly / s.total)})`], ['Confirmed blocked', s.confirmed], ['Tests that failed', s.failed], ['Days with tests', s.days]], caution: join('“Unusual” is not proof of blocking: slow or broken connections look the same.', few && `Only ${s.total} tests, too few to conclude anything.`) }, meta);
}
export function parseFindings(json) { if (!Array.isArray(json?.incidents)) throw badData('OONI'); return json.incidents.filter((i) => i.published !== false); }

// ---------- provider status pages ----------
// Each reader returns [{ title, open, start, updated, state, url, text }]. Empty means the provider lists nothing.
const text0 = (v) => cleanText(v).slice(0, 500);
export function readAWS(text) {
  const groups = new Map(); for (const e of parseFeed(text).entries) { const k = e.id.split('#').pop().replace(/_\d+$/, ''); groups.set(k, [...(groups.get(k) || []), e]); }
  return [...groups].map(([k, list]) => { const s = list.sort((a, b) => String(b.publishedAt).localeCompare(String(a.publishedAt))); const [state, ...rest] = s[0].title.split(': '); return { title: `${rest.join(': ') || state} (${k.replace(/-/g, ' ')})`, open: !/^Service is operating normally|\[RESOLVED\]/i.test(s[0].title), start: s.at(-1).publishedAt, updated: s[0].publishedAt, state, url: 'https://health.aws.amazon.com/health/status', text: /[\u3040-\u30ff]/.test(s[0].summary) ? '' : s[0].summary }; });
}
export function readAzure(text) { return parseFeed(text).entries.map((e) => ({ title: e.title, open: !/^(mitigated|resolved)\b/i.test(e.title), start: e.publishedAt, updated: null, state: (e.title.match(/^(\w+) - /) || [])[1] || 'Listed', url: 'https://azure.status.microsoft/en-us/status', text: e.summary })); }
export const readGoogle = (base) => (json) => { if (!Array.isArray(json)) throw badData('Google'); return json.map((i) => ({ title: `${cleanText(i.service_name) ? `${cleanText(i.service_name)}: ` : ''}${text0(i.external_desc).replace(/\*\*[\w ]{3,20}:\*\*\s*|\*+/g, '').slice(0, 220)}`, open: !i.end, start: i.begin, updated: i.modified, state: words(i.status_impact || ''), url: i.uri ? base + i.uri : base, text: text0(i.most_recent_update?.text) })); };
export function readStatuspage(json) { if (!Array.isArray(json?.incidents)) throw badData('The status page'); return json.incidents.map((i) => ({ title: i.name, open: !i.resolved_at && !/^(resolved|postmortem|completed)$/.test(i.status), start: i.started_at || i.created_at, updated: i.updated_at, state: words(i.status), url: i.shortlink, text: text0(i.incident_updates?.[0]?.body) })); }
export function readHistory(text) {
  const list = parseFeed(text).entries.filter((e) => !/^THIS IS A SCHEDULED EVENT/i.test(e.summary)).map((e) => { const state = (e.summary.match(/^[A-Z][a-z]{2}\s+\d+\s*,\s*[\d:]+(?:\s*-\s*[\d:]+)?\s+\w+\s+([A-Z][\w ]{2,20}?)\s+-\s/) || [])[1]; return { title: e.title, open: state ? !/^(Resolved|Completed|Postmortem|Scheduled|In progress|Verifying)$/i.test(state) : null, start: null, updated: e.publishedAt, state: state || '', url: e.link, text: e.summary }; });
  if (list.length && list.every((x) => x.open === null)) throw badData('The status page'); return list.map((x) => ({ ...x, open: Boolean(x.open) }));
}
export function readSlack(json) { if (!Array.isArray(json?.active_incidents)) throw badData('Slack'); return json.active_incidents.map((i) => ({ title: i.title, open: i.status !== 'resolved', start: i.date_created, updated: i.date_updated, state: words(i.status || ''), url: i.url, text: text0(i.notes?.at?.(-1)?.body) })); }
export function readMicrosoft(json) { if (typeof json?.Status !== 'string') throw badData('Microsoft'); if (json.Status === 'Available') return []; const t = cleanText(json.Message); return [{ title: cleanText(json.Title) || (t.match(/User impact:\s*(.*?)(?=\s+(?:More info|Current status|Scope of impact):|$)/i) || [])[1]?.slice(0, 220) || t.slice(0, 160), open: true, start: null, updated: json.LastUpdatedTime, state: json.Status, url: 'https://status.cloud.microsoft/', text: t }]; }
export function readApple(text) {
  let json; try { json = JSON.parse(String(text).trim().replace(/^[\w.$]+\(([\s\S]*)\)\s*;?$/, '$1')); } catch { throw badData('Apple'); } if (!Array.isArray(json?.services)) throw badData('Apple');
  const seen = new Map(); for (const s of json.services) for (const e of s.events || []) { const k = e.messageId || `${s.serviceName}${e.epochStartDate}`; if (seen.has(k)) seen.get(k).names.add(s.serviceName); else seen.set(k, { e, names: new Set([s.serviceName, ...(e.affectedServices || [])]) }); }
  return [...seen.values()].map(({ e, names }) => ({ title: `${e.statusType || 'Issue'}: ${[...names].slice(0, 6).join(', ')}${names.size > 6 ? ` and ${names.size - 6} more` : ''}`, open: !/^(resolved|completed|upcoming)$/i.test(e.eventStatus || ''), start: toISO(e.epochStartDate), updated: toISO(e.epochEndDate || e.epochStartDate), state: words(e.eventStatus || ''), url: 'https://www.apple.com/support/systemstatus/', text: text0(e.message) }));
}
const J = 'json', T = 'text';
export const PROVIDERS = [
  { name: 'Amazon Web Services', words: /\b(aws|amazon)\b/, url: 'https://status.aws.amazon.com/rss/all.rss', as: T, read: readAWS },
  { name: 'Microsoft Azure', words: /\b(azure|microsoft)\b/, url: 'https://azure.status.microsoft/en-us/status/feed/', as: T, read: readAzure },
  { name: 'Microsoft 365', words: /\b(microsoft|office|outlook|teams|exchange|onedrive|365)\b/, url: 'https://status.cloud.microsoft/api/posts/mac', as: J, read: readMicrosoft, limit: 'Microsoft’s public page is mainly for when its admin centre is unreachable, so silence there does not show that Teams or Outlook are working.' },
  { name: 'Google Cloud', words: /\b(google|gcp)\b/, url: 'https://status.cloud.google.com/incidents.json', as: J, read: readGoogle('https://status.cloud.google.com/') },
  { name: 'Google Workspace', words: /\b(google|gmail|workspace|meet|drive)\b/, url: 'https://www.google.com/appsstatus/dashboard/incidents.json', as: J, read: readGoogle('https://www.google.com/appsstatus/dashboard/') },
  { name: 'Cloudflare', words: /\bcloudflare\b/, url: 'https://www.cloudflarestatus.com/api/v2/incidents/unresolved.json', as: J, read: readStatuspage },
  { name: 'Linode', words: /\blinode\b/, url: 'https://status.linode.com/api/v2/incidents/unresolved.json', as: J, read: readStatuspage },
  { name: 'Akamai', words: /\bakamai\b/, url: 'https://www.akamaistatus.com/history.rss', as: T, read: readHistory },
  { name: 'GitHub', words: /\bgithub\b/, url: 'https://www.githubstatus.com/history.rss', as: T, read: readHistory },
  { name: 'Slack', words: /\bslack\b/, url: 'https://slack-status.com/api/v2.0.0/current', as: J, read: readSlack },
  { name: 'Zoom', words: /\bzoom\b/, url: 'https://www.zoomstatus.com/history.rss', as: T, read: readHistory },
  { name: 'Apple', words: /\b(apple|icloud|imessage)\b/, url: 'https://www.apple.com/support/systemstatus/data/system_status_en_US.js', as: T, read: readApple },
];
const DOWN = /\b(outage|outages|down|offline|disruption|degraded|not working|unavailable|caido|caida|fallo)\b/;
export function statusItem(connector, provider, x, meta, now = Date.now()) {
  const notice = /advisory|vulnerabilit|CVE-\d/i.test(x.title); const quiet = x.open && x.updated && now - Date.parse(x.updated) > 14 * DAY;
  return makeItem(connector, { kind: 'event', key: `${provider}:${x.title}:${x.start || ''}`, title: `${provider}: ${x.title}`, summary: x.text, url: x.url, time: x.updated || x.start, timeKind: x.updated ? 'updated' : 'occurred', severity: x.open && !quiet && !notice ? 'warning' : 'info', facts: [['Provider says', x.open ? x.state || 'Open' : `${x.state || 'Resolved'}`], ['Started', x.start ? iso16(toISO(x.start)) : null]], caution: quiet ? `The provider has not updated or closed this since ${shortDate(Date.parse(x.updated))}.` : null }, meta);
}
async function providers(connector, ctx, list, keep) {
  const got = await Promise.allSettled(list.map(async (p) => { const r = p.as === J ? await ctx.getJSON(p.url, { ttl: 180, maxBytes: 20e6 }) : await ctx.getText(p.url, { ttl: 180, maxBytes: 20e6 }); return p.read(p.as === J ? r.json : r.text).filter(keep).map((x) => statusItem(connector, p.name, x, r)); }));
  const bad = list.filter((p, i) => got[i].status === 'rejected'); if (bad.length === list.length) throw got[0].reason;
  const items = got.flatMap((g) => g.value || []).sort((a, b) => (a.severity === 'warning' ? 0 : 1) - (b.severity === 'warning' ? 0 : 1) || String(b.time).localeCompare(String(a.time)));
  complete(items, bad.length && `Could not read ${bad.map((p) => p.name).join(', ')}, so their status is unknown.`, got.find((g) => g.reason)?.reason);
  return { items, note: join(list.some((p) => p.limit) && list.find((p) => p.limit).limit, bad.length && `Could not read ${bad.map((p) => p.name).join(', ')}, so their status is unknown.`, `Checked ${list.length - bad.length} of ${list.length} status pages.`, 'Companies report their own problems, often late.') };
}

// ---------- MassOutage ----------
export function parseMassOutage(json, now = Date.now()) {
  const live = json?.meta?.live, d = json?.data; if (!Array.isArray(d?.states) || !d.national) throw badData('MassOutage');
  if (live?.status !== 'ok') throw new SourceError(`MassOutage says its live data is not working (${cleanText(live?.status) || 'no status given'}).`, 'error');
  const states = d.states.filter((s) => /^[A-Z]{2}$/.test(s?.abbr || '') && Number.isInteger(s.customers_out) && s.customers_out >= 0).sort((a, b) => b.customers_out - a.customers_out); if (d.states.length && !states.length) throw badData('MassOutage');
  return { states, updated: d.national.updated_at, asOf: d.national.as_of, partial: Boolean(d.national.stale) || d.national.stale_out > 0, late: now - Date.parse(d.national.updated_at) > 2 * 36e5 };
}
async function massOutage(connector, ctx, scope) {
  const r = await ctx.getJSON('https://massoutage.com/api/v1/live/summary', { ttl: 300 }); const m = parseMassOutage(r.json); const ask = scope.national ? null : scope.states.map((s) => s.code);
  const rows = (ask ? m.states.filter((s) => ask.includes(s.abbr)) : m.states.filter((s) => s.customers_out >= 1000).slice(0, 15)); const missing = ask ? scope.states.filter((s) => !m.states.some((x) => x.abbr === s.code)).map((s) => s.name) : [];
  const STATE = Object.fromEntries(US_AREAS.map((a) => [a.code, a.name]));
  return { items: rows.map((s) => makeItem(connector, { kind: 'metric', key: s.abbr, series: `massoutage:${s.abbr}`, title: `${STATE[s.abbr] || s.abbr}: ${s.customers_out.toLocaleString('en-US')} customers without power`, url: 'https://massoutage.com/', time: m.updated, timeKind: 'updated', severity: s.customers_out >= 100000 ? 'warning' : s.customers_out >= 10000 ? 'notice' : 'info', facts: [['Oldest figure included', iso16(m.asOf)], ['Counts', 'Customer accounts (homes and businesses), not people']] }, r)), note: join(missing.length && `No figures for ${missing.join(', ')}.`, !ask && 'States with 1,000 or more customers out.', m.partial && 'Some power companies’ figures are late, so totals are incomplete.', m.late && 'These figures are more than two hours old.', 'United States only, from the power companies that publish outage maps. Not an official count. Source: MassOutage (massoutage.com), CC BY 4.0.') };
}

export default [
  {
    id: 'ioda', name: 'IODA internet signals', group: 'outage', homepage: 'https://ioda.inetintel.cc.gatech.edu/', hosts: ['api.ioda.inetintel.cc.gatech.edu'], timeout: 86000,
    about: 'Did a country or network drop off the internet, when, and by how much?', caveat: 'Judge by the signal lines. Its event list misses most power cuts. Answers can take a minute.',
    accepts: ['place', 'topic', 'asn'], when: (q) => q.type === 'asn' || byCountry(q),
    async search(q, ctx) {
      const win = windowFor(q, { maxDays: 23 }); if (q.type === 'asn') { const out = await ioda(this, ctx, 'asn', q.ids.asn, win); return { ...out, note: join(win.note, out.note) }; }
      const c = await countryOf(q); const out = await ioda(this, ctx, 'country', c.cc, win); return { ...out, note: join(c.note, win.note, out.note) };
    },
    async panel(desk, ctx) {
      const now = Date.now(); if (desk.countries?.length) {
        const list = desk.countries.slice(0, 2); const got = await Promise.allSettled(list.map((cc) => ioda(this, ctx, 'country', cc, { from: now - 3 * DAY, to: now }))); const bad = list.filter((_, i) => got[i].status === 'rejected'); if (bad.length === list.length) throw got[0].reason;
        const good = got.filter((g) => g.value).map((g) => g.value); complete(good.flatMap((g) => g.items), bad.length && `${bad.join(', ')} did not load.`, got.find((g) => g.reason)?.reason);
        return { items: good.flatMap((g) => g.items), note: join(bad.length && `${bad.join(', ')} did not load.`, 'Last 3 days.', good[0].note), extra: good[0].extra };
      }
      const until = Math.floor(now / 6e5) * 600; const r = await ctx.getJSON(`${IODA}/outages/events?entityType=country&from=${until - 86400}&until=${until}&format=codf&limit=500`, IODA_FETCH); const all = parseEvents(r.json).filter((e) => e.source === 'bgp' || e.source === 'ping-slash24'); const fault = sharedFault(all);
      const items = all.sort((a, b) => (b.seconds || 0) - (a.seconds || 0)).slice(0, 40).map((e) => eventItem(this, e, `https://ioda.inetintel.cc.gatech.edu/country/${e.code}?from=${until - 86400}&until=${until}`, r));
      return { items, note: join('Drops flagged in the last 24 hours, longest first.', fault && `The same signal fell in ${fault.countries} countries in the same hour. That usually means a measuring fault, not many outages.`, 'This list misses most power cuts.', 'Source: IODA, Georgia Tech.') };
    },
    panelTitle: 'Internet connectivity', panelTtl: 900,
  },
  {
    id: 'radar', name: 'Cloudflare Radar', group: 'outage', homepage: 'https://radar.cloudflare.com/outage-center', hosts: ['api.cloudflare.com'], keys: ['CLOUDFLARE_RADAR_TOKEN'],
    about: 'Has Cloudflare confirmed an internet outage here, and what caused it?', caveat: 'Written by staff, so it lags and is not complete.',
    accepts: ['place', 'topic', 'asn'], when: (q) => q.type === 'asn' || byCountry(q),
    async search(q, ctx) { const win = windowFor(q, { maxDays: 364 }); if (q.type === 'asn') return radar(this, ctx, { asn: q.ids.asn }, win); const c = await countryOf(q); const out = await radar(this, ctx, { location: c.cc }, win); return { ...out, note: join(c.note, out.note) }; },
    async panel(desk, ctx) { const cc = desk.countries?.[0]; return radar(this, ctx, cc ? { location: cc } : {}, null); },
    panelTitle: 'Confirmed internet outages', panelTtl: 900,
  },
  {
    id: 'netblocks', name: 'NetBlocks', group: 'outage', homepage: 'https://bsky.app/profile/netblocks.org', hosts: ['public.api.bsky.app'],
    about: 'What has the best-known internet outage monitor posted?', caveat: 'Short posts by one group. Look for a second source.',
    accepts: ['place', 'topic'], when: (q) => byCountry(q) || hits(q, OUTAGE),
    async search(q, ctx) {
      const { r, posts } = await fetchNetBlocks(ctx); const cc = q.place?.country || (deskSays(q) ? q.desk.countries?.[0] : null); const spot = namedSpot(q.text); const names = [...(cc ? countryWords(cc, q.desk) : []), ...(spot ? [fold(spot)] : []), ...(q.type === 'place' && !cc ? [fold(q.text)] : [])];
      if (!names.length) return { items: posts.slice(0, 10).map((p) => netblocksItem(this, p, r)), note: 'No place was recognised in your question, so these are simply the 10 newest posts.' };
      const found = posts.filter((p) => saysAny(p.text, names)); return { items: found.map((p) => netblocksItem(this, p, r)), note: `${found.length || 'None'} of the last ${posts.length} posts${backTo(posts)} name${found.length === 1 ? 's' : ''} this place.` };
    },
    async panel(desk, ctx) {
      const { r, posts } = await fetchNetBlocks(ctx); const names = (desk.countries || []).flatMap((c) => countryWords(c, desk)); const mine = names.length ? posts.filter((p) => saysAny(p.text, names)) : [];
      return { items: (mine.length ? mine : posts.slice(0, 10)).map((p) => netblocksItem(this, p, r)), note: names.length ? (mine.length ? `Posts about this desk’s countries${backTo(posts)}.` : `None of the last ${posts.length} posts${backTo(posts)} names this desk’s countries. Showing the newest instead.`) : 'Newest posts.' };
    },
    panelTitle: 'NetBlocks reports', panelTtl: 600,
  },
  {
    id: 'ooni', name: 'OONI censorship tests', group: 'outage', homepage: 'https://explorer.ooni.org/', hosts: ['api.ooni.io'],
    about: 'Are websites or apps being blocked in this country?', caveat: 'Volunteers run the tests. Few tests mean no conclusion, above all during a blackout.',
    accepts: ['place', 'topic'], when: (q) => byCountry(q) && (aboutPlace(q) || hits(q, /\b(internet|censorship|blocked|blocking|shutdown|social media|whatsapp|telegram|signal|facebook|protest|protests|protestas|censura|bloqueo|bloqueado)\b/)),
    async search(q, ctx) {
      const c = await countryOf(q); const win = windowFor(q, { maxDays: 90 }); const iso = (ms) => new Date(ms).toISOString().slice(0, 10); const since = iso(Math.min(win.from, win.to - 7 * DAY)), until = iso(win.to + DAY);
      const [a, b] = await Promise.allSettled([ctx.getJSON(`https://api.ooni.io/api/v1/aggregation?${new URLSearchParams({ probe_cc: c.cc, since, until, axis_x: 'measurement_start_day', axis_y: 'test_name' })}`, { ttl: 3600, timeout: 25000 }).then((r) => parseOONI(r.json).map((s) => ooniItem(this, s, { ...c, until: iso(win.to) }, r))), ctx.getJSON('https://api.ooni.io/api/v1/incidents/search?only_mine=false', { ttl: 21600 }).then((r) => parseFindings(r.json).filter((i) => (i.CCs || []).includes(c.cc)).map((i) => makeItem(this, { kind: 'record', key: i.id, title: i.title, url: `https://explorer.ooni.org/findings/${i.id}`, time: i.start_time, dateOnly: true, timeKind: 'occurred', facts: [['Ended', i.end_time ? String(i.end_time).slice(0, 10) : 'No end given'], ['Type', 'Written finding by researchers']] }, r)))]);
      if (a.status === 'rejected') throw a.reason;
      complete([...a.value, ...(b.value || [])], b.status === 'rejected' && 'OONI’s written findings did not load.', b.reason);
      return { items: [...a.value, ...(b.value || [])], note: join(c.note, a.value.length ? `Tests from ${since} on.` : `No volunteer ran a test in ${c.name} since ${since}. That says nothing about blocking either way.`, b.status === 'rejected' && 'OONI’s written findings did not load.', 'Source: OONI (CC BY-NC-SA 4.0).') };
    },
  },
  {
    id: 'status', name: 'Provider status pages', group: 'outage', homepage: '', hosts: PROVIDERS.map((p) => new URL(p.url).host).filter((h, i, a) => a.indexOf(h) === i),
    about: 'Do Amazon, Microsoft, Google, Cloudflare or other large providers admit a problem?', caveat: 'Companies report their own problems, often late. A large outage can come before any of them says so.',
    accepts: ['topic'], when: (q) => hits(q, DOWN) && (PROVIDERS.some((p) => hits(q, p.words)) || hits(q, /\b(internet|cloud|website|websites|web|online|app|apps|service|services|bank|airline)\b/)),
    async search(q, ctx) { const win = windowFor(q); const named = PROVIDERS.filter((p) => hits(q, p.words)); const out = await providers(this, ctx, named.length ? named : PROVIDERS, (x) => (x.open && !win.named) || (named.length > 0 && Date.parse(x.updated || x.start) >= win.from && Date.parse(x.start || x.updated) <= win.to)); return { ...out, note: join(out.items.length ? '' : 'No open incident is listed.', win.named && win.note, out.note) }; },
    async panel(desk, ctx) { const out = await providers(this, ctx, PROVIDERS, (x) => x.open); return { ...out, note: join(out.items.length ? '' : 'No open incident is listed on the pages that could be read.', out.note) }; },
    panelTitle: 'Cloud and internet providers', panelTtl: 300,
  },
  {
    id: 'massoutage', name: 'MassOutage', group: 'outage', homepage: 'https://massoutage.com/', hosts: ['massoutage.com'],
    about: 'How many customers are without power, by US state?', caveat: 'United States only, and not every power company is included. It cannot show Cuba’s grid.',
    accepts: ['place', 'topic'], when: (q) => Boolean(usScope(q)) && (aboutPlace(q) || hits(q, /\b(power|blackout|outage|outages|grid|electricity|hurricane|storm|tornado|wildfire|heat wave|ice)\b/)),
    async search(q, ctx) { const scope = usScope(q); if (!scope) throw notCovered('power outage counts exist only for the United States. No free source counts them for other countries.'); return massOutage(this, ctx, scope); },
    async panel(desk, ctx) { const scope = usDeskScope(desk); if (!scope) throw notCovered('power outage counts exist only for the United States. No free source counts them for other countries.'); return massOutage(this, ctx, scope); },
    panelTitle: 'US power outages', panelTtl: 600,
  },
];
