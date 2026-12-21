import { createClient } from "@supabase/supabase-js";

/** Confirms the request carries a valid, currently-signed-in staff
 * session (the same Supabase session the app already uses), by checking
 * the bearer token against Supabase's auth API. Returns the user if valid,
 * otherwise null — callers should respond 401. */
export async function requireStaffSession(request: Request) {
  const auth = request.headers.get("authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : null;
  if (!token) return null;

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !anonKey) return null;

  const client = createClient(supabaseUrl, anonKey);
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) return null;
  return data.user;
}
