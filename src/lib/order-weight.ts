import { supabaseAdmin } from "@/lib/supabase";

// Shirt weights in pounds, for shipping. SanMar items have no weight yet, so estimate by size.
export async function orderWeight(lines: { sku: string; qty: number; sizeName?: string }[]): Promise<string> {
  const skus = lines.map((l) => l.sku).filter(Boolean);
  const { data } = await supabaseAdmin().from("products").select("sku,unitWeight,sizeName").in("sku", skus);
  const found = new Map((data ?? []).map((p: any) => [p.sku, p]));
  const total = lines.reduce((sum, l) => {
    const p: any = found.get(l.sku);
    const heavy = /[2-9]XL/i.test(p?.sizeName ?? l.sizeName ?? "");
    return sum + l.qty * (Number(p?.unitWeight) || (heavy ? 0.7 : 0.5));
  }, 0);
  return total.toFixed(2);
}
