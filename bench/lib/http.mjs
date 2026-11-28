// Minimal keep-alive HTTP client for latency measurements.
// Node's built-in fetch (undici) adds ~12–13 ms per localhost request on Windows (measured: p50 14.7 ms vs 2.2 ms),
// which would swamp the server times we are comparing.
import http from 'node:http'

const agent = new http.Agent({ keepAlive: true, maxSockets: 8 })

export function httpGet(url) {
  return new Promise((resolve, reject) => {
    const t0 = performance.now()
    http
      .get(url, { agent }, (res) => {
        const chunks = []
        res.on('data', (c) => chunks.push(c))
        res.on('end', () =>
          resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8'), ms: performance.now() - t0 }),
        )
      })
      .on('error', reject)
  })
}
