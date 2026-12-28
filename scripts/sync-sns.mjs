/**
 * Refreshes the S&S Activewear part of the catalog. SanMar rows are never touched.
 *   node scripts/sync-sns.mjs --dry-run   shows what would change, writes nothing
 *   node scripts/sync-sns.mjs             applies it
 */
import { createClient } from "@supabase/supabase-js";
import { existsSync, readFileSync } from "fs";

if (existsSync(".env.local")) {
  for (const line of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z_]+)=(.*)$/);
    if (m) process.env[m[1]] ??= m[2].trim().replace(/^"|"$/g, "");
  }
}
const { NEXT_PUBLIC_SUPABASE_URL: URL_, SUPABASE_SERVICE_ROLE_KEY: KEY, SNS_ACCOUNT_NUMBER, SNS_API_KEY } = process.env;
if (!URL_ || !KEY || !SNS_ACCOUNT_NUMBER || !SNS_API_KEY) throw new Error("Missing Supabase or S&S settings");

const dry = process.argv.includes("--dry-run");
const db = createClient(URL_, KEY);
const auth = "Basic " + Buffer.from(`${SNS_ACCOUNT_NUMBER}:${SNS_API_KEY}`).toString("base64");
const img = (p) => (p ? (p.startsWith("http") ? p : `https://www.ssactivewear.com/${p}`) : null);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const started = Date.now();

async function retry(what, run) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await run();
    } catch (e) {
      if (attempt >= 5) throw new Error(`${what}: ${e.message}`);
      await sleep(3000 * attempt);
    }
  }
}
const sns = (endpoint) => retry(`S&S ${endpoint}`, async () => {
  const res = await fetch(`https://api.ssactivewear.com/V2/${endpoint}?mediaType=json`, { headers: { Authorization: auth, Accept: "application/json" } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
});
const ok = async (query) => {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data;
};
// Every row, in key order, 1000 at a time
async function all(table, columns, key, filter = (q) => q) {
  const rows = [];
  let last = null;
  for (;;) {
    const page = await retry(`read ${table}`, () => {
      let q = filter(db.from(table).select(columns)).order(key).limit(1000);
      if (last !== null) q = q.gt(key, last);
      return ok(q);
    });
    rows.push(...page);
    if (page.length < 1000) return rows;
    last = page[page.length - 1][key];
  }
}
async function write(table, rows, conflict) {
  for (let i = 0; i < rows.length; i += 500) {
    await retry(`write ${table}`, () => ok(db.from(table).upsert(rows.slice(i, i + 500), { onConflict: conflict })));
    if (i % 10000 === 0 && i) console.log(`  ${i}/${rows.length}`);
  }
}

// ── Styles ──────────────────────────────────────────────────────────────
const liveStyles = await sns("Styles");
const ourStyles = await all("styles", "styleID,source", "styleID");
const oldStyles = new Set(ourStyles.filter((s) => s.source !== "sanmar").map((s) => s.styleID));
const sanmarStyles = new Set(ourStyles.filter((s) => s.source === "sanmar").map((s) => s.styleID));
if (liveStyles.length < oldStyles.size * 0.7) throw new Error(`Only ${liveStyles.length} styles from S&S; stopping.`);
const styleRows = liveStyles.filter((s) => !sanmarStyles.has(s.styleID)).map((s) => ({
  styleID: s.styleID, brandName: s.brandName, styleName: s.styleName,
  title: s.title || s.uniqueStyleName || s.styleName, description: s.description || null,
  baseCategory: s.baseCategory || null,
  categories: Array.isArray(s.categories) ? s.categories.join(",") : s.categories || null,
  styleImage: img(s.styleImage), brandImage: img(s.brandImage),
  sustainable: s.sustainableStyle === true, newStyle: s.newStyle === true,
}));
const newStyles = styleRows.filter((s) => !oldStyles.has(s.styleID));
console.log(`Styles: ${styleRows.length} at S&S, ${newStyles.length} new`);

// ── Items (one per style, color and size) ───────────────────────────────
const live = await sns("Products");
const ours = await all("products", "sku,piecePrice,salePrice,casePrice,qtyTotal,active,colorName,sizeName,colorFrontImage", "sku",
  (q) => q.or("source.is.null,source.neq.sanmar"));
const known = new Map(ours.map((p) => [p.sku, p]));
if (live.length < ours.filter((p) => p.active).length * 0.7) throw new Error(`Only ${live.length} items from S&S; stopping.`);

const styleIds = new Set([...oldStyles, ...styleRows.map((s) => s.styleID)]);
const money = (v) => (v === null || v === undefined ? null : Number(v));
const tally = { new: 0, price: 0, stock: 0, soldOut: 0, photo: 0 };
const changed = [];
const seen = new Set();
for (const p of live) {
  if (!styleIds.has(p.styleID) || seen.has(p.sku)) continue;
  seen.add(p.sku);
  const wh = Object.fromEntries((p.warehouses || []).map((w) => [w.warehouseAbbr, w]));
  const q = (a) => wh[a]?.qty || 0;
  const qtyTotal = p.qty ?? ["IL", "FL", "KS", "TX", "GA", "NV", "OH", "PA"].reduce((n, a) => n + q(a), 0);
  const front = img(p.colorFrontImage);
  const old = known.get(p.sku);
  const priceMoved = old && ["piecePrice", "salePrice", "casePrice"].some((k) => money(old[k]) !== money(p[k]));
  const other = old && (!old.active || old.colorName !== (p.colorName || null) || old.sizeName !== (p.sizeName || null) || old.colorFrontImage !== front);
  if (old && !priceMoved && !other && old.qtyTotal === qtyTotal) continue;
  if (!old) tally.new++;
  else {
    if (priceMoved) tally.price++;
    if (old.qtyTotal !== qtyTotal) tally.stock++;
    if (old.qtyTotal > 0 && qtyTotal === 0) tally.soldOut++;
    if (old.colorFrontImage !== front) tally.photo++;
  }
  changed.push({
    sku: p.sku, gtin: p.gtin || null, styleId: p.styleID, brandName: p.brandName, styleName: p.styleName,
    colorName: p.colorName || null, colorCode: p.colorCode || null, colorHex: p.color1 || null,
    colorGroup: p.colorGroupName || p.colorGroup || null, colorFamily: p.colorFamily || null,
    sizeName: p.sizeName || null, sizeCode: p.sizeCode || null, sizeOrder: p.sizeOrder || null,
    piecePrice: p.piecePrice ?? null, dozenPrice: p.dozenPrice ?? null, casePrice: p.casePrice ?? null,
    salePrice: p.salePrice ?? null, retailPrice: p.retailPrice ?? null, mapPrice: p.mapPrice ?? null,
    saleExpireDate: p.saleExpireDate || null,
    qtyTotal, qtyIl: q("IL"), qtyFl: q("FL"), qtyKs: q("KS"), qtyTx: q("TX"), qtyGa: q("GA"), qtyNv: q("NV"), qtyOh: q("OH"), qtyPa: q("PA"),
    colorFrontImage: front, colorBackImage: img(p.colorBackImage), colorSideImage: img(p.colorSideImage),
    colorSwatchImage: img(p.colorSwatchImage), colorOnModelFrontImage: img(p.colorOnModelFrontImage),
    imageFront: front, imageBack: img(p.colorBackImage), imageSide: img(p.colorSideImage),
    imageSwatch: img(p.colorSwatchImage), imageOnModel: img(p.colorOnModelFrontImage),
    active: true, closeout: !!wh.KS?.closeout, returnable: wh.KS?.returnable !== false, dropShipOnly: !!wh.DS?.dropship,
    caseQty: p.caseQty ?? null, unitWeight: p.unitWeight ?? null, updatedAt: new Date().toISOString(),
  });
}
// Items S&S no longer lists are hidden, not deleted
const gone = ours.filter((p) => p.active && !seen.has(p.sku)).map((p) => p.sku);
const summary = `${live.length} at S&S | ${tally.new} new | ${tally.price} price changes | ${tally.stock} stock changes (${tally.soldOut} newly sold out) | ${tally.photo} photo changes | ${gone.length} to hide | ${changed.length} rows to write`;
console.log("Items:", summary);
if (dry) {
  console.log(`Dry run: nothing written (${Math.round((Date.now() - started) / 1000)}s)`);
  process.exit(0);
}

async function log(status, message) {
  await db.from("sync_log").insert({ mode: "sns-refresh", status, duration_ms: Date.now() - started, message });
}
try {
  await write("styles", styleRows, "styleID");
  // Put new styles into the store's category filters
  if (newStyles.length) {
    const categories = new Set((await ok(db.from("categories").select("categoryID"))).map((c) => c.categoryID));
    const links = newStyles.flatMap((s) => String(s.categories || "").split(",").map(Number)
      .filter((c) => categories.has(c)).map((categoryID) => ({ styleID: s.styleID, categoryID })));
    if (links.length) await write("style_categories", links, "styleID,categoryID");
  }
  await write("products", changed, "sku");
  for (let i = 0; i < gone.length; i += 200) {
    await retry("hide items", () => ok(db.from("products").update({ active: false, updatedAt: new Date().toISOString() }).in("sku", gone.slice(i, i + 200))));
  }
  const { error } = await db.rpc("refresh_style_summary");
  if (error) throw new Error(`Items updated, but the store list was not rebuilt: ${error.message}`);
  await log("success", summary);
  console.log(`Done in ${Math.round((Date.now() - started) / 1000)}s`);
} catch (e) {
  await log("error", e.message);
  throw e;
}
