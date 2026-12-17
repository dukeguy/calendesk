"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabaseClient";
import { useCurrentStaff } from "@/lib/useCurrentStaff";

/**
 * Wraps a page and redirects to /login if there's no active Supabase
 * session. This is an internal staff tool, so every page except /login
 * should be wrapped in this.
 *
 * Also blocks every page (not just admin screens) for a staff member whose
 * role has been set to "none" — the database enforces the same block on
 * every read/write, this just avoids showing a broken-looking page first.
 */
export default function AuthGuard({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const { loading: staffLoading, isBlocked } = useCurrentStaff();

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      if (!data.session) router.replace("/login");
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession);
      if (!newSession) router.replace("/login");
    });

    return () => listener.subscription.unsubscribe();
  }, [router]);

  async function handleSignOut() {
    await supabase.auth.signOut();
    router.replace("/login");
  }

  if (session === undefined || staffLoading) {
    return <p style={{ padding: 24 }}>Loading…</p>;
  }

  if (!session) {
    return null; // redirect is already in flight
  }

  if (isBlocked) {
    return (
      <div className="page">
        <h1>Access restricted</h1>
        <p>
          Your account&apos;s access has been temporarily turned off. Ask an admin to change
          your role on the Staff page if you think this is a mistake.
        </p>
        <button onClick={handleSignOut}>Sign out</button>
      </div>
    );
  }

  return <>{children}</>;
}
