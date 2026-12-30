"use client";

import React, { memo } from "react";
import { Icon, Sprig } from "../plant/Plant";
import type { Reach } from "../plant/stalk";
import { payWords, placeWords, safeUrl } from "../words";
import { JobDetail, type JobActions } from "./JobDetail";
import type { Item, KnownJob } from "./model";

/** The words that repeat what the leaf shows, then the few hard limits. */
export function notes(item: Item, sayNew: boolean): [string, string][] {
  const { job, rule, app, passed, isNew } = item;
  const out: [string, string][] = [];
  if (app) out.push(["", app.status === "Waiting response" ? "Applied" : app.status]);
  else if (passed) out.push(["", "Passed"]);
  else if (isNew && sayNew) out.push(["is-new", "New"]);
  if (rule === "prefer") out.push(["", "Preferred"]);
  if (rule === "hide") out.push(["", "Company hidden"]);
  if (job.gradOnly) out.push(["", "Master's or PhD"]);
  if (job.details?.citizenship) out.push(["", "US citizens"]);
  if (job.details?.clearance) out.push(["", "Clearance"]);
  if (job.details?.sponsorship === "no" && !job.details?.citizenship)
    out.push(["", "No sponsorship"]);
  return out;
}

export function Facts({ item, sayNew = true }: { item: Item; sayNew?: boolean }) {
  const pay = payWords(item.job.details?.pay);
  const place = placeWords(item.job);
  return (
    <p className="facts">
      <b>{item.job.company}</b>
      {place && <span className="place">{place}</span>}
      {pay && <span>{pay}</span>}
      {notes(item, sayNew).map(([cls, text]) => (
        <span key={text} className={cls || undefined}>
          {text}
        </span>
      ))}
    </p>
  );
}

export interface RowProps {
  item: Item;
  slot: number;
  bough: number;
  drop: number;
  /** The age that colours the leaf. */
  days: number;
  /** Off when most jobs are new, since the headline has said so. */
  sayNew: boolean;
  reach: Reach;
  selected: boolean;
  open: boolean;
  busy: boolean;
  configured: boolean;
  others: KnownJob[] | null;
  act: JobActions;
}

/** Items are made anew on every change; most say what they said before. */
export const sameItem = (x: Item, y: Item) =>
  x.job === y.job &&
  x.rule === y.rule &&
  x.passed === y.passed &&
  x.app === y.app &&
  x.isNew === y.isNew;

function same(a: RowProps, b: RowProps) {
  return (
    sameItem(a.item, b.item) &&
    a.slot === b.slot &&
    a.bough === b.bough &&
    a.drop === b.drop &&
    a.days === b.days &&
    a.sayNew === b.sayNew &&
    a.reach === b.reach &&
    a.selected === b.selected &&
    a.open === b.open &&
    a.busy === b.busy &&
    a.configured === b.configured &&
    a.others === b.others &&
    a.act === b.act
  );
}

export const JobRow = memo(function JobRow({
  item,
  slot,
  bough,
  drop,
  days,
  sayNew,
  reach,
  selected,
  open,
  busy,
  configured,
  others,
  act,
}: RowProps) {
  const { job, app, rule, passed } = item;
  const at = `${job.name} at ${job.company}`;
  return (
    <li
      className="job"
      data-job={job.id}
      data-flip={"j:" + job.id}
      data-selected={selected || undefined}
      data-open={open || undefined}
      data-passed={passed || undefined}
    >
      <Sprig
        id={job.id}
        slot={slot}
        bough={bough}
        drop={drop}
        days={days}
        isNew={item.isNew}
        reach={reach}
        bare={passed}
        preferred={rule === "prefer"}
        bloom={app?.status}
      />
      <h3>
        <button
          type="button"
          data-job-title={job.id}
          aria-expanded={open}
          aria-controls={open ? `detail-${job.id}` : undefined}
          onClick={() => act.open(job.id)}
        >
          <span>{job.name}</span>
        </button>
      </h3>
      {configured && !app && (
        <button
          type="button"
          className="cross"
          data-cross={job.id}
          aria-label={passed ? `Restore ${at}` : `Pass on ${at}`}
          title={passed ? "Restore" : "Pass"}
          onClick={() => act.pass(job.id, "cross")}
        >
          {passed ? <span className="link">Restore</span> : <Icon name="cross" />}
        </button>
      )}
      <div className="line-two">
        <Facts item={item} sayNew={sayNew} />
      </div>
      {!open && (
        <div className="acts">
          <a href={safeUrl(job.url)} target="_blank" rel="noopener noreferrer" className="link">
            Posting
          </a>
          {app ? (
            <button type="button" className="link" data-track onClick={() => act.track(app.id)}>
              Tracker
            </button>
          ) : (
            configured && (
              <button type="button" className="link" data-apply disabled={busy} onClick={() => act.apply(job.id)}>
                {busy ? "Saving" : "Applied"}
              </button>
            )
          )}
          {configured && (
            <button
              type="button"
              className="link"
              aria-pressed={rule === "prefer"}
              onClick={() => act.rule(job.id, rule === "prefer" ? null : "prefer")}
            >
              {rule === "prefer" ? "Unprefer" : "Prefer"}
            </button>
          )}
        </div>
      )}
      {open && (
        <JobDetail item={item} configured={configured} busy={busy} others={others || []} act={act} />
      )}
    </li>
  );
}, same);
