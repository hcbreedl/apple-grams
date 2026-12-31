import { h, icon, api, fill, spinner, utc, extLink, toast } from '../ui.js';
import { go } from '../router.js';
const GN = { news: 'News', social: 'Social', factcheck: 'Fact-checks', official: 'Official', law: 'Law and courts', sanctions: 'Sanctions', company: 'Companies', people: 'People', market: 'Markets', hazard: 'Hazards', conflict: 'Conflict', outage: 'Outages', air: 'Aircraft', sea: 'Ships and sea', cyber: 'Cyber', infra: 'Domains and networks', archive: 'Archives', reference: 'Reference' };
export function sourcesView(root) {
  fill(root, h('div.page-head', h('div', h('h1', 'Sources'), h('p.muted', 'Every source, what it can and cannot tell you, and whether it is answering.')), h('button.btn', { onclick: load }, icon('refresh'), 'Refresh')), spinner());
  async function load() {
    let d; try { d = await api('sources'); } catch (e) { return toast(e.message, 'error'); }
    const st = (s) => { const x = d.health[s.id]; if (s.missing.length) return ['neutral', 'key', 'Needs a key']; if (!x) return ['neutral', 'clock', 'Not used yet']; if (x.state === 'ok') return ['good', 'check', 'Working']; if (x.state === 'stale') return ['warning', 'alert', 'Using saved copy']; return ['critical', 'alert', { 'rate-limited': 'Rate limited', blocked: 'Access refused', timeout: 'Too slow', offline: 'Unreachable' }[x.state] || 'Failing']; };
    const groups = Object.keys(GN).filter((g) => d.sources.some((s) => s.group === g));
    root.lastElementChild.replaceWith(h('div', groups.map((g) => h('section.block', h('h2', GN[g]), h('div.table-scroll', h('table.sources', h('thead', h('tr', h('th', 'Source'), h('th', 'Status'), h('th', 'What it tells you'), h('th', 'Limits'))), h('tbody', d.sources.filter((s) => s.group === g).map((s) => { const [tone, ic, word] = st(s); const x = d.health[s.id]; return h('tr', h('th', { scope: 'row' }, s.homepage ? extLink(s.homepage, s.name) : s.name), h('td', h('span.badge', { class: tone }, icon(ic, 12), word), x?.lastError && h('small', x.lastError), x?.lastOk && h('small', `Last answer ${utc(x.lastOk)}`), s.missing.length > 0 && h('button.link', { onclick: () => go('settings') }, 'Add key')), h('td', s.about), h('td', s.caveat)); }))))))));
    return undefined;
  }
  load(); return undefined;
}
