# Security

## Reporting a problem

Please don't open a public issue for a security problem. Use
[Report a vulnerability](https://github.com/Phatt07/proof-of-functionality/security/advisories/new) on the Security tab
instead. Only the maintainer sees the report. This is a one-person project, so expect a first reply within a week.

Include what you ran, what happened, and the take's `result.json` if there is one. Check it for private data first.

## What counts

Poof runs inside coding agents, on other people's machines and code. These are in scope:

- Text in `skills/poof/SKILL.md` that could lead an agent to run, upload or reveal something the person did not ask for
- The recorder (`skills/poof/scripts/poof.mjs`) running commands it should not, or writing outside the project's
  `.poof/` folder and `~/.cache/poof`
- A take, PR comment or upload that leaks secrets, tokens or files the person did not choose to share
- Anything that lets a take pass when the claim did not hold

Bugs in the apps a take records are not Poof's to fix. Report them to that app.

## What Poof already does

- Nothing is uploaded unless the person asks. The skill warns about secrets and real user data on camera first.
- The recorder installs one dependency, Playwright, at an exact version, into `~/.cache/poof`. Playwright 1.66.1 runs no
  install scripts.
- `--serve` runs only the command the person or their agent passes, and the recorder stops what it started.

## Supported versions

Only the latest commit on `main` is supported. `npx skills add` and the Claude Code plugin install from it.
