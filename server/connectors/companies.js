// Companies: filings, legal identity, federal money, foreign agents, lobbying and campaign finance.
import zlib from 'node:zlib';
import { defineKey } from '../config.js';
import { HOST_PACING, SourceError, USER_AGENT, parseXML, complete } from '../fetcher.js';
import { makeItem } from '../item.js';
import { countryByCode } from '../places.js';
import { cleanText, fold } from '../util.js';
import { buildIndex, fmtDate, keywords, loadList, matchList, nameScore, nf } from './sanctions.js';

for (const h of ['www.sec.gov', 'data.sec.gov', 'efts.sec.gov']) HOST_PACING[h] = 400; // SEC allows 10 a second in total
HOST_PACING['api.gleif.org'] = 1000;                          // 60 a minute
HOST_PACING['api.usaspending.gov'] = 500;                     // no published limit
HOST_PACING['api.company-information.service.gov.uk'] = 500;  // 600 in 5 minutes
HOST_PACING['lda.gov'] = 4100;                                // 15 a minute without a key
HOST_PACING['api.open.fec.gov'] = 3700;                       // 1,000 an hour
defineKey('COMPANIES_HOUSE_KEY', { label: 'UK Companies House', signup: 'https://developer.company-information.service.gov.uk', gives: 'UK company records and director names.' });

const arr = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
const iso = (daysBack = 0) => new Date(Date.now() - daysBack * 864e5).toISOString().slice(0, 10);
const byTime = (a, b) => String(b.time || '').localeCompare(String(a.time || ''));
const need = (json, field, who) => { if (!Array.isArray(json?.[field])) throw new SourceError(`${who} replied in an unexpected format.`, 'bad-data'); return json[field]; };
export const usd = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? '' : `$${nf(Math.round(Number(v)))}`);
const nameOf = (q) => String(q.ids?.name || q.text || '').trim();
const quoted = (s) => `"${String(s).replace(/["“”]/g, ' ').replace(/\s+/g, ' ').trim()}"`;
const place = (code) => countryByCode(code)?.name || code || '';
const DIFFERENT = 'The name here is not the same as your search. Check that it is the same organisation.';
async function several(jobs) {
  const done = await Promise.allSettled(jobs.map(([, p]) => p));
  if (done.every((d) => d.status === 'rejected')) throw done[0].reason;
  return { cause: done.find((d) => d.status === 'rejected')?.reason, ok: done.map((d) => (d.status === 'fulfilled' ? d.value : null)), missing: done.map((d, i) => (d.status === 'rejected' ? `${jobs[i][0]} could not be loaded: ${d.reason?.message || 'unknown problem.'}` : '')).filter(Boolean) };
}

// ---------- SEC EDGAR ----------
const FORMS = { '8-K': 'Report of a major event', '10-K': 'Annual report', '10-Q': 'Quarterly report', '6-K': 'Report by a foreign company', '20-F': 'Annual report by a foreign company', '4': 'Insider trade', '3': 'Insider’s first holdings report', 'SCHEDULE 13D': 'Stake over 5%, active holder', 'SC 13D': 'Stake over 5%, active holder', 'SCHEDULE 13G': 'Stake over 5%, passive holder', 'SC 13G': 'Stake over 5%, passive holder', 'S-1': 'Share offering registration', 'DEF 14A': 'Shareholder meeting document', '424B5': 'Share or bond offering', '144': 'Notice of a planned insider sale', SD: 'Special disclosure', 'NT 10-K': 'Notice that the annual report is late', 'NT 10-Q': 'Notice that the quarterly report is late' };
const ITEMS = { '1.01': 'major agreement signed', '1.02': 'major agreement ended', '1.03': 'bankruptcy', '1.05': 'major cyber incident', '2.01': 'purchase or sale of a business', '2.02': 'financial results', '2.05': 'closures or layoffs', '2.06': 'major write-down', '3.01': 'delisting notice', '4.01': 'change of auditor', '4.02': 'past accounts can no longer be relied on', '5.01': 'change of control', '5.02': 'change of director or officer', '7.01': 'public disclosure', '8.01': 'other event' };
const formText = (f) => { const base = String(f || '').replace(/\/A$/, ''); return [f, FORMS[base], /\/A$/.test(f || '') ? 'amended' : ''].filter(Boolean).join(', '); };
const itemText = (items) => arr(typeof items === 'string' ? items.split(',') : items).map((i) => ITEMS[String(i).trim()]).filter(Boolean).join('; ');
function secOptions(ctx) {
  const email = ctx.getKey('CONTACT_EMAIL');
  if (!/^[^\s@<>()"']+@[^\s@<>()"']+\.[a-z]{2,}$/i.test(email)) throw new SourceError('The contact email in Settings is not a valid address. The SEC needs one.', 'bad-input');
  return { headers: { 'user-agent': `${USER_AGENT.split(' ')[0]} ${email}` }, redirect: 'error', ttl: 900 }; // no redirects, so the address reaches sec.gov only
}
export function findTickers(json, name) {
  const rows = Object.values(json || {}); if (!rows.length || !rows[0]?.cik_str) throw new SourceError('The SEC company list is in an unexpected format.', 'bad-data');
  const asTicker = String(name).trim().toUpperCase(); const seen = new Set();
  return rows.map((r) => ({ cik: Number(r.cik_str), ticker: r.ticker, title: r.title, score: r.ticker === asTicker ? 1 : nameScore(name, r.title) })).filter((r) => r.score >= 0.7).sort((a, b) => b.score - a.score).filter((r) => !seen.has(r.cik) && seen.add(r.cik));
}
export function parseSubmissions(json, c, meta, limit = 15) {
  const r = json?.filings?.recent; if (!r || !Array.isArray(r.accessionNumber)) throw new SourceError('The SEC filing list is in an unexpected format.', 'bad-data');
  const cik = Number(json.cik); const tick = arr(json.tickers).join(', ');
  const profile = makeItem(c, {
    kind: 'reference', key: `cik:${cik}`, title: `${json.name}${tick ? ` (${tick})` : ''}`, summary: json.sicDescription ? `Files with the SEC. Line of business: ${json.sicDescription}.` : 'Files with the SEC.', url: `https://www.sec.gov/edgar/browse/?CIK=${cik}`, time: r.filingDate[0], timeKind: 'filed', outletName: 'SEC EDGAR', outletUrl: 'https://www.sec.gov',
    facts: [['Exchange', arr(json.exchanges).filter(Boolean).join(', ')], ['Registered in', json.stateOfIncorporationDescription || json.stateOfIncorporation], ['SEC number (CIK)', cik], ['Former names', arr(json.formerNames).map((f) => f.name).slice(0, 4).join('; ')], ['Latest filing', `${formText(r.form[0])} on ${fmtDate(r.filingDate[0])}`]],
  }, meta);
  const filings = r.accessionNumber.slice(0, limit).map((a, i) => makeItem(c, {
    kind: 'record', key: `sec:${a}`, title: `${json.name}: ${formText(r.form[i])}`, summary: [itemText(r.items?.[i]) && `About: ${itemText(r.items[i])}.`, r.primaryDocDescription?.[i] !== r.form[i] ? r.primaryDocDescription?.[i] : ''].filter(Boolean).join(' '),
    url: `https://www.sec.gov/Archives/edgar/data/${cik}/${a.replaceAll('-', '')}/${r.primaryDocument?.[i] || ''}`, time: r.acceptanceDateTime?.[i] || r.filingDate[i], timeKind: 'filed', outletName: 'SEC EDGAR', outletUrl: 'https://www.sec.gov',
    facts: [['Form', formText(r.form[i])], ['Filed', fmtDate(r.filingDate[i])], ['Event or period date', fmtDate(r.reportDate?.[i])], ['Filing number', a]],
  }, meta));
  return { profile, filings };
}
export function parseFullText(json, c, meta) {
  const hits = json?.hits?.hits; if (!Array.isArray(hits)) throw new SourceError('SEC text search replied in an unexpected format.', 'bad-data');
  return {
    total: json.hits.total?.value ?? null, capped: json.hits.total?.relation === 'gte',
    items: hits.map((h) => {
      const s = h._source || {}; const [adsh, file] = String(h._id).split(':'); const cik = Number(arr(s.ciks)[0]); const who = String(arr(s.display_names)[0] || '').replace(/\s*\(CIK \d+\)/, '').replace(/\s+/g, ' ').trim();
      return makeItem(c, {
        kind: 'record', key: `sec:${adsh}`, title: `${who || 'Unnamed filer'}: ${formText(s.form || s.file_type)}`, summary: [itemText(s.items) && `About: ${itemText(s.items)}.`, s.file_description && `The words appear in: ${s.file_description}.`].filter(Boolean).join(' '),
        url: cik && file ? `https://www.sec.gov/Archives/edgar/data/${cik}/${adsh.replaceAll('-', '')}/${file}` : null, time: s.file_date, timeKind: 'filed', outletName: 'SEC EDGAR', outletUrl: 'https://www.sec.gov',
        facts: [['Form', formText(s.form || s.file_type)], ['Filed', fmtDate(s.file_date)], ['Period or event date', fmtDate(s.period_ending)], ['Filers', arr(s.display_names).slice(0, 4).join('; ')], ['Filing number', adsh]],
      }, meta);
    }),
  };
}
const edgar = {
  id: 'sec-edgar', name: 'SEC company filings', group: 'company', keys: ['CONTACT_EMAIL'], about: 'What has this US-listed company told investors? Which filings mention this subject?',
  caveat: 'Covers companies that file with the SEC. Most private firms do not. Your contact email goes to sec.gov with each request.',
  homepage: 'https://www.sec.gov/edgar/search/', hosts: ['www.sec.gov', 'data.sec.gov', 'efts.sec.gov'], accepts: ['company', 'topic'],
  async search(q, ctx) {
    const o = secOptions(ctx); const name = nameOf(q); const from = iso(Math.max(365, Math.ceil((q.spanHours || 72) / 24)));
    const main = keywords(name); const phrase = q.type === 'company' ? quoted(name) : main.split(' ').length <= 2 ? quoted(main) : main;
    const text = ctx.getJSON(`https://efts.sec.gov/LATEST/search-index?${new URLSearchParams({ q: phrase, dateRange: 'custom', startdt: from, enddt: iso(), from: '0' })}`, o).then((r) => parseFullText(r.json, edgar, r));
    const own = q.type !== 'company' ? null : ctx.getJSON('https://www.sec.gov/files/company_tickers.json', { ...o, ttl: 86400, persist: true }).then(async (r) => {
      const found = findTickers(r.json, name).slice(0, 2); const got = await Promise.all(found.map((f) => ctx.getJSON(`https://data.sec.gov/submissions/CIK${String(f.cik).padStart(10, '0')}.json`, o).then((s) => ({ f, ...parseSubmissions(s.json, edgar, s) }))));
      return got.map((g) => { if (g.f.score < 0.9) g.profile.caution = DIFFERENT; return g; });
    });
    const { ok, missing, cause } = await several([['Text search', text], ...(own ? [['The company’s own filings', own]] : [])]); const [ft, mine] = ok;
    const items = new Map(); const put = (list) => { for (const i of list) if (!items.has(i.id)) items.set(i.id, i); };
    for (const g of mine || []) put([g.profile, ...g.filings]); if (ft) put(ft.items);
    const shown = [...items.values()].slice(0, 60); const inText = new Set((ft?.items || []).map((i) => i.id)); const matched = shown.filter((i) => inText.has(i.id)).length;
    complete(shown, missing, cause);
    return { items: shown, total: ft?.total ?? null, note: [mine && !mine.length ? 'No listed company has a close name. Showing filings that mention it.' : '', ft ? `Text search covers filings since ${fmtDate(from)}. ${ft.total > matched ? `Showing ${matched} of ${ft.capped ? 'at least ' : ''}${nf(ft.total)} matches.` : ''}` : '', ...missing].filter(Boolean).join(' ') };
  },
};

// ---------- GLEIF ----------
const REG_STATUS = { ISSUED: 'Current', LAPSED: 'Lapsed (not renewed)', RETIRED: 'Retired (entity no longer exists)', MERGED: 'Merged into another entity', DUPLICATE: 'Duplicate record', ANNULLED: 'Annulled as an error', PENDING_TRANSFER: 'Being transferred', PENDING_ARCHIVAL: 'Being transferred' };
export function parseLEI(d, c, meta, { match = null, extra = [] } = {}) {
  const e = d?.attributes?.entity; const r = d?.attributes?.registration || {}; if (!e?.legalName?.name) throw new SourceError('GLEIF replied in an unexpected format.', 'bad-data');
  const score = match ? nameScore(match, e.legalName.name) : null; const status = REG_STATUS[r.status] || r.status;
  return makeItem(c, {
    kind: match ? 'match' : 'record', key: `lei:${d.id}`, score, title: match ? `Possible match: ${e.legalName.name}` : e.legalName.name, url: `https://search.gleif.org/#/record/${d.id}`, time: r.lastUpdateDate, timeKind: 'updated', outletName: 'GLEIF', outletUrl: 'https://www.gleif.org',
    facts: [['LEI', d.id], ['Entity status', { ACTIVE: 'Active', INACTIVE: 'Inactive' }[e.status] || e.status], ['Record status', status], ['Country', place(e.legalAddress?.country)], ['Legal address', [...arr(e.legalAddress?.addressLines), e.legalAddress?.city].filter(Boolean).join(', ')], ['Head office', [e.headquartersAddress?.city, place(e.headquartersAddress?.country)].filter(Boolean).join(', ')], ['Jurisdiction', e.jurisdiction], ['Local registration number', e.registeredAs], ['Other names', arr(e.otherNames).map((n) => n.name).slice(0, 4).join('; ')], ...extra, ['First registered', fmtDate(r.initialRegistrationDate)], ['Next renewal', fmtDate(r.nextRenewalDate)]],
    caution: [match ? 'Names repeat across countries. Compare the country and local registration number.' : '', r.status === 'LAPSED' ? 'The record was not renewed, so details may be old. It does not mean the company closed.' : ''].filter(Boolean).join(' ') || null,
  }, meta);
}
const GLEIF = 'https://api.gleif.org/api/v1/lei-records';
const gleif = {
  id: 'gleif', name: 'GLEIF legal entities', group: 'company', about: 'Which legal entity is this, where is it registered, and who is its reported parent?',
  caveat: 'Only entities that registered for an LEI. Parents are accounting parents, not the people who own it.',
  homepage: 'https://search.gleif.org', hosts: ['api.gleif.org'], accepts: ['company', 'lei'],
  async search(q, ctx) {
    if (q.ids?.lei) {
      const id = q.ids.lei; let r; try { r = await ctx.getJSON(`${GLEIF}/${id}`, { ttl: 86400 }); } catch (e) { if (e.status === 404 && /^\s*\{/.test(e.detail || '')) return { items: [], note: 'No entity has this LEI. Check that it was typed correctly.' }; throw e; }
      if (!r.json?.data) throw new SourceError('GLEIF replied in an unexpected format.', 'bad-data');
      const up = await Promise.allSettled([['Direct parent', 'direct-parent'], ['Ultimate parent', 'ultimate-parent']].map(async ([label, path]) => { try { const p = await ctx.getJSON(`${GLEIF}/${id}/${path}`, { ttl: 86400 }); const n = p.json?.data?.attributes?.entity?.legalName?.name; return [label, n ? `${n} (${p.json.data.id})` : 'None reported']; } catch (e) { if (e.kind === 'not-found') return [label, 'None reported']; throw e; } }));
      return { items: [parseLEI(r.json.data, gleif, r, { extra: up.filter((u) => u.value).map((u) => u.value) })], note: up.some((u) => u.reason) ? 'Parent company details could not be loaded.' : null };
    }
    const r = await ctx.getJSON(`${GLEIF}?${new URLSearchParams({ 'filter[entity.legalName]': nameOf(q).replace(/[,!]+/g, ' ').replace(/\s+/g, ' ').trim(), 'page[size]': '25' })}`, { ttl: 21600 });
    const items = need(r.json, 'data', 'GLEIF').map((d) => parseLEI(d, gleif, r, { match: nameOf(q) })).sort((a, b) => b.score - a.score); const total = r.json.meta?.pagination?.total ?? null;
    return { items, total, note: total > items.length ? `Showing ${items.length} of ${nf(total)}. Add more of the legal name to narrow it.` : null };
  },
};

// ---------- USAspending ----------
const AWARD_FIELDS = ['Award ID', 'Recipient Name', 'Recipient UEI', 'Award Amount', 'Awarding Agency', 'Awarding Sub Agency', 'Start Date', 'End Date', 'Description', 'Base Obligation Date', 'generated_internal_id'];
export function parseAwards(json, kind, name, c, meta) {
  return need(json, 'results', 'USAspending').map((a) => makeItem(c, {
    kind: 'record', key: `award:${a.generated_internal_id || a['Award ID']}`, title: `${usd(a['Award Amount']) || 'Amount not given'} ${kind} to ${a['Recipient Name'] || 'an unnamed recipient'}`, summary: a.Description, url: a.generated_internal_id ? `https://www.usaspending.gov/award/${encodeURIComponent(a.generated_internal_id)}` : null, time: a['Base Obligation Date'] || a['Start Date'], timeKind: a['Base Obligation Date'] ? 'issued' : 'effective', dateOnly: true, outletName: 'USAspending', outletUrl: 'https://www.usaspending.gov',
    facts: [['Recipient', a['Recipient Name']], ['Agency', [a['Awarding Agency'], a['Awarding Sub Agency']].filter((x, i, l) => x && l.indexOf(x) === i).join(', ')], ['Committed so far', usd(a['Award Amount'])], ['First committed', fmtDate(a['Base Obligation Date'])], ['Runs', [fmtDate(a['Start Date']), fmtDate(a['End Date'])].filter(Boolean).join(' to ')], ['Award number', a['Award ID']], ['Recipient ID (UEI)', a['Recipient UEI']]],
    caution: nameScore(name, a['Recipient Name'] || '') < 0.75 ? DIFFERENT : null,
  }, meta));
}
const usaspending = {
  id: 'usaspending', name: 'USAspending', group: 'company', about: 'Which US federal contracts and grants has this organisation received?',
  caveat: 'Defense contracts appear about 90 days late. Amounts are money committed, not yet paid.',
  homepage: 'https://www.usaspending.gov', hosts: ['api.usaspending.gov'], accepts: ['company'],
  async search(q, ctx) {
    const name = nameOf(q); const ask = (codes) => ctx.getJSON('https://api.usaspending.gov/api/v2/search/spending_by_award/', { method: 'POST', headers: { 'content-type': 'application/json' }, ttl: 21600, timeout: 28000, body: JSON.stringify({ filters: { recipient_search_text: [name], award_type_codes: codes, time_period: [{ start_date: iso(5 * 365), end_date: iso() }] }, fields: AWARD_FIELDS, sort: 'Award Amount', order: 'desc', limit: 20, page: 1 }) });
    const { ok, missing, cause } = await several([['Contracts', ask(['A', 'B', 'C', 'D'])], ['Grants', ask(['02', '03', '04', '05'])]]); const [k, g] = ok;
    const items = [...(k ? parseAwards(k.json, 'contract', name, usaspending, k) : []), ...(g ? parseAwards(g.json, 'grant', name, usaspending, g) : [])];
    complete(items, missing, cause);
    return { items, note: [`Largest awards active in the last 5 years${[k, g].some((r) => r?.json.page_metadata?.hasNext) ? '. There are more on the website' : ''}.`, ...missing].join(' ') };
  },
};

// ---------- UK Companies House ----------
const CH = 'https://api.company-information.service.gov.uk'; const CH_WEB = 'https://find-and-update.company-information.service.gov.uk';
const words = (s) => cleanText(String(s || '').replaceAll('-', ' ')).replace(/^./, (x) => x.toUpperCase());
export function parseUKCompanies(json, name, c, meta) {
  return arr(json?.items).map((i) => makeItem(c, {
    kind: 'match', key: `ch:${i.company_number}`, score: nameScore(name, i.title), title: `Possible match: ${i.title}`, url: `${CH_WEB}/company/${encodeURIComponent(i.company_number)}`, time: i.date_of_creation, timeKind: 'listed', outletName: 'UK Companies House', outletUrl: CH_WEB,
    facts: [['Status', words(i.company_status)], ['Company number', i.company_number], ['Type', words(i.company_type)], ['Formed', fmtDate(i.date_of_creation)], ['Closed', fmtDate(i.date_of_cessation)], ['Registered office', i.address_snippet]],
    caution: 'Company names repeat. Compare the company number and registered office.',
  }, meta));
}
/** Directors only: no addresses. Month and year of birth are shown because they are the only way to tell namesakes apart. */
export function parseUKOfficers(json, name, c, meta) {
  return arr(json?.items).map((i) => makeItem(c, {
    kind: 'match', key: `cho:${i.links?.self || i.title}`, score: nameScore(name, i.title), title: `Possible match: ${i.title}`, summary: i.appointment_count != null ? `Company roles on record: ${i.appointment_count}.` : '', url: i.links?.self ? CH_WEB + i.links.self : null, outletName: 'UK Companies House', outletUrl: CH_WEB,
    facts: [['Born', i.date_of_birth?.year ? `${i.date_of_birth.month ? `${String(i.date_of_birth.month).padStart(2, '0')}/` : ''}${i.date_of_birth.year} (month and year only)` : ''], ['Company roles', i.appointment_count]],
    caution: 'Directors share names. Compare the month and year of birth.',
  }, meta));
}
const companiesHouse = {
  id: 'companies-house', name: 'UK Companies House', group: 'company', keys: ['COMPANIES_HOUSE_KEY'], about: 'Is this a registered UK company, and is this person a UK company director?',
  caveat: 'Companies file these details themselves.', homepage: CH_WEB, hosts: ['api.company-information.service.gov.uk'], accepts: ['company', 'person'],
  async search(q, ctx) {
    const person = q.type === 'person'; const name = nameOf(q); const headers = { authorization: `Basic ${Buffer.from(`${ctx.getKey('COMPANIES_HOUSE_KEY')}:`).toString('base64')}` };
    const r = await ctx.getJSON(`${CH}/search/${person ? 'officers' : 'companies'}?${new URLSearchParams({ q: name, items_per_page: '25' })}`, { headers, ttl: 21600 });
    if (!Array.isArray(r.json?.items) && r.json?.total_results !== 0) throw new SourceError('Companies House replied in an unexpected format.', 'bad-data');
    const items = (person ? parseUKOfficers : parseUKCompanies)(r.json, name, companiesHouse, r).sort((a, b) => b.score - a.score); const total = r.json.total_results ?? null;
    return { items, total, note: total > items.length ? `Showing ${items.length} of ${nf(total)}.` : null };
  },
};

// ---------- FARA ----------
/** Reads one file out of a small zip archive. */
export function unzipFirst(buf, limit = 200_000_000) {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6])); if (end < 0 || end + 22 > buf.length) throw new SourceError('The download is not a zip file.', 'bad-data');
  let at = buf.readUInt32LE(end + 16); const count = buf.readUInt16LE(end + 10);
  for (let i = 0; i < count && at + 46 <= buf.length && buf.readUInt32LE(at) === 0x02014b50; i += 1) {
    const method = buf.readUInt16LE(at + 10); const packed = buf.readUInt32LE(at + 20); const n = buf.readUInt16LE(at + 28); const name = buf.toString('latin1', at + 46, at + 46 + n); const local = buf.readUInt32LE(at + 42);
    if (!name.endsWith('/')) {
      if (local + 30 > buf.length) break;
      const from = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28); const data = buf.subarray(from, from + packed);
      try { if (method === 0) return data; if (method === 8) return zlib.inflateRawSync(data, { maxOutputLength: limit }); } catch { throw new SourceError('The zip file is damaged.', 'bad-data'); }
      break;
    }
    at += 46 + n + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);
  }
  throw new SourceError('The zip file could not be opened.', 'bad-data');
}
const dayMonth = (v) => { const m = String(v || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/); return m ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : (String(v || '').match(/^\d{4}-\d{2}-\d{2}/) || [null])[0]; };
export function parseFARA(xmlText) {
  let doc; try { doc = parseXML(xmlText); } catch { throw new SourceError('The foreign agents file could not be read.', 'bad-data'); }
  const rootName = Object.keys(doc || {}).find((k) => !k.startsWith('?')); const rows = arr(doc?.[rootName]?.ROW); if (!rows.length || !rows[0].Foreign_principal && !rows[0].Registration_number) throw new SourceError('The foreign agents file is in an unexpected format.', 'bad-data');
  return rows.filter((r) => cleanText(r.Foreign_principal)).map((r) => ({ id: `${r.Registration_number}:${r.FP_registration_date || ''}`, list: 'FARA', name: cleanText(r.Foreign_principal), aliases: r.Registrant_name ? [{ n: cleanText(r.Registrant_name) }] : [], type: null, ids: [], registrant: cleanText(r.Registrant_name), reg: cleanText(r.Registration_number), country: cleanText(r.Country_location_represented), from: dayMonth(r.FP_registration_date), to: dayMonth(r.FP_termination_date) }));
}
const FARA = {
  id: 'fara', label: 'the foreign agents register', ttl: 24 * 3600, timeout: 60000, maxBytes: 40_000_000,
  async download(ctx, o) { const r = await ctx.get('https://efile.fara.gov/bulk/zip/FARA_All_ForeignPrincipals.xml.zip', o); return { records: parseFARA(new TextDecoder('iso-8859-1').decode(unzipFirst(r.body))), listDate: null }; },
};
export function faraItem(r, c, meta, hit = null) {
  return makeItem(c, {
    kind: hit ? 'match' : 'record', score: hit?.score ?? null, key: `fara:${r.id}:${r.name}`, title: `${r.registrant || `Registrant ${r.reg}`} ${r.to ? 'represented' : 'represents'} ${r.name}`, url: 'https://efile.fara.gov/', time: r.from, timeKind: 'listed', outletName: 'US Justice Department, FARA', outletUrl: 'https://efile.fara.gov',
    facts: [['Status', r.to ? `Ended ${fmtDate(r.to)}` : 'Active (no end date on record)'], ['Foreign client', r.name], ['Country', r.country], ['US agent', r.registrant], ['Registration number', r.reg], ['Client listed since', fmtDate(r.from)], ['Matched on', hit ? (hit.matched === r.registrant && hit.matched !== r.name ? 'Name of the US agent' : 'Name of the foreign client') : '']],
    caution: hit ? 'Matched by name only. Compare the country and registration number.' : null,
  }, meta);
}
/** Country names in the register differ slightly from everyday ones, so whole words are compared. */
export function faraByCountry(records, country) {
  const names = [country.name, ...(country.aka || [])].map((n) => fold(n).trim()).filter((n) => n.length > 3); const hit = (v) => { const s = fold(v).trim(); return names.some((n) => s === n || s.startsWith(`${n},`) || s.startsWith(`${n} (`)); };
  return records.filter((r) => hit(r.country)).sort((a, b) => (a.to ? 1 : 0) - (b.to ? 1 : 0) || String(b.from || '').localeCompare(String(a.from || '')));
}
const fara = {
  id: 'fara', name: 'Foreign agents register (FARA)', group: 'company', timeout: 70000, about: 'Who is registered in the US to act for a foreign government, party or company?',
  caveat: 'Agents register themselves, and exemptions apply. Being registered is following the law, not a sign of wrongdoing.',
  homepage: 'https://efile.fara.gov', hosts: ['efile.fara.gov'], accepts: ['company', 'person', 'place', 'topic'],
  when: (q) => ['company', 'person'].includes(q.type) || Boolean(q.place?.country && q.place.country !== 'US'),
  async search(q, ctx) {
    const list = await loadList(FARA, ctx); const tail = [`Register downloaded ${fmtDate(list.fetchedAt)}.`, list.stale ? `It could not be refreshed.${list.error ? ` ${list.error}` : ''}` : ''].filter(Boolean).join(' ');
    if (['company', 'person'].includes(q.type)) {
      const hits = matchList(buildIndex(list.records), { name: nameOf(q) }).hits.sort((a, b) => b.score - a.score || (a.record.to ? 1 : 0) - (b.record.to ? 1 : 0));
      return { items: hits.slice(0, 30).map((h) => faraItem(h.record, fara, list, h)), total: hits.length, stale: list.stale, note: `${hits.length > 30 ? `Showing 30 of ${nf(hits.length)}. ` : ''}${tail}` };
    }
    const country = countryByCode(q.place.country); const all = country ? faraByCountry(list.records, country) : []; const active = all.filter((r) => !r.to).length;
    if (!all.length) return { items: [], total: 0, stale: list.stale, note: `The register shows no client under ${country?.name || q.place.name}. It may use another name for the country. ${tail}` };
    return { items: all.slice(0, 40).map((r) => faraItem(r, fara, list)), total: all.length, stale: list.stale, note: `${nf(active)} active and ${nf(all.length - active)} ended for ${country?.name || q.place.name}. ${all.length > 40 ? 'Showing 40, active first. ' : ''}${tail}` };
  },
};

// ---------- lobbying ----------
export function parseLobbying(json, c, meta, name = null) {
  return need(json, 'results', 'The lobbying register').map((f) => {
    const acts = arr(f.lobbying_activities); const client = f.client?.name; const firm = f.registrant?.name;
    return makeItem(c, {
      kind: 'record', key: `lda:${f.filing_uuid}`, title: client && firm && client !== firm ? `${firm} lobbied for ${client}` : `${client || firm || 'Unnamed client'}: lobbying report`, summary: acts.map((a) => a.description).filter(Boolean).join(' | '), url: f.filing_document_url || null, time: f.dt_posted, timeKind: 'posted', outletName: 'US lobbying disclosure register', outletUrl: 'https://lda.gov',
      facts: [['Report', f.filing_type_display], ['Period', [f.filing_period_display, f.filing_year].filter(Boolean).join(' ')], ['Paid to the firm', usd(f.income)], ['Spent by the organisation', usd(f.expenses)], ['Subjects', [...new Set(acts.map((a) => a.general_issue_code_display).filter(Boolean))].join('; ')]],
      caution: name && Math.max(nameScore(name, client || ''), nameScore(name, firm || '')) < 0.75 ? DIFFERENT : null,
    }, meta);
  });
}
const lda = {
  id: 'us-lobbying', name: 'US lobbying reports', group: 'company', timeout: 35000, about: 'Who lobbies Washington for this organisation or on this subject, and for how much?',
  caveat: 'Reports are filed each quarter and rounded. Corrected reports repeat earlier ones, so do not add the amounts up.',
  homepage: 'https://lda.gov', hosts: ['lda.gov'], accepts: ['company', 'topic', 'place'],
  when: (q) => q.type !== 'topic' || keywords(q.text).split(' ').length <= 3, // longer questions never match the short subject lines
  async search(q, ctx) {
    const since = iso(400); const ask = (p) => ctx.getJSON(`https://lda.gov/api/v1/filings/?${new URLSearchParams({ ...p, filing_dt_posted_after: since, ordering: '-dt_posted', page_size: '25' })}`, { ttl: 21600, timeout: 25000 });
    const name = nameOf(q); const company = q.type === 'company';
    const { ok, missing, cause } = await several(company ? [['Reports by clients', ask({ client_name: name })], ['Reports by lobbying firms', ask({ registrant_name: name })]] : [['Reports on the subject', ask({ filing_specific_lobbying_issues: q.type === 'place' ? quoted(q.place?.name || q.text) : keywords(q.text).split(' ').map((w) => `"${w}"`).join(' AND ') })]]);
    const items = new Map(); for (const r of ok) if (r) for (const i of parseLobbying(r.json, lda, r, company ? name : null)) items.set(i.id, i); const counts = ok.filter(Boolean).map((r) => Number(r.json.count) || 0); const total = Math.max(0, ...counts);
    complete([...items.values()], missing, cause);
    return { items: [...items.values()].sort(byTime), total, note: [`Covers reports posted since ${fmtDate(since)}.`, total > 25 ? `Showing up to 25 of ${nf(total)} for each search.` : '', ...missing].filter(Boolean).join(' ') };
  },
};

// ---------- FEC ----------
const OFFICE = { H: 'House', S: 'Senate', P: 'President' };
export function parseCandidates(json, name, c, meta) {
  return need(json, 'results', 'The FEC').map((p) => makeItem(c, {
    kind: 'match', key: `fec:${p.candidate_id}`, score: nameScore(name, p.name), title: `Possible match: ${p.name}`, summary: `Candidate for ${OFFICE[p.office] || p.office_full || 'federal office'}.`, url: `https://www.fec.gov/data/candidate/${encodeURIComponent(p.candidate_id)}/`, time: p.last_file_date || null, timeKind: 'filed', outletName: 'Federal Election Commission', outletUrl: 'https://www.fec.gov',
    facts: [['Office sought', [p.office_full || OFFICE[p.office], p.state && p.state !== 'US' ? p.state : '', p.district && p.district !== '00' ? `district ${p.district}` : ''].filter(Boolean).join(', ')], ['Party', p.party_full || p.party], ['Role', p.incumbent_challenge_full], ['Election years', arr(p.election_years).slice(-6).join(', ')], ['Campaign committees', arr(p.principal_committees).map((x) => x.name).slice(0, 3).join('; ')], ['FEC number', p.candidate_id]],
    caution: 'Candidates share names. Compare the state, party and election years.',
  }, meta));
}
export function parseCommittees(json, name, c, meta) {
  return need(json, 'results', 'The FEC').map((p) => makeItem(c, {
    kind: 'match', key: `fec:${p.committee_id}`, score: nameScore(name, p.name), title: `Possible match: ${p.name}`, url: `https://www.fec.gov/data/committee/${encodeURIComponent(p.committee_id)}/`, time: p.last_file_date || null, timeKind: 'filed', outletName: 'Federal Election Commission', outletUrl: 'https://www.fec.gov',
    facts: [['Type', p.committee_type_full], ['Purpose', p.designation_full], ['Connected to', p.affiliated_committee_name && p.affiliated_committee_name !== 'NONE' ? p.affiliated_committee_name : p.organization_type_full], ['State', p.state], ['First registered', fmtDate(p.first_file_date)], ['FEC number', p.committee_id]],
    caution: 'Committees have similar names. Compare the FEC number and state.',
  }, meta));
}
const fec = {
  id: 'fec', name: 'US campaign finance (FEC)', group: 'company', keys: ['DATA_GOV_KEY'], about: 'Is this person a federal candidate, or does this organisation run a political committee?',
  caveat: 'Federal elections only. Private donors are not searched here.', homepage: 'https://www.fec.gov/data/', hosts: ['api.open.fec.gov'], accepts: ['person', 'company'],
  async search(q, ctx) {
    const person = q.type === 'person'; const name = nameOf(q);
    if (name.trim().length < 3) throw new SourceError('The election commission searches names of three characters or more.', 'bad-input');
    const r = await ctx.getJSON(`https://api.open.fec.gov/v1/${person ? 'candidates/search' : 'committees'}/?${new URLSearchParams({ q: name, per_page: '20' })}`, { headers: { 'x-api-key': ctx.getKey('DATA_GOV_KEY') }, ttl: 21600, timeout: 25000 });
    const items = (person ? parseCandidates : parseCommittees)(r.json, name, fec, r).sort((a, b) => b.score - a.score); const total = r.json.pagination?.count ?? null;
    return { items, total, note: total > items.length ? `Showing ${items.length} of ${nf(total)}.` : null };
  },
};
export default [edgar, gleif, usaspending, companiesHouse, fara, lda, fec];
