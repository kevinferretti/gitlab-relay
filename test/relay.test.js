import assert from 'node:assert/strict'
import test from 'node:test'
import { processGitLabWebhook, shouldTriggerForReadyLabel } from '../src/relay.js'

const config = {
  projects: [
    {
      projectId: '869',
      projectPath: 'kevinferretti/shipshape',
      gitlabBaseUrl: 'https://labs.gauntletai.com',
      triggerProjectId: '869',
      triggerToken: 'trigger-secret',
      webhookSecret: 'webhook-secret',
      ref: 'main',
      readyLabel: 'codex:ready',
      variables: {
        EXTRA_CONTEXT: 'enabled'
      }
    }
  ]
}

test('triggers when codex ready label is newly added', async () => {
  const calls = []
  const payload = issuePayload({
    previousLabels: ['backend'],
    currentLabels: ['backend', 'codex:ready']
  })

  const result = await processGitLabWebhook({
    payload,
    token: 'webhook-secret',
    config,
    triggerPipeline: async (project, variables) => {
      calls.push({ project, variables })
      return { id: 123, web_url: 'https://example.test/pipelines/123' }
    }
  })

  assert.equal(result.status, 202)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].project.triggerProjectId, '869')
  assert.deepEqual(calls[0].variables, {
    WORKFLOW: 'codex_issue',
    CODEX_AUTH_POOL_RUNNER_ENABLED: 'true',
    CODEX_ISSUE_WORKER_ENABLED: 'true',
    CODEX_ISSUE_IID: '2',
    CODEX_ISSUE_READY_LABEL: 'codex:ready',
    EXTRA_CONTEXT: 'enabled'
  })
})

test('core pipeline variables cannot be overridden by project variables', async () => {
  const calls = []
  const overrideConfig = {
    projects: [
      {
        ...config.projects[0],
        variables: {
          CODEX_AUTH_POOL_RUNNER_ENABLED: 'false',
          WORKFLOW: 'other',
          CODEX_ISSUE_IID: '999'
        }
      }
    ]
  }

  await processGitLabWebhook({
    payload: issuePayload({
      previousLabels: [],
      currentLabels: ['codex:ready']
    }),
    token: 'webhook-secret',
    config: overrideConfig,
    triggerPipeline: async (project, variables) => {
      calls.push({ project, variables })
      return { id: 123 }
    }
  })

  assert.equal(calls[0].variables.WORKFLOW, 'codex_issue')
  assert.equal(calls[0].variables.CODEX_AUTH_POOL_RUNNER_ENABLED, 'true')
  assert.equal(calls[0].variables.CODEX_ISSUE_IID, '2')
})

test('does not trigger when the ready label was already present', () => {
  const payload = issuePayload({
    previousLabels: ['codex:ready'],
    currentLabels: ['codex:ready', 'backend']
  })

  assert.deepEqual(shouldTriggerForReadyLabel(payload, 'codex:ready'), {
    trigger: false,
    reason: 'ready_label_not_added'
  })
})

test('triggers when a new open issue is created with the ready label', () => {
  const payload = issuePayload({
    action: 'open',
    labels: ['codex:ready']
  })
  delete payload.changes

  assert.deepEqual(shouldTriggerForReadyLabel(payload, 'codex:ready'), {
    trigger: true,
    reason: 'ready_label_present_on_open'
  })
})

test('rejects invalid webhook tokens', async () => {
  const calls = []
  const result = await processGitLabWebhook({
    payload: issuePayload({
      previousLabels: [],
      currentLabels: ['codex:ready']
    }),
    token: 'wrong-secret',
    config,
    triggerPipeline: async () => {
      calls.push('called')
    }
  })

  assert.equal(result.status, 401)
  assert.equal(calls.length, 0)
})

test('ignores unconfigured projects', async () => {
  const calls = []
  const payload = issuePayload({
    previousLabels: [],
    currentLabels: ['codex:ready']
  })
  payload.project.id = 999
  payload.project.path_with_namespace = 'someone/else'

  const result = await processGitLabWebhook({
    payload,
    token: 'webhook-secret',
    config,
    triggerPipeline: async () => {
      calls.push('called')
    }
  })

  assert.equal(result.status, 204)
  assert.equal(calls.length, 0)
})

function issuePayload({ previousLabels, currentLabels, labels = currentLabels, action = 'update' }) {
  const payload = {
    object_kind: 'issue',
    event_type: 'issue',
    project: {
      id: 869,
      path_with_namespace: 'kevinferretti/shipshape'
    },
    object_attributes: {
      iid: 2,
      state: 'opened',
      action
    },
    labels: labels?.map((title) => ({ title }))
  }

  if (previousLabels || currentLabels) {
    payload.changes = {
      labels: {
        previous: previousLabels?.map((title) => ({ title })) ?? [],
        current: currentLabels?.map((title) => ({ title })) ?? []
      }
    }
  }

  return payload
}
