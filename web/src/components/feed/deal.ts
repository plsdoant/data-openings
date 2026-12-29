/* Which side of which joint every job hangs on. A joint keeps its jobs while
   others go, so what's left closes up where the owner is looking, and the
   stalk gets about half a row shorter with every job passed. */

export type Side = "left" | "right";

export interface Knot {
  id: number;
  left: string[];
  right: string[];
  /** Spare length left by a two-line title, taken up by the next pass so that
      every pass shortens the stalk by the same half row. Below zero, the joint
      closes up a little instead. */
  slack: number;
  /** How far down the right side starts: half a row, unless closing up needed
      that room. */
  stagger: number;
  /** How it hung before each job left, so an undo puts it back exactly. */
  past: Hang[];
}

type Hang = Pick<Knot, "left" | "right" | "slack" | "stagger">;

interface Place {
  knot: number;
  side: Side;
  at: number;
}

export interface Deal {
  oneSided: boolean;
  groups: Map<string, Knot[]>;
  /** Where jobs hung before they left, so an undo puts them straight back. */
  lost: Map<string, Place>;
  /** Row heights as last seen on screen. Rows not listed are one line high. */
  heights: Map<string, number>;
}

export const ROWS = 5;
export const ROW = 48;
export const STAGGER = 24;
// How much of the space under its rows a joint may give up by closing up: all
// of it above another joint, less above the next day's line.
const TUCK = -20;
const TUCK_LAST = -8;

export const newDeal = (oneSided: boolean, heights: Deal["heights"]): Deal => ({
  oneSided,
  groups: new Map(),
  lost: new Map(),
  heights,
});

function height(h: Pick<Hang, "left" | "right" | "stagger">, deal: Deal): number {
  const sum = (ids: string[]) =>
    ids.reduce((n, id) => n + (deal.heights.get(id) || ROW), 0);
  return Math.max(
    sum(h.left),
    h.right.length ? sum(h.right) + (deal.oneSided ? 0 : h.stagger) : 0
  );
}

/** Bring a joint down to `target` with as little fuss as possible. At most the
    last job of one side goes over to the other; everything else stays on its
    side. Where two-line titles defeat that, the right side starts higher. */
function even(knot: Knot, deal: Deal, target: number, tuck: number) {
  knot.slack = 0;
  if (deal.oneSided) return;
  const { left, right } = knot;
  const ways: { cost: number; left: string[]; right: string[] }[] = [
    { cost: 0, left, right },
    { cost: 2, left: [...left, ...right.slice(-1)], right: right.slice(0, -1) },
    { cost: 2, left: left.slice(0, -1), right: [...right, ...left.slice(-1)] },
  ];
  let best: Hang | null = null;
  let least = Infinity;
  for (const way of ways) {
    if (!way.left.length && way.right.length) continue;
    const from = way.right.length && right.length ? knot.stagger : STAGGER;
    for (const stagger of [from, 12, 0]) {
      if (stagger > from) continue;
      const hang = { left: way.left, right: way.right, stagger, slack: 0 };
      const over = height(hang, deal) - target;
      const cost =
        Math.max(0, over + tuck) * 100 + way.cost + (over > 0 ? 1 : 0) + (stagger < from ? 3 : 0);
      if (cost < least) {
        least = cost;
        best = hang;
      }
    }
  }
  if (!best) return;
  knot.left = best.left;
  knot.right = best.right;
  knot.stagger = best.stagger;
  if (target && best.left.length) knot.slack = Math.max(tuck, target - height(best, deal));
}

function fill(ids: string[], first: number, oneSided: boolean): Knot[] {
  const out: Knot[] = [];
  const size = oneSided ? ROWS : ROWS * 2;
  for (let at = 0; at < ids.length; at += size) {
    const some = ids.slice(at, at + size);
    out.push({
      id: first + at / size,
      left: oneSided ? [] : some.filter((_, i) => i % 2 === 0),
      right: oneSided ? some : some.filter((_, i) => i % 2 === 1),
      slack: 0,
      stagger: STAGGER,
      past: [],
    });
  }
  return out;
}

/** How far `knot` may close up, once only the jobs that `stay` are left. */
const tuckOf = (knots: Knot[], knot: Knot, stay: (id: string) => boolean) =>
  knots.slice(knots.indexOf(knot) + 1).some((k) => k.left.some(stay) || k.right.some(stay))
    ? TUCK
    : TUCK_LAST;

const hang = ({ left, right, slack, stagger }: Knot): Hang => ({ left, right, slack, stagger });

/** Back to how the joint hung the last time it held exactly these jobs. */
function recall(k: Knot): boolean {
  const now = new Set([...k.left, ...k.right]);
  const at = k.past.findLastIndex(
    (h) =>
      h.left.length + h.right.length === now.size &&
      h.left.every((id) => now.has(id)) &&
      h.right.every((id) => now.has(id))
  );
  if (at < 0) return false;
  Object.assign(k, k.past[at]);
  k.past = k.past.slice(0, at);
  return true;
}

/** Bring one group up to date with the jobs now in it. Running it twice with
    the same jobs changes nothing. */
function update(deal: Deal, key: string, ids: string[]): Knot[] {
  let knots = deal.groups.get(key);
  if (!knots) {
    knots = fill(ids, 0, deal.oneSided);
    deal.groups.set(key, knots);
    return knots;
  }
  const now = new Set(ids);
  const had = new Set<string>();
  for (const k of knots) {
    const before = height(k, deal) + k.slack;
    let gone = 0;
    for (const side of ["left", "right"] as const) {
      k[side].forEach((id, at) => {
        had.add(id);
        if (now.has(id)) return;
        gone++;
        deal.lost.set(key + "|" + id, { knot: k.id, side, at });
      });
    }
    if (!gone) continue;
    k.past = [...k.past.slice(-49), hang(k)];
    k.left = k.left.filter((id) => now.has(id));
    k.right = k.right.filter((id) => now.has(id));
    even(k, deal, before - gone * STAGGER, tuckOf(knots, k, (id) => now.has(id)));
  }

  const back = ids
    .filter((id) => !had.has(id))
    .map((id) => ({ id, was: deal.lost.get(key + "|" + id) }))
    .sort((a, b) => (a.was?.at ?? 99) - (b.was?.at ?? 99));
  const touched = new Map<Knot, number>(); // and how long each should now be
  const size = deal.oneSided ? ROWS : ROWS * 2;
  for (const { id, was } of back) {
    let knot = was && knots.find((k) => k.id === was.knot);
    if (!knot) {
      // New to this group: beside the job it follows, if there's room.
      const after = ids[ids.indexOf(id) - 1];
      const i = knots.findIndex((k) => k.left.includes(after) || k.right.includes(after));
      const free = (k?: Knot) => k && k.left.length + k.right.length < size;
      knot = [knots[i], knots[i + 1]].find(free);
      if (!knot) {
        const prev = knots[i]?.id ?? (knots[0]?.id ?? 1) - 2;
        const next = knots[i + 1]?.id ?? prev + 2;
        knot = { id: (prev + next) / 2, left: [], right: [], slack: 0, stagger: STAGGER, past: [] };
        knots.splice(i + 1, 0, knot);
      }
    }
    const full = knot.left.length + knot.right.length;
    const tall =
      touched.get(knot) ?? (full ? height(knot, deal) + knot.slack : 0);
    if (was) knot[was.side].splice(was.at, 0, id);
    else knot[deal.oneSided || knot.left.length > knot.right.length ? "right" : "left"].push(id);
    touched.set(knot, tall && tall + STAGGER);
  }
  touched.forEach((target, k) => {
    if (!recall(k)) even(k, deal, target, tuckOf(knots, k, () => true));
  });
  return knots;
}

export function redeal(deal: Deal, groups: Map<string, string[]>): Map<string, Knot[]> {
  for (const key of deal.groups.keys()) if (!groups.has(key)) update(deal, key, []);
  const out = new Map<string, Knot[]>();
  for (const [key, ids] of groups) {
    const knots = update(deal, key, ids).filter((k) => k.left.length + k.right.length);
    const last = knots.at(-1);
    // the joint that was below it may be gone by now
    if (last && last.slack < TUCK_LAST) knots[knots.length - 1] = { ...last, slack: TUCK_LAST };
    out.set(key, knots);
  }
  return out;
}

/** The job that will hang where this one does, once `gone` have left. */
export function heir(deal: Deal, id: string, gone: Set<string>): string | undefined {
  for (const knots of deal.groups.values())
    for (const k of knots)
      for (const side of ["left", "right"] as const) {
        const at = k[side].indexOf(id);
        if (at < 0) continue;
        const copy: Knot = {
          ...k,
          left: k.left.filter((x) => !gone.has(x)),
          right: k.right.filter((x) => !gone.has(x)),
        };
        const n = k.left.length + k.right.length - copy.left.length - copy.right.length;
        const above = k[side].slice(0, at).filter((x) => !gone.has(x)).length;
        even(copy, deal, height(k, deal) + k.slack - n * STAGGER, tuckOf(knots, k, (x) => !gone.has(x)));
        return copy[side][above];
      }
  return undefined;
}
