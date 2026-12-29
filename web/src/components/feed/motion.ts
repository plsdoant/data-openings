/* Everything that moves. Only what the owner just did moves, and nothing here
   delays the next action. */

import { calm } from "../hooks";
import { tube } from "../plant/stalk";

const EASE = "cubic-bezier(.2, .7, .3, 1)";

export interface Snapshot {
  tops: Map<string, number>;
  /** Topmost visible row, kept still if the page changes above it. */
  hold: { id: string; top: number; day: string | undefined } | null;
  /** Which side each row was on, and the middle of its title. */
  sides: Map<string, { side: string; mid: number }>;
}

function sideOf(el: HTMLElement): { side: string; mid: number } | null {
  const side = el.parentElement?.dataset.side;
  const title = el.querySelector("h3 span")?.getBoundingClientRect();
  return side && title ? { side, mid: title.left + title.width / 2 } : null;
}

const flips = (root: HTMLElement) =>
  root.querySelectorAll<HTMLElement>("[data-flip]");

export const dayOf = (el: HTMLElement) =>
  el.closest<HTMLElement>("[data-segment]")?.dataset.segment;

/** Where everything near the screen is right now. */
export function snapshot(root: HTMLElement): Snapshot {
  const tops = new Map<string, number>();
  const sides: Snapshot["sides"] = new Map();
  let hold: Snapshot["hold"] = null;
  const limit = window.innerHeight + 500;
  flips(root).forEach((el) => {
    const box = el.getBoundingClientRect();
    if (box.bottom < -500 || box.top > limit) return;
    const key = el.dataset.flip!;
    tops.set(key, box.top);
    if (!key.startsWith("j:")) return;
    const at = sideOf(el);
    if (at) sides.set(key, at);
    if (!hold && box.top >= 40)
      hold = { id: key.slice(2), top: box.top, day: dayOf(el) };
  });
  return { tops, hold, sides };
}

/** Slide everything from where it was to where it now is. Where the stalk is
    closing up, a plain length of it fills in, so it never comes apart. */
export function settle(root: HTMLElement, before: Snapshot, ms: number) {
  if (calm()) return;
  const els = [...flips(root)];
  for (const el of els)
    for (const a of el.getAnimations()) if (a.id === "settle") a.cancel();
  const now = new Map<HTMLElement, number>();
  const limit = window.innerHeight + 500;
  for (const el of els) {
    const box = el.getBoundingClientRect();
    if (box.bottom > -500 && box.top < limit) now.set(el, box.top);
  }
  const own = (el: HTMLElement): number | null => {
    const was = before.tops.get(el.dataset.flip!);
    const is = now.get(el);
    return was === undefined || is === undefined ? null : was - is;
  };
  /** How far this has to come, all told: its own slide, or its parent's. */
  const travel = (el: HTMLElement): number => {
    for (let p: HTMLElement | null | undefined = el; p; p = p.parentElement?.closest<HTMLElement>("[data-flip]")) {
      const d = own(p);
      if (d !== null) return d;
    }
    return 0;
  };
  const above = (el: HTMLElement) => {
    const parent = el.parentElement?.closest<HTMLElement>("[data-flip]");
    return parent ? travel(parent) : 0;
  };
  const timing = { id: "settle", duration: ms, easing: EASE };

  const pieces = els.filter((el) => el.dataset.piece);
  pieces.forEach((el, i) => {
    el.querySelector(":scope > .closing")?.remove();
    if (!now.has(el)) return;
    const gap = travel(el) - (i ? travel(pieces[i - 1]) : 0);
    if (gap < 8) return;
    const width = Number(el.dataset.piece);
    // It fits between the two joints, so both keep their white.
    const long = gap - 6;
    const art = tube(long, width);
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "closing");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("viewBox", `-30 0 60 ${long}`);
    svg.style.cssText = `top:${3 - gap}px;height:${long}px`;
    svg.innerHTML = `<path d="${art.flat}" fill="var(--flat)"/><path d="${art.key}" fill="var(--key)"/>`;
    el.prepend(svg);
    // Cut away from the top as fast as the piece below comes up.
    const run = svg.animate(
      [{ clipPath: "inset(0)" }, { clipPath: `inset(${gap}px 0 0)` }],
      timing
    );
    const done = () => svg.remove();
    run.finished.then(done, done);
  });

  now.forEach((_, el) => {
    const by = own(el);
    if (by === null) return;
    // Take off what the parent already moves by.
    const dy = by - above(el);
    if (Math.abs(dy) >= 0.5)
      el.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }], timing);
  });

  // The one job that changes sides walks across; its leaf grows on the far side.
  now.forEach((_, el) => {
    const was = before.sides.get(el.dataset.flip!);
    const is = was && sideOf(el);
    if (!is || is.side === was.side) return;
    for (const words of el.querySelectorAll<HTMLElement>("h3, .line-two"))
      words.animate([{ transform: `translateX(${was.mid - is.mid}px)` }, { transform: "none" }], {
        id: "settle",
        duration: 280,
        easing: "cubic-bezier(.45, .05, .25, 1)",
      });
    growLeaf(el.querySelector(".blade"));
  });
}

let falling = 0;
let lastPass = 0;

/** A quick run of passes is work, not a show: no leaves after the first. */
export function passedQuickly(): boolean {
  const now = performance.now();
  const quick = now - lastPass < 500;
  lastPass = now;
  return quick;
}

/** Where a leaf let go here comes to rest: the ground if it's in sight,
    otherwise the bottom of the window (or the tabs, on a phone). */
function floor(): { y: number; ground: boolean } {
  const tabs = document.querySelector<HTMLElement>(".tabs");
  const bar = tabs && getComputedStyle(tabs).position === "fixed" ? tabs.offsetHeight : 0;
  const edge = window.innerHeight - bar - 3;
  let line = Infinity;
  const soil = document.querySelector<HTMLElement>("[data-soil]");
  if (soil) {
    line = Number(soil.dataset.soil) - window.scrollY;
    // Where it will be, not where it is on its way there.
    for (let el: HTMLElement | null = soil; el; el = el.offsetParent as HTMLElement | null)
      line += el.offsetTop;
  }
  return line < edge && line > 120 ? { y: line, ground: true } : { y: edge, ground: false };
}

/** Let one leaf go. Every fall has its own number of swings, tumble and lift.
    It lands, lies there a moment, and is gone. */
export function dropLeaf(blade: Element | null | undefined, delay = 0, limit = 3) {
  if (!blade || calm() || falling >= limit) return;
  const box = blade.getBoundingClientRect();
  if (box.bottom < 0 || box.top > window.innerHeight || !box.width) return;
  const use = blade.querySelector("use");
  const matrix = (blade.parentElement as unknown as SVGGElement).getScreenCTM();
  if (!use || !matrix) return;

  const r = Math.random;
  const away = matrix.a < 0 ? -1 : 1;
  const sprig = blade.closest<SVGElement>("svg")!;
  const el = document.createElement("div");
  el.className = "falling";
  el.setAttribute("aria-hidden", "true");
  el.style.setProperty("--flat", sprig.style.getPropertyValue("--flat"));
  const angle = (Math.atan2(matrix.b, matrix.a) * 180) / Math.PI;
  const flipped = matrix.a * matrix.d - matrix.b * matrix.c < 0;
  const sx = Math.hypot(matrix.a, matrix.b);
  const sy = Math.hypot(matrix.c, matrix.d) * (flipped ? -1 : 1);
  el.innerHTML = `<svg width="1" height="1"><g transform="scale(${sx} ${sy})">${use.outerHTML}</g></svg>`;
  el.style.cssText += `left:${matrix.e}px;top:${matrix.f}px;transform:rotate(${angle}deg)`;
  document.body.append(el);
  falling++;

  // By the next frame the stalk has its new length, and the ground its place.
  requestAnimationFrame(() => {
    const { y: rest, ground } = floor();
    if (ground) {
      el.style.position = "absolute";
      el.style.top = `${matrix.f + window.scrollY}px`;
    }
    const drop = Math.max(30, rest - matrix.f - 2 - r() * 4);
    const swings = 1 + Math.floor(r() * 3) + (r() < 0.4 ? 0.5 : 0);
    const sway = (22 + r() * 30) / Math.sqrt(swings);
    const drift = away * (8 + r() * 46);
    const tilt = 12 + r() * 20;
    const lift = 5 + r() * 12;
    const first = r() < 0.5 ? 1 : -1;
    // It ends up lying flat, on whichever side was nearer, or after a tumble.
    const lying = (r() - 0.5) * 16 + Math.round((angle + (r() < 0.35 ? away * 200 : 0)) / 180) * 180;
    const steps = 20;
    const frames: Keyframe[] = Array.from({ length: steps + 1 }, (_, i) => {
      const t = i / steps;
      const phase = t * swings * Math.PI * 2;
      const calmer = Math.min(1, t * 3) * Math.min(1, (1 - t) * 3.5);
      const x = drift * t + first * sway * Math.sin(phase) * calmer;
      // It hangs for a moment at each turn, sometimes rising a little.
      const y = drop * t ** 1.45 - lift * Math.sin(phase) ** 2 * (1 - t);
      const turn = angle + (lying - angle) * t ** 1.3 + first * tilt * Math.sin(phase + 0.5) * calmer;
      const flat = t < 0.8 ? 1 : 1 - (t - 0.8) * 1.2;
      return {
        transform: `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scaleY(${flat.toFixed(2)}) rotate(${turn.toFixed(1)}deg)`,
      };
    });
    const landed = el.animate(frames, {
      duration: Math.min(1000, 520 + drop * 0.7 + r() * 140),
      delay,
      fill: "both",
    });
    landed.finished.then(
      () => {
        falling--;
        const gone = () => el.remove();
        el.animate([{ opacity: 1 }, { opacity: 0 }], {
          duration: 220,
          delay: 480 + r() * 320,
          fill: "both",
        }).finished.then(gone, gone);
      },
      () => {
        falling--;
        el.remove();
      }
    );
  });
}

/** A leaf coming back grows out from its twig. */
export function growLeaf(blade: Element | null | undefined) {
  if (!blade || calm()) return;
  blade.animate([{ transform: "scale(0)" }, { transform: "scale(1)" }], {
    duration: 200,
    easing: EASE,
  });
}
