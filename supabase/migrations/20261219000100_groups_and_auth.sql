-- Course Together 4.0.0 - step 2 of 2: accounts, two-person groups, private data.
--
-- ADDITIVE ONLY: creates new tables/functions/policies. The legacy `progress` and
-- `messages` tables are NOT changed here (the live main site still uses them until
-- the merge; see supabase/manual/lock_legacy_tables.sql for the step to run at merge time).
--
-- Security model: every table has row level security. Clients (anon / authenticated keys)
-- can never write group membership directly; membership changes only happen through the
-- SECURITY DEFINER functions below (create_group, join_group, leave_group, ...).

-- ---------------------------------------------------------------------------
-- profiles: one row per account (created by a trigger on auth.users)
-- ---------------------------------------------------------------------------
create table public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  username   text not null,
  created_at timestamptz not null default now(),
  constraint profiles_username_format check (username ~ '^[A-Za-z0-9_]{3,20}$')
);
-- usernames are unique ignoring case ("Parsa" and "parsa" are the same name)
create unique index profiles_username_lower_key on public.profiles (lower(username));

create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_username text := new.raw_user_meta_data ->> 'username';
begin
  if v_username is null or v_username !~ '^[A-Za-z0-9_]{3,20}$' then
    raise exception 'invalid_username';
  end if;
  -- the login email is derived from the username (<lowercase username>@<fixed domain>);
  -- refuse accounts whose email does not match, so a profile name cannot be spoofed
  if split_part(coalesce(new.email, ''), '@', 1) <> lower(v_username) then
    raise exception 'username_email_mismatch';
  end if;
  insert into public.profiles (id, username) values (new.id, v_username);
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- groups, members, invitations
-- ---------------------------------------------------------------------------
create table public.watch_groups (
  id         uuid primary key default gen_random_uuid(),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

-- user_id is the primary key: a user can be in at most ONE group
create table public.group_members (
  user_id   uuid primary key references auth.users (id) on delete cascade,
  group_id  uuid not null references public.watch_groups (id) on delete cascade,
  joined_at timestamptz not null default now()
);
create index group_members_group_id_idx on public.group_members (group_id);

create table public.group_invitations (
  code       text primary key,
  group_id   uuid not null references public.watch_groups (id) on delete cascade,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  used_by    uuid references auth.users (id) on delete set null,
  used_at    timestamptz,
  constraint group_invitations_code_format check (code ~ '^[A-HJ-NP-Z2-9]{8}$')
);
-- at most one unused invitation per group
create unique index group_invitations_one_open_per_group
  on public.group_invitations (group_id) where used_at is null;

-- Defense in depth: even a direct insert (service role, a future bug) can never make a
-- group bigger than two. The group row is locked so concurrent joins are serialized.
create function public.enforce_group_size()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform 1 from public.watch_groups where id = new.group_id for update;
  if (select count(*) from public.group_members where group_id = new.group_id) >= 2 then
    raise exception 'group_full';
  end if;
  return new;
end;
$$;

create trigger group_members_max_two
  before insert on public.group_members
  for each row execute function public.enforce_group_size();

-- ---------------------------------------------------------------------------
-- group-scoped data: shared progress and chat
-- ---------------------------------------------------------------------------
create table public.group_course_progress (
  group_id   uuid not null references public.watch_groups (id) on delete cascade,
  video_id   text not null check (char_length(video_id) between 1 and 100),
  fraction   float8 not null default 0 check (fraction >= 0 and fraction <= 1),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null,
  primary key (group_id, video_id)
);

-- progress only ever moves forward, so a stale tab can never lower what the friend reached
create function public.progress_keep_max()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_by := auth.uid();
  if tg_op = 'UPDATE' then
    new.fraction := greatest(old.fraction, new.fraction);
    new.updated_at := greatest(old.updated_at, new.updated_at);
  end if;
  return new;
end;
$$;

create trigger group_progress_keep_max
  before insert or update on public.group_course_progress
  for each row execute function public.progress_keep_max();

-- sender_id is nullable only so legacy messages could be imported later;
-- the insert policy below forces it to be the caller for every live message.
create table public.chat_messages (
  id         bigint generated always as identity primary key,
  group_id   uuid not null references public.watch_groups (id) on delete cascade,
  video_id   text not null check (char_length(video_id) between 1 and 100),
  sender_id  uuid references auth.users (id) on delete set null,
  name       text not null,
  body       text not null check (char_length(body) between 1 and 8000),
  created_at timestamptz not null default now()
);
create index chat_messages_lookup_idx on public.chat_messages (group_id, video_id, created_at);

-- the displayed name always comes from the sender's profile (it cannot be faked)
create function public.chat_set_sender_name()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  select p.username into new.name from public.profiles p where p.id = new.sender_id;
  if new.name is null then
    raise exception 'no_profile';
  end if;
  return new;
end;
$$;

create trigger chat_messages_set_name
  before insert on public.chat_messages
  for each row execute function public.chat_set_sender_name();

-- ---------------------------------------------------------------------------
-- helpers used by the policies
-- ---------------------------------------------------------------------------
create function public.my_group_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select group_id from public.group_members where user_id = auth.uid();
$$;

-- Realtime topics look like  g:<group id>:e:<episode id>  or  g:<group id>:lobby
create function public.topic_in_my_group(p_topic text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select split_part(p_topic, ':', 1) = 'g'
     and split_part(p_topic, ':', 2) = (select public.my_group_id())::text;
$$;

-- 8 characters from an unambiguous alphabet (no I, O, 0, 1) = 40 bits, from a CSPRNG.
-- Only bytes that are fully random are used (the uuid version/variant bytes are skipped).
create function public._new_invite_code()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; -- 32 characters
  b   bytea := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
  pos constant int[] := array[0, 1, 2, 3, 4, 5, 9, 10];
  out text := '';
  i   int;
begin
  foreach i in array pos loop
    out := out || substr(alphabet, (get_byte(b, i) % 32) + 1, 1);
  end loop;
  return out;
end;
$$;

create function public._make_invitation(p_group uuid, p_user uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text;
begin
  loop
    v_code := public._new_invite_code();
    begin
      insert into public.group_invitations (code, group_id, created_by)
      values (v_code, p_group, p_user);
      return v_code;
    exception when unique_violation then
      -- either the code already exists (try another) or the group already has an open one
      select code into v_code from public.group_invitations
        where group_id = p_group and used_at is null;
      if found then return v_code; end if;
    end;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- group management (the only way to change membership)
-- ---------------------------------------------------------------------------
create function public.create_group()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := auth.uid();
  v_group uuid;
  v_code  text;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  if not exists (select 1 from public.profiles where id = v_uid) then raise exception 'no_profile'; end if;
  if exists (select 1 from public.group_members where user_id = v_uid) then
    raise exception 'already_in_group';
  end if;

  insert into public.watch_groups (created_by) values (v_uid) returning id into v_group;
  insert into public.group_members (user_id, group_id) values (v_uid, v_group);
  v_code := public._make_invitation(v_group, v_uid);
  return jsonb_build_object('group_id', v_group, 'invite_code', v_code);
end;
$$;

create function public.join_group(p_code text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := auth.uid();
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_inv  public.group_invitations;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  if not exists (select 1 from public.profiles where id = v_uid) then raise exception 'no_profile'; end if;
  if exists (select 1 from public.group_members where user_id = v_uid) then
    raise exception 'already_in_group';
  end if;

  -- FOR UPDATE: a second attempt with the same code waits here, then sees it as used
  select * into v_inv from public.group_invitations
    where code = v_code and used_at is null
    for update;
  if not found then raise exception 'invalid_code'; end if;

  -- the group_members trigger re-checks the size (and locks the group row) on insert
  insert into public.group_members (user_id, group_id) values (v_uid, v_inv.group_id);
  update public.group_invitations set used_by = v_uid, used_at = now() where code = v_code;
  return v_inv.group_id;
end;
$$;

create function public.leave_group()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid       uuid := auth.uid();
  v_group     uuid;
  v_remaining uuid;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  select group_id into v_group from public.group_members where user_id = v_uid;
  if not found then raise exception 'not_in_group'; end if;

  perform 1 from public.watch_groups where id = v_group for update;
  delete from public.group_members where user_id = v_uid;

  select user_id into v_remaining from public.group_members where group_id = v_group limit 1;
  if v_remaining is null then
    -- nobody is left: the group and everything that belongs to it is removed
    delete from public.watch_groups where id = v_group;
  else
    -- someone is still there: give them a fresh invitation for a new friend
    perform public._make_invitation(v_group, v_remaining);
  end if;
end;
$$;

-- Group info for the caller: both usernames and (only while a seat is free) the invite code.
-- profiles stays private (own row only), so other members' names come through this function.
create function public.my_group_info()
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
    'members', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'username', p.username, 'is_me', m.user_id = v_uid, 'joined_at', m.joined_at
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
-- privileges: nothing for anon; the minimum for signed-in users
-- ---------------------------------------------------------------------------
revoke all on public.profiles, public.watch_groups, public.group_members,
              public.group_invitations, public.group_course_progress,
              public.chat_messages
  from anon, authenticated;

grant select on public.profiles, public.watch_groups, public.group_members,
                public.group_invitations to authenticated;
-- (full-table UPDATE because PostgREST upserts list every column; the policies still pin group_id)
grant select, insert, update on public.group_course_progress to authenticated;
grant select on public.chat_messages to authenticated;
grant insert (group_id, video_id, sender_id, body, created_at) on public.chat_messages to authenticated;

revoke execute on function
  public.handle_new_user(), public.enforce_group_size(), public.progress_keep_max(),
  public.chat_set_sender_name(), public.my_group_id(), public.topic_in_my_group(text),
  public._new_invite_code(), public._make_invitation(uuid, uuid),
  public.create_group(), public.join_group(text), public.leave_group(), public.my_group_info()
  from public, anon, authenticated;

grant execute on function
  public.my_group_id(), public.topic_in_my_group(text),
  public.create_group(), public.join_group(text), public.leave_group(), public.my_group_info()
  to authenticated;

-- ---------------------------------------------------------------------------
-- row level security
-- ---------------------------------------------------------------------------
alter table public.profiles              enable row level security;
alter table public.watch_groups          enable row level security;
alter table public.group_members         enable row level security;
alter table public.group_invitations     enable row level security;
alter table public.group_course_progress enable row level security;
alter table public.chat_messages         enable row level security;

-- profiles: you can read only your own row (never updated or deleted from the client)
create policy "own profile" on public.profiles
  for select to authenticated using (id = auth.uid());

-- group data: members of the group only. No insert/update/delete policies on
-- watch_groups, group_members and group_invitations = clients cannot change them.
create policy "own group" on public.watch_groups
  for select to authenticated using (id = (select public.my_group_id()));

create policy "own group members" on public.group_members
  for select to authenticated using (group_id = (select public.my_group_id()));

create policy "own group invitations" on public.group_invitations
  for select to authenticated using (group_id = (select public.my_group_id()));

-- progress: read, add and raise only inside your own group
create policy "group progress read" on public.group_course_progress
  for select to authenticated using (group_id = (select public.my_group_id()));

create policy "group progress insert" on public.group_course_progress
  for insert to authenticated with check (group_id = (select public.my_group_id()));

create policy "group progress update" on public.group_course_progress
  for update to authenticated
  using (group_id = (select public.my_group_id()))
  with check (group_id = (select public.my_group_id()));

-- chat: read your group's messages; send only as yourself, only into your group.
-- No update/delete policy: a message can never be changed or removed from the client
-- (the app's "edit" and "delete" are stored as new [edit]/[del] messages).
create policy "group chat read" on public.chat_messages
  for select to authenticated using (group_id = (select public.my_group_id()));

create policy "group chat send" on public.chat_messages
  for insert to authenticated
  with check (group_id = (select public.my_group_id()) and sender_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Realtime authorization (private channels): only members of the group named in the
-- topic can listen on, or send to, that group's channels (playback sync, presence,
-- chat broadcast, reactions).
-- ---------------------------------------------------------------------------
create policy "group members receive realtime" on realtime.messages
  for select to authenticated
  using (realtime.messages.extension in ('broadcast', 'presence')
         and public.topic_in_my_group((select realtime.topic())));

create policy "group members send realtime" on realtime.messages
  for insert to authenticated
  with check (realtime.messages.extension in ('broadcast', 'presence')
              and public.topic_in_my_group((select realtime.topic())));

-- live progress updates on the home page (postgres_changes obeys the select policy above)
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.group_course_progress;
  end if;
end;
$$;
