import { NextResponse } from "next/server";
import { requireOwnerSession } from "@/lib/supabase/auth";
import { companyKey } from "@/lib/utils";
import type { CompanyRule } from "@/lib/types";

export async function POST(request: Request) {
  const session = await requireOwnerSession();
  if (!session.ok) return session.response;

  try {
    const body = await request.json();
    const companyName = (body.company_name || "").trim();
    const rule = body.rule;
    const notes = typeof body.notes === "string" ? body.notes.trim() : "";

    if (!companyName || (rule !== "prefer" && rule !== "hide")) {
      return NextResponse.json(
        { error: "company_name and rule ('prefer' | 'hide') are required" },
        { status: 400 }
      );
    }

    const key = body.company_key || companyKey(companyName);
    const { data, error } = await session.supabase
      .from("company_rules")
      .upsert(
        {
          company_key: key,
          company_name: companyName,
          rule,
          notes,
        },
        { onConflict: "company_key" }
      )
      .select("*")
      .single();

    if (error) throw error;
    return NextResponse.json({ rule: data as CompanyRule });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to save company rule" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  const session = await requireOwnerSession();
  if (!session.ok) return session.response;

  const { searchParams } = new URL(request.url);
  const key = searchParams.get("company_key");
  if (!key) {
    return NextResponse.json(
      { error: "company_key query param is required" },
      { status: 400 }
    );
  }

  const { error } = await session.supabase
    .from("company_rules")
    .delete()
    .eq("company_key", key);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
