"use client";

import { supabase } from "@/lib/supabaseClient";

/** Calls the retry-sms-reminder API route to (re-)send one appointment's
 * 24-hour reminder SMS on demand, bypassing the cron's 24h-48h window —
 * used by the Admin page's "Failed SMS reminders" panel. Returns an error
 * string on failure (shown inline next to the row), or null on success. */
export async function retrySmsReminder(appointmentId: string): Promise<string | null> {
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return "Not signed in.";

    const res = await fetch("/api/admin/retry-sms-reminder", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ appointmentId }),
    });

    if (res.ok) return null;

    const body = await res.json().catch(() => null);
    return (body && typeof body.error === "string" && body.error) || `Request failed (${res.status}).`;
  } catch (err) {
    return err instanceof Error ? err.message : "Request failed.";
  }
}
