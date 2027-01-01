// News search, fact-checks and background reading.
import { defineKey } from '../config.js';
import { makeItem } from '../item.js';
import { HOST_PACING, SourceError, USER_AGENT, complete } from '../fetcher.js';
import { cleanText, domainOf, fold, toISO } from '../util.js';
import { tokens, wordsOf } from '../analyze.js';
import { outletFor } from '../outlets.js';
import { SPANISH } from '../languages.js';
import { countryByCode } from '../places.js';
import { WORLD_FEEDS } from '../feedlist.js';
import { BUILTIN_DESKS } from '../desks-builtin.js';

HOST_PACING['news.google.com'] = 2000; // unpublished limit; bursts are blocked
HOST_PACING['api.gdeltproject.org'] = 5500; // "one request every 5 seconds"
HOST_PACING['content.guardianapis.com'] = 1000; // 1 a second, 500 a day
HOST_PACING['factchecktools.googleapis.com'] = 500;
HOST_PACING['en.wikipedia.org'] = 1000;
HOST_PACING['es.wikipedia.org'] = 1000;

defineKey('GUARDIAN_API_KEY', { label: 'The Guardian', signup: 'https://open-platform.theguardian.com/access/', gives: 'Full search of Guardian reporting.' });
defineKey('GOOGLE_FACTCHECK_KEY', { label: 'Google Fact Check Tools', signup: 'https://console.cloud.google.com/apis/library/factchecktools.googleapis.com', gives: 'Published fact-checks from many countries, with their ratings.' });
defineKey('APP_CONTACT', { label: 'Contact address for ship and Wikipedia sources', signup: 'https://foundation.wikimedia.org/wiki/Policy:Wikimedia_Foundation_User-Agent_Policy', gives: 'Sent with each request to Open Waters and Wikipedia so they can reach you about a problem. Use an email or web address you do not mind sharing. Open Waters refuses requests without one from 1 February 2027. Wikipedia and Wikidata allow far fewer searches without one.', notSecret: true });

// ---------- shared by the news, social, air, sea and conflict files ----------
/** Runs jobs side by side. Throws only when every one failed; otherwise reports what failed. */
export async function settle(jobs) {
  const done = await Promise.allSettled(jobs.map((j) => j.run()));
  const ok = []; const failed = [];
  done.forEach((r, i) => (r.status === 'fulfilled' ? ok.push({ ...jobs[i], value: r.value }) : failed.push({ label: jobs[i].label, error: r.reason })));
  for (const f of failed) if (!(f.error instanceof SourceError)) { console.error(`[${f.label}]`, f.error?.message || f.error); f.error = new SourceError('The reply could not be read. Its format may have changed.', 'bad-data'); }
  if (!ok.length && failed.length) {
    if (failed.length === 1 || new Set(failed.map((f) => f.error.message)).size === 1) throw failed[0].error;
    throw new SourceError(failed.map((f) => `${f.label}: ${f.error.message}`).join(' ').slice(0, 400), failed[0].error.kind, failed[0].error.status);
  }
  return { ok, failed };
}
/** Does a text share enough words with a question to be about it? Both words of two, otherwise three in five. */
export function sharesWords(text, question) { const need = [...new Set(tokens(question))]; if (!need.length) return true; const has = wordsOf(text); return need.filter((t) => has.has(t)).length >= (need.length <= 2 ? need.length : Math.ceil(need.length * 0.6)); }
/** "Nothing found" is only true if every part of the search answered. */
export function orFailed(items, failed) { if (!items.length && failed.length) throw new SourceError(`${failedNote(failed)} The rest of the search found nothing.`.replace(/\.\./g, '.'), failed[0].error.kind || 'error'); return items; }
export const failedNote = (failed) => [...new Set(failed.map((f) => `${f.label} failed: ${f.error.message}`))].join(' ');
export const joinNotes = (...parts) => parts.filter(Boolean).join(' ') || null;
export const byNewest = (a, b) => String(b.time || '').localeCompare(String(a.time || ''));
export function dedupe(items) { return [...new Map(items.map((i) => [i.id, i])).values()]; }
/** Some sources ask who is calling. The address is sent only when the user has filled it in. */
export function contactHeaders(ctx) {
  const contact = String(ctx.getKey('APP_CONTACT') || '').replace(/[^\x20-\x7e]/g, '').replace(/[()]/g, '').trim().slice(0, 120);
  return contact ? { 'user-agent': `SituationDesk/1.0 (${contact})` } : { 'user-agent': USER_AGENT };
}

// ---------- wording ----------
const LEGAL = /[\s,]+(?:inc|llc|ltd|limited|corp|corporation|company|co|plc|gmbh|s\.?a\.?|s\.?r\.?l\.?)\.?$/i;
const SHIP_WORDS = ['ship', 'vessel', 'tanker', 'cutter', 'buque', 'petrolero'];
const unquote = (s) => String(s || '').replace(/["“”]/g, ' ').replace(/\s+/g, ' ').trim();
/** What to type into a news search for this question. Empty when the question cannot be put as words. */
export function newsWordings(q) {
  const { type, ids = {} } = q;
  const exact = (text, extra = {}) => { const t = unquote(text); return t ? [{ lang: null, text: t, exact: true, ...extra }] : []; };
  if (type === 'topic') return (q.variants?.length ? q.variants : [{ lang: null, text: q.text }]).filter((v) => v.text?.trim()).map((v) => ({ lang: v.lang || null, text: v.text.trim(), exact: false }));
  if (type === 'place') return ids.lat != null ? [] : exact(q.text, { exact: false });
  if (type === 'person') return exact(ids.name || q.text);
  if (type === 'company') return exact(String(ids.name || q.text).trim().replace(LEGAL, ''));
  if (type === 'vessel') return ids.name ? exact(ids.name, { any: SHIP_WORDS }) : ids.imo ? exact(`IMO ${ids.imo}`, { or: ids.imo }) : exact(ids.mmsi);
  if (type === 'aircraft') return exact(ids.reg || ids.name);
  if (type === 'cve') return exact(ids.cve);
  if (type === 'docket') return exact(String(ids.docket || '').replace(/^\d:/, ''));
  return [];
}
const askable = (q) => newsWordings(q).length > 0;
const spanishPlace = (q) => (q.place?.country ? [q.place.country] : q.desk?.countries || []).some((c) => SPANISH.has(c));

// ---------- Google News ----------
export function googleQuery(w, spanHours) {
  let text = w.text;
  if (w.exact) text = `"${w.text}"`;
  if (w.or) text = `(${text} OR "${w.or}")`;
  if (w.any) text += ` (${w.any.join(' OR ')})`;
  const h = Math.max(1, Math.round(spanHours));
  const when = h < 48 ? `when:${h}h` : h <= 24 * 365 ? `when:${Math.ceil(h / 24)}d` : `after:${new Date(Date.now() - h * 3600e3).toISOString().slice(0, 10)}`;
  // The site list goes last: Google reads only about 32 words, and what it cuts must not be the time span.
  return `${text} ${when}${w.sites ? ` (${w.sites.map((s) => `site:${s}`).join(' OR ')})` : ''}`;
}
const EDITION = { en: 'hl=en-US&gl=US&ceid=US:en', es: 'hl=es-419&gl=US&ceid=US:es-419' };
// Google's first 100 results are often all small outlets. A second search asks newsrooms known for their own reporting by name.
const MAJORS = ['reuters.com', 'apnews.com', 'afp.com', 'bbc.com', 'nytimes.com', 'washingtonpost.com', 'wsj.com', 'cnn.com', 'npr.org', 'cbsnews.com', 'nbcnews.com', 'theguardian.com', 'aljazeera.com', 'bloomberg.com', 'ft.com', 'axios.com', 'politico.com', 'miamiherald.com', 'elpais.com', 'efe.com'];
// Asked in small groups. One long list of sites is silently cut short, and half the newsrooms never appear.
const MAJOR_GROUPS = [0, 7, 14].map((i) => MAJORS.slice(i, i + 7));
const editionURL = (text, edition) => `https://news.google.com/rss/search?q=${encodeURIComponent(text)}&${EDITION[edition]}`;
/** What Google News lists for a desk over the last day: major newsrooms, everyone, and the Spanish edition where it fits. The world desk uses Google's own front pages. */
export function googleForDesk(desk) {
  if (!desk.query) return [['Google News front page', `https://news.google.com/rss?${EDITION.en}`], ['Google News world page', `https://news.google.com/rss/headlines/section/topic/WORLD?${EDITION.en}`]].map(([name, url]) => ({ name, url, edition: 'en' }));
  const names = (desk.countries || []).map((c) => countryByCode(c)?.name).filter(Boolean); const any = (names.length ? names : desk.match?.length ? desk.match : [desk.query]).slice(0, 8).map((w) => (/\s/.test(w) ? `"${w}"` : w));
  const text = any.length > 1 ? `(${any.join(' OR ')})` : any[0];
  const out = [...MAJOR_GROUPS.map((sites, i) => ({ name: `Google News, major newsrooms (${i + 1} of ${MAJOR_GROUPS.length})`, edition: 'en', url: editionURL(googleQuery({ text, sites }, 30), 'en') })), { name: 'Google News', edition: 'en', url: editionURL(googleQuery({ text }, 30), 'en') }];
  if ((desk.countries || []).some((c) => SPANISH.has(c))) out.push({ name: 'Google News in Spanish', edition: 'es', url: editionURL(googleQuery({ text }, 30), 'es') });
  return out;
}
export function googleSearches(q) {
  const words = newsWordings(q);
  const list = words.map((w) => ({ w, edition: w.lang === 'es' ? 'es' : 'en' }));
  // Names and untranslatable words still need the Spanish edition when the subject is a Spanish-speaking country.
  if (words.length && !words.some((w) => w.lang === 'es') && spanishPlace(q)) list.push({ w: words[0], edition: 'es' });
  const out = list.map(({ w, edition }) => ({ edition, label: edition === 'es' ? 'The Spanish search' : 'The English search', url: editionURL(googleQuery(w, q.spanHours), edition) }));
  if (words.length && ['topic', 'place', 'person', 'company'].includes(q.type)) out.splice(1, 0, ...MAJOR_GROUPS.map((sites) => ({ edition: 'en', label: 'The search of major newsrooms', url: editionURL(googleQuery({ ...words[0], sites }, q.spanHours), 'en') })));
  return out;
}
/** Google adds " - Publisher" to each headline and names the publisher in <source url>. That publisher is the outlet, never Google. */
// Author and topic pages come back as "stories": a single word, or a bare name in capitals. Scripts without spaces are left alone.
export const isIndexPage = (t) => !/[^\u0000-\u024f\u0370-\u04ff\u2000-\u206f]/.test(t) && (!/\s/.test(t.trim()) || (t.trim().split(/\s+/).length <= 3 && t === t.toUpperCase() && !/\d/.test(t)) || /^(?:latest news (?:on|about)|news about|topic:|author:)/i.test(t));
export function parseGoogleNews(entries) {
  return entries.map((e) => {
    let title = e.title; let name = e.sourceName; const url = e.sourceUrl || '';
    if (name && title.endsWith(` - ${name}`)) title = title.slice(0, -(name.length + 3)).trim();
    else if (!name) { const m = title.match(/^(.*\S)\s+-\s+([^-]{2,60})$/); if (m) { [, title, name] = m; } }
    const known = Boolean(domainOf(url));
    const repeat = fold(e.summary).replace(/[^a-z0-9]/g, '').startsWith(fold(title).replace(/[^a-z0-9]/g, '').slice(0, 60));
    return {
      title, summary: repeat ? '' : e.summary, url: e.link, key: e.id || e.link, time: e.publishedAt, timeKind: 'published',
      outletName: name || 'Publisher not named', ...(known ? { outletUrl: url } : { domain: 'unknown', caution: 'Google News did not give this publisher’s site, so the outlet could not be checked.' }),
      kind: known && outletFor(domainOf(url)).tier === 'official' ? 'official' : 'article',
    };
  }).filter((i) => i.title && !isIndexPage(i.title));
}
const googleNews = {
  id: 'google-news', name: 'Google News search', group: 'news',
  about: 'Who is reporting this now, across thousands of outlets in English and Spanish.',
  caveat: 'Ranked by Google and capped at about 100 results a search, so it is not complete. Separate searches cover 20 major newsrooms. Links open through Google News.',
  homepage: 'https://news.google.com/', hosts: ['news.google.com'],
  accepts: ['topic', 'place', 'person', 'company', 'vessel', 'aircraft', 'cve', 'docket'], when: askable, timeout: 60000,
  async search(q, ctx) {
    const cutoff = Date.now() - q.spanHours * 3600e3; const old = new Set(); let full = false; const items = []; const failed = []; // the searches overlap, so each old article counts once
    const ask = async (query) => {
      const got = await settle(googleSearches(query).map((s) => ({ ...s, run: () => ctx.getFeed(s.url, { ttl: 300, timeout: 15000, signal: ctx.signal }) })));
      failed.push(...got.failed);
      for (const { value: r, edition } of got.ok) {
        const rows = parseGoogleNews(r.entries); if (rows.length >= 95 && !/site%3A/.test(r.url || '')) full = true;
        for (const f of rows) {
          const t = toISO(f.time);
          if (t && Date.parse(t) < cutoff) { old.add(f.key); continue; }
          items.push(makeItem(googleNews, { ...f, lang: edition }, r));
        }
      }
    };
    await ask(q);
    // Google wants every word. When a long question matches next to nothing, its first words are tried too, and the reader is told.
    const words = q.type === 'topic' ? String(q.text).split(/\s+/) : []; let shortened = null;
    const narrow = dedupe(items).length;
    if (narrow < 5 && !failed.length && words.length > 4) { shortened = words.slice(0, 4).join(' '); await ask({ ...q, text: shortened, variants: [{ lang: null, text: shortened }] }); }
    return { items: orFailed(dedupe(items).sort(byNewest), failed), older: old.size, note: joinNotes(failedNote(failed), shortened && (items.length ? `${narrow ? 'Little' : 'Nothing'} carries all the words, so results for “${shortened}” ${narrow ? 'are included' : 'are shown'}.` : `Nothing for all the words, or for “${shortened}”.`), full && 'Google returns about 100 results at most. Narrow the wording or the time span to see more.', old.size && `${old.size} older ${old.size === 1 ? 'result was' : 'results were'} left out.`) };
  },
};

// ---------- GDELT ----------
const SMALL = new Set(['the', 'and', 'for', 'was', 'are', 'has', 'had', 'with', 'from', 'los', 'las', 'del', 'por', 'una', 'con', 'que']);
export function gdeltQuery(w) {
  const parts = []; const dropped = [];
  const phrase = (s) => `"${s.replace(/["()]/g, ' ').replace(/[^\p{L}\p{N}\s.]/gu, ' ').replace(/\s+/g, ' ').trim()}"`;
  if (w.exact) parts.push(w.or ? `(${phrase(w.text)} OR ${phrase(w.or)})` : phrase(w.text));
  else for (const [, quoted, bare] of w.text.matchAll(/["“]([^"”]+)["”]|(\S+)/g)) {
    if (quoted) { parts.push(phrase(quoted)); continue; }
    const word = bare.replace(/['’]s$/i, '').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
    if (!word || SMALL.has(word.toLowerCase())) continue;
    if (word.length < 3) { dropped.push(word); continue; }
    parts.push(/[^\p{L}\p{N}]/u.test(word) ? phrase(word) : word);
  }
  if (w.any && parts.length) parts.push(`(${w.any.join(' OR ')})`);
  return { query: parts.join(' '), dropped };
}
export function gdeltSpan(h) { return h <= 72 ? `${Math.max(1, Math.round(h))}h` : h < 24 * 90 ? `${Math.ceil(h / 24)}d` : '3months'; }
/** GDELT reports trouble as plain text with a success code, so the text has to be read before it is trusted. */
export function parseGdelt(text) {
  const s = String(text ?? '').trim();
  if (!s) throw new SourceError('GDELT sent an empty reply. That happens when it is overloaded.', 'bad-data');
  if (!s.startsWith('{')) {
    if (/limit requests|too many requests|rate limit/i.test(s)) throw throttled();
    if (/too short|too long|too common|illegal character|invalid|must|quer/i.test(s)) throw new SourceError(`GDELT could not use this wording: ${cleanText(s).slice(0, 160)}`, 'bad-input');
    throw new SourceError('GDELT sent a page instead of data.', 'bad-data');
  }
  let j; try { j = JSON.parse(s); } catch { try { j = JSON.parse(s.replace(/[\u0000-\u001f]/g, ' ').replace(/\\(?!["\\/bfnrtu])/g, '\\\\')); } catch { throw new SourceError('GDELT sent data that could not be read.', 'bad-data'); } }
  if (!Object.keys(j).length) return [];
  if (!Array.isArray(j.articles)) throw new SourceError('GDELT’s reply has no article list. Its format may have changed.', 'bad-data');
  return j.articles.filter((a) => a?.url && a.title).map((a) => ({
    kind: outletFor(a.domain || domainOf(a.url)).tier === 'official' ? 'official' : 'article',
    title: cleanText(a.title).replace(/\s+([,:;.!?%)])/g, '$1').replace(/([(])\s+/g, '$1').replace(/\s(['’])\s?s\b/g, '$1s'),
    url: a.url, time: toISO(a.seendate), timeKind: 'indexed', lang: GDELT_LANG[a.language] || null,
    facts: [['Language', a.language], ['Outlet country', a.sourcecountry]],
  }));
}
const GDELT_LANG = { English: 'en', Spanish: 'es', French: 'fr', Portuguese: 'pt', German: 'de', Italian: 'it', Russian: 'ru', Ukrainian: 'uk', Arabic: 'ar', Chinese: 'zh', Persian: 'fa', Hebrew: 'he', Turkish: 'tr' };
const throttled = () => new SourceError('GDELT throttled this request. That says nothing about whether coverage exists. Try again in a few minutes.', 'rate-limited', 429);
const gdeltCache = new Map(); let gdeltPause = 0;
async function gdeltFetch(url, ctx) {
  const old = gdeltCache.get(url); const age = old ? Date.now() - old.at : Infinity;
  if (age < 15 * 60e3) return old.result;
  try {
    if (Date.now() < gdeltPause) throw throttled();
    const r = await ctx.getText(url, { noStore: true, ttl: 0, retries: 0, timeout: 20000, signal: ctx.signal });
    const result = { rows: parseGdelt(r.text), fetchedAt: r.fetchedAt, stale: false };
    if (gdeltCache.size > 60) gdeltCache.delete(gdeltCache.keys().next().value);
    if (result.rows.length) gdeltCache.set(url, { at: Date.now(), result }); // an empty reply can mean overload, so it is not kept
    return result;
  } catch (e) {
    if (e.kind === 'rate-limited') gdeltPause = Math.max(gdeltPause, Date.now() + 60e3);
    if (age < 6 * 3600e3 && e.kind !== 'cancelled') return { ...old.result, stale: true };
    throw e.kind === 'rate-limited' ? throttled() : e;
  }
}
const gdelt = {
  id: 'gdelt', name: 'GDELT world news index', group: 'news',
  about: 'Coverage in more than 65 languages, including small foreign outlets.',
  caveat: 'Times show when GDELT first saw a page, not when it was published. Old pages can appear as new.',
  homepage: 'https://www.gdeltproject.org/', hosts: ['api.gdeltproject.org'],
  accepts: ['topic', 'place', 'person', 'company', 'vessel', 'cve'], when: askable, timeout: 60000,
  async search(q, ctx) {
    const asks = newsWordings(q).map((w) => ({ ...gdeltQuery(w), label: w.lang === 'es' ? 'The Spanish search' : 'The English search' }));
    const usable = asks.filter((a) => a.query);
    if (!usable.length) throw new SourceError('GDELT needs at least one word of three letters or more.', 'bad-input');
    const { ok, failed } = await settle(usable.map((a) => ({ label: a.label, run: () => gdeltFetch(`https://api.gdeltproject.org/api/v2/doc/doc?query=${encodeURIComponent(a.query)}&mode=artlist&maxrecords=100&timespan=${gdeltSpan(q.spanHours)}&sort=datedesc&format=json`, ctx) })));
    const items = dedupe(ok.flatMap(({ value: r }) => r.rows.map((f) => makeItem(gdelt, f, r)))).sort(byNewest);
    const dropped = [...new Set(asks.flatMap((a) => a.dropped))];
    return { items: orFailed(items, failed), note: joinNotes(failedNote(failed), q.spanHours > 24 * 90 && 'GDELT covers the last three months only.', !items.length && 'GDELT sometimes answers empty when it is overloaded, so this is weak evidence that nothing was published.', dropped.length && `GDELT ignores very short words, so ${dropped.map((d) => `“${d}”`).join(', ')} ${dropped.length === 1 ? 'was' : 'were'} left out.`, ok.some((o) => o.value.rows.length >= 100) && 'Showing the newest 100 per search.') };
  },
};

// ---------- publisher feeds ----------
/** True when a story carries enough of the wording. `given` holds words a single-subject outlet can be assumed to mean. */
export function feedMatch(text, wordings, given = []) {
  const have = new Set([...wordsOf(text), ...given]); const flat = fold(text);
  return wordings.some((w) => {
    if (w.or && flat.includes(fold(w.or))) return true;
    const need = tokens(w.text); if (!need.length) return flat.includes(fold(w.text));
    const hits = need.filter((t) => have.has(t)).length;
    const min = w.exact || need.length <= 2 ? need.length : Math.ceil(need.length * 0.6);
    if (hits < min) return false;
    return !w.any || w.any.some((x) => new RegExp(`\\b${x}s?\\b`).test(flat)) || /\b(?:m\/?[vt]|imo|barco|carguero|boat|yacht|freighter)\b/.test(flat);
  });
}
/** Tests for any of these words at the start of a word, so "cuba" does not match "incubator". */
export function mentions(text, words) { const t = fold(text); return words.some((w) => new RegExp(`(^|[^a-z0-9])${fold(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(t)); }
export const isTelegram = (u) => /^https?:\/\/(?:www\.)?(?:t|telegram)\.me\//i.test(u || '');
const webFeeds = (list) => (list || []).filter((f) => f?.url && !isTelegram(f.url));
const uniqueFeeds = (...lists) => [...new Map(lists.flat().map((f) => [f.url, f])).values()];
async function readFeeds(feeds, ctx) {
  return settle(feeds.map((f) => ({ label: f.name, feed: f, run: () => ctx.getFeed(f.url, { ttl: 240, timeout: 12000, retries: 0, signal: ctx.signal }) })));
}
const feedItem = (c, feed, e, r) => makeItem(c, { kind: outletFor(domainOf(e.link) || domainOf(feed.url)).tier === 'official' ? 'official' : 'article', title: e.title, summary: e.summary, url: e.link, key: e.link || e.id, time: e.publishedAt, timeKind: 'published', outletName: feed.name, ...(domainOf(e.link) ? {} : { outletUrl: feed.url }), author: e.author }, r);
const feedsNote = (total, failed) => (failed.length ? `${failed.length} of ${total} feeds did not answer: ${failed.map((f) => f.label).join(', ')}.` : `All ${total} feeds answered.`);
const deskFeeds = {
  id: 'desk-feeds', name: 'Publisher feeds', group: 'news',
  about: 'Stories straight from chosen newsrooms, including any feed you add to a desk.',
  caveat: 'Feeds hold only the latest stories, often a day or two, so an older story will not be found here.',
  homepage: null, hosts: [...new Set([...WORLD_FEEDS, ...BUILTIN_DESKS.flatMap((d) => d.feeds || [])].map((f) => new URL(f.url).hostname))],
  accepts: ['topic', 'place', 'person', 'company', 'vessel', 'aircraft', 'cve', 'docket'], when: askable, timeout: 40000,
  async search(q, ctx) {
    const own = webFeeds(q.desk?.feeds); const feeds = uniqueFeeds(own, WORLD_FEEDS); const wordings = newsWordings(q);
    const { ok, failed } = await readFeeds(feeds, ctx);
    const local = tokens((q.desk?.countries || []).map((c) => countryByCode(c)?.name || '').join(' '));
    const cutoff = Date.now() - q.spanHours * 3600e3; const items = [];
    for (const { feed, value: r } of ok) for (const e of r.entries) {
      if (!e.title || (e.publishedAt && Date.parse(e.publishedAt) < cutoff)) continue;
      if (feedMatch(`${e.title} ${e.summary}`, wordings, feed.focused ? local : [])) items.push(feedItem(deskFeeds, feed, e, r));
    }
    if (failed.length > feeds.length / 4) complete(items, feedsNote(feeds.length, failed), failed[0]?.error);
    return { items: dedupe(items).sort(byNewest).slice(0, 200), note: feedsNote(feeds.length, failed) };
  },
  panelTitle: 'Latest from this desk’s newsrooms', panelTtl: 300,
  async panel(desk, ctx) {
    const own = webFeeds(desk?.feeds); const feeds = own.length ? own : WORLD_FEEDS;
    const { ok, failed } = await readFeeds(feeds, ctx);
    const items = ok.flatMap(({ feed, value: r }) => r.entries.filter((e) => e.title).map((e) => feedItem(deskFeeds, feed, e, r)).sort(byNewest).slice(0, 5));
    return { items: dedupe(items).sort(byNewest).slice(0, 60), note: `${feedsNote(feeds.length, failed)} Showing up to 5 stories from each.` };
  },
};

// ---------- The Guardian ----------
export function guardianQuery(w) {
  if (w.exact) return `"${w.text}"${w.or ? ` OR "${w.or}"` : ''}${w.any ? ` AND (${w.any.slice(0, 4).join(' OR ')})` : ''}`;
  const parts = [...w.text.matchAll(/["“]([^"”]+)["”]|(\S+)/g)].map(([, p, b]) => (p ? `"${p}"` : b.replace(/[^\p{L}\p{N}'’.-]/gu, ''))).filter((x) => x && !SMALL.has(x.toLowerCase()) && !/^(?:in|on|of|at|to|a|an|by|is|or|not)$/i.test(x));
  return parts.join(' AND ') || w.text;
}
export function parseGuardian(json) {
  const r = json?.response;
  if (!r || r.status !== 'ok' || !Array.isArray(r.results)) throw new SourceError(r?.message ? `The Guardian refused the search: ${r.message}` : 'The Guardian’s reply has no result list.', 'bad-data');
  return { total: Number.isFinite(r.total) ? r.total : null, rows: r.results.filter((x) => x?.webTitle).map((x) => ({ kind: 'article', title: x.webTitle, summary: x.fields?.trailText, url: x.webUrl, key: x.id, author: x.fields?.byline, time: x.webPublicationDate || null, timeKind: 'published', lang: 'en', outletName: 'The Guardian', facts: [['Section', x.sectionName]], caution: x.type === 'liveblog' ? 'A live page. Its time can be the start or a later update.' : null })) };
}
const guardian = {
  id: 'guardian', name: 'The Guardian search', group: 'news',
  about: 'Every Guardian story on a subject, by date.',
  caveat: 'One newsroom only. Live pages may carry the date they started.',
  homepage: 'https://open-platform.theguardian.com/', hosts: ['content.guardianapis.com'], keys: ['GUARDIAN_API_KEY'],
  accepts: ['topic', 'place', 'person', 'company', 'vessel'], when: askable,
  async search(q, ctx) {
    const words = newsWordings(q); const w = words.find((x) => !x.lang) || words[0];
    const from = new Date(Date.now() - q.spanHours * 3600e3).toISOString();
    const r = await ctx.getJSON(`https://content.guardianapis.com/search?q=${encodeURIComponent(guardianQuery(w))}&order-by=newest&page-size=50&from-date=${from.slice(0, 10)}&show-fields=trailText,byline&api-key=${encodeURIComponent(ctx.getKey('GUARDIAN_API_KEY'))}`, { ttl: 300, signal: ctx.signal });
    const { rows, total } = parseGuardian(r.json);
    const items = rows.filter((f) => !f.time || f.time >= from.slice(0, 19)).map((f) => makeItem(guardian, f, r));
    return { items, total, note: total > rows.length ? `Showing the newest ${rows.length} of ${total}.` : null };
  },
};

// ---------- fact-checks ----------
export function parseFactChecks(json) {
  if (!json || typeof json !== 'object' || Array.isArray(json)) throw new SourceError('The fact-check service sent something unexpected.', 'bad-data');
  if (json.error) throw new SourceError(`The fact-check service refused the search: ${json.error.message || 'no reason given'}`, json.error.code === 429 ? 'rate-limited' : 'blocked');
  if (json.claims === undefined) { if (Object.keys(json).some((k) => k !== 'nextPageToken')) throw new SourceError('The fact-check reply has no claim list.', 'bad-data'); return []; }
  if (!Array.isArray(json.claims)) throw new SourceError('The fact-check reply has no claim list.', 'bad-data');
  return json.claims.flatMap((c) => (c.claimReview || []).filter((r) => r?.url).map((r) => {
    const by = r.publisher?.name || r.publisher?.site || domainOf(r.url); const rating = cleanText(r.textualRating);
    return {
      kind: 'factcheck', title: r.title || `Fact-check: ${c.text || 'claim not given'}`, url: r.url,
      summary: [c.text && `Claim checked: “${cleanText(c.text)}”`, rating && `Rating by ${by}: ${rating}.`].filter(Boolean).join(' '),
      time: r.reviewDate || null, dateOnly: /T00:00:00(?:\.0+)?Z$/.test(r.reviewDate || ''), timeKind: 'published', lang: r.languageCode || null,
      outletName: by, ...(r.publisher?.site && !domainOf(r.url) ? { outletUrl: `https://${r.publisher.site}` } : {}),
      facts: [['Rating', rating || 'No rating given'], ['Claim by', c.claimant], ['Claim made', c.claimDate ? c.claimDate.slice(0, 10) : null], ['Checked by', by]],
      caution: 'The rating covers the exact claim quoted here. A similar claim may differ.',
    };
  }));
}
const factcheck = {
  id: 'factcheck', name: 'Fact-checks (Google Fact Check Tools)', group: 'factcheck',
  about: 'Whether fact-checkers have already examined a claim, photo or video.',
  caveat: 'Fresh rumours are usually not covered yet. No result does not mean a claim is true.',
  homepage: 'https://toolbox.google.com/factcheck/explorer', hosts: ['factchecktools.googleapis.com'], keys: ['GOOGLE_FACTCHECK_KEY'],
  accepts: ['topic', 'place', 'person', 'company'], when: askable,
  async search(q, ctx) {
    const { ok, failed } = await settle(newsWordings(q).map((w) => ({ label: w.lang === 'es' ? 'The Spanish search' : 'The English search', run: () => ctx.getJSON(`https://factchecktools.googleapis.com/v1alpha1/claims:search?query=${encodeURIComponent(w.text)}&pageSize=20&key=${encodeURIComponent(ctx.getKey('GOOGLE_FACTCHECK_KEY'))}`, { ttl: 900, signal: ctx.signal }) })));
    const items = dedupe(ok.flatMap(({ value: r }) => parseFactChecks(r.json).map((f) => makeItem(factcheck, f, r)))).sort(byNewest);
    return { items: orFailed(items, failed), note: joinNotes(failedNote(failed), items.length && 'Checks of any age are shown, because old footage and rumours return.') };
  },
};

// ---------- Wikipedia ----------
export function parseWikiSearch(json) {
  if (json?.error) throw new SourceError(`Wikipedia refused the search: ${json.error.info || json.error.code}`, /ratelimit|maxlag|429/.test(JSON.stringify(json.error)) ? 'rate-limited' : 'error');
  if (!json?.query) { if (json && ('batchcomplete' in json)) return []; throw new SourceError('Wikipedia’s reply has no result list.', 'bad-data'); }
  if (!Array.isArray(json.query.pages)) throw new SourceError('Wikipedia’s reply has no result list.', 'bad-data');
  return json.query.pages.filter((p) => !p.missing && p.title).sort((a, b) => (a.index ?? 99) - (b.index ?? 99)).map((p) => ({ kind: 'reference', title: p.title, summary: p.extract, url: p.fullurl, key: p.fullurl, time: p.revisions?.[0]?.timestamp || null, timeKind: 'updated' }));
}
/** What Wikipedia thinks was meant, when nothing matched. A hint only, so its failure changes nothing. */
async function spelling(q, ctx) {
  const asked = newsWordings(q)[0]?.text; if (!asked || asked.split(/\s+/).length > 4) return null; // longer wordings get nonsense suggestions
  try {
    const r = await ctx.getJSON(`https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(asked)}&srinfo=suggestion&srlimit=1&format=json&formatversion=2`, { ttl: 86400, retries: 0, headers: contactHeaders(ctx), signal: ctx.signal });
    const better = cleanText(r.json?.query?.searchinfo?.suggestion || ''); return better && fold(better) !== fold(asked) ? { suggestion: better.slice(0, 120) } : null;
  } catch { return null; }
}
const wikipedia = {
  id: 'wikipedia', name: 'Wikipedia', group: 'reference',
  about: 'Quick background on a place, person, firm, ship or event.',
  caveat: 'Anyone can edit it. Pages about breaking events change by the minute, so check the cited sources.',
  homepage: 'https://en.wikipedia.org/', hosts: ['en.wikipedia.org', 'es.wikipedia.org'],
  accepts: ['topic', 'place', 'person', 'company', 'vessel', 'cve'], when: (q) => askable(q) && !q.ids?.mmsi,
  async search(q, ctx) {
    const { ok, failed } = await settle(newsWordings(q).map((w) => { const lang = w.lang === 'es' ? 'es' : 'en'; return { lang, w, label: lang === 'es' ? 'Spanish Wikipedia' : 'English Wikipedia', run: () => ctx.getJSON(`https://${lang}.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(w.or || w.text)}&gsrlimit=5&prop=extracts%7Cinfo%7Crevisions&exintro=1&explaintext=1&exsentences=3&exlimit=max&inprop=url&rvprop=timestamp&format=json&formatversion=2`, { ttl: 3600, headers: contactHeaders(ctx), signal: ctx.signal }) }; }));
    // Wikipedia always returns its five nearest pages, however far off. Keep those that share enough words with the question.
    const items = orFailed(ok.flatMap(({ value: r, lang, w }) => parseWikiSearch(r.json).filter((f) => sharesWords(`${f.title} ${f.summary}`, w.or || w.text)).map((f) => makeItem(wikipedia, { ...f, lang }, r))), failed);
    return { items, note: failedNote(failed) || null, extra: items.length || q.type === 'vessel' ? null : await spelling(q, ctx) };
  },
};

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const eventsPage = (d) => `Portal:Current events/${d.getUTCFullYear()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
const wikiText = (s) => cleanText(s.replace(/<!--[\s\S]*?-->/g, '').replace(/<ref[\s\S]*?(?:\/>|<\/ref>)/g, '').replace(/\{\{[^{}]*\}\}/g, ' ').replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1').replace(/'{2,}/g, ''));
/** Reads one day of the portal: bold lines are categories, bullets nest, and a bullet with web links is an event. */
export function parseCurrentEvents(wikitext) {
  const out = []; let category = null; let trail = [];
  for (const line of String(wikitext || '').replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/)) {
    const head = line.match(/^\s*(?:'''(.+?)'''|;\s*(.+?))\s*:?\s*$/);
    if (head) { category = wikiText(head[1] || head[2]); trail = []; continue; }
    const b = line.match(/^(\*+)\s*(.+)$/); if (!b) continue;
    const depth = b[1].length; const sources = [];
    const body = b[2].replace(/\[(https?:\/\/[^\s\]]+)\s*((?:\[\[[^\]]*\]\]|[^\]])*)\]/g, (m, url, label) => { sources.push({ label: wikiText(label).replace(/^\(|\)$/g, '').trim() || domainOf(url), url }); return ' '; });
    const text = wikiText(body).replace(/\s+([.,;])/g, '$1');
    trail = trail.slice(0, depth - 1);
    if (sources.length && text) out.push({ category, topic: trail.filter(Boolean).join(' > ') || null, text, sources });
    else trail[depth - 1] = text;
  }
  return out;
}
export function parseEventsReply(json) {
  if (json?.error) throw new SourceError(`Wikipedia refused the request: ${json.error.info || json.error.code}`, 'error');
  if (!Array.isArray(json?.query?.pages)) throw new SourceError('Wikipedia’s reply has no pages.', 'bad-data');
  return json.query.pages.filter((p) => !p.missing).map((p) => {
    const m = p.title.match(/(\d{4}) (\w+) (\d{1,2})$/); const mon = m ? MONTHS.indexOf(m[2]) : -1;
    return { title: p.title, date: mon >= 0 ? `${m[1]}-${String(mon + 1).padStart(2, '0')}-${m[3].padStart(2, '0')}` : null, events: parseCurrentEvents(p.revisions?.[0]?.slots?.main?.content) };
  });
}
async function currentEvents(days, ctx) {
  const titles = Array.from({ length: days }, (_, i) => eventsPage(new Date(Date.now() - i * 864e5))).join('|');
  const r = await ctx.getJSON(`https://en.wikipedia.org/w/api.php?action=query&prop=revisions&rvprop=content&rvslots=main&titles=${encodeURIComponent(titles)}&format=json&formatversion=2`, { ttl: 900, headers: contactHeaders(ctx), signal: ctx.signal });
  return parseEventsReply(r.json).flatMap((d) => d.events.map((e) => makeItem(wikiEvents, {
    kind: 'reference', title: e.text, key: `${d.date}|${e.text}`, url: `https://en.wikipedia.org/wiki/${encodeURIComponent(d.title.replace(/ /g, '_')).replace(/%3A/g, ':').replace(/%2F/g, '/')}`,
    time: d.date, dateOnly: true, timeKind: 'listed', lang: 'en', facts: [['Category', e.category], ['Part of', e.topic], ['Cited sources', e.sources.map((s) => s.label).join(', ')]], links: e.sources.slice(0, 4),
  }, r)));
}
const wikiEvents = {
  id: 'wikipedia-events', name: 'Wikipedia current events', group: 'reference',
  about: 'The main events of recent days, each with the reports it is based on.',
  caveat: 'Written by volunteers, often hours late. Open the cited reports before relying on an entry.',
  homepage: 'https://en.wikipedia.org/wiki/Portal:Current_events', hosts: ['en.wikipedia.org'],
  accepts: ['topic', 'place'], when: askable,
  async search(q, ctx) {
    const days = Math.min(7, Math.max(2, Math.ceil(q.spanHours / 24) + 1)); const words = newsWordings(q);
    const all = await currentEvents(days, ctx);
    return { items: all.filter((i) => feedMatch(`${i.title} ${i.facts.map((f) => f[1]).join(' ')}`, words)), note: q.spanHours > 6 * 24 ? 'Covers the last seven days only.' : null };
  },
  panelTitle: 'Events of the last three days', panelTtl: 1800,
  async panel(desk, ctx) {
    const all = await currentEvents(3, ctx); const match = desk?.match || [];
    if (!match.length || !desk.query) return { items: all.slice(0, 80), note: all.length ? null : 'No entries yet for these days.' };
    const items = all.filter((i) => mentions(`${i.title} ${i.facts.map((f) => f[1]).join(' ')}`, match));
    return { items, note: `${items.length} of ${all.length} entries mention this desk’s subject.` };
  },
};

export default [googleNews, gdelt, deskFeeds, guardian, factcheck, wikipedia, wikiEvents];
