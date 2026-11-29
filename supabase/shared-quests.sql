-- DailyQuest shared quests (Build 4 user testing: "invite friends to a quest"). Safe to re-run.
--
-- Rules
-- - Open a quest and invite 1-5 accepted friends. Only the quest's name, day, type and difficulty are shared,
--   and only with the friends you pick.
-- - A friend accepts or declines. Accepted quests appear on their Today; everyone sees who has finished.
-- - When everyone who accepted has finished, the app pays each person 10 coins (once per quest).
-- - The owner can call the quest off (deletes it for everyone); a friend can leave it.
-- - At most 20 shared quests per person per day. Quests older than 45 days drop out of the list.
-- No direct table access: the app uses the five functions at the bottom.

create table if not exists public.shared_quests (
  id bigint generated always as identity primary key,
  owner uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  day date not null,
  category text not null check (category in ('Class', 'Recruiting', 'Events', 'Personal')),
  difficulty text not null check (difficulty in ('Easy', 'Medium', 'Hard')),
  created_at timestamptz not null default now()
);
create table if not exists public.shared_quest_members (
  quest_id bigint not null references public.shared_quests (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  status text not null default 'invited' check (status in ('invited', 'accepted', 'declined')),
  done_on date,
  primary key (quest_id, user_id)
);
create index if not exists shared_quests_owner on public.shared_quests (owner);
create index if not exists shared_quest_members_user on public.shared_quest_members (user_id);

alter table public.shared_quests enable row level security;
alter table public.shared_quest_members enable row level security;
revoke all on public.shared_quests, public.shared_quest_members from anon, authenticated;

create or replace function public.share_quest(friend_ids bigint[], p_name text, p_day date, p_category text, p_difficulty text, p_today date)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); others uuid[]; wanted int; qid bigint; nm text := btrim(coalesce(p_name, ''));
begin
  if me is null then return jsonb_build_object('ok', false, 'error', 'login_required'); end if;
  if not private.today_ok(p_today) or p_day is null or p_day < p_today - 1 or p_day > p_today + 60 then
    return jsonb_build_object('ok', false, 'error', 'bad_date'); end if;
  if char_length(nm) < 1 or char_length(nm) > 80 then return jsonb_build_object('ok', false, 'error', 'bad_name'); end if;
  if p_category is null or p_category not in ('Class', 'Recruiting', 'Events', 'Personal')
     or p_difficulty is null or p_difficulty not in ('Easy', 'Medium', 'Hard') then
    return jsonb_build_object('ok', false, 'error', 'bad_request'); end if;
  select count(distinct x) into wanted from unnest(coalesce(friend_ids, '{}')) x;
  if wanted < 1 or wanted > 5 then return jsonb_build_object('ok', false, 'error', 'bad_size'); end if;
  select array_agg(distinct case when f.requester = me then f.addressee else f.requester end) into others
    from public.friendships f where f.id = any(friend_ids) and f.status = 'accepted' and me in (f.requester, f.addressee);
  if others is null or cardinality(others) <> wanted then return jsonb_build_object('ok', false, 'error', 'not_friends'); end if;
  if (select count(*) from public.shared_quests where owner = me and created_at > now() - interval '1 day') >= 20 then
    return jsonb_build_object('ok', false, 'error', 'too_many'); end if;
  insert into public.shared_quests (owner, name, day, category, difficulty) values (me, nm, greatest(p_day, p_today), p_category, p_difficulty)
    returning id into qid;
  insert into public.shared_quest_members (quest_id, user_id, status) values (qid, me, 'accepted');
  insert into public.shared_quest_members (quest_id, user_id, status) select qid, o, 'invited' from unnest(others) o;
  return jsonb_build_object('ok', true, 'id', qid);
end $$;

create or replace function public.respond_shared_quest(p_quest bigint, p_accept boolean)
returns text language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then return 'login_required'; end if;
  update public.shared_quest_members set status = case when p_accept then 'accepted' else 'declined' end
    where quest_id = p_quest and user_id = me and status = 'invited';
  if not found then return 'not_invited'; end if;
  return case when p_accept then 'accepted' else 'declined' end;
end $$;

-- Marks my part done (or not done again, after Undo).
create or replace function public.mark_shared_quest(p_quest bigint, p_done boolean, p_today date)
returns boolean language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null or not private.today_ok(p_today) then return false; end if;
  update public.shared_quest_members set done_on = case when p_done then p_today end
    where quest_id = p_quest and user_id = me and status = 'accepted';
  return found;
end $$;

-- The owner calls it off for everyone; anyone else just leaves.
create or replace function public.leave_shared_quest(p_quest bigint)
returns boolean language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then return false; end if;
  delete from public.shared_quests where id = p_quest and owner = me;
  if found then return true; end if;
  update public.shared_quest_members set status = 'declined' where quest_id = p_quest and user_id = me and status <> 'declined';
  return found;
end $$;

-- My shared quests (invited or joined) with each player's name, avatar and whether they've finished.
create or replace function public.my_shared_quests()
returns table (id bigint, name text, day date, category text, difficulty text, mine boolean, my_status text, players jsonb)
language sql stable security definer set search_path = '' as $$
  select q.id, q.name, q.day, q.category, q.difficulty, q.owner = (select auth.uid()), m.status,
    (select jsonb_agg(jsonb_build_object('name', coalesce(p.name, 'A friend'), 'avatar', p.avatar, 'status', o.status,
              'done', o.done_on is not null, 'me', o.user_id = (select auth.uid()), 'owner', o.user_id = q.owner)
            order by o.user_id = q.owner desc, p.name)
       from public.shared_quest_members o left join public.profiles p on p.user_id = o.user_id where o.quest_id = q.id)
  from public.shared_quests q
  join public.shared_quest_members m on m.quest_id = q.id and m.user_id = (select auth.uid())
  where m.status <> 'declined' and q.created_at > now() - interval '45 days'
  order by q.created_at desc
  limit 50;
$$;

revoke execute on function public.share_quest(bigint[], text, date, text, text, date), public.respond_shared_quest(bigint, boolean),
  public.mark_shared_quest(bigint, boolean, date), public.leave_shared_quest(bigint), public.my_shared_quests() from public, anon;
grant execute on function public.share_quest(bigint[], text, date, text, text, date), public.respond_shared_quest(bigint, boolean),
  public.mark_shared_quest(bigint, boolean, date), public.leave_shared_quest(bigint), public.my_shared_quests() to authenticated;
