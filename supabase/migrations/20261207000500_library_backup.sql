begin;

create table public.library_restores (
  owner_id uuid not null references auth.users(id) on delete cascade,
  operation_id uuid not null,
  file_digest text not null check (file_digest ~ '^[0-9a-f]{64}$'),
  primary key (owner_id,operation_id)
);
alter table public.library_restores enable row level security;
revoke all on public.library_restores from public, anon, authenticated;

create function public.export_library_snapshot(account uuid) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
begin
  if account is distinct from auth.uid() or public.is_recall_owner() is not true then raise insufficient_privilege; end if;
  return public.read_library_with_history();
end $$;

-- The client has validated version 1 and remapped IDs. Plain inserts ensure
-- even an ID collision cannot overwrite existing content.
create function public.restore_library_backup(account uuid, operation_id uuid, file_digest text, library jsonb)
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
  insert into public.cards(owner_id,id,deck_id,prompt,answer,wrong,pages,needs_review,position,first_review,last_review,difficult)
    select account,c->>'id',d->>'id',c->>'prompt',c->>'answer',array(select jsonb_array_elements_text(c->'wrong')),
      array(select jsonb_array_elements_text(c->'pages')::integer),(c->>'needsReview')::boolean,n-1,
      (c->>'firstReview')::timestamptz,(c->>'lastReview')::timestamptz,(c->>'difficult')::boolean
    from jsonb_array_elements(library->'decks') d
    cross join lateral jsonb_array_elements(d->'cards') with ordinality as cards(c,n);
  if exists(select from jsonb_array_elements(library->'attempts') a join public.quiz_attempts old
            on old.owner_id=account and old.id=a->>'id') then raise exception 'Restored attempt ID already exists'; end if;
  if public.submit_quiz_attempts(account,library->'attempts') <> '[]'::jsonb then raise exception 'Invalid backup deck reference'; end if;
  update public.library_versions set revision=revision+1 where owner_id=account;
end $$;
revoke all on function public.restore_library_backup(uuid,uuid,text,jsonb),public.export_library_snapshot(uuid) from public,anon;
grant execute on function public.restore_library_backup(uuid,uuid,text,jsonb),public.export_library_snapshot(uuid) to authenticated;
commit;
