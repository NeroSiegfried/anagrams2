// Which components render for one tile tap and for one submit (DevTools-style fiber walk, production build).
//   node bench/.tmp/ux-renders-per-input.mjs --url http://localhost:3102/play
import { chromium } from 'playwright'

const args = process.argv.slice(2)
const opt = (n, d) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : d)
const url = opt('url', 'http://localhost:3102/play')

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true })).newPage()
const puzzles = []
page.on('response', async (r) => {
  if (r.url().includes('/api/puzzle?')) puzzles.push(await r.json().catch(() => null))
})
await page.addInitScript(() => {
  const PerformedWork = 1
  const isComponent = (f) => typeof f.type === 'function' || (typeof f.type === 'object' && f.type !== null)
  const nameOf = (t) =>
    t.displayName || t.name || t.render?.displayName || t.render?.name || t.type?.displayName || t.type?.name || '?'
  window.__ux = { names: {}, commits: 0 }
  const walk = (next, prev) => {
    if (!prev) {
      const all = (f) => {
        for (let c = f; c; c = c.sibling) {
          if (isComponent(c)) window.__ux.names[nameOf(c.type)] = (window.__ux.names[nameOf(c.type)] || 0) + 1
          if (c.child) all(c.child)
        }
      }
      all(next)
      return
    }
    if (isComponent(next) && (next.flags & PerformedWork) !== 0) {
      const n = nameOf(next.type)
      window.__ux.names[n] = (window.__ux.names[n] || 0) + 1
    }
    if (next.child !== prev.child) for (let c = next.child; c; c = c.sibling) walk(c, c.alternate)
  }
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true,
    renderers: new Map(),
    inject(r) {
      this.renderers.set(1, r)
      return 1
    },
    onCommitFiberRoot(_id, root) {
      window.__ux.commits++
      walk(root.current, root.current.alternate)
    },
    onCommitFiberUnmount() {},
    onPostCommitFiberRoot() {},
    checkDCE() {},
  }
})
await page.goto(url, { waitUntil: 'domcontentloaded' })
await page.waitForSelector('[data-testid=rack-tile]:not([disabled])')
await page.waitForTimeout(1800)
const reset = () => page.evaluate(() => (window.__ux = { names: {}, commits: 0 }))
const read = () => page.evaluate(() => window.__ux)

// Find a few words first so the found list isn't empty (realistic mid-round state).
const answers = (puzzles[0]?.answers ?? []).slice().sort((a, b) => a.length - b.length)
for (const w of answers.slice(0, 6)) {
  await page.keyboard.type(w)
  await page.keyboard.press('Enter')
}
await page.waitForTimeout(1200)

await reset()
await page.locator('[data-testid=rack-tile][data-used="false"]').first().tap()
await page.waitForTimeout(100)
const tap = await read()
await page.keyboard.press('Escape')
await page.waitForTimeout(100)

await page.keyboard.type(answers[7] ?? answers[0])
await page.waitForTimeout(100)
await reset()
await page.keyboard.press('Enter')
await page.waitForTimeout(100)
const submit = await read()

const total = (o) => Object.values(o.names).reduce((a, b) => a + b, 0)
console.log(JSON.stringify({ tap: { commits: tap.commits, components: total(tap), names: tap.names } }))
console.log(JSON.stringify({ submit: { commits: submit.commits, components: total(submit), names: submit.names } }))
await browser.close()
