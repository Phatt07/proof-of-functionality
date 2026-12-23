import assert from "node:assert/strict";
import { test } from "node:test";
import { money, percentOff, subtotal, total } from "./public/cart.js";

test("subtotal multiplies by quantity", () => assert.equal(subtotal(3), 3600));
test("money formats cents", () => assert.equal(money(1200), "$12.00"));
test("SAVE10 takes 10% off", () => assert.equal(total(1, percentOff("SAVE10")), 1080));
test("the coupon follows the quantity", () => assert.equal(total(3, percentOff("SAVE10")), 3240));
test("an unknown code takes nothing off", () => assert.equal(total(1, percentOff("NOPE")), 1200));
