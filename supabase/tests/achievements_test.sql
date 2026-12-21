-- Run on a fresh stub database after all migrations and the catalog.
\set ON_ERROR_STOP 1
insert into auth.users(email, raw_user_meta_data) values ('aaa@users.watchtogether.app','{"username":"aaa"}'),('bbb@users.watchtogether.app','{"username":"bbb"}'),('ccc@users.watchtogether.app','{"username":"ccc"}');
select id as a from auth.users where email like 'aaa%' \gset
select id as b from auth.users where email like 'bbb%' \gset
select id as c from auth.users where email like 'ccc%' \gset
set role authenticated;
select set_config('request.jwt.claim.sub', :'a', false);
select create_group() ->> 'invite_code' as code \gset
select set_config('request.jwt.claim.sub', :'b', false);
select join_group(:'code') as g \gset
insert into group_course_progress(group_id,video_id,fraction,duration_seconds) values (:'g','py-3',1,100);
do $$ begin if (select count(*) from jsonb_array_elements(achievements_overview()->'items') x where x->>'unlocked_at' is not null) <> 0
  then raise 'fabricated progress unlocked something'; end if; end $$;
select record_watch('py-3', true);
reset role; update watch_sessions set beat = beat - interval '40 seconds'; set role authenticated;
select record_watch('py-3');
reset role; update watch_time set seconds = 90; set role authenticated;
select achievements_overview() is not null;
select achievements_overview() is not null;
do $$ begin
  if (select count(*) from group_achievements where achievement_id = 'first_steps') <> 1 then raise 'no unlock'; end if;
  if (select count(*) from achievement_notifications) <> 1 then raise 'own notification'; end if;
  perform seen_achievements(array['first_steps']);
  if jsonb_array_length(achievements_overview()->'unseen') <> 0 then raise 'seen'; end if;
  begin insert into group_achievements select group_id, 'month', now() from group_achievements limit 1; raise 'client insert allowed';
  exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub', :'c', false);
select create_group() is not null;
do $$ begin if (select count(*) from group_achievements) <> 0 then raise 'isolation'; end if; end $$;
\echo ALL PASSED
