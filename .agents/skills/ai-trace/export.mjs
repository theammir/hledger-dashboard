#!/usr/bin/env node
// Export jcode session history into a human-readable Markdown AI trace.
//
// The coursework requires a chat export in which it is clear what the human
// did and what the AI did. jcode stores sessions as JSON in ~/.jcode/sessions;
// this script turns one or more of them into Markdown with explicit
// "Human" / "AI" headings, tool calls folded into <details>, and harness
// noise (system reminders, session context) removed.
//
// Usage:
//   node export.mjs --list [--repo <dir>]              list sessions for this repo
//   node export.mjs <session-id|short-name|file> [...] [--out <file>]
//                   [--reasoning] [--no-tools] [--since <ISO date>]
//
// Without --out the Markdown goes to stdout.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const SESSIONS_DIR =
  process.env.JCODE_SESSIONS_DIR ?? path.join(os.homedir(), ".jcode", "sessions");
const TOOL_OUTPUT_LIMIT = 1500;

function parseArgs(argv) {
  const opts = { ids: [], repo: process.cwd(), tools: true, reasoning: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--list") opts.list = true;
    else if (a === "--repo") opts.repo = path.resolve(argv[++i]);
    else if (a === "--out") opts.out = argv[++i];
    else if (a === "--since") opts.since = new Date(argv[++i]);
    else if (a === "--reasoning") opts.reasoning = true;
    else if (a === "--no-tools") opts.tools = false;
    else if (a === "-h" || a === "--help") opts.help = true;
    else opts.ids.push(a);
  }
  return opts;
}

// Session files can be hundreds of MB in total. working_dir is serialized
// after the (large) messages array, so read the head (session-context
// reminder) and tail (metadata) instead of parsing every file.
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
    const head = read(0, 4096);
    const h = head.match(/Working directory: ([^\\]+)\\n/);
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

// Accepts a file path, a full session id, or a short name ("mosquito").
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
    hits = pick(fs.readdirSync(SESSIONS_DIR).filter((f) => f.endsWith(".json")))
      .map((f) => path.join(SESSIONS_DIR, f));
  if (hits.length === 1) return hits[0];
  if (hits.length > 1)
    throw new Error(`short name "${id}" is ambiguous; use the full session id (see --list)`);
  throw new Error(`session not found: ${id}`);
}

const stripReminders = (s) =>
  s.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, "").trim();

const fence = (body, lang = "") => {
  const ticks = body.includes("```") ? "````" : "```";
  return `${ticks}${lang}\n${body}\n${ticks}`;
};

const truncate = (s, n = TOOL_OUTPUT_LIMIT) =>
  s.length > n ? `${s.slice(0, n)}\n… [${s.length - n} chars truncated]` : s;

function toolInputSummary(name, input = {}) {
  if (name === "bash") return fence(input.command ?? "", "bash");
  if (name === "write")
    return `\`${input.file_path}\`\n\n${fence(truncate(input.content ?? ""))}`;
  return fence(truncate(JSON.stringify(input, null, 2)), "json");
}

function toolResultText(block) {
  const c = block.content;
  if (typeof c === "string") return c;
  if (Array.isArray(c))
    return c.map((x) => (x.type === "text" ? x.text : `[${x.type}]`)).join("\n");
  return JSON.stringify(c);
}

function renderSession(file, opts) {
  const s = JSON.parse(fs.readFileSync(file, "utf8"));
  const out = [];
  out.push(`## Session \`${s.short_name ?? s.id}\` — ${s.title ?? ""}`.trim());
  out.push("");
  out.push(`- id: \`${s.id}\``);
  out.push(`- started: ${s.created_at}`);
  out.push(`- model: ${s.model ?? "?"} (${s.provider_key ?? "?"})`);
  out.push(`- working dir: \`${s.working_dir ?? "?"}\``);
  out.push("");

  // Tool results arrive as role=user messages; match them back to the call
  // so they render under the AI turn that issued them, not as human input.
  const results = new Map();
  for (const m of s.messages ?? [])
    for (const b of m.content ?? [])
      if (b.type === "tool_result") results.set(b.tool_use_id, b);

  let lastSpeaker = null;
  const heading = (who, ts) => {
    if (who === lastSpeaker) return;
    lastSpeaker = who;
    const label = who === "human" ? "🧑 Human (author)" : "🤖 AI (jcode)";
    out.push(`### ${label} — ${ts ? new Date(ts).toISOString().slice(0, 16).replace("T", " ") : ""}`);
    out.push("");
  };

  for (const m of s.messages ?? []) {
    if (opts.since && m.timestamp && new Date(m.timestamp) < opts.since) continue;
    if (m.display_role === "system") continue;
    const blocks = m.content ?? [];

    if (m.role === "user") {
      const texts = blocks
        .filter((b) => b.type === "text")
        .map((b) => stripReminders(b.text))
        .filter(Boolean);
      const images = blocks.filter((b) => b.type === "image").length;
      if (!texts.length && !images) continue; // tool_result-only message
      heading("human", m.timestamp);
      for (const t of texts) out.push(t.replace(/^\[\d{4}-\d\d-\d\dT[\d:.]+Z\]\s*/, ""), "");
      if (images) out.push(`*[${images} image(s) attached]*`, "");
      continue;
    }

    if (m.role !== "assistant") continue;
    heading("ai", m.timestamp);
    for (const b of blocks) {
      if (b.type === "text" && b.text.trim()) out.push(b.text.trim(), "");
      else if (b.type === "reasoning_trace" && opts.reasoning && b.text?.trim())
        out.push(`> 💭 ${b.text.trim().replace(/\n/g, "\n> ")}`, "");
      else if (b.type === "tool_use" && opts.tools) {
        const intent = b.input?.intent ? ` — ${b.input.intent}` : "";
        const res = results.get(b.id);
        out.push(`<details><summary>🔧 <code>${b.name}</code>${intent}</summary>`, "");
        out.push(toolInputSummary(b.name, b.input), "");
        if (res) out.push("Result:", "", fence(truncate(toolResultText(res))), "");
        out.push("</details>", "");
      }
    }
  }
  return out.join("\n");
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help || (!opts.list && !opts.ids.length)) {
    console.log(fs.readFileSync(new URL(import.meta.url), "utf8").split("\n").slice(1, 15).join("\n"));
    return;
  }

  if (opts.list) {
    const rows = repoSessionFiles(opts.repo)
      .map((f) => {
        const head = fs.readFileSync(f, "utf8").slice(0, 600);
        const get = (k) => head.match(new RegExp(`"${k}":"((?:[^"\\\\]|\\\\.)*)"`))?.[1] ?? "";
        return { created: get("created_at"), id: get("id"), title: get("title") };
      })
      .sort((a, b) => a.created.localeCompare(b.created));
    for (const r of rows) console.log(`${r.created.slice(0, 16)}  ${r.id}  ${r.title}`);
    return;
  }

  const doc = [
    "# AI trace (exported jcode chat)",
    "",
    "Exported verbatim from jcode session logs by `.agents/skills/ai-trace/export.mjs`.",
    "**🧑 Human** blocks are the author's own words; **🤖 AI** blocks and tool calls are generated.",
    "System/harness context is stripped; long tool output is truncated.",
    "",
    ...opts.ids.map((id) => renderSession(resolveSession(id, opts.repo), opts)),
  ].join("\n");

  if (opts.out) {
    fs.mkdirSync(path.dirname(opts.out), { recursive: true });
    fs.writeFileSync(opts.out, doc);
    console.error(`wrote ${opts.out}`);
  } else process.stdout.write(doc);
}

main();
