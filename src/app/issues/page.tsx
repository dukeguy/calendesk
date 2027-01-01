"use client";

import { useEffect, useMemo, useState } from "react";
import AuthGuard from "@/components/AuthGuard";
import NavBar from "@/components/NavBar";
import {
  supabase,
  Staff,
  WeeklyShift,
  ShiftOverride,
  customerFullName,
} from "@/lib/supabaseClient";
import { getEffectiveShift, isoDate } from "@/lib/shifts";

// The first kind of "issue" this page knows about: a booked appointment
// falling on a day its staff member isn't actually working — whether
// that's because of a one-off day-off override, a UK bank holiday (see
// bankHolidays.ts), or simply a day outside their weekly schedule. More
// issue types can be added here over time (each just needs its own
// detection pass below, feeding the same flat `issues` list), without
// staff having to learn a new place to look for each one.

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

type Issue = {
  id: string;
  date: Date;
  startTime: string;
  endTime: string;
  staffName: string;
  customerName: string;
  customerPhone: string | null;
  serviceSummary: string;
  reason: string;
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

function IssuesPageInner() {
  const [staff, setStaff] = useState<Staff[]>([]);
  const [weeklyShifts, setWeeklyShifts] = useState<WeeklyShift[]>([]);
  const [overrides, setOverrides] = useState<ShiftOverride[]>([]);
  const [appointments, setAppointments] = useState<AppointmentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showPast, setShowPast] = useState(false);

  async function load() {
    setLoading(true);
    setError(null);

    const [staffRes, weeklyRes, overridesRes] = await Promise.all([
      supabase.from("staff").select("*").order("position"),
      supabase.from("staff_weekly_shifts").select("*"),
      supabase.from("staff_shift_overrides").select("*"),
    ]);
    if (staffRes.error) { setError(staffRes.error.message); setLoading(false); return; }
    if (weeklyRes.error) { setError(weeklyRes.error.message); setLoading(false); return; }
    if (overridesRes.error) { setError(overridesRes.error.message); setLoading(false); return; }
    setStaff((staffRes.data ?? []) as Staff[]);
    setWeeklyShifts((weeklyRes.data ?? []) as WeeklyShift[]);
    setOverrides((overridesRes.data ?? []) as ShiftOverride[]);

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

  const issues = useMemo<Issue[]>(() => {
    const staffById = new Map(staff.map((s) => [s.id, s]));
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
      if (shift.source === "holiday") {
        reason = `UK bank holiday – ${shift.holidayName}`;
      } else if (shift.source === "override") {
        reason = `${staffMember.full_name} is marked as off that day`;
      } else {
        reason = `${staffMember.full_name} isn't scheduled to work that day`;
      }

      list.push({
        id: row.id,
        date,
        startTime: row.start_time,
        endTime: row.end_time,
        staffName: staffMember.full_name,
        customerName: row.customers ? customerFullName(row.customers) : "Unknown customer",
        customerPhone: row.customers?.phone ?? null,
        serviceSummary: serviceSummary(row),
        reason,
      });
    }

    list.sort((a, b) => a.startTime.localeCompare(b.startTime));
    return list;
  }, [appointments, staff, weeklyShifts, overrides, showPast]);

  return (
    <>
      <NavBar />
      <div className="page">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
          <h2 style={{ margin: 0 }}>Issues</h2>
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 400 }}>
            <input type="checkbox" checked={showPast} onChange={(e) => setShowPast(e.target.checked)} />
            Show past issues too
          </label>
        </div>

        <p style={{ color: "#666", marginTop: 8 }}>
          Bookings that land on a day their staff member isn&apos;t actually working — a day off, a UK bank
          holiday, or simply outside their weekly schedule. More kinds of issue may show up here over time.
        </p>

        {error && <div className="card" style={{ color: "#c0392b" }}>{error}</div>}

        {loading ? (
          <p>Loading…</p>
        ) : issues.length === 0 ? (
          <div className="card">No issues found{showPast ? "" : " from today onwards"}. Nice and tidy.</div>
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
                  <tr key={issue.id}>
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
                    <td>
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
