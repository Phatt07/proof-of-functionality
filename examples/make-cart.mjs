// node examples/make-cart.mjs <new folder>
// Makes a small git repo: main has a working cart, and the branch add-coupon adds a feature that has a bug in it.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const target = process.argv[2] && resolve(process.argv[2]);
if (!target || existsSync(target)) {
  console.error(target ? `${target} already exists; pick a new folder.` : "Usage: node examples/make-cart.mjs <new folder>");
  process.exit(1);
}
const cart = join(dirname(fileURLToPath(import.meta.url)), "cart");
const git = (...args) => execFileSync("git", ["-c", "user.name=Corner Shop", "-c", "user.email=shop@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: target, stdio: "ignore" });

cpSync(join(cart, "base"), target, { recursive: true });
git("init", "-b", "main");
git("add", ".");
git("commit", "-m", "Cart with quantities");
git("switch", "-c", "add-coupon");
cpSync(join(cart, "feature"), target, { recursive: true });
git("add", ".");
git("commit", "-m", "Add coupon codes: SAVE10 takes 10% off the cart");
console.log(`Made ${target}, on branch add-coupon.`);
