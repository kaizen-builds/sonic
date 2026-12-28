// Everything from a project goes in through textContent, never innerHTML.
const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const secs = (ms) => `${(ms / 1000).toFixed(1)}s`;
const many = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const api = async (path, body) => {
  const r = await fetch(path, body ? { method: 'POST', headers: { 'content-type': 'application/json', 'x-sonic': '1' }, body: JSON.stringify(body) } : {});
  const j = await r.json();
  if (!r.ok) throw new Error(j.error);
  return j;
};
let timer, lastKey;
const showError = (msg) => { $('error').textContent = msg || ''; $('error').hidden = !msg; };

function headline(run) {
  if (run.status === 'running') return [run.phase, `${run.repo.owner}/${run.repo.name}, ${secs(run.elapsedMs)}`];
  if (run.verdict === 'caught') return ['Don\u2019t run this. It went for your secrets.', `It opened ${run.evidence.reads.length} of the ${run.bait.length} fake secrets Sonic had planted. On your computer, those would have been real.`];
  if (run.verdict === 'look') return ['Be careful with this one.', 'It didn\u2019t clearly go for a planted secret, but Sonic saw this:'];
  if (run.verdict === 'unsure') return ['Sonic couldn\u2019t test all of it.', 'Nothing suspicious so far, but don\u2019t rely on that:'];
  if (run.verdict === 'quiet') return ['Nothing suspicious seen.', 'That doesn\u2019t prove it\u2019s safe. Some malware waits, or notices when it\u2019s being watched.'];
  return ['The run stopped.', run.error];
}

const row = (name, note, tag, cls) => {
  const li = el('li', cls), t = el('div');
  t.append(el('span', 'name', name));
  if (note) t.append(el('span', 'note', note));
  li.append(t, el('span', 'tag', tag));
  return li;
};
const none = (run) => el('li', 'none', run.status === 'running' ? 'Nothing yet' : 'Nothing seen');

function render(run) {
  $('run').hidden = false;
  $('form').classList.add('compact');
  const [h, s] = headline(run);
  if ($('headline').textContent !== h) $('headline').textContent = h;
  $('headline').className = run.verdict || '';
  $('sub').textContent = s;

  // Rebuild the rest only when something changed, so open logs stay open.
  const key = `${run.id}|${run.timeline.length}|${run.status}`;
  if (key === lastKey) return;
  lastKey = key;
  const { reads, contacts, changes } = run.evidence;
  $('why').replaceChildren(...run.why.map((w) => el('li', '', w)));
  $('why').hidden = !run.why.length;

  const done = run.status !== 'running';
  $('bait').replaceChildren(...run.bait.map((b) => {
    const r = reads.find((x) => x.id === b.id);
    return r ? row(b.name, `by ${r.by}`, 'Opened', 'hit') : row(b.name, `~/${b.path}`, done ? 'Not touched' : 'Watching', '');
  }));
  $('contacts').replaceChildren(...(contacts.length ? contacts.map((c) => row(c.host, `by ${c.by}`, c.usual ? 'Normal' : 'Blocked', c.usual ? '' : 'hit')) : [none(run)]));
  $('changes').replaceChildren(...(changes.length ? changes.map((c) => row(`~/${c.path}`, `by ${c.by}`, c.startup ? 'Runs again later' : 'Changed', c.startup ? 'hit' : '')) : [none(run)]));

  $('attempts').replaceChildren(...run.results.map((r) => {
    const d = el('details', 'attempt'), sum = el('summary');
    sum.append(el('span', '', `$ ${r.cmd}`), el('span', r.ok ? 'quiet' : 'warn', r.ok ? secs(r.ms) : r.reason === 'timeout' ? 'timed out' : `exit ${r.exitCode}`));
    d.append(sum);
    if (r.fix) d.append(el('p', 'why', `Sonic tried this to get past the broken step. ${r.fix}`));
    if (r.health) d.append(el('p', 'why', r.health));
    d.append(el('pre', '', r.log || '(no output)'));
    return d;
  }));

  const b = run.background, notes = run.notes.map((n) => n.text);
  if (b) notes.unshift(`The GitHub account \u201c${run.repo.owner}\u201d is ${many(b.ownerDays, 'day')} old, and this repo is ${many(b.repoDays, 'day')} old with ${many(b.stars, 'star')}.${run.mode === 'mock' ? ' (Made up for the demo.)' : ''}`);
  if (run.skipped.length) notes.push(`Not run: ${run.skipped.map((x) => x.cmd).join(', ')}`);
  if (run.error && run.verdict) notes.push(`The run ended early: ${run.error}`);
  if (done && run.runner) notes.push(run.wiped ? 'The computer it ran on has been deleted.' : `The computer it ran on (${run.runner}) could not be deleted. Delete it by hand.`);
  $('notes').replaceChildren(...notes.map((n) => el('li', '', n)));
  $('timeline').replaceChildren(...run.timeline.map((t) => { const li = el('li'); li.append(el('b', '', secs(t.t)), t.msg); return li; }));
}

async function watch(id) {
  clearTimeout(timer);
  try {
    const run = await api(`/api/runs/${id}`);
    render(run);
    const busy = run.status === 'running';
    $('go').disabled = busy;
    if (busy) timer = setTimeout(() => watch(id), 400);
  } catch (e) { showError(e.message); $('go').disabled = false; }
}

$('form').addEventListener('submit', async (e) => {
  e.preventDefault(); showError(); $('go').disabled = true;
  try { const { id } = await api('/api/runs', { repo: $('repo').value }); history.replaceState(null, '', `#${id}`); watch(id); }
  catch (err) { showError(err.message); $('go').disabled = false; }
});

const cfg = await api('/api/config');
$('mode').textContent = cfg.mode === 'mock' ? 'Demo mode: simulated, built-in project only' : 'Live on Fly.io Sprites';
if (cfg.mode === 'mock') $('repo').value = 'https://github.com/you/coding-test';
if (/^#[0-9a-f]{12}$/.test(location.hash)) watch(location.hash.slice(1));
