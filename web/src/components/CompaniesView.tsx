"use client";

import React, { useMemo, useState } from "react";
import type { CompanyRule, CompanyRuleKind } from "@/lib/types";
import { companyKey } from "@/lib/utils";
import { SearchField } from "./feed/FilterSentence";
import { useMedia } from "./hooks";
import { STRIP } from "./plant/marks";
import { Icon } from "./plant/Plant";
import type { Workspace } from "./useWorkspace";
import { plural } from "./words";

interface Entry {
  /** What a rule on this company is stored under. */
  key: string;
  name: string;
  jobs: number;
  rule: CompanyRuleKind | null;
}

/** The paper strip from the stalk, here beside a preferred name. */
function Strip() {
  return (
    <svg width="9" height="17" viewBox="-5 5 10 21" aria-hidden="true" focusable="false" className="strip">
      <path d={STRIP.paper} fill="var(--strip)" />
      <path d={STRIP.fold} fill="var(--bg)" />
    </svg>
  );
}

const OPEN_RULES = "do_open_rules";

/** Which lists of rules were left open. They start closed. */
function readOpen(): CompanyRuleKind[] {
  try {
    const saved = JSON.parse(localStorage.getItem(OPEN_RULES) || "null");
    if (Array.isArray(saved)) return saved;
  } catch {
    /* start closed */
  }
  return [];
}

function RuleList({
  kind,
  title,
  rules,
  jobs,
  ws,
}: {
  kind: CompanyRuleKind;
  title: string;
  rules: CompanyRule[];
  jobs: Map<string, number>;
  ws: Workspace;
}) {
  // The page only draws this once the workspace has loaded, so storage is there.
  const [open, setOpen] = useState(() => readOpen().includes(kind));

  function toggle() {
    setOpen(!open);
    try {
      const others = readOpen().filter((k) => k !== kind);
      localStorage.setItem(OPEN_RULES, JSON.stringify(open ? others : [...others, kind]));
    } catch {
      /* not remembered */
    }
  }

  return (
    <section>
      <h2>
        <button type="button" aria-expanded={open} aria-controls={`rules-${kind}`} onClick={toggle}>
          <span className="rules-title">{title}</span>{" "}
          <span className="rules-count">{plural(rules.length, "company", "companies")}</span>
          <Icon name="arrow" size={14} />
        </button>
      </h2>
      <ul id={`rules-${kind}`} hidden={!open}>
        {rules.map((r) => {
          const other = r.rule === "prefer" ? "hide" : "prefer";
          return (
            <li key={r.company_key}>
              <span className="rule-name">
                {r.rule === "prefer" && <Strip />}
                {r.company_name}, {plural(jobs.get(r.company_key) || 0, "open job")}
              </span>
              {ws.configured && (
                <span className="rule-acts">
                  <button type="button" className="link" onClick={() => ws.setCompanyRule(r.company_name, r.company_key, other)}>
                    {other === "hide" ? "Hide instead" : "Prefer instead"}
                  </button>
                  <button type="button" className="link" aria-label={`Remove the rule for ${r.company_name}`} onClick={() => ws.setCompanyRule(r.company_name, r.company_key, null)}>
                    Remove
                  </button>
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function CompaniesView({ ws }: { ws: Workspace }) {
  const [find, setFind] = useState("");
  const [everyone, setEveryone] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const touch = useMedia("(hover: none)");

  // One entry per company, even where a job, a rule and the list of boards
  // spell its name or key differently.
  const { entries, jobs } = useMemo(() => {
    const found = new Map<string, Entry>();
    const add = (name: string, key?: string) => {
      const id = companyKey(name);
      let e = found.get(id);
      if (!e) found.set(id, (e = { key: key ?? id, name, jobs: 0, rule: null }));
      return e;
    };
    for (const j of ws.jobs) add(j.company, j.company_key).jobs++;
    for (const r of ws.companyRules) {
      const e = add(r.company_name, r.company_key);
      e.key = r.company_key;
      e.rule = r.rule;
    }
    for (const c of ws.companiesPolled) add(c);
    const entries = [...found.values()].sort((a, b) =>
      a.name.localeCompare(b.name, "en", { sensitivity: "base", numeric: true })
    );
    return { entries, jobs: new Map(entries.map((e) => [e.key, e.jobs])) };
  }, [ws.jobs, ws.companiesPolled, ws.companyRules]);

  const hiring = useMemo(() => entries.filter((e) => e.jobs > 0), [entries]);
  const q = find.trim().toLowerCase();
  const shown = q
    ? entries.filter((e) => e.name.toLowerCase().includes(q))
    : everyone
      ? entries
      : hiring;
  const exact = entries.some((e) => e.name.toLowerCase() === q || e.key === companyKey(find));

  const letters = useMemo(() => {
    const out: [string, Entry[]][] = [];
    for (const e of shown) {
      const c = e.name.charAt(0).toUpperCase();
      const letter = /[A-Z]/.test(c) ? c : "0 to 9";
      const last = out[out.length - 1];
      if (last?.[0] === letter) last[1].push(e);
      else out.push([letter, [e]]);
    }
    return out;
  }, [shown]);

  const rules = (kind: CompanyRuleKind) =>
    ws.companyRules
      .filter((r) => r.rule === kind)
      .sort((a, b) => a.company_name.localeCompare(b.company_name));
  const preferred = rules("prefer");
  const hidden = rules("hide");

  const set = (e: { name: string; key: string; rule: CompanyRuleKind | null }, rule: CompanyRuleKind) =>
    ws.setCompanyRule(e.name, e.key, e.rule === rule ? null : rule);

  return (
    <div className="companies">
      <div className="companies-head">
        <h1 aria-live="polite">
          {q
            ? shown.length > 1
              ? `${plural(shown.length, "company", "companies")} match.`
              : `${shown.length ? "1" : "No"} company matches.`
            : hiring.length
              ? `${plural(hiring.length, "company", "companies")} hiring now.`
              : "No companies are hiring right now."}
        </h1>
        <SearchField label="Find a company" placeholder="Find a company" value={find} onChange={setFind} />
      </div>

      {preferred.length + hidden.length > 0 ? (
        <div className="rules">
          {preferred.length > 0 && <RuleList kind="prefer" title="Preferred" rules={preferred} jobs={jobs} ws={ws} />}
          {hidden.length > 0 && <RuleList kind="hide" title="Hidden" rules={hidden} jobs={jobs} ws={ws} />}
        </div>
      ) : (
        <p className="companies-help">
          No rules yet. Prefer a company to keep its jobs at the top, or hide one to keep it out of
          your Inbox. Discord alerts don&apos;t change.
        </p>
      )}

      {q && !exact && ws.configured && (
        <p className="companies-add">
          {shown.length ? "Not the one you mean? " : `No company called ${find.trim()} is being checked. `}
          <button type="button" className="link" onClick={() => ws.setCompanyRule(find.trim(), companyKey(find), "prefer")}>
            Prefer {find.trim()} anyway
          </button>
          , or{" "}
          <button type="button" className="link" onClick={() => ws.setCompanyRule(find.trim(), companyKey(find), "hide")}>
            hide it
          </button>
          .
        </p>
      )}

      <div className="index" data-few={shown.length < 24 || undefined}>
        {letters.map(([letter, list]) => (
          <section key={letter} aria-label={letter}>
            {/* The letter stays with its first name when a column breaks. */}
            <ul>
              {list.map((e, i) => {
                const open = picked === e.key;
                return (
                  <li key={e.key} data-rule={e.rule || undefined} data-open={open || undefined}>
                    {i === 0 && <span className="letter" aria-hidden="true">{letter}</span>}
                    <button type="button" className="entry" aria-expanded={open} disabled={!ws.configured} onClick={() => setPicked(open ? null : e.key)}>
                      {e.rule === "prefer" && <Strip />}
                      <span>{e.name}</span>
                      {e.jobs > 1 && `, ${e.jobs}`}
                      {e.rule && <span className="sr-only">, {e.rule === "prefer" ? "preferred" : "hidden"}</span>}
                    </button>
                    {open && (
                      <span className="entry-acts">
                        <button type="button" className="link" onClick={() => set(e, "prefer")}>
                          {e.rule === "prefer" ? "Stop preferring" : "Prefer"}
                        </button>
                        <button type="button" className="link" onClick={() => set(e, "hide")}>
                          {e.rule === "hide" ? "Stop hiding" : "Hide"}
                        </button>
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>

      {!q && entries.length > hiring.length && (
        <p className="companies-more">
          <button type="button" className="link" onClick={() => setEveryone(!everyone)}>
            {everyone
              ? "Show only companies hiring now"
              : `Show all ${entries.length.toLocaleString("en-US")} companies`}
          </button>
        </p>
      )}
      {!q && !preferred.length && !hidden.length && hiring.length > 0 && ws.configured && (
        <p className="companies-more text-muted">{touch ? "Tap" : "Click"} a name to prefer or hide it. The number is its open jobs.</p>
      )}
    </div>
  );
}
