import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

process.env.DESK_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'desk-f-'));
const { get, getJSON, forget } = await import('../server/fetcher.js');
let reply = () => {}; let hits = 0;
const server = http.createServer((req, res) => { hits += 1; reply(req, res); });
await new Promise((ok) => { server.listen(0, '127.0.0.1', ok); }); const base = `http://127.0.0.1:${server.address().port}`;
test.after(() => { server.closeAllConnections(); server.close(); });

test('a block page sent as "OK" is not kept', async () => {
  reply = (q, r) => r.end('<html>Are you a robot?</html>'); await assert.rejects(getJSON(`${base}/a`, { retries: 0 }), /other than data/);
  reply = (q, r) => r.end('{"ok":1}'); assert.equal((await getJSON(`${base}/a`, { retries: 0 })).json.ok, 1);
});
test('one search being cancelled does not cancel another that shares its request', async () => {
  reply = (q, r) => setTimeout(() => r.end('done'), 150); const ac = new AbortController();
  const first = get(`${base}/b`, { signal: ac.signal, retries: 0 }); const second = get(`${base}/b`, { retries: 0 }); setTimeout(() => ac.abort(), 30);
  await assert.rejects(first); assert.equal((await second).body.toString(), 'done');
});
test('a saved copy stands in when the source breaks, and says so', async () => {
  reply = (q, r) => r.end('v1'); await get(`${base}/c`, { ttl: 0 });
  reply = (q, r) => { r.statusCode = 500; r.end(); }; const r = await get(`${base}/c`, { ttl: 0, retries: 0 }); assert.equal(r.stale, true); assert.equal(r.body.toString(), 'v1');
  forget([r.key]); await assert.rejects(get(`${base}/c`, { ttl: 0, retries: 0 }), /server problems/); assert.ok(hits > 3);
});
test('a bad reply that was meant for the disk does not come back from it', async () => {
  reply = (q, r) => r.end('<html>Just a moment</html>'); const o = { retries: 0, persist: true, ttl: 9999 }; await assert.rejects(getJSON(`${base}/d`, o));
  await new Promise((ok) => { setTimeout(ok, 80); }); reply = (q, r) => { r.statusCode = 403; r.end(); };
  await assert.rejects(getJSON(`${base}/d`, o), /refused access/); assert.deepEqual(fs.readdirSync(path.join(process.env.DESK_DATA_DIR, 'cache')).filter((f) => !f.endsWith('.json')), []);
});
