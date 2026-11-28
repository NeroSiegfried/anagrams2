// Static code-health metrics for a checkout, so v1 and v2 can be compared on maintainability/UI hygiene.
//   node bench/static.mjs --dir <checkout> [--json out.json]
import { readFileSync, readdirSync, statSync, existsSync, writeFileSync } from 'node:fs'
import { join, relative, extname } from 'node:path'

const args = process.argv.slice(2)
const opt = (n, d) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : d)
const root = opt('dir', '.')

// app/dev is v2's dev-only component gallery (404 in production), so it isn't shipped product code.
const SKIP = new Set(['node_modules', '.git', 'bench', 'docs', 'data', 'public', 'scripts', 'dev'])
function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name) || name.startsWith('.next')) continue
    const p = join(dir, name)
    const s = statSync(p)
    if (s.isDirectory()) walk(p, out)
    else out.push(p)
  }
  return out
}

const files = walk(root).filter((f) => ['.ts', '.tsx', '.js', '.mjs', '.css'].includes(extname(f)))
const code = files.filter((f) => /\.(ts|tsx|js|mjs)$/.test(f) && !/\.test\.(ts|tsx)$/.test(f) && !/\.config\./.test(f))
const tsx = files.filter((f) => f.endsWith('.tsx'))
const css = files.filter((f) => f.endsWith('.css'))
const tests = files.filter((f) => /\.test\.(ts|tsx)$/.test(f))
const read = (f) => readFileSync(f, 'utf8')
const count = (list, re) => list.reduce((n, f) => n + (read(f).match(re) || []).length, 0)
const loc = (f) => read(f).split(/\r?\n/).filter((l) => l.trim()).length

const pkg = JSON.parse(read(join(root, 'package.json')))
const biggest = code.map((f) => ({ file: relative(root, f).replace(/\\/g, '/'), loc: loc(f) })).sort((a, b) => b.loc - a.loc)

const result = {
  dir: root,
  sourceFiles: code.length,
  sourceLines: code.reduce((n, f) => n + loc(f), 0),
  largestFiles: biggest.slice(0, 5),
  inlineStyleObjects: count(tsx, /style=\{\{/g),
  // Inline styles that set real CSS properties (not just CSS custom properties like {'--i': 3} used to pass data to CSS)
  visualInlineStyles: tsx.reduce((n, f) => n + (read(f).match(/style=\{\{([^}]*)\}\}/g) || []).filter((m) => /(^|[{,\s])[a-zA-Z]+\s*:/.test(m.replace(/'--[^']+'\s*:[^,}]+/g, ''))).length, 0),
  hexColorsInComponents: count(tsx, /#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b(?![0-9a-fA-F])/g),
  importantInCss: count(css, /!important/g),
  cssFiles: css.length,
  cssLines: css.reduce((n, f) => n + loc(f), 0),
  anyTypes: count(code.filter((f) => /\.tsx?$/.test(f)), /:\s*any\b|as any\b|<any>/g),
  consoleCalls: count(code, /console\.(log|info|warn|error|debug)\(/g),
  testFiles: tests.length,
  testCases: count(tests, /\b(it|test)\(\s*['"`]/g),
  dependencies: Object.keys(pkg.dependencies || {}).length,
  devDependencies: Object.keys(pkg.devDependencies || {}).length,
  apiRoutes: files.filter((f) => /(^|[\\/])app[\\/]api[\\/].*route\.ts$/.test(relative(root, f))).length,
  lockfiles: ['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock'].filter((l) => existsSync(join(root, l))),
  typeCheckDuringBuild: !/ignoreBuildErrors:\s*true/.test(existsSync(join(root, 'next.config.mjs')) ? read(join(root, 'next.config.mjs')) : ''),
}
const out = opt('json')
if (out) writeFileSync(out, JSON.stringify(result, null, 2))
console.log(JSON.stringify(result, null, 2))
