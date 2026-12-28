"use client";

import { useEffect, useState, FormEvent, ReactNode } from "react";
import AuthGuard from "@/components/AuthGuard";
import NavBar from "@/components/NavBar";
import {
  supabase,
  Customer,
  Staff,
  WaitlistEntry,
  WaitlistStatus,
  customerFullName,
} from "@/lib/supabaseClient";
import { useCurrentStaff } from "@/lib/useCurrentStaff";

// Stage 1 of the waitlist: a plain list staff add to and work through by
// hand. No automatic "this cancellation matches someone waiting" prompt or
// one-click notify yet — that's a deliberate stage 2, once this simpler
// version has been used for a while. See /updates for the reasoning.

type WaitlistRow = WaitlistEntry & {
  customers: { first_name: string; last_name: string | null; phone: string | null; email: string | null } | null;
  staff: { full_name: string } | null;
  created_by: { full_name: string } | null;
};

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-box" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 style={{ margin: 0 }}>{title}</h3>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function todayDateString(): string {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

// A date-only string ("2026-12-30") formatted the same plain style used
// elsewhere in the app, without the time-of-day part that doesn't apply
// here.
function formatDateOnly(dateStr: string): string {
  // Appending a time avoids the UTC-midnight-rolls-back-a-day issue you get
  // parsing a bare "YYYY-MM-DD" string directly.
  const d = new Date(`${dateStr}T00:00:00`);
  return d.toLocaleDateString("en-GB", { weekday: "short", day: "2-digit", month: "short" });
}

function formatWindow(earliest: string, latest: string | null): string {
  if (latest && latest === earliest) return formatDateOnly(earliest);
  if (!latest) return `${formatDateOnly(earliest)} onwards, no end date`;
  return `${formatDateOnly(earliest)} – ${formatDateOnly(latest)}`;
}

function WaitlistPageInner() {
  const { staff: loggedInStaff } = useCurrentStaff();
  const [entries, setEntries] = useState<WaitlistRow[]>([]);
  const [staffList, setStaffList] = useState<Staff[]>([]);
  const [loading, setLoading] = useState(true);
  const [showResolved, setShowResolved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  // Customer picker — only used while adding a new entry; once an entry
  // exists its customer isn't editable (remove it and add a fresh one
  // instead, same as how a booking's customer can't be changed either).
  const [customerSearch, setCustomerSearch] = useState("");
  const [customerSearchResults, setCustomerSearchResults] = useState<Customer[]>([]);
  const [customerSearchLoading, setCustomerSearchLoading] = useState(false);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [selectedCustomerName, setSelectedCustomerName] = useState("");

  const [earliestDate, setEarliestDate] = useState(todayDateString());
  const [latestDate, setLatestDate] = useState("");
  const [staffPrefId, setStaffPrefId] = useState("");
  const [notes, setNotes] = useState("");

  async function load() {
    setLoading(true);
    let query = supabase
      .from("waitlist_entries")
      .select(
        "*, customers:customer_id(first_name,last_name,phone,email), staff:staff_id(full_name), created_by:created_by_staff_id(full_name)"
      )
      .order("earliest_date", { ascending: true });
    if (!showResolved) query = query.eq("status", "waiting");
    const { data, error } = await query;
    if (error) {
      setError(error.message);
      setLoading(false);
      return;
    }
    setEntries((data ?? []) as unknown as WaitlistRow[]);
    setLoading(false);
  }

  useEffect(() => {
    load();
    supabase
      .from("staff")
      .select("*")
      .order("position")
      .then(({ data }) => setStaffList(data ?? []));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showResolved]);

  // Debounced customer search, same approach as the Calendar page's own
  // customer picker.
  useEffect(() => {
    const term = customerSearch.trim();
    if (term.length < 2) {
      setCustomerSearchResults([]);
      setCustomerSearchLoading(false);
      return;
    }
    setCustomerSearchLoading(true);
    const timer = setTimeout(async () => {
      const esc = (s: string) => `%${s.replace(/[%_]/g, "\\$&")}%`;
      const escapedTerm = esc(term);
      const orParts = [
        `first_name.ilike.${escapedTerm}`,
        `last_name.ilike.${escapedTerm}`,
        `email.ilike.${escapedTerm}`,
        `phone.ilike.${escapedTerm}`,
      ];
      const words = term.split(/\s+/).filter(Boolean);
      if (words.length > 1) {
        const first = esc(words[0]);
        const rest = esc(words.slice(1).join(" "));
        orParts.push(`and(first_name.ilike.${first},last_name.ilike.${rest})`);
        orParts.push(`and(first_name.ilike.${rest},last_name.ilike.${first})`);
      }
      const { data } = await supabase
        .from("customers")
        .select("*")
        .or(orParts.join(","))
        .order("first_name")
        .limit(20);
      setCustomerSearchResults(data ?? []);
      setCustomerSearchLoading(false);
    }, 300);
    return () => clearTimeout(timer);
  }, [customerSearch]);

  function openAddForm() {
    setEditingId(null);
    setSelectedCustomerId(null);
    setSelectedCustomerName("");
    setCustomerSearch("");
    setCustomerSearchResults([]);
    setEarliestDate(todayDateString());
    setLatestDate("");
    setStaffPrefId("");
    setNotes("");
    setError(null);
    setFormOpen(true);
  }

  function openEditForm(row: WaitlistRow) {
    setEditingId(row.id);
    setSelectedCustomerId(row.customer_id);
    setSelectedCustomerName(customerFullName(row.customers ?? { first_name: "Unknown", last_name: null }));
    setEarliestDate(row.earliest_date);
    setLatestDate(row.latest_date ?? "");
    setStaffPrefId(row.staff_id ?? "");
    setNotes(row.notes ?? "");
    setError(null);
    setFormOpen(true);
  }

  function closeForm() {
    setFormOpen(false);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!selectedCustomerId) {
      setError("Pick a customer first.");
      return;
    }
    const payload = {
      customer_id: selectedCustomerId,
      earliest_date: earliestDate,
      latest_date: latestDate || null,
      staff_id: staffPrefId || null,
      notes: notes || null,
    };

    if (editingId) {
      const { error } = await supabase.from("waitlist_entries").update(payload).eq("id", editingId);
      if (error) {
        setError(error.message);
        return;
      }
    } else {
      const { error } = await supabase.from("waitlist_entries").insert({
        ...payload,
        created_by_staff_id: loggedInStaff?.id ?? null,
      });
      if (error) {
        setError(error.message);
        return;
      }
    }

    closeForm();
    load();
  }

  async function setStatus(row: WaitlistRow, status: WaitlistStatus) {
    const label = status === "booked" ? "booked in" : status === "cancelled" ? "cancelled" : "back to waiting";
    if (!confirm(`Mark ${customerFullName(row.customers ?? { first_name: "this customer", last_name: null })} as ${label}?`))
      return;
    const { error } = await supabase
      .from("waitlist_entries")
      .update(
        status === "waiting"
          ? { status, resolved_at: null, resolved_by_staff_id: null }
          : { status, resolved_at: new Date().toISOString(), resolved_by_staff_id: loggedInStaff?.id ?? null }
      )
      .eq("id", row.id);
    if (error) {
      setError(error.message);
      return;
    }
    load();
  }

  async function removeEntry(row: WaitlistRow) {
    if (!confirm("Remove this waitlist entry? This can't be undone.")) return;
    const { error } = await supabase.from("waitlist_entries").delete().eq("id", row.id);
    if (error) {
      setError(error.message);
      return;
    }
    load();
  }

  const today = todayDateString();

  return (
    <>
      <NavBar />
      <div className="page">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 400 }}>
            <input
              type="checkbox"
              checked={showResolved}
              onChange={(e) => setShowResolved(e.target.checked)}
            />
            Show booked/cancelled entries too
          </label>
          <button className="primary" onClick={openAddForm}>
            Add to waitlist
          </button>
        </div>
        {error && <p className="error-text">{error}</p>}

        <div className="card" style={{ marginTop: 12 }}>
          {loading ? (
            <p>Loading…</p>
          ) : entries.length === 0 ? (
            <p>
              {showResolved
                ? "No waitlist entries yet."
                : "Nobody's currently waiting. Use \u201cAdd to waitlist\u201d when a customer asks to be let know if a slot opens up."}
            </p>
          ) : (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Customer</th>
                    <th>Wanted</th>
                    <th>Staff</th>
                    <th>Notes</th>
                    <th>Added</th>
                    <th>Status</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((row) => {
                    const passed = row.status === "waiting" && (row.latest_date ?? row.earliest_date) < today;
                    return (
                      <tr key={row.id}>
                        <td style={{ whiteSpace: "nowrap" }}>
                          {customerFullName(row.customers ?? { first_name: "Unknown", last_name: null })}
                          {row.customers?.phone && (
                            <div style={{ fontSize: 12, color: "#888" }}>{row.customers.phone}</div>
                          )}
                        </td>
                        <td style={{ whiteSpace: "nowrap" }}>
                          {formatWindow(row.earliest_date, row.latest_date)}
                          {passed && (
                            <div style={{ fontSize: 12, color: "#b35c00" }} title="This window has already passed">
                              Window passed
                            </div>
                          )}
                        </td>
                        <td style={{ whiteSpace: "nowrap" }}>{row.staff?.full_name ?? "No preference"}</td>
                        <td
                          style={{
                            maxWidth: 220,
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                            color: row.notes ? undefined : "#aaa",
                          }}
                          title={row.notes ?? undefined}
                        >
                          {row.notes || "—"}
                        </td>
                        <td style={{ whiteSpace: "nowrap", fontSize: 13, color: "#666" }}>
                          {formatDateOnly(row.created_at.slice(0, 10))}
                          {row.created_by && <div>by {row.created_by.full_name}</div>}
                        </td>
                        <td style={{ whiteSpace: "nowrap", textTransform: "capitalize" }}>{row.status}</td>
                        <td style={{ display: "flex", gap: 6, flexWrap: "wrap", whiteSpace: "nowrap" }}>
                          {row.status === "waiting" ? (
                            <>
                              <button type="button" onClick={() => setStatus(row, "booked")}>
                                Mark booked
                              </button>
                              <button type="button" onClick={() => setStatus(row, "cancelled")}>
                                Mark cancelled
                              </button>
                              <button type="button" onClick={() => openEditForm(row)}>
                                Edit
                              </button>
                            </>
                          ) : (
                            <button type="button" onClick={() => setStatus(row, "waiting")}>
                              Back to waiting
                            </button>
                          )}
                          <button type="button" onClick={() => removeEntry(row)}>
                            Remove
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {formOpen && (
          <Modal title={editingId ? "Edit waitlist entry" : "Add to waitlist"} onClose={closeForm}>
            <form onSubmit={handleSubmit}>
              {!editingId && (
                <div className="field">
                  <label>Customer</label>
                  {selectedCustomerId ? (
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <strong>{selectedCustomerName}</strong>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCustomerId(null);
                          setSelectedCustomerName("");
                        }}
                      >
                        Change
                      </button>
                    </div>
                  ) : (
                    <>
                      <input
                        value={customerSearch}
                        onChange={(e) => setCustomerSearch(e.target.value)}
                        placeholder="Search by name, email or phone…"
                      />
                      {customerSearch.trim().length > 0 && customerSearch.trim().length < 2 && (
                        <p style={{ fontSize: 12, color: "#888", margin: "4px 0 0" }}>Keep typing…</p>
                      )}
                      {customerSearch.trim().length >= 2 && (
                        <div
                          style={{
                            marginTop: 6,
                            maxHeight: 180,
                            overflowY: "auto",
                            border: "1px solid #eee",
                            borderRadius: 6,
                          }}
                        >
                          {customerSearchLoading ? (
                            <p style={{ padding: 8, margin: 0, fontSize: 13, color: "#888" }}>Searching…</p>
                          ) : customerSearchResults.length === 0 ? (
                            <p style={{ padding: 8, margin: 0, fontSize: 13, color: "#888" }}>
                              No matching customers.
                            </p>
                          ) : (
                            customerSearchResults.map((c) => (
                              <button
                                key={c.id}
                                type="button"
                                disabled={c.blocked}
                                title={c.blocked ? "This customer is blocked and can't be booked in" : undefined}
                                style={{
                                  display: "block",
                                  width: "100%",
                                  textAlign: "left",
                                  padding: "6px 8px",
                                  border: "none",
                                  borderBottom: "1px solid #f3f3f3",
                                  background: "transparent",
                                  cursor: c.blocked ? "not-allowed" : "pointer",
                                  opacity: c.blocked ? 0.5 : 1,
                                }}
                                onClick={() => {
                                  if (c.blocked) return;
                                  setSelectedCustomerId(c.id);
                                  setSelectedCustomerName(customerFullName(c));
                                  setCustomerSearch("");
                                  setCustomerSearchResults([]);
                                }}
                              >
                                {customerFullName(c)} {c.phone ? `· ${c.phone}` : ""}
                                {c.blocked && <span style={{ color: "#c0392b", fontWeight: 700 }}> · Blocked</span>}
                              </button>
                            ))
                          )}
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              <div className="form-grid-2">
                <div className="field">
                  <label>Earliest date</label>
                  <input
                    type="date"
                    value={earliestDate}
                    onChange={(e) => setEarliestDate(e.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label>Latest date (leave blank for no end)</label>
                  <input type="date" value={latestDate} onChange={(e) => setLatestDate(e.target.value)} />
                </div>
              </div>

              <div className="field">
                <label>Preferred staff (optional)</label>
                <select value={staffPrefId} onChange={(e) => setStaffPrefId(e.target.value)}>
                  <option value="">No preference</option>
                  {staffList.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.full_name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label>Notes — what they want, timing preference, anything else</label>
                <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
              </div>

              <div style={{ display: "flex", gap: 10 }}>
                <button type="submit" className="primary">
                  {editingId ? "Save changes" : "Add"}
                </button>
                <button type="button" onClick={closeForm}>
                  Cancel
                </button>
              </div>
            </form>
          </Modal>
        )}
      </div>
    </>
  );
}

export default function WaitlistPage() {
  return (
    <AuthGuard>
      <WaitlistPageInner />
    </AuthGuard>
  );
}
