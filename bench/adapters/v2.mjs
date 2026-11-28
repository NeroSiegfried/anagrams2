// Drives the v2 app through the data-testid contract (lib/game/testids.ts) and the room API (contracts.md §2).
// Identity is a cookie, so Playwright's context.request shares it with the context's pages.

const T = (id) => `[data-testid="${id}"]`
const RACK_TILE = T('rack-tile')

export const name = 'v2'
export const soloPath = '/play'
export const hubPath = '/play/multiplayer'

/** v2 /play may show a pre-round picker; press the primary start control if the rack isn't there yet. */
export async function waitPlayable(page, timeout = 30000) {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    const ready = await page
      .locator(`${RACK_TILE}:not([disabled])`)
      .first()
      .isVisible()
      .catch(() => false)
    if (ready) return
    const start = page.locator(`${T('play-again')}, [data-bench="start-solo"]`).first()
    if (await start.isVisible().catch(() => false)) await start.click().catch(() => {})
    await page.waitForTimeout(50)
  }
  throw new Error('v2 rack never became playable')
}

export async function rackLetters(page) {
  return page.$$eval(RACK_TILE, (els) => els.map((e) => (e.getAttribute('data-letter') || '').toLowerCase()))
}

export async function tapLetter(page, letter) {
  const tile = page.locator(`${RACK_TILE}[data-letter="${letter}"][data-used="false"]`).first()
  if (!(await tile.count())) return false
  await tile.click()
  return true
}

export async function submit(page) {
  await page.locator(T('submit')).click()
}

export async function shuffle(page) {
  await page.locator(T('shuffle')).click()
}

export async function readScore(page) {
  const el = page.locator(T('score')).first()
  const attr = await el.getAttribute('data-score')
  return Number(attr ?? ((await el.textContent()) || '0').replace(/[^0-9]/g, ''))
}

export async function readTimerText(page) {
  return (await page.locator(T('timer')).first().textContent())?.trim()
}

export const opponentRowSelector = (playerId) => `${T('player-row')}[data-player-id="${playerId}"]`

// ---------- API helpers ----------

export async function me(request, base) {
  const r = await request.get(`${base}/api/me`)
  if (!r.ok()) throw new Error(`v2 /api/me failed: ${r.status()}`)
  return (await r.json()).identity
}

export async function createRoom(request, base, { length = 6, durationSec = 120, isPublic = false } = {}) {
  const r = await request.post(`${base}/api/rooms`, { data: { settings: { length, durationSec, isPublic, maxPlayers: 4 } } })
  if (!r.ok()) throw new Error(`v2 create room failed: ${r.status()} ${await r.text()}`)
  return r.json()
}

export async function joinRoom(request, base, code) {
  const r = await request.post(`${base}/api/rooms/${code}/join`, { data: {} })
  if (!r.ok()) throw new Error(`v2 join failed: ${r.status()} ${await r.text()}`)
  return r.json()
}

export async function act(request, base, code, intent) {
  const r = await request.post(`${base}/api/rooms/${code}/actions`, { data: intent })
  return { status: r.status(), body: await r.json().catch(() => null) }
}

export async function room(request, base, code) {
  const r = await request.get(`${base}/api/rooms/${code}`)
  return { status: r.status(), text: await r.text() }
}

export const roomPath = (code) => `/play/multiplayer/${code}`
