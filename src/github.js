// Looks up who is behind a repo, through the Sprites GitHub connector. The token
// stays in the gateway. This file only ever reads.
export function githubBackground({ gateway, fetchImpl = fetch, now = Date.now }) {
  const get = async (path) => {
    const res = await fetchImpl(gateway.replace(/\/$/, '') + path, { headers: { accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`GitHub: HTTP ${res.status}`);
    return res.json();
  };
  const days = (d) => { const n = Math.floor((now() - Date.parse(d)) / 86_400_000); if (!Number.isFinite(n)) throw new Error('GitHub: no date'); return n; };
  return async ({ owner, name }) => {
    const [repo, user] = await Promise.all([get(`/repos/${owner}/${name}`), get(`/users/${owner}`)]);
    return { ownerDays: days(user.created_at), repoDays: days(repo.created_at), stars: Number(repo.stargazers_count) || 0 };
  };
}

export const mockBackground = () => async () => ({ ownerDays: 9, repoDays: 6, stars: 0 });
