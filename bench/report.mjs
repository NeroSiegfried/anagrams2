// Builds the v1-vs-v2 comparison from bench/results/{v1,v2}.json (+ build route tables).
//   node bench/report.mjs [--v1 bench/results/v1.json] [--v2 bench/results/v2.json] [--md out.md] [--json out.json]
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'

const args = process.argv.slice(2)
const opt = (n, d) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : d)
const v1 = JSON.parse(readFileSync(resolve(opt('v1', 'bench/results/v1.json')), 'utf8'))
const v2 = JSON.parse(readFileSync(resolve(opt('v2', 'bench/results/v2.json')), 'utf8'))

function routes(file) {
  if (!existsSync(file)) return {}
  const out = {}
  const toKB = (n, u) => (u === 'MB' ? n * 1024 : u === 'kB' ? n : n / 1024)
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /[├└┌]\s+[○ƒλ●]\s+(\S+)\s+([\d.]+)\s+(B|kB|MB)\s+([\d.]+)\s+(B|kB|MB)/.exec(line)
    if (m) out[m[1]] = { size: toKB(Number(m[2]), m[3]), firstLoad: toKB(Number(m[4]), m[5]) }
    const s = /First Load JS shared by all\s+([\d.]+)\s+(kB|MB)/.exec(line)
    if (s) out.__shared = toKB(Number(s[1]), s[2])
  }
  return out
}
const r1 = routes(resolve('bench/results/v1-build-routes.txt'))
const r2 = routes(resolve('bench/results/v2-build-routes.txt'))

const rows = []
const add = (area, metric, a, b, better = 'lower', unit = '', note = '') => {
  if (a === undefined && b === undefined) return
  let change = ''
  if (typeof a === 'number' && typeof b === 'number' && a !== 0 && b === 0 && better === 'lower') {
    change = 'eliminated'
  } else if (typeof a === 'number' && typeof b === 'number' && a !== 0) {
    const pct = ((b - a) / Math.abs(a)) * 100
    const improved = better === 'lower' ? b < a : b > a
    const factor = better === 'lower' ? a / Math.max(b, 1e-9) : b / Math.max(a, 1e-9)
    change = `${pct > 0 ? '+' : ''}${pct.toFixed(0)}%${improved && factor >= 2 ? ` (${factor >= 10 ? Math.round(factor) : factor.toFixed(1)}× ${better === 'lower' ? 'less' : 'more'})` : ''}`
  } else if (typeof a === 'number' && a === 0 && typeof b === 'number') change = b === 0 ? 'same' : `+${b}`
  rows.push({ area, metric, v1: fmt(a, unit), v2: fmt(b, unit), change, note })
}
const fmt = (x, unit) => (x === undefined || x === null ? '—' : typeof x === 'number' ? `${Number.isInteger(x) ? x : x.toFixed(x < 10 ? 2 : 1)}${unit}` : String(x))
const g = (o, path) => path.split('.').reduce((x, k) => (x == null ? undefined : x[k]), o)

// Bundle
for (const route of ['/', '/play', '/play/multiplayer']) add('Bundle', `First Load JS ${route}`, r1[route]?.firstLoad, r2[route]?.firstLoad, 'lower', ' kB')
add('Bundle', 'Room page First Load JS', r1['/play/multiplayer/[gameId]/lobby']?.firstLoad, r2['/play/multiplayer/[code]']?.firstLoad, 'lower', ' kB', 'v1: lobby page')
add('Bundle', 'Shared JS (all pages)', r1.__shared, r2.__shared, 'lower', ' kB')

// Solo load
add('Solo load (phone)', 'Time to playable (p50)', g(v1, 'coldLoad.timeToPlayableMs.p50'), g(v2, 'coldLoad.timeToPlayableMs.p50'), 'lower', ' ms')
add('Solo load (phone)', 'First contentful paint (p50)', g(v1, 'coldLoad.fcpMs.p50'), g(v2, 'coldLoad.fcpMs.p50'), 'lower', ' ms')
add('Solo load (phone)', 'JS transferred', g(v1, 'coldLoad.jsTransferKB'), g(v2, 'coldLoad.jsTransferKB'), 'lower', ' KB')
add('Solo load (phone)', 'API round trips before playable', g(v1, 'coldLoad.apiCallsBeforePlayable')?.length, g(v2, 'coldLoad.apiCallsBeforePlayable')?.length, 'lower')
add('Solo load (phone)', 'Layout shift (CLS)', g(v1, 'coldLoad.cls'), g(v2, 'coldLoad.cls'), 'lower')

// Puzzle API
add('Puzzle generation', 'Latency p50 (DB on localhost)', g(v1, 'puzzleApi.dbRtt0ms.latencyMs.p50'), g(v2, 'puzzleApi.dbRtt0ms.latencyMs.p50'), 'lower', ' ms')
add('Puzzle generation', 'Latency p95 (DB on localhost)', g(v1, 'puzzleApi.dbRtt0ms.latencyMs.p95'), g(v2, 'puzzleApi.dbRtt0ms.latencyMs.p95'), 'lower', ' ms')
add('Puzzle generation', 'Latency p50 (20 ms DB round trip)', g(v1, 'puzzleApi.dbRtt20ms.latencyMs.p50'), g(v2, 'puzzleApi.dbRtt0ms.latencyMs.p50'), 'lower', ' ms', 'v2 does not use the DB')
add('Puzzle generation', 'HTTP requests per puzzle', g(v1, 'puzzleApi.dbRtt0ms.httpRequestsPerPuzzle'), g(v2, 'puzzleApi.dbRtt0ms.httpRequestsPerPuzzle'), 'lower')
add('Puzzle generation', 'DB statements per puzzle', g(v1, 'puzzleApi.dbRtt0ms.dbStatementsPerPuzzle'), g(v2, 'puzzleApi.dbRtt0ms.dbStatementsPerPuzzle'), 'lower')
add('Puzzle generation', 'Cache-Control', g(v1, 'puzzleApi.cacheControl') ?? 'none', g(v2, 'puzzleApi.cacheControl') ?? 'none')

// Interaction
add('Playing (phone, 4× CPU)', 'Input → next frame p50', g(v1, 'interaction.inputToNextFrameMs.p50'), g(v2, 'interaction.inputToNextFrameMs.p50'), 'lower', ' ms')
add('Playing (phone, 4× CPU)', 'Input → next frame p95', g(v1, 'interaction.inputToNextFrameMs.p95'), g(v2, 'interaction.inputToNextFrameMs.p95'), 'lower', ' ms')
add('Playing (phone, 4× CPU)', 'React commits per action', g(v1, 'interaction.commitsPerAction'), g(v2, 'interaction.commitsPerAction'), 'lower')
add('Playing (phone, 4× CPU)', 'React commits/s while idle in a round', g(v1, 'interaction.idle.commitsPerSecond'), g(v2, 'interaction.idle.commitsPerSecond'), 'lower')
add('Playing (phone, 4× CPU)', 'Score shown = expected', g(v1, 'interaction.scoreCorrect'), g(v2, 'interaction.scoreCorrect'))

// Multiplayer
add('Multiplayer (2 players)', "Host scores → guest's screen p50", g(v1, 'multiplayer.propagation.hostSubmitToGuestScreenMs.p50'), g(v2, 'multiplayer.propagation.hostSubmitToGuestScreenMs.p50'), 'lower', ' ms')
add('Multiplayer (2 players)', "Host scores → guest's screen p95", g(v1, 'multiplayer.propagation.hostSubmitToGuestScreenMs.p95'), g(v2, 'multiplayer.propagation.hostSubmitToGuestScreenMs.p95'), 'lower', ' ms')
add('Multiplayer (2 players)', 'Lobby: requests/min per client', g(v1, 'multiplayer.lobby.guest.requestsPerMin'), g(v2, 'multiplayer.lobby.guest.requestsPerMin'), 'lower')
add('Multiplayer (2 players)', 'Lobby: KB/min per client', g(v1, 'multiplayer.lobby.guest.kbPerMin'), g(v2, 'multiplayer.lobby.guest.kbPerMin'), 'lower')
add('Multiplayer (2 players)', 'Lobby: DB statements/min', g(v1, 'multiplayer.lobby.dbStatementsPerMin'), g(v2, 'multiplayer.lobby.dbStatementsPerMin'), 'lower')
add('Multiplayer (2 players)', 'Round (idle): requests/min per client', g(v1, 'multiplayer.inRoundIdle.guest.requestsPerMin'), g(v2, 'multiplayer.inRoundIdle.guest.requestsPerMin'), 'lower')
add('Multiplayer (2 players)', 'Round (idle): KB/min per client', g(v1, 'multiplayer.inRoundIdle.guest.kbPerMin'), g(v2, 'multiplayer.inRoundIdle.guest.kbPerMin'), 'lower')
add('Multiplayer (2 players)', 'Round (idle): DB statements/min', g(v1, 'multiplayer.inRoundIdle.dbStatementsPerMin'), g(v2, 'multiplayer.inRoundIdle.dbStatementsPerMin'), 'lower')
add('Multiplayer (2 players)', 'Round (playing): DB statements/min', g(v1, 'multiplayer.propagation.dbStatementsPerMinWhilePlaying'), g(v2, 'multiplayer.propagation.dbStatementsPerMinWhilePlaying'), 'lower')

// Integrity
const iv1 = g(v1, 'integrity.results') || []
const iv2 = g(v2, 'integrity.results') || []
for (const t of iv1) {
  const o = iv2.find((x) => x.test === t.test)
  rows.push({ area: 'Integrity', metric: t.test, v1: t.vulnerable ? 'exploitable' : 'blocked', v2: o ? (o.vulnerable ? 'exploitable' : 'blocked') : '—', change: '', note: o ? o.detail : '' })
}

// Quality
for (const path of ['/', '/play']) {
  for (const [k, label, better] of [
    ['performance', 'Lighthouse performance', 'higher'],
    ['accessibility', 'Lighthouse accessibility', 'higher'],
    ['lcpMs', 'Lighthouse LCP', 'lower'],
    ['tbtMs', 'Lighthouse TBT', 'lower'],
  ])
    add(`Lighthouse ${path}`, label, g(v1, `lighthouse.${path}.${k}`), g(v2, `lighthouse.${path}.${k}`), better, k.endsWith('Ms') ? ' ms' : '')
}
add('Accessibility (axe)', 'Rule violations (4 pages)', g(v1, 'axe.totalViolations'), g(v2, 'axe.totalViolations'), 'lower')
add('Accessibility (axe)', 'Affected elements (4 pages)', g(v1, 'axe.totalNodes'), g(v2, 'axe.totalNodes'), 'lower')
const fl = (v, i) => g(v, 'flows.flows')?.[i]
add('UX flows (phone)', 'Actions: landing → solo round', fl(v1, 0)?.actions, fl(v2, 0)?.actions, 'lower')
add('UX flows (phone)', 'Actions: create private room + copy invite', fl(v1, 1)?.actions, fl(v2, 1)?.actions, 'lower', '', 'v1 includes a mandatory 4-field sign-up')
add('UX flows (phone)', "Actions: friend joins from the invite", fl(v1, 2)?.actions, fl(v2, 2)?.actions, 'lower', '', 'v1: sign-up + paste a 36-char code')
add('UX flows (phone)', 'Keyboard-only word submission works', fl(v1, 3)?.worked, fl(v2, 3)?.worked)
add('UX flows (phone)', 'Rack tiles reachable with Tab', fl(v1, 4)?.rackTilesReachable, fl(v2, 4)?.rackTilesReachable)

const md = [
  '| Area | Metric | v1 | v2 | Change | Note |',
  '|---|---|---|---|---|---|',
  ...rows.map((r) => `| ${r.area} | ${r.metric} | ${r.v1} | ${r.v2} | ${r.change} | ${r.note} |`),
].join('\n')
const mdOut = opt('md')
if (mdOut) writeFileSync(mdOut, md + '\n')
const jsonOut = opt('json')
if (jsonOut) writeFileSync(jsonOut, JSON.stringify({ rows, v1, v2, routes: { v1: r1, v2: r2 } }, null, 2))
console.log(md)
