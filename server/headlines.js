// Leading stories for the board: publisher feeds and Google News, grouped by the same corroboration rules. The most widely reported come first.
import { getFeed } from './feeds.js';
import { makeItem } from './item.js';
import { analyze, headline } from './analyze.js';
import { recordHealth } from './fetcher.js';
import { getDesk } from './desks.js';
import { WORLD_FEEDS } from './feedlist.js';
import { fold } from './util.js';
import { googleForDesk, parseGoogleNews } from './connectors/news.js';

const C = { id: 'feeds', name: 'Publisher feeds' }; const G = { id: 'google-news', name: 'Google News search' };
// Newsrooms count most, then outlets, then how fresh it is. Opinion and unrated sites do not lead.
const weight = (s) => 2 * Math.log2(1 + s.independent * 2 + s.outlets) + (s.latest ? Math.exp(-(Date.now() - Date.parse(s.latest.time)) / (18 * 3600e3)) * 2 : 0) - (['opinion', 'unrated', 'satire', 'social'].includes(s.status) ? 3 : 0);
/** At most two stories that only one outlet carries, per outlet, so one busy site cannot fill the board. */
export function lead(stories, n = 12) {
  const alone = new Map(); return [...stories].sort((a, b) => weight(b) - weight(a)).filter((s) => { if (s.outlets > 1) return true; const o = s.origins[0]?.owner || s.id; alone.set(o, (alone.get(o) || 0) + 1); return alone.get(o) <= 2; }).slice(0, n);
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
        if (!world && !tests.some((t) => t.test(fold(`${e.title} ${own.has(f.url) ? '' : e.summary}`))) && !(own.has(f.url) && f.focused)) continue;
        items.push(makeItem(C, { kind: 'article', title: e.title, summary: e.summary, url: e.link, time: e.publishedAt, timeKind: 'published', outletName: f.name, author: e.author }, r));
      }
    } catch (e) { failed.push(f.name); void e; }
  }).concat(google.map(async (g) => {
    try { const r = await getFeed(g.url, { ttl: 300, timeout: 15000, signal, retries: 0 }); for (const f of parseGoogleNews(r.entries)) if (!(f.time && Date.parse(f.time) < cutoff)) items.push(makeItem(G, { ...f, lang: g.edition }, r)); } catch { failed.push(g.name); }
  })));
  if (failed.length < feeds.length + google.length) recordHealth('feeds', true, { count: items.length }); else recordHealth('feeds', false, { error: 'No news feed answered.', kind: 'offline' });
  const byId = new Map(items.map((i) => [i.id, i])); const a = analyze(items, '');
  const stories = lead(a.stories).map((s) => { const top = byId.get(s.id); return { ...s, url: top?.url || null, outlet: top?.outlet.name || '', searchText: headline(top?.title || s.headline, top?.outlet).replace(/[“”"‘’:;|]/g, ' ').split(/\s+/).slice(0, 9).join(' ') }; });
  return { stories, feeds: feeds.length + google.length, failed, at: new Date().toISOString() };
}
