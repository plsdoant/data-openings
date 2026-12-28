import { NextResponse } from "next/server";
import { requireOwnerSession } from "@/lib/supabase/auth";
import {
  extractGoogleSheetCsvUrl,
  parseSheetApplicationsCsv,
} from "@/lib/csv";
import {
  fetchAllRows,
  findMatchingApplication,
  findMatchingJob,
} from "@/lib/applications";
import type { Application, Job } from "@/lib/types";
import { companyKey, isUnnamedRole } from "@/lib/utils";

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

    const [existingApps, knownJobs] = await Promise.all([
      fetchAllRows<Application>(supabase, "applications", "applied_date", false),
      fetchAllRows<
        Pick<Job, "id" | "company_key" | "title" | "req_id" | "url" | "locations">
      >(supabase, "jobs", "posted_ts", false),
    ]);

    const toInsert: Record<string, any>[] = [];
    const toUpdate: { id: string; patch: Record<string, any> }[] = [];
    let unchanged = 0;

    // Keep an in-memory working copy so duplicate rows inside the same CSV also merge cleanly
    const workingApps: Application[] = [...existingApps];

    for (const row of parsedRows) {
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
