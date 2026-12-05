// The game layer: weekly boss, adventurer gear, adventure map and landmark rewards.
const test = require("node:test");
const assert = require("node:assert/strict");
const { loadApp, plain } = require("./helpers");

const { app, run } = loadApp();
run("random = () => 0");
const TODAY = "2026-11-25";   // a Wednesday; the week starts Monday 2026-11-23

test("a new boss appears each Monday with HP between 8 and 40", () => {
  const s = app.newState();
  const boss = app.ensureBoss(s, TODAY);
  assert.equal(boss.week, "2026-11-23");
  assert.equal(boss.hp, 8, "an empty week gets the minimum HP");
  assert.equal(app.ensureBoss(s, "2026-11-29"), boss, "same boss all week");
  assert.equal(app.ensureBoss(s, "2026-11-30").week, "2026-11-30", "new boss next Monday");

  const busy = app.newState();
  for (let i = 0; i < 30; i++) app.addQuest(busy, { name: "Q" + i, category: "Class", difficulty: "Hard", date: TODAY, dateType: "day" }, TODAY);
  assert.equal(app.ensureBoss(busy, TODAY).maxHp, 40, "a huge week is capped at 40");
});

test("finished quests hit the boss (1/2/3 damage); beating it pays 40 coins once", () => {
  const s = app.newState();
  s.lifetimeXp = 100;   // the boss opens at level 2
  app.ensureBoss(s, TODAY);
  const q = app.addQuest(s, { name: "Exam", category: "Class", difficulty: "Hard", date: TODAY, dateType: "day" }, TODAY);
  const r = app.completeQuest(s, q.id, TODAY);
  assert.equal(r.boss.damage, 3);
  assert.equal(s.boss.hp, 5);
  s.boss.hp = 1;
  const coins = s.spendableXp;
  const hit = app.hitBoss(s, "Easy", TODAY);
  assert.equal(hit.defeated, true);
  assert.equal(hit.loot, 40);
  assert.equal(s.spendableXp, coins + 40);
  assert.equal(s.bossesDefeated, 1);
  assert.equal(app.hitBoss(s, "Easy", TODAY), null, "a beaten boss can't be hit again");
});

test("gear: buy with coins, can't buy twice or without enough, equip toggles", () => {
  const s = app.newState();
  s.spendableXp = 220;
  assert.equal(app.buyGear(s, "owl"), false, "costs 250 (raised after user testing)");
  assert.equal(app.buyGear(s, "slime"), true);
  assert.equal(s.spendableXp, 20);
  assert.equal(s.gear.pet, "slime", "bought gear is put on");
  assert.equal(app.buyGear(s, "slime"), false, "already owned");
  assert.equal(app.buyGear(s, "dragonslayer"), false, "journey-only title isn't for sale");
  assert.equal(app.equipGear(s, "slime"), true);
  assert.equal(s.gear.pet, null, "tapping again takes it off");
  assert.equal(app.equipGear(s, "owl"), false, "can't wear what you don't own");
});

test("the map follows your level: Village at Level 3, a landmark every 3 levels, the hero as far along as the XP bar", () => {
  const at = (level, extra = 0) => app.mapProgress(app.levelStart(level) + extra);
  assert.deepEqual([at(1).step, at(1).reached.name, at(1).nextLevel], [0, "Village", 6], "before Level 3 the hero waits at the Village");
  assert.deepEqual([at(6).step, at(6).reached.name, at(6).next.name, at(6).nextLevel], [5, "Whispering Forest", "Moonlit River", 9]);
  const mid = at(7, 75);   // Level 7 is 175 XP wide, so 75 XP in is about 0.43 of a level
  assert.ok(mid.step > 5 + 5 / 3 && mid.step < 5 + 10 / 3, "between the Level 7 and Level 8 stones");
  assert.equal(mid.toNext, app.levelStart(9) - (app.levelStart(7) + 75), "XP to Moonlit River");
  const lap2 = at(21);
  assert.deepEqual([lap2.lap, lap2.step, lap2.nextLevel], [2, 0, 24], "Level 21 starts journey 2");
});

test("landmark rewards pay once per journey; owned gear pays 50 coins instead", () => {
  const s = app.newState();
  s.lifetimeXp = app.levelStart(9);   // Level 9: past the Forest (6) and at the River (9)
  const paid = plain(app.claimLandmarks(s));
  assert.deepEqual(paid.map((x) => x.name), ["Whispering Forest", "Moonlit River"]);
  assert.ok(s.gear.owned.includes("slime"));
  assert.equal(s.spendableXp, 50);
  assert.deepEqual(plain(app.claimLandmarks(s)), [], "already paid");
  s.lifetimeXp = app.levelStart(24);   // second journey reaches the forest again (Level 24); the slime is already owned
  const again = plain(app.claimLandmarks(s));
  assert.ok(again.some((x) => x.name === "Whispering Forest" && /50 coins/.test(x.label)));
});

test("shared quests: partners are friends who joined; everyone-finished needs 2+ players who all finished", () => {
  const p = (o) => Object.assign({ name: "Ana", status: "accepted", done: false, me: false }, o);
  const me = p({ name: "Me", me: true, done: true });
  const s1 = app.sharedSummary({ players: [me, p({ done: true }), p({ name: "Ben", status: "invited" })] });
  assert.equal(s1.partners.length, 1, "only friends who accepted count");
  assert.equal(s1.invited, 1);
  assert.equal(s1.allDone, true, "Ben hasn't joined, so he doesn't hold it up");
  assert.equal(app.sharedSummary({ players: [me, p({})] }).allDone, false, "Ana hasn't finished");
  assert.equal(app.sharedSummary({ players: [me, p({ status: "declined", done: true })] }).allDone, false, "alone doesn't count");
});

test("gradual reveal: boss at level 2, gear and map at 3; the sample opens everything; used features stay open", () => {
  const s = app.newState();
  assert.deepEqual(["boss", "gear", "map"].map((f) => app.featureOpen(s, f)), [false, false, false], "a new hero starts with the core");
  s.lifetimeXp = 100; assert.equal(app.featureOpen(s, "boss"), true);
  s.lifetimeXp = 200; assert.equal(app.featureOpen(s, "gear"), true); assert.equal(app.featureOpen(s, "map"), true);
  const sample = app.sampleState(TODAY);
  assert.equal(app.featureOpen(sample, "map"), true, "demos see everything");
  const vet = app.newState(); vet.bossesDefeated = 1; vet.gear.owned = ["slime"]; vet.landmarksClaimed = [5];
  assert.deepEqual(["boss", "gear", "map"].map((f) => app.featureOpen(vet, f)), [true, true, true], "nobody loses what they already have");
  assert.deepEqual(plain(app.featuresUnlocked(1, 3)), ["boss", "gear", "map"]);
});

test("a locked boss isn't hit and pays nothing", () => {
  const s = app.newState(); app.ensureBoss(s, TODAY);
  const hp = s.boss.hp;
  const q = app.addQuest(s, { name: "Exam", category: "Class", difficulty: "Hard", date: TODAY, dateType: "day" }, TODAY);
  const r = app.completeQuest(s, q.id, TODAY);
  assert.equal(r.boss, null);
  assert.equal(s.boss.hp, hp);
});

test("reward ideas: the player's own list replaces the suggestions; bad rows, repeats and extras are dropped", () => {
  const s = app.newState();
  assert.equal(app.rewardIdeas(s).length, 4, "suggestions until the player edits them");
  const all = app.rewardIdeas(s, Infinity).map(([n]) => n), seen = new Set();
  for (let p = 0; p < 3; p++) app.rewardIdeas(s, 4, p).forEach(([n]) => seen.add(n));
  assert.equal(seen.size, all.length, "shuffling through 3 pages shows all 12 ideas");
  assert.deepEqual(plain(app.rewardIdeas(s, 4, 3)), plain(app.rewardIdeas(s, 4, 0)), "then it wraps round");
  const clean = plain(app.cleanIdeas([["  Pho night ", "180.4"], ["", 50], ["Spa", 0], ["pho night", 99], ["Game", "abc"], ["Concert", 900]]));
  assert.deepEqual(clean, [["Pho night", 180], ["Concert", 900]]);
  assert.equal(app.cleanIdeas(Array.from({ length: 30 }, (_, i) => ["Idea " + i, 10])).length, 20, "at most 20");
  s.rewardIdeas = clean;
  app.addReward(s, "Pho night", 180);
  assert.deepEqual(plain(app.rewardIdeas(s)), [["Concert", 900]], "ideas already in the Shop are hidden");
});

test("learned corrections: a changed category or difficulty is remembered by the first two meaningful words", () => {
  const s = app.newState(), today = "2026-12-02";
  assert.equal(app.learnKey("Renew the passport friday!"), "renew passport");
  assert.equal(app.parseEntry("renew passport", today).category, "Personal", "the guess before learning");
  app.learnChoice(s, "Renew passport", { category: "Class" });
  app.learnChoice(s, "renew passport", { difficulty: "Hard" });
  const p = app.applyLearned(s, app.parseEntry("renew passport by friday", today));
  assert.deepEqual([p.category, p.difficulty], ["Class", "Hard"], "both corrections kept, matched despite the date words");
  assert.equal(app.applyLearned(s, app.parseEntry("buy milk", today)).category, "Personal", "other quests are untouched");
  for (let i = 0; i < 230; i++) app.learnChoice(s, "task " + i, { category: "Events" });
  assert.equal(Object.keys(s.learned).length, 200, "only the newest 200 are kept");
});

test("a fresh journal starts with three rewards in the Shop", () => {
  const s = app.starterState();
  assert.deepEqual(plain(s.rewards).map((r) => [r.name, r.cost]), [["Fancy coffee", 150], ["TV episode", 150], ["Takeout dinner", 400]]);
  assert.equal(s.lifetimeXp, 0);
});
