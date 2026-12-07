# Task 1: AI trace index

Each file covers one topic: a range of turns from the jcode session, so no file repeats
another. In every file, **🧑 Human** blocks are the author's words verbatim and **🤖 AI**
blocks are generated. Personal and machine-specific details are marked `[redacted: …]`.

| File | Turns | Summary |
| --- | --- | --- |
| [01-repo-conventions.md](/tasks/task1/ai/01-repo-conventions.md) | 1–9 | Repository layout for per-assignment review, AGENTS.md, the trace-export skill, commit trailers, root-relative paths, first push |
| [02-task1-input.md](/tasks/task1/ai/02-task1-input.md) | 10 | **Author's input:** assignment text and project idea; the agent's first stack and storage proposal with open questions |
| [03-stack-answers.md](/tasks/task1/ai/03-stack-answers.md) | 11 | Author's answers (LSP, Node, editor, charts, DuckDB, write paths, prices, lefthook); the agent's follow-up findings |
| [04-sync-and-prices-answers.md](/tasks/task1/ai/04-sync-and-prices-answers.md) | 12–13 | Author's decisions (single user, price commits on top of edits); the agent builds tooling, standards, ADRs, spec |
| [05-trace-feedback.md](/tasks/task1/ai/05-trace-feedback.md) | 14–15 | **Author's feedback** on the trace (overlapping files, wrong image attribution, missing redaction) and approval of the ADRs; the agent splits exports by turn, adds redaction with a cheap-model review pass, commits |
| [06-branch-workflow.md](/tasks/task1/ai/06-branch-workflow.md) | 16–18, 21–23, 25 | **Author's correction:** work belongs on a branch, not `master`; `master` reset, `task1` branch, branch-per-assignment rule; one commit per iteration for brainstorming tasks |
| [07-android-question.md](/tasks/task1/ai/07-android-question.md) | 19 | Side question: how the stack would adapt to an Android app (wrapped web app vs native client) |
| [08-defense.md](/tasks/task1/ai/08-defense.md) | 20, 24 | Candidates for the DEFENSE top-3; the agent adds links and verification results to the author's draft |
