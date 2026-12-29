import { NextResponse } from "next/server";
import { requireOwnerSession } from "@/lib/supabase/auth";
import { isSupabaseConfigured } from "@/lib/supabase/client";
import { fetchAllRows } from "@/lib/applications";
import { localListings } from "@/lib/listings";
import type {
  Application,
  CompanyRule,
  DismissedJob,
  Job,
  WatcherPollMeta,
} from "@/lib/types";

export async function GET() {
  // Local read-only preview fallback before Supabase credentials are configured
  if (!isSupabaseConfigured()) {
    return NextResponse.json({
      configured: false,
      userEmail: null,
      applications: [] as Application[],
      companyRules: [] as CompanyRule[],
      dismissedJobs: [] as DismissedJob[],
      ...(await localListings()),
    });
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
