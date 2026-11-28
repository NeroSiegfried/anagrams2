// React commits while idle in a solo round, and components rendered per commit (fibers with PerformedWork).
//
//   node bench/.tmp/ux-commits.mjs --url http://localhost:3102/play --ready "[data-testid=rack-tile]:not([disabled])" [--seconds 5]
//   node bench/.tmp/ux-commits.mjs --url http://localhost:3200/play --ready ".letter-tile"
import { chromium } from 'playwright'

const args = process.argv.slice(2)
const opt = (n, d) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : d)
const url = opt('url')
const ready = opt('ready')
const seconds = Number(opt('seconds', '5'))

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
await page.addInitScript(() => {
  const PerformedWork = 1
  window.__ux = { commits: 0, rendered: 0, log: [], names: {} }
  // Same idea as React DevTools' didFiberRender: only walk children that were reconciled in this commit
  // (a bailed-out parent keeps the very same child fibers, whose flags are stale from older renders).
  const isComponent = (f) => typeof f.type === 'function' || (typeof f.type === 'object' && f.type !== null)
  const countRendered = (root) => {
    let n = 0
    const countAll = (f) => {
      for (let c = f; c; c = c.sibling) {
        if (isComponent(c)) n++
        if (c.child) countAll(c.child)
      }
    }
    const walk = (next, prev) => {
      if (!prev) {
        if (isComponent(next)) n++
        if (next.child) countAll(next.child)
        return
      }
      if (isComponent(next) && (next.flags & PerformedWork) !== 0) {
        n++
        const t = next.type
        const name = t.displayName || t.name || t.render?.displayName || t.render?.name || t.type?.displayName || t.type?.name || '?'
        window.__ux.names[name] = (window.__ux.names[name] || 0) + 1
      }
      if (next.child !== prev.child) {
        for (let c = next.child; c; c = c.sibling) walk(c, c.alternate)
      }
    }
    walk(root.current, root.current.alternate)
    return n
  }
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true,
    renderers: new Map(),
    inject(renderer) {
      const id = this.renderers.size + 1
      this.renderers.set(id, renderer)
      return id
    },
    onCommitFiberRoot(_id, root) {
      window.__ux.commits++
      const n = countRendered(root)
      window.__ux.rendered += n
      window.__ux.log.push(n)
    },
    onCommitFiberUnmount() {},
    onPostCommitFiberRoot() {},
    checkDCE() {},
  }
})
await page.goto(url, { waitUntil: 'domcontentloaded' })
await page.waitForSelector(ready, { timeout: 30000 })
await page.waitForTimeout(1500) // let mount/prefetch settle
await page.evaluate(() => {
  window.__ux.commits = 0
  window.__ux.rendered = 0
  window.__ux.log = []
  window.__ux.names = {}
})
await page.waitForTimeout(seconds * 1000)
const r = await page.evaluate(() => window.__ux)
console.log(
  JSON.stringify({
    url,
    seconds,
    commitsPerSecond: +(r.commits / seconds).toFixed(2),
    componentsRenderedPerSecond: +(r.rendered / seconds).toFixed(1),
    componentsPerCommit: r.commits ? +(r.rendered / r.commits).toFixed(1) : 0,
    perCommit: r.log.slice(0, 12),
    components: r.names,
  }),
)
await browser.close()
