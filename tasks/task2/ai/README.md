# Task 2: AI trace index

Each file covers one topic. **🧑 Human** blocks are the author's words verbatim;
**🤖 AI** blocks are generated. Files 01–03 hold the author's input saved by hand
before the spec was drafted; the exported chat turns are added at the end of the task.

| File | Turns | Summary |
| --- | --- | --- |
| [01-task2-input.md](/tasks/task2/ai/01-task2-input.md) | 1 | **Author's input:** assignment text for task 2 (static-data prototype, layers, logging by process id, DI, global error handler) |
| [02-scope-answers.md](/tasks/task2/ai/02-scope-answers.md) | 2–3 | **Author's answers:** two stages in one task (test journal, then real DB); the preset widget list; widgets must allow new aggregations and custom visuals |
| [03-sync-and-architecture-answers.md](/tasks/task2/ai/03-sync-and-architecture-answers.md) | 4–6 | Author's question on sync idempotency; approval of the revision-keyed single-flight sync and of the layers, DI, logging and error design |
| [04-feedback-uuidv7-and-widgets.md](/tasks/task2/ai/04-feedback-uuidv7-and-widgets.md) | 7–8 | **Author's feedback** on the draft: process ids become UUIDv7; doubt about what ECharts and an LLM can do with the widget format; draft and amendment committed separately |
| [05-spike-widget-format.md](/tasks/task2/ai/05-spike-widget-format.md) | 9–10 | Results of the throwaway widget-format spike (presets, parity with hledger, LLM-generated widgets), screenshots in `tasks/task2/ai/05-spike/`; author asks to fold the findings into ADR 0013 |
| [06-domain-input.md](/tasks/task2/ai/06-domain-input.md) | 11 | **Author's input** for the domain spec: account structure, savings and expense rate, liability signs, commodity `kind` tag, rate explorer windows |
| [07-orm-adr-input.md](/tasks/task2/ai/07-orm-adr-input.md) | 12 | **Author's request** for an ADR on the query builder or ORM, if any (drafted as ADR 0015) |
| [08-plan-and-sql-limits.md](/tasks/task2/ai/08-plan-and-sql-limits.md) | 13–17 | Author's question on limiting widget SQL (left as is for now); ADR 0015 accepted; the plan is removed and its decisions recorded in the spec and the domain spec |
| [09-feedback-tests-in-hooks.md](/tasks/task2/ai/09-feedback-tests-in-hooks.md) | 18 | **Author's feedback:** tests leave the git hooks until CI exists |
| [10-dashboard-variables-input.md](/tasks/task2/ai/10-dashboard-variables-input.md) | 19–21 | **Author's input:** the weekly savings rate looks broken; widgets should own their aggregation period and focus each other on click (drafted as ADR 0016) |
| [11-adr-amendments-answers.md](/tasks/task2/ai/11-adr-amendments-answers.md) | 22–23 | Author's question on amending accepted ADRs; answer: an `amended by` status, and the widget format kept current in the domain spec |
| [12-stage-b-prices-and-webhooks-answers.md](/tasks/task2/ai/12-stage-b-prices-and-webhooks-answers.md) | 24–28 | **Author's answers** for stage B: price sources set in the dashboard, fetched from the day after the latest `P` record, `prices.journal` kept sorted by day; webhooks from Forgejo and GitHub; ADR 0017 accepted |
| [13-feedback-rate-charts.md](/tasks/task2/ai/13-feedback-rate-charts.md) | 29–38 | **Author's feedback:** the rates widget looked mocked and read ~100 UAH per USD; indexing to 100 was the agent's assumption; one commodity per chart, all but the main currency shown, each hidden individually and saved with the layout (ADR 0018, accepted); sections with their own grid, collapsed by default if set (ADR 0019, accepted) |
| [14-feedback-focus-chip.md](/tasks/task2/ai/14-feedback-focus-chip.md) | 39 | **Author's feedback:** the focus chip appeared on its own row and shifted the page; no chips and no focus range shown for now |
| [15-spending-breakdown-input.md](/tasks/task2/ai/15-spending-breakdown-input.md) | 40–41 | **Author's input:** the spending widget gets a breakdown of the same accounts as bars beside the pie, largest first, with money labels |
| [16-ai-assistant-input.md](/tasks/task2/ai/16-ai-assistant-input.md) | 42 | **Author's input:** an AI assistant over any OpenAI-compatible API (OpenRouter first), a prompt per widget and section, a tool to read single widgets, structured output that adds, replaces or removes widgets (drafted as ADR 0020) |
| [17-ai-assistant-preview-answers.md](/tasks/task2/ai/17-ai-assistant-preview-answers.md) | 43–44 | **Author's answers:** proposed changes are a live, usable preview refined by further prompts, each of which sees only the current draft; the model is set in the environment only; account names may go to the provider; the feature moves into task 2; ADR 0020 accepted |
| [18-amend-0016-and-save-guard-input.md](/tasks/task2/ai/18-amend-0016-and-save-guard-input.md) | 45–46 | **Author's input:** amend ADR 0016 for the hidden chips (ADR 0021, accepted); guard the commodity Save against a second click |
| [19-task1-diagrams-input.md](/tasks/task2/ai/19-task1-diagrams-input.md) | 47–48 | **Author's input:** bring the task 1 architecture diagrams, then the task 1 spec, up to date with the AI provider and the rest of what is built; DEFENSE untouched |
| [20-feedback-assistant-in-use.md](/tasks/task2/ai/20-feedback-assistant-in-use.md) | 49 | **Author's feedback** after using the assistant with a real model: broken label templates, a runtime SQL error the model never saw, a pie of accounts instead of commodities, a return chart that counted purchases, an unrelated widget replaced; asks about an audit of model calls and whether the format can express it |
