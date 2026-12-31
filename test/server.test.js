import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

process.env.DESK_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'desk-srv-'));
process.env.DESK_CONNECTORS_DIR = path.resolve(import.meta.dirname, '../dev/mock/connectors');
const { createServer } = await import('../server/index.js');
let port; const server = createServer({ port: () => port });
await new Promise((ok) => { server.listen(0, '127.0.0.1', ok); }); port = server.address().port;
test.after(() => { server.closeAllConnections(); server.close(); });
const call = (p, { method = 'GET', headers = {}, body } = {}) => new Promise((ok, bad) => { const r = http.request({ host: '127.0.0.1', port, path: p, method, headers: { host: `localhost:${port}`, ...headers } }, (res) => { let t = ''; res.on('data', (c) => { t += c; }); res.on('end', () => ok({ status: res.statusCode, headers: res.headers, text: t, json: () => JSON.parse(t) })); }); r.on('error', bad); if (body) r.write(typeof body === 'string' ? body : JSON.stringify(body)); r.end(); });
const json = { 'content-type': 'application/json' };

test('other websites and rebinding hosts are refused', async () => {
  assert.equal((await call('/api/meta', { headers: { host: 'evil.example' } })).status, 421);
  assert.equal((await call('/api/meta', { headers: { origin: 'https://evil.example' } })).status, 403);
  assert.equal((await call('/api/meta', { headers: { 'sec-fetch-site': 'cross-site' } })).status, 403);
  assert.equal((await call('/api/watches', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' })).status, 415);
});
test('files outside the public folder are not served', async () => {
  for (const p of ['/../package.json', '/..%2fpackage.json', '/%2e%2e/server/config.js', '/vendor/../../package.json']) assert.equal((await call(p)).status, 404, p);
  assert.match((await call('/')).headers['content-security-policy'], /script-src 'self'/);
});
test('saved keys are never sent back', async () => {
  const r = await call('/api/keys/MOCK_KEY', { method: 'PUT', headers: json, body: { value: 'super-secret-value' } });
  assert.equal(r.status, 200); assert.doesNotMatch(r.text, /super-secret/); assert.doesNotMatch((await call('/api/meta')).text + (await call('/api/sources')).text, /super-secret/);
});
test('the page checker refuses addresses on this computer or network', async () => {
  for (const url of ['http://127.0.0.1:1/', 'http://localhost/', 'http://169.254.169.254/latest', 'http://[::1]/', 'file:///etc/passwd', 'http://192.168.1.1/']) assert.equal((await call('/api/page', { method: 'POST', headers: json, body: { url } })).status, 400, url);
});
test('case: create, save evidence, annotate, export, delete', async () => {
  const c = (await call('/api/cases', { method: 'POST', headers: json, body: { title: 'Test <b>case</b>' } })).json();
  const item = (await call('/api/panel/usgs?desk=cuba-us')).json().items[0];
  const e = await call(`/api/cases/${c.id}/evidence`, { method: 'POST', headers: json, body: { item, note: 'seen' } }); assert.equal(e.status, 200, e.text);
  const md = await call(`/api/cases/${c.id}/export.md`); assert.equal(md.status, 200); assert.match(md.text, /M 6\.1/); assert.match(md.text, /earthquake\.usgs\.gov/);
  assert.equal((await call(`/api/cases/${c.id}`, { method: 'DELETE', headers: json })).status, 200); assert.equal((await call(`/api/cases/${c.id}`)).status, 404);
});
test('an investigation reports failed, empty, keyed and answered sources separately', async () => {
  await call('/api/keys/MOCK_KEY', { method: 'PUT', headers: json, body: { value: '' } });
  const r = await call('/api/investigate?q=Havana%20shipyard%20strike&desk=cuba-us'); const src = [...r.text.matchAll(/event: source\ndata: (.*)/g)].map((m) => JSON.parse(m[1]));
  const by = Object.fromEntries(src.map((s) => [s.id, s.state])); assert.equal(by['mock-down'], 'failed'); assert.equal(by['mock-key'], 'needs-key'); assert.equal(by['mock-ofac'], 'empty'); assert.equal(by['mock-news'], 'ok'); assert.match(r.text, /event: done/);
});
