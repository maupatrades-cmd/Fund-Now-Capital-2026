import { useState } from "react";
import { CheckCircle2, Circle, Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import { errorText, primaryButton } from "@/components/staff/StaffShell";
import { QUALIFYING_PACK, docTypeLabel, formatFileSize, type DocumentType } from "@/lib/documents";
import {
  DOC_MIME, MAX_DOC_BYTES, monthBounds, useCoordinatorUpload, type CoordDocument, type CoordEntity,
} from "@/hooks/useCoordinatorDocuments";
import { useDocumentChecklist } from "@/hooks/useStaffDesk";

// "Documents requested" for one lead (owner, 30 Nov 2026: the Sales Coordinator must "submit all documents
// requested"). One upload slot per document the Director needs before she can qualify the file (QUALIFYING_PACK,
// the same list the server checks in lead_required_docs_missing). Bank statements are uploaded month by month. A
// document counts as in once a current, not-rejected copy is on the file. When the Director has confirmed a document
// list for the funding type, that list is shown too (ticked in the Document tracker).
const inputClass = "flex h-9 w-full rounded-md border border-input bg-background px-2 py-1 text-xs";

function monthLabel(iso: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString("en-ZA", { month: "short", year: "numeric" });
}

// Owner decision (30 Nov 2026): 3 months of bank statements are requested.
const BANK_MONTHS_REQUIRED = 3;

function distinctMonths(have: CoordDocument[]): string[] {
  return [...new Set(have.map((d) => d.period_start).filter((p): p is string => !!p))].sort().reverse();
}

function slotComplete(type: DocumentType, have: CoordDocument[]): boolean {
  return type === "bank_statement" ? distinctMonths(have).length >= BANK_MONTHS_REQUIRED : have.length > 0;
}

function Slot({ entity, type, hint, have }: { entity: CoordEntity; type: DocumentType; hint?: string; have: CoordDocument[] }) {
  const upload = useCoordinatorUpload();
  const [file, setFile] = useState<File | null>(null);
  const [month, setMonth] = useState("");
  const monthly = type === "bank_statement";
  const received = slotComplete(type, have);
  const months = monthly ? distinctMonths(have) : [];

  const pick = (f: File | null) => {
    if (!f) return setFile(null);
    if (!(DOC_MIME as readonly string[]).includes(f.type)) { toast.error(`${f.name}: only PDF, JPG or PNG files can be uploaded. Save it as a PDF and try again.`); return; }
    if (f.size > MAX_DOC_BYTES) { toast.error(`${f.name} is larger than 20 MB`); return; }
    setFile(f);
  };

  const send = async () => {
    if (!file) return toast.error("Attach the file first");
    const period = monthly ? monthBounds(month) : null;
    if (monthly && !period) return toast.error("Choose the month this bank statement covers");
    try {
      await upload.mutateAsync({ entity, file, documentType: type, periodStart: period?.start ?? null, periodEnd: period?.end ?? null, notes: null });
      toast.success(`${docTypeLabel(type)}${period ? ` (${monthLabel(period.start)})` : ""} uploaded`);
      setFile(null); setMonth("");
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  return (
    <li className="grid gap-2 py-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] sm:items-center">
      <div className="min-w-0 text-sm">
        <span className={`inline-flex items-center gap-1.5 font-semibold ${received ? "text-green-700" : "text-brand-navy"}`}>
          {received ? <CheckCircle2 className="h-4 w-4" aria-hidden /> : <Circle className="h-4 w-4 text-muted-foreground" aria-hidden />}
          {docTypeLabel(type)}
          <span className="sr-only">{received ? "received" : "still missing"}</span>
        </span>
        <span className="block text-xs text-muted-foreground">
          {monthly
            ? `${Math.min(months.length, BANK_MONTHS_REQUIRED)} of ${BANK_MONTHS_REQUIRED} months in${months.length ? `: ${months.map(monthLabel).join(", ")}` : ""}`
            : received ? `Uploaded (${have.length === 1 ? "1 copy" : `${have.length} copies`})` : "Still missing"}
        </span>
        {hint ? <span className="block text-xs text-muted-foreground">{hint}</span> : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {monthly ? (
          <input type="month" aria-label="Month the bank statement covers" className={`${inputClass} w-36`} value={month} onChange={(e) => setMonth(e.target.value)} />
        ) : null}
        <label className="inline-flex cursor-pointer items-center rounded-md border border-border bg-white px-2 py-1.5 text-xs font-semibold text-brand-navy hover:bg-slate-50">
          {file ? `${file.name.slice(0, 28)} · ${formatFileSize(file.size)}` : received && !monthly ? "Replace / add a copy…" : "Choose file…"}
          <input type="file" className="sr-only" accept="application/pdf,image/jpeg,image/png" aria-label={`File for ${docTypeLabel(type)}`}
            onChange={(e) => { pick(e.target.files?.[0] ?? null); e.target.value = ""; }} />
        </label>
        <button type="button" className={`${primaryButton} h-8 gap-1 px-3 text-xs`} disabled={upload.isPending || !file} onClick={() => void send()}>
          {upload.isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : <Upload className="h-3 w-3" />} Upload
        </button>
      </div>
    </li>
  );
}

export function LeadRequestedDocuments({ leadId, docs }: { leadId: string; docs: CoordDocument[] | undefined }) {
  const entity: CoordEntity = { kind: "lead", id: leadId };
  const checklist = useDocumentChecklist(leadId);
  const usable = (docs ?? []).filter((d) => d.is_current_version && d.verification_status !== "rejected" && d.status !== "rejected");
  const missing = QUALIFYING_PACK.filter((p) => !slotComplete(p.type, usable.filter((d) => d.document_type === p.type))).length;

  return (
    <section aria-label="Documents requested" className="rounded-md border border-border bg-white p-3">
      <h3 className="text-sm font-bold text-brand-navy">Documents requested</h3>
      <p className="text-xs text-muted-foreground">
        {missing === 0 ? "Every requested document is in. The Director checks and accepts them." : `${missing} of ${QUALIFYING_PACK.length} still missing.`}
        {" "}PDF, JPG or PNG, up to 20 MB each. Put several pages in one PDF.
      </p>
      <ul className="mt-1 divide-y divide-border">
        {QUALIFYING_PACK.map((p) => (
          <Slot key={p.type} entity={entity} type={p.type} hint={p.hint} have={usable.filter((d) => d.document_type === p.type)} />
        ))}
      </ul>
      {checklist.data && checklist.data.length > 0 ? (
        <div className="mt-3 border-t border-border pt-2">
          <h4 className="text-xs font-bold text-brand-navy">Funding-type list (tick these in the Document tracker)</h4>
          <ul className="mt-1 space-y-0.5 text-xs">
            {checklist.data.map((r) => (
              <li key={r.doc_code} className={r.received ? "text-green-700" : "text-brand-navy"}>
                {r.received ? "✓" : "○"} {r.title} <span className="text-muted-foreground">({r.requirement.replace("_", " ")})</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
