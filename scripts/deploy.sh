#!/usr/bin/env bash
set -euo pipefail

DEPLOY_ROOT="${GITLAB_RELAY_DEPLOY_ROOT:-/opt/gitlab-relay}"
SOURCE_DIR="${GITLAB_RELAY_SOURCE_DIR:-${DEPLOY_ROOT}/src}"
CONFIG_FILE="${GITLAB_RELAY_CONFIG_FILE:-${DEPLOY_ROOT}/config/config.json}"
COMPOSE_FILE="${SOURCE_DIR}/deploy/docker-compose.yml"
EDGE_CADDYFILE="${GITLAB_RELAY_CADDYFILE:-/opt/edge-proxy/Caddyfile}"
RELAY_HOSTNAME="${GITLAB_RELAY_HOSTNAME:-gitlab-relay.demos.kevinferretti.com}"
RELAY_UPSTREAM="${GITLAB_RELAY_UPSTREAM:-gitlab-relay-app:8080}"
CADDY_CONTAINER="${GITLAB_RELAY_CADDY_CONTAINER:-edge-proxy-caddy-1}"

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

if [ "${GITLAB_RELAY_CONFIGURE_CADDY:-true}" = "true" ] && [ -f "$EDGE_CADDYFILE" ]; then
  if ! grep -Fq "$RELAY_HOSTNAME" "$EDGE_CADDYFILE"; then
    cat >> "$EDGE_CADDYFILE" <<CADDY

${RELAY_HOSTNAME} {
	encode zstd gzip
	reverse_proxy ${RELAY_UPSTREAM}
}
CADDY
  fi

  if docker ps --format '{{.Names}}' | grep -Fxq "$CADDY_CONTAINER"; then
    docker exec "$CADDY_CONTAINER" caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
    docker exec "$CADDY_CONTAINER" caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile
  fi
fi

echo "gitlab-relay deploy complete."
