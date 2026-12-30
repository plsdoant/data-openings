import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { createAdminSupabase, isAdminConfigured } from "@/lib/supabase/admin";
import {
  fetchAllRows,
  upsertSmartApplication,
  type UpsertApplicationInput,
} from "@/lib/applications";
import type { Application, Job } from "@/lib/types";
import { companyKey } from "@/lib/utils";

function verifyAgentKey(request: Request): boolean {
  const expected = (process.env.AGENT_API_KEY || "").trim();
  if (!expected) return false;

  const authHeader = request.headers.get("authorization") || "";
  const bearer = authHeader.toLowerCase().startsWith("bearer ")
    ? authHeader.slice(7).trim()
    : "";
  const token = bearer || (request.headers.get("x-agent-key") || "").trim();
  if (!token) return false;

  const a = Buffer.from(token);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * GET /api/agent/applications
 * Query params:
 *   - status=active (excludes Rejected, Withdrawn, No response) or specific status
 *   - company=Stripe (filters by normalized company key)
 *   - since=2026-10-01 (filters applied_date or last_update >= since)
 */
export async function GET(request: Request) {
  if (!isAdminConfigured()) {
    return NextResponse.json(
      { error: "Supabase service role is not configured on the server." },
      { status: 503 }
    );
  }
  if (!verifyAgentKey(request)) {
    return NextResponse.json(
      { error: "Unauthorized: invalid or missing AGENT_API_KEY" },
      { status: 401 }
    );
  }

  try {
    const { searchParams } = new URL(request.url);
    const statusFilter = (searchParams.get("status") || "").trim();
    const companyFilter = (searchParams.get("company") || "").trim();
    const sinceFilter = (searchParams.get("since") || "").trim();

    const supabase = createAdminSupabase();
    let apps = await fetchAllRows<Application>(
      supabase,
      "applications",
      "last_update",
      false
    );

    if (statusFilter.toLowerCase() === "active") {
      apps = apps.filter(
        (a) => !["Rejected", "Withdrawn", "No response"].includes(a.status)
      );
    } else if (statusFilter) {
      apps = apps.filter(
        (a) => a.status.toLowerCase() === statusFilter.toLowerCase()
      );
    }

    if (companyFilter) {
      const ck = companyKey(companyFilter);
      apps = apps.filter((a) => a.company_key === ck);
    }

    if (sinceFilter) {
      apps = apps.filter(
        (a) => a.last_update >= sinceFilter || a.applied_date >= sinceFilter
      );
    }

    return NextResponse.json({
      count: apps.length,
      applications: apps.map((a) => ({
        id: a.id,
        company: a.company,
        role: a.role,
        req_id: a.req_id,
        status: a.status,
        applied_date: a.applied_date,
        last_update: a.last_update,
        latest_email: a.latest_email,
        notes: a.notes,
        job_url: a.job_url,
      })),
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to list applications" },
      { status: 500 }
    );
  }
}

/**
 * POST /api/agent/applications
 * Body: either a single update object or { updates: [ ... ] }
 * Fields per update:
 *   - id? (UUID from GET /api/agent/applications)
 *   - company (required if id omitted)
 *   - role? (e.g. "Data Analyst Intern" or "(role not named in email)")
 *   - req_id? (e.g. "R000699579")
 *   - status? ("Waiting response" | "Assessment" | "Interviewing" | "Offer" | "Rejected" | "No response" | "Withdrawn")
 *   - applied_date? ("YYYY-MM-DD")
 *   - last_update? ("YYYY-MM-DD")
 *   - latest_email? ("https://mail.google.com/mail/...")
 *   - notes? (replaces notes) or append_note? (appends to existing notes)
 *   - event_note? (short timeline summary, e.g. "HackerRank assessment invite received")
 */
export async function POST(request: Request) {
  if (!isAdminConfigured()) {
    return NextResponse.json(
      { error: "Supabase service role is not configured on the server." },
      { status: 503 }
    );
  }
  if (!verifyAgentKey(request)) {
    return NextResponse.json(
      { error: "Unauthorized: invalid or missing AGENT_API_KEY" },
      { status: 401 }
    );
  }

  try {
    const body = await request.json();
    const items: UpsertApplicationInput[] = Array.isArray(body)
      ? body
      : Array.isArray(body.updates)
        ? body.updates
        : [body];

    if (!items.length) {
      return NextResponse.json(
        { error: "Provide at least one application update." },
        { status: 400 }
      );
    }

    const supabase = createAdminSupabase();
    const [existingApps, savedJobs] = await Promise.all([
      fetchAllRows<Application>(supabase, "applications", "applied_date", false),
      fetchAllRows<
        Pick<Job, "id" | "company_key" | "title" | "req_id" | "url" | "locations" | "merged_into">
      >(supabase, "jobs", "posted_ts", false),
    ]);
    // A merged copy's id is retired; link to the job it became.
    const knownJobs = savedJobs.filter((j) => !j.merged_into);

    const results = [];
    let created = 0;
    let updated = 0;
    let unchanged = 0;

    for (const raw of items) {
      let company = (raw.company || "").trim();
      if (!company && raw.id) {
        const byId = existingApps.find((a) => a.id === raw.id);
        if (byId) company = byId.company;
      }
      if (!company) {
        results.push({ error: "Missing company name and unknown id", input: raw });
        continue;
      }

      const res = await upsertSmartApplication(
        supabase,
        existingApps,
        knownJobs,
        {
          ...raw,
          company,
          actor: "agent",
        }
      );

      if (res.action === "created") created++;
      else if (res.action === "updated") updated++;
      else unchanged++;

      results.push({
        action: res.action,
        id: res.application.id,
        company: res.application.company,
        role: res.application.role,
        req_id: res.application.req_id,
        from_status: res.from_status,
        to_status: res.to_status,
        last_update: res.application.last_update,
      });
    }

    return NextResponse.json({
      ok: true,
      summary: { created, updated, unchanged },
      results,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Agent update failed" },
      { status: 500 }
    );
  }
}
