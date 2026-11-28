// Isolates what costs v2 tap latency: idle main-thread work (v1 vs v2), then v2 tap latency with
// candidate costs switched off via injected CSS. Same probe and phone profile as the bench.
import { launch, MOBILE, PROBE_SCRIPT, throttleCpu, stats, sleep } from '../lib/browser.mjs'
import * as a1 from '../adapters/v1.mjs'
import * as a2 from '../adapters/v2.mjs'
import { solve } from '../lib/lexicon.mjs'

const targets = { v1: { base: 'http://localhost:3200', a: a1 }, v2: { base: 'http://localhost:3000', a: a2 } }
const variants = {
  asIs: '',
  noCaret: '[data-next="true"] *::before{animation:none!important}',
  noAnimations: '*,*::before,*::after{animation:none!important;transition:none!important}',
  noShadows: '*,*::before,*::after{box-shadow:none!important;text-shadow:none!important}',
}
const browser = await launch()

async function open(t, css) {
  const ctx = await browser.newContext({ ...MOBILE })
  await ctx.addInitScript(PROBE_SCRIPT)
  const page = await ctx.newPage()
  await page.goto(t.base + '/play', { waitUntil: 'load' })
  await t.a.waitPlayable(page)
  if (css) await page.addStyleTag({ content: css })
  await sleep(800)
  await throttleCpu(page, 4)
  return { ctx, page }
}

// 1. Idle cost: main-thread time per second while nothing is happening in a round.
for (const [name, t] of Object.entries(targets)) {
  const { ctx, page } = await open(t, '')
  const cdp = await ctx.newCDPSession(page)
  await cdp.send('Performance.enable')
  const m = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value]))
  const a = await m()
  await sleep(5000)
  const b = await m()
  const d = (k) => (b[k] - a[k]) / 5
  console.log(`${name} idle per second: task ${(d('TaskDuration') * 1000).toFixed(1)} ms · script ${(d('ScriptDuration') * 1000).toFixed(1)} ms · style ${(d('RecalcStyleDuration') * 1000).toFixed(1)} ms (${d('RecalcStyleCount').toFixed(1)}×) · layout ${(d('LayoutDuration') * 1000).toFixed(1)} ms (${d('LayoutCount').toFixed(1)}×)`)
  await ctx.close()
}

// 2. Tap latency A/B (v2 variants, v1 reference), interleaved rounds.
const rows = Object.fromEntries([...Object.keys(variants).map((v) => `v2 ${v}`), 'v1 asIs'].map((k) => [k, []]))
for (let round = 0; round < 3; round++) {
  for (const key of Object.keys(rows)) {
    const [tn, vn] = key.split(' ')
    const t = targets[tn]
    const { ctx, page } = await open(t, variants[vn])
    const letters = await t.a.rackLetters(page)
    const words = solve(letters).slice(0, 5)
    await page.evaluate(() => (window.__bench.lat = []))
    for (const w of words) {
      for (const ch of w) {
        await t.a.tapLetter(page, ch)
        await sleep(120)
      }
      await t.a.submit(page)
      await sleep(600)
    }
    rows[key].push(...(await page.evaluate(() => window.__bench.lat)))
    await ctx.close()
  }
}
for (const [k, v] of Object.entries(rows)) {
  const s = stats(v)
  console.log(`${k.padEnd(16)} input→frame p50 ${s.p50} · p95 ${s.p95} · max ${s.max} (n=${s.n})`)
}
await browser.close()
