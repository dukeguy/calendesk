// Plain-text body for the one SMS CalenDesk sends: the 24-hour
// appointment reminder. Kept to a single GSM-7 segment (160 characters) —
// a text that spills into a second segment is billed as 2 credits instead
// of 1 — unlike the much fuller HTML reminder email in
// ../email/templates.ts.

const BUSINESS_NAME = "Perfectly Polished";
const BUSINESS_PHONE = "01977 702 827";
const FACEBOOK_MESSENGER_URL = "m.me/perfectlypolishedfeatherstone";

// Service names are free text entered on the Admin page, so there's no
// guarantee they're short — cap how much of one gets included so a long
// name can never push the whole text into a second (and more expensive)
// segment.
const MAX_SERVICE_NAME_LENGTH = 25;

function truncateServiceName(name: string): string {
  // "..." (three ASCII periods), not a single "…" ellipsis character —
  // that one character isn't in the GSM-7 alphabet SMS normally uses, and
  // a single non-GSM-7 character anywhere in the text forces the *whole*
  // message into UCS-2 encoding, cutting the one-segment limit from 160
  // characters to 70. A clipped name meant to keep the text short was
  // doing the exact opposite — turning a 1-credit text into a 3-credit one.
  return name.length > MAX_SERVICE_NAME_LENGTH
    ? `${name.slice(0, MAX_SERVICE_NAME_LENGTH - 3)}...`
    : name;
}

function formatTime(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: "Europe/London",
  }).format(new Date(iso));
}

export type SmsReminderDetails = {
  serviceNames: string[];
  startTime: string; // ISO
};

/**
 * The 24-hour reminder text. Deliberately skips the customer's name,
 * staff name, and a full service breakdown — the email reminder covers
 * all of that. For an appointment with more than one treatment, names
 * only the first rather than listing them all, to stay short.
 *
 * Says "tomorrow" rather than the actual date — safe to do only because
 * the cron route that calls this (appointment-sms-reminders/route.ts)
 * now enforces a 24h-48h lead-time window, so nothing reaches this
 * function unless it genuinely is a day away. If that window design ever
 * changes back to "anything due soon", this wording needs to change with
 * it (see that route's own comment).
 */
export function reminderSms(d: SmsReminderDetails): string {
  let serviceClause = "appt";
  if (d.serviceNames.length === 1) {
    serviceClause = `${truncateServiceName(d.serviceNames[0])} appt`;
  } else if (d.serviceNames.length > 1) {
    serviceClause = `appt incl. ${truncateServiceName(d.serviceNames[0])}`;
  }

  return `${BUSINESS_NAME}: your ${serviceClause} is tomorrow at ${formatTime(
    d.startTime
  )}. Need to change? Call ${BUSINESS_PHONE} or FB ${FACEBOOK_MESSENGER_URL}`;
}
