// Runs the real Sprites runner against a fake Sprites API. The fake runs the runner's
// actual shell scripts in a temp folder, on our own demo repo only, so this checks that
// the scripts work and that the mock behaves like the real demo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { newRun, execute } from '../src/engine.js';
import { mockModel } from '../src/model.js';
import { spritesProvider, EGRESS } from '../src/runners/sprites.js';

const demo = fileURLToPath(new URL('../demo-repo', import.meta.url));

function fakeSprites(root, { connections } = {}) {
  const requests = [];
  const boxes = new Map();
  const origin = join(root, 'origin');
  cpSync(demo, origin, { recursive: true });
  const git = (...a) => execFileSync('git', ['-C', origin, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...a]);
  git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'x'); git('config', 'uploadpack.allowAnySHA1InWant', 'true');

  const fetchImpl = async (url, { method, headers, body }) => {
    const path = new URL(url).pathname.replace('/v1', '');
    const data = body && JSON.parse(body);
    requests.push({ method, path, headers, body: data });
    const [, , name, op, sub] = path.split('/');
    const json = (o) => new Response(JSON.stringify(o));
    if (method === 'POST' && !name) { const home = join(root, data.name); mkdirSync(home); boxes.set(data.name, { home, cps: {} }); return new Response('{"type":"progress"}\n{"type":"sprite"}\n'); }
    const box = boxes.get(name);
    if (!box) return new Response('{}', { status: 404 });
    if (method === 'DELETE') { killServers(box); rmSync(box.home, { recursive: true, force: true }); boxes.delete(name); return new Response(null, { status: 204 }); }
    if (op === 'policy') { if (method === 'POST') box.rules = data.rules; return json({ rules: box.rules }); }
    if (op === 'checkpoint') { box.cps[data.id] = join(root, `${name}-${data.id}`); cpSync(box.home, box.cps[data.id], { recursive: true, verbatimSymlinks: true }); return json({ type: 'checkpoint' }); }
    if (op === 'restore') { killServers(box); rmSync(box.home, { recursive: true }); cpSync(box.cps[data.id], box.home, { recursive: true, verbatimSymlinks: true }); return json({ type: 'restore' }); }
    if (op === 'exec') {
      if (connections && data.argv[2].includes('gateway/list')) return json({ type: 'exec', exit_status: 0, stdout: JSON.stringify({ connections }), stderr: '' });
      const env = { PATH: process.env.PATH, HOME: box.home, GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: `url.file://${origin}.insteadOf`, GIT_CONFIG_VALUE_0: 'https://github.com/you/snack-api.git', npm_config_update_notifier: 'false', npm_config_audit: 'false' };
      return new Promise((resolve) => {
        const c = spawn('bash', data.argv.slice(1), { env, cwd: box.home });
        let stdout = '', stderr = '';
        c.stdout.on('data', (d) => (stdout += d)); c.stderr.on('data', (d) => (stderr += d));
        c.on('close', (exit_status) => resolve(json({ type: 'exec', exit_status, stdout, stderr, truncated: false })));
      });
    }
    throw new Error(`unexpected ${method} ${path}`);
  };
  // The demo server is the only thing that outlives an exec; find it by its working folder.
  function killServers(box) {
    try {
      for (const pid of execFileSync('pgrep', ['-f', 'node server.js']).toString().trim().split('\n')) {
        const cwd = execFileSync('readlink', [`/proc/${pid}/cwd`]).toString();
        if (!cwd.startsWith(box.home)) continue;
        // Kill the group, so the wrapper shell can't write into a folder being replaced.
        process.kill(-Number(execFileSync('ps', ['-o', 'pgid=', '-p', pid])), 'SIGKILL');
      }
    } catch { /* none running */ }
  }
  return { requests, boxes, provider: spritesProvider({ api: 'http://fake/v1', token: 'CONTROLLER_SECRET', healthWaitS: 6, fetchImpl }) };
}

const repo = { owner: 'you', name: 'snack-api', url: 'https://github.com/you/snack-api' };
const opts = { propose: mockModel(), limitMs: 300_000, maxModelCalls: 8 };

test('real runner scripts fix the demo end to end', { skip: process.platform !== 'linux' && 'needs Linux', timeout: 60_000 }, async () => {
  const root = mkdtempSync(join(tmpdir(), 'sonic-'));
  try {
    const f = fakeSprites(root);
    const run = await execute(newRun(repo, 'live'), { ...opts, provider: f.provider });
    assert.equal(run.error, null);
    assert.equal(run.verdict, 'fixed', JSON.stringify(run.failures, null, 1));
    assert.deepEqual(run.failures.map((x) => [x.n, x.reason, x.exitCode]), [[2, 'exit', 1], [3, 'health', null]]);
    assert.match(run.failures[0].log, /cannot stat '\.env\.sample'/);
    assert.match(run.commit, /^[0-9a-f]{40}$/);
    assert.equal(f.boxes.size, 0, 'runners deleted');
    const creates = f.requests.filter((r) => r.method === 'POST' && r.path === '/sprites');
    assert.equal(creates.length, 2);
    assert.deepEqual(f.requests.find((r) => r.path.endsWith('/policy/network')).body.rules, EGRESS);
    assert.ok(f.requests.every((r) => r.headers['sprites-api-version'] === '2026-12-01'));
    assert.ok(f.requests.every((r) => !JSON.stringify(r.body || '').includes('CONTROLLER_SECRET')), 'token never sent into a runner');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('a runner that can see a connector is refused and deleted before any clone', { skip: process.platform !== 'linux' && 'needs Linux' }, async () => {
  const root = mkdtempSync(join(tmpdir(), 'sonic-'));
  try {
    const f = fakeSprites(root, { connections: [{ provider: 'github' }] });
    const run = await execute(newRun(repo, 'live'), { ...opts, provider: f.provider });
    assert.match(run.error, /can use 1 connector/);
    assert.equal(f.requests.filter((r) => r.path.endsWith('/exec')).length, 1);
    assert.equal(f.boxes.size, 0);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
