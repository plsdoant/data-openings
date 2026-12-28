import { createBrowserClient } from "@supabase/ssr";

export function cleanSupabaseUrl(raw?: string | null): string {
  return (raw || "")
    .trim()
    .replace(/\/+$/, "")
    .replace(/\/(?:rest|auth|storage)\/v1$/i, "");
}

export function isSupabaseConfigured(): boolean {
  return Boolean(
    cleanSupabaseUrl(process.env.NEXT_PUBLIC_SUPABASE_URL) &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );
}

export function createClient() {
  return createBrowserClient(
    cleanSupabaseUrl(process.env.NEXT_PUBLIC_SUPABASE_URL),
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!.trim()
  );
}
