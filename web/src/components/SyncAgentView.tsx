"use client";

import React, { useEffect, useState } from "react";
import type { Application } from "@/lib/types";
import { serializeApplicationsCsv } from "@/lib/csv";
import {
  Bot,
  Check,
  Copy,
  Download,
  FileSpreadsheet,
  Upload,
} from "lucide-react";

interface SyncAgentViewProps {
  applications: Application[];
  configured: boolean;
  onImportCompleted: () => Promise<void>;
}

export function SyncAgentView({
  applications,
  configured,
  onImportCompleted,
}: SyncAgentViewProps) {
  const [sheetUrl, setSheetUrl] = useState(
    ""
  );
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [origin, setOrigin] = useState("https://your-app.vercel.app");

  useEffect(() => {
    if (typeof window !== "undefined") {
      setOrigin(window.location.origin);
    }
  }, []);

  async function handleSheetUrlImport(e: React.FormEvent) {
    e.preventDefault();
    if (!sheetUrl.trim()) return;
    setImporting(true);
    setImportError(null);
    setImportResult(null);

    try {
      const res = await fetch("/api/import/sheet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sheetUrl: sheetUrl.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Import failed");
      setImportResult(
        `Processed ${data.total} rows: ${data.imported} imported, ${data.updated} updated, ${data.unchanged} unchanged.`
      );
      await onImportCompleted();
    } catch (err: any) {
      setImportError(err?.message || "Failed to import sheet");
    } finally {
      setImporting(false);
    }
  }

  async function handleCsvUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    setImportError(null);
    setImportResult(null);

    try {
      const csvText = await file.text();
      const res = await fetch("/api/import/sheet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ csvText }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "CSV import failed");
      setImportResult(
        `Processed ${data.total} rows: ${data.imported} imported, ${data.updated} updated, ${data.unchanged} unchanged.`
      );
      await onImportCompleted();
    } catch (err: any) {
      setImportError(err?.message || "Failed to upload CSV");
    } finally {
      setImporting(false);
      e.target.value = "";
    }
  }

  function handleExportCsv() {
    const csv = serializeApplicationsCsv(applications);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `data-openings-tracker-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const claudePrompt = `Check my Gmail inbox for any new job application confirmations, online assessment invites, interview outreach, or rejections since your last run.

1. First fetch my currently tracked applications so you can match existing rows by id, company, or req_id:
   curl -s "${origin}/api/agent/applications" \\
     -H "Authorization: Bearer YOUR_AGENT_API_KEY"

2. For any new application email or status update found in Gmail, send a single POST request:
   curl -s -X POST "${origin}/api/agent/applications" \\
     -H "Authorization: Bearer YOUR_AGENT_API_KEY" \\
     -H "Content-Type: application/json" \\
     -d '{
       "updates": [
         {
           "id": "optional-existing-uuid",
           "company": "Company Name",
           "role": "Role Title (or \\"(role not named in email)\\")",
           "req_id": "R000699579",
           "status": "Waiting response | Assessment | Interviewing | Offer | Rejected | Withdrawn",
           "applied_date": "YYYY-MM-DD",
           "last_update": "YYYY-MM-DD",
           "latest_email": "https://mail.google.com/mail/?authuser=you@example.com#all/thread-f:...",
           "append_note": "Short note about the email (e.g. HackerRank invite or screening call request)",
           "event_note": "Email update summary"
         }
       ]
     }'`;

  async function copyPrompt() {
    await navigator.clipboard.writeText(claudePrompt);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
      {/* Google Sheet Import & CSV Export */}
      <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 space-y-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400">
            <FileSpreadsheet className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
              Google Sheet Import &amp; CSV Backup
            </h2>
            <p className="text-xs text-zinc-500">
              Supports your exact 8-column sheet (`Company, Role, Req ID,
              Status, Applied, Last update, Latest email, Notes`).
            </p>
          </div>
        </div>

        <form onSubmit={handleSheetUrlImport} className="space-y-2.5 text-xs">
          <label className="block font-medium text-zinc-700 dark:text-zinc-300">
            Import directly from Google Sheet URL
          </label>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              disabled={!configured || importing}
              value={sheetUrl}
              onChange={(e) => setSheetUrl(e.target.value)}
              placeholder="https://docs.google.com/spreadsheets/d/..."
              className="flex-1 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-zinc-900 dark:text-zinc-100"
            />
            <button
              type="submit"
              disabled={!configured || importing}
              className="rounded-xl bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap"
            >
              {importing ? "Importing..." : "Sync Sheet Now"}
            </button>
          </div>
          <p className="text-[11px] text-zinc-400">
            Safe to run multiple times — existing rows match by Company + Req ID
            / Role / Gmail thread and update without duplicating.
          </p>
        </form>

        {importResult && (
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 p-3 text-xs text-emerald-800 dark:text-emerald-300">
            {importResult}
          </div>
        )}

        {importError && (
          <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 p-3 text-xs text-rose-700 dark:text-rose-300">
            {importError}
          </div>
        )}

        <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800 flex flex-wrap items-center gap-2.5 text-xs">
          <label
            className={`inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 px-3.5 py-2 font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 cursor-pointer ${
              !configured || importing ? "opacity-50 pointer-events-none" : ""
            }`}
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Upload CSV File</span>
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={handleCsvUpload}
              className="hidden"
            />
          </label>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={applications.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 px-3.5 py-2 font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export Tracker CSV ({applications.length})</span>
          </button>
        </div>
      </div>

      {/* Claude 4x/day Mailbox Agent Instructions */}
      <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400">
              <Bot className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                Claude 4x/Day Mailbox Agent API
              </h2>
              <p className="text-xs text-zinc-500">
                Point your scheduled Claude task directly at your web app — no
                Google Sheet needed.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={copyPrompt}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-500" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                <span>Copy Prompt</span>
              </>
            )}
          </button>
        </div>

        <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
          Set <code className="font-mono text-zinc-800 dark:text-zinc-200">AGENT_API_KEY</code> in
          Vercel, then paste these instructions into your Claude scheduled task.
          If you tap <strong>Mark Applied</strong> on your phone first and
          receive a generic <em>&ldquo;Thank you for applying!&rdquo;</em>{" "}
          confirmation email later, the API automatically matches the company
          and keeps the real job title instead of creating a duplicate{" "}
          <code className="font-mono">(role not named in email)</code> row.
        </p>

        <pre className="rounded-xl bg-zinc-950 text-zinc-200 p-4 text-[11px] font-mono overflow-x-auto leading-relaxed">
          {claudePrompt}
        </pre>
      </div>
    </div>
  );
}
