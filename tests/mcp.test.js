// The DailyQuest MCP server (supabase/functions/mcp): tools, input checks, JSON-RPC handling, and the
// database file's safety rules. The server's database work is replaced by fake `deps`, so nothing is sent anywhere.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { ROOT, importFunctionFile } = require("./helpers");

const SECRET = "a".repeat(32) + "0123456789abcdef0123456789abcdef";
function fakeDeps(result = "ok") {
  const calls = [];
  return { calls, addQuests: async (texts) => { calls.push(texts); return result; }, listToday: async () => ({ date: "2026-12-04", items: [{ name: "Send the report", time: "5:00 PM", overdue: false }, { name: "Pay rent", time: null, overdue: true }], waiting: ["call mom"] }) };
}

test("mcp: the private link's secret is read from the URL path or a Bearer header, and nothing else counts", async () => {
  const r = await importFunctionFile("mcp/rules.ts");
  assert.equal(r.readToken("/functions/v1/mcp/" + SECRET, null), SECRET);
  assert.equal(r.readToken("/mcp", "Bearer " + SECRET), SECRET);
  assert.equal(r.readToken("/mcp/" + SECRET.toUpperCase(), null), null, "hex is lowercase only");
  assert.equal(r.readToken("/mcp/short", "Bearer nope"), null);
  assert.equal(r.readToken("/mcp/" + SECRET + "x", null), null);
});

test("mcp: quest text is trimmed, control characters dropped, 1-300 characters", async () => {
  const r = await importFunctionFile("mcp/rules.ts");
  assert.equal(r.cleanText("  call   mom\ntomorrow\u0007 "), "call mom tomorrow");
  assert.equal(r.cleanText(""), null);
  assert.equal(r.cleanText("   "), null);
  assert.equal(r.cleanText(42), null);
  assert.equal(r.cleanText("x".repeat(301)), null);
  assert.equal(r.cleanText("x".repeat(300)).length, 300);
});

test("mcp: initialize, tools/list, ping and notifications follow JSON-RPC; unknown methods are refused", async () => {
  const r = await importFunctionFile("mcp/rules.ts");
  const deps = fakeDeps();
  const init = await r.handleMessage({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26" } }, deps);
  assert.equal(init.result.protocolVersion, "2025-03-26");
  assert.equal(init.result.serverInfo.name, "dailyquest");
  assert.ok(init.result.capabilities.tools);
  const odd = await r.handleMessage({ jsonrpc: "2.0", id: 2, method: "initialize", params: { protocolVersion: "1999-01-01" } }, deps);
  assert.equal(odd.result.protocolVersion, r.PROTOCOL_VERSIONS[0]);
  assert.equal(await r.handleMessage({ jsonrpc: "2.0", method: "notifications/initialized" }, deps), null);
  assert.deepEqual((await r.handleMessage({ jsonrpc: "2.0", id: 3, method: "ping" }, deps)).result, {});
  const list = await r.handleMessage({ jsonrpc: "2.0", id: 4, method: "tools/list" }, deps);
  assert.deepEqual(list.result.tools.map((t) => t.name), ["add_quest", "add_quests", "list_today"]);
  assert.equal(list.result.tools.find((t) => t.name === "list_today").annotations.readOnlyHint, true);
  assert.ok(list.result.tools.every((t) => !/delete|remove/i.test(t.name)), "add-only: no delete tool");
  assert.equal((await r.handleMessage({ jsonrpc: "2.0", id: 5, method: "resources/list" }, deps)).error.code, -32601);
  assert.equal((await r.handleMessage({ id: 6, method: "ping" }, deps)).error.code, -32600);
});

test("mcp: add_quest and add_quests send cleaned text to the inbox; bad input, limits and unknown tools give a friendly error", async () => {
  const r = await importFunctionFile("mcp/rules.ts");
  const call = (deps, name, args) => r.handleMessage({ jsonrpc: "2.0", id: 9, method: "tools/call", params: { name, arguments: args } }, deps);
  let deps = fakeDeps();
  let res = (await call(deps, "add_quest", { text: " call the dentist friday 3pm " })).result;
  assert.equal(res.isError, false);
  assert.deepEqual(deps.calls, [["call the dentist friday 3pm"]]);
  assert.match(res.content[0].text, /next time the app opens/);
  res = (await call(deps, "add_quests", { items: ["pay rent on the 1st", "gym 3 times a week"] })).result;
  assert.deepEqual(deps.calls[1], ["pay rent on the 1st", "gym 3 times a week"]);
  assert.match(res.content[0].text, /Added 2 quests/);
  deps = fakeDeps();
  assert.equal((await call(deps, "add_quest", { text: "" })).result.isError, true);
  assert.equal((await call(deps, "add_quests", { items: Array(16).fill("x") })).result.isError, true);
  assert.equal((await call(deps, "add_quests", { items: ["ok", ""] })).result.isError, true, "one bad item refuses the batch");
  assert.equal(deps.calls.length, 0, "nothing was sent for bad input");
  assert.match((await call(fakeDeps("limit"), "add_quest", { text: "x" })).result.content[0].text, /limit for today/);
  assert.match((await call(fakeDeps("full"), "add_quest", { text: "x" })).result.content[0].text, /open DailyQuest/);
  assert.equal((await call(deps, "delete_quest", { id: 1 })).result.isError, true);
});

test("mcp: list_today reads back today's open quests, overdue marks and quests still waiting in the inbox", async () => {
  const r = await importFunctionFile("mcp/rules.ts");
  const res = (await r.handleMessage({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "list_today", arguments: {} } }, fakeDeps())).result;
  const text = res.content[0].text;
  assert.match(text, /Today \(2026-12-04\), 2 open/);
  assert.match(text, /Send the report at 5:00 PM/);
  assert.match(text, /Pay rent \(overdue\)/);
  assert.match(text, /call mom/);
});

test("mcp: the function's copy of the today-list rules matches send-reminders exactly", () => {
  const a = fs.readFileSync(path.join(ROOT, "supabase/functions/mcp/reminders.ts"), "utf8");
  const b = fs.readFileSync(path.join(ROOT, "supabase/functions/send-reminders/reminders.ts"), "utf8");
  assert.equal(a, b, "copy send-reminders/reminders.ts into mcp/ after changing it");
});

test("mcp: a batch of add calls runs one at a time, so it can't slip past the daily limit together", async () => {
  const r = await importFunctionFile("mcp/rules.ts");
  let used = 0;
  const tick = () => new Promise((res) => setTimeout(res, 1));
  const deps = { addQuests: async (texts) => { const seen = used; await tick(); if (seen + texts.length > r.DAILY_LIMIT) return "limit"; await tick(); used = seen + texts.length; return "ok"; }, listToday: async () => ({ date: "x", items: [], waiting: [] }) };
  const call = (id) => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name: "add_quests", arguments: { items: Array.from({ length: 15 }, (_, i) => "quest " + i) } } });
  const out = await r.handleBody(Array.from({ length: 20 }, (_, i) => call(i + 1)), deps);
  assert.equal(out.length, 20);
  assert.ok(used <= r.DAILY_LIMIT, "added " + used + " in one request");
  assert.equal(out.filter((m) => m.result.isError).length, 16, "4 batches of 15 fit, the other 16 are refused");
  assert.equal((await r.handleBody({ jsonrpc: "2.0", id: 9, method: "ping" }, deps)).id, 9, "a single message still works");
});

test("mcp: assistant.sql turns RLS on, gives players no direct access to links, stores only a hash, and never logs quest text", () => {
  const sql = fs.readFileSync(path.join(ROOT, "supabase/assistant.sql"), "utf8");
  for (const t of ["assistant_links", "quest_inbox"]) {
    assert.match(sql, new RegExp(`alter table public\\.${t} enable row level security`));
    assert.match(sql, new RegExp(`revoke all on table public\\.${t} from anon, authenticated`));
  }
  assert.doesNotMatch(sql, /grant [^;]*on table public\.assistant_links to authenticated/, "players never read link rows directly");
  assert.match(sql, /grant select, delete on table public\.quest_inbox to authenticated/);
  assert.doesNotMatch(sql, /grant [^;]*insert[^;]*on table public\.quest_inbox to authenticated/, "only the server adds to the inbox");
  assert.match(sql, /token_hash text not null unique/);
  assert.match(sql, /sha256\(convert_to\(secret/);
  assert.match(sql, /revoke execute on function public\.create_assistant_link\(text\) from public, anon/);
  const index = fs.readFileSync(path.join(ROOT, "supabase/functions/mcp/index.ts"), "utf8");
  assert.doesNotMatch(index, /console\.log\([^)]*text[s]?\b(?!\.length)/, "never log quest text");
});
