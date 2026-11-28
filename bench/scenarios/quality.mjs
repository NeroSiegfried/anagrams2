// UX/UI quality scenarios: accessibility (axe), Lighthouse, scripted user flows with action counts, screenshots.
import AxeBuilder from '@axe-core/playwright'
import lighthouse from 'lighthouse'
import * as chromeLauncher from 'chrome-launcher'
import { mkdirSync } from 'node:fs'
import { resolve, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { MOBILE, DESKTOP, sleep, stats, round } from '../lib/browser.mjs'
import { solve } from '../lib/lexicon.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const T = (id) => `[data-testid="${id}"]`

// ---------------------------------------------------------------------------------------------------------
// Pages each version is checked on. Multiplayer pages need a room, created through the app's own API.

async function pagesFor({ browser, base, adapter, target }) {
  const ctx = await browser.newContext({ ...MOBILE })
  const pages = [
    { name: 'landing', path: '/' },
    { name: 'solo (in round)', path: adapter.soloPath, ready: (p) => adapter.waitPlayable(p) },
    { name: 'multiplayer hub', path: adapter.hubPath },
  ]
  let auth = null
  if (target === 'v1') {
    const host = await adapter.createUser(ctx.request, base, 'qa')
    const gameId = await adapter.createGame(ctx.request, base, host, {})
    auth = host
    pages.push({ name: 'lobby', path: adapter.lobbyPath(gameId), ready: (p) => p.waitForSelector('text=Game Lobby', { timeout: 20000 }) })
  } else {
    pages.push({
      name: 'lobby',
      create: true,
      ready: (p) => p.waitForSelector(T('player-row'), { timeout: 20000 }),
    })
  }
  await ctx.close()
  return { pages, auth }
}

async function openPage(browser, base, adapter, target, spec, auth, device = MOBILE) {
  const context = await browser.newContext({ ...device })
  if (auth) await adapter.authenticate(context, auth)
  let path = spec.path
  if (spec.create && target === 'v2') {
    const snap = await adapter.createRoom(context.request, base, {})
    path = adapter.roomPath(snap.code)
  }
  const page = await context.newPage()
  // Room pages hold an SSE stream open, so "networkidle" never happens there: wait for load + a ready selector.
  await page.goto(base + path, { waitUntil: spec.create ? 'load' : 'networkidle' })
  if (spec.ready) await spec.ready(page)
  await sleep(600)
  return { context, page, path }
}

export async function axe(ctx) {
  const { browser, base, adapter, target } = ctx
  const { pages, auth } = await pagesFor(ctx)
  const out = []
  for (const spec of pages) {
    const { context, page } = await openPage(browser, base, adapter, target, spec, spec.name === 'lobby' ? auth : null)
    const res = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice']).analyze()
    out.push({
      page: spec.name,
      violations: res.violations.length,
      nodes: res.violations.reduce((n, v) => n + v.nodes.length, 0),
      critical: res.violations.filter((v) => v.impact === 'critical').length,
      serious: res.violations.filter((v) => v.impact === 'serious').length,
      rules: res.violations.map((v) => `${v.id} (${v.impact}, ${v.nodes.length})`),
    })
    await context.close()
  }
  return { pages: out, totalViolations: out.reduce((n, p) => n + p.violations, 0), totalNodes: out.reduce((n, p) => n + p.nodes, 0) }
}

// ---------------------------------------------------------------------------------------------------------

export async function lighthouseScenario({ base, runs = 3 }) {
  const chrome = await chromeLauncher.launch({ chromeFlags: ['--headless=new', '--no-first-run'] })
  const out = {}
  try {
    for (const path of ['/', '/play']) {
      const samples = []
      for (let i = 0; i < runs; i++) {
        const r = await lighthouse(base + path, {
          port: chrome.port,
          output: 'json',
          logLevel: 'error',
          onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo'],
        })
        const lhr = r.lhr
        samples.push({
          performance: lhr.categories.performance.score * 100,
          accessibility: lhr.categories.accessibility.score * 100,
          bestPractices: lhr.categories['best-practices'].score * 100,
          seo: lhr.categories.seo.score * 100,
          fcp: lhr.audits['first-contentful-paint'].numericValue,
          lcp: lhr.audits['largest-contentful-paint'].numericValue,
          tbt: lhr.audits['total-blocking-time'].numericValue,
          cls: lhr.audits['cumulative-layout-shift'].numericValue,
          si: lhr.audits['speed-index'].numericValue,
          jsKB: round((lhr.audits['resource-summary']?.details?.items?.find((x) => x.resourceType === 'script')?.transferSize ?? 0) / 1024),
        })
      }
      const med = (k) => stats(samples.map((s) => s[k])).p50
      out[path] = {
        runs,
        performance: med('performance'),
        accessibility: med('accessibility'),
        bestPractices: med('bestPractices'),
        seo: med('seo'),
        fcpMs: round(med('fcp')),
        lcpMs: round(med('lcp')),
        tbtMs: round(med('tbt')),
        cls: round(med('cls'), 3),
        speedIndexMs: round(med('si')),
        scriptKB: med('jsKB'),
      }
    }
  } finally {
    await chrome.kill()
  }
  return { config: 'Lighthouse 12 default (mobile, simulated Slow 4G, 4x CPU)', ...out }
}
export { lighthouseScenario as lighthouse }

// ---------------------------------------------------------------------------------------------------------
// Scripted flows. Every user action (click, filled field) is counted; the flow must actually succeed.

function actor(page) {
  const log = []
  return {
    log,
    async click(locator, label) {
      await locator.click()
      log.push(`click: ${label}`)
    },
    async fill(locator, value, label) {
      await locator.fill(value)
      log.push(`type: ${label}`)
    },
    get count() {
      return log.length
    },
  }
}

const visible = (loc) => loc.locator('visible=true').first()

async function v1Signup(page, a, tag) {
  const id = `${tag}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
  await a.click(page.locator('nav .md\\:hidden button').first(), 'open menu')
  await a.click(visible(page.getByRole('button', { name: 'Sign Up' })), 'Sign Up')
  await a.fill(page.locator('#username'), id, 'username')
  await a.fill(page.locator('#email'), `${id}@bench.test`, 'email')
  await a.fill(page.locator('#password'), 'benchpass123', 'password')
  await a.fill(page.locator('#confirmPassword'), 'benchpass123', 'confirm password')
  await a.click(page.locator('form button[type="submit"]'), 'submit sign-up')
  await page.waitForSelector('form button[type="submit"]', { state: 'detached', timeout: 20000 })
  return id
}

export async function flows({ browser, base, adapter, target }) {
  const results = []

  // F1 — first-time visitor starts a solo round from the landing page
  {
    const context = await browser.newContext({ ...MOBILE })
    const page = await context.newPage()
    const a = actor(page)
    await page.goto(base + '/', { waitUntil: 'networkidle' })
    const t0 = Date.now()
    if (target === 'v1') await a.click(visible(page.getByRole('button', { name: 'Play Now' })), 'Play Now')
    else await a.click(page.locator(T('cta-solo')).first(), 'Play solo')
    await adapter.waitPlayable(page)
    results.push({ flow: 'Start a solo round from the landing page', actions: a.count, steps: a.log, seconds: round((Date.now() - t0) / 1000, 2), account: false })
    await context.close()
  }

  // F2 — first-time visitor creates a private room and copies the invite
  let invite = null
  let hostContext = null
  {
    const context = await browser.newContext({ ...MOBILE, permissions: ['clipboard-read', 'clipboard-write'] })
    const page = await context.newPage()
    const a = actor(page)
    await page.goto(base + '/', { waitUntil: 'networkidle' })
    let accountNeeded = false
    if (target === 'v1') {
      accountNeeded = true
      await v1Signup(page, a, 'fh')
      await a.click(page.locator('nav .md\\:hidden button').first(), 'open menu')
      await a.click(visible(page.getByRole('button', { name: 'Multiplayer' })), 'Multiplayer')
      await page.waitForSelector('text=Create New Game')
      await a.click(page.locator('#public-game'), 'switch to private')
      await a.click(page.getByRole('button', { name: 'Create Game' }), 'Create Game')
      await page.waitForURL(/\/lobby$/, { timeout: 20000 })
      await page.waitForSelector('text=Game Code')
      await a.click(page.getByRole('button', { name: /Copy/ }), 'Copy code')
      invite = { code: page.url().split('/').slice(-2)[0], kind: 'code (UUID)' }
    } else {
      await a.click(page.locator(T('cta-multiplayer')).first(), 'Multiplayer')
      await a.click(page.locator(T('create-room')).first(), 'Create room')
      await page.waitForSelector(T('room-code'), { timeout: 20000 })
      await a.click(page.locator(T('copy-link')).first(), 'Copy invite link')
      invite = { url: page.url(), code: (await page.locator(T('room-code')).first().textContent())?.trim(), kind: 'link' }
    }
    results.push({ flow: 'Create a private room and copy the invite', actions: a.count, steps: a.log, account: accountNeeded, invite: invite.kind })
    hostContext = context
  }

  // F3 — a friend who has never visited joins from the invite
  {
    const context = await browser.newContext({ ...MOBILE })
    const page = await context.newPage()
    const a = actor(page)
    if (target === 'v1') {
      await page.goto(base + '/', { waitUntil: 'networkidle' })
      await v1Signup(page, a, 'ff')
      await a.click(page.locator('nav .md\\:hidden button').first(), 'open menu')
      await a.click(visible(page.getByRole('button', { name: 'Multiplayer' })), 'Multiplayer')
      await a.fill(page.getByPlaceholder('Enter game code'), invite.code, 'paste game code')
      await a.click(page.getByRole('button', { name: 'Join', exact: true }), 'Join')
      await page.waitForURL(/\/lobby$/, { timeout: 20000 })
      await page.waitForSelector('text=Players (2/', { timeout: 20000 })
    } else {
      await page.goto(invite.url, { waitUntil: 'load' })
      await page.locator(T('player-row')).nth(1).waitFor({ timeout: 20000 })
    }
    results.push({ flow: 'Join a friend\'s room from the invite (new visitor)', actions: a.count, steps: a.log, account: target === 'v1' })
    await context.close()
  }
  await hostContext.close()

  // F4 — keyboard only: start → find a word → submit (no pointer)
  {
    const context = await browser.newContext({ ...DESKTOP })
    const page = await context.newPage()
    await page.goto(base + adapter.soloPath, { waitUntil: 'networkidle' })
    await adapter.waitPlayable(page)
    const letters = await adapter.rackLetters(page)
    const word = solve(letters).find((w) => w.length >= 4) || solve(letters)[0]
    const before = await adapter.readScore(page)
    await page.keyboard.type(word, { delay: 40 })
    await page.keyboard.press('Enter')
    await sleep(800)
    const after = await adapter.readScore(page)
    results.push({ flow: 'Keyboard only: type a word and submit', actions: word.length + 1, worked: after > before, detail: `${word} → score ${before} → ${after}` })

    // Tab through the page: which controls are reachable, and does focus visibly change their styling?
    const stops = []
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press('Tab')
      const info = await page.evaluate(() => {
        const el = document.activeElement
        if (!el || el === document.body) return null
        // Stable per-element id, so two tiles with the same letter count as two stops.
        window.__tabSeq = window.__tabSeq || 0
        if (!el.__benchTab) el.__benchTab = ++window.__tabSeq
        const style = () => {
          const cs = getComputedStyle(el)
          return `${cs.outlineStyle}|${cs.outlineWidth}|${cs.outlineColor}|${cs.boxShadow}|${cs.borderColor}`
        }
        const focused = style()
        el.blur()
        const blurred = style()
        el.focus()
        return {
          id: el.__benchTab,
          tag: el.tagName.toLowerCase(),
          testid: el.getAttribute('data-testid'),
          label: (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 24),
          visibleFocus: focused !== blurred,
        }
      })
      if (info) stops.push(info)
    }
    const unique = [...new Map(stops.map((s) => [s.id, s])).values()]
    const rackLetterCount = letters.length
    const tileStops = unique.filter((s) => s.testid === 'rack-tile' || /^[A-Za-z]$/.test(s.label)).length
    results.push({
      flow: 'Keyboard reachability (Tab ×40 on the solo board)',
      tabStops: unique.length,
      rackTilesReachable: `${tileStops}/${rackLetterCount}`,
      withVisibleFocus: `${unique.filter((s) => s.visibleFocus).length}/${unique.length}`,
      stops: unique.map((s) => `${s.tag}${s.testid ? `[${s.testid}]` : ''} "${s.label}"${s.visibleFocus ? '' : ' (no visible focus)'}`),
    })
    await context.close()
  }

  return { flows: results }
}

// ---------------------------------------------------------------------------------------------------------

export async function screens({ browser, base, adapter, target }) {
  const dir = resolve(here, '..', '..', 'docs', 'redesign', 'shots', target)
  mkdirSync(dir, { recursive: true })
  const shots = []
  const snap = async (page, name) => {
    const file = join(dir, `bench-${name}.png`)
    await page.screenshot({ path: file })
    shots.push(file)
  }
  for (const [device, dname] of [
    [MOBILE, 'mobile'],
    [DESKTOP, 'desktop'],
  ]) {
    const context = await browser.newContext({ ...device })
    const page = await context.newPage()
    await page.goto(base + '/', { waitUntil: 'networkidle' })
    await sleep(2500)
    await snap(page, `landing-${dname}`)
    await page.goto(base + adapter.soloPath, { waitUntil: 'networkidle' })
    await adapter.waitPlayable(page)
    const letters = await adapter.rackLetters(page)
    const words = solve(letters).filter((w) => w.length >= 3).slice(-2)
    for (const w of words) {
      await page.keyboard.type(w, { delay: 30 })
      await page.keyboard.press('Enter')
      await sleep(500)
    }
    await page.keyboard.type(solve(letters)[0].slice(0, 3), { delay: 30 })
    await sleep(300)
    await snap(page, `solo-${dname}`)
    await page.goto(base + adapter.hubPath, { waitUntil: 'networkidle' })
    await sleep(1500)
    await snap(page, `hub-${dname}`)
    await context.close()
  }
  return { shots }
}
