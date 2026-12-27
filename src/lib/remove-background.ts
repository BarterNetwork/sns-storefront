// Free background remover that runs in the browser. It clears a plain or checkerboard
// background by spreading inward from the edges; it does not handle busy photo scenes.

const TOLERANCE = 42; // how far a pixel may be from a background colour

/** Edits the pixels in place. Returns false when there is no plain background to remove. */
export function clearBackground(data: Uint8ClampedArray, w: number, h: number): boolean {
  const edge: number[] = [];
  for (let x = 0; x < w; x++) edge.push(x, (h - 1) * w + x);
  for (let y = 1; y < h - 1; y++) edge.push(y * w, y * w + w - 1);

  // The colours that make up most of the border
  const buckets = new Map<number, { n: number; r: number; g: number; b: number }>();
  let solid = 0;
  for (const p of edge) {
    const i = p * 4;
    if (data[i + 3] < 128) continue;
    solid++;
    const key = (data[i] >> 4) * 256 + (data[i + 1] >> 4) * 16 + (data[i + 2] >> 4);
    const b = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    b.n++; b.r += data[i]; b.g += data[i + 1]; b.b += data[i + 2];
    buckets.set(key, b);
  }
  if (solid < edge.length * 0.2) return false; // already transparent

  const colors: number[][] = [];
  let covered = 0;
  for (const b of [...buckets.values()].sort((a, z) => z.n - a.n)) {
    if (b.n < solid * 0.08 || colors.length === 4) break;
    colors.push([b.r / b.n, b.g / b.n, b.b / b.n]);
    covered += b.n;
  }
  if (covered < solid * 0.6) return false; // too many colours around the edge

  const distance = (i: number) =>
    Math.min(...colors.map(([r, g, b]) => Math.hypot(data[i] - r, data[i + 1] - g, data[i + 2] - b)));

  const seen = new Uint8Array(w * h); // 1 = removed
  const stack: number[] = [];
  const take = (p: number) => {
    if (seen[p]) return;
    const i = p * 4;
    if (data[i + 3] >= 128 && distance(i) > TOLERANCE) return;
    seen[p] = 1;
    stack.push(p);
  };
  const neighbours = (p: number, fn: (q: number) => void) => {
    const x = p % w;
    if (x > 0) fn(p - 1);
    if (x < w - 1) fn(p + 1);
    if (p >= w) fn(p - w);
    if (p < w * (h - 1)) fn(p + w);
  };
  edge.forEach(take);
  let removed = 0;
  while (stack.length) {
    const p = stack.pop()!;
    removed++;
    neighbours(p, take);
  }
  if (removed < w * h * 0.02 || removed > w * h * 0.98) return false;

  for (let p = 0; p < w * h; p++) if (seen[p]) data[p * 4 + 3] = 0;
  // Soften the rim so no hard halo is left
  for (let p = 0; p < w * h; p++) {
    if (seen[p]) continue;
    let rim = false;
    neighbours(p, (q) => { if (seen[q]) rim = true; });
    if (!rim) continue;
    const d = distance(p * 4);
    if (d < TOLERANCE * 2) data[p * 4 + 3] = Math.round(data[p * 4 + 3] * Math.max(0.25, (d - TOLERANCE) / TOLERANCE));
  }
  return true;
}
