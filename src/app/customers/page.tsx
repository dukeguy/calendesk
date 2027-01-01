"use client";

import { useEffect, useState, FormEvent, ReactNode } from "react";
import { useRouter } from "next/navigation";
import AuthGuard from "@/components/AuthGuard";
import NavBar from "@/components/NavBar";
import PinConfirmModal from "@/components/PinConfirmModal";
import {
  supabase,
  Customer,
  Staff,
  AppointmentStatus,
  EmailSettings,
  customerFullName,
} from "@/lib/supabaseClient";
import { useCurrentStaff } from "@/lib/useCurrentStaff";
import { logKioskAction } from "@/lib/logKioskAction";
import { sendAppointmentEmail } from "@/lib/email/sendAppointmentEmail";
import { summarizeServiceNames } from "@/lib/serviceNameSummary";
import { toProperCase } from "@/lib/textCase";

const PAGE_SIZE = 50;
const PAST_PAGE_SIZE = 20;

type HistoryService = { name: string; price: number | null };

type HistoryAppointment = {
  id: string;
  start_time: string;
  end_time: string;
  notes: string | null;
  staffName: string | null;
  services: HistoryService[];
  totalPrice: number | null;
  status: AppointmentStatus;
  // Who cancelled/marked-no-show this appointment and when (only meaningful
  // while status isn't "booked"), and who last rescheduled its date/time.
  statusChangedByName: string | null;
  statusChangedAt: string | null;
  rescheduledByName: string | null;
  rescheduledAt: string | null;
};

type HistoryRow = {
  id: string;
  start_time: string;
  end_time: string;
  notes: string | null;
  status: AppointmentStatus;
  staff: { full_name: string } | null;
  status_changed_at: string | null;
  status_changed_staff: { full_name: string } | null;
  rescheduled_at: string | null;
  rescheduled_staff: { full_name: string } | null;
  appointment_services: {
    position: number | null;
    services: { name: string; price: number | null } | null;
  }[];
};

function mapHistoryRow(row: HistoryRow): HistoryAppointment {
  const services = [...(row.appointment_services ?? [])]
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
    .map((link) => link.services)
    .filter((s): s is HistoryService => !!s);
  const totalPrice = services.some((s) => s.price != null)
    ? services.reduce((sum, s) => sum + (s.price ?? 0), 0)
    : null;

  return {
    id: row.id,
    start_time: row.start_time,
    end_time: row.end_time,
    notes: row.notes,
    staffName: row.staff?.full_name ?? null,
    services,
    totalPrice,
    status: row.status,
    statusChangedByName: row.status_changed_staff?.full_name ?? null,
    statusChangedAt: row.status_changed_at,
    rescheduledByName: row.rescheduled_staff?.full_name ?? null,
    rescheduledAt: row.rescheduled_at,
  };
}

/** "£12.50" — used for an appointment's total price. */
function formatPrice(amount: number): string {
  return `£${amount.toFixed(2)}`;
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

/** "2026-12-28" — for the patch test date input's "Today" shortcut. */
function todayDateString(): string {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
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
  const router = useRouter();
  // Renamed on destructure — needed for non-kiosk "who did this" attribution
  // on cancel/no-show changes, alongside the existing isAdmin/isKiosk flags.
  const { isAdmin, isKiosk, staff: loggedInStaff } = useCurrentStaff();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [page, setPage] = useState(0);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  // No-show/cancellation counts for the customers currently on screen, keyed
  // by customer id — used to show a badge next to each name so a
  // problem-booking pattern is visible without opening their full history.
  const [issueCounts, setIssueCounts] = useState<
    Record<string, { cancelled: number; noShow: number }>
  >({});
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [contactOptOut, setContactOptOut] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [patchTestAt, setPatchTestAt] = useState("");
  const [patchTestNotes, setPatchTestNotes] = useState("");
  const [birthday, setBirthday] = useState("");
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
  // Which kinds of customer email are switched on — read once so a status
  // change made from here can offer the same cancelled/no-show email the
  // Calendar page offers. null while still loading; treated as "off" until
  // it arrives so we never offer an email based on a guess.
  const [emailSettings, setEmailSettings] = useState<EmailSettings | null>(null);
  // Set while a kiosk device is waiting on a PIN to confirm a status change
  // or delete made from the appointment history list below.
  const [apptPinAction, setApptPinAction] = useState<
    | { type: "status"; appt: HistoryAppointment; newStatus: AppointmentStatus }
    | { type: "delete"; appt: HistoryAppointment }
    | null
  >(null);

  useEffect(() => {
    supabase
      .from("email_settings")
      .select("*")
      .eq("id", 1)
      .single()
      .then(({ data }) => {
        if (data) setEmailSettings(data as EmailSettings);
      });
  }, []);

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
      await loadIssueCounts((data ?? []).map((c) => c.id));
    }
    setLoading(false);
  }

  // Counts how many cancelled/no-show appointments each of the given
  // customers has on record (any date — a cancellation can be for a future
  // appointment too), for the no-show/cancellation badge next to their name.
  async function loadIssueCounts(customerIds: string[]) {
    if (customerIds.length === 0) {
      setIssueCounts({});
      return;
    }

    const { data, error } = await supabase
      .from("appointments")
      .select("customer_id, status")
      .in("customer_id", customerIds)
      .in("status", ["cancelled", "no_show"]);

    if (error || !data) return;

    const counts: Record<string, { cancelled: number; noShow: number }> = {};
    for (const row of data as { customer_id: string; status: AppointmentStatus }[]) {
      const entry = counts[row.customer_id] ?? { cancelled: 0, noShow: 0 };
      if (row.status === "cancelled") entry.cancelled += 1;
      else if (row.status === "no_show") entry.noShow += 1;
      counts[row.customer_id] = entry;
    }
    setIssueCounts(counts);
  }

  // A small pill showing a customer's cancelled/no-show count, or nothing if
  // they have none. Amber when they have any no-shows (missed with no
  // warning — the more disruptive of the two), red when it's cancellations
  // only. Hover text gives the breakdown.
  function renderIssueBadge(customerId: string) {
    const counts = issueCounts[customerId];
    if (!counts || (counts.cancelled === 0 && counts.noShow === 0)) return null;

    const parts: string[] = [];
    if (counts.noShow > 0) parts.push(`${counts.noShow} no-show${counts.noShow === 1 ? "" : "s"}`);
    if (counts.cancelled > 0) parts.push(`${counts.cancelled} cancelled`);

    return (
      <span
        title={parts.join(" · ")}
        style={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          minWidth: 18,
          height: 18,
          padding: "0 5px",
          marginLeft: 8,
          borderRadius: 9,
          fontSize: 11,
          fontWeight: 700,
          color: "#fff",
          background: counts.noShow > 0 ? "#b35c00" : "#c0392b",
          verticalAlign: "middle",
        }}
      >
        {counts.cancelled + counts.noShow}
      </span>
    );
  }

  // Small text pills for the two per-customer flags set in the edit form —
  // shown to every staff member (not just admins) since both affect how
  // they should handle this customer, even though only an admin can
  // change "Blocked" itself. Lives in its own "Status" table column (not
  // tucked into the Name cell) so a flag can't be missed on a long name,
  // and so it's scannable down the whole list at a glance.
  function renderStatusBadges(c: Customer) {
    if (!c.blocked && !c.contact_opt_out) return <span style={{ color: "#aaa" }}>—</span>;
    return (
      <>
        {c.blocked && (
          <span
            title="Can't be booked into any new appointment"
            style={{
              display: "inline-block",
              marginRight: 6,
              padding: "1px 6px",
              borderRadius: 9,
              fontSize: 11,
              fontWeight: 700,
              color: "#fff",
              background: "#c0392b",
              verticalAlign: "middle",
            }}
          >
            Blocked
          </span>
        )}
        {c.contact_opt_out && (
          <span
            title="No confirmation, reminder or thank-you emails/texts"
            style={{
              display: "inline-block",
              padding: "1px 6px",
              borderRadius: 9,
              fontSize: 11,
              fontWeight: 700,
              color: "#555",
              background: "#e2e2e2",
              verticalAlign: "middle",
            }}
          >
            No contact
          </span>
        )}
      </>
    );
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
    setContactOptOut(false);
    setBlocked(false);
    setPatchTestAt("");
    setPatchTestNotes("");
    setBirthday("");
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
    setContactOptOut(c.contact_opt_out);
    setBlocked(c.blocked);
    setPatchTestAt(c.patch_test_at ?? "");
    setPatchTestNotes(c.patch_test_notes ?? "");
    setBirthday(c.birthday ?? "");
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
      first_name: toProperCase(firstName.trim()),
      last_name: lastName.trim() ? toProperCase(lastName.trim()) : null,
      email: email || null,
      phone: phone || null,
      notes: notes || null,
      contact_opt_out: contactOptOut,
      patch_test_at: patchTestAt || null,
      patch_test_notes: patchTestNotes || null,
      birthday: birthday || null,
      // Only an admin's save can include blocked — the checkbox itself is
      // hidden from non-admins (see the form below), but leaving this off
      // their payload entirely means a non-admin's edit can never touch
      // the column at all, rather than relying on it happening to resend
      // an unchanged value. The database trigger (migration 027) would
      // reject an actual change from a non-admin either way.
      ...(isAdmin ? { blocked } : {}),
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
    "id, start_time, end_time, notes, status, staff:staff_id(full_name), status_changed_at, status_changed_staff:staff!status_changed_by(full_name), rescheduled_at, rescheduled_staff:staff!rescheduled_by(full_name), appointment_services(position, services:service_id(name,price))";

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

  function isApptPast(appt: HistoryAppointment): boolean {
    return new Date(appt.start_time).getTime() < Date.now();
  }

  // Patches just the status field on whichever list (upcoming or past)
  // currently holds this appointment, rather than re-fetching the whole
  // history — a full reload would briefly swap the list out for a loading
  // state and isn't needed anyway, since this is exactly what the server
  // now holds.
  function applyStatusLocally(
    apptId: string,
    newStatus: AppointmentStatus,
    changedByName: string | null,
    changedAt: string
  ) {
    const patch = { status: newStatus, statusChangedByName: changedByName, statusChangedAt: changedAt };
    setUpcomingAppointments((prev) => prev.map((a) => (a.id === apptId ? { ...a, ...patch } : a)));
    setPastAppointments((prev) => prev.map((a) => (a.id === apptId ? { ...a, ...patch } : a)));
  }

  function requestStatusChange(appt: HistoryAppointment, newStatus: AppointmentStatus) {
    const label = newStatus === "booked" ? "booked" : newStatus === "cancelled" ? "cancelled" : "a no-show";
    if (!confirm(`Mark this appointment as ${label}?`)) return;
    if (isKiosk) {
      setApptPinAction({ type: "status", appt, newStatus });
      return;
    }
    performStatusChange(appt, newStatus);
  }

  async function performStatusChange(appt: HistoryAppointment, newStatus: AppointmentStatus, confirmedBy?: Staff) {
    setApptPinAction(null);

    // Whoever is actually confirming this — the kiosk PIN holder if it came
    // through that flow, otherwise whichever staff member is logged in.
    const actor = confirmedBy ?? loggedInStaff;
    const changedAt = new Date().toISOString();

    const { error } = await supabase
      .from("appointments")
      .update({ status: newStatus, status_changed_by: actor?.id ?? null, status_changed_at: changedAt })
      .eq("id", appt.id);
    if (error) {
      setHistoryError(error.message);
      return;
    }

    if (confirmedBy) {
      await logKioskAction({
        staffId: confirmedBy.id,
        action:
          newStatus === "cancelled"
            ? "appointment_cancel"
            : newStatus === "no_show"
            ? "appointment_no_show"
            : "appointment_restore_booked",
        recordId: appt.id,
      });
    }

    applyStatusLocally(appt.id, newStatus, actor?.full_name ?? null, changedAt);

    const sendsForStatus =
      newStatus === "cancelled"
        ? emailSettings?.send_cancelled
        : newStatus === "no_show"
        ? emailSettings?.send_no_show
        : false; // no email for reverting back to "booked" — nothing to tell the customer

    if (historyCustomer?.email && !historyCustomer.contact_opt_out && sendsForStatus) {
      const customerName = customerFullName(historyCustomer) || "there";
      const verb = newStatus === "cancelled" ? "cancelled" : "marked as a no-show";
      if (confirm(`Email ${customerName} that this appointment was ${verb}?`)) {
        sendAppointmentEmail({
          kind: newStatus === "cancelled" ? "cancelled" : "no_show",
          to: historyCustomer.email,
          customerName,
          staffName: appt.staffName,
          serviceNames: appt.services.map((s) => s.name),
          startTime: new Date(appt.start_time).toISOString(),
          endTime: new Date(appt.end_time).toISOString(),
          recurrenceNote: null,
        });
      }
    }
  }

  function requestDeleteAppointment(appt: HistoryAppointment) {
    if (!confirm("Delete this appointment? This can't be undone.")) return;
    if (isKiosk) {
      setApptPinAction({ type: "delete", appt });
      return;
    }
    performDeleteAppointment(appt);
  }

  async function performDeleteAppointment(appt: HistoryAppointment, confirmedBy?: Staff) {
    setApptPinAction(null);

    const { error } = await supabase.from("appointments").delete().eq("id", appt.id);
    if (error) {
      setHistoryError(error.message);
      return;
    }

    if (confirmedBy) {
      await logKioskAction({ staffId: confirmedBy.id, action: "appointment_delete", recordId: appt.id });
    }

    if (historyCustomer?.email && !historyCustomer.contact_opt_out && emailSettings?.send_cancelled) {
      const customerName = customerFullName(historyCustomer) || "there";
      if (confirm(`Email ${customerName} that this appointment was cancelled?`)) {
        sendAppointmentEmail({
          kind: "cancelled",
          to: historyCustomer.email,
          customerName,
          staffName: appt.staffName,
          serviceNames: appt.services.map((s) => s.name),
          startTime: new Date(appt.start_time).toISOString(),
          endTime: new Date(appt.end_time).toISOString(),
          recurrenceNote: null,
        });
      }
    }

    setUpcomingAppointments((prev) => prev.filter((a) => a.id !== appt.id));
    setPastAppointments((prev) => prev.filter((a) => a.id !== appt.id));
  }

  // One appointment row in the history list, with its detail and actions —
  // a plain function (not a component) called from both the Upcoming and
  // Past .map() calls below, so there's one copy of the markup but no risk
  // of React treating it as a remounting component on every render.
  function renderApptRow(appt: HistoryAppointment) {
    return (
      <div key={appt.id} style={{ border: "1px solid #eee", borderRadius: 6, padding: "8px 10px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, flexWrap: "wrap" }}>
          <div>
            <div style={{ fontWeight: 600 }}>
              {appt.status === "booked" ? (
                <button
                  type="button"
                  className="customer-name-link"
                  style={{ fontWeight: 600, fontSize: "inherit" }}
                  onClick={() => router.push(`/calendar?appt=${appt.id}`)}
                  title="Open this appointment on the Calendar"
                >
                  {formatApptDateTime(appt.start_time)}
                </button>
              ) : (
                formatApptDateTime(appt.start_time)
              )}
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
              {appt.services.length > 0
                ? summarizeServiceNames(appt.services.map((s) => s.name))
                : "No services"}
              {appt.staffName && ` · with ${appt.staffName}`}
              {appt.totalPrice != null && ` · ${formatPrice(appt.totalPrice)}`}
            </div>
            {appt.notes && (
              <div style={{ color: "#888", fontSize: 12, marginTop: 4, fontStyle: "italic" }}>
                {appt.notes}
              </div>
            )}
            {appt.status !== "booked" && appt.statusChangedAt && (
              <div style={{ color: "#888", fontSize: 12, marginTop: 4 }}>
                {appt.status === "cancelled" ? "Cancelled" : "Marked as a no-show"} by{" "}
                {appt.statusChangedByName ?? "someone no longer on staff"} on{" "}
                {formatApptDateTime(appt.statusChangedAt)}
              </div>
            )}
            {appt.rescheduledAt && (
              <div style={{ color: "#888", fontSize: 12, marginTop: 4 }}>
                Last rescheduled by {appt.rescheduledByName ?? "someone no longer on staff"} on{" "}
                {formatApptDateTime(appt.rescheduledAt)}
              </div>
            )}
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {appt.status !== "booked" && (
              <button type="button" onClick={() => requestStatusChange(appt, "booked")}>
                Mark booked
              </button>
            )}
            {appt.status !== "cancelled" && (
              <button
                type="button"
                onClick={() => requestStatusChange(appt, "cancelled")}
                style={{ color: "#b35c00" }}
              >
                Cancel
              </button>
            )}
            {appt.status !== "no_show" && isApptPast(appt) && (
              <button
                type="button"
                onClick={() => requestStatusChange(appt, "no_show")}
                style={{ color: "#b35c00" }}
              >
                No show
              </button>
            )}
            {isAdmin && (
              <button
                type="button"
                onClick={() => requestDeleteAppointment(appt)}
                style={{ color: "#c0392b" }}
              >
                Delete
              </button>
            )}
          </div>
        </div>
      </div>
    );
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
              <div className="form-grid-2">
                <div className="field">
                  <label>Birthday (day &amp; month only — any year is fine)</label>
                  <input type="date" value={birthday} onChange={(e) => setBirthday(e.target.value)} />
                </div>
                <div className="field">
                  <label>Last patch tested</label>
                  <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <input
                      type="date"
                      value={patchTestAt}
                      onChange={(e) => setPatchTestAt(e.target.value)}
                      style={{ flex: 1 }}
                    />
                    <button type="button" onClick={() => setPatchTestAt(todayDateString())}>
                      Today
                    </button>
                  </div>
                </div>
              </div>
              <div className="field">
                <label>Patch test notes (which product/treatment, any reaction)</label>
                <textarea
                  value={patchTestNotes}
                  onChange={(e) => setPatchTestNotes(e.target.value)}
                  rows={2}
                />
              </div>
              <div className="field">
                <label style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 400 }}>
                  <input
                    type="checkbox"
                    checked={contactOptOut}
                    onChange={(e) => setContactOptOut(e.target.checked)}
                  />
                  Don&rsquo;t contact this customer (no confirmation, reminder or
                  thank-you emails/texts)
                </label>
              </div>
              {isAdmin && (
                <div className="field">
                  <label style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 400 }}>
                    <input
                      type="checkbox"
                      checked={blocked}
                      onChange={(e) => setBlocked(e.target.checked)}
                    />
                    Blocked — can&rsquo;t be booked into any new appointment{" "}
                    <span style={{ color: "#6d28d9", fontSize: 12, fontWeight: 600 }}>
                      Admin only
                    </span>
                  </label>
                </div>
              )}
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

        {apptPinAction && (
          <PinConfirmModal
            onConfirm={(staff) =>
              apptPinAction.type === "status"
                ? performStatusChange(apptPinAction.appt, apptPinAction.newStatus, staff)
                : performDeleteAppointment(apptPinAction.appt, staff)
            }
            onCancel={() => setApptPinAction(null)}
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
                      {upcomingAppointments.map(renderApptRow)}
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
                        {pastAppointments.map(renderApptRow)}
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
                      <th>Status</th>
                      <th>Notes</th>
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
                          {renderIssueBadge(c.id)}
                        </td>
                        <td>{c.email}</td>
                        <td style={{ whiteSpace: "nowrap" }}>{c.phone}</td>
                        <td style={{ whiteSpace: "nowrap" }}>{renderStatusBadges(c)}</td>
                        <td
                          style={{
                            maxWidth: 220,
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                            color: c.notes ? undefined : "#aaa",
                          }}
                          title={c.notes ?? undefined}
                        >
                          {c.notes || "—"}
                        </td>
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
