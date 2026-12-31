// A small market panel: exchange rates and oil. Daily figures, not live prices.
import { defineKey } from '../config.js';
import { HOST_PACING, SourceError } from '../fetcher.js';
import { makeItem } from '../item.js';
import { fmtDate } from './sanctions.js';

HOST_PACING['api.frankfurter.dev'] = 500;       // no published limit
HOST_PACING['api.eia.gov'] = 800;               // 5,000 an hour
HOST_PACING['api.stlouisfed.org'] = 600;        // 120 a minute
defineKey('EIA_KEY', { label: 'US Energy Information Administration', signup: 'https://www.eia.gov/opendata/register.php', gives: 'Daily Brent and WTI oil prices.' });
defineKey('FRED_KEY', { label: 'FRED (St. Louis Fed)', signup: 'https://fredaccount.stlouisfed.org/apikeys', gives: 'The same daily oil prices, used if there is no EIA key. This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis.' });

const CURRENCIES = { EUR: 'Euro', GBP: 'British pound', JPY: 'Japanese yen', CNY: 'Chinese yuan', MXN: 'Mexican peso', BRL: 'Brazilian real', CAD: 'Canadian dollar', CHF: 'Swiss franc', ILS: 'Israeli shekel', INR: 'Indian rupee', KRW: 'South Korean won', TRY: 'Turkish lira', PLN: 'Polish zloty' };
const NO_RATE = { CU: 'Cuban peso', VE: 'Venezuelan bolivar', RU: 'Russian rouble', IR: 'Iranian rial', UA: 'Ukrainian hryvnia', TW: 'Taiwan dollar', NI: 'Nicaraguan cordoba', SY: 'Syrian pound' };
const LOCAL = { CA: 'CAD', CH: 'CHF', IL: 'ILS', IN: 'INR', KR: 'KRW', TR: 'TRY', PL: 'PLN', MX: 'MXN', BR: 'BRL' };
const start = (days) => new Date(Date.now() - days * 864e5).toISOString().slice(0, 10);
const signed = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}%`;
const change = (now, then) => (then ? ((now - then) / then) * 100 : null);
/** Newest point, the one before it, and the last one at least `days` older than the newest. */
export function summarise(points, days = 7) {
  const p = points.filter(([d, v]) => /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(v)).sort((a, b) => a[0].localeCompare(b[0])); if (!p.length) return null;
  const last = p.at(-1); const edge = new Date(Date.parse(last[0]) - days * 864e5).toISOString().slice(0, 10);
  return { date: last[0], value: last[1], prev: p.at(-2) || null, week: p.filter(([d]) => d <= edge).at(-1) || null };
}
export function parseRates(json, c, meta, codes) {
  if (!json?.rates || typeof json.rates !== 'object') throw new SourceError('The exchange rate service replied in an unexpected format.', 'bad-data');
  return codes.map((code) => {
    const s = summarise(Object.entries(json.rates).map(([d, r]) => [d, Number(r?.[code] ?? NaN)])); if (!s) return null; const week = s.week && change(s.value, s.week[1]);
    const show = (v) => (v >= 20 ? v.toFixed(2) : v.toFixed(4));
    return makeItem(c, { kind: 'metric', key: `fx:${code}`, title: `1 US dollar = ${show(s.value)} ${CURRENCIES[code] ? `${code} (${CURRENCIES[code]})` : code}`, summary: week == null ? '' : `${signed(week)} against ${fmtDate(s.week[0])}.${Math.abs(week) >= 0.05 ? ` The dollar buys ${week > 0 ? 'more' : 'less'}.` : ''}`, url: 'https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html', time: s.date, timeKind: 'published', outletName: 'European Central Bank, via Frankfurter', outletUrl: 'https://frankfurter.dev', facts: [['Rate', show(s.value)], ['Week earlier', s.week ? `${show(s.week[1])} (${fmtDate(s.week[0])})` : ''], ['Rate date', fmtDate(s.date)]] }, meta);
  }).filter(Boolean);
}
const OILS = [['Brent', 'RBRTE', 'DCOILBRENTEU'], ['WTI', 'RWTC', 'DCOILWTICO']];
export function oilItem(name, points, source, c, meta) {
  const s = summarise(points); if (!s) throw new SourceError(`${source.name} sent no ${name} prices.`, 'bad-data'); const week = s.week && change(s.value, s.week[1]);
  return makeItem(c, { kind: 'metric', key: `oil:${name}`, title: `${name} crude oil: $${s.value.toFixed(2)} a barrel`, summary: week == null ? '' : `${signed(week)} against ${fmtDate(s.week[0])}.`, url: source.url, time: s.date, timeKind: 'observed', outletName: source.name, outletUrl: source.site, facts: [['Price', `$${s.value.toFixed(2)}`], ['Day before', s.prev ? `$${s.prev[1].toFixed(2)} (${fmtDate(s.prev[0])})` : ''], ['Week earlier', s.week ? `$${s.week[1].toFixed(2)} (${fmtDate(s.week[0])})` : ''], ['Price date', fmtDate(s.date)]], caution: 'Spot price from a past trading day. It can be a week old.' }, meta);
}
export function parseEIA(json, series) { const rows = json?.response?.data; if (!Array.isArray(rows)) throw new SourceError('The energy agency replied in an unexpected format.', 'bad-data'); return rows.filter((r) => r.series === series && r.value != null && r.value !== '').map((r) => [r.period, Number(r.value)]); }
export function parseFRED(json) { if (!Array.isArray(json?.observations)) throw new SourceError('FRED replied in an unexpected format.', 'bad-data'); return json.observations.filter((o) => o.value !== '.' && o.value !== '').map((o) => [o.date, Number(o.value)]); }
const FRED_NOTICE = 'This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis.';
async function oil(c, ctx) {
  const eia = ctx.getKey('EIA_KEY'); const fred = ctx.getKey('FRED_KEY'); if (!eia && !fred) return { items: [], note: 'Add a free EIA or FRED key in Settings to see oil prices.' };
  const viaEIA = async () => { const u = new URLSearchParams({ api_key: eia, frequency: 'daily', 'data[0]': 'value', start: start(30), 'sort[0][column]': 'period', 'sort[0][direction]': 'desc', length: '100' }); for (const [, id] of OILS) u.append('facets[series][]', id); const r = await ctx.getJSON(`https://api.eia.gov/v2/petroleum/pri/spt/data/?${u}`, { ttl: 3600 }); return OILS.map(([name, id]) => oilItem(name, parseEIA(r.json, id), { name: 'US Energy Information Administration', site: 'https://www.eia.gov', url: 'https://www.eia.gov/dnav/pet/pet_pri_spt_s1_d.htm' }, c, r)); };
  const viaFRED = () => Promise.all(OILS.map(async ([name, , id]) => { const r = await ctx.getJSON(`https://api.stlouisfed.org/fred/series/observations?${new URLSearchParams({ series_id: id, api_key: fred, file_type: 'json', observation_start: start(30), sort_order: 'desc', limit: '40' })}`, { ttl: 3600 }); return oilItem(name, parseFRED(r.json), { name: 'FRED, Federal Reserve Bank of St. Louis', site: 'https://fred.stlouisfed.org', url: `https://fred.stlouisfed.org/series/${id}` }, c, r); }));
  const fromFRED = async () => ({ items: await viaFRED(), note: FRED_NOTICE });
  if (!eia) return fromFRED();
  try { return { items: await viaEIA() }; } catch (e) { if (fred) return fromFRED(); throw e; }
}
const market = {
  id: 'market', name: 'Exchange rates and oil', group: 'market', about: 'Are the dollar and oil prices moving with events?',
  caveat: 'Daily figures from past trading days. Prices also move for reasons unrelated to the news.',
  homepage: 'https://frankfurter.dev', hosts: ['api.frankfurter.dev', 'api.eia.gov', 'api.stlouisfed.org'], accepts: [], panelTitle: 'Dollar and oil', panelTtl: 3600,
  async panel(desk, ctx) {
    const here = desk?.countries || []; const codes = [...new Set([...here.map((c) => LOCAL[c]).filter(Boolean), 'EUR', 'GBP', 'MXN', 'CNY', 'JPY'])].slice(0, 7);
    const [fx, crude] = await Promise.allSettled([ctx.getJSON(`https://api.frankfurter.dev/v1/${start(21)}..?${new URLSearchParams({ base: 'USD', symbols: codes.join(',') })}`, { ttl: 3600 }).then((r) => parseRates(r.json, market, r, codes)), oil(market, ctx)]);
    if (fx.reason && (crude.reason || !crude.value.items.length)) throw fx.reason;
    const notes = here.map((c) => NO_RATE[c]).filter(Boolean).map((n) => `The European Central Bank publishes no rate for the ${n}, so it is not shown.`);
    if (fx.reason) notes.push(`Exchange rates could not be loaded: ${fx.reason.message}`); if (crude.reason) notes.push(`Oil prices could not be loaded: ${crude.reason.message}`); if (crude.value?.note) notes.push(crude.value.note);
    return { items: [...(crude.value?.items || []), ...(fx.value || [])], note: notes.join(' ') || null };
  },
};
export default [market];
