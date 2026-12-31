import crypto from 'node:crypto';

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', hellip: '…', aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Ntilde: 'Ñ', uuml: 'ü', iexcl: '¡', iquest: '¿' };
export function decodeEntities(s) {
  return String(s ?? '').replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m; }
    return ENT[e] ?? m;
  });
}
/** HTML → plain text. The browser only ever receives text, never source HTML. */
export function cleanText(s) {
  const strip = (x) => x.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]*>/g, ' ');
  return decodeEntities(strip(decodeEntities(strip(String(s ?? ''))))).replace(/[\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '').replace(/\s+/g, ' ').trim();
}
/** Returns ISO UTC or null. Never invents a date. Strings without a zone are treated as UTC only if `assumeUTC`. */
export function toISO(v, { assumeUTC = false } = {}) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') { const d = new Date(v < 1e11 ? v * 1000 : v); return isNaN(d) ? null : d.toISOString(); }
  let s = String(v).trim();
  const compact = s.match(/^(\d{4})(\d{2})(\d{2})T?(\d{2})(\d{2})(\d{2})Z?$/); // GDELT, Wayback
  if (compact) s = `${compact[1]}-${compact[2]}-${compact[3]}T${compact[4]}:${compact[5]}:${compact[6]}Z`;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return `${s}T00:00:00.000Z`; // callers must mark these dateOnly
  s = s.replace(/\bEDT$/, '-0400').replace(/\bEST$/, '-0500').replace(/\bUT$/, 'UTC');
  if (assumeUTC && !/(Z|[+-]\d{2}:?\d{2}|GMT|UTC)$/i.test(s)) s += /T\d/.test(s) ? 'Z' : ' UTC';
  const d = new Date(s);
  return isNaN(d) ? null : d.toISOString();
}
export function hash(...parts) { return crypto.createHash('sha256').update(parts.join('\u0000')).digest('hex').slice(0, 16); }
export function domainOf(url) { try { return new URL(url).hostname.replace(/^www\d?\./, '').toLowerCase(); } catch { return ''; } }
export function fold(s) { return String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
export function haversineKm(a, b, c, d) {
  const r = Math.PI / 180, x = Math.sin(((c - a) * r) / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(((d - b) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(x));
}
export function sinceISO(hours) { return new Date(Date.now() - hours * 3600e3).toISOString(); }
export function inBbox(lat, lon, [w, s, e, n]) { return lat >= s && lat <= n && (w <= e ? lon >= w && lon <= e : lon >= w || lon <= e); }
