// Case files and watches: plain JSON on this computer.
import crypto from 'node:crypto';
import path from 'node:path';
import { DATA_DIR, readJSON, writeJSON, listOf } from './config.js';
import { cleanText } from './util.js';

const CASES = path.join(DATA_DIR, 'cases.json');
const WATCHES = path.join(DATA_DIR, 'watches.json');
let cases = readJSON(CASES, [], listOf(['id', 'title', 'updatedAt'], ['evidence', 'log']));
let watches = readJSON(WATCHES, [], listOf(['id', 'query'], ['hits', 'seen']));
const now = () => new Date().toISOString();
const uid = () => crypto.randomUUID().slice(0, 12);
export class NotFound extends Error {}
/** Someone else changed the same text since this page read it. */
export class Conflict extends Error { constructor(message, current) { super(message); this.current = current; } }
/** Changes a copy, writes it to disk, and only then makes it the current version. A failed save changes nothing. */
function change(fn, opts) { const next = structuredClone(cases); const out = fn(next); writeJSON(CASES, next, opts); cases = next; return out; }
const find = (list, id) => { const c = list.find((x) => x.id === id); if (!c) throw new NotFound('That case no longer exists.'); return c; };
const NOTES_MAX = 100_000;

const text = (v, n) => String(v ?? '').replace(/\u0000/g, '').slice(0, n);
export const RELIABILITY = ['A', 'B', 'C', 'D', 'E', 'F'];
export const CREDIBILITY = ['1', '2', '3', '4', '5', '6'];
export const VERDICTS = ['open', 'confirmed', 'likely', 'disputed', 'false', 'unresolved'];

export const listCases = () => cases.map((c) => ({ id: c.id, title: c.title, verdict: c.verdict, createdAt: c.createdAt, updatedAt: c.updatedAt, evidence: c.evidence.length })).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
export function getCase(id) { return find(cases, id); }
export function createCase(b) {
  const title = cleanText(b.title).slice(0, 160); if (!title) throw new Error('Give the case a title.');
  const c = { id: uid(), title, question: text(b.question, 2000), notes: '', verdict: 'open', createdAt: now(), updatedAt: now(), evidence: [], log: [{ at: now(), what: 'Case opened' }] };
  return change((all) => { all.push(c); return c; });
}
/** `was` holds the text the page started from. If the saved text has moved on, nothing is overwritten. */
export function updateCase(id, b) {
  return change((all) => {
  const c = find(all, id);
  for (const k of ['notes', 'question']) if (b[k] != null && b.was?.[k] != null && c[k] !== b.was[k] && c[k] !== b[k]) throw new Conflict(`The ${k} of this case were changed in another window.`.replace('question of this case were', 'question of this case was'), c);
  if (b.notes != null && String(b.notes).length > NOTES_MAX) throw new Error(`Not saved: notes can hold ${NOTES_MAX.toLocaleString('en-US')} characters and these have ${String(b.notes).length.toLocaleString('en-US')}.`);
  if (b.title != null) { const t = cleanText(b.title).slice(0, 160); if (!t) throw new Error('Give the case a title.'); c.title = t; }
  if (b.question != null) c.question = text(b.question, 2000);
  if (b.notes != null) c.notes = text(b.notes, NOTES_MAX);
  if (b.verdict != null && VERDICTS.includes(b.verdict) && b.verdict !== c.verdict) { c.log.push({ at: now(), what: `Assessment changed from ${c.verdict} to ${b.verdict}` }); c.verdict = b.verdict; }
  c.updatedAt = now(); return c;
  });
}
/** Deleting also drops the backup copy, so nothing of the case stays behind. */
export function deleteCase(id) { change((all) => { all.splice(all.indexOf(find(all, id)), 1); }, { keepBackup: false }); }
// What makes two sightings different: an aircraft keeps its ID while its position and time change.
const sameRecord = (a, b) => { const k = (i) => JSON.stringify([i.title, i.summary, i.url, i.time, i.lat, i.lon, i.facts, i.caution]); return k(a) === k(b); };
export function addEvidence(id, b) {
  const item = b.item; const c = getCase(id);
  if (!item || typeof item !== 'object' || !item.title) throw new Error('Nothing to save.');
  const dup = c.evidence.find((e) => e.item.id === item.id && sameRecord(e.item, item)); if (dup) return { ...dup, already: true };
  const json = JSON.stringify(item); if (json.length > 400_000) throw new Error('That item is too large to save.');
  const e = { id: uid(), addedAt: now(), item: JSON.parse(json), sha256: crypto.createHash('sha256').update(json).digest('hex'), note: text(b.note, 5000), reliability: null, credibility: null };
  return change((all) => { const x = find(all, id); x.evidence.push(e); x.log.push({ at: now(), what: `Saved: ${item.title.slice(0, 120)}` }); x.updatedAt = now(); return e; });
}
export function updateEvidence(id, eid, b) {
  return change((all) => {
  const c = find(all, id); const e = c.evidence.find((x) => x.id === eid); if (!e) throw new NotFound('That evidence no longer exists.');
  if (b.note != null) e.note = text(b.note, 5000);
  if ('reliability' in b) e.reliability = RELIABILITY.includes(b.reliability) ? b.reliability : null;
  if ('credibility' in b) e.credibility = CREDIBILITY.includes(b.credibility) ? b.credibility : null;
  c.updatedAt = now(); return e;
  });
}
export function removeEvidence(id, eid) { change((all) => { const c = find(all, id); const e = c.evidence.find((x) => x.id === eid); if (!e) throw new NotFound('That evidence no longer exists.'); c.evidence = c.evidence.filter((x) => x !== e); c.log.push({ at: now(), what: `Removed: ${e.item.title.slice(0, 120)}` }); c.updatedAt = now(); }); }

const REL = { A: 'completely reliable', B: 'usually reliable', C: 'fairly reliable', D: 'not usually reliable', E: 'unreliable', F: 'cannot be judged' };
const CRED = { 1: 'confirmed by other sources', 2: 'probably true', 3: 'possibly true', 4: 'doubtful', 5: 'improbable', 6: 'cannot be judged' };
const safeLink = (u) => String(u).replace(/[<>\s"'`\\]/g, (c) => encodeURIComponent(c).replace(/'/g, '%27'));
const md = (s) => String(s ?? '').replace(/([\\`*_{}[\]<>#|])/g, '\\$1');
export function exportMarkdown(id) {
  const c = getCase(id);
  const L = [`# ${md(c.title)}`, '', `Assessment: **${c.verdict}** · opened ${c.createdAt} · updated ${c.updatedAt} (all times UTC)`, ''];
  if (c.question) L.push('## Question', '', md(c.question), '');
  if (c.notes) L.push('## Notes', '', c.notes, '');
  L.push(`## Evidence (${c.evidence.length})`, '');
  const sorted = [...c.evidence].sort((a, b) => String(a.item.time || '9').localeCompare(String(b.item.time || '9')));
  for (const [i, e] of sorted.entries()) {
    const it = e.item;
    L.push(`### ${i + 1}. ${md(it.title)}`, '');
    L.push(`- Source: ${md(it.outlet?.name || it.source?.name)} (${md(it.outlet?.tier || 'unrated')}), found through ${md(it.source?.name)}`);
    L.push(`- ${it.timeKind || 'time'}: ${it.time ? (it.dateOnly ? it.time.slice(0, 10) : it.time) : 'not given by the source'}`);
    L.push(`- Retrieved: ${it.retrievedAt}; saved: ${e.addedAt}`);
    const redirect = /^https?:\/\/news\.google\.com\//.test(it.url || ''); const s = it.support;
    if (it.url) L.push(`- Link: <${safeLink(it.url)}>${redirect ? ' (a Google News redirect, not the publisher’s address: open it and record where it leads)' : ''}`);
    if (s?.publisherUrl) L.push(`- Publisher link (same outlet and headline): <${safeLink(s.publisherUrl)}>`);
    const kept = s?.publisherUrl || (!redirect && it.url); if (kept) L.push(`- Earlier archive copies: <https://web.archive.org/web/*/${safeLink(kept)}>`);
    if (s) L.push(`- Support when saved: ${md(s.label)}; ${Number(s.results) || 0} results; newsroom origins: ${md([].concat(s.newsrooms || []).join(', ') || 'none')}`);
    for (const [k, v] of it.facts || []) L.push(`- ${md(k)}: ${md(v)}`);
    if (it.caution) L.push(`- Caution: ${md(it.caution)}`);
    if (e.reliability || e.credibility) L.push(`- Rating: ${e.reliability || '–'}${e.credibility || '–'} (source ${REL[e.reliability] || 'not rated'}; information ${CRED[e.credibility] || 'not rated'})`);
    if (it.summary) L.push('', `> ${md(it.summary)}`);
    if (e.note) L.push('', md(e.note));
    L.push('', `SHA-256 of saved record: \`${e.sha256}\``, '');
  }
  L.push('## Log', '', ...c.log.map((l) => `- ${l.at} ${md(l.what)}`), '');
  return L.join('\n');
}

export const listWatches = () => watches.map(({ seen, ...w }) => ({ ...w, known: seen.length }));
export function createWatch(b) {
  const query = text(b.query, 200).trim(); if (!query) throw new Error('Enter something to watch for.');
  if (watches.length >= 20) throw new Error('You can have up to 20 watches. Remove one first.');
  const w = { id: uid(), query, type: b.type || null, deskId: b.deskId || null, createdAt: now(), lastRun: null, lastError: null, hits: [], unread: 0, seen: [], primed: false, paused: false };
  writeJSON(WATCHES, [...watches, w]); watches.push(w); return w;
}
export function rawWatches() { return watches; }
export function saveWatches() { writeJSON(WATCHES, watches); }
export function updateWatch(id, b) { const w = watches.find((x) => x.id === id); if (!w) throw new NotFound('That watch no longer exists.'); if (typeof b.paused === 'boolean') w.paused = b.paused; if (b.read) w.unread = 0; saveWatches(); return w; }
export function deleteWatch(id) { const next = watches.filter((w) => w.id !== id); writeJSON(WATCHES, next, { keepBackup: false }); watches = next; }
