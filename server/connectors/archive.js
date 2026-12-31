// Earlier versions of web pages.
import { HOST_PACING, SourceError } from '../fetcher.js';
import { makeItem } from '../item.js';
import { cleanText } from '../util.js';
import { badData, shortDate } from './geo.js';

HOST_PACING['web.archive.org'] = 2500;
HOST_PACING['archive.org'] = 1000;

const join = (...parts) => parts.filter(Boolean).join(' ');
const CDX = 'https://web.archive.org/cdx/search/cdx';
const OPTS = { ttl: 1800, timeout: 25000, retries: 0, maxBytes: 10e6 };
export const waybackTime = (ts) => { const m = String(ts || '').match(/^(\d{4})(\d{2})(\d{2})(\d{2})?(\d{2})?(\d{2})?/); return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4] || '00'}:${m[5] || '00'}:${m[6] || '00'}Z` : null; };
/** Rows come as lists under a header row. An empty list is a real "no copies". */
export function parseCDX(json) {
  if (!Array.isArray(json)) throw badData('The Wayback Machine'); if (!json.length) return []; const head = json[0]; if (!Array.isArray(head) || !head.includes('timestamp') || !head.includes('original')) throw badData('The Wayback Machine');
  return json.slice(1).filter((r) => Array.isArray(r) && r.length === head.length).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]]))).filter((r) => /^\d{14}$/.test(r.timestamp));
}
/** The quick lookup. Null means it lists no copy, which is known to be wrong at times. */
export function parseAvailability(json) { if (json?.error) throw new SourceError(`The Wayback Machine reported an error: ${cleanText(json.error.message || json.error.code || json.error)}`, 'error'); if (!json || typeof json.archived_snapshots !== 'object') throw badData('The Wayback Machine'); const c = json.archived_snapshots?.closest; return c?.available && c.timestamp ? { timestamp: c.timestamp, statuscode: c.status, original: json.url } : null; }
const excluded = (e) => /blocked site|AdministrativeAccessControl|RobotAccessControl/i.test(`${e.detail || ''} ${e.message}`);
const statusText = (s) => (!s || s === '-' ? null : s === '200' ? 'Page loaded normally' : /^3/.test(s) ? `Sent the visitor elsewhere (${s})` : s === '404' ? 'Page not found (404)' : `Error or refusal (${s})`);
export function copyItem(connector, row, label, page, meta) {
  const at = waybackTime(row.timestamp); const original = row.original || page;
  return makeItem(connector, { kind: 'reference', key: `${row.timestamp}:${original}`, title: `${label} ${shortDate(Date.parse(at))}, ${at.slice(11, 16)} UTC`, url: `https://web.archive.org/web/${row.timestamp}/${original}`, time: at, timeKind: 'captured', facts: [['What the archive saw', statusText(row.statuscode)], ['Address', original], ['Page fingerprint', row.digest]], links: row.statuscode === '200' ? [{ label: 'Without the archive’s toolbar', url: `https://web.archive.org/web/${row.timestamp}id_/${original}` }] : [] }, meta);
}

export default [
  {
    id: 'wayback', name: 'Wayback Machine', group: 'archive', homepage: 'https://web.archive.org/', hosts: ['web.archive.org', 'archive.org'], timeout: 80000,
    about: 'What did this page say before, and when did it change or vanish?', caveat: 'Many pages were never saved. A new fingerprint can be only a new advert or date, so open both copies and compare.',
    accepts: ['url', 'domain'],
    async search(q, ctx) {
      const page = q.type === 'url' ? q.ids.url.replace(/#.*$/, '') : q.ids.domain; const cdx = (extra) => ctx.getJSON(`${CDX}?${new URLSearchParams({ url: page, output: 'json', fl: 'timestamp,original,statuscode,digest', ...extra })}`, OPTS);
      const quick = async () => { const r = await ctx.getJSON(`https://archive.org/wayback/available?${new URLSearchParams({ url: page })}`, OPTS); return { r, row: parseAvailability(r.json) }; };
      const save = `To save a copy now, open https://web.archive.org/save/ and paste the address.`;
      let r, rows; try { r = await cdx({ collapse: 'digest', limit: '-100' }); rows = parseCDX(r.json); } catch (e) {
        if (excluded(e)) return { items: [], note: 'The Internet Archive does not show this site, at the owner’s request or by its own rules. Copies may exist elsewhere.' };
        if (e.kind === 'cancelled' || e.kind === 'rate-limited') throw e; let alt; try { alt = await quick(); } catch { throw e; }
        if (!alt.row) throw e; return { items: [copyItem(this, alt.row, 'Newest copy found,', page, alt.r)], note: `The full history did not load (${e.message}) This is the one copy the quick lookup gave; there may be more.` };
      }
      if (!rows.length) { let alt = null, failed = ''; try { alt = await quick(); } catch (e) { failed = `A second check failed (${e.message})`; } return alt?.row ? { items: [copyItem(this, alt.row, 'Copy from', page, alt.r)], note: 'The history list is empty, but the quick lookup found this copy.' } : { items: [], note: join('The Wayback Machine has no copy of this address.', failed, save) }; }
      rows.sort((a, b) => b.timestamp.localeCompare(a.timestamp)); let first = null, firstNote = ''; if (rows.length >= 100) { try { const f = await cdx({ limit: '1' }); const row = parseCDX(f.json)[0]; if (row && row.timestamp < rows.at(-1).timestamp) first = copyItem(this, row, 'First copy,', page, f); } catch (e) { firstNote = `The first copy could not be looked up (${e.message})`; } }
      const items = rows.slice(0, 40).map((row, i) => copyItem(this, row, i === 0 ? 'Newest version on file, saved' : !first && i === rows.length - 1 ? 'First copy,' : 'Different version, saved', page, r)); if (first) items.push(first); else if (rows.length > 40) items.push(copyItem(this, rows.at(-1), rows.length >= 100 ? 'Older version, saved' : 'First copy,', page, r));
      return { items, total: rows.length, note: join(`${rows.length >= 100 ? 'At least 100' : rows.length} version${rows.length === 1 ? '' : 's'} on file. Each line is a copy that differs from the one before it.`, q.type === 'domain' && 'This covers the front page only.', firstNote, save) };
    },
  },
];
