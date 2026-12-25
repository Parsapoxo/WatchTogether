-- Course Together 5.2.0: verified e-mail addresses. Adds two tables; touches no existing data.
-- Codes are issued and checked only by the send-code Edge Function (service role).
create table public.user_contacts (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  email       text not null check (email = lower(btrim(email))),
  verified_at timestamptz
);
create table public.email_codes (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  email        text not null,
  code_hash    bytea,
  expires_at   timestamptz not null,
  attempts     int not null default 0,
  sent_at      timestamptz not null,
  window_start timestamptz not null,
  sends        int not null default 1
);
revoke all on public.user_contacts, public.email_codes from anon, authenticated;
grant select on public.user_contacts to authenticated;
alter table public.user_contacts enable row level security;
alter table public.email_codes enable row level security;
create policy "own contact" on public.user_contacts for select to authenticated using (user_id = auth.uid());

-- returns {code} or {error}
create function public.issue_email_code(p_user uuid, p_email text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_row public.email_codes; v_code text;
  v_fresh boolean;
begin
  if length(v_email) > 254 or v_email !~ '^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$' then
    return jsonb_build_object('error', 'invalid_email');
  end if;
  -- one issuer at a time, so the limits below cannot be raced
  perform pg_advisory_xact_lock(hashtext('issue_email_code'));
  select * into v_row from public.email_codes where user_id = p_user;
  if v_row.sent_at > now() - interval '60 seconds' then
    return jsonb_build_object('error', 'wait');
  end if;
  v_fresh := v_row.user_id is null or v_row.window_start < now() - interval '1 day';
  if (not v_fresh and v_row.sends >= 5)
     or (select coalesce(sum(sends), 0) from public.email_codes
         where email = v_email and window_start > now() - interval '1 day') >= 5
     or (select coalesce(sum(sends), 0) from public.email_codes
         where window_start > now() - interval '1 day') >= 300 then
    return jsonb_build_object('error', 'too_many');
  end if;
  v_code := lpad((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 7))::bit(28)::int % 1000000)::text, 6, '0');
  insert into public.email_codes (user_id, email, code_hash, expires_at, sent_at, window_start)
  values (p_user, v_email, sha256(convert_to(p_user::text || v_code, 'utf8')),
          now() + interval '10 minutes', now(), now())
  on conflict (user_id) do update set
    email = excluded.email, code_hash = excluded.code_hash, expires_at = excluded.expires_at,
    attempts = 0, sent_at = now(),
    window_start = case when v_fresh then now() else email_codes.window_start end,
    sends = case when v_fresh then 1 else email_codes.sends + 1 end;
  return jsonb_build_object('code', v_code, 'email', v_email);
end; $$;

-- returns 'ok', 'wrong' or 'expired' (no exceptions, so failed attempts stay counted)
create function public.verify_email_code(p_user uuid, p_code text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_row public.email_codes;
begin
  select * into v_row from public.email_codes where user_id = p_user for update;
  if v_row.code_hash is null or v_row.expires_at < now() or v_row.attempts >= 5 then return 'expired'; end if;
  if v_row.code_hash <> sha256(convert_to(p_user::text || coalesce(p_code, ''), 'utf8')) then
    update public.email_codes set attempts = attempts + 1 where user_id = p_user;
    return 'wrong';
  end if;
  update public.email_codes set code_hash = null where user_id = p_user;
  insert into public.user_contacts (user_id, email, verified_at) values (p_user, v_row.email, now())
    on conflict (user_id) do update set email = excluded.email, verified_at = now();
  return 'ok';
end; $$;

revoke execute on function public.issue_email_code(uuid, text), public.verify_email_code(uuid, text)
  from public, anon, authenticated;
grant execute on function public.issue_email_code(uuid, text), public.verify_email_code(uuid, text) to service_role;
