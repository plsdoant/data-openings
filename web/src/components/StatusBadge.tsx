"use client";

import React from "react";
import { APPLICATION_STATUSES, type ApplicationStatus } from "@/lib/types";

export const STATUS_STYLES: Record<ApplicationStatus, string> = {
  Saved:
    "bg-zinc-100 text-zinc-700 border-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700",
  "Waiting response":
    "bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800/70",
  Assessment:
    "bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/50 dark:text-violet-300 dark:border-violet-800/70",
  Interviewing:
    "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70",
  Offer:
    "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70",
  "No response":
    "bg-zinc-100/80 text-zinc-500 border-zinc-200/80 dark:bg-zinc-900 dark:text-zinc-400 dark:border-zinc-800",
  Rejected:
    "bg-rose-50/80 text-rose-700 border-rose-200/80 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-900/60",
  Withdrawn:
    "bg-zinc-100 text-zinc-500 border-zinc-200 dark:bg-zinc-900 dark:text-zinc-500 dark:border-zinc-800",
};

export function StatusBadge({ status }: { status: ApplicationStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium whitespace-nowrap ${
        STATUS_STYLES[status] || STATUS_STYLES["Waiting response"]
      }`}
    >
      {status}
    </span>
  );
}

export function StatusSelect({
  value,
  onChange,
  disabled,
  label = "Status",
}: {
  value: ApplicationStatus;
  onChange: (next: ApplicationStatus) => void;
  disabled?: boolean;
  label?: string;
}) {
  return (
    <select
      aria-label={label}
      value={value}
      disabled={disabled}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => onChange(e.target.value as ApplicationStatus)}
      className={`rounded-full border px-2.5 py-1 text-[11px] font-medium cursor-pointer focus:outline-none focus:ring-2 focus:ring-indigo-500/40 transition ${
        STATUS_STYLES[value] || STATUS_STYLES["Waiting response"]
      }`}
    >
      {APPLICATION_STATUSES.map((s) => (
        <option
          key={s}
          value={s}
          className="bg-white text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100"
        >
          {s}
        </option>
      ))}
    </select>
  );
}
