import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { answerHash } from '@/lib/game/core/hash'
import { totalsFor } from '@/lib/game/core/solver'
import { COUNTDOWN_MS, type IntentResponse, type RoomSnapshot } from '@/lib/game/protocol'
import { MemoryBus } from '../realtime'
import type { NewPlayer } from './machine'
import { RoomService, type CompletedRound, type StreamSink } from './service'
import { MemoryRoomStore } from './store'
import { DISCONNECT_GRACE_MS, IDLE_NO_CONNECTION_MS, SUBMIT_GRACE_MS } from './types'

const ANSWERS = ['notes', 'onset', 'stone', 'tones', 'nest', 'nose', 'note', 'tone', 'eon', 'net', 'not', 'one', 'ten', 'toe']
const T0 = 1_760_000_000_000

const host = { id: 'g_hosthost', name: 'Clever Fox', kind: 'guest' as const }
const bob = { id: 'g_bobbobbo', name: 'Witty Owl', kind: 'guest' as const }
const cat = { id: 'u_catcatca', name: 'Calm Cat', kind: 'user' as const }
const dan = { id: 'g_dandanda', name: 'Daring Dan', kind: 'guest' as const }

let store: MemoryRoomStore
let bus: MemoryBus
let service: RoomService
let completed: CompletedRound[]
let codes: string[]

function makeService() {
  completed = []
  codes = ['ROOMA', 'ROOMB', 'ROOMC', 'ROOMD', 'ROOME', 'ROOMF', 'ROOMG', 'ROOMH']
  store = new MemoryRoomStore()
  bus = new MemoryBus()
  service = new RoomService({
    store,
    bus,
    makeRound: () => ({
      seed: 'seed1234',
      salt: 'salt5678',
      puzzle: { letters: ['s', 't', 'o', 'n', 'e'], answers: ANSWERS.slice(), totals: totalsFor(ANSWERS) },
    }),
    randomCode: () => codes.shift() ?? 'ZZZZZ',
    onRoundComplete: (r) => {
      completed.push(r)
    },
  })
}

beforeEach(() => {
  vi.useFakeTimers({ now: T0 })
  makeService()
})
afterEach(() => {
  service.dispose()
  vi.useRealTimers()
})

/** A recording stream sink. */
function recorder() {
  const events: Array<{ type: 'snapshot'; room: RoomSnapshot } | { type: 'ping'; serverNow: number } | { type: 'closed'; reason: string }> = []
  const sink: StreamSink = {
    snapshot: (room) => events.push({ type: 'snapshot', room }),
    ping: (serverNow) => events.push({ type: 'ping', serverNow }),
    closed: (reason) => events.push({ type: 'closed', reason }),
  }
  const snapshots = () => events.filter((e): e is { type: 'snapshot'; room: RoomSnapshot } => e.type === 'snapshot').map((e) => e.room)
  const last = () => snapshots().at(-1) as RoomSnapshot
  return { events, sink, snapshots, last }
}

async function settle() {
  await vi.advanceTimersByTimeAsync(0)
}

async function createRoom(settings: Record<string, unknown> = {}) {
  const res = await service.create(host, settings)
  if (!res.ok) throw new Error(res.message)
  return res.snapshot
}

async function act(code: string, playerId: string, intent: unknown): Promise<IntentResponse> {
  return (await service.act(code, playerId, intent)).body
}

/** Room with host + bob (ready) connected through streams, round started and playing. */
async function playingRoom(extra: NewPlayer[] = []) {
  const room = await createRoom({ durationSec: 60 })
  await service.join(room.code, bob)
  for (const p of extra) await service.join(room.code, p)
  const hostStream = recorder()
  const bobStream = recorder()
  const h = await service.openStream(room.code, host.id, hostStream.sink)
  const b = await service.openStream(room.code, bob.id, bobStream.sink)
  if (!h.ok || !b.ok) throw new Error('stream failed')
  await act(room.code, bob.id, { type: 'ready', ready: true })
  for (const p of extra) await act(room.code, p.id, { type: 'ready', ready: true })
  expect(await act(room.code, host.id, { type: 'start' })).toMatchObject({ ok: true })
  await vi.advanceTimersByTimeAsync(COUNTDOWN_MS)
  return { code: room.code, hostStream, bobStream, hostHandle: h.handle, bobHandle: b.handle }
}

describe('create & join', () => {
  it('creates a lobby with defaults and the creator as host', async () => {
    const snap = await createRoom()
    expect(snap).toMatchObject({
      code: 'ROOMA',
      version: 1,
      meId: host.id,
      phase: 'lobby',
      hostId: host.id,
      settings: { length: 6, durationSec: 120, maxPlayers: 4, isPublic: false },
      round: null,
      results: null,
      myWords: [],
    })
    expect(snap.players).toEqual([
      { id: host.id, name: 'Clever Fox', isHost: true, ready: true, connected: false, score: 0, wordCount: 0, totalScore: 0, spectating: false },
    ])
  })

  it('validates settings', async () => {
    for (const bad of [{ length: 4 }, { durationSec: 10 }, { durationSec: 301 }, { maxPlayers: 9 }, { isPublic: 'yes' }, { foo: 1 }]) {
      const res = await service.create(host, bad)
      expect(res).toMatchObject({ ok: false, error: 'invalid' })
    }
  })

  it('join is idempotent and dedupes display names', async () => {
    const { code } = await createRoom()
    const twin = { id: 'g_twintwin', name: 'Clever Fox', kind: 'guest' as const }
    const a = await service.join(code, twin)
    const b = await service.join(code, twin)
    expect(a.ok && b.ok).toBe(true)
    if (!b.ok) return
    expect(b.snapshot.players.map((p) => p.name)).toEqual(['Clever Fox', 'Clever Fox 2'])
    expect(b.snapshot.meId).toBe(twin.id)
  })

  it('rejects unknown rooms and full rooms', async () => {
    expect(await service.join('NOPE1', bob)).toMatchObject({ ok: false, error: 'not-found' })
    const { code } = await createRoom({ maxPlayers: 2 })
    await service.join(code, bob)
    expect(await service.join(code, cat)).toMatchObject({ ok: false, error: 'room-full' })
  })

  it('lets non-members read the room without personal data', async () => {
    const { code } = await createRoom()
    const snap = await service.snapshot(code, 'g_stranger')
    expect(snap).toMatchObject({ meId: null, myWords: [] })
    expect(await service.snapshot('NOPE1', null)).toBeNull()
  })

  it('rate-limits room creation per identity', async () => {
    for (let i = 0; i < 6; i++) expect((await service.create(host, {})).ok).toBe(true)
    expect(await service.create(host, {})).toMatchObject({ ok: false, error: 'rate-limited' })
  })
})

describe('lobby intents', () => {
  it('start requires host, ≥2 players and every non-host ready', async () => {
    const { code } = await createRoom()
    expect(await act(code, host.id, { type: 'start' })).toMatchObject({ ok: false, error: 'invalid' })
    await service.join(code, bob)
    expect(await act(code, bob.id, { type: 'start' })).toMatchObject({ ok: false, error: 'not-host' })
    expect(await act(code, host.id, { type: 'start' })).toMatchObject({ ok: false, error: 'invalid' })
    expect(await act(code, bob.id, { type: 'ready', ready: true })).toMatchObject({ ok: true })
    expect(await act(code, host.id, { type: 'start' })).toMatchObject({ ok: true })
    expect(await act(code, host.id, { type: 'start' })).toMatchObject({ ok: false, error: 'bad-phase' })
  })

  it('ready toggles both ways ("not ready" really means not ready — v1 bug 1)', async () => {
    const { code } = await createRoom()
    await service.join(code, bob)
    await act(code, bob.id, { type: 'ready', ready: true })
    expect((await service.snapshot(code, bob.id))?.players[1].ready).toBe(true)
    await act(code, bob.id, { type: 'ready', ready: false })
    expect((await service.snapshot(code, bob.id))?.players[1].ready).toBe(false)
    const before = (await service.snapshot(code, bob.id))?.version
    const same = await act(code, bob.id, { type: 'ready', ready: false })
    expect(same).toMatchObject({ ok: true, version: before })
  })

  it('settings: host only, lobby only, validated', async () => {
    const { code } = await createRoom()
    await service.join(code, bob)
    expect(await act(code, bob.id, { type: 'settings', settings: { length: 7 } })).toMatchObject({ error: 'not-host' })
    expect(await act(code, host.id, { type: 'settings', settings: { length: 11 } })).toMatchObject({ error: 'invalid' })
    expect(await act(code, host.id, { type: 'settings', settings: { maxPlayers: 1 } })).toMatchObject({ error: 'invalid' })
    expect(await act(code, host.id, { type: 'settings', settings: { length: 7, isPublic: true } })).toMatchObject({ ok: true })
    expect((await service.snapshot(code, null))?.settings).toMatchObject({ length: 7, isPublic: true })
    await service.join(code, cat)
    expect(await act(code, host.id, { type: 'settings', settings: { maxPlayers: 2 } })).toMatchObject({ error: 'invalid' })
  })

  it('rejects malformed intents and strangers', async () => {
    const { code } = await createRoom()
    expect(await act(code, host.id, { type: 'dance' })).toMatchObject({ error: 'invalid' })
    expect(await act(code, host.id, null)).toMatchObject({ error: 'invalid' })
    expect(await act(code, host.id, { type: 'ready' })).toMatchObject({ error: 'invalid' })
    expect(await act(code, 'g_stranger', { type: 'ready', ready: true })).toMatchObject({ error: 'not-in-room' })
    expect(await act('NOPE1', host.id, { type: 'ready', ready: true })).toMatchObject({ error: 'not-found' })
    expect((await service.act(code, 'g_stranger', { type: 'leave' })).status).toBe(403)
  })

  it('kick: host only, lobby only; the kicked stream gets closed:kicked', async () => {
    const { code } = await createRoom()
    await service.join(code, bob)
    await service.join(code, cat)
    const bobStream = recorder()
    const catStream = recorder()
    await service.openStream(code, bob.id, bobStream.sink)
    await service.openStream(code, cat.id, catStream.sink)
    expect(await act(code, bob.id, { type: 'kick', playerId: cat.id })).toMatchObject({ error: 'not-host' })
    expect(await act(code, host.id, { type: 'kick', playerId: host.id })).toMatchObject({ error: 'invalid' })
    expect(await act(code, host.id, { type: 'kick', playerId: bob.id })).toMatchObject({ ok: true })
    await settle()
    expect(bobStream.events.at(-1)).toEqual({ type: 'closed', reason: 'kicked' })
    expect(catStream.last().players.map((p) => p.id)).toEqual([host.id, cat.id])
    expect(bus.subscriberCount()).toBe(1)
  })
})

describe('round lifecycle', () => {
  it('countdown → playing → results on server timers', async () => {
    const { code } = await createRoom({ durationSec: 30 })
    await service.join(code, bob)
    const s = recorder()
    await service.openStream(code, bob.id, s.sink)
    await act(code, bob.id, { type: 'ready', ready: true })
    await act(code, host.id, { type: 'start' })
    await settle()
    const countdown = s.last()
    expect(countdown.phase).toBe('countdown')
    expect(countdown.round).toMatchObject({
      number: 1,
      letters: ['s', 't', 'o', 'n', 'e'],
      startsAt: T0 + COUNTDOWN_MS,
      endsAt: T0 + COUNTDOWN_MS + 30_000,
      totals: totalsFor(ANSWERS),
    })
    expect(countdown.round?.check.salt).toBe('salt5678')
    expect(countdown.round?.check.hashes).toEqual(ANSWERS.map((w) => answerHash('salt5678', w)).sort())

    await vi.advanceTimersByTimeAsync(COUNTDOWN_MS - 1)
    expect(s.last().phase).toBe('countdown')
    await vi.advanceTimersByTimeAsync(2)
    expect(s.last().phase).toBe('playing')

    await vi.advanceTimersByTimeAsync(30_000 + SUBMIT_GRACE_MS)
    const results = s.last()
    expect(results.phase).toBe('results')
    expect(results.results?.answers).toEqual(ANSWERS)
    expect(completed).toHaveLength(1)
  })

  it('judges submissions on the server and keeps scores', async () => {
    const { code, hostStream, bobStream } = await playingRoom()
    expect(await act(code, bob.id, { type: 'submit', word: ' Stone ' })).toMatchObject({
      ok: true,
      outcome: { ok: true, word: 'stone', points: 1200, pangram: true },
    })
    expect(await act(code, bob.id, { type: 'submit', word: 'stone' })).toMatchObject({ outcome: { ok: false, reason: 'duplicate' } })
    expect(await act(code, bob.id, { type: 'submit', word: 'onts' })).toMatchObject({ outcome: { ok: false, reason: 'not-a-word' } })
    expect(await act(code, bob.id, { type: 'submit', word: 'zzz' })).toMatchObject({ outcome: { ok: false, reason: 'not-in-rack' } })
    expect(await act(code, bob.id, { type: 'submit', word: 'no' })).toMatchObject({ outcome: { ok: false, reason: 'too-short' } })
    expect(await act(code, host.id, { type: 'submit', word: 'note' })).toMatchObject({ outcome: { ok: true, points: 300 } })
    await settle()

    const bobView = bobStream.last()
    expect(bobView.myWords).toEqual(['stone'])
    expect(bobView.players.find((p) => p.id === bob.id)).toMatchObject({ score: 1200, wordCount: 1 })
    expect(bobView.players.find((p) => p.id === host.id)).toMatchObject({ score: 300, wordCount: 1 })
    expect(hostStream.last().myWords).toEqual(['note'])
  })

  it('never puts plaintext answers in snapshots before results', async () => {
    const { code, bobStream } = await playingRoom()
    await act(code, bob.id, { type: 'submit', word: 'tone' })
    await settle()
    const payloads = bobStream.snapshots().map((s) => JSON.stringify({ ...s, myWords: [] }))
    for (const json of payloads) {
      for (const w of ['notes', 'onset', 'stone', 'tones', 'nest', 'nose']) expect(json).not.toContain(`"${w}"`)
    }
  })

  it('accepts a late word inside the 300 ms grace and rejects after it', async () => {
    const { code } = await playingRoom()
    await vi.advanceTimersByTimeAsync(60_000 + 200) // endsAt + 200 ms
    expect(await act(code, bob.id, { type: 'submit', word: 'tone' })).toMatchObject({ outcome: { ok: true } })
    await vi.advanceTimersByTimeAsync(101) // endsAt + 301 ms → results
    expect(await act(code, bob.id, { type: 'submit', word: 'note' })).toMatchObject({ outcome: { ok: false, reason: 'round-over' } })
    const snap = await service.snapshot(code, bob.id)
    expect(snap?.phase).toBe('results')
    expect(snap?.results?.ranking[0]).toMatchObject({ playerId: bob.id, score: 300, words: ['tone'] })
  })

  it('rejects submissions in the lobby and during the countdown', async () => {
    const { code } = await createRoom()
    await service.join(code, bob)
    expect(await act(code, bob.id, { type: 'submit', word: 'tone' })).toMatchObject({ error: 'bad-phase' })
    await act(code, bob.id, { type: 'ready', ready: true })
    await act(code, host.id, { type: 'start' })
    expect(await act(code, bob.id, { type: 'submit', word: 'tone' })).toMatchObject({ outcome: { ok: false, reason: 'round-over' } })
  })

  it('rate-limits submissions to 10 per second per player', async () => {
    const { code } = await playingRoom()
    const outcomes: IntentResponse[] = []
    for (let i = 0; i < 11; i++) outcomes.push(await act(code, bob.id, { type: 'submit', word: 'xxx' }))
    expect(outcomes.slice(0, 10).every((o) => o.ok)).toBe(true)
    expect(outcomes[10]).toMatchObject({ ok: false, error: 'rate-limited' })
    expect((await service.act(code, bob.id, { type: 'submit', word: 'xxx' })).status).toBe(429)
    await vi.advanceTimersByTimeAsync(1001)
    expect(await act(code, bob.id, { type: 'submit', word: 'xxx' })).toMatchObject({ ok: true })
    // Another player has their own budget.
    expect(await act(code, host.id, { type: 'submit', word: 'xxx' })).toMatchObject({ ok: true })
  })

  it('ranks results, reveals answers, accumulates totalScore and rematches', async () => {
    const { code, bobStream } = await playingRoom()
    await act(code, bob.id, { type: 'submit', word: 'tone' })
    await act(code, host.id, { type: 'submit', word: 'stone' })
    await act(code, host.id, { type: 'submit', word: 'one' })
    await vi.advanceTimersByTimeAsync(60_000 + SUBMIT_GRACE_MS)
    const snap = bobStream.last()
    expect(snap.phase).toBe('results')
    expect(snap.results).toMatchObject({
      number: 1,
      ranking: [
        { playerId: host.id, name: 'Clever Fox', score: 1300, words: ['stone', 'one'] },
        { playerId: bob.id, name: 'Witty Owl', score: 300, words: ['tone'] },
      ],
      answers: ANSWERS,
    })
    expect(snap.players.map((p) => p.totalScore)).toEqual([1300, 300])
    expect(completed[0]).toMatchObject({ code, number: 1, length: 6, players: [{ rank: 1, score: 1300 }, { rank: 2, score: 300 }] })

    expect(await act(code, bob.id, { type: 'rematch' })).toMatchObject({ error: 'not-host' })
    expect(await act(code, host.id, { type: 'rematch' })).toMatchObject({ ok: true })
    const lobby = await service.snapshot(code, bob.id)
    expect(lobby).toMatchObject({ phase: 'lobby', round: null, results: null, myWords: [] })
    expect(lobby?.players.map((p) => [p.score, p.wordCount, p.totalScore, p.ready])).toEqual([
      [0, 0, 1300, true],
      [0, 0, 300, false],
    ])
    await act(code, bob.id, { type: 'ready', ready: true })
    await act(code, host.id, { type: 'start' })
    expect((await service.snapshot(code, bob.id))?.round?.number).toBe(2)
  })

  it('mid-round joiners spectate, cannot submit, are not ranked, and play after rematch', async () => {
    const { code } = await playingRoom()
    const res = await service.join(code, cat)
    expect(res.ok && res.snapshot.players.find((p) => p.id === cat.id)?.spectating).toBe(true)
    await service.openStream(code, cat.id, recorder().sink)
    expect(await act(code, cat.id, { type: 'submit', word: 'tone' })).toMatchObject({ error: 'bad-phase' })
    await vi.advanceTimersByTimeAsync(60_000 + SUBMIT_GRACE_MS)
    const snap = await service.snapshot(code, cat.id)
    expect(snap?.results?.ranking.map((r) => r.playerId)).toEqual([host.id, bob.id])
    await act(code, host.id, { type: 'rematch' })
    expect((await service.snapshot(code, cat.id))?.players.find((p) => p.id === cat.id)?.spectating).toBe(false)
  })

  it('a player who leaves mid-round keeps their line in the results', async () => {
    const { code } = await playingRoom([cat])
    await act(code, cat.id, { type: 'submit', word: 'stone' })
    expect(await act(code, cat.id, { type: 'leave' })).toMatchObject({ ok: true })
    await vi.advanceTimersByTimeAsync(60_000 + SUBMIT_GRACE_MS)
    const snap = await service.snapshot(code, host.id)
    expect(snap?.players.map((p) => p.id)).toEqual([host.id, bob.id])
    expect(snap?.results?.ranking[0]).toMatchObject({ playerId: cat.id, score: 1200 })
    expect(completed[0].players[0]).toMatchObject({ playerId: cat.id, kind: 'user' })
  })
})

describe('presence, host transfer and cleanup', () => {
  it('open streams mark a player connected; duplicate tabs count once', async () => {
    const { code } = await createRoom()
    const a = recorder()
    const b = recorder()
    const s1 = await service.openStream(code, host.id, a.sink)
    const s2 = await service.openStream(code, host.id, b.sink)
    expect(a.last().players[0].connected).toBe(true)
    if (!s1.ok || !s2.ok) throw new Error('stream failed')
    s1.handle.close()
    await settle()
    expect((await service.snapshot(code, null))?.players[0].connected).toBe(true)
    s2.handle.close()
    await settle()
    expect((await service.snapshot(code, null))?.players[0].connected).toBe(false)
  })

  it('first stream message is a snapshot, versions strictly increase, pings every 15 s', async () => {
    const { code } = await createRoom()
    await service.join(code, bob)
    const s = recorder()
    await service.openStream(code, host.id, s.sink)
    expect(s.events[0].type).toBe('snapshot')
    await act(code, bob.id, { type: 'ready', ready: true })
    await act(code, bob.id, { type: 'ready', ready: false })
    await settle()
    const versions = s.snapshots().map((x) => x.version)
    expect(versions.length).toBeGreaterThanOrEqual(2)
    for (let i = 1; i < versions.length; i++) expect(versions[i]).toBeGreaterThan(versions[i - 1])
    await vi.advanceTimersByTimeAsync(15_000)
    expect(s.events.at(-1)).toEqual({ type: 'ping', serverNow: Date.now() })
  })

  it('refuses streams for non-members and unknown rooms', async () => {
    const { code } = await createRoom()
    expect(await service.openStream(code, 'g_stranger', recorder().sink)).toMatchObject({ ok: false, error: 'not-in-room' })
    expect(await service.openStream('NOPE1', host.id, recorder().sink)).toMatchObject({ ok: false, error: 'not-found' })
  })

  it('removes a disconnected lobby player after the 30 s grace', async () => {
    const { code } = await createRoom()
    const h = recorder()
    await service.openStream(code, host.id, h.sink)
    await service.join(code, bob) // never opens a stream
    await vi.advanceTimersByTimeAsync(DISCONNECT_GRACE_MS - 1000)
    expect((await service.snapshot(code, null))?.players).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(1001)
    expect(h.last().players.map((p) => p.id)).toEqual([host.id])
  })

  it('keeps disconnected players during a round (no 10-second kick — v1 bug 5)', async () => {
    const { code, bobHandle } = await playingRoom()
    bobHandle.close()
    await vi.advanceTimersByTimeAsync(45_000)
    const snap = await service.snapshot(code, null)
    expect(snap?.players.find((p) => p.id === bob.id)).toMatchObject({ connected: false })
  })

  it('host leaving passes host to the earliest-joined connected player', async () => {
    const { code } = await createRoom()
    await service.join(code, bob)
    await service.join(code, cat)
    await service.openStream(code, cat.id, recorder().sink) // bob joined earlier but isn't connected
    expect(await act(code, host.id, { type: 'leave' })).toMatchObject({ ok: true })
    expect((await service.snapshot(code, null))?.hostId).toBe(cat.id)
  })

  it('a disconnected host loses host rights after the grace when someone else is connected', async () => {
    const { code, hostHandle, bobStream } = await playingRoom()
    await vi.advanceTimersByTimeAsync(60_000 + SUBMIT_GRACE_MS) // results
    hostHandle.close()
    await vi.advanceTimersByTimeAsync(DISCONNECT_GRACE_MS + 10)
    expect(bobStream.last().hostId).toBe(bob.id)
    expect(await act(code, bob.id, { type: 'rematch' })).toMatchObject({ ok: true })
  })

  it('deletes the room when the last player leaves and closes remaining streams', async () => {
    const { code } = await createRoom()
    const tab = recorder()
    await service.openStream(code, host.id, tab.sink)
    await act(code, host.id, { type: 'leave' })
    await settle()
    expect(await service.snapshot(code, null)).toBeNull()
    expect(tab.events.at(-1)).toEqual({ type: 'closed', reason: 'room-closed' })
    expect(bus.subscriberCount()).toBe(0)
  })

  it('sweeps rooms idle for 30 minutes without connections', async () => {
    const { code } = await createRoom()
    await service.openStream(code, host.id, recorder().sink).then((r) => r.ok && r.handle.close())
    await vi.advanceTimersByTimeAsync(IDLE_NO_CONNECTION_MS + 60_000)
    expect(store.size).toBe(0)
  })

  it('lists public, joinable, live rooms newest first', async () => {
    const pub1 = await createRoom({ isPublic: true })
    await service.openStream(pub1.code, host.id, recorder().sink)
    vi.advanceTimersByTime(10)
    const pub2 = (await service.create(bob, { isPublic: true, maxPlayers: 2 })) as { ok: true; snapshot: RoomSnapshot }
    await service.openStream(pub2.snapshot.code, bob.id, recorder().sink)
    const priv = (await service.create(cat, {})) as { ok: true; snapshot: RoomSnapshot }
    await service.openStream(priv.snapshot.code, cat.id, recorder().sink)
    let list = await service.listPublic()
    expect(list.map((r) => r.code)).toEqual([pub2.snapshot.code, pub1.code])
    expect(list[1]).toEqual({ code: pub1.code, hostName: 'Clever Fox', players: 1, maxPlayers: 4, length: 6, durationSec: 120, phase: 'lobby' })
    await service.join(pub2.snapshot.code, dan) // now full
    list = await service.listPublic()
    expect(list.map((r) => r.code)).toEqual([pub1.code])
  })

  it('renames a player in every room', async () => {
    const { code } = await createRoom()
    await service.renamePlayer(host.id, 'Speedy Gonzo')
    expect((await service.snapshot(code, null))?.players[0].name).toBe('Speedy Gonzo')
  })
})
