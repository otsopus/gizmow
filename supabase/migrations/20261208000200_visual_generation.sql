begin;

alter table public.cards add column source_evidence jsonb
  check (source_evidence is null or jsonb_typeof(source_evidence) = 'object');

-- One row for this app's Google project. It contains counters, never lecture data.
create table public.gemini_request_budget (
  singleton boolean primary key default true check (singleton),
  next_request_at timestamptz not null default now(),
  quota_day date not null default ((now() at time zone 'America/Los_Angeles')::date),
  requests_today integer not null default 0,
  input_tokens_today bigint not null default 0,
  output_tokens_today bigint not null default 0
);
insert into public.gemini_request_budget(singleton) values (true);
alter table public.gemini_request_budget enable row level security;
revoke all on public.gemini_request_budget from public, anon, authenticated;

create function public.reserve_gemini_request() returns jsonb
language plpgsql security definer set search_path='' as $$
declare budget public.gemini_request_budget; current_time_arg timestamptz := clock_timestamp();
  today date := (current_time_arg at time zone 'America/Los_Angeles')::date;
  reset_at timestamptz := ((today+1)::timestamp at time zone 'America/Los_Angeles');
begin
  if public.is_recall_owner() is not true then raise insufficient_privilege; end if;
  select * into strict budget from public.gemini_request_budget where singleton for update;
  if budget.quota_day <> today then
    update public.gemini_request_budget set quota_day=today,requests_today=0,input_tokens_today=0,output_tokens_today=0 where singleton;
    budget.requests_today := 0;
  end if;
  -- A conservative local ceiling; Google usage outside this app is not visible here.
  if budget.requests_today >= 500 then
    return jsonb_build_object('wait_seconds',greatest(1,ceil(extract(epoch from reset_at-current_time_arg))),'daily_limit',true);
  end if;
  if budget.next_request_at > current_time_arg then
    return jsonb_build_object('wait_seconds',ceil(extract(epoch from budget.next_request_at-current_time_arg)),'daily_limit',false);
  end if;
  -- 10 requests/minute, spaced evenly. Failed upstream calls consume a reservation too.
  update public.gemini_request_budget set next_request_at=current_time_arg+interval '6 seconds',requests_today=requests_today+1 where singleton;
  return jsonb_build_object('wait_seconds',0,'daily_limit',false);
end $$;

create function public.cooldown_gemini_requests(seconds_arg integer, daily_arg boolean default false) returns void
language plpgsql security definer set search_path='' as $$
declare current_time_arg timestamptz := clock_timestamp();
  today date := (current_time_arg at time zone 'America/Los_Angeles')::date;
begin
  if public.is_recall_owner() is not true then raise insufficient_privilege; end if;
  if seconds_arg is null or seconds_arg < 1 or seconds_arg > 86400 or daily_arg is null then raise exception 'Invalid cooldown'; end if;
  update public.gemini_request_budget set next_request_at=greatest(next_request_at,
    case when daily_arg then ((today+1)::timestamp at time zone 'America/Los_Angeles')
    else current_time_arg+make_interval(secs=>seconds_arg) end),
    requests_today=case when daily_arg then 500 else requests_today end
    where singleton;
end $$;

create function public.record_gemini_usage(input_arg integer, output_arg integer) returns void
language plpgsql security definer set search_path='' as $$
begin
  if public.is_recall_owner() is not true then raise insufficient_privilege; end if;
  if input_arg is null or output_arg is null or input_arg < 0 or output_arg < 0 or input_arg > 2000000 or output_arg > 2000000 then
    raise exception 'Invalid token counts';
  end if;
  update public.gemini_request_budget set input_tokens_today=input_tokens_today+input_arg,
    output_tokens_today=output_tokens_today+output_arg,
    -- Large pages slow the next reservation, targeting 200k input TPM with headroom.
    next_request_at=case when input_arg > 20000 then greatest(next_request_at,
      clock_timestamp()+make_interval(secs=>input_arg*60.0/200000)) else next_request_at end
    where singleton;
end $$;

-- The old claim remains available for deployed text-only clients during rollout.
create function public.claim_generation_v2(deck_key text, batch_no_arg integer, source_page integer,
  input_digest text, input_version_arg integer, fingerprint_arg text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare d public.decks;
begin
  if public.is_recall_owner() is not true then raise insufficient_privilege; end if;
  perform 1 from public.library_versions where owner_id=auth.uid() for update;
  select * into strict d from public.decks where owner_id=auth.uid() and id=deck_key;
  if input_version_arg is null or input_version_arg not in (1,2)
    or input_version_arg <> coalesce((d.generation->>'inputVersion')::integer,1) then
    raise exception 'Generation format changed. Refresh the app before retrying.';
  end if;
  if input_version_arg=2 and (fingerprint_arg is distinct from d.generation->>'fingerprint'
    or (d.generation->>'total')::integer <> cardinality(d.pages)
    or source_page is distinct from d.pages[batch_no_arg+1]) then
    raise exception 'Visual import does not match the original PDF and selected page.';
  end if;
  return public.claim_generation(deck_key,batch_no_arg,source_page,input_digest);
end $$;

revoke all on function public.reserve_gemini_request(),public.cooldown_gemini_requests(integer,boolean),
  public.record_gemini_usage(integer,integer),public.claim_generation_v2(text,integer,integer,text,integer,text) from public,anon;
grant execute on function public.reserve_gemini_request(),public.cooldown_gemini_requests(integer,boolean),
  public.record_gemini_usage(integer,integer),public.claim_generation_v2(text,integer,integer,text,integer,text) to authenticated;

-- Updated content-write functions follow below; existing study/history wrappers use these.

create or replace function public.finish_generation(deck_key text, batch_no_arg integer, lease_token uuid, source_page integer, generated jsonb)
returns integer language plpgsql security definer set search_path='' as $$
declare owner uuid := auth.uid(); inserted integer := 0; c jsonb; pos integer;
  concept text; seen text[] := '{}';
begin
  if public.is_recall_owner() is not true then raise insufficient_privilege; end if;
  perform 1 from public.library_versions where owner_id=owner for update;
  perform 1 from public.generation_batches where owner_id=owner and deck_id=deck_key and batch_no=batch_no_arg
    and lease=lease_token and saved is null and expires_at>now() for update;
  if not found then raise exception 'Batch lease expired'; end if;
  if generated is null then
    update public.generation_batches set expires_at=now() where owner_id=owner and lease=lease_token;
    return 0;
  end if;
  update public.decks set generation=jsonb_set(generation,'{completed}',to_jsonb(batch_no_arg+1))
    where owner_id=owner and id=deck_key and source_page=any(pages) and (generation->>'completed')::integer=batch_no_arg;
  if not found then raise exception 'Generation progress changed'; end if;
  select coalesce(max(position)+1,0) into pos from public.cards where owner_id=owner and deck_id=deck_key;
  for c in select value from jsonb_array_elements(generated) loop
    concept := md5(jsonb_build_array(lower(c->>'prompt'),lower(c->>'answer'))::text);
    if not(concept=any(seen)) and not exists(select from public.generation_batches where owner_id=owner and deck_id=deck_key and concept=any(concepts))
       and not exists(select from public.cards where owner_id=owner and deck_id=deck_key and lower(prompt)=lower(c->>'prompt') and lower(answer)=lower(c->>'answer')) then
      insert into public.cards(owner_id,id,deck_id,prompt,answer,wrong,pages,needs_review,position,source_evidence)
      values(owner,gen_random_uuid()::text,deck_key,c->>'prompt',c->>'answer',array(select jsonb_array_elements_text(c->'wrong')),array[source_page],coalesce((c->>'needs_review')::boolean,false) or coalesce(c#>>'{source_evidence,basis}'='visual',false),pos+inserted,nullif(c->'source_evidence','null'::jsonb));
      inserted:=inserted+1;
      seen:=array_append(seen,concept);
    end if;
  end loop;
  update public.generation_batches set saved=inserted, concepts=seen where owner_id=owner and lease=lease_token;
  update public.library_versions set revision=revision+1 where owner_id=owner;
  return inserted;
end $$;

create or replace function public.save_library(expected bigint, changes jsonb) returns bigint
language plpgsql security definer set search_path='' as $$
declare caller uuid := auth.uid(); next_revision bigint;
begin
  if public.is_recall_owner() is not true then raise insufficient_privilege; end if;
  insert into public.library_versions(owner_id) values(caller) on conflict do nothing;
  update public.library_versions set revision=revision+1 where owner_id=caller and revision=expected
    returning revision into next_revision;
  if not found then raise exception 'Library changed on another device. Review the refreshed library and retry.' using errcode='40001'; end if;
  delete from public.cards where owner_id=caller and id in (select jsonb_array_elements_text(changes->'cards'->'remove'));
  delete from public.decks where owner_id=caller and id in (select jsonb_array_elements_text(changes->'decks'->'remove'));
  delete from public.folders where owner_id=caller and id in (select jsonb_array_elements_text(changes->'folders'->'remove'));
  insert into public.folders select caller,f.id,f.name,f.position from jsonb_to_recordset(changes->'folders'->'put') as f(id text,name text,position integer)
    on conflict(owner_id,id) do update set name=excluded.name,position=excluded.position;
  insert into public.decks select caller,d.id,d.title,d.folder,d.filename,d.pages,d.generation,d.position
    from jsonb_to_recordset(changes->'decks'->'put') as d(id text,title text,folder text,filename text,pages integer[],generation jsonb,position integer)
    on conflict(owner_id,id) do update set title=excluded.title,folder=excluded.folder,filename=excluded.filename,pages=excluded.pages,generation=excluded.generation,position=excluded.position;
  insert into public.cards(owner_id,id,deck_id,prompt,answer,wrong,pages,needs_review,position,source_evidence) select caller,c.id,c.deck_id,c.prompt,c.answer,c.wrong,c.pages,c.needs_review,c.position,c.source_evidence
    from jsonb_to_recordset(changes->'cards'->'put') as c(id text,deck_id text,prompt text,answer text,wrong text[],pages integer[],needs_review boolean,position integer,source_evidence jsonb)
    on conflict(owner_id,id) do update set deck_id=excluded.deck_id,prompt=excluded.prompt,answer=excluded.answer,wrong=excluded.wrong,pages=excluded.pages,needs_review=excluded.needs_review,position=excluded.position,source_evidence=coalesce(excluded.source_evidence,cards.source_evidence);
  return next_revision;
end $$;

create or replace function public.restore_library_backup(account uuid, operation_id uuid, file_digest text, library jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare previous_digest text; folder_offset integer; deck_offset integer;
begin
  if account is distinct from auth.uid() or public.is_recall_owner() is not true then raise insufficient_privilege; end if;
  insert into public.library_versions(owner_id) values(account) on conflict do nothing;
  perform 1 from public.library_versions where owner_id=account for update;
  select r.file_digest into previous_digest from public.library_restores r
    where r.owner_id=account and r.operation_id=restore_library_backup.operation_id;
  if found then
    if previous_digest is distinct from file_digest then raise exception 'Restore request changed'; end if;
    return;
  end if;
  if jsonb_typeof(library->'folders') is distinct from 'array' or jsonb_typeof(library->'decks') is distinct from 'array'
      or jsonb_typeof(library->'attempts') is distinct from 'array' then raise exception 'Invalid backup'; end if;
  if exists (
    with folders as (select f->>'id' as id from jsonb_array_elements(library->'folders') f),
      decks as (select d->>'id' as id,d->>'folder' as folder,d->'cards' as cards from jsonb_array_elements(library->'decks') d),
      attempts as (select a->>'id' as id,a->>'deckId' as deck,a->>'parent' as parent from jsonb_array_elements(library->'attempts') a)
    select from decks d where jsonb_typeof(d.cards) is distinct from 'array' or
      (d.folder is not null and not exists(select from folders f where f.id=d.folder))
    union all select from attempts a where not exists(select from decks d where d.id=a.deck) or
      (a.parent is not null and not exists(select from attempts p where p.deck=a.deck and p.id=a.parent))
    union all select from attempts group by id having count(*)>1
  ) then raise exception 'Invalid backup records or links'; end if;
  insert into public.library_restores values(account,operation_id,file_digest);
  select coalesce(max(position)+1,0) into folder_offset from public.folders where owner_id=account;
  select coalesce(max(position)+1,0) into deck_offset from public.decks where owner_id=account;

  insert into public.folders(owner_id,id,name,position)
    select account,f->>'id',f->>'name',folder_offset+n-1
    from jsonb_array_elements(library->'folders') with ordinality as folders(f,n);
  insert into public.decks(owner_id,id,title,folder,filename,pages,generation,position)
    select account,d->>'id',d->>'title',d->>'folder',d->>'filename',
      array(select jsonb_array_elements_text(d->'pages')::integer),nullif(d->'generation','null'::jsonb),deck_offset+n-1
    from jsonb_array_elements(library->'decks') with ordinality as decks(d,n);
  insert into public.cards(owner_id,id,deck_id,prompt,answer,wrong,pages,needs_review,position,first_review,last_review,difficult,source_evidence)
    select account,c->>'id',d->>'id',c->>'prompt',c->>'answer',array(select jsonb_array_elements_text(c->'wrong')),
      array(select jsonb_array_elements_text(c->'pages')::integer),(c->>'needsReview')::boolean,n-1,
      (c->>'firstReview')::timestamptz,(c->>'lastReview')::timestamptz,(c->>'difficult')::boolean,nullif(c->'evidence','null'::jsonb)
    from jsonb_array_elements(library->'decks') d
    cross join lateral jsonb_array_elements(d->'cards') with ordinality as cards(c,n);
  if exists(select from jsonb_array_elements(library->'attempts') a join public.quiz_attempts old
            on old.owner_id=account and old.id=a->>'id') then raise exception 'Restored attempt ID already exists'; end if;
  if public.submit_quiz_attempts(account,library->'attempts') <> '[]'::jsonb then raise exception 'Invalid backup deck reference'; end if;
  update public.library_versions set revision=revision+1 where owner_id=account;
end $$;

commit;
