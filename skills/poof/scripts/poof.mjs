#!/usr/bin/env node
// poof: record a feature working (or not) in a real browser, and say which.
//
//   poof.mjs setup                                   install Playwright + Chromium into ~/.cache/poof
//   poof.mjs record <take.mjs> [--serve "cmd"]       record one take
//   poof.mjs keep <take.mjs>                         save the check that just held in poof/, to commit with the code
//   poof.mjs replay [name...] [--serve "cmd"]        film the kept checks again, to see if a later change broke one
//   poof.mjs post <take.mjs> [--yes]                 preview (or, with --yes, upload) the proof as a PR comment
//
// Exit codes: 0 the claim held (for replay, every one) · 1 a claim failed on camera · 2 nothing was proven (setup, server or script
// problem) · 3 out of takes.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const PLAYWRIGHT = "1.66.1";
const HOME = process.env.POOF_HOME ?? join(homedir(), ".cache", "poof");
const PW_DIR = join(HOME, `playwright-${PLAYWRIGHT}`);
const PW = join(PW_DIR, "node_modules", "playwright");
const MB = 1024 * 1024;

class Stop extends Error {
  constructor(message, code = 2) { super(message); this.code = code; }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const plain = (s) => String(s).replace(/\x1b\[[0-9;]*m/g, "").replaceAll(homedir(), "~");
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "step";
const sha = (data) => createHash("sha256").update(data).digest("hex").slice(0, 12);
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const run = (cmd, args) => {
  const r = spawnSync(cmd, args, { encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : null;
};

// The lines of a Playwright error that matter on screen: what was expected, what was there.
function reason(error) {
  const lines = plain(error?.message ?? error).split("\n").map((l) => l.trim()).filter(Boolean);
  const cause = lines.slice(1).find((l) => l.startsWith("Error: "));
  if (cause) return cause.slice(7);
  const { expected, actual } = error?.matcherResult ?? {};
  if (Array.isArray(expected) && Array.isArray(actual)) {
    return `Expected: ${expected.join(", ") || "nothing"}  ·  Received: ${actual.join(", ") || "nothing"}`;
  }
  const pair = ["Expected", "Received"].map((k) => lines.find((l) => l.startsWith(k))).filter(Boolean);
  return pair.length ? pair.join("  ·  ").replace(/\s{3,}/g, "  ") : lines[0] ?? "unknown error";
}

function setup() {
  mkdirSync(PW_DIR, { recursive: true });
  writeFileSync(join(PW_DIR, "package.json"), '{"private":true}\n');
  const opts = { cwd: PW_DIR, stdio: "inherit" };
  execFileSync("npm", ["install", "--no-audit", "--no-fund", `playwright@${PLAYWRIGHT}`], { ...opts, shell: process.platform === "win32" });
  execFileSync(process.execPath, [join(PW, "cli.js"), "install", "--only-shell", "chromium"], opts);
  console.log(`\npoof is ready. Playwright ${PLAYWRIGHT} is in ${plain(PW_DIR)}; your project was not touched.`);
}

async function loadPlaywright() {
  if (!existsSync(join(PW, "test.mjs"))) throw new Stop("Playwright is not installed yet. Run: poof.mjs setup");
  return import(pathToFileURL(join(PW, "test.mjs")).href);
}

const responds = (url) => fetch(url, { signal: AbortSignal.timeout(2000), redirect: "manual" }).then(() => true, () => false);

async function serve(cmd, url, logFile) {
  // A server left over from another branch would be recorded as if it were this one.
  if (await responds(url)) throw new Stop(`${url} is already answering. Stop that server, or drop --serve to record it on purpose.`);
  const log = openSync(logFile, "w");
  const win = process.platform === "win32";
  const child = spawn(cmd, { shell: true, detached: !win, stdio: ["ignore", log, log] });
  let exited = false;
  child.on("exit", () => (exited = true));
  const stop = () => {
    if (win) spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"]);
    else try { process.kill(-child.pid, "SIGTERM"); } catch { /* already gone */ }
  };
  for (const end = Date.now() + 60_000; Date.now() < end; await sleep(200)) {
    if (await responds(url)) return stop;
    if (exited) break;
  }
  stop();
  throw new Stop(`"${cmd}" ${exited ? "exited" : "did not answer"} before ${url} was up. Its output:\n${plain(readFileSync(logFile, "utf8")).slice(-1500)}`);
}

// Everything about one named proof lives in .poof/<name>/take-N. The folder ignores itself, so git never sees it.
const nameOf = (takeFile) => basename(takeFile).replace(/(\.take)?\.[^.]+$/, "");
function proofDir(takeFile) {
  const root = resolve(".poof");
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, ".gitignore"), "*\n");
  return join(root, nameOf(takeFile));
}
// Checks that held once and are committed with the code, so a later change can be held to them.
const KEPT = "poof";
const readTakes = (dir) => !existsSync(dir) ? [] : readdirSync(dir)
  .map((d) => /^take-(\d+)$/.exec(d)).filter(Boolean).map((m) => +m[1]).sort((a, b) => a - b)
  .filter((n) => existsSync(join(dir, `take-${n}`, "result.json")))
  .map((n) => JSON.parse(readFileSync(join(dir, `take-${n}`, "result.json"), "utf8")));

const git = () => {
  const commit = run("git", ["rev-parse", "HEAD"]);
  return { commit, dirty: commit ? run("git", ["status", "--porcelain"]) !== "" : false };
};

// Counts checks, and keeps hold of any the script forgot to await so that a late failure is never lost.
function watchExpect(expect) {
  const seen = { checks: 0, pending: [] };
  const wrap = (matchers) => new Proxy(matchers, {
    get(target, key) {
      const value = target[key];
      if (typeof value !== "function") return value && typeof value === "object" ? wrap(value) : value;
      return (...args) => {
        seen.checks++;
        const result = value.apply(target, args);
        if (typeof result?.then === "function") { result.then(() => {}, () => {}); seen.pending.push(result); }
        return result;
      };
    },
  });
  const watched = (...args) => wrap(expect(...args));
  watched.poll = (...args) => wrap(expect.poll(...args));
  return { expect: watched, seen };
}

// Captions are drawn in the page, so they have to survive the page: styles go through CSSOM because a strict
// Content-Security-Policy blocks inline ones, the popover puts them above open dialogs, and the closed shadow root
// keeps their text out of the app's own locators.
function drawCaption({ kind, color, label, text }) {
  document.querySelector("poof-caption")?.remove();
  if (!kind) return;
  const el = (tag, css, content = "") => {
    const e = document.createElement(tag);
    e.style.cssText = css;
    e.textContent = content;
    return e;
  };
  const font = "font:500 18px/1.4 system-ui,sans-serif;color:#fff;";
  const host = el("poof-caption", "all:initial;position:fixed;inset:0;width:100%;height:100%;border:0;margin:0;padding:0;background:none;overflow:hidden;pointer-events:none;z-index:2147483647");
  host.setAttribute("aria-hidden", "true");
  const box = kind === "title"
    ? el("div", `${font}position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:min(640px,80vw);padding:28px 32px;border-radius:14px;background:#0b1020f2;text-align:center;box-sizing:border-box`)
    : el("div", `${font}position:absolute;left:0;right:0;bottom:0;padding:14px 20px;background:#0b1020f2;display:flex;gap:14px;align-items:center;border-top:4px solid ${color}`);
  if (kind === "title") box.append(el("div", "font-size:26px;font-weight:700", text), el("div", "margin-top:10px;opacity:.75", label));
  else box.append(el("span", `background:${color};font-weight:700;border-radius:6px;padding:2px 10px;white-space:nowrap`, label), el("span", "", text));
  host.attachShadow({ mode: "closed" }).append(box);
  document.documentElement.append(host);
  if (host.showPopover) { host.popover = "manual"; host.showPopover(); }
}
const [BLUE, GREEN, RED] = ["#2563eb", "#15803d", "#b91c1c"];

// Frames come out of the finished video, not the live page, so looking at them is looking at the proof itself.
async function extractFrames(browser, video, marks, dir) {
  mkdirSync(dir, { recursive: true });
  const page = await browser.newPage();
  await page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const v = (window.v = document.createElement("video"));
    v.muted = true;
    v.src = URL.createObjectURL(new Blob([bytes], { type: "video/webm" }));
    await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error("the video does not play")); });
  }, readFileSync(video).toString("base64"));
  const files = [];
  for (const [i, { at, name }] of marks.entries()) {
    const png = await page.evaluate(async (t) => {
      const v = window.v;
      await new Promise((res) => { v.onseeked = res; v.currentTime = Math.min(t, Math.max(0, v.duration - 0.05)); });
      const c = Object.assign(document.createElement("canvas"), { width: v.videoWidth, height: v.videoHeight });
      c.getContext("2d").drawImage(v, 0, 0);
      return c.toDataURL("image/png").split(",")[1];
    }, at);
    const file = join(dir, `${String(i + 1).padStart(2, "0")}-${name}.png`);
    writeFileSync(file, Buffer.from(png, "base64"));
    files.push(relative(process.cwd(), file));
  }
  const seconds = await page.evaluate(() => window.v.duration);
  await page.close();
  return { files, seconds };
}

async function loadTake(takeFile, { devices }) {
  const { claim, url, device, context = {}, default: flow } = await import(`${pathToFileURL(resolve(takeFile)).href}?take=${Date.now()}`);
  if (!claim || !url || typeof flow !== "function") throw new Stop("A take script needs: export const claim, export const url, export default async ({ page, step, expect }) => {}");
  if (device && !devices[device]) throw new Stop(`Unknown device "${device}". Use a Playwright device name such as "iPhone 15".`);
  return { claim, url, device, context, flow };
}

async function record(takeFile, opts) {
  if (!takeFile || !existsSync(takeFile)) throw new Stop(`No take script at ${takeFile ?? "(missing argument)"}`);
  const dir = proofDir(takeFile);
  const earlier = readTakes(dir);
  const number = (earlier.at(-1)?.take ?? 0) + 1;
  const max = Number(opts.max);
  if (number > max) throw new Stop(`${plural(max, "take")} used and still not settled. Stop here and report what is broken.\nTo start over on purpose, delete ${relative(process.cwd(), dir)}.`, 3);

  const playwright = await loadPlaywright();
  const script = await loadTake(takeFile, playwright);
  const out = join(dir, `take-${number}`);
  mkdirSync(out, { recursive: true });
  const stopServer = opts.serve ? await serve(opts.serve, script.url, join(out, "server.log")) : null;
  try {
    const result = await film(playwright, takeFile, script, out, `Take ${number}`, (source) => ({
      take: number, max, scriptChanged: earlier.length > 0 && earlier.at(-1).script !== source,
    }));
    report(result, `take ${number} of ${max}`);
    return result.verdict === "pass" ? 0 : 1;
  } finally { stopServer?.(); }
}

// Films one script against a running app and writes the video, frames and result.json to `out`.
async function film({ chromium, devices, expect: rawExpect }, takeFile, script, out, label, extra) {
  const { claim, url, device, context: contextOptions, flow } = script;
  if (!(await responds(url))) throw new Stop(`Nothing is answering at ${url}. Start the app, or pass --serve "your dev command".`);
  const code = git();
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, ...devices[device], ...contextOptions });
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    const problems = [], warnings = [];
    page.on("pageerror", (e) => problems.push(`Uncaught exception: ${reason(e)}`));
    page.on("response", (r) => r.status() >= 500 && problems.push(`HTTP ${r.status()} from ${new URL(r.url()).pathname}`));
    page.on("console", (m) => m.type() === "error" && warnings.push(plain(m.text())));

    const { expect, seen } = watchExpect(rawExpect);
    const steps = [], marks = [];
    const video = join(out, "take.webm");
    await page.goto(url);
    await page.screencast.start({ path: video, size: page.viewportSize() });
    const started = Date.now();
    let showing = {};
    const show = (next) => { showing = next; return page.evaluate(drawCaption, showing).catch(() => {}); };
    page.on("domcontentloaded", () => show(showing)); // a new document starts without it
    const hold = async (color, label, text, name, ms) => {
      await show({ kind: "bar", color, label, text });
      await sleep(ms);
      if (name) marks.push({ at: (Date.now() - started - ms / 3) / 1000, name });
    };
    const version = code.commit ? ` · ${code.commit.slice(0, 7)}${code.dirty ? " + uncommitted changes" : ""}` : "";
    await show({ kind: "title", label: `${label}${version}`, text: claim });
    await sleep(2300);
    await show({});
    // No action labels: Playwright's would print the value of every fill, passwords included.
    await page.screencast.showActions({ duration: 700, style: { title: "display:none" } });

    const step = async (name, body) => {
      const n = steps.length + 1, before = seen.checks;
      const result = { name, ok: false, checks: 0 };
      steps.push(result);
      await hold(BLUE, `Step ${n}`, name, null, 700);
      try {
        await body();
        await Promise.all(seen.pending.splice(0));
        result.ok = true;
      } catch (error) {
        result.error = reason(error);
        result.detail = plain(error?.message ?? error).slice(0, 2000);
      }
      result.checks = seen.checks - before;
      if (result.ok) await hold(GREEN, result.checks ? "Passed" : "Done", name, `${slug(name)}-ok`, 1000);
      else await hold(RED, "Failed", `${name}: ${result.error}`, `${slug(name)}-FAILED`, 2600);
      await show({});
      if (!result.ok) throw Object.assign(new Error(result.error), { inStep: true });
    };

    try {
      await flow({ page, context, step, expect, pause: sleep });
      await Promise.all(seen.pending.splice(0));
    } catch (error) {
      if (!error.inStep) problems.push(`Outside any step: ${reason(error)}`);
    }
    for (const s of steps) if (!s.ok) problems.unshift(`${s.name}: ${s.error}`);
    if (!seen.checks) problems.push("No expect() ran. A take with no checks proves nothing.");
    const verdict = problems.length ? "fail" : "pass";
    const summary = verdict === "pass" ? `${plural(steps.length, "step")}, ${plural(seen.checks, "check")}` : problems[0];
    await hold(verdict === "pass" ? GREEN : RED, verdict === "pass" ? "Claim held" : "Claim failed", summary, `verdict-${verdict}`, 1800);
    await page.screencast.stop();
    await context.close();

    const { files: frames, seconds } = await extractFrames(browser, video, marks, join(out, "frames"));
    const source = readFileSync(takeFile);
    copyFileSync(takeFile, join(out, "script.mjs"));
    const result = {
      ...extra(sha(source)), verdict, claim, url, device: device ?? null, commit: code.commit, dirty: code.dirty,
      checks: seen.checks, steps, problems, warnings: [...new Set(warnings)].slice(0, 20),
      script: sha(source),
      video: relative(process.cwd(), video), videoHash: sha(readFileSync(video)), seconds: +seconds.toFixed(1), frames,
      recordedAt: new Date().toISOString(),
    };
    writeFileSync(join(out, "result.json"), JSON.stringify(result, null, 2) + "\n");

    return result;
  } finally { await browser.close(); }
}

function report({ verdict, claim, steps, problems, warnings, scriptChanged, video, seconds, frames }, which) {
  console.log(`\n${verdict === "pass" ? "CLAIM HELD" : "CLAIM FAILED"}  ${which}  ·  ${claim}`);
  for (const s of steps) console.log(`  ${s.ok ? "ok  " : "FAIL"} ${s.name}${s.ok ? (s.checks ? "" : "  (no checks in this step)") : `\n${s.detail.split("\nCall log:")[0].trim().replace(/^/gm, "       ")}`}`);
  for (const p of problems) if (!steps.some((s) => p.startsWith(`${s.name}: `))) console.log(`  FAIL ${p}`);
  for (const w of warnings) console.log(`  warn console error: ${w}`);
  if (scriptChanged) console.log("  note the take script changed since the last take; the PR comment will say so");
  console.log(`\nVideo   ${video} (${seconds}s)\nFrames  look at every one before trusting the verdict:`);
  for (const f of frames) console.log(`  ${f}`);
}

// Saves the script that was filmed, not whatever the file says now, so an unproven edit cannot slip in.
function keep(takeFile) {
  if (!takeFile) throw new Stop("Usage: poof.mjs keep <take.mjs>");
  const dir = proofDir(takeFile), last = readTakes(dir).at(-1);
  if (!last) throw new Stop("Nothing recorded yet. Only a check that held on camera can be kept.");
  if (last.verdict !== "pass") throw new Stop(`Take ${last.take} failed. Only a check that held on camera can be kept.`);
  const source = readFileSync(join(dir, `take-${last.take}`, "script.mjs"));
  if (sha(source) !== last.script) throw new Stop("The saved script is not the one that was filmed. Record again.");
  const file = join(KEPT, `${nameOf(takeFile)}.mjs`);
  const before = existsSync(file) ? sha(readFileSync(file)) : null;
  mkdirSync(KEPT, { recursive: true });
  writeFileSync(file, source);
  console.log(before === last.script ? `Already kept  ${file}` : `Kept    ${file}  ·  ${last.claim}`);
  if (before && before !== last.script) console.log("  note this replaced an older check with the same name. Look at the diff: it must not prove less than before.");
  console.log("Commit it with the code, after reading it for passwords, tokens and real people's data. Then: poof.mjs replay");
  return 0;
}

async function replay(names, opts) {
  const all = existsSync(KEPT) ? readdirSync(KEPT).filter((f) => f.endsWith(".mjs")).sort().map(nameOf) : [];
  if (!all.length) throw new Stop(`No kept checks in ${KEPT}/. Record one that holds, then: poof.mjs keep <take.mjs>`);
  const unknown = names.map(nameOf).filter((n) => !all.includes(n));
  if (unknown.length) throw new Stop(`No kept check named ${unknown.join(", ")}. There is: ${all.join(", ")}`);
  const playwright = await loadPlaywright();
  // One unusable check must not hide what the others show, so its reason is reported in its own row.
  const checks = [];
  for (const name of names.length ? [...new Set(names.map(nameOf))] : all) {
    const file = join(KEPT, `${name}.mjs`), out = join(proofDir("_replay"), name);
    rmSync(out, { recursive: true, force: true }); // only the latest replay is kept
    mkdirSync(out, { recursive: true });
    const check = { name, file, out };
    try { check.script = await loadTake(file, playwright); } catch (error) { check.unproven = reason(error); }
    checks.push(check);
  }
  const first = checks.find((c) => c.script);
  const stopServer = opts.serve && first ? await serve(opts.serve, first.script.url, join(first.out, "server.log")) : null;
  try {
    for (const c of checks) {
      if (!c.script) continue;
      try { c.result = await film(playwright, c.file, c.script, c.out, "Replay", () => ({ replay: true })); } catch (error) { c.unproven = reason(error); }
    }
  } finally { stopServer?.(); }

  const broke = checks.filter((c) => c.result?.verdict === "fail"), unproven = checks.filter((c) => c.unproven);
  for (const { result } of broke) report(result, "replay");
  const bad = [broke.length && `${broke.length} broke`, unproven.length && `${unproven.length} could not run`].filter(Boolean).join(", ");
  console.log(`\n${bad ? `REPLAY FAILED  ${bad}, of ${plural(checks.length, "kept check")}` : `ALL HELD  ${plural(checks.length, "kept check")}`}`);
  for (const c of checks) {
    console.log(`  ${c.unproven ? "??   " : c.result.verdict === "pass" ? "held " : "BROKE"} ${c.name}  ·  ${c.script?.claim ?? c.file}`);
    if (c.unproven) console.log(`        ${c.unproven}`);
    else console.log(`        ${c.result.verdict === "pass" ? "" : `${c.result.problems[0]}\n        `}${c.result.video}`);
  }
  return broke.length ? 1 : unproven.length ? 2 : 0;
}

function comment(takes) {
  const last = takes.at(-1);
  const held = last.verdict === "pass";
  const changed = takes.filter((t) => t.scriptChanged).map((t) => t.take);
  return [
    `### ${held ? "✅" : "❌"} Proof of functionality: ${held ? "claim held" : "claim did NOT hold"}`,
    `> ${last.claim}`,
    "![](take.webm)",
    "| Take | Commit | Result |\n| --- | --- | --- |\n" + takes.map((t) =>
      `| ${t.take} | ${t.commit?.slice(0, 7)}${t.dirty ? " + uncommitted" : ""} | ${t.verdict === "pass" ? `held: ${plural(t.steps.length, "step")}, ${plural(t.checks, "check")}` : `failed: ${t.problems[0].replace(/[|\n]/g, " ")}`} |`).join("\n"),
    changed.length ? `⚠️ The take script changed before take ${changed.join(", ")}. Check that the claim was not weakened.` : "",
    last.warnings.length ? `Console errors during the take: ${last.warnings.length}.` : "",
    `<sub>Recorded locally${last.device ? ` as ${last.device}` : ""} in Chromium with [poof](https://github.com/Phatt07/proof-of-functionality). It shows this flow worked once on one machine; it is not a test suite.</sub>`,
  ].filter(Boolean).join("\n\n") + "\n";
}

function post(takeFile, { yes }) {
  if (!takeFile) throw new Stop("Usage: poof.mjs post <take.mjs> [--yes]");
  const dir = proofDir(takeFile), takes = readTakes(dir), last = takes.at(-1);
  if (!last) throw new Stop("Nothing recorded yet.");
  const out = join(dir, `take-${last.take}`), video = join(out, "take.webm");
  if (sha(readFileSync(video)) !== last.videoHash) throw new Stop("take.webm is not the file that was recorded. Record again.");
  if (!run("gh", ["pr", "comment", "--help"])?.includes("--attach")) throw new Stop("Attaching video needs GitHub CLI 2.99 or newer (gh --version). Or drag take.webm into the PR comment box in a browser.");
  const pr = JSON.parse(run("gh", ["pr", "view", "--json", "number,url,headRefOid"]) ?? "null");
  if (!pr) throw new Stop("No pull request found for this branch. Open one first.");
  if (last.dirty) throw new Stop("The last take was recorded with uncommitted changes, so it does not prove what is in the PR. Commit, then record again.");
  if (last.commit !== pr.headRefOid) throw new Stop(`The last take shows ${last.commit?.slice(0, 7)} but the PR is at ${pr.headRefOid.slice(0, 7)}. Push, or record again.`);
  const size = statSync(video).size / MB;
  if (size > 100) throw new Stop(`take.webm is ${size.toFixed(0)} MB; GitHub allows 100 MB at most. Record a shorter flow.`);
  const body = join(out, "comment.md");
  writeFileSync(body, comment(takes));
  const visibility = (run("gh", ["repo", "view", "--json", "visibility", "-q", ".visibility"]) ?? "unknown").toLowerCase();
  console.log(readFileSync(body, "utf8"));
  console.log(`---\nPR          ${pr.url}\nVideo       ${last.video} (${size.toFixed(1)} MB)\nVisibility  ${visibility}${visibility === "public" ? ": ANYONE will be able to watch this" : ""}`);
  if (size > 10) console.log("Warning     over 10 MB, which GitHub refuses on free plans");
  if (!yes) {
    console.log("\nNothing was uploaded. Look at every frame first: no tokens, no real names, emails or customer data.\nThen run the same command with --yes.");
    return 0;
  }
  const r = spawnSync("gh", ["pr", "comment", String(pr.number), "--body-file", body, "--attach", video], { encoding: "utf8" });
  if (r.status !== 0) throw new Stop(`GitHub did not take the comment:\n${r.stderr}`);
  console.log(`\nPosted      ${r.stdout.trim()}`);
  return 0;
}

const USAGE = 'Usage: poof.mjs setup | record <take.mjs> [--serve "cmd"] [--max 5] | keep <take.mjs> | replay [name...] [--serve "cmd"] | post <take.mjs> [--yes]';
try {
  const { values, positionals: [command, file, ...more] } = parseArgs({
    allowPositionals: true,
    options: { serve: { type: "string" }, max: { type: "string", default: "5" }, yes: { type: "boolean", default: false }, help: { type: "boolean", short: "h" } },
  });
  if (values.help) console.log(USAGE);
  else if (command === "setup") setup();
  else if (command === "record") process.exitCode = await record(file, values);
  else if (command === "keep") process.exitCode = keep(file);
  else if (command === "replay") process.exitCode = await replay(file ? [file, ...more] : [], values);
  else if (command === "post") process.exitCode = post(file, values);
  else throw new Stop(USAGE);
} catch (error) {
  const badFlag = String(error.code).startsWith("ERR_PARSE_ARGS");
  console.error(error instanceof Stop ? `poof: ${error.message}` : badFlag ? `poof: ${error.message}\n${USAGE}` : error);
  process.exitCode = error.code > 0 ? error.code : 2;
}
