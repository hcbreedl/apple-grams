import { h, icon, api, fill, badge, toast, spinner, empty, utc, timeEl, extLink } from '../ui.js';
import { state, notify } from '../state.js';
import { itemRow, saveItem } from '../items.js';
import { coverageChart, signalCharts } from '../chart.js';
import { linksFor, CHECKS } from '../tools.js';
import { briefView } from './brief.js';
import { go } from '../router.js';

const SPANS = [[6, '6 hours'], [24, '24 hours'], [72, '3 days'], [168, '7 days'], [720, '30 days'], [2160, '90 days'], [8760, '1 year']];
const GROUPS = [
  ['Official and legal', ['official', 'law']], ['Sanctions and watchlists', ['sanctions']], ['Companies and money', ['company', 'market']], ['People and background', ['people', 'reference']],
  ['Hazards and alerts', ['hazard', 'conflict']], ['Outages', ['outage']], ['Aircraft', ['air']], ['Ships and sea', ['sea']], ['Cyber', ['cyber']], ['Domains and networks', ['infra']], ['Archives', ['archive']],
];
const NEWSY = new Set(['article', 'social', 'official', 'factcheck']);
let stream = null;

export function investigateView(root, params) {
  const q = params.get('q') || ''; const type = params.get('type') || ''; const span = params.get('span') || '72';
  stream?.close(); stream = null;
  if (!q) { landing(root); return () => {}; }
  const run = { query: { text: q }, sources: new Map(), items: new Map(), analysis: null, done: false, plan: [] };
  state.last = run;
  const el = { head: h('div.inv-head'), glance: h('section.glance'), stories: h('section.block'), records: h('div'), side: h('aside.side'), prog: h('div.progress') };
  fill(root, el.head, el.prog, h('div.cols', h('div.main-col', el.glance, el.stories, el.records), el.side));
  paintHead(); fill(el.stories, spinner('Asking sources'));

  const url = `/api/investigate?${new URLSearchParams({ q, type, span, desk: state.desk?.id || '' })}`;
  const es = new EventSource(url); stream = es; let t = null;
  const soon = () => { if (!t) t = setTimeout(() => { t = null; paint(); }, 180); };
  es.addEventListener('plan', (e) => { const d = JSON.parse(e.data); run.query = d.query; run.plan = d.sources; paintHead(); soon(); });
  es.addEventListener('source', (e) => { const d = JSON.parse(e.data); run.sources.set(d.id, d); for (const i of d.items) run.items.set(i.id, i); soon(); });
  es.addEventListener('analysis', (e) => { run.analysis = JSON.parse(e.data); soon(); });
  es.addEventListener('done', () => { run.done = true; es.close(); notify('last'); soon(); });
  es.addEventListener('fatal', (e) => { es.close(); run.done = true; fill(el.stories, empty('This search stopped', JSON.parse(e.data).error)); });
  es.onerror = () => { if (run.done) return; es.close(); run.done = true; run.broken = true; soon(); };

  function paintHead() {
    const types = state.meta.types; const cur = run.query.type;
    const set = (k, v) => { const p = new URLSearchParams({ q, type: type || '', span }); p.set(k, v); go('investigate', p); };
    fill(el.head,
      h('div', h('h1', run.query.text || q), run.query.why && h('p.muted', `Treated as: ${types[cur] || cur}. ${run.query.why}.`, run.query.place ? ` Place: ${run.query.place.name}.` : '')),
      h('div.filters',
        h('label', 'Look back', h('select', { onchange: (e) => set('span', e.target.value) }, (SPANS.some(([v]) => String(v) === String(span)) ? SPANS : [...SPANS, [span, span % 24 ? `${span} hours` : `${span / 24} days`]].sort((x, y) => x[0] - y[0])).map(([v, n]) => h('option', { value: v, selected: String(v) === String(span) }, n)))),
        h('label', 'Treat as', h('select', { onchange: (e) => set('type', e.target.value) }, h('option', { value: '' }, 'Automatic'), Object.entries(types).map(([v, n]) => h('option', { value: v, selected: v === type }, n)))),
        h('button.btn', { onclick: async () => { try { await api('watches', { method: 'POST', body: { query: q, type: type || null, deskId: state.desk?.id } }); toast('Watching. New results will appear under Watches.'); notify('watches'); } catch (e) { toast(e.message, 'error'); } } }, icon('watch'), 'Watch')));
  }
  function paint() {
    const total = run.plan.length, back = run.sources.size;
    const bad = [...run.sources.values()].filter((x) => x.state === 'failed');
    fill(el.prog, h('div.bar', { role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': total, 'aria-valuenow': back, 'aria-label': 'Sources checked' }, h('i', { style: { width: `${total ? (back / total) * 100 : 0}%` } })), h('span', run.done ? `${back} of ${total} sources checked` : `${back} of ${total} sources checked so far`, bad.length ? `, ${bad.length} failed` : ''));
    el.prog.classList.toggle('done', run.done);
    paintGlance(); paintStories(); paintRecords(); paintSide();
  }
  // Counts only. Every line can be checked against the results below it.
  function paintGlance() {
    const a = run.analysis; const on = (a?.stories || []).filter((x) => !x.offTopic);
    if (!on.length) return void fill(el.glance);
    const room = new Map(), off = new Map(), side = new Map();
    for (const x of on) for (const o of x.origins) (['wire', 'established', 'specialist', 'local'].includes(o.tier) ? room : o.tier === 'official' ? off : ['statemedia', 'govfunded', 'advocacy'].includes(o.tier) ? side : new Map()).set(o.owner, o.name);
    const names = (m) => `${[...m.values()].slice(0, 7).join(', ')}${m.size > 7 ? ` and ${m.size - 7} more` : ''}`;
    const debunks = [...new Set(on.flatMap((x) => x.debunks || []))].map((id) => a.stories.find((y) => y.id === id)).filter(Boolean);
    const checks = [...new Map([...debunks, ...on.filter((x) => x.status === 'factchecked')].map((x) => [x.id, x])).values()];
    const differ = on.filter((x) => x.conflicts.length); // A story that is itself about a denial comes before one that only includes it. Fact-checks have their own row.
    const denied = [...on].sort((p, r) => ['denial', 'disputed'].includes(r.status) - ['denial', 'disputed'].includes(p.status)).filter((x) => x.status !== 'factchecked').flatMap((x) => (x.denied || []).slice(0, 2).map((d) => ({ ...d, story: x.id })));
    // One line per figure, pointing at the headline that says whose figure it is. Stories whose reports disagree are listed under "Figures differ".
    const byFigure = new Map(); for (const x of on) for (const g of x.figures || []) if (g.values.length === 1) { const k = `${g.metric}|${g.values[0]}`; const had = byFigure.get(k); if (had) had.reports += g.outlets.length; else byFigure.set(k, { ...g, id: x.id, headline: x.headline, reports: g.outlets.length }); }
    const given = [...byFigure.values()];
    const newest = on.map((x) => x.latest).filter(Boolean).sort((p, r) => p.time.localeCompare(r.time)).at(-1);
    const failed = [...run.sources.values()].filter((x) => x.state === 'failed');
    const row = (label, ...v) => [h('dt', label), h('dd', ...v)];
    const line = (...v) => h('div.line', ...v); const to = (id, text) => h('a', { href: location.hash, onclick: (e) => { e.preventDefault(); jump(id); } }, text);
    const list = (xs) => xs.slice(0, 4).map((x) => line(to(x.id, x.headline)));
    fill(el.glance, h('h2', 'At a glance'), h('dl',
      row('Newsrooms', room.size ? [h('b', String(room.size)), ` with matching reports: ${names(room)}`] : h('b', 'None found')),
      row('Official sources', off.size ? [h('b', String(off.size)), `: ${names(off)}`] : run.done ? 'None found in this search' : 'None yet'),
      side.size > 0 && row('Interested parties', `${names(side)}`),
      checks.length > 0 && row('Fact-checks', list(checks)),
      differ.length > 0 && row('Figures differ', differ.slice(0, 3).map((x) => line(x.conflicts.map((c) => `${c.metric.toLowerCase()} ${c.low.toLocaleString()} to ${c.high.toLocaleString()}`).join(', '), ' in ', to(x.id, x.headline)))),
      given.length > 0 && row('Figures reported', given.slice(0, 5).map((g) => line(h('b', `${g.metric}: ${g.values[0].toLocaleString()}`), g.reports > 1 ? ` (${g.reports} reports)` : '', ' in ', to(g.id, g.headline)))),
      denied.length > 0 && row('Denied or ruled out', denied.slice(0, 4).map((d) => line(to(d.story, d.text), ` (${d.outlet})`))),
      newest && row('Newest report', utc(newest.time, newest.dateOnly)),
      run.done && a.absent?.length > 0 && row('Not in any report', a.absent.map((w, i) => [i ? ', ' : '', h('b', `“${w}”`)]), '. That part of the question may be wrong, or the reports may word it differently.'),
      failed.length > 0 && row('Not checked', `${failed.map((f) => f.name).slice(0, 5).join(', ')}${failed.length > 5 ? ` and ${failed.length - 5} more` : ''} failed`)),
      h('p.muted.small', 'Newsrooms are counted across all matching stories, which may cover more than one event.'));
  }
  function jump(id) {
    const t = run.analysis.stories.find((y) => y.id === id); if (!t) return;
    open.add(id); limit = Math.max(limit, run.analysis.stories.indexOf(t) + 1); if (t.offTopic) showOff = true; paintStories();
    document.getElementById(`story-${id}`)?.scrollIntoView({ block: 'start' });
  }
  const open = new Set(); let showOff = false; let limit = 12;
  function paintStories() {
    const a = run.analysis; const lookup = run.query.type && run.query.type !== 'topic';
    if (!a || !a.stories.length) {
      if (!run.done) { if (!lookup) fill(el.stories, spinner('Asking sources')); else fill(el.stories); return; }
      const newsRan = [...run.sources.values()].filter((x) => ['news', 'social', 'factcheck'].includes(x.group));
      const failed = newsRan.filter((x) => x.state === 'failed');
      if (lookup && !newsRan.length) { fill(el.stories); return; }
      const ran = [...run.sources.values()].filter((x) => !['needs-key', 'cancelled'].includes(x.state));
      if (ran.length > 2 && ran.filter((x) => x.kind === 'offline').length >= ran.length * 0.8) return void fill(el.stories, empty('You appear to be offline', 'Almost no source could be reached, so nothing was checked. Check your internet connection, VPN or firewall, then search again.'));
      fill(el.stories, h('h2', 'Reporting'), empty(failed.length ? 'No reports found, but some sources failed' : 'No reports found', failed.length ? `${failed.map((f) => f.name).join(', ')} did not answer, so this is not evidence that nothing happened.` : 'Try fewer words, a longer look-back, or the local language. No results is not proof that nothing happened.'));
      return;
    }
    const on = a.stories.filter((x) => !x.offTopic), off = a.stories.filter((x) => x.offTopic); const list = (on.length ? on : off).slice(0, limit);
    fill(el.stories, h('div.block-head', h('h2', 'Reporting'), h('span.muted', `${a.counts.unique} separate results in ${a.counts.stories} stories`)),
      !on.length && h('p.note', icon('info', 14), 'None of these closely match your words. They may be about something else.'),
      list.map(story), (on.length ? on : off).length > limit && h('button.btn.wide', { onclick: () => { limit += 20; paintStories(); } }, `Show more stories (${(on.length ? on : off).length - limit})`),
      on.length && off.length ? h('div', h('button.link', { onclick: () => { showOff = !showOff; paintStories(); } }, showOff ? 'Hide weak matches' : `Show ${off.length} weak matches`), showOff && off.slice(0, 40).map(story)) : null);
  }
  function story(x) {
    const get = (id) => run.items.get(id); const isOpen = open.has(x.id);
    const items = x.items.map(get).filter(Boolean).sort((p, r) => (p.time || '9').localeCompare(r.time || '9'));
    const toggle = () => { if (isOpen) open.delete(x.id); else open.add(x.id); paintStories(); };
    const first = x.earliest && get(x.earliest.id);
    const toLink = (id) => { const t = run.analysis.stories.find((y) => y.id === id); return t && h('li', h('button.link', { onclick: () => jump(id) }, t.headline)); };
    return h('article.story', { class: isOpen ? 'open' : '', id: `story-${x.id}` },
      h('div.story-top', badge(x.status, x.label), x.conflicts.length > 0 && h('span.badge.warning', icon('alert', 13), 'Figures differ'), x.contested && h('span.badge.warning', icon('alert', 13), 'Includes a denial'), x.checked && h('span.badge.info', icon('verify', 13), 'See the fact-check'),
        h('span.muted', x.latest ? `Latest ${utc(x.latest.time, x.latest.dateOnly)}` : 'No date given')),
      h('h3', h('button.plain', { onclick: toggle, 'aria-expanded': isOpen, dataset: { key: `head-${x.id}` } }, x.headline)),
      h('p.muted.story-line', `${x.results} result${x.results === 1 ? '' : 's'} from ${x.outlets} outlet${x.outlets === 1 ? '' : 's'}; ${x.independent} separate newsroom origin${x.independent === 1 ? '' : 's'}`, first && [' · Earliest found: ', first.url ? extLink(first.url, x.earliest.outlet) : x.earliest.outlet, `, ${utc(x.earliest.time, x.earliest.dateOnly)}`]),
      isOpen && h('div.story-body',
        h('ul.reasons', x.reasons.map((r) => h('li', r))),
        x.conflicts.map((c) => h('div.conflict', h('strong', `${c.metric}: reports range from ${c.low.toLocaleString()} to ${c.high.toLocaleString()}`), h('ul', c.values.slice(-8).map((v) => h('li', h('b', v.value.toLocaleString()), ` ${v.outlet}`, v.time ? `, ${utc(v.time)}` : '', ` (“${v.phrase}”)`))), h('p.muted', 'Later figures often replace earlier ones. Check the most recent official count.'))),
        x.debunks?.length > 0 && h('div.linked', h('strong', 'Fact-checks on this subject'), h('ul', x.debunks.map(toLink))),
        x.related?.stories.length > 0 && h('div.linked', h('strong', 'Possibly the same event, not counted above'), h('ul', x.related.stories.slice(0, 8).map(toLink))),
        items.slice(0, 60).map((i) => itemRow(i, { also: x.alsoIn[i.id] })), items.length > 60 && h('p.muted', `${items.length - 60} more not shown.`)),
      h('button.link', { onclick: toggle, dataset: { key: `more-${x.id}` } }, isOpen ? 'Hide details' : `Show details and ${items.length} result${items.length === 1 ? '' : 's'}`));
  }
  const openGroups = new Set();
  function paintRecords() {
    const out = [];
    for (const [title, groups] of GROUPS) {
      const srcs = [...run.sources.values()].filter((x) => groups.includes(x.group) && x.state !== 'needs-key' && x.state !== 'cancelled');
      const shown = srcs.map((x) => [x, x.items.filter((i) => !NEWSY.has(i.kind) || run.query.type !== 'topic')]);
      if (!shown.some(([x, items]) => items.length || (x.items.length === 0 && (run.query.type !== 'topic' || x.state === 'failed')))) continue;
      out.push(h('section.block', h('h2', title), shown.map(([x, items]) => {
        if (!items.length && x.items.length) return null;
        const all = openGroups.has(x.id);
        return h('div.src-block', h('div.src-head', h('h3', x.name), x.state === 'failed' ? h('span.badge.critical', icon('alert', 13), 'Failed') : h('span.muted', items.length ? `${items.length} result${items.length === 1 ? '' : 's'}${x.total > items.length ? ` of ${x.total.toLocaleString()}` : ''}` : 'Nothing found')),
          x.state === 'failed' && h('p.caution', icon('alert', 13), `${x.error} This is not a “no results” answer.`), x.note && h('p.muted', x.note), x.extra?.chart && signalCharts(x.extra.chart),
          (all ? items : items.slice(0, 5)).map((i) => itemRow(i, { showSource: false })), items.length > 5 && h('button.link', { onclick: () => { if (all) openGroups.delete(x.id); else openGroups.add(x.id); paintRecords(); } }, all ? 'Show fewer' : `Show all ${items.length}`));
      })));
    }
    fill(el.records, out);
  }
  function paintSide() {
    const failed = [...run.sources.values()].filter((x) => x.state === 'failed'), needs = [...run.sources.values()].filter((x) => x.state === 'needs-key');
    const evidence = [...run.items.values()];
    const links = linksFor(run.query, state.desk);
    const wasOpen = el.side.querySelector('details.sources')?.open;
    fill(el.side,
      run.analysis?.timeline?.buckets?.length ? h('section.card', h('h2', 'When it was reported'), coverageChart(run.analysis.timeline)) : null,
      h('section.card', h('h2', 'AI brief'), briefView(run, () => pickForBrief(run))),
      h('section.card', h('h2', 'Before you rely on this'), h('ul.checks', CHECKS[run.query.type] ? CHECKS[run.query.type].map((c) => h('li', c)) : CHECKS.topic.map((c) => h('li', c))), h('button.link', { onclick: () => go('verify') }, 'Open verification tools')),
      links.length ? h('section.card', h('h2', 'Check by hand'), h('p.muted', 'These sites have no open data feed. Each opens in a new tab with your search filled in.'), links.map(([g, ls]) => h('div.linkset', h('h3', g), h('div.row', ls.map((l) => extLink(l.url, l.label, 'chip')))))) : null,
      h('section.card', h('details.sources', { open: Boolean(wasOpen) || failed.length > 0 }, h('summary', h('h2', 'Sources checked')), h('ul.src-list', run.plan.map((p) => { const r = run.sources.get(p.id); const st = r?.state || 'waiting'; const word = { waiting: run.done ? 'No answer' : 'Waiting', ok: `${r?.items.length}`, stale: `${r?.items.length}, saved copy`, empty: 'Nothing found', failed: 'Failed', 'needs-key': 'Needs a key', cancelled: 'Stopped' }[st]; return h('li', { class: `st-${st}`, title: [p.about, p.caveat].filter(Boolean).join(' ') }, h('span', p.name), h('span', word), st === 'failed' && h('small', r.error)); })), needs.length > 0 && h('button.link', { onclick: () => go('settings') }, `Add free keys to unlock ${needs.length} more`))));
    if (run.broken) el.side.prepend(h('p.caution', icon('alert', 13), 'The connection to Situation Desk was lost. Results may be incomplete.'));
    void evidence;
  }
  
  return () => { es.close(); clearTimeout(t); };
}
/** Strongest stories first, then records, so a brief sees the best evidence. */
function pickForBrief(run) {
  const ids = []; for (const st of run.analysis?.stories || []) if (!st.offTopic) ids.push(...st.items.slice(0, 8));
  const rest = [...run.items.values()].filter((i) => !NEWSY.has(i.kind)).map((i) => i.id);
  return [...new Set([...ids.slice(0, 85), ...rest])].map((id) => run.items.get(id)).filter(Boolean).slice(0, 120);
}

function landing(root) {
  const d = state.desk;
  const ex = [['Claim or event', d?.searches?.[0] || 'port explosion'], ['Country', d?.countries?.length ? 'Cuba' : 'Taiwan'], ['Ship', 'IMO 9074729'], ['Aircraft', 'N628TS'], ['Company', 'Gaesa'], ['Website', 'cubadebate.cu'], ['Vulnerability', 'CVE-2021-44228'], ['Coordinates', '23.13, -82.38']];
  fill(root, h('div.landing', h('h1', 'What do you need to check?'), h('p.muted', 'Type a claim, event, name, ship, aircraft, website, coordinates or CVE in the search box above. Situation Desk picks the sources, groups the reporting by where it came from, and shows what is still unconfirmed.'),
    d?.searches?.length ? h('section', h('h2', `${d.name}: ready-made searches`), h('div.row', d.searches.map((x) => h('button.chip', { onclick: () => go('investigate', { q: x }) }, x)))) : null,
    h('section', h('h2', 'Examples'), h('div.examples', ex.map(([k, v]) => h('button', { onclick: () => go('investigate', { q: v }) }, h('small', k), h('span', v)))))));
}
void saveItem; void timeEl;
