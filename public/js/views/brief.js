import { h, icon, api, fill, spinner, toast, utc } from '../ui.js';
import { state } from '../state.js';
import { go } from '../router.js';

export function briefView(run, pick) {
  if (!state.meta.aiReady) return h('div', h('p.muted', 'Optional. Summarises the evidence on this page with a citation for every point.'), h('button.link', { onclick: () => go('settings') }, 'Add a Claude API key'));
  const box = h('div');
  const paint = () => {
    if (run.briefing) return fill(box, spinner('Writing the brief. This can take a minute.'));
    if (run.brief) return fill(box, renderBrief(run.brief, run.items), h('button.link', { onclick: start }, 'Write it again'));
    return fill(box, h('p.muted', 'Summarises the evidence on this page with a citation for every point. Uses your Claude API credit.'), run.briefError && h('p.caution', icon('alert', 13), run.briefError), h('button.btn', { onclick: start, disabled: !run.items.size }, icon('spark'), 'Write brief'));
  };
  async function start() {
    const items = pick(); if (!items.length) return toast('There is no evidence to brief on yet.', 'error');
    run.briefing = true; run.briefError = null; run.onBrief = paint; paint();
    try { run.brief = await api('brief', { method: 'POST', body: { question: run.query.text, items } }); } catch (e) { run.briefError = e.message; } finally { run.briefing = false; run.onBrief?.(); }
    return undefined;
  }
  run.onBrief = paint; paint(); return box;
}
export function renderBrief(b, items) {
  const cite = (o) => o.unsupported ? h('span.badge.warning', icon('alert', 12), 'No citation') : h('span.cites', o.evidence.map((e) => { const it = items.get(b.evidenceIds[Number(e.slice(1)) - 1]); return it?.url ? h('a', { href: it.url, target: '_blank', rel: 'noopener noreferrer', title: `${it.outlet?.name}: ${it.title}` }, e.slice(1)) : h('span', { title: it?.title || '' }, e.slice(1)); }));
  const sect = (t, list, f) => list.length ? h('section', h('h3', t), h('ul', list.map((x) => h('li', f(x))))) : null;
  return h('div.brief', h('p.lead', b.bottom_line.text, ' ', cite(b.bottom_line)),
    sect('Established', b.established, (x) => [x.claim, ' ', cite(x)]), sect('Claimed, not confirmed', b.claimed, (x) => [h('b', `${x.by}: `), x.claim, ' ', cite(x)]),
    b.disputed.length ? h('section', h('h3', 'Disputed'), b.disputed.map((d) => h('div', h('b', d.point), h('ul', d.positions.map((p) => h('li', p.position, ' ', cite(p))))))) : null,
    sect('Still unknown', b.unknown, (x) => x), sect('Check next', b.next_checks, (x) => [h('b', x.check), ` ${x.why}`]),
    h('p.muted.small', `Written by Claude at ${utc(b.at)} from ${b.evidenceIds.length} items${b.left_out ? ` (${b.left_out} left out)` : ''}, mostly headlines and summaries. AI can misread evidence: open the numbered sources before relying on a point. ${(b.usage.input + b.usage.output).toLocaleString()} tokens used.`));
}
