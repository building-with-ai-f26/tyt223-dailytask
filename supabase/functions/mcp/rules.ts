// DailyQuest MCP server rules: the tools an AI assistant can use, input checks, and the JSON-RPC handling.
// Pure functions with no imports from Deno or Supabase, so Node tests can run them. index.ts supplies the
// database work through `deps` ({ addQuests(texts), listToday() }).
//
// What an assistant can do with a player's private link: add quests (plain text, read later by the app's
// own parser) and read today's list. Nothing else: no deleting, no rewards, friends or settings.

export const SERVER_INFO = { name: "dailyquest", version: "1.0.0" };
export const PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
export const MAX_TEXT = 300;          // characters per quest
export const MAX_BATCH = 15;          // quests per add_quests call
export const DAILY_LIMIT = 60;        // quests per player per 24 hours
export const INBOX_LIMIT = 100;       // quests waiting for the app at once

export const INSTRUCTIONS = "DailyQuest is the user's quest-journal to-do app. Use add_quest when the user asks to add, remember or schedule a task; " +
  "pass the task the way a person would type it, keeping any day, time or repeat in plain English (for example 'call the dentist friday 3pm', " +
  "'pay rent on the 1st', 'gym 3 times a week'). With no day it becomes an 'anytime' quest. New quests appear when the user next opens the app. " +
  "Use list_today to say what is on today's list.";

const TEXT_HELP = "The task in plain English, as the user would type it, including any day, time or repeat (e.g. 'send the report friday 5pm', 'water plants every other day', 'learn a song'). Max 300 characters.";
export const TOOLS = [
  {
    name: "add_quest",
    title: "Add a quest",
    description: "Add one task to the user's DailyQuest journal. DailyQuest reads dates, times, repeats and difficulty words ('hard', 'quick') itself, so keep them in the text. It shows up in the app the next time it opens.",
    inputSchema: { type: "object", properties: { text: { type: "string", description: TEXT_HELP, maxLength: MAX_TEXT } }, required: ["text"], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: "add_quests",
    title: "Add several quests",
    description: "Add up to 15 tasks at once (for example from a list the user read out). Same rules as add_quest for each item.",
    inputSchema: { type: "object", properties: { items: { type: "array", minItems: 1, maxItems: MAX_BATCH, items: { type: "string", description: TEXT_HELP, maxLength: MAX_TEXT } } }, required: ["items"], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: "list_today",
    title: "Today's quests",
    description: "List what is on the user's DailyQuest list for today: unfinished quests (with times and overdue ones marked), routines due today, and quests sent by an assistant that the app hasn't picked up yet.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
];

// The private link's secret: 64 lowercase hex characters, from the URL's last path part or a Bearer header.
export function readToken(pathname, authHeader) {
  const last = String(pathname || "").split("/").filter(Boolean).pop() || "";
  if (/^[0-9a-f]{64}$/.test(last)) return last;
  const bearer = String(authHeader || "").replace(/^Bearer\s+/i, "").trim();
  return /^[0-9a-f]{64}$/.test(bearer) ? bearer : null;
}

// One quest's text: trimmed, control characters and runs of spaces removed, 1-300 characters.
export function cleanText(v) {
  if (typeof v !== "string") return null;
  const t = v.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  return t && t.length <= MAX_TEXT ? t : null;
}

const ok = (id, result) => ({ jsonrpc: "2.0", id, result });
const fail = (id, code, message) => ({ jsonrpc: "2.0", id, error: { code, message } });
const text = (s, isError = false) => ({ content: [{ type: "text", text: s }], isError });

// Handles one JSON-RPC message. Returns the response object, or null for notifications (no reply).
export async function handleMessage(msg, deps) {
  if (!msg || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") return fail(msg && msg.id !== undefined ? msg.id : null, -32600, "Invalid request");
  const id = msg.id, isNote = id === undefined || id === null;
  if (isNote) return null;   // notifications/initialized, notifications/cancelled...
  const p = msg.params || {};
  switch (msg.method) {
    case "initialize":
      return ok(id, {
        protocolVersion: PROTOCOL_VERSIONS.includes(p.protocolVersion) ? p.protocolVersion : PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: INSTRUCTIONS,
      });
    case "ping": return ok(id, {});
    case "tools/list": return ok(id, { tools: TOOLS });
    case "tools/call": return ok(id, await callTool(p.name, p.arguments || {}, deps));
    default: return fail(id, -32601, "Method not found");
  }
}

// A request body: one message, or a batch of up to 20 handled one after another. In order, not all at once:
// the daily and inbox limits are checked before each add, so parallel adds could all pass the check together.
export async function handleBody(body, deps) {
  if (!Array.isArray(body)) return handleMessage(body, deps);
  const out = [];
  for (const m of body.slice(0, 20)) { const r = await handleMessage(m, deps); if (r) out.push(r); }
  return out;
}

export async function callTool(name, args, deps) {
  if (name === "add_quest" || name === "add_quests") {
    const raw = name === "add_quest" ? [args.text] : Array.isArray(args.items) ? args.items : [];
    if (!raw.length) return text("Give the task text to add.", true);
    if (raw.length > MAX_BATCH) return text(`At most ${MAX_BATCH} quests at a time.`, true);
    const texts = raw.map(cleanText);
    if (texts.some((t) => !t)) return text(`Each quest needs 1-${MAX_TEXT} characters of text.`, true);
    const res = await deps.addQuests(texts);
    if (res === "limit") return text(`That's the limit for today (${DAILY_LIMIT} quests from assistants per day). Try again tomorrow, or add it in the app.`, true);
    if (res === "full") return text("There are already many quests waiting. Ask the user to open DailyQuest so they're picked up, then try again.", true);
    return text(texts.length === 1
      ? `Added "${texts[0]}" to DailyQuest. It will appear in the user's journal the next time the app opens.`
      : `Added ${texts.length} quests to DailyQuest. They will appear in the user's journal the next time the app opens.`);
  }
  if (name === "list_today") {
    const t = await deps.listToday();
    const lines = t.items.map((i) => `- ${i.name}${i.time ? " at " + i.time : ""}${i.overdue ? " (overdue)" : ""}`);
    const waiting = t.waiting.length ? `\nSent by an assistant, appears when the app opens:\n${t.waiting.map((w) => "- " + w).join("\n")}` : "";
    return text((lines.length ? `Today (${t.date}), ${lines.length} open:\n${lines.join("\n")}` : `Nothing open on today's list (${t.date}).`) + waiting);
  }
  return text(`Unknown tool: ${String(name).slice(0, 40)}`, true);
}
