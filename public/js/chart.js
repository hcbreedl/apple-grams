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
