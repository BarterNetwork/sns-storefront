// Signs server-computed prices so barternetworkokc.com can reject edited ones.
// The payload format must match lib/orderSignature.ts in the Barter Network app.
import { createHmac } from "crypto";

export interface SignedLine {
  sku: string;
  qty: number;
  priceCents: number;
  fields: string[]; // what the customer is buying, so it cannot be swapped either
}

export function signOrder(kind: "cart" | "custom", exp: number, totalCents: number, lines: SignedLine[], weight?: string, discount?: number): string | null {
  const secret = process.env.ORDER_SIGNING_SECRET;
  if (!secret) return null;
  const body = lines.map((l) => JSON.stringify([l.sku, l.qty, l.priceCents, ...l.fields])).sort().join("\n");
  return createHmac("sha256", secret).update(`${kind}\n${exp}\n${totalCents}\n${body}${weight ? `\nw${weight}` : ""}${discount ? `\nd${discount}` : ""}`).digest("hex");
}
