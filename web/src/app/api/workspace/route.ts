import { NextResponse } from "next/server";
import fs from "node:fs/promises";
import path from "node:path";
import { requireOwnerSession } from "@/lib/supabase/auth";
import { isSupabaseConfigured } from "@/lib/supabase/client";
import { fetchAllRows } from "@/lib/applications";
import type {
  Application,
  CompanyRule,
  DismissedJob,
  Job,
  WatcherPollMeta,
} from "@/lib/types";
import { companyKey } from "@/lib/utils";

export async function GET() {
  // Local read-only preview fallback before Supabase credentials are configured
  if (!isSupabaseConfigured()) {
    try {
      const localJsonPath = path.resolve(process.cwd(), "..", "docs", "jobs.json");
      const raw = JSON.parse(await fs.readFile(localJsonPath, "utf-8"));
      const previewJobs: Job[] = (raw.jobs || []).map((j: any) => ({
        id: j.id,
        dedupe_key: null,
        req_id: null,
        title: j.title,
        company: j.company,
        company_key: companyKey(j.company),
        locations: j.locations || [],
        terms: j.terms || [],
        url: j.url,
        posted_ts: j.posted || 0,
        updated_ts: j.updated || 0,
        first_seen_ts: j.first_seen || 0,
        last_seen_ts: raw.generated_at || 0,
        source: j.source,
        board: j.board || null,
        category: j.category || null,
        sponsorship: j.sponsorship || null,
        degrees: j.degrees || [],
        company_url: j.company_url || null,
        details: j.details || null,
        seen_keys: [],
        is_active: true,
      }));
      return NextResponse.json({
        configured: false,
        userEmail: null,
        jobs: previewJobs,
        applications: [] as Application[],
        companyRules: [] as CompanyRule[],
        dismissedJobs: [] as DismissedJob[],
        pollMeta: {
          generated_at: raw.generated_at || 0,
          scanned: raw.scanned || {},
          active_jobs: previewJobs.length,
        } satisfies WatcherPollMeta,
        companiesPolled: (raw.companies_polled || []) as string[],
      });
    } catch {
      return NextResponse.json({
        configured: false,
        userEmail: null,
        jobs: [],
        applications: [],
        companyRules: [],
        dismissedJobs: [],
        pollMeta: null,
        companiesPolled: [],
      });
    }
  }

  const session = await requireOwnerSession();
  if (!session.ok) return session.response;
  const { supabase, user } = session;

  try {
    const [jobs, applications, rulesRes, dismissedRes, metaRes] =
      await Promise.all([
        fetchAllRows<Job>(supabase, "jobs", "posted_ts", false, (q) =>
          q.eq("is_active", true)
        ),
        fetchAllRows<Application>(
          supabase,
          "applications",
          "applied_date",
          false
        ),
        supabase
          .from("company_rules")
          .select("*")
          .order("company_name", { ascending: true }),
        supabase
          .from("dismissed_jobs")
          .select("*")
          .order("dismissed_at", { ascending: false }),
        supabase
          .from("watcher_meta")
          .select("key,value")
          .in("key", ["last_poll", "companies_polled"]),
      ]);

    const metaMap = new Map<string, any>();
    for (const m of metaRes.data || []) {
      metaMap.set(m.key, m.value);
    }

    return NextResponse.json({
      configured: true,
      userEmail: user.email,
      jobs,
      applications,
      companyRules: (rulesRes.data || []) as CompanyRule[],
      dismissedJobs: (dismissedRes.data || []) as DismissedJob[],
      pollMeta: (metaMap.get("last_poll") || null) as WatcherPollMeta | null,
      companiesPolled: (metaMap.get("companies_polled")?.companies ||
        []) as string[],
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to load workspace" },
      { status: 500 }
    );
  }
}
