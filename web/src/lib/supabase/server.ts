import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { cleanSupabaseUrl } from "./client";

export async function createServerSupabase() {
  const cookieStore = await cookies();

  return createServerClient(
    cleanSupabaseUrl(process.env.NEXT_PUBLIC_SUPABASE_URL),
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!.trim(),
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(
          cookiesToSet: {
            name: string;
            value: string;
            options?: Record<string, any>;
          }[]
        ) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            );
          } catch {
            // Ignored when called from a Server Component render
          }
        },
      },
    }
  );
}
