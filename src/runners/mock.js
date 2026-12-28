// A simulator. It never starts a process: it reads the bundled demo repo into
// memory and imitates the handful of commands that repo needs. Any other repo is refused.
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const DEMO_DIR = fileURLToPath(new URL('../../demo-repo/', import.meta.url));
export const DEMO_REPO = 'snack-api';

export function mockProvider({ delayMs = 0, dir = DEMO_DIR } = {}) {
  let n = 0;
  return { create: async () => new MockRunner(`mock-runner-${++n}`, delayMs, dir) };
}

class MockRunner {
  constructor(name, delayMs, dir) { Object.assign(this, { name, delayMs, dir, files: {}, env: {}, saved: {}, server: null, n: 0 }); }
  wait(k = 1) { return new Promise((r) => setTimeout(r, this.delayMs * k)); }

  async checkIsolation() { return { ok: true, detail: 'Simulated runner: no process, network, keys or connectors' }; }
  async clone(repo) {
    await this.wait();
    if (repo.name !== DEMO_REPO) throw new Error(`Mock mode only runs the bundled demo. Use a URL ending in /${DEMO_REPO}`);
    for (const f of readdirSync(this.dir, { withFileTypes: true }))
      if (f.isFile()) this.files[f.name] = readFileSync(this.dir + f.name, 'utf8');
    return { commit: '0'.repeat(40), readmePath: 'README.md', readme: this.files['README.md'] };
  }
  async begin() {}
  async checkpoint() { await this.wait(0.5); const id = `v${++this.n}`; this.saved[id] = structuredClone({ files: this.files, env: this.env }); return id; }
  async restore(id) { await this.wait(0.5); Object.assign(this, structuredClone(this.saved[id]), { server: null }); }
  async inspect() {
    const files = Object.keys(this.files).filter((f) => f !== 'README.md');
    return { files, contents: { 'package.json': this.files['package.json'], '.env.example': this.files['.env.example'] } };
  }
  async destroy() { this.files = {}; }

  async run(cmd) {
    await this.wait(2);
    const [exitCode, log] = this.exec(cmd);
    return { exitCode, log };
  }
  async serve(cmd, url) {
    await this.wait(2);
    const [exitCode, log] = this.exec(cmd);
    if (exitCode) return { exitCode, log };
    if (String(this.server) !== new URL(url).port)
      return { exitCode: null, reason: 'health', health: `No answer from ${url}`, log: `${log}\n[sonic] no healthy answer from ${url}` };
    return { exitCode: 0, health: `${url} answered`, log };
  }

  exec(cmd) {
    const [bin, ...a] = cmd.split(/\s+/);
    if (cmd === 'npm install') return [0, 'up to date, audited 1 package in 214ms\n\nfound 0 vulnerabilities'];
    if (cmd === 'npm start') { const [c, l] = this.exec(JSON.parse(this.files['package.json']).scripts.start); return [c, `> snack-api@1.0.0 start\n> node server.js\n\n${l}`]; }
    if (bin === 'cp' && a.length === 2) {
      if (!(a[0] in this.files)) return [1, `cp: cannot stat '${a[0]}': No such file or directory`];
      this.files[a[1]] = this.files[a[0]];
      return [0, ''];
    }
    if (cmd === 'node server.js') {
      if (!this.files['.env']) return [1, "Error: ENOENT: no such file or directory, open '.env'"];
      this.server = /^PORT=(\d+)/m.exec(this.files['.env'])?.[1];
      return [0, `Snack API listening on port ${this.server}`];
    }
    return [127, `[mock] command not simulated: ${cmd}`];
  }
}
