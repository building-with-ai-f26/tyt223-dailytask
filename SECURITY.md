# DailyQuest security audit (Build 3, Nov 21–22, 2026)

**Lane:** Beginner · **Live app:** https://building-with-ai-f26.github.io/tyt223-dailytask/app/

## What kind of app this is

**An app with sign-in (and AI).** DailyQuest is a static site on GitHub Pages. Guests keep their quests in their own browser. Signed-in users (Supabase Auth, email + password; email confirmation turned off on Dec 2, 2026, see Remaining issues) also sync one save per user to a Supabase Postgres database. Four Supabase Edge Functions run on the server: `suggest` (AI typing suggestions from a small OpenAI model, signed-in users only), `ai-tools` (AI "paste anything → quests" and the weekly chronicle, signed-in users only), `fetch-calendar` (downloads a user's calendar subscription link) and `send-reminders` (push notifications, run every 15 minutes by `pg_cron`). The OpenAI key lives only in Supabase's Edge Function secrets. The local helper `server.js` offers the same AI on the builder's computer with the key in a git-ignored `.env`.

| Piece | Where | Who can reach it |
| --- | --- | --- |
| App (HTML/JS) | GitHub Pages | Everyone |
| `saves` (each user's quests, settings, calendar links) | Supabase Postgres, RLS on | The signed-in owner only |
| `push_subscriptions` (devices with reminders on) | Supabase Postgres, RLS on | The signed-in owner only |
| `push_log` (reminders sent, rate-limit records) | Supabase Postgres, RLS on, no policies | Server functions only (`service_role`) |
| `suggest`, `ai-tools`, `fetch-calendar`, `send-reminders` | Supabase Edge Functions, JWT required | Signed-in users (the scheduled reminder run uses the public key) |
| Secrets (`OPENAI_API_KEY`, `VAPID_PRIVATE_KEY`, service role key) | Supabase Edge Function secrets / provided by Supabase | Server only |

## What I checked and what I found

### 1. Access control: Account B trying to read Account A's data
- **Database rules:** RLS is enabled on all 3 tables. `saves` and `push_subscriptions` each have 4 policies (select, insert, update, delete) that only match rows where `user_id = auth.uid()`. `anon` has **no** table privileges; `authenticated` has only select/insert/update/delete; `push_log` has none for clients.
- **Two-user test inside the database** (temporary users A and B, then rolled back): as A, a query saw only 1 row (A's own) even though B's row existed; A could save and update its own row; **A changed 0 and deleted 0 of B's rows.**
- **Live test as Account B in the browser console** (logged in to the live site as a second account, trying to read, overwrite, delete and impersonate Account A): results and screenshot below in *Security test result*.
- **Without logging in** (public key only, against the live API): reading, inserting and deleting in `saves`, `push_subscriptions` and `push_log` all return **`permission denied` (42501)**. Both functions return **401** without a login (`fetch-calendar` refused even an internal address like `http://169.254.169.254/`).

### 2. Secret key search
Searched the repo, its **full git history on all branches**, and the live site's files (`/`, `/app/`, `/app/sw.js`, `/app/manifest.webmanifest`) for `sb_secret_`, `service_role` keys, `sk-or-`, `sk-ant-`, `sk-proj-`, `sk_live_`, generic `sk-…` keys, private-key blocks and a real `VAPID_PRIVATE_KEY=` value.
- **Found: nothing secret.** The only matches were the placeholder `VAPID_PRIVATE_KEY=replace-with-private-key` in `.env.example` and a code comment that says "Never put the secret / service_role key here".
- `.env` (OpenAI key, VAPID keys) is git-ignored and has **never been committed**.
- Public keys on the live site, which are meant to be public: PostHog `phc_…`, Supabase publishable `sb_publishable_…` (safe because of RLS), the VAPID **public** key.

### 3. File storage
No storage buckets exist (`storage.buckets` is empty). DailyQuest stores no files; `.ics` imports are read in the browser and never uploaded.

### 4. Protecting production from the agent
- AGENTS.md now has an **"Ask me first"** list (deleting data or changing the database; keys, secrets and permissions; anything that costs money) and a **Shipping** section.
- **Manual backup:** all three tables exported on Nov 22, 2026 to `backups/dailyquest-backup-2026-11-22.json` (git-ignored, because it contains personal quests and a private calendar link). The export query is in `backups/README.txt`.
- During this audit the agent's own attempt to read `.env` values into a temp file to compare them was **blocked by Claude Code's safety classifier**; the search was redone using key patterns only. That became a rule in AGENTS.md.

### 5. Spending caps and rate limits
- **The one paid API is OpenAI**, called only by the `suggest` and `ai-tools` functions for signed-in users. `ai-tools` allows **20 pastes and 3 chronicles per day per user** (429 `slow_down`) and shares the daily total. `suggest` allows **30 suggestions per hour per user** (429 `slow_down`) and **`AI_DAILY_LIMIT` (default 300) per day for everyone** (429 `daily_limit`); the app stops asking for the rest of the session after a 429. The local helper `server.js` has its own per-minute and daily caps.
- **Hard monthly OpenAI budget: $3 per month** (set by the owner in the OpenAI dashboard, Dec 1). Once it's reached, OpenAI refuses further requests; AI features show "Couldn't reach the AI" and typing suggestions fall back to the user's own history, so the rest of the app keeps working. The daily cap above already limits the worst case to about 9,000 AI requests a month (300 × 30), roughly $2–3 on gpt-4o-mini, so the budget is a second, hard stop. (An in-code monthly counter was considered but would need a new table, because the `push_log` rows it would count are cleared after 3 days.)
- **Added in this audit:** per-user rate limits on both server routes:
  - `fetch-calendar`: **30 fetches per hour per user**, so it can't be used as a general downloader or hammered. Returns 429 `slow_down`, shown as "Too many refreshes in the last hour."
  - `send-reminders` test notifications: **5 per hour per user**. Returns 429, shown as "You've sent several tests already."
- **Database writes** (`saves`, `push_subscriptions`) come straight from the browser, but only for signed-in users, only to their own row (RLS), and the app batches saves (one upload about a second after changes stop). Database rules in `supabase/limits.sql` cap each save at 1 MB and **each account at 5 devices in `push_subscriptions`** (added Dec 1): a 6th device is refused with `device_limit` (the app says "Reminders are already on for 5 devices"), while turning reminders back on for a saved device still works. Tested live in a rolled-back transaction: 5 saved, the 6th refused, re-enabling device 3 worked, after removing one a new device saved, and another account was unaffected. Supabase Auth itself rate-limits sign-ups, logins and emails.

### 6. Dependency audit
There is no `package.json`; the app uses no npm packages. Its one browser library, `@supabase/supabase-js@2.118.0`, is loaded from jsDelivr with a pinned version and a **Subresource Integrity hash**. Since Dec 2, if jsDelivr is blocked (school or work networks, VPNs, ad blockers), the same pinned file loads from unpkg; the same hash applies, so a changed file from either CDN is refused. The Edge Functions use `web-push@3.6.7` and `@supabase/supabase-js@2.118.0`; `npm audit` on those exact versions: **found 0 vulnerabilities**.

### 7. Agent security review (trying to break the app)
| Attack | Result |
| --- | --- |
| Script injection (`<img onerror>`, `<svg onload>`) in quest, routine, template, reward and reward-emoji names, calendar event titles and locations, calendar names and calendar error text, then render every tab, Profile chapter, the edit sheet and the typing suggestion | **Blocked:** 0 injected elements, 0 scripts ran; everything rendered as text (`esc()` on all user text, `toast()` escapes) |
| Read / insert / delete every table with only the public key | **Blocked:** `permission denied` on all 3 tables |
| Call `suggest`, `fetch-calendar` and `send-reminders` without a login, and ask `fetch-calendar` for an internal cloud address | **Blocked:** 401 (`login_required`) |
| Call `ai-tools` without a login | **Blocked:** 401 (`login_required`) |
| Make the AI return junk or harmful quests (bad JSON, invented dates, unknown categories, 40 items, HTML in names) | **Contained:** strict JSON schema, then `cleanPasteQuests` drops or repairs each field, caps at 15 items, and the app escapes names. Nothing is added until the player ticks and confirms (24 unit checks plus a browser test) |
| Send a huge or tampered chronicle request | **Bounded:** `readChronicle` keeps only known fields, caps numbers and at most 8 quest names of 60 characters |
| Spend the owner's OpenAI credits: call `suggest` more than 30 times in an hour | **Blocked:** call 31 returns 429 (`slow_down`); see the AI rate-limit test below |
| Prompt injection through the typed text or recent quest names | Low impact: the reply is only a suggestion, cut to 60 characters, escaped before display, and never acted on |
| Calendar fetcher as an open downloader (other sites, `http://`, `user:pass@`, odd ports, look-alike hosts such as `calendar.google.com.evil.example`) | **Blocked** by an allow-list of calendar sites, checked again after redirects (40 unit checks) |
| Anyone triggering the scheduled reminder run with the public key | **Allowed but harmless:** each reminder is claimed once in `push_log`, so no duplicates are sent. **Fixed:** the reply no longer reveals how many users have reminders on |

**Supabase security advisor:**
- `push_log` has RLS with no policy (INFO): intentional, server-only.
- `pg_net` extension installed in the `public` schema (WARN): created there when setting up the reminder schedule. **Fixed** (see below).
- Leaked-password protection is off (WARN). See *Remaining issues*.

### 8. Second round: attacks as a signed-in user (Nov 22)
| # | Attack | Finding | Fix |
| --- | --- | --- | --- |
| F1 | Connect a calendar from `brightspace.attacker.com` | **Allowed:** the allow-list accepted any host with "brightspace" in its name, so the server would fetch an attacker's site | Only `.edu` school Brightspace hosts (e.g. `brightspace.nyu.edu`) or official `*.brightspace.com` / `*.d2l.com`; same rule in the app (35 checks) |
| F2 | A calendar site redirects the server to another address | **Possible:** redirects were followed first and checked afterwards (blind server-side request forgery) | The fetcher follows redirects itself, at most 3, checking each destination **before** requesting it |
| F3 | Save a fake "phone" push address (any URL) in `push_subscriptions`, then request a test notification | **Possible:** the reminder server would send a request to that URL | `send-reminders` only sends to real browser push services (Apple, Google, Mozilla, Microsoft) and deletes fake addresses (14 checks) |
| F4 | A crafted date such as `\"><img onerror=…>` in the paste-review list | **Script ran** in the test: the date was placed in the page unescaped (the real server already rejects such dates, so it wasn't reachable in practice) | Escaped every value placed in HTML attributes (paste review, typing preview, edit sheet), and the app re-checks the server's dates and times; re-test: 0 scripts |
| F5 | Any future script-injection bug could send the login session to another site | **No Content-Security-Policy** | Added a CSP `<meta>` tag: scripts only from the page, jsDelivr, unpkg (backup for the same pinned file, added Dec 2) and PostHog; data only to Supabase, PostHog and the holidays API; no plugins, frames or `<base>` tricks. A real-browser run across every tab and pop-up showed **0 violations**, with Supabase, PostHog, fonts and the service worker all working |
| F6 | A signed-in user uploads a huge save | **Possible:** no size limit on `saves.data` (affects only their own row, but could fill the free database) | **Fixed:** database rules (`supabase/limits.sql`): a save over 1 MB is refused, and push addresses must be `https://` and under 1,000 characters. Backup taken first; tested in a rolled-back transaction (big save refused, `http://` address refused, both existing saves still valid); anonymous reads and writes still `permission denied` |

Re-checked as clean in this round: paste review, chronicle, landmark pop-up and settings with injected HTML (0 scripts); all four functions refuse callers who aren't logged in (401).

### 9. Friends (Build 4, Nov 24)
New tables `profiles` (each player's public hero card) and `friendships` (requests), in `supabase/friends.sql`. Backup taken first.

- **What friends can see:** only a hero name, avatar, level, streak and XP this week. The app sends just those five numbers/ids from the save; quest names, calendars, rewards and email never leave it (checked in the browser test: the uploaded card never contained a quest name).
- **Players can read and change only their own card.** Friends' cards and every friend action go through five database functions (`find_players`, `request_friend`, `respond_friend`, `remove_friend`, `friend_list`) that check who is asking. The `friendships` table has no direct access at all.
- **Before a request is accepted**, the other person sees only name, avatar and level, not streak or weekly XP.
- **Friends are added by friend code only** (the builder removed invite links and name search on Nov 25), and every request must be accepted by the other person. The app creates cards with `searchable = false` and switches it off for older cards, so the database's name search returns no one. (`find_players` still limits any search to 3+ characters, 8 results, and treats `%` and `_` as plain text.)
- **Spam limits:** 20 unanswered requests and 200 friends per player.
- **Tested in the database** (rolled-back transaction, both real accounts): A can't create B's card; no direct friendships access; B sees only their own card row and can't change A's; a wildcard search returns nothing; requesting yourself or twice is refused; B can't accept B's own request; weekly XP is hidden until accepted; turning off search hides A while the code still works; signed-out visitors get `permission denied` on the tables and the functions.
- **Tested in the browser** (fake server): a friend named `<img src=x onerror=…>` with a script in their avatar field shows as plain text and runs nothing.
- **Supabase advisor:** warns that signed-in users can call the five functions. That is intended: they are the only way to reach friends data, and each checks the caller.

### 10. Battles and the Tavern Champion (Build 4, Nov 25)
New tables `battles` and `battle_players` and two new hero-card columns (`last_week_xp`, `last_week`), in `supabase/battles.sql`. Backup taken first.

- **No direct table access.** Five functions (`start_battle`, `respond_battle`, `report_battle_xp`, `my_battles`, `claim_battle_prize`) check who is asking; two helpers live in a `private` schema the API can't reach.
- **Who can be challenged:** only accepted friends who leave **Open to battles** on; 1 to 5 friends per battle; at most 3 battles at once and 10 new battles a day per player.
- **XP is reported by each player's app** (the save lives in the browser), so the server limits it: only days inside the 3-day window and not in the future, at most **150 XP per day**, at most 7 days per report. A player who edits their own app could still claim up to the cap; that is the accepted limit for a friendly game.
- **Prizes are paid once per player** (`claimed` flag) and only after the last day. Players in a battle see each other's name, avatar and battle XP, not friend codes or ids.
- **Tested in the database** (rolled-back transaction, both real accounts, 24 checks): strangers, an empty list and a fake date are refused; the creator can't accept their own battle; invitees can accept once; it starts the next day; reports before the start count nothing; 500 XP is counted as 150, future days and junk keys are ignored; 8-key reports are refused; claiming early is refused; prizes (50 coins + trophy for the winner, 5 for the other) are paid once; a player with battles off can't be challenged and nobody can switch it on for them; a 4th battle is refused; declined battles disappear; signed-out visitors get `permission denied`.
- **Supabase advisor:** the same expected warning for signed-in users calling these functions.

### 11. Battles become Tavern Feasts (Build 4, Nov 25)
The builder replaced competitive battles with a cooperative **Tavern Feast** (friends fill one table together for 3 days). `supabase/feasts.sql` adds six functions (`start_feast`, `respond_feast`, `cancel_feast`, `report_feast_xp`, `my_feasts`, `claim_feast_reward`) on the same locked tables (still named `battles` / `battle_players` internally). Backup taken first, including a new account's save.

- **One feast at a time** per person; only accepted friends with **Open to feast invites** on; only the host can cancel, and only before anyone says yes.
- **Same XP limits** as before: days inside the window only, at most 150 per person per day. **Everyone gets the same reward** (full table 40 coins + badge, half 15, otherwise 5), paid once per person after the last day.
- **Tested in the database** (rolled-back transaction, both real accounts, 19 checks): strangers refused; a second feast refused while in one; a guest can't cancel the host's feast; the host can cancel only before a yes; the goal grows with the party (180 then 360); 400 XP counts as 150; claiming early refused; both players get the same 15 coins for 250/360 and 40 for a full table, once each; signed-out visitors refused.
- The old battle functions are removed after the app update goes live (`feasts.sql`, last lines).

### 12. Round 3: attacking the new features (Dec 1)
Friends, feasts, shared quests, feedback, the reminder-device cap and Tavern news were attacked three ways. Database tests ran as real accounts inside transactions that were rolled back; nothing changed.

**As an outsider with only the public key:** all 10 tables refused reads (`42501`), inserts, updates and deletes; all 16 sign-in-only functions refused (`permission denied for function`); the private helpers aren't reachable; all four server functions answered 401 without a login. Only `send_feedback` works signed out, on purpose (rate-limited).

**As a signed-in attacker (a test account going after two others):**

| Attack | Result |
| --- | --- |
| Read, overwrite or create another person's save | Only own row visible; 0 rows changed; insert refused |
| Read or rename another hero card; move my card onto theirs | Only own card visible; 0 rows; refused |
| Read the friendships table; accept or delete someone else's friendship | Refused; `false`; `false` |
| Join, cancel, see or collect another person's feast | `not_invited`, `false`, not listed, `not_in_feast` |
| Report feast XP from the future | Ignored (0) |
| Share a quest through someone else's friendship | `not_friends` |
| Add a reminder device to another account; point reminders at an `http://` attacker site | Refused (RLS, then the https rule) |
| Upload a save over 1 MB; feedback over 1,000 characters; wildcard player search | Refused; `bad_message`; 0 results |
| **Set my own card to level 99,999 and 999,999 weekly XP** | **Allowed** (finding R3-1) |

**Hidden code in friend-supplied text:** names, avatars, shared-quest titles, feast players and Tavern news lines carrying `<img onerror>` and `<svg onload>` were rendered on every screen, the share sheet and a toast: no code ran and no element was injected (browser test "hidden code in friends' names…").

**The browser:** the app could be framed by another website (clickjacking), because GitHub Pages can't send `frame-ancestors` and a CSP `<meta>` can't set it (finding R3-2).

| # | Finding | Fix |
| --- | --- | --- |
| R3-1 | Players write their own hero card, so absurd numbers could top the Guest book and take the Tavern Champion crown | `supabase/limits.sql` rule 4: level ≤ 1,000, streak ≤ 3,660, weekly XP ≤ 10,000 (far above any real player). The game stays self-reported, so smaller cheats remain possible; feast XP is also capped at 150 a day on the server |
| R3-2 | Clickjacking: another site could frame the app | The app refuses to run inside another website's frame and offers a link to open it directly (tested with an attacker page on a different origin) |
| R3-3 | **Shared web address.** The app lives at `building-with-ai-f26.github.io`, which about 40 other course projects share; browsers treat it as one site, so a malicious or hacked page in any of them could read DailyQuest's browser storage (the login session, the calendar link, the quests) | Not fixable in code: needs DailyQuest on its own address (a custom domain on GitHub Pages, about $12/year, or a separate GitHub Pages site). Listed under Remaining issues |

### 13. Connect an AI assistant (MCP) and voice typing (Dec 4)

New access route: the `mcp` Edge Function, deployed **without** Supabase's login check (assistants can't send one). A 64-character private link replaces the login.

| Risk | How it's handled |
| --- | --- |
| Someone gets the link | Add-only: it can drop plain-text quests into `quest_inbox` and read today's quest names, nothing else (no delete, edit, rewards, friends, settings). 60 quests a day, 100 waiting, 300 characters, 15 per call. The player sees each batch with Undo, and **Turn off** deletes the link at once. Making a new link turns the old one off. |
| Database leak exposes links | Only the SHA-256 hash is stored (`assistant_links.token_hash`); the secret is shown once in the app and never saved in the journal or localStorage (browser test checks this). |
| Players reading or forging links/inbox rows | Both tables have RLS on and `revoke all from anon, authenticated`. Players get no access to `assistant_links` (only three `security definer` functions that never return the hash) and only read/delete on their own inbox rows; only `service_role` can add to the inbox. |
| Script in assistant-sent text | The app treats inbox text like typed text: parsed by `parseEntry`, shown with `esc()`. |
| Quest text in logs or analytics | The function logs counts only; PostHog gets `assistant_quests_added` (count), `assistant_link_created`/`revoked` and `voice_input` (heard yes/no, word count). |
| Voice audio | Handled by the browser's own speech service; DailyQuest never receives audio. |

### 14. Round 4: everything since round 3 (Dec 5)

Covered: the assistant link (`mcp` function, `assistant_links`, `quest_inbox`), feasts counting dishes (`report_feast_xp`), experiments and `posthog.identify`, the inbox pick-up, and the new screens (tour, feast Collect, reward-idea shuffle).

| Check | Result |
| --- | --- |
| Public key against every table, including `assistant_links` and `quest_inbox` (read, and insert into the inbox) | All `permission denied` (42501) |
| Public key against the link and feast functions (`create_assistant_link`, `revoke_assistant_link`, `assistant_link_status`, `report_feast_xp`, `claim_feast_reward`, `start_feast`) | All `permission denied` |
| `mcp` with a wrong link, no link, and GET | 401, 401, 405 |
| Supabase security advisor | Same notices as before, all known: tables with no policies on purpose (functions only), `security definer` functions callable by signed-in users (that is how the app calls them), `send_feedback` open to signed-out visitors (on purpose), leaked-password protection off |
| `report_feast_xp` | Only days inside the feast and up to today count, at most 1 dish a day, a dish once brought stays; at most 7 days per call |
| Assistant text in the app | Read by the normal parser and shown through `esc()` (the toast too); ids remembered so nothing is added twice |
| Analytics | `posthog.identify` uses the random account id, never the email; new events (`day_opened`, `day_cleared`, tour events) send counts only |
| Content-Security-Policy on the live page | Unchanged and still blocks unknown script and data destinations |

**Found and fixed: R4-1, batch requests could slip past the assistant limits.** The `mcp` function handled a batch of up to 20 messages all at once. Each add checks the daily (60) and waiting (100) limits before inserting, so 20 parallel `add_quests` calls could all pass the check together and add up to 300 quests in one request. Only someone holding the private link could do it, and only to that player's own inbox, but it broke the stated limits. Batches now run one message after another (`handleBody` in `rules.ts`), with a test that fires 20 batches of 15 and checks that no more than 60 get through.

## What I fixed
1. Added per-user rate limits to `fetch-calendar` (30/hour) and test notifications (5/hour), with friendly messages in the app; built the AI `suggest` function with a login requirement, 30/hour per user and a daily cap from the start.
2. Removed user counts from the scheduled reminder run's reply.
3. Made a manual database backup and git-ignored the `backups/` folder.
4. Added the Shipping section, the "Ask me first" list and rules from real agent mistakes to AGENTS.md.
5. Moved the `pg_net` extension from `public` to the `extensions` schema, after confirming the backup was current. I then fired the reminder job's request once to confirm the schedule still works (200 `{"ok":true}`); the advisor warning is gone.
6. Earlier in Build 3 (found while building): granted logged-in users and the server exactly the table access they need. New Supabase projects grant none, and anonymous access stays at zero.

**What text goes to OpenAI:** for typing suggestions, the start of the quest being typed and up to 15 recent quest names; for "paste anything", the pasted text (up to 4,000 characters; the app warns not to paste passwords or sensitive details); for the chronicle, this week's counts, up to 8 finished quest names, the boss, streak, landmark and weekly-goal progress. None of it is logged by DailyQuest's functions.

7. Second-round fixes F1–F6 above (calendar allow-list, redirect checks, push-address check, attribute escaping, Content-Security-Policy, database size and push-address rules).
8. Build 3 feedback (Dec 1): a hard $3/month OpenAI budget, and at most 5 reminder devices per account (`supabase/limits.sql`, rule 3).
9. Round 4 (Dec 5): R4-1, assistant batch requests now run one at a time so the daily and inbox limits hold (`mcp` redeployed).

## Remaining issues
- **Shared web address (R3-3, the biggest remaining risk).** Every project in the course's GitHub organisation is served from `building-with-ai-f26.github.io`, so their pages share DailyQuest's browser storage. Until DailyQuest moves to its own domain, a malicious or compromised classmate page could read a visitor's login session, calendar link and quests. Planned fix: a custom domain (part of the demo-day funding plan).
- **The game is self-reported.** XP, levels and streaks are worked out in the player's browser; the database only rejects absurd values and counts at most one feast dish per player per day (it capped feast XP at 150 a day before Dec 4). Fine for a personal planner with friendly rewards; a prize with real value would need the server to verify progress.
- **`find_players` has no rate limit.** It only matches an exact 6-character code (about a billion possibilities) and returns a name, avatar and level, so guessing codes isn't practical.
- **Leaked-password protection** (blocks passwords found in data breaches) is a Supabase Auth setting that may need a paid plan; the minimum password length is 8.
- **The CSP allows inline scripts** (`unsafe-inline`), because the app is one HTML file with inline code. It still blocks scripts from unknown sites and sending data anywhere except the app's own services. Escaping all user text remains the main defense (tested).
- **The assistant link appears in Supabase's request logs.** The link's secret is part of the address, and the function logs record the full address. Only the project owner can open those logs, and the free plan keeps them about a day. Assistants that can send a header can use `Authorization: Bearer <secret>` with the plain `/functions/v1/mcp` address instead, which keeps the secret out of the logs. **Turn off** or a new link makes any old one useless.
- **The scheduled run can be triggered by anyone with the public key.** It's harmless (no duplicate sends, no data returned) but uses free-tier function invocations; a shared secret could restrict it later.
- **Browser writes are limited by sign-in, RLS and app batching, not a server-side rate limit.** A signed-in user could write to their own row rapidly; this only affects their own data.

- **Email confirmation is off (Dec 2, on purpose).** New players go straight into their journal, and Supabase's built-in email service (limited sends per hour) no longer blocks sign-ups. The trade-off: someone could sign up with an email address they don't own, and making many accounts is easier. Each account still sees only its own data (RLS), and AI use stays bounded by the shared daily cap (`AI_DAILY_LIMIT`) and the OpenAI monthly budget even if per-user limits are spread across new accounts. Password reset still goes to the real inbox, so the true owner can take the address back. Turn **Confirm email** back on (Supabase → Authentication → Sign In / Providers → Email) if fake sign-ups show up; the app already handles both settings.
- **In-app feedback can be sent without logging in (Dec 1, on purpose).** `send_feedback` is callable by `anon` (the advisor flags it) so demo-day visitors can leave notes. The `feedback` table itself has no API access (reads and direct writes return `permission denied`, tested), notes are 1-1000 characters, and the function allows 5 a day per account and 30 an hour from all signed-out visitors together. Worst case is a flood of 30 junk notes an hour, which the builder can delete in the dashboard.

## Security test result
Logged in on the live site as **Account B**, running this in the browser console (DevTools → Console):

```js
(async () => {
  const db = account.client, me = account.user;
  const A = "601be6a2-f087-47f1-81ae-68ce3b9b43c2";                 // Account A's user id
  console.log("Logged in as Account B:", me.email);
  const r1 = await db.from("saves").select("user_id").eq("user_id", A);
  console.log("1. Read A's save →", r1.error ? "BLOCKED: " + r1.error.message : r1.data.length + " rows");
  const r2 = await db.from("saves").select("user_id");
  console.log("2. Read every save → visible rows:", r2.data.length, "(only my own)");
  const r3 = await db.from("saves").update({ data: { hacked: true } }).eq("user_id", A).select();
  console.log("3. Overwrite A's save → rows changed:", r3.data ? r3.data.length : 0);
  const r4 = await db.from("saves").delete().eq("user_id", A).select();
  console.log("4. Delete A's save → rows deleted:", r4.data ? r4.data.length : 0);
  const r5 = await db.from("saves").insert({ user_id: A, data: { hacked: true } });
  console.log("5. Write a save as A →", r5.error ? "BLOCKED: " + r5.error.message : "ALLOWED (bad!)");
  const r6 = await db.from("push_log").select("*");
  console.log("6. Read the server log →", r6.error ? "BLOCKED: " + r6.error.message : r6.data);
})();
```

Expected: **1 → 0 rows, 2 → 1 row (my own), 3 → 0 changed, 4 → 0 deleted, 5 → blocked, 6 → blocked.** (The same rules already passed the two-user test inside the database.) Observed on the live site (Nov 22): **matched the expected results**; screenshot submitted with the Build 3 assignment.

### AI rate-limit test
Logged in on the live site (any account), in the browser console. This makes 31 small AI calls (a fraction of a cent in total):

```js
(async () => {
  const codes = [];
  for (let i = 1; i <= 31; i++) {
    const { error } = await account.client.functions.invoke("suggest", { body: { text: "coffee chat with " + i, recent: [] } });
    codes.push(error && error.context ? error.context.status : 200);
  }
  console.log("status codes:", codes.join(" "));
  console.log("first 429 at call", codes.indexOf(429) + 1);
})();
```

Expected: calls 1–30 return 200 and **call 31 returns 429**. Without a login every call returns 401. Observed on the live site (Nov 22): **matched the expected results** (calls 1–30 succeeded, call 31 was refused with 429).
