#!/usr/bin/env bash
# Deploys one commit's image to staging (ADR 0033). Run by adnanh/webhook on the VPS
# (deploy/hooks.yaml) once the request's signature is checked:
#
#   deploy.sh <sha> <sentAt>
#
# 1. Refuse a SHA that is not 40 hex characters, or a sentAt older than 5 minutes
#    (a replayed request).
# 2. Pull the new image while the old container still serves.
# 3. Stop the old container and back up state.duckdb: the new version may migrate it
#    (ADR 0034), and only one process may open it, so the two never run together.
# 4. Start the new container on the same volume and wait for /api/ready.
# 5. If it is not ready in time, restore the backup and start the previous image.
#
# The one-time setup of the VPS is in deploy/README.md.
set -euo pipefail

# DEPLOY_IMAGE is only for trying the script against a local registry.
readonly IMAGE=${DEPLOY_IMAGE:-ghcr.io/theammir/hledger-dashboard}
readonly CONTAINER=hledger-dashboard-staging
readonly VOLUME=hledger-dashboard-staging-data
readonly PORT=18787
readonly MAX_AGE_SECONDS=300
readonly READY_TIMEOUT_SECONDS=180
readonly KEEP_BACKUPS=10

log() { printf '%s deploy: %s\n' "$(date -u +%FT%TZ)" "$*"; }
fail() {
  log "refused: $*"
  exit 1
}

sha=${1:-}
sent_at=${2:-}
[[ $sha =~ ^[0-9a-f]{40}$ ]] || fail "SHA '$sha' is not 40 hex characters"
[[ $sent_at =~ ^[0-9]+$ ]] || fail "sentAt '$sent_at' is not a number of seconds"
age=$(($(date +%s) - sent_at))
((age <= MAX_AGE_SECONDS)) || fail "the request is ${age}s old"
# A clock a little behind CI's would make a fresh request look like it came from the
# future; more than a minute is not a clock difference.
((age >= -60)) || fail "sentAt is ${age#-}s in the future"

# One deploy at a time: a second request waits for the first to finish.
exec 9>"/tmp/$CONTAINER.lock"
flock 9

new_image="$IMAGE:sha-$sha"
previous_image=$(docker inspect --format '{{.Config.Image}}' "$CONTAINER" 2>/dev/null || true)
if [[ $previous_image == "$new_image" ]]; then
  log "$sha is already deployed"
  exit 0
fi

log "pulling $new_image"
docker pull --quiet "$new_image"

# Runs a shell command in a throwaway container of an image, with the data volume
# mounted. The image has a shell and cp, and runs as the user that owns the volume.
in_volume() {
  local image=$1
  shift
  docker run --rm --volume "$VOLUME:/data" --entrypoint sh "$image" -c "$1"
}

# Only the reverse proxy on the same host reaches the app (ADR 0033: TLS and the
# public name come from it and Cloudflare); nothing listens on a public port.
start() {
  docker run --detach --name "$CONTAINER" --restart unless-stopped \
    --publish "127.0.0.1:$PORT:8787" --volume "$VOLUME:/data" "$1" >/dev/null
}

wait_ready() {
  local deadline=$((SECONDS + READY_TIMEOUT_SECONDS))
  while ((SECONDS < deadline)); do
    if curl --fail --silent --max-time 5 "http://127.0.0.1:$PORT/api/ready" >/dev/null; then
      return 0
    fi
    sleep 2
  done
  return 1
}

backup=""
if [[ -n $previous_image ]]; then
  log "stopping $previous_image"
  docker stop --time 30 "$CONTAINER" >/dev/null
  docker rm "$CONTAINER" >/dev/null
  backup="state-$(date -u +%Y%m%dT%H%M%SZ)-before-${sha:0:12}.duckdb"
  # The server checkpoints on a clean stop, so the .wal file is normally absent; it
  # is copied too when it is not.
  log "backing up state.duckdb to backups/$backup"
  in_volume "$previous_image" "
    mkdir -p /data/backups
    if [ -f /data/state.duckdb ]; then cp /data/state.duckdb /data/backups/$backup; fi
    if [ -f /data/state.duckdb.wal ]; then cp /data/state.duckdb.wal /data/backups/$backup.wal; fi
    ls -1t /data/backups/state-*.duckdb | tail -n +$((KEEP_BACKUPS + 1)) | while read -r old; do
      rm -f \"\$old\" \"\$old.wal\"
    done"
fi

log "starting $new_image"
start "$new_image"
if wait_ready; then
  log "$sha is ready"
  exit 0
fi

log "$sha did not get ready within ${READY_TIMEOUT_SECONDS}s; its log:"
docker logs --tail 50 "$CONTAINER" 2>&1 || true
docker stop --time 10 "$CONTAINER" >/dev/null || true
docker rm "$CONTAINER" >/dev/null || true
if [[ -z $previous_image ]]; then
  fail "there is no previous image to go back to"
fi

log "restoring backups/$backup and starting $previous_image again"
in_volume "$previous_image" "
  rm -f /data/state.duckdb /data/state.duckdb.wal
  if [ -f /data/backups/$backup ]; then cp /data/backups/$backup /data/state.duckdb; fi
  if [ -f /data/backups/$backup.wal ]; then cp /data/backups/$backup.wal /data/state.duckdb.wal; fi"
start "$previous_image"
if wait_ready; then
  log "rolled back to $previous_image"
else
  log "the previous image did not get ready either"
fi
exit 1
