import { NextResponse } from "next/server";
import { requireStaffSession } from "@/lib/email/requireStaffSession";
import { sendZohoEmail } from "@/lib/email/zoho";
import {
  cancelledEmail,
  confirmationEmail,
  movedEmail,
  noShowEmail,
  type AppointmentEmailDetails,
} from "@/lib/email/templates";

export const runtime = "nodejs";

type Body = AppointmentEmailDetails & {
  kind: "confirmation" | "cancelled" | "moved" | "no_show";
  to: string;
};

// Sends one of the "live action" customer emails — booking confirmation,
// cancellation, reschedule, or no-show — triggered directly from the
// Calendar page right after the staff member saves/cancels/marks-no-show/
// drags/resizes an appointment. The 24-hour reminder and thank-you emails
// are separate, scheduled jobs (see src/app/api/cron/*) since they fire on
// their own timer rather than in response to a staff action.
//
// All the appointment details are sent in the request body rather than
// looked up here — the calendar page already has them in memory, and
// looking them up here would need its own appointment-id round trip for no
// real benefit.
export async function POST(request: Request) {
  const user = await requireStaffSession(request);
  if (!user) {
    return NextResponse.json({ ok: false, error: "Not signed in." }, { status: 401 });
  }

  let body: Body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid request body." }, { status: 400 });
  }

  if (!body.to || !body.kind || !body.startTime || !body.endTime) {
    return NextResponse.json({ ok: false, error: "Missing required fields." }, { status: 400 });
  }

  const details: AppointmentEmailDetails = {
    customerName: body.customerName || "there",
    staffName: body.staffName,
    serviceNames: body.serviceNames || [],
    startTime: body.startTime,
    endTime: body.endTime,
    previousStartTime: body.previousStartTime,
    previousServiceNames: body.previousServiceNames,
    recurrenceNote: body.recurrenceNote,
  };

  const { subject, html } =
    body.kind === "cancelled"
      ? cancelledEmail(details)
      : body.kind === "moved"
      ? movedEmail(details)
      : body.kind === "no_show"
      ? noShowEmail(details)
      : confirmationEmail(details);

  try {
    await sendZohoEmail({ to: body.to, toName: body.customerName, subject, html });
  } catch (err) {
    console.error("send-appointment-email failed", err);
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Send failed." },
      { status: 502 }
    );
  }

  return NextResponse.json({ ok: true });
}
