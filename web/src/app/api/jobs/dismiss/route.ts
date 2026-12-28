import { NextResponse } from "next/server";
import { requireOwnerSession } from "@/lib/supabase/auth";
import type { DismissedJob } from "@/lib/types";

export async function POST(request: Request) {
  const session = await requireOwnerSession();
  if (!session.ok) return session.response;

  const body = await request.json();
  if (!body.job_id) {
    return NextResponse.json({ error: "job_id is required" }, { status: 400 });
  }

  const { data, error } = await session.supabase
    .from("dismissed_jobs")
    .upsert(
      {
        job_id: body.job_id,
        company: body.company || null,
        title: body.title || null,
        dismissed_at: new Date().toISOString(),
      },
      { onConflict: "job_id" }
    )
    .select("*")
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ dismissed: data as DismissedJob });
}

export async function DELETE(request: Request) {
  const session = await requireOwnerSession();
  if (!session.ok) return session.response;

  const { searchParams } = new URL(request.url);
  const jobId = searchParams.get("job_id");
  if (!jobId) {
    return NextResponse.json({ error: "job_id is required" }, { status: 400 });
  }

  const { error } = await session.supabase
    .from("dismissed_jobs")
    .delete()
    .eq("job_id", jobId);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
