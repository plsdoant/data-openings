"use client";

import React, { useMemo } from "react";
import { limb, sliver, seeded, type Pt } from "./ink";
import { Ink, tone } from "./Plant";
import { attach, boughs, branch, ground, internode, move, ROOMY } from "./stalk";

/** A stalk with twigs and no leaves: loading, or nothing to show. */
export function BareStalk({ height, days = 3 }: { height: number; days?: number }) {
  const art = useMemo(() => {
    const parts = [];
    const each = 270;
    for (let y = 0, i = 0; y < height; y += each, i++) {
      const h = Math.min(each, height - y);
      const culm = internode({
        seed: "bare" + i, h, w0: 26, w1: 26.4,
        x0: Math.sin(i * 1.7) * 2, x1: Math.sin((i + 1) * 1.7) * 2,
        top: i ? "light" : "heavy", bottom: "light",
      });
      const twigs = ([-1, 1] as const).map((side) => {
        const r = seeded("twig" + i + side);
        const pts: Pt[] = [];
        const bough = boughs("bare", i)[side < 0 ? 0 : 1];
        const drop = side > 0 ? 36 : 12;
        for (let k = 0; k < 5 && drop + 28 + k * 48 < h - 16; k++) {
          const [x, y] = attach("bare" + i + side + k, k, bough, ROOMY, drop);
          pts.push([x, y + drop + k * 48]);
        }
        const b = branch("bare" + i + side, bough, [13, 3], pts, 1);
        const ends = pts
          .map(([x, py]) => limb([[x - 0.6, py], [x + 7, py - 2], [x + 15 + r() * 5, py + r() * 5]], 2.4, 0.8))
          .join("");
        return { side, flat: b.flat, key: b.key + ends };
      });
      parts.push({ y, culm, twigs });
    }
    return parts;
  }, [height]);
  return (
    <svg className="bare" width="240" height={height} viewBox={`-120 0 240 ${height}`} aria-hidden="true" focusable="false" style={tone(days)}>
      {art.map((p) => (
        <g key={p.y} transform={`translate(0 ${p.y})`}>
          <Ink print={p.culm} />
          {p.twigs.map((t) => (
            <g key={t.side} transform={`scale(${t.side} 1)`}>
              <Ink print={t} />
            </g>
          ))}
        </g>
      ))}
    </svg>
  );
}

/** The stalk broken at a joint, its top half hanging by the fibres. */
export function SnappedStalk() {
  const art = useMemo(() => {
    const low = internode({ seed: "snap-low", h: 74, w0: 26, w1: 27, x1: 1, top: "light", bottom: "heavy" });
    const base = internode({ seed: "snap-base", h: 52, w0: 27, w1: 28, x0: 1, top: "heavy", bottom: "light" });
    const up = internode({ seed: "snap-up", h: 96, w0: 24, w1: 25.6, top: "light", bottom: "light" });
    const over = internode({ seed: "snap-over", h: 40, w0: 23, w1: 24, top: "light", bottom: "light" });
    const r = seeded("snap");
    // splinters standing up out of the break
    let split = "";
    for (let i = 0; i < 7; i++) {
      const x = -11 + i * 3.7;
      split += sliver(x, 6, x + (r() - 0.3) * 6, -5 - r() * 15, 2.6, 0.25);
    }
    return { low, base, up, over, split, floor: ground(-150, 190, 136, seeded("snapground")) };
  }, []);
  return (
    <svg width="340" height="250" viewBox="-150 -104 340 250" aria-hidden="true" focusable="false" style={tone(5)} className="max-w-full">
      <g transform="translate(6 1) rotate(38)">
        <g transform="translate(0 -96)"><Ink print={art.up} /></g>
        <g transform="translate(0 -136)"><Ink print={art.over} /></g>
      </g>
      <path d={art.split} fill="var(--key)" />
      <Ink print={{ flat: move(art.low.flat, 0, 8), key: move(art.low.key, 0, 8) }} />
      <Ink print={{ flat: move(art.base.flat, 0, 82), key: move(art.base.key, 0, 82) }} />
      <path d={art.floor} fill="var(--key)" />
    </svg>
  );
}
