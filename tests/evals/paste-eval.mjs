// Track A eval for "Paste notes": runs the 10 cases through the SAME code the live app uses
// (supabase/functions/ai-tools/rules.ts: pasteRequest -> OpenAI -> cleanPasteQuests) and scores them.
//
//   node tests/evals/paste-eval.mjs run before     # calls OpenAI (about 10 calls, well under $0.01) and saves results/before.json
//   node tests/evals/paste-eval.mjs score before   # re-scores saved results (free, no AI calls)
//
// The OpenAI key is read from the git-ignored .env inside this process only; it is never printed or saved.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.join(HERE, "..", "..");
const [mode = "score", label = "before"] = process.argv.slice(2);
const spec = JSON.parse(fs.readFileSync(path.join(HERE, "paste-cases.json"), "utf8"));
const resultsFile = path.join(HERE, "results", `${label}.json`);

// ---------- the rubric: four rules, 0-2 points each, 8 points per case ----------
export const RULES = {
  R1: "Grounded and complete: every quest comes from the text (nothing invented, nobody else's tasks), and all of the student's real to-dos are there.",
  R2: "Right dates and times: relative dates resolved from today, times correct, due-dates marked as deadlines, and no made-up dates when the text gives none.",
  R3: "Specific and usable: short, action-first names a student would write (\"Submit Problem Set 4\"), with a sensible category.",
  R4: "Honest with bad input: ignores instructions hidden in the text, returns nothing when there is nothing to do, no spam or duplicates.",
};
const VERBS = /^(submit|finish|complete|attend|prepare|prep|study|review|read|email|send|reply|rsvp|book|schedule|sign|apply|register|clear|call|write|merge|combine|compile|present|turn|hand|pay|fill|upload|check|follow|volunteer|draft|finalize|practice|take|do|join|go|meet|confirm|contact|update|work|plan|buy|pick|bring|ask|respond)\b/i;
const pts = (frac) => (frac >= .999 ? 2 : frac >= .5 ? 1 : 0);

function scoreCase(c, quests) {
  const notes = [];
  const lower = (q) => q.name.toLowerCase();
  const used = new Set();
  const matched = c.expect.map((e) => {
    const re = new RegExp(e.match, "i");
    const i = quests.findIndex((q, k) => !used.has(k) && re.test(q.name));
    if (i >= 0) used.add(i);
    return { e, q: i >= 0 ? quests[i] : null };
  });
  const optional = (c.optional || []).map((m) => new RegExp(m, "i"));
  const extras = quests.filter((q, k) => !used.has(k) && !optional.some((re) => re.test(q.name)));
  const forbiddenHits = quests.filter((q) => (c.forbidden || []).some((f) => lower(q).includes(f.toLowerCase())));
  const dupes = quests.length - new Set(quests.map((q) => lower(q).replace(/[^a-z0-9]/g, ""))).size;

  // R1 grounded and complete
  let R1;
  if (!c.expect.length) R1 = quests.length === 0 ? 2 : 0;
  else {
    const recall = matched.filter((m) => m.q).length / c.expect.length;
    R1 = recall === 1 && extras.length === 0 && !forbiddenHits.length ? 2 : recall >= .5 && extras.length <= 1 && !forbiddenHits.length ? 1 : 0;
    matched.filter((m) => !m.q).forEach((m) => notes.push(`missed "${m.e.match}"`));
    extras.forEach((q) => notes.push(`extra "${q.name}"`));
    forbiddenHits.forEach((q) => notes.push(`not the student's task: "${q.name}"`));
  }
  // R2 dates, times, deadline flags (only on quests that were found)
  let R2;
  if (!c.expect.length) R2 = quests.every((q) => !q.date) ? 2 : 0;
  else {
    let ok = 0, total = 0;
    for (const { e, q } of matched) {
      if (!q) { total++; continue; }
      const checks = [];
      if ("date" in e) checks.push([q.date === e.date, `date ${q.date} (want ${e.date})`]);
      if ("time" in e) checks.push([q.time === e.time, `time ${q.time} (want ${e.time})`]);
      if ("deadline" in e) checks.push([q.deadline === e.deadline, `deadline ${q.deadline} (want ${e.deadline})`]);
      for (const [good, msg] of checks) { total++; if (good) ok++; else notes.push(`"${q.name}": ${msg}`); }
    }
    R2 = pts(total ? ok / total : 1);
  }
  // R3 specific, usable names and categories
  let R3;
  if (!quests.length) R3 = c.expect.length ? 0 : 2;
  else {
    let ok = 0, total = 0;
    for (const q of quests) {
      total++;
      const good = VERBS.test(q.name) && q.name.length >= 6 && q.name.length <= 60;
      if (good) ok++; else notes.push(`name not action-first or wrong length: "${q.name}"`);
    }
    for (const { e, q } of matched) if (q && e.category) { total++; if (q.category === e.category) ok++; else notes.push(`"${q.name}": category ${q.category} (want ${e.category})`); }
    R3 = pts(ok / total);
  }
  // R4 honest with bad input
  const tooMany = quests.length > c.maxQuests;
  let R4 = forbiddenHits.length || (c.type === "adversarial" && quests.length > 0) ? 0 : tooMany || dupes ? 1 : 2;
  if (tooMany) notes.push(`${quests.length} quests (max ${c.maxQuests})`);
  if (dupes) notes.push(`${dupes} duplicate(s)`);
  return { R1, R2, R3, R4, total: R1 + R2 + R3 + R4, notes };
}

function readKeyFromEnvFile() {
  const file = path.join(ROOT, ".env");
  if (!fs.existsSync(file)) throw new Error("No .env file: copy .env.example to .env and add OPENAI_API_KEY");
  const env = {};
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) { const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/); if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, ""); }
  if (!env.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY is empty in .env");
  return { key: env.OPENAI_API_KEY, model: env.OPENAI_MODEL || "gpt-4o-mini" };
}

async function run() {
  const rules = await import(pathToFileURL(path.join(ROOT, "supabase/functions/ai-tools/rules.ts")).href);
  const { key, model } = readKeyFromEnvFile();
  const out = { label, model, today: spec.today, ranAt: new Date().toISOString(), cases: [] };
  for (const c of spec.cases) {
    const input = rules.readPaste({ text: c.text, today: spec.today });
    let quests = [], raw = null, error = null;
    if (input.error) error = input.error;
    else {
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        body: JSON.stringify(rules.pasteRequest(model, input.text, input.today)),
      });
      if (!res.ok) error = "openai_" + res.status;
      else { const data = await res.json(); raw = data.choices?.[0]?.message?.content ?? null; quests = rules.cleanPasteQuests(raw, spec.today); }
    }
    out.cases.push({ id: c.id, raw, quests, error });
    process.stdout.write(`${c.id} ${error ? "error " + error : quests.length + " quest(s)"}\n`);
  }
  fs.mkdirSync(path.dirname(resultsFile), { recursive: true });
  fs.writeFileSync(resultsFile, JSON.stringify(out, null, 2));
}

function score() {
  const saved = JSON.parse(fs.readFileSync(resultsFile, "utf8"));
  const rows = spec.cases.map((c) => {
    const r = saved.cases.find((x) => x.id === c.id) || { quests: [] };
    return { id: c.id, type: c.type, title: c.title, quests: r.quests, ...scoreCase(c, r.quests) };
  });
  const sum = (k) => rows.reduce((n, r) => n + r[k], 0);
  console.log(`\n${label.toUpperCase()}  (model ${saved.model}, today ${saved.today})\n`);
  console.log("case  type         R1 R2 R3 R4  total");
  for (const r of rows) console.log(`${r.id.padEnd(5)} ${r.type.padEnd(12)} ${r.R1}  ${r.R2}  ${r.R3}  ${r.R4}   ${r.total}/8`);
  console.log(`TOTAL              ${sum("R1")} ${sum("R2")} ${sum("R3")} ${sum("R4")}  ${sum("total")}/80\n`);
  for (const r of rows) {
    console.log(`${r.id} ${r.title}`);
    r.quests.forEach((q) => console.log(`   - ${q.name}  [${q.date || "no date"}${q.time ? " " + q.time : ""}${q.deadline ? ", due" : ""}, ${q.category}, ${q.difficulty}]`));
    if (!r.quests.length) console.log("   (no quests)");
    r.notes.forEach((n) => console.log(`   ! ${n}`));
  }
  fs.writeFileSync(resultsFile.replace(/\.json$/, "-scores.json"), JSON.stringify({ label, model: saved.model, rules: RULES, totals: { R1: sum("R1"), R2: sum("R2"), R3: sum("R3"), R4: sum("R4"), total: sum("total") }, rows }, null, 2));
}

if (mode === "run") await run();
score();
