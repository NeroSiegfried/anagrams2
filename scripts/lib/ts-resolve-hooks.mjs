/**
 * Node module-resolution hooks so plain `node` scripts can import the TypeScript engine (lib/game/core) directly.
 * Node ≥ 22.18 strips types natively; it only lacks the extensionless / `@/` resolution that Next and TS use.
 * Registered by ./register-ts.mjs (`node --import ./scripts/lib/register-ts.mjs …`).
 */
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const HAS_EXT = /\.(?:[cm]?[jt]sx?|json)$/

export async function resolve(specifier, context, nextResolve) {
  let spec = specifier
  if (spec.startsWith('@/')) spec = pathToFileURL(path.join(ROOT, spec.slice(2))).href
  const local = spec.startsWith('./') || spec.startsWith('../') || spec.startsWith('file:')
  if (local && !HAS_EXT.test(spec)) {
    for (const suffix of ['.ts', '.tsx', '/index.ts']) {
      try {
        return await nextResolve(spec + suffix, context)
      } catch {
        // try the next candidate
      }
    }
  }
  return nextResolve(spec, context)
}
