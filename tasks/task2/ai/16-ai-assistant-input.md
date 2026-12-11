# Task 2 · 16 · Author's input on the AI widget assistant

The author's message, verbatim (2026-12-08, jcode session). LLM-generated widgets
were listed under "Later" in [tasks/task2/spec.md](/tasks/task2/spec.md); this
message brings them into task 2.

## 🧑 Human (author), 22:53 UTC

> Ok, I think it will take quick enough to plan and implement the AI feature: I want to introduce an inference provider into the architecture, that the user can authenticate with an api key in the env. Specifically i'm thinking of making use of an openrouter key, but i think the goal is to have any openai-compatible inference apis working for BYOK. When the user has the api key and the model configured, each widget and each section get a button that open a natural prompt area for what to add, remove or adjust. I'm thinking that it would be useful to give the model the general contents of the current section with a tool to explore specific widgets, just so that their declaration doesn't pollute the context. But i'm not sure how heavy it would be to maintain a loop with tool support. Ultimately the model has to provide structured output that adds, replaces or removes a widget's code, or generally a widget from a section. Then the widget is automatically refreshed. I will pick quick and cheap models for this task.
