import { supabase } from "@/lib/supabaseClient";

/**
 * Records a kiosk-confirmed save in kiosk_action_log, so an admin can see
 * who (by PIN) did what from a shared kiosk device. Best-effort — a logging
 * failure shouldn't undo or block the save that already happened.
 */
export async function logKioskAction(params: {
  staffId: string;
  action: string;
  recordId?: string | null;
  details?: Record<string, unknown>;
}) {
  const {
    data: { user },
  } = await supabase.auth.getUser();

  await supabase.from("kiosk_action_log").insert({
    staff_id: params.staffId,
    performed_by_user_id: user?.id ?? null,
    action: params.action,
    record_id: params.recordId ?? null,
    details: params.details ?? null,
  });
}
