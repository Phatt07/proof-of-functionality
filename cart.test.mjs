import assert from "node:assert/strict";
import { test } from "node:test";
import { money, subtotal } from "./public/cart.js";

test("subtotal multiplies by quantity", () => assert.equal(subtotal(3), 3600));
test("money formats cents", () => assert.equal(money(1200), "$12.00"));
