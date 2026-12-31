import { h, icon, api, fill, spinner, badge, extLink, utc, empty } from '../ui.js';
import { state } from '../state.js';
import { itemRow } from '../items.js';
import { go } from '../router.js';

export function boardView(root) {
  const desk = state.desk; const timers = []; let gone = false;
  const lead = h('section.panel.lead');
  const grid = h('div.grid');
  fill(root, h('div.page-head', h('div', h('h1', desk.name), h('p.muted', desk.about)), h('div.row', desk.query && h('button.btn.primary', { onclick: () => go('investigate', { q: desk.query }) }, icon('search'), 'Investigate this situation'))),
    desk.searches?.length ? h('div.row.quick', desk.searches.map((s) => h('button.chip', { onclick: () => go('investigate', { q: s }) }, s))) : null, h('div.grid', lead), grid);
  loadLead();
  const order = ['conflict', 'hazard', 'official', 'sanctions', 'law', 'outage', 'air', 'sea', 'cyber', 'market', 'people', 'reference'];
  const panels = [...state.meta.panels].filter((p) => !p.needsKey.length).sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group));
  for (const p of panels) { const el = h('section.panel'); grid.append(el); loadPanel(p, el); }
  const locked = state.meta.panels.filter((p) => p.needsKey.length);
  if (locked.length) grid.append(h('section.panel.locked', h('h2', 'Available with a free key'), h('ul.plain-list', locked.map((p) => h('li', h('b', p.title), ` ${p.about}`))), h('button.link', { onclick: () => go('settings') }, 'Add keys')));

  async function loadLead() {
    const paint = (d) => {
      const stories = d.stories.slice(0, 8);
      fill(lead, h('header', h('h2', 'Leading stories'), h('button.icon-btn', { 'aria-label': 'Refresh stories', onclick: loadLead }, icon('refresh'))),
        d.failed.length > 0 && h('p.caution', icon('alert', 13), `${d.failed.length} of ${d.feeds} feeds did not answer: ${d.failed.slice(0, 5).join(', ')}.`),
        stories.length ? h('ol.leads', stories.map((s) => h('li', badge(s.status, s.label), h('button.plain', { onclick: () => go('investigate', { q: s.searchText, span: '72' }) }, s.headline), h('small', `${s.results} report${s.results === 1 ? '' : 's'}, ${s.independent} separate newsroom${s.independent === 1 ? '' : 's'}`, s.latest ? `, latest ${utc(s.latest.time)}` : '', s.url && [' · ', extLink(s.url, s.outlet)])))) : empty('No stories loaded', d.failed.length ? 'The news feeds did not answer. This is a connection problem, not a quiet news day.' : 'The feeds had nothing recent.'),
        h('footer', `Checked ${utc(d.at)}. Select a story to investigate it.`));
    };
    if (!lead.childElementCount) fill(lead, h('header', h('h2', 'Leading stories')), spinner('Reading news feeds')); else lead.classList.add('busy');
    try { const d = await api(`headlines?desk=${encodeURIComponent(desk.id)}`); if (!gone) paint(d); } catch (e) { if (!gone) fill(lead, h('header', h('h2', 'Leading stories')), h('p.caution', icon('alert', 13), e.message)); }
    lead.classList.remove('busy'); if (!gone) timers.push(setTimeout(loadLead, 5 * 60e3));
  }
  async function loadPanel(p, el) {
    if (!el.childElementCount) fill(el, h('header', h('h2', p.title)), spinner()); else el.classList.add('busy');
    let r; try { r = await api(`panel/${p.id}?desk=${encodeURIComponent(desk.id)}`); } catch (e) { r = { state: 'failed', error: e.message, items: [] }; }
    if (gone) return; el.classList.remove('busy');
    const all = el.dataset.all === '1'; const list = all ? r.items : r.items.slice(0, 5); const newest = r.items.map((i) => i.retrievedAt).sort().at(-1);
    fill(el, h('header', h('h2', { title: [p.about, p.caveat].filter(Boolean).join(' ') }, p.title), h('button.icon-btn', { 'aria-label': `Refresh ${p.title}`, onclick: () => loadPanel(p, el) }, icon('refresh'))),
      r.state === 'failed' ? h('p.caution', icon('alert', 13), `${r.error} Status unknown.`) : null, r.note && h('p.muted.small', r.note),
      list.map((i) => itemRow(i, { compact: true, showSource: false })), r.state === 'empty' && !r.note && h('p.muted', 'Nothing current.'),
      r.items.length > 5 && h('button.link', { onclick: () => { el.dataset.all = all ? '' : '1'; loadPanel(p, el); } }, all ? 'Show fewer' : `Show all ${r.items.length}`),
      h('footer', p.homepage ? extLink(p.homepage, p.title === r.name ? 'Source' : r.name || 'Source') : r.name, `, checked ${utc(newest || new Date().toISOString())}`, r.state === 'stale' ? h('b.stale', ' (saved copy; source is not answering)') : ''));
    timers.push(setTimeout(() => loadPanel(p, el), Math.max(60, p.ttl) * 1000));
  }
  return () => { gone = true; timers.forEach(clearTimeout); };
}
