import { docTypeLabel } from "@/lib/documents";
import type { StaffActivityRow } from "@/hooks/useStaffActivity";

// Plain-English sentences for the owner's Staff activity record (owner, 1 Dec 2026). Pure functions: the page and the
// printed record use the same words. Unknown events fall back to a readable version of the raw event name.

const SAST = "Africa/Johannesburg";

function monthOf(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(`${iso.slice(0, 10)}T00:00:00`);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-ZA", { month: "short", year: "numeric" });
}

function humanise(raw: string): string {
  const s = raw.replace(/_/g, " ").toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function docName(r: StaffActivityRow): string {
  if (!r.document_type) return "a document";
  const month = monthOf(r.period_start);
  return `${docTypeLabel(r.document_type)}${month ? ` (${month})` : ""}`;
}

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);

// The main sentence, without the business name (the page renders that as a link after it).
export function activityVerb(r: StaffActivityRow): string {
  const x = r.extra ?? {};
  switch (r.event_type) {
    case "registered": return "Registered a new file";
    case "details_captured": return "Filled in the full lead details";
    case "document_uploaded": return `Uploaded ${docName(r)}`;
    case "document_viewed": return `Opened ${docName(r)}`;
    case "document_downloaded": return `Downloaded ${docName(r)}`;
    case "document_chaser_done": return "Chased the client for documents";
    case "assignee_changed": return `Gave the file to ${str(x.to_name) ?? "someone else"}`;
    case "status_changed": return `Moved the file to "${humanise(str(x.to) ?? "a new status")}"`;
    case "registration_conflict_flagged": return "Flagged a possible duplicate file";
    case "task_created": return "Created a task";
    case "task_accepted": return "Accepted a task";
    case "task_assigned": return "Assigned a task";
    case "task_routed": return "Passed on a task";
    case "task_completed": return "Completed a task";
    case "answer_item_logged": return `Logged a question${str(x.topic) ? `: ${x.topic}` : ""}`;
    case "answer_item_answered": return `Answered a question${str(x.topic) ? `: ${x.topic}` : ""}`;
    case "checkin_completed": return "Did the daily check-in";
    case "call_logged": return "Logged a call";
    case "agent_added": case "field_agent_added": return "Added an agent";
    case "agent_details_saved": return "Saved an agent's details";
    case "agent_corrected": return "Corrected an agent's details";
    case "agent_bank_details_captured": return "Captured an agent's banking details";
    case "agent_code_issued": return "Issued an Agent Code";
    case "onboarding_item_received": return `Received an onboarding item${str(x.item) ? ` (${humanise(String(x.item))})` : ""}`;
    case "onboarding_item_withdrawn": return "Withdrew an onboarding item";
    case "escalation_raised": return `Escalated to you${str(x.title) ? `: ${x.title}` : ""}`;
    case "escalation_resolved": return "Resolved an escalation";
    case "notice_posted": return `Posted a notice${str(x.title) ? `: ${x.title}` : ""}`;
    case "diary_event_created": return `Added to your diary${str(x.title) ? `: ${x.title}` : ""}`;
    case "outbound_route_started": return "Started an outbound call list";
    case "admin_fee_invoice_issued": return "Issued an admin-fee invoice";
    case "admin_fee_invoice_voided": return "Cancelled an admin-fee invoice";
    case "admin_fee_day_reconciled": return "Balanced the day's admin fees";
    case "SAVED": return r.repeat_count > 1 ? `Wrote the daily log (saved ${r.repeat_count} times)` : "Wrote the daily log";
    case "CREATE":
      if (r.entity_type === "lead") return "Created a lead";
      if (r.entity_type === "client") return "Created a client";
      if (r.entity_type === "scanned_form") return `Uploaded a scanned form${str(x.form_code) ? ` (${x.form_code})` : ""}`;
      if (r.entity_type === "call_log") return "Logged a call";
      return `Added a ${humanise(r.entity_type).toLowerCase()}`;
    case "UPDATE":
      if (r.entity_type === "lead") return "Updated a lead";
      if (r.entity_type === "client") return "Updated a client";
      if (r.entity_type === "profile") return "Updated a person's details";
      return `Updated a ${humanise(r.entity_type).toLowerCase()}`;
    default: return humanise(r.event_type);
  }
}

// Where the business / person name links to on the owner side.
export function subjectHref(r: StaffActivityRow): string | null {
  if (!r.subject_id) return null;
  switch (r.subject_kind) {
    case "lead": return `/leads/${r.subject_id}`;
    case "client": return `/clients/${r.subject_id}`;
    case "task": return "/staff/tasks";
    default: return null;
  }
}

export function sastTime(iso: string): string {
  return new Intl.DateTimeFormat("en-ZA", { timeZone: SAST, hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
}

export function sastDayKey(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: SAST, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
}

export function sastDayLabel(dayKey: string): string {
  return new Date(`${dayKey}T12:00:00`).toLocaleDateString("en-ZA", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}

// Start of a SAST calendar day as an ISO instant (SAST is UTC+2 all year).
export function sastDayStart(dayKey: string): string {
  return new Date(`${dayKey}T00:00:00+02:00`).toISOString();
}

export function todayKey(): string {
  return sastDayKey(new Date().toISOString());
}

export function addDays(dayKey: string, n: number): string {
  const d = new Date(`${dayKey}T12:00:00+02:00`);
  d.setUTCDate(d.getUTCDate() + n);
  return sastDayKey(d.toISOString());
}

export type PeriodChoice = "today" | "yesterday" | "week" | "custom";

// A period as [from, to) instants. "This week" starts on Monday.
export function periodRange(choice: PeriodChoice, customFrom: string, customTo: string): { from: string; to: string; label: string } {
  const today = todayKey();
  if (choice === "yesterday") {
    const y = addDays(today, -1);
    return { from: sastDayStart(y), to: sastDayStart(today), label: sastDayLabel(y) };
  }
  if (choice === "week") {
    const dow = new Date(`${today}T12:00:00+02:00`).getUTCDay(); // 0 = Sunday
    const monday = addDays(today, -((dow + 6) % 7));
    return { from: sastDayStart(monday), to: sastDayStart(addDays(today, 1)), label: `${sastDayLabel(monday)} to today` };
  }
  if (choice === "custom" && customFrom && customTo && customTo >= customFrom) {
    return {
      from: sastDayStart(customFrom), to: sastDayStart(addDays(customTo, 1)),
      label: customFrom === customTo ? sastDayLabel(customFrom) : `${sastDayLabel(customFrom)} to ${sastDayLabel(customTo)}`,
    };
  }
  return { from: sastDayStart(today), to: sastDayStart(addDays(today, 1)), label: sastDayLabel(today) };
}
