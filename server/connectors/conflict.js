// Humanitarian reports, conflict history and Ukraine's air-raid alerts.
import { defineKey } from '../config.js';
import { makeItem } from '../item.js';
import { HOST_PACING, SourceError, complete } from '../fetcher.js';
import { cleanText, fold, inBbox } from '../util.js';
import { countryByCode } from '../places.js';
import { ageText } from './air.js';
import { byNewest, dedupe, failedNote, orFailed, joinNotes, newsWordings, settle } from './news.js';

HOST_PACING['api.reliefweb.int'] = 500; // 1,000 requests a day
HOST_PACING['ucdpapi.pcr.uu.se'] = 500; // 5,000 requests a day
HOST_PACING['ubilling.net.ua'] = 15000;

defineKey('RELIEFWEB_APPNAME', { label: 'ReliefWeb app name', signup: 'https://apidoc.reliefweb.int/parameters#appname', gives: 'UN and aid agency situation reports. Ask ReliefWeb for a free app name and paste the one they approve.', notSecret: true });
defineKey('UCDP_TOKEN', { label: 'UCDP conflict data', signup: 'https://ucdp.uu.se/apidocs/', gives: 'Counted conflict events and deaths since 1989. The token is free and is requested by email.' });

// ---------- ReliefWeb ----------
export function parseReliefWeb(json) {
  if (!Array.isArray(json?.data)) throw new SourceError(json?.error?.message ? `ReliefWeb refused the search: ${cleanText(json.error.message)}` : 'ReliefWeb’s reply has no report list.', 'bad-data');
  const names = (a) => (Array.isArray(a) ? a : []).map((x) => x?.name || x?.shortname).filter(Boolean).join(', ');
  return { total: Number.isFinite(json.totalCount) ? json.totalCount : null, rows: json.data.filter((d) => d?.fields?.title).map(({ id, fields: f }) => {
    const by = (Array.isArray(f.source) ? f.source : []).map((s) => s?.shortname || s?.name).filter(Boolean).join(', ');
    return { kind: 'reference', title: f.title, summary: f.headline?.summary, url: f.url_alias || f.url || `https://reliefweb.int/node/${id}`, key: `rw:${id}`, time: f.date?.original || f.date?.created || null, dateOnly: /T00:00:00/.test(f.date?.original || ''), timeKind: 'published', lang: f.language?.[0]?.code || null, facts: [['Written by', by], ['Report type', names(f.format)], ['Countries', names(f.country)], ['Added to ReliefWeb', f.date?.created ? f.date.created.slice(0, 10) : null]] };
  }) };
}
const reliefweb = {
  id: 'reliefweb', name: 'ReliefWeb reports (UN OCHA)', group: 'conflict',
  about: 'Situation reports from the UN, governments and aid groups on crises and disasters.',
  caveat: 'ReliefWeb republishes other organisations’ reports. Judge each one by who wrote it.',
  homepage: 'https://reliefweb.int/', hosts: ['api.reliefweb.int'], keys: ['RELIEFWEB_APPNAME'], accepts: ['topic', 'place', 'company'], when: (q) => newsWordings(q).length > 0 || Boolean(q.place?.country),
  async search(q, ctx) {
    const iso3 = q.type === 'place' && q.place?.level === 'country' ? countryByCode(q.place.country)?.iso3 : null; const words = iso3 ? [{ lang: null, text: null }] : newsWordings(q);
    const from = new Date(Date.now() - q.spanHours * 3600e3).toISOString().replace(/\.\d+Z$/, '+00:00');
    const ask = (w) => ctx.getJSON(`https://api.reliefweb.int/v2/reports?appname=${encodeURIComponent(ctx.getKey('RELIEFWEB_APPNAME'))}`, { method: 'POST', ttl: 900, headers: { 'content-type': 'application/json' }, signal: ctx.signal, body: JSON.stringify({
      ...(w.text ? { query: { value: w.exact ? `"${w.text}"` : w.text, operator: 'AND' } } : {}),
      filter: { operator: 'AND', conditions: [{ field: 'date.created', value: { from } }, ...(iso3 ? [{ field: 'country.iso3.exact', value: iso3.toLowerCase() }] : [])] },
      fields: { include: ['title', 'date.original', 'date.created', 'country.name', 'source.shortname', 'source.name', 'format.name', 'language.code', 'url_alias', 'headline.summary'] }, sort: ['date.created:desc'], preset: 'latest', limit: 50 }) }).catch((e) => { if (e.status === 403) throw new SourceError('ReliefWeb does not recognise this app name. It must be one they have approved.', 'blocked', 403); throw e; });
    const { ok, failed } = await settle(words.map((w) => ({ label: w.lang === 'es' ? 'The Spanish search' : 'The English search', run: () => ask(w) })));
    let total = 0; const items = []; for (const { value: r } of ok) { const p = parseReliefWeb(r.json); total = Math.max(total, p.total || 0); items.push(...p.rows.map((f) => makeItem(reliefweb, f, r))); }
    return { items: orFailed(dedupe(items).sort(byNewest), failed), total, note: joinNotes(failedNote(failed), total > 50 && `Showing the newest 50 of ${total.toLocaleString('en-US')}.`) };
  },
};

// ---------- UCDP ----------
// UCDP numbers countries its own way (the Gleditsch and Ward list). Replies are checked against the country name, so a wrong number cannot show another country's data.
const GW = { US: 2, CU: 40, HT: 41, DO: 42, JM: 51, MX: 70, GT: 90, HN: 91, SV: 92, NI: 93, CO: 100, VE: 101, EC: 130, PE: 135, BR: 140, BO: 145, CL: 155, AR: 160, UA: 369, RU: 365, GE: 372, AZ: 373, AM: 371, TR: 640, IQ: 645, EG: 651, SY: 652, LB: 660, JO: 663, IL: 666, SA: 670, YE: 678, IR: 630, AF: 700, PK: 770, IN: 750, BD: 771, LK: 780, MM: 775, TH: 800, PH: 840, ID: 850, CN: 710, ML: 432, BF: 439, NE: 436, NG: 475, CM: 471, TD: 483, CF: 482, CD: 490, UG: 500, KE: 501, TZ: 510, BI: 516, RW: 517, SO: 520, ET: 530, ER: 531, MZ: 541, SD: 625, SS: 626, LY: 620, TN: 616, DZ: 615, MA: 600 };
const VIOLENCE = { 1: 'Fighting that involves a government', 2: 'Fighting between armed groups', 3: 'Attacks on civilians' };
/** Monthly provisional releases, newest first. Each covers one month and appears about a month later. */
export const monthLabel = (v) => { const [y, , m] = v.split('.').map(Number); return new Date(Date.UTC(2000 + y, m - 1, 1)).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' }); };
export function ucdpMonths(now = new Date(), n = 4) { return Array.from({ length: n }, (_, i) => { const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1 - i, 1)); return `${d.getUTCFullYear() - 2000}.0.${d.getUTCMonth() + 1}`; }); }
export function parseUcdp(json, provisional = false) {
  if (!Array.isArray(json?.Result)) throw new SourceError('UCDP’s reply has no event list.', 'bad-data');
  return json.Result.filter((e) => e?.id != null).map((e) => {
    const n = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v)); const [best, low, high] = [n(e.best), n(e.low), n(e.high)]; const start = String(e.date_start || '').slice(0, 10) || null, end = String(e.date_end || '').slice(0, 10) || null; const where = cleanText(e.where_coordinates || e.adm_1 || e.country);
    return { country: String(e.country || ''), best, start, item: {
      kind: 'event', title: `${[e.side_a, e.side_b].filter(Boolean).map(cleanText).join(' and ') || 'Conflict event'}${where ? `, ${where}` : ''}`, summary: cleanText(e.source_headline), key: `ucdp:${e.id}`, url: 'https://ucdp.uu.se/', time: start, dateOnly: true, timeKind: 'occurred', lat: e.latitude, lon: e.longitude, approx: n(e.where_prec) > 1 ? 'Place is approximate' : null,
      facts: [['Type', VIOLENCE[e.type_of_violence]], ['Deaths, best estimate', best], ['Deaths, range', low != null && high != null && low !== high ? `${low} to ${high}` : null], ['Dates', end && end !== start ? `${start} to ${end}` : null], ['Country', e.country], ['Status', provisional ? 'Provisional' : 'Final']], caution: provisional ? 'Provisional. UCDP may still correct or remove this event.' : null,
    } };
  });
}
const ucdp = {
  id: 'ucdp', name: 'Conflict history (UCDP)', group: 'conflict',
  about: 'How much organised violence a country has seen, from a university count of events and deaths.',
  caveat: 'At least a month behind, so never use it for breaking news. Only deaths from organised violence are counted.',
  homepage: 'https://ucdp.uu.se/', hosts: ['ucdpapi.pcr.uu.se'], keys: ['UCDP_TOKEN'], accepts: ['place'], when: (q) => Boolean(GW[q.place?.country]), timeout: 60000,
  async search(q, ctx) {
    const cc = q.place.country; const country = countryByCode(cc); const now = new Date(); const yy = now.getUTCFullYear() - 2000;
    const page = async (version, extra = '', n = 0) => { const r = await ctx.getJSON(`https://ucdpapi.pcr.uu.se/api/gedevents/${version}?pagesize=1000&page=${n}&Country=${GW[cc]}${extra}`, { ttl: 86400 * 3, persist: true, timeout: 20000, headers: { 'x-ucdp-access-token': ctx.getKey('UCDP_TOKEN') }, signal: ctx.signal }); const pages = Number(r.json?.TotalPages) || 1; let rows = parseUcdp(r.json, version.includes('.0.'));
      // Replies stop at 1,000 rows in no promised order, so the far end is read too: the newest events must not be the ones left out.
      if (n === 0 && pages > 1) rows = rows.concat((await page(version, extra, pages - 1)).rows);
      return { r, version, rows, more: pages > 2 }; };
    const missing = (e) => { if ([400, 404].includes(e.status)) return null; throw e; }; const since = `&StartDate=${now.getUTCFullYear() - 3}-01-01`;
    // Version 26.1 holds the years up to 2025. Every month after that comes from the monthly releases.
    const yearly = await settle([{ label: 'The yearly data', run: async () => { const newer = await page(`${yy}.1`, since).catch(missing); return newer?.rows.length ? newer : page(`${yy - 1}.1`, since); } }]).catch((e) => ({ ok: [], failed: [{ label: 'The yearly data', error: e }] }));
    const from = yearly.ok[0]?.value.version === `${yy}.1` ? yy : yy - 1; const months = ucdpMonths(now, 24).filter((v) => Number(v.split('.')[0]) >= from);
    const monthly = await settle(months.map((v) => ({ label: monthLabel(v), v, run: () => page(v).catch(missing) }))).catch((e) => ({ ok: [], failed: [{ label: 'The monthly data', error: e }] }));
    const failed = [...yearly.failed, ...monthly.failed]; const absent = monthly.ok.filter((o) => !o.value).map((o) => monthLabel(o.v)).reverse();
    const got = [...yearly.ok, ...monthly.ok].map((o) => o.value).filter(Boolean); if (!got.length) throw failed[0]?.error || new SourceError('UCDP has not published data for these versions yet.', 'not-found');
    const mine = (r) => { const a = fold(r.country); return [country.name, ...(country.aka || [])].some((n) => a.startsWith(fold(n)) || fold(n) === a) || (r.item.lat != null && country.bbox && inBbox(Number(r.item.lat), Number(r.item.lon), country.bbox)); };
    const kept = got.flatMap((g) => g.rows.filter(mine).map((x) => ({ ...x, r: g.r }))); const wrong = got.reduce((n, g) => n + g.rows.length, 0) - kept.length; const rows = [...new Map(kept.map((x) => [x.item.key, x])).values()];
    if (wrong > rows.length) throw new SourceError('UCDP did not limit its reply to this country, so the figures cannot be trusted.', 'bad-data');
    const items = dedupe(rows.map((x) => makeItem(ucdp, x.item, x.r))).sort(byNewest); const deaths = rows.reduce((n, x) => n + (x.best || 0), 0); const newest = rows.map((x) => x.start).filter(Boolean).sort().at(-1);
    complete(items, failed.map((x) => `${x.label} failed: ${x.error.message}`), failed[0]?.error);
    return { items: items.slice(0, 200), total: items.length, note: joinNotes(items.length ? `${items.length.toLocaleString('en-US')} events since ${now.getUTCFullYear() - 3} with about ${deaths.toLocaleString('en-US')} deaths. Newest event: ${newest}.` : `No events of organised violence are recorded here since ${now.getUTCFullYear() - 3}. Recent weeks are not covered.`, got.some((g) => g.more) && 'There are more events than could be loaded, so these totals are too low.', wrong > 0 && `${wrong} rows for other places were left out.`, absent.length && `Not published yet, so not counted: ${absent.join(', ')}.`, failed.length && `Not loaded: ${failed.map((f) => f.label.replace(/^The/, 'the')).join(', ')}.`) };
  },
};

// ---------- Ukraine air-raid alerts ----------
const OBLAST = { 'Вінницька': 'Vinnytsia', 'Волинська': 'Volyn', 'Луганська': 'Luhansk', 'Дніпропетровська': 'Dnipropetrovsk', 'Донецька': 'Donetsk', 'Житомирська': 'Zhytomyr', 'Закарпатська': 'Zakarpattia', 'Запорізька': 'Zaporizhzhia', 'Івано-Франківська': 'Ivano-Frankivsk', 'Київська': 'Kyiv', 'Кіровоградська': 'Kirovohrad', 'Львівська': 'Lviv', 'Миколаївська': 'Mykolaiv', 'Одеська': 'Odesa', 'Полтавська': 'Poltava', 'Рівненська': 'Rivne', 'Сумська': 'Sumy', 'Тернопільська': 'Ternopil', 'Харківська': 'Kharkiv', 'Херсонська': 'Kherson', 'Хмельницька': 'Khmelnytskyi', 'Черкаська': 'Cherkasy', 'Чернігівська': 'Chernihiv', 'Чернівецька': 'Chernivtsi' };
export function regionName(uk) { const base = String(uk).replace(/\s*область$/, ''); if (OBLAST[base]) return `${OBLAST[base]} region`; if (/Київ/.test(uk)) return 'Kyiv city'; if (/Севастополь/.test(uk)) return 'Sevastopol'; if (/Крим/.test(uk)) return 'Crimea'; return uk; }
/** The service writes Kyiv wall-clock time without saying so. */
export function kyivISO(s) {
  const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/); if (!m) return null; const wall = `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}:${m[6]}`;
  const fmt = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Kyiv', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  for (const h of [2, 3]) { const t = Date.UTC(m[1], m[2] - 1, m[3], m[4] - h, m[5], m[6]); if (Number.isFinite(t) && fmt.format(t).replace(',', '') === wall) return new Date(t).toISOString(); }
  return null;
}
export function parseUkraineAlerts(json, now = Date.now()) {
  const states = json?.states; if (!states || typeof states !== 'object') throw new SourceError('Ukraine’s alert service sent something unexpected.', 'bad-data');
  const rows = Object.entries(states); if (rows.length < 20 || rows.some(([, v]) => typeof v?.alertnow !== 'boolean')) throw new SourceError('Ukraine’s alert service sent an incomplete list, so it cannot show whether it is calm.', 'bad-data');
  const asOf = kyivISO(json.cachedat); if (!asOf) throw new SourceError('Ukraine’s alert service did not say how old its list is.', 'bad-data');
  const age = (now - Date.parse(asOf)) / 1000; if (age > 600) throw new SourceError(`Ukraine’s alert list was last updated ${ageText(age)}, too old to rely on.`, 'bad-data');
  return { asOf, regions: rows.length, active: rows.filter(([, v]) => v.alertnow).map(([k, v]) => ({ region: regionName(k), original: k, since: kyivISO(v.changed) })) };
}
const uaAlerts = {
  id: 'ukraine-alerts', name: 'Air-raid alerts in Ukraine', group: 'conflict',
  about: 'Which regions of Ukraine have an air-raid alert on right now.',
  caveat: 'A copy run by volunteers, not the official service. An alert warns of a threat and does not mean something was hit.',
  homepage: 'https://ubilling.net.ua/aerialalerts/', hosts: ['ubilling.net.ua'], accepts: ['place', 'topic'], when: (q) => q.place?.country === 'UA',
  async search(q, ctx) {
    const r = await ctx.getJSON('https://ubilling.net.ua/aerialalerts/', { ttl: 30, staleFor: 0, timeout: 25000, signal: ctx.signal }); const { asOf, regions, active } = parseUkraineAlerts(r.json);
    const items = active.map((a) => { const old = a.since && Date.now() - Date.parse(a.since) > 30 * 864e5; return makeItem(uaAlerts, { kind: 'alert', title: `Air-raid alert on: ${a.region}`, key: `ua:${a.original}`, url: 'https://alerts.in.ua/en', time: a.since, timeKind: 'issued', severity: old ? 'info' : 'warning', facts: [['Region', a.original], ['On for', a.since ? ageText((Date.now() - Date.parse(a.since)) / 1000)?.replace(' ago', '') : null]], caution: old ? 'This alert has been on without a break for a long time, so it says little about today.' : null }, r); }).sort(byNewest);
    return { items, note: `${active.length ? `Alerts are on in ${active.length} of ${regions} regions` : `No alert is on in the ${regions} regions listed`} as of ${asOf.slice(11, 16)} UTC.` };
  },
};

export default [reliefweb, ucdp, uaAlerts];
