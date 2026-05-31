import http from 'node:http'
import { processGitLabWebhook } from './relay.js'
import { triggerPipeline as defaultTriggerPipeline } from './gitlab.js'

export function createRelayServer({ config, logger, triggerPipeline = defaultTriggerPipeline }) {
  return http.createServer(async (request, response) => {
    try {
      const pathname = getPathname(request)

      if (request.method === 'GET' && pathname === '/healthz') {
        return sendJson(response, 200, { ok: true })
      }

      if (request.method !== 'POST' || pathname !== config.webhookPath) {
        return sendJson(response, 404, { ok: false, error: 'not_found' })
      }

      const body = await readRequestBody(request, config.maxBodyBytes)
      const payload = JSON.parse(body)
      const result = await processGitLabWebhook({
        payload,
        token: request.headers['x-gitlab-token'],
        config,
        triggerPipeline,
        logger
      })

      if (result.status === 204) {
        response.writeHead(204)
        response.end()
        return
      }

      sendJson(response, result.status, result.body)
    } catch (error) {
      logger?.error('Failed to process webhook request.', { error: error.message })
      sendJson(response, 400, { ok: false, error: 'bad_request' })
    }
  })
}

function getPathname(request) {
  return new URL(request.url || '/', 'http://localhost').pathname
}

function sendJson(response, status, body) {
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store'
  })
  response.end(JSON.stringify(body))
}

function readRequestBody(request, maxBodyBytes) {
  return new Promise((resolve, reject) => {
    let totalBytes = 0
    const chunks = []

    request.on('data', (chunk) => {
      totalBytes += chunk.length
      if (totalBytes > maxBodyBytes) {
        request.destroy()
        reject(new Error('Request body exceeded MAX_BODY_BYTES.'))
        return
      }
      chunks.push(chunk)
    })

    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    request.on('error', reject)
  })
}
