// Runs the real recorder against the sample cart. Needs `npm run setup` first. No network beyond that.
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { after, before, test } from "node:test";

const ROOT = resolve(import.meta.dirname ?? ".", "..");
const POOF = join(ROOT, "skills", "poof", "scripts", "poof.mjs");
const PORT = 4391;
const URL_ = `http://localhost:${PORT}`;
const box = mkdtempSync(join(tmpdir(), "poof-test-"));
const repo = join(box, "cart");
const bin = join(box, "bin");
const env = { ...process.env, PORT: String(PORT), PATH: bin + delimiter + process.env.PATH };

const poof = (...args) => {
  const r = spawnSync(process.execPath, [POOF, ...args], { cwd: repo, env, encoding: "utf8" });
  return { code: r.status, out: r.stdout + r.stderr };
};
const record = (name, ...args) => poof("record", `.poof/${name}.mjs`, "--serve", "npm run dev", ...args);
const result = (name, n) => JSON.parse(readFileSync(join(repo, ".poof", name, `take-${n}`, "result.json"), "utf8"));
const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: repo, encoding: "utf8" }).trim();
const script = (name, body, claim = "test claim") => writeFileSync(join(repo, ".poof", `${name}.mjs`),
  `export const claim = ${JSON.stringify(claim)};\nexport const url = "${URL_}";\nexport default async ({ page, step, expect }) => {\n${body}\n};\n`);

before(() => {
  execFileSync(process.execPath, [join(ROOT, "examples", "make-cart.mjs"), repo]);
  mkdirSync(join(repo, ".poof"));
  writeFileSync(join(repo, ".poof", "coupon.mjs"), readFileSync(join(ROOT, "examples", "cart", "coupon.take.mjs"), "utf8").replace("http://localhost:4173", URL_));
});
after(() => rmSync(box, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));

test("the sample's own unit tests miss the planted bug", () => {
  const r = spawnSync(process.execPath, ["--test"], { cwd: repo, env: { ...env, NODE_TEST_CONTEXT: undefined }, encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout);
});

test("take 1 catches the bug, the fix lands, take 2 is clean", () => {
  const first = record("coupon");
  assert.equal(first.code, 1, first.out);
  const one = result("coupon", 1);
  assert.equal(one.verdict, "fail");
  assert.match(one.problems[0], /\$21\.60.*\$24\.00/);

  cpSync(join(ROOT, "examples", "cart", "fixed"), repo, { recursive: true });
  git("commit", "-am", "Keep the coupon when the quantity changes");
  const second = record("coupon");
  assert.equal(second.code, 0, second.out);
  const two = result("coupon", 2);
  assert.equal(two.verdict, "pass");
  assert.equal(two.commit, git("rev-parse", "HEAD"));
  assert.equal(two.dirty, false, "artifacts in .poof must not make the repo look dirty");
  assert.equal(two.scriptChanged, false);
  assert.equal(two.frames.length, 4);
  for (const f of [two.video, ...two.frames]) assert.ok(statSync(join(repo, f)).size > 5000, `${f} looks empty`);
});

test("a take with no checks fails", () => {
  script("nochecks", `await step("Look", async () => { await page.getByRole("heading").click(); });`);
  const r = record("nochecks");
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /proves nothing/);
});

test("a failing check that nobody awaited still fails the take", () => {
  script("forgot", `await step("Total", async () => { expect(page.getByLabel("Total")).toHaveText("$99.00", { timeout: 300 }); });`);
  const r = record("forgot");
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /\$99\.00/);
});

test("an uncaught exception in the page fails the take, even when every check held", () => {
  script("throws", `await step("Total", async () => { await expect(page.getByLabel("Total")).toHaveText("$12.00");
    await page.evaluate(() => { setTimeout(() => { throw new Error("kaboom"); }, 0); }); });`);
  const r = record("throws");
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /kaboom/);
});

test("it says when the script changed between takes, and stops at the limit", () => {
  script("nochecks", `await step("Total", async () => { await expect(page.getByLabel("Total")).toHaveText("$12.00"); });`);
  const second = record("nochecks", "--max", "2");
  assert.equal(second.code, 0, second.out);
  assert.equal(result("nochecks", 2).scriptChanged, true);
  const third = record("nochecks", "--max", "2");
  assert.equal(third.code, 3, third.out);
});

test("it refuses to record a server it did not start", async () => {
  const child = spawn(process.execPath, ["server.mjs"], { cwd: repo, env, stdio: ["ignore", "pipe", "ignore"] });
  try {
    await new Promise((r) => child.stdout.once("data", r));
    const r = record("coupon");
    assert.equal(r.code, 2, r.out);
    assert.match(r.out, /already answering/);
    assert.ok(!existsSync(join(repo, ".poof", "coupon", "take-3", "result.json")));
  } finally { child.kill(); }
});

test("posting previews by default, uploads only with --yes, and only for the PR's commit", { skip: process.platform === "win32" }, () => {
  mkdirSync(bin);
  const log = join(box, "gh.log");
  const fakeGh = (head) => {
    writeFileSync(join(bin, "gh"), `#!/bin/sh
case "$*" in
  "pr comment --help") echo "--attach file";;
  "pr view"*) echo '{"number":7,"url":"https://example.com/pr/7","headRefOid":"${head}"}';;
  "repo view"*) echo PUBLIC;;
  *) echo "$*" >> "${log}"; echo posted;;
esac
`);
    chmodSync(join(bin, "gh"), 0o755);
  };
  fakeGh("0".repeat(40));
  assert.match(poof("post", ".poof/coupon.mjs", "--yes").out, /but the PR is at/);

  fakeGh(git("rev-parse", "HEAD"));
  const preview = poof("post", ".poof/coupon.mjs");
  assert.equal(preview.code, 0, preview.out);
  assert.match(preview.out, /ANYONE will be able to watch/);
  assert.match(preview.out, /Nothing was uploaded/);
  assert.match(preview.out, /\| 1 \| .* failed: .*\n\| 2 \| .* held/);
  assert.ok(!existsSync(log), "a preview must not upload");

  assert.equal(poof("post", ".poof/coupon.mjs", "--yes").code, 0);
  assert.match(readFileSync(log, "utf8"), /^pr comment 7 --body-file .*comment\.md --attach .*take\.webm$/m);
});
