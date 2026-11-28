// v1: what does a logged-out friend see when opening a lobby link? (The lobby's join effect needs `user`.)
import { chromium } from 'playwright'
const base = process.argv[2] ?? 'http://localhost:3200'
const b = await chromium.launch({ channel: 'chrome', headless: true })
const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })).newPage()
const api = []
p.on('requestfinished', (r) => { if (r.url().includes('/api/')) api.push(r.method() + ' ' + r.url().replace(base, '')) })
await p.goto(`${base}/play/multiplayer/6d2c3f0e-0000-4000-8000-000000000000/lobby`, { waitUntil: 'networkidle' })
await p.waitForTimeout(10000)
const text = await p.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').trim())
await p.screenshot({ path: 'bench/.tmp/v1-friend-lobby-mobile.png' })
console.log(JSON.stringify({ after10s: text.slice(0, 200), apiCalls: api }))
await b.close()
