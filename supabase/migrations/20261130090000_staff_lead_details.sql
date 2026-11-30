-- Sales Coordinator full lead form (owner, 30 Nov 2026): "can the form Koketso has be like the owner's form so she can
-- fill in all the information and submit all documents requested".
--
-- staff_register_intake (unchanged, same signature) still creates the file: business, contact, CIPC, funding type,
-- amount, attribution claim, duplicate flags. This adds ONE function that writes the rest of the owner's lead form onto
-- a lead that came in through the staff intake: entity type, industry / sub-industry, website, sector notes, trading
-- history, employees, turnover, contact role + SA ID number, addresses, region, funding purposes + timeline, existing
-- debt, security, follow-up date and notes.
--
-- Rules:
--   * Who: the Director, the Sales Coordinator (the Administrator acts as Coordinator, as everywhere in the intake) and
--     the Switchboard, through intake_require_actor. Switchboard may only complete files she registered herself.
--   * Which lead: one with a live (not archived) submission intake that is not yet qualified. Qualified files belong to
--     the Director's deal flow and are corrected there (or through correct_captured_details).
--   * Only the keys present in p_details are written; a missing key leaves the column as it is, so the form can be
--     saved again (or completed later) without wiping anything.
--   * Validated here, never trusted from the browser: enum values, the sub-industry belongs to the industry, the SA ID
--     number passes the Luhn check (public.sa_id_normalise), money is numeric(14,2) and not negative, sensible lengths.
--   * Audit: staff_audit_write lists WHICH fields were filled (never their values, POPIA). The existing log_activity
--     trigger on public.leads records the UPDATE in activity_logs.
-- No table, column or policy is changed.

create or replace function public.staff_set_lead_details(p_lead_id uuid, p_details jsonb)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid     uuid := (select auth.uid());
  v_role    text;
  v_intake  public.submission_intakes;
  v_lead    public.leads;
  d         jsonb := coalesce(p_details, '{}'::jsonb);
  k         text;
  v_allowed text[] := array['entity_type', 'industry_id', 'sub_industry_id', 'sector_notes', 'website',
                              'trading_history_months', 'employee_range', 'monthly_turnover_range', 'annual_turnover',
                              'contact_role', 'contact_id_number', 'physical_address', 'registered_address', 'region',
                              'funding_purpose', 'funding_timeline', 'has_existing_debt', 'existing_debt_details',
                              'security_available', 'follow_up_date', 'initial_notes'];
  v_txt     text;
  v_entity  public.lead_entity_type;
  v_emp     public.lead_employee_range;
  v_turn    public.lead_turnover_range;
  v_time    public.lead_funding_timeline;
  v_ind     uuid;
  v_sub     uuid;
  v_months  integer;
  v_annual  numeric(14,2);
  v_idnum   text;
  v_purpose jsonb;
  v_secure  jsonb;
  v_debt    boolean;
  v_debtd   jsonb;
  v_follow  date;
  v_id      uuid;
begin
  v_role := public.intake_require_actor(array['owner', 'coordinator', 'switchboard']);
  if p_lead_id is null then raise exception 'Choose the file to complete'; end if;
  if jsonb_typeof(d) <> 'object' then raise exception 'The lead details must be a set of fields'; end if;
  for k in select jsonb_object_keys(d) loop
    if not (k = any (v_allowed)) then raise exception 'Unknown lead detail: %', k; end if;
  end loop;

  select * into v_intake from public.submission_intakes si where si.lead_id = p_lead_id;
  if not found then raise exception 'Submission not found'; end if;
  if v_intake.archived_at is not null then raise exception 'This submission is archived'; end if;
  if v_role = 'switchboard' and v_intake.created_by is distinct from v_uid then
    raise exception 'You can only complete files you registered' using errcode = '42501';
  end if;
  select * into v_lead from public.leads l where l.id = p_lead_id for update;
  if not found then raise exception 'Lead not found'; end if;
  if v_lead.qualification_stage not in ('new_lead', 'under_qualification') then
    raise exception 'This file has already been qualified. Ask the Director to change it.';
  end if;

  -- Enums (a bad value raises a readable error instead of a cast failure).
  if d ? 'entity_type' and nullif(btrim(d ->> 'entity_type'), '') is not null then
    begin v_entity := (d ->> 'entity_type')::public.lead_entity_type;
    exception when invalid_text_representation then raise exception 'Choose a valid entity type'; end;
  end if;
  if d ? 'employee_range' and nullif(btrim(d ->> 'employee_range'), '') is not null then
    begin v_emp := (d ->> 'employee_range')::public.lead_employee_range;
    exception when invalid_text_representation then raise exception 'Choose a valid number of employees'; end;
  end if;
  if d ? 'monthly_turnover_range' and nullif(btrim(d ->> 'monthly_turnover_range'), '') is not null then
    begin v_turn := (d ->> 'monthly_turnover_range')::public.lead_turnover_range;
    exception when invalid_text_representation then raise exception 'Choose a valid monthly turnover'; end;
  end if;
  if d ? 'funding_timeline' and nullif(btrim(d ->> 'funding_timeline'), '') is not null then
    begin v_time := (d ->> 'funding_timeline')::public.lead_funding_timeline;
    exception when invalid_text_representation then raise exception 'Choose a valid funding timeline'; end;
  end if;

  -- Industry + sub-industry (the sub-industry must belong to the industry that will be stored).
  if d ? 'industry_id' and nullif(btrim(d ->> 'industry_id'), '') is not null then
    begin v_ind := (d ->> 'industry_id')::uuid;
    exception when invalid_text_representation then raise exception 'Choose a valid industry'; end;
    if not exists (select 1 from public.industries i where i.id = v_ind) then raise exception 'Choose a valid industry'; end if;
  end if;
  if d ? 'sub_industry_id' and nullif(btrim(d ->> 'sub_industry_id'), '') is not null then
    begin v_sub := (d ->> 'sub_industry_id')::uuid;
    exception when invalid_text_representation then raise exception 'Choose a valid sub-industry'; end;
    if not exists (select 1 from public.sub_industries s
                    where s.id = v_sub
                      and s.industry_id = case when d ? 'industry_id' then v_ind else v_lead.industry_id end) then
      raise exception 'The sub-industry does not belong to the chosen industry';
    end if;
  end if;
  if d ? 'industry_id' and v_ind is distinct from v_lead.industry_id and not (d ? 'sub_industry_id') then
    v_sub := null;  -- a new industry clears an old sub-industry
    d := d || jsonb_build_object('sub_industry_id', null);
  end if;

  -- Numbers.
  if d ? 'trading_history_months' and nullif(btrim(d ->> 'trading_history_months'), '') is not null then
    begin v_months := (d ->> 'trading_history_months')::integer;
    exception when invalid_text_representation or numeric_value_out_of_range then
      raise exception 'Trading history must be a whole number of months'; end;
    if v_months < 0 or v_months > 1200 then raise exception 'Trading history must be between 0 and 1200 months'; end if;
  end if;
  if d ? 'annual_turnover' and nullif(btrim(d ->> 'annual_turnover'), '') is not null then
    begin v_annual := round((d ->> 'annual_turnover')::numeric, 2);
    exception when invalid_text_representation or numeric_value_out_of_range then
      raise exception 'Annual turnover must be an amount in rand'; end;
    if v_annual < 0 then raise exception 'Annual turnover cannot be negative'; end if;
  end if;

  -- SA ID number: 13 digits with a valid check digit (stored as the digits only).
  if d ? 'contact_id_number' and nullif(btrim(d ->> 'contact_id_number'), '') is not null then
    v_idnum := public.sa_id_normalise(d ->> 'contact_id_number');
    if v_idnum is null then raise exception 'The ID number is not a valid South African ID number. Check the digits.'; end if;
  end if;

  -- Purposes and security: lists of short codes.
  if d ? 'funding_purpose' then
    v_purpose := coalesce(d -> 'funding_purpose', '[]'::jsonb);
    if jsonb_typeof(v_purpose) = 'null' then v_purpose := '[]'::jsonb; end if;
    if jsonb_typeof(v_purpose) <> 'array' or jsonb_array_length(v_purpose) > 20
       or exists (select 1 from jsonb_array_elements(v_purpose) e
                   where jsonb_typeof(e) <> 'string' or (e #>> '{}') !~ '^[a-z0-9_]{1,40}$') then
      raise exception 'Choose the funding purposes from the list';
    end if;
  end if;
  if d ? 'security_available' then
    v_secure := coalesce(d -> 'security_available', '[]'::jsonb);
    if jsonb_typeof(v_secure) = 'null' then v_secure := '[]'::jsonb; end if;
    if jsonb_typeof(v_secure) <> 'array' or jsonb_array_length(v_secure) > 20
       or exists (select 1 from jsonb_array_elements(v_secure) e
                   where jsonb_typeof(e) <> 'string' or (e #>> '{}') !~ '^[a-z0-9_]{1,40}$') then
      raise exception 'Choose the security from the list';
    end if;
  end if;

  -- Existing debt: a yes/no plus an optional note ({"notes": "..."}, the owner form's shape).
  if d ? 'has_existing_debt' then
    if jsonb_typeof(d -> 'has_existing_debt') <> 'boolean' then raise exception 'Say whether the business has existing debt'; end if;
    v_debt := (d ->> 'has_existing_debt')::boolean;
  end if;
  if d ? 'existing_debt_details' then
    v_txt := nullif(btrim(coalesce(d #>> '{existing_debt_details,notes}', '')), '');
    if v_txt is not null and length(v_txt) > 1000 then raise exception 'Keep the debt details under 1000 characters'; end if;
    v_debtd := case when v_txt is null then null else jsonb_build_object('notes', v_txt) end;
  end if;
  if (d ? 'has_existing_debt' or d ? 'existing_debt_details')
     and not coalesce(case when d ? 'has_existing_debt' then v_debt else v_lead.has_existing_debt end, false) then
    v_debtd := null;  -- no debt, no debt details
    d := d || jsonb_build_object('existing_debt_details', null);
  end if;

  -- Follow-up date.
  if d ? 'follow_up_date' and nullif(btrim(d ->> 'follow_up_date'), '') is not null then
    begin v_follow := (d ->> 'follow_up_date')::date;
    exception when invalid_datetime_format or datetime_field_overflow then raise exception 'Choose a valid follow-up date'; end;
  end if;

  -- Text lengths.
  if length(coalesce(d ->> 'sector_notes', '')) > 1000 then raise exception 'Keep the sector notes under 1000 characters'; end if;
  if length(coalesce(d ->> 'website', '')) > 200 then raise exception 'Keep the website under 200 characters'; end if;
  if length(coalesce(d ->> 'contact_role', '')) > 120 then raise exception 'Keep the contact role under 120 characters'; end if;
  if length(coalesce(d ->> 'physical_address', '')) > 500 then raise exception 'Keep the physical address under 500 characters'; end if;
  if length(coalesce(d ->> 'registered_address', '')) > 500 then raise exception 'Keep the registered address under 500 characters'; end if;
  if length(coalesce(d ->> 'region', '')) > 120 then raise exception 'Keep the region under 120 characters'; end if;
  if length(coalesce(d ->> 'initial_notes', '')) > 2000 then raise exception 'Keep the notes under 2000 characters'; end if;

  update public.leads l set
    entity_type            = case when d ? 'entity_type' then v_entity else l.entity_type end,
    industry_id            = case when d ? 'industry_id' then v_ind else l.industry_id end,
    sub_industry_id        = case when d ? 'sub_industry_id' then v_sub else l.sub_industry_id end,
    sector_notes           = case when d ? 'sector_notes' then nullif(btrim(d ->> 'sector_notes'), '') else l.sector_notes end,
    website                = case when d ? 'website' then nullif(btrim(d ->> 'website'), '') else l.website end,
    trading_history_months = case when d ? 'trading_history_months' then v_months else l.trading_history_months end,
    employee_range         = case when d ? 'employee_range' then v_emp else l.employee_range end,
    monthly_turnover_range = case when d ? 'monthly_turnover_range' then v_turn else l.monthly_turnover_range end,
    annual_turnover        = case when d ? 'annual_turnover' then v_annual else l.annual_turnover end,
    contact_role           = case when d ? 'contact_role' then nullif(btrim(d ->> 'contact_role'), '') else l.contact_role end,
    contact_id_number      = case when d ? 'contact_id_number' then v_idnum else l.contact_id_number end,
    physical_address       = case when d ? 'physical_address' then nullif(btrim(d ->> 'physical_address'), '') else l.physical_address end,
    registered_address     = case when d ? 'registered_address' then nullif(btrim(d ->> 'registered_address'), '') else l.registered_address end,
    region                 = case when d ? 'region' then nullif(btrim(d ->> 'region'), '') else l.region end,
    funding_purpose        = case when d ? 'funding_purpose' then v_purpose else l.funding_purpose end,
    funding_timeline       = case when d ? 'funding_timeline' then v_time else l.funding_timeline end,
    has_existing_debt      = case when d ? 'has_existing_debt' then v_debt else l.has_existing_debt end,
    existing_debt_details  = case when d ? 'existing_debt_details' then v_debtd else l.existing_debt_details end,
    security_available     = case when d ? 'security_available' then v_secure else l.security_available end,
    follow_up_date         = case when d ? 'follow_up_date' then v_follow else l.follow_up_date end,
    initial_notes          = case when d ? 'initial_notes' then nullif(btrim(d ->> 'initial_notes'), '') else l.initial_notes end
  where l.id = p_lead_id
  returning l.id into v_id;
  if v_id is null then raise exception 'The lead details were not saved'; end if;

  perform public.staff_audit_write('submission_intake', p_lead_id, 'details_captured', null,
    jsonb_build_object('fields', (select coalesce(jsonb_agg(x order by x), '[]'::jsonb) from jsonb_object_keys(d) x)));
  return v_id;
end;
$$;
revoke all on function public.staff_set_lead_details(uuid, jsonb) from public, anon;
grant execute on function public.staff_set_lead_details(uuid, jsonb) to authenticated;
