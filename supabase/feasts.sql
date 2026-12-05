-- DailyQuest Tavern Feasts (Build 4): friends team up for 3 days to fill one table together. Safe to re-run.
-- Replaces the competitive battle rules in battles.sql; it reuses those tables (still named battles and
-- battle_players internally) and the private helpers.
--
-- Rules
-- - One feast at a time per person (waiting invites count until they expire after 2 days).
-- - Invite 1-5 accepted friends who leave "Open to feast invites" (profiles.duels_open) on.
-- - Weekly rounds (changed 2026-12-01; feasts used to last 3 days starting tomorrow). The first yes starts the feast
--   right away and it runs until the end of that week: Monday 6:00 AM. Feast days roll over at 6:00 AM, and the app
--   sends p_today as its feast day, so the last feast day is Sunday (end_day).
-- - Friends who haven't answered can join any day until it ends; each player's joined_on is their first feast day.
-- - Dishes, not XP (changed 2026-12-04, PRODUCT.md principle 6 "done, not more"): each person brings one dish per
--   feast day they keep up (finished what that day needed, at least one thing done; the app decides and reports
--   1 or 0 per day). A light day counts the same as a busy one. A dish once brought stays (report_feast_xp keeps the
--   higher value). The battle_players.xp column now holds the dish count; the name stayed to avoid a table change.
-- - The table's goal is 1 dish per person for each feast day they're in (private.feast_goal), and only those days count.
-- - Feasts running on Dec 4 were converted: a day with 60+ XP became a dish (the old daily target).
-- - Rewards, the same for everyone, once it's over: full table 40 coins + a feast badge, at least half 15, otherwise 5.
-- - The host can cancel while nobody has said yes.

alter table public.battle_players add column if not exists joined_on date;
-- A feast lasts 1-7 feast days (it used to be exactly 3: end_day = start_day + 2).
alter table public.battles drop constraint if exists battles_check;
alter table public.battles add constraint battles_check check (
  (status = 'waiting' and start_day is null and end_day is null)
  or (status = 'active' and start_day is not null and end_day between start_day and start_day + 6));

-- 1 dish per person for each feast day from the day they joined (the host and the first yes: the first day).
create or replace function private.feast_goal(p_battle bigint) returns int
language sql stable set search_path = '' as $$
  select coalesce(sum(b.end_day - greatest(coalesce(p.joined_on, b.start_day), b.start_day) + 1), 0)::int
  from public.battle_players p join public.battles b on b.id = p.battle_id
  where p.battle_id = p_battle and p.status = 'accepted' and b.start_day is not null;
$$;
revoke all on function private.feast_goal(bigint) from public, anon, authenticated;

create or replace function public.start_feast(friend_ids bigint[], p_today date)
returns text language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); others uuid[]; wanted int; bid bigint;
begin
  if me is null then return 'login_required'; end if;
  if not private.today_ok(p_today) then return 'bad_date'; end if;
  if not exists (select 1 from public.profiles where user_id = me) then return 'no_profile'; end if;
  select count(distinct x) into wanted from unnest(coalesce(friend_ids, '{}')) x;
  if wanted < 1 or wanted > 5 then return 'bad_size'; end if;
  select array_agg(distinct case when f.requester = me then f.addressee else f.requester end) into others
    from public.friendships f where f.id = any(friend_ids) and f.status = 'accepted' and me in (f.requester, f.addressee);
  if others is null or cardinality(others) <> wanted then return 'not_friends'; end if;
  if exists (select 1 from public.profiles where user_id = any(others) and not duels_open) then return 'closed'; end if;
  if private.active_battles(me, p_today) >= 1 then return 'busy'; end if;
  if (select count(*) from public.battles where creator = me and created_at > now() - interval '1 day') >= 10 then return 'too_many'; end if;
  insert into public.battles (creator) values (me) returning id into bid;
  insert into public.battle_players (battle_id, user_id, status) values (bid, me, 'accepted');
  insert into public.battle_players (battle_id, user_id, status) select bid, o, 'invited' from unnest(others) o;
  return 'started';
end $$;

create or replace function public.respond_feast(p_battle bigint, p_accept boolean, p_today date)
returns text language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); my_status text; b public.battles;
begin
  if me is null then return 'login_required'; end if;
  if not private.today_ok(p_today) then return 'bad_date'; end if;
  select p.status into my_status from public.battle_players p where p.battle_id = p_battle and p.user_id = me for update;
  select * into b from public.battles where id = p_battle;
  if my_status is null or my_status <> 'invited' or b.id is null then return 'not_invited'; end if;
  if not p_accept then
    update public.battle_players set status = 'declined' where battle_id = p_battle and user_id = me;
    return 'declined';
  end if;
  if b.status = 'waiting' and b.created_at <= now() - interval '2 days' then return 'expired'; end if;
  if b.status = 'active' and p_today > b.end_day then return 'too_late'; end if;
  if private.active_battles(me, p_today) >= 1 then return 'busy'; end if;
  update public.battle_players set status = 'accepted', joined_on = p_today where battle_id = p_battle and user_id = me;
  update public.battles set status = 'active', start_day = p_today, end_day = p_today + (7 - extract(isodow from p_today))::int
    where id = p_battle and status = 'waiting';
  return 'accepted';
end $$;

-- The host calls off a feast nobody has joined yet.
create or replace function public.cancel_feast(p_battle bigint)
returns boolean language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); n int;
begin
  if me is null then return false; end if;
  delete from public.battles where id = p_battle and creator = me and status = 'waiting';
  get diagnostics n = row_count;
  return n > 0;
end $$;

-- Feast days inside the window, from the day the player joined and not in the future: 1 = a dish, 0 = none.
-- Any value above 1 counts as 1 (apps from before Dec 4 still send XP), and a dish already brought is never removed.
create or replace function public.report_feast_xp(p_today date, p_days jsonb)
returns int language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); r record; k text; v text; d date; newdays jsonb; n int := 0;
begin
  if me is null or not private.today_ok(p_today) or jsonb_typeof(p_days) <> 'object' then return 0; end if;
  if (select count(*) from jsonb_object_keys(p_days)) > 7 then return 0; end if;
  for r in
    select p.battle_id, p.days, p.joined_on, b.start_day, b.end_day from public.battle_players p join public.battles b on b.id = p.battle_id
    where p.user_id = me and p.status = 'accepted' and b.status = 'active' and b.start_day <= p_today and b.end_day >= p_today - 1
  loop
    newdays := r.days;
    for k, v in select key, value from jsonb_each_text(p_days) loop
      if k ~ '^\d{4}-\d{2}-\d{2}$' and v ~ '^\d{1,6}$' then
        d := k::date;
        if d between greatest(r.start_day, coalesce(r.joined_on, r.start_day)) and least(r.end_day, p_today) then
          newdays := newdays || jsonb_build_object(k, greatest(least(v::int, 1), coalesce((newdays ->> k)::int, 0)));
        end if;
      end if;
    end loop;
    update public.battle_players
      set days = newdays, xp = (select coalesce(sum(value::int), 0) from jsonb_each_text(newdays))
      where battle_id = r.battle_id and user_id = me;
    n := n + 1;
  end loop;
  return n;
end $$;

-- Your feasts, with the table's goal and everyone's contribution (name, avatar, status, XP; no codes or ids).
create or replace function public.my_feasts()
returns table (id bigint, status text, start_day date, end_day date, created_at timestamptz, mine boolean, my_status text, claimed boolean, goal int, players jsonb)
language sql stable security definer set search_path = '' as $$
  select b.id, b.status, b.start_day, b.end_day, b.created_at, b.creator = (select auth.uid()), p.status, p.claimed,
    private.feast_goal(b.id),
    (select jsonb_agg(jsonb_build_object('name', pr.name, 'avatar', pr.avatar, 'status', q.status, 'xp', q.xp,
                                          'me', q.user_id = (select auth.uid()), 'creator', q.user_id = b.creator) order by q.user_id = b.creator desc, pr.name)
       from public.battle_players q join public.profiles pr on pr.user_id = q.user_id where q.battle_id = b.id)
  from public.battles b join public.battle_players p on p.battle_id = b.id and p.user_id = (select auth.uid())
  where p.status <> 'declined'
    and ((b.status = 'waiting' and b.created_at > now() - interval '4 days')
      or (b.status = 'active' and b.end_day >= (now() at time zone 'utc')::date - 14))
  order by b.created_at desc
  limit 20;
$$;

-- Collect your reward once the feast is over. Everyone gets the same: full table 40 + badge, half 15, otherwise 5.
create or replace function public.claim_feast_reward(p_battle bigint, p_today date)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); p public.battle_players; b public.battles; n int; total int; goal int; coins int;
begin
  if me is null or not private.today_ok(p_today) then return jsonb_build_object('ok', false, 'error', 'bad_request'); end if;
  select * into p from public.battle_players where battle_id = p_battle and user_id = me for update;
  select * into b from public.battles where id = p_battle;
  if p.battle_id is null or p.status <> 'accepted' or b.status <> 'active' then return jsonb_build_object('ok', false, 'error', 'not_in_feast'); end if;
  if p_today <= b.end_day then return jsonb_build_object('ok', false, 'error', 'not_over'); end if;
  if p.claimed then return jsonb_build_object('ok', false, 'error', 'already_claimed'); end if;
  select count(*), coalesce(sum(xp), 0) into n, total from public.battle_players where battle_id = p_battle and status = 'accepted';
  goal := greatest(private.feast_goal(p_battle), 1);
  coins := case when total >= goal then 40 when total * 2 >= goal then 15 else 5 end;
  update public.battle_players set claimed = true where battle_id = p_battle and user_id = me;
  return jsonb_build_object('ok', true, 'full', total >= goal, 'total', total, 'goal', goal, 'players', n, 'coins', coins);
end $$;

-- One-time conversion (Dec 4) of feasts already running: a day with 60+ XP (the old daily target) becomes a dish.
-- Safe to re-run: values already 0 or 1 stay as they are.
update public.battle_players p
  set days = c.newdays, xp = c.dishes
  from (select q.battle_id, q.user_id,
          coalesce(jsonb_object_agg(e.key, case when e.value::int <= 1 then e.value::int when e.value::int >= 60 then 1 else 0 end) filter (where e.key is not null), '{}'::jsonb) as newdays,
          coalesce(sum(case when e.value::int <= 1 then e.value::int when e.value::int >= 60 then 1 else 0 end), 0)::int as dishes
        from public.battle_players q left join lateral jsonb_each_text(coalesce(q.days, '{}'::jsonb)) e on true
        group by q.battle_id, q.user_id) c
  where p.battle_id = c.battle_id and p.user_id = c.user_id
    and (p.xp is distinct from c.dishes or p.days is distinct from c.newdays);

revoke execute on function public.start_feast(bigint[], date), public.respond_feast(bigint, boolean, date), public.cancel_feast(bigint),
  public.report_feast_xp(date, jsonb), public.my_feasts(), public.claim_feast_reward(bigint, date) from public, anon;
grant execute on function public.start_feast(bigint[], date), public.respond_feast(bigint, boolean, date), public.cancel_feast(bigint),
  public.report_feast_xp(date, jsonb), public.my_feasts(), public.claim_feast_reward(bigint, date) to authenticated;

-- The old battle functions, removed after the feast app went live (Nov 25):
drop function if exists public.start_battle(bigint[], date), public.respond_battle(bigint, boolean, date),
  public.report_battle_xp(date, jsonb), public.my_battles(), public.claim_battle_prize(bigint, date);
