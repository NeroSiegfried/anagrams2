// axe-core on solo states the stock tool can't reach: paused overlay, results, definition sheet open.
//   node bench/.tmp/ux-axe-solo.mjs --base http://localhost:3102
import { chromium } from 'playwright'
import AxeBuilder from '@axe-core/playwright'

const args = process.argv.slice(2)
const base = args.includes('--base') ? args[args.indexOf('--base') + 1] : 'http://localhost:3102'
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
const summary = []
async function scan(label) {
  await page.waitForTimeout(500)
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice']).analyze()
  const v = r.violations.map((x) => ({ id: x.id, impact: x.impact, nodes: x.nodes.length, target: x.nodes[0]?.target.join(' ') }))
  summary.push({ state: label, rules: v.length, nodes: v.reduce((n, x) => n + x.nodes, 0) })
  if (v.length) console.log(label, JSON.stringify(v, null, 1))
}
const res = page.waitForResponse((r) => r.url().includes('/api/puzzle?'))
await page.goto(`${base}/play`, { waitUntil: 'domcontentloaded' })
const puzzle = await (await res).json()
await page.waitForSelector('[data-testid=rack-tile]:not([disabled])')
for (const w of puzzle.answers.slice(-4)) {
  await page.keyboard.type(w)
  await page.keyboard.press('Enter')
}
await scan('solo in round (with found words)')
await page.click('button[aria-label="Pause"]')
await scan('solo paused')
await page.click('text=Resume')
await page.click('[data-testid=end-round]')
await page.waitForSelector('[data-testid=results]')
await scan('solo results')
await page.locator('[data-testid=results] button[data-found]').last().click()
await page.waitForSelector('dialog[open]')
await page.waitForTimeout(2000)
await scan('definition sheet open')
console.table(summary)
await browser.close()
