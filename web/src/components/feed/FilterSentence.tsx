"use client";

import React, { useState } from "react";
import { Dialog, WordSelect, WordToggle } from "../controls";
import { plural } from "../words";
import { countFilters, type Filters, type Sort } from "./model";

export interface FilterProps {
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
  ["vansh", "Vansh"],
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

const places = (regions: FilterProps["regions"]): [string, string][] => [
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

export function FilterSentence({ filters: f, change, clear, regions, matching }: FilterProps) {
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

const sentenceCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const word = (list: [string, string][], v: string) => list.find(([k]) => k === v)?.[1] || v;

function Choice({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: [string, string][];
  onChange: (v: string) => void;
}) {
  return (
    <label className="labelled">
      {label}
      <select className="field" value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {sentenceCase(text)}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Every filter but the search and the order, as labelled fields. */
export function FilterFields({ filters: f, change, regions }: Pick<FilterProps, "filters" | "change" | "regions">) {
  return (
    <>
      <Choice label="Role" value={f.role} options={ROLES} onChange={(role) => change({ role })} />
      <Choice label="Posted" value={f.age} options={AGES} onChange={(age) => change({ age })} />
      <Choice label="Place" value={f.where} options={places(regions)} onChange={(where) => change({ where })} />
      <Choice label="Work mode" value={f.mode} options={MODES} onChange={(mode) => change({ mode })} />
      <Choice label="Source" value={f.source} options={SOURCES} onChange={(source) => change({ source })} />
      <fieldset className="grid gap-1">
        <legend className="mb-1 text-muted">Only</legend>
        {ONLY.map(([key, text]) => (
          <label key={key} className="tick">
            <input
              type="checkbox"
              checked={f[key]}
              onChange={(e) => change({ [key]: e.target.checked })}
            />
            {sentenceCase(text)}
          </label>
        ))}
      </fieldset>
    </>
  );
}

export function SortSelect({ filters, change }: Pick<FilterProps, "filters" | "change">) {
  return (
    <select
      className="field sort"
      aria-label="Order"
      value={filters.sort}
      onChange={(e) => change({ sort: e.target.value as Sort })}
    >
      {SORTS.map(([v, text]) => (
        <option key={v} value={v}>
          {text}
        </option>
      ))}
    </select>
  );
}

/** Each filter that is on, in words, with what takes it off again. */
export function filtersOn(f: Filters): { key: string; text: string; off: Partial<Filters> }[] {
  const q = f.q.trim();
  const words: [keyof Filters, string][] = [
    ["q", q && `\u201c${q}\u201d`],
    ["role", f.role && word(ROLES, f.role)],
    ["age", f.age && word(AGES, f.age)],
    ["where", f.where && word([["United States", "United States, no state given"]], f.where)],
    ["mode", f.mode && word(MODES, f.mode)],
    ["source", f.source && word(SOURCES, f.source)],
    ...ONLY.map(([key, text]): [keyof Filters, string] => [key, f[key] ? text : ""]),
  ];
  return words
    .filter(([, text]) => text)
    .map(([key, text]) => ({
      key,
      text: sentenceCase(text),
      off: { [key]: typeof f[key] === "string" ? "" : false },
    }));
}

/** The same choices in a sheet, for phones. */
export function FilterSheet({
  onClose,
  search = true,
  ...props
}: FilterProps & {
  onClose: () => void;
  /** Off where the page has its own search field. */
  search?: boolean;
}) {
  const { filters: f, change, clear, matching } = props;
  return (
    <Dialog className="sheet" label={search ? "Search and filter" : "Filter"} onClose={onClose}>
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          onClose();
        }}
      >
        {search && (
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
        )}
        <FilterFields {...props} />
        <Choice label="Order" value={f.sort} options={SORTS} onChange={(sort) => change({ sort: sort as Sort })} />
        <div className="sheet-end">
          <button type="submit" className="button">
            Show {plural(matching, "job")}
          </button>
          {countFilters(f) > 0 && (
            <button type="button" className="link" onClick={clear}>
              Clear
            </button>
          )}
        </div>
      </form>
    </Dialog>
  );
}

/** Phones: one line that opens the filters. */
export function FilterLine(props: FilterProps) {
  const { filters: f } = props;
  const [open, setOpen] = useState(false);
  const on = countFilters(f);
  return (
    <>
      <button type="button" className="filter-line" onClick={() => setOpen(true)}>
        <span className="truncate">
          {f.q.trim()
            ? `Search: ${f.q.trim()}`
            : `${sentenceCase(word(ROLES, f.role))}, ${word(AGES, f.age)}`}
        </span>
        <span className="link shrink-0">{on ? `Filter (${on})` : "Filter"}</span>
      </button>
      {open && <FilterSheet {...props} onClose={() => setOpen(false)} />}
    </>
  );
}
