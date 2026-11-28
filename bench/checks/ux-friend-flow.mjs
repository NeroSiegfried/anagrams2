// Two-browser multiplayer flow on v2 (ux workstream check).
//
//   node bench/.tmp/ux-friend-flow.mjs --base http://localhost:3102 [--shots dir] [--duration 30]
//
// Host: landing → "Play with friends" → "Create room" → reads the invite link.
// Friend (fresh browser, no cookies, no account): opens the link → lands in the lobby → "I'm ready".
// Host starts; both play; the friend submits words (found by matching the round's answer hashes), the host's
// screen must show the friend's score; results; host rematch → both back in the lobby.
// Counts clicks and form fields per role.
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

const args = process.argv.slice(2)
const opt = (n, d) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : d)
const base = opt('base', 'http://localhost:3102')
const shots = opt('shots', null)
const duration = Number(opt('duration', '30'))
if (shots) mkdirSync(shots, { recursive: true })

function fnv1a32Hex(input) {
  let h = 0x811c9dc5
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16).padStart(8, '0')
}

/** Every word of 3..maxLen letters spellable from the rack whose hash is in the round's answer list. */
function wordsFromHashes(letters, check, maxLen = 5) {
  const hashes = new Set(check.hashes)
  const found = new Set()
  const used = new Array(letters.length).fill(false)
  const walk = (acc) => {
    if (acc.length >= 3 && hashes.has(fnv1a32Hex(check.salt + acc))) found.add(acc)
    if (acc.length === maxLen) return
    const seen = new Set()
    for (let i = 0; i < letters.length; i++) {
      if (used[i] || seen.has(letters[i])) continue
      seen.add(letters[i])
      used[i] = true
      walk(acc + letters[i])
      used[i] = false
    }
  }
  walk('')
  return [...found].sort((a, b) => a.length - b.length)
}

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const mobile = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
const hostCtx = await browser.newContext({ ...mobile, permissions: ['clipboard-read', 'clipboard-write'] })
const friendCtx = await browser.newContext(mobile)
const host = await hostCtx.newPage()
const friend = await friendCtx.newPage()
const errors = []
for (const [who, p] of [['host', host], ['friend', friend]]) {
  p.on('pageerror', (e) => errors.push(`${who} pageerror: ${e.message}`))
  p.on('console', (m) => m.type() === 'error' && errors.push(`${who} console: ${m.text()}`))
}
const counts = { host: { clicks: 0, fields: 0 }, friend: { clicks: 0, fields: 0 } }
const click = async (who, page, sel) => {
  counts[who].clicks++
  await page.click(sel)
}
let ok = true
const fail = (m) => {
  ok = false
  console.error('FAIL:', m)
}
const log = (m, d) => console.log(`- ${m}`, d ? JSON.stringify(d) : '')

// Host creates a room.
await host.goto(`${base}/`, { waitUntil: 'domcontentloaded' })
await click('host', host, '[data-testid=cta-multiplayer]')
await host.waitForSelector('[data-testid=create-room]:not([disabled])')
await click('host', host, '[data-testid=create-room]')
await host.waitForSelector('[data-testid=room-code]', { timeout: 15000 })
const code = (await host.textContent('[data-testid=room-code]')).trim()
await click('host', host, '[data-testid=copy-link]')
let link = await host.evaluate(() => navigator.clipboard.readText().catch(() => ''))
if (!link) link = `${base}/play/multiplayer/${code}`
log('room created', { code, link, hostClicks: counts.host.clicks })
if (shots) await host.screenshot({ path: join(shots, 'ux-room-lobby-host-mobile.png'), fullPage: true })

// Friend opens the link: no account, no clicks.
const f0 = Date.now()
await friend.goto(link, { waitUntil: 'domcontentloaded' })
await friend.waitForFunction(() => document.querySelectorAll('[data-testid=player-row]').length >= 2, null, { timeout: 15000 })
log('friend in lobby', { ms: Date.now() - f0, clicks: counts.friend.clicks, fields: counts.friend.fields })
await host.waitForFunction(() => document.querySelectorAll('[data-testid=player-row]').length >= 2, null, { timeout: 15000 })
log('host sees friend')

// Host shortens the round for the test (lobby settings), friend gets ready, host starts.
const durationRadio = host.locator(`input[name="lobby-duration"][data-value="${duration}"]`)
if (await durationRadio.count()) {
  await durationRadio.check({ force: true })
  await host.waitForFunction((d) => document.body.innerText.includes(d), `${duration} s`)
  await host.waitForTimeout(300)
  log('host set duration', { duration })
}
await click('friend', friend, '[data-testid=ready-toggle]')
await host.waitForSelector('[data-testid=start-round]:not([disabled])', { timeout: 10000 })
if (shots) {
  await friend.evaluate(() => window.scrollTo(0, 0))
  await friend.waitForTimeout(200)
  await friend.screenshot({ path: join(shots, 'ux-room-lobby-friend-mobile.png'), fullPage: true })
}
await click('host', host, '[data-testid=start-round]')
await Promise.all([
  host.waitForSelector('[data-testid=countdown]', { timeout: 10000 }),
  friend.waitForSelector('[data-testid=countdown]', { timeout: 10000 }),
])
log('countdown on both')
if (shots) await friend.screenshot({ path: join(shots, 'ux-room-countdown-mobile.png') })
await Promise.all([
  host.waitForSelector('[data-testid=rack-tile]:not([disabled])', { timeout: 10000 }),
  friend.waitForSelector('[data-testid=rack-tile]:not([disabled])', { timeout: 10000 }),
])
log('playing on both')

// The friend submits valid words; the host must see the friend's score update.
const snapshot = await friend.evaluate(async (c) => (await fetch(`/api/rooms/${c}`)).json(), code)
const words = wordsFromHashes(snapshot.round.letters, snapshot.round.check)
const friendId = snapshot.meId
log('friend words available', { count: words.length, sample: words.slice(0, 5) })
const latencies = []
for (const w of words.slice(0, 4)) {
  const before = await friend.$eval('[data-testid=feedback]', (e) => e.getAttribute('data-nonce'))
  const t = Date.now()
  await friend.keyboard.type(w, { delay: 10 })
  await friend.keyboard.press('Enter')
  await friend.waitForFunction(
    (prev) => document.querySelector('[data-testid=feedback]')?.getAttribute('data-nonce') !== prev,
    before,
  )
  const local = Date.now() - t
  const kind = await friend.$eval('[data-testid=feedback]', (e) => e.getAttribute('data-kind'))
  const myScore = await friend.$eval('[data-testid=score]', (e) => Number(e.getAttribute('data-score')))
  // Host's view of the friend's row.
  const t2 = Date.now()
  await host
    .waitForFunction(
      ({ id, s }) => Number(document.querySelector(`[data-testid=player-row][data-player-id="${id}"]`)?.getAttribute('data-score')) >= s,
      { id: friendId, s: myScore },
      { timeout: 5000 },
    )
    .catch(() => fail(`host never saw score ${myScore}`))
  latencies.push({ word: w, kind, localFeedbackMs: local, hostSawScoreMs: Date.now() - t2 + local })
}
log('submissions', latencies)
if (latencies.some((l) => l.kind !== 'valid' && l.kind !== 'pangram')) fail('a hash-valid word was not accepted')
if (shots) {
  await friend.screenshot({ path: join(shots, 'ux-room-playing-friend-mobile.png') })
  await host.screenshot({ path: join(shots, 'ux-room-playing-host-mobile.png') })
}

// Results (wait for the round to end).
await Promise.all([
  host.waitForSelector('[data-testid=results]', { timeout: (duration + 10) * 1000 }),
  friend.waitForSelector('[data-testid=results]', { timeout: (duration + 10) * 1000 }),
])
log('results on both')
if (shots) {
  await friend.evaluate(() => window.scrollTo(0, 0))
  await friend.waitForTimeout(200)
  await friend.screenshot({ path: join(shots, 'ux-room-results-friend-mobile.png'), fullPage: true })
}
const leak = await friend.evaluate(() => document.body.innerText.includes('found a word!'))
if (leak) fail('opponent words leaked')

await click('host', host, '[data-testid=rematch]')
await Promise.all([
  host.waitForSelector('[data-testid=start-round]', { timeout: 10000 }),
  friend.waitForSelector('[data-testid=ready-toggle]', { timeout: 10000 }),
])
log('rematch → lobby on both')

console.log(JSON.stringify({ ok: ok && errors.length === 0, code, counts, errors }, null, 2))
await browser.close()
process.exit(ok && errors.length === 0 ? 0 : 1)
