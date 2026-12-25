-- Test helper only (never run on Supabase): every new group gets a Squad subscription, so
-- the tests written before 5.0 run with full access.
create function public._test_grant() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.subscriptions (group_id, plan_id, capacity, price_toman, kind, ends_at)
  values (new.id, 'squad', 4, 0, 'manual', now() + interval '30 days');
  return null;
end; $$;
create trigger test_grant after insert on public.watch_groups for each row execute function public._test_grant();
