---
name: poof
description: Proof of functionality. Runs the feature in this branch or PR in a real browser, records a captioned demo video with Playwright, fixes what the take shows broken, and re-records until the claim holds or the takes run out. Use when the user says poof, asks for a demo video or visual proof of a change, or asks to prove a PR works.
license: MIT
compatibility: Needs Node 20+ and git. Posting to a PR needs GitHub CLI 2.99+. Web apps only.
---

# Proof of functionality

Record the feature working. If the take shows it broken, fix the code and record again. Finish with a clean take or
an honest "it never got clean".

The user may say what to prove, name a PR number, or add `--post` (see step 7).

The recorder is `scripts/poof.mjs` in the folder that holds this file. Below, `poof.mjs` means
`node "<that folder>/scripts/poof.mjs"` with the full path filled in. Run it from the root of the user's repo.

## 1. Write the claim

Read the change: `gh pr diff <number>` if given a PR (its branch must be checked out), otherwise the diff against the
merge base with the default branch, plus uncommitted work. Read the PR description and the code around the diff too.

Write one sentence a user of the app could check: "SAVE10 takes 10% off, and stays applied when the quantity
changes". Say it to the user before recording. Derive it from what the change is **meant** to do, not from what the
code happens to do. Include the state next to the happy path, such as changing something afterwards or reloading,
because that is where features that pass their unit tests break.

If the change has nothing to see in a browser, say so and stop. Do not stage a video for it.

## 2. Write the take script

Save `.poof/<name>.mjs` (`.poof/` ignores itself in git):

```js
export const claim = "SAVE10 takes 10% off the cart, and stays applied when the quantity changes";
export const url = "http://localhost:3000/cart"; // where the recording starts
// export const device = "iPhone 15";            // any Playwright device name, for a phone-sized take

export default async ({ page, step, expect }) => {
  await step("SAVE10 brings $12.00 to $10.80", async () => {
    await page.getByLabel("Coupon").fill("SAVE10");
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page.getByLabel("Total")).toHaveText("$10.80");
  });
};
```

- `page` and `expect` are Playwright's. `context` and `pause(ms)` are also passed in.
- `export const context = {...}` sets Playwright context options, such as `storageState` for a signed-in take.
- Each step's name becomes a caption. Write it as the result a viewer should see. Aim for 2 to 6 steps.
- Give each step an `expect` on what the user sees, with the exact value. Work the value out yourself; do not copy it
  from the app's output.
- Native `confirm()` dialogs are dismissed unless the script says `page.once("dialog", (d) => d.accept())` first.
- Use test data only. Everything on the page ends up in the video. Never point a take at production.

## 3. Record

First time on a machine: `poof.mjs setup`. It downloads Playwright and Chromium into `~/.cache/poof`, not the project.

`poof.mjs record .poof/<name>.mjs --serve "<dev command>"` starts the app, records, and stops it. Leave out `--serve`
if the app is already running, and make sure it is running this branch's code.

| Exit | Meaning | Do |
| --- | --- | --- |
| 0 | Every check held | Step 4 |
| 1 | A step or check failed on camera | Step 4, then step 5. A wrong locator counts too, so read the markup before guessing one |
| 2 | Nothing was proven: no server, bad script, not set up | Fix that and run again. It does not use up a take |
| 3 | Out of takes (5 by default) | Step 6. Do not raise the limit or delete takes without asking |

## 4. Look at the take

Open **every** frame the recorder lists as an image, whatever the verdict. They are cut from the finished video. If you
cannot view images, do not claim you looked: say so in the report and ask the user to watch the video. Look for:

- the thing the caption says, actually visible: not blank, covered, cut off, or still loading
- anything broken that no check covers: overlapping text, wrong totals elsewhere, an error banner
- secrets or real people's data

A pass that looks wrong is a fail. Add a check for what you saw, then go to step 5.

## 5. Fix and go again

Decide from the frame and the error which of the two is wrong.

- **The app is wrong:** fix the cause in the app and run the repo's own tests. Add a test if the repo already has tests
  that can reach that code; if not, say so in the report and do not bring in a test framework. Commit on the current
  branch if the user lets you commit, because a take of uncommitted code cannot be posted. Then record again.
- **The script is wrong:** the frame shows the right result but a locator missed it. Fix the locator or the wait.

Never loosen an expected value, drop a step or narrow the claim to get a pass. If the claim itself was wrong, tell the
user and say why. The recorder notes when the script changed between takes, and the PR comment shows it.

## 6. Report

Lead with the verdict. Then: the claim, the path of the final video, what each failed take showed and what you changed,
and what the video does not cover. If it never got clean, say "the claim did not hold", what is still broken, and
where the last video is. Do not call it done.

## 7. Post to the PR, only if asked

Uploading is the user's decision. Without `--post` in the request or a clear yes, stop at step 6 and offer it.

1. Push the branch if the user has approved pushing. A PR must already exist, at the commit you recorded.
2. Run `poof.mjs post .poof/<name>.mjs`. It previews the comment and says who could watch the video. It uploads nothing.
3. If any frame shows a token, a real name, an email or customer data, do not upload. Record again with test data.
4. Run it again with `--yes`.

Posting needs push access to the repo. Without it, or with an older `gh`, tell the user to drag `take.webm` into the
PR comment box in a browser.
