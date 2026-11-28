#!/usr/bin/env node
/**
 * End-to-end multiplayer check against a running server: two guests (separate cookie jars), real HTTP + SSE.
 *
 *   BASE=http://localhost:3101 npm run e2e:rooms
 *
 * Verifies the room protocol (contracts.md §2–4) and integrity rules, and measures:
 *   - submit → opponent SSE snapshot latency (A submits, B's stream shows A's new word count)
 *   - submit round-trip latency and SSE snapshot sizes during play
 * Exits non-zero on the first failed check. Takes ~40 s (the shortest allowed round is 30 s).
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createGunzip } from 'node:zlib'
import { solve } from '../lib/game/core/solver.ts'
import { request, stream } from './lib/http-client.mjs'

const BASE = process.env.BASE ?? 'http://localhost:3101'
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

// ── Dictionary (to know the real answers for the integrity checks) ─────────────────────────────────────────────
// index.txt lines are `signature word…`; a `+` prefix marks a bonus word (accepted and scored, not counted).
const index = new Map()
const bonusWords = new Set()
for (const line of readFileSync(path.join(ROOT, 'data/dictionary/index.txt'), 'utf8').split(/\r?\n/)) {
  if (!line) continue
  const parts = line.split(' ')
  const words = parts.slice(1).map((w) => {
    if (!w.startsWith('+')) return w
    bonusWords.add(w.slice(1))
    return w.slice(1)
  })
  index.set(parts[0], words)
}
const lookup = (sig) => index.get(sig)

// ── Tiny client ──────────────────────────────────────────────────────────────────────────────────────────────────
class Client {
  constructor(label) {
    this.label = label
    this.cookie = ''
    this.events = []
    this.waiters = []
    this.bytes = []
  }

  async req(method, url, body) {
    const res = await request(BASE + url, {
      method,
      headers: { 'content-type': 'application/json', ...(this.cookie ? { cookie: this.cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    for (const c of [res.headers['set-cookie'] ?? []].flat()) this.cookie = c.split(';')[0]
    let json = null
    try {
      json = JSON.parse(res.text)
    } catch {
      // not JSON
    }
    return { status: res.status, json, ms: res.ms, headers: res.headers }
  }

  async openEvents(code) {
    const { res, req } = await stream(`${BASE}/api/rooms/${code}/events`, {
      cookie: this.cookie,
      accept: 'text/event-stream',
      ...(process.env.SSE_GZIP !== '0' ? { 'accept-encoding': 'gzip' } : {}),
    })
    if (res.statusCode !== 200) throw new Error(`${this.label}: events → ${res.statusCode}`)
    this.streamReq = req
    this.streamHeaders = res.headers
    const body = res.headers['content-encoding'] === 'gzip' ? res.pipe(createGunzip()) : res
    body.setEncoding('utf8')
    body.on('error', () => {})
    let buf = ''
    body.on('data', (chunk) => {
      buf += chunk
      let idx
      while ((idx = buf.indexOf('\n\n')) !== -1) {
        const raw = buf.slice(0, idx)
        buf = buf.slice(idx + 2)
        const dataLine = raw.split('\n').find((l) => l.startsWith('data: '))
        if (!dataLine) continue
        const ev = JSON.parse(dataLine.slice(6))
        ev.at = performance.now()
        if (ev.type === 'snapshot') this.bytes.push(Buffer.byteLength(dataLine))
        this.events.push(ev)
        for (const w of this.waiters.slice()) {
          if (w.pred(ev)) {
            this.waiters.splice(this.waiters.indexOf(w), 1)
            w.resolve(ev)
          }
        }
      }
    })
    res.on('error', () => {})
  }

  closeEvents() {
    this.streamReq?.destroy()
  }

  /** Resolve with the first event (already received or future) matching pred. */
  waitFor(pred, timeoutMs = 5000, label = 'event') {
    const seen = this.events.find(pred)
    if (seen) return Promise.resolve(seen)
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`${this.label}: timed out waiting for ${label}`)), timeoutMs)
      this.waiters.push({ pred, resolve: (ev) => (clearTimeout(timer), resolve(ev)) })
    })
  }

  /** Like waitFor but only events after now. */
  next(pred, timeoutMs = 5000, label = 'event') {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`${this.label}: timed out waiting for ${label}`)), timeoutMs)
      this.waiters.push({ pred, resolve: (ev) => (clearTimeout(timer), resolve(ev)) })
    })
  }

  lastSnapshot() {
    return this.events.filter((e) => e.type === 'snapshot').at(-1)?.room
  }
}

// ── Checks ───────────────────────────────────────────────────────────────────────────────────────────────────────
const checks = []
function check(name, ok, detail) {
  checks.push({ name, ok: Boolean(ok) })
  if (!ok) {
    console.error(`✗ ${name}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`)
    process.exitCode = 1
    throw new Error(`check failed: ${name}`)
  }
  console.log(`✓ ${name}`)
}
const pct = (arr, p) => {
  const s = arr.slice().sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.floor(s.length * p))]
}
const round2 = (x) => Math.round(x * 100) / 100

async function main() {
  const a = new Client('A')
  const b = new Client('B')
  const meA = await a.req('GET', '/api/me')
  const meB = await b.req('GET', '/api/me')
  check('GET /api/me issues distinct guest identities', meA.json?.identity?.id && meA.json.identity.id !== meB.json?.identity?.id)
  check('features off without a database', meA.json.features.accounts === false || process.env.DATABASE_URL)

  const created = await a.req('POST', '/api/rooms', { settings: { length: 7, durationSec: 30 } })
  check('POST /api/rooms → 201 lobby snapshot', created.status === 201 && created.json.phase === 'lobby', created.json)
  const code = created.json.code
  check('creator is host and meId', created.json.hostId === meA.json.identity.id && created.json.meId === meA.json.identity.id)

  const joinedLower = await b.req('POST', `/api/rooms/${code.toLowerCase()}/join`, {})
  check('join is case-insensitive', joinedLower.status === 200 && joinedLower.json.players.length === 2)
  const again = await b.req('POST', `/api/rooms/${code}/join`, {})
  check('join is idempotent', again.status === 200 && again.json.players.length === 2)

  const stranger = new Client('S')
  const peek = await stranger.req('GET', `/api/rooms/${code}`)
  check('non-member can read the room (meId null)', peek.status === 200 && peek.json.meId === null)
  const sse403 = await request(`${BASE}/api/rooms/${code}/events`, { headers: { cookie: stranger.cookie } })
  check('events → 403 for non-members', sse403.status === 403)

  await a.openEvents(code)
  await b.openEvents(code)
  check('SSE headers', a.streamHeaders['content-type']?.startsWith('text/event-stream') && a.streamHeaders['cache-control']?.includes('no-transform'))
  if (process.env.SSE_GZIP !== '0') check('SSE stream is gzip-encoded when accepted', a.streamHeaders['content-encoding'] === 'gzip')
  const firstA = await a.waitFor(() => true, 3000, 'first event')
  check('first SSE message is a snapshot', firstA.type === 'snapshot')
  await a.waitFor((e) => e.type === 'snapshot' && e.room.players.every((p) => p.connected), 3000, 'both connected')
  check('presence: both players connected', true)

  // Integrity: impersonation attempts — identity only comes from the cookie.
  const fakeStart = await b.req('POST', `/api/rooms/${code}/actions`, { type: 'start', playerId: meA.json.identity.id, userId: meA.json.identity.id })
  check('impersonation: start with a body playerId is not-host', fakeStart.status === 403 && fakeStart.json.error === 'not-host')
  const forged = new Client('F')
  forged.cookie = a.cookie.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A'))
  const forgedRes = await forged.req('POST', `/api/rooms/${code}/actions`, { type: 'start' })
  check('impersonation: tampered cookie is rejected', forgedRes.status === 403 && forgedRes.json.error === 'not-in-room')
  const earlySubmit = await b.req('POST', `/api/rooms/${code}/actions`, { type: 'submit', word: 'test' })
  check('submit in lobby → bad-phase', earlySubmit.status === 409 && earlySubmit.json.error === 'bad-phase')

  // Ready (and un-ready really un-readies).
  await b.req('POST', `/api/rooms/${code}/actions`, { type: 'ready', ready: true })
  await b.req('POST', `/api/rooms/${code}/actions`, { type: 'ready', ready: false })
  const unready = await a.next((e) => e.type === 'snapshot' && e.room.players.find((p) => p.id === meB.json.identity.id)?.ready === false, 3000, 'unready')
  check('ready:false is respected', unready)
  const notReadyStart = await a.req('POST', `/api/rooms/${code}/actions`, { type: 'start' })
  check('start needs everyone ready', notReadyStart.status === 400 && notReadyStart.json.error === 'invalid')
  await b.req('POST', `/api/rooms/${code}/actions`, { type: 'ready', ready: true })
  const start = await a.req('POST', `/api/rooms/${code}/actions`, { type: 'start' })
  check('host starts the round', start.status === 200 && start.json.ok)

  const countdown = await b.waitFor((e) => e.type === 'snapshot' && e.room.phase === 'countdown', 3000, 'countdown')
  const round = countdown.room.round
  const accepted = solve(round.letters, lookup)
  const answers = accepted.filter((w) => !bonusWords.has(w))
  check(
    'round carries letters, times, totals and hash check (counted + bonus)',
    round.letters.length === 7 &&
      round.endsAt - round.startsAt === 30_000 &&
      round.check.hashes.length === answers.length &&
      round.check.bonusHashes.length === accepted.length - answers.length &&
      round.totals.words === answers.length,
    { hashes: round.check.hashes.length, answers: answers.length, bonus: round.check.bonusHashes?.length, accepted: accepted.length },
  )
  const startsIn = round.startsAt - countdown.room.serverNow
  check('countdown ≈ 3 s', startsIn > 2500 && startsIn <= 3000, startsIn)

  await b.waitFor((e) => e.type === 'snapshot' && e.room.phase === 'playing', 4000, 'playing')
  check('server moved to playing on its own timer', true)

  // Latency: A submits real answers; measure until B's stream shows A's word count.
  const words = answers.slice().sort((x, y) => x.length - y.length).slice(0, 25)
  const propagation = []
  const roundTrips = []
  let expectedCount = 0
  for (const w of words) {
    const target = ++expectedCount
    const t0 = performance.now()
    const wait = b.next(
      (e) => e.type === 'snapshot' && e.room.players.find((p) => p.id === meA.json.identity.id)?.wordCount === target,
      3000,
      `B sees ${w}`,
    )
    const res = await a.req('POST', `/api/rooms/${code}/actions`, { type: 'submit', word: w })
    if (!res.json?.outcome?.ok) throw new Error(`expected ${w} to be accepted: ${JSON.stringify(res.json)}`)
    roundTrips.push(res.ms)
    const ev = await wait
    propagation.push(ev.at - t0)
    await new Promise((r) => setTimeout(r, 120)) // stay under the 10/s rate limit
  }
  check(`${words.length} words accepted and propagated to the opponent`, propagation.length === words.length)

  const dup = await a.req('POST', `/api/rooms/${code}/actions`, { type: 'submit', word: words[0] })
  check('replay of an accepted word → duplicate (no extra points)', dup.json.outcome?.reason === 'duplicate')
  const nonWord = await a.req('POST', `/api/rooms/${code}/actions`, { type: 'submit', word: round.letters.slice(0, 3).join('') + 'q' })
  check('non-word is rejected', nonWord.json.outcome?.ok === false)
  const bonusWord = accepted.find((w) => bonusWords.has(w))
  if (bonusWord) {
    const bonus = await b.req('POST', `/api/rooms/${code}/actions`, { type: 'submit', word: bonusWord })
    check(`bonus word "${bonusWord}" is accepted and scored`, bonus.json.outcome?.ok === true && bonus.json.outcome.points > 0, bonus.json)
    await new Promise((r) => setTimeout(r, 1000)) // let B's rate-limit window reset before the burst below
  }

  // Rate limit: burst 12 submissions.
  const burst = await Promise.all(Array.from({ length: 12 }, () => b.req('POST', `/api/rooms/${code}/actions`, { type: 'submit', word: 'qqq' })))
  check('rate limit: >10 submits/s → 429', burst.some((r) => r.status === 429 && r.json.error === 'rate-limited'))

  // Answer leak: no plaintext answers in any snapshot before results.
  const leaked = []
  for (const ev of b.events.filter((e) => e.type === 'snapshot' && e.room.phase !== 'results')) {
    const json = JSON.stringify({ ...ev.room, myWords: [] })
    for (const w of accepted) if (json.includes(`"${w}"`)) leaked.push(w)
  }
  check('no plaintext answers (counted or bonus) in pre-results snapshots', leaked.length === 0, leaked.slice(0, 5))
  const playingSizes = b.events.filter((e) => e.type === 'snapshot' && e.room.phase === 'playing').map((e) => Buffer.byteLength(JSON.stringify(e)))

  // Presence while playing: B drops its stream, A sees connected:false, B reconnects and recovers state.
  b.closeEvents()
  await a.waitFor((e) => e.type === 'snapshot' && e.room.players.find((p) => p.id === meB.json.identity.id)?.connected === false, 5000, 'B disconnected')
  check('closing a stream marks the player disconnected (seat kept)', true)
  b.events = []
  await b.openEvents(code)
  const recovered = await b.waitFor((e) => e.type === 'snapshot', 3000, 'B reconnect snapshot')
  check('reconnect gets a full snapshot with myWords', recovered.room.meId === meB.json.identity.id && Array.isArray(recovered.room.myWords))

  // Results on the server timer.
  const results = await a.waitFor((e) => e.type === 'snapshot' && e.room.phase === 'results', 40_000, 'results')
  const res = results.room.results
  check('results: ranking + all answers revealed', res.answers.length === answers.length && res.ranking[0].playerId === meA.json.identity.id)
  check('results: score matches the shared table', res.ranking[0].score === results.room.players.find((p) => p.id === meA.json.identity.id).totalScore)
  const late = await a.req('POST', `/api/rooms/${code}/actions`, { type: 'submit', word: words.at(-1) })
  check('late submission after results → round-over', late.json.outcome?.reason === 'round-over')

  // Rematch → lobby, then kick B: B's stream gets closed:kicked.
  const rematch = await a.req('POST', `/api/rooms/${code}/actions`, { type: 'rematch' })
  check('rematch → lobby', rematch.status === 200)
  await a.waitFor((e) => e.type === 'snapshot' && e.room.phase === 'lobby', 3000, 'lobby')
  const kickWait = b.next((e) => e.type === 'closed', 3000, 'kicked')
  await a.req('POST', `/api/rooms/${code}/actions`, { type: 'kick', playerId: meB.json.identity.id })
  const kicked = await kickWait
  check('kicked player receives closed:kicked', kicked.reason === 'kicked')

  // Last player leaves → room deleted → remaining stream closed.
  const closeWait = a.next((e) => e.type === 'closed', 3000, 'room-closed')
  await a.req('POST', `/api/rooms/${code}/actions`, { type: 'leave' })
  const closed = await closeWait
  check('room closes when the last player leaves', closed.reason === 'room-closed')
  const gone = await a.req('GET', `/api/rooms/${code}`)
  check('deleted room → 404 not-found', gone.status === 404 && gone.json.error === 'not-found')
  a.closeEvents()
  b.closeEvents()

  const summary = {
    base: BASE,
    checks: checks.length,
    submitToOpponentSnapshotMs: { n: propagation.length, p50: round2(pct(propagation, 0.5)), p95: round2(pct(propagation, 0.95)), max: round2(Math.max(...propagation)) },
    submitRoundTripMs: { p50: round2(pct(roundTrips, 0.5)), p95: round2(pct(roundTrips, 0.95)) },
    snapshotBytesWhilePlaying: { avg: Math.round(playingSizes.reduce((s, x) => s + x, 0) / playingSizes.length), max: Math.max(...playingSizes) },
    rack: { length: 7, answers: answers.length },
  }
  console.log(JSON.stringify(summary, null, 2))
}

main().catch((err) => {
  console.error(err.message)
  process.exit(1)
})
