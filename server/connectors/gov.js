// US government documents, statements, travel advice, Congress and federal courts.
import { defineKey, getKey } from '../config.js';
import { HOST_PACING, SourceError, complete } from '../fetcher.js';
import { deskFirst, makeItem } from '../item.js';
import { countryByCode } from '../places.js';
import { cleanText, fold, toISO } from '../util.js';
import { googleQuery, parseGoogleNews } from './news.js';
import { filterEntries, fmtDate, keywords, latest, nf } from './sanctions.js';

HOST_PACING['www.federalregister.gov'] = 300;      // no published limit
HOST_PACING['api.congress.gov'] = 750;             // 5,000 an hour
HOST_PACING['api.govinfo.gov'] = 100;              // 1,200 a minute
HOST_PACING['api.regulations.gov'] = 3600;         // 1,000 an hour
HOST_PACING['www.courtlistener.com'] = 2000;       // free API accounts: 5 a minute, 50 an hour, 125 a day
defineKey('DATA_GOV_KEY', { label: 'US government data (api.data.gov)', signup: 'https://api.data.gov/signup/', gives: 'Congress.gov, GovInfo, Regulations.gov and election finance records with one key.' });
defineKey('COURTLISTENER_TOKEN', { label: 'CourtListener', signup: 'https://www.courtlistener.com/profile/api-token/', gives: 'Federal court dockets with judge, parties and dates. The free account allows 125 searches a day.' });

const arr = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
const today = () => new Date().toISOString().slice(0, 10);
const daysAgo = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
const byTime = (a, b) => String(b.time || '').localeCompare(String(a.time || ''));
const subject = (q) => (q.type === 'place' ? q.place?.name || q.text : q.ids?.name || q.text);
const plain = (s) => String(s || '').replace(/[()[\]{}:"“”~*?\\/^!+]/g, ' ').replace(/\s+/g, ' ').trim(); // these characters are search operators at some sources
/** Names go to a search service as an exact phrase; a question goes as its main words. */
const searchText = (q) => (['person', 'company'].includes(q.type) ? `"${plain(subject(q))}"` : q.type === 'place' ? plain(subject(q)) : keywords(plain(q.text)));
const deskNames = (desk) => (desk?.countries || []).filter((c) => c !== 'US').map((c) => countryByCode(c)?.name).filter(Boolean).slice(0, 3);
/** Runs several requests. Throws only if all failed; otherwise says which part is missing. */
async function several(jobs) {
  const done = await Promise.allSettled(jobs.map(([, p]) => p));
  if (done.every((d) => d.status === 'rejected')) throw done[0].reason;
  return { cause: done.find((d) => d.status === 'rejected')?.reason, ok: done.map((d) => (d.status === 'fulfilled' ? d.value : null)), missing: done.map((d, i) => (d.status === 'rejected' ? `${jobs[i][0]} could not be loaded: ${d.reason?.message || 'unknown problem.'}` : '')).filter(Boolean) };
}
const need = (json, field, who) => { if (!Array.isArray(json?.[field])) throw new SourceError(`${who} replied in an unexpected format.`, 'bad-data'); return json[field]; };

// ---------- Federal Register ----------
const FR = 'https://www.federalregister.gov/api/v1/';
const FR_FIELDS = ['document_number', 'title', 'type', 'subtype', 'abstract', 'agency_names', 'publication_date', 'effective_on', 'signing_date', 'dates', 'citation', 'executive_order_number', 'proclamation_number', 'html_url', 'pdf_url'];
const FR_TYPES = { RULE: 'Rule', PRORULE: 'Proposed rule', NOTICE: 'Notice', PRESDOCU: 'Presidential document' };
export function frURL(params, perPage = 40) {
  const u = new URLSearchParams(); for (const [k, v] of Object.entries(params)) for (const x of arr(v)) u.append(k, x);
  for (const f of FR_FIELDS) u.append('fields[]', f); u.set('per_page', perPage); u.set('order', 'newest');
  return `${FR}documents.json?${u}`;
}
const agencies = (d) => arr(d.agency_names?.length ? d.agency_names : arr(d.agencies).map((a) => a?.name || a?.raw_name)).filter(Boolean).join(', ');
export function parseFR(json, connector, meta) {
  if (json?.count === 0 && !json.results) return [];
  return need(json, 'results', 'The Federal Register').map((d) => makeItem(connector, {
    kind: 'official', title: d.title, summary: d.abstract, url: d.html_url, key: `fr:${d.document_number}`, series: `fr:${d.document_number}`, time: d.publication_date, timeKind: 'published', dateOnly: true, outletName: 'Federal Register', outletUrl: 'https://www.federalregister.gov',
    facts: [['Type', [FR_TYPES[d.type] || d.type, d.subtype].filter(Boolean).join(', ')], ['Published', fmtDate(d.publication_date)], ['Effective', d.effective_on ? fmtDate(d.effective_on) : ''], ['Signed', d.signing_date ? fmtDate(d.signing_date) : ''], ['Date notes', d.dates], ['Executive order', d.executive_order_number], ['Proclamation', d.proclamation_number], ['Agency', agencies(d)], ['Citation', d.citation], ['Document number', d.document_number]],
    caution: d.effective_on && d.effective_on > today() ? `Published, but not in force until ${fmtDate(d.effective_on)}.` : null,
    links: [{ label: 'Official PDF', url: d.pdf_url }],
  }, meta));
}
export function parseInspection(json, connector, meta) {
  return need(json, 'results', 'The Federal Register pre-publication desk').map((d) => makeItem(connector, {
    kind: 'official', title: d.title || d.toc_doc || d.toc_subject, summary: d.toc_subject, url: d.html_url || d.pdf_url, key: `fr-pi:${d.document_number}`, series: `fr:${d.document_number}`, time: d.filed_at, timeKind: 'filed', outletName: 'Federal Register', outletUrl: 'https://www.federalregister.gov',
    facts: [['Type', FR_TYPES[d.type] || d.type], ['Status', 'Not yet published'], ['Due to be published', fmtDate(d.publication_date)], ['Filing', d.filing_type === 'special' ? 'Special filing, outside the normal schedule' : d.filing_type], ['Agency', agencies(d)], ['Document number', d.document_number], ['Editor’s note', d.editorial_note]],
    caution: 'Advance copy. The text can change before it is published.', links: [{ label: 'Advance PDF', url: d.pdf_url }],
  }, meta));
}
const INSPECTION = `${FR}public-inspection-documents/current.json`;
const federalRegister = {
  id: 'federal-register', name: 'Federal Register', group: 'law',
  about: 'Which US rules, notices and presidential orders exist on this subject, and when do they take effect?',
  caveat: 'Orders are often printed days after signing. Published, signed and effective dates can all differ.',
  homepage: 'https://www.federalregister.gov', hosts: ['www.federalregister.gov'], accepts: ['topic', 'company', 'person', 'place'],
  async search(q, ctx) {
    const term = subject(q); const days = Math.max(90, Math.ceil((q.spanHours || 72) / 24)); const since = daysAgo(days);
    const { ok, missing, cause } = await several([
      ['Published documents', ctx.getJSON(frURL({ 'conditions[term]': searchText(q), 'conditions[publication_date][gte]': since }), { ttl: 900 })],
      ['The pre-publication desk', ctx.getJSON(INSPECTION, { ttl: 900, maxBytes: 20_000_000 })],
    ]);
    const [pub, pre] = ok; const items = pub ? parseFR(pub.json, federalRegister, pub) : [];
    if (pre) items.push(...filterEntries(parseInspection(pre.json, federalRegister, pre), { text: term, place: q.type === 'place' ? null : q.place }));
    const total = pub?.json.count ?? null;
    complete(items, missing, cause);
    return { items, total, note: [`Covers documents published since ${fmtDate(since)}, plus those waiting to be published.`, total > 40 ? `Showing the newest 40 of ${total >= 10000 ? 'at least 10,000' : nf(total)}.` : '', ...missing].filter(Boolean).join(' ') };
  },
  async panel(desk, ctx) {
    const names = deskNames(desk); const since = daysAgo(45);
    const jobs = [['Presidential documents', ctx.getJSON(frURL({ 'conditions[type][]': 'PRESDOCU', 'conditions[publication_date][gte]': since }, 20), { ttl: 1800 })], ['The pre-publication desk', ctx.getJSON(INSPECTION, { ttl: 1800, maxBytes: 20_000_000 })],
      ...names.map((n) => [`Documents about ${n}`, ctx.getJSON(frURL({ 'conditions[term]': `"${n}"`, 'conditions[publication_date][gte]': since }, 20), { ttl: 1800 })])];
    const { ok, missing, cause } = await several(jobs); const [pres, pre, ...rest] = ok;
    const items = new Map(); const put = (list) => { for (const i of list) if (!items.has(i.id)) items.set(i.id, i); };
    for (const r of rest) if (r) put(parseFR(r.json, federalRegister, r));
    if (pres) put(parseFR(pres.json, federalRegister, pres));
    if (pre) { const raw = need(pre.json, 'results', 'The Federal Register pre-publication desk'); put(parseInspection({ results: raw.filter((d) => /PRESDOCU|Presidential/i.test(d.type || '') || names.some((n) => fold(`${d.title} ${d.toc_subject} ${d.toc_doc} ${agencies(d)}`).includes(fold(n)))) }, federalRegister, pre)); }
    complete([...items.values()], missing, cause);
    return { items: [...items.values()].sort(byTime).slice(0, 30), note: [`Presidential documents${names.length ? ` and documents that mention ${names.join(' or ')}` : ''} since ${fmtDate(since)}.`, ...missing].join(' ') };
  },
  panelTitle: 'Rules and orders', panelTtl: 1800,
};

// ---------- White House and War Department ----------
const feedItem = (c, e, r, extra = {}) => makeItem(c, { kind: 'official', title: e.title, summary: e.summary, url: e.link, key: e.id, time: e.publishedAt, timeKind: 'published', author: e.author, ...extra }, r);
function feedConnector(c, feeds, forCompany) {
  const load = async (list, ctx) => { const { ok, missing, cause } = await several(list.map(([name, url]) => [name, ctx.getFeed(url, { ttl: 300 })])); return { feeds: ok.filter(Boolean), missing, cause }; };
  const dedupe = (items) => [...new Map(items.map((i) => [i.id, i])).values()].sort(byTime);
  c.search = async (q, ctx) => {
    const { feeds: got, missing, cause } = await load(q.type === 'company' && forCompany ? [forCompany] : feeds, ctx);
    const items = dedupe(got.flatMap((r) => filterEntries(r.entries, { ...q, text: subject(q) }).map((e) => feedItem(c, e, r))));
    complete(items, missing, cause);
    return { items: items.slice(0, 40), note: [`Checked only the ${nf(got.reduce((n, r) => n + r.entries.length, 0))} newest posts, by title and summary.`, ...missing].join(' ') };
  };
  c.panel = async (desk, ctx) => { const { feeds: got, missing, cause } = await load(feeds, ctx); const { items, note } = deskFirst(dedupe(got.flatMap((r) => r.entries.map((e) => feedItem(c, e, r)))), desk); complete(items, missing, cause); return { items: items.slice(0, 20), note: [note, ...missing].filter(Boolean).join(' ') || null }; };
  return c;
}
const whiteHouse = feedConnector({
  id: 'white-house', name: 'White House', group: 'official', about: 'What has the White House ordered or said?',
  caveat: 'These are the administration’s own statements. They show its position, not independent confirmation.',
  homepage: 'https://www.whitehouse.gov/news/', hosts: ['www.whitehouse.gov'], accepts: ['topic', 'person', 'company', 'place'], panelTitle: 'White House', panelTtl: 600,
}, [['Presidential actions', 'https://www.whitehouse.gov/presidential-actions/feed/'], ['Statements', 'https://www.whitehouse.gov/briefings-statements/feed/']]);
const WAR = 'https://www.war.gov/DesktopModules/ArticleCS/RSS.ashx?Site=945&max=';
const warDept = feedConnector({
  id: 'war-dept', name: 'US War Department', group: 'official', about: 'What has the Pentagon announced? For a company, which contracts did it list?',
  caveat: 'A party to the events it describes. Early casualty and damage figures often change.',
  homepage: 'https://www.war.gov/News/', hosts: ['www.war.gov'], accepts: ['topic', 'company', 'place'], panelTitle: 'War Department', panelTtl: 600,
}, [['War Department news', `${WAR}40&ContentType=1`]], ['The contracts feed', `${WAR}60&ContentType=400`]);

// ---------- travel advice ----------
const US_ADVICE = 'https://travel.state.gov/_res/rss/TAsTWs.xml';
const SEVERITY = { 1: 'info', 2: 'notice', 3: 'warning', 4: 'critical' };
/** "Cuba - Level 2: Exercise Increased Caution" → { place, level, advice }. Null if no level is stated. */
export function parseAdvisoryTitle(title) { const m = cleanText(title).match(/^(.*?)\s*(?:Travel Advisory)?\s*[-–—]\s*Level\s*(\d)\s*:?\s*(.*)$/i); return m ? { place: m[1].trim(), level: Number(m[2]), advice: m[3].replace(/\s*[-–—]\s*Level \d.*$/i, '').trim() } : null; }
export function findAdvisory(entries, country) {
  const key = (s) => fold(s).trim().replace(/^the |^republic of /g, '').replace(/[^a-z]/g, ''); // "Cote d Ivoire" and "Republic of Côte d'Ivoire" meet
  const names = [country.name, ...(country.aka || [])].map(key); const read = entries.map((e) => ({ e, a: parseAdvisoryTitle(e.title) })).filter((x) => x.a);
  return read.find((x) => names.includes(key(x.a.place))) || read.find((x) => fold(x.a.place).split(/[(),/&]| and /).some((p) => p.trim() && names.includes(key(p)))) || null;
}
function usAdvisoryItem(c, { e, a }, code, r) {
  return makeItem(c, { kind: 'alert', title: `US advice for ${a.place}: Level ${a.level}${a.advice ? `, ${a.advice}` : ''}`, summary: e.summary, url: e.link, key: `us:${code || a.place}:${e.publishedAt || ''}`, series: `travel-advice:US:${code || a.place}`, time: e.publishedAt, timeKind: 'updated', severity: SEVERITY[a.level], outletName: 'US State Department', outletUrl: 'https://travel.state.gov', facts: [['Level', `${a.level} of 4`], ['Advice', a.advice], ['Issued by', 'US State Department']] }, r);
}
const UK_STATUS = { avoid_all_travel_to_whole_country: ['against all travel to the whole country', 'critical'], avoid_all_but_essential_travel_to_whole_country: ['against all but essential travel to the whole country', 'warning'], avoid_all_travel_to_parts: ['against all travel to parts of the country', 'warning'], avoid_all_but_essential_travel_to_parts: ['against all but essential travel to parts of the country', 'notice'] };
export function parseUKAdvice(json, c, code, r) {
  const d = json?.details; if (!d || !Array.isArray(d.alert_status)) throw new SourceError('The UK travel page is in an unexpected format.', 'bad-data');
  const name = d.country?.name || json.title; const known = d.alert_status.map((s) => UK_STATUS[s] || [String(s).replaceAll('_', ' '), 'notice']); const rank = ['critical', 'warning', 'notice'];
  return makeItem(c, {
    kind: 'alert', title: `UK advice for ${name}: ${known.length ? `advises ${known.map((k) => k[0]).join(' and ')}` : 'no advice against travel'}`, summary: d.change_description, url: `https://www.gov.uk${json.base_path || ''}`, key: `uk:${code}:${json.public_updated_at || ''}`, series: `travel-advice:GB:${code}`,
    time: json.public_updated_at, timeKind: 'updated', severity: rank.find((s) => known.some((k) => k[1] === s)) || 'info', outletName: 'UK Foreign Office', outletUrl: 'https://www.gov.uk', facts: [['Latest change', d.change_description], ['Issued by', 'UK Foreign Office']],
  }, r);
}
const UK_SLUG = { US: 'usa', CZ: 'czech-republic', TR: 'turkey', CI: 'cote-d-ivoire', CD: 'democratic-republic-of-the-congo', CG: 'congo', KN: 'st-kitts-and-nevis', LC: 'st-lucia', VC: 'st-vincent-and-the-grenadines', MO: 'macao', SX: 'st-maarten', MF: 'st-martin', PM: 'st-pierre-miquelon', SH: 'st-helena-ascension-and-tristan-da-cunha' }; // where GOV.UK uses another name
const ukSlug = (country) => (UK_SLUG[country.iso2] || fold(country.name).replace(/['’.]/g, '').replace(/[^a-z]+/g, '-').replace(/^-|-$/g, ''));
async function adviceFor(codes, ctx) {
  const countries = codes.map(countryByCode).filter(Boolean).slice(0, 5); const abroad = countries.filter((c) => c.iso2 !== 'US'); if (!countries.length) return { items: [], note: 'No country to check.' };
  const { ok, missing } = await several([
    ...(abroad.length ? [['US advice', ctx.getFeed(US_ADVICE, { ttl: 1800, timeout: 25000 })]] : []),
    ...countries.filter((c) => c.iso2 !== 'GB').map((c) => [`UK advice for ${c.name}`, ctx.getJSON(`https://www.gov.uk/api/content/foreign-travel-advice/${ukSlug(c)}`, { ttl: 1800 }).then((r) => parseUKAdvice(r.json, travelAdvice, c.iso2, r), (e) => { if (e.kind === 'not-found') return `The UK has no travel page for ${c.name}.`; throw e; })]),
  ]);
  const us = abroad.length ? ok.shift() : null; const items = ok.filter((x) => x && typeof x !== 'string'); const notes = [...missing, ...ok.filter((x) => typeof x === 'string')];
  if (us) for (const c of abroad) { const hit = findAdvisory(us.entries, c); if (hit) items.push(usAdvisoryItem(travelAdvice, hit, c.iso2, us)); else notes.push(`The US list has no entry named ${c.name}.`); }
  if (!items.length && missing.length) throw new SourceError(notes.join(' '), 'error');
  return { items, note: notes.join(' ') || null };
}
const travelAdvice = {
  id: 'travel-advice', name: 'Travel advice (US and UK)', group: 'official', about: 'What do the US and UK governments tell their citizens about going there now?',
  caveat: 'Advice is reviewed on a schedule, so it can lag fast events. Check embassy alerts too.',
  homepage: 'https://travel.state.gov', hosts: ['travel.state.gov', 'www.gov.uk'], accepts: ['place', 'topic'],
  when: (q) => Boolean(q.place?.country),
  search: (q, ctx) => adviceFor([q.place.country], ctx),
  async panel(desk, ctx) {
    if (desk?.countries?.length) return adviceFor(desk.countries, ctx);
    const r = await ctx.getFeed(US_ADVICE, { ttl: 1800, timeout: 25000 });
    const items = latest(r.entries.filter((e) => e.publishedAt), 60).map((e) => ({ e, a: parseAdvisoryTitle(e.title) })).filter((x) => x.a).slice(0, 15).map((x) => usAdvisoryItem(travelAdvice, x, null, r));
    return { items, note: 'The 15 US travel notices changed most recently.' };
  },
  panelTitle: 'Travel advice', panelTtl: 1800,
};
const embassyHost = (code) => `${{ GB: 'uk' }[code] || code.toLowerCase()}.usembassy.gov`;
async function embassyAlerts(codes, ctx) {
  const list = codes.filter((c) => c !== 'US' && countryByCode(c)).slice(0, 4); if (!list.length) return { items: [], note: 'This situation has no country with a US embassy feed.' };
  const byGoogle = new Set();
  const { ok, missing, cause } = await several(list.map((c) => [`Alerts for ${countryByCode(c).name}`, ctx.getFeed(`https://${embassyHost(c)}/category/alert/feed/`, { ttl: 300 }).catch(async (e) => {
    // Some embassy sites refuse every automated reader. Google News indexes the same notices.
    if (e.kind !== 'blocked') throw e;
    const r = await ctx.getFeed(`https://news.google.com/rss/search?q=${encodeURIComponent(googleQuery({ text: `site:${embassyHost(c)}` }, 24 * 30))}&hl=en-US&gl=US&ceid=US:en`, { ttl: 600 }).catch(() => { throw e; });
    byGoogle.add(c); return { ...r, entries: parseGoogleNews(r.entries).filter((x) => /alert|warning|advisor/i.test(x.title)).map((x) => ({ title: x.title, summary: '', link: x.url, id: x.key, publishedAt: x.time })) };
  })]));
  const items = ok.flatMap((r, i) => (r ? latest(r.entries, 10).map((e) => makeItem(embassies, {
    kind: 'alert', title: e.title, summary: e.summary, url: e.link, key: e.id, time: e.publishedAt, timeKind: 'published', severity: /security alert|shelter|depart|evacuat/i.test(e.title) ? 'warning' : 'notice', outletName: `US Embassy, ${countryByCode(list[i]).name}`, outletUrl: `https://${embassyHost(list[i])}`,
    ...(byGoogle.has(list[i]) ? { links: [{ label: 'All alerts on the embassy’s own page', url: `https://${embassyHost(list[i])}/category/alert/` }], caution: 'Title and date only, as listed by Google News. Open the notice to read what it says.' } : {}),
  }, r)) : []));
  complete(items, missing, cause);
    return { items: items.sort(byTime), note: ['A newer alert does not cancel an older one unless it says so. Read each.', byGoogle.size && `The embassy site refused this app, so ${byGoogle.size === 1 ? 'its' : 'these'} alerts come from Google News and may be incomplete.`, ...missing].filter(Boolean).join(' ') };
}
const embassies = {
  id: 'us-embassy', name: 'US embassy alerts', group: 'official', about: 'What is the US embassy telling Americans there right now?',
  caveat: 'An embassy that closes stops posting. No new alert does not mean it is safe.',
  homepage: 'https://www.usembassy.gov', hosts: ['*.usembassy.gov', 'news.google.com'], accepts: ['place', 'topic'],
  when: (q) => Boolean(q.place?.country) && q.place.country !== 'US',
  search: (q, ctx) => embassyAlerts([q.place.country], ctx), panel: (desk, ctx) => embassyAlerts(desk?.countries || [], ctx),
  panelTitle: 'US embassy alerts', panelTtl: 600,
};

// ---------- Congress.gov ----------
const CONGRESS = 'https://api.congress.gov/v3';
const auth = (ctx) => ({ 'x-api-key': ctx.getKey('DATA_GOV_KEY') });
const BILL = { HR: ['H.R.', 'house-bill'], S: ['S.', 'senate-bill'], HJRES: ['H.J.Res.', 'house-joint-resolution'], SJRES: ['S.J.Res.', 'senate-joint-resolution'], HCONRES: ['H.Con.Res.', 'house-concurrent-resolution'], SCONRES: ['S.Con.Res.', 'senate-concurrent-resolution'], HRES: ['H.Res.', 'house-resolution'], SRES: ['S.Res.', 'senate-resolution'] };
/** "H.R. 1234", "s.j. res. 5 (119th)" → { type, number, congress }. Anything longer is not a bill number. */
export function billNumber(text) {
  const m = String(text || '').trim().match(/^((?:h|s)[\s.]*(?:r|(?:j|con)?[\s.]*res)?)[\s.]*(\d{1,5})(?:\s*[,(]?\s*(\d{2,3})(?:st|nd|rd|th)(?:\s+congress)?\)?)?$/i);
  const type = m && m[1].toUpperCase().replace(/[^A-Z]/g, ''); return type && BILL[type] ? { type, number: m[2], congress: m[3] ? Number(m[3]) : null } : null;
}
export function parseCongress(json) { const c = arr(json?.congress ?? json?.congresses)[0]; const n = Number(c?.number) || parseInt(c?.name, 10); if (!n) throw new SourceError('Congress.gov did not say which Congress is in session.', 'bad-data'); return n; }
export const ordinal = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th'}`;
export function billItem(c, b, meta) {
  const [short, slug] = BILL[String(b.type || '').toUpperCase()] || [b.type || '', null];
  return makeItem(c, {
    kind: 'record', title: `${short} ${b.number}: ${b.title}`, summary: b.latestAction?.text, key: `bill:${b.congress}:${b.type}:${b.number}`, url: slug ? `https://www.congress.gov/bill/${ordinal(Number(b.congress))}-congress/${slug}/${b.number}` : null, time: b.latestAction?.actionDate, timeKind: 'occurred', dateOnly: true, outletName: 'Congress.gov', outletUrl: 'https://www.congress.gov',
    facts: [['Latest action', b.latestAction?.text], ['Action date', fmtDate(b.latestAction?.actionDate)], ['Introduced', b.introducedDate ? fmtDate(b.introducedDate) : ''], ['Sponsor', arr(b.sponsors).map((s) => s.fullName).join(', ')], ['Congress', ordinal(Number(b.congress))], ['Record updated', fmtDate(b.updateDate)]],
  }, meta);
}
async function currentCongress(ctx) { return parseCongress((await ctx.getJSON(`${CONGRESS}/congress/current?format=json`, { headers: auth(ctx), ttl: 43200 })).json); }
const recentBills = async (ctx) => { const n = await currentCongress(ctx); const r = await ctx.getJSON(`${CONGRESS}/bill/${n}?format=json&limit=250&sort=updateDate+desc`, { headers: auth(ctx), ttl: 1800 }); return { n, r, bills: need(r.json, 'bills', 'Congress.gov') }; };
const asEntry = (x, title, summary = '') => ({ title: title || '', summary: summary || '', x });
const congress = {
  id: 'congress', name: 'Congress.gov', group: 'law', keys: ['DATA_GOV_KEY'], about: 'Where does this bill stand, and what is Congress doing on this subject?',
  caveat: 'A bill is a proposal until it is signed. Actions can take a day to appear.',
  homepage: 'https://www.congress.gov', hosts: ['api.congress.gov'], accepts: ['topic', 'place'],
  async search(q, ctx) {
    const bill = billNumber(q.text);
    if (bill) {
      const n = bill.congress || await currentCongress(ctx);
      try { const r = await ctx.getJSON(`${CONGRESS}/bill/${n}/${bill.type.toLowerCase()}/${bill.number}?format=json`, { headers: auth(ctx), ttl: 900 }); if (!r.json?.bill) throw new SourceError('Congress.gov replied in an unexpected format.', 'bad-data'); return { items: [billItem(congress, r.json.bill, r)], note: bill.congress ? null : `Looked in the current ${ordinal(n)} Congress only. Bill numbers start again every two years.` }; } catch (e) {
        if (e.kind === 'not-found') return { items: [], note: `The ${ordinal(n)} Congress has no ${BILL[bill.type][0]} ${bill.number}. Bill numbers start again every two years.` };
        throw e;
      }
    }
    const { ok, missing, cause } = await several([['Bills', recentBills(ctx)], ['Research reports', ctx.getJSON(`${CONGRESS}/crsreport?format=json&limit=250&fromDateTime=${daysAgo(120)}T00:00:00Z`, { headers: auth(ctx), ttl: 21600 })]]);
    const [b, crs] = ok; const query = { ...q, text: subject(q) }; const items = []; const notes = [];
    if (b) { items.push(...filterEntries(b.bills.map((x) => asEntry(x, x.title, x.latestAction?.text)), query).map((e) => billItem(congress, e.x, b.r))); notes.push(`Congress.gov has no word search, so this checks the titles of the ${b.bills.length} bills updated most recently in the ${ordinal(b.n)} Congress.`); }
    if (crs) items.push(...filterEntries(need(crs.json, 'CRSReports', 'Congress.gov').map((x) => asEntry(x, x.title)), query).map(({ x }) => makeItem(congress, { kind: 'reference', title: x.title, summary: 'Congressional Research Service report: neutral background written for members of Congress.', key: `crs:${x.id}`, url: `https://www.congress.gov/crs-product/${x.id}`, time: x.updateDate || x.publishDate, timeKind: 'updated', outletName: 'Congressional Research Service', outletUrl: 'https://www.congress.gov', facts: [['Report', x.id], ['First published', fmtDate(x.publishDate)], ['Status', x.status]] }, crs)));
    complete(items, missing, cause);
    return { items: items.sort(byTime).slice(0, 40), note: [...notes, ...missing].join(' ') };
  },
  async panel(desk, ctx) {
    const { n, r, bills } = await recentBills(ctx); const names = deskNames(desk).map(fold);
    const hits = names.length ? bills.filter((b) => names.some((x) => fold(`${b.title} ${b.latestAction?.text || ''}`).includes(x))) : bills;
    return { items: hits.map((b) => billItem(congress, b, r)).sort(byTime).slice(0, 15), note: `From the ${bills.length} bills updated most recently in the ${ordinal(n)} Congress${names.length ? ', filtered by title' : ''}.` };
  },
  panelTitle: 'Congress', panelTtl: 3600,
};

// ---------- GovInfo ----------
const COLLECTIONS = { BILLS: 'Bill text', FR: 'Federal Register', CREC: 'Congressional Record', CHRG: 'Hearing', CRPT: 'Committee report', CDOC: 'Congressional document', PLAW: 'Public law', USCOURTS: 'Federal court opinion', CPD: 'Presidential documents', DCPD: 'Presidential documents', GAOREPORTS: 'GAO report', CPRT: 'Committee print', USCODE: 'US Code', CFR: 'Code of Federal Regulations', BILLSTATUS: 'Bill status', STATUTE: 'Statute' };
export function parseGovInfo(json, c, meta) {
  return need(json, 'results', 'GovInfo').map((d) => makeItem(c, {
    kind: 'record', title: d.title, key: `govinfo:${d.packageId}:${d.granuleId || ''}`, url: d.packageId ? `https://www.govinfo.gov/app/details/${encodeURIComponent(d.packageId)}${d.granuleId ? `/${encodeURIComponent(d.granuleId)}` : ''}` : null, time: d.dateIssued, timeKind: 'issued', dateOnly: true, outletName: 'GovInfo', outletUrl: 'https://www.govinfo.gov',
    facts: [['Collection', COLLECTIONS[d.collectionCode] || d.collectionCode], ['Issued', fmtDate(d.dateIssued)], ['Author', arr(d.governmentAuthor).join(', ')], ['Added or changed on GovInfo', fmtDate(d.lastModified)]],
  }, meta));
}
const govinfo = {
  id: 'govinfo', name: 'GovInfo', group: 'law', keys: ['DATA_GOV_KEY'], about: 'Which hearings, reports, court opinions and floor speeches mention this?',
  caveat: 'Searches full text, so some hits only mention the words in passing.', homepage: 'https://www.govinfo.gov', hosts: ['api.govinfo.gov'], accepts: ['topic', 'person', 'company', 'place'],
  async search(q, ctx) {
    const query = searchText(q);
    const r = await ctx.getJSON('https://api.govinfo.gov/search', { method: 'POST', headers: { ...auth(ctx), 'content-type': 'application/json' }, body: JSON.stringify({ query, pageSize: 40, offsetMark: '*', sorts: [{ field: 'publishdate', sortOrder: 'DESC' }] }), ttl: 1800, timeout: 25000 });
    const items = parseGovInfo(r.json, govinfo, r); const total = Number(r.json.count) || null;
    return { items, total, note: total > items.length ? `Showing the newest ${items.length} of ${nf(total)}.` : null };
  },
};

// ---------- Regulations.gov ----------
export function parseRegulations(json, c, meta) {
  return need(json, 'data', 'Regulations.gov').map(({ id, attributes: a = {} }) => makeItem(c, {
    kind: 'record', title: a.title, key: `reg:${id}`, url: `https://www.regulations.gov/document/${encodeURIComponent(id)}`, time: a.postedDate, timeKind: 'posted', dateOnly: true, outletName: 'Regulations.gov', outletUrl: 'https://www.regulations.gov',
    facts: [['Type', a.documentType], ['Agency', a.agencyId], ['Docket', a.docketId], ['Comments', a.openForComment ? 'Open' : ''], ['Comments close', a.commentEndDate ? fmtDate(a.commentEndDate) : ''], ['Withdrawn', a.withdrawn ? 'Yes' : ''], ['Federal Register number', a.frDocNum]],
    caution: a.withdrawn ? 'This document was withdrawn.' : null,
  }, meta));
}
const regulations = {
  id: 'regulations-gov', name: 'Regulations.gov', group: 'law', keys: ['DATA_GOV_KEY'], about: 'Which federal rulemaking files deal with this, and can the public still comment?',
  caveat: 'Agencies do not check who public commenters are.', homepage: 'https://www.regulations.gov', hosts: ['api.regulations.gov'], accepts: ['topic', 'company', 'place'],
  async search(q, ctx) {
    const u = new URLSearchParams({ 'filter[searchTerm]': searchText(q), sort: '-postedDate', 'page[size]': '25' });
    const r = await ctx.getJSON(`https://api.regulations.gov/v4/documents?${u}`, { headers: auth(ctx), ttl: 3600 }); const items = parseRegulations(r.json, regulations, r); const total = r.json.meta?.totalElements ?? null;
    return { items, total, note: total > items.length ? `Showing the newest ${items.length} of ${nf(total)}.` : null };
  },
};

// ---------- courts ----------
const CL = 'https://www.courtlistener.com';
export const docketCore = (d) => (String(d || '').match(/^(?:\d:)?\d{2}-[a-z]{2}-\d{3,6}/i) || [String(d || '')])[0];
const COURT_CAUTION = 'A filing shows what one side claims. It is not a finding by the court.';
export function parseDockets(json, c, meta) {
  return need(json, 'results', 'CourtListener').map((d) => {
    const docs = arr(d.recap_documents).filter((x) => x?.entry_date_filed).sort((a, b) => String(b.entry_date_filed).localeCompare(String(a.entry_date_filed)));
    // The marked passage is what matched; the start of a filing is only its letterhead.
    const passage = cleanText(arr(d.recap_documents).find((x) => /<mark>/i.test(x?.snippet || ''))?.snippet).slice(0, 360);
    return makeItem(c, {
      kind: 'record', title: `${d.caseName}${d.docketNumber ? ` (${d.docketNumber})` : ''}`, summary: passage ? `Matching passage: “…${passage}…”` : docs[0] ? `Matching filing: ${docs[0].description || docs[0].short_description || ''}` : '', key: `docket:${d.docket_id}`, url: d.docket_absolute_url ? CL + d.docket_absolute_url : null, time: d.dateFiled, timeKind: 'filed', dateOnly: true, outletName: 'CourtListener', outletUrl: CL,
      facts: [['Court', d.court], ['Case number', d.docketNumber], ['Case filed', fmtDate(d.dateFiled)], ['Matching filing dated', docs[0] ? fmtDate(docs[0].entry_date_filed) : ''], ['Closed', d.dateTerminated ? fmtDate(d.dateTerminated) : ''], ['Judge', d.assignedTo], ['Type of case', d.suitNature], ['Legal basis', d.cause], ['Parties', arr(d.party).slice(0, 6).join('; ') + (arr(d.party).length > 6 ? `; and ${d.party.length - 6} more` : '')]],
      caution: COURT_CAUTION, links: docs.slice(0, 3).filter((x) => x.absolute_url).map((x) => ({ label: `Filing of ${fmtDate(x.entry_date_filed)}`, url: CL + x.absolute_url })),
    }, meta);
  });
}
// Exhibits run to thousands of pages, so the words must stand near each other, not merely somewhere in the same file.
const phrase = (q) => { const t = searchText(q); return /\s/.test(t) ? (t.startsWith('"') ? t : `"${t}"~60`) : `"${t.replaceAll('"', '')}"`; };
/** One entry per case, with its newest matching filing. A busy case would otherwise fill the whole list. */
function byCase(items) {
  const cases = new Map(); for (const i of items) { const k = (i.url || '').match(/\/docket\/(\d+)\//)?.[1] || i.id; if (!cases.has(k)) cases.set(k, []); cases.get(k).push(i); }
  return [...cases.values()].map((all) => { const [first, ...rest] = all.sort(byTime); if (rest.length) { first.facts.push(['Other matching filings', String(rest.length)]); first.links = rest.slice(0, 4).map((x) => ({ label: `Filing of ${fmtDate(x.time)}`, url: x.url })); } return first; });
}
const PARTIAL = 'CourtListener holds only part of the federal court record, so no result does not mean no case.';
const courtlistener = {
  id: 'courtlistener', name: 'CourtListener dockets', group: 'law', keys: ['COURTLISTENER_TOKEN'], about: 'Is there a federal court case, and who are the parties and judge?',
  caveat: 'Holds only filings that users or court feeds have shared. Names are not checked identities.',
  homepage: CL, hosts: ['www.courtlistener.com'], accepts: ['topic', 'person', 'company', 'docket'],
  async search(q, ctx) {
    const u = new URLSearchParams({ type: 'r', order_by: q.ids?.docket ? 'dateFiled desc' : 'score desc', highlight: 'on' }); if (q.ids?.docket) u.set('docket_number', docketCore(q.ids.docket)); else u.set('q', phrase(q));
    const r = await ctx.getJSON(`${CL}/api/rest/v4/search/?${u}`, { headers: { authorization: `Token ${ctx.getKey('COURTLISTENER_TOKEN')}` }, ttl: 3600, timeout: 25000 });
    const items = parseDockets(r.json, courtlistener, r); const total = r.json.count ?? null;
    return { items: items.sort(byTime), total, note: [total > items.length ? `Showing ${items.length} of ${nf(total)}.` : '', q.ids?.docket && items.length > 1 ? 'Courts reuse case numbers, so check the court name.' : '', PARTIAL].filter(Boolean).join(' ') };
  },
};
const courtFeeds = {
  id: 'court-filings', name: 'Court filings and opinions', group: 'law', about: 'What has just been filed or decided in US courts on this?',
  caveat: 'Shows only the 20 newest of each kind, from a partial collection.',
  homepage: CL, hosts: ['www.courtlistener.com'], accepts: ['topic', 'person', 'company', 'docket'], timeout: 40000, // the opinion search is slow, and must not cost us the filings
  async search(q, ctx) {
    const url = (type) => { const u = new URLSearchParams({ type, q: q.ids?.docket ? '' : phrase(q) }); if (q.ids?.docket) u.set('docket_number', docketCore(q.ids.docket)); return `${CL}/feed/search/?${u}`; };
    const jobs = [['Opinions', 'o', 'Court opinion']]; if (!getKey('COURTLISTENER_TOKEN') || q.ids?.docket) jobs.unshift(['Filings', 'r', 'Court filing']);
    const { ok, missing, cause } = await several(jobs.map(([name, t]) => [name, ctx.getFeed(url(t), { ttl: 900, timeout: 25000 })]));
    const found = ok.flatMap((r, i) => (r ? r.entries.map((e) => makeItem(courtFeeds, { kind: 'record', title: e.title, summary: e.summary, url: e.link && new URL(e.link, CL).href, key: e.id || e.link, time: e.publishedAt || e.updatedAt, timeKind: 'filed', dateOnly: true, outletName: 'CourtListener', outletUrl: CL, facts: [['Kind', jobs[i][2]], ['Court', e.author], ['Case number', q.ids?.docket ? docketCore(q.ids.docket) : '']], caution: jobs[i][1] === 'r' ? COURT_CAUTION : null }, r)) : [])); const items = q.ids?.docket ? found : byCase(found);
    complete(items, missing, cause);
    return { items: items.sort(byTime), note: [q.ids?.docket ? 'Courts reuse case numbers, so check the court name.' : `From the ${jobs.map(([n]) => `20 newest ${n.toLowerCase()}`).join(' and ')} that match.`, PARTIAL, ...missing].join(' ') };
  },
};
export default [federalRegister, whiteHouse, warDept, travelAdvice, embassies, congress, govinfo, regulations, courtlistener, courtFeeds];
