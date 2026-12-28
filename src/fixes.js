// A model suggestion is only a proposal. It must pass these rules before it
// runs, even though the runner Sprite has nothing worth protecting.
const ALLOWED = new Set(['npm', 'npx', 'node', 'yarn', 'pnpm', 'corepack', 'python', 'python3', 'pip', 'pip3', 'uv',
  'poetry', 'flask', 'uvicorn', 'gunicorn', 'cp', 'mkdir', 'cd', 'export', 'source', '.', 'touch']);

export function validateFix(raw, failure) {
  const bad = (why) => ({ ok: false, why });
  if (!raw || typeof raw !== 'object') return bad('not a JSON object');
  const why = String(raw.why || '').replace(/\s+/g, ' ').slice(0, 240);

  if (!['replace', 'insert_before'].includes(raw.action)) return bad('unknown action');
  const commands = raw.commands;
  if (!Array.isArray(commands) || commands.length < 1 || commands.length > 3) return bad('need 1 to 3 commands');
  for (const c of commands) {
    if (typeof c !== 'string' || !c.trim() || c.length > 200) return bad('command missing or too long');
    if (/[|;&<>`$(){}\\\n\r]/.test(c)) return bad(`shell operators are not allowed: ${c}`);
    const words = c.trim().split(/\s+/);
    if (!ALLOWED.has(words[0])) return bad(`"${words[0]}" is not on the allowlist`);
    if (words.some((w) => /^(-e|-c|-p|-pe|--eval|--print|--version|-v|-V|--help|-h|--if-present|--dry-run)(=|$)/.test(w)))
      return bad(`flag not allowed: ${c}`);
    if (words.some((w) => w.startsWith('/') || w.startsWith('~') || w.split('/').includes('..'))) return bad('paths must stay inside the repo');
    if (words.some((w) => /^(https?|git|ssh|file)[:+]/.test(w))) return bad('installing from a URL is not allowed');
  }
  const trimmed = commands.map((c) => c.trim());
  if (raw.action === 'replace' && trimmed.length === 1 && trimmed[0] === failure.cmd) return bad('same command as before');
  return { ok: true, fix: { action: raw.action, commands: trimmed, why } };
}
