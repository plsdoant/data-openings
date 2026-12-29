import { NextResponse } from "next/server";
import { localListings, publicListings } from "@/lib/listings";
import { createAdminSupabase, isAdminConfigured } from "@/lib/supabase/admin";
import { isSupabaseConfigured } from "@/lib/supabase/client";

export const dynamic = "force-dynamic";

/** The listings, for people looking around without an account. */
export async function GET() {
  if (!isSupabaseConfigured()) return NextResponse.json(await localListings());
  if (!isAdminConfigured()) {
    return NextResponse.json(
      { error: "Looking around without an account isn't set up on this site yet." },
      { status: 503 }
    );
  }
  try {
    return NextResponse.json(await publicListings(createAdminSupabase()), {
      // Shared by every visitor, so a crowd costs one read every few minutes.
      headers: { "Cache-Control": "public, max-age=0, s-maxage=300, stale-while-revalidate=600" },
    });
  } catch (err) {
    console.error("browse:", err);
    return NextResponse.json({ error: "The listings didn't load." }, { status: 500 });
  }
}
