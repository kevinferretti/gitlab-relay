export function createLogger() {
  return {
    info(message, fields = {}) {
      log('info', message, fields)
    },
    warn(message, fields = {}) {
      log('warn', message, fields)
    },
    error(message, fields = {}) {
      log('error', message, fields)
    }
  }
}

function log(level, message, fields) {
  const record = {
    level,
    message,
    time: new Date().toISOString(),
    ...redact(fields)
  }

  const line = JSON.stringify(record)
  if (level === 'error') {
    console.error(line)
  } else {
    console.log(line)
  }
}

function redact(value) {
  if (Array.isArray(value)) {
    return value.map(redact)
  }

  if (typeof value !== 'object' || value === null) {
    return value
  }

  return Object.fromEntries(
    Object.entries(value).map(([key, child]) => {
      if (/token|secret|authorization|password/i.test(key)) {
        return [key, '[redacted]']
      }
      return [key, redact(child)]
    })
  )
}

