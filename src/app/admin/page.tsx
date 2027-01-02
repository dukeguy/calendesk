"use client";

import { FormEvent, useEffect, useState } from "react";
import AuthGuard from "@/components/AuthGuard";
import AdminGuard from "@/components/AdminGuard";
import NavBar from "@/components/NavBar";
import { useCurrentStaff } from "@/lib/useCurrentStaff";
import {
  supabase,
  customerFullName,
  Feedback,
  FeedbackCategory,
  FeedbackStatus,
  AnnouncementSeverity,
  EmailSettings,
  SmsSettings,
  UpdateKind,
  UpdateLogEntry,
} from "@/lib/supabaseClient";
import { UPDATE_KIND_LABELS, UPDATE_KIND_COLORS, UPDATE_KIND_ORDER } from "@/lib/updateKinds";
import { retrySmsReminder } from "@/lib/sms/retrySmsReminder";
import { formatTimeOfDay } from "@/lib/shifts";

// Each admin feature used to just be another card in one long scrolling
// page — this drives the left-hand tab sidebar instead, one tab per
// feature. Panels stay mounted the whole time (see the `display: none`
// toggle below rather than conditional rendering) so switching tabs never
// throws away an in-progress edit, like a half-written announcement or
// export date range.
type AdminTab =
  | "announcements"
  | "emails"
  | "sms"
  | "failed-sms"
  | "bank-transfers"
  | "export"
  | "feedback"
  | "updates";

const ADMIN_TABS: { id: AdminTab; label: string }[] = [
  { id: "announcements", label: "Announcement banner" },
  { id: "emails", label: "Customer emails" },
  { id: "sms", label: "Text reminders" },
  { id: "failed-sms", label: "Failed SMS reminders" },
  { id: "bank-transfers", label: "Bank Transfers" },
  { id: "export", label: "Export appointments" },
  { id: "feedback", label: "Feedback" },
  { id: "updates", label: "Updates" },
];

type ExportRow = {
  start_time: string;
  staff: { full_name: string } | null;
  customers: { first_name: string; last_name: string | null } | null;
  appointment_services: {
    position: number | null;
    services: { name: string; price: number | null } | null;
  }[];
};

/** "DD/MM/YYYY 9:00 AM", local time — matches the rest of the app's
 * en-GB date formatting and 12-hour time. */
function formatDateTime(iso: string): string {
  const d = new Date(iso);
  const date = d.toLocaleDateString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric" });
  return `${date} ${formatTimeOfDay(d)}`;
}

/** Wraps a CSV field in quotes (doubling any internal quotes) whenever it
 * contains a comma, quote or newline — otherwise leaves it bare. */
function csvField(value: string): string {
  if (/[",\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

const ANNOUNCEMENT_SEVERITY_OPTIONS: { value: AnnouncementSeverity; label: string }[] = [
  { value: "info", label: "Info (blue)" },
  { value: "warning", label: "Warning (amber)" },
  { value: "urgent", label: "Urgent (red)" },
];

const ANNOUNCEMENT_SEVERITY_STYLES: Record<AnnouncementSeverity, { background: string; color: string }> = {
  info: { background: "#2563eb", color: "#ffffff" },
  warning: { background: "#f59e0b", color: "#1a1a1a" },
  urgent: { background: "#dc2626", color: "#ffffff" },
};

/** The scrolling banner shown across the top of every page — on/off, its
 * message and its colour, all in one row (id = 1) kept up to date in place.
 * See AnnouncementBanner.tsx for where it's rendered. */
function AnnouncementPanel() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [message, setMessage] = useState("");
  const [enabled, setEnabled] = useState(false);
  const [severity, setSeverity] = useState<AnnouncementSeverity>("info");

  async function load() {
    setLoading(true);
    const { data, error: queryError } = await supabase
      .from("app_announcement")
      .select("message, enabled, severity")
      .eq("id", 1)
      .maybeSingle();

    if (queryError) setError(queryError.message);
    else if (data) {
      setMessage(data.message ?? "");
      setEnabled(data.enabled);
      setSeverity(data.severity);
    }
    setLoading(false);
  }

  useEffect(() => {
    load();
  }, []);

  async function handleSave() {
    setSaving(true);
    setError(null);
    setSaved(false);

    const { error: updateError } = await supabase
      .from("app_announcement")
      .update({ message: message.trim(), enabled, severity, updated_at: new Date().toISOString() })
      .eq("id", 1);

    setSaving(false);

    if (updateError) {
      setError(updateError.message);
      return;
    }
    setSaved(true);
  }

  const previewStyle = ANNOUNCEMENT_SEVERITY_STYLES[severity];

  return (
    <div className="card">
      <h2 style={{ marginTop: 0 }}>Announcement banner</h2>
      <p style={{ color: "#666", marginTop: -8 }}>
        A scrolling message across the top of the app for every signed-in member of staff — use it
        for anything they need to know before they start (a closure, a new feature, a reminder).
        Turn it off when it's no longer needed.
      </p>

      {loading ? (
        <p>Loading…</p>
      ) : (
        <>
          <div className="field">
            <label style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
              />
              Show this banner
            </label>
          </div>

          <div className="field">
            <label>Message</label>
            <textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              rows={2}
              placeholder="e.g. Closed early on 24th December — see you on the 27th!"
            />
          </div>

          <div className="field" style={{ maxWidth: 240 }}>
            <label>Colour</label>
            <select
              value={severity}
              onChange={(e) => setSeverity(e.target.value as AnnouncementSeverity)}
            >
              {ANNOUNCEMENT_SEVERITY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {(enabled && message.trim()) ? (
            <div className="field">
              <label>Preview</label>
              <div
                className="announcement-banner"
                style={{
                  background: previewStyle.background,
                  color: previewStyle.color,
                  borderRadius: 6,
                  position: "relative",
                }}
              >
                <div className="announcement-banner-track">
                  <span className="announcement-banner-text">{message}</span>
                  <span className="announcement-banner-text">{message}</span>
                </div>
              </div>
            </div>
          ) : null}

          {error && <p className="error-text">{error}</p>}
          {saved && <p style={{ color: "#166534" }}>Saved.</p>}

          <button
            type="button"
            className="primary"
            onClick={handleSave}
            disabled={saving}
            style={{ marginTop: 8 }}
          >
            {saving ? "Saving…" : "Save"}
          </button>
        </>
      )}
    </div>
  );
}

const EMAIL_TOGGLE_FIELDS: { key: keyof EmailSettings; label: string; hint: string }[] = [
  {
    key: "send_confirmation",
    label: "Booking confirmation",
    hint: "Sent automatically the moment an appointment is created.",
  },
  {
    key: "send_cancelled",
    label: "Cancellation",
    hint: "Staff are still asked each time before one goes out — this just controls whether that question ever comes up.",
  },
  {
    key: "send_moved",
    label: "Reschedule (\"moved\")",
    hint: "Covers dragging, resizing or editing an appointment's time. Staff are still asked each time before one goes out.",
  },
  {
    key: "send_reminder",
    label: "24-hour reminder",
    hint: "Sent automatically, once a day, for appointments coming up.",
  },
  {
    key: "send_thank_you",
    label: "Post-visit thank-you",
    hint: "Sent automatically, once a day, after an appointment has finished.",
  },
  {
    key: "send_no_show",
    label: "No-show",
    hint: "Sent when staff mark an appointment as a no-show. Staff are still asked each time before one goes out.",
  },
];

/** On/off switches for each kind of customer email — a single row (id = 1)
 * kept up to date in place, same pattern as AnnouncementPanel above. Each
 * switch is a hard stop: turned off, that email type never goes out,
 * whether it would have been automatic (confirmation/reminder/thank-you)
 * or asked-first (cancelled/moved) — see EMAIL_SETTINGS_FIELDS' hints. */
function EmailSettingsPanel() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [settings, setSettings] = useState<EmailSettings | null>(null);

  async function load() {
    setLoading(true);
    const { data, error: queryError } = await supabase
      .from("email_settings")
      .select("*")
      .eq("id", 1)
      .maybeSingle();

    if (queryError) setError(queryError.message);
    else if (data) setSettings(data as EmailSettings);
    setLoading(false);
  }

  useEffect(() => {
    load();
  }, []);

  function toggle(key: keyof EmailSettings) {
    setSettings((prev) => (prev ? { ...prev, [key]: !prev[key] } : prev));
  }

  async function handleSave() {
    if (!settings) return;
    setSaving(true);
    setError(null);
    setSaved(false);

    const { error: updateError } = await supabase
      .from("email_settings")
      .update({
        send_confirmation: settings.send_confirmation,
        send_cancelled: settings.send_cancelled,
        send_moved: settings.send_moved,
        send_reminder: settings.send_reminder,
        send_thank_you: settings.send_thank_you,
        send_no_show: settings.send_no_show,
        updated_at: new Date().toISOString(),
      })
      .eq("id", 1);

    setSaving(false);

    if (updateError) {
      setError(updateError.message);
      return;
    }
    setSaved(true);
  }

  return (
    <div className="card">
      <h2 style={{ marginTop: 0 }}>Customer emails</h2>
      <p style={{ color: "#666", marginTop: -8 }}>
        Turn any of these off to stop that kind of email going out altogether, across every
        appointment.
      </p>

      {loading || !settings ? (
        <p>Loading…</p>
      ) : (
        <>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th style={{ width: 70 }}>Send?</th>
                  <th>Email</th>
                  <th>What it covers</th>
                </tr>
              </thead>
              <tbody>
                {EMAIL_TOGGLE_FIELDS.map((f) => (
                  <tr key={f.key}>
                    <td>
                      <input
                        type="checkbox"
                        checked={Boolean(settings[f.key])}
                        onChange={() => toggle(f.key)}
                      />
                    </td>
                    <td style={{ fontWeight: 600, whiteSpace: "nowrap" }}>{f.label}</td>
                    <td style={{ color: "#888", fontSize: 13 }}>{f.hint}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {error && <p className="error-text">{error}</p>}
          {saved && <p style={{ color: "#166534" }}>Saved.</p>}

          <button
            type="button"
            className="primary"
            onClick={handleSave}
            disabled={saving}
            style={{ marginTop: 12 }}
          >
            {saving ? "Saving…" : "Save"}
          </button>
        </>
      )}
    </div>
  );
}

function SmsSettingsPanel() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [settings, setSettings] = useState<SmsSettings | null>(null);

  async function load() {
    setLoading(true);
    const { data, error: queryError } = await supabase
      .from("sms_settings")
      .select("*")
      .eq("id", 1)
      .maybeSingle();

    if (queryError) setError(queryError.message);
    else if (data) setSettings(data as SmsSettings);
    setLoading(false);
  }

  useEffect(() => {
    load();
  }, []);

  async function handleSave() {
    if (!settings) return;
    setSaving(true);
    setError(null);
    setSaved(false);

    const { error: updateError } = await supabase
      .from("sms_settings")
      .update({
        send_reminder: settings.send_reminder,
        updated_at: new Date().toISOString(),
      })
      .eq("id", 1);

    setSaving(false);

    if (updateError) {
      setError(updateError.message);
      return;
    }
    setSaved(true);
  }

  return (
    <div className="card">
      <h2 style={{ marginTop: 0 }}>Customer text reminders</h2>
      <p style={{ color: "#666", marginTop: -8 }}>
        This is the only kind of SMS CalenDesk sends — turning it off stops the text going out
        altogether, across every appointment.
      </p>

      {loading || !settings ? (
        <p>Loading…</p>
      ) : (
        <>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th style={{ width: 70 }}>Send?</th>
                  <th>Text</th>
                  <th>What it covers</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>
                    <input
                      type="checkbox"
                      checked={settings.send_reminder}
                      onChange={() =>
                        setSettings((prev) =>
                          prev ? { ...prev, send_reminder: !prev.send_reminder } : prev
                        )
                      }
                    />
                  </td>
                  <td style={{ fontWeight: 600, whiteSpace: "nowrap" }}>24-hour reminder</td>
                  <td style={{ color: "#888", fontSize: 13 }}>
                    Sent automatically, once a day, to customers with a phone number on file.
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {error && <p className="error-text">{error}</p>}
          {saved && <p style={{ color: "#166534" }}>Saved.</p>}

          <button
            type="button"
            className="primary"
            onClick={handleSave}
            disabled={saving}
            style={{ marginTop: 12 }}
          >
            {saving ? "Saving…" : "Save"}
          </button>
        </>
      )}
    </div>
  );
}

type FailedSmsRow = {
  id: string;
  start_time: string;
  sms_reminder_failed_at: string;
  sms_reminder_failure_reason: string | null;
  customers: { first_name: string; last_name: string | null; phone: string | null } | null;
};

/** Appointments whose 24-hour reminder text failed to send (e.g. SMS Works
 * ran out of credits) and were never retried — the cron only ever looks at
 * a rolling 24h-48h-ahead window, so once an appointment falls out of that
 * window (by the very next day) a failed send just silently never goes
 * out. This panel is how that becomes visible, with a one-click way to
 * send it now instead. Clears itself as each one is retried successfully,
 * or disappears on its own if the appointment is later cancelled/moved so
 * it no longer needs a reminder at all. */
function FailedSmsRemindersPanel() {
  const [items, setItems] = useState<FailedSmsRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});

  async function load() {
    setLoading(true);
    const { data, error: queryError } = await supabase
      .from("appointments")
      .select("id, start_time, sms_reminder_failed_at, sms_reminder_failure_reason, customers:customer_id(first_name,last_name,phone)")
      .not("sms_reminder_failed_at", "is", null)
      .is("sms_reminder_sent_at", null)
      .eq("status", "booked")
      .order("start_time", { ascending: false })
      .limit(100);

    if (queryError) setError(queryError.message);
    else setItems((data ?? []) as unknown as FailedSmsRow[]);
    setLoading(false);
  }

  useEffect(() => {
    load();
  }, []);

  async function handleRetry(id: string) {
    setRetryingId(id);
    setRowErrors((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });

    const retryError = await retrySmsReminder(id);

    setRetryingId(null);
    if (retryError) {
      setRowErrors((prev) => ({ ...prev, [id]: retryError }));
    } else {
      setItems((prev) => prev.filter((item) => item.id !== id));
    }
  }

  return (
    <div className="card">
      <h2 style={{ marginTop: 0 }}>Failed SMS reminders</h2>
      <p style={{ color: "#666", marginTop: -8 }}>
        These appointments' 24-hour reminder text failed to send (e.g. the account ran out of
        credits) and, since the reminder job only ever checks a day-or-two-ahead window, won&apos;t
        be retried on their own. Send one manually below, or it will simply never go out.
      </p>

      {loading ? (
        <p>Loading…</p>
      ) : error ? (
        <p className="error-text">{error}</p>
      ) : items.length === 0 ? (
        <p style={{ color: "#666" }}>None right now.</p>
      ) : (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Appointment</th>
                <th>Customer</th>
                <th>Phone</th>
                <th>Failed at</th>
                <th>Reason</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td style={{ whiteSpace: "nowrap" }}>{formatDateTime(item.start_time)}</td>
                  <td>{item.customers ? customerFullName(item.customers) : "—"}</td>
                  <td>{item.customers?.phone || "—"}</td>
                  <td style={{ whiteSpace: "nowrap" }}>{formatDateTime(item.sms_reminder_failed_at)}</td>
                  <td style={{ color: "#888", fontSize: 13, maxWidth: 260 }}>
                    {item.sms_reminder_failure_reason || "—"}
                    {rowErrors[item.id] && (
                      <p className="error-text" style={{ marginTop: 4, marginBottom: 0 }}>
                        Retry failed: {rowErrors[item.id]}
                      </p>
                    )}
                  </td>
                  <td>
                    <button
                      type="button"
                      onClick={() => handleRetry(item.id)}
                      disabled={retryingId === item.id}
                    >
                      {retryingId === item.id ? "Sending…" : "Retry now"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

type BankTransferRow = {
  id: string;
  start_time: string;
  checked_out_at: string;
  customers: { first_name: string; last_name: string | null } | null;
  appointment_services: {
    position: number | null;
    services: { name: string; price: number | null } | null;
  }[];
};

/** Appointments checked out with "Bank Transfer" that haven't yet been
 * acknowledged here — i.e. the money hasn't been confirmed as received in
 * the business's bank account. Acknowledging one just clears it from this
 * view; the checkout itself (and the appointment) is untouched. */
function BankTransfersPanel() {
  const { staff } = useCurrentStaff();
  const [items, setItems] = useState<BankTransferRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [ackingId, setAckingId] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    const { data, error: queryError } = await supabase
      .from("appointments")
      .select(
        "id, start_time, checked_out_at, customers:customer_id(first_name,last_name), appointment_services(position, services:service_id(name,price))"
      )
      .eq("payment_method", "bank_transfer")
      .is("bank_transfer_acknowledged_at", null)
      .order("checked_out_at", { ascending: true });

    if (queryError) setError(queryError.message);
    else setItems((data ?? []) as unknown as BankTransferRow[]);
    setLoading(false);
  }

  useEffect(() => {
    load();
  }, []);

  function servicesAndPrice(row: BankTransferRow) {
    const links = [...(row.appointment_services ?? [])].sort(
      (a, b) => (a.position ?? 0) - (b.position ?? 0)
    );
    const names = links.map((l) => l.services?.name).filter(Boolean) as string[];
    const total = links.some((l) => l.services?.price != null)
      ? links.reduce((sum, l) => sum + (l.services?.price ?? 0), 0)
      : null;
    return { names: names.join(", ") || "—", total };
  }

  async function handleAcknowledge(id: string) {
    setAckingId(id);
    const { error: updateError } = await supabase
      .from("appointments")
      .update({
        bank_transfer_acknowledged_at: new Date().toISOString(),
        bank_transfer_acknowledged_by_staff_id: staff?.id ?? null,
      })
      .eq("id", id);

    setAckingId(null);
    if (updateError) {
      setError(updateError.message);
      return;
    }
    setItems((prev) => prev.filter((item) => item.id !== id));
  }

  return (
    <div className="card">
      <h2 style={{ marginTop: 0 }}>Bank Transfers</h2>
      <p style={{ color: "#666", marginTop: -8 }}>
        Appointments checked out with "Bank Transfer" selected. Once you've confirmed the money's
        in the account, acknowledge it to clear it from this list.
      </p>

      {loading ? (
        <p>Loading…</p>
      ) : error ? (
        <p className="error-text">{error}</p>
      ) : items.length === 0 ? (
        <p style={{ color: "#666" }}>None right now.</p>
      ) : (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Appointment</th>
                <th>Customer</th>
                <th>Services</th>
                <th>Price paid</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => {
                const { names, total } = servicesAndPrice(item);
                return (
                  <tr key={item.id}>
                    <td style={{ whiteSpace: "nowrap" }}>{formatDateTime(item.start_time)}</td>
                    <td>{item.customers ? customerFullName(item.customers) : "—"}</td>
                    <td>{names}</td>
                    <td style={{ whiteSpace: "nowrap" }}>{total != null ? `£${total.toFixed(2)}` : "—"}</td>
                    <td>
                      <button
                        type="button"
                        onClick={() => handleAcknowledge(item.id)}
                        disabled={ackingId === item.id}
                      >
                        {ackingId === item.id ? "Saving…" : "Acknowledged"}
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
  );
}

type FeedbackRow = Feedback & { staff: { full_name: string } | null };

const FEEDBACK_CATEGORY_LABELS: Record<FeedbackCategory, string> = {
  bug: "Bug",
  idea: "Idea",
  other: "Other",
};

const FEEDBACK_CATEGORY_COLORS: Record<FeedbackCategory, string> = {
  bug: "#fee2e2",
  idea: "#dbeafe",
  other: "#f3f4f6",
};

const FEEDBACK_STATUS_LABELS: Record<FeedbackStatus, string> = {
  open: "Open",
  fixed: "Fixed",
  wont_fix: "Won't fix",
};

type FeedbackFilter = "open" | FeedbackStatus | "all";

/** Feedback beta testers have sent in from the "Feedback" button in the nav
 * bar — reviewed and triaged here. */
function FeedbackPanel() {
  const { staff } = useCurrentStaff();
  const [items, setItems] = useState<FeedbackRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<FeedbackFilter>("open");

  // Any updates_log entries already posted as a reply to a given feedback
  // row (see the "Updates" page/panel) — keyed by feedback_id so each item
  // below can show its own replies inline.
  const [responses, setResponses] = useState<Record<string, UpdateLogEntry[]>>({});
  const [replyOpenId, setReplyOpenId] = useState<string | null>(null);
  const [replyKind, setReplyKind] = useState<UpdateKind>("fixed");
  const [replyMessage, setReplyMessage] = useState("");
  const [replyError, setReplyError] = useState<string | null>(null);
  const [replyPosting, setReplyPosting] = useState(false);

  async function load() {
    setLoading(true);
    const [feedbackResult, responsesResult] = await Promise.all([
      supabase.from("feedback").select("*, staff:staff_id(full_name)").order("created_at", { ascending: false }),
      supabase
        .from("updates_log")
        .select("*")
        .not("feedback_id", "is", null)
        .order("created_at", { ascending: true }),
    ]);

    if (feedbackResult.error) setError(feedbackResult.error.message);
    else setItems((feedbackResult.data ?? []) as unknown as FeedbackRow[]);

    if (!responsesResult.error) {
      const grouped: Record<string, UpdateLogEntry[]> = {};
      for (const r of (responsesResult.data ?? []) as UpdateLogEntry[]) {
        if (!r.feedback_id) continue;
        (grouped[r.feedback_id] ??= []).push(r);
      }
      setResponses(grouped);
    }
    setLoading(false);
  }

  useEffect(() => {
    load();
  }, []);

  function openReplyForm(feedbackId: string) {
    setReplyOpenId(feedbackId);
    setReplyKind("fixed");
    setReplyMessage("");
    setReplyError(null);
  }

  async function submitReply(feedbackId: string, feedbackMessage: string) {
    if (!replyMessage.trim()) {
      setReplyError("Write a message first.");
      return;
    }
    setReplyError(null);
    setReplyPosting(true);
    const { data, error: insertError } = await supabase
      .from("updates_log")
      .insert({
        kind: replyKind,
        message: replyMessage.trim(),
        feedback_id: feedbackId,
        feedback_message: feedbackMessage,
        author_staff_id: staff?.id ?? null,
      })
      .select()
      .single();
    setReplyPosting(false);

    if (insertError) {
      setReplyError(insertError.message);
      return;
    }

    setResponses((prev) => ({
      ...prev,
      [feedbackId]: [...(prev[feedbackId] ?? []), data as UpdateLogEntry],
    }));
    setReplyOpenId(null);
    setReplyMessage("");
  }

  async function setStatus(id: string, status: FeedbackStatus) {
    setError(null);
    // Update in place rather than re-sorting/reloading the whole list, so
    // triaging several items in a row doesn't jump things around underfoot.
    setItems((prev) => prev.map((f) => (f.id === id ? { ...f, status } : f)));
    const { error: updateError } = await supabase.from("feedback").update({ status }).eq("id", id);
    if (updateError) {
      setError(updateError.message);
      load();
    }
  }

  async function handleDelete(id: string) {
    if (!confirm("Delete this feedback? This can't be undone.")) return;
    setError(null);
    const { error: deleteError } = await supabase.from("feedback").delete().eq("id", id);
    if (deleteError) {
      setError(deleteError.message);
      return;
    }
    setItems((prev) => prev.filter((f) => f.id !== id));
  }

  const openCount = items.filter((f) => f.status === "open").length;
  const visible = filter === "all" ? items : items.filter((f) => f.status === filter);

  return (
    <div className="card">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
        <h2 style={{ marginTop: 0, marginBottom: 0 }}>
          Feedback{openCount > 0 && <span style={{ color: "#c0392b" }}> ({openCount} open)</span>}
        </h2>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {(["open", "fixed", "wont_fix", "all"] as FeedbackFilter[]).map((f) => (
            <button
              key={f}
              type="button"
              className={filter === f ? "active-view" : undefined}
              onClick={() => setFilter(f)}
            >
              {f === "all" ? "All" : FEEDBACK_STATUS_LABELS[f]}
            </button>
          ))}
        </div>
      </div>
      <p style={{ color: "#666", marginTop: 4 }}>
        Submitted from the "Feedback" button in the nav bar, with who sent it and which page they
        were on.
      </p>

      {error && <p className="error-text">{error}</p>}

      {loading ? (
        <p>Loading…</p>
      ) : visible.length === 0 ? (
        <p style={{ color: "#888" }}>Nothing here.</p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {visible.map((f) => (
            <div
              key={f.id}
              style={{
                border: "1px solid #eee",
                borderRadius: 8,
                padding: "10px 12px",
                opacity: f.status === "open" ? 1 : 0.65,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
                <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                  <span
                    style={{
                      background: FEEDBACK_CATEGORY_COLORS[f.category],
                      borderRadius: 4,
                      padding: "2px 8px",
                      fontSize: 12,
                      fontWeight: 600,
                    }}
                  >
                    {FEEDBACK_CATEGORY_LABELS[f.category]}
                  </span>
                  <span style={{ fontSize: 13, color: "#666" }}>
                    {f.staff?.full_name ?? "Unknown"}
                    {f.page && ` · ${f.page}`} · {formatDateTime(f.created_at)}
                  </span>
                </div>
                <span style={{ fontSize: 12, color: "#888", whiteSpace: "nowrap" }}>
                  {FEEDBACK_STATUS_LABELS[f.status]}
                </span>
              </div>
              <p style={{ margin: "8px 0", whiteSpace: "pre-wrap" }}>{f.message}</p>

              {(responses[f.id] ?? []).length > 0 && (
                <div style={{ display: "flex", flexDirection: "column", gap: 6, margin: "0 0 8px" }}>
                  {responses[f.id].map((r) => (
                    <div
                      key={r.id}
                      style={{ background: "#f8fafc", border: "1px solid #eef0f2", borderRadius: 6, padding: "6px 10px" }}
                    >
                      <span
                        style={{
                          background: UPDATE_KIND_COLORS[r.kind],
                          borderRadius: 4,
                          padding: "1px 7px",
                          fontSize: 11,
                          fontWeight: 600,
                        }}
                      >
                        {UPDATE_KIND_LABELS[r.kind]}
                      </span>
                      <span style={{ fontSize: 13 }}> {r.message}</span>
                      <span style={{ fontSize: 12, color: "#888" }}> · {formatDateTime(r.created_at)}</span>
                    </div>
                  ))}
                </div>
              )}

              {replyOpenId === f.id && (
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: 6,
                    margin: "0 0 8px",
                    padding: "8px 10px",
                    background: "#fafafa",
                    borderRadius: 6,
                  }}
                >
                  <select value={replyKind} onChange={(e) => setReplyKind(e.target.value as UpdateKind)}>
                    {UPDATE_KIND_ORDER.map((k) => (
                      <option key={k} value={k}>
                        {UPDATE_KIND_LABELS[k]}
                      </option>
                    ))}
                  </select>
                  <textarea
                    value={replyMessage}
                    onChange={(e) => setReplyMessage(e.target.value)}
                    placeholder="What did you do about this? This is posted to the Updates page everyone can see."
                    rows={2}
                  />
                  {replyError && <p className="error-text">{replyError}</p>}
                  <div style={{ display: "flex", gap: 8 }}>
                    <button
                      type="button"
                      className="primary"
                      disabled={replyPosting}
                      onClick={() => submitReply(f.id, f.message)}
                    >
                      {replyPosting ? "Posting…" : "Post response"}
                    </button>
                    <button type="button" onClick={() => setReplyOpenId(null)}>
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {f.status !== "fixed" && (
                  <button type="button" onClick={() => setStatus(f.id, "fixed")}>
                    Mark fixed
                  </button>
                )}
                {f.status !== "wont_fix" && (
                  <button type="button" onClick={() => setStatus(f.id, "wont_fix")}>
                    Won't fix
                  </button>
                )}
                {f.status !== "open" && (
                  <button type="button" onClick={() => setStatus(f.id, "open")}>
                    Reopen
                  </button>
                )}
                {replyOpenId !== f.id && (
                  <button type="button" onClick={() => openReplyForm(f.id)}>
                    Respond
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleDelete(f.id)}
                  style={{ color: "#c0392b", marginLeft: "auto" }}
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Posts standalone entries to the staff-visible Updates log (anyone signed
 * in can read it — see src/app/updates/page.tsx), and lists every entry so
 * far, feedback replies included, for managing/deleting. A reply posted
 * from a specific feedback item above (FeedbackPanel's "Respond" button)
 * lands in the same table and shows up here too, tagged accordingly. */
function UpdatesPanel() {
  const { staff } = useCurrentStaff();
  const [items, setItems] = useState<UpdateLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [kind, setKind] = useState<UpdateKind>("changed");
  const [message, setMessage] = useState("");
  const [posting, setPosting] = useState(false);

  async function load() {
    setLoading(true);
    const { data, error: queryError } = await supabase
      .from("updates_log")
      .select("*")
      .order("created_at", { ascending: false });
    if (queryError) setError(queryError.message);
    else setItems((data ?? []) as UpdateLogEntry[]);
    setLoading(false);
  }

  useEffect(() => {
    load();
  }, []);

  async function handlePost(e: FormEvent) {
    e.preventDefault();
    if (!message.trim()) {
      setError("Write a message first.");
      return;
    }
    setError(null);
    setPosting(true);
    const { data, error: insertError } = await supabase
      .from("updates_log")
      .insert({ kind, message: message.trim(), author_staff_id: staff?.id ?? null })
      .select()
      .single();
    setPosting(false);

    if (insertError) {
      setError(insertError.message);
      return;
    }

    setItems((prev) => [data as UpdateLogEntry, ...prev]);
    setMessage("");
  }

  async function handleDelete(id: string) {
    if (!confirm("Delete this update? It'll disappear from the Updates page for everyone.")) return;
    setError(null);
    const { error: deleteError } = await supabase.from("updates_log").delete().eq("id", id);
    if (deleteError) {
      setError(deleteError.message);
      return;
    }
    setItems((prev) => prev.filter((u) => u.id !== id));
  }

  return (
    <div className="card">
      <h2 style={{ marginTop: 0 }}>Updates</h2>
      <p style={{ color: "#666", marginTop: 4 }}>
        Shown to every signed-in staff member on the "Updates" page — post anything worth telling
        the whole team about, whether or not someone reported it.
      </p>

      <form onSubmit={handlePost} style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 16 }}>
        <select value={kind} onChange={(e) => setKind(e.target.value as UpdateKind)} style={{ alignSelf: "flex-start" }}>
          {UPDATE_KIND_ORDER.map((k) => (
            <option key={k} value={k}>
              {UPDATE_KIND_LABELS[k]}
            </option>
          ))}
        </select>
        <textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="What changed?"
          rows={2}
        />
        {error && <p className="error-text">{error}</p>}
        <button type="submit" className="primary" disabled={posting} style={{ alignSelf: "flex-start" }}>
          {posting ? "Posting…" : "Post update"}
        </button>
      </form>

      {loading ? (
        <p>Loading…</p>
      ) : items.length === 0 ? (
        <p style={{ color: "#888" }}>Nothing posted yet.</p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {items.map((u) => (
            <div
              key={u.id}
              style={{
                border: "1px solid #eee",
                borderRadius: 8,
                padding: "8px 12px",
                display: "flex",
                justifyContent: "space-between",
                gap: 10,
                alignItems: "flex-start",
              }}
            >
              <div>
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
                {u.feedback_id && (
                  <span style={{ fontSize: 12, color: "#888", marginLeft: 6 }}>↳ reply to feedback</span>
                )}
                {u.feedback_message && (
                  <p style={{ margin: "6px 0 0", fontSize: 13, color: "#666", fontStyle: "italic" }}>
                    &ldquo;{u.feedback_message}&rdquo;
                  </p>
                )}
                <p style={{ margin: "6px 0 2px", whiteSpace: "pre-wrap" }}>{u.message}</p>
                <span style={{ fontSize: 12, color: "#888" }}>{formatDateTime(u.created_at)}</span>
              </div>
              <button type="button" onClick={() => handleDelete(u.id)} style={{ color: "#c0392b" }}>
                Delete
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function AdminExportPageInner() {
  const [activeTab, setActiveTab] = useState<AdminTab>("announcements");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastExportCount, setLastExportCount] = useState<number | null>(null);

  async function handleExport() {
    setError(null);
    setLastExportCount(null);

    if (!fromDate || !toDate) {
      setError("Pick both a from and a to date.");
      return;
    }
    // Both dates are local calendar days — query from the start of fromDate
    // up to (but not including) the start of the day *after* toDate, so the
    // whole of toDate itself is included.
    const from = new Date(`${fromDate}T00:00`);
    const to = new Date(`${toDate}T00:00`);
    to.setDate(to.getDate() + 1);
    if (to <= from) {
      setError("The to date must be on or after the from date.");
      return;
    }

    setExporting(true);
    try {
      const { data, error: queryError } = await supabase
        .from("appointments")
        .select(
          "start_time, staff:staff_id(full_name), customers:customer_id(first_name,last_name), appointment_services(position, services:service_id(name,price))"
        )
        .gte("start_time", from.toISOString())
        .lt("start_time", to.toISOString())
        .order("start_time", { ascending: true });

      if (queryError) {
        setError(queryError.message);
        return;
      }

      const rows = (data ?? []) as unknown as ExportRow[];

      if (rows.length === 0) {
        setError("No appointments found in that date range.");
        return;
      }

      // One CSV line per (appointment, service) pair, so "Service" and
      // "Price" each hold a single value — an appointment with several
      // services repeats its date/time/client/staff across several lines.
      // An appointment with no services at all still gets one line, with
      // both of those columns left blank.
      const lines = [["Date/Time", "Client", "Staff", "Service", "Price"].map(csvField).join(",")];
      let lineCount = 0;

      for (const row of rows) {
        const when = formatDateTime(row.start_time);
        const client = row.customers ? customerFullName(row.customers) : "";
        const staffName = row.staff?.full_name ?? "";
        const links = [...(row.appointment_services ?? [])].sort(
          (a, b) => (a.position ?? 0) - (b.position ?? 0)
        );

        if (links.length === 0) {
          lines.push([when, client, staffName, "", ""].map(csvField).join(","));
          lineCount++;
          continue;
        }

        for (const link of links) {
          const serviceName = link.services?.name ?? "";
          const price = link.services?.price != null ? link.services.price.toFixed(2) : "";
          lines.push([when, client, staffName, serviceName, price].map(csvField).join(","));
          lineCount++;
        }
      }

      const csv = lines.join("\n");
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `calendesk-appointments_${fromDate}_to_${toDate}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      setLastExportCount(lineCount);
    } finally {
      setExporting(false);
    }
  }

  return (
    <>
      <NavBar />
      <div className="page" style={{ maxWidth: "none" }}>
        <div className="admin-layout">
          <nav className="admin-sidebar">
            {ADMIN_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                className={activeTab === tab.id ? "active-view" : undefined}
                onClick={() => setActiveTab(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </nav>

          <div className="admin-content">
            {/* Every panel stays mounted (just hidden) instead of being
                conditionally rendered, so switching tabs never loses an
                in-progress edit in one you've navigated away from. */}
            <div style={{ display: activeTab === "announcements" ? "block" : "none" }}>
              <AnnouncementPanel />
            </div>
            <div style={{ display: activeTab === "emails" ? "block" : "none" }}>
              <EmailSettingsPanel />
            </div>
            <div style={{ display: activeTab === "sms" ? "block" : "none" }}>
              <SmsSettingsPanel />
            </div>
            <div style={{ display: activeTab === "failed-sms" ? "block" : "none" }}>
              <FailedSmsRemindersPanel />
            </div>
            <div style={{ display: activeTab === "bank-transfers" ? "block" : "none" }}>
              <BankTransfersPanel />
            </div>
            <div style={{ display: activeTab === "export" ? "block" : "none" }}>
              <div className="card">
                <h2 style={{ marginTop: 0 }}>Export appointments</h2>
                <p style={{ color: "#666", marginTop: -8 }}>
                  Downloads a CSV of every appointment in the chosen date range, one row per
                  service booked — date/time, client, staff, service and price.
                </p>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleExport();
                  }}
                >
                  <div className="form-grid-2" style={{ maxWidth: 420 }}>
                    <div className="field">
                      <label>From date</label>
                      <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
                    </div>
                    <div className="field">
                      <label>To date</label>
                      <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
                    </div>
                  </div>

                  {error && <p style={{ color: "#b91c1c" }}>{error}</p>}
                  {lastExportCount != null && (
                    <p style={{ color: "#166534" }}>
                      Downloaded {lastExportCount} row{lastExportCount === 1 ? "" : "s"}.
                    </p>
                  )}

                  <button
                    type="submit"
                    className="primary"
                    disabled={exporting || !fromDate || !toDate}
                    style={{ marginTop: 8 }}
                  >
                    {exporting ? "Exporting…" : "Export CSV"}
                  </button>
                </form>
              </div>
            </div>
            <div style={{ display: activeTab === "feedback" ? "block" : "none" }}>
              <FeedbackPanel />
            </div>
            <div style={{ display: activeTab === "updates" ? "block" : "none" }}>
              <UpdatesPanel />
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

export default function AdminExportPage() {
  return (
    <AuthGuard>
      <AdminGuard>
        <AdminExportPageInner />
      </AdminGuard>
    </AuthGuard>
  );
}
