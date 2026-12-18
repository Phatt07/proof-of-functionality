import { money, subtotal } from "./cart.js";

const $ = (id) => document.getElementById(id);
let qty = 1;

function setQuantity(next) {
  qty = Math.max(1, next);
  $("qty").textContent = qty;
  $("total").textContent = money(subtotal(qty));
}

$("more").addEventListener("click", () => setQuantity(qty + 1));
$("less").addEventListener("click", () => setQuantity(qty - 1));
