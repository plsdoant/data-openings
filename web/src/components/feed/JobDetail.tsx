"use client";

import React from "react";
import type { CompanyRuleKind } from "@/lib/types";
import {
  agoWords,
  cleanTitle,
  gradWords,
  longDate,
  MODE_WORDS,
  payWords,
  safeUrl,
  sourceWords,
} from "../words";
import type { Item, KnownJob } from "./model";

export interface JobActions {
  open: (id: string) => void;
  /** From the ✕ beside the leaf, or from the open details. */
  pass: (id: string, from: "cross" | "detail") => void;
  apply: (id: string, status?: "Waiting response" | "Saved") => void;
  rule: (id: string, rule: CompanyRuleKind | null) => void;
  track: (appId: string) => void;
  goTo: (id: string) => void;
}

export function JobDetail({
  item,
  configured,
  busy,
  others,
  simple = false,
  act,
}: {
  item: Item;
  configured: boolean;
  busy: boolean;
  others: KnownJob[];
  /** The simple view has Pass on the row, and leaves out what isn't known. */
  simple?: boolean;
  act: JobActions;
}) {
  const { job, app, rule, passed } = item;
  const d = job.details;
  const degrees = d?.degrees?.length ? d.degrees : job.degrees;
  const work = [
    d?.citizenship && "US citizens only",
    d?.clearance && "Security clearance needed",
    d?.sponsorship === "no" && "No visa sponsorship",
    d?.sponsorship === "yes" && "Sponsorship available",
  ].filter(Boolean);
  const facts: [string, string | undefined | false][] = [
    ["Pay", payWords(d?.pay)],
    ["Arrangement", job.mode ? MODE_WORDS[job.mode] : ""],
    ["Degrees", degrees.join(", ")],
    ["Graduation", gradWords(d?.grad)],
    ["GPA", d?.gpa ? `${d.gpa} or higher` : ""],
    ["Experience", d?.years ? `${d.years}+ years mentioned` : ""],
    ["Work rules", work.join(", ")],
    ["Skills", d?.skills?.join(", ")],
    ["Where", job.locations.join("; ") || "United States"],
    ["Term", job.terms.join(", ")],
    ["Posted", job.posted_ts ? `${longDate(job.posted_ts)}, ${agoWords(job.posted_ts)}` : !simple && "Not listed"],
    ["Reposted", job.reposted_ts ? `${longDate(job.reposted_ts)}, ${agoWords(job.reposted_ts)}` : ""],
    ["Found", `${longDate(job.first_seen_ts)}, ${agoWords(job.first_seen_ts)}`],
    ["Source", sourceWords(job)],
    ["Req ID", job.req_id || ""],
  ];

  return (
    <div className="detail" id={`detail-${job.id}`}>
      <div className="detail-acts">
        <a className="button" href={safeUrl(job.url)} target="_blank" rel="noopener noreferrer">
          Open posting
        </a>
        {app ? (
          <button type="button" className="link" data-track onClick={() => act.track(app.id)}>
            {app.status}, see in Tracker
          </button>
        ) : (
          configured && (
            <button type="button" className="button quiet" data-apply disabled={busy} onClick={() => act.apply(job.id)}>
              Mark applied
            </button>
          )
        )}
        {configured && !app && (
          <span className="detail-lesser">
            <button type="button" className="link" disabled={busy} onClick={() => act.apply(job.id, "Saved")}>
              Save
            </button>
            {!simple && (
              <button type="button" className="link" onClick={() => act.pass(job.id, "detail")}>
                {passed ? "Restore" : "Pass"}
              </button>
            )}
          </span>
        )}
      </div>
      {configured && (
        <div className="detail-rules">
          <button type="button" className="link" aria-pressed={rule === "prefer"} onClick={() => act.rule(job.id, rule === "prefer" ? null : "prefer")}>
            {rule === "prefer" ? `Stop preferring ${job.company}` : `Prefer ${job.company}`}
          </button>
          <button type="button" className="link" aria-pressed={rule === "hide"} onClick={() => act.rule(job.id, rule === "hide" ? null : "hide")}>
            {rule === "hide" ? `Stop hiding ${job.company}` : `Hide ${job.company}`}
          </button>
        </div>
      )}
      <dl>
        {facts.map(([k, v]) =>
          v ? (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ) : null
        )}
      </dl>
      {!!job.openings?.length && (
        <div className="detail-more">
          <p>{job.openings.length} openings for this job</p>
          <ul>
            {job.openings.map((o) => (
              <li key={o.url}>
                <a className="link" href={safeUrl(o.url)} target="_blank" rel="noopener noreferrer">
                  {o.locations.join("; ") || cleanTitle(o.title)}
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
      {others.length > 0 && (
        <div className="detail-more">
          <p>
            Also open at {job.company}
          </p>
          <ul>
            {others.map((o) => (
              <li key={o.id}>
                <button type="button" className="link" onClick={() => act.goTo(o.id)}>
                  {o.name}
                </button>
                {o.locations[0] && <span> {o.locations[0]}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
