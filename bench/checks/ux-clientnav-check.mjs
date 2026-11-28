import { chromium } from 'playwright'
const base = process.argv[2]
const b = await chromium.launch({ channel: 'chrome', headless: true })
const p = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage()
const msgs = []
p.on('console', (m) => { if (['error', 'warning'].includes(m.type())) msgs.push(`${m.type()}: ${m.text().slice(0, 200)}`) })
const puzzles = []
p.on('request', (r) => { if (r.url().includes('/api/puzzle?')) puzzles.push(r.url().split('?')[1]) })
await p.goto(base + '/', { waitUntil: 'networkidle' })
await p.click('[data-testid=cta-solo]')
await p.waitForSelector('[data-testid=rack-tile]:not([disabled])', { timeout: 60000 })
const boot = await p.evaluate(() => typeof window.__anagramsSoloBoot)
console.log(JSON.stringify({ msgs, puzzles, bootGlobal: boot, url: p.url() }))
await b.close()
