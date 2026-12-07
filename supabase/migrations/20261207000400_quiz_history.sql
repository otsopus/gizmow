begin;

create table public.quiz_attempts (
  owner_id uuid not null, id text not null check (btrim(id) <> ''), deck_id text not null,
  mode text not null check (mode in ('feedback','exam')),
  started timestamptz not null, completed timestamptz not null, parent text,
  question_count integer not null check (question_count > 0),
  cursor_index integer not null check (cursor_index >= 0 and cursor_index < question_count),
  score integer not null check (score between 0 and question_count),
  primary key (owner_id,id), unique (owner_id,deck_id,id),
  foreign key (owner_id,deck_id) references public.decks(owner_id,id) on delete cascade,
  foreign key (owner_id,deck_id,parent) references public.quiz_attempts(owner_id,deck_id,id)
    deferrable initially deferred
);
create table public.quiz_answers (
  owner_id uuid not null, attempt_id text not null, position integer not null,
  original_card_id text not null check (btrim(original_card_id) <> ''), card_id text,
  prompt text not null check (btrim(prompt) <> ''), answer text not null,
  choices jsonb not null, selected text,
  primary key (owner_id,attempt_id,position), unique(owner_id,attempt_id,original_card_id),
  foreign key (owner_id,attempt_id) references public.quiz_attempts(owner_id,id) on delete cascade,
  foreign key (owner_id,card_id) references public.cards(owner_id,id) on delete set null (card_id)
);
create index quiz_answers_card on public.quiz_answers(owner_id,card_id);
alter table public.quiz_attempts enable row level security;
alter table public.quiz_answers enable row level security;
revoke all on public.quiz_attempts,public.quiz_answers from public,anon,authenticated;
grant select on public.quiz_attempts,public.quiz_answers to authenticated;
create policy owner_read on public.quiz_attempts for select to authenticated
using (owner_id=(select auth.uid()) and (select public.is_recall_owner()));
create policy owner_read on public.quiz_answers for select to authenticated
using (owner_id=(select auth.uid()) and (select public.is_recall_owner()));

create function public.submit_quiz_attempts(account uuid, attempts jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare item jsonb; q jsonb; pos integer; amount integer; points integer; prior_deck text; missing jsonb := '[]';
begin
  if account is distinct from auth.uid() or public.is_recall_owner() is not true then raise insufficient_privilege; end if;
  if jsonb_typeof(attempts) is distinct from 'array' then raise exception 'Invalid quiz submissions'; end if;
  perform 1 from public.library_versions where owner_id=account for update;
  for item in select value from jsonb_array_elements(attempts) loop
    if not exists(select from public.decks where owner_id=account and id=item->>'deckId') then
      missing := missing || jsonb_build_array(item->>'id');
      continue;
    end if;
    select deck_id into prior_deck from public.quiz_attempts where owner_id=account and id=item->>'id';
    if found then
      if prior_deck <> item->>'deckId' then raise exception 'Attempt belongs to another deck'; end if;
      continue;
    end if;
    amount := jsonb_array_length(item->'questions');
    select count(*) into points from jsonb_array_elements(item->'questions') x
      where x->>'selected'=x->>'answer';
    insert into public.quiz_attempts values(account,item->>'id',item->>'deckId',item->>'mode',
      (item->>'started')::timestamptz,(item->>'completed')::timestamptz,item->>'parent',
      amount,(item->>'index')::integer,points);
    pos := 0;
    for q in select value from jsonb_array_elements(item->'questions') loop
      if jsonb_typeof(q->'choices') is distinct from 'array' or jsonb_array_length(q->'choices')<>4
        or exists(select from jsonb_array_elements(q->'choices') v where jsonb_typeof(v)<>'string' or btrim(v#>>'{}')='')
        or (select count(distinct lower(btrim(v))) from jsonb_array_elements_text(q->'choices') v)<>4
        or jsonb_typeof(q->'answer') is distinct from 'string' or not ((q->'choices') ? (q->>'answer'))
        or jsonb_typeof(q->'prompt') is distinct from 'string' or jsonb_typeof(q->'cardId') is distinct from 'string'
        or not(q ? 'selected') or (q->'selected'<>'null'::jsonb and
          (jsonb_typeof(q->'selected')<>'string' or not ((q->'choices') ? (q->>'selected'))))
      then raise exception 'Invalid quiz answer snapshot'; end if;
      insert into public.quiz_answers values(account,item->>'id',pos,q->>'cardId',
        (select id from public.cards where owner_id=account and deck_id=item->>'deckId' and id=q->>'cardId'),
        q->>'prompt',q->>'answer',q->'choices',q->>'selected');
      pos := pos+1;
    end loop;
  end loop;
  return missing;
end $$;

create function public.read_library_with_history() returns jsonb
language sql stable security invoker set search_path='' as $$
  select public.read_library() || jsonb_build_object('attempts',coalesce((
    select jsonb_agg(jsonb_build_object('id',a.id,'deckId',a.deck_id,'mode',a.mode,
      'started',a.started,'completed',a.completed,'index',a.cursor_index,'parent',a.parent,'score',a.score,
      'questions',(select jsonb_agg(jsonb_build_object('cardId',q.original_card_id,'prompt',q.prompt,
        'answer',q.answer,'choices',q.choices,'selected',q.selected) order by q.position)
        from public.quiz_answers q where q.owner_id=a.owner_id and q.attempt_id=a.id))
      order by a.completed desc,a.id) from public.quiz_attempts a),'[]'));
$$;
create function public.save_library_with_history(expected bigint, changes jsonb) returns bigint
language plpgsql security invoker set search_path='' as $$
declare revision bigint;
begin
  revision := public.save_library_with_progress(expected,changes);
  if public.submit_quiz_attempts(auth.uid(),coalesce(changes->'newAttempts','[]')) <> '[]'::jsonb then
    raise exception 'Imported attempt has no deck';
  end if;
  return revision;
end $$;
revoke all on function public.submit_quiz_attempts(uuid,jsonb),public.read_library_with_history(),public.save_library_with_history(bigint,jsonb) from public,anon;
grant execute on function public.submit_quiz_attempts(uuid,jsonb),public.read_library_with_history(),public.save_library_with_history(bigint,jsonb) to authenticated;
commit;
