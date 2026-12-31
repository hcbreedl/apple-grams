// Coverage over time: stacked columns, hover and keyboard readout, table twin.
import { h, s, fill, utc } from './ui.js';
const SERIES = [['news', 'News', 'var(--series-1)'], ['official', 'Official', 'var(--series-2)'], ['social', 'Social', 'var(--series-3)']];
const spanWord = (ms) => (ms < 3600e3 ? `${ms / 60e3} minutes` : ms < 864e5 ? `${ms / 3600e3} hour${ms === 3600e3 ? '' : 's'}` : ms === 864e5 ? 'day' : `${ms / 864e5} days`);

export function coverageChart(tl) {
  const b = tl.buckets; if (!b.length) return h('p.muted', 'No results carry an exact time yet.');
  const used = SERIES.filter(([k]) => b.some((x) => x[k]));
  const W = 320, H = 96, L = 24, B = 18, T = 6; const max = Math.max(...b.map((x) => x.news + x.official + x.social), 1);
  const nice = max <= 4 ? max : [5, 10, 20, 50, 100, 200, 500, 1000, 2000].find((n) => n >= max) || max;
  const bw = (W - L) / b.length, y = (v) => T + (H - T - B) * (1 - v / nice), w = Math.max(1, Math.min(24, bw - 2));
  const tip = h('div.tip', { hidden: true });
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': `Results per ${spanWord(tl.bucketMs)}, from ${utc(b[0].start)} to ${utc(b.at(-1).start)}. Peak ${max}.` });
  for (const v of [0, nice]) svg.append(s('line', { x1: L, x2: W, y1: y(v), y2: y(v), class: v ? 'grid' : 'axis' }), s('text', { x: L - 4, y: y(v) + 3, 'text-anchor': 'end' }, v));
  const show = (i, on) => { const x = b[i]; tip.hidden = !on; if (!on) return; fill(tip, h('div.tip-head', `${utc(x.start)}, ${spanWord(tl.bucketMs)}`), used.map(([k, n, c]) => h('div', h('i', { style: { background: c } }), h('b', x[k]), ` ${n}`))); tip.style.left = `${Math.min(72, Math.max(0, ((L + i * bw) / W) * 100 - 14))}%`; };
  b.forEach((x, i) => {
    let base = 0; const g = s('g', { class: 'col', tabindex: b.length <= 60 ? 0 : null, 'aria-label': `${utc(x.start)}: ${used.map(([k, n]) => `${x[k]} ${n}`).join(', ')}` });
    const cx = L + i * bw + (bw - w) / 2;
    used.forEach(([k, , c]) => { if (!x[k]) return; const y1 = y(base + x[k]), y0 = y(base) - (base ? 1.5 : 0); base += x[k]; const top = used.slice(used.findIndex((u) => u[0] === k) + 1).every((u) => !x[u[0]]); const r = top ? Math.min(3, w / 2, Math.max(0, y0 - y1)) : 0; g.append(s('path', { d: `M${cx} ${y0}V${y1 + r}Q${cx} ${y1} ${cx + r} ${y1}H${cx + w - r}Q${cx + w} ${y1} ${cx + w} ${y1 + r}V${y0}Z`, style: `fill:${c}` })); });
    g.append(s('rect', { x: L + i * bw, y: T, width: bw, height: H - T - B, fill: 'transparent' }));
    for (const [ev, on] of [['pointerenter', 1], ['pointerleave', 0], ['focus', 1], ['blur', 0]]) g.addEventListener(ev, () => show(i, on));
    svg.append(g);
  });
  svg.append(s('text', { x: L, y: H - 4 }, utc(b[0].start).replace(/, .*/, '')), s('text', { x: W, y: H - 4, 'text-anchor': 'end' }, utc(b.at(-1).start).replace(/, .*/, '')));
  const rows = b.filter((x) => x.news + x.official + x.social);
  return h('div.chart-wrap', used.length > 1 && h('div.legend', used.map(([, n, c]) => h('span', h('i', { style: { background: c } }), n))), h('div.chart-box', svg, tip),
    h('details.table-twin', h('summary', 'Show as table'), h('table', h('thead', h('tr', h('th', 'From (UTC)'), used.map(([, n]) => h('th.num', n)))), h('tbody', rows.map((x) => h('tr', h('td', utc(x.start)), used.map(([k]) => h('td.num', x[k]))))))));
}

/** One small line chart per signal: the units differ, so they never share an axis. Missing readings stay gaps. */
export function signalCharts(c, { only } = {}) {
  const list = (c.series || []).filter((x) => x.points.some((p) => p[1] != null)).slice(0, only || 9);
  return list.length ? h('div.signals', list.map((x) => signalChart(x, Date.parse(c.from)))) : null;
}
function signalChart(x, from) {
  const pts = x.points.map(([t, v]) => [Date.parse(t), v]); const W = 320, H = 92, L = 4, B = 16, T = 8; const t0 = pts[0][0], t1 = pts.at(-1)[0] || t0 + 1;
  const max = Math.max(...pts.map((p) => p[1] ?? 0), x.usual || 0) * 1.05 || 1; const fmt = (v) => (v >= 100 ? Math.round(v).toLocaleString() : String(Math.round(v * 10) / 10));
  const px = (t) => L + ((t - t0) / (t1 - t0 || 1)) * (W - L), py = (v) => T + (H - T - B) * (1 - v / max);
  let d = '', pen = false; for (const [t, v] of pts) { if (v == null) { pen = false; continue; } d += `${pen ? 'L' : 'M'}${px(t).toFixed(1)} ${py(v).toFixed(1)}`; pen = true; }
  const known = pts.filter((p) => p[1] != null); const last = known.at(-1); const share = (v) => (x.usual >= 5 ? `, ${Math.round((v / x.usual) * 100)}% of usual` : '');
  const tip = h('div.tip', { hidden: true }); const cross = s('line', { y1: T, y2: H - B, class: 'cross', visibility: 'hidden' }), dot = s('circle', { r: 4, class: 'dot', visibility: 'hidden' });
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', tabindex: 0, 'aria-label': `${x.name}, ${x.unit}. Last reading ${fmt(last[1])}${share(last[1])}, ${utc(new Date(last[0]).toISOString())}. Use the arrow keys to read values.` },
    from > t0 && s('rect', { x: px(from), y: T, width: Math.max(0, W - px(from)), height: H - T - B, class: 'period' }),
    s('line', { x1: L, x2: W, y1: H - B, y2: H - B, class: 'axis' }), x.usual ? s('line', { x1: L, x2: W, y1: py(x.usual), y2: py(x.usual), class: 'usual' }) : null,
    s('path', { d, class: 'line' }), cross, dot,
    s('text', { x: L, y: H - 4 }, utc(new Date(t0).toISOString()).replace(/, .*/, '')), s('text', { x: W, y: H - 4, 'text-anchor': 'end' }, utc(new Date(t1).toISOString()).replace(/, .*/, '')));
  let at = pts.length - 1;
  const show = (i) => { at = Math.max(0, Math.min(pts.length - 1, i)); const [t, v] = pts[at]; tip.hidden = false; cross.setAttribute('visibility', 'visible'); cross.setAttribute('x1', px(t)); cross.setAttribute('x2', px(t)); dot.setAttribute('visibility', v == null ? 'hidden' : 'visible'); if (v != null) { dot.setAttribute('cx', px(t)); dot.setAttribute('cy', py(v)); }
    fill(tip, h('div.tip-head', utc(new Date(t).toISOString())), v == null ? 'No reading' : [h('b', fmt(v)), share(v)]); const f = px(t) / W; tip.style.left = f > 0.5 ? 'auto' : `${f * 100}%`; tip.style.right = f > 0.5 ? `${(1 - f) * 100}%` : 'auto'; };
  const hide = () => { tip.hidden = true; for (const e of [cross, dot]) e.setAttribute('visibility', 'hidden'); };
  svg.addEventListener('pointermove', (e) => { const r = svg.getBoundingClientRect(); const t = t0 + ((((e.clientX - r.left) / r.width) * W - L) / (W - L)) * (t1 - t0); show(Math.round(((t - t0) / (t1 - t0 || 1)) * (pts.length - 1))); });
  svg.addEventListener('pointerleave', hide); svg.addEventListener('blur', hide); svg.addEventListener('focus', () => show(at));
  svg.addEventListener('keydown', (e) => { const step = { ArrowLeft: -1, ArrowRight: 1, PageUp: -24, PageDown: 24 }[e.key]; if (step) { e.preventDefault(); show(at + step); } });
  const every = Math.max(1, Math.ceil(pts.length / 60)); const rows = pts.filter((_, i) => i % every === 0 || i === pts.length - 1).reverse();
  return h('figure.signal', h('figcaption', h('b', x.name), h('span.muted', ` ${x.unit}`)), h('div.chart-box', svg, tip), h('p.muted.small', x.usual ? `Dashed line: usual level, ${fmt(x.usual)}. ` : '', from > t0 ? 'Shaded: the period you asked about.' : ''),
    h('details.table-twin', h('summary', 'Show as table'), h('table', h('thead', h('tr', h('th', 'Time (UTC)'), h('th.num', x.unit))), h('tbody', rows.map(([t, v]) => h('tr', h('td', utc(new Date(t).toISOString())), h('td.num', v == null ? 'No reading' : fmt(v))))))));
}
