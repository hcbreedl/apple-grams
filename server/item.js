// One shape for everything the dashboard shows. Accuracy rules live here:
//  - `time` is null when the source gives none (never guessed)
//  - `timeKind` says what the time means
//  - `retrievedAt` is when this dashboard fetched it
import { fold, cleanText, domainOf, hash, toISO } from './util.js';
import { outletFor } from './outlets.js';

export const KINDS = ['article', 'social', 'official', 'factcheck', 'event', 'alert', 'record', 'match', 'aircraft', 'vessel', 'infra', 'metric', 'reference'];
export const TIME_KINDS = { published: 'Published', indexed: 'First indexed', observed: 'Observed', updated: 'Updated', issued: 'Issued', occurred: 'Occurred', filed: 'Filed', listed: 'Listed', posted: 'Posted', effective: 'Effective', captured: 'Captured' };

export function makeItem(connector, f, meta = {}) {
  let url = null; if (/^https?:\/\//i.test(f.url || '')) try { url = new URL(f.url).href; } catch { /* not an address */ }
  const time = toISO(f.time);
  const future = time && Date.parse(time) > Date.now() + 15 * 60e3 && !['effective'].includes(f.timeKind) && !f.allowFuture;
  const lat = f.lat == null || f.lat === '' ? null : Number(f.lat), lon = f.lon == null || f.lon === '' ? null : Number(f.lon);
  const hasPoint = Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
  const domain = f.domain || (f.outletUrl ? domainOf(f.outletUrl) : domainOf(url));
  const kind = KINDS.includes(f.kind) ? f.kind : 'record';
  return {
    id: hash(connector.id, f.key || url || `${f.title}|${f.time}`),
    source: { id: connector.id, name: connector.name },
    kind,
    title: cleanText(f.title).slice(0, 400) || '(no title given)',
    summary: cleanText(f.summary).slice(0, 700),
    url, domain,
    outlet: outletFor(domain, { name: cleanText(f.outletName) || (domain ? '' : connector.name), tier: f.outletTier, kind }),
    author: cleanText(f.author).slice(0, 120) || null,
    lang: f.lang || null,
    time, timeKind: TIME_KINDS[f.timeKind] ? f.timeKind : 'published',
    dateOnly: Boolean(f.dateOnly) || /^\d{4}-\d{2}-\d{2}$/.test(String(f.time ?? '')),
    timeSuspect: Boolean(future),
    retrievedAt: meta.fetchedAt || new Date().toISOString(),
    stale: Boolean(meta.stale),
    lat: hasPoint ? lat : null, lon: hasPoint ? lon : null, approx: f.approx || null,
    severity: ['info', 'notice', 'warning', 'critical'].includes(f.severity) ? f.severity : null,
    score: Number.isFinite(f.score) ? f.score : null,
    facts: (f.facts || []).filter((x) => x && x[1] != null && x[1] !== '').map(([k, v]) => [String(k), cleanText(v).slice(0, 400)]),
    series: f.series ? String(f.series).slice(0, 80) : null,
    caution: f.caution ? cleanText(f.caution) : null,
    links: (f.links || []).filter((l) => /^https:\/\//.test(l.url || '')).map((l) => ({ label: cleanText(l.label), url: l.url })),
  };
}

/** For a desk about one part of the world: what names its subject first, newest first, then the rest. A general feed would otherwise bury it. */
export function deskFirst(items, desk) {
  const words = desk?.countries?.length ? (desk.match || []).map((w) => fold(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).filter(Boolean) : []; if (!words.length) return { items, note: '' };
  const re = new RegExp(`(?:^|[^\\p{L}\\p{N}])(?:${words.join('|')})`, 'u'); const about = items.filter((i) => re.test(fold(`${i.title} ${i.summary}`)));
  return { items: [...about, ...items.filter((i) => !about.includes(i))], note: about.length ? 'Items that name this desk’s subject come first.' : 'None of these names this desk’s subject.' };
}
/** In a chain of notices only the newest is current. Mutates and returns the list. */
export function markSuperseded(items) {
  const newest = new Map();
  for (const i of items) if (i.series && i.time && !i.timeSuspect && (!newest.has(i.series) || i.time > newest.get(i.series).time)) newest.set(i.series, i);
  for (const i of items) if (i.series) { const n = newest.get(i.series); i.superseded = Boolean(n && n !== i && i.time && i.time < n.time); }
  return items;
}
