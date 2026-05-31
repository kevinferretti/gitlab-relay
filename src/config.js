import fs from 'node:fs'

const DEFAULT_PORT = 8080
const DEFAULT_WEBHOOK_PATH = '/webhooks/gitlab'
const DEFAULT_MAX_BODY_BYTES = 1024 * 1024

export function loadConfig(env = process.env) {
  const rawConfig = readRawConfig(env)
  const parsedConfig = rawConfig ? JSON.parse(rawConfig) : { projects: [] }
  const projects = normalizeProjects(parsedConfig.projects ?? [])

  return {
    port: parseInteger(env.PORT, DEFAULT_PORT),
    webhookPath: env.WEBHOOK_PATH || parsedConfig.webhookPath || DEFAULT_WEBHOOK_PATH,
    maxBodyBytes: parseInteger(env.MAX_BODY_BYTES, parsedConfig.maxBodyBytes || DEFAULT_MAX_BODY_BYTES),
    projects
  }
}

function readRawConfig(env) {
  if (env.RELAY_CONFIG_JSON) {
    return env.RELAY_CONFIG_JSON
  }

  if (env.RELAY_CONFIG_FILE) {
    return fs.readFileSync(env.RELAY_CONFIG_FILE, 'utf8')
  }

  if (env.GITLAB_PROJECT_ID || env.GITLAB_PROJECT_PATH) {
    return JSON.stringify({
      projects: [
        {
          projectId: env.GITLAB_PROJECT_ID,
          projectPath: env.GITLAB_PROJECT_PATH,
          gitlabBaseUrl: env.GITLAB_BASE_URL,
          triggerProjectId: env.GITLAB_TRIGGER_PROJECT_ID || env.GITLAB_PROJECT_ID || env.GITLAB_PROJECT_PATH,
          triggerToken: env.GITLAB_TRIGGER_TOKEN,
          webhookSecret: env.GITLAB_WEBHOOK_SECRET,
          ref: env.GITLAB_REF,
          readyLabel: env.GITLAB_READY_LABEL
        }
      ]
    })
  }

  return ''
}

function normalizeProjects(projects) {
  if (!Array.isArray(projects)) {
    throw new Error('Config field "projects" must be an array.')
  }

  return projects.map((project, index) => {
    const normalized = {
      projectId: optionalString(project.projectId ?? project.id),
      projectPath: optionalString(project.projectPath ?? project.path),
      gitlabBaseUrl: trimTrailingSlash(requiredString(project.gitlabBaseUrl, `projects[${index}].gitlabBaseUrl`)),
      triggerProjectId: optionalString(project.triggerProjectId ?? project.projectId ?? project.id ?? project.projectPath ?? project.path),
      triggerToken: requiredString(project.triggerToken, `projects[${index}].triggerToken`),
      webhookSecret: requiredString(project.webhookSecret, `projects[${index}].webhookSecret`),
      ref: optionalString(project.ref) || 'main',
      readyLabel: optionalString(project.readyLabel) || 'codex:ready',
      variables: normalizeVariables(project.variables ?? {})
    }

    if (!normalized.projectId && !normalized.projectPath) {
      throw new Error(`projects[${index}] must define projectId or projectPath.`)
    }

    if (!normalized.triggerProjectId) {
      throw new Error(`projects[${index}] must define triggerProjectId, projectId, or projectPath.`)
    }

    return normalized
  })
}

function normalizeVariables(variables) {
  if (typeof variables !== 'object' || variables === null || Array.isArray(variables)) {
    throw new Error('Project variables must be an object.')
  }

  return Object.fromEntries(
    Object.entries(variables).map(([key, value]) => [key, String(value)])
  )
}

function requiredString(value, name) {
  const result = optionalString(value)
  if (!result) {
    throw new Error(`Missing required config value: ${name}.`)
  }
  return result
}

function optionalString(value) {
  if (value === undefined || value === null) {
    return ''
  }
  return String(value).trim()
}

function trimTrailingSlash(value) {
  return value.replace(/\/+$/, '')
}

function parseInteger(value, fallback) {
  if (value === undefined || value === null || value === '') {
    return fallback
  }

  const parsed = Number.parseInt(String(value), 10)
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback
  }

  return parsed
}

