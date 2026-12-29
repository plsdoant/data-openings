/* How one job's leaf hangs. Everything varies for a reason: older days are
   drier and droop more, lower rows on a branch have longer leaves, and the
   rest comes from the job's own seed, so it never changes between visits. */

import { limb, seeded } from "./ink";
import { LEAF_SETS, type LeafKind } from "./leaves";
import { attach, type Reach } from "./stalk";

export interface LeafPose {
  /** Symbol id in <PlantDefs>. */
  leaf: string;
  twig: string;
  x: number;
  y: number;
  angle: number;
  sx: number;
  sy: number;
}

export function leafId(kind: LeafKind, index: number) {
  return `leaf-${kind}-${index}`;
}

export function pose(
  id: string,
  slot: number,
  bough: number,
  days: number,
  isNew: boolean,
  reach: Reach,
  drop: number
): LeafPose {
  const r = seeded("leaf" + id);
  const [ax, ay] = attach(id, slot, bough, reach, drop);
  const age = Math.min(days, 14) / 14;
  const dry = r() < (age - 0.3) * 1.25;
  const kind: LeafKind = isNew ? "fresh" : dry ? "dry" : "leaf";
  const set = LEAF_SETS[kind];
  const index = Math.floor(r() * set.length);
  const length = set[index].length;

  const tw = (reach.twig + r() * reach.twigVary) * (1 - slot * 0.08);
  const ty = (-4 + r() * 9) * (reach.leaf * 0.6 + 0.4);
  const x = ax + tw;
  const y = ay + ty;

  // One in six hangs steeply enough to cross the leaf below it.
  const steep = r() < 0.17 ? 24 : 0;
  let angle = isNew
    ? -20 + r() * 30
    : Math.min(66, -13 + r() * 36 + steep + age * 13);
  let sx = reach.leaf * (0.8 + r() * 0.24 + slot * 0.035);
  // Where there's little room it hangs instead, and only then is it shorter.
  const room = (reach.edge - x) / (length * sx);
  if (Math.cos((angle * Math.PI) / 180) > room)
    angle = Math.min(isNew ? 44 : 54, (Math.acos(Math.min(1, room)) * 180) / Math.PI);
  const most = (reach.edge - x) / Math.max(0.35, Math.cos((angle * Math.PI) / 180));
  if (length * sx > most) sx = Math.max(reach.leaf * 0.55, most / length);
  const sy = Math.min(sx * 1.25, reach.leaf * (0.84 + r() * 0.34));

  const twig = limb(
    [
      [ax - 0.6, ay],
      [ax + tw * 0.48, ay + ty * 0.25 - 1.5 * reach.line],
      [x + 0.8, y],
    ],
    2.5 * reach.line,
    1.3 * reach.line
  );
  return { leaf: leafId(kind, index), twig, x, y, angle, sx, sy };
}

export const poseTransform = (p: LeafPose) =>
  `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) rotate(${p.angle.toFixed(1)}) scale(${p.sx.toFixed(3)} ${p.sy.toFixed(3)})`;
