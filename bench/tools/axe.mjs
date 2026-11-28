// Run an axe-core accessibility scan against a page and print a summary.
//
//   node bench/tools/axe.mjs --url http://localhost:3102/play [--device mobile|desktop] [--wait-for "[data-testid=rack]"] [--json out.json]
import { chromium } from 'playwright'
import AxeBuilder from '@axe-core/playwright'
import { writeFileSync } from 'node:fs'

const args = process.argv.slice(2)
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`)
  return i === -1 ? fallback : args[i + 1]
}

const url = opt('url')
if (!url) {
  console.error('usage: node bench/tools/axe.mjs --url <url> [--device mobile|desktop] [--wait-for <selector>] [--json out.json]')
  process.exit(1)
}
const device = opt('device', 'mobile')
const viewport = device === 'desktop' ? { width: 1440, height: 900 } : { width: 390, height: 844 }

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await (await browser.newContext({ viewport })).newPage()
// Pages with a live event stream (rooms) never go network-idle: pass --wait-until load plus --wait-for <selector>.
await page.goto(url, { waitUntil: opt('wait-until', 'networkidle') })
const waitFor = opt('wait-for')
if (waitFor) await page.waitForSelector(waitFor, { timeout: 15000 })
await page.waitForTimeout(500)

const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice']).analyze()
const summary = results.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length, help: v.help }))
console.table(summary)
console.log(`violations: ${results.violations.length} rules, ${summary.reduce((n, v) => n + v.nodes, 0)} nodes`)
const json = opt('json')
if (json) writeFileSync(json, JSON.stringify({ url, device, violations: results.violations }, null, 2))
await browser.close()
