# DEFENSE — Завдання 4: CI/CD і розгортання

## Що я реалізував (1–2 речення):

Налаштував CI + branch protection, CD на публічний стейджинг енв.

## Топ-3, де я «зрізав кути» / знайшов і виправив (проти spec):

<!-- References are filled in by Claude -->

- Початкова пропозиція агента для CD була скрипт, що пінгує реєстр раз на
  хвилину. Я запропонував слухати вебхук.
  - Обговорення: [04-blue-green-and-vps.md:10](/tasks/task4/ai/04-blue-green-and-vps.md?plain=1#L10),
    [05-deploy-webhook.md:8](/tasks/task4/ai/05-deploy-webhook.md?plain=1#L8); варіанти в
    [ADR 0033](/adr/0033-cd-to-a-vps-through-a-signed-webhook.md): опитування реєстру
    ([0033:34](/adr/0033-cd-to-a-vps-through-a-signed-webhook.md?plain=1#L34)) проти підписаного
    вебхука ([0033:40](/adr/0033-cd-to-a-vps-through-a-signed-webhook.md?plain=1#L40)).
  - Реалізація: job `deploy` шле `{sha, sentAt}` з HMAC-підписом
    ([ci.yml:110](/.github/workflows/ci.yml?plain=1#L110)); adnanh/webhook перевіряє підпис
    ([hooks.yaml:21](/deploy/hooks.yaml?plain=1#L21)) і запускає [deploy.sh](/deploy/deploy.sh):
    відмова на чужий SHA чи запит старший за 5 хв, бекап `state.duckdb`, очікування `/api/ready`,
    відкат ([deploy.sh:116](/deploy/deploy.sh?plain=1#L116)). Налаштування VPS одним скриптом:
    [setup-vps.sh](/deploy/setup-vps.sh), прибирання: [teardown-vps.sh](/deploy/teardown-vps.sh).
  - Коміти: [`50d4b5e`](https://github.com/theammir/hledger-dashboard/commit/50d4b5e), [`b5d68e5`](https://github.com/theammir/hledger-dashboard/commit/b5d68e5), [`275fabe`](https://github.com/theammir/hledger-dashboard/commit/275fabe); SIGTERM, щоб `docker stop` закривав
    базу чисто перед бекапом: [`6433893`](https://github.com/theammir/hledger-dashboard/commit/6433893).
- У hledger нема офіційних релізів під linux-arm64, тому на стейджингу може
  бути старіша версія, аніж на локальній системі користувача. На зараз це поки
  "зрізаний кут".
  - Обговорення: [06-environment-parity.md:38](/tasks/task4/ai/06-environment-parity.md?plain=1#L38),
    [06-environment-parity.md:62](/tasks/task4/ai/06-environment-parity.md?plain=1#L62); ризик записано в
    [ADR 0032](/adr/0032-ci-on-github-actions-and-merge-policy.md).
  - hledger, pricehist, git і тепер Node в образі беруться з того ж `flake.lock`, що й у дев-шеллі
    ([flake.nix:34](/flake.nix?plain=1#L34)), зібрані під linux-arm64; коміт [`b06ca3a`](https://github.com/theammir/hledger-dashboard/commit/b06ca3a).
  - Приклад різниці платформ, який впіймав CI: на Linux git без власного імені й пошти
    відмовляється робити коміт, тож збереження, якому потрібен rebase, падало як конфлікт; на macOS
    git вигадує ім'я з hostname, тому локально тест проходив. Червоний прогін
    [49265401765](https://github.com/theammir/hledger-dashboard/actions/runs/49265401765), виправлення з тестом [`f37fadc`](https://github.com/theammir/hledger-dashboard/commit/f37fadc). Та сама
    вада була б і в образі на стейджингу.
- Я хотів запобігти подвійному збиранню контейнера (перший раз в CI checks і
  другий на пуш у master), у якості дешевого рішення ми хотіли кешувати майже
  весь контейнер під час CI, окрім `GIT_SHA`, що оновлюється на мердж-коміті. Але
  вийшло лише будувати новий контейнер на основі минулого пушу у master.
  - Обговорення: [07-double-build.md:58](/tasks/task4/ai/07-double-build.md?plain=1#L58),
    вибір «C»: [07-double-build.md:86](/tasks/task4/ai/07-double-build.md?plain=1#L86);
    [ADR 0033:77](/adr/0033-cd-to-a-vps-through-a-signed-webhook.md?plain=1#L77).
  - `ARG GIT_SHA` — остання інструкція образу ([Dockerfile:76](/Dockerfile?plain=1#L76)), кеш шарів
    GitHub Actions ([test-image/action.yml:26](/.github/actions/test-image/action.yml?plain=1#L26)).
  - Чому лише від минулого пушу в master: кеш, записаний прогоном PR, доступний тільки цьому PR;
    прогін на `master` бачить кеш лише з `master`
    ([обмеження доступу до кешу](https://docs.github.com/en/actions/using-workflows/caching-dependencies-to-speed-up-workflows#restrictions-for-accessing-a-cache)).
    Перебудова образу на PR з теплим кешем: ~4.5 хв проти ~8 хв з холодним
    (прогони [49267105079](https://github.com/theammir/hledger-dashboard/actions/runs/49267105079) і [49265401765](https://github.com/theammir/hledger-dashboard/actions/runs/49265401765)).

<!--  -->

## Ключове рішення — які альтернативи зважив і чому обрав цю (ADR):

<!-- This section is filled in by Claude -->

Відмовився від blue-green: source of truth для даних, окрім локальних
налаштувань користувача і стану системи, знаходиться у текстових файлах, які
процесяться заново після кожної зміни у duckdb. Цей формат був спеціально
вибраний для однокористувацького дешборду. Був розглянутий і відкинутий варіант
ділити duckdb файли між двома інстансами на час деплою, і не давати записувати
у них, але тоді зникає сенс взагалі тримати availability.

Залежності у `Dockerfile` беруться з `flake.lock` і CI відбувається у `nix develop` шеллі -- ніколи так не пробував робити, але таким чином джерело
залежностей збігається з локальним дев-середовищем.

- Мої рішення: blue-green поза скоупом [03-scope-answers.md:10](/tasks/task4/ai/03-scope-answers.md?plain=1#L10),
  [04-blue-green-and-vps.md:10](/tasks/task4/ai/04-blue-green-and-vps.md?plain=1#L10); одне середовище для дев, CI і
  стейджингу [06-environment-parity.md:62](/tasks/task4/ai/06-environment-parity.md?plain=1#L62); прийняття ADR
  [08-acceptance.md:48](/tasks/task4/ai/08-acceptance.md?plain=1#L48), коміт [`88d0da0`](https://github.com/theammir/hledger-dashboard/commit/88d0da0).
- [ADR 0034](/adr/0034-state-migrations-in-steps-no-blue-green.md): blue-green із двома інстансами, де
  старий відмовляє в записі ([0034:55](/adr/0034-state-migrations-in-steps-no-blue-green.md?plain=1#L55)), проти
  stop-then-start з перевіркою готовності й відкатом. Міграції в чотири кроки: структура і seed до
  `listen`, оновлення даних та індекси після; `/api/ready` до першого інжесту. Коміти [`abe085f`](https://github.com/theammir/hledger-dashboard/commit/abe085f),
  `/version` [`08e684b`](https://github.com/theammir/hledger-dashboard/commit/08e684b).
- [ADR 0032](/adr/0032-ci-on-github-actions-and-merge-policy.md): варіанти — `nix develop`
  ([0032:35](/adr/0032-ci-on-github-actions-and-merge-policy.md?plain=1#L35)), `setup-node` з інструментами
  поодинці ([0032:44](/adr/0032-ci-on-github-actions-and-merge-policy.md?plain=1#L44)), інший CI-сервіс ([0032:51](/adr/0032-ci-on-github-actions-and-merge-policy.md?plain=1#L51)), jobs у
  Docker-контейнері ([0032:58](/adr/0032-ci-on-github-actions-and-merge-policy.md?plain=1#L58)). Кожен job входить у
  дев-шелл ([setup/action.yml](/.github/actions/setup/action.yml)); образ збирається через
  `nix develop --command` ([Dockerfile:35](/Dockerfile?plain=1#L35)) і бере Node з флейка; коміти
  [`b06ca3a`](https://github.com/theammir/hledger-dashboard/commit/b06ca3a), [`e88b338`](https://github.com/theammir/hledger-dashboard/commit/e88b338).
- Захист `master`: обов'язкові `check`, `test`, `test-all`, `commits`, також для адміна; без
  force-push і видалення; лише merge-коміти. Перелік перевірок: [standards/checks.md](/standards/checks.md).

<!--  -->

## Перевірка (на реально запущеній системі)

<!-- This section is filled in by Claude -->

Локально перевірено на коміті `7b17372`; CI — на [`5d9266d`](https://github.com/theammir/hledger-dashboard/commit/5d9266d) (після `7b17372` змінено лише
цей файл, трейси і правило `subject-case` у commitlint, [`ae418f5`](https://github.com/theammir/hledger-dashboard/commit/ae418f5)).

| Що                                                                                           | Результат                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm verify`                                                                                | exit 0: Biome — 253 файли без зауважень; `svelte-check` — 0 помилок; тести server і web 315/315; покриття 89.2% гілок, 98.8% рядків                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `GIT_SHA=… pnpm test:all` ([tests/run.ts](/tests/run.ts))                                    | exit 0: образ на Node з флейка (DuckDB працює з glibc флейка), інтеграційні I1–I3 3/3 (I3: `/api/ready`, відкладені міграції, `/version` = `GIT_SHA`), E2E 6/6 у Chromium проти контейнера                                                                                                                                                                                                                                                                                                                                                                   |
| CI на PR [#4](https://github.com/theammir/hledger-dashboard/pull/4)                          | прогін [49378021865](https://github.com/theammir/hledger-dashboard/actions/runs/49378021865) на `5d9266d`: `check`, `test`, `test-all`, `commits` — зелені, PR готовий до мержу                                                                                                                                                                                                                                                                                                                                                                              |
| CI на навмисно зламаному PR [#6](https://github.com/theammir/hledger-dashboard/pull/6) (AC2) | прогін [49373812226](https://github.com/theammir/hledger-dashboard/actions/runs/49373812226), PR `BLOCKED`: C1 неформатований файл → [`check`](https://github.com/theammir/hledger-dashboard/actions/runs/49373812226/job/151953530156) (`biome ci`); C2 код, що ламає тест `/version` → [`test`](https://github.com/theammir/hledger-dashboard/actions/runs/49373812226/job/151953530208); C3 коміт `added a comment` → [`commits`](https://github.com/theammir/hledger-dashboard/actions/runs/49373812226/job/151953529595), commitlint відхилив лише його |
| Справжній червоний прогін на PR #4                                                           | [49265401765](https://github.com/theammir/hledger-dashboard/actions/runs/49265401765): `test` на Linux — rebase без ідентичності git (виправлено [`f37fadc`](https://github.com/theammir/hledger-dashboard/commit/f37fadc))                                                                                                                                                                                                                                                                                                                                  |
| Захист `master` (`gh api …/branches/master/protection`)                                      | обов'язкові 4 перевірки, `enforce_admins: true`, force-push і видалення заборонені; у репозиторії дозволені лише merge-коміти                                                                                                                                                                                                                                                                                                                                                                                                                                |
| [deploy.sh](/deploy/deploy.sh) проти локального реєстру                                      | відмова на SHA не з 40 hex і на запит, старший за 400 с; перший деплой готовий за 2 с; повторний запит того ж SHA нічого не робить; образ, що не стає готовим за 180 с, — бекап `state.duckdb` повернуто, попередній образ знову відповідає, `/version` — старий SHA                                                                                                                                                                                                                                                                                         |
| [hooks.yaml](/deploy/hooks.yaml) під adnanh/webhook                                          | правильний підпис — 200 і скрипт отримав `sha`, `sentAt`; хибний підпис — 500, без підпису — 403; скрипт не запускався                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| VPS після [setup-vps.sh](/deploy/setup-vps.sh)                                               | сервіс `hledger-deploy-webhook` активний; непідписаний запит на `127.0.0.1:9000/hooks/deploy` — 403; `hledger.ammir.dev` резолвиться через Cloudflare                                                                                                                                                                                                                                                                                                                                                                                                        |
| CI без доступу до БД і SSH (AC5)                                                             | у [ci.yml](/.github/workflows/ci.yml) немає SSH і з'єднань з базою; до VPS — лише підписаний POST на `/hooks/deploy` і GET `/version`                                                                                                                                                                                                                                                                                                                                                                                                                        |

Деплой після мержу PR #4 (AC3, AC4), merge-коміт [`d7e8baf`](https://github.com/theammir/hledger-dashboard/commit/d7e8baf), прогін
[49379956915](https://github.com/theammir/hledger-dashboard/actions/runs/49379956915):

| Що                                       | Результат                                                                                                                                               |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `publish` на `master`                    | образ, що пройшов `test:all`, запушено як `ghcr.io/theammir/hledger-dashboard:sha-d7e8baf…` і `:staging`; анонімний pull працює (пакет публічний)       |
| `deploy`, спроба 1                       | червоний: вебхук відповів 500 — підпис не збігся, бо `setup-vps.sh` вперше запущено без файлу з секретом і він згенерував новий                         |
| `deploy`, спроба 2, після нового секрету | зелений за ~1 хв, без участі людини: вебхук прийняв запит, `deploy.sh` запустив образ, CI дочекався `/version`                                          |
| `https://hledger.ammir.dev/version`      | `{"sha":"d7e8bafaebb7e496451d601e5ac34d7802ff19c5"}`                                                                                                    |
| `/api/ready`                             | 200, `{"ready":true,"steps":{"ingest":"done","data":"done","index":"done"}}`                                                                            |
| `/` і `/api/dashboard`                   | веб-застосунок; 8 віджетів із тестового журналу                                                                                                         |
| `POST /hooks/deploy` без підпису         | 403                                                                                                                                                     |
| контейнер на VPS                         | `sha-d7e8baf…`, `healthy`, слухає лише `127.0.0.1:18787`                                                                                                |
| правка на стейджингу                     | коментар у `2025.journal` через API редактора, ревізія `b628525`; перевірка, що вона пережила наступний деплой, — у повідомленні тегу `task4-submitted` |

<!--  -->

## Здача: (а) посилання на GitHub PR; (б) цей заповнений DEFENSE.

https://github.com/theammir/hledger-dashboard/pull/4
