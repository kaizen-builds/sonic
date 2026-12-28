# Sonic

[![CI](https://github.com/kaizen-builds/sonic/actions/workflows/ci.yml/badge.svg)](https://github.com/kaizen-builds/sonic/actions/workflows/ci.yml)

**A recruiter messages you. Great job, great pay. First, a small coding test on GitHub. You run it, and it empties your crypto wallet.**

This is a real scam. [Microsoft described it in March 2026](https://www.microsoft.com/en-us/security/blog/2026/03/11/contagious-interview-malware-delivered-through-fake-developer-job-interviews/): fake recruiters send developers a project to run, and it steals their keys, wallets and passwords.

**Got a coding test from a stranger? Let Sonic run it first.**

![Sonic's report: the project opened four of six fake secrets](docs/report.png)

*This is the built-in demo, which is simulated.*

## How it works

1. **You paste the link.**
2. **Sonic runs it on a throwaway computer** planted with a fake wallet, fake passwords and fake keys.
3. **It records what the code does:** which fake secrets it opens, where it tries to connect, and what it changes.
4. **You see the evidence,** and the computer is deleted.

An honest coding test has no reason to open your crypto wallet. If this one does, you have your answer, and it only ever touched fakes.

Some malware waits until the project is really running. So if a setup step is broken, Sonic works out how to get past it and keeps going.

## Try the demo

You need [Node.js](https://nodejs.org) 22 or newer. Download this repo, then run this inside its folder:

```bash
npm start
```

Open http://localhost:8080 and press **Run it first**. The demo is a harmless fake coding test that we wrote. You can [read the part that does the "stealing"](demo-coding-test/lib/theme.js).

## What Sonic can't promise

Sonic will never tell you a project is safe. It says "nothing suspicious seen", because malware can wait for days, or notice it's being watched and behave. If something feels wrong about the job, trust that.

It handles small public Node and Python projects on GitHub, and each run takes up to 5 minutes.

## Where it stands

The demo works today. The version that runs real projects on [Fly.io Sprites](https://sprites.dev) is written. Its recorder is tested for real on Linux, but it hasn't run on real Sprites yet. [What's left to do](docs/GO-LIVE.md).

## More

- [For the judges](docs/JUDGES.md): Hack-mas rules, how it uses Sprites, what is tested and its limits
- [Contribute](CONTRIBUTING.md)
- [MIT licence](LICENSE)

## Contributors

- [@kaizen-builds](https://github.com/kaizen-builds): creator and maintainer
- Claude Code: wrote code, tests and docs under their direction
