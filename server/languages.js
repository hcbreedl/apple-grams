// Spanish search wording. Names stay as typed; known news words are translated.
import { fold } from './util.js';
export const SPANISH = new Set(['CU', 'MX', 'VE', 'CO', 'AR', 'CL', 'PE', 'EC', 'BO', 'PY', 'UY', 'GT', 'HN', 'SV', 'NI', 'CR', 'PA', 'DO', 'ES', 'PR', 'GQ']);
const PHRASES = [
  ['coast guard', 'Guardia Costera'], ['power grid', 'sistema eléctrico'], ['grid collapse', 'colapso sistema eléctrico'], ['power outage', 'apagón'], ['white house', 'Casa Blanca'], ['state department', 'Departamento de Estado'], ['foreign ministry', 'cancillería'], ['united states', 'Estados Unidos'], ['supreme court', 'Corte Suprema'], ['fact check', 'verificación'], ['air strike', 'ataque aéreo'], ['airstrike', 'ataque aéreo'], ['airstrikes', 'ataques aéreos'], ['fake video', 'video falso'], ['oil tanker', 'petrolero'], ['navy', 'Marina'], ['human rights', 'derechos humanos'], ['travel ban', 'prohibición de viajar'],
  ['blackout', 'apagón'], ['blackouts', 'apagones'], ['outage', 'apagón'], ['strike', 'ataque'], ['strikes', 'ataques'], ['attack', 'ataque'], ['explosion', 'explosión'], ['shipyard', 'astillero'], ['ship', 'buque'], ['tanker', 'petrolero'], ['fuel', 'combustible'], ['oil', 'petróleo'], ['diesel', 'diésel'], ['sanctions', 'sanciones'], ['embargo', 'embargo'], ['blockade', 'bloqueo'], ['protest', 'protesta'], ['protests', 'protestas'], ['arrests', 'detenciones'], ['prisoners', 'presos'], ['casualties', 'víctimas'], ['dead', 'muertos'], ['killed', 'muertos'], ['injured', 'heridos'], ['earthquake', 'terremoto'], ['hurricane', 'huracán'], ['flood', 'inundación'], ['fire', 'incendio'], ['embassy', 'embajada'], ['diplomats', 'diplomáticos'], ['migrants', 'migrantes'], ['rafters', 'balseros'], ['deportation', 'deportación'], ['flights', 'vuelos'], ['airport', 'aeropuerto'], ['airspace', 'espacio aéreo'], ['president', 'presidente'], ['court', 'tribunal'], ['judge', 'juez'], ['election', 'elecciones'], ['drones', 'drones'], ['drone', 'dron'], ['video', 'video'], ['fake', 'falso'], ['internet', 'internet'], ['war', 'guerra'], ['talks', 'conversaciones'], ['ceasefire', 'alto el fuego'], ['seized', 'incautado'], ['seizure', 'incautación'], ['havana', 'La Habana'], ['cuban', 'cubano'], ['us', 'EEUU'], ['u.s.', 'EEUU'],
].sort((a, b) => b[0].length - a[0].length);
const DROP = new Set(['the', 'of', 'in', 'on', 'at', 'a', 'an', 'and', 'after', 'before', 'by', 'for', 'to', 'with', 'is', 'was', 'were', 'are', 'has', 'have', 'did']);
export function toSpanish(text) {
  let s = ` ${text.replace(/[“”"]/g, '"')} `; let hits = 0; const slots = [];
  for (const [en, es] of PHRASES) { const re = new RegExp(`(?<![\\p{L}\\d])${en.replace(/\./g, '\\.')}(?![\\p{L}\\d])`, 'giu'); s = s.replace(re, (m) => { if (en === 'us' && m !== 'US') return m; hits += 1; slots.push(es); return `\u0001${slots.length - 1}\u0001`; }); }
  if (!hits) return null;
  const out = s.split(/\s+/).filter((w) => w && !DROP.has(w.toLowerCase())).join(' ').replace(/\u0001(\d+)\u0001/g, (_, i) => slots[Number(i)]);
  return fold(out) === fold(text) ? null : out;
}
/** Search wordings to try: always what the user typed first, then Spanish when the place or desk calls for it. */
export function variants(text, { countries = [] } = {}) {
  const out = [{ lang: null, text }];
  if (countries.some((c) => SPANISH.has(c))) { const es = toSpanish(text); if (es) out.push({ lang: 'es', text: es }); }
  return out;
}
