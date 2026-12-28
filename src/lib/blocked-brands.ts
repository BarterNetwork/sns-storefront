// Brands we can't order right now are listed in blocked-brands.json. They are hidden from the
// store but stay in the database, so deleting a name brings that brand back.
import list from "./blocked-brands.json";

export const BLOCKED_BRANDS: string[] = list;

export const isBlockedBrand = (name: unknown) =>
  BLOCKED_BRANDS.some((b) => b.toLowerCase() === String(name ?? "").trim().toLowerCase());

// These come straight from the maker (drop ship), so orders take longer
export const turnaroundText = (brand: unknown) =>
  ["champion", "richardson"].includes(String(brand ?? "").trim().toLowerCase())
    ? "This brand ships to us from the maker, so allow extra time beyond our usual 7–10 business days."
    : "Ready in 7–10 business days.";
