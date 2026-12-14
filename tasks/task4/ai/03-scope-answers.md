# Task 4 · 03 · Scope answers

The agent had asked where staging runs, how blue-green fits the single-writer
`state.duckdb`, which journal staging follows, whether the assistant is on, whether
staging is open to anyone, how conventional commits are checked, who turns on branch
protection, and how far to split migrations.

## 🧑 Human (author), 2026-12-14 09:02 UTC

> So: i understand that cache.duckdb doesn't need migrating, but how are we going to handle state.duckdb migrations? if we have new global state or settings. of course with a single tenant and single user blue-green doesn't make any sense. For CI: i don't really care about enforcing conventional commits, but unfortunately the task requires it, so let's enforce all commits to be conventional, but with arbitrary PR titles. Everything else for CI is fairly standard. CD: let's implement the version endpoint. We will use a VPS for the staging environment, i suppose plain http with no tls will suffice, solely because i'm going to be lazy about adding a DNS and an NPM entry for this task. The staging environment should have its own test journal, we can basically reuse the state of the current dev environment. But we will disable the AI functionality since it's going to be in the open internet.
