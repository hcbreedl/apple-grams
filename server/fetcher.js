// All outbound requests go through here: per-host pacing, timeouts, one retry, caching,
// size limits, and an honest health record for every source.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import zlib from 'node:zlib';
import dns from 'node:dns/promises';
import net from 'node:net';
import { XMLParser } from 'fast-xml-parser';
import { DATA_DIR, allSecretValues } from './config.js';

export const USER_AGENT = 'SituationDesk/1.0 (personal local dashboard)';
const CACHE_DIR = path.join(DATA_DIR, 'cache');
fs.mkdirSync(CACHE_DIR, { recursive: true, mode: 0o700 });

// Minimum gap between requests to the same host, in ms. Connectors can add entries.
export const HOST_PACING = { default: 150 };
const lastStart = new Map(); const queues = new Map(); // per host: when the last request began, and who is waiting
const memory = new Map(); // key -> { body, fetchedAt, status, headers }
const inflight = new Map();
const MEMORY_LIMIT = 400;
let memoryBytes = 0;
const MEMORY_BYTES_LIMIT = 160 * 1024 * 1024;

export class SourceError extends Error {
  constructor(message, kind = 'error', status = null) { super(message); this.kind = kind; this.status = status; }
}

/** "Nothing found" is only true if every part of a search worked. With a part missing, an empty answer is a failure. */
export function complete(items, problems, cause) {
  const said = [problems].flat().filter(Boolean);
  if (!items.length && said.length) throw new SourceError(`${said.join(' ')} The rest of the search found nothing.`, cause?.kind || 'error');
  return items;
}

export function redact(text) {
  let out = String(text ?? '');
  for (const s of allSecretValues()) out = out.split(s).join('[key]').split(encodeURIComponent(s)).join('[key]');
  return out.replace(/([?&](?:api_?key|key|token|map_key|apikey|access_token|auth-key)=)[^&\s"]+/gi, '$1[key]');
}

// ---------- health ----------
const health = new Map();
export function recordHealth(id, ok, detail = {}) {
  const h = health.get(id) || { id, ok: 0, failed: 0 };
  if (ok) { h.ok += 1; h.lastOk = new Date().toISOString(); h.latencyMs = detail.latencyMs; h.lastCount = detail.count; h.state = detail.stale ? 'stale' : 'ok'; h.lastError = detail.stale ? h.lastError : null; }
  else { h.failed += 1; h.lastErrorAt = new Date().toISOString(); h.lastError = redact(detail.error); h.state = detail.kind || 'error'; }
  health.set(id, h);
}
export function healthReport() { return Object.fromEntries(health); }

// ---------- pacing ----------
/** Waits for this host's turn. A cancelled request gives its place back instead of holding up the next one. */
async function takeSlot(host, signal) {
  const gap = HOST_PACING[host] ?? HOST_PACING.default; const before = queues.get(host) || Promise.resolve();
  let release; const mine = new Promise((r) => { release = r; }); const tail = before.then(() => mine); queues.set(host, tail);
  tail.then(() => { if (queues.get(host) === tail) queues.delete(host); });
  try {
    await untilAborted(before, signal);
    const wait = (lastStart.get(host) || 0) + gap - Date.now(); if (wait > 0) await sleep(wait, signal);
    if (signal?.aborted) throw signal.reason;
    lastStart.set(host, Date.now());
  } catch (e) { throw e?.name === 'TimeoutError' ? new SourceError('There was no time left to ask this source, because earlier requests to it were still waiting. Try again in a moment.', 'busy') : e; } finally { release(); }
}
function untilAborted(promise, signal) {
  if (!signal) return promise; if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise((resolve, reject) => { const stop = () => reject(signal.reason); signal.addEventListener('abort', stop, { once: true }); promise.then(() => { signal.removeEventListener('abort', stop); resolve(); }); });
}
function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const t = setTimeout(done, ms);
    function done() { signal?.removeEventListener('abort', stop); resolve(); }
    function stop() { clearTimeout(t); reject(signal.reason); }
    signal?.addEventListener('abort', stop, { once: true });
  });
}

// ---------- SSRF guard for user-supplied URLs ----------
export function isPrivateAddress(ip) {
  if (net.isIPv4(ip)) {
    const [a, b, c] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || (a === 192 && b === 0 && (c === 0 || c === 2)) || (a === 198 && (b === 18 || b === 19));
  }
  const v6 = ip.toLowerCase();
  const mapped = v6.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateAddress(mapped[1]);
  return !/^[23]/.test(v6); // only global unicast (2000::/3) is public
}
export async function assertPublicURL(raw) {
  let u;
  try { u = new URL(raw); } catch { throw new SourceError('That is not a valid web address.', 'bad-input'); }
  if (!/^https?:$/.test(u.protocol)) throw new SourceError('Only http and https addresses can be opened.', 'bad-input');
  if (u.username || u.password) throw new SourceError('Addresses with embedded sign-in details are not opened.', 'bad-input');
  if (u.port && !['80', '443', '8080', '8443'].includes(u.port)) throw new SourceError('That port is not allowed.', 'bad-input');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host)) {
    if (isPrivateAddress(host)) throw new SourceError('Private and local addresses are blocked.', 'bad-input');
    return u;
  }
  if (!host.includes('.') || /\.(local|internal|localhost|home|lan|arpa)$/i.test(host)) throw new SourceError('Private and local addresses are blocked.', 'bad-input');
  // Behind an outbound proxy the proxy resolves names, so a local lookup may legitimately fail.
  try {
    const addrs = await dns.lookup(host, { all: true });
    if (addrs.some((a) => isPrivateAddress(a.address))) throw new SourceError('That address resolves to a private network and is blocked.', 'bad-input');
  } catch (e) {
    if (e instanceof SourceError) throw e;
    if (!process.env.HTTPS_PROXY && !process.env.https_proxy) throw new SourceError('That site name does not resolve.', 'not-found');
  }
  return u;
}

// ---------- fetching ----------
function cacheKey(url, opts) {
  return crypto.createHash('sha256').update(`${opts.method || 'GET'} ${url} ${opts.body || ''} ${JSON.stringify(opts.headers || {})}`).digest('hex');
}
const writes = new Map(); // disk writes still under way, by key
const dropped = new Set(); // discarded replies whose file may not be gone yet
function remember(key, entry, persist) {
  const old = memory.get(key);
  if (old) { memoryBytes -= old.body.length; memory.delete(key); }
  memory.set(key, entry); memoryBytes += entry.body.length;
  while (memory.size > MEMORY_LIMIT || memoryBytes > MEMORY_BYTES_LIMIT) {
    const k = memory.keys().next().value;
    memoryBytes -= memory.get(k).body.length; memory.delete(k);
  }
  if (persist) {
    const file = path.join(CACHE_DIR, key);
    dropped.delete(key);
    const job = (writes.get(key) || Promise.resolve()).then(() => fs.promises.writeFile(`${file}.tmp`, JSON.stringify({ ...entry, body: entry.body.toString('base64') }), { mode: 0o600 }))
      .then(() => fs.promises.rename(`${file}.tmp`, file)).catch(() => {}).finally(() => { if (writes.get(key) === job) writes.delete(key); });
    writes.set(key, job);
  }
}
/** Drops replies that turned out to be unusable (a block page sent as "OK", for example) so they are not served again. */
export function forget(keys) {
  for (const key of keys) {
    const old = memory.get(key); if (old) { memoryBytes -= old.body.length; memory.delete(key); }
    dropped.add(key); // the write may still be under way, so deleting has to wait for it
    (writes.get(key) || Promise.resolve()).then(() => dropped.has(key) && fs.promises.unlink(path.join(CACHE_DIR, key))).catch(() => {}).finally(() => dropped.delete(key));
  }
}
/** Keeps the saved copies on disk within bounds: nothing older than 45 days, and at most 400 MB, newest first. */
export async function pruneCache({ days = 45, bytes = 400e6 } = {}) {
  const files = []; for (const f of await fs.promises.readdir(CACHE_DIR).catch(() => [])) { const p = path.join(CACHE_DIR, f); const st = await fs.promises.stat(p).catch(() => null); if (st?.isFile()) files.push({ p, t: st.mtimeMs, n: st.size, tmp: f.endsWith('.tmp') }); }
  let total = 0; let removed = 0;
  for (const f of files.sort((a, b) => b.t - a.t)) { total += f.n; if (total > bytes || Date.now() - f.t > days * 864e5 || (f.tmp && Date.now() - f.t > 3600e3)) { await fs.promises.unlink(f.p).catch(() => {}); removed += 1; } }
  return removed;
}
async function recall(key, persist) {
  if (memory.has(key)) return memory.get(key);
  if (!persist || dropped.has(key)) return null;
  try {
    const j = JSON.parse(await fs.promises.readFile(path.join(CACHE_DIR, key), 'utf8'));
    const entry = { ...j, body: Buffer.from(j.body, 'base64') };
    remember(key, entry, false);
    return entry;
  } catch { return null; }
}

async function readLimited(res, maxBytes) {
  const chunks = []; let size = 0;
  if (!res.body) return Buffer.alloc(0);
  for await (const chunk of res.body) {
    size += chunk.length;
    if (size > maxBytes) { if (res.body.destroy) res.body.destroy(); else await res.body.cancel?.().catch(() => {}); throw new SourceError(`Response is larger than ${Math.round(maxBytes / 1e6)} MB.`, 'too-large'); }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function describeStatus(status) {
  if (status === 401 || status === 403) return ['The source refused access', 'blocked'];
  if (status === 404) return ['Not found at the source', 'not-found'];
  if (status === 429) return ['The source is rate-limiting requests', 'rate-limited'];
  if (status >= 500) return ['The source is having server problems', 'error'];
  return ['Unexpected reply from the source', 'error'];
}

async function attempt(url, opts) {
  const host = new URL(url).host;
  await takeSlot(host, opts.signal);
  // The clock starts when the source is asked, not while waiting for a turn.
  const timeout = AbortSignal.timeout(opts.timeout || 15000);
  const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout;
  // A stalled reply can surface as a broken connection once the clock stops it. It is still a timeout.
  try { return await exchange(url, opts, signal); } catch (e) { if (timeout.aborted && !opts.signal?.aborted && !(e instanceof SourceError)) throw new SourceError('The source did not answer in time.', 'timeout'); throw e; }
}

async function exchange(url, opts, signal) {
  const res = await (opts.publicOnly ? publicFetch : fetch)(url, {
    method: opts.method || 'GET', body: opts.body, signal, redirect: opts.redirect || 'follow',
    headers: { 'user-agent': USER_AGENT, accept: '*/*', ...(opts.headers || {}) },
  });
  if (!res.ok && !(opts.okStatuses || []).includes(res.status)) {
    const text = (await readLimited(res, 200_000).catch(() => Buffer.alloc(0))).toString('utf8').slice(0, 300);
    const [msg, kind] = describeStatus(res.status);
    const err = new SourceError(`${msg} (HTTP ${res.status}).`, kind, res.status);
    err.detail = redact(text);
    err.retryAfter = Number(res.headers.get('retry-after')) || null;
    throw err;
  }
  const body = await readLimited(res, opts.maxBytes || 12_000_000);
  return { body, status: res.status, headers: Object.fromEntries(res.headers), finalUrl: res.url, fetchedAt: new Date().toISOString() };
}

const PROXIED = Boolean(process.env.HTTPS_PROXY || process.env.https_proxy);
/** Connects only to an address that was checked as public, so a name cannot point somewhere else between the check and the connection. */
async function publicFetch(url, { headers, signal }) {
  if (PROXIED) return fetch(url, { headers, signal, redirect: 'manual' }); // the proxy makes the connection
  const checked = (host, o, cb) => dns.lookup(host, { ...o, all: true }).then((all) => { if (!all.length || all.some((a) => isPrivateAddress(a.address))) return cb(new SourceError('That address resolves to a private network and is blocked.', 'bad-input')); return o.all ? cb(null, all) : cb(null, all[0].address, all[0].family); }, cb);
  const res = await new Promise((resolve, reject) => { (url.startsWith('https:') ? https : http).get(url, { headers: { ...headers, 'accept-encoding': 'gzip, deflate, br' }, signal, lookup: checked, agent: false }, resolve).on('error', (e) => reject(e.cause instanceof SourceError ? e.cause : signal.aborted ? signal.reason : e)); });
  const open = { gzip: zlib.createGunzip, 'x-gzip': zlib.createGunzip, deflate: zlib.createInflate, br: zlib.createBrotliDecompress }[String(res.headers['content-encoding'] || '').toLowerCase()];
  const body = open ? res.pipe(open()) : res; if (open) res.on('error', (e) => body.destroy(e));
  const flat = Object.entries(res.headers).map(([k, v]) => [k, Array.isArray(v) ? v.join(', ') : v]);
  return { ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, headers: new Headers(flat), url, body };
}

function normaliseError(e) {
  if (e instanceof SourceError) return e;
  if (e?.name === 'TimeoutError') return new SourceError('The source did not answer in time.', 'timeout');
  if (e?.name === 'AbortError') return new SourceError('Cancelled.', 'cancelled');
  const code = e?.cause?.code || e?.code || '';
  if (/ENOTFOUND|EAI_AGAIN/.test(code)) return new SourceError('Could not find the source. Check your internet connection.', 'offline');
  return new SourceError(redact(`Could not connect to the source${code ? ` (${code})` : ''}.`), 'offline');
}

/**
 * opts: ttl (seconds a cached copy counts as fresh; default 120), timeout (ms), headers, method, body, signal,
 *       maxBytes, persist (also cache on disk), staleFor (seconds an old copy may stand in when the source
 *       fails; default 21600; 0 disables), okStatuses, retries (default 1), redirect
 * Returns { body: Buffer, fetchedAt, cached, stale, status, headers, finalUrl, error? }
 */
export async function get(url, opts = {}) {
  const key = cacheKey(url, opts);
  const ttl = (opts.ttl ?? 120) * 1000;
  const cached = await recall(key, opts.persist);
  const age = cached ? Date.now() - Date.parse(cached.fetchedAt) : Infinity;
  if (cached && age < ttl) return { ...cached, key, cached: true, stale: false };
  if (inflight.has(key)) {
    // Sharing a request must not mean sharing someone else's cancellation.
    try { return await inflight.get(key); } catch (e) { if (e?.kind !== 'cancelled' || opts.signal?.aborted) throw e; return get(url, opts); }
  }
  const job = (async () => {
    let last;
    const tries = 1 + (opts.retries ?? 1);
    for (let i = 0; i < tries; i += 1) {
      try {
        const entry = await attempt(url, opts);
        if (!opts.noStore) remember(key, entry, opts.persist);
        return { ...entry, key, cached: false, stale: false };
      } catch (e) {
        last = normaliseError(e);
        const retryable = ['rate-limited', 'timeout', 'offline'].includes(last.kind) || (last.status >= 500);
        if (!retryable || i === tries - 1 || opts.signal?.aborted) break;
        await sleep(Math.min(8000, (last.retryAfter || 1.2 * (i + 1)) * 1000), opts.signal).catch(() => {});
      }
    }
    const staleFor = (opts.staleFor ?? 21600) * 1000;
    if (cached && age < staleFor && last.kind !== 'cancelled') return { ...cached, key, cached: true, stale: true, error: last.message };
    throw last;
  })();
  inflight.set(key, job);
  try { return await job; } finally { inflight.delete(key); }
}

/** For user-supplied addresses: every redirect hop is checked against the private-network guard. */
export async function getUserURL(raw, opts = {}) {
  let url = (await assertPublicURL(raw)).href;
  const hops = [];
  for (let i = 0; i < 6; i += 1) {
    const r = await get(url, { ...opts, redirect: 'manual', okStatuses: [301, 302, 303, 307, 308], noStore: true, ttl: 0, staleFor: 0, publicOnly: true });
    hops.push({ url, status: r.status });
    if (r.status < 300 || r.status >= 400 || !r.headers.location) return { ...r, finalUrl: url, hops };
    url = (await assertPublicURL(new URL(r.headers.location, url).href)).href;
  }
  throw new SourceError('Too many redirects.', 'error');
}

const xml = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', textNodeName: '#text', trimValues: true, parseTagValue: false, parseAttributeValue: false, processEntities: true, htmlEntities: true });

export function decode(entry) {
  const ct = entry.headers['content-type'] || '';
  let charset = (ct.match(/charset=["']?([\w-]+)/i) || [])[1];
  if (!charset) charset = (entry.body.subarray(0, 4096).toString('latin1').match(/<meta[^>]{0,200}charset=["']?([\w-]+)/i) || [])[1];
  if (!charset) charset = (entry.body.subarray(0, 300).toString('latin1').match(/encoding=["']([\w-]+)["']/i) || [])[1];
  try { return new TextDecoder(charset || 'utf-8').decode(entry.body); } catch { return entry.body.toString('utf8'); }
}
export async function getText(url, opts) { const r = await get(url, opts); return { ...r, text: decode(r) }; }
export async function getJSON(url, opts = {}) {
  const r = await getText(url, { ...opts, headers: { accept: 'application/json', ...(opts.headers || {}) } });
  try { return { ...r, json: JSON.parse(r.text) }; } catch {
    forget([r.key]);
    throw new SourceError(`The source sent something other than data: "${redact(r.text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140))}"`, 'bad-data');
  }
}
export async function getXML(url, opts) {
  const r = await getText(url, opts);
  try { return { ...r, xml: xml.parse(r.text) }; } catch { forget([r.key]); throw new SourceError('The source sent a feed that could not be read.', 'bad-data'); }
}
export function parseXML(text) { return xml.parse(text); }
