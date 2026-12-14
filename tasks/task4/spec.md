> 🤖 Written by AI from the author's explicit and implicit acceptance criteria: [tasks/task4/ai/01-task4-input.md](/tasks/task4/ai/01-task4-input.md) (the assignment), [tasks/task4/ai/03-scope-answers.md](/tasks/task4/ai/03-scope-answers.md), [tasks/task4/ai/04-blue-green-and-vps.md](/tasks/task4/ai/04-blue-green-and-vps.md), [tasks/task4/ai/05-deploy-webhook.md](/tasks/task4/ai/05-deploy-webhook.md) and [tasks/task4/ai/10-staging-host.md](/tasks/task4/ai/10-staging-host.md); reviewed by the author.

# Task 4: Specification

## Intent

Nothing reaches `master` unless CI is green, and whatever reaches `master` is
deployed to a staging server on the internet without a person. Staging shows which
commit it runs, and migrations change its data on start without long downtime.

## Scope

- **CI** on GitHub Actions in the Nix dev shell: format and lint, typecheck, build,
  unit tests, `pnpm test:all` (image, integration, E2E), and conventional commits on
  every commit of a PR; PR titles are free
  ([ADR 0032](/adr/0032-ci-on-github-actions-and-merge-policy.md)).
- **Merge policy:** `master` takes changes only through a PR whose four checks are
  green; this applies to the author too; merges are merge commits.
- **CD:** a push to `master` builds an ARM image tagged with the commit, pushes it to
  GHCR, and calls a signed webhook on the author's VPS, which deploys it; the app
  and the hook listen on localhost, behind the author's reverse proxy and Cloudflare
  at `https://hledger.ammir.dev`; staging runs the image's test journal with the
  assistant off ([ADR 0033](/adr/0033-cd-to-a-vps-through-a-signed-webhook.md)).
- **`/version`** returns the deployed commit's SHA (needed in task 5).
- **Migrations** of `state.duckdb` in four steps on start: structure, seed, data
  updates, indexes; `/api/ready` for readiness
  ([ADR 0034](/adr/0034-state-migrations-in-steps-no-blue-green.md)).
- **Audit:** each check is broken on purpose in a PR and shown failing and blocking.
- **Out of scope:** blue-green (one writer to `state.duckdb`, one instance; ADR 0034),
  TLS and a domain, production, the journal webhook on staging.

## Components / modules

![CI and CD](/tasks/task4/diagrams/ci-cd.svg)

- `.github/workflows/ci.yml`: jobs `check`, `test`, `test-all`, `commits` on PRs;
  on `master`, `test-all` pushes the image it tested to GHCR, and `deploy` calls the
  webhook and waits for `/version`.
- `Dockerfile`, `flake.nix`: the image's Node and its build stage come from the flake
  too (ADR 0032).
- `commitlint.config.js`: the conventional commits rule.
- `deploy/`: `hooks.json` and `deploy.sh` for the webhook service, and `README.md`
  with the one-time setup of the VPS.
- `server/src/http/`: `/version` and `/api/ready`; the migration runner gets steps
  3–4.

## Data

No new entities. `state.duckdb` gets one table per new migration step, like
`schema_migration`. Staging keeps its data in a Docker volume on the VPS; CI never
reads it.

## Key scenarios

| #   | Trigger                                                   | Result                                                                       |
| --- | --------------------------------------------------------- | ---------------------------------------------------------------------------- |
| C1  | A PR with a formatting error                              | `check` fails; the merge button is blocked                                   |
| C2  | A PR with a failing test                                  | `test` (or `test-all`) fails; blocked                                        |
| C3  | A PR with a commit message `fixed stuff`                  | `commits` fails; blocked                                                     |
| C4  | A clean PR                                                | All four checks green; the merge is allowed                                  |
| D1  | The merge of a PR into `master`                           | The deploy run pushes the image and calls the hook; `/version` shows its SHA |
| D2  | A new image whose server never gets ready                 | The deploy script restores the backup and the previous image                 |
| M1  | Start on a database with a pending migration of each step | Structure and seed before listening; data and index after; `/api/ready` 200  |

## Acceptance criteria

From the assignment, plus the reachability and operational state of staging
(AC4), which the author added.

- [ ] AC1: CI checks style, lint, build, tests and conventional commits; a PR into
      `master` cannot be merged until every check is green, for the author too.
- [ ] AC2: The audit shows CI failing on purpose-made violations (C1–C3), with links
      to the real runs.
- [ ] AC3: A commit to `master` deploys to staging without a person (D1), with a link
      to the real run; `/version` on staging returns that commit's SHA.
- [ ] AC4: Staging is reachable from the internet at `https://hledger.ammir.dev`
      (amended by the author from `http://<vps>:18787`; see
      [tasks/task4/ai/10-staging-host.md](/tasks/task4/ai/10-staging-host.md)) and
      operational: `/api/ready` answers 200, the dashboard shows the test journal,
      and an edit made on staging is still there after the next deploy.
- [ ] AC5: CI has no access to the staging database and no SSH to the VPS: its only
      way in is the signed deploy webhook.
- [ ] AC6: Structure migrations, seed, data updates and indexes run as separate
      steps on container start; data updates and indexes do not hold readiness (M1).
- [ ] AC7: ADRs 0032–0034 are implemented and handed off to the author for testing,
      review and verification; `pnpm verify`, `pnpm test:all` and CI on the task 4
      PR pass.
