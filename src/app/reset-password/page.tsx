"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";

// Where the "Forgot your password?" email link on /login points. The
// Supabase client reads the recovery token straight out of the URL on
// load (detectSessionInUrl, on by default) and turns it into a real
// session for us — nothing to parse here ourselves. We just wait for
// that to happen, then let the user set a new password the same way the
// account page's "Change password" section already does.
export default function ResetPasswordPage() {
  const router = useRouter();
  const [status, setStatus] = useState<"checking" | "ready" | "invalid">("checking");

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    // A PASSWORD_RECOVERY event fires once Supabase has parsed the link's
    // token and set up the session — covers the normal case of landing
    // here fresh from the emailed link.
    const { data: listener } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") setStatus("ready");
    });

    // Covers a page refresh after that's already happened, or any other
    // case where a session is already present by the time this runs.
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) setStatus("ready");
    });

    // If neither fires fairly quickly, the link was missing, expired, or
    // already used — nothing to recover into.
    const timeout = setTimeout(() => {
      setStatus((current) => (current === "checking" ? "invalid" : current));
    }, 4000);

    return () => {
      listener.subscription.unsubscribe();
      clearTimeout(timeout);
    };
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (newPassword.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Passwords don't match.");
      return;
    }

    setSaving(true);
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    setSaving(false);

    if (error) {
      setError(error.message);
      return;
    }

    setDone(true);
    setTimeout(() => router.replace("/calendar"), 1500);
  }

  return (
    <div className="page" style={{ maxWidth: 360, marginTop: 80 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 4 }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.svg" alt="" width={32} height={32} />
        <h1 style={{ margin: 0 }}>CalenDesk</h1>
      </div>
      <p style={{ color: "#666", marginBottom: 20 }}>Set a new password</p>

      <div className="card">
        {status === "checking" && <p>Checking your reset link…</p>}

        {status === "invalid" && (
          <>
            <p style={{ color: "#666", fontSize: 14, marginTop: 0 }}>
              This reset link is invalid or has expired — reset links only work once and go
              stale after a while.
            </p>
            <button type="button" className="primary" onClick={() => router.replace("/login")}>
              Back to sign in
            </button>
          </>
        )}

        {status === "ready" &&
          (done ? (
            <p style={{ color: "#2a7a2a" }}>Password updated — taking you to the calendar…</p>
          ) : (
            <form onSubmit={handleSubmit}>
              <div className="field">
                <label>New password</label>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                  minLength={6}
                  autoFocus
                />
              </div>
              <div className="field">
                <label>Confirm new password</label>
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  minLength={6}
                />
              </div>
              {error && <p className="error-text">{error}</p>}
              <button type="submit" className="primary" disabled={saving}>
                {saving ? "Saving…" : "Set new password"}
              </button>
            </form>
          ))}
      </div>
    </div>
  );
}
