"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";
import { Shoot } from "@/components/plant/Plant";

function LoginForm() {
  const searchParams = useSearchParams();
  const configured = isSupabaseConfigured();

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(
    searchParams.get("error") === "unauthorized"
      ? "This workspace is locked to its owner's account."
      : searchParams.get("error")
  );

  // Pressing Back from Google can restore this page with the button still busy
  useEffect(() => {
    const wake = (e: PageTransitionEvent) => e.persisted && setLoading(false);
    window.addEventListener("pageshow", wake);
    return () => window.removeEventListener("pageshow", wake);
  }, []);

  /** Leaves for Google, which sends the browser back to /auth/callback. */
  async function signIn() {
    setLoading(true);
    setError(null);
    let problem: string | null = null;
    try {
      const { error } = await createClient().auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}/auth/callback`,
          // Always offer the account list, so a wrong account can be swapped
          queryParams: { prompt: "select_account" },
        },
      });
      problem = error?.message || null;
    } catch {
      problem = "Can't reach the sign-in server. Check your connection.";
    }
    // On success the page is on its way out, so the button stays busy
    if (problem) {
      setError(problem);
      setLoading(false);
    }
  }

  return (
    <main className="login">
      <div className="login-form">
        <h1>Data Openings</h1>
        <p>Sign in to your workspace.</p>

        {!configured && (
          <p>
            Signing in isn&apos;t set up yet. Add <code>NEXT_PUBLIC_SUPABASE_URL</code> and{" "}
            <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code> to <code>web/.env.local</code> or to Vercel.
          </p>
        )}

        <button type="button" className="button" disabled={loading || !configured} onClick={signIn}>
          {loading ? "Opening Google" : "Continue with Google"}
        </button>

        {error && (
          <p role="alert" className="text-error">
            {error}
          </p>
        )}

        <p className="login-guest">
          <a className="button quiet" href="/browse">View as guest</a>
        </p>
        <p className="login-other text-muted">What you save and track stays in your browser.</p>
      </div>
      <div className="login-shoot">
        <Shoot height={170} left={150} right={1400} />
      </div>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}
