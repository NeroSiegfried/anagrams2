#!/usr/bin/env node
/**
 * API latency micro-benchmark against a running server (use a production build: `next build && next start`).
 *
 *   BASE=http://localhost:3101 N=200 node scripts/bench-api.mjs
 *
 * Reports p50/p95 for GET /api/puzzle — server time from the `Server-Timing` header (generation and handler total)
 * and client round-trip — for fresh seeds (cache misses, all lengths 5–10) and repeated seeds (LRU hits), plus
 * POST /api/solo/results re-validation time and response sizes.
 */
import { request } from './lib/http-client.mjs'

const BASE = process.env.BASE ?? 'http://localhost:3101'
const N = Number(process.env.N ?? 200)

const pct = (arr, p) => {
  const s = arr.slice().sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.floor(s.length * p))]
}
const r2 = (x) => Math.round(x * 1000) / 1000
const summary = (arr) => ({ p50: r2(pct(arr, 0.5)), p95: r2(pct(arr, 0.95)), max: r2(Math.max(...arr)) })

function timing(header, name) {
  const m = new RegExp(`${name};dur=([0-9.]+)`).exec(header ?? '')
  return m ? Number(m[1]) : undefined
}

async function puzzle(length, seed) {
  const res = await request(`${BASE}/api/puzzle?length=${length}&seed=${seed}`)
  if (res.status !== 200) throw new Error(`${res.status} ${res.text}`)
  const st = res.headers['server-timing']
  return { rtt: res.ms, gen: timing(st, 'gen'), total: timing(st, 'total'), bytes: Buffer.byteLength(res.text), json: JSON.parse(res.text) }
}

async function main() {
  // Warm up the route (first hit compiles nothing in prod, but establishes the keep-alive connection).
  await puzzle(6, 'warmup')

  const misses = { rtt: [], gen: [], total: [], bytes: {} }
  const ids = []
  for (let i = 0; i < N; i++) {
    const length = 5 + (i % 6)
    const seed = `bench${Date.now().toString(36)}${i}`
    const r = await puzzle(length, seed)
    misses.rtt.push(r.rtt)
    misses.gen.push(r.gen)
    misses.total.push(r.total)
    ;(misses.bytes[length] ??= []).push(r.bytes)
    ids.push({ length, seed, answers: r.json.answers })
  }

  const hits = { rtt: [], total: [] }
  for (let i = 0; i < N; i++) {
    const { length, seed } = ids[i % ids.length]
    const r = await puzzle(length, seed)
    hits.rtt.push(r.rtt)
    hits.total.push(r.total)
  }

  const solo = []
  for (let i = 0; i < Math.min(N, 100); i++) {
    const { length, seed, answers } = ids[i]
    const words = answers.slice(0, 20).concat(['zzzz', answers[0] ?? 'abc'])
    const res = await request(`${BASE}/api/solo/results`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ puzzleId: `${length}:${seed}`, words, durationSec: 60 }),
    })
    if (res.status !== 200) throw new Error(res.text)
    solo.push(res.ms)
  }

  const avgBytes = Object.fromEntries(
    Object.entries(misses.bytes).map(([len, arr]) => [len, Math.round(arr.reduce((s, x) => s + x, 0) / arr.length)]),
  )
  console.log(
    JSON.stringify(
      {
        base: BASE,
        n: N,
        puzzleMiss: { serverGenMs: summary(misses.gen), serverTotalMs: summary(misses.total), roundTripMs: summary(misses.rtt) },
        puzzleHit: { serverTotalMs: summary(hits.total), roundTripMs: summary(hits.rtt) },
        soloResultsRoundTripMs: summary(solo),
        puzzleBytesByLength: avgBytes,
      },
      null,
      2,
    ),
  )
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
