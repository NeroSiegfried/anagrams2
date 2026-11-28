/**
 * Runs once when a Next.js server instance boots. Preloads the dictionary (~90 ms) so the first puzzle request
 * doesn't pay for it. Set PRELOAD_DICTIONARY=0 to skip (e.g. serverless functions that never touch the dictionary).
 *
 * The import must sit inside the `NEXT_RUNTIME === 'nodejs'` branch: Next also compiles this file for the edge
 * runtime, and only a constant-false branch is dropped before Node-only modules (node:fs) are resolved.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    if (process.env.PRELOAD_DICTIONARY === '0') return
    const { getDictionary } = await import('./lib/server/dictionary')
    try {
      getDictionary()
    } catch (err) {
      // Not fatal: the first request retries the load and reports the error there.
      console.error('[error] dictionary preload failed', err instanceof Error ? err.message : err)
    }
  }
}
