// Asks every source one real question and reports which ones answer. Run: npm run check:sources
// Optional: npm run check:sources -- news usgs   (only sources whose id or group matches)
import { connectors, byId } from './connectors/index.js';
import { plan, run } from './engine.js';
import { getDesk } from './desks.js';
import { getFeed } from './feeds.js';
import { WORLD_FEEDS, CUBA_FEEDS } from './feedlist.js';

const SAMPLE = {
  topic: 'Cuba sanctions', place: 'Havana, Cuba', person: 'Raúl Castro', company: 'Sherritt International', vessel: 'IMO 9328716', aircraft: 'N628TS', domain: 'granma.cu', url: 'https://www.granma.cu/', ip: '1.1.1.1', asn: 'AS27725',
  cve: 'CVE-2021-44228', wallet: '149w62rY42aZBox8fGcmqNsXUzSStKeq8C', lei: '5493001KJTIIGC8Y1R12', docket: '1:22-cv-00394', hash: '44d88612fea8a8f36de82e1278abb02f',
};
const want = process.argv.slice(2).map((s) => s.toLowerCase());
const picked = connectors.filter((c) => !want.length || want.some((w) => c.id.includes(w) || c.group === w));
const desk = getDesk('cuba-us'); const rows = [];
const line = (r) => { rows.push(r); console.log(`${{ ok: 'ok     ', stale: 'saved  ', empty: 'empty  ', failed: 'FAILED ', 'needs-key': 'no key ' }[r.state] || r.state} ${r.name}${r.via ? ` (${r.via})` : ''}${r.n != null ? `, ${r.n}` : ''}${r.error ? `: ${r.error}` : ''}`); };
let next = 0;
async function worker() {
  while (next < picked.length) {
    const c = picked[next]; next += 1;
    if (c.search) {
      const type = c.accepts.find((t) => SAMPLE[t]) || 'topic';
      const { query } = await plan({ q: SAMPLE[type], type, spanHours: 24 * 30, deskId: 'cuba-us' });
      const r = await run(byId.get(c.id), 'search', query); line({ name: c.name, id: c.id, via: `search: ${SAMPLE[type]}`, state: r.state, n: r.items.length, error: r.error || r.note });
    }
    if (c.panel) { const r = await run(c, 'panel', desk); line({ name: c.name, id: c.id, via: 'board', state: r.state, n: r.items.length, error: r.error || r.note }); }
    if (c.layer) { const r = await run(c, 'layer', desk.bbox); line({ name: c.name, id: c.id, via: 'map', state: r.state, n: r.items.length, error: r.error || r.note }); }
  }
}
await Promise.all(Array.from({ length: 8 }, worker));
if (!want.length || want.includes('feeds')) await Promise.all([...CUBA_FEEDS, ...WORLD_FEEDS].map(async (f) => { try { const r = await getFeed(f.url, { ttl: 0, timeout: 20000 }); line({ name: f.name, via: 'feed', state: r.entries.length ? 'ok' : 'empty', n: r.entries.length }); } catch (e) { line({ name: f.name, via: 'feed', state: 'failed', error: e.message }); } }));
const count = (s) => rows.filter((r) => r.state === s).length;
console.log(`\n${count('ok') + count('stale')} answered, ${count('empty')} empty, ${count('failed')} failed, ${count('needs-key')} need a key.`);
process.exit(0);
