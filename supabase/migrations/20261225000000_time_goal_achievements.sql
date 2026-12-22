-- 4.7.0: achievements for the "Time spent" goals (30 min a day, 3 h a week; keep in step with TIME_GOALS
-- in timespent.js). Additive only; _all_metrics() gains one more source.
insert into public.achievement_definitions (id,category,rarity,title,description,metric,target) values
('goal_day','consistency','common','Daily Goal','Watch 30 minutes in one day','goal_days',1),
('goal_days_10','consistency','uncommon','Habit Builders','Reach the daily goal on 10 days','goal_days',10),
('goal_days_50','consistency','epic','Fifty Good Days','Reach the daily goal on 50 days','goal_days',50),
('goal_streak_7','consistency','rare','Unbroken Week','Reach the daily goal 7 days in a row','goal_day_streak',7),
('goal_week','consistency','uncommon','Weekly Goal','Watch 3 hours in one week (Monday to Sunday)','goal_weeks',1),
('goal_week_streak_4','consistency','epic','Steady Month','Reach the weekly goal 4 weeks in a row','goal_week_streak',4),
('goal_weeks_20','consistency','legendary','Long Haul','Reach the weekly goal in 20 weeks','goal_weeks',20);

create function public._time_metrics(g uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
with days as (select day, sum(seconds) s from public.watch_log where group_id = g group by day),
d as (select day from days where s >= 1800),
w as (select date_trunc('week', day)::date monday from days group by 1 having sum(s) >= 10800),
dr as (select count(*) n from (select day - (row_number() over (order by day))::int k from d) x group by k),
wr as (select count(*) n from (select monday - 7 * (row_number() over (order by monday))::int k from w) x group by k)
select jsonb_build_object(
  'goal_days', (select count(*) from d), 'goal_weeks', (select count(*) from w),
  'goal_day_streak', coalesce((select max(n) from dr), 0),
  'goal_week_streak', coalesce((select max(n) from wr), 0))
$$;
revoke execute on function public._time_metrics(uuid) from public, anon, authenticated;

create or replace function public._all_metrics(g uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select public._achievement_metrics(g) || public._perfect_metrics(g) || public._secret_metrics(g) || public._time_metrics(g) $$;
