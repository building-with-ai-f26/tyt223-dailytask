// Tavern feasts and the Tavern Champion: the display rules that mirror supabase/feasts.sql.
// (The score and rewards are decided in the database; that is tested there, see SECURITY.md.)
const test = require("node:test");
const assert = require("node:assert/strict");
const { loadApp, plain } = require("./helpers");

const { app, run } = loadApp();
const TODAY = "2026-11-25";

test("a feast dish per day you kept up: today once today's list is done, a past day if something got done and nothing due was left", () => {
  const s = app.newState();
  s.quests = [
    { id: 1, name: "a", day: "2026-11-23", done: true, completedOn: "2026-11-23", xpEarned: 10 },   // kept up
    { id: 2, name: "b", day: "2026-11-24", done: true, completedOn: "2026-11-24", xpEarned: 10 },
    { id: 3, name: "c", day: "2026-11-24", done: true, completedOn: "2026-11-25", xpEarned: 10 },   // left undone on the 24th
    { id: 4, name: "d", day: "2026-11-25", done: false },
  ];
  s.goals = [];
  assert.deepEqual(plain(app.feastDayDishes(s, ["2026-11-25", "2026-11-24", "2026-11-23", "2026-11-22"], TODAY)),
    { "2026-11-25": 0, "2026-11-24": 0, "2026-11-23": 1, "2026-11-22": 0 }, "today still has an open quest; the 22nd was quiet");
  s.quests[3].done = true; s.quests[3].completedOn = TODAY;
  assert.equal(app.feastDayDishes(s, [TODAY], TODAY)[TODAY], 1, "one small quest, list done: a dish, same as a busy day");
  s.quests.push({ id: 5, name: "e", day: TODAY, done: false, anytime: true });
  assert.equal(app.feastDayDishes(s, [TODAY], TODAY)[TODAY], 1, "an open Anytime quest doesn't cost the dish");
  assert.equal(run("FEAST_DISH_PER_PERSON_DAY"), 1);
});

test("feast phases: waiting, expired invitations, scheduled, active, over", () => {
  const now = Date.parse("2026-11-25T15:00:00Z");
  assert.equal(app.feastPhase({ status: "waiting", created_at: "2026-11-24T15:00:00Z" }, TODAY, now), "waiting");
  assert.equal(app.feastPhase({ status: "waiting", created_at: "2026-11-22T15:00:00Z" }, TODAY, now), "expired", "invitations last 2 days");
  const f = { status: "active", start_day: "2026-11-26", end_day: "2026-11-28" };
  assert.equal(app.feastPhase(f, "2026-11-25"), "scheduled", "begins the day after the first yes");
  assert.equal(app.feastPhase(f, "2026-11-26"), "active");
  assert.equal(app.feastDayNumber(f, "2026-11-27"), 2);
  assert.equal(app.feastPhase(f, "2026-11-28"), "active", "the last day still counts");
  assert.equal(app.feastPhase(f, "2026-11-29"), "over");
});

test("the shared table: everyone's dishes add up toward 1 dish per person per feast day", () => {
  const two = plain(app.feastTable([{ name: "Me", status: "accepted", xp: 2, me: true }, { name: "Ana", status: "accepted", xp: 3 }, { name: "Cy", status: "invited", xp: 0 }], { goal: 8 }));
  assert.deepEqual([two.total, two.goal, two.plates, two.dishes, two.full], [5, 8, 6, 3, false], "invited guests don't count yet");
  const three = plain(app.feastTable([{ status: "accepted", xp: 3 }, { status: "accepted", xp: 3 }, { status: "accepted", xp: 3 }], { start_day: "2026-12-04", end_day: "2026-12-06" }));
  assert.deepEqual([three.goal, three.plates, three.dishes, three.full], [9, 9, 9, true]);
});

test("rewards are the same for everyone: full 40, half 15, otherwise 5", () => {
  assert.equal(app.feastReward(360, 360), 40);
  assert.equal(app.feastReward(180, 360), 15);
  assert.equal(app.feastReward(179, 360), 5);
});

test("the thank-you line lists what each guest brought, biggest first", () => {
  assert.equal(app.feastThanks([{ name: "Jordan", status: "accepted", xp: 95 }, { name: "Me", status: "accepted", xp: 105, me: true }, { name: "Ana", status: "accepted", xp: 140 }, { name: "Cy", status: "invited", xp: 0 }]),
    "Ana brought 140 dishes · you 105 · Jordan 95");
  assert.equal(app.feastThanks([{ name: "Me", status: "accepted", xp: 50, me: true }, { name: "Ana", status: "accepted", xp: 10 }]), "You brought 50 dishes · Ana 10");
  assert.equal(app.feastThanks([{ name: "Ana", status: "accepted", xp: 1 }]), "Ana brought 1 dish");
});

test("Tavern Champion: last week's top XP among me and friends; nobody if everyone had 0", () => {
  const last = "2026-11-16";
  const friends = [
    { id: 1, status: "accepted", name: "Ana", last_week: last, last_week_xp: 300 },
    { id: 2, status: "accepted", name: "Bo", last_week: "2026-11-09", last_week_xp: 900 },   // an older week doesn't count
    { id: 3, status: "pending", name: "Cy", last_week: null, last_week_xp: null },
  ];
  assert.deepEqual(plain(app.tavernChampions({ name: "Me", last_week: last, last_week_xp: 120 }, friends, last)).map((p) => p.name), ["Ana"]);
  assert.deepEqual(plain(app.tavernChampions({ name: "Me", last_week: last, last_week_xp: 300 }, friends, last)).map((p) => p.name), ["Me", "Ana"], "a tie crowns both");
  assert.deepEqual(plain(app.tavernChampions({ name: "Me", last_week: last, last_week_xp: 0 }, [], last)), []);
});

test("the app no longer talks about battles, and new saves count feast badges", () => {
  const { html } = loadApp();
  assert.doesNotMatch(html.replace(/p_battle/g, ""), /battle/i, "battle wording or code left in the app");
  assert.equal(app.newState().feastBadges, 0);
});

test("weekly feasts: feast days roll over at 6 AM, a feast ends with its week, and the goal fits the days left", () => {
  assert.equal(app.feastDayOf("2026-11-30", 1), "2026-11-29", "1 AM Monday still counts for Sunday");
  assert.equal(app.feastDayOf("2026-11-30", 6), "2026-11-30", "from 6 AM it's Monday");
  assert.equal(app.feastDayOf("2026-11-30", undefined), "2026-11-30", "older saves without an hour keep their date");
  assert.equal(app.feastWeekEnd("2026-11-30"), "2026-12-06", "a Monday feast runs the whole week");
  assert.equal(app.feastWeekEnd("2026-12-03"), "2026-12-06", "a Thursday feast runs to Sunday");
  assert.equal(app.feastWeekEnd("2026-12-06"), "2026-12-06", "a Sunday feast is one feast day");
  assert.equal(app.feastLength({ start_day: "2026-12-03", end_day: "2026-12-06" }), 4);
  const thursday = plain(app.feastTable([{ status: "accepted", xp: 0 }, { status: "accepted", xp: 0 }], { start_day: "2026-12-03", end_day: "2026-12-06" }));
  assert.equal(thursday.goal, 8, "2 people x 4 days x 1 dish");
});
