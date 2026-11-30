import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

// Sales Coordinator full lead form (owner, 30 Nov 2026). Runs 20261130090000_staff_lead_details.sql against an isolated
// PostgreSQL (PGlite) on a minimal stand-in schema, switching real database roles with auth.uid() claims. It proves the
// Sales Coordinator (and the Administrator acting as Coordinator, the Director and the Switchboard on her own files)
// can write the rest of the owner's lead form onto a staff-registered file; that partners, agents, other staff and a
// switched-off coordinator are refused; that bad values are refused server-side; that absent keys leave columns alone;
// and that the audit lists field names only. It does NOT prove the live schema or the screens.
const { PGlite } = await import(process.env.FNC_PGLITE_MODULE || '@electric-sql/pglite');

const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const U = { owner: id(1), coord: id(2), coordOff: id(3), switchboard: id(4), hr: id(5), partner: id(6), contractor: id(7), admin: id(8) };
const LEAD = id(101), LEAD_SW = id(102), LEAD_ARCH = id(103), LEAD_QUAL = id(104), LEAD_NOINTAKE = id(105);
const IND = id(201), IND2 = id(202), SUB = id(301), SUB_OTHER = id(302);
const VALID_ID = '8001015009087';
const mig = async (name) => readFile(new URL(`../../supabase/migrations/${name}`, import.meta.url), 'utf8');

test('Sales Coordinator completes the full lead form on a staff-registered file', async () => {
  const db = new PGlite();
  const q = async (sql, args = []) => (await db.query(sql, args)).rows;
  const one = async (sql, args = []) => (await q(sql, args)).at(0);
  const as = async (uid) => {
    await db.exec('reset role;');
    if (uid) await db.exec(`select set_config('request.jwt.claim.sub','${uid}',false); set role authenticated;`);
  };
  const save = (lead, details) => one('select public.staff_set_lead_details($1, $2::jsonb) as id', [lead, JSON.stringify(details)]);
  const rejects = async (fn, pattern) => assert.rejects(fn, (e) => { assert.match(e.message, pattern); return true; });
  try {
    await db.exec([
      'create role anon; create role authenticated; create schema auth;',
      "create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;",
      "create type public.user_role as enum ('owner','partner','contractor','client','lead_referrer','switchboard','coordinator','administrator','hr','field_supervisor','field_consultant');",
      "create type public.lead_entity_type as enum ('pty_ltd','cc','sole_prop','trust','partnership','ngo','other');",
      "create type public.lead_employee_range as enum ('1-5','6-20','21-50','51-200','200+');",
      "create type public.lead_turnover_range as enum ('<50k','50-100k','100-250k','250-500k','500k-1m','1-2.5m','2.5-5m','5m+');",
      "create type public.lead_funding_timeline as enum ('urgent_7d','30d','90d','flexible');",
      "create type public.lead_qualification_stage as enum ('new_lead','under_qualification','qualified','not_qualified');",
      'create table public.profiles(id uuid primary key, role public.user_role not null, is_active boolean not null default true);',
      'create table public.staff_access(profile_id uuid primary key, staff_role public.user_role not null, access_enabled boolean not null default true);',
      "create function public.is_owner() returns boolean language sql stable security definer set search_path='' as $$ select coalesce((select role = 'owner' from public.profiles where id = auth.uid()), false) $$;",
      `create function public.staff_role_of() returns text language sql stable security definer set search_path='' as $$
         select p.role::text from public.profiles p join public.staff_access s on s.profile_id = p.id and s.staff_role = p.role
          where p.id = (select auth.uid()) and p.is_active and s.access_enabled
            and p.role::text in ('switchboard','coordinator','administrator','hr','field_supervisor','field_consultant') $$;`,
      "create function public.staff_actor_role() returns text language sql stable security definer set search_path='' as $$ select coalesce(public.staff_role_of(), case when public.is_owner() then 'owner' end) $$;",
      // Copied from live.
      `create function public.intake_require_actor(p_allowed text[]) returns text language plpgsql stable security definer set search_path='' as $$
         declare v_role text := public.staff_actor_role();
         begin
           if v_role = 'administrator' and not ('administrator' = any (p_allowed)) and 'coordinator' = any (p_allowed) then return 'coordinator'; end if;
           if v_role is null or not (v_role = any (p_allowed)) then raise exception 'You do not have permission for this action' using errcode = '42501'; end if;
           return v_role;
         end $$;`,
      'create table public.staff_audit_events(id bigint generated always as identity primary key, entity_type text, entity_id uuid, event_type text, actor_id uuid, actor_role text, reason text, detail jsonb);',
      `create function public.staff_audit_write(p_entity_type text, p_entity_id uuid, p_event_type text, p_reason text default null, p_detail jsonb default '{}'::jsonb)
         returns bigint language plpgsql security definer set search_path='' as $$ declare v bigint; begin
         insert into public.staff_audit_events(entity_type, entity_id, event_type, actor_id, actor_role, reason, detail)
         values (p_entity_type, p_entity_id, p_event_type, (select auth.uid()), public.staff_actor_role(), p_reason, p_detail) returning id into v; return v; end $$;`,
      // Copied from 20261102120000_sa_id_duplicates.sql.
      `create function public.sa_id_normalise(p_raw text) returns text language plpgsql immutable set search_path='' as $$
         declare v text := regexp_replace(coalesce(p_raw, ''), '[^0-9]', '', 'g'); v_sum integer := 0; n integer; i integer;
         begin
           if length(v) <> 13 then return null; end if;
           for i in 1..13 loop
             n := substr(v, i, 1)::integer;
             if (13 - i) % 2 = 1 then n := n * 2; if n > 9 then n := n - 9; end if; end if;
             v_sum := v_sum + n;
           end loop;
           if v_sum % 10 <> 0 then return null; end if;
           return v;
         end $$;`,
      'create table public.industries(id uuid primary key, name text);',
      'create table public.sub_industries(id uuid primary key, industry_id uuid not null, name text);',
      `create table public.leads(id uuid primary key, business_name text not null, contact_name text not null default 'x',
         entity_type public.lead_entity_type, industry_id uuid, sub_industry_id uuid, sector_notes text, website text,
         trading_history_months integer, employee_range public.lead_employee_range, monthly_turnover_range public.lead_turnover_range,
         annual_turnover numeric, contact_role text, contact_id_number text, physical_address text, registered_address text,
         region text, funding_amount numeric, funding_purpose jsonb not null default '[]', funding_timeline public.lead_funding_timeline,
         has_existing_debt boolean not null default false, existing_debt_details jsonb, security_available jsonb not null default '[]',
         initial_notes text, follow_up_date date, qualification_stage public.lead_qualification_stage not null default 'new_lead');`,
      'create table public.submission_intakes(lead_id uuid primary key, created_by uuid, archived_at timestamptz);',
      'alter table public.leads enable row level security;',
      'grant usage on schema public, auth to authenticated;',
    ].join('\n'));
    await db.exec(await mig('20261130090000_staff_lead_details.sql'));

    for (const [uid, role, enabled] of [[U.owner, 'owner'], [U.coord, 'coordinator', true], [U.coordOff, 'coordinator', false],
      [U.switchboard, 'switchboard', true], [U.hr, 'hr', true], [U.partner, 'partner'], [U.contractor, 'contractor'], [U.admin, 'administrator', true]]) {
      await q('insert into public.profiles(id, role) values ($1, $2)', [uid, role]);
      if (enabled !== undefined) await q('insert into public.staff_access(profile_id, staff_role, access_enabled) values ($1, $2, $3)', [uid, role, enabled]);
    }
    await db.exec(`insert into public.industries values ('${IND}', 'Agriculture'), ('${IND2}', 'Mining');
      insert into public.sub_industries values ('${SUB}', '${IND}', 'Crops'), ('${SUB_OTHER}', '${IND2}', 'Coal');`);
    for (const [lead, by, arch, stage] of [[LEAD, U.coord, null, 'new_lead'], [LEAD_SW, U.switchboard, null, 'new_lead'],
      [LEAD_ARCH, U.coord, 'now()', 'new_lead'], [LEAD_QUAL, U.coord, null, 'qualified']]) {
      await q(`insert into public.leads(id, business_name, qualification_stage, website, region) values ($1, 'Biz', $2, 'keep.example', 'Limpopo')`, [lead, stage]);
      await q(`insert into public.submission_intakes(lead_id, created_by, archived_at) values ($1, $2, ${arch ?? 'null'})`, [lead, by]);
    }
    await q(`insert into public.leads(id, business_name) values ($1, 'No intake')`, [LEAD_NOINTAKE]);

    // --- the Sales Coordinator fills in everything ---
    await as(U.coord);
    const full = {
      entity_type: 'pty_ltd', industry_id: IND, sub_industry_id: SUB, sector_notes: ' maize ', trading_history_months: '36',
      employee_range: '6-20', monthly_turnover_range: '250-500k', annual_turnover: '4500000.456', contact_role: 'Director',
      contact_id_number: '800101 5009 087', physical_address: '1 Main Rd', registered_address: '2 Main Rd', region: 'Gauteng',
      funding_purpose: ['stock', 'working_capital'], funding_timeline: '30d', has_existing_debt: true,
      existing_debt_details: { notes: 'Vehicle finance' }, security_available: ['vehicles'], follow_up_date: '2026-12-05',
      initial_notes: 'Wants to start in January',
    };
    assert.equal((await save(LEAD, full)).id, LEAD);
    await as(null);
    const row = await one('select * from public.leads where id = $1', [LEAD]);
    assert.equal(row.entity_type, 'pty_ltd');
    assert.equal(row.sub_industry_id, SUB);
    assert.equal(row.sector_notes, 'maize');
    assert.equal(row.trading_history_months, 36);
    assert.equal(Number(row.annual_turnover), 4500000.46, 'money rounds to cents');
    assert.equal(row.contact_id_number, VALID_ID, 'ID stored as its 13 digits');
    assert.deepEqual(row.funding_purpose, ['stock', 'working_capital']);
    assert.deepEqual(row.existing_debt_details, { notes: 'Vehicle finance' });
    assert.equal(row.website, 'keep.example', 'a key that was not sent is left alone');
    assert.equal(row.region, 'Gauteng');
    const audit = await one(`select actor_role, detail from public.staff_audit_events where event_type = 'details_captured' and entity_id = $1`, [LEAD]);
    assert.equal(audit.actor_role, 'coordinator');
    assert.ok(audit.detail.fields.includes('contact_id_number'));
    assert.ok(!JSON.stringify(audit.detail).includes(VALID_ID), 'the audit never carries the values');

    // Partial save: no debt clears the debt note; a new industry clears the old sub-industry.
    await as(U.coord);
    await save(LEAD, { has_existing_debt: false, industry_id: IND2 });
    await as(null);
    const row2 = await one('select has_existing_debt, existing_debt_details, industry_id, sub_industry_id, region from public.leads where id = $1', [LEAD]);
    assert.equal(row2.has_existing_debt, false);
    assert.equal(row2.existing_debt_details, null);
    assert.equal(row2.industry_id, IND2);
    assert.equal(row2.sub_industry_id, null);
    assert.equal(row2.region, 'Gauteng');

    // --- validation (server-side) ---
    await as(U.coord);
    await rejects(() => save(LEAD, { contact_id_number: '8001015009088' }), /not a valid South African ID/);
    await rejects(() => save(LEAD, { entity_type: 'plc' }), /valid entity type/);
    await rejects(() => save(LEAD, { employee_range: '1000' }), /valid number of employees/);
    await rejects(() => save(LEAD, { industry_id: IND, sub_industry_id: SUB_OTHER }), /does not belong/);
    await rejects(() => save(LEAD, { annual_turnover: '-5' }), /cannot be negative/);
    await rejects(() => save(LEAD, { annual_turnover: 'lots' }), /amount in rand/);
    await rejects(() => save(LEAD, { trading_history_months: '2000' }), /between 0 and 1200/);
    await rejects(() => save(LEAD, { funding_purpose: ['DROP TABLE'] }), /funding purposes/);
    await rejects(() => save(LEAD, { follow_up_date: 'soon' }), /valid follow-up date/);
    await rejects(() => save(LEAD, { initial_notes: 'x'.repeat(2001) }), /under 2000/);
    await rejects(() => save(LEAD, { referral_partner_id: id(9) }), /Unknown lead detail/);
    await rejects(() => save(LEAD, { qualification_stage: 'qualified' }), /Unknown lead detail/);
    await rejects(() => save(LEAD_ARCH, { region: 'x' }), /archived/);
    await rejects(() => save(LEAD_QUAL, { region: 'x' }), /already been qualified/);
    await rejects(() => save(LEAD_NOINTAKE, { region: 'x' }), /Submission not found/);

    // --- who ---
    await as(U.admin);
    assert.equal((await save(LEAD, { region: 'Limpopo' })).id, LEAD, 'the Administrator acts as Coordinator');
    await as(U.owner);
    assert.equal((await save(LEAD_SW, { region: 'North West' })).id, LEAD_SW);
    await as(U.switchboard);
    assert.equal((await save(LEAD_SW, { region: 'Mpumalanga' })).id, LEAD_SW, 'switchboard completes her own file');
    await rejects(() => save(LEAD, { region: 'x' }), /only complete files you registered/);
    for (const uid of [U.partner, U.contractor, U.hr, U.coordOff]) {
      await as(uid);
      await rejects(() => save(LEAD, { region: 'x' }), /permission/);
    }
    await as(null);
    await rejects(() => save(LEAD, { region: 'x' }), /permission/);
    await as(null);
    assert.equal((await one('select region from public.leads where id = $1', [LEAD])).region, 'Limpopo');
  } finally {
    await db.close();
  }
});
