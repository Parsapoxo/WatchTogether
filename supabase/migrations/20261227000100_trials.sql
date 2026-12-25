-- Course Together 5.1.0: one three-day trial per user, per e-mail and per group.
-- user_contacts is written only by the server (the e-mail verification function).
create table public.user_contacts (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  email       text not null check (email = lower(btrim(email))),
  verified_at timestamptz
);

-- No foreign keys on purpose: trial history must survive deleted accounts and groups.
create table public.trial_groups (
  group_id   uuid primary key,
  started_by uuid not null,
  plan_id    text not null references public.plans (id),
  started_at timestamptz not null default now()
);
create table public.trial_users (
  user_id  uuid primary key,
  email    text unique,
  group_id uuid not null,
  used_at  timestamptz not null default now()
);

create function public.start_trial(p_plan text) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid(); v_group uuid; v_plan public.plans; v_email text;
  v_end timestamptz := now() + interval '3 days';
begin
  -- the group row lock serializes concurrent requests; the unique keys are the backstop
  select id into v_group from public.watch_groups
    where id = public.my_group_id() and owner_id = v_uid for update;
  if not found then raise exception 'not_owner'; end if;
  select * into v_plan from public.plans where id = p_plan and enabled;
  if not found then raise exception 'invalid_plan'; end if;
  select email into v_email from public.user_contacts where user_id = v_uid and verified_at is not null;
  if v_email is null then raise exception 'email_not_verified'; end if;
  if (select count(*) from public.group_members where group_id = v_group) > v_plan.capacity then
    raise exception 'plan_too_small';
  end if;
  if exists (select 1 from public.subscriptions where group_id = v_group)
     or exists (select 1 from public.trial_groups where group_id = v_group)
     or exists (select 1 from public.trial_users t where t.user_id = v_uid or t.email = v_email) then
    raise exception 'trial_used';
  end if;

  begin
    insert into public.trial_groups (group_id, started_by, plan_id) values (v_group, v_uid, p_plan);
    insert into public.trial_users (user_id, email, group_id) values (v_uid, v_email, v_group);
  exception when unique_violation then
    raise exception 'trial_used';
  end;
  -- everyone who benefits has used their trial
  insert into public.trial_users (user_id, email, group_id)
    select m.user_id, c.email, v_group from public.group_members m
    left join public.user_contacts c on c.user_id = m.user_id and c.verified_at is not null
    where m.group_id = v_group and m.user_id <> v_uid
    on conflict do nothing;
  insert into public.subscriptions (group_id, plan_id, capacity, price_toman, kind, ends_at)
    values (v_group, p_plan, v_plan.capacity, 0, 'trial', v_end);
  return v_end;
end; $$;

-- joining a group during its trial also counts
create function public._trial_on_join() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.subscriptions where group_id = new.group_id and kind = 'trial'
             and now() >= starts_at and now() < ends_at) then
    insert into public.trial_users (user_id, email, group_id)
    values (new.user_id, (select email from public.user_contacts
                          where user_id = new.user_id and verified_at is not null), new.group_id)
    on conflict do nothing;
  end if;
  return null;
end; $$;
create trigger group_members_trial after insert on public.group_members
  for each row execute function public._trial_on_join();

revoke all on public.user_contacts, public.trial_groups, public.trial_users from anon, authenticated;
grant select on public.user_contacts to authenticated;
alter table public.user_contacts enable row level security;
alter table public.trial_groups enable row level security;
alter table public.trial_users enable row level security;
create policy "own contact" on public.user_contacts for select to authenticated using (user_id = auth.uid());
revoke execute on function public.start_trial(text), public._trial_on_join() from public, anon, authenticated;
grant execute on function public.start_trial(text) to authenticated;
