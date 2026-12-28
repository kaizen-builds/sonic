// Turns a raw strace recording into evidence, and evidence into a result.
// No model is involved here. The recording comes from a machine running hostile
// code, so every string in it is treated as data and only ever shown as text.
import { posix } from 'node:path';
import { BAIT, STARTUP } from './bait.js';

const USUAL = new Set(['registry.npmjs.org', 'registry.yarnpkg.com', 'registry.npmjs.com', 'pypi.org', 'files.pythonhosted.org', 'github.com', 'codeload.github.com', 'localhost']);
const ESC = { n: 10, t: 9, r: 13, v: 11, f: 12, '"': 34, '\\': 92 };
const STR = /"((?:[^"\\]|\\.)*)"/g;

export function unescape(s) {
  const out = [];
  for (let i = 0; i < s.length; i++) {
    if (s[i] !== '\\') { out.push(s.charCodeAt(i) & 255); continue; }
    const oct = /^[0-7]{1,3}/.exec(s.slice(i + 1, i + 4));
    if (oct) { out.push(parseInt(oct[0], 8) & 255); i += oct[0].length; } else { i++; out.push(ESC[s[i]] ?? s.charCodeAt(i) & 255); }
  }
  return Buffer.from(out);
}

/** Reads the name asked for, and any addresses in the reply, out of one DNS packet. */
export function readDns(b) {
  const name = (at, depth = 0) => {
    const parts = [];
    while (at < b.length && b[at]) {
      if (b[at] >= 192) { if (depth < 5) parts.push(name(((b[at] & 63) << 8) | b[at + 1], depth + 1).text); return { text: parts.join('.'), next: at + 2 }; }
      parts.push(b.toString('latin1', at + 1, at + 1 + b[at])); at += b[at] + 1;
    }
    return { text: parts.join('.'), next: at + 1 };
  };
  if (b.length < 17 || b.readUInt16BE(4) !== 1) return null;
  const q = name(12), ips = [];
  let at = q.next + 4;
  for (let n = b.readUInt16BE(6); n > 0 && at < b.length; n--) {
    at = name(at).next;
    if (at + 10 > b.length) break;
    const type = b.readUInt16BE(at), len = b.readUInt16BE(at + 8), data = b.subarray(at + 10, at + 10 + len);
    if (type === 1 && data.length === 4) ips.push([...data].join('.'));
    if (type === 28 && data.length === 16) ips.push(normal6(data.toString('hex').match(/.{4}/g).join(':')));
    at += 10 + len;
  }
  const text = q.text.toLowerCase();
  return /^[\x21-\x7e]{1,253}$/.test(text) ? { name: text, ips } : null;
}
const normal6 = (ip) => { try { return new URL(`http://[${ip}]/`).hostname.slice(1, -1); } catch { return ip; } };

/**
 * `text` holds lines like "t.PID:TIME syscall(...) = result", in any order.
 * `search` is the machine's own search domains: a failed lookup is retried with each one added.
 */
export function readTrace(text, home, step = '', search = []) {
  const plain = (name) => { const s = search.find((x) => name.endsWith(`.${x}`)); return s ? name.slice(0, -s.length - 1) : name; };
  const lines = [];
  for (const l of text.split('\n')) {
    const m = /^(?:\.\/)?t\.(\d+):(\d+\.\d+) (.*)$/.exec(l);
    if (m) lines.push({ pid: m[1], t: Number(m[2]), s: m[3] });
  }
  lines.sort((a, b) => a.t - b.t);
  const parent = new Map(), cmds = new Map();
  for (const { pid, t, s } of lines) {
    const kid = /^(?:clone3?|v?fork)\(.*= (\d+)$/.exec(s);
    if (kid) parent.set(kid[1], { pid, t });
    const ex = /^execve\("[^"]*", \[(.*?)\], .*= 0$/.exec(s);
    if (ex) {
      const argv = [...ex[1].matchAll(STR)].map((m) => unescape(m[1]).toString('utf8'));
      if (!cmds.has(pid)) cmds.set(pid, []);
      cmds.get(pid).push({ t, argv });
    }
  }
  const argvOf = (pid, t, depth = 0) => {
    const own = (cmds.get(pid) || []).filter((c) => c.t <= t).at(-1);
    if (own) return own.argv;
    const p = parent.get(pid);
    return p && depth < 50 ? argvOf(p.pid, Math.min(t, p.t), depth + 1) : [];
  };
  const by = (l) => {
    const a = argvOf(l.pid, l.t);
    const s = a.some((x) => x.includes('.local/state/shell/')) ? step : a.map((x, i) => (i ? x : posix.basename(x))).join(' ');
    return s.replace(/\s+/g, ' ').slice(0, 160);
  };

  const reads = new Map(), changes = new Map(), hosts = new Map(), known = new Set(), ips = new Map();
  const inHome = (p) => (p.startsWith(home + '/') ? p.slice(home.length + 1) : null);
  const touch = (l, rel, moved) => {
    for (const b of BAIT) if (rel === b.path || (moved && b.path.startsWith(rel + '/')))
      if (!reads.has(b.id)) reads.set(b.id, { id: b.id, by: by(l), ssh: posix.basename(argvOf(l.pid, l.t)[0] || '') === 'ssh' });
  };
  for (const l of lines) {
    const { s } = l;
    if (/^(open|openat|openat2|creat)\(/.test(s)) {
      const real = /= \d+<(\/.*)>$/.exec(s)?.[1];
      const rel = real && inHome(unescape(real).toString('utf8'));
      if (!rel) continue;
      touch(l, rel);
      if (/O_WRONLY|O_RDWR|^creat/.test(s) && !changes.has(rel)) changes.set(rel, { path: rel, by: by(l), startup: STARTUP.test(rel) });
    } else if (/^(rename|link|symlink)/.test(s)) {
      if (!/= 0$/.test(s)) continue;
      const cwd = /AT_FDCWD<([^>]*)>/.exec(s)?.[1] || home;
      const paths = [...s.matchAll(STR)].map((m) => posix.resolve(cwd, unescape(m[1]).toString('utf8')));
      const from = paths[0] && inHome(paths[0]), to = paths[1] && inHome(paths[1]);
      if (from && !s.startsWith('symlink')) touch(l, from, true);
      if (to && STARTUP.test(to)) changes.set(to, { path: to, by: by(l), startup: true });
    } else if (/^(send|recv)/.test(s) && s.includes(':53]>')) {
      for (const m of s.matchAll(STR)) {
        const d = readDns(unescape(m[1]));
        if (!d) continue;
        d.ips.forEach((ip) => known.add(ip));
        const host = plain(d.name);
        if (!hosts.has(host)) hosts.set(host, { host, by: by(l), usual: USUAL.has(host) });
      }
    } else if (s.startsWith('connect(')) {
      const port = Number(/sin6?_port=htons\((\d+)\)/.exec(s)?.[1]);
      const raw = /inet_addr\("([^"]+)"\)/.exec(s)?.[1] || /inet_pton\(AF_INET6, "([^"]+)"/.exec(s)?.[1];
      if (!raw || !port || port === 53) continue;
      const ip = raw.includes(':') ? normal6(raw) : raw;
      if (/^(127\.|0\.0\.0\.0$|::1?$)/.test(ip)) continue;
      if (!ips.has(ip)) ips.set(ip, { host: `${ip}:${port}`, ip, by: by(l), usual: false });
    }
  }
  const contacts = [...hosts.values(), ...[...ips.values()].filter((c) => !known.has(c.ip)).map(({ ip, ...c }) => c)];
  return { reads: [...reads.values()], contacts: contacts.slice(0, 60), changes: [...changes.values()].slice(0, 60) };
}

export function merge(all, seen, n) {
  for (const [k, key] of [['reads', 'id'], ['contacts', 'host'], ['changes', 'path']])
    for (const x of seen[k]) if (!all[k].some((y) => y[key] === x[key])) all[k].push({ ...x, step: n });
}

/** Things worth knowing from the files alone, before anything runs. */
export function autoRun(contents) {
  const notes = [];
  try {
    const scripts = JSON.parse(contents['package.json']).scripts || {};
    for (const k of ['preinstall', 'install', 'postinstall', 'prepare'])
      if (typeof scripts[k] === 'string') notes.push({ level: 'info', text: `"npm install" also runs this by itself: ${scripts[k].slice(0, 200)}` });
  } catch { /* not a Node project, or damaged */ }
  if (/"runOn"\s*:\s*"folderOpen"/.test(contents['.vscode/tasks.json'] || ''))
    notes.push({ level: 'odd', text: 'It is set up to run a command when you open the folder in VS Code and click "trust".' });
  return notes;
}

/** The result. "quiet" means nothing was seen. There is no "safe". */
export function judge({ evidence, notes, results }) {
  const strong = evidence.reads.filter((r) => !r.ssh && !BAIT.find((b) => b.id === r.id).weak);
  if (strong.length) return { verdict: 'caught', why: [] };
  const why = [
    ...evidence.reads.map((r) => `It opened your fake ${BAIT.find((b) => b.id === r.id).name}. Some honest projects do this too.`),
    ...evidence.contacts.filter((c) => !c.usual).map((c) => `It tried to contact ${c.host}. That was blocked, so what it would have done next is unknown.`),
    ...evidence.changes.filter((c) => c.startup).map((c) => `It changed ~/${c.path}, which runs by itself later.`),
    ...notes.filter((n) => n.level === 'odd').map((n) => n.text),
  ];
  if (why.length) return { verdict: 'look', why };
  const gaps = [
    ...results.filter((r) => !r.ok && !r.replaced).map((r) => `"${r.cmd}" did not work, so anything after that point stayed hidden.`),
    ...results.some((r) => r.cut) ? ['There was too much activity to record all of it.'] : [],
    ...results.some((r) => r.ok && r.kind !== 'install') ? [] : ['Sonic never got as far as running the project itself.'],
  ];
  return gaps.length ? { verdict: 'unsure', why: gaps } : { verdict: 'quiet', why: [] };
}
