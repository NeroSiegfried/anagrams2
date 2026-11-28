// Starts a production Next.js server for benchmarking and keeps it in the foreground.
//
//   v1 (frozen baseline, wired to the PGlite Neon shim — start bench/v1-db/server.mjs first):
//     node bench/serve.mjs --app <v1 checkout dir> --port 3200 --v1-shim
//   v2 (this repo, built with NEXT_DIST_DIR=.next-bench):
//     node bench/serve.mjs --app . --port 3000 --dist .next-bench
//
// Writes bench/.tmp/serve-<port>.pid so the server can be stopped precisely.
import { spawn } from 'node:child_process'
import { writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { resolve, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const args = process.argv.slice(2)
const opt = (n, d) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : d)
const flag = (n) => args.includes(`--${n}`)

const app = resolve(opt('app', '.'))
const port = opt('port', '3000')
const dist = opt('dist')
const env = { ...process.env, NODE_ENV: 'production', PORT: port }
const nodeArgs = []

if (dist) env.NEXT_DIST_DIR = dist
if (flag('v1-shim')) {
  env.DATABASE_URL = 'postgresql://bench:bench@ep-bench.neonshim.test/v1'
  env.NEON_SHIM_URL = opt('shim-url', 'http://127.0.0.1:3299/sql')
  nodeArgs.push('--require', join(here, 'v1-db', 'neon-fetch-redirect.cjs'))
}

const nextBin = join(app, 'node_modules', 'next', 'dist', 'bin', 'next')
const child = spawn(process.execPath, [...nodeArgs, nextBin, 'start', '-p', port], { cwd: app, env, stdio: 'inherit' })

const tmp = join(here, '.tmp')
mkdirSync(tmp, { recursive: true })
const pidFile = join(tmp, `serve-${port}.pid`)
writeFileSync(pidFile, String(child.pid))
const cleanup = () => rmSync(pidFile, { force: true })
child.on('exit', (code) => {
  cleanup()
  process.exit(code ?? 0)
})
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill())
