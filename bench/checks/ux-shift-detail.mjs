import { launch, MOBILE, throttleCpu, throttleNetwork } from '../lib/browser.mjs'
const [base, path] = process.argv.slice(2)
const browser = await launch()
const ctx = await browser.newContext({ ...MOBILE })
await ctx.addInitScript(() => {
  window.__s = []
  new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__s.push({ t: Math.round(e.startTime), v: +e.value.toFixed(5), src: (e.sources || []).map((s) => { const el = s.node?.nodeType === 1 ? s.node : s.node?.parentElement; return { el: el ? `${el.tagName.toLowerCase()} "${(el.textContent || '').trim().slice(0, 30)}"` : '?', x: `${Math.round(s.previousRect.x)}→${Math.round(s.currentRect.x)}`, w: `${Math.round(s.previousRect.width)}→${Math.round(s.currentRect.width)}`, y: Math.round(s.currentRect.y) } }) }) }).observe({ type: 'layout-shift', buffered: true })
})
const page = await ctx.newPage()
await throttleCpu(page, 4); await throttleNetwork(page)
const fonts = []
page.on('requestfinished', (r) => { if (/woff2/.test(r.url())) fonts.push(r.url().split('/').pop().slice(0, 12)) })
await page.goto(base + path, { waitUntil: 'load' })
await page.waitForTimeout(3000)
console.log(JSON.stringify(await page.evaluate(() => window.__s), null, 1), 'fonts:', fonts.length)
await browser.close()
