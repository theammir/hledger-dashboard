# Task 5: AI trace index

Each file covers one topic. **🧑 Human** blocks are the author's words verbatim;
**🤖 AI** blocks are generated. File 01 holds the author's input saved by hand
before the spec was drafted; the exported chat turns are added as the task goes.

| File | Turns | Summary |
| --- | --- | --- |
| [01-task5-input.md](/tasks/task5/ai/01-task5-input.md) | 1 | **Author's input:** the assignment text for task 5 (bottlenecks from real measurements, the weakest module moved to a library with DI) |
| [02-scope-answers.md](/tasks/task5/ai/02-scope-answers.md) | 1–2 | Scope questions; **author's input:** a `Makefile` with the usual scenarios and load tests, kept out of CI; any tool stack; a generated journal with many transactions over years in real commodities priced through pricehist; heavy widgets that aggregate a year or more; the library's scope is discussed only once the bottlenecks are clear |
| [03-measurements.md](/tasks/task5/ai/03-measurements.md) | 3–9 | **Author's input:** no pause between price requests for now; profile and audit first; the defaults stand (about 30 commodities, 10 years, about 50k transactions). Then the tooling is built, the baseline is run, a save on the large journal kills the server at 4 GB, and the bottleneck audit is drafted |
| [04-rates-library.md](/tasks/task5/ai/04-rates-library.md) | 10–15 | The fix for the daily rates is proposed from probes on the large journal; **author's input:** recomputing from the first changed price and one run per CPU are fine; questions on the prices-only probe (not only for perf: the server's own probe) and on CSV instead of JSON (same table, 81 MB → 3 MB per currency); then "go ahead": the `packages/rates` library, ADRs 0035–0036, and the measurements after the move |
| [05-assistant-check-cost.md](/tasks/task5/ai/05-assistant-check-cost.md) | 16–19 | **Author's input:** could the assistant's widget iteration get too slow on large journals; which widgets could be heavy to draw; why the 5 s query limit while rows are unlimited. Answers: checks run over 12 months and the built-in widgets aggregate, so the cost is small next to a model round; the 5 s limit stops runaway queries and is the same as on the page. **Author's input:** most queries should work on all-time ranges, but checking that is deferred |
| [06-acceptance-and-docs.md](/tasks/task5/ai/06-acceptance-and-docs.md) | 20–25 | **Author's input:** accept ADRs 0035–0036; the Claude marker in task 4's `DEFENSE.md` covered the author's own words, moved; README and `AGENTS.md` updated; the question whether transactions are rebuilt from the changed date too (no: only the rates; transactions depend on the whole journal) |
