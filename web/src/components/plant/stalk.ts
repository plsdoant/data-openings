/* Drawing the stalk and its branches. Coordinates: x = 0 is the stalk's
   centre line, y = 0 the top of the piece being drawn. */

import { limb, n1, poly, seeded, sliver, type Pt, type Rand } from "./ink";

export interface Print {
  flat: string;
  key: string;
}

/** Shading: distance in from the right edge, width, and how broken the line is. */
const SHADE: [number, number, number][] = [
  [0.6, 2.6, 0.02],
  [3.2, 2.2, 0.05],
  [5.8, 1.7, 0.12],
  [8.4, 1.3, 0.3],
  [11.2, 1, 0.5],
  [14.2, 0.8, 0.7],
];

export interface InternodeOptions {
  seed: string;
  h: number;
  /** Width at the top and at the bottom. */
  w0: number;
  w1: number;
  /** Centre offset at the top and at the bottom. */
  x0?: number;
  x1?: number;
  /** A heavy joint marks a new day; a light one, ten more jobs. */
  top?: "heavy" | "light";
  bottom?: "heavy" | "light";
}

export function internode(o: InternodeOptions): Print {
  const { h, w0, w1, x0 = 0, x1 = 0 } = o;
  const r = seeded(o.seed);
  const k = w0 / 28;
  const heavyTop = o.top !== "light";
  const heavyBottom = o.bottom !== "light";
  const y0 = heavyTop ? 3 : 2;
  const y1 = h - (heavyBottom ? 3 : 2);
  const bow = (r() - 0.5) * 2.4;
  const cx = (y: number) => {
    const t = Math.max(0, Math.min(1, y / h));
    return x0 + (x1 - x0) * t + Math.sin(t * Math.PI) * bow;
  };
  const half = (y: number) => (w0 + (w1 - w0) * (y / h)) / 2;
  const j = () => (r() - 0.5) * 0.9;

  const ft = (heavyTop ? 3.4 : 1.8) * k;
  const fb = (heavyBottom ? 3.8 : 2) * k;
  const cap = Math.min(9, h * 0.22);
  const left: Pt[] = [
    [cx(y0) - half(0) - ft, y0 + 0.4],
    [cx(y0) - half(0) - ft * 0.8, y0 + cap * 0.35],
    [cx(cap) - half(0) + 0.5, y0 + cap],
  ];
  const right: Pt[] = [
    [cx(y0) + half(0) + ft, y0 - 0.2],
    [cx(y0) + half(0) + ft * 0.85, y0 + cap * 0.4],
    [cx(cap) + half(0) - 0.4, y0 + cap],
  ];
  // Points at fixed steps from the top, so the drawing holds still while a day
  // gets shorter or longer.
  for (let y = y0 + 48; y < y1 - cap - 20; y += 62) {
    left.push([cx(y) - half(y) + j(), y + j() * 8]);
    right.push([cx(y) + half(y) + j(), y + j() * 8]);
  }
  left.push(
    [cx(y1) - half(h) + 0.4, y1 - cap],
    [cx(y1) - half(h) - fb * 0.7, y1 - cap * 0.3],
    [cx(y1) - half(h) - fb, y1]
  );
  right.push(
    [cx(y1) + half(h) - 0.2, y1 - cap],
    [cx(y1) + half(h) + fb * 0.75, y1 - cap * 0.35],
    [cx(y1) + half(h) + fb, y1 - 0.4]
  );
  const mid = (y: number, by: number): Pt => [cx(y), y + by];
  const outline: Pt[] = [
    ...left,
    mid(y1, 1.6 * k),
    ...right.reverse(),
    mid(y0, 1.2 * k),
  ];
  const flat = poly(outline.map(([x, y]) => [x - 1.7 * k, y + 1.1] as Pt));

  let key = "";
  // The lit edge: a thin contour that keeps breaking off.
  for (let y = y0 + 3 + r() * 6; y < y1 - 8; ) {
    const end = Math.min(y + 34 + r() * 100, y1 - 3);
    key += sliver(
      cx(y) - half(y) + 0.3,
      y,
      cx(end) - half(end) + 0.2,
      end,
      (1.3 + r() * 0.6) * Math.min(1, k + 0.15),
      0.3 + r() * 0.4
    );
    y = end + 4 + r() * 12;
  }
  // The shaded edge: rows of cuts, thinning out towards the middle.
  for (const [inset, cw, gap] of h < 44 ? [] : SHADE) {
    for (let y = y0 + 2 + r() * 48 * gap; y < y1 - 7; ) {
      const len = (26 + r() * 90) * (1 - gap * 0.5);
      const end = Math.min(y + len, y1 - 2);
      const x = (yy: number) => cx(yy) + half(yy) - inset * k;
      key += sliver(
        x(y) + j() * 0.4,
        y,
        x(end) + j() * 0.4,
        end,
        (cw + r() * 0.6) * k,
        0.3 + r() * 0.4
      );
      y = end + gap * (20 + r() * 90) + 1;
    }
  }
  if (h < 44) {
    // Too short for broken lines: a few cuts, shorter towards the light.
    [0.6, 3, 5.6, 8.6, 12.4].forEach((inset, i) => {
      const x = (yy: number) => cx(yy) + half(yy) - inset * k;
      const end = y1 - 1.5 - i * h * 0.09 - r() * 3;
      key += sliver(x(y0), y0 + 1.5, x(end), end, (2.5 - i * 0.36) * k, 0.25);
    });
  }
  // Nicks fanning off the joints, where the fibres bunch up.
  const nicks = (y: number, dir: 1 | -1, count: number) => {
    for (let i = 0; i < count; i++) {
      const at = -0.42 + (i + r() * 0.7) * (0.8 / count);
      const x = cx(y) + at * 2 * half(y);
      key += sliver(
        x,
        y + dir * 2.5,
        x - at * 1.6,
        y + dir * (6 + r() * 9),
        (0.9 + r() * 0.6) * Math.min(1, k + 0.1),
        0.15
      );
    }
  };
  if (h > 40) {
    nicks(y0, 1, heavyTop ? 5 : 3);
    nicks(y1, -1, heavyBottom ? 6 : 3);
  }
  // The lips of the joints.
  const lip = (y: number, w: number, over: number, thick: number, sag: number) => {
    const c = cx(y);
    const a = c - w / 2 - over;
    const b = c + w / 2 + over;
    key += limb(
      [
        [a, y - 0.4],
        [c - w * 0.18, y + sag],
        [c + w * 0.22, y + sag * 0.9],
        [b, y - 0.3],
      ],
      thick * 0.45,
      thick
    );
  };
  lip(y0 + 0.4, w0, ft + 0.6 * k, (heavyTop ? 2.4 : 1.5) * k, 1.3 * k);
  lip(y1 - 0.2, w1, fb + 1.2 * k, (heavyBottom ? 4.4 : 2.4) * k, 1.8 * k);
  return { flat, key };
}

/** A plain length of stalk without joints: what is still closing up between two
    pieces while the plant gets shorter. */
export function tube(h: number, w: number): Print {
  const k = w / 28;
  const r = seeded("tube");
  const side = (x: number): Pt[] => {
    const out: Pt[] = [];
    for (let y = 0; y < h; y += 62) out.push([x + (r() - 0.5) * 0.9, y]);
    return [...out, [x, h]];
  };
  const edge = [...side(-w / 2), ...side(w / 2).reverse()];
  let key = "";
  for (const [inset, cw, gap] of SHADE)
    for (let y = -r() * 40 * gap; y < h; ) {
      const end = Math.min(y + 40 + r() * 80, h);
      const x = w / 2 - inset * k;
      key += sliver(x, Math.max(0, y), x, end, (cw + r() * 0.6) * k, 0.4);
      y = end + gap * (20 + r() * 90) + 1;
    }
  for (let y = 2; y < h; ) {
    const end = Math.min(y + 34 + r() * 100, h);
    key += sliver(0.3 - w / 2, y, 0.2 - w / 2, end, 1.5, 0.4);
    y = end + 4 + r() * 12;
  }
  return { flat: poly(edge.map(([x, y]) => [x - 1.7 * k, y] as Pt)), key };
}

/** How much room the leaves get. Distances are from the stalk's centre line. */
export interface Reach {
  /** Where branches leave the stalk, and how much of their spread to keep. */
  base: number;
  spread: number;
  /** The usual distance from one row to the next. */
  row: number;
  /** Shortest twig, and how much longer some are. */
  twig: number;
  twigVary: number;
  /** Leaf scale, and the furthest any tip may go. */
  leaf: number;
  edge: number;
  /** Line weight of branches and twigs. */
  line: number;
}

export const ROOMY: Reach = {
  base: 13, spread: 1, row: 48, twig: 6, twigVary: 9, leaf: 1, edge: 114, line: 1,
};
export const TIGHT: Reach = {
  base: 7, spread: 0.4, row: 66, twig: 2.5, twigVary: 3, leaf: 0.66, edge: 52, line: 0.62,
};

/** One way for a branch to grow. It climbs `rise` above its joint, arches over
    and then leans further out all the way down: `lean` px by its fifth leaf,
    sooner (low `bend`) or later (high). */
interface Arch {
  rise: number;
  lean: number;
  bend: number;
}
/** A joint sends out one branch, or two when `fork` is set: the first carries
    that many leaves, and the second, lower one the rest. */
type Bough = Arch & { fork?: number; low?: Arch };

const BOUGHS: Bough[] = [
  // springs well out and weeps
  { rise: 24, lean: 59, bend: 0.55 },
  // sets off low and keeps opening
  { rise: 13, lean: 58, bend: 1.05 },
  // a high one for the first pair, a low one for the rest
  { rise: 27, lean: 70, bend: 0.5, fork: 2, low: { rise: 9, lean: 55, bend: 1.25 } },
  // steep at first, then a long even bow
  { rise: 32, lean: 54, bend: 0.75 },
  // one long arm for the first leaf
  { rise: 18, lean: 82, bend: 0.5, fork: 1, low: { rise: 12, lean: 62, bend: 1.1 } },
  // stays close
  { rise: 17, lean: 45, bend: 0.8 },
  // a full arch, with a short branch below it
  { rise: 27, lean: 65, bend: 0.62, fork: 3, low: { rise: 6, lean: 48, bend: 1.4 } },
];

/** Which way a joint's two branches grow. Never the same way on both sides,
    nor at two joints running. The fraction makes each one a little different. */
export function boughs(key: string, joint: number): [number, number] {
  const r = seeded("bough" + key);
  const n = BOUGHS.length;
  const at = Math.floor(r() * n) + Math.floor(joint) * 3;
  const left = ((at % n) + n) % n;
  const own = seeded("pair" + key + joint);
  const apart = 1 + Math.floor(own() * (n - 1));
  return [left + own() * 0.99, ((left + apart) % n) + own() * 0.99];
}

/** How far out a branch is, `down` px below its joint. */
function out(arch: Arch, vary: number, down: number, reach: Reach): number {
  const t = Math.max(0, down / reach.row + arch.rise / 48) / 5.6;
  const lean = arch.lean * (1 + (vary - 0.5) * 0.2);
  return reach.base + reach.spread * (25 + (lean - 25) * t ** arch.bend);
}

/** Where a job's twig leaves its branch. `drop` is how far below the joint the
    first row of this side starts. */
export function attach(id: string, slot: number, bough: number, reach: Reach, drop: number): Pt {
  const r = seeded("at" + id);
  const b = BOUGHS[Math.floor(bough)];
  const arch = b.fork && b.low && slot >= b.fork ? b.low : b;
  const y = 15 + (r() - 0.5) * 8;
  return [out(arch, bough % 1, drop + slot * reach.row + y, reach), y];
}

/** A stroke cut by hand: its two edges never quite agree. */
function cane(line: readonly Pt[], wa: number, wb: number, r: Rand): string {
  const left: Pt[] = [];
  const right: Pt[] = [];
  const last = line.length - 1;
  line.forEach(([x, y], i) => {
    const [px, py] = line[Math.max(0, i - 1)];
    const [qx, qy] = line[Math.min(last, i + 1)];
    const len = Math.hypot(qx - px, qy - py) || 1;
    const w = (wa + (wb - wa) * (i / last) ** 0.8) / 2;
    const nx = -(qy - py) / len;
    const ny = (qx - px) / len;
    const a = w * (0.82 + r() * 0.36);
    const b = w * (0.82 + r() * 0.36);
    left.push([x + nx * a, y + ny * a]);
    right.unshift([x - nx * b, y - ny * b]);
  });
  return poly([...left, ...right]);
}

/** Points along a curve from `a` to `d`, pulled towards `b` and `c`. */
function curve(a: Pt, b: Pt, c: Pt, d: Pt, steps: number): Pt[] {
  return Array.from({ length: steps }, (_, i): Pt => {
    const t = (i + 1) / steps;
    const u = 1 - t;
    const at = (k: 0 | 1) =>
      u * u * u * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t * t * t * d[k];
    return [at(0), at(1)];
  });
}

/** A joint's branch on one side, through every place a twig hangs from it: up
    and out of the joint, over in one bend, and down under its leaves. */
export function branch(
  seed: string,
  bough: number,
  start: Pt,
  points: readonly Pt[],
  scale: number
): Print {
  if (!points.length) return { flat: "", key: "" };
  const r = seeded("br" + seed);
  const b = BOUGHS[Math.floor(bough)];
  let flat = "";
  let key = "";

  const grow = (pts: readonly Pt[], arch: Arch, from: Pt, thick: number) => {
    const [sx, sy] = from;
    const [fx, fy] = pts[0];
    const end = pts.length - 1;
    // The more it carries, the lower it hangs. A short reach can't climb high.
    const rise = Math.min(
      arch.rise * scale * (1.28 - 0.1 * pts.length) * (0.85 + r() * 0.3),
      (fx - sx) * 0.85
    );
    /** How fast it moves outwards at each leaf, per px down. */
    const lean = pts.map((_, i) => {
      const [ax, ay] = pts[Math.max(0, i - 1)];
      const [cx, cy] = pts[Math.min(end, i + 1)];
      return end ? Math.max(0.04, (cx - ax) / Math.max(1, cy - ay)) : 0.26;
    });
    if (end) lean[0] *= 1.35;
    const pull = (fy - sy + rise) * 0.52;
    const line: Pt[] = [
      [sx - 3, sy + 1.5],
      ...curve(
        [sx - 3, sy + 1.5],
        [sx + (fx - sx) * (0.3 + 0.25 * Math.min(1, fy / 220)), sy - rise * 1.55],
        [fx - lean[0] * pull - 1, fy - pull - rise * 0.35],
        pts[0],
        Math.max(6, Math.min(10, Math.round((fy - sy + rise * 2) / 11)))
      ),
    ];
    const first = line.length;
    for (let i = 0; i < end; i++) {
      const [ax, ay] = pts[i];
      const [cx, cy] = pts[i + 1];
      const dy = cy - ay;
      // It springs out between two leaves, more where the way is long.
      const bow = Math.max(0.6, Math.min(9, (dy - 40) * 0.09));
      line.push(
        ...curve(
          [ax, ay],
          [ax + (lean[i] * dy) / 3 + bow, ay + dy / 3],
          [cx - (lean[i + 1] * dy) / 3 + bow, cy - dy / 3],
          [cx, cy],
          Math.max(3, Math.min(9, Math.round(dy / 15)))
        )
      );
    }
    // On past the last twig, to its own growing tip, springing out a little.
    const [x, y] = pts[end];
    const more = (13 + r() * 9) * scale;
    const away = lean[end] * more + (2 + r() * 4) * scale;
    line.push(
      ...curve(
        [x, y],
        [x + lean[end] * more * 0.4, y + more * 0.4],
        [x + away * 0.6, y + more * 0.75],
        [x + away, y + more],
        3
      )
    );
    const w = thick * (scale * 0.55 + 0.45);
    key += cane(line, w, 0.7, r);
    flat += cane(line.map(([lx, ly]): Pt => [lx - 1, ly + 0.8]), w * 0.85, 0.4, r);
    // The joints a branch has of its own: at the bend, and between leaves.
    const nodes = [line[Math.round(first * 0.45)], line[first + 1], line[first + 7]];
    nodes.forEach((at, i) => {
      if (!at || (i && r() < 0.35)) return;
      const next = line[line.indexOf(at) + 1] || at;
      const len = Math.hypot(next[0] - at[0], next[1] - at[1]) || 1;
      const nx = (-(next[1] - at[1]) / len) * 2.7 * scale;
      const ny = ((next[0] - at[0]) / len) * 2.7 * scale;
      key += sliver(at[0] - nx, at[1] - ny, at[0] + nx, at[1] + ny, 1.9 * scale, 0.5);
    });
  };

  const [sx, sy] = start;
  const fork = b.fork && points.length > b.fork ? b.fork : points.length;
  if (fork < points.length) grow(points.slice(fork), b.low!, [sx, sy + 1.5 * scale], 3.1);
  grow(points.slice(0, fork), b, start, 3.9);
  // the swelling where they leave the joint
  key += sliver(sx - 2, sy + 1, sx + 7 * scale, sy - 5 * scale, 3.6 * scale, 0.25);

  // Now and then a thin spare twig that never came to anything.
  if (r() < 0.36) {
    const up = r() < 0.6 ? 1 : -1;
    const long = (17 + r() * 11) * scale;
    const tip: Pt = [sx + long, sy - up * long * (0.35 + r() * 0.3)];
    const spare = curve([sx - 1, sy + 1], [sx + long * 0.3, sy - up * long * 0.5], [sx + long * 0.7, tip[1] - 2 * scale], tip, 5);
    key += cane([[sx - 1, sy + 1], ...spare], 1.8 * scale, 0.5, r);
  }
  return { flat, key };
}

/** The tip: joints closing up, then a whip that arches over. */
export interface CrownArt extends Print {
  twigs: string;
  /** Leaf positions in the order they appear as more jobs are found. */
  leaves: { x: number; y: number; angle: number; size: number }[];
}

/** `edge` is as far out as a leaf may reach. */
export function crown(h: number, w: number, oneSided: boolean, edge = Infinity): CrownArt {
  const s = h / 150;
  let flat = "";
  let key = "";
  // widths and lengths shrink together, so there is no jump at any joint
  const parts = [
    { len: 46, a: 0.8, b: 1 },
    { len: 32, a: 0.6, b: 0.76 },
    { len: 20, a: 0.42, b: 0.56 },
  ];
  const at = [0, 1.6, 3.2, 5.8];
  let y = h;
  const joints: Pt[] = [];
  parts.forEach((p, i) => {
    const len = p.len * s;
    const piece = internode({
      seed: "crown" + i,
      h: len,
      w0: w * p.a,
      w1: w * p.b,
      x0: at[i + 1] * s,
      x1: at[i] * s,
      top: "light",
      bottom: i ? "light" : "heavy",
    });
    y -= len;
    flat += move(piece.flat, 0, y);
    key += move(piece.key, 0, y);
    joints.push([at[i + 1] * s, y]);
  });
  const [tx, ty] = joints[2];
  const whip: Pt[] = [
    [tx, ty + 1],
    [tx + 1.6 * s, ty - 15 * s],
    [tx + 6 * s, ty - 29 * s],
    [tx + 15 * s, ty - 40 * s],
    [tx + 28 * s, ty - 45 * s],
    [tx + 41 * s, ty - 42 * s],
  ];
  key += limb(whip, w * 0.34, 1);
  flat += limb(
    whip.map(([x, yy]) => [x - 1.4, yy + 1]),
    w * 0.32,
    0.8
  );
  const hand = seeded("crown twigs");
  const twig = (from: Pt, to: Pt, lift: number) => {
    const dx = to[0] - from[0];
    const line = curve(
      from,
      [from[0] + dx * 0.3, from[1] + (to[1] - from[1]) * 0.7 - lift],
      [from[0] + dx * 0.68, to[1] - lift],
      to,
      6
    );
    return cane([from, ...line], 3.1 * s, 1.1, hand);
  };
  const R1: Pt = [tx + 45 * s, joints[1][1] - 16 * s];
  const L1: Pt = [-34 * s, joints[0][1] - 13 * s];
  const L2: Pt = [-19 * s, joints[2][1] - 14 * s];
  const R2: Pt = [36 * s, joints[0][1] + 5 * s];
  let twigs = "";
  twigs += twig([joints[1][0] + w * 0.32, joints[1][1]], R1, 6 * s);
  if (!oneSided) {
    twigs += twig([joints[0][0] - w * 0.4, joints[0][1]], L1, 5 * s);
    twigs += twig([joints[2][0] - w * 0.2, joints[2][1]], L2, 4 * s);
  }
  twigs += twig([joints[0][0] + w * 0.38, joints[0][1] + 1], R2, 3 * s);
  const tip = whip[5];
  const leaves = [
    { x: tip[0], y: tip[1], angle: 34, size: 0.92 },
    { x: R1[0], y: R1[1], angle: 12, size: 1 },
    { x: L1[0], y: L1[1], angle: 166, size: 1.02 },
    { x: L2[0], y: L2[1], angle: 196, size: 0.78 },
    { x: R2[0], y: R2[1], angle: 28, size: 0.86 },
    { x: tip[0] - 2, y: tip[1], angle: 4, size: 0.7 },
    { x: L1[0], y: L1[1], angle: 138, size: 0.84 },
    { x: R1[0], y: R1[1], angle: 47, size: 0.8 },
    { x: whip[4][0], y: whip[4][1], angle: -38, size: 0.62 },
    { x: L2[0], y: L2[1], angle: 156, size: 0.66 },
    { x: R2[0] - 3, y: R2[1], angle: 62, size: 0.62 },
    { x: whip[3][0], y: whip[3][1], angle: -104, size: 0.6 },
    { x: L1[0] + 3, y: L1[1], angle: 106, size: 0.6 },
    { x: tip[0] - 4, y: tip[1] + 1, angle: 71, size: 0.74 },
    { x: L2[0], y: L2[1], angle: 232, size: 0.56 },
    { x: R1[0], y: R1[1], angle: -22, size: 0.66 },
    { x: L1[0], y: L1[1], angle: 196, size: 0.64 },
    { x: R1[0] - 4, y: R1[1], angle: 82, size: 0.54 },
  ]
    .filter((l) => !oneSided || (l.x >= 0 && Math.abs(l.angle) < 90))
    .map((l) => {
      const size = l.size * (0.35 + 0.65 * s);
      const long = 55 * Math.max(0.3, Math.cos((l.angle * Math.PI) / 180));
      return { ...l, size: Math.min(size, Math.max(0.3, (edge - l.x) / long)) };
    });
  return { flat, key, twigs, leaves };
}

/** Shift path data made only of absolute M/L points. */
export function move(d: string, dx: number, dy: number): string {
  return d.replace(
    /([ML])(-?[\d.]+) (-?[\d.]+)/g,
    (_, c, x, y) => c + n1(+x + dx) + " " + n1(+y + dy)
  );
}

/** How far below its top the foot meets the ground. */
export const soil = (w: number) => (58 * w) / 32 + 1;

/** The foot: joints crowding together, roots, and the ground they stand in. */
export function foot(w: number, x0: number, span: [number, number]): Print & { h: number } {
  const k = w / 32;
  let flat = "";
  let key = "";
  const parts: [number, number, number][] = [
    [27, 1, 1.05],
    [18, 1.07, 1.13],
    [13, 1.16, 1.3],
  ];
  let y = 0;
  parts.forEach(([len, a, b], i) => {
    const p = internode({
      seed: "foot" + i,
      h: len * k,
      w0: w * a,
      w1: w * b,
      x0: x0 * (1 - i / 3),
      x1: x0 * (1 - (i + 1) / 3),
      top: i ? "light" : "heavy",
      bottom: "light",
    });
    flat += move(p.flat, 0, y);
    key += move(p.key, 0, y);
    y += len * k;
  });
  const g = soil(w);
  const r = seeded("roots");
  const half = (w * 1.32) / 2;
  // Roots run out along the ground, longer on one side than the other.
  const roots: Pt[][] = [
    [[-half * 0.7, y - 8 * k], [-half - 7 * k, y - 4 * k], [-half - 17 * k, y - 0.5], [-half - 34 * k, g + 2]],
    [[-half * 0.3, y - 1], [-half * 0.86, y + 2 * k], [-half - 8 * k, g + 5 * k], [-half - 15 * k, g + 6 * k]],
    [[half * 0.74, y - 10 * k], [half + 6 * k, y - 6 * k], [half + 13 * k, y - 1], [half + 25 * k, g + 2]],
    [[half * 0.4, y - 1], [half * 0.9, y + 2 * k], [half + 4 * k, g + 5.5 * k], [half + 19 * k, g + 7 * k]],
  ];
  for (const p of roots) {
    key += limb(p, 5 * k, 0.6);
    flat += limb(p.map(([x, yy]) => [x - 1.2, yy + 1.2] as Pt), 4.4 * k, 0.4);
  }
  key += sliver(-half * 0.9, y + 1, half * 0.96, y + 0.4, 3.4 * k, 0.6);
  key += sliver(-half * 0.2, g + 5 * k, half * 0.7, g + 5.6 * k, 1.5 * k, 0.4);
  key += ground(span[0], -half - 12 * k, g, r) + ground(half + 8 * k, span[1], g, r);
  return { flat, key, h: g + 14 * k };
}

/** A ground line cut in several strokes, heavier near x = 0. */
export function ground(from: number, to: number, y: number, r: Rand, flecks = true): string {
  let d = "";
  for (let x = from; x < to - 10; ) {
    const len = 90 + r() * 190;
    const end = Math.min(x + len, to);
    const mid = (x + end) / 2;
    const near = Math.max(0, 1 - Math.abs(mid) / (Math.max(Math.abs(from), Math.abs(to)) || 1));
    d += sliver(
      x,
      y + (r() - 0.5) * 1.6,
      end,
      y + (r() - 0.5) * 1.6,
      1 + near * 1.7 + r() * 0.5,
      0.3 + r() * 0.4
    );
    if (r() < 0.55 && near > 0.2 && flecks) {
      const sx = x + len * (0.2 + r() * 0.5);
      d += sliver(sx, y + 4 + r() * 3, sx + 9 + r() * 22, y + 4.4 + r() * 3, 1.1, 0.4);
    }
    x = end - 6 + (r() < 0.25 ? 14 : 0);
  }
  return d;
}

/** A folded day: a short length of stalk with one stub for each job. */
export function stubs(seed: string, count: number, h: number, w: number, both: boolean): string {
  const r = seeded("st" + seed);
  let d = "";
  const step = (h - 16) / Math.max(1, count);
  for (let i = 0; i < count; i++) {
    const side = both && i % 2 ? -1 : 1;
    const y = 9 + step * (i + 0.5);
    const len = 7 + r() * 8;
    d += sliver((side * w) / 2 - side, y, (side * w) / 2 + side * len, y - 2 - r() * 3, 2, 0.15);
  }
  return d;
}
