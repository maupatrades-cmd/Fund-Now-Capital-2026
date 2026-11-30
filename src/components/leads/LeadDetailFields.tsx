import type { ReactNode } from "react";
import type { FieldErrors, UseFormRegister, UseFormSetValue, UseFormWatch } from "react-hook-form";
import { z } from "zod";
import type { IndustryWithSubs } from "@/hooks/useIndustries";
import {
  ENTITY_TYPES,
  EMPLOYEE_RANGES,
  TURNOVER_RANGES,
  FUNDING_TIMELINES,
  FUNDING_PURPOSES,
  SECURITY_OPTIONS,
} from "@/lib/leads";
import { isValidCipc, isValidSAIdNumber, isValidSaCell, formatSaIdSummary } from "@/lib/sa-validation";

// The lead form's fields, schema and sections, shared by the Director's lead form (LeadFormPage) and the Sales
// Coordinator's New lead page (StaffNewLeadPage, owner 30 Nov 2026: "like the owner's form"). One schema and one set of
// sections so both forms always ask the same questions with the same South African validation. The Director's
// Referral section and the staff attribution section stay on their own pages because they record different things.

export const leadFormSchema = z.object({
  business_name: z.string().trim().min(1, "Business name is required"),
  entity_type: z.string().optional().default(""),
  cipc_number: z
    .string()
    .optional()
    .default("")
    .refine((v) => !v || isValidCipc(v), "Format: YYYY/NNNNNN/NN"),
  industry_id: z.string().optional().default(""),
  sub_industry_id: z.string().optional().default(""),
  sector_notes: z.string().optional().default(""),
  website: z.string().optional().default(""),
  trading_history_months: z.string().optional().default(""),
  employee_range: z.string().optional().default(""),
  monthly_turnover_range: z.string().optional().default(""),
  annual_turnover: z.string().optional().default(""),
  contact_name: z.string().trim().min(1, "Contact name is required"),
  contact_role: z.string().optional().default(""),
  contact_cell: z
    .string()
    .optional()
    .default("")
    .refine((v) => !v || isValidSaCell(v), "Enter a valid SA cell (0.. or +27..)"),
  contact_email: z
    .string()
    .optional()
    .default("")
    .refine((v) => !v || z.email().safeParse(v).success, "Enter a valid email"),
  contact_id_number: z
    .string()
    .optional()
    .default("")
    .refine((v) => !v || isValidSAIdNumber(v), "Not a valid SA ID number — check the digits"),
  physical_address: z.string().optional().default(""),
  registered_address: z.string().optional().default(""),
  region: z.string().optional().default(""),
  funding_amount: z.string().optional().default(""),
  funding_purpose: z.array(z.string()).optional().default([]),
  funding_timeline: z.string().optional().default(""),
  has_existing_debt: z.boolean().optional().default(false),
  existing_debt_details: z.string().optional().default(""),
  security_available: z.array(z.string()).optional().default([]),
  referred_by: z.string().optional().default("self"),
  referred_by_other: z.string().optional().default(""),
  loaded_on_behalf: z.boolean().optional().default(false),
  original_referrer_id: z.string().optional().default(""),
  initial_notes: z.string().optional().default(""),
  follow_up_date: z.string().optional().default(""),
});

export type LeadFormValues = z.input<typeof leadFormSchema>;

export const blankLeadFormValues: LeadFormValues = {
  business_name: "", entity_type: "", cipc_number: "", industry_id: "", sub_industry_id: "", sector_notes: "",
  website: "", trading_history_months: "", employee_range: "", monthly_turnover_range: "", annual_turnover: "",
  contact_name: "", contact_role: "", contact_cell: "", contact_email: "", contact_id_number: "", physical_address: "",
  registered_address: "", region: "", funding_amount: "", funding_purpose: [], funding_timeline: "",
  has_existing_debt: false, existing_debt_details: "", security_available: [], referred_by: "self",
  referred_by_other: "", loaded_on_behalf: false, original_referrer_id: "", initial_notes: "", follow_up_date: "",
};

export const leadInputCls =
  "w-full rounded-lg border border-border bg-white px-3 py-2.5 text-sm text-brand-navy outline-none focus:border-brand-teal focus:ring-2 focus:ring-brand-teal/20";
const labelCls = "block text-sm font-medium text-brand-navy mb-1.5";
const errCls = "mt-1 text-xs text-red-600";

export const toNum = (v: string | undefined) => {
  const n = Number(v);
  return v && Number.isFinite(n) ? n : null;
};
export const strOrNull = (v: string | undefined) => (v && v.trim() ? v.trim() : null);

export function Fieldset({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="space-y-4 rounded-xl border border-border bg-white p-6 shadow-sm">
      <legend className="px-1 text-sm font-semibold text-brand-navy">{title}</legend>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

export function LeadField({
  label,
  error,
  full,
  children,
}: {
  label: string;
  error?: string;
  full?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={full ? "sm:col-span-2" : undefined}>
      <label className={labelCls}>{label}</label>
      {children}
      {error && <p className={errCls}>{error}</p>}
    </div>
  );
}

export function CheckboxGroup({
  options,
  name,
  register,
}: {
  options: { value: string; label: string }[];
  name: "funding_purpose" | "security_available";
  register: UseFormRegister<LeadFormValues>;
}) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-2">
      {options.map((o) => (
        <label key={o.value} className="inline-flex items-center gap-2 text-sm text-brand-navy">
          <input type="checkbox" value={o.value} className="h-4 w-4 rounded border-border" {...register(name)} />
          {o.label}
        </label>
      ))}
    </div>
  );
}

export type LeadFormControls = {
  register: UseFormRegister<LeadFormValues>;
  watch: UseFormWatch<LeadFormValues>;
  setValue: UseFormSetValue<LeadFormValues>;
  errors: FieldErrors<LeadFormValues>;
};

// Every section of the lead form except Referral. `fundingExtra` lets the staff page put its Funding type picker at
// the top of the Funding need section.
export function LeadDetailSections({
  controls,
  industries,
  fundingExtra,
}: {
  controls: LeadFormControls;
  industries: IndustryWithSubs[];
  fundingExtra?: ReactNode;
}) {
  const { register, watch, setValue, errors } = controls;
  const industryId = watch("industry_id");
  const hasDebt = watch("has_existing_debt");
  const idSummary = formatSaIdSummary(watch("contact_id_number") ?? "");
  const subOptions = industries.find((i) => i.id === industryId)?.sub_industries ?? [];

  return (
    <>
      {/* Business info */}
      <Fieldset title="Business info">
        <LeadField label="Business name" error={errors.business_name?.message} full>
          <input className={leadInputCls} {...register("business_name")} />
        </LeadField>
        <LeadField label="Entity type">
          <select className={leadInputCls} {...register("entity_type")}>
            <option value="">Not set</option>
            {ENTITY_TYPES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </LeadField>
        <LeadField label="CIPC number" error={errors.cipc_number?.message}>
          <input className={leadInputCls} placeholder="YYYY/NNNNNN/NN" {...register("cipc_number")} />
        </LeadField>
        <LeadField label="Industry">
          <select
            className={leadInputCls}
            {...register("industry_id", { onChange: () => setValue("sub_industry_id", "") })}
          >
            <option value="">Not set</option>
            {industries.map((i) => (
              <option key={i.id} value={i.id}>{i.name}{i.active ? "" : " (inactive)"}</option>
            ))}
          </select>
        </LeadField>
        <LeadField label="Sub-industry">
          <select className={leadInputCls} disabled={!industryId} {...register("sub_industry_id")}>
            <option value="">{industryId ? "Not set" : "Select an industry first"}</option>
            {subOptions.map((s) => (
              <option key={s.id} value={s.id}>{s.name}{s.active ? "" : " (inactive)"}</option>
            ))}
          </select>
        </LeadField>
        <LeadField label="Website">
          <input className={leadInputCls} placeholder="https://…" {...register("website")} />
        </LeadField>
        <LeadField label="Sector notes" full>
          <textarea rows={2} className={leadInputCls} {...register("sector_notes")} />
        </LeadField>
      </Fieldset>

      {/* Trading & scale */}
      <Fieldset title="Trading & scale">
        <LeadField label="Trading history (months)">
          <input type="number" min="0" className={leadInputCls} {...register("trading_history_months")} />
        </LeadField>
        <LeadField label="Employees">
          <select className={leadInputCls} {...register("employee_range")}>
            <option value="">Not set</option>
            {EMPLOYEE_RANGES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </LeadField>
        <LeadField label="Monthly turnover">
          <select className={leadInputCls} {...register("monthly_turnover_range")}>
            <option value="">Not set</option>
            {TURNOVER_RANGES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </LeadField>
        <LeadField label="Annual turnover (R)">
          <input type="number" min="0" step="1000" className={leadInputCls} {...register("annual_turnover")} />
        </LeadField>
      </Fieldset>

      {/* Primary contact */}
      <Fieldset title="Primary contact">
        <LeadField label="Contact name" error={errors.contact_name?.message}>
          <input className={leadInputCls} {...register("contact_name")} />
        </LeadField>
        <LeadField label="Role">
          <input className={leadInputCls} {...register("contact_role")} />
        </LeadField>
        <LeadField label="Cell" error={errors.contact_cell?.message}>
          <input className={leadInputCls} placeholder="082 123 4567" {...register("contact_cell")} />
        </LeadField>
        <LeadField label="Email" error={errors.contact_email?.message}>
          <input className={leadInputCls} {...register("contact_email")} />
        </LeadField>
        <LeadField label="ID number" error={errors.contact_id_number?.message}>
          <input className={leadInputCls} placeholder="13 digits" {...register("contact_id_number")} />
          {idSummary && <p className="mt-1 text-xs text-brand-teal">{idSummary}</p>}
        </LeadField>
      </Fieldset>

      {/* Addresses */}
      <Fieldset title="Addresses">
        <LeadField label="Physical address" full>
          <textarea rows={2} className={leadInputCls} {...register("physical_address")} />
        </LeadField>
        <LeadField label="Registered address" full>
          <textarea rows={2} className={leadInputCls} {...register("registered_address")} />
        </LeadField>
        <LeadField label="Region">
          <input className={leadInputCls} placeholder="e.g. Gauteng" {...register("region")} />
        </LeadField>
      </Fieldset>

      {/* Funding need */}
      <Fieldset title="Funding need">
        {fundingExtra}
        <LeadField label="Funding amount (R)">
          <input type="number" min="0" step="1000" className={leadInputCls} {...register("funding_amount")} />
        </LeadField>
        <LeadField label="Timeline">
          <select className={leadInputCls} {...register("funding_timeline")}>
            <option value="">Not set</option>
            {FUNDING_TIMELINES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </LeadField>
        <LeadField label="Funding purpose" full>
          <CheckboxGroup options={FUNDING_PURPOSES} name="funding_purpose" register={register} />
        </LeadField>
      </Fieldset>

      {/* Debt & security */}
      <Fieldset title="Debt & security">
        <LeadField label="Has existing debt" full>
          <label className="inline-flex items-center gap-2 text-sm text-brand-navy">
            <input type="checkbox" className="h-4 w-4 rounded border-border" {...register("has_existing_debt")} />
            This business has existing debt
          </label>
        </LeadField>
        {hasDebt && (
          <LeadField label="Existing debt details" full>
            <textarea rows={2} className={leadInputCls} {...register("existing_debt_details")} />
          </LeadField>
        )}
        <LeadField label="Security available" full>
          <CheckboxGroup options={SECURITY_OPTIONS} name="security_available" register={register} />
        </LeadField>
      </Fieldset>
    </>
  );
}

// Notes & follow-up (last section on both forms, after the referral / attribution section).
export function LeadNotesSection({ register }: { register: UseFormRegister<LeadFormValues> }) {
  return (
    <Fieldset title="Notes & follow-up">
      <LeadField label="Follow-up date">
        <input type="date" className={leadInputCls} {...register("follow_up_date")} />
      </LeadField>
      <LeadField label="Initial notes" full>
        <textarea rows={3} className={leadInputCls} {...register("initial_notes")} />
      </LeadField>
    </Fieldset>
  );
}
