# Sonic

[![CI](https://github.com/kaizen-builds/sonic/actions/workflows/ci.yml/badge.svg)](https://github.com/kaizen-builds/sonic/actions/workflows/ci.yml)

**Sonic follows your README on a clean machine, finds the first step that breaks, and proves a fix before it asks you to approve a pull request.**

You wrote the README once. Since then a file was renamed and a port changed. It still works on your computer, so nobody tells you that new users give up at step 2. Sonic is the new user, every time.

![Sonic's report: the README breaks at step 2, and the corrected version passes from clean](docs/report.png)

*Mock mode on the bundled demo. Its timings are simulated.*

> **Status, 28 December 2026.** Mock mode works today. The Sprites version is written and tested against a fake Sprites API, but has not run on real Sprites yet.

[Check it yourself](#check-it-yourself-in-60-seconds) · [For the judges](#for-the-judges) · [How it works](#how-it-works) · [Go live](docs/GO-LIVE.md) · [Contribute](CONTRIBUTING.md)

## Check it yourself in 60 seconds

You need Node 22 or newer. There is nothing to install.

```bash
npm start
```

1. Open http://localhost:8080 and press **Follow the README**.
2. Watch step 2 fail with exit code 1: the README names `.env.sample`, but the file is `.env.example`.
3. Watch step 3 start without an error and still fail: the README says port 3000, but the app uses 4000. Only the health check catches that.
4. See the corrected README pass every step in a second, clean runner. Then read the diff and approve it.

Mock mode starts no processes, opens no pull request and refuses every repo except the demo.

## What makes it different

- **It repairs, then proves.** A fix counts only after the corrected README passes from the top on a new machine that never saw the first attempt.
- **The AI can't mark its own work.** Exit codes and a health check decide. The model only suggests an edit, and edits that would skip the health check are refused.
- **It assumes the repo is hostile.** Repo code runs in a Sprite with no keys and no connectors. README text is data, never instructions.
- **You have the last word.** Approval covers the exact diff on screen, only on your own repos. Sonic never merges.

## For the judges

| Hack-mas rule | Where to see it | Today |
|---|---|---|
| Runs on Fly.io Sprites | [`src/runners/sprites.js`](src/runners/sprites.js) | Written, not deployed yet |
| Uses at least one connector | GitHub in [`src/github.js`](src/github.js), OpenRouter in [`src/model.js`](src/model.js) | Written, not connected yet |
| Built during Hack-mas | The commit history | Yes, written from scratch |

### Every Sprites feature it uses

A README is only proven on a machine that has never seen the project. That means running a stranger's install scripts, more than once, somewhere they can do no harm.

| Sprites feature | What Sonic does with it | Where |
|---|---|---|
| Separate, hardware-isolated machine | Repo code runs in a runner Sprite, never beside the agent | [`sprites.js`](src/runners/sprites.js) `create` |
| Checkpoint and restore | One checkpoint before every step. A failed command or bad fix is undone before the next try | [`engine.js`](src/engine.js) `execute` |
| New Sprites on demand | The proof runs on a second runner | [`engine.js`](src/engine.js) `open` |
| Connectors | The controller opens the pull request without holding a GitHub token | [`github.js`](src/github.js) `githubConnector` |
| Connector access rules | Runners can use no connector. Sonic checks that before it clones, and stops if it is wrong | [`sprites.js`](src/runners/sprites.js) `checkIsolation` |
| Egress policy | Runners can reach package registries and GitHub, and nothing else on the internet | [`sprites.js`](src/runners/sprites.js) `EGRESS` |

### What is tested

`npm test` checks each of these, and CI repeats it on every push.

| Claim | Test |
|---|---|
| Both demo mistakes are found and the fix is proven in a second runner | [`engine.test.js`](test/engine.test.js) |
| The real runner scripts reach the same result on the demo, against a fake Sprites API | [`sprites.test.js`](test/sprites.test.js) |
| A model that claims success changes nothing | [`engine.test.js`](test/engine.test.js) |
| A fix can't pass by not starting the app | [`engine.test.js`](test/engine.test.js) |
| A runner that can use a connector is deleted before any clone | [`sprites.test.js`](test/sprites.test.js) |
| The controller's token is never sent into a runner | [`sprites.test.js`](test/sprites.test.js) |
| Unsafe commands from the model are refused | [`unit.test.js`](test/unit.test.js) |
| No pull request without a matching approval, on someone else's repo, or if the README has changed | [`unit.test.js`](test/unit.test.js) |

## How it works

1. The controller Sprite creates a runner Sprite, limits its network and checks that it can use no connector.
2. A plain parser reads the commands from the README's shell blocks.
3. Sonic takes a checkpoint before each step. A step passes on exit code 0. The step that starts the app passes only when the README's own URL answers.
4. After a failure it restores the checkpoint and asks a free OpenRouter model for one edit. The edit must pass an allowlist, then pass the step.
5. It deletes the runner, creates a new one, and follows the corrected README from the top.
6. If every step passes, you see the report and the diff. If you approve, the GitHub connector opens the pull request.

Each run stops at 5 minutes and at 8 model calls.

## Known limits

- Public GitHub repos in Node or Python, up to 50 MB, 2,000 files and a 64 KB README.
- Sonic changes only the README, never code.
- It checks that the app answers, not that the answer is right.
- If the README gives no local URL, Sonic can only check that the app stays up for 8 seconds.
- Sections such as Deploy, Test and Docker are skipped. The report lists what was skipped.
- An allowed host can still receive data. The defence is that a runner has nothing secret to send.

## Repository

| Path | What is there |
|---|---|
| `src/` | The engine, runners, model, pull request and web server |
| `public/` | The web page |
| `demo-repo/` | A small API whose README has two deliberate mistakes |
| `test/` | The tests. They run no repo except the demo |
| `docs/GO-LIVE.md` | How to run it on real Sprites, and what to check first |
| `CONTRIBUTING.md` | The rules every change must keep |

## Contributors

- [@kaizen-builds](https://github.com/kaizen-builds): creator and maintainer
- Claude Code: wrote code, tests and docs under their direction

## Licence

[MIT](LICENSE)
