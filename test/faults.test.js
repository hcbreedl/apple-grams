// Every connector against broken replies. A source that failed must never read as "found nothing".
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DESK_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'desk-faults-'));
process.env.HTTPS_PROXY = 'http://127.0.0.1:1'; // keeps every request, user-supplied addresses included, on the stand-in below
let reply;
globalThis.fetch = async () => reply();
const { connectors } = await import('../server/connectors/index.js');
const { run, plan } = await import('../server/engine.js');
const { KEY_DEFS } = await import('../server/config.js');
const { HOST_PACING } = await import('../server/fetcher.js'); for (const k of Object.keys(HOST_PACING)) HOST_PACING[k] = 0;
const { getDesk } = await import('../server/desks.js');
for (const n of Object.keys(KEY_DEFS)) process.env[n] = /CONTACT/.test(n) ? 'x@example.invalid' : 'testkey0123456789';

const Q = { topic: 'Cuba sanctions', place: 'Havana, Cuba', person: 'Raúl Castro', company: 'Sherritt International', vessel: 'IMO 9328716', aircraft: 'N628TS', domain: 'granma.cu', url: 'https://www.granma.cu/', ip: '1.1.1.1', asn: 'AS13335', cve: 'CVE-2021-44228', lei: '549300GKFG0RYRRQ1414', docket: '1:24-cv-00001' };
const MODES = [
  ['a server error', () => new Response('Internal Server Error', { status: 500 })],
  ['a dropped connection', () => { throw new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } }); }],
  ['a moved address', () => new Response('<html><title>Not Found</title></html>', { status: 404, headers: { 'content-type': 'text/html' } })],
  ['a block page sent as success', () => new Response('<!DOCTYPE html><html><title>Access denied</title><body>Verify you are human</body></html>', { status: 200, headers: { 'content-type': 'text/html' } })],
];

for (const [name, answer] of MODES) {
  test(`no source reads as empty after ${name}`, async () => {
    reply = answer;
    const desk = getDesk('cuba-us'); const plans = {}; for (const [type, q] of Object.entries(Q)) plans[type] = (await plan({ q, type, spanHours: 168, deskId: 'cuba-us' })).query;
    const jobs = [];
    for (const c of connectors) {
      if (c.search) for (const t of c.accepts) if (plans[t] && (!c.when || c.when(plans[t]))) jobs.push([c, 'search', plans[t], t]);
      if (c.panel) jobs.push([c, 'panel', desk, 'desk']); if (c.layer) jobs.push([c, 'layer', desk.bbox, 'map']);
    }
    const results = await Promise.all(jobs.map(async ([c, m, arg, t]) => ({ who: `${c.id} ${m} ${t}`, state: (await run(c, m, arg)).state })));
    assert.ok(results.length > 150, 'the connectors were exercised');
    assert.deepEqual(results.filter((r) => r.state !== 'failed'), []);
  });
}

test('a real "not found" answer is still an answer, in the service’s own format', async () => {
  const json = (body) => () => new Response(JSON.stringify(body), { status: 404, headers: { 'content-type': 'application/json' } });
  const one = async (id, type, reg = 'N999ZZ') => { const c = connectors.find((x) => x.id === id); return run(c, 'search', (await plan({ q: Q[type].replace('N628TS', reg), type, spanHours: 72, deskId: 'cuba-us' })).query); };
  reply = json({ response: 'unknown aircraft' }); const unknown = await one('adsbdb', 'aircraft'); assert.equal(unknown.state, 'empty'); assert.match(unknown.note, /Not in this register/);
  reply = json({ message: 'Not Found' }); assert.equal((await one('adsbdb', 'aircraft', 'N998ZZ')).state, 'failed');
});
