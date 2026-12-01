-- Staff activity record (owner, 1 Dec 2026), 2/3: "Koketso says she has captured things on the system but I don't get to
-- see anything sometimes. Can the system show everything she does AND ALSO RECORD WHAT SHE HAS DONE."
--
-- Everything staff do is already recorded, but in two places: activity_logs (the Activity page) and staff_audit_events
-- (document uploads and opens, files registered, tasks, calls, agents added ...), which no owner screen showed. This adds:
--   * owner_staff_activity(person, from, to, limit): ONE time-ordered feed from both, with the person, the business /
--     client / agent the action was about and safe extra facts. A row written to both tables for the same action (a
--     file registered also writes a lead CREATE a moment later) appears once. Daily-log saves collapse to one row per
--     person per day (the log itself stays private to its writer: the feed never shows its text).
--   * owner_staff_activity_summary(from, to): per-person counts for the summary cards and the printed record.
--   * A STAFF_FILE_REGISTERED in-app notice to the Director the moment a staff member registers a new file.
--   * send_staff_activity_summaries(): one STAFF_DAILY_SUMMARY notice per staff member per weekday at 17:00 SAST (cron in
--     20261201092000), claim-then-act ledger so a rerun sends nothing. Document uploads never notify one by one.
-- Owner only (is_owner). POPIA: the feed carries names of businesses and people, document TYPES and months, counts, and
-- the free-text reason staff typed (e.g. a task completion note). Never document contents, ID numbers or bank details:
-- event detail is copied through a whitelist of keys, never whole.

-- 1. Helpers ---------------------------------------------------------------------------------------------------------------
create or replace function public.staff_activity_uuid(p text)
returns uuid
language sql immutable set search_path = '' as $$
  select case when p ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then p::uuid end;
$$;
revoke all on function public.staff_activity_uuid(text) from public, anon, authenticated;

create or replace function public.staff_activity_role_label(p_role text)
returns text
language sql immutable set search_path = '' as $$
  select case p_role
    when 'owner' then 'Director' when 'coordinator' then 'Sales Coordinator' when 'switchboard' then 'Switchboard'
    when 'administrator' then 'Administrator' when 'hr' then 'HR' when 'field_supervisor' then 'Field Supervisor'
    when 'field_consultant' then 'Field consultant' when 'partner' then 'Partner' when 'contractor' then 'Agent'
    when 'lead_referrer' then 'Lead referrer' else coalesce(p_role, '') end;
$$;
revoke all on function public.staff_activity_role_label(text) from public, anon, authenticated;

create or replace function public.staff_activity_require_owner()
returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(public.is_owner(), false) then
    raise exception 'Only the Director can see the staff activity record' using errcode = '42501';
  end if;
end;
$$;
revoke all on function public.staff_activity_require_owner() from public, anon, authenticated;

-- 2. The feed --------------------------------------------------------------------------------------------------------------
create or replace function public.owner_staff_activity(
  p_person uuid default null, p_from timestamptz default null, p_to timestamptz default null, p_limit integer default 500)
returns table (
  occurred_at timestamptz, source text, person_id uuid, person_name text, person_role text,
  event_type text, entity_type text, entity_id uuid,
  subject_kind text, subject_id uuid, subject_name text,
  document_type text, period_start date, note text, extra jsonb, repeat_count integer)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_from  timestamptz := coalesce(p_from, ((now() at time zone 'Africa/Johannesburg')::date)::timestamp at time zone 'Africa/Johannesburg');
  v_to    timestamptz := coalesce(p_to, now() + interval '1 minute');
  v_limit integer := least(greatest(coalesce(p_limit, 500), 1), 2000);
begin
  perform public.staff_activity_require_owner();
  if v_to <= v_from then raise exception 'The end of the period must be after its start'; end if;

  return query
  with
  audit as (
    select s.occurred_at, s.actor_id, s.entity_type::text as entity_type, s.event_type::text as event_type, s.entity_id,
           s.reason, coalesce(s.detail, '{}'::jsonb) as detail
      from public.staff_audit_events s
      join public.profiles p on p.id = s.actor_id
     where s.occurred_at >= v_from and s.occurred_at < v_to
       and (p_person is null or s.actor_id = p_person)
       and (p_person is not null or p.role::text <> 'owner')
  ),
  activity as (
    select a.occurred_at, a.user_id as actor_id, a.entity_type, a.event_type::text as event_type, a.entity_id,
           a.description, 1 as n
      from public.activity_logs a
      join public.profiles p on p.id = a.user_id
     where a.occurred_at >= v_from and a.occurred_at < v_to
       and (p_person is null or a.user_id = p_person)
       and (p_person is not null or p.role::text <> 'owner')
       and a.entity_type in ('scanned_form', 'lead', 'client', 'profile', 'terms_acceptance', 'owner_calendar_event',
                             'call_log', 'client_story')
       -- One action, two records: keep the richer staff_audit row (same person, same record or an add-person / diary
       -- action, within 5 seconds).
       and not exists (
         select 1 from public.staff_audit_events s
          where s.actor_id = a.user_id
            and s.occurred_at between a.occurred_at - interval '5 seconds' and a.occurred_at + interval '5 seconds'
            and (s.entity_id = a.entity_id
                 or (a.entity_type = 'profile' and a.event_type::text in ('CREATE', 'PERMISSION_CHANGE')
                     and s.entity_type::text in ('profile', 'agent_file'))
                 or (a.entity_type = 'owner_calendar_event' and s.entity_type::text = 'calendar_event')))
    union all
    -- Daily log: one row per person per day (the newest save), never its text.
    select max(a.occurred_at), a.user_id, 'daily_log', 'SAVED', null::uuid,
           'Daily log for ' || to_char((a.occurred_at at time zone 'Africa/Johannesburg')::date, 'DD Mon YYYY'),
           count(*)::int
      from public.activity_logs a
      join public.profiles p on p.id = a.user_id
     where a.occurred_at >= v_from and a.occurred_at < v_to
       and (p_person is null or a.user_id = p_person)
       and (p_person is not null or p.role::text <> 'owner')
       and a.entity_type = 'daily_log'
     group by a.user_id, (a.occurred_at at time zone 'Africa/Johannesburg')::date
  ),
  audit_resolved as (
    select au.*,
           d.document_type::text as doc_type, d.period_start as doc_period,
           case
             when au.entity_type = 'document' then coalesce(public.staff_activity_uuid(au.detail ->> 'lead_id'),
                    case when au.detail ->> 'kind' = 'lead' then public.staff_activity_uuid(au.detail ->> 'entity_id') end,
                    d.lead_id)
             when au.entity_type = 'submission_intake' then au.entity_id
             when au.entity_type in ('switchboard_call', 'outbound_lead_route', 'admin_fee_invoice')
               then public.staff_activity_uuid(au.detail ->> 'lead_id')
             when au.entity_type = 'answer_desk_item' then adi.lead_id
             when au.entity_type = 'staff_task' then t.lead_id
             when au.entity_type = 'staff_escalation' then esc.lead_id
           end as lead_id,
           case
             when au.entity_type = 'document' then coalesce(public.staff_activity_uuid(au.detail ->> 'client_id'),
                    case when au.detail ->> 'kind' = 'client' then public.staff_activity_uuid(au.detail ->> 'entity_id') end,
                    d.client_id)
             when au.entity_type = 'staff_task' then t.client_id
           end as client_id,
           case when au.entity_type in ('profile', 'agent_file', 'agent_onboarding', 'staff_access') then au.entity_id end
             as person_subject,
           t.title as task_title, adi.topic as answer_topic, esc.title as escalation_title, ntc.title as notice_title,
           ce.title as calendar_title
      from audit au
      left join public.documents d on au.entity_type = 'document' and d.id = au.entity_id
      left join public.staff_tasks t on au.entity_type = 'staff_task' and t.id = au.entity_id
      left join public.answer_desk_items adi on au.entity_type = 'answer_desk_item' and adi.id = au.entity_id
      left join public.staff_escalations esc on au.entity_type = 'staff_escalation' and esc.id = au.entity_id
      left join public.staff_notices ntc on au.entity_type = 'staff_notice' and ntc.id = au.entity_id
      left join public.owner_calendar_events ce on au.entity_type = 'calendar_event' and ce.id = au.entity_id
  ),
  feed as (
    select ar.occurred_at, 'audit'::text as source, ar.actor_id, ar.event_type, ar.entity_type, ar.entity_id,
           case when ar.lead_id is not null then 'lead' when ar.client_id is not null then 'client'
                when ar.person_subject is not null then 'person' when ar.entity_type = 'staff_task' then 'task' end
             as subject_kind,
           coalesce(ar.lead_id, ar.client_id, ar.person_subject,
                    case when ar.entity_type = 'staff_task' then ar.entity_id end) as subject_id,
           coalesce(nullif(btrim(coalesce(ar.doc_type, ar.detail ->> 'document_type')), ''), null) as document_type,
           coalesce(ar.doc_period, (ar.detail ->> 'period_start')::date) as period_start,
           left(nullif(btrim(coalesce(ar.reason, '')), ''), 300) as note,
           -- Safe facts only (whitelist): never bank details, ID numbers or document contents.
           jsonb_strip_nulls(jsonb_build_object(
             'task_title', ar.task_title, 'topic', coalesce(ar.answer_topic, ar.detail ->> 'topic'),
             'title', coalesce(ar.escalation_title, ar.notice_title, ar.calendar_title),
             'channel', ar.detail ->> 'channel', 'inhouse_label', ar.detail ->> 'inhouse_label',
             'funding_type', ar.detail ->> 'funding_type', 'to', case when ar.event_type = 'status_changed' then ar.detail ->> 'to' end,
             'to_name', case when ar.event_type in ('assignee_changed') then
                          (select coalesce(nullif(btrim(px.full_name), ''), px.email) from public.profiles px
                            where px.id = public.staff_activity_uuid(ar.detail ->> 'to')) end,
             'day_mark', ar.detail ->> 'day_mark', 'outcome', ar.detail ->> 'outcome', 'agent_role', ar.detail ->> 'agent_role',
             'item', ar.detail ->> 'item', 'agent_code', ar.detail ->> 'agent_code', 'category', ar.detail ->> 'category',
             'starts_at', ar.detail ->> 'starts_at', 'late', ar.detail -> 'late', 'pay_month', ar.detail ->> 'pay_month',
             'field_count', case when jsonb_typeof(ar.detail -> 'fields') = 'array' then jsonb_array_length(ar.detail -> 'fields') end,
             'financial', ar.detail -> 'financial')) as extra,
           1 as n
      from audit_resolved ar
    union all
    select ac.occurred_at, 'activity', ac.actor_id, ac.event_type, ac.entity_type, ac.entity_id,
           case when ac.entity_type = 'lead' then 'lead'
                when ac.entity_type = 'client' then 'client'
                when ac.entity_type = 'scanned_form' and sf.client_id is not null then 'client'
                when ac.entity_type = 'profile' then 'person' end,
           case when ac.entity_type in ('lead', 'client', 'profile') then ac.entity_id
                when ac.entity_type = 'scanned_form' then sf.client_id end,
           null, null,
           left(nullif(btrim(coalesce(ac.description, '')), ''), 300),
           jsonb_strip_nulls(jsonb_build_object('form_code', sf.form_code)),
           ac.n
      from activity ac
      left join public.scanned_forms sf on ac.entity_type = 'scanned_form' and sf.id = ac.entity_id
  )
  select f.occurred_at, f.source, f.actor_id,
         coalesce(nullif(btrim(pp.full_name), ''), pp.email, 'Unknown person'), pp.role::text,
         f.event_type, f.entity_type, f.entity_id,
         f.subject_kind, f.subject_id,
         case f.subject_kind
           when 'lead' then (select l.business_name from public.leads l where l.id = f.subject_id)
           when 'client' then (select c.business_name from public.clients c where c.id = f.subject_id)
           when 'person' then (select coalesce(nullif(btrim(px.full_name), ''), px.email) from public.profiles px where px.id = f.subject_id)
           when 'task' then f.extra ->> 'task_title'
         end,
         f.document_type, f.period_start, f.note, f.extra, f.n
    from feed f
    join public.profiles pp on pp.id = f.actor_id
   order by f.occurred_at desc
   limit v_limit;
end;
$$;
revoke all on function public.owner_staff_activity(uuid, timestamptz, timestamptz, integer) from public, anon;
grant execute on function public.owner_staff_activity(uuid, timestamptz, timestamptz, integer) to authenticated;

-- 3. Per-person counts -----------------------------------------------------------------------------------------------------
-- Every enabled staff member appears (with zeros when nothing was recorded, so a quiet day is visible), plus anyone else
-- who did something in the period.
create or replace function public.staff_activity_counts(p_from timestamptz, p_to timestamptz)
returns table (person_id uuid, person_name text, person_role text, files_registered integer, details_captured integer,
               documents_uploaded integer, documents_opened integer, tasks_completed integer, calls_logged integer,
               agents_added integer, forms_scanned integer, daily_log_saved boolean, total_actions integer,
               first_at timestamptz, last_at timestamptz)
language sql stable security definer set search_path = '' as $$
  with people as (
    select p.id from public.profiles p
      join public.staff_access s on s.profile_id = p.id and s.staff_role = p.role and s.access_enabled
     where p.is_active and p.role::text <> 'owner'
    union
    select s.actor_id from public.staff_audit_events s join public.profiles p on p.id = s.actor_id
     where s.occurred_at >= p_from and s.occurred_at < p_to and p.role::text <> 'owner'
    union
    select a.user_id from public.activity_logs a join public.profiles p on p.id = a.user_id
     where a.occurred_at >= p_from and a.occurred_at < p_to and p.role::text <> 'owner'
       and a.entity_type in ('daily_log', 'scanned_form', 'lead', 'client', 'terms_acceptance', 'call_log', 'client_story')
  ),
  au as (
    select s.actor_id, s.entity_type::text et, s.event_type::text ev, s.occurred_at
      from public.staff_audit_events s where s.occurred_at >= p_from and s.occurred_at < p_to
  ),
  ac as (
    select a.user_id, a.entity_type et, a.event_type::text ev, a.occurred_at
      from public.activity_logs a where a.occurred_at >= p_from and a.occurred_at < p_to
       and a.entity_type in ('daily_log', 'scanned_form')
  )
  select pe.id, coalesce(nullif(btrim(p.full_name), ''), p.email), p.role::text,
         (select count(*)::int from au where au.actor_id = pe.id and au.et = 'submission_intake' and au.ev = 'registered'),
         (select count(*)::int from au where au.actor_id = pe.id and au.ev = 'details_captured'),
         (select count(*)::int from au where au.actor_id = pe.id and au.ev = 'document_uploaded'),
         (select count(*)::int from au where au.actor_id = pe.id and au.ev in ('document_viewed', 'document_downloaded')),
         (select count(*)::int from au where au.actor_id = pe.id and au.ev = 'task_completed'),
         (select count(*)::int from au where au.actor_id = pe.id and au.ev = 'call_logged'),
         (select count(*)::int from au where au.actor_id = pe.id and au.ev in ('agent_added', 'field_agent_added')),
         (select count(*)::int from ac where ac.user_id = pe.id and ac.et = 'scanned_form' and ac.ev = 'CREATE'),
         exists (select 1 from ac where ac.user_id = pe.id and ac.et = 'daily_log'),
         ((select count(*) from au where au.actor_id = pe.id) + (select count(*) from ac where ac.user_id = pe.id))::int,
         least((select min(au.occurred_at) from au where au.actor_id = pe.id), (select min(ac.occurred_at) from ac where ac.user_id = pe.id)),
         greatest((select max(au.occurred_at) from au where au.actor_id = pe.id), (select max(ac.occurred_at) from ac where ac.user_id = pe.id))
    from people pe join public.profiles p on p.id = pe.id
   order by 13 desc, 2;
$$;
revoke all on function public.staff_activity_counts(timestamptz, timestamptz) from public, anon, authenticated;

create or replace function public.owner_staff_activity_summary(p_from timestamptz default null, p_to timestamptz default null)
returns table (person_id uuid, person_name text, person_role text, files_registered integer, details_captured integer,
               documents_uploaded integer, documents_opened integer, tasks_completed integer, calls_logged integer,
               agents_added integer, forms_scanned integer, daily_log_saved boolean, total_actions integer,
               first_at timestamptz, last_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_from timestamptz := coalesce(p_from, ((now() at time zone 'Africa/Johannesburg')::date)::timestamp at time zone 'Africa/Johannesburg');
  v_to   timestamptz := coalesce(p_to, now() + interval '1 minute');
begin
  perform public.staff_activity_require_owner();
  if v_to <= v_from then raise exception 'The end of the period must be after its start'; end if;
  return query select * from public.staff_activity_counts(v_from, v_to);
end;
$$;
revoke all on function public.owner_staff_activity_summary(timestamptz, timestamptz) from public, anon;
grant execute on function public.owner_staff_activity_summary(timestamptz, timestamptz) to authenticated;

-- 4. "New file registered" notice to the Director, at once ---------------------------------------------------------------
-- A trigger on the staff history, so no registration function changes. A failure to notify never blocks the registration.
create or replace function public.staff_activity_notify_file_registered()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_owner uuid; v_business text; v_who text;
begin
  if new.entity_type::text <> 'submission_intake' or new.event_type::text <> 'registered'
     or coalesce(new.actor_role, 'owner') = 'owner' then
    return new;
  end if;
  begin
    select l.business_name into v_business from public.leads l where l.id = new.entity_id;
    select coalesce(nullif(btrim(p.full_name), ''), p.email) into v_who from public.profiles p where p.id = new.actor_id;
    for v_owner in select p.id from public.profiles p where p.role::text = 'owner' and p.is_active loop
      perform public.staff_notify(v_owner, 'STAFF_FILE_REGISTERED',
        'New file: ' || coalesce(v_business, 'a new business'),
        'Registered by ' || coalesce(v_who, 'a staff member') || ' (' || public.staff_activity_role_label(new.actor_role) || ').',
        '/leads/' || new.entity_id::text,
        jsonb_build_object('lead_id', new.entity_id, 'staff_id', new.actor_id));
    end loop;
  exception when others then
    raise warning 'staff_activity_notify_file_registered: % (%)', sqlerrm, sqlstate;
  end;
  return new;
end;
$$;
revoke all on function public.staff_activity_notify_file_registered() from public, anon, authenticated;

drop trigger if exists staff_audit_events_file_registered_notify on public.staff_audit_events;
create trigger staff_audit_events_file_registered_notify
  after insert on public.staff_audit_events
  for each row execute function public.staff_activity_notify_file_registered();

-- 5. End-of-day summary (17:00 SAST weekdays) ----------------------------------------------------------------------------
create table if not exists public.staff_activity_summaries_sent (
  profile_id   uuid not null references public.profiles(id) on delete cascade,
  summary_date date not null,
  sent_at      timestamptz not null default now(),
  primary key (profile_id, summary_date)
);
alter table public.staff_activity_summaries_sent enable row level security;
revoke all on table public.staff_activity_summaries_sent from public, anon, authenticated;

create or replace function public.send_staff_activity_summaries(p_as_of timestamptz default now())
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_day   date := (coalesce(p_as_of, now()) at time zone 'Africa/Johannesburg')::date;
  v_range tstzrange := tstzrange((v_day::timestamp at time zone 'Africa/Johannesburg'),
                                 ((v_day + 1)::timestamp at time zone 'Africa/Johannesburg'), '[)');
  r record; v_claimed uuid; v_owner uuid; v_parts text[]; v_body text; v_first text; v_count integer := 0;
begin
  if extract(isodow from v_day) in (6, 7) then return 0; end if;
  if exists (select 1 from public.business_holidays h where h.holiday_date = v_day) then return 0; end if;

  for r in
    select c.* from public.staff_activity_counts(lower(v_range), upper(v_range)) c
      join public.staff_access s on s.profile_id = c.person_id and s.access_enabled
     order by c.person_name
  loop
    v_claimed := null;
    insert into public.staff_activity_summaries_sent (profile_id, summary_date) values (r.person_id, v_day)
    on conflict (profile_id, summary_date) do nothing
    returning profile_id into v_claimed;
    continue when v_claimed is null;

    v_parts := array_remove(array[
      case when r.files_registered > 0 then r.files_registered || ' file' || case when r.files_registered = 1 then '' else 's' end || ' registered' end,
      case when r.documents_uploaded > 0 then r.documents_uploaded || ' document' || case when r.documents_uploaded = 1 then '' else 's' end || ' uploaded' end,
      case when r.documents_opened > 0 then r.documents_opened || ' document' || case when r.documents_opened = 1 then '' else 's' end || ' opened' end,
      case when r.tasks_completed > 0 then r.tasks_completed || ' task' || case when r.tasks_completed = 1 then '' else 's' end || ' completed' end,
      case when r.calls_logged > 0 then r.calls_logged || ' call' || case when r.calls_logged = 1 then '' else 's' end || ' logged' end,
      case when r.agents_added > 0 then r.agents_added || ' agent' || case when r.agents_added = 1 then '' else 's' end || ' added' end,
      case when r.forms_scanned > 0 then r.forms_scanned || ' form' || case when r.forms_scanned = 1 then '' else 's' end || ' scanned' end,
      case when r.daily_log_saved then 'daily log written' end], null);
    v_body := case when cardinality(v_parts) = 0 then 'Nothing was recorded in the CRM today.'
                   else array_to_string(v_parts, ', ') || '.' end;
    v_first := coalesce(nullif(split_part(btrim(r.person_name), ' ', 1), ''), r.person_name);

    for v_owner in select p.id from public.profiles p where p.role::text = 'owner' and p.is_active loop
      perform public.staff_notify(v_owner, 'STAFF_DAILY_SUMMARY',
        v_first || ' today (' || public.staff_activity_role_label(r.person_role) || ')', v_body,
        '/staff-activity?person=' || r.person_id::text || '&day=' || v_day::text,
        jsonb_build_object('staff_id', r.person_id, 'day', v_day, 'total_actions', r.total_actions));
    end loop;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;
revoke all on function public.send_staff_activity_summaries(timestamptz) from public, anon, authenticated;
