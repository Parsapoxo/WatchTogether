-- Course Together 5.0.0 (stage 1): group owner, plans, subscriptions, access control.
-- DO NOT run on production before the site pages of 5.0 are live and existing groups have
-- been given access: groups without a subscription lose synced playback and invitations.
create extension if not exists btree_gist;

-- ---- group owner ------------------------------------------------------------
alter table public.watch_groups add column owner_id uuid references auth.users (id) on delete set null;
update public.watch_groups g set owner_id = (
  select m.user_id from public.group_members m where m.group_id = g.id
  order by (m.user_id = g.created_by) desc nulls last, m.joined_at, m.user_id limit 1);

create table public.ownership_transfers (
  id          bigint generated always as identity primary key,
  group_id    uuid not null,  -- no foreign key: history outlives the group
  from_user   uuid,
  to_user     uuid not null,
  reason      text not null check (reason in ('chosen', 'owner_left')),
  created_at  timestamptz not null default now()
);

create function public._owner_on_join() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.watch_groups set owner_id = new.user_id where id = new.group_id and owner_id is null;
  return null;
end; $$;
create trigger group_members_first_owner after insert on public.group_members
  for each row execute function public._owner_on_join();

-- fallback when the owner leaves or the account is deleted: the longest-standing member
create function public._owner_on_leave() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_next uuid; v_owner uuid;
begin
  select owner_id into v_owner from public.watch_groups where id = old.group_id for update;
  if not found or (v_owner is not null and v_owner <> old.user_id) then return null; end if;
  select user_id into v_next from public.group_members
    where group_id = old.group_id order by joined_at, user_id limit 1;
  if v_next is null then return null; end if;
  update public.watch_groups set owner_id = v_next where id = old.group_id;
  insert into public.ownership_transfers (group_id, from_user, to_user, reason)
    values (old.group_id, old.user_id, v_next, 'owner_left');
  return null;
end; $$;
create trigger group_members_next_owner after delete on public.group_members
  for each row execute function public._owner_on_leave();

create function public.transfer_ownership(p_username text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_group uuid; v_to uuid;
begin
  select id into v_group from public.watch_groups
    where id = public.my_group_id() and owner_id = v_uid for update;
  if not found then raise exception 'not_owner'; end if;
  select m.user_id into v_to from public.group_members m join public.profiles p on p.id = m.user_id
    where m.group_id = v_group and lower(p.username) = lower(btrim(p_username));
  if v_to is null or v_to = v_uid then raise exception 'invalid_successor'; end if;
  update public.watch_groups set owner_id = v_to where id = v_group;
  insert into public.ownership_transfers (group_id, from_user, to_user, reason)
    values (v_group, v_uid, v_to, 'chosen');
end; $$;

-- ---- plans and subscriptions ------------------------------------------------
create table public.plans (
  id          text primary key,
  name        text not null,
  capacity    int not null check (capacity between 2 and 4),
  price_toman int not null check (price_toman > 0),
  enabled     boolean not null default true
);
insert into public.plans (id, name, capacity, price_toman) values
  ('duo', 'Duo', 2, 49000), ('trio', 'Trio', 3, 79000), ('squad', 'Squad', 4, 99000);

create table public.subscriptions (
  id           bigint generated always as identity primary key,
  group_id     uuid references public.watch_groups (id) on delete set null,  -- kept for accounting
  plan_id      text not null references public.plans (id),
  capacity     int not null,
  price_toman  int not null check (price_toman >= 0),  -- agreed price, frozen
  kind         text not null check (kind in ('trial', 'paid', 'transition', 'manual')),
  starts_at    timestamptz not null default now(),
  ends_at      timestamptz not null,
  suspended_at timestamptz,
  created_at   timestamptz not null default now(),
  check (ends_at > starts_at),
  constraint subscriptions_no_overlap
    exclude using gist (group_id with =, tstzrange(starts_at, ends_at) with &&)
);

create function public._current_capacity(p_group uuid) returns int
language sql stable security definer set search_path = '' as $$
  select capacity from public.subscriptions
  where group_id = p_group and suspended_at is null and now() >= starts_at and now() < ends_at;
$$;

-- true only with a running subscription that is big enough for the group
create function public.has_access() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select count(*) from public.group_members where group_id = public.my_group_id())
                  <= public._current_capacity(public.my_group_id()), false);
$$;

-- ---- capacity and invitations follow the subscription -----------------------
create or replace function public.enforce_group_size() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.watch_groups where id = new.group_id for update;
  if (select count(*) from public.group_members where group_id = new.group_id)
     >= coalesce(public._current_capacity(new.group_id), 1) then
    raise exception 'group_full';
  end if;
  return new;
end; $$;

create or replace function public._make_invitation(p_group uuid, p_user uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v_code text;
begin
  if public._current_capacity(p_group) is null then return null; end if;
  loop
    v_code := public._new_invite_code();
    begin
      insert into public.group_invitations (code, group_id, created_by) values (v_code, p_group, p_user);
      return v_code;
    exception when unique_violation then
      select code into v_code from public.group_invitations where group_id = p_group and used_at is null;
      if found then return v_code; end if;
    end;
  end loop;
end; $$;

create function public._invite_on_subscription() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.group_id is not null and (select count(*) from public.group_members where group_id = new.group_id) < new.capacity then
    perform public._make_invitation(new.group_id, (select owner_id from public.watch_groups where id = new.group_id));
  end if;
  return null;
end; $$;
create trigger subscriptions_invite after insert on public.subscriptions
  for each row execute function public._invite_on_subscription();

-- ---- video links: only readable with access ---------------------------------
create table public.episode_sources (
  video_id text primary key,
  url      text not null check (url like 'https://%')
);

-- ---- privileges and row level security --------------------------------------
revoke all on public.plans, public.subscriptions, public.ownership_transfers, public.episode_sources
  from anon, authenticated;
grant select on public.plans, public.subscriptions, public.ownership_transfers, public.episode_sources to authenticated;
alter table public.plans enable row level security;
alter table public.subscriptions enable row level security;
alter table public.ownership_transfers enable row level security;
alter table public.episode_sources enable row level security;
create policy "enabled plans" on public.plans for select to authenticated using (enabled);
create policy "own group subscriptions" on public.subscriptions for select to authenticated
  using (group_id = (select public.my_group_id()));
create policy "own group transfers" on public.ownership_transfers for select to authenticated
  using (group_id = (select public.my_group_id()));
create policy "subscribers read sources" on public.episode_sources for select to authenticated
  using ((select public.has_access()));

revoke execute on function public._owner_on_join(), public._owner_on_leave(), public.transfer_ownership(text),
  public._current_capacity(uuid), public.has_access(), public._invite_on_subscription()
  from public, anon, authenticated;
grant execute on function public.transfer_ownership(text), public.has_access() to authenticated;

-- episode channels (playback sync) need access; the lobby stays open to the group
drop policy "group members receive realtime" on realtime.messages;
drop policy "group members send realtime" on realtime.messages;
create policy "group members receive realtime" on realtime.messages for select to authenticated
  using (extension in ('broadcast', 'presence') and public.topic_in_my_group((select realtime.topic()))
         and (split_part((select realtime.topic()), ':', 3) <> 'e' or (select public.has_access())));
create policy "group members send realtime" on realtime.messages for insert to authenticated
  with check (extension in ('broadcast', 'presence') and public.topic_in_my_group((select realtime.topic()))
              and (split_part((select realtime.topic()), ':', 3) <> 'e' or (select public.has_access())));
