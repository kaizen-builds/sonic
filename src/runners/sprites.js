// Runner Sprites, over the Sprites 2 HTTP API (version 2026-12-01).
// Nothing secret is ever sent to a runner: no env, no tokens, no connector IDs.
// The project's commands run as the ordinary user "alex". The recorder runs as root, so
// the project can't change or stop its own recording.
import { randomBytes } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { BAIT } from '../bait.js';
import { readTrace } from '../watch.js';

export const RUNNER_PREFIX = 'sonic-runner-';
export const EGRESS = [
  { include: 'package-registries' },
  { domain: 'github.com', action: 'allow' },
  { domain: 'codeload.github.com', action: 'allow' },
];
const MAX_KB = 50_000;
const MAX_FILES = 2000;
const b64 = (s) => Buffer.from(s).toString('base64');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Tests swap these for a temporary folder and the current user.
const LAB = { home: '/home/alex', dir: '/var/lib/lab', user: 'alex' };

export function spritesProvider({ api, token, startWaitS = 30, watchS = 8, lab = LAB, fetchImpl = fetch }) {
  // Changes stream NDJSON and answer 200 even on failure, so the last line decides.
  async function call(method, path, body, timeoutMs = 60_000) {
    for (let attempt = 0; ; attempt++) {
      const res = await fetchImpl(api + path, {
        method,
        headers: { authorization: `Bearer ${token}`, 'sprites-api-version': '2026-12-01', 'content-type': 'application/json' },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(Math.max(1, Math.ceil(timeoutMs))),
      });
      const text = await res.text();
      const retryAfter = Number(res.headers.get('retry-after')) || 2;
      if (res.status === 429 && attempt < 2 && retryAfter * 1000 < timeoutMs) { await sleep(retryAfter * 1000); continue; }
      if (!res.ok) throw Object.assign(new Error(`Sprites API ${method} ${path}: HTTP ${res.status} ${text.slice(0, 200)}`), { status: res.status });
      if (!text.trim()) return null;
      let last;
      try { last = JSON.parse(text); } catch { last = JSON.parse(text.trim().split('\n').at(-1)); }
      const err = last.type === 'error' ? last.error : null;
      if (err) throw Object.assign(new Error(`Sprites API: ${err.message || err.code}`), { code: err.code });
      return last;
    }
  }
  return {
    async create(left) {
      const name = RUNNER_PREFIX + randomBytes(5).toString('hex');
      const runner = new SpritesRunner(name, call, { startWaitS, watchS, lab });
      try {
        await call('POST', '/sprites', { name, config: { max_cpus: 2, max_ram_gb: 4 } }, left());
        await runner.install(left()); // needs the network, so it comes before the lock
        await call('POST', `/sprites/${name}/policy/network`, { rules: EGRESS }, left());
        const got = await call('GET', `/sprites/${name}/policy/network`, undefined, left());
        if (!got?.rules?.length) throw new Error('Network policy was not applied');
      } catch (e) {
        await runner.destroy().catch((d) => { e.message += ` (and ${name} may still exist: ${d.message})`; });
        throw e;
      }
      return runner;
    },
  };
}

const FILES = ['package.json', 'requirements.txt', 'pyproject.toml', '.env.example', '.env.sample', '.nvmrc', '.python-version', '.vscode/tasks.json'];
const SHOW = `for f in ${FILES.join(' ')}; do [ -f $f ] && [ ! -L $f ] && echo "$f $(head -c 6000 $f | base64 -w0)"; done; true`;
const readShown = (s) => Object.fromEntries(s.split('\n').filter(Boolean).map((l) => l.split(' ')).filter(([f]) => FILES.includes(f)).map(([f, d]) => [f, Buffer.from(d || '', 'base64').toString('utf8')]));
const re = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

class SpritesRunner {
  constructor(name, call, opts) { Object.assign(this, { name, call, n: 0 }, opts); }

  async sh(script, timeoutMs) {
    const ms = Math.floor(Math.min(Math.max(timeoutMs, 1000), 600_000));
    try {
      const r = await this.call('POST', `/sprites/${this.name}/exec`,
        { argv: ['bash', '-lc', script], user: 'root', timeout_ms: ms, stream: false, max_output_bytes: 262_144 }, ms + 10_000);
      if (r?.type !== 'exec' || !Number.isInteger(r.exit_status)) throw new Error('Exec ended without an exit status');
      return { exitCode: r.exit_status, stdout: r.stdout || '', log: [r.stdout, r.stderr].filter(Boolean).join('\n').trimEnd() };
    } catch (e) {
      if (e.code === 'exec_timeout') throw new Error(`The runner did not answer within ${Math.round(ms / 1000)}s`);
      throw e;
    }
  }
  /** The same, as the ordinary user. Not recorded, so never used for the project's own commands. */
  guest(script, ms) {
    const as = this.lab.user ? `runuser -u ${this.lab.user} -- ` : '';
    return this.sh(`cd ${this.lab.home} && ${as}env HOME=${this.lab.home} USER=alex bash -c "$(echo ${b64(script)} | base64 -d)"`, ms);
  }
  async must(p, what) { const r = await p; if (r.exitCode !== 0) throw new Error(`${what}: ${r.log.slice(-300)}`); return r; }

  async install(ms) {
    if (!this.lab.user) return;
    await this.must(this.sh(`set -e
command -v strace >/dev/null || { apt-get update -qq; DEBIAN_FRONTEND=noninteractive apt-get install -y -qq strace; } >/dev/null
id ${this.lab.user} >/dev/null 2>&1 || useradd -m -s /bin/bash ${this.lab.user}
# Plain DNS and no io_uring, so the recorder sees every lookup and every file.
sed -i 's/^hosts:.*/hosts: files dns/' /etc/nsswitch.conf
echo 'kernel.io_uring_disabled=2' > /etc/sysctl.d/90-lab.conf; sysctl -qw kernel.io_uring_disabled=2 2>/dev/null || true`, Math.min(ms, 90_000)), 'Could not set up the runner');
  }

  async checkIsolation(ms) {
    // The gateway knows which Sprite is calling. A runner must see zero usable connectors.
    const r = await this.sh(`curl -sS --noproxy '*' --max-time 10 http://sprite.internal/v1/gateway/list 2>/dev/null; echo; env | cut -d= -f1 | grep -iE 'token|secret|api_?key|password' | sed 's/^/SECRETLIKE /'; true`, Math.min(ms, 30_000));
    if (r.exitCode !== 0) return { ok: false, detail: 'isolation check did not finish' };
    const names = [...r.stdout.matchAll(/^SECRETLIKE (.*)$/gm)].map((m) => m[1]);
    if (names.length) return { ok: false, detail: `secret-like variables present: ${names.join(', ')}` };
    const body = r.stdout.trim();
    if (!body) return { ok: true, detail: 'Runner checked: gateway unreachable, no keys in its environment' };
    try {
      const list = JSON.parse(body).connections;
      if (Array.isArray(list) && list.length === 0) return { ok: true, detail: 'Runner checked: 0 connectors, no keys in its environment' };
      if (Array.isArray(list)) return { ok: false, detail: `it can use ${list.length} connector(s)` };
    } catch { /* fall through and fail closed */ }
    return { ok: false, detail: 'could not read the connector list' };
  }

  async plant(files, ms) {
    const { home, dir } = this.lab;
    const lines = files.map((f) => `mkdir -p "$(dirname "$HOME/${f.path}")"; echo ${b64(f.data)} | base64 -d > "$HOME/${f.path}"; chmod 600 "$HOME/${f.path}"`);
    await this.must(this.guest(`set -e; mkdir -p ~/.local/state/shell ~/projects/new\n${lines.join('\n')}\ntouch ~/.bashrc; pwd > ~/.local/state/shell/cwd`, ms), 'Could not plant the fake secrets');
    await this.must(this.sh(`mkdir -p ${dir} && chmod 700 ${dir}`, ms), 'Could not set up the recorder');
    // Fail closed: if the recorder can't see this, it can't see a thief either.
    const test = await this.run(`cat "${home}/${BAIT[0].path}" > /dev/null; getent hosts recorder-test.invalid; true`, ms);
    if (!test.seen.reads.some((r) => r.id === BAIT[0].id) || !test.seen.contacts.some((c) => c.host === 'recorder-test.invalid')) throw new Error('The recorder is not working, so nothing was run');
  }

  async clone(repo, ms) {
    const r = await this.must(this.guest(`set -e
rm -rf ~/projects/app
GIT_TERMINAL_PROMPT=0 git clone -q --depth 1 ${repo.url}.git ~/projects/app; cd ~/projects/app
[ "$(du -sk --exclude=.git . | cut -f1)" -le ${MAX_KB} ] || { echo "It is larger than 50 MB" >&2; exit 3; }
[ "$(git ls-files | wc -l)" -le ${MAX_FILES} ] || { echo "It has more than ${MAX_FILES} files" >&2; exit 3; }
[ -f package.json ] || [ -f requirements.txt ] || [ -f pyproject.toml ] || [ -f setup.py ] || { echo "Only Node and Python projects are supported" >&2; exit 3; }
git rev-parse HEAD
f=$(git ls-files | grep -iE '^readme(\\.md)?$' | head -1)
if [ -n "$f" ] && [ ! -L "$f" ]; then head -c 65536 "$f" | base64 -w0; fi; echo
${SHOW}`, Math.min(ms, 90_000)), 'Could not download the project');
    const [sha, readme, ...rest] = r.stdout.split('\n');
    if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error('Could not read the commit');
    return { commit: sha, readme: Buffer.from(readme, 'base64').toString('utf8'), contents: readShown(rest.join('\n')) };
  }

  /** Start in an empty folder if the README tells people to clone, otherwise in the project. */
  async begin(readmeClones, ms) { await this.must(this.guest(`cd ~/projects/${readmeClones ? 'new' : 'app'} && pwd > ~/.local/state/shell/cwd && rm -f ~/.local/state/shell/env`, ms), 'Could not start'); }

  run(cmd, ms) {
    const local = /^git clone /.test(cmd) ? cmd.replace(/(git@github\.com:|ssh:\/\/git@github\.com\/)/, 'https://github.com/') : cmd;
    return this.record(local, { ms });
  }
  serve(cmd, url, ms) { return this.record(cmd, { ms, serve: true, url }); }

  /** Runs one command under strace and returns what it did. */
  async record(cmd, { ms, serve = false, url = null }) {
    const { home, dir, user } = this.lab;
    const mark = `rec-${randomBytes(8).toString('hex')}`;
    const max = Math.max(5, Math.min(serve ? this.startWaitS + this.watchS : 150, Math.floor(ms / 1000) - 15));
    // Each step is its own process, so carry the folder and variables across, as if
    // every step were typed into one terminal.
    const step = `S=~/.local/state/shell/; [ -f $S/env ] && . $S/env; cd "$(cat $S/cwd)" || exit 1
eval "$(echo ${b64(cmd)} | base64 -d)" </dev/null
rc=$?; export -p > ~/.local/state/shell/env; pwd > ~/.local/state/shell/cwd; exit $rc`;
    const probe = url ? `curl -sS --noproxy '*' -o /dev/null --max-time 2 '${url.replace(/'/g, '')}' 2>/dev/null` : 'false';
    const always = `(execve|clone3?|v?fork|connect|rename(at2?)?|link(at)?|symlink(at)?)\\(|:53\\]>|exited with|killed by|${BAIT.map((b) => re(b.path)).join('|')}`;
    const r = await this.sh(`cd ${dir} && rm -rf trace log && mkdir trace || exit 1
strace -ff -ttt -q -yy -s 1024 --seccomp-bpf -e signal=none -e trace=open,openat,openat2,creat,rename,renameat,renameat2,link,linkat,symlink,symlinkat,execve,clone,clone3,fork,vfork,connect,sendto,sendmsg,sendmmsg,recvfrom,recvmsg,recvmmsg ${user ? `-u ${user} ` : ''}-o trace/t \
  env HOME=${home} USER=alex LOGNAME=alex bash -c "$(echo ${b64(step)} | base64 -d)" > log 2>&1 < /dev/null &
sp=$!; top=
# The command itself is the first process in the recording.
first() { awk 'FNR==1 && $1+0>0 {print $1, FILENAME; nextfile}' trace/t.* 2>/dev/null | sort -n | head -1 | sed 's/.*\\.//'; }
for i in $(seq 50); do top=$(first); [ -n "$top" ] && break; kill -0 $sp 2>/dev/null || break; sleep .1; done
state=timeout; answered=0; since=; SECONDS=0
while [ $SECONDS -lt ${max} ]; do
  # When the command itself ends, give anything it left behind a few seconds more.
  if ! kill -0 $sp 2>/dev/null; then state=ended; break; fi
  if [ ! -d /proc/$top ]; then state=ended; [ -n "$since" ] || since=$SECONDS; [ $((SECONDS - since)) -ge 3 ] && break
  elif [ ${serve ? 1 : 0} = 1 ]; then
    if [ $answered = 0 ] && ${probe}; then answered=1; since=$SECONDS; fi
    [ $answered = 1 ] && [ $((SECONDS - since)) -ge ${this.watchS} ] && { state=up; break; }
    ${url ? '' : `[ $SECONDS -ge ${this.watchS + 4} ] && { state=up; break; }`}
  fi
  sleep .5
done
for i in $(seq 10); do
  p=$(grep -lsP "^TracerPid:\\t$sp$" /proc/[0-9]*/status | cut -d/ -f3); [ -n "$p" ] || break; kill -KILL $p 2>/dev/null; sleep .2
done
for i in $(seq 20); do kill -0 $sp 2>/dev/null || break; sleep .1; done; kill -KILL $sp 2>/dev/null; wait $sp 2>/dev/null
[ -n "$top" ] || top=$(first)
rc=$(grep -ohE 'exited with [0-9]+' trace/t.$top 2>/dev/null | tail -1 | cut -d' ' -f3)
cd trace; export LC_ALL=C
{ grep -rHE '${always}' .; grep -rHE 'O_WRONLY|O_RDWR|creat\\(' . | grep -vE '<${re(home)}/(projects/|\\.npm/|\\.cache/|\\.local/state/shell/)[^>]*>$' | grep -F '<${home}/'; } | gzip -9 > ../seen.gz
cut=0; if [ $(stat -c %s ../seen.gz) -gt 130000 ]; then cut=1; grep -rHE '${BAIT.map((b) => re(b.path)).join('|')}|connect\\(.*AF_INET|:53\\]>' . | head -c 3000000 | gzip -9 | head -c 130000 > ../seen.gz; fi
echo "${mark} $state $answered \${rc:-none} $cut $(ls | wc -l) $(awk '$1=="search"||$1=="domain"{$1=""; print}' /etc/resolv.conf | tr '[:upper:]' '[:lower:]' | base64 -w0)- $(tail -c 40000 ../log | base64 -w0) $(base64 -w0 ../seen.gz)"`, max * 1000 + 14_000);
    const f = r.stdout.trimEnd().split('\n').at(-1).split(' ');
    if (f[0] !== mark || f.length < 8 || f[5] === '0') throw new Error(`The recorder stopped working: ${r.log.slice(-300)}`);
    const [, state, answered, rc, cut] = f;
    const log = Buffer.from(f.at(-2), 'base64').toString('utf8').trimEnd();
    const search = Buffer.from(f[6].slice(0, -1), 'base64').toString('utf8').split(/\s+/).map((x) => x.replace(/^\.|\.$/g, '')).filter(Boolean);
    let text = '', partial = cut === '1';
    try { text = gunzipSync(Buffer.from(f.at(-1), 'base64'), { maxOutputLength: 64_000_000, finishFlush: 2 }).toString('latin1'); } catch { partial = true; }
    const out = { log, cut: partial, seen: readTrace(text, home, cmd, search) };
    if (state === 'up' || (serve && state === 'timeout')) return { ...out, exitCode: 0, health: answered === '1' ? `${url} answered` : 'It kept running, but no page answered' };
    if (state === 'timeout') return { ...out, exitCode: 124, reason: 'timeout' };
    return { ...out, exitCode: rc === 'none' ? 1 : Number(rc) };
  }

  async inspect(ms) {
    const r = await this.guest(`cd ~/projects/app; git ls-files | head -200; echo ---; ${SHOW}`, Math.min(ms, 20_000));
    const [list, rest = ''] = r.stdout.split('\n---\n');
    return { files: list.split('\n').filter(Boolean), contents: readShown(rest) };
  }

  async checkpoint(ms) { const id = `step-${++this.n}`; await this.call('POST', `/sprites/${this.name}/checkpoint`, { id }, ms); return id; }
  async restore(id, ms) { await this.call('POST', `/sprites/${this.name}/restore`, { id }, ms); }
  async destroy() {
    try { await this.call('DELETE', `/sprites/${this.name}`, undefined, 30_000); } catch (e) { if (e.status !== 404) throw e; }
  }
}
