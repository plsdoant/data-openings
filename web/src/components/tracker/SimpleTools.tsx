"use client";

import React, { useState } from "react";
import type { ApplicationStatus } from "@/lib/types";
import { Dialog, Words } from "../controls";
import { SearchField } from "../feed/FilterSentence";
import { plural } from "../words";
import type { Range } from "./Grove";
import { SORTS, type Filter, type Sort } from "./status";

type Layout = "table" | "board";

const MORE: ApplicationStatus[] = ["Waiting response", "Saved", "No response", "Rejected", "Withdrawn"];

/** What narrows and orders the Tracker in the simple view. The dates set the
    same range that is picked on the grove. */
export function SimpleTools({
  count,
  active,
  total,
  shown,
  phone,
  filter,
  setFilter,
  search,
  setSearch,
  range,
  setRange,
  sort,
  setSort,
  layout,
  setLayout,
}: {
  count: (s: ApplicationStatus) => number;
  active: number;
  total: number;
  shown: number;
  phone: boolean;
  filter: Filter;
  setFilter: (f: Filter) => void;
  search: string;
  setSearch: (s: string) => void;
  range: Range | null;
  setRange: (r: Range | null) => void;
  sort: Sort;
  setSort: (s: Sort) => void;
  layout: Layout;
  setLayout: (l: Layout) => void;
}) {
  const [open, setOpen] = useState(false);
  const [dating, setDating] = useState(false);
  const from = range?.from || "";
  const to = range?.to || "";
  const pick = (r: Range) => setRange(r.from || r.to ? r : null);
  const more = MORE.find((s) => s === filter);

  const dates = (
    <span className="dates">
      <label className="labelled">
        Applied from
        <input type="date" className="field" value={from} max={to || undefined} onChange={(e) => pick({ from: e.target.value, to })} />
      </label>
      <label className="labelled">
        to
        <input type="date" className="field" value={to} min={from || undefined} onChange={(e) => pick({ from, to: e.target.value })} />
      </label>
    </span>
  );
  const order = (
    <select className="field sort" aria-label="Order" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
      {SORTS.map(([v, text]) => (
        <option key={v} value={v}>
          {text}
        </option>
      ))}
    </select>
  );

  return (
    <>
      {layout === "table" && (
        <div className="simple-status">
          <Words<Filter>
            label="Status"
            value={filter}
            onChange={setFilter}
            items={[
              ["all", "All", total],
              ["active", "Open", active],
              ["Assessment", "Assessment", count("Assessment")],
              ["Interviewing", "Interviewing", count("Interviewing")],
              ["Offer", "Offer", count("Offer")],
            ]}
          />
          <select
            className="field"
            aria-label="More statuses"
            data-on={more ? "" : undefined}
            value={more || ""}
            onChange={(e) => setFilter((e.target.value as ApplicationStatus) || "active")}
          >
            <option value="">More</option>
            {MORE.map((s) => (
              <option key={s} value={s}>
                {s} {count(s).toLocaleString("en-US")}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="simple-tools">
        <SearchField
          label="Search applications"
          placeholder={phone ? "Search" : "Company, role, req ID, notes"}
          value={search}
          onChange={setSearch}
        />
        {phone ? (
          <button type="button" className="link" aria-expanded={open} onClick={() => setOpen(true)}>
            Filter
          </button>
        ) : (
          <>
            {order}
            <button type="button" className="link" onClick={() => setLayout(layout === "table" ? "board" : "table")}>
              {layout === "table" ? "Show as board" : "Show as table"}
            </button>
            <button type="button" className="link" aria-expanded={dating} onClick={() => setDating(!dating)}>
              Dates
            </button>
            {dating && dates}
          </>
        )}
      </div>
      {open && phone && (
        <Dialog className="sheet" label="Filter" onClose={() => setOpen(false)}>
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              setOpen(false);
            }}
          >
            {dates}
            <label className="labelled">
              Order
              {order}
            </label>
            <label className="labelled">
              Shown as
              <select className="field" value={layout} onChange={(e) => setLayout(e.target.value as Layout)}>
                <option value="table">List</option>
                <option value="board">Board</option>
              </select>
            </label>
            <div className="sheet-end">
              <button type="submit" className="button">
                Show {plural(shown, "application")}
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </>
  );
}
