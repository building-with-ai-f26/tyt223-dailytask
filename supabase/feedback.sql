-- DailyQuest in-app feedback (demo-day prep). Safe to re-run.
--
-- Anyone using the app (signed in or not) can send a short note through send_feedback(); nobody can read the table
-- through the API. The builder reads it in the Supabase dashboard (Table Editor -> feedback) or with SQL.
-- Limits: 1-1000 characters; 5 notes a day per signed-in account; 30 an hour from everyone who isn't signed in.

create table if not exists public.feedback (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users (id) on delete set null,
  mood text check (mood in ('love', 'ok', 'confused')),
  heard text check (heard in ('friend', 'class', 'demo', 'other')),
  message text not null check (char_length(message) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index if not exists feedback_created on public.feedback (created_at);
alter table public.feedback enable row level security;
revoke all on public.feedback from anon, authenticated;

create or replace function public.send_feedback(p_message text, p_mood text, p_heard text)
returns text language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); msg text := btrim(coalesce(p_message, ''));
begin
  if char_length(msg) < 1 or char_length(msg) > 1000 then return 'bad_message'; end if;
  if p_mood is not null and p_mood not in ('love', 'ok', 'confused') then return 'bad_request'; end if;
  if p_heard is not null and p_heard not in ('friend', 'class', 'demo', 'other') then return 'bad_request'; end if;
  if me is not null and (select count(*) from public.feedback where user_id = me and created_at > now() - interval '1 day') >= 5 then
    return 'too_many'; end if;
  if me is null and (select count(*) from public.feedback where user_id is null and created_at > now() - interval '1 hour') >= 30 then
    return 'too_many'; end if;
  insert into public.feedback (user_id, mood, heard, message) values (me, p_mood, p_heard, msg);
  return 'sent';
end $$;

revoke execute on function public.send_feedback(text, text, text) from public;
grant execute on function public.send_feedback(text, text, text) to anon, authenticated;
