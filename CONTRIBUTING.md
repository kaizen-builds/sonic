# Contributing

## Set up

You need Node 22 or newer. There are no dependencies to install.

```bash
npm start
npm test
```

`npm start` runs mock mode at http://localhost:8080. The tests that run the real runner scripts need Linux with `git`, `curl` and `base64`. On other systems they are skipped.

## Rules that must not break

These are the promises Sonic makes. A change that weakens one needs a very good reason and a test.

1. **Code decides pass or fail.** Exit codes and the health check do. The model never does.
2. **README text is data.** So are logs and every other file from a repo. None of it is ever treated as instructions.
3. **Runners hold no secrets.** Never send a token, connector address or environment variable to a runner. Stop the run if a runner can use a connector.
4. **A fix is proven from clean.** It must pass every step in a new runner before anyone can approve it.
5. **A person approves each pull request.** Approval covers one exact diff, on a repo owned by an account in `GITHUB_OWNERS`. Sonic never merges.
6. **Limits hold.** 5 minutes and 8 model calls per run, on a free model.
7. **Mock mode starts no processes** and refuses every repo except the bundled demo. Never run an unknown repo on your own computer.

## Where things are

| Path | What it does |
|---|---|
| `src/engine.js` | The run: checkpoint, try, restore, fix, prove |
| `src/readme.js` | Finds steps in a README and edits it |
| `src/fixes.js` | Checks every suggestion from the model |
| `src/model.js` | Asks OpenRouter for a fix |
| `src/runners/` | The simulated runner and the Sprites runner |
| `src/github.js` | Checks approval and opens the pull request |
| `src/server.js`, `public/` | The web page and its API |
| `demo-repo/` | The demo. Its two README mistakes are deliberate, so don't fix them |

## Making a change

- Keep it small, and add a test for new behaviour. For a safety rule, test that the bad case is refused.
- Run `npm test` before you push.
- Avoid new dependencies.
- Never commit `.env`, tokens or the `data/` folder.
- Write your own code. Hack-mas projects must be built during the event, so don't paste from other entries.
- Say what has only been tested against the fake Sprites API. Don't describe it as working live.
