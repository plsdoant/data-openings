/* Small drawings that sit beside words: flowers, strips, a shoot tip, and the
   few icons the interface needs, all cut the same way. */

import { limb, n1, poly, sliver, type Pt } from "./ink";

/** One notched petal of a flower of radius R, pointing up from the centre. */
export function petal(R: number): string {
  return poly([
    [0, -0.09 * R],
    [R * 0.44, -R * 0.5],
    [R * 0.25, -R],
    [0.02 * R, -R * 0.84],
    [-R * 0.21, -R * 1.02],
    [-R * 0.42, -R * 0.52],
  ]);
}

/** The petal's outline as a cut of its own, for petals not yet filled. */
export function petalHollow(R: number): string {
  const inner: Pt[] = [
    [0, -0.34 * R],
    [R * 0.27, -R * 0.54],
    [R * 0.15, -R * 0.8],
    [0, -R * 0.69],
    [-R * 0.12, -R * 0.82],
    [-R * 0.26, -R * 0.55],
  ];
  return petal(R) + poly(inner.reverse());
}

/** Paper strip tied on with a thread. Hangs from 0,0. */
export const STRIP = {
  thread: sliver(0, 0, 0.6, 6.4, 1.3, 0.3),
  paper: poly([
    [-3.4, 5.8],
    [3.7, 6.2],
    [3.2, 24.6],
    [-3.9, 25.6],
  ]),
  fold: sliver(-1.6, 9.5, -1.9, 21.5, 1.3, 0.3),
};

/** A closed bud on its stem. */
export const BUD = {
  flat: poly([[-3.6, 1.6], [-3, -3.4], [0.4, -8], [3.4, -3], [3.5, 2], [0, 4.8]]),
  key:
    sliver(0.2, 3.6, -1.4, 9, 2.1, 0.3) +
    sliver(-3.5, 2.4, 0.5, -8.6, 1.5, 0.35) +
    sliver(0.4, -8.6, 3.4, 3, 2.7, 0.6) +
    sliver(-3.6, 1.2, 0.4, 5.2, 2, 0.5) +
    sliver(3.8, 0.4, -0.2, 5.2, 2.6, 0.45) +
    sliver(0.5, -5.6, 0.2, 3, 1.1, 0.6),
};

/** The shoot from the login page, small: a round foot, sheaths wrapping over
    each other, and a tip that leans. */
export const TIP = {
  flat: poly([[-4.4, 7.6], [-5, 3.4], [-4, -1.4], [-1.6, -5.4], [2, -8.8], [2.2, -5], [4, -1], [4.9, 3.6], [4.2, 7.6]]),
  key:
    limb([[-4.3, 7.8], [-5.1, 3.2], [-4, -1.6], [-1.6, -5.6], [2.3, -9.2]], 1.5, 0.7) +
    limb([[2.2, -9.2], [2.2, -5], [4.1, -1], [5, 3.6], [4.2, 7.8]], 0.8, 2.7) +
    limb([[-4.8, 7.4], [0, 8.2], [4.8, 7.4]], 1, 1.6) +
    limb([[-5, 2.8], [-1.6, 4.6], [1.6, 2.4], [3, -1.8]], 1.7, 0.7) +
    limb([[3.9, -1.4], [1.6, 0], [-0.8, -1.6], [-1.2, -5]], 1.6, 0.6),
};

export const ICON = {
  cross:
    sliver(-5.4, -5, 5.2, 5.4, 2.1, 0.42) + sliver(5, -5.4, -5.3, 5, 1.8, 0.55),
  /** Points down; turned on its side when what it opens is closed. */
  arrow: sliver(-5.6, -2.7, 0.5, 3.4, 2, 0.5) + sliver(5.5, -3, -0.5, 3.4, 1.8, 0.5),
  // Both solid outlines, so nothing breaks up at this size.
  mail:
    "M-7.6 -5.4L7.4 -5.7L7.7 5.3L-7.4 5.6ZM-5.7 -2.6L-5.6 3.8L5.9 3.6L5.7 -2.8L.1 1.9ZM-4.6 -3.8L.1 -.2L4.7 -4Z",
  posting:
    "M-5.9 -7.4L2.3 -7.5L6 -3.6L5.8 7.4L-5.7 7.3ZM-4.1 -5.7L-3.9 5.6L4.1 5.7L4.2 -2.4L.9 -2.3L.8 -5.8Z",
} as const;

export const underline = (w: number) =>
  `M0 ${n1(1.4)}L${n1(w * 0.34)} 0L${n1(w)} ${n1(1.1)}L${n1(w * 0.36)} ${n1(2.6)}Z`;
