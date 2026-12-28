// Turns README text into steps. This is plain parsing: no model is involved in
// choosing steps, so the model can't hide a broken one by leaving it out.
const SHELL = new Set(['sh', 'bash', 'shell', 'zsh', 'console', 'terminal', 'shell-session', 'shellsession']);
const LOOKS_LIKE_COMMAND = /^(\$ )?(npm|npx|node|yarn|pnpm|corepack|python3?|pip3?|uv|poetry|flask|uvicorn|gunicorn|git|cd|cp|mkdir|export|source|make|curl)\b/;
const SKIP_SECTION = /\b(tests?|testing|deploy\w*|contribut\w*|docker|publish\w*|releas\w*|licen[cs]e|uninstall\w*|troubleshoot\w*|lint\w*|benchmarks?)\b/i;
const SERVE = /^(npm (run )?(start|dev|serve)\b|(yarn|pnpm) (run )?(start|dev|serve)\b|node \S*(server|app|index|main)\S*|(python3? -m )?(flask|uvicorn|gunicorn)\b|python3? \S*(server|app|main)\S*\.py|python3? \S*manage\.py runserver|python3? -m http\.server|uv run (flask|uvicorn)\b)/;
const LOCAL_URL = /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0):\d{2,5}(?:\/[^\s)`"'<>*\]]*)?/;
const MANAGER = /^(npm|yarn|pnpm|bun) (?:install|i|ci|add)\b|^(yarn|bun)$/;

export function findUrl(text) {
  const m = LOCAL_URL.exec(text);
  return m ? m[0].replace(/[.,;:!?]+$/, '') : null;
}

export function parseReadme(text, repo) {
  const lines = text.split('\n');
  const steps = [], skipped = [];
  let section = '', fence = null, manager = null;

  const add = (cmd, start, end, prefix) => {
    const s = { id: steps.length + skipped.length + 1, cmd, start, end, prefix, section, kind: 'run' };
    if (SKIP_SECTION.test(section)) return skipped.push({ ...s, why: `"${section}" is not part of the first run` });
    const mm = MANAGER.exec(cmd);
    if (mm) {
      const name = mm[1] || mm[2];
      if (manager && manager !== name) return skipped.push({ ...s, why: `alternative to ${manager}` });
      manager = name;
    }
    if (SERVE.test(cmd)) s.kind = 'serve';
    if (repo && isCloneOf(cmd, repo)) s.kind = 'clone';
    steps.push(s);
  };

  for (let i = 0; i < lines.length; i++) {
    const f = /^\s*(`{3,}|~{3,})\s*([\w-]*)/.exec(lines[i]);
    if (!fence) {
      const h = /^#{1,6}\s+(.*?)\s*#*$/.exec(lines[i]);
      if (h) section = h[1];
      if (f) fence = { mark: f[1], lang: f[2].toLowerCase(), from: i + 1 };
      continue;
    }
    if (!(f && f[1][0] === fence.mark[0] && f[1].length >= fence.mark.length && !f[2])) continue;
    const body = lines.slice(fence.from, i);
    const first = body.find((l) => l.trim());
    if (first && (SHELL.has(fence.lang) || (!fence.lang && LOOKS_LIKE_COMMAND.test(first.trim())))) {
      const prompted = body.some((l) => /^\s*\$ /.test(l));
      if (/<<-?\s*['"]?\w/.test(body.join('\n'))) add(body.join('\n').trim(), fence.from, i - 1, '');
      else for (let j = 0; j < body.length; j++) {
        const m = /^(\s*(?:\$ )?)(.*)$/.exec(body[j]);
        if (!m[2].trim() || m[2].startsWith('#') || (prompted && !m[1].includes('$'))) continue;
        const start = j;
        let cmd = m[2].trimEnd();
        while (cmd.endsWith('\\') && j + 1 < body.length) cmd += '\n' + body[++j];
        add(cmd, fence.from + start, fence.from + j, m[1]);
      }
    }
    fence = null;
  }
  return { steps, skipped, healthUrl: findUrl(text) };
}

function isCloneOf(cmd, { owner, name }) {
  const m = /^git clone (?:--?\S+ )*(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?(?:\s+\S+)?$/.exec(cmd);
  return !!m && m[1].toLowerCase() === owner.toLowerCase() && m[2].toLowerCase() === name.toLowerCase();
}

/** Applies a validated fix to README text. Only the failed step's lines or the local URL change. */
export function applyFix(text, step, fix) {
  if (fix.action === 'set_url') {
    const old = findUrl(text);
    const from = new URL(old), to = new URL(fix.url);
    let out = text.split(old).join(fix.url);
    if (from.origin !== to.origin) out = out.replace(new RegExp(`${from.origin.replace(/[.]/g, '\\.')}(?!\\d)`, 'g'), to.origin);
    return out;
  }
  const lines = text.split('\n');
  const added = fix.commands.map((c) => step.prefix + c);
  lines.splice(step.start, fix.action === 'replace' ? step.end - step.start + 1 : 0, ...added);
  return lines.join('\n');
}

export function diff(a, b, name = 'README.md') {
  const A = a.split('\n'), B = b.split('\n');
  const L = Array.from({ length: A.length + 1 }, () => new Uint16Array(B.length + 1));
  for (let i = A.length - 1; i >= 0; i--) for (let j = B.length - 1; j >= 0; j--)
    L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const rows = [];
  let i = 0, j = 0;
  while (i < A.length || j < B.length) {
    if (i < A.length && j < B.length && A[i] === B[j]) { rows.push([' ', A[i], i, j]); i++; j++; }
    else if (i < A.length && (j >= B.length || L[i + 1][j] >= L[i][j + 1])) { rows.push(['-', A[i], i, j]); i++; }
    else { rows.push(['+', B[j], i, j]); j++; }
  }
  const keep = rows.map((_, k) => rows.slice(Math.max(0, k - 2), k + 3).some((r) => r[0] !== ' '));
  const out = [`--- a/${name}`, `+++ b/${name}`];
  for (let k = 0; k < rows.length; k++) {
    if (!keep[k]) continue;
    let end = k;
    while (end < rows.length && keep[end]) end++;
    const hunk = rows.slice(k, end);
    out.push(`@@ -${hunk[0][2] + 1},${hunk.filter((r) => r[0] !== '+').length} +${hunk[0][3] + 1},${hunk.filter((r) => r[0] !== '-').length} @@`);
    out.push(...hunk.map((r) => r[0] + r[1]));
    k = end;
  }
  return out.length > 2 ? out.join('\n') : '';
}
