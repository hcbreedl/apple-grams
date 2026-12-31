// Re-runs saved searches in the background and keeps only what is new.
import { investigate } from './engine.js';
import { getSettings } from './config.js';
import { rawWatches, saveWatches } from './store.js';

let running = false; const listeners = new Set();
export function onHit(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export async function runWatch(w) {
  const failed = []; let sources = 0; const answered = new Set();
  const out = await investigate({ q: w.query, type: w.type, spanHours: 24, deskId: w.deskId }, (ev, d) => { if (ev === 'source') { sources += 1; if (d.state === 'failed') failed.push(d.name); else if (d.state !== 'needs-key') answered.add(d.id); } }, AbortSignal.timeout(90000));
  if (!out) throw new Error('The check ran out of time.');
  const relevant = new Set(out.analysis.stories.filter((s) => !s.offTopic).flatMap((s) => s.items));
  const fresh = out.items.filter((i) => !w.seen.includes(i.id) && (relevant.has(i.id) || ['alert', 'record', 'event'].includes(i.kind)));
  w.seen = [...new Set([...fresh.map((i) => i.id), ...w.seen])].slice(0, 3000);
  // A source answering for the first time brings its backlog. Only its items newer than the last check are news.
  const known = new Set(w.answered || []); const since = w.lastRun;
  const news = w.primed ? fresh.filter((i) => known.has(i.source.id) || (i.time && since && i.time > since)) : [];
  w.answered = [...new Set([...known, ...answered])];
  w.lastRun = new Date().toISOString();
  w.lastError = failed.length ? `${failed.length} of ${sources} sources failed: ${failed.slice(0, 4).join(', ')}` : null;
  w.primed = true;
  if (news.length) { w.hits = [...news.map((i) => ({ ...i, foundAt: w.lastRun })), ...w.hits].slice(0, 100); w.unread += news.length; for (const l of listeners) l({ id: w.id, query: w.query, count: news.length, top: news[0].title }); }
  saveWatches(); for (const l of listeners) l({ id: w.id, query: w.query, count: 0, checked: true });
  return news.length;
}
export async function tick(force = false) {
  if (running) return; running = true;
  try {
    const gap = getSettings().watchMinutes * 60e3;
    for (const w of rawWatches()) {
      if (w.paused || (!force && w.lastRun && Date.now() - Date.parse(w.lastRun) < gap)) continue;
      try { await runWatch(w); } catch (e) { w.lastError = e.message; w.lastRun = new Date().toISOString(); saveWatches(); }
    }
  } finally { running = false; }
}
export function startWatching() { const t = setInterval(() => tick().catch(() => {}), 60e3); t.unref(); return t; }
