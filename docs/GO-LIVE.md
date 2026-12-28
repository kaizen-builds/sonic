# Going live

Nothing here has been done yet. Each step creates something or can cost money.

## 1. Demo repo

Push the contents of `demo-coding-test/` to a new public repo named `coding-test` on your account. Its wrong `.env.sample` file name is deliberate.

## 2. Controller Sprite

1. In a Fly.io organization that uses Sprites 2, create a Sprite named `sonic` with the label `sonic-controller`.
2. Copy this folder into it. Run `node --version` there and check that it is 22 or newer.

## 3. Connectors

Add these in the dashboard under **Connectors**. Give both the access rule **Sprite Labels: `sonic-controller`**. Never use "Allow all sprites": Sonic refuses to run if a runner can use a connector.

- **GitHub.** Through the API, also set `"allowed_endpoints": ["/repos/*", "/users/*"]`.
- **OpenRouter**, with your own key. The managed connector bills your Sprites plan.

## 4. A narrow token

The controller needs a token that can manage runners and nothing else. From your own machine:

```bash
curl -sS -X POST "https://api.sprites.dev/v1/tokens" \
  -H "Authorization: Bearer $SPRITES_TOKEN" -H "Sprites-Api-Version: 2026-12-01" \
  -H "Content-Type: application/json" -d '{
    "description": "sonic", "ttl": 1209600, "name_prefix": "sonic-runner-", "max_sprites": 60,
    "sprites": {"*": ["read","create","exec","checkpoint","restore","update","destroy"]}}'
```

`max_sprites` counts every runner ever created, so 60 allows 60 runs.

## 5. Settings

Put these in `/home/sprite/sonic/.env` on the controller, then `chmod 600` it:

```text
SONIC_MODE=live
HOST=0.0.0.0
PORT=8080
SPRITES_TOKEN=fm2_...
GITHUB_GATEWAY=http://sprite.internal/v1/gateway/github/CONNECTION_ID
OPENROUTER_CHAT_URL=(from the connector page, ending in /chat/completions)
```

Register the service:

```bash
sprite-env service register http --port 8080 --protocol http -- node --env-file=/home/sprite/sonic/.env /home/sprite/sonic/src/server.js
```

Keep the Sprite's URL private. Anyone who can open it can start runs.

## Check on the first live run

These come from the docs and have only been tested against a fake API:

- Creating, checkpointing and restoring a runner, and how long each takes within the 5 minutes.
- Whether `strace` installs and works inside a runner. If it doesn't, Sonic stops before downloading anything.
- Whether Node and Python are on the path for the ordinary user `alex` in a new runner.
- Whether a runner's connector list is empty, or the gateway is unreachable. Both pass.
- Whether an install of an honest project shows only package registries under "Where it tried to connect".
- The exact OpenRouter gateway path, and whether the free model returns usable JSON.

## Cost

At list price, a runner using all of its 2 CPUs and 4 GB for 5 minutes costs about $0.014. The Free plan allows 3 Sprites in total. Sonic needs 2 at a time: the controller and one runner.
