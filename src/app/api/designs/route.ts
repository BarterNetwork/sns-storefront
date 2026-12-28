import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";

// Keeps a finished design so it can be ordered again or shared for a group order.
// The id is a random UUID, so only someone given the link can open it.
const BUCKET = "order-designs";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const fail = (status: number, error: string) => NextResponse.json({ error }, { status });

export async function POST(req: NextRequest) {
  const text = await req.text();
  if (text.length > 1_000_000) return fail(400, "This design is too large to save.");
  let d: any;
  try { d = JSON.parse(text); } catch { return fail(400, "Bad design."); }
  if (!UUID.test(String(d.id)) || !Number.isInteger(d.styleId) || typeof d.color !== "string" || !d.sides) return fail(400, "Bad design.");

  const db = supabaseAdmin();
  const file = new Blob([JSON.stringify({ styleId: d.styleId, color: d.color, sides: d.sides })], { type: "application/json" });
  const save = () => db.storage.from(BUCKET).upload(`${d.id}.json`, file, { contentType: "application/json" });
  let { error } = await save();
  if (error && /not found/i.test(error.message)) {
    await db.storage.createBucket(BUCKET, { public: false });
    ({ error } = await save());
  }
  return error ? fail(500, "Could not save the design.") : NextResponse.json({ ok: true });
}

export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get("id") || "";
  if (!UUID.test(id)) return fail(404, "Design not found.");
  const { data } = await supabaseAdmin().storage.from(BUCKET).download(`${id}.json`);
  return data ? NextResponse.json(JSON.parse(await data.text())) : fail(404, "Design not found.");
}
