// Supabase Edge Function: DailyQuest's MCP server, so a player's AI assistant (Claude, ChatGPT...) can add
// quests by voice or chat. Streamable HTTP transport, JSON responses only (no event stream needed).
//
// Address: <project>/functions/v1/mcp/<secret>  (or the secret as "Authorization: Bearer <secret>").
// The secret comes from Settings -> Connect an AI assistant; only its SHA-256 hash is in assistant_links.
// Deployed with verify_jwt OFF: assistants can't send a Supabase login, the secret is the login instead.
//
// Safety: add-only (quests go to quest_inbox as plain text; the app reads them with its own parser) plus a
// read of today's list. 60 quests per player per day, 100 waiting at once, 300 characters each, 15 per call.
// Quest text is never logged. SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
import { createClient } from "npm:@supabase/supabase-js@2.118.0";
import { readToken, handleMessage, DAILY_LIMIT, INBOX_LIMIT } from "./rules.ts";
import { todaysItems, localNow, fmtTime } from "./reminders.ts";

const db = createClient(Deno.env.get("SUPABASE_URL"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, mcp-protocol-version, mcp-session-id, accept",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

async function sha256Hex(s) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function depsFor(link) {
  const userId = link.user_id;
  return {
    async addQuests(texts) {
      const since = new Date(Date.now() - 86400000).toISOString();
      const { count: used } = await db.from("push_log").select("key", { count: "exact", head: true }).eq("user_id", userId).like("key", "mcp:%").gte("sent_at", since);
      if ((used || 0) + texts.length > DAILY_LIMIT) return "limit";
      const { count: waiting } = await db.from("quest_inbox").select("id", { count: "exact", head: true }).eq("user_id", userId);
      if ((waiting || 0) + texts.length > INBOX_LIMIT) return "full";
      const { error } = await db.from("quest_inbox").insert(texts.map((text) => ({ user_id: userId, text })));
      if (error) throw new Error("inbox");
      const stamp = Date.now();
      await db.from("push_log").insert(texts.map((_, i) => ({ user_id: userId, key: `mcp:${stamp}:${i}:${crypto.randomUUID().slice(0, 8)}` })));
      console.log("mcp add", texts.length);   // counts only, never the text
      return "ok";
    },
    async listToday() {
      const { data: save } = await db.from("saves").select("data").eq("user_id", userId).maybeSingle();
      const state = (save && save.data) || {};
      const local = localNow(Date.now(), link.tz || "America/New_York");
      const [y, m, d] = local.date.split("-").map(Number);
      const today = new Date(Date.UTC(y, m - 1, d + (Number(state.dayOffset) || 0))).toISOString().slice(0, 10);
      const items = todaysItems(state, today).map((i) => ({ name: i.name, time: i.time ? fmtTime(i.time) : null, overdue: i.overdue }));
      const { data: inbox } = await db.from("quest_inbox").select("text").eq("user_id", userId).order("id").limit(20);
      return { date: today, items, waiting: (inbox || []).map((r) => r.text) };
    },
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return json(405, { jsonrpc: "2.0", id: null, error: { code: -32000, message: "Use POST" } });

  const secret = readToken(new URL(req.url).pathname, req.headers.get("Authorization"));
  if (!secret) return json(401, { jsonrpc: "2.0", id: null, error: { code: -32001, message: "This DailyQuest link isn't valid. Make a new one in DailyQuest → Profile → Settings." } });
  const { data: link } = await db.from("assistant_links").select("user_id, tz").eq("token_hash", await sha256Hex(secret)).maybeSingle();
  if (!link) return json(401, { jsonrpc: "2.0", id: null, error: { code: -32001, message: "This DailyQuest link was turned off or replaced. Make a new one in DailyQuest → Profile → Settings." } });

  const body = await req.json().catch(() => undefined);
  if (body === undefined) return json(400, { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
  const deps = depsFor(link);
  try {
    const out = Array.isArray(body)
      ? (await Promise.all(body.slice(0, 20).map((m) => handleMessage(m, deps)))).filter(Boolean)
      : await handleMessage(body, deps);
    await db.from("assistant_links").update({ last_used: new Date().toISOString() }).eq("user_id", link.user_id);
    if (!out || (Array.isArray(out) && !out.length)) return new Response(null, { status: 202, headers: CORS });   // notifications only
    return json(200, out);
  } catch (e) {
    console.log("mcp error", e && e.message);
    return json(500, { jsonrpc: "2.0", id: body && body.id !== undefined ? body.id : null, error: { code: -32603, message: "DailyQuest had a problem. Try again in a moment." } });
  }
});
