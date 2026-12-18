export const PRICE_CENTS = 1200;

export const subtotal = (qty) => qty * PRICE_CENTS;

export const money = (cents) => `$${(cents / 100).toFixed(2)}`;

const COUPONS = { SAVE10: 10 };

export const percentOff = (code) => COUPONS[code.trim().toUpperCase()] ?? 0;

export const total = (qty, percent) => Math.round(subtotal(qty) * (1 - percent / 100));
