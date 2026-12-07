begin;

create or replace function public.recall_before_user_created(event jsonb)
returns jsonb language sql stable set search_path = '' as $$
  select case when event #>> '{user,app_metadata,provider}' = 'google'
    and lower(event #>> '{user,email}') = 'tjvina0151@gmail.com'
    then '{}'::jsonb
    else '{"error":{"http_code":403,"message":"This account is not approved for WaniKnow? access."}}'::jsonb end;
$$;
revoke all on function public.recall_before_user_created(jsonb) from public, anon, authenticated;
grant usage on schema public to supabase_auth_admin;
grant execute on function public.recall_before_user_created(jsonb) to supabase_auth_admin;

-- Evaluate the caller's verified Google identity, including users created before the hook.
create or replace function public.is_recall_owner()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.identities i
    join auth.users u on u.id = i.user_id
    where u.id = auth.uid()
      and lower(u.email) = 'tjvina0151@gmail.com'
      and i.provider = 'google'
      and lower(i.identity_data->>'email') = lower(u.email)
      and i.identity_data->>'email_verified' = 'true'
      and auth.jwt()->'amr' @> '[{"method":"oauth"}]'::jsonb
  );
$$;
revoke all on function public.is_recall_owner() from public, anon;
grant execute on function public.is_recall_owner() to authenticated;

commit;
