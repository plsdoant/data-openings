import { NextResponse } from "next/server";
import { requireOwnerSession } from "@/lib/supabase/auth";
import {
  extractGoogleSheetCsvUrl,
  parseSheetApplicationsCsv,
} from "@/lib/csv";
import { fetchAllRows, planSheetImport } from "@/lib/applications";
import type { Application, Job } from "@/lib/types";

export async function POST(request: Request) {
  const session = await requireOwnerSession();
  if (!session.ok) return session.response;
  const { supabase } = session;

  try {
    const body = await request.json();
    let csvText = typeof body.csvText === "string" ? body.csvText : "";

    if (!csvText && body.sheetUrl) {
      const exportUrl = extractGoogleSheetCsvUrl(body.sheetUrl);
      if (!exportUrl) {
        return NextResponse.json(
          { error: "Invalid Google Sheets link or ID." },
          { status: 400 }
        );
      }
      const res = await fetch(exportUrl, {
        headers: { "User-Agent": "Mozilla/5.0 (DataOpeningsImporter)" },
        cache: "no-store",
      });
      if (!res.ok) {
        return NextResponse.json(
          {
            error: `Could not fetch Google Sheet (HTTP ${res.status}). Make sure link sharing is set to "Anyone with the link can view", or upload a CSV export.`,
          },
          { status: 400 }
        );
      }
      const ct = res.headers.get("content-type") || "";
      if (ct.includes("text/html")) {
        return NextResponse.json(
          {
            error:
              'Google Sheet requires sign-in. Set sharing to "Anyone with the link can view" or download it as CSV and upload the file.',
          },
          { status: 400 }
        );
      }
      csvText = await res.text();
    }

    if (!csvText.trim()) {
      return NextResponse.json(
        { error: "Provide either a Google Sheet URL or CSV content." },
        { status: 400 }
      );
    }

    const parsedRows = parseSheetApplicationsCsv(csvText);
    if (!parsedRows.length) {
      return NextResponse.json(
        { error: "No application rows found in CSV." },
        { status: 400 }
      );
    }

    const [existingApps, savedJobs] = await Promise.all([
      fetchAllRows<Application>(supabase, "applications", "applied_date", false),
      fetchAllRows<
        Pick<Job, "id" | "company_key" | "title" | "req_id" | "url" | "locations" | "merged_into">
      >(supabase, "jobs", "posted_ts", false),
    ]);
    // A merged copy's id is retired; link to the job it became.
    const knownJobs = savedJobs.filter((j) => !j.merged_into);

    const { toInsert, toUpdate, unchanged } = planSheetImport(
      existingApps,
      knownJobs,
      parsedRows
    );

    // Batch insert in chunks of 200
    for (let i = 0; i < toInsert.length; i += 200) {
      const chunk = toInsert.slice(i, i + 200);
      const { error } = await supabase.from("applications").insert(chunk);
      if (error) throw error;
    }

    // Apply updates in small parallel batches
    for (let i = 0; i < toUpdate.length; i += 20) {
      const chunk = toUpdate.slice(i, i + 20);
      await Promise.all(
        chunk.map(({ id, patch }) =>
          supabase.from("applications").update(patch).eq("id", id)
        )
      );
    }

    return NextResponse.json({
      ok: true,
      total: parsedRows.length,
      imported: toInsert.length,
      updated: toUpdate.length,
      unchanged,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Sheet import failed" },
      { status: 500 }
    );
  }
}
