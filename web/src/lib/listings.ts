import fs from "node:fs/promises";
import path from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Job, WatcherPollMeta } from "./types";
import { companyKey } from "./utils";

export interface Listings {
  jobs: Job[];
  pollMeta: WatcherPollMeta | null;
  companiesPolled: string[];
}

/** docs/jobs.json, for running the site before Supabase is set up. */
export async function localListings(): Promise<Listings> {
  try {
    const file = path.resolve(process.cwd(), "..", "docs", "jobs.json");
    const raw = JSON.parse(await fs.readFile(file, "utf-8"));
    const jobs: Job[] = (raw.jobs || []).map((j: any) => ({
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
    return {
      jobs,
      pollMeta: {
        generated_at: raw.generated_at || 0,
        scanned: raw.scanned || {},
        active_jobs: jobs.length,
      },
      companiesPolled: raw.companies_polled || [],
    };
  } catch {
    return { jobs: [], pollMeta: null, companiesPolled: [] };
  }
}

/** The only job columns anyone may see without signing in. */
const PUBLIC_COLUMNS =
  "id,req_id,title,company,company_key,locations,terms,url,posted_ts,updated_ts,first_seen_ts,last_seen_ts,source,board,category,sponsorship,degrees,company_url,details,is_active";
/** Added by 002_job_records.sql. */
const RECORD_COLUMNS = ",reposted_ts,openings";
const NO_SUCH_COLUMN = "42703";
const PAGE = 1000;

/** The listings and nothing else. This runs with the service key, which skips
    row level security, so never read another table here. */
export async function publicListings(admin: SupabaseClient): Promise<Listings> {
  const jobs: Job[] = [];
  let columns = PUBLIC_COLUMNS + RECORD_COLUMNS;
  for (;;) {
    const { data, error } = await admin
      .from("jobs")
      .select(columns)
      .eq("is_active", true)
      .order("posted_ts", { ascending: false })
      .order("id")
      .range(jobs.length, jobs.length + PAGE - 1);
    if (error?.code === NO_SUCH_COLUMN && columns !== PUBLIC_COLUMNS) {
      columns = PUBLIC_COLUMNS;
      continue;
    }
    if (error) throw error;
    const rows = data || [];
    for (const row of rows)
      jobs.push({ ...(row as unknown as Job), dedupe_key: null, seen_keys: [] });
    if (rows.length < PAGE) break;
  }

  const { data: meta, error } = await admin
    .from("watcher_meta")
    .select("key,value")
    .in("key", ["last_poll", "companies_polled"]);
  if (error) throw error;
  const value = (key: string) => meta?.find((m) => m.key === key)?.value;
  const poll = value("last_poll");
  return {
    jobs,
    pollMeta: poll
      ? { generated_at: poll.generated_at || 0, scanned: poll.scanned || {}, active_jobs: jobs.length }
      : null,
    companiesPolled: value("companies_polled")?.companies || [],
  };
}
