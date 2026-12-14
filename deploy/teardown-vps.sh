#!/usr/bin/env bash
# Undoes deploy/setup-vps.sh and every deploy on the staging VPS, as root:
#
#   sudo deploy/teardown-vps.sh [--data] [--package]
#
# Removes the webhook service, its secret, /opt/hledger-dashboard, the hledger-deploy
# user, the staging container and its images. The data volume (state.duckdb, the
# journal edited on staging, the backups) stays unless --data is given; the webhook
# package stays unless --package is given. Running it again is safe.
set -euo pipefail

readonly IMAGE=ghcr.io/theammir/hledger-dashboard
readonly CONTAINER=hledger-dashboard-staging
readonly VOLUME=hledger-dashboard-staging-data
readonly USER_NAME=hledger-deploy
readonly HOME_DIR=/opt/hledger-dashboard
readonly ENV_FILE=/etc/hledger-deploy.env
readonly SERVICE=hledger-deploy-webhook
readonly UNIT=/etc/systemd/system/$SERVICE.service

remove_data=false
remove_package=false
for arg in "$@"; do
  case $arg in
    --data) remove_data=true ;;
    --package) remove_package=true ;;
    *)
      echo "unknown option: $arg (expected --data or --package)" >&2
      exit 1
      ;;
  esac
done

[[ $(id -u) == 0 ]] || {
  echo "run as root: sudo $0" >&2
  exit 1
}

# The service first, so that no deploy starts while the rest is removed.
if [[ -f $UNIT ]]; then
  systemctl disable --now "$SERVICE" || true
  rm -f "$UNIT"
  systemctl daemon-reload
fi
rm -f "$ENV_FILE" "/tmp/$CONTAINER.lock"

docker rm --force "$CONTAINER" >/dev/null 2>&1 || true
mapfile -t images < <(docker image ls --quiet "$IMAGE" | sort -u)
if ((${#images[@]} > 0)); then docker image rm --force "${images[@]}" >/dev/null; fi

if $remove_data; then
  docker volume rm "$VOLUME" >/dev/null 2>&1 || true
elif docker volume inspect "$VOLUME" >/dev/null 2>&1; then
  echo "Kept the volume $VOLUME; remove it with --data."
fi

if id "$USER_NAME" >/dev/null 2>&1; then userdel "$USER_NAME"; fi
rm -rf "$HOME_DIR"

if $remove_package && dpkg-query --show webhook >/dev/null 2>&1; then
  apt-get remove --yes webhook
fi

echo "Staging deploys are removed from this machine."
