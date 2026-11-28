import { launch, MOBILE, throttleCpu, sleep } from '../lib/browser.mjs'
import * as a2 from '../adapters/v2.mjs'
const variants = {
  asIs: '',
  noCaret: '[data-next="true"] *::before{animation:none!important}',
  caretComposited: '[data-next="true"] *::before{will-change:opacity}',
  noTimerBar: '[data-testid="timer"] ~ *, [data-testid="timer"] *{animation:none!important}',
  noAnimations: '*,*::before,*::after{animation:none!important;transition:none!important}',
}
const browser = await launch()
for (let round = 0; round < 2; round++) for (const [name, css] of Object.entries(variants)) {
  const ctx = await browser.newContext({ ...MOBILE })
  const page = await ctx.newPage()
  await page.goto('http://localhost:3000/play', { waitUntil: 'load' })
  await a2.waitPlayable(page)
  if (css) await page.addStyleTag({ content: css })
  await sleep(800)
  await throttleCpu(page, 4)
  const cdp = await ctx.newCDPSession(page)
  await cdp.send('Performance.enable')
  const m = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value]))
  const a = await m(); await sleep(5000); const b = await m()
  const d = (k) => (b[k] - a[k]) / 5
  console.log(`${name.padEnd(16)} idle/s: task ${(d('TaskDuration') * 1000).toFixed(1)} ms · script ${(d('ScriptDuration') * 1000).toFixed(1)} · style ${(d('RecalcStyleDuration') * 1000).toFixed(1)} (${d('RecalcStyleCount').toFixed(1)}×) · layout ${(d('LayoutDuration') * 1000).toFixed(1)} (${d('LayoutCount').toFixed(1)}×)`)
  await ctx.close()
}
await browser.close()
