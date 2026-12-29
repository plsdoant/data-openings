import type { SupabaseClient } from "@supabase/supabase-js";
import type { ParsedSheetRow } from "./csv";
import type { Application, ApplicationStatus, Job } from "./types";
import {
  companyKey,
  isUnnamedRole,
  normalizeRoleKey,
  normalizeStatus,
  todayISO,
} from "./utils";

export interface UpsertApplicationInput {
  id?: string;
  job_id?: string | null;
  company: string;
  role?: string;
  req_id?: string;
  status?: string;
  applied_date?: string;
  last_update?: string;
  latest_email?: string;
  job_url?: string;
  locations?: string[];
  source?: string;
  notes?: string;
  append_note?: string;
  event_note?: string;
  actor?: "manual" | "agent" | "sheet_import";
}

export interface UpsertApplicationResult {
  action: "created" | "updated" | "unchanged";
  application: Application;
  from_status: ApplicationStatus | null;
  to_status: ApplicationStatus;
}

/** Fetch all rows from a table across PostgREST's 1,000-row page cap. */
export async function fetchAllRows<T>(
  supabase: SupabaseClient,
  table: string,
  orderCol: string,
  ascending = false,
  filterFn?: (q: any) => any
): Promise<T[]> {
  const pageSize = 1000;
  const out: T[] = [];
  let from = 0;

  while (true) {
    let q = supabase
      .from(table)
      .select("*")
      .order(orderCol, { ascending })
      .range(from, from + pageSize - 1);
    if (filterFn) q = filterFn(q);
    const { data, error } = await q;
    if (error) throw error;
    const rows = (data || []) as T[];
    out.push(...rows);
    if (rows.length < pageSize) break;
    from += pageSize;
  }
  return out;
}

function daysBetween(d1: string, d2: string): number {
  const t1 = Date.parse(d1);
  const t2 = Date.parse(d2);
  if (Number.isNaN(t1) || Number.isNaN(t2)) return 999;
  return Math.abs(t1 - t2) / 86400000;
}

export function findMatchingApplication(
  existing: Application[],
  input: UpsertApplicationInput
): Application | undefined {
  if (input.id) {
    const byId = existing.find((a) => a.id === input.id);
    if (byId) return byId;
  }

  if (input.job_id) {
    const byJobId = existing.find((a) => a.job_id === input.job_id);
    if (byJobId) return byJobId;
  }

  const cKey = companyKey(input.company);
  const sameCompany = existing.filter((a) => a.company_key === cKey);
  if (!sameCompany.length) return undefined;

  const reqClean = (input.req_id || "").trim().toLowerCase();
  if (reqClean) {
    const byReq = sameCompany.find(
      (a) => (a.req_id || "").trim().toLowerCase() === reqClean
    );
    if (byReq) return byReq;
  }

  const emailClean = (input.latest_email || "").trim();
  if (emailClean) {
    const byEmail = sameCompany.find(
      (a) => (a.latest_email || "").trim() === emailClean
    );
    if (byEmail) return byEmail;
  }

  const incomingRole = (input.role || "").trim();
  const incomingUnnamed = isUnnamedRole(incomingRole);
  const incomingRoleKey = normalizeRoleKey(incomingRole);

  if (!incomingUnnamed && incomingRoleKey) {
    const byRole = sameCompany.find((a) => {
      if (reqClean && a.req_id && a.req_id.trim().toLowerCase() !== reqClean) {
        return false;
      }
      return normalizeRoleKey(a.role) === incomingRoleKey;
    });
    if (byRole) return byRole;
  }

  // When an ATS email omits the job title ("Thank you for applying to Acme!"),
  // match a recent application at the same company or the sole active one.
  const refDate = input.applied_date || input.last_update || todayISO();
  if (incomingUnnamed) {
    const nearby = sameCompany.filter(
      (a) => daysBetween(a.applied_date, refDate) <= 14
    );
    if (nearby.length === 1) return nearby[0];
    const active = sameCompany.filter(
      (a) => !["Rejected", "Withdrawn", "No response"].includes(a.status)
    );
    if (active.length === 1) return active[0];
  } else {
    // Upgrade an existing "(role not named in email)" row if applied around the same date
    const unnamedExisting = sameCompany.filter(
      (a) =>
        isUnnamedRole(a.role) &&
        (!reqClean || !a.req_id) &&
        daysBetween(a.applied_date, refDate) <= 7
    );
    if (unnamedExisting.length === 1) return unnamedExisting[0];
  }

  return undefined;
}

export function findMatchingJob(
  jobs: Pick<
    Job,
    "id" | "company_key" | "title" | "req_id" | "url" | "locations"
  >[],
  companyName: string,
  roleName: string,
  reqId?: string
) {
  const cKey = companyKey(companyName);
  const candidates = jobs.filter((j) => j.company_key === cKey);
  if (!candidates.length) return undefined;

  const reqClean = (reqId || "").trim().toLowerCase();
  if (reqClean) {
    const byReq = candidates.find(
      (j) => (j.req_id || "").trim().toLowerCase() === reqClean
    );
    if (byReq) return byReq;
  }

  if (!isUnnamedRole(roleName)) {
    const rKey = normalizeRoleKey(roleName);
    if (rKey) {
      const byTitle = candidates.find(
        (j) => normalizeRoleKey(j.title) === rKey
      );
      if (byTitle) return byTitle;
    }
  } else if (candidates.length === 1) {
    return candidates[0];
  }

  return undefined;
}

export async function upsertSmartApplication(
  supabase: SupabaseClient,
  existingApps: Application[],
  knownJobs: Pick<
    Job,
    "id" | "company_key" | "title" | "req_id" | "url" | "locations"
  >[],
  input: UpsertApplicationInput
): Promise<UpsertApplicationResult> {
  const today = todayISO();
  const actor = input.actor || "manual";
  const match = findMatchingApplication(existingApps, input);

  const rawRole = (input.role || "").trim() || "(role not named in email)";
  const matchedJob = findMatchingJob(
    knownJobs,
    input.company,
    rawRole,
    input.req_id
  );

  if (match) {
    const nextStatus = input.status
      ? normalizeStatus(input.status)
      : match.status;

    const nextRole =
      isUnnamedRole(match.role) && !isUnnamedRole(rawRole)
        ? rawRole
        : isUnnamedRole(match.role) && matchedJob
          ? matchedJob.title
          : !isUnnamedRole(rawRole) && actor === "manual"
            ? rawRole
            : match.role;

    let nextNotes = match.notes || "";
    if (typeof input.notes === "string" && input.notes.trim() !== "") {
      nextNotes = input.notes.trim();
    }
    if (input.append_note && input.append_note.trim()) {
      const piece = input.append_note.trim();
      if (!nextNotes.includes(piece)) {
        nextNotes = nextNotes ? `${nextNotes}\n${piece}` : piece;
      }
    }

    const nextEmail =
      input.latest_email && input.latest_email.trim()
        ? input.latest_email.trim()
        : match.latest_email;

    const nextReqId =
      (input.req_id && input.req_id.trim()) ||
      match.req_id ||
      matchedJob?.req_id ||
      "";

    const nextJobId = input.job_id || match.job_id || matchedJob?.id || null;
    const nextJobUrl =
      (input.job_url && input.job_url.trim()) ||
      match.job_url ||
      matchedJob?.url ||
      "";

    const statusChanged = nextStatus !== match.status;
    const emailChanged = nextEmail !== match.latest_email;
    const notesChanged = nextNotes !== match.notes;
    const roleChanged = nextRole !== match.role;
    const reqChanged = nextReqId !== match.req_id;

    const nextLastUpdate =
      input.last_update ||
      (statusChanged || emailChanged ? today : match.last_update);

    if (
      !statusChanged &&
      !emailChanged &&
      !notesChanged &&
      !roleChanged &&
      !reqChanged &&
      nextJobId === match.job_id &&
      nextJobUrl === match.job_url
    ) {
      return {
        action: "unchanged",
        application: match,
        from_status: match.status,
        to_status: match.status,
      };
    }

    const { data: updated, error } = await supabase
      .from("applications")
      .update({
        job_id: nextJobId,
        role: nextRole,
        req_id: nextReqId,
        status: nextStatus,
        last_update: nextLastUpdate,
        latest_email: nextEmail,
        job_url: nextJobUrl,
        notes: nextNotes,
      })
      .eq("id", match.id)
      .select("*")
      .single();

    if (error) throw error;

    if (statusChanged || emailChanged || input.event_note || input.append_note) {
      await supabase.from("application_events").insert({
        application_id: match.id,
        actor,
        from_status: match.status,
        to_status: nextStatus,
        note:
          input.event_note ||
          input.append_note ||
          (statusChanged ? `Status changed to ${nextStatus}` : "Email updated"),
        email_url: nextEmail || "",
      });
    }

    const idx = existingApps.findIndex((a) => a.id === match.id);
    if (idx >= 0) existingApps[idx] = updated as Application;

    return {
      action: "updated",
      application: updated as Application,
      from_status: match.status,
      to_status: nextStatus,
    };
  }

  // Create new application
  const status = normalizeStatus(input.status);
  const appliedDate = input.applied_date || today;
  const lastUpdate = input.last_update || appliedDate;
  const resolvedRole =
    isUnnamedRole(rawRole) && matchedJob ? matchedJob.title : rawRole;
  const notes = [input.notes, input.append_note]
    .map((x) => (x || "").trim())
    .filter(Boolean)
    .join("\n");

  const insertPayload = {
    job_id: input.job_id || matchedJob?.id || null,
    company: input.company.trim(),
    company_key: companyKey(input.company),
    role: resolvedRole,
    req_id: (input.req_id || "").trim() || matchedJob?.req_id || "",
    status,
    applied_date: appliedDate,
    last_update: lastUpdate,
    latest_email: (input.latest_email || "").trim(),
    job_url: (input.job_url || "").trim() || matchedJob?.url || "",
    locations:
      input.locations && input.locations.length
        ? input.locations
        : matchedJob?.locations || [],
    source: input.source || (actor === "agent" ? "agent" : "manual"),
    notes,
  };

  const { data: created, error } = await supabase
    .from("applications")
    .insert(insertPayload)
    .select("*")
    .single();

  if (error) throw error;

  if (actor !== "sheet_import") {
    await supabase.from("application_events").insert({
      application_id: (created as Application).id,
      actor,
      from_status: null,
      to_status: status,
      note:
        input.event_note ||
        notes ||
        `Added application (${status})`,
      email_url: insertPayload.latest_email,
    });
  }

  existingApps.unshift(created as Application);

  return {
    action: "created",
    application: created as Application,
    from_status: null,
    to_status: status,
  };
}

/** Work out what a sheet or CSV would add and change, without saving anything. */
export function planSheetImport(
  existingApps: Application[],
  knownJobs: Pick<
    Job,
    "id" | "company_key" | "title" | "req_id" | "url" | "locations"
  >[],
  rows: ParsedSheetRow[]
) {
  const toInsert: Record<string, any>[] = [];
  const toUpdate: { id: string; patch: Record<string, any> }[] = [];
  let unchanged = 0;

  // Keep an in-memory working copy so duplicate rows inside the same CSV also merge cleanly
  const workingApps: Application[] = [...existingApps];

  for (const row of rows) {
    const match = findMatchingApplication(workingApps, {
      company: row.company,
      role: row.role,
      req_id: row.req_id,
      applied_date: row.applied_date,
      last_update: row.last_update,
      latest_email: row.latest_email,
    });

    const matchedJob = findMatchingJob(
      knownJobs,
      row.company,
      row.role,
      row.req_id
    );

    if (match && !match.id.startsWith("pending-")) {
      const nextRole =
        isUnnamedRole(match.role) && !isUnnamedRole(row.role)
          ? row.role
          : isUnnamedRole(match.role) && matchedJob
            ? matchedJob.title
            : match.role;
      const nextReq = match.req_id || row.req_id || matchedJob?.req_id || "";
      const nextEmail = row.latest_email || match.latest_email || "";
      const nextNotes = row.notes
        ? match.notes && !row.notes.includes(match.notes)
          ? `${match.notes}\n${row.notes}`
          : row.notes
        : match.notes;
      const nextUrl = match.job_url || row.job_url || matchedJob?.url || "";
      const nextJobId = match.job_id || matchedJob?.id || null;

      const useIncomingStatus =
        row.last_update >= (match.last_update || match.applied_date);
      const nextStatus = useIncomingStatus ? row.status : match.status;
      const nextLastUpdate =
        row.last_update > match.last_update
          ? row.last_update
          : match.last_update;

      if (
        nextRole !== match.role ||
        nextReq !== match.req_id ||
        nextEmail !== match.latest_email ||
        nextNotes !== match.notes ||
        nextStatus !== match.status ||
        nextLastUpdate !== match.last_update ||
        nextUrl !== match.job_url
      ) {
        const patch = {
          job_id: nextJobId,
          role: nextRole,
          req_id: nextReq,
          status: nextStatus,
          last_update: nextLastUpdate,
          latest_email: nextEmail,
          job_url: nextUrl,
          notes: nextNotes,
        };
        toUpdate.push({ id: match.id, patch });
        Object.assign(match, patch);
      } else {
        unchanged++;
      }
      continue;
    }

    if (match && match.id.startsWith("pending-")) {
      unchanged++;
      continue;
    }

    const resolvedRole =
      isUnnamedRole(row.role) && matchedJob ? matchedJob.title : row.role;
    const cKey = companyKey(row.company);

    const newRow = {
      job_id: matchedJob?.id || null,
      company: row.company,
      company_key: cKey,
      role: resolvedRole,
      req_id: row.req_id || matchedJob?.req_id || "",
      status: row.status,
      applied_date: row.applied_date,
      last_update: row.last_update,
      latest_email: row.latest_email,
      job_url: row.job_url || matchedJob?.url || "",
      locations: matchedJob?.locations || [],
      source: "sheet",
      notes: row.notes,
    };
    toInsert.push(newRow);
    workingApps.push({
      id: `pending-${toInsert.length}`,
      created_at: "",
      updated_at: "",
      ...newRow,
    });
  }

  return { toInsert, toUpdate, unchanged };
}
