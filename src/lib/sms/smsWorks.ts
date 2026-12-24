// Sends SMS through The SMS Works (thesmsworks.co.uk) — the UK SMS
// provider used for the 24-hour appointment reminder text. API docs:
// https://www.thesmsworks.co.uk/developers
//
// Auth is a two-step exchange, the same shape as the Zoho refresh-token
// flow in ../email/zoho.ts: the account's "API Key" tab gives you a
// Customer ID, an API Key and an API Secret, which get exchanged for a
// JSON Web Token (POST /v1/auth/token) that's then sent as the
// Authorization header on every other call. The token doesn't expire on
// its own, but regenerating the key/secret pair on the account
// invalidates it — that's handled below by re-fetching a token and
// retrying once if a send comes back 401.
//
// Required env vars (server-only — never exposed to the browser):
//   SMSWORKS_CUSTOMER_ID
//   SMSWORKS_KEY           — the API Key from the account's API Key tab.
//   SMSWORKS_SECRET        — the API Secret from the same tab.
//   SMSWORKS_SENDER        — optional. The sender name customers see as
//                            who the text is from: 4-11 alphanumeric
//                            characters, or up to 15 digits (SMS Works
//                            also rejects a sender that's too generic for
//                            UK sending, e.g. a bare category name). Falls
//                            back to "PPNails" below if not set.

let cachedToken: string | null = null;

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required env var ${name} for sending SMS`);
  }
  return value;
}

async function fetchToken(): Promise<string> {
  const customerid = requireEnv("SMSWORKS_CUSTOMER_ID");
  const key = requireEnv("SMSWORKS_KEY");
  const secret = requireEnv("SMSWORKS_SECRET");

  const response = await fetch("https://api.thesmsworks.co.uk/v1/auth/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ customerid, key, secret }),
  });
  const data = await response.json().catch(() => null);

  if (!response.ok || !data?.token) {
    throw new Error(
      `SMS Works auth failed (${response.status}): ${data ? JSON.stringify(data) : await response.text()}`
    );
  }

  return data.token as string;
}

async function getToken(): Promise<string> {
  if (!cachedToken) {
    cachedToken = await fetchToken();
  }
  return cachedToken;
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

async function postMessage(token: string, sender: string, destination: string, content: string) {
  return fetch("https://api.thesmsworks.co.uk/v1/message/send", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: token,
    },
    body: JSON.stringify({ sender, destination, content }),
  });
}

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

  const sender = process.env.SMSWORKS_SENDER?.trim() || "PPNails";

  let token = await getToken();
  let response = await postMessage(token, sender, destination, content);

  if (response.status === 401) {
    // The cached token's been invalidated (e.g. the key/secret was
    // regenerated on the account) — fetch a fresh one and try once more.
    cachedToken = null;
    token = await getToken();
    response = await postMessage(token, sender, destination, content);
  }

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(`SMS Works send failed (${response.status}): ${body}`);
  }
}
