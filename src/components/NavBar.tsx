"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";
import { useCurrentStaff } from "@/lib/useCurrentStaff";

export default function NavBar() {
  const router = useRouter();
  const { isAdmin } = useCurrentStaff();

  async function handleSignOut() {
    await supabase.auth.signOut();
    router.replace("/login");
  }

  return (
    <nav className="navbar">
      <div className="navbar-links">
        <Link href="/calendar">Calendar</Link>
        <Link href="/customers">Customers</Link>
        {isAdmin && <Link href="/staff">Staff</Link>}
        {isAdmin && <Link href="/services">Services</Link>}
        {isAdmin && <Link href="/shifts">Shifts</Link>}
      </div>
      <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
        <Link href="/account">My account</Link>
        <button onClick={handleSignOut} className="navbar-signout">
          Sign out
        </button>
      </div>
    </nav>
  );
}
