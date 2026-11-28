// In-page milestones of a cold /play load on the bench's phone profile (4× CPU, 80 ms RTT):
// boot fetch, DCL, first paint, first React commit (hydration), round start, rack enabled.
//   node bench/.tmp/ux-ttp-timeline.mjs http://localhost:3102 [runs]
import { launch, MOBILE, throttleCpu, throttleNetwork } from '../lib/browser.mjs'

const [base, runsArg = '3'] = process.argv.slice(2)
const browser = await launch()
const rows = []
for (let i = 0; i < Number(runsArg); i++) {
  const ctx = await browser.newContext({ ...MOBILE })
  await ctx.addInitScript(() => {
    const w = window
    w.__t = { commits: [] }
    const hook = {
      supportsFiber: true,
      renderers: new Map(),
      inject(r) {
        this.renderers.set(1, r)
        return 1
      },
      onCommitFiberRoot() {
        w.__t.commits.push(Math.round(performance.now()))
      },
      onCommitFiberUnmount() {},
      onPostCommitFiberRoot() {},
      checkDCE() {},
    }
    w.__REACT_DEVTOOLS_GLOBAL_HOOK__ = hook
    new MutationObserver(() => {
      if (w.__t.rack == null && document.querySelector('[data-testid=rack-tile]:not([disabled])')) {
        w.__t.rack = Math.round(performance.now())
      }
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['disabled'] })
  })
  const page = await ctx.newPage()
  await throttleCpu(page, 4)
  await throttleNetwork(page)
  const t0 = Date.now()
  await page.goto(base + '/play', { waitUntil: 'commit' })
  await page.waitForSelector('[data-testid=rack-tile]:not([disabled])', { timeout: 30000 })
  const wall = Date.now() - t0
  await page.waitForTimeout(500)
  const r = await page.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0]
    const puzzle = performance.getEntriesByType('resource').find((e) => e.name.includes('/api/puzzle?'))
    const scripts = performance.getEntriesByType('resource').filter((e) => e.initiatorType === 'script')
    const fp = performance.getEntriesByName('first-contentful-paint')[0]
    return {
      lastScriptLoaded: Math.round(Math.max(...scripts.map((s) => s.responseEnd))),
      puzzle: puzzle ? `${Math.round(puzzle.startTime)}→${Math.round(puzzle.responseEnd)}` : null,
      dcl: Math.round(nav.domContentLoadedEventEnd),
      fcp: fp ? Math.round(fp.startTime) : null,
      firstCommit: window.__t.commits[0],
      commits: window.__t.commits.slice(0, 6),
      rackEnabled: window.__t.rack,
    }
  })
  rows.push({ wall, ...r })
  await ctx.close()
}
console.table(rows)
await browser.close()
