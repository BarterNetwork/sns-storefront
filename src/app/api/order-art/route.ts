import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";

// Gives the design page a one-time upload link for a buyer's artwork.
// The bucket itself limits uploads to images up to 20 MB.
const BUCKET = "order-artwork";
const TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
const LABELS = ["front-preview", "front-print", "back-preview", "back-print", "left-sleeve-preview", "left-sleeve-print", "right-sleeve-preview", "right-sleeve-print", "upload"];

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const ext = TYPES[String(body.type)];
  if (!ext || !LABELS.includes(body.label)) {
    return NextResponse.json({ error: "Artwork must be a PNG, JPG or WebP image." }, { status: 400 });
  }

  const db = supabaseAdmin();
  const { data: bucket } = await db.storage.getBucket(BUCKET);
  if (!bucket) {
    await db.storage.createBucket(BUCKET, { public: true, fileSizeLimit: 20 * 1024 * 1024, allowedMimeTypes: Object.keys(TYPES) });
  }

  // Files from one design share a folder, so the order can be linked back to it
  const folder = /^[0-9a-f-]{36}$/.test(String(body.design)) ? `${body.design}/` : "";
  const file = `${new Date().toISOString().slice(0, 10)}/${folder}${crypto.randomUUID()}-${body.label}.${ext}`;
  const { data, error } = await db.storage.from(BUCKET).createSignedUploadUrl(file);
  if (error) return NextResponse.json({ error: "Could not save your artwork. Please try again." }, { status: 500 });

  return NextResponse.json({ signedUrl: data.signedUrl, publicUrl: db.storage.from(BUCKET).getPublicUrl(file).data.publicUrl });
}
