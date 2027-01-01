/* global SunCalc */
import { h, s, icon, api, fill, spinner, extLink, utc, copy, tierChip, toast } from '../ui.js';
import { state } from '../state.js';
import { imageLinks } from '../tools.js';
import { ZONES, inZone, fromZone, localZone } from '../zones.js';
import { saveItem } from '../items.js';
import { go } from '../router.js';
import { parseCoords, showCoords } from '../coords.js';

export function verifyView(root, params) {
  const urls = [];
  fill(root, h('div.page-head', h('div', h('h1', 'Verify'), h('p.muted', 'Check a page, a picture, a time or a shadow. Files you add here are read in your browser and never uploaded.'))), h('div.tools', pageTool(params.get('url')), fileTool(urls), sunTool(), clockTool()));
  return () => urls.forEach(URL.revokeObjectURL);
}

function pageTool(initial) {
  const out = h('div'); const input = h('input', { type: 'url', name: 'u', placeholder: 'https://', 'aria-label': 'Web page address', value: initial || '', required: true });
  const run = async (e) => {
    e?.preventDefault(); const url = input.value.trim(); if (!url) return; fill(out, spinner('Opening the page'));
    const links = h('div.row', extLink(`https://web.archive.org/web/*/${url}`, 'Earlier copies', 'chip'), extLink(`https://web.archive.org/save/${url}`, 'Save a copy now', 'chip'), extLink(`https://archive.ph/${url}`, 'archive.today', 'chip'));
    try {
      const p = await api('page', { method: 'POST', body: { url } });
      const published = (p.dates || []).find((d) => /Published/.test(d.label)) || p.dates?.[0];
      const item = { id: `page-${p.sha256.slice(0, 12)}`, source: { id: 'page', name: 'Page check' }, kind: 'reference', title: p.title || p.finalUrl, summary: p.description || '', url: p.finalUrl, outlet: p.outlet, author: p.author, time: published?.time || null, timeKind: 'published', dateOnly: published?.dateOnly, retrievedAt: p.retrievedAt, facts: [['SHA-256 of page', p.sha256], ...(p.dates || []).map((d) => [d.label, d.dateOnly ? d.time.slice(0, 10) : d.time])], links: [] };
      fill(out, p.warnings.map((w) => h('p.caution', icon('alert', 14), w)), h('h3', p.title || 'No title'), h('p', h('b', p.outlet.name), ' ', tierChip(p.outlet, state.meta.tiers), p.author && ` ${p.author}`), p.outlet.note && h('p.muted', p.outlet.note),
        h('dl.facts', (p.dates || []).map((d) => [h('dt', d.label), h('dd', utc(d.time, d.dateOnly))]), p.lastModified && [h('dt', 'Server says last changed'), h('dd', utc(p.lastModified))], h('dt', 'Opened'), h('dd', utc(p.retrievedAt)), h('dt', 'Fingerprint (SHA-256)'), h('dd', h('button.link.mono', { onclick: () => copy(p.sha256) }, `${p.sha256.slice(0, 24)}…`)), p.hops.length > 1 && [h('dt', 'Redirects'), h('dd', String(p.hops.length - 1))]),
        p.image && h('div', h('h4', 'Search for the main picture'), h('div.row', imageLinks(p.image).map((l) => extLink(l.url, l.label, 'chip')))), h('h4', 'Archives'), links, p.text && h('details', h('summary', 'Page text'), h('p.pagetext', p.text)), h('div.row', h('button.btn', { onclick: () => saveItem(item) }, icon('save'), 'Save to case'), h('button.btn', { onclick: () => go('investigate', { q: p.title || url }) }, icon('search'), 'Find other reports')));
    } catch (err) { fill(out, h('p.caution', icon('alert', 14), `${err.message} Try an archive copy:`), links); }
  };
  if (initial) setTimeout(run);
  return h('section.card.tool', h('h2', 'Web page'), h('p.muted', 'Who published it, when, and whether the page contradicts itself.'), h('form.row', { onsubmit: run }, input, h('button.btn.primary', 'Check page')), out);
}

let exifLib = null;
function loadExif() {
  if (!exifLib) exifLib = new Promise((ok, bad) => { const el = document.createElement('script'); el.src = 'vendor/exif-reader.js'; el.onload = () => ok(window.ExifReader); el.onerror = () => { exifLib = null; bad(new Error('The metadata reader did not load.')); }; document.head.append(el); });
  return exifLib;
}
function fileTool(urls) {
  const out = h('div');
  const read = async (file) => {
    if (!file) return; fill(out, spinner('Reading the file'));
    if (file.size > 500e6) return void fill(out, h('p.caution', icon('alert', 14), 'Files over 500 MB cannot be read here.'));
    const buf = await file.arrayBuffer(); const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map((b) => b.toString(16).padStart(2, '0')).join('');
    let ex = null; let exErr = null; const isImg = file.type.startsWith('image/');
    if (isImg) { try { const R = await loadExif(); const all = R.load(buf, { expanded: true }); const t = { ...all.iptc, ...all.xmp, ...all.exif }; delete t._raw; if (Object.keys(all.exif || {}).length + Object.keys(all.xmp || {}).length + Object.keys(all.iptc || {}).length) ex = { tags: t, gps: all.gps }; } catch (e) { exErr = e; } }
    const head = new Uint8Array(buf.slice(0, Math.min(buf.byteLength, 4e6))); let latin = ''; for (let i = 0; i < head.length; i += 32768) latin += String.fromCharCode(...head.subarray(i, i + 32768));
    const c2pa = /c2pa|jumbf/i.test(latin); const ai = (latin.match(/trainedAlgorithmicMedia|Midjourney|DALL.E\b|Stable Diffusion|Adobe Firefly|Made with Google AI|SynthID/) || [])[0];
    const url = URL.createObjectURL(file); urls.push(url); const media = isImg ? h('img.preview', { src: url, alt: 'The file you added' }) : file.type.startsWith('video/') ? h('video.preview', { src: url, controls: true }) : null;
    const g = (...ks) => { for (const k of ks) { const v = ex?.tags[k]?.description; if (v != null && String(v).trim() && String(v) !== '[object Object]') return String(v).trim().slice(0, 300); } return null; }; const lat = ex?.gps?.Latitude, lon = ex?.gps?.Longitude; const taken = g('DateTimeOriginal', 'CreateDate');
    const facts = [['File', `${file.name}, ${(file.size / 1e6).toFixed(2)} MB, ${file.type || 'unknown type'}`], ['Taken (camera clock)', taken && `${taken}${g('OffsetTimeOriginal') ? ` ${g('OffsetTimeOriginal')}` : ', no time zone recorded'}`], ['Camera', [g('Make'), g('Model')].filter(Boolean).join(' ')], ['Edited with', g('Software', 'CreatorTool')], ['GPS position', Number.isFinite(lat) && `${lat.toFixed(6)}, ${lon.toFixed(6)}`], ['Credit', [g('Artist', 'By-line', 'creator'), g('Credit'), g('Copyright', 'Copyright Notice', 'rights')].filter(Boolean).join(', ')], ['Caption', g('ImageDescription', 'Caption/Abstract', 'description')], ['Fingerprint (SHA-256)', digest]].filter(([, v]) => v);
    fill(out, media, ai && h('p.caution', icon('alert', 14), `The file contains the marker “${ai}”, used by AI image tools. That is a strong hint it was generated or edited with AI.`), c2pa && h('p.note', icon('info', 14), 'The file carries Content Credentials. ', extLink('https://contentcredentials.org/verify', 'Open the official checker')),
      h('dl.facts', facts.map(([k, v]) => [h('dt', k), h('dd', String(v))])),
      isImg && !ex && h('p.note', icon('info', 14), exErr ? 'Camera details could not be read from this file type.' : 'No camera details. Social networks remove them, so this says nothing either way.'), ex && h('p.muted', 'Camera details can be edited. Treat them as a lead, not proof.'),
      !isImg && media && h('p.muted', 'For video: pause on clear frames, screenshot them, and run each through reverse image search. Look for signs, uniforms, weather and shadows.'),
      h('div.row', Number.isFinite(lat) && h('button.btn', { onclick: () => go('map', { lat, lon, z: 13 }) }, icon('pin'), 'Show on map'), extLink('https://lens.google.com/', 'Google Lens', 'chip'), extLink('https://tineye.com/', 'TinEye', 'chip'), extLink('https://yandex.com/images/', 'Yandex Images', 'chip')),
      h('p.muted.small', 'To search for this file, drop it on one of these sites yourself. That sends it to them.'),
      h('h4', 'Record two separate findings'), h('ul.checks', h('li', 'The event: did it happen, by independent reporting?'), h('li', 'The picture: is it authentic, from this place, on this date? Real footage with a false caption is the most common fake.')));
  };
  const input = h('input', { type: 'file', accept: 'image/*,video/*', id: 'vf', onchange: (e) => read(e.target.files[0]).catch((err) => fill(out, h('p.caution', err.message))) });
  const drop = h('label.drop', { for: 'vf', ondragover: (e) => { e.preventDefault(); drop.classList.add('over'); }, ondragleave: () => drop.classList.remove('over'), ondrop: (e) => { e.preventDefault(); drop.classList.remove('over'); read(e.dataTransfer.files[0]).catch((err) => fill(out, h('p.caution', err.message))); } }, icon('plus'), 'Drop a photo or video, or choose a file', input);
  const link = h('input', { type: 'url', placeholder: 'https://… (address of the picture)', 'aria-label': 'Picture address' }); const ll = h('div.row');
  return h('section.card.tool', h('h2', 'Photo or video'), h('p.muted', 'Camera details, location, AI markers and a fingerprint.'), drop, out, h('h4', 'Or search by picture address'), h('form.row', { onsubmit: (e) => { e.preventDefault(); if (!/^https?:\/\//.test(link.value.trim())) return toast('Enter a full web address', 'error'); fill(ll, imageLinks(link.value.trim()).map((l) => extLink(l.url, l.label, 'chip'))); return undefined; } }, link, h('button.btn', 'Get search links')), ll);
}

const deg = (r) => (r * 180) / Math.PI; const compass = (d) => ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'][Math.round(d / 22.5) % 16];
export function sunAt(ms, lat, lon) { const p = SunCalc.getPosition(new Date(ms), lat, lon); const alt = deg(p.altitude); const az = (deg(p.azimuth) + 180 + 360) % 360; return { alt, az, shadowDir: (az + 180) % 360, ratio: alt > 0.5 ? 1 / Math.tan(p.altitude) : null }; }
const zoneOptions = (sel) => { const l = localZone(); const list = ZONES.some(([z]) => z === l) ? ZONES : [[l, `Your time (${l})`], ...ZONES]; return list.map(([z, n]) => h('option', { value: z, selected: z === sel }, z === l && !n.startsWith('Your') ? `${n} (your time)` : n)); };

function sunTool() {
  const now = inZone(Date.now(), 'UTC'); const d = state.desk?.point || { lat: 23.1452, lon: -82.3385, zone: 'America/Havana' };
  const f = h('form.fields', { onsubmit: (e) => { e.preventDefault(); calc(); }, oninput: () => calc() }, h('label.span2', 'Latitude, longitude', h('input', { name: 'pos', value: `${d.lat}, ${d.lon}` })), h('label', 'Date', h('input', { name: 'date', type: 'date', value: now.date })), h('label', 'Clock time', h('input', { name: 'time', type: 'time', value: '12:00' })), h('label.span2', 'Clock in', h('select', { name: 'zone' }, zoneOptions(d.zone))));
  const out = h('div');
  const calc = () => {
    const at0 = parseCoords(f.pos.value); if (!at0 || !f.date.value || !f.time.value) return void fill(out, h('p.muted', f.pos.value.trim() && !at0 ? 'Those coordinates could not be read. Write them as 23.1452, -82.3385 or 23.1452 N, 82.3385 W.' : 'Enter coordinates, a date and a time.'));
    const { lat, lon } = at0; const ms = fromZone(f.date.value, f.time.value, f.zone.value); const p = sunAt(ms, lat, lon); const t = SunCalc.getTimes(new Date(fromZone(f.date.value, '12:00', f.zone.value)), lat, lon); const at = (x) => (isNaN(x) ? 'none that day' : inZone(x.getTime(), f.zone.value).time);
    const moon = SunCalc.getMoonIllumination(new Date(ms)); const day = p.alt > -0.833; const xy = (a, r) => [50 + r * Math.sin((a * Math.PI) / 180), 50 - r * Math.cos((a * Math.PI) / 180)]; const [sx, sy] = xy(p.az, 38), [hx, hy] = xy(p.shadowDir, 30);
    return void fill(out, h('div.sun', s('svg', { viewBox: '0 0 100 100', role: 'img', 'aria-label': day ? `Sun in the ${compass(p.az)}, shadows point ${compass(p.shadowDir)}` : 'The sun is below the horizon' }, s('circle', { cx: 50, cy: 50, r: 38, class: 'ring' }), ['N', 'E', 'S', 'W'].map((n, i) => { const [x, y] = xy(i * 90, 45); return s('text', { x, y: y + 3, 'text-anchor': 'middle' }, n); }), day ? [p.ratio && s('line', { x1: 50, y1: 50, x2: hx, y2: hy, class: 'shadow' }), s('circle', { cx: sx, cy: sy, r: 5, class: 'sunmark' })] : null, s('circle', { cx: 50, cy: 50, r: 2.5, class: 'post' })),
      h('div', h('p.muted.small', `Read as ${showCoords(at0)}`), h('p.lead', p.alt > 0.5 ? `Daylight. Shadows point ${compass(p.shadowDir)} (${Math.round(p.shadowDir)}°).` : day ? 'Sun on the horizon.' : p.alt > -6 ? 'Twilight: sun just below the horizon.' : 'Dark: the sun is well below the horizon.'), h('dl.facts', h('dt', 'Sun direction'), h('dd', `${Math.round(p.az)}° (${compass(p.az)})`), h('dt', 'Sun height'), h('dd', `${p.alt.toFixed(1)}°`), p.ratio && [h('dt', 'Shadow length'), h('dd', p.ratio > 20 ? 'More than 20 times the object’s height' : `${p.ratio.toFixed(2)} times the object’s height`)], h('dt', 'Sunrise, sunset'), h('dd', `${at(t.sunrise)}, ${at(t.sunset)}`), h('dt', 'Moon lit'), h('dd', `${Math.round(moon.fraction * 100)}%`), h('dt', 'UTC'), h('dd', utc(new Date(ms).toISOString()))))), h('p.muted', day ? 'Compare with shadows in the picture. A mismatch means the claimed time or place is wrong.' : p.alt > -6 ? 'There is still some light in the sky, but no direct sun, so nothing casts a clear shadow.' : 'A daylight scene cannot show an event at this time and place.'));
  };
  calc(); return h('section.card.tool', h('h2', 'Sun and shadows'), h('p.muted', 'Does the light in a picture fit the claimed time and place?'), f, out);
}
function clockTool() {
  const now = inZone(Date.now(), 'UTC'); const f = h('form.fields', { onsubmit: (e) => e.preventDefault(), oninput: () => calc() }, h('label', 'Date', h('input', { name: 'date', type: 'date', value: now.date })), h('label', 'Time', h('input', { name: 'time', type: 'time', value: now.time })), h('label.span2', 'Clock in', h('select', { name: 'zone' }, zoneOptions('UTC')))); const out = h('div');
  const calc = () => { if (!f.date.value || !f.time.value) return; const ms = fromZone(f.date.value, f.time.value, f.zone.value); fill(out, h('table.zones', h('tbody', [...(ZONES.some(([z]) => z === localZone()) ? [] : [[localZone(), 'Your time']]), ...ZONES].map(([z, n]) => { const x = inZone(ms, z); return h('tr', { class: z === f.zone.value ? 'on' : '' }, h('th', { scope: 'row' }, n, z === localZone() && n !== 'Your time' ? ' (you)' : ''), h('td.num', x.time), h('td', `${x.weekday}, ${utc(`${x.date}T00:00:00Z`, true)}`), h('td.muted', x.offset)); })))); };
  calc(); return h('section.card.tool', h('h2', 'Time converter'), h('p.muted', `Reports mix local, Washington and UTC times.${Date.now() < Date.UTC(2027, 2, 14, 7) ? ' Cuba kept summer time this winter, so Havana is an hour ahead of Washington until 14 March 2027.' : ''}`), f, out);
}
