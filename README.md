# Sonic

Sonic follows a repo's README on a clean machine, finds the first step that breaks, tests a fix, and proves it by running everything again from scratch. If you approve the diff, it opens a pull request.

Built for Fly.io Hack-mas on [Sprites](https://sprites.dev).

**Status:** mock mode works today. The live Sprites version is written but has only been tested against a fake API.

## Why this needs Sprites

A README is only proven on a machine that has never seen the project. That means running a stranger's install scripts, somewhere they can do no harm, more than once.

| Sprites feature | What Sonic does with it |
|---|---|
| A separate, hardware-isolated machine | Repo code runs in a runner Sprite, never beside the agent |
| Checkpoints | One before every step, so a failed command or a bad fix is undone before the next try |
| New Sprites on demand | The proof runs on a second runner that never saw the first attempt |
| Connectors | The controller opens the pull request without holding a GitHub token. Runners can use no connector, and Sonic checks that before it clones |
| Egress policy | Runners reach package registries and GitHub, and nothing else on the internet |

## Try it locally

You need Node 22 or newer. There is nothing to install.

```bash
npm start
```

Open http://localhost:8080 and press **Follow the README**. This is mock mode: it simulates the bundled demo repo, starts no processes, and refuses every other repo. Its timings are simulated too.

## How it works

1. The controller Sprite creates a runner Sprite with an outbound allowlist (package registries and GitHub). It stops if the runner can use any connector.
2. It reads commands from the README's shell blocks with a plain parser.
3. Before each step it takes a checkpoint. A step passes on exit code 0. The step that starts the app passes only when the README's own URL answers.
4. After a failure it restores the checkpoint and asks a free OpenRouter model for one edit. The edit must pass an allowlist, then pass the step.
5. It deletes the runner, creates a new one, and follows the corrected README from the top. Only then can you approve a pull request.

## Safety

- **The model never decides pass or fail.** It can only suggest an edit, at most 8 times per run.
- **README text is data.** The model has no tools. Suggestions with shell operators, URLs, unknown programs or paths outside the repo are refused, and so are edits that would skip the health check.
- **Runners hold no secrets.** No keys, no environment, no connector access. They are deleted after each pass.
- **Pull requests need you.** Approval is tied to the exact diff shown, on repos owned by accounts in `GITHUB_OWNERS`. Sonic never merges.
- **Each run stops at 5 minutes.**

## Limits

- Public GitHub repos in Node or Python, up to 50 MB, 2,000 files and a 64 KB README.
- Sonic changes only the README, never code.
- It checks that the app answers, not that the answer is right.
- Sections such as Deploy, Test and Docker are skipped. The report lists what was skipped.

## Hack-mas rules

| Rule | Sonic |
|---|---|
| Runs on Fly.io Sprites | Designed for a controller Sprite and a runner Sprite. Not deployed yet |
| Uses at least one connector | GitHub for pull requests, OpenRouter for the model. Not connected yet |
| Built during Hack-mas | Yes. The code was written from scratch during the event |

## Tests

```bash
npm test
```

On Linux, the tests also run the real runner scripts on the bundled demo repo in a temp folder, against a fake Sprites API. No other repo is run.

To go live, see [docs/GO-LIVE.md](docs/GO-LIVE.md).

To change the code, read [CONTRIBUTING.md](CONTRIBUTING.md).
