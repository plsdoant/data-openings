"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  APPLICATION_STATUSES,
  type Application,
  type ApplicationEvent,
  type ApplicationStatus,
} from "@/lib/types";
import { parsePostingLink, todayISO } from "@/lib/utils";
import { StatusBadge, StatusSelect } from "./StatusBadge";
import {
  Bot,
  Clock,
  ExternalLink,
  Kanban,
  List,
  Mail,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";

type FilterGroup =
  | "active"
  | "all"
  | ApplicationStatus;

const KANBAN_COLUMNS: ApplicationStatus[] = [
  "Saved",
  "Waiting response",
  "Assessment",
  "Interviewing",
  "Offer",
  "Rejected",
];

interface TrackerViewProps {
  applications: Application[];
  configured: boolean;
  initialFocusId?: string | null;
  onClearFocus?: () => void;
  onAddApplication: (payload: {
    company: string;
    role: string;
    req_id: string;
    status: ApplicationStatus;
    applied_date: string;
    job_url: string;
    locations: string[];
    source: string;
    notes: string;
  }) => Promise<boolean>;
  onUpdateApplication: (
    id: string,
    patch: Partial<Application>
  ) => Promise<boolean>;
  onDeleteApplication: (id: string) => Promise<boolean>;
}

export function TrackerView({
  applications,
  configured,
  initialFocusId,
  onClearFocus,
  onAddApplication,
  onUpdateApplication,
  onDeleteApplication,
}: TrackerViewProps) {
  const [layout, setLayout] = useState<"table" | "board">("table");
  const [filter, setFilter] = useState<FilterGroup>("active");
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<"updated" | "applied" | "company">(
    "updated"
  );
  const [selectedId, setSelectedId] = useState<string | null>(
    initialFocusId || null
  );
  const [showAddModal, setShowAddModal] = useState(false);

  // Add Modal form state
  const [addUrl, setAddUrl] = useState("");
  const [addCompany, setAddCompany] = useState("");
  const [addRole, setAddRole] = useState("");
  const [addReqId, setAddReqId] = useState("");
  const [addLocation, setAddLocation] = useState("");
  const [addSource, setAddSource] = useState("linkedin");
  const [addStatus, setAddStatus] =
    useState<ApplicationStatus>("Waiting response");
  const [addDate, setAddDate] = useState(todayISO());
  const [addNotes, setAddNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Detail drawer state
  const selectedApp = useMemo(
    () => applications.find((a) => a.id === selectedId) || null,
    [applications, selectedId]
  );
  const [editCompany, setEditCompany] = useState("");
  const [editRole, setEditRole] = useState("");
  const [editReqId, setEditReqId] = useState("");
  const [editStatus, setEditStatus] =
    useState<ApplicationStatus>("Waiting response");
  const [editApplied, setEditApplied] = useState("");
  const [editUpdated, setEditUpdated] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editJobUrl, setEditJobUrl] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [events, setEvents] = useState<ApplicationEvent[]>([]);
  const [savingEdit, setSavingEdit] = useState(false);

  useEffect(() => {
    if (initialFocusId) {
      setSelectedId(initialFocusId);
      setFilter("all");
      onClearFocus?.();
    }
  }, [initialFocusId, onClearFocus]);

  useEffect(() => {
    if (!selectedApp) return;
    setEditCompany(selectedApp.company);
    setEditRole(selectedApp.role);
    setEditReqId(selectedApp.req_id || "");
    setEditStatus(selectedApp.status);
    setEditApplied(selectedApp.applied_date || todayISO());
    setEditUpdated(selectedApp.last_update || todayISO());
    setEditEmail(selectedApp.latest_email || "");
    setEditJobUrl(selectedApp.job_url || "");
    setEditNotes(selectedApp.notes || "");
    setEvents([]);

    if (configured) {
      fetch(`/api/applications/${selectedApp.id}`)
        .then((r) => r.json())
        .then((d) => {
          if (Array.isArray(d.events)) setEvents(d.events);
        })
        .catch(() => {});
    }
    // Keyed on the id: a failed save rolls the row back, and must not wipe the form
  }, [selectedApp?.id, configured]); // eslint-disable-line react-hooks/exhaustive-deps

  // Move focus into the drawer when it opens, and back to the row when it closes
  const drawerHeadingRef = useRef<HTMLHeadingElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const drawerOpen = Boolean(selectedApp);
  useEffect(() => {
    if (!drawerOpen) return;
    openerRef.current = document.activeElement as HTMLElement | null;
    drawerHeadingRef.current?.focus({ preventScroll: true });
    return () => openerRef.current?.focus({ preventScroll: true });
  }, [drawerOpen]);

  const stats = useMemo(() => {
    const byStatus: Record<string, number> = {};
    let past7d = 0;
    const sevenDaysAgo = new Date(Date.now() - 7 * 86400000)
      .toISOString()
      .slice(0, 10);

    for (const a of applications) {
      byStatus[a.status] = (byStatus[a.status] || 0) + 1;
      if (a.applied_date >= sevenDaysAgo) past7d++;
    }

    const activeCount =
      (byStatus["Waiting response"] || 0) +
      (byStatus["Assessment"] || 0) +
      (byStatus["Interviewing"] || 0) +
      (byStatus["Offer"] || 0) +
      (byStatus["Saved"] || 0);

    return {
      total: applications.length,
      active: activeCount,
      waiting: byStatus["Waiting response"] || 0,
      assessment: byStatus["Assessment"] || 0,
      interviewing: byStatus["Interviewing"] || 0,
      offer: byStatus["Offer"] || 0,
      noResponse: byStatus["No response"] || 0,
      rejected: byStatus["Rejected"] || 0,
      saved: byStatus["Saved"] || 0,
      past7d,
    };
  }, [applications]);

  const filteredApps = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = applications.filter((a) => {
      if (layout === "table") {
        if (filter === "active") {
          if (
            ["Rejected", "No response", "Withdrawn"].includes(a.status)
          ) {
            return false;
          }
        } else if (filter !== "all" && a.status !== filter) {
          return false;
        }
      }

      if (q) {
        const hay = `${a.company} ${a.role} ${a.req_id} ${a.notes} ${a.status}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (sortBy === "updated") {
        return (
          (b.last_update || "").localeCompare(a.last_update || "") ||
          (b.applied_date || "").localeCompare(a.applied_date || "")
        );
      }
      if (sortBy === "applied") {
        return (
          (b.applied_date || "").localeCompare(a.applied_date || "") ||
          (b.last_update || "").localeCompare(a.last_update || "")
        );
      }
      return a.company.localeCompare(b.company);
    });

    return list;
  }, [applications, layout, filter, search, sortBy]);

  function handleUrlInput(val: string) {
    setAddUrl(val);
    const parsed = parsePostingLink(val, addRole);
    if (parsed.source && parsed.source !== "manual") {
      setAddSource(parsed.source);
    }
    if (parsed.reqId && !addReqId) {
      setAddReqId(parsed.reqId);
    }
  }

  async function submitNewApplication(e: React.FormEvent) {
    e.preventDefault();
    if (!addCompany.trim()) return;
    setSubmitting(true);
    try {
      const parsed = parsePostingLink(addUrl, addRole);
      const added = await onAddApplication({
        company: addCompany.trim(),
        role: addRole.trim() || "Data Analyst Intern",
        req_id: addReqId.trim() || parsed.reqId,
        status: addStatus,
        applied_date: addDate || todayISO(),
        job_url: parsed.canonicalUrl,
        locations: addLocation.trim() ? [addLocation.trim()] : [],
        source: addSource,
        notes: addNotes.trim(),
      });
      if (!added) return;
      setShowAddModal(false);
      setAddUrl("");
      setAddCompany("");
      setAddRole("");
      setAddReqId("");
      setAddLocation("");
      setAddNotes("");
    } finally {
      setSubmitting(false);
    }
  }

  async function saveDrawerEdits(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedApp) return;
    setSavingEdit(true);
    try {
      const saved = await onUpdateApplication(selectedApp.id, {
        company: editCompany.trim(),
        role: editRole.trim(),
        req_id: editReqId.trim(),
        status: editStatus,
        applied_date: editApplied,
        // Only send a date the user changed; otherwise a new status sets today
        ...(editUpdated !== (selectedApp.last_update || todayISO())
          ? { last_update: editUpdated }
          : {}),
        latest_email: editEmail.trim(),
        job_url: editJobUrl.trim(),
        notes: editNotes,
      });
      if (saved) setSelectedId(null);
    } finally {
      setSavingEdit(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Metrics Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        {[
          { label: "Total Tracked", value: stats.total, tone: "text-zinc-900 dark:text-zinc-100" },
          { label: "Active Pipeline", value: stats.active, tone: "text-sky-600 dark:text-sky-400" },
          { label: "Assessments", value: stats.assessment, tone: "text-violet-600 dark:text-violet-400" },
          { label: "Interviewing", value: stats.interviewing, tone: "text-amber-600 dark:text-amber-400" },
          { label: "Offers", value: stats.offer, tone: "text-emerald-600 dark:text-emerald-400" },
          { label: "Past 7 Days", value: stats.past7d, tone: "text-indigo-600 dark:text-indigo-400" },
        ].map((card) => (
          <div
            key={card.label}
            className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-4 py-3"
          >
            <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 block">
              {card.label}
            </span>
            <span className={`mt-0.5 text-xl font-bold font-mono ${card.tone}`}>
              {card.value}
            </span>
          </div>
        ))}
      </div>

      {/* Controls Bar */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:pb-0">
          {layout === "table" &&
            (
              [
                ["active", "Active", stats.active],
                ["Interviewing", "Interviewing", stats.interviewing],
                ["Assessment", "Assessment", stats.assessment],
                ["Waiting response", "Waiting", stats.waiting],
                ["Offer", "Offer", stats.offer],
                ["Saved", "Saved", stats.saved],
                ["No response", "No response", stats.noResponse],
                ["Rejected", "Rejected", stats.rejected],
                ["all", "All", stats.total],
              ] as const
            ).map(([key, label, count]) => {
              const on = filter === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter(key)}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium whitespace-nowrap transition ${
                    on
                      ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                      : "bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200"
                  }`}
                >
                  <span>{label}</span>
                  <span className="font-mono text-[10px] opacity-75">
                    {count}
                  </span>
                </button>
              );
            })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 sm:w-64">
            <Search className="h-4 w-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search company, role, Req ID, notes..."
              className="w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 pl-9 pr-3 py-2 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
            />
          </div>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as any)}
            className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-2.5 py-2 text-xs text-zinc-700 dark:text-zinc-200"
          >
            <option value="updated">Last Updated</option>
            <option value="applied">Date Applied</option>
            <option value="company">Company A–Z</option>
          </select>

          <div className="inline-flex rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-0.5">
            <button
              type="button"
              onClick={() => setLayout("table")}
              title="List / Table view"
              className={`rounded-lg p-1.5 transition ${
                layout === "table"
                  ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                  : "text-zinc-500"
              }`}
            >
              <List className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setLayout("board")}
              title="Pipeline Board view"
              className={`rounded-lg p-1.5 transition ${
                layout === "board"
                  ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                  : "text-zinc-500"
              }`}
            >
              <Kanban className="h-3.5 w-3.5" />
            </button>
          </div>

          {configured && (
            <button
              type="button"
              onClick={() => setShowAddModal(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500 transition"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Role</span>
            </button>
          )}
        </div>
      </div>

      {/* Table / List View */}
      {layout === "table" ? (
        <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
          {filteredApps.length === 0 ? (
            <div className="p-12 text-center">
              <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
                No applications in this view
              </p>
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                Mark roles applied from the Feed, add one manually, or import
                your Google Sheet in the Agent &amp; Import tab.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/50 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                  <tr>
                    <th className="px-4 py-3">Company &amp; Role</th>
                    <th className="px-3 py-3 hidden md:table-cell">Req ID</th>
                    <th className="px-3 py-3 hidden sm:table-cell">Status</th>
                    <th className="px-3 py-3 hidden sm:table-cell">Applied</th>
                    <th className="px-3 py-3 hidden lg:table-cell">Updated</th>
                    <th className="px-3 py-3 hidden xl:table-cell">Notes</th>
                    <th className="px-4 py-3 text-right">Links</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                  {filteredApps.map((app) => (
                    <tr
                      key={app.id}
                      onClick={() => setSelectedId(app.id)}
                      className="hover:bg-zinc-50/90 dark:hover:bg-zinc-800/40 cursor-pointer transition"
                    >
                      <td className="px-4 py-3 w-full max-w-0 sm:w-auto sm:max-w-[280px]">
                        <button
                          type="button"
                          aria-label={`Open ${app.company}, ${app.role}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedId(app.id);
                          }}
                          className="block max-w-full truncate rounded text-left font-semibold text-zinc-900 dark:text-zinc-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500"
                        >
                          {app.company}
                        </button>
                        <div
                          className={`truncate mt-0.5 ${
                            app.role.includes("not named")
                              ? "italic text-zinc-400"
                              : "text-zinc-600 dark:text-zinc-300"
                          }`}
                        >
                          {app.role}
                        </div>
                        <div className="mt-2 sm:hidden">
                          <StatusSelect
                            label={`Status for ${app.company}`}
                            value={app.status}
                            disabled={!configured}
                            onChange={(next) =>
                              onUpdateApplication(app.id, { status: next })
                            }
                          />
                        </div>
                        {app.notes && (
                          <div className="xl:hidden mt-1 text-[11px] text-zinc-400 truncate">
                            {app.notes}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3 hidden md:table-cell font-mono text-[11px] text-zinc-500">
                        {app.req_id || "—"}
                      </td>
                      <td className="px-3 py-3 hidden sm:table-cell">
                        <StatusSelect
                          label={`Status for ${app.company}`}
                          value={app.status}
                          disabled={!configured}
                          onChange={(next) =>
                            onUpdateApplication(app.id, { status: next })
                          }
                        />
                      </td>
                      <td className="px-3 py-3 hidden sm:table-cell font-mono text-[11px] text-zinc-500 whitespace-nowrap">
                        {app.applied_date}
                      </td>
                      <td className="px-3 py-3 hidden lg:table-cell font-mono text-[11px] text-zinc-500 whitespace-nowrap">
                        {app.last_update}
                      </td>
                      <td className="px-3 py-3 hidden xl:table-cell max-w-[260px]">
                        <span className="line-clamp-2 text-zinc-500 dark:text-zinc-400">
                          {app.notes || "—"}
                        </span>
                      </td>
                      <td
                        className="px-4 py-3 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1.5">
                          {app.latest_email && (
                            <a
                              href={app.latest_email}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Open latest Gmail thread"
                              className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 dark:border-zinc-700 px-2 py-1 text-[11px] font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                            >
                              <Mail className="h-3 w-3 text-indigo-500" />
                              <span className="hidden sm:inline">Email</span>
                            </a>
                          )}
                          {app.job_url && (
                            <a
                              href={app.job_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Open job posting"
                              className="inline-flex items-center justify-center rounded-lg border border-zinc-200 dark:border-zinc-700 p-1 text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        /* Kanban Pipeline Board */
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-6 gap-3 items-start">
          {KANBAN_COLUMNS.map((col) => {
            const colItems = filteredApps.filter((a) => a.status === col);
            return (
              <div
                key={col}
                className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-100/60 dark:bg-zinc-900/60 p-3 space-y-2"
              >
                <div className="flex items-center justify-between px-1">
                  <StatusBadge status={col} />
                  <span className="font-mono text-xs text-zinc-500">
                    {colItems.length}
                  </span>
                </div>
                <div className="space-y-2 max-h-[68vh] overflow-y-auto pr-0.5">
                  {colItems.map((app) => (
                    <div
                      key={app.id}
                      onClick={() => setSelectedId(app.id)}
                      className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3 shadow-sm hover:border-indigo-400 cursor-pointer transition space-y-1.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          aria-label={`Open ${app.company}, ${app.role}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedId(app.id);
                          }}
                          className="min-w-0 break-words rounded text-left text-xs font-semibold text-zinc-900 dark:text-zinc-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500"
                        >
                          {app.company}
                        </button>
                        <span className="font-mono text-[10px] text-zinc-400 shrink-0">
                          {app.last_update?.slice(5)}
                        </span>
                      </div>
                      <p className="text-xs text-zinc-600 dark:text-zinc-300 line-clamp-2">
                        {app.role}
                      </p>
                      {app.notes && (
                        <p className="text-[11px] text-zinc-400 line-clamp-2">
                          {app.notes}
                        </p>
                      )}
                      <div
                        className="flex items-center justify-between pt-1"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <span className="font-mono text-[10px] text-zinc-400">
                          {app.req_id ? `#${app.req_id}` : ""}
                        </span>
                        <div className="flex items-center gap-1.5">
                          {app.latest_email && (
                            <a
                              href={app.latest_email}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Open Gmail thread"
                              className="text-indigo-500 hover:text-indigo-400"
                            >
                              <Mail className="h-3.5 w-3.5" />
                            </a>
                          )}
                          {app.job_url && (
                            <a
                              href={app.job_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Open posting"
                              className="text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                  {colItems.length === 0 && (
                    <p className="py-6 text-center text-[11px] text-zinc-400">
                      Empty
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add Manual Application Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-bold text-zinc-900 dark:text-zinc-100">
                Add Application (LinkedIn, Handshake, Company Site)
              </h2>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={submitNewApplication} className="space-y-3.5 text-xs">
              <div>
                <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Posting Link (optional — auto-extracts source &amp; Req ID)
                </label>
                <input
                  type="text"
                  value={addUrl}
                  onChange={(e) => handleUrlInput(e.target.value)}
                  placeholder="https://www.linkedin.com/jobs/view/..."
                  className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-zinc-900 dark:text-zinc-100"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Company *
                  </label>
                  <input
                    type="text"
                    required
                    value={addCompany}
                    onChange={(e) => setAddCompany(e.target.value)}
                    placeholder="Stripe"
                    className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-zinc-900 dark:text-zinc-100"
                  />
                </div>
                <div>
                  <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Role Title *
                  </label>
                  <input
                    type="text"
                    required
                    value={addRole}
                    onChange={(e) => setAddRole(e.target.value)}
                    placeholder="Data Analyst Intern"
                    className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-zinc-900 dark:text-zinc-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Status
                  </label>
                  <select
                    value={addStatus}
                    onChange={(e) =>
                      setAddStatus(e.target.value as ApplicationStatus)
                    }
                    className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-2 text-zinc-900 dark:text-zinc-100"
                  >
                    {APPLICATION_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Req ID
                  </label>
                  <input
                    type="text"
                    value={addReqId}
                    onChange={(e) => setAddReqId(e.target.value)}
                    placeholder="R000699"
                    className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 font-mono text-zinc-900 dark:text-zinc-100"
                  />
                </div>
                <div>
                  <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Date Applied
                  </label>
                  <input
                    type="date"
                    value={addDate}
                    onChange={(e) => setAddDate(e.target.value)}
                    className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-2 text-zinc-900 dark:text-zinc-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Location
                  </label>
                  <input
                    type="text"
                    value={addLocation}
                    onChange={(e) => setAddLocation(e.target.value)}
                    placeholder="New York, NY / Remote"
                    className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-zinc-900 dark:text-zinc-100"
                  />
                </div>
                <div>
                  <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Source
                  </label>
                  <select
                    value={addSource}
                    onChange={(e) => setAddSource(e.target.value)}
                    className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-2 text-zinc-900 dark:text-zinc-100"
                  >
                    <option value="linkedin">LinkedIn</option>
                    <option value="handshake">Handshake</option>
                    <option value="ats">ATS / Workday</option>
                    <option value="company">Company Site</option>
                    <option value="manual">Other</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Notes
                </label>
                <textarea
                  rows={2}
                  value={addNotes}
                  onChange={(e) => setAddNotes(e.target.value)}
                  placeholder="Referral, assessment notes, deadline..."
                  className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-zinc-900 dark:text-zinc-100"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="rounded-xl border border-zinc-200 dark:border-zinc-700 px-4 py-2 font-medium text-zinc-600 dark:text-zinc-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-xl bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
                >
                  {submitting ? "Adding..." : "Save Application"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Application Detail & Timeline Drawer */}
      {selectedApp && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40">
          <div className="w-full max-w-lg h-full overflow-y-auto bg-white dark:bg-zinc-900 border-l border-zinc-200 dark:border-zinc-800 p-6 shadow-2xl space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
                  Application Details
                </span>
                <h2
                  ref={drawerHeadingRef}
                  tabIndex={-1}
                  className="text-lg font-bold text-zinc-900 dark:text-zinc-100 break-words focus:outline-none"
                >
                  {selectedApp.company}
                </h2>
                <p className="text-xs text-zinc-500">{selectedApp.role}</p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                aria-label="Close details"
                className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              {selectedApp.latest_email && (
                <a
                  href={selectedApp.latest_email}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
                >
                  <Mail className="h-3.5 w-3.5" />
                  <span>Open Latest Gmail Thread</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
              {selectedApp.job_url && (
                <a
                  href={selectedApp.job_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 px-3.5 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                >
                  <span>Job Posting</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>

            <form onSubmit={saveDrawerEdits} className="space-y-3.5 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                    Company
                  </label>
                  <input
                    type="text"
                    required
                    value={editCompany}
                    onChange={(e) => setEditCompany(e.target.value)}
                    className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-zinc-900 dark:text-zinc-100"
                  />
                </div>
                <div>
                  <label className="block font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                    Status
                  </label>
                  <select
                    value={editStatus}
                    onChange={(e) =>
                      setEditStatus(e.target.value as ApplicationStatus)
                    }
                    className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-2 text-zinc-900 dark:text-zinc-100"
                  >
                    {APPLICATION_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                  Role Title
                </label>
                <input
                  type="text"
                  required
                  value={editRole}
                  onChange={(e) => setEditRole(e.target.value)}
                  className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-zinc-900 dark:text-zinc-100"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                    Req ID
                  </label>
                  <input
                    type="text"
                    value={editReqId}
                    onChange={(e) => setEditReqId(e.target.value)}
                    className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 font-mono text-zinc-900 dark:text-zinc-100"
                  />
                </div>
                <div>
                  <label className="block font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                    Applied
                  </label>
                  <input
                    type="date"
                    value={editApplied}
                    onChange={(e) => setEditApplied(e.target.value)}
                    className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-2 text-zinc-900 dark:text-zinc-100"
                  />
                </div>
                <div>
                  <label className="block font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                    Last Update
                  </label>
                  <input
                    type="date"
                    value={editUpdated}
                    onChange={(e) => setEditUpdated(e.target.value)}
                    className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-2 text-zinc-900 dark:text-zinc-100"
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                  Latest Email Link (Gmail Thread URL)
                </label>
                <input
                  type="text"
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  placeholder="https://mail.google.com/mail/..."
                  className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-zinc-900 dark:text-zinc-100"
                />
              </div>

              <div>
                <label className="block font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                  Job Posting URL
                </label>
                <input
                  type="text"
                  value={editJobUrl}
                  onChange={(e) => setEditJobUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-zinc-900 dark:text-zinc-100"
                />
              </div>

              <div>
                <label className="block font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                  Notes
                </label>
                <textarea
                  rows={4}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-zinc-900 dark:text-zinc-100"
                />
              </div>

              {configured && (
                <div className="flex items-center justify-between pt-2">
                  <button
                    type="button"
                    onClick={async () => {
                      if (
                        confirm(
                          `Delete ${selectedApp.role} at ${selectedApp.company}?`
                        )
                      ) {
                        if (await onDeleteApplication(selectedApp.id)) {
                          setSelectedId(null);
                        }
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 dark:border-rose-900/60 px-3 py-2 font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Delete</span>
                  </button>

                  <button
                    type="submit"
                    disabled={savingEdit}
                    className="rounded-xl bg-zinc-900 dark:bg-zinc-100 px-5 py-2 font-semibold text-white dark:text-zinc-900 hover:opacity-90 disabled:opacity-50"
                  >
                    {savingEdit ? "Saving..." : "Save Changes"}
                  </button>
                </div>
              )}
            </form>

            {/* Activity Timeline */}
            <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                <Clock className="h-3.5 w-3.5 text-zinc-400" />
                <span>Update History</span>
              </div>
              {events.length === 0 ? (
                <p className="text-xs text-zinc-400">
                  Future status changes and Claude Mailbox Agent updates will
                  appear here.
                </p>
              ) : (
                <div className="space-y-2">
                  {events.map((ev) => (
                    <div
                      key={ev.id}
                      className="rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 p-3 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between text-[11px] text-zinc-400">
                        <span className="inline-flex items-center gap-1 font-medium text-zinc-600 dark:text-zinc-300">
                          {ev.actor === "agent" && (
                            <Bot className="h-3 w-3 text-indigo-500" />
                          )}
                          {ev.actor === "agent"
                            ? "Mailbox Agent"
                            : ev.actor === "sheet_import"
                              ? "Sheet Import"
                              : "You"}
                        </span>
                        <span className="font-mono">
                          {new Date(ev.created_at).toLocaleString()}
                        </span>
                      </div>
                      {ev.to_status && (
                        <div className="text-[11px] text-zinc-500">
                          {ev.from_status
                            ? `${ev.from_status} → ${ev.to_status}`
                            : ev.to_status}
                        </div>
                      )}
                      {ev.note && (
                        <p className="text-zinc-700 dark:text-zinc-200">
                          {ev.note}
                        </p>
                      )}
                      {ev.email_url && (
                        <a
                          href={ev.email_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] text-indigo-500 hover:underline"
                        >
                          <Mail className="h-3 w-3" />
                          <span>Open email thread</span>
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
