/* A bamboo shoot: overlapping sheaths, drawn from the ground up. */

import { limb, poly, sliver, seeded, type Pt } from "./ink";
import type { Print } from "./stalk";

/** Returns one print per sheath, lowest first, standing on y = 0. */
export function shoot(h: number): Print[] {
  const r = seeded("shoot");
  const n = 6;
  const out: Print[] = [];
  for (let i = 0; i < n; i++) {
    const base = -h * i * 0.133;
    const w = h * 0.185 * (1 - i * 0.118);
    const side = i % 2 ? 1 : -1;
    const tip = base - h * (0.345 - i * 0.004);
    const tx = side * w * 0.34;
    const j = () => (r() - 0.5) * h * 0.012;
    const edge: Pt[] = [
      [-w * 0.94, base + (i ? h * 0.018 : 0)],
      [-w * 1.04 + j(), base - h * 0.07],
      [-w * 0.92 + j(), base - h * 0.16],
      [tx - w * 0.3, tip + h * 0.055],
      [tx, tip],
      [tx + w * 0.34, tip + h * 0.06],
      [w * 0.96 + j(), base - h * 0.15],
      [w * 1.05 + j(), base - h * 0.06],
      [w * 0.95, base + (i ? h * 0.018 : 0)],
      [0, base + h * (i ? 0.034 : 0.008)],
    ];
    const flat = poly(edge.map(([x, y]) => [x - 1.6, y + 1.1] as Pt));
    let key = "";
    // contour, cut in separate strokes that miss each other at the corners
    const line = (a: Pt, b: Pt, w0: number, m = 0.4) => {
      key += sliver(a[0], a[1], b[0], b[1], w0 * (h / 170) + 0.5, m);
    };
    line(edge[0], edge[2], 1.7, 0.5);
    line(edge[2], edge[4], 2, 0.35);
    line(edge[4], edge[6], 2.5, 0.6);
    line(edge[6], edge[8], 3, 0.5);
    if (i) {
      line([edge[0][0], edge[0][1]], edge[9], 1.8, 0.6);
      line(edge[9], [edge[8][0], edge[8][1]], 2.8, 0.6);
    }
    // ribs gathering towards the tip, dense on the shaded side
    for (let k = 0; k < 8; k++) {
      const x = w * (0.86 - k * 0.2);
      const y0 = base - h * (0.004 + r() * 0.014);
      const reach = 0.66 - k * 0.055 + r() * 0.1;
      key += sliver(
        x,
        y0,
        x + (tx - x) * reach,
        y0 + (tip - y0) * reach,
        (2.5 - k * 0.24) * (h / 170) + 0.3,
        0.2 + r() * 0.2
      );
    }
    // the little blade each sheath ends in
    key += limb(
      [
        [tx, tip + h * 0.01],
        [tx + side * h * 0.022, tip - h * 0.03],
        [tx + side * h * 0.06, tip - h * 0.055],
      ],
      h * 0.022,
      0.6
    );
    out.push({ flat, key });
  }
  return out;
}
