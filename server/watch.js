// Re-runs saved searches in the background and keeps only what is new.
import { investigate } from './engine.js';
import { sharesWords } from './connectors/news.js';
import { getSettings } from './config.js';
import { rawWatches, saveWatches } from './store.js';

let running = false; const listeners = new Set();
export function onHit(fn) { listeners.add(fn); return () => listeners.delete(fn); }
const MEASURES = { outage: ['ioda', 'radar', 'netblocks', 'ooni'], quake: ['usgs', 'emsc', 'tsunami'], storm: ['nhc', 'nws', 'gdacs'] };
const REPORTS = ['article', 'social', 'official', 'factcheck'];
/**
 * Which results of one run are worth telling the user about. Reports must closely match the words; so must alerts and
 * records for a free-text watch, unless a measuring source answers exactly what was asked. A sanctions match always counts.
 */
export function worthTelling(items, stories, query) {
  const relevant = new Set(stories.filter((s) => !s.offTopic).flatMap((s) => s.items));
  const measured = new Set((query.intent || []).flatMap((k) => MEASURES[k] || []));
  return items.filter((i) => {
    if (i.kind === 'match' || relevant.has(i.id)) return true;
    if (!['alert', 'record', 'event'].includes(i.kind)) return false;
    return query.type !== 'topic' || measured.has(i.source.id) || sharesWords(`${i.title} ${i.summary} ${i.facts.map((f) => f[1]).join(' ')}`, query.text);
  });
}
/** Something dated well before the last check is backlog that a source only now returned, not news. */
export function isBacklog(item, since) {
  if (!since || !item.time || item.kind === 'match') return false;
  return Date.parse(item.time) < Date.parse(since) - (REPORTS.includes(item.kind) ? 1 : 30) * 864e5;
}
export async function runWatch(w) {
  const failed = []; let sources = 0; const answered = new Set();
  // The same span every time, so a later check cannot turn up "new" things the first one never looked for. Longer after time off.
  const away = w.lastRun ? (Date.now() - Date.parse(w.lastRun)) / 3600e3 : 0; const span = Math.min(24 * 30, Math.max(72, Math.ceil(away) + 3));
  const out = await investigate({ q: w.query, type: w.type, spanHours: span, deskId: w.deskId }, (ev, d) => { if (ev === 'source') { sources += 1; if (d.state === 'failed') failed.push(d.name); else if (d.state !== 'needs-key') answered.add(d.id); } }, AbortSignal.timeout(90000));
  if (!out) throw new Error('The check ran out of time.');
  const fresh = worthTelling(out.items, out.analysis.stories, out.query).filter((i) => !w.seen.includes(i.id));
  w.seen = [...new Set([...fresh.map((i) => i.id), ...w.seen])].slice(0, 3000);
  // A source answering for the first time brings its backlog. Only its items newer than the last check are news.
  const known = new Set(w.answered || []); const since = w.lastRun;
  const news = w.primed ? fresh.filter((i) => !isBacklog(i, since) && (known.has(i.source.id) || (i.time && since && i.time > since))) : [];
  w.answered = [...new Set([...known, ...answered])];
  w.lastRun = new Date().toISOString();
  w.lastError = [failed.length && `${failed.length} of ${sources} sources failed: ${failed.slice(0, 4).join(', ')}`, away > 24 * 30 && 'The last check was over a month ago. Only the last 30 days were searched'].filter(Boolean).join('. ') || null;
  w.primed = true;
  if (news.length) { w.hits = [...news.map((i) => ({ ...i, foundAt: w.lastRun })), ...w.hits].slice(0, 100); w.unread = Math.min(w.hits.length, w.unread + news.length); for (const l of listeners) l({ id: w.id, query: w.query, count: news.length, top: news[0].title }); }
  saveWatches(); for (const l of listeners) l({ id: w.id, query: w.query, count: 0, checked: true });
  return news.length;
}
export async function tick(force = false) {
  if (running) return; running = true;
  try {
    const gap = getSettings().watchMinutes * 60e3;
    for (const w of rawWatches()) {
      if (w.paused || (!force && (w.triedAt || w.lastRun) && Date.now() - Math.max(Date.parse(w.triedAt || 0) || 0, Date.parse(w.lastRun || 0) || 0) < gap)) continue;
      try { await runWatch(w); } catch (e) { w.lastError = e.message; w.triedAt = new Date().toISOString(); try { saveWatches(); } catch (err) { console.error(err.message); } }
    }
  } finally { running = false; }
}
export function startWatching() { const t = setInterval(() => tick().catch(() => {}), 60e3); t.unref(); return t; }
