// Input → next paint for the two hot interactions (approximation of the bench's Event Timing metric):
//   - Enter (submit): keydown → feedback data-nonce changes → next frame painted
//   - tile tap: pointerdown → that tile's data-used flips → next frame painted
//
//   node bench/.tmp/ux-latency.mjs --url http://localhost:3101/play [--cpu 4] [--n 20]
import { chromium } from 'playwright'

const args = process.argv.slice(2)
const opt = (n, d) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : d)
const url = opt('url', 'http://localhost:3101/play')
const cpu = Number(opt('cpu', '4'))
const n = Number(opt('n', '20'))

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
const page = await context.newPage()
const puzzles = []
page.on('response', async (r) => {
  if (r.url().includes('/api/puzzle?')) puzzles.push(await r.json().catch(() => null))
})
if (args.includes('--mute')) {
  await context.addInitScript(() => {
    try {
      localStorage.setItem('anagrams:prefs:v2', JSON.stringify({ sound: false, haptics: false }))
    } catch {}
  })
}
const cdp = await context.newCDPSession(page)
await page.goto(url, { waitUntil: 'domcontentloaded' })
await page.waitForSelector('[data-testid=rack-tile]:not([disabled])')
if (cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu })

await page.evaluate(() => {
  const w = window
  w.__lat = { submit: [], tap: [] }
  const afterPaint = (cb) => requestAnimationFrame(() => setTimeout(cb, 0))
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter') w.__t0 = performance.now() }, true)
  document.addEventListener('pointerdown', () => { w.__p0 = performance.now() }, true)
  new MutationObserver(() => {
    const t0 = w.__t0
    if (t0 == null) return
    w.__t0 = null
    afterPaint(() => w.__lat.submit.push(performance.now() - t0))
  }).observe(document.querySelector('[data-testid=feedback]'), { attributes: true, attributeFilter: ['data-nonce'] })
  new MutationObserver(() => {
    const t0 = w.__p0
    if (t0 == null) return
    w.__p0 = null
    afterPaint(() => w.__lat.tap.push(performance.now() - t0))
  }).observe(document.querySelector('[data-testid=rack]'), { attributes: true, subtree: true, attributeFilter: ['data-used'] })
})

const answers = (puzzles[0]?.answers ?? []).slice().sort((a, b) => a.length - b.length)
for (let i = 0; i < n; i++) {
  // Alternate a valid word and a non-word (both must give feedback in a frame).
  const w = i % 2 === 0 ? answers[i % answers.length] : answers[i % answers.length].split('').reverse().join('')
  await page.keyboard.type(w, { delay: 20 })
  await page.keyboard.press('Enter')
  await page.waitForTimeout(120)
}
for (let i = 0; i < n; i++) {
  const tiles = await page.$$('[data-testid=rack-tile][data-used="false"]')
  if (!tiles.length) {
    await page.keyboard.press('Escape')
    continue
  }
  await tiles[0].tap()
  await page.waitForTimeout(120)
  if (i % 4 === 3) await page.keyboard.press('Escape')
}
const lat = await page.evaluate(() => window.__lat)
const stats = (xs) => {
  const s = xs.slice().sort((a, b) => a - b)
  const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))]
  return { n: s.length, p50: +q(0.5).toFixed(1), p95: +q(0.95).toFixed(1), max: +s[s.length - 1].toFixed(1) }
}
console.log(JSON.stringify({ url, cpuThrottle: cpu, submitToPaintMs: stats(lat.submit), tapToPaintMs: stats(lat.tap) }))
await browser.close()
