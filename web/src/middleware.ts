import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isAllowedEmail } from "@/lib/supabase/auth";
import { cleanSupabaseUrl } from "@/lib/supabase/client";

// Vercel also serves Web Analytics from a path unique to the project, to get
// past content blockers, and names it in this build-time variable.
const analyticsPaths: string[] = (() => {
  try {
    const config = JSON.parse(
      process.env.NEXT_PUBLIC_VERCEL_OBSERVABILITY_CLIENT_CONFIG || "{}"
    );
    return Object.values(config.analytics ?? {})
      .filter((v): v is string => typeof v === "string")
      .map((v) => (v.startsWith("/") ? v : `/${v}`));
  } catch {
    return [];
  }
})();

export async function middleware(request: NextRequest) {
  const supabaseUrl = cleanSupabaseUrl(process.env.NEXT_PUBLIC_SUPABASE_URL);
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

  // Allow setup screen to render cleanly if env vars aren't configured yet
  if (!supabaseUrl || !supabaseAnonKey) {
    return NextResponse.next();
  }

  const pathname = request.nextUrl.pathname;

  // Agent API authenticates with its own AGENT_API_KEY bearer token, and
  // /api/browse serves nothing but the public listings
  if (pathname.startsWith("/api/agent") || pathname === "/api/browse") {
    return NextResponse.next();
  }

  // Visitors are counted whether or not they're signed in
  if (analyticsPaths.includes(pathname)) {
    return NextResponse.next();
  }

  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(
        cookiesToSet: { name: string; value: string; options?: Record<string, any> }[]
      ) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value)
        );
        supabaseResponse = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options)
        );
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const isAuthPage =
    pathname.startsWith("/login") || pathname.startsWith("/auth/");
  const isGuestPage = pathname === "/browse";

  if (!user) {
    if (isAuthPage || isGuestPage) return supabaseResponse;
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }

  if (!isAllowedEmail(user.email)) {
    if (isGuestPage) return supabaseResponse;
    await supabase.auth.signOut();
    if (pathname.startsWith("/api/")) {
      return NextResponse.json(
        { error: "Forbidden: unauthorized workspace user" },
        { status: 403 }
      );
    }
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("error", "unauthorized");
    return NextResponse.redirect(url);
  }

  if (pathname === "/login" || isGuestPage) {
    const url = request.nextUrl.clone();
    url.pathname = "/";
    return NextResponse.redirect(url);
  }

  return supabaseResponse;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|_vercel/|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
