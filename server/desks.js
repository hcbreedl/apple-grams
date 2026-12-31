// A desk is a saved situation: what to search, where to look, whom to read. Users can add their own.
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR, readJSON, writeJSON, listOf } from './config.js';
import { cleanText } from './util.js';
import { BUILTIN_DESKS } from './desks-builtin.js';

const FILE = path.join(DATA_DIR, 'desks.json');
let custom = readJSON(FILE, [], listOf(['id', 'name'], ['feeds', 'countries']));

export function listDesks() { return [...BUILTIN_DESKS.map((d) => ({ ...d, builtin: true })), ...custom]; }
export function getDesk(id) { return listDesks().find((d) => d.id === id) || listDesks()[0]; }

const zoneOK = (z) => { try { return Boolean(z) && Boolean(new Intl.DateTimeFormat('en', { timeZone: z })); } catch { return false; } };
export function saveDesk(input) {
  const name = cleanText(input.name).slice(0, 60);
  const query = cleanText(input.query).slice(0, 200);
  if (!name || !query) throw new Error('A desk needs a name and a search.');
  const bad = []; const b = (input.bbox || []).map(Number);
  const bbox = b.length === 4 && b.every(Number.isFinite) && b[1] < b[3] && Math.abs(b[1]) <= 90 && Math.abs(b[3]) <= 90 && Math.abs(b[0]) <= 180 && Math.abs(b[2]) <= 180 ? b : null;
  if (input.bbox?.length && !bbox) bad.push(`map area “${input.bbox.join(', ')}” (needs west, south, east, north, such as 116, 21, 124, 27)`);
  for (const c of input.countries || []) if (!/^[A-Za-z]{2}$/.test(String(c))) bad.push(`country code “${c}” (needs two letters, such as TW)`);
  for (const f of input.feeds || []) if (!/^https?:\/\/[^\s/]+\.[^\s/]+/.test(String(f?.url || ''))) bad.push(`news feed “${[f?.name, f?.url].filter(Boolean).join(' | ')}” (needs an address starting with https://)`);
  for (const c of input.clocks || []) if (!Array.isArray(c) || !zoneOK(c[0])) bad.push(`clock “${[].concat(c).join(' | ')}” (needs a time zone such as Asia/Taipei)`);
  if (bad.length) throw new Error(`Not saved. Check ${bad.slice(0, 5).join('; ')}.`);
  const desk = {
    id: input.id && custom.some((d) => d.id === input.id) ? input.id : `d-${crypto.randomUUID().slice(0, 8)}`,
    name, query, about: cleanText(input.about).slice(0, 200), bbox,
    countries: (input.countries || []).map((c) => String(c).toUpperCase()).filter((c) => /^[A-Z]{2}$/.test(c)).slice(0, 10),
    feeds: (input.feeds || []).map((f) => ({ name: cleanText(f.name).slice(0, 60), url: String(f.url || '') })).filter((f) => /^https?:\/\//.test(f.url) && f.name).slice(0, 25),
    searches: (input.searches || []).map((s) => cleanText(s).slice(0, 120)).filter(Boolean).slice(0, 12),
  };
  const match = (input.match || []).map((s) => cleanText(s).slice(0, 40).toLowerCase()).filter((s) => s.length > 2).slice(0, 30);
  if (match.length) desk.match = match;
  desk.panels = (input.panels || []).map(String).filter((p) => /^[\w-]{1,40}$/.test(p)).slice(0, 60);
  desk.clocks = (input.clocks || []).filter((c) => Array.isArray(c) && zoneOK(c[0])).map(([z, n]) => [z, cleanText(n).slice(0, 30) || z]).slice(0, 4);
  const p = input.point; if (p && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180 && zoneOK(p.zone)) desk.point = { lat: Number(p.lat), lon: Number(p.lon), zone: p.zone };
  const next = custom.filter((d) => d.id !== desk.id).concat(desk);
  writeJSON(FILE, next); custom = next;
  return desk;
}
export function deleteDesk(id) { const n = custom.length; const next = custom.filter((d) => d.id !== id); writeJSON(FILE, next, { keepBackup: false }); custom = next; return custom.length < n; }
