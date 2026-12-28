"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import type {
  Application,
  CompanyRule,
  CompanyRuleKind,
  DismissedJob,
  Job,
} from "@/lib/types";
import {
  formatGradWindow,
  formatPay,
  formatTsDate,
  hasWorkAuthRestriction,
  hourlyEquivalent,
  isGradOnly,
  normalizeRoleKey,
  regionsOf,
  roleCategoryOf,
  shortAgo,
  sourceLabel,
  timeAgo,
  workModeOf,
} from "@/lib/utils";
import { StatusBadge } from "./StatusBadge";
import {
  Check,
  ExternalLink,
  EyeOff,
  Filter,
  MapPin,
  Search,
  ShieldAlert,
  Sparkles,
  Star,
  Undo2,
  X,
  Bookmark,
} from "lucide-react";

type FeedSubView = "inbox" | "preferred" | "all" | "hidden";

interface FeedViewProps {
  jobs: Job[];
  applications: Application[];
  companyRules: CompanyRule[];
  dismissedJobs: DismissedJob[];
  configured: boolean;
  onQuickApply: (job: Job, status?: "Waiting response" | "Saved") => Promise<void>;
  onDismissJob: (job: Job, undo?: boolean) => Promise<void>;
  onSetCompanyRule: (
    companyName: string,
    companyKey: string,
    rule: CompanyRuleKind | null
  ) => Promise<void>;
  onOpenInTracker: (appId: string) => void;
}

export function FeedView({
  jobs,
  applications,
  companyRules,
  dismissedJobs,
  configured,
  onQuickApply,
  onDismissJob,
  onSetCompanyRule,
  onOpenInTracker,
}: FeedViewProps) {
  const [subView, setSubView] = useState<FeedSubView>("inbox");
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [ageFilter, setAgeFilter] = useState("");
  const [modeFilter, setModeFilter] = useState("");
  const [sourceFilter, setSourceFilter] = useState("");
  const [regionFilter, setRegionFilter] = useState("");
  const [undergradOnly, setUndergradOnly] = useState(false);
  const [noAuthRestrict, setNoAuthRestrict] = useState(false);
  const [hasPayOnly, setHasPayOnly] = useState(false);
  const [sortBy, setSortBy] = useState<
    "smart" | "found" | "newest" | "pay" | "company"
  >("smart");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showMobileFilters, setShowMobileFilters] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const listRef = useRef<HTMLDivElement>(null);
  const detailHeadingRef = useRef<HTMLHeadingElement>(null);
  // Last list position of the selection, so j/k carry on after it leaves the list
  const lastIndexRef = useRef(-1);
  // Set by a keyboard action: where to go if the acted-on listing leaves the list
  const advanceRef = useRef<{ from: string; order: string[] } | null>(null);
  // Where focus should land once the selection has rendered
  const focusNextRef = useRef<"row" | "detail" | null>(null);

  const ruleByCompany = useMemo(() => {
    const m = new Map<string, CompanyRuleKind>();
    for (const r of companyRules) m.set(r.company_key, r.rule);
    return m;
  }, [companyRules]);

  const dismissedSet = useMemo(
    () => new Set(dismissedJobs.map((d) => d.job_id)),
    [dismissedJobs]
  );

  // Match each job to an existing application (by job_id, company+req_id, or company+normalized title)
  const appByJobId = useMemo(() => {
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
        const reqLow = j.req_id.toLowerCase();
        const reqHit = sameCo.find(
          (a) => a.req_id && a.req_id.toLowerCase() === reqLow
        );
        if (reqHit) {
          map.set(j.id, reqHit);
          continue;
        }
      }

      const jRole = normalizeRoleKey(j.title);
      if (jRole) {
        const titleHit = sameCo.find((a) => normalizeRoleKey(a.role) === jRole);
        if (titleHit) map.set(j.id, titleHit);
      }
    }
    return map;
  }, [jobs, applications]);

  const enrichedJobs = useMemo(() => {
    return jobs.map((j) => ({
      ...j,
      _role: roleCategoryOf(j.title),
      _regions: regionsOf(j.locations),
      _mode: workModeOf(j),
      _gradOnly: isGradOnly(j),
      _authRestrict: hasWorkAuthRestriction(j),
      _payHourly: hourlyEquivalent(j.details?.pay),
      _companyRule: ruleByCompany.get(j.company_key) || null,
      _dismissed: dismissedSet.has(j.id),
      _app: appByJobId.get(j.id) || null,
    }));
  }, [jobs, ruleByCompany, dismissedSet, appByJobId]);

  const availableRegions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const j of enrichedJobs) {
      for (const r of j._regions) {
        counts.set(r, (counts.get(r) || 0) + 1);
      }
    }
    const states = [...counts.keys()]
      .filter((r) => r !== "Remote" && r !== "United States")
      .sort((a, b) => a.localeCompare(b));
    const list: string[] = [];
    if (counts.has("Remote")) list.push("Remote");
    list.push(...states);
    if (counts.has("United States")) list.push("United States");
    return list.map((name) => ({ name, count: counts.get(name) || 0 }));
  }, [enrichedJobs]);

  const counts = useMemo(() => {
    let inbox = 0;
    let preferred = 0;
    let hidden = 0;
    for (const j of enrichedJobs) {
      const isHidden = j._dismissed || j._companyRule === "hide";
      if (isHidden) {
        hidden++;
        continue;
      }
      if (!j._app) inbox++;
      if (j._companyRule === "prefer" && !j._app) preferred++;
    }
    return { inbox, preferred, all: enrichedJobs.length, hidden };
  }, [enrichedJobs]);

  const filteredJobs = useMemo(() => {
    const q = search.trim().toLowerCase();
    const ageCutoff = ageFilter
      ? Date.now() / 1000 - Number(ageFilter) * 86400
      : 0;

    const list = enrichedJobs.filter((j) => {
      const isHidden = j._dismissed || j._companyRule === "hide";
      if (subView === "inbox") {
        if (isHidden || j._app) return false;
      } else if (subView === "preferred") {
        if (j._companyRule !== "prefer" || j._dismissed) return false;
      } else if (subView === "hidden") {
        if (!isHidden) return false;
      }

      if (roleFilter && j._role !== roleFilter) return false;
      if (ageCutoff && (j.posted_ts || j.first_seen_ts) < ageCutoff)
        return false;
      if (modeFilter && j._mode !== modeFilter) return false;
      if (sourceFilter && j.source !== sourceFilter) return false;
      if (regionFilter && !j._regions.includes(regionFilter)) return false;
      if (undergradOnly && j._gradOnly) return false;
      if (noAuthRestrict && j._authRestrict) return false;
      if (hasPayOnly && !j.details?.pay) return false;

      if (q) {
        const hay = [
          j.title,
          j.company,
          j.req_id || "",
          ...j.locations,
          ...(j.details?.skills || []),
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });

    list.sort((a, b) => {
      if (sortBy === "smart") {
        const pa = a._companyRule === "prefer" ? 1 : 0;
        const pb = b._companyRule === "prefer" ? 1 : 0;
        if (pa !== pb) return pb - pa;
        return (
          (b.posted_ts || b.first_seen_ts) - (a.posted_ts || a.first_seen_ts)
        );
      }
      if (sortBy === "found") {
        return b.first_seen_ts - a.first_seen_ts || b.posted_ts - a.posted_ts;
      }
      if (sortBy === "newest") {
        return b.posted_ts - a.posted_ts || b.first_seen_ts - a.first_seen_ts;
      }
      if (sortBy === "pay") {
        return b._payHourly - a._payHourly || b.posted_ts - a.posted_ts;
      }
      return (
        a.company.localeCompare(b.company) || b.posted_ts - a.posted_ts
      );
    });

    return list;
  }, [
    enrichedJobs,
    subView,
    search,
    roleFilter,
    ageFilter,
    modeFilter,
    sourceFilter,
    regionFilter,
    undergradOnly,
    noAuthRestrict,
    hasPayOnly,
    sortBy,
  ]);

  const selectedJob = useMemo(
    () =>
      enrichedJobs.find((j) => j.id === selectedId) || null,
    [enrichedJobs, selectedId]
  );

  const sameCompanyJobs = useMemo(() => {
    if (!selectedJob) return [];
    return enrichedJobs.filter(
      (j) =>
        j.company_key === selectedJob.company_key && j.id !== selectedJob.id
    );
  }, [enrichedJobs, selectedJob]);

  function rowTitle(id: string) {
    return listRef.current?.querySelector<HTMLButtonElement>(
      `[data-job-title="${CSS.escape(id)}"]`
    );
  }

  useEffect(() => {
    const idx = filteredJobs.findIndex((j) => j.id === selectedId);
    const advance = advanceRef.current;
    advanceRef.current = null;
    if (idx < 0 && advance && advance.from === selectedId) {
      const visible = new Set(filteredJobs.map((j) => j.id));
      focusNextRef.current = "row";
      setSelectedId(advance.order.find((id) => visible.has(id)) || null);
    }
  }, [filteredJobs]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const idx = filteredJobs.findIndex((j) => j.id === selectedId);
    if (idx >= 0) lastIndexRef.current = idx;
    else if (!selectedId) lastIndexRef.current = -1;
  }, [filteredJobs, selectedId]);

  useEffect(() => {
    const target = focusNextRef.current;
    focusNextRef.current = null;
    if (!selectedId || !target) return;
    if (target === "detail") {
      detailHeadingRef.current?.focus({ preventScroll: true });
      return;
    }
    const title = rowTitle(selectedId);
    title?.focus({ preventScroll: true });
    title?.closest("[data-job-row]")?.scrollIntoView({ block: "nearest" });
  }, [selectedId]);

  function openDetails(id: string) {
    if (id === selectedId) detailHeadingRef.current?.focus({ preventScroll: true });
    else {
      focusNextRef.current = "detail";
      setSelectedId(id);
    }
  }

  function closeDetails() {
    if (selectedId) rowTitle(selectedId)?.focus({ preventScroll: true });
    setSelectedId(null);
  }

  // Keyboard navigation: j/k move, o open link, a mark applied, x pass, p prefer co, h hide co
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement)?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        (e.target as HTMLElement)?.isContentEditable
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === "Escape" && selectedId) {
        closeDetails();
        return;
      }
      if (!filteredJobs.length) return;

      const idx = filteredJobs.findIndex((j) => j.id === selectedId);
      const last = filteredJobs.length - 1;
      const moveTo = (i: number) => {
        const target = filteredJobs[Math.max(0, Math.min(i, last))];
        if (target.id === selectedId) return;
        focusNextRef.current = "row";
        setSelectedId(target.id);
      };
      const planAdvance = () => {
        if (!selectedId || idx < 0) return;
        advanceRef.current = {
          from: selectedId,
          order: [
            ...filteredJobs.slice(idx + 1),
            ...filteredJobs.slice(0, idx).reverse(),
          ].map((j) => j.id),
        };
      };
      if (e.key === "j" || e.key === "ArrowDown") {
        e.preventDefault();
        // If the selection just left the list, its old slot holds the next one
        moveTo(idx >= 0 ? idx + 1 : lastIndexRef.current);
      } else if (e.key === "k" || e.key === "ArrowUp") {
        e.preventDefault();
        moveTo((idx >= 0 ? idx : lastIndexRef.current) - 1);
      } else if (selectedJob && !e.repeat) {
        if (e.key === "o") {
          window.open(selectedJob.url, "_blank", "noopener");
        } else if (e.key === "a" && configured && !selectedJob._app) {
          planAdvance();
          onQuickApply(selectedJob, "Waiting response");
        } else if (e.key === "x" && configured) {
          planAdvance();
          onDismissJob(selectedJob, selectedJob._dismissed);
        } else if (e.key === "p" && configured) {
          onSetCompanyRule(
            selectedJob.company,
            selectedJob.company_key,
            selectedJob._companyRule === "prefer" ? null : "prefer"
          );
        } else if (e.key === "h" && configured) {
          planAdvance();
          onSetCompanyRule(
            selectedJob.company,
            selectedJob.company_key,
            selectedJob._companyRule === "hide" ? null : "hide"
          );
        }
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    filteredJobs,
    selectedId,
    selectedJob,
    configured,
    onQuickApply,
    onDismissJob,
    onSetCompanyRule,
  ]);

  const hasActiveFilters = Boolean(
    search ||
      roleFilter ||
      ageFilter ||
      modeFilter ||
      sourceFilter ||
      regionFilter ||
      undergradOnly ||
      noAuthRestrict ||
      hasPayOnly
  );

  function resetFilters() {
    setSearch("");
    setRoleFilter("");
    setAgeFilter("");
    setModeFilter("");
    setSourceFilter("");
    setRegionFilter("");
    setUndergradOnly(false);
    setNoAuthRestrict(false);
    setHasPayOnly(false);
  }

  async function runAction(id: string, fn: () => Promise<void>) {
    setBusyId(id);
    try {
      await fn();
    } finally {
      setBusyId(null);
    }
  }

  const nowSec = Date.now() / 1000;

  return (
    <div className="space-y-4">
      {/* Subview tabs & search */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:pb-0">
          {(
            [
              ["inbox", "Inbox", counts.inbox],
              ["preferred", "Preferred ★", counts.preferred],
              ["all", "All Open", counts.all],
              ["hidden", "Hidden / Passed", counts.hidden],
            ] as const
          ).map(([key, label, count]) => {
            const active = subView === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setSubView(key)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium whitespace-nowrap transition ${
                  active
                    ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 shadow-sm"
                    : "bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 border border-zinc-200 dark:border-zinc-800 hover:text-zinc-900 dark:hover:text-zinc-200"
                }`}
              >
                <span>{label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-mono ${
                    active
                      ? "bg-white/20 text-white dark:bg-zinc-900/15 dark:text-zinc-900"
                      : "bg-zinc-100 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400"
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1 lg:w-72">
            <Search className="h-4 w-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search title, company, SQL, Req ID..."
              className="w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 pl-9 pr-3 py-2 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
            />
          </div>
          <button
            type="button"
            onClick={() => setShowMobileFilters((v) => !v)}
            className="lg:hidden inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-300"
          >
            <Filter className="h-3.5 w-3.5" />
            <span>Filters</span>
          </button>
        </div>
      </div>

      {/* Filter bar */}
      <div
        className={`${
          showMobileFilters ? "block" : "hidden lg:block"
        } rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-700 dark:text-zinc-200"
          >
            <option value="">All Roles</option>
            <option value="analyst">Data Analyst</option>
            <option value="science">Data Science</option>
            <option value="bi">Business &amp; BI</option>
            <option value="engineering">Data Engineering</option>
            <option value="other">Other</option>
          </select>

          <select
            value={ageFilter}
            onChange={(e) => setAgeFilter(e.target.value)}
            className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-700 dark:text-zinc-200"
          >
            <option value="">Any Age</option>
            <option value="1">Past 24 hours</option>
            <option value="3">Past 3 days</option>
            <option value="7">Past 7 days</option>
          </select>

          <select
            value={modeFilter}
            onChange={(e) => setModeFilter(e.target.value)}
            className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-700 dark:text-zinc-200"
          >
            <option value="">Any Work Mode</option>
            <option value="remote">Remote</option>
            <option value="hybrid">Hybrid</option>
            <option value="onsite">Onsite</option>
          </select>

          <select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-700 dark:text-zinc-200"
          >
            <option value="">Any Source</option>
            <option value="ats">Direct ATS Board</option>
            <option value="simplify">Simplify</option>
            <option value="jobright">Jobright</option>
          </select>

          <select
            value={regionFilter}
            onChange={(e) => setRegionFilter(e.target.value)}
            className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-700 dark:text-zinc-200 max-w-[170px]"
          >
            <option value="">Anywhere (US)</option>
            {availableRegions.map((r) => (
              <option key={r.name} value={r.name}>
                {r.name} ({r.count})
              </option>
            ))}
          </select>

          <div className="h-4 w-px bg-zinc-200 dark:bg-zinc-800 hidden sm:block mx-0.5" />

          <button
            type="button"
            onClick={() => setUndergradOnly((v) => !v)}
            className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
              undergradOnly
                ? "border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-700"
                : "border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-800"
            }`}
          >
            Undergrad OK
          </button>

          <button
            type="button"
            onClick={() => setNoAuthRestrict((v) => !v)}
            className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
              noAuthRestrict
                ? "border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-700"
                : "border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-800"
            }`}
          >
            No Clearance/Citizen Req
          </button>

          <button
            type="button"
            onClick={() => setHasPayOnly((v) => !v)}
            className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
              hasPayOnly
                ? "border-emerald-500 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-700"
                : "border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-800"
            }`}
          >
            Has Pay
          </button>

          <div className="ml-auto flex items-center gap-2">
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="text-xs text-indigo-600 dark:text-indigo-400 hover:underline"
              >
                Reset
              </button>
            )}
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as any)}
              className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-700 dark:text-zinc-200"
            >
              <option value="smart">Sort: Preferred &amp; Newest</option>
              <option value="found">Sort: Recently Found</option>
              <option value="newest">Sort: Newest Posted</option>
              <option value="pay">Sort: Highest Pay</option>
              <option value="company">Sort: Company A–Z</option>
            </select>
          </div>
        </div>
      </div>

      {/* Results count & keyboard legend */}
      <div className="flex items-center justify-between px-1 text-xs text-zinc-500 dark:text-zinc-400">
        <span>
          Showing <strong className="text-zinc-800 dark:text-zinc-200">{filteredJobs.length}</strong>{" "}
          {filteredJobs.length === 1 ? "listing" : "listings"}
        </span>
        <span className="hidden xl:inline-flex items-center gap-3 text-[11px]">
          <span>
            <kbd className="rounded bg-zinc-200/70 dark:bg-zinc-800 px-1.5 py-0.5 font-mono">j</kbd>/
            <kbd className="rounded bg-zinc-200/70 dark:bg-zinc-800 px-1.5 py-0.5 font-mono">k</kbd>{" "}
            navigate
          </span>
          <span>
            <kbd className="rounded bg-zinc-200/70 dark:bg-zinc-800 px-1.5 py-0.5 font-mono">a</kbd>{" "}
            mark applied
          </span>
          <span>
            <kbd className="rounded bg-zinc-200/70 dark:bg-zinc-800 px-1.5 py-0.5 font-mono">p</kbd>{" "}
            prefer co
          </span>
          <span>
            <kbd className="rounded bg-zinc-200/70 dark:bg-zinc-800 px-1.5 py-0.5 font-mono">h</kbd>{" "}
            hide co
          </span>
          <span>
            <kbd className="rounded bg-zinc-200/70 dark:bg-zinc-800 px-1.5 py-0.5 font-mono">x</kbd>{" "}
            pass
          </span>
        </span>
      </div>

      {/* Main split pane */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div
          ref={listRef}
          className={`${
            selectedJob ? "lg:col-span-7" : "lg:col-span-12"
          } space-y-2`}
        >
          {filteredJobs.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-800 bg-white/60 dark:bg-zinc-900/50 p-12 text-center">
              <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
                No listings match this view
              </p>
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                {hasActiveFilters
                  ? "Try clearing one or more filters above."
                  : subView === "preferred"
                    ? "Star companies with ★ on any listing or in the Companies tab to pin their openings here."
                    : "All caught up for now — new jobs check in every 15 minutes."}
              </p>
            </div>
          ) : (
            filteredJobs.map((job) => {
              const isSelected = job.id === selectedId;
              const isFresh =
                (job.posted_ts || job.first_seen_ts) >= nowSec - 86400;
              const payLabel = formatPay(job.details?.pay);
              const gradLabel = formatGradWindow(job.details?.grad);
              const skills = job.details?.skills || [];
              const locSummary =
                job.locations.slice(0, 2).join(" · ") +
                (job.locations.length > 2
                  ? ` +${job.locations.length - 2}`
                  : "");

              return (
                <div
                  key={job.id}
                  data-job-row
                  onClick={() => setSelectedId(job.id)}
                  className={`group relative scroll-mt-20 scroll-mb-4 rounded-2xl border p-4 cursor-pointer transition ${
                    isSelected
                      ? "border-indigo-500 dark:border-indigo-500 bg-indigo-50/30 dark:bg-indigo-950/20 shadow-sm"
                      : job._companyRule === "prefer"
                        ? "border-amber-300/80 dark:border-amber-700/60 bg-white dark:bg-zinc-900 hover:border-amber-400"
                        : "border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-zinc-300 dark:hover:border-zinc-700"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                          {job.company}
                        </span>
                        {job._companyRule === "prefer" && (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 dark:bg-amber-950/80 px-2 py-0.5 text-[10px] font-medium text-amber-800 dark:text-amber-300">
                            <Star className="h-2.5 w-2.5 fill-current" />
                            Preferred
                          </span>
                        )}
                        {job._companyRule === "hide" && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-zinc-200 dark:bg-zinc-800 px-2 py-0.5 text-[10px] text-zinc-600 dark:text-zinc-400">
                            Hidden Co.
                          </span>
                        )}
                        <span className="text-zinc-400">·</span>
                        <span className="text-zinc-500 dark:text-zinc-400">
                          {sourceLabel(job)}
                        </span>
                        {job.req_id && (
                          <span className="font-mono text-[11px] text-zinc-400 dark:text-zinc-500">
                            #{job.req_id}
                          </span>
                        )}
                      </div>

                      <h3 className="mt-1 text-sm sm:text-[15px] font-semibold text-zinc-900 dark:text-zinc-100 leading-snug break-words">
                        <button
                          type="button"
                          data-job-title={job.id}
                          aria-current={isSelected || undefined}
                          onClick={(e) => {
                            e.stopPropagation();
                            openDetails(job.id);
                          }}
                          className="max-w-full break-words text-left rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500"
                        >
                          {job.title}
                        </button>
                      </h3>

                      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-500 dark:text-zinc-400">
                        {locSummary && (
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="h-3 w-3 shrink-0" />
                            {locSummary}
                          </span>
                        )}
                        {job.terms.length > 0 && (
                          <span>{job.terms.join(", ")}</span>
                        )}
                      </div>

                      {/* Extracted details.py pills */}
                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                        {payLabel && (
                          <span className="rounded-md bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/80 dark:border-emerald-800/70 px-2 py-0.5 font-mono text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                            {payLabel}
                          </span>
                        )}
                        {job._mode && (
                          <span className="rounded-md bg-sky-50 dark:bg-sky-950/50 border border-sky-200/70 dark:border-sky-800/60 px-2 py-0.5 text-[11px] font-medium capitalize text-sky-700 dark:text-sky-300">
                            {job._mode}
                          </span>
                        )}
                        {gradLabel && (
                          <span className="rounded-md bg-zinc-100 dark:bg-zinc-800 px-2 py-0.5 font-mono text-[11px] text-zinc-600 dark:text-zinc-300">
                            {gradLabel}
                          </span>
                        )}
                        {job._gradOnly && (
                          <span className="rounded-md bg-amber-50 dark:bg-amber-950/50 border border-amber-200/80 dark:border-amber-800/70 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:text-amber-300">
                            Master&apos;s / PhD
                          </span>
                        )}
                        {job.details?.citizenship && (
                          <span className="rounded-md bg-rose-50 dark:bg-rose-950/50 border border-rose-200/80 dark:border-rose-900/60 px-2 py-0.5 text-[11px] font-medium text-rose-700 dark:text-rose-300">
                            US Citizen
                          </span>
                        )}
                        {job.details?.clearance && (
                          <span className="rounded-md bg-rose-50 dark:bg-rose-950/50 border border-rose-200/80 dark:border-rose-900/60 px-2 py-0.5 text-[11px] font-medium text-rose-700 dark:text-rose-300">
                            Clearance
                          </span>
                        )}
                        {job.details?.sponsorship === "no" &&
                          !job.details?.citizenship && (
                            <span className="rounded-md bg-zinc-100 dark:bg-zinc-800 px-2 py-0.5 text-[11px] text-zinc-600 dark:text-zinc-400">
                              No Sponsor
                            </span>
                          )}
                        {job.details?.gpa && (
                          <span className="rounded-md bg-zinc-100 dark:bg-zinc-800 px-2 py-0.5 font-mono text-[11px] text-zinc-600 dark:text-zinc-300">
                            GPA {job.details.gpa}+
                          </span>
                        )}
                        {skills.slice(0, 4).map((sk) => (
                          <span
                            key={sk}
                            className="rounded-md bg-zinc-100/90 dark:bg-zinc-800/90 px-1.5 py-0.5 font-mono text-[10px] text-zinc-600 dark:text-zinc-300"
                          >
                            {sk}
                          </span>
                        ))}
                        {skills.length > 4 && (
                          <span className="text-[10px] font-mono text-zinc-400">
                            +{skills.length - 4}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Right column: freshness + quick actions */}
                    <div
                      className="flex flex-col items-end gap-2 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <span
                        title={`Posted: ${formatTsDate(job.posted_ts)} · Found: ${formatTsDate(job.first_seen_ts)}`}
                        className={`inline-flex items-center gap-1.5 font-mono text-xs ${
                          isFresh
                            ? "font-semibold text-emerald-600 dark:text-emerald-400"
                            : "text-zinc-400 dark:text-zinc-500"
                        }`}
                      >
                        {isFresh && (
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                        )}
                        {shortAgo(job.posted_ts || job.first_seen_ts)}
                      </span>

                      <div className="flex items-center gap-1">
                        {job._app ? (
                          <button
                            type="button"
                            onClick={() => onOpenInTracker(job._app!.id)}
                            title="View in Tracker"
                          >
                            <StatusBadge status={job._app.status} />
                          </button>
                        ) : (
                          <>
                            <a
                              href={job.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Open job posting"
                              className="inline-flex items-center gap-1 rounded-lg bg-zinc-900 dark:bg-zinc-100 px-2.5 py-1.5 text-xs font-medium text-white dark:text-zinc-900 hover:opacity-90 transition"
                            >
                              <span>Apply</span>
                              <ExternalLink className="h-3 w-3" />
                            </a>
                            {configured && (
                              <button
                                type="button"
                                disabled={busyId === job.id}
                                onClick={() =>
                                  runAction(job.id, () =>
                                    onQuickApply(job, "Waiting response")
                                  )
                                }
                                title="Mark as Applied"
                                className="inline-flex items-center justify-center rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 p-1.5 text-zinc-600 dark:text-zinc-300 hover:border-emerald-500 hover:text-emerald-600 dark:hover:text-emerald-400 transition"
                              >
                                <Check className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </>
                        )}

                        {configured && (
                          <button
                            type="button"
                            disabled={busyId === job.id}
                            onClick={() =>
                              runAction(job.id, () =>
                                onSetCompanyRule(
                                  job.company,
                                  job.company_key,
                                  job._companyRule === "prefer"
                                    ? null
                                    : "prefer"
                                )
                              )
                            }
                            title={
                              job._companyRule === "prefer"
                                ? `Unstar ${job.company}`
                                : `Prefer ${job.company}`
                            }
                            className={`inline-flex items-center justify-center rounded-lg border p-1.5 transition ${
                              job._companyRule === "prefer"
                                ? "border-amber-300 bg-amber-50 text-amber-600 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-400"
                                : "border-zinc-200 dark:border-zinc-700 text-zinc-400 hover:text-amber-500"
                            }`}
                          >
                            <Star
                              className={`h-3.5 w-3.5 ${
                                job._companyRule === "prefer"
                                  ? "fill-current"
                                  : ""
                              }`}
                            />
                          </button>
                        )}

                        {configured && !job._app && (
                          <button
                            type="button"
                            disabled={busyId === job.id}
                            onClick={() =>
                              runAction(job.id, () =>
                                onDismissJob(job, job._dismissed)
                              )
                            }
                            title={
                              job._dismissed
                                ? "Restore listing"
                                : "Pass on this listing"
                            }
                            className="inline-flex items-center justify-center rounded-lg border border-zinc-200 dark:border-zinc-700 p-1.5 text-zinc-400 hover:text-rose-500 hover:border-rose-300 transition"
                          >
                            {job._dismissed ? (
                              <Undo2 className="h-3.5 w-3.5" />
                            ) : (
                              <X className="h-3.5 w-3.5" />
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Detail Split Pane (Desktop sticky panel, Mobile modal sheet) */}
        {selectedJob && (
          <div className="fixed inset-0 z-40 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4 lg:sticky lg:inset-auto lg:top-20 lg:z-auto lg:bg-transparent lg:p-0 lg:block lg:col-span-5">
            <div className="w-full max-h-[88vh] lg:max-h-[calc(100vh-8rem)] overflow-y-auto rounded-t-2xl sm:rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 shadow-xl lg:shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                    <span>{sourceLabel(selectedJob)}</span>
                    {selectedJob.req_id && (
                      <>
                        <span>·</span>
                        <span className="font-mono">#{selectedJob.req_id}</span>
                      </>
                    )}
                  </div>
                  <h2
                    ref={detailHeadingRef}
                    tabIndex={-1}
                    className="mt-1 text-lg font-bold text-zinc-900 dark:text-zinc-100 break-words focus:outline-none"
                  >
                    {selectedJob.title}
                  </h2>
                  <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
                    {selectedJob.company}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={closeDetails}
                  aria-label="Close details"
                  className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-700"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Primary CTA row */}
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <a
                  href={selectedJob.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-900 dark:bg-zinc-100 px-4 py-2 text-xs font-semibold text-white dark:text-zinc-900 hover:opacity-90 transition"
                >
                  <span>Open Posting</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>

                {configured && !selectedJob._app && (
                  <>
                    <button
                      type="button"
                      disabled={busyId === selectedJob.id}
                      onClick={() =>
                        runAction(selectedJob.id, () =>
                          onQuickApply(selectedJob, "Waiting response")
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 transition"
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span>Mark Applied</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyId === selectedJob.id}
                      onClick={() =>
                        runAction(selectedJob.id, () =>
                          onQuickApply(selectedJob, "Saved")
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 px-3 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition"
                    >
                      <Bookmark className="h-3.5 w-3.5" />
                      <span>Save</span>
                    </button>
                  </>
                )}

                {selectedJob._app && (
                  <button
                    type="button"
                    onClick={() => onOpenInTracker(selectedJob._app!.id)}
                    className="inline-flex items-center gap-2 rounded-xl border border-zinc-200 dark:border-zinc-700 px-3 py-1.5 text-xs font-medium hover:bg-zinc-50 dark:hover:bg-zinc-800"
                  >
                    <span>Tracked:</span>
                    <StatusBadge status={selectedJob._app.status} />
                  </button>
                )}
              </div>

              {/* Company Rule Controls */}
              {configured && (
                <div className="mt-3 flex flex-wrap items-center gap-2 pt-3 border-t border-zinc-100 dark:border-zinc-800">
                  <button
                    type="button"
                    onClick={() =>
                      onSetCompanyRule(
                        selectedJob.company,
                        selectedJob.company_key,
                        selectedJob._companyRule === "prefer" ? null : "prefer"
                      )
                    }
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                      selectedJob._companyRule === "prefer"
                        ? "border-amber-400 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-300"
                        : "border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                    }`}
                  >
                    <Star
                      className={`h-3.5 w-3.5 ${
                        selectedJob._companyRule === "prefer"
                          ? "fill-current"
                          : ""
                      }`}
                    />
                    <span>
                      {selectedJob._companyRule === "prefer"
                        ? "Preferred Company"
                        : `Prefer ${selectedJob.company}`}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      onSetCompanyRule(
                        selectedJob.company,
                        selectedJob.company_key,
                        selectedJob._companyRule === "hide" ? null : "hide"
                      )
                    }
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                      selectedJob._companyRule === "hide"
                        ? "border-rose-400 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300"
                        : "border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                    }`}
                  >
                    <EyeOff className="h-3.5 w-3.5" />
                    <span>
                      {selectedJob._companyRule === "hide"
                        ? "Company Hidden"
                        : `Hide ${selectedJob.company}`}
                    </span>
                  </button>

                  {!selectedJob._app && (
                    <button
                      type="button"
                      onClick={() =>
                        onDismissJob(selectedJob, selectedJob._dismissed)
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 dark:border-zinc-800 px-2.5 py-1.5 text-xs text-zinc-500 hover:text-rose-600"
                    >
                      {selectedJob._dismissed ? (
                        <>
                          <Undo2 className="h-3.5 w-3.5" />
                          <span>Restore</span>
                        </>
                      ) : (
                        <>
                          <X className="h-3.5 w-3.5" />
                          <span>Pass Role</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              )}

              {/* Extracted Details Section */}
              <div className="mt-4 space-y-3 pt-3 border-t border-zinc-100 dark:border-zinc-800 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <span className="text-zinc-400 block">Location</span>
                    <span className="text-zinc-800 dark:text-zinc-200 font-medium">
                      {selectedJob.locations.join("; ") || "United States"}
                    </span>
                  </div>
                  <div>
                    <span className="text-zinc-400 block">Term</span>
                    <span className="text-zinc-800 dark:text-zinc-200 font-medium">
                      {selectedJob.terms.join(", ") || "Not tagged"}
                    </span>
                  </div>
                  <div>
                    <span className="text-zinc-400 block">Posted</span>
                    <span className="text-zinc-800 dark:text-zinc-200">
                      {selectedJob.posted_ts
                        ? `${formatTsDate(selectedJob.posted_ts)} (${timeAgo(selectedJob.posted_ts)})`
                        : "Not listed"}
                    </span>
                  </div>
                  <div>
                    <span className="text-zinc-400 block">Found by Watcher</span>
                    <span className="text-zinc-800 dark:text-zinc-200">
                      {formatTsDate(selectedJob.first_seen_ts)} (
                      {timeAgo(selectedJob.first_seen_ts)})
                    </span>
                  </div>
                </div>

                {selectedJob.details && (
                  <div className="rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200/70 dark:border-zinc-800 p-3.5 space-y-2.5">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                      <Sparkles className="h-3.5 w-3.5 text-indigo-500" />
                      <span>Posting Signals</span>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      {formatPay(selectedJob.details.pay) && (
                        <div>
                          <span className="text-zinc-400 block">Pay Range</span>
                          <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                            {formatPay(selectedJob.details.pay)}
                          </span>
                        </div>
                      )}
                      {selectedJob._mode && (
                        <div>
                          <span className="text-zinc-400 block">
                            Arrangement
                          </span>
                          <span className="capitalize font-medium text-zinc-800 dark:text-zinc-200">
                            {selectedJob._mode}
                          </span>
                        </div>
                      )}
                      {(selectedJob.details.degrees?.length ||
                        selectedJob.degrees.length) > 0 && (
                        <div>
                          <span className="text-zinc-400 block">Degrees</span>
                          <span className="font-medium text-zinc-800 dark:text-zinc-200">
                            {(
                              selectedJob.details.degrees || selectedJob.degrees
                            ).join(", ")}
                          </span>
                        </div>
                      )}
                      {formatGradWindow(selectedJob.details.grad) && (
                        <div>
                          <span className="text-zinc-400 block">
                            Graduation
                          </span>
                          <span className="font-mono text-zinc-800 dark:text-zinc-200">
                            {formatGradWindow(selectedJob.details.grad)}
                          </span>
                        </div>
                      )}
                      {selectedJob.details.gpa && (
                        <div>
                          <span className="text-zinc-400 block">Min GPA</span>
                          <span className="font-mono text-zinc-800 dark:text-zinc-200">
                            {selectedJob.details.gpa}
                          </span>
                        </div>
                      )}
                      {selectedJob.details.years && (
                        <div>
                          <span className="text-zinc-400 block">
                            Experience Mentioned
                          </span>
                          <span className="font-mono text-zinc-800 dark:text-zinc-200">
                            {selectedJob.details.years}+ yrs
                          </span>
                        </div>
                      )}
                    </div>

                    {(selectedJob.details.citizenship ||
                      selectedJob.details.clearance ||
                      selectedJob.details.sponsorship) && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        {selectedJob.details.citizenship && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-rose-100 dark:bg-rose-950/70 px-2 py-0.5 text-[11px] font-medium text-rose-700 dark:text-rose-300">
                            <ShieldAlert className="h-3 w-3" />
                            US Citizenship Required
                          </span>
                        )}
                        {selectedJob.details.clearance && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-rose-100 dark:bg-rose-950/70 px-2 py-0.5 text-[11px] font-medium text-rose-700 dark:text-rose-300">
                            <ShieldAlert className="h-3 w-3" />
                            Security Clearance
                          </span>
                        )}
                        {selectedJob.details.sponsorship === "no" && (
                          <span className="rounded-md bg-amber-100 dark:bg-amber-950/70 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:text-amber-300">
                            No Visa Sponsorship
                          </span>
                        )}
                        {selectedJob.details.sponsorship === "yes" && (
                          <span className="rounded-md bg-emerald-100 dark:bg-emerald-950/70 px-2 py-0.5 text-[11px] font-medium text-emerald-800 dark:text-emerald-300">
                            Sponsorship Available
                          </span>
                        )}
                      </div>
                    )}

                    {selectedJob.details.skills &&
                      selectedJob.details.skills.length > 0 && (
                        <div>
                          <span className="text-zinc-400 block mb-1">
                            Tools &amp; Skills Named
                          </span>
                          <div className="flex flex-wrap gap-1">
                            {selectedJob.details.skills.map((sk) => (
                              <span
                                key={sk}
                                className="rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2 py-0.5 font-mono text-[11px] text-zinc-700 dark:text-zinc-200"
                              >
                                {sk}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                  </div>
                )}

                {sameCompanyJobs.length > 0 && (
                  <div className="pt-2">
                    <span className="text-zinc-400 block mb-1.5">
                      Also open at {selectedJob.company} ({sameCompanyJobs.length})
                    </span>
                    <div className="space-y-1 max-h-40 overflow-y-auto">
                      {sameCompanyJobs.map((other) => (
                        <button
                          key={other.id}
                          type="button"
                          onClick={() => setSelectedId(other.id)}
                          className="w-full text-left rounded-lg px-2.5 py-1.5 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center justify-between gap-2"
                        >
                          <span className="truncate font-medium text-zinc-700 dark:text-zinc-300">
                            {other.title}
                          </span>
                          <span className="text-[11px] text-zinc-400 shrink-0">
                            {other.locations[0] || ""}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
