import { createClient } from "@supabase/supabase-js";

/** A Supabase client authenticated with the service-role key, for the
 * scheduled cron jobs (src/app/api/cron/*) — these run with no signed-in
 * staff session, so they need to bypass row-level security directly
 * rather than relying on a user's access token like the rest of the app. */
export function getServiceSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  }
  return createClient(url, key, { auth: { persistSession: false } });
}

/** Confirms the request came from Vercel's own Cron Jobs scheduler (which
 * sends this header automatically whenever CRON_SECRET is set), not from
 * anyone else hitting the URL. */
export function isAuthorizedCronRequest(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  return request.headers.get("authorization") === `Bearer ${secret}`;
}
