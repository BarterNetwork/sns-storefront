import { orderWeight } from "@/lib/order-weight";
import { customDiscountCents } from "@/lib/discount";

const TSHIRT_DEPOT_USER_ID = "5cddc0c8-609e-4471-a7c3-09618c2a7e9b";
import { NextRequest, NextResponse } from "next/server";
import { loadCollections } from "@/lib/collections-server";
import { getStyleDetail } from "@/lib/style-detail";
import { PRINT_PRICES, PrintLocation } from "@/lib/pricing";
import { SLEEVE_SIDES, printFeeFor, sleeveFee, sleeveModeFor } from "@/lib/collections";
import { calculateBreakdown } from "@/lib/shot-glass-pricing";
import { supabaseAdmin } from "@/lib/supabase";
import { signOrder, SignedLine } from "@/lib/order-signature";

/**
 * POST /api/quote: prices an order from our own data. The browser's prices are ignored.
 *   { items: CartItem[] }                                    cart checkout
 *   { custom: { styleId, color, lines: [{sku, qty}], zones } }  design-page checkout
 */

const TTL_MS = 2 * 60 * 60 * 1000;
const bad = (error: string) => NextResponse.json({ error }, { status: 400 });
const toQty = (v: unknown) => {
  const n = Math.floor(Number(v));
  return n >= 1 && n <= 999 ? n : 0;
};

async function priceCollectionItem(item: any) {
  const cfg = item.collection;
  const [collection] = await loadCollections({ activeOnly: true, slug: String(cfg.collectionSlug) });
  if (!collection) return null;
  const detail = await getStyleDetail(Number(item.styleId));
  if (!detail) return null;

  const offers = collection.products.filter(
    (p) => p.style_id === Number(item.styleId) && p.print_location === cfg.printLocation
  );
  const product = offers.find((p) => (p.label ?? null) === (cfg.productLabel ?? null)) ?? offers[0];
  if (!product) return null;

  const color = detail.colors.find((c) => c.sizes.some((s) => s.sku === cfg.garmentSku));
  const size = color?.sizes.find((s) => s.sku === cfg.garmentSku);
  if (!color || !size || size.piecePrice == null) return null;
  if (product.allowed_colors && !product.allowed_colors.includes(color.colorName)) return null;

  const chosen: string[] = (cfg.sleeves ?? []).map((s: any) => s.side);
  const sleeves = SLEEVE_SIDES.filter((side) => {
    const mode = sleeveModeFor(collection, product, side);
    return mode === "included" || (mode === "optional" && chosen.includes(side));
  });
  const fee = printFeeFor(product) + sleeves.reduce((sum, side) => sum + sleeveFee(side), 0);

  return {
    // Only T-shirt Depot's own designs earn the $50 discount
    depot: collection.user_id === TSHIRT_DEPOT_USER_ID,
    priceCents: Math.round((size.piecePrice + fee) * 100),
    brandName: detail.style.brandName ?? "",
    styleName: detail.style.styleName ?? "",
    colorName: color.colorName,
    sizeName: size.sizeName,
    collection: {
      ...cfg,
      collectionName: collection.name,
      productLabel: product.label,
      printLocation: product.print_location,
      printFee: fee,
      sleeves: (cfg.sleeves ?? []).filter((s: any) => sleeves.includes(s.side)),
    },
  };
}

async function priceShotGlass(item: any) {
  const sg = item.shotGlass;
  const db = supabaseAdmin();
  const [configRes, tiersRes] = await Promise.all([
    db.from("shot_glass_config").select("key, value_cents"),
    db.from("shot_glass_bulk_tiers").select("glass_type, min_qty, max_qty, price_cents"),
  ]);
  if (configRes.error || tiersRes.error) throw new Error("Could not load shot glass prices");
  const config: Record<string, number> = {};
  for (const row of configRes.data ?? []) config[row.key] = row.value_cents;

  const glassQty = toQty(sg.glassQty);
  if (!glassQty) return null;
  const isBox = sg.packagingType === "short_box" || sg.packagingType === "tall_box";
  const b = calculateBreakdown({
    glassSize: sg.glassSize === "tall" ? "tall" : "standard",
    glassQty,
    packagingType: sg.packagingType,
    addBow: isBox && !!sg.addBow,
    addRibbon: isBox && !!sg.addRibbon,
    addUvSticker: isBox && !!sg.addUvSticker,
    tiers: tiersRes.data ?? [],
    config,
  });
  if (b.glassPricePerUnit <= 0) return null;
  return { priceCents: b.totalCents };
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const exp = Date.now() + TTL_MS;

    if (body.custom) {
      const c = body.custom;
      const detail = await getStyleDetail(Number(c.styleId));
      if (!detail) return bad("That item is no longer available.");
      const color = detail.colors.find((x) => x.colorName === c.color);
      if (!color) return bad("That color is no longer available.");
      const blank = c.blank === true; // from the product page: no printing
      const zones: PrintLocation[] = blank ? [] : (Array.isArray(c.zones) ? c.zones : []).filter((z: string) => z in PRINT_PRICES);
      if (!blank && zones.length === 0) return bad("Choose at least one print location.");
      const printFee = zones.reduce((sum, z) => sum + PRINT_PRICES[z], 0);

      let totalCents = 0;
      const picked: { sizeName: string; sku: string; qty: number }[] = [];
      for (const line of Array.isArray(c.lines) ? c.lines : []) {
        const size = color.sizes.find((s) => s.sku === line.sku);
        const qty = toQty(line.qty);
        if (!size || !qty || size.piecePrice == null) continue;
        totalCents += Math.round((size.piecePrice + printFee) * 100) * qty;
        picked.push({ sizeName: size.sizeName, sku: size.sku, qty });
      }
      if (totalCents <= 0) return bad("Please enter a quantity for at least one size.");

      const discount = blank ? 0 : customDiscountCents(totalCents);
      totalCents -= discount;

      const order = {
        title: `${detail.style.title || detail.style.styleName}${blank ? "" : " — Custom Design"}`,
        brand: detail.style.brandName ?? "",
        color: color.colorName,
        // the print locations travel with the order so the printer sees what was paid for
        size: `${picked.map((p) => `${p.sizeName}×${p.qty}`).join(", ")}${blank ? "" : ` (Print: ${zones.join(", ")})`}${c.removeBg === true ? " · REMOVE BACKGROUND BEFORE PRINTING" : ""}${c.rightsOk === true ? " · Art rights confirmed" : ""}${discount ? ` · $${discount / 100} off applied` : ""}${/^[0-9a-f]{6}$/.test(c.group) ? ` · Group ${c.group}` : ""}`,
        sku: picked[0].sku,
        style_id: String(detail.style.styleID),
      };
      const weight = await orderWeight(picked);
      const sig = signOrder("custom", exp, totalCents, [
        { sku: order.sku, qty: 1, priceCents: totalCents, fields: [order.title, order.brand, order.color, order.size, order.style_id] },
      ], weight);
      return NextResponse.json({ order: { ...order, weight }, totalCents, exp, sig });
    }

    const items: any[] = Array.isArray(body.items) ? body.items : [];
    if (items.length === 0 || items.length > 100) return bad("Your cart is empty.");

    const priced: any[] = [];
    const lines: SignedLine[] = [];
    let totalCents = 0;
    let depotCents = 0;
    for (const item of items) {
      const qty = toQty(item.qty);
      if (item.shotGlass) return bad("Shot glasses are not available right now. Remove them from your cart to check out.");
      const p: any = item.shotGlass ? await priceShotGlass(item) : item.collection ? await priceCollectionItem(item) : null;
      if (!qty || !p) return bad(`"${item.title}" is no longer available. Remove it from your cart and add it again.`);
      const next = { ...item, ...p, qty, price: p.priceCents / 100 };
      delete next.priceCents;
      delete next.depot;
      if (p.depot) depotCents += p.priceCents * qty;
      priced.push(next);
      totalCents += p.priceCents * qty;
      lines.push({
        sku: next.collection?.garmentSku ?? "",
        qty,
        priceCents: p.priceCents,
        fields: [
          next.brandName ?? "", next.styleName ?? "", next.colorName ?? "", next.sizeName ?? "",
          next.collection?.collectionName ?? "", next.collection?.productLabel ?? "",
        ],
      });
    }
    const weight = await orderWeight(priced.map((i: any) => ({ sku: i.collection?.garmentSku ?? "", qty: i.qty, sizeName: i.sizeName })));
    const discount = customDiscountCents(depotCents);
    return NextResponse.json({ items: priced, totalCents, exp, weight, discount, sig: signOrder("cart", exp, totalCents, lines, weight, discount) });
  } catch (err: any) {
    console.error("quote error:", err);
    return NextResponse.json({ error: "Could not price your order. Please try again." }, { status: 500 });
  }
}
