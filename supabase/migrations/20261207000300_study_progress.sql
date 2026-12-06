begin;

-- Existing library reads include these fields. Content edits leave them untouched.
alter table public.cards add column first_review timestamptz,
  add column last_review timestamptz, add column difficult boolean,
  add check ((first_review is null) = (last_review is null) and first_review <= last_review);

create table public.applied_study_events (
  owner_id uuid not null references auth.users on delete cascade,
  event_id uuid not null,
  missing_card text,
  applied_at timestamptz not null default now(),
  primary key (owner_id,event_id)
);
alter table public.applied_study_events enable row level security;
revoke all on public.applied_study_events from public, anon, authenticated;

create function public.apply_study_events(account uuid, events jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare e jsonb; missing jsonb := '[]'; earliest timestamptz; latest timestamptz;
begin
  if account is distinct from auth.uid() or public.is_recall_owner() is not true then raise insufficient_privilege; end if;
  if jsonb_typeof(events) is distinct from 'array' or jsonb_array_length(events)>200 then raise exception 'Invalid study batch'; end if;
  -- Serialize batches per owner, including duplicate deliveries from different tabs.
  perform 1 from public.library_versions where owner_id=account for update;
  for e in select value from jsonb_array_elements(events) loop
    if not (e ?& array['id','card','kind']) or e->>'kind' not in ('review','flag','seed') then raise exception 'Invalid study event'; end if;
    insert into public.applied_study_events(owner_id,event_id) values(account,(e->>'id')::uuid) on conflict do nothing;
    if not found then
      missing := missing || coalesce((select jsonb_build_array(missing_card) from public.applied_study_events
        where owner_id=account and event_id=(e->>'id')::uuid and missing_card is not null),'[]'::jsonb);
      continue;
    end if;
    earliest := (e->>'first')::timestamptz;
    latest := (e->>'last')::timestamptz;
    if (earliest is null) <> (latest is null) or earliest > latest or
        (e->>'kind'='review' and latest is null) or
        (e->>'kind'='flag' and jsonb_typeof(e->'difficult') is distinct from 'boolean') then raise exception 'Invalid study progress'; end if;
    update public.cards set
      first_review=least(first_review,earliest), last_review=greatest(last_review,latest),
      difficult=case e->>'kind' when 'flag' then (e->>'difficult')::boolean
        when 'seed' then coalesce(difficult,(e->>'difficult')::boolean) else difficult end
      where owner_id=account and id=e->>'card';
    if not found then
      update public.applied_study_events set missing_card=e->>'card' where owner_id=account and event_id=(e->>'id')::uuid;
      missing:=missing||jsonb_build_array(e->>'card');
    end if;
  end loop;
  return missing;
end $$;

-- Preserve progress on newly imported cards in the same transaction as the library import.
create function public.save_library_with_progress(expected bigint, changes jsonb) returns bigint
language plpgsql security invoker set search_path='' as $$
declare version bigint; batch jsonb;
begin
  version := public.save_library(expected,changes);
  for batch in select jsonb_agg(value order by n) from jsonb_array_elements(changes->'initialProgress')
      with ordinality as seeds(value,n) group by (n-1)/200 loop
    perform public.apply_study_events(auth.uid(),batch);
  end loop;
  return version;
end $$;
revoke all on function public.apply_study_events(uuid,jsonb),public.save_library_with_progress(bigint,jsonb) from public,anon;
grant execute on function public.apply_study_events(uuid,jsonb),public.save_library_with_progress(bigint,jsonb) to authenticated;
commit;
