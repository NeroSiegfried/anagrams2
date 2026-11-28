#!/usr/bin/env node
/**
 * Multiplayer load test against a running (production) server.
 *
 *   BASE=http://localhost:3101 ROOMS=25 PLAYERS=8 SECONDS=20 npm run load:rooms
 *
 * Creates ROOMS rooms with PLAYERS guests each (all with open SSE streams), starts every round, then has every
 * player submit about one word per second (≈70 % real answers, the rest junk). Measures submit round-trip and
 * submit → opponent-snapshot propagation under load, plus server memory from /api/health.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createGunzip } from 'node:zlib'
import { solve } from '../lib/game/core/solver.ts'
import { request, stream } from './lib/http-client.mjs'

const BASE = process.env.BASE ?? 'http://localhost:3101'
const ROOMS = Number(process.env.ROOMS ?? 25)
const PLAYERS = Number(process.env.PLAYERS ?? 8)
const SECONDS = Number(process.env.SECONDS ?? 20)
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const GZIP = process.env.SSE_GZIP !== '0'

const index = new Map()
for (const line of readFileSync(path.join(ROOT, 'data/dictionary/index.txt'), 'utf8').split(/\r?\n/)) {
  if (!line) continue
  const parts = line.split(' ')
  index.set(parts[0], parts.slice(1))
}

const pct = (arr, p) => {
  const s = arr.slice().sort((a, b) => a - b)
  return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * p))] : NaN
}
const r2 = (x) => Math.round(x * 100) / 100
const stats = (arr) => ({ n: arr.length, p50: r2(pct(arr, 0.5)), p95: r2(pct(arr, 0.95)), p99: r2(pct(arr, 0.99)), max: r2(Math.max(...arr)) })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

class Player {
  constructor() {
    this.cookie = ''
    this.id = ''
    this.snapshot = null
    this.listeners = new Set()
    this.bytes = 0
    this.events = 0
  }
  async call(method, url, body) {
    const res = await request(BASE + url, {
      method,
      headers: { 'content-type': 'application/json', ...(this.cookie ? { cookie: this.cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    for (const c of [res.headers['set-cookie'] ?? []].flat()) this.cookie = c.split(';')[0]
    return { status: res.status, json: res.text ? JSON.parse(res.text) : null, ms: res.ms }
  }
  async open(code) {
    const { res, req } = await stream(`${BASE}/api/rooms/${code}/events`, {
      cookie: this.cookie,
      ...(GZIP ? { 'accept-encoding': 'gzip' } : {}),
    })
    if (res.statusCode !== 200) throw new Error(`events ${res.statusCode}`)
    this.req = req
    res.on('data', (chunk) => {
      this.bytes += chunk.length // bytes on the wire
    })
    const body = res.headers['content-encoding'] === 'gzip' ? res.pipe(createGunzip()) : res
    this.gzip = res.headers['content-encoding'] === 'gzip'
    body.setEncoding('utf8')
    let buf = ''
    body.on('data', (chunk) => {
      buf += chunk
      this.decoded = (this.decoded ?? 0) + Buffer.byteLength(chunk)
      let i
      while ((i = buf.indexOf('\n\n')) !== -1) {
        const raw = buf.slice(0, i)
        buf = buf.slice(i + 2)
        const line = raw.split('\n').find((l) => l.startsWith('data: '))
        if (!line) continue
        const ev = JSON.parse(line.slice(6))
        this.events++
        if (ev.type === 'snapshot') {
          this.snapshot = ev.room
          const at = performance.now()
          for (const l of this.listeners) l(ev.room, at)
        }
      }
    })
    body.on('error', () => {})
    res.on('error', () => {})
  }
  close() {
    this.req?.destroy()
  }
}

async function main() {
  const health0 = JSON.parse((await request(`${BASE}/api/health`)).text)
  const t0 = performance.now()
  const rooms = []
  for (let r = 0; r < ROOMS; r++) {
    const players = Array.from({ length: PLAYERS }, () => new Player())
    const host = players[0]
    const created = await host.call('POST', '/api/rooms', { settings: { length: 7, durationSec: Math.max(30, SECONDS + 10), maxPlayers: PLAYERS } })
    if (created.status !== 201) throw new Error(`create: ${JSON.stringify(created.json)}`)
    const code = created.json.code
    host.id = created.json.meId
    for (const p of players.slice(1)) {
      const j = await p.call('POST', `/api/rooms/${code}/join`, {})
      if (j.status !== 200) throw new Error(`join: ${JSON.stringify(j.json)}`)
      p.id = j.json.meId
    }
    await Promise.all(players.map((p) => p.open(code)))
    rooms.push({ code, players })
  }
  const setupMs = performance.now() - t0
  for (const room of rooms) {
    await Promise.all(room.players.slice(1).map((p) => p.call('POST', `/api/rooms/${room.code}/actions`, { type: 'ready', ready: true })))
    const s = await room.players[0].call('POST', `/api/rooms/${room.code}/actions`, { type: 'start' })
    if (s.status !== 200) throw new Error(`start: ${JSON.stringify(s.json)}`)
  }
  // Wait for every room to be playing.
  await sleep(3300)
  for (const room of rooms) {
    const snap = room.players[0].snapshot
    if (snap?.phase !== 'playing') throw new Error(`room ${room.code} is ${snap?.phase}`)
    room.answers = solve(snap.round.letters, (s) => index.get(s))
  }

  const rtt = []
  const propagation = []
  let accepted = 0
  let rejected = 0
  let rateLimited = 0
  const deadline = performance.now() + SECONDS * 1000
  await Promise.all(
    rooms.flatMap((room) =>
      room.players.map(async (p, i) => {
        const observer = room.players[(i + 1) % room.players.length]
        const pool = room.answers.slice().sort(() => Math.random() - 0.5)
        let mine = 0
        await sleep(Math.random() * 1000)
        while (performance.now() < deadline) {
          const real = Math.random() < 0.7 && pool.length
          const word = real ? pool.pop() : 'qx' + Math.random().toString(36).slice(2, 5)
          const sent = performance.now()
          let seen
          if (real) {
            const target = mine + 1
            seen = new Promise((resolve) => {
              const l = (snap, at) => {
                const me = snap.players.find((x) => x.id === p.id)
                if (me && me.wordCount >= target) {
                  observer.listeners.delete(l)
                  resolve(at - sent)
                }
              }
              observer.listeners.add(l)
              setTimeout(() => {
                observer.listeners.delete(l)
                resolve(null)
              }, 5000)
            })
          }
          const res = await p.call('POST', `/api/rooms/${room.code}/actions`, { type: 'submit', word })
          rtt.push(res.ms)
          if (res.status === 429) rateLimited++
          else if (res.json?.outcome?.ok) {
            accepted++
            mine++
            const ms = await seen
            if (ms !== null) propagation.push(ms)
          } else rejected++
          await sleep(800 + Math.random() * 400)
        }
      }),
    ),
  )
  const health1 = JSON.parse((await request(`${BASE}/api/health`)).text)
  const bytes = rooms.flatMap((r) => r.players).reduce((s, p) => s + p.bytes, 0)
  const decoded = rooms.flatMap((r) => r.players).reduce((s, p) => s + (p.decoded ?? 0), 0)
  const gzipped = rooms[0].players[0].gzip
  const events = rooms.flatMap((r) => r.players).reduce((s, p) => s + p.events, 0)
  for (const room of rooms) {
    for (const p of room.players) p.close()
  }
  console.log(
    JSON.stringify(
      {
        base: BASE,
        rooms: ROOMS,
        playersPerRoom: PLAYERS,
        openStreams: ROOMS * PLAYERS,
        playSeconds: SECONDS,
        setupMs: Math.round(setupMs),
        submits: { accepted, rejected, rateLimited, perSecond: r2((accepted + rejected) / SECONDS) },
        submitRoundTripMs: stats(rtt),
        submitToOpponentSnapshotMs: stats(propagation),
        sse: {
          events,
          gzip: gzipped,
          wireKBPerClientPerMinute: r2(bytes / 1024 / (ROOMS * PLAYERS) / ((SECONDS + 5) / 60)),
          decodedKBPerClientPerMinute: r2(decoded / 1024 / (ROOMS * PLAYERS) / ((SECONDS + 5) / 60)),
          compressionRatio: r2(decoded / bytes),
        },
        serverMemoryMB: { before: health0.memoryMB, after: health1.memoryMB },
      },
      null,
      2,
    ),
  )
  process.exit(0)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
