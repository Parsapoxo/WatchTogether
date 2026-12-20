-- OPTIONAL. Copies the old shared chat (public.messages) into ONE group's chat.
-- Run it in the SQL Editor AFTER both friends have registered and joined the same group.
-- The old messages are only copied (never changed or deleted).
--
-- STEP 1 - look at who wrote the old messages (run this alone first):
--
--   select sender_id, name, count(*) as messages, min(created_at), max(created_at)
--   from public.messages group by 1, 2 order by 3 desc;
--
--   One person can show up several times (different browsers or phones = different sender_id).
--
-- STEP 2 - fill the list below: one line per OLD sender_id, with the NEW username of that person
--   (usernames are not case-sensitive). Old senders you leave out are NOT imported.
--   Then run this whole file.
--
-- Old edits, deletes and reactions are kept working: their references are rewritten to the new ids.

drop table if exists legacy_map;
drop table if exists legacy_users;
create temp table legacy_map (legacy_id text primary key, username text not null);

insert into legacy_map (legacy_id, username) values
  ('c-REPLACE-OLD-SENDER-ID-1', 'REPLACE-USERNAME-1'),
  ('c-REPLACE-OLD-SENDER-ID-2', 'REPLACE-USERNAME-1'),   -- same person, another device
  ('c-REPLACE-OLD-SENDER-ID-3', 'REPLACE-USERNAME-2');

do $$
declare
  v_groups  int;
  v_group   uuid;
  v_missing text;
  v_added   int;
begin
  -- every name must be a real account
  select string_agg(distinct m.username, ', ') into v_missing
  from legacy_map m left join public.profiles p on lower(p.username) = lower(m.username)
  where p.id is null;
  if v_missing is not null then
    raise exception 'No account with these usernames: %', v_missing;
  end if;

  -- all of them must be in the same group
  select count(distinct gm.group_id), min(gm.group_id::text)::uuid into v_groups, v_group
  from legacy_map m
  join public.profiles p on lower(p.username) = lower(m.username)
  join public.group_members gm on gm.user_id = p.id;
  if v_groups <> 1 then
    raise exception 'The listed people must all be members of exactly one same group (found % groups)', v_groups;
  end if;

  create temp table legacy_users as
    select m.legacy_id, p.id as user_id
    from legacy_map m join public.profiles p on lower(p.username) = lower(m.username);

  insert into public.chat_messages (group_id, video_id, sender_id, name, body, created_at)
  select v_group, o.video_id, u.user_id, '', n.body, o.created_at
  from public.messages o
  join legacy_users u on u.legacy_id = o.sender_id
  -- edits / deletes / reactions point at "<old sender id>@<time>": point them at the new id
  cross join lateral (
    select case
      when o.body ~ '^\[(edit|del|react)\][^@\n|]+@'
      then regexp_replace(
             o.body, '^(\[(?:edit|del|react)\])[^@\n|]+@',
             '\1' || coalesce((select lu.user_id::text from legacy_users lu
                               where lu.legacy_id = substring(o.body from '^\[(?:edit|del|react)\]([^@\n|]+)@')),
                              'unknown') || '@')
      else o.body end as body
  ) n
  where not exists (   -- running the file twice does not duplicate anything
    select 1 from public.chat_messages c
    where c.group_id = v_group and c.video_id = o.video_id
      and c.sender_id = u.user_id and c.created_at = o.created_at and c.body = n.body);

  get diagnostics v_added = row_count;
  raise notice 'Imported % messages into group %', v_added, v_group;
end;
$$;

drop table if exists legacy_map;
drop table if exists legacy_users;
