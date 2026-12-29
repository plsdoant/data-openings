"use client";

import React, { memo, useEffect, useState } from "react";
import { Ink, tone } from "../plant/Plant";
import { internode } from "../plant/stalk";
import { calm } from "../hooks";
import { plural } from "../words";
import type { Segment } from "./model";

/** The whole plant at a glance, for jumping between days. */
export function MiniStalk({ segments, folded }: { segments: Segment[]; folded: Set<string> }) {
  const [here, setHere] = useState<string | null>(null);

  useEffect(() => {
    let frame = 0;
    const look = () => {
      frame = 0;
      let now: string | null = null;
      for (const el of document.querySelectorAll<HTMLElement>("[data-segment]")) {
        if (el.getBoundingClientRect().top > window.innerHeight * 0.35) break;
        now = el.dataset.segment!;
      }
      setHere(now);
    };
    const later = () => {
      if (!frame) frame = requestAnimationFrame(look);
    };
    look();
    window.addEventListener("scroll", later, { passive: true });
    return () => {
      window.removeEventListener("scroll", later);
      cancelAnimationFrame(frame);
    };
  }, [segments]);

  if (segments.length < 3) return null;
  const all = segments.reduce((n, s) => n + s.items.length, 0);
  const tall = (s: Segment) =>
    Math.round(Math.max(9, ((folded.has(s.key) ? 1 : s.items.length) / all) * 420));
  return (
    <nav className="mini" aria-label="Jump to a day">
      {segments.map((s) => (
        <button
          key={s.key}
          type="button"
          data-here={s.key === here || undefined}
          aria-label={`${s.name}, ${plural(s.items.length, "job")}`}
          style={{
            ...tone(s.days),
            height: tall(s),
          }}
          onClick={() =>
            document
              .querySelector(`[data-segment="${CSS.escape(s.key)}"]`)
              ?.scrollIntoView({ behavior: calm() ? "auto" : "smooth" })
          }
        >
          <Piece seed={s.key} h={tall(s)} />
          <span>
            {s.name}, {s.items.length}
          </span>
        </button>
      ))}
    </nav>
  );
}

/** One day of the small stalk, cut like the big one. */
const Piece = memo(function Piece({ seed, h }: { seed: string; h: number }) {
  const art = internode({ seed: "mini" + seed, h, w0: 9, w1: 9.4 });
  return (
    <svg width="24" height={h} viewBox={`-12 0 24 ${h}`} aria-hidden="true" focusable="false">
      <Ink print={art} />
    </svg>
  );
});
