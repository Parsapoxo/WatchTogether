do $$ begin if not exists (select 1 from pg_roles where rolname=$q$anon$q$) then create role anon nologin; end if; if not exists (select 1 from pg_roles where rolname=$q$authenticated$q$) then create role authenticated nologin; end if; end $$;
do $$ begin if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin; end if; end $$;
grant usage on schema public to anon, authenticated, service_role;
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text unique, raw_user_meta_data jsonb default '{}');
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to anon, authenticated;
create schema realtime;
create table realtime.messages (id bigint generated always as identity primary key, topic text, extension text, payload jsonb);
create function realtime.topic() returns text language sql stable as $$ select nullif(current_setting('realtime.topic', true), '') $$;
alter table realtime.messages enable row level security;
grant usage on schema realtime to authenticated; grant select, insert on realtime.messages to authenticated;
create publication supabase_realtime;
-- legacy tables as in the README, with the old open policies
create table progress (video_id text primary key, fraction float8 not null default 0, updated_at timestamptz default now());
alter table progress enable row level security;
create policy "anyone can read progress" on progress for select using (true);
create policy "anyone can insert progress" on progress for insert with check (true);
create table messages (id bigint generated always as identity primary key, video_id text not null, sender_id text not null, name text not null, body text not null, created_at timestamptz default now());
alter table messages enable row level security;
create policy "anyone can read messages" on messages for select using (true);
insert into progress values ('py-1', .5), ('py-2', .2);
insert into messages (video_id, sender_id, name, body) values ('py-1','c-old','Old','hello old chat');
grant select, insert, update on progress, messages to anon, authenticated;

-- minimal stand-in for Supabase Storage (only what the avatar policies use)
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
grant usage on schema storage to authenticated;
grant select, insert, update, delete on storage.objects to authenticated;
