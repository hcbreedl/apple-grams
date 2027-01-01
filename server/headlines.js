// Leading stories for the board: publisher feeds and Google News, grouped by the same corroboration rules. The most widely reported come first.
import { getFeed } from './feeds.js';
import { makeItem } from './item.js';
import { analyze, headline, tokens } from './analyze.js';
import { recordHealth } from './fetcher.js';
import { getDesk } from './desks.js';
import { WORLD_FEEDS } from './feedlist.js';
import { fold } from './util.js';
import { googleForDesk, parseGoogleNews } from './connectors/news.js';
import { keyTerms } from './wording.js';

const C = { id: 'feeds', name: 'Publisher feeds' }; const G = { id: 'google-news', name: 'Google News search' };
// Newsrooms count most, then outlets, then how fresh it is. Opinion and unrated sites do not lead.
const weight = (s) => 2 * Math.log2(1 + s.independent * 2 + s.outlets) + (s.latest ? Math.exp(-(Date.now() - Date.parse(s.latest.time)) / (18 * 3600e3)) * 2 : 0) - (['opinion', 'unrated', 'satire', 'social'].includes(s.status) ? 3 : 0);
// The reports behind each leading story, so that opening one brings them with it.
const behind = new Map();
export const storyItems = (id) => behind.get(String(id)) || [];
// The world page is for news that changes something; a match result does not.
const SPORT = /\b(?:NFL|NBA|MLB|NHL|FIFA|UEFA|Premier League|Champions League|Super Bowl|World Series|AFC|NFC|TNF|MNF|playoffs?|quarterback|touchdown|midfielder|grand prix|box score)\b|\/sports?\//i;
/** At most two stories that only one outlet carries, per outlet, so one busy site cannot fill the board. */
export function lead(stories, n = 12) {
  const alone = new Map(); return [...stories].sort((a, b) => weight(b) - weight(a)).filter((s) => { if (s.outlets > 1) return true; const o = s.origins[0]?.owner || s.id; alone.set(o, (alone.get(o) || 0) + 1); return alone.get(o) <= 2; }).slice(0, n);
}
// Capitalised, but no clue to which event: "New Year's Day" joins unrelated stories.
const ANYWHERE = 'new year day eve today week month morning night monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december president live breaking update watch scoop';
const named = (s) => new Set(tokens((String(s).match(/(?<![\p{L}])\p{Lu}[\p{L}'’]+/gu) || []).join(' ')).map((w) => w.replace(/s$/, '')));
/**
 * One event told several ways should take one place on the board. Stories about the same names are folded under the
 * strongest one. This only tidies the list: nothing folded is counted as confirming anything.
 */
export function foldLeads(stories, deskTerms = []) {
  const skip = new Set(tokens(`${ANYWHERE} ${deskTerms.join(' ')}`).map((w) => w.replace(/s$/, ''))); const kept = [];
  for (const s of stories) {
    const names = [...named(s.headline)].filter((w) => !skip.has(w)); const words = tokens(s.headline).filter((w) => !skip.has(w));
    const home = kept.find((k) => k.story.related?.stories.includes(s.id) && names.some((w) => k.names.has(w)) || names.filter((w) => k.names.has(w)).length >= 2 || words.filter((w) => k.words.has(w)).length >= 4);
    if (home) home.story.similar.push(s); else kept.push({ story: { ...s, similar: [] }, names: new Set(names), words: new Set(words) });
  }
  return kept.map((k) => k.story);
}
/** Words of a desk's search that say what it is about: "US DRC" gives DRC, and scripts without spaces work too. */
export function deskWords(query) {
  const all = String(query).split(/[^\p{L}\p{N}+]+/u).filter(Boolean); const vague = new Set(['us', 'uk', 'eu', 'un', 'usa', 'united', 'states', 'news', 'latest', 'and', 'the', 'versus']);
  const good = all.filter((w) => !vague.has(fold(w)) && (w.length > 3 || /[^\u0000-\u024f]/.test(w) || /^[\p{Lu}\d+]{2,3}$/u.test(w))); return good.length ? good : all;
}
export async function headlines(deskId, signal) {
  const desk = getDesk(deskId); const world = !desk.query;
  const feeds = [...new Map([...(desk.feeds || []), ...WORLD_FEEDS].map((f) => [f.url, f])).values()];
  const google = googleForDesk(desk); const failed = []; const items = []; const cutoff = Date.now() - 48 * 3600e3;
  const own = new Set((desk.feeds || []).map((f) => f.url));
  const words = (desk.match?.length ? desk.match : deskWords(desk.query)).map(fold); const tests = words.map((w) => (/^[a-z0-9]/.test(w) ? new RegExp(`(^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) : { test: (t) => t.includes(w) }));
  await Promise.all(feeds.map(async (f) => {
    try {
      const r = await getFeed(f.url, { ttl: 240, timeout: 12000, signal, retries: 0 });
      for (const e of r.entries) {
        if (!e.title || (e.publishedAt && Date.parse(e.publishedAt) < cutoff)) continue;
        if (world && SPORT.test(`${e.title} ${e.link || ''}`)) continue;
        if (!world && !tests.some((t) => t.test(fold(`${e.title} ${own.has(f.url) ? '' : e.summary}`))) && !(own.has(f.url) && f.focused)) continue;
        items.push(makeItem(C, { kind: 'article', title: e.title, summary: e.summary, url: e.link, time: e.publishedAt, timeKind: 'published', outletName: f.name, author: e.author }, r));
      }
    } catch (e) { failed.push(f.name); void e; }
  }).concat(google.map(async (g) => {
    try { const r = await getFeed(g.url, { ttl: 300, timeout: 15000, signal, retries: 0 }); for (const f of parseGoogleNews(r.entries)) if (!(f.time && Date.parse(f.time) < cutoff) && !(world && SPORT.test(f.title)) && (world || desk.countries?.length || tests.some((t) => t.test(fold(f.title))))) items.push(makeItem(G, { ...f, lang: g.edition }, r)); } catch { failed.push(g.name); }
  })));
  if (failed.length < feeds.length + google.length) recordHealth('feeds', true, { count: items.length }); else recordHealth('feeds', false, { error: 'No news feed answered.', kind: 'offline' });
  const byId = new Map(items.map((i) => [i.id, i])); const a = analyze(items, '');
  const stories = foldLeads(lead(a.stories, 30), desk.match?.length ? desk.match : deskWords(desk.query || '')).slice(0, 12).map((s) => {
    const top = byId.get(s.id); const title = headline(top?.title || s.headline, top?.outlet);
    behind.delete(s.id); behind.set(s.id, [s, ...s.similar].flatMap((x) => x.items).map((id) => byId.get(id)).filter(Boolean).slice(0, 80));
    const also = s.similar.slice(0, 3).map((x) => ({ id: x.id, headline: x.headline }));
    return { ...s, similar: s.similar.length, also, url: top?.url || null, outlet: top?.outlet.name || '', searchText: keyTerms(title, 6) || title.split(/\s+/).slice(0, 9).join(' ') };
  });
  while (behind.size > 300) behind.delete(behind.keys().next().value);
  return { stories, feeds: feeds.length + google.length, failed, at: new Date().toISOString() };
}
