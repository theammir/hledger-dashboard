# DEFENSE — Завдання 3: Тестування

## Що я реалізував (1–2 речення):

Інтеграційні, мутаційні та e2e тести на реально розгорнутій системі.

## Топ-3, де я «зрізав кути» / знайшов і виправив (проти spec):

<!-- References are filled in by Claude -->

- Один з мутаційних тестів виявив поведінку, яку я спочатку вважав неправильним дефолтом, але врешті погодився, що вона є прийнятною.
  - Питання і згода: [06-pln-valuation-and-older-tests.md:8](/tasks/task3/ai/06-pln-valuation-and-older-tests.md?plain=1#L8), [06-pln-valuation-and-older-tests.md:20](/tasks/task3/ai/06-pln-valuation-and-older-tests.md?plain=1#L20).
  - Поведінка: проводка оцінюється за курсом дати проводки
    ([schema.ts:45](/server/src/adapters/duckdb/schema.ts?plain=1#L45)), а hledger не конвертує суму до
    першої ціни валюти; тому PLN без історії цін дає 0 за 2025 рік.
  - Тест, що її фіксує: [cache.test.ts:125](/server/test/cache.test.ts?plain=1#L125); перевірка внесеною
    помилкою `JOIN` → `LEFT JOIN`: [test-audit.md:56](/tasks/task3/test-audit.md?plain=1#L56); коміт [`10f1bb7`](https://github.com/theammir/hledger-dashboard/commit/10f1bb7).
    E3 перевіряє курс PLN лише за останні дні: [currency.spec.ts:59](/tests/e2e/currency.spec.ts?plain=1#L59), коміт [`4705866`](https://github.com/theammir/hledger-dashboard/commit/4705866).
- Переформулювавши пункт завдання про аудит топ-3 зелених тестів, які можна підсилити, я попросив також провести аудит тестів, які є слабкими, бо перевіряють не властивість, а її окремий випадок.
  - Мій запит: [05-test-audit.md:13](/tasks/task3/ai/05-test-audit.md?plain=1#L13); старі тести: [06-pln-valuation-and-older-tests.md:24](/tasks/task3/ai/06-pln-valuation-and-older-tests.md?plain=1#L24);
    перевірка міркувань агента: [07-check-the-reasoning.md:8](/tasks/task3/ai/07-check-the-reasoning.md?plain=1#L8).
  - Результат: звіт [tasks/task3/test-audit.md](/tasks/task3/test-audit.md): 40 переписаних тестів,
    кожен перевірено внесеною помилкою (старий пропускав, новий падає); 3 спершу не
    трималися і виправлені, коміт [`e3db691`](https://github.com/theammir/hledger-dashboard/commit/e3db691).
  - Знайдені баги: форматери показували `" "`, `[]`, `true`, `Infinity` як суми, коміт [`2acbe16`](https://github.com/theammir/hledger-dashboard/commit/2acbe16);
    панель синхронізації не показувала запуск довший за 1.5 с, коміт [`6915596`](https://github.com/theammir/hledger-dashboard/commit/6915596);
    мутант, хибно класифікований як еквівалентний: [mutation.md:62](/tasks/task3/mutation.md?plain=1#L62).
  - Коміти тестів task 3: [`2acbe16`](https://github.com/theammir/hledger-dashboard/commit/2acbe16), [`0145029`](https://github.com/theammir/hledger-dashboard/commit/0145029), [`d01e3f3`](https://github.com/theammir/hledger-dashboard/commit/d01e3f3), [`4705866`](https://github.com/theammir/hledger-dashboard/commit/4705866);
    старих тестів: [`77e2abe`](https://github.com/theammir/hledger-dashboard/commit/77e2abe), [`10f1bb7`](https://github.com/theammir/hledger-dashboard/commit/10f1bb7), [`7847e27`](https://github.com/theammir/hledger-dashboard/commit/7847e27).
- Під час виконання роботи, я змінив системні налаштування npm, додавши `min-release-age` (5 днів). Дві залежності були релізнуті у цьому вікні -- я запропонував ігнорувати коміт і пуш хуки сьогодні, але потім просто даунгрейднув версії.
  - Обговорення: [10-own-acceptance-criteria.md:21](/tasks/task3/ai/10-own-acceptance-criteria.md?plain=1#L21), [10-own-acceptance-criteria.md:27](/tasks/task3/ai/10-own-acceptance-criteria.md?plain=1#L27), [10-own-acceptance-criteria.md:37](/tasks/task3/ai/10-own-acceptance-criteria.md?plain=1#L37).
  - Політика pnpm `minimumReleaseAge` = 7200 хв відхилила `electron-to-chromium@1.5.505` і
    `node-releases@2.0.68` (транзитивні залежності Stryker через `browserslist`).
  - Коміт без хуків: [`f118f4d`](https://github.com/theammir/hledger-dashboard/commit/f118f4d); заміна лише цих двох записів у `pnpm-lock.yaml` на
    1.5.504 і 2.0.67, з хуками: [`e62cdd5`](https://github.com/theammir/hledger-dashboard/commit/e62cdd5).

<!--  -->

## Ключове рішення — які альтернативи зважив і чому обрав цю (ADR):

Для інтеграційних тестів написав `Dockerfile`, хоча для власних потреб вже маю
`flake.nix`. Таким чином розгортати систему буде простіше. Усі дані для тестів
є повноцінними (дані у БД беруться з тестових журналів). AI-функціонал і
фейковий OpenAI-сумісний сервер не включені у скоуп тестування (у майбутньому
можна розширити, але основна складність функціоналу наразі виходить з
непередбачуваності виводу).

<!-- This section is filled in by Claude -->

- Мої рішення: Dockerfile [02-scope-answers.md:26](/tasks/task3/ai/02-scope-answers.md?plain=1#L26); без асистента і фейкового сервера
  моделі [03-mutation-scope-and-assistant-answers.md:10](/tasks/task3/ai/03-mutation-scope-and-assistant-answers.md?plain=1#L10); прийняття ADR [04-accept-0030-0031.md:9](/tasks/task3/ai/04-accept-0030-0031.md?plain=1#L9).
- [ADR 0030](/adr/0030-integration-and-e2e-tests-against-the-docker-image.md): варіанти —
  in-process тести, хост-процес, Docker-образ, Testcontainers/Compose; обрано образ, хост-процес
  лишився швидким циклом під час написання тестів. Фейковий лише `pricehist`
  ([tests/support/fake-pricehist.mjs](/tests/support/fake-pricehist.mjs)); асистент поза тестами,
  [0030-integration-and-e2e-tests-against-the-docker-image.md:84](/adr/0030-integration-and-e2e-tests-against-the-docker-image.md?plain=1#L84).
- [ADR 0031](/adr/0031-coverage-reported-not-gated.md): покриття звітується, а не блокує;
  файли нижче 80% гілок перелічуються ([server/scripts/coverage-gaps.ts](/server/scripts/coverage-gaps.ts)).
- Образ: [Dockerfile](/Dockerfile), інструменти з флейка [flake.nix:34](/flake.nix?plain=1#L34); запуск сервера
  або контейнера для тестів: [tests/support/server.ts](/tests/support/server.ts).
- Дані: тестовий журнал [server/fixtures/journal/](/server/fixtures/journal/), на кожен
  запуск — новий bare-репозиторій ([tests/support/remote.ts](/tests/support/remote.ts)).
- Коміти: ADR [`5f162f4`](https://github.com/theammir/hledger-dashboard/commit/5f162f4), [`64667fb`](https://github.com/theammir/hledger-dashboard/commit/64667fb); образ і інтеграційні тести [`4e3a803`](https://github.com/theammir/hledger-dashboard/commit/4e3a803);
  E2E і `pnpm test:all` [`e845b7e`](https://github.com/theammir/hledger-dashboard/commit/e845b7e); мутаційне тестування [`da16f8b`](https://github.com/theammir/hledger-dashboard/commit/da16f8b), звіт [`c4290a3`](https://github.com/theammir/hledger-dashboard/commit/c4290a3).

<!--  -->

## Перевірка (на реально запущеній системі)

<!-- This section is filled in by Claude -->

Перевірено на коміті `4bf3dbc`. Інтеграційні та E2E тести працюють проти зібраного
Docker-образу на порожньому томі, з тестовим журналом у новому bare-репозиторії
([ADR 0030](/adr/0030-integration-and-e2e-tests-against-the-docker-image.md)).

| Команда                                                   | Результат                                                                                                                                                                                                                                                                             |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm install --frozen-lockfile`                          | ок; lockfile проходить політику `minimumReleaseAge`                                                                                                                                                                                                                                   |
| `pnpm verify`                                             | exit 0: Biome — 238 файлів без зауважень; `svelte-check` — 0 помилок; тести server 309/309, web 14/14; покриття 89.1% гілок і 98.8% рядків, 9 файлів нижче 80% гілок (звіт, не гейт)                                                                                                  |
| покриття `server/src/view/format.ts`                      | 100% рядків, гілок і функцій ([server/test/format.test.ts](/server/test/format.test.ts))                                                                                                                                                                                              |
| `pnpm test:all` ([tests/run.ts](/tests/run.ts))           | exit 0 за ~100 с: unit з покриттям (37 с), образ Docker (45 с), інтеграційні I1–I2 2/2 проти контейнера (5 с), E2E E1–E4 6/6 у Chromium проти контейнера (14 с)                                                                                                                       |
| `pnpm test:mutation`                                      | `format.ts` 97.6% (82 вбито, 2 вижили), `prices-journal.ts` 92.8% (174 + 5 таймаутів вбито, 10 вижили, 4 без покриття); кожен вцілілий класифікований у [tasks/task3/mutation.md](/tasks/task3/mutation.md)                                                                           |
| `docker run -p 8791:8787 hledger-dashboard:test` + `curl` | старт за 3 с; `/api/health` — 200 `{"ok":true,"hledger":"1.52.4"}` із `x-process-id`; `/` віддає веб-застосунок; `/api/dashboard` — 8 віджетів, дані 2024-01-01..2025-12-29                                                                                                           |
| переписані тести проти внесених помилок                   | 40 тестів: старі пропускали помилку, нові падають; 3 спершу не трималися і виправлені ([tasks/task3/test-audit.md](/tasks/task3/test-audit.md))                                                                                                                                       |
| `git commit` / `git push`                                 | pre-commit: Biome; pre-push: check, typecheck, build ([lefthook.yml](/lefthook.yml)) — пройшли на [`e62cdd5`](https://github.com/theammir/hledger-dashboard/commit/e62cdd5); [`f118f4d`](https://github.com/theammir/hledger-dashboard/commit/f118f4d) зроблено без хуків (див. вище) |

Тести: [server/test/](/server/test/), [tests/integration/](/tests/integration/),
[tests/e2e/](/tests/e2e/); перелік перевірок за рівнями: [standards/checks.md](/standards/checks.md).

<!--  -->

## Здача: (а) посилання на GitHub PR; (б) цей заповнений DEFENSE.

https://github.com/theammir/hledger-dashboard/pull/3
