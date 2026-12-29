/* The print technique shared by every drawing on the site. Two inks: a flat
   colour, and a dark key laid over it slightly out of register. No line has a
   constant width; every mark is a tapered sliver. Everything here returns path
   data, so many cuts can share one <path>. */

export type Rand = () => number;

/** Seeded, so a plant looks the same every day. */
export function seeded(seed: string): Rand {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++)
    h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

export const n1 = (n: number) => String(Math.round(n * 10) / 10);

export type Pt = readonly [number, number];

export function poly(points: readonly Pt[]): string {
  return "M" + points.map(([x, y]) => `${n1(x)} ${n1(y)}`).join("L") + "Z";
}

/** One knife cut from a to b, widest (w) at fraction m along the way. */
export function sliver(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  w: number,
  m = 0.4
): string {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const nx = ((-dy / len) * w) / 2;
  const ny = ((dx / len) * w) / 2;
  const mx = x1 + dx * m;
  const my = y1 + dy * m;
  return poly([
    [x1, y1],
    [mx + nx, my + ny],
    [x2, y2],
    [mx - nx, my - ny],
  ]);
}

/** A tapering stroke through several points: wa wide at the start, wb at the end. */
export function limb(points: readonly Pt[], wa: number, wb: number): string {
  const left: Pt[] = [];
  const right: Pt[] = [];
  const last = points.length - 1;
  points.forEach(([x, y], i) => {
    const [px, py] = points[Math.max(0, i - 1)];
    const [qx, qy] = points[Math.min(last, i + 1)];
    const len = Math.hypot(qx - px, qy - py) || 1;
    const w = (wa + (wb - wa) * (i / last)) / 2;
    const nx = (-(qy - py) / len) * w;
    const ny = ((qx - px) / len) * w;
    left.push([x + nx, y + ny]);
    right.unshift([x - nx, y - ny]);
  });
  return poly([...left, ...right]);
}

export const shift = (points: readonly Pt[], dx: number, dy: number): Pt[] =>
  points.map(([x, y]) => [x + dx, y + dy]);
