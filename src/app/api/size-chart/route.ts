import { NextRequest, NextResponse } from "next/server";

// Garment measurements from S&S. SanMar styles have none, so no chart is shown for them.
export async function GET(req: NextRequest) {
  const style = Number(req.nextUrl.searchParams.get("style"));
  const none = NextResponse.json({ sizes: [] });
  const account = process.env.SNS_ACCOUNT_NUMBER, key = process.env.SNS_API_KEY;
  if (!Number.isInteger(style) || style <= 0 || !account || !key) return none;
  try {
    const res = await fetch(`https://api.ssactivewear.com/V2/specs/?style=${style}`, {
      headers: { Authorization: "Basic " + Buffer.from(`${account}:${key}`).toString("base64") },
      next: { revalidate: 86400 },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return none;
    const rows = ((await res.json()) as any[]).filter((r) => r.styleID === style);
    const names = [...new Set(rows.map((r) => r.specName as string))].filter((n) => !/tolerance/i.test(n));
    const sizes = [...new Map(rows.sort((a, b) => String(a.sizeOrder).localeCompare(String(b.sizeOrder))).map((r) => [r.sizeName, r.sizeName])).keys()];
    const values = sizes.map((s) => names.map((n) => rows.find((r) => r.sizeName === s && r.specName === n)?.value ?? "—"));
    return NextResponse.json({ names, sizes, values });
  } catch {
    return none;
  }
}
