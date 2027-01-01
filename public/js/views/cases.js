import { extLink, h, icon, api, fill, spinner, toast, empty, utc, confirmBox } from '../ui.js';
import { state, setCase, notify } from '../state.js';
import { itemRow, chooseCase } from '../items.js';
import { briefView } from './brief.js';
import { go } from '../router.js';

const VERDICT = { open: ['neutral', 'Open'], confirmed: ['good', 'Confirmed'], likely: ['info', 'Likely'], disputed: ['warning', 'Disputed'], false: ['critical', 'False'], unresolved: ['neutral', 'Unresolved'] };
const REL = { A: 'A: completely reliable', B: 'B: usually reliable', C: 'C: fairly reliable', D: 'D: not usually reliable', E: 'E: unreliable', F: 'F: cannot judge' };
const CRED = { 1: '1: confirmed elsewhere', 2: '2: probably true', 3: '3: possibly true', 4: '4: doubtful', 5: '5: improbable', 6: '6: cannot judge' };
const chip = (v) => h('span.badge', { class: VERDICT[v][0] }, VERDICT[v][1]);

export function casesView(root, params) {
  const id = params.get('id'); if (id) return caseView(root, id);
  fill(root, h('div.page-head', h('div', h('h1', 'Cases'), h('p.muted', 'Evidence, notes and your own judgement, kept on this computer.')), h('button.btn.primary', { onclick: async () => { const n = await chooseCase(' '); if (n) go('cases', { id: n }); } }, icon('plus'), 'New case')), spinner());
  api('cases').then(({ cases }) => { root.lastElementChild.replaceWith(cases.length ? h('ul.case-list', cases.map((c) => h('li', h('button', { onclick: () => go('cases', { id: c.id }) }, h('strong', c.title), chip(c.verdict), h('span.muted', `${c.evidence} item${c.evidence === 1 ? '' : 's'}, updated ${utc(c.updatedAt)}`))))) : empty('No cases yet', 'Save any result while you investigate and it starts a case.')); }).catch((e) => toast(e.message, 'error'));
  return undefined;
}
function caseView(root, id) {
  fill(root, spinner()); let c; let timer = null; let dirty = false;
  const save = async (patch) => { try { await api(`cases/${id}`, { method: 'PUT', body: patch }); return true; } catch (e) { toast(e.message, 'error'); return false; } };
  const load = async () => { try { c = await api(`cases/${id}`); saved = { notes: c.notes, question: c.question }; const d = draft.get(); if (d && (d.notes !== c.notes || d.question !== c.question)) { c.notes = d.notes; c.question = d.question; saved = d.was || saved; dirty = true; } setCase(id); paint(); if (dirty) flush(); } catch (e) { fill(root, empty('Case not found', e.message, h('button.btn', { onclick: () => go('cases') }, 'All cases'))); } };
  // Typed text is kept in this browser until the server confirms it, so a crash, a full disk or a second window never costs it.
  const KEY = `draft-${id}`; const draft = { get: () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } }, set: (v) => { try { if (v) localStorage.setItem(KEY, JSON.stringify(v)); else localStorage.removeItem(KEY); } catch { /* storage is off or full */ } } };
  let saved = { notes: '', question: '' }; let retry = null; let stopped = false;
  const say = (t) => { const s = root.querySelector('#saved'); if (s) s.textContent = t; };
  const flush = async () => {
    clearTimeout(timer); clearTimeout(retry); if (!dirty || !c) return true;
    const now = { notes: c.notes, question: c.question }; const patch = {}; const was = {};
    for (const k of ['notes', 'question']) if (now[k] !== saved[k]) { patch[k] = now[k]; was[k] = saved[k]; }
    if (!Object.keys(patch).length) { dirty = false; draft.set(null); say('Saved'); return true; }
    dirty = false;
    try { await api(`cases/${id}`, { method: 'PUT', body: { ...patch, was } }); Object.assign(saved, patch); if (!dirty) { draft.set(null); say('Saved'); } return true; } catch (e) {
      dirty = true;
      if (e.kind === 'conflict') return void choose(e.current, patch);
      say(e.kind === 'down' ? 'Not saved yet. Your text is kept in this browser and will be saved when Situation Desk is running again.' : `${e.message} Your text is kept in this browser.`);
      if (!stopped) retry = setTimeout(flush, 5000); return false;
    }
  };
  // Two windows changed the same text: show both and let the reader decide. Nothing is overwritten first.
  function choose(theirs, mine) {
    const k = 'notes' in mine && mine.notes !== theirs.notes ? 'notes' : 'question';
    const set = (v) => { c[k] = v; saved[k] = theirs[k]; const box = root.querySelector(`#${k}`); if (box) box.value = v; dirty = true; note.remove(); flush(); };
    const note = h('div.conflict', { role: 'alert' }, h('strong', `These ${k === 'notes' ? 'notes' : 'words'} were also changed in another window.`), h('blockquote', theirs[k] || '(empty)'), h('div.row', h('button.btn', { onclick: () => set(`${mine[k]}\n\n--- From the other window ---\n${theirs[k]}`) }, 'Keep both'), h('button.btn', { onclick: () => set(mine[k]) }, 'Keep what is typed here'), h('button.btn', { onclick: () => set(theirs[k]) }, 'Use the other window’s text')));
    root.querySelector('.conflict[role=alert]')?.remove(); say('Not saved: choose which text to keep.'); root.querySelector('#saved')?.after(note);
  }
  const typed = () => { dirty = true; c.notes = root.querySelector('#notes').value; c.question = root.querySelector('#question').value; draft.set({ notes: c.notes, question: c.question, was: saved }); say('Saving…'); clearTimeout(timer); timer = setTimeout(flush, 600); };
  function paint() {
    const ev = [...c.evidence].sort((a, b) => (a.item.time || '9').localeCompare(b.item.time || '9')); const run = { query: { text: c.question || c.title }, items: new Map(ev.map((e) => [e.item.id, e.item])) };
    const sel = (e, key, map, label) => h('select', { 'aria-label': label, onchange: async (x) => { try { await api(`cases/${id}/evidence/${e.id}`, { method: 'PUT', body: { [key]: x.target.value || null } }); e[key] = x.target.value || null; } catch (err) { toast(err.message, 'error'); } } }, h('option', { value: '' }, label), Object.entries(map).map(([k, v]) => h('option', { value: k, selected: e[key] === k }, v)));
    fill(root, h('div.page-head', h('div', h('button.link', { onclick: () => go('cases') }, 'All cases'), h('h1', c.title)), h('div.row', h('label.inline', 'My assessment', h('select', { onchange: async (e) => { if (await save({ verdict: e.target.value })) { await flush(); load(); } } }, Object.entries(VERDICT).map(([k, [, n]]) => h('option', { value: k, selected: c.verdict === k }, n)))), h('a.btn', { href: `/api/cases/${id}/export.md`, download: '' }, 'Export report'), h('a.btn', { href: `/api/cases/${id}/export.json`, download: '' }, 'Export data'), h('button.btn', { onclick: async () => { if (await confirmBox('Delete this case?', `“${c.title}” and its ${c.evidence.length} saved items will be removed from this computer. This cannot be undone.`, 'Delete case')) { try { dirty = false; draft.set(null); await api(`cases/${id}`, { method: 'DELETE' }); if (state.caseId === id) setCase(null); go('cases'); } catch (e) { toast(e.message, 'error'); } } } }, icon('trash'), 'Delete'))),
      h('div.cols', h('div.main-col', h('section.card', h('label.stack', { for: 'question' }, 'Question this case must answer'), h('textarea', { id: 'question', rows: 2, value: c.question, oninput: typed, placeholder: 'One question, precise enough to be proved wrong' }), h('label.stack', { for: 'notes' }, 'Notes'), h('textarea', { id: 'notes', rows: 8, maxLength: 100000, value: c.notes, oninput: typed, placeholder: 'What you know, what you assume, what would change your mind' }), h('small#saved', { id: 'saved', role: 'status' }, 'Saved')),
        h('section.block', h('h2', `Evidence in time order (${ev.length})`), ev.length ? ev.map((e) => h('div.evidence', itemRow(e.item, { save: false }), h('div.row', e.item.url && extLink(`https://web.archive.org/save/${e.item.support?.publisherUrl || e.item.url}`, 'Save an archive copy', 'small'), sel(e, 'reliability', REL, 'Rate the source'), sel(e, 'credibility', CRED, 'Rate the information'), h('input', { type: 'text', value: e.note, placeholder: 'Your note', 'aria-label': 'Note on this evidence', onchange: async (x) => { try { await api(`cases/${id}/evidence/${e.id}`, { method: 'PUT', body: { note: x.target.value } }); e.note = x.target.value; toast('Note saved'); } catch (err) { toast(err.message, 'error'); } } }), h('button.icon-btn', { 'aria-label': 'Remove from case', title: 'Remove from case', onclick: async () => { if (!await confirmBox('Remove this evidence?', e.item.title, 'Remove')) return; try { await flush(); await api(`cases/${id}/evidence/${e.id}`, { method: 'DELETE' }); load(); } catch (err) { toast(err.message, 'error'); } } }, icon('trash'))))) : empty('No evidence saved yet', 'Use the bookmark button on any result.'))),
        h('aside.side', h('section.card', h('h2', 'AI brief'), briefView(run, () => ev.map((e) => e.item))), h('section.card', h('h2', 'Log'), h('ul.log', [...c.log].reverse().slice(0, 40).map((l) => h('li', h('time', utc(l.at)), l.what)))))));
  }
  load(); return () => { stopped = true; flush().then(() => notify('evidence')); };
}
