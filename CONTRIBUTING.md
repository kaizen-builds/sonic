# Contributing

## Set up

You need Node 22 or newer. There are no dependencies to install.

```bash
npm start
npm test
```

`npm start` runs mock mode at http://localhost:8080. The tests that run the real runner scripts need Linux with `git`, `curl` and `strace`. Without those they are skipped.

## Rules that must not break

These are the promises Sonic makes. A change that weakens one needs a very good reason and a test.

1. **Code decides the result.** The recording and plain rules in `src/watch.js` do. The model never does.
2. **Everything from a project is data.** Its README, logs, file names and server names are never treated as instructions.
3. **Runners hold no real secrets.** Never send a token, connector address or environment variable to a runner. Stop the run if a runner can use a connector.
4. **No recording, no run.** If the recorder misses its own test, nothing is downloaded. If a recording is incomplete, say so.
5. **Never say "safe".** Sonic reports what it saw. When it couldn't look, it says that too.
6. **Limits hold.** 5 minutes and 8 model calls per run, on a free model.
7. **Mock mode starts no processes** and refuses every repo except the built-in demo. Never run an unknown repo on your own computer, and never add real malware here.

## Where things are

| Path | What it does |
|---|---|
| `src/engine.js` | The run: plant, checkpoint, run, get past broken steps, wipe |
| `src/bait.js` | The fake secrets |
| `src/watch.js` | Turns a recording into evidence and a result |
| `src/readme.js` | Finds the steps in a README |
| `src/fixes.js`, `src/model.js` | Ask OpenRouter for help with a broken step, and check the answer |
| `src/runners/` | The simulated runner, and the Sprites runner with the recorder |
| `src/github.js` | Looks up who owns the repo |
| `src/server.js`, `public/` | The web page and its API |
| `demo-coding-test/` | The harmless demo. Its wrong `.env.sample` file name is deliberate |

## Making a change

- Keep it small, and add a test for new behaviour. For a safety rule, test that the bad case is refused.
- Run `npm test` before you push.
- Avoid new dependencies.
- Never commit `.env`, tokens or the `data/` folder.
- Write your own code. Hack-mas projects must be built during the event, so don't paste from other entries.
- Say what has only been tested against the fake Sprites API. Don't describe it as working live.
