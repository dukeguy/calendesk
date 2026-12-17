"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";

export default function NavBar() {
  const router = useRouter();

  async function handleSignOut() {
    await supabase.auth.signOut();
    router.replace("/login");
  }

  return (
    <nav className="navbar">
      <div className="navbar-links">
        <Link href="/calendar">Calendar</Link>
        <Link href="/staff">Staff</Link>
        <Link href="/customers">Customers</Link>
        <Link href="/services">Services</Link>
      </div>
      <button onClick={handleSignOut} className="navbar-signout">
        Sign out
      </button>
    </nav>
  );
}
