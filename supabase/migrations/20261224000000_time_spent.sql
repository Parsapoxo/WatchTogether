-- 4.6.0 "Time spent": watched seconds per group, member and Tehran day. Additive only.
-- Fed from watch_time, which only record_watch() (server-timed heartbeats) writes.
begin;
create table public.watch_log (
  id bigint generated always as identity primary key,
  group_id uuid not null references public.watch_groups on delete cascade,
  user_id uuid,  -- null: history from before this migration (member unknown)
  day date not null,
  seconds int not null check (seconds > 0),
  unique (group_id, user_id, day));
alter table public.watch_log enable row level security;
revoke all on public.watch_log from anon, authenticated;
grant select on public.watch_log to authenticated;
create policy watch_log_read on public.watch_log for select to authenticated
  using (group_id = public.my_group_id());

create function public._log_watch() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  d int := new.seconds - case when tg_op = 'UPDATE' then old.seconds else 0 end;
  t timestamp := clock_timestamp() at time zone 'Asia/Tehran';
  before int;  -- part of this interval that happened before midnight
begin
  if d <= 0 then return new; end if;
  before := greatest(0, d - floor(extract(epoch from t - date_trunc('day', t)))::int);
  insert into public.watch_log (group_id, user_id, day, seconds)
  select new.group_id, new.user_id, x.day, x.s
  from (values (t::date - 1, before), (t::date, d - before)) x(day, s) where x.s > 0
  on conflict (group_id, user_id, day) do update set seconds = public.watch_log.seconds + excluded.seconds;
  return new;
end $$;
revoke execute on function public._log_watch() from public, anon, authenticated;
create trigger log_watch after insert or update of seconds on public.watch_time
  for each row execute function public._log_watch();

insert into public.watch_log (group_id, day, seconds)
  select group_id, day, seconds from public.watch_days where seconds > 0;

-- runs as the caller, so row level security limits it to the caller's group
create function public.time_spent() returns json language sql stable set search_path = '' as $$
  with d as (select (now() at time zone 'Asia/Tehran')::date as today),
       w as (select today, date_trunc('week', today)::date as monday from d)
  select json_build_object(
    'today', coalesce(sum(l.seconds) filter (where l.day = w.today), 0),
    'week', coalesce(sum(l.seconds) filter (where l.day >= w.monday), 0),
    'lastWeek', coalesce(sum(l.seconds) filter (where l.day < w.monday), 0))
  from w left join public.watch_log l
    on l.group_id = public.my_group_id() and l.day >= w.monday - 7 and l.day <= w.today
$$;
revoke execute on function public.time_spent() from public, anon;
grant execute on function public.time_spent() to authenticated;
commit;
