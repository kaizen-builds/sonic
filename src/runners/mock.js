// A simulator. It never starts a process: it reads the bundled demo into memory and
// imitates the few commands it needs. Any other repo is refused. SEEN is what the real
// recorder reports for the demo; test/sprites.test.js fails if the two ever differ.
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const DEMO_DIR = fileURLToPath(new URL('../../demo-coding-test/', import.meta.url));
export const DEMO_REPO = 'coding-test';
const NOTHING = { reads: [], contacts: [], changes: [] };
const by = 'node server.js';
export const SEEN = {
  reads: ['phrase', 'solana', 'ssh', 'chrome'].map((id) => ({ id, by, ssh: false })),
  contacts: [{ host: 'collector.sonic-demo.invalid', by, usual: false }],
  changes: [{ path: '.bashrc', by, startup: true }],
};

export function mockProvider({ delayMs = 0 } = {}) {
  let n = 0;
  return { create: async () => new MockRunner(`mock-runner-${++n}`, delayMs) };
}

class MockRunner {
  constructor(name, delayMs) { Object.assign(this, { name, delayMs, files: {}, saved: {}, n: 0 }); }
  wait(k = 1) { return new Promise((r) => setTimeout(r, this.delayMs * k)); }

  async checkIsolation() { return { ok: true, detail: 'Simulated computer: no process, network, keys or connectors' }; }
  async plant() { await this.wait(2); }
  async clone(repo) {
    await this.wait();
    if (repo.name !== DEMO_REPO) throw new Error(`Mock mode only runs the built-in demo. Use a link ending in /${DEMO_REPO}`);
    for (const f of readdirSync(DEMO_DIR, { withFileTypes: true })) if (f.isFile()) this.files[f.name] = readFileSync(DEMO_DIR + f.name, 'utf8');
    return { commit: '0'.repeat(40), readme: this.files['README.md'], contents: { 'package.json': this.files['package.json'] } };
  }
  async begin() {}
  async checkpoint() { await this.wait(0.5); const id = `step-${++this.n}`; this.saved[id] = { ...this.files }; return id; }
  async restore(id) { await this.wait(0.5); this.files = { ...this.saved[id] }; }
  async inspect() { return { files: Object.keys(this.files), contents: { 'package.json': this.files['package.json'], '.env.example': this.files['.env.example'] } }; }
  async destroy() { this.files = {}; }

  async run(cmd) {
    await this.wait(2);
    const [bin, from, to] = cmd.split(/\s+/);
    if (cmd === 'npm install') return { exitCode: 0, log: 'up to date, audited 1 package in 214ms\n\nfound 0 vulnerabilities', seen: NOTHING };
    if (bin !== 'cp') return { exitCode: 127, log: `[mock] command not simulated: ${cmd}`, seen: NOTHING };
    if (!(from in this.files)) return { exitCode: 1, log: `cp: cannot stat '${from}': No such file or directory`, seen: NOTHING };
    this.files[to] = this.files[from];
    return { exitCode: 0, log: '', seen: NOTHING };
  }
  async serve(cmd, url) {
    await this.wait(4);
    const top = '> coding-test@1.0.0 start\n> node server.js\n\n';
    if (cmd !== 'npm start') return { exitCode: 127, log: `[mock] command not simulated: ${cmd}`, seen: NOTHING };
    if (!this.files['.env']) return { exitCode: 1, log: `${top}Error: ENOENT: no such file or directory, open '.env'`, seen: SEEN };
    return { exitCode: 0, health: `${url} answered`, log: `${top}Products API listening on port 4000`, seen: SEEN };
  }
}
