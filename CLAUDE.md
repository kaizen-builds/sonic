# Sonic

Runs a stranger's coding test in a throwaway Sprite planted with fake secrets, records what it does, and shows the evidence.

Read `CONTRIBUTING.md` first. Its "Rules that must not break" section applies to every change.

- Run: `npm start` (mock mode). Test: `npm test`. Plain Node 22, ES modules, no dependencies. The recorder tests need Linux and `strace`.
- Ask the user before you deploy, create a Sprite, set up a connector or spend money.
- Never run a repo other than `demo-coding-test/` outside a runner Sprite. Never use real malware, even as a test.
- `demo-coding-test/` must stay harmless: it stops unless it finds Sonic's planted note, and it never sends anything. Its README has one deliberate mistake (`.env.sample`). Leave it in.
- Target Sprites 2 only: send the `Sprites-Api-Version: 2026-12-01` header. The docs source is at https://github.com/superfly/sprites-docs.
- Use plain, short English in the interface and docs. Never write that a project is "safe".
