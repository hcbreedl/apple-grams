// Small DOM toolkit. All source text goes in as text nodes, never as HTML.
export function h(tag, props, ...kids) {
  const [name, ...cls] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (cls.length) el.className = cls.join(' ');
  if (props && (typeof props !== 'object' || props instanceof Node || Array.isArray(props))) { kids.unshift(props); props = null; }
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null) continue; if (k.startsWith('aria-')) { el.setAttribute(k, String(v)); continue; } if (v === false) continue;
    if (k === 'class') el.className = [el.className, v].filter(Boolean).join(' ');
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') Object.assign(el.style, v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k in el && !['list', 'form', 'type', 'width', 'height'].includes(k)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  add(el, kids); return el;
}
function add(el, kids) { for (const k of kids) { if (k == null || k === false) continue; if (Array.isArray(k)) add(el, k); else el.append(k instanceof Node ? k : String(k)); } }
export function s(tag, attrs, ...kids) { const el = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(attrs || {})) if (v != null) el.setAttribute(k, v); for (const k of kids.flat()) if (k != null) el.append(k instanceof Node ? k : String(k)); return el; }
/** Replaces the content and puts the keyboard back where it was, with whatever was half typed. */
export function fill(el, ...kids) {
  const was = document.activeElement; const inside = was && was !== el && el.contains(was) ? spot(el, was) : null;
  el.replaceChildren(); add(el, kids);
  if (inside) { const to = find(el, inside); if (to && to !== document.activeElement) { to.focus({ preventScroll: true }); if (inside.text != null && 'value' in to && to.value !== inside.text) to.value = inside.text; if (inside.caret != null) try { to.setSelectionRange(inside.caret, inside.caret); } catch { /* not a text box */ } } }
  return el;
}
const nameOf = (x) => x.id || x.dataset?.key || x.getAttribute('aria-label') || x.name || x.textContent.slice(0, 80);
const typing = (x) => /^(TEXTAREA|INPUT)$/.test(x.tagName) && !['checkbox', 'radio', 'date', 'time', 'button'].includes(x.type);
function spot(el, x) { const same = [...el.querySelectorAll(x.tagName)]; const named = same.filter((y) => nameOf(y) === nameOf(x)); return { tag: x.tagName, name: nameOf(x), nth: named.indexOf(x), text: typing(x) ? x.value : null, caret: typing(x) ? x.selectionStart : null }; }
function find(el, s) { const named = [...el.querySelectorAll(s.tag)].filter((y) => nameOf(y) === s.name); return named[s.nth] || named[0] || null; }

const PATHS = {
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14ZM16 16l5 5', board: 'M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z', map: 'M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2ZM9 4v14M15 6v14',
  verify: 'M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6l-8-3ZM8.5 12l2.5 2.5 4.5-5', cases: 'M3 7V5h6l2 2h10v12H3V7Z', watch: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4l2-2ZM10 21h4', sources: 'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3ZM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
  settings: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4', ext: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6', save: 'M6 3h12v18l-6-4-6 4V3Z', check: 'm5 12 5 5 9-10', alert: 'M12 4 2.5 20h19L12 4ZM12 10v5M12 17.5v.5', x: 'M6 6l12 12M18 6 6 18', down: 'm6 9 6 6 6-6', dot: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z',
  one: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16ZM11 9l1.5-1v8', half: 'M12 4a8 8 0 1 0 0 16V4ZM12 4a8 8 0 0 1 0 16', flag: 'M5 21V4h13l-2 4 2 4H5', chat: 'M4 5h16v11H9l-5 4V5Z', scale: 'M12 4v16M6 20h12M4 8h16M4 8l-2 6h5L4 8ZM20 8l-3 6h5l-2-6Z', info: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16ZM12 11v5M12 8v.5', refresh: 'M20 11a8 8 0 1 0-2 6M20 5v6h-6', key: 'M8 11a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM11 12l8-8M16 7l3 3', clock: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16ZM12 8v4l3 2', plus: 'M12 5v14M5 12h14', trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13', pin: 'M12 21s7-6 7-11a7 7 0 0 0-14 0c0 5 7 11 7 11ZM12 8a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z', spark: 'M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2 2-6Z',
};
export function icon(name, size = 16) { const el = s('svg', { viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', class: 'icon' }); el.append(s('path', { d: PATHS[name] || PATHS.dot })); return el; }

export async function api(path, { method = 'GET', body, signal } = {}) {
  let res;
  try { res = await fetch(`/api/${path}`, { method, signal, headers: method === 'GET' ? {} : { 'content-type': 'application/json' }, body: method === 'GET' ? undefined : JSON.stringify(body || {}) }); } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw Object.assign(new Error('Situation Desk is not running. Start it again and this page will carry on.'), { kind: 'down' });
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `Request failed (${res.status}).`), { kind: data.kind, current: data.current });
  return data;
}
export function toast(text, kind = 'info', action) {
  const el = h('div.toast', { class: kind }, icon(kind === 'error' ? 'alert' : 'check'), h('span', text), action && h('button.link', { onclick: () => { action.run(); el.remove(); } }, action.label));
  const box = document.getElementById('toasts'); const top = [...document.querySelectorAll('dialog[open]')].at(-1); (top || box.parentElement).append(box); // a message behind an open dialog would be dimmed
  box.append(el); setTimeout(() => el.remove(), kind === 'error' ? 9000 : 5000);
}

// ---------- time: always UTC first, local on hover ----------
const pad = (n) => String(n).padStart(2, '0'); const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function utc(iso, dateOnly) { const d = new Date(iso); if (isNaN(d)) return ''; const y = d.getUTCFullYear() === new Date().getUTCFullYear() ? '' : ` ${d.getUTCFullYear()}`; return `${d.getUTCDate()} ${MON[d.getUTCMonth()]}${y}${dateOnly ? '' : `, ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`}`; }
export function ago(iso) { const sec = (Date.now() - Date.parse(iso)) / 1000; const a = Math.abs(sec); const [n, u] = a < 3600 ? [a / 60, 'min'] : a < 86400 * 2 ? [a / 3600, 'h'] : a < 86400 * 60 ? [a / 86400, 'days'] : a < 86400 * 700 ? [a / 86400 / 30.4, 'months'] : [a / 86400 / 365.25, 'years']; const r = Math.round(n); if (a < 60) return 'just now'; return sec < 0 ? `in ${r} ${u}` : `${r} ${u} ago`; }
export const TIMEWORD = { published: 'Published', indexed: 'First indexed', observed: 'Observed', updated: 'Updated', issued: 'Issued', occurred: 'Occurred', filed: 'Filed', listed: 'Listed', posted: 'Posted', effective: 'Effective', captured: 'Captured' };
export function timeEl(it, { word = false } = {}) {
  if (!it.time) return h('span.time.missing', { title: 'The source did not give a time.' }, 'No date given');
  const local = new Date(it.time).toLocaleString([], { dateStyle: 'full', timeStyle: it.dateOnly ? undefined : 'short' });
  return h('time.time', { dateTime: it.time, title: `${TIMEWORD[it.timeKind] || 'Time'}. ${it.dateOnly ? 'The source gives a date only.' : `Your time: ${local}`}`, class: it.timeSuspect ? 'suspect' : '' },
    (word || !['published', 'posted'].includes(it.timeKind)) && `${TIMEWORD[it.timeKind] || ''} `, utc(it.time, it.dateOnly), it.dateOnly ? '' : ` · ${ago(it.time)}`, it.timeSuspect && ' (future date, check)');
}

export const STATUS = {
  strong: ['good', 'check'], partial: ['info', 'half'], single: ['warning', 'one'], official: ['info', 'flag'], oneside: ['serious', 'scale'], social: ['serious', 'chat'], unrated: ['neutral', 'info'], factchecked: ['info', 'verify'], disputed: ['serious', 'scale'], denial: ['warning', 'scale'], satire: ['neutral', 'info'],
};
export function badge(status, label) { const [tone, ic] = STATUS[status] || ['neutral', 'info']; return h('span.badge', { class: tone }, icon(ic, 13), label); }
export function sev(level) { if (!level || level === 'info') return null; const m = { notice: ['info', 'info', 'Notice'], warning: ['warning', 'alert', 'Warning'], critical: ['critical', 'alert', 'Critical'] }[level]; return h('span.badge', { class: m[0] }, icon(m[1], 13), m[2]); }
export function tierChip(outlet, tiers) { const t = tiers?.[outlet.tier]; return h('span.tier', { class: `t-${outlet.tier}`, title: [t?.help, outlet.note].filter(Boolean).join(' ') }, t?.label || outlet.tier); }
export function extLink(url, label, cls = '') { return h('a', { href: url, target: '_blank', rel: 'noopener noreferrer nofollow', class: cls }, label, icon('ext', 12)); }
export function empty(title, detail, action) { return h('div.empty', h('strong', title), detail && h('p', detail), action); }
export function spinner(label = 'Loading') { return h('div.loading', { role: 'status' }, h('span.spin'), label); }
export function dialog(title, body, { onclose, wide } = {}) {
  const d = h('dialog.dialog', { class: wide ? 'wide' : '' }, h('header', h('h2', title), h('button.icon-btn', { 'aria-label': 'Close', onclick: () => d.close() }, icon('x'))), h('div.dialog-body', body));
  d.addEventListener('close', () => { d.remove(); onclose?.(); }); d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  document.body.append(d); d.showModal(); return d;
}
export function confirmBox(title, text, yes) { return new Promise((resolve) => { let ok = false; const d = dialog(title, [h('p', text), h('div.row.end', h('button.btn', { onclick: () => d.close() }, 'Keep it'), h('button.btn.danger', { onclick: () => { ok = true; d.close(); } }, yes))], { onclose: () => resolve(ok) }); }); }
export async function copy(text) { try { await navigator.clipboard.writeText(text); toast('Copied'); } catch { toast('Could not copy', 'error'); } }
