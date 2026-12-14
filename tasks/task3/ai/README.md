# Task 3: AI trace index

Each file covers one topic. **🧑 Human** blocks are the author's words verbatim;
**🤖 AI** blocks are generated. Files 01–02 hold the author's input saved by hand
before the spec was drafted; the exported chat turns are added at the end of the task.

| File | Turns | Summary |
| --- | --- | --- |
| [01-task3-input.md](/tasks/task3/ai/01-task3-input.md) | 1 | **Author's input:** assignment text for task 3 (branch coverage, a fully covered unit module, integration and E2E tests, one command, mutation testing with classified survivors) |
| [02-scope-answers.md](/tasks/task3/ai/02-scope-answers.md) | 2 | **Author's answers:** `task3` from `master` after PR 2; a Dockerfile; `pnpm` scripts, no make; `format.ts` as the unit module; an ADR for integration tests; E2E also covers editor saves with sync and adding a currency with its price source; coverage reported, not gated (ADR) |
| [03-mutation-scope-and-assistant-answers.md](/tasks/task3/ai/03-mutation-scope-and-assistant-answers.md) | 3 | **Author's answers:** tag `task2-submitted`; mutation testing also covers a critical module (`prices-journal.ts` picked); no fake model server in E2E, since it tests nothing |
| [04-accept-0030-0031.md](/tasks/task3/ai/04-accept-0030-0031.md) | 4 | Author accepts ADRs 0030 and 0031 and the spec |
| [05-test-audit.md](/tasks/task3/ai/05-test-audit.md) | 5–7 | Author asks for the coverage and mutation results, then for an audit of tests that pin one case or cannot fail; agent reports, author says go ahead |
| [06-pln-valuation-and-older-tests.md](/tasks/task3/ai/06-pln-valuation-and-older-tests.md) | 8–10 | Author asks how PLN is valued before its first price (unconverted, as hledger does; accepted), then asks to fix the older test findings |
| [07-check-the-reasoning.md](/tasks/task3/ai/07-check-the-reasoning.md) | 11 | Author asks to check that the strengthened tests that were only reasoned about really fail on the bugs they guard against |
| [08-feedback-tmp-symlink.md](/tasks/task3/ai/08-feedback-tmp-symlink.md) | 12 | **Feedback:** with the journal under `/tmp`, only `main.journal` could be opened; `/tmp` is a symlink on macOS |
| [09-spec-authorship-wording.md](/tasks/task3/ai/09-spec-authorship-wording.md) | 13 | Author asks that the agent instructions describe the spec as written from the author's intent and acceptance criteria |
| [10-own-acceptance-criteria.md](/tasks/task3/ai/10-own-acceptance-criteria.md) | 14 | **Author's acceptance criteria:** a mutation report, the agreed file fully covered, ADRs 0030–0031 implemented and handed off for review, the usual checks pass; the spec header names them as its source |
