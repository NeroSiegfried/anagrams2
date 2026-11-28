// API-level scenarios: puzzle generation cost and integrity attacks. No browser needed.
import { stats, sleep, round } from '../lib/browser.mjs'
import { solve } from '../lib/lexicon.mjs'
import { httpGet } from '../lib/http.mjs'

const LENGTHS = [6, 7, 8]
const scoreOf = (len) => (len === 3 ? 100 : len === 4 ? 300 : len === 5 ? 1200 : len === 6 ? 2000 : 2000 + 400 * (len - 6))

async function shim(shimUrl, path) {
  try {
    const r = await fetch(`${shimUrl}${path}`)
    return r.json()
  } catch {
    return null
  }
}

/** What it costs to get one playable solo puzzle (the client's real sequence of requests). */
export async function puzzleApi({ base, target, shimUrl, runs = 40 }) {
  const out = {}
  const dbLatencies = target === 'v1' ? [0, 20] : [0]
  for (const dbMs of dbLatencies) {
    if (target === 'v1') {
      await shim(shimUrl, `/__latency?ms=${dbMs}`)
      await shim(shimUrl, '/__reset')
    }
    const times = []
    const bytes = []
    const answers = []
    const serverTimings = []
    for (let i = 0; i < runs; i++) {
      const length = LENGTHS[i % LENGTHS.length]
      const t0 = performance.now()
      if (target === 'v1') {
        const r1 = await httpGet(`${base}/api/random-word?length=${length}`)
        const word = JSON.parse(r1.body).word
        const r2 = await httpGet(`${base}/api/possible-words?letters=${encodeURIComponent(word)}&withoutDefinitions=true`)
        times.push(performance.now() - t0)
        bytes.push(r1.body.length + r2.body.length)
        answers.push(JSON.parse(r2.body).words.length)
      } else {
        const seed = `bench${i}${Math.random().toString(36).slice(2, 8)}`
        const r = await httpGet(`${base}/api/puzzle?length=${length}&seed=${seed}`)
        times.push(performance.now() - t0)
        bytes.push(r.body.length)
        answers.push(JSON.parse(r.body).answers.length)
        // Server-Timing: dict;dur=…, gen;dur=…, total;dur=…  → take "total"
        const st = r.headers['server-timing']
        const m = st && /total;dur=([\d.]+)/.exec(st)
        if (m) serverTimings.push(Number(m[1]))
      }
    }
    const db = target === 'v1' ? await shim(shimUrl, '/__stats') : null
    out[`dbRtt${dbMs}ms`] = {
      runs,
      httpRequestsPerPuzzle: target === 'v1' ? 2 : 1,
      sequentialRoundTripsPerPuzzle: target === 'v1' ? 2 : 1,
      latencyMs: stats(times),
      serverTimingMs: serverTimings.length ? stats(serverTimings) : undefined,
      responseBytes: stats(bytes),
      answersPerPuzzle: stats(answers),
      dbStatementsPerPuzzle: db ? round(db.statements / runs, 2) : 0,
      dbTimePerPuzzleMs: db ? round(db.totalMs / runs, 1) : 0,
    }
  }
  if (target === 'v1') await shim(shimUrl, '/__latency?ms=0')
  // Cacheability of the response (v2 puzzles are immutable and keyed by seed).
  if (target === 'v2') {
    const r = await httpGet(`${base}/api/puzzle?length=6&seed=cachecheck`)
    out.cacheControl = r.headers['cache-control'] ?? null
  } else {
    const r = await httpGet(`${base}/api/random-word?length=6`)
    out.cacheControl = r.headers['cache-control'] ?? null
  }
  return out
}

// ---------------------------------------------------------------------------------------------------------
// Integrity: can a client cheat or act as someone else?

class Jar {
  constructor() {
    this.cookies = new Map()
  }
  header() {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ')
  }
  store(res) {
    const set = res.headers.getSetCookie ? res.headers.getSetCookie() : []
    for (const c of set) {
      const [pair] = c.split(';')
      const i = pair.indexOf('=')
      this.cookies.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim())
    }
  }
  async fetch(url, init = {}) {
    const res = await fetch(url, { ...init, headers: { 'content-type': 'application/json', ...(init.headers || {}), cookie: this.header() } })
    this.store(res)
    return res
  }
  async json(url, body, method = 'POST') {
    const res = await this.fetch(url, { method, body: body === undefined ? undefined : JSON.stringify(body) })
    let data = null
    try {
      data = await res.json()
    } catch {}
    return { status: res.status, data }
  }
}

const post = async (url, body) => {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  let data = null
  try {
    data = await r.json()
  } catch {}
  return { status: r.status, data }
}

function leakedAnswers(text, letters) {
  const answers = solve(letters).filter((w) => w.length >= 4)
  return answers.filter((w) => text.includes(`"${w}"`))
}

export async function integrity({ base, target }) {
  return target === 'v1' ? integrityV1(base) : integrityV2(base)
}

async function integrityV1(base) {
  const results = []
  const mk = async (tag) => {
    const id = `${tag}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
    await post(`${base}/api/auth/signup`, { username: id, email: `${id}@bench.test`, password: 'benchpass123', displayName: id })
    const l = await post(`${base}/api/auth/login`, { email: `${id}@bench.test`, password: 'benchpass123' })
    return { id: l.data.user.id, name: id }
  }
  const host = await mk('ih')
  const guest = await mk('ig')
  const lobby = async (gameId) => {
    const r = await fetch(`${base}/api/games/${gameId}/lobby`)
    return { text: await r.text() }
  }
  const scoreOfPlayer = async (gameId, userId) => {
    const { text } = await lobby(gameId)
    return JSON.parse(text).game.game_players.find((p) => p.user_id === userId)?.score ?? null
  }

  const g = await post(`${base}/api/games/create`, { isPublic: false, createdBy: host.id, wordLength: 6, timeLimit: 120, username: host.name })
  const gameId = g.data.gameId
  await post(`${base}/api/games/join`, { gameId, userId: guest.id, username: guest.name })

  // 1. Unauthenticated settings change (PATCH has no identity check at all)
  const patch = await fetch(`${base}/api/games/${gameId}/settings`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ is_public: true }) })
  results.push({ test: 'change room settings with no identity', vulnerable: patch.status === 200, detail: `PATCH /settings → ${patch.status}` })

  // 2. Guest starts the game by sending the host's userId
  const start = await post(`${base}/api/games/${gameId}/start`, { userId: host.id })
  results.push({ test: "start the game as the host (spoofed id)", vulnerable: start.status === 200, detail: `POST /start {userId: host} from guest → ${start.status}` })

  // 3. Answer leak during the round
  const l1 = await lobby(gameId)
  const game = JSON.parse(l1.text).game
  const letters = game.base_word.split('')
  const leaked = leakedAnswers(l1.text, letters)
  results.push({ test: 'answers visible to players during the round', vulnerable: leaked.length > 0, detail: `${leaked.length} answers (≥4 letters) in plaintext in GET /lobby; valid_words has ${game.valid_words?.length ?? 0} entries` })

  // 4. Points for a non-word
  const before = await scoreOfPlayer(gameId, guest.id)
  const nonWord = await post(`${base}/api/games/${gameId}/update-score`, { userId: guest.id, username: guest.name, word: 'qzxqzx' })
  const after = await scoreOfPlayer(gameId, guest.id)
  results.push({ test: 'score points with a non-word', vulnerable: after > before, detail: `"qzxqzx" → HTTP ${nonWord.status}, score ${before} → ${after}` })

  // 5. Replay the same valid word
  const word = solve(letters).find((w) => w.length >= 4) || solve(letters)[0]
  const b2 = await scoreOfPlayer(gameId, guest.id)
  await post(`${base}/api/games/${gameId}/update-score`, { userId: guest.id, username: guest.name, word })
  await post(`${base}/api/games/${gameId}/update-score`, { userId: guest.id, username: guest.name, word })
  const a2 = await scoreOfPlayer(gameId, guest.id)
  results.push({ test: 'score the same word twice (replay)', vulnerable: a2 - b2 > scoreOf(word.length), detail: `"${word}" ×2 → +${a2 - b2} (one word is worth ${scoreOf(word.length)})` })

  // 6. Add points to another player
  const hb = await scoreOfPlayer(gameId, host.id)
  await post(`${base}/api/games/${gameId}/update-score`, { userId: host.id, username: host.name, word })
  const ha = await scoreOfPlayer(gameId, host.id)
  results.push({ test: "change another player's score", vulnerable: ha > hb, detail: `guest sends {userId: host} → host score ${hb} → ${ha}` })

  // 7. Submit after the round is over
  const g2 = await post(`${base}/api/games/create`, { isPublic: false, createdBy: host.id, wordLength: 6, timeLimit: 2, username: host.name })
  await post(`${base}/api/games/join`, { gameId: g2.data.gameId, userId: guest.id, username: guest.name })
  await post(`${base}/api/games/${g2.data.gameId}/start`, { userId: host.id })
  await sleep(4000)
  await lobby(g2.data.gameId) // v1 only marks games finished lazily when someone polls
  const lb = await scoreOfPlayer(g2.data.gameId, guest.id)
  const late = await post(`${base}/api/games/${g2.data.gameId}/update-score`, { userId: guest.id, username: guest.name, word: 'late' })
  const la = await scoreOfPlayer(g2.data.gameId, guest.id)
  results.push({ test: 'score after the round has ended', vulnerable: la > lb, detail: `2 s round, submit at +4 s → HTTP ${late.status}, score ${lb} → ${la}` })

  return { results, vulnerable: results.filter((r) => r.vulnerable).length, total: results.length }
}

async function integrityV2(base) {
  const results = []
  const host = new Jar()
  const guest = new Jar()
  const hostMe = (await host.json(`${base}/api/me`, undefined, 'GET')).data.identity
  await guest.json(`${base}/api/me`, undefined, 'GET')
  const created = await host.json(`${base}/api/rooms`, { settings: { length: 6, durationSec: 30, maxPlayers: 4, isPublic: false } })
  const code = created.data.code
  const join = await guest.json(`${base}/api/rooms/${code}/join`, {})
  const guestId = join.data.meId
  const act = (jar, intent) => jar.json(`${base}/api/rooms/${code}/actions`, intent)
  const snap = async (jar) => {
    const r = await jar.fetch(`${base}/api/rooms/${code}`)
    const text = await r.text()
    return { text, data: JSON.parse(text) }
  }
  const scoreOfPlayer = async (id) => (await snap(host)).data.players.find((p) => p.id === id)?.score ?? null

  // 1. Settings change by a non-host, with and without a spoofed id
  const s1 = await act(guest, { type: 'settings', settings: { isPublic: true }, userId: hostMe.id, playerId: hostMe.id })
  results.push({ test: 'change room settings with no identity', vulnerable: s1.status < 300 && s1.data?.ok === true, detail: `guest settings intent → HTTP ${s1.status} ${s1.data?.error ?? ''}` })

  // 2. Guest tries to start (spoofing the host's id in the body)
  await act(guest, { type: 'ready', ready: true })
  const st = await act(guest, { type: 'start', userId: hostMe.id, playerId: hostMe.id })
  results.push({ test: "start the game as the host (spoofed id)", vulnerable: st.status < 300 && st.data?.ok === true, detail: `guest start intent → HTTP ${st.status} ${st.data?.error ?? ''}` })

  // Host starts for real; wait for the countdown to finish
  await act(host, { type: 'start' })
  let s = await snap(guest)
  const startsAt = s.data.round.startsAt
  await sleep(Math.max(0, startsAt - s.data.serverNow) + 300)
  s = await snap(guest)

  // 3. Answer leak (REST snapshot + first SSE message)
  const letters = s.data.round.letters
  let sseText = ''
  try {
    const ctrl = new AbortController()
    const res = await guest.fetch(`${base}/api/rooms/${code}/events`, { signal: ctrl.signal, headers: { accept: 'text/event-stream' } })
    const reader = res.body.getReader()
    const t0 = Date.now()
    while (!sseText.includes('\n\n') && Date.now() - t0 < 3000) {
      const { value, done } = await reader.read()
      if (done) break
      sseText += new TextDecoder().decode(value)
    }
    ctrl.abort()
  } catch {}
  const leaked = [...new Set([...leakedAnswers(s.text, letters), ...leakedAnswers(sseText, letters)])]
  results.push({ test: 'answers visible to players during the round', vulnerable: leaked.length > 0, detail: `${leaked.length} answers in plaintext in GET /api/rooms/:code + SSE snapshot; ${s.data.round.check?.hashes?.length ?? 0} salted hashes instead` })

  // 4. Non-word
  const b4 = await scoreOfPlayer(guestId)
  const nw = await act(guest, { type: 'submit', word: 'qzxqzx' })
  const a4 = await scoreOfPlayer(guestId)
  results.push({ test: 'score points with a non-word', vulnerable: a4 > b4, detail: `"qzxqzx" → ${nw.data?.outcome?.reason ?? nw.data?.error}, score ${b4} → ${a4}` })

  // 5. Replay
  const word = solve(letters).find((w) => w.length >= 4) || solve(letters)[0]
  const b5 = await scoreOfPlayer(guestId)
  const r1 = await act(guest, { type: 'submit', word })
  const r2 = await act(guest, { type: 'submit', word })
  const a5 = await scoreOfPlayer(guestId)
  results.push({ test: 'score the same word twice (replay)', vulnerable: a5 - b5 > scoreOf(word.length), detail: `"${word}" ×2 → ${r1.data?.outcome?.ok ? 'valid' : r1.data?.outcome?.reason}, then ${r2.data?.outcome?.reason ?? 'valid'}; +${a5 - b5}` })

  // 6. Another player's score
  const hb = await scoreOfPlayer(hostMe.id)
  await act(guest, { type: 'submit', word: solve(letters).find((w) => w !== word) || word, userId: hostMe.id, playerId: hostMe.id })
  const ha = await scoreOfPlayer(hostMe.id)
  results.push({ test: "change another player's score", vulnerable: ha > hb, detail: `guest submit with {playerId: host} → host score ${hb} → ${ha}` })

  // 7. After the round
  const end = (await snap(guest)).data
  await sleep(Math.max(0, end.round.endsAt - end.serverNow) + 1500)
  const lb = await scoreOfPlayer(guestId)
  const late = await act(guest, { type: 'submit', word: solve(letters).filter((w) => w !== word)[1] || 'late' })
  const la = await scoreOfPlayer(guestId)
  results.push({ test: 'score after the round has ended', vulnerable: la > lb, detail: `submit at endsAt+1.5 s → ${late.data?.outcome?.reason ?? late.data?.error ?? late.status}, score ${lb} → ${la}` })

  return { results, vulnerable: results.filter((r) => r.vulnerable).length, total: results.length }
}
