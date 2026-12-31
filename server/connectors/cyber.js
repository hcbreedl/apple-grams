// Vulnerabilities, exposed machines, malware sites and ransomware claims.
import { defineKey } from '../config.js';
import { HOST_PACING, SourceError, complete } from '../fetcher.js';
import { makeItem } from '../item.js';
import { countryByCode } from '../places.js';
import { cleanText, fold } from '../util.js';
import { badData, hits, num } from './geo.js';

HOST_PACING['services.nvd.nist.gov'] = 6000; // 5 requests in 30 seconds without a key
HOST_PACING['api.ransomware.live'] = 2000;
HOST_PACING['www.virustotal.com'] = 15000; // 4 a minute on the free plan
HOST_PACING['urlscan.io'] = 1000;
HOST_PACING['internetdb.shodan.io'] = 1000;
HOST_PACING['vulnerability.circl.lu'] = 500;
defineKey('NVD_API_KEY', { label: 'NVD (optional)', signup: 'https://nvd.nist.gov/developers/request-an-api-key', gives: 'Faster vulnerability lookups. Works without a key, only slower.' });
defineKey('ABUSECH_AUTH_KEY', { label: 'abuse.ch', signup: 'https://auth.abuse.ch/', gives: 'Known malware addresses, from URLhaus and ThreatFox.' });
defineKey('URLSCAN_API_KEY', { label: 'urlscan.io', signup: 'https://urlscan.io/user/signup', gives: 'What a website looked like and loaded, from past scans.' });
defineKey('VIRUSTOTAL_API_KEY', { label: 'VirusTotal', signup: 'https://www.virustotal.com/gui/join-us', gives: 'How many security companies flag a website or address. 500 lookups a day.' });

const join = (...parts) => parts.filter(Boolean).join(' ');
const FLAW = /\b(vulnerability|vulnerabilities|exploit|exploited|exploits|zero-day|zero day|0-day|patch|patched|cve|flaw|flaws|bug|vulnerabilidad)\b/;
const STOP = new Set(['cyber', 'cyberattack', 'cyberattacks', 'hack', 'hacked', 'hackers', 'hacking', 'ransomware', 'malware', 'vulnerability', 'vulnerabilities', 'exploit', 'exploited', 'exploits', 'zero', 'zero-day', '0-day', 'breach', 'breached', 'patch', 'patched', 'flaw', 'flaws', 'critical', 'attack', 'attacks', 'attackers', 'security', 'news', 'with', 'from', 'after', 'against', 'under', 'being', 'used', 'gang', 'group', 'hits', 'data', 'the', 'and', 'for', 'new', 'in', 'on', 'of', 'at', 'to', 'by', 'day', 'bug', 'botnet', 'phishing', 'server', 'servers', 'actively']);
const keywords = (q) => [...new Set(fold(q.text).split(/[^a-z0-9.-]+/).filter((w) => w.length > 2 && !STOP.has(w)))];
const cveLink = (id) => `https://nvd.nist.gov/vuln/detail/${id}`;
const SEVERITY = { CRITICAL: 'critical', HIGH: 'warning', MEDIUM: 'notice', LOW: 'info' };

// ---------- CISA known exploited vulnerabilities ----------
const KEV = 'https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json';
const KEV_MIRROR = 'https://raw.githubusercontent.com/cisagov/kev-data/develop/known_exploited_vulnerabilities.json';
export function parseKEV(json) { if (!Array.isArray(json?.vulnerabilities) || !json.vulnerabilities.length || !json.vulnerabilities[0].cveID) throw badData('CISA'); return { version: json.catalogVersion, list: json.vulnerabilities }; }
export function kevItem(connector, v, meta) {
  const gang = v.knownRansomwareCampaignUse;
  return makeItem(connector, { kind: 'record', key: v.cveID, title: `${v.cveID}: ${v.vulnerabilityName || `${v.vendorProject} ${v.product}`}`, summary: v.shortDescription, url: cveLink(v.cveID), time: v.dateAdded, dateOnly: true, timeKind: 'listed', severity: gang === 'Known' ? 'critical' : 'warning', facts: [['Product', `${v.vendorProject} ${v.product}`], ['Used in ransomware attacks', gang === 'Unknown' ? 'Not known (this does not mean no)' : gang], ['US agencies must fix by', v.dueDate], ['Agencies must check for break-ins', v.forensicTriage], ['What to do', v.requiredAction]] }, meta);
}
async function fetchKEV(ctx) {
  const opts = { ttl: 1800, persist: true, staleFor: 0, timeout: 20000, maxBytes: 20e6 };
  try { const r = await ctx.getJSON(KEV, opts); return { r, ...parseKEV(r.json), note: '' }; } catch (first) { try { const r = await ctx.getJSON(KEV_MIRROR, { ...opts, staleFor: 86400 }); return { r, ...parseKEV(r.json), note: 'Read from CISA’s copy on GitHub, because cisa.gov did not answer.' }; } catch { throw first; } }
}

// ---------- NVD, CIRCL, EPSS ----------
export function parseNVD(json) { if (!Array.isArray(json?.vulnerabilities)) throw badData('NVD'); return { total: num(json.totalResults), list: json.vulnerabilities.map((v) => v.cve).filter(Boolean) }; }
export function nvdItem(connector, c, meta) {
  const m = c.metrics || {}; const scored = [...(m.cvssMetricV40 || []), ...(m.cvssMetricV31 || []), ...(m.cvssMetricV30 || [])]; const s = scored.find((x) => x.type === 'Primary') || scored[0]; const old = !s && m.cvssMetricV2?.[0];
  const text = cleanText((c.descriptions || []).find((d) => d.lang === 'en')?.value); const weak = (c.weaknesses || []).flatMap((w) => w.description || []).map((d) => d.value).filter((v) => /^CWE-\d/.test(v)); const utc = (t) => (t && !/Z$/.test(t) ? `${t}Z` : t);
  return makeItem(connector, { kind: 'record', key: c.id, title: `${c.id}: ${text.length > 170 ? `${text.slice(0, 169)}…` : text || 'no description yet'}`, summary: text, url: cveLink(c.id), time: utc(c.published), timeKind: 'published', severity: SEVERITY[s?.cvssData?.baseSeverity] || null, facts: [['Severity score', s ? `${s.cvssData.baseScore} of 10, ${String(s.cvssData.baseSeverity || '').toLowerCase()} (CVSS ${s.cvssData.version})` : old ? `${old.cvssData?.baseScore} of 10 (old CVSS 2 scale)` : 'None yet'], ['Record status', c.vulnStatus], ['Type of flaw', [...new Set(weak)].join(', ')], ['Listed by CISA as exploited', c.cisaExploitAdd ? `Yes, ${c.cisaExploitAdd}` : null], ['Last changed', c.lastModified?.slice(0, 10)]], caution: !s && !old ? 'No score yet. That does not mean the risk is low.' : c.vulnStatus === 'Rejected' ? 'This record was withdrawn.' : null }, meta);
}
export function parseCIRCL(json) {
  if (json == null || (typeof json === 'object' && !Array.isArray(json) && !Object.keys(json).length)) return null;
  const cna = json.containers?.cna, meta = json.cveMetadata; if (!cna || !meta?.cveId) throw badData('CIRCL');
  const en = (list) => cleanText((list || []).find((d) => /^en/i.test(d.lang || ''))?.value); const all = [...(cna.metrics || []), ...(json.containers.adp || []).flatMap((a) => a.metrics || [])]; const s = all.map((m) => m.cvssV4_0 || m.cvssV3_1 || m.cvssV3_0).find(Boolean);
  return { id: meta.cveId, state: meta.state, published: meta.datePublished, updated: meta.dateUpdated, by: meta.assignerShortName, title: cleanText(cna.title), text: en(cna.descriptions) || en(cna.rejectedReasons), products: [...new Set((cna.affected || []).map((a) => cleanText([a.vendor, a.product].filter((x) => x && x !== 'n/a').join(' '))).filter(Boolean))], score: s ? { base: s.baseScore, word: s.baseSeverity, version: s.version } : null };
}
export function parseEPSS(json) { if ((json?.status && json.status !== 'OK') || !Array.isArray(json?.data)) throw badData('FIRST'); return json.data.map((d) => { const epss = num(d.epss), rank = num(d.percentile); if (!d.cve || epss == null || rank == null) throw badData('FIRST'); return { cve: d.cve, epss, rank, date: d.date }; }); }
const smallPct = (x) => (x >= 0.1 ? `${Math.round(x * 100)}%` : x >= 0.001 ? `${(x * 100).toFixed(1)}%` : 'under 0.1%');

// ---------- Shodan InternetDB ----------
export function parseInternetDB(json, ip) { if (json?.ip == null || !Array.isArray(json.ports)) { if (/no information/i.test(json?.detail || '')) return null; throw badData('Shodan'); } if (json.ip !== ip && !ip.includes(':')) throw badData('Shodan'); return json; }

// ---------- ransomware.live ----------
export function parseClaims(json) {
  const list = Array.isArray(json) ? json : Array.isArray(json?.victims) ? json.victims : null; if (!list) { if (json?.error) throw new SourceError(`ransomware.live reported an error: ${cleanText(json.error)}`, 'error'); throw badData('ransomware.live'); }
  const rows = list.map((v) => ({ victim: cleanText(v.victim ?? v.post_title), gang: cleanText(v.group ?? v.group_name), found: String(v.discovered || '').slice(0, 10), attack: String(v.attackdate ?? v.published ?? '').slice(0, 10), site: cleanText(v.domain ?? v.website), country: v.country, field: cleanText(v.activity), text: cleanText(v.description), url: /^https:\/\/(www\.)?ransomware\.live\//.test(v.url || '') ? v.url : null })).filter((v) => v.victim && v.gang);
  if (list.length && !rows.length) throw badData('ransomware.live'); return rows;
}
export function claimItem(connector, v, meta) { const day = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null); return makeItem(connector, { kind: 'record', key: `${v.gang}:${v.victim}:${v.found}`, title: `${v.gang} claims to have attacked ${v.victim}`, summary: v.text, url: v.url || 'https://www.ransomware.live/', time: day(v.found), dateOnly: true, timeKind: 'indexed', severity: 'notice', facts: [['Claimed by', v.gang], ['Country', v.country ? countryByCode(v.country)?.name || v.country : null], ['Website', v.site], ['Business', /not found|unknown/i.test(v.field) ? null : v.field], ['Attack date given', day(v.attack)]], caution: 'A criminal group’s own claim, not confirmed. Some are false, old, or name the wrong company.' }, meta); }
const RANSOM = 'https://api.ransomware.live/v2'; const RANSOM_FETCH = { ttl: 900, timeout: 20000, retries: 0, maxBytes: 20e6 };

// ---------- abuse.ch ----------
const AUTH = /auth|key|unauthori[sz]ed/i;
function abuseStatus(json, who, none) { const s = json?.query_status; if (typeof s !== 'string') throw badData(who); if (none.includes(s)) return false; if (s === 'ok') return true; throw new SourceError(AUTH.test(s) ? `${who} did not accept the abuse.ch key. Check it in Settings.` : `${who} refused the lookup: ${cleanText(s).replace(/_/g, ' ')}.`, AUTH.test(s) ? 'blocked' : 'error'); }
export function parseURLhaus(json) { if (!abuseStatus(json, 'URLhaus', ['no_results'])) return []; if (Array.isArray(json.urls)) return json.urls; if (json.url && json.id) return [json]; throw badData('URLhaus'); }
export function parseThreatFox(json) { if (!abuseStatus(json, 'ThreatFox', ['no_result', 'no_results'])) return []; if (!Array.isArray(json.data)) throw badData('ThreatFox'); return json.data; }
/** ThreatFox's search matches parts of words, so "ample.com" finds "example.com". Keeps only the host asked about, or names under it. */
export function iocIsFor(ioc, host) {
  const text = String(ioc || '').trim().toLowerCase(); const want = String(host || '').toLowerCase().replace(/^\[|\]$/g, ''); let h = '';
  try { h = new URL(/^[a-z][a-z0-9+.-]*:\/\//.test(text) ? text : `http://${(text.match(/:/g) || []).length > 1 && !text.startsWith('[') ? `[${text}]` : text}`).hostname.replace(/^\[|\]$/g, ''); } catch { return false; }
  return Boolean(want) && (h === want || h.endsWith(`.${want}`));
}
/** Malware addresses are shown in a form that cannot be opened by accident. */
export const defang = (u) => cleanText(u).replace(/^http/i, 'hxxp').replace(/\./g, '[.]');

// ---------- urlscan, VirusTotal ----------
export function parseUrlscan(json) { if (!Array.isArray(json?.results)) { if (json?.message) throw new SourceError(`urlscan.io refused the search: ${cleanText(json.message)}`, 'error'); throw badData('urlscan.io'); } return { total: num(json.total), days: num(json.search_date_limit_days), list: json.results.filter((x) => x?.task && x?.page) }; }
export function parseVirusTotal(json) { if (json?.error) throw new SourceError(`VirusTotal refused the lookup: ${cleanText(json.error.message || json.error.code)}`, 'error'); const a = json?.data?.attributes, s = a?.last_analysis_stats; if (!a) throw badData('VirusTotal'); if (!s) return { ...a, checked: 0, bad: 0, unsure: 0 }; return { ...a, bad: num(s.malicious) || 0, unsure: num(s.suspicious) || 0, checked: ['malicious', 'suspicious', 'harmless', 'undetected'].reduce((n, k) => n + (num(s[k]) || 0), 0) }; }

export default [
  {
    id: 'kev', name: 'CISA known exploited list', group: 'cyber', homepage: 'https://www.cisa.gov/known-exploited-vulnerabilities-catalog', hosts: ['www.cisa.gov', 'raw.githubusercontent.com'], timeout: 45000,
    about: 'Is this software flaw being used in real attacks?', caveat: 'A flaw that is not on the list may still be under attack.',
    accepts: ['cve', 'topic'], when: (q) => q.type === 'cve' || hits(q, FLAW),
    async search(q, ctx) {
      const { r, list, version, note } = await fetchKEV(ctx); const size = `Checked version ${version} (${list.length.toLocaleString('en-US')} flaws).`;
      if (q.type === 'cve') { const hit = list.filter((v) => v.cveID === q.ids.cve); return { items: hit.map((v) => kevItem(this, v, r)), note: join(hit.length ? 'CISA says this flaw has been used in real attacks.' : `${q.ids.cve} is not on CISA’s list. That does not mean nobody is using it.`, size, note) }; }
      const ks = keywords(q); const found = ks.length ? list.filter((v) => { const t = fold(`${v.vendorProject} ${v.product} ${v.vulnerabilityName}`); return ks.every((k) => t.includes(k)); }) : list.slice(0, 15);
      return { items: found.slice(0, 40).map((v) => kevItem(this, v, r)), total: found.length, note: join(ks.length ? `Matched on: ${ks.join(', ')}.` : 'The newest entries.', size, note) };
    },
    async panel(desk, ctx) { const { r, list, version, note } = await fetchKEV(ctx); return { items: [...list].sort((a, b) => String(b.dateAdded).localeCompare(String(a.dateAdded))).slice(0, 15).map((v) => kevItem(this, v, r)), note: join(`Newest entries, version ${version}.`, note) }; },
    panelTitle: 'Newly exploited flaws', panelTtl: 1800,
  },
  {
    id: 'nvd', name: 'US vulnerability database (NVD)', group: 'cyber', homepage: 'https://nvd.nist.gov/', hosts: ['services.nvd.nist.gov'], timeout: 45000,
    about: 'What is this flaw, how severe is it, and what does it affect?', caveat: 'New flaws can wait a long time for a score. No score does not mean low risk.',
    accepts: ['cve', 'topic'], when: (q) => q.type === 'cve' || (hits(q, FLAW) && keywords(q).length > 0),
    async search(q, ctx) {
      const key = ctx.getKey('NVD_API_KEY'); const get = (params, ttl) => ctx.getJSON(`https://services.nvd.nist.gov/rest/json/cves/2.0?${new URLSearchParams(params)}`, { ttl, timeout: 30000, headers: key ? { apiKey: key } : {}, maxBytes: 30e6 });
      if (q.type === 'cve') {
        let r; try { r = await get({ cveIds: q.ids.cve }, 3600); } catch (e) { if (e.status !== 404) throw e; r = await get({ cveId: q.ids.cve }, 3600); } // the parameter was renamed in 2026; older servers know only cveId
        const { list } = parseNVD(r.json); return { items: list.filter((c) => c.id === q.ids.cve).map((c) => nvdItem(this, c, r)), note: list.length ? '' : `NVD has no record of ${q.ids.cve}. It may be too new, reserved, or mistyped.` };
      }
      const end = Math.floor(Date.now() / 36e5) * 36e5; const days = Math.min(119, Math.max(30, (q.spanHours || 72) / 24)); const iso = (ms) => new Date(ms).toISOString().slice(0, 23); const ks = keywords(q);
      const r = await get({ keywordSearch: ks.join(' '), pubStartDate: iso(end - days * 864e5), pubEndDate: iso(end), resultsPerPage: '200' }, 1800); const { total, list } = parseNVD(r.json);
      const items = list.sort((a, b) => String(b.published).localeCompare(String(a.published))).slice(0, 40).map((c) => nvdItem(this, c, r));
      return { items, total, note: join(`Flaws published in the last ${Math.round(days)} days that mention: ${ks.join(', ')}.`, total > list.length && `NVD has ${total}; only the first ${list.length} were read, so newer ones may be missing.`) };
    },
  },
  {
    id: 'epss', name: 'EPSS exploit forecast', group: 'cyber', homepage: 'https://www.first.org/epss/', hosts: ['api.first.org'],
    about: 'How likely is this flaw to be attacked in the next 30 days?', caveat: 'A forecast from a statistical model. It does not say whether an attack has happened.',
    accepts: ['cve'],
    async search(q, ctx) { const r = await ctx.getJSON(`https://api.first.org/data/v1/epss?cve=${encodeURIComponent(q.ids.cve)}`, { ttl: 21600 }); const list = parseEPSS(r.json); return { items: list.map((d) => makeItem(this, { kind: 'metric', key: d.cve, title: `${smallPct(d.epss)} chance of attack in the next 30 days, higher than ${Math.floor(d.rank * 1000) / 10}% of known flaws`, url: `https://api.first.org/data/v1/epss?cve=${d.cve}`, time: d.date, dateOnly: true, timeKind: 'updated', severity: d.epss >= 0.5 ? 'warning' : d.epss >= 0.1 ? 'notice' : 'info' }, r)), note: join(list.length ? '' : `No forecast exists for ${q.ids.cve}. New flaws appear within a few days.`, 'Source: FIRST and Empirical Security.') }; },
  },
  {
    id: 'circl', name: 'CIRCL vulnerability lookup', group: 'cyber', homepage: 'https://vulnerability.circl.lu/', hosts: ['vulnerability.circl.lu'],
    about: 'What does the original record say, if NVD is slow or missing?', caveat: 'Copies the maker’s own description, which may play down the problem.',
    accepts: ['cve'],
    async search(q, ctx) {
      const r = await ctx.getJSON(`https://vulnerability.circl.lu/api/vulnerability/${encodeURIComponent(q.ids.cve)}`, { ttl: 3600, okStatuses: [404], maxBytes: 20e6 }); const c = r.status === 404 ? null : parseCIRCL(r.json);
      if (!c) return { items: [], note: `CIRCL has no record of ${q.ids.cve}.` };
      return { items: [makeItem(this, { kind: 'record', key: c.id, title: `${c.id}: ${c.title || c.text.slice(0, 170) || 'no description'}`, summary: c.text, url: `https://vulnerability.circl.lu/vuln/${c.id}`, time: c.published, timeKind: 'published', severity: SEVERITY[c.score?.word] || null, facts: [['Products', c.products.slice(0, 8).join('; ') + (c.products.length > 8 ? ` and ${c.products.length - 8} more` : '')], ['Severity score', c.score ? `${c.score.base} of 10${c.score.word ? `, ${c.score.word.toLowerCase()}` : ''} (CVSS ${c.score.version})` : 'None yet'], ['Record written by', c.by], ['Last changed', c.updated?.slice(0, 10)]], caution: c.state === 'REJECTED' ? 'This record was withdrawn.' : null }, r)] };
    },
  },
  {
    id: 'internetdb', name: 'Shodan InternetDB', group: 'cyber', homepage: 'https://internetdb.shodan.io/', hosts: ['internetdb.shodan.io'],
    about: 'Which services does this address expose to the internet?', caveat: 'Up to a week old. Flaws are guessed from version numbers, not tested.',
    accepts: ['ip'],
    async search(q, ctx) {
      const r = await ctx.getJSON(`https://internetdb.shodan.io/${encodeURIComponent(q.ids.ip)}`, { ttl: 21600, okStatuses: [404] }); const d = r.status === 404 ? null : parseInternetDB(r.json, q.ids.ip);
      if (!d) return { items: [], note: 'Shodan has nothing on this address. It may be unused, hidden behind a firewall, or not yet scanned.' };
      const flaws = d.vulns || []; const list = (a, n) => (a?.length ? `${a.slice(0, n).join(', ')}${a.length > n ? ` and ${a.length - n} more` : ''}` : null);
      return { items: [makeItem(this, { kind: 'infra', key: d.ip, title: `${d.ip}: ${d.ports.length} open port${d.ports.length === 1 ? '' : 's'}${flaws.length ? `, ${flaws.length} possible flaw${flaws.length === 1 ? '' : 's'}` : ''}`, url: `https://www.shodan.io/host/${d.ip}`, severity: flaws.length ? 'notice' : 'info', facts: [['Open ports', list(d.ports, 30)], ['Names', list(d.hostnames, 10)], ['Tags', list(d.tags, 10)], ['Possible flaws', list(flaws, 15)], ['Software', list(d.cpes, 10)]], caution: flaws.length ? 'The flaws are guessed from version numbers. Fixed systems often still show an old number.' : null }, r)] };
    },
  },
  {
    id: 'ransomware', name: 'ransomware.live claims', group: 'cyber', homepage: 'https://www.ransomware.live/', hosts: ['api.ransomware.live'], timeout: 45000,
    about: 'Has a ransomware gang claimed this organisation?', caveat: 'The free service allows about one search a minute. These are the criminals’ own claims. Some are false, old, or name the wrong company.',
    accepts: ['company', 'domain', 'topic'], when: (q) => q.type !== 'topic' || hits(q, /\b(ransomware|cyberattack|ciberataque|hack|hacked|hackers|breach|breached)\b/),
    async search(q, ctx) {
      if (q.type === 'topic' && q.place?.country) { const r = await ctx.getJSON(`${RANSOM}/countryvictims/${q.place.country}`, RANSOM_FETCH); const all = parseClaims(r.json).sort((a, b) => b.found.localeCompare(a.found)); return { items: all.slice(0, 30).map((v) => claimItem(this, v, r)), total: all.length, note: `Newest claims against organisations in ${q.place.name}. Unconfirmed.` }; }
      const words = q.type === 'domain' ? [q.ids.domain] : q.type === 'company' ? [fold(q.ids.name || q.text).replace(/\b(inc|llc|ltd|corp|corporation|company|plc|gmbh|s\.?a\.?|holdings|group)\b\.?/g, '').replace(/[.,]/g, ' ').trim()] : keywords(q); if (!words.join('')) { const r = await ctx.getJSON(`${RANSOM}/recentvictims`, RANSOM_FETCH); return { items: parseClaims(r.json).slice(0, 30).map((v) => claimItem(this, v, r)), note: 'Newest claims worldwide. Unconfirmed.' }; }
      const match = (v) => { const t = fold(`${v.victim} ${v.site}`); return words.every((w) => t.includes(w)); };
      const [a, b] = await Promise.allSettled([ctx.getJSON(`${RANSOM}/searchvictims/${encodeURIComponent(words.join(' '))}`, { ...RANSOM_FETCH, okStatuses: [404] }).then((r) => ({ r, list: r.status === 404 ? [] : parseClaims(r.json) })), ctx.getJSON(`${RANSOM}/recentvictims`, RANSOM_FETCH).then((r) => ({ r, list: parseClaims(r.json).filter(match) }))]);
      if (a.status === 'rejected' && b.status === 'rejected') throw a.reason;
      const seen = new Set(); const items = [a, b].flatMap((x) => (x.value ? x.value.list.map((v) => claimItem(this, v, x.value.r)) : [])).filter((i) => !seen.has(i.id) && seen.add(i.id));
      complete(items, [a.status === 'rejected' && 'The full search did not work, so only the newest claims were checked.', b.status === 'rejected' && 'The list of newest claims did not load.'], a.reason || b.reason);
      return { items: items.slice(0, 40), total: items.length, note: join(a.status === 'rejected' && 'The full search did not work, so only the newest claims were checked.', b.status === 'rejected' && 'The list of newest claims did not load.', items.length ? 'Unconfirmed claims. Check the name matches the organisation you mean.' : 'No gang’s claim matches. Many attacks are never claimed in public.') };
    },
    async panel(desk, ctx) { const r = await ctx.getJSON(`${RANSOM}/recentvictims`, RANSOM_FETCH); const all = parseClaims(r.json); const mine = desk.countries?.length ? all.filter((v) => desk.countries.includes(v.country)) : []; return { items: (mine.length ? mine : all).slice(0, 15).map((v) => claimItem(this, v, r)), note: join(desk.countries?.length && !mine.length && 'No recent claim names this desk’s countries. Showing the newest worldwide.', 'The gangs’ own claims, not confirmed.') }; },
    panelTitle: 'Ransomware claims', panelTtl: 1800,
  },
  {
    id: 'abusech', name: 'abuse.ch malware lists', group: 'cyber', homepage: 'https://urlhaus.abuse.ch/', hosts: ['urlhaus-api.abuse.ch', 'threatfox-api.abuse.ch'], keys: ['ABUSECH_AUTH_KEY'],
    about: 'Has this website or address been reported for spreading malware?', caveat: 'No report does not mean it is safe. Old reports may no longer apply.',
    accepts: ['domain', 'url', 'ip'],
    async search(q, ctx) {
      const auth = { 'auth-key': ctx.getKey('ABUSECH_AUTH_KEY') }; const host = q.ids.ip || q.ids.domain; const form = { method: 'POST', ttl: 1800, headers: { ...auth, 'content-type': 'application/x-www-form-urlencoded' } };
      const [a, b] = await Promise.allSettled([ctx.getJSON(`https://urlhaus-api.abuse.ch/v1/${q.type === 'url' ? 'url' : 'host'}/`, { ...form, body: new URLSearchParams(q.type === 'url' ? { url: q.ids.url } : { host }).toString() }).then((r) => parseURLhaus(r.json).map((u) => makeItem(this, { kind: 'record', key: `urlhaus:${u.id}`, title: `Malware address reported: ${defang(u.url).slice(0, 160)}`, url: u.urlhaus_reference || 'https://urlhaus.abuse.ch/', time: u.date_added, timeKind: 'listed', severity: u.url_status === 'online' ? 'critical' : 'notice', facts: [['State', u.url_status === 'online' ? 'Still active when last checked' : u.url_status], ['Threat', cleanText(u.threat).replace(/_/g, ' ')], ['Tags', (u.tags || []).join(', ')], ['Reported by', u.reporter]] }, r))), ctx.getJSON('https://threatfox-api.abuse.ch/api/v1/', { method: 'POST', ttl: 1800, headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify({ query: 'search_ioc', search_term: host }) }).then((r) => parseThreatFox(r.json).filter((t) => iocIsFor(t.ioc, host)).map((t) => makeItem(this, { kind: 'record', key: `threatfox:${t.id}`, title: `Linked to ${t.malware_printable || t.malware || 'malware'}: ${defang(t.ioc).slice(0, 140)}`, summary: t.threat_type_desc, url: `https://threatfox.abuse.ch/ioc/${t.id}/`, time: t.first_seen, timeKind: 'observed', severity: 'warning', facts: [['Confidence', t.confidence_level == null ? null : `${t.confidence_level}%`], ['Last seen', t.last_seen], ['Reported by', t.reporter]] }, r)))]);
      if (a.status === 'rejected' && b.status === 'rejected') throw a.reason; const items = [...(a.value || []), ...(b.value || [])];
      complete(items, [a.status === 'rejected' && `URLhaus did not answer (${a.reason.message})`, b.status === 'rejected' && `ThreatFox did not answer (${b.reason.message})`], a.reason || b.reason);
      return { items: items.slice(0, 60), total: items.length, note: join(a.status === 'rejected' && `URLhaus did not answer (${a.reason.message})`, b.status === 'rejected' && `ThreatFox did not answer (${b.reason.message})`, !items.length && 'Not reported in the lists that answered. That does not mean it is safe.') };
    },
  },
  {
    id: 'urlscan', name: 'urlscan.io past scans', group: 'cyber', homepage: 'https://urlscan.io/', hosts: ['urlscan.io'], keys: ['URLSCAN_API_KEY'],
    about: 'What did this website look like and connect to, and when?', caveat: 'Shows only scans other people made public. This dashboard never submits a new scan.',
    accepts: ['domain', 'url', 'ip'],
    async search(q, ctx) {
      const r = await ctx.getJSON(`https://urlscan.io/api/v1/search/?${new URLSearchParams({ q: q.type === 'ip' ? `page.ip:"${q.ids.ip}"` : `page.domain:${q.ids.domain} OR task.domain:${q.ids.domain}`, size: '50' })}`, { ttl: 1800, headers: { 'api-key': ctx.getKey('URLSCAN_API_KEY') } }); const { total, days, list } = parseUrlscan(r.json);
      return { items: list.map((x) => makeItem(this, { kind: 'record', key: x.task.uuid || x._id, title: `Scan of ${cleanText(x.page.url).slice(0, 180)}`, summary: x.page.title, url: `https://urlscan.io/result/${encodeURIComponent(x.task.uuid || x._id)}/`, time: x.task.time, timeKind: 'captured', facts: [['Page title', x.page.title], ['Server address', x.page.ip], ['Hosted in', x.page.country ? countryByCode(x.page.country)?.name || x.page.country : null], ['Host', x.page.asnname]] }, r)), total, note: join(!list.length && (days ? `No public scan of this was found in the last ${days} days.` : 'No public scan of this was found.'), days && list.length && `Only the last ${days} days were searched.`, q.type === 'url' && 'Shows scans of the whole website, not only this page.', total > list.length && `Showing ${list.length} of ${total.toLocaleString('en-US')}.`) };
    },
  },
  {
    id: 'virustotal', name: 'VirusTotal', group: 'cyber', homepage: 'https://www.virustotal.com/', hosts: ['www.virustotal.com'], keys: ['VIRUSTOTAL_API_KEY'], timeout: 40000,
    about: 'How many security companies flag this website or address?', caveat: 'One or two flags are often false alarms. Nothing is uploaded; only existing reports are read.',
    accepts: ['domain', 'url', 'ip'],
    async search(q, ctx) {
      const [path, page] = q.type === 'ip' ? [`ip_addresses/${q.ids.ip}`, `ip-address/${q.ids.ip}`] : q.type === 'domain' ? [`domains/${q.ids.domain}`, `domain/${q.ids.domain}`] : [`urls/${Buffer.from(q.ids.url).toString('base64url')}`, `search/${encodeURIComponent(encodeURIComponent(q.ids.url))}`];
      const r = await ctx.getJSON(`https://www.virustotal.com/api/v3/${path}`, { ttl: 21600, okStatuses: [404], retries: 0, headers: { 'x-apikey': ctx.getKey('VIRUSTOTAL_API_KEY') } }); if (r.status === 404) return { items: [], note: 'VirusTotal has no report on this. That does not mean it is safe.' };
      const v = parseVirusTotal(r.json); if (!v.checked) return { items: [], note: 'VirusTotal knows this but has no finished check.' };
      return { items: [makeItem(this, { kind: 'record', key: path, title: v.bad || v.unsure ? `${v.bad} of ${v.checked} security companies call it malicious${v.unsure ? `, ${v.unsure} suspicious` : ''}` : `None of ${v.checked} security companies flag it`, url: `https://www.virustotal.com/gui/${page}`, time: v.last_analysis_date, timeKind: 'updated', severity: v.bad >= 5 ? 'critical' : v.bad >= 3 ? 'warning' : v.bad || v.unsure ? 'notice' : 'info', facts: [['Network', v.as_owner], ['Country', v.country ? countryByCode(v.country)?.name || v.country : null], ['Page title', v.title], ['Known names', (v.names || []).slice(0, 5).join(', ')]], caution: v.bad > 0 && v.bad < 3 ? 'One or two flags are often false alarms.' : v.bad === 0 ? 'New harmful sites are often not flagged yet.' : null }, r)] };
    },
  },
];
