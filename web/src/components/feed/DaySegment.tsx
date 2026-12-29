"use client";

import React, { memo, useEffect, useRef } from "react";
import { tone } from "../plant/Plant";
import { boughs, type Reach } from "../plant/stalk";
import { plural } from "../words";
import { InternodeArt } from "./Internodes";
import { JobRow } from "./JobRow";
import type { JobActions } from "./JobDetail";
import { jointX, type Item, type KnownJob, type Segment } from "./model";

export interface SegmentProps {
  segment: Segment;
  nextKey: string;
  width: number;
  reach: Reach;
  oneSided: boolean;
  phone: boolean;
  folded: boolean;
  /** Only set when the selected or busy job is in this segment. */
  selectedId: string | null;
  openId: string | null;
  busyId: string | null;
  others: KnownJob[] | null;
  configured: boolean;
  canPass: boolean;
  /** The word "New" on a row, unless its heading says it already. */
  sayNew: boolean;
  /** One green for everything, when the order isn't by date. */
  plain: boolean;
  act: JobActions;
  onFold: (key: string) => void;
  onPassRest: (key: string) => void;
}

/** One day: its heavy joint and date, then a length of stalk per ten jobs. */
export const DaySegment = memo(function DaySegment(p: SegmentProps) {
  const { segment: s, act } = p;
  const last = s.internodes.length - 1;

  // While rows pass underneath it, the line gets an edge.
  const line = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const watch = new IntersectionObserver(
      ([e]) => e.target.toggleAttribute("data-stuck", e.intersectionRatio < 1 && e.boundingClientRect.top < 1),
      { rootMargin: "-1px 0px 0px 0px", threshold: [0.99, 1] }
    );
    watch.observe(line.current!);
    return () => watch.disconnect();
  }, []);

  const row = (bough: number, drop: number) => (item: Item, slot: number) => (
    <JobRow
      key={item.job.id}
      item={item}
      slot={slot}
      bough={bough}
      drop={drop}
      days={p.plain ? s.days : item.job.days}
      sayNew={p.sayNew && !s.key.startsWith("new")}
      reach={p.reach}
      selected={item.job.id === p.selectedId}
      open={item.job.id === p.openId}
      busy={item.job.id === p.busyId}
      configured={p.configured}
      others={item.job.id === p.openId ? p.others : null}
      act={act}
    />
  );
  const isNew = s.key.startsWith("new");
  const count =
    isNew && p.phone && s.left ? `${s.left} left` : s.left && s.left < s.total ? `${s.left} left of ${s.total}` : plural(s.total, "job");
  return (
    <section
      className="day"
      data-segment={s.key}
      data-flip={"s:" + s.key}
      style={tone(s.days)}
      aria-labelledby={"day-" + s.key}
    >
      <div className="day-line" ref={line}>
        <h2 id={"day-" + s.key}>
          <button
            type="button"
            aria-expanded={!p.folded}
            title={p.folded ? "Open" : "Fold away until tomorrow"}
            onClick={() => p.onFold(s.key)}
          >
            {s.name}
          </button>
        </h2>
        <div className="day-count">
          <span>{count}</span>
          {p.canPass && s.left > 1 && !p.folded && (
            <button type="button" className="link" onClick={() => p.onPassRest(s.key)}>
              Pass the rest
            </button>
          )}
        </div>
      </div>
      {p.folded ? (
        <div className="stretch folded" data-flip={`n:${s.key}:fold`} data-piece={p.width}>
          <InternodeArt
            seed={s.key + "fold"}
            width={p.width}
            x0={jointX(s.key, 0)}
            x1={jointX(p.nextKey, 0)}
            top="heavy"
            bottom="heavy"
            reach={p.reach}
            rows=""
            stubs={s.items.length}
            both={!p.oneSided}
            boughs={[0, 1]}
            drops={[0, 0]}
          />
        </div>
      ) : (
        s.internodes.map((n, i) => {
          const [l, r] = boughs(s.key, n.id);
          // from the joint to each side's first row, as in globals.css
          const top = i ? 12 : 46;
          const lower = p.oneSided ? top : top + n.stagger;
          // past the 8px of padding, the rows reach into the joint below
          const marginBottom = Math.min(0, 8 + n.slack);
          return (
            <div
              key={n.id}
              className={i ? "stretch" : "stretch first"}
              data-flip={`n:${s.key}:${n.id}`}
              data-piece={p.width}
              style={n.slack ? { paddingBottom: Math.max(0, 8 + n.slack) } : undefined}
            >
              <InternodeArt
                seed={s.key + n.id}
                width={p.width}
                x0={jointX(s.key, i ? n.id : 0)}
                x1={i === last ? jointX(p.nextKey, 0) : jointX(s.key, s.internodes[i + 1].id)}
                top={i ? "light" : "heavy"}
                bottom={i === last ? "heavy" : "light"}
                reach={p.reach}
                boughs={[l, r]}
                drops={[top, lower]}
                rows={[n.left, n.right].map((side) => side.map((x) => x.job.id).join()).join("|")}
              />
              {!p.oneSided && (
                <ul className="side" data-side="left" style={{ marginBottom }}>
                  {n.left.map(row(l, top))}
                </ul>
              )}
              <ul
                className="side"
                data-side="right"
                style={p.oneSided ? undefined : { paddingTop: n.stagger, marginBottom }}
              >
                {n.right.map(row(r, lower))}
              </ul>
            </div>
          );
        })
      )}
    </section>
  );
});
