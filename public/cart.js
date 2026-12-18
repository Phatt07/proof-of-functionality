export const PRICE_CENTS = 1200;

export const subtotal = (qty) => qty * PRICE_CENTS;

export const money = (cents) => `$${(cents / 100).toFixed(2)}`;
