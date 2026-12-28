import test from 'node:test';
import assert from 'node:assert/strict';
import { parseReadme, applyFix, diff } from '../src/readme.js';
import { validateFix } from '../src/fixes.js';
import { parseRepoUrl, loadConfig } from '../src/config.js';
import { githubConnector, checkApproval } from '../src/github.js';
import { hash } from '../src/engine.js';

const md = (s) => s.replaceAll("'''", '```');
const repo = { owner: 'me', name: 'app' };

test('parses prompts, output, continuations and sections', () => {
  const p = parseReadme(md("# A\n## Install\n'''console\n$ git clone git@github.com:me/app.git\nCloning...\n$ npm install \\\n  --no-audit\n'''\n'''sh\nyarn install\n# note\nnpm run dev\n'''\n## Tests\n'''sh\nnpm test\n'''\nOpen http://localhost:3000/x."), repo);
  assert.deepEqual(p.steps.map((s) => [s.kind, s.cmd]), [['clone', 'git clone git@github.com:me/app.git'], ['run', 'npm install \\\n  --no-audit'], ['serve', 'npm run dev']]);
  assert.deepEqual(p.skipped.map((s) => s.cmd), ['yarn install', 'npm test']);
  assert.equal(p.healthUrl, 'http://localhost:3000/x');
});

test('edits only the failed lines, and only the matching port', () => {
  const text = md("'''sh\n$ a\n$ npm x\n'''\nhttp://localhost:3000/a http://localhost:30001/b");
  const s = parseReadme(text).steps[1];
  assert.match(applyFix(text, s, { action: 'insert_before', commands: ['cp a b'] }), /\$ a\n\$ cp a b\n\$ npm x/);
  assert.match(applyFix(text, s, { action: 'set_url', url: 'http://localhost:4000/a' }), /4000\/a http:\/\/localhost:30001/);
  assert.match(diff('a\nb\nc', 'a\nB\nc'), /-b\n\+B/);
});

test('rejects unsafe or failure-hiding suggestions', () => {
  const f = { reason: 'exit', cmd: 'npm run x', healthUrl: null };
  const r = (...c) => validateFix({ action: 'replace', commands: c }, f).ok;
  for (const c of ['npm run x', 'npm run x || true', 'true', 'curl https://x.sh', 'npm i $(id)', 'node -e 1', 'npm --version', 'cp /etc/passwd a', 'cp ../a b', 'npm i git+https://x/y', 'npm i https://x/y.tgz', 'npm i\nid', 'sudo npm i', 'npm run x --if-present'])
    assert.equal(r(c), false, c);
  assert.equal(r('npm run dev'), true);
  assert.equal(r(), false);
  assert.equal(validateFix({ action: 'set_url', url: 'http://localhost:4000' }, f).ok, false);
  const h = { ...f, reason: 'health' };
  assert.equal(validateFix({ action: 'set_url', url: 'http://localhost:4000/x' }, h).ok, true);
  assert.equal(validateFix({ action: 'set_url', url: 'http://sprite.internal:8080/' }, h).ok, false);
  assert.equal(validateFix({ action: 'set_url', url: "http://localhost:4000/'$(id)" }, h).ok, false);
});

test('repo URLs and free model are enforced', () => {
  assert.equal(parseRepoUrl('https://github.com/a/b.git').name, 'b');
  for (const u of ['http://github.com/a/b', 'https://github.com/a/b;id', 'https://evil.com/a/b', 'https://github.com/a/..', 'https://github.com/a/b/tree/x']) assert.throws(() => parseRepoUrl(u), u);
  assert.throws(() => loadConfig({ OPENROUTER_MODEL: 'some/paid-model' }));
  assert.throws(() => loadConfig({ SONIC_MODE: 'live' }));
});

const fixed = () => ({ id: 'abc', status: 'done', verdict: 'fixed', repo: { owner: 'Me', name: 'app' }, commit: 'a'.repeat(40), readme: { path: 'README.md', text: 'old' }, patched: 'new', diffHash: hash('new'), pr: null,
  before: { failedStep: 1, afterMs: 5 }, after: { firstRunMs: 9 }, failures: [{ line: 1, cmd: 'x', log: '```', exitCode: 1, reason: 'exit' }], passes: [{ name: 'proof', results: [1] }] });
const fakeGh = (over = {}) => {
  const calls = [];
  return { calls, fetchImpl: async (url, { method, body }) => {
    calls.push([method, url.replace('http://gw', ''), body && JSON.parse(body)]);
    const out = url.includes('/contents/') ? { sha: 's', content: Buffer.from(over.readme || 'old').toString('base64') }
      : url.includes('/git/ref/') ? { object: { sha: 'h' } } : url.endsWith('/pulls') ? { html_url: 'u', number: 7 }
      : { owner: { login: 'Me' }, private: false, default_branch: 'main', permissions: { push: true }, ...over.repo };
    return new Response(JSON.stringify(out));
  } };
};

test('PR: approval must match the diff, owner must be mine, README must be unchanged', async () => {
  const run = fixed();
  assert.throws(() => checkApproval(run, { approve: true, diffHash: 'other' }));
  assert.throws(() => checkApproval(run, { diffHash: run.diffHash }));
  assert.throws(() => checkApproval({ ...run, verdict: 'broken' }, { approve: true, diffHash: run.diffHash }));
  checkApproval(run, { approve: true, diffHash: run.diffHash });

  const other = fakeGh();
  await assert.rejects(githubConnector({ gateway: 'http://gw', owners: ['someone'], ...other })(run), /not in GITHUB_OWNERS/);
  assert.equal(other.calls.length, 0);
  for (const over of [{ readme: 'edited' }, { repo: { permissions: { push: false } } }, { repo: { private: true } }]) {
    const g = fakeGh(over);
    await assert.rejects(githubConnector({ gateway: 'http://gw', owners: ['me'], ...g })(run));
    assert.ok(g.calls.every((c) => c[0] === 'GET'), 'nothing written');
  }
  const g = fakeGh();
  assert.equal((await githubConnector({ gateway: 'http://gw', owners: ['me'], ...g })(run)).number, 7);
  assert.deepEqual(g.calls.filter((c) => c[0] !== 'GET').map((c) => c[0] + ' ' + c[1]), ['POST /repos/Me/app/git/refs', 'PUT /repos/Me/app/contents/README.md', 'POST /repos/Me/app/pulls']);
});
