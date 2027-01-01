// Opens one web page the user asks about and reports what the page itself says about its origin and dates.
import crypto from 'node:crypto';
import { Worker } from 'node:worker_threads';
import { decode, getUserURL, SourceError } from './fetcher.js';
import { weekdayErrors } from './pageparse.js';
import { domainOf, toISO } from './util.js';
import { outletFor } from './outlets.js';
export { extractPage, weekdayErrors } from './pageparse.js';

/** A page can be built to make reading it take forever, so it gets its own thread and five seconds. */
export function readPage(html, url, limit = 5000) {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./pageworker.js', import.meta.url), { workerData: { html, url }, resourceLimits: { maxOldGenerationSizeMb: 256 } });
    const t = setTimeout(() => { w.terminate(); reject(new SourceError('This page took too long to read and was stopped. Its code is unusual, which can be deliberate.', 'bad-data')); }, limit);
    w.once('message', (m) => { clearTimeout(t); resolve(m); }); w.once('error', () => { clearTimeout(t); reject(new SourceError('This page could not be read.', 'bad-data')); });
  });
}

export async function checkPage(raw, signal) {
  const r = await getUserURL(raw, { signal, maxBytes: 6_000_000, timeout: 20000, retries: 0 });
  const type = (r.headers['content-type'] || '').split(';')[0].trim();
  const out = {
    requested: raw, finalUrl: r.finalUrl, hops: r.hops, status: r.status, contentType: type, bytes: r.body.length, sha256: crypto.createHash('sha256').update(r.body).digest('hex'),
    retrievedAt: r.fetchedAt, lastModified: toISO(r.headers['last-modified']), outlet: outletFor(domainOf(r.finalUrl)), warnings: [],
  };
  if (/html|xml/.test(type) || !type) Object.assign(out, await readPage(decode(r), r.finalUrl));
  else if (!type.startsWith('image/') && type !== 'application/pdf') throw new SourceError(`This address returns ${type}, not a page that can be read.`, 'bad-data');
  if (out.canonical && domainOf(out.canonical) !== domainOf(out.finalUrl)) out.warnings.push(`The page names ${domainOf(out.canonical)} as the original publisher. Open that version instead.`);
  if (domainOf(raw) !== domainOf(out.finalUrl)) out.warnings.push(`The link redirected from ${domainOf(raw)} to ${domainOf(out.finalUrl)}.`);
  const pub = (out.dates || []).filter((d) => /Published|address/.test(d.label));
  if (pub.length > 1 && Math.max(...pub.map((d) => Date.parse(d.time))) - Math.min(...pub.map((d) => Date.parse(d.time))) > 2 * 864e5) out.warnings.push('The page gives publication dates that differ by more than two days. It may be an updated or reposted story.');
  const newest = pub.map((d) => Date.parse(d.time)).sort((a, b) => b - a)[0];
  if (newest && Date.now() - newest > 30 * 864e5) out.warnings.push(`This page is ${Math.round((Date.now() - newest) / 864e5)} days old. Old stories often resurface as if they were new.`);
  if (/html/.test(type) && !(out.dates || []).length) out.warnings.push('The page gives no machine-readable date. Check the text or web archives for when it appeared.');
  if (out.outlet.imitates) out.warnings.push(`${out.outlet.domain} resembles ${out.outlet.imitates} but is a different site. Check who runs it.`);
  if (['satire', 'nonnews'].includes(out.outlet.tier)) out.warnings.push(`${out.outlet.name}: ${out.outlet.tier === 'satire' ? 'this is a satire site.' : 'this is not a news source.'}`);
  if (out.text) for (const w of weekdayErrors(out.text, new Date(newest || Date.now()).getUTCFullYear()).slice(0, 3)) out.warnings.push(`The text says “${w.phrase}”, but that date is a ${w.actual}. Check the date before using it.`);
  if (/xn--/.test(new URL(out.finalUrl).hostname)) out.warnings.push('The address uses special characters that can imitate another site’s name.');
  return out;
}
