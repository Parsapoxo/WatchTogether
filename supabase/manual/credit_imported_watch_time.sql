-- OPTIONAL, run once in the SQL Editor (safe to run again). Needs 4.3.0 and 4.4.0 SQL.
-- Imported progress has no per-person watch time. This credits every imported, completed
-- episode to BOTH people below, as watched together.
-- First open the group dashboard and wait until "Watching time" stops growing.
-- Day, streak and night/early badges are not touched: the real dates are unknown.

begin;

-- keeps history from getting today's "finished at" time (which time-based rules would read)
alter table public.watch_time disable trigger watch_time_done;

with who as (
  select m.group_id, m.user_id
  from public.group_members m join public.profiles p on p.id = m.user_id
  where lower(p.username) in ('parsapoxo', 'jackson')
),
pair as (select group_id from who group by group_id having count(*) = 2)
insert into public.watch_time (group_id, video_id, user_id, seconds, together, first_at)
select p.group_id, p.video_id, who.user_id, p.duration_seconds, p.duration_seconds, null
from pair
join who using (group_id)
join public.group_course_progress p using (group_id)
join public.achievement_baseline b on b.group_id = p.group_id and b.video_id = p.video_id
where b.done and b.seconds = 0 and p.duration_seconds > 0
on conflict (group_id, video_id, user_id) do update
  set seconds = greatest(public.watch_time.seconds, excluded.seconds),
      together = greatest(public.watch_time.together, excluded.together);

alter table public.watch_time enable trigger watch_time_done;

select public._evaluate_achievements(m.group_id)
from public.group_members m join public.profiles p on p.id = m.user_id
where lower(p.username) = 'parsapoxo';

commit;

-- result: one row per person (no rows = the usernames were not found in one group)
select p.username, count(*) as episodes, round(sum(w.seconds) / 3600.0, 1) as hours
from public.watch_time w join public.profiles p on p.id = w.user_id
where lower(p.username) in ('parsapoxo', 'jackson')
group by p.username;
