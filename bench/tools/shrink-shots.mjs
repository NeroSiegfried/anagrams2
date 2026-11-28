// Converts selected phone screenshots (PNG, 2x) into compact JPEGs for the shareable results page.
//   node bench/tools/shrink-shots.mjs --out <dir>/shots
import { chromium } from 'playwright'
import { readFileSync, mkdirSync, existsSync, statSync } from 'node:fs'
import { resolve, join } from 'node:path'

const args = process.argv.slice(2)
const out = resolve(args.includes('--out') ? args[args.indexOf('--out') + 1] : 'bench/.tmp/page/shots')
mkdirSync(out, { recursive: true })
const S = 'docs/redesign/shots'
const map = {
  'v1-landing.jpg': `${S}/v1/bench-landing-mobile.png`,
  'v2-landing.jpg': `${S}/v2/bench-landing-mobile.png`,
  'v1-solo.jpg': `${S}/v1/bench-solo-mobile.png`,
  'v2-solo.jpg': `${S}/v2/bench-solo-mobile.png`,
  'v1-hub.jpg': `${S}/v1/bench-hub-mobile.png`,
  'v2-hub.jpg': `${S}/v2/bench-hub-mobile.png`,
  'v2-lobby.jpg': `${S}/v2/ux-room-lobby-friend-mobile.png`,
  'v2-room-play.jpg': `${S}/v2/ux-room-playing-friend-mobile.png`,
  'v2-results.jpg': `${S}/v2/ux-solo-results-mobile.png`,
  'v2-ten.jpg': `${S}/v2/ui-board10-multi-mobile.png`,
}

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })
for (const [name, src] of Object.entries(map)) {
  if (!existsSync(src)) {
    console.warn(`missing ${src}`)
    continue
  }
  const b64 = readFileSync(src).toString('base64')
  // Show the top 390×844 CSS px of the capture (one phone screen) and re-encode it as JPEG.
  await page.setContent(`<style>html,body{margin:0;background:#000}img{display:block;width:390px}</style><img src="data:image/png;base64,${b64}">`)
  await page.waitForFunction(() => document.querySelector('img').complete)
  const file = join(out, name)
  await page.screenshot({ path: file, type: 'jpeg', quality: 74, clip: { x: 0, y: 0, width: 390, height: 844 } })
  console.log(`${name.padEnd(18)} ${(statSync(file).size / 1024).toFixed(0)} kB  ← ${src}`)
}
await browser.close()
