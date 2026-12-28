import { NextResponse } from "next/server";
import { requireOwnerSession } from "@/lib/supabase/auth";
import {
  fetchAllRows,
  upsertSmartApplication,
  type UpsertApplicationInput,
} from "@/lib/applications";
import type { Application, Job } from "@/lib/types";

export async function GET() {
  const session = await requireOwnerSession();
  if (!session.ok) return session.response;

  try {
    const applications = await fetchAllRows<Application>(
      session.supabase,
      "applications",
      "applied_date",
      false
    );
    return NextResponse.json({ applications });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to load applications" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const session = await requireOwnerSession();
  if (!session.ok) return session.response;
  const { supabase } = session;

  try {
    const body = (await request.json()) as UpsertApplicationInput;
    if (!body.company || !body.company.trim()) {
      return NextResponse.json(
        { error: "Company name is required." },
        { status: 400 }
      );
    }

    const [existingApps, activeJobs] = await Promise.all([
      fetchAllRows<Application>(supabase, "applications", "applied_date", false),
      fetchAllRows<
        Pick<Job, "id" | "company_key" | "title" | "req_id" | "url" | "locations">
      >(supabase, "jobs", "posted_ts", false, (q) => q.eq("is_active", true)),
    ]);

    const result = await upsertSmartApplication(
      supabase,
      existingApps,
      activeJobs,
      { ...body, actor: "manual" }
    );

    return NextResponse.json(result);
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to save application" },
      { status: 500 }
    );
  }
}
