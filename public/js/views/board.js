import { h, icon, api, fill, spinner, badge, extLink, utc, empty } from '../ui.js';
import { state } from '../state.js';
import { itemRow } from '../items.js';
import { signalCharts } from '../chart.js';
import { go } from '../router.js';

export function boardView(root) {
  const desk = state.desk; let gone = false;
  const lead = h('section.panel.lead');
  const grid = h('div.packed');
  fill(root, h('div.page-head', h('div', h('h1', desk.name), h('p.muted', desk.about)), h('div.row', desk.query && h('button.btn.primary', { onclick: () => go('investigate', { q: desk.query }) }, icon('search'), 'Investigate this situation'))),
    desk.searches?.length ? h('div.row.quick', desk.searches.map((s) => h('button.chip', { onclick: () => go('investigate', { q: s }) }, s))) : null, h('div.grid', lead), grid);
  let leadTimer = null;
  loadLead();
  const order = ['conflict', 'hazard', 'official', 'sanctions', 'law', 'outage', 'air', 'sea', 'cyber', 'market', 'people', 'reference'];
  const usable = [...state.meta.panels].filter((p) => !p.needsKey.length).sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group));
  const chosen = desk.panels?.length ? desk.panels.map((id) => usable.find((p) => p.id === id)).filter(Boolean) : usable;
  const rest = chosen.length ? usable.filter((p) => !chosen.includes(p)) : []; const panels = chosen.length ? chosen : usable;
  const more = h('div.more');
  if (rest.length) { root.append(more); fill(more, h('button.btn.wide', { onclick: () => { state.allPanels = desk.id; root.dispatchEvent(new CustomEvent('redraw', { bubbles: true })); } }, `Show ${rest.length} more panel${rest.length === 1 ? '' : 's'}: ${rest.slice(0, 4).map((p) => p.title).join(', ')}${rest.length > 4 ? '…' : ''}`)); }
  if (state.allPanels === desk.id && rest.length) { panels.push(...rest); more.remove(); }
  const boxes = new Map();
  for (const p of panels) { const el = h('section.panel', h('header', h('h2', p.title)), spinner()); boxes.set(p.id, [p, el]); }
  let stream = null;
  if (panels.length) {
    stream = new EventSource(`/api/board?desk=${encodeURIComponent(desk.id)}&panels=${panels.map((p) => p.id).join(',')}`);
    const waiting = new Set(boxes.keys());
    stream.addEventListener('panel', (e) => { const r = JSON.parse(e.data); const b = boxes.get(r.panel); waiting.delete(r.panel); if (b && !gone) { paintPanel(...b, r); again(...b); } });
    stream.addEventListener('done', () => stream.close());
    stream.onerror = () => { stream.close(); for (const id of waiting) loadPanel(...boxes.get(id)); };
  }
  const locked = state.meta.panels.filter((p) => p.needsKey.length && (!desk.panels?.length || desk.panels.includes(p.id) || state.allPanels === desk.id));
  const extra = locked.length ? (h('section.panel.locked', h('h2', 'Available with a free key'), h('ul.plain-list', locked.map((p) => h('li', h('b', p.title), ` ${p.about}`))), h('button.link', { onclick: () => go('settings') }, 'Add keys'))) : null;
  // Panels differ a lot in height, so they are dealt into columns instead of rows. The order stays left to right.
  let columns = 0;
  const deal = () => {
    const n = Math.max(1, Math.min(4, Math.floor((grid.clientWidth + 16) / 366))); if (n === columns) return; columns = n;
    const cols = Array.from({ length: n }, () => h('div.pack-col')); [...[...boxes.values()].map(([, el]) => el), extra].filter(Boolean).forEach((el, i) => cols[i % n].append(el)); fill(grid, cols);
  };
  deal(); const sized = new ResizeObserver(deal); sized.observe(grid);

  async function loadLead() {
    clearTimeout(leadTimer);
    const paint = (d) => {
      const stories = d.stories.slice(0, 8);
      fill(lead, h('header', h('h2', 'Leading stories'), h('button.icon-btn', { 'aria-label': 'Refresh stories', onclick: loadLead }, icon('refresh'))),
        d.failed.length > 0 && h('p.caution', icon('alert', 13), `${d.failed.length} of ${d.feeds} feeds did not answer: ${d.failed.slice(0, 5).join(', ')}${d.failed.length > 5 ? ` and ${d.failed.length - 5} more` : ''}.`),
        stories.length ? h('ol.leads', stories.map((s) => h('li', badge(s.status, s.label), h('button.plain', { onclick: () => go('investigate', { q: s.searchText, story: s.id }) }, s.headline), h('small', `${s.results} report${s.results === 1 ? '' : 's'}, ${s.independent} separate newsroom${s.independent === 1 ? '' : 's'}`, s.latest ? `, latest ${utc(s.latest.time, s.latest.dateOnly)}` : '', s.url && [' · ', extLink(s.url, s.outlet)]), s.similar > 0 && h('small', `${s.similar} similar headline${s.similar === 1 ? '' : 's'}: `, s.also.map((x, n) => [n ? '; ' : '', h('button.link', { onclick: () => go('investigate', { q: x.headline, story: s.id }) }, x.headline)]))))) : empty('No stories loaded', d.failed.length ? 'The news feeds did not answer. This is a connection problem, not a quiet news day.' : 'The feeds had nothing recent.'),
        h('footer', `Checked ${utc(d.at)}. Select a story to investigate it.`));
    };
    if (!lead.childElementCount) fill(lead, h('header', h('h2', 'Leading stories')), spinner('Reading news feeds')); else lead.classList.add('busy');
    try { const d = await api(`headlines?desk=${encodeURIComponent(desk.id)}`); if (!gone) paint(d); } catch (e) { if (!gone) fill(lead, h('header', h('h2', 'Leading stories')), h('p.caution', icon('alert', 13), e.message)); }
    lead.classList.remove('busy'); if (!gone) leadTimer = setTimeout(loadLead, 5 * 60e3);
  }
  async function loadPanel(p, el) {
    if (!el.childElementCount) fill(el, h('header', h('h2', p.title)), spinner()); else el.classList.add('busy');
    let r; try { r = await api(`panel/${p.id}?desk=${encodeURIComponent(desk.id)}`); } catch (e) { r = { state: 'failed', error: e.message, items: [] }; }
    if (gone) return; el.classList.remove('busy'); paintPanel(p, el, r); again(p, el);
  }
  const pending = new Map();
  function again(p, el) { clearTimeout(pending.get(p.id)); pending.set(p.id, setTimeout(() => loadPanel(p, el), Math.max(60, p.ttl) * 1000)); }
  function paintPanel(p, el, r) {
    const all = el.dataset.all === '1'; const list = all ? r.items : r.items.slice(0, 5); const newest = r.items.map((i) => i.retrievedAt).sort().at(-1);
    fill(el, h('header', h('h2', { title: [p.about, p.caveat].filter(Boolean).join(' ') }, p.title), h('button.icon-btn', { 'aria-label': `Refresh ${p.title}`, onclick: () => loadPanel(p, el) }, icon('refresh'))),
      r.state === 'failed' ? h('p.caution', icon('alert', 13), `${r.error} Status unknown.`) : null, r.note && h('p.muted.small', r.note), r.extra?.chart && signalCharts(r.extra.chart, { only: 1 }),
      list.map((i) => itemRow(i, { compact: true, showSource: false })), r.state === 'empty' && h('p.muted', 'Nothing listed now.'),
      r.items.length > 5 && h('button.link', { onclick: () => { el.dataset.all = all ? '' : '1'; paintPanel(p, el, r); } }, all ? 'Show fewer' : `Show all ${r.items.length}`),
      h('footer', p.homepage ? extLink(p.homepage, p.title === r.name ? 'Source' : r.name || 'Source') : r.name, r.state === 'failed' ? `, tried ${utc(new Date().toISOString())}` : `, checked ${utc(newest || new Date().toISOString())}`, r.state === 'stale' ? h('b.stale', ' (saved copy; source is not answering)') : ''));
  }
  return () => { gone = true; sized.disconnect(); stream?.close(); clearTimeout(leadTimer); for (const t of pending.values()) clearTimeout(t); };
}
