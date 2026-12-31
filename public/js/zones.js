// Time zones with corrections for places whose rules changed after most browsers were built.
// Cuba cancelled its 1 Nov 2026 clock change and stays on UTC-4 through 7 Nov 2027
// (IANA tz database release 2026f). Older browser data shows Havana one hour early.
const FIXES = { 'America/Havana': [{ from: Date.parse('2026-11-01T05:00:00Z'), to: Date.parse('2027-11-07T05:00:00Z'), offsetMin: -240 }] };
export const ZONES = [['UTC', 'UTC'], ['America/Havana', 'Havana'], ['America/New_York', 'Washington, Miami'], ['America/Chicago', 'Chicago'], ['America/Los_Angeles', 'Los Angeles'], ['America/Mexico_City', 'Mexico City'], ['America/Caracas', 'Caracas'], ['America/Bogota', 'Bogotá'], ['America/Sao_Paulo', 'São Paulo'], ['Europe/London', 'London'], ['Europe/Madrid', 'Madrid, Paris, Berlin'], ['Europe/Kyiv', 'Kyiv'], ['Europe/Moscow', 'Moscow'], ['Asia/Jerusalem', 'Jerusalem'], ['Asia/Tehran', 'Tehran'], ['Asia/Dubai', 'Dubai'], ['Asia/Kolkata', 'Delhi'], ['Asia/Jakarta', 'Jakarta'], ['Asia/Shanghai', 'Beijing, Taipei'], ['Asia/Seoul', 'Seoul, Tokyo'], ['Australia/Sydney', 'Sydney']];
export const localZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Minutes east of UTC for a zone at an instant. */
export function offsetMin(ms, zone) {
  if (zone === 'UTC') return 0;
  const fix = (FIXES[zone] || []).find((f) => ms >= f.from && ms < f.to);
  if (fix) return fix.offsetMin;
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(new Date(ms)).map((x) => [x.type, Number(x.value)]));
  return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000) / 60000);
}
export function inZone(ms, zone) {
  const off = offsetMin(ms, zone); const d = new Date(ms + off * 60000); const two = (n) => String(n).padStart(2, '0');
  const sign = off < 0 ? '−' : '+'; const a = Math.abs(off);
  return { date: d.toISOString().slice(0, 10), time: `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`, weekday: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d.getUTCDay()], offset: off === 0 ? 'UTC' : `UTC${sign}${Math.floor(a / 60)}${a % 60 ? `:${two(a % 60)}` : ''}` };
}
/** Local wall time in a zone → instant. */
export function fromZone(date, time, zone) { const wall = Date.parse(`${date}T${time || '00:00'}:00Z`); let ms = wall - offsetMin(wall, zone) * 60000; ms = wall - offsetMin(ms, zone) * 60000; return ms; }
