// Public figures: the offices they hold or held. Family, home address and phone details are never requested or shown.
import { HOST_PACING, SourceError } from '../fetcher.js';
import { contactHeaders } from './news.js';
import { makeItem } from '../item.js';
import { fmtDate, loadList, nameScore, nameTokens, wordLikeness } from './sanctions.js';

HOST_PACING['www.wikidata.org'] = 1500; // Wikimedia asks for slow, one-at-a-time requests

const arr = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
const WD = 'https://www.wikidata.org/w/api.php?';
const today = () => new Date().toISOString().slice(0, 10);

// ---------- Wikidata ----------
/** Wikidata dates carry a precision: 11 is a day, 10 a month, 9 a year. Less exact dates are not shown as exact. */
export function wikiDate(v) {
  const m = String(v?.time || '').match(/^([+-])(\d{4,})-(\d{2})-(\d{2})/); if (!m || m[1] === '-') return null;
  const year = m[2].replace(/^0+(?=\d{4})/, '');
  if (v.precision >= 11) return { iso: `${year}-${m[3]}-${m[4]}`, text: fmtDate(`${year}-${m[3]}-${m[4]}`) };
  if (v.precision === 10) return { iso: `${year}-${m[3]}`, text: fmtDate(`${year}-${m[3]}-01`).replace(/^1 /, '') };
  return v.precision === 9 ? { iso: year, text: year } : null;
}
const value = (snak) => snak?.datavalue?.value; const claims = (e, p) => arr(e.claims?.[p]).filter((c) => c.rank !== 'deprecated');
const idsOf = (e, p) => claims(e, p).map((c) => value(c.mainsnak)?.id).filter(Boolean);
export const isHuman = (e) => idsOf(e, 'P31').includes('Q5');
export function offices(e) {
  return claims(e, 'P39').map((c) => ({ id: value(c.mainsnak)?.id, of: arr(c.qualifiers?.P642).map((s) => value(s)?.id).filter(Boolean)[0] || null, from: wikiDate(value(arr(c.qualifiers?.P580)[0])), to: wikiDate(value(arr(c.qualifiers?.P582)[0])), ended: Boolean(c.qualifiers?.P582), sourced: arr(c.references).some((r) => Object.keys(r.snaks || {}).some((p) => p !== 'P143')) })) // P143 = copied from a Wikipedia
    .filter((o) => o.id).sort((a, b) => (a.ended ? 1 : 0) - (b.ended ? 1 : 0) || String(b.from?.iso || '').localeCompare(String(a.from?.iso || '')));
}
export const neededLabels = (list) => [...new Set(list.flatMap((e) => [...offices(e).slice(0, 8).flatMap((o) => [o.id, o.of]), ...idsOf(e, 'P27').slice(0, 3), ...idsOf(e, 'P102').slice(0, 3), ...idsOf(e, 'P106').slice(0, 4)]).filter(Boolean))].slice(0, 50);
export function personItem(e, name, labels, c, meta) {
  const L = (id) => labels[id] || null; const label = e.labels?.en?.value || e.labels?.mul?.value || Object.values(e.labels || {})[0]?.value || e.id; const list = offices(e); const now = list.filter((o) => !o.ended); const past = list.filter((o) => o.ended);
  const say = (o) => { const t = L(o.id); return t && `${t}${o.of && L(o.of) ? ` (${L(o.of)})` : ''}${o.from || o.to ? `, ${o.from ? `from ${o.from.text}` : ''}${o.from && o.to ? ' ' : ''}${o.to ? `until ${o.to.text}` : ''}` : ''}${o.sourced ? '' : ' [no source given]'}`; };
  const names = [label, ...arr(e.aliases?.en).map((a) => a.value)]; const score = Math.max(...names.map((n) => nameScore(name, n))); const wiki = e.sitelinks?.enwiki?.title; const died = wikiDate(value(claims(e, 'P570')[0]?.mainsnak)); const born = wikiDate(value(claims(e, 'P569')[0]?.mainsnak));
  return makeItem(c, {
    kind: 'match', key: `wd:${e.id}`, score, title: `Possible match: ${label}`, summary: e.descriptions?.en?.value || '', url: `https://www.wikidata.org/wiki/${e.id}`, time: e.modified, timeKind: 'updated', outletName: 'Wikidata', outletUrl: 'https://www.wikidata.org',
    facts: [['Offices with no end date', now.slice(0, 5).map(say).filter(Boolean).join('; ')], ['Past offices', past.slice(0, 4).map(say).filter(Boolean).join('; ')], ['Country', idsOf(e, 'P27').slice(0, 3).map(L).filter(Boolean).join(', ')], ['Party', idsOf(e, 'P102').slice(0, 3).map(L).filter(Boolean).join(', ')], ['Known as', idsOf(e, 'P106').slice(0, 4).map(L).filter(Boolean).join(', ')], ['Born', born?.text], ['Died', died?.text], ['Wikidata number', e.id]],
    caution: 'Volunteers edit this record. An office may have ended without being updated here, so confirm it with an official source.', links: wiki ? [{ label: 'Wikipedia article', url: `https://en.wikipedia.org/wiki/${encodeURIComponent(wiki.replaceAll(' ', '_'))}` }] : [],
  }, meta);
}
/** Public figures only: a person counts when an office is on record or an encyclopedia article exists. */
export const isPublicFigure = (e) => isHuman(e) && (claims(e, 'P39').length > 0 || Object.keys(e.sitelinks || {}).some((k) => /wiki$/.test(k) && !/^(commons|species|data)/.test(k)));
const ask = async (ctx, params, ttl = 21600) => { const r = await ctx.getJSON(WD + new URLSearchParams({ format: 'json', ...params }), { ttl, maxBytes: 30_000_000, headers: contactHeaders(ctx) }); if (r.json?.error) throw new SourceError(r.json.error.code === 'maxlag' ? 'Wikidata is busy. Try again in a minute.' : 'Wikidata refused the request.', r.json.error.code === 'maxlag' ? 'rate-limited' : 'error'); return r; };
const wikidata = {
  id: 'wikidata', name: 'Wikidata public figures', group: 'people', about: 'Who is this public figure, and which offices do they hold or have they held?',
  caveat: 'Edited by volunteers. Recent changes of office can be missing or wrong.', homepage: 'https://www.wikidata.org', hosts: ['www.wikidata.org'], accepts: ['person'],
  async search(q, ctx) {
    const name = String(q.ids?.name || q.text).trim();
    const found = await ask(ctx, { action: 'wbsearchentities', search: name, language: 'en', uselang: 'en', type: 'item', limit: '10' }); if (!Array.isArray(found.json.search)) throw new SourceError('Wikidata replied in an unexpected format.', 'bad-data');
    const ids = found.json.search.map((s) => s.id).filter((i) => /^Q\d+$/.test(i)); if (!ids.length) return { items: [], note: 'Wikidata has no entry that starts with this name. Try another spelling.' };
    const got = await ask(ctx, { action: 'wbgetentities', ids: ids.join('|'), props: 'labels|aliases|descriptions|claims|sitelinks|info', languages: 'en|es|mul' }); if (!got.json.entities) throw new SourceError('Wikidata replied in an unexpected format.', 'bad-data');
    const people = ids.map((i) => got.json.entities[i]).filter((e) => e && isPublicFigure(e)); const want = neededLabels(people); let labels = {}; let note = '';
    if (want.length) { try { const l = await ask(ctx, { action: 'wbgetentities', ids: want.join('|'), props: 'labels', languages: 'en|es|mul' }); labels = Object.fromEntries(Object.values(l.json.entities || {}).map((e) => [e.id, e.labels?.en?.value || e.labels?.mul?.value || e.labels?.es?.value])); } catch (e) { note = `Office names could not be loaded: ${e.message}`; } }
    const items = people.map((e) => personItem(e, name, labels, wikidata, got)).sort((a, b) => b.score - a.score);
    return { items, note: note || (items.length ? null : 'Wikidata has entries with this name, but none is a public figure.') };
  },
};

// ---------- members of the US Congress ----------
const PARTY = { Democrat: 'Democrat', Republican: 'Republican', Independent: 'Independent' };
export function parseLegislators(json) {
  if (!Array.isArray(json) || !json[0]?.id?.bioguide) throw new SourceError('The list of members is in an unexpected format.', 'bad-data');
  return json.map((m) => { const t = arr(m.terms).at(-1) || {}; return { id: m.id.bioguide, name: m.name?.official_full || [m.name?.first, m.name?.last].filter(Boolean).join(' '), nick: m.name?.nickname || null, first: m.name?.first || '', last: m.name?.last || '', born: m.bio?.birthday || null, chamber: t.type === 'sen' ? 'Senate' : 'House', state: t.state, district: t.type === 'rep' ? t.district : null, party: PARTY[t.party] || t.party || null, start: t.start || null, end: t.end || null, since: arr(m.terms)[0]?.start || null, url: t.url || null }; });
}
export function findMembers(list, name) {
  const words = nameTokens(name); if (!words.length) return [];
  return list.map((m) => {
    const forms = [m.name, `${m.first} ${m.last}`, m.nick && `${m.nick} ${m.last}`].filter(Boolean); let score = Math.max(...forms.map((f) => nameScore(name, f)));
    if (words.length === 1 && nameTokens(m.last).some((w) => wordLikeness(words[0], w) === 1)) score = Math.max(score, 0.6);
    return { m, score };
  }).filter((x) => x.score >= 0.6).sort((a, b) => b.score - a.score);
}
const MEMBERS = {
  id: 'us-congress-members', label: 'the list of members of Congress', ttl: 24 * 3600, timeout: 30000, maxBytes: 20_000_000,
  async download(ctx, o) { const r = await ctx.getJSON('https://raw.githubusercontent.com/unitedstates/congress-legislators/gh-pages/legislators-current.json', o); return { records: parseLegislators(r.json), listDate: null }; },
};
export function memberItem({ m, score }, c, list, now = today()) {
  const over = m.end && m.end <= now; const seat = m.chamber === 'Senate' ? `Senator for ${m.state}` : `Representative for ${m.state}${m.district ? `, district ${m.district}` : ' (whole state)'}`;
  return makeItem(c, {
    kind: 'match', key: `cong:${m.id}`, score, title: `Possible match: ${m.name}`, summary: `${over ? 'Last known seat' : 'US'}${over ? ': ' : ' '}${seat}${m.party ? `, ${m.party}` : ''}.`, url: `https://bioguide.congress.gov/search/bio/${m.id}`, time: m.start, timeKind: 'effective', outletName: 'Congressional Biographical Directory', outletUrl: 'https://bioguide.congress.gov',
    facts: [['Chamber', m.chamber], ['State', m.state], ['District', m.district || ''], ['Party', m.party], ['Term', `${fmtDate(m.start)} to ${fmtDate(m.end)}`], ['First elected term began', fmtDate(m.since)], ['Born', fmtDate(m.born)]],
    caution: over ? `This term ended on ${fmtDate(m.end)}. Check whether the seat has changed hands.` : m.end && (Date.parse(m.end) - Date.parse(now)) / 864e5 < 45 ? `This term ends on ${fmtDate(m.end)}. Check who holds the seat after that.` : 'Members can share a surname. Compare the state and chamber.', links: m.url ? [{ label: 'Official website', url: m.url }] : [],
  }, list);
}
const members = {
  id: 'us-congress-members', name: 'Members of the US Congress', group: 'people', timeout: 40000, about: 'Is this person in Congress now, and for which seat?',
  caveat: 'Kept by volunteers from official records. Changes after an election or resignation can take some days.', homepage: 'https://github.com/unitedstates/congress-legislators', hosts: ['raw.githubusercontent.com'], accepts: ['person'],
  async search(q, ctx) {
    const list = await loadList(MEMBERS, ctx); const hits = findMembers(list.records, String(q.ids?.name || q.text));
    return { items: hits.slice(0, 12).map((h) => memberItem(h, members, list)), total: hits.length, stale: list.stale, note: `${hits.length ? '' : 'No current member has this name. Former members are not included. '}List downloaded ${fmtDate(list.fetchedAt)}.${list.stale ? ' It could not be refreshed.' : ''}` };
  },
};
export default [wikidata, members];
