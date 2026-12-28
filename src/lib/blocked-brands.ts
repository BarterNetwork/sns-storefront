// Brands we can't order right now are listed in blocked-brands.json. They are hidden from the
// store but stay in the database, so deleting a name brings that brand back.
import list from "./blocked-brands.json";

export const BLOCKED_BRANDS: string[] = list;

export const isBlockedBrand = (name: unknown) =>
  BLOCKED_BRANDS.some((b) => b.toLowerCase() === String(name ?? "").trim().toLowerCase());
