// A desk is a saved situation: what to search, where to look, whom to read. Users can add their own.
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR, readJSON, writeJSON } from './config.js';
import { cleanText } from './util.js';
import { BUILTIN_DESKS } from './desks-builtin.js';

const FILE = path.join(DATA_DIR, 'desks.json');
let custom = readJSON(FILE, []);

export function listDesks() { return [...BUILTIN_DESKS.map((d) => ({ ...d, builtin: true })), ...custom]; }
export function getDesk(id) { return listDesks().find((d) => d.id === id) || listDesks()[0]; }

export function saveDesk(input) {
  const name = cleanText(input.name).slice(0, 60);
  const query = cleanText(input.query).slice(0, 200);
  if (!name || !query) throw new Error('A desk needs a name and a search.');
  const b = (input.bbox || []).map(Number);
  const bbox = b.length === 4 && b.every(Number.isFinite) && b[1] < b[3] && Math.abs(b[1]) <= 90 && Math.abs(b[3]) <= 90 && Math.abs(b[0]) <= 180 && Math.abs(b[2]) <= 180 ? b : null;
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
  const zoneOK = (z) => { try { new Intl.DateTimeFormat('en', { timeZone: z }); return true; } catch { return false; } };
  desk.clocks = (input.clocks || []).filter((c) => Array.isArray(c) && zoneOK(c[0])).map(([z, n]) => [z, cleanText(n).slice(0, 30) || z]).slice(0, 4);
  const p = input.point; if (p && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180 && zoneOK(p.zone)) desk.point = { lat: Number(p.lat), lon: Number(p.lon), zone: p.zone };
  custom = custom.filter((d) => d.id !== desk.id).concat(desk);
  writeJSON(FILE, custom);
  return desk;
}
export function deleteDesk(id) { const n = custom.length; custom = custom.filter((d) => d.id !== id); writeJSON(FILE, custom); return custom.length < n; }
