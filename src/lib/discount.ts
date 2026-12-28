// $50 off every $200 of custom work, per order. Must match the Barter Network cart route.
export const customDiscountCents = (cents: number) => Math.floor(cents / 20000) * 5000;
