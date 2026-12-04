import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Field, card, errorText, primaryButton, selectClass, textareaClass } from "@/components/staff/StaffShell";
import {
  useIntakeLookups, useRegisterIntake, useSetLeadDetails, useStaffRole,
  type LeadDetailsInput, type RegisterIntakeResult,
} from "@/hooks/useStaffDesk";
import { useIndustries } from "@/hooks/useIndustries";
import { PrintLeadFormButton } from "@/components/staff/LeadPrintSheet";
import { CoordinatorDocumentsPanel } from "@/components/staff/CoordinatorDocumentsPanel";
import { LeadDetailSections, LeadField, LeadNotesSection } from "@/components/leads/LeadDetailFields";
import { blankLeadFormValues, leadFormSchema, leadInputCls, strOrNull, toNum, type LeadFormValues } from "@/lib/lead-form";
import { normaliseSaCell } from "@/lib/sa-validation";

type Channel = "direct_agent" | "team" | "referral_partner" | "field" | "inhouse";
type InhouseKind = "" | "employee" | "office" | "online";

// Readable labels for the Fund Now Capital people list (the Director and staff with enabled access).
const ROLE_LABEL: Record<string, string> = {
  owner: "Director", administrator: "Office Administrator", coordinator: "Sales Coordinator", switchboard: "Switchboard",
  hr: "HR", field_supervisor: "Field Supervisor", field_consultant: "Field consultant",
};

// Who introduced the lead (the staff attribution claim) and the funding type. The business, contact and funding details
// are the Director's own lead form fields (LeadDetailSections, owner 30 Nov 2026: "like the owner's form").
const blank = {
  fundingType: "",
  channel: "direct_agent" as Channel, organisationId: "", teamId: "", agentId: "", claimedAgent: "",
  // Fund Now Capital (in-house) source: exactly one of an employee, an office, or an online / direct referrer's name.
  inhouseKind: "" as InhouseKind, inhouseStaffId: "", inhouseOffice: "", inhouseName: "",
  // Fund Now Capital field team: the field consultant or Field Supervisor the sale is for.
  fieldAgentId: "",
};

// The owner-form fields staff_register_intake does not take, for staff_set_lead_details.
function leadDetails(v: LeadFormValues): LeadDetailsInput {
  return {
    entity_type: strOrNull(v.entity_type), industry_id: strOrNull(v.industry_id), sub_industry_id: strOrNull(v.sub_industry_id),
    sector_notes: strOrNull(v.sector_notes), website: strOrNull(v.website),
    trading_history_months: toNum(v.trading_history_months), employee_range: strOrNull(v.employee_range),
    monthly_turnover_range: strOrNull(v.monthly_turnover_range), annual_turnover: toNum(v.annual_turnover),
    contact_role: strOrNull(v.contact_role), contact_id_number: strOrNull(v.contact_id_number),
    physical_address: strOrNull(v.physical_address), registered_address: strOrNull(v.registered_address),
    region: strOrNull(v.region), funding_purpose: v.funding_purpose ?? [], funding_timeline: strOrNull(v.funding_timeline),
    has_existing_debt: !!v.has_existing_debt,
    existing_debt_details: v.has_existing_debt && v.existing_debt_details?.trim() ? { notes: v.existing_debt_details.trim() } : null,
    security_available: v.security_available ?? [], follow_up_date: strOrNull(v.follow_up_date),
    initial_notes: strOrNull(v.initial_notes),
  };
}

export default function StaffNewLeadPage() {
  const lookups = useIntakeLookups();
  const industries = useIndustries();
  const role = useStaffRole();
  const register = useRegisterIntake();
  const saveDetails = useSetLeadDetails();
  const [form, setForm] = useState(blank);
  // One key per form fill: a double-click or retry returns the same file instead of a duplicate.
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [result, setResult] = useState<RegisterIntakeResult | null>(null);
  // Registered, but the extra details failed to save: the form keeps its values and the button saves them again.
  const [detailsError, setDetailsError] = useState<string | null>(null);
  // The file just registered (and completed): its print button and the documents requested.
  const [done, setDone] = useState<{ leadId: string; possibleDuplicate: boolean } | null>(null);
  const set = <K extends keyof typeof blank>(k: K, v: (typeof blank)[K]) => setForm((f) => ({ ...f, [k]: v }));
  const L = lookups.data;
  const lead = useForm<LeadFormValues>({ resolver: zodResolver(leadFormSchema), defaultValues: blankLeadFormValues });
  const { formState: { errors } } = lead;

  const agentOptions = useMemo(() => {
    if (!L) return [];
    if (form.channel === "direct_agent") return L.direct_agents;
    if (form.channel === "team") return L.members.filter((m) => m.team_id === form.teamId);
    if (form.channel === "inhouse" || form.channel === "field") return [];
    return L.partner_agents.filter((a) => a.organisation_id === form.organisationId);
  }, [L, form.channel, form.teamId, form.organisationId]);

  const inhouse = form.channel === "inhouse";
  const field = form.channel === "field";
  // In-house and field-team leads credit no agent: the source is chosen below instead.
  const noAgent = inhouse || field;
  const busy = register.isPending || saveDetails.isPending;

  const submit = async (v: LeadFormValues) => {
    if (!form.fundingType) { toast.error("Choose the funding type"); return; }
    if (inhouse && !form.inhouseKind) { toast.error("Choose where the Fund Now Capital lead came from"); return; }
    if (inhouse && form.inhouseKind === "online" && form.inhouseName.trim().length < 2) { toast.error("Type who referred them"); return; }
    if (field && !form.fieldAgentId) { toast.error("Choose the field consultant the sale is for"); return; }
    let res: RegisterIntakeResult;
    try {
      res = await register.mutateAsync({
        businessName: v.business_name!.trim(), contactName: v.contact_name!.trim(),
        contactCell: v.contact_cell ? normaliseSaCell(v.contact_cell) : "",
        contactEmail: (v.contact_email ?? "").trim(), cipc: (v.cipc_number ?? "").trim(), fundingType: form.fundingType,
        amount: toNum(v.funding_amount), purpose: "", channel: form.channel,
        organisationId: form.channel === "referral_partner" ? form.organisationId || null : null,
        teamId: form.channel === "team" ? form.teamId || null : null,
        agentId: noAgent ? null : form.agentId || null, claimedAgent: form.claimedAgent.trim(), idempotencyKey: key,
        inhouseKind: inhouse ? form.inhouseKind || null : null,
        inhouseStaffId: inhouse && form.inhouseKind === "employee" ? form.inhouseStaffId || null : null,
        inhouseOfficeCode: inhouse && form.inhouseKind === "office" ? form.inhouseOffice || null : null,
        inhouseReferrerName: inhouse && form.inhouseKind === "online" ? form.inhouseName.trim() || null : null,
        fieldAgentId: field ? form.fieldAgentId || null : null,
      });
    } catch (err) {
      toast.error(errorText(err));
      return;
    }
    // "existing" with the same key is this form's own earlier registration (a retry after the details failed).
    const retry = res.status === "existing" && detailsError !== null;
    setResult(retry ? null : res);
    if ((res.status !== "created" && !retry) || !res.lead_id) return;
    try {
      await saveDetails.mutateAsync({ leadId: res.lead_id, details: leadDetails(v) });
    } catch (err) {
      setDetailsError(errorText(err));
      toast.error("The file was registered, but the rest of the details were NOT saved. Check the message and save again.");
      return;
    }
    toast.success("Submission registered with all its details");
    setDetailsError(null);
    setDone({ leadId: res.lead_id, possibleDuplicate: !!(res.flags?.recent_submission || res.flags?.duplicate_contact) });
    setForm(blank);
    lead.reset(blankLeadFormValues);
    setKey(crypto.randomUUID());
  };

  return (
    <>
      <div>
        <h1 className="text-2xl font-bold text-brand-navy">New lead</h1>
        <p className="text-sm text-muted-foreground">Register an enquiry with all its details, then upload the documents requested. The Owner confirms who introduced it; what you select here is recorded as a claim.</p>
      </div>

      {result && result.status === "registration_conflict_flagged" ? (
        <div role="status" className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          This registration number already exists in the system. No second file was created and the Owner has been flagged to review it. Please do not tell the caller the file is registered.
        </div>
      ) : null}
      {result && result.status === "existing" ? (
        <div role="status" className="rounded-xl border border-border bg-white p-4 text-sm">
          This submission was already registered. <Link className="font-semibold text-brand-teal underline" to="/staff/documents">Open the Document tracker</Link>.
        </div>
      ) : null}
      {detailsError ? (
        <div role="alert" className="rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-800">
          <p className="font-semibold">The file was registered, but the rest of the details were NOT saved.</p>
          <p className="mt-1">{detailsError}</p>
          <p className="mt-1">Correct it below and press <span className="font-semibold">Save the details again</span>. The business name, contact and CIPC number are already on the file; to change those, use Edit details on the file in the Submission queue.</p>
        </div>
      ) : null}
      {done ? (
        <div role="status" className="space-y-3 rounded-xl border border-green-300 bg-green-50 p-4 text-sm text-green-900">
          <p>
            Registered with all its details. {done.possibleDuplicate ? "A possible duplicate was found and the Owner will review it. " : ""}
            <Link className="font-semibold underline" to="/staff/documents">Go to the Document tracker</Link>.
          </p>
          <PrintLeadFormButton leadId={done.leadId} />
          {role.data === "coordinator" || role.data === "administrator" ? (
            <div className="text-brand-navy">
              <p className="mb-2 font-semibold">Now upload the documents requested. You can also do this later from the Submission queue.</p>
              <CoordinatorDocumentsPanel key={done.leadId} leadId={done.leadId} defaultOpen />
            </div>
          ) : (
            <p>The Sales Coordinator uploads the client's documents from the Submission queue.</p>
          )}
        </div>
      ) : null}

      <form onSubmit={lead.handleSubmit(submit)} className="space-y-6">
        <LeadDetailSections
          controls={{ register: lead.register, watch: lead.watch, setValue: lead.setValue, errors }}
          industries={industries.data ?? []}
          fundingExtra={
            <LeadField label="Funding type" full>
              <select required className={leadInputCls} value={form.fundingType} onChange={(e) => set("fundingType", e.target.value)}>
                <option value="">Choose...</option>
                {(L?.funding_types ?? []).map((f) => <option key={f.code} value={f.code}>{f.label}</option>)}
              </select>
            </LeadField>
          }
        />
        {industries.error ? <p role="alert" className="text-sm text-red-600">Could not load the industries: {errorText(industries.error)}</p> : null}

        <div className={`${card} grid gap-4 md:grid-cols-2`}>
        <div className="md:col-span-2"><h2 className="text-base font-bold text-brand-navy">Who introduced this?</h2></div>
        <Field label="Channel">
          <select className={selectClass} value={form.channel} onChange={(e) => setForm((f) => ({ ...f, channel: e.target.value as Channel, organisationId: "", teamId: "", agentId: "", inhouseKind: "", inhouseStaffId: "", inhouseOffice: "", inhouseName: "", fieldAgentId: "" }))}>
            <option value="direct_agent">Direct agent (independent)</option>
            <option value="team">Team (through a Team Leader)</option>
            <option value="referral_partner">Referral partner organisation</option>
            <option value="field">Fund Now Capital field team</option>
            <option value="inhouse">Fund Now Capital (in-house)</option>
          </select>
        </Field>
        {inhouse ? (
          <Field label="Where did it come from?" hint="No agent or partner is credited on an in-house lead.">
            <select required className={selectClass} value={form.inhouseKind} onChange={(e) => setForm((f) => ({ ...f, inhouseKind: e.target.value as InhouseKind, inhouseStaffId: "", inhouseOffice: "", inhouseName: "" }))}>
              <option value="">Choose...</option>
              <option value="employee">Fund Now Capital employee</option>
              <option value="office">Fund Now Capital office</option>
              <option value="online">Online / direct referral</option>
            </select>
          </Field>
        ) : null}
        {inhouse && form.inhouseKind === "employee" ? (
          <Field label="Employee">
            <select required className={selectClass} value={form.inhouseStaffId} onChange={(e) => set("inhouseStaffId", e.target.value)}>
              <option value="">Choose...</option>
              {(L?.fnc_people ?? []).map((p) => <option key={p.profile_id} value={p.profile_id}>{p.name} · {ROLE_LABEL[p.role] ?? p.role}</option>)}
            </select>
          </Field>
        ) : null}
        {inhouse && form.inhouseKind === "office" ? (
          <Field label="Office">
            <select required className={selectClass} value={form.inhouseOffice} onChange={(e) => set("inhouseOffice", e.target.value)}>
              <option value="">Choose...</option>
              {(L?.fnc_offices ?? []).map((o) => <option key={o.code} value={o.code}>{o.label}</option>)}
            </select>
          </Field>
        ) : null}
        {inhouse && form.inhouseKind === "online" ? (
          <Field label="Who referred them?" hint="The person's name, as the client gave it.">
            <Input required minLength={2} maxLength={120} value={form.inhouseName} onChange={(e) => set("inhouseName", e.target.value)} />
          </Field>
        ) : null}
        {field ? (
          <Field label="Field team member the sale is for" hint="A field consultant or the Field Supervisor. No agent or partner is credited.">
            <select required className={selectClass} value={form.fieldAgentId} onChange={(e) => set("fieldAgentId", e.target.value)}>
              <option value="">Choose...</option>
              {(L?.field_team ?? []).map((p) => <option key={p.profile_id} value={p.profile_id}>{p.name} · {ROLE_LABEL[p.role] ?? p.role}</option>)}
            </select>
          </Field>
        ) : null}
        {form.channel === "team" ? (
          <Field label="Team">
            <select required className={selectClass} value={form.teamId} onChange={(e) => setForm((f) => ({ ...f, teamId: e.target.value, agentId: "" }))}>
              <option value="">Choose...</option>
              {(L?.teams ?? []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </Field>
        ) : null}
        {form.channel === "referral_partner" ? (
          <Field label="Organisation">
            <select required className={selectClass} value={form.organisationId} onChange={(e) => setForm((f) => ({ ...f, organisationId: e.target.value, agentId: "" }))}>
              <option value="">Choose...</option>
              {(L?.organisations ?? []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          </Field>
        ) : null}
        {!noAgent ? (
          <Field label="Agent" hint={form.channel === "referral_partner" ? "Leave blank if the organisation introduced it directly." : form.channel === "direct_agent" ? "Independent agents: direct agents (contractors) and sub-agents with no organisation." : undefined}>
            <select required={form.channel !== "referral_partner"} className={selectClass} value={form.agentId} onChange={(e) => set("agentId", e.target.value)}>
              <option value="">Choose...</option>
              {agentOptions.map((a) => <option key={a.profile_id} value={a.profile_id}>{a.name}{"role" in a && a.role === "contractor" ? " · Direct agent" : ""}</option>)}
            </select>
          </Field>
        ) : null}
        <div className="md:col-span-2">
          <Field label="What the caller said about who referred them (optional)">
            <textarea maxLength={300} className={textareaClass} value={form.claimedAgent} onChange={(e) => set("claimedAgent", e.target.value)} />
          </Field>
        </div>
        </div>

        <LeadNotesSection register={lead.register} />

        <div>
          <button type="submit" disabled={busy || lookups.isLoading} className={primaryButton}>
            {register.isPending ? "Registering..." : saveDetails.isPending ? "Saving the details..." : detailsError ? "Save the details again" : "Register submission"}
          </button>
        </div>
      </form>
    </>
  );
}
