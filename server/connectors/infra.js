// Who runs a website, address or network, and how it is set up. Nothing here contacts the site itself.
import net from 'node:net';
import { HOST_PACING, SourceError, complete } from '../fetcher.js';
import { makeItem } from '../item.js';
import { countryByCode } from '../places.js';
import { cleanText } from '../util.js';
import { badData, notCovered, num, shortDate } from './geo.js';

HOST_PACING['api.certspotter.com'] = 1500;
HOST_PACING['crt.sh'] = 3000;
HOST_PACING['stat.ripe.net'] = 200;

const DAY = 864e5;
const join = (...parts) => parts.filter(Boolean).join(' ');
/** A list in words, cut to what one fact line can hold, always saying how many were left out. */
const listed = (a, n) => { if (!a?.length) return null; let out = String(a[0]), k = 1; while (k < a.length && k < n && out.length + String(a[k]).length < 360) { out += `, ${a[k]}`; k += 1; } return a.length > k ? `${out} and ${(a.length - k).toLocaleString('en-US')} more` : out; };
const countryName = (cc) => (cc ? countryByCode(String(cc).toUpperCase())?.name || cc : null);

// ---------- RDAP, the replacement for WHOIS ----------
const bits = (ip) => { // an address as one big number
  if (net.isIPv4(ip)) return ip.split('.').reduce((n, x) => n * 256n + BigInt(x), 0n);
  let s = ip.toLowerCase().split('%')[0]; const v4 = s.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/); if (v4) { const n = bits(v4[2]); s = `${v4[1]}${(n >> 16n).toString(16)}:${(n & 65535n).toString(16)}`; }
  const [a, b] = s.split('::'); const left = a ? a.split(':') : [], right = b ? b.split(':') : []; const all = s.includes('::') ? [...left, ...Array(8 - left.length - right.length).fill('0'), ...right] : left; return all.reduce((n, x) => n * 65536n + BigInt(`0x${x}`), 0n);
};
/** Finds the official registry server for a website, address or network in IANA's list. Null when IANA lists none. */
export function registryFor(json, type, key) {
  if (!Array.isArray(json?.services)) throw badData('IANA'); let best = null; const size = type === 'ip' && key.includes(':') ? 128 : 32;
  for (const [ranges, servers] of json.services) for (const r of ranges) {
    let score = -1;
    if (type === 'domain') { const suffix = String(r).toLowerCase(); if (key === suffix || key.endsWith(`.${suffix}`)) score = suffix.length; } else if (type === 'asn') { const [a, b = a] = String(r).split('-').map(Number); if (Number(key) >= a && Number(key) <= b) score = 1; } else { const [base, len] = String(r).split('/'); const drop = BigInt(size - Number(len)); if (net.isIP(base) === net.isIP(key) && bits(base) >> drop === bits(key) >> drop) score = Number(len); }
    const url = servers.find((s) => /^https:\/\//.test(s)); if (score > (best?.score ?? -1) && url) best = { score, url: url.replace(/\/?$/, '/') };
  }
  return best?.url || null;
}
const HIDDEN = /redacted|privacy|protected|withheld|not disclosed|whoisguard|statutory masking/i;
export function parseRDAP(json) {
  if (json?.errorCode) throw new SourceError(`The registry answered with an error: ${cleanText(json.title || json.errorCode)}`, 'error');
  if (!json || (!json.objectClassName && !json.ldhName && !json.handle && !Array.isArray(json.entities))) throw badData('The registry');
  const when = (a) => (json.events || []).find((e) => e.eventAction === a)?.eventDate || null; const all = []; const walk = (list) => { for (const e of list || []) { all.push(e); walk(e.entities); } }; walk(json.entities);
  const card = (e, f) => cleanText((e.vcardArray?.[1] || []).find((x) => x[0] === f)?.[3]); const named = (role) => all.filter((e) => (e.roles || []).includes(role)).sort((a, b) => (card(b, 'kind') === 'org') - (card(a, 'kind') === 'org')).map((e) => card(e, 'org') || card(e, 'fn')).filter(Boolean);
  // RIPE lists the handles that may edit a record as registrants too; those are not who holds the address.
  const owner = all.filter((e) => (e.roles || []).includes('registrant') && !/^(mnt|maint)-|-(mnt|maint)$|-mnt-/i.test(card(e, 'org') || card(e, 'fn') || e.handle || '')).sort((a, b) => (card(b, 'kind') === 'org') - (card(a, 'kind') === 'org')).map((e) => card(e, 'org') || card(e, 'fn')).filter(Boolean);
  return { name: json.ldhName || json.name || json.handle, title: json.name, handle: json.handle, start: json.startAddress, end: json.endAddress, country: json.country, registered: when('registration'), expires: when('expiration'), changed: when('last changed'), registrar: named('registrar')[0] || null, owner: owner.find((o) => !HIDDEN.test(o)) || null, hidden: owner.some((o) => HIDDEN.test(o)), servers: (json.nameservers || []).map((n) => String(n.ldhName || '').toLowerCase()).filter(Boolean), status: json.status || [], signed: json.secureDNS?.delegationSigned };
}
const age = (days) => (days < 60 ? `${days} days` : days < 730 ? `${Math.floor(days / 30.44)} months` : `${Math.floor(days / 365.25)} years`);
export function rdapItem(connector, d, { type, key }, meta, now = Date.now()) {
  const days = d.registered ? Math.floor((now - Date.parse(d.registered)) / DAY) : null; const held = d.owner ? `, held by ${d.owner}` : ''; const young = type === 'domain' && days != null && days < 90; const date = (t) => (t ? shortDate(Date.parse(t)) : null);
  const title = type === 'domain' ? (days == null ? `${key}: the registry gives no registration date` : `${key} was registered on ${date(d.registered)}, ${age(days)} ago${held}`) : type === 'asn' ? `AS${key}: ${d.title || d.owner || d.handle || 'no name given'}${d.title ? held : ''}` : d.title || d.handle ? `${key} is in the block ${d.title || d.handle}${held}` : `${key}${held.slice(1) || ': the register gives no holder'}`;
  return makeItem(connector, { kind: 'infra', key: `${type}:${key}`, title, url: `https://client.rdap.org/?type=${type === 'asn' ? 'autnum' : type}&object=${encodeURIComponent(key)}`, time: d.registered, timeKind: 'filed', severity: young ? 'warning' : 'info', facts: [['Registered', date(d.registered)], ['Last changed', date(d.changed)], ['Expires', date(d.expires)], ['Registered through', d.registrar], ['Owner', d.owner || (type === 'domain' ? (d.hidden ? 'Hidden by the registry' : 'Not given') : null)], ['Address range', d.start && `${d.start} to ${d.end}`], ['Country in the register', countryName(d.country)], ['Name servers', listed(d.servers, 6)], ['Status', listed(d.status, 6)], ['Signed (DNSSEC)', d.signed == null ? null : d.signed ? 'Yes' : 'No']], caution: young ? `Registered only ${days} days ago. Fake news and scam sites are often this new.` : type === 'ip' ? 'Shows who the address block was given to, not who uses it or where the machine stands.' : null }, meta);
}
const TWO_PART = /^(co|com|org|net|gov|gob|gouv|edu|ac|mil|info)\.[a-z]{2}$/;
export function parentNames(domain) { const parts = domain.split('.'); const out = []; for (let i = 0; i <= parts.length - 2; i += 1) { const d = parts.slice(i).join('.'); if (i && TWO_PART.test(d)) break; out.push(d); } return out.slice(-3); }

// ---------- certificates ----------
export function parseCertSpotter(json) {
  if (!Array.isArray(json)) { if (json?.message || json?.code) throw new SourceError(`Cert Spotter refused the search: ${cleanText(json.message || json.code)}`, 'error'); throw badData('Cert Spotter'); }
  return json.map((c) => { if (!c?.id || !Array.isArray(c.dns_names)) throw badData('Cert Spotter'); return { id: String(c.id), names: c.dns_names, from: c.not_before, to: c.not_after, issuer: cleanText(c.issuer?.friendly_name || c.issuer?.name), revoked: c.revoked, url: c.cert_sha256 ? `https://crt.sh/?q=${c.cert_sha256}` : null }; });
}
export function parseCrtSh(json) {
  if (!Array.isArray(json)) throw badData('crt.sh'); const zone = (t) => (t && !/Z$/.test(t) ? `${t}Z` : t); const seen = new Map();
  for (const c of json) { if (!c?.id || typeof c.name_value !== 'string') throw badData('crt.sh'); const k = `${c.serial_number || c.id}`; if (!seen.has(k)) seen.set(k, { id: String(c.id), names: c.name_value.split('\n'), from: zone(c.not_before), to: zone(c.not_after), issuer: (c.issuer_name?.match(/\bO="?([^,"]+)/) || [])[1] || c.issuer_name, url: `https://crt.sh/?id=${c.id}` }); }
  return [...seen.values()];
}
export function certItems(connector, certs, domain, meta, partial) {
  const names = [...new Set(certs.flatMap((c) => c.names.map((n) => n.toLowerCase())))]; const own = names.filter((n) => n === domain || n.endsWith(`.${domain}`)).sort((a, b) => a.length - b.length || a.localeCompare(b)), other = names.filter((n) => !own.includes(n)); const sorted = [...certs].sort((a, b) => String(b.from).localeCompare(String(a.from))); const first = sorted.at(-1)?.from;
  const head = makeItem(connector, { kind: 'infra', key: `names:${domain}`, title: `${own.length} name${own.length === 1 ? '' : 's'} under ${domain} appear in its certificates${partial ? ' read so far' : ''}`, url: `https://crt.sh/?q=${encodeURIComponent(`%.${domain}`)}`, time: sorted[0].from, timeKind: 'issued', facts: [['Names', listed(own, 40)], ['Other websites on the same certificates', listed(other, 25)], ['Oldest certificate found', first?.slice(0, 10)], ['Certificates read', certs.length]], caution: other.length ? 'Sharing a certificate can mean the same owner, or only the same hosting company.' : null }, meta);
  return [head, ...sorted.slice(0, 12).map((c) => makeItem(connector, { kind: 'infra', key: `cert:${c.id}`, title: `Certificate for ${listed(c.names, 4)}`, url: c.url || `https://crt.sh/?q=${encodeURIComponent(domain)}`, time: c.from, timeKind: 'issued', facts: [['Issued by', c.issuer], ['Valid until', c.to?.slice(0, 10)], ['Withdrawn', c.revoked === true ? 'Yes' : null]] }, meta))];
}

// ---------- DNS ----------
const RECORDS = { A: [1, 'Address (IPv4)'], AAAA: [28, 'Address (IPv6)'], CNAME: [5, 'Points to'], MX: [15, 'Mail goes to'], NS: [2, 'Name servers'], TXT: [16, 'Text records'] };
const DNS_FAILED = { 1: 'the question was malformed', 2: 'the site’s own name servers failed to answer', 4: 'this kind of question is not supported', 5: 'the name server refused' };
export function parseDNS(json, type) { if (!Number.isInteger(json?.Status)) throw badData('Cloudflare DNS'); if (json.Status === 3) return null; if (json.Status) throw new SourceError(`No DNS answer: ${DNS_FAILED[json.Status] || `code ${json.Status}`}.`, 'error'); return (json.Answer || []).filter((a) => a.type === RECORDS[type][0]).map((a) => ({ data: String(a.data).replace(/^"|"$/g, '').replace(/" "/g, ''), ttl: a.TTL })); }

// ---------- RIPEstat ----------
export function parseRIPE(json) { if (json?.status !== 'ok') { const m = (json?.messages || []).find((x) => x[0] === 'error')?.[1]; if (json?.status || m) throw new SourceError(`RIPEstat could not answer: ${cleanText(m || json.status).slice(0, 160)}`, 'error'); throw badData('RIPEstat'); } if (!json.data || typeof json.data !== 'object') throw badData('RIPEstat'); return json.data; }
const seenBy = (v) => (v?.total_ris_peers > 0 && num(v.ris_peers_seeing) != null ? `${v.ris_peers_seeing} of ${v.total_ris_peers} listening points` : null);
const ripeURL = (what, resource) => `https://stat.ripe.net/data/${what}/data.json?resource=${encodeURIComponent(resource)}&sourceapp=personal-dashboard`;
const utc = (t) => (t && !/(Z|[+-]\d\d:?\d\d)$/.test(t) ? `${t}Z` : t);

export default [
  {
    id: 'rdap', name: 'Domain and address register', group: 'infra', homepage: 'https://client.rdap.org/', hosts: ['data.iana.org', 'rdap.verisign.com', 'rdap.publicinterestregistry.org', 'rdap.arin.net', 'rdap.db.ripe.net', 'rdap.apnic.net', 'rdap.lacnic.net', 'rdap.afrinic.net'], timeout: 45000,
    about: 'Who registered this website, address or network, and when?', caveat: 'Owners of websites are usually hidden. Some countries, probably Cuba (.cu) among them, have no such service. Asks the official registry that IANA names, so other registry servers may be contacted too.',
    accepts: ['domain', 'url', 'ip', 'asn'],
    async search(q, ctx) {
      const type = q.type === 'asn' ? 'asn' : q.type === 'ip' || net.isIP(q.ids.domain || '') ? 'ip' : 'domain'; const key = type === 'asn' ? q.ids.asn : type === 'ip' ? q.ids.ip || q.ids.domain : q.ids.domain.toLowerCase();
      const file = type === 'domain' ? 'dns' : type === 'asn' ? 'asn' : key.includes(':') ? 'ipv6' : 'ipv4'; const boot = await ctx.getJSON(`https://data.iana.org/rdap/${file}.json`, { ttl: 86400, persist: true, staleFor: 30 * 86400 }); const base = registryFor(boot.json, type, key);
      if (!base) throw notCovered(type === 'domain' ? `the registry for .${key.split('.').pop()} offers no open lookup service. Try its own website.` : 'no registry is listed for this.');
      for (const name of type === 'domain' ? parentNames(key) : [key]) {
        const r = await ctx.getJSON(`${base}${type === 'asn' ? 'autnum' : type}/${type === 'ip' ? name : encodeURIComponent(name)}`, { ttl: 3600, okStatuses: [404], headers: { accept: 'application/rdap+json, application/json' } }).catch((e) => { if (type === 'domain' && name !== parentNames(key).at(-1) && (e.status === 400 || e.kind === 'bad-data')) return { status: 404 }; throw e; });
        if (r.status === 404) continue; return { items: [rdapItem(this, parseRDAP(r.json), { type, key: name }, r)], note: name === key ? '' : `This is the record of ${name}, the registered name above ${key}.` };
      }
      return { items: [], note: type === 'domain' ? `The registry has no record of ${key}. It is not registered, or was only just registered or removed.` : 'The registry has no record of this.' };
    },
  },
  {
    id: 'certs', name: 'Certificate logs', group: 'infra', homepage: 'https://crt.sh/', hosts: ['api.certspotter.com', 'crt.sh'], timeout: 65000,
    about: 'Which other sites does the owner run, and when did they first go online?', caveat: 'A listed name may never have been used. Free lookups are limited to a few an hour.',
    accepts: ['domain', 'url'],
    async search(q, ctx) {
      const d = q.ids.domain.toLowerCase(); if (net.isIP(d)) throw notCovered('this is a bare address, not a website name.'); const opts = { ttl: 21600, persist: true, timeout: 20000, retries: 0, maxBytes: 30e6 };
      try {
        const url = `https://api.certspotter.com/v1/issuances?domain=${encodeURIComponent(d)}&include_subdomains=true&expand=dns_names&expand=issuer`; let r = await ctx.getJSON(url, opts); const first = r; const all = parseCertSpotter(r.json); let more = all.length >= 100; let cut = '';
        for (let i = 0; i < 2 && more; i += 1) { try { r = await ctx.getJSON(`${url}&after=${encodeURIComponent(all.at(-1).id)}`, opts); const next = parseCertSpotter(r.json); all.push(...next); more = next.length >= 100; } catch (e) { cut = e.message; break; } }
        return { items: all.length ? certItems(this, all, d, first, more) : [], note: join(all.length ? 'Only certificates that are still valid, so older history is missing. See crt.sh for that.' : 'No certificate that is valid today was found. The site may be offline, or not use https.', more && `There are more than were read${cut ? ` (${cut})` : ''}; the newest may be missing.`, 'Source: Cert Spotter.') };
      } catch (first) {
        try { const r = await ctx.getJSON(`https://crt.sh/?q=${encodeURIComponent(`%.${d}`)}&output=json`, opts); const all = parseCrtSh(r.json); return { items: all.length ? certItems(this, all, d, r) : [], note: join(all.length ? 'Includes expired certificates.' : 'No certificate was ever logged for names under this site.', 'Read from crt.sh, because Cert Spotter did not answer.') }; } catch (second) { throw new SourceError(`Neither certificate log answered. Cert Spotter: ${first.message} crt.sh: ${second.message}`, first.kind); }
      }
    },
  },
  {
    id: 'dns', name: 'DNS records', group: 'infra', homepage: 'https://one.one.one.one/dns/', hosts: ['cloudflare-dns.com'],
    about: 'Does this site exist right now, and who hosts it and its mail?', caveat: 'Shows this moment only. Many sites sit behind a service such as Cloudflare, which hides the real host.',
    accepts: ['domain', 'url'],
    async search(q, ctx) {
      const d = q.ids.domain.toLowerCase(); if (net.isIP(d)) throw notCovered('this is a bare address, not a website name.');
      const types = Object.keys(RECORDS); const got = await Promise.allSettled(types.map((t) => ctx.getJSON(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(d)}&type=${t}`, { ttl: 300, staleFor: 0, headers: { accept: 'application/dns-json' } }).then((r) => ({ r, list: parseDNS(r.json, t) })))); const good = got.filter((g) => g.value);
      if (!good.length) throw got[0].reason; if (good.some((g) => g.value.list === null)) return { items: [], note: `${d} does not exist in DNS right now. It is not registered, was switched off, or is mistyped.` };
      const bad = types.filter((_, i) => got[i].status === 'rejected');
      const items = types.flatMap((t, i) => { const v = got[i].value; return v?.list?.length ? [makeItem(this, { kind: 'infra', key: `${d}:${t}`, title: `${RECORDS[t][1]}: ${listed(v.list.map((x) => (t === 'MX' ? x.data.replace(/^\d+ /, '') : x.data).replace(/\.$/, '')), t === 'TXT' ? 3 : 6)}`, url: `https://dns.google/query?name=${encodeURIComponent(d)}&rr_type=${t}`, time: v.r.fetchedAt, timeKind: 'observed', facts: v.list.slice(0, 25).map((x, n) => [`${t} ${n + 1}`, x.data]) }, v.r)] : []; });
      complete(items, bad.length && `No answer for: ${bad.join(', ')}.`, got.find((g) => g.reason)?.reason);
      return { items, note: join(!items.length && 'The name exists but has none of the usual records.', bad.length && `No answer for: ${bad.join(', ')} (${got[types.indexOf(bad[0])].reason.message})`) };
    },
  },
  {
    id: 'ripestat', name: 'RIPEstat routing', group: 'infra', homepage: 'https://stat.ripe.net/', hosts: ['stat.ripe.net'], timeout: 40000,
    about: 'Which network runs this address, and can the rest of the internet reach it?', caveat: 'Shows routes, not working connections. A network can stay visible while its users have no power.',
    accepts: ['ip', 'asn'],
    async search(q, ctx) {
      const asn = q.type === 'asn'; const res = asn ? `AS${q.ids.asn}` : q.ids.ip; const get = (what, x = res) => ctx.getJSON(ripeURL(what, x), { ttl: 900, timeout: 25000 }).then((r) => ({ r, d: parseRIPE(r.json) }));
      const [a, b] = await Promise.allSettled(asn ? [get('as-overview'), get('routing-status')] : [get('prefix-overview'), get('reverse-dns-ip')]); if (a.status === 'rejected') throw a.reason;
      const d = a.value.d, s = b.value?.d || {}; if (asn ? d.announced == null && !d.holder : !Array.isArray(d.asns)) throw badData('RIPEstat'); const at = utc(d.query_time || d.query_endtime || s.query_time); const failed = b.status === 'rejected' && (asn ? `Routing details did not load (${b.reason.message})` : `The machine’s name did not load (${b.reason.message})`);
      const old = at && Date.now() - Date.parse(at) > DAY && `RIPEstat’s data is from ${shortDate(Date.parse(at))}, so it may be out of date.`;
      const item = asn ? makeItem(this, { kind: 'infra', key: res, title: `${res}, ${d.holder || 'no name given'}: ${d.announced === false ? 'not visible on the internet' : 'visible on the internet'}`, url: `https://stat.ripe.net/${res}`, time: at, timeKind: 'observed', severity: d.announced === false ? 'warning' : 'info', facts: [['Seen by (IPv4)', seenBy(s.visibility?.v4)], ['Seen by (IPv6)', seenBy(s.visibility?.v6)], ['Address blocks announced (IPv4)', s.announced_space?.v4?.prefixes], ['Addresses announced (IPv4)', s.announced_space?.v4?.ips?.toLocaleString?.('en-US')], ['Neighbour networks', s.observed_neighbours], ['First seen', s.first_seen?.time?.slice(0, 10)]] }, a.value.r)
        : makeItem(this, { kind: 'infra', key: res, title: d.asns.length ? `${res} belongs to ${listed(d.asns.map((x) => `AS${x.asn}${x.holder ? ` (${x.holder})` : ''}`), 3)}` : `${res} is not announced on the internet right now`, url: `https://stat.ripe.net/${encodeURIComponent(res)}`, time: at, timeKind: 'observed', severity: d.asns.length ? 'info' : 'notice', facts: [['Announced block', d.asns.length ? d.resource : null], ['Machine name (reverse DNS)', listed([].concat(s.result || []), 5)], ['Address family block', d.block?.desc || d.block?.name]] }, a.value.r);
      return { items: [item], note: join(failed, old, 'Source: RIPE NCC.') };
    },
  },
];
