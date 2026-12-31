// Publisher news feeds, kept in one place.
// confidence: A = the address is carried by maintained public feed lists or by the publisher's own documents;
//             B = seen in one independent list or search result. Nothing below B is included.
// `focused` marks an outlet that covers Cuba only, so its stories belong on the Cuba desk even when the headline does not say "Cuba".
// Addresses were checked by research in December 2026, not by calling them. The dashboard names any feed that does not answer.
// Not listed because no news feed address could be confirmed: Martí Noticias, Miami Herald, El Nuevo Herald, WLRN, Local 10, CBS Miami,
// AP and Reuters (neither offers a public feed). Google News search covers all of them.

export const WORLD_FEEDS = [
  { name: 'BBC News World', url: 'https://feeds.bbci.co.uk/news/world/rss.xml', confidence: 'A' },
  { name: 'The Guardian World', url: 'https://www.theguardian.com/world/rss', confidence: 'A' },
  { name: 'Al Jazeera', url: 'https://www.aljazeera.com/xml/rss/all.xml', confidence: 'A' },
  { name: 'Deutsche Welle', url: 'https://rss.dw.com/xml/rss-en-all', confidence: 'A' },
  { name: 'France 24', url: 'https://www.france24.com/en/rss', confidence: 'A' },
  { name: 'Euronews', url: 'https://www.euronews.com/rss?format=xml', confidence: 'A' },
  { name: 'Le Monde in English', url: 'https://www.lemonde.fr/en/rss/une.xml', confidence: 'A' },
  { name: 'Sky News', url: 'https://feeds.skynews.com/feeds/rss/home.xml', confidence: 'A' },
  { name: 'NPR World', url: 'https://feeds.npr.org/1004/rss.xml', confidence: 'A' },
  { name: 'PBS NewsHour', url: 'https://www.pbs.org/newshour/feeds/rss/headlines', confidence: 'A' },
  { name: 'ABC News (US)', url: 'https://feeds.abcnews.com/abcnews/topstories', confidence: 'A' },
  { name: 'CBS News', url: 'https://www.cbsnews.com/latest/rss/main', confidence: 'A' },
  { name: 'NBC News', url: 'https://feeds.nbcnews.com/nbcnews/public/news', confidence: 'A' },
  { name: 'The New York Times World', url: 'https://rss.nytimes.com/services/xml/rss/nyt/World.xml', confidence: 'A' },
  { name: 'The Washington Post World', url: 'https://feeds.washingtonpost.com/rss/world', confidence: 'A' },
  { name: 'Politico', url: 'https://rss.politico.com/politics-news.xml', confidence: 'A' },
  { name: 'The Hill', url: 'https://thehill.com/news/feed', confidence: 'A' },
  { name: 'CBC World', url: 'https://www.cbc.ca/webfeed/rss/rss-world', confidence: 'A' },
  { name: 'South China Morning Post', url: 'https://www.scmp.com/rss/91/feed/', confidence: 'A' },
  { name: 'The Kyiv Independent', url: 'https://kyivindependent.com/news-archive/rss/', confidence: 'A' },
  { name: 'USNI News', url: 'https://news.usni.org/feed', confidence: 'A' },
  { name: 'Defense News', url: 'https://www.defensenews.com/arc/outboundfeeds/rss/?outputType=xml', confidence: 'A' },
  { name: 'International Crisis Group', url: 'https://www.crisisgroup.org/rss', confidence: 'A' },
  { name: 'gCaptain', url: 'https://gcaptain.com/feed/', confidence: 'A' },
  { name: 'UN News', url: 'https://news.un.org/feed/subscribe/en/news/all/rss.xml', confidence: 'A' },
];

export const CUBA_FEEDS = [
  // Cuban state
  { name: 'Granma (English)', url: 'https://en.granma.cu/feed', confidence: 'A' },
  { name: 'Granma (Spanish)', url: 'https://www.granma.cu/feed', confidence: 'B' },
  { name: 'Cubadebate', url: 'http://www.cubadebate.cu/feed/', confidence: 'B' },
  { name: 'Prensa Latina', url: 'https://www.prensa-latina.cu/feed/', confidence: 'B' },
  // Independent and diaspora
  { name: '14ymedio', url: 'https://www.14ymedio.com/rss', confidence: 'A', focused: true },
  { name: 'Diario de Cuba', url: 'https://diariodecuba.com/rss.xml', confidence: 'A', focused: true },
  { name: 'CubaNet', url: 'https://www.cubanet.org/feed', confidence: 'A', focused: true },
  { name: 'CiberCuba', url: 'https://www.cibercuba.com/noticias/cibercuba/rss.xml', confidence: 'A' },
  { name: 'elTOQUE', url: 'https://eltoque.com/feed', confidence: 'B', focused: true },
  { name: 'OnCuba News', url: 'https://oncubanews.com/feed/', confidence: 'B', focused: true },
  { name: 'Havana Times', url: 'https://havanatimes.org/feed', confidence: 'A', focused: true },
  { name: 'Translating Cuba', url: 'https://translatingcuba.com/feed/', confidence: 'B', focused: true },
  { name: 'Periódico Cubano', url: 'https://www.periodicocubano.com/feed/', confidence: 'B' },
  // Florida
  { name: 'NBC 6 South Florida', url: 'https://www.nbcmiami.com/?rss=y', confidence: 'B' },
  { name: 'WSVN 7 News Miami', url: 'https://wsvn.com/feed/', confidence: 'B' },
  // Regional desks of international newsrooms
  { name: 'The Guardian Caribbean', url: 'https://www.theguardian.com/world/caribbean/rss', confidence: 'A' },
  { name: 'BBC Latin America', url: 'https://feeds.bbci.co.uk/news/world/latin_america/rss.xml', confidence: 'A' },
  { name: 'BBC Mundo', url: 'https://feeds.bbci.co.uk/mundo/rss.xml', confidence: 'A' },
];
