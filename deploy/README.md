> 🤖 Drafted by AI from [adr/0033-cd-to-a-vps-through-a-signed-webhook.md](/adr/0033-cd-to-a-vps-through-a-signed-webhook.md); reviewed by the author.

# Staging deploy

A push to `master` deploys itself (ADR 0033): CI tests the image, pushes it to GHCR
as `ghcr.io/theammir/hledger-dashboard:sha-<sha>`, and posts a signed request to a
webhook on the VPS. The webhook runs [deploy/deploy.sh](/deploy/deploy.sh), which
swaps the container and rolls back if the new one does not get ready. CI then waits
until `/version` returns the commit.

CI never connects to the VPS another way: no SSH, no database access. The VPS needs
no GitHub credentials, because the package is public.

| File                                              | What it is                                                                                                           |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| [deploy/hooks.yaml](/deploy/hooks.yaml)           | The hook for [adnanh/webhook](https://github.com/adnanh/webhook): checks the signature, passes `sha` and `sentAt` on |
| [deploy/deploy.sh](/deploy/deploy.sh)             | Pull, stop, back up `state.duckdb`, start, wait for `/api/ready`, roll back on failure                               |
| [deploy/setup-vps.sh](/deploy/setup-vps.sh)       | The one-time setup below, safe to run again                                                                          |
| [deploy/teardown-vps.sh](/deploy/teardown-vps.sh) | Undoes the setup and every deploy (see the end of this file)                                                         |

## What staging runs

- The container `hledger-dashboard-staging` on `127.0.0.1:18787`, data in the Docker
  volume `hledger-dashboard-staging-data`.
- The test journal built into the image: no `JOURNAL_REMOTE`, so the server seeds a
  git remote inside the volume, and edits made on staging survive deploys.
- No `AI_API_KEY` (the assistant is off) and no `SYNC_WEBHOOK_SECRET`.
- Backups of `state.duckdb` from before each deploy in the volume's `backups/`
  folder, the last 10 kept.
- The webhook on `127.0.0.1:9000`, as the user `hledger-deploy`.

Neither port is public. The reverse proxy already on the VPS serves both under one
name, behind Cloudflare (set up outside this repository,
[tasks/task4/ai/09-cloudflare.md](/tasks/task4/ai/09-cloudflare.md)):

| Public URL                      | Forwarded to                   |
| ------------------------------- | ------------------------------ |
| `https://<staging host>/`       | `http://127.0.0.1:18787`       |
| `https://<staging host>/hooks/` | `http://127.0.0.1:9000/hooks/` |

## One-time setup on the VPS

[deploy/setup-vps.sh](/deploy/setup-vps.sh) does it, as root, from a copy of this
folder: it installs adnanh/webhook (Debian's `webhook` package), creates the
`hledger-deploy` user in the `docker` group, installs `hooks.yaml` and `deploy.sh`
under `/opt/hledger-dashboard/deploy/` owned by root, writes the secret to
`/etc/hledger-deploy.env`, and starts the `hledger-deploy-webhook` service.

```sh
scp -r deploy <vps>:hledger-deploy
ssh -t <vps> sudo hledger-deploy/setup-vps.sh [secret-file]
```

Run it again whenever `deploy/` changes; it keeps the secret. The deploy's output
goes to the service's journal: `journalctl -u hledger-deploy-webhook`.

Then, in the GitHub repository (Settings → Secrets and variables → Actions):

| Secret               | Value                                                   |
| -------------------- | ------------------------------------------------------- |
| `DEPLOY_HOOK_URL`    | `https://<staging host>`, without `/hooks/deploy`       |
| `DEPLOY_HOOK_SECRET` | The secret in `/etc/hledger-deploy.env`                 |
| `STAGING_URL`        | `https://<staging host>`, which CI polls for `/version` |

The VPS's address is never written in the repository or in a workflow.

The first deploy creates the container and the volume. To check the hook without
deploying, send a request with a wrong signature: webhook refuses it (`500` for a
wrong signature, `403` for none) and runs nothing.

## Removing staging

[deploy/teardown-vps.sh](/deploy/teardown-vps.sh) undoes the setup and every deploy:
the service, the secret, `/opt/hledger-dashboard`, the `hledger-deploy` user, the
container and its images.

```sh
ssh -t <vps> sudo hledger-deploy/teardown-vps.sh [--data] [--package]
```

The data volume stays unless `--data` is given, and the `webhook` package unless
`--package` is. The GitHub secrets, the proxy host and the DNS record are removed by
hand.
