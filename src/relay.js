import crypto from 'node:crypto'

export async function processGitLabWebhook({ payload, token, config, triggerPipeline, logger }) {
  if (!isIssueLikeEvent(payload)) {
    return ignored('not_issue_event')
  }

  const project = findProject(config.projects, payload)
  if (!project) {
    logger?.warn('Ignoring webhook for unconfigured project.', projectIdentity(payload))
    return ignored('unconfigured_project')
  }

  if (!timingSafeEqual(token || '', project.webhookSecret)) {
    logger?.warn('Rejected webhook with invalid token.', projectIdentity(payload))
    return {
      status: 401,
      body: { ok: false, error: 'invalid_webhook_token' }
    }
  }

  const issue = extractIssue(payload)
  if (!issue.iid) {
    return ignored('missing_issue_iid')
  }

  if (!issue.isOpen) {
    return ignored('issue_not_open')
  }

  const decision = shouldTriggerForReadyLabel(payload, project.readyLabel)
  if (!decision.trigger) {
    return ignored(decision.reason)
  }

  const variables = {
    ...project.variables,
    WORKFLOW: 'codex_issue',
    CODEX_AUTH_POOL_RUNNER_ENABLED: 'true',
    CODEX_ISSUE_WORKER_ENABLED: 'true',
    CODEX_ISSUE_IID: issue.iid,
    CODEX_ISSUE_READY_LABEL: project.readyLabel
  }

  const pipeline = await triggerPipeline(project, variables)
  logger?.info('Triggered Codex issue-worker pipeline.', {
    projectId: project.projectId,
    projectPath: project.projectPath,
    issueIid: issue.iid,
    pipelineId: pipeline?.id,
    pipelineUrl: pipeline?.web_url
  })

  return {
    status: 202,
    body: {
      ok: true,
      project: project.projectPath || project.projectId,
      issueIid: issue.iid,
      pipelineId: pipeline?.id,
      pipelineUrl: pipeline?.web_url
    }
  }
}

export function shouldTriggerForReadyLabel(payload, readyLabel) {
  const changes = payload?.changes?.labels
  const action = payload?.object_attributes?.action

  if (changes && (Array.isArray(changes.current) || Array.isArray(changes.previous))) {
    const previous = labelSet(changes.previous ?? [])
    const current = labelSet(changes.current ?? [])
    return current.has(readyLabel) && !previous.has(readyLabel)
      ? { trigger: true, reason: 'ready_label_added' }
      : { trigger: false, reason: 'ready_label_not_added' }
  }

  if (action === 'open' || action === 'reopen') {
    return labelSet(payload.labels ?? payload.object_attributes?.labels ?? []).has(readyLabel)
      ? { trigger: true, reason: 'ready_label_present_on_open' }
      : { trigger: false, reason: 'ready_label_not_present_on_open' }
  }

  return { trigger: false, reason: 'labels_not_changed' }
}

function ignored(reason) {
  return {
    status: 204,
    body: { ok: true, ignored: true, reason }
  }
}

function isIssueLikeEvent(payload) {
  const kind = payload?.object_kind || payload?.event_type
  return kind === 'issue' || kind === 'work_item'
}

function findProject(projects, payload) {
  const identity = projectIdentity(payload)

  return projects.find((project) => {
    if (project.projectId && identity.projectId && project.projectId === identity.projectId) {
      return true
    }

    if (project.projectPath && identity.projectPath && project.projectPath === identity.projectPath) {
      return true
    }

    return false
  })
}

function projectIdentity(payload) {
  return {
    projectId: optionalString(payload?.project?.id ?? payload?.project_id),
    projectPath: optionalString(payload?.project?.path_with_namespace ?? payload?.project?.path)
  }
}

function extractIssue(payload) {
  const state = optionalString(payload?.object_attributes?.state)
  return {
    iid: optionalString(payload?.object_attributes?.iid ?? payload?.object_attributes?.work_item_iid ?? payload?.issue?.iid),
    isOpen: state === '' || state === 'opened' || state === 'open'
  }
}

function labelSet(labels) {
  return new Set(
    labels
      .map((label) => {
        if (typeof label === 'string') {
          return label
        }
        return label?.title ?? label?.name ?? ''
      })
      .map((label) => String(label).trim())
      .filter(Boolean)
  )
}

function optionalString(value) {
  if (value === undefined || value === null) {
    return ''
  }
  return String(value).trim()
}

function timingSafeEqual(actual, expected) {
  const actualBuffer = Buffer.from(optionalString(Array.isArray(actual) ? actual[0] : actual))
  const expectedBuffer = Buffer.from(optionalString(expected))

  if (actualBuffer.length !== expectedBuffer.length) {
    return false
  }

  return crypto.timingSafeEqual(actualBuffer, expectedBuffer)
}
