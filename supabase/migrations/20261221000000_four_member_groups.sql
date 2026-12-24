-- Course Together 4.2.0 - groups hold up to four people.
-- Changes functions only (no table changes, no data deleted). Safe to run more than once.
-- One invitation code now stays valid until the group is full.

create or replace function public.enforce_group_size()
returns trigger language plpgsql set search_path = '' as $$
begin
  -- the lock serializes concurrent joins, so the count below is always current
  perform 1 from public.watch_groups where id = new.group_id for update;
  if (select count(*) from public.group_members where group_id = new.group_id) >= 4 then
    raise exception 'group_full';
  end if;
  return new;
end;
$$;

create or replace function public.join_group(p_code text)
returns uuid language plpgsql security definer set search_path = '' as $$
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

  select * into v_inv from public.group_invitations where code = v_code for update;
  if not found then raise exception 'invalid_code'; end if;
  if v_inv.used_at is not null then
    if (select count(*) from public.group_members where group_id = v_inv.group_id) >= 4 then
      raise exception 'group_full';
    end if;
    raise exception 'invalid_code';
  end if;

  insert into public.group_members (user_id, group_id) values (v_uid, v_inv.group_id);
  if (select count(*) from public.group_members where group_id = v_inv.group_id) >= 4 then
    update public.group_invitations set used_by = v_uid, used_at = now() where code = v_code;
  end if;
  return v_inv.group_id;
end;
$$;

create or replace function public.leave_group()
returns void language plpgsql security definer set search_path = '' as $$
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

  select user_id into v_remaining from public.group_members where group_id = v_group order by joined_at limit 1;
  if v_remaining is null then
    delete from public.watch_groups where id = v_group;
  else
    -- replace the open code, so the person who left can't walk back in with it
    delete from public.group_invitations where group_id = v_group and used_at is null;
    perform public._make_invitation(v_group, v_remaining);
  end if;
end;
$$;

create or replace function public.regenerate_invitation()
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_uid   uuid := auth.uid();
  v_group uuid;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  select group_id into v_group from public.group_members where user_id = v_uid;
  if not found then raise exception 'not_in_group'; end if;

  perform 1 from public.watch_groups where id = v_group for update;
  if (select count(*) from public.group_members where group_id = v_group) >= 4 then
    raise exception 'group_full';
  end if;
  delete from public.group_invitations where group_id = v_group and used_at is null;
  return public._make_invitation(v_group, v_uid);
end;
$$;

-- existing pairs have no open code (it was used up): give them one for the new seats
select public._make_invitation(m.group_id, (array_agg(m.user_id order by m.joined_at))[1])
from public.group_members m
where not exists (select 1 from public.group_invitations i where i.group_id = m.group_id and i.used_at is null)
group by m.group_id
having count(*) between 2 and 3;
