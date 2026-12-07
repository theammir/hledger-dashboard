# DEFENSE — Завдання 1: Фундамент і структура застосунку

## Що я реалізував (1–2 речення):

Початковий brainstorming для персональної системи, що працює з
hledger-журналами (фінансовий трекінг), парсить їх, індексує, збирає метрики і
формує з них дешборд. Розуміння, що саме я хочу, і які підходи для мене не
спрацюють, у мене в основному було. Система оптимізована під легкість (~~js
notwithstanding~~), але розширюваність. Причому текстові дані залишаються під
контролем користувача.

## Топ-3, де я «зрізав кути» / знайшов і виправив (проти spec):

- Бекенду треба регулярно фетчити ціни ассетів і курси обміну валют. Агент
  думав, що трекання цих змін буде створювати зайвий шум, але мій особистий
  журнал вже містить ці дані, які я фетчу раз на тиждень чи два, тому я
  запропонував стейджити їх лише разом зі змінами користувача, але обовʼязково
  включити до репозиторію.
  - Припущення агента: [02-task1-input.md:71](/tasks/task1/ai/02-task1-input.md?plain=1#L71), [03-stack-answers.md:69](/tasks/task1/ai/03-stack-answers.md?plain=1#L69);
    моя правка: [04-sync-and-prices-answers.md:16](/tasks/task1/ai/04-sync-and-prices-answers.md?plain=1#L16), [04-sync-and-prices-answers.md:22](/tasks/task1/ai/04-sync-and-prices-answers.md?plain=1#L22).
  - Результат: [ADR 0008](/adr/0008-price-fetching.md), сценарії S1–S3 у
    [spec.md](/tasks/task1/spec.md#key-scenarios); коміт [`e706fc8`](https://github.com/theammir/hledger-dashboard/commit/e706fc8).
- Я сказав агенту, що я не хочу bloat. Він коректно інтерпретував це як "no
  React", але запропонував надто легку бібліотеку для діаграм, хоча я хочу
  повноцінну підтримку віджетів які мені захочеться додати у майбутньому. Ми
  зупинились на ECharts.
  - Припущення агента: [02-task1-input.md:52](/tasks/task1/ai/02-task1-input.md?plain=1#L52); мої вимоги: [03-stack-answers.md:16](/tasks/task1/ai/03-stack-answers.md?plain=1#L16),
    [04-sync-and-prices-answers.md:16](/tasks/task1/ai/04-sync-and-prices-answers.md?plain=1#L16); зміна: [03-stack-answers.md:34](/tasks/task1/ai/03-stack-answers.md?plain=1#L34).
  - Результат: [ADR 0005](/adr/0005-echarts-widgets.md); коміт [`e706fc8`](https://github.com/theammir/hledger-dashboard/commit/e706fc8).
- Я почав формування репозиторію зі скілла, що читає мої сесії у харнесі і
  виносить їх у окремі .md-файли. Деякі особисті дані просочились у трейси, я
  звернув на це увагу і сказав прогоняти їх через меншу ЛЛМку, яка пропонуватиме,
  що з трейсів треба редагувати.
  - Мій фідбек: [05-trace-feedback.md:16](/tasks/task1/ai/05-trace-feedback.md?plain=1#L16), [05-trace-feedback.md:78](/tasks/task1/ai/05-trace-feedback.md?plain=1#L78).
  - Результат: [export.mjs](/.agents/skills/ai-trace/export.mjs) , [review.sh](/.agents/skills/ai-trace/review.sh), правило в [AGENTS.md](/AGENTS.md#private-information-in-committed-files); коміт [`e706fc8`](https://github.com/theammir/hledger-dashboard/commit/e706fc8).

## Ключове рішення — які альтернативи зважив і чому обрав цю (ADR):

Мені потрібна була думка агента по двох питаннях: стек і БД.

Не люблю джаваскрипт без причини, тому бек можна було б написати на Go. Ну або
все на Расті... Проте одним з моїх критеріїв була підтримка LSP для hledger у
веб-редакторі (а єдиний LSP з уже написаних, який мене влаштовує, вже
використовує Node.js). Підтримувати бекенд на іншій мові для моїх потреб було б
більше морокою ніж жертвою заради оптимізації, і клод аргументував це чимось
про shared types, тому мій стек -- Node.js, TypeScript, Svelte, Hono.

ADR: [0001 Node + TS](/adr/0001-node-typescript-fullstack.md),
[0002 Hono](/adr/0002-hono-http-framework.md),
[0003 Svelte](/adr/0003-svelte-spa-frontend.md),
[0004 CodeMirror + hledger-lsp](/adr/0004-codemirror-editor-hledger-lsp.md).
Обговорення: [02-task1-input.md:22](/tasks/task1/ai/02-task1-input.md?plain=1#L22), [03-stack-answers.md:16](/tasks/task1/ai/03-stack-answers.md?plain=1#L16).

Щодо БД -- близько року тому я надихнувся
[статтею](https://memo.barrucadu.co.uk/personal-finance.html) Michael Walker,
де він описує свій підхід до трекінгу фінансів через звʼязку hledger +
Prometheus + Grafana + багато кронджоб і шелл-скриптів. Трекінг через
Prometheus має деякий сенс, бо метрики у часі тривіально інтегруються з
Grafana, але зберігати time-series db звучить як додатковий оверхед, до того ж
я хотів щоб текстові журнали були основним source of truth. Мені потрібно було
підтвердження від агента, що обробляти кожен раз всю історію транзакцій і
зберігати її у duckdb до наступної зміни у журналі не буде надто дорого для
багаторічної історії, і що метрики можна буде представляти у будь-якому
кастомному date range без суттєвої затримки. Я йому вірю, duckdb it is.

ADR: [0006 DuckDB як кеш, оцінка через hledger](/adr/0006-duckdb-derived-cache.md).
Підтвердження агента (замір: 10 років × 4 комодіті ≈ 146 мс на валюту
відображення): [03-stack-answers.md:57](/tasks/task1/ai/03-stack-answers.md?plain=1#L57); модель даних: [ER-діаграма](/tasks/task1/diagrams/data.svg).

## Перевірка (на реально запущеній системі): make \<ціль> → результат; версія /version: <sha>.

| Команда                                                                     | Результат                                                                                                     |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `pnpm install --frozen-lockfile`                                            | ок; встановлює git-хуки ([lefthook.yml](/lefthook.yml))                                                       |
| `pnpm verify`                                                               | exit 0: Biome — 41 файл без зауважень; `svelte-check` — 0 помилок; smoke-тест 1/1 pass; збірка web 16 KB gzip |
| `pnpm build && node server/dist/main.js` + `curl localhost:8787/api/health` | `{"ok":true,"hledger":"1.52.4"}`, HTTP 200                                                                    |
| те саме з `HLEDGER_BIN=/nonexistent`                                        | `{"ok":false,"error":"…ENOENT"}`, HTTP 503                                                                    |
| `git commit` / `git push`                                                   | pre-commit: Biome на staged-файлах; pre-push: check, typecheck, smoke, build — пройшли на пуші `83e2ab4`      |

Smoke-тест: [server/test/smoke.test.ts](/server/test/smoke.test.ts); перелік
перевірок: [standards/checks.md](/standards/checks.md).

## Здача: (а) посилання на GitHub PR; (б) цей заповнений DEFENSE.

https://github.com/theammir/hledger-dashboard/pull/1
