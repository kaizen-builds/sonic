import test from 'node:test';
import assert from 'node:assert/strict';
import { newRun, execute } from '../src/engine.js';
import { mockProvider } from '../src/runners/mock.js';
import { mockModel } from '../src/model.js';

const repo = { owner: 'you', name: 'snack-api', url: 'https://github.com/you/snack-api' };
const go = (over = {}, r = repo) => execute(newRun(r, 'mock'), { provider: mockProvider(), propose: mockModel(), limitMs: 300_000, maxModelCalls: 8, ...over });

test('demo: finds both mistakes, then proves the fix in a new runner', async () => {
  const run = await go();
  assert.equal(run.error, null);
  assert.equal(run.verdict, 'fixed');
  assert.deepEqual(run.failures.map((f) => [f.n, f.reason]), [[2, 'exit'], [3, 'health']]);
  assert.equal(run.modelCalls, 2);
  assert.notEqual(run.passes[0].runner, run.passes[1].runner);
  assert.ok(run.passes[1].results.length === 3 && run.passes[1].results.every((r) => r.ok));
  assert.match(run.diff, /-cp \.env\.sample \.env\n\+cp \.env\.example \.env/);
  assert.match(run.diff, /\+Then open http:\/\/localhost:4000\/snacks/);
});

test('a model that claims success changes nothing', async () => {
  let calls = 0;
  const run = await go({ propose: async () => { calls++; return { action: 'replace', commands: ['npm install'], passed: true, verdict: 'fixed' }; } });
  assert.equal(run.verdict, 'broken');
  assert.equal(run.patched, null);
  assert.ok(calls <= 8);
});

test('a fix cannot dodge the health check by not starting the app', async () => {
  const real = mockModel();
  const run = await go({ propose: async (e) => (e.failure.reason === 'health' ? { action: 'replace', commands: ['npm install --no-audit'] } : real(e)) });
  assert.equal(run.verdict, 'broken');
  assert.match(run.failures[1].tried[0].rejected, /health check would be skipped/);
});

test('model call and time limits hold', async () => {
  let calls = 0;
  const bad = await go({ maxModelCalls: 2, propose: async () => { calls++; return null; } });
  assert.equal(calls, 2);
  assert.equal(bad.verdict, 'broken');
  const slow = await go({ limitMs: 30, provider: mockProvider({ delayMs: 20 }) });
  assert.equal(slow.status, 'error');
  assert.match(slow.error, /limit/);
});

test('mock mode refuses every other repo, and an exposed runner stops the run', async () => {
  assert.match((await go({}, { ...repo, name: 'other' })).error, /bundled demo/);
  const p = mockProvider();
  let destroyed = false;
  const exposed = await go({ provider: { create: async () => Object.assign(await p.create(), { checkIsolation: async () => ({ ok: false, detail: 'it can use 1 connector(s)' }), destroy: async () => { destroyed = true; } }) } });
  assert.match(exposed.error, /not isolated/);
  assert.ok(destroyed);
});
