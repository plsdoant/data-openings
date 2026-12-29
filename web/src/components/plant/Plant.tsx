"use client";

import React, { memo, useMemo } from "react";
import type { ApplicationStatus } from "@/lib/types";
import { seeded } from "./ink";
import { LEAF_SETS, type LeafKind, type LeafShape } from "./leaves";
import { BUD, ICON, petal, petalHollow, STRIP, TIP } from "./marks";
import { leafId, pose, poseTransform } from "./pose";
import { shoot as drawShoot } from "./shoot";
import { crown, foot, ground, type Print, type Reach } from "./stalk";

/** Colour of a plant part by age in days: green today, straw at two weeks. */
export function tone(days: number): React.CSSProperties {
  const pct = Math.round((Math.max(0, Math.min(days, 14)) / 14) * 100);
  return {
    "--flat": `color-mix(in oklab, var(--young), var(--old) ${pct}%)`,
  } as React.CSSProperties;
}

export function Ink({ print }: { print: Print }) {
  return (
    <>
      <path d={print.flat} fill="var(--flat)" />
      <path d={print.key} fill="var(--key)" />
    </>
  );
}

/** Every leaf shape, once per page. Leaves on the page only point here. */
export function PlantDefs() {
  return (
    <svg width="0" height="0" className="absolute" aria-hidden="true" focusable="false">
      <defs>
        {(Object.keys(LEAF_SETS) as LeafKind[]).flatMap((kind) =>
          LEAF_SETS[kind].map((shape: LeafShape, i) => (
            <g key={leafId(kind, i)} id={leafId(kind, i)}>
              {shape.ink ? (
                <>
                  <path d={shape.blade} fill="var(--fresh)" />
                  <path d={shape.ink} fill="var(--key)" />
                </>
              ) : (
                <>
                  <path d={shape.blade} fill="var(--flat)" transform="translate(1.3 1.3)" />
                  <path d={shape.blade} style={{ fill: "color-mix(in oklab, var(--key) var(--dark-of-leaf), var(--flat))" }} />
                  <path d={shape.flat} fill="var(--flat)" />
                </>
              )}
              <path d={shape.light} fill="var(--bg)" />
            </g>
          ))
        )}
      </defs>
    </svg>
  );
}

export function Icon({ name, size = 16 }: { name: keyof typeof ICON; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="-8 -8 16 16" aria-hidden="true" focusable="false">
      <path d={ICON[name]} fill="currentColor" />
    </svg>
  );
}

const PETALS: Partial<Record<ApplicationStatus, number>> = {
  Assessment: 2,
  Interviewing: 5,
  Offer: 5,
};

export function Petals({ filled, R, heart }: { filled: number; R: number; heart?: boolean }) {
  return (
    <>
      {[0, 1, 2, 3, 4].map((i) => (
        <path
          key={i}
          className="petal"
          style={{ "--i": i } as React.CSSProperties}
          transform={`rotate(${i * 72 + 4})`}
          fillRule="evenodd"
          fill="var(--bloom)"
          d={i < filled ? petal(R) : petalHollow(R)}
        />
      ))}
      {heart && <circle r={R * 0.26} fill="var(--strip)" />}
    </>
  );
}

/** The flower of an application that got an answer, centred on 0,0. */
export function FlowerOf({ status }: { status: ApplicationStatus }) {
  const offer = status === "Offer";
  return (
    <>
      <circle r={offer ? 7.6 : 6.6} fill="var(--bg)" />
      <Petals filled={PETALS[status] ?? 0} R={offer ? 9 : 8} heart={offer} />
    </>
  );
}

/** Not open yet: an application still waiting for its first answer. */
export function Bud() {
  return (
    <>
      <path d={BUD.flat} fill="var(--young)" />
      <path d={BUD.key} fill="var(--key)" />
    </>
  );
}

/** The mark beside a live status. The flower fills as things move along; closed
    applications have no mark, only the word. */
export function StatusMark({ status, size = 16 }: { status: ApplicationStatus; size?: number }) {
  if (status === "Saved")
    return (
      <svg width={size} height={size} viewBox="-9 -9 18 18" aria-hidden="true" className="shrink-0">
        <path d={TIP.flat} fill="var(--young)" transform="translate(-.8 .6)" />
        <path d={TIP.key} fill="var(--key)" />
      </svg>
    );
  if (status === "Waiting response")
    return (
      <svg width={size} height={size} viewBox="-9 -9 18 18" aria-hidden="true" className="shrink-0">
        <Bud />
      </svg>
    );
  const filled = PETALS[status];
  if (filled === undefined) return null;
  const offer = status === "Offer";
  return (
    <svg width={size} height={size} viewBox="-9 -9 18 18" aria-hidden="true" className="shrink-0">
      <Petals filled={filled} R={offer ? 9 : 8} heart={offer} />
    </svg>
  );
}

interface LeafProps {
  id: string;
  slot: number;
  /** The way the branch it hangs from grows. */
  bough: number;
  days: number;
  isNew: boolean;
  reach: Reach;
  /** From the joint down to the first row on this side. */
  drop: number;
  /** Passed jobs keep their twig, without a leaf. */
  bare?: boolean;
  preferred?: boolean;
  bloom?: ApplicationStatus | null;
}

/** One job on its twig. x = 0 is the stalk's centre line. */
export const Sprig = memo(function Sprig(p: LeafProps) {
  const at = useMemo(
    () => pose(p.id, p.slot, p.bough, p.days, p.isNew, p.reach, p.drop),
    [p.id, p.slot, p.bough, p.days, p.isNew, p.reach, p.drop]
  );
  const small = p.reach.leaf < 0.8;
  // Applied a moment ago: an open flower, though its answer is still to come.
  const filled =
    p.bloom === "Waiting response" ? 0 : p.bloom ? PETALS[p.bloom] : undefined;
  return (
    <svg className="sprig" aria-hidden="true" focusable="false" style={tone(p.days)}>
      <path d={at.twig} fill="var(--key)" />
      {!p.bare && (
        <g transform={poseTransform(at)}>
          <g className="blade">
            <use href={"#" + at.leaf} />
          </g>
        </g>
      )}
      {p.preferred && (
        <g transform={`translate(${at.x + (small ? 5 : 11)} ${at.y + 1}) scale(${small ? 0.72 : 1})`}>
          <path d={STRIP.thread} fill="var(--key)" />
          <path d={STRIP.paper} fill="var(--strip)" />
          <path d={STRIP.fold} fill="var(--bg)" />
        </g>
      )}
      {filled !== undefined && (
        <g className="bloom" transform={`translate(${at.x} ${at.y})`}>
          <circle r={small ? 5.6 : 7.4} fill="var(--bg)" />
          <Petals filled={filled} R={small ? 6 : 8} heart={p.bloom === "Offer"} />
        </g>
      )}
    </svg>
  );
});

/** The growing tip. Its leaves are the jobs found since the last visit. */
export const Crown = memo(function Crown({
  leaves,
  fresh = false,
  height,
  width,
  oneSided,
  edge,
}: {
  leaves: number;
  fresh?: boolean;
  height: number;
  width: number;
  oneSided: boolean;
  /** As far out as a leaf may reach, when words stand close by. */
  edge?: number;
}) {
  const art = useMemo(
    () => crown(height, width, oneSided, edge),
    [height, width, oneSided, edge]
  );
  const r = seeded("crown");
  return (
    <svg className="crown" width="1" height={height} aria-hidden="true" focusable="false" style={tone(0)}>
      <path d={art.twigs} fill="var(--key)" />
      <Ink print={art} />
      {art.leaves.slice(0, leaves).map((l, i) => {
        const flip = l.angle > 90 && l.angle < 270 ? -1 : 1;
        const index = Math.floor(r() * LEAF_SETS[fresh ? "fresh" : "leaf"].length);
        return (
          <use
            key={i}
            href={"#" + leafId(fresh ? "fresh" : "leaf", index)}
            transform={`translate(${l.x.toFixed(1)} ${l.y.toFixed(1)}) rotate(${l.angle}) scale(${l.size.toFixed(2)} ${(l.size * flip).toFixed(2)})`}
          />
        );
      })}
    </svg>
  );
});

/** Roots and ground. `left` and `right` say how far the ground line runs. */
export const Foot = memo(function Foot({
  width,
  x,
  left,
  right,
}: {
  width: number;
  x: number;
  left: number;
  right: number;
}) {
  const art = useMemo(() => foot(width, x, [-left, right]), [width, x, left, right]);
  return (
    <svg className="foot" width="1" height={art.h} aria-hidden="true" focusable="false">
      <Ink print={art} />
    </svg>
  );
});

/** A shoot coming up through the ground: the end of one stalk, the start of the next. */
export function Shoot({
  height,
  left,
  right,
  grow = false,
}: {
  height: number;
  left: number;
  right: number;
  grow?: boolean;
}) {
  const sheaths = useMemo(() => drawShoot(height), [height]);
  const line = useMemo(
    () => ground(-left, right, 0, seeded("ground" + height)),
    [left, right, height]
  );
  const box = height * 1.12;
  return (
    <svg
      width={left + right}
      height={box + 14}
      viewBox={`${-left} ${-box} ${left + right} ${box + 14}`}
      aria-hidden="true"
      focusable="false"
      className={grow ? "shoot grow" : "shoot"}
    >
      {sheaths.map((s, i) => (
        <g
          key={i}
          className="sheath"
          style={{ ...tone(i > 3 ? 2 : 12 - i * 2), "--i": i } as React.CSSProperties}
        >
          <Ink print={s} />
        </g>
      ))}
      <path d={line} fill="var(--key)" />
    </svg>
  );
}
