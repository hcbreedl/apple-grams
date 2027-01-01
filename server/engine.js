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
import { datesIn, intentOf, isQuestion, keyTerms, looksLikeName, plainQuestion } from './wording.js';
import { storyItems } from './headlines.js';
import { outletFor } from './outlets.js';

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
    return { ...base, state: stale ? 'stale' : items.length ? 'ok' : 'empty', items, note: out?.note || null, total: out?.total ?? null, ms: Date.now() - started, extra: out?.extra || null, older: out?.older || 0 };
  } catch (e) {
    if (signal?.aborted) return { ...base, state: 'cancelled', items: [] };
    const known = e instanceof SourceError;
    if (!known) console.error(`[${connector.id}]`, redact(e.stack || e));
    if (!known || e.kind === 'bad-data') forget(ctx.keys);
    const kind = known ? e.kind : 'error';
    const message = known ? redact(e.message) : 'This source’s reply could not be read. Its format may have changed.';
    if (kind !== 'bad-input') recordHealth(connector.id, false, { error: message, kind });
    return { ...base, state: 'failed', kind, error: message, items: [], ms: Date.now() - started };
  }
}

// Reports of a grid failing say "blackout", so a question about the grid is searched that way.
const eventWords = (t) => t.replace(/\b(?:(?:power|electric(?:al|ity)?)[\s-]+(?:grid|outages?|cuts?|system)|grid|electricity|power(?!\s+(?:plant|station|company|over|of)\b))\b/i, 'blackout').replace(/\b(blackout)(?:\s+\1)+\b/gi, '$1');
const clampSpan = (h) => Math.min(24 * 365 * 5, Math.max(1, h));
/** A question, a pasted paragraph or a date in the words is turned into what a source can be asked. `asked` keeps what was typed. */
export function wordQuery(query, chosenSpan, now = Date.now()) {
  query.asked = query.text; if (query.type !== 'topic') return query;
  let text = query.text; const pasted = text.split(/\s+/).length > 14; // a dateline in pasted text is about the story, not the search
  const dated = pasted ? null : datesIn(text, now);
  if (dated) {
    const need = Math.ceil((now - dated.from) / 3600e3) + 24;
    query.datesRead = new Date(dated.from).toISOString().slice(0, 10);
    if (!chosenSpan) query.spanHours = clampSpan(Math.max(query.spanHours, need)); else if (need > query.spanHours + 24) query.datesBeyond = true;
    if (dated.rest) text = dated.rest;
  }
  query.pasted = pasted;
  // A pasted story is often some days old, so it is looked for over a week unless a span was chosen.
  if (pasted && !chosenSpan) query.spanHours = clampSpan(Math.max(query.spanHours, 168));
  if (pasted) text = keyTerms(text) || text.split(/\s+/).slice(0, 8).join(' ');
  else if (isQuestion(text)) { text = plainQuestion(text) || text; if (intentOf(query.asked).includes('outage')) text = eventWords(text); }
  query.text = text;
  query.intent = intentOf(query.asked);
  query.nameCheck = looksLikeName(/^\s*¿?\s*(?:who|qui[eé]n)\b/i.test(query.asked) ? text : query.asked);
  return query;
}
export async function plan({ q, type, spanHours, deskId }) {
  const query = detect(q);
  if (type && type !== query.type) { query.type = type; query.why = 'You chose this'; if (['person', 'company', 'vessel', 'aircraft'].includes(type) && !Object.keys(query.ids).length) query.ids = { name: query.text }; }
  if (!type && query.type === 'topic' && isPlaceName(query.text)) { query.type = 'place'; query.why = 'A place name'; }
  query.spanHours = clampSpan(Number(spanHours) || 72);
  query.desk = getDesk(deskId);
  query.place = await resolvePlace(query).catch(() => null);
  // "Regla, Cuba" looks like a place. If no map knows it, it is searched as an ordinary question instead.
  if (query.why === 'A place name' && !query.place) { query.type = 'topic'; query.why = 'Free text'; query.place = await resolvePlace(query).catch(() => null); }
  wordQuery(query, Number(spanHours) || 0);
  // The desk only adds a language when the question is about one of the desk's countries, or names none.
  const about = query.place?.country ? [query.place.country] : query.desk?.countries || [];
  query.variants = query.type === 'topic' ? variants(query.text, { countries: about }) : [{ lang: null, text: query.text }];
  // A short name is also looked up on the sanctions lists, whatever it was taken to be.
  const chosen = connectors.filter((c) => c.search && (c.accepts.includes(query.type) || (query.nameCheck && c.nameCheck)) && (!c.when || c.when(query)));
  return { query, chosen };
}

/** News and posts from before the look-back are set aside, and counted, so "nothing" never hides "nothing recent". */
export function withinSpan(r, spanHours, now = Date.now()) {
  const cutoff = now - spanHours * 3600e3;
  const items = r.items.filter((i) => !(['article', 'social'].includes(i.kind) && i.time && Date.parse(i.time) < cutoff - (i.dateOnly ? 864e5 : 0)));
  const dropped = r.items.length - items.length; const older = (r.older || 0) + dropped;
  if (!dropped) return { ...r, older };
  return { ...r, items, older, state: !items.length && r.state !== 'failed' ? 'empty' : r.state, note: [r.note, `${dropped} older ${dropped === 1 ? 'result was' : 'results were'} left out.`].filter(Boolean).join(' ') };
}
const LEAD = { id: 'lead', name: 'The story you selected', group: 'news', about: 'The reports grouped under the story you selected on the board.' };
export async function investigate(params, emit, signal) {
  const { query, chosen } = await plan(params);
  const story = params.story ? storyItems(params.story) : [];
  const listed = [...(story.length ? [LEAD] : []), ...chosen];
  const site = ['domain', 'url'].includes(query.type) && query.ids.domain ? outletFor(query.ids.domain) : null;
  emit('plan', { query: { text: query.asked, searched: query.text !== query.asked ? query.text : null, type: query.type, why: query.why, ids: query.ids, spanHours: query.spanHours, variants: query.variants, datesRead: query.datesRead || null, datesBeyond: Boolean(query.datesBeyond), pasted: Boolean(query.pasted), intent: query.intent || [], nameCheck: Boolean(query.nameCheck), outlet: site, place: query.place && { name: query.place.name, lat: query.place.lat, lon: query.place.lon, country: query.place.country, bbox: query.place.bbox } }, sources: listed.map((c) => ({ id: c.id, name: c.name, group: c.group, about: c.about, caveat: c.caveat, list: Boolean(c.nameCheck), needsKey: c === LEAD ? [] : missingKeys(c) })) });
  const all = [];
  const take = (r) => {
    all.push(...r.items);
    emit('source', r);
    if (r.items.some((i) => ['article', 'social', 'official', 'factcheck'].includes(i.kind))) emit('analysis', analyze(all, query.type === 'topic' ? query.text : ''));
  };
  if (story.length) take({ id: LEAD.id, name: LEAD.name, group: LEAD.group, state: 'ok', items: story, note: null, total: null, ms: 0, extra: null, older: 0 });
  await Promise.all(chosen.map(async (c) => {
    const r = await run(c, 'search', query, signal);
    if (signal?.aborted) return;
    take(withinSpan(r, query.spanHours));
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
