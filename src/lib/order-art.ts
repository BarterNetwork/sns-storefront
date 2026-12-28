// Saves what the buyer designed so the printer gets it with the order.
type Side = "front" | "back" | "left-sleeve" | "right-sleeve";

async function upload(dataUrl: string, label: string, design?: string): Promise<string> {
  const blob = await (await fetch(dataUrl)).blob();
  const ticket = await (await fetch("/api/order-art", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type: blob.type, label, design }),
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
async function preview(photo: string | null, art: string, fill: string): Promise<string> {
  const size = 1000;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = fill;
  ctx.fillRect(0, 0, size, size);
  if (photo) {
    const img = await loadImage(/ssactivewear\.com|sanmar\.com/.test(photo) ? `/api/proxy-image?url=${encodeURIComponent(photo)}` : photo);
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
export async function saveOrderArt(
  sides: Record<Side, any | null>,
  photos: { front: string | null; back: string | null },
  shirtColor: string,
  design?: { id: string; styleId: number; color: string },
): Promise<string[]> {
  const { fabric } = await import("fabric");
  const links: string[] = [];
  const originals = new Set<string>();
  const galleryArt = new Set<string>();

  for (const side of ["front", "back", "left-sleeve", "right-sleeve"] as Side[]) {
    const json = sides[side];
    if (!json?.objects?.length) continue;
    const canvas = new (fabric as any).StaticCanvas(document.createElement("canvas"), { width: 500, height: 500 });
    await new Promise<void>((done) => canvas.loadFromJSON(json, () => { canvas.renderAll(); done(); }));
    // Draw from the source pictures, not the on-screen cache, so large exports stay sharp
    const objects = canvas.getObjects();
    objects.forEach((o: any) => { o.objectCaching = false; });
    const full = canvas.toDataURL({ format: "png", multiplier: 2 });

    // The print file is cropped to the artwork, up to 4000px on its longest side
    const boxes = objects.map((o: any) => o.getBoundingRect(true, true));
    const left = Math.max(0, Math.min(...boxes.map((b: any) => b.left)));
    const top = Math.max(0, Math.min(...boxes.map((b: any) => b.top)));
    const width = Math.max(1, Math.min(500, Math.max(...boxes.map((b: any) => b.left + b.width))) - left);
    const height = Math.max(1, Math.min(500, Math.max(...boxes.map((b: any) => b.top + b.height))) - top);
    const print = canvas.toDataURL({ format: "png", left, top, width, height, multiplier: 4000 / Math.max(width, height) });
    canvas.dispose();

    const photo = side === "front" || side === "back" ? photos[side] : null;
    links.push(await upload(await preview(photo, full, photo ? "#fff" : shirtColor), `${side}-preview`, design?.id));
    links.push(await upload(print, `${side}-print`, design?.id));
    for (const o of json.objects) {
      if (typeof o.src !== "string") continue;
      (o.src.startsWith("data:image/") ? originals : galleryArt).add(o.src);
    }
  }

  const saved = new Map<string, string>(); // picture in the browser → saved copy
  for (const src of originals) {
    const url = await upload(src, "upload", design?.id);
    saved.set(src, url);
    links.push(url);
  }
  // Gallery art is also in our own gallery, so a failed copy does not block the order
  for (const src of galleryArt) await upload(src, "upload", design?.id).then((u) => links.push(u)).catch(() => {});
  if (design) {
    // Saved for reorders and group orders; pictures are stored as links, not inline
    const slim = Object.fromEntries(Object.entries(sides).map(([side, json]: [string, any]) => [side, json && {
      ...json,
      objects: json.objects.map((o: any) => saved.has(o.src) ? { ...o, src: saved.get(o.src), crossOrigin: "anonymous" } : o),
    }]));
    await fetch("/api/designs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...design, sides: slim }) }).catch(() => {});
  }
  return links;
}
