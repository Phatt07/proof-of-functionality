# Proof of Functionality

**PoF, pronounced "poof".** A skill for coding agents that records your PR working, fixes what the video shows broken,
and records again until it is clean. Works with Claude Code, and with other agents that read
[Agent Skills](https://agentskills.io), such as Codex, Cursor, Copilot and Gemini CLI.

**[Install it](#quick-start)** · [Try it on a sample app](#try-it-on-the-sample-app) · [How it works](#how-the-loop-works)

[![The opening of the Poof keynote: "It works." Says who? Show me. Proof of Functionality. poof.](docs/keynote.webp)](docs/keynote.mp4?raw=true)

**[Download the 55-second keynote](docs/keynote.mp4?raw=true)**, with sound (9 MB). *The bug and both takes in it are real recordings of a
small demo app with a made-up family. The pull request comment is a recreation.*

## Why

![Two takes of a cart. In the first the coupon is lost when the quantity changes, and the take fails. In the second it holds.](docs/demo.gif)

*A real run, sped up 1.5×. Take 1 fails: the coupon disappears when a second bag is added. Take 2, after the fix, holds.
[See the pull request](https://github.com/Phatt07/proof-of-functionality/pull/1) or
[the final video](docs/demo.webm?raw=true).*

All five unit tests passed before the first take. The discount math was right. The screen was wrong.

Coding agents say "done" when the tests pass, and then you check out the branch to find out. Poof makes the agent
use the feature in a real browser first, on camera, and hand you a 15-second video instead of a promise.

## On four more apps

The final takes from four everyday apps, sped up 1.5×. The apps are real; the names, addresses and jobs in them are made up.

**A crew schedule.** The claim: when one crew runs two days late, every crew after it moves two days, and nobody before
it does.

![A drywall crew reports two days late. The five jobs after it move, and the finish date goes from January 15 to January 19.](docs/crew-schedule.webp)

| A wall typed 6 inches short is caught | A double portion doubles the grocery list | A shopping trip updates the pantry |
| :---: | :---: | :---: |
| <img src="docs/basement-measure.webp" width="240" alt="Six basement walls are measured on a phone. The last is 6 inches short, the app says so, and fixing it clears the warning."> | <img src="docs/meal-planner.webp" width="240" alt="A taco dinner is set to a double portion. Its calories double, and the grocery list asks for 240 grams of beef."> | <img src="docs/pantry-trip.webp" width="240" alt="A shopping trip on a phone lists what is still needed this month. Rice and oats are ticked, stay ticked after a reload, and are added to the pantry counts."> |

## Quick start

You need a coding agent, Node 20+, git, and a web app that runs locally.

### Claude Code

```
/plugin marketplace add Phatt07/proof-of-functionality
/plugin install poof@proof-of-functionality
```

If a session was already open, run `/reload-plugins` or start a new one. Then, on a branch with a feature in it:

```
/poof:poof
```

Claude Code puts the plugin's name in front of the skill's, which is why it says poof twice. You can also just ask:
`use poof to prove this works`.

### Codex, Cursor, Copilot, Gemini CLI, OpenCode and others

These read skills from `.agents/skills` in your project, or `~/.agents/skills` for all of them. From your project's root:

```bash
git clone https://github.com/Phatt07/proof-of-functionality.git ../proof-of-functionality
mkdir -p .agents/skills
cp -R ../proof-of-functionality/skills/poof .agents/skills/
```

Commit that folder, or poof will see uncommitted files and refuse to post a take. To keep it out of the project, use
`~/.agents/skills` instead.

Then tell the agent: `Use the poof skill on this branch.` In Codex you can also type `$poof`.

The skill and recorder are the same for every agent. So far the full loop has only been run with Claude models, so if
you try another one, [tell us how it went](https://github.com/Phatt07/proof-of-functionality/issues). The agent should
be able to view images. If it can't, it is told to say so and leave the watching to you.

### Using it

Add what to prove if you want to steer it: `/poof:poof the coupon survives a page reload`. The first run downloads Playwright
and Chromium into `~/.cache/poof`. Nothing is added to your project's dependencies.

To make it a habit, put a line like this in your project's `AGENTS.md` or `CLAUDE.md`:

```
Before marking a PR that changes the UI as ready, use the poof skill and report the verdict.
```

### Try it on the sample app

The repo has a tiny cart with a bug planted in its newest feature.

```bash
git clone https://github.com/Phatt07/proof-of-functionality.git
cd proof-of-functionality
npm run setup
node examples/make-cart.mjs ../poof-cart
```

Open your agent in `../poof-cart` and have it use poof. Or run the recorder by hand, no agent involved:

```bash
cd ../poof-cart
node ../proof-of-functionality/skills/poof/scripts/poof.mjs record ../proof-of-functionality/examples/cart/coupon.take.mjs --serve "npm run dev"
```

It prints `CLAIM FAILED`, and the video is in `.poof/coupon/take-1/`.

## How the loop works

1. **Claim.** The agent reads the diff and writes one sentence a user could check.
2. **Record.** It writes a short Playwright script and records it. Each step is captioned, with the check's result.
3. **Look.** It opens frames cut from the finished video, so a passing check on a broken-looking page gets caught.
4. **Fix.** If the app is wrong, it fixes the app and records again.
5. **Stop.** It ends on a clean take, or after 5 takes with a report of what is still broken.
6. **Replay.** If you kept checks from earlier work, it films those again too, in case this change broke one.

The recorder, not the agent, decides pass or fail. Some things it will not let slide:

- A take with no checks fails. So does a check the script forgot to wait for.
- An uncaught exception or a 5xx response fails the take, even when every check held.
- It refuses to start if something is already answering on the app's address, so it cannot film another branch.
- It records which commit was filmed, and will not post a take that does not match the PR.
- If the script changed between takes, the PR comment says so. That is how a weakened check would show up.

## Keeping what you proved

A clean take proves the feature works today. Keep its script, and the next change has to prove it still does:

```bash
poof.mjs keep .poof/coupon.mjs              # saves it as poof/coupon.mjs; commit it with the code
poof.mjs replay --serve "npm run dev"       # films every kept check again
```

Your agent runs these for you (`poof.mjs` is the recorder in the skill's `scripts` folder). A replay lists what held and
what broke, with a video of each. It never edits a kept check. Changing one shows up in your diff like any other code.

Kept scripts are committed, so read them for passwords, tokens and real data first. Replays run one after another at
video speed, about 10 to 20 seconds each, so keep the few that matter most.

## A take script

The agent writes these, but they are easy to write yourself:

```js
export const claim = "SAVE10 takes 10% off the cart";
export const url = "http://localhost:3000/cart";
// export const device = "iPhone 15";

export default async ({ page, step, expect }) => {
  await step("SAVE10 brings $12.00 to $10.80", async () => {
    await page.getByLabel("Coupon").fill("SAVE10");
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page.getByLabel("Total")).toHaveText("$10.80");
  });
};
```

`page` and `expect` are plain [Playwright](https://playwright.dev/docs/writing-tests).

## Putting the proof on a PR

Nothing is uploaded unless you ask. Saying "post it" (or `/poof:poof --post`) adds a comment with the video and
every take's result. Without `--yes`, the `post` command only shows a preview.

> [!WARNING]
> A video shows everything on the page. Record with test data, and look at the frames for tokens, names, emails and
> customer data before uploading. On a public repo anyone can watch it.

Posting uses `gh pr comment --attach`, so it needs [GitHub CLI](https://cli.github.com) 2.99 or newer and push access to
the repo. Otherwise, drag `take.webm` into the PR's comment box. GitHub's limit is 10 MB per video on free plans and
100 MB on paid ones; the 12-second cart take above is 0.4 MB.

## Limits

- **Web apps only**, recorded in Chromium. No native apps, command-line tools or APIs.
- **It is not a test suite.** A video shows one path working once, on one machine, and kept checks run only when you or
  your agent replay them. Keep your tests.
- **The agent writes its own script.** The safeguards above make cheating visible, not impossible. Watch the video.
- **You bring the test data.** For pages behind a login, the take script can load a Playwright `storageState`.
- **Only the main tab is filmed.** A check can look at a pop-up or new tab, but the video will not show it.
- **No narration.** Captions only.
- The videos are WebM (VP9). Current Chrome, Edge and Firefox play it; other players may not.

## Similar projects

This is a busy idea, and these may suit you better:

- [ProofShot](https://github.com/AmElmo/proofshot) works with any coding agent and bundles video, logs and a viewer.
- [proof-skill](https://github.com/AntonioSanFer/proof-skill) also makes polished demo videos with zoom and framing.
- [pr-proof](https://github.com/grixu/cc-toolkit) covers narrated video, screenshots, terminal and API transcripts.

Poof is narrower. It is built around the fix-and-record-again loop, a verdict the agent does not get to write, and
needing nothing beyond Node (no ffmpeg).

Claude Code's built-in `/verify` also runs your app to check a change. Use that when you want the check and not a video.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). MIT licensed.
