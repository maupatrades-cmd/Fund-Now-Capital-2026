import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";

// Staff activity record (owner, 1 Dec 2026; 20261201091000). Owner-only RPCs: everyone else is refused by the server.
// One feed from staff_audit_events + activity_logs, plus per-person counts. Refreshes every minute while open.

export type StaffActivityRow = {
  occurred_at: string;
  source: "audit" | "activity";
  person_id: string;
  person_name: string;
  person_role: string;
  event_type: string;
  entity_type: string;
  entity_id: string | null;
  subject_kind: "lead" | "client" | "person" | "task" | null;
  subject_id: string | null;
  subject_name: string | null;
  document_type: string | null;
  period_start: string | null;
  note: string | null;
  extra: Record<string, unknown> | null;
  repeat_count: number;
};

export type StaffActivitySummary = {
  person_id: string;
  person_name: string;
  person_role: string;
  files_registered: number;
  details_captured: number;
  documents_uploaded: number;
  documents_opened: number;
  tasks_completed: number;
  calls_logged: number;
  agents_added: number;
  forms_scanned: number;
  daily_log_saved: boolean;
  total_actions: number;
  first_at: string | null;
  last_at: string | null;
};

export type StaffActivityRange = { from: string; to: string };

const REFRESH_MS = 60_000;

export function useStaffActivity(person: string | null, range: StaffActivityRange) {
  return useQuery({
    queryKey: ["staff-activity", person, range.from, range.to],
    refetchInterval: REFRESH_MS,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("owner_staff_activity", {
        p_person: person, p_from: range.from, p_to: range.to, p_limit: 1000,
      });
      if (error) throw error;
      return (data ?? []) as StaffActivityRow[];
    },
  });
}

export function useStaffActivitySummary(range: StaffActivityRange) {
  return useQuery({
    queryKey: ["staff-activity-summary", range.from, range.to],
    refetchInterval: REFRESH_MS,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("owner_staff_activity_summary", { p_from: range.from, p_to: range.to });
      if (error) throw error;
      return (data ?? []) as StaffActivitySummary[];
    },
  });
}
