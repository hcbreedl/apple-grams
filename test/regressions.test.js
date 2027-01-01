// One test for each fault the two independent reviews found, so none comes back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desk-reg-'));
process.env.DESK_DATA_DIR = dir; test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
fs.writeFileSync(path.join(dir, 'watches.json'), '[{"id": broken'); // read when the store loads
fs.writeFileSync(path.join(dir, 'watches.json.bak'), JSON.stringify([{ id: 'w1', query: 'Havana', seen: [], hits: [], unread: 0 }]));
const store = await import('../server/store.js');
const { storageProblems, writeJSON, readJSON } = await import('../server/config.js');
const { makeItem } = await import('../server/item.js');
const { readPage } = await import('../server/pagecheck.js');
const { cleanText } = await import('../server/util.js');
const { detect } = await import('../server/entity.js');
const { countriesIn } = await import('../server/places.js');
const { toSpanish } = await import('../server/languages.js');
const { saveDesk } = await import('../server/desks.js');
const { deskWords } = await import('../server/headlines.js');
const { decode, get: fetchSource, HOST_PACING } = await import('../server/fetcher.js');
const { filterEntries } = await import('../server/connectors/sanctions.js');
const { locate } = await import('../server/connectors/geo.js');
const { analyze } = await import('../server/analyze.js');
const { ucdpMonths, monthLabel } = await import('../server/connectors/conflict.js');
const src = { id: 't', name: 'T' }; const item = (f) => makeItem(src, { kind: 'event', title: 'N628TS', key: 'N628TS', ...f });

test('a damaged file is kept aside, reported, and restored from the last good copy', () => {
  assert.equal(store.rawWatches()[0].id, 'w1'); assert.match(storageProblems()[0].text, /previous version was restored/); assert.ok(fs.existsSync(storageProblems()[0].kept));
});
test('two windows cannot overwrite each other’s notes', () => {
  const c = store.createCase({ title: 'A' }); store.updateCase(c.id, { notes: 'one', was: { notes: '' } });
  assert.throws(() => store.updateCase(c.id, { notes: 'two', was: { notes: '' } }), (e) => e instanceof store.Conflict && e.current.notes === 'one');
  store.updateCase(c.id, { title: 'B' }); assert.equal(store.getCase(c.id).notes, 'one', 'an unrelated change leaves the notes alone');
  store.updateCase(c.id, { notes: 'two', was: { notes: 'one' } }); assert.equal(store.getCase(c.id).notes, 'two');
  assert.throws(() => store.updateCase(c.id, { notes: 'x'.repeat(100_001) }), /100,000 characters/); assert.equal(store.getCase(c.id).notes, 'two');
});
test('a new sighting of the same aircraft is new evidence, and an identical one is not', () => {
  const c = store.createCase({ title: 'Jet' }); store.addEvidence(c.id, { item: item({ lat: 23, lon: -82, time: '2026-12-30T10:00:00Z' }) });
  assert.ok(!store.addEvidence(c.id, { item: item({ lat: 24, lon: -81, time: '2026-12-30T11:00:00Z' }) }).already);
  assert.ok(store.addEvidence(c.id, { item: item({ lat: 24, lon: -81, time: '2026-12-30T11:00:00Z' }) }).already); assert.equal(store.getCase(c.id).evidence.length, 2);
});
test('a failed save changes nothing and says why', () => {
  const c = store.createCase({ title: 'Full disk' }); const real = fs.writeFileSync;
  fs.writeFileSync = () => { throw Object.assign(new Error('x'), { code: 'ENOSPC' }); };
  try { assert.throws(() => store.updateCase(c.id, { notes: 'lost?' }), /disk is full/); } finally { fs.writeFileSync = real; }
  assert.equal(store.getCase(c.id).notes, '');
});
test('deleting a case leaves no copy of it on disk', () => {
  const c = store.createCase({ title: 'Secret-name-77' }); store.updateCase(c.id, { notes: 'x' }); store.deleteCase(c.id);
  for (const f of fs.readdirSync(dir).filter((x) => x.includes('.json'))) assert.doesNotMatch(fs.readFileSync(path.join(dir, f), 'utf8'), /Secret-name-77/, f);
});
test('keys leave no backup copy', () => { const f = path.join(dir, 'k.json'); writeJSON(f, { a: 'old' }); writeJSON(f, { a: 'new' }, { keepBackup: false }); assert.deepEqual(readJSON(f, {}), { a: 'new' }); assert.ok(!fs.existsSync(`${f}.bak`)); });
test('pages built to be slow do not freeze the program', async () => {
  for (const html of ['<nav '.repeat(200_000), '<'.repeat(1e6), `<meta ${'a '.repeat(400_000)}`, '<script>'.repeat(100_000), `<html ${'lang '.repeat(200_000)}`]) {
    const t = Date.now(); let beats = 0; const pulse = setInterval(() => { beats += 1; }, 20); await readPage(html, 'https://example.com/', 5000).catch((e) => assert.match(e.message, /too long|could not be read/)); clearInterval(pulse);
    assert.ok(Date.now() - t < 7000); assert.ok(beats > 0 || Date.now() - t < 60, 'the main thread stayed free');
  }
  const t = Date.now(); cleanText('<style '.repeat(100_000)); assert.ok(Date.now() - t < 1500);
  assert.equal(cleanText('a<script>if(x<y){}</script><b>b</b> 3 < 4'), 'a b 3 < 4');
});
test('links are made safe and pages are read in their own alphabet', () => {
  assert.equal(item({ url: 'https://a.com/x><script>' }).url, 'https://a.com/x%3E%3Cscript%3E'); assert.equal(item({ url: 'https://' }).url, null);
  assert.equal(decode({ body: Buffer.from([...Buffer.from('<meta charset="windows-1251">'), 0xca, 0xe8, 0xe5, 0xe2]), headers: {} }).slice(-4), 'Киев');
});
test('names, places and ships are read correctly', () => {
  const cc = (t) => countriesIn(t).map((c) => c.iso2);
  assert.equal(detect('MV Star of the Sea').ids.name, 'Star of the Sea'); assert.equal(detect('MV Grace Panama').ids.name, 'Grace'); assert.equal(detect('SS officer trial').type, 'topic');
  for (const t of ['Raid in the West Bank', 'West Bank', 'Made in U.S.A', 'protest near the bank']) assert.notEqual(detect(t).type, 'company', t);
  assert.equal(detect('Sherritt International Corp').type, 'company'); assert.equal(detect('US-IRAN').type, 'topic'); assert.equal(detect('CU-T1250').type, 'aircraft');
  assert.deepEqual(cc('Explosion in Paris, Texas'), []); assert.deepEqual(cc('New Mexico wildfire'), []); assert.deepEqual(cc('Cuba Gooding Jr. trial'), []); assert.deepEqual(cc('Georgia governor signs ballot law'), []);
  assert.deepEqual(cc('Protests in Tbilisi, Georgia'), ['GE']); assert.ok(cc('Explosion in Paris').includes('FR')); assert.ok(cc('Mexico, Texas agree on water').includes('MX'));
  assert.match(toSpanish('Gang violence in Port-au-Prince'), /Puerto Príncipe/);
});
test('a desk entry that cannot be used is named, not dropped', () => {
  assert.throws(() => saveDesk({ name: 'X', query: 'Taiwan', bbox: ['a', 1, 2, 3], countries: ['TWN'], feeds: [{ url: 'ftp://x' }], clocks: [['Taipei']] }), (e) => /map area/.test(e.message) && /TWN/.test(e.message) && /ftp/.test(e.message) && /Taipei/.test(e.message));
  assert.deepEqual(deskWords('US DRC'), ['DRC']); assert.deepEqual(deskWords('台灣 海峽'), ['台灣', '海峽']);
});
test('a document that names the country answers a question about it', () => {
  const list = [{ title: 'Blocking Property of Cuban Officials' }, { title: 'United States and Japan sign pact' }, { title: 'Notice on Havana flights' }];
  assert.deepEqual(filterEntries(list, { text: 'United States strike Havana Cuba', place: null }).map((e) => e.title), ['Blocking Property of Cuban Officials', 'Notice on Havana flights']);
});
test('monthly conflict releases reach back to the last yearly one', () => { assert.deepEqual(ucdpMonths(new Date('2027-01-05T00:00:00Z'), 14).filter((v) => v.startsWith('26')).length, 12); assert.equal(monthLabel('26.0.12'), 'Dec 2026'); });
test('waiting for a turn does not use up a source’s time, and a cancelled wait gives its turn back', async () => {
  const real = globalThis.fetch; globalThis.fetch = async (u, o) => { await new Promise((r) => { setTimeout(r, 60); }); if (o.signal.aborted) throw o.signal.reason; return new Response('ok'); }; HOST_PACING['slow.example'] = 120;
  try {
    const get = (n, o = {}) => fetchSource(`https://slow.example/${n}`, { timeout: 200, noStore: true, ttl: 0, ...o });
    const stop = new AbortController(); const t = Date.now(); const all = Promise.allSettled([get(1), get(2), get(3, { signal: stop.signal }), get(4)]); setTimeout(() => stop.abort(new Error('left')), 20);
    const r = await all; assert.deepEqual(r.map((x) => x.status), ['fulfilled', 'fulfilled', 'rejected', 'fulfilled'], r.map((x) => x.reason?.message).join()); assert.ok(Date.now() - t < 420, `took ${Date.now() - t} ms`);
  } finally { globalThis.fetch = real; }
});
test('a street called Collapse in Canada is not where Cuba’s grid failed', async () => {
  const cuba = { name: 'Cuba', country: 'CU', level: 'country' }; const hits = { collapse: [{ name: 'Collapse, Ottawa', country: 'CA', kind: 'road' }], java: [{ name: 'Java Café', country: 'US', kind: 'cafe', importance: 0.1 }, { name: 'Java, Indonesia', country: 'ID', kind: 'island', importance: 0.7 }] };
  const find = async (w) => hits[w.toLowerCase()] || []; const q = (text, place = null) => ({ text, type: 'topic', ids: {}, place, desk: null });
  assert.equal((await locate(q('Cuba blackout grid collapse', cuba), find)).country, 'CU'); assert.equal((await locate(q('java earthquake tsunami'), find)).country, 'ID'); assert.equal(await locate(q('grid collapse'), find), null);
});
test('a word of the question that no report contains is named', () => {
  const art = (title, n) => makeItem(src, { kind: 'article', title, url: `https://www.reuters.com/${n}`, outletName: 'Reuters', time: '2026-12-30T10:00:00Z', timeKind: 'published' });
  assert.deepEqual(analyze([art('Raúl Castro speaks by phone with Rubio', 1), art('Castro family told to resist', 2)], 'Raúl Castro convicted').absent, ['convicted']);
  assert.deepEqual(analyze([art('Raúl Castro, condenado en Florida', 1)], 'Raúl Castro convicted').absent, []); assert.deepEqual(analyze([], 'Raúl Castro convicted').absent, []);
  assert.equal(analyze([art('Clip shared as LA earthquake footage is from Taiwan', 1)], 'Los Angeles earthquake video Taipei fact check').stories[0].offTopic, false);
});
test('a second start opens the first copy instead of sharing its files', async (t) => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'desk-two-')); const start = (port) => { const p = spawn(process.execPath, ['server/index.js'], { cwd: path.resolve(import.meta.dirname, '..'), env: { ...process.env, DESK_DATA_DIR: data, DESK_CONNECTORS_DIR: path.resolve(import.meta.dirname, '../dev/mock/connectors'), PORT: String(port), NO_OPEN: '1' } }); p.text = ''; p.stdout.on('data', (d) => { p.text += d; }); copies.push(p); return p; };
  const said = async (p, re) => { for (let i = 0; i < 100 && !re.test(p.text); i += 1) await new Promise((r) => { setTimeout(r, 100); }); assert.match(p.text, re); };
  const other = http.createServer((q, r) => r.end('another program')); await new Promise((r) => { other.listen(0, '127.0.0.1', r); }); const { port } = other.address();
  const copies = []; t.after(() => { for (const p of copies) p.kill(); other.close(); }); // a failed check must not leave the run hanging
  const a = start(port); await said(a, /localhost:\d+/); assert.doesNotMatch(a.text, /already running/); const at = a.text.match(/localhost:(\d+)/)[1]; assert.notEqual(at, String(port), 'a port held by another program is skipped');
  const b = start(port); await said(b, new RegExp(`already running at http://localhost:${at}`)); assert.equal(await new Promise((r) => { b.on('exit', r); }), 0);
  a.kill(); await new Promise((r) => { a.on('exit', r); });
  if (process.platform === 'win32') { // kill() ends a Windows process before it can tidy up, so the next start has to see past the leftover file
    assert.ok(fs.existsSync(path.join(data, 'running.json')));
    const c = start(port); await said(c, /localhost:\d+/); assert.doesNotMatch(c.text, /already running/); c.kill(); await new Promise((r) => { c.on('exit', r); });
  } else assert.ok(!fs.existsSync(path.join(data, 'running.json')));
  fs.rmSync(data, { recursive: true, force: true });
});
test('posts about the desk’s subject come before the rest of a general feed', async () => {
  const { deskFirst } = await import('../server/item.js'); const list = ['Copper tariffs', 'Joint declaration on Cuba', 'Holiday message'].map((title) => item({ title, key: title }));
  const r = deskFirst(list, { countries: ['CU'], match: ['cuba'] }); assert.equal(r.items[0].title, 'Joint declaration on Cuba'); assert.equal(r.items.length, 3); assert.match(r.note, /come first/);
  assert.match(deskFirst([list[0]], { countries: ['CU'], match: ['cuba'] }).note, /None of these/); assert.equal(deskFirst(list, { countries: [], match: ['cuba'] }).items[0].title, 'Copper tariffs');
});
test('casualty figures are listed even when only one report gives them', () => {
  const s = analyze([makeItem(src, { kind: 'article', title: 'Cuba says one person was injured in Havana strike and reports no deaths', url: 'https://www.reuters.com/9', outletName: 'Reuters', time: '2026-12-30T10:00:00Z', timeKind: 'published' })], 'Havana strike').stories[0];
  assert.deepEqual(s.figures.map((f) => [f.metric, f.values]), [['Deaths', [0]], ['Injured', [1]]]);
});
test('the board leads with what many outlets carry, and one busy site cannot fill it', async () => {
  const { lead } = await import('../server/headlines.js'); const at = (h) => ({ time: new Date(Date.now() - h * 3600e3).toISOString() });
  const minor = Array.from({ length: 8 }, (_, i) => ({ id: `m${i}`, outlets: 1, independent: 1, status: 'single', origins: [{ owner: 'cibercuba.com' }], latest: at(0.1 * i) }));
  const r = lead([...minor, { id: 'big', outlets: 9, independent: 6, status: 'corroborated', origins: [], latest: at(9) }]); assert.equal(r[0].id, 'big'); assert.equal(r.length, 3);
});
test('a denial is quoted from the report that makes it, not from the story’s lead headline', () => {
  const art = (title, outletName, url, summary = '') => makeItem(src, { kind: 'article', title, summary, url, outletName, time: '2026-12-31T10:00:00Z', timeKind: 'published' });
  const s = analyze([art('CIA assessment: Cuban drones could not reach US mainland', 'Reuters', 'https://www.reuters.com/1'), art('CIA assessment of Cuban drones reach denied by White House', 'BBC', 'https://www.bbc.com/2'),
    art('CIA assessment on Cuban drones reaching US mainland', 'AP', 'https://apnews.com/3', 'The report runs to ten pages. Havana denies having such drones. More follows.')], 'CIA Cuban drones').stories.find((x) => x.denied.length === 2);
  assert.ok(s, 'both denials are in one story'); assert.deepEqual(s.denied.map((d) => [d.outlet, d.text]), [['BBC', 'CIA assessment of Cuban drones reach denied by White House'], [s.denied[1].outlet, 'Havana denies having such drones.']]);
});
test('reports that agree with a negative finding do not mark it as denied', () => {
  const art = (title, outletName, url) => makeItem(src, { kind: 'article', title, url, outletName, time: '2026-12-31T10:00:00Z', timeKind: 'published' });
  const one = (list) => analyze(list, 'CIA Cuban drones').stories.find((x) => x.denials.length);
  const agree = one([art("CIA assessment reveals Cuban drones couldn't reach US mainland", 'Reuters', 'https://www.reuters.com/1'), art('CIA assessment rules out Cuban drones reaching US mainland', 'BBC', 'https://www.bbc.com/2')]);
  assert.equal(agree.contested, false);
  const against = one([art('CIA assessment reveals Cuban drones reach US mainland', 'Reuters', 'https://www.reuters.com/1'), art('White House denied CIA assessment Cuban drones reach US mainland', 'BBC', 'https://www.bbc.com/2')]);
  assert.equal(against.contested, true);
  const es = (title, outletName, url) => makeItem(src, { kind: 'article', title, url, outletName, lang: 'es', time: '2026-12-31T10:00:00Z', timeKind: 'published' });
  const spanish = one([es('Drones cubanos no amenazaban a EE. UU., según la CIA', 'EFE', 'https://efe.com/1'), es('La CIA descarta que drones cubanos amenazaban a EE. UU.', 'El País', 'https://elpais.com/2')]); assert.equal(spanish.contested, false);
});
