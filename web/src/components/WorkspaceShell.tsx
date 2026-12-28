"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import type {
  Application,
  ApplicationStatus,
  CompanyRule,
  CompanyRuleKind,
  DismissedJob,
  Job,
  WatcherPollMeta,
} from "@/lib/types";
import { companyKey, timeAgo, todayISO } from "@/lib/utils";
import { FeedView } from "./FeedView";
import { TrackerView } from "./TrackerView";
import { CompaniesView } from "./CompaniesView";
import { SyncAgentView } from "./SyncAgentView";
import {
  Briefcase,
  Building2,
  ClipboardList,
  LogOut,
  Moon,
  RefreshCw,
  Sun,
  Workflow,
  AlertTriangle,
} from "lucide-react";

type TabId = "feed" | "tracker" | "companies" | "sync";

interface Toast {
  msg: string;
  isError?: boolean;
  action?: { label: string; run: () => void };
}

const NETWORK_ERROR = "Can't reach the server. Check your connection.";

/** Fetch JSON without ever throwing, so no failed action goes unreported. */
async function requestJson(
  url: string,
  init?: RequestInit
): Promise<{ ok: boolean; status: number; data: any; error: string }> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    return { ok: false, status: 0, data: {}, error: NETWORK_ERROR };
  }
  const data = await res.json().catch(() => null);
  if (res.ok && data) return { ok: true, status: res.status, data, error: "" };
  return {
    ok: false,
    status: res.status,
    data: data || {},
    error:
      res.status === 401
        ? "You've been signed out. Reload to sign in again."
        : data?.error || `The server returned an error (${res.status}).`,
  };
}

function jsonInit(method: string, body: unknown): RequestInit {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}

export function WorkspaceShell() {
  const [tab, setTab] = useState<TabId>("feed");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [configured, setConfigured] = useState(true);
  const [userEmail, setUserEmail] = useState<string | null>(null);

  const [jobs, setJobs] = useState<Job[]>([]);
  const [applications, setApplications] = useState<Application[]>([]);
  const [companyRules, setCompanyRules] = useState<CompanyRule[]>([]);
  const [dismissedJobs, setDismissedJobs] = useState<DismissedJob[]>([]);
  const [pollMeta, setPollMeta] = useState<WatcherPollMeta | null>(null);
  const [companiesPolled, setCompaniesPolled] = useState<string[]>([]);

  const [focusAppId, setFocusAppId] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [dark, setDark] = useState(false);

  useEffect(() => {
    setDark(document.documentElement.classList.contains("dark"));
    const params = new URLSearchParams(window.location.search);
    const t = params.get("tab") as TabId | null;
    if (t && ["feed", "tracker", "companies", "sync"].includes(t)) {
      setTab(t);
    }
  }, []);

  function switchTab(next: TabId) {
    setTab(next);
    const url = new URL(window.location.href);
    if (next === "feed") url.searchParams.delete("tab");
    else url.searchParams.set("tab", next);
    window.history.replaceState(null, "", url.toString());
  }

  function showToast(msg: string, opts: Omit<Toast, "msg"> = {}) {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ msg, ...opts });
    toastTimer.current = setTimeout(
      () => setToast(null),
      opts.isError ? 12000 : opts.action ? 6000 : 3000
    );
  }

  function showFailure(what: string, reason: string, retry?: () => void) {
    showToast(`${what} ${reason}`, {
      isError: true,
      action: retry ? { label: "Retry", run: retry } : undefined,
    });
  }

  function toggleTheme() {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    try {
      localStorage.setItem("do_theme", next ? "dark" : "light");
    } catch {}
  }

  const loadWorkspace = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);

    const { ok, status, data, error } = await requestJson("/api/workspace", {
      cache: "no-store",
    });
    if (status === 401) {
      window.location.href = "/login";
      return;
    }
    if (ok) {
      setConfigured(Boolean(data.configured));
      setUserEmail(data.userEmail || null);
      setJobs(data.jobs || []);
      setApplications(data.applications || []);
      setCompanyRules(data.companyRules || []);
      setDismissedJobs(data.dismissedJobs || []);
      setPollMeta(data.pollMeta || null);
      setCompaniesPolled(data.companiesPolled || []);
      setHasLoaded(true);
      setLoadError(null);
    } else {
      setLoadError(error);
    }
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    loadWorkspace(false);
  }, [loadWorkspace]);

  // --- Mutations ---

  function upsertApplication(saved: Application) {
    setApplications((prev) =>
      prev.some((a) => a.id === saved.id)
        ? prev.map((a) => (a.id === saved.id ? saved : a))
        : [saved, ...prev]
    );
  }

  async function handleQuickApply(
    job: Job,
    status: "Waiting response" | "Saved" = "Waiting response"
  ) {
    const { ok, data, error } = await requestJson(
      "/api/applications",
      jsonInit("POST", {
        job_id: job.id,
        company: job.company,
        role: job.title,
        req_id: job.req_id || "",
        status,
        applied_date: todayISO(),
        last_update: todayISO(),
        job_url: job.url,
        locations: job.locations,
        source: job.source,
      })
    );
    if (!ok) {
      showFailure(
        status === "Saved"
          ? `Couldn't save ${job.title}.`
          : `Couldn't mark ${job.title} applied.`,
        error,
        () => handleQuickApply(job, status)
      );
      return;
    }
    upsertApplication(data.application as Application);
    showToast(
      status === "Saved"
        ? `Saved ${job.title} at ${job.company}`
        : `Tracked ${job.title} at ${job.company}`
    );
  }

  /** Resolves false on failure so the form can stay open with its contents. */
  async function handleAddManualApplication(payload: {
    company: string;
    role: string;
    req_id: string;
    status: ApplicationStatus;
    applied_date: string;
    job_url: string;
    locations: string[];
    source: string;
    notes: string;
  }): Promise<boolean> {
    const { ok, data, error } = await requestJson(
      "/api/applications",
      jsonInit("POST", payload)
    );
    if (!ok) {
      showFailure("Couldn't add the application.", error);
      return false;
    }
    const saved = data.application as Application;
    upsertApplication(saved);
    showToast(`Added ${saved.role} at ${saved.company}`);
    return true;
  }

  async function handleUpdateApplication(
    id: string,
    patch: Partial<Application>
  ): Promise<boolean> {
    const before = applications.find((a) => a.id === id);
    // Optimistic update
    setApplications((prev) =>
      prev.map((a) =>
        a.id === id
          ? {
              ...a,
              ...patch,
              company_key: patch.company
                ? companyKey(patch.company)
                : a.company_key,
              last_update:
                patch.last_update ||
                (patch.status && patch.status !== a.status
                  ? todayISO()
                  : a.last_update),
            }
          : a
      )
    );

    const { ok, data, error } = await requestJson(
      `/api/applications/${id}`,
      jsonInit("PATCH", patch)
    );
    if (!ok) {
      if (before) {
        setApplications((prev) => prev.map((a) => (a.id === id ? before : a)));
      }
      showFailure(
        `Couldn't update ${before?.company || "the application"}.`,
        error
      );
      return false;
    }
    setApplications((prev) =>
      prev.map((a) => (a.id === id ? (data.application as Application) : a))
    );
    showToast("Updated application");
    return true;
  }

  async function handleDeleteApplication(id: string): Promise<boolean> {
    const { ok, error } = await requestJson(`/api/applications/${id}`, {
      method: "DELETE",
    });
    if (!ok) {
      showFailure("Couldn't delete the application.", error);
      return false;
    }
    setApplications((prev) => prev.filter((a) => a.id !== id));
    showToast("Removed application");
    return true;
  }

  function setDismissedLocally(job: Job, dismissed: boolean) {
    setDismissedJobs((prev) => {
      const rest = prev.filter((d) => d.job_id !== job.id);
      if (!dismissed) return rest;
      return [
        {
          job_id: job.id,
          company: job.company,
          title: job.title,
          dismissed_at: new Date().toISOString(),
        },
        ...rest,
      ];
    });
  }

  async function handleDismissJob(job: Job, undo = false) {
    setDismissedLocally(job, !undo);
    const { ok, error } = undo
      ? await requestJson(
          `/api/jobs/dismiss?job_id=${encodeURIComponent(job.id)}`,
          { method: "DELETE" }
        )
      : await requestJson(
          "/api/jobs/dismiss",
          jsonInit("POST", {
            job_id: job.id,
            company: job.company,
            title: job.title,
          })
        );
    if (!ok) {
      setDismissedLocally(job, undo);
      showFailure(
        undo ? `Couldn't restore ${job.title}.` : `Couldn't pass on ${job.title}.`,
        error,
        () => handleDismissJob(job, undo)
      );
      return;
    }
    if (undo) showToast(`Restored ${job.title}`);
    else
      showToast(`Passed on ${job.title}`, {
        action: { label: "Undo", run: () => handleDismissJob(job, true) },
      });
  }

  function setRuleLocally(
    companyName: string,
    key: string,
    rule: CompanyRuleKind | null
  ) {
    setCompanyRules((prev) => {
      const rest = prev.filter((r) => r.company_key !== key);
      return rule
        ? [{ company_key: key, company_name: companyName, rule, notes: "" }, ...rest]
        : rest;
    });
  }

  async function handleSetCompanyRule(
    companyName: string,
    key: string,
    rule: CompanyRuleKind | null
  ) {
    const before =
      companyRules.find((r) => r.company_key === key)?.rule || null;
    setRuleLocally(companyName, key, rule);
    const { ok, error } = rule
      ? await requestJson(
          "/api/companies/rules",
          jsonInit("POST", {
            company_key: key,
            company_name: companyName,
            rule,
          })
        )
      : await requestJson(
          `/api/companies/rules?company_key=${encodeURIComponent(key)}`,
          { method: "DELETE" }
        );
    if (!ok) {
      setRuleLocally(companyName, key, before);
      showFailure(
        `Couldn't change the rule for ${companyName}.`,
        error,
        () => handleSetCompanyRule(companyName, key, rule)
      );
      return;
    }
    showToast(
      rule === "prefer"
        ? `★ Preferred ${companyName}`
        : rule === "hide"
          ? `⊘ Hid ${companyName}`
          : `Removed rule for ${companyName}`
    );
  }

  function handleOpenInTracker(appId: string) {
    setFocusAppId(appId);
    switchTab("tracker");
  }

  const activeTrackerCount = applications.filter(
    (a) => !["Rejected", "No response", "Withdrawn"].includes(a.status)
  ).length;

  return (
    <div className="min-h-screen flex flex-col pb-20 sm:pb-8">
      {/* Top Navigation */}
      <header className="sticky top-0 z-30 border-b border-zinc-200/80 dark:border-zinc-800/80 bg-white/85 dark:bg-zinc-950/85 backdrop-blur-md">
        <div className="mx-auto max-w-7xl px-4 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-6">
            <button
              type="button"
              onClick={() => switchTab("feed")}
              className="flex items-center gap-2.5 text-left"
            >
              <div className="h-7 w-7 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 flex items-center justify-center font-mono text-xs font-bold">
                DO
              </div>
              <div>
                <span className="text-sm font-bold tracking-tight text-zinc-900 dark:text-zinc-100 block leading-none">
                  Data Openings
                </span>
                {pollMeta?.generated_at ? (
                  <span className="text-[10px] text-zinc-500 dark:text-zinc-400">
                    Checked {timeAgo(pollMeta.generated_at)} ·{" "}
                    {companiesPolled.length || pollMeta.scanned?.boards || 0}{" "}
                    boards
                  </span>
                ) : null}
              </div>
            </button>

            <nav className="hidden sm:flex items-center gap-1">
              {(
                [
                  ["feed", "Feed", Briefcase, jobs.length],
                  ["tracker", "Tracker", ClipboardList, activeTrackerCount],
                  ["companies", "Companies", Building2, companyRules.length],
                  ["sync", "Agent & Import", Workflow, null],
                ] as const
              ).map(([id, label, Icon, badge]) => {
                const active = tab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => switchTab(id)}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition ${
                      active
                        ? "bg-zinc-100 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100"
                        : "text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{label}</span>
                    {badge !== null && badge > 0 && (
                      <span className="rounded-full bg-zinc-200/80 dark:bg-zinc-700/70 px-1.5 py-0.2 font-mono text-[10px]">
                        {badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => loadWorkspace(true)}
              disabled={refreshing}
              title="Refresh data"
              className="rounded-xl p-2 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-zinc-100 transition"
            >
              <RefreshCw
                className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`}
              />
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              title="Toggle theme"
              className="rounded-xl p-2 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-zinc-100 transition"
            >
              {dark ? (
                <Sun className="h-4 w-4" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </button>

            {configured && userEmail && (
              <form action="/auth/signout" method="post">
                <button
                  type="submit"
                  title={`Signed in as ${userEmail} — Sign out`}
                  className="rounded-xl p-2 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-rose-600 transition"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </form>
            )}
          </div>
        </div>
      </header>

      {/* Unconfigured Local Preview Banner */}
      {!loading && !configured && (
        <div className="mx-auto max-w-7xl w-full px-4 pt-4">
          <div className="rounded-2xl border border-amber-300/80 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-4 flex items-start gap-3 text-xs text-amber-900 dark:text-amber-200">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">
                Local Preview Mode (Supabase not connected yet)
              </p>
              <p className="mt-0.5 opacity-90">
                Showing local <code className="font-mono">docs/jobs.json</code>{" "}
                in read-only mode. Copy{" "}
                <code className="font-mono">web/.env.example</code> to{" "}
                <code className="font-mono">web/.env.local</code> with your
                Supabase URL &amp; keys to enable cross-device sync, company
                rules, Google Sheet import, and the Claude Mailbox Agent API.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="mx-auto max-w-7xl w-full flex-1 px-4 pt-5">
        {!loading && loadError && hasLoaded && (
          <div
            role="alert"
            className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-4 py-2.5 text-xs text-rose-700 dark:text-rose-300"
          >
            <span>
              Couldn&apos;t refresh. {loadError} You&apos;re seeing the last
              loaded data.
            </span>
            <button
              type="button"
              onClick={() => loadWorkspace(true)}
              disabled={refreshing}
              className="font-semibold underline underline-offset-2 disabled:opacity-50"
            >
              {refreshing ? "Retrying..." : "Retry"}
            </button>
          </div>
        )}
        {!loading && !hasLoaded ? (
          <div
            role="alert"
            className="rounded-2xl border border-rose-200 dark:border-rose-900/60 bg-white dark:bg-zinc-900 p-12 text-center"
          >
            <p className="text-sm font-medium text-zinc-800 dark:text-zinc-200">
              Your workspace didn&apos;t load
            </p>
            <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
              {loadError}
            </p>
            <button
              type="button"
              onClick={() => loadWorkspace(false)}
              className="mt-4 rounded-xl bg-zinc-900 dark:bg-zinc-100 px-4 py-2 text-xs font-semibold text-white dark:text-zinc-900 hover:opacity-90 transition"
            >
              Retry
            </button>
          </div>
        ) : loading ? (
          <div className="space-y-3">
            {[1, 2, 3, 4, 5].map((i) => (
              <div
                key={i}
                className="h-24 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 animate-pulse"
              />
            ))}
          </div>
        ) : (
          <>
            {tab === "feed" && (
              <FeedView
                jobs={jobs}
                applications={applications}
                companyRules={companyRules}
                dismissedJobs={dismissedJobs}
                configured={configured}
                onQuickApply={handleQuickApply}
                onDismissJob={handleDismissJob}
                onSetCompanyRule={handleSetCompanyRule}
                onOpenInTracker={handleOpenInTracker}
              />
            )}
            {tab === "tracker" && (
              <TrackerView
                applications={applications}
                configured={configured}
                initialFocusId={focusAppId}
                onClearFocus={() => setFocusAppId(null)}
                onAddApplication={handleAddManualApplication}
                onUpdateApplication={handleUpdateApplication}
                onDeleteApplication={handleDeleteApplication}
              />
            )}
            {tab === "companies" && (
              <CompaniesView
                companyRules={companyRules}
                jobs={jobs}
                companiesPolled={companiesPolled}
                configured={configured}
                onSetCompanyRule={handleSetCompanyRule}
              />
            )}
            {tab === "sync" && (
              <SyncAgentView
                applications={applications}
                configured={configured}
                onImportCompleted={() => loadWorkspace(true)}
              />
            )}
          </>
        )}
      </main>

      {/* Mobile Bottom Tab Bar */}
      <nav className="sm:hidden fixed bottom-0 inset-x-0 z-30 border-t border-zinc-200 dark:border-zinc-800 bg-white/95 dark:bg-zinc-950/95 backdrop-blur-md grid grid-cols-4 py-1.5 px-2">
        {(
          [
            ["feed", "Feed", Briefcase],
            ["tracker", "Tracker", ClipboardList],
            ["companies", "Companies", Building2],
            ["sync", "Sync", Workflow],
          ] as const
        ).map(([id, label, Icon]) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => switchTab(id)}
              className={`flex flex-col items-center gap-0.5 py-1 text-[11px] font-medium ${
                active
                  ? "text-indigo-600 dark:text-indigo-400"
                  : "text-zinc-500 dark:text-zinc-400"
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>

      {/* Toast Notification */}
      {toast && (
        <div
          role={toast.isError ? "alert" : "status"}
          className="fixed bottom-16 sm:bottom-6 left-4 sm:left-auto right-4 z-[60] flex items-center justify-between gap-4 sm:max-w-md rounded-xl bg-zinc-900 dark:bg-zinc-100 px-4 py-2.5 text-xs font-medium text-white dark:text-zinc-900 shadow-lg"
        >
          <span className="min-w-0 break-words">{toast.msg}</span>
          {toast.action && (
            <button
              type="button"
              onClick={() => {
                const { run } = toast.action!;
                setToast(null);
                run();
              }}
              className="shrink-0 font-semibold underline underline-offset-2"
            >
              {toast.action.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
