export async function triggerPipeline(project, variables, fetchImpl = globalThis.fetch) {
  const projectId = encodeURIComponent(project.triggerProjectId)
  const url = `${project.gitlabBaseUrl}/api/v4/projects/${projectId}/trigger/pipeline`
  const body = new URLSearchParams()

  body.set('token', project.triggerToken)
  body.set('ref', project.ref)

  for (const [key, value] of Object.entries(variables)) {
    body.set(`variables[${key}]`, String(value))
  }

  const response = await fetchImpl(url, {
    method: 'POST',
    body,
    signal: AbortSignal.timeout(30_000)
  })

  const text = await response.text()
  const payload = parseJson(text)

  if (!response.ok) {
    const message = payload?.message || text || `GitLab returned HTTP ${response.status}`
    throw new Error(`Failed to trigger GitLab pipeline for ${project.triggerProjectId}: ${message}`)
  }

  return payload
}

function parseJson(text) {
  if (!text) {
    return null
  }

  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

