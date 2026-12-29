"use client";

import React, { useLayoutEffect, useRef } from "react";
import {
  attach,
  branch,
  internode,
  stubs,
  type Reach,
} from "../plant/stalk";
import type { Pt } from "../plant/ink";

interface ArtProps {
  seed: string;
  width: number;
  x0: number;
  x1: number;
  top: "heavy" | "light";
  bottom: "heavy" | "light";
  reach: Reach;
  /** Changes whenever rows come, go or change places. */
  rows: string;
  /** Folded: draw this many stubs in place of branches. */
  stubs?: number;
  both?: boolean;
  /** How the branch on each side grows. */
  boughs: [number, number];
  /** From the joint down to the first row of each side. */
  drops: [number, number];
}

/** The stalk and branches behind one stretch of rows. Rows can be any height,
    so this measures them and draws to fit, without going through React. */
export function InternodeArt(props: ArtProps) {
  const ref = useRef<SVGSVGElement>(null);
  const latest = useRef(props);
  latest.current = props;
  const drawn = useRef("");

  const draw = useRef(() => {
    const svg = ref.current;
    const box = svg?.parentElement;
    if (!svg || !box) return;
    const p = latest.current;
    const h = box.offsetHeight;
    const rows = [...box.querySelectorAll<HTMLElement>("[data-job]")].map(
      (el) => ({
        id: el.dataset.job!,
        y: el.offsetTop,
        left: el.parentElement!.dataset.side === "left",
      })
    );
    const key = [h, p.width, p.x0, p.x1, p.top, p.bottom, p.stubs, p.reach.edge, p.boughs, p.drops, ...rows.map((r) => r.id + r.y)].join();
    if (key === drawn.current) return;
    drawn.current = key;

    const [culmFlat, culmKey, lFlat, lKey, rFlat, rKey] = svg.querySelectorAll("path");
    const culm = internode({
      seed: p.seed, h, w0: p.width, w1: p.width + 0.6, x0: p.x0, x1: p.x1, top: p.top, bottom: p.bottom,
    });
    culmFlat.setAttribute("d", culm.flat);
    culmKey.setAttribute(
      "d",
      culm.key + (p.stubs ? stubs(p.seed, p.stubs, h, p.width, !!p.both) : "")
    );
    for (const left of [true, false]) {
      const bough = p.boughs[left ? 0 : 1];
      const drop = p.drops[left ? 0 : 1];
      const pts = rows
        .filter((r) => r.left === left)
        .map((r, i): Pt => {
          const [ax, ay] = attach(r.id, i, bough, p.reach, drop);
          return [ax, r.y + ay];
        });
      const art = branch(
        p.seed + (left ? "L" : "R"),
        bough,
        [p.width / 2 + p.x0 * (left ? -1 : 1), left ? 2.5 : 4],
        pts,
        p.reach.line
      );
      (left ? lFlat : rFlat).setAttribute("d", art.flat);
      (left ? lKey : rKey).setAttribute("d", art.key);
    }
  }).current;

  useLayoutEffect(() => {
    const watch = new ResizeObserver(draw);
    watch.observe(ref.current!.parentElement!);
    return () => watch.disconnect();
  }, [draw]);

  // The observer covers the first drawing and every change of height; this
  // covers rows changing places without one.
  useLayoutEffect(() => {
    if (drawn.current) draw();
  });

  return (
    <svg ref={ref} className="internode" width="1" height="1" aria-hidden="true" focusable="false">
      <path fill="var(--flat)" />
      <path fill="var(--key)" />
      <g transform="scale(-1 1)">
        <path fill="var(--flat)" />
        <path fill="var(--key)" />
      </g>
      <path fill="var(--flat)" />
      <path fill="var(--key)" />
    </svg>
  );
}
