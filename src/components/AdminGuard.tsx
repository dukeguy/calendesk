"use client";

import NavBar from "@/components/NavBar";
import { useCurrentStaff } from "@/lib/useCurrentStaff";

/**
 * Wraps a page that only 'admin' staff should see (Staff, Services). Assumes
 * it's nested inside AuthGuard already, so there's definitely a logged-in
 * user — this only checks their role.
 */
export default function AdminGuard({ children }: { children: React.ReactNode }) {
  const { staff, loading, isAdmin } = useCurrentStaff();

  if (loading) {
    return <p style={{ padding: 24 }}>Loading…</p>;
  }

  if (!isAdmin) {
    return (
      <>
        <NavBar />
        <div className="page">
          <h1>Access restricted</h1>
          <p>
            {staff
              ? "Your account doesn't have access to this page — ask an admin if you need it."
              : "Your login isn't linked to a staff record yet, so access can't be checked. Ask an admin to link it on the Staff page."}
          </p>
        </div>
      </>
    );
  }

  return <>{children}</>;
}
