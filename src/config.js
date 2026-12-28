const list = (v) => (v || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);

export function loadConfig(env = process.env) {
  const mode = env.SONIC_MODE || 'mock';
  if (!['mock', 'live'].includes(mode)) throw new Error('SONIC_MODE must be "mock" or "live"');
  const cfg = {
    mode,
    port: Number(env.PORT || 8080),
    host: env.HOST || '127.0.0.1',
    dataDir: env.SONIC_DATA || 'data',
    runLimitMs: 5 * 60_000,
    maxModelCalls: 8,
    mockDelayMs: Number(env.MOCK_DELAY_MS ?? 350),
    spritesApi: env.SPRITES_API || 'https://api.sprites.dev/v1',
    spritesToken: env.SPRITES_TOKEN,
    githubGateway: env.GITHUB_GATEWAY, // http://sprite.internal/v1/gateway/github/<connection id>
    owners: list(env.GITHUB_OWNERS),
    chatUrl: env.OPENROUTER_CHAT_URL, // gateway URL ending in /chat/completions
    model: env.OPENROUTER_MODEL || 'openrouter/free',
  };
  if (mode === 'live') {
    for (const [k, v] of Object.entries({
      SPRITES_TOKEN: cfg.spritesToken, GITHUB_GATEWAY: cfg.githubGateway,
      GITHUB_OWNERS: cfg.owners.length, OPENROUTER_CHAT_URL: cfg.chatUrl,
    })) if (!v) throw new Error(`${k} is required when SONIC_MODE=live`);
  }
  if (!(cfg.model.endsWith(':free') || cfg.model === 'openrouter/free'))
    throw new Error('OPENROUTER_MODEL must be a free model (":free" or "openrouter/free")');
  return cfg;
}

export function parseRepoUrl(input) {
  const m = /^https:\/\/github\.com\/([A-Za-z0-9][A-Za-z0-9-]{0,38})\/([A-Za-z0-9._-]{1,100}?)(?:\.git)?\/?$/.exec(String(input).trim());
  if (!m || /^\.+$/.test(m[2])) throw new Error('Enter a public GitHub URL like https://github.com/owner/repo');
  return { owner: m[1], name: m[2], url: `https://github.com/${m[1]}/${m[2]}` };
}
