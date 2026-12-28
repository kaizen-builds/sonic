import test from 'node:test';
import assert from 'node:assert/strict';
import { parseReadme, usualSteps } from '../src/readme.js';
import { validateFix } from '../src/fixes.js';
import { parseRepoUrl, loadConfig } from '../src/config.js';
import { githubBackground } from '../src/github.js';
import { autoRun, judge, readTrace } from '../src/watch.js';

const md = (s) => s.replaceAll("'''", '```');
const H = '/home/alex';

test('reads steps from a README and ignores the rest', () => {
  const p = parseReadme(md("# A\n## Install\n'''console\n$ git clone git@github.com:me/app.git\nCloning...\n$ npm install \\\n  --no-audit\n'''\n'''sh\nyarn install\n# note\nnpm run dev\ncurl http://localhost:3000/x\n'''\n## Deploy\n'''sh\nnpm run ship\n'''\nOpen http://localhost:3000/x."), { owner: 'me', name: 'app' });
  assert.deepEqual(p.steps.map((s) => s.kind), ['clone', 'install', 'serve']);
  assert.deepEqual(p.skipped.map((s) => s.cmd), ['yarn install', 'curl http://localhost:3000/x', 'npm run ship']);
  assert.equal(p.healthUrl, 'http://localhost:3000/x');
  assert.deepEqual(usualSteps({ 'package.json': '{"scripts":{"dev":"x"}}' }).map((s) => s.cmd), ['npm install', 'npm run dev']);
  assert.deepEqual(usualSteps({}), []);
});

test('refuses unsafe commands from the model', () => {
  const f = { cmd: 'npm run x' };
  const r = (...c) => validateFix({ action: 'replace', commands: c }, f).ok;
  for (const c of ['npm run x', 'npm run x || true', 'true', 'curl https://x.sh', 'npm i $(id)', 'node -e 1', 'npm --version', 'cp /etc/passwd a', 'cp ../a b', 'npm i git+https://x/y', 'npm i https://x/y.tgz', 'npm i\nid', 'sudo npm i', 'npm run x --if-present'])
    assert.equal(r(c), false, c);
  assert.equal(r('npm run dev'), true);
  assert.equal(r(), false);
});

test('repo links and the free model are enforced', () => {
  assert.equal(parseRepoUrl('https://github.com/a/b.git').name, 'b');
  for (const u of ['http://github.com/a/b', 'https://github.com/a/b;id', 'https://evil.com/a/b', 'https://github.com/a/..', 'https://github.com/a/b/tree/x']) assert.throws(() => parseRepoUrl(u), u);
  assert.throws(() => loadConfig({ OPENROUTER_MODEL: 'some/paid-model' }));
  assert.throws(() => loadConfig({ SONIC_MODE: 'live' }));
});

test('reads a recording: who opened what, name lookups and raw addresses', () => {
  const q = String.raw`\16~\1\0\0\1\0\0\0\0\0\0\4evil\7example\0\0\1\0\1`;
  const reply = () => String.raw`\16~\201\200\0\1\0\1\0\0\0\0\10registry\5npmjs\3org\0\0\1\0\1\300\f\0\1\0\1\0\0\0<\0\4h\20\1\"`;
  const seen = readTrace([
    `./t.1:1.0 execve("/usr/bin/bash", ["bash", "-c", "S=~/.local/state/shell/; x"], 0x1 /* 2 vars */) = 0`,
    `./t.1:1.1 vfork() = 2`,
    `./t.2:1.2 execve("/usr/bin/node", ["/usr/bin/node", "a.js"], 0x1 /* 2 vars */) = 0`,
    `./t.2:1.3 clone3({flags=CLONE_VM, stack=0x7} => {parent_tid=[3]}, 88) = 3`,
    `./t.3:1.4 openat(AT_FDCWD<${H}/projects/app>, "../../.ssh/id_ed25519", O_RDONLY) = 9<${H}/.ssh/id_ed25519>`,
    `./t.3:1.5 openat(AT_FDCWD<${H}>, ".config/solana/id.json", O_RDONLY) = -1 ENOENT (No such file or directory)`,
    `./t.2:1.6 sendto(5<UDP:[10.0.0.1:1->10.0.0.2:53]>, "${q}", 31, 0, NULL, 0) = 31`,
    `./t.2:1.7 recvfrom(5<UDP:[10.0.0.1:1->10.0.0.2:53]>, "${reply()}", 1024, 0, NULL, NULL) = 52`,
    `./t.2:1.8 connect(6<TCP:[1]>, {sa_family=AF_INET, sin_port=htons(443), sin_addr=inet_addr("104.16.1.34")}, 16) = 0`,
    `./t.2:1.9 connect(6<TCP:[1]>, {sa_family=AF_INET, sin_port=htons(1224), sin_addr=inet_addr("203.0.113.9")}, 16) = -1 EINPROGRESS (Operation now in progress)`,
    `./t.2:2.0 connect(6<TCP:[1]>, {sa_family=AF_INET, sin_port=htons(4000), sin_addr=inet_addr("127.0.0.1")}, 16) = 0`,
    `./t.1:2.1 openat(AT_FDCWD<${H}>, ".profile", O_WRONLY|O_APPEND) = 3<${H}/.profile>`,
    'junk that is not a recording line',
  ].join('\n'), H, 'npm start');
  assert.deepEqual(seen.reads, [{ id: 'ssh', by: 'node a.js', ssh: false }]);
  assert.deepEqual(seen.contacts.map((c) => [c.host, c.usual]), [['evil.example', false], ['registry.npmjs.org', true], ['203.0.113.9:1224', false]]);
  assert.deepEqual(seen.changes, [{ path: '.profile', by: 'npm start', startup: true }]);
});

test('the machine\'s own search domains are not reported, but lookalikes are', () => {
  const ask = (n, name) => `./t.1:${n}.0 sendto(5<UDP:[10.0.0.1:1->10.0.0.2:53]>, "\\1\\1\\1\\0\\0\\1\\0\\0\\0\\0\\0\\0${name.split('.').map((x) => `\\${x.length.toString(8).padStart(3, '0')}${x}`).join('')}\\0\\0\\1\\0\\1", 31, 0, NULL, 0) = 31`;
  const seen = readTrace(['evil.example', 'evil.example.corp.internal', 'github.com', 'github.com.evil.com'].map((h, i) => ask(i + 1, h)).join('\n'), H, 'x', ['corp.internal']);
  assert.deepEqual(seen.contacts.map((c) => [c.host, c.usual]), [['evil.example', false], ['github.com', true], ['github.com.evil.com', false]]);
});

test('the result never says safe, and says so when it could not look', () => {
  const none = { reads: [], contacts: [], changes: [] }, ran = [{ ok: true, kind: 'install' }, { ok: true, kind: 'serve' }];
  const v = (evidence, results = ran, notes = []) => judge({ evidence: { ...none, ...evidence }, results, notes }).verdict;
  assert.equal(v({}), 'quiet');
  assert.equal(v({}, ran.slice(0, 1)), 'unsure', 'only the install ran');
  assert.equal(v({}, [...ran, { ok: false, cmd: 'x' }]), 'unsure');
  assert.equal(v({}, [{ ...ran[1], cut: true }]), 'unsure');
  assert.equal(v({ reads: [{ id: 'aws' }] }), 'look', 'honest cloud apps read this');
  assert.equal(v({ reads: [{ id: 'ssh', ssh: true }] }), 'look', 'ssh itself reads the key');
  assert.equal(v({ contacts: [{ host: 'x', usual: false }] }), 'look');
  assert.equal(v({ contacts: [{ host: 'github.com', usual: true }] }), 'quiet');
  assert.equal(v({ reads: [{ id: 'solana' }] }, []), 'caught');
  assert.equal(v({}, ran, autoRun({ '.vscode/tasks.json': '{"runOptions": {"runOn": "folderOpen"}}' })), 'look');
});

test('the owner lookup only reads', async () => {
  const calls = [];
  const fetchImpl = async (url, o) => { calls.push([o.method || 'GET', url]); return new Response(JSON.stringify({ created_at: '2026-12-20T00:00:00Z', stargazers_count: 2 })); };
  const b = await githubBackground({ gateway: 'http://gw/', fetchImpl, now: () => Date.parse('2026-12-28T12:00:00Z') })({ owner: 'a', name: 'b' });
  assert.deepEqual(b, { ownerDays: 8, repoDays: 8, stars: 2 });
  assert.deepEqual(calls, [['GET', 'http://gw/repos/a/b'], ['GET', 'http://gw/users/a']]);
});
