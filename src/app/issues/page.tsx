"use client";

import { useEffect, useMemo, useState } from "react";
import AuthGuard from "@/components/AuthGuard";
import NavBar from "@/components/NavBar";
import {
  supabase,
  Staff,
  WeeklyShift,
  ShiftOverride,
  IssueAcknowledgement,
  customerFullName,
} from "@/lib/supabaseClient";
import { useCurrentStaff } from "@/lib/useCurrentStaff";
import { getEffectiveShift, isoDate } from "@/lib/shifts";

// The first kind of "issue" this page knows about: a booked appointment
// falling on a day its staff member isn't actually working — whether
// that's because of a one-off day-off override, a UK bank holiday (see
// bankHolidays.ts), or simply a day outside their weekly schedule. More
// issue types can be added here over time (each just needs its own
// detection pass below, feeding the same flat `issues` list), without
// staff having to learn a new place to look for each one.
//
// Some of these are expected and fine (a regular double-booking-on-a-
// holiday that the salon is happy to honour) — "acknowledge" records that a
// staff member has looked at this specific appointment and signed off on
// it, so it drops out of the default "Live" view without needing to be
// deleted or rebooked. See issue_acknowledgements (migration 031).

type AppointmentRow = {
  id: string;
  staff_id: string | null;
  customer_id: string | null;
  start_time: string;
  end_time: string;
  status: string;
  staff: { full_name: string } | null;
  customers: { first_name: string; last_name: string | null; phone: string | null } | null;
  appointment_services: { position: number; services: { name: string } | null }[];
};

type AcknowledgementRow = IssueAcknowledgement & {
  staff: { full_name: string } | null;
};

type IssueReasonType = "holiday" | "override" | "none";

type Issue = {
  id: string;
  date: Date;
  startTime: string;
  endTime: string;
  staffId: string;
  staffName: string;
  customerName: string;
  customerPhone: string | null;
  serviceSummary: string;
  reason: string;
  reasonType: IssueReasonType;
  acknowledgement: AcknowledgementRow | null;
};

type IssueFilter = "live" | "acknowledged" | "all";

const FILTER_LABELS: Record<IssueFilter, string> = {
  live: "Live",
  acknowledged: "Acknowledged",
  all: "All",
};

const REASON_TYPE_LABELS: Record<IssueReasonType, string> = {
  holiday: "UK bank holiday",
  override: "Marked as off",
  none: "Not scheduled that day",
};

function serviceSummary(row: AppointmentRow): string {
  return row.appointment_services
    .slice()
    .sort((a, b) => a.position - b.position)
    .map((s) => s.services?.name)
    .filter(Boolean)
    .join(", ");
}

function formatDate(date: Date): string {
  return date.toLocaleDateString("en-GB", { weekday: "short", day: "2-digit", month: "short", year: "numeric" });
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-GB", { hour: "numeric", minute: "2-digit" });
}

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

function IssuesPageInner() {
  const { staff: loggedInStaff } = useCurrentStaff();
  const [staff, setStaff] = useState<Staff[]>([]);
  const [weeklyShifts, setWeeklyShifts] = useState<WeeklyShift[]>([]);
  const [overrides, setOverrides] = useState<ShiftOverride[]>([]);
  const [appointments, setAppointments] = useState<AppointmentRow[]>([]);
  const [acknowledgements, setAcknowledgements] = useState<AcknowledgementRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showPast, setShowPast] = useState(false);
  const [filter, setFilter] = useState<IssueFilter>("live");
  const [actioningId, setActioningId] = useState<string | null>(null);
  const [staffFilter, setStaffFilter] = useState<string>("all");
  const [reasonTypeFilter, setReasonTypeFilter] = useState<IssueReasonType | "all">("all");
  const [customerQuery, setCustomerQuery] = useState("");
  const [serviceQuery, setServiceQuery] = useState("");

  async function load() {
    setLoading(true);
    setError(null);

    const [staffRes, weeklyRes, overridesRes, ackRes] = await Promise.all([
      supabase.from("staff").select("*").order("position"),
      supabase.from("staff_weekly_shifts").select("*"),
      supabase.from("staff_shift_overrides").select("*"),
      supabase.from("issue_acknowledgements").select("*, staff:acknowledged_by_staff_id(full_name)"),
    ]);
    if (staffRes.error) { setError(staffRes.error.message); setLoading(false); return; }
    if (weeklyRes.error) { setError(weeklyRes.error.message); setLoading(false); return; }
    if (overridesRes.error) { setError(overridesRes.error.message); setLoading(false); return; }
    if (ackRes.error) { setError(ackRes.error.message); setLoading(false); return; }
    setStaff((staffRes.data ?? []) as Staff[]);
    setWeeklyShifts((weeklyRes.data ?? []) as WeeklyShift[]);
    setOverrides((overridesRes.data ?? []) as ShiftOverride[]);
    setAcknowledgements((ackRes.data ?? []) as unknown as AcknowledgementRow[]);

    // Same .range() paging as the Calendar page's own appointment fetch —
    // Supabase caps/truncates a single unranged request at 1000 rows, so
    // without this, a large enough table would silently drop bookings
    // (including ones with an issue) rather than error.
    const PAGE_SIZE = 1000;
    const rows: AppointmentRow[] = [];
    for (let from = 0; ; from += PAGE_SIZE) {
      const { data, error: fetchError } = await supabase
        .from("appointments")
        .select(
          "id, staff_id, customer_id, start_time, end_time, status, staff:staff_id(full_name), customers:customer_id(first_name,last_name,phone), appointment_services(position, services:service_id(name))"
        )
        .eq("status", "booked")
        .not("staff_id", "is", null)
        .order("start_time", { ascending: true })
        .range(from, from + PAGE_SIZE - 1);

      if (fetchError) {
        setError(fetchError.message);
        setLoading(false);
        return;
      }
      const page = (data ?? []) as unknown as AppointmentRow[];
      rows.push(...page);
      if (page.length < PAGE_SIZE) break;
    }
    setAppointments(rows);
    setLoading(false);
  }

  useEffect(() => {
    load();
  }, []);

  async function acknowledge(appointmentId: string) {
    setActioningId(appointmentId);
    const { data, error: ackError } = await supabase
      .from("issue_acknowledgements")
      .upsert({ appointment_id: appointmentId, acknowledged_by_staff_id: loggedInStaff?.id ?? null }, { onConflict: "appointment_id" })
      .select("*, staff:acknowledged_by_staff_id(full_name)")
      .single();
    if (ackError) {
      setError(ackError.message);
      setActioningId(null);
      return;
    }
    setAcknowledgements((prev) => [...prev.filter((a) => a.appointment_id !== appointmentId), data as unknown as AcknowledgementRow]);
    setActioningId(null);
  }

  async function unacknowledge(appointmentId: string) {
    setActioningId(appointmentId);
    const { error: deleteError } = await supabase
      .from("issue_acknowledgements")
      .delete()
      .eq("appointment_id", appointmentId);
    if (deleteError) {
      setError(deleteError.message);
      setActioningId(null);
      return;
    }
    setAcknowledgements((prev) => prev.filter((a) => a.appointment_id !== appointmentId));
    setActioningId(null);
  }

  const allIssues = useMemo<Issue[]>(() => {
    const staffById = new Map(staff.map((s) => [s.id, s]));
    const ackByAppointment = new Map(acknowledgements.map((a) => [a.appointment_id, a]));
    const today = isoDate(new Date());
    const list: Issue[] = [];

    for (const row of appointments) {
      if (!row.staff_id) continue;
      const staffMember = staffById.get(row.staff_id);
      if (!staffMember) continue;

      const date = new Date(row.start_time);
      if (!showPast && isoDate(date) < today) continue;

      const shift = getEffectiveShift(staffMember, date, weeklyShifts, overrides);
      if (shift.working) continue;

      let reason: string;
      let reasonType: IssueReasonType;
      if (shift.source === "holiday") {
        reason = `UK bank holiday – ${shift.holidayName}`;
        reasonType = "holiday";
      } else if (shift.source === "override") {
        reason = `${staffMember.full_name} is marked as off that day`;
        reasonType = "override";
      } else {
        reason = `${staffMember.full_name} isn't scheduled to work that day`;
        reasonType = "none";
      }

      list.push({
        id: row.id,
        date,
        startTime: row.start_time,
        endTime: row.end_time,
        staffId: staffMember.id,
        staffName: staffMember.full_name,
        customerName: row.customers ? customerFullName(row.customers) : "Unknown customer",
        customerPhone: row.customers?.phone ?? null,
        serviceSummary: serviceSummary(row),
        reason,
        reasonType,
        acknowledgement: ackByAppointment.get(row.id) ?? null,
      });
    }

    list.sort((a, b) => a.startTime.localeCompare(b.startTime));
    return list;
  }, [appointments, staff, weeklyShifts, overrides, acknowledgements, showPast]);

  const liveCount = allIssues.filter((i) => !i.acknowledgement).length;

  const staffWithIssues = useMemo(() => {
    const byId = new Map<string, string>();
    for (const issue of allIssues) byId.set(issue.staffId, issue.staffName);
    return Array.from(byId.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [allIssues]);

  const hasColumnFilters =
    staffFilter !== "all" || reasonTypeFilter !== "all" || customerQuery.trim() !== "" || serviceQuery.trim() !== "";

  function clearColumnFilters() {
    setStaffFilter("all");
    setReasonTypeFilter("all");
    setCustomerQuery("");
    setServiceQuery("");
  }

  const issues = useMemo(() => {
    let list = allIssues;
    if (filter === "live") list = list.filter((i) => !i.acknowledgement);
    else if (filter === "acknowledged") list = list.filter((i) => i.acknowledgement);

    if (staffFilter !== "all") list = list.filter((i) => i.staffId === staffFilter);
    if (reasonTypeFilter !== "all") list = list.filter((i) => i.reasonType === reasonTypeFilter);
    const customerNeedle = customerQuery.trim().toLowerCase();
    if (customerNeedle) {
      list = list.filter(
        (i) =>
          i.customerName.toLowerCase().includes(customerNeedle) ||
          (i.customerPhone ?? "").toLowerCase().includes(customerNeedle)
      );
    }
    const serviceNeedle = serviceQuery.trim().toLowerCase();
    if (serviceNeedle) {
      list = list.filter((i) => i.serviceSummary.toLowerCase().includes(serviceNeedle));
    }

    return list;
  }, [allIssues, filter, staffFilter, reasonTypeFilter, customerQuery, serviceQuery]);

  return (
    <>
      <NavBar />
      <div className="page">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
          <h2 style={{ margin: 0 }}>
            Issues{liveCount > 0 && <span style={{ color: "#c0392b" }}> ({liveCount} live)</span>}
          </h2>
          <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 400 }}>
              <input type="checkbox" checked={showPast} onChange={(e) => setShowPast(e.target.checked)} />
              Show past issues too
            </label>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {(["live", "acknowledged", "all"] as IssueFilter[]).map((f) => (
                <button
                  key={f}
                  type="button"
                  className={filter === f ? "active-view" : undefined}
                  onClick={() => setFilter(f)}
                >
                  {FILTER_LABELS[f]}
                </button>
              ))}
            </div>
          </div>
        </div>

        <p style={{ color: "#666", marginTop: 8 }}>
          Bookings that land on a day their staff member isn&apos;t actually working — a day off, a UK bank
          holiday, or simply outside their weekly schedule. Acknowledge one you&apos;re happy to leave as-is so
          it drops out of the default Live view. More kinds of issue may show up here over time.
        </p>

        {error && <div className="card" style={{ color: "#c0392b" }}>{error}</div>}

        <div style={{ display: "flex", alignItems: "flex-end", gap: 14, flexWrap: "wrap", margin: "12px 0" }}>
          <div>
            <label style={{ display: "block", fontSize: 12, color: "#666", marginBottom: 4 }}>Staff</label>
            <select value={staffFilter} onChange={(e) => setStaffFilter(e.target.value)}>
              <option value="all">All staff</option>
              {staffWithIssues.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label style={{ display: "block", fontSize: 12, color: "#666", marginBottom: 4 }}>Reason</label>
            <select
              value={reasonTypeFilter}
              onChange={(e) => setReasonTypeFilter(e.target.value as IssueReasonType | "all")}
            >
              <option value="all">All reasons</option>
              {(Object.keys(REASON_TYPE_LABELS) as IssueReasonType[]).map((rt) => (
                <option key={rt} value={rt}>
                  {REASON_TYPE_LABELS[rt]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label style={{ display: "block", fontSize: 12, color: "#666", marginBottom: 4 }}>Customer</label>
            <input
              value={customerQuery}
              onChange={(e) => setCustomerQuery(e.target.value)}
              placeholder="Name or phone…"
              style={{ minWidth: 160 }}
            />
          </div>
          <div>
            <label style={{ display: "block", fontSize: 12, color: "#666", marginBottom: 4 }}>Service</label>
            <input
              value={serviceQuery}
              onChange={(e) => setServiceQuery(e.target.value)}
              placeholder="Service name…"
              style={{ minWidth: 160 }}
            />
          </div>
          {hasColumnFilters && (
            <button type="button" onClick={clearColumnFilters}>
              Clear filters
            </button>
          )}
        </div>

        {loading ? (
          <p>Loading…</p>
        ) : issues.length === 0 ? (
          <div className="card">
            No {filter === "all" ? "" : `${FILTER_LABELS[filter].toLowerCase()} `}issues found
            {hasColumnFilters ? " matching these filters" : showPast ? "" : " from today onwards"}. Nice and tidy.
          </div>
        ) : (
          <div className="card table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Time</th>
                  <th>Staff</th>
                  <th>Customer</th>
                  <th>Service</th>
                  <th>Reason</th>
                </tr>
              </thead>
              <tbody>
                {issues.map((issue) => (
                  <tr key={issue.id} style={issue.acknowledgement ? { opacity: 0.6 } : undefined}>
                    <td style={{ whiteSpace: "nowrap" }}>{formatDate(issue.date)}</td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      {formatTime(issue.startTime)}–{formatTime(issue.endTime)}
                    </td>
                    <td>{issue.staffName}</td>
                    <td>
                      {issue.customerName}
                      {issue.customerPhone && (
                        <div style={{ fontSize: 12, color: "#999" }}>{issue.customerPhone}</div>
                      )}
                    </td>
                    <td>{issue.serviceSummary || "—"}</td>
                    <td style={{ minWidth: 200 }}>
                      <span
                        style={{
                          display: "inline-block",
                          padding: "3px 10px",
                          borderRadius: 999,
                          fontSize: 12,
                          fontWeight: 600,
                          background: "#f59e0b",
                          color: "#1a1a1a",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {issue.reason}
                      </span>
                      {issue.acknowledgement && (
                        <div style={{ fontSize: 12, color: "#999", marginTop: 4 }}>
                          Acknowledged by {issue.acknowledgement.staff?.full_name ?? "someone"} on{" "}
                          {formatDateTime(issue.acknowledgement.acknowledged_at)}
                        </div>
                      )}
                      <div style={{ marginTop: 6 }}>
                        {issue.acknowledgement ? (
                          <button
                            type="button"
                            disabled={actioningId === issue.id}
                            onClick={() => unacknowledge(issue.id)}
                          >
                            Unacknowledge
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={actioningId === issue.id}
                            onClick={() => acknowledge(issue.id)}
                          >
                            Acknowledge
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}

export default function IssuesPage() {
  return (
    <AuthGuard>
      <IssuesPageInner />
    </AuthGuard>
  );
}
