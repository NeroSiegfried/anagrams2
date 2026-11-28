/**
 * Tiny leveled logger (AD-12). No SQL, no payload dumps, no per-request info lines in production.
 * Level: LOG_LEVEL=debug|info|warn|error|silent (default: warn in production, info otherwise).
 */
type Level = 'debug' | 'info' | 'warn' | 'error'

const ORDER: Record<Level | 'silent', number> = { debug: 10, info: 20, warn: 30, error: 40, silent: 100 }

function threshold(): number {
  const env = process.env.LOG_LEVEL as Level | 'silent' | undefined
  if (env && env in ORDER) return ORDER[env]
  return process.env.NODE_ENV === 'production' ? ORDER.warn : ORDER.info
}

function emit(level: Level, scope: string, msg: string, fields?: Record<string, unknown>): void {
  if (ORDER[level] < threshold()) return
  let line = `[${level}] ${scope ? scope + ': ' : ''}${msg}`
  if (fields) {
    try {
      line += ' ' + JSON.stringify(fields, (_k, v) => (v instanceof Error ? { name: v.name, message: v.message } : v))
    } catch {
      // unserialisable fields are dropped rather than crashing the caller
    }
  }
  if (level === 'error') console.error(line)
  else if (level === 'warn') console.warn(line)
  else console.log(line)
}

export interface Logger {
  debug(msg: string, fields?: Record<string, unknown>): void
  info(msg: string, fields?: Record<string, unknown>): void
  warn(msg: string, fields?: Record<string, unknown>): void
  error(msg: string, fields?: Record<string, unknown>): void
  child(scope: string): Logger
}

export function createLogger(scope = ''): Logger {
  return {
    debug: (m, f) => emit('debug', scope, m, f),
    info: (m, f) => emit('info', scope, m, f),
    warn: (m, f) => emit('warn', scope, m, f),
    error: (m, f) => emit('error', scope, m, f),
    child: (s) => createLogger(scope ? `${scope}:${s}` : s),
  }
}

export const log = createLogger()
