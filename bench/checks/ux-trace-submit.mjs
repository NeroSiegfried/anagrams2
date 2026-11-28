// Main-thread breakdown of submits under 4× CPU: scripting vs style/layout vs paint (Chrome trace).
//   node bench/.tmp/ux-trace-submit.mjs --url http://localhost:3102/play [--v1]
import { chromium } from 'playwright'

const args = process.argv.slice(2)
const opt = (n, d) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : d)
const url = opt('url', 'http://localhost:3102/play')
const v1 = args.includes('--v1')
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
const page = await context.newPage()
let answers = []
page.on('response', async (r) => {
  const u = r.url()
  if (u.includes('/api/puzzle?')) answers = (await r.json().catch(() => ({}))).answers ?? answers
  if (u.includes('/api/possible-words')) answers = ((await r.json().catch(() => ({}))).words ?? []).map((w) => w.word)
})
const cdp = await context.newCDPSession(page)
await page.goto(url, { waitUntil: v1 ? 'networkidle' : 'domcontentloaded' })
await page.waitForSelector(v1 ? '.letter-tile' : '[data-testid=rack-tile]:not([disabled])')
await page.waitForTimeout(1500)
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
const words = answers.slice().sort((a, b) => a.length - b.length).slice(0, 8)

// Type first (not traced), then trace only the Enter presses.
await browser.startTracing(page, { categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline'] })
for (const w of words) {
  await page.keyboard.type(w, { delay: 10 })
  await page.keyboard.press('Enter')
  await page.waitForTimeout(250)
}
const buf = await browser.stopTracing()
const trace = JSON.parse(buf.toString())
const events = (trace.traceEvents ?? trace).filter((e) => e.ph === 'X' && e.dur)

// Find the main renderer thread: the one with the most EventDispatch events.
const byThread = new Map()
for (const e of events) if (e.name === 'EventDispatch') byThread.set(`${e.pid}:${e.tid}`, (byThread.get(`${e.pid}:${e.tid}`) ?? 0) + 1)
const main = [...byThread.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
const mine = events.filter((e) => `${e.pid}:${e.tid}` === main)

// Per keydown(Enter) dispatch: time spent until the next paint, by category.
const cat = (n) =>
  ['EventDispatch', 'FunctionCall', 'TimerFire', 'FireAnimationFrame', 'RunMicrotasks', 'v8.execute', 'EvaluateScript'].includes(n)
    ? 'script'
    : ['UpdateLayoutTree', 'RecalculateStyles', 'ParseAuthorStyleSheet', 'UpdateLayerTree', 'HitTest'].includes(n)
      ? 'style'
      : ['Layout', 'Layerize'].includes(n)
        ? 'layout'
        : ['Paint', 'PaintImage', 'RasterTask', 'CompositeLayers', 'Commit', 'PrePaint'].includes(n)
          ? 'paint'
          : null
const enters = mine.filter((e) => e.name === 'EventDispatch' && e.args?.data?.type === 'keydown').map((e) => e.ts)
const totals = { script: 0, style: 0, layout: 0, paint: 0 }
let windows = 0
for (const t0 of enters) {
  // window: until the first Paint after the dispatch (the frame that shows the result)
  const paint = mine.find((e) => (e.name === 'Paint' || e.name === 'Commit') && e.ts > t0)
  const t1 = paint ? paint.ts + paint.dur : t0 + 50_000
  windows++
  // Only top-level slices (no double counting): skip events fully nested in another counted event of same thread.
  const slice = mine.filter((e) => e.ts >= t0 && e.ts + e.dur <= t1 && cat(e.name))
  slice.sort((a, b) => a.ts - b.ts || b.dur - a.dur)
  let end = 0
  for (const e of slice) {
    if (e.ts < end) continue // nested
    totals[cat(e.name)] += e.dur / 1000
    end = e.ts + e.dur
  }
}
// keydown dispatch start → end of the next compositor Commit (frame containing the result).
const lat = enters
  .map((t0) => {
    const c = mine.find((e) => e.name === 'Commit' && e.ts > t0) ?? mine.find((e) => e.name === 'Paint' && e.ts > t0)
    return c ? (c.ts + c.dur - t0) / 1000 : null
  })
  .filter((x) => x !== null)
  .sort((a, b) => a - b)
const q = (p) => +lat[Math.min(lat.length - 1, Math.floor(p * lat.length))].toFixed(1)
console.log(JSON.stringify({ keydownToFrameCommitMs: { n: lat.length, p50: q(0.5), p95: q(0.95) } }))
// Enter = a keydown with no other keydown in the next 150 ms (the script waits 250 ms after each Enter).
const split = { letter: [], enter: [] }
enters.forEach((t0, i) => {
  const next = enters[i + 1]
  const c = mine.find((e) => e.name === 'Commit' && e.ts > t0)
  if (!c) return
  const ms = (c.ts + c.dur - t0) / 1000
  ;(next === undefined || next - t0 > 150_000 ? split.enter : split.letter).push(ms)
})
const stat = (xs) => {
  const s2 = xs.slice().sort((a, b) => a - b)
  const qq = (p) => +s2[Math.min(s2.length - 1, Math.floor(p * s2.length))].toFixed(1)
  return { n: s2.length, p50: qq(0.5), p95: qq(0.95) }
}
console.log(JSON.stringify({ letterKeydownToFrame: stat(split.letter), enterKeydownToFrame: stat(split.enter) }))
const per = Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, +(v / Math.max(1, windows)).toFixed(1)]))
console.log(JSON.stringify({ url, keydowns: windows, msPerKeydownUntilPaint: per }))
await browser.close()
