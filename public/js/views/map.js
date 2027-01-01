/* global L, topojson */
import { h, icon, api, fill, extLink, utc, toast, timeEl } from '../ui.js';
import { state } from '../state.js';
import { saveItem } from '../items.js';
import { go } from '../router.js';
import { showCoords } from '../coords.js';

// Every group has its own shape as well as colour, so colour is never the only cue.
const COLORS = { hazard: '#e8650f', conflict: '#c01680', air: '#1a86d9', sea: '#0a9a78', outage: '#5b3fd6', news: '#6b7280' };
const PATHS = { hazard: '<circle cx="10" cy="10" r="8"/>', conflict: '<path d="M10 2l9 16H1z"/>', sea: '<path d="M10 1l8 9-8 9-8-9z"/>', outage: '<rect x="3" y="3" width="14" height="14" rx="2"/>', air: '<path d="M10 1c.9 0 1.5 1 1.5 2.2V7l7.5 4.7v2.1L11.5 11.5v3.9l2.4 1.9v1.6L10 17.8l-3.9 1.1v-1.6l2.4-1.9v-3.9L1 13.8v-2.1L8.5 7V3.2C8.5 2 9.1 1 10 1z"/>' };
const shape = (group, size, turn = 0) => `<svg viewBox="0 0 20 20" width="${size}" height="${size}" fill="${COLORS[group] || '#666'}" stroke="var(--surface)" stroke-width="1.2" aria-hidden="true"><g transform="rotate(${turn} 10 10)">${PATHS[group] || PATHS.hazard}</g></svg>`;
const swatch = (group) => { const el = h('i.swatch'); el.innerHTML = shape(group, 14); return el; };
let borders = null;
const yesterday = () => new Date(Date.now() - 864e5).toISOString().slice(0, 10);
const store = { on: new Set(['usgs']), base: 'plain', date: yesterday(), leisure: false };
// Yachts and sailing boats bury the ships that matter, so they are hidden until asked for.
const LEISURE = / · (?:Pleasure craft|Sailing)$/;

export function mapView(root, params) {
  const el = h('div.map', { 'aria-label': 'Map' }); const panel = h('aside.map-panel'); fill(root, h('div.map-wrap', el, panel));
  root.classList.add('flush');
  const map = L.map(el, { worldCopyJump: true, minZoom: 2, zoomControl: false }); L.control.zoom({ position: 'topright' }).addTo(map); L.control.scale().addTo(map);
  map.attributionControl.setPrefix(false);
  const b = state.desk.bbox; const lat = Number(params.get('lat')), lon = Number(params.get('lon'));
  if (params.get('lat') && Number.isFinite(lat) && Number.isFinite(lon)) { map.setView([lat, lon], Number(params.get('z')) || 9); // A marker, not a circle: circles are drawn in the same layer as the land and end up underneath it.
    L.marker([lat, lon], { icon: L.divIcon({ className: 'target', iconSize: [22, 22] }), interactive: false, zIndexOffset: 1000 }).bindTooltip(showCoords({ lat, lon }), { permanent: true, direction: 'top', offset: [0, -10] }).addTo(map); } else if (b) map.fitBounds([[b[1], b[0]], [b[3], b[2]]]); else map.setView([20, 0], 2);
  const land = L.geoJSON(null, { interactive: false, style: () => { const c = getComputedStyle(document.documentElement); return { color: c.getPropertyValue('--line-2').trim(), weight: 1, fillColor: c.getPropertyValue('--land').trim(), fillOpacity: store.base === 'plain' ? 1 : 0 }; } }).addTo(map);
  (borders ? Promise.resolve(borders) : fetch('vendor/countries-50m.json').then((r) => r.json()).then((t) => { borders = topojson.feature(t, t.objects.countries); return borders; })).then((g) => land.addData(g)).catch(() => toast('The base map did not load', 'error'));
  let tiles = null; const groups = new Map(); const status = new Map(); let picked = null; let gone = false;
  const setBase = () => {
    tiles?.remove(); tiles = null;
    if (store.base === 'streets') tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>', referrerPolicy: 'origin' });
    if (store.base === 'satellite') tiles = L.tileLayer(`https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_NOAA20_CorrectedReflectance_TrueColor/default/${store.date}/GoogleMapsCompatible_Level9/{z}/{y}/{x}.jpg`, { maxNativeZoom: 9, maxZoom: 12, attribution: 'Imagery: NASA EOSDIS GIBS' });
    if (store.base === 'night') tiles = L.tileLayer(`https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_NOAA20_DayNightBand_At_Sensor_Radiance/default/${store.date}/GoogleMapsCompatible_Level8/{z}/{y}/{x}.png`, { maxNativeZoom: 8, maxZoom: 11, attribution: 'Imagery: NASA EOSDIS GIBS' });
    if (tiles) { let failed = 0; tiles.on('tileerror', () => { failed += 1; if (failed === 4) toast('Some map pictures did not load. Try another date or base map.', 'error'); }); tiles.addTo(map); }
    land.setStyle({ fillOpacity: store.base === 'plain' ? 1 : 0, weight: store.base === 'plain' ? 1 : 0.6 });
  };
  const mark = (group, it) => {
    const big = it.severity === 'critical' ? 20 : it.severity === 'warning' ? 17 : group === 'air' ? 22 : 14; const track = group === 'air' ? Number((it.facts.find(([k]) => /^(track|heading|course)/i.test(k)) || [])[1]?.match(/[\d.]+/)?.[0]) : 0;
    return L.divIcon({ className: 'mk', iconSize: [big, big], html: shape(group, big, Number.isFinite(track) ? track : 0) });
  };
  const load = async (id) => {
    const def = state.meta.layers.find((x) => x.id === id); if (!def) return;
    const v = map.getBounds(); const bbox = [v.getWest(), v.getSouth(), v.getEast(), v.getNorth()].map((n) => n.toFixed(3)).join(',');
    status.set(id, { state: 'loading' }); paint(); let r; try { r = await api(`layer/${id}?bbox=${bbox}`); } catch (e) { r = { state: 'failed', error: e.message, items: [] }; }
    if (gone || !store.on.has(id)) return;
    groups.get(id)?.remove(); const g = L.layerGroup(); let n = 0;
    const shown = def.group === 'sea' && !store.leisure ? r.items.filter((i) => !LEISURE.test(i.title)) : r.items; const hidden = r.items.length - shown.length;
    for (const it of shown) if (it.lat != null) { n += 1; if (n > 1500) break; L.marker([it.lat, it.lon], { icon: mark(def.group, it), title: it.title, alt: it.title, keyboard: shown.length < 200 }).on('click keypress', () => { picked = it; paint(); }).addTo(g); }
    g.addTo(map); groups.set(id, g); status.set(id, { ...r, count: shown.filter((i) => i.lat != null).length, hidden, at: r.state === 'failed' ? null : r.items.map((i) => i.retrievedAt).sort()[0] || new Date().toISOString(), items: null }); paint();
  };
  const toggle = (id, on) => { if (on) { store.on.add(id); load(id); } else { store.on.delete(id); groups.get(id)?.remove(); groups.delete(id); status.delete(id); paint(); } };
  let t = null; map.on('moveend', () => { clearTimeout(t); t = setTimeout(() => { for (const id of store.on) load(id); }, 700); });
  map.on('click', (ev) => { const p = ev.latlng.wrap(); picked = { point: [p.lat, p.lng] }; paint(); });
  function paint() {
    fill(panel,
      h('form.row', { onsubmit: async (ev) => { ev.preventDefault(); const q = ev.target.q.value.trim(); if (!q) return; try { const { places } = await api(`geocode?q=${encodeURIComponent(q)}`); if (!places.length) return void toast('No place found with that name', 'error'); const p = places[0]; if (p.bbox) map.fitBounds([[p.bbox[1], p.bbox[0]], [p.bbox[3], p.bbox[2]]]); else map.setView([p.lat, p.lon], 11); } catch (e) { toast(e.message, 'error'); } } }, h('input', { name: 'q', type: 'search', placeholder: 'Go to a place', 'aria-label': 'Go to a place' }), h('button.btn', 'Go')),
      picked && h('div.picked', picked.point ? [h('strong', `${picked.point[0].toFixed(5)}, ${picked.point[1].toFixed(5)}`), h('div.row', h('button.btn', { onclick: () => go('investigate', { q: `${picked.point[0].toFixed(4)}, ${picked.point[1].toFixed(4)}` }) }, 'Investigate here'), extLink(`https://www.google.com/maps/@${picked.point[0]},${picked.point[1]},15z/data=!3m1!1e3`, 'High-detail imagery', 'btn'))]
        : [h('strong', picked.title), timeEl(picked, { word: true }), h('dl.facts', picked.facts.slice(0, 12).map(([k, x]) => [h('dt', k), h('dd', x)])), picked.approx && h('p.caution', icon('pin', 13), picked.approx), picked.caution && h('p.caution', icon('alert', 13), picked.caution), h('div.row', picked.url && extLink(picked.url, picked.source.name, 'btn'), h('button.btn', { onclick: () => saveItem(picked) }, icon('save'), 'Save'))], h('button.link', { onclick: () => { picked = null; paint(); } }, 'Clear')),
      h('fieldset', h('legend', 'Base map'), [['plain', 'Outline (works offline)'], ['streets', 'Streets'], ['satellite', 'Satellite, daily'], ['night', 'Night lights, daily']].map(([v, n]) => h('label.check', h('input', { type: 'radio', name: 'base', checked: store.base === v, onchange: () => { store.base = v; setBase(); paint(); } }), n)),
        ['satellite', 'night'].includes(store.base) && h('label', 'Image date (UTC)', h('input', { type: 'date', value: store.date, max: new Date().toISOString().slice(0, 10), onchange: (e) => { if (e.target.value) { store.date = e.target.value; setBase(); } } })), store.base === 'satellite' && h('p.muted.small', 'About 250 m to 375 m detail: good for smoke, storms and floods, not for vehicles or buildings. Clouds hide the ground.'), store.base === 'night' && h('p.muted.small', 'Moonlight, cloud and fires change brightness. Compare several nights before calling it a blackout.')),
      h('fieldset', h('legend', 'Layers'), state.meta.layers.map((l) => { const st = status.get(l.id); return h('div.layer', h('label.check', { title: [l.about, l.caveat].filter(Boolean).join(' ') }, h('input', { type: 'checkbox', checked: store.on.has(l.id), disabled: l.needsKey.length > 0, onchange: (e) => toggle(l.id, e.target.checked) }), swatch(l.group), l.title), h('small', l.needsKey.length ? 'Needs a free key' : !st ? '' : st.state === 'loading' ? 'Loading' : st.state === 'failed' ? h('span.err', st.error) : `${st.count} shown, ${st.state === 'stale' ? 'saved copy from' : 'checked'} ${utc(st.at)}`), store.on.has(l.id) && (st?.hidden > 0 || (l.group === 'sea' && store.leisure)) && h('button.link', { onclick: () => { store.leisure = !store.leisure; load(l.id); } }, store.leisure ? 'Hide leisure boats' : `Show ${st.hidden} hidden leisure boats`), store.on.has(l.id) && st?.note && h('p.muted.small', st.note), store.on.has(l.id) && l.caveat && h('p.muted.small', l.caveat)); })),
      h('p.muted.small', `Borders: Natural Earth, simplified.`));
  }
  setBase(); paint(); for (const id of [...store.on]) load(id);
  const timer = setInterval(() => { for (const id of store.on) if (state.meta.layers.find((l) => l.id === id)?.group === 'air') load(id); }, 60e3);
  setTimeout(() => map.invalidateSize(), 50);
  return () => { gone = true; clearInterval(timer); clearTimeout(t); map.remove(); root.classList.remove('flush'); };
}
