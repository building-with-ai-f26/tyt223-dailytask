-- DailyQuest: connect an AI assistant (MCP) with a private link.
-- Run once after schema.sql and reminders.sql (SQL Editor -> New query -> paste -> Run).
--
-- How it works: the player creates a private link in Settings. Their assistant (Claude, ChatGPT...) calls the
-- `mcp` Edge Function with it. The function can only (1) drop plain-text quests into quest_inbox and (2) read
-- today's list. The app picks inbox rows up next time it opens, reads them with the same parser as the quest
-- box, and deletes them. Only a SHA-256 hash of the link's secret is stored, so a database leak can't be used
-- to add quests, and "Turn off" deletes the row (instant cut-off).

-- One private link per player.
create table if not exists public.assistant_links (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  token_hash text not null unique,                     -- sha256 of the secret, hex; the secret itself is never stored
  tz         text not null default 'America/New_York', -- so "today" means the player's own today
  created_at timestamptz not null default now(),
  last_used  timestamptz
);
alter table public.assistant_links enable row level security;
revoke all on table public.assistant_links from anon, authenticated;   -- players use the three functions below

-- Quests an assistant sent, waiting for the app to pick them up.
create table if not exists public.quest_inbox (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  text       text not null check (char_length(text) between 1 and 300),
  created_at timestamptz not null default now()
);
alter table public.quest_inbox enable row level security;
revoke all on table public.quest_inbox from anon, authenticated;
grant select, delete on table public.quest_inbox to authenticated;      -- the app reads and clears its own; only the server adds
drop policy if exists "Read own inbox" on public.quest_inbox;
drop policy if exists "Clear own inbox" on public.quest_inbox;
create policy "Read own inbox" on public.quest_inbox for select to authenticated using ((select auth.uid()) = user_id);
create policy "Clear own inbox" on public.quest_inbox for delete to authenticated using ((select auth.uid()) = user_id);
create index if not exists quest_inbox_user_idx on public.quest_inbox (user_id, id);

-- The mcp function runs as service_role. Newer projects don't grant table access by default.
grant select, update on table public.assistant_links to service_role;
grant select, insert on table public.quest_inbox to service_role;
grant select on table public.saves to service_role;
grant select, insert on table public.push_log to service_role;   -- daily limit rows ("mcp:...")

-- Makes (or replaces) the player's link and returns the secret ONCE. Replacing turns the old link off.
create or replace function public.create_assistant_link(p_tz text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  secret text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  zone text := 'America/New_York';
begin
  if me is null then return null; end if;
  if p_tz is not null and char_length(p_tz) <= 64 and exists (select 1 from pg_catalog.pg_timezone_names where name = p_tz) then zone := p_tz; end if;
  insert into public.assistant_links (user_id, token_hash, tz, created_at, last_used)
    values (me, encode(sha256(convert_to(secret, 'UTF8')), 'hex'), zone, now(), null)
    on conflict (user_id) do update set token_hash = excluded.token_hash, tz = excluded.tz, created_at = now(), last_used = null;
  return secret;
end $$;

-- Turns the link off (the assistant gets "link not valid" from then on).
create or replace function public.revoke_assistant_link()
returns void language sql security definer set search_path = '' as $$
  delete from public.assistant_links where user_id = auth.uid();
$$;

-- Whether a link is on, and when it was last used. Never returns the secret or its hash.
create or replace function public.assistant_link_status()
returns table (created_at timestamptz, last_used timestamptz) language sql security definer set search_path = '' as $$
  select l.created_at, l.last_used from public.assistant_links l where l.user_id = auth.uid();
$$;

revoke execute on function public.create_assistant_link(text) from public, anon;
revoke execute on function public.revoke_assistant_link() from public, anon;
revoke execute on function public.assistant_link_status() from public, anon;
grant execute on function public.create_assistant_link(text) to authenticated;
grant execute on function public.revoke_assistant_link() to authenticated;
grant execute on function public.assistant_link_status() to authenticated;
