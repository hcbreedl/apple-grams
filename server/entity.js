// Works out what the user typed, so the right sources run. Always overridable in the UI.
import net from 'node:net';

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
  if ((m = s.match(/^([+-]?\d{1,2}(?:\.\d+)?)\s*°?\s*([NS])?[\s,;]+([+-]?\d{1,3}(?:\.\d+)?)\s*°?\s*([EWO])?$/i)) && (/\./.test(s) || m[2] || /,/.test(s))) {
    let lat = Number(m[1]), lon = Number(m[3]);
    if (/s/i.test(m[2] || '')) lat = -Math.abs(lat); if (/[wo]/i.test(m[4] || '')) lon = -Math.abs(lon);
    if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) return set('place', { lat, lon }, 'Coordinates (latitude, longitude)');
  }
  if ((m = s.match(/^IMO\s?:?\s?(\d{7})$/i)) || ((m = s.match(/^(\d{7})$/)) && imoValid(m[1]))) return set('vessel', { imo: m[1], imoOk: imoValid(m[1]) }, imoValid(m[1]) ? 'Valid IMO ship number' : 'IMO format, but the check digit is wrong');
  if ((m = s.match(/^MMSI\s?:?\s?(\d{9})$/i)) || (m = s.match(/^([2-7]\d{8})$/))) return set('vessel', { mmsi: m[1] }, 'Nine-digit ship radio ID (MMSI)');
  if ((m = s.match(/^(?:hex|icao)\s?:?\s?([0-9a-f]{6})$/i))) return set('aircraft', { hex: m[1].toLowerCase() }, 'Aircraft transponder code');
  if (/^N[1-9]\d{0,4}$|^N[1-9]\d{0,3}[A-HJ-NP-Z]$|^N[1-9]\d{0,2}[A-HJ-NP-Z]{2}$/.test(s) && s.length > 3) return set('aircraft', { reg: s }, 'US aircraft registration format');
  if (/^(CU-[A-Z]\d{3,4}|[A-Z]{1,2}-[A-Z]{3,4}|YV\d{3,4}|RA-\d{5})$/.test(s)) return set('aircraft', { reg: s }, 'Aircraft registration format');
  if (/^[A-Z]{3}\d{1,4}[A-Z]{0,2}$/.test(s) && !/^(COP|ISO|MH|CVE)/.test(s)) return set('aircraft', { callsign: s }, 'Looks like a flight callsign');
  if (/^0x[0-9a-f]{40}$/i.test(s) || /^(bc1[a-z0-9]{25,62}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/.test(s) || /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(s)) return set('wallet', { wallet: s }, 'Crypto wallet address format');
  if (/^[A-Z0-9]{18}\d{2}$/.test(s) && /[A-Z]/.test(s)) return set('lei', { lei: s }, 'Legal Entity Identifier format');
  if ((m = s.match(/^(\d:)?(\d{2})-(cv|cr|mj|mc|md|bk)-(\d{3,6})\S*$/i))) return set('docket', { docket: s }, 'Federal court docket format');
  if (/^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/i.test(s) && COMMON_TLD.test(s)) return set('domain', { domain: s.toLowerCase().replace(/^www\./, '') }, 'Website name');
  if ((m = s.match(/^(M\/[VT]|MV|MT|USS|USCGC|USNS|HMS|SS|m\/?v|m\/t|uss|uscgc)\s+(\S.*)$/))) {
    // "MV Grace fuel Cuba": the name ends where the ordinary words begin. All-lowercase input gives no such clue, so it is kept whole.
    const words = m[2].split(/\s+/); const end = words.findIndex((w) => /^\p{Ll}/u.test(w)); const name = (end > 0 ? words.slice(0, end) : words).join(' ').replace(/[,:;.]+$/, '');
    return set('vessel', { name: /^(M\/?[VT]|SS)$/i.test(m[1]) ? name : `${m[1].toUpperCase()} ${name}` }, end > 0 ? `Ship name prefix. Searching for the ship “${name}”` : 'Ship name prefix');
  }
  if (/\b(inc|llc|ltd|corp|corporation|company|plc|gmbh|s\.?a\.?|s\.?r\.?l\.?|holdings|group|bank)\.?$/i.test(s) && s.split(/\s+/).length <= 7) return set('company', { name: s }, 'Ends in a company suffix');
  return q;
}
