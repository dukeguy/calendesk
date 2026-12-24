// Plain-text body for the one SMS CalenDesk sends: the 24-hour
// appointment reminder. Kept short — a GSM-7 text is billed per
// 160-character segment (153 once it spans more than one), so this is
// deliberately a single line, unlike the much fuller HTML reminder email
// in ../email/templates.ts.

import { summarizeServiceNames } from "@/lib/serviceNameSummary";

const BUSINESS_NAME = "Perfectly Polished Nails";
const BUSINESS_PHONE = "01977 702 827";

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
 * all of that — and just gives enough to jog their memory plus a way to
 * change it.
 */
export function reminderSms(d: SmsReminderDetails): string {
  const service = d.serviceNames.length > 0 ? summarizeServiceNames(d.serviceNames) : "appointment";
  return `${BUSINESS_NAME}: reminder, your ${service} is tomorrow at ${formatTime(
    d.startTime
  )}. Need to change it? Call ${BUSINESS_PHONE}.`;
}
