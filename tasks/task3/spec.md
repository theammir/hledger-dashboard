> 🤖 Written by AI from the author's explicit and implicit acceptance criteria: [tasks/task3/ai/10-own-acceptance-criteria.md](/tasks/task3/ai/10-own-acceptance-criteria.md) (explicit), [tasks/task3/ai/01-task3-input.md](/tasks/task3/ai/01-task3-input.md) and [tasks/task3/ai/02-scope-answers.md](/tasks/task3/ai/02-scope-answers.md) (implicit); reviewed by the author.

# Task 3: Specification

## Intent

Show that the dashboard is tested at every level, and that the tests check what they
cover: unit, integration against the started server and its real dependencies, E2E
in a browser, and mutation testing. One command starts everything and runs all of it.
The project is bundled as a Docker image, which those tests run against.

## Scope

- **Coverage** of critical logic, measured on branches, reported per file and not
  gated ([ADR 0031](/adr/0031-coverage-reported-not-gated.md)).
- **Unit:** `server/src/view/format.ts`, every case of its formatters and of
  `encodedNumber`, in `server/test/format.test.ts`.
- **Integration and E2E** against the Docker image, or a host process while tests
  are written ([ADR 0030](/adr/0030-integration-and-e2e-tests-against-the-docker-image.md)).
  Only `pricehist` is faked. The assistant is left out: a fake model would test only
  the fake ([tasks/task3/ai/03-mutation-scope-and-assistant-answers.md](/tasks/task3/ai/03-mutation-scope-and-assistant-answers.md)).
- **Mutation testing** with Stryker on `format.ts` and on a critical module,
  `server/src/domain/prices-journal.ts`, which decides what the server writes into the
  journal; a report classifies each surviving mutant as a real gap, equivalent, or
  acceptable.
- **Later:** CI, tests in the hooks, prices from real sources in tests, the assistant
  against a real model in tests (it has `pnpm eval`, ADR 0027).

## Components / modules

![Test layers](/tasks/task3/diagrams/test-layers.svg)

- `Dockerfile`: hledger, pricehist and git from the Nix flake, the built server, and
  `web/dist` served from the API's port.
- `server/test/`: unit and in-process tests (existing), run by `pnpm test`.
- `tests/integration/`: `node:test` over HTTP against a base URL.
- `tests/e2e/`: Playwright on the web app against the same base URL.
- `tests/support/`: starts the container (or a host process) on a temporary data
  directory with a bare journal remote and the fake `pricehist`, and waits for
  `/api/health`.
- `server/stryker.config.json` and `tasks/task3/mutation.md`: the run and its report.

## Data

n/a for this assignment: no new entities. Tests use the generated fixture journal in
`server/fixtures/journal/`, pushed to a fresh bare remote per run.

## Key scenarios

| #   | Layer       | Steps                                                                                                                         | Result                                                              |
| --- | ----------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| T1  | one command | `pnpm test:all`: unit with coverage, image build, container start (migrations on an empty volume), integration, E2E, teardown | One exit code; coverage gaps listed                                 |
| I1  | integration | Restart the container on the same volume                                                                                      | Widgets and settings kept; ingest of the same revision skipped      |
| I2  | integration | Save a file; push a commit to the remote and call `POST /api/sync` (three times)                                              | The save is pushed; one more run, not three; process id in the logs |
| E1  | E2E         | Open the dashboard, drill into a pie slice and back, switch the main currency                                                 | Tiles redraw with the new level and currency                        |
| E2  | E2E         | Edit a journal file in the editor and save; push from outside and press Sync                                                  | The commit reaches the remote; the dashboard shows the pushed data  |
| E3  | E2E         | Add a currency in the commodities file, pick its price source in the prices panel, test it and refresh                        | Fake prices fetched; the currency can be chosen as main             |
| E4  | E2E         | Save over a file changed elsewhere                                                                                            | The editor shows the 409 conflict                                   |

## Acceptance criteria

The author's own criteria
([tasks/task3/ai/10-own-acceptance-criteria.md](/tasks/task3/ai/10-own-acceptance-criteria.md)):

- [ ] AC1: A mutation report exists: [tasks/task3/mutation.md](/tasks/task3/mutation.md),
      from `pnpm test:mutation`, with the scores and every surviving mutant classified.
- [ ] AC2: The file agreed on, `server/src/view/format.ts`, is fully covered by tests:
      100% of its lines and branches by `server/test/format.test.ts`.
- [ ] AC3: The ADRs in question,
      [0030](/adr/0030-integration-and-e2e-tests-against-the-docker-image.md) and
      [0031](/adr/0031-coverage-reported-not-gated.md), are fully implemented, and
      handed off to the author for testing, review and verification. For 0030: the
      Docker image, `pnpm test:all`, integration tests I1–I2 and E2E tests E1–E4
      against the container, with only `pricehist` faked. For 0031: `pnpm test`
      reports branch coverage per file and lists files below 80%, without failing.
- [ ] AC4: The usual checks and validations pass: `pnpm verify` and `pnpm test:all`.
