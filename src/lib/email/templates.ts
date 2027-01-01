// HTML email bodies for the five customer-facing emails CalenDesk sends:
// booking confirmation, cancellation, reschedule ("moved"), a 24-hour
// reminder, and a thank-you after the visit. Kept as plain template
// strings (no email-building library) since these are simple, single-column
// messages — safe to render in virtually any email client.

import { summarizeServiceNames } from "@/lib/serviceNameSummary";

const BUSINESS_NAME = "Perfectly Polished Nails";
const BUSINESS_PHONE = "01977 702 827";
const BUSINESS_EMAIL = "admin@perfectlypolishednails.uk";
const BUSINESS_MESSENGER_URL = "http://m.me/perfectlypolishedfeatherstone";
const FACEBOOK_REVIEW_URL = "http://bit.ly/PP-FBReview";
const GOOGLE_REVIEW_URL = "http://bit.ly/PP-GReview";
const ACCENT_COLOR = "#b5739e";

export type AppointmentEmailDetails = {
  customerName: string;
  staffName?: string | null;
  serviceNames: string[];
  startTime: string; // ISO
  endTime: string; // ISO
  previousStartTime?: string; // only for "moved" — omitted when the start time didn't change
  previousServiceNames?: string[]; // only for "moved" — omitted when the services didn't change
  recurrenceNote?: string | null; // e.g. "This repeats weekly" — confirmation only
};

function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: "Europe/London",
  }).format(new Date(iso));
}

function formatTime(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: "Europe/London",
  }).format(new Date(iso));
}

function serviceList(names: string[]): string {
  return names.length > 0 ? summarizeServiceNames(names) : "your appointment";
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Wraps a body in a simple, single-column styled shell with the business's
 * name as a header and contact details as a footer. */
function layout(title: string, bodyHtml: string): string {
  return `
<!DOCTYPE html>
<html>
  <body style="margin:0; padding:0; background:#f6f3f4; font-family: Arial, Helvetica, sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f3f4; padding: 24px 0;">
      <tr>
        <td align="center">
          <table role="presentation" width="480" cellpadding="0" cellspacing="0" style="background:#ffffff; border-radius: 8px; overflow: hidden; max-width: 480px; width: 100%;">
            <tr>
              <td style="background:${ACCENT_COLOR}; padding: 20px 28px;">
                <span style="color:#ffffff; font-size: 18px; font-weight: bold;">${escapeHtml(
                  BUSINESS_NAME
                )}</span>
              </td>
            </tr>
            <tr>
              <td style="padding: 28px;">
                <h1 style="margin: 0 0 16px; font-size: 20px; color: #1a1a1a;">${escapeHtml(title)}</h1>
                <div style="font-size: 15px; line-height: 1.6; color: #333333;">
                  ${bodyHtml}
                </div>
              </td>
            </tr>
            <tr>
              <td style="padding: 20px 28px; border-top: 1px solid #eeeeee; font-size: 13px; color: #888888;">
                ${escapeHtml(BUSINESS_NAME)} &middot; ${escapeHtml(BUSINESS_PHONE)} &middot;
                <a href="mailto:${BUSINESS_EMAIL}" style="color:#888888;">${escapeHtml(BUSINESS_EMAIL)}</a>
                &middot;
                <a href="${BUSINESS_MESSENGER_URL}" style="color:#888888;">Message us on Facebook</a>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`.trim();
}

/** "call us on {phone} or message us on Facebook" — the shared phrasing
 * used everywhere the body text points the customer at a way to reach the
 * business (not just the footer, which is more easily missed). */
function contactPhrase(): string {
  return `call us on ${escapeHtml(
    BUSINESS_PHONE
  )} or <a href="${BUSINESS_MESSENGER_URL}" style="color:${ACCENT_COLOR};">message us on Facebook</a>`;
}

function detailsTable(rows: [string, string][]): string {
  const cells = rows
    .map(
      ([label, value]) => `
      <tr>
        <td style="padding: 4px 12px 4px 0; color:#888888; white-space:nowrap; vertical-align:top;">${escapeHtml(
          label
        )}</td>
        <td style="padding: 4px 0; color:#1a1a1a;">${value}</td>
      </tr>`
    )
    .join("");
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin: 16px 0;">${cells}</table>`;
}

export function confirmationEmail(d: AppointmentEmailDetails): { subject: string; html: string } {
  const rows: [string, string][] = [
    ["Service", escapeHtml(serviceList(d.serviceNames))],
    ["When", escapeHtml(formatDateTime(d.startTime))],
  ];
  if (d.staffName) rows.push(["With", escapeHtml(d.staffName)]);
  if (d.recurrenceNote) rows.push(["Repeats", escapeHtml(d.recurrenceNote)]);

  const html = layout(
    "Your appointment is booked",
    `<p>Hi ${escapeHtml(d.customerName)},</p>
     <p>This confirms your appointment at ${escapeHtml(BUSINESS_NAME)}.</p>
     ${detailsTable(rows)}
     <p>If you need to change or cancel this appointment, just ${contactPhrase()}.</p>
     <p>See you soon!</p>`
  );
  return { subject: `Appointment confirmed — ${formatDateTime(d.startTime)}`, html };
}

export function cancelledEmail(d: AppointmentEmailDetails): { subject: string; html: string } {
  const rows: [string, string][] = [
    ["Service", escapeHtml(serviceList(d.serviceNames))],
    ["Was", escapeHtml(formatDateTime(d.startTime))],
  ];
  if (d.recurrenceNote) rows.push(["Note", escapeHtml(d.recurrenceNote)]);

  const html = layout(
    "Your appointment has been cancelled",
    `<p>Hi ${escapeHtml(d.customerName)},</p>
     <p>Your appointment at ${escapeHtml(BUSINESS_NAME)} has been cancelled.</p>
     ${detailsTable(rows)}
     <p>If this wasn't expected, or you'd like to rebook, ${contactPhrase()}.</p>`
  );
  return { subject: "Your appointment has been cancelled", html };
}

export function noShowEmail(d: AppointmentEmailDetails): { subject: string; html: string } {
  const rows: [string, string][] = [
    ["Service", escapeHtml(serviceList(d.serviceNames))],
    ["Was", escapeHtml(formatDateTime(d.startTime))],
  ];

  const html = layout(
    "We missed you",
    `<p>Hi ${escapeHtml(d.customerName)},</p>
     <p>We've marked your appointment at ${escapeHtml(BUSINESS_NAME)} as a no-show, as we
     weren't able to see you at the booked time.</p>
     ${detailsTable(rows)}
     <p>If this isn't right, or you'd like to rebook, ${contactPhrase()}.</p>`
  );
  return { subject: "We missed you — appointment marked as a no-show", html };
}

/** Two service lists are "the same" if they contain the same names,
 * ignoring order — a pure reorder isn't a change worth emailing about. */
function sameServiceNames(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const sortedA = [...a].sort();
  const sortedB = [...b].sort();
  return sortedA.every((name, i) => name === sortedB[i]);
}

export function movedEmail(d: AppointmentEmailDetails): { subject: string; html: string } {
  // Only treat these as genuinely changed if the "previous" value is both
  // present and actually different — belt-and-braces against ever showing
  // the same time or service list as both "was" and "now", which would
  // look like a change happened when it didn't.
  const timeChanged = !!d.previousStartTime && d.previousStartTime !== d.startTime;
  const servicesChanged =
    !!d.previousServiceNames && !sameServiceNames(d.previousServiceNames, d.serviceNames);

  // When only one of time/services changed, the plain "Was"/"Now" labels
  // read fine on their own; when both changed in the same edit, label each
  // pair so it's clear which "was"/"now" refers to what.
  const both = timeChanged && servicesChanged;
  const rows: [string, string][] = [];
  if (servicesChanged) {
    rows.push([both ? "Services were" : "Was", escapeHtml(serviceList(d.previousServiceNames!))]);
    rows.push([
      both ? "Services now" : "Now",
      `<strong>${escapeHtml(serviceList(d.serviceNames))}</strong>`,
    ]);
  } else {
    rows.push(["Service", escapeHtml(serviceList(d.serviceNames))]);
  }
  if (timeChanged) {
    rows.push([both ? "Time was" : "Was", escapeHtml(formatDateTime(d.previousStartTime!))]);
    rows.push([
      both ? "Time now" : "Now",
      `<strong>${escapeHtml(formatDateTime(d.startTime))}</strong>`,
    ]);
  } else {
    rows.push(["When", escapeHtml(formatDateTime(d.startTime))]);
  }
  if (d.staffName) rows.push(["With", escapeHtml(d.staffName)]);
  if (d.recurrenceNote) rows.push(["Note", escapeHtml(d.recurrenceNote)]);

  const heading =
    timeChanged && servicesChanged
      ? "Your appointment has been updated"
      : timeChanged
      ? "Your appointment has been rescheduled"
      : "Your appointment has been updated";
  const intro =
    timeChanged && servicesChanged
      ? `Your appointment at ${escapeHtml(BUSINESS_NAME)} has a new time and services.`
      : timeChanged
      ? `Your appointment at ${escapeHtml(BUSINESS_NAME)} has been moved to a new time.`
      : `The services booked for your appointment at ${escapeHtml(BUSINESS_NAME)} have changed.`;

  const html = layout(
    heading,
    `<p>Hi ${escapeHtml(d.customerName)},</p>
     <p>${intro}</p>
     ${detailsTable(rows)}
     <p>If this doesn't work for you, ${contactPhrase()} and we'll sort out
     something else.</p>`
  );
  const subject = timeChanged
    ? `Appointment rescheduled — now ${formatDateTime(d.startTime)}`
    : "Your appointment has been updated";
  return { subject, html };
}

export function reminderEmail(d: AppointmentEmailDetails): { subject: string; html: string } {
  const rows: [string, string][] = [
    ["Service", escapeHtml(serviceList(d.serviceNames))],
    ["When", escapeHtml(formatDateTime(d.startTime))],
  ];
  if (d.staffName) rows.push(["With", escapeHtml(d.staffName)]);

  const html = layout(
    "See you tomorrow!",
    `<p>Hi ${escapeHtml(d.customerName)},</p>
     <p>Just a reminder that you have an appointment with us tomorrow.</p>
     ${detailsTable(rows)}
     <p>Need to change anything? Just ${contactPhrase()}.</p>`
  );
  return { subject: `Reminder: your appointment tomorrow at ${formatTime(d.startTime)}`, html };
}

/** A small pill-style link button — used for the two review links below. */
function reviewButton(url: string, label: string): string {
  return `<a href="${url}" style="display:inline-block; background:${ACCENT_COLOR}; color:#ffffff; text-decoration:none; font-weight:bold; padding:10px 18px; border-radius:6px; margin:4px 8px 4px 0;">${escapeHtml(
    label
  )}</a>`;
}

export function thankYouEmail(d: AppointmentEmailDetails): { subject: string; html: string } {
  const html = layout(
    "Thank you for visiting!",
    `<p>Hi ${escapeHtml(d.customerName)},</p>
     <p>Thanks so much for coming in to see us${
       d.staffName ? ` and letting ${escapeHtml(d.staffName)} take care of you` : ""
     } today. We hope you love your ${escapeHtml(serviceList(d.serviceNames))}!</p>
     <p>If you have a moment, a review really helps us out:</p>
     <p>${reviewButton(FACEBOOK_REVIEW_URL, "Review us on Facebook")}${reviewButton(
       GOOGLE_REVIEW_URL,
       "Review us on Google"
     )}</p>
     <p>We'd love to see you again — ${contactPhrase()} any time you'd like to
     book your next visit.</p>`
  );
  return { subject: "Thank you for visiting us!", html };
}
