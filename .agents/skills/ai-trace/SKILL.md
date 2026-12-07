---
name: ai-trace
description: Export jcode chat history for this repo into human-readable, redacted Markdown AI traces under tasks/taskN/ai/, one topic (range of turns) per file. Use when the user asks to export, save, or attach the AI chat / prompt trace for an assignment.
---

# AI trace export

The coursework requires the prompt trace to show **verbatim** what the author
wrote and what the AI produced. jcode keeps sessions in `~/.jcode/sessions/*.json`;
`export.mjs` (next to this file, Node ≥18, no dependencies) renders them to Markdown.

## Rules

- **One topic per file, no overlap.** Export a range of turns, never the whole
  session again. A new export covers only turns not yet exported.
- **Attribution.** Only real human messages are 🧑 Human. Tool results, including
  images the agent opened, belong to the AI turn. The exporter handles this.
- **Redaction.** Nothing private may be committed (see "Private information" in
  `AGENTS.md`). The exporter redacts home paths, tokens and emails itself; names
  only the author knows to be private come from `redact.local.json` next to this
  file (gitignored; format in `redact.example.json`).

## Steps

1. Find the session and its numbered turns:

   ```bash
   node .agents/skills/ai-trace/export.mjs --list
   node .agents/skills/ai-trace/export.mjs <session> --list-turns
   ```

   Check `tasks/taskN/ai/README.md` for the turns already exported. Group the
   remaining turns by topic; ask the user if the split is unclear.

2. Export each topic:

   ```bash
   node .agents/skills/ai-trace/export.mjs <session> --turns 12-13 \
     --title "Task N · 04 · <topic>" --out tasks/taskN/ai/04-<topic>.md
   ```

   - `--tools=summary` (default) — one line per tool call: tool, file, intent.
   - `--tools=full` — tool input and output too. Avoid it: noisy, and much more to
     redact.
   - `--tools=none` — conversation only.
   - `--reasoning` — include the AI's reasoning summaries.

3. Review before staging, in two passes:
   1. **Cheap first pass.** Run the reviewer, which sends the exported files to a
      haiku-level model and prints a table of candidate leaks:

      ```bash
      .agents/skills/ai-trace/review.sh tasks/taskN/ai/04-<topic>.md
      ```

      It reports everything, including weak candidates. The model is set by
      `TRACE_REVIEW_PROVIDER` / `TRACE_REVIEW_MODEL` (default: claude,
      claude-haiku-5-5). Do not do this pass yourself with the main model.
   2. **Decision by the main agent.** For each finding, decide: redact, or keep
      because it is already public or implied by the repository (the author's
      handle, the repo, the course, tools named in committed files, generic
      categories like "a work account" without a name). Add every term to redact
      to `redact.local.json` and re-export. Tell the user, in one line each, what
      was redacted and which notable findings were kept and why. Never hand-edit
      Human blocks.
4. Add a row for the file in `tasks/taskN/ai/README.md` (file, turns, one-line
   summary), then `git add` it. Do not commit unless asked.

## Notes

- The current turn is only saved to the session file after it ends. Export it
  in the next turn.
- Turn numbers are stable: new messages only add turns at the end.
