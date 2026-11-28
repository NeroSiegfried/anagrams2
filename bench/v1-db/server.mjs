// A local stand-in for Neon's SQL-over-HTTP endpoint, backed by PGlite (Postgres compiled to WASM).
// The frozen v1 build talks to it through neon-fetch-redirect.cjs, so v1's real queries run unmodified.
//
//   node bench/v1-db/server.mjs [--dir bench/.tmp/v1-pgdata] [--port 3299] [--latency 0]
//
// Neon HTTP semantics are preserved: every statement is its own implicit transaction, so v1's standalone
// BEGIN/COMMIT/ROLLBACK statements are no-ops (exactly what happens against real Neon).
// GET /__stats returns query counters; POST /__reset zeroes them.
import { PGlite } from '@electric-sql/pglite'
import http from 'node:http'
import { resolve, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const args = process.argv.slice(2)
const opt = (n, d) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : d)
const dataDir = resolve(opt('dir', join(here, '..', '.tmp', 'v1-pgdata')))
const port = Number(opt('port', '3299'))
let latencyMs = Number(opt('latency', '0'))

const db = new PGlite(dataDir)
await db.waitReady

// Return every value as Postgres text, as Neon does with `Neon-Raw-Text-Output: true`;
// the Neon driver then applies its own pg-types parsers.
const RAW = {}
for (let oid = 0; oid <= 20000; oid++) RAW[oid] = (v) => v
const RAW_SER = {}
for (let oid = 0; oid <= 20000; oid++) RAW_SER[oid] = (v) => (v === null || v === undefined ? v : String(v))

let stats = freshStats()
function freshStats() {
  return { since: Date.now(), requests: 0, statements: 0, txControlNoops: 0, byCommand: {}, totalMs: 0 }
}

const TX_CONTROL = /^\s*(BEGIN|COMMIT|ROLLBACK|START\s+TRANSACTION|END)\s*;?\s*$/i

async function runStatement(exec, query, params) {
  const command = (query.trim().split(/\s+/)[0] || '').toUpperCase()
  stats.statements++
  stats.byCommand[command] = (stats.byCommand[command] || 0) + 1
  if (TX_CONTROL.test(query)) {
    stats.txControlNoops++
    return { command, rowCount: 0, fields: [], rows: [], rowAsArray: true }
  }
  const res = await exec.query(query, params ?? [], { rowMode: 'array', parsers: RAW, serializers: RAW_SER })
  return {
    command,
    rowCount: res.affectedRows ?? res.rows.length,
    fields: res.fields.map((f) => ({ name: f.name, dataTypeID: f.dataTypeID })),
    rows: res.rows,
    rowAsArray: true,
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const server = http.createServer(async (req, res) => {
  if (req.url === '/__stats') {
    res.writeHead(200, { 'content-type': 'application/json' })
    return res.end(JSON.stringify(stats))
  }
  if (req.url === '/__reset') {
    stats = freshStats()
    res.writeHead(200, { 'content-type': 'application/json' })
    return res.end('{"ok":true}')
  }
  if (req.url.startsWith('/__latency')) {
    // Simulated network round trip to the database, e.g. /__latency?ms=20
    latencyMs = Number(new URL(req.url, 'http://x').searchParams.get('ms') || 0)
    res.writeHead(200, { 'content-type': 'application/json' })
    return res.end(JSON.stringify({ latencyMs }))
  }
  if (req.method !== 'POST' || !req.url.startsWith('/sql')) {
    res.writeHead(404)
    return res.end()
  }
  const chunks = []
  for await (const c of req) chunks.push(c)
  const t0 = performance.now()
  stats.requests++
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    let payload
    if (Array.isArray(body.queries)) {
      const results = await db.transaction(async (tx) => {
        const out = []
        for (const q of body.queries) out.push(await runStatement(tx, q.query, q.params))
        return out
      })
      payload = { results }
    } else {
      payload = await runStatement(db, body.query, body.params)
    }
    if (latencyMs) await sleep(latencyMs)
    stats.totalMs += performance.now() - t0
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify(payload))
  } catch (err) {
    if (latencyMs) await sleep(latencyMs)
    stats.totalMs += performance.now() - t0
    res.writeHead(400, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ message: err.message, code: err.code }))
  }
})
server.listen(port, '127.0.0.1', () => console.log(`neon-shim on http://127.0.0.1:${port}/sql (data ${dataDir}, latency ${latencyMs}ms)`))
