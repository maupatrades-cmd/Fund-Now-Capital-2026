import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  CheckCircle2, ClipboardList, FilePlus2, FolderOpen, Loader2, NotebookPen, PhoneCall, Printer, Upload, UserPlus, History,
  type LucideIcon,
} from "lucide-react";
import {
  useStaffActivity, useStaffActivitySummary, type StaffActivityRow, type StaffActivitySummary,
} from "@/hooks/useStaffActivity";
import {
  activityVerb, periodRange, sastDayKey, sastDayLabel, sastTime, subjectHref, todayKey, type PeriodChoice,
} from "@/lib/staffActivity";

// Staff activity record (owner, 1 Dec 2026): "can the system show everything she does AND ALSO RECORD WHAT SHE HAS DONE".
// Owner-only (the RPCs refuse everyone else). Person + period filters, per-person totals, a day-grouped timeline in plain
// English with links to the file, and a printable record (Print / Save as PDF). Refreshes every minute.

const ctl = "h-10 rounded-lg border border-border bg-white px-3 text-sm outline-none focus:border-brand-teal focus:ring-2 focus:ring-brand-teal/20";

const ROLE_LABEL: Record<string, string> = {
  owner: "Director", coordinator: "Sales Coordinator", switchboard: "Switchboard", administrator: "Administrator", hr: "HR",
  field_supervisor: "Field Supervisor", field_consultant: "Field consultant", partner: "Partner", contractor: "Agent",
  lead_referrer: "Lead referrer",
};
const roleLabel = (r: string) => ROLE_LABEL[r] ?? r;

function iconFor(r: StaffActivityRow): LucideIcon {
  if (r.event_type === "registered" || (r.event_type === "CREATE" && r.entity_type === "lead")) return FilePlus2;
  if (r.event_type === "document_uploaded" || r.entity_type === "scanned_form") return Upload;
  if (r.entity_type === "document") return FolderOpen;
  if (r.event_type === "task_completed") return CheckCircle2;
  if (r.entity_type === "staff_task") return ClipboardList;
  if (r.event_type === "SAVED") return NotebookPen;
  if (r.event_type === "call_logged" || r.entity_type === "call_log") return PhoneCall;
  if (r.event_type.includes("agent")) return UserPlus;
  return History;
}

function Totals({ s }: { s: StaffActivitySummary }) {
  const items: [string, number | string][] = [
    ["Files registered", s.files_registered],
    ["Details filled in", s.details_captured],
    ["Documents uploaded", s.documents_uploaded],
    ["Documents opened", s.documents_opened],
    ["Tasks completed", s.tasks_completed],
    ["Calls logged", s.calls_logged],
    ["Agents added", s.agents_added],
    ["Forms scanned", s.forms_scanned],
  ];
  const shown = items.filter(([, v]) => Number(v) > 0);
  return (
    <div className="rounded-xl border border-border bg-white p-4 shadow-sm print:break-inside-avoid print:shadow-none">
      <div className="flex items-baseline justify-between gap-2">
        <p className="font-semibold text-brand-navy">{s.person_name}</p>
        <p className="text-xs text-muted-foreground">{roleLabel(s.person_role)}</p>
      </div>
      {s.total_actions === 0 ? (
        <p className="mt-2 text-sm text-amber-700">Nothing recorded in this period.</p>
      ) : (
        <>
          <ul className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
            {shown.map(([k, v]) => (
              <li key={k} className="flex justify-between gap-2"><span className="text-muted-foreground">{k}</span><span className="font-semibold">{v}</span></li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted-foreground">
            {s.daily_log_saved ? "Daily log written. " : "No daily log. "}
            {s.first_at && s.last_at ? `First ${sastTime(s.first_at)}, last ${sastTime(s.last_at)}.` : ""}
          </p>
        </>
      )}
    </div>
  );
}

function Entry({ r, showPerson }: { r: StaffActivityRow; showPerson: boolean }) {
  const Icon = iconFor(r);
  const href = subjectHref(r);
  return (
    <li className="flex gap-3 py-2 print:break-inside-avoid">
      <span className="w-12 shrink-0 pt-0.5 text-xs tabular-nums text-muted-foreground">{sastTime(r.occurred_at)}</span>
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-brand-teal print:hidden" aria-hidden="true" />
      <div className="min-w-0 text-sm">
        <p>
          {showPerson ? <span className="font-semibold text-brand-navy">{r.person_name}: </span> : null}
          {activityVerb(r)}
          {r.subject_name ? (
            <>
              {" "}{r.event_type.startsWith("task_") ? "about" : "for"}{" "}
              {href ? <Link to={href} className="font-semibold text-brand-teal underline-offset-2 hover:underline">{r.subject_name}</Link>
                : <span className="font-semibold">{r.subject_name}</span>}
            </>
          ) : null}
        </p>
        {r.event_type === "task_completed" && typeof r.extra?.task_title === "string" ? (
          <p className="text-xs text-muted-foreground">Task: {r.extra.task_title}</p>
        ) : null}
        {r.note && r.event_type !== "SAVED" && r.source === "audit" ? (
          <p className="text-xs text-muted-foreground">Note: {r.note}</p>
        ) : null}
      </div>
    </li>
  );
}

export default function StaffActivityPage() {
  const [params, setParams] = useSearchParams();
  const urlDay = params.get("day");
  const [person, setPerson] = useState<string>(params.get("person") ?? "");
  const [period, setPeriod] = useState<PeriodChoice>(urlDay ? "custom" : "today");
  const [from, setFrom] = useState(urlDay ?? todayKey());
  const [to, setTo] = useState(urlDay ?? todayKey());

  const range = useMemo(() => periodRange(period, from, to), [period, from, to]);
  const summary = useStaffActivitySummary(range);
  const feed = useStaffActivity(person || null, range);

  const people = summary.data ?? [];
  const cards = person ? people.filter((p) => p.person_id === person) : people;
  const chosen = people.find((p) => p.person_id === person);

  const days = useMemo(() => {
    const groups = new Map<string, StaffActivityRow[]>();
    for (const r of feed.data ?? []) {
      const k = sastDayKey(r.occurred_at);
      const g = groups.get(k);
      if (g) g.push(r); else groups.set(k, [r]);
    }
    return [...groups.entries()];
  }, [feed.data]);

  const choosePerson = (v: string) => {
    setPerson(v);
    const next = new URLSearchParams(params);
    if (v) next.set("person", v); else next.delete("person");
    setParams(next, { replace: true });
  };

  const printedAt = new Intl.DateTimeFormat("en-ZA", { timeZone: "Africa/Johannesburg", dateStyle: "medium", timeStyle: "short" }).format(new Date());
  const capped = (feed.data?.length ?? 0) >= 1000;
  const error = summary.error ?? feed.error;

  return (
    <div className="max-w-5xl space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-brand-navy">Staff activity</h1>
          <p className="mt-1 text-sm text-muted-foreground print:hidden">
            Everything your staff did in the CRM: files registered, documents uploaded and opened, tasks, calls and more.
            Only you can see this page. It refreshes every minute.
          </p>
          <p className="mt-1 hidden text-sm print:block">
            {chosen ? `${chosen.person_name} (${roleLabel(chosen.person_role)})` : "All staff"} · {range.label}
          </p>
        </div>
        <button type="button" onClick={() => window.print()}
          className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold text-brand-navy print:hidden">
          <Printer className="h-4 w-4" aria-hidden="true" /> Print / Save as PDF
        </button>
      </div>

      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-white p-4 shadow-sm print:hidden">
        <label className="grid gap-1 text-xs font-semibold text-brand-navy">Person
          <select className={ctl} value={person} onChange={(e) => choosePerson(e.target.value)}>
            <option value="">Everyone</option>
            {people.map((p) => <option key={p.person_id} value={p.person_id}>{p.person_name} ({roleLabel(p.person_role)})</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-xs font-semibold text-brand-navy">Period
          <select className={ctl} value={period} onChange={(e) => setPeriod(e.target.value as PeriodChoice)}>
            <option value="today">Today</option>
            <option value="yesterday">Yesterday</option>
            <option value="week">This week</option>
            <option value="custom">Choose dates</option>
          </select>
        </label>
        {period === "custom" ? (
          <>
            <label className="grid gap-1 text-xs font-semibold text-brand-navy">From
              <input type="date" className={ctl} value={from} max={todayKey()} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label className="grid gap-1 text-xs font-semibold text-brand-navy">To
              <input type="date" className={ctl} value={to} min={from} max={todayKey()} onChange={(e) => setTo(e.target.value)} />
            </label>
          </>
        ) : null}
        <p className="pb-2 text-sm text-muted-foreground">{range.label}</p>
      </div>

      {error ? (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          Could not load the staff activity: {error instanceof Error ? error.message : String(error)}
        </p>
      ) : null}

      <section aria-label="Totals per person" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {summary.isLoading ? <p className="text-sm text-muted-foreground"><Loader2 className="inline h-4 w-4 animate-spin" /> Loading…</p> : null}
        {cards.map((s) => <Totals key={s.person_id} s={s} />)}
      </section>

      <section aria-label="What was done" className="rounded-xl border border-border bg-white p-4 shadow-sm print:border-0 print:p-0 print:shadow-none">
        <h2 className="text-lg font-bold text-brand-navy">What was done</h2>
        {feed.isLoading ? <p className="mt-2 text-sm text-muted-foreground"><Loader2 className="inline h-4 w-4 animate-spin" /> Loading…</p> : null}
        {!feed.isLoading && days.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">Nothing recorded in this period.</p> : null}
        {days.map(([day, rows]) => (
          <div key={day} className="mt-3">
            <h3 className="border-b border-border pb-1 text-sm font-semibold text-brand-navy">{sastDayLabel(day)} · {rows.length} action{rows.length === 1 ? "" : "s"}</h3>
            <ul className="divide-y divide-border/60">
              {rows.map((r, i) => <Entry key={`${r.source}-${r.occurred_at}-${i}`} r={r} showPerson={!person} />)}
            </ul>
          </div>
        ))}
        {capped ? <p className="mt-3 text-xs text-amber-700">Showing the newest 1,000 actions. Choose a shorter period or one person to see the rest.</p> : null}
      </section>

      <footer className="hidden text-[10px] text-slate-500 print:block">Fund Now Capital · Staff activity record · Printed {printedAt}</footer>
    </div>
  );
}
