// Benchmark runner.
//   node bench/run.mjs --target v1 --base http://localhost:3200 --scenarios coldLoad,interaction --out bench/results/v1.json
//   node bench/run.mjs --target v2 --base http://localhost:3000 --scenarios all --out bench/results/v2.json
// Results merge into the --out file (one key per scenario), so scenarios can be run separately.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { launch } from './lib/browser.mjs'

const args = process.argv.slice(2)
const opt = (n, d) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : d)
const target = opt('target')
const base = opt('base')
const out = resolve(opt('out', `bench/results/${target}.json`))
if (!target || !base) throw new Error('usage: --target v1|v2 --base http://host:port [--scenarios a,b] [--out file]')

const adapter = await import(`./adapters/${target}.mjs`)
const solo = await import('./scenarios/solo.mjs')
const api = await import('./scenarios/api.mjs').catch(() => ({}))
const mp = await import('./scenarios/multiplayer.mjs').catch(() => ({}))
const quality = await import('./scenarios/quality.mjs').catch(() => ({}))

const registry = {
  coldLoad: solo.coldLoad,
  interaction: solo.interaction,
  puzzleApi: api.puzzleApi,
  multiplayer: mp.multiplayer,
  integrity: api.integrity,
  axe: quality.axe,
  lighthouse: quality.lighthouse,
  flows: quality.flows,
  screens: quality.screens,
}
const wanted = (opt('scenarios', 'all') === 'all' ? Object.keys(registry) : opt('scenarios').split(',')).filter((s) => registry[s])

const results = existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : {}
results.meta = { target, base, updatedAt: new Date().toISOString(), node: process.version }

const browser = await launch()
for (const name of wanted) {
  const t0 = Date.now()
  process.stdout.write(`[${target}] ${name} ... `)
  try {
    results[name] = await registry[name]({ browser, base, adapter, target, shimUrl: opt('shim', 'http://127.0.0.1:3299') })
    console.log(`ok (${((Date.now() - t0) / 1000).toFixed(1)}s)`)
  } catch (err) {
    results[name] = { error: String(err && err.stack ? err.stack : err) }
    console.log(`FAILED: ${err.message}`)
  }
  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(out, JSON.stringify(results, null, 2))
}
await browser.close()
console.log(`wrote ${out}`)
