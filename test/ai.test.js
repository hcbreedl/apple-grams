import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DESK_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'desk-ai-'));
const { brief } = await import('../server/ai.js');
const { updateSettings } = await import('../server/config.js');
const { makeItem } = await import('../server/item.js');

const item = (outletName, url, title) => makeItem({ id: 't', name: 'T' }, { kind: 'article', title, url, outletName, time: '2026-12-30T10:00:00Z', timeKind: 'published' });
const items = [item('CNN', 'https://www.cnn.com/a', 'CIA assessed drones could not reach mainland'), item('The Hill', 'https://thehill.com/b', 'CIA assessed drones could not reach mainland, CNN reports'), item('CBS News', 'https://www.cbsnews.com/c', 'CIA found drones could not reach mainland'), item('Treasury', 'https://home.treasury.gov/d', 'Treasury designates entity')];
const reply = { bottom_line: { text: 'x', evidence: ['E1', 'E3'] }, established: [{ claim: 'two newsrooms', evidence: ['E1', 'E3'] }, { claim: 'one origin twice', evidence: ['E1', 'E2'] }, { claim: 'Treasury designated the entity', evidence: ['E4'] }, { claim: 'the entity moved weapons', evidence: ['E4'] }, { claim: 'made up', evidence: ['E99'] }], claimed: [], disputed: [], unknown: [], next_checks: [] };
function fake(over = {}) {
  const seen = {};
  return { seen, beta: { messages: { stream: (body) => { seen.body = body; return { finalMessage: async () => ({ model: body.model, stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: JSON.stringify(reply) }], ...over }) }; } } } };
}
const ask = (client) => brief({ question: 'q', items }, undefined, client);

test('claims resting on one origin or on no real evidence are moved out of "established"', async () => {
  const b = await ask(fake());
  assert.deepEqual(b.established.map((c) => c.claim), ['two newsrooms', 'Treasury designated the entity']);
  assert.deepEqual(b.claimed.map((c) => c.claim), ['one origin twice', 'the entity moved weapons', 'made up'], 'an official source settles its own acts, not what it says about others');
  assert.equal(b.claimed[2].unsupported, true);
});
test('refusals, cut-off replies and broken replies are errors, not briefs', async () => {
  await assert.rejects(ask(fake({ stop_reason: 'refusal' })), /declined/);
  await assert.rejects(ask(fake({ stop_reason: 'max_tokens' })), /incomplete/);
  await assert.rejects(ask(fake({ stop_reason: 'schema_enforcement_failed' })), /incomplete/);
  await assert.rejects(ask(fake({ content: [{ type: 'text', text: '{' }] })), /could not be read/);
});
test('safety fallback is requested only where the model supports it', async () => {
  const a = fake(); await ask(a); assert.equal(a.seen.body.fallbacks, 'default');
  updateSettings({ aiModel: 'claude-haiku-5-5' }); const b = fake(); await ask(b); assert.equal('fallbacks' in b.seen.body, false);
});
