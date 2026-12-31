// Reads the parts of a web page that say where and when it comes from. Runs in a worker, because the page may be hostile.
import { cleanText, decodeEntities, fold, plainText, tagsNamed, toISO } from './util.js';

export function extractPage(html, url) {
  const meta = {};
  for (const tag of tagsNamed(html, 'meta')) {
    const key = (tag.match(/\b(?:property|name|itemprop|http-equiv)\s*=\s*["']([^"']+)["']/i) || [])[1]; const val = (tag.match(/\bcontent\s*=\s*"([^"]*)"/i) || tag.match(/\bcontent\s*=\s*'([^']*)'/i) || [])[1];
    if (key && val != null && !(key.toLowerCase() in meta)) meta[key.toLowerCase()] = decodeEntities(val).trim();
  }
  const ld = [];
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { const walk = (n) => { if (Array.isArray(n)) n.forEach(walk); else if (n && typeof n === 'object') { ld.push(n); if (n['@graph']) walk(n['@graph']); } }; walk(JSON.parse(m[1].trim())); } catch { /* malformed publisher data */ }
  }
  const article = ld.find((n) => /Article|Posting|Report/i.test(String(n['@type']))) || {};
  const nameOf = (v) => (Array.isArray(v) ? v.map(nameOf).filter(Boolean).join(', ') : typeof v === 'object' && v ? v.name || '' : String(v || ''));
  const dates = [];
  const put = (label, raw) => { const iso = toISO(raw); if (iso && !dates.some((d) => d.label === label)) dates.push({ label, time: iso, dateOnly: /^\d{4}-\d{2}-\d{2}$/.test(String(raw).trim()), raw: String(raw).slice(0, 60) }); };
  put('Published (structured data)', article.datePublished); put('Modified (structured data)', article.dateModified);
  put('Published (page metadata)', meta['article:published_time'] || meta.datepublished || meta['parsely-pub-date'] || meta.date || meta['dc.date'] || meta.pubdate);
  put('Modified (page metadata)', meta['article:modified_time'] || meta['og:updated_time'] || meta.datemodified || meta['last-modified']);
  const path = url.match(/\/((?:19|20)\d{2})[/-](0?[1-9]|1[0-2])(?:[/-](0?[1-9]|[12]\d|3[01]))?(?:\/|-|$)/);
  if (path?.[3]) put('Date in the web address', `${path[1]}-${path[2].padStart(2, '0')}-${path[3].padStart(2, '0')}`);
  const canonical = decodeEntities((tagsNamed(html, 'link').find((t) => /\brel=["']?canonical\b/i.test(t))?.match(/href=["']([^"']+)/i) || [])[1] || '');
  const at = html.search(/<body/i); const body = plainText(at < 0 ? html : html.slice(at), ['script', 'style', 'nav', 'header', 'footer', 'aside', 'form', 'noscript', 'svg']);
  return {
    title: cleanText(article.headline || meta['og:title'] || (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || ''),
    description: cleanText(meta['og:description'] || meta.description || article.description || '').slice(0, 600),
    author: cleanText(nameOf(article.author) || meta.author || meta['article:author'] || '').slice(0, 200) || null,
    publisher: cleanText(nameOf(article.publisher) || meta['og:site_name'] || '').slice(0, 120) || null,
    image: [article.image, meta['og:image']].map((v) => (Array.isArray(v) ? v[0] : v)).map((v) => (v && typeof v === 'object' ? v.url : v)).find((v) => /^https?:\/\//.test(v || '')) || null,
    canonical: /^https?:\/\//.test(canonical) ? canonical : null, dates, lang: (tagsNamed(html, 'html')[0]?.match(/\blang=["']?([\w-]+)/i) || [])[1] || null, text: body.slice(0, 6000),
  };
}

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'], DIAS = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'], MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
/** Finds “Monday, December 29” style dates whose weekday does not match the calendar. */
export function weekdayErrors(text, year) {
  const out = []; const f = fold(text);
  const test = (dayName, d, mon, y, phrase) => { const w = Math.max(DAYS.indexOf(dayName), DIAS.indexOf(dayName)); const m = Math.max(MONTHS.indexOf(mon.slice(0, 3)), MESES.indexOf(mon.slice(0, 3))); if (w < 0 || m < 0 || d < 1 || d > 31) return; const real = new Date(Date.UTC(y || year, m, d)).getUTCDay(); if (real !== w && !out.some((o) => o.phrase === phrase)) out.push({ phrase, actual: DAYS[real][0].toUpperCase() + DAYS[real].slice(1) }); };
  const names = [...DAYS, ...DIAS].join('|');
  for (const m of f.matchAll(new RegExp(`\\b(${names}),?\\s+(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:de\\s+|of\\s+)?([a-z]{3,10})\\b(?:,?\\s+(?:de\\s+)?(20\\d{2}))?`, 'g'))) test(m[1], Number(m[2]), m[3], Number(m[4]), m[0]);
  for (const m of f.matchAll(new RegExp(`\\b(${names}),?\\s+([a-z]{3,9})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(20\\d{2}))?`, 'g'))) test(m[1], Number(m[3]), m[2], Number(m[4]), m[0]);
  return out;
}
