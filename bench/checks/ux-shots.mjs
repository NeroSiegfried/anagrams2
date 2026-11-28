// Remaining v2 screenshots for docs/redesign/shots/v2 (ux-*.png).
//   node bench/.tmp/ux-shots.mjs --base http://localhost:3102 --out docs/redesign/shots/v2
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

const args = process.argv.slice(2)
const opt = (n, d) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : d)
const base = opt('base', 'http://localhost:3102')
const out = opt('out', 'docs/redesign/shots/v2')
mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const mobile = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
const desktop = { viewport: { width: 1440, height: 900 } }
const errors = []
async function page(ctxOpts) {
  const p = await (await browser.newContext(ctxOpts)).newPage()
  p.on('pageerror', (e) => errors.push(e.message))
  return p
}
async function playSome(p, n = 6) {
  const res = await p.waitForResponse((r) => r.url().includes('/api/puzzle?'))
  const puzzle = await res.json()
  await p.waitForSelector('[data-testid=rack-tile]:not([disabled])')
  const words = puzzle.answers.slice().sort((a, b) => a.length - b.length).slice(0, n)
  for (const w of words) {
    await p.keyboard.type(w, { delay: 15 })
    await p.keyboard.press('Enter')
    await p.waitForTimeout(120)
  }
  return puzzle
}
const shot = async (p, name, full = false) => {
  await p.waitForTimeout(600)
  await p.screenshot({ path: join(out, name), fullPage: full })
  console.log('saved', name)
}

// Landing, desktop.
{
  const p = await page(desktop)
  await p.goto(`${base}/`, { waitUntil: 'networkidle' })
  await shot(p, 'ux-landing-desktop.png', true)
}
// Solo board, desktop, mid-round with a pangram-ish word typed in the entry.
{
  const p = await page(desktop)
  const ready = p.goto(`${base}/play?length=7&duration=120`, { waitUntil: 'domcontentloaded' })
  const puzzle = await playSome(p, 7)
  await ready
  await p.keyboard.type(puzzle.letters.slice(0, 3).join(''))
  await shot(p, 'ux-play-desktop.png')
}
// Solo, mobile: in round, paused, results, definition sheet.
{
  const p = await page(mobile)
  const ready = p.goto(`${base}/play?length=6&duration=90`, { waitUntil: 'domcontentloaded' })
  await playSome(p, 6)
  await ready
  await shot(p, 'ux-play-mobile.png')
  await p.click('button[aria-label="Pause"]')
  await shot(p, 'ux-play-paused-mobile.png')
  await p.click('text=Resume')
  await p.click('[data-testid=end-round]')
  await p.waitForSelector('[data-testid=results]')
  await shot(p, 'ux-solo-results-mobile.png', true)
  const missed = p.locator('[data-testid=results] button', { hasText: /^[a-z]{3,}/i }).last()
  await missed.click()
  await p.waitForSelector('dialog[open]')
  await p.waitForFunction(() => !document.querySelector('dialog[open]')?.textContent?.includes('Looking it up'), null, {
    timeout: 5000,
  }).catch(() => {})
  await shot(p, 'ux-definition-sheet-mobile.png')
}
// Hub, settings, room not found (mobile).
{
  const p = await page(mobile)
  await p.goto(`${base}/play/multiplayer`, { waitUntil: 'networkidle' })
  await p.click('summary')
  await shot(p, 'ux-hub-mobile.png', true)
  await p.fill('[data-testid=join-code-input]', 'ZZZZZ')
  await p.click('[data-testid=join-code-submit]')
  await p.waitForSelector('#join-error')
  await shot(p, 'ux-hub-join-error-mobile.png')
  await p.goto(`${base}/settings`, { waitUntil: 'networkidle' })
  await shot(p, 'ux-settings-mobile.png', true)
  await p.goto(`${base}/play/multiplayer/ZZZZZ`, { waitUntil: 'domcontentloaded' })
  await p.waitForSelector('text=Room not found')
  await shot(p, 'ux-room-not-found-mobile.png')
}
console.log(JSON.stringify({ errors }))
await browser.close()
