// Leading stories for the board: publisher feeds only, grouped by the same corroboration rules.
import { getFeed } from './feeds.js';
import { makeItem } from './item.js';
import { analyze, headline } from './analyze.js';
import { recordHealth } from './fetcher.js';
import { getDesk } from './desks.js';
import { WORLD_FEEDS } from './feedlist.js';
import { fold } from './util.js';

const C = { id: 'feeds', name: 'Publisher feeds' };
export async function headlines(deskId, signal) {
  const desk = getDesk(deskId); const world = !desk.query;
  const feeds = [...new Map([...(desk.feeds || []), ...WORLD_FEEDS].map((f) => [f.url, f])).values()];
  const failed = []; const items = []; const cutoff = Date.now() - 48 * 3600e3;
  const own = new Set((desk.feeds || []).map((f) => f.url));
  const words = (desk.match?.length ? desk.match : fold(desk.query).split(/\W+/).filter((w) => w.length > 3)).map(fold);
  await Promise.all(feeds.map(async (f) => {
    try {
      const r = await getFeed(f.url, { ttl: 240, timeout: 12000, signal, retries: 0 });
      for (const e of r.entries) {
        if (!e.title || (e.publishedAt && Date.parse(e.publishedAt) < cutoff)) continue;
        if (!world && !words.some((w) => new RegExp(`(^|[^a-z0-9])${w}`).test(fold(`${e.title} ${own.has(f.url) ? '' : e.summary}`))) && !(own.has(f.url) && f.focused)) continue;
        items.push(makeItem(C, { kind: 'article', title: e.title, summary: e.summary, url: e.link, time: e.publishedAt, timeKind: 'published', outletName: f.name, author: e.author }, r));
      }
    } catch (e) { failed.push(f.name); void e; }
  }));
  if (failed.length < feeds.length) recordHealth('feeds', true, { count: items.length }); else recordHealth('feeds', false, { error: 'No news feed answered.', kind: 'offline' });
  const byId = new Map(items.map((i) => [i.id, i])); const a = analyze(items, '');
  const stories = a.stories.sort((x, y) => y.outlets * 2 + y.independent * 2 - (x.outlets * 2 + x.independent * 2) || String(y.latest?.time).localeCompare(String(x.latest?.time))).slice(0, 12).map((s) => { const lead = byId.get(s.id); return { ...s, url: lead?.url || null, outlet: lead?.outlet.name || '', searchText: headline(lead?.title || s.headline).replace(/[“”"‘’:;|]/g, ' ').split(/\s+/).slice(0, 9).join(' ') }; });
  return { stories, feeds: feeds.length, failed, at: new Date().toISOString() };
}
