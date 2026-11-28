import { launch, MOBILE, throttleCpu, throttleNetwork } from '../lib/browser.mjs'
const url = process.argv[2] ?? 'http://localhost:3000/play'
const browser = await launch()
const ctx = await browser.newContext({ ...MOBILE })
const page = await ctx.newPage()
await throttleCpu(page, 4)
await throttleNetwork(page)
await browser.startTracing(page, { categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'blink', 'loading'] })
await page.goto(url, { waitUntil: 'commit' })
await page.waitForSelector(process.argv[3] ?? '[data-testid=rack-tile]:not([disabled])', { timeout: 30000 })
const trace = JSON.parse((await browser.stopTracing()).toString())
const ev = trace.traceEvents ?? trace
const t0 = ev.filter((e) => e.name === 'navigationStart').map((e) => e.ts).sort((a, b) => b - a)[0]
const layouts = ev.filter((e) => e.name === 'Layout' && e.dur > 5000).map((e) => ({ at: Math.round((e.ts - t0) / 1000), ms: Math.round(e.dur / 1000), dirty: e.args?.beginData?.dirtyObjects, total: e.args?.beginData?.totalObjects, partial: e.args?.beginData?.partialLayout }))
console.table(layouts)
// What else runs inside the big task? List the longest events nested in the longest Layout's parent task.
const big = ev.filter((e) => e.name === 'Layout').sort((a, b) => b.dur - a.dur)[0]
const inside = ev.filter((e) => e.ph === 'X' && e.tid === big.tid && e.ts >= big.ts && e.ts + e.dur <= big.ts + big.dur && e.dur > 3000 && e !== big)
const agg = {}
for (const e of inside) agg[e.name] = (agg[e.name] ?? 0) + e.dur / 1000
console.log('inside biggest Layout:', JSON.stringify(Object.fromEntries(Object.entries(agg).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => [k, Math.round(v)]))))
const nodes = await page.evaluate(() => ({ dom: document.querySelectorAll('*').length, body: document.body.querySelectorAll('*').length }))
console.log('DOM nodes', JSON.stringify(nodes))
await browser.close()
