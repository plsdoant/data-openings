"use client";

import React, { useState } from "react";
import { Dialog, WordSelect, WordToggle } from "../controls";
import { plural } from "../words";
import { countFilters, type Filters, type Sort } from "./model";

interface Props {
  filters: Filters;
  change: (patch: Partial<Filters>) => void;
  clear: () => void;
  regions: { name: string; count: number }[];
  /** Jobs matching right now. */
  matching: number;
}

const ROLES: [string, string][] = [
  ["", "any role"],
  ["analyst", "data analyst roles"],
  ["science", "data science roles"],
  ["bi", "business and BI roles"],
  ["engineering", "data engineering roles"],
  ["other", "other roles"],
];
const AGES: [string, string][] = [
  ["", "any time"],
  ["1", "the past 24 hours"],
  ["3", "the past 3 days"],
  ["7", "the past 7 days"],
];
const MODES: [string, string][] = [
  ["", "any work mode"],
  ["remote", "remote"],
  ["hybrid", "hybrid"],
  ["onsite", "on site"],
];
const SOURCES: [string, string][] = [
  ["", "any source"],
  ["ats", "company job boards"],
  ["simplify", "Simplify"],
  ["jobright", "Jobright"],
];
const SORTS: [Sort, string][] = [
  ["smart", "New and preferred first"],
  ["found", "Most recently found first"],
  ["newest", "Newest posted first"],
  ["pay", "Highest pay first"],
  ["company", "Company, A to Z"],
];
const ONLY = [
  ["undergrad", "undergrad OK"],
  ["open", "no clearance or citizenship rule"],
  ["pay", "pay listed"],
] as const;

const places = (regions: Props["regions"]): [string, string][] => [
  ["", "anywhere in the US"],
  ...regions.map(
    (r) =>
      [
        r.name,
        r.name === "United States" ? "United States, no state given" : r.name,
      ] as [string, string]
  ),
];

export function SearchField({
  value,
  onChange,
  label,
  placeholder,
  className = "",
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
  placeholder: string;
  className?: string;
}) {
  return (
    <input
      type="search"
      aria-label={label}
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          if (value) onChange("");
          else e.currentTarget.blur();
        }
      }}
      className={`field ${className}`}
    />
  );
}

export function FilterSentence({ filters: f, change, clear, regions, matching }: Props) {
  const on = countFilters(f);
  return (
    <p className="sentence">
      Show{" "}
      <WordSelect label="Role" value={f.role} changed={!!f.role} options={ROLES} onChange={(role) => change({ role })} />{" "}
      from{" "}
      <WordSelect label="Posted" value={f.age} changed={!!f.age} options={AGES} onChange={(age) => change({ age })} />,{" "}
      <WordSelect label="Place" value={f.where} changed={!!f.where} options={places(regions)} onChange={(where) => change({ where })} />,{" "}
      <WordSelect label="Work mode" value={f.mode} changed={!!f.mode} options={MODES} onChange={(mode) => change({ mode })} />, via{" "}
      <WordSelect label="Source" value={f.source} changed={!!f.source} options={SOURCES} onChange={(source) => change({ source })} />
      . Only{" "}
      {ONLY.map(([key, text], i) => (
        <React.Fragment key={key}>
          <span className="whitespace-nowrap">
            <WordToggle on={f[key]} onChange={(v) => change({ [key]: v })}>
              {text}
            </WordToggle>
            {i < ONLY.length - 1 ? "," : "."}
          </span>{" "}
        </React.Fragment>
      ))}
      <WordSelect label="Sort" value={f.sort} changed={f.sort !== "smart"} options={SORTS} onChange={(sort) => change({ sort: sort as Sort })} />
      .
      {on > 0 && matching > 0 && (
        <>
          {" "}
          <button type="button" className="link" onClick={clear}>
            Clear filters
          </button>
        </>
      )}
    </p>
  );
}

/** Phones: one line that opens the same choices in a sheet. */
export function FilterLine(props: Props) {
  const { filters: f, change, clear, regions, matching } = props;
  const [open, setOpen] = useState(false);
  const on = countFilters(f);
  const word = (list: [string, string][], v: string) =>
    list.find(([k]) => k === v)?.[1] || v;
  const role = word(ROLES, f.role);
  const select = (
    label: string,
    value: string,
    options: [string, string][],
    set: (v: string) => void
  ) => (
    <label className="labelled">
      {label}
      <select className="field" value={value} onChange={(e) => set(e.target.value)}>
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text.charAt(0).toUpperCase() + text.slice(1)}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <>
      <button type="button" className="filter-line" onClick={() => setOpen(true)}>
        <span className="truncate">
          {f.q.trim()
            ? `Search: ${f.q.trim()}`
            : `${role.charAt(0).toUpperCase() + role.slice(1)}, ${word(AGES, f.age)}`}
        </span>
        <span className="link shrink-0">{on ? `Filter (${on})` : "Filter"}</span>
      </button>
      {open && (
        <Dialog className="sheet" label="Search and filter" onClose={() => setOpen(false)}>
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              setOpen(false);
            }}
          >
            <label className="labelled">
              Search
              <input
                type="search"
                className="field"
                value={f.q}
                placeholder="Title, company, skill or req ID"
                onChange={(e) => change({ q: e.target.value })}
              />
            </label>
            {select("Role", f.role, ROLES, (role) => change({ role }))}
            {select("Posted", f.age, AGES, (age) => change({ age }))}
            {select("Place", f.where, places(regions), (where) => change({ where }))}
            {select("Work mode", f.mode, MODES, (mode) => change({ mode }))}
            {select("Source", f.source, SOURCES, (source) => change({ source }))}
            <fieldset className="grid gap-1">
              <legend className="mb-1 text-muted">Only</legend>
              {ONLY.map(([key, text]) => (
                <label key={key} className="tick">
                  <input
                    type="checkbox"
                    checked={f[key]}
                    onChange={(e) => change({ [key]: e.target.checked })}
                  />
                  {text.charAt(0).toUpperCase() + text.slice(1)}
                </label>
              ))}
            </fieldset>
            {select("Order", f.sort, SORTS, (sort) => change({ sort: sort as Sort }))}
            <div className="sheet-end">
              <button type="submit" className="button">
                Show {plural(matching, "job")}
              </button>
              {on > 0 && (
                <button type="button" className="link" onClick={clear}>
                  Clear
                </button>
              )}
            </div>
          </form>
        </Dialog>
      )}
    </>
  );
}
