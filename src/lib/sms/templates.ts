// Plain-text body for the one SMS CalenDesk sends: the 24-hour
// appointment reminder. Aimed at a single GSM-7 segment (160 characters)
// where possible — a text that spills into a second segment is billed as
// 2 credits instead of 1 — unlike the much fuller HTML reminder email in
// ../email/templates.ts. No business-name prefix (the sender name/number
// already tells the customer who it's from), and the Facebook link is
// written out in full — SMS Works shortens links (and, failing that, can
// trim an over-length message with its own AI summarizing) before
// sending, so there's no need to hand-truncate anything here.

const BUSINESS_PHONE = "01977 702 827";
const FACEBOOK_MESSENGER_URL = "https://m.me/perfectlypolishedfeatherstone";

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
