// axe-core scans of the room page in every phase (lobby, countdown, playing, results), as host and as friend.
// The stock bench/tools/axe.mjs waits for `networkidle`, which never happens while the room's SSE stream is open.
//
//   node bench/.tmp/ux-axe-room.mjs --base http://localhost:3102 [--device mobile|desktop]
import { chromium } from 'playwright'
import AxeBuilder from '@axe-core/playwright'

const args = process.argv.slice(2)
const opt = (n, d) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : d)
const base = opt('base', 'http://localhost:3102')
const device = opt('device', 'mobile')
const viewport = device === 'desktop' ? { width: 1440, height: 900 } : { width: 390, height: 844 }

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const host = await (await browser.newContext({ viewport })).newPage()
const friend = await (await browser.newContext({ viewport })).newPage()

const summary = []
async function scan(label, page) {
  await page.waitForTimeout(400)
  const r = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'])
    .analyze()
  const v = r.violations.map((x) => ({ id: x.id, impact: x.impact, nodes: x.nodes.length, target: x.nodes[0]?.target.join(' ') }))
  summary.push({ page: label, rules: v.length, nodes: v.reduce((n, x) => n + x.nodes, 0) })
  if (v.length) console.log(label, JSON.stringify(v, null, 1))
}

await host.goto(`${base}/play/multiplayer`, { waitUntil: 'domcontentloaded' })
await host.waitForSelector('[data-testid=create-room]:not([disabled])')
await host.click('[data-testid=create-room]')
await host.waitForSelector('[data-testid=room-code]')
const code = (await host.textContent('[data-testid=room-code]')).trim()
await friend.goto(`${base}/play/multiplayer/${code}`, { waitUntil: 'domcontentloaded' })
await friend.waitForFunction(() => document.querySelectorAll('[data-testid=player-row]').length >= 2)
await host.waitForFunction(() => document.querySelectorAll('[data-testid=player-row]').length >= 2)
await scan('room lobby (host)', host)
await scan('room lobby (friend)', friend)

await host.locator('input[name="lobby-duration"][data-value="30"]').check({ force: true })
await friend.click('[data-testid=ready-toggle]')
await host.waitForSelector('[data-testid=start-round]:not([disabled])')
await host.click('[data-testid=start-round]')
await friend.waitForSelector('[data-testid=countdown]')
await scan('room countdown (friend)', friend)
await friend.waitForSelector('[data-testid=rack-tile]:not([disabled])')
await scan('room playing (friend)', friend)
await friend.waitForSelector('[data-testid=results]', { timeout: 45000 })
await scan('room results (friend)', friend)
await scan('room results (host)', host)

console.table(summary)
await browser.close()
