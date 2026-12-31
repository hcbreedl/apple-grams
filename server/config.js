// Settings and API keys. Keys live only in data/ on this machine (git-ignored) or in environment variables.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_DIR = process.env.DESK_DATA_DIR || path.join(ROOT, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });

const KEYS_FILE = path.join(DATA_DIR, 'keys.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');

export function readJSON(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) {
    if (e.code !== 'ENOENT') {
      // Never silently discard the user's data: keep the unreadable file aside.
      try { fs.copyFileSync(file, `${file}.corrupt-${Date.now()}`); } catch { /* nothing to keep */ }
    }
    return structuredClone(fallback);
  }
}

export function writeJSON(file, value) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, file);
}

// Every optional key a connector may ask for. `signup` is shown in Settings.
export const KEY_DEFS = {};
export function defineKey(name, def) { KEY_DEFS[name] = def; }

let keys = readJSON(KEYS_FILE, {});
export function getKey(name) { return (process.env[name] || keys[name] || '').trim(); }
export function setKey(name, value) {
  if (!Object.hasOwn(KEY_DEFS, name)) throw new Error('Unknown key name');
  if (value) keys[name] = String(value).trim(); else delete keys[name];
  writeJSON(KEYS_FILE, keys);
}
export function keyStatus() {
  return Object.entries(KEY_DEFS).map(([name, d]) => ({
    name, ...d, set: Boolean(getKey(name)), fromEnv: Boolean(process.env[name]),
  }));
}
export function allSecretValues() {
  return Object.entries(KEY_DEFS).filter(([, d]) => !d.notSecret).map(([n]) => getKey(n)).filter((v) => v.length >= 6);
}

const DEFAULT_SETTINGS = { activeDesk: 'cuba-us', theme: 'system', watchMinutes: 10, aiModel: 'claude-opus-5-6', notifications: false };
let settings = { ...DEFAULT_SETTINGS, ...readJSON(SETTINGS_FILE, {}) };
export function getSettings() { return { ...settings }; }
export function updateSettings(patch) {
  for (const k of Object.keys(DEFAULT_SETTINGS)) if (Object.hasOwn(patch, k) && typeof patch[k] === typeof DEFAULT_SETTINGS[k]) settings[k] = patch[k];
  settings.watchMinutes = Math.min(720, Math.max(5, Math.round(settings.watchMinutes) || 10));
  writeJSON(SETTINGS_FILE, settings);
  return getSettings();
}
