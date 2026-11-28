import { chromium } from 'playwright'
const url = process.argv[2]
const b = await chromium.launch({ channel: 'chrome', headless: true })
const p = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage()
const msgs = []
p.on('console', (m) => { if (['error', 'warning'].includes(m.type())) msgs.push(`${m.type()}: ${m.text().slice(0, 200)}`) })
p.on('pageerror', (e) => msgs.push('pageerror: ' + e.message))
let puzzleRequests = 0
p.on('request', (r) => { if (r.url().includes('/api/puzzle?')) puzzleRequests++ })
await p.goto(url, { waitUntil: 'domcontentloaded' })
await p.waitForSelector('[data-testid=rack-tile]:not([disabled])')
await p.waitForTimeout(800)
const boot = await p.evaluate(() => 'window.__anagramsSoloBoot' in window ? 'still on window' : 'consumed')
console.log(JSON.stringify({ msgs, puzzleRequestsBeforePrefetch: puzzleRequests, boot }))
await b.close()
