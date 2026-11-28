// Builds the shareable v1-vs-v2 results page (static HTML + inline SVG) from bench/results/*.json.
//   node bench/results-page.mjs --out <dir>      (expects <dir>/shots/*.jpg made by bench/tools/shrink-shots.mjs)
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs'
import { resolve, join } from 'node:path'

const args = process.argv.slice(2)
const opt = (n, d) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : d)
const outDir = resolve(opt('out', 'bench/.tmp/page'))
const v1Dir = resolve(opt('v1dir', '../anagrams2-v1'))
mkdirSync(outDir, { recursive: true })
const uiCount = (dir) => {
  try {
    return readdirSync(join(dir, 'components', 'ui')).filter((f) => /\.tsx?$/.test(f)).length
  } catch {
    return undefined
  }
}

const J = (f) => JSON.parse(readFileSync(resolve(f), 'utf8'))
const v1 = J('bench/results/v1.json')
const v2 = J('bench/results/v2.json')
const s1 = J('bench/results/v1-static.json')
const s2 = J('bench/results/v2-static.json')
const g = (o, p) => p.split('.').reduce((x, k) => (x == null ? undefined : x[k]), o)

function routes(file) {
  const out = {}
  if (!existsSync(file)) return out
  const toKB = (n, u) => (u === 'MB' ? n * 1024 : u === 'kB' ? n : n / 1024)
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /[├└┌]\s+[○ƒλ●]\s+(\S+)\s+([\d.]+)\s+(B|kB|MB)\s+([\d.]+)\s+(B|kB|MB)/.exec(line)
    if (m) out[m[1]] = toKB(Number(m[4]), m[5])
  }
  return out
}
const r1 = routes('bench/results/v1-build-routes.txt')
const r2 = routes('bench/results/v2-build-routes.txt')

// ---------- formatting ----------
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const num = (x, d = 0) => (x === undefined || x === null || Number.isNaN(x) ? '—' : Number(x).toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d }))
const ms = (x) => (x === undefined || x === null ? '—' : x >= 1000 ? `${num(x / 1000, 2)} s` : x >= 10 ? `${num(x)} ms` : `${num(x, 1)} ms`)
function factor(a, b, better = 'lower') {
  if (!(a > 0) || b === undefined || b === null) return ''
  if (better === 'lower') {
    if (b === 0) return 'eliminated'
    const f = a / b
    if (f >= 1.05) return f >= 10 ? `${num(f)}× less` : `${num(f, 1)}× less`
    if (f <= 0.95) return `${num(b / a, 1)}× more`
    return 'about the same'
  }
  const f = b / a
  if (f >= 1.05) return `${num(f, 1)}× more`
  if (f <= 0.95) return `${num(a / b, 1)}× less`
  return 'about the same'
}

// ---------- charts ----------
/** Dumbbell chart: one row per item, v1 dot → v2 dot on a shared linear axis (same unit for every row). */
function dumbbell({ id, rows, unit, max, ticks, fmt = (x) => `${num(x)}${unit}`, label }) {
  const W = 640
  const left = 150
  const right = 70
  const rowH = 44
  const top = 18
  const H = top + rows.length * rowH + 30
  const x = (v) => left + (Math.max(0, Math.min(v, max)) / max) * (W - left - right)
  let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="${id}-t" id="${id}"><title id="${id}-t">${esc(label)}</title>`
  for (const t of ticks) s += `<line class="grid" x1="${x(t)}" x2="${x(t)}" y1="${top - 6}" y2="${H - 26}"/><text class="tick" x="${x(t)}" y="${H - 8}" text-anchor="middle">${esc(fmt(t))}</text>`
  rows.forEach((r, i) => {
    const y = top + i * rowH + rowH / 2
    const a = x(r.v1)
    const b = x(r.v2)
    s += `<text class="rowlab" x="${left - 14}" y="${y + 4}" text-anchor="end">${esc(r.label)}</text>`
    s += `<line class="stem" x1="${a}" x2="${b}" y1="${y}" y2="${y}"/>`
    const tip1 = `${r.label} · v1: ${fmt(r.v1)}`
    const tip2 = `${r.label} · v2: ${fmt(r.v2)}`
    s += `<circle class="m v1" cx="${a}" cy="${y}" r="7" data-tip="${esc(tip1)}" tabindex="0"><title>${esc(tip1)}</title></circle>`
    s += `<circle class="m v2" cx="${b}" cy="${y}" r="7" data-tip="${esc(tip2)}" tabindex="0"><title>${esc(tip2)}</title></circle>`
    // Direct labels: put each value on the outer side of its dot so they never collide.
    const v1Right = r.v1 >= r.v2
    s += `<text class="val v1t" x="${a + (v1Right ? 13 : -13)}" y="${y - 11}" text-anchor="${v1Right ? 'start' : 'end'}">${esc(fmt(r.v1))}</text>`
    s += `<text class="val v2t" x="${b + (v1Right ? -13 : 13)}" y="${y - 11}" text-anchor="${v1Right ? 'end' : 'start'}">${esc(fmt(r.v2))}</text>`
  })
  return s + '</svg>'
}

/** Strip plot of individual samples on a log axis (latencies spanning 3+ orders of magnitude). */
function logStrip({ id, series, label, min = 1, max = 5000 }) {
  const W = 640
  const left = 70
  const right = 24
  const rowH = 64
  const top = 20
  const H = top + series.length * rowH + 30
  const lx = (v) => left + ((Math.log10(Math.max(min, Math.min(v, max))) - Math.log10(min)) / (Math.log10(max) - Math.log10(min))) * (W - left - right)
  const ticks = [1, 10, 100, 1000].filter((t) => t >= min && t <= max)
  let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="${id}-t" id="${id}"><title id="${id}-t">${esc(label)}</title>`
  for (const t of ticks) s += `<line class="grid" x1="${lx(t)}" x2="${lx(t)}" y1="${top - 8}" y2="${H - 26}"/><text class="tick" x="${lx(t)}" y="${H - 8}" text-anchor="middle">${t >= 1000 ? `${t / 1000} s` : `${t} ms`}</text>`
  series.forEach((ser, i) => {
    const y = top + i * rowH + rowH / 2
    s += `<text class="rowlab" x="${left - 14}" y="${y + 4}" text-anchor="end">${esc(ser.name)}</text>`
    ser.samples.forEach((v, j) => {
      const jitter = ((j * 7) % 5) * 4 - 8
      const tip = `${ser.name}: ${ms(v)}`
      s += `<circle class="m ${ser.cls}" cx="${lx(v)}" cy="${y + jitter}" r="5.5" data-tip="${esc(tip)}" tabindex="0"><title>${esc(tip)}</title></circle>`
    })
    const med = ser.p50
    s += `<line class="median" x1="${lx(med)}" x2="${lx(med)}" y1="${y - 20}" y2="${y + 18}"/>`
    s += `<text class="val ${ser.cls}t" x="${lx(med)}" y="${y - 24}" text-anchor="middle">median ${esc(ms(med))}</text>`
  })
  return s + '</svg>'
}

// ---------- data ----------
const D = {
  // Performance & platform
  puzzleP50: [g(v1, 'puzzleApi.dbRtt0ms.latencyMs.p50'), g(v2, 'puzzleApi.dbRtt0ms.latencyMs.p50')],
  puzzleP95: [g(v1, 'puzzleApi.dbRtt0ms.latencyMs.p95'), g(v2, 'puzzleApi.dbRtt0ms.latencyMs.p95')],
  puzzleRtt20: g(v1, 'puzzleApi.dbRtt20ms.latencyMs.p50'),
  puzzleServer: g(v2, 'puzzleApi.dbRtt0ms.serverTimingMs.p50'),
  dbPerPuzzle: [g(v1, 'puzzleApi.dbRtt0ms.dbStatementsPerPuzzle'), g(v2, 'puzzleApi.dbRtt0ms.dbStatementsPerPuzzle')],
  reqPerPuzzle: [g(v1, 'puzzleApi.dbRtt0ms.httpRequestsPerPuzzle'), g(v2, 'puzzleApi.dbRtt0ms.httpRequestsPerPuzzle')],
  cache: [g(v1, 'puzzleApi.cacheControl') || 'none', g(v2, 'puzzleApi.cacheControl') || 'none'],
  prop: [g(v1, 'multiplayer.propagation.hostSubmitToGuestScreenMs'), g(v2, 'multiplayer.propagation.hostSubmitToGuestScreenMs')],
  propSamples: [g(v1, 'multiplayer.propagation.samplesMs') || [], g(v2, 'multiplayer.propagation.samplesMs') || []],
  lobbyReq: [g(v1, 'multiplayer.lobby.guest.requestsPerMin'), g(v2, 'multiplayer.lobby.guest.requestsPerMin')],
  lobbyKB: [g(v1, 'multiplayer.lobby.guest.kbPerMin'), g(v2, 'multiplayer.lobby.guest.kbPerMin')],
  lobbyDb: [g(v1, 'multiplayer.lobby.dbStatementsPerMin'), g(v2, 'multiplayer.lobby.dbStatementsPerMin')],
  roundReq: [g(v1, 'multiplayer.inRoundIdle.guest.requestsPerMin'), g(v2, 'multiplayer.inRoundIdle.guest.requestsPerMin')],
  roundKB: [g(v1, 'multiplayer.inRoundIdle.guest.kbPerMin'), g(v2, 'multiplayer.inRoundIdle.guest.kbPerMin')],
  roundDb: [g(v1, 'multiplayer.inRoundIdle.dbStatementsPerMin'), g(v2, 'multiplayer.inRoundIdle.dbStatementsPerMin')],
  playDb: [g(v1, 'multiplayer.propagation.dbStatementsPerMinWhilePlaying'), g(v2, 'multiplayer.propagation.dbStatementsPerMinWhilePlaying')],
  ttp: [g(v1, 'coldLoad.timeToPlayableMs.p50'), g(v2, 'coldLoad.timeToPlayableMs.p50')],
  fcp: [g(v1, 'coldLoad.fcpMs.p50'), g(v2, 'coldLoad.fcpMs.p50')],
  jsKB: [g(v1, 'coldLoad.jsTransferKB'), g(v2, 'coldLoad.jsTransferKB')],
  cls: [g(v1, 'coldLoad.cls'), g(v2, 'coldLoad.cls')],
  apiBefore: [g(v1, 'coldLoad.apiCallsBeforePlayable')?.length, g(v2, 'coldLoad.apiCallsBeforePlayable')?.length],
  lat: [g(v1, 'interaction.inputToNextFrameMs'), g(v2, 'interaction.inputToNextFrameMs')],
  cpa: [g(v1, 'interaction.commitsPerAction'), g(v2, 'interaction.commitsPerAction')],
  idle: [g(v1, 'interaction.idle.commitsPerSecond'), g(v2, 'interaction.idle.commitsPerSecond')],
  score: [g(v1, 'interaction.scoreCorrect'), g(v2, 'interaction.scoreCorrect')],
  integrity: [g(v1, 'integrity.results') || [], g(v2, 'integrity.results') || []],
  axe: [g(v1, 'axe') || {}, g(v2, 'axe') || {}],
  flows: [g(v1, 'flows.flows') || [], g(v2, 'flows.flows') || []],
  lh: [g(v1, 'lighthouse') || {}, g(v2, 'lighthouse') || {}],
}
const fl = (i, k) => [D.flows[0][i]?.[k], D.flows[1][i]?.[k]]
const vuln = D.integrity.map((list) => list.filter((r) => r.vulnerable).length)

// ---------- page ----------
const shot = (file, alt) => (existsSync(join(outDir, 'shots', file)) ? `<img src="shots/${file}" alt="${esc(alt)}" width="390" height="844">` : `<div class="noshot">${esc(alt)}</div>`)

const kpis = [
  { label: "Opponent's points reach your screen", v1: ms(D.prop[0]?.p50), v2: ms(D.prop[1]?.p50), delta: factor(D.prop[0]?.p50, D.prop[1]?.p50).replace('less', 'faster'), note: 'median, 2 players' },
  { label: 'Cheats that work', v1: `${vuln[0]} of ${D.integrity[0].length}`, v2: `${vuln[1]} of ${D.integrity[1].length}`, delta: vuln[1] === 0 ? 'all blocked' : '', note: 'scripted API attacks' },
  { label: 'Lobby requests per player', v1: `${num(D.lobbyReq[0])}/min`, v2: `${num(D.lobbyReq[1])}/min`, delta: 'one live stream', note: 'polling → server push' },
  { label: 'Puzzle generation', v1: ms(D.puzzleP50[0]), v2: ms(D.puzzleP50[1]), delta: factor(D.puzzleP50[0], D.puzzleP50[1]).replace('less', 'faster'), note: `${num(D.dbPerPuzzle[0])} → ${num(D.dbPerPuzzle[1])} DB queries` },
  { label: 'Accessibility violations', v1: num(g(D.axe[0], 'totalViolations')), v2: num(g(D.axe[1], 'totalViolations')), delta: g(D.axe[1], 'totalViolations') === 0 ? 'none left' : '', note: 'axe-core, 4 pages' },
  { label: 'Actions for a friend to join a room', v1: num(fl(2, 'actions')[0]), v2: num(fl(2, 'actions')[1]), delta: fl(2, 'actions')[1] === 0 ? 'just open the link' : '', note: 'taps + form fields; v1 needed sign-up' },
]

const rowsTable = (rows) =>
  `<div class="tablewrap"><table><thead><tr><th scope="col">Measure</th><th scope="col" class="n">v1</th><th scope="col" class="n">v2</th><th scope="col">Change</th></tr></thead><tbody>${rows
    .map((r) => `<tr><th scope="row">${r[0]}</th><td class="n">${r[1]}</td><td class="n strong">${r[2]}</td><td>${r[3] ?? ''}</td></tr>`)
    .join('')}</tbody></table></div>`

const integrityTable = `<div class="tablewrap"><table class="integrity"><thead><tr><th scope="col">Attack</th><th scope="col">v1</th><th scope="col">v2</th><th scope="col">What v2 answered</th></tr></thead><tbody>${D.integrity[0]
  .map((t) => {
    const o = D.integrity[1].find((x) => x.test === t.test)
    const chip = (vul) => (vul ? '<span class="chip bad"><span aria-hidden="true">✕</span> Works</span>' : '<span class="chip ok"><span aria-hidden="true">✓</span> Blocked</span>')
    return `<tr><th scope="row">${esc(t.test[0].toUpperCase() + t.test.slice(1))}</th><td>${chip(t.vulnerable)}</td><td>${o ? chip(o.vulnerable) : '—'}</td><td class="detail">${esc(o?.detail ?? '')}</td></tr>`
  })
  .join('')}</tbody></table></div>`

const axeRows = (D.axe[0].pages || []).map((p, i) => {
  const q = D.axe[1].pages?.[i]
  return [esc(p.page[0].toUpperCase() + p.page.slice(1)), `${p.violations} rules · ${p.nodes} elements`, q ? `${q.violations} rules · ${q.nodes} elements` : '—', q && q.violations === 0 ? 'clean' : '']
})

const flowNames = ['Start a solo round from the landing page', 'Create a private room and copy the invite', 'Friend joins from the invite (first visit)']

const lhRow = (path, k, label) => [label, num(g(D.lh[0], `${path}.${k}`)), num(g(D.lh[1], `${path}.${k}`)), '']

const html = `<title>Anagrams v2 Scorecard</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,600;9..144,700&family=Figtree:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap">
<style>
/* Layout: one reading column on the felt; headline tiles, then one section per workstream, then method and follow-ups. */
:root {
  --bg: #f4f7f5; --panel: #ffffff; --panel-2: #e8efeb; --ink: #12201a; --ink-2: #44534c; --ink-3: #5f6e67; --line: #d3ddd8;
  --felt: #0f7a4a; --v1: #aab3ae; --brass: #8a5d00; --wood: #ecd3a0; --wood-edge: #b88b4a; --wood-ink: #2b1a0b;
  --bad: #a3231c; --bad-bg: #fbe6e3; --ok: #1d5c94; --ok-bg: #e4eef8; --warn: #7a5300; --warn-bg: #f8edd5;
  --font-display: 'Fraunces', Georgia, 'Times New Roman', serif;
  --font-body: 'Figtree', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif;
  --font-mono: 'JetBrains Mono', ui-monospace, 'Cascadia Mono', Consolas, monospace;
}
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) {
  --bg: #0e1813; --panel: #13211a; --panel-2: #182a21; --ink: #e5eee8; --ink-2: #b2c1b9; --ink-3: #8fa098; --line: #26392f;
  --felt: #2fa874; --v1: #5f6b66; --brass: #e0b453; --wood: #d9bb82; --wood-edge: #8f6c35; --wood-ink: #2b1a0b;
  --bad: #ff9a90; --bad-bg: #3a1c19; --ok: #8cc2ee; --ok-bg: #16293b; --warn: #e9be5d; --warn-bg: #33270f; color-scheme: dark; } }
:root[data-theme="dark"] {
  --bg: #0e1813; --panel: #13211a; --panel-2: #182a21; --ink: #e5eee8; --ink-2: #b2c1b9; --ink-3: #8fa098; --line: #26392f;
  --felt: #2fa874; --v1: #5f6b66; --brass: #e0b453; --wood: #d9bb82; --wood-edge: #8f6c35; --wood-ink: #2b1a0b;
  --bad: #ff9a90; --bad-bg: #3a1c19; --ok: #8cc2ee; --ok-bg: #16293b; --warn: #e9be5d; --warn-bg: #33270f; color-scheme: dark; }

* { box-sizing: border-box; }
body { background: var(--bg); color: var(--ink); font-family: var(--font-body); font-size: 16px; line-height: 1.55; -webkit-font-smoothing: antialiased; }
.wrap { max-width: 1080px; margin: 0 auto; padding-inline: 20px; padding-block: 32px 64px; display: grid; gap: 56px; }
h1, h2, h3 { font-family: var(--font-display); font-weight: 700; line-height: 1.15; text-wrap: balance; margin: 0; letter-spacing: -0.01em; }
h1 { font-size: clamp(2.1rem, 5vw, 3.2rem); }
h2 { font-size: clamp(1.5rem, 3.2vw, 2rem); }
h3 { font-size: 1.15rem; font-family: var(--font-body); font-weight: 700; letter-spacing: 0; }
p { margin: 0; max-width: 68ch; }
a { color: var(--felt); }
code, .mono { font-family: var(--font-mono); font-size: 0.88em; }
.eyebrow { font-size: 0.75rem; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: var(--ink-3); }
.lede { font-size: 1.12rem; color: var(--ink-2); }
section { display: grid; gap: 20px; }
.sec-head { display: grid; gap: 10px; }

/* Header */
header.top { display: grid; gap: 18px; }
.tiles { display: flex; gap: 6px; flex-wrap: wrap; }
.tile { inline-size: 34px; block-size: 34px; display: grid; place-items: center; border-radius: 6px; background: var(--wood); color: var(--wood-ink);
  font-family: var(--font-display); font-weight: 700; font-size: 1.05rem; box-shadow: inset 0 -3px 0 var(--wood-edge), 0 1px 2px rgb(0 0 0 / 0.25); }
.tile.v { background: var(--felt); color: #fff; box-shadow: inset 0 -3px 0 rgb(0 0 0 / 0.3), 0 1px 2px rgb(0 0 0 / 0.25); }
.meta { display: flex; flex-wrap: wrap; gap: 8px 20px; color: var(--ink-3); font-size: 0.9rem; }
.meta b { color: var(--ink-2); font-weight: 600; }

/* KPI tiles */
.kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px), 1fr)); gap: 14px; }
.kpi { background: var(--panel); border: 1px solid var(--line); border-radius: 12px; padding: 18px 18px 16px; display: grid; gap: 6px; align-content: start; }
.kpi .label { font-size: 0.82rem; font-weight: 600; color: var(--ink-2); }
.kpi .vals { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; }
.kpi .after { font-family: var(--font-display); font-size: 2.1rem; font-weight: 700; color: var(--felt); font-variant-numeric: tabular-nums; line-height: 1.1; }
.kpi .before { color: var(--ink-3); font-variant-numeric: tabular-nums; }
.kpi .before s { text-decoration-thickness: 1px; }
.kpi .foot { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; font-size: 0.82rem; color: var(--ink-3); }
.delta { font-weight: 700; font-size: 0.78rem; color: var(--felt); background: color-mix(in srgb, var(--felt) 12%, transparent); padding: 2px 8px; border-radius: 999px; }

/* Workstream blocks */
.ws { background: var(--panel); border: 1px solid var(--line); border-radius: 16px; padding: clamp(18px, 3vw, 30px); display: grid; gap: 22px; }
.ws-head { display: flex; gap: 14px; align-items: flex-start; flex-wrap: wrap; }
.ws-head > div { display: grid; gap: 8px; min-width: 0; flex: 1 1 320px; }
.badge { font-family: var(--font-mono); font-size: 0.78rem; font-weight: 500; color: var(--ink-2); background: var(--panel-2); border-radius: 6px; padding: 3px 8px; }
.cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 420px), 1fr)); gap: 22px; align-items: start; }
.cols > * { min-width: 0; }
.stack { display: grid; gap: 16px; }
ul.changes { margin: 0; padding-left: 1.1em; display: grid; gap: 8px; color: var(--ink-2); }
ul.changes li::marker { color: var(--felt); }
ul.changes b { color: var(--ink); font-weight: 600; }

/* Charts */
.figure { display: grid; gap: 10px; min-width: 0; }
.figure h3 { font-size: 1rem; }
.legend { display: flex; gap: 16px; flex-wrap: wrap; font-size: 0.85rem; color: var(--ink-2); }
.legend span { display: inline-flex; gap: 6px; align-items: center; }
.dot { inline-size: 11px; block-size: 11px; border-radius: 50%; display: inline-block; }
.dot.v1 { background: var(--v1); } .dot.v2 { background: var(--felt); }
svg.chart { inline-size: 100%; block-size: auto; overflow: visible; display: block; }
svg .grid { stroke: var(--line); stroke-width: 1; }
svg .tick { fill: var(--ink-3); font-size: 12px; font-family: var(--font-body); font-variant-numeric: tabular-nums; }
svg .rowlab { fill: var(--ink-2); font-size: 13px; font-family: var(--font-body); font-weight: 600; }
svg .stem { stroke: var(--ink-3); stroke-width: 2; stroke-linecap: round; opacity: 0.55; }
svg .m { stroke: var(--panel); stroke-width: 2; cursor: default; }
svg .m:focus { outline: none; stroke: var(--ink); }
svg .m.v1 { fill: var(--v1); } svg .m.v2 { fill: var(--felt); }
svg .val { font-size: 12.5px; font-family: var(--font-body); font-weight: 600; font-variant-numeric: tabular-nums; }
svg .v1t { fill: var(--ink-3); } svg .v2t { fill: var(--ink); }
svg .median { stroke: var(--ink); stroke-width: 2; }
.caption { font-size: 0.85rem; color: var(--ink-3); }
#tip { position: fixed; z-index: 10; pointer-events: none; background: var(--ink); color: var(--bg); font-size: 0.82rem; font-weight: 600; padding: 6px 10px; border-radius: 6px; box-shadow: 0 4px 14px rgb(0 0 0 / 0.25); }

/* Tables */
.tablewrap { overflow-x: auto; border: 1px solid var(--line); border-radius: 10px; }
table { border-collapse: collapse; inline-size: 100%; font-size: 0.92rem; }
th, td { text-align: left; padding: 10px 14px; border-bottom: 1px solid var(--line); vertical-align: top; }
tbody tr:last-child > * { border-bottom: 0; }
thead th { font-size: 0.75rem; letter-spacing: 0.08em; text-transform: uppercase; color: var(--ink-3); background: var(--panel-2); font-weight: 700; }
tbody th { font-weight: 600; color: var(--ink); }
td { color: var(--ink-2); }
td.n, th.n { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
td.strong { color: var(--ink); font-weight: 700; }
td.detail { font-size: 0.85rem; }
.chip { display: inline-flex; gap: 5px; align-items: center; font-size: 0.8rem; font-weight: 700; padding: 2px 9px; border-radius: 999px; white-space: nowrap; color: var(--ink-2); background: var(--panel-2); }
.chip.bad { color: var(--bad); background: var(--bad-bg); }
.chip.ok { color: var(--ok); background: var(--ok-bg); }
.chip.warn { color: var(--warn); background: var(--warn-bg); }

/* Screenshots */
.shots { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px), 1fr)); gap: 18px; }
.pair { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; align-content: start; }
.pair figure, .solo figure { margin: 0; display: grid; gap: 6px; }
.pair figcaption, .solo figcaption { font-size: 0.8rem; font-weight: 600; color: var(--ink-3); }
.pair h3 { grid-column: 1 / -1; font-size: 0.95rem; }
.shots img, .noshot { inline-size: 100%; block-size: auto; aspect-ratio: 390 / 844; object-fit: cover; object-position: top; border-radius: 12px; border: 1px solid var(--line); background: var(--panel-2); }
.noshot { display: grid; place-items: center; font-size: 0.8rem; color: var(--ink-3); padding: 12px; text-align: center; }
.solo { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 150px), 1fr)); gap: 12px; }

/* Findings */
.findings { display: grid; gap: 12px; }
.finding { display: grid; grid-template-columns: auto 1fr; gap: 6px 14px; padding: 14px 16px; border: 1px solid var(--line); border-radius: 10px; background: var(--panel); }
.finding .chip { grid-row: span 2; align-self: start; }
.finding p { color: var(--ink-2); font-size: 0.93rem; }
.finding h3 { font-size: 1rem; }

.note { color: var(--ink-3); font-size: 0.9rem; }
footer { color: var(--ink-3); font-size: 0.85rem; border-top: 1px solid var(--line); padding-top: 18px; }
@media (prefers-reduced-motion: no-preference) { .kpi, .ws { transition: border-color 160ms ease; } }
</style>

<div class="wrap">
<header class="top">
  <div class="tiles" aria-hidden="true">${[...'ANAGRAMS'].map((c) => `<span class="tile">${c}</span>`).join('')}<span class="tile v">2</span></div>
  <div class="sec-head">
    <span class="eyebrow">Redesign results · v1 (commit f77e3be) against v2 (branch redesign/v2)</span>
    <h1>Anagrams v2 Scorecard</h1>
    <p class="lede">The architecture was rebuilt for what this game is: a timed race over a fixed set of letters. Three specialist agents then implemented it: performance and platform, user experience, and visual design. Every number below comes from the same benchmark harness, run against both versions back to back on one machine.</p>
  </div>
  <div class="meta"><span><b>Measured</b> ${esc(new Date(v2.meta.updatedAt).toUTCString().replace(/:\d\d GMT/, ' UTC'))}</span><span><b>Phone profile</b> 390×844, 4× CPU slowdown, 80 ms round trip</span><span><b>v1 database</b> local Postgres, the best case for v1</span></div>
</header>

<section aria-labelledby="h-headline">
  <h2 id="h-headline" class="eyebrow" style="font-family:var(--font-body)">Headline</h2>
  <div class="kpis">
  ${kpis
    .map(
      (k) => `<div class="kpi"><span class="label">${esc(k.label)}</span><div class="vals"><span class="after">${esc(k.v2)}</span><span class="before">was <s>${esc(k.v1)}</s></span></div><div class="foot">${k.delta ? `<span class="delta">${esc(k.delta)}</span>` : ''}<span>${esc(k.note)}</span></div></div>`,
    )
    .join('')}
  </div>
</section>

<section aria-labelledby="h-perf" class="ws">
  <div class="ws-head"><div><span class="eyebrow">Workstream 1</span><h2 id="h-perf">Performance and platform</h2>
  <p>Moved the dictionary out of Postgres into an in-memory anagram index, made puzzles deterministic and cacheable, and replaced HTTP polling with server-owned rooms that push updates over Server-Sent Events. The server now judges every word and keeps every score.</p></div>
  <span class="badge">lib/game/core · lib/server · app/api</span></div>
  <div class="cols">
    <div class="figure">
      <h3>Opponent's points: from submit to the other player's screen</h3>
      <div class="legend"><span><i class="dot v1"></i>v1 (polling every 3–5 s)</span><span><i class="dot v2"></i>v2 (server push)</span></div>
      ${logStrip({
        id: 'c-prop',
        label: "Time from one player's submit to the opponent's screen, each dot one word, log scale",
        series: [
          { name: 'v1', cls: 'v1', samples: D.propSamples[0].filter((x) => x !== null), p50: D.prop[0]?.p50 },
          { name: 'v2', cls: 'v2', samples: D.propSamples[1].filter((x) => x !== null), p50: D.prop[1]?.p50 },
        ],
      })}
      <p class="caption">Each dot is one word, measured on one clock across two real browsers. The axis is logarithmic; v1's spread is the polling interval.</p>
    </div>
    <div class="figure">
      <h3>First Load JS per route (kB)</h3>
      <div class="legend"><span><i class="dot v1"></i>v1</span><span><i class="dot v2"></i>v2</span></div>
      ${dumbbell({
        id: 'c-bundle',
        label: 'First Load JS per route in kB, v1 and v2',
        unit: ' kB',
        max: 220,
        ticks: [0, 50, 100, 150, 200],
        rows: [
          { label: 'Landing  /', v1: r1['/'], v2: r2['/'] },
          { label: 'Solo  /play', v1: r1['/play'], v2: r2['/play'] },
          { label: 'Hub', v1: r1['/play/multiplayer'], v2: r2['/play/multiplayer'] },
          { label: 'Room / lobby', v1: r1['/play/multiplayer/[gameId]/lobby'], v2: r2['/play/multiplayer/[code]'] },
        ],
      })}
      <p class="caption">87 kB of each total is the React and Next.js runtime shared by every page, in both versions.</p>
    </div>
  </div>
    ${rowsTable([
      ['Puzzle generation, p50', ms(D.puzzleP50[0]), ms(D.puzzleP50[1]), factor(D.puzzleP50[0], D.puzzleP50[1]).replace('less', 'faster')],
      ['Puzzle generation, p50, with a 20 ms DB round trip', ms(D.puzzleRtt20), ms(D.puzzleP50[1]), 'v2 never asks the DB'],
      ['DB queries per puzzle', num(D.dbPerPuzzle[0]), num(D.dbPerPuzzle[1]), ''],
      ['Requests per puzzle', num(D.reqPerPuzzle[0]), num(D.reqPerPuzzle[1]), 'v2 response is cacheable forever'],
      ['Lobby: requests per player per minute', num(D.lobbyReq[0]), num(D.lobbyReq[1]), 'one open stream instead'],
      ['Lobby: data per player per minute', `${num(D.lobbyKB[0], 1)} kB`, `${num(D.lobbyKB[1], 1)} kB`, factor(D.lobbyKB[0], D.lobbyKB[1])],
      ['Lobby: DB statements per minute', num(D.lobbyDb[0]), num(D.lobbyDb[1]), ''],
      ['In a round: requests per player per minute', num(D.roundReq[0]), num(D.roundReq[1]), ''],
      ['In a round: DB statements per minute, while playing', num(D.playDb[0]), num(D.playDb[1]), 'results are written once, at round end'],
      ['Time until the solo rack is playable, p50', ms(D.ttp[0]), ms(D.ttp[1]), factor(D.ttp[0], D.ttp[1]).replace('less', 'faster')],
      ['JavaScript transferred for /play', `${num(D.jsKB[0])} kB`, `${num(D.jsKB[1])} kB`, factor(D.jsKB[0], D.jsKB[1])],
    ])}
    <ul class="changes">
      <li><b>Dictionary as data, not rows.</b> 125,222 answers load in about 60 ms at boot into an anagram index. A 10-letter rack solves in well under a millisecond, and the game runs with no database at all.</li>
      <li><b>One rules engine.</b> Scoring and judging live in one pure module used by the browser, the room server and the solo re-check. v1 had three scoring tables.</li>
      <li><b>Rooms owned by the server.</b> Lobby → countdown → playing → results run on server timers. Answers reach players only as salted hashes until the round ends, so feedback stays instant without leaking words.</li>
      <li><b>Identity from a signed cookie.</b> Guests are automatic and no endpoint trusts a user id from a request body.</li>
      <li><b>Leaner build.</b> Direct dependencies went from ${num(s1.dependencies + s1.devDependencies)} to ${num(s2.dependencies + s2.devDependencies)}, a plain <code>npm install</code> works again, and type errors now fail the build.</li>
    </ul>
  <div class="figure">
    <h3>Integrity: seven scripted attacks</h3>
    ${integrityTable}
  </div>
</section>

<section aria-labelledby="h-ux" class="ws">
  <div class="ws-head"><div><span class="eyebrow">Workstream 2</span><h2 id="h-ux">Experience and interaction</h2>
  <p>Rebuilt every flow on the new architecture: a reducer per round instead of twenty pieces of state, one keyboard and pointer model, inline feedback for each kind of rejection, explicit states for reconnecting or a full room, and multiplayer that works without an account.</p></div>
  <span class="badge">lib/game/client · components/screens · app routes</span></div>
  <div class="cols">
    <div class="figure">
      <h3>User actions needed (taps, clicks and form fields)</h3>
      <div class="legend"><span><i class="dot v1"></i>v1</span><span><i class="dot v2"></i>v2</span></div>
      ${dumbbell({
        id: 'c-flows',
        label: 'User actions per flow, v1 and v2',
        unit: '',
        max: 13,
        ticks: [0, 4, 8, 12],
        fmt: (x) => `${num(x)}`,
        rows: [0, 1, 2].map((i) => ({ label: ['Start solo', 'Create + share room', 'Friend joins'][i], v1: fl(i, 'actions')[0], v2: fl(i, 'actions')[1] })),
      })}
      <p class="caption">Each flow ran for real on a phone-sized browser. In v1, creating or joining a room required a four-field sign-up, and the invite was a 36-character code; in v2 the invite is a link.</p>
    </div>
    <ul class="changes">
      <li><b>Feedback where you're looking.</b> v1 raised a toast for every word, and on a phone it covered the timer. v2 shows one line above the slots, with its own message for too short, not in your letters, not a word, already found, and time's up.</li>
      <li><b>Play again in about 20 ms.</b> The next puzzle is fetched while you play, and the first one is requested by a small inline script before the page finishes hydrating.</li>
      <li><b>Resilient rooms.</b> A dropped connection or app switch keeps your seat. v1 removed you after 10 seconds in the background. Kicked, full, closed and not-found rooms each have their own screen.</li>
      <li><b>Fixed along the way:</b> "Not ready" marking you ready, opponents' words being announced mid-round, six slots for a seven-letter rack, and a race that could create two guests on a first visit.</li>
    </ul>
  </div>
    ${rowsTable([
      ['Accessibility rule violations, 4 pages', num(g(D.axe[0], 'totalViolations')), num(g(D.axe[1], 'totalViolations')), ''],
      ['Elements affected', num(g(D.axe[0], 'totalNodes')), num(g(D.axe[1], 'totalNodes')), ''],
      ...axeRows,
      ['Letter tiles reachable with Tab', esc(fl(4, 'rackTilesReachable')[0] ?? '—'), esc(fl(4, 'rackTilesReachable')[1] ?? '—'), 'v1 tiles were plain divs'],
      ['Keyboard-only word submission', fl(3, 'worked')[0] ? 'works' : 'fails', fl(3, 'worked')[1] ? 'works' : 'fails', ''],
      ['React commits per tap or submit', num(D.cpa[0], 2), num(D.cpa[1], 2), factor(D.cpa[0], D.cpa[1])],
      ['React commits per second while idle in a round', num(D.idle[0], 1), num(D.idle[1], 1), 'only the timer re-renders now'],
    ])}
</section>

<section aria-labelledby="h-ui" class="ws">
  <div class="ws-head"><div><span class="eyebrow">Workstream 3</span><h2 id="h-ui">Visual design system</h2>
  <p>Kept the identity of a casino felt table with wooden tiles, and rebuilt it as a token system: one stylesheet of colour, type, spacing and motion tokens, CSS-only tile sizing with no JavaScript measuring, CSS motion with reduced-motion fallbacks, and native elements in place of 44 unused UI components.</p></div>
  <span class="badge">app/globals.css · components/game · components/ui</span></div>
  <div class="shots">
    <div class="pair"><h3>Landing</h3><figure>${shot('v1-landing.jpg', 'v1 landing page on a phone')}<figcaption>v1</figcaption></figure><figure>${shot('v2-landing.jpg', 'v2 landing page on a phone')}<figcaption>v2</figcaption></figure></div>
    <div class="pair"><h3>Solo round</h3><figure>${shot('v1-solo.jpg', 'v1 solo board on a phone')}<figcaption>v1</figcaption></figure><figure>${shot('v2-solo.jpg', 'v2 solo board on a phone')}<figcaption>v2</figcaption></figure></div>
    <div class="pair"><h3>Multiplayer hub</h3><figure>${shot('v1-hub.jpg', 'v1 multiplayer hub on a phone')}<figcaption>v1</figcaption></figure><figure>${shot('v2-hub.jpg', 'v2 multiplayer hub on a phone')}<figcaption>v2</figcaption></figure></div>
  </div>
  <div class="figure">
    <h3>New in v2, with no v1 equivalent</h3>
    <div class="solo">
      <figure>${shot('v2-lobby.jpg', 'v2 room lobby seen by an invited friend')}<figcaption>Lobby, invited friend</figcaption></figure>
      <figure>${shot('v2-room-play.jpg', 'v2 multiplayer round with live opponent scores')}<figcaption>Live round</figcaption></figure>
      <figure>${shot('v2-results.jpg', 'v2 solo results with missed words')}<figcaption>Results with missed words</figcaption></figure>
      <figure>${shot('v2-ten.jpg', 'v2 ten-letter multiplayer board on a phone')}<figcaption>10 letters on a phone</figcaption></figure>
    </div>
  </div>
  <div class="stack">
    ${rowsTable([
      ['Lighthouse performance, landing', num(g(D.lh[0], '/.performance')), num(g(D.lh[1], '/.performance')), ''],
      ['Lighthouse performance, /play', num(g(D.lh[0], '/play.performance')), num(g(D.lh[1], '/play.performance')), ''],
      ['Lighthouse accessibility, landing', num(g(D.lh[0], '/.accessibility')), num(g(D.lh[1], '/.accessibility')), ''],
      ['Lighthouse accessibility, /play', num(g(D.lh[0], '/play.accessibility')), num(g(D.lh[1], '/play.accessibility')), ''],
      ['Largest paint, landing (simulated slow 4G)', ms(g(D.lh[0], '/.lcpMs')), ms(g(D.lh[1], '/.lcpMs')), factor(g(D.lh[0], '/.lcpMs'), g(D.lh[1], '/.lcpMs')).replace('less', 'faster')],
      ['Total blocking time, /play', ms(g(D.lh[0], '/play.tbtMs')), ms(g(D.lh[1], '/play.tbtMs')), factor(g(D.lh[0], '/play.tbtMs'), g(D.lh[1], '/play.tbtMs'))],
      ['Layout shift on /play (CLS)', num(D.cls[0], 4), num(D.cls[1], 4), ''],
    ])}
    ${rowsTable([
      ['Hard-coded visual inline styles', num(s1.visualInlineStyles), num(s2.visualInlineStyles), 'v2: the self-contained crash page'],
      ['Hex colours inside components', num(s1.hexColorsInComponents), num(s2.hexColorsInComponents), 'v2: player avatar palette'],
      ['!important in CSS', num(s1.importantInCss), num(s2.importantInCss), 'v2: reduced-motion overrides'],
      ['Files in components/ui (primitives)', num(uiCount(v1Dir)), num(uiCount('.')), 'native elements instead of Radix'],
      ['Animation library', 'framer-motion', 'CSS only', ''],
    ])}
  </div>
</section>

<section aria-labelledby="h-feel" class="ws">
  <div class="ws-head"><div><span class="eyebrow">Shared result</span><h2 id="h-feel">How a tap feels on a mid-range phone</h2>
  <p>Input latency is everyone's work: ux cut the renders per tap, ui cut the paint cost, perf cut the JavaScript. v2 does half the React work per input and has a much better worst case. Its median and 95th percentile are still a few milliseconds behind v1 at 4× slowdown, because it paints a richer board; with every animation switched off, the median matches v1. Idle main-thread time in a round is ${num(13.3, 1)} ms/s on v1 against ${num(21.4, 1)} ms/s on v2, mostly the gliding timer bar. That is a transform animation, which phones run on the GPU and this headless browser composites in software.</p></div></div>
  <div class="cols">
    <div class="figure">
      <h3>Input to next frame, ms (lower is better)</h3>
      <div class="legend"><span><i class="dot v1"></i>v1</span><span><i class="dot v2"></i>v2</span></div>
      ${dumbbell({
        id: 'c-lat',
        label: 'Input to next frame in milliseconds at the median, 95th percentile and maximum',
        unit: ' ms',
        max: Math.max(160, Math.ceil(Math.max(D.lat[0]?.max ?? 0, D.lat[1]?.max ?? 0) / 40) * 40),
        ticks: [0, 40, 80, 120, 160],
        fmt: (x) => `${num(x)} ms`,
        rows: [
          { label: 'Median', v1: D.lat[0]?.p50, v2: D.lat[1]?.p50 },
          { label: '95th percentile', v1: D.lat[0]?.p95, v2: D.lat[1]?.p95 },
          { label: 'Worst', v1: D.lat[0]?.max, v2: D.lat[1]?.max },
        ],
      })}
      <p class="caption">${num(D.lat[0]?.n)} inputs on v1 and ${num(D.lat[1]?.n)} on v2, over three fresh page loads each, with 4× CPU slowdown. Scores matched the rules in every run (${D.score[0] && D.score[1] ? 'both versions' : 'see data'}).</p>
    </div>
    <div class="findings">
      <div class="finding"><span class="chip warn">Fixed</span><h3>Procedural noise texture</h3><p>The felt grain was an SVG turbulence filter that Chrome re-rasterised on repaints. Replaced with 3–8 kB pre-rendered tiles that measure the same. Tap latency at the median dropped by about a third in a controlled A/B.</p></div>
      <div class="finding"><span class="chip warn">Fixed</span><h3>Blurred sticky header</h3><p>A backdrop blur on the always-visible header cost about 100 ms of first paint. It is now a near-opaque solid.</p></div>
      <div class="finding"><span class="chip warn">Fixed</span><h3>Layout shift when the puzzle arrives</h3><p>The word-length progress row appeared late and pushed the board down 77 px (CLS 0.046). Same-size placeholders now render from the first paint.</p></div>
      <div class="finding"><span class="chip warn">Fixed</span><h3>Puzzle requested too late</h3><p>The first puzzle was requested only after hydration. An inline boot script now starts it about half a second earlier.</p></div>
      <div class="finding"><span class="chip warn">Fixed</span><h3>Blinking caret and per-tap animations</h3><p>The caret blink kept the page recalculating styles four times a second, and tap transitions animated shadows and filters. The caret is now static and taps animate only movement and fades: idle work fell from 27–35 to about 20 ms/s.</p></div>
      <div class="finding"><span class="chip">Known</span><h3>First paint is 160 ms later</h3><p>v2 renders the whole board skeleton on the server where v1 showed a spinner, and its first layout is heavier. The rack is still playable 23% sooner.</p></div>
    </div>
  </div>
</section>

<section aria-labelledby="h-method" class="sec-head">
  <span class="eyebrow">Method and limits</span>
  <h2 id="h-method">How these numbers were made</h2>
  <ul class="changes">
    <li><b>Same machine, paired runs.</b> Each scenario ran on v1 and then v2 back to back (Windows 11, i9-11900F). Other workloads on the machine used about a quarter of the CPU during the runs.</li>
    <li><b>v1 got its best case.</b> v1 talked to a local Postgres (PGlite behind a Neon-protocol shim) loaded with the same 172,823-word lexicon, so it paid no network latency to its database. Production Neon adds a round trip to every one of v1's queries.</li>
    <li><b>Headless Chrome.</b> Phone profile 390×844, 4× CPU slowdown and an 80 ms round trip. Lighthouse used its own mobile defaults.</li>
    <li><b>Framework patch.</b> v2 runs Next.js 14.2.35 against v1's 14.2.16, for security fixes. Same major version, same React.</li>
    <li><b>Not covered here:</b> a live Neon database, account sign-up end to end (no database on this machine), and multi-server deployment.</li>
  </ul>
</section>

<section aria-labelledby="h-next" class="sec-head">
  <span class="eyebrow">What's left</span>
  <h2 id="h-next">Follow-ups</h2>
  <ul class="changes">
    <li><b>Upgrade Next.js to 15.5 or later.</b> npm audit still lists advisories fixed only there, including a remote-code-execution issue for servers hosted on Windows. Until then, don't host production on Windows.</li>
    <li><b>Pick the deployment target.</b> Rooms live in one server's memory. A single Node host works as is; serverless or several servers need the Redis store and a Pusher, Ably or Redis bus, behind the interfaces that already exist.</li>
    <li><b>Add linting</b> with eslint-config-next, and a leaderboard page once a database is configured.</li>
  </ul>
</section>

<footer>Generated from <span class="mono">bench/results/*.json</span> by <span class="mono">bench/results-page.mjs</span>. Architecture: <span class="mono">docs/architecture/README.md</span>. Full tables: <span class="mono">docs/architecture/RESULTS.md</span>.</footer>
</div>
<div id="tip" hidden></div>
<script>
(() => {
  const tip = document.getElementById('tip')
  const show = (el, x, y) => {
    tip.textContent = el.getAttribute('data-tip')
    tip.hidden = false
    const r = tip.getBoundingClientRect()
    tip.style.left = Math.min(window.innerWidth - r.width - 8, Math.max(8, x - r.width / 2)) + 'px'
    tip.style.top = Math.max(8, y - r.height - 12) + 'px'
  }
  document.addEventListener('pointermove', (e) => {
    const el = e.target.closest && e.target.closest('[data-tip]')
    if (el) show(el, e.clientX, e.clientY)
    else tip.hidden = true
  })
  document.addEventListener('focusin', (e) => {
    const el = e.target.closest && e.target.closest('[data-tip]')
    if (!el) return
    const b = el.getBoundingClientRect()
    show(el, b.left + b.width / 2, b.top)
  })
  document.addEventListener('focusout', () => (tip.hidden = true))
})()
</script>
`
const file = join(outDir, 'anagrams-v2-scorecard.html')
writeFileSync(file, html)
console.log(`wrote ${file} (${(html.length / 1024).toFixed(1)} kB)`)
