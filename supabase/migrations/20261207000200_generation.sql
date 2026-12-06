begin;
create table public.generation_batches (
  owner_id uuid not null,
  deck_id text not null,
  batch_no integer not null,
  input_hash text not null,
  lease uuid not null,
  expires_at timestamptz not null,
  saved integer,
  concepts text[] not null default '{}',
  primary key(owner_id,deck_id,batch_no),
  foreign key(owner_id,deck_id) references public.decks(owner_id,id) on delete cascade
);
alter table public.generation_batches enable row level security;
revoke all on public.generation_batches from public, anon, authenticated;

create function public.claim_generation(deck_key text, batch_no_arg integer, source_page integer, input_digest text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare owner uuid := auth.uid(); prior public.generation_batches; d public.decks; token uuid := gen_random_uuid();
begin
  if public.is_recall_owner() is not true then raise insufficient_privilege; end if;
  perform 1 from public.library_versions where owner_id=owner for update;
  select * into strict d from public.decks where owner_id=owner and id=deck_key;
  if d.generation->>'kind' is distinct from 'gemini' or not(source_page=any(d.pages))
    or batch_no_arg < 0 or batch_no_arg >= (d.generation->>'total')::integer then raise exception 'Invalid generation batch'; end if;
  select * into prior from public.generation_batches where owner_id=owner and deck_id=deck_key and batch_no=batch_no_arg;
  if found then
    if prior.input_hash <> input_digest then raise exception 'Batch input changed'; end if;
    if prior.saved is not null then return jsonb_build_object('saved',prior.saved); end if;
  end if;
  if batch_no_arg <> (d.generation->>'completed')::integer then raise exception 'Refresh generation progress'; end if;
  if exists(select from public.generation_batches where owner_id=owner and saved is null and expires_at>now()) then
    raise exception 'Another batch is processing. Retry after two minutes.';
  end if;
  insert into public.generation_batches(owner_id,deck_id,batch_no,input_hash,lease,expires_at)
    values(owner,deck_key,batch_no_arg,input_digest,token,now()+interval '120 seconds')
    on conflict(owner_id,deck_id,batch_no) do update set lease=excluded.lease,expires_at=excluded.expires_at;
  return jsonb_build_object('lease',token);
end $$;

create function public.finish_generation(deck_key text, batch_no_arg integer, lease_token uuid, source_page integer, generated jsonb)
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
      insert into public.cards(owner_id,id,deck_id,prompt,answer,wrong,pages,needs_review,position)
      values(owner,gen_random_uuid()::text,deck_key,c->>'prompt',c->>'answer',array(select jsonb_array_elements_text(c->'wrong')),array[source_page],false,pos+inserted);
      inserted:=inserted+1;
      seen:=array_append(seen,concept);
    end if;
  end loop;
  update public.generation_batches set saved=inserted, concepts=seen where owner_id=owner and lease=lease_token;
  update public.library_versions set revision=revision+1 where owner_id=owner;
  return inserted;
end $$;
revoke all on function public.claim_generation(text,integer,integer,text), public.finish_generation(text,integer,uuid,integer,jsonb) from public,anon;
grant execute on function public.claim_generation(text,integer,integer,text), public.finish_generation(text,integer,uuid,integer,jsonb) to authenticated;
commit;
