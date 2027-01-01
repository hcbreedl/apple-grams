// How a single result is shown everywhere, plus "save to case".
import { h, icon, api, toast, timeEl, tierChip, extLink, sev, dialog, fill } from './ui.js';
import { state, setCase, notify } from './state.js';

export async function saveItem(item, btn, support) {
  try {
    if (!state.caseId) { const id = await chooseCase(); if (!id) return; }
    let c; try { c = await api(`cases/${state.caseId}`); } catch { setCase(null); const id = await chooseCase(); if (!id) return; c = await api(`cases/${id}`); }
    const kept = await api(`cases/${state.caseId}/evidence`, { method: 'POST', body: { item: support ? { ...item, support: support() } : item } });
    btn?.classList.add('saved'); btn?.setAttribute('aria-label', 'Saved to case'); notify('evidence');
    toast(kept.already ? `Already in “${c.title}”, unchanged since you saved it` : `Saved to “${c.title}”`, 'info', { label: 'Change case', run: () => chooseCase() });
  } catch (e) { toast(e.message, 'error'); }
}
export async function chooseCase(suggested = '') {
  const { cases } = await api('cases');
  return new Promise((resolve) => {
    let picked = null;
    const input = h('input', { type: 'text', id: 'new-case', maxLength: 160, value: suggested || state.last?.query?.text || '', placeholder: 'For example: Tanker seizure, 30 Dec' });
    const create = async (e) => { e?.preventDefault(); try { const c = await api('cases', { method: 'POST', body: { title: input.value, question: state.last?.query?.text || '' } }); picked = c.id; setCase(c.id); d.close(); } catch (err) { toast(err.message, 'error'); } };
    const d = dialog('Save to which case?', [
      cases.length ? h('ul.pick', cases.map((c) => h('li', h('button', { onclick: () => { picked = c.id; setCase(c.id); d.close(); } }, icon('cases'), h('span', c.title), h('small', `${c.evidence} saved`))))) : null,
      h('form.stack', { onsubmit: create }, h('label', { for: 'new-case' }, 'New case'), h('div.row', input, h('button.btn.primary', 'Create case'))),
    ], { onclose: () => resolve(picked) });
    input.focus();
  });
}

const HIDE = 6;
export function factsList(facts) {
  if (!facts?.length) return null;
  const dl = h('dl.facts'); const paint = (all) => { fill(dl, (all ? facts : facts.slice(0, HIDE)).map(([k, v]) => [h('dt', k), h('dd', v)])); };
  paint(false);
  return [dl, facts.length > HIDE && h('button.link', { onclick: (e) => { paint(true); e.target.remove(); } }, `Show ${facts.length - HIDE} more details`)];
}
export function itemRow(item, { compact = false, also, save = true, showSource = true, support } = {}) {
  const btn = save && h('button.icon-btn', { 'aria-label': 'Save to case', title: 'Save to case', onclick: () => saveItem(item, btn, support) }, icon('save'));
  return h('article.item', { dataset: { id: item.id }, class: [compact && 'compact', item.superseded && 'superseded'].filter(Boolean).join(' ') },
    h('div.item-main',
      h('div.item-title', item.superseded ? h('span.badge', 'Replaced by a newer notice') : sev(item.severity), item.url ? extLink(item.url, item.title) : h('span', item.title)),
      h('div.item-meta', h('span.outlet', item.outlet?.name || item.source.name), item.outlet?.domain && !compact && ['article', 'social', 'official', 'factcheck'].includes(item.kind) ? tierChip(item.outlet, state.meta.tiers) : null, item.author && !compact && h('span', item.author), timeEl(item),
        showSource && item.outlet?.name !== item.source.name && h('span.via', `via ${[item.source.name, ...(also || [])].join(', ')}`), item.stale && h('span.stale', 'Saved copy; source is not answering')),
      !compact && item.summary && item.summary !== item.title && h('p.item-text', item.summary),
      !compact && factsList(item.facts),
      item.caution && h('p.caution', icon('alert', 13), item.caution),
      item.approx && !compact && h('p.caution', icon('pin', 13), item.approx),
      !compact && item.links?.length ? h('div.row.links', item.links.map((l) => extLink(l.url, l.label, 'small'))) : null),
    btn);
}
