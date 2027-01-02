import { h, icon, api, fill, badge, toast, spinner, empty, utc, timeEl, extLink, tierChip } from '../ui.js';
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
  const whole = params.get('q') || ''; const q = whole.slice(0, 1500); // a longer address than this is refused
  const type = params.get('type') || ''; const span = params.get('span') || ''; const story0 = params.get('story') || '';
  stream?.close(); stream = null;
  if (!q) { landing(root); return () => {}; }
  const run = { query: { text: q }, sources: new Map(), items: new Map(), analysis: null, done: false, plan: [] };
  state.last = run;
  const results = () => [...run.sources.values()];
  const olderCount = () => results().reduce((n, x) => n + (x.older || 0), 0);
  const spanWord = (v) => SPANS.find(([x]) => x === v)?.[1] || (v % 24 ? `${v} hours` : `${v / 24} days`);
  const used = () => run.query.spanHours || Number(span) || 72;
  const setParam = (k, v) => { const p = new URLSearchParams({ q }); if (type) p.set('type', type); if (span) p.set('span', span); if (story0) p.set('story', story0); if (v) p.set(k, v); else p.delete(k); go('investigate', p); };
  const wider = () => SPANS.map(([v]) => v).find((v) => v > used() && v >= 168);
  const widen = () => wider() && h('button.link', { onclick: () => setParam('span', String(wider())) }, `Look back ${spanWord(wider())}`);
  const el = { head: h('div.inv-head'), glance: h('section.glance'), stories: h('section.block'), records: h('div'), side: h('aside.side'), prog: h('div.progress') };
  fill(root, el.head, el.prog, h('div.cols', h('div.main-col', el.glance, el.stories, el.records), el.side));
  paintHead(); fill(el.stories, spinner('Asking sources'));

  const url = `/api/investigate?${new URLSearchParams({ q, type, span, desk: state.desk?.id || '', story: story0 })}`;
  const es = new EventSource(url); stream = es; let t = null;
  const soon = () => { if (!t) t = setTimeout(() => { t = null; paint(); }, 180); };
  es.addEventListener('plan', (e) => { const d = JSON.parse(e.data); run.query = d.query; run.plan = d.sources; if (!['topic', 'place', 'person'].includes(d.query.type)) el.stories.before(el.records); paintHead(); soon(); });
  es.addEventListener('source', (e) => { const d = JSON.parse(e.data); run.sources.set(d.id, d); for (const i of d.items) run.items.set(i.id, i); soon(); });
  es.addEventListener('analysis', (e) => { run.analysis = JSON.parse(e.data); soon(); });
  es.addEventListener('done', () => { run.done = true; es.close(); notify('last'); soon(); });
  es.addEventListener('fatal', (e) => { es.close(); run.done = true; fill(el.stories, empty('This search stopped', JSON.parse(e.data).error)); });
  es.onerror = () => { if (run.done) return; es.close(); run.done = true; run.broken = true; soon(); };

  function paintHead() {
    const types = state.meta.types; const cur = run.query.type; const span1 = used(); const site = run.query.outlet; const title = run.query.text || q;
    const address = site && (run.query.type === 'url' ? run.query.ids.url : `https://${run.query.ids.domain}/`);
    fill(el.head,
      h('div', h('h1', title.length > 140 ? `${title.slice(0, 140)}…` : title),
        run.query.why && h('p.muted', `Treated as: ${types[cur] || cur}. ${run.query.why}.`, run.query.place ? ` Place: ${run.query.place.name}.` : ''),
        run.query.searched && h('p.muted', 'Searched for: ', h('b', run.query.searched), '. Edit the words above to change it.'),
        whole.length > q.length && h('p.caution', icon('alert', 13), `Only the first ${q.length.toLocaleString()} characters of what you pasted were read.`),
        run.query.pasted && !span && h('p.muted', 'Looking back 7 days, because a pasted story may be some days old.'),
        run.query.datesRead && !run.query.datesBeyond && !span && h('p.muted', `Looking back to ${utc(run.query.datesRead, true)}, the date in your words.`),
        run.query.datesBeyond && h('p.caution', icon('alert', 13), `Your words name ${utc(run.query.datesRead, true)}, which is before the look-back chosen. `, h('button.link', { onclick: () => setParam('span', '') }, 'Look back that far')),
        site && h('p', { class: site.imitates ? 'caution' : '' }, site.imitates && icon('alert', 14), h('b', site.name), ' ', tierChip(site, state.meta.tiers), site.note && ` ${site.note}`),
        address && h('button.btn', { onclick: () => go('verify', { url: address }) }, icon('verify'), 'Open and check this page')),
      h('div.filters',
        h('label', 'Look back', h('select', { onchange: (e) => setParam('span', e.target.value) }, (SPANS.some(([v]) => v === span1) ? SPANS : [...SPANS, [span1, spanWord(span1)]].sort((x, y) => x[0] - y[0])).map(([v, n]) => h('option', { value: v, selected: v === span1 }, n)))),
        h('label', 'Treat as', h('select', { onchange: (e) => setParam('type', e.target.value) }, h('option', { value: '' }, 'Automatic'), Object.entries(types).map(([v, n]) => h('option', { value: v, selected: v === type }, n)))),
        h('button.btn', { onclick: async () => { try { await api('watches', { method: 'POST', body: { query: run.query.searched || q, type: type || null, deskId: state.desk?.id } }); toast('Watching. New results will appear under Watches.'); notify('watches'); } catch (e) { toast(e.message, 'error'); } } }, icon('watch'), 'Watch')));
  }
  function paint() {
    const total = run.plan.length, back = run.sources.size;
    const bad = [...run.sources.values()].filter((x) => x.state === 'failed');
    fill(el.prog, h('div.bar', { role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': total, 'aria-valuenow': back, 'aria-label': 'Sources checked' }, h('i', { style: { width: `${total ? (back / total) * 100 : 0}%` } })), h('span', run.done ? `${back} of ${total} sources checked` : `${back} of ${total} sources checked so far`, bad.length ? `, ${bad.length} failed` : ''));
    el.prog.classList.toggle('done', run.done);
    paintGlance(); paintStories(); paintRecords(); paintSide();
  }
  // What an instrument says, for questions an instrument can answer.
  function measured(row) {
    const MEASURES = { outage: ['Internet links', (x) => x.group === 'outage'], quake: ['Earthquake monitors', (x) => ['usgs', 'emsc', 'tsunami'].includes(x.id)], storm: ['Storm and flood warnings', (x) => ['nhc', 'nws', 'gdacs'].includes(x.id)] };
    const kinds = run.query.intent || [];
    for (const kind of kinds) {
      if (kind === 'conflict') { if (!kinds.includes('outage')) connections(row); continue; }
      const [label, is] = MEASURES[kind]; const planned = run.plan.filter(is);
      const lines = planned.map((p) => { const r = run.sources.get(p.id); return h('div.line', h('b', p.name), ': ', !r ? (run.done ? 'no answer' : 'checking') : r.state === 'failed' ? 'failed, so not checked' : r.state === 'needs-key' ? 'needs a free key, so not checked' : r.items.length ? [`${r.items.length} listed, first: `, r.items[0].url ? extLink(r.items[0].url, r.items[0].title) : r.items[0].title] : 'nothing listed'); });
      row(label, planned.length ? lines : 'No measuring source covers this. Name a country or a place.', kind === 'outage' && planned.length > 0 && h('div.muted.small', 'These watch internet connections. They usually fall with the power, but they do not measure the grid.'));
    }
  }
  // Only readings there are: no row is not a claim that the internet is fine.
  function connections(row) {
    const since = Date.now() - used() * 3600e3;
    const lines = ['netblocks', 'ioda', 'radar', 'ooni'].map((id) => run.sources.get(id)).map((r) => { const i = r?.items.find((x) => !x.time || Date.parse(x.time) >= since); return i && h('div.line', h('b', r.name), ': ', i.url ? extLink(i.url, i.title) : i.title); }).filter(Boolean);
    if (lines.length) row('Internet links', lines, h('div.muted.small', 'These measure internet connections, not the attacks or unrest themselves.'));
  }
  // A list that was not read is never counted as clear.
  function sanctions(row) {
    const lists = run.plan.filter((p) => p.list); if (!lists.length) return;
    const got = lists.map((p) => [p, run.sources.get(p.id)]);
    const hit = got.filter(([, r]) => r?.items.some((i) => i.kind === 'match'));
    const clear = got.filter(([, r]) => r && ['ok', 'stale', 'empty'].includes(r.state) && !r.items.some((i) => i.kind === 'match'));
    const not = got.filter(([, r]) => (r ? ['failed', 'needs-key'].includes(r.state) : run.done));
    row('Sanctions lists',
      hit.map(([p, r]) => { const m = r.items.filter((i) => i.kind === 'match'); return h('div.line', h('b', `Name match on ${p.name}`), ': ', m.slice(0, 3).map((i) => i.title).join('; '), m.length > 3 ? ` and ${m.length - 3} more` : '', '. A matching name is not proof it is the same one.'); }),
      clear.length > 0 && h('div.line', `No match on ${clear.map(([p]) => p.name).join(', ')}.`),
      not.length > 0 && h('div.line', `Not checked: ${not.map(([p]) => p.name).join(', ')}.`),
      !hit.length && !clear.length && !not.length && 'Checking');
  }
  const SIDE = { statemedia: 'state media, so its government’s own account', govfunded: 'government funded', advocacy: 'an advocacy outlet' };
  function reporting(row, a, on) {
    const full = on.filter((x) => x.whole);
    const room = new Map(), off = new Map(), side = new Map();
    // Only those whose own report says it, not everyone who wrote about the same event.
    for (const x of full) for (const o of x.origins) if (o.says !== false) (['wire', 'established', 'specialist', 'local'].includes(o.tier) ? room : o.tier === 'official' ? off : new Map()).set(o.owner, o.name);
    const short = on.some((x) => x.unasserted);
    // One report from each interested party, so its own version can be read.
    for (const x of full) for (const id of x.items) { const i = run.items.get(id); if (i?.url && SIDE[i.outlet?.tier] && !side.has(i.outlet.owner)) side.set(i.outlet.owner, [i, x]); }
    const names = (m) => `${[...m.values()].slice(0, 7).join(', ')}${m.size > 7 ? ` and ${m.size - 7} more` : ''}`;
    const line = (...v) => h('div.line', ...v); const to = (id, text) => h('a', { href: location.hash, onclick: (e) => { e.preventDefault(); jump(id); } }, text);
    const list = (xs) => xs.slice(0, 4).map((x) => line(to(x.id, x.headline)));
    const pasted = run.query.pasted;
    if (pasted) { room.clear(); for (const x of on) for (const o of x.origins) if (['wire', 'established', 'specialist', 'local'].includes(o.tier)) room.set(o.owner, o.name); }
    const debunks = [...new Set(on.flatMap((x) => x.debunks || []))].map((id) => a.stories.find((y) => y.id === id)).filter(Boolean);
    const checks = [...new Map([...debunks, ...on.filter((x) => x.status === 'factchecked')].map((x) => [x.id, x])).values()];
    const differ = full.filter((x) => x.conflicts.length); // A story that is itself about a denial comes before one that only includes it. Fact-checks have their own row.
    const denied = [...full].sort((p, r) => ['denial', 'disputed'].includes(r.status) - ['denial', 'disputed'].includes(p.status)).filter((x) => x.status !== 'factchecked').flatMap((x) => (x.denied || []).slice(0, 2).map((d) => ({ ...d, story: x.id })));
    // One line per figure, pointing at the headline that says whose figure it is. Stories whose reports disagree are listed under "Figures differ".
    const byFigure = new Map(); for (const x of full) for (const g of x.figures || []) if (g.values.length === 1) { const k = `${g.metric}|${g.values[0]}`; const had = byFigure.get(k); if (had) had.reports += g.outlets.length; else byFigure.set(k, { ...g, id: x.id, headline: x.headline, reports: g.outlets.length }); }
    const given = [...byFigure.values()];
    const newest = (full.length ? full : on).map((x) => x.latest).filter(Boolean).sort((p, r) => p.time.localeCompare(r.time)).at(-1);
    const first = full.filter((x) => x.earliest).sort((p, r) => p.earliest.time.localeCompare(r.earliest.time))[0];
    const further = !full.length && run.done && wider() && [' ', widen()];
    row('Newsrooms', pasted && room.size ? [h('b', String(room.size)), ` report the same names or places: ${names(room)}. Open them to see whether they say what your text says.`, further]
      : room.size ? [h('b', String(room.size)), a.claim ? ` use these words: ${names(room)}.` : ` with matching reports: ${names(room)}`, a.claim && short && ' Other reports call it attempted, possible or unconfirmed.']
        : short ? [h('b', 'No rated newsroom reports this as having happened'), '. Some call it attempted, possible or unconfirmed, or ask it as a question.', further]
          : full.length ? h('b', 'No rated newsroom among the matching reports')
            : [h('b', 'None reports all of this together'), `. The results below mention only some of your words, so they do not confirm it.`, further]);
    // Names alone can mislead: the same words may be about an earlier event or another person. Show what was said, and when.
    if (a.claim) {
      const said = full.flatMap((x) => (x.saying || []).map((id) => [run.items.get(id), x])).filter(([i]) => i && ['wire', 'established', 'specialist', 'local'].includes(i.outlet?.tier)).sort(([p], [r]) => (r.time || '').localeCompare(p.time || ''));
      if (said.length) row('What they say', said.slice(0, 4).map(([i, x]) => line(to(x.id, i.title), h('span.muted', ` (${i.outlet.name}${i.time ? `, ${utc(i.time, i.dateOnly)}` : ''})`))), h('div.muted.small', 'Check the dates and who is meant: reports about earlier events match too.'));
    }
    row('Official sources', off.size ? [h('b', String(off.size)), `: ${names(off)}`] : run.done ? 'None found in this search' : 'None yet');
    if (side.size) row('Interested parties', [...side.values()].slice(0, 4).map(([i, x]) => line(extLink(i.url, i.outlet.name), ` (${SIDE[i.outlet.tier]}): `, to(x.id, i.title))));
    if (first) { const i = run.items.get(first.earliest.id); row('Earliest found', i?.url ? extLink(i.url, first.earliest.outlet) : first.earliest.outlet, `, ${utc(first.earliest.time, first.earliest.dateOnly)}`, h('span.muted', ' (earliest in these results, not necessarily the first anywhere)')); }
    if (checks.length) row('Fact-checks', list(checks));
    if (differ.length) row('Figures differ', differ.slice(0, 3).map((x) => line(x.conflicts.map((c) => `${c.metric.toLowerCase()} ${c.low.toLocaleString()} to ${c.high.toLocaleString()}`).join(', '), ' in ', to(x.id, x.headline))));
    if (given.length) row('Figures reported', given.slice(0, 5).map((g) => line(h('b', `${g.metric}: ${g.values[0].toLocaleString()}`), g.reports > 1 ? ` (${g.reports} reports)` : '', ' in ', to(g.id, g.headline))));
    // A denial of yesterday's report is not a denial of today's, and a channel's owner matters more than the app it posts on.
    const source = (d) => { const i = run.items.get(d.id); const by = i?.kind === 'social' && i.author ? `${i.author} on ${d.outlet}` : d.outlet; const owner = i?.facts?.find(([k]) => k === 'Channel run by')?.[1]; return [by, owner, i?.time && utc(i.time, i.dateOnly)].filter(Boolean).join(', '); };
    if (denied.length) row('Denied or ruled out', denied.slice(0, 4).map((d) => line(to(d.story, d.text), h('span.muted', ` (${source(d)})`))));
    if (newest) row('Newest report', utc(newest.time, newest.dateOnly));
  }
  // Counts only. Every line can be checked against the results below it.
  function paintGlance() {
    const a = run.analysis; const on = (a?.stories || []).filter((x) => !x.offTopic); const rows = [];
    const row = (label, ...v) => rows.push(h('dt', label), h('dd', ...v));
    measured(row); sanctions(row);
    const older = olderCount();
    if (on.length) reporting(row, a, on);
    else if (run.done && (rows.length || older)) row('Newsrooms', h('b', 'No matching reports'), ` from the last ${spanWord(used())}`);
    if (!on.length && run.done && rows.length && !older && wider()) row('Further back', widen());
    if (older) row('Older results', `${older} older than the last ${spanWord(used())} left out. `, widen());
    const meant = results().find((x) => x.extra?.suggestion)?.extra.suggestion;
    if (run.done && meant && !story0 && !on.some((x) => x.whole)) row('Did you mean', h('button.link', { onclick: () => go('investigate', { q: meant }) }, meant));
    if (run.done && on.length && a.absent?.length > 0) row('Not in any report', a.absent.map((w, i) => [i ? ', ' : '', h('b', `“${w}”`)]), '. That part of the question may be wrong, or the reports may word it differently.');
    const failed = results().filter((x) => x.state === 'failed'); const needs = results().filter((x) => x.state === 'needs-key');
    if (failed.length) row('Not checked', `${failed.map((f) => f.name).slice(0, 5).join(', ')}${failed.length > 5 ? ` and ${failed.length - 5} more` : ''} failed`, needs.length ? `; ${needs.length} more need a free key` : '');
    if (!rows.length) return void fill(el.glance);
    fill(el.glance, h('h2', 'At a glance'), h('dl', rows), on.length > 0 && h('p.muted.small', 'Newsrooms are counted across all matching stories, which may cover more than one event.'));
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
      const older = olderCount();
      fill(el.stories, h('h2', 'Reporting'), empty(failed.length ? 'No reports found, but some sources failed' : older ? `No reports from the last ${spanWord(used())}` : 'No reports found', failed.length ? `${failed.map((f) => f.name).join(', ')} did not answer, so this is not evidence that nothing happened.` : older ? `${older} older results were left out.` : 'Try fewer words, a longer look-back, or the local language. No results is not proof that nothing happened.', older ? widen() : null));
      return;
    }
    const on = a.stories.filter((x) => !x.offTopic), off = a.stories.filter((x) => x.offTopic); const list = (on.length ? on : off).slice(0, limit);
    fill(el.stories, h('div.block-head', h('h2', 'Reporting'), h('span.muted', `${a.counts.unique} separate results in ${a.counts.stories} stories`)),
      !on.length && h('p.note', icon('info', 14), 'None of these closely match your words. They may be about something else.'),
      list.map(story), (on.length ? on : off).length > limit && h('button.btn.wide', { onclick: () => { limit += 20; paintStories(); } }, `Show more stories (${(on.length ? on : off).length - limit})`),
      on.length && off.length ? h('div', h('button.link', { onclick: () => { showOff = !showOff; paintStories(); } }, showOff ? 'Hide weak matches' : `Show ${off.length} weak matches`), showOff && off.slice(0, 40).map(story)) : null);
  }
  // What stood behind a report when it was saved, and the publisher's own address if another source gave it.
  function supportFor(x, item) {
    const key = (i) => `${i.outlet?.domain}|${String(i.title).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')}`; const google = (u) => /^https?:\/\/news\.google\.com\//.test(u || '');
    const direct = google(item.url) ? [...run.items.values()].find((i) => i.url && !google(i.url) && key(i) === key(item)) : null;
    return { label: x.label, results: x.results, newsrooms: x.origins.filter((o) => ['wire', 'established', 'specialist', 'local'].includes(o.tier)).map((o) => o.name).slice(0, 20), publisherUrl: direct?.url || null };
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
        items.slice(0, 60).map((i) => itemRow(i, { also: x.alsoIn[i.id], support: () => supportFor(x, i) })), items.length > 60 && h('p.muted', `${items.length - 60} more not shown.`)),
      h('button.link', { onclick: toggle, dataset: { key: `more-${x.id}` } }, isOpen ? 'Hide details' : `Show details and ${items.length} result${items.length === 1 ? '' : 's'}`));
  }
  const openGroups = new Set();
  // The records that answer this kind of question come first.
  function ordered() {
    const FIRST = { person: ['sanctions', 'people'], company: ['sanctions', 'company'], vessel: ['sanctions', 'sea'], aircraft: ['air', 'sanctions'], place: ['hazard', 'outage'], domain: ['infra', 'archive'], url: ['infra', 'archive'], cve: ['cyber'], docket: ['law'], wallet: ['sanctions'], ip: ['infra', 'cyber'], asn: ['infra', 'outage'] };
    const want = [...(run.query.intent || []).filter((k) => k !== 'conflict').map((k) => (k === 'outage' ? 'outage' : 'hazard')), ...(run.query.nameCheck ? ['sanctions'] : []), ...(FIRST[run.query.type] || [])];
    const rank = ([, groups]) => { const at = want.findIndex((g) => groups.includes(g)); return at < 0 ? want.length : at; };
    return [...GROUPS].sort((a, b) => rank(a) - rank(b));
  }
  function paintRecords() {
    const out = [];
    for (const [title, groups] of ordered()) {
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
      h('section.card', h('h2', 'Before you rely on this'), h('ul.checks', CHECKS[run.query.type] ? CHECKS[run.query.type].map((c) => h('li', c)) : CHECKS.topic.map((c) => h('li', c))), h('button.link', { onclick: () => go('verify', run.query.type === 'url' ? { url: run.query.ids.url } : {}) }, 'Open verification tools')),
      links.length ? h('section.card', h('h2', 'Check by hand'), h('p.muted', 'These sites have no open data feed. Each opens in a new tab with your search filled in.'), links.map(([g, ls]) => h('div.linkset', h('h3', g), h('div.row', ls.map((l) => extLink(l.url, l.label, 'chip')))))) : null,
      h('section.card', h('details.sources', { open: Boolean(wasOpen) || failed.length > 0 }, h('summary', h('h2', 'Sources checked')), h('ul.src-list', run.plan.map((p) => { const r = run.sources.get(p.id); const st = r?.state || 'waiting'; const word = { waiting: run.done ? 'No answer' : 'Waiting', ok: `${r?.items.length}${r?.older ? `, ${r.older} older` : ''}`, stale: `${r?.items.length}, saved copy`, empty: r?.older ? `None recent, ${r.older} older` : 'Nothing found', failed: 'Failed', 'needs-key': 'Needs a key', cancelled: 'Stopped' }[st]; return h('li', { class: `st-${st}`, title: [p.about, p.caveat].filter(Boolean).join(' ') }, h('span', p.name), h('span', word), st === 'failed' && h('small', r.error), st !== 'failed' && r?.note && h('small', r.note)); })), needs.length > 0 && h('button.link', { onclick: () => go('settings') }, `Add free keys to unlock ${needs.length} more`))));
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
