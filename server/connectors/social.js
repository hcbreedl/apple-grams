// Public posts. Leads, not evidence.
import { defineKey } from '../config.js';
import { deskFirst, makeItem } from '../item.js';
import { HOST_PACING, SourceError, complete } from '../fetcher.js';
import { cleanText, sinceISO } from '../util.js';
import { tokens } from '../analyze.js';
import { countryByCode } from '../places.js';
import { byNewest, dedupe, failedNote, orFailed, feedMatch, isTelegram, joinNotes, newsWordings, settle } from './news.js';

HOST_PACING['t.me'] = 800; // unpublished limit
HOST_PACING['bsky.social'] = 500;

defineKey('BLUESKY_HANDLE', { label: 'Bluesky handle', signup: 'https://bsky.app/', gives: 'Search of public Bluesky posts. Use the handle of a free account, such as name.bsky.social.', notSecret: true });
defineKey('BLUESKY_APP_PASSWORD', { label: 'Bluesky app password', signup: 'https://bsky.app/settings/app-passwords', gives: 'Search of public Bluesky posts. Create an app password for this. Do not use your main password.' });

const cut = (text, n) => { if (text.length <= n) return text; const s = text.slice(0, n); return `${s.slice(0, Math.max(s.lastIndexOf(' '), n - 30)).trim()}…`; };
const titled = (text) => ({ title: cut(text, 220), summary: text.length > 220 ? text : '' });

// ---------- Bluesky ----------
const APPVIEW = 'did:web:api.bsky.app#bsky_appview';
let session = null; let pending = null; let loginPause = 0;
/** Tokens are only ever sent to Bluesky's own servers. */
export function sessionServer(didDoc) {
  const s = (didDoc?.service || []).find((x) => String(x?.id || '').endsWith('#atproto_pds'))?.serviceEndpoint;
  try { const u = new URL(s); if (u.protocol === 'https:' && !u.port && (u.hostname === 'bsky.social' || u.hostname.endsWith('.host.bsky.network'))) return u.origin; } catch { /* fall back below */ }
  return 'https://bsky.social';
}
export function parseSession(json) {
  if (!json?.accessJwt || !json.refreshJwt) throw new SourceError('Bluesky’s sign-in reply was not understood.', 'bad-data');
  return { access: json.accessJwt, refresh: json.refreshJwt, server: sessionServer(json.didDoc) };
}
export function cleanHandle(h) { const s = String(h || '').trim().replace(/^@/, ''); return /[.@:]/.test(s) ? s : `${s}.bsky.social`; }
const once = { noStore: true, ttl: 0, staleFor: 0, retries: 0 };
async function signIn(ctx, who) {
  if (Date.now() < loginPause) throw new SourceError('Bluesky is limiting sign-ins. Search will work again in about 15 minutes.', 'rate-limited', 429);
  if (session && session.who === who && session.refresh) {
    try {
      const r = await ctx.getJSON(`${session.server}/xrpc/com.atproto.server.refreshSession`, { ...once, method: 'POST', headers: { authorization: `Bearer ${session.refresh}` }, signal: ctx.signal });
      return { ...parseSession(r.json), who };
    } catch (e) { if (![400, 401].includes(e.status)) throw e; session = null; }
  }
  try {
    const r = await ctx.getJSON('https://bsky.social/xrpc/com.atproto.server.createSession', { ...once, method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identifier: cleanHandle(ctx.getKey('BLUESKY_HANDLE')), password: ctx.getKey('BLUESKY_APP_PASSWORD') }), signal: ctx.signal });
    return { ...parseSession(r.json), who };
  } catch (e) {
    if (e.status === 429) { loginPause = Date.now() + 15 * 60e3; throw new SourceError('Bluesky is limiting sign-ins. Search will work again in about 15 minutes.', 'rate-limited', 429); }
    if ([400, 401].includes(e.status)) throw new SourceError('Bluesky did not accept the handle or app password. Check both in Settings.', 'blocked', e.status);
    throw e;
  }
}
async function getSession(ctx, renew = false) {
  const who = `${ctx.getKey('BLUESKY_HANDLE')}\u0000${ctx.getKey('BLUESKY_APP_PASSWORD')}`;
  if (!renew && session?.who === who) return session;
  pending ??= signIn(ctx, who).then((s) => { session = s; return s; }).finally(() => { pending = null; });
  return pending;
}
export function resetBlueskySession() { session = null; pending = null; loginPause = 0; }
const ADULT = new Set(['porn', 'sexual', 'nudity', 'graphic-media']);
export function parseBluesky(json) {
  if (!Array.isArray(json?.posts)) throw new SourceError('Bluesky’s reply has no post list.', 'bad-data');
  const adult = []; const rows = [];
  for (const p of json.posts) {
    if (!p?.uri || !p.author) continue;
    if ((p.labels || []).some((l) => ['porn', 'sexual', 'nudity'].includes(l?.val))) { adult.push(p.uri); continue; }
    const rec = p.record || {}; const ext = rec.embed?.external || rec.embed?.media?.external || null;
    const text = cleanText(rec.text) || cleanText(ext?.title);
    const handle = p.author.handle && p.author.handle !== 'handle.invalid' ? p.author.handle : p.author.did; const id = p.uri.split('/').pop();
    const seen = Date.parse(p.indexedAt), claimed = Date.parse(rec.createdAt);
    const gap = Number.isFinite(seen) && Number.isFinite(claimed) && Math.abs(seen - claimed) > 3600e3;
    rows.push({
      kind: 'social', ...titled(text || 'Post without text'), key: p.uri, url: `https://bsky.app/profile/${handle}/post/${id}`,
      time: p.indexedAt || null, timeKind: 'posted', author: p.author.displayName ? `${p.author.displayName} (@${handle})` : `@${handle}`, lang: rec.langs?.[0] || null, outletName: 'Bluesky',
      facts: [['Likes', p.likeCount], ['Reposts', p.repostCount], ['Replies', p.replyCount], ['Account check', p.author.verification?.verifiedStatus === 'valid' ? 'Verified by Bluesky or a trusted organisation' : null], ['Reply', rec.reply ? 'Part of a conversation. Open it for context.' : null], ['Links to', ext?.uri]],
      caution: gap ? `The poster’s app gave a different time: ${new Date(claimed).toISOString().slice(0, 16).replace('T', ' ')} UTC. That time can be set by the poster.` : (p.labels || []).some((l) => ADULT.has(l?.val)) ? 'Labelled as graphic.' : null,
      links: ext?.uri ? [{ label: 'Linked page', url: ext.uri }] : [],
    });
  }
  return { rows, adult };
}
const bluesky = {
  id: 'bluesky', name: 'Bluesky search', group: 'social',
  about: 'What people, reporters and officials are posting right now.',
  caveat: 'Anyone can post anything. Check who the account belongs to and whether pictures are new.',
  homepage: 'https://bsky.app/', hosts: ['bsky.social', '*.host.bsky.network'], keys: ['BLUESKY_HANDLE', 'BLUESKY_APP_PASSWORD'],
  accepts: ['topic', 'place', 'person', 'company', 'vessel', 'aircraft', 'cve'], when: (q) => newsWordings(q).length > 0, timeout: 40000,
  async search(q, ctx) {
    const words = newsWordings(q);
    const ask = async (w) => {
      const path = `/xrpc/app.bsky.feed.searchPosts?q=${encodeURIComponent(w.exact ? `"${w.or || w.text}"` : w.text)}&sort=latest&limit=100&since=${encodeURIComponent(sinceISO(q.spanHours))}`;
      const go = (s) => ctx.getJSON(s.server + path, { ttl: 60, staleFor: 0, headers: { authorization: `Bearer ${s.access}`, 'atproto-proxy': APPVIEW }, signal: ctx.signal });
      const s = await getSession(ctx);
      try { return await go(s); } catch (e) {
        if (e.status !== 401 && !(e.status === 400 && /ExpiredToken|InvalidToken/.test(e.detail || ''))) throw e;
        return go(session && session.access !== s.access ? session : await getSession(ctx, true));
      }
    };
    const { ok, failed } = await settle(words.map((w) => ({ label: w.lang === 'es' ? 'The Spanish search' : 'The English search', w, run: () => ask(w) })));
    const hidden = new Set(); let full = false; const items = [];
    for (const { value: r, w } of ok) {
      const p = parseBluesky(r.json); p.adult.forEach((u) => hidden.add(u)); if (r.json.posts.length >= 100) full = true;
      for (const f of p.rows) if (!w.any || feedMatch(`${f.title} ${f.summary}`, [w])) items.push(makeItem(bluesky, f, r));
    }
    return { items: orFailed(dedupe(items).sort(byNewest), failed), note: joinNotes(failedNote(failed), full && 'Showing the newest 100 posts per search.', hidden.size && `${hidden.size} adult ${hidden.size === 1 ? 'post was' : 'posts were'} left out.`) };
  },
};

// ---------- Telegram ----------
// Public channels whose web preview was confirmed in lists or search results in December 2026.
// `where`: countries the channel is useful for. No list means it follows conflicts everywhere.
export const TELEGRAM_CHANNELS = [
  { handle: 'presidenciaCuba', name: 'Presidency of Cuba', runBy: 'The Cuban government', lang: 'es', where: ['CU'] },
  { handle: 'cubadebate', name: 'Cubadebate', runBy: 'Cuban state media', lang: 'es', where: ['CU'] },
  { handle: 'OSINTdefender', name: 'OSINTdefender', runBy: 'An anonymous volunteer account', lang: 'en' },
  { handle: 'ClashReport', name: 'Clash Report', runBy: 'A private news account', lang: 'en' },
  { handle: 'LiveUAMap', name: 'Liveuamap', runBy: 'A private mapping site', lang: 'en' },
  { handle: 'france24_en', name: 'France 24', runBy: 'A French public broadcaster', lang: 'en' },
  { handle: 'GeneralStaffZSU', name: 'General Staff of Ukraine', runBy: 'The Ukrainian military', lang: 'uk', where: ['UA'] },
  { handle: 'kpszsu', name: 'Air Force of Ukraine', runBy: 'The Ukrainian military', lang: 'uk', where: ['UA'] },
  { handle: 'dsns_telegram', name: 'State Emergency Service of Ukraine', runBy: 'The Ukrainian government', lang: 'uk', where: ['UA'] },
  { handle: 'DeepStateUA', name: 'DeepState', runBy: 'A Ukrainian mapping group', lang: 'uk', where: ['UA'] },
  { handle: 'mod_russia', name: 'Russian Ministry of Defence', runBy: 'The Russian military', lang: 'ru', where: ['RU', 'UA'] },
  { handle: 'rybar', name: 'Rybar', runBy: 'A pro-Russian military blog', lang: 'ru', where: ['RU', 'UA'] },
  { handle: 'IDFofficial', name: 'Israel Defense Forces', runBy: 'The Israeli military', lang: 'en', where: ['IL', 'PS', 'LB', 'SY', 'IR', 'YE'] },
  { handle: 'PikudHaOref_all', name: 'Israel Home Front Command', runBy: 'The Israeli military', lang: 'he', where: ['IL'] },
  { handle: 'QudsNen', name: 'Quds News Network', runBy: 'A pro-Palestinian outlet', lang: 'en', where: ['PS', 'IL'] },
  { handle: 'TasnimNewsEN', name: 'Tasnim News', runBy: 'Media linked to Iran’s Revolutionary Guards', lang: 'en', where: ['IR'] },
  { handle: 'PressTV', name: 'Press TV', runBy: 'Iranian state media', lang: 'en', where: ['IR'] },
  { handle: 'VahidOnline', name: 'Vahid Online', runBy: 'An independent Iranian activist', lang: 'fa', where: ['IR'] },
  { handle: 'thehackernews', name: 'The Hacker News', runBy: 'A security news site', lang: 'en', topic: 'cyber' },
  { handle: 'vxunderground', name: 'vx-underground', runBy: 'A malware research group', lang: 'en', topic: 'cyber' },
];
const HANDLE = /^[A-Za-z]\w{3,31}$/;
const handleOf = (url) => (String(url).match(/^https?:\/\/(?:www\.)?(?:t|telegram)\.me\/(?:s\/)?([A-Za-z]\w{3,31})(?:[/?#]|$)/i) || [])[1] || null;
/** The desk's own channels (added as t.me addresses) first, then listed ones for the country, then general ones. */
export function channelsFor(desk, countries, { cyber = false } = {}) {
  const own = (desk?.feeds || []).filter((f) => isTelegram(f.url)).map((f) => ({ handle: handleOf(f.url), name: f.name, runBy: 'Added by you', lang: null })).filter((c) => c.handle);
  const local = TELEGRAM_CHANNELS.filter((c) => c.where?.some((x) => countries.includes(x)));
  const general = TELEGRAM_CHANNELS.filter((c) => (cyber ? c.topic === 'cyber' : !c.where && !c.topic));
  return [...new Map([...own, ...local, ...general].filter((c) => HANDLE.test(c.handle)).reverse().map((c) => [c.handle.toLowerCase(), c])).values()].reverse().slice(0, 16);
}
/** Text inside the element that starts at `from`, following nested <div>s to the matching close. */
function inner(html, from) {
  const re = /<(\/?)div\b[^>]*>/gi; re.lastIndex = from; let depth = 1; let m;
  while ((m = re.exec(html))) { depth += m[1] ? -1 : 1; if (!depth) return html.slice(from, m.index); }
  return html.slice(from);
}
const num = (s) => { const m = String(s || '').trim().match(/^([\d.]+)\s*([KM])?$/i); return m ? Math.round(Number(m[1]) * ({ k: 1e3, m: 1e6 }[(m[2] || '').toLowerCase()] || 1)) : null; };
export function parseTelegram(html) {
  const s = String(html || '');
  if (!/tgme_widget_message_wrap|tgme_channel_info|tgme_channel_history/.test(s)) throw new SourceError(/tgme_page/.test(s) ? 'This channel has no public preview.' : 'Telegram’s page was not understood. Its format may have changed.', 'bad-data');
  const channel = cleanText((s.match(/<meta property="og:title" content="([^"]*)"/i) || [])[1]);
  const posts = [];
  for (const block of s.split(/<div class="tgme_widget_message_wrap/).slice(1)) {
    const id = block.match(/data-post="([A-Za-z]\w*)\/(\d+)"/); if (!id || /service_message/.test(block)) continue;
    const open = /<div class="tgme_widget_message_text js-message_text[^>]*>/.exec(block);
    const cls = (name) => cleanText((block.match(new RegExp(`class="${name}"[^>]*>([\\s\\S]*?)</(?:a|span|div)>`)) || [])[1]);
    posts.push({
      handle: id[1], id: id[2], time: (block.match(/<time\b[^>]*\bdatetime="([^"]+)"/) || [])[1] || null,
      text: open ? cleanText(inner(block, open.index + open[0].length)) : '', views: num(cls('tgme_widget_message_views')), forwardedFrom: cls('tgme_widget_message_forwarded_from_name') || null,
      media: /tgme_widget_message_video/.test(block) ? 'Video' : /tgme_widget_message_photo_wrap/.test(block) ? 'Photo' : null, edited: /tgme_widget_message_meta"[^>]*>\s*edited/i.test(block),
    });
  }
  return { channel, posts };
}
const telegramItem = (c, p, r) => makeItem(telegram, {
  kind: 'social', ...(p.text ? titled(p.text) : { title: `${p.media || 'Post'} without text`, summary: '' }), url: `https://t.me/${p.handle}/${p.id}`, key: `${p.handle}/${p.id}`.toLowerCase(),
  time: p.time, timeKind: 'posted', author: `${c.name} (@${p.handle})`, lang: c.lang, outletName: 'Telegram',
  facts: [['Channel run by', c.runBy], ['Includes', p.media], ['Views', p.views], ['Forwarded from', p.forwardedFrom]],
  caution: joinNotes(p.edited && 'Edited after it was posted.', p.forwardedFrom && 'Forwarded from another channel, so it is not this channel’s own report.'),
}, r);
const LANGUAGES = { uk: 'Ukrainian', ru: 'Russian', he: 'Hebrew', fa: 'Persian' };
const SCRIPT = { uk: /\p{Script=Cyrillic}/u, ru: /\p{Script=Cyrillic}/u, he: /\p{Script=Hebrew}/u, fa: /\p{Script=Arabic}/u };
/** A channel about one country rarely names it, so that word is taken as read. */
const localWords = (c) => (c.where?.length === 1 ? tokens(countryByCode(c.where[0])?.name || '') : []);
export function channelQuery(c, text) { const local = localWords(c); const kept = String(text).split(/\s+/).filter((w) => !local.includes(tokens(w)[0])); return kept.length ? kept.join(' ') : text; }
const telegram = {
  id: 'telegram', name: 'Telegram public channels', group: 'social',
  about: 'First reports and official statements from a short list of public channels, plus any t.me address you add to a desk.',
  caveat: 'Governments and partisans run many of these channels. Videos may be old or from elsewhere.',
  homepage: 'https://telegram.org/', hosts: ['t.me'],
  accepts: ['topic', 'place', 'person', 'company', 'vessel', 'cve'], when: (q) => newsWordings(q).length > 0, timeout: 45000,
  async search(q, ctx) {
    const words = newsWordings(q); const countries = q.place?.country ? [q.place.country] : q.desk?.countries || [];
    const all = channelsFor(q.desk, countries, { cyber: q.type === 'cve' || q.desk?.id === 'cyber' });
    const pick = (c) => (SCRIPT[c.lang] ? words.find((w) => SCRIPT[c.lang].test(w.text)) : words.find((w) => w.lang === c.lang) || words[0]);
    const skipped = all.filter((c) => !pick(c)); const channels = all.filter(pick);
    if (!channels.length) return { items: [], note: 'No listed channel posts in the language of this search.' };
    const { ok, failed } = await settle(channels.map((c) => ({ label: c.name, c, w: pick(c), run: async () => { const r = await ctx.getText(`https://t.me/s/${c.handle}?q=${encodeURIComponent(pick(c).or || channelQuery(c, pick(c).text))}`, { ttl: 180, timeout: 12000, retries: 0, signal: ctx.signal }); return { r, ...parseTelegram(r.text) }; } })));
    const cutoff = Date.now() - q.spanHours * 3600e3;
    const items = ok.flatMap(({ c, w, value: v }) => v.posts.filter((p) => p.text && !(p.time && Date.parse(p.time) < cutoff) && feedMatch(p.text, c.lang === null ? words : [w], localWords(c))).map((p) => telegramItem(c, p, v.r)));
    complete(items, failed.map((x) => `No reply from ${x.label}.`), failed[0]?.error);
    return { items: dedupe(items).sort(byNewest), note: joinNotes(`Searched ${ok.length} ${ok.length === 1 ? 'channel' : 'channels'}.`, failed.length && `No reply from ${failed.map((f) => f.label).join(', ')}.`, skipped.length && `${skipped.map((c) => c.name).join(', ')} post in ${[...new Set(skipped.map((c) => LANGUAGES[c.lang]))].join(' and ')}, so these words cannot find them. Their latest posts are on the board.`) };
  },
  panelTitle: 'Telegram channels', panelTtl: 300,
  async panel(desk, ctx) {
    const channels = channelsFor(desk, desk?.countries || [], { cyber: desk?.id === 'cyber' });
    const { ok, failed } = await settle(channels.map((c) => ({ label: c.name, c, run: async () => { const r = await ctx.getText(`https://t.me/s/${c.handle}`, { ttl: 240, timeout: 12000, retries: 0, signal: ctx.signal }); return { r, ...parseTelegram(r.text) }; } })));
    const items = ok.flatMap(({ c, value: v }) => v.posts.map((p) => telegramItem(c, p, v.r)));
    const { items: sorted, note } = deskFirst(dedupe(items).sort(byNewest), desk);
    complete(sorted, failed.map((f) => `No reply from ${f.label}.`), failed[0]?.error);
    return { items: sorted.slice(0, 60), note: joinNotes(note, `Latest posts from ${ok.map((o) => o.c.name).join(', ')}.`, failed.length && `No reply from ${failed.map((f) => f.label).join(', ')}.`) };
  },
};

export default [bluesky, telegram];
