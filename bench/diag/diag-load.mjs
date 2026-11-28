import { launch, MOBILE, throttleCpu, throttleNetwork } from '../lib/browser.mjs'
const [base, path = '/play'] = process.argv.slice(2)
const browser = await launch()
const ctx = await browser.newContext({ ...MOBILE })
await ctx.addInitScript(() => {
  window.__shifts = []
  new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__shifts.push({ t: Math.round(e.startTime), v: +e.value.toFixed(4), src: (e.sources || []).map((s) => { const n = s.node; if (!n) return '?'; const el = n.nodeType === 1 ? n : n.parentElement; return `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}.${String(el.className).split(' ').slice(0, 2).join('.')}[${el.getAttribute('data-testid') || ''}] ${Math.round(s.previousRect.y)}→${Math.round(s.currentRect.y)} h${Math.round(s.previousRect.height)}→${Math.round(s.currentRect.height)}` }) }) }).observe({ type: 'layout-shift', buffered: true })
})
const page = await ctx.newPage()
await throttleCpu(page, 4); await throttleNetwork(page)
await page.goto(base + path, { waitUntil: 'load' })
await page.waitForTimeout(3000)
const r = await page.evaluate(() => ({
  paint: performance.getEntriesByType('paint').map((p) => `${p.name}=${Math.round(p.startTime)}`),
  nav: (() => { const n = performance.getEntriesByType('navigation')[0]; return { ttfb: Math.round(n.responseStart), html: Math.round(n.responseEnd), dcl: Math.round(n.domContentLoadedEventEnd) } })(),
  res: performance.getEntriesByType('resource').filter((e) => /css|font|woff|api|chunks\/(app|main|webpack|fd9d|117)/.test(e.name)).map((e) => `${e.initiatorType.padEnd(6)} ${String(Math.round(e.startTime)).padStart(5)}→${String(Math.round(e.responseEnd)).padStart(5)} ${e.name.split('/').slice(-1)[0].slice(0, 40)} ${e.renderBlockingStatus || ''}`),
  shifts: window.__shifts,
}))
console.log(JSON.stringify(r, null, 1))
await browser.close()
