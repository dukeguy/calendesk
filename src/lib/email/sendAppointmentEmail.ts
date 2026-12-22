"use client";

import { supabase } from "@/lib/supabaseClient";
import type { AppointmentEmailDetails } from "@/lib/email/templates";

export type SendAppointmentEmailInput = AppointmentEmailDetails & {
  kind: "confirmation" | "cancelled" | "moved" | "no_show";
  to: string;
};

/** Calls the send-appointment-email API route for one of the "live action"
 * emails (confirmation/cancelled/moved/no_show) — the ones triggered
 * directly by something staff just did on the Calendar page, as opposed to
 * the scheduled reminder/thank-you jobs. Never throws: a failed email
 * should never block or undo the booking action it's attached to, it's
 * just logged to the console. Returns whether it's believed to have sent. */
export async function sendAppointmentEmail(input: SendAppointmentEmailInput): Promise<boolean> {
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return false;

    const res = await fetch("/api/send-appointment-email", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(input),
    });
    if (!res.ok) {
      console.error("sendAppointmentEmail: request failed", await res.text().catch(() => ""));
    }
    return res.ok;
  } catch (err) {
    console.error("sendAppointmentEmail failed", err);
    return false;
  }
}
