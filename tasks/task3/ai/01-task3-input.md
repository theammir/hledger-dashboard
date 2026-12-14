# Task 3 · 01 · Assignment input

The author's message that opened task 3, verbatim (2026-12-11 00:31 UTC, jcode
session). Saved before any spec work, as required by [AGENTS.md](/AGENTS.md). The
agent's replies are exported separately.

## 🧑 Human (author)

Task 3: Мета: unit + інтеграційні + E2E + мутаційне тестування.

Що зробити:
• Передумова: розумне покриття критичної логіки (гілки, не лише рядки).
• Unit-тести: достатньо одного невеликого модуля, покритого повністю (усі його випадки) — мета показати вміння, а не покрити всю програму. Інтеграційні (з підняттям залежностей: БД, HTTP-сервер), E2E.
• Одна команда (напр. make test) піднімає все потрібне (БД/Docker, міграції, сервіс) і запускає всі тести.
• Мутаційне тестування (Stryker / PIT / mutmut / cosmic-ray). Звіт: класифікувати вижилих мутантів (реальна прогалина / еквівалентний / прийнятний).
