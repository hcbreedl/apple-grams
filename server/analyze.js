// Corroboration analysis. Everything here is a transparent rule applied to headlines and summaries.
// It estimates how well a story is SUPPORTED. It never says a story is true.
import { fold } from './util.js';
import { SPANISH_WORDS } from './languages.js';
import { countriesIn } from './places.js';
import { creditIn, ownerInfo, outletFor, TIERS } from './outlets.js';

const STOP = new Set(`a an the and or but of to in on at for from by with as is are was were be been it its this that these those after before over under into about amid says say said will would could may can has have had not no new more than up out he she they his her their we you i who what when where why how us u.s u.s.
el la los las un una unos unas y o de del al en por para con sin su sus se que es son fue ser ha han como mas tras ante sobre entre lo le les este esta estos estas ya no si dice dijo segun hoy contra deja tras denuncia does did do find found says how everything know`.split(/\s+/));

// A small two-way glossary so Spanish and English reports of the same event land together.
const GLOSS = Object.entries({
  apagon: 'blackout', apagones: 'blackout', blackouts: 'blackout', outage: 'blackout', outages: 'blackout', apagado: 'blackout', colapso: 'collapse', colapsa: 'collapse', collapses: 'collapse', collapsed: 'collapse', desconexion: 'collapse', electrico: 'electric', electrica: 'electric', electrical: 'electric', electricity: 'electric', electricidad: 'electric', grid: 'grid', red: 'grid', sen: 'grid', energia: 'power',
  petroleo: 'oil', petrolero: 'tanker', petroleros: 'tanker', tankers: 'tanker', buque: 'ship', barco: 'ship', barcos: 'ship', buques: 'ship', vessel: 'ship', vessels: 'ship', ships: 'ship', combustible: 'fuel', combustibles: 'fuel',
  sanciones: 'sanction', sancion: 'sanction', sanctions: 'sanction', sanctioned: 'sanction', sanciona: 'sanction', bloqueo: 'blockade', embargo: 'embargo', aranceles: 'tariff', arancel: 'tariff', tariffs: 'tariff',
  terremoto: 'earthquake', sismo: 'earthquake', temblor: 'earthquake', quake: 'earthquake', earthquakes: 'earthquake', huracan: 'hurricane', tormenta: 'storm', inundaciones: 'flood', floods: 'flood', flooding: 'flood', incendio: 'fire', explosion: 'explosion', explosiones: 'explosion', blast: 'explosion',
  muertos: 'dead', muertes: 'dead', fallecidos: 'dead', deaths: 'dead', killed: 'dead', kills: 'dead', kill: 'dead', deadly: 'dead', heridos: 'injured', wounded: 'injured', injures: 'injured', detenidos: 'arrested', arrests: 'arrested', detained: 'arrested', detencion: 'arrested',
  protestas: 'protest', protesta: 'protest', protests: 'protest', protesters: 'protest', manifestacion: 'protest', gobierno: 'government', guerra: 'war', ataque: 'strike', ataques: 'strike', attack: 'strike', attacks: 'strike', attacked: 'strike', strikes: 'strike', struck: 'strike', hits: 'strike', bombardeo: 'strike', astillero: 'shipyard', astilleros: 'shipyard', herido: 'injured', herida: 'injured', dron: 'dron', diplomaticos: 'diplomat', diplomatico: 'diplomat', diplomats: 'diplomat', pentagono: 'pentagon', guardacostas: 'coastguard', migrantes: 'migrant', migrants: 'migrant', deportados: 'deport', deportation: 'deport', deported: 'deport', deportations: 'deport',
  eeuu: 'usa', american: 'usa', americans: 'usa', estadounidense: 'usa', habana: 'havana', cubano: 'cuba', cubana: 'cuba', cubanos: 'cuba', cuban: 'cuba', cubans: 'cuba', venezolano: 'venezuela', venezuelan: 'venezuela', mexicano: 'mexico', mexican: 'mexico', ruso: 'russia', rusia: 'russia', russian: 'russia',
  bombardean: 'strike', bombardearon: 'strike', bombardea: 'strike', bombed: 'strike', bombing: 'strike', bombs: 'strike', bombings: 'strike', airstrike: 'strike', airstrikes: 'strike', ataca: 'strike', atacan: 'strike', ataco: 'strike', atacar: 'strike', atacaron: 'strike', golpea: 'strike', hit: 'strike',
  militares: 'military', militar: 'military', instalacion: 'facility', instalaciones: 'facility', facilities: 'facility', destruye: 'destroy', destruyo: 'destroy', destruido: 'destroy', destroys: 'destroy', destroyed: 'destroy', destroying: 'destroy', anuncia: 'announce', anuncio: 'announce', announces: 'announce', announced: 'announce', confirma: 'confirm', confirmo: 'confirm', confirms: 'confirm', confirmed: 'confirm', seguridad: 'security', ciudadanos: 'citizen', citizens: 'citizen', alcanzar: 'reach', alcanzarian: 'reach', llegar: 'reach', concluye: 'conclude', concluyo: 'conclude', concludes: 'conclude', concluded: 'conclude', continental: 'mainland', abandonar: 'leave', salir: 'leave', leaving: 'leave', fabricados: 'made', camara: 'house', embajadas: 'embassy', refineria: 'refinery', escuela: 'school', iglesia: 'church', mezquita: 'mosque', puente: 'bridge', universidad: 'university', carcel: 'prison', mercado: 'market', estadio: 'stadium', mina: 'mine', teatro: 'theatre', theater: 'theatre', puerto: 'port',
  conversaciones: 'talks', negociaciones: 'talks', negotiations: 'talks', talks: 'talks', dialogo: 'talks', embajada: 'embassy', acuerdo: 'agreement', deal: 'agreement', presidente: 'president', ministro: 'minister', canciller: 'minister', juez: 'judge', tribunal: 'court', acusacion: 'indictment', indicted: 'indictment', acusado: 'indictment', imputado: 'indictment', imputados: 'indictment', arrestado: 'arrested', arrestan: 'arrested', internet: 'internet', nacional: 'national', total: 'national', nationwide: 'national', countrywide: 'national',
}).reduce((m, [k, v]) => m.set(k, v), new Map());
for (const [es, en] of SPANISH_WORDS) if (!GLOSS.has(es)) GLOSS.set(es, GLOSS.get(en) || en);

const trimE = (s) => (s.length > 4 ? s.replace(/e$/, '') : s);
function stem(w) {
  if (GLOSS.has(w)) return trimE(GLOSS.get(w));
  if (/^\d/.test(w)) return w;
  const s = w.length < 5 ? w : w.replace(/(ing|ed|es|s)$/, (m) => (w.length - m.length >= 4 ? '' : m));
  return trimE(GLOSS.get(s) || s);
}
// Every translation must end in the form the English word itself is reduced to, or "heridos" never meets "injured".
for (const [k, v] of [...GLOSS]) GLOSS.set(k, stem(v));
/** The words used for matching only. What the reader sees is always the full title. */
export function headline(title, outlet) {
  return title.replace(/^(?:(?:update|corrected|refile|breaking|watch|live|exclusive|just in|urgente|última hora|ultima hora|video|en vivo|analysis|opinion)(?:\s*\d+)?\s*[-:|–]\s*)+/i, '')
    .replace(/\s+[-|–—]\s+([^-|–—]{2,60})$/, (m, tail) => (isOutletName(tail, outlet) ? '' : m)).trim();
}
/** Only the outlet's own name may be cut from the end: "… – Cuban minister" and "… - false" change the meaning. */
function isOutletName(tail, outlet) {
  const t = fold(tail).replace(/[^a-z0-9]/g, ''); if (!t || !outlet) return false;
  const name = fold(outlet.name || '').replace(/[^a-z0-9]/g, ''); const host = String(outlet.domain || '').replace(/^www\./, '').split('.').slice(0, -1).join('').replace(/[^a-z0-9]/g, '');
  return t === name || (name.length > 3 && (t.includes(name) || name.includes(t))) || (host.length > 3 && (t.includes(host) || host.includes(t)));
}
export const shownTitle = (item) => { const t = item.title.replace(/\s+[-|–—]\s+([^-|–—]{2,60})$/, (m, tail) => (isOutletName(tail, item.outlet) ? '' : m)).trim(); return t || item.title; };
// "Power grid failure" and "blackout" are one event in two words. Used to match a question, not to group reports.
const GRID = /\b(?:(?:power|electric(?:al|ity)?)[\s-]+(?:grid|outages?|cuts?|failures?|system)|grid)\b|\bred el[eé]ctrica\b|\bsistema (?:el[eé]ctrico|electroenerg[eé]tico)\b/gi;
// "US" in capitals is the country; "us" is a pronoun.
const sameCountry = (s) => String(s ?? '').replace(/\bL\.?A\.?(?= (?:earthquake|quake|wild ?fires?|fires?|protests?|riots?|police|mayor|County)\b)/g, 'Los Angeles').replace(/\bU\.\s?S\.(?:\s?A\.?)?|\bUSA?\b|\bEE\.?\s?UU\b\.?|\bEEUU\b/g, ' usa ').replace(/\bunited states(?: of america)?\b|\bestados unidos\b/gi, ' usa ');
export function tokens(text) {
  return [...new Set(fold(sameCountry(text)).replace(/['’]s\b/g, '').replace(/(\d)[,](?=\d{3}\b)/g, '$1').replace(/[^a-z0-9.\s-]/g, ' ').split(/[\s-]+/)
    .map((w) => w.replace(/^\.+|\.+$/g, '')).filter((w) => w.length > 1 && !STOP.has(w)).map(stem))];
}
const overlap = (a, b) => { let n = 0; for (const x of a) if (b.has(x)) n += 1; return n; };
const jaccard = (a, b) => { const n = overlap(a, b); return n / (a.size + b.size - n || 1); };

/** The words of a text plus the countries they point to, so a report from Havana answers a question about Cuba. */
export function wordsOf(text) {
  const t = String(text ?? ''); const out = new Set([...tokens(t), ...tokens(t.replace(GRID, ' blackout '))]);
  for (const c of countriesIn(t)) for (const w of tokens(c.name)) out.add(w);
  if (/\b(?:Pentagon|Pent[aá]gono|White House|Casa Blanca|State Department|Departamento de Estado|CIA|FBI|OFAC|Southcom|Comando Sur|U\.?S\.? Treasury)\b/.test(t)) out.add('usa');
  return out;
}

// ---------- origin ----------
/** The organisation another outlet's text gives as its source, if it names one. */
export const creditOf = (item) => creditIn(item.title, item.summary, item.outlet);

// ---------- numbers and denials ----------
const WORDNUM = { no: 0, nadie: 0, sin: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, dozen: 12, un: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12 };
// Not a count when it follows a month, a flight number, a hyphen or "no".
const NOT_COUNT = '(?<!\\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec|january|february|march|april|june|july|august|september|october|november|december|flight|vuelo|no|not|room|route|highway|article)\\.?\\s)(?<![-–/$€#.,\\d])';
const N = `${NOT_COUNT}(\\d{1,3}(?:[,.]\\d{3})+|\\d+(?:\\.\\d+)?|${Object.keys(WORDNUM).filter((w) => WORDNUM[w]).join('|')})`;
const METRICS = [
  ['Deaths', [new RegExp(`\\b${N}\\s+(?:people\\s+|personas\\s+|civilians\\s+|soldiers\\s+|others\\s+|migrants\\s+|children\\s+|miners\\s+)?(?:are\\s+|were\\s+|have\\s+been\\s+)?(?:killed|dead|deaths?|died|die|muert[oa]s?|muertes?|fallecid[oa]s?|fatalities|v[íi]ctimas mortales)\\b`, 'gi'), new RegExp(`\\b(?:kills?|killed|killing|death toll (?:rises to|climbs to|reaches|at|of|hits))\\s+(?:at least\\s+|more than\\s+|over\\s+|nearly\\s+|about\\s+)?${N}\\b(?!\\s*-?\\s*(?:%|percent|years?|hours?|days?|months?|weeks?|miles?|km|injur|wound|hurt))`, 'gi'), new RegExp(`\\b(?:death )?toll\\s+(?:is\\s+|was\\s+)?(?:lowered|cut|revised|reduced|raised|down|up)\\s+(?:down\\s+|up\\s+)?to\\s+${N}\\b`, 'gi'), /\b(no) one (?:was |is |has been )?(?:killed|died)\b/gi, /\b(no) (?:deaths|fatalities)\b/gi, /\b(nadie|sin) (?:muri[óo]|muertos|v[íi]ctimas mortales)\b/gi, new RegExp(`\\b(?:mueren|muere|matan|mata)\\s+(?:al menos\\s+|m[áa]s de\\s+)?${N}\\b`, 'gi')]],
  ['Injured', [new RegExp(`\\b${N}\\s+(?:people\\s+|persons?\\s+|personas?\\s+|civilians?\\s+|civiles\\s+|civil\\s+|soldiers?\\s+|militares\\s+|others\\s+)?(?:is\\s+|are\\s+|was\\s+|were\\s+|result[óo]\\s+|resultaron\\s+|has\\s+been\\s+|have\\s+been\\s+)?(?:injured|wounded|hurt|herid[oa]s?|lesionad[oa]s?)\\b`, 'gi'), new RegExp(`\\b(?:injures?|wounds?)\\s+(?:at least\\s+|more than\\s+)?${N}\\b`, 'gi')]],
  ['Missing', [new RegExp(`\\b${N}\\s+(?:people\\s+|persons?\\s+|personas?\\s+|civilians?\\s+|civiles\\s+|civil\\s+|soldiers?\\s+|militares\\s+|others\\s+)?(?:is\\s+|are\\s+|was\\s+|were\\s+|result[óo]\\s+|resultaron\\s+|has\\s+been\\s+|have\\s+been\\s+)?(?:missing|desaparecidos)\\b`, 'gi')]],
  ['Arrested', [new RegExp(`\\b${N}\\s+(?:people\\s+|persons?\\s+|personas?\\s+|civilians?\\s+|civiles\\s+|civil\\s+|soldiers?\\s+|militares\\s+|protesters\\s+)?(?:is\\s+|are\\s+|was\\s+|were\\s+|result[óo]\\s+|resultaron\\s+|has\\s+been\\s+|have\\s+been\\s+)?(?:arrested|detained|detenidos|arrestados)\\b`, 'gi')]],
  ['Magnitude', [/\b(?:magnitude|magnitud|mag\.?|M)[-\s]?(?:de\s)?(\d[.,]\d)\b/gi, /\b(\d[.,]\d)[-\s](?:magnitude|grados)\b/gi]],
];
export function numbersIn(text) {
  const out = [];
  for (const [metric, res] of METRICS) {
    for (const re of res) for (const m of text.matchAll(re)) {
      const raw = m[1].toLowerCase();
      const value = WORDNUM[raw] ?? (metric === 'Magnitude' ? Number(raw.replace(',', '.')) : Number(raw.replace(/[,.](?=\d{3})/g, '')));
      if (Number.isFinite(value) && !(metric !== 'Magnitude' && value >= 1900 && value <= 2100 && /^\d{4}$/.test(raw))) out.push({ metric, value, phrase: m[0].trim() });
    }
  }
  const seen = new Set();
  return out.filter((o) => { const k = o.metric + o.value; if (seen.has(k)) return false; seen.add(k); return true; });
}
const CORRECTED = /^\s*(?:corrected|correction|corregido|correcci[óo]n)\b|\b(?:toll|figure|number|balance|cifra)\b.{0,30}\b(?:lowered|revised|corrected|reduced|rebaja|corrige)|\bcorrects?\b.{0,40}\b(?:story|report|toll|figure|number)\b/i;
const ORDER = ['wire', 'official', 'established', 'specialist', 'local', 'govfunded', 'statemedia', 'advocacy', 'unrated', 'reference', 'aggregator', 'social', 'nonnews', 'satire'];
const rank = (m) => ORDER.indexOf(m.item.outlet.tier);
// Words that deny something. A bare "not" is not enough: "Cuba has not held a parade in a decade" and "US did not warn
// civilians before the strike" deny nothing. Nor does refusing to deny: "Trump declines to rule out" is the opposite.
const UNLESS = String.raw`(?<!\b(?:not|never|yet to|declines? to|declined to|declining to|refuses? to|refused to|refusing to|stops? short of|without) )(?<!n['’]t )(?<!\bno (?:ha |se |lo )?)`;
const HAPPEN = String.raw`(?:happen(?:ed)?|occur(?:red)?|take place|taken place|took place|strike|struck|attack(?:ed)?|bomb(?:ed)?|shoot down|shot down|seiz(?:e|ed)|kill(?:ed)?|deploy(?:ed)?)`;
const DIDNT = String.raw`(?:did not|didn['’]t|does not|has not|hasn['’]t|have not|haven['’]t|had not|never)`;
const DENIAL = new RegExp([
  String.raw`\b${UNLESS}(?:den(?:y|ies|ied|ying)(?!\s+(?:\w+\s+)?(?:visas?|entry|access|requests?|bail|asylum|permission|permits?|parole|petitions?|appeals?|motions?|bids?|citizenship|landing|service|aid|care)\b)|(?:rules?|ruled|ruling) out|niegan?\b|neg[óo](?![\p{L}])|descartan?\b)`,
  String.raw`\b(?:refut(?:es?|ed)|debunk(?:s|ed)?|false claims?|falsely (?:claim|said|says|stat|report|shar|identif|suggest)\w*|misleading|hoax|no hubo|desmienten?|desminti[óo]|bulo|noticia falsa|(?:es|son|era|fue) fals[oa]s?|enga[ñn]os[oa])`,
  String.raw`\b(?:is|are|was|were) (?:a |an |completely |totally |entirely )?(?:fake|false|hoax|fabricated)\b`,
  String.raw`\bfake (?:news|video|photo|image|footage|clip|report|claim|story|post|account)s?\b`,
  String.raw`(?<!\b(?:leaves?|leaving|left) )\bno evidence\b`,
  String.raw`\b${DIDNT} (?:ever )?${HAPPEN}\b`,
  String.raw`\b(?:says?|said|insists?|insisted|maintains?) (?:that )?(?:it|he|she|they) ${DIDNT}\b`,
  String.raw`\bnever existed\b`,
  String.raw`^\s*(?:false|fals[oa])\b`,
].join('|'), 'iu');
// "US did not strike" and "US strikes" share almost every word and say opposite things.
const NEGATED = /\b(?:not|never|cannot|no hubo|no ha|no hay|no fue|nunca|jam[áa]s|without|denies|denied|deny|niega|neg[óo]|desmiente|false|falso|rules out|descarta)\b|n['’]t\b/i;
const HEDGE = /\b(reportedly|alleged(?:ly)?|unconfirmed|claims? (?:that|to)|purported(?:ly)?|rumou?rs?|presunt[oa]s?|supuest[oa]s?|sin confirmar|al parecer|sources say|according to sources)\b/i;

// "…: report" and "reportedly" pass on somebody else's report. Without a named source they confirm nothing of their own.
const RELAY = /(?:[:|–—]|\s-)\s*(?:(?:\w+\s+)?media\s+)?reports?\s*$|^\s*reports?\s*[:|–—]|\breportedly\b|\b(?:reported|said) to (?:be|have)\b|\breports? (?:say|says|claim|claims|suggest|suggests)\b|\b(?:media|local reports)\s+(?:say|says|report|reports|claim|claims)\b|\bseg[uú]n (?:reportes|informes|medios|versiones)\b|\breportan medios\b/i;
// A question about something that happened to someone. For these, "tried to kill" or "is he dead?" must not answer "killed".
const CLAIM = /\b(?:killed|kills|dead|died|dies|death|assassinat(?:ed|ion)|executed|arrested|detained|captured|resigned|resigns|ousted|overthrown|fled|sunk|destroyed|shot down|seized|muert[oa]s?|muri[óo]|asesinad[oa]|detenid[oa]s?|arrestad[oa]s?)\b/i;
const UNASSERTED = /\?[.\s"'’”]*$|\b(?:whether|rumou?rs?|unconfirmed|unclear|chance|odds|possibility|likelihood)\b|^\s*if\b|\b(?:tr(?:y|ies|ied|ying)|attempt(?:s|ed|ing)?|bid|plot(?:s|ted)?|plans?|planned|seek(?:s|ing)?|sought|threaten(?:s|ed)?|vow(?:s|ed)?|aim(?:s|ed)?|want(?:s|ed)?|fail(?:s|ed)?)\s+to\b|\b(?:assassination|murder) (?:attempt|plot|bid)\b|\b(?:may|might|could) (?:have )?(?:be|been|die|died)\b|\b(?:intent[óo]|trat[óo] de)\b/i;
const ATTEMPT = /\b(?:attempt\w*|tr(?:y|ies|ied|ying) to|plot\w*|plans?|planned|bid)\b/i;

// A debunk of a clip or claim is a different story from the event it borrows.
const DEBUNK = /\b(fact[- ]?check|does(?:n['’]t| not) show|misrepresent\w*|miscaption\w*|out of context|old (?:video|clip|footage|photo|image)|fake (?:footage|video|photo|image|clip)|AI[- ](?:video|generated|image)|deepfake|no muestra|sacad[oa]s? de contexto|(?:es|son) falsos? que|video (?:falso|antiguo|viejo))|\b(?:video|v[íi]deo|footage|clip|photo|image|imagen|imágenes|foto)s?\b.{0,80}\b(?:(?:is|are|was|were) (?:actually )?from [\p{L} ]+,? (?:in \d{4}|not )|(?:es|son|era|eran) de [\p{L} ]+,? (?:y )?no de )/iu;
const OPINION = /^\s*(?:opini[óo]n|op-ed|editorial|column|columna|commentary|letters?|guest (?:column|essay|commentary)|podcast)\s*[-:|–]|\/(?:opinion|opiniones|editorials?|op-?eds?|columnists?|columnas?)\//i;
// Same place, same verb, different building: two events. "Base", "port" and "facility" are left out because reports use them loosely.
const TARGETS = ['shipyard', 'airport', 'hotel', 'hospital', 'school', 'refinery', 'embassy', 'church', 'mosque', 'bridge', 'university', 'prison', 'market', 'stadium', 'dam', 'mine', 'theatre', 'kindergarten'].map((w) => stem(w));
const ACTIONS = [['seizes', /\b(?:seiz\w+|intercept\w*|incaut\w+|confisc\w+|boards?|boarded)\b/i], ['arrives', /\b(?:arriv\w+|docks?|docked|unload\w*|llega\w*|lleg[óo]|atrac\w+|descarg\w+)\b/i]];
const AGAIN = /\b(?:new|fresh|second|third|another|latest|renew\w*|extend\w*|again|nuev[oa]s?|otr[oa]|segund[oa]|tercer[oa]?|renov\w+|renueva|prorrog\w+|dos)\b/i;
const MONTHS = 'jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|ene|abr|ago|dic'; const DAY = [new RegExp(`\\b(?:${MONTHS})[a-z]*\\.? (\\d{1,2})\\b(?!:)`, 'i'), new RegExp(`\\b(\\d{1,2}) (?:de )?(?:${MONTHS})[a-z]*\\b`, 'i')];
const dayIn = (t) => { for (const re of DAY) { const m = t.match(re); if (m) return Number(m[1]); } return null; };
const LATER = /\b(?:anniversary|aniversario|(?:a|one|two|three|four|five|six|seven|eight|nine|ten|\d+) years? (?:after|since|on|later)|a[ñn]os? (?:despu[ée]s|de(?:l| la| aquel)?\b)|hace \w+ a[ñn]os?|a \w+ a[ñn]os? de)\b/i;

const CHECKERS = /(^|[/.])(snopes\.com|politifact\.com|factcheck\.org|fullfact\.org|factcheck\.afp\.com|maldita\.es|newtral\.es|chequeado\.com|leadstories\.com|newsguardrealitycheck\.com|factcrescendo\.com|cazadoresdefakenews\.info|cotejo\.info|logically\.ai|africacheck\.org|boomlive\.in|reuters\.com\/fact-check|apnews\.com\/(ap-)?fact-check)/i;

const ANON = /\b((?:u\.?s\.?|american|cuban|senior|unnamed|anonymous|current|former|two|three|four|several|multiple|intelligence|defen[cs]e|administration)\s+(?:\w+\s+)?(?:officials?|sources?)\s+(?:say|said|tell|told|familiar)|(?:officials|sources|people)\s+familiar\s+with|sources\s+(?:say|tell|told)|according to (?:\w+\s+)?(?:officials|sources|people familiar)|fuentes (?:an[oó]nimas|cercanas)|funcionarios an[oó]nimos)\b/i;

// ---------- relevance ----------
export function relevance(item, qTokens) {
  if (!qTokens.length) return 1;
  const t = wordsOf(`${item.title} ${item.summary}`);
  return qTokens.filter((w) => t.has(w)).length / qTokens.length;
}

const MERGE = 0.42;
const RELATED = 0.24;
const ASKED = 0.15;
const isNewsroom = (o) => ['wire', 'established', 'specialist', 'local'].includes(o.tier);
const NEWSY = new Set(['article', 'social', 'official', 'factcheck']);

// Words of a question that describe the search, not the event. They do not decide whether a report is on topic.
const SEARCH_WORDS = new Set(tokens('fact check video photo image fake news latest report casualties status update'));
// Nor do the words that only make it a question, in either language.
const ASKING = new Set(tokens('right now currently today tonight there any still really true actually happening going down near or hay ahora hoy todavia verdad cierto esta estan'));
// The clauses of a report. "Protesters arrested as the president speaks" does not say the president was arrested.
const clausesOf = (title, summary) => `${title}. ${summary}`.split(/(?<=[.!?])\s+|[;:|]|\s[-–—]\s|,?\s+(?:as|while|mientras)\s+/i).filter((c) => c.trim());
const COUNTRY_WORD = (w) => countriesIn(w).length > 0 || ['usa', 'cuba', 'havana'].includes(w);
/** Does one statement in this report carry all the words of the question (four in five of a long one)? Countries may be anywhere. */
function carriesIt(item, qTokens) {
  if (qTokens.length < 2) return [true];
  const everywhere = wordsOf(`${item.title} ${item.summary}`); const core = qTokens.filter((w) => !COUNTRY_WORD(w));
  if (qTokens.some((w) => COUNTRY_WORD(w) && !everywhere.has(w))) return [];
  const need = core.length <= 4 ? core.length : Math.ceil(core.length * 0.8);
  return !core.length ? [true] : clausesOf(item.title, item.summary).filter((c) => { const t = wordsOf(c); return core.filter((w) => t.has(w)).length >= need; });
}
export function analyze(allItems, queryText = '') {
  const typed = tokens(String(queryText).replace(GRID, ' blackout ')); const meant = typed.filter((w) => !ASKING.has(w)); const every = meant.length ? meant : typed;
  const core = every.filter((w) => !SEARCH_WORDS.has(w)); const qTokens = core.length >= 2 ? core : every;
  const claim = CLAIM.test(queryText) && !ATTEMPT.test(queryText);
  const news = allItems.filter((i) => NEWSY.has(i.kind)).map((item) => {
    const carried = carriesIt(item, qTokens); const whole = carried.some((c) => !claim || c === true || !UNASSERTED.test(c));
    const text = headline(item.title, item.outlet); const set = new Set(tokens(text)); const acts = ACTIONS.filter(([, re]) => re.test(item.title)).map(([k]) => k);
    return { item, set, neg: NEGATED.test(item.title), denies: DENIAL.test(item.title), later: LATER.test(item.title), again: AGAIN.test(item.title), day: dayIn(item.title), target: new Set([...set].filter((w) => TARGETS.includes(w))), act: acts.length === 1 ? acts[0] : null, opinion: OPINION.test(item.title) || OPINION.test(item.url || ''), corrected: CORRECTED.test(item.title), rel: relevance(item, qTokens), whole, unasserted: !whole && carried.length > 0, relay: RELAY.test(text), credit: creditOf(item), numbers: numbersIn(`${item.title}. ${item.summary}`), denial: DENIAL.test(`${item.title} ${item.summary}`), hedge: HEDGE.test(`${item.title} ${item.summary}`), anon: ANON.test(`${item.title} ${item.summary}`), debunk: item.kind === 'factcheck' || DEBUNK.test(item.title) || CHECKERS.test(item.url || '') || CHECKERS.test(item.outlet.domain || ''), t: item.time ? Date.parse(item.time) : null };
  });

  // Same URL reported by two sources (for example GDELT and Google News) is one article.
  const byUrl = new Map(); const unique = [];
  for (const n of news) {
    const key = n.item.url ? n.item.url.replace(/^https?:\/\/(www\.)?/, '').replace(/[?#].*$/, (m) => (/[?&](id|p|v|article|story)=/i.test(m) ? m : '')).replace(/\/$/, '') : n.item.id;
    const sameHead = `${n.item.outlet.owner}|${n.neg}|${[...n.set].sort().join(' ')}`;
    const prior = byUrl.get(key) || (n.item.kind === 'article' && n.set.size >= 4 ? byUrl.get(sameHead) : null);
    if (prior) {
      prior.also.push(n.item.source.name);
      if (n.item.time && n.item.timeKind === 'published' && prior.item.timeKind !== 'published') { prior.item = { ...n.item }; prior.t = n.t; }
      continue;
    }
    n.also = []; byUrl.set(key, n); if (n.item.kind === 'article') byUrl.set(sameHead, n); unique.push(n);
  }

  // Words that appear in most results say nothing about which story it is.
  const df = new Map(); for (const n of unique) for (const w of n.set) df.set(w, (df.get(w) || 0) + 1);
  const total = unique.length || 1;
  const idf = (w) => Math.log(1 + total / (df.get(w) || 1));
  for (const n of unique) { n.norm = Math.sqrt([...n.set].reduce((s, w) => s + idf(w), 0)) || 1; n.full = qTokens.length >= 3 && qTokens.every((w) => n.set.has(w)); }
  const magnitude = (n) => n.numbers.find((x) => x.metric === 'Magnitude')?.value;
  const looks = (a, b) => { let s = 0; for (const w of a.set) if (b.set.has(w)) s += idf(w); return s / (a.norm * b.norm); };
  const similarity = (a, b) => {
    if (a.debunk !== b.debunk || a.later !== b.later) return 0;
    const ma = magnitude(a), mb = magnitude(b); if (ma && mb && Math.abs(ma - mb) > 0.6) return 0;
    const gap = a.t == null || b.t == null ? 0 : Math.abs(a.t - b.t) / 3600e3;
    // Repeated notices use the same words. A different date in the title, or "new" a day later, means another one.
    const apart = (a.day && b.day && a.day !== b.day) || (gap > 15 && a.again !== b.again) || (a.target.size && b.target.size && ![...a.target].some((w) => b.target.has(w))) || (a.act && b.act && a.act !== b.act);
    // Words shared with the question are common in its own results, so rarity alone undervalues them. Three or more shared words of the question say both reports are about what was asked.
    const asked = qTokens.filter((w) => a.set.has(w) && b.set.has(w)).length;
    return (looks(a, b) + (asked >= 3 ? ASKED * Math.max(0, 1 - gap / 48) : 0)) * (apart ? 0.5 : 1);
  };

  const ordered = [...unique].sort((a, b) => (a.t ?? Infinity) - (b.t ?? Infinity));
  const clusters = [];
  for (const n of ordered) {
    let best = null; let bestScore = 0;
    for (const c of clusters) {
      const near = c.members.filter((m) => m.t == null || n.t == null || Math.abs(m.t - n.t) < 72 * 3600e3);
      if (!near.length) continue;
      const sims = near.map((m) => similarity(m, n)).sort((a, b) => b - a);
      const score = (sims[0] + sims[Math.min(sims.length - 1, Math.floor(sims.length / 2))]) / 2;
      const shared = Math.max(...near.map((m) => overlap(m.set, n.set)));
      if (score > bestScore && shared >= 3) { best = c; bestScore = score; }
    }
    if (best && bestScore >= MERGE) best.members.push(n); else clusters.push({ members: [n] });
  }

  // Headlines alone cannot always show that two reports describe one event. Groups stay strict, and looser
  // matches are offered as "possibly the same event" for the reader to judge, never counted as confirmation.
  const made = clusters.map((c) => ({ c, s: summarise(c.members) }));
  const near = (a, b) => a.t == null || b.t == null || Math.abs(a.t - b.t) < 72 * 3600e3;
  for (const x of made) {
    const linked = []; const checks = []; let close = false;
    for (const y of made) {
      if (x === y) continue;
      const xd = x.c.members.some((m) => m.debunk), yd = y.c.members.some((m) => m.debunk);
      const pairs = x.c.members.flatMap((m) => y.c.members.map((n) => [m, n])).filter(([m, n]) => near(m, n));
      if (yd && !xd) { if (pairs.some(([m, n]) => overlap(m.set, n.set) >= 2)) checks.push(y); close ||= pairs.some(([m, n]) => overlap(m.set, n.set) >= 3 && looks(m, n) >= RELATED); continue; }
      if (xd !== yd) continue;
      if (pairs.some(([m, n]) => (m.full && n.full) || (overlap(m.set, n.set) >= 2 && similarity(m, n) >= RELATED))) linked.push(y);
    }
    const mine = new Set(x.s.origins.filter(isNewsroom).map((o) => o.owner));
    const others = new Map(linked.flatMap((y) => y.s.origins.filter(isNewsroom)).filter((o) => !mine.has(o.owner)).map((o) => [o.owner, o.name]));
    x.s.related = { stories: linked.map((y) => y.s.id), newsrooms: [...others.values()] };
    x.s.debunks = checks.map((y) => y.s.id); x.s.checked = close;
    if (others.size && ['single', 'partial', 'official', 'oneside', 'social', 'unrated', 'disputed', 'denial'].includes(x.s.status)) x.s.reasons.push(`${others.size} other newsroom${others.size === 1 ? ' has' : 's have'} similar headlines that may describe the same event: ${[...others.values()].slice(0, 5).join(', ')}${others.size > 5 ? '…' : ''}. Open them to check.`);
    // One outlet's wording is not one outlet's story when others carry close matches. The label says so without counting them.
    if (x.s.status === 'single' && others.size >= 2) { x.s.label = 'Similar reports elsewhere'; x.s.reasons = x.s.reasons.filter((r) => !r.startsWith('Treat as unconfirmed')); }
    if (checks.length) x.s.reasons.push(`${checks.length === 1 ? 'A fact-check covers' : `${checks.length} fact-checks cover`} false or mislabelled material on this subject. Read ${checks.length === 1 ? 'it' : 'them'} before trusting images or video.`);
  }
  const stories = made.map((x) => x.s).sort((a, b) => a.offTopic - b.offTopic || b.rank - a.rank);
  // Words of the question that no report contains. "Raúl Castro convicted" finds plenty about him and nothing about a conviction.
  const said = new Set(news.filter((n) => n.rel >= 0.5).flatMap((n) => [...wordsOf(`${n.item.title} ${n.item.summary}`)]));
  const absent = said.size && qTokens.length > 1 ? [...new Set(String(queryText).match(/[\p{L}\p{N}][\p{L}\p{N}'’.-]*/gu) || [])].filter((w) => { const t = tokens(w); return t.length && t.every((x) => qTokens.includes(x) && !said.has(x) && !SEARCH_WORDS.has(x) && !ASKING.has(x)); }) : [];
  return { stories, absent, claim, counts: { items: news.length, unique: unique.length, stories: stories.length }, timeline: timeline(unique), queryTokens: qTokens };
}

function summarise(members) {
  // 1. Copies: near-identical headlines are one text, whoever hosts it.
  const texts = [];
  for (const m of members) {
    const t = m.item.kind === 'article' ? texts.find((x) => x.kind === 'article' && (x.neg === m.neg && jaccard(x.set, m.set) >= 0.8 && m.set.size >= 4)) : null;
    if (t) t.members.push(m); else texts.push({ kind: m.item.kind, set: m.set, neg: m.neg, members: [m] });
  }
  // 2. Origins: a credited wire, else the owner. Copies share the credited or earliest non-republisher origin.
  const origins = new Map();
  const put = (owner, m, why, name) => { if (!origins.has(owner)) origins.set(owner, { owner, name: null, names: new Set(), tier: null, why, ids: [], claim: false }); const o = origins.get(owner); o.ids.push(m.item.id); o.claim ||= !m.denies; if (name) o.names.add(name); };
  let uncredited = 0; let opinions = 0; const relays = [];
  for (const t of texts) {
    const credited = t.members.map((m) => m.credit).find(Boolean);
    const wire = t.members.find((m) => m.item.outlet.tier === 'wire');
    // The best-known newsroom carrying a shared text stands for it, whoever posted first.
    const standing = (m) => { const o = m.item.outlet; return isNewsroom(o) ? (o.core ? 0 : 1) : { official: 2, govfunded: 3, statemedia: 3, advocacy: 4, unrated: 5, social: 6 }[o.tier] ?? 9; };
    const lead = [...t.members].sort((a, b) => standing(a) - standing(b)).find((m) => standing(m) < 9);
    const shared = credited || (wire && { owner: wire.item.outlet.owner, name: wire.item.outlet.name }) || (t.members.length > 1 && lead ? { owner: lead.item.outlet.owner, name: lead.item.outlet.name } : null);
    for (const m of t.members) {
      const o = m.item.outlet;
      if (m.opinion) opinions += 1;
      else if (m.relay && !credited && !m.credit && m.item.kind === 'article' && isNewsroom(o)) relays.push(m);
      else if (shared) put(shared.owner, m, credited ? 'credited in the text' : wire ? 'wire copy' : 'same text republished', shared.name);
      else if (m.credit) put(m.credit.owner, m, 'credited in the text', m.credit.name);
      else if (o.tier === 'aggregator') uncredited += 1;
      else if (!['satire', 'nonnews', 'reference'].includes(o.tier)) put(m.item.kind === 'social' ? `social:${m.item.author || o.owner}` : o.owner, m, 'own report', o.name);
    }
  }
  // If passing-on is all there is, it stands for one report between them, never several.
  if (relays.length && ![...origins.keys()].some((k) => isNewsroom(outletFor(k)) || members.some((m) => m.item.outlet.owner === k && isNewsroom(m.item.outlet)))) {
    const o = [...relays].sort((a, b) => (a.item.outlet.core ? 0 : 1) - (b.item.outlet.core ? 0 : 1))[0].item.outlet;
    for (const m of relays) put(o.owner, m, 'passes on a report without naming it', o.name);
  }
  const saying = new Set(members.filter((m) => m.whole).map((m) => m.item.id));
  for (const o of origins.values()) {
    o.says = o.ids.some((id) => saying.has(id));
    const own = members.find((m) => m.item.outlet.owner === o.owner && m.item.kind !== 'social');
    o.tier = o.owner.startsWith('social:') ? 'social' : own?.item.outlet.tier || outletFor(o.owner).tier;
    o.core = members.some((m) => m.item.outlet.owner === o.owner && m.item.outlet.core) || Boolean(outletFor(o.owner).core) || o.why === 'credited in the text';
    if (o.owner === 'cu-state' && o.tier === 'unrated') o.tier = 'statemedia';
    if (o.owner.startsWith('social:')) o.name = o.owner.slice(7);
    else { const group = ownerInfo(o.owner).name; o.name = o.names.size === 1 ? [...o.names][0] : group !== o.owner ? group : own?.item.outlet.name || [...o.names][0] || o.owner; }
    delete o.names;
  }
  const list = [...origins.values()];
  const newsrooms = list.filter(isNewsroom); const independent = newsrooms.filter((o) => o.claim); const denying = newsrooms.filter((o) => !o.claim); // reports of a denial never support the claim
  const known = independent.filter((o) => o.core);
  const official = list.filter((o) => o.tier === 'official');
  const interested = list.filter((o) => ['statemedia', 'govfunded', 'advocacy'].includes(o.tier));
  const social = list.filter((o) => o.tier === 'social');
  const unrated = list.filter((o) => o.tier === 'unrated');
  const factchecks = members.filter((m) => m.item.kind === 'factcheck' || (m.debunk && (CHECKERS.test(m.item.url || '') || CHECKERS.test(m.item.outlet.domain || '') || m.item.outlet.tier === 'wire' || isNewsroom(m.item.outlet))));
  const satire = members.filter((m) => m.item.outlet.tier === 'satire');

  // 3. Conflicts
  const conflicts = [];
  const metrics = new Map();
  for (const m of members) for (const n of m.numbers) { if (!metrics.has(n.metric)) metrics.set(n.metric, []); metrics.get(n.metric).push({ ...n, id: m.item.id, outlet: m.item.outlet.name, time: m.item.time }); }
  const figures = [...metrics].map(([metric, vals]) => ({ metric, values: [...new Set(vals.map((v) => v.value))].sort((a, b) => a - b), outlets: [...new Set(vals.map((v) => v.outlet))] }));
  for (const [metric, vals] of metrics) {
    const distinct = [...new Set(vals.map((v) => v.value))].sort((a, b) => a - b);
    if (distinct.length > 1) conflicts.push({ metric, low: distinct[0], high: distinct.at(-1), values: vals.sort((a, b) => String(a.time).localeCompare(String(b.time))) });
  }
  const denials = members.filter((m) => m.denial).map((m) => m.item.id); const titled = members.filter((m) => m.denies).length;
  // The words that deny it, quoted from the report that says so: the title, or the sentence in its summary.
  const denied = members.filter((m) => m.denial && !m.debunk).sort((a, b) => b.denies - a.denies || rank(a) - rank(b)).slice(0, 3).map((m) => ({ id: m.item.id, outlet: m.item.outlet.name, text: m.denies ? shownTitle(m.item) : (String(m.item.summary).split(/(?<=[.!?])\s+/).find((x) => DENIAL.test(x)) || shownTitle(m.item)).slice(0, 220) }));
  const hedged = members.filter((m) => m.hedge).length;

  // 4. Status
  const reasons = []; let status; let label;
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  if (satire.length === members.length) { status = 'satire'; label = 'Satire'; reasons.push('Every result is from a satire site.'); }
  else if (factchecks.length) { status = 'factchecked'; label = 'Fact-checked'; reasons.push(`${plural(factchecks.length, 'fact-check')} found. Read the rating and the exact claim it covers.`); }
  else if (members.every((m) => m.opinion)) { status = 'unrated'; label = 'Opinion'; reasons.push('Opinion or editorial, not reporting.'); }
  else if (titled === members.length) { status = 'denial'; label = 'Denied or ruled out'; reasons.push('Every report here says something was denied, ruled out or not found. Find who made the original claim, and what they offered as evidence.'); }
  else if (denying.length && denying.length >= independent.length) { status = 'disputed'; label = 'Disputed'; reasons.push(`Reported as denied by: ${denying.map((o) => o.name).slice(0, 5).join(', ')}. A denial and a claim are not two confirmations.`); }
  // Small outlets often print agency copy without saying so, so numbers alone are not enough: two newsrooms known for their own reporting must be among them.
  else if (independent.length >= 3 && known.length >= 2) { status = 'strong'; label = 'Independently reported'; }
  else if (independent.length >= 3) { status = 'partial'; label = 'Partly corroborated'; reasons.push('Most of these outlets often republish agency stories without a credit, so they may share one source.'); }
  else if (independent.length === 2) { status = 'partial'; label = 'Partly corroborated'; }
  else if (independent.length === 1 && official.length) { status = 'official'; label = 'Official source and one newsroom'; reasons.push('The official source settles what it said or did itself. It does not independently confirm its own claims about others.'); }
  else if (independent.length === 1) { status = 'single'; label = 'Single origin'; reasons.push('Treat as unconfirmed until a second newsroom reports it separately.'); }
  else if (official.length) { status = 'official'; label = 'Official statement only'; reasons.push('Confirms what the issuer says or did. Its claims about others still need checking.'); }
  else if (interested.length && unrated.length < 3) { status = 'oneside'; label = 'One side only'; reasons.push(unrated.length ? 'Only state-controlled, government-funded or campaign outlets and unrated sites carry this.' : 'Only state-controlled, government-funded or campaign outlets carry this.'); }
  else if (social.length) { status = 'social'; label = 'Social posts only'; reasons.push('No newsroom or official source found carrying this.'); }
  else { status = 'unrated'; label = 'Unrated sources'; reasons.push('No outlet this dashboard recognises carries this. Check who runs these sites.'); }
  if (independent.length) reasons.unshift(`${plural(independent.length, 'separate newsroom origin')}: ${independent.map((o) => o.name).slice(0, 6).join(', ')}${independent.length > 6 ? '…' : ''}.`);
  if (official.length) reasons.push(`Official: ${official.map((o) => o.name).join(', ')}.`);
  if (interested.length && status !== 'oneside') reasons.push(`Interested parties also reporting: ${interested.map((o) => o.name).join(', ')}.`);
  const outlets = new Set(members.map((m) => m.item.outlet.domain || m.item.outlet.name));
  const copies = members.length - texts.length;
  if (copies > 0) reasons.push(`${plural(copies, 'result')} ${copies === 1 ? 'repeats' : 'repeat'} another result’s text and ${copies === 1 ? 'does' : 'do'} not count as separate confirmation.`);
  if (uncredited) reasons.push(`${plural(uncredited, 'republished copy').replace(/copys$/, 'copies')} with no visible original source.`);
  if (relays.length) reasons.push(`${plural(relays.length, 'result')} ${relays.length === 1 ? 'passes' : 'pass'} on a report (“reportedly”, “: report”) without naming its source, and ${relays.length === 1 ? 'is' : 'are'} not counted as separate confirmation.`);
  if (opinions) reasons.push(`${plural(opinions, 'opinion piece')} not counted as reporting.`);
  const corrected = members.filter((m) => m.corrected); if (corrected.length) reasons.push(`${plural(corrected.length, 'result')} ${corrected.length === 1 ? 'is marked as a correction or revision' : 'are marked as corrections or revisions'}: ${corrected.map((m) => m.item.outlet.name).slice(0, 4).join(', ')}. Use the corrected figure.`);
  if (hedged) reasons.push(`${plural(hedged, 'result')} ${hedged === 1 ? 'uses' : 'use'} hedged wording such as “reportedly” or “alleged”.`);
  const anon = members.filter((m) => m.anon).length;
  if (anon) reasons.push(`${plural(anon, 'result')} ${anon === 1 ? 'rests' : 'rest'} on unnamed officials or sources.`);
  if (unrated.length && status !== 'unrated') reasons.push(`${plural(unrated.length, 'outlet')} not rated and not counted.`);

  const dated = members.filter((m) => m.t != null && !m.item.timeSuspect);
  const exact = dated.filter((m) => !m.item.dateOnly);
  const earliest = (exact.length ? exact : dated).reduce((a, m) => (!a || m.t < a.t ? m : a), null);
  const latest = dated.reduce((a, m) => (!a || m.t > a.t ? m : a), null);
  // The headline stands for the group, under the group's label. So it comes from a counted newsroom where there is one,
  // and is the most typical wording: one outlet's "presumed dead" must not head five reports of an attempt.
  const counted = (m) => (isNewsroom(m.item.outlet) || m.item.outlet.tier === 'official' ? 1 : 0);
  const typical = (m) => members.reduce((sum, o) => sum + (o === m ? 0 : jaccard(m.set, o.set)), 0) / Math.max(1, members.length - 1);
  const fits = new Map(members.map((m) => [m, typical(m) + m.rel / 8]));
  const lead = [...members].sort((a, b) => a.denies - b.denies || a.opinion - b.opinion || counted(b) - counted(a) || a.relay - b.relay || fits.get(b) - fits.get(a) || rank(a) - rank(b) || (b.t ?? 0) - (a.t ?? 0))[0];
  const rel = Math.max(...members.map((m) => m.rel));
  const recency = latest ? Math.exp(-(Date.now() - latest.t) / (48 * 3600e3)) : 0.2;
  return {
    id: lead.item.id, headline: shownTitle(lead.item), lang: lead.item.lang, status, label, reasons,
    origins: list, independent: independent.length, anonymous: anon, outlets: outlets.size, results: members.length, copies,
    conflicts, figures, denied,
    contested: denials.length > 0 && denials.length < members.length && !lead.neg && !(lead.item.lang === 'es' && /(^|\s)no\s/i.test(lead.item.title)), // when the headline itself says "did not", reports ruling the thing out agree with it
    denials: denials.length && denials.length < members.length ? denials : [],
    earliest: earliest && { time: earliest.item.time, id: earliest.item.id, outlet: earliest.item.outlet.name, timeKind: earliest.item.timeKind, dateOnly: earliest.item.dateOnly },
    latest: latest && { time: latest.item.time, id: latest.item.id, dateOnly: Boolean(latest.item.dateOnly) },
    tiers: Object.fromEntries(Object.keys(TIERS).map((t) => [t, members.filter((m) => m.item.outlet.tier === t).length]).filter(([, n]) => n)),
    relevance: rel, offTopic: rel < 0.5, whole: members.some((m) => m.whole), saying: [...saying], unasserted: members.some((m) => m.unasserted),
    items: members.map((m) => m.item.id), alsoIn: Object.fromEntries(members.map((m) => [m.item.id, [...new Set(m.also)].filter((n) => n !== m.item.source.name)]).filter(([, also]) => also.length)),
    rank: rel * 3 + Math.log2(1 + independent.length * 2 + official.length + members.length * 0.3) + recency * 1.5 - (['social', 'unrated', 'satire'].includes(status) ? 1.5 : 0) - (members.every((m) => m.opinion) ? 1.5 : 0),
  };
}

export function timeline(members) {
  const dated = members.filter((m) => m.t != null && !m.item.dateOnly && !m.item.timeSuspect);
  if (!dated.length) return { bucketMs: 3600e3, buckets: [] };
  const min = Math.min(...dated.map((m) => m.t)), max = Math.max(...dated.map((m) => m.t));
  const span = Math.max(max - min, 3600e3);
  const bucketMs = [900e3, 3600e3, 3 * 3600e3, 6 * 3600e3, 24 * 3600e3, 7 * 24 * 3600e3, 30 * 24 * 3600e3].find((b) => span / b <= 48) || 90 * 24 * 3600e3;
  const start = Math.floor(min / bucketMs) * bucketMs; const n = Math.floor((max - start) / bucketMs) + 1;
  const buckets = Array.from({ length: n }, (_, i) => ({ start: new Date(start + i * bucketMs).toISOString(), news: 0, official: 0, social: 0 }));
  for (const m of dated) { const b = buckets[Math.floor((m.t - start) / bucketMs)]; const t = m.item.kind === 'social' ? 'social' : m.item.outlet.tier === 'official' ? 'official' : 'news'; b[t] += 1; }
  return { bucketMs, buckets };
}
