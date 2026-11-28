// Two real browsers in one room. Measures steady-state network/DB cost in the lobby and in a round,
// and how long it takes for the host's points to appear on the guest's screen.
import { MOBILE, PROBE_SCRIPT, networkMeter, netDelta, sleep, stats, round } from '../lib/browser.mjs'
import { solve } from '../lib/lexicon.mjs'

const WINDOW_MS = 20000

async function shim(shimUrl, path) {
  try {
    return await (await fetch(`${shimUrl}${path}`)).json()
  } catch {
    return null
  }
}

function perMinute(delta, ms) {
  const f = 60000 / ms
  return { requestsPerMin: round(delta.requests * f), kbPerMin: round((delta.bytes * f) / 1024), byUrl: delta.byUrl }
}

/** Watches a score on the page and reports every change to node with node's clock (same clock as the submitter). */
async function watchScore(page, reader, arg) {
  const events = []
  await page.exposeBinding('__benchScore', (_src, value) => events.push({ t: Date.now(), value }))
  await page.evaluate(
    ([readerSrc, a]) => {
      const read = new Function('arg', `return (${readerSrc})(arg)`)
      let last = read(a)
      const check = () => {
        const v = read(a)
        if (v !== last && v !== null && v !== undefined) {
          last = v
          window.__benchScore(v)
        }
      }
      new MutationObserver(check).observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true })
    },
    [reader.toString(), arg],
  )
  return events
}

export async function multiplayer({ browser, base, adapter, target, shimUrl }) {
  const hostCtx = await browser.newContext({ ...MOBILE })
  const guestCtx = await browser.newContext({ ...MOBILE })
  await hostCtx.addInitScript(PROBE_SCRIPT)
  await guestCtx.addInitScript(PROBE_SCRIPT)

  let lobbyUrl, gameUrl, hostId, startRound
  if (target === 'v1') {
    const host = await adapter.createUser(hostCtx.request, base, 'mh')
    const guest = await adapter.createUser(guestCtx.request, base, 'mg')
    await adapter.authenticate(hostCtx, host)
    await adapter.authenticate(guestCtx, guest)
    const gameId = await adapter.createGame(hostCtx.request, base, host, { length: 6, durationSec: 180 })
    await adapter.joinGame(guestCtx.request, base, gameId, guest)
    lobbyUrl = adapter.lobbyPath(gameId)
    gameUrl = adapter.gamePath(gameId)
    hostId = host.id
    startRound = async () => {
      await adapter.setReady(guestCtx.request, base, gameId, guest)
      await adapter.startGame(hostCtx.request, base, gameId, host)
    }
  } else {
    const snap = await adapter.createRoom(hostCtx.request, base, { length: 6, durationSec: 180 })
    await adapter.joinRoom(guestCtx.request, base, snap.code)
    lobbyUrl = gameUrl = adapter.roomPath(snap.code)
    hostId = snap.meId ?? snap.hostId
    startRound = async () => {
      await adapter.act(guestCtx.request, base, snap.code, { type: 'ready', ready: true })
      const r = await adapter.act(hostCtx.request, base, snap.code, { type: 'start' })
      if (r.status >= 300) throw new Error(`start failed ${r.status} ${JSON.stringify(r.body)}`)
    }
  }

  const hostPage = await hostCtx.newPage()
  const guestPage = await guestCtx.newPage()
  const hostNet = await networkMeter(hostPage)
  const guestNet = await networkMeter(guestPage)

  // ---- Lobby: both players waiting ----
  await hostPage.goto(base + lobbyUrl, { waitUntil: 'load' })
  await guestPage.goto(base + lobbyUrl, { waitUntil: 'load' })
  await sleep(3000)
  await shim(shimUrl, '/__reset')
  let h0 = hostNet.snapshot()
  let g0 = guestNet.snapshot()
  await sleep(WINDOW_MS)
  const lobbyDb = target === 'v1' ? await shim(shimUrl, '/__stats') : null
  const lobby = {
    host: perMinute(netDelta(h0, hostNet.snapshot()), WINDOW_MS),
    guest: perMinute(netDelta(g0, guestNet.snapshot()), WINDOW_MS),
    dbStatementsPerMin: lobbyDb ? round((lobbyDb.statements * 60000) / WINDOW_MS) : 0,
  }

  // ---- Start the round ----
  await startRound()
  if (target === 'v1') {
    await hostPage.goto(base + gameUrl, { waitUntil: 'load' })
    await guestPage.goto(base + gameUrl, { waitUntil: 'load' })
  }
  await adapter.waitPlayable(hostPage, 30000)
  await adapter.waitPlayable(guestPage, 30000)
  await sleep(3000)

  // ---- In round, nobody typing ----
  await shim(shimUrl, '/__reset')
  h0 = hostNet.snapshot()
  g0 = guestNet.snapshot()
  await guestPage.evaluate(() => (window.__bench.commits = 0))
  await sleep(WINDOW_MS)
  const roundDb = target === 'v1' ? await shim(shimUrl, '/__stats') : null
  const inRoundIdle = {
    host: perMinute(netDelta(h0, hostNet.snapshot()), WINDOW_MS),
    guest: perMinute(netDelta(g0, guestNet.snapshot()), WINDOW_MS),
    dbStatementsPerMin: roundDb ? round((roundDb.statements * 60000) / WINDOW_MS) : 0,
    guestReactCommitsPerSec: round((await guestPage.evaluate(() => window.__bench.commits)) / (WINDOW_MS / 1000), 2),
  }

  // ---- Propagation: host scores, guest's screen updates ----
  const reader =
    target === 'v1'
      ? () => {
          const h = [...document.querySelectorAll('h3')].find((e) => e.textContent.trim() === 'Opponents')
          const s = h && h.nextElementSibling && h.nextElementSibling.querySelector('span.font-bold')
          return s ? s.textContent.trim() : null
        }
      : (id) => document.querySelector(`[data-testid="player-row"][data-player-id="${id}"]`)?.getAttribute('data-score') ?? null
  const changes = await watchScore(guestPage, reader, hostId)
  const letters = await adapter.rackLetters(hostPage)
  const words = solve(letters).filter((w) => w.length >= 3 && w.length <= 6).slice(0, 10)
  const submits = []
  await shim(shimUrl, '/__reset')
  h0 = hostNet.snapshot()
  const playStart = Date.now()
  for (const w of words) {
    await hostPage.keyboard.type(w, { delay: 25 })
    submits.push(Date.now())
    await hostPage.keyboard.press('Enter')
    await sleep(4000)
  }
  const playMs = Date.now() - playStart
  const submitDb = target === 'v1' ? await shim(shimUrl, '/__stats') : null
  const hostSubmitNet = netDelta(h0, hostNet.snapshot())
  const latencies = submits.map((t, i) => {
    const until = submits[i + 1] ?? Infinity
    const hit = changes.find((c) => c.t >= t && c.t < until)
    return hit ? hit.t - t : null
  })

  await hostCtx.close()
  await guestCtx.close()
  return {
    windowSeconds: WINDOW_MS / 1000,
    lobby,
    inRoundIdle,
    propagation: {
      wordsSubmitted: words,
      scoreChangesSeenByGuest: changes.length,
      missed: latencies.filter((x) => x === null).length,
      hostSubmitToGuestScreenMs: stats(latencies.filter((x) => x !== null)),
      samplesMs: latencies,
      hostRequestsPerMinWhilePlaying: round((hostSubmitNet.requests * 60000) / playMs),
      hostRequestsByUrl: hostSubmitNet.byUrl,
      dbStatementsPerMinWhilePlaying: submitDb ? round((submitDb.statements * 60000) / playMs) : 0,
    },
  }
}
