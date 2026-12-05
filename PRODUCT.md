# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Anyone overwhelmed by their to-do list who would like life to feel more like a game: working professionals and students alike, juggling work or classes, career moves, friends and personal life across too many apps. (Updated Dec 1, 2026: the first testers and the customer story were NYU Stern MBA students, the builder's Pod 13 classmates, but the product is for all busy people.)

Primary situation: **quick check-ins on a phone**, between meetings or classes, or on the go, to see what to do today, tick things off, and capture a new task the moment it comes up. Weekly planning also happens, but the phone check-in is the moment the product is designed around.

## Product Purpose

DailyQuest is a gamified task planner. Users add tasks whenever something comes up, or in one quick weekly session; each day they open the app, see only today's quests, and follow the list without re-planning. Finishing quests earns XP, levels, streaks and coins they spend on real-life rewards they choose themselves.

It exists because busy people piece their day together from five or more places (work and personal calendars, email, Slack or Teams, course sites like Brightspace, personal notes), things slip (a forgotten follow-up, a missed deadline, a friend's birthday), and managing life feels like another job.

Success: users finish what today actually needs, keep deadlines from slipping, and stop losing tasks between apps. Success is **not** how many quests they complete (updated Dec 4, 2026).

## Positioning

Three things together, confirmed by the builder as core:

1. **Game rewards that feel earned.** XP, levels, streaks, badges and a self-stocked reward shop make staying on top of life feel like progress instead of pressure. Lifetime XP (levels) is separate from spendable coins, so claiming a reward never lowers a level.
2. **One place, not five apps.** Today's quests, weekly goals, and imported calendar events live together.
3. **Type it like you'd say it.** One box; plain English such as "exercise 3 times a week" or "coffee chat at 3pm" becomes the right kind of quest, with no form to fill in.

Categories are shown as **Work & Study, Growth, Social, Personal** so they fit both jobs and classes (stored internally as Class, Recruiting, Events, Personal). The welcome sheet offers a working sample and a student sample. Templates (follow-ups, thank-you notes) help but are not a core differentiator.

## Operating Context

- Used on a phone for quick check-ins; laptop use is secondary but must still work.
- Users capture tasks in the moment: after a coffee chat, when an assignment is posted, when an event is announced.
- Users export their Google Calendar as a `.ics` file and import it so class and recruiting events appear on the day's schedule.
- Built for the NYU Stern course Building with AI (Fall 2026), with weekly builds, a public Product Page with a living PRD (`docs/index.html`), and user testing in Build 4.

## Capabilities and Constraints

**Current capabilities** (prototype at `docs/app/index.html`, live at https://building-with-ai-f26.github.io/tyt223-dailytask/app/):
- Type-to-add with rule-based parsing of dates, times, categories, difficulty and repeats (no AI).
- Smart compose: while typing, a faint suggested ending from the user's own past quests and templates (Tab, the right arrow or a tap accepts it). Optional AI suggestions from OpenAI when the app runs through `node server.js` on the builder's computer, with a daily cap.
- Quick templates with a fill-in blank; users can save their own.
- Today's Quests with overdue items on top; tap a circle to complete.
- Weekly goals ("N times a week") and repeating quests (daily or chosen weekdays); unfinished quests roll over.
- Schedule timeline with timed quests and read-only calendar events; `.ics` import in the browser.
- Reward shop, badges, themes, level-up and "Day cleared!" moments.
- Bottom tabs: Today, Week, Shop, Profile.
- PostHog analytics and session replay, with all text masked in the app.
- Installable home-screen app (PWA) with the Sprout icon; works offline. No App Store listing (that would cost $99/year).
- Connected calendars by subscription link (Google, Outlook, iCloud, Brightspace), refreshed automatically through a free Supabase Edge Function; read-only.
- Reminder notifications for logged-in users of the home-screen app: 8:00 AM summary and 30 minutes before timed quests, sent by a free Supabase Edge Function every 15 minutes.
- Optional accounts (Supabase: email + password) that sync the save across devices; guests keep using the app without one.

**Terminology:** quests; categories Class, Recruiting, Events, Personal; difficulty Easy / Medium / Hard; XP and lifetime XP (levels); coins (spendable XP); streak; weekly goals; repeating quests; reward shop; Day cleared.

**Firm constraints:**
- **Free hosting ($0).** Static hosting on GitHub Pages plus Supabase's free plan; no paid servers. AI typing suggestions are optional and capped: signed-in users only, 30 per hour each, a daily total cap and an OpenAI monthly budget, with free suggestions from the user's own past quests otherwise (updated Nov 21, 2026).

**Current state, not commitments** (the builder did not mark these firm):
- Login is optional, never required to use the app.
- Data stays in the user's browser (`localStorage`), so it does not sync across devices.

**Out of scope for v1:** live Google Calendar sync (`.ics` import only; planned later), automatic imports from Brightspace, Gmail, LinkedIn or Slack, and social or team features.

**Undecided:** final XP numbers (recruiting bonus, streak bonus, weekly goal bonus and level size are placeholders); the riskiest assumption and architecture sections of the PRD.

## Brand Commitments

- Name: **DailyQuest**.
- **The look is an elegant fantasy quest journal with pixel RPG accents** (chosen by the builder on November 15, 2026, replacing the earlier cute, purple quest-board look). Binding: a warm parchment page, forest green for selected and primary actions, antique gold reserved for XP, levels, achievements and rewards, a serif for headings with a clean sans for functional text, and pixel art used selectively (avatar, category and reward icons, badges, level and XP numbers), never as the whole interface. The crowned pixel mascot and the game feel of earning XP, leveling up and claiming rewards stay. Decoration is reserved for special moments (header, celebrations, sheets), not every card.

## Evidence on Hand

- Living PRD and weekly build log: `docs/index.html` (public Product Page).
- Working prototype: `docs/app/index.html`, with pre-loaded sample quests, rewards and calendar events for demos.
- Prototype screenshot: `docs/prototype.png` (Week tab, sample data).
- PostHog analytics installed on November 15–16, 2026; no meaningful usage data yet.
- **No user testing results, testimonials, customer names or usage numbers exist yet.** Do not invent any.

## Product Principles

1. **Today first.** Opening the app answers "what do I do now?" in one glance on a phone.
2. **Capture in seconds.** Adding a task should never take more than a sentence or a couple of taps.
3. **Progress you can feel.** Every completion should visibly pay off, and rewards should be the user's own.
4. **One place.** Prefer bringing a user's scattered tasks and events together over adding new places to check.
5. **Free and simple to run.** New features must work within static hosting at $0; AI extras must be optional, capped, limited to signed-in users, and degrade to the free version.
6. **Done, not more.** The goal is today's list done and the schedule under control, not volume. A light day with everything finished is a full win; no-deadline (Anytime) items carry no pressure and can take as long as they take; nothing should reward doing more over keeping up, or make a quiet day feel like falling behind. Judge features and experiments by this (builder decision, Dec 4, 2026).
