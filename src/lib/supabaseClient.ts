import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  // Thrown only at request/build time, not at import time in a way that
  // breaks static analysis — but makes the missing-env-var case obvious
  // instead of a cryptic network error.
  console.warn(
    "Supabase env vars are missing. Set NEXT_PUBLIC_SUPABASE_URL and " +
      "NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local (and in Vercel's project settings)."
  );
}

export const supabase = createClient(supabaseUrl ?? "", supabaseAnonKey ?? "");

export type Staff = {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  created_at: string;
};

export type Customer = {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  notes: string | null;
  created_at: string;
};

export type Service = {
  id: string;
  name: string;
  duration_minutes: number;
  price: number | null;
  category: string | null;
  position: number;
  created_at: string;
};

export type Appointment = {
  id: string;
  staff_id: string | null;
  customer_id: string | null;
  start_time: string;
  end_time: string;
  notes: string | null;
  created_at: string;
};

// One appointment can have one or more services (many-to-many join).
export type AppointmentService = {
  appointment_id: string;
  service_id: string;
};
