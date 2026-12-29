"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { PlantLitter } from "../plant/Litter";
import { JobDetail, type JobActions } from "./JobDetail";
import { Facts } from "./JobRow";
import type { Item, KnownJob } from "./model";

/** Passed jobs: fallen leaves along the ground, above a plain list. */
export function PassedList({
  items,
  selectedId,
  openId,
  busyId,
  others,
  configured,
  act,
}: {
  items: Item[];
  selectedId: string | null;
  openId: string | null;
  busyId: string | null;
  others: KnownJob[] | null;
  configured: boolean;
  act: JobActions;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const watch = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)));
    watch.observe(ref.current!);
    return () => watch.disconnect();
  }, []);
  const fallen = useMemo(
    () => items.slice(0, 60).map((i) => ({ id: i.job.id, days: i.job.days })),
    [items]
  );
  return (
    <div ref={ref}>
      {width > 0 && <PlantLitter leaves={fallen} width={width} />}
      <ul className="passed">
        {items.map((item) => {
          const { job, rule } = item;
          const open = job.id === openId;
          return (
            <li
              key={job.id}
              data-job={job.id}
              data-flip={"j:" + job.id}
              data-selected={job.id === selectedId || undefined}
            >
              <h3>
                <button
                  type="button"
                  data-job-title={job.id}
                  aria-expanded={open}
                  onClick={() => act.open(job.id)}
                >
                  <span>{job.name}</span>
                </button>
              </h3>
              <Facts item={{ ...item, passed: false, rule: rule === "hide" ? null : rule }} />
              <div className="passed-act">
                {rule === "hide" && <span className="text-muted">{job.company} is hidden</span>}
                {configured && rule === "hide" && (
                  <button type="button" className="link" onClick={() => act.rule(job.id, null)}>
                    Stop hiding
                  </button>
                )}
                {configured && item.passed && (
                  <button
                    type="button"
                    className="link"
                    data-cross={job.id}
                    aria-label={`Restore ${job.name} at ${job.company}`}
                    onClick={() => act.pass(job.id, "cross")}
                  >
                    Restore
                  </button>
                )}
              </div>
              {open && (
                <JobDetail
                  item={item}
                  configured={configured}
                  busy={busyId === job.id}
                  others={others || []}
                  act={act}
                />
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
