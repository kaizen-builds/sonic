// Turns README text into steps. This is plain parsing: no model is involved in
// choosing steps, so the model can't leave one out.
const SHELL = new Set(['sh', 'bash', 'shell', 'zsh', 'console', 'terminal', 'shell-session', 'shellsession']);
const LOOKS_LIKE_COMMAND = /^(\$ )?(npm|npx|node|yarn|pnpm|corepack|python3?|pip3?|uv|poetry|flask|uvicorn|gunicorn|git|cd|cp|mkdir|export|source|make|curl)\b/;
const SKIP_SECTION = /\b(tests?|testing|deploy\w*|contribut\w*|docker|publish\w*|releas\w*|licen[cs]e|uninstall\w*|troubleshoot\w*|lint\w*|benchmarks?)\b/i;
const SERVE = /^(npm (run )?(start|dev|serve)\b|(yarn|pnpm) (run )?(start|dev|serve)\b|node \S*(server|app|index|main)\S*|(python3? -m )?(flask|uvicorn|gunicorn)\b|python3? \S*(server|app|main)\S*\.py|python3? \S*manage\.py runserver|python3? -m http\.server|uv run (flask|uvicorn)\b)/;
const LOCAL_URL = /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0):\d{2,5}(?:\/[^\s)`"'<>*\]]*)?/;
const INSTALL = /^((npm|yarn|pnpm|bun) (install|i|ci|add)\b|(yarn|bun)$|(python3? -m )?pip3? install\b|uv (sync|pip install)\b|poetry install\b)/;
const MANAGER = /^(npm|yarn|pnpm|bun) (?:install|i|ci|add)\b|^(yarn|bun)$/;

export const kindOf = (cmd) => SERVE.test(cmd) ? 'serve' : INSTALL.test(cmd) ? 'install' : /^(curl|open|xdg-open)\b.*(localhost|127\.0\.0\.1)/.test(cmd) ? 'visit' : 'run';

export function findUrl(text) {
  const m = LOCAL_URL.exec(text);
  return m ? m[0].replace(/[.,;:!?]+$/, '') : null;
}

export function parseReadme(text, repo) {
  const lines = text.split('\n');
  const steps = [], skipped = [];
  let section = '', fence = null, manager = null;

  const add = (cmd, start, end, prefix) => {
    const s = { id: steps.length + skipped.length + 1, cmd, start, end, prefix, section };
    if (SKIP_SECTION.test(section)) return skipped.push({ ...s, why: `"${section}" is not part of the first run` });
    const mm = MANAGER.exec(cmd);
    if (mm) {
      const name = mm[1] || mm[2];
      if (manager && manager !== name) return skipped.push({ ...s, why: `alternative to ${manager}` });
      manager = name;
    }
    s.kind = repo && isCloneOf(cmd, repo) ? 'clone' : kindOf(cmd);
    if (s.kind === 'visit') return skipped.push({ ...s, why: 'Sonic opens the page itself' });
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

/** With no steps in the README, do what most people would try. */
export function usualSteps(contents) {
  const cmds = [];
  try {
    const scripts = JSON.parse(contents['package.json']).scripts || {};
    cmds.push('npm install');
    const start = ['start', 'dev', 'test'].find((k) => scripts[k]);
    if (start) cmds.push(start === 'dev' ? 'npm run dev' : `npm ${start}`);
  } catch { if (contents['requirements.txt'] != null) cmds.push('python3 -m venv .venv', '. .venv/bin/activate', 'pip install -r requirements.txt'); }
  return cmds.map((cmd, i) => ({ id: i + 1, cmd, start: -1, section: '', kind: kindOf(cmd) }));
}
