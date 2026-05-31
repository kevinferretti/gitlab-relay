import { loadConfig } from './config.js'
import { createLogger } from './logger.js'
import { createRelayServer } from './server.js'

const logger = createLogger()
const config = loadConfig()
const server = createRelayServer({ config, logger })

server.listen(config.port, () => {
  logger.info('GitLab relay listening.', {
    port: config.port,
    webhookPath: config.webhookPath,
    projectCount: config.projects.length
  })
})

