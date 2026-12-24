-- Course Together 4.4.0 - secret achievements, showcase, Perfect Course. Additive; run once after 4.3.0.
alter table public.achievement_definitions add column secret boolean not null default false;
alter table public.achievement_courses add column title text;
update public.achievement_courses set title = case course_id
  when 'python' then 'Python' when 'git' then 'Git' when 'chatgpt' then 'ChatGPT' else initcap(course_id) end;

-- server timestamps (older rows stay null, so history can't trigger time-based unlocks)
alter table public.watch_time add column first_at timestamptz, add column done_at timestamptz;
alter table public.watch_time alter column first_at set default now();

create function public._stamp_watch_done() returns trigger
language plpgsql security definer set search_path = '' as $$
declare need numeric;
begin
  select greatest(60, 0.4 * duration_seconds) into need from public.group_course_progress
    where group_id = new.group_id and video_id = new.video_id and duration_seconds > 0;
  if new.done_at is null and new.seconds >= need and (tg_op = 'INSERT' or old.seconds < need) then
    new.done_at := now();
  end if;
  return new;
end $$;
create trigger watch_time_done before insert or update on public.watch_time
  for each row execute function public._stamp_watch_done();

-- one Perfect Course definition per course, kept in step with the catalog
create function public._sync_perfect() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.achievement_definitions (id, category, rarity, title, description, metric, target)
  values ('perfect:' || new.course_id, 'perfect', 'legendary',
    'Perfect Course: ' || coalesce(new.title, initcap(new.course_id)),
    'Every member contributed to completing every episode of this course.',
    'perfect:' || new.course_id, new.total_episodes)
  on conflict (id) do update set title = excluded.title, target = excluded.target;
  return new;
end $$;
create trigger achievement_courses_perfect after insert or update on public.achievement_courses
  for each row execute function public._sync_perfect();
update public.achievement_courses set total_episodes = total_episodes;

-- value = episodes verified by some member's own watch time; capped below the target
-- until at least two members exist and each of them has completed one of those episodes
create function public._perfect_metrics(g uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
with v as (
  select e.course_id, e.video_id, w.user_id
  from public.achievement_episodes e
  join public.group_course_progress p on p.group_id = g and p.video_id = e.video_id and p.fraction >= 0.995
  join public.watch_time w on w.group_id = g and w.video_id = e.video_id
    and p.duration_seconds > 0 and w.seconds >= greatest(60, 0.4 * p.duration_seconds)
  join public.group_members m on m.group_id = g and m.user_id = w.user_id),
members as (select count(*) n from public.group_members where group_id = g),
x as (
  select c.course_id, c.total_episodes t, count(distinct v.video_id) done, count(distinct v.user_id) who
  from public.achievement_courses c left join v using (course_id) group by c.course_id, c.total_episodes)
select coalesce(jsonb_object_agg('perfect:' || course_id,
  case when members.n >= 2 and who = members.n then done else least(done, t - 1) end), '{}')
from x, members;
$$;

-- placeholder: the real rules are in a private SQL file that is deliberately not in this repository
create function public._secret_metrics(g uuid) returns jsonb
language sql stable security definer set search_path = '' as $$ select '{}'::jsonb $$;

create function public._all_metrics(g uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select public._achievement_metrics(g) || public._perfect_metrics(g) || public._secret_metrics(g) $$;

create or replace function public._evaluate_achievements(g uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare m jsonb;
begin
  perform pg_advisory_xact_lock(hashtext(g::text));
  m := public._all_metrics(g);
  with new as (
    insert into public.group_achievements (group_id, achievement_id)
    select g, d.id from public.achievement_definitions d where (m ->> d.metric)::numeric >= d.target
    on conflict do nothing returning achievement_id)
  insert into public.achievement_notifications (group_id, achievement_id, user_id)
  select g, new.achievement_id, gm.user_id from new, public.group_members gm where gm.group_id = g;
end $$;

create or replace function public._unseen_achievements() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'title',d.title,'rarity',d.rarity,'category',d.category,
    'description',d.description,'unlocked_at',a.unlocked_at) order by d.sort),'[]')
  from public.achievement_notifications n
  join public.achievement_definitions d on d.id = n.achievement_id
  join public.group_achievements a on a.group_id = n.group_id and a.achievement_id = n.achievement_id
  where n.user_id = auth.uid() and n.group_id = public.my_group_id() and n.seen_at is null;
$$;

-- showcase: one row per group, written only through set_showcase()
create table public.group_showcase (
  group_id uuid primary key references public.watch_groups on delete cascade,
  achievement_ids text[] not null default '{}' check (cardinality(achievement_ids) <= 3),
  updated_at timestamptz not null default now());
alter table public.group_showcase enable row level security;
revoke all on public.group_showcase from anon, authenticated;
grant select on public.group_showcase to authenticated;
create policy "own showcase" on public.group_showcase for select to authenticated
  using (group_id = (select public.my_group_id()));

create function public.set_showcase(p_ids text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare g uuid := public.my_group_id(); ids text[] := coalesce(p_ids, '{}');
begin
  if g is null then raise exception 'not_in_group'; end if;
  if cardinality(ids) > 3 or (select count(distinct i) from unnest(ids) i) <> cardinality(ids)
    or (select count(*) from public.group_achievements where group_id = g and achievement_id = any(ids)) <> cardinality(ids)
  then raise exception 'invalid_showcase'; end if;
  insert into public.group_showcase values (g, ids, now())
  on conflict (group_id) do update set achievement_ids = excluded.achievement_ids, updated_at = now();
end $$;

-- hidden definitions are readable only after this group unlocked them
drop policy "definitions read" on public.achievement_definitions;
create policy "definitions read" on public.achievement_definitions for select to authenticated
  using (not secret or exists (select 1 from public.group_achievements a
    where a.achievement_id = achievement_definitions.id and a.group_id = (select public.my_group_id())));

create or replace function public.achievements_overview() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare g uuid := public.my_group_id(); m jsonb;
begin
  if g is null then raise exception 'not_in_group'; end if;
  perform public._evaluate_achievements(g);
  m := public._all_metrics(g);
  return jsonb_build_object('unseen', public._unseen_achievements(),
    'showcase', coalesce((select to_jsonb(achievement_ids) from public.group_showcase where group_id = g), '[]'),
    'items', (select jsonb_agg(case when d.secret and a.unlocked_at is null
        then jsonb_build_object('category','secret','hidden',true)
        else jsonb_build_object('id',d.id,'category',d.category,'rarity',d.rarity,'title',d.title,
          'description',d.description,'metric',d.metric,'target',d.target,
          'value', least(coalesce((m ->> d.metric)::numeric, 0), d.target),'unlocked_at',a.unlocked_at) end order by d.sort)
      from public.achievement_definitions d
      left join public.group_achievements a on a.group_id = g and a.achievement_id = d.id));
end $$;

revoke execute on function public._stamp_watch_done(), public._sync_perfect(), public._perfect_metrics(uuid),
  public._secret_metrics(uuid), public._all_metrics(uuid), public.set_showcase(text[]) from public, anon, authenticated;
grant execute on function public.set_showcase(text[]) to authenticated;

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.group_showcase, public.group_achievements;
  end if;
end $$;
