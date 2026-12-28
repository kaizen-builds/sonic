import { randomBytes } from 'node:crypto';
import { parseReadme, usualSteps, kindOf } from './readme.js';
import { validateFix } from './fixes.js';
import { BAIT } from './bait.js';
import { autoRun, judge, merge } from './watch.js';

const TRIES_PER_FAILURE = 2;
const LOG_LIMIT = 20_000;
const tail = (s, n) => (s.length > n ? '[earlier output cut]\n' + s.slice(-n) : s);

export function newRun(repo, mode) {
  return {
    id: randomBytes(6).toString('hex'), repo, mode, status: 'running', phase: 'Getting a clean computer',
    startedAt: Date.now(), elapsedMs: 0, limitMs: 0, modelCalls: 0, maxModelCalls: 0,
    commit: null, runner: null, wiped: false, background: null, steps: [], skipped: [], results: [],
    bait: BAIT.map(({ id, name, path }) => ({ id, name, path })),
    evidence: { reads: [], contacts: [], changes: [] }, notes: [], verdict: null, why: [], error: null, timeline: [],
  };
}

/** Runs the whole flow, mutating `run` so the page can show progress. */
export async function execute(run, { provider, background, propose, limitMs, maxModelCalls, onChange = () => {} }) {
  const deadline = Date.now() + limitMs;
  Object.assign(run, { limitMs, maxModelCalls });
  const left = () => {
    const ms = deadline - Date.now();
    if (ms <= 0) throw new Error(`Stopped at the ${limitMs / 60_000}-minute limit`);
    return ms;
  };
  const say = (msg) => { run.timeline.push({ t: Date.now() - run.startedAt, msg }); onChange(); };
  const caught = () => judge(run).verdict === 'caught';
  let runner = null;

  // Everything a command does is recorded, whether it works, fails or is a repair.
  const attempt = async (n, cmd, kind, url, extra = {}) => {
    const t = Date.now();
    const r = kind === 'serve' ? await runner.serve(cmd, url, left()) : await runner.run(cmd, left());
    const ok = r.exitCode === 0 && !r.reason;
    const result = { n, cmd, kind, ok, exitCode: r.exitCode, reason: ok ? null : r.reason || 'exit', health: r.health || null, cut: !!r.cut, ms: Date.now() - t, log: tail(r.log, LOG_LIMIT), ...extra };
    run.results.push(result);
    merge(run.evidence, r.seen, n);
    say(ok ? `Worked: ${cmd}` : `Did not work: ${cmd}`);
    return result;
  };

  try {
    say('Creating a new, empty computer');
    runner = await provider.create(left);
    run.runner = runner.name;
    const iso = await runner.checkIsolation(left());
    if (!iso.ok) throw new Error(`The runner is not isolated: ${iso.detail}`);
    say(iso.detail);
    run.phase = 'Planting fake secrets';
    await runner.plant(BAIT.map((b) => ({ path: b.path, data: b.make() })), left());
    say(`Planted ${BAIT.length} fake secrets and checked that the recorder sees one being opened`);

    run.phase = 'Downloading the project';
    const [repo, background_] = await Promise.all([
      runner.clone(run.repo, left()),
      background(run.repo).catch((e) => { say(`Could not look up the owner: ${e.message}`); return null; }),
    ]);
    run.commit = repo.commit;
    run.background = background_;
    run.notes = autoRun(repo.contents);
    const parsed = parseReadme(repo.readme, run.repo);
    const fromReadme = parsed.steps.length > 0;
    run.steps = fromReadme ? parsed.steps : usualSteps(repo.contents);
    run.skipped = parsed.skipped;
    if (!run.steps.length) throw new Error('Sonic could not find out how to run this project');
    say(fromReadme ? `Found ${run.steps.length} steps in the README` : 'No steps in the README, so trying the usual ones');
    await runner.begin(run.steps.some((s) => s.kind === 'clone'), left());

    for (const [i, step] of run.steps.entries()) {
      const n = i + 1;
      run.phase = `Running step ${n} of ${run.steps.length}`;
      const cp = await runner.checkpoint(left());
      say(`Checkpoint ${cp}, then: ${step.cmd}`);
      const first = await attempt(n, step.cmd, step.kind, parsed.healthUrl);
      if (caught()) break;
      if (first.ok) continue;

      // Hidden code often waits until the project starts, so get past broken steps.
      const tried = [];
      for (let k = 0; k < TRIES_PER_FAILURE && run.modelCalls < maxModelCalls; k++) {
        await runner.restore(cp, left());
        say(`Went back to checkpoint ${cp}`);
        run.phase = 'Getting past a broken step';
        const { files, contents } = await runner.inspect(left());
        run.modelCalls++; onChange();
        let raw;
        try {
          raw = await propose({
            failure: { cmd: step.cmd, reason: first.reason, exitCode: first.exitCode, log: tail(first.log, 4000) },
            readme: repo.readme.slice(0, 12_000), files, contents, alreadyTried: tried,
          }, { timeoutMs: left() });
        } catch (e) { left(); tried.push({ rejected: e.message }); say(e.message); continue; }

        const v = validateFix(raw, { cmd: step.cmd });
        const cmds = v.ok ? [...v.fix.commands, ...(v.fix.action === 'insert_before' ? [step.cmd] : [])] : [];
        const why = !v.ok ? v.why : step.kind === 'serve' && kindOf(cmds.at(-1)) !== 'serve' ? 'it no longer starts the project' : null;
        if (why) { tried.push({ rejected: why }); say(`Suggestion rejected: ${why}`); continue; }
        let last;
        for (const cmd of cmds) {
          last = await attempt(n, cmd, cmd === step.cmd ? step.kind : kindOf(cmd), parsed.healthUrl, { fix: v.fix.why });
          if (!last.ok || caught()) break;
        }
        tried.push({ ...v.fix, ok: last.ok, log: tail(last.log, 2000) });
        if (last.ok || caught()) { run.results.filter((r) => r.n === n && !r.ok).forEach((r) => { r.replaced = true; }); break; }
      }
      if (caught()) break;
    }
    Object.assign(run, judge(run), { status: 'done' });
    say({ caught: 'Caught it opening fake secrets', look: 'Saw something worth a closer look', unsure: 'Could not test all of it', quiet: 'Saw nothing suspicious' }[run.verdict]);
  } catch (e) {
    // Evidence already collected still counts if the run ends early.
    const early = judge(run);
    if (['caught', 'look'].includes(early.verdict)) Object.assign(run, early, { status: 'done' });
    else run.status = 'error';
    run.error = e.message;
    say(e.message);
  } finally {
    if (runner) {
      try { await runner.destroy(); run.wiped = true; say('Deleted the computer it ran on'); } catch (e) { say(`Could not delete ${run.runner}. Delete it by hand: ${e.message}`); }
    }
    run.phase = 'Finished';
    run.elapsedMs = Date.now() - run.startedAt;
    onChange();
  }
  return run;
}
