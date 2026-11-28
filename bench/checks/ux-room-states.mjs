// Room edge states on v2: offline → reconnect, mid-round join (spectator), full room, kick, leave.
//
//   node bench/.tmp/ux-room-states.mjs --base http://localhost:3102 [--shots dir]
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

const args = process.argv.slice(2)
const opt = (n, d) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : d)
const base = opt('base', 'http://localhost:3102')
const shots = opt('shots', null)
if (shots) mkdirSync(shots, { recursive: true })

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const mobile = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
const ctx = async () => browser.newContext(mobile)
const errors = []
const pages = []
async function open(who, url) {
  const c = await ctx()
  const p = await c.newPage()
  p.on('pageerror', (e) => errors.push(`${who}: ${e.message}`))
  pages.push(c)
  await p.goto(url, { waitUntil: 'domcontentloaded' })
  return { p, c }
}
let ok = true
const check = (name, cond, data) => {
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${name}`, data ? JSON.stringify(data) : '')
  if (!cond) ok = false
}
const rows = (p) => p.$$eval('[data-testid=player-row]', (els) => els.length)
const text = (p) => p.evaluate(() => document.body.innerText)

// Host creates a 2-player room.
const { p: host } = await open('host', `${base}/play/multiplayer`)
await host.waitForSelector('[data-testid=create-room]:not([disabled])')
// Let the hub's own /api/me (which mints the guest cookie) finish before this raw fetch, or two guests get minted.
await host.waitForLoadState('networkidle')
const code = await host.evaluate(async () => {
  const r = await fetch('/api/rooms', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ settings: { maxPlayers: 2, durationSec: 30 } }),
  })
  return (await r.json()).code
})
await host.goto(`${base}/play/multiplayer/${code}`, { waitUntil: 'domcontentloaded' })
await host.waitForSelector('[data-testid=room-code]')
const { p: friend, c: friendCtx } = await open('friend', `${base}/play/multiplayer/${code}`)
await friend.waitForFunction(() => document.querySelectorAll('[data-testid=player-row]').length === 2)

// Full room: a third person gets an explicit state.
const { p: third } = await open('third', `${base}/play/multiplayer/${code}`)
await third.waitForSelector('h1')
await third.waitForFunction(() => !document.body.innerText.includes('Joining room'))
check('third player sees "room is full"', (await text(third)).includes('This room is full'))
if (shots) await third.screenshot({ path: join(shots, 'ux-room-full-mobile.png') })

// Offline → banner; back online → reconnects and stays in the room.
await friendCtx.setOffline(true)
await friend.evaluate(() => window.dispatchEvent(new Event('offline')))
await friend.waitForFunction(() => /offline|Reconnecting/.test(document.body.innerText), null, { timeout: 15000 })
check('offline banner shown', true, { banner: (await text(friend)).match(/You're offline[^\n]*|Connection lost[^\n]*/)?.[0] })
if (shots) await friend.screenshot({ path: join(shots, 'ux-room-offline-mobile.png') })
await friendCtx.setOffline(false)
await friend.evaluate(() => window.dispatchEvent(new Event('online')))
await friend.waitForFunction(() => !/You're offline|Connection lost/.test(document.body.innerText), null, { timeout: 20000 })
check('reconnected, banner gone, still 2 players', (await rows(friend)) === 2)

// Ready state survives; host sees it live.
await friend.click('[data-testid=ready-toggle]')
await host.waitForSelector('[data-testid=start-round]:not([disabled])', { timeout: 10000 })
check('host sees friend ready after reconnect', true)

// Host kicks the friend.
const kick = await host.$('[data-testid=player-row] button')
if (kick) {
  await kick.click()
  await friend.waitForFunction(() => document.body.innerText.includes('You were removed'), null, { timeout: 10000 })
  check('kicked player sees an explicit state', true)
  if (shots) await friend.screenshot({ path: join(shots, 'ux-room-kicked-mobile.png') })
  await host.waitForFunction(() => document.querySelectorAll('[data-testid=player-row]').length === 1)
  check('host list updated after kick', (await rows(host)) === 1)
} else {
  check('kick button present for host', false)
}

// Mid-round join: a new friend joins, readies; host starts; a latecomer opens the link mid-round → spectator.
const { p: friend2 } = await open('friend2', `${base}/play/multiplayer/${code}`)
await friend2.waitForSelector('[data-testid=ready-toggle]')
await friend2.click('[data-testid=ready-toggle]')
await host.waitForSelector('[data-testid=start-round]:not([disabled])', { timeout: 10000 })
// Make room for a spectator (max 2 players → raise to 3).
await host.locator('input[name="lobby-players"][data-value="3"]').check({ force: true })
await host.waitForTimeout(500)
await host.click('[data-testid=start-round]')
await friend2.waitForSelector('[data-testid=rack-tile]:not([disabled])', { timeout: 10000 })
const { p: late } = await open('late', `${base}/play/multiplayer/${code}`)
await late.waitForFunction(() => document.body.innerText.includes('joined mid-round'), null, { timeout: 10000 })
const lateTilesDisabled = await late.$$eval('[data-testid=rack-tile]', (els) => els.every((e) => e.hasAttribute('disabled')))
check('latecomer spectates (tiles disabled, notice shown)', lateTilesDisabled)
if (shots) await late.screenshot({ path: join(shots, 'ux-room-spectating-mobile.png') })

// Leave from results: friend2 leaves → hub; host's list shrinks.
await friend2.waitForSelector('[data-testid=results]', { timeout: 45000 })
await friend2.click('[data-testid=leave-room]')
await friend2.waitForURL('**/play/multiplayer', { timeout: 10000 })
check('leave → back on the hub', friend2.url().endsWith('/play/multiplayer'))

console.log(JSON.stringify({ ok: ok && errors.length === 0, errors }, null, 2))
for (const c of pages) await c.close()
await browser.close()
process.exit(ok && errors.length === 0 ? 0 : 1)
