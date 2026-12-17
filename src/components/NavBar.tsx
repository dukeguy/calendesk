"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";
import { useCurrentStaff } from "@/lib/useCurrentStaff";

export default function NavBar() {
  const router = useRouter();
  const { staff, isAdmin } = useCurrentStaff();
  const firstName = staff?.full_name?.trim().split(/\s+/)[0];

  async function handleSignOut() {
    await supabase.auth.signOut();
    router.replace("/login");
  }

  return (
    <nav className="navbar">
      <div style={{ display: "flex", alignItems: "center", gap: 24 }}>
        <Link href="/calendar" className="navbar-brand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.svg" alt="" width={24} height={24} />
          <span>CalenDesk</span>
        </Link>
        <div className="navbar-links">
          <Link href="/calendar">Calendar</Link>
          <Link href="/customers">Customers</Link>
          {isAdmin && <Link href="/staff">Staff</Link>}
          {isAdmin && <Link href="/services">Services</Link>}
          {isAdmin && <Link href="/shifts">Shifts</Link>}
          {isAdmin && <Link href="/admin">Admin</Link>}
        </div>
      </div>
      <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
        {firstName && <span className="navbar-welcome">Welcome, {firstName}</span>}
        <Link href="/account">My account</Link>
        <button onClick={handleSignOut} className="navbar-signout">
          Sign out
        </button>
      </div>
    </nav>
  );
}
