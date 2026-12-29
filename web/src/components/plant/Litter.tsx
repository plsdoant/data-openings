"use client";

import React, { memo, useMemo } from "react";
import { seeded } from "./ink";
import { LEAF_SETS } from "./leaves";
import { leafId } from "./pose";
import { tone } from "./Plant";
import { ground } from "./stalk";

/** Leaves lying along a ground line, heaped a little towards one side. */
export const PlantLitter = memo(function PlantLitter({
  leaves,
  width,
}: {
  leaves: { id: string; days: number }[];
  width: number;
}) {
  const line = useMemo(() => ground(0, width, 0, seeded("litter")), [width]);
  const spread = Math.min(width * 0.8, 120 + leaves.length * 22);
  return (
    <svg className="litter" width={width} height="58" viewBox={`0 -46 ${width} 58`} aria-hidden="true" focusable="false">
      <path d={line} fill="var(--key)" />
      {leaves.map(({ id, days }) => {
        const r = seeded("lie" + id);
        const kind = r() < 0.55 ? "dry" : "leaf";
        const index = Math.floor(r() * LEAF_SETS[kind].length);
        const x = width * 0.06 + ((r() + r() + r() * 0.6) / 2.6) * spread;
        const depth = r();
        const y = 1 - depth * Math.min(16, leaves.length * 0.5);
        const back = r() < 0.5;
        const angle = (back ? 180 : 0) + (r() - 0.5) * 34;
        const s = 0.62 + r() * 0.34;
        return (
          <g key={id} style={tone(Math.max(6, days + 4))}>
            <use
              href={"#" + leafId(kind, index)}
              transform={`translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${angle.toFixed(1)}) scale(${s.toFixed(2)} ${(s * (back ? -0.62 : 0.62)).toFixed(2)})`}
            />
          </g>
        );
      })}
    </svg>
  );
});
