> 🤖 Drafted by AI from [adr/0033-cd-to-a-vps-through-a-signed-webhook.md](/adr/0033-cd-to-a-vps-through-a-signed-webhook.md); reviewed by the author.

# Staging deploy

A push to `master` deploys itself (ADR 0033): CI tests the image, pushes it to GHCR
as `ghcr.io/theammir/hledger-dashboard:sha-<sha>`, and posts a signed request to a
webhook on the VPS. The webhook runs [deploy/deploy.sh](/deploy/deploy.sh), which
swaps the container and rolls back if the new one does not get ready. CI then waits
until `/version` returns the commit.

CI never connects to the VPS another way: no SSH, no database access. The VPS needs
no GitHub credentials, because the package is public.

| File                                    | What it is                                                                                                           |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| [deploy/hooks.yaml](/deploy/hooks.yaml) | The hook for [adnanh/webhook](https://github.com/adnanh/webhook): checks the signature, passes `sha` and `sentAt` on |
| [deploy/deploy.sh](/deploy/deploy.sh)   | Pull, stop, back up `state.duckdb`, start, wait for `/api/ready`, roll back on failure                               |

## What staging runs

- The container `hledger-dashboard-staging`, port `18787` on the host, data in the
  Docker volume `hledger-dashboard-staging-data`.
- The test journal built into the image: no `JOURNAL_REMOTE`, so the server seeds a
  git remote inside the volume, and edits made on staging survive deploys.
- No `AI_API_KEY` (the assistant is off) and no `SYNC_WEBHOOK_SECRET`.
- Backups of `state.duckdb` from before each deploy in the volume's `backups/`
  folder, the last 10 kept.

## One-time setup on the VPS

Done by hand, once. It needs Docker, `curl`, `flock` and adnanh/webhook (packaged as
`webhook` in Debian and Ubuntu).

1. A user for deploys, allowed to run Docker:

   ```sh
   sudo useradd --system --create-home --groups docker hledger-deploy
   ```

2. The two files from this folder, owned by root so that the hook cannot rewrite
   them:

   ```sh
   sudo install -d /opt/hledger-dashboard/deploy
   sudo install -m 0644 deploy/hooks.yaml /opt/hledger-dashboard/deploy/
   sudo install -m 0755 deploy/deploy.sh /opt/hledger-dashboard/deploy/
   ```

   Copy them again whenever they change in the repository.

3. A shared secret, for the webhook and for GitHub:

   ```sh
   openssl rand -hex 32
   sudo install -m 0600 /dev/null /etc/hledger-deploy.env
   sudoedit /etc/hledger-deploy.env   # DEPLOY_HOOK_SECRET=<the secret>
   ```

4. The webhook as a systemd service, `/etc/systemd/system/hledger-deploy-webhook.service`:

   ```ini
   [Unit]
   Description=hledger-dashboard deploy webhook
   After=network-online.target docker.service
   Wants=network-online.target

   [Service]
   User=hledger-deploy
   EnvironmentFile=/etc/hledger-deploy.env
   ExecStart=/usr/bin/webhook -hooks /opt/hledger-dashboard/deploy/hooks.yaml -template -port 9000 -verbose
   Restart=on-failure

   [Install]
   WantedBy=multi-user.target
   ```

   ```sh
   sudo systemctl daemon-reload
   sudo systemctl enable --now hledger-deploy-webhook
   ```

   The deploy's output goes to the service's journal:
   `journalctl -u hledger-deploy-webhook`.

5. Cloudflare in front of both ports (set up outside this repository,
   [tasks/task4/ai/09-cloudflare.md](/tasks/task4/ai/09-cloudflare.md)): one
   hostname for the app on `18787`, one for the hook on `9000`. Only Cloudflare
   should reach the two ports.

6. In the GitHub repository, under Settings → Secrets and variables → Actions:

   | Secret               | Value                                               |
   | -------------------- | --------------------------------------------------- |
   | `DEPLOY_HOOK_URL`    | The hook's public URL, without `/hooks/deploy`      |
   | `DEPLOY_HOOK_SECRET` | The secret from step 3                              |
   | `STAGING_URL`        | The app's public URL, which CI polls for `/version` |

   The VPS's address is never written in the repository or in a workflow.

The first deploy creates the container and the volume. To check the hook by hand
without deploying, send a request with a wrong signature: webhook refuses it (`500`
for a wrong signature, `403` for none) and runs nothing.
