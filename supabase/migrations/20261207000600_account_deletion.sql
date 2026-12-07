begin;

-- Check the session that signed this request. Refreshing a JWT keeps its session ID.
create function public.authorize_account_deletion(expected_owner uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare caller uuid := auth.uid();
begin
  if caller is null or expected_owner is distinct from caller then raise insufficient_privilege; end if;
  -- A retry with a still-valid signed token can acknowledge a lost success response.
  if not exists (select from auth.users where id=caller) then
    return jsonb_build_object('status','deleted','owner',caller);
  end if;
  if public.is_recall_owner() is not true then raise insufficient_privilege; end if;
  if not exists (
    select from auth.sessions s where s.user_id=caller
      and s.id=(auth.jwt()->>'session_id')::uuid
      and s.created_at between now()-interval '5 minutes' and now()
      and (s.not_after is null or s.not_after>now())
  ) then return jsonb_build_object('status','reauthenticate'); end if;
  return jsonb_build_object('status','authorized','owner',caller);
end $$;
revoke all on function public.authorize_account_deletion(uuid) from public,anon;
grant execute on function public.authorize_account_deletion(uuid) to authenticated;
commit;
