import { money, percentOff, subtotal, total } from "./cart.js";

const $ = (id) => document.getElementById(id);
let qty = 1;
let percent = 0;

function setQuantity(next) {
  qty = Math.max(1, next);
  $("qty").textContent = qty;
  $("total").textContent = money(subtotal(qty));
}

$("more").addEventListener("click", () => setQuantity(qty + 1));
$("less").addEventListener("click", () => setQuantity(qty - 1));

$("coupon-form").addEventListener("submit", (event) => {
  event.preventDefault();
  percent = percentOff($("coupon").value);
  $("message").textContent = percent ? `${percent}% off applied` : "That code is not valid";
  $("total").textContent = money(total(qty, percent));
});
