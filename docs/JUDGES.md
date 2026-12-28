# For the judges

| Hack-mas rule | Where to see it | Today |
|---|---|---|
| Runs on Fly.io Sprites | [`src/runners/sprites.js`](../src/runners/sprites.js) | Written, not deployed yet |
| Uses at least one connector | GitHub in [`src/github.js`](../src/github.js), OpenRouter in [`src/model.js`](../src/model.js) | Written, not connected yet |
| Built during Hack-mas | The commit history | Yes, written from scratch |

## Every Sprites feature it uses

A README is only proven on a machine that has never seen the project. That means running a stranger's install scripts, more than once, somewhere they can do no harm.

| Sprites feature | What Sonic does with it | Where |
|---|---|---|
| Separate, hardware-isolated machine | Repo code runs in a runner Sprite, never beside the agent | [`sprites.js`](../src/runners/sprites.js) `create` |
| Checkpoint and restore | One checkpoint before every step. A failed command or bad fix is undone before the next try | [`engine.js`](../src/engine.js) `execute` |
| New Sprites on demand | The proof runs on a second runner | [`engine.js`](../src/engine.js) `open` |
| Connectors | The controller opens the pull request without holding a GitHub token | [`github.js`](../src/github.js) `githubConnector` |
| Connector access rules | Runners can use no connector. Sonic checks that before it clones, and stops if it is wrong | [`sprites.js`](../src/runners/sprites.js) `checkIsolation` |
| Egress policy | Runners can reach package registries and GitHub, and nothing else on the internet | [`sprites.js`](../src/runners/sprites.js) `EGRESS` |

## What is tested

`npm test` checks each of these, and CI repeats it on every push.

| Claim | Test |
|---|---|
| Both demo mistakes are found and the fix is proven in a second runner | [`engine.test.js`](../test/engine.test.js) |
| The real runner scripts reach the same result on the demo, against a fake Sprites API | [`sprites.test.js`](../test/sprites.test.js) |
| A model that claims success changes nothing | [`engine.test.js`](../test/engine.test.js) |
| A fix can't pass by not starting the app | [`engine.test.js`](../test/engine.test.js) |
| A runner that can use a connector is deleted before any clone | [`sprites.test.js`](../test/sprites.test.js) |
| The controller's token is never sent into a runner | [`sprites.test.js`](../test/sprites.test.js) |
| Unsafe commands from the model are refused | [`unit.test.js`](../test/unit.test.js) |
| No pull request without a matching approval, on someone else's repo, or if the README has changed | [`unit.test.js`](../test/unit.test.js) |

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
