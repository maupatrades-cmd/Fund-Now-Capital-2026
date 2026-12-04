import { MeetCallButton } from "@/components/meet/MeetCallButton";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useSearchParams } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  Loader2,
  UserPlus,
  MoreVertical,
  Pencil,
  Send,
  Ban,
  Copy,
  Check,
  ShieldAlert,
  Eye,
  EyeOff,
  X,
  AlertTriangle,
  TrendingUp,
} from "lucide-react";
import { useAgentClearances, useIssueAgentCode } from "@/hooks/useQualifiedRewardPayroll";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import {
  useTeamMembers,
  useReferralPartnerOptions,
  useInviteUser,
  useUpdateUserRole,
  useDeactivateUser,
  type InviteResult,
} from "@/hooks/useTeam";
import {
  ASSIGNABLE_ROLES,
  INVITE_ROLE_OPTIONS,
  roleLabel,
  roleBadgeClass,
  statusBadgeClass,
  formatJoined,
  type TeamFilter,
  type TeamMember,
  type TeamInviteRole,
  type UserRole,
} from "@/lib/team";
import ApplicationsPanel from "@/components/team/ApplicationsPanel";
import ContractorProgressionDialog from "@/components/team/ContractorProgressionDialog";
import { useApplications } from "@/hooks/useApplications";
import { useSetStaffAccess, useStaffAccessList } from "@/hooks/useStaffAccessAdmin";

const fieldCls =
  "w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-brand-navy outline-none focus:border-brand-teal focus:ring-2 focus:ring-brand-teal/20";
const labelCls = "block text-xs font-medium text-muted-foreground mb-1";
const errCls = "mt-1 text-xs text-red-600";
const btnPrimary =
  "inline-flex items-center gap-1.5 rounded-lg bg-brand-teal px-4 py-2 text-sm font-semibold text-white hover:bg-brand-teal/90 disabled:opacity-60";
const btnNeutral =
  "inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-sm font-medium text-brand-navy hover:bg-slate-50";

type AuditWarning = { msg: string; severe: boolean };

// Copy for the POPIA audit-fallback banner. `recorded` distinguishes "queued
// for backfill" (amber, informational) from the double-failure case where the
// fallback row ALSO failed and nothing is queued (red, escalate).
function auditWarn(what: string, recorded: boolean): AuditWarning {
  if (recorded) {
    return {
      msg: `${what} succeeded, but the audit-log entry could not be written. It has been flagged for backfill (audit_log_failures) — no action needed now, but let the admin know.`,
      severe: false,
    };
  }
  return {
    msg: `${what} succeeded, but the audit-log entry could not be written AND the backfill record also failed — nothing is queued. Please escalate to the admin now so the POPIA record can be recovered.`,
    severe: true,
  };
}

// "applications" is a sibling tab that swaps the whole body to the owner's
// contractor-application review view (Lane 2a) — it is not a filter over the
// people (profiles) list, so it lives alongside the role filters here.
type TeamTab = TeamFilter | "applications";

const FILTER_TABS: { value: TeamTab; label: string }[] = [
  { value: "all", label: "All" },
  { value: "owner", label: "Owners" },
  { value: "partner", label: "Partners" },
  { value: "contractor", label: "Contractors" },
  { value: "lead_referrer", label: "Lead Referrers" },
  { value: "deactivated", label: "Deactivated" },
  { value: "applications", label: "Applications" },
];

export default function TeamPage() {
  const { data: members, isLoading, isError, refetch } = useTeamMembers();
  // Applications share the same cached query the panel uses (owner-only) — this
  // only powers the tab's count badge.
  const { data: applications } = useApplications();
  const [searchParams] = useSearchParams();
  // Deep-link support: the "New contractor application" notification links to
  // /team?tab=applications and should land on that tab.
  const [filter, setFilter] = useState<TeamTab>(
    searchParams.get("tab") === "applications" ? "applications" : "all",
  );
  const [inviteOpen, setInviteOpen] = useState(false);
  // Keep the deep-link honest even if the user is already on /team when the
  // "New contractor application" notification is clicked (fresh mount is handled
  // by the state initializer above; this fires only when the URL param changes).
  const tabParam = searchParams.get("tab");
  useEffect(() => {
    if (tabParam === "applications") setFilter("applications");
  }, [tabParam]);
  const [editing, setEditing] = useState<TeamMember | null>(null);
  const [deactivating, setDeactivating] = useState<TeamMember | null>(null);
  const [tempPassword, setTempPassword] = useState<{ name: string; password: string } | null>(null);
  // Shown when an action returned audit_logged:false (the POPIA row went to the
  // audit_log_failures fallback — or, when severe, couldn't be queued at all).
  const [auditWarning, setAuditWarning] = useState<AuditWarning | null>(null);

  const counts = useMemo(() => {
    const list = members ?? [];
    return {
      all: list.length,
      owner: list.filter((m) => m.is_active && m.role === "owner").length,
      partner: list.filter((m) => m.is_active && m.role === "partner").length,
      contractor: list.filter((m) => m.is_active && m.role === "contractor").length,
      lead_referrer: list.filter((m) => m.is_active && m.role === "lead_referrer").length,
      deactivated: list.filter((m) => !m.is_active).length,
      applications: applications?.length ?? 0,
    };
  }, [members, applications]);

  const filtered = useMemo(() => {
    const list = members ?? [];
    if (filter === "all") return list;
    if (filter === "deactivated") return list.filter((m) => !m.is_active);
    return list.filter((m) => m.is_active && m.role === (filter as UserRole));
  }, [members, filter]);

  // The Applications tab is an independent data source (contractors, not
  // profiles), so a team-members load/error must not block reaching it —
  // ApplicationsPanel handles its own loading/error state.
  const onApplications = filter === "applications";

  if (isLoading && !onApplications) {
    return (
      <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading team…
      </div>
    );
  }

  // A load failure must not masquerade as an empty team ("No people yet").
  if (isError && !onApplications) {
    return (
      <div className="max-w-5xl">
        <div className="flex flex-col items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-6 py-14 text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-red-100 text-red-600">
            <AlertTriangle className="h-7 w-7" strokeWidth={1.75} />
          </span>
          <div className="space-y-1">
            <p className="text-base font-semibold text-brand-navy">Couldn't load the team</p>
            <p className="mx-auto max-w-sm text-sm text-muted-foreground">
              Something went wrong fetching the list. Check your connection and try again.
            </p>
          </div>
          <button type="button" onClick={() => void refetch()} className={btnNeutral + " mt-1"}>
            <Loader2 className="h-4 w-4" /> Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-5xl space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-brand-navy">Team Management</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Invite and manage partners, contractors, lead referrers and partner sub-agents. Owner accounts are
            created outside the app and can't be changed here.
          </p>
        </div>
        <button type="button" onClick={() => setInviteOpen(true)} className={btnPrimary}>
          <UserPlus className="h-4 w-4" /> Invite New Person
        </button>
      </div>

      {auditWarning && (
        <div
          className={
            "flex items-start gap-2 rounded-lg border p-3 text-sm " +
            (auditWarning.severe
              ? "border-red-300 bg-red-50 text-red-800"
              : "border-amber-300 bg-amber-50 text-amber-800")
          }
        >
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="flex-1">{auditWarning.msg}</span>
          <button
            type="button"
            onClick={() => setAuditWarning(null)}
            className={
              "shrink-0 rounded p-0.5 " +
              (auditWarning.severe ? "text-red-700 hover:bg-red-100" : "text-amber-700 hover:bg-amber-100")
            }
            aria-label="Dismiss"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Filter tabs */}
      <div className="flex flex-wrap gap-1 border-b border-border">
        {FILTER_TABS.map((t) => {
          const active = filter === t.value;
          return (
            <button
              key={t.value}
              type="button"
              onClick={() => setFilter(t.value)}
              className={
                "relative -mb-px px-3 py-2 text-sm font-medium transition-colors " +
                (active
                  ? "border-b-2 border-brand-teal text-brand-navy"
                  : "border-b-2 border-transparent text-muted-foreground hover:text-brand-navy")
              }
            >
              {t.label}
              <span className="ml-1.5 text-xs text-muted-foreground">{counts[t.value]}</span>
            </button>
          );
        })}
      </div>

      {filter === "applications" ? (
        <ApplicationsPanel />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={UserPlus}
          title="No people yet"
          description="Invite your first team member to get started."
        />
      ) : (
        <TeamTable
          members={filtered}
          onEdit={(m) => setEditing(m)}
          onDeactivate={(m) => setDeactivating(m)}
          onAuditWarning={setAuditWarning}
        />
      )}

      {inviteOpen && (
        <InviteDialog
          onClose={() => setInviteOpen(false)}
          onTempPassword={(name, password) => setTempPassword({ name, password })}
          onAuditWarning={setAuditWarning}
        />
      )}
      {editing && <EditRoleDialog member={editing} onClose={() => setEditing(null)} />}
      {deactivating && (
        <DeactivateDialog
          member={deactivating}
          onClose={() => setDeactivating(null)}
          onAuditWarning={setAuditWarning}
        />
      )}
      {tempPassword && (
        <TempPasswordModal
          name={tempPassword.name}
          password={tempPassword.password}
          onClose={() => setTempPassword(null)}
        />
      )}
    </div>
  );
}

// ---- table ------------------------------------------------------------------

function TeamTable({
  members,
  onEdit,
  onDeactivate,
  onAuditWarning,
}: {
  members: TeamMember[];
  onEdit: (m: TeamMember) => void;
  onDeactivate: (m: TeamMember) => void;
  onAuditWarning: (w: AuditWarning) => void;
}) {
  return (
    <div className="overflow-x-auto rounded-xl border border-border bg-white shadow-sm">
      <table className="w-full min-w-[720px] text-sm">
        <thead>
          <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
            <th className="px-4 py-3 font-medium">Name</th>
            <th className="px-4 py-3 font-medium">Email</th>
            <th className="px-4 py-3 font-medium">Phone</th>
            <th className="px-4 py-3 font-medium">Role</th>
            <th className="px-4 py-3 font-medium">Status</th>
            <th className="px-4 py-3 font-medium">Joined</th>
            <th className="px-4 py-3 font-medium text-right">Actions</th>
          </tr>
        </thead>
        <tbody>
          {members.map((m) => (
            <tr key={m.id} className="border-b border-border/60 last:border-0">
              <td className="px-4 py-3">
                <div className="flex items-center gap-2 font-medium text-brand-navy">{m.full_name || "—"}
                  {m.is_active !== false ? <MeetCallButton profileId={m.id} name={m.full_name || m.email || "this person"} compact /> : null}</div>
                {m.role !== "owner" && m.role !== "client" ? (
                  <Link to={`/staff-activity?person=${m.id}`} className="text-xs font-semibold text-brand-teal underline-offset-2 hover:underline">
                    View activity
                  </Link>
                ) : null}
                {m.referral_partner_name && (
                  <div className="text-xs text-muted-foreground">
                    {m.is_sub_agent ? `Sub-agent under ${m.referral_partner_name}` : m.referral_partner_name}
                  </div>
                )}
              </td>
              <td className="px-4 py-3 text-brand-navy">{m.email || "—"}</td>
              <td className="px-4 py-3 text-muted-foreground">{m.phone_number || "—"}</td>
              <td className="px-4 py-3">
                <Badge className={roleBadgeClass(m.is_sub_agent ? "sub_agent" : m.role)}>
                  {m.is_sub_agent ? "Sub-agent" : roleLabel(m.role)}
                </Badge>
              </td>
              <td className="px-4 py-3">
                <Badge className={statusBadgeClass(m.is_active)}>{m.is_active ? "Active" : "Deactivated"}</Badge>
                {(m.role === "switchboard" || m.role === "coordinator" || m.role === "administrator" || m.role === "hr" || m.role === "field_supervisor" || m.role === "field_consultant") && <StaffAccessToggle member={m} />}
                {(m.role === "partner" || m.role === "contractor" || m.role === "lead_referrer") && <AgentCodeControl member={m} />}
                {m.role !== "client" ? (
                  <Link to={`/staff/forms?person=${m.id}`} className="mt-1 block text-xs font-semibold text-brand-teal hover:underline">Scanned forms</Link>
                ) : null}
              </td>
              <td className="px-4 py-3 text-muted-foreground">{formatJoined(m.created_at)}</td>
              <td className="px-4 py-3 text-right">
                <RowActions
                  member={m}
                  onEdit={() => onEdit(m)}
                  onDeactivate={() => onDeactivate(m)}
                  onAuditWarning={onAuditWarning}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Owner switches a staff member's workspace on or off. Off by default: the role
// alone grants nothing until the Owner has checked the signed contract.
// Agent Code (launch plan §3/§4): HR's checklist then the Sales Coordinator, on the Agent onboarding page. From here the
// Director issues it directly (an override, logged). No R100 or commission is paid before it.
function AgentCodeControl({ member }: { member: TeamMember }) {
  const { data: codes } = useAgentClearances(true);
  const issue = useIssueAgentCode();
  const code = codes?.find((c) => c.profile_id === member.id);
  if (code) return <span className="mt-1 block text-xs text-muted-foreground">Agent Code {code.agent_code} · iFacts cleared {code.ifacts_cleared_on}</span>;
  const run = () => {
    if (!window.confirm("Normally HR ticks the onboarding documents and the Sales Coordinator issues the code on the Agent onboarding page. Issue it yourself now as a Director override?")) return;
    const agentCode = window.prompt("Agent Code to issue (letters, numbers or dashes):");
    if (!agentCode || !agentCode.trim()) return;
    const clearedOn = window.prompt("Date iFacts cleared (YYYY-MM-DD):", new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Johannesburg" }));
    if (!clearedOn || !/^\d{4}-\d{2}-\d{2}$/.test(clearedOn.trim())) return;
    issue.mutate({ profileId: member.id, agentCode: agentCode.trim(), clearedOn: clearedOn.trim() }, {
      onSuccess: (c) => toast.success(`Agent Code ${c} issued`), onError: (e) => toast.error(e instanceof Error ? e.message : "Could not issue the Agent Code"),
    });
  };
  return (
    <span className="mt-1 block text-xs">
      <Link to="/staff/onboarding" className="font-semibold text-brand-teal underline">No Agent Code yet · onboarding checklist</Link>
      {" · "}
      <button type="button" onClick={run} disabled={issue.isPending} className="text-muted-foreground underline disabled:opacity-50">issue now (override)</button>
    </span>
  );
}

function StaffAccessToggle({ member }: { member: TeamMember }) {
  const { data: access } = useStaffAccessList();
  const setAccess = useSetStaffAccess();
  const enabled = access?.[member.id] === true;

  const toggle = () => {
    let contractReference: string | null = null;
    if (!enabled) {
      const ref = window.prompt("Contract reference code (a document code only, never salary, ID or signature details):");
      if (!ref || !ref.trim()) return;
      contractReference = ref.trim();
    }
    setAccess.mutate(
      { profileId: member.id, enabled: !enabled, contractReference },
      { onSuccess: () => toast.success(enabled ? "Staff access switched off" : "Staff access switched on"), onError: (e) => toast.error(e instanceof Error ? e.message : "Could not change staff access") },
    );
  };

  return (
    <button
      type="button"
      onClick={toggle}
      disabled={setAccess.isPending}
      className="mt-1 block text-xs font-semibold text-brand-teal underline disabled:opacity-50"
    >
      {enabled ? "Staff access ON · switch off" : "Staff access OFF · switch on"}
    </button>
  );
}

// ---- per-row actions menu ---------------------------------------------------

function RowActions({
  member,
  onEdit,
  onDeactivate,
  onAuditWarning,
}: {
  member: TeamMember;
  onEdit: () => void;
  onDeactivate: () => void;
  onAuditWarning: (w: AuditWarning) => void;
}) {
  const [open, setOpen] = useState(false);
  // Owner-side progression dialog for this contractor (PROGRESSION lane).
  const [progressionOpen, setProgressionOpen] = useState(false);
  // Fixed-position anchor so the menu renders through a portal (document.body)
  // and is never clipped by the table's overflow-x-auto container, even on the
  // last rows.
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const invite = useInviteUser();

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    // Any scroll/resize would drift the fixed menu off the button — just close.
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);

  // The owner account and deactivated users have no actions.
  if (member.role === "owner" || member.role === "client" || !member.is_active) {
    return <span className="text-xs text-muted-foreground">—</span>;
  }

  const toggle = () => {
    if (open) {
      setOpen(false);
      return;
    }
    const r = btnRef.current?.getBoundingClientRect();
    if (r) setPos({ top: r.bottom + 4, right: Math.max(8, window.innerWidth - r.right) });
    setOpen(true);
  };

  const onResend = async () => {
    setOpen(false);
    try {
      const res = (await invite.mutateAsync({
        email: member.email ?? "",
        full_name: member.full_name ?? "",
        phone: member.phone_number ?? "",
        role: member.role as TeamInviteRole,
        invite_method: "magic_link",
      })) as InviteResult;
      if (res.email_sent === false) {
        toast.error(`Could not send the login email to ${member.email}. Please try again shortly.`);
      } else {
        toast.success(`Welcome email with a new password link sent to ${member.email}`);
      }
      if (res.audit_logged === false) onAuditWarning(auditWarn("Resending the invite", res.audit_failure_recorded === true));
    } catch (e) {
      toast.error((e as Error).message || "Could not resend the invite.");
    }
  };

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={toggle}
        className="rounded-lg p-1.5 text-muted-foreground hover:bg-slate-100 hover:text-brand-navy"
        aria-label="Row actions"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <MoreVertical className="h-4 w-4" />
      </button>
      {open &&
        pos &&
        createPortal(
          <>
            {/* click-outside catcher */}
            <button
              type="button"
              className="fixed inset-0 z-40 cursor-default"
              aria-hidden="true"
              tabIndex={-1}
              onClick={() => setOpen(false)}
            />
            <div
              role="menu"
              style={{ position: "fixed", top: pos.top, right: pos.right }}
              className="z-50 w-44 overflow-hidden rounded-lg border border-border bg-white py-1 text-left shadow-lg"
            >
              <MenuItem
                icon={Pencil}
                label="Edit role"
                onClick={() => {
                  setOpen(false);
                  onEdit();
                }}
              />
              {member.role === "contractor" && (
                <MenuItem
                  icon={TrendingUp}
                  label="Progression & level"
                  onClick={() => {
                    setOpen(false);
                    setProgressionOpen(true);
                  }}
                />
              )}
              <MenuItem icon={Send} label="Resend invite" disabled={invite.isPending} onClick={onResend} />
              <MenuItem
                icon={Ban}
                label="Deactivate"
                danger
                onClick={() => {
                  setOpen(false);
                  onDeactivate();
                }}
              />
            </div>
          </>,
          document.body,
        )}
      {progressionOpen && (
        <ContractorProgressionDialog
          contractorId={member.id}
          contractorName={member.full_name || member.email || "this contractor"}
          onClose={() => setProgressionOpen(false)}
        />
      )}
    </>
  );
}

function MenuItem({
  icon: Icon,
  label,
  onClick,
  danger,
  disabled,
}: {
  icon: typeof Pencil;
  label: string;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onClick}
      className={
        "flex w-full items-center gap-2 px-3 py-2 text-sm disabled:opacity-50 " +
        (danger ? "text-red-700 hover:bg-red-50" : "text-brand-navy hover:bg-slate-50")
      }
    >
      <Icon className="h-4 w-4" /> {label}
    </button>
  );
}

// ---- invite dialog ----------------------------------------------------------

const inviteSchema = z
  .object({
    // At least 2 characters: a sub-agent's name becomes their network display name, which the database requires to be 2+.
    full_name: z.string().trim().min(2, "Enter the full name (at least 2 characters)."),
    email: z.string().trim().email("Enter a valid email address."),
    phone: z.string().trim().min(1, "Phone is required."),
    role: z.enum(["partner", "contractor", "lead_referrer", "sub_agent", "switchboard", "coordinator", "administrator", "hr", "field_supervisor", "field_consultant"]),
    parent_partner_id: z.string(),
    invite_method: z.enum(["magic_link", "temp_password"]),
    temp_password: z.string(),
  })
  .superRefine((v, ctx) => {
    if (v.invite_method === "temp_password") {
      const password = v.temp_password.trim();
      if (password.length < 12 || !/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password) || !/[^A-Za-z0-9]/.test(password)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["temp_password"],
          message: "Use at least 12 characters with uppercase, lowercase, a number and a symbol.",
        });
      }
    }
    if (v.role === "sub_agent" && !v.parent_partner_id) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["parent_partner_id"],
        message: "Choose the partner this sub-agent belongs to.",
      });
    }
  });

type InviteFormValues = z.infer<typeof inviteSchema>;

function InviteDialog({
  onClose,
  onTempPassword,
  onAuditWarning,
}: {
  onClose: () => void;
  onTempPassword: (name: string, password: string) => void;
  onAuditWarning: (w: AuditWarning) => void;
}) {
  const invite = useInviteUser();
  const { data: partners, isLoading: partnersLoading } = useReferralPartnerOptions();
  const [serverErr, setServerErr] = useState<string | null>(null);
  const [showTemp, setShowTemp] = useState(false);
  const {
    register,
    handleSubmit,
    watch,
    formState: { errors },
  } = useForm<InviteFormValues>({
    resolver: zodResolver(inviteSchema),
    defaultValues: {
      full_name: "",
      email: "",
      phone: "",
      role: "partner",
      parent_partner_id: "",
      invite_method: "temp_password",
      temp_password: "",
    },
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const method = watch("invite_method");
  const role = watch("role");

  const onSubmit = async (v: InviteFormValues) => {
    setServerErr(null);
    try {
      const res = await invite.mutateAsync({
        email: v.email.trim(),
        full_name: v.full_name.trim(),
        phone: v.phone.trim(),
        role: v.role,
        parent_partner_id: v.role === "sub_agent" ? v.parent_partner_id : null,
        invite_method: v.invite_method,
        temp_password: v.invite_method === "temp_password" ? v.temp_password.trim() : undefined,
      });

      if (res.status === "existing") {
        // magic_link existing = a resend fired, so honor delivery + audit
        // outcomes exactly like the created path (this is the retry-after-
        // failure landing spot). temp_password existing sends/writes nothing.
        if (res.invite_method === "magic_link") {
          if (res.email_sent === false) {
            const msg =
              `${v.email.trim()} is already a member, but the login email could not be sent. ` +
              `Click "Send Invite" again to retry, or use "Resend invite" from the table.`;
            setServerErr(msg);
            toast.warning(msg);
            if (res.audit_logged === false)
              onAuditWarning(auditWarn("Resending the invite", res.audit_failure_recorded === true));
            return; // keep the dialog open for a retry
          }
          toast.success(`Login link sent to ${v.email.trim()} (already a member)`);
          if (res.audit_logged === false)
            onAuditWarning(auditWarn("Resending the invite", res.audit_failure_recorded === true));
          onClose();
          return;
        }
        toast.info(res.message || `${v.email.trim()} is already a member.`);
        onClose();
        return;
      }

      // Account created but the magic-link email failed to send — keep the
      // dialog open so the owner can retry (a re-submit hits the idempotent
      // existing path and resends) instead of a false success.
      if (v.invite_method === "magic_link" && res.email_sent === false) {
        const msg =
          `${v.full_name.trim()}'s account was created, but the login email to ${v.email.trim()} could not be sent. ` +
          `Click "Send Invite" again to retry, or use "Resend invite" from the table.`;
        setServerErr(msg);
        toast.warning(msg);
        if (res.audit_logged === false) onAuditWarning(auditWarn("Creating the account", res.audit_failure_recorded === true));
        return;
      }

      toast.success(`${v.full_name.trim()} invited as ${roleLabel(v.role)}`);
      if (res.phone_saved === false) {
        toast.warning(
          `${v.full_name.trim()}'s account was created, but the phone number couldn't be saved. Edit the person to add it.`,
        );
      }
      if (res.audit_logged === false) onAuditWarning(auditWarn("Inviting the person", res.audit_failure_recorded === true));
      // The welcome email never carries the temporary password, so a failed send is only a warning here.
      if (v.invite_method === "temp_password" && res.email_sent === false) {
        toast.warning(`The welcome email to ${v.email.trim()} could not be sent. Give them the sign-in address with the password.`);
      }
      if (v.invite_method === "temp_password" && res.temp_password) {
        onClose();
        onTempPassword(v.full_name.trim(), res.temp_password);
      } else {
        onClose();
      }
    } catch (e) {
      const msg = (e as Error).message || "Could not send the invite.";
      setServerErr(msg);
      toast.error(msg);
    }
  };

  return (
    <DialogShell title="Invite New Person" onClose={onClose}>
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div>
          <label className={labelCls} htmlFor="inv-name">Full name</label>
          <input id="inv-name" className={fieldCls} placeholder="e.g. Doctor Bright" {...register("full_name")} />
          {errors.full_name && <p className={errCls}>{errors.full_name.message}</p>}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className={labelCls} htmlFor="inv-email">Email</label>
            <input id="inv-email" type="email" className={fieldCls} placeholder="name@example.com" {...register("email")} />
            {errors.email && <p className={errCls}>{errors.email.message}</p>}
          </div>
          <div>
            <label className={labelCls} htmlFor="inv-phone">Phone</label>
            <input id="inv-phone" className={fieldCls} placeholder="e.g. 082 123 4567" {...register("phone")} />
            {errors.phone && <p className={errCls}>{errors.phone.message}</p>}
          </div>
        </div>

        <div>
          <label className={labelCls} htmlFor="inv-role">Role</label>
          <select id="inv-role" className={fieldCls} {...register("role")}>
            {INVITE_ROLE_OPTIONS.map((r) => (
              <option key={r.value} value={r.value}>{r.label}</option>
            ))}
          </select>
          <p className="mt-1 text-xs text-muted-foreground">
            {role === "partner"
              ? "Referral partners refer leads and see only their own, with fictional funder names."
              : role === "contractor"
                ? "Contractors are FNC's direct team, with their own portal."
                : role === "sub_agent"
                  ? "A sub-agent is a lead referrer connected to one selected partner."
                  : role === "switchboard" || role === "coordinator" || role === "administrator" || role === "hr" || role === "field_supervisor" || role === "field_consultant"
                    ? "Staff accounts have no access until you switch them on after checking their signed contract."
                    : "A direct lead referrer is connected to Fund Now Capital, not to a partner."}
          </p>
        </div>

        {role === "sub_agent" && (
          <div>
            <label className={labelCls} htmlFor="inv-parent-partner">Which partner does this sub-agent belong to?</label>
            <select
              id="inv-parent-partner"
              className={fieldCls}
              disabled={partnersLoading}
              {...register("parent_partner_id")}
            >
              <option value="">{partnersLoading ? "Loading partners…" : "Select a partner"}</option>
              {(partners ?? []).map((partner) => (
                <option key={partner.id} value={partner.id}>{partner.name}</option>
              ))}
            </select>
            {errors.parent_partner_id && <p className={errCls}>{errors.parent_partner_id.message}</p>}
          </div>
        )}

        <fieldset className="space-y-2">
          <legend className={labelCls}>How to send login access?</legend>
          <label className="flex items-start gap-2 rounded-lg border border-border p-2.5 text-sm cursor-pointer">
            <input type="radio" value="magic_link" className="mt-0.5 accent-brand-teal" {...register("invite_method")} />
            <span>
              <span className="font-medium text-brand-navy">Magic link</span>
              <span className="block text-xs text-muted-foreground">Emails a one-click, single-use login link.</span>
            </span>
          </label>
          <label className="flex items-start gap-2 rounded-lg border border-border p-2.5 text-sm cursor-pointer">
            <input type="radio" value="temp_password" className="mt-0.5 accent-brand-teal" {...register("invite_method")} />
            <span>
              <span className="font-medium text-brand-navy">Temporary password</span>
              <span className="block text-xs text-muted-foreground">
                You set a temporary password. The person must replace it after their first login.
              </span>
            </span>
          </label>
        </fieldset>

        {method === "temp_password" && (
          <div>
            <label className={labelCls} htmlFor="inv-temp">Temporary password</label>
            <div className="relative">
              <input
                id="inv-temp"
                type={showTemp ? "text" : "password"}
                className={fieldCls + " pr-10"}
                placeholder="At least 12 characters"
                autoComplete="new-password"
                {...register("temp_password")}
              />
              <button
                type="button"
                onClick={() => setShowTemp((s) => !s)}
                className="absolute inset-y-0 right-0 flex items-center px-3 text-muted-foreground hover:text-brand-navy"
                aria-label={showTemp ? "Hide password" : "Show password"}
              >
                {showTemp ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {errors.temp_password && <p className={errCls}>{errors.temp_password.message}</p>}
            <p className="mt-1 text-xs text-muted-foreground">
              Hidden by default. Share it securely; the invitee will be forced to choose a new password.
            </p>
          </div>
        )}

        {serverErr && <p className={errCls}>{serverErr}</p>}

        <div className="flex items-center justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className={btnNeutral}>Cancel</button>
          <button type="submit" disabled={invite.isPending} className={btnPrimary}>
            {invite.isPending
              ? "Working…"
              : method === "temp_password"
                ? "Create with Password"
                : "Send Invite"}
          </button>
        </div>
      </form>
    </DialogShell>
  );
}

// ---- edit role dialog -------------------------------------------------------

function EditRoleDialog({ member, onClose }: { member: TeamMember; onClose: () => void }) {
  const update = useUpdateUserRole();
  const { data: partners } = useReferralPartnerOptions();
  const [newRole, setNewRole] = useState<Exclude<UserRole, "owner">>(
    member.role === "partner" || member.role === "contractor" || member.role === "lead_referrer"
      ? member.role
      : "partner",
  );
  const [partnerId, setPartnerId] = useState<string>(
    member.sourced_via_partner_id ?? member.referral_partner_id ?? "",
  );
  const [serverErr, setServerErr] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const unchanged =
    newRole === member.role &&
    ((newRole !== "partner" && newRole !== "lead_referrer") ||
      (partnerId || null) ===
        (newRole === "lead_referrer"
          ? member.sourced_via_partner_id ?? null
          : member.referral_partner_id ?? null));

  const onConfirm = async () => {
    setServerErr(null);
    try {
      await update.mutateAsync({
        user_id: member.id,
        new_role: newRole,
        new_referral_partner_id:
          newRole === "partner" || newRole === "lead_referrer" ? partnerId || null : null,
      });
      toast.success(`${member.full_name || member.email} is now a ${roleLabel(newRole)}`);
      onClose();
    } catch (e) {
      const msg = (e as Error).message || "Could not update the role.";
      setServerErr(msg);
      toast.error(msg);
    }
  };

  return (
    <DialogShell title="Edit role" onClose={onClose}>
      <div className="space-y-4">
        <div className="text-sm">
          <span className="text-muted-foreground">Current role: </span>
          <Badge className={roleBadgeClass(member.role)}>{roleLabel(member.role)}</Badge>
        </div>

        <div>
          <label className={labelCls} htmlFor="edit-role">New role</label>
          <select
            id="edit-role"
            className={fieldCls}
            value={newRole}
            onChange={(e) => setNewRole(e.target.value as Exclude<UserRole, "owner">)}
          >
            {ASSIGNABLE_ROLES.map((r) => (
              <option key={r.value} value={r.value}>{r.label}</option>
            ))}
          </select>
        </div>

        {(newRole === "partner" || newRole === "lead_referrer") && (
          <div>
            <label className={labelCls} htmlFor="edit-partner">
              {newRole === "lead_referrer" ? "Parent partner (optional — leave empty for FNC-direct)" : "Referral partner (optional)"}
            </label>
            <select id="edit-partner" className={fieldCls} value={partnerId} onChange={(e) => setPartnerId(e.target.value)}>
              <option value="">— None —</option>
              {(partners ?? []).map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </div>
        )}

        <p className="flex items-start gap-2 rounded-lg bg-amber-50 p-2.5 text-xs text-amber-800">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          Changing role updates the person's access. A lead referrer with a parent partner is shown as that partner's
          sub-agent; without one they remain FNC-direct. The user must sign in again for access changes to take effect.
        </p>

        {serverErr && <p className={errCls}>{serverErr}</p>}

        <div className="flex items-center justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className={btnNeutral}>Cancel</button>
          <button type="button" onClick={onConfirm} disabled={update.isPending || unchanged} className={btnPrimary}>
            {update.isPending ? "Saving…" : "Save changes"}
          </button>
        </div>
      </div>
    </DialogShell>
  );
}

// ---- deactivate dialog ------------------------------------------------------

function DeactivateDialog({
  member,
  onClose,
  onAuditWarning,
}: {
  member: TeamMember;
  onClose: () => void;
  onAuditWarning: (w: AuditWarning) => void;
}) {
  const deactivate = useDeactivateUser();
  const [confirmText, setConfirmText] = useState("");
  const [serverErr, setServerErr] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const onConfirm = async () => {
    setServerErr(null);
    try {
      const res = await deactivate.mutateAsync(member.id);
      toast.success(`${member.full_name || member.email} deactivated`);
      if (res.audit_logged === false) onAuditWarning(auditWarn("Deactivating the person", res.audit_failure_recorded === true));
      onClose();
    } catch (e) {
      const msg = (e as Error).message || "Could not deactivate the user.";
      setServerErr(msg);
      toast.error(msg);
    }
  };

  return (
    <DialogShell title="Deactivate person" onClose={onClose}>
      <div className="space-y-4">
        <p className="flex items-start gap-2 rounded-lg bg-red-50 p-2.5 text-sm text-red-800">
          <Ban className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            <strong>{member.full_name || member.email}</strong> will no longer be able to log in, and any active session
            ends. Their history stays intact.
          </span>
        </p>
        <div>
          <label className={labelCls} htmlFor="deact-confirm">
            Type <span className="font-mono font-semibold text-brand-navy">DEACTIVATE</span> to confirm
          </label>
          <input
            id="deact-confirm"
            className={fieldCls}
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder="DEACTIVATE"
            autoComplete="off"
          />
        </div>

        {serverErr && <p className={errCls}>{serverErr}</p>}

        <div className="flex items-center justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className={btnNeutral}>Cancel</button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={deactivate.isPending || confirmText.trim() !== "DEACTIVATE"}
            className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
          >
            {deactivate.isPending ? "Deactivating…" : "Deactivate"}
          </button>
        </div>
      </div>
    </DialogShell>
  );
}

// ---- temp password reveal ---------------------------------------------------

function TempPasswordModal({
  name,
  password,
  onClose,
}: {
  name: string;
  password: string;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Could not copy — select and copy the password manually.");
    }
  };

  return (
    <DialogShell title="Temporary password" onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Share this password with <strong className="text-brand-navy">{name}</strong> verbally or through a secure
          channel — it is shown once and won't be retrievable later. Their first login will stop at the mandatory
          Change Password screen before any portal data is shown.
        </p>
        <div className="flex items-center gap-2">
          <code className="flex-1 select-all break-all rounded-lg border border-border bg-slate-50 px-3 py-2 font-mono text-sm text-brand-navy">
            {password}
          </code>
          <button type="button" onClick={copy} className={btnNeutral} aria-label="Copy password">
            {copied ? <Check className="h-4 w-4 text-brand-green" /> : <Copy className="h-4 w-4" />}
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
        <div className="flex justify-end">
          <button type="button" onClick={onClose} className={btnPrimary}>Done</button>
        </div>
      </div>
    </DialogShell>
  );
}

// ---- shared dialog shell ----------------------------------------------------

function DialogShell({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={onClose}
      role="presentation"
    >
      <div
        className="max-h-[90vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-xl border border-border bg-white p-6 shadow-lg"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <h3 className="text-base font-semibold text-brand-navy">{title}</h3>
        {children}
      </div>
    </div>
  );
}
