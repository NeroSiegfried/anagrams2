// Collects every console warning/error on /play (dev build prints hydration mismatches) and checks the round
// started from the boot request (one puzzle request before the 1.5 s next-puzzle prefetch).
import { chromium } from 'playwright'
const url = process.argv[2]
const b = await chromium.launch({ channel: 'chrome', headless: true })
const p = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage()
const msgs = []
p.on('console', (m) => { if (['error', 'warning'].includes(m.type())) msgs.push(`${m.type()}: ${m.text().slice(0, 300)}`) })
p.on('pageerror', (e) => msgs.push('pageerror: ' + e.message))
const puzzles = []
p.on('request', (r) => { if (r.url().includes('/api/puzzle?')) puzzles.push({ t: Date.now(), url: r.url().split('?')[1] }) })
const t0 = Date.now()
await p.goto(url, { waitUntil: 'domcontentloaded' })
await p.waitForSelector('[data-testid=rack-tile]:not([disabled])', { timeout: 60000 })
const letters = await p.$$eval('[data-testid=rack-tile]', (els) => els.map((e) => e.getAttribute('data-letter')).join(''))
await p.waitForTimeout(400)
console.log(JSON.stringify({ msgs, puzzleRequests: puzzles.map((x) => ({ ms: x.t - t0, q: x.url })), letters }, null, 1))
await b.close()
