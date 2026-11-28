// v1 equivalent of ux-latency.mjs: keydown Enter / tile tap → first DOM mutation → next frame painted.
//   node bench/.tmp/ux-latency-v1.mjs --url http://localhost:3200/play [--cpu 4] [--n 20]
import { chromium } from 'playwright'

const args = process.argv.slice(2)
const opt = (n, d) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : d)
const url = opt('url', 'http://localhost:3200/play')
const cpu = Number(opt('cpu', '4'))
const n = Number(opt('n', '20'))

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
const page = await context.newPage()
let words = []
page.on('response', async (r) => {
  if (r.url().includes('/api/possible-words')) {
    const j = await r.json().catch(() => null)
    if (j?.words) words = j.words.map((w) => w.word)
  }
})
const cdp = await context.newCDPSession(page)
await page.goto(url, { waitUntil: 'networkidle' })
await page.waitForSelector('.letter-tile')
await page.waitForTimeout(500)
if (cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu })
await page.evaluate(() => {
  const w = window
  w.__lat = { submit: [], tap: [] }
  const afterPaint = (cb) => requestAnimationFrame(() => setTimeout(cb, 0))
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter') w.__t0 = performance.now() }, true)
  document.addEventListener('pointerdown', () => { w.__p0 = performance.now() }, true)
  new MutationObserver(() => {
    if (w.__t0 != null) {
      const t0 = w.__t0
      w.__t0 = null
      afterPaint(() => w.__lat.submit.push(performance.now() - t0))
    }
    if (w.__p0 != null) {
      const t0 = w.__p0
      w.__p0 = null
      afterPaint(() => w.__lat.tap.push(performance.now() - t0))
    }
  }).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true })
})
const list = words.slice().sort((a, b) => a.length - b.length)
for (let i = 0; i < n; i++) {
  const w = i % 2 === 0 ? list[i % list.length] : list[i % list.length].split('').reverse().join('')
  await page.keyboard.type(w, { delay: 20 })
  await page.waitForTimeout(30)
  await page.evaluate(() => (window.__p0 = null))
  await page.keyboard.press('Enter')
  await page.waitForTimeout(150)
}
await page.keyboard.press('Escape')
for (let i = 0; i < n; i++) {
  const tiles = await page.$$('.letter-tile:not(.empty-slot)')
  // Rack tiles are the last row of .letter-tile elements; tap one that still shows a letter.
  const t = tiles[tiles.length - 1]
  if (!t) break
  await t.tap()
  await page.waitForTimeout(120)
  if (i % 4 === 3) await page.keyboard.press('Escape')
}
const lat = await page.evaluate(() => window.__lat)
const stats = (xs) => {
  const s = xs.slice().sort((a, b) => a - b)
  if (!s.length) return { n: 0 }
  const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))]
  return { n: s.length, p50: +q(0.5).toFixed(1), p95: +q(0.95).toFixed(1), max: +s[s.length - 1].toFixed(1) }
}
console.log(JSON.stringify({ url, cpuThrottle: cpu, words: words.length, submitToPaintMs: stats(lat.submit), tapToPaintMs: stats(lat.tap) }))
await browser.close()
