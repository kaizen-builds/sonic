// All repo text goes in through textContent, never innerHTML.
const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const secs = (ms) => `${(ms / 1000).toFixed(1)}s`;
const api = async (path, body) => {
  const r = await fetch(path, body ? { method: 'POST', headers: { 'content-type': 'application/json', 'x-sonic': '1' }, body: JSON.stringify(body) } : {});
  const j = await r.json();
  if (!r.ok) throw new Error(j.error);
  return j;
};
let cfg, current, timer, lastKey;

const label = (r) => r.ok ? secs(r.ms) : r.reason === 'health' ? 'no answer' : r.reason === 'timeout' ? 'timed out' : `exit ${r.exitCode}`;
const showError = (msg) => { $('error').textContent = msg || ''; $('error').hidden = !msg; };

function headline(run) {
  const f = run.failures[0];
  if (run.status === 'running') return [run.phase, `${run.repo.owner}/${run.repo.name}`];
  if (run.status === 'error') return ['The run stopped', run.error];
  if (run.verdict === 'works') return ['Yes, it runs', `All ${run.steps.length} steps worked on a clean computer.`];
  const where = f && `Line ${f.line} breaks first: ${f.cmd}`;
  if (run.verdict === 'fixed') return [`It breaks at step ${f.n}. Here are steps that work.`, `${where}. Sonic corrected the instructions, then ran them all again on a new computer.`];
  return [`It breaks at step ${f.n}`, `${where}. Sonic could not find steps that work.`];
}

function render(run) {
  $('run').hidden = false;
  $('form').classList.add('compact');
  const [h, s] = headline(run);
  if ($('headline').textContent !== h) $('headline').textContent = h;
  $('sub').textContent = s;

  const facts = run.status === 'running'
    ? [['Elapsed', secs(run.elapsedMs)], ['Model calls', `${run.modelCalls} of ${run.maxModelCalls}`]]
    : run.before ? [
      ['Following the README', run.before.works ? `runs in ${secs(run.before.firstRunMs)}` : 'never runs', run.before.works ? 'good' : 'bad'],
      ...(run.verdict === 'fixed' ? [['With the fix', `runs in ${secs(run.after.firstRunMs)}`, 'good']] : []),
      ['Model calls', `${run.modelCalls} of ${run.maxModelCalls}`]] : [];
  $('facts').replaceChildren(...facts.map(([k, v, c]) => { const d = el('div'); d.append(el('dt', '', k), el('dd', c, v)); return d; }));

  // Rebuild the rest only when something changed, so open logs stay open.
  const key = `${run.id}|${run.timeline.length}|${run.status}|${!!run.pr}`;
  if (key === lastKey) return;
  lastKey = key;

  if (run.readme) {
    $('readme-h').textContent = run.mode === 'mock' ? `${run.readme.path} (bundled demo)` : `${run.readme.path} at ${run.commit.slice(0, 7)}`;
    const mark = new Map();
    // Before any fix, line numbers match the original README.
    const orig = run.passes[0].results.filter((r) => !r.fixed);
    const lines = run.readme.text.split('\n');
    let from = 0;
    for (const r of orig) {
      const at = lines.findIndex((l, i) => i >= from && l.trim().replace(/^\$ /, '') === r.cmd.split('\n')[0]);
      if (at >= 0) { mark.set(at, r); from = at + 1; }
    }
    const urlLine = run.failures.some((f) => f.reason === 'health') ? lines.findIndex((l) => l.includes(run.failures.find((f) => f.reason === 'health').healthUrl)) : -1;
    $('readme').replaceChildren(...lines.map((t, i) => {
      const r = mark.get(i), bad = i === urlLine;
      const li = el('li', r ? (r.ok ? 'pass' : 'fail') : bad ? 'fail' : '');
      li.append(el('span', 'n', i + 1), el('span', 't', t), el('span', 's', r ? label(r) : bad ? 'wrong address' : ''));
      return li;
    }));
  } else $('readme').replaceChildren(el('li', '', ''));

  const box = [];
  for (const p of run.passes) {
    box.push(el('p', 'pass-title', p.name === 'diagnose' ? `Following the README in ${p.runner}` : `Proof from clean in ${p.runner}`));
    for (const r of p.results) {
      const d = el('details', 'attempt'); d.open = !r.ok;
      const sum = el('summary');
      sum.append(el('span', '', `$ ${r.cmd}`), el('span', r.ok ? 'good' : 'bad', (r.fixed ? 'fixed, ' : '') + label(r)));
      d.append(sum);
      const f = r.fixed && run.failures.find((x) => x.checkpoint === r.checkpoint || (x.fix && r.cmd === (x.fix.commands?.at(-1) ?? x.cmd)));
      if (f?.fix?.why) d.append(el('p', 'why', f.fix.why)), d.open = true;
      if (r.health) d.append(el('p', 'why', r.health));
      d.append(el('pre', '', r.log || '(no output)'));
      box.push(d);
    }
  }
  if (run.skipped.length) box.push(el('p', 'pass-title', `Not run: ${run.skipped.map((s) => `${s.cmd} (${s.why})`).join('; ')}`));
  $('attempts').replaceChildren(...box);
  $('timeline').replaceChildren(...run.timeline.map((t) => { const li = el('li'); li.append(el('b', '', secs(t.t)), t.msg); return li; }));

  $('fix').hidden = run.verdict !== 'fixed';
  if (run.verdict === 'fixed') {
    $('diff').replaceChildren(...run.diff.split('\n').map((l) => el('span', /^(---|\+\+\+) [ab]\//.test(l) ? 'at' : l[0] === '+' ? 'add' : l[0] === '-' ? 'del' : l[0] === '@' ? 'at' : '', l || ' ')));
    const mine = run.mode === 'mock' || cfg.owners.includes(run.repo.owner.toLowerCase());
    const note = $('pr-note');
    $('approve').hidden = !!run.pr || !mine;
    if (run.pr?.mock) note.textContent = 'Approved. Mock mode, so no pull request was opened.';
    else if (run.pr) { const a = el('a', '', `Pull request #${run.pr.number}`); a.href = run.pr.url; note.replaceChildren(a, ' is open.'); }
    else note.textContent = mine ? `Opens a pull request on ${run.repo.owner}/${run.repo.name}. Nothing is merged.` : 'Sonic only opens pull requests on your own repos.';
  }
}

async function watch(id) {
  clearTimeout(timer);
  try {
    current = await api(`/api/runs/${id}`);
    render(current);
    const busy = current.status === 'running';
    $('go').disabled = busy;
    if (busy) timer = setTimeout(() => watch(id), 400);
  } catch (e) { showError(e.message); $('go').disabled = false; }
}

$('form').addEventListener('submit', async (e) => {
  e.preventDefault(); showError(); $('go').disabled = true;
  try { const { id } = await api('/api/runs', { repo: $('repo').value }); history.replaceState(null, '', `#${id}`); watch(id); }
  catch (err) { showError(err.message); $('go').disabled = false; }
});
$('approve').addEventListener('click', async () => {
  showError(); $('approve').disabled = true;
  try { await api(`/api/runs/${current.id}/pr`, { approve: true, diffHash: current.diffHash }); await watch(current.id); }
  catch (err) { showError(err.message); $('error').scrollIntoView({ block: 'center' }); }
  $('approve').disabled = false;
});

cfg = await api('/api/config');
$('mode').textContent = cfg.mode === 'mock' ? 'Mock mode: simulated runner, demo repo only' : 'Live on Fly.io Sprites';
if (cfg.mode === 'mock') $('repo').value = 'https://github.com/you/snack-api';
if (/^#[0-9a-f]{12}$/.test(location.hash)) watch(location.hash.slice(1));
