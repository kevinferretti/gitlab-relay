#!/usr/bin/env bash
set -euo pipefail

DEPLOY_ROOT="${GITLAB_RELAY_DEPLOY_ROOT:-/opt/gitlab-relay}"
SOURCE_DIR="${GITLAB_RELAY_SOURCE_DIR:-${DEPLOY_ROOT}/src}"
CONFIG_FILE="${GITLAB_RELAY_CONFIG_FILE:-${DEPLOY_ROOT}/config/config.json}"
COMPOSE_FILE="${SOURCE_DIR}/deploy/docker-compose.yml"

if [ ! -f "$CONFIG_FILE" ]; then
  echo "Missing relay config file: $CONFIG_FILE" >&2
  exit 1
fi

if [ ! -f "$COMPOSE_FILE" ]; then
  echo "Missing compose file: $COMPOSE_FILE" >&2
  exit 1
fi

cd "$SOURCE_DIR"

export GITLAB_RELAY_CONFIG_FILE="$CONFIG_FILE"
docker compose -f "$COMPOSE_FILE" up -d --build --remove-orphans
docker compose -f "$COMPOSE_FILE" exec -T app node -e "fetch('http://127.0.0.1:8080/healthz').then((response) => process.exit(response.ok ? 0 : 1)).catch(() => process.exit(1))"

echo "gitlab-relay deploy complete."

