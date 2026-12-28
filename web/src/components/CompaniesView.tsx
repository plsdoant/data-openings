"use client";

import React, { useMemo, useState } from "react";
import type { CompanyRule, CompanyRuleKind, Job } from "@/lib/types";
import { companyKey } from "@/lib/utils";
import { EyeOff, Plus, Star, Trash2 } from "lucide-react";

interface CompaniesViewProps {
  companyRules: CompanyRule[];
  jobs: Job[];
  companiesPolled: string[];
  configured: boolean;
  onSetCompanyRule: (
    companyName: string,
    key: string,
    rule: CompanyRuleKind | null
  ) => Promise<void>;
}

export function CompaniesView({
  companyRules,
  jobs,
  companiesPolled,
  configured,
  onSetCompanyRule,
}: CompaniesViewProps) {
  const [nameInput, setNameInput] = useState("");
  const [ruleKind, setRuleKind] = useState<CompanyRuleKind>("prefer");
  const [saving, setSaving] = useState(false);

  const openJobsByCompany = useMemo(() => {
    const m = new Map<string, number>();
    for (const j of jobs) {
      m.set(j.company_key, (m.get(j.company_key) || 0) + 1);
    }
    return m;
  }, [jobs]);

  const knownCompanyNames = useMemo(() => {
    const names = new Set<string>(companiesPolled);
    for (const j of jobs) names.add(j.company);
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [companiesPolled, jobs]);

  const preferred = useMemo(
    () =>
      companyRules
        .filter((r) => r.rule === "prefer")
        .sort((a, b) => a.company_name.localeCompare(b.company_name)),
    [companyRules]
  );

  const hidden = useMemo(
    () =>
      companyRules
        .filter((r) => r.rule === "hide")
        .sort((a, b) => a.company_name.localeCompare(b.company_name)),
    [companyRules]
  );

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    const raw = nameInput.trim();
    if (!raw) return;
    const canonical =
      knownCompanyNames.find((c) => c.toLowerCase() === raw.toLowerCase()) ||
      raw;
    setSaving(true);
    try {
      await onSetCompanyRule(canonical, companyKey(canonical), ruleKind);
      setNameInput("");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Add Rule Form */}
      <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5">
        <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
          Company Preferences
        </h2>
        <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
          Simple, explicit rules — no black-box scoring. Preferred companies are
          pinned and starred at the top of your Inbox; Hidden companies stay out
          of your Inbox (while Discord alerts stay unchanged for your friends).
        </p>

        <form
          onSubmit={handleAdd}
          className="mt-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
        >
          <input
            type="text"
            list="known-companies"
            required
            disabled={!configured}
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            placeholder={`Type a company (e.g. Stripe, Capital One — ${knownCompanyNames.length.toLocaleString()} polled)...`}
            className="flex-1 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3.5 py-2 text-xs text-zinc-900 dark:text-zinc-100"
          />
          <datalist id="known-companies">
            {knownCompanyNames.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>

          <select
            value={ruleKind}
            disabled={!configured}
            onChange={(e) => setRuleKind(e.target.value as CompanyRuleKind)}
            className="rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-xs font-medium text-zinc-800 dark:text-zinc-200"
          >
            <option value="prefer">★ Prefer Company</option>
            <option value="hide">⊘ Hide Company</option>
          </select>

          <button
            type="submit"
            disabled={!configured || saving}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-zinc-900 dark:bg-zinc-100 px-4 py-2 text-xs font-semibold text-white dark:text-zinc-900 hover:opacity-90 disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Rule</span>
          </button>
        </form>
      </div>

      {/* Preferred vs Hidden Columns */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Preferred */}
        <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Star className="h-4 w-4 text-amber-500 fill-amber-500" />
              <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                Preferred Companies
              </h3>
            </div>
            <span className="rounded-full bg-amber-100 dark:bg-amber-950/60 px-2.5 py-0.5 font-mono text-xs font-medium text-amber-800 dark:text-amber-300">
              {preferred.length}
            </span>
          </div>

          {preferred.length === 0 ? (
            <p className="py-8 text-center text-xs text-zinc-400">
              No preferred companies yet. Click ★ on any listing or add one
              above.
            </p>
          ) : (
            <ul className="divide-y divide-zinc-100 dark:divide-zinc-800 text-xs">
              {preferred.map((r) => {
                const openCount = openJobsByCompany.get(r.company_key) || 0;
                return (
                  <li
                    key={r.company_key}
                    className="py-2.5 flex items-center justify-between gap-2"
                  >
                    <div>
                      <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                        {r.company_name}
                      </span>
                      <span className="ml-2 font-mono text-[11px] text-zinc-400">
                        {openCount ? `${openCount} open` : "0 open"}
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          onSetCompanyRule(r.company_name, r.company_key, "hide")
                        }
                        title="Switch to Hide"
                        className="rounded-lg border border-zinc-200 dark:border-zinc-700 px-2 py-1 text-[11px] text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
                      >
                        Hide instead
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onSetCompanyRule(r.company_name, r.company_key, null)
                        }
                        title="Remove rule"
                        className="rounded-lg p-1.5 text-zinc-400 hover:text-rose-500"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Hidden */}
        <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <EyeOff className="h-4 w-4 text-zinc-500" />
              <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                Hidden Companies
              </h3>
            </div>
            <span className="rounded-full bg-zinc-100 dark:bg-zinc-800 px-2.5 py-0.5 font-mono text-xs font-medium text-zinc-600 dark:text-zinc-300">
              {hidden.length}
            </span>
          </div>

          {hidden.length === 0 ? (
            <p className="py-8 text-center text-xs text-zinc-400">
              No hidden companies yet. Hide noisy companies to keep your Inbox
              clean.
            </p>
          ) : (
            <ul className="divide-y divide-zinc-100 dark:divide-zinc-800 text-xs">
              {hidden.map((r) => {
                const openCount = openJobsByCompany.get(r.company_key) || 0;
                return (
                  <li
                    key={r.company_key}
                    className="py-2.5 flex items-center justify-between gap-2"
                  >
                    <div>
                      <span className="font-semibold text-zinc-700 dark:text-zinc-300">
                        {r.company_name}
                      </span>
                      <span className="ml-2 font-mono text-[11px] text-zinc-400">
                        {openCount ? `${openCount} muted` : "0 open"}
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          onSetCompanyRule(
                            r.company_name,
                            r.company_key,
                            "prefer"
                          )
                        }
                        title="Switch to Preferred"
                        className="rounded-lg border border-zinc-200 dark:border-zinc-700 px-2 py-1 text-[11px] text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
                      >
                        Prefer instead
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onSetCompanyRule(r.company_name, r.company_key, null)
                        }
                        title="Remove rule"
                        className="rounded-lg p-1.5 text-zinc-400 hover:text-rose-500"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
