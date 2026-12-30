"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import type { Application, ApplicationStatus } from "@/lib/types";
import { Dialog, WordSelect, Words } from "../controls";
import { SearchField } from "../feed/FilterSentence";
import { keysBusy, useEvent, useMedia } from "../hooks";
import { Icon, StatusMark } from "../plant/Plant";
import type { Workspace } from "../useWorkspace";
import { fullDate, plural, safeUrl, shortDate } from "../words";
import { ApplicationPanel } from "./ApplicationPanel";
import { Grove, type Range } from "./Grove";
import { StatusSelect } from "./StatusSelect";
import { SimpleTools } from "./SimpleTools";
import { isClosed, roleWords, SORTS, waited, type Filter, type Sort } from "./status";

const COLUMNS: { name: string; mark?: ApplicationStatus; has: ApplicationStatus[] }[] = [
  { name: "Saved", mark: "Saved", has: ["Saved"] },
  { name: "Waiting", mark: "Waiting response", has: ["Waiting response"] },
  { name: "Assessment", mark: "Assessment", has: ["Assessment"] },
  { name: "Interviewing", mark: "Interviewing", has: ["Interviewing"] },
  { name: "Offer", mark: "Offer", has: ["Offer"] },
  { name: "Rejected", has: ["Rejected"] },
  { name: "Closed", has: ["No response", "Withdrawn"] },
];

interface Props {
  ws: Workspace;
  simple: boolean;
  focusId: string | null;
  onFocused: () => void;
}

export function TrackerView({ ws, simple, focusId, onFocused }: Props) {
  const { applications, configured } = ws;
  const phone = useMedia("(max-width: 639px)");
  const [layout, setLayout] = useState<"table" | "board">("table");
  const [filter, setFilter] = useState<Filter>(focusId ? "all" : "active");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<Sort>("updated");
  const [range, setRange] = useState<Range | null>(null);
  const [openId, setOpenId] = useState<string | null>(focusId);
  const [adding, setAdding] = useState(false);
  const [finding, setFinding] = useState(false);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (focusId) onFocused();
  }, [focusId, onFocused]);

  const count = useMemo(() => {
    const n: Partial<Record<ApplicationStatus, number>> = {};
    let week = 0;
    const from = new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10);
    for (const a of applications) {
      n[a.status] = (n[a.status] || 0) + 1;
      if (a.applied_date >= from && a.status !== "Saved") week++;
    }
    const of = (s: ApplicationStatus) => n[s] || 0;
    const closed = of("No response") + of("Rejected") + of("Withdrawn");
    return { of, week, active: applications.length - closed };
  }, [applications]);

  /** The dates chosen, first one first. In the simple view either can be left
      out, or typed the wrong way round. */
  const ends = useMemo(
    () => (range?.from && range.to && range.from > range.to ? { from: range.to, to: range.from } : range),
    [range]
  );

  const matching = useMemo(() => {
    const q = search.trim().toLowerCase();
    return applications.filter((a) => {
      if (layout === "table") {
        if (filter === "active" ? isClosed(a) : filter !== "all" && a.status !== filter)
          return false;
      }
      return (
        !q ||
        `${a.company} ${a.role} ${a.req_id} ${a.notes} ${a.status}`.toLowerCase().includes(q)
      );
    });
  }, [applications, layout, filter, search]);

  const shown = useMemo(() => {
    const rows = ends
      ? matching.filter((a) => a.applied_date >= ends.from && (!ends.to || a.applied_date <= ends.to))
      : [...matching];
    const by = (k: "last_update" | "applied_date") => (a: Application, b: Application) =>
      (b[k] || "").localeCompare(a[k] || "");
    return rows.sort((a, b) =>
      sort === "company"
        ? a.company.localeCompare(b.company)
        : sort === "applied"
          ? by("applied_date")(a, b) || by("last_update")(a, b)
          : by("last_update")(a, b) || by("applied_date")(a, b)
    );
  }, [matching, ends, sort]);

  // Closed ones already stand back, so the everyday view dims nothing.
  const lit = useMemo(
    () =>
      search.trim() || (layout === "table" && filter !== "active" && filter !== "all")
        ? new Set(matching.map((a) => a.id))
        : null,
    [matching, search, filter, layout]
  );

  const onKey = useEvent((e: KeyboardEvent) => {
    if (keysBusy(e) || (e.key !== "j" && e.key !== "k")) return;
    const rows = [...(list.current?.querySelectorAll<HTMLElement>("[data-app]") || [])];
    if (!rows.length) return;
    e.preventDefault();
    const at = rows.indexOf(document.activeElement as HTMLElement);
    const next = rows[at < 0 ? 0 : Math.max(0, Math.min(rows.length - 1, at + (e.key === "j" ? 1 : -1)))];
    next.focus({ preventScroll: true });
    next.scrollIntoView({ block: "nearest" });
  });
  useEffect(() => {
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onKey]);

  // The strip shows closed applications too, so picking dates on it has to
  // list them, or most of what was picked would seem to be missing.
  const pickDates = (r: Range, live: boolean) => {
    setRange(r);
    if (filter === "active" && !live) setFilter("all");
  };

  // The grove draws both ends, so one left open runs to the last date there is.
  const span = useMemo(() => {
    if (!ends || (ends.from && ends.to)) return ends;
    const dates = applications.map((a) => a.applied_date).filter(Boolean).sort();
    const from = ends.from || [dates[0], ends.to].sort()[0];
    return { from, to: ends.to || [dates[dates.length - 1], from].sort()[1] };
  }, [ends, applications]);

  const open = openId ? applications.find((a) => a.id === openId) || null : null;
  const stages = [
    count.of("Offer") && plural(count.of("Offer"), "offer"),
    count.of("Interviewing") && `${count.of("Interviewing")} interviewing`,
    count.of("Assessment") && plural(count.of("Assessment"), "assessment"),
  ].filter(Boolean);
  const headline = !applications.length
    ? "No applications yet."
    : `${count.active} still open${stages.length ? `, ${stages.join(", ")}` : ""}. ${count.week} sent this week.`;

  const links = (a: Application) => (
    <>
      {safeUrl(a.latest_email) && (
        <a className={simple ? "link" : "icon-link"} href={a.latest_email} target="_blank" rel="noopener noreferrer" title="Latest email" aria-label={simple ? `Email from ${a.company}` : `Latest email from ${a.company}`} onClick={(e) => e.stopPropagation()}>
          {simple ? "Email" : <Icon name="mail" />}
        </a>
      )}
      {safeUrl(a.job_url) && (
        <a className={simple ? "link" : "icon-link"} href={a.job_url} target="_blank" rel="noopener noreferrer" title="Job posting" aria-label={simple ? `Posting at ${a.company}` : `Job posting at ${a.company}`} onClick={(e) => e.stopPropagation()}>
          {simple ? "Posting" : <Icon name="posting" />}
        </a>
      )}
    </>
  );
  /** Its date, and in the simple view the days it waited, which the grove
      shows by height. */
  const applied = (a: Application) => {
    const date = shortDate(a.applied_date);
    if (!simple || !date || a.status === "Saved") return date;
    const days = waited(a, Date.now());
    return `${date}, ${days ? plural(days, "day") : a.status === "Rejected" ? "same day" : "today"}`;
  };
  const name = (a: Application) => (
    <button
      type="button"
      data-app={a.id}
      aria-label={`Open ${a.company}, ${roleWords(a.role)}`}
      onClick={(e) => {
        e.stopPropagation();
        setOpenId(a.id);
      }}
    >
      {a.company}
    </button>
  );
  const status = (a: Application) => (
    <StatusSelect
      value={a.status}
      label={`Status for ${a.company}`}
      disabled={!configured}
      onChange={(s) => ws.setStatus(a.id, s)}
    />
  );

  return (
    <div className="tracker">
      <div className="tracker-head">
        <h1>{headline}</h1>
        {configured && (
          <button type="button" className={phone ? "link" : "button"} onClick={() => setAdding(true)}>
            Add application
          </button>
        )}
      </div>

      {applications.length > 0 && (
        <>
          {simple ? (
            <SimpleTools
              count={count.of}
              active={count.active}
              total={applications.length}
              shown={shown.length}
              phone={phone}
              {...{ filter, setFilter, search, setSearch, range, setRange, sort, setSort, layout, setLayout }}
            />
          ) : (
          <>
          <Grove applications={applications} matching={lit} range={span} onRange={pickDates} onOpen={setOpenId} phone={phone} />
          <div className="tracker-tools">
            {layout === "table" ? (
              <Words<Filter>
                label="Status"
                value={filter}
                onChange={setFilter}
                scroll={phone}
                items={[
                  ["active", "Open", count.active],
                  ["Interviewing", "Interviewing", count.of("Interviewing")],
                  ["Assessment", "Assessment", count.of("Assessment")],
                  ["Waiting response", "Waiting", count.of("Waiting response")],
                  ["Offer", "Offer", count.of("Offer")],
                  ["Saved", "Saved", count.of("Saved")],
                  ["No response", "No response", count.of("No response")],
                  ["Rejected", "Rejected", count.of("Rejected")],
                  ["Withdrawn", "Withdrawn", count.of("Withdrawn")],
                  ["all", "All", applications.length],
                ]}
              />
            ) : (
              <span />
            )}
            {phone ? (
              <button type="button" className="filter-line" onClick={() => setFinding(true)}>
                <span className="truncate">
                  {search.trim() ? `Search: ${search.trim()}` : SORTS.find(([k]) => k === sort)![1]}
                </span>
                <span className="link shrink-0">Filter</span>
              </button>
            ) : (
            <div className="tracker-find">
              <SearchField label="Search applications" placeholder="Search company, role, req ID, notes" value={search} onChange={setSearch} />
              <WordSelect label="Order" value={sort} options={SORTS} onChange={(v) => setSort(v as Sort)} />
              <button type="button" className="link" onClick={() => setLayout(layout === "table" ? "board" : "table")}>
                {layout === "table" ? "Show as board" : "Show as table"}
              </button>
            </div>
            )}
          </div>
          {finding && (
            <Dialog className="sheet" label="Search and order" onClose={() => setFinding(false)}>
              <form
                className="grid gap-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  setFinding(false);
                }}
              >
                <label className="labelled">
                  Search
                  <input
                    type="search"
                    className="field"
                    value={search}
                    placeholder="Company, role, req ID, notes"
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </label>
                <label className="labelled">
                  Order
                  <select className="field" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
                    {SORTS.map(([v, text]) => (
                      <option key={v} value={v}>
                        {text}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="labelled">
                  Shown as
                  <select className="field" value={layout} onChange={(e) => setLayout(e.target.value as typeof layout)}>
                    <option value="table">List</option>
                    <option value="board">Board</option>
                  </select>
                </label>
                <div className="sheet-end">
                  <button type="submit" className="button">
                    Show {plural(shown.length, "application")}
                  </button>
                  {search.trim() && (
                    <button type="button" className="link" onClick={() => setSearch("")}>
                      Clear search
                    </button>
                  )}
                </div>
              </form>
            </Dialog>
          )}
          </>
          )}
          {ends && (
            <p className="tracker-range" role="status">
              Applied{" "}
              {!ends.to
                ? `since ${shortDate(ends.from)}`
                : !ends.from
                  ? `up to ${shortDate(ends.to)}`
                  : `${shortDate(ends.from)} to ${shortDate(ends.to)}`}
              , {plural(shown.length, "application")}.{" "}
              <button type="button" className="link" onClick={() => setRange(null)}>
                Clear dates
              </button>
            </p>
          )}
        </>
      )}

      <div ref={list}>
        {!applications.length ? (
          <p className="tracker-none">
            Mark a job applied in the Feed and it shows up here. You can also add one yourself, or
            bring in a Google Sheet from Import.
          </p>
        ) : layout === "board" ? (
          <div className="board">
            {COLUMNS.map((col) => {
              const rows = shown.filter((a) => col.has.includes(a.status));
              return (
                <section key={col.name} aria-label={col.name}>
                  <h2>
                    {!simple && col.mark && <StatusMark status={col.mark} />}
                    {col.name} <span className="count">{rows.length}</span>
                  </h2>
                  <ul tabIndex={rows.length > 6 ? 0 : undefined}>
                    {rows.map((a) => (
                      <li key={a.id} onClick={() => setOpenId(a.id)}>
                        <div className="board-top">
                          {name(a)}
                          {simple ? (
                            <span title={fullDate(a.applied_date)}>{applied(a)}</span>
                          ) : (
                            <span title={fullDate(a.last_update)}>{shortDate(a.last_update)}</span>
                          )}
                        </div>
                        <p className={roleWords(a.role) === a.role ? "role" : "role unnamed"}>{roleWords(a.role)}</p>
                        {col.name === "Closed" && <p className="text-muted">{a.status}</p>}
                        {a.notes && <p className="board-note">{a.notes}</p>}
                        {((!simple && a.req_id) || a.latest_email || a.job_url) && (
                          <div className="board-foot">
                            <span>{!simple && a.req_id}</span>
                            <span>{links(a)}</span>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
        ) : !shown.length ? (
          <p className="tracker-none">
            {search.trim() || range ? "Nothing matches. " : "None with this status."}
            {(search.trim() || range) && (
              <button
                type="button"
                className="link"
                onClick={() => {
                  setSearch("");
                  setRange(null);
                }}
              >
                Clear search and dates
              </button>
            )}
          </p>
        ) : phone ? (
          <ul className="app-list">
            {shown.map((a) => (
              <li key={a.id} onClick={() => setOpenId(a.id)}>
                <div className="board-top">
                  {name(a)}
                  <span>{applied(a)}</span>
                </div>
                <p className={roleWords(a.role) === a.role ? "role" : "role unnamed"}>{roleWords(a.role)}</p>
                <div className="app-list-foot">
                  {status(a)}
                  <span>{links(a)}</span>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <table className="apps">
            <thead>
              <tr>
                <th scope="col">Status</th>
                <th scope="col">Company</th>
                <th scope="col">Role</th>
                {!simple && <th scope="col" className="c-req">Req ID</th>}
                <th scope="col" className="c-date">Applied</th>
                {!simple && <th scope="col" className="c-date c-updated">Updated</th>}
                <th scope="col" className="c-notes">Notes</th>
                <th scope="col" className="c-links">Links</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((a) => (
                <tr key={a.id} onClick={() => setOpenId(a.id)}>
                  <td className="c-status">{status(a)}</td>
                  <td className="c-company">{name(a)}</td>
                  <td className={roleWords(a.role) === a.role ? "c-role" : "c-role unnamed"} title={roleWords(a.role)}>
                    {roleWords(a.role)}
                  </td>
                  {!simple && <td className="c-req">{a.req_id}</td>}
                  <td className="c-date" title={fullDate(a.applied_date)}>{applied(a)}</td>
                  {!simple && (
                    <td className="c-date c-updated" title={fullDate(a.last_update)}>{shortDate(a.last_update)}</td>
                  )}
                  <td className="c-notes" title={a.notes || undefined}>{a.notes}</td>
                  <td className="c-links">{links(a)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {(open || adding) && (
        <ApplicationPanel
          key={open?.id || "new"}
          app={open}
          configured={configured}
          simple={simple}
          onClose={() => {
            setOpenId(null);
            setAdding(false);
          }}
          onAdd={ws.addApplication}
          onSave={ws.updateApplication}
          onDelete={ws.deleteApplication}
        />
      )}
    </div>
  );
}
