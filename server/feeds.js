// RSS 2.0, RSS 1.0 (RDF) and Atom → plain entries.
import { forget, getXML, parseXML, SourceError } from './fetcher.js';
import { cleanText, toISO } from './util.js';

const arr = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
const txt = (v) => (v == null ? '' : typeof v === 'object' ? (Array.isArray(v) ? txt(v[0]) : v['#text'] ?? '') : String(v));

export function entriesFromXML(doc) {
  const channel = doc.rss?.channel ? arr(doc.rss.channel)[0] : null;
  const rdf = doc['rdf:RDF'];
  const atom = doc.feed;
  if (!channel && !rdf && !atom) throw new SourceError('This address did not return a news feed.', 'bad-data');
  const raw = channel ? arr(channel.item) : rdf ? arr(rdf.item) : arr(atom.entry);
  const title = cleanText(txt(channel?.title ?? rdf?.channel?.title ?? atom?.title));
  const entries = raw.map((it) => {
    let link = txt(it.link);
    if (!link && it.link) { const ls = arr(it.link); link = (ls.find((l) => (l['@rel'] || 'alternate') === 'alternate') || ls[0] || {})['@href'] || ''; }
    if (!link && /^https?:/.test(txt(it.guid))) link = txt(it.guid);
    const point = txt(it['georss:point']).trim().split(/[\s,]+/).map(Number);
    const lat = Number(txt(it['geo:lat']) || txt(it['geo:Point']?.['geo:lat']) || point[0] || NaN);
    const lon = Number(txt(it['geo:long']) || txt(it['geo:Point']?.['geo:long']) || point[1] || NaN);
    return {
      title: cleanText(txt(it.title)), link: link.trim(), id: txt(it.guid) || txt(it.id) || link,
      summary: cleanText(txt(it.description) || txt(it.summary) || txt(it['content:encoded']) || txt(it.content)).slice(0, 600),
      publishedAt: toISO(txt(it.pubDate) || txt(it.published) || txt(it['dc:date']) || txt(it.updated)),
      updatedAt: toISO(txt(it.updated)),
      author: cleanText(txt(it['dc:creator']) || txt(it.author?.name) || txt(it.author)),
      sourceName: cleanText(txt(it.source)), sourceUrl: arr(it.source)[0]?.['@url'] || '',
      categories: arr(it.category).map((c) => cleanText(txt(c) || c?.['@term'] || '')).filter(Boolean),
      lat: Number.isFinite(lat) ? lat : null, lon: Number.isFinite(lon) ? lon : null, raw: it,
    };
  });
  return { title, entries };
}
export async function getFeed(url, opts) { const r = await getXML(url, { ttl: 300, ...opts }); try { return { ...r, ...entriesFromXML(r.xml) }; } catch (e) { forget([r.key]); throw e; } }
export function parseFeed(text) { return entriesFromXML(parseXML(text)); }
