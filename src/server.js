import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, parseRepoUrl } from './config.js';
import { newRun, execute } from './engine.js';
import { openRouterModel, mockModel } from './model.js';
import { mockProvider } from './runners/mock.js';
import { spritesProvider } from './runners/sprites.js';
import { githubConnector, mockGithub, checkApproval } from './github.js';

const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));
const STATIC = { '/': ['index.html', 'text/html'], '/app.js': ['app.js', 'text/javascript'], '/style.css': ['style.css', 'text/css'] };

export function createApp(cfg) {
  const live = cfg.mode === 'live';
  const provider = live ? spritesProvider({ api: cfg.spritesApi, token: cfg.spritesToken }) : mockProvider({ delayMs: cfg.mockDelayMs });
  const propose = live ? openRouterModel(cfg) : mockModel();
  const openPr = live ? githubConnector({ gateway: cfg.githubGateway, owners: cfg.owners }) : mockGithub();
  const runs = new Map();
  let active = null;

  mkdirSync(cfg.dataDir, { recursive: true });
  for (const f of readdirSync(cfg.dataDir).filter((f) => /^[0-9a-f]{12}\.json$/.test(f))) {
    try { const r = JSON.parse(readFileSync(join(cfg.dataDir, f), 'utf8')); runs.set(r.id, r); } catch { /* skip a damaged file */ }
  }
  const save = (run) => { const p = join(cfg.dataDir, `${run.id}.json`); writeFileSync(p + '.tmp', JSON.stringify(run)); renameSync(p + '.tmp', p); };

  const api = {
    'GET /api/config': () => ({ mode: cfg.mode, owners: cfg.owners, model: live ? cfg.model : 'canned demo answers' }),
    'POST /api/runs': (_, body) => {
      const repo = parseRepoUrl(body.repo);
      if (active) throw Object.assign(new Error('A run is already in progress'), { status: 409 });
      const run = newRun(repo, cfg.mode);
      runs.set(run.id, run);
      active = run.id;
      if (live) execFile('sprite-env', ['keep-awake', '--for', '10m'], () => {}); // don't sleep mid-run if the tab closes
      execute(run, { provider, propose, limitMs: cfg.runLimitMs, maxModelCalls: cfg.maxModelCalls })
        .then(save).catch((e) => console.error(e)).finally(() => { active = null; });
      return { id: run.id };
    },
    'GET /api/runs/:id': (run) => ({ ...run, elapsedMs: run.status === 'running' ? Date.now() - run.startedAt : run.elapsedMs }),
    'POST /api/runs/:id/pr': async (run, body) => {
      checkApproval(run, body);
      if (run.prPending) throw Object.assign(new Error('The PR is already being opened'), { status: 409 });
      run.prPending = true;
      try { run.pr = await openPr(run); } finally { delete run.prPending; }
      save(run);
      return run.pr;
    },
  };

  return createServer(async (req, res) => {
    const send = (status, body, type = 'application/json') => {
      res.writeHead(status, {
        'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
        'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src data:; form-action 'none'; base-uri 'none'; frame-ancestors 'none'",
      });
      res.end(type === 'application/json' ? JSON.stringify(body) : body);
    };
    try {
      const path = new URL(req.url, 'http://x').pathname;
      if (req.method === 'GET' && STATIC[path]) return send(200, readFileSync(PUBLIC + STATIC[path][0]), STATIC[path][1]);
      const m = /^\/api\/runs\/([0-9a-f]{12})(\/pr)?$/.exec(path);
      const handler = api[`${req.method} ${m ? `/api/runs/:id${m[2] || ''}` : path}`];
      if (!handler) return send(404, { error: 'Not found' });
      const run = m && runs.get(m[1]);
      if (m && !run) return send(404, { error: 'Run not found' });
      let body = {};
      if (req.method === 'POST') {
        // A custom header forces a CORS preflight, so other sites can't trigger runs or approvals.
        if (req.headers['x-sonic'] !== '1') return send(403, { error: 'Missing x-sonic header' });
        let raw = '';
        for await (const c of req) if ((raw += c).length > 10_000) return send(413, { error: 'Too large' });
        body = JSON.parse(raw || '{}');
      }
      send(200, await handler(run, body));
    } catch (e) { send(e.status || 400, { error: e.message }); }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const cfg = loadConfig();
  createApp(cfg).listen(cfg.port, cfg.host, () => console.log(`Sonic (${cfg.mode}) on http://${cfg.host}:${cfg.port}`));
}
