begin;

-- Reuse the branded table when it already exists; also support fresh installations.
-- Existing tables must have a unique, non-null email column with normalized values.
create table if not exists public.waniknow_approved_google_accounts (
  email text primary key check (email <> '' and email = lower(btrim(email)))
);

lock table public.waniknow_approved_google_accounts in access exclusive mode;
alter table public.waniknow_approved_google_accounts enable row level security;
revoke all on public.waniknow_approved_google_accounts from public, anon, authenticated;

do $$
begin
  if exists (
    select from public.waniknow_approved_google_accounts
    where email is null or email = '' or email <> lower(btrim(email))
  ) then
    raise exception 'The WaniKnow allowlist contains blank or unnormalized emails. Correct them before retrying.';
  end if;

  if to_regclass('public.recall_approved_google_accounts') is not null then
    lock table public.recall_approved_google_accounts in access exclusive mode;
    insert into public.waniknow_approved_google_accounts (email)
      select email from public.recall_approved_google_accounts
      on conflict (email) do nothing;
  end if;
end $$;

-- Keep the configured hook and RPC names, changing only their table dependency.
create or replace function public.recall_before_user_created(event jsonb)
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when event #>> '{user,app_metadata,provider}' = 'google'
    and exists (
      select 1 from public.waniknow_approved_google_accounts
      where email = lower(event #>> '{user,email}')
    )
    then '{}'::jsonb
    else '{"error":{"http_code":403,"message":"This account is not approved for WaniKnow? access."}}'::jsonb end;
$$;
revoke all on function public.recall_before_user_created(jsonb) from public, anon, authenticated;
grant execute on function public.recall_before_user_created(jsonb) to supabase_auth_admin;

create or replace function public.is_recall_owner()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.identities i
    join auth.users u on u.id = i.user_id
    join public.waniknow_approved_google_accounts a on a.email = lower(u.email)
    where u.id = auth.uid()
      and i.provider = 'google'
      and lower(i.identity_data->>'email') = a.email
      and i.identity_data->>'email_verified' = 'true'
      and auth.jwt()->'amr' @> '[{"method":"oauth"}]'::jsonb
  );
$$;
revoke all on function public.is_recall_owner() from public, anon;
grant execute on function public.is_recall_owner() to authenticated;

-- SQL-string and PL/pgSQL bodies can reference tables without catalog dependencies.
-- Abort rather than silently breaking additional functions created outside this repo.
do $$
declare remaining_functions text;
begin
  select string_agg(p.oid::regprocedure::text, ', ' order by p.oid::regprocedure::text)
    into remaining_functions
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and position('recall_approved_google_accounts' in p.prosrc) > 0;
  if remaining_functions is not null then
    raise exception 'Additional functions reference the old allowlist: %. Update them before retrying.', remaining_functions;
  end if;
end $$;

-- RESTRICT also prevents removal if a view, foreign key or other tracked dependency remains.
drop table if exists public.recall_approved_google_accounts restrict;

commit;
