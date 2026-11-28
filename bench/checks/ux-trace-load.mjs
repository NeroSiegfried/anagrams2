// Main-thread breakdown of a cold /play load on the bench phone profile: which scripts evaluate when, and how long
// hydration takes. Lists top-level tasks ≥ 15 ms with their dominant child event.
//   node bench/.tmp/ux-trace-load.mjs http://localhost:3000/play
import { launch, MOBILE, throttleCpu, throttleNetwork } from '../lib/browser.mjs'

const url = process.argv[2] ?? 'http://localhost:3000/play'
const browser = await launch()
const ctx = await browser.newContext({ ...MOBILE })
const page = await ctx.newPage()
await throttleCpu(page, 4)
await throttleNetwork(page)
await browser.startTracing(page, { categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'v8.execute', 'blink.user_timing'] })
await page.goto(url, { waitUntil: 'commit' })
await page.waitForSelector('[data-testid=rack-tile]:not([disabled])', { timeout: 30000 })
await page.waitForTimeout(300)
const trace = JSON.parse((await browser.stopTracing()).toString())
const ev = trace.traceEvents ?? trace
const nav = ev.find((e) => e.name === 'navigationStart' || e.name === 'NavigationStartToFirstPaint') ?? ev.find((e) => e.name === 'TracingStartedInBrowser')
const t0 = ev.filter((e) => e.name === 'navigationStart').map((e) => e.ts).sort((a, b) => b - a)[0] ?? nav.ts
const tasks = ev.filter((e) => e.ph === 'X' && (e.name === 'RunTask' || e.name === 'ThreadControllerImpl::RunTask') && e.dur > 15000)
// Main renderer thread = the one with EvaluateScript events.
const mainTid = ev.find((e) => e.name === 'EvaluateScript')?.tid
const rows = []
for (const t of tasks.filter((x) => x.tid === mainTid)) {
  const kids = ev.filter((e) => e.tid === mainTid && e.ph === 'X' && e.ts >= t.ts && e.ts + e.dur <= t.ts + t.dur && e !== t)
  const top = kids.filter((k) => ['EvaluateScript', 'v8.compile', 'FunctionCall', 'ParseHTML', 'Layout', 'UpdateLayoutTree', 'Paint', 'TimerFire', 'FireAnimationFrame', 'EventDispatch', 'v8.evaluateModule'].includes(k.name)).sort((a, b) => b.dur - a.dur)[0]
  const urlOf = (k) => (k?.args?.data?.url || k?.args?.data?.functionName || k?.args?.data?.frame || '').split('/').slice(-1)[0].slice(0, 32)
  rows.push({ at: Math.round((t.ts - t0) / 1000), ms: Math.round(t.dur / 1000), top: top ? `${top.name} ${urlOf(top)} ${Math.round(top.dur / 1000)}ms` : '' })
}
console.table(rows.slice(0, 30))
await browser.close()
