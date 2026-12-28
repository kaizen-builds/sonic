// Opens the PR through the Sprites GitHub connector. The token stays in the gateway.
import { hash } from './engine.js';

export function githubConnector({ gateway, owners, fetchImpl = fetch }) {
  async function gh(method, path, body) {
    const res = await fetchImpl(gateway.replace(/\/$/, '') + path, {
      method, headers: { 'content-type': 'application/json', accept: 'application/vnd.github+json' },
      body: body && JSON.stringify(body), signal: AbortSignal.timeout(30_000),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`GitHub ${method} ${path.split('?')[0]}: HTTP ${res.status} ${text.slice(0, 200)}`);
    return JSON.parse(text);
  }
  return async function openPr(run) {
    const { owner, name } = run.repo;
    if (!owners.includes(owner.toLowerCase())) throw new Error(`${owner} is not in GITHUB_OWNERS, so Sonic will not open a PR there`);
    const base = `/repos/${owner}/${name}`;
    const repo = await gh('GET', base);
    if (repo.private) throw new Error('Private repos are not supported');
    if (repo.owner?.login?.toLowerCase() !== owner.toLowerCase()) throw new Error('The repo has moved to another owner');
    if (!repo.permissions?.push) throw new Error('The connected GitHub account cannot push to this repo');
    const path = `${base}/contents/${encodeURIComponent(run.readme.path)}`;
    const file = await gh('GET', `${path}?ref=${encodeURIComponent(repo.default_branch)}`);
    if (Buffer.from(file.content, 'base64').toString('utf8') !== run.readme.text)
      throw new Error('The README changed on GitHub since this run. Run Sonic again.');
    const head = await gh('GET', `${base}/git/ref/heads/${repo.default_branch}`);
    const branch = `sonic/readme-${run.id}`;
    await gh('POST', `${base}/git/refs`, { ref: `refs/heads/${branch}`, sha: head.object.sha });
    await gh('PUT', path, { message: 'Fix README setup steps', content: Buffer.from(run.patched).toString('base64'), sha: file.sha, branch });
    const pr = await gh('POST', `${base}/pulls`, { title: 'Fix README setup steps', head: branch, base: repo.default_branch, body: prBody(run) });
    return { url: pr.html_url, number: pr.number, branch };
  };
}

export const mockGithub = () => async (run) => ({ url: null, number: null, branch: `sonic/readme-${run.id}`, mock: true });

/** Approval is for one exact README. Anything else is refused. */
export function checkApproval(run, body) {
  if (run.status !== 'done' || run.verdict !== 'fixed') throw new Error('Only a proven fix can become a PR');
  if (run.pr) throw new Error('This run already has a PR');
  if (body?.approve !== true || body.diffHash !== run.diffHash || hash(run.patched) !== run.diffHash)
    throw new Error('Approval does not match the diff that was shown');
}

const fence = (s) => { const f = '`'.repeat(Math.max(3, ...[...s.matchAll(/`+/g)].map((m) => m[0].length + 1))); return `${f}text\n${s}\n${f}`; };
export function prBody(run) {
  const secs = (ms) => `${(ms / 1000).toFixed(1)}s`;
  const proof = run.passes.find((p) => p.name === 'proof');
  return [
    `Following the README from a clean machine stopped at step ${run.before.failedStep}. With this change every step passes.`,
    `| | Before | After |\n|---|---|---|\n| Time to first run | never (stopped after ${secs(run.before.afterMs)}) | ${secs(run.after.firstRunMs)} |\n| Steps passing | ${run.before.failedStep - 1} | ${proof.results.length} of ${proof.results.length} |`,
    ...run.failures.map((f) => `**Line ${f.line}** ${f.reason === 'health' ? 'started, but the documented URL did not answer' : `failed with exit code ${f.exitCode}`}\n\n${fence(`$ ${f.cmd}\n${f.log.slice(-1500)}`)}`),
    `Tested at \`${run.commit.slice(0, 7)}\`, then rerun from scratch in a new Sprite. Opened by Sonic after its owner approved the diff.`,
  ].join('\n\n');
}
