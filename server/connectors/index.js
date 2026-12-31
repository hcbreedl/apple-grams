import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { defineKey } from '../config.js';

defineKey('CONTACT_EMAIL', { label: 'Contact email for SEC', signup: 'https://www.sec.gov/os/accessing-edgar-data', gives: 'SEC company filings. The SEC requires a contact address with every request; it is sent only to sec.gov.', notSecret: true });

// Tests point this at a folder of stand-in sources.
const here = process.env.DESK_CONNECTORS_DIR || path.dirname(fileURLToPath(import.meta.url));
export const connectors = [];
for (const f of fs.readdirSync(here).filter((n) => n.endsWith('.js') && n !== 'index.js').sort()) {
  const mod = await import(pathToFileURL(path.join(here, f)).href);
  for (const c of mod.default || []) {
    if (connectors.some((x) => x.id === c.id)) throw new Error(`Duplicate connector id ${c.id} in ${f}`);
    connectors.push(Object.freeze({ keys: [], hosts: [], accepts: [], caveat: '', ...c }));
  }
}
export const byId = new Map(connectors.map((c) => [c.id, c]));
