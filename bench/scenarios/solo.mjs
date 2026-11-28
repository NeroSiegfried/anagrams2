// Solo scenarios: cold load / time-to-playable, interaction latency, idle cost.
import { MOBILE, PROBE_SCRIPT, networkMeter, netDelta, throttleCpu, throttleNetwork, sleep, stats, round } from '../lib/browser.mjs'
import { solve } from '../lib/lexicon.mjs'

/**
 * Cold load of the solo page on an emulated mid-range phone (4× CPU, 80 ms RTT, 10/3 Mbps).
 * "Playable" = the rack tiles are rendered with letters (v1) / enabled (v2).
 */
export async function coldLoad({ browser, base, adapter, runs = 5, path }) {
  const samples = []
  for (let i = 0; i < runs; i++) {
    const context = await browser.newContext({ ...MOBILE })
    await context.addInitScript(PROBE_SCRIPT)
    const page = await context.newPage()
    await throttleCpu(page, 4)
    await throttleNetwork(page)
    const meter = await networkMeter(page)
    const t0 = Date.now()
    await page.goto(base + (path ?? adapter.soloPath), { waitUntil: 'commit' })
    await adapter.waitPlayable(page, 60000)
    const playableMs = Date.now() - t0
    const atPlayable = meter.snapshot()
    await sleep(1500) // let LCP/CLS settle
    const m = await page.evaluate(() => {
      const nav = performance.getEntriesByType('navigation')[0]
      const fcp = performance.getEntriesByName('first-contentful-paint')[0]
      const scripts = performance.getEntriesByType('resource').filter((r) => r.initiatorType === 'script')
      return {
        ttfb: nav.responseStart,
        domContentLoaded: nav.domContentLoadedEventEnd,
        load: nav.loadEventEnd,
        fcp: fcp ? fcp.startTime : null,
        lcp: window.__bench.lcp,
        cls: window.__bench.cls,
        jsBytes: scripts.reduce((s, r) => s + (r.transferSize || 0), 0),
        jsFiles: scripts.length,
        longTasks: window.__bench.longTasks,
        commits: window.__bench.commits,
      }
    })
    samples.push({ playableMs, requestsUntilPlayable: atPlayable.requests, bytesUntilPlayable: atPlayable.bytes, apiCalls: Object.keys(atPlayable.byUrl).filter((u) => u.startsWith('/api/')), ...m })
    await context.close()
  }
  const pick = (k) => stats(samples.map((s) => s[k]))
  return {
    profile: 'mobile: 390x844, 4x CPU, 80ms RTT, 10/3 Mbps',
    runs,
    timeToPlayableMs: pick('playableMs'),
    ttfbMs: pick('ttfb'),
    fcpMs: pick('fcp'),
    lcpMs: pick('lcp'),
    cls: stats(samples.map((s) => s.cls * 1000)).p50 / 1000,
    jsTransferKB: round(stats(samples.map((s) => s.jsBytes)).p50 / 1024),
    jsFiles: pick('jsFiles').p50,
    requestsUntilPlayable: pick('requestsUntilPlayable').p50,
    apiCallsBeforePlayable: samples[0].apiCalls,
    commitsDuringLoad: pick('commits').p50,
    longTasksDuringLoad: stats(samples.map((s) => s.longTasks.count)).p50,
    samples,
  }
}

/**
 * Plays part of a solo round on the emulated phone: taps letters and submits real words (from an independent
 * solver), a few invalid ones, then sits idle. Measures input→next-frame latency, React commits and
 * requests while playing and while idle.
 */
/** Runs `interactionRound` several times (fresh page each) and pools the samples for stable percentiles. */
export async function interaction(ctx) {
  const rounds = ctx.rounds ?? 3
  const runs = []
  for (let i = 0; i < rounds; i++) runs.push(await interactionRound(ctx))
  const pooled = runs.flatMap((r) => r.inputToNextFrameRaw)
  const sum = (k) => runs.reduce((s, r) => s + r[k], 0)
  return {
    profile: runs[0].profile,
    rounds,
    taps: sum('taps'),
    submits: sum('submits'),
    inputToNextFrameMs: stats(pooled),
    commitsPerAction: round(sum('commitsWhilePlaying') / Math.max(1, sum('taps') + sum('submits')), 2),
    scoreCorrect: runs.every((r) => r.scoreCorrect),
    idle: {
      seconds: runs.reduce((s, r) => s + r.idle.seconds, 0),
      commitsPerSecond: round(runs.reduce((s, r) => s + r.idle.commitsPerSecond, 0) / rounds, 2),
      longTasks: runs.reduce((s, r) => s + r.idle.longTasks, 0),
      requests: runs.reduce((s, r) => s + r.idle.requests, 0),
    },
    requestsWhilePlayingByUrl: runs.map((r) => r.requestsWhilePlayingByUrl),
    perRound: runs.map(({ inputToNextFrameRaw, ...r }) => r),
  }
}

async function interactionRound({ browser, base, adapter, path, words = 6, idleMs = 10000 }) {
  const context = await browser.newContext({ ...MOBILE })
  await context.addInitScript(PROBE_SCRIPT)
  const page = await context.newPage()
  await page.goto(base + (path ?? adapter.soloPath), { waitUntil: 'load' })
  await adapter.waitPlayable(page, 60000)
  await sleep(500)
  await throttleCpu(page, 4)
  const meter = await networkMeter(page)

  const letters = await adapter.rackLetters(page)
  const answers = solve(letters)
  const picks = [...answers.filter((w) => w.length >= 5).slice(0, 2), ...answers.filter((w) => w.length <= 4).slice(0, words - 2)].slice(0, words)
  // Invalid attempts must be spellable from the rack (v1 disables Submit for an empty entry): non-word arrangements.
  const answerSet = new Set(answers)
  const invalid = []
  for (let i = 0; i < letters.length && invalid.length < 2; i++) {
    const w = [letters[i], letters[(i + 2) % letters.length], letters[(i + 1) % letters.length]].join('')
    if (!answerSet.has(w) && !invalid.includes(w)) invalid.push(w)
  }

  await page.evaluate(() => {
    window.__bench.commits = 0
    window.__bench.lat = []
  })
  const netStart = meter.snapshot()
  const t0 = Date.now()
  let taps = 0
  let submits = 0
  const expectedScore = picks.reduce((s, w) => s + scoreOf(w.length), 0)
  for (const w of [...picks, ...invalid]) {
    let tapped = 0
    for (const ch of w) {
      if (await adapter.tapLetter(page, ch)) tapped++
      await sleep(120)
    }
    taps += tapped
    if (!tapped) continue
    await adapter.submit(page)
    submits++
    await sleep(700)
  }
  const activeMs = Date.now() - t0
  const active = await page.evaluate(() => ({ commits: window.__bench.commits, lat: window.__bench.lat.slice() }))
  const netActive = netDelta(netStart, meter.snapshot())
  const score = await adapter.readScore(page).catch(() => null)

  await page.evaluate(() => {
    window.__bench.commits = 0
    window.__bench.longTasks = { count: 0, total: 0 }
  })
  const idleStart = meter.snapshot()
  await sleep(idleMs)
  const idle = await page.evaluate(() => ({ commits: window.__bench.commits, longTasks: window.__bench.longTasks }))
  const netIdle = netDelta(idleStart, meter.snapshot())
  await context.close()

  return {
    profile: 'mobile: 390x844, 4x CPU',
    letters: letters.join(''),
    wordsSubmitted: picks,
    invalidSubmitted: invalid,
    taps,
    submits,
    inputToNextFrameMs: stats(active.lat),
    inputToNextFrameRaw: active.lat,
    commitsWhilePlaying: active.commits,
    commitsPerAction: round(active.commits / Math.max(1, taps + submits), 2),
    requestsWhilePlaying: netActive.requests,
    requestsWhilePlayingByUrl: netActive.byUrl,
    scoreShown: score,
    scoreExpected: expectedScore,
    scoreCorrect: score === expectedScore,
    activeSeconds: round(activeMs / 1000),
    idle: {
      seconds: idleMs / 1000,
      commitsPerSecond: round(idle.commits / (idleMs / 1000), 2),
      longTasks: idle.longTasks.count,
      requests: netIdle.requests,
      bytes: netIdle.bytes,
    },
  }
}

function scoreOf(len) {
  if (len === 3) return 100
  if (len === 4) return 300
  if (len === 5) return 1200
  if (len === 6) return 2000
  return 2000 + 400 * (len - 6)
}
