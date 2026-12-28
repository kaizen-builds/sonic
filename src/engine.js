import { createHash, randomBytes } from 'node:crypto';
import { parseReadme, applyFix, diff } from './readme.js';
import { validateFix } from './fixes.js';
import { ModelBudget } from './model.js';

const TRIES_PER_FAILURE = 3;
const LOG_LIMIT = 20_000;
const tail = (s, n) => (s.length > n ? '[earlier output cut]\n' + s.slice(-n) : s);
export const hash = (s) => createHash('sha256').update(s).digest('hex');

export function newRun(repo, mode) {
  return {
    id: randomBytes(6).toString('hex'), repo, mode, status: 'running', phase: 'Creating a clean runner',
    startedAt: Date.now(), elapsedMs: 0, limitMs: 0, modelCalls: 0, maxModelCalls: 0,
    commit: null, readme: null, patched: null, steps: [], skipped: [], healthUrl: null,
    isolation: null, passes: [], failures: [], verdict: null, before: null, after: null,
    diff: '', diffHash: null, pr: null, error: null, timeline: [],
  };
}

/** Runs the whole flow, mutating `run` so the UI can show progress. */
export async function execute(run, { provider, propose, limitMs, maxModelCalls, onChange = () => {} }) {
  const deadline = Date.now() + limitMs;
  const budget = new ModelBudget(maxModelCalls);
  Object.assign(run, { limitMs, maxModelCalls });
  const left = () => {
    const ms = deadline - Date.now();
    if (ms <= 0) throw new Error(`Stopped at the ${limitMs / 60_000}-minute limit`);
    return ms;
  };
  const say = (msg) => { run.timeline.push({ t: Date.now() - run.startedAt, msg }); onChange(); };
  let runner = null;

  const open = async (name) => {
    run.phase = 'Creating a clean runner';
    say(`Creating a clean runner for the ${name} pass`);
    runner = await provider.create(left);
    const pass = { name, runner: runner.name, startedAt: Date.now(), results: [], ok: false, firstRunMs: null };
    run.passes.push(pass);
    run.isolation = await runner.checkIsolation(left());
    if (!run.isolation.ok) throw new Error(`Runner is not isolated: ${run.isolation.detail}`);
    say(run.isolation.detail);
    pass.clock = Date.now();
    const repo = await runner.clone(run.repo, run.commit, left());
    return { pass, repo };
  };
  const close = async () => { const r = runner; runner = null; if (r) await r.destroy(); };

  // Pass or fail comes from here and nowhere else.
  const attempt = async (cmd, kind, healthUrl) => {
    const t = Date.now();
    const r = kind === 'serve' ? await runner.serve(cmd, healthUrl, left()) : await runner.run(cmd, left());
    left();
    const ok = r.exitCode === 0 && !r.reason;
    return { ok, exitCode: r.exitCode, reason: ok ? null : r.reason || 'exit', health: r.health || null, ms: Date.now() - t, log: tail(r.log, LOG_LIMIT) };
  };

  try {
    // ---- Pass 1: follow the README, repair as we go ----
    const { pass, repo } = await open('diagnose');
    run.commit = repo.commit;
    run.readme = { path: repo.readmePath, text: repo.readme };
    let text = repo.readme;
    let parsed = parseReadme(text, run.repo);
    run.steps = parsed.steps; run.skipped = parsed.skipped; run.healthUrl = parsed.healthUrl;
    if (!parsed.steps.length) throw new Error('No setup commands found in the README');
    say(`Found ${parsed.steps.length} steps in ${repo.readmePath} at ${repo.commit.slice(0, 7)}`);
    await runner.begin(parsed.steps.some((s) => s.kind === 'clone'), left());

    for (let i = 0; i < parsed.steps.length; i++) {
      let step = parsed.steps[i];
      run.phase = `Step ${i + 1} of ${parsed.steps.length}`;
      const cp = await runner.checkpoint(left());
      say(`Checkpoint ${cp}, then: ${step.cmd}`);
      const first = await attempt(step.cmd, step.kind, parsed.healthUrl);
      pass.results.push({ cmd: step.cmd, line: step.start + 1, kind: step.kind, checkpoint: cp, ...first });
      onChange();
      if (first.ok) continue;

      const failure = { n: i + 1, cmd: step.cmd, line: step.start + 1, section: step.section, healthUrl: step.kind === 'serve' ? parsed.healthUrl : null, afterMs: Date.now() - pass.clock, ...first, fix: null, tried: [] };
      run.failures.push(failure);
      say(first.reason === 'health' ? `Health check failed at ${parsed.healthUrl}` : `Failed with exit code ${first.exitCode}`);

      for (let k = 0; k < TRIES_PER_FAILURE && !failure.fix; k++) {
        if (budget.used >= budget.max) break;
        await runner.restore(cp, left());
        say(`Restored checkpoint ${cp}`);
        run.phase = 'Looking for a fix';
        const { files, contents } = await runner.inspect(left());
        budget.take(); run.modelCalls = budget.used; onChange();
        let raw;
        try {
          raw = await propose({
            failure: { cmd: step.cmd, reason: first.reason, exitCode: first.exitCode, healthUrl: failure.healthUrl, log: tail(first.log, 4000) },
            readme: text.slice(0, 12_000), files, contents, alreadyTried: failure.tried,
          }, { timeoutMs: left() });
        } catch (e) { left(); failure.tried.push({ rejected: e.message }); say(e.message); continue; }

        const v = validateFix(raw, { ...first, cmd: step.cmd, healthUrl: failure.healthUrl });
        if (!v.ok) { failure.tried.push({ rejected: v.why }); say(`Suggestion rejected: ${v.why}`); continue; }

        // Patch the README, then run what the patched README now says.
        const nextText = applyFix(text, step, v.fix);
        const next = parseReadme(nextText, run.repo);
        const grew = next.steps.length - parsed.steps.length;
        const cmds = next.steps.slice(i, i + 1 + grew);
        // Exit 0 is only worth something if the fix still does the step's job.
        const known = new Set(parsed.steps.map((s) => s.cmd));
        const dodge = grew < 0 || !cmds.length ? 'the edit removed a step'
          : cmds.at(-1).kind !== step.kind ? 'the edit no longer starts the app, so the health check would be skipped'
          : v.fix.commands?.every((c) => known.has(c)) ? 'it only repeats commands the README already has' : null;
        if (dodge) { failure.tried.push({ rejected: dodge }); say(`Suggestion rejected: ${dodge}`); continue; }
        run.phase = 'Testing a fix';
        say(`Testing fix: ${v.fix.url || v.fix.commands.join(' && ')}`);
        const results = [];
        for (const s of cmds) {
          const r = await attempt(s.cmd, s.kind, next.healthUrl);
          results.push({ cmd: s.cmd, line: s.start + 1, kind: s.kind, checkpoint: cp, fixed: true, ...r });
          if (!r.ok) break;
        }
        const last = results.at(-1);
        failure.tried.push({ ...v.fix, ok: last.ok, exitCode: last.exitCode, log: tail(last.log, 2000) });
        if (!last.ok) { say('That fix did not work'); continue; }
        failure.fix = v.fix;
        pass.results.push(...results);
        text = nextText; parsed = next; i += grew;
        run.steps = next.steps; run.skipped = next.skipped; run.healthUrl = next.healthUrl;
        say(`Fix works: ${v.fix.why || 'step passes'}`);
      }
      if (!failure.fix) break;
    }

    pass.ok = pass.results.length > 0 && run.failures.every((f) => f.fix);
    pass.ms = Date.now() - pass.clock;
    const f = run.failures[0];
    run.before = f ? { works: false, failedStep: f.n, cmd: f.cmd, afterMs: f.afterMs } : { works: true, firstRunMs: pass.ms };
    await close();

    if (!f) { pass.firstRunMs = pass.ms; run.verdict = 'works'; run.after = run.before; }
    else if (!pass.ok) run.verdict = 'broken';
    else {
      // ---- Pass 2: new runner, patched README, no model, no repairs ----
      const proof = await open('proof');
      if (proof.repo.readme !== run.readme.text) throw new Error('The README changed between passes');
      const final = parseReadme(text, run.repo);
      await runner.begin(final.steps.some((s) => s.kind === 'clone'), left());
      let ok = true;
      for (const [i, s] of final.steps.entries()) {
        run.phase = `Proof: step ${i + 1} of ${final.steps.length}`;
        const cp = await runner.checkpoint(left());
        say(`Proof, checkpoint ${cp}: ${s.cmd}`);
        const r = await attempt(s.cmd, s.kind, final.healthUrl);
        proof.pass.results.push({ cmd: s.cmd, line: s.start + 1, kind: s.kind, checkpoint: cp, ...r });
        onChange();
        if (!r.ok) { ok = false; await runner.restore(cp, left()); break; }
      }
      proof.pass.ok = ok;
      proof.pass.ms = Date.now() - proof.pass.clock;
      await close();
      if (ok) {
        proof.pass.firstRunMs = proof.pass.ms;
        run.after = { works: true, firstRunMs: proof.pass.ms };
        run.patched = text;
        run.diff = diff(run.readme.text, text, run.readme.path);
        run.diffHash = hash(text);
        run.verdict = 'fixed';
      } else run.verdict = 'broken';
    }
    run.status = 'done';
    say({ works: 'README works as written', fixed: 'Proven from clean: every step passes', broken: 'No proven fix' }[run.verdict]);
  } catch (e) {
    run.status = 'error';
    run.error = e.message;
    say(e.message);
  } finally {
    try { await close(); } catch (e) { say(`Could not delete the runner Sprite. Delete it by hand: ${e.message}`); }
    run.phase = 'Finished';
    run.elapsedMs = Date.now() - run.startedAt;
    onChange();
  }
  return run;
}
