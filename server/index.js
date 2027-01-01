// Local web server. Listens on this computer only.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { ROOT, getSettings, keyStatus, setKey, storageProblems, updateSettings } from './config.js';
import { instanceId, openRunning, claim } from './instance.js';
import { SourceError, healthReport, pruneCache, redact } from './fetcher.js';
import { investigate, layers, panels, runLayer, runPanel, sourceList } from './engine.js';
import { TYPES, detect } from './entity.js';
import { TIERS } from './outlets.js';
import { listDesks, saveDesk, deleteDesk } from './desks.js';
import { geocode } from './places.js';
import * as store from './store.js';
import * as watch from './watch.js';
import { checkPage } from './pagecheck.js';
import { headlines } from './headlines.js';
import { aiReady, brief, explainAIError } from './ai.js';

const PUBLIC = path.join(ROOT, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
// The page may only load its own code. Pictures may come from map tile servers and article pages (https only).
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; media-src 'self' blob:; connect-src 'self'; font-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

const send = (res, status, body, headers = {}) => {
  const isObj = body !== null && typeof body === 'object' && !Buffer.isBuffer(body);
  res.writeHead(status, { 'content-type': isObj ? 'application/json' : 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', ...headers });
  res.end(isObj ? JSON.stringify(body) : body);
};
async function readBody(req, limit = 3_000_000) {
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > limit) throw new SourceError('That is too large.', 'bad-input'); chunks.push(c); }
  try { return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}; } catch { throw new SourceError('The request could not be read.', 'bad-input'); }
}
function sse(req, res) {
  const ac = new AbortController(); res.on('close', () => ac.abort());
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
  return { emit: (ev, data) => { if (!res.writableEnded && !ac.signal.aborted) res.write(`event: ${ev}\ndata: ${JSON.stringify(data)}\n\n`); }, signal: ac.signal };
}

const routes = [
  ['GET', /^\/api\/meta$/, async () => ({ types: TYPES, tiers: TIERS, desks: listDesks(), panels: panels(), layers: layers(), settings: getSettings(), aiReady: aiReady(), problems: storageProblems() })],
  ['GET', /^\/api\/ping$/, async () => ({ app: 'situation-desk', instance: instanceId })],
  ['GET', /^\/api\/detect$/, async (m, q) => { const d = detect(q.get('q')); return { type: d.type, why: d.why, ids: d.ids }; }],
  ['GET', /^\/api\/sources$/, async () => ({ sources: sourceList(), health: healthReport() })],
  ['GET', /^\/api\/panel\/([\w-]+)$/, async (m, q, b, sig) => runPanel(m[1], q.get('desk'), sig)],
  ['GET', /^\/api\/layer\/([\w-]+)$/, async (m, q, b, sig) => {
    const bbox = String(q.get('bbox') || '').split(',').map(Number);
    if (bbox.length !== 4 || !bbox.every(Number.isFinite)) throw new SourceError('The map area is not valid.', 'bad-input');
    return runLayer(m[1], [Math.max(-180, bbox[0]), Math.max(-90, bbox[1]), Math.min(180, bbox[2]), Math.min(90, bbox[3])], sig);
  }],
  ['GET', /^\/api\/headlines$/, async (m, q, b, sig) => headlines(q.get('desk'), sig)],
  ['GET', /^\/api\/geocode$/, async (m, q) => ({ places: await geocode(String(q.get('q') || '').slice(0, 200), 6) })],
  ['POST', /^\/api\/page$/, async (m, q, b, sig) => checkPage(String(b.url || ''), sig)],
  ['GET', /^\/api\/keys$/, async () => ({ keys: keyStatus() })],
  ['PUT', /^\/api\/keys\/(\w+)$/, async (m, q, b) => { setKey(m[1], String(b.value ?? '').slice(0, 2000)); return { keys: keyStatus() }; }],
  ['PUT', /^\/api\/settings$/, async (m, q, b) => updateSettings(b)],
  ['POST', /^\/api\/desks$/, async (m, q, b) => saveDesk(b)],
  ['DELETE', /^\/api\/desks\/([\w-]+)$/, async (m) => ({ deleted: deleteDesk(m[1]) })],
  ['GET', /^\/api\/cases$/, async () => ({ cases: store.listCases() })],
  ['POST', /^\/api\/cases$/, async (m, q, b) => store.createCase(b)],
  ['GET', /^\/api\/cases\/([\w-]+)$/, async (m) => store.getCase(m[1])],
  ['PUT', /^\/api\/cases\/([\w-]+)$/, async (m, q, b) => store.updateCase(m[1], b)],
  ['DELETE', /^\/api\/cases\/([\w-]+)$/, async (m) => { store.deleteCase(m[1]); return { deleted: true }; }],
  ['POST', /^\/api\/cases\/([\w-]+)\/evidence$/, async (m, q, b) => store.addEvidence(m[1], b)],
  ['PUT', /^\/api\/cases\/([\w-]+)\/evidence\/([\w-]+)$/, async (m, q, b) => store.updateEvidence(m[1], m[2], b)],
  ['DELETE', /^\/api\/cases\/([\w-]+)\/evidence\/([\w-]+)$/, async (m) => { store.removeEvidence(m[1], m[2]); return { deleted: true }; }],
  ['GET', /^\/api\/watches$/, async () => ({ watches: store.listWatches() })],
  ['POST', /^\/api\/watches$/, async (m, q, b) => { const w = store.createWatch(b); watch.runWatch(w).catch((e) => { w.lastError = redact(e.message); try { store.saveWatches(); } catch (err) { console.error(redact(err.message)); } }); return { id: w.id }; }],
  ['PUT', /^\/api\/watches\/([\w-]+)$/, async (m, q, b) => { store.updateWatch(m[1], b); return { ok: true }; }],
  ['DELETE', /^\/api\/watches\/([\w-]+)$/, async (m) => { store.deleteWatch(m[1]); return { deleted: true }; }],
  ['POST', /^\/api\/brief$/, async (m, q, b, sig) => {
    if (!aiReady()) throw new SourceError('Add a Claude API key in Settings to use AI briefs.', 'needs-key');
    const items = Array.isArray(b.items) ? b.items.filter((i) => i && i.title) : [];
    if (!items.length) throw new SourceError('There is no evidence to brief on yet.', 'bad-input');
    try { return await brief({ question: String(b.question || '').slice(0, 1000), items }, sig); } catch (e) { throw new SourceError(redact(explainAIError(e)), 'ai'); }
  }],
];

export function createServer({ port }) {
  const allowedHosts = () => new Set([`localhost:${port()}`, `127.0.0.1:${port()}`, `[::1]:${port()}`]);
  return http.createServer(async (req, res) => {
    try {
      // Only this computer's own page may talk to the server (blocks DNS rebinding and other websites).
      if (!allowedHosts().has(req.headers.host)) return send(res, 421, 'Wrong host');
      if (req.headers['sec-fetch-site'] && !['same-origin', 'none'].includes(req.headers['sec-fetch-site'])) return send(res, 403, 'Blocked');
      if (req.headers.origin && !allowedHosts().has(req.headers.origin.replace(/^http:\/\//, ''))) return send(res, 403, 'Blocked');
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname.startsWith('/api/')) {
        if (req.method !== 'GET' && !/^application\/json/.test(req.headers['content-type'] || '')) return send(res, 415, { error: 'Send JSON.' });
        if (req.method === 'GET' && url.pathname === '/api/investigate') {
          const q = String(url.searchParams.get('q') || '').slice(0, 1500).trim();
          if (!q) return send(res, 400, { error: 'Enter something to investigate.' });
          const { emit, signal } = sse(req, res);
          try { await investigate({ q, type: url.searchParams.get('type'), spanHours: url.searchParams.get('span'), deskId: url.searchParams.get('desk'), story: url.searchParams.get('story') }, emit, signal); } catch (e) { emit('fatal', { error: redact(e.message) }); }
          return res.end();
        }
        // One stream for the whole board: browsers allow only six connections, and one slow source must not hold up the rest.
        if (req.method === 'GET' && url.pathname === '/api/board') {
          const { emit, signal } = sse(req, res); const desk = url.searchParams.get('desk');
          await Promise.all(String(url.searchParams.get('panels') || '').split(',').filter((id) => /^[\w-]+$/.test(id)).slice(0, 80).map(async (id) => { try { emit('panel', { panel: id, ...(await runPanel(id, desk, signal)) }); } catch (e) { emit('panel', { panel: id, state: 'failed', error: redact(e.message), items: [] }); } }));
          emit('done', {}); return res.end();
        }
        if (req.method === 'GET' && url.pathname === '/api/events') {
          const { emit, signal } = sse(req, res); emit('hello', {});
          const off = watch.onHit((h) => emit(h.checked ? 'checked' : 'watch', h)); const beat = setInterval(() => emit('beat', {}), 25000);
          signal.addEventListener('abort', () => { off(); clearInterval(beat); }); return undefined;
        }
        const exp = url.pathname.match(/^\/api\/cases\/([\w-]+)\/export\.(md|json)$/);
        if (exp && req.method === 'GET') {
          const c = store.getCase(exp[1]); const name = `${c.title.replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'case'}.${exp[2]}`;
          return send(res, 200, exp[2] === 'md' ? store.exportMarkdown(exp[1]) : JSON.stringify(c, null, 2), { 'content-type': exp[2] === 'md' ? 'text/markdown; charset=utf-8' : 'application/json', 'content-disposition': `attachment; filename="${name}"` });
        }
        for (const [method, re, fn] of routes) {
          const m = url.pathname.match(re);
          if (m && method === req.method) {
            const ac = new AbortController(); res.on('close', () => { if (!res.writableEnded) ac.abort(); });
            return send(res, 200, await fn(m, url.searchParams, method === 'GET' ? {} : await readBody(req), ac.signal));
          }
        }
        return send(res, 404, { error: 'Not found' });
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
      const rel = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname).replace(/^\/+/, '');
      const file = path.normalize(path.join(PUBLIC, rel));
      if (!file.startsWith(PUBLIC + path.sep)) return send(res, 404, 'Not found');
      const data = await fs.promises.readFile(file).catch(() => null);
      if (!data) return send(res, 404, 'Not found');
      return send(res, 200, data, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'content-security-policy': CSP, 'cache-control': rel.startsWith('vendor/') ? 'max-age=86400' : 'no-cache' });
    } catch (e) {
      if (res.headersSent) return res.end();
      if (e instanceof store.Conflict) return send(res, 409, { error: e.message, kind: 'conflict', current: { notes: e.current.notes, question: e.current.question } });
      if (e instanceof store.NotFound) return send(res, 404, { error: e.message });
      if (e instanceof SourceError) return send(res, e.kind === 'bad-input' || e.kind === 'needs-key' ? 400 : 502, { error: redact(e.message), kind: e.kind });
      if (e instanceof URIError) return send(res, 400, 'Bad address');
      if (e.constructor !== Error || e.code) console.error(redact(e.stack || e)); // a plain Error is a message for the person, such as a missing title
      return send(res, e.message && !e.code ? 400 : 500, { error: redact(e.message) });
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.join(ROOT, 'server', 'index.js')) {
  const wanted = Number(process.env.PORT) || 4747; let actual = wanted;
  const show = (address) => { if (process.env.NO_OPEN) return; const [cmd, args] = process.platform === 'darwin' ? ['open', [address]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', address]] : ['xdg-open', [address]]; spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref(); };
  // Two copies on one data folder would overwrite each other's cases, so a second start opens the first.
  const already = (port) => { console.log(`\n  Situation Desk is already running at http://localhost:${port}\n`); show(`http://localhost:${port}`); setTimeout(() => process.exit(0), 300); };
  process.on('unhandledRejection', (e) => console.error(redact(e?.stack || e)));
  const running = await openRunning();
  const server = createServer({ port: () => actual });
  let tries = 0;
  server.on('error', async (e) => { if (e.code === 'EADDRINUSE' && await openRunning(actual)) already(actual); else if (e.code === 'EADDRINUSE' && tries < 10) { tries += 1; actual = wanted + tries; server.listen(actual, '127.0.0.1'); } else { console.error(`Could not start: ${e.message}`); process.exit(1); } });
  server.on('listening', () => {
    const address = `http://localhost:${actual}`;
    console.log(`\n  Situation Desk is running at ${address}\n  Keep this window open while you use it. Press Ctrl+C to stop.\n`);
    claim(actual); pruneCache(); watch.startWatching(); show(address);
    for (const p of storageProblems()) console.log(`  ${p.text}\n  The damaged file is kept at ${p.kept}\n`);
  });
  if (running) already(running); else server.listen(actual, '127.0.0.1');
}
