// Drives the frozen v1 app (commit f77e3be) through its real DOM and API.
// v1 has no test ids, so selectors follow its markup in components/game-board.tsx.

const RACK = '.mt-auto .letter-tile'

export const name = 'v1'
export const soloPath = '/play'
export const hubPath = '/play/multiplayer'

export async function waitPlayable(page, timeout = 30000) {
  await page.waitForFunction(
    (sel) => {
      const tiles = [...document.querySelectorAll(sel)]
      return tiles.length >= 3 && tiles.every((t) => (t.textContent || '').trim().length === 1)
    },
    RACK,
    { timeout },
  )
}

export async function rackLetters(page) {
  return page.$$eval(RACK, (els) => els.map((e) => (e.textContent || '').trim().toLowerCase()))
}

/** Taps the first unused rack tile showing `letter` (v1 hides the letter of used tiles). */
export async function tapLetter(page, letter) {
  const tiles = page.locator(RACK)
  const n = await tiles.count()
  for (let i = 0; i < n; i++) {
    if (((await tiles.nth(i).textContent()) || '').trim().toLowerCase() === letter) {
      await tiles.nth(i).click()
      return true
    }
  }
  return false
}

export async function submit(page) {
  await page.getByRole('button', { name: 'Submit', exact: true }).click()
}

export async function shuffle(page) {
  await page.locator('button.wood-button').nth(1).click()
}

export async function readScore(page) {
  const t = await page.locator('.score-card .text-3xl').first().textContent()
  return Number((t || '0').replace(/[^0-9]/g, ''))
}

export async function readTimerText(page) {
  return (await page.locator('.font-mono').first().textContent())?.trim()
}

/** Opponent score shown on the guest's game board, as a selector the latency probe can watch. */
export const opponentScoreSelector = 'h3:text("Opponents") + div span.font-bold'

// ---------- API helpers (v1 identifies users by a localStorage session token + userId in bodies) ----------

export async function createUser(request, base, tag) {
  const id = `${tag}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
  const body = { username: id, email: `${id}@bench.test`, password: 'benchpass123', displayName: id }
  const s = await request.post(`${base}/api/auth/signup`, { data: body })
  if (!s.ok()) throw new Error(`v1 signup failed: ${s.status()} ${await s.text()}`)
  const l = await request.post(`${base}/api/auth/login`, { data: { email: body.email, password: body.password } })
  if (!l.ok()) throw new Error(`v1 login failed: ${l.status()}`)
  const data = await l.json()
  return { id: data.user.id, name: id, token: data.session.sessionToken }
}

/** Makes a browser context "logged in" the way v1 does it: a token in localStorage. */
export async function authenticate(context, user) {
  await context.addInitScript((token) => localStorage.setItem('anagrams_session_token', token), user.token)
}

export async function createGame(request, base, host, { length = 6, durationSec = 120 } = {}) {
  const r = await request.post(`${base}/api/games/create`, {
    data: { isPublic: false, createdBy: host.id, wordLength: length, timeLimit: durationSec, username: host.name },
  })
  if (!r.ok()) throw new Error(`v1 create failed: ${r.status()} ${await r.text()}`)
  return (await r.json()).gameId
}

export async function joinGame(request, base, gameId, user) {
  const r = await request.post(`${base}/api/games/join`, { data: { gameId, userId: user.id, username: user.name } })
  if (!r.ok()) throw new Error(`v1 join failed: ${r.status()} ${await r.text()}`)
}

export async function setReady(request, base, gameId, user) {
  const r = await request.post(`${base}/api/games/${gameId}/ready`, { data: { userId: user.id } })
  if (!r.ok()) throw new Error(`v1 ready failed: ${r.status()}`)
}

export async function startGame(request, base, gameId, host) {
  const r = await request.post(`${base}/api/games/${gameId}/start`, { data: { userId: host.id } })
  if (!r.ok()) throw new Error(`v1 start failed: ${r.status()} ${await r.text()}`)
}

export async function gameState(request, base, gameId) {
  const r = await request.get(`${base}/api/games/${gameId}/lobby`)
  return { status: r.status(), text: await r.text() }
}

export const lobbyPath = (gameId) => `/play/multiplayer/${gameId}/lobby`
export const gamePath = (gameId) => `/play/multiplayer/${gameId}`
