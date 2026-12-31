// Corroboration analysis. Everything here is a transparent rule applied to headlines and summaries.
// It estimates how well a story is SUPPORTED. It never says a story is true.
import { fold } from './util.js';
import { CREDITS, ownerInfo, outletFor, TIERS } from './outlets.js';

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
  eeuu: 'usa', 'ee.uu': 'usa', estados: 'usa', unidos: 'usa', america: 'usa', american: 'usa', estadounidense: 'usa', habana: 'havana', cubano: 'cuba', cubana: 'cuba', cubanos: 'cuba', cuban: 'cuba', cubans: 'cuba', venezolano: 'venezuela', venezuelan: 'venezuela', mexicano: 'mexico', mexican: 'mexico', ruso: 'russia', rusia: 'russia', russian: 'russia',
  conversaciones: 'talks', negociaciones: 'talks', negotiations: 'talks', talks: 'talks', dialogo: 'talks', embajada: 'embassy', acuerdo: 'agreement', deal: 'agreement', presidente: 'president', ministro: 'minister', canciller: 'minister', juez: 'judge', tribunal: 'court', acusacion: 'indictment', indicted: 'indictment', acusado: 'indictment', internet: 'internet', nacional: 'national', total: 'national', nationwide: 'national', countrywide: 'national',
}).reduce((m, [k, v]) => m.set(k, v), new Map());

const trimE = (s) => (s.length > 4 ? s.replace(/e$/, '') : s);
function stem(w) {
  if (GLOSS.has(w)) return trimE(GLOSS.get(w));
  if (/^\d/.test(w)) return w;
  const s = w.length < 5 ? w : w.replace(/(ing|ed|es|s)$/, (m) => (w.length - m.length >= 4 ? '' : m));
  return trimE(GLOSS.get(s) || s);
}
export function headline(title) {
  return title.replace(/^(?:(?:update|corrected|refile|breaking|watch|live|exclusive|just in|urgente|última hora|ultima hora|video|en vivo|analysis|opinion)(?:\s*\d+)?\s*[-:|–]\s*)+/i, '')
    .replace(/\s+[-|–—]\s+[^-|–—]{2,45}$/, (m) => (/\d/.test(m) && m.length > 24 ? m : '')).trim();
}
export function tokens(text) {
  return [...new Set(fold(text).replace(/['’]s\b/g, '').replace(/(\d)[,](?=\d{3}\b)/g, '$1').replace(/ee\.?\s?uu\.?/g, 'eeuu').replace(/\bu\.s\.a?\.?/g, 'usa').replace(/[^a-z0-9.\s-]/g, ' ').split(/[\s-]+/)
    .map((w) => w.replace(/^\.+|\.+$/g, '')).filter((w) => w.length > 1 && !STOP.has(w)).map(stem))];
}
const overlap = (a, b) => { let n = 0; for (const x of a) if (b.has(x)) n += 1; return n; };
const jaccard = (a, b) => { const n = overlap(a, b); return n / (a.size + b.size - n || 1); };

// ---------- origin ----------
export function creditOf(item) {
  const text = `${item.title} · ${item.summary}`;
  for (const [owner, re] of CREDITS) if (re.test(text) && owner !== item.outlet.owner) return owner;
  return null;
}

// ---------- numbers and denials ----------
const WORDNUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, dozen: 12, un: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12 };
const N = `(\\d{1,3}(?:[,.]\\d{3})+|\\d+(?:\\.\\d+)?|${Object.keys(WORDNUM).join('|')})`;
const METRICS = [
  ['Deaths', [new RegExp(`\\b${N}\\s+(?:people\\s+|personas\\s+|civilians\\s+|soldiers\\s+|others\\s+|migrants\\s+)?(?:are\\s+|were\\s+|have\\s+been\\s+)?(?:killed|dead|deaths|died|die|muertos|muertes|fallecidos|fatalities)\\b`, 'gi'), new RegExp(`\\b(?:kills?|killed|killing|death toll (?:rises to|climbs to|reaches|at|of|hits))\\s+(?:at least\\s+|more than\\s+|over\\s+|nearly\\s+|about\\s+)?${N}\\b(?!\\s*(?:%|percent|years?|hours?|days?|miles?|km|injur|wound|hurt))`, 'gi'), new RegExp(`\\b(?:mueren|muere|matan|mata)\\s+(?:al menos\\s+|m[áa]s de\\s+)?${N}\\b`, 'gi')]],
  ['Injured', [new RegExp(`\\b${N}\\s+(?:people\\s+|personas\\s+|others\\s+)?(?:are\\s+|were\\s+)?(?:injured|wounded|hurt|heridos|lesionados)\\b`, 'gi'), new RegExp(`\\b(?:injures?|wounds?)\\s+(?:at least\\s+|more than\\s+)?${N}\\b`, 'gi')]],
  ['Missing', [new RegExp(`\\b${N}\\s+(?:people\\s+|personas\\s+|others\\s+)?(?:are\\s+|were\\s+)?(?:missing|desaparecidos)\\b`, 'gi')]],
  ['Arrested', [new RegExp(`\\b${N}\\s+(?:people\\s+|personas\\s+|protesters\\s+)?(?:are\\s+|were\\s+)?(?:arrested|detained|detenidos|arrestados)\\b`, 'gi')]],
  ['Magnitude', [/\b(?:magnitude|magnitud|mag\.?|M)[-\s]?(\d\.\d)\b/gi, /\b(\d\.\d)[-\s]magnitude\b/gi]],
];
export function numbersIn(text) {
  const out = [];
  for (const [metric, res] of METRICS) {
    for (const re of res) for (const m of text.matchAll(re)) {
      const raw = m[1].toLowerCase();
      const value = WORDNUM[raw] ?? (metric === 'Magnitude' ? Number(raw) : Number(raw.replace(/[,.](?=\d{3})/g, '')));
      if (Number.isFinite(value) && !(metric !== 'Magnitude' && value >= 1900 && value <= 2100 && /^\d{4}$/.test(raw))) out.push({ metric, value, phrase: m[0].trim() });
    }
  }
  const seen = new Set();
  return out.filter((o) => { const k = o.metric + o.value; if (seen.has(k)) return false; seen.add(k); return true; });
}
const DENIAL = /\b(den(?:y|ies|ied|ying)|refut(?:es?|ed)|debunk(?:s|ed)?|false claims?|falsely|fake|hoax|no evidence|misleading|niegan?|neg[óo]|desmienten?|desminti[óo]|rechazan?|falso|falsa|bulo|enga[ñn]os[oa])\b/i;
const HEDGE = /\b(reportedly|alleged(?:ly)?|unconfirmed|claims? (?:that|to)|purported(?:ly)?|rumou?rs?|presunt[oa]s?|supuest[oa]s?|sin confirmar|al parecer|sources say|according to sources)\b/i;

// A debunk of a clip or claim is a different story from the event it borrows.
const DEBUNK = /\b(fact[- ]?check|does(?:n['’]t| not) show|misrepresent\w*|miscaption\w*|out of context|old (?:video|clip|footage|photo|image)|fake (?:footage|video|photo|image|clip)|AI[- ](?:video|generated|image)|deepfake|no muestra|sacad[oa] de contexto|video (?:falso|antiguo|viejo))\b/i;

const CHECKERS = /(^|[/.])(snopes\.com|politifact\.com|factcheck\.org|fullfact\.org|factcheck\.afp\.com|maldita\.es|newtral\.es|chequeado\.com|leadstories\.com|newsguardrealitycheck\.com|factcrescendo\.com|cazadoresdefakenews\.info|cotejo\.info|logically\.ai|africacheck\.org|boomlive\.in|reuters\.com\/fact-check|apnews\.com\/(ap-)?fact-check)/i;

const ANON = /\b((?:u\.?s\.?|american|cuban|senior|unnamed|anonymous|current|former|two|three|four|several|multiple|intelligence|defen[cs]e|administration)\s+(?:\w+\s+)?(?:officials?|sources?)\s+(?:say|said|tell|told|familiar)|(?:officials|sources|people)\s+familiar\s+with|sources\s+(?:say|tell|told)|according to (?:\w+\s+)?(?:officials|sources|people familiar)|fuentes (?:an[oó]nimas|cercanas)|funcionarios an[oó]nimos)\b/i;

// ---------- relevance ----------
export function relevance(item, qTokens) {
  if (!qTokens.length) return 1;
  const t = new Set(tokens(`${item.title} ${item.summary}`));
  return qTokens.filter((w) => t.has(w)).length / qTokens.length;
}

const MERGE = 0.42;
const RELATED = 0.24;
const isNewsroom = (o) => ['wire', 'established', 'specialist', 'local'].includes(o.tier);
const NEWSY = new Set(['article', 'social', 'official', 'factcheck']);

export function analyze(allItems, queryText = '') {
  const qTokens = tokens(queryText);
  const news = allItems.filter((i) => NEWSY.has(i.kind)).map((item) => {
    const text = `${headline(item.title)}`;
    return { item, set: new Set(tokens(text)), rel: relevance(item, qTokens), credit: creditOf(item), numbers: numbersIn(`${item.title}. ${item.summary}`), denial: DENIAL.test(`${item.title} ${item.summary}`), hedge: HEDGE.test(`${item.title} ${item.summary}`), anon: ANON.test(`${item.title} ${item.summary}`), debunk: item.kind === 'factcheck' || DEBUNK.test(item.title), t: item.time ? Date.parse(item.time) : null };
  });

  // Same URL reported by two sources (for example GDELT and Google News) is one article.
  const byUrl = new Map(); const unique = [];
  for (const n of news) {
    const key = n.item.url ? n.item.url.replace(/^https?:\/\/(www\.)?/, '').replace(/[?#].*$/, (m) => (/[?&](id|p|v|article|story)=/i.test(m) ? m : '')).replace(/\/$/, '') : n.item.id;
    const sameHead = `${n.item.outlet.owner}|${[...n.set].sort().join(' ')}`;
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
  const similarity = (a, b) => {
    if (a.debunk !== b.debunk) return 0;
    const ma = magnitude(a), mb = magnitude(b); if (ma && mb && Math.abs(ma - mb) > 0.6) return 0;
    let s = 0; for (const w of a.set) if (b.set.has(w)) s += idf(w);
    return s / (a.norm * b.norm);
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
    const linked = []; const checks = [];
    for (const y of made) {
      if (x === y) continue;
      const xd = x.c.members.some((m) => m.debunk), yd = y.c.members.some((m) => m.debunk);
      const pairs = x.c.members.flatMap((m) => y.c.members.map((n) => [m, n])).filter(([m, n]) => near(m, n));
      if (yd && !xd) { if (pairs.some(([m, n]) => overlap(m.set, n.set) >= 2)) checks.push(y); continue; }
      if (xd !== yd) continue;
      if (pairs.some(([m, n]) => (m.full && n.full) || (overlap(m.set, n.set) >= 2 && similarity(m, n) >= RELATED))) linked.push(y);
    }
    const mine = new Set(x.s.origins.filter(isNewsroom).map((o) => o.owner));
    const others = new Map(linked.flatMap((y) => y.s.origins.filter(isNewsroom)).filter((o) => !mine.has(o.owner)).map((o) => [o.owner, o.name]));
    x.s.related = { stories: linked.map((y) => y.s.id), newsrooms: [...others.values()] };
    x.s.debunks = checks.map((y) => y.s.id);
    if (others.size && ['single', 'partial', 'official', 'oneside', 'social', 'unrated'].includes(x.s.status)) x.s.reasons.push(`${others.size} other newsroom${others.size === 1 ? ' has' : 's have'} similar headlines that may describe the same event: ${[...others.values()].slice(0, 5).join(', ')}${others.size > 5 ? '…' : ''}. Open them to check.`);
    if (checks.length) x.s.reasons.push(`${checks.length === 1 ? 'A fact-check covers' : `${checks.length} fact-checks cover`} false or mislabelled material on this subject. Read ${checks.length === 1 ? 'it' : 'them'} before trusting images or video.`);
  }
  const stories = made.map((x) => x.s).sort((a, b) => b.rank - a.rank);
  return { stories, counts: { items: news.length, unique: unique.length, stories: stories.length }, timeline: timeline(unique), queryTokens: qTokens };
}

function summarise(members) {
  // 1. Copies: near-identical headlines are one text, whoever hosts it.
  const texts = [];
  for (const m of members) {
    const t = m.item.kind === 'article' ? texts.find((x) => x.kind === 'article' && (jaccard(x.set, m.set) >= 0.8 && m.set.size >= 4)) : null;
    if (t) t.members.push(m); else texts.push({ kind: m.item.kind, set: m.set, members: [m] });
  }
  // 2. Origins: a credited wire, else the owner. Copies share the credited or earliest non-republisher origin.
  const origins = new Map();
  const put = (owner, m, why) => { if (!origins.has(owner)) origins.set(owner, { owner, name: ownerInfo(owner).name, tier: null, why, ids: [] }); origins.get(owner).ids.push(m.item.id); };
  let uncredited = 0;
  for (const t of texts) {
    const credited = t.members.map((m) => m.credit).find(Boolean);
    const wire = t.members.find((m) => m.item.outlet.tier === 'wire');
    const lead = t.members.find((m) => !['aggregator', 'satire', 'nonnews', 'reference'].includes(m.item.outlet.tier));
    const textOwner = credited || wire?.item.outlet.owner || (t.members.length > 1 && lead ? lead.item.outlet.owner : null);
    for (const m of t.members) {
      const o = m.item.outlet;
      if (textOwner) put(textOwner, m, credited ? 'credited in the text' : wire ? 'wire copy' : 'same text republished');
      else if (m.credit) put(m.credit, m, 'credited in the text');
      else if (o.tier === 'aggregator') uncredited += 1;
      else if (!['satire', 'nonnews', 'reference'].includes(o.tier)) put(m.item.kind === 'social' ? `social:${m.item.author || o.owner}` : o.owner, m, 'own report');
    }
  }
  for (const o of origins.values()) {
    const own = members.find((m) => m.item.outlet.owner === o.owner && m.item.kind !== 'social');
    o.tier = o.owner.startsWith('social:') ? 'social' : own?.item.outlet.tier || outletFor(o.owner).tier;
    if (o.owner === 'cu-state' && o.tier === 'unrated') o.tier = 'statemedia';
    if (o.owner.startsWith('social:')) o.name = o.owner.slice(7);
    else if (own) o.name = ownerInfo(o.owner).name === o.owner ? own.item.outlet.name : ownerInfo(o.owner).name;
  }
  const list = [...origins.values()];
  const independent = list.filter(isNewsroom);
  const official = list.filter((o) => o.tier === 'official');
  const interested = list.filter((o) => ['statemedia', 'govfunded', 'advocacy'].includes(o.tier));
  const social = list.filter((o) => o.tier === 'social');
  const unrated = list.filter((o) => o.tier === 'unrated');
  const factchecks = members.filter((m) => m.item.kind === 'factcheck' || (m.debunk && (CHECKERS.test(m.item.url || '') || CHECKERS.test(m.item.outlet.domain || '') || m.credit === 'afp.com')));
  const satire = members.filter((m) => m.item.outlet.tier === 'satire');

  // 3. Conflicts
  const conflicts = [];
  const metrics = new Map();
  for (const m of members) for (const n of m.numbers) { if (!metrics.has(n.metric)) metrics.set(n.metric, []); metrics.get(n.metric).push({ ...n, id: m.item.id, outlet: m.item.outlet.name, time: m.item.time }); }
  for (const [metric, vals] of metrics) {
    const distinct = [...new Set(vals.map((v) => v.value))].sort((a, b) => a - b);
    if (distinct.length > 1) conflicts.push({ metric, low: distinct[0], high: distinct.at(-1), values: vals.sort((a, b) => String(a.time).localeCompare(String(b.time))) });
  }
  const denials = members.filter((m) => m.denial).map((m) => m.item.id);
  const hedged = members.filter((m) => m.hedge).length;

  // 4. Status
  const reasons = []; let status; let label;
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  if (satire.length === members.length) { status = 'satire'; label = 'Satire'; reasons.push('Every result is from a satire site.'); }
  else if (factchecks.length) { status = 'factchecked'; label = 'Fact-checked'; reasons.push(`${plural(factchecks.length, 'fact-check')} found. Read the rating and the exact claim it covers.`); }
  else if (independent.length >= 3 || (independent.length >= 2 && official.length)) { status = 'strong'; label = 'Independently reported'; }
  else if (independent.length === 2 || (independent.length === 1 && official.length)) { status = 'partial'; label = 'Partly corroborated'; }
  else if (independent.length === 1) { status = 'single'; label = 'Single origin'; reasons.push('Treat as unconfirmed until a second newsroom or an official source reports it separately.'); }
  else if (official.length) { status = 'official'; label = 'Official statement only'; reasons.push('Confirms what the issuer says or did. Its claims about others still need checking.'); }
  else if (interested.length) { status = 'oneside'; label = 'One side only'; reasons.push('Only state-controlled, government-funded or campaign outlets carry this.'); }
  else if (social.length) { status = 'social'; label = 'Social posts only'; reasons.push('No newsroom or official source found carrying this.'); }
  else { status = 'unrated'; label = 'Unrated sources'; reasons.push('No outlet this dashboard recognises carries this. Check who runs these sites.'); }
  if (independent.length) reasons.unshift(`${plural(independent.length, 'separate newsroom origin')}: ${independent.map((o) => o.name).slice(0, 6).join(', ')}${independent.length > 6 ? '…' : ''}.`);
  if (official.length) reasons.push(`Official: ${official.map((o) => o.name).join(', ')}.`);
  if (interested.length && status !== 'oneside') reasons.push(`Interested parties also reporting: ${interested.map((o) => o.name).join(', ')}.`);
  const outlets = new Set(members.map((m) => m.item.outlet.domain || m.item.outlet.name));
  const copies = members.length - texts.length;
  if (copies > 0) reasons.push(`${plural(copies, 'result')} ${copies === 1 ? 'repeats' : 'repeat'} another result’s text and ${copies === 1 ? 'does' : 'do'} not count as separate confirmation.`);
  if (uncredited) reasons.push(`${plural(uncredited, 'republished copy').replace(/copys$/, 'copies')} with no visible original source.`);
  if (hedged) reasons.push(`${plural(hedged, 'result')} ${hedged === 1 ? 'uses' : 'use'} hedged wording such as “reportedly” or “alleged”.`);
  const anon = members.filter((m) => m.anon).length;
  if (anon) reasons.push(`${plural(anon, 'result')} ${anon === 1 ? 'rests' : 'rest'} on unnamed officials or sources.`);
  if (unrated.length && status !== 'unrated') reasons.push(`${plural(unrated.length, 'outlet')} not rated and not counted.`);

  const dated = members.filter((m) => m.t != null && !m.item.timeSuspect);
  const exact = dated.filter((m) => !m.item.dateOnly);
  const earliest = (exact.length ? exact : dated).reduce((a, m) => (!a || m.t < a.t ? m : a), null);
  const latest = dated.reduce((a, m) => (!a || m.t > a.t ? m : a), null);
  const order = ['wire', 'official', 'established', 'specialist', 'local', 'govfunded', 'statemedia', 'advocacy', 'unrated', 'reference', 'aggregator', 'social', 'nonnews', 'satire'];
  const lead = [...members].sort((a, b) => b.rel - a.rel || order.indexOf(a.item.outlet.tier) - order.indexOf(b.item.outlet.tier) || (b.t ?? 0) - (a.t ?? 0))[0];
  const rel = Math.max(...members.map((m) => m.rel));
  const recency = latest ? Math.exp(-(Date.now() - latest.t) / (48 * 3600e3)) : 0.2;
  return {
    id: lead.item.id, headline: headline(lead.item.title) || lead.item.title, lang: lead.item.lang, status, label, reasons,
    origins: list, independent: independent.length, anonymous: anon, outlets: outlets.size, results: members.length, copies,
    conflicts, denials: denials.length && denials.length < members.length ? denials : [], allDenial: denials.length === members.length && members.length > 0,
    earliest: earliest && { time: earliest.item.time, id: earliest.item.id, outlet: earliest.item.outlet.name, timeKind: earliest.item.timeKind, dateOnly: earliest.item.dateOnly },
    latest: latest && { time: latest.item.time, id: latest.item.id },
    tiers: Object.fromEntries(Object.keys(TIERS).map((t) => [t, members.filter((m) => m.item.outlet.tier === t).length]).filter(([, n]) => n)),
    relevance: rel, offTopic: rel < 0.5,
    items: members.map((m) => m.item.id), alsoIn: Object.fromEntries(members.filter((m) => m.also.length).map((m) => [m.item.id, [...new Set(m.also)]])),
    rank: rel * 3 + Math.log2(1 + independent.length * 2 + official.length + members.length * 0.3) + recency * 1.5 - (['social', 'unrated', 'satire'].includes(status) ? 1.5 : 0),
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
