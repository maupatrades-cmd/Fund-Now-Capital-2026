// Notification presentation helpers (A11 / SPEC S4).
// Labels + icons cover the full `notification_event_type` enum (37 values —
// 30 verified 2026-07-31 + LEAD_SUBMITTED_BY_CONTRACTOR (LEAD-SUBMIT lane
// 2026-08-02) + CONTRACTOR_APPLICATION_RECEIVED (APPLY-ROUTE lane 2026-08-03)
// + TERMS_UPDATED (TC-FRAMEWORK lane 2026-08-03)
// + PARTNER_INVOICE_{SUBMITTED,APPROVED,REJECTED,PAID} (DOCTOR-INVOICING/C4
// lane 2026-08-03)). Any unknown/future value still
// degrades gracefully: eventLabel() falls back to the raw enum string and
// eventIcon() falls back to the Bell icon.
import {
  Bell,
  NotebookPen,
  CheckCircle2,
  PartyPopper,
  Banknote,
  UserPlus,
  UserCheck,
  UserX,
  UserSearch,
  UserCog,
  PencilLine,
  FileText,
  FileX,
  FileWarning,
  Send,
  XCircle,
  Award,
  Clock,
  BarChart3,
  CalendarClock,
  MessagesSquare,
  Siren,
  MessageSquareWarning,
  Megaphone,
  ClipboardCheck,
  ListTodo,
  Route,
  AlarmClock,
  ReceiptText,
  TriangleAlert,
  CircleDollarSign,
  Gift,
  Handshake,
  Inbox,
  MessageSquare,
  ScrollText,
  Target,
  TrendingUp,
  BadgeCheck,
  Wrench,
  type LucideIcon,
} from "lucide-react";

export type Notification = {
  id: string;
  user_id: string;
  event_type: string;
  title: string;
  body_text: string | null;
  body_html: string | null;
  link_url: string | null;
  data: Record<string, unknown> | null;
  read_status: boolean;
  created_at: string;
  read_at: string | null;
};

// Full S4 event list — all 37 `notification_event_type` enum values, in enum
// order (TERMS_UPDATED by the TC-FRAMEWORK lane; PARTNER_INVOICE_* by the
// DOCTOR-INVOICING/C4 lane — both 2026-08-03).
// The filter and preferences matrix cover them all.
export const NOTIFICATION_EVENT_TYPES = [
  { value: "LEAD_CREATED_FOR_YOU", label: "Lead created for you" },
  { value: "LEAD_SUBMITTED_BY_PARTNER", label: "Lead submitted by partner" },
  { value: "LEAD_SUBMITTED_BY_CONTRACTOR", label: "Lead submitted by contractor" },
  { value: "LEAD_QUALIFICATION_UPDATED", label: "Lead qualification updated" },
  { value: "DEAL_SUBMITTED_TO_FUNDER", label: "Deal submitted to funder" },
  { value: "DEAL_APPROVED", label: "Deal approved" },
  { value: "DEAL_DECLINED", label: "Deal declined" },
  { value: "DEAL_FUNDED", label: "Deal funded" },
  { value: "COMMISSION_PAID", label: "Commission paid" },
  { value: "FUNDER_RESPONSE_RECEIVED", label: "Funder response received" },
  { value: "CLIENT_MESSAGE_RECEIVED", label: "Client message received" },
  { value: "FOLLOW_UP_DUE", label: "Follow-up due" },
  { value: "DIARY_BOOKING_CHANGED", label: "Diary booking changed" },
  { value: "STAFF_TASK_ASSIGNED", label: "Task given to you" },
  { value: "STAFF_TASK_DECLINED", label: "Task declined" },
  { value: "STAFF_TASK_IMPORTANT", label: "Important task from the Director" },
  { value: "STAFF_TASK_QUESTION", label: "Question about a task you gave" },
  { value: "OUTBOUND_LEAD_ROUTED", label: "Outbound lead sent to you" },
  { value: "DOCUMENTS_APPROVED_IN_ABSENCE", label: "Documents approved while you were away" },
  { value: "TEAM_APPOINTMENT_CHANGED", label: "Team appointment changed" },
  { value: "STAFF_NOTICE_POSTED", label: "New notice" },
  { value: "INTERNAL_MESSAGE_RECEIVED", label: "New message" },
  { value: "STAFF_ESCALATION_RAISED", label: "Escalated to the Director" },
  { value: "STAFF_COMPLAINT_LOGGED", label: "Complaint logged" },
  { value: "COMMISSION_NOTICE_ROUTED", label: "Commission notice" },
  { value: "PAYROLL_CYCLE_CHANGED", label: "Payroll cycle" },
  { value: "PAYSLIP_STATUS_CHANGED", label: "Payslip" },
  { value: "FIELD_LEAD_UPDATED", label: "Field lead" },
  { value: "FIELD_AGENT_ADDED", label: "Field agent added" },
  { value: "AGENT_DETAILS_CORRECTED", label: "Agent details corrected" },
  { value: "DAILY_LOG_REMINDER", label: "Daily log reminder" },
  { value: "STAFF_FILE_REGISTERED", label: "New file registered by staff" },
  { value: "STAFF_DAILY_SUMMARY", label: "Staff daily summary" },
  { value: "LEAD_FEE_STATUS_CHANGED", label: "Lead fee" },
  { value: "AGENT_ONBOARDING_READY", label: "Agent Code can be issued" },
  { value: "AGENT_CODE_ISSUED", label: "Agent Code issued" },
  { value: "BADGE_EARNED", label: "Badge earned" },
  { value: "MONTHLY_TARGET_MILESTONE", label: "Monthly target milestone" },
  { value: "TIER_REVIEW_UPCOMING", label: "Tier review upcoming" },
  { value: "FUNDER_RATE_CONFIRMED", label: "Funder rate confirmed" },
  { value: "DOCUMENT_UPLOADED", label: "Document uploaded" },
  { value: "SYSTEM_MAINTENANCE", label: "System maintenance" },
  { value: "WEEKLY_SUMMARY", label: "Weekly summary" },
  { value: "LEAD_QUALIFIED", label: "Lead qualified" },
  { value: "LEAD_NOT_QUALIFIED", label: "Lead not qualified" },
  { value: "LEAD_STARTED_QUALIFICATION", label: "Lead started qualification" },
  { value: "LEAD_UPDATED", label: "Lead updated" },
  { value: "DOCUMENT_EXPIRING_30D", label: "Document expiring (30 days)" },
  { value: "DOCUMENT_EXPIRING_7D", label: "Document expiring (7 days)" },
  { value: "DOCUMENT_EXPIRED", label: "Document expired" },
  { value: "LEAD_DOCUMENT_REJECTED", label: "Document rejected" },
  { value: "FUNDER_INVOICE_ISSUED", label: "Invoice issued" },
  { value: "INVOICE_OVERDUE", label: "Invoice overdue" },
  { value: "INVOICE_MARKED_PAID", label: "Invoice paid" },
  { value: "BONUS_PAID", label: "Bonus paid" },
  { value: "CONTRACTOR_APPLICATION_RECEIVED", label: "New contractor application" },
  { value: "TERMS_UPDATED", label: "Terms & Conditions updated" },
  { value: "PARTNER_INVOICE_SUBMITTED", label: "Partner invoice submitted" },
  { value: "PARTNER_INVOICE_APPROVED", label: "Partner invoice approved" },
  { value: "PARTNER_INVOICE_REJECTED", label: "Partner invoice rejected" },
  { value: "PARTNER_INVOICE_PAID", label: "Partner invoice paid" },
] as const;

const EVENT_LABEL = new Map<string, string>(
  NOTIFICATION_EVENT_TYPES.map((e) => [e.value, e.label]),
);

export function eventLabel(value: string): string {
  return EVENT_LABEL.get(value) ?? value;
}

// Every enum value maps to a lucide icon; unknown values fall back to Bell.
const EVENT_ICON: Record<string, LucideIcon> = {
  // Leads
  LEAD_CREATED_FOR_YOU: UserPlus,
  LEAD_SUBMITTED_BY_PARTNER: Handshake,
  LEAD_SUBMITTED_BY_CONTRACTOR: Handshake,
  LEAD_QUALIFICATION_UPDATED: UserCog,
  LEAD_STARTED_QUALIFICATION: UserSearch,
  LEAD_QUALIFIED: UserCheck,
  LEAD_NOT_QUALIFIED: UserX,
  LEAD_UPDATED: PencilLine,
  LEAD_DOCUMENT_REJECTED: FileWarning,
  // Deals
  DEAL_SUBMITTED_TO_FUNDER: Send,
  DEAL_APPROVED: CheckCircle2,
  DEAL_DECLINED: XCircle,
  DEAL_FUNDED: PartyPopper,
  FUNDER_RESPONSE_RECEIVED: Inbox,
  // Money
  COMMISSION_PAID: Banknote,
  FUNDER_INVOICE_ISSUED: ReceiptText,
  INVOICE_OVERDUE: TriangleAlert,
  INVOICE_MARKED_PAID: CircleDollarSign,
  BONUS_PAID: Gift,
  FUNDER_RATE_CONFIRMED: BadgeCheck,
  // Documents
  DOCUMENT_UPLOADED: FileText,
  DOCUMENT_EXPIRING_30D: CalendarClock,
  DOCUMENT_EXPIRING_7D: AlarmClock,
  DOCUMENT_EXPIRED: FileX,
  // Partner invoices (C4)
  PARTNER_INVOICE_SUBMITTED: ReceiptText,
  PARTNER_INVOICE_APPROVED: CheckCircle2,
  PARTNER_INVOICE_REJECTED: FileX,
  PARTNER_INVOICE_PAID: CircleDollarSign,
  // Team / onboarding
  CONTRACTOR_APPLICATION_RECEIVED: UserPlus,
  TERMS_UPDATED: ScrollText,
  // Engagement / ops
  CLIENT_MESSAGE_RECEIVED: MessageSquare,
  FOLLOW_UP_DUE: Clock,
  DIARY_BOOKING_CHANGED: CalendarClock,
  STAFF_TASK_ASSIGNED: ListTodo,
  STAFF_TASK_DECLINED: XCircle,
  STAFF_TASK_IMPORTANT: Siren,
  STAFF_TASK_QUESTION: MessageSquare,
  OUTBOUND_LEAD_ROUTED: Route,
  DOCUMENTS_APPROVED_IN_ABSENCE: ClipboardCheck,
  TEAM_APPOINTMENT_CHANGED: CalendarClock,
  STAFF_NOTICE_POSTED: Megaphone,
  INTERNAL_MESSAGE_RECEIVED: MessagesSquare,
  STAFF_ESCALATION_RAISED: Siren,
  STAFF_COMPLAINT_LOGGED: MessageSquareWarning,
  COMMISSION_NOTICE_ROUTED: Banknote,
  PAYROLL_CYCLE_CHANGED: CalendarClock,
  PAYSLIP_STATUS_CHANGED: FileText,
  FIELD_LEAD_UPDATED: Route,
  FIELD_AGENT_ADDED: UserPlus,
  AGENT_DETAILS_CORRECTED: UserPlus,
  DAILY_LOG_REMINDER: NotebookPen,
  STAFF_FILE_REGISTERED: UserPlus,
  STAFF_DAILY_SUMMARY: BarChart3,
  LEAD_FEE_STATUS_CHANGED: Banknote,
  AGENT_ONBOARDING_READY: ClipboardCheck,
  AGENT_CODE_ISSUED: UserCheck,
  BADGE_EARNED: Award,
  MONTHLY_TARGET_MILESTONE: Target,
  TIER_REVIEW_UPCOMING: TrendingUp,
  WEEKLY_SUMMARY: BarChart3,
  SYSTEM_MAINTENANCE: Wrench,
};

export function eventIcon(value: string): LucideIcon {
  return EVENT_ICON[value] ?? Bell;
}

export function eventIconClass(value: string): string {
  switch (value) {
    // Money in / success → brand green
    case "DEAL_FUNDED":
    case "COMMISSION_PAID":
    case "INVOICE_MARKED_PAID":
    case "BONUS_PAID":
    case "PARTNER_INVOICE_PAID":
      return "text-brand-green";
    // Positive / approval → brand teal
    case "DEAL_APPROVED":
    case "LEAD_QUALIFIED":
    case "FUNDER_INVOICE_ISSUED":
    case "PARTNER_INVOICE_APPROVED":
      return "text-brand-teal";
    // Negative / error → red
    case "DEAL_DECLINED":
    case "LEAD_NOT_QUALIFIED":
    case "DOCUMENT_EXPIRED":
    case "LEAD_DOCUMENT_REJECTED":
    case "INVOICE_OVERDUE":
    case "PARTNER_INVOICE_REJECTED":
      return "text-red-600";
    // Warning (expiring soon) → amber
    case "DOCUMENT_EXPIRING_30D":
    case "DOCUMENT_EXPIRING_7D":
      return "text-amber-600";
    default:
      return "text-brand-navy";
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Notification Preferences matrix (Sprint 4 Lane 4d)
// ─────────────────────────────────────────────────────────────────────────────

// The two configurable channels in the per-portal preferences matrix. These map
// 1:1 to the `p_channel` argument of the set_notification_preference /
// check_notification_channel_enabled RPCs. WhatsApp + SMS are deliberately out
// of scope here (Phase D). `column` is the wide-table column each channel reads
// back from get_my_notification_preferences().
export type PrefChannel = "in_app" | "email";
export const PREF_MATRIX_CHANNELS = [
  { channel: "in_app", label: "In-app", column: "in_app_enabled" },
  { channel: "email", label: "Email", column: "email_enabled" },
] as const satisfies ReadonlyArray<{
  channel: PrefChannel;
  label: string;
  column: "in_app_enabled" | "email_enabled";
}>;

export type PortalRole = "owner" | "partner" | "contractor";

// Which events each role can actually receive, so a partner/contractor sees a
// relevant matrix rather than the full owner-only firehose. The owner sees
// everything. Partner/contractor lists are generous — every event that already
// fires to them today (S2/S4) plus the engagement events reserved for the
// Phase D portal — so no notification they could get is un-configurable. Each
// list is intersected with NOTIFICATION_EVENT_TYPES in enum order below, so a
// stale/typo'd value is simply dropped rather than rendering a bogus row.
const PARTNER_EVENTS: readonly string[] = [
  "LEAD_CREATED_FOR_YOU",
  "LEAD_SUBMITTED_BY_PARTNER",
  "LEAD_STARTED_QUALIFICATION",
  "LEAD_QUALIFIED",
  "LEAD_NOT_QUALIFIED",
  "LEAD_UPDATED",
  "LEAD_DOCUMENT_REJECTED",
  "DEAL_SUBMITTED_TO_FUNDER",
  "DEAL_APPROVED",
  "DEAL_DECLINED",
  "DEAL_FUNDED",
  "FUNDER_RESPONSE_RECEIVED",
  "COMMISSION_PAID",
  "BONUS_PAID",
  "FOLLOW_UP_DUE",
  "BADGE_EARNED",
  "MONTHLY_TARGET_MILESTONE",
  "TIER_REVIEW_UPCOMING",
  "WEEKLY_SUMMARY",
  "SYSTEM_MAINTENANCE",
];

const CONTRACTOR_EVENTS: readonly string[] = [
  "LEAD_SUBMITTED_BY_CONTRACTOR",
  "LEAD_STARTED_QUALIFICATION",
  "LEAD_QUALIFIED",
  "LEAD_NOT_QUALIFIED",
  "LEAD_UPDATED",
  "LEAD_DOCUMENT_REJECTED",
  "DEAL_SUBMITTED_TO_FUNDER",
  "DEAL_APPROVED",
  "DEAL_DECLINED",
  "DEAL_FUNDED",
  "FUNDER_RESPONSE_RECEIVED",
  "COMMISSION_PAID",
  "BONUS_PAID",
  "FOLLOW_UP_DUE",
  "BADGE_EARNED",
  "MONTHLY_TARGET_MILESTONE",
  "TIER_REVIEW_UPCOMING",
  "WEEKLY_SUMMARY",
  "SYSTEM_MAINTENANCE",
];

export type NotificationEventType = (typeof NOTIFICATION_EVENT_TYPES)[number];

// Events applicable to a role, preserving NOTIFICATION_EVENT_TYPES (enum) order.
// Owner => all; partner/contractor => their curated set. Unknown role => [].
export function applicableEventTypesForRole(
  role: PortalRole | null | undefined,
): readonly NotificationEventType[] {
  if (role === "owner") return NOTIFICATION_EVENT_TYPES;
  const allow =
    role === "partner" ? PARTNER_EVENTS : role === "contractor" ? CONTRACTOR_EVENTS : [];
  const allowSet = new Set(allow);
  return NOTIFICATION_EVENT_TYPES.filter((e) => allowSet.has(e.value));
}
