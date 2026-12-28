# For the judges

| Hack-mas rule | Where to see it | Today |
|---|---|---|
| Runs on Fly.io Sprites | [`src/runners/sprites.js`](../src/runners/sprites.js) | Written, not deployed yet |
| Uses at least one connector | GitHub in [`src/github.js`](../src/github.js), OpenRouter in [`src/model.js`](../src/model.js) | Written, not connected yet |
| Built during Hack-mas | The commit history | Yes, written from scratch |

Sonic began this week as a README checker. That version is [still in the history](https://github.com/kaizen-builds/sonic/tree/2b253ea191a97e9b360a34ec253f46b916bde1a9).

## Why it needs Sprites

To find out what a stranger's code does, you have to run it somewhere it can do no harm.

| Sprites feature | What Sonic does with it | Where |
|---|---|---|
| Separate, hardware-isolated machine | The project runs in a runner Sprite, never beside the agent | [`sprites.js`](../src/runners/sprites.js) `create` |
| Egress policy | Runners reach package registries and GitHub only. The rules are enforced outside the Sprite, so the project can't loosen them | [`sprites.js`](../src/runners/sprites.js) `EGRESS` |
| Commands as root or as a user | The recorder runs as root and the project as an ordinary user, so it can't stop its own recording | [`sprites.js`](../src/runners/sprites.js) `record` |
| Checkpoint and restore | One checkpoint before every step. A broken step is undone before the next try | [`engine.js`](../src/engine.js) `execute` |
| Connectors | The controller looks up who owns the repo without holding a GitHub token | [`github.js`](../src/github.js) `githubBackground` |
| Connector access rules | Runners can use no connector. Sonic checks that first, and stops if it is wrong | [`sprites.js`](../src/runners/sprites.js) `checkIsolation` |

## How it works

1. The controller Sprite creates a runner Sprite, installs the recorder (`strace`), then locks the network.
2. It plants six fake secrets, new for every run, and opens one itself. If the recorder misses that, the run stops before anything is downloaded.
3. It downloads the project and reads the commands from the README with a plain parser. With no README steps, it tries the usual ones.
4. It takes a checkpoint, then runs each step under the recorder.
5. If a step fails, it restores the checkpoint and asks a free OpenRouter model for up to three commands. They must pass an allowlist.
6. Plain code turns the recording into a result. It stops as soon as something is caught, then deletes the runner.

| Result | When |
|---|---|
| Don't run this | The project opened a fake wallet, recovery phrase, browser password file or SSH key |
| Be careful | It contacted an unexpected server, opened the fake AWS keys, changed a startup file, or runs code when the folder is opened in VS Code |
| Couldn't test all of it | A step never worked, or the recording was incomplete |
| Nothing suspicious seen | None of the above. Sonic never says "safe" |

The model only helps get past broken steps. It never sees or decides the result.

## What is tested

`npm test` checks each of these, and CI repeats it on every push.

| Claim | Test |
|---|---|
| The real recorder catches the demo, and the simulator shows exactly what it recorded | [`sprites.test.js`](../test/sprites.test.js) |
| An honest version of the same project is not accused | [`sprites.test.js`](../test/sprites.test.js) |
| Moving a secrets folder, using a link or hiding in a background process doesn't help | [`sprites.test.js`](../test/sprites.test.js) |
| A runner that can use a connector is deleted before anything is downloaded | [`sprites.test.js`](../test/sprites.test.js) |
| The controller's token is never sent into a runner | [`sprites.test.js`](../test/sprites.test.js) |
| The model has no say in the result, and its unsafe commands are refused | [`engine.test.js`](../test/engine.test.js), [`unit.test.js`](../test/unit.test.js) |
| Evidence is kept if a run ends early | [`engine.test.js`](../test/engine.test.js) |

## Known limits

- Malware can wait longer than the run, need a click, or notice it is being watched.
- Many of these projects first download the harmful part. Sonic blocks that download, so it reports the server it tried to reach, not what would have come next.
- Runs happen on Linux. Code that only acts on Windows or a Mac may do nothing.
- Some honest projects contact other servers. That gives "be careful", not an accusation.
- A runner can still reach package registries and GitHub, so data could leave that way. The defence is that a runner has nothing real to send.
- Public GitHub repos in Node or Python, up to 50 MB and 2,000 files. Runs stop at 5 minutes and 8 model calls.
