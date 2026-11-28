// A/B: inject one CSS override into /play's HTML and measure the biggest initial Layout (4× CPU, bench network).
//   node bench/.tmp/ux-layout-ab.mjs http://localhost:3000/play
import { launch, MOBILE, throttleCpu, throttleNetwork } from '../lib/browser.mjs'

const url = process.argv[2] ?? 'http://localhost:3000/play'
const variants = {
  baseline: '',
  'no container queries': '*,*::before,*::after{container-type:normal!important}',
  'no text-wrap balance/pretty': '*{text-wrap:wrap!important}',
  'system font only': '*{font-family:Arial,sans-serif!important}',
  'no contain': '*{contain:none!important}',
  'no backgrounds/shadows': '*,*::before,*::after{background-image:none!important;box-shadow:none!important;filter:none!important}',
}
const cssRewrites = {
  'strip local() fallback faces': (t) => t.replace(/@font-face\{font-family:__[A-Za-z]+_Fallback_[^}]*\}/g, ''),
  'strip web-font faces (keep fallbacks)': (t) => t.replace(/@font-face\{font-family:__(?!\w+_Fallback)[^}]*\}/g, ''),
}
const only = process.argv[3]
const browser = await launch()
const results = []
const entries = [...Object.entries(variants), ...Object.keys(cssRewrites).map((k) => [k, ''])].filter(([n]) => !only || n === only || n === 'baseline')
for (const [name, css] of entries) {
  const samples = []
  for (let i = 0; i < 3; i++) {
    const ctx = await browser.newContext({ ...MOBILE })
    const page = await ctx.newPage()
    if (cssRewrites[name]) {
      await page.route(/\/_next\/static\/css\/.*\.css$/, async (route) => {
        const res = await route.fetch()
        await route.fulfill({ response: res, body: cssRewrites[name](await res.text()) })
      })
    }
    if (css) {
      await page.route(url, async (route) => {
        const res = await route.fetch()
        const body = (await res.text()).replace('</head>', `<style>${css}</style></head>`)
        await route.fulfill({ response: res, body })
      })
    }
    await throttleCpu(page, 4)
    await throttleNetwork(page)
    await browser.startTracing(page, { categories: ['devtools.timeline'] })
    await page.goto(url, { waitUntil: 'commit' })
    await page.waitForSelector('[data-testid=rack-tile]:not([disabled])', { timeout: 30000 })
    const trace = JSON.parse((await browser.stopTracing()).toString())
    const ev = trace.traceEvents ?? trace
    const big = ev.filter((e) => e.name === 'Layout').reduce((m, e) => Math.max(m, e.dur), 0)
    samples.push(Math.round(big / 1000))
    await ctx.close()
  }
  samples.sort((a, b) => a - b)
  results.push({ variant: name, biggestLayoutMs: samples[1], samples: samples.join(' / ') })
}
console.table(results)
await browser.close()
