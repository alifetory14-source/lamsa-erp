-- للاختبار المحلي فقط: يحاكي ما توفره Supabase. لا يُطبَّق على الخادم الحقيقي.
do $$ begin
  if not exists(select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
end $$;
create schema extensions; grant usage on schema extensions to public;
create schema auth;
do $$ begin if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if; if not exists(select 1 from pg_roles where rolname='authenticator') then create role authenticator login password 'local' noinherit; end if; grant anon,authenticated,service_role to authenticator; end $$;
alter default privileges in schema public grant all on tables to anon,authenticated,service_role;
alter default privileges in schema public grant all on functions to anon,authenticated,service_role;
alter default privileges in schema public grant all on sequences to anon,authenticated,service_role;
create table auth.users(id uuid primary key default gen_random_uuid(), email text unique, encrypted_password text, banned_until timestamptz, raw_user_meta_data jsonb default '{}');
create function auth.uid() returns uuid language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claim.sub',true),''),nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid $$;
grant usage on schema auth to authenticated, anon;
