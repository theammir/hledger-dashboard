#!/usr/bin/env bash
# One-time setup of the staging VPS for deploys (ADR 0033), as root, from a copy of
# this folder:
#
#   sudo deploy/setup-vps.sh [secret-file]
#
# Running it again is safe: it updates hooks.yaml, deploy.sh and the service, and
# keeps the existing secret. Run it again whenever deploy/ changes in the repository.
#
# The webhook's secret is read from secret-file (it must hold only the secret); without
# one, and without an existing /etc/hledger-deploy.env, a new secret is generated and
# printed once, to be stored in GitHub as DEPLOY_HOOK_SECRET.
set -euo pipefail

readonly USER_NAME=hledger-deploy
readonly HOME_DIR=/opt/hledger-dashboard
readonly ENV_FILE=/etc/hledger-deploy.env
readonly UNIT=/etc/systemd/system/hledger-deploy-webhook.service
src=$(cd "$(dirname "$0")" && pwd)

[[ $(id -u) == 0 ]] || {
  echo "run as root: sudo $0" >&2
  exit 1
}

command -v webhook >/dev/null || apt-get install --yes webhook
# Debian's package starts its own service on /etc/webhook.conf; only ours is used.
if systemctl is-enabled --quiet webhook 2>/dev/null; then systemctl disable --now webhook; fi

# A user of its own, in the docker group because deploy.sh runs docker.
id "$USER_NAME" >/dev/null 2>&1 ||
  useradd --system --home-dir "$HOME_DIR" --shell /usr/sbin/nologin --groups docker "$USER_NAME"

# Owned by root, so the hook cannot rewrite what it runs.
install -d -m 0755 "$HOME_DIR" "$HOME_DIR/deploy"
install -m 0644 "$src/hooks.yaml" "$HOME_DIR/deploy/hooks.yaml"
install -m 0755 "$src/deploy.sh" "$HOME_DIR/deploy/deploy.sh"

if [[ -n ${1:-} ]]; then
  secret=$(tr -d '[:space:]' <"$1")
elif [[ ! -f $ENV_FILE ]]; then
  secret=$(openssl rand -hex 32)
  echo "New secret; store it in GitHub as DEPLOY_HOOK_SECRET: $secret"
fi
if [[ -n ${secret:-} ]]; then
  install -m 0600 /dev/null "$ENV_FILE"
  printf 'DEPLOY_HOOK_SECRET=%s\n' "$secret" >"$ENV_FILE"
fi

# The hook listens on localhost only: the reverse proxy in front of it (with TLS,
# behind Cloudflare) forwards /hooks/ to it.
cat >"$UNIT" <<EOF
[Unit]
Description=hledger-dashboard deploy webhook
After=network-online.target docker.service
Wants=network-online.target

[Service]
User=$USER_NAME
Group=$USER_NAME
EnvironmentFile=$ENV_FILE
ExecStart=/usr/bin/webhook -hooks $HOME_DIR/deploy/hooks.yaml -template -ip 127.0.0.1 -port 9000 -verbose
Restart=on-failure

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable --quiet hledger-deploy-webhook
systemctl restart hledger-deploy-webhook
systemctl --no-pager --lines 3 status hledger-deploy-webhook
