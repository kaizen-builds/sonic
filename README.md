# Sonic

**You find a cool project on GitHub. You follow the steps. Error. An hour later, you close the tab.**

Sonic goes first. Give it the link, and it follows the instructions on a clean computer in the cloud. It tells you exactly where they break and what to type instead.

![Sonic's report: step 2 fails, and the corrected steps work](docs/report.png)

*This is the built-in demo, which is simulated.*

## What you get

- **The step that breaks,** with the real error message.
- **Steps that work.** Sonic fixes the instructions, then starts over on a new computer to prove it.
- **Your own computer left alone.** The project never runs on your machine.
- **A fix for everyone.** If the project is yours, Sonic can send the correction to GitHub. It asks you first, every time.

## Try the demo

You need [Node.js](https://nodejs.org) 22 or newer. Download this repo, then run this inside its folder:

```bash
npm start
```

Open http://localhost:8080 and press **Try it for me**.

The demo project has two mistakes. The first names a file that doesn't exist, so it fails right away. The second is sneakier: the app starts with no error, but the instructions send you to the wrong address. Sonic finds both.

## Where it stands

The demo works today. The version that runs real projects on [Fly.io Sprites](https://sprites.dev) is written, but has only been tested against a stand-in, not on real Sprites yet. [What's left to do](docs/GO-LIVE.md).

It handles small public Node and Python projects. It checks that the app opens, not that everything in it works.

## Can I trust it?

Running a stranger's code is risky, so Sonic does it on a separate cloud computer that has no passwords or keys on it, and deletes that computer afterwards. An AI suggests the fixes, but it doesn't get to say they work. Only actually running the steps can do that.

## More

- [For the judges](docs/JUDGES.md): Hack-mas rules, how it uses Sprites, what is tested and its limits
- [Contribute](CONTRIBUTING.md)
- [MIT licence](LICENSE)

## Contributors

- [@kaizen-builds](https://github.com/kaizen-builds): creator and maintainer
- Claude Code: wrote code, tests and docs under their direction
