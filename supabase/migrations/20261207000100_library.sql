begin;

create table public.library_versions (
  owner_id uuid primary key references auth.users on delete cascade,
  revision bigint not null default 0
);
create table public.folders (
  owner_id uuid not null default auth.uid() references auth.users on delete cascade,
  id text not null, name text not null check (btrim(name) <> ''), position integer not null,
  primary key (owner_id, id)
);
create table public.decks (
  owner_id uuid not null default auth.uid() references auth.users on delete cascade,
  id text not null, title text not null check (btrim(title) <> ''), folder text, filename text not null,
  pages integer[] not null, generation jsonb, position integer not null,
  primary key (owner_id, id),
  foreign key (owner_id, folder) references public.folders(owner_id,id) on delete set null (folder)
);
create table public.cards (
  owner_id uuid not null default auth.uid() references auth.users on delete cascade,
  id text not null, deck_id text not null, prompt text not null check (btrim(prompt) <> ''),
  answer text not null check (btrim(answer) <> ''), wrong text[] not null check (cardinality(wrong)=3),
  pages integer[] not null, needs_review boolean not null, position integer not null,
  primary key (owner_id, id),
  foreign key (owner_id,deck_id) references public.decks(owner_id,id) on delete cascade
);
create index cards_by_deck on public.cards(owner_id,deck_id,position);

do $$
declare rel text;
begin
  foreach rel in array array['folders','decks','cards','library_versions'] loop
    execute format('alter table public.%I enable row level security',rel);
    execute format('revoke all on public.%I from public, anon, authenticated',rel);
    execute format('grant select on public.%I to authenticated',rel);
    execute format('create policy owner_read on public.%I for select to authenticated using (owner_id = (select auth.uid()) and (select public.is_recall_owner()))',rel);
  end loop;
end $$;

create function public.read_library() returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object(
   'revision',coalesce((select revision from public.library_versions),0),
   'folders',coalesce((select jsonb_agg(to_jsonb(f)-'owner_id' order by position,id) from public.folders f),'[]'),
   'decks',coalesce((select jsonb_agg(to_jsonb(d)-'owner_id' order by position,id) from public.decks d),'[]'),
   'cards',coalesce((select jsonb_agg(to_jsonb(c)-'owner_id' order by position,id) from public.cards c),'[]')
 );
$$;

-- All writes pass through this transaction. IDs and ownership come from separate sources.
create function public.save_library(expected bigint, changes jsonb) returns bigint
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
  insert into public.cards select caller,c.id,c.deck_id,c.prompt,c.answer,c.wrong,c.pages,c.needs_review,c.position
    from jsonb_to_recordset(changes->'cards'->'put') as c(id text,deck_id text,prompt text,answer text,wrong text[],pages integer[],needs_review boolean,position integer)
    on conflict(owner_id,id) do update set deck_id=excluded.deck_id,prompt=excluded.prompt,answer=excluded.answer,wrong=excluded.wrong,pages=excluded.pages,needs_review=excluded.needs_review,position=excluded.position;
  return next_revision;
end $$;
revoke all on function public.read_library(),public.save_library(bigint,jsonb) from public,anon;
grant execute on function public.read_library(),public.save_library(bigint,jsonb) to authenticated;
commit;
