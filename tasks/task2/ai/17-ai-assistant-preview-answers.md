# Task 2 · 17 · Author's answers on previews for the AI assistant

The author's answer, verbatim (2026-12-08, jcode session), to the first draft of
[ADR 0020](/adr/0020-ai-widget-assistant.md). The agent had asked whether account
names may go to the provider, whether changes need a preview or an undo, whether the
model is chosen only in the environment, and whether the spec takes the feature
into task 2.

## 🧑 Human (author), 23:02 UTC

> Hmm, yes, i think previews are something we need, but the widget has to be fully interactable while in preview, and the preview should be allowed to iterate upon (the model call is not special cased, it just gets the new updated definition, at least i think it wouldn't hurt anything). Let's do model selection in env only for now.

The agent revised the ADR: proposed changes form a draft kept by the browser, drawn
live over the section and saved only on accept; each further prompt sends the draft
and the model sees the section as the preview shows it.

## 🧑 Human (author), 23:06 UTC

> yes, sending account names is fine. and we are moving the feature to task2, the next tasks are not business implementation related. i accept the adr

The agent marked ADR 0020 accepted and moved LLM-generated widgets from "Later"
into the task 2 spec.
