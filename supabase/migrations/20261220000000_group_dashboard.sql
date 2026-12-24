-- Course Together 4.1.0 - group dashboard.
--
-- ADDITIVE ONLY: adds columns, two tables, a private storage bucket and some functions.
-- Nothing is deleted. Run it after 20261219000100_groups_and_auth.sql.
--
-- New:
--   * group name + group avatar, profile avatar (files live in a PRIVATE storage bucket)
--   * progress rows remember the episode length (so "watching time" can be calculated)
--   * group_activity: a log of real events (written ONLY by database triggers)
--   * group_notes: shared notes (any member reads; authors edit/delete their own)
--   * invitation management: regenerate / revoke
--   * group_dashboard(): one call that returns everything the header needs

-- ---------------------------------------------------------------------------
-- columns
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column avatar_path text;
alter table public.watch_groups
  add column name text,
  add column avatar_path text;
alter table public.group_course_progress
  add column duration_seconds integer;

alter table public.profiles add constraint profiles_avatar_path_format
  check (avatar_path is null or avatar_path ~ '^users/[0-9a-f-]{36}/[A-Za-z0-9._-]{1,80}$');
alter table public.watch_groups add constraint watch_groups_avatar_path_format
  check (avatar_path is null or avatar_path ~ '^groups/[0-9a-f-]{36}/[A-Za-z0-9._-]{1,80}$');
alter table public.watch_groups add constraint watch_groups_name_length
  check (name is null or char_length(name) between 1 and 40);
alter table public.group_course_progress add constraint progress_duration_range
  check (duration_seconds is null or duration_seconds between 1 and 86400);

-- same rule as before (progress only moves forward); also keeps a known episode length
create or replace function public.progress_keep_max()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_by := auth.uid();
  if tg_op = 'UPDATE' then
    new.fraction := greatest(old.fraction, new.fraction);
    new.updated_at := greatest(old.updated_at, new.updated_at);
    new.duration_seconds := coalesce(new.duration_seconds, old.duration_seconds);
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- activity log (clients can only read it; triggers write it)
-- ---------------------------------------------------------------------------
create table public.group_activity (
  id         bigint generated always as identity primary key,
  group_id   uuid not null references public.watch_groups (id) on delete cascade,
  actor_id   uuid,            -- no foreign key: the log outlives accounts and memberships
  actor_name text not null,
  kind       text not null check (kind in (
               'group_created', 'member_joined', 'member_left', 'group_renamed',
               'episode_started', 'episode_completed', 'note_added')),
  video_id   text check (video_id is null or char_length(video_id) between 1 and 100),
  meta       jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index group_activity_feed_idx on public.group_activity (group_id, created_at desc);

create function public._log_activity(p_group uuid, p_actor uuid, p_kind text, p_video text, p_meta jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
begin
  select username into v_name from public.profiles where id = p_actor;
  insert into public.group_activity (group_id, actor_id, actor_name, kind, video_id, meta)
  values (p_group, p_actor, coalesce(v_name, 'Someone'), p_kind, p_video, coalesce(p_meta, '{}'::jsonb));
end;
$$;

-- an episode counts as watched at 99.5% or more (the site shows 100% from there)
create function public.progress_log_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old float8 := case when tg_op = 'UPDATE' then old.fraction else 0 end;
begin
  if new.fraction >= 0.995 and v_old < 0.995 then
    perform public._log_activity(new.group_id, new.updated_by, 'episode_completed', new.video_id, '{}'::jsonb);
  elsif new.fraction > 0 and v_old = 0 then
    perform public._log_activity(new.group_id, new.updated_by, 'episode_started', new.video_id, '{}'::jsonb);
  end if;
  return null;
end;
$$;

create trigger group_progress_log_activity
  after insert or update on public.group_course_progress
  for each row execute function public.progress_log_activity();

create function public.member_log_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if exists (select 1 from public.watch_groups g where g.id = new.group_id and g.created_by = new.user_id)
       and not exists (select 1 from public.group_activity a where a.group_id = new.group_id) then
      perform public._log_activity(new.group_id, new.user_id, 'group_created', null, '{}'::jsonb);
    else
      perform public._log_activity(new.group_id, new.user_id, 'member_joined', null, '{}'::jsonb);
    end if;
  else
    -- when a whole group is being deleted its row is already gone: nothing to log
    if exists (select 1 from public.watch_groups g where g.id = old.group_id) then
      perform public._log_activity(old.group_id, old.user_id, 'member_left', null, '{}'::jsonb);
    end if;
  end if;
  return null;
end;
$$;

create trigger group_members_log_activity
  after insert or delete on public.group_members
  for each row execute function public.member_log_activity();

-- ---------------------------------------------------------------------------
-- shared notes
-- ---------------------------------------------------------------------------
create table public.group_notes (
  id          uuid primary key default gen_random_uuid(),
  group_id    uuid not null references public.watch_groups (id) on delete cascade,
  author_id   uuid references auth.users (id) on delete set null,
  author_name text not null,
  title       text not null check (char_length(btrim(title)) between 1 and 120),
  body        text not null default '' check (char_length(body) <= 10000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index group_notes_feed_idx on public.group_notes (group_id, updated_at desc);

-- the author name always comes from the profile; created/updated times are set here
create function public.notes_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    select username into new.author_name from public.profiles where id = new.author_id;
    if new.author_name is null then raise exception 'no_profile'; end if;
    new.title := btrim(new.title);
    new.created_at := now();
    new.updated_at := now();
  else
    new.title := btrim(new.title);
    new.updated_at := now();
  end if;
  return new;
end;
$$;

create trigger group_notes_before_write
  before insert or update on public.group_notes
  for each row execute function public.notes_before_write();

create function public.notes_log_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public._log_activity(new.group_id, new.author_id, 'note_added', null, jsonb_build_object('title', left(new.title, 80)));
  return null;
end;
$$;

create trigger group_notes_log_activity
  after insert on public.group_notes
  for each row execute function public.notes_log_activity();

-- ---------------------------------------------------------------------------
-- group settings, avatars, invitations (all membership-checked, SECURITY DEFINER)
-- ---------------------------------------------------------------------------
create function public.rename_group(p_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := auth.uid();
  v_group uuid;
  v_name  text := nullif(btrim(coalesce(p_name, '')), '');
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  select group_id into v_group from public.group_members where user_id = v_uid;
  if not found then raise exception 'not_in_group'; end if;
  if v_name is not null and char_length(v_name) > 40 then raise exception 'name_too_long'; end if;

  update public.watch_groups set name = v_name where id = v_group and name is distinct from v_name;
  if found then
    perform public._log_activity(v_group, v_uid, 'group_renamed', null, jsonb_build_object('name', v_name));
  end if;
end;
$$;

-- the avatar file must sit in the caller's own folder (users/<my id>/...)
create function public.set_my_avatar(p_path text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := auth.uid();
  v_prefix text := 'users/' || auth.uid()::text || '/';
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  if p_path is not null and left(p_path, char_length(v_prefix)) <> v_prefix then
    raise exception 'bad_avatar_path';
  end if;
  update public.profiles set avatar_path = p_path where id = v_uid;
end;
$$;

-- the avatar file must sit in the caller's group folder (groups/<group id>/...)
create function public.set_group_avatar(p_path text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := auth.uid();
  v_group uuid;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  select group_id into v_group from public.group_members where user_id = v_uid;
  if not found then raise exception 'not_in_group'; end if;
  if p_path is not null and left(p_path, char_length('groups/' || v_group::text || '/')) <> 'groups/' || v_group::text || '/' then
    raise exception 'bad_avatar_path';
  end if;
  update public.watch_groups set avatar_path = p_path where id = v_group;
end;
$$;

-- new code for the group while a seat is free (the old open code stops working)
create function public.regenerate_invitation()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := auth.uid();
  v_group uuid;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  select group_id into v_group from public.group_members where user_id = v_uid;
  if not found then raise exception 'not_in_group'; end if;

  perform 1 from public.watch_groups where id = v_group for update;
  if (select count(*) from public.group_members where group_id = v_group) >= 2 then
    raise exception 'group_full';
  end if;
  delete from public.group_invitations where group_id = v_group and used_at is null;
  return public._make_invitation(v_group, v_uid);
end;
$$;

-- switch the open code off (nobody can join until a new one is made)
create function public.revoke_invitation()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := auth.uid();
  v_group uuid;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  select group_id into v_group from public.group_members where user_id = v_uid;
  if not found then raise exception 'not_in_group'; end if;

  perform 1 from public.watch_groups where id = v_group for update;
  delete from public.group_invitations where group_id = v_group and used_at is null;
end;
$$;

-- everything the dashboard header needs, in one call (profiles stay private otherwise)
create function public.group_dashboard()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := auth.uid();
  v_group uuid;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  select group_id into v_group from public.group_members where user_id = v_uid;
  if not found then return null; end if;

  return jsonb_build_object(
    'group_id', v_group,
    'my_id', v_uid,
    'name', (select g.name from public.watch_groups g where g.id = v_group),
    'avatar_path', (select g.avatar_path from public.watch_groups g where g.id = v_group),
    'created_at', (select g.created_at from public.watch_groups g where g.id = v_group),
    'members', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'user_id', m.user_id, 'username', p.username, 'avatar_path', p.avatar_path,
               'is_me', m.user_id = v_uid, 'joined_at', m.joined_at
             ) order by m.joined_at), '[]'::jsonb)
      from public.group_members m
      join public.profiles p on p.id = m.user_id
      where m.group_id = v_group
    ),
    'invite_code', (
      select i.code from public.group_invitations i
      where i.group_id = v_group and i.used_at is null
    )
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- privileges
-- ---------------------------------------------------------------------------
revoke all on public.group_activity, public.group_notes from anon, authenticated;
grant select on public.group_activity to authenticated;
grant select, delete on public.group_notes to authenticated;
grant insert (group_id, author_id, title, body) on public.group_notes to authenticated;
grant update (title, body) on public.group_notes to authenticated;

revoke execute on function
  public._log_activity(uuid, uuid, text, text, jsonb), public.progress_log_activity(),
  public.member_log_activity(), public.notes_before_write(), public.notes_log_activity(),
  public.rename_group(text), public.set_my_avatar(text), public.set_group_avatar(text),
  public.regenerate_invitation(), public.revoke_invitation(), public.group_dashboard()
  from public, anon, authenticated;

grant execute on function
  public.rename_group(text), public.set_my_avatar(text), public.set_group_avatar(text),
  public.regenerate_invitation(), public.revoke_invitation(), public.group_dashboard()
  to authenticated;

-- ---------------------------------------------------------------------------
-- row level security
-- ---------------------------------------------------------------------------
alter table public.group_activity enable row level security;
alter table public.group_notes    enable row level security;

create policy "group activity read" on public.group_activity
  for select to authenticated using (group_id = (select public.my_group_id()));

create policy "group notes read" on public.group_notes
  for select to authenticated using (group_id = (select public.my_group_id()));

create policy "group notes add" on public.group_notes
  for insert to authenticated
  with check (group_id = (select public.my_group_id()) and author_id = auth.uid());

create policy "own notes edit" on public.group_notes
  for update to authenticated
  using (group_id = (select public.my_group_id()) and author_id = auth.uid())
  with check (group_id = (select public.my_group_id()) and author_id = auth.uid());

create policy "own notes delete" on public.group_notes
  for delete to authenticated
  using (group_id = (select public.my_group_id()) and author_id = auth.uid());

-- ---------------------------------------------------------------------------
-- avatar storage: a PRIVATE bucket (no public URLs; the site uses short-lived signed links)
--   users/<user id>/<file>    readable by that user and by the people in their group
--   groups/<group id>/<file>  readable by members of that group
-- Only the owner may write: your own users/ folder, or your own group's groups/ folder.
-- ---------------------------------------------------------------------------
create function public.user_in_my_group(p_user text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.group_members me
    join public.group_members other on other.group_id = me.group_id
    where me.user_id = auth.uid() and other.user_id::text = p_user
  );
$$;
revoke execute on function public.user_in_my_group(text) from public, anon, authenticated;
grant execute on function public.user_in_my_group(text) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', false, 1048576, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do update
  set public = false, file_size_limit = 1048576,
      allowed_mime_types = array['image/webp', 'image/jpeg', 'image/png'];

create policy "avatars read" on storage.objects
  for select to authenticated
  using (bucket_id = 'avatars' and (
    ((storage.foldername(name))[1] = 'groups' and (storage.foldername(name))[2] = (select public.my_group_id())::text)
    or ((storage.foldername(name))[1] = 'users' and (select public.user_in_my_group((storage.foldername(name))[2])))
  ));

create policy "avatars add" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'avatars' and (
    ((storage.foldername(name))[1] = 'groups' and (storage.foldername(name))[2] = (select public.my_group_id())::text)
    or ((storage.foldername(name))[1] = 'users' and (storage.foldername(name))[2] = auth.uid()::text)
  ));

create policy "avatars delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'avatars' and (
    ((storage.foldername(name))[1] = 'groups' and (storage.foldername(name))[2] = (select public.my_group_id())::text)
    or ((storage.foldername(name))[1] = 'users' and (storage.foldername(name))[2] = auth.uid()::text)
  ));

-- live updates on the dashboard (postgres_changes obeys the select policies above)
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.group_activity;
    alter publication supabase_realtime add table public.group_notes;
  end if;
end;
$$;
