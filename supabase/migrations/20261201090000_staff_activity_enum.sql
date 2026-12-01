-- Staff activity record (owner, 1 Dec 2026), 1/3: two owner notices. Their own migration because a new enum value cannot
-- be used in the transaction that adds it.
--   STAFF_FILE_REGISTERED  a staff member registered a new file (sent at once, one per file)
--   STAFF_DAILY_SUMMARY    17:00 SAST weekday summary of what each staff member did today (one per person per day)
alter type public.notification_event_type add value if not exists 'STAFF_FILE_REGISTERED';
alter type public.notification_event_type add value if not exists 'STAFF_DAILY_SUMMARY';
