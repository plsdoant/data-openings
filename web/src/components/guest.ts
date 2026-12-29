import type { SupabaseClient } from "@supabase/supabase-js";
import { planSheetImport, upsertSmartApplication } from "@/lib/applications";
import { parseSheetApplicationsCsv } from "@/lib/csv";
import type { Application, ApplicationEvent, CompanyRule, DismissedJob, Job } from "@/lib/types";
import { companyKey, normalizeStatus, todayISO } from "@/lib/utils";

/* Looking around without an account. The listings come from the server, and
   everything a visitor does is kept in their browser: this answers the same
   requests the server would, so the rest of the site can't tell them apart. */

const GUEST_PAGE = "/browse";
const KEY = "do_guest";

/** Decided by the address alone, so the owner's pages can never end up here. */
export const isGuest = () =>
  typeof window !== "undefined" && window.location.pathname === GUEST_PAGE;

interface Kept {
  dismissed: DismissedJob[];
  rules: CompanyRule[];
  applications: Application[];
  events: ApplicationEvent[];
}

let jobs: Job[] = [];

function read(): Kept {
  const none: Kept = { dismissed: [], rules: [], applications: [], events: [] };
  const raw = localStorage.getItem(KEY);
  if (!raw) return none;
  return { ...none, ...JSON.parse(raw) };
}

class CantKeep extends Error {}

/** Read, change and write in one go, so quick changes can't undo each other. */
function change<T>(fn: (kept: Kept) => T): T {
  const kept = read();
  const out = fn(kept);
  try {
    localStorage.setItem(KEY, JSON.stringify(kept));
  } catch {
    throw new CantKeep("This browser won't let the page save anything, or its storage is full.");
  }
  return out;
}

const now = () => new Date().toISOString();

function insert(table: string, row: Record<string, any>) {
  return change((kept) => {
    if (table === "application_events") {
      const event = { from_status: null, to_status: null, note: "", email_url: "", ...row, id: crypto.randomUUID(), created_at: now() } as ApplicationEvent;
      kept.events.unshift(event);
      return event;
    }
    const app = { ...row, id: crypto.randomUUID(), created_at: now(), updated_at: now() } as Application;
    kept.applications.unshift(app);
    return app;
  });
}

function update(id: string, patch: Record<string, any>): Application {
  return change((kept) => {
    const app = kept.applications.find((a) => a.id === id);
    if (!app) throw new Error("Application not found");
    return Object.assign(app, patch, { updated_at: now() });
  });
}

/** Just enough of a database for upsertSmartApplication, so an application is
    matched and merged here exactly as it is on the server. */
const browserStore = {
  from: (table: string) => ({
    insert(row: Record<string, any>) {
      const data = insert(table, row);
      return { error: null, select: () => ({ single: async () => ({ data, error: null }) }) };
    },
    update: (patch: Record<string, any>) => ({
      eq: (_: string, id: string) => ({
        select: () => ({ single: async () => ({ data: update(id, patch), error: null }) }),
      }),
    }),
  }),
} as unknown as SupabaseClient;

const TEXT = ["req_id", "latest_email", "job_url"] as const;
const KEEP_IF_EMPTY = ["company", "role", "applied_date", "last_update"] as const;

function patchApplication(id: string, body: Record<string, any>) {
  const prev = read().applications.find((a) => a.id === id);
  if (!prev) return Response.json({ error: "Application not found" }, { status: 404 });
  const patch: Record<string, any> = {};
  for (const k of KEEP_IF_EMPTY)
    if (typeof body[k] === "string" && body[k].trim()) patch[k] = body[k].trim();
  if (patch.company) patch.company_key = companyKey(patch.company);
  for (const k of TEXT) if (typeof body[k] === "string") patch[k] = body[k].trim();
  if (typeof body.notes === "string") patch.notes = body.notes;
  if (Array.isArray(body.locations)) patch.locations = body.locations;
  if (typeof body.status === "string") patch.status = normalizeStatus(body.status);
  const moved = patch.status && patch.status !== prev.status;
  if (moved && !patch.last_update) patch.last_update = todayISO();

  const application = update(id, patch);
  if (moved)
    insert("application_events", {
      application_id: id,
      actor: "manual",
      from_status: prev.status,
      to_status: patch.status,
      note: `Moved from ${prev.status} to ${patch.status}`,
      email_url: application.latest_email,
    });
  return Response.json({ application });
}

function importCsv(text: unknown) {
  const rows = typeof text === "string" ? parseSheetApplicationsCsv(text) : [];
  if (!rows.length)
    return Response.json({ error: "No application rows found in CSV." }, { status: 400 });
  return change((kept) => {
    // The plan edits what it's given, so it works on a copy.
    const plan = planSheetImport(kept.applications.map((a) => ({ ...a })), jobs, rows);
    for (const { id, patch } of plan.toUpdate)
      Object.assign(kept.applications.find((a) => a.id === id)!, patch, { updated_at: now() });
    for (const row of plan.toInsert)
      kept.applications.unshift({ ...row, id: crypto.randomUUID(), created_at: now(), updated_at: now() } as Application);
    return Response.json({
      ok: true,
      total: rows.length,
      imported: plan.toInsert.length,
      updated: plan.toUpdate.length,
      unchanged: plan.unchanged,
    });
  });
}

async function answer(url: URL, method: string, body: any): Promise<Response> {
  const path = url.pathname;

  if (path === "/api/workspace") {
    const res = await fetch("/api/browse");
    if (!res.ok) return res;
    const listings = await res.json();
    jobs = listings.jobs;
    const kept = read();
    return Response.json({
      ...listings,
      configured: true,
      userEmail: null,
      applications: kept.applications,
      companyRules: kept.rules,
      dismissedJobs: kept.dismissed,
    });
  }

  if (path === "/api/jobs/dismiss") {
    const id = method === "DELETE" ? url.searchParams.get("job_id") : body.job_id;
    change((kept) => {
      kept.dismissed = kept.dismissed.filter((d) => d.job_id !== id);
      if (method === "POST")
        kept.dismissed.unshift({ job_id: id, company: body.company || null, title: body.title || null, dismissed_at: now() });
    });
    return Response.json({ ok: true });
  }

  if (path === "/api/companies/rules") {
    const key = method === "DELETE" ? url.searchParams.get("company_key") : body.company_key || companyKey(body.company_name);
    change((kept) => {
      kept.rules = kept.rules.filter((r) => r.company_key !== key);
      if (method === "POST")
        kept.rules.push({ company_key: key, company_name: body.company_name, rule: body.rule, notes: "" });
    });
    return Response.json({ ok: true });
  }

  if (path === "/api/applications") {
    if (method === "GET") return Response.json({ applications: read().applications });
    if (!body.company?.trim())
      return Response.json({ error: "Company name is required." }, { status: 400 });
    return Response.json(
      await upsertSmartApplication(browserStore, read().applications, jobs, { ...body, actor: "manual" })
    );
  }

  const id = path.match(/^\/api\/applications\/([^/]+)$/)?.[1];
  if (id) {
    if (method === "PATCH") return patchApplication(id, body);
    if (method === "DELETE") {
      change((kept) => {
        kept.applications = kept.applications.filter((a) => a.id !== id);
        kept.events = kept.events.filter((e) => e.application_id !== id);
      });
      return Response.json({ ok: true });
    }
    return Response.json({ events: read().events.filter((e) => e.application_id === id) });
  }

  if (path === "/api/import/sheet" && !body.sheetUrl) return importCsv(body.csvText);
  return Response.json({ error: "Sign in to use this." }, { status: 403 });
}

export async function guestFetch(input: string, init?: RequestInit): Promise<Response> {
  const body = typeof init?.body === "string" ? JSON.parse(init.body) : {};
  try {
    return await answer(new URL(input, window.location.origin), init?.method || "GET", body);
  } catch (err) {
    // Losing the connection is for the caller to report, as it is for anyone.
    if (err instanceof TypeError) throw err;
    return Response.json(
      { error: err instanceof CantKeep ? err.message : "This browser couldn't read what it saved." },
      { status: 500 }
    );
  }
}
