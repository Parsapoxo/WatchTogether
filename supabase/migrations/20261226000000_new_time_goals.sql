-- 4.11.0: the goals are now 20 min a day and 2 h a week (keep in step with TIME_GOALS in timespent.js).
-- Replaces one function and two descriptions; no tables or rows are removed.
begin;
update public.achievement_definitions set description = 'Watch 20 minutes in one day' where id = 'goal_day';
update public.achievement_definitions set description = 'Watch 2 hours in one week (Monday to Sunday)' where id = 'goal_week';
create or replace function public._time_metrics(g uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
with days as (select day, sum(seconds) s from public.watch_log where group_id = g group by day),
d as (select day from days where s >= 1200),
w as (select date_trunc('week', day)::date monday from days group by 1 having sum(s) >= 7200),
dr as (select count(*) n from (select day - (row_number() over (order by day))::int k from d) x group by k),
wr as (select count(*) n from (select monday - 7 * (row_number() over (order by monday))::int k from w) x group by k)
select jsonb_build_object(
  'goal_days', (select count(*) from d), 'goal_weeks', (select count(*) from w),
  'goal_day_streak', coalesce((select max(n) from dr), 0),
  'goal_week_streak', coalesce((select max(n) from wr), 0))
$$;
commit;
