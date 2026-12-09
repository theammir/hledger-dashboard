# Task 2 · 21 · Author's report: the server no longer starts

The author's message, verbatim (2026-12-09, jcode session), after the widget checks
were made stricter in commit `8f9d063`.

## 🧑 Human (author), 03:44 UTC

> running the server fails with:       "stack":
>           ZodError: [
>             {
>               "code": "custom",
>               "path": [
>                 "definition",
>                 "view",
>                 "echarts",
>                 "series",
>                 0,
>                 "label",
>                 "formatter"
>               ],
>               "message": "\"{@amount|money}\": ECharts templates take no format; write {@amount}, or use a whole \"$fmt:…\" string as the formatter"
>             }
>           ]
>               at file:///Users/theammir/labs/nodejs/server/src/adapters/duckdb/state.ts:139:59
>               at Array.map (<anonymous>)
>               at select (file:///Users/theammir/labs/nodejs/server/src/adapters/duckdb/state.ts:139:39)
>               at async Promise.all (index 0)
>               at async seedPresets (file:///Users/theammir/labs/nodejs/server/src/app/widgets.ts:165:31)
>               at async file:///Users/theammir/labs/nodejs/server/src/main.ts:100:3
>               at async file:///Users/theammir/labs/nodejs/server/src/main.ts:98:1
>       "name": "ZodError"
>     }

The agent had put the new check of view strings into the zod schema, which the
state store also uses to read every stored widget. The widget "Non‑currency assets",
saved before the check existed, could no longer be read. The check moved to the save
path (`viewProblems`, called by the widget editor's and the assistant's checks), and
a test reads such a widget through the schema.
