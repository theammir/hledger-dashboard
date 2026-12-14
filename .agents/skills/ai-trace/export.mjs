#!/usr/bin/env node
// Export jcode session history into a human-readable Markdown AI trace.
//
// The coursework requires a chat export in which it is clear what the human
// did and what the AI did. jcode stores sessions as JSON in ~/.jcode/sessions;
// this script turns a session, or a range of its turns, into Markdown with
// explicit "Human" / "AI" headings and harness noise removed.
//
// - Turns: a turn is one human message plus everything the AI did in reply.
//   Exporting turn ranges lets each file in tasks/taskN/ai/ cover one topic,
//   instead of every export repeating the whole conversation so far.
// - Tool calls are listed one line each by default. Full tool input/output is
//   opt-in: it is unreadable at length and exposes local machine details.
// - Redaction: personal and machine-specific details are replaced with
//   "[redacted: <label>]". Built-in rules cover home paths, tokens and emails;
//   names that only the author knows are private go in redact.local.json
//   (gitignored, see redact.example.json).
//
// Usage:
//   node export.mjs --list [--repo <dir>]                 sessions for this repo
//   node export.mjs <session> --list-turns                numbered turns of a session
//   node export.mjs <session> [--turns 1-3,5] [--title <text>] [--out <file>]
//                   [--tools=none|summary|full] [--reasoning] [--redact <file>]
//
// <session> is a session id, a short name ("mosquito"), or a session file path.
// Without --out the Markdown goes to stdout.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const SESSIONS_DIR =
  process.env.JCODE_SESSIONS_DIR ?? path.join(os.homedir(), ".jcode", "sessions");
const SKILL_DIR = path.dirname(new URL(import.meta.url).pathname);
const TOOL_OUTPUT_LIMIT = 1500;

function parseArgs(argv) {
  const opts = {
    ids: [],
    repo: process.cwd(),
    tools: "summary",
    reasoning: false,
    redactFile: path.join(SKILL_DIR, "redact.local.json"),
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--list") opts.list = true;
    else if (a === "--list-turns") opts.listTurns = true;
    else if (a === "--turns") opts.turns = parseTurnSpec(argv[++i]);
    else if (a === "--title") opts.title = argv[++i];
    else if (a === "--repo") opts.repo = path.resolve(argv[++i]);
    else if (a === "--out") opts.out = argv[++i];
    else if (a === "--redact") opts.redactFile = path.resolve(argv[++i]);
    else if (a === "--reasoning") opts.reasoning = true;
    else if (a === "--no-tools") opts.tools = "none";
    else if (a.startsWith("--tools=")) opts.tools = a.slice("--tools=".length);
    else if (a === "-h" || a === "--help") opts.help = true;
    else opts.ids.push(a);
  }
  return opts;
}

/** "1-3,5" -> Set {1,2,3,5} */
function parseTurnSpec(spec) {
  const turns = new Set();
  for (const part of String(spec).split(",")) {
    const [from, to = from] = part.split("-").map((n) => Number.parseInt(n, 10));
    if (!Number.isInteger(from) || !Number.isInteger(to)) throw new Error(`bad --turns: ${spec}`);
    for (let n = from; n <= to; n++) turns.add(n);
  }
  return turns;
}

// ---------------------------------------------------------------------------
// Session discovery

// Session files can be hundreds of MB in total. working_dir is serialized
// after the (large) messages array, so read the tail (metadata) and the head
// (session-context reminder) instead of parsing every file.
function sessionWorkingDir(file) {
  const fd = fs.openSync(file, "r");
  try {
    const size = fs.fstatSync(fd).size;
    const read = (pos, len) => {
      const buf = Buffer.alloc(Math.min(len, size));
      fs.readSync(fd, buf, 0, buf.length, pos);
      return buf.toString("utf8");
    };
    const tail = read(Math.max(0, size - 65536), 65536);
    const m = tail.match(/"working_dir":"((?:[^"\\]|\\.)*)"/);
    if (m) return JSON.parse(`"${m[1]}"`);
    const h = read(0, 4096).match(/Working directory: ([^\\]+)\\n/);
    return h ? h[1] : null;
  } finally {
    fs.closeSync(fd);
  }
}

function repoSessionFiles(repo) {
  return fs
    .readdirSync(SESSIONS_DIR)
    .filter((f) => f.startsWith("session_") && f.endsWith(".json"))
    .map((f) => path.join(SESSIONS_DIR, f))
    .filter((f) => {
      const wd = sessionWorkingDir(f);
      return wd && (wd === repo || wd.startsWith(repo + path.sep));
    });
}

// Short names are reused across sessions, so they are matched against this
// repo's sessions first.
function resolveSession(id, repo) {
  if (fs.existsSync(id)) return id;
  const exact = path.join(SESSIONS_DIR, `${id}.json`);
  if (fs.existsSync(exact)) return exact;
  const prefix = `session_${id}_`;
  const pick = (files) => files.filter((f) => path.basename(f).startsWith(prefix));
  let hits = pick(repoSessionFiles(repo));
  if (!hits.length)
    hits = pick(fs.readdirSync(SESSIONS_DIR).filter((f) => f.endsWith(".json"))).map((f) =>
      path.join(SESSIONS_DIR, f),
    );
  if (hits.length === 1) return hits[0];
  if (hits.length > 1)
    throw new Error(`short name "${id}" is ambiguous; use the full session id (see --list)`);
  throw new Error(`session not found: ${id}`);
}

/**
 * jcode writes a full snapshot (<id>.json) only now and then, and appends
 * newer messages to <id>.journal.jsonl in between. Reading only the snapshot
 * would silently drop the most recent turns.
 */
function loadSession(file) {
  const session = JSON.parse(fs.readFileSync(file, "utf8"));
  session.messages ??= [];
  const journal = file.replace(/\.json$/, ".journal.jsonl");
  if (!fs.existsSync(journal)) return session;
  const seen = new Set(session.messages.map((m) => m.id));
  for (const line of fs.readFileSync(journal, "utf8").split("\n")) {
    if (!line.trim()) continue;
    const entry = JSON.parse(line);
    if (entry.meta) Object.assign(session, entry.meta);
    for (const m of entry.append_messages ?? []) {
      if (seen.has(m.id)) continue;
      seen.add(m.id);
      session.messages.push(m);
    }
  }
  return session;
}

// ---------------------------------------------------------------------------
// Turns

const stripReminders = (s) => s.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, "").trim();
const stripTimestamp = (s) => s.replace(/^\[\d{4}-\d\d-\d\dT[\d:.]+Z\]\s*/, "");

/**
 * A message with role "user" is only human input if it carries no tool
 * result. Tool results, including images the agent opened with a tool, are
 * stored as role "user" too, and must not be attributed to the human.
 */
function humanText(message) {
  if (message.role !== "user" || message.display_role === "system") return null;
  const blocks = message.content ?? [];
  if (blocks.some((b) => b.type === "tool_result")) return null;
  const text = blocks
    .filter((b) => b.type === "text")
    .map((b) => stripTimestamp(stripReminders(b.text)))
    .filter(Boolean)
    .join("\n\n");
  const images = blocks.filter((b) => b.type === "image").length;
  if (!text && !images) return null;
  // jcode's notices about long-running background tasks are stored as user messages
  // too. They still start a turn, so turn numbers stay the ones `--list-turns` shows
  // and earlier exports cite, but they are rendered as the harness, not the author.
  return { text, images, harness: message.display_role === "background_task" };
}

/** Splits a session into numbered turns, starting at 1. */
function splitTurns(session) {
  const turns = [];
  for (const m of session.messages ?? []) {
    const human = humanText(m);
    if (human) turns.push({ n: turns.length + 1, human, at: m.timestamp, messages: [] });
    else if (turns.length) turns.at(-1).messages.push(m);
  }
  return turns;
}

// ---------------------------------------------------------------------------
// Rendering

const fence = (body, lang = "") => {
  const ticks = body.includes("```") ? "````" : "```";
  return `${ticks}${lang}\n${body}\n${ticks}`;
};

const truncate = (s, n = TOOL_OUTPUT_LIMIT) =>
  s.length > n ? `${s.slice(0, n)}\n… [${s.length - n} chars truncated]` : s;

const minute = (ts) => (ts ? new Date(ts).toISOString().slice(0, 16).replace("T", " ") : "");

function displayPath(file, repo) {
  const rel = path.relative(repo, file);
  return rel.startsWith("..") || path.isAbsolute(rel)
    ? `[outside repo]/${path.basename(file)}`
    : rel;
}

function toolResultText(block) {
  const c = block.content;
  if (typeof c === "string") return c;
  if (Array.isArray(c))
    return c.map((x) => (x.type === "text" ? x.text : `[${x.type}]`)).join("\n");
  return JSON.stringify(c);
}

function renderTurn(turn, session, opts) {
  const repo = session.working_dir ?? opts.repo;
  const results = new Map();
  for (const m of turn.messages)
    for (const b of m.content ?? []) if (b.type === "tool_result") results.set(b.tool_use_id, b);

  const who = turn.human.harness ? "⚙️ Harness (background task notice)" : "🧑 Human (author)";
  const out = [`### Turn ${turn.n}: ${who}, ${minute(turn.at)}`, ""];
  if (turn.human.text) out.push(turn.human.text, "");
  if (turn.human.images) out.push(`*[the author attached ${turn.human.images} image(s)]*`, "");

  const aiStart = turn.messages.find((m) => m.role === "assistant");
  if (!aiStart) return out.join("\n");
  out.push(`### Turn ${turn.n}: 🤖 AI (jcode), ${minute(aiStart.timestamp)}`, "");

  // One-line tool entries form a Markdown list; anything that follows must be
  // separated by a blank line or Markdown folds it into the last list item.
  let inToolList = false;
  const push = (...lines) => {
    if (inToolList) out.push("");
    inToolList = false;
    out.push(...lines);
  };

  for (const m of turn.messages) {
    if (m.role !== "assistant") continue;
    for (const b of m.content ?? []) {
      if (b.type === "text" && b.text.trim()) push(b.text.trim(), "");
      else if (b.type === "reasoning_trace" && opts.reasoning && b.text?.trim())
        push(`> 💭 ${b.text.trim().replace(/\n/g, "\n> ")}`, "");
      else if (b.type === "tool_use" && opts.tools === "summary") {
        const file = b.input?.file_path ? ` \`${displayPath(b.input.file_path, repo)}\`` : "";
        const intent = b.input?.intent ? ` — ${b.input.intent}` : "";
        out.push(`- 🔧 \`${b.name}\`${file}${intent}`);
        inToolList = true;
      } else if (b.type === "tool_use" && opts.tools === "full") {
        const intent = b.input?.intent ? ` — ${b.input.intent}` : "";
        const res = results.get(b.id);
        push(`<details><summary>🔧 <code>${b.name}</code>${intent}</summary>`, "");
        push(fence(truncate(JSON.stringify(b.input ?? {}, null, 2)), "json"), "");
        if (res) push("Result:", "", fence(truncate(toolResultText(res))), "");
        push("</details>", "");
      }
    }
  }
  if (inToolList) out.push("");
  return out.join("\n");
}

/** [1,2,3,5] -> "turns 1–3, 5"; [10] -> "turn 10" */
function formatTurns(ns) {
  const sorted = ns.sort((a, b) => a - b);
  const parts = [];
  for (let i = 0; i < sorted.length; i++) {
    let j = i;
    while (sorted[j + 1] === sorted[j] + 1) j++;
    parts.push(i === j ? `${sorted[i]}` : `${sorted[i]}–${sorted[j]}`);
    i = j;
  }
  return `${sorted.length === 1 ? "turn" : "turns"} ${parts.join(", ")}`;
}

function renderSession(file, opts) {
  const session = loadSession(file);
  const turns = splitTurns(session).filter((t) => !opts.turns || opts.turns.has(t.n));
  const range = opts.turns ? `, ${formatTurns([...opts.turns])}` : "";
  return [
    `## Session \`${session.short_name ?? session.id}\`${range}`,
    "",
    `- session id: \`${session.id}\``,
    `- started: ${minute(session.created_at)} UTC`,
    `- model: ${session.model ?? "?"}`,
    "",
    ...turns.map((t) => renderTurn(t, session, opts)),
  ].join("\n");
}

// ---------------------------------------------------------------------------
// Redaction

function loadRedactions(file) {
  const rules = [
    // Absolute home paths reveal the local username and directory layout.
    { pattern: new RegExp(escapeRegExp(os.homedir()), "g"), label: null, replace: "~" },
    { pattern: /\/Users\/[A-Za-z0-9._-]+/g, label: null, replace: "~" },
    { pattern: /\/home\/[A-Za-z0-9._-]+/g, label: null, replace: "~" },
    { pattern: /\bgh[pousr]_[A-Za-z0-9*]{10,}/g, label: "token" },
    { pattern: /\bsk-[A-Za-z0-9_-]{16,}/g, label: "token" },
    { pattern: /\/nix\/store\/[a-z0-9]{32}-/g, label: null, replace: "/nix/store/…-" },
  ];
  let allowEmails = [];
  if (fs.existsSync(file)) {
    const local = JSON.parse(fs.readFileSync(file, "utf8"));
    allowEmails = local.allowEmails ?? [];
    // Longest terms first, so "acme-corp" is not half-replaced by "acme".
    const terms = Object.entries(local.terms ?? {}).sort((a, b) => b[0].length - a[0].length);
    // Word boundaries keep a short term like "Ann" from matching inside "annual".
    for (const [term, label] of terms) {
      const start = /^\w/.test(term) ? "\\b" : "";
      const end = /\w$/.test(term) ? "\\b" : "";
      rules.push({ pattern: new RegExp(`${start}${escapeRegExp(term)}${end}`, "gi"), label });
    }
  }
  rules.push({
    pattern: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
    label: "email",
    // Public by design: no-reply addresses, and git@host SSH remotes (not emails).
    keep: (m) =>
      allowEmails.includes(m) ||
      /^(no-?reply|git)@/i.test(m) ||
      m.endsWith("@users.noreply.github.com"),
  });
  return rules;
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function redact(text, rules) {
  const counts = new Map();
  let result = text;
  for (const rule of rules) {
    result = result.replace(rule.pattern, (match) => {
      if (rule.keep?.(match)) return match;
      const key = rule.label ?? rule.replace;
      counts.set(key, (counts.get(key) ?? 0) + 1);
      return rule.label ? `[redacted: ${rule.label}]` : rule.replace;
    });
  }
  return { result, counts };
}

// ---------------------------------------------------------------------------

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help || (!opts.list && !opts.ids.length)) {
    const source = fs.readFileSync(new URL(import.meta.url), "utf8").split("\n");
    console.log(source.slice(1, source.indexOf("") - 1).join("\n"));
    return;
  }
  const rules = loadRedactions(opts.redactFile);

  if (opts.list) {
    const rows = repoSessionFiles(opts.repo)
      .map((f) => {
        const head = fs.readFileSync(f, "utf8").slice(0, 600);
        const get = (k) => head.match(new RegExp(`"${k}":"((?:[^"\\\\]|\\\\.)*)"`))?.[1] ?? "";
        return { created: get("created_at"), id: get("id"), title: get("title") };
      })
      .sort((a, b) => a.created.localeCompare(b.created));
    for (const r of rows)
      console.log(redact(`${r.created.slice(0, 16)}  ${r.id}  ${r.title}`, rules).result);
    return;
  }

  if (opts.listTurns) {
    for (const id of opts.ids) {
      const session = loadSession(resolveSession(id, opts.repo));
      for (const t of splitTurns(session)) {
        const preview = t.human.text.replace(/\s+/g, " ").slice(0, 90);
        console.log(
          redact(`${String(t.n).padStart(3)}  ${minute(t.at)}  ${preview}`, rules).result,
        );
      }
    }
    return;
  }

  const raw = [
    `# ${opts.title ?? "AI trace (exported jcode chat)"}`,
    "",
    "Exported from jcode session logs by `.agents/skills/ai-trace/export.mjs`.",
    "**🧑 Human** blocks are the author's own words, verbatim; **🤖 AI** blocks and the",
    "listed tool calls were generated by the agent. Harness context is stripped;",
    "**⚙️ Harness** blocks are jcode's notices about long-running tasks, not the author.",
    "Personal and machine-specific details are replaced with `[redacted: …]` markers.",
    "",
    ...opts.ids.map((id) => renderSession(resolveSession(id, opts.repo), opts)),
  ].join("\n");
  const { result, counts } = redact(raw, rules);

  if (opts.out) {
    fs.mkdirSync(path.dirname(opts.out), { recursive: true });
    fs.writeFileSync(opts.out, result);
    console.error(`wrote ${opts.out}`);
  } else process.stdout.write(result);
  if (counts.size)
    console.error(`redactions: ${[...counts].map(([k, n]) => `${k} ×${n}`).join(", ")}`);
}

main();
