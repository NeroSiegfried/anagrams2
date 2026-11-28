import { launch, MOBILE, throttleCpu, sleep } from '../lib/browser.mjs'
import * as a1 from '../adapters/v1.mjs'
import * as a2 from '../adapters/v2.mjs'
const T = { v1: ['http://localhost:3200', a1], v2: ['http://localhost:3000', a2] }
const browser = await launch()
const out = { v1: [], v2: [] }
for (let i = 0; i < 3; i++) for (const [n, [base, a]] of Object.entries(T)) {
  const ctx = await browser.newContext({ ...MOBILE }); const page = await ctx.newPage()
  await page.goto(base + '/play', { waitUntil: 'load' }); await a.waitPlayable(page); await sleep(800); await throttleCpu(page, 4)
  const cdp = await ctx.newCDPSession(page); await cdp.send('Performance.enable')
  const m = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value]))
  const x = await m(); await sleep(5000); const y = await m()
  out[n].push(((y.TaskDuration - x.TaskDuration) / 5) * 1000)
  await ctx.close()
}
for (const [n, v] of Object.entries(out)) console.log(n, 'idle main-thread ms/s:', v.map((x) => x.toFixed(1)).join(', '), '→ median', v.sort((p, q) => p - q)[1].toFixed(1))
await browser.close()
