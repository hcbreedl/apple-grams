import { h, icon, fill, toast, api, confirmBox } from './ui.js';
import { state, loadMeta, setDesk, subscribe, notify } from './state.js';
import { go, current } from './router.js';
import { inZone, localZone } from './zones.js';
import { investigateView } from './views/investigate.js';
import { boardView } from './views/board.js';
import { mapView } from './views/map.js';
import { verifyView } from './views/verify.js';
import { casesView } from './views/cases.js';
import { watchesView } from './views/watches.js';
import { sourcesView } from './views/sources.js';
import { settingsView } from './views/settings.js';

const VIEWS = { board: ['Board', 'board', boardView], investigate: ['Investigate', 'search', investigateView], map: ['Map', 'map', mapView], verify: ['Verify', 'verify', verifyView], cases: ['Cases', 'cases', casesView], watches: ['Watches', 'watch', watchesView], sources: ['Sources', 'sources', sourcesView], settings: ['Settings', 'settings', settingsView] };
const app = document.getElementById('app'); const main = h('main', { id: 'main', tabIndex: -1 }); const nav = h('nav.rail', { 'aria-label': 'Sections' }); const clock = h('div.clock', { 'aria-label': 'Clocks' }); const deskSel = h('select', { 'aria-label': 'Desk', onchange: (e) => setDesk(e.target.value).then(render).catch((err) => toast(err.message, 'error')) });
const search = h('input', { type: 'search', name: 'q', placeholder: 'Claim, event, name, ship, aircraft, website, CVE, coordinates', 'aria-label': 'Investigate', autocomplete: 'off', spellcheck: false });
const hint = h('span.hint'); let cleanup = null; let unread = 0; let shownView = null;

search.addEventListener('input', debounce(async () => { const v = search.value.trim(); if (!v) return fill(hint); try { const d = await api(`detect?q=${encodeURIComponent(v)}`); if (search.value.trim() === v) fill(hint, state.meta.types[d.type]); } catch { fill(hint); } return undefined; }, 200));
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
function submit(e) { e.preventDefault(); const q = search.value.trim(); if (q) go('investigate', { q }); search.blur(); }
function paintNav() { const { view } = current(); fill(nav, h('div.brand', h('img', { src: 'icon.svg', alt: '', width: 28, height: 28 }), h('span', 'Situation Desk')), Object.entries(VIEWS).map(([k, [label, ic]]) => h('a', { href: k === 'investigate' && state.last ? lastHash : `#/${k}`, class: view === k ? 'on' : '', title: label, 'aria-current': view === k ? 'page' : null }, icon(ic, 19), h('span', label), k === 'watches' && unread > 0 && h('b.count', { 'aria-label': `${unread} new` }, unread > 99 ? '99+' : unread)))); }
function paintDesks() { fill(deskSel, state.meta.desks.map((d) => h('option', { value: d.id, selected: d.id === state.desk.id }, d.name))); }
function paintClock() { const now = Date.now(); const zones = [['UTC', 'UTC'], [localZone(), 'You'], ...(state.desk?.clocks || [])].filter(([z], i, a) => a.findIndex(([y]) => y === z) === i); fill(clock, zones.slice(0, 4).map(([z, n]) => { const x = inZone(now, z); return h('span', { title: `${x.weekday} ${x.date}, ${x.offset}` }, h('small', n), x.time); })); }
let lastHash = '#/investigate';
function render() {
  const { view, params } = current(); const def = VIEWS[view] || VIEWS.board; if (view === 'investigate') { lastHash = location.hash; search.value = params.get('q') || search.value; }
  try { cleanup?.(); } catch (e) { console.error(e); } cleanup = null; document.querySelectorAll('dialog[open]').forEach((d) => d.close()); main.className = `v-${view}`; main.replaceChildren(); document.title = `${view === 'investigate' && params.get('q') ? params.get('q') : def[0]} · Situation Desk`;
  try { cleanup = def[2](main, params); } catch (e) { console.error(e); fill(main, h('div.empty', h('strong', 'This page could not be shown'), h('p', e.message))); }
  paintNav(); if (shownView !== view) { window.scrollTo(0, 0); if (shownView) main.focus({ preventScroll: true }); } shownView = view;
}
async function countWatches() { try { const { watches } = await api('watches'); unread = watches.reduce((n, w) => n + w.unread, 0); paintNav(); } catch { /* shown elsewhere */ } }

(async () => {
  try { await loadMeta(); } catch (e) { fill(app, h('div.empty', h('strong', 'Situation Desk could not start'), h('p', e.message), h('button.btn', { onclick: () => location.reload() }, 'Try again'))); return; }
  fill(app, nav, h('div.body', h('header.top', h('form.search', { role: 'search', onsubmit: submit }, icon('search', 18), search, hint, h('button.btn.primary', 'Investigate')), h('label.desk', h('span', 'Desk'), deskSel), clock), main));
  paintDesks(); paintClock(); setInterval(paintClock, 10000); render(); countWatches();
  window.addEventListener('hashchange', render); main.addEventListener('redraw', render);
  subscribe((x) => { if (['desk', 'meta'].includes(x)) { paintDesks(); paintClock(); } if (['watches', 'watch-hit'].includes(x)) countWatches(); if (x === 'last') paintNav(); });
  document.addEventListener('keydown', (e) => { if (e.key === '/' && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) && !document.querySelector('dialog[open]')) { e.preventDefault(); search.focus(); search.select(); } });
  for (const p of state.meta.problems || []) main.before(h('p.banner', { role: 'alert' }, icon('alert', 15), `${p.text} The damaged file is kept at ${p.kept}`));
  // Browsers allow six connections per site, so all tabs share one live stream: the first tab holds it and passes events on.
  const share = new BroadcastChannel('situation-desk'); const heard = (d, first) => { notify('watch-hit'); if (!d.count) return; toast(`${d.count} new for “${d.query}”`, 'info', { label: 'Open', run: () => go('watches') }); if (state.meta.settings.notifications && 'Notification' in window && Notification.permission === 'granted' && first) new Notification(`${d.count} new: ${d.query}`, { body: d.top }); };
  share.onmessage = (e) => heard(e.data, false);
  const listen = () => new Promise(() => { const events = new EventSource('/api/events'); for (const k of ['checked', 'watch']) events.addEventListener(k, (e) => { const d = JSON.parse(e.data); share.postMessage(d); heard(d, true); }); });
  if (navigator.locks) navigator.locks.request('situation-desk-events', listen); else listen();
})();
void confirmBox;
