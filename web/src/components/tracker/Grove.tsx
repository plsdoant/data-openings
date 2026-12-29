"use client";

import React, { memo, useEffect, useMemo, useRef, useState } from "react";
import type { Application } from "@/lib/types";
import { useEvent } from "../hooks";
import { poly, seeded, type Pt } from "../plant/ink";
import { TIP } from "../plant/marks";
import { Bud, FlowerOf, Ink, tone } from "../plant/Plant";
import { leafId } from "../plant/pose";
import { sprout } from "../plant/sprout";
import { ground } from "../plant/stalk";
import { plural, shortDate } from "../words";
import { isClosed, roleWords, waited } from "./status";

export interface Range {
  from: string;
  to: string;
}

const byDate = (a: Application, b: Application) =>
  a.applied_date.localeCompare(b.applied_date) || a.created_at.localeCompare(b.created_at);

const flowers = (a: Application) => a.status !== "Waiting response" && a.status !== "Saved";
const sizeFor = (room: number) => Math.min(1, 0.45 + room / 24);

/** 0 to 1: how long it has waited, on a square-root scale up to 60 days. */
const wait = (a: Application, now: number) => Math.sqrt(Math.min(60, waited(a, now)) / 60);

/** The live applications as small stalks on the right, each with its flower.
    What's closed is stubble on the left, by date, no more than a third as tall.
    The taller, the longer it waited. */
export function Grove({
  applications,
  matching,
  range,
  onRange,
  onOpen,
  phone,
}: {
  applications: Application[];
  /** Everything outside this set is dimmed. Null means nothing is filtered. */
  matching: Set<string> | null;
  range: Range | null;
  /** `live` when only live applications were picked. */
  onRange: (r: Range, live: boolean) => void;
  onOpen: (id: string) => void;
  phone: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const [room, setRoom] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  const drag = useRef<{ start: number; moved: boolean } | null>(null);
  const [band, setBand] = useState<[number, number] | null>(null);
  const now = useMemo(() => Date.now(), [applications]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const size = new ResizeObserver(([e]) => setRoom(Math.floor(e.contentRect.width)));
    size.observe(box.current!);
    return () => size.disconnect();
  }, []);

  const high = phone ? 76 : 98; // the ground line
  const height = high + (phone ? 20 : 24);
  const { all, first, width, step, gap, x } = useMemo(() => {
    const dated = applications.filter((a) => a.applied_date).sort(byDate);
    const closed = dated.filter(isClosed);
    const live = dated.filter((a) => !isClosed(a));
    const n = live.length;
    // Live ones get 12 to 16px each while that leaves the stubble a quarter of
    // the strip. A phone scrolls sideways rather than squeeze them.
    const least = closed.length ? Math.min(closed.length * 3, room * 0.25) + 26 : 14;
    // Two flowers side by side need more, so that they stay two flowers.
    const pairs = live.filter((a, i) => i && flowers(a) && flowers(live[i - 1])).length;
    const apart = (gap: number) => Math.max(0, 18 * sizeFor(gap) + 4 - gap);
    const free = (room - (phone ? 90 : least) - pairs * 9) / n;
    const gap = n ? Math.min(16, phone ? Math.max(12, free) : free) : 0;
    const wood = n * gap + pairs * apart(gap);
    const spots: number[] = [];
    live.forEach((a, i) => {
      const wide = i && flowers(a) && flowers(live[i - 1]) ? apart(gap) : 0;
      spots.push(i ? spots[i - 1] + gap + wide : gap / 2);
    });
    const width = phone && closed.length ? Math.max(room, wood + 26 + Math.min(150, closed.length * 2)) : Math.max(room, wood + 14);
    const step = closed.length ? Math.min(5, (width - wood - (n ? 26 : 8)) / closed.length) : 0;
    const start = width - wood - 6;
    const x = (i: number) =>
      i < closed.length ? 4 + step * (i + 0.5) : start + (spots[i - closed.length] ?? 0);
    return { all: [...closed, ...live], first: closed.length, width, step, gap, x };
  }, [applications, room, phone]);

  // A phone starts at the live ones, on the right.
  useEffect(() => {
    if (phone && box.current) box.current.scrollLeft = box.current.scrollWidth;
  }, [phone, width]);

  const faint = (a: Application) =>
    Boolean(
      (matching && !matching.has(a.id)) ||
        (range && (a.applied_date < range.from || a.applied_date > range.to))
    );

  const stubble = useMemo(() => {
    let shown = "";
    let dimmed = "";
    const w = Math.max(0.8, Math.min(2.2, step * 0.62));
    const third = high / 3;
    for (let i = 0; i < first; i++) {
      const a = all[i];
      const r = seeded(a.id);
      const h = 4 + (third - 7) * wait(a, now) + r() * 3;
      const px = x(i);
      const lean = (r() - 0.5) * 1.6;
      // cut off at a slant
      const d = poly([
        [px - w / 2, high],
        [px - w / 2 + lean, high - h + 1.4],
        [px + w / 2 + lean, high - h - 0.8],
        [px + w / 2, high],
      ] as Pt[]);
      if (faint(a)) dimmed += d;
      else shown += d;
    }
    return { shown, dimmed };
  }, [all, first, step, high, now, matching, range]); // eslint-disable-line react-hooks/exhaustive-deps

  const line = useMemo(() => ground(0, width, high + 0.6, seeded("grove"), false), [width, high]);

  const months = useMemo(() => {
    const out: { at: number; name: string }[] = [];
    let month = "";
    let clear = -Infinity;
    for (let i = 0; i < first; i++) {
      const m = all[i].applied_date.slice(0, 7);
      if (m === month) continue;
      month = m;
      const at = Math.max(0, x(i) - step / 2);
      if (at < clear || at > x(first - 1) - 18) continue;
      out.push({
        at,
        name: new Date(all[i].applied_date + "T12:00:00").toLocaleDateString("en-US", { month: "short" }),
      });
      clear = at + 34;
    }
    return out;
  }, [all, first, step]); // eslint-disable-line react-hooks/exhaustive-deps

  const at = (clientX: number) => clientX - svg.current!.getBoundingClientRect().left;
  /** The application nearest a point. */
  const index = (clientX: number): number => {
    const px = at(clientX);
    let best = 0;
    for (let i = 1; i < all.length; i++)
      if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i;
    return best;
  };

  const release = useEvent((e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    setBand(null);
    if (!d || !all.length) return;
    const i = index(e.clientX);
    if (e.pointerType === "touch" && i < first) {
      // Stubble is too fine to hit with a finger: a tap picks the week instead.
      const day = new Date(all[i].applied_date + "T12:00:00");
      day.setDate(day.getDate() - day.getDay());
      const iso = (t: Date) =>
        `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
      const from = iso(day);
      day.setDate(day.getDate() + 6);
      onRange({ from, to: iso(day) }, false);
      return;
    }
    if (!d.moved) {
      onOpen(all[i].id);
      return;
    }
    const [a, b] = [d.start, i].sort((p, q) => p - q);
    const dates = all.slice(a, b + 1).map((s) => s.applied_date).sort();
    onRange({ from: dates[0], to: dates[dates.length - 1] }, a >= first);
  });

  const live = all.length - first;
  const h = hover !== null ? all[hover] : null;
  const edge = (i: number, side: -1 | 1) => x(i) + (side * (i < first ? step : gap)) / 2;
  const scrolled = phone ? box.current?.scrollLeft || 0 : 0;
  return (
    <div className="grove">
      <div
        ref={box}
        className="grove-box"
        role="img"
        aria-label={`${plural(live, "live application")} as stalks, ${first} closed as stubble, by date sent. The taller, the longer it waited. The list below has the same information.`}
      >
        <svg
          ref={svg}
          width={width || "100%"}
          height={height}
          onPointerDown={(e) => {
            if (e.button || !all.length) return;
            if (e.pointerType !== "touch") e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { start: index(e.clientX), moved: false };
          }}
          onPointerMove={(e) => {
            if (e.pointerType === "touch" || !all.length) return;
            const d = drag.current;
            const i = index(e.clientX);
            if (d && Math.abs(x(i) - x(d.start)) >= 6) d.moved = true;
            if (d?.moved) {
              setHover(null);
              setBand([Math.min(d.start, i), Math.max(d.start, i)]);
            } else setHover(i);
          }}
          onPointerUp={release}
          onPointerCancel={() => {
            drag.current = null;
            setBand(null);
          }}
          onPointerLeave={() => setHover(null)}
        >
          {band && (
            <rect
              className="grove-band"
              x={edge(band[0], -1)}
              width={edge(band[1], 1) - edge(band[0], -1)}
              height={high}
            />
          )}
          <path d={stubble.shown} fill="var(--stubble)" />
          <path d={stubble.dimmed} fill="var(--stubble)" opacity="0.3" />
          {hover !== null && hover < first && (
            <rect x={x(hover) - 1.2} y={high * 0.6} width="2.4" height={high * 0.4} fill="var(--key)" />
          )}
          {width > 0 &&
            all.slice(first).map((a, i) => (
              <Live
                key={a.id}
                app={a}
                x={x(first + i)}
                y={high}
                h={(phone ? 15 : 18) + (phone ? 46 : 62) * wait(a, now)}
                room={gap}
                faint={faint(a)}
                near={hover === first + i}
              />
            ))}
          <path d={line} fill="var(--key)" />
          {months.map((m) => (
            <text key={m.at} x={m.at} y={height - 4}>
              {m.name}
            </text>
          ))}
        </svg>
      </div>
      {all.length > 0 && <p className="grove-key">Height is how long each has waited.</p>}
      {h && (
        <span
          className="grove-tip"
          style={
            x(hover!) > width / 2
              ? { right: width - x(hover!) + 12 }
              : { left: x(hover!) - scrolled + 12 }
          }
        >
          <b>{h.company}</b>, {roleWords(h.role)}, {h.status.toLowerCase()}
          {h.status === "Rejected" ? " after " : ", "}
          {plural(waited(h, now), "day")}, sent {shortDate(h.applied_date)}
        </span>
      )}
    </div>
  );
}

const Live = memo(function Live({
  app,
  x,
  y,
  h,
  room,
  faint,
  near,
}: {
  app: Application;
  x: number;
  y: number;
  h: number;
  room: number;
  faint: boolean;
  near: boolean;
}) {
  const art = useMemo(() => sprout(app.id, h, room), [app.id, h, room]);
  const size = sizeFor(room) * (near ? 1.25 : 1);
  return (
    <g transform={`translate(${x.toFixed(1)} ${y})`} opacity={faint ? 0.22 : undefined} style={tone(h / 7)}>
      <Ink print={art} />
      {art.leaves.map((l) => (
        <use key={l.at} href={"#" + leafId("leaf", l.shape)} transform={l.at} />
      ))}
      <g transform={`translate(${art.x.toFixed(1)} ${art.y.toFixed(1)}) scale(${size.toFixed(2)})`}>
        {app.status === "Saved" ? (
          <g transform="translate(0 -5) scale(.72)">
            <path d={TIP.flat} fill="var(--young)" />
            <path d={TIP.key} fill="var(--key)" />
          </g>
        ) : app.status === "Waiting response" ? (
          <g transform="translate(0 -6) scale(.8)">
            <Bud />
          </g>
        ) : (
          <FlowerOf status={app.status} />
        )}
      </g>
    </g>
  );
});
