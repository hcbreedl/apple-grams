// Sanctions and restricted-party lists. Whole lists are downloaded and searched on this
// computer, so the names you check are not sent anywhere.
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from '../config.js';
import { imoValid } from '../entity.js';
import { HOST_PACING, SourceError, parseXML, complete } from '../fetcher.js';
import { deskFirst, makeItem } from '../item.js';
import { countriesIn, countryByCode } from '../places.js';
import { cleanText, fold, toISO } from '../util.js';

HOST_PACING['sanctionslistservice.ofac.treas.gov'] = 500; // no published limit; kept slow on purpose
HOST_PACING['public.govdelivery.com'] = 500;

const arr = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
const uniq = (a) => [...new Set(a.filter(Boolean))];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function fmtDate(iso) { if (!iso) return ''; const d = new Date(iso); return isNaN(d) ? '' : `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`; }
export const nf = (n) => Number(n).toLocaleString('en-US');

// ---------- list storage ----------
// Raw downloads are not cached: a block page sent with HTTP 200 would replace a good copy.
// Only a parsed and plausible list is saved, and it stays in use until a better one arrives.
const LIST_DIR = path.join(DATA_DIR, 'lists');
const FORMAT = 1;
const lists = new Map(); // id -> { records, listDate, fetchedAt, notes, index }
const running = new Map(); const lastTry = new Map(); const lastError = new Map();

function readSaved(id) {
  try { const j = JSON.parse(fs.readFileSync(path.join(LIST_DIR, `${id}.json`), 'utf8')); return j.format === FORMAT && Array.isArray(j.records) && j.records.length ? j : null; } catch { return null; }
}
async function save(id, list) {
  try {
    await fs.promises.mkdir(LIST_DIR, { recursive: true, mode: 0o700 });
    const file = path.join(LIST_DIR, `${id}.json`);
    await fs.promises.writeFile(`${file}.tmp`, JSON.stringify({ format: FORMAT, records: list.records, listDate: list.listDate, fetchedAt: list.fetchedAt, notes: list.notes }), { mode: 0o600 });
    await fs.promises.rename(`${file}.tmp`, file);
  } catch (e) { console.error(`[lists] could not save ${id}: ${e.code || e.message}`); }
}
async function refresh(def, ctx, old) {
  lastTry.set(def.id, Date.now());
  // The download is shared by every search, so it has its own time limit instead of one caller's signal.
  const signal = AbortSignal.timeout(def.timeout || 120000);
  const fetchOpts = { signal, timeout: def.timeout || 120000, noStore: true, ttl: 0, staleFor: 0, maxBytes: def.maxBytes || 60_000_000 };
  const got = await def.download(ctx, fetchOpts);
  if (!got.records?.length) throw new SourceError(`${def.label} arrived empty or in a new format.`, 'bad-data');
  if (old && got.records.length < old.records.length * 0.5) throw new SourceError(`The new copy of ${def.label} has only ${nf(got.records.length)} entries, down from ${nf(old.records.length)}. It looks incomplete.`, 'bad-data');
  const list = { records: got.records, listDate: got.listDate || null, fetchedAt: new Date().toISOString(), notes: got.notes || [] };
  lists.set(def.id, list); lastError.delete(def.id);
  await save(def.id, list);
  return list;
}
function waitFor(promise, ms, signal) {
  return new Promise((resolve, reject) => {
    const late = () => reject(new SourceError('The list is still downloading. Try again in a minute.', 'timeout'));
    const t = setTimeout(late, ms);
    signal?.addEventListener('abort', late, { once: true });
    promise.then(resolve, reject).finally(() => { clearTimeout(t); signal?.removeEventListener('abort', late); });
    if (signal?.aborted) late();
  });
}
/**
 * def: { id, label, ttl (seconds), timeout, maxBytes, download(ctx, fetchOpts) → { records, listDate, notes } }
 * Returns the list with `stale` and `error` set when an older copy had to stand in.
 */
export async function loadList(def, ctx) {
  if (!lists.has(def.id)) { const saved = readSaved(def.id); if (saved) lists.set(def.id, saved); }
  const old = lists.get(def.id) || null;
  const age = old ? Date.now() - Date.parse(old.fetchedAt) : Infinity;
  if (age < def.ttl * 1000) return { ...old, stale: false, error: null };
  if (old && !running.has(def.id) && Date.now() - (lastTry.get(def.id) || 0) < 600e3) return { ...old, stale: true, error: lastError.get(def.id) || null };
  if (!running.has(def.id)) {
    const job = refresh(def, ctx, old).catch((e) => { lastError.set(def.id, e.message); throw e; }).finally(() => running.delete(def.id));
    job.catch(() => {}); // a caller may have stopped waiting
    running.set(def.id, job);
  }
  try { return { ...(await waitFor(running.get(def.id), old ? 25000 : (def.timeout || 120000) + 5000, ctx.signal)), stale: false, error: null }; } catch (e) {
    if (old) return { ...old, stale: true, error: e.message };
    throw e;
  }
}
function indexOf(def, list) {
  const held = lists.get(def.id);
  if (held && held.records === list.records) { held.index ||= buildIndex(held.records); return held.index; }
  return buildIndex(list.records);
}

// ---------- text ----------
export function decodeText(buffer) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buffer); } catch { return new TextDecoder('windows-1252').decode(buffer); }
}
/** RFC 4180 CSV: quotes, doubled quotes, line breaks inside quotes. */
export function parseCSV(text) {
  const rows = []; let row = []; let cell = ''; let quoted = false;
  const s = String(text ?? '').replace(/^\ufeff/, '').replace(/\u001a/g, '');
  const endRow = () => { row.push(cell); cell = ''; if (row.length > 1 || row[0].trim()) rows.push(row); row = []; };
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (quoted) { if (c !== '"') cell += c; else if (s[i + 1] === '"') { cell += '"'; i += 1; } else quoted = false; } else if (c === '"' && !cell.trim()) { quoted = true; cell = ''; } else if (c === ',') { row.push(cell); cell = ''; } else if (c === '\n') endRow(); else if (c !== '\r') cell += c;
  }
  if (cell || row.length) endRow();
  return rows;
}
export function parseCSVObjects(text, mustHave) {
  const rows = parseCSV(text);
  const at = rows.slice(0, 10).findIndex((r) => mustHave.every((h) => r.some((c) => c.trim() === h)));
  if (at < 0) throw new SourceError('The list has no recognisable column names. Its format may have changed.', 'bad-data');
  const head = rows[at].map((h) => h.trim());
  return { banner: rows.slice(0, at).flat().join(' '), rows: rows.slice(at + 1).map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()]))) };
}
/** Finds a calendar date in free text such as "Report Date: 18-Dec-2026". Day comes first in UK dates. */
export function dateInText(text) {
  const s = String(text ?? ''); let m;
  if ((m = s.match(/(\d{4})-(\d{2})-(\d{2})/))) return toISO(m[0]);
  if ((m = s.match(/(\d{1,2})[ -]([A-Za-z]{3})[a-z]*[ -](\d{4})/))) { const mo = MONTHS.findIndex((x) => x.toLowerCase() === m[2].toLowerCase()); return mo < 0 ? null : toISO(`${m[3]}-${String(mo + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}`); }
  if ((m = s.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/))) return toISO(`${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`);
  return null;
}

// ---------- names ----------
const JOINERS = new Set(['the', 'of', 'and', 'for', 'de', 'del', 'la', 'las', 'el', 'los', 'y', 'e', 'al', 'bin', 'ibn', 'abu', 'mr', 'mrs', 'dr', 'mv', 'mt', 'sa', 'sas', 'srl', 'ltd', 'llc', 'llp', 'inc', 'corp', 'co', 'cv', 'rl', 'bv', 'nv', 'ag', 'gmbh', 'plc', 'limited', 'company', 'corporation', 'incorporated', 'sociedad', 'anonima', 'cia', 'ooo', 'oao', 'pjsc', 'jsc', 'fze', 'pte', 'pty']);
const GENERIC = new Set(['bank', 'banco', 'group', 'grupo', 'holding', 'holdings', 'international', 'internacional', 'trading', 'shipping', 'maritime', 'marine', 'navigation', 'services', 'service', 'servicios', 'industries', 'industry', 'enterprise', 'enterprises', 'empresa', 'compania', 'corporacion', 'general', 'national', 'nacional', 'hotel', 'hostal', 'villa', 'casa', 'resort', 'marina', 'tours', 'investment', 'investments', 'import', 'export', 'logistics', 'technology', 'technologies', 'development', 'management', 'global', 'cuba', 'cuban', 'cubana', 'iran', 'syria', 'russia', 'havana', 'habana', 'tanker', 'ship', 'vessel', 'foundation', 'fundacion', 'association', 'ministry', 'ministerio', 'state', 'united']);
const weight = (t) => (JOINERS.has(t) ? 0.1 : GENERIC.has(t) ? 0.4 : t.length === 1 || /^\d+$/.test(t) ? 0.35 : 1);
/** "RAMÍREZ S.A." → ["ramirez", "sa"]. Accents, dots and apostrophes do not matter; order does not matter later. */
export function nameTokens(name) { return fold(name).replace(/[.'’`´ʼ]/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean); }

function distance(a, b, max) { // edits, counting two swapped letters as one
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let p2 = []; let p1 = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i]; let best = i;
    for (let j = 1; j <= b.length; j += 1) {
      const same = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(p1[j] + 1, row[j - 1] + 1, p1[j - 1] + same);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, p2[j - 2] + 1);
      row[j] = v; if (v < best) best = v;
    }
    if (best > max) return max + 1;
    p2 = p1; p1 = row;
  }
  return p1[b.length];
}
/** How alike two words are: 1 is equal, 0 is different. Short words and numbers must be equal. */
export function wordLikeness(a, b) {
  if (a === b) return 1;
  const n = Math.min(a.length, b.length);
  if (n < 5 || /\d/.test(a + b)) return 0;
  const d = distance(a, b, n >= 9 ? 2 : 1);
  if (d === 1) return n >= 7 ? 0.88 : 0.75;
  return d === 2 && n >= 9 ? 0.75 : 0;
}
function scoreTokens(q, c) {
  if (!q.length || !c.length) return 0;
  const used = new Set(); let hitQ = 0; let hitC = 0; let sure = false;
  const sum = (ts) => ts.reduce((n, t) => n + weight(t), 0);
  for (const t of [...q].sort((x, y) => weight(y) - weight(x))) {
    let best = 0; let at = -1;
    c.forEach((x, i) => { if (!used.has(i)) { const s = wordLikeness(t, x); if (s > best) { best = s; at = i; } } });
    if (at < 0) continue;
    used.add(at); hitQ += weight(t) * best; hitC += weight(c[at]) * best;
    if (best === 1 && weight(t) >= 0.35) sure = true;
  }
  const coverQ = hitQ / sum(q); const coverC = hitC / sum(c);
  if (!sure && coverQ < 0.86) return 0; // nothing but near misses
  // One-word names are weak evidence: many ships and people share them. A name never scores 1.
  return 0.95 * coverQ * (0.55 + 0.45 * coverC) * (q.filter((t) => !JOINERS.has(t)).length > 1 ? 1 : 0.8);
}
const spellings = (name) => { const a = nameTokens(name); return /\p{L}-\p{L}/u.test(name) ? [a, nameTokens(String(name).replace(/(?<=\p{L})-(?=\p{L})/gu, ''))] : [a]; };
/** 0 to 0.95. Word order, accents and hyphens do not matter. */
export function nameScore(a, b) { let best = 0; for (const x of spellings(a)) for (const y of spellings(b)) best = Math.max(best, scoreTokens(x, y)); return Math.round(best * 100) / 100; }

// ---------- identifiers ----------
const bare = (s) => String(s ?? '').toUpperCase().replace(/[^\p{L}\p{N}]/gu, '');
const walletKey = (s) => (/^(0x|bc1)/i.test(s) ? String(s).toLowerCase() : String(s)); // other formats are case-sensitive
const ID_KEYS = { wallet: walletKey };
const idKey = (t, v) => `${t}:${(ID_KEYS[t] || bare)(v)}`;
const ID_NAMES = { imo: 'IMO number', imoco: 'IMO company number', mmsi: 'MMSI', wallet: 'Wallet address', reg: 'Tail number', hex: 'Transponder code', lei: 'LEI', doc: 'ID number' };
const WALLET = /\b(0x[0-9a-fA-F]{40}|bc1[a-z0-9]{25,62}|T[1-9A-HJ-NP-Za-km-z]{33}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})\b/g;

/** Splits a question into exact identifiers and the name that is left. */
export function readQuery(q) {
  const ids = []; const add = (t, v) => { if (v && !ids.some((i) => i.t === t && i.v === v)) ids.push({ t, v }); };
  let name = String(q.ids?.name ?? (['person', 'company', 'vessel', 'aircraft', 'topic'].includes(q.type) && !Object.keys(q.ids || {}).length ? q.text : '') ?? '');
  for (const t of ['imo', 'mmsi', 'wallet', 'reg', 'hex', 'lei']) add(t, q.ids?.[t]);
  const take = (re, t, ok = () => true) => { name = name.replace(re, (m, v) => { if (!ok(v)) return m; add(t, v); return ' '; }); };
  take(/\bIMO\s*(?:no\.?|number|#)?\s*:?\s*(\d{7})\b/gi, 'imo'); take(/\bMMSI\s*:?\s*(\d{9})\b/gi, 'mmsi');
  if (q.type === 'vessel') take(/\b(\d{7})\b/g, 'imo', imoValid);
  take(WALLET, 'wallet');
  take(/\b(?:passport|cedula|cédula|national id|tax id|registration|company|id)\s*(?:no\.?|number|#)?\s*:?\s*([A-Z0-9][A-Z0-9/-]*\d[A-Z0-9/-]*)/gi, 'doc', (v) => bare(v).length >= 5);
  name = name.replace(/\s+/g, ' ').trim();
  if (q.type === 'aircraft' && name) { add('reg', name); name = ''; }
  if (['person', 'company'].includes(q.type) && /^\S*\d\S*$/.test(name) && bare(name).length >= 6) add('doc', name); // could be an ID number or a name such as 7-Eleven, so both are checked
  return { ids, name };
}

// ---------- the matcher ----------
/** record: { id, list, name, aliases:[{n,weak}], type, programs:[], ids:[{t,v,label,country}], … } */
export function buildIndex(records) {
  const byId = new Map(); const names = []; const words = new Map();
  const push = (m, k, v) => { const l = m.get(k); if (l) l.push(v); else m.set(k, [v]); };
  records.forEach((r) => {
    for (const i of r.ids || []) push(byId, idKey(i.t, i.v), { r, i });
    for (const [n, weak] of [[r.name, false], ...(r.aliases || []).map((a) => [a.n, a.weak])]) {
      for (const tokens of spellings(n)) { const at = names.push({ r, n, weak, tokens }) - 1; for (const t of new Set(tokens)) push(words, t, at); }
    }
  });
  return { records, byId, names, words };
}
export const NAME_FLOOR = 0.55;
/** Exact identifiers first (score 1), then names (always below 1). */
export function matchList(index, { ids = [], name = '', type = null }) {
  const hits = new Map(); let otherShip = 0; const otherTypes = new Map();
  for (const want of ids) for (const { r, i } of index.byId.get(idKey(want.t, want.v)) || []) if (!hits.has(r)) hits.set(r, { record: r, score: 1, by: 'identifier', id: i });
  const imos = ids.filter((i) => i.t === 'imo').map((i) => bare(i.v));
  const queries = spellings(name).filter((t) => t.length);
  if (queries.length) {
    const candidates = new Set();
    for (const t of new Set(queries.flat())) {
      if (weight(t) < 0.35) continue;
      for (const at of index.words.get(t) || []) candidates.add(at);
      if (t.length >= 5) for (const [w, ats] of index.words) if (w !== t && Math.abs(w.length - t.length) <= 2 && wordLikeness(t, w)) for (const at of ats) candidates.add(at);
    }
    const best = new Map();
    for (const at of candidates) {
      const c = index.names[at]; let s = 0;
      for (const q of queries) s = Math.max(s, scoreTokens(q, c.tokens));
      if (c.weak) s *= 0.85;
      s = Math.round(s * 100) / 100;
      if (s >= NAME_FLOOR && (!best.has(c.r) || best.get(c.r).score < s)) best.set(c.r, { record: c.r, score: s, by: 'name', matched: c.n, weak: Boolean(c.weak) });
    }
    for (const [r, hit] of best) {
      if (hits.has(r)) continue;
      if (type && r.type && r.type !== type) { otherTypes.set(r.type, (otherTypes.get(r.type) || 0) + 1); continue; }
      const own = (r.ids || []).filter((i) => i.t === 'imo').map((i) => bare(i.v));
      if (imos.length && own.length && !own.some((i) => imos.includes(i))) { otherShip += 1; continue; } // an IMO number stays with one hull for life
      hits.set(r, hit);
    }
  }
  return { hits: [...hits.values()].sort((a, b) => b.score - a.score || a.record.name.localeCompare(b.record.name)), otherShip, otherTypes };
}

// ---------- results ----------
const TYPE_LABEL = { person: 'Person', company: 'Company or organisation', vessel: 'Ship', aircraft: 'Aircraft' };
const PLURAL = { person: ['person', 'people'], company: ['organisation', 'organisations'], vessel: ['ship', 'ships'], aircraft: ['aircraft', 'aircraft'] };
const some = (list, n = 6) => (list.length > n ? `${list.slice(0, n).join('; ')}; and ${list.length - n} more` : list.join('; '));
const idText = (i) => `${i.label || ID_NAMES[i.t]}: ${i.v}${i.country ? ` (${i.country})` : ''}`;

const sentence = (l) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0]);
function compareAdvice(r) {
  const imo = (r.ids || []).find((i) => i.t === 'imo'); const docs = (r.ids || []).filter((i) => i.t === 'doc');
  if (r.type === 'vessel') return imo ? `Many ships share a name. Compare the IMO number: this one is ${imo.v}.` : 'Many ships share a name, and the list gives no IMO number here. Compare flag, owner and call sign.';
  if (r.type === 'person') {
    const see = [r.dob?.length ? `date of birth (${some(r.dob, 2)})` : '', r.nationality?.length ? `nationality (${some(r.nationality, 2)})` : '', docs.length ? 'ID numbers' : ''].filter(Boolean);
    return `People share names. ${see.length ? `Compare the ${sentence(see)}.` : 'The list gives no date of birth or ID number here, so confirm with another source.'}`;
  }
  const see = [r.address?.length ? 'address' : '', docs.length ? 'registration number' : '', r.country ? `country (${r.country})` : ''].filter(Boolean);
  return `${r.type ? 'Organisations share names' : 'Names repeat'}. ${see.length ? `Compare the ${sentence(see)}.` : 'The list gives no address or registration number here, so confirm with another source.'}`;
}
export function hitItem(connector, hit, list) {
  const r = hit.record; const isId = hit.by === 'identifier'; const others = (r.aliases || []).map((a) => a.n).filter((n) => n !== r.name);
  const what = TYPE_LABEL[r.type];
  return makeItem(connector, {
    kind: 'match', key: `${r.list}:${r.id}`, url: r.url, score: hit.score, severity: isId ? 'warning' : null,
    title: isId ? `Identifier match: ${hit.id.label || ID_NAMES[hit.id.t]} ${hit.id.v} is on the ${r.list} as ${r.name}` : `Possible match: ${r.name} (${r.list})`,
    summary: [what && `${what} on the ${r.list}.`, !isId && hit.matched !== r.name && `Matched the ${hit.weak ? 'weak ' : ''}alias “${hit.matched}”.`, r.position, r.reason].filter(Boolean).join(' '),
    time: r.listed || null, timeKind: 'listed',
    facts: [
      ['List', r.list], ['Programme', (r.programs || []).join(', ')], ['Type', what || 'Not stated in the list'],
      ['Matched on', isId ? `${ID_NAMES[hit.id.t]} (exact)` : `Name only${hit.weak ? ' (weak alias)' : ''}`],
      ['Also known as', some(others)], ['Identifiers', some((r.ids || []).map(idText), 8)],
      ['Date of birth', some(r.dob || [])], ['Nationality', some(r.nationality || [])], ['Flag', r.flag], ['Owner', r.owner], ['Ship type', r.shipType], ['Call sign', r.callSign],
      ['Address', r.type === 'person' ? '' : some(r.address || [], 3)], ['Country', r.country], ['Linked to', some(r.linked || [])], ...(r.facts || []),
      ['List date', list.listDate ? fmtDate(list.listDate) : `Not stated. Copy downloaded ${fmtDate(list.fetchedAt)}`],
    ],
    caution: isId ? (hit.id.t === 'doc' ? `ID numbers can repeat between countries and document types. ${hit.id.country ? `This one is from ${hit.id.country}. ` : ''}Compare the name and other details.` : null) : compareAdvice(r),
  }, list);
}
const dated = (def, l) => `${def.label} ${l.listDate ? `dated ${fmtDate(l.listDate)}` : `downloaded ${fmtDate(l.fetchedAt)}`}`;
const LIMIT = 25;

export async function searchLists(connector, defs, q, ctx, { onZero = '' } = {}) {
  const wanted = readQuery(q);
  const type = ['person', 'company', 'vessel', 'aircraft'].includes(q.type) ? q.type : null;
  const settled = await Promise.allSettled(defs.map((d) => loadList(d, ctx)));
  const good = settled.map((s, i) => ({ def: defs[i], list: s.value })).filter((x) => x.list);
  if (!good.length) throw settled[0].reason;
  const found = []; let otherShip = 0; const otherTypes = new Map();
  for (const { def, list } of good) {
    const m = matchList(indexOf(def, list), { ...wanted, type });
    found.push(...m.hits.map((hit) => ({ hit, list }))); otherShip += m.otherShip;
    for (const [t, n] of m.otherTypes) otherTypes.set(t, (otherTypes.get(t) || 0) + n);
  }
  found.sort((a, b) => b.hit.score - a.hit.score);
  const names = good.map(({ def, list }) => dated(def, list)).join(' and ');
  const note = [found.length ? `Checked ${names}.` : `No match in ${names}. That does not prove ${wanted.name ? 'the name' : 'it'} is clear.`];
  if (!found.length && onZero) note.push(onZero);
  if (found.length > LIMIT) note.push(`Showing the ${LIMIT} closest of ${nf(found.length)}.`);
  if (q.ids?.imo && q.ids.imoOk === false) note.push('This IMO number fails its check digit, so it may be mistyped.');
  else if (q.type === 'vessel' && !wanted.ids.length) note.push('Search by IMO number for a firm answer.');
  if (type === 'person' && nameTokens(wanted.name).length === 1) note.push('Add a first name. A single surname is too common to check.');
  if (otherShip) note.push(`${otherShip} listed ${otherShip === 1 ? 'ship has a similar name but a different IMO number and was' : 'ships have similar names but different IMO numbers and were'} left out.`);
  if (otherTypes.size) note.push(`Similar names of another type are listed too: ${[...otherTypes].map(([t, n]) => `${n} ${PLURAL[t][n === 1 ? 0 : 1]}`).join(', ')}. Change the type to see them.`);
  settled.forEach((s, i) => { if (s.reason) note.push(`${defs[i].label.replace(/^the /, 'The ')} could not be checked: ${s.reason.message}`); });
  for (const { def, list } of good) {
    if (list.stale) note.push(`${def.label.replace(/^the /, 'The ')} could not be refreshed, so a copy saved ${fmtDate(list.fetchedAt)} was used.${list.error ? ` ${list.error}` : ''}`);
    note.push(...(list.notes || []));
  }
  const broken = settled.find((s) => s.reason);
  if (broken) complete(found, note.filter(Boolean), broken.reason); // a list that did not load leaves "no match" unproven
  return { items: found.slice(0, LIMIT).map(({ hit, list }) => hitItem(connector, hit, list)), note: note.join(' '), total: found.length, stale: good.some((g) => g.list.stale) };
}

// ---------- OFAC ----------
const PRIVATE = /^(alt\. )?(SSN|Telephone|Phone|Fax|Email|Credit|Bank Account|Driver)/i;
const DOC = /^(Passport|[^\d;]*?(?:No\.?|Number|#|ID|Code|R\.F\.C\.|RFC|C\.U\.R\.P\.|D\.N\.I\.|SWIFT\/BIC))\s+(.+?)(?:\s+\(([^)]+)\))?(?:\s+(?:issued|expires)\b.*)?$/;
/** Splits OFAC's remarks text into fields. Phone numbers, email addresses and social security numbers are dropped. */
export function parseRemarks(text, type) {
  const out = { ids: [], dob: [], nationality: [], linked: [], aliases: [], rest: [] };
  for (let p of String(text ?? '').split(/;\s*/)) {
    p = p.trim().replace(/\.$/, ''); let m;
    if (!p || p === '-0-' || PRIVATE.test(p)) continue;
    p = p.replace(/^alt\. /, '');
    if ((m = p.match(/^DOB (.+)$/))) out.dob.push(m[1]);
    else if ((m = p.match(/^(?:nationality|citizen) (.+)$/))) out.nationality.push(m[1]);
    else if ((m = p.match(/^Linked To: (.+)$/))) out.linked.push(m[1]);
    else if ((m = p.match(/^(?:a|f|n)\.k\.a\. '(.+)'$/))) out.aliases.push({ n: m[1], weak: true }); // OFAC lists weak aliases in the remarks
    else if ((m = p.match(/\bIMO (\d{7})\b/))) out.ids.push({ t: type === 'vessel' ? 'imo' : 'imoco', v: m[1], label: type === 'vessel' ? 'IMO' : 'IMO company number' });
    else if ((m = p.match(/^MMSI (\d{9})/))) out.ids.push({ t: 'mmsi', v: m[1], label: 'MMSI' });
    else if ((m = p.match(/^Digital Currency Address - (\S+) (\S+)/))) out.ids.push({ t: 'wallet', v: m[2], label: `${m[1]} address` });
    else if ((m = p.match(/^(Previous )?Aircraft Tail Number (\S+)/))) out.ids.push({ t: 'reg', v: m[2], label: m[1] ? 'Previous tail number' : 'Tail number' });
    else if ((m = p.match(/^Aircraft Mode S Transponder Code ([0-9A-F]{6})\b/i))) out.ids.push({ t: 'hex', v: m[1], label: 'Transponder code' });
    else if (/^Aircraft /.test(p)) out.rest.push(p);
    else if ((m = p.match(/\b([A-Z0-9]{18}\d{2})\b/)) && /Legal Entity|LEI/i.test(p)) out.ids.push({ t: 'lei', v: m[1], label: 'LEI' });
    else if (!/^POB /.test(p) && (m = p.match(DOC)) && /\d/.test(m[2]) && m[2].length <= 40) out.ids.push({ t: 'doc', v: m[2].replace(/^(?:(?:No\.?|Number|Card|#):?\s+)+/i, ''), label: m[1].replace(/\s*(No\.?|#|Number)$/, '').trim() || 'ID number', country: m[3] || null });
    else out.rest.push(p);
  }
  return out;
}
const none = (v) => { const s = String(v ?? '').trim(); return s === '-0-' ? '' : s; };
/** OFAC's CSV files have no header row. Column order: ofac.treasury.gov “SDN list data formats”. */
export function parseOFAC({ main, alt = '', add = '', comments = '' }, listName) {
  const rows = parseCSV(main);
  if (!rows.length || !rows.slice(0, 5).every((r) => r.length >= 12 && /^\d+$/.test(r[0].trim()))) throw new SourceError('The OFAC file is not in the expected format.', 'bad-data');
  const group = (text) => { const m = new Map(); for (const r of parseCSV(text)) { const k = r[0].trim(); if (!/^\d+$/.test(k)) continue; if (!m.has(k)) m.set(k, []); m.get(k).push(r); } return m; };
  const alts = group(alt); const adds = group(add); const more = group(comments);
  return rows.filter((r) => r.length >= 12 && /^\d+$/.test(r[0].trim())).map((r) => {
    const id = r[0].trim(); const kind = none(r[2]).toLowerCase(); const type = kind === 'individual' ? 'person' : kind === 'vessel' || kind === 'aircraft' ? kind : 'company';
    const x = parseRemarks([none(r[11]) && r[11], ...(more.get(id) || []).map((c) => none(c[1]) && c[1])].join(''), type); // long remarks are cut mid-sentence and carry on in the other file
    const places = adds.get(id) || []; const name = none(r[1]);
    if (type === 'aircraft') x.ids.unshift({ t: 'reg', v: name, label: 'Tail number' });
    return {
      id, list: listName, name, type, url: `https://sanctionssearch.ofac.treas.gov/Details.aspx?id=${id}`,
      aliases: [...(alts.get(id) || []).map((a) => ({ n: none(a[3]) })), ...x.aliases].filter((a) => a.n),
      programs: none(r[3]).split(/\]\s*\[/).map((s) => s.replace(/[[\]]/g, '').trim()).filter(Boolean),
      ids: x.ids, dob: x.dob, nationality: uniq(x.nationality), linked: uniq(x.linked), position: none(r[4]),
      flag: none(r[9]), owner: none(r[10]), shipType: none(r[6]), callSign: none(r[5]),
      address: type === 'person' ? [] : uniq(places.map((a) => [none(a[2]), none(a[3]), none(a[4])].filter(Boolean).join(', '))), country: uniq(places.map((a) => none(a[4]))).join(', '),
      reason: type === 'aircraft' ? x.rest.filter((s) => /^Aircraft (Model|Operator)/.test(s)).join('. ') : '',
    };
  });
}
const OFAC = 'https://sanctionslistservice.ofac.treas.gov/api/PublicationPreview/exports/';
const lastModified = (r) => toISO(r?.headers?.['last-modified']);
function ofacList(id, label, listName, files) {
  return {
    id, label, ttl: 6 * 3600, timeout: 90000,
    async download(ctx, o) {
      const [main, ...rest] = await Promise.allSettled(files.map((f) => ctx.get(OFAC + f, o)));
      if (main.status === 'rejected') throw main.reason;
      const [alt, add, comments] = rest.map((r) => (r.status === 'fulfilled' ? decodeText(r.value.body) : ''));
      const notes = [];
      if (rest[0].status === 'rejected') throw new SourceError('OFAC’s alias file could not be downloaded, so names cannot be checked fully.', rest[0].reason.kind || 'error');
      if (rest[1].status === 'rejected') notes.push('OFAC’s address file is missing, so an entry shown without an address may have one.');
      if (rest[2].status === 'rejected') notes.push('OFAC’s overflow file is missing, so a few identifiers may not be checked.');
      return { records: parseOFAC({ main: decodeText(main.value.body), alt, add, comments }, listName), listDate: lastModified(main.value), notes };
    },
  };
}
export const OFAC_SDN = ofacList('ofac-sdn', 'the OFAC SDN list', 'OFAC SDN list', ['sdn.csv', 'alt.csv', 'add.csv', 'sdn_comments.csv']);
export const OFAC_CONS = ofacList('ofac-cons', 'the OFAC consolidated list', 'OFAC consolidated (non-SDN) list', ['CONS_PRIM.CSV', 'CONS_ALT.CSV', 'CONS_ADD.CSV', 'CONS_COMMENTS.CSV']);

// ---------- US Consolidated Screening List (export controls) ----------
const EMPTY_ADDRESS = /\{\s*(?:"(?:address|city|state|postal_code|country)"\s*:\s*(?:""|null)\s*,?\s*){1,5}\}/g;
/** The file has been over 100 MB since November 2026 because one row holds about a million blank addresses. They are removed in pieces before parsing. */
export function dropBlankAddresses(buffer, step = 4_000_000) {
  const dec = new TextDecoder(); const out = []; let held = '';
  for (let i = 0; i < buffer.length; i += step) {
    held = (held + dec.decode(buffer.subarray(i, i + step), { stream: true })).replace(EMPTY_ADDRESS, 'null');
    const cut = Math.max(0, held.length - 4096); out.push(held.slice(0, cut)); held = held.slice(cut);
  }
  out.push((held + dec.decode()).replace(EMPTY_ADDRESS, 'null'));
  return out.join('');
}
const usDate = (v) => { const m = String(v ?? '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); return m ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : (String(v ?? '').match(/^\d{4}-\d{2}-\d{2}/) || [null])[0]; };
export function parseCSL(json, now = Date.now()) {
  if (!Array.isArray(json?.results)) throw new SourceError('The screening list is not in the expected format.', 'bad-data');
  const today = new Date(now).toISOString().slice(0, 10);
  const dates = (json.sources_used || []).filter((s) => !/Treasury/.test(s.source || '')).map((s) => toISO(s.source_last_updated)).filter(Boolean).sort();
  const records = json.results.filter((r) => r?.name?.trim() && r.source && !/Treasury/.test(r.source) && !(usDate(r.end_date) && usDate(r.end_date) < today)).map((r) => {
    const places = (r.addresses || []).filter(Boolean); const cc = uniq([...places.map((a) => a.country), r.country]);
    const type = { individual: 'person', entity: 'company', vessel: 'vessel', aircraft: 'aircraft' }[String(r.type || '').toLowerCase()] || null;
    return {
      id: String(r.id || `${r.name}|${r.start_date || ''}`), list: r.source.replace(/ - .*/, ''), name: cleanText(r.name), type, url: r.source_list_url || r.source_information_url || null,
      aliases: arr(r.alt_names).filter((n) => typeof n === 'string' && n.trim()).map((n) => ({ n: cleanText(n) })),
      programs: arr(r.programs), ids: arr(r.ids).filter((i) => i?.number).map((i) => ({ t: 'doc', v: String(i.number), label: i.type || 'ID number', country: i.country || null })),
      dob: arr(r.dates_of_birth), nationality: arr(r.nationalities), listed: usDate(r.start_date),
      address: uniq(places.map((a) => [a.address, a.city, a.country].filter(Boolean).join(', '))), country: cc.map((c) => countryByCode(c)?.name || c).join(', '),
      facts: [['Licence rule', r.license_requirement], ['Licence policy', r.license_policy], ['Federal Register notice', r.federal_register_notice], ['Ends', usDate(r.end_date) ? fmtDate(usDate(r.end_date)) : '']],
    };
  });
  return { records, listDate: dates.at(-1) || null };
}
export const CSL = {
  id: 'us-csl', label: 'the US export screening lists', ttl: 24 * 3600, timeout: 240000, maxBytes: 260_000_000,
  async download(ctx, o) {
    const r = await ctx.get('https://data.trade.gov/downloadable_consolidated_screening_list/v1/consolidated.json', { ...o, retries: 0 });
    let json; try { json = JSON.parse(dropBlankAddresses(r.body)); } catch { throw new SourceError('The screening list could not be read. Its format may have changed.', 'bad-data'); }
    return parseCSL(json);
  },
};

// ---------- UK ----------
export function parseUK(text) {
  const { banner, rows } = parseCSVObjects(text, ['Unique ID', 'Name 6']);
  const by = new Map();
  for (const r of rows) {
    const id = r['Unique ID']; if (!id) continue;
    const name = [1, 2, 3, 4, 5, 6].map((n) => r[`Name ${n}`]).filter(Boolean).join(' ');
    const t = (r['Designation Type'] || r['Individual, Entity, Ship'] || '').toLowerCase();
    if (!by.has(id)) by.set(id, { id, list: 'UK Sanctions List', name: '', aliases: [], type: { individual: 'person', entity: 'company', ship: 'vessel' }[t] || null, url: 'https://www.gov.uk/government/publications/the-uk-sanctions-list', programs: [], ids: [], dob: [], nationality: [], address: [], linked: [], facts: [['UK reference', id]], listed: null });
    const e = by.get(id); const id_ = (t2, v, label) => { for (const x of String(v || '').split('|').map((s) => s.trim())) if (x && !e.ids.some((i) => i.t === t2 && i.v === x)) e.ids.push({ t: t2, v: x, label }); };
    const primary = /primary name$/i.test(r['Name type'] || '') && !/variation/i.test(r['Name type']);
    if (name) { if (primary && !e.name) e.name = name; else if (name !== e.name && !e.aliases.some((a) => a.n === name)) e.aliases.push({ n: name, weak: /low/i.test(r['Alias strength'] || '') }); }
    const local = r['Name non-latin script']; if (local && !e.aliases.some((a) => a.n === local)) e.aliases.push({ n: local });
    e.programs = uniq([...e.programs, r['Regime Name']]);
    const imo = String(r['IMO number'] || '').match(/\d{7}/g) || []; for (const n of imo) id_('imo', n, 'IMO');
    id_('doc', r['Passport number'], 'Passport'); id_('doc', r['National Identifier number'], 'National ID'); id_('doc', r['Business registration number (s)'], 'Registration');
    for (const w of String(r['Other Information'] || '').match(WALLET) || []) id_('wallet', w, 'Wallet address');
    e.dob = uniq([...e.dob, r['D.O.B']]); e.nationality = uniq([...e.nationality, ...String(r['Nationality(/ies)'] || '').split('|').map((s) => s.trim())]);
    e.position ||= cleanText(r.Position); e.flag ||= r['Current believed flag of ship'] || ''; e.owner ||= r['Current owner/operator (s)'] || ''; e.shipType ||= r['Type of ship'] || '';
    e.country ||= r['Address Country'] || ''; e.linked = uniq([...e.linked, r['Parent company']]);
    e.address = uniq([...e.address, [1, 2, 3, 4, 5, 6].map((n) => r[`Address Line ${n}`]).concat(r['Address Country']).filter(Boolean).join(', ')]);
    const d = dateInText(r['Date Designated']); if (d && (!e.listed || d < e.listed)) e.listed = d;
  }
  const records = [...by.values()].map((e) => { if (!e.name && e.aliases.length) e.name = e.aliases.shift().n; return { ...e, listed: e.listed?.slice(0, 10) || null }; }).filter((e) => e.name);
  return { records, listDate: dateInText(banner) };
}
export const UK = {
  id: 'uk-list', label: 'the UK Sanctions List', ttl: 12 * 3600, timeout: 120000, maxBytes: 90_000_000,
  async download(ctx, o) { const r = await ctx.get('https://sanctionslist.fcdo.gov.uk/docs/UK-Sanctions-List.csv', o); const p = parseUK(decodeText(r.body)); return { ...p, listDate: p.listDate || lastModified(r) }; },
};

// ---------- UN ----------
export function parseUN(doc) {
  const root = doc?.CONSOLIDATED_LIST; if (!root) throw new SourceError('The UN list is not in the expected format.', 'bad-data');
  const t = (v) => cleanText(typeof v === 'object' && v ? v['#text'] ?? '' : v ?? ''); const values = (v) => arr(v?.VALUE).map(t).filter(Boolean);
  const make = (n, type) => {
    const p = type === 'person' ? 'INDIVIDUAL' : 'ENTITY';
    const docs = arr(n.INDIVIDUAL_DOCUMENT).map((d) => ({ t: 'doc', v: t(d.NUMBER), label: t(d.TYPE_OF_DOCUMENT) || 'ID number', country: t(d.ISSUING_COUNTRY) || t(d.COUNTRY_OF_ISSUE) || null })).filter((d) => d.v);
    const imo = [...t(n.COMMENTS1).matchAll(/\bIMO(?: number)?:?\s*(\d{7})\b/gi)].map((m) => ({ t: 'imo', v: m[1], label: 'IMO' }));
    return {
      id: t(n.REFERENCE_NUMBER) || t(n.DATAID), list: 'UN Security Council list', type, url: 'https://main.un.org/securitycouncil/en/content/un-sc-consolidated-list',
      name: [n.FIRST_NAME, n.SECOND_NAME, n.THIRD_NAME, n.FOURTH_NAME].map(t).filter(Boolean).join(' '),
      aliases: [...arr(n[`${p}_ALIAS`]).flatMap((a) => t(a.ALIAS_NAME).split('; ').filter(Boolean).map((x) => ({ n: x, weak: /low/i.test(t(a.QUALITY)) }))), ...(t(n.NAME_ORIGINAL_SCRIPT) ? [{ n: t(n.NAME_ORIGINAL_SCRIPT) }] : [])],
      programs: [t(n.UN_LIST_TYPE)].filter(Boolean), ids: [...docs, ...imo], dob: uniq(arr(n.INDIVIDUAL_DATE_OF_BIRTH).map((d) => { const v = t(d.DATE) || t(d.YEAR) || [t(d.FROM_YEAR), t(d.TO_YEAR)].filter(Boolean).join(' to '); return v && /APPROX/i.test(t(d.TYPE_OF_DATE)) ? `about ${v}` : v; })), nationality: values(n.NATIONALITY), position: values(n.DESIGNATION).join('; ').slice(0, 300),
      address: type === 'person' ? [] : uniq(arr(n.ENTITY_ADDRESS).map((a) => [t(a.STREET), t(a.CITY), t(a.COUNTRY)].filter(Boolean).join(', '))), country: uniq(arr(n[`${p}_ADDRESS`]).map((a) => t(a.COUNTRY))).join(', '),
      listed: (t(n.LISTED_ON).match(/^\d{4}-\d{2}-\d{2}/) || [null])[0], facts: [['UN reference', t(n.REFERENCE_NUMBER)], ['Last changed', fmtDate(values(n.LAST_DAY_UPDATED).sort().at(-1) || '')]],
    };
  };
  return { records: [...arr(root.INDIVIDUALS?.INDIVIDUAL).map((n) => make(n, 'person')), ...arr(root.ENTITIES?.ENTITY).map((n) => make(n, 'company'))].filter((r) => r.name), listDate: toISO(root['@dateGenerated']) };
}
export const UN = {
  id: 'un-list', label: 'the UN Security Council list', ttl: 12 * 3600, timeout: 90000, maxBytes: 40_000_000,
  async download(ctx, o) { const r = await ctx.get('https://scsanctions.un.org/resources/xml/en/consolidated.xml', o); let doc; try { doc = parseXML(decodeText(r.body)); } catch { throw new SourceError('The UN list could not be read.', 'bad-data'); } return parseUN(doc); },
};

// ---------- State Department Cuba lists ----------
export function parseStateCuba(hotels, entities) {
  const h = parseCSVObjects(hotels, ['Id', 'Name', 'City']).rows.filter((r) => r.Name).map((r) => ({
    id: `hotel:${r.Id}`, list: 'State Department Cuba Prohibited Accommodations List', name: r.Name, aliases: r.Alias ? [{ n: r.Alias }] : [], type: 'company', programs: ['US travellers may not stay here'], ids: [],
    address: [[r.Address, r.City].filter(Boolean).join(', ')].filter(Boolean), country: 'Cuba', listed: r.ListingDate || null, url: 'https://www.state.gov/cuba-sanctions/cuba-prohibited-accommodations-list', facts: [['Changed', fmtDate(r.ModifiedDate)]],
  }));
  const parents = new Map(); const rows = parseCSVObjects(entities, ['Id', 'Company', 'Category']).rows.filter((r) => r.Company); for (const r of rows) parents.set(r.Id, r.Company);
  const e = rows.map((r) => ({
    id: `entity:${r.Id}`, list: 'State Department Cuba Restricted List', name: r.Company, aliases: uniq([r.Acronym, r.Alias]).map((n) => ({ n })), type: 'company', programs: ['Direct financial dealings are restricted'], ids: [],
    country: 'Cuba', linked: r.Parent ? [parents.get(r.Parent) || r.Parent] : [], listed: r.ListingDate || null, url: 'https://www.state.gov/division-for-counter-threat-finance-and-sanctions/cuba-restricted-list', facts: [['Category', r.Category], ['Sector', r.Sector], ['Effective', fmtDate(r.EffectiveDate)], ['Changed', fmtDate(r.ModifiedDate)]],
  }));
  const newest = [...h, ...e].map((r) => r.listed).filter(Boolean).sort().at(-1);
  return { records: [...h, ...e], listDate: null, notes: newest ? [`The newest entry in this copy is from ${fmtDate(newest)}. Check the State Department page for later changes.`] : [] };
}
const STATE_CSV = 'https://raw.githubusercontent.com/opensanctions/opensanctions/refs/heads/main/datasets/us/cuba_sanctions/';
export const STATE_CUBA = {
  id: 'state-cuba', label: 'the State Department Cuba lists', ttl: 24 * 3600, timeout: 30000,
  async download(ctx, o) { const [h, e] = await Promise.all(['accommodations.csv', 'restricted_entities.csv'].map((f) => ctx.get(STATE_CSV + f, o))); return parseStateCuba(decodeText(h.body), decodeText(e.body)); },
};
// A hotel or a Cuban state group is usually typed as plain text, so those questions run this check too.
const CUBA_BUSINESS = /\b(hotel|hostal|resort|marina|villa|gaesa|gaviota|cimex|habaguanex|minfar|minint|cubanacan|gran caribe|fincimex|havanatur|etecsa)\b/i;

/** Finds listed names inside a question: “Can I stay at Hotel Moka next week?” → “Hotel Moka”. */
export function nameInside(records, text) {
  const has = new Set(nameTokens(text)); let best = null; let most = 0;
  for (const n of records.flatMap((r) => [r.name, ...r.aliases.map((a) => a.n)])) {
    const main = [...new Set(nameTokens(n))].filter((t) => !JOINERS.has(t)); const total = main.reduce((s, t) => s + weight(t), 0);
    if (total >= 0.8 && total > most && main.every((t) => has.has(t))) { best = n; most = total; }
  }
  return best;
}

// ---------- feed text filter, shared with gov.js ----------
const COMMON = new Set(['a', 'i', 'it', 'its', 'as', 'be', 'or', 'if', 'but', 'can', 'will', 'would', 'going', 'did', 'his', 'her', 'their', 'they', 'into', 'against', 'amid', 'says', 'said', 'than', 'then', 'there', 'latest', 'today', 'happening', 'any', 'been', 'being', 'which', 'the', 'of', 'in', 'on', 'at', 'an', 'and', 'after', 'before', 'by', 'for', 'to', 'with', 'is', 'was', 'were', 'are', 'has', 'have', 'did', 'from', 'about', 'over', 'new', 'us', 'usa', 'what', 'who', 'when', 'where', 'why', 'how', 'does', 'not', 'that', 'this', 'news']);
/** The words worth sending to a search service. “Is the US going to blockade Cuba?” becomes “blockade Cuba”. */
export function keywords(text, max = 7) { const all = String(text || '').split(/[^\p{L}\p{N}.'’-]+/u).map((w) => w.replace(/^[.'’-]+|[.'’-]+$/g, '')).filter(Boolean); const kept = all.filter((w) => !COMMON.has(fold(w).replace(/[.'’]/g, ''))); return (kept.length ? kept : all).slice(0, max).join(' '); }
const stem = (w) => w.replace(/(?:ies)$/, 'y').replace(/(?:'s|s)$/, '');
const terms = (s) => uniq(nameTokens(s).filter((w) => w.length > 2 && !COMMON.has(w)).map(stem));
/** Which entries talk about the question? One of one or two words, or at least two of several. */
export function filterEntries(entries, q) {
  // A question about a country is answered by any document that names it, or a place or people in it. "United States" says nothing in a US source.
  const asked = [...new Set([...countriesIn(q.text || '').map((c) => c.iso2), q.place?.country].filter((c) => c && c !== 'US'))];
  if (asked.length) return entries.filter((e) => { const named = countriesIn(`${e.title}. ${e.summary || ''}`).map((c) => c.iso2); return asked.some((c) => named.includes(c)); });
  const want = terms(q.text || q.place?.name || '').filter((w) => !['united', 'state'].includes(w)); if (!want.length) return [];
  const need = want.length <= 2 ? want.length : 2;
  return entries.filter((e) => { const has = [...new Set(nameTokens(`${e.title} ${e.summary}`).map(stem))]; return want.filter((w) => has.some((x) => sameWord(w, x))).length >= need; });
}
/** Cuba and Cuban, Iraq and Iraqi, sanction and sanctioned count as the same word. */
function sameWord(a, b) {
  if (a === b) return true; const [s, l] = a.length < b.length ? [a, b] : [b, a];
  return s.length >= 4 && l.startsWith(s) && /^(n|an|ian|i|ed|ing|es)$/.test(l.slice(s.length));
}
export const latest = (entries, n) => [...entries].sort((a, b) => String(b.publishedAt || '').localeCompare(String(a.publishedAt || ''))).slice(0, n);

const actionItem = (c, e, r) => makeItem(c, { kind: 'official', title: e.title, summary: e.summary, url: e.link, key: e.id, time: e.publishedAt, timeKind: 'published', outletName: 'OFAC, US Treasury', outletUrl: 'https://ofac.treasury.gov' }, r);
const ACTIONS = 'https://public.govdelivery.com/topics/USTREAS_61/feed.rss';

const ofac = {
  id: 'ofac', name: 'OFAC sanctions lists', group: 'sanctions', timeout: 130000,
  about: 'Is this name, ship, aircraft or wallet on the US Treasury sanctions lists?',
  caveat: 'Names repeat, so a name match needs a second detail. Firms owned 50% or more by listed parties are blocked too but may not be listed.',
  homepage: 'https://ofac.treasury.gov/sanctions-list-service',
  hosts: ['sanctionslistservice.ofac.treas.gov', 'wc2h-sls-prod-public-published.s3.us-gov-west-1.amazonaws.com'],
  accepts: ['person', 'company', 'vessel', 'wallet', 'aircraft', 'lei'], nameCheck: true,
  when: (q) => !(q.type === 'aircraft' && q.ids?.callsign), // OFAC lists aircraft by tail number, never by flight number
  search: (q, ctx) => searchLists(ofac, [OFAC_SDN, OFAC_CONS], q, ctx, { onZero: q.type === 'company' ? 'Firms owned 50% or more by listed parties are blocked even if they are not named.' : q.type === 'lei' ? 'OFAC gives this number for only a few firms, so check the legal name too.' : q.type === 'aircraft' && !q.ids?.reg ? 'OFAC lists aircraft by tail number. Search for that instead.' : q.type === 'wallet' ? 'OFAC lists only some of the wallets a person may control.' : '' }),
};
const ofacActions = {
  id: 'ofac-actions', name: 'OFAC recent actions', group: 'sanctions',
  about: 'What did US sanctions officials add, remove or change lately?',
  caveat: 'Holds only the newest 25 notices or so. Open the notice for the full list of names.',
  homepage: 'https://ofac.treasury.gov/recent-actions', hosts: ['public.govdelivery.com'], accepts: ['topic', 'company', 'person', 'place'],
  async search(q, ctx) {
    const r = await ctx.getFeed(ACTIONS, { ttl: 600 }); const hits = latest(filterEntries(r.entries, q), 25);
    return { items: hits.map((e) => actionItem(ofacActions, e, r)), note: `Checked the ${r.entries.length} newest notices by title and summary.` };
  },
  async panel(desk, ctx) {
    const r = await ctx.getFeed(ACTIONS, { ttl: 600 });
    const { items, note } = deskFirst(latest(r.entries, 25).map((e) => actionItem(ofacActions, e, r)), desk);
    return { items: items.slice(0, 12), note: r.entries.length ? note || null : 'The feed is empty right now.' };
  },
  panelTitle: 'US sanctions actions', panelTtl: 900,
};
const csl = {
  id: 'us-export-lists', name: 'US export screening lists', group: 'sanctions', timeout: 260000,
  about: 'Is this name on the Commerce or State Department trade restriction lists?',
  caveat: 'These lists limit exports. A listing is not the same as being blocked by OFAC. The first check downloads a file of over 100 MB.',
  homepage: 'https://www.trade.gov/consolidated-screening-list', hosts: ['data.trade.gov'], accepts: ['person', 'company'], nameCheck: true,
  search: (q, ctx) => searchLists(csl, [CSL], q, ctx),
};
const uk = {
  id: 'uk-sanctions', name: 'UK Sanctions List', group: 'sanctions', timeout: 130000,
  about: 'Is this person, organisation or ship sanctioned by the United Kingdom?',
  caveat: 'Names repeat, and some dates of birth are partial. Compare a second detail.',
  homepage: 'https://www.gov.uk/government/publications/the-uk-sanctions-list', hosts: ['sanctionslist.fcdo.gov.uk'], accepts: ['person', 'company', 'vessel', 'wallet'], nameCheck: true,
  search: (q, ctx) => searchLists(uk, [UK], q, ctx),
};
const un = {
  id: 'un-sanctions', name: 'UN Security Council list', group: 'sanctions', timeout: 100000,
  about: 'Is this person or organisation under UN Security Council sanctions?',
  caveat: 'Covers UN measures only. Many people sanctioned by the US, UK or EU are not on it.',
  homepage: 'https://main.un.org/securitycouncil/en/content/un-sc-consolidated-list', hosts: ['scsanctions.un.org', 'unsolprodfiles.blob.core.windows.net'], accepts: ['person', 'company'], nameCheck: true,
  search: (q, ctx) => searchLists(un, [UN], q, ctx),
};
const stateCuba = {
  id: 'state-cuba-lists', name: 'State Department Cuba lists', group: 'sanctions', timeout: 40000,
  about: 'Is this Cuban hotel or company off limits to Americans, even if OFAC does not list it?',
  caveat: 'Copied from the State Department pages by OpenSanctions, so recent changes may be missing.',
  homepage: 'https://www.state.gov/cuba-sanctions/', hosts: ['raw.githubusercontent.com'], accepts: ['company', 'topic'],
  nameCheck: true, when: (q) => q.type === 'company' || q.nameCheck || CUBA_BUSINESS.test(q.text || ''),
  async search(q, ctx) {
    if (q.type === 'company' || q.nameCheck) return searchLists(stateCuba, [STATE_CUBA], { ...q, type: 'company', ids: q.type === 'company' ? q.ids : { name: q.text } }, ctx);
    const name = nameInside((await loadList(STATE_CUBA, ctx)).records, q.text) || keywords(q.text);
    const out = await searchLists(stateCuba, [STATE_CUBA], { ...q, type: 'company', ids: { name } }, ctx);
    if (!out.items.length) out.note += ' For a firmer check, enter only the name of the hotel or company.';
    return out;
  },
};
export default [ofac, ofacActions, stateCuba, csl, uk, un];
