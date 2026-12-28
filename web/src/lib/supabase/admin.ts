import { createClient } from "@supabase/supabase-js";
import { cleanSupabaseUrl } from "./client";

export function isAdminConfigured(): boolean {
  return Boolean(
    cleanSupabaseUrl(process.env.NEXT_PUBLIC_SUPABASE_URL) &&
      process.env.SUPABASE_SERVICE_ROLE_KEY
  );
}

export function createAdminSupabase() {
  if (!isAdminConfigured()) {
    throw new Error(
      "NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be configured."
    );
  }
  return createClient(
    cleanSupabaseUrl(process.env.NEXT_PUBLIC_SUPABASE_URL),
    process.env.SUPABASE_SERVICE_ROLE_KEY!.trim(),
    {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    }
  );
}
