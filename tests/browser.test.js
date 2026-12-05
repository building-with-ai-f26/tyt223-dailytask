// Real-browser checks (headless Edge or Chrome). Skipped automatically when neither is installed.
// Set BROWSER=/path/to/browser to use another Chromium-based browser.
const test = require("node:test");
const assert = require("node:assert/strict");
const { findBrowser, runInBrowser } = require("./browser/harness");

const skip = findBrowser() ? false : "no Edge or Chrome found (set BROWSER=/path/to/browser)";
const allTrue = (out) => {
  assert.ok(out, "no result");
  const bad = Object.entries(out).filter(([k, v]) => v === false || k === "error");
  assert.deepEqual(bad, [], "failed steps: " + JSON.stringify(bad));
};

test("the app opens with sample data; adding and finishing a quest works; every tab renders", { skip, timeout: 120000 }, async () => {
  const out = await runInBrowser({ accounts: "off", driver: `
    const r = {};
    localStorage.clear();
    await until(() => !!q("#captureInput"));
    const sample = q('[data-action="welcome-sample"]'); if (sample) sample.click();
    r.tourStarts = await until(() => !!q("#tour .tour-bubble") && q("#tour .tour-step").textContent === "Step 1 of 8");
    r.tourPointsAtQuestBox = !!q("#tour .tour-spot:not([hidden])") && q("#tour h3").textContent === "Write a quest";
    q('#tour [data-tour="next"]').click(); await w(60);
    r.tourStep2 = q("#tour h3").textContent === "Tap Add";
    q('#tour [data-tour="back"]').click(); await w(60);
    r.tourBack = q("#tour h3").textContent === "Write a quest";
    r.tourMentionsDifficulty = /easy.*medium.*hard/i.test(q("#tour p").textContent);
    // the full tour walks through Schedule, Shop, Tavern and Profile, points at the replay link, then comes home
    const seen = [];
    for (let i = 0; i < 12 && q("#tour"); i++) { seen.push([q("#tour h3").textContent, tab, !q("#tour .tour-spot").hidden, q("#tour .tour-where") ? q("#tour .tour-where").textContent.trim() : "", !!q("#tour .tour-tabring:not([hidden])")]); if (q("#tour h3").textContent === "Profile") break; q('#tour [data-tour="next"]').click(); await w(60); }
    const at = (title) => seen.find((x) => x[0] === title) || [];
    r.tourSchedule = at("Schedule")[1] === "week" && at("Schedule")[2] === true;
    r.tourShop = at("Shop: real rewards")[1] === "shop" && at("Shop: real rewards")[2] === true;
    r.tourSaysTabChanged = at("Shop: real rewards")[3] === "Now in Shop" && at("Shop: real rewards")[4] === true && at("Finish it")[3] === "" && at("Finish it")[4] === false;
    r.tourTavern = at("Tavern: friends")[1] === "tavern" && at("Tavern: friends")[2] === true;
    r.tourProfileReplay = at("Profile")[1] === "profile" && at("Profile")[2] === true && /Show me around again/.test(q("#tour p").textContent);
    q('#tour [data-tour="back"]').click(); await w(60);
    r.tourBackChangesTab = tab === "tavern";
    q('#tour [data-tour="skip"]').click(); await w(60);
    r.tourSkipped = !q("#tour") && /^seen:\\d+$/.test(localStorage.getItem("dailyquest.tour") || "");
    r.tourEndsOnToday = tab === "today";
    r.sampleStartsAtLevel1 = state.lifetimeXp === 0 && levelOf(state.lifetimeXp) === 1;
    r.sampleBanner = !!q(".sample-banner [data-action='clear-sample']");
    r.addButtonLabelled = /Add/.test(q("#captureForm .addbtn").textContent);
    r.sampleLoaded = await until(() => state.quests.length >= 5);
    const box = q("#captureInput"); box.value = "coffee chat with Jane at 3pm"; box.dispatchEvent(new Event("input", { bubbles: true }));
    q("#captureForm").requestSubmit();
    r.questAdded = await until(() => state.quests.some((x) => x.name === "Coffee chat with Jane" && x.time === "15:00"));
    const xpBefore = state.lifetimeXp;
    const added = state.quests.find((x) => x.name === "Coffee chat with Jane");
    q('[data-action="complete"][data-id="' + added.id + '"]').click();
    r.questCompleted = await until(() => added.done && state.lifetimeXp > xpBefore);
    for (const t of ["week", "tavern", "shop", "profile", "today"]) {
      q('[data-tab="' + t + '"]').click(); await w(80);
      r["tab_" + t] = q('[data-tab="' + t + '"]').classList.contains("active") && q("#view").textContent.trim().length > 20;
    }
    // A reward pop-up isn't covered by the Undo message; Undo comes back when the pop-up closes
    { const t = getToday(); const q2 = addQuest(state, { name: "Level me up", category: "Class", difficulty: "Hard", date: t, dateType: "day" }, t);
      state.lifetimeXp = levelStart(levelOf(state.lifetimeXp) + 1) - 5; tab = "today"; todayMode = "quests"; render(); await w(30);
      q('.circle[data-id="' + q2.id + '"]').click();
      r.rewardPopupShown = await until(() => !document.getElementById("momentOverlay").hidden);
      r.undoStepsAside = document.getElementById("toast").hidden;
      while (!document.getElementById("momentOverlay").hidden) { q('#momentOverlay [data-action="moment-next"]').click(); await w(30); }
      r.undoBackAfterPopup = !document.getElementById("toast").hidden && !!q('#toast [data-action="undo-complete"]'); }
    // Calendars live only in Today -> By the hour (not on Week)
    tab = "week"; render(); await w(50);
    r.noCalendarOnWeek = !q('#view [data-mode="schedule"]') && !q('#view .week-cal');
    r.todayHasNoSubTabs = (tab = "today", render(), !q("#view .pagetabs"));
    q('[data-tab="week"]').click(); await w(50);
    r.calendarsFolded = !!q('#view #calendars .cal-row') && !q('#view #calendars [data-action="import-ics"]');
    q('#view [data-action="cal-toggle"]').click(); await w(40);
    r.scheduleHasCalendars = /Schedule/.test(q('[data-tab="week"]').textContent) && !!q('#view #calendars [data-action="import-ics"]');
    calOpen = false;
    todayMode = "quests"; render();
    r.tavernWithoutAccounts = (q('[data-tab="tavern"]').click(), await w(50), q("#view").textContent.includes("Friends need accounts"));
    // user-testing fixes: hero stats explained; date picker isn't redrawn mid-edit; "No date" by default; "View in Week"
    tab = "profile"; profileMode = "hero"; render(); await w(50);
    q("[data-action='stats-info']").click(); await w(50);
    r.heroStatsExplained = /Scholar/.test(q("#sheetOverlay").textContent) && /Ambition/.test(q("#sheetOverlay").textContent);
    closeSheet(); tab = "today"; render(); await w(50);
    const later = nice(addDays(getToday(), 9), { month: "short", day: "numeric" });   // never "Today", whatever the date
    const box2 = q("#captureInput"); box2.value = "pay rent on " + later.toLowerCase(); box2.dispatchEvent(new Event("input", { bubbles: true })); await w(50);
    r.previewIsChips = !!q("#preview .pv-chips") && q("#preview").textContent.includes(later) && q("#preview").textContent.includes(" XP") && !q("[data-pv='date']");
    q('#preview [data-action="pv-open"][data-field="dateType"]').click(); await w(50);   // tapping a chip opens the fields
    const dateField = q("[data-pv='date']"); dateField.value = "2026-12-04"; dateField.dispatchEvent(new Event("change", { bubbles: true })); await w(50);
    r.datePickerNotRedrawn = q("[data-pv='date']") === dateField;
    box2.value = ""; box2.dispatchEvent(new Event("input", { bubbles: true }));   // a new quest: clearing the box resets manual edits
    box2.value = "buy a birthday gift"; box2.dispatchEvent(new Event("input", { bubbles: true })); await w(50);
    r.noDateByDefault = /No date/.test(q("#preview .pv-chips").textContent) && !q("[data-pv='date']");
    box2.value = "submit memo next friday"; box2.dispatchEvent(new Event("input", { bubbles: true })); q("#captureForm").requestSubmit(); await w(80);
    r.viewInWeekOffered = !!q("#confirmLine [data-action='goto-day']");
    r.noHorizontalScroll = document.documentElement.scrollWidth <= window.innerWidth;
    return r;` });
  allTrue(out);
});

// A pretend Supabase that plays the friends server: one other hero, Ana (code ANA234).
const FAKE_FRIENDS = `
window.__db = { me: null, friends: [], updates: [], inserts: [], rpcs: [] };
localStorage.setItem("dailyquest.tour", "seen:" + Date.now());
window.supabase = { createClient() {
  let cb = null; const session = { user: { id: "u1", email: "me@example.com", app_metadata: { provider: "email" } } };
  setTimeout(() => cb && cb("INITIAL_SESSION", session), 0);
  const ok = (d) => Promise.resolve(Object.assign({ error: null }, d || {}));
  const clone = (x) => x == null ? x : JSON.parse(JSON.stringify(x));
  return {
    auth: { onAuthStateChange(f) { cb = f; return { data: { subscription: { unsubscribe() {} } } }; }, signOut() { setTimeout(() => cb("SIGNED_OUT", null), 0); return ok(); } },
    from(t) { return {
      select() { return { eq() { return { maybeSingle() { return ok({ data: t === "profiles" ? clone(__db.me) : null }); } }; } }; },
      upsert(row) { return { select() { return { single() { return ok({ data: { updated_at: row.updated_at } }); } }; } }; },
      insert(row) { __db.inserts.push(clone(row)); return { select() { return { single() { __db.me = clone(row); return ok({ data: clone(row) }); } }; } }; },
      update(o) { return { eq() { __db.updates.push(clone(o)); Object.assign(__db.me, o); return ok(); } }; },
    }; },
    rpc(name, args) {
      __db.rpcs.push(name + " " + JSON.stringify(args || {}));
      const wk = weekDays(getToday())[0];
      const view = (f) => Object.assign({}, f, f.status === "accepted" ? { week: wk } : { streak: null, week_xp: null, week: null });
      if (name === "friend_list") return ok({ data: __db.friends.map(view) });
      if (name === "find_players") return ok({ data: args.q === "ANA234" ? [{ name: "Ana", code: "ANA234", avatar: "berry", level: 5 }] : [] });
      if (name === "request_friend") { __db.friends.push({ id: 1, status: "pending", incoming: false, name: "Ana", code: "ANA234", avatar: "berry", level: 5, streak: 4, week_xp: 120 }); return ok({ data: "sent" }); }
      if (name === "respond_friend") { const f = __db.friends.find((x) => x.id === args.request_id && x.incoming); if (f) f.status = "accepted"; return ok({ data: !!f }); }
      if (name === "remove_friend") { __db.friends = __db.friends.filter((x) => x.id !== args.request_id); return ok({ data: true }); }
      return ok({ data: null });
    },
  };
} };`;

test("Tavern: add a friend by code only; requests wait for acceptance; nothing private leaves; script names stay text", { skip, timeout: 120000 }, async () => {
  const out = await runInBrowser({ accounts: "fake", fake: FAKE_FRIENDS, query: "?friend=ANA234", driver: `
    const r = {}; const text = () => q("#view").textContent; const toastText = () => q("#toast").textContent;
    r.oldInviteLinkIgnored = tab === "today";
    q('[data-tab="tavern"]').click();
    r.createForm = await until(() => !!q("#heroForm"));
    q("#heroName").value = "  Sabrina   T. "; q("#heroForm").requestSubmit();
    r.cardMade = await until(() => !!q(".code-tag"));
    r.nameTidied = __db.me && __db.me.name === "Sabrina T.";
    r.newCardNotSearchable = __db.inserts[0] && __db.inserts[0].searchable === false;
    r.cardHasOnlyGameNumbers = __db.inserts[0] && Object.keys(__db.inserts[0]).sort().join() === "avatar,code,last_week,last_week_xp,level,name,searchable,streak,user_id,week,week_xp";
    r.noLinkOrNameSearch = !/invite link|find me by/i.test(text());
    q("#friendQuery").value = "Ana"; q("#friendSearch").requestSubmit(); await w(150);
    r.namesRefused = !__db.rpcs.some((x) => x.startsWith("find_players")) && /6 letters/.test(toastText());
    q("#friendQuery").value = __db.me.code; q("#friendSearch").requestSubmit(); await w(150);
    r.ownCodeRefused = /your own code/.test(toastText());
    q("#friendQuery").value = " ana234 "; q("#friendSearch").requestSubmit();
    r.found = await until(() => !!q('[data-action="friend-add"][data-code="ANA234"]'));
    q('[data-action="friend-add"]').click();
    r.requestWaits = await until(() => text().includes("waiting for them to accept") && document.querySelectorAll(".lb-row").length === 1);
    __db.friends.push({ id: 2, status: "pending", incoming: true, name: "<img src=x onerror=window.__xss=1>", code: "EVL777", avatar: "\\"><script>window.__xss=2<\\/script>", level: 2, streak: 1, week_xp: 30 });
    await loadSocial();
    r.redDot = await until(() => !document.getElementById("tavernDot").hidden);
    r.scriptNameIsText = window.__xss === undefined && !q("#view img") && text().includes("<img src=x onerror=window.__xss=1>");   // the tavern painting is the only picture allowed
    q('[data-action="friend-accept"]').click();
    r.accepted = await until(() => document.querySelectorAll(".lb-row").length === 2 && document.getElementById("tavernDot").hidden);
    const before = __db.updates.length, today = getToday();
    state.quests.push({ id: 9999, name: "secret quest name", day: today, done: false, category: "Class", difficulty: "Hard", time: null, dueDate: null, xpEarned: 0, completedOn: null });
    completeQuest(state, 9999, today); save();
    r.cardSyncedAfterQuest = await until(() => __db.updates.length > before && __db.updates[__db.updates.length - 1].week_xp > 0, 8000);
    r.questNamesNeverSent = !JSON.stringify(__db.updates).includes("secret quest name");
    r.profileHasThreeChapters = (() => { tab = "profile"; render(); const n = document.querySelectorAll(".ptab").length; tab = "tavern"; render(); return n === 3; })();
    account.client.auth.signOut();
    r.sealedAfterLogout = await until(() => text().includes("The tavern is for members"));
    return r;` });
  allTrue(out);
});

// A pretend Supabase with one friend (Ana) for feasts. Dates follow the app's own "today".
const FAKE_FEASTS = `
window.__db = { feasts: [], shared: [], rpcs: [], updates: [], reports: [] };
if (!window.__newAccountTour) localStorage.setItem("dailyquest.tour", "seen:" + Date.now());
window.supabase = { createClient() {
  let cb = null; const session = { user: { id: "u1", email: "me@example.com", app_metadata: { provider: "email" } } };
  setTimeout(() => cb && cb("INITIAL_SESSION", session), 0);
  const ok = (d) => Promise.resolve(Object.assign({ error: null }, d || {}));
  const clone = (x) => x == null ? x : JSON.parse(JSON.stringify(x));
  const T = () => getToday(), lastMon = () => addDays(weekDays(T())[0], -7);
  const goal = (f) => Math.max(1, feastLength(f) || 7) * f.players.filter((p) => p.status === "accepted").length;   // everyone here joins on day 1
  window.__me = null;
  return {
    auth: { onAuthStateChange(f) { cb = f; return { data: { subscription: { unsubscribe() {} } } }; }, signOut() { return ok(); } },
    from(t) { return {
      select() { return { eq() { return { maybeSingle() { if (t !== "profiles") return ok({ data: null });
        __me = __me || { user_id: "u1", name: "Sabrina", code: "SAB234", avatar: "mint", level: 4, streak: 2, week_xp: 0, week: weekDays(T())[0], last_week_xp: 40, last_week: lastMon(), searchable: false, duels_open: true };
        return ok({ data: clone(__me) }); } }; } }; },
      upsert(row) { return { select() { return { single() { return ok({ data: { updated_at: row.updated_at } }); } }; } }; },
      update(o) { return { eq() { __db.updates.push(clone(o)); Object.assign(__me, o); return ok(); } }; },
    }; },
    rpc(name, args) {
      __db.rpcs.push(name);
      if (name === "friend_list") return ok({ data: [{ id: 7, status: "accepted", incoming: false, name: "Ana", code: "ANA234", avatar: "berry", level: 5, streak: 4, week_xp: 0, week: weekDays(T())[0], duels_open: true, last_week_xp: 300, last_week: lastMon() }] });
      if (name === "my_feasts") return ok({ data: __db.feasts.map((f) => Object.assign(clone(f), { goal: goal(f) })) });
      if (name === "start_feast") {
        if (__db.feasts.some((f) => f.my_status === "accepted" && !f.claimed)) return ok({ data: "busy" });
        __db.feasts.unshift({ id: 1, status: "waiting", start_day: null, end_day: null, created_at: new Date().toISOString(), mine: true, my_status: "accepted", claimed: false,
          players: [{ name: "Sabrina", avatar: "mint", status: "accepted", xp: 0, me: true, creator: true }, { name: "Ana", avatar: "berry", status: "invited", xp: 0, me: false, creator: false }] });
        return ok({ data: args.friend_ids.length === 1 && args.friend_ids[0] === 7 ? "started" : "not_friends" });
      }
      if (name === "cancel_feast") { const n = __db.feasts.length; __db.feasts = __db.feasts.filter((f) => !(f.id === args.p_battle && f.mine && f.status === "waiting")); return ok({ data: __db.feasts.length < n }); }
      if (name === "respond_feast") {
        const f = __db.feasts.find((x) => x.id === args.p_battle);
        if (!f || f.my_status !== "invited") return ok({ data: "not_invited" });
        f.my_status = args.p_accept ? "accepted" : "declined"; f.players.find((p) => p.me).status = f.my_status;
        if (args.p_accept && f.status === "waiting") Object.assign(f, { status: "active", start_day: args.p_today, end_day: feastWeekEnd(args.p_today) });   // starts now, ends with the week
        return ok({ data: args.p_accept ? "accepted" : "declined" });
      }
      if (name === "report_feast_xp") {   // like the database: one dish (0/1) per feast day, kept once brought, days outside ignored
        __db.reports.push(clone(args));
        for (const f of __db.feasts) if (f.status === "active" && f.my_status === "accepted") {
          f.days = f.days || {};
          for (const [d, v] of Object.entries(args.p_days)) if (d >= f.start_day && d <= f.end_day && d <= args.p_today) f.days[d] = Math.max(f.days[d] || 0, Math.min(1, v));
          f.players.find((p) => p.me).xp = Object.values(f.days).reduce((n, v) => n + v, 0);
        }
        return ok({ data: 1 });
      }
      // shared quests, like supabase/shared-quests.sql
      if (name === "my_shared_quests") return ok({ data: clone(__db.shared) });
      if (name === "share_quest") {
        if (!(args.friend_ids.length === 1 && args.friend_ids[0] === 7)) return ok({ data: { ok: false, error: "not_friends" } });
        const id = 50 + __db.shared.length;
        __db.shared.unshift({ id, name: args.p_name, day: args.p_day, category: args.p_category, difficulty: args.p_difficulty, mine: true, my_status: "accepted",
          players: [{ name: "Sabrina", avatar: "mint", status: "accepted", done: false, me: true, owner: true }, { name: "Ana", avatar: "berry", status: "invited", done: false, me: false, owner: false }] });
        return ok({ data: { ok: true, id } });
      }
      if (name === "respond_shared_quest") {
        const sq = __db.shared.find((x) => x.id === args.p_quest);
        if (!sq || sq.my_status !== "invited") return ok({ data: "not_invited" });
        sq.my_status = args.p_accept ? "accepted" : "declined"; sq.players.find((p) => p.me).status = sq.my_status;
        if (!args.p_accept) __db.shared = __db.shared.filter((x) => x !== sq);
        return ok({ data: args.p_accept ? "accepted" : "declined" });
      }
      if (name === "mark_shared_quest") {
        const sq = __db.shared.find((x) => x.id === args.p_quest); const me = sq && sq.players.find((p) => p.me);
        if (!me || me.status !== "accepted") return ok({ data: false });
        me.done = args.p_done; return ok({ data: true });
      }
      if (name === "leave_shared_quest") { const n = __db.shared.length; __db.shared = __db.shared.filter((x) => x.id !== args.p_quest); return ok({ data: __db.shared.length < n }); }
      if (name === "claim_feast_reward") { const f = __db.feasts.find((x) => x.id === args.p_battle); f.claimed = true; const total = f.players.reduce((n, p) => n + p.xp, 0);
        return ok({ data: { ok: true, full: total >= goal(f), total, goal: goal(f), players: 2, coins: total >= goal(f) ? 40 : total * 2 >= goal(f) ? 15 : 5 } }); }
      return ok({ data: null });
    },
  };
} };`;

test("Feasts: the tavern picture invites friends, joining a feast swaps in the table, quests add dishes, everyone collects", { skip, timeout: 120000 }, async () => {
  const out = await runInBrowser({ accounts: "fake", fake: FAKE_FEASTS, driver: `
    const r = {}; const text = () => q("#view").textContent; const sheet = () => document.getElementById("sheetOverlay");
    window.confirm = () => true;   // "Cancel this feast?" would otherwise wait forever in a headless browser
    feastToday = () => getToday();   // run the same at any hour; the 6 AM feast-day rollover is checked in feasts.test.js
    q('[data-tab="tavern"]').click();
    r.tavernPicture = await until(() => !!q(".tav-hero svg.tav-art.pixel") && text().includes("Gather your friends"));
    r.tavernBanner = q(".tav-hero .px-banner").textContent === "The Sprout & Tankard";
    r.guestBookKeepsCrown = text().includes("Guest book") && text().includes("Last week's Tavern Champion: Ana") && !!q(".lb-row .crown-tag");
    q(".tav-hero").click(); await w(80);
    r.invitationLetter = !sheet().hidden && sheet().textContent.includes("A Tavern Feast") && !!q(".por .ring") && !/winners or losers/i.test(sheet().textContent);
    r.sendNeedsAFriend = q("#feastSendLabel").textContent === "Pick friends to invite";
    q('.por input[name="ffriend"]').click(); await w(30);
    r.sendCountsFriends = q("#feastSendLabel").textContent === "Seal & send to 1 friend";
    q("#feastForm").requestSubmit();
    r.invitationsSent = await until(() => sheet().hidden && text().includes("Waiting for Ana to say yes"));
    r.tableReplacesPicture = !q(".tav-hero") && !!q(".feast-art") && document.querySelectorAll(".feast-art .dish-full").length === 0;
    q('[data-action="feast-cancel"]').click();
    r.cancelBringsTavernBack = await until(() => !!q(".tav-hero"));
    // Ana invites me; I join from "Waiting at the door"
    __db.feasts.unshift({ id: 2, status: "waiting", start_day: null, end_day: null, created_at: new Date().toISOString(), mine: false, my_status: "invited", claimed: false,
      players: [{ name: "Ana", avatar: "berry", status: "accepted", xp: 0, me: false, creator: true }, { name: "Sabrina", avatar: "mint", status: "invited", xp: 0, me: true, creator: false }] });
    await loadSocial();
    r.inviteAtTheDoor = await until(() => text().includes("Ana invited you to a feast") && !document.getElementById("tavernDot").hidden);
    r.doorHasRedDot = !!q("#view h3 .att-dot") && [...document.querySelectorAll("#view h3")].find((h) => h.querySelector(".att-dot")).textContent.includes("Waiting at the door");
    q('[data-action="feast-accept"][data-id="2"]').click();
    // the feast runs from today until the end of the week (Monday 6:00 AM), so its length depends on the weekday
    const t = feastToday(), len = feastLength(__db.feasts[0]), G = len * 2;
    r.endsWithTheWeek = __db.feasts[0].start_day === t && parseDate(__db.feasts[0].end_day).getDay() === 0 && len >= 1 && len <= 7;
    r.feastStartsNow = await until(() => text().includes("Day 1 of " + len) && text().includes("ends Monday 6:00 AM") && !q(".tav-hero"));
    q('[data-action="friend-open"]').click(); await w(50); q('#sheetOverlay [data-action="feast-new"]').click(); await w(80);
    r.oneFeastAtATime = sheet().hidden && /already in a feast/.test(q("#toast").textContent);
    // the first feast day: an open quest means no dish yet; finishing today's list (even one quest) brings one
    __db.feasts[0].players[0].xp = 2;
    state.quests = state.quests.filter((x) => x.done); state.goals = [];
    const open1 = addQuest(state, { name: "Small quest", category: "Class", difficulty: "Easy", date: getToday(), dateType: "day" }, getToday());
    await reportFeastXp(true);
    r.noDishWhileOpen = __db.reports.length > 0 && __db.reports[__db.reports.length - 1].p_days[t] === 0;
    open1.done = true; open1.completedOn = getToday(); open1.xpEarned = 10;
    await reportFeastXp(true); render();
    r.reportedDish = __db.reports[__db.reports.length - 1].p_days[t] === 1;
    r.dishesOnTable = document.querySelectorAll(".feast-art .dish-full").length === Math.min(6, Math.floor(3 / G * 6)) && text().includes("3 / " + G + " dishes together");
    r.thanksLine = text().includes("Ana brought 2 dishes · you 1");
    q('[data-tab="today"]').click(); await w(80);
    r.todayStrip = !!q(".feast-strip") && q(".feast-strip").textContent.includes("Feast · 3 / " + G + " dishes") && q(".feast-strip").textContent.includes("Day 1 of " + len);
    // after the week: everyone collects the same reward
    __db.feasts[0].players[0].xp = G - 1;
    state.dayOffset = len + 1; q('[data-tab="tavern"]').click();
    r.collectButton = await until(() => !!q('[data-action="feast-claim"]'));
    // the Collect button leads the card (above the table picture) with a red dot, like the tab
    const ready = q('[data-action="feast-claim"]');
    r.rewardFirst = !!ready.querySelector(".att-dot") && !document.getElementById("tavernDot").hidden && !!(ready.compareDocumentPosition(q(".feast-art")) & Node.DOCUMENT_POSITION_FOLLOWING);
    const coins = state.spendableXp;
    q('[data-action="feast-claim"]').click();
    r.fullTable = await until(() => !sheet().hidden && sheet().textContent.includes("A full table!") && sheet().textContent.includes("+40 coins"));
    r.coinsAndBadge = state.spendableXp === coins + 40 && state.feastBadges === 1;
    q('[data-action="friend-close"]').click();
    r.pictureBackAfterCollect = await until(() => !!q(".tav-hero") && text().includes("1 feast"));
    q('[data-social="feasts"]').click();
    r.feastInvitesSwitch = await until(() => __db.updates.some((u) => u.duels_open === false));
    r.noHorizontalScroll = document.documentElement.scrollWidth <= window.innerWidth;
    return r;` });
  allTrue(out);
});

test("Shared quests: invite a friend to a quest, accept a friend's quest, see who finished, everyone-finished bonus once", { skip, timeout: 120000 }, async () => {
  const out = await runInBrowser({ accounts: "fake", fake: FAKE_FEASTS, driver: `
    const r = {}; const text = () => q("#view").textContent; const sheet = () => document.getElementById("sheetOverlay");
    await until(() => account.user); await loadSocial();
    const t = getToday();
    const mine = addQuest(state, { name: "Study group for finance exam", category: "Class", difficulty: "Medium", date: t, dateType: "day" }, t); save(); render();
    // I invite Ana from the quest's edit sheet
    openEdit("quest", mine.id);
    r.inviteButtonInEdit = await until(() => !!q('#sheetOverlay [data-action="share-open"]'));
    q('#sheetOverlay [data-action="share-open"]').click();
    r.inviteSheet = await until(() => !!q("#shareForm") && sheet().textContent.includes("Quest together") && sheet().textContent.includes("Study group for finance exam"));
    r.sendNeedsAFriend = q("#shareSendLabel").textContent === "Pick friends to invite";
    q('#shareForm input[name="sfriend"]').click();
    r.sendCountsFriends = await until(() => q("#shareSendLabel").textContent === "Send to 1 friend");
    q("#shareForm").requestSubmit();
    r.sent = await until(() => sheet().hidden && mine.sharedId === 50 && __db.rpcs.includes("share_quest"));
    r.pillWhileInvited = await until(() => !!q(".pill.shared") && q(".pill.shared").textContent.includes("Invite sent"));
    // Ana accepts; the card says "with Ana"
    __db.shared[0].players[1].status = "accepted"; await refreshShared();
    r.pillWithAna = await until(() => q(".pill.shared") && q(".pill.shared").textContent.trim() === "with Ana");
    // Ana invites me to her quest; I accept from the Tavern and it lands on Today
    __db.shared.unshift({ id: 60, name: "Coffee chat prep", day: t, category: "Recruiting", difficulty: "Easy", mine: false, my_status: "invited",
      players: [{ name: "Ana", avatar: "berry", status: "accepted", done: true, me: false, owner: true }, { name: "Sabrina", avatar: "mint", status: "invited", done: false, me: true, owner: false }] });
    await refreshShared();
    r.dotForInvite = !document.getElementById("tavernDot").hidden;
    q('[data-tab="tavern"]').click();
    r.inviteAtTheDoor = await until(() => text().includes("Ana invited you to a quest") && text().includes("Coffee chat prep"));
    q('[data-action="share-accept"][data-id="60"]').click();
    r.addedToMyQuests = await until(() => state.quests.some((x) => x.sharedId === 60 && x.name === "Coffee chat prep" && x.day === t));
    q('[data-tab="today"]').click();
    const theirs = state.quests.find((x) => x.sharedId === 60);
    r.partnerDoneShown = await until(() => !!q('.circle[data-id="' + theirs.id + '"]') && [...document.querySelectorAll(".pill.shared")].some((p) => p.textContent.includes("with Ana ✓")));
    // I finish it; Ana already had: the bonus is paid once
    const coins = state.spendableXp;
    q('.circle[data-id="' + theirs.id + '"]').click();
    r.markedDone = await until(() => __db.shared.find((x) => x.id === 60).players.find((p) => p.me).done === true, 5000);
    r.bonusPaid = await until(() => (state.sharedPaid || []).includes(60));
    const afterBonus = state.spendableXp;
    r.bonusIsTen = afterBonus - coins >= 10;
    await refreshShared(); await refreshShared();
    r.bonusOnlyOnce = state.spendableXp === afterBonus;
    r.notAddedTwice = state.quests.filter((x) => x.sharedId === 60).length === 1;
    // deleting a shared quest leaves it and it never comes back
    openEdit("quest", theirs.id); await until(() => !!q('#sheetOverlay [data-action="delete-item"]')); q('#sheetOverlay [data-action="delete-item"]').click();
    r.leftOnServer = await until(() => __db.rpcs.includes("leave_shared_quest") && !__db.shared.some((x) => x.id === 60));
    await refreshShared();
    r.staysDeleted = !state.quests.some((x) => x.sharedId === 60);
    r.noHorizontalScroll = document.documentElement.scrollWidth <= window.innerWidth;
    return r;` });
  allTrue(out);
});

test("A brand-new account gets the tour on its first login (e.g. after confirming by email)", { skip, timeout: 120000 }, async () => {
  const out = await runInBrowser({ accounts: "fake", fake: "window.__newAccountTour = true;\n" + FAKE_FEASTS, driver: `
    const r = {};
    r.loggedIn = await until(() => account.user);
    r.tourStarts = await until(() => !!document.getElementById("tour") && /Step 1 of 8/i.test(document.getElementById("tour").textContent), 5000);
    r.noAccountStepWhenLoggedIn = !/Save your journal/.test(document.getElementById("tour").textContent);
    return r;` });
  allTrue(out);
});

// A pretend Supabase where nobody is logged in.
const FAKE_SIGNED_OUT = `
localStorage.setItem("dailyquest.tour", "seen:" + Date.now());
window.supabase = { createClient() { let cb = null; setTimeout(() => cb && cb("INITIAL_SESSION", null), 0);
  const ok = (d) => Promise.resolve(Object.assign({ error: null }, d || {}));
  return { auth: { onAuthStateChange(f) { cb = f; return { data: { subscription: { unsubscribe() {} } } }; } },
    from() { return { select() { return { eq() { return { maybeSingle() { return ok({ data: null }); } }; } }; } }; },
    rpc(name, args) { (window.__rpcs = window.__rpcs || []).push({ name, args }); return ok({ data: name === "send_feedback" ? "sent" : [] }); } }; } };`;

test("Signed-out visitors get a pop-up each visit: the full welcome first, then Welcome back with Log in", { skip, timeout: 120000 }, async () => {
  const out = await runInBrowser({ accounts: "fake", fake: FAKE_SIGNED_OUT, driver: `
    const r = {}; const sheet = () => document.getElementById("sheetOverlay");
    r.signedOut = await until(() => account.status === "out");
    r.firstVisitWelcome = !sheet().hidden && /Welcome to DailyQuest/.test(sheet().textContent) && !/Welcome back/.test(sheet().textContent);
    // the two big buttons are Create account and Log in; the sample opens its working/student switch on tap
    r.bigTwo = [...document.querySelectorAll("#welcomeSheet .wl-main .wl-btn")].map((b) => b.dataset.action + (b.dataset.mode || "")).join() === "welcome-signup,auth-openlogin";
    r.sampleFolded = q("#wlSample").hidden && !!q('#welcomeSheet .wl-link[data-action="welcome-fresh"]');
    q('[data-action="welcome-explore"]').click();
    r.sampleOpens = !q("#wlSample").hidden && q('[data-action="welcome-explore"]').getAttribute("aria-expanded") === "true" && !!q('#wlSample [data-action="sample-kind"]');
    // a later visit (new browser session) from someone who used the app before
    closeSheet(); firstVisit = false; sessionStorage.removeItem("dailyquest.welcomed");
    await onAuthChange("INITIAL_SESSION", null); await w(30);
    r.welcomeBack = !sheet().hidden && /Welcome back/.test(sheet().textContent) && !!q('#welcomeSheet [data-mode="login"]') && !q('[data-action="welcome-fresh"]');
    q('#welcomeSheet [data-action="welcome-continue"]').click(); await w(30);
    r.continueCloses = sheet().hidden;
    await onAuthChange("INITIAL_SESSION", null); await w(30);
    r.oncePerSession = sheet().hidden;
    sessionStorage.removeItem("dailyquest.welcomed"); await onAuthChange("INITIAL_SESSION", null); await w(30);
    q('#welcomeSheet [data-mode="login"]').click(); await w(50);
    r.logInOpensForm = !!q("#authForm");
    return r;` });
  allTrue(out);
});

test("Feedback: anyone can send a note from Today; only the mood and source go to analytics", { skip, timeout: 120000 }, async () => {
  const out = await runInBrowser({ accounts: "fake", fake: FAKE_SIGNED_OUT, driver: `
    const r = {}; const sheet = () => document.getElementById("sheetOverlay");
    await until(() => account.status === "out"); closeSheet(); tab = "today"; todayMode = "quests"; render(); await w(30);
    const tracked = []; const realTrack = track; track = (e, p) => { tracked.push([e, p]); };
    q('#view .feedback-link [data-action="feedback-open"]').click(); await w(30);
    r.formOpens = !sheet().hidden && !!q("#feedbackForm");
    q('[data-action="feedback-mood"][data-mood="confused"]').click();
    r.moodPicked = q('[data-mood="confused"]').getAttribute("aria-pressed") === "true";
    q("#fbText").value = "I couldn't find where my calendar went"; q("#fbHeard").value = "demo";
    q("#feedbackForm").requestSubmit();
    r.sent = await until(() => (window.__rpcs || []).some((c) => c.name === "send_feedback"));
    const call = window.__rpcs.find((c) => c.name === "send_feedback").args;
    r.sendsTheNote = call.p_message === "I couldn't find where my calendar went" && call.p_mood === "confused" && call.p_heard === "demo";
    r.closesAndThanks = await until(() => sheet().hidden && /Thank you/.test(q("#toast").textContent));
    const ev = tracked.find(([e]) => e === "feedback_sent");
    r.noTextInAnalytics = !!ev && !JSON.stringify(ev[1]).includes("calendar") && ev[1].mood === "confused";
    track = realTrack;
    return r;` });
  allTrue(out);
});

test("Accessibility basics on every tab: buttons and links have names, images have alt text, fields have labels", { skip, timeout: 120000 }, async () => {
  const out = await runInBrowser({ accounts: "off", driver: `
    const r = {}; const problems = [];
    const nameOf = (el) => (el.getAttribute("aria-label") || el.textContent || el.getAttribute("title") || [...el.querySelectorAll("img")].map((i) => i.alt).join("")).trim();
    const check = (where) => {
      for (const el of document.querySelectorAll("button, a[href]")) if (el.offsetParent !== null && !nameOf(el)) problems.push(where + ": unnamed " + el.tagName + " " + (el.className || "") + " " + (el.dataset.action || ""));
      for (const el of document.querySelectorAll("img")) if (!el.hasAttribute("alt")) problems.push(where + ": img without alt " + el.className);
      for (const el of document.querySelectorAll("input:not([type=hidden]), select, textarea")) {
        if (el.offsetParent === null) continue;
        const labelled = el.closest("label") || el.getAttribute("aria-label") || el.getAttribute("aria-labelledby") || (el.id && document.querySelector('label[for="' + el.id + '"]'));
        if (!labelled) problems.push(where + ": unlabelled " + el.tagName + " #" + el.id + " " + (el.getAttribute("placeholder") || ""));
      }
    };
    const s = q('[data-action="welcome-sample"]'); if (s) s.click(); await w(400); const sk = q('#tour [data-tour="skip"]'); if (sk) sk.click(); closeSheet();
    for (const t of ["today", "week", "tavern", "shop", "profile"]) { tab = t; render(); await w(40); check(t); }
    tab = "week"; render(); await w(40); check("schedule"); tab = "today";
    for (const m of ["journey", "hero", "settings"]) { tab = "profile"; profileMode = m; render(); await w(40); check("profile/" + m); }
    openFeedback(); await w(30); check("feedback form"); closeSheet();
    r.problems = problems.slice(0, 15);
    r.ok = problems.length === 0;
    return r;` });
  assert.deepEqual(out.problems, [], "accessibility problems: " + JSON.stringify(out.problems));
});

test("Getting started: a fresh journal shows example quests and a checklist; finishing it pays 50 coins once", { skip, timeout: 120000 }, async () => {
  const out = await runInBrowser({ accounts: "off", driver: `
    const r = {};
    const s = q('[data-action="welcome-fresh"]'); if (s) s.click(); await w(400); const sk = q('#tour [data-tour="skip"]'); if (sk) sk.click(); closeSheet();
    tab = "today"; todayMode = "quests"; render(); await w(30);
    r.examplesShown = document.querySelectorAll("#view .examples .chip.example").length === 3;
    r.checklistWaitsForFirstQuest = !q("#view .onboard") && !/All clear/.test(q("#view").textContent);
    q('#view [data-action="try-example"]').click(); await w(80);
    r.exampleFillsBox = q("#captureInput").value === "send the report friday 5pm" && !!q("#preview:not([hidden]), .preview");
    q("#captureForm").requestSubmit(); await w(60);
    for (const t of ["pay rent", "call mom"]) { q("#captureInput").value = t; q("#captureInput").dispatchEvent(new Event("input", { bubbles: true })); q("#captureForm").requestSubmit(); await w(60); }
    render(); await w(30);
    r.questsStepDone = q("#view .onboard .ob-seal").textContent.includes("1/5") && !q("#view .examples");
    const list = q("#view .page").innerHTML; r.checklistAfterQuests = list.lastIndexOf('class="qcard') < list.indexOf('class="onboard');
    state.feeds = [{ id: "g1", name: "Google Calendar", url: "x" }]; state.onboard.reward = true; state.onboard.friend = true; state.onboard.installed = true;
    const coins = state.spendableXp; render(); await w(400);
    r.paysOnce = state.spendableXp === coins + 50 && state.onboard.paid === true && !q("#view .onboard");
    render(); await w(30);
    r.notTwice = state.spendableXp === coins + 50;
    r.hideWorks = (() => { state.onboard = {}; obExpanded = true; render(); q('#view [data-action="onboard-hide"]').click(); obExpanded = false; return !q("#view .onboard") && state.onboard.hidden === true; })();
    return r;` });
  allTrue(out);
});

test("Security: hidden code in friends' names, quest titles and Tavern news is shown as text, never run", { skip, timeout: 120000 }, async () => {
  const out = await runInBrowser({ accounts: "fake", fake: FAKE_FEASTS, driver: `
    const r = {}; window.__xss = 0;
    const evil = '<img src=x onerror="window.__xss++">';
    const evil2 = '"><svg onload="window.__xss++">';
    await until(() => account.user); await loadSocial();
    const t = getToday();
    social.friends = [{ id: 7, status: "accepted", incoming: false, name: evil, code: "ANA234", avatar: evil2, level: 5, streak: 4, week_xp: 90, week: weekDays(t)[0], duels_open: true },
      { id: 8, status: "pending", incoming: true, name: evil2, code: "BEN234", avatar: "mint", level: 2 }];
    social.feasts = [{ id: 3, status: "active", start_day: t, end_day: feastWeekEnd(t), created_at: new Date().toISOString(), mine: false, my_status: "accepted", claimed: false, goal: 600,
      players: [{ name: evil, avatar: evil2, status: "accepted", xp: 40, me: false, creator: true }, { name: "Me", avatar: "mint", status: "accepted", xp: 10, me: true, creator: false }, { name: evil2, avatar: "mint", status: "invited", xp: 0 }] }];
    social.shared = [{ id: 90, name: evil, day: t, category: "Class", difficulty: "Easy", mine: false, my_status: "invited", players: [{ name: evil2, avatar: evil, status: "accepted", owner: true, done: true }, { name: "Me", me: true, status: "invited" }] },
      { id: 91, name: evil2, day: t, category: "Class", difficulty: "Easy", mine: false, my_status: "accepted", players: [{ name: evil, status: "accepted", owner: true, done: true }, { name: "Me", me: true, status: "accepted", done: false }] }];
    localStorage.setItem("dailyquest.news", JSON.stringify({ snap: null, seen: 0, items: [{ t: Date.now(), text: evil }, { t: Date.now(), text: evil2 }] }));
    const q2 = addQuest(state, { name: evil, category: "Class", difficulty: "Easy", date: t, dateType: "day" }, t); q2.sharedId = 91;
    for (const tb of ["tavern", "today", "week"]) { tab = tb; todayMode = "quests"; render(); await w(60); }
    toast("Tavern: " + evil, "tankard"); await w(30);
    openShareInvite(q2.id); await w(60); closeSheet();
    q('[data-action="friend-open"]') && q('[data-action="friend-open"]').click(); await w(60); closeSheet();
    tab = "tavern"; render(); await w(60);
    r.noCodeRan = window.__xss === 0;
    r.noInjectedElements = !document.querySelector('#view img[src="x"], #view svg[onload], #toast img[src="x"]');
    r.namesShownAsText = document.getElementById("view").textContent.includes('<img src=x onerror=');
    return r;` });
  allTrue(out);
});

test("Home screen: on a phone, the app offers Get the app in the header, a Today card from the 2nd visit, a moment after the first quest, and a pop-up after sign-up", { skip, timeout: 120000 }, async () => {
  const out = await runInBrowser({ accounts: "off", driver: `
    const r = {}; const sheet = () => document.getElementById("sheetOverlay");
    const f = q('[data-action="welcome-fresh"]'); if (f) f.click(); await w(400); const sk = q('#tour [data-tour="skip"]'); if (sk) sk.click(); closeSheet();
    r.nothingOnDesktop = !q("#getApp .get-app");
    isIphone = () => true;   // pretend to be an iPhone (no native install prompt there)
    installPrompt = null; window.addEventListener("beforeinstallprompt", () => setTimeout(() => { installPrompt = null; }, 0));
    visitDays = 1; state.onboard = { hidden: true }; tab = "today"; todayMode = "quests"; render(); await w(30);
    r.headerButton = !!q("#getApp .get-app") && /Get the app/.test(q("#getApp").textContent);
    r.noCardOnFirstVisit = !q(".install-tip");
    visitDays = 2; render(); await w(30);
    r.cardOnSecondVisit = !!q(".install-tip") && /8 AM quest reminders/.test(q(".install-tip").textContent);
    q('.install-tip [data-action="install-tip-dismiss"]').click(); await w(30);
    r.notNowSnoozes = !q(".install-tip");
    q("#getApp .get-app").click(); await w(60);
    r.headerOpensGuide = !sheet().hidden && /Add DailyQuest to your home screen/.test(sheet().textContent) && /On your iPhone/.test(sheet().textContent);
    closeSheet();
    // the first finished quest brings a celebration with the offer, once
    const t = getToday(); const fq = addQuest(state, { name: "First one", category: "Personal", difficulty: "Easy", date: t, dateType: "day" }, t); render(); await w(30);
    q('.circle[data-id="' + fq.id + '"]').click();
    r.firstQuestMoment = await until(() => !document.getElementById("momentOverlay").hidden && /your first quest/.test(document.getElementById("momentOverlay").textContent));
    q('#momentOverlay [data-action="get-app"]').click(); await w(60);
    r.momentButtonOpensGuide = document.getElementById("momentOverlay").hidden && /Add DailyQuest to your home screen/.test(sheet().textContent);
    closeSheet();
    // after sign-up (asked once)
    state.installAsked = false; askInstall("signup"); await w(30);
    r.signupPopup = !sheet().hidden && /Put DailyQuest on your home screen/.test(sheet().textContent);
    closeSheet(); askInstall("signup"); await w(30);
    r.askedOnlyOnce = sheet().hidden;
    // installed: everything disappears
    isInstalled = () => true; render(); await w(30);
    r.goneWhenInstalled = !q("#getApp .get-app") && !q(".install-tip");
    return r;` });
  allTrue(out);
});

test("Gradual reveal: a new journal shows locked previews (boss, gear, map) that explain how to unlock; levelling up announces them", { skip, timeout: 120000 }, async () => {
  const out = await runInBrowser({ accounts: "off", driver: `
    const r = {}; const sheet = () => document.getElementById("sheetOverlay");
    const f = q('[data-action="welcome-fresh"]'); if (f) f.click(); await w(400); const sk = q('#tour [data-tour="skip"]'); if (sk) sk.click(); closeSheet();
    state.onboard = { hidden: true };
    tab = "today"; render(); await w(30); r.noBossStripOnToday = !q("#view .boss-strip");
    tab = "week"; render(); await w(30); r.bossLocked = !!q('#view .lf-badge[data-feature="boss"]') && /Level 2/.test(q('#view .lf-badge[data-feature="boss"]').textContent);
    tab = "shop"; render(); await w(30); r.gearLocked = !!q('#view .lf-badge[data-feature="gear"]') && !!q("#rewardForm");
    tab = "profile"; profileMode = "journey"; render(); await w(30); r.mapLocked = !!q('#view .lf-badge[data-feature="map"]');
    q('#view .lf-badge[data-feature="map"]').click(); await w(40);
    r.explains = !sheet().hidden && /Adventure Map/.test(sheet().textContent) && /Level 3/.test(sheet().textContent); closeSheet();
    // reach level 2 with a quest: the level-up announces the boss, and Week shows it for real
    state.lifetimeXp = 95; const t = getToday(); const lq = addQuest(state, { name: "Big one", category: "Class", difficulty: "Medium", date: t, dateType: "day" }, t);
    tab = "today"; render(); await w(30); q('.circle[data-id="' + lq.id + '"]').click();
    r.announced = await until(() => /Unlocked: Weekly Boss/.test(document.getElementById("momentOverlay").textContent));
    while (!document.getElementById("momentOverlay").hidden) { q('#momentOverlay [data-action="moment-next"]').click(); await w(30); }
    tab = "week"; render(); await w(30); r.bossOpen = !q('#view .lf-badge[data-feature="boss"]') && !!q("#view .boss-art, #view .boss");
    // the sample journal (for demos) has everything open
    resetTo(sampleState(getToday())); tab = "week"; render(); await w(30);
    r.sampleOpen = !q("#view .lf-badge");
    return r;` });
  allTrue(out);
});

test("deleting a reward or template can be undone; the full wipe is labelled plainly", { skip, timeout: 120000 }, async () => {
  const out = await runInBrowser({ accounts: "off", driver: `
    const r = {};
    localStorage.clear();
    await until(() => !!q("#captureInput"));
    const sample = q('[data-action="welcome-sample"]'); if (sample) sample.click();
    await until(() => !!q('#tour [data-tour="skip"]')); q('#tour [data-tour="skip"]').click(); closeSheet();   // wait for the tour, then skip it
    tab = "shop"; render(); await w(30);
    const before = state.rewards.length, first = state.rewards[0].name;
    q('[data-action="delete-reward"]').click(); await w(30);
    r.rewardGone = state.rewards.length === before - 1;
    r.undoOffered = !q("#toast").hidden && !!q('#toast [data-action="undo-delete"]');
    q('#toast [data-action="undo-delete"]').click(); await w(30);
    r.rewardBack = state.rewards.length === before && state.rewards[0].name === first;
    const del = q('[data-action="delete-reward"]').getBoundingClientRect();
    r.bigTarget = del.width >= 44 && del.height >= 44;
    state.templates.push({ text: "Water the plants", category: "Personal", difficulty: "Easy" }); openTemplateManager(); await w(30);
    q('[data-action="delete-template"]').click(); await w(30);
    r.templateGone = state.templates.length === 0;
    q('#toast [data-action="undo-delete"]').click(); await w(30);
    r.templateBack = state.templates.length === 1 && state.templates[0].text === "Water the plants";
    closeSheet(); tab = "profile"; profileMode = "settings"; render(); await w(30);
    r.wipeLabel = /Delete all my data/.test((q('[data-action="reset-empty"]') || {}).textContent || "");
    return r;` });
  allTrue(out);
});

test("round 4: one sample button with a working/student switch; map labels never overlap (each other or the level stones)", { skip, timeout: 120000 }, async () => {
  const out = await runInBrowser({ accounts: "off", driver: `
    const r = {};
    localStorage.clear();
    await until(() => !!q('[data-action="welcome-sample"]'));
    r.oneSampleButton = document.querySelectorAll('[data-action="welcome-sample"]').length === 1;
    q('[data-action="sample-kind"][data-kind="student"]').click();
    r.switchChecked = q('[data-action="sample-kind"][data-kind="student"]').getAttribute("aria-checked") === "true";
    q('[data-action="welcome-sample"]').click();
    await until(() => !!q('#tour [data-tour="skip"]')); q('#tour [data-tour="skip"]').click(); closeSheet();
    r.studentSample = state.sampleKind === "student" && state.quests.some((x) => /Corporate Finance/.test(x.name));
    tab = "profile"; profileMode = "journey"; render(); await w(300);
    const els = [...document.querySelectorAll("[data-map-text]")].filter((t) => t.getBoundingClientRect().width > 0);
    const boxes = els.map((t) => t.getBoundingClientRect());
    let hits = 0;
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      if (els[i].parentNode === els[j].parentNode) continue;   // two lines of the same margin note
      if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) hits++;
    }
    // the level stones on the trail stay clear of every label too
    const stones = [...document.querySelectorAll("[data-map-stone]")].map((c) => c.getBoundingClientRect());
    let stoneHits = [];
    stones.forEach((a, k) => boxes.forEach((b, i) => { if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) stoneHits.push(els[i].textContent); }));
    r.stonesDrawn = stones.length === 12;
    r.stonesClear = stoneHits.length === 0;
    if (!r.stonesClear) r.stoneHitOn = stoneHits.join("|") + "#";
    r.mapLabels = boxes.length > 8;
    r.noOverlaps = hits === 0;
    if (!r.noOverlaps) r.overlapCount = "x" + hits;
    return r;` });
  allTrue(out);
});

test("Design batch: the Undo toast has a × and closes once Undo no longer applies; Week shows the week at a glance; badges share the XP line", { skip, timeout: 120000 }, async () => {
  const out = await runInBrowser({ accounts: "off", driver: `
    const r = {}; const toastEl = () => document.getElementById("toast");
    localStorage.clear();
    await until(() => !!q('[data-action="welcome-sample"]')); q('[data-action="welcome-sample"]').click();
    await until(() => !!q('#tour [data-tour="skip"]')); q('#tour [data-tour="skip"]').click(); closeSheet();
    const t = getToday();
    const a = addQuest(state, { name: "Toast test one", category: "Personal", difficulty: "Easy", date: t, dateType: "day" }, t);
    const b = addQuest(state, { name: "Toast test two", category: "Personal", difficulty: "Easy", date: t, dateType: "day" }, t);
    tab = "today"; todayMode = "quests"; render();
    q('.circle[data-id="' + a.id + '"]').click();
    r.undoShown = await until(() => !toastEl().hidden && !!q('#toast [data-action="undo-complete"]'));
    r.hasDismiss = !!q('#toast [data-action="toast-close"]') && q('#toast [data-action="toast-close"]').getAttribute("aria-label") === "Dismiss";
    q('#toast [data-action="toast-close"]').click();
    r.dismissed = await until(() => toastEl().hidden);
    r.stillDone = a.done === true;
    // Doing something else closes the Undo toast instead of leaving a dead button
    q('.circle[data-id="' + b.id + '"]').click();
    await until(() => !toastEl().hidden && !!q('#toast [data-action="undo-complete"]'));
    q('[data-tab="week"]').click();
    r.closesWhenStale = await until(() => toastEl().hidden);
    // Week at a glance: seven days, today marked
    tab = "week"; render();
    r.weekStrip = await until(() => document.querySelectorAll(".week-strip .ws-day").length === 7 && document.querySelectorAll(".week-strip .ws-day.today").length === 1);
    // Badges sit on the XP line (one row), not below it
    state.lifetimeXp = levelStart(6) + 10; tab = "today"; render();
    r.badgesInRow = await until(() => document.querySelectorAll(".xprow .hud-badge").length >= 3);
    const row = q(".xprow"), line = q("#barLine");
    r.oneRow = Math.abs(row.getBoundingClientRect().height - Math.max(line.getBoundingClientRect().height, 24)) < 4;
    return r;` });
  allTrue(out);
});

test("Design round 5: wax seal on finish, 44px circle tap, edit sheet × and Delete with Undo, closest treasure, 5 template chips, day-cleared step", { skip, timeout: 120000 }, async () => {
  const out = await runInBrowser({ accounts: "off", driver: `
    const r = {};
    localStorage.clear();
    await until(() => !!q('[data-action="welcome-sample"]')); q('[data-action="welcome-sample"]').click();
    await until(() => !!q('#tour [data-tour="skip"]')); q('#tour [data-tour="skip"]').click(); closeSheet();
    const t = getToday();
    const a = addQuest(state, { name: "Seal test", category: "Personal", difficulty: "Easy", date: t, dateType: "day" }, t);
    tab = "today"; todayMode = "quests"; render();
    const circle = q('.circle[data-id="' + a.id + '"]');
    const hit = getComputedStyle(circle, "::after");
    r.bigTap = circle.getBoundingClientRect().width + 2 * Math.abs(parseFloat(hit.left)) >= 44;
    circle.click();
    r.sealed = circle.classList.contains("sealing");
    // Edit sheet: a corner ×, and Delete can be undone
    const b = addQuest(state, { name: "Delete me", category: "Personal", difficulty: "Easy", date: t, dateType: "day" }, t);
    render(); openEdit("quest", b.id);
    await until(() => !!q('#sheetOverlay .sheet-x'));
    r.hasX = q('#sheetOverlay .sheet-x').getAttribute("aria-label") === "Close";
    q('#sheetOverlay [data-action="delete-item"]').click();
    r.deleted = await until(() => !state.quests.some((x) => x.id === b.id) && !!q('#toast [data-action="undo-delete"]'));
    q('#toast [data-action="undo-delete"]').click();
    r.restored = await until(() => state.quests.some((x) => x.id === b.id));
    // Shop: when nothing can be claimed, the cheapest reward leads
    state.spendableXp = 0; tab = "shop"; render();
    r.treasure = await until(() => document.querySelectorAll(".item.closest").length === 1);
    const cheapest = state.rewards.slice().sort((x, y) => x.cost - y.cost)[0];
    r.treasureIsCheapest = q(".item.closest .title").textContent === cheapest.name;
    // Templates: five chips, then More…
    tab = "today"; render();
    r.fiveChips = document.querySelectorAll('#chips [data-action="use-template"]').length === 5 && !!q('#chips [data-action="more-templates"]');
    q('#chips [data-action="more-templates"]').click();
    r.allChips = await until(() => document.querySelectorAll('#chips [data-action="use-template"]').length > 5);
    // Day cleared: the hero steps along the trail on Today
    state.sample = false; state.quests.forEach((x) => { x.done = true; x.completedOn = t; }); state.goals = []; state.clearedOn = t; render();
    r.journey = await until(() => !!q(".journey-step .js-hero"));
    return r;` });
  allTrue(out);
});

test("Review follow-ups: heading count in the sans, tap the castle to learn it, Chronicle waits for 3 quests, thumb + jumps to the quest box", { skip, timeout: 120000 }, async () => {
  const out = await runInBrowser({ accounts: "off", driver: `
    const r = {};
    localStorage.clear();
    await until(() => !!q('[data-action="welcome-sample"]')); q('[data-action="welcome-sample"]').click();
    await until(() => !!q('#tour [data-tour="skip"]')); q('#tour [data-tour="skip"]').click(); closeSheet();
    tab = "today"; todayMode = "quests"; render();
    r.countSpan = !!q(".board-head h2 .h-count");
    q("#banner").click();
    r.castleSheet = await until(() => !!q("#sheetOverlay .castle-peek") && /windows/.test(q("#sheetOverlay").textContent));
    closeSheet();
    r.tabUnchanged = tab === "today";   // clicks on the page never switch tabs by themselves
    account.status = "in"; account.user = { id: "u1" };
    r.chronicleWaits = /Finish 3 quests/.test(chroniclePanel(getToday()));
    account.status = "off"; account.user = null;
    q("#thumbAdd").click();
    r.thumbFocuses = await until(() => document.activeElement === document.getElementById("captureInput"));
    return r;` });
  allTrue(out);
});

test("Map follows levels: the XP line opens the map, reaching a landmark level pays inside the level-up pop-up, older heroes catch up once", { skip, timeout: 120000 }, async () => {
  const out = await runInBrowser({ accounts: "off", driver: `
    const r = {}; const mo = () => document.getElementById("momentOverlay");
    const f = q('[data-action="welcome-fresh"]'); if (f) f.click(); await w(400); const sk = q('#tour [data-tour="skip"]'); if (sk) sk.click(); closeSheet();
    state.onboard = { hidden: true };
    // a hero already at Level 10 who never cleared days: catch-up pays the Forest (6) and the River (9) once
    state.lifetimeXp = levelStart(10) + 5; state.landmarksClaimed = []; const coins = state.spendableXp;
    catchUpLandmarks();
    r.caughtUp = await until(() => !mo().hidden && /Your map was redrawn/.test(mo().textContent) && /Moonlit River/.test(mo().textContent));
    while (!mo().hidden) { q('#momentOverlay [data-action="moment-next"]').click(); await w(30); }
    r.paidOnce = state.landmarksClaimed.length === 2 && state.gear.owned.includes("slime") && state.spendableXp === coins + 50;
    catchUpLandmarks(); r.notAgain = mo().hidden;
    // the XP line opens Profile > Journey
    tab = "today"; render(); q("#barLine").click();
    r.opensMap = await until(() => tab === "profile" && profileMode === "journey" && !!q("#view .advmap"));
    // reaching Level 12 (Castle Gate) with a quest: the level-up pop-up names the landmark and its reward
    state.lifetimeXp = levelStart(12) - 5; const t = getToday();
    const lq = addQuest(state, { name: "Big push", category: "Class", difficulty: "Medium", date: t, dateType: "day" }, t);
    tab = "today"; render(); q('.circle[data-id="' + lq.id + '"]').click();
    r.landmarkInLevelUp = await until(() => /Level 12!/.test(mo().textContent) && /Castle Gate/.test(mo().textContent));
    return r;` });
  allTrue(out);
});

test("Login code: falls back to the backup CDN, reports why it failed (no personal data), and Try again recovers", { skip, timeout: 120000 }, async () => {
  const fake = `window.supabase = { createClient() { let cb = null; setTimeout(() => cb && cb("INITIAL_SESSION", null), 0);
    const ok = (d) => Promise.resolve(Object.assign({ error: null }, d || {}));
    return { auth: { onAuthStateChange(f) { cb = f; return { data: { subscription: { unsubscribe() {} } } }; } },
      from() { return { select() { return { eq() { return { maybeSingle() { return ok({ data: null }); } }; } }; } }; }, rpc() { return ok({ data: [] }); } }; } };`;
  const out = await runInBrowser({ accounts: "fake", fake, driver: `
    const r = {}; const sent = []; track = (e, p) => sent.push([e, p]);
    const f = q('[data-action="welcome-fresh"]'); if (f) f.click(); await w(400); const sk = q('#tour [data-tour="skip"]'); if (sk) sk.click(); closeSheet();
    // jsDelivr blocked: the backup CDN loads the same file
    SUPABASE_JS.src = "/blocked-cdn.js"; SUPABASE_JS.backup = "/fake-supabase.js";
    account.status = "loading"; initAccounts();
    r.backupWorks = await until(() => account.status === "out") && sent.some(([e]) => e === "accounts_backup_cdn");
    // both blocked: a clear message, a reason for PostHog, and a Try again button
    SUPABASE_JS.backup = "/also-blocked.js"; tab = "profile"; account.status = "loading"; initAccounts();
    r.unavailable = await until(() => account.status === "unavailable" && !!q('#view [data-action="accounts-retry"]'));
    const ev = sent.find(([e]) => e === "accounts_unavailable");
    r.reason = !!ev && ev[1].reason === "download" && Object.keys(ev[1]).sort().join() === "online,reason,retry";
    r.message = /VPN or ad blocker/.test(q("#view").textContent);
    // the network comes back: Try again logs in normally
    SUPABASE_JS.backup = "/fake-supabase.js"; q('#view [data-action="accounts-retry"]').click();
    r.retryWorks = await until(() => account.status === "out" && !!q('#view [data-action="auth-open"]'));
    return r;` });
  allTrue(out);
});

test("Clearer Week and Tavern: the ledger says what Claimed means, feasts explain their length, and the Shop offers one-tap reward ideas", { skip, timeout: 120000 }, async () => {
  const out = await runInBrowser({ accounts: "off", driver: `
    const r = {}; const sheet = () => document.getElementById("sheetOverlay");
    const f = q('[data-action="welcome-fresh"]'); if (f) f.click(); await w(400); const sk = q('#tour [data-tour="skip"]'); if (sk) sk.click(); closeSheet();
    state.onboard = { hidden: true };
    tab = "week"; render(); await w(30);
    r.noScorecard = !q("#view .week-sofar") && !q("#view .stat-sum") && !/0 done/.test(q("#view").textContent);
    state.quests.push({ id: 991, name: "Done thing", category: "Class", difficulty: "Easy", day: getToday(), done: true, completedOn: getToday(), xp: 10 }); render(); await w(30);
    r.soFar = !!q("#view .week-sofar") && /This week: 1 quest/.test(q("#view .week-sofar").textContent);
    state.quests = state.quests.filter((x) => x.id !== 991); render();
    // a feast that started on a Wednesday: the ? explains why it's short
    social.feasts = [{ id: 9, start_day: "2026-12-02", end_day: "2026-12-06", status: "active", players: [{ me: true, name: "Me", status: "accepted", xp: 0 }, { name: "Ana", status: "accepted", xp: 0 }] }];
    r.help = !!feastCard(social.feasts[0], "active", "2026-12-02").match(/data-action="how-feast"/);
    document.body.insertAdjacentHTML("beforeend", '<button id="tmpHow" data-action="how-feast" data-id="9">?</button>'); q("#tmpHow").click(); await w(40);
    r.explains = !sheet().hidden && /Monday at 6:00 AM/.test(sheet().textContent) && /Wednesday/.test(sheet().textContent) && /5 feast days/.test(sheet().textContent) && /team goal/.test(sheet().textContent);
    closeSheet(); q("#tmpHow").remove();
    // reward ideas: one tap adds it, and it leaves the idea list
    tab = "shop"; render(); await w(30);
    const chip = q('#view [data-action="reward-idea"]'); const name = chip.dataset.name;
    chip.click(); await w(40);
    r.added = state.rewards.some((x) => x.name === name) && state.onboard.reward === true;
    r.goneFromIdeas = ![...document.querySelectorAll('#view [data-action="reward-idea"]')].some((c) => c.dataset.name === name);
    // the shuffle button shows the next ideas
    const names = () => [...document.querySelectorAll('#view [data-action="reward-idea"]')].map((c) => c.dataset.name).join("|");
    const before = names(); q('#view [data-action="ideas-shuffle"]').click(); await w(40);
    r.shuffleShowsOthers = names() !== before && document.querySelectorAll('#view [data-action="reward-idea"]').length === 4;
    return r;` });
  allTrue(out);
});

test("Drop quest: the card's move menu can drop a quest without XP, and Undo brings it back", { skip, timeout: 120000 }, async () => {
  const out = await runInBrowser({ accounts: "off", driver: `
    const r = {};
    const f = q('[data-action="welcome-fresh"]'); if (f) f.click(); await w(400); const sk = q('#tour [data-tour="skip"]'); if (sk) sk.click(); closeSheet();
    state.onboard = { hidden: true };
    const t = getToday(), qq = addQuest(state, { name: "Clean the garage", category: "Personal", difficulty: "Hard", date: t, dateType: "day" }, t);
    const xp = state.lifetimeXp, coins = state.spendableXp;
    tab = "today"; render(); await w(30);
    q('[data-action="resched-menu"][data-id="' + qq.id + '"]').click(); await w(30);
    q('[data-action="drop-quest"][data-id="' + qq.id + '"]').click(); await w(40);
    r.gone = !state.quests.some((x) => x.id === qq.id) && !q('.circle[data-id="' + qq.id + '"]');
    r.noXp = state.lifetimeXp === xp && state.spendableXp === coins;
    r.undo = /dropped/.test(document.getElementById("toast").textContent);
    q('#toast [data-action="undo-delete"]').click(); await w(40);
    r.back = state.quests.some((x) => x.id === qq.id && !x.done);
    return r;` });
  allTrue(out);
});

test("Schedule strip: today opens by default, tapping a day shows its quests, arrows page up to 5 weeks ahead", { skip, timeout: 120000 }, async () => {
  const out = await runInBrowser({ accounts: "off", driver: `
    const r = {};
    const f = q('[data-action="welcome-fresh"]'); if (f) f.click(); await w(400); const sk = q('#tour [data-tour="skip"]'); if (sk) sk.click(); closeSheet();
    state.onboard = { hidden: true };
    const t = getToday(), qq = addQuest(state, { name: "Call the dentist", category: "Personal", difficulty: "Easy", date: t, dateType: "day" }, t);
    rescheduleQuest(state, qq.id, addDays(t, 1), t);
    const tomorrow = addDays(t, 1), inWeek = weekDays(t).includes(tomorrow);
    tab = "week"; render(); await w(30);
    r.todayOpensByDefault = !!q('#view .ws-day.picked[data-day="' + t + '"]') && /Today/.test(q("#view .day-view h3").textContent);
    if (!inWeek) { q('[data-action="week-page"][data-dir="1"]').click(); await w(40); }
    q('#view .week-strip [data-action="week-day"][data-day="' + tomorrow + '"]').click(); await w(40);
    const panel = q("#view .day-view");
    r.panel = !!panel && q('#view .week-strip [data-day="' + tomorrow + '"]').getAttribute("aria-pressed") === "true";
    r.showsQuest = /Call the dentist/.test(panel.textContent) && /Tomorrow/.test(panel.textContent);
    // paging: up to SCHEDULE_WEEKS ahead, then the arrow stops; going back resets to this week
    for (let i = 0; i < 8; i++) { const nx = q('[data-action="week-page"][data-dir="1"]'); if (nx.disabled) break; nx.click(); await w(20); }
    r.pagesCapped = weekOffset === SCHEDULE_WEEKS && q('[data-action="week-page"][data-dir="1"]').disabled;
    weekOffset = 0; weekPick = null; render(); await w(20);
    r.backToThisWeek = /This week/.test(q("#view .week-nav").textContent);
    return r;` });
  allTrue(out);
});

test("Reward ideas can be edited and are kept for next time", { skip, timeout: 120000 }, async () => {
  const out = await runInBrowser({ accounts: "off", driver: `
    const r = {}; const sheet = () => document.getElementById("sheetOverlay");
    const f = q('[data-action="welcome-fresh"]'); if (f) f.click(); await w(400); const sk = q('#tour [data-tour="skip"]'); if (sk) sk.click(); closeSheet();
    state.onboard = { hidden: true };
    tab = "shop"; render(); await w(30);
    q('#view [data-action="ideas-edit"]').click(); await w(40);
    r.opens = !sheet().hidden && sheet().querySelectorAll(".idea-row").length === 12;
    sheet().querySelectorAll('[data-action="idea-remove"]').forEach((b, i) => { if (i > 0) b.click(); });
    sheet().querySelector("[data-idea-name]").value = "Pho night"; sheet().querySelector("[data-idea-cost]").value = "180";
    q('#sheetOverlay [data-action="idea-add"]').click(); await w(20);
    const rows = sheet().querySelectorAll(".idea-row"); rows[1].querySelector("[data-idea-name]").value = "Concert <b>"; rows[1].querySelector("[data-idea-cost]").value = "900";
    sheet().querySelector("#ideasForm button.btn:not(.soft)").click(); await w(60);
    r.saved = JSON.stringify(state.rewardIdeas) === JSON.stringify([["Pho night", 180], ["Concert <b>", 900]]);
    r.kept = JSON.parse(localStorage.getItem("dailyquest.v2")).rewardIdeas.length === 2;
    const chips = [...document.querySelectorAll('#view [data-action="reward-idea"]')];
    r.chips = chips.length === 2 && /Concert <b>/.test(chips[1].textContent) && !q("#view .reward-ideas b");
    chips[0].click(); await w(40);
    r.adds = state.rewards.some((x) => x.name === "Pho night" && x.cost === 180);
    return r;` });
  allTrue(out);
});

test("Journal look: handwritten titles, gold stars on phones; reward pictures match the name and can be picked; the map has a short line and a ?", { skip, timeout: 120000 }, async () => {
  const out = await runInBrowser({ accounts: "off", driver: `
    const r = {}; const sheet = () => document.getElementById("sheetOverlay");
    const f = q('[data-action="welcome-sample"]'); if (f) f.click(); await w(400); const sk = q('#tour [data-tour="skip"]'); if (sk) sk.click(); closeSheet();
    tab = "today"; render(); await w(30);
    r.hand = /Caveat|Segoe Print|cursive/.test(getComputedStyle(q("#view .qcard .qname")).fontFamily);
    r.stars = getComputedStyle(q("#view .qmeta .diff .stars")).display !== "none";
    r.autoArt = rewardEmoji("Concert tickets") === "ticket" && rewardEmoji("A massage") === "flower" && rewardEmoji("Restaurant night") === "pancake" && rewardEmoji("Rest day") === "moon";
    tab = "shop"; render(); await w(30);
    const rw = state.rewards[0]; q('#view [data-action="reward-icon"][data-id="' + rw.id + '"]').click(); await w(40);
    r.picker = !sheet().hidden && sheet().querySelectorAll(".icon-opt").length === REWARD_ICONS.length;
    q('#sheetOverlay [data-icon="game"]').click(); await w(40);
    r.picked = state.rewards[0].art === "game" && sheet().hidden;
    tab = "profile"; profileMode = "journey"; render(); await w(60);
    r.mapLine = !!q("#view .map-line") && !!q('#view [data-action="map-how"]');
    q('#view [data-action="map-how"]').click(); await w(40);
    r.mapHow = !sheet().hidden && /every/i.test(sheet().textContent) && /landmark/i.test(sheet().textContent);
    return r;` });
  allTrue(out);
});

test("Shop: idea chips show no price but add the default one; a reward's name and price can be changed; old NYC sample name is tidied", { skip, timeout: 120000 }, async () => {
  const out = await runInBrowser({ accounts: "off", driver: `
    const r = {}; const sheet = () => document.getElementById("sheetOverlay");
    const f = q('[data-action="welcome-fresh"]'); if (f) f.click(); await w(400); const sk = q('#tour [data-tour="skip"]'); if (sk) sk.click(); closeSheet();
    state.onboard = { hidden: true };
    tab = "shop"; render(); await w(30);
    const chip = q('#view [data-action="reward-idea"]');
    r.noPrice = !/\d/.test(chip.textContent);
    const name = chip.dataset.name, cost = Number(chip.dataset.cost); chip.click(); await w(40);
    const rw = state.rewards.find((x) => x.name === name);
    r.defaultCost = !!rw && rw.cost === cost && new RegExp(cost + " coins").test(document.getElementById("toast").textContent);
    q('#view [data-action="reward-edit"][data-id="' + rw.id + '"]').click(); await w(40);
    r.sheet = !sheet().hidden && !!q("#rewardEditForm");
    q("#reName").value = "Concert night"; q("#reCost").value = "777"; q("#rewardEditForm .btn:not(.soft)").click(); await w(60);
    r.edited = rw.name === "Concert night" && rw.cost === 777 && rw.art === "ticket" && sheet().hidden;
    r.tidy = tidyOldSample({ rewards: [{ name: "Fancy NYC brunch" }] }).rewards[0].name === "Fancy brunch";
    return r;` });
  allTrue(out);
});

test("Review cleanup: Trophies with two shelves, records on Journey, gear lives in Profile → Hero, no boss strip on Today, one later-this-week line, Look & sound panel", { skip, timeout: 120000 }, async () => {
  const out = await runInBrowser({ accounts: "off", driver: `
    const r = {};
    const b = q('[data-action="welcome-sample"]'); if (b) b.click();
    await until(() => !!q('#tour [data-tour="skip"]')); q('#tour [data-tour="skip"]').click(); closeSheet();   // wait for the tour, then skip it
    tab = "today"; render(); await w(30);
    r.noBossOnToday = !q("#view .boss-strip");
    r.oneLaterLine = document.querySelectorAll("#view .later-link").length === 1 && /Later: .*→ Schedule/.test(q("#view .later-link").textContent);
    tab = "shop"; render(); await w(30);
    r.shopNoGear = !q('#view [data-action="buy-gear"]') && !q('#view [data-action="equip-gear"]') && !!q('#view [data-action="buy-shield"], #view .item');
    q('#view [data-action="goto-dress"]').click(); await w(40);
    r.dressUp = tab === "profile" && profileMode === "hero" && !!q('#dressUp [data-action="buy-gear"], #dressUp [data-action="equip-gear"]');
    profileMode = "journey"; render(); await w(30);
    const shelves = [...document.querySelectorAll("#view .shelf-h")].map((h) => h.textContent);
    r.trophies = shelves.length === 2 && /Level badges/.test(shelves[0]) && /Deeds/.test(shelves[1]) && !!q('#view [data-action="badge-info"]') && !!q('#view [data-action="ach-info"]');
    r.recordsOnJourney = [...document.querySelectorAll("#view h3")].some((h) => /Your records/.test(h.textContent)) && !!q("#view .stats, #view .stats-empty");
    profileMode = "hero"; render(); await w(30);
    r.heroSheet = !!q("#view .avatars") && !!q("#view .hero-stats") && !!q("#dressUp") && !q("#view .stats");
    profileMode = "settings"; render(); await w(30);
    r.lookSound = [...document.querySelectorAll("#view h3")].some((h) => /Look & sound/.test(h.textContent)) && !!q("#themeSelect") && !!q('[data-setting="sound"]');
    return r;` });
  allTrue(out);
});

test("Voice typing: the mic fills the quest box with what was heard and the normal preview reads it; no mic without speech support", { skip, timeout: 120000 }, async () => {
  const out = await runInBrowser({ accounts: "off", driver: `
    const r = {};
    const f = q('[data-action="welcome-fresh"]'); if (f) f.click(); await w(400); const sk = q('#tour [data-tour="skip"]'); if (sk) sk.click(); closeSheet();
    delete window.SpeechRecognition; delete window.webkitSpeechRecognition; q("#micBtn").hidden = true; setupMic();
    r.hiddenWithoutSupport = q("#micBtn").hidden;
    let last = null;
    window.SpeechRecognition = class { start() { last = this; } stop() { this.onend && this.onend(); } };
    setupMic();
    r.shown = !q("#micBtn").hidden;
    q("#micBtn").click(); await w(20);
    r.listening = q("#micBtn").classList.contains("on") && q("#micBtn").getAttribute("aria-pressed") === "true";
    last.onresult({ results: [[{ transcript: "call mom tomorrow at 5pm" }]] }); last.onend(); await w(40);
    r.filled = q("#captureInput").value === "call mom tomorrow at 5pm";
    r.previewRead = !q("#preview").hidden && currentEntry().date === addDays(getToday(), 1) && currentEntry().time === "17:00";
    r.stopped = !q("#micBtn").classList.contains("on");
    return r;` });
  allTrue(out);
});

const FAKE_ASSISTANT = `
window.__db = { inbox: [{ id: 1, text: "call the dentist tomorrow 3pm" }, { id: 2, text: "learn a song" }], deleted: [], rpcs: [] };
localStorage.setItem("dailyquest.tour", "seen:" + Date.now());
window.supabase = { createClient() {
  let cb = null; const session = { user: { id: "u1", email: "me@example.com", app_metadata: { provider: "email" } } };
  setTimeout(() => cb && cb("INITIAL_SESSION", session), 0);
  const ok = (d) => Promise.resolve(Object.assign({ error: null }, d || {}));
  return {
    auth: { onAuthStateChange(f) { cb = f; return { data: { subscription: { unsubscribe() {} } } }; }, signOut() { setTimeout(() => cb("SIGNED_OUT", null), 0); return ok(); } },
    from(t) { return {
      select() { const q = { eq() { return { maybeSingle() { return ok({ data: null }); } }; }, order() { return { limit() { return ok({ data: t === "quest_inbox" ? __db.inbox.slice() : [] }); } }; } }; return q; },
      upsert(row) { return { select() { return { single() { return ok({ data: { updated_at: row.updated_at } }); } }; } }; },
      delete() { return { in(col, ids) { __db.deleted.push(...ids); __db.inbox = __db.inbox.filter((r) => !ids.includes(r.id)); return ok(); } }; },
    }; },
    rpc(name) { __db.rpcs.push(name);
      if (name === "assistant_link_status") return ok({ data: __db.linked ? [{ created_at: new Date().toISOString(), last_used: null }] : [] });
      if (name === "create_assistant_link") { __db.linked = true; return ok({ data: "ab".repeat(32) }); }
      if (name === "revoke_assistant_link") { __db.linked = false; return ok({ data: null }); }
      return ok({ data: [] }); },
  };
} };`;

test("Assistant (MCP): inbox quests are read by the app's own parser, added once with Undo, and the Settings link can be made and turned off", { skip, timeout: 120000 }, async () => {
  const out = await runInBrowser({ accounts: "fake", fake: FAKE_ASSISTANT, driver: `
    const r = {};
    const toastText = () => (q("#toast") && !q("#toast").hidden) ? q("#toast").textContent : "";
    r.picked = await until(() => state.quests.some((x) => x.name.toLowerCase().includes("dentist")) && __db.deleted.length === 2);
    const dentist = state.quests.find((x) => x.name.toLowerCase().includes("dentist")), song = state.quests.find((x) => /song/i.test(x.name));
    r.parsedDate = dentist.day === addDays(getToday(), 1) && dentist.time === "15:00";
    r.anytime = !!song && song.anytime === true;
    r.toasted = /assistant added 2 quests/i.test(toastText());
    const n = state.quests.length;
    __db.inbox = [{ id: 1, text: "call the dentist tomorrow 3pm" }];   // a failed clear: the same row comes back
    await pullInbox();
    r.notTwice = state.quests.length === n;
    __db.inbox = [{ id: 3, text: "buy milk" }]; await pullInbox();
    q('[data-action="undo-inbox"]').click(); await w(30);
    r.undone = !state.quests.some((x) => /milk/i.test(x.name)) && state.quests.length === n;
    tab = "profile"; profileMode = "settings"; render();
    r.panel = await until(() => !!(q("#assistantPanel") && q('[data-action="assist-create"]')));
    q('[data-action="assist-create"]').click();
    r.linkShown = await until(() => q("#assistantUrl") && q("#assistantUrl").value.endsWith("/functions/v1/mcp/" + "ab".repeat(32)));
    r.notSaved = !JSON.stringify(state).includes("abab".repeat(8)) && !JSON.stringify(localStorage).includes("abab".repeat(8));
    closeSheet(); await w(30);
    r.connected = /Connected/.test(q("#assistantPanel").textContent);
    q('[data-action="assist-off"]').click();
    r.off = await until(() => __db.rpcs.includes("revoke_assistant_link") && q('#assistantPanel [data-action="assist-create"]') && !/Connected/.test(q("#assistantPanel").textContent));
    return r;` });
  allTrue(out);
});

test("Experiments: PostHog flags switch the welcome order, checklist, mic and reward ideas; missing or broken PostHog means today's app", { skip, timeout: 120000 }, async () => {
  const out = await runInBrowser({ accounts: "fake", fake: FAKE_SIGNED_OUT, driver: `
    const r = {};
    const real = window.posthog;
    const asked = [];
    const flags = (on) => { window.posthog = { getFeatureFlag(k) { asked.push(k); return on.includes(k) ? "test" : "control"; }, capture() {}, onFeatureFlags() {}, identify() {}, reset() {} }; };
    window.SpeechRecognition = class { start() {} stop() {} };
    await until(() => account.status === "out");
    flags([]); openWelcome();
    r.controlWelcome = q('#welcomeSheet .wl-main .wl-primary').dataset.action === "welcome-signup";
    flags(["welcome-sample-first"]); openWelcome();
    r.testWelcome = q('#welcomeSheet .wl-main .wl-primary').dataset.action === "welcome-sample" && !!q('#welcomeSheet [data-action="auth-open"]') && !!q('#welcomeSheet [data-action="welcome-fresh"]');
    closeSheet();
    window.posthog = { getFeatureFlag() { throw new Error("blocked"); } };
    r.brokenIsControl = variant("welcome-sample-first") === "control";
    delete window.posthog;
    r.missingIsControl = variant("mic-hidden") === "control";
    flags([]); setupMic(); r.micShown = !q("#micBtn").hidden;
    flags(["mic-hidden"]); setupMic(); r.micHidden = q("#micBtn").hidden && !q(".compose").classList.contains("has-mic");
    flags([]); tab = "shop"; render(); r.ideasShown = !!q(".reward-ideas");
    flags(["reward-ideas-hidden"]); render(); r.ideasHidden = !q(".reward-ideas") && !!q("#rewardForm");
    state.sample = false; state.quests.push({ id: 900, name: "x", day: getToday(), category: "Personal", difficulty: "Easy", xp: 10 });
    flags([]); tab = "today"; render(); r.checklistShown = !!checklistCard();
    asked.length = 0;
    flags(["checklist-hidden"]); r.checklistHidden = checklistCard() === "";
    window.posthog = real;
    return r;` });
  allTrue(out);
});

test("Experiments (Dec 5): short tour, example chips, starter rewards, XP on cards, Move all at 1 overdue, friend step early", { skip, timeout: 120000 }, async () => {
  const out = await runInBrowser({ accounts: "fake", fake: FAKE_SIGNED_OUT, driver: `
    const r = {}; const real = window.posthog;
    const flags = (on) => { window.posthog = { getFeatureFlag(k) { return on.includes(k) ? "test" : "control"; }, capture() {}, onFeatureFlags() {}, identify() {}, reset() {} }; };
    await until(() => account.status === "out");
    flags([]); r.longTour = tourSteps().length === 9;
    flags(["tour-short"]); r.shortTour = tourSteps().length === 3 && /Add/.test(tourSteps()[0].body) && /Show me around again/.test(tourSteps()[1].body) && tourSteps()[2].account === true;
    flags([]); r.starterRewards = starterState(variant("starter-rewards-off") !== "test").rewards.length === 3;
    flags(["starter-rewards-off"]); r.noStarterRewards = starterState(variant("starter-rewards-off") !== "test").rewards.length === 0;
    state = starterState(); state.onboard = { hidden: true }; tab = "today";
    flags([]); render(); r.examplesShown = !!q("#view .examples");
    flags(["examples-hidden"]); render(); r.examplesHidden = !q("#view .examples");
    const t = getToday();
    const late = addQuest(state, { name: "Late one", category: "Personal", difficulty: "Medium", date: t, dateType: "due" }, t); late.dueDate = addDays(t, -2);
    flags([]); render();
    r.xpShownByDefault = /\\+25 XP/.test(q("#view .qcard .reward").textContent);
    r.noMoveAllAtOne = !q("#view .overdue-bar");
    flags(["xp-hidden", "move-all-one"]); render();
    r.xpHidden = !/XP/.test(q("#view .qcard .reward").textContent) && !!q("#view .qcard .reward .xp-stars");
    r.moveItAtOne = !!q("#view .overdue-bar") && /Move it to tomorrow/.test(q("#view .overdue-bar").textContent) && q("#view .overdue-bar span").textContent === "1 overdue quest";
    r.normalOrder = onboardSteps(state, 0, false, false).map((s) => s.id).join() === "quests,calendar,reward,friend,install";
    r.friendSecond = onboardSteps(state, 0, false, true).map((s) => s.id).join() === "quests,friend,calendar,reward,install";
    window.posthog = real;
    return r;` });
  allTrue(out);
});

test("Anytime: a No date quest gets its own Anytime group on Today; giving it a day makes it a dated quest", { skip, timeout: 120000 }, async () => {
  const out = await runInBrowser({ accounts: "off", driver: `
    const r = {};
    const f = q('[data-action="welcome-fresh"]'); if (f) f.click(); await w(400); const sk = q('#tour [data-tour="skip"]'); if (sk) sk.click(); closeSheet();
    state.onboard = { hidden: true };
    const t = getToday();
    const dated = addQuest(state, { name: "Send the report", category: "Class", difficulty: "Medium", date: t, dateType: "day" }, t);
    const whenever = addQuest(state, { name: "Learn a song", category: "Personal", difficulty: "Easy", date: t, dateType: "none" }, t);
    tab = "today"; render(); await w(30);
    const head = [...document.querySelectorAll("#view h3.today-sub")].find((h) => /Anytime/.test(h.textContent));
    const cardOf = (id) => q('#view .qcard [data-id="' + id + '"]') && q('#view .qcard [data-id="' + id + '"]').closest(".qcard");
    r.flagged = whenever.anytime === true && !dated.anytime;
    r.ownGroup = !!head && !!(head.compareDocumentPosition(cardOf(whenever.id)) & Node.DOCUMENT_POSITION_FOLLOWING) && !!(cardOf(dated.id).compareDocumentPosition(head) & Node.DOCUMENT_POSITION_FOLLOWING);
    rescheduleQuest(state, whenever.id, addDays(t, 1), t);
    r.datedNow = !whenever.anytime;
    return r;` });
  allTrue(out);
});

test("Badges: earned ones plus the next show first; Show all opens the rest; the header shows at most 4", { skip, timeout: 120000 }, async () => {
  const out = await runInBrowser({ accounts: "off", driver: `
    const r = {};
    const f = q('[data-action="welcome-fresh"]'); if (f) f.click(); await w(400); const sk = q('#tour [data-tour="skip"]'); if (sk) sk.click(); closeSheet();
    state.onboard = { hidden: true }; state.lifetimeXp = levelStart(11);
    tab = "profile"; profileMode = "journey"; render(); await w(40);
    const earned = BADGES.filter((b) => b.level <= 11).length;
    const panelBadges = () => [...document.querySelectorAll('#view [data-action="badge-info"]')].filter((b) => !b.closest(".hud-badges"));
    r.folded = panelBadges().length === Math.min(5, earned + 1) && panelBadges().some((b) => b.classList.contains("locked")) && !!q('#view [data-action="badges-all"]');
    q('#view [data-action="badges-all"]').click(); await w(40);
    r.all = panelBadges().length === BADGES.length;
    r.hud = document.querySelectorAll("#hudBadges .hud-badge").length === 4;
    return r;` });
  allTrue(out);
});

test("Fewer taps: one quest that levels up and earns an achievement shows ONE card; a lone achievement is a toast; a corrected category is remembered", { skip, timeout: 120000 }, async () => {
  const out = await runInBrowser({ accounts: "off", driver: `
    const r = {}; const mo = () => document.getElementById("momentOverlay");
    const f = q('[data-action="welcome-fresh"]'); if (f) f.click(); await w(400); const sk = q('#tour [data-tour="skip"]'); if (sk) sk.click(); closeSheet();
    state.onboard = { hidden: true };
    r.stocked = state.rewards.length === 3;
    // first quest ever + a level-up: one card that also lists the First Quest achievement
    state.lifetimeXp = 95; const t = getToday();
    const a = addQuest(state, { name: "Big one", category: "Class", difficulty: "Medium", date: t, dateType: "day" }, t);
    tab = "today"; render(); await w(30); q('.circle[data-id="' + a.id + '"]').click();
    r.oneCard = await until(() => !mo().hidden && /Level 2!/.test(mo().textContent));
    r.listsAchievement = /Deed done: First Quest/.test(mo().textContent);
    q('#momentOverlay [data-action="moment-next"]').click(); await w(60);
    r.noSecondCard = mo().hidden;
    // correct a guessed category in the preview, add it, then type it again
    const i = q("#captureInput"); i.value = "renew passport"; i.dispatchEvent(new Event("input", { bubbles: true })); await w(60);
    pvOverrides.category = "Class"; q("#captureForm .addbtn").click(); await w(80);
    i.value = "renew passport friday"; i.dispatchEvent(new Event("input", { bubbles: true })); await w(60);
    r.remembered = currentEntry().category === "Class";
    return r;` });
  allTrue(out);
});

test("Dec 3 critique fixes: no repeats (move menu, Week, Shop), numbers in headings, sidebar boss + landmark, stars under XP", { skip, timeout: 120000 }, async () => {
  const out = await runInBrowser({ accounts: "off", driver: `
    const r = {};
    const s = q('[data-action="welcome-sample"]'); if (s) s.click(); await w(400); const sk = q('#tour [data-tour="skip"]'); if (sk) sk.click(); closeSheet();
    state.onboard = { hidden: true }; const t = getToday();
    // move menu: no "Today" for a quest already on today
    const qt = state.quests.find((x) => !x.done && x.day === t); reschedFor = qt.id; tab = "today"; render(); await w(30);
    r.noTodayOption = !q('.resched-row [data-when="today"]') && !!q('.resched-row [data-when="tomorrow"]'); reschedFor = null;
    r.starsUnderXp = !!q('#view .qcard .reward .xp-stars');
    // Week: each quest shows once; tomorrow opens by default, the boss sits near the top, "Later" is only after Sunday
    const later = addQuest(state, { name: "Later thing", category: "Personal", difficulty: "Easy", date: addDays(t, 2), dateType: "day" }, t);
    const far = addQuest(state, { name: "Far thing", category: "Personal", difficulty: "Easy", date: addDays(t, 20), dateType: "day" }, t);
    tab = "week"; weekPick = addDays(t, 2); render(); await w(30);
    r.weekNoRepeat = [...document.querySelectorAll('#view .qcard')].filter((c) => c.textContent.includes("Later thing")).length === (weekDays(t).includes(addDays(t, 2)) ? 1 : 0);
    const veryFar = addQuest(state, { name: "Very far thing", category: "Personal", difficulty: "Easy", date: addDays(t, 60), dateType: "day" }, t); render(); await w(20);
    r.farInLater = !!q("#view details.further") && /Very far thing/.test(q("#view details.further").textContent) && !/Far thing/.test(q("#view .page").textContent.replace(/Very far thing/g, ""));
    r.noComingUp = ![...document.querySelectorAll('#view h3')].some((h) => /Coming up/.test(h.textContent));
    weekPick = null; render(); await w(30);
    r.todayOpen = !!q('#view .ws-day.picked[data-day="' + t + '"]');
    const boss = q('#view .boss-card, #view .lf-badge[data-feature="boss"]'), goalsH = [...document.querySelectorAll('#view h3')].find((h) => /Weekly goals/.test(h.textContent));
    r.bossHigh = !!boss && (!goalsH || !!(boss.compareDocumentPosition(goalsH) & Node.DOCUMENT_POSITION_FOLLOWING));
    // Shop: the closest treasure is one tile, not a banner + tile
    state.spendableXp = 0; tab = "shop"; render(); await w(30);
    r.oneClosest = document.querySelectorAll('#view .item.closest .closest-tag').length === 1 && !q('.treasure-next');
    // numbers in headings use the sans/pixel face
    state.lifetimeXp = levelStart(4); tab = "profile"; profileMode = "journey"; render(); await w(30);
    r.achCount = [...document.querySelectorAll('#view .shelf-h')].some((h) => /Deeds/.test(h.textContent) && h.querySelector('.h-count'));
    r.noSidebarExtras = !q('#sideExtra') && !q('.boss-strip');
    return r;` });
  allTrue(out);
});

test("Dec 3 open items: cold flame, Wear it now, drawn pencil, empty stats line, bold time, achievements fold", { skip, timeout: 120000 }, async () => {
  const out = await runInBrowser({ accounts: "off", driver: `
    const r = {};
    const f = q('[data-action="welcome-fresh"]'); if (f) f.click(); await w(400); const sk = q('#tour [data-tour="skip"]'); if (sk) sk.click(); closeSheet();
    state.onboard = { hidden: true }; render(); await w(50);
    r.coldFlame = q("#streakLine").classList.contains("cold");
    tab = "shop"; render(); await w(30);
    r.pencil = !!q("#view .pe-pen svg") && !/✎/.test(q("#view").textContent);
    tab = "profile"; profileMode = "journey"; render(); await w(30);
    r.emptyStats = !!q("#view .stats-empty") && !q("#view .stats");
    r.achFold = document.querySelectorAll('#view [data-action="ach-info"]').length === 2 && !!q('#view [data-action="achs-all"]');
    q('#view [data-action="achs-all"]').click(); await w(30);
    r.achAll = document.querySelectorAll('#view [data-action="ach-info"]').length === ACHIEVEMENTS.length;
    tab = "today"; state.quests.push({ id: 900, name: "Standup", category: "Class", difficulty: "Easy", day: getToday(), time: "15:00", done: false });
    state.lifetimeXp = levelStart(6) - 5; state.landmarksClaimed = [5, 10, 15, 20, 25, 30, 35]; render(); await w(30);
    r.boldTime = !!q("#view .qmeta .pill.when");
    q('.circle[data-action="complete"]').click();
    r.levelCard = await until(() => !document.getElementById("momentOverlay").hidden);
    const wear = q('#momentOverlay [data-action="pick-avatar"]');
    r.wearButton = !!wear && !/Pick it in Profile/.test(q("#momentOverlay").textContent);
    wear.click(); await w(30);
    r.worn = state.avatar === wear.dataset.avatar && /Now wearing/.test(q("#momentOverlay").textContent) && !document.getElementById("momentOverlay").hidden;
    r.warmFlame = !q("#streakLine").classList.contains("cold");
    return r;` });
  allTrue(out);
});

test("Schedule: the picked day shows calendar events on the hour line; calendars sit at the bottom", { skip, timeout: 120000 }, async () => {
  const out = await runInBrowser({ accounts: "off", driver: `
    const r = {};
    const f = q('[data-action="welcome-fresh"]'); if (f) f.click(); await w(400); const sk = q('#tour [data-tour="skip"]'); if (sk) sk.click(); closeSheet();
    state.events = [{ id: 1, title: "Standup", date: getToday(), start: "09:00", end: "09:15", source: "ics" }]; tab = "week"; render(); await w(30);
    r.dayShowsEvent = /Standup/.test(q("#view .day-view").textContent) && !!q("#view .day-view .tl-row");
    const cal = q("#view #calendars"), day = q("#view .day-view");
    r.calendarsBelowDay = !!cal && !!(day.compareDocumentPosition(cal) & Node.DOCUMENT_POSITION_FOLLOWING) && /Imported file/.test(cal.textContent);
    q("#calendars [data-action='cal-toggle']").click(); await w(30);
    r.opens = !!q("#calendars [data-action='import-ics']") && !!q("#calendars [data-action='clear-events']");
    return r;` });
  allTrue(out);
});

test("Guests (signed out, sealed Profile) can still replay the tour and send feedback", { skip, timeout: 120000 }, async () => {
  const out = await runInBrowser({ accounts: "fake", fake: FAKE_SIGNED_OUT, driver: `
    const r = {};
    r.signedOut = await until(() => account.status === "out");
    closeSheet(); tab = "profile"; render(); await w(50);
    r.sealed = !!q("#view .sealed");
    r.tourLink = !!q('#view [data-action="tour-start"]') && !!q('#view [data-action="feedback-open"]');
    return r;` });
  allTrue(out);
});

test("Swipe right moves a quest to tomorrow, left deletes it with Undo; picking a date waits for Move", { skip, timeout: 120000 }, async () => {
  const out = await runInBrowser({ accounts: "off", driver: `
    const r = {};
    const f = q('[data-action="welcome-fresh"]'); if (f) f.click(); await w(400); const sk = q('#tour [data-tour="skip"]'); if (sk) sk.click(); closeSheet();
    state.onboard = { hidden: true };
    state.quests.push({ id: 501, name: "Swipe me right", category: "Personal", difficulty: "Easy", day: getToday(), done: false },
      { id: 502, name: "Swipe me left", category: "Personal", difficulty: "Easy", day: getToday(), done: false },
      { id: 503, name: "Pick a date", category: "Personal", difficulty: "Easy", day: getToday(), done: false });
    render(); await w(50);
    const drag = async (id, dist) => {
      const card = q('.qcard[data-id="' + id + '"]'), b = card.getBoundingClientRect(), x = b.left + b.width / 2, y = b.top + 20;
      const ev = (type, cx) => card.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 7, pointerType: "touch", clientX: cx, clientY: y }));
      ev("pointerdown", x); for (let i = 1; i <= 8; i++) { ev("pointermove", x + dist * b.width * i / 8); await w(5); } ev("pointerup", x + dist * b.width);
      await w(500);
    };
    await drag(501, 0.5);
    r.rightTomorrow = state.quests.find((x) => x.id === 501).day === addDays(getToday(), 1);
    await drag(502, -0.3);
    r.shortLeftKeeps = !!state.quests.find((x) => x.id === 502);
    await drag(502, -0.6);
    r.leftDeletes = !state.quests.find((x) => x.id === 502) && /Quest deleted/.test(q("#toast").textContent);
    q('#toast [data-action="undo-delete"]').click(); await w(50);
    r.undoBack = !!state.quests.find((x) => x.id === 502);
    r.noRoutineSwipe = !q('.qcard[data-swipe="goal"]');
    reschedFor = 503; render(); await w(30);
    const input = q('[data-resched-date="503"]'), go = q('[data-action="resched-pick"][data-id="503"]');
    input.value = getToday(); input.dispatchEvent(new Event("change", { bubbles: true })); await w(30);
    r.prefillIgnored = state.quests.find((x) => x.id === 503).day === getToday() && go.disabled;
    const later = addDays(getToday(), 5);
    input.value = later; input.dispatchEvent(new Event("change", { bubbles: true })); await w(30);
    r.moveReady = !go.disabled && /Move to/.test(go.textContent) && state.quests.find((x) => x.id === 503).day === getToday();
    go.click(); await w(50);
    r.moved = state.quests.find((x) => x.id === 503).day === later;
    return r;` });
  allTrue(out);
});

test("Routines: swipe right skips today (with Undo), swipe left deletes (with Undo); weekly goals only swipe left", { skip, timeout: 120000 }, async () => {
  const out = await runInBrowser({ accounts: "off", driver: `
    const r = {};
    const f = q('[data-action="welcome-fresh"]'); if (f) f.click(); await w(400); const sk = q('#tour [data-tour="skip"]'); if (sk) sk.click(); closeSheet();
    state.onboard = { hidden: true };
    state.goals.push({ id: 601, name: "Stretch", category: "Personal", difficulty: "Easy", days: [0, 1, 2, 3, 4, 5, 6], log: [] },
      { id: 602, name: "Read", category: "Class", difficulty: "Easy", target: 3, log: [] });
    render(); await w(50);
    const drag = async (sel, dist) => {
      const card = q(sel); if (!card) return false; const b = card.getBoundingClientRect(), x = b.left + b.width / 2, y = b.top + 20;
      const ev = (type, cx) => card.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 9, pointerType: "touch", clientX: cx, clientY: y }));
      ev("pointerdown", x); for (let i = 1; i <= 8; i++) { ev("pointermove", x + dist * b.width * i / 8); await w(5); } ev("pointerup", x + dist * b.width);
      await w(500); return true;
    };
    const g = () => state.goals.find((x) => x.id === 601);
    r.routineCard = !!q('.qcard[data-id="601"][data-what="routine"][data-skip]');
    await drag('.qcard[data-id="601"]', 0.5);
    r.skipped = (g().skipped || []).includes(getToday()) && !routineDue(g(), getToday()) && /Skipped for today/.test(q("#toast").textContent);
    q('#toast [data-action="undo-skip"]').click(); await w(50);
    r.unskipped = routineDue(g(), getToday());
    render(); await w(30);
    await drag('.qcard[data-id="601"]', -0.6);
    r.deleted = !g() && /Routine deleted/.test(q("#toast").textContent);
    q('#toast [data-action="undo-delete"]').click(); await w(50);
    r.back = !!g();
    tab = "week"; render(); await w(50);
    const before = state.goals.length;
    await drag('.qcard[data-id="602"]', 0.6);
    r.goalNoRight = state.goals.length === before && !(state.goals.find((x) => x.id === 602).skipped);
    await drag('.qcard[data-id="602"]', -0.6);
    r.goalDeleted = !state.goals.find((x) => x.id === 602) && /Goal deleted/.test(q("#toast").textContent);
    return r;` });
  allTrue(out);
});


test("Done, not more: Anytime quests never block a cleared day; any cleared day gets the full celebration with the streak", { skip, timeout: 120000 }, async () => {
  const out = await runInBrowser({ accounts: "off", driver: `
    const r = {}; const mo = () => document.getElementById("momentOverlay");
    const f = q('[data-action="welcome-fresh"]'); if (f) f.click(); await w(400); const sk = q('#tour [data-tour="skip"]'); if (sk) sk.click(); closeSheet();
    const t = getToday();
    state.onboard = { hidden: true }; state.installAsked = true; state.quests = []; state.goals = [];
    Object.assign(state, { streak: 4, streakDay: addDays(t, -1) });
    const due = addQuest(state, { name: "Send the report", category: "Class", difficulty: "Easy", date: t, dateType: "day" }, t);
    addQuest(state, { name: "Plan a trip", category: "Personal", difficulty: "Easy", date: t, dateType: "none" }, t);
    addQuest(state, { name: "Read a book", category: "Personal", difficulty: "Easy", date: t, dateType: "none" }, t);
    tab = "today"; render(); await w(30);
    r.headingCountsDueOnly = q("#view .board-head").textContent.includes("Today's Quests (1)");
    r.anytimeCounted = q("#view .today-sub").textContent.includes("Anytime (2)");
    q('.circle[data-id="' + due.id + '"]').click();
    r.fullCardForOneQuest = await until(() => !mo().hidden && /Day cleared/.test(mo().textContent));    r.cardShowsStreak = /5 days kept up/.test(mo().textContent) && /Anytime quests can wait/.test(mo().textContent);
    while (!mo().hidden) { q('#momentOverlay [data-action="moment-next"]').click(); await w(30); }
    r.streakInHeader = /5/.test(document.getElementById("streakLine").textContent);
    r.anytimeStillListed = document.querySelectorAll("#view .qcard").length >= 2;
    return r;` });
  allTrue(out);
});
