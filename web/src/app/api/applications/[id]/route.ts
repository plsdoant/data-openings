import { NextResponse } from "next/server";
import { requireOwnerSession } from "@/lib/supabase/auth";
import type { Application, ApplicationEvent } from "@/lib/types";
import { companyKey, normalizeStatus, todayISO } from "@/lib/utils";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const session = await requireOwnerSession();
  if (!session.ok) return session.response;
  const { id } = await context.params;

  const { data, error } = await session.supabase
    .from("application_events")
    .select("*")
    .eq("application_id", id)
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ events: (data || []) as ApplicationEvent[] });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const session = await requireOwnerSession();
  if (!session.ok) return session.response;
  const { supabase } = session;
  const { id } = await context.params;

  try {
    const body = await request.json();
    const { data: current, error: loadErr } = await supabase
      .from("applications")
      .select("*")
      .eq("id", id)
      .single();

    if (loadErr || !current) {
      return NextResponse.json(
        { error: "Application not found" },
        { status: 404 }
      );
    }

    const prev = current as Application;
    const patch: Record<string, any> = {};

    if (typeof body.company === "string" && body.company.trim()) {
      patch.company = body.company.trim();
      patch.company_key = companyKey(patch.company);
    }
    if (typeof body.role === "string" && body.role.trim()) {
      patch.role = body.role.trim();
    }
    if (typeof body.req_id === "string") patch.req_id = body.req_id.trim();
    if (typeof body.applied_date === "string" && body.applied_date)
      patch.applied_date = body.applied_date;
    if (typeof body.last_update === "string" && body.last_update)
      patch.last_update = body.last_update;
    if (typeof body.latest_email === "string")
      patch.latest_email = body.latest_email.trim();
    if (typeof body.job_url === "string") patch.job_url = body.job_url.trim();
    if (typeof body.notes === "string") patch.notes = body.notes;
    if (Array.isArray(body.locations)) patch.locations = body.locations;

    let nextStatus = prev.status;
    if (typeof body.status === "string") {
      nextStatus = normalizeStatus(body.status);
      patch.status = nextStatus;
      if (nextStatus !== prev.status && !body.last_update) {
        patch.last_update = todayISO();
      }
    }

    const { data: updated, error } = await supabase
      .from("applications")
      .update(patch)
      .eq("id", id)
      .select("*")
      .single();

    if (error) throw error;

    if (nextStatus !== prev.status || body.event_note) {
      await supabase.from("application_events").insert({
        application_id: id,
        actor: "manual",
        from_status: prev.status,
        to_status: nextStatus,
        note:
          body.event_note ||
          (nextStatus !== prev.status
            ? `Moved from ${prev.status} to ${nextStatus}`
            : "Updated details"),
        email_url: patch.latest_email ?? prev.latest_email,
      });
    }

    return NextResponse.json({ application: updated as Application });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to update application" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const session = await requireOwnerSession();
  if (!session.ok) return session.response;
  const { id } = await context.params;

  const { error } = await session.supabase
    .from("applications")
    .delete()
    .eq("id", id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
