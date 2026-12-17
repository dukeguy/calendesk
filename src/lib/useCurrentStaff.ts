"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase, Staff } from "@/lib/supabaseClient";

/**
 * Looks up the staff record linked (via staff.user_id) to whoever is
 * currently logged in, so the app knows their access level.
 *
 * If nobody is linked yet, `staff` is null and `isAdmin`/`isKiosk` are both
 * false — treated as the least-privileged case until an admin links them
 * on the Staff page.
 */
export function useCurrentStaff() {
  const [staff, setStaff] = useState<Staff | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      setStaff(null);
      setLoading(false);
      return;
    }

    const { data } = await supabase.from("staff").select("*").eq("user_id", user.id).maybeSingle();
    setStaff(data ?? null);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return {
    staff,
    loading,
    isAdmin: staff?.role === "admin",
    isKiosk: staff?.role === "kiosk",
    // "none" is a deliberately-assigned role (set from the Staff page) for
    // temporarily shutting off someone's access without deleting their
    // login or staff record — distinct from simply not being linked yet.
    isBlocked: staff?.role === "none",
    refresh: load,
  };
}
