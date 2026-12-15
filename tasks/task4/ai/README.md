# Task 4: AI trace index

Each file covers one topic. **🧑 Human** blocks are the author's words verbatim;
**🤖 AI** blocks are generated. File 01 holds the author's input saved by hand
before the spec was drafted; the exported chat turns are added at the end of the task.

| File | Turns | Summary |
| --- | --- | --- |
| [01-task4-input.md](/tasks/task4/ai/01-task4-input.md) | 1 | **Author's input:** assignment text for task 4 (CI that blocks the merge, CD to staging, an audit that CI fails on violations, migrations without downtime, blue-green, `/version`) |
| [02-tag-task3.md](/tasks/task4/ai/02-tag-task3.md) | 2 | Author asks to tag task 3 and update the README before the scope is discussed |
| [03-scope-answers.md](/tasks/task4/ai/03-scope-answers.md) | 3 | **Author's answers:** how `state.duckdb` migrates; blue-green makes little sense for one user; every commit conventional, PR titles free; `/version`; staging on a VPS over plain HTTP, with its own test journal taken from the dev environment; assistant off |
| [04-blue-green-and-vps.md](/tasks/task4/ai/04-blue-green-and-vps.md) | 4 | **Author's answers:** blue-green out of scope (one writer, one instance); maybe a webhook for an instant deploy; ARM VPS with Docker, a 5-digit port, manual one-time setup; branch protection allowed; staging uses the repo's test journal |
| [05-deploy-webhook.md](/tasks/task4/ai/05-deploy-webhook.md) | 5 | Author confirms: the deploy is triggered by a webhook from CI, not by a timer on the VPS |
| [06-environment-parity.md](/tasks/task4/ai/06-environment-parity.md) | 6–8 | Why CI runs in `nix develop` and not a Docker container; the author notes darwin-arm64 vs linux-arm64 bugs and asks to keep dev, CI and staging on one environment |
| [07-double-build.md](/tasks/task4/ai/07-double-build.md) | 9–11 | Author asks to apply both changes (the image's Node from the flake, deploy the tested image), then how to avoid building the image twice; author picks the layer cache only |
| [08-acceptance.md](/tasks/task4/ai/08-acceptance.md) | 12–13 | **Author's input:** acceptance criteria come from the assignment, plus reachability and operational state of staging; author accepts ADRs 0032–0034, a public GHCR package and commitlint |
| [09-cloudflare.md](/tasks/task4/ai/09-cloudflare.md) | 14–15 | **Author's input:** the VPS address must not be public; the author puts a Cloudflare proxy in front of the agreed port for TLS |
| [10-staging-host.md](/tasks/task4/ai/10-staging-host.md) | 16–19 | **Author's input:** staging at `https://hledger.ammir.dev` (AC4 amended from `http://<vps>:18787`); the agent may set up the VPS over SSH, branch protection and the first PR; a teardown script for the VPS too. The first CI run found a git identity bug on Linux |
| [11-merge-prep.md](/tasks/task4/ai/11-merge-prep.md) | 20–25 | **Author's input:** one PR with all of task 4, referencing a PR that CI refuses; staging only from `master`, so no manual deploy trigger and fixes follow the merge; fill in DEFENSE.md references; drop commitlint's `subject-case` rule after it rejected `docs(task4): DEFENSE.md` |
| [12-first-deploy.md](/tasks/task4/ai/12-first-deploy.md) | 26–28 | First `master` deploy is red: the webhook refused the signature; **author's input:** the setup script ran without the secret file and generated its own; new secret, deploy re-run, staging checked; author confirms PR #4 is merged |
| [13-author-acceptance-criteria.md](/tasks/task4/ai/13-author-acceptance-criteria.md) | after submission: task 5 turns 30–32 | **Author's input:** acceptance criteria come only from the author (`AGENTS.md` rule); the author's own criteria for task 4 replace the AI-drafted ones and are checked against the assignment; **author's input:** reword them as suggested, revise the spec header, renumber the references in `DEFENSE.md`; push on a separate branch |
