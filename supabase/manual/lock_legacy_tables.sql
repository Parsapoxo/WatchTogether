-- RUN THIS AT MERGE TIME (when the new version goes live on main), NOT BEFORE.
--
-- The legacy `progress` and `messages` tables were created with "anyone can read / write"
-- policies. Once the site is public, anyone holding the (public) anon key could read the
-- old shared chat, so they must be closed. Doing it earlier would break the live site.
-- The data is NOT deleted: it stays in the tables (and in the backup_* copies).

do $$
declare r record;
begin
  for r in select policyname, tablename from pg_policies
           where schemaname = 'public' and tablename in ('progress', 'messages')
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end;
$$;

do $$
begin
  if to_regclass('public.progress') is not null then
    alter table public.progress enable row level security;
    revoke all on public.progress from anon, authenticated;
  end if;
  if to_regclass('public.messages') is not null then
    alter table public.messages enable row level security;
    revoke all on public.messages from anon, authenticated;
  end if;
end;
$$;

-- Also in the dashboard: Realtime -> Settings -> turn OFF "Allow public access",
-- so only private (group-authorized) channels work.
