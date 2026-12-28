import { NextResponse } from "next/server";
import { createServerSupabase } from "./server";
import { isSupabaseConfigured } from "./client";

export function isAllowedEmail(email?: string | null): boolean {
  if (!email) return false;
  const allowed = (process.env.ALLOWED_USER_EMAIL || "").trim().toLowerCase();
  if (!allowed) return true;
  return email.trim().toLowerCase() === allowed;
}

export async function requireOwnerSession() {
  if (!isSupabaseConfigured()) {
    return {
      ok: false as const,
      response: NextResponse.json(
        { error: "Supabase environment variables are not configured yet." },
        { status: 503 }
      ),
    };
  }

  const supabase = await createServerSupabase();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user || !isAllowedEmail(user.email)) {
    return {
      ok: false as const,
      response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    };
  }

  // Ensure the workspace_owner RLS lock is claimed by the owner
  await supabase.rpc("claim_workspace_if_unclaimed");

  return { ok: true as const, supabase, user };
}
