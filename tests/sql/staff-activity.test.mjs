import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

// Staff activity record (owner, 1 Dec 2026). Runs 20261201091000_staff_activity.sql against an isolated PostgreSQL
// (PGlite) on a minimal stand-in schema. It proves: only the Director reads the feed and the per-person summary; the feed
// merges staff_audit_events and activity_logs into one time-ordered list with the business name resolved; a file
// registration written to both tables appears once; daily-log saves collapse to one row per person per day and never
// carry the log's text; document rows never carry anything outside the whitelist; a staff-registered file notifies the
// Director at once (the Director's own registrations do not); the 17:00 summary sends one notice per staff member per
// day and a rerun sends nothing; weekends send nothing. It does NOT prove the live schema or the screens.
const { PGlite } = await import(process.env.FNC_PGLITE_MODULE || '@electric-sql/pglite');

const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const U = { owner: id(1), coord: id(2), switchboard: id(3), partner: id(4), off: id(5) };
const LEAD = id(101), LEAD2 = id(102), CLIENT = id(201), DOC = id(301), TASK = id(401);
const mig = async (name) => readFile(new URL(`../../supabase/migrations/${name}`, import.meta.url), 'utf8');

test('Director sees one merged, safe record of what staff did', async () => {
  const db = new PGlite();
  const q = async (sql, args = []) => (await db.query(sql, args)).rows;
  const one = async (sql, args = []) => (await q(sql, args)).at(0);
  const as = async (uid) => {
    await db.exec('reset role;');
    if (uid) await db.exec(`select set_config('request.jwt.claim.sub','${uid}',false); set role authenticated;`);
  };
  const rejects = async (fn, pattern) => assert.rejects(fn, (e) => { assert.match(e.message, pattern); return true; });
  try {
    await db.exec([
      'create role anon; create role authenticated; create schema auth;',
      "create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;",
      "create type public.user_role as enum ('owner','partner','contractor','client','lead_referrer','switchboard','coordinator','administrator','hr','field_supervisor','field_consultant');",
      "create type public.activity_event_type as enum ('CREATE','UPDATE','DELETE','PERMISSION_CHANGE');",
      "create type public.notification_event_type as enum ('LEAD_CREATED');",
      'create table public.profiles(id uuid primary key, role public.user_role not null, full_name text, email text, is_active boolean not null default true);',
      'create table public.staff_access(profile_id uuid primary key, staff_role public.user_role not null, access_enabled boolean not null default true);',
      "create function public.is_owner() returns boolean language sql stable security definer set search_path='' as $$ select coalesce((select role = 'owner' from public.profiles where id = auth.uid()), false) $$;",
      'create table public.staff_audit_events(id bigint generated always as identity primary key, occurred_at timestamptz not null default now(), entity_type text, entity_id uuid, event_type text, actor_id uuid, actor_role text, reason text, detail jsonb);',
      'create table public.activity_logs(id bigint generated always as identity primary key, occurred_at timestamptz not null default now(), user_id uuid, entity_type text, event_type public.activity_event_type, entity_id uuid, description text);',
      'create table public.leads(id uuid primary key, business_name text);',
      'create table public.clients(id uuid primary key, business_name text);',
      'create table public.documents(id uuid primary key, lead_id uuid, client_id uuid, document_type text, period_start date, storage_path text);',
      'create table public.staff_tasks(id uuid primary key, title text, lead_id uuid, client_id uuid);',
      'create table public.answer_desk_items(id uuid primary key, topic text, lead_id uuid);',
      'create table public.staff_escalations(id uuid primary key, title text, lead_id uuid);',
      'create table public.staff_notices(id uuid primary key, title text);',
      'create table public.owner_calendar_events(id uuid primary key, title text);',
      'create table public.scanned_forms(id uuid primary key, client_id uuid, form_code text);',
      'create table public.business_holidays(holiday_date date primary key);',
      'create table public.notifications(id bigint generated always as identity primary key, user_id uuid, event_type public.notification_event_type, title text, body_text text, link_url text, data jsonb);',
      `create function public.staff_notify(p_user uuid, p_event public.notification_event_type, p_title text, p_body text, p_link text, p_data jsonb)
         returns void language sql security definer set search_path='' as $$
         insert into public.notifications(user_id, event_type, title, body_text, link_url, data) values (p_user, p_event, p_title, p_body, p_link, p_data) $$;`,
    ].join('\n'));
    // The enum migration runs as written (outside a transaction, like apply_migration).
    await db.exec(await mig('20261201090000_staff_activity_enum.sql'));
    await db.exec(await mig('20261201091000_staff_activity.sql'));
    await db.exec('grant usage on schema public to authenticated; grant select on all tables in schema public to authenticated;');

    await db.exec(`
      insert into public.profiles(id, role, full_name, email) values
        ('${U.owner}','owner','Thapelo Director','o@x'), ('${U.coord}','coordinator','Koketso Coordinator','k@x'),
        ('${U.switchboard}','switchboard','Sam Switch','s@x'), ('${U.partner}','partner','Pat Partner','p@x'),
        ('${U.off}','coordinator','Quiet Person','q@x');
      insert into public.staff_access(profile_id, staff_role, access_enabled) values
        ('${U.coord}','coordinator',true), ('${U.switchboard}','switchboard',true), ('${U.off}','coordinator',true);
      insert into public.leads values ('${LEAD}','MARRYESTER'), ('${LEAD2}','VBL AFRICA');
      insert into public.clients values ('${CLIENT}','OKWENDALO MINING');
      insert into public.documents values ('${DOC}', '${LEAD2}', null, 'bank_statement', '2026-10-01', 'leads/secret/path.pdf');
      insert into public.staff_tasks values ('${TASK}', 'Call Mr Yasin', null, '${CLIENT}');
    `);

    // Today 09:00 SAST = 07:00 UTC. All test rows sit inside "today" in Johannesburg.
    const day = await one("select ((now() at time zone 'Africa/Johannesburg')::date) as d");
    const at = (hhmm) => `('${day.d.toISOString().slice(0, 10)} ${hhmm}'::timestamp at time zone 'Africa/Johannesburg')`;

    // Koketso registers a file (both tables, 1 s apart), uploads a bank statement, completes a task, saves her daily log twice.
    await db.exec(`
      insert into public.staff_audit_events(occurred_at, entity_type, entity_id, event_type, actor_id, actor_role, detail)
        values (${at('09:00:00')}, 'submission_intake', '${LEAD}', 'registered', '${U.coord}', 'coordinator', '{"channel":"inhouse","id_number":"8001015009087"}');
      insert into public.activity_logs(occurred_at, user_id, entity_type, event_type, entity_id, description)
        values (${at('09:00:01')}, '${U.coord}', 'lead', 'CREATE', '${LEAD}', 'Lead created');
      insert into public.staff_audit_events(occurred_at, entity_type, entity_id, event_type, actor_id, actor_role, detail)
        values (${at('09:10:00')}, 'document', '${DOC}', 'document_uploaded', '${U.coord}', 'coordinator',
                '{"kind":"lead","entity_id":"${LEAD2}","document_type":"bank_statement","period_start":"2026-10-01","bank_account":"123456789"}');
      insert into public.staff_audit_events(occurred_at, entity_type, entity_id, event_type, actor_id, actor_role, reason)
        values (${at('09:20:00')}, 'staff_task', '${TASK}', 'task_completed', '${U.coord}', 'coordinator', 'He will email the statements');
      insert into public.activity_logs(occurred_at, user_id, entity_type, event_type, entity_id, description) values
        (${at('16:00:00')}, '${U.coord}', 'daily_log', 'CREATE', null, 'Private daily log text A'),
        (${at('16:30:00')}, '${U.coord}', 'daily_log', 'UPDATE', null, 'Private daily log text B');
      -- The Director's own registration: no notice, and not in the "everyone" feed.
      insert into public.staff_audit_events(occurred_at, entity_type, entity_id, event_type, actor_id, actor_role)
        values (${at('09:30:00')}, 'submission_intake', '${LEAD2}', 'registered', '${U.owner}', 'owner');
    `);

    // Who may read.
    for (const who of [U.coord, U.switchboard, U.partner]) {
      await as(who);
      await rejects(() => q('select * from public.owner_staff_activity()'), /Only the Director/);
      await rejects(() => q('select * from public.owner_staff_activity_summary()'), /Only the Director/);
    }
    await as(null);
    await as(U.owner);
    const feed = await q(`select * from public.owner_staff_activity(null, ${at('00:00:00')}, ${at('23:59:59')})`);
    await as(null);

    // Merged, ordered newest first, owner's own rows left out of "everyone".
    assert.deepEqual(feed.map((r) => r.event_type), ['SAVED', 'task_completed', 'document_uploaded', 'registered']);
    assert.ok(feed.every((r) => r.person_id === U.coord));
    const reg = feed.find((r) => r.event_type === 'registered');
    assert.equal(reg.subject_name, 'MARRYESTER');
    assert.equal(reg.extra.channel, 'inhouse');
    assert.equal(feed.filter((r) => r.entity_id === LEAD).length, 1, 'a registration written to both tables appears once');
    const up = feed.find((r) => r.event_type === 'document_uploaded');
    assert.equal(up.subject_name, 'VBL AFRICA');
    assert.equal(up.document_type, 'bank_statement');
    const flat = JSON.stringify(feed);
    for (const secret of ['123456789', '8001015009087', 'leads/secret/path.pdf', 'Private daily log text']) {
      assert.ok(!flat.includes(secret), `the feed never carries ${secret}`);
    }
    const task = feed.find((r) => r.event_type === 'task_completed');
    assert.equal(task.subject_name, 'OKWENDALO MINING');
    assert.equal(task.note, 'He will email the statements');
    const log = feed.find((r) => r.event_type === 'SAVED');
    assert.equal(log.repeat_count, 2);

    // One person filter, including the Director's own rows when asked for.
    await as(U.owner);
    const mine = await q(`select * from public.owner_staff_activity('${U.owner}', ${at('00:00:00')}, ${at('23:59:59')})`);
    assert.equal(mine.length, 1);
    await rejects(() => q(`select * from public.owner_staff_activity(null, ${at('10:00:00')}, ${at('09:00:00')})`), /after its start/);

    // Summary counts: Koketso's work, quiet staff shown with zeros, partner not listed.
    const sum = await q(`select * from public.owner_staff_activity_summary(${at('00:00:00')}, ${at('23:59:59')})`);
    await as(null);
    const k = sum.find((r) => r.person_id === U.coord);
    assert.equal(k.files_registered, 1);
    assert.equal(k.documents_uploaded, 1);
    assert.equal(k.tasks_completed, 1);
    assert.equal(k.daily_log_saved, true);
    assert.ok(sum.some((r) => r.person_id === U.off && r.total_actions === 0));
    assert.ok(!sum.some((r) => r.person_id === U.owner));

    // Notices: one STAFF_FILE_REGISTERED for Koketso's file, none for the Director's.
    const regNotes = await q("select * from public.notifications where event_type = 'STAFF_FILE_REGISTERED'");
    assert.equal(regNotes.length, 1);
    assert.equal(regNotes[0].user_id, U.owner);
    assert.match(regNotes[0].title, /MARRYESTER/);
    assert.match(regNotes[0].body_text, /Koketso Coordinator/);

    // Daily summary: a weekday sends one per enabled staff member, a rerun sends nothing, a weekend sends nothing.
    const weekday = await one("select (date_trunc('week', now() at time zone 'Africa/Johannesburg') + interval '2 days 17 hours') at time zone 'Africa/Johannesburg' as t");
    const sent = await one('select public.send_staff_activity_summaries($1) as n', [weekday.t]);
    assert.equal(sent.n, 3);
    const again = await one('select public.send_staff_activity_summaries($1) as n', [weekday.t]);
    assert.equal(again.n, 0);
    const saturday = await one("select (date_trunc('week', now() at time zone 'Africa/Johannesburg') + interval '5 days 17 hours') at time zone 'Africa/Johannesburg' as t");
    assert.equal((await one('select public.send_staff_activity_summaries($1) as n', [saturday.t])).n, 0);
    const daily = await q("select * from public.notifications where event_type = 'STAFF_DAILY_SUMMARY' order by title");
    assert.equal(daily.length, 3);
    assert.ok(daily.every((n) => n.user_id === U.owner));
  } finally {
    await db.close();
  }
});
