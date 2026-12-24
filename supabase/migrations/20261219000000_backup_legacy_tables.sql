-- Course Together 4.0.0 - step 1 of 2: back up the legacy shared tables.
--
-- Non-destructive: it only COPIES `progress` and `messages` into backup tables.
-- The originals are not touched, so the live (main) site keeps working.
-- The backups have row level security on and no policies, so the public API
-- (anon / authenticated keys) cannot read them; only the dashboard / service role can.
-- On a brand-new project that never had the legacy tables, this step does nothing.

do $$
begin
  if to_regclass('public.progress') is not null then
    create table if not exists public.backup_progress_20261219 as table public.progress;
    alter table public.backup_progress_20261219 enable row level security;
    revoke all on public.backup_progress_20261219 from anon, authenticated;
  end if;

  if to_regclass('public.messages') is not null then
    create table if not exists public.backup_messages_20261219 as table public.messages;
    alter table public.backup_messages_20261219 enable row level security;
    revoke all on public.backup_messages_20261219 from anon, authenticated;
  end if;
end;
$$;
