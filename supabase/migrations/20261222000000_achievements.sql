-- Course Together 4.3.0 - group achievements. Additive only. Run once, then run ../achievement_catalog.sql.
-- Only the SECURITY DEFINER functions write these tables. Watch time is measured with the server clock.

create table public.achievement_courses (course_id text primary key, total_episodes int not null);
create table public.achievement_episodes (video_id text primary key, course_id text not null);
create table public.achievement_definitions (
  id text primary key, category text not null, rarity text not null
    check (rarity in ('common','uncommon','rare','epic','legendary')),
  title text not null, description text not null, metric text not null, target int not null, sort serial);

insert into public.achievement_definitions (id,category,rarity,title,description,metric,target) values
('first_steps','watching','common','First Steps','Complete your first episode','episodes',1),
('getting_started','watching','common','Getting Started','Complete 10 episodes','episodes',10),
('dedicated','watching','rare','Dedicated Learners','Complete 50 episodes','episodes',50),
('machines','watching','epic','Learning Machines','Complete 100 episodes','episodes',100),
('marathon','watching','uncommon','Marathon','Watch for 5 hours','seconds',18000),
('no_stopping','watching','rare','No Stopping','Watch for 10 hours','seconds',36000),
('finisher','watching','rare','Course Finisher','Complete your first course','courses',1),
('seekers','watching','legendary','Knowledge Seekers','Complete 5 courses','courses',5),
('back_again','consistency','common','Back Again','Be active on 2 different days','days',2),
('consistent','consistency','uncommon','Getting Consistent','Be active 3 days in a row','streak',3),
('week','consistency','rare','One Week Together','Be active 7 days in a row','streak',7),
('month','consistency','legendary','Monthly Commitment','Be active 30 days in a row','streak',30),
('partners','group','common','Partners','Two members each complete an episode','finishers',2),
('teamwork','group','common','Teamwork','Two members watch at least 10 minutes each','contributors',2),
('in_sync','group','rare','In Sync','Watch 10 episodes together','together',10),
('duo','group','epic','Dynamic Duo','Complete a course watching every episode together','together_courses',1),
('partnership','group','legendary','Strong Partnership','Complete 5 courses together','together_courses',5),
('night','special','uncommon','Night Owls','Watch 10 minutes between 00:00 and 04:00 Tehran time','night',600),
('early','special','uncommon','Early Birds','Watch 10 minutes between 05:00 and 08:00 Tehran time','early',600),
('completionist','special','rare','Completionists','Complete every episode of a course','courses',1),
('explorers','special','epic','Explorers','Start 5 different courses','started',5),
('dedicated_duo','special','legendary','Dedicated Duo','Reach 100 hours of combined watching','combined',360000);

-- verified watching, per member and episode
create table public.watch_time (
  group_id uuid not null references public.watch_groups on delete cascade,
  video_id text not null, user_id uuid not null,
  seconds int not null default 0, together int not null default 0,
  primary key (group_id, video_id, user_id));
create table public.watch_days (
  group_id uuid not null references public.watch_groups on delete cascade,
  day date not null, seconds int not null default 0, night int not null default 0, early int not null default 0,
  primary key (group_id, day));
create table public.watch_sessions (
  user_id uuid primary key, group_id uuid not null references public.watch_groups on delete cascade,
  video_id text, beat timestamptz not null);
create index watch_sessions_group_idx on public.watch_sessions (group_id, video_id);
create table public.group_achievements (
  group_id uuid not null references public.watch_groups on delete cascade,
  achievement_id text not null references public.achievement_definitions,
  unlocked_at timestamptz not null default now(), primary key (group_id, achievement_id));
create table public.achievement_notifications (
  group_id uuid not null, achievement_id text not null, user_id uuid not null, seen_at timestamptz,
  primary key (group_id, achievement_id, user_id),
  foreign key (group_id, achievement_id) references public.group_achievements on delete cascade);
create index achievement_notifications_unseen on public.achievement_notifications (user_id) where seen_at is null;

-- progress that existed before this update is trusted once
create table public.achievement_baseline (
  group_id uuid not null references public.watch_groups on delete cascade,
  video_id text not null, seconds int not null, done boolean not null, primary key (group_id, video_id));
insert into public.achievement_baseline
  select group_id, video_id, (fraction * coalesce(duration_seconds,0))::int, fraction >= 0.995
  from public.group_course_progress where fraction > 0;

create function public._achievement_metrics(g uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
with w as (
  select video_id, max(seconds) s, sum(seconds) total, max(together) t
  from public.watch_time where group_id = g group by video_id),
ep as (
  select e.video_id, e.course_id,
    coalesce(w.s,0) + coalesce(b.seconds,0) secs, coalesce(w.total,0) + coalesce(b.seconds,0) combined,
    p.fraction >= 0.995 and (coalesce(b.done, false)
      or coalesce(w.s,0) + coalesce(b.seconds,0) >= greatest(60, 0.4 * coalesce(p.duration_seconds,0))) done,
    coalesce(w.t,0) >= greatest(60, 0.4 * coalesce(p.duration_seconds,0)) tog
  from public.group_course_progress p
  join public.achievement_episodes e using (video_id)
  left join w using (video_id)
  left join public.achievement_baseline b on b.group_id = g and b.video_id = p.video_id
  where p.group_id = g),
c as (
  select c.course_id, count(*) filter (where done) >= c.total_episodes full_done,
    count(*) filter (where done and tog) >= c.total_episodes full_tog
  from ep join public.achievement_courses c using (course_id) group by c.course_id, c.total_episodes),
runs as (
  select count(*) n from (
    select day - (row_number() over (order by day))::int k from public.watch_days
    where group_id = g and seconds >= 300) x group by k),
m as (
  select user_id, sum(seconds) s, bool_or(seconds > 0 and exists
    (select 1 from ep where ep.video_id = t.video_id and done)) fin
  from public.watch_time t where group_id = g group by user_id)
select jsonb_build_object(
  'episodes', (select count(*) from ep where done),
  'seconds', (select coalesce(sum(secs),0) from ep),
  'combined', (select coalesce(sum(combined),0) from ep),
  'started', (select count(distinct course_id) from ep where secs >= 60),
  'courses', (select count(*) from c where full_done),
  'together_courses', (select count(*) from c where full_tog),
  'together', (select count(*) from ep where done and tog),
  'finishers', (select count(*) from m where fin),
  'contributors', (select count(*) from m where s >= 600),
  'days', (select count(*) from public.watch_days where group_id = g and seconds >= 300),
  'streak', (select coalesce(max(n),0) from runs),
  'night', (select coalesce(max(night),0) from public.watch_days where group_id = g),
  'early', (select coalesce(max(early),0) from public.watch_days where group_id = g));
$$;

create function public._evaluate_achievements(g uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare m jsonb;
begin
  perform pg_advisory_xact_lock(hashtext(g::text));
  m := public._achievement_metrics(g);
  with new as (
    insert into public.group_achievements (group_id, achievement_id)
    select g, d.id from public.achievement_definitions d where (m ->> d.metric)::numeric >= d.target
    on conflict do nothing returning achievement_id)
  insert into public.achievement_notifications (group_id, achievement_id, user_id)
  select g, new.achievement_id, gm.user_id from new, public.group_members gm where gm.group_id = g;
end $$;

create function public._unseen_achievements() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'title',d.title,'rarity',d.rarity,'category',d.category) order by d.sort),'[]')
  from public.achievement_notifications n join public.achievement_definitions d on d.id = n.achievement_id
  where n.user_id = auth.uid() and n.group_id = public.my_group_id() and n.seen_at is null;
$$;

-- heartbeat while a video plays. p_start = playback (re)started, so no time is credited.
create function public.record_watch(p_video text, p_start boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := auth.uid(); g uuid := public.my_group_id(); t timestamptz := clock_timestamp();
  s public.watch_sessions; d int := 0; tg int := 0; h int;
begin
  if u is null or g is null then raise exception 'not_in_group'; end if;
  if not exists (select 1 from public.achievement_episodes where video_id = p_video) then return '[]'; end if;
  perform pg_advisory_xact_lock(hashtext(g::text));
  select * into s from public.watch_sessions where user_id = u;
  if not p_start and s.group_id = g and s.video_id = p_video and t - s.beat <= interval '45 seconds' then
    d := round(extract(epoch from t - s.beat));
  end if;
  insert into public.watch_sessions values (u, g, p_video, t)
  on conflict (user_id) do update set group_id = g, video_id = p_video, beat = t;
  if d > 0 then
    if exists (select 1 from public.watch_sessions o where o.group_id = g and o.video_id = p_video
               and o.user_id <> u and t - o.beat <= interval '45 seconds') then tg := d; end if;
    insert into public.watch_time values (g, p_video, u, d, tg)
    on conflict (group_id, video_id, user_id) do update
      set seconds = public.watch_time.seconds + d, together = public.watch_time.together + tg;
    h := extract(hour from t at time zone 'Asia/Tehran');
    insert into public.watch_days values (g, (t at time zone 'Asia/Tehran')::date, d,
      case when h < 4 then d else 0 end, case when h between 5 and 7 then d else 0 end)
    on conflict (group_id, day) do update set seconds = public.watch_days.seconds + d,
      night = public.watch_days.night + excluded.night, early = public.watch_days.early + excluded.early;
    perform public._evaluate_achievements(g);
  end if;
  return public._unseen_achievements();
end $$;

create function public.achievements_overview() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare g uuid := public.my_group_id(); m jsonb;
begin
  if g is null then raise exception 'not_in_group'; end if;
  perform public._evaluate_achievements(g);
  m := public._achievement_metrics(g);
  return jsonb_build_object('unseen', public._unseen_achievements(), 'items', (
    select jsonb_agg(jsonb_build_object('id',d.id,'category',d.category,'rarity',d.rarity,'title',d.title,
      'description',d.description,'metric',d.metric,'target',d.target,
      'value', least((m ->> d.metric)::numeric, d.target),'unlocked_at',a.unlocked_at) order by d.sort)
    from public.achievement_definitions d
    left join public.group_achievements a on a.group_id = g and a.achievement_id = d.id));
end $$;

create function public.seen_achievements(p_ids text[]) returns void
language sql security definer set search_path = '' as $$
  update public.achievement_notifications set seen_at = now()
  where user_id = auth.uid() and achievement_id = any(p_ids) and seen_at is null;
$$;

do $$ declare t text; begin
  foreach t in array array['achievement_courses','achievement_episodes','achievement_definitions','watch_time',
    'watch_days','watch_sessions','group_achievements','achievement_notifications','achievement_baseline'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
grant select on public.achievement_definitions, public.group_achievements, public.achievement_notifications to authenticated;
create policy "definitions read" on public.achievement_definitions for select to authenticated using (true);
create policy "own group achievements" on public.group_achievements for select to authenticated
  using (group_id = (select public.my_group_id()));
create policy "own notifications" on public.achievement_notifications for select to authenticated
  using (user_id = auth.uid() and group_id = (select public.my_group_id()));

revoke execute on function public._achievement_metrics(uuid), public._evaluate_achievements(uuid),
  public._unseen_achievements(), public.record_watch(text,boolean), public.achievements_overview(),
  public.seen_achievements(text[]) from public, anon, authenticated;
grant execute on function public.record_watch(text,boolean), public.achievements_overview(),
  public.seen_achievements(text[]) to authenticated;
