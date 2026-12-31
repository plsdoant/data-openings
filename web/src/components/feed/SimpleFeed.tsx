"use client";

import React, { memo, useRef, useState } from "react";
import { Words } from "../controls";
import { payWords, placeWords, plural, postedWords, safeUrl } from "../words";
import { FilterFields, FilterSheet, filtersOn, SearchField, SortSelect, type FilterProps } from "./FilterSentence";
import { JobDetail, type JobActions } from "./JobDetail";
import { notes, sameItem } from "./JobRow";
import type { Item, KnownJob, Segment, View } from "./model";

/* The feed in the simple view: the parts FeedView puts in place of the plant.
   It keeps nothing itself but whether the filters are open. */

export function SimpleHead({
  headline,
  views,
  phone,
  any,
  onView,
  ...props
}: FilterProps & {
  headline: string;
  views: [View, string, number][];
  phone: boolean;
  /** Whether there are jobs to filter at all. */
  any: boolean;
  onView: (v: View) => void;
}) {
  const { filters, change, clear } = props;
  const [open, setOpen] = useState(false);
  const on = filtersOn(filters);
  // Taking a filter off also takes away the button that did it.
  const filter = useRef<HTMLButtonElement>(null);
  const take = (off: () => void) => () => {
    off();
    filter.current?.focus();
  };
  return (
    <header className="simple-head">
      <h1 aria-live="polite">{headline}</h1>
      <Words label="Which jobs to show" value={filters.view} onChange={onView} items={views} />
      {any && (
        <div className="simple-tools">
          <SearchField
            label="Search jobs"
            placeholder={phone ? "Search" : "Title, company, skill or req ID"}
            value={filters.q}
            onChange={(q) => change({ q })}
          />
          <button ref={filter} type="button" className="link" aria-expanded={open} onClick={() => setOpen(!open)}>
            Filter
          </button>
          {!phone && <SortSelect filters={filters} change={change} />}
        </div>
      )}
      {open && phone && <FilterSheet {...props} search={false} onClose={() => setOpen(false)} />}
      {open && !phone && (
        <div className="simple-filters">
          <FilterFields {...props} />
        </div>
      )}
      {on.length > 0 && (
        <p className="filters-on">
          <span className="text-muted">Filtered by</span>
          {on.map((f) => (
            <span key={f.key}>
              {f.text}{" "}
              <button type="button" className="link" aria-label={`Remove ${f.text}`} onClick={take(() => change(f.off))}>
                Remove
              </button>
            </span>
          ))}
          <button type="button" className="link" onClick={take(clear)}>
            Clear filters
          </button>
        </p>
      )}
    </header>
  );
}

interface Rows {
  selectedId: string | null;
  openId: string | null;
  busyId: string | null;
  others: KnownJob[];
  configured: boolean;
  /** Two lines to a job, for want of width. */
  stacked: boolean;
  phone: boolean;
  act: JobActions;
}

export function SimpleDays({
  segments,
  folded,
  sayNew,
  preferredOnly,
  onFold,
  onPassRest,
  ...rows
}: Rows & {
  segments: Segment[];
  folded: Set<string>;
  sayNew: boolean;
  preferredOnly: boolean;
  onFold: (key: string) => void;
  onPassRest: (key: string) => void;
}) {
  return segments.map((s) => {
    const shut = folded.has(s.key);
    return (
      <section key={s.key} className="simple-day" data-segment={s.key} aria-labelledby={"day-" + s.key}>
        <div className="simple-date">
          <h2 id={"day-" + s.key}>
            <button
              type="button"
              aria-expanded={!shut}
              title={shut ? "Open" : "Fold away until tomorrow"}
              onClick={() => onFold(s.key)}
            >
              {s.name}
            </button>
          </h2>
          <span>
            {s.left && s.left < s.total ? `${s.left} left of ${s.total}` : plural(s.total, "job")}
            {shut && ", folded away"}
          </span>
          {rows.configured && s.left > 1 && !shut && (
            <button type="button" className="link" onClick={() => onPassRest(s.key)}>
              Pass the rest
            </button>
          )}
        </div>
        {!shut && (
          <SimpleList
            items={s.items}
            sayNew={sayNew && !s.key.startsWith("new")}
            unsaid={preferredOnly || s.key === "preferred" ? "Preferred" : ""}
            {...rows}
          />
        )}
      </section>
    );
  });
}

export function SimpleList({
  items,
  sayNew = false,
  unsaid = "",
  selectedId,
  openId,
  busyId,
  others,
  ...rest
}: Rows & { items: Item[]; sayNew?: boolean; unsaid?: string }) {
  return (
    <ul>
      {items.map((item) => {
        const { id } = item.job;
        return (
          <SimpleRow
            key={id}
            item={item}
            posted={postedWords(item.job.posted_ts)}
            sayNew={sayNew}
            unsaid={unsaid}
            selected={id === selectedId}
            open={id === openId}
            busy={id === busyId}
            others={id === openId ? others : null}
            {...rest}
          />
        );
      })}
    </ul>
  );
}

interface RowProps extends Pick<Rows, "configured" | "stacked" | "phone" | "act"> {
  item: Item;
  /** Worked out by the list, so it stays true while the page is open. */
  posted: string;
  sayNew: boolean;
  /** The note that the heading or the view has already made. */
  unsaid: string;
  selected: boolean;
  open: boolean;
  busy: boolean;
  others: KnownJob[] | null;
}

const same = (a: RowProps, b: RowProps) =>
  sameItem(a.item, b.item) &&
  (Object.keys(a) as (keyof RowProps)[]).every((k) => k === "item" || a[k] === b[k]);

const SimpleRow = memo(function SimpleRow({
  item,
  posted,
  sayNew,
  unsaid,
  selected,
  open,
  busy,
  configured,
  stacked,
  phone,
  others,
  act,
}: RowProps) {
  const { job, app, rule, passed } = item;
  const at = `${job.name} at ${job.company}`;
  const pay = payWords(job.details?.pay);
  // What rules a job out comes first, and "New" last.
  const says = [
    ...(pay ? [["", pay]] : []),
    ...notes(item, sayNew)
      .reverse()
      .filter(([, text]) => text !== unsaid),
  ].map(([cls, text]) => (
    <React.Fragment key={text}>
      {" "}
      <span className={`says ${cls}`}>{text}</span>
    </React.Fragment>
  ));
  const place = <span className="row-place">{placeWords(job)}</span>;
  return (
    <li
      className="simple-row"
      data-job={job.id}
      data-flip={"j:" + job.id}
      data-selected={selected || undefined}
      data-open={open || undefined}
      data-passed={(passed && unsaid !== "Passed") || undefined}
    >
      {!stacked && <b className="row-company">{job.company}</b>}
      <h3>
        <button
          type="button"
          data-job-title={job.id}
          aria-expanded={open}
          aria-controls={open ? `detail-${job.id}` : undefined}
          onClick={() => act.open(job.id)}
        >
          <span className="row-title">{job.name}</span>
          {!stacked && says}
        </button>
      </h3>
      {stacked ? (
        <p className="row-facts">
          <b>{job.company}</b>
          {place}
          {posted && <span className="row-posted">{posted}</span>}
          {says}
        </p>
      ) : (
        <>
          {place}
          <span className="row-posted">{posted}</span>
        </>
      )}
      <div className="row-acts">
        {!open && !phone && (
          <>
            <a href={safeUrl(job.url)} target="_blank" rel="noopener noreferrer" className="link at-need">
              Posting
            </a>
            {app ? (
              <button type="button" className="link at-need" data-track onClick={() => act.track(app.id)}>
                Tracker
              </button>
            ) : (
              configured &&
              !passed &&
              rule !== "hide" && (
                <button type="button" className="link at-need" data-apply disabled={busy} onClick={() => act.apply(job.id)}>
                  {busy ? "Saving" : "Applied"}
                </button>
              )
            )}
          </>
        )}
        {configured && rule === "hide" && !passed && (
          <button
            type="button"
            className="link"
            aria-label={`Stop hiding ${job.company}`}
            onClick={() => act.rule(job.id, null)}
          >
            Stop hiding
          </button>
        )}
        {configured && !app && (passed || rule !== "hide") && (
          <button
            type="button"
            className="link row-pass"
            data-cross={job.id}
            aria-label={passed ? `Restore ${at}` : `Pass on ${at}`}
            onClick={() => act.pass(job.id, open ? "detail" : "cross")}
          >
            {passed ? "Restore" : "Pass"}
          </button>
        )}
      </div>
      {open && (
        <JobDetail item={item} configured={configured} busy={busy} others={others || []} simple act={act} />
      )}
    </li>
  );
}, same);
