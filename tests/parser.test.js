// Typed quests in plain English -> name, date, time, repeat, category, difficulty (no AI involved).
const test = require("node:test");
const assert = require("node:assert/strict");
const { loadApp, plain } = require("./helpers");

const { app } = loadApp();
const TODAY = "2026-11-25";   // a Wednesday
const parse = (text) => plain(app.parseEntry(text, TODAY));

test("time: 'at 3pm', and 'at 3' means the afternoon", () => {
  const p = parse("coffee chat at 3pm");
  assert.equal(p.name, "Coffee chat");
  assert.equal(p.time, "15:00");
  assert.equal(p.category, "Recruiting");
  assert.equal(p.kind, "quest");
  assert.equal(p.date, TODAY);
  assert.equal(parse("call dad at 3").time, "15:00");
  assert.equal(parse("standup 9:30am").time, "09:30");
});

test("impossible times are left in the name instead of guessed", () => {
  const p = parse("meeting at 25:00");
  assert.equal(p.time, null);
});

test("weekly goals: '3 times a week', 'twice a week', 'weekly'", () => {
  const p = parse("exercise 3 times a week");
  assert.equal(p.kind, "goal");
  assert.equal(p.name, "Exercise");
  assert.equal(p.target, 3);
  assert.equal(p.days, null);
  assert.equal(parse("call home twice a week").target, 2);
  assert.equal(parse("laundry weekly").target, 1);
});

test("routines: daily, every weekday, every Monday and Wednesday", () => {
  assert.deepEqual(parse("read daily").days, [0, 1, 2, 3, 4, 5, 6]);
  assert.deepEqual(parse("gym every weekday").days, [1, 2, 3, 4, 5]);
  const p = parse("call mom every monday and wednesday");
  assert.equal(p.name, "Call mom");
  assert.deepEqual(p.days, [1, 3]);
});

test("due dates: 'due friday', 'by 12/1', with difficulty at the end", () => {
  const p = parse("problem set due friday hard");
  assert.equal(p.name, "Problem set");
  assert.equal(p.dateType, "due");
  assert.equal(p.date, "2026-11-27");
  assert.equal(p.difficulty, "Hard");
  assert.equal(p.category, "Class");
  const q = parse("submit essay by 12/1");
  assert.equal(q.date, "2026-12-01");
  assert.equal(q.dateType, "due");
});

test("days: tomorrow, 'on dec 3', 'next monday', and past months roll to next year", () => {
  const t = parse("dinner with team tomorrow at 7");
  assert.equal(t.date, "2026-11-26");
  assert.equal(t.time, "19:00");
  assert.equal(t.category, "Events");
  assert.equal(parse("pay rent on dec 3").date, "2026-12-03");
  const n = parse("next monday team sync");
  assert.equal(n.date, "2026-11-30");
  assert.equal(n.name, "Team sync");
  assert.equal(parse("dentist jan 5").date, "2027-01-05");
});

test("the parser says whether a date was typed (no date words means the preview offers 'No date')", () => {
  assert.equal(parse("buy groceries").dated, false);
  assert.equal(parse("call dad at 3").dated, false, "a time alone isn't a date");
  assert.equal(parse("pay rent on dec 3").dated, true);
  assert.equal(parse("problem set due friday").dated, true);
});

test("categories are guessed from words; everything else is Personal", () => {
  assert.equal(parse("update resume").category, "Recruiting");
  assert.equal(parse("study for midterm").category, "Class");
  assert.equal(parse("rsvp to gala").category, "Events");
  assert.equal(parse("buy groceries").category, "Personal");
});

test("templates fill the blank; the preview's edits override the guess", () => {
  const t = plain(app.fromTemplate({ text: "Send thank-you note to ___", category: "Recruiting", difficulty: "Easy" }, "Priya", TODAY));
  assert.equal(t.name, "Send thank-you note to Priya");
  assert.equal(t.category, "Recruiting");
  const o = plain(app.applyOverrides(app.parseEntry("read", TODAY), { repeat: "x2", difficulty: "Hard" }));
  assert.deepEqual([o.kind, o.target, o.difficulty], ["goal", 2, "Hard"]);
});

test("everyone, not just students: work words get a category, and people see the friendly names", () => {
  assert.equal(parse("send the Q3 report friday").category, "Class");
  assert.equal(parse("prep slides for client meeting").category, "Class");
  assert.equal(parse("coffee with my mentor").category, "Recruiting");
  assert.equal(parse("Jamie's birthday drinks saturday").category, "Events");
  assert.equal(parse("problem set due friday").category, "Class");   // school words still work
  assert.equal(app.catLabel("Class"), "Work & Study");
  assert.equal(app.catLabel("Recruiting"), "Growth");
  assert.equal(app.catLabel("Events"), "Social");
  assert.equal(app.catLabel("Personal"), "Personal");
});

test("two sample journals (working and student) share one shape, so stripping samples still works", () => {
  const work = app.sampleState(TODAY, "work"), student = app.sampleState(TODAY, "student"), dflt = app.sampleState(TODAY);
  assert.equal(work.sampleKind, "work");
  assert.equal(student.sampleKind, "student");
  assert.equal(dflt.sampleKind, "work");
  assert.ok(work.quests.some((q) => /client meeting/.test(q.name)));
  assert.ok(student.quests.some((q) => /Corporate Finance/.test(q.name)));
  assert.equal(work.sampleMaxId, student.sampleMaxId);
  assert.equal(work.quests.length, 6);
  assert.equal(work.goals.length, 2);
});

test("deadlines like 'by end of week', 'EOW', 'end of the month' and 'this weekend' are understood", () => {
  // TODAY is Wednesday 2026-11-25
  const due = (t) => { const p = parse(t); return [p.name, p.date, p.dateType]; };
  assert.deepEqual(due("finish report by end of week"), ["Finish report", "2026-11-27", "due"], "end of week = Friday");
  assert.deepEqual(due("finish report by the end of the week"), ["Finish report", "2026-11-27", "due"]);
  assert.deepEqual(due("report due end of week"), ["Report", "2026-11-27", "due"]);
  assert.deepEqual(due("send invoice by EOW"), ["Send invoice", "2026-11-27", "due"]);
  assert.deepEqual(due("draft plan by end of next week"), ["Draft plan", "2026-12-04", "due"]);
  assert.deepEqual(due("expense report by end of the month"), ["Expense report", "2026-11-30", "due"]);
  assert.deepEqual(due("reply to Sam by end of day"), ["Reply to Sam", "2026-11-25", "due"]);
  assert.deepEqual(due("clean the garage this weekend"), ["Clean the garage", "2026-11-28", "day"]);
  assert.deepEqual(due("book flights by next weekend"), ["Book flights", "2026-12-05", "due"]);
  // On a Saturday, "end of week" means Sunday, not a Friday that's already gone
  assert.equal(plain(app.parseEntry("tidy desk by end of week", "2026-11-28")).date, "2026-11-29");
  // The words still work inside a name that isn't about dates
  assert.equal(parse("read The End of the Affair").date, TODAY);
});

test("everyday phrases: times of day, day after tomorrow, short day names, 'in 3 days', day-first dates, COB, ASAP, day lists", () => {
  // TODAY is Wednesday 2026-11-25
  const p = (t) => { const r = plain(parse(t)); return [r.name, r.dated ? r.date : null, r.dateType, r.time]; };
  // Bugs: tonight means PM, "day after tomorrow" is two days, a time range starts at its first time
  assert.deepEqual(p("read tonight at 9"), ["Read", "2026-11-25", "day", "21:00"]);
  assert.deepEqual(p("buy gift day after tomorrow"), ["Buy gift", "2026-11-27", "day", null]);
  assert.deepEqual(p("the day after tomorrow buy gift"), ["Buy gift", "2026-11-27", "day", null]);
  assert.deepEqual(p("meeting 10-11am"), ["Meeting", null, "day", "10:00"]);
  assert.deepEqual(p("lab 11-1pm"), ["Lab", null, "day", "11:00"]);
  assert.deepEqual(p("call mom tomorrow morning at 7"), ["Call mom", "2026-11-26", "day", "07:00"]);
  // Noon, midnight, parts of today
  assert.deepEqual(p("lunch with Ana at noon"), ["Lunch with Ana", null, "day", "12:00"]);
  assert.deepEqual(p("submit essay by midnight"), ["Submit essay", null, "day", "23:59"]);
  assert.deepEqual(p("call bank this afternoon"), ["Call bank", "2026-11-25", "day", null]);
  assert.deepEqual(p("gym this evening"), ["Gym", "2026-11-25", "day", null]);
  // Short day names on their own, and "next fri"
  assert.deepEqual(p("quiz thurs"), ["Quiz", "2026-11-26", "day", null]);
  assert.deepEqual(p("call grandma sun"), ["Call grandma", "2026-11-29", "day", null]);
  assert.deepEqual(p("finish pset tues 11:59pm"), ["Finish pset", "2026-12-01", "day", "23:59"]);
  assert.deepEqual(p("submit report next fri"), ["Submit report", "2026-12-04", "day", null]);
  assert.equal(parse("relax in the sun").dated, false, "'the sun' isn't Sunday");
  assert.equal(parse("study for the SAT").dated, false, "SAT isn't Saturday");
  // Relative dates
  assert.deepEqual(p("submit form in 3 days"), ["Submit form", "2026-11-28", "day", null]);
  assert.deepEqual(p("renew passport in 2 weeks"), ["Renew passport", "2026-12-09", "day", null]);
  assert.deepEqual(p("follow up in a week"), ["Follow up", "2026-12-02", "day", null]);
  assert.deepEqual(p("dentist next month"), ["Dentist", "2026-12-01", "day", null]);
  // Day-first dates and "the 15th"
  assert.deepEqual(p("email prof 20 Dec"), ["Email prof", "2026-12-20", "day", null]);
  assert.deepEqual(p("pay bill on the 15th"), ["Pay bill", "2026-12-15", "day", null], "the 15th has passed this month");
  assert.deepEqual(p("pay bill by the 28th"), ["Pay bill", "2026-11-28", "due", null]);
  // Work slang
  assert.deepEqual(p("review deck by COB"), ["Review deck", "2026-11-25", "due", null]);
  assert.deepEqual(p("file taxes by end of quarter"), ["File taxes", "2026-12-31", "due", null]);
  assert.deepEqual(p("finish draft ASAP"), ["Finish draft", "2026-11-25", "due", null]);
  assert.deepEqual(p("urgent: send contract"), ["Send contract", "2026-11-25", "due", null]);
  // Filler words don't stay in the name
  assert.deepEqual(p("groceries later today"), ["Groceries", "2026-11-25", "day", null]);
  assert.deepEqual(p("book dentist sometime next week"), ["Book dentist", "2026-11-30", "day", null]);
  assert.deepEqual(p("prep for interview the week of dec 14"), ["Prep for interview", "2026-12-14", "day", null]);
  // A list of days repeats on those days
  for (const t of ["yoga mon/wed/fri", "yoga mon wed fri", "yoga mon, wed and fri"]) {
    const r = plain(parse(t));
    assert.deepEqual([r.kind, r.name, r.days], ["goal", "Yoga", [1, 3, 5]], t);
  }
  // Words that only look like dates stay put
  assert.equal(parse("read chapter 5").dated, false);
  assert.equal(parse("talk to Sam later").name, "Talk to Sam later");
});

test("longer repeats: every other day, every 3 days, every other week/Tuesday, biweekly, monthly (on the date typed, else the 1st), quarterly, yearly", () => {
  // TODAY is Wednesday 2026-11-25
  const r = (t) => { const p = plain(parse(t)); return [p.kind, p.name, p.every, p.days]; };
  const ALL = [0, 1, 2, 3, 4, 5, 6];
  assert.deepEqual(r("water plants every other day"), ["goal", "Water plants", { unit: "day", n: 2, start: "2026-11-25" }, ALL]);
  assert.deepEqual(r("water plants every 3 days"), ["goal", "Water plants", { unit: "day", n: 3, start: "2026-11-25" }, ALL]);
  assert.deepEqual(r("team sync every other week"), ["goal", "Team sync", { unit: "week", n: 2, start: "2026-11-25" }, [3]]);
  assert.deepEqual(r("team sync biweekly"), ["goal", "Team sync", { unit: "week", n: 2, start: "2026-11-25" }, [3]]);
  assert.deepEqual(r("1:1 every other tuesday"), ["goal", "1:1", { unit: "week", n: 2, start: "2026-12-01" }, [2]]);
  assert.deepEqual(r("payroll every 2 weeks on fri"), ["goal", "Payroll", { unit: "week", n: 2, start: "2026-11-27" }, [5]]);
  assert.deepEqual(r("pay rent monthly"), ["goal", "Pay rent", { unit: "month", n: 1, dom: 1, start: "2026-12-01" }, ALL], "no date typed: the 1st");
  assert.deepEqual(r("pay rent every month"), ["goal", "Pay rent", { unit: "month", n: 1, dom: 1, start: "2026-12-01" }, ALL]);
  assert.deepEqual(r("pay rent on the 1st of every month"), ["goal", "Pay rent", { unit: "month", n: 1, dom: 1, start: "2026-12-01" }, ALL]);
  assert.deepEqual(r("phone bill monthly on the 28th"), ["goal", "Phone bill", { unit: "month", n: 1, dom: 28, start: "2026-11-28" }, ALL]);
  assert.deepEqual(r("credit card every month on the 15th"), ["goal", "Credit card", { unit: "month", n: 1, dom: 15, start: "2026-12-15" }, ALL]);
  assert.deepEqual(r("haircut every 2 months"), ["goal", "Haircut", { unit: "month", n: 2, dom: 1, start: "2026-12-01" }, ALL]);
  assert.deepEqual(r("estimated taxes quarterly on the 15th"), ["goal", "Estimated taxes", { unit: "month", n: 3, dom: 15, start: "2026-12-15" }, ALL]);
  assert.deepEqual(r("renew domain yearly"), ["goal", "Renew domain", { unit: "month", n: 12, dom: 1, start: "2026-12-01" }, ALL]);
  // Weekly things that already worked don't grow an `every`
  assert.equal(plain(parse("gym every monday")).every, undefined);
  assert.equal(plain(parse("read every day")).every, undefined);
  // Two days without "every" are one plan (the first of them), not a repeat; "every" makes it repeat
  const weekend = plain(parse("meet Sat and Sun"));
  assert.deepEqual([weekend.kind, weekend.name, weekend.date, weekend.dated], ["quest", "Meet", "2026-11-28", true]);
  assert.deepEqual(plain(parse("hike every sat and sun")).days, [0, 6]);
  assert.deepEqual(plain(parse("yoga mon/wed/fri")).days, [1, 3, 5], "three or more days still repeat");
});

test("yearly repeats on a date: 'every year on Mar 3', 'yearly on Jan 15', 'every June 1st', 'Apr 15 every year'", () => {
  // TODAY is Wednesday 2026-11-25
  const r = (t) => { const p = plain(parse(t)); return [p.kind, p.name, p.every]; };
  assert.deepEqual(r("mom's birthday every year on Mar 3"), ["goal", "Mom's birthday", { unit: "month", n: 12, dom: 3, start: "2027-03-03" }]);
  assert.deepEqual(r("renew passport yearly on Jan 15"), ["goal", "Renew passport", { unit: "month", n: 12, dom: 15, start: "2027-01-15" }]);
  assert.deepEqual(r("anniversary every June 1st"), ["goal", "Anniversary", { unit: "month", n: 12, dom: 1, start: "2027-06-01" }]);
  assert.deepEqual(r("file taxes apr 15 every year"), ["goal", "File taxes", { unit: "month", n: 12, dom: 15, start: "2027-04-15" }]);
  assert.deepEqual(r("donate annually on dec 1"), ["goal", "Donate", { unit: "month", n: 12, dom: 1, start: "2026-12-01" }]);
  assert.equal(app.repeatLabel(plain(parse("mom's birthday every year on Mar 3"))), "Yearly on Mar 3");
});
