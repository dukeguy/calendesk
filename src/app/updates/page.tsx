"use client";

import { useEffect, useState } from "react";
import AuthGuard from "@/components/AuthGuard";
import NavBar from "@/components/NavBar";
import { supabase, UpdateLogEntry } from "@/lib/supabaseClient";
import { UPDATE_KIND_LABELS, UPDATE_KIND_COLORS } from "@/lib/updateKinds";

type UpdateRow = UpdateLogEntry & { staff: { full_name: string } | null };

/** "DD/MM/YYYY HH:MM", local time — same formatting as the Admin page. */
function formatDateTime(iso: string): string {
  const d = new Date(iso);
  const date = d.toLocaleDateString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric" });
  const time = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return `${date} ${time}`;
}

/** What's changed in the app recently — posted from the Admin page's
 * "Updates" panel, either as a reply to a specific piece of feedback
 * someone sent in, or as a standalone note. Visible to every signed-in,
 * non-blocked staff member (not just admins). */
function UpdatesPageInner() {
  const [items, setItems] = useState<UpdateRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      const { data, error: queryError } = await supabase
        .from("updates_log")
        .select("*, staff:author_staff_id(full_name)")
        .order("created_at", { ascending: false });

      if (queryError) setError(queryError.message);
      else setItems((data ?? []) as unknown as UpdateRow[]);
      setLoading(false);
    }
    load();
  }, []);

  return (
    <>
      <NavBar />
      <div className="page">
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Updates</h2>
          <p style={{ color: "#666", marginTop: 4 }}>
            What's been added, fixed, changed or removed recently — and anything worth testing.
          </p>

          {error && <p className="error-text">{error}</p>}

          {loading ? (
            <p>Loading…</p>
          ) : items.length === 0 ? (
            <p style={{ color: "#888" }}>Nothing posted yet.</p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {items.map((u) => (
                <div key={u.id} style={{ border: "1px solid #eee", borderRadius: 8, padding: "10px 12px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <span
                      style={{
                        background: UPDATE_KIND_COLORS[u.kind],
                        borderRadius: 4,
                        padding: "2px 8px",
                        fontSize: 12,
                        fontWeight: 600,
                      }}
                    >
                      {UPDATE_KIND_LABELS[u.kind]}
                    </span>
                    {/* Who posted this is still recorded (updates_log.author_staff_id) — just
                        not shown here. */}
                    <span style={{ fontSize: 13, color: "#666" }}>{formatDateTime(u.created_at)}</span>
                  </div>
                  {u.feedback_message && (
                    <div
                      style={{
                        margin: "8px 0 0",
                        padding: "6px 10px",
                        background: "#f8fafc",
                        borderLeft: "3px solid #e2e8f0",
                        borderRadius: 4,
                      }}
                    >
                      <p style={{ margin: 0, fontSize: 12, color: "#888" }}>Reported:</p>
                      <p style={{ margin: "2px 0 0", fontSize: 13, color: "#555", fontStyle: "italic" }}>
                        &ldquo;{u.feedback_message}&rdquo;
                      </p>
                    </div>
                  )}
                  <p style={{ margin: "8px 0 0", whiteSpace: "pre-wrap" }}>{u.message}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  );
}

export default function UpdatesPage() {
  return (
    <AuthGuard>
      <UpdatesPageInner />
    </AuthGuard>
  );
}
