"use client";

import { FormEvent, useState } from "react";
import { supabase, Staff } from "@/lib/supabaseClient";

/**
 * A kiosk device has no personal login, so before any save goes through, a
 * real staff member confirms it with their own 4-digit PIN. The matched
 * staff member is passed back to the caller (so the save can be logged
 * against them in kiosk_action_log).
 */
export default function PinConfirmModal({
  onConfirm,
  onCancel,
}: {
  onConfirm: (staff: Staff) => void;
  onCancel: () => void;
}) {
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!/^[0-9]{4}$/.test(pin)) {
      setError("Enter a 4-digit PIN.");
      return;
    }

    setChecking(true);
    const { data, error: queryError } = await supabase
      .from("staff")
      .select("*")
      .eq("pin", pin)
      .maybeSingle();
    setChecking(false);

    if (queryError) {
      setError(queryError.message);
      return;
    }
    if (!data) {
      setError("That PIN doesn't match any staff member.");
      return;
    }

    onConfirm(data);
  }

  return (
    <div className="modal-backdrop" onClick={onCancel}>
      <div className="modal-box" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 320 }}>
        <div className="modal-header">
          <h3 style={{ margin: 0 }}>Confirm with your PIN</h3>
          <button type="button" className="modal-close" onClick={onCancel} aria-label="Close">
            ×
          </button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="field">
            <label>Your 4-digit PIN</label>
            <input
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/[^0-9]/g, "").slice(0, 4))}
              inputMode="numeric"
              pattern="[0-9]{4}"
              maxLength={4}
              autoFocus
              placeholder="••••"
            />
          </div>
          {error && <p className="error-text">{error}</p>}
          <div style={{ display: "flex", gap: 10 }}>
            <button type="submit" className="primary" disabled={checking}>
              {checking ? "Checking…" : "Confirm"}
            </button>
            <button type="button" onClick={onCancel}>
              Cancel
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
