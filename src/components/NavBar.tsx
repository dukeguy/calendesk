"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";
import { useCurrentStaff } from "@/lib/useCurrentStaff";
import FeedbackButton from "@/components/FeedbackButton";
import SeasonalLogoBadge from "@/components/SeasonalLogoBadge";

export default function NavBar() {
  const router = useRouter();
  const pathname = usePathname();
  const { staff, isAdmin } = useCurrentStaff();
  const firstName = staff?.full_name?.trim().split(/\s+/)[0];
  // On a narrow screen the links and account group collapse behind this
  // hamburger toggle (see the .navbar-* rules in globals.css) instead of
  // squeezing every link into one row.
  const [menuOpen, setMenuOpen] = useState(false);

  // Pages don't show their own title anymore — the current page is shown
  // by highlighting its entry here instead.
  function linkClass(href: string, adminOnly = false) {
    const active = pathname === href || pathname?.startsWith(`${href}/`);
    let className = "navbar-link";
    if (adminOnly) className += " admin-only";
    if (active) className += " active";
    return className;
  }

  async function handleSignOut() {
    await supabase.auth.signOut();
    router.replace("/login");
  }

  return (
    <nav className="navbar">
      <div className="navbar-brand-row">
        <Link href="/calendar" className="navbar-brand" style={{ position: "relative" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.svg" alt="CalenDesk" title="CalenDesk" width={24} height={24} />
          <SeasonalLogoBadge />
        </Link>
        <button
          type="button"
          className="navbar-toggle"
          onClick={() => setMenuOpen((open) => !open)}
          aria-label={menuOpen ? "Close menu" : "Open menu"}
          aria-expanded={menuOpen}
        >
          {menuOpen ? "×" : "☰"}
        </button>
      </div>

      <div className={`navbar-links${menuOpen ? " open" : ""}`}>
        <Link href="/calendar" className={linkClass("/calendar")} onClick={() => setMenuOpen(false)}>
          Calendar
        </Link>
        <Link href="/customers" className={linkClass("/customers")} onClick={() => setMenuOpen(false)}>
          Customers
        </Link>
        <Link href="/waitlist" className={linkClass("/waitlist")} onClick={() => setMenuOpen(false)}>
          Waitlist
        </Link>
        <Link href="/issues" className={linkClass("/issues")} onClick={() => setMenuOpen(false)}>
          Issues
        </Link>
        {isAdmin && (
          <Link href="/staff" className={linkClass("/staff", true)} onClick={() => setMenuOpen(false)}>
            Staff
          </Link>
        )}
        {isAdmin && (
          <Link href="/services" className={linkClass("/services", true)} onClick={() => setMenuOpen(false)}>
            Services
          </Link>
        )}
        {isAdmin && (
          <Link href="/shifts" className={linkClass("/shifts", true)} onClick={() => setMenuOpen(false)}>
            Shifts
          </Link>
        )}
        <Link href="/updates" className={linkClass("/updates")} onClick={() => setMenuOpen(false)}>
          Updates
        </Link>
        {isAdmin && (
          <Link href="/admin" className={linkClass("/admin", true)} onClick={() => setMenuOpen(false)}>
            Admin
          </Link>
        )}
      </div>

      <div className={`navbar-right${menuOpen ? " open" : ""}`}>
        {firstName && <span className="navbar-welcome">Welcome, {firstName}</span>}
        <FeedbackButton />
        <Link href="/account" className={linkClass("/account")} onClick={() => setMenuOpen(false)}>
          My account
        </Link>
        <button onClick={handleSignOut} className="navbar-signout">
          Sign out
        </button>
      </div>
    </nav>
  );
}
