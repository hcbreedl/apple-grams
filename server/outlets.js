// Who is behind a web address. This describes ownership and role, not whether a given story is true.
// `owner` groups outlets that speak for the same organisation, so they count as ONE origin.
import { MORE, OWNER_NAMES } from './outlets-more.js';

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
function add(tier, list, extra = {}) { for (const [domain, name, more] of list) D.set(domain, { name, tier, owner: domain, core: true, ...extra, ...(more || {}) }); }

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
  ['voanews.com', 'Voice of America', { country: 'US', owner: 'us-gov-media', note: 'Funded by the US government' }], ['rferl.org', 'RFE/RL', { country: 'US', owner: 'us-gov-media', note: 'Funded by the US government' }], ['radiotelevisionmarti.com', 'Martí Noticias', { country: 'US', owner: 'us-gov-media', note: 'Funded by the US government to broadcast to Cuba' }], ['martinoticias.com', 'Martí Noticias', { country: 'US', owner: 'us-gov-media', note: 'Funded by the US government to broadcast to Cuba' }],
]);
add('statemedia', [
  ['rt.com', 'RT', { country: 'RU', owner: 'ru-state' }], ['sputnikglobe.com', 'Sputnik', { country: 'RU', owner: 'ru-state' }], ['sputniknews.lat', 'Sputnik Mundo', { country: 'RU', owner: 'ru-state' }], ['noticiaslatam.lat', 'Sputnik Mundo', { country: 'RU', owner: 'ru-state' }], ['tass.com', 'TASS', { country: 'RU', owner: 'ru-state' }], ['tass.ru', 'TASS', { country: 'RU', owner: 'ru-state' }], ['ria.ru', 'RIA Novosti', { country: 'RU', owner: 'ru-state' }],
  ['xinhuanet.com', 'Xinhua', { country: 'CN', owner: 'cn-state' }], ['news.cn', 'Xinhua', { country: 'CN', owner: 'cn-state' }], ['cgtn.com', 'CGTN', { country: 'CN', owner: 'cn-state' }], ['globaltimes.cn', 'Global Times', { country: 'CN', owner: 'cn-state' }], ['chinadaily.com.cn', 'China Daily', { country: 'CN', owner: 'cn-state' }], ['peoplesdaily.com.cn', 'People’s Daily', { country: 'CN', owner: 'cn-state' }],
  ['presstv.ir', 'Press TV', { country: 'IR', owner: 'ir-state' }], ['irna.ir', 'IRNA', { country: 'IR', owner: 'ir-state' }], ['tasnimnews.com', 'Tasnim', { country: 'IR', owner: 'ir-state', note: 'Linked to the IRGC' }], ['kcna.kp', 'KCNA', { country: 'KP', owner: 'kp-state' }],
  ['telesurtv.net', 'teleSUR', { country: 'VE', owner: 've-state', note: 'Funded mainly by Venezuela, with Cuba and Nicaragua' }], ['telesurenglish.net', 'teleSUR English', { country: 'VE', owner: 've-state', note: 'Funded mainly by Venezuela, with Cuba and Nicaragua' }], ['vtv.gob.ve', 'VTV', { country: 'VE', owner: 've-state' }],
  ['aa.com.tr', 'Anadolu Agency', { country: 'TR', owner: 'tr-state' }], ['trtworld.com', 'TRT World', { country: 'TR', owner: 'tr-state' }],
]);
const CU = { country: 'CU', owner: 'cu-state' };
add('statemedia', [
  ['granma.cu', 'Granma', { note: 'Newspaper of the Communist Party of Cuba' }], ['cubadebate.cu', 'Cubadebate'], ['prensa-latina.cu', 'Prensa Latina'], ['plenglish.com', 'Prensa Latina (English)'], ['juventudrebelde.cu', 'Juventud Rebelde'], ['trabajadores.cu', 'Trabajadores'], ['acn.cu', 'Agencia Cubana de Noticias'], ['cubanews.acn.cu', 'Cuban News Agency'], ['radiorebelde.cu', 'Radio Rebelde'], ['radiohc.cu', 'Radio Habana Cuba'], ['tvyumuri.cu', 'TV Yumurí'], ['radioprogreso.icrt.cu', 'Radio Progreso'], ['guerrillero.cu', 'Guerrillero'], ['giron.cu', 'Girón'], ['5septiembre.cu', '5 de Septiembre'], ['tvcubana.icrt.cu', 'Televisión Cubana'], ['canalcaribe.icrt.cu', 'Canal Caribe'], ['cubasi.cu', 'CubaSí'], ['escambray.cu', 'Escambray'], ['vanguardia.cu', 'Vanguardia'], ['bohemia.cu', 'Bohemia'], ['ahora.cu', '¡Ahora!'], ['sierramaestra.cu', 'Sierra Maestra'], ['tribuna.cu', 'Tribuna de La Habana'], ['periodico26.cu', 'Periódico 26'], ['razonesdecuba.cu', 'Razones de Cuba'], ['lademajagua.cu', 'La Demajagua'], ['invasor.cu', 'Invasor'], ['adelante.cu', 'Adelante'], ['venceremos.cu', 'Venceremos'], ['radiobayamo.icrt.cu', 'Radio Bayamo'],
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

for (const [tier, text] of Object.entries(MORE)) for (const line of text.trim().split('\n')) {
  const country = line.slice(0, 2);
  for (const part of line.slice(3).split(';')) { const [, domain, name, owner] = part.trim().match(/^([^=\s]+)=([^@]+?)(?:@(\S+))?$/); D.set(domain, { name, tier, country, owner: owner || domain }); }
}
// Outlets listed above under their own name whose owner also runs others in the longer list.
for (const [domain, owner] of [['politico.com', 'axel-springer'], ['thehill.com', 'nexstar'], ['usatoday.com', 'gannett'], ['elpais.com', 'prisa'], ['clarin.com', 'clarin'], ['univision.com', 'televisaunivision'], ['sun-sentinel.com', 'alden']]) D.get(domain).owner = owner;
const NOTES = { 'cubanet.org': 'Exile newsroom in Miami. Has received US government grants', 'diariodecuba.com': 'Exile newsroom in Madrid. Has received US government grants', 'adncuba.com': 'Exile newsroom in Miami. Has received US government grants', 'aninews.in': 'Private Indian agency', 'yna.co.kr': 'Partly funded by the South Korean government', 'focustaiwan.tw': 'National agency, partly funded by Taiwan’s government', 'channelnewsasia.com': 'Owned by a Singapore state company', 'stripes.com': 'Part-funded by the US Defense Department, with editorial independence set by law', 'nypost.com': 'Tabloid', 'dailymail.co.uk': 'Tabloid', 'mirror.co.uk': 'Tabloid', 'express.co.uk': 'Tabloid', 'thesun.co.uk': 'Tabloid', 'bild.de': 'Tabloid', 'forbes.com': 'Many articles are by outside contributors', 'agenciabrasil.ebc.com.br': 'Brazilian public agency', 'alarabiya.net': 'Saudi-owned', 'arabnews.com': 'Saudi-owned', 'aawsat.com': 'Saudi-owned', 'thenationalnews.com': 'Abu Dhabi-owned' };
for (const [domain, note] of Object.entries(NOTES)) D.get(domain).note = note;

// ---------- who another outlet's text gives as its source ----------
// A bare word is not a credit: Granma is also a province, "In the Atlantic" is an ocean and AFP is also the Philippine armed forces.
// So a name counts only where the wording attributes the report to it.
const ALIASES = { 'apnews.com': ['AP', 'The AP', 'Associated Press', 'The Associated Press'], 'reuters.com': ['Reuters'], 'afp.com': ['AFP', 'Agence France-Presse'], 'efe.com': ['EFE', 'Agencia EFE'], 'bloomberg.com': ['Bloomberg', 'Bloomberg News'], 'nytimes.com': ['New York Times', 'The New York Times', 'NYT', 'NY Times'], 'washingtonpost.com': ['Washington Post', 'The Washington Post', 'WaPo'], 'wsj.com': ['Wall Street Journal', 'The Wall Street Journal', 'WSJ', 'The WSJ'], 'cbsnews.com': ['CBS', 'CBS News'], 'nbcnews.com': ['NBC', 'NBC News'], 'abcnews.go.com': ['ABC News'], 'foxnews.com': ['Fox News', 'Fox'], 'bbc.com': ['BBC', 'The BBC'], 'ft.com': ['FT', 'The FT', 'Financial Times', 'The Financial Times'], 'theguardian.com': ['Guardian', 'The Guardian'], 'theatlantic.com': ['The Atlantic'], 'economist.com': ['The Economist'], 'miamiherald.com': ['Miami Herald', 'The Miami Herald'], 'granma.cu': ['Granma'], 'cubadebate.cu': ['Cubadebate'], 'prensa-latina.cu': ['Prensa Latina'], 'tass.com': ['TASS'], 'xinhuanet.com': ['Xinhua'], 'netblocks.org': ['NetBlocks'] };
// Outlet names that are also everyday words. They are never read as a credit.
const EVERYDAY = new Set(['time', 'fortune', 'reason', 'metro (uk)', 'hoy', 'globo', 'the times', 'the star (malaysia)', 'the record', 'yahoo', 'x', 'reddit', 'perfil', 'the wire (india)', 'stat', 'el país', 'el mundo', 'expreso', 'proceso', 'primicias', 'semana', 'tempo', 'público', 'expresso', 'acento', 'wired', 'slate', 'the intercept', 'the tribune (india)', 'the tribune (bahamas)', 'the independent', 'the telegraph', 'cooperativa', 'la prensa (panama)', 'confidencial', 'the journal', 'ain', 'dr', 'as', 'la verdad', 'the insider', 'la razón', 'latinus', 'the hill']);
const NAMED = new Map();
for (const [domain, v] of D) if (['wire', 'established', 'specialist', 'local', 'statemedia'].includes(v.tier)) { const plain = v.name.replace(/\s*\([^)]*\)$/, ''); if (plain.length > 2 && !EVERYDAY.has(v.name.toLowerCase()) && !EVERYDAY.has(plain.toLowerCase()) && !NAMED.has(plain)) NAMED.set(plain, domain); }
for (const [domain, names] of Object.entries(ALIASES)) for (const n of names) NAMED.set(n, domain);
for (const [n, domain] of [['El País', 'elpais.com'], ['The Hill', 'thehill.com'], ['The Times of London', 'thetimes.com'], ['The Telegraph', 'telegraph.co.uk'], ['The Independent', 'independent.co.uk']]) NAMED.set(n, domain);
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const ANY = `(${[...NAMED.keys()].sort((a, b) => b.length - a.length).map(esc).join('|')})`;
const EDGE = '(?<![\\p{L}\\p{N}.])'; const END = '(?![\\p{L}\\p{N}])';
const CREDIT_FORMS = [
  `\\(${ANY}\\)`, // (AP)
  `${EDGE}(?:[Aa]ccording to|[Pp]er|[Vv]ia|[Tt]old|[Tt]ells|[Cc]iting|[Cc]ites|[Rr]eported by|[Ff]irst reported by|[Ii]nterview with|[Ss]eg[uú]n|SEG[UÚ]N|[Cc]ita(?:ndo)? a|[Dd]e acuerdo con|[Rr]evel[aó]|[Ii]nform[aó]|[Rr]eport[aó]|[Aa]segur[aó]|[Pp]ublic[aó]|[Dd]ijo a|[Ee]ntrevista con)\\s+(?:the |el |la |a |al )?${ANY}${END}`,
  `${EDGE}${ANY}(?:[’']s)?\\s+(?:[Nn]ews\\s+|[Ee]xclusive\\b|[Rr]eport(?:s|ed|ing)?\\b|[Ss]ay(?:s)?\\b|[Ss]aid\\b|[Ll]earn(?:s|ed)\\b|[Ff]inds\\b|[Ff]ound\\b|[Rr]eveal(?:s|ed)\\b|[Ii]nvestigation\\b|[Aa]nalysis\\b|[Pp]oll\\b|[Ss]ources?\\b|informa\\b|inform[óo](?!\\p{L})|reporta\\b|report[óo](?!\\p{L})|revela\\b|revel[óo](?!\\p{L})|asegura\\b|publica\\b|public[óo](?!\\p{L}))`,
  `(?:^|[.!?»”"]\\s+)${ANY}:\\s`, // "CNN: CIA says …"
  `\\s[-–—|]\\s*${ANY}\\s*$`, // "… - Reuters"
  `:\\s+${ANY}\\s*$`, // "…: Axios"
].map((f) => new RegExp(f, 'u'));
const WIRES = [['reuters.com', /\bReuters\b/], ['apnews.com', /\bAssociated Press\b/], ['afp.com', /\bAgence France-Presse\b/], ['efe.com', /\bAgencia EFE\b|\bEFE\b/]];
const PHOTO = /\b(?:photo(?:graph)?|image|picture|foto|imagen|cr[ée]dito|archivo|file)s?\b[^.·]{0,40}(?:Reuters|AP|AFP|EFE|Associated Press|Getty)|(?:Reuters|AP|AFP|EFE|Associated Press)\s*[/|]\s*[\p{Lu}][\p{L}]+/giu;
/** The outlet a text names as its source, as { owner, name }, or null. */
export function creditIn(title, summary, outlet) {
  for (const raw of [title, summary]) {
    const text = String(raw || '').replace(PHOTO, ' '); let best = null;
    for (const re of CREDIT_FORMS) { const m = text.match(re); if (!m) continue; const domain = NAMED.get(m[1]); if (m[1] === 'AFP' && /\bAFP\s+(?:says|said|report)/.test(m[0]) && /\b(?:Philippin\w*|Filipin\w*|Manila|NPA|Mindanao|West Philippine|troops|soldiers)\b/.test(text)) continue; if (!best || m.index < best.at) best = { at: m.index, domain }; }
    for (const [domain, re] of WIRES) { const m = text.match(re); if (m && (!best || m.index < best.at)) best = { at: m.index, domain }; }
    if (best) { const hit = D.get(best.domain); if (hit.owner !== outlet?.owner) return { owner: hit.owner, name: hit.name }; }
  }
  return null;
}

export function ownerInfo(owner) {
  if (D.has(owner)) return D.get(owner);
  const names = { 'cu-state': 'Cuban state media and government', 'us-gov': 'US government', 'us-courts': 'US courts', 'us-gov-media': 'US government-funded media', 'ru-state': 'Russian state', 'cn-state': 'Chinese state', 'ir-state': 'Iranian state', 've-state': 'Venezuelan state', 'tr-state': 'Turkish state', 'kp-state': 'North Korean state', un: 'United Nations', eu: 'European Union', 'gb-gov': 'UK government', mcclatchy: 'Miami Herald / McClatchy', 'news-corp': 'News Corp', bbc: 'BBC', fmm: 'France Médias Monde', sightline: 'Sightline Media', ...OWNER_NAMES };
  return { name: names[owner] || owner };
}

// ---------- addresses that borrow a known name ----------
const SECOND = new Set(['co', 'com', 'org', 'net', 'gov', 'gob', 'edu', 'ac']);
const COUNTRY_NAMES = typeof Intl.DisplayNames === 'function' ? new Intl.DisplayNames(['en'], { type: 'region' }) : null;
/** The part of a host name its owner chose: "bbc-news" in www.bbc-news.co.uk. */
const chosen = (d) => { const p = d.split('.'); if (p.length < 2) return ''; p.pop(); if (p.length > 1 && SECOND.has(p.at(-1))) p.pop(); return p.at(-1) || ''; };
const plainLabel = (d) => chosen(d).replace(/-/g, '');
// Names that are also everyday words: another site using one is not imitating anybody.
const ORDINARY = new Set(('time reason metro nation people mirror standard record slate scroll tribune tribuna semana prensa publico cronica adelante ahora info news india inews stuff wired stern welt zeit zona dawn telegraph express expresso proceso perfil expreso primicias gestion cuatro cope milenio excelsior invasor giron escambray bohemia pulzo thenews thesun thestar theage therecord theverge theprint scotsman newsday cleveland syracuse military joins sana fortune forbes').split(' '));
const KNOWN = new Map(); // label -> the best-known domain that has it
const KNOWN_TIERS = ['wire', 'established', 'specialist', 'local', 'statemedia', 'govfunded', 'advocacy'];
for (const [domain, v] of [...D].sort((a, b) => KNOWN_TIERS.indexOf(a[1].tier) - KNOWN_TIERS.indexOf(b[1].tier))) {
  if (!KNOWN_TIERS.includes(v.tier) || /\.(?:gov|mil|gob)(?:\.|$)/.test(domain)) continue;
  for (const label of [plainLabel(domain), domain.split('.').length === 2 ? domain.replace(/[.-]/g, '') : '']) if (label.length >= 4 && !ORDINARY.has(label) && !KNOWN.has(label)) KNOWN.set(label, domain);
}
for (const [label, domain] of [['bbcnews', 'bbc.com'], ['ofac', 'ofac.treasury.gov'], ['usembassy', 'usembassy.gov'], ['ustreasury', 'treasury.gov'], ['ofactreasury', 'ofac.treasury.gov'], ['statedepartment', 'state.gov'], ['whitehouse', 'whitehouse.gov']]) KNOWN.set(label, domain);
const oneEdit = (a, b) => {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  let i = 0; while (i < a.length && a[i] === b[i]) i += 1;
  return a.length === b.length ? a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2)) : a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
};
/** The known site an unlisted address resembles, or null. A resemblance is a reason to look, not proof of fraud. */
export function imitates(domain) {
  const d = String(domain || '').toLowerCase().replace(/^www\./, ''); if (!d.includes('.')) return null;
  let probe = d; while (probe.includes('.')) { if (D.has(probe)) return null; probe = probe.slice(probe.indexOf('.') + 1); }
  if (/\.(?:gov|mil)$/.test(d)) return null; // only the US government can register these
  const label = plainLabel(d); if (label.length < 4) return null;
  // Other countries' government addresses share words such as "treasury" honestly. Only US-specific names are suspect there.
  if (/(?:^|\.)(?:gov|gob|gouv|go|mil)\.[a-z]{2}$/.test(d)) return /ofac/.test(label) ? 'ofac.treasury.gov' : /usembassy/.test(label) ? 'usembassy.gov' : null;
  const same = KNOWN.get(label) || KNOWN.get(label.replace(/(?:news|online|tv|live|today|official)$/, '')) || KNOWN.get(d.replace(/[.-]/g, '').replace(/(?:com|net|org|co|info|news)+$/, ''));
  if (same) return same;
  // "ciber cuba.news": the known name split across the label and the ending.
  const joined = d.replace(/[.-]/g, ''); if (KNOWN.has(joined)) return KNOWN.get(joined);
  if (label.length >= 7) for (const [k, v] of KNOWN) if (k.length >= 7 && oneEdit(label, k)) return v;
  return null;
}
export function outletFor(domain, hint = {}) {
  const d = String(domain || '').toLowerCase();
  let hit = null; let probe = d;
  while (probe && !hit) { hit = D.get(probe) || null; probe = probe.includes('.') ? probe.slice(probe.indexOf('.') + 1) : ''; }
  if (hit) return { domain: d, name: hit.name, tier: hint.tier && hit.tier === 'unrated' ? hint.tier : hit.tier, owner: hit.owner, country: hit.country || null, note: hit.note || null, core: Boolean(hit.core) };
  const like = imitates(d);
  if (like) return { domain: d, name: d, tier: 'unrated', owner: d, country: null, core: false, imitates: like, note: `The name resembles ${like}. It is a different site: check who runs it before relying on it.` };
  const official = (owner, country) => ({ domain: d, name: hint.name || d, tier: 'official', owner, country, note: null });
  if (/(^|\.)(?:uscourts|supremecourt)\.gov$/.test(d)) return official('us-courts', 'US');
  if (/(^|\.)(gov|mil)$/.test(d)) return official('us-gov', 'US');
  const foreign = d.match(/(?:^|\.)(?:gov|gob|gouv|go|mil)\.([a-z]{2})$/);
  if (foreign) {
    const code = foreign[1].toUpperCase(); let land = code; try { land = COUNTRY_NAMES?.of(code === 'UK' ? 'GB' : code) || code; } catch { /* not a country code */ }
    return { ...official(foreign[1] === 'cu' ? 'cu-state' : `${foreign[1]}-gov`, code), note: `A government address of ${land}, not of the United States.` };
  }
  if (/\.cu$/.test(d)) return { domain: d, name: hint.name || d, tier: 'statemedia', owner: 'cu-state', country: 'CU', note: 'Not in this dashboard’s list. Cuban .cu news sites are normally state-run, so it is treated as state media.', core: false };
  if (/\.gub\.uy$/.test(d)) return official('uy-gov', 'UY');
  return { domain: d, name: hint.name || d || 'Unknown source', tier: hint.tier && TIERS[hint.tier] ? hint.tier : hint.kind === 'social' ? 'social' : hint.kind === 'official' ? 'official' : 'unrated', owner: d || hint.name || 'unknown', country: null, note: null };
}
