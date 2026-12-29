/* What is on the stalk and where. No drawing and no controls in here. */

import type { Application, CompanyRuleKind, Job } from "@/lib/types";
import {
  hasWorkAuthRestriction,
  hourlyEquivalent,
  isGradOnly,
  normalizeRoleKey,
  regionsOf,
  roleCategoryOf,
  workModeOf,
  type RoleCategory,
} from "@/lib/utils";
import { redeal, type Deal } from "./deal";
import { cleanTitle, dayName, daysAgo, sinceWords } from "../words";

export type View = "inbox" | "preferred" | "all" | "passed";
export type Sort = "smart" | "found" | "newest" | "pay" | "company";

export interface Filters {
  view: View;
  q: string;
  role: string;
  age: string;
  mode: string;
  source: string;
  where: string;
  undergrad: boolean;
  open: boolean;
  pay: boolean;
  sort: Sort;
}

export const NO_FILTERS: Omit<Filters, "view" | "sort"> = {
  q: "",
  role: "",
  age: "",
  mode: "",
  source: "",
  where: "",
  undergrad: false,
  open: false,
  pay: false,
};

export function countFilters(f: Filters): number {
  return (Object.keys(NO_FILTERS) as (keyof typeof NO_FILTERS)[]).filter((k) =>
    typeof f[k] === "string" ? (f[k] as string).trim() : f[k]
  ).length;
}

/** A job plus everything about it that never changes while it is open. */
export interface KnownJob extends Job {
  name: string;
  role: RoleCategory;
  regions: string[];
  mode: ReturnType<typeof workModeOf>;
  gradOnly: boolean;
  restricted: boolean;
  hourly: number;
  when: number;
  days: number;
  text: string;
}

export function know(j: Job): KnownJob {
  const when = j.posted_ts || j.first_seen_ts;
  const name = cleanTitle(j.title);
  return {
    ...j,
    name,
    role: roleCategoryOf(j.title),
    regions: regionsOf(j.locations),
    mode: workModeOf(j),
    gradOnly: isGradOnly(j),
    restricted: hasWorkAuthRestriction(j),
    hourly: hourlyEquivalent(j.details?.pay),
    when,
    days: daysAgo(when),
    text: [name, j.company, j.req_id || "", ...j.locations, ...(j.details?.skills || [])]
      .join(" ")
      .toLowerCase(),
  };
}

export interface Item {
  job: KnownJob;
  rule: CompanyRuleKind | null;
  passed: boolean;
  app: Application | null;
  isNew: boolean;
  /** Still waiting for a decision, so it counts towards what's left. */
  open: boolean;
}

/** Match jobs to tracked applications by id, then company and req ID, then
    company and title. */
export function matchApplications(jobs: Job[], applications: Application[]) {
  const map = new Map<string, Application>();
  const byCompany = new Map<string, Application[]>();
  for (const a of applications) {
    if (a.job_id) map.set(a.job_id, a);
    const list = byCompany.get(a.company_key) || [];
    list.push(a);
    byCompany.set(a.company_key, list);
  }
  for (const j of jobs) {
    if (map.has(j.id)) continue;
    const sameCo = byCompany.get(j.company_key);
    if (!sameCo?.length) continue;
    if (j.req_id) {
      const req = j.req_id.toLowerCase();
      const hit = sameCo.find((a) => a.req_id && a.req_id.toLowerCase() === req);
      if (hit) {
        map.set(j.id, hit);
        continue;
      }
    }
    const role = normalizeRoleKey(j.title);
    if (role) {
      const hit = sameCo.find((a) => normalizeRoleKey(a.role) === role);
      if (hit) map.set(j.id, hit);
    }
  }
  return map;
}

export const isPassed = (i: Item) => i.passed || i.rule === "hide";

export function inView(i: Item, view: View, handled: Set<string>): boolean {
  if (view === "all") return true;
  if (view === "passed") return isPassed(i);
  if (view === "preferred") return i.rule === "prefer" && !i.passed;
  return !isPassed(i) && (!i.app || handled.has(i.job.id));
}

export function matches(i: Item, f: Filters, now: number): boolean {
  const j = i.job;
  const q = f.q.trim().toLowerCase();
  return !(
    (f.role && j.role !== f.role) ||
    (f.age && j.when < now - Number(f.age) * 86400) ||
    (f.mode && j.mode !== f.mode) ||
    (f.source && j.source !== f.source) ||
    (f.where && !j.regions.includes(f.where)) ||
    (f.undergrad && j.gradOnly) ||
    (f.open && j.restricted) ||
    (f.pay && !j.details?.pay) ||
    (q && !j.text.includes(q))
  );
}

export function compare(sort: Sort) {
  return (a: Item, b: Item): number => {
    const x = a.job;
    const y = b.job;
    if (sort === "smart")
      return (
        Number(b.rule === "prefer") - Number(a.rule === "prefer") ||
        y.when - x.when
      );
    if (sort === "found")
      return y.first_seen_ts - x.first_seen_ts || y.posted_ts - x.posted_ts;
    if (sort === "newest")
      return y.posted_ts - x.posted_ts || y.first_seen_ts - x.first_seen_ts;
    if (sort === "pay") return y.hourly - x.hourly || y.posted_ts - x.posted_ts;
    return x.company.localeCompare(y.company) || y.posted_ts - x.posted_ts;
  };
}

/** Whether a job hangs with the new ones, above everything else. */
export const leads = (i: Item, f: Filters, lead: boolean) =>
  lead && i.isNew && f.sort === "smart" && f.view === "inbox";

/** Which length of stalk a job belongs to, and what that length is called. */
function groupOf(i: Item, f: Filters, since: number | null, lead: boolean): [string, string, number] {
  const day = (ts: number): [string, string, number] => {
    const n = daysAgo(ts);
    return n > 14 ? ["d15", "Earlier", 115] : ["d" + n, dayName(n), 100 + n];
  };
  const j = i.job;
  switch (f.sort) {
    case "smart":
      if (since && leads(i, f, lead)) return ["new" + since, `New since ${sinceWords(since)}`, -1];
      return i.rule === "prefer" && f.view !== "preferred"
        ? ["preferred", "Preferred companies", 0]
        : day(j.when);
    case "newest":
      return j.posted_ts ? day(j.posted_ts) : ["undated", "No posting date", 999];
    case "found":
      return since && i.isNew
        ? ["new" + since, `Found since ${sinceWords(since)}`, 0]
        : day(j.first_seen_ts);
    case "pay":
      if (!j.hourly) return ["p0", "Pay not listed", 9];
      if (j.hourly >= 40) return ["p40", "$40 an hour and up", 1];
      if (j.hourly >= 30) return ["p30", "$30 to $40 an hour", 2];
      if (j.hourly >= 20) return ["p20", "$20 to $30 an hour", 3];
      return ["p10", "Under $20 an hour", 4];
    case "company": {
      const c = j.company.trim().charAt(0).toUpperCase();
      return /[A-Z]/.test(c) ? ["c" + c, c, c.charCodeAt(0)] : ["c#", "0 to 9", 1];
    }
  }
}

export interface Internode {
  id: number;
  left: Item[];
  right: Item[];
  slack: number;
  stagger: number;
}
export interface Segment {
  key: string;
  name: string;
  /** Age in days, which sets the colour of the stalk. */
  days: number;
  items: Item[];
  /** Jobs still to sort, and how many there were to begin with. */
  left: number;
  total: number;
  internodes: Internode[];
}

/** Down the stalk the days get older, unless it is sorted by something else.
    Then age says nothing, and the plant is one green. */
export const byDate = (sort: Sort) => sort !== "pay" && sort !== "company";
export const ONE_GREEN = 0;

/** The most one length of stalk may be older than the one above it, in days.
    Where days are missing the colour still turns gradually. */
const TURN = 3;

export function buildSegments(
  shown: Item[],
  all: Item[],
  f: Filters,
  since: number | null,
  lead: boolean,
  deal: Deal
): Segment[] {
  const groups = new Map<string, { name: string; rank: number; items: Item[] }>();
  for (const i of shown) {
    const [key, name, rank] = groupOf(i, f, since, lead);
    const g = groups.get(key);
    if (g) g.items.push(i);
    else groups.set(key, { name, rank, items: [i] });
  }
  const totals = new Map<string, number>();
  for (const i of all) {
    const [key] = groupOf(i, f, since, lead);
    totals.set(key, (totals.get(key) || 0) + 1);
  }
  const byId = new Map(shown.map((i) => [i.job.id, i]));
  const items = (ids: string[]) => ids.map((id) => byId.get(id)!);
  const knots = redeal(
    deal,
    new Map([...groups].map(([key, g]) => [key, g.items.map((i) => i.job.id)]))
  );
  let age = 0; // the crown's, and from there it only gets older
  return [...groups.entries()]
    .sort((a, b) => a[1].rank - b[1].rank)
    .map(([key, g]) => {
      if (byDate(f.sort) && g.rank >= 100 && g.rank <= 115)
        age = Math.min(Math.max(age, g.rank - 100), age + TURN);
      return {
        key,
        name: g.name,
        days: byDate(f.sort) ? age : ONE_GREEN,
        items: g.items,
        left: g.items.filter((i) => i.open).length,
        total: totals.get(key) || g.items.length,
        internodes: knots
          .get(key)!
          .map((k) => ({
            id: k.id,
            left: items(k.left),
            right: items(k.right),
            slack: k.slack,
            stagger: k.stagger,
          })),
      };
    });
}

/** Down the left of a joint, then down its right, then the next joint. */
export function readingOrder(segments: Segment[], folded: Set<string>): string[] {
  return segments
    .filter((s) => !folded.has(s.key))
    .flatMap((s) => s.internodes.flatMap((n) => [...n.left, ...n.right]))
    .map((i) => i.job.id);
}

/** Joints sit a pixel or three off the centre line, the same way every day. */
export function jointX(key: string, i: number): number {
  let h = 7 + i * 131;
  for (let c = 0; c < key.length; c++) h = (h * 31 + key.charCodeAt(c)) >>> 0;
  return (((h * 2654435761) >>> 0) / 4294967296 - 0.5) * 5.6;
}
