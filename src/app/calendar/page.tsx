"use client";

import { useEffect, useState, FormEvent } from "react";
import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import timeGridPlugin from "@fullcalendar/timegrid";
import interactionPlugin from "@fullcalendar/interaction";
import type { EventClickArg, DateSelectArg, EventInput } from "@fullcalendar/core";
import AuthGuard from "@/components/AuthGuard";
import NavBar from "@/components/NavBar";
import { supabase, Staff, Customer, Service } from "@/lib/supabaseClient";

type AppointmentRow = {
  id: string;
  staff_id: string | null;
  customer_id: string | null;
  service_id: string | null;
  start_time: string;
  end_time: string;
  notes: string | null;
  staff: { full_name: string } | null;
  customers: { full_name: string } | null;
  services: { name: string } | null;
};

function toLocalInputValue(date: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

function CalendarPageInner() {
  const [events, setEvents] = useState<EventInput[]>([]);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [error, setError] = useState<string | null>(null);

  // New-appointment form state
  const [showForm, setShowForm] = useState(false);
  const [staffId, setStaffId] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [serviceId, setServiceId] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");

  async function loadReferenceData() {
    const [s, c, sv] = await Promise.all([
      supabase.from("staff").select("*").order("full_name"),
      supabase.from("customers").select("*").order("full_name"),
      supabase.from("services").select("*").order("name"),
    ]);
    setStaff(s.data ?? []);
    setCustomers(c.data ?? []);
    setServices(sv.data ?? []);
  }

  async function loadAppointments() {
    const { data, error } = await supabase
      .from("appointments")
      .select(
        "id, staff_id, customer_id, service_id, start_time, end_time, notes, staff:staff_id(full_name), customers:customer_id(full_name), services:service_id(name)"
      );

    if (error) {
      setError(error.message);
      return;
    }

    const rows = (data ?? []) as unknown as AppointmentRow[];

    setEvents(
      rows.map((row) => ({
        id: row.id,
        title: [row.customers?.full_name, row.services?.name, row.staff?.full_name]
          .filter(Boolean)
          .join(" · ") || "Appointment",
        start: row.start_time,
        end: row.end_time,
      }))
    );
  }

  useEffect(() => {
    loadReferenceData();
    loadAppointments();
  }, []);

  function handleSelect(selection: DateSelectArg) {
    setStart(toLocalInputValue(selection.start));
    setEnd(toLocalInputValue(selection.end));
    setShowForm(true);
  }

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!start || !end) {
      setError("Start and end time are required.");
      return;
    }

    const { error } = await supabase.from("appointments").insert({
      staff_id: staffId || null,
      customer_id: customerId || null,
      service_id: serviceId || null,
      start_time: new Date(start).toISOString(),
      end_time: new Date(end).toISOString(),
    });

    if (error) {
      setError(error.message);
      return;
    }

    setShowForm(false);
    setStaffId("");
    setCustomerId("");
    setServiceId("");
    setStart("");
    setEnd("");
    loadAppointments();
  }

  async function handleEventClick(click: EventClickArg) {
    if (!confirm(`Delete "${click.event.title}"?`)) return;
    const { error } = await supabase.from("appointments").delete().eq("id", click.event.id);
    if (error) setError(error.message);
    else loadAppointments();
  }

  return (
    <>
      <NavBar />
      <div className="page" style={{ maxWidth: 1100 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h1>Calendar</h1>
          <button className="primary" onClick={() => setShowForm((v) => !v)}>
            {showForm ? "Cancel" : "New appointment"}
          </button>
        </div>

        {showForm && (
          <form onSubmit={handleCreate} className="card">
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
              <div className="field">
                <label>Staff</label>
                <select value={staffId} onChange={(e) => setStaffId(e.target.value)}>
                  <option value="">— none —</option>
                  {staff.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.full_name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Customer</label>
                <select value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
                  <option value="">— none —</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.full_name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Service</label>
                <select value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
                  <option value="">— none —</option>
                  {services.map((sv) => (
                    <option key={sv.id} value={sv.id}>
                      {sv.name} ({sv.duration_minutes}m)
                    </option>
                  ))}
                </select>
              </div>
              <div />
              <div className="field">
                <label>Start</label>
                <input
                  type="datetime-local"
                  value={start}
                  onChange={(e) => setStart(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label>End</label>
                <input
                  type="datetime-local"
                  value={end}
                  onChange={(e) => setEnd(e.target.value)}
                  required
                />
              </div>
            </div>
            {error && <p className="error-text">{error}</p>}
            <button type="submit" className="primary">
              Save appointment
            </button>
          </form>
        )}

        <div className="card">
          <FullCalendar
            plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin]}
            initialView="timeGridWeek"
            headerToolbar={{
              left: "prev,next today",
              center: "title",
              right: "dayGridMonth,timeGridWeek,timeGridDay",
            }}
            selectable={true}
            select={handleSelect}
            events={events}
            eventClick={handleEventClick}
            height="auto"
            slotMinTime="07:00:00"
            slotMaxTime="21:00:00"
          />
        </div>
      </div>
    </>
  );
}

export default function CalendarPage() {
  return (
    <AuthGuard>
      <CalendarPageInner />
    </AuthGuard>
  );
}
