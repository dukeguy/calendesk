// Sends email through Zoho Mail's API (the salon's existing Zoho-hosted
// domain mailbox), using OAuth2 refresh-token auth — no SMTP library
// needed, just fetch. See /docs/zoho-email-setup.md (sent to the user) for
// how to obtain the IDs/tokens below.
//
// Required env vars (server-only — never exposed to the browser):
//   ZOHO_CLIENT_ID
//   ZOHO_CLIENT_SECRET
//   ZOHO_REFRESH_TOKEN
//   ZOHO_ACCOUNT_ID       — the numeric Zoho Mail account id for the
//                           sending mailbox (from GET /api/accounts)
//   ZOHO_FROM_EMAIL       — the mailbox address to send from, e.g.
//                           admin@perfectlypolishednails.uk
//   ZOHO_FROM_NAME        — the display name shown as the sender, e.g.
//                           "Perfectly Polished Nails". Optional — falls
//                           back to the business name below if unset.
//                           Note: Zoho Mail appears to largely determine
//                           the shown sender name from the mailbox's own
//                           "Display Name" setting in Zoho Mail itself
//                           rather than from this API call, so if emails
//                           keep showing the wrong name after setting
//                           this, the fix is in Zoho Mail → Settings →
//                           that mailbox's account details.
//   ZOHO_DC               — Zoho's data-centre suffix: "eu", "com", "in",
//                           "com.au", "com.cn" or "jp". Defaults to "eu".

type CachedToken = { accessToken: string; expiresAt: number };
let cachedToken: CachedToken | null = null;

function zohoDomain() {
  return process.env.ZOHO_DC?.trim() || "eu";
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required env var ${name} for sending email`);
  return value;
}

async function getAccessToken(): Promise<string> {
  const now = Date.now();
  if (cachedToken && cachedToken.expiresAt > now + 60_000) {
    return cachedToken.accessToken;
  }

  const dc = zohoDomain();
  const clientId = requireEnv("ZOHO_CLIENT_ID");
  const clientSecret = requireEnv("ZOHO_CLIENT_SECRET");
  const refreshToken = requireEnv("ZOHO_REFRESH_TOKEN");

  const params = new URLSearchParams({
    refresh_token: refreshToken,
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: "refresh_token",
  });

  const res = await fetch(`https://accounts.zoho.${dc}/oauth/v2/token?${params.toString()}`, {
    method: "POST",
  });
  const data = await res.json().catch(() => null);

  if (!res.ok || !data?.access_token) {
    throw new Error(
      `Zoho token refresh failed (${res.status}): ${data ? JSON.stringify(data) : await res.text()}`
    );
  }

  cachedToken = {
    accessToken: data.access_token,
    expiresAt: now + (Number(data.expires_in) || 3600) * 1000,
  };
  return cachedToken.accessToken;
}

export type SendEmailInput = {
  to: string;
  toName?: string;
  subject: string;
  html: string;
};

/** Sends one email via the Zoho Mail API. Throws on failure — callers
 * should catch this so a failed email never blocks the booking action it's
 * attached to. */
export async function sendZohoEmail({ to, toName, subject, html }: SendEmailInput): Promise<void> {
  const dc = zohoDomain();
  const accountId = requireEnv("ZOHO_ACCOUNT_ID");
  const fromEmail = requireEnv("ZOHO_FROM_EMAIL");
  const fromName = process.env.ZOHO_FROM_NAME?.trim() || "Perfectly Polished Nails";
  const accessToken = await getAccessToken();

  const res = await fetch(`https://mail.zoho.${dc}/api/accounts/${accountId}/messages`, {
    method: "POST",
    headers: {
      Authorization: `Zoho-oauthtoken ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      fromAddress: `${fromName} <${fromEmail}>`,
      toAddress: toName ? `${toName} <${to}>` : to,
      subject,
      content: html,
      mailFormat: "html",
      askReceipt: "no",
    }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Zoho send failed (${res.status}): ${body}`);
  }
}
