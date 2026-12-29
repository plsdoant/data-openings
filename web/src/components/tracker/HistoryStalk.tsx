"use client";

import React, { useLayoutEffect, useRef } from "react";
import { tone } from "../plant/Plant";
import { internode } from "../plant/stalk";

/** Events as a small stalk: one joint each, newest at the top. */
export function HistoryStalk({
  children,
}: {
  children: { id: string; body: React.ReactNode }[];
}) {
  return (
    <ol className="history-stalk">
      {children.map((e, i) => (
        <li key={e.id} style={tone(Math.min(14, i * 5))}>
          <Culm seed={e.id} />
          {e.body}
        </li>
      ))}
    </ol>
  );
}

function Culm({ seed }: { seed: string }) {
  const ref = useRef<SVGSVGElement>(null);
  useLayoutEffect(() => {
    const svg = ref.current!;
    const [flat, key] = svg.querySelectorAll("path");
    const watch = new ResizeObserver(([e]) => {
      const h = (e.target as HTMLElement).offsetHeight;
      const art = internode({ seed, h, w0: 11, w1: 11.4, top: "heavy", bottom: "heavy" });
      flat.setAttribute("d", art.flat);
      key.setAttribute("d", art.key);
    });
    watch.observe(svg.parentElement!);
    return () => watch.disconnect();
  }, [seed]);
  return (
    <svg ref={ref} width="1" height="1" aria-hidden="true" focusable="false">
      <path fill="var(--flat)" />
      <path fill="var(--key)" />
    </svg>
  );
}
