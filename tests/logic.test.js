// Game rules: XP, streaks, shields, levels, rewards, weekly goals, routines, rescheduling, editing, sync choice.
const test = require("node:test");
const assert = require("node:assert/strict");
const { loadApp, plain } = require("./helpers");

const { app, run } = loadApp();
run("random = () => 0");          // the daily loot chest always pays the minimum (5 coins)
const TODAY = "2026-11-25";       // a Wednesday
const day = (n) => app.addDays(TODAY, n);
const quest = (s, extra) => app.addQuest(s, Object.assign({ name: "Pay bill", category: "Personal", difficulty: "Easy", date: TODAY, dateType: "day" }, extra), TODAY);

test("XP per quest: 10 / 25 / 50, plus 10 for Recruiting", () => {
  assert.equal(app.questXp({ difficulty: "Easy", category: "Personal" }), 10);
  assert.equal(app.questXp({ difficulty: "Medium", category: "Class" }), 25);
  assert.equal(app.questXp({ difficulty: "Hard", category: "Events" }), 50);
  assert.equal(app.questXp({ difficulty: "Easy", category: "Recruiting" }), 20);
});

test("completing a quest pays XP and the daily chest, finishing today's list starts a streak, and can't be repeated", () => {
  const s = app.newState(), q = quest(s);
  app.settleStreak(s, TODAY);
  const r = app.completeQuest(s, q.id, TODAY);
  assert.equal(r.xp, 10);
  assert.equal(r.chest, 5);
  assert.equal(s.lifetimeXp, 10);
  assert.equal(s.spendableXp, 15, "XP plus chest coins");
  assert.equal(app.currentStreak(s, TODAY), 1, "today's list is done: 1 day kept up");
  assert.equal(q.done, true);
  assert.equal(q.completedOn, TODAY);
  assert.equal(q.xpEarned, 10);
  assert.equal(app.completeQuest(s, q.id, TODAY), null, "a finished quest can't be finished again");
});

test("today counts toward the streak only once everything due today is done; Anytime quests don't count", () => {
  const s = app.newState();
  Object.assign(s, { streak: 3, streakDay: day(-1) });
  const a = quest(s), b = quest(s);
  quest(s, { dateType: "none" });   // Anytime
  app.completeQuest(s, a.id, TODAY);
  assert.equal(app.currentStreak(s, TODAY), 3, "one of two due quests done: not yet");
  app.completeQuest(s, b.id, TODAY);
  assert.equal(app.currentStreak(s, TODAY), 4, "everything due is done, the Anytime one can wait");
  assert.equal(app.openToday(s, TODAY), 0);
  assert.equal(app.anytimeOpen(s, TODAY), 1);
  assert.equal(app.checkDayCleared(s, TODAY), true, "an Anytime quest never blocks clearing the day");
});

test("only the day's first quest opens the chest and pays the streak bonus", () => {
  const s = app.newState();
  Object.assign(s, { streak: 3, bestStreak: 3, streakDay: day(-1), lastCompletedOn: day(-1) });
  const first = app.completeQuest(s, quest(s).id, TODAY);
  assert.equal(first.bonus, 5);
  assert.equal(first.xp, 15);
  const second = app.completeQuest(s, quest(s).id, TODAY);
  assert.equal(second.bonus, 0);
  assert.equal(second.chest, 0);
  assert.equal(app.currentStreak(s, TODAY), 4, "the streak counts days, not quests");
});

test("streak = days kept up: quiet days hold it, a day with something left undone breaks it, a shield covers that day", () => {
  // kept up two days ago, nothing due yesterday (quiet): still alive, +1 only for the day with something done
  const s = app.newState();
  Object.assign(s, { streak: 5, bestStreak: 5, streakDay: day(-3) });
  const done = quest(s); done.day = day(-2); done.done = true; done.completedOn = day(-2);
  app.settleStreak(s, TODAY);
  assert.equal(s.streak, 6, "day -2 kept up, day -1 quiet");
  assert.equal(s.streakDay, day(-1));
  app.settleStreak(s, TODAY);
  assert.equal(s.streak, 6, "settling twice changes nothing");

  // a quest left undone yesterday breaks it
  const t = app.newState();
  Object.assign(t, { streak: 6, streakDay: day(-2) });
  const left = quest(t); left.day = day(-1);
  const out = app.settleStreak(t, TODAY);
  assert.equal(t.streak, 0);
  assert.equal(out.broke, 6);

  // moving it to today (or skipping a routine) counts as handling it
  const m = app.newState();
  Object.assign(m, { streak: 6, streakDay: day(-2) });
  quest(m);   // its day is today
  const g = app.addGoal(m, { name: "Gym", category: "Personal", difficulty: "Easy", target: null, days: [0, 1, 2, 3, 4, 5, 6] });
  g.skipped = [day(-1)];
  app.settleStreak(m, TODAY);
  assert.equal(m.streak, 6);

  // a missed routine breaks it unless a shield is held
  const h = app.newState();
  Object.assign(h, { streak: 6, streakDay: day(-2), shields: 1 });
  app.addGoal(h, { name: "Gym", category: "Personal", difficulty: "Easy", target: null, days: [0, 1, 2, 3, 4, 5, 6] });
  assert.equal(app.settleStreak(h, TODAY).shieldUsed, 1);
  assert.equal(h.shields, 0);
  assert.equal(h.streak, 6);

  // Anytime quests left undone never break it
  const a = app.newState();
  Object.assign(a, { streak: 2, streakDay: day(-2) });
  const any = quest(a, { dateType: "none" }); any.day = day(-1);
  app.settleStreak(a, TODAY);
  assert.equal(a.streak, 2);
});

test("old saves keep a living streak (without today) and lose a dead one", () => {
  const s = app.newState();
  Object.assign(s, { streak: 6, lastCompletedOn: day(-1) });
  app.settleStreak(s, TODAY);
  assert.deepEqual([s.streak, s.streakDay], [6, day(-1)]);
  const t = app.newState();
  Object.assign(t, { streak: 6, lastCompletedOn: day(-3) });
  app.settleStreak(t, TODAY);
  assert.equal(t.streak, 0);
  const u = app.newState();
  Object.assign(u, { streak: 4, lastCompletedOn: TODAY });
  app.settleStreak(u, TODAY);
  assert.equal(u.streak, 3, "today is added back once today's list is done");
});

test("levels: every 100 lifetime XP; spending coins never lowers the level", () => {
  assert.equal(app.levelOf(0), 1);
  assert.equal(app.levelOf(99), 1);
  assert.equal(app.levelOf(100), 2);
  const s = app.newState();
  s.lifetimeXp = 95;
  const r = app.completeQuest(s, quest(s).id, TODAY);
  assert.deepEqual([r.levelBefore, r.levelAfter], [1, 2]);
  const reward = app.addReward(s, "Boba run", 10);
  assert.equal(app.claimReward(s, reward.id, TODAY), true);
  assert.equal(app.levelOf(s.lifetimeXp), 2);
});

test("level curve: 100 XP per level up to level 5, then each level needs 40 XP more; Level 10 is 1,500 XP", () => {
  assert.deepEqual([2, 3, 4, 5, 6, 7, 8, 9, 10].map(app.levelStart), [100, 200, 300, 400, 540, 720, 940, 1200, 1500]);
  for (let xp = 0; xp < 400; xp += 7) assert.equal(app.levelOf(xp), Math.floor(xp / 100) + 1, "quick early levels at " + xp + " XP");
  assert.equal(app.levelOf(539), 5);
  assert.equal(app.levelOf(540), 6);
  assert.equal(app.levelOf(1500), 10);
});

test("Hard soft cap: the first 3 Hard quests a day pay Hard XP, later ones pay Medium; tomorrow it resets", () => {
  const s = app.newState(), day = "2026-12-02";
  const add = (n) => app.addQuest(s, { name: "Big " + n, category: "Personal", difficulty: "Hard", date: day, dateType: "day" }, day);
  const qs = [1, 2, 3, 4].map(add);
  const xp = qs.map((q) => app.completeQuest(s, q.id, day) && s.quests.find((x) => x.id === q.id).xpEarned);
  assert.deepEqual(xp, [50, 50, 50, 25]);
  const next = add(5);
  assert.equal(app.questXpToday(s, next, "2026-12-03"), 50, "a new day pays full Hard XP again");
});

test("rewards: can't claim without enough coins; claiming records it", () => {
  const s = app.newState();
  const r = app.addReward(s, "Fancy NYC brunch", 100);
  assert.equal(r.art, "pancake", "brunch gets the pancake picture");
  assert.equal(app.claimReward(s, r.id, TODAY), false);
  s.spendableXp = 120;
  assert.equal(app.claimReward(s, r.id, TODAY), true);
  assert.equal(s.spendableXp, 20);
  assert.deepEqual(plain(s.claims), [{ name: "Fancy NYC brunch", cost: 100, date: TODAY }]);
});

test("streak shields cost 250 coins and you can hold at most 2", () => {
  const s = app.newState();
  s.spendableXp = 1000;
  assert.equal(app.buyShield(s, TODAY), true);
  assert.equal(app.buyShield(s, TODAY), true);
  assert.equal(app.buyShield(s, TODAY), false);
  assert.equal(s.shields, 2);
  assert.equal(s.spendableXp, 500);
});

test("new quests: past dates land on today; 'due' sets a due date", () => {
  const s = app.newState();
  assert.equal(quest(s, { date: day(-3) }).day, TODAY);
  const due = quest(s, { date: day(2), dateType: "due" });
  assert.equal(due.day, day(2));
  assert.equal(due.dueDate, day(2));
  assert.equal(app.isOverdue(Object.assign({}, due, { dueDate: day(-1) }), TODAY), true);
});

test("unfinished quests roll over to today; finished ones stay put", () => {
  const s = app.newState();
  const open = quest(s), done = quest(s);
  open.day = day(-2); done.day = day(-2); done.done = true;
  assert.equal(app.rollOver(s, TODAY), true);
  assert.equal(open.day, TODAY);
  assert.equal(done.day, day(-2));
  assert.equal(app.rollOver(s, TODAY), false, "nothing left to move");
});

test("weekly goals: the last check-in of the week pays a 25 XP bonus, then no more", () => {
  const s = app.newState();
  const g = app.addGoal(s, { name: "Exercise", category: "Personal", difficulty: "Medium", target: 3, days: null });
  const a = app.checkInGoal(s, g.id, TODAY), b = app.checkInGoal(s, g.id, TODAY), c = app.checkInGoal(s, g.id, TODAY);
  assert.deepEqual([a.xp, b.xp, c.xp], [25, 25, 50]);
  assert.equal(c.finishesWeek, true);
  assert.equal(s.weeklyGoalsDone, 1);
  assert.equal(app.checkInGoal(s, g.id, TODAY), null, "target reached for this week");
  assert.equal(app.goalWeekCount(g, day(7)), 0, "next week starts fresh");
});

test("routines are due only on their days, once per day", () => {
  const s = app.newState();
  const g = app.addGoal(s, { name: "Gym", category: "Personal", difficulty: "Easy", target: null, days: [3] });   // Wednesdays
  assert.equal(app.routineDue(g, TODAY), true);
  assert.equal(app.routineDue(g, day(1)), false);
  assert.ok(app.checkInGoal(s, g.id, TODAY));
  assert.equal(app.checkInGoal(s, g.id, TODAY), null);
  assert.equal(app.repeatLabel(g), "Every Wed");
});

test("a day is cleared once every quest and routine due today is done", () => {
  const s = app.newState();
  const q = quest(s);
  assert.equal(app.checkDayCleared(s, TODAY), false);
  app.completeQuest(s, q.id, TODAY);
  assert.equal(app.checkDayCleared(s, TODAY), true);
  assert.equal(s.daysCleared, 1);
  assert.equal(app.checkDayCleared(s, TODAY), false, "counted only once");
});

test("rescheduling: tomorrow / next week, and a due date never ends up before the quest", () => {
  assert.equal(app.rescheduleTarget("tomorrow", TODAY), day(1));
  assert.equal(app.rescheduleTarget("next-week", TODAY), "2026-11-30", "next Monday");
  const s = app.newState();
  const q = quest(s, { date: TODAY, dateType: "due" });
  assert.equal(app.rescheduleQuest(s, q.id, day(3), TODAY), true);
  assert.equal(q.day, day(3));
  assert.equal(q.dueDate, day(3));
  q.done = true;
  assert.equal(app.rescheduleQuest(s, q.id, day(4), TODAY), false, "finished quests don't move");
});

test("editing: a quest set to repeat becomes a routine, and back", () => {
  const s = app.newState();
  const q = quest(s, { name: "Read" });
  app.applyEdit(s, "quest", q.id, { name: "Read", category: "Personal", difficulty: "Easy", repeat: "daily" }, TODAY);
  assert.equal(s.quests.length, 0);
  assert.deepEqual(plain(s.goals[0].days), [0, 1, 2, 3, 4, 5, 6]);
  app.applyEdit(s, "goal", s.goals[0].id, { name: "Read", category: "Personal", difficulty: "Easy", repeat: "none" }, TODAY);
  assert.equal(s.goals.length, 0);
  assert.equal(s.quests[0].name, "Read");
});

test("login sync never overwrites both sides silently", () => {
  const cloud = { data: {}, updated_at: "t2" };
  assert.equal(app.syncPlan(null, { user: null, pending: true }, "u1"), "upload", "no account copy yet");
  assert.equal(app.syncPlan(cloud, { user: "u1", syncedAt: "t2", pending: false }, "u1"), "none");
  assert.equal(app.syncPlan(cloud, { user: "u1", syncedAt: "t1", pending: false }, "u1"), "download");
  assert.equal(app.syncPlan(cloud, { user: "u1", syncedAt: "t2", pending: true }, "u1"), "upload");
  assert.equal(app.syncPlan(cloud, { user: "u1", syncedAt: "t1", pending: true }, "u1"), "ask", "both changed: the player chooses");
  assert.equal(app.syncPlan(cloud, { user: "someone-else", pending: true }, "u1"), "download");
  assert.equal(app.syncPlan(cloud, { user: null, pending: true }, "u1"), "ask");
});

test("login form checks", () => {
  assert.equal(app.authProblem("login", "not-an-email", "x"), "Enter a valid email address.");
  assert.equal(app.authProblem("signup", "a@b.co", "short"), "Use at least 8 characters for your password.");
  assert.equal(app.authProblem("signup", "a@b.co", "longenough"), "");
  assert.equal(app.authProblem("reset", "a@b.co", ""), "");
  assert.equal(app.friendlyAuthError({ message: "Invalid login credentials" }), "That email and password don't match.");
});

test("typing suggestions from history complete only what's missing", () => {
  const names = ["Send thank-you note to Priya", "Submit Problem Set 3"];
  assert.equal(app.historySuggestion("send th", names), "ank-you note to Priya");
  assert.equal(app.historySuggestion("Sub", names), "mit Problem Set 3");
  assert.equal(app.historySuggestion("s", names), "", "needs 2+ characters");
  assert.equal(app.historySuggestion("zzz", names), "");
  const s = app.newState();
  quest(s, { name: "Older" }); quest(s, { name: "Newer" });
  assert.deepEqual(plain(app.suggestionSources(s, [{ text: "Template ___" }])), ["Newer", "Older", "Template ___"], "newest first, then templates");
});

test("sample data has quests, routines, rewards and a week of classes", () => {
  const s = app.sampleState(TODAY);
  assert.ok(s.quests.length >= 5);
  assert.ok(s.goals.length >= 2);
  assert.ok(s.rewards.length >= 4);
  assert.ok(s.events.length >= 7);
});

test("tour for a brand-new account: shown unless this device finished it in the last 30 minutes", () => {
  const now = 1_800_000_000_000;
  assert.equal(app.tourDueForNewAccount("", now), true, "never seen on this device");
  assert.equal(app.tourDueForNewAccount("seen", now), true, "seen before this change (no time): show it");
  assert.equal(app.tourDueForNewAccount("seen:" + (now - 5 * 60 * 1000), now), false, "just took the tour as a guest");
  assert.equal(app.tourDueForNewAccount("seen:" + (now - 2 * 60 * 60 * 1000), now), true, "took it hours ago");
});

test("sample quests never go into an account: examples removed, the player's own quests kept", () => {
  const s = app.sampleState(TODAY);
  assert.equal(s.sampleMaxId, 13, "7 quests, 2 goals, 4 rewards");
  const untouched = app.stripSample(s);
  assert.equal(untouched.own, false);
  assert.equal(untouched.state.quests.length + untouched.state.goals.length + untouched.state.events.length, 0, "nothing of the sample is uploaded");
  assert.equal(untouched.state.sample, false);
  assert.equal(untouched.state.rewards.length, 4, "starter rewards stay as suggestions");
  const mine = app.addQuest(s, { name: "Book flights home", category: "Personal", difficulty: "Easy", date: TODAY, dateType: "day" }, TODAY);
  const kept = app.stripSample(s);
  assert.equal(kept.own, true);
  assert.deepEqual(plain(kept.state.quests.map((q) => q.name)), ["Book flights home"]);
  assert.ok(kept.state.quests[0].id === mine.id && !kept.state.events.some((e) => e.source === "sample"));
});

test("getting started: steps check off from what the player did", () => {
  const s = app.newState();
  let steps = plain(app.onboardSteps(s, 0));
  assert.deepEqual(steps.map((x) => x.done), [false, false, false, false, false]);
  ["a", "b", "c"].forEach((n) => app.addQuest(s, { name: n, category: "Personal", difficulty: "Easy", date: TODAY, dateType: "day" }, TODAY));
  s.feeds = [{ id: "g1", name: "Google Calendar" }];
  s.onboard = { reward: true };
  steps = plain(app.onboardSteps(s, 1, true));
  assert.deepEqual(steps.map((x) => x.done), [true, true, true, true, true], "3 quests, a calendar, a reward, a friend, on the home screen");
});

test("tavern news: only real changes since last time become news, and the first look is just a baseline", () => {
  const snap = (sc) => plain(app.socialSnapshot(sc));
  const before = snap({ friends: [{ id: 7, status: "pending", name: "Ana" }],
    feasts: [{ id: 2, my_status: "accepted", players: [{ name: "Ana", status: "accepted", xp: 40 }, { name: "Me", me: true, status: "accepted", xp: 10 }] }],
    shared: [{ id: 50, my_status: "accepted", name: "Study group", players: [{ name: "Ana", status: "accepted", done: false }] }] });
  assert.deepEqual(plain(app.tavernNewsDiff(null, before)), [], "first snapshot: no news");
  const after = snap({ friends: [{ id: 7, status: "accepted", name: "Ana" }],
    feasts: [{ id: 2, my_status: "accepted", players: [{ name: "Ana", status: "accepted", xp: 90 }, { name: "Ben", status: "accepted", xp: 0 }, { name: "Me", me: true, status: "accepted", xp: 60 }] }],
    shared: [{ id: 50, my_status: "accepted", name: "Study group", players: [{ name: "Ana", status: "accepted", done: true }] }] });
  assert.deepEqual(plain(app.tavernNewsDiff(before, after)),
    ["Ana is now your friend", "Ana brought 50 dishes to your feast", "Ben joined your feast", "Ana finished “Study group”"], "my own dishes aren't news");
  assert.deepEqual(plain(app.tavernNewsDiff(after, after)), [], "nothing changed");
});

test("move all overdue to tomorrow, and Undo puts every quest back as it was", () => {
  const s = app.newState();
  const a = quest(s, { name: "Late report" }); a.dueDate = "2026-11-23";
  const b = quest(s, { name: "Late invoice" }); b.dueDate = "2026-11-24";
  const c = quest(s, { name: "On time" });
  const moved = app.moveOverdue(s, TODAY);
  assert.equal(moved.length, 2);
  assert.equal(a.day, "2026-11-26"); assert.equal(b.day, "2026-11-26");
  assert.equal(app.isOverdue(a, "2026-11-26"), false, "a moved quest gets a fresh due day");
  assert.equal(c.day, TODAY, "quests that aren't overdue stay");
  app.restoreMoves(s, moved);
  assert.equal(a.day, TODAY); assert.equal(a.dueDate, "2026-11-23");
  assert.equal(b.dueDate, "2026-11-24");
});

test("the header castle lights one window per quest finished today, and the flag climbs with the streak", () => {
  const lit = (n) => { const m = app.landscapeSvg("classic", n, 0).match(/fill="#F3D489" d="([^"]*)"/); return m ? (m[1].match(/M/g) || []).length : 0; };   // one path per colour; each window is one run
  assert.equal(lit(0), 0);
  assert.equal(lit(3), 3);
  assert.equal(lit(6), 6);
  assert.deepEqual([0, 1, 3, 5, 7, 30].map(app.castleFlagLevel), [0, 1, 2, 3, 4, 4]);
  assert.notEqual(app.landscapeSvg("classic", 0, 0), app.landscapeSvg("classic", 0, 4), "the flag moves");
});

test("longer repeats land on the right days, count for the boss, and can be adjusted in the edit sheet", () => {
  const due = (g, from, n) => Array.from({ length: n }, (_, i) => app.addDays(from, i)).filter((d) => app.repeatsOn(g, d));
  const ALL = [0, 1, 2, 3, 4, 5, 6];
  // Every 3 days from Wed Nov 25
  const g3 = { days: ALL, every: { unit: "day", n: 3, start: TODAY }, log: [] };
  assert.deepEqual(due(g3, "2026-11-20", 12), ["2026-11-25", "2026-11-28", "2026-12-01"], "nothing before it started");
  // Every other Tuesday from Dec 1
  const g2 = { days: [2], every: { unit: "week", n: 2, start: "2026-12-01" }, log: [] };
  assert.deepEqual(due(g2, TODAY, 35), ["2026-12-01", "2026-12-15", "2026-12-29"]);
  // Monthly on the 31st falls on the last day of shorter months
  const gm = { days: ALL, every: { unit: "month", n: 1, dom: 31, start: "2026-12-31" }, log: [] };
  assert.deepEqual(due(gm, "2026-12-01", 100), ["2026-12-31", "2027-01-31", "2027-02-28"]);
  // Quarterly on the 15th
  const gq = { days: ALL, every: { unit: "month", n: 3, dom: 15, start: "2026-12-15" }, log: [] };
  assert.deepEqual(due(gq, "2026-12-01", 200), ["2026-12-15", "2027-03-15", "2027-06-15"]);
  // Already checked in today: no longer due; old weekly routines behave as before
  assert.equal(app.routineDue(Object.assign({}, g3, { log: [{ date: TODAY }] }), TODAY), false);
  assert.equal(app.routineDue({ days: [3], log: [] }, TODAY), true);
  // Labels
  assert.equal(app.repeatLabel(g3), "Every 3 days");
  assert.equal(app.repeatLabel({ days: ALL, every: { unit: "day", n: 2, start: TODAY } }), "Every other day");
  assert.equal(app.repeatLabel(g2), "Every other Tue");
  assert.equal(app.repeatLabel({ days: ALL, every: { unit: "month", n: 1, dom: 1, start: "2026-12-01" } }), "Monthly on the 1st");
  assert.equal(app.repeatLabel(gq), "Every 3 months on the 15th");
  // The boss only counts the days it actually lands on this week (Mon Nov 23 – Sun Nov 29: Nov 25 and Nov 28)
  const s = app.sampleState(TODAY);
  s.quests = []; s.goals = [];
  app.addGoal(s, { name: "Water", category: "Personal", difficulty: "Easy", target: null, days: ALL, every: { unit: "day", n: 3, start: TODAY } });
  assert.equal(app.plannedDamage(s, TODAY), 2 * run("BOSS_DAMAGE.Easy"));
  // Edit sheet: change "monthly on the 1st" to every 2 months on the 20th, then back to a plain daily routine
  const rent = app.addGoal(s, { name: "Rent", category: "Personal", difficulty: "Easy", target: null, days: ALL, every: { unit: "month", n: 1, dom: 1, start: "2026-12-01" } });
  const form = (extra) => Object.assign({ name: "Rent", category: "Personal", difficulty: "Easy", time: "", days: [] }, extra);
  app.applyEdit(s, "goal", rent.id, form({ repeat: "every", everyN: 2, everyUnit: "month", dom: 20 }), TODAY);
  assert.deepEqual(plain(rent.every), { unit: "month", n: 2, dom: 20, start: "2026-12-20" });
  app.applyEdit(s, "goal", rent.id, form({ repeat: "every", everyN: 2, everyUnit: "month", dom: 20 }), "2026-12-02");
  assert.equal(rent.every.start, "2026-12-20", "saving without changes keeps the schedule");
  app.applyEdit(s, "goal", rent.id, form({ repeat: "daily" }), TODAY);
  assert.equal(rent.every, undefined);
  assert.deepEqual(plain(rent.days), ALL);
  // A one-off quest can become a repeat from the edit sheet
  const q = quest(s);
  app.applyEdit(s, "quest", q.id, form({ name: "Pay bill", repeat: "every", everyN: 3, everyUnit: "day" }), TODAY);
  const made = s.goals.find((g) => g.name === "Pay bill");
  assert.deepEqual(plain(made.every), { unit: "day", n: 3, start: TODAY });
});

test("a missed monthly repeat (a bill) stays on Today as overdue until it's done or its next date comes", () => {
  const ALL = [0, 1, 2, 3, 4, 5, 6];
  const rent = { id: 1, name: "Rent", days: ALL, every: { unit: "month", n: 1, dom: 1, start: "2026-12-01" }, log: [] };
  assert.equal(app.missedRepeat(rent, "2026-11-30"), null, "not started yet");
  assert.equal(app.missedRepeat(rent, "2026-12-01"), null, "due today is just due, not missed");
  assert.equal(app.routineDue(rent, "2026-12-01"), true);
  assert.equal(app.missedRepeat(rent, "2026-12-03"), "2026-12-01");
  assert.equal(app.routineDue(rent, "2026-12-03"), true, "still on Today two days later");
  rent.log.push({ date: "2026-12-03" });
  assert.equal(app.routineDue(rent, "2026-12-03"), false, "checked in late: gone");
  assert.equal(app.routineDue(rent, "2026-12-20"), false);
  assert.equal(app.routineDue(rent, "2027-01-01"), true, "next month it's due again");
  // Missed January and February: only the latest one is owed, from Feb 1 on
  const r2 = { days: ALL, every: { unit: "month", n: 1, dom: 1, start: "2027-01-01" }, log: [] };
  assert.equal(app.missedRepeat(r2, "2027-02-10"), "2027-02-01");
  // Daily and weekly repeats don't carry over (same as before)
  assert.equal(app.routineDue({ days: ALL, every: { unit: "day", n: 3, start: "2026-11-25" }, log: [] }, "2026-11-26"), false);
  assert.equal(app.routineDue({ days: [1], log: [] }, "2026-11-25"), false);
});

test("Skip today: a skipped routine isn't due that day but is due on its next day; old saves have no skipped list", () => {
  const g = { id: 1, name: "Gym", days: [0, 1, 2, 3, 4, 5, 6], log: [], category: "Personal", difficulty: "Easy" };
  assert.equal(app.routineDue(g, TODAY), true);
  const skipped = Object.assign({}, g, { skipped: [TODAY] });
  assert.equal(app.routineDue(skipped, TODAY), false);
  assert.equal(app.routineDue(skipped, day(1)), true);
});

test("pixelPaths merges same-colour runs into one path per colour", () => {
  const out = app.pixelPaths(["AAB", ".BB"], (c) => ({ A: "#111", B: "#222" })[c]);
  assert.equal(out, '<path fill="#111" d="M0 0h2v1h-2z"/><path fill="#222" d="M2 0h1v1h-1zM1 1h2v1h-2z"/>');
});


test("overdue label: 'Due yesterday' for yesterday, 'Was due <date>' for older", () => {
  assert.equal(app.lateLabel(day(-1), TODAY), "Due yesterday");
  assert.match(app.lateLabel(day(-5), TODAY), /^Was due [A-Z][a-z]{2} \d{1,2}$/);
});
