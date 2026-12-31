// Runs the dashboard on made-up data, with no internet. For checking the interface only.
//   node dev/mock/start.js
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CORPUS } from '../../test/scenarios/corpus.js';

const here = path.dirname(fileURLToPath(import.meta.url));
process.env.DESK_CONNECTORS_DIR = path.join(here, 'connectors');
process.env.DESK_DATA_DIR ||= fs.mkdtempSync(path.join(os.tmpdir(), 'desk-mock-'));
process.env.NO_OPEN = '1';
const x = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const newest = Math.max(...CORPUS.map((c) => Date.parse(c.time)));
export const shift = Date.now() - newest - 40 * 60e3; // keep the corpus recent relative to today
const rss = (rows) => `<?xml version="1.0"?><rss version="2.0"><channel><title>t</title>${rows.map((r) => `<item><title>${x(r.title)}</title><link>${x(r.url)}</link><pubDate>${new Date(Date.parse(r.time) + shift).toUTCString()}</pubDate></item>`).join('')}</channel></rss>`;
globalThis.fetch = async (url) => {
  const host = new URL(String(url)).hostname.replace(/^(www|feeds|rss|en)\./, '').split('.').slice(-2)[0];
  const rows = CORPUS.filter((c) => new URL(c.site).hostname.includes(host));
  if (!rows.length) throw new TypeError('fetch failed');
  return new Response(rss(rows), { status: 200, headers: { 'content-type': 'application/rss+xml' } });
};
process.argv[1] = path.join(here, '..', '..', 'server', 'index.js');
await import('../../server/index.js');
