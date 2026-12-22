"use client";

import { useEffect, useState, FormEvent, ReactNode } from "react";
import AuthGuard from "@/components/AuthGuard";
import NavBar from "@/components/NavBar";
import PinConfirmModal from "@/components/PinConfirmModal";
import { supabase, Customer, Staff, AppointmentStatus, customerFullName } from "@/lib/supabaseClient";
import { useCurrentStaff } from "@/lib/useCurrentStaff";
import { logKioskAction } from "@/lib/logKioskAction";
import { summarizeServiceNames } from "@/lib/serviceNameSummary";

const PAGE_SIZE = 50;
const PAST_PAGE_SIZE = 20;

type HistoryAppointment = {
  id: string;
  start_time: string;
  staffName: string | null;
  serviceNames: string[];
  status: AppointmentStatus;
};

type HistoryRow = {
  id: string;
  start_time: string;
  status: AppointmentStatus;
  staff: { full_name: string } | null;
  appointment_services: {
    position: number | null;
    services: { name: string } | null;
  }[];
};

function mapHistoryRow(row: HistoryRow): HistoryAppointment {
  return {
    id: row.id,
    start_time: row.start_time,
    staffName: row.staff?.full_name ?? null,
    serviceNames: [...(row.appointment_services ?? [])]
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
      .map((link) => link.services?.name)
      .filter((name): name is string => !!name),
    status: row.status,
  };
}

// A short, plain-language label for a non-"booked" appointment, shown next
// to it in the history list so cancelled/no-show visits are clearly
// recorded there (rather than just disappearing or looking like ordinary
// bookings) — per the "kept on record, not removed" requirement.
function statusLabel(status: AppointmentStatus): string | null {
  if (status === "cancelled") return "Cancelled";
  if (status === "no_show") return "No-show";
  return null;
}

function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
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

function CustomersPageInner() {
  const { isAdmin, isKiosk } = useCurrentStaff();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [page, setPage] = useState(0);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pinOpen, setPinOpen] = useState(false);

  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyCustomer, setHistoryCustomer] = useState<Customer | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [upcomingAppointments, setUpcomingAppointments] = useState<HistoryAppointment[]>([]);
  const [pastAppointments, setPastAppointments] = useState<HistoryAppointment[]>([]);
  const [pastOffset, setPastOffset] = useState(0);
  const [pastHasMore, setPastHasMore] = useState(true);
  const [pastLoadingMore, setPastLoadingMore] = useState(false);

  // Debounce the search box so we're not re-querying on every keystroke, and
  // jump back to page 1 whenever the search term actually changes.
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(0);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  async function load() {
    setLoading(true);

    let query = supabase.from("customers").select("*", { count: "exact" });

    if (search) {
      // Over 3,000 customers is too many to filter client-side, so this is
      // matched in the database instead.
      const esc = (s: string) => `%${s.replace(/[%_]/g, "\\$&")}%`;
      const term = esc(search);

      // Plain per-field matching alone misses a full-name search like
      // "Jane Smith" — neither first_name nor last_name holds that whole
      // string on its own. Also check first+last (either order) across the
      // search's two words, so a full-name search actually finds them.
      const orParts = [
        `first_name.ilike.${term}`,
        `last_name.ilike.${term}`,
        `email.ilike.${term}`,
        `phone.ilike.${term}`,
      ];
      const words = search.split(/\s+/).filter(Boolean);
      if (words.length > 1) {
        const first = esc(words[0]);
        const rest = esc(words.slice(1).join(" "));
        orParts.push(`and(first_name.ilike.${first},last_name.ilike.${rest})`);
        orParts.push(`and(first_name.ilike.${rest},last_name.ilike.${first})`);
      }

      query = query.or(orParts.join(","));
    }

    const from = page * PAGE_SIZE;
    const { data, error, count } = await query
      .order("first_name", { ascending: true })
      .range(from, from + PAGE_SIZE - 1);

    if (error) setError(error.message);
    else {
      setCustomers(data ?? []);
      setTotalCount(count ?? 0);
    }
    setLoading(false);
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, search]);

  function openAddForm() {
    setEditingId(null);
    setFirstName("");
    setLastName("");
    setEmail("");
    setPhone("");
    setNotes("");
    setError(null);
    setFormOpen(true);
  }

  function openEditForm(c: Customer) {
    setEditingId(c.id);
    setFirstName(c.first_name);
    setLastName(c.last_name ?? "");
    setEmail(c.email ?? "");
    setPhone(c.phone ?? "");
    setNotes(c.notes ?? "");
    setError(null);
    setFormOpen(true);
  }

  function closeForm() {
    setFormOpen(false);
    setEditingId(null);
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    // A kiosk device has no personal login — a real staff member must
    // confirm this save with their own PIN before it happens.
    if (isKiosk) {
      setPinOpen(true);
      return;
    }

    performSave();
  }

  async function performSave(confirmedBy?: Staff) {
    setPinOpen(false);

    const payload = {
      first_name: firstName,
      last_name: lastName || null,
      email: email || null,
      phone: phone || null,
      notes: notes || null,
    };

    const { data, error } = editingId
      ? await supabase.from("customers").update(payload).eq("id", editingId).select("id").single()
      : await supabase.from("customers").insert(payload).select("id").single();

    if (error) {
      setError(error.message);
      return;
    }

    if (confirmedBy) {
      await logKioskAction({
        staffId: confirmedBy.id,
        action: editingId ? "customer_update" : "customer_create",
        recordId: data?.id,
      });
    }

    closeForm();
    load();
  }

  async function handleDelete(id: string) {
    if (!confirm("Remove this customer?")) return;
    const { error } = await supabase.from("customers").delete().eq("id", id);
    if (error) setError(error.message);
    else load();
  }

  const APPOINTMENT_SELECT =
    "id, start_time, status, staff:staff_id(full_name), appointment_services(position, services:service_id(name))";

  async function openHistory(c: Customer) {
    setHistoryCustomer(c);
    setHistoryOpen(true);
    setHistoryLoading(true);
    setHistoryError(null);
    setUpcomingAppointments([]);
    setPastAppointments([]);
    setPastOffset(0);
    setPastHasMore(true);

    const nowIso = new Date().toISOString();

    const [upcomingResult, pastResult] = await Promise.all([
      supabase
        .from("appointments")
        .select(APPOINTMENT_SELECT)
        .eq("customer_id", c.id)
        .gte("start_time", nowIso)
        .order("start_time", { ascending: true }),
      supabase
        .from("appointments")
        .select(APPOINTMENT_SELECT)
        .eq("customer_id", c.id)
        .lt("start_time", nowIso)
        .order("start_time", { ascending: false })
        .range(0, PAST_PAGE_SIZE - 1),
    ]);

    setHistoryLoading(false);

    if (upcomingResult.error || pastResult.error) {
      setHistoryError((upcomingResult.error ?? pastResult.error)?.message ?? "Something went wrong.");
      return;
    }

    setUpcomingAppointments(
      ((upcomingResult.data ?? []) as unknown as HistoryRow[]).map(mapHistoryRow)
    );
    const pastRows = ((pastResult.data ?? []) as unknown as HistoryRow[]).map(mapHistoryRow);
    setPastAppointments(pastRows);
    setPastOffset(pastRows.length);
    setPastHasMore(pastRows.length === PAST_PAGE_SIZE);
  }

  async function loadMorePast() {
    if (!historyCustomer) return;
    setPastLoadingMore(true);

    const { data, error } = await supabase
      .from("appointments")
      .select(APPOINTMENT_SELECT)
      .eq("customer_id", historyCustomer.id)
      .lt("start_time", new Date().toISOString())
      .order("start_time", { ascending: false })
      .range(pastOffset, pastOffset + PAST_PAGE_SIZE - 1);

    setPastLoadingMore(false);

    if (error) {
      setHistoryError(error.message);
      return;
    }

    const rows = ((data ?? []) as unknown as HistoryRow[]).map(mapHistoryRow);
    setPastAppointments((prev) => [...prev, ...rows]);
    setPastOffset((prev) => prev + rows.length);
    setPastHasMore(rows.length === PAST_PAGE_SIZE);
  }

  function closeHistory() {
    setHistoryOpen(false);
    setHistoryCustomer(null);
  }

  function formatApptDateTime(iso: string): string {
    const d = new Date(iso);
    return `${d.toLocaleDateString("en-GB", {
      weekday: "short",
      day: "2-digit",
      month: "short",
      year: "numeric",
    })} at ${d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;
  }

  const pageCount = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const rangeStart = totalCount === 0 ? 0 : page * PAGE_SIZE + 1;
  const rangeEnd = Math.min(totalCount, (page + 1) * PAGE_SIZE);

  return (
    <>
      <NavBar />
      <div className="page">
        <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center" }}>
          <button className="primary" onClick={openAddForm}>
            Add customer
          </button>
        </div>
        {error && <p className="error-text">{error}</p>}

        <div className="field" style={{ maxWidth: 360 }}>
          <input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search by name, email or phone…"
          />
        </div>

        {formOpen && (
          <Modal title={editingId ? "Edit customer" : "Add customer"} onClose={closeForm}>
            <form onSubmit={handleSubmit}>
              <div className="form-grid-2">
                <div className="field">
                  <label>First name</label>
                  <input
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label>Last name</label>
                  <input value={lastName} onChange={(e) => setLastName(e.target.value)} />
                </div>
              </div>
              <div className="field">
                <label>Email</label>
                <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
              </div>
              <div className="field">
                <label>Phone</label>
                <input value={phone} onChange={(e) => setPhone(e.target.value)} />
              </div>
              <div className="field">
                <label>Notes</label>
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

        {pinOpen && (
          <PinConfirmModal
            onConfirm={(staff) => performSave(staff)}
            onCancel={() => setPinOpen(false)}
          />
        )}

        {historyOpen && historyCustomer && (
          <Modal
            title={`Appointment history — ${customerFullName(historyCustomer)}`}
            onClose={closeHistory}
          >
            {historyLoading ? (
              <p>Loading…</p>
            ) : historyError ? (
              <p className="error-text">{historyError}</p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 20, maxHeight: "60vh", overflowY: "auto" }}>
                <div>
                  <h4 style={{ margin: "0 0 8px" }}>Upcoming</h4>
                  {upcomingAppointments.length === 0 ? (
                    <p style={{ color: "#888", margin: 0 }}>No upcoming appointments.</p>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                      {upcomingAppointments.map((appt) => (
                        <div key={appt.id} style={{ borderBottom: "1px solid #eee", paddingBottom: 8 }}>
                          <div style={{ fontWeight: 600 }}>
                            {formatApptDateTime(appt.start_time)}
                            {statusLabel(appt.status) && (
                              <span
                                style={{
                                  marginLeft: 8,
                                  fontSize: 12,
                                  fontWeight: 600,
                                  color: appt.status === "cancelled" ? "#c0392b" : "#b35c00",
                                }}
                              >
                                {statusLabel(appt.status)}
                              </span>
                            )}
                          </div>
                          <div style={{ color: "#666", fontSize: 13 }}>
                            {appt.serviceNames.length > 0 ? summarizeServiceNames(appt.serviceNames) : "No services"}
                            {appt.staffName && ` · with ${appt.staffName}`}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <h4 style={{ margin: "0 0 8px" }}>Past</h4>
                  {pastAppointments.length === 0 ? (
                    <p style={{ color: "#888", margin: 0 }}>No past appointments.</p>
                  ) : (
                    <>
                      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                        {pastAppointments.map((appt) => (
                          <div key={appt.id} style={{ borderBottom: "1px solid #eee", paddingBottom: 8 }}>
                            <div style={{ fontWeight: 600 }}>
                              {formatApptDateTime(appt.start_time)}
                              {statusLabel(appt.status) && (
                                <span
                                  style={{
                                    marginLeft: 8,
                                    fontSize: 12,
                                    fontWeight: 600,
                                    color: appt.status === "cancelled" ? "#c0392b" : "#b35c00",
                                  }}
                                >
                                  {statusLabel(appt.status)}
                                </span>
                              )}
                            </div>
                            <div style={{ color: "#666", fontSize: 13 }}>
                              {appt.serviceNames.length > 0 ? summarizeServiceNames(appt.serviceNames) : "No services"}
                              {appt.staffName && ` · with ${appt.staffName}`}
                            </div>
                          </div>
                        ))}
                      </div>
                      {pastHasMore && (
                        <button
                          type="button"
                          onClick={loadMorePast}
                          disabled={pastLoadingMore}
                          style={{ marginTop: 10 }}
                        >
                          {pastLoadingMore ? "Loading…" : "Load more"}
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            )}
          </Modal>
        )}

        <div className="card">
          {loading ? (
            <p>Loading…</p>
          ) : customers.length === 0 ? (
            <p>{search ? "No customers match that search." : "No customers added yet."}</p>
          ) : (
            <>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Email</th>
                      <th>Phone</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {customers.map((c) => (
                      <tr key={c.id}>
                        <td style={{ whiteSpace: "nowrap" }}>
                          <button
                            type="button"
                            className="customer-name-link"
                            onClick={() => openHistory(c)}
                            title="See this customer's appointment history"
                          >
                            {customerFullName(c)}
                          </button>
                        </td>
                        <td>{c.email}</td>
                        <td style={{ whiteSpace: "nowrap" }}>{c.phone}</td>
                        <td style={{ display: "flex", gap: 6, whiteSpace: "nowrap" }}>
                          <button type="button" onClick={() => openEditForm(c)}>
                            Edit
                          </button>
                          {isAdmin && (
                            <button type="button" onClick={() => handleDelete(c.id)}>
                              Remove
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: 8,
                  marginTop: 12,
                  fontSize: 14,
                  color: "#666",
                }}
              >
                <span>
                  {rangeStart}–{rangeEnd} of {totalCount}
                </span>
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <button
                    type="button"
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                    disabled={page === 0}
                  >
                    Previous
                  </button>
                  <span>
                    Page {page + 1} of {pageCount}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
                    disabled={page + 1 >= pageCount}
                  >
                    Next
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </>
  );
}

export default function CustomersPage() {
  return (
    <AuthGuard>
      <CustomersPageInner />
    </AuthGuard>
  );
}
