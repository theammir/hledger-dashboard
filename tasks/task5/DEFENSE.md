# DEFENSE — Завдання 5: Перформанс і винесення бібліотеки

## Що я реалізував (1–2 речення):

Провів аудит швидкодії системи з великими журналами (50к транзакцій протягом 10
років). Виніс, спростив і оптимізував критичний функціонал.

## Топ-3, де я «зрізав кути» / знайшов і виправив (проти spec):

<!-- References are filled in by Claude -->

- AI-функціонал не включений у перформанс тестування, бо сам інференс
  непередбачуваний і займає більшість часу, коли SQL-запити після їхньої
  генерації у перспективі займають не більше секунди.
  - Асистент поза скоупом: [spec.md:27](/tasks/task5/spec.md?plain=1#L27). Питання і відповідь:
    [05-assistant-check-cost.md:15](/tasks/task5/ai/05-assistant-check-cost.md?plain=1#L15).
  - Найповільніший запит віджета на 10y — 43 мс у DuckDB, 80–140 мс у контейнері
    ([bottlenecks.md:103](/tasks/task5/bottlenecks.md?plain=1#L103),
    [звіт бази](/perf/results/7ea8fd0-10y-explain.md)); чому перевірки асистента не
    ботлнек: [bottlenecks.md:108](/tasks/task5/bottlenecks.md?plain=1#L108).
- Рейт ліміти сторонніх сервісів для отримання цін не вважаються потенціальним
  боттлнеком, бо навіть у великому журналі активів скінчення кількість, і кожен з
  них додає лише один запит у серію. Конкретно для Yahoo Finance, звідки беруться
  ціни більшості активів, строгих лімітів станом на зараз бути не має.
  - Питання про ліміти Yahoo:
    [02-scope-answers.md:69](/tasks/task5/ai/02-scope-answers.md?plain=1#L69); без паузи між запитами
    за спеком: [spec.md:17](/tasks/task5/spec.md?plain=1#L17).
  - `make prices`: 28 тікерів за 10 років підряд за ~27 с, жодної відмови
    ([bottlenecks.md:116](/tasks/task5/bottlenecks.md?plain=1#L116)). Застосунок шле по одному запиту
    на актив, по черзі, від останньої відомої ціни:
    [prices.ts:225](/server/src/app/prices.ts?plain=1#L225).
- Було піднято питання про ще кілька юзкейсів для оптимізації (перевірка
  SQL-запиту на повноу діапазоні дат, віджети що мають рендерити багато
  інформації) які погоджено наразі не вавжати проблемою.
  - Обговорення: віджети з великою кількістю рядків
    [05-assistant-check-cost.md:45](/tasks/task5/ai/05-assistant-check-cost.md?plain=1#L45), ліміт 5 с проти
    необмежених рядків [05-assistant-check-cost.md:70](/tasks/task5/ai/05-assistant-check-cost.md?plain=1#L70),
    відкладено [05-assistant-check-cost.md:95](/tasks/task5/ai/05-assistant-check-cost.md?plain=1#L95).
  - Записано як відомий пропуск: перевірка бере 12 місяців, а сторінка дає й увесь
    час ([bottlenecks.md:108](/tasks/task5/bottlenecks.md?plain=1#L108)); коміт
    [`ff710b0`](https://github.com/theammir/hledger-dashboard/commit/ff710b0).

<!--  -->

## Ключове рішення — які альтернативи зважив і чому обрав цю (ADR):

Імплементовані оптимізації були в основному low handing fruit після проведеного
перф-тестування. Було вирішено оптимізувати парсинг цін (перечитувати журнал
лише з дня зміненої ціни), але не транзакцій (треба враховувати складнішу
залежність між журналами, плюс hledger все одно оперуватиме над всім деревом
файлів). Також вирішено оптимізувати час обробки, замінивши формат виводу з
json на csv, полегшивши серверу парсинг і конвертацію.

<!-- This section is filled in by Claude -->

- Мої рішення: відповіді на пропозицію
  [04-rates-library.md:89](/tasks/task5/ai/04-rates-library.md?plain=1#L89), «go ahead»
  [04-rates-library.md:122](/tasks/task5/ai/04-rates-library.md?plain=1#L122); транзакції не
  інкрементальні [06-acceptance-and-docs.md:103](/tasks/task5/ai/06-acceptance-and-docs.md?plain=1#L103),
  [06-acceptance-and-docs.md:121](/tasks/task5/ai/06-acceptance-and-docs.md?plain=1#L121); прийняття ADR
  [06-acceptance-and-docs.md:15](/tasks/task5/ai/06-acceptance-and-docs.md?plain=1#L15), коміт
  [`3ad3c10`](https://github.com/theammir/hledger-dashboard/commit/3ad3c10).
- Де ботлнеки: аудит [bottlenecks.md](/tasks/task5/bottlenecks.md). До змін: старт 116 с, 81% —
  курси ([bottlenecks.md:48](/tasks/task5/bottlenecks.md?plain=1#L48)); збереження вбиває сервер
  при 4 ГБ ([bottlenecks.md:69](/tasks/task5/bottlenecks.md?plain=1#L69)).
- [ADR 0036](/adr/0036-rates-from-first-changed-price.md), доповнює ADR 0006: варіанти — лише
  дешевші прогони hledger ([0036:35](/adr/0036-rates-from-first-changed-price.md?plain=1#L35)), перерахунок
  від першої зміненої ціни ([0036:43](/adr/0036-rates-from-first-changed-price.md?plain=1#L43)), курси в DuckDB
  замість `hledger -X` — відкинуто ([0036:62](/adr/0036-rates-from-first-changed-price.md?plain=1#L62)). Також:
  probe лише з цін без транзакцій, один прогон hledger на CPU. Реалізація: день початку
  перерахунку [plan.ts:78](/packages/rates/src/plan.ts?plain=1#L78), CSV замість JSON
  [probe.ts:33](/packages/rates/src/probe.ts?plain=1#L33), старі рядки лишаються в базі
  [cache.ts:286](/server/src/adapters/duckdb/cache.ts?plain=1#L286); коміт
  [`8eae0a8`](https://github.com/theammir/hledger-dashboard/commit/8eae0a8).
- [ADR 0035](/adr/0035-daily-rates-library-with-hledger-injected.md): варіанти — пакет із hledger,
  переданим як функція ([0035:33](/adr/0035-daily-rates-library-with-hledger-injected.md?plain=1#L33)),
  бібліотека на портах `Ledger` і `Cache`
  ([0035:52](/adr/0035-daily-rates-library-with-hledger-injected.md?plain=1#L52)), код лишається в сервері
  ([0035:63](/adr/0035-daily-rates-library-with-hledger-injected.md?plain=1#L63)). Контракт: `RunHledger`
  [contract.ts:68](/packages/rates/src/contract.ts?plain=1#L68), `Rates`
  [contract.ts:76](/packages/rates/src/contract.ts?plain=1#L76); бібліотека не імпортує нічого з
  сервера. Композиція лише в [main.ts:83](/server/src/main.ts?plain=1#L83); коміти
  [`2be79d2`](https://github.com/theammir/hledger-dashboard/commit/2be79d2),
  [`8534266`](https://github.com/theammir/hledger-dashboard/commit/8534266).

<!--  -->

## Перевірка (на реально запущеній системі)

<!-- This section is filled in by Claude -->

Образ з обмеженнями як на стейджингу (2 CPU, 4 ГБ), журнал 10y: 51 400 транзакцій, 29
активів, 72 471 ціна. До — коміт `7ea8fd0`, після — `bc1da0d`
([bottlenecks.md:155](/tasks/task5/bottlenecks.md?plain=1#L155)).

| Що (10y)                            | До                             | Після                           |
| ----------------------------------- | ------------------------------ | ------------------------------- |
| Старт до `/api/ready`               | 116 с, пік 3.4 ГБ              | 95 с, пік 1.8 ГБ                |
| Збереження файлу журналу            | вбито при 4 ГБ; 351 с при 7 ГБ | 61 с, пік 3.4 ГБ                |
| Sync now                            | вбито при 4 ГБ; 418 с при 7 ГБ | 72 с, пік 3.5 ГБ                |
| Курси при збереженні (лог)          | ~94 с на кожному інжесті       | 0.16 с, жодного запуску hledger |
| `parseHledgerJson` у профілі старту | 8.4 с                          | 1.8 с                           |

Звіти: [до](/perf/results/7ea8fd0-10y-load.md), [після](/perf/results/bc1da0d-10y-load.md),
профілі [до](/perf/results/7ea8fd0-10y-profile.md), [після](/perf/results/bc1da0d-10y-profile.md).
Команди: `make load`, `make profile` ([Makefile](/Makefile)).

| Що                                                                  | Результат                                                                                                                                                                                                                                                                 |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm verify` на `ab46f98`                                          | exit 0: Biome — 316 файлів без зауважень; `svelte-check` — 0 помилок; тести rates 18/18, server 318/318, web 14/14; покриття 89.3% гілок, 98.8% рядків                                                                                                                    |
| `pnpm test:all` на `bc1da0d`                                        | exit 0: образ зібрано з `packages/rates` (`--conditions=compiled`), інтеграційні 3/3, E2E 6/6 у Chromium проти контейнера                                                                                                                                                 |
| Інкремент дорівнює повному перерахунку                              | тест проти справжнього hledger, 10 кроків змін журналу ([rates.test.ts:133](/packages/rates/test/rates.test.ts?plain=1#L133)); навмисно зламаний день перерахунку тест ловить; те саме для інжесту сервера ([ingest.test.ts:79](/server/test/ingest.test.ts?plain=1#L79)) |
| CSV замість JSON без втрати точності                                | 110 400 значень UAH на 10y: з 10 знаками точно дорівнюють старим JSON-числам ([0036:78](/adr/0036-rates-from-first-changed-price.md?plain=1#L78))                                                                                                                         |
| CI на PR [#8](https://github.com/theammir/hledger-dashboard/pull/8) | CI_RESULT                                                                                                                                                                                                                                                                 |

<!--  -->

## Здача: (а) посилання на GitHub PR; (б) цей заповнений DEFENSE.

https://github.com/theammir/hledger-dashboard/pull/8
