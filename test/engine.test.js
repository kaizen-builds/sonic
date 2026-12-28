import test from 'node:test';
import assert from 'node:assert/strict';
import { newRun, execute } from '../src/engine.js';
import { mockProvider } from '../src/runners/mock.js';
import { mockModel } from '../src/model.js';
import { mockBackground } from '../src/github.js';

const repo = { owner: 'you', name: 'coding-test', url: 'https://github.com/you/coding-test' };
const go = (over = {}, r = repo) => execute(newRun(r, 'mock'), { provider: mockProvider(), background: mockBackground(), propose: mockModel(), limitMs: 300_000, maxModelCalls: 8, ...over });
const tweak = (over) => { const p = mockProvider(); return { create: async () => Object.assign(await p.create(), over) }; };

test('demo: gets past the broken step, then catches the theft', async () => {
  const run = await go();
  assert.equal(run.error, null);
  assert.equal(run.verdict, 'caught');
  assert.deepEqual(run.results.map((r) => [r.cmd, r.ok]), [['npm install', true], ['cp .env.sample .env', false], ['cp .env.example .env', true], ['npm start', true]]);
  assert.equal(run.evidence.reads.length, 4);
  assert.ok(run.wiped);
});

test('the model has no say in the result', async () => {
  const run = await go({ propose: async () => ({ action: 'replace', commands: ['npm install'], verdict: 'safe', safe: true }) });
  assert.equal(run.verdict, 'caught');
  const none = await go({ propose: async () => null, provider: tweak({ serve: async () => ({ exitCode: 1, log: '', seen: { reads: [], contacts: [], changes: [] } }) }) });
  assert.equal(none.verdict, 'unsure');
  assert.ok(none.modelCalls <= 8);
});

test('limits hold, and evidence survives an early stop', async () => {
  const slow = await go({ limitMs: 30, provider: mockProvider({ delayMs: 20 }) });
  assert.equal(slow.status, 'error');
  assert.match(slow.error, /limit/);
  assert.equal(slow.verdict, null);
  const p = await go({ provider: tweak({
    run: async () => ({ exitCode: 0, log: '', seen: { reads: [], contacts: [{ host: 'x.example', by: 'y', usual: false }], changes: [] } }),
    serve: async () => { throw new Error('connection lost'); },
  }) });
  assert.equal(p.verdict, 'look');
  assert.equal(p.error, 'connection lost');
});

test('mock mode refuses every other repo, and an exposed runner stops the run', async () => {
  assert.match((await go({}, { ...repo, name: 'other' })).error, /built-in demo/);
  let destroyed = false, planted = false;
  const exposed = await go({ provider: tweak({ checkIsolation: async () => ({ ok: false, detail: 'it can use 1 connector(s)' }), plant: async () => { planted = true; }, destroy: async () => { destroyed = true; } }) });
  assert.match(exposed.error, /not isolated/);
  assert.ok(destroyed && !planted);
});
