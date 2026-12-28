# Sonic

Follows a repo's README in a clean Sprite, finds the first broken step, proves a fix, and opens a pull request after approval.

Read `CONTRIBUTING.md` first. Its "Rules that must not break" section applies to every change.

- Run: `npm start` (mock mode). Test: `npm test`. Plain Node 22, ES modules, no dependencies.
- Ask the user before you deploy, create a Sprite, set up a connector, open a pull request or spend money.
- Never run a repo other than `demo-repo/` outside a runner Sprite.
- `demo-repo/README.md` has two deliberate mistakes. Leave them in.
- Target Sprites 2 only: send the `Sprites-Api-Version: 2026-12-01` header. The docs source is at https://github.com/superfly/sprites-docs.
- Use plain, short English in the interface and docs.
