/* The small stalks in the Tracker's strip: one application each, standing on
   y = 0 and growing upwards. */

import { n1, poly, seeded, sliver, type Pt } from "./ink";
import { LEAF_SETS } from "./leaves";
import type { Print } from "./stalk";

export interface Sprout extends Print {
  /** Where its flower sits. */
  x: number;
  y: number;
  /** Its leaves, as transforms of the big plant's own shapes. */
  leaves: { shape: number; at: string }[];
}

/** Which of the big plant's leaves still read at this size. */
const SMALL = [0, 2, 3, 7];

/** `room` is the distance to the next stalk, which limits its leaves. */
export function sprout(id: string, h: number, room: number): Sprout {
  const r = seeded("sprout" + id);
  const w = Math.min(3.8, 1.6 + room * 0.15);
  // One to three degrees out of true, and a slight bend on the way up.
  const lean = h * (0.018 + r() * 0.036) * (r() < 0.5 ? -1 : 1);
  const bend = (r() - 0.5) * Math.min(3, h * 0.05);
  const at = (t: number): Pt => [lean * t + bend * Math.sin(t * Math.PI), -h * t];
  let flat = "";
  let key = "";
  // short lengths with a gap at every joint, like the big one
  const joints = Math.max(1, Math.round(h / 19));
  for (let i = 0; i < joints; i++) {
    const a = at(i / joints);
    const b = at((i + 1) / joints);
    const wa = w * (1 - (0.4 * i) / joints);
    const wb = w * (1 - (0.4 * (i + 1)) / joints);
    const gap = i ? 0.9 : 0;
    flat += poly([
      [a[0] - wa / 2, a[1] - gap],
      [b[0] - wb / 2, b[1]],
      [b[0] + wb / 2, b[1]],
      [a[0] + wa / 2, a[1] - gap],
    ]);
    key += sliver(a[0] + wa * 0.42, a[1] - gap, b[0] + wb * 0.42, b[1], w * 0.52, 0.4);
    key += sliver(a[0] - wa * 0.5, a[1] - gap, b[0] - wb * 0.5, b[1], 0.8, 0.5);
    if (i) key += sliver(a[0] - wa * 0.85, a[1] + 0.2, a[0] + wa * 0.95, a[1] - 0.3, 1.2, 0.6);
  }
  // a leaf or two at the joints, as long as the neighbours allow
  const reach = Math.min(13, room * 0.8);
  const leaves: Sprout["leaves"] = [];
  let side = r() < 0.5 ? -1 : 1;
  for (let i = 1; i < joints; i++) {
    if (r() < 0.25) continue;
    const [x, y] = at(i / joints);
    const shape = SMALL[Math.floor(r() * SMALL.length)];
    const long = reach * (0.72 + r() * 0.4);
    const sx = long / LEAF_SETS.leaf[shape].length;
    const turn = -34 + r() * 58;
    leaves.push({
      shape,
      at: `translate(${n1(x + side * w * 0.4)} ${n1(y)}) scale(${side} 1) rotate(${n1(turn)}) scale(${sx.toFixed(3)} ${(sx * (1 + r() * 0.35)).toFixed(3)})`,
    });
    side = r() < 0.8 ? -side : side;
  }
  const [x, y] = at(1);
  return { flat, key, x, y, leaves };
}
