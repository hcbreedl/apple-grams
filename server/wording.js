// Turns what a person typed or pasted into something a search can use, and says what was done.
import { fold } from './util.js';

const words = (text) => String(text ?? '').split(/\s+/).filter(Boolean);
const bare = (w) => fold(w).replace(/[^a-z0-9]/g, '');
const set = (list) => new Set(list.split(/\s+/).map(bare));

// Words that make a question a question. They say nothing about the event.
const ASKING = set(`is are was were be been am do does did has have had will would can could should may might what who whom why how when where which whether if it there this that the a an any some right now currently today tonight many much still really true actually happening going down up near at in on of to for about from with and me tell find out show please
hay ha han es son fue está estan esta están ahora hoy todavia aun cierto verdad que quien como cuando donde cual si el la los las un una unos unas en de del al por para con y o`);
const QUESTION_START = /^(?:is|are|was|were|did|does|do|has|have|had|will|would|can|could|should|what|who|why|how|when|where|which|hay|est[áa]n?|es|fue|qu[eé]|qui[eé]n|c[oó]mo|cu[aá]ndo|d[oó]nde)\b/i;
export const isQuestion = (text) => /^\s*¿|\?\s*$/.test(text) || (QUESTION_START.test(String(text).trim()) && words(text).length >= 4);

/** "Is the Cuban power grid down right now?" is searched as "Cuban power grid". */
export function plainQuestion(text) {
  const kept = words(String(text).replace(/[¿?¡!]+/g, ' ')).map((w) => w.replace(/^[,;:."“”]+|[,;:."“”]+$/g, '')).filter(Boolean)
    .filter((w) => /^or$/i.test(w) || !ASKING.has(bare(w)) || (/^\p{Lu}{2,}$/u.test(w) && w !== 'IS' && w !== 'IT'));
  while (kept.length && /^or$/i.test(kept[0])) kept.shift(); while (kept.length && /^or$/i.test(kept.at(-1))) kept.pop();
  return kept.map((w) => (/^or$/i.test(w) ? 'OR' : w)).join(' ');
}

const CALENDAR = set(`monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december lunes martes miercoles jueves viernes sabado domingo enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre`);
const FILLER = set(`after before over under into amid says said say will would could according told reported reports report officials official sources source people person week month year years time first last new latest also more than their they them his her its our your because during while since between against without within being some many much most other another such only very just even back make made take taken last next per via
primera primero vez puede sido segun dijo dice informo tras ante sobre entre desde hasta contra como pero porque tambien sus este estos esta estas ese esa eso otro otra otros otras mas menos muy todo toda todos todas`);
const OUTLET_TAIL = /\s+[-|–—]\s+((?:The\s+)?\p{Lu}[^-|–—]{1,35})$/u;
const withoutOutlet = (t) => { const m = t.match(OUTLET_TAIL); return m && words(m[1]).length <= 4 && words(t.slice(0, m.index)).length >= 5 ? t.slice(0, m.index) : t; };

/**
 * The names, places, numbers and telling words of a headline or a pasted paragraph, most useful first.
 * A search engine given the whole paragraph finds nothing; given these it finds the story.
 */
export function keyTerms(text, max = 8) {
  const clean = withoutOutlet(String(text ?? '').replace(/\s+/g, ' ').trim())
    .replace(/^[\p{Lu} ,.]{3,40},?\s+(?:\p{L}{3,9}\.? \d{1,2}\s*)?\((?:Reuters|AP|AFP|EFE)\)\s*[-–—]\s*/u, '').replace(/https?:\/\/\S+/g, ' ');
  const sentences = clean.split(/(?<=[.!?])\s+(?=[\p{Lu}¿“"])/u).slice(0, 2);
  const names = []; const rest = []; const seen = new Set();
  const take = (list, term) => { const k = words(term).map(bare).join(' '); if (k && !seen.has(k)) { seen.add(k); list.push(term); } };
  sentences.forEach((sentence) => {
    let run = [];
    const flush = () => { while (run.length && /^(?:de|del|of|the|la|y)$/i.test(run.at(-1))) run.pop(); if (run.length) take(names, run.join(' ')); run = []; };
    words(sentence).forEach((raw, i) => {
      const w = raw.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}%]+$/gu, '').replace(/['’]s$/i, ''); const k = bare(w); const stop = /[,;:.!?]["”]?$/.test(raw);
      if (/-(?:flagged|based|owned|backed|led|made|linked|style|era)$/i.test(w)) { flush(); return; } // describes, does not name
      const capital = /^\p{Lu}/u.test(w) && !CALENDAR.has(k) && !((i === 0 || FILLER.has(k)) && (ASKING.has(k) || FILLER.has(k)));
      if (capital) run.push(w);
      else if (run.length && /^(?:de|del|of|la)$/i.test(w) && !stop) run.push(w);
      else {
        flush();
        if (/^\d[\d.,]*$/.test(w) ? w.length >= 3 && !/^(?:19|20)\d\d$/.test(w) : k.length >= 4 && !ASKING.has(k) && !FILLER.has(k) && !CALENDAR.has(k)) take(rest, w);
      }
      if (stop) flush();
    });
    flush();
  });
  const out = []; let n = 0;
  for (const term of [...names.slice(0, 4), ...rest, ...names.slice(4)]) { const size = words(term).length; if (n + size > max) continue; out.push(term); n += size; }
  return out.join(' ');
}

// ---------- dates typed into a question ----------
const MONTH_LIST = ['january|jan|enero|ene', 'february|feb|febrero', 'march|mar|marzo', 'april|apr|abril|abr', 'may|mayo', 'june|jun|junio', 'july|jul|julio', 'august|aug|agosto|ago', 'september|sept|sep|septiembre', 'october|oct|octubre', 'november|nov|noviembre', 'december|dec|diciembre|dic'];
const MONTH = `(${MONTH_LIST.join('|')})\\.?`;
const monthNo = (m) => MONTH_LIST.findIndex((x) => x.split('|').includes(fold(m).replace(/\.$/, '')));
const DAY = '(?<![\\p{L}\\d.:/-])(\\d{1,2})(?:st|nd|rd|th)?'; const YEAR = '(?:,?\\s+(?:de\\s+)?(20\\d\\d))';
const RANGE = '(?:\\s*(?:-|–|—|to|and|al?|y)\\s*\\d{1,2}(?:st|nd|rd|th)?)?';
const FORMS = [
  [new RegExp('\\b(20\\d\\d)-(\\d\\d)-(\\d\\d)\\b', 'i'), (m) => [Number(m[1]), Number(m[2]) - 1, Number(m[3])]],
  [new RegExp(`\\b(?:(?:between|from|since|on|entre|desde|el)\\s+)?${DAY}${RANGE}\\s+(?:de\\s+|of\\s+)?${MONTH}(?![\\p{L}])${YEAR}?`, 'iu'), (m) => (/^(?:may|march)$/.test(m[2]) && !m[3] ? null : [m[3] && Number(m[3]), monthNo(m[2]), Number(m[1])])],
  [new RegExp(`\\b(?:(?:between|from|since|on)\\s+)?${MONTH}\\s+${DAY}(?!\\d)${RANGE}${YEAR}?`, 'iu'), (m) => [m[3] && Number(m[3]), monthNo(m[1]), Number(m[2])]],
  [new RegExp(`\\b(?:since|in|during|from|desde|en)\\s+${MONTH}(?![\\p{L}])${YEAR}?`, 'iu'), (m) => (/^may$/i.test(m[1]) && !m[2] ? null : [m[2] && Number(m[2]), monthNo(m[1]), 1])],
];
const AGO = [[/\b(?:(?:in|during)\s+the\s+)?(?:last|past)\s+week\b|\b(?:la\s+)?semana\s+pasada\b/i, 8], [/\b(?:(?:in|during)\s+the\s+)?(?:last|past)\s+month\b|\b(?:el\s+)?mes\s+pasado\b/i, 32], [/\b(?:(?:in|during)\s+the\s+)?(?:last|past)\s+year\b/i, 366], [/\byesterday\b|\bayer\b/i, 2]];
/** The earliest date a question names, and the question without it. Null when it names none. */
export function datesIn(text, now = Date.now()) {
  for (const [re, days] of AGO) if (re.test(text)) return { from: now - days * 864e5, rest: text.replace(re, ' ').replace(/\s+/g, ' ').trim() };
  for (const [re, read] of FORMS) {
    const m = text.match(re); const parts = m && read(m); if (!parts) continue;
    let [year, month, day] = parts; if (month < 0 || day < 1 || day > 31) continue;
    const at = (y) => Date.UTC(y, month, day);
    if (!year) { year = new Date(now).getUTCFullYear(); if (at(year) > now + 864e5) year -= 1; }
    const from = at(year); if (from > now + 864e5 || new Date(from).getUTCMonth() !== month) continue;
    return { from, rest: text.replace(m[0], ' ').replace(/\s+/g, ' ').trim() };
  }
  return null;
}

// ---------- what kind of question ----------
const EVENT = /\b(?:arrest\w*|kill\w*|dead|dies?|strikes?|struck|attack\w*|blackouts?|outages?|protest\w*|sanction\w*|seiz\w*|fuel|tankers?|grid|power|internet|earthquakes?|quake|hurricanes?|storms?|floods?|fires?|explosion\w*|elections?|votes?|war|crisis|alerts?|flights?|deport\w*|convict\w*|indict\w*|resign\w*|news|video|fake|collapse\w*|apag[oó]n|protestas?|sismo|hurac[aá]n)\b/i;
/** Short enough and name-like enough that it is worth looking up on the sanctions lists. */
export function looksLikeName(text) {
  const w = words(text); if (!w.length || w.length > 6 || isQuestion(text) || EVENT.test(text) || !/\p{L}{3}/u.test(text)) return false;
  const joiner = /^(?:of|the|and|de|del|la|las|los|y|e|al|bin|da|do|van|von|el)$/i;
  return w.every((x) => /^[\p{Lu}\d&("“]/u.test(x) || joiner.test(x)) || (w.length <= 3 && w.every((x) => x === x.toLowerCase()));
}
/** Questions that an instrument can answer better than a headline can. */
export function intentOf(text) {
  const out = [];
  if (/\b(?:blackouts?|outages?|power|grid|electricity|internet|apag[oó]n(?:es)?|el[eé]ctric\w*|corriente)\b/i.test(text)) out.push('outage');
  if (/\b(?:earthquakes?|quakes?|tremors?|sismos?|terremotos?|temblor(?:es)?|tsunami)\b/i.test(text)) out.push('quake');
  if (/\b(?:hurricanes?|storms?|cyclones?|hurac[aá]n(?:es)?|tormentas?|floods?|inundaci\w+)\b/i.test(text)) out.push('storm');
  // Attacks and unrest often come with an internet shutdown, so the connection monitors belong in the summary.
  if (/\b(?:air[\s-]?strikes?|strikes?|attack(?:s|ed)?|bomb(?:ed|ing|ings|s)?|invasion|invaded?|war|coup|protests?|unrest|uprising|ataques?|bombardeos?|protestas)\b/i.test(text)) out.push('conflict');
  return out;
}
