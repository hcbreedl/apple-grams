// Settings and API keys. Keys live only in data/ on this machine (git-ignored) or in environment variables.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_DIR = process.env.DESK_DATA_DIR || path.join(ROOT, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });

const KEYS_FILE = path.join(DATA_DIR, 'keys.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');

// Damaged files found at start-up, shown in the page so a loss is never silent.
const damaged = [];
export const storageProblems = () => [...damaged];
const isRecord = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
/** True for a list of records that each carry these text fields and these lists. */
export const listOf = (texts = [], lists = []) => (v) => Array.isArray(v) && v.every((x) => isRecord(x) && texts.every((k) => typeof x[k] === 'string') && lists.every((k) => Array.isArray(x[k])));
export function readJSON(file, fallback, fits = Array.isArray(fallback) ? listOf() : isRecord) {
  // Readable JSON of the wrong shape (a hand edit, a sync clash) is damage too.
  const parse = (f) => { const v = JSON.parse(fs.readFileSync(f, 'utf8')); if (!fits(v)) throw new Error('not the expected shape'); return v; };
  try { return parse(file); } catch (e) {
    const backup = (() => { try { return parse(`${file}.bak`); } catch { return null; } })();
    if (e.code === 'ENOENT') return backup ?? structuredClone(fallback);
    // Never silently discard the user's data: keep the unreadable file aside and say so.
    const kept = `${file}.corrupt-${Date.now()}`; try { fs.renameSync(file, kept); } catch { /* cannot be moved, so it stays where it is */ }
    const name = path.basename(file, '.json');
    damaged.push({ file: path.basename(file), kept, text: backup ? `The saved ${name} file was damaged. The previous version was restored, so the last change may be missing.` : `The saved ${name} file was damaged and could not be read, so it starts empty.` });
    if (backup) try { writeJSON(file, backup, { keepBackup: false }); } catch { /* reported on the next save */ }
    return backup ?? structuredClone(fallback);
  }
}

/** Writes a whole new file, then swaps it in. The previous version stays as .bak unless told otherwise. */
export function writeJSON(file, value, { keepBackup = true } = {}) {
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(value, null, 2), { mode: 0o600 });
    if (keepBackup) { if (fs.existsSync(file)) fs.renameSync(file, `${file}.bak`); } else fs.rmSync(`${file}.bak`, { force: true });
    fs.renameSync(tmp, file);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    if (['ENOSPC', 'EDQUOT'].includes(e.code)) throw new Error('Not saved: this computer’s disk is full. Free some space, then try again.');
    if (['EACCES', 'EPERM', 'EROFS'].includes(e.code)) throw new Error(`Not saved: this computer does not allow writing to ${path.dirname(file)}.`);
    throw e;
  }
}

// Every optional key a connector may ask for. `signup` is shown in Settings.
export const KEY_DEFS = {};
export function defineKey(name, def) { KEY_DEFS[name] = def; }

let keys = readJSON(KEYS_FILE, {});
export function getKey(name) { return (process.env[name] || keys[name] || '').trim(); }
export function setKey(name, value) {
  if (!Object.hasOwn(KEY_DEFS, name)) throw new Error('Unknown key name');
  const next = { ...keys }; if (value) next[name] = String(value).trim(); else delete next[name];
  writeJSON(KEYS_FILE, next, { keepBackup: false }); keys = next; // a removed key must not live on in a backup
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
