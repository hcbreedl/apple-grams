// One running copy per data folder.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { DATA_DIR } from './config.js';

const LOCK = path.join(DATA_DIR, 'running.json');
/** Stands for this data folder, without telling anyone where it is. */
export const instanceId = crypto.createHash('sha256').update(fs.realpathSync(DATA_DIR)).digest('hex').slice(0, 16);
const ping = (port) => new Promise((resolve) => {
  const req = http.get({ host: '127.0.0.1', port, path: '/api/ping', headers: { host: `127.0.0.1:${port}` }, timeout: 1500, agent: false }, (res) => { let t = ''; res.setEncoding('utf8'); res.on('data', (c) => { t += c; if (t.length > 500) req.destroy(); }); res.on('end', () => { try { const j = JSON.parse(t); resolve(j.app === 'situation-desk' && j.instance === instanceId); } catch { resolve(false); } }); });
  req.on('timeout', () => req.destroy()); req.on('error', () => resolve(false)); req.on('close', () => resolve(false));
});
/** The port of a copy already using this data folder, or null. */
export async function openRunning(port) {
  let at = port; if (!at) try { at = JSON.parse(fs.readFileSync(LOCK, 'utf8')).port; } catch { return null; }
  return Number.isInteger(at) && at > 0 && at < 65536 && await ping(at) ? at : null;
}
export function claim(port) {
  try { fs.writeFileSync(LOCK, JSON.stringify({ port, pid: process.pid }), { mode: 0o600 }); } catch { /* the port check still protects a second start */ }
  const clear = () => { try { if (JSON.parse(fs.readFileSync(LOCK, 'utf8')).pid === process.pid) fs.unlinkSync(LOCK); } catch { /* gone already */ } };
  process.on('exit', clear); for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => process.exit(0));
}
