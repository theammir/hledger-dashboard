---
name: ai-trace
description: Export jcode chat history for this repo into a human-readable Markdown AI trace (Human vs AI clearly separated) under tasks/taskN/ai/. Use when the user asks to export, save, or attach the AI chat / prompt trace for an assignment.
---

# AI trace export

The coursework requires the prompt trace to show **verbatim** what the author
wrote and what the AI produced. jcode keeps sessions in `~/.jcode/sessions/*.json`;
`export.mjs` (next to this file, Node ≥18, no dependencies) renders them to Markdown.

## Steps

1. Find the sessions for this repo:
   ```bash
   node .agents/skills/ai-trace/export.mjs --list
   ```
   Prints `created  session-id  title`, oldest first. Ask the user which sessions
   belong to the current assignment if it is not obvious from titles/dates.

2. Export (one or more sessions into one file):
   ```bash
   node .agents/skills/ai-trace/export.mjs <id-or-short-name> [...] \
     --out tasks/taskN/ai/NN-chat-<topic>.md
   ```
   Options:
   - `--reasoning` — include the AI's reasoning summaries (off by default).
   - `--no-tools` — drop tool calls, keep only the conversation.
   - `--since 2026-12-06T20:00Z` — skip messages before a timestamp.

3. Review the output before staging:
   - Scan for secrets (tokens, `.env` contents, auth output from tool results)
     and redact them as `[REDACTED]`.
   - Do **not** edit Human blocks otherwise — they must stay verbatim.
4. Add a one-line entry for the file in `tasks/taskN/ai/README.md`
   (file → what it covers), then `git add` it. Do not commit unless asked.

## Notes

- The current session is only fully persisted after the turn ends; re-export
  later if the last messages are missing.
- Harness context (`<system-reminder>` blocks, session preamble) is stripped;
  tool output is truncated to 1500 chars per call.
