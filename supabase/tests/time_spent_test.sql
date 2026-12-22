-- Run on a fresh stub database after all migrations.
\set ON_ERROR_STOP 1
insert into auth.users(email, raw_user_meta_data) values ('aaa@users.watchtogether.app','{"username":"aaa"}'),('bbb@users.watchtogether.app','{"username":"bbb"}'),('ccc@users.watchtogether.app','{"username":"ccc"}');
insert into achievement_episodes(video_id, course_id) values ('x-1','x') on conflict do nothing;
select id as a from auth.users where email like 'aaa%' \gset
select id as b from auth.users where email like 'bbb%' \gset
select id as c from auth.users where email like 'ccc%' \gset
set role authenticated;
select set_config('request.jwt.claim.sub', :'a', false);
select create_group() ->> 'invite_code' as code \gset
select set_config('request.jwt.claim.sub', :'b', false);
select join_group(:'code') as g \gset
-- both members play the same episode at once, 40 s each
select record_watch('x-1', true);
select set_config('request.jwt.claim.sub', :'a', false);
select record_watch('x-1', true);
reset role; update watch_sessions set beat = beat - interval '40 seconds'; set role authenticated;
select record_watch('x-1');
select set_config('request.jwt.claim.sub', :'b', false);
select record_watch('x-1');
reset role;
insert into watch_log(group_id, user_id, day, seconds)
  select :'g', null, date_trunc('week', now() at time zone 'Asia/Tehran')::date - 1, 500;
set role authenticated;
do $$ declare j json := time_spent(); begin
  if (j->>'week')::int not between 78 and 82 or (j->>'lastWeek')::int <> 500 then raise 'totals %', j; end if;
  begin insert into watch_log(group_id, day, seconds) values (my_group_id(), current_date, 9); raise 'client insert allowed';
  exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub', :'c', false);
select create_group() is not null;
do $$ begin
  if (time_spent()->>'week')::int <> 0 or exists (select 1 from watch_log) then raise 'other group visible'; end if;
end $$;
\echo TIME SPENT OK

-- goal achievements: 7 goal days in a row and 4 full weeks in a row
reset role;
delete from watch_log where group_id = :'g';
insert into watch_log(group_id, day, seconds)
  select :'g', date '2026-11-02' + i, 1800 from generate_series(0, 27) i;  -- 30 min x 7 = 3.5 h a week
do $$ declare m jsonb; begin
  select _time_metrics(group_id) into m from watch_log limit 1;
  if m <> '{"goal_days":28,"goal_weeks":4,"goal_day_streak":28,"goal_week_streak":4}'::jsonb then raise 'metrics %', m; end if;
end $$;
set role authenticated;
select set_config('request.jwt.claim.sub', :'a', false);
do $$ begin
  if (select count(*) from jsonb_array_elements(achievements_overview()->'items') x
      where x->>'id' like 'goal%' and x->>'unlocked_at' is not null) <> 5 then raise 'unlocks'; end if;
end $$;
\echo GOAL ACHIEVEMENTS OK
