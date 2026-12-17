"use client";

import { useEffect, useRef, useState, FormEvent, DragEvent } from "react";
import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import timeGridPlugin from "@fullcalendar/timegrid";
import interactionPlugin from "@fullcalendar/interaction";
import type {
  EventClickArg,
  EventInput,
  EventDropArg,
  EventContentArg,
  DatesSetArg,
} from "@fullcalendar/core";
import type { DateClickArg, EventResizeDoneArg } from "@fullcalendar/interaction";
import AuthGuard from "@/components/AuthGuard";
import NavBar from "@/components/NavBar";
import PinConfirmModal from "@/components/PinConfirmModal";
import { supabase, Staff, Customer, Service, customerFullName } from "@/lib/supabaseClient";
import { useCurrentStaff } from "@/lib/useCurrentStaff";
import { logKioskAction } from "@/lib/logKioskAction";
import { getCategoryColor, getCategoryTextColor, groupByCategory } from "@/lib/categories";

// Zoom levels, in minutes per grid slot — larger is more "zoomed out" (more
// time fits on screen), smaller is more "zoomed in" (finer detail, taller
// rows). Each divides evenly into 30, so a single 30-minute label interval
// always lines up with the grid.
const ZOOM_LEVELS = [60, 30, 15, 10, 5];
const DEFAULT_ZOOM_MINUTES = 30;
const DEFAULT_CALENDAR_VIEW = "timeGridWeek";

// The visible time range in day/week view — keep in sync with slotMinTime /
// slotMaxTime on <FullCalendar> below.
const SLOT_MIN_MINUTES = 7 * 60; // 07:00
const SLOT_MAX_MINUTES = 21 * 60; // 21:00

// Where the day/week view should be scrolled to on first load, so "now" is
// in view rather than off the top of the screen. Puts the current time
// about an hour from the top of the visible area, clamped to the visible
// slot range.
function initialScrollTime(): string {
  const now = new Date();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const target = Math.min(
    Math.max(nowMinutes - 60, SLOT_MIN_MINUTES),
    SLOT_MAX_MINUTES
  );
  const hh = String(Math.floor(target / 60)).padStart(2, "0");
  const mm = String(target % 60).padStart(2, "0");
  return `${hh}:${mm}:00`;
}
const ZOOM_STORAGE_KEY = "calendesk.calendarZoomMinutes";
const VIEW_STORAGE_KEY = "calendesk.calendarView";

type ServiceRef = {
  id: string;
  name: string;
  category: string | null;
};

type AppointmentRow = {
  id: string;
  staff_id: string | null;
  customer_id: string | null;
  start_time: string;
  end_time: string;
  notes: string | null;
  staff: { full_name: string } | null;
  customers: { first_name: string; last_name: string | null } | null;
  appointment_services: {
    service_id: string;
    position: number | null;
    services: {
      name: string;
      category: string | null;
      duration_minutes: number;
    } | null;
  }[];
};

function toLocalInputValue(date: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

/** Adds `minutes` to a datetime-local input value, returning the same format. */
function addMinutesToLocalValue(value: string, minutes: number): string {
  const d = new Date(value);
  d.setMinutes(d.getMinutes() + minutes);
  return toLocalInputValue(d);
}

function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-box"
        onClick={(e) => e.stopPropagation()}
        // Safety net: a drop that lands slightly outside a row's exact
        // bounds would otherwise fall through to the browser's default
        // drag-and-drop handling, which can scroll/jump the page around.
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => e.preventDefault()}
      >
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

function CalendarPageInner() {
  const { isKiosk } = useCurrentStaff();
  const [events, setEvents] = useState<EventInput[]>([]);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [error, setError] = useState<string | null>(null);
  // Set to "save" or "delete" while a kiosk device is waiting on a PIN to
  // confirm whichever of those two actions was just requested.
  const [pinFor, setPinFor] = useState<"save" | "delete" | null>(null);

  // Zoom level (grid minutes per slot) and the current month/week/day view,
  // remembered per browser. Rendering of FullCalendar itself is held back
  // (via `prefsReady`) until these are read from localStorage, so it opens
  // directly in the remembered zoom/view instead of flashing the default
  // first.
  const [zoomMinutes, setZoomMinutes] = useState(DEFAULT_ZOOM_MINUTES);
  const [calendarView, setCalendarView] = useState(DEFAULT_CALENDAR_VIEW);
  const [prefsReady, setPrefsReady] = useState(false);

  useEffect(() => {
    const storedZoom = Number(localStorage.getItem(ZOOM_STORAGE_KEY));
    if (ZOOM_LEVELS.includes(storedZoom)) setZoomMinutes(storedZoom);

    const storedView = localStorage.getItem(VIEW_STORAGE_KEY);
    if (storedView) setCalendarView(storedView);

    setPrefsReady(true);
  }, []);

  function handleDatesSet(arg: DatesSetArg) {
    setCalendarView(arg.view.type);
    localStorage.setItem(VIEW_STORAGE_KEY, arg.view.type);
  }

  function zoomIn() {
    const index = ZOOM_LEVELS.indexOf(zoomMinutes);
    const next = ZOOM_LEVELS[Math.min(index + 1, ZOOM_LEVELS.length - 1)];
    setZoomMinutes(next);
    localStorage.setItem(ZOOM_STORAGE_KEY, String(next));
  }

  function zoomOut() {
    const index = ZOOM_LEVELS.indexOf(zoomMinutes);
    const next = ZOOM_LEVELS[Math.max(index - 1, 0)];
    setZoomMinutes(next);
    localStorage.setItem(ZOOM_STORAGE_KEY, String(next));
  }

  const slotDuration = `00:${String(zoomMinutes).padStart(2, "0")}:00`;
  const slotLabelInterval = zoomMinutes >= 30 ? `00:${zoomMinutes}:00` : "00:30:00";

  // Form state, shared between "new appointment" and "edit appointment" modals.
  // serviceIds is ORDERED — the order the user arranges them in is the order
  // they're stored and shown in on the calendar.
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [staffId, setStaffId] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [selectedCustomerName, setSelectedCustomerName] = useState("");
  const [customerSearch, setCustomerSearch] = useState("");
  // Customer search results come straight from the database as the user
  // types — there are thousands of customers, far too many to load and
  // filter in the browser (that was also why some customers appeared to be
  // "missing": the old full-list query was silently capped at 1,000 rows).
  const [customerSearchResults, setCustomerSearchResults] = useState<Customer[]>([]);
  const [customerSearchLoading, setCustomerSearchLoading] = useState(false);
  const [serviceIds, setServiceIds] = useState<string[]>([]);
  const [serviceSearch, setServiceSearch] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [draggedServiceId, setDraggedServiceId] = useState<string | null>(null);

  const lastClickRef = useRef<{ time: number; dateStr: string } | null>(null);

  async function loadReferenceData() {
    const [s, sv] = await Promise.all([
      supabase.from("staff").select("*").order("full_name"),
      supabase.from("services").select("*").order("position", { ascending: true }),
    ]);
    setStaff(s.data ?? []);
    setServices(sv.data ?? []);
  }

  async function loadAppointments() {
    const { data, error } = await supabase
      .from("appointments")
      .select(
        "id, staff_id, customer_id, start_time, end_time, notes, staff:staff_id(full_name), customers:customer_id(first_name,last_name), appointment_services(service_id, position, services:service_id(name,category,duration_minutes))"
      );

    if (error) {
      setError(error.message);
      return;
    }

    const rows = (data ?? []) as unknown as AppointmentRow[];

    setEvents(
      rows.map((row) => {
        // Each booking keeps its own free-form service order (set by
        // dragging in the booking form), independent of category.
        const links = [...(row.appointment_services ?? [])].sort(
          (a, b) => (a.position ?? 0) - (b.position ?? 0)
        );
        const orderedServices: ServiceRef[] = links
          .filter((l) => l.services)
          .map((l) => ({
            id: l.service_id,
            name: l.services!.name,
            category: l.services!.category,
          }));
        const serviceIdList = orderedServices.map((s) => s.id);
        // The whole event's accent color follows the FIRST service in the
        // list, but each service also gets its own colored tag in the
        // event body (see renderEventContent) so every service's own color
        // shows, not just one.
        const primaryCategory = orderedServices[0]?.category ?? null;

        const custName = row.customers ? customerFullName(row.customers) : "";

        return {
          id: row.id,
          title: [custName, orderedServices.map((s) => s.name).join(", ")]
            .filter(Boolean)
            .join(" — "),
          start: row.start_time,
          end: row.end_time,
          backgroundColor: "#ffffff",
          borderColor: getCategoryColor(primaryCategory),
          textColor: "#1a1a1a",
          extendedProps: {
            staffId: row.staff_id,
            customerId: row.customer_id,
            serviceIds: serviceIdList,
            notes: row.notes,
            customerName: custName,
            services: orderedServices,
            staffName: row.staff?.full_name ?? "",
          },
        };
      })
    );
  }

  useEffect(() => {
    loadReferenceData();
    loadAppointments();
  }, []);

  // Search the database for matching customers as the user types (debounced),
  // rather than filtering a client-side list — there are thousands of
  // customers, so loading them all isn't practical.
  useEffect(() => {
    const term = customerSearch.trim();
    if (term.length < 2) {
      setCustomerSearchResults([]);
      setCustomerSearchLoading(false);
      return;
    }

    setCustomerSearchLoading(true);
    const timer = setTimeout(async () => {
      const escaped = `%${term.replace(/[%_]/g, "\\$&")}%`;
      const { data } = await supabase
        .from("customers")
        .select("*")
        .or(
          `first_name.ilike.${escaped},last_name.ilike.${escaped},email.ilike.${escaped},phone.ilike.${escaped}`
        )
        .order("first_name")
        .limit(20);
      setCustomerSearchResults(data ?? []);
      setCustomerSearchLoading(false);
    }, 300);

    return () => clearTimeout(timer);
  }, [customerSearch]);

  function totalDurationFor(ids: string[]): number {
    return ids.reduce((sum, id) => {
      const svc = services.find((s) => s.id === id);
      return sum + (svc?.duration_minutes ?? 0);
    }, 0);
  }

  function recomputeEnd(ids: string[], startValue: string) {
    const total = totalDurationFor(ids);
    if (startValue && total > 0) {
      setEnd(addMinutesToLocalValue(startValue, total));
    }
  }

  function resetForm() {
    setEditingId(null);
    setStaffId("");
    setCustomerId("");
    setSelectedCustomerName("");
    setCustomerSearch("");
    setCustomerSearchResults([]);
    setServiceIds([]);
    setServiceSearch("");
    setStart("");
    setEnd("");
    setError(null);
  }

  function closeForm() {
    setFormOpen(false);
    resetForm();
  }

  function openNewForm(initialStart?: Date) {
    resetForm();
    if (initialStart) {
      const startValue = toLocalInputValue(initialStart);
      setStart(startValue);
      setEnd(addMinutesToLocalValue(startValue, 30)); // sensible default until services are added
    }
    setFormOpen(true);
  }

  function openEditForm(click: EventClickArg) {
    const ev = click.event;
    const props = ev.extendedProps as {
      staffId: string | null;
      customerId: string | null;
      customerName?: string;
      serviceIds: string[];
    };

    setEditingId(ev.id);
    setStaffId(props.staffId ?? "");
    setCustomerId(props.customerId ?? "");
    setSelectedCustomerName(props.customerName ?? "");
    setCustomerSearch("");
    setCustomerSearchResults([]);
    setServiceIds(props.serviceIds ?? []);
    setServiceSearch("");
    setStart(ev.start ? toLocalInputValue(ev.start) : "");
    setEnd(ev.end ? toLocalInputValue(ev.end) : "");
    setError(null);
    setFormOpen(true);
  }

  // Double-click on an empty calendar slot opens the booking modal at that time.
  // FullCalendar's dateClick fires on every click; we detect a second click on
  // the same slot within 400ms as a double-click.
  function handleDateClick(clickInfo: DateClickArg) {
    const dateStr = clickInfo.date.toISOString();
    const now = Date.now();
    const last = lastClickRef.current;

    if (last && last.dateStr === dateStr && now - last.time < 400) {
      lastClickRef.current = null;
      openNewForm(clickInfo.date);
    } else {
      lastClickRef.current = { time: now, dateStr };
    }
  }

  function handleAddService(id: string) {
    if (!id || serviceIds.includes(id)) return;
    const next = [...serviceIds, id];
    setServiceIds(next);
    setServiceSearch("");
    recomputeEnd(next, start);
  }

  function handleRemoveService(index: number) {
    const next = serviceIds.filter((_, i) => i !== index);
    setServiceIds(next);
    recomputeEnd(next, start);
  }

  // Setting explicit drag data keeps the browser treating this as a proper
  // element drag — without it some browsers fall back to things like native
  // text-selection dragging, which can make the page jump/scroll around.
  function handleServiceDragStart(e: DragEvent, id: string) {
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", id);
    setDraggedServiceId(id);
  }

  // Free drag-to-reorder of this booking's own services — order is specific
  // to this appointment and not tied to category or the Services page order.
  function handleServiceDrop(targetId: string) {
    const sourceId = draggedServiceId;
    setDraggedServiceId(null);
    if (!sourceId || sourceId === targetId) return;
    const fromIndex = serviceIds.indexOf(sourceId);
    const toIndex = serviceIds.indexOf(targetId);
    if (fromIndex === -1 || toIndex === -1) return;
    const next = [...serviceIds];
    const [moved] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, moved);
    setServiceIds(next);
  }

  function handleStartChange(newStart: string) {
    setStart(newStart);
    recomputeEnd(serviceIds, newStart);
  }

  function handleSave(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!start || !end) {
      setError("Start and end time are required.");
      return;
    }

    // A kiosk device has no personal login — a real staff member must
    // confirm this save with their own PIN before it happens.
    if (isKiosk) {
      setPinFor("save");
      return;
    }

    performSave();
  }

  async function performSave(confirmedBy?: Staff) {
    setPinFor(null);

    const payload = {
      staff_id: staffId || null,
      customer_id: customerId || null,
      start_time: new Date(start).toISOString(),
      end_time: new Date(end).toISOString(),
    };

    let appointmentId = editingId;

    if (editingId) {
      const { error } = await supabase.from("appointments").update(payload).eq("id", editingId);
      if (error) {
        setError(error.message);
        return;
      }
      // Replace the existing service links with the current list + order.
      const { error: delError } = await supabase
        .from("appointment_services")
        .delete()
        .eq("appointment_id", editingId);
      if (delError) {
        setError(delError.message);
        return;
      }
    } else {
      const { data, error } = await supabase
        .from("appointments")
        .insert(payload)
        .select("id")
        .single();
      if (error) {
        setError(error.message);
        return;
      }
      appointmentId = data.id;
    }

    if (serviceIds.length > 0 && appointmentId) {
      // Each service keeps the position it was dragged to in the booking
      // form, so this appointment's own order is preserved.
      const { error: linkError } = await supabase.from("appointment_services").insert(
        serviceIds.map((service_id, position) => ({
          appointment_id: appointmentId,
          service_id,
          position,
        }))
      );
      if (linkError) {
        setError(linkError.message);
        return;
      }
    }

    if (confirmedBy && appointmentId) {
      await logKioskAction({
        staffId: confirmedBy.id,
        action: editingId ? "appointment_update" : "appointment_create",
        recordId: appointmentId,
      });
    }

    closeForm();
    loadAppointments();
  }

  function handleDelete() {
    if (!editingId) return;
    if (!confirm("Delete this appointment?")) return;

    if (isKiosk) {
      setPinFor("delete");
      return;
    }

    performDelete();
  }

  async function performDelete(confirmedBy?: Staff) {
    setPinFor(null);
    if (!editingId) return;

    const { error } = await supabase.from("appointments").delete().eq("id", editingId);

    if (error) {
      setError(error.message);
      return;
    }

    if (confirmedBy) {
      await logKioskAction({
        staffId: confirmedBy.id,
        action: "appointment_delete",
        recordId: editingId,
      });
    }

    closeForm();
    loadAppointments();
  }

  async function handleEventDrop(dropInfo: EventDropArg) {
    const { event } = dropInfo;
    const { error } = await supabase
      .from("appointments")
      .update({
        start_time: event.start?.toISOString(),
        end_time: event.end?.toISOString(),
      })
      .eq("id", event.id);

    if (error) {
      setError(error.message);
      dropInfo.revert();
    }
  }

  async function handleEventResize(resizeInfo: EventResizeDoneArg) {
    const { event } = resizeInfo;
    const { error } = await supabase
      .from("appointments")
      .update({
        start_time: event.start?.toISOString(),
        end_time: event.end?.toISOString(),
      })
      .eq("id", event.id);

    if (error) {
      setError(error.message);
      resizeInfo.revert();
    }
  }

  function renderEventContent(arg: EventContentArg) {
    const props = arg.event.extendedProps as {
      customerName?: string;
      services?: ServiceRef[];
      staffName?: string;
    };

    return (
      <div className="fc-event-custom">
        <div className="fc-event-custom-time">{arg.timeText}</div>
        <div className="fc-event-custom-name">{props.customerName || "No customer"}</div>
        <div className="fc-event-custom-chips">
          {(props.services ?? []).map((svc, i) => (
            <span
              key={svc.id + i}
              className="fc-service-chip"
              style={{
                background: getCategoryColor(svc.category),
                color: getCategoryTextColor(svc.category),
              }}
            >
              {svc.name}
            </span>
          ))}
        </div>
        {props.staffName && <div className="fc-event-custom-staff">{props.staffName}</div>}
      </div>
    );
  }

  const totalMinutes = totalDurationFor(serviceIds);
  const availableToAdd = services.filter((s) => !serviceIds.includes(s.id));
  const searchResults = availableToAdd.filter((s) =>
    s.name.toLowerCase().includes(serviceSearch.trim().toLowerCase())
  );
  const groupedSearchResults = groupByCategory(searchResults);

  const selectedServiceObjects = serviceIds
    .map((id) => services.find((s) => s.id === id))
    .filter((s): s is Service => Boolean(s));

  const appointmentForm = (
    <form onSubmit={handleSave}>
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
          {customerId && selectedCustomerName ? (
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span style={{ flex: 1 }}>{selectedCustomerName}</span>
              <button
                type="button"
                onClick={() => {
                  setCustomerId("");
                  setSelectedCustomerName("");
                  setCustomerSearch("");
                  setCustomerSearchResults([]);
                }}
              >
                Change
              </button>
            </div>
          ) : (
            <div style={{ position: "relative" }}>
              <input
                type="text"
                placeholder="Search customers (name, email or phone)…"
                value={customerSearch}
                onChange={(e) => setCustomerSearch(e.target.value)}
              />
              {customerSearch.trim().length > 0 && customerSearch.trim().length < 2 && (
                <p style={{ fontSize: 12, color: "#888", margin: "4px 2px 0" }}>
                  Keep typing — at least 2 characters.
                </p>
              )}
              {customerSearch.trim().length >= 2 && (
                <div className="service-search-results">
                  {customerSearchLoading ? (
                    <p style={{ fontSize: 13, color: "#888", margin: "6px 10px" }}>Searching…</p>
                  ) : customerSearchResults.length === 0 ? (
                    <p style={{ fontSize: 13, color: "#888", margin: "6px 10px" }}>
                      No matching customers.
                    </p>
                  ) : (
                    customerSearchResults.map((c) => (
                      <button
                        type="button"
                        key={c.id}
                        className="service-search-result"
                        onClick={() => {
                          setCustomerId(c.id);
                          setSelectedCustomerName(customerFullName(c));
                          setCustomerSearch("");
                          setCustomerSearchResults([]);
                        }}
                      >
                        {customerFullName(c)}
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="field" style={{ gridColumn: "1 / -1" }}>
          <label>Services</label>

          {selectedServiceObjects.length > 0 && (
            <div className="service-drag-list" style={{ border: "1px solid #ddd", borderRadius: 6 }}>
              {selectedServiceObjects.map((svc) => {
                const index = serviceIds.indexOf(svc.id);
                return (
                  <div
                    key={svc.id}
                    className={
                      "service-drag-row" + (draggedServiceId === svc.id ? " dragging" : "")
                    }
                    draggable
                    onDragStart={(e) => handleServiceDragStart(e, svc.id)}
                    onDragEnd={() => setDraggedServiceId(null)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      handleServiceDrop(svc.id);
                    }}
                  >
                    <span className="drag-handle">⠿</span>
                    <span
                      className="service-color-dot"
                      style={{ background: getCategoryColor(svc.category) }}
                    />
                    <span className="service-order-name">
                      {svc.name} ({svc.duration_minutes}m)
                    </span>
                    <button
                      type="button"
                      onClick={() => handleRemoveService(index)}
                      title="Remove"
                      style={{
                        color: "#c0392b",
                        border: "1px solid #ddd",
                        background: "#fff",
                        borderRadius: 4,
                        width: 26,
                        height: 26,
                        cursor: "pointer",
                      }}
                    >
                      ×
                    </button>
                  </div>
                );
              })}
            </div>
          )}
          {selectedServiceObjects.length > 1 && (
            <p style={{ fontSize: 12, color: "#888", marginTop: 4 }}>
              Drag ⠿ to reorder how these show on this booking.
            </p>
          )}

          <div style={{ position: "relative", marginTop: 8 }}>
            <input
              type="text"
              placeholder="Search services to add…"
              value={serviceSearch}
              onChange={(e) => setServiceSearch(e.target.value)}
            />
            {(serviceSearch.length > 0 || availableToAdd.length <= 8) && (
              <div className="service-search-results">
                {searchResults.length === 0 && (
                  <p style={{ fontSize: 13, color: "#888", margin: "6px 10px" }}>
                    No matching services.
                  </p>
                )}
                {groupedSearchResults.map((group) => (
                  <div key={group.category}>
                    <div className="service-group-header">{group.category}</div>
                    {group.items.map((sv) => (
                      <button
                        type="button"
                        key={sv.id}
                        className="service-search-result"
                        onClick={() => handleAddService(sv.id)}
                      >
                        <span
                          className="service-color-dot"
                          style={{ background: getCategoryColor(sv.category) }}
                        />
                        <span>
                          {sv.name} ({sv.duration_minutes}m)
                        </span>
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>

          {totalMinutes > 0 && (
            <p style={{ fontSize: 12, color: "#666", marginTop: 6 }}>
              Total duration: {totalMinutes} min (end time auto-set)
            </p>
          )}
        </div>

        <div className="field">
          <label>Start</label>
          <input
            type="datetime-local"
            value={start}
            onChange={(e) => handleStartChange(e.target.value)}
            required
          />
        </div>
        <div className="field">
          <label>
            End{" "}
            <span style={{ fontWeight: 400, color: "#888" }}>
              {totalMinutes > 0 ? "(auto-set from selected services)" : ""}
            </span>
          </label>
          <input type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} required />
        </div>
      </div>
      {error && <p className="error-text">{error}</p>}
      <div style={{ display: "flex", gap: 10, alignItems: "center", marginTop: 12 }}>
        <button type="submit" className="primary">
          {editingId ? "Save changes" : "Save appointment"}
        </button>
        {editingId && (
          <button type="button" onClick={handleDelete} style={{ color: "#c0392b" }}>
            Delete appointment
          </button>
        )}
        <button type="button" onClick={closeForm}>
          Cancel
        </button>
      </div>
    </form>
  );

  return (
    <>
      <NavBar />
      <div className="page" style={{ maxWidth: 1100 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h1>Calendar</h1>
          <button className="primary" onClick={() => openNewForm()}>
            New appointment
          </button>
        </div>

        {formOpen && (
          <Modal title={editingId ? "Edit appointment" : "New appointment"} onClose={closeForm}>
            {appointmentForm}
          </Modal>
        )}

        {pinFor && (
          <PinConfirmModal
            onConfirm={(staff) => (pinFor === "save" ? performSave(staff) : performDelete(staff))}
            onCancel={() => setPinFor(null)}
          />
        )}

        <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 8 }}>
          <span style={{ fontSize: 13, color: "#666" }}>Zoom: {zoomMinutes} min</span>
          <button
            type="button"
            onClick={zoomOut}
            disabled={zoomMinutes === ZOOM_LEVELS[0]}
            title="Zoom out"
          >
            −
          </button>
          <button
            type="button"
            onClick={zoomIn}
            disabled={zoomMinutes === ZOOM_LEVELS[ZOOM_LEVELS.length - 1]}
            title="Zoom in"
          >
            +
          </button>
        </div>

        <div className="card">
          {!prefsReady ? (
            <p>Loading…</p>
          ) : (
            <FullCalendar
              plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin]}
              initialView={calendarView}
              headerToolbar={{
                left: "prev,next today",
                center: "title",
                right: "dayGridMonth,timeGridWeek,timeGridDay",
              }}
              datesSet={handleDatesSet}
              dateClick={handleDateClick}
              events={events}
              eventClick={openEditForm}
              editable={true}
              eventDrop={handleEventDrop}
              eventResize={handleEventResize}
              eventContent={renderEventContent}
              height="auto"
              slotMinTime="07:00:00"
              slotMaxTime="21:00:00"
              slotDuration={slotDuration}
              slotLabelInterval={slotLabelInterval}
              nowIndicator
              scrollTime={initialScrollTime()}
              scrollTimeReset
            />
          )}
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
