-- Security round 2, F6: database-level limits (applied 2026-11-22).
-- Safe to re-run. Neither rule changes existing rows; both only refuse bad new writes.

-- 1. A save can't be bigger than 1 MB (a heavy real save is ~15 KB). Stops one account
--    from filling the free database by uploading a huge object.
alter table public.saves drop constraint if exists saves_data_size;
alter table public.saves add constraint saves_data_size check (octet_length(data::text) <= 1000000);

-- 2. Push addresses must be https and reasonably short (second layer behind the
--    push-service allow-list in supabase/functions/send-reminders/endpoints.ts).
alter table public.push_subscriptions drop constraint if exists push_endpoint_https;
alter table public.push_subscriptions add constraint push_endpoint_https check (endpoint like 'https://%' and length(endpoint) <= 1000);

-- 3. At most 5 devices with reminders per account (added 2026-12-01, Build 3 feedback). Stops one
--    account from filling push_subscriptions and making the reminder job send to thousands of
--    addresses. Turning reminders on again for a device already saved (the app's upsert on the same
--    endpoint) is still allowed. The advisory lock stops two simultaneous inserts from both slipping in.
create or replace function private.cap_push_subscriptions() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('push:' || new.user_id::text, 0));
  if exists (select 1 from public.push_subscriptions where user_id = new.user_id and endpoint = new.endpoint) then return new; end if;
  if (select count(*) from public.push_subscriptions where user_id = new.user_id) >= 5 then
    raise exception 'device_limit: reminders are on for 5 devices already' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function private.cap_push_subscriptions() from public, anon, authenticated;
drop trigger if exists push_subscriptions_cap on public.push_subscriptions;
create trigger push_subscriptions_cap before insert on public.push_subscriptions
  for each row execute function private.cap_push_subscriptions();

-- 4. Believable hero-card numbers (added 2026-12-01, security round 3). Each player writes their own card, so
--    someone could type level 99999 or a million weekly XP to top the Guest book and take the Tavern Champion
--    crown. These bounds are far above any real player (15 hard quests a day for a week is under 7,000 XP)
--    but stop absurd values. The game is still self-reported; see SECURITY.md.
alter table public.profiles drop constraint if exists profiles_level_check;
alter table public.profiles add constraint profiles_level_check check (level between 1 and 1000);
alter table public.profiles drop constraint if exists profiles_streak_check;
alter table public.profiles add constraint profiles_streak_check check (streak between 0 and 3660);
alter table public.profiles drop constraint if exists profiles_week_xp_check;
alter table public.profiles add constraint profiles_week_xp_check check (week_xp between 0 and 10000);
alter table public.profiles drop constraint if exists profiles_last_week_xp_range;
alter table public.profiles add constraint profiles_last_week_xp_range check (last_week_xp between 0 and 10000);
