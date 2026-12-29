"use client";

import { useCallback, useState } from "react";
import { NO_FILTERS, type Filters, type Sort, type View } from "./model";

const VIEWS: View[] = ["inbox", "preferred", "all", "passed"];
const SORTS: Sort[] = ["smart", "found", "newest", "pay", "company"];

function read(): Filters {
  const p = new URLSearchParams(window.location.search);
  const only = (p.get("only") || "").split(",");
  const view = p.get("view") as View;
  const sort = p.get("sort") as Sort;
  return {
    view: VIEWS.includes(view) ? view : "inbox",
    sort: SORTS.includes(sort) ? sort : "smart",
    q: p.get("q") || "",
    role: p.get("role") || "",
    age: p.get("age") || "",
    mode: p.get("mode") || "",
    source: p.get("source") || "",
    where: p.get("where") || "",
    undergrad: only.includes("undergrad"),
    open: only.includes("open"),
    pay: only.includes("pay"),
  };
}

function write(f: Filters) {
  const url = new URL(window.location.href);
  const set = (k: string, v: string) =>
    v ? url.searchParams.set(k, v) : url.searchParams.delete(k);
  set("view", f.view === "inbox" ? "" : f.view);
  set("sort", f.sort === "smart" ? "" : f.sort);
  for (const k of ["q", "role", "age", "mode", "source", "where"] as const)
    set(k, f[k].trim());
  set(
    "only",
    (["undergrad", "open", "pay"] as const).filter((k) => f[k]).join(",")
  );
  window.history.replaceState(null, "", url.toString());
}

/** Filters live in the address, so they survive changing tabs and reloading. */
export function useFilters() {
  const [filters, setFilters] = useState<Filters>(read);
  const change = useCallback((patch: Partial<Filters>) => {
    setFilters((prev) => {
      const next = { ...prev, ...patch };
      queueMicrotask(() => write(next));
      return next;
    });
  }, []);
  const clear = useCallback(() => change(NO_FILTERS), [change]);
  return { filters, change, clear };
}
