// Works out what the user typed, so the right sources run. Always overridable in the UI.
import net from 'node:net';
import { countriesIn, countryByName } from './places.js';
import { parseCoords } from '../public/js/coords.js';

export const TYPES = {
  topic: 'News or claim', place: 'Place', person: 'Person', company: 'Company or organisation', vessel: 'Vessel', aircraft: 'Aircraft',
  domain: 'Website', url: 'Web page', ip: 'IP address', asn: 'Network (ASN)', cve: 'Vulnerability', wallet: 'Crypto wallet', lei: 'Legal entity ID', docket: 'Court case',
};
export function imoValid(d) { if (!/^\d{7}$/.test(d)) return false; let s = 0; for (let i = 0; i < 6; i += 1) s += Number(d[i]) * (7 - i); return s % 10 === Number(d[6]); }

const COMMON_TLD = /\.(com|org|net|gov|mil|edu|int|info|biz|io|co|cu|ru|cn|ir|ve|mx|es|uk|us|ca|de|fr|it|br|ar|cl|ni|news|online|site|xyz|top|app|dev|tv|me|cc|club|live|shop|store|pro|eu|nl|be|ch|at|se|no|fi|dk|pl|ua|tr|in|jp|kr|tw|hk|sg|au|nz|za|ng|ke|eg|il|sa|ae|qa|cat|link|media|agency|global|world|tech|ai)$/i;

export function detect(raw) {
  const s = String(raw || '').trim().replace(/^["“”]+(?=\S+["“”]?$)|["“”]+$/g, '').trim();
  const q = { raw: String(raw || '').trim(), text: s, type: 'topic', ids: {}, why: 'Free text' };
  if (!s) return q;
  const set = (type, ids, why) => Object.assign(q, { type, ids, why });
  let m;
  if ((m = s.match(/^CVE[-\s]?(\d{4})[-\s](\d{4,7})$/i))) return set('cve', { cve: `CVE-${m[1]}-${m[2]}` }, 'Matches the CVE number format');
  if (/^https?:\/\/\S+$/i.test(s)) { try { const u = new URL(s); return set('url', { url: u.href, domain: u.hostname.replace(/^www\./, '') }, 'Web address'); } catch { /* fall through */ } }
  if (net.isIP(s)) return set('ip', { ip: s }, 'IP address format');
  if ((m = s.match(/^AS\s?(\d{1,10})$/i))) return set('asn', { asn: m[1] }, 'Network number format');
  const at = parseCoords(s); if (at) return set('place', at, 'Coordinates (latitude, longitude)');
  if ((m = s.match(/^IMO\s?:?\s?(\d{7})$/i)) || ((m = s.match(/^(\d{7})$/)) && imoValid(m[1]))) return set('vessel', { imo: m[1], imoOk: imoValid(m[1]) }, imoValid(m[1]) ? 'Valid IMO ship number' : 'IMO format, but the check digit is wrong');
  if ((m = s.match(/^MMSI\s?:?\s?(\d{9})$/i)) || (m = s.match(/^([2-7]\d{8})$/))) return set('vessel', { mmsi: m[1] }, 'Nine-digit ship radio ID (MMSI)');
  if ((m = s.match(/^(?:hex|icao)\s?:?\s?([0-9a-f]{6})$/i))) return set('aircraft', { hex: m[1].toLowerCase() }, 'Aircraft transponder code');
  if (/^N[1-9]\d{0,4}$|^N[1-9]\d{0,3}[A-HJ-NP-Z]$|^N[1-9]\d{0,2}[A-HJ-NP-Z]{2}$/.test(s) && s.length > 3) return set('aircraft', { reg: s }, 'US aircraft registration format');
  if (/^(CU-[A-Z]\d{3,4}|[A-Z]{1,2}-[A-Z]{3,4}|YV\d{3,4}|RA-\d{5})$/.test(s) && !/^(US|UK|EU|UN)-/.test(s) && !countryByName(s.split('-')[1])) return set('aircraft', { reg: s }, 'Aircraft registration format');
  if (/^[A-Z]{3}\d{1,4}[A-Z]{0,2}$/.test(s) && !/^(COP|ISO|MH|CVE)/.test(s)) return set('aircraft', { callsign: s }, 'Looks like a flight callsign');
  if (/^0x[0-9a-f]{40}$/i.test(s) || /^(bc1[a-z0-9]{25,62}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/.test(s) || /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(s)) return set('wallet', { wallet: s }, 'Crypto wallet address format');
  if (/^[A-Z0-9]{18}\d{2}$/.test(s) && /[A-Z]/.test(s)) return set('lei', { lei: s }, 'Legal Entity Identifier format');
  if ((m = s.match(/^(\d:)?(\d{2})-(cv|cr|mj|mc|md|bk)-(\d{3,6})\S*$/i))) return set('docket', { docket: s }, 'Federal court docket format');
  // A web address pasted without its "https://".
  if ((m = s.match(/^((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,})(\/\S*)$/i)) && (COMMON_TLD.test(m[1]) || /^www\./i.test(m[1]))) {
    try { const u = new URL(`https://${s}`); return m[2] === '/' ? set('domain', { domain: u.hostname.replace(/^www\./, '') }, 'Website name') : set('url', { url: u.href, domain: u.hostname.replace(/^www\./, '') }, 'Web address'); } catch { /* fall through */ }
  }
  if (/^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/i.test(s) && COMMON_TLD.test(s)) return set('domain', { domain: s.toLowerCase().replace(/^www\./, '') }, 'Website name');
  if ((m = s.match(/^(M\/[VT]|MV|MT|USS|USCGC|USNS|HMS|SS|m\/?v|m\/t|uss|uscgc)\s+(\S.*)$/))) {
    // "MV Grace fuel Cuba": the name ends where the ordinary words begin. All-lowercase input gives no such clue, so it is kept whole.
    // Joining words stay when a capitalised word follows ("Star of the Sea"), and a country or city after the name is not part of it.
    const words = m[2].split(/\s+/); const joins = /^(?:of|the|and|de|del|la|las|los|el|y|e|do|da|dos|van|der|den|von)$/; let end = words.findIndex((w, i) => /^\p{Ll}/u.test(w) && !(i > 0 && joins.test(w) && /^\p{Lu}/u.test(words.slice(i + 1).find((x) => !joins.test(x)) || ''))); if (end === 0 && /^SS$/.test(m[1])) return q;
    let last = end > 0 ? end : words.length; while (last > 1 && !joins.test(words[last - 2]) && /^\p{Lu}/u.test(words[last - 1]) && countriesIn(words[last - 1]).length) last -= 1; if (last < words.length) end = last;
    const name = (end > 0 ? words.slice(0, end) : words).join(' ').replace(/[,:;.]+$/, '');
    return set('vessel', { name: /^(M\/?[VT]|SS)$/i.test(m[1]) ? name : `${m[1].toUpperCase()} ${name}` }, end > 0 ? `Ship name prefix. Searching for the ship “${name}”` : 'Ship name prefix');
  }
  // A name, not a sentence that happens to end in "Bank": every word is capitalised, unless the suffix leaves no doubt.
  const plainName = s.split(/\s+/).every((w) => /^[\p{Lu}\d&(]/u.test(w) || /^(of|the|and|de|del|la|y|e|do|da|for)$/.test(w)) && !/\b(raid|attack|strike|explosion|protest|killed|near|against|war|crisis|news)s?\b/i.test(s);
  if ((/\b(inc|llc|ltd|corp|corporation|plc|gmbh|s\.?r\.?l\.?)\.?$/i.test(s) || (plainName && /(?:\b(company|holdings|group|bank)|\sS\.?A\.?)$/i.test(s))) && !/\b(west|east|left|right|river|world) bank$/i.test(s.replace(/^(the )?world bank$/i, 'x')) && !/\bU\.?\s?S\.?\s?A\.?$/.test(s) && s.split(/\s+/).length <= 7) return set('company', { name: s }, 'Ends in a company suffix');
  return q;
}
