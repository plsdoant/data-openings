import { NextResponse } from "next/server";
import { createServerSupabase } from "@/lib/supabase/server";
import { isAllowedEmail } from "@/lib/supabase/auth";

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const next = searchParams.get("next") ?? "/";

  // Google or Supabase turned the sign-in down before issuing a code
  const refused = searchParams.get("error_description") ?? searchParams.get("error");
  if (refused) {
    return NextResponse.redirect(`${origin}/login?error=${encodeURIComponent(refused)}`);
  }

  const supabase = await createServerSupabase();

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      return NextResponse.redirect(
        `${origin}/login?error=${encodeURIComponent(error.message)}`
      );
    }
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user || !isAllowedEmail(user.email)) {
    await supabase.auth.signOut();
    return NextResponse.redirect(`${origin}/login?error=unauthorized`);
  }

  await supabase.rpc("claim_workspace_if_unclaimed");
  return NextResponse.redirect(`${origin}${next}`);
}
