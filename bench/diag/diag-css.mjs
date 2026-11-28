// Rewrites v2's CSS responses on the fly to isolate which paint effects cost what.
import { launch, MOBILE, PROBE_SCRIPT, throttleCpu, throttleNetwork, stats } from '../lib/browser.mjs'
import * as a from '../adapters/v2.mjs'
import { solve } from '../lib/lexicon.mjs'
const base = 'http://localhost:3000'
const variants = {
  asIs: (css) => css,
  noBackdrop: (css) => css.replace(/(-webkit-)?backdrop-filter:[^;}]+/g, 'backdrop-filter:none'),
  noNoise: (css) => css.replace(/--noise:url\([^)]*\)/g, '--noise:none').replace(/--grain:url\([^)]*\)/g, '--grain:none'),
  neither: (css) => variants.noNoise(variants.noBackdrop(css)),
}
const browser = await launch()
for (const [name, rewrite] of Object.entries(variants)) {
  const fps = [], lats = []
  for (let run = 0; run < 3; run++) {
    const ctx = await browser.newContext({ ...MOBILE })
    await ctx.addInitScript(PROBE_SCRIPT)
    await ctx.route('**/_next/static/css/*.css', async (route) => {
      const r = await route.fetch(); const body = rewrite(await r.text())
      await route.fulfill({ response: r, body, headers: { ...r.headers(), 'content-length': String(Buffer.byteLength(body)) } })
    })
    const page = await ctx.newPage()
    await throttleCpu(page, 4); await throttleNetwork(page)
    await page.goto(base + '/play', { waitUntil: 'load' })
    await a.waitPlayable(page)
    fps.push(await page.evaluate(() => performance.getEntriesByName('first-contentful-paint')[0]?.startTime))
    const letters = await a.rackLetters(page)
    const words = solve(letters).slice(0, 5)
    await page.evaluate(() => (window.__bench.lat = []))
    for (const w of words) { for (const ch of w) { await a.tapLetter(page, ch); await page.waitForTimeout(120) } await a.submit(page); await page.waitForTimeout(600) }
    lats.push(...(await page.evaluate(() => window.__bench.lat)))
    await ctx.close()
  }
  const l = stats(lats)
  console.log(`${name.padEnd(11)} FCP p50 ${stats(fps).p50} ms | input→frame p50 ${l.p50} p95 ${l.p95} max ${l.max} (n=${l.n})`)
}
await browser.close()
