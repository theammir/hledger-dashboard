# Task 3 · 08 · Feedback: only main.journal can be opened from a journal in /tmp

The author ran the dev server against a test journal of their own, with
`JOURNAL_REMOTE` and `DATA_DIR` under `/tmp`.

## 🧑 Human (author), 2026-12-12 01:01 UTC

> i tried running a test journal with a bare repo in /tmp. It seems like the backend doesn't have access to the files? Only main.journal is readable.

## 🤖 AI (summary)

On macOS `/tmp` is a symlink to `/private/tmp`. hledger names the main file as it
was given, but included files by their real path, so the server made them relative
to the main file's directory as `../../private/tmp/…/years/2026.journal`, and the
editor refused those as paths outside the journal. The same mismatch gave wrong
source files to cached transactions and full paths in `hledger check` errors. The
fix resolves the main file's real path before hledger runs and before paths are made
relative; three tests build a journal behind a symlink and failed before the fix.
