begin;

-- Update the deployed signup message while preserving the configured hook and access rules.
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

commit;
