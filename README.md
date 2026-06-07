# gitlab-relay

A small, project-agnostic relay for GitLab issue webhooks.

It listens for GitLab issue/work-item events, verifies the project webhook secret, detects when a configured ready label is newly added, and triggers that project's Codex issue-worker pipeline for the exact issue.

```text
GitLab issue webhook
  -> gitlab-relay
  -> GitLab pipeline trigger
  -> codex_issue_worker with CODEX_ISSUE_IID
```

## Why

GitLab can send issue webhooks immediately, and GitLab can trigger pipelines, but GitLab CI does not have a native "label was added to an issue" pipeline source. This relay is the small filter in the middle, so CI only starts when the event actually matters.

## Behavior

The relay triggers a pipeline only when:

- The webhook is an issue or work-item event.
- The GitLab project matches a configured project.
- The `X-Gitlab-Token` header matches that project's configured webhook secret.
- The issue is open.
- The ready label, `codex:ready` by default, was newly added.

It also triggers when a newly opened issue already has the ready label.

Ignored events return `204 No Content`. Invalid webhook secrets return `401`.

## Configuration

Use `RELAY_CONFIG_JSON` or `RELAY_CONFIG_FILE`.

```json
{
  "projects": [
    {
      "projectId": "869",
      "projectPath": "kevinferretti/shipshape",
      "gitlabBaseUrl": "https://labs.gauntletai.com",
      "triggerProjectId": "869",
      "triggerToken": "glptt-project-pipeline-trigger-token",
      "webhookSecret": "project-webhook-secret-token",
      "ref": "main",
      "readyLabel": "codex:ready",
      "variables": {
        "CODEX_ISSUE_TARGET_BRANCH": "main"
      }
    }
  ]
}
```

Each project needs its own GitLab webhook secret and pipeline trigger token.

The relay always sends these pipeline variables:

```text
WORKFLOW=codex_issue
CODEX_AUTH_POOL_RUNNER_ENABLED=true
CODEX_ISSUE_WORKER_ENABLED=true
CODEX_ISSUE_IID=<issue iid>
CODEX_ISSUE_READY_LABEL=<ready label>
```

Any configured `variables` are added before those defaults. The relay's core event variables always win.

## Environment

```text
PORT=8080
WEBHOOK_PATH=/webhooks/gitlab
MAX_BODY_BYTES=1048576
RELAY_CONFIG_FILE=/etc/gitlab-relay/config.json
GITLAB_RELAY_UID=1001
GITLAB_RELAY_GID=1001
```

For a single project, you can use flat environment variables instead of JSON:

```text
GITLAB_PROJECT_ID=869
GITLAB_PROJECT_PATH=kevinferretti/shipshape
GITLAB_BASE_URL=https://labs.gauntletai.com
GITLAB_TRIGGER_PROJECT_ID=869
GITLAB_TRIGGER_TOKEN=...
GITLAB_WEBHOOK_SECRET=...
GITLAB_REF=main
GITLAB_READY_LABEL=codex:ready
```

## Run Locally

```bash
npm test
npm run check
RELAY_CONFIG_FILE=./config.example.json npm start
```

Health check:

```bash
curl http://localhost:8080/healthz
```

## Docker

```bash
docker build -t gitlab-relay .
docker run --rm -p 8080:8080 \
  -e RELAY_CONFIG_JSON="$RELAY_CONFIG_JSON" \
  gitlab-relay
```

## Deploy

The repository includes a small compose deployment for hosts that already run an
external `edge-proxy` Docker network:

```bash
mkdir -p /opt/gitlab-relay/src /opt/gitlab-relay/config
tar --exclude='.git' -czf - . | tar -xzf - -C /opt/gitlab-relay/src
$EDITOR /opt/gitlab-relay/config/config.json
bash /opt/gitlab-relay/src/scripts/deploy.sh
```

The deploy script also installs an idempotent Caddy site block when
`/opt/edge-proxy/Caddyfile` exists:

```caddyfile
gitlab-relay.demos.kevinferretti.com {
	encode zstd gzip
	reverse_proxy gitlab-relay-app:8080
}
```

Override the defaults with `GITLAB_RELAY_HOSTNAME`,
`GITLAB_RELAY_UPSTREAM`, `GITLAB_RELAY_CADDYFILE`, or set
`GITLAB_RELAY_CONFIGURE_CADDY=false` if the edge route is managed elsewhere.

GitHub Actions deploys on pushes to `main` when these repository secrets are
configured:

```text
OVH_SSH_HOST
OVH_SSH_USER
OVH_SSH_PORT
OVH_SSH_PRIVATE_KEY
OVH_SSH_KNOWN_HOSTS
```

## GitLab Project Setup

In every GitLab project that should use the relay:

1. Create a pipeline trigger token.
2. Add an issue events webhook pointing at:

   ```text
   https://<relay-host>/webhooks/gitlab
   ```

3. Set the webhook secret token to the same value configured as `webhookSecret`.
4. Ensure the repo's `codex_issue_worker` job can run for trigger pipelines:

   ```yaml
   - if: '$CODEX_AUTH_POOL_RUNNER_ENABLED == "true" && $WORKFLOW == "codex_issue" && $CODEX_ISSUE_WORKER_ENABLED == "true" && $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH && $CI_PIPELINE_SOURCE == "trigger"'
     when: on_success
   ```

Keep a periodic scheduled worker as a fallback sweep if desired.

## Security Notes

- Do not reuse webhook secrets or trigger tokens across projects.
- The relay logs project and issue metadata, but it redacts fields named like tokens or secrets.
- The relay does not need repository clone access.
- The GitLab pipeline trigger token is only used server-side by the relay.
