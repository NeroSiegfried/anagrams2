// Shared browser helpers for the benchmark scenarios.
import { chromium } from 'playwright'

export const MOBILE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
export const DESKTOP = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }

export async function launch() {
  return chromium.launch({ channel: 'chrome', headless: true })
}

/**
 * In-page probes, installed before any app script runs:
 *  - __bench.commits: React commits, counted through a stub React DevTools hook (works in production builds)
 *  - __bench.lat: input → DOM mutation → next frame latencies (ms) for pointerdown/keydown
 *  - __bench.cls: cumulative layout shift; __bench.lcp: largest contentful paint
 *  - __bench.longTasks: count and total duration of long tasks
 */
export const PROBE_SCRIPT = () => {
  const b = (window.__bench = { commits: 0, lat: [], cls: 0, lcp: 0, longTasks: { count: 0, total: 0 } })
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true,
    isDisabled: false,
    renderers: new Map(),
    inject() {
      return 1
    },
    onCommitFiberRoot() {
      b.commits++
    },
    onCommitFiberUnmount() {},
    onPostCommitFiberRoot() {},
    onScheduleFiberRoot() {},
    checkDCE() {},
  }
  let pending = null
  const start = (e) => {
    pending = e.timeStamp
  }
  addEventListener('pointerdown', start, true)
  addEventListener('keydown', start, true)
  const startObserver = () => {
    new MutationObserver(() => {
      if (pending === null) return
      const t0 = pending
      pending = null
      requestAnimationFrame(() => b.lat.push(performance.now() - t0))
    }).observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true })
  }
  if (document.documentElement) startObserver()
  else addEventListener('DOMContentLoaded', startObserver)
  try {
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) if (!e.hadRecentInput) b.cls += e.value
    }).observe({ type: 'layout-shift', buffered: true })
    new PerformanceObserver((l) => {
      const es = l.getEntries()
      b.lcp = es[es.length - 1].startTime
    }).observe({ type: 'largest-contentful-paint', buffered: true })
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) {
        b.longTasks.count++
        b.longTasks.total += e.duration
      }
    }).observe({ type: 'longtask', buffered: true })
  } catch {}
}

/**
 * Counts requests and received bytes through CDP, including long-lived streams (SSE): bytes of a request still
 * in flight are its streamed body so far; finished requests count their total encoded size (headers + body).
 */
export async function networkMeter(page) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Network.enable')
  let reqs = new Map() // requestId → { path, streamed, total }
  cdp.on('Network.requestWillBeSent', (e) => {
    let path = e.request.url
    try {
      path = new URL(e.request.url).pathname
    } catch {}
    reqs.set(e.requestId, { path, streamed: 0, total: null })
  })
  cdp.on('Network.dataReceived', (e) => {
    const r = reqs.get(e.requestId)
    if (r) r.streamed += e.encodedDataLength || e.dataLength || 0
  })
  cdp.on('Network.loadingFinished', (e) => {
    const r = reqs.get(e.requestId)
    if (r) r.total = e.encodedDataLength || r.streamed
  })
  return {
    snapshot: () => {
      const byUrl = {}
      let bytes = 0
      for (const r of reqs.values()) {
        byUrl[r.path] = (byUrl[r.path] || 0) + 1
        bytes += r.total ?? r.streamed
      }
      return { requests: reqs.size, bytes, byUrl }
    },
    reset: () => {
      reqs = new Map()
    },
    cdp,
  }
}

/** Difference between two networkMeter snapshots (works across long-lived streams). */
export function netDelta(a, b) {
  const byUrl = {}
  for (const [k, v] of Object.entries(b.byUrl)) {
    const d = v - (a.byUrl[k] || 0)
    if (d) byUrl[k] = d
  }
  return { requests: b.requests - a.requests, bytes: b.bytes - a.bytes, byUrl }
}

/** Mobile-ish network: 80 ms RTT, 10 Mbps down, 3 Mbps up. */
export async function throttleNetwork(page, { latency = 80, downMbps = 10, upMbps = 3 } = {}) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Network.enable')
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency,
    downloadThroughput: (downMbps * 1024 * 1024) / 8,
    uploadThroughput: (upMbps * 1024 * 1024) / 8,
  })
  return cdp
}

export async function throttleCpu(page, rate = 4) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate })
  return cdp
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

export function stats(values) {
  const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b)
  if (!v.length) return { n: 0 }
  const q = (p) => v[Math.min(v.length - 1, Math.floor(p * v.length))]
  const mean = v.reduce((s, x) => s + x, 0) / v.length
  return { n: v.length, min: round(v[0]), p50: round(q(0.5)), p95: round(q(0.95)), max: round(v[v.length - 1]), mean: round(mean) }
}

export const round = (x, d = 1) => Math.round(x * 10 ** d) / 10 ** d

export function median(values) {
  return stats(values).p50
}
