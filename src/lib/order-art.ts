// Saves what the buyer designed so the printer gets it with the order.
type Side = "front" | "back";

async function upload(dataUrl: string, label: string): Promise<string> {
  const blob = await (await fetch(dataUrl)).blob();
  const ticket = await (await fetch("/api/order-art", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type: blob.type, label }),
  })).json();
  if (ticket.error) throw new Error(ticket.error);
  const res = await fetch(ticket.signedUrl, { method: "PUT", headers: { "Content-Type": blob.type }, body: blob });
  if (!res.ok) throw new Error("Could not save your artwork. Images must be under 20 MB.");
  return ticket.publicUrl;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not load the product photo."));
    img.src = src;
  });
}

/** The shirt photo with the artwork on it, so the placement is clear. */
async function preview(photo: string | null, art: string): Promise<string> {
  const size = 1000;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, size, size);
  if (photo) {
    const img = await loadImage(photo.includes("ssactivewear.com") ? `/api/proxy-image?url=${encodeURIComponent(photo)}` : photo);
    const k = Math.min(size / img.width, size / img.height);
    ctx.drawImage(img, (size - img.width * k) / 2, (size - img.height * k) / 2, img.width * k, img.height * k);
  }
  ctx.drawImage(await loadImage(art), 0, 0, size, size);
  return canvas.toDataURL("image/jpeg", 0.9);
}

/**
 * sides holds each side's saved canvas (Fabric JSON). Returns the saved file links:
 * a preview and a transparent print file per side, plus any pictures the buyer uploaded.
 */
export async function saveOrderArt(sides: Record<Side, any | null>, photos: Record<Side, string | null>): Promise<string[]> {
  const { fabric } = await import("fabric");
  const links: string[] = [];
  const originals = new Set<string>();

  for (const side of ["front", "back"] as Side[]) {
    const json = sides[side];
    if (!json?.objects?.length) continue;
    const canvas = new (fabric as any).StaticCanvas(document.createElement("canvas"), { width: 500, height: 500 });
    await new Promise<void>((done) => canvas.loadFromJSON(json, () => { canvas.renderAll(); done(); }));
    const art = canvas.toDataURL({ format: "png", multiplier: 3 });
    canvas.dispose();
    links.push(await upload(await preview(photos[side], art), `${side}-preview`));
    links.push(await upload(art, `${side}-print`));
    for (const o of json.objects) if (typeof o.src === "string" && o.src.startsWith("data:image/")) originals.add(o.src);
  }

  for (const src of originals) links.push(await upload(src, "upload"));
  return links;
}
