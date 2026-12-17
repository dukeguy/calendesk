"use client";

import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";
import { useCurrentStaff } from "@/lib/useCurrentStaff";
import FeedbackButton from "@/components/FeedbackButton";

export default function NavBar() {
  const router = useRouter();
  const pathname = usePathname();
  const { staff, isAdmin } = useCurrentStaff();
  const firstName = staff?.full_name?.trim().split(/\s+/)[0];

  // Pages don't show their own title anymore — the current page is shown
  // by highlighting its entry here instead.
  function linkClass(href: string) {
    const active = pathname === href || pathname?.startsWith(`${href}/`);
    return active ? "navbar-link active" : "navbar-link";
  }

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
          <Link href="/calendar" className={linkClass("/calendar")}>
            Calendar
          </Link>
          <Link href="/customers" className={linkClass("/customers")}>
            Customers
          </Link>
          {isAdmin && (
            <Link href="/staff" className={linkClass("/staff")}>
              Staff
            </Link>
          )}
          {isAdmin && (
            <Link href="/services" className={linkClass("/services")}>
              Services
            </Link>
          )}
          {isAdmin && (
            <Link href="/shifts" className={linkClass("/shifts")}>
              Shifts
            </Link>
          )}
          {isAdmin && (
            <Link href="/admin" className={linkClass("/admin")}>
              Admin
            </Link>
          )}
        </div>
      </div>
      <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
        {firstName && <span className="navbar-welcome">Welcome, {firstName}</span>}
        <FeedbackButton />
        <Link href="/account" className={linkClass("/account")}>
          My account
        </Link>
        <button onClick={handleSignOut} className="navbar-signout">
          Sign out
        </button>
      </div>
    </nav>
  );
}
