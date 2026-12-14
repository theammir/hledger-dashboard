# Task 5: AI trace index

Each file covers one topic. **🧑 Human** blocks are the author's words verbatim;
**🤖 AI** blocks are generated. File 01 holds the author's input saved by hand
before the spec was drafted; the exported chat turns are added as the task goes.

| File | Turns | Summary |
| --- | --- | --- |
| [01-task5-input.md](/tasks/task5/ai/01-task5-input.md) | 1 | **Author's input:** the assignment text for task 5 (bottlenecks from real measurements, the weakest module moved to a library with DI) |
| [02-scope-answers.md](/tasks/task5/ai/02-scope-answers.md) | 1–2 | Scope questions; **author's input:** a `Makefile` with the usual scenarios and load tests, kept out of CI; any tool stack; a generated journal with many transactions over years in real commodities priced through pricehist; heavy widgets that aggregate a year or more; the library's scope is discussed only once the bottlenecks are clear |
| [03-measurements.md](/tasks/task5/ai/03-measurements.md) | 3–9 | **Author's input:** no pause between price requests for now; profile and audit first; the defaults stand (about 30 commodities, 10 years, about 50k transactions). Then the tooling is built, the baseline is run, a save on the large journal kills the server at 4 GB, and the bottleneck audit is drafted |
