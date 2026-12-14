> 🤖 Drafted by AI from [tasks/task4/ai/01-task4-input.md](/tasks/task4/ai/01-task4-input.md), [tasks/task4/ai/03-scope-answers.md](/tasks/task4/ai/03-scope-answers.md), [tasks/task4/ai/04-blue-green-and-vps.md](/tasks/task4/ai/04-blue-green-and-vps.md) and [tasks/task4/ai/05-deploy-webhook.md](/tasks/task4/ai/05-deploy-webhook.md); reviewed by the author.

# 0033. CD to a VPS: an image in GHCR, deployed by a signed webhook

- Status: accepted
- Date: 2026-12-14
- Assignment: task4

## Context

Task 4 asks that a commit to `master` deploys itself to a staging environment
reachable from the internet. Staging is the author's ARM VPS with Docker, served
over plain HTTP on a 5-digit port; it runs the test journal built into the image,
with the assistant off ([tasks/task4/ai/03-scope-answers.md](/tasks/task4/ai/03-scope-answers.md),
[tasks/task4/ai/04-blue-green-and-vps.md](/tasks/task4/ai/04-blue-green-and-vps.md)).
The CI runner must not reach the staging database, and GitHub Actions must not SSH
into the machine. Migrations run when the container starts, the same way everywhere
(ADR 0034). Task 5 needs `/version` to return the deployed commit's SHA.

## Decision Drivers

- A push to `master` reaches staging without a person, and CI can show it did.
- No SSH from Actions; no CI access to the database or the volume.
- Deploy right after the image exists, not on a timer
  ([tasks/task4/ai/05-deploy-webhook.md](/tasks/task4/ai/05-deploy-webhook.md)).
- The same image and start-up path on staging as on a future production.
- The image that is deployed is the image that passed the tests, not a second build
  of the same commit
  ([tasks/task4/ai/06-environment-parity.md](/tasks/task4/ai/06-environment-parity.md)).
- Little to run on the VPS; the one-time setup is done by hand.

## Considered Options

### Option A: the VPS polls the registry (timer or Watchtower)

- Pro: nothing listens on the VPS for deploys; no secret leaves GitHub.
- Con: the deploy waits for the next poll; the author asked for a deploy right after
  the build.

### Option B: CI calls a webhook on the VPS, signed with a shared secret

- Pro: the deploy starts as soon as the image is pushed; the request carries only the
  commit SHA, and the VPS pulls the image itself.
- Pro: a signature (HMAC-SHA256 over the body) and a timestamp keep a forged or
  replayed request from deploying, even over plain HTTP; the worst a replay can do
  is deploy a SHA that was already built.
- Con: one more port and a small service on the VPS.

### Option C: a platform that deploys from an API (Fly.io, Render, Railway)

- Pro: health checks and rollbacks built in.
- Con: the author has a VPS for this; a platform adds an account and a bill, and its
  volume rules (one machine, one volume) would still rule out two instances.

### Option D: a self-hosted Actions runner on the VPS

- Pro: no webhook.
- Con: the CI runner would then sit next to the staging database, which the task
  forbids.

## Decision

Chosen: **Option B**, because it deploys right after the build, keeps every
connection going from GitHub to the VPS over HTTP (no SSH), and keeps the runner away
from the data.

**Build once.** The deploy is part of the CI workflow (ADR 0032), on a push to
`master` only. There the `test-all` job builds the image on GitHub's ARM runner
(`ubuntu-24.04-arm`) with the commit SHA as a build argument, runs `pnpm test:all`
against that image, and only if it passes pushes the same image to GHCR as
`ghcr.io/theammir/hledger-dashboard:sha-<sha>` and `:staging`. Within the `master`
run the image is built once, so staging runs the exact image the tests ran. The
`deploy` job waits for `check`, `test` and `test-all`. The package is public, so the
VPS needs no registry credentials; only the `test-all` job on `master` gets the token
that may write packages.

**Cheap rebuild on `master`.** A PR's run builds the same tree once already, but
the merge commit has a new SHA, so `master` builds again. To keep that build short,
`ARG GIT_SHA` is the last instruction of the Dockerfile and the build uses the GitHub
Actions layer cache (`cache-from`/`cache-to: type=gha`): on `master` every layer comes
from the PR's build and only the layer with the SHA is new. Reusing the PR's image
instead (tagging it by tree hash, with "branches must be up to date") was weighed
and left out: it moves the SHA from the image to run time and needs PR runs to
push packages, for a few minutes saved per merge
([tasks/task4/ai/07-double-build.md](/tasks/task4/ai/07-double-build.md)). A merge
queue would test the exact merge commit, but GitHub offers it only to repositories
owned by an organization.

**`/version`.** The image sets `GIT_SHA` from the build argument; `GET /version`
returns `{ "sha": "<40 hex>" }`, and `unknown` for a local build.

**Deploy.** The `deploy` job then sends `POST http://<vps>:<hook port>/hooks/deploy` with
`{ "sha", "sentAt" }` and an `X-Signature: sha256=<hmac>` header. On the VPS,
[adnanh/webhook](https://github.com/adnanh/webhook) (a systemd service) checks the
signature and runs `deploy/deploy.sh`, which:

1. refuses a SHA that is not 40 hex characters, or a `sentAt` older than 5 minutes;
2. pulls `sha-<sha>` while the old container still serves; then stops the old
   container and copies `state.duckdb` to a backup;
3. starts the new container on the same volume and waits for `/api/ready` (ADR 0034);
4. if it does not get ready in time, stops it, restores the backup and starts the
   previous image again.

The `deploy` job finally polls `http://<vps>:<port>/version` until it returns the pushed
SHA, so a green deploy run is the proof that staging serves the commit.

**Secrets.** `DEPLOY_HOOK_URL` and `DEPLOY_HOOK_SECRET` in GitHub; the same secret
in the webhook's config on the VPS. Nothing else from the VPS is known to GitHub.

## Consequences

- Positive: `master` is on staging minutes after the merge, with the run as evidence;
  `/version` gives task 5 the deployed SHA.
- Positive: a failed start does not leave staging down: the previous image and data
  come back.
- Negative / trade-off: the image a PR's run tested is not the one deployed: the
  merge commit has its own SHA, so `master` builds its own image, mostly from the
  layer cache, and `test:all` runs twice per change, once on the PR and once on
  `master`.
- Negative / trade-off: each deploy stops the old container before the new one
  starts (one writer to `state.duckdb`, ADR 0034); staging is down for those seconds.
- Negative / trade-off: the containers serve plain HTTP. TLS, and keeping the VPS's
  address out of public view, come from the author's Cloudflare proxy in front of the
  port, set up outside this repository
  ([tasks/task4/ai/09-cloudflare.md](/tasks/task4/ai/09-cloudflare.md)). The
  signature still protects the deploy hook if a request reaches it some other way.
- Follow-up: `deploy/README.md` describes the one-time setup (webhook service,
  secret, volume, ports), done by hand on the author's instruction.
