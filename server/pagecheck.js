// Opens one web page the user asks about and reports what the page itself says about its origin and dates.
import crypto from 'node:crypto';
import { getUserURL, SourceError } from './fetcher.js';
import { cleanText, decodeEntities, domainOf, fold, toISO } from './util.js';
import { outletFor } from './outlets.js';

export function extractPage(html, url) {
  const meta = {};
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = m[0]; const key = (tag.match(/\b(?:property|name|itemprop|http-equiv)\s*=\s*["']([^"']+)["']/i) || [])[1]; const val = (tag.match(/\bcontent\s*=\s*"([^"]*)"/i) || tag.match(/\bcontent\s*=\s*'([^']*)'/i) || [])[1];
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
  const canonical = decodeEntities((html.match(/<link[^>]+rel=["']canonical["'][^>]*>/i)?.[0].match(/href=["']([^"']+)/i) || [])[1] || '');
  const body = cleanText(html.replace(/<(nav|header|footer|aside|form|noscript|svg)\b[\s\S]*?<\/\1>/gi, ' ').replace(/^[\s\S]*?<body/i, '<body'));
  return {
    title: cleanText(article.headline || meta['og:title'] || (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || ''),
    description: cleanText(meta['og:description'] || meta.description || article.description || '').slice(0, 600),
    author: cleanText(nameOf(article.author) || meta.author || meta['article:author'] || '').slice(0, 200) || null,
    publisher: cleanText(nameOf(article.publisher) || meta['og:site_name'] || '').slice(0, 120) || null,
    image: [article.image, meta['og:image']].map((v) => (Array.isArray(v) ? v[0] : v)).map((v) => (v && typeof v === 'object' ? v.url : v)).find((v) => /^https?:\/\//.test(v || '')) || null,
    canonical: /^https?:\/\//.test(canonical) ? canonical : null, dates, lang: (html.match(/<html[^>]+lang=["']([\w-]+)/i) || [])[1] || null, text: body.slice(0, 6000),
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

export async function checkPage(raw, signal) {
  const r = await getUserURL(raw, { signal, maxBytes: 6_000_000, timeout: 20000, retries: 0 });
  const type = (r.headers['content-type'] || '').split(';')[0].trim();
  const out = {
    requested: raw, finalUrl: r.finalUrl, hops: r.hops, status: r.status, contentType: type, bytes: r.body.length, sha256: crypto.createHash('sha256').update(r.body).digest('hex'),
    retrievedAt: r.fetchedAt, lastModified: toISO(r.headers['last-modified']), outlet: outletFor(domainOf(r.finalUrl)), warnings: [],
  };
  if (/html|xml/.test(type) || !type) Object.assign(out, extractPage(r.body.toString('utf8'), r.finalUrl));
  else if (!type.startsWith('image/') && type !== 'application/pdf') throw new SourceError(`This address returns ${type}, not a page that can be read.`, 'bad-data');
  if (out.canonical && domainOf(out.canonical) !== domainOf(out.finalUrl)) out.warnings.push(`The page names ${domainOf(out.canonical)} as the original publisher. Open that version instead.`);
  if (domainOf(raw) !== domainOf(out.finalUrl)) out.warnings.push(`The link redirected from ${domainOf(raw)} to ${domainOf(out.finalUrl)}.`);
  const pub = (out.dates || []).filter((d) => /Published|address/.test(d.label));
  if (pub.length > 1 && Math.max(...pub.map((d) => Date.parse(d.time))) - Math.min(...pub.map((d) => Date.parse(d.time))) > 2 * 864e5) out.warnings.push('The page gives publication dates that differ by more than two days. It may be an updated or reposted story.');
  const newest = pub.map((d) => Date.parse(d.time)).sort((a, b) => b - a)[0];
  if (newest && Date.now() - newest > 30 * 864e5) out.warnings.push(`This page is ${Math.round((Date.now() - newest) / 864e5)} days old. Old stories often resurface as if they were new.`);
  if (/html/.test(type) && !(out.dates || []).length) out.warnings.push('The page gives no machine-readable date. Check the text or web archives for when it appeared.');
  if (['satire', 'nonnews'].includes(out.outlet.tier)) out.warnings.push(`${out.outlet.name}: ${out.outlet.tier === 'satire' ? 'this is a satire site.' : 'this is not a news source.'}`);
  if (out.text) for (const w of weekdayErrors(out.text, new Date(newest || Date.now()).getUTCFullYear()).slice(0, 3)) out.warnings.push(`The text says “${w.phrase}”, but that date is a ${w.actual}. Check the date before using it.`);
  if (/xn--/.test(new URL(out.finalUrl).hostname)) out.warnings.push('The address uses special characters that can imitate another site’s name.');
  return out;
}
