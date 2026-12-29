"use client";

import React, { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";
import { Shoot } from "@/components/plant/Plant";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const configured = isSupabaseConfigured();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [mode, setMode] = useState<"code" | "password">("code");
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(
    searchParams.get("error") === "unauthorized"
      ? "This workspace is locked to its owner's account."
      : searchParams.get("error")
  );

  /** Runs one sign-in step and shows whatever went wrong. */
  async function attempt(
    step: () => Promise<{ error: { message: string } | null }>,
    then?: () => void
  ) {
    if (!configured) return;
    setLoading(true);
    setError(null);
    let problem: string | null = null;
    try {
      problem = (await step()).error?.message || null;
    } catch {
      problem = "Can't reach the sign-in server. Check your connection.";
    }
    setLoading(false);
    if (problem) setError(problem);
    else then?.();
  }

  const enter = () => {
    router.push("/");
    router.refresh();
  };

  const sendCode = (e: React.FormEvent) => {
    e.preventDefault();
    attempt(
      () =>
        createClient().auth.signInWithOtp({
          email: email.trim(),
          options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
        }),
      () => setSent(true)
    );
  };

  const checkCode = (e: React.FormEvent) => {
    e.preventDefault();
    attempt(
      () =>
        createClient().auth.verifyOtp({
          email: email.trim(),
          token: code.trim(),
          type: "email",
        }),
      enter
    );
  };

  const checkPassword = (e: React.FormEvent) => {
    e.preventDefault();
    attempt(
      () => createClient().auth.signInWithPassword({ email: email.trim(), password }),
      enter
    );
  };

  const oauth = (provider: "google" | "github") =>
    attempt(() =>
      createClient().auth.signInWithOAuth({
        provider,
        options: { redirectTo: `${window.location.origin}/auth/callback` },
      })
    );

  const emailField = (
    <label className="labelled">
      Email
      <input
        type="email"
        name="email"
        autoComplete="email"
        required
        className="field"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
    </label>
  );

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

        {mode === "password" ? (
          <form onSubmit={checkPassword}>
            {emailField}
            <label className="labelled">
              Password
              <input
                type="password"
                name="password"
                autoComplete="current-password"
                required
                className="field"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            <button type="submit" className="button" disabled={loading || !configured}>
              {loading ? "Signing in" : "Sign in"}
            </button>
          </form>
        ) : sent ? (
          <form onSubmit={checkCode}>
            <p role="status">
              We sent an email to {email.trim()}. Type the 6-digit code from it, or open its link on
              this device.
            </p>
            <label className="labelled">
              Code
              <input
                type="text"
                name="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                autoFocus
                required
                className="field"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </label>
            <button type="submit" className="button" disabled={loading}>
              {loading ? "Signing in" : "Sign in"}
            </button>
            <button
              type="button"
              className="link"
              onClick={() => {
                setSent(false);
                setCode("");
                setError(null);
              }}
            >
              Use a different email
            </button>
          </form>
        ) : (
          <form onSubmit={sendCode}>
            {emailField}
            <button type="submit" className="button" disabled={loading || !configured}>
              {loading ? "Sending" : "Email me a code"}
            </button>
          </form>
        )}

        {error && (
          <p role="alert" className="text-error">
            {error}
          </p>
        )}

        <p className="login-other">
          <button
            type="button"
            className="link"
            onClick={() => {
              setMode(mode === "code" ? "password" : "code");
              setError(null);
            }}
          >
            {mode === "code" ? "Use a password instead" : "Use an email code instead"}
          </button>
        </p>
        <p className="login-other">
          Or continue with{" "}
          <button type="button" className="link" disabled={loading || !configured} onClick={() => oauth("google")}>
            Google
          </button>{" "}
          or{" "}
          <button type="button" className="link" disabled={loading || !configured} onClick={() => oauth("github")}>
            GitHub
          </button>
        </p>
        <p className="login-guest">
          <a className="button quiet" href="/browse">Look around without an account</a>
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
