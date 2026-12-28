// Sends SMS through The SMS Works (thesmsworks.co.uk) — the UK SMS
// provider used for the 24-hour appointment reminder text. API docs:
// https://www.thesmsworks.co.uk/developers
//
// Auth is a single long-lived JSON Web Token, generated entirely in the
// dashboard (Account -> API Key tab) via its own 2-step process (generate
// a Key & Secret, then generate the Token from them) — that exchange
// happens on SMS Works' site, not in this code. What this module needs is
// just the resulting token, sent as-is in the Authorization header. The
// token doesn't expire on its own; regenerating it on the account
// invalidates the old one, so a rotation needs the env var below updated
// too.
//
// Required env vars (server-only — never exposed to the browser):
//   SMSWORKS_TOKEN   — the JSON Web Token from the API Key tab (the
//                      result of its 2-step generate process — not the
//                      Key or Secret themselves).
//   SMSWORKS_SENDER  — optional. The sender name customers see as who the
//                      text is from: 4-11 alphanumeric characters, or up
//                      to 15 digits (SMS Works also rejects a sender
//                      that's too generic for UK sending, e.g. a bare
//                      category name). Falls back to "PPNails" if unset.

import { isGsm7, toGsm7Safe } from "./gsm7";

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required env var ${name} for sending SMS`);
  }
  return value;
}

/**
 * Turns a phone number as stored on a customer record (which may have
 * spaces, dashes, or a +44/0044 prefix) into the digits-only format SMS
 * Works expects: a UK number with its leading 0 (e.g. "07900123456") or
 * in full international form with no leading 0 (e.g. "447900123456").
 * Returns null if what's left doesn't look like a UK number at all,
 * rather than sending something SMS Works would just reject.
 */
export function normalizeUkPhone(raw: string): string | null {
  let digits = raw.trim().replace(/[^\d+]/g, "");
  if (digits.startsWith("+")) digits = digits.slice(1);
  if (digits.startsWith("0044")) digits = digits.slice(2);
  if (digits.startsWith("440")) digits = `44${digits.slice(3)}`;

  if (/^0\d{9,10}$/.test(digits)) return digits;
  if (/^44\d{9,10}$/.test(digits)) return digits;
  return null;
}

export type SendSmsInput = {
  /** Raw phone number as stored on the customer record. */
  to: string;
  content: string;
};

/**
 * Sends one SMS via The SMS Works. Throws on failure (including an
 * unrecognised phone number) — callers must catch this so a failed text
 * never blocks whatever action it's attached to, the same contract as
 * sendZohoEmail.
 */
export async function sendSmsWorksMessage({ to, content }: SendSmsInput): Promise<void> {
  const destination = normalizeUkPhone(to);
  if (!destination) {
    throw new Error(`"${to}" doesn't look like a UK phone number`);
  }

  const token = requireEnv("SMSWORKS_TOKEN");
  const sender = process.env.SMSWORKS_SENDER?.trim() || "PPNails";

  // Last-line defence against a stray non-GSM-7 character (a curly quote
  // or en dash pasted into a service name, say) silently forcing the whole
  // text into UCS-2 and tripling the segment/credit cost — see gsm7.ts.
  const safeContent = isGsm7(content) ? content : toGsm7Safe(content);
  if (safeContent !== content) {
    console.warn("SMS content had non-GSM-7 characters, replaced before sending:", content);
  }

  const response = await fetch("https://api.thesmsworks.co.uk/v1/message/send", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: token,
    },
    body: JSON.stringify({ sender, destination, content: safeContent }),
  });

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(`SMS Works send failed (${response.status}): ${body}`);
  }
}
