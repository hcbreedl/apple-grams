// Who is behind a web address. This describes ownership and role, not whether a given story is true.
// `owner` groups outlets that speak for the same organisation, so they count as ONE origin.
export const TIERS = {
  official: { label: 'Official', help: 'A government body, agency, court or organisation speaking for itself. Authoritative about its own acts and statements, and an interested party about everything else.' },
  wire: { label: 'Wire service', help: 'News agencies whose reports are republished by many outlets.' },
  established: { label: 'Established newsroom', help: 'Edited newsroom with its own reporters and a corrections practice. Can still be wrong early on.' },
  specialist: { label: 'Specialist', help: 'Research group, trade press or open-source investigators with subject expertise.' },
  local: { label: 'Local or regional', help: 'Often closest to events; smaller newsroom.' },
  statemedia: { label: 'State-controlled media', help: 'Editorial line set by a government. Useful for what that government says; not independent confirmation.' },
  govfunded: { label: 'Government-funded media', help: 'Paid for by a government with a policy interest. Check against others when that government is involved.' },
  advocacy: { label: 'Advocacy or campaign', help: 'Reports in support of a cause.' },
  aggregator: { label: 'Republisher', help: 'Mostly carries other outlets’ stories. Never counted as an origin.' },
  social: { label: 'Social post', help: 'Unverified account unless you confirm who runs it.' },
  satire: { label: 'Satire', help: 'Not factual reporting.' },
  reference: { label: 'Reference', help: 'Edited by volunteers. Use its footnotes, not the page itself, as evidence.' },
  nonnews: { label: 'Not news', help: 'Fiction, betting markets or user-written pages. Never counted as reporting.' },
  unrated: { label: 'Not rated', help: 'This dashboard has no information about this outlet. Look up who runs it.' },
};

const D = new Map();
function add(tier, list, extra = {}) { for (const [domain, name, more] of list) D.set(domain, { name, tier, owner: domain, ...extra, ...(more || {}) }); }

add('wire', [
  ['apnews.com', 'Associated Press', { country: 'US' }], ['reuters.com', 'Reuters', { country: 'GB' }], ['afp.com', 'Agence France-Presse', { country: 'FR' }],
  ['efe.com', 'EFE', { country: 'ES', note: 'Spanish state-owned agency' }], ['upi.com', 'UPI', { country: 'US' }], ['dpa.com', 'dpa', { country: 'DE' }],
  ['ansa.it', 'ANSA', { country: 'IT' }], ['kyodonews.net', 'Kyodo News', { country: 'JP' }], ['bloomberg.com', 'Bloomberg', { country: 'US' }],
]);
add('established', [
  ['nytimes.com', 'The New York Times', { country: 'US' }], ['washingtonpost.com', 'The Washington Post', { country: 'US' }], ['wsj.com', 'The Wall Street Journal', { country: 'US', owner: 'news-corp' }],
  ['npr.org', 'NPR', { country: 'US' }], ['pbs.org', 'PBS', { country: 'US' }], ['cnn.com', 'CNN', { country: 'US' }], ['cnnespanol.cnn.com', 'CNN en Español', { country: 'US', owner: 'cnn.com' }],
  ['abcnews.go.com', 'ABC News (US)', { country: 'US' }], ['abcnews.com', 'ABC News (US)', { country: 'US', owner: 'abcnews.go.com' }], ['cbsnews.com', 'CBS News', { country: 'US' }], ['nbcnews.com', 'NBC News', { country: 'US' }],
  ['telemundo.com', 'Noticias Telemundo', { country: 'US', owner: 'nbcnews.com' }], ['univision.com', 'Univision', { country: 'US' }], ['foxnews.com', 'Fox News', { country: 'US' }], ['usatoday.com', 'USA Today', { country: 'US' }],
  ['politico.com', 'Politico', { country: 'US' }], ['axios.com', 'Axios', { country: 'US' }], ['theatlantic.com', 'The Atlantic', { country: 'US' }], ['time.com', 'TIME', { country: 'US' }], ['propublica.org', 'ProPublica', { country: 'US' }],
  ['latimes.com', 'Los Angeles Times', { country: 'US' }], ['miamiherald.com', 'Miami Herald', { country: 'US', owner: 'mcclatchy' }], ['elnuevoherald.com', 'El Nuevo Herald', { country: 'US', owner: 'mcclatchy' }], ['mcclatchydc.com', 'McClatchy DC', { country: 'US', owner: 'mcclatchy' }],
  ['bbc.com', 'BBC', { country: 'GB', owner: 'bbc' }], ['bbc.co.uk', 'BBC', { country: 'GB', owner: 'bbc' }], ['theguardian.com', 'The Guardian', { country: 'GB' }], ['ft.com', 'Financial Times', { country: 'GB' }], ['economist.com', 'The Economist', { country: 'GB' }], ['news.sky.com', 'Sky News', { country: 'GB' }], ['independent.co.uk', 'The Independent', { country: 'GB' }], ['thetimes.com', 'The Times', { country: 'GB', owner: 'news-corp' }],
  ['cbc.ca', 'CBC', { country: 'CA' }], ['theglobeandmail.com', 'The Globe and Mail', { country: 'CA' }], ['abc.net.au', 'ABC (Australia)', { country: 'AU' }],
  ['dw.com', 'Deutsche Welle', { country: 'DE', note: 'German public broadcaster' }], ['france24.com', 'France 24', { country: 'FR', owner: 'fmm', note: 'French public broadcaster' }], ['rfi.fr', 'RFI', { country: 'FR', owner: 'fmm', note: 'French public broadcaster' }], ['lemonde.fr', 'Le Monde', { country: 'FR' }],
  ['elpais.com', 'El País', { country: 'ES' }], ['elmundo.es', 'El Mundo', { country: 'ES' }], ['rtve.es', 'RTVE', { country: 'ES', note: 'Spanish public broadcaster' }], ['spiegel.de', 'Der Spiegel', { country: 'DE' }],
  ['aljazeera.com', 'Al Jazeera', { country: 'QA', note: 'Funded by the government of Qatar' }], ['timesofisrael.com', 'The Times of Israel', { country: 'IL' }], ['haaretz.com', 'Haaretz', { country: 'IL' }], ['kyivindependent.com', 'The Kyiv Independent', { country: 'UA' }], ['meduza.io', 'Meduza', { country: 'LV' }],
  ['scmp.com', 'South China Morning Post', { country: 'HK' }], ['japantimes.co.jp', 'The Japan Times', { country: 'JP' }], ['nikkei.com', 'Nikkei', { country: 'JP' }], ['straitstimes.com', 'The Straits Times', { country: 'SG' }], ['thehindu.com', 'The Hindu', { country: 'IN' }],
  ['eluniversal.com.mx', 'El Universal', { country: 'MX' }], ['jornada.com.mx', 'La Jornada', { country: 'MX' }], ['folha.uol.com.br', 'Folha de S.Paulo', { country: 'BR' }], ['clarin.com', 'Clarín', { country: 'AR' }], ['infobae.com', 'Infobae', { country: 'AR' }], ['elnacional.com', 'El Nacional', { country: 'VE' }], ['efectococuyo.com', 'Efecto Cocuyo', { country: 'VE' }],
  ['cnbc.com', 'CNBC', { country: 'US' }], ['thehill.com', 'The Hill', { country: 'US' }], ['newsweek.com', 'Newsweek', { country: 'US' }], ['nbcmiami.com', 'NBC Miami', { country: 'US', owner: 'nbcnews.com' }], ['thestar.com.my', 'The Star (Malaysia)', { country: 'MY' }],
]);
add('local', [
  ['dominicantoday.com', 'Dominican Today', { country: 'DO' }], ['diariolibre.com', 'Diario Libre', { country: 'DO' }], ['listindiario.com', 'Listín Diario', { country: 'DO' }], ['local10.com', 'WPLG Local 10', { country: 'US' }], ['wlrn.org', 'WLRN', { country: 'US' }], ['sun-sentinel.com', 'South Florida Sun Sentinel', { country: 'US' }],
]);
add('specialist', [
  ['coindesk.com', 'CoinDesk'], ['cointelegraph.com', 'Cointelegraph'], ['marketsmedia.com', 'Markets Media'], ['factcrescendo.com', 'Fact Crescendo'],
]);
add('specialist', [
  ['bellingcat.com', 'Bellingcat'], ['understandingwar.org', 'Institute for the Study of War'], ['acleddata.com', 'ACLED'], ['crisisgroup.org', 'International Crisis Group'], ['csis.org', 'CSIS'], ['cfr.org', 'Council on Foreign Relations'],
  ['janes.com', 'Janes'], ['navalnews.com', 'Naval News'], ['news.usni.org', 'USNI News'], ['twz.com', 'The War Zone'], ['defensenews.com', 'Defense News', { owner: 'sightline' }], ['militarytimes.com', 'Military Times', { owner: 'sightline' }], ['breakingdefense.com', 'Breaking Defense'], ['defenseone.com', 'Defense One'],
  ['bleepingcomputer.com', 'BleepingComputer'], ['krebsonsecurity.com', 'Krebs on Security'], ['therecord.media', 'The Record'], ['thehackernews.com', 'The Hacker News'], ['darkreading.com', 'Dark Reading'], ['securityweek.com', 'SecurityWeek'], ['netblocks.org', 'NetBlocks'], ['kentik.com', 'Kentik'],
  ['tankertrackers.com', 'TankerTrackers'], ['gcaptain.com', 'gCaptain'], ['maritime-executive.com', 'The Maritime Executive'], ['lloydslist.com', 'Lloyd’s List'], ['splash247.com', 'Splash247'], ['tradewindsnews.com', 'TradeWinds'], ['oilprice.com', 'OilPrice.com'], ['argusmedia.com', 'Argus Media'], ['kpler.com', 'Kpler'],
  ['snopes.com', 'Snopes'], ['politifact.com', 'PolitiFact'], ['factcheck.org', 'FactCheck.org'], ['fullfact.org', 'Full Fact'], ['maldita.es', 'Maldita.es'], ['newtral.es', 'Newtral'], ['chequeado.com', 'Chequeado'], ['leadstories.com', 'Lead Stories'], ['newsguardrealitycheck.com', 'NewsGuard Reality Check'], ['cazadoresdefakenews.info', 'Cazadores de Fake News'], ['cotejo.info', 'Cotejo'], ['factcrescendo.com', 'Fact Crescendo'], ['newschecker.in', 'Newschecker'], ['factcheck.afp.com', 'AFP Fact Check', { owner: 'afp.com' }], ['factual.afp.com', 'AFP Factual', { owner: 'afp.com' }],
  ['lawfaremedia.org', 'Lawfare'], ['scotusblog.com', 'SCOTUSblog'], ['justsecurity.org', 'Just Security'], ['courthousenews.com', 'Courthouse News'], ['hrw.org', 'Human Rights Watch', { tier: 'advocacy' }], ['amnesty.org', 'Amnesty International', { tier: 'advocacy' }],
]);
add('govfunded', [
  ['voanews.com', 'Voice of America', { country: 'US', owner: 'us-gov-media', note: 'Funded by the US government' }], ['rferl.org', 'RFE/RL', { country: 'US', owner: 'us-gov-media', note: 'Funded by the US government' }], ['martinoticias.com', 'Martí Noticias', { country: 'US', owner: 'us-gov-media', note: 'Funded by the US government to broadcast to Cuba' }],
]);
add('statemedia', [
  ['rt.com', 'RT', { country: 'RU', owner: 'ru-state' }], ['sputnikglobe.com', 'Sputnik', { country: 'RU', owner: 'ru-state' }], ['noticiaslatam.lat', 'Sputnik Mundo', { country: 'RU', owner: 'ru-state' }], ['tass.com', 'TASS', { country: 'RU', owner: 'ru-state' }], ['tass.ru', 'TASS', { country: 'RU', owner: 'ru-state' }], ['ria.ru', 'RIA Novosti', { country: 'RU', owner: 'ru-state' }],
  ['xinhuanet.com', 'Xinhua', { country: 'CN', owner: 'cn-state' }], ['news.cn', 'Xinhua', { country: 'CN', owner: 'cn-state' }], ['cgtn.com', 'CGTN', { country: 'CN', owner: 'cn-state' }], ['globaltimes.cn', 'Global Times', { country: 'CN', owner: 'cn-state' }], ['chinadaily.com.cn', 'China Daily', { country: 'CN', owner: 'cn-state' }], ['peoplesdaily.com.cn', 'People’s Daily', { country: 'CN', owner: 'cn-state' }],
  ['presstv.ir', 'Press TV', { country: 'IR', owner: 'ir-state' }], ['irna.ir', 'IRNA', { country: 'IR', owner: 'ir-state' }], ['tasnimnews.com', 'Tasnim', { country: 'IR', owner: 'ir-state', note: 'Linked to the IRGC' }], ['kcna.kp', 'KCNA', { country: 'KP', owner: 'kp-state' }],
  ['telesurtv.net', 'teleSUR', { country: 'VE', owner: 've-state', note: 'Funded mainly by Venezuela, with Cuba and Nicaragua' }], ['telesurenglish.net', 'teleSUR English', { country: 'VE', owner: 've-state', note: 'Funded mainly by Venezuela, with Cuba and Nicaragua' }], ['vtv.gob.ve', 'VTV', { country: 'VE', owner: 've-state' }],
  ['aa.com.tr', 'Anadolu Agency', { country: 'TR', owner: 'tr-state' }], ['trtworld.com', 'TRT World', { country: 'TR', owner: 'tr-state' }],
]);
const CU = { country: 'CU', owner: 'cu-state' };
add('statemedia', [
  ['granma.cu', 'Granma', { note: 'Newspaper of the Communist Party of Cuba' }], ['cubadebate.cu', 'Cubadebate'], ['prensa-latina.cu', 'Prensa Latina'], ['plenglish.com', 'Prensa Latina (English)'], ['juventudrebelde.cu', 'Juventud Rebelde'], ['trabajadores.cu', 'Trabajadores'], ['acn.cu', 'Agencia Cubana de Noticias'], ['cubanews.acn.cu', 'Cuban News Agency'], ['radiorebelde.cu', 'Radio Rebelde'], ['radiohc.cu', 'Radio Habana Cuba'], ['tvyumuri.cu', 'TV Yumurí'], ['radioprogreso.icrt.cu', 'Radio Progreso'], ['guerrillero.cu', 'Guerrillero'], ['giron.cu', 'Girón'], ['5septiembre.cu', '5 de Septiembre'], ['tvcubana.icrt.cu', 'Televisión Cubana'], ['canalcaribe.icrt.cu', 'Canal Caribe'], ['cubasi.cu', 'CubaSí'],
], CU);
add('official', [
  ['minrex.gob.cu', 'Cuban Foreign Ministry'], ['cubaminrex.cu', 'Cuban Foreign Ministry'], ['misiones.cubaminrex.cu', 'Cuban diplomatic missions'], ['presidencia.gob.cu', 'Presidency of Cuba'], ['gacetaoficial.gob.cu', 'Cuban Official Gazette'], ['insmet.cu', 'Cuban Meteorological Institute (INSMET)'], ['unionelectrica.cu', 'Unión Eléctrica (Cuban grid operator)'],
], CU);
add('established', [
  ['14ymedio.com', '14ymedio', { country: 'CU', note: 'Independent Cuban outlet' }], ['diariodecuba.com', 'Diario de Cuba', { country: 'ES', note: 'Independent Cuban outlet based in Madrid' }], ['oncubanews.com', 'OnCuba News', { country: 'US' }], ['eltoque.com', 'elTOQUE', { country: 'CU', note: 'Independent Cuban outlet' }], ['havanatimes.org', 'Havana Times', { country: 'NI' }], ['cubanet.org', 'CubaNet', { country: 'US' }], ['cibercuba.com', 'CiberCuba', { country: 'ES' }], ['cubaheadlines.com', 'CubaHeadlines', { country: 'ES', owner: 'cibercuba.com', note: 'Appears to be an English mirror of CiberCuba' }], ['directoriocubano.info', 'Directorio Cubano', { tier: 'aggregator' }], ['periodicocubano.com', 'Periódico Cubano', { tier: 'aggregator' }], ['cubanoticias360.com', 'CubaNoticias360', { tier: 'aggregator' }], ['adncuba.com', 'ADN Cuba', { country: 'US' }], ['translatingcuba.com', 'Translating Cuba', { tier: 'aggregator' }], ['periodismodebarrio.org', 'Periodismo de Barrio', { country: 'CU' }], ['eltoque.org', 'elTOQUE', { owner: 'eltoque.com' }],
], { tier: 'local' });
add('aggregator', [
  ['news.google.com', 'Google News'], ['msn.com', 'MSN'], ['yahoo.com', 'Yahoo'], ['news.yahoo.com', 'Yahoo News'], ['newsbreak.com', 'NewsBreak'], ['israel.com', 'Israel.com'], ['headtopics.com', 'HeadTopics'], ['aol.com', 'AOL'], ['flipboard.com', 'Flipboard'], ['smartnews.com', 'SmartNews'], ['bignewsnetwork.com', 'Big News Network'], ['drudgereport.com', 'Drudge Report'], ['allsides.com', 'AllSides'], ['ground.news', 'Ground News'], ['dailymotion.com', 'Dailymotion'], ['devdiscourse.com', 'Devdiscourse'], ['menafn.com', 'MENAFN'],
]);
add('social', [
  ['x.com', 'X'], ['twitter.com', 'X'], ['facebook.com', 'Facebook'], ['instagram.com', 'Instagram'], ['tiktok.com', 'TikTok'], ['youtube.com', 'YouTube'], ['youtu.be', 'YouTube'], ['reddit.com', 'Reddit'], ['old.reddit.com', 'Reddit'], ['t.me', 'Telegram'], ['bsky.app', 'Bluesky'], ['mastodon.social', 'Mastodon'], ['truthsocial.com', 'Truth Social'], ['threads.net', 'Threads'], ['threads.com', 'Threads'], ['vk.com', 'VK'], ['substack.com', 'Substack'], ['medium.com', 'Medium'],
]);
add('satire', [
  ['theonion.com', 'The Onion'], ['babylonbee.com', 'The Babylon Bee'], ['elmundotoday.com', 'El Mundo Today'], ['duffelblog.com', 'Duffel Blog'], ['waterfordwhispersnews.com', 'Waterford Whispers News'], ['thebeaverton.com', 'The Beaverton'], ['newsthump.com', 'NewsThump'],
]);
add('nonnews', [
  ['fandom.com', 'Fandom (fan-written wiki, often fiction)'], ['polymarket.com', 'Polymarket (betting market)'], ['kalshi.com', 'Kalshi (betting market)'], ['manifold.markets', 'Manifold (betting market)'], ['metaculus.com', 'Metaculus (forecasts)'], ['quora.com', 'Quora'], ['wattpad.com', 'Wattpad'],
]);
add('reference', [['wikipedia.org', 'Wikipedia'], ['wikidata.org', 'Wikidata']]);
add('official', [
  ['un.org', 'United Nations', { owner: 'un' }], ['news.un.org', 'UN News', { owner: 'un' }], ['reliefweb.int', 'ReliefWeb (UN OCHA)', { owner: 'un' }], ['who.int', 'World Health Organization', { owner: 'un' }], ['iaea.org', 'IAEA', { owner: 'un' }], ['ohchr.org', 'UN Human Rights', { owner: 'un' }], ['unhcr.org', 'UNHCR', { owner: 'un' }],
  ['paho.org', 'Pan American Health Organization'], ['nato.int', 'NATO'], ['oas.org', 'Organization of American States'], ['icrc.org', 'Red Cross (ICRC)', { tier: 'specialist' }], ['europa.eu', 'European Union', { owner: 'eu' }], ['gov.uk', 'UK Government', { country: 'GB', owner: 'gb-gov' }], ['kremlin.ru', 'Kremlin', { country: 'RU', owner: 'ru-state' }],
]);

/** Wire credits and named origins to look for inside headlines and summaries. */
export const CREDITS = [
  ['apnews.com', /\(AP\)|\bAssociated Press\b|\bAP (?:reports?|says|sources?|news)\b|[-–|]\s*AP$/], ['reuters.com', /\bReuters\b/], ['afp.com', /\bAFP\b|Agence France-Presse/], ['efe.com', /\bEFE\b/], ['bloomberg.com', /\bBloomberg\b/],
  ['axios.com', /\bAxios\b/], ['nytimes.com', /\bNew York Times\b|\bNYT\b/], ['washingtonpost.com', /\bWashington Post\b|\bWaPo\b/], ['wsj.com', /\bWall Street Journal\b|\bWSJ\b/], ['cnn.com', /\bCNN\b/], ['miamiherald.com', /\bMiami Herald\b/], ['politico.com', /\bPolitico\b/],
  ['cbsnews.com', /\bCBS News\b|\bCBS (?:reports?|says)\b/], ['nbcnews.com', /\bNBC News\b|\bNBC (?:reports?|says)\b/], ['abcnews.go.com', /\bABC News\b/], ['theatlantic.com', /\bThe Atlantic\b/], ['foxnews.com', /\bFox News\b/],
  ['cu-state', /\bPrensa Latina\b|\bCubadebate\b|\bGranma\b/], ['netblocks.org', /\bNetBlocks\b/],
];

export function ownerInfo(owner) {
  if (D.has(owner)) return D.get(owner);
  const names = { 'cu-state': 'Cuban state media and government', 'us-gov': 'US government', 'us-courts': 'US courts', 'us-gov-media': 'US government-funded media', 'ru-state': 'Russian state', 'cn-state': 'Chinese state', 'ir-state': 'Iranian state', 've-state': 'Venezuelan state', 'tr-state': 'Turkish state', 'kp-state': 'North Korean state', un: 'United Nations', eu: 'European Union', 'gb-gov': 'UK government', mcclatchy: 'Miami Herald / McClatchy', 'news-corp': 'News Corp', bbc: 'BBC', fmm: 'France Médias Monde', sightline: 'Sightline Media' };
  return { name: names[owner] || owner };
}

export function outletFor(domain, hint = {}) {
  const d = String(domain || '').toLowerCase();
  let hit = null; let probe = d;
  while (probe && !hit) { hit = D.get(probe) || null; probe = probe.includes('.') ? probe.slice(probe.indexOf('.') + 1) : ''; }
  if (hit) return { domain: d, name: hit.name, tier: hint.tier && hit.tier === 'unrated' ? hint.tier : hit.tier, owner: hit.owner, country: hit.country || null, note: hit.note || null };
  const official = (owner, country) => ({ domain: d, name: hint.name || d, tier: 'official', owner, country, note: null });
  if (/(^|\.)(?:uscourts|supremecourt)\.gov$/.test(d)) return official('us-courts', 'US');
  if (/(^|\.)(gov|mil)$/.test(d)) return official('us-gov', 'US');
  const foreign = d.match(/(?:^|\.)(?:gov|gob|gouv|go|mil)\.([a-z]{2})$/);
  if (foreign) return official(foreign[1] === 'cu' ? 'cu-state' : `${foreign[1]}-gov`, foreign[1].toUpperCase());
  if (/\.gub\.uy$/.test(d)) return official('uy-gov', 'UY');
  return { domain: d, name: hint.name || d || 'Unknown source', tier: hint.tier && TIERS[hint.tier] ? hint.tier : hint.kind === 'social' ? 'social' : hint.kind === 'official' ? 'official' : 'unrated', owner: d || hint.name || 'unknown', country: null, note: null };
}
