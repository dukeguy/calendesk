"use client";

import { useState, FormEvent } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Toggles the form between "sign in" and "send me a reset link" — same
  // card, same email field, so there's no separate page to build or link
  // to just for this.
  const [mode, setMode] = useState<"signin" | "forgot">("signin");
  const [resetSent, setResetSent] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    const { error } = await supabase.auth.signInWithPassword({ email, password });

    setLoading(false);

    if (error) {
      setError(error.message);
      return;
    }

    router.replace("/calendar");
  }

  async function handleResetRequest(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password`,
    });

    setLoading(false);

    // Supabase returns success here whether or not that email has an
    // account — don't let the message confirm/deny an email exists.
    if (error) {
      setError(error.message);
      return;
    }
    setResetSent(true);
  }

  function switchMode(next: "signin" | "forgot") {
    setMode(next);
    setError(null);
    setResetSent(false);
  }

  return (
    <div className="page" style={{ maxWidth: 360, marginTop: 80 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 4 }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.svg" alt="" width={32} height={32} />
        <h1 style={{ margin: 0 }}>CalenDesk</h1>
      </div>
      <p style={{ color: "#666", marginBottom: 20 }}>Staff sign in</p>

      {mode === "signin" ? (
        <form onSubmit={handleSubmit} className="card">
          <div className="field">
            <label htmlFor="email">Email</label>
            <input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>

          <div className="field">
            <label htmlFor="password">Password</label>
            <input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>

          {error && <p className="error-text">{error}</p>}

          <button type="submit" className="primary" disabled={loading}>
            {loading ? "Signing in…" : "Sign in"}
          </button>

          <button
            type="button"
            onClick={() => switchMode("forgot")}
            style={{
              background: "none",
              border: "none",
              color: "var(--accent)",
              fontSize: 13,
              padding: "10px 0 0",
              cursor: "pointer",
              textAlign: "left",
            }}
          >
            Forgot your password?
          </button>
        </form>
      ) : (
        <form onSubmit={handleResetRequest} className="card">
          <p style={{ color: "#666", fontSize: 14, marginTop: 0 }}>
            Enter the email your account uses and we&apos;ll send a link to set a new password.
          </p>
          <div className="field">
            <label htmlFor="reset-email">Email</label>
            <input
              id="reset-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>

          {error && <p className="error-text">{error}</p>}
          {resetSent && (
            <p style={{ color: "#2a7a2a", fontSize: 14 }}>
              If that email has an account, a reset link is on its way — check your inbox (and
              spam folder).
            </p>
          )}

          <button type="submit" className="primary" disabled={loading}>
            {loading ? "Sending…" : "Send reset link"}
          </button>

          <button
            type="button"
            onClick={() => switchMode("signin")}
            style={{
              background: "none",
              border: "none",
              color: "var(--accent)",
              fontSize: 13,
              padding: "10px 0 0",
              cursor: "pointer",
              textAlign: "left",
            }}
          >
            Back to sign in
          </button>
        </form>
      )}

      <p style={{ fontSize: 13, color: "#888" }}>
        Staff accounts are created in the Supabase dashboard (Authentication &gt; Users),
        not here.
      </p>
    </div>
  );
}
