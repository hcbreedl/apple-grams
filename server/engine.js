// Runs the right sources for a question, streams results as they land, and keeps
// "found nothing", "failed", "needs a key" and "did not run" clearly separate.
import { connectors, byId } from './connectors/index.js';
import { detect } from './entity.js';
import { analyze } from './analyze.js';
import { markSuperseded } from './item.js';
import { getKey, getSettings } from './config.js';
import { get, getJSON, getText, getXML, forget, recordHealth, SourceError, redact } from './fetcher.js';
import { getFeed } from './feeds.js';
import { getDesk } from './desks.js';
import { resolvePlace, isPlaceName } from './places.js';
import { variants } from './languages.js';

export function makeCtx(signal) {
  const keys = []; // which saved replies this source used, in case they prove unreadable
  const w = (fn) => async (url, opts = {}) => { const r = await fn(url, { signal, ...opts }); if (r?.key) keys.push(r.key); return r; };
  return { keys, get: w(get), getText: w(getText), getJSON: w(getJSON), getXML: w(getXML), getFeed: w(getFeed), getKey, settings: getSettings(), signal };
}
export const missingKeys = (c) => c.keys.filter((k) => !getKey(k));

export async function run(connector, method, arg, signal) {
  const base = { id: connector.id, name: connector.name, group: connector.group, caveat: connector.caveat };
  const missing = missingKeys(connector);
  if (missing.length) return { ...base, state: 'needs-key', missing, items: [] };
  const started = Date.now();
  const limit = AbortSignal.timeout(connector.timeout || 30000);
  const sig = signal ? AbortSignal.any([signal, limit]) : limit;
  const ctx = makeCtx(sig);
  try {
    const out = await Promise.race([
      connector[method](arg, ctx),
      new Promise((_, rej) => { limit.addEventListener('abort', () => rej(new SourceError('The source did not answer in time.', 'timeout')), { once: true }); }),
    ]);
    const items = markSuperseded(out?.items || []);
    const stale = items.some((i) => i.stale) || Boolean(out?.stale);
    recordHealth(connector.id, true, { latencyMs: Date.now() - started, count: items.length, stale });
    return { ...base, state: stale ? 'stale' : items.length ? 'ok' : 'empty', items, note: out?.note || null, total: out?.total ?? null, ms: Date.now() - started, extra: out?.extra || null };
  } catch (e) {
    if (signal?.aborted) return { ...base, state: 'cancelled', items: [] };
    const known = e instanceof SourceError;
    if (!known) console.error(`[${connector.id}]`, redact(e.stack || e));
    if (!known || e.kind === 'bad-data') forget(ctx.keys);
    const kind = known ? e.kind : 'error';
    const message = known ? redact(e.message) : 'This source’s reply could not be read. Its format may have changed.';
    if (kind === 'not-found' && connector.emptyOn404) { recordHealth(connector.id, true, { latencyMs: Date.now() - started, count: 0 }); return { ...base, state: 'empty', items: [], ms: Date.now() - started }; }
    if (kind !== 'bad-input') recordHealth(connector.id, false, { error: message, kind });
    return { ...base, state: 'failed', kind, error: message, items: [], ms: Date.now() - started };
  }
}

export async function plan({ q, type, spanHours, deskId }) {
  const query = detect(q);
  if (type && type !== query.type) { query.type = type; query.why = 'You chose this'; if (['person', 'company', 'vessel', 'aircraft'].includes(type) && !Object.keys(query.ids).length) query.ids = { name: query.text }; }
  if (!type && query.type === 'topic' && isPlaceName(query.text)) { query.type = 'place'; query.why = 'A place name'; }
  query.spanHours = Math.min(24 * 365 * 5, Math.max(1, Number(spanHours) || 72));
  query.desk = getDesk(deskId);
  query.place = await resolvePlace(query).catch(() => null);
  // "Regla, Cuba" looks like a place. If no map knows it, it is searched as an ordinary question instead.
  if (query.why === 'A place name' && !query.place) { query.type = 'topic'; query.why = 'Free text'; query.place = await resolvePlace(query).catch(() => null); }
  // The desk only adds a language when the question is about one of the desk's countries, or names none.
  const about = query.place?.country ? [query.place.country] : query.desk?.countries || [];
  query.variants = query.type === 'topic' ? variants(query.text, { countries: about }) : [{ lang: null, text: query.text }];
  const chosen = connectors.filter((c) => c.search && c.accepts.includes(query.type) && (!c.when || c.when(query)));
  return { query, chosen };
}

export async function investigate(params, emit, signal) {
  const { query, chosen } = await plan(params);
  emit('plan', { query: { text: query.text, type: query.type, why: query.why, ids: query.ids, spanHours: query.spanHours, variants: query.variants, place: query.place && { name: query.place.name, lat: query.place.lat, lon: query.place.lon, country: query.place.country, bbox: query.place.bbox } }, sources: chosen.map((c) => ({ id: c.id, name: c.name, group: c.group, about: c.about, caveat: c.caveat, needsKey: missingKeys(c) })) });
  const all = [];
  await Promise.all(chosen.map(async (c) => {
    const r = await run(c, 'search', query, signal);
    if (signal?.aborted) return;
    all.push(...r.items);
    emit('source', r);
    if (r.items.some((i) => ['article', 'social', 'official', 'factcheck'].includes(i.kind))) emit('analysis', analyze(all, query.type === 'topic' ? query.text : ''));
  }));
  if (signal?.aborted) return null;
  const result = analyze(all, query.type === 'topic' ? query.text : '');
  emit('analysis', result);
  emit('done', { at: new Date().toISOString(), items: all.length });
  return { query, items: all, analysis: result };
}

export function panels() { return connectors.filter((c) => c.panel).map((c) => ({ id: c.id, title: c.panelTitle || c.name, group: c.group, about: c.about, caveat: c.caveat, homepage: c.homepage, needsKey: missingKeys(c), ttl: c.panelTtl || 300 })); }
export function layers() { return connectors.filter((c) => c.layer).map((c) => ({ id: c.id, title: c.layerTitle || c.name, group: c.group, about: c.about, caveat: c.caveat, needsKey: missingKeys(c) })); }
export async function runPanel(id, deskId, signal) { const c = byId.get(id); if (!c?.panel) throw new SourceError('No such panel.', 'not-found'); return run(c, 'panel', getDesk(deskId), signal); }
export async function runLayer(id, bbox, signal) { const c = byId.get(id); if (!c?.layer) throw new SourceError('No such layer.', 'not-found'); return run(c, 'layer', bbox, signal); }
export function sourceList() { return connectors.map((c) => ({ id: c.id, name: c.name, group: c.group, about: c.about, caveat: c.caveat, homepage: c.homepage, hosts: c.hosts, keys: c.keys, missing: missingKeys(c), accepts: c.accepts, panel: Boolean(c.panel), layer: Boolean(c.layer) })); }
