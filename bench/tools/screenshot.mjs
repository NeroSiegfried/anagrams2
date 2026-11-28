// Screenshot a page with the system Chrome (Playwright 'chrome' channel).
//
//   node bench/tools/screenshot.mjs --url http://localhost:3103/ --out shots/home.png [--device mobile|desktop] [--full]
//          [--wait-for "[data-testid=rack]"] [--click "[data-testid=cta-solo]"] [--type "abc"] [--delay 500] [--dark]
//
// --click and --type run in the order given, after the page loads (and after --wait-for, if set).
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

const args = process.argv.slice(2)
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`)
  return i === -1 ? fallback : args[i + 1]
}
const flag = (name) => args.includes(`--${name}`)

const url = opt('url')
const out = resolve(opt('out', 'screenshot.png'))
const device = opt('device', 'mobile')
if (!url) {
  console.error('usage: node bench/tools/screenshot.mjs --url <url> --out <file.png> [--device mobile|desktop] [--full]')
  process.exit(1)
}

const viewport = device === 'desktop' ? { width: 1440, height: 900 } : { width: 390, height: 844 }
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const context = await browser.newContext({
  viewport,
  deviceScaleFactor: device === 'desktop' ? 1 : 2,
  isMobile: device !== 'desktop',
  hasTouch: device !== 'desktop',
  colorScheme: flag('dark') ? 'dark' : 'light',
})
const page = await context.newPage()
page.on('pageerror', (err) => console.error('[pageerror]', err.message))
page.on('console', (msg) => {
  if (msg.type() === 'error') console.error('[console.error]', msg.text())
})

// Pages with a live event stream (rooms) never go network-idle: pass --wait-until load plus --wait-for <selector>.
await page.goto(url, { waitUntil: opt('wait-until', 'networkidle') })
const waitFor = opt('wait-for')
if (waitFor) await page.waitForSelector(waitFor, { timeout: 15000 })

for (let i = 0; i < args.length; i++) {
  if (args[i] === '--click') await page.click(args[i + 1])
  if (args[i] === '--type') await page.keyboard.type(args[i + 1], { delay: 30 })
}
await page.waitForTimeout(Number(opt('delay', '400')))

mkdirSync(dirname(out), { recursive: true })
await page.screenshot({ path: out, fullPage: flag('full') })
console.log(`saved ${out} (${device} ${viewport.width}x${viewport.height})`)
await browser.close()
