// Runner Sprites, over the Sprites 2 HTTP API (version 2026-12-01).
// Nothing secret is ever sent to a runner: no env, no tokens, no connector IDs.
import { randomBytes } from 'node:crypto';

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

export function spritesProvider({ api, token, healthWaitS = 45, fetchImpl = fetch }) {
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
      const runner = new SpritesRunner(name, call, healthWaitS);
      try {
        await call('POST', '/sprites', { name, config: { max_cpus: 2, max_ram_gb: 4 } }, left());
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

class SpritesRunner {
  constructor(name, call, healthWaitS) { Object.assign(this, { name, call, healthWaitS, n: 0 }); }

  async sh(script, timeoutMs) {
    const ms = Math.floor(Math.min(Math.max(timeoutMs, 1000), 600_000));
    try {
      const r = await this.call('POST', `/sprites/${this.name}/exec`,
        { argv: ['bash', '-lc', script], timeout_ms: ms, stream: false, max_output_bytes: 262_144 }, ms + 10_000);
      if (r?.type !== 'exec' || !Number.isInteger(r.exit_status)) throw new Error('Exec ended without an exit status');
      return { exitCode: r.exit_status, stdout: r.stdout || '', log: [r.stdout, r.stderr].filter(Boolean).join('\n').trimEnd() };
    } catch (e) {
      if (e.code === 'exec_timeout') return { exitCode: 124, reason: 'timeout', stdout: '', log: `[sonic] stopped after ${Math.round(ms / 1000)}s` };
      throw e;
    }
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

  async clone(repo, commit, ms) {
    const checkout = commit ? `git fetch -q --depth 1 origin ${commit} && git checkout -q ${commit} &&` : '';
    const r = await this.sh(`set -e
rm -rf ~/.sonic ~/repo ~/work; mkdir -p ~/.sonic ~/work
GIT_TERMINAL_PROMPT=0 git clone -q --depth 1 ${repo.url}.git ~/repo; cd ~/repo; ${checkout} true
[ "$(du -sk --exclude=.git . | cut -f1)" -le ${MAX_KB} ] || { echo "Repo is larger than 50 MB" >&2; exit 3; }
[ "$(git ls-files | wc -l)" -le ${MAX_FILES} ] || { echo "Repo has more than ${MAX_FILES} files" >&2; exit 3; }
[ -f package.json ] || [ -f requirements.txt ] || [ -f pyproject.toml ] || [ -f setup.py ] || { echo "Only Node and Python repos are supported" >&2; exit 3; }
f=$(git ls-files | grep -iE '^readme(\\.md)?$' | head -1); [ -n "$f" ] && [ ! -L "$f" ] || { echo "No README.md at the repo root" >&2; exit 3; }
[ "$(stat -c %s "$f")" -le 65536 ] || { echo "README is larger than 64 KB" >&2; exit 3; }
git rev-parse HEAD; printf '%s\\n' "$f"; base64 -w0 < "$f"`, Math.min(ms, 90_000));
    if (r.exitCode !== 0) throw new Error(`Could not prepare the repo: ${r.log.slice(-300)}`);
    const [sha, readmePath, data] = r.stdout.trim().split('\n').slice(-3);
    if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error('Could not read the commit');
    this.repo = repo;
    return { commit: sha, readmePath, readme: Buffer.from(data, 'base64').toString('utf8') };
  }

  /** Start in an empty folder if the README tells people to clone, otherwise in the repo. */
  async begin(readmeClones, ms) {
    await this.must(`cd ~/${readmeClones ? 'work' : 'repo'} && pwd > ~/.sonic/cwd && rm -f ~/.sonic/env`, ms);
  }
  async must(script, ms) { const r = await this.sh(script, ms); if (r.exitCode !== 0) throw new Error(`Runner setup failed: ${r.log.slice(-300)}`); }

  // Each step is its own exec, so carry the folder and exported variables across,
  // as if every step were typed into one terminal. Both files are inside the checkpoint.
  static ENTER = `[ -f ~/.sonic/env ] && . ~/.sonic/env; cd "$(cat ~/.sonic/cwd)" || exit 1\n`;

  async run(cmd, ms) {
    const local = /^git clone /.test(cmd) ? cmd.replace(/(git@github\.com:|ssh:\/\/git@github\.com\/)/, 'https://github.com/') : cmd;
    return this.sh(`${SpritesRunner.ENTER}eval "$(echo ${b64(local)} | base64 -d)" </dev/null
rc=$?; export -p > ~/.sonic/env; pwd > ~/.sonic/cwd; exit $rc`, ms);
  }

  async serve(cmd, url, ms) {
    const secs = Math.max(3, Math.min(this.healthWaitS, Math.floor(ms / 1000) - 5));
    const mark = `sonic-${randomBytes(8).toString('hex')}`;
    const probe = url ? `curl -fsS --noproxy '*' -o /dev/null --max-time 3 '${url.replace(/'/g, '')}' 2>/dev/null` : 'false';
    const r = await this.sh(`${SpritesRunner.ENTER}rm -f ~/.sonic/rc ~/.sonic/log
if ${probe}; then echo "The port already answers before the app starts"; echo "${mark} busy"; exit 0; fi
export SONIC_CMD="$(echo ${b64(cmd)} | base64 -d)"
setsid bash -c 'c=$SONIC_CMD; unset SONIC_CMD; (eval "$c"); echo $? > ~/.sonic/rc' > ~/.sonic/log 2>&1 < /dev/null &
pid=$!; out=health
for i in $(seq ${secs}); do
  if ${probe}; then out=ok; break; fi
  if [ -f ~/.sonic/rc ]; then out="exit $(cat ~/.sonic/rc)"; break; fi
  ${url ? '' : `[ $i -ge 8 ] && { out=alive; break; }`}
  sleep 1
done
[ "$out" = health ] && kill -TERM -$pid 2>/dev/null
tail -c 100000 ~/.sonic/log; echo; echo "${mark} $out"`, ms);
    if (r.reason === 'timeout') return r;
    const at = r.stdout.lastIndexOf(mark);
    if (at < 0) return { exitCode: r.exitCode || 1, log: r.log };
    const out = r.stdout.slice(at + mark.length).trim();
    const log = r.stdout.slice(0, at).trimEnd();
    if (out === 'ok') return { exitCode: 0, health: `${url} answered`, log };
    if (out === 'alive') return { exitCode: 0, health: 'README gives no URL; process stayed up for 8s', log };
    if (out.startsWith('exit ')) return { exitCode: Number(out.slice(5)), reason: 'exit', log: `${log}\n[sonic] process ended before the health check passed` };
    return { exitCode: null, reason: 'health', health: `No answer from ${url}`, log: `${log}\n[sonic] ${out === 'busy' ? 'port was already in use' : `no healthy answer from ${url} within ${secs}s`}` };
  }

  async inspect(ms) {
    const names = ['package.json', 'requirements.txt', 'pyproject.toml', '.env.example', '.env.sample', '.nvmrc', '.python-version'];
    const r = await this.sh(`cd ~/repo; git ls-files | head -200; echo ---; for f in ${names.join(' ')}; do [ -f $f ] && [ ! -L $f ] && echo "$f $(head -c 3000 $f | base64 -w0)"; done; true`, Math.min(ms, 20_000));
    const [list, rest = ''] = r.stdout.split('\n---\n');
    const contents = Object.fromEntries(rest.split('\n').filter(Boolean).map((l) => l.split(' ')).map(([f, d]) => [f, Buffer.from(d || '', 'base64').toString('utf8')]));
    return { files: list.split('\n').filter(Boolean), contents };
  }

  async checkpoint(ms) { const id = `step-${++this.n}`; await this.call('POST', `/sprites/${this.name}/checkpoint`, { id }, ms); return id; }
  async restore(id, ms) { await this.call('POST', `/sprites/${this.name}/restore`, { id }, ms); }
  async destroy() {
    try { await this.call('DELETE', `/sprites/${this.name}`, undefined, 30_000); } catch (e) { if (e.status !== 404) throw e; }
  }
}
