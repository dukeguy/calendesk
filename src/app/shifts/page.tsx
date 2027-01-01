"use client";

import { useEffect, useState, FormEvent, ReactNode } from "react";
import AuthGuard from "@/components/AuthGuard";
import AdminGuard from "@/components/AdminGuard";
import NavBar from "@/components/NavBar";
import { supabase, Staff, WeeklyShift, ShiftOverride } from "@/lib/supabaseClient";
import {
  CYCLE_LENGTHS,
  DAY_NAMES,
  cycleWeekForDate,
  formatTimeLabel,
  isoDate,
  startOfWeek,
} from "@/lib/shifts";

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

type DayDraft = { working: boolean; start: string; end: string };

const DEFAULT_START = "09:00";
const DEFAULT_END = "17:00";

function blankWeek(): DayDraft[] {
  return DAY_NAMES.map(() => ({ working: false, start: DEFAULT_START, end: DEFAULT_END }));
}

function ShiftsPageInner() {
  const [staff, setStaff] = useState<Staff[]>([]);
  const [weeklyShifts, setWeeklyShifts] = useState<WeeklyShift[]>([]);
  const [overrides, setOverrides] = useState<ShiftOverride[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Weekly-schedule editor. weekDraftsByCycle holds one 7-day draft per week
  // of the rotation (just one entry for a plain weekly schedule).
  const [weekFormStaffId, setWeekFormStaffId] = useState<string | null>(null);
  const [cycleWeeks, setCycleWeeksState] = useState(1);
  const [cycleAnchor, setCycleAnchor] = useState("");
  const [weekDraftsByCycle, setWeekDraftsByCycle] = useState<DayDraft[][]>([blankWeek()]);
  const [activeCycleTab, setActiveCycleTab] = useState(0);

  function changeCycleWeeks(n: number) {
    setCycleWeeksState(n);
    setWeekDraftsByCycle((prev) => {
      const next = prev.slice(0, n);
      while (next.length < n) next.push(blankWeek());
      return next;
    });
    if (activeCycleTab >= n) setActiveCycleTab(0);
  }

  function updateDay(cycleIdx: number, dayIdx: number, patch: Partial<DayDraft>) {
    setWeekDraftsByCycle((prev) => {
      const next = prev.map((week) => [...week]);
      next[cycleIdx] = [...next[cycleIdx]];
      next[cycleIdx][dayIdx] = { ...next[cycleIdx][dayIdx], ...patch };
      return next;
    });
  }

  function copyWeekFromFirst(cycleIdx: number) {
    setWeekDraftsByCycle((prev) => {
      const next = prev.map((week) => [...week]);
      next[cycleIdx] = prev[0].map((d) => ({ ...d }));
      return next;
    });
  }

  // One-off "add shift" form
  const [overrideFormOpen, setOverrideFormOpen] = useState(false);
  const [overrideStaffId, setOverrideStaffId] = useState("");
  const [overrideType, setOverrideType] = useState<"add" | "off">("off");
  const [overrideStartDate, setOverrideStartDate] = useState("");
  const [overrideEndDate, setOverrideEndDate] = useState("");
  const [overrideStartTime, setOverrideStartTime] = useState(DEFAULT_START);
  const [overrideEndTime, setOverrideEndTime] = useState(DEFAULT_END);
  const [overrideNote, setOverrideNote] = useState("");

  async function load() {
    setLoading(true);
    const [s, w, o] = await Promise.all([
      supabase.from("staff").select("*").neq("role", "kiosk").order("full_name"),
      supabase.from("staff_weekly_shifts").select("*"),
      supabase.from("staff_shift_overrides").select("*").order("start_date", { ascending: false }),
    ]);
    if (s.error) setError(s.error.message);
    else setStaff(s.data ?? []);
    setWeeklyShifts(w.data ?? []);
    setOverrides(o.data ?? []);
    setLoading(false);
  }

  useEffect(() => {
    load();
  }, []);

  function openWeekForm(s: Staff) {
    setError(null);
    const cw = s.shift_cycle_weeks ?? 1;
    const drafts: DayDraft[][] = Array.from({ length: cw }, () => blankWeek());
    weeklyShifts
      .filter((w) => w.staff_id === s.id)
      .forEach((w) => {
        if (w.cycle_week < cw) {
          drafts[w.cycle_week][w.day_of_week] = {
            working: true,
            start: w.start_time.slice(0, 5),
            end: w.end_time.slice(0, 5),
          };
        }
      });
    setCycleWeeksState(cw);
    setCycleAnchor(s.shift_cycle_anchor ?? isoDate(startOfWeek(new Date())));
    setWeekDraftsByCycle(drafts);
    setActiveCycleTab(0);
    setWeekFormStaffId(s.id);
  }

  function closeWeekForm() {
    setWeekFormStaffId(null);
  }

  async function saveWeekForm(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!weekFormStaffId) return;

    for (const [wi, draft] of weekDraftsByCycle.entries()) {
      for (const [i, d] of draft.entries()) {
        if (d.working && d.start >= d.end) {
          setError(
            cycleWeeks > 1
              ? `Week ${wi + 1}, ${DAY_NAMES[i]}: end time must be after start time.`
              : `${DAY_NAMES[i]}: end time must be after start time.`
          );
          return;
        }
      }
    }

    const { error: staffError } = await supabase
      .from("staff")
      .update({ shift_cycle_weeks: cycleWeeks, shift_cycle_anchor: cycleAnchor })
      .eq("id", weekFormStaffId);
    if (staffError) {
      setError(staffError.message);
      return;
    }

    const { error: delError } = await supabase
      .from("staff_weekly_shifts")
      .delete()
      .eq("staff_id", weekFormStaffId);
    if (delError) {
      setError(delError.message);
      return;
    }

    const rows = weekDraftsByCycle.flatMap((draft, cycle_week) =>
      draft
        .map((d, day_of_week) => ({ ...d, day_of_week }))
        .filter((d) => d.working)
        .map((d) => ({
          staff_id: weekFormStaffId,
          cycle_week,
          day_of_week: d.day_of_week,
          start_time: d.start,
          end_time: d.end,
        }))
    );

    if (rows.length > 0) {
      const { error: insError } = await supabase.from("staff_weekly_shifts").insert(rows);
      if (insError) {
        setError(insError.message);
        return;
      }
    }

    closeWeekForm();
    load();
  }

  function openOverrideForm() {
    setError(null);
    setOverrideStaffId("");
    setOverrideType("off");
    const today = new Date().toISOString().slice(0, 10);
    setOverrideStartDate(today);
    setOverrideEndDate(today);
    setOverrideStartTime(DEFAULT_START);
    setOverrideEndTime(DEFAULT_END);
    setOverrideNote("");
    setOverrideFormOpen(true);
  }

  function closeOverrideForm() {
    setOverrideFormOpen(false);
  }

  async function saveOverrideForm(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!overrideStaffId || !overrideStartDate || !overrideEndDate) {
      setError("Staff member, start date and end date are required.");
      return;
    }
    if (overrideEndDate < overrideStartDate) {
      setError("End date must be on or after the start date.");
      return;
    }
    if (overrideType === "add" && overrideStartTime >= overrideEndTime) {
      setError("End time must be after start time.");
      return;
    }

    const payload = {
      staff_id: overrideStaffId,
      start_date: overrideStartDate,
      end_date: overrideEndDate,
      type: overrideType,
      start_time: overrideType === "add" ? overrideStartTime : null,
      end_time: overrideType === "add" ? overrideEndTime : null,
      note: overrideNote || null,
    };

    const { error } = await supabase.from("staff_shift_overrides").insert(payload);
    if (error) {
      setError(error.message);
      return;
    }

    closeOverrideForm();
    load();
  }

  async function deleteOverride(id: string) {
    if (!confirm("Remove this one-off shift?")) return;
    const { error } = await supabase.from("staff_shift_overrides").delete().eq("id", id);
    if (error) setError(error.message);
    else load();
  }

  function staffName(id: string): string {
    return staff.find((s) => s.id === id)?.full_name ?? "(removed staff member)";
  }

  function formatDateRange(startDate: string, endDate: string): string {
    const opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" };
    const startLabel = new Date(startDate + "T00:00:00").toLocaleDateString("en-GB", opts);
    if (startDate === endDate) return startLabel;
    const endLabel = new Date(endDate + "T00:00:00").toLocaleDateString("en-GB", opts);
    return `${startLabel} – ${endLabel}`;
  }

  return (
    <>
      <NavBar />
      <div className="page" style={{ maxWidth: 1000 }}>
        <p style={{ color: "#666" }}>
          Set each staff member&apos;s normal weekly hours, and add one-off exceptions —
          extra working dates, or time off — for specific date ranges. This also decides who
          shows up as on-shift on the Calendar page.
        </p>

        {error && <p className="error-text">{error}</p>}

        {weekFormStaffId && (
          <Modal
            title={`Weekly schedule — ${staffName(weekFormStaffId)}`}
            onClose={closeWeekForm}
          >
            <form onSubmit={saveWeekForm}>
              <div className="form-grid-2" style={{ marginBottom: 14 }}>
                <div className="field">
                  <label>Rotation</label>
                  <select
                    value={cycleWeeks}
                    onChange={(e) => changeCycleWeeks(Number(e.target.value))}
                  >
                    {CYCLE_LENGTHS.map((n) => (
                      <option key={n} value={n}>
                        {n === 1 ? "Weekly (same every week)" : `Every ${n} weeks`}
                      </option>
                    ))}
                  </select>
                </div>
                {cycleWeeks > 1 && (
                  <div className="field">
                    <label>Week 1 starts on</label>
                    <input
                      type="date"
                      value={cycleAnchor}
                      onChange={(e) => setCycleAnchor(e.target.value)}
                    />
                  </div>
                )}
              </div>

              {cycleWeeks > 1 && (
                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    gap: 6,
                    marginBottom: 10,
                    alignItems: "center",
                    justifyContent: "space-between",
                  }}
                >
                  <div style={{ display: "flex", gap: 6 }}>
                    {weekDraftsByCycle.map((_, wi) => (
                      <button
                        type="button"
                        key={wi}
                        className={activeCycleTab === wi ? "active-view" : undefined}
                        onClick={() => setActiveCycleTab(wi)}
                      >
                        Week {wi + 1}
                      </button>
                    ))}
                  </div>
                  {activeCycleTab > 0 && (
                    <button
                      type="button"
                      onClick={() => copyWeekFromFirst(activeCycleTab)}
                      style={{ fontSize: 12 }}
                    >
                      Copy from Week 1
                    </button>
                  )}
                </div>
              )}

              {weekDraftsByCycle[activeCycleTab]?.map((d, i) => (
                <div
                  key={i}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: 10,
                    padding: "6px 0",
                    borderBottom: i < 6 ? "1px solid #eee" : undefined,
                  }}
                >
                  <label style={{ width: 90, display: "flex", alignItems: "center", gap: 6 }}>
                    <input
                      type="checkbox"
                      checked={d.working}
                      onChange={(e) => updateDay(activeCycleTab, i, { working: e.target.checked })}
                    />
                    {DAY_NAMES[i]}
                  </label>
                  {d.working ? (
                    <>
                      <input
                        type="time"
                        lang="en-US"
                        value={d.start}
                        onChange={(e) => updateDay(activeCycleTab, i, { start: e.target.value })}
                      />
                      <span style={{ color: "#888" }}>to</span>
                      <input
                        type="time"
                        lang="en-US"
                        value={d.end}
                        onChange={(e) => updateDay(activeCycleTab, i, { end: e.target.value })}
                      />
                    </>
                  ) : (
                    <span style={{ color: "#999" }}>Off</span>
                  )}
                </div>
              ))}
              {error && <p className="error-text">{error}</p>}
              <div style={{ display: "flex", gap: 10, marginTop: 14 }}>
                <button type="submit" className="primary">
                  Save schedule
                </button>
                <button type="button" onClick={closeWeekForm}>
                  Cancel
                </button>
              </div>
            </form>
          </Modal>
        )}

        {overrideFormOpen && (
          <Modal title="Add shift" onClose={closeOverrideForm}>
            <form onSubmit={saveOverrideForm}>
              <div className="field">
                <label>Staff</label>
                <select value={overrideStaffId} onChange={(e) => setOverrideStaffId(e.target.value)}>
                  <option value="">Select staff…</option>
                  {staff.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.full_name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Type</label>
                <table>
                  <tbody>
                    <tr
                      style={{ cursor: "pointer" }}
                      onClick={() => setOverrideType("off")}
                    >
                      <td style={{ width: 28, verticalAlign: "top" }}>
                        <input
                          type="radio"
                          checked={overrideType === "off"}
                          onChange={() => setOverrideType("off")}
                          style={{ marginTop: 3 }}
                        />
                      </td>
                      <td style={{ verticalAlign: "top" }}>Off — not working</td>
                    </tr>
                    <tr
                      style={{ cursor: "pointer" }}
                      onClick={() => setOverrideType("add")}
                    >
                      <td style={{ width: 28, verticalAlign: "top" }}>
                        <input
                          type="radio"
                          checked={overrideType === "add"}
                          onChange={() => setOverrideType("add")}
                          style={{ marginTop: 3 }}
                        />
                      </td>
                      <td style={{ verticalAlign: "top" }}>Add — extra working day(s)</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <div className="form-grid-2">
                <div className="field">
                  <label>From date</label>
                  <input
                    type="date"
                    value={overrideStartDate}
                    onChange={(e) => setOverrideStartDate(e.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label>To date</label>
                  <input
                    type="date"
                    value={overrideEndDate}
                    onChange={(e) => setOverrideEndDate(e.target.value)}
                    required
                  />
                </div>
                {overrideType === "add" && (
                  <>
                    <div className="field">
                      <label>Start time</label>
                      <input
                        type="time"
                        lang="en-US"
                        value={overrideStartTime}
                        onChange={(e) => setOverrideStartTime(e.target.value)}
                        required
                      />
                    </div>
                    <div className="field">
                      <label>End time</label>
                      <input
                        type="time"
                        lang="en-US"
                        value={overrideEndTime}
                        onChange={(e) => setOverrideEndTime(e.target.value)}
                        required
                      />
                    </div>
                  </>
                )}
              </div>
              <div className="field">
                <label>Note (optional)</label>
                <input
                  type="text"
                  value={overrideNote}
                  onChange={(e) => setOverrideNote(e.target.value)}
                  placeholder="e.g. Covering for Sam, Annual leave…"
                />
              </div>
              {error && <p className="error-text">{error}</p>}
              <div style={{ display: "flex", gap: 10, marginTop: 12 }}>
                <button type="submit" className="primary">
                  Save shift
                </button>
                <button type="button" onClick={closeOverrideForm}>
                  Cancel
                </button>
              </div>
            </form>
          </Modal>
        )}

        <h2 style={{ marginTop: 28 }}>Weekly schedule</h2>
        {loading ? (
          <p>Loading…</p>
        ) : staff.length === 0 ? (
          <p>No staff or admin users yet.</p>
        ) : (
          <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Staff</th>
                {DAY_NAMES.map((d) => (
                  <th key={d}>{d.slice(0, 3)}</th>
                ))}
                <th></th>
              </tr>
            </thead>
            <tbody>
              {staff.map((s) => {
                const cw = s.shift_cycle_weeks ?? 1;
                const currentCycleWeek = cycleWeekForDate(
                  new Date(),
                  cw,
                  s.shift_cycle_anchor ?? "2024-01-07"
                );
                const rowShifts = weeklyShifts.filter(
                  (w) => w.staff_id === s.id && w.cycle_week === currentCycleWeek
                );
                return (
                  <tr key={s.id}>
                    <td>
                      {s.full_name}
                      {cw > 1 && (
                        <div style={{ fontSize: 11, color: "#888" }}>
                          Every {cw} weeks — week {currentCycleWeek + 1} now
                        </div>
                      )}
                    </td>
                    {DAY_NAMES.map((_, day) => {
                      const shift = rowShifts.find((w) => w.day_of_week === day);
                      return (
                        <td key={day} style={{ fontSize: 12, color: shift ? "#1a1a1a" : "#bbb" }}>
                          {shift
                            ? `${formatTimeLabel(shift.start_time)}–${formatTimeLabel(
                                shift.end_time
                              )}`
                            : "Off"}
                        </td>
                      );
                    })}
                    <td>
                      <button type="button" onClick={() => openWeekForm(s)}>
                        Edit
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
        )}

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 10,
            marginTop: 28,
          }}
        >
          <h2 style={{ margin: 0 }}>One-off shifts</h2>
          <button className="primary" onClick={openOverrideForm} disabled={staff.length === 0}>
            Add shift
          </button>
        </div>

        {overrides.length === 0 ? (
          <p style={{ color: "#888" }}>No one-off shifts added yet.</p>
        ) : (
          <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Staff</th>
                <th>Dates</th>
                <th>Type</th>
                <th>Hours</th>
                <th>Note</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {overrides.map((o) => (
                <tr key={o.id}>
                  <td>{staffName(o.staff_id)}</td>
                  <td>{formatDateRange(o.start_date, o.end_date)}</td>
                  <td style={{ textTransform: "capitalize" }}>
                    {o.type === "add" ? "Extra working" : "Off"}
                  </td>
                  <td>
                    {o.type === "add" && o.start_time && o.end_time
                      ? `${formatTimeLabel(o.start_time)}–${formatTimeLabel(o.end_time)}`
                      : "—"}
                  </td>
                  <td>{o.note ?? ""}</td>
                  <td>
                    <button type="button" onClick={() => deleteOverride(o.id)} style={{ color: "#c0392b" }}>
                      Remove
                    </button>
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

export default function ShiftsPage() {
  return (
    <AuthGuard>
      <AdminGuard>
        <ShiftsPageInner />
      </AdminGuard>
    </AuthGuard>
  );
}
