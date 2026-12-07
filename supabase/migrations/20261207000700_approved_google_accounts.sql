begin;

create table public.recall_approved_google_accounts (
  email text primary key check (email <> '' and email = lower(btrim(email)))
);
alter table public.recall_approved_google_accounts enable row level security;
revoke all on public.recall_approved_google_accounts from public, anon, authenticated;

insert into public.recall_approved_google_accounts (email) values ('tjvina0151@gmail.com');

create or replace function public.recall_before_user_created(event jsonb)
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when event #>> '{user,app_metadata,provider}' = 'google'
    and exists (
      select 1 from public.recall_approved_google_accounts
      where email = lower(event #>> '{user,email}')
    )
    then '{}'::jsonb
    else '{"error":{"http_code":403,"message":"This account is not approved for WaniKnow? access."}}'::jsonb end;
$$;

create or replace function public.is_recall_owner()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.identities i
    join auth.users u on u.id = i.user_id
    join public.recall_approved_google_accounts a on a.email = lower(u.email)
    where u.id = auth.uid()
      and i.provider = 'google'
      and lower(i.identity_data->>'email') = a.email
      and i.identity_data->>'email_verified' = 'true'
      and auth.jwt()->'amr' @> '[{"method":"oauth"}]'::jsonb
  );
$$;

commit;
