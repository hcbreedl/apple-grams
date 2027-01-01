// Reads a position as people write it. Used by the search box and the sun tool, so they cannot disagree.
const HEMI = '[NSEWO]'; // O is the Spanish "oeste"
const NUM = '[+-]?\\d{1,3}(?:[.]\\d+)?';
// Degrees, with optional minutes and seconds, and the hemisphere before or after.
const PART = `(${HEMI})?\\s*(${NUM})\\s*(?:[°º]\\s*)?(?:(\\d{1,2}(?:[.]\\d+)?)\\s*['’′]\\s*)?(?:(\\d{1,2}(?:[.]\\d+)?)\\s*(?:["”″]|'')\\s*)?(${HEMI})?`;
const PAIR = new RegExp(`^\\s*\\(?\\s*${PART}\\s*(?:[,;/]\\s*|\\s+)${PART}\\s*\\)?\\s*$`, 'i');

/** { lat, lon } or null. South and west are negative, whether written as a sign or a letter. */
export function parseCoords(text) {
  const raw = String(text ?? '').trim(); const m = raw.match(PAIR); if (!m) return null;
  const side = (i) => ({ before: m[i], deg: m[i + 1], min: m[i + 2], sec: m[i + 3], after: m[i + 4] });
  const a = side(1); const b = side(6);
  // "N 23 W 82": a letter between the two numbers belongs to the second.
  if (!a.before && a.after && !b.before && !b.after) return null;
  if (a.before && a.after) { if (b.before) return null; b.before = a.after; a.after = undefined; }
  const marked = /[NSEWO°º,]/i.test(raw) || /\d[.]\d/.test(raw); if (!marked) return null;
  const read = (p) => {
    if ((p.min && Number(p.min) >= 60) || (p.sec && Number(p.sec) >= 60)) return null;
    const letter = (p.before || p.after || '').toUpperCase(); const value = Math.abs(Number(p.deg)) + Number(p.min || 0) / 60 + Number(p.sec || 0) / 3600;
    return { value: (p.deg.startsWith('-') || letter === 'S' || letter === 'W' || letter === 'O' ? -value : value), axis: letter ? (letter === 'N' || letter === 'S' ? 'lat' : 'lon') : null };
  };
  let one = read(a); let two = read(b); if (!one || !two) return null;
  if (one.axis === 'lon' || two.axis === 'lat') [one, two] = [two, one];
  if (one.axis === 'lon' || two.axis === 'lat') return null; // two of the same kind
  const lat = Math.round(one.value * 1e6) / 1e6; const lon = Math.round(two.value * 1e6) / 1e6;
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null;
}
export const showCoords = ({ lat, lon }) => `${Math.abs(lat).toFixed(4)}° ${lat < 0 ? 'S' : 'N'}, ${Math.abs(lon).toFixed(4)}° ${lon < 0 ? 'W' : 'E'}`;
