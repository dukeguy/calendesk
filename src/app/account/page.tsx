"use client";

import { FormEvent, useState } from "react";
import AuthGuard from "@/components/AuthGuard";
import NavBar from "@/components/NavBar";
import { supabase } from "@/lib/supabaseClient";
import { useCurrentStaff } from "@/lib/useCurrentStaff";

function AccountPageInner() {
  const { staff, loading, refresh } = useCurrentStaff();

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSaved, setPasswordSaved] = useState(false);

  const [pin, setPin] = useState("");
  const [pinError, setPinError] = useState<string | null>(null);
  const [pinSaved, setPinSaved] = useState(false);

  async function handlePasswordSubmit(e: FormEvent) {
    e.preventDefault();
    setPasswordError(null);
    setPasswordSaved(false);

    if (newPassword.length < 6) {
      setPasswordError("Password must be at least 6 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("Passwords don't match.");
      return;
    }

    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) {
      setPasswordError(error.message);
      return;
    }

    setNewPassword("");
    setConfirmPassword("");
    setPasswordSaved(true);
  }

  async function handlePinSubmit(e: FormEvent) {
    e.preventDefault();
    setPinError(null);
    setPinSaved(false);

    if (!staff) return;

    if (!/^[0-9]{4}$/.test(pin)) {
      setPinError("PIN must be exactly 4 digits.");
      return;
    }

    const { error } = await supabase.from("staff").update({ pin }).eq("id", staff.id);
    if (error) {
      setPinError(
        error.message.includes("staff_pin_unique")
          ? "That PIN is already used by another staff member."
          : error.message
      );
      return;
    }

    setPin("");
    setPinSaved(true);
    refresh();
  }

  return (
    <>
      <NavBar />
      <div className="page">
        <h1>My account</h1>

        <div className="card">
          <h3 style={{ marginTop: 0 }}>Change password</h3>
          <form onSubmit={handlePasswordSubmit}>
            <div className="field">
              <label>New password</label>
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
                minLength={6}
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
            {passwordError && <p className="error-text">{passwordError}</p>}
            {passwordSaved && (
              <p style={{ color: "#2a7a2a", fontSize: 14 }}>Password updated.</p>
            )}
            <button type="submit" className="primary">
              Update password
            </button>
          </form>
        </div>

        <div className="card">
          <h3 style={{ marginTop: 0 }}>Change my PIN</h3>
          {loading ? (
            <p>Loading…</p>
          ) : !staff ? (
            <p style={{ color: "#666", fontSize: 14 }}>
              Your login isn't linked to a staff record yet, so there's no PIN to change here —
              ask an admin to link your account on the Staff page first.
            </p>
          ) : (
            <form onSubmit={handlePinSubmit}>
              <p style={{ color: "#666", fontSize: 14, marginTop: 0 }}>
                Current PIN: {staff.pin ?? "not set"}
              </p>
              <div className="field">
                <label>New PIN (4 digits)</label>
                <input
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/[^0-9]/g, "").slice(0, 4))}
                  inputMode="numeric"
                  pattern="[0-9]{4}"
                  maxLength={4}
                  placeholder="e.g. 1234"
                />
              </div>
              {pinError && <p className="error-text">{pinError}</p>}
              {pinSaved && <p style={{ color: "#2a7a2a", fontSize: 14 }}>PIN updated.</p>}
              <button type="submit" className="primary">
                Update PIN
              </button>
            </form>
          )}
        </div>
      </div>
    </>
  );
}

export default function AccountPage() {
  return (
    <AuthGuard>
      <AccountPageInner />
    </AuthGuard>
  );
}
