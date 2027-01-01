import { h, icon, api, fill, spinner, toast, empty, utc, confirmBox } from '../ui.js';
import { state, subscribe, notify } from '../state.js';
import { itemRow } from '../items.js';
import { go } from '../router.js';

export function watchesView(root) {
  const list = h('div'); const input = h('input', { type: 'search', placeholder: 'For example: Havana airport', 'aria-label': 'What to watch for' });
  const treat = h('select', { 'aria-label': 'Treat as' }, h('option', { value: '' }, 'Treat as: automatic'), Object.entries(state.meta.types).map(([v, n]) => h('option', { value: v }, n)));
  const deskPick = h('select', { 'aria-label': 'Desk' }, state.meta.desks.map((d) => h('option', { value: d.id, selected: d.id === state.desk.id }, d.name)));
  const opened = new Set();
  fill(root, h('div.page-head', h('div', h('h1', 'Watches'), h('p.muted', `Searches that repeat every ${state.meta.settings.watchMinutes} minutes while Situation Desk is running. Only new results appear.`))),
    h('form.row', { onsubmit: async (e) => { e.preventDefault(); try { await api('watches', { method: 'POST', body: { query: input.value, type: treat.value || null, deskId: deskPick.value } }); input.value = ''; load(); } catch (err) { toast(err.message, 'error'); } } }, input, treat, deskPick, h('button.btn.primary', icon('plus'), 'Add watch')), list);
  const act = async (fn) => { try { await fn(); await load(); notify('watches'); } catch (e) { toast(e.message, 'error'); } };
  async function load() {
    const { watches } = await api('watches').catch((e) => { fill(list, h('p.caution', e.message)); return {}; }); if (!watches) return;
    fill(list, watches.length ? watches.map((w) => h('section.card.watch', h('div.block-head', h('h2', w.query), w.unread > 0 && h('span.badge.info', `${w.unread} new`), h('span.muted', w.paused ? 'Paused' : w.lastRun ? `Checked ${utc(w.lastRun)}` : 'First check running')), w.lastError && h('p.caution', icon('alert', 13), w.lastError),
      w.hits.slice(0, opened.has(w.id) ? 100 : 15).map((i) => itemRow(i, { compact: true })), w.hits.length > 15 && h('button.link', { onclick: () => { if (opened.has(w.id)) opened.delete(w.id); else opened.add(w.id); load(); } }, opened.has(w.id) ? 'Show fewer' : `Show all ${w.hits.length}`), !w.hits.length && h('p.muted', w.primed ? `Nothing new since ${utc(w.createdAt)}. ${w.known} earlier results were noted and hidden.` : 'The first check records what already exists.'),
      h('div.row', h('button.btn', { onclick: () => go('investigate', { q: w.query, type: w.type || '', span: 24 }) }, 'Investigate'), w.unread > 0 && h('button.btn', { onclick: () => act(() => api(`watches/${w.id}`, { method: 'PUT', body: { read: true } })) }, 'Mark as seen'), h('button.btn', { onclick: () => act(() => api(`watches/${w.id}`, { method: 'PUT', body: { paused: !w.paused } })) }, w.paused ? 'Resume' : 'Pause'), h('button.btn', { onclick: async () => { if (await confirmBox('Remove this watch?', `“${w.query}” will stop being checked and its results will be cleared.`, 'Remove watch')) act(() => api(`watches/${w.id}`, { method: 'DELETE' })); } }, 'Remove')))) : empty('Nothing is being watched', 'Add a search here, or choose Watch on any investigation.'));
  }
  fill(list, spinner()); load(); const off = subscribe((x) => { if (x === 'watch-hit') load(); }); const t = setInterval(load, 30000); return () => { off(); clearInterval(t); };
}
