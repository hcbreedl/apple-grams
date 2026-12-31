// Case files and watches: plain JSON on this computer.
import crypto from 'node:crypto';
import path from 'node:path';
import { DATA_DIR, readJSON, writeJSON } from './config.js';
import { cleanText } from './util.js';

const CASES = path.join(DATA_DIR, 'cases.json');
const WATCHES = path.join(DATA_DIR, 'watches.json');
let cases = readJSON(CASES, []);
let watches = readJSON(WATCHES, []);
const now = () => new Date().toISOString();
const uid = () => crypto.randomUUID().slice(0, 12);
export class NotFound extends Error {}

const text = (v, n) => String(v ?? '').replace(/\u0000/g, '').slice(0, n);
export const RELIABILITY = ['A', 'B', 'C', 'D', 'E', 'F'];
export const CREDIBILITY = ['1', '2', '3', '4', '5', '6'];
export const VERDICTS = ['open', 'confirmed', 'likely', 'disputed', 'false', 'unresolved'];

export const listCases = () => cases.map((c) => ({ id: c.id, title: c.title, verdict: c.verdict, createdAt: c.createdAt, updatedAt: c.updatedAt, evidence: c.evidence.length })).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
export function getCase(id) { const c = cases.find((x) => x.id === id); if (!c) throw new NotFound('That case no longer exists.'); return c; }
function touch(c) { c.updatedAt = now(); writeJSON(CASES, cases); return c; }
export function createCase(b) {
  const title = cleanText(b.title).slice(0, 160); if (!title) throw new Error('Give the case a title.');
  const c = { id: uid(), title, question: text(b.question, 2000), notes: '', verdict: 'open', createdAt: now(), updatedAt: now(), evidence: [], log: [{ at: now(), what: 'Case opened' }] };
  cases.push(c); writeJSON(CASES, cases); return c;
}
export function updateCase(id, b) {
  const c = getCase(id);
  if (b.title != null) { const t = cleanText(b.title).slice(0, 160); if (!t) throw new Error('Give the case a title.'); c.title = t; }
  if (b.question != null) c.question = text(b.question, 2000);
  if (b.notes != null) c.notes = text(b.notes, 100_000);
  if (b.verdict != null && VERDICTS.includes(b.verdict) && b.verdict !== c.verdict) { c.log.push({ at: now(), what: `Assessment changed from ${c.verdict} to ${b.verdict}` }); c.verdict = b.verdict; }
  return touch(c);
}
export function deleteCase(id) { getCase(id); cases = cases.filter((c) => c.id !== id); writeJSON(CASES, cases); }
export function addEvidence(id, b) {
  const c = getCase(id); const item = b.item;
  if (!item || typeof item !== 'object' || !item.title) throw new Error('Nothing to save.');
  const dup = c.evidence.find((e) => e.item.id === item.id); if (dup) return dup;
  const json = JSON.stringify(item); if (json.length > 400_000) throw new Error('That item is too large to save.');
  const e = { id: uid(), addedAt: now(), item: JSON.parse(json), sha256: crypto.createHash('sha256').update(json).digest('hex'), note: text(b.note, 5000), reliability: null, credibility: null };
  c.evidence.push(e); c.log.push({ at: now(), what: `Saved: ${item.title.slice(0, 120)}` }); touch(c); return e;
}
export function updateEvidence(id, eid, b) {
  const c = getCase(id); const e = c.evidence.find((x) => x.id === eid); if (!e) throw new NotFound('That evidence no longer exists.');
  if (b.note != null) e.note = text(b.note, 5000);
  if ('reliability' in b) e.reliability = RELIABILITY.includes(b.reliability) ? b.reliability : null;
  if ('credibility' in b) e.credibility = CREDIBILITY.includes(b.credibility) ? b.credibility : null;
  touch(c); return e;
}
export function removeEvidence(id, eid) { const c = getCase(id); const e = c.evidence.find((x) => x.id === eid); if (!e) throw new NotFound('That evidence no longer exists.'); c.evidence = c.evidence.filter((x) => x !== e); c.log.push({ at: now(), what: `Removed: ${e.item.title.slice(0, 120)}` }); touch(c); }

const REL = { A: 'completely reliable', B: 'usually reliable', C: 'fairly reliable', D: 'not usually reliable', E: 'unreliable', F: 'cannot be judged' };
const CRED = { 1: 'confirmed by other sources', 2: 'probably true', 3: 'possibly true', 4: 'doubtful', 5: 'improbable', 6: 'cannot be judged' };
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
    if (it.url) L.push(`- Link: <${it.url}>`);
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
  watches.push(w); writeJSON(WATCHES, watches); return w;
}
export function rawWatches() { return watches; }
export function saveWatches() { writeJSON(WATCHES, watches); }
export function updateWatch(id, b) { const w = watches.find((x) => x.id === id); if (!w) throw new NotFound('That watch no longer exists.'); if (typeof b.paused === 'boolean') w.paused = b.paused; if (b.read) w.unread = 0; saveWatches(); return w; }
export function deleteWatch(id) { watches = watches.filter((w) => w.id !== id); saveWatches(); }
