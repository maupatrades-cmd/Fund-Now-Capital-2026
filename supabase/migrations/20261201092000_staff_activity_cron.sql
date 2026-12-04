-- Staff activity record (owner, 1 Dec 2026), 3/3: the end-of-day summary at 17:00 SAST (15:00 UTC) Monday to Friday.
-- Idempotent: any existing job with this name is removed first.
create extension if not exists pg_cron;
select cron.unschedule(jobid) from cron.job where jobname = 'staff-activity-summary';
select cron.schedule('staff-activity-summary', '0 15 * * 1-5', $cron$ select public.send_staff_activity_summaries(); $cron$);
