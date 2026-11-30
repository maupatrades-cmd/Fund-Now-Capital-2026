import { z } from "zod";
import { isValidCipc, isValidSAIdNumber, isValidSaCell } from "@/lib/sa-validation";

// The lead form's schema and value helpers, shared by the Director's lead form (LeadFormPage) and the Sales
// Coordinator's New lead page (StaffNewLeadPage, owner 30 Nov 2026: "like the owner's form"). The sections that render
// these fields are in src/components/leads/LeadDetailFields.tsx.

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

export const toNum = (v: string | undefined) => {
  const n = Number(v);
  return v && Number.isFinite(n) ? n : null;
};
export const strOrNull = (v: string | undefined) => (v && v.trim() ? v.trim() : null);
