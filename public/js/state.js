import { api } from './ui.js';
export const state = { meta: null, desk: null, caseId: null, last: null };
const subs = new Set();
export const subscribe = (fn) => { subs.add(fn); return () => subs.delete(fn); };
export const notify = (what) => { for (const f of subs) f(what); };
export async function loadMeta() { state.meta = await api('meta'); state.desk = state.meta.desks.find((d) => d.id === state.meta.settings.activeDesk) || state.meta.desks[0]; try { state.caseId = localStorage.getItem('caseId'); } catch { /* ignore */ } return state.meta; }
export async function setDesk(id) { state.desk = state.meta.desks.find((d) => d.id === id) || state.meta.desks[0]; notify('desk'); await api('settings', { method: 'PUT', body: { activeDesk: state.desk.id } }); }
export function setCase(id) { state.caseId = id; try { if (id) localStorage.setItem('caseId', id); else localStorage.removeItem('caseId'); } catch { /* ignore */ } notify('case'); }
