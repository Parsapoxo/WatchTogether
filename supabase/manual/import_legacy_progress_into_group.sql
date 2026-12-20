-- OPTIONAL. Copies the old shared progress into ONE group (e.g. yours and your friend's).
-- Run it after that group exists. Replace the id below with the group's id
-- (find it with:  select id, created_at from public.watch_groups;).
-- Old chat messages are not imported: their sender ids are old browser ids and cannot be
-- matched to accounts, so they stay in public.messages / backup_messages_20261219.

insert into public.group_course_progress (group_id, video_id, fraction, updated_at)
select 'REPLACE-WITH-GROUP-ID'::uuid, video_id, fraction, coalesce(updated_at, now())
from public.progress
on conflict (group_id, video_id) do update
  set fraction = greatest(public.group_course_progress.fraction, excluded.fraction);
