import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft, AlertTriangle, Ban } from "lucide-react";
import { toast } from "sonner";
import { useReferralPartners } from "@/hooks/useClients";
import { useIndustries, type IndustryWithSubs } from "@/hooks/useIndustries";
import {
  useLead,
  useCreateLead,
  useUpdateLead,
  useCheckLeadDuplicates,
  type LeadInput,
  type LeadDuplicate,
} from "@/hooks/useLeads";
import { REFERRED_BY } from "@/lib/leads";
import { isValidSaCell, normaliseSaCell } from "@/lib/sa-validation";
import { Fieldset, LeadDetailSections, LeadField as Field, LeadNotesSection } from "@/components/leads/LeadDetailFields";
import {
  leadFormSchema as schema,
  leadInputCls as inputCls,
  strOrNull,
  toNum,
  type LeadFormValues as FormValues,
} from "@/lib/lead-form";

export default function LeadFormPage() {
  const { id } = useParams();
  const isEdit = !!id;
  const navigate = useNavigate();
  const existing = useLead(id);
  const partners = useReferralPartners();
  const industries = useIndustries();
  const createLead = useCreateLead();
  const updateLead = useUpdateLead();

  if ((isEdit && existing.isLoading) || industries.isLoading || partners.isLoading) {
    return <div className="text-sm text-muted-foreground">Loading…</div>;
  }

  // If the lead we're editing fails to load, never fall through to blank
  // defaults — a save would overwrite the real record with empty values.
  if (isEdit && existing.isError) {
    return (
      <div className="max-w-3xl space-y-3">
        <Link to="/leads" className="inline-flex items-center gap-1.5 text-sm text-brand-teal hover:underline">
          <ArrowLeft className="h-4 w-4" /> Back to leads
        </Link>
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          Couldn't load this lead to edit: {(existing.error as Error)?.message ?? "not found"}.{" "}
          <button type="button" onClick={() => existing.refetch()} className="font-medium underline">
            Retry
          </button>
        </div>
      </div>
    );
  }

  // Match on the stable slug, not the display name (rename-safe).
  const brightDestinyId = partners.data?.find((p) => p.slug === "bright_destiny")?.id ?? null;
  const l = existing.data;

  const defaults: FormValues = {
    business_name: l?.business_name ?? "",
    entity_type: l?.entity_type ?? "",
    cipc_number: l?.cipc_number ?? "",
    industry_id: l?.industry_id ?? "",
    sub_industry_id: l?.sub_industry_id ?? "",
    sector_notes: l?.sector_notes ?? "",
    website: l?.website ?? "",
    trading_history_months: l?.trading_history_months == null ? "" : String(l.trading_history_months),
    employee_range: l?.employee_range ?? "",
    monthly_turnover_range: l?.monthly_turnover_range ?? "",
    annual_turnover: l?.annual_turnover == null ? "" : String(l.annual_turnover),
    contact_name: l?.contact_name ?? "",
    contact_role: l?.contact_role ?? "",
    contact_cell: l?.contact_cell ?? "",
    contact_email: l?.contact_email ?? "",
    contact_id_number: l?.contact_id_number ?? "",
    physical_address: l?.physical_address ?? "",
    registered_address: l?.registered_address ?? "",
    region: l?.region ?? "",
    funding_amount: l?.funding_amount == null ? "" : String(l.funding_amount),
    funding_purpose: l?.funding_purpose ?? [],
    funding_timeline: l?.funding_timeline ?? "",
    has_existing_debt: l?.has_existing_debt ?? false,
    existing_debt_details: l?.existing_debt_details?.notes ?? "",
    security_available: l?.security_available ?? [],
    referred_by: l?.referred_by ?? "self",
    referred_by_other: l?.referred_by_other ?? "",
    loaded_on_behalf: l?.loaded_on_behalf ?? false,
    original_referrer_id: l?.original_referrer_id ?? "",
    initial_notes: l?.initial_notes ?? "",
    follow_up_date: l?.follow_up_date ?? "",
  } as FormValues;

  const buildInput = (v: FormValues): LeadInput => {
    const referredBy = v.referred_by || "self";
    const loadedOnBehalf = !!v.loaded_on_behalf;
    return {
      business_name: v.business_name!.trim(),
      entity_type: strOrNull(v.entity_type),
      cipc_number: strOrNull(v.cipc_number),
      industry_id: strOrNull(v.industry_id),
      sub_industry_id: strOrNull(v.sub_industry_id),
      sector_notes: strOrNull(v.sector_notes),
      website: strOrNull(v.website),
      trading_history_months: toNum(v.trading_history_months),
      employee_range: strOrNull(v.employee_range),
      monthly_turnover_range: strOrNull(v.monthly_turnover_range),
      annual_turnover: toNum(v.annual_turnover),
      contact_name: v.contact_name!.trim(),
      contact_role: strOrNull(v.contact_role),
      contact_cell: v.contact_cell ? normaliseSaCell(v.contact_cell) : null,
      contact_email: strOrNull(v.contact_email),
      contact_id_number: strOrNull(v.contact_id_number),
      physical_address: strOrNull(v.physical_address),
      registered_address: strOrNull(v.registered_address),
      region: strOrNull(v.region),
      funding_amount: toNum(v.funding_amount),
      funding_purpose: v.funding_purpose ?? [],
      funding_timeline: strOrNull(v.funding_timeline),
      has_existing_debt: !!v.has_existing_debt,
      existing_debt_details:
        v.has_existing_debt && v.existing_debt_details?.trim()
          ? { notes: v.existing_debt_details.trim() }
          : null,
      security_available: v.security_available ?? [],
      referred_by: referredBy,
      referred_by_other: referredBy === "other" ? strOrNull(v.referred_by_other) : null,
      // Bright Destiny is the only contracted partner → auto-link on that choice.
      referral_partner_id: referredBy === "bright_destiny" ? brightDestinyId : null,
      loaded_on_behalf: loadedOnBehalf,
      original_referrer_id: loadedOnBehalf ? strOrNull(v.original_referrer_id) : null,
      initial_notes: strOrNull(v.initial_notes),
      follow_up_date: strOrNull(v.follow_up_date),
    };
  };

  return (
    <LeadForm
      key={l?.id ?? "new"}
      defaults={defaults}
      isEdit={isEdit}
      excludeLeadId={isEdit ? id! : null}
      industries={industries.data ?? []}
      partners={partners.data ?? []}
      submitting={createLead.isPending || updateLead.isPending}
      onCancel={() => navigate(isEdit ? `/leads/${id}` : "/leads")}
      onSubmit={async (v) => {
        const input = buildInput(v);
        try {
          if (isEdit) {
            await updateLead.mutateAsync({ id: id!, input });
            toast.success("Lead updated");
            navigate(`/leads/${id}`);
          } else {
            const created = await createLead.mutateAsync(input);
            toast.success("Lead captured");
            navigate(`/leads/${created.id}`);
          }
        } catch (e) {
          toast.error((e as Error).message || "Could not save lead");
        }
      }}
    />
  );
}

function LeadForm({
  defaults,
  isEdit,
  excludeLeadId,
  industries,
  partners,
  submitting,
  onSubmit,
  onCancel,
}: {
  defaults: FormValues;
  isEdit: boolean;
  excludeLeadId: string | null;
  industries: IndustryWithSubs[];
  partners: { id: string; name: string }[];
  submitting: boolean;
  onSubmit: (v: FormValues) => void;
  onCancel: () => void;
}) {
  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors },
  } = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: defaults });

  const checkDuplicates = useCheckLeadDuplicates();
  // Duplicate-detection gate (B2.3). A CIPC-vs-lead collision blocks the save;
  // fuzzy-name / email / cell matches warn and require typed confirmation.
  const [blockMatch, setBlockMatch] = useState<LeadDuplicate | null>(null);
  const [warnMatches, setWarnMatches] = useState<LeadDuplicate[] | null>(null);
  const [pending, setPending] = useState<FormValues | null>(null);
  const [confirmText, setConfirmText] = useState("");

  const referredBy = watch("referred_by");
  const loadedOnBehalf = watch("loaded_on_behalf");

  const clearGate = () => {
    setBlockMatch(null);
    setWarnMatches(null);
    setPending(null);
    setConfirmText("");
  };

  // Invalidate the duplicate gate whenever ANY lead field changes while a block
  // or warn is showing. Editing a field can change the duplicate outcome, so the
  // stashed `pending` snapshot (and the shown matches) would be stale — force a
  // fresh check on the next Save instead of confirming against old values. The
  // typed-confirm box is separate React state, so it doesn't trigger this.
  const gateActive = !!blockMatch || !!warnMatches;
  useEffect(() => {
    if (!gateActive) return;
    const sub = watch(() => clearGate());
    return () => sub.unsubscribe();
  }, [gateActive, watch]);

  // Client-side pre-check before the write. The server independently rejects a
  // CIPC-vs-lead duplicate, so a failed/bypassed check can never create one.
  const guardedSubmit = async (v: FormValues) => {
    clearGate();
    const cell = v.contact_cell && isValidSaCell(v.contact_cell) ? normaliseSaCell(v.contact_cell) : null;
    let matches: LeadDuplicate[] = [];
    try {
      matches = await checkDuplicates.mutateAsync({
        business_name: v.business_name!.trim(),
        cipc_number: strOrNull(v.cipc_number),
        contact_email: strOrNull(v.contact_email),
        contact_cell: cell,
        contact_id_number: strOrNull(v.contact_id_number),
        exclude_lead_id: excludeLeadId,
      });
    } catch (e) {
      // Duplicate check couldn't run — do NOT save, or we'd silently skip the
      // soft-warn confirmation. Ask the owner to retry. (The server CIPC trigger
      // remains the ultimate hard-block regardless of this client-side check.)
      console.warn("duplicate check failed", e);
      toast.error("Couldn't check for duplicates — please try again.");
      return;
    }
    const block = matches.find((m) => m.severity === "block");
    if (block) {
      setBlockMatch(block);
      return;
    }
    const warns = matches.filter((m) => m.severity === "warn");
    if (warns.length) {
      setWarnMatches(warns);
      setPending(v);
      return;
    }
    onSubmit(v);
  };

  const checking = checkDuplicates.isPending;

  return (
    <div className="max-w-3xl space-y-4">
      <Link to="/leads" className="inline-flex items-center gap-1.5 text-sm text-brand-teal hover:underline">
        <ArrowLeft className="h-4 w-4" /> Back to leads
      </Link>

      <form onSubmit={handleSubmit(guardedSubmit)} className="space-y-6">
        <h2 className="text-lg font-semibold text-brand-navy">{isEdit ? "Edit lead" : "Add lead"}</h2>

        <LeadDetailSections controls={{ register, watch, setValue, errors }} industries={industries} />

        {/* Referral */}
        <Fieldset title="Referral">
          <Field label="Referred by">
            <select className={inputCls} {...register("referred_by")}>
              {REFERRED_BY.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </Field>
          {referredBy === "bright_destiny" && (
            <Field label=" ">
              <p className="text-xs text-muted-foreground">Auto-linked to Bright Destiny.</p>
            </Field>
          )}
          {referredBy === "other" && (
            <Field label="Referrer name">
              <input className={inputCls} placeholder="Who referred this lead?" {...register("referred_by_other")} />
            </Field>
          )}
          <Field label="Loaded on behalf" full>
            <label className="inline-flex items-center gap-2 text-sm text-brand-navy">
              <input type="checkbox" className="h-4 w-4 rounded border-border" {...register("loaded_on_behalf")} />
              I'm capturing this on behalf of a referral partner
            </label>
          </Field>
          {loadedOnBehalf && (
            <Field label="Original referrer" full>
              <select className={inputCls} {...register("original_referrer_id")}>
                <option value="">Select partner…</option>
                {partners.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
          )}
        </Fieldset>

        <LeadNotesSection register={register} />

        {/* Hard block: an exact CIPC match against an existing lead, or (no CIPC) the
            same SA ID number as an open lead. */}
        {blockMatch && (
          <div className="flex items-start gap-3 rounded-xl border border-red-300 bg-red-50 p-4 text-sm">
            <Ban className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
            <div className="space-y-1">
              <p className="font-semibold text-red-800">
                A lead already exists for this {blockMatch.match_kind === "sa_id" ? "ID number" : "CIPC number"} — {blockMatch.business_name}.
              </p>
              <p className="text-red-700">
                {blockMatch.match_kind === "sa_id"
                  ? "Without a CIPC number, the business owner's ID number identifies the client, so this is the same client."
                  : "A CIPC number is a unique legal identifier, so this is the same business."}{" "}
                <Link to={`/leads/${blockMatch.entity_id}`} className="font-medium underline">
                  Open the existing lead
                </Link>{" "}
                instead, or correct the {blockMatch.match_kind === "sa_id" ? "ID number" : "CIPC number"} to continue.
              </p>
            </div>
          </div>
        )}

        {/* Soft warn: fuzzy-name / email / cell matches — save allowed after typed confirmation. */}
        {warnMatches && (
          <div className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
              <div>
                <p className="font-semibold text-amber-900">This looks like a possible duplicate.</p>
                <p className="text-amber-800">
                  We found {warnMatches.length} similar {warnMatches.length === 1 ? "record" : "records"}.
                  Check it isn't the same business before saving.
                </p>
              </div>
            </div>
            <ul className="space-y-1.5 pl-8">
              {warnMatches.map((m) => (
                <li key={`${m.entity}-${m.entity_id}-${m.match_kind}`} className="text-amber-900">
                  <Link
                    to={m.entity === "client" ? `/clients/${m.entity_id}` : `/leads/${m.entity_id}`}
                    className="font-medium underline"
                  >
                    {m.business_name}
                  </Link>{" "}
                  <span className="text-amber-700">— {matchLabel(m)}</span>
                </li>
              ))}
            </ul>
            <div className="pl-8">
              <label className="block font-medium text-amber-900 mb-1.5">
                Type <span className="font-mono font-bold">SAVE</span> to add this lead anyway
              </label>
              <input
                className="w-40 rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm text-brand-navy outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20"
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                placeholder="SAVE"
              />
            </div>
          </div>
        )}

        <div className="flex items-center gap-3">
          {warnMatches ? (
            <>
              <button
                type="button"
                disabled={submitting || confirmText.trim().toUpperCase() !== "SAVE"}
                onClick={() => pending && onSubmit(pending)}
                className="rounded-lg bg-amber-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
              >
                {submitting ? "Saving…" : "Save anyway"}
              </button>
              <button
                type="button"
                onClick={clearGate}
                className="rounded-lg border border-border px-5 py-2.5 text-sm font-medium text-brand-navy hover:bg-slate-50"
              >
                Go back
              </button>
            </>
          ) : (
            <>
              <button
                type="submit"
                disabled={submitting || checking}
                className="rounded-lg bg-brand-teal px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-teal/90 disabled:opacity-60"
              >
                {checking ? "Checking…" : submitting ? "Saving…" : isEdit ? "Save changes" : "Add lead"}
              </button>
              <button
                type="button"
                onClick={onCancel}
                className="rounded-lg border border-border px-5 py-2.5 text-sm font-medium text-brand-navy hover:bg-slate-50"
              >
                Cancel
              </button>
            </>
          )}
        </div>
      </form>
    </div>
  );
}

// Human label for why a duplicate candidate matched.
function matchLabel(m: LeadDuplicate): string {
  const where = m.entity === "client" ? "existing client" : "existing lead";
  switch (m.match_kind) {
    case "cipc":
      return `same CIPC number (${where})`;
    case "sa_id":
      return `same ID number (${where})`;
    case "name":
      return `similar business name (${where})`;
    case "email":
      return `same contact email (${where})`;
    case "cell":
      return `same contact cell (${where})`;
    default:
      return where;
  }
}
