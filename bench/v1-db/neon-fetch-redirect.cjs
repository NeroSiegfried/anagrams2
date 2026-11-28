// Preloaded into the frozen v1 Next.js server (NODE_OPTIONS=--require ...) so its Neon HTTP driver
// talks to the local PGlite shim instead of neon.tech. Only URLs for the fake host are rewritten.
//
//   DATABASE_URL=postgresql://bench:bench@ep-bench.neonshim.test/v1
//   NEON_SHIM_URL=http://127.0.0.1:3299/sql
//
// The Neon driver derives its HTTP endpoint by replacing the first host label with "api"
// (ep-bench.neonshim.test → https://api.neonshim.test/sql), so that is the URL we intercept.
const target = process.env.NEON_SHIM_URL || 'http://127.0.0.1:3299/sql'
const originalFetch = globalThis.fetch

globalThis.fetch = function benchFetch(input, init) {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input && input.url
  if (typeof url === 'string' && /^https:\/\/api\.neonshim\.test\/sql/.test(url)) {
    return originalFetch(target, init)
  }
  return originalFetch(input, init)
}
