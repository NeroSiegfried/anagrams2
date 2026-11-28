/**
 * Minimal keep-alive HTTP client for the measurement scripts. Uses node:http directly: on Windows, Node's built-in
 * fetch (undici) adds a ~15 ms delay to most localhost round trips, which would swamp sub-millisecond server times.
 */
import http from 'node:http'
import https from 'node:https'

const agents = { 'http:': new http.Agent({ keepAlive: true }), 'https:': new https.Agent({ keepAlive: true }) }

/**
 * @param {string} url
 * @param {{ method?: string, headers?: Record<string,string>, body?: string }} [opts]
 * @returns {Promise<{ status: number, headers: http.IncomingHttpHeaders, text: string, ms: number }>}
 */
export function request(url, opts = {}) {
  const u = new URL(url)
  const mod = u.protocol === 'https:' ? https : http
  const t0 = performance.now()
  return new Promise((resolve, reject) => {
    const req = mod.request(
      u,
      {
        method: opts.method ?? 'GET',
        headers: { ...(opts.body ? { 'content-length': Buffer.byteLength(opts.body) } : {}), ...opts.headers },
        agent: agents[u.protocol],
      },
      (res) => {
        const chunks = []
        res.on('data', (c) => chunks.push(c))
        res.on('end', () =>
          resolve({ status: res.statusCode ?? 0, headers: res.headers, text: Buffer.concat(chunks).toString('utf8'), ms: performance.now() - t0 }),
        )
        res.on('error', reject)
      },
    )
    req.on('error', reject)
    if (opts.body) req.write(opts.body)
    req.end()
  })
}

/** Open a streaming GET (for SSE). Resolves with the response once headers arrive. */
export function stream(url, headers = {}) {
  const u = new URL(url)
  const mod = u.protocol === 'https:' ? https : http
  return new Promise((resolve, reject) => {
    const req = mod.request(u, { method: 'GET', headers, agent: false }, (res) => resolve({ res, req }))
    req.on('error', reject)
    req.end()
  })
}
