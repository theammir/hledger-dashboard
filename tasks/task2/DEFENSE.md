# DEFENSE — Завдання 2: Робочий застосунок (Прототип -> БД)

## Що я реалізував (1–2 речення):

Початкова реалізація системи для трекінгу фінансів з декларативними віджетами
та AI-асистентом для їхнього створення. Повноцінна реалізація редактора з LSP
не увійшла у пріоритети прототипу, але базовий функціонал реалізований.

P. S. Я трохи затягнув з поняттям "прототип" і 130+ комітів розслідував, як
краще реалізувати написання віджетів дешевими ЛЛМками.

## Топ-3, де я «зрізав кути» / знайшов і виправив (проти spec):

where do i even begin...

<!-- References are filled in by Claude -->

- Початкової реалізації асистента не було достатньо для отримання робочих
  віджетів, тому з десяток разів я просив агента дебажити помилки, з якими він
  стикався. Агент пропонував фіксити їх точковими рішеннями, але я наполягав на
  визначенні конкретного флоу, в який можна додавати фікси і підказки за потреби.
  - Точкові фікси: [20-feedback-assistant-in-use.md:8](/tasks/task2/ai/20-feedback-assistant-in-use.md?plain=1#L8), [22-feedback-drilldown-twice.md:8](/tasks/task2/ai/22-feedback-drilldown-twice.md?plain=1#L8),
    [27-feedback-breakdown-draws-nothing.md:12](/tasks/task2/ai/27-feedback-breakdown-draws-nothing.md?plain=1#L12), [36-feedback-bar-without-axes.md:8](/tasks/task2/ai/36-feedback-bar-without-axes.md?plain=1#L8);
    коміти [`468df68`](https://github.com/theammir/hledger-dashboard/commit/468df68), [`3ddf7f7`](https://github.com/theammir/hledger-dashboard/commit/3ddf7f7), [`09ca627`](https://github.com/theammir/hledger-dashboard/commit/09ca627);
    ще одна точкова пропозиція агента (перевірка календаря): [41-feedback-guide-every-widget-kind.md:17](/tasks/task2/ai/41-feedback-guide-every-widget-kind.md?plain=1#L17).
  - Моя вимога: [38-feedback-catches-and-assistant-checks.md:28](/tasks/task2/ai/38-feedback-catches-and-assistant-checks.md?plain=1#L28), [38-feedback-catches-and-assistant-checks.md:37](/tasks/task2/ai/38-feedback-catches-and-assistant-checks.md?plain=1#L37),
    [41-feedback-guide-every-widget-kind.md:23](/tasks/task2/ai/41-feedback-guide-every-widget-kind.md?plain=1#L23).
  - Результат: [ADR 0027](/adr/0027-one-check-pipeline-for-widgets-and-drafts.md) (один конвеєр перевірок,
    рендер на сервері, eval на фіксованому наборі запитів), [ADR 0029](/adr/0029-assistant-reads-examples-and-echarts-docs.md)
    (приклади і документація ECharts); [server/src/app/checks.ts](/server/src/app/checks.ts),
    [server/src/domain/checks/](/server/src/domain/checks/), [server/evals/requests.json](/server/evals/requests.json);
    коміти [`153ca3d`](https://github.com/theammir/hledger-dashboard/commit/153ca3d), [`a3a9299`](https://github.com/theammir/hledger-dashboard/commit/a3a9299), [`51e8263`](https://github.com/theammir/hledger-dashboard/commit/51e8263).
- Агент не дотримався вимоги тримати сирий SQL в одному місці, хоча і для
  тривіальних викликів.
  - Вимога: [ADR 0015](/adr/0015-no-orm-sql-in-adapters.md); знахідка аудиту, яку я передав на виправлення:
    [38-feedback-catches-and-assistant-checks.md:69](/tasks/task2/ai/38-feedback-catches-and-assistant-checks.md?plain=1#L69).
  - Результат: SQL перенесено в адаптер кешу, правило перевіряє
    [server/test/architecture.test.ts:155](/server/test/architecture.test.ts?plain=1#L155); коміт [`f75970d`](https://github.com/theammir/hledger-dashboard/commit/f75970d).
- Початкова імплементація фронтенду містила ці довбані pills у рандомних місцях
  для відображення стану, це ж ну, бє. Хоча б не пульсували.
  - Мій фідбек: [14-feedback-focus-chip.md:8](/tasks/task2/ai/14-feedback-focus-chip.md?plain=1#L8), [18-amend-0016-and-save-guard-input.md:11](/tasks/task2/ai/18-amend-0016-and-save-guard-input.md?plain=1#L11).
  - Результат: [ADR 0021](/adr/0021-dashboard-variables-not-shown-as-chips.md) (змінює [ADR 0016](/adr/0016-widget-buckets-and-dashboard-variables.md));
    коміт [`d9e108d`](https://github.com/theammir/hledger-dashboard/commit/d9e108d).

<!--  -->

## Ключове рішення — які альтернативи зважив і чому обрав цю (ADR):

Основна проблема із сервісом -- AI-assistant, який має створювати юзабельні
результати дешевими модельками. Я вибрав модель на OpenRouter в їхньому топі за
швидкістю. Вона минулорічна і доволі тупенька.

Початковий флоу був: надати тули для отримання коду існуючих віджетів і для
пропонування змін, дати json schema віджету і кілька підказок.

З тих пір у контекст додався: більш детальний фідбек для моделі на основі
кількох раундів перевірок, антипатерни, підказки для конкретних помилок, тул
для пересування і ресайзу віджетів без їхньої зміни, скорочення uuid віджетів
до коротких (інколи ЛЛМка не могла переписати символ-у-символ uuid з власного
контексту), тул для отримання документації компонента або його параметрів.

Також бібліотека ECharts була в якийсь момент продубльована як серверна
залежність, щоб перевірити, чи віджет взагалі рендериться.

Чи я на правильному шляху це питання відкрите.

<!-- This section is filled in by Claude -->

Модель: `openai/gpt-oss-120b`, [41-feedback-guide-every-widget-kind.md:12](/tasks/task2/ai/41-feedback-guide-every-widget-kind.md?plain=1#L12).

- Початковий флоу: [ADR 0020](/adr/0020-ai-widget-assistant.md); тули в
  [server/src/app/assist.ts](/server/src/app/assist.ts), підказки в
  [server/src/app/assist-prompt.ts](/server/src/app/assist-prompt.ts); коміт [`4e3aff4`](https://github.com/theammir/hledger-dashboard/commit/4e3aff4).
- Фідбек на основі кількох раундів перевірок: модель бачить рядки свого віджета,
  [ADR 0022](/adr/0022-assistant-traces-usage-and-result-feedback.md), коміт [`b075384`](https://github.com/theammir/hledger-dashboard/commit/b075384);
  один конвеєр перевірок, [ADR 0027](/adr/0027-one-check-pipeline-for-widgets-and-drafts.md), коміт [`153ca3d`](https://github.com/theammir/hledger-dashboard/commit/153ca3d).
- Антипатерни і підказки для конкретних помилок: 23 іменовані перевірки в
  [server/src/domain/checks/](/server/src/domain/checks/), правила в розділі «Widget format»
  [tasks/task2/domain.md](/tasks/task2/domain.md#widget-format); розділ «The view» у
  [server/src/app/assist-prompt.ts:99](/server/src/app/assist-prompt.ts?plain=1#L99).
- Пересування і ресайз без зміни віджета: [32-feedback-resize-needs-whole-definition.md:9](/tasks/task2/ai/32-feedback-resize-needs-whole-definition.md?plain=1#L9),
  [ADR 0024](/adr/0024-assistant-moves-widgets-and-checks-overlap.md), коміт [`42c7163`](https://github.com/theammir/hledger-dashboard/commit/42c7163).
- Короткі id віджетів: [34-feedback-mistyped-widget-id.md:8](/tasks/task2/ai/34-feedback-mistyped-widget-id.md?plain=1#L8),
  [ADR 0025](/adr/0025-short-widget-ids-for-the-model.md), коміт [`545f525`](https://github.com/theammir/hledger-dashboard/commit/545f525).
- Документація компонента і приклади: [41-feedback-guide-every-widget-kind.md:32](/tasks/task2/ai/41-feedback-guide-every-widget-kind.md?plain=1#L32),
  [ADR 0029](/adr/0029-assistant-reads-examples-and-echarts-docs.md); знімок документації
  [server/vendor/echarts-docs/](/server/vendor/echarts-docs/README.md), тули в
  [server/src/app/reference.ts](/server/src/app/reference.ts), приклади в
  [server/src/presets/examples.ts](/server/src/presets/examples.ts); коміти [`c96c0d4`](https://github.com/theammir/hledger-dashboard/commit/c96c0d4), [`a3a9299`](https://github.com/theammir/hledger-dashboard/commit/a3a9299).
- ECharts на сервері: [38-feedback-catches-and-assistant-checks.md:45](/tasks/task2/ai/38-feedback-catches-and-assistant-checks.md?plain=1#L45),
  [ADR 0027](/adr/0027-one-check-pipeline-for-widgets-and-drafts.md),
  [server/src/adapters/echarts/draw.ts](/server/src/adapters/echarts/draw.ts).
- Як міряю, чи на правильному шляху: `pnpm eval` на 15 запитах із
  [server/evals/requests.json](/server/evals/requests.json) ([ADR 0027](/adr/0027-one-check-pipeline-for-widgets-and-drafts.md)); результати в таблиці нижче.
  Читабельність віджета автоматично не перевіряється (ADR 0027, Option E).

<!--  -->

## Перевірка (на реально запущеній системі)

<!-- This section is filled in by Claude -->

Перевірено на коміті `1392f00` (ендпоінта `/version` немає). Сервер запущено зі
збірки на чистому `DATA_DIR`, тобто на тестовому журналі з
[server/fixtures/journal/](/server/fixtures/journal/) у локальному git-репозиторії
(етап B: DuckDB на диску).

| Команда                                                                            | Результат                                                                                                                                                                                                       |
| ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm install --frozen-lockfile`                                                   | ок, lockfile актуальний                                                                                                                                                                                         |
| `pnpm verify`                                                                      | exit 0: Biome — 212 файлів без зауважень; `svelte-check` — 0 помилок; тести server 272/272, web 14/14; збірка web 35.7 KB gzip + ECharts 370 KB gzip                                                            |
| `pnpm build && DATA_DIR=… PORT=8790 node server/dist/main.js` + `curl /api/health` | `{"ok":true,"hledger":"1.52.4"}`, HTTP 200, заголовок `x-process-id`                                                                                                                                            |
| UC1: `POST /api/widgets/:id/data` для кожного з 8 віджетів                         | кожен повертає рядки (від 1 до 1089)                                                                                                                                                                            |
| UC3: `PUT /api/settings/main-currency` з `VOO`, потім `USD`                        | 422 «VOO is not a currency in the journal»; потім 200, `version: 2`                                                                                                                                             |
| UC4: `PUT /api/widgets/:id` з `version: 99`                                        | 409 `problem+json`, `code: conflict`, `processId`                                                                                                                                                               |
| UC4: `POST /api/widgets` з `SELECT nope FROM posting`                              | 422, помилка DuckDB на `query.sql`                                                                                                                                                                              |
| UC5: `PUT /api/journal/files/2025.journal` зі старим `If-Match`                    | 409 «The journal changed since you opened it»                                                                                                                                                                   |
| UC5: те саме з незбалансованою транзакцією                                         | 422, `2025.journal:692-694` і повідомлення hledger                                                                                                                                                              |
| UC5: коректне збереження з `X-Process-Id`                                          | 200, нова ревізія `395d7a4`, той самий id у відповіді; у `logs/2026-12-11.jsonl` три рядки з ним: `http.request`, `journal.save.done`, `ingest.done`                                                            |
| UC6: три `POST /api/sync` підряд                                                   | 202 ×3 (`running: false`, `true`, `true`); у `/api/sync/runs` рівно два нові запуски, обидва `skipped` (HEAD вже в кеші)                                                                                        |
| перезапуск сервера на тому ж `DATA_DIR`                                            | налаштування `version: 3` і 8 віджетів збереглись; стартовий ingest для `395d7a4` — `ingest.skipped`                                                                                                            |
| `pnpm eval` (Claude Haiku, 15 запитів)                                             | до ADR 0029: 14/15 віджетів, 40 раундів, 873k токенів промпту; після: 15/15, 48 раундів, 1 129k токенів                                                                                                         |
| `git commit` / `git push`                                                          | pre-commit: Biome на staged-файлах; pre-push: check, typecheck, build ([lefthook.yml](/lefthook.yml)); тести — у `pnpm verify` ([09-feedback-tests-in-hooks.md](/tasks/task2/ai/09-feedback-tests-in-hooks.md)) |

Тести: [server/test/](/server/test/), архітектурні правила:
[server/test/architecture.test.ts](/server/test/architecture.test.ts); перелік
перевірок: [standards/checks.md](/standards/checks.md).

## Здача: (а) посилання на GitHub PR; (б) цей заповнений DEFENSE.

https://github.com/theammir/hledger-dashboard/pull/2
